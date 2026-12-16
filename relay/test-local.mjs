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

function nextClose(socket, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for close")), timeout);
    socket.addEventListener(
      "close",
      (event) => {
        clearTimeout(timer);
        resolve(event);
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

  // The control notice can arrive before the guest's open event resolves.
  const noticePromise = nextMessage(control);
  const guest = await open(wsUrl({ room: ROOM, role: "guest", token: "" }));
  // SeekPlay's guest writes its handshake as soon as the socket opens, before
  // the host's data socket exists. This is the race the relay must survive.
  guest.send(new Uint8Array([1, 2, 3, 4]));

  const notice = JSON.parse(await noticePromise);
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

  // Reconnecting control must not replay a guest who already has a host.
  const replacementControl = await open(
    wsUrl({ room: ROOM, role: "control", key: "local-test-key" }),
  );
  const replayed = await nextMessage(replacementControl, 300).then(
    () => true,
    () => false,
  );
  if (replayed) throw new Error("paired guest was replayed to replacement control");

  // Even if a client retries the slot explicitly, a duplicate host must not
  // replace the live pair or disconnect the guest when it closes.
  let guestClosed = false;
  guest.addEventListener("close", () => {
    guestClosed = true;
  });
  const duplicate = await open(
    wsUrl({ room: ROOM, role: "host", slot: notice.slot, token: "" }),
  );
  const duplicateClose = nextClose(duplicate);
  const duplicateError = JSON.parse(await nextMessage(duplicate));
  if (duplicateError.reason !== "slot_in_use") {
    throw new Error(`unexpected duplicate-host response: ${JSON.stringify(duplicateError)}`);
  }
  if ((await duplicateClose).code !== 4009) {
    throw new Error("duplicate host did not close with slot_in_use");
  }
  host.send(new Uint8Array([6, 5, 4]));
  const stillConnected = new Uint8Array(await nextMessage(guest));
  if (guestClosed || stillConnected.join(",") !== "6,5,4") {
    throw new Error("duplicate host attachment disconnected the guest");
  }

  const guestClose = nextClose(guest);
  host.close(1000, "test complete");
  if (!(await guestClose).wasClean) {
    throw new Error("relay did not complete the guest closing handshake");
  }
  control.close();
  replacementControl.close();
  console.log(`relay ok, including duplicate-host and clean-close protection: ${ROOM}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
