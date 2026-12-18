/**
 * SeekPlay relay.
 *
 * Pairs one host with one guest per WebSocket slot and forwards frames without
 * inspecting them. SeekPlay's own Ed25519/X25519 handshake and
 * ChaCha20-Poly1305 session run end to end above this relay, so the relay
 * cannot read chats, files, room state or media.
 *
 * Routes:
 *   GET /ws?room=CODE&role=control&key=...   host control channel
 *   GET /ws?room=CODE&role=host&slot=...     host data channel for one guest
 *   GET /ws?room=CODE&role=guest&token=...   guest data channel
 *   GET /status?room=CODE                    {"host": boolean, "guests": n}
 */

const MAX_GUESTS = 32;
const CONTROL_GRACE_MS = 5 * 60 * 1000;

export default {
  // Keep the primary Node relay (Render free tier) warm. The app defaults to
  // that relay because some networks cannot upload to workers.dev; this Worker
  // remains available as a self-hosted/manual alternative.
  async scheduled(_event, _env, ctx) {
    ctx.waitUntil(
      fetch("https://seekplay-relay.onrender.com/health", {
        headers: { "user-agent": "seekplay-relay-keepalive" },
      }).catch(() => undefined),
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return new Response("ok");
    }

    const room = normalizeRoom(url.searchParams.get("room"));
    if (!room) {
      return json({ error: "missing room" }, 400);
    }

    if (url.pathname !== "/ws" && url.pathname !== "/status") {
      return new Response("SeekPlay relay", { status: 200 });
    }

    const id = env.RELAY.idFromName(room);
    return env.RELAY.get(id).fetch(request);
  },
};

export class RelayRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    // Early frames are buffered per slot: a guest sends its SeekPlay handshake
    // immediately, before the host's data socket has arrived.
    this.pending = new Map();
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/status") {
      return json({
        host: this.state.getWebSockets("control").length > 0,
        guests: this.state.getWebSockets("guest").length,
      });
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }

    const role = url.searchParams.get("role") || "";
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (role === "control") {
      return this.acceptControl(url, server, client);
    }
    if (role === "guest") {
      return this.acceptGuest(server, client);
    }
    if (role === "host") {
      return this.acceptHost(url, server, client);
    }
    return new Response("unknown role", { status: 400 });
  }

  async acceptControl(url, server, client) {
    const key = url.searchParams.get("key") || "";
    if (!key) {
      return new Response("missing key", { status: 400 });
    }

    const stored = await this.state.storage.get(["controlKey", "controlSeenAt"]);
    if (stored.controlKey && stored.controlKey !== key) {
      const seen = Number(stored.controlSeenAt || 0);
      if (Date.now() - seen < CONTROL_GRACE_MS) {
        return new Response("control key mismatch", { status: 403 });
      }
    }

    await this.state.storage.put({
      controlKey: key,
      controlSeenAt: Date.now(),
    });

    this.state.acceptWebSocket(server, ["control"]);

    // A host that reconnects should still see guests waiting for a data socket.
    // Do not replay an already-paired guest: a second host for the same slot can
    // otherwise replace the app's good connection and disconnect the guest when
    // the older socket closes.
    for (const guest of this.state.getWebSockets("guest")) {
      const meta = guest.deserializeAttachment() || {};
      if (meta.slot && this.state.getWebSockets(`host:${meta.slot}`).length === 0) {
        server.send(JSON.stringify({ type: "guest", slot: meta.slot }));
      }
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  acceptGuest(server, client) {
    if (this.state.getWebSockets("guest").length >= MAX_GUESTS) {
      server.accept();
      server.send(JSON.stringify({ type: "error", reason: "room_full" }));
      server.close(4006, "room full");
      return new Response(null, { status: 101, webSocket: client });
    }

    if (this.state.getWebSockets("control").length === 0) {
      server.accept();
      server.send(JSON.stringify({ type: "error", reason: "host_offline" }));
      server.close(4005, "host offline");
      return new Response(null, { status: 101, webSocket: client });
    }

    const slot = crypto.randomUUID();
    server.serializeAttachment({ role: "guest", slot });
    this.state.acceptWebSocket(server, ["guest", `guest:${slot}`]);

    for (const control of this.state.getWebSockets("control")) {
      control.send(JSON.stringify({ type: "guest", slot }));
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  acceptHost(url, server, client) {
    const slot = url.searchParams.get("slot") || "";
    const guests = this.state.getWebSockets(`guest:${slot}`);
    if (guests.length === 0) {
      server.accept();
      server.send(JSON.stringify({ type: "error", reason: "guest_gone" }));
      server.close(4004, "guest gone");
      return new Response(null, { status: 101, webSocket: client });
    }
    if (this.state.getWebSockets(`host:${slot}`).length > 0) {
      // Guest notifications can be repeated when a control socket reconnects.
      // Keep the established pair intact instead of attaching a duplicate host
      // whose later close event would tear down the guest as well.
      server.accept();
      server.send(JSON.stringify({ type: "error", reason: "slot_in_use" }));
      server.close(4009, "slot already attached");
      return new Response(null, { status: 101, webSocket: client });
    }

    server.serializeAttachment({ role: "host", slot });
    this.state.acceptWebSocket(server, ["host", `host:${slot}`]);

    // Flush anything the guest sent while it waited for this host socket.
    const queued = this.pending.get(slot) || [];
    this.pending.delete(slot);
    for (const message of queued) {
      server.send(message);
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    const meta = ws.deserializeAttachment() || {};
    if (!meta.role || meta.role === "control") {
      return;
    }
    const partner = this.partnerFor(meta);
    if (!partner) {
      // The peer is not attached yet. Hold the frames instead of dropping the
      // connection, otherwise the guest's first handshake is lost.
      const queue = this.pending.get(meta.slot) || [];
      if (queue.length < 64) {
        queue.push(message);
        this.pending.set(meta.slot, queue);
      }
      return;
    }
    try {
      partner.send(message);
    } catch {
      safeClose(ws, 1011, "relay error");
    }
  }

  async webSocketClose(ws, code, reason, wasClean) {
    const meta = ws.deserializeAttachment() || {};
    if (meta.role === "host" || meta.role === "guest") {
      this.pending.delete(meta.slot);
      const partner = this.partnerFor(meta);
      if (partner) {
        safeClose(partner, 1001, "peer disconnected");
      }
    }
    // Hibernatable WebSockets need an explicit reciprocal close. Echoing an
    // abnormal code such as 1006 is invalid, so acknowledge without a code.
    safeClose(ws);
  }

  async webSocketError(ws, error) {
    const meta = ws.deserializeAttachment() || {};
    if (meta.role === "host" || meta.role === "guest") {
      this.pending.delete(meta.slot);
      const partner = this.partnerFor(meta);
      if (partner) {
        safeClose(partner, 1011, "peer disconnected");
      }
    }
  }

  partnerFor(meta) {
    const tag =
      meta.role === "host" ? `guest:${meta.slot}` : `host:${meta.slot}`;
    return this.state.getWebSockets(tag)[0];
  }
}

function normalizeRoom(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 32);
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function safeClose(ws, code, reason) {
  try {
    if (code === undefined) {
      ws.close();
    } else {
      ws.close(code, reason);
    }
  } catch {
    // The socket is already closing.
  }
}
