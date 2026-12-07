import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const output = "src-tauri/icons";
const sizes = [16, 24, 32, 48, 64, 128, 256];
const images = [];

for (const size of sizes) {
  const mask = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" rx="${size * 0.21875}" fill="white"/></svg>`,
  );
  const png = await sharp("icon-cropped.png")
    .resize(size, size, { fit: "fill", kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .composite([{ input: mask, blend: "dest-in" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
  images.push({ size, png });
}

// ICO entries use PNG image data, which preserves the full 8-bit alpha channel on Windows.
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
const directory = Buffer.alloc(images.length * 16);
let offset = header.length + directory.length;
images.forEach(({ size, png }, index) => {
  const entry = index * 16;
  directory.writeUInt8(size === 256 ? 0 : size, entry);
  directory.writeUInt8(size === 256 ? 0 : size, entry + 1);
  directory.writeUInt8(0, entry + 2);
  directory.writeUInt8(0, entry + 3);
  directory.writeUInt16LE(1, entry + 4);
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(png.length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  offset += png.length;
});
fs.writeFileSync(path.join(output, "icon.ico"), Buffer.concat([header, directory, ...images.map((image) => image.png)]));

for (const [file, size] of [
  ["32x32.png", 32],
  ["64x64.png", 64],
  ["128x128.png", 128],
  ["128x128@2x.png", 256],
  ["icon.png", 512],
]) {
  const mask = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" rx="${size * 0.21875}" fill="white"/></svg>`,
  );
  await sharp("icon-cropped.png")
    .resize(size, size, { fit: "fill", kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .composite([{ input: mask, blend: "dest-in" }])
    .png({ compressionLevel: 9 })
    .toFile(path.join(output, file));
}

console.log("Wrote alpha-correct icon.ico and Windows PNG assets");
