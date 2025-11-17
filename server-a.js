// Server A: Express + WS broker
// npm i express ws axios
const express = require("express");
const http = require("http");           // or https in front, see notes below
const { WebSocketServer, WebSocket } = require("ws");
const crypto = require("crypto");
const mime = require("mime");

const app = express();
app.use(express.raw({ type: "*/*", limit: "25mb" })); // get raw body for binary too

// Map of tunnelId -> { ws, pending: Map<msgId, {resolve,reject,timeout}> }
const tunnels = new Map();

// Create HTTP(S) server and attach WS
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

// Util: send a message and await response over WS
function rpc(ws, payload, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const msg = { id, ...payload };
    const onMessage = (raw) => {
      try {
        const resp = JSON.parse(raw);
        if (resp.replyTo === id) {
          ws.off("message", onMessage);
          clearTimeout(to);
          resolve(resp);
        }
      } catch {}
    };
    const to = setTimeout(() => {
      ws.off("message", onMessage);
      reject(new Error("Timeout waiting for agent response"));
    }, timeoutMs);

    ws.on("message", onMessage);
    ws.send(JSON.stringify(msg));
  });
}

// Handle agent connections from B
wss.on("connection", (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const tunnelId = url.searchParams.get("tunnelId");
  if (!tunnelId) {
    ws.close(1008, "Missing tunnelId");
    return;
  }
  tunnels.set(tunnelId, { ws });
  console.log(`[A] Agent connected: ${tunnelId}`);

  ws.on("close", () => {
    tunnels.delete(tunnelId);
    console.log(`[A] Agent disconnected: ${tunnelId}`);
  });
});

// Simple HTTP→WS proxy: A → B
app.all("/tunnel/:id/*splat", async (req, res) => {
  console.log("server a got a specific request")
   const splat = req.params.splat;
   const pathRemainder = Array.isArray(splat)
     ? "/" + splat.join("/")
     : splat
       ? "/" + splat
       : "";
  const tunnelId = req.params.id
  const ct = mime.getType(pathRemainder);
  console.log({
    "event":"parsing splat",
    splat,
    pathRemainder,
    tunnelId,
    ct
  })
  const t = tunnels.get(tunnelId);
  if (!t || t.ws.readyState !== WebSocket.OPEN) {
    return res.status(502).send("Agent not connected");
  }

  // Forward method, path, headers, and body
  const headers = { ...req.headers };
  // Remove hop-by-hop headers
  delete headers["host"];
  delete headers["connection"];
  delete headers["transfer-encoding"];

  const bodyBase64 = req.body?.length ? Buffer.from(req.body).toString("base64") : null;

  try {
    const resp = await rpc(t.ws, {
      type: "http_proxy",
      method: req.method,
      path: `/${pathRemainder}`,
      headers,
      bodyBase64
    }, /* timeoutMs */ 30000);

    res.status(resp.status || 200);
    // Pass back headers from B (filter dangerous ones)
    const rh = resp.headers || {};
    for (const [k, v] of Object.entries(rh)) {
      if (!/^(connection|transfer-encoding)$/i.test(k)) {
        try { res.setHeader(k, v); } catch {}
      }
    }
    res.setHeader("Content-Type", ct || "application/octet-stream");
    if (resp.bodyBase64) {
      res.send(Buffer.from(resp.bodyBase64, "base64"));
    } else {
      res.end();
    }
  } catch (e) {
    res.status(504).send(`Proxy timeout: ${e.message}`);
  }
});

app.all("/tunnel/:id", (req, res) => {
  console.log("server a got a general request")
  req.url = req.url + "/"; // normalize
  return app._router.handle(req, res);
});

// Health
app.get("/", (_req, res) => res.send("A up"));

const PORT = process.env.PORT || 3500; // Put this behind your existing HTTPS (443)
server.listen(PORT, () => {
  console.log(`[A] Listening on :${PORT}`);
});
