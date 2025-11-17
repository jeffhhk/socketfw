# Synopsis

Demonstration of proxying a webapp using websockets.

The point of the websocket is not to tunnel websockets themselves, but to ameliorate latency due to handshaking between the tunnel exit and the tunnel entrance.

# Demo

```
# terminal 0:
A webapp, (e.g. charmonator), running on localhost port 5003

# terminal 1
node server-a.js

# terminal 2
env A_WS_URL="ws://127.0.0.1:3500/ws" TUNNEL_ID="demo-tunnel" TARGET_URL="http://127.0.0.1:5003" node agent-b.js

# terminal 3
curl -i -X GET http://127.0.0.1:3500/tunnel/demo-tunnel/index.html
```

# Known issues

- Charmonator gets confused loading its resources and gets 404 on its required scripts, effectively blocking dynamic content.
