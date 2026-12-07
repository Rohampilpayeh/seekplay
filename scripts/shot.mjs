import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const port = 9335;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const child = spawn(
  chrome,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${port}`,
    "--user-data-dir=C:/Users/Admin/AppData/Local/Temp/seekplay-shot",
    "--no-first-run",
    "--window-size=1440,1000",
    "about:blank",
  ],
  { stdio: "ignore" },
);
for (let i = 0; i < 40; i++) {
  await wait(250);
  try {
    await fetch(`http://127.0.0.1:${port}/json/version`);
    break;
  } catch {}
}
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 1;
const pending = new Map();
const errors = [];
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
  if (msg.method === "Runtime.exceptionThrown") {
    errors.push(msg.params?.exceptionDetails?.exception?.description ?? "exception");
  }
  if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
    errors.push(msg.params.entry.text);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const callId = id++;
    pending.set(callId, resolve);
    ws.send(JSON.stringify({ id: callId, method, params }));
  });
await new Promise((resolve) => ws.addEventListener("open", resolve));
await send("Runtime.enable");
await send("Log.enable");
await send("Page.enable");
mkdirSync("tmp-shots", { recursive: true });

const routes = process.argv.slice(2);
for (const route of routes) {
  errors.length = 0;
  await send("Page.navigate", { url: `http://localhost:5183/#/${route.replace(/^\//, "")}` });
  await wait(2500);
  const text = await send("Runtime.evaluate", {
    expression: "document.body.innerText.slice(0, 400)",
    returnByValue: true,
  });
  const shot = await send("Page.captureScreenshot", { format: "png" });
  const name = route.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
  const file = `tmp-shots/${name}.png`;
  const { writeFileSync } = await import("node:fs");
  writeFileSync(file, Buffer.from(shot.result.data, "base64"));
  console.log(
    JSON.stringify({
      route,
      file,
      errors: [...errors],
      text: String(text.result?.result?.value ?? "").replace(/\n+/g, " | ").slice(0, 220),
    }),
  );
}
ws.close();
child.kill();
setTimeout(() => process.exit(0), 300);
