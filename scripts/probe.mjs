import { spawn } from "node:child_process";

const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const port = 9334;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const child = spawn(
  chrome,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${port}`,
    "--user-data-dir=C:/Users/Admin/AppData/Local/Temp/seekplay-probe",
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
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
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
await send("Page.navigate", { url: "http://localhost:5183/" });
await wait(5000);
const result = await send("Runtime.evaluate", {
  expression: `JSON.stringify({
    aside: document.querySelector('aside')?.getBoundingClientRect().toJSON(),
    nav: document.querySelector('nav[aria-label="Primary"]')?.getBoundingClientRect().toJSON(),
    links: [...document.querySelectorAll('nav[aria-label="Primary"] a')].slice(0, 9).map((a) => ({
      label: a.getAttribute('aria-label'),
      rect: a.getBoundingClientRect().toJSON(),
      cls: a.className,
      display: getComputedStyle(a).display,
      margin: getComputedStyle(a).margin,
    })),
  }, null, 2)`,
  returnByValue: true,
});
console.log(result.result?.result?.value);
ws.close();
child.kill();
setTimeout(() => process.exit(0), 300);
