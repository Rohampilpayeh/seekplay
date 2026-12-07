import fs from "node:fs";
import sharp from "sharp";

const file = fs.readFileSync("src-tauri/icons/icon.ico");
const count = file.readUInt16LE(4);
for (let index = 0; index < count; index += 1) {
  const entry = 6 + index * 16;
  const size = file.readUInt8(entry) || 256;
  const length = file.readUInt32LE(entry + 8);
  const offset = file.readUInt32LE(entry + 12);
  const { data, info } = await sharp(file.subarray(offset, offset + length))
    .raw()
    .toBuffer({ resolveWithObject: true });
  console.log(`${size}: ${info.channels} channels, corner alpha=${data[3]}`);
}
