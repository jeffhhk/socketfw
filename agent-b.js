// Agent B: connect to A via wss and proxy requests to local TARGET_URL
// npm i ws axios
const axios = require("axios");
const WebSocket = require("ws");

const A_WS_URL   = process.env.A_WS_URL   || "ws://127.0.0.1:3500/ws"; // use wss:// in prod
const TUNNEL_ID  = process.env.TUNNEL_ID  || "demo-tunnel";
const TARGET_URL = process.env.TARGET_URL || "http://127.0.0.1:3501"; // your local service on B

function connect() {
  const url = new URL(A_WS_URL);
  url.searchParams.set("tunnelId", TUNNEL_ID);

  const ws = new WebSocket(url.toString(), {
    // If you use self-signed TLS on A and wss://, you might need:
    // rejectUnauthorized: false
  });

  ws.on("open", () => console.log(`[B] Connected to A as ${TUNNEL_ID}`));
  ws.on("close", (c, r) => {
    console.log(`[B] Disconnected (${c}) ${r || ""}. Reconnecting in 2s...`);
    setTimeout(connect, 2000);
  });
  ws.on("error", (err) => console.log(`[B] WS error: ${err.message}`));

  ws.on("message", async (raw) => {
    console.log("agent b got message")
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type !== "http_proxy" || !msg.id) return;

    // Build the outgoing request to local target
    const url = TARGET_URL.replace(/\/+$/, "") + (msg.path || "/");
    const method = msg.method || "GET";
    const headers = msg.headers || {};
    let data;
    if (msg.bodyBase64) data = Buffer.from(msg.bodyBase64, "base64");
    console.log({
        "event": "about to http request",
        url
    })

    try {
      const resp = await axios({
        url, method, headers, data,
        // IMPORTANT: do not follow redirects automatically if you want raw codes
        maxRedirects: 0,
        // Allow binary
        responseType: "arraybuffer",
        validateStatus: () => true
      });

      // Filter/set headers safely
      const rh = {};
      for (const [k, v] of Object.entries(resp.headers || {})) {
        if (!/^(connection|transfer-encoding)$/i.test(k)) {
          rh[k] = v;
        }
      }

      ws.send(JSON.stringify({
        replyTo: msg.id,
        status: resp.status,
        headers: rh,
        bodyBase64: Buffer.from(resp.data || "").toString("base64")
      }));
    } catch (e) {
      ws.send(JSON.stringify({
        replyTo: msg.id,
        status: 502,
        headers: { "content-type": "text/plain" },
        bodyBase64: Buffer.from(`Agent error: ${e.message}`).toString("base64")
      }));
    }
  });
}

connect();
