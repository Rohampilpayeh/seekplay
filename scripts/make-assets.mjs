import fs from "node:fs";
import sharp from "sharp";

fs.mkdirSync("src/assets", { recursive: true });
fs.mkdirSync("public", { recursive: true });

await sharp("icon-cropped.png")
  .resize(128, 128, { fit: "cover" })
  .png({ compressionLevel: 9 })
  .toFile("src/assets/app-icon.png");

await sharp("icon-cropped.png")
  .resize(256, 256, { fit: "cover" })
  .png({ compressionLevel: 9 })
  .toFile("public/app-icon.png");

console.log("wrote src/assets/app-icon.png and public/app-icon.png");
