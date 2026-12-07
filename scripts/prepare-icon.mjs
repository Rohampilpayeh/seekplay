import sharp from "sharp";

// Crop the supplied artwork to its app tile, then remove the baked-in black corner pixels. Real
// alpha transparency keeps the tile rounded in the Windows taskbar, tray, installer and app logo.
const size = 1024;
const roundedMask = Buffer.from(
  `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${size}" height="${size}" rx="224" ry="224" fill="white"/>
  </svg>`,
);

await sharp("icon-source.png")
  .resize(size, size, { fit: "fill" })
  .ensureAlpha()
  .composite([{ input: roundedMask, blend: "dest-in" }])
  .png({ compressionLevel: 9 })
  .toFile("icon-cropped.png");

console.log("wrote icon-cropped.png with transparent rounded corners");
