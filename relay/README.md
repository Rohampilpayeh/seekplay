# SeekPlay relay

A tiny Cloudflare Worker that lets SeekPlay rooms work across the internet without port
forwarding or a VPN. It pairs a host and a guest by room code and forwards opaque WebSocket
frames. SeekPlay's own handshake and ChaCha20-Poly1305 session run end to end above it, so the
relay cannot read chats, files, room state, or media.

Each install also keeps a control socket on a deterministic code derived from its peer ID
(`P2P` + the ID, normalized to A-Z/0-9). **Add by ID** uses the same control/guest pairing, so
friends can connect from any network without a room code. The code is derived from the shareable
peer ID, and the app still requires the other person to approve a friend request.

## What it costs

The Cloudflare Workers **free plan** is enough for personal use:

- WebSocket connections are supported on the free plan.
- The relay uses one Durable Object per active room code.
- Idle sockets use the Durable Object hibernation API, so a quiet room does not keep burning
  duration.

See the current [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
for limits. A busy public relay with many rooms may need the paid plan.

## Deploy

```powershell
cd relay
npm install
npx wrangler login
npx wrangler deploy
```

Wrangler prints a URL such as:

```text
https://seekplay-relay.<your-subdomain>.workers.dev
```

The production relay used by the app is:

```text
https://seekplay-relay.nxxgfwcycvvioyn07.workers.dev
```

Put that URL in `src-tauri/src/relay.rs` (`DEFAULT_RELAY_URL`) and rebuild the app, or set a
custom relay in **Settings → Network → Internet relay** without rebuilding. Invite links carry
the relay URL, so guests automatically use the host's relay.

## Local development

```powershell
cd relay
npm install
npx wrangler dev --local --port 8787
```

In a second terminal:

```powershell
node relay/test-local.mjs
```

The smoke test opens a control socket, a guest and a host, checks that binary frames travel in
both directions, and checks the `/status` endpoint.

## Routes

| Route | Purpose |
| --- | --- |
| `GET /ws?room=CODE&role=control&key=...` | Host control channel. The relay sends `{"type":"guest","slot":"..."}` when someone arrives. |
| `GET /ws?room=CODE&role=host&slot=...` | Host data channel for one guest. |
| `GET /ws?room=CODE&role=guest&token=...` | Guest data channel. |
| `GET /status?room=CODE` | `{"host": true, "guests": 3}` for the app's preflight check. |
| `GET /health` | Liveness probe. |

## Security notes

- The relay is a dumb byte pipe. It never receives plaintext.
- Early frames are buffered per slot until the host's data socket attaches, because a guest sends
  its handshake as soon as it connects. Nothing is written to disk.
- Guests still need host approval (or a valid invite token/password) to enter a room; the relay
  only makes the connection possible.
- The host control channel is protected by a random per-room key. The relay keeps the first key
  it sees for five minutes after the control socket disconnects.
- Room codes are short and human-readable, so the relay is not a secrecy boundary. Treat a room
  code like a meeting link: share it only with people you want in the room.
- For a private deployment, point **Settings → Network → Internet relay** at your own Worker.

## Limits

- 32 guests per room.
- 8 MiB maximum WebSocket message on the app side; the app chunks writes at 64 KiB.
- No relay-side IP rate limiting yet. Add a Cloudflare rate-limiting rule or a WAF rule if you
  expose the relay publicly.
