/**
 * Local smoke test for the relay Worker.
 *
 * Run `npx wrangler dev --local --port 8787` in another terminal, then:
 *   node relay/test-local.mjs
 */

const BASE = process.env.RELAY_BASE || "http://127.0.0.1:8787";
const ROOM = `TEST-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

function wsUrl(params) {
  const url = new URL("/ws", BASE);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

function open(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => resolve(socket);
    socket.onerror = () => reject(new Error(`could not open ${url}`));
  });
}

function nextMessage(socket, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for a frame")), timeout);
    socket.addEventListener(
      "message",
      (event) => {
        clearTimeout(timer);
        resolve(event.data);
      },
      { once: true },
    );
  });
}

async function waitForRelay() {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const response = await fetch(new URL("/health", BASE));
      if (response.ok) return;
    } catch {
      // The dev server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`relay did not start at ${BASE}`);
}

async function main() {
  await waitForRelay();

  const control = await open(wsUrl({ room: ROOM, role: "control", key: "local-test-key" }));

  const guest = await open(wsUrl({ room: ROOM, role: "guest", token: "" }));
  // SeekPlay's guest writes its handshake as soon as the socket opens, before
  // the host's data socket exists. This is the race the relay must survive.
  guest.send(new Uint8Array([1, 2, 3, 4]));

  const notice = JSON.parse(await nextMessage(control));
  if (notice.type !== "guest" || !notice.slot) {
    throw new Error(`unexpected control notice: ${JSON.stringify(notice)}`);
  }

  const host = await open(
    wsUrl({ room: ROOM, role: "host", slot: notice.slot, token: "" }),
  );

  const up = new Uint8Array(await nextMessage(host));
  if (up.join(",") !== "1,2,3,4") throw new Error(`early guest->host mismatch: ${up}`);

  host.send(new Uint8Array([9, 8, 7]));
  const down = new Uint8Array(await nextMessage(guest));
  if (down.join(",") !== "9,8,7") throw new Error(`host->guest mismatch: ${down}`);

  const status = await (await fetch(new URL(`/status?room=${ROOM}`, BASE))).json();
  if (!status.host || status.guests < 1) {
    throw new Error(`unexpected status: ${JSON.stringify(status)}`);
  }

  host.close();
  guest.close();
  control.close();
  console.log(`relay ok: ${ROOM}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
