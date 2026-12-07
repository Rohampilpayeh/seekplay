import sharp from "sharp";

await sharp("tmp-home.png")
  .extract({ left: 0, top: 0, width: 110, height: 520 })
  .resize(330, 1560, { kernel: "nearest" })
  .toFile("tmp-sidebar.png");
console.log("ok");
