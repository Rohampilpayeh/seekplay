import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import ffmpegPath from "ffmpeg-static";
import ffprobe from "@ffprobe-installer/ffprobe";

const output = path.resolve("src-tauri/binaries");
fs.mkdirSync(output, { recursive: true });

// Platform-specific binary extensions
const isWindows = os.platform() === "win32";
const ext = isWindows ? ".exe" : "";

if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
  const install = spawnSync(process.execPath, [path.resolve("node_modules/ffmpeg-static/install.js")], {
    stdio: "inherit",
  });
  if (install.status !== 0) throw new Error("FFmpeg could not be downloaded.");
}

const tools = [
  ["ffmpeg", ffmpegPath],
  ["ffprobe", ffprobe.path],
];

for (const [name, source] of tools) {
  if (!source || !fs.existsSync(source)) {
    throw new Error(`The ${name} binary is missing. Run npm install before building SeekPlay.`);
  }
  const destination = path.join(output, `${name}${ext}`);
  fs.copyFileSync(source, destination);
  // Ensure executable permissions on Unix-like systems
  if (!isWindows) {
    fs.chmodSync(destination, 0o755);
  }
  const version = spawnSync(destination, ["-version"], { encoding: "utf8" });
  if (version.status !== 0) {
    throw new Error(`The bundled ${name} binary could not be started.`);
  }
  fs.writeFileSync(path.join(output, `${name}-version.txt`), version.stdout, "utf8");
}

fs.copyFileSync(
  path.resolve("node_modules/ffmpeg-static/LICENSE"),
  path.join(output, "FFMPEG-LICENSE.txt"),
);
fs.writeFileSync(
  path.join(output, "MEDIA-TOOLS-NOTICE.txt"),
  [
    "SeekPlay uses unmodified FFmpeg and FFprobe executables for subtitle extraction and frame capture.",
    "FFmpeg is free software licensed under the GNU GPL version 3 or later for this build.",
    "Project: https://ffmpeg.org/",
    "Source and build information: https://github.com/BtbN/FFmpeg-Builds",
    "The exact binary versions and the license are included beside this notice.",
    "These tools are invoked as separate processes; SeekPlay does not link against FFmpeg libraries.",
    "",
  ].join("\n"),
  "utf8",
);

console.log(`Prepared bundled FFmpeg and FFprobe media tools for ${os.platform()}.`);
