const fs = require("node:fs");
const { Resvg } = require("@resvg/resvg-js");
const svg = fs.readFileSync("assets/icon.svg");
const render = (width) =>
  new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
fs.writeFileSync("assets/tray.png", render(36));
fs.writeFileSync("assets/icon.png", render(1024));
const sizes = [16, 24, 32, 48, 64, 128, 256];
const table = Buffer.alloc(6 + 16 * sizes.length);
table.writeUInt16LE(1, 2);
table.writeUInt16LE(sizes.length, 4);
let offset = table.length;
const images = sizes.map((size, i) => {
  const data = render(size),
    pos = 6 + 16 * i;
  table[pos] = table[pos + 1] = size % 256;
  table.writeUInt16LE(1, pos + 4);
  table.writeUInt16LE(32, pos + 6);
  table.writeUInt32LE(data.length, pos + 8);
  table.writeUInt32LE(offset, pos + 12);
  offset += data.length;
  return data;
});
fs.writeFileSync("assets/screen-ripper.ico", Buffer.concat([table, ...images]));
