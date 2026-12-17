const fs = require("node:fs");
const { parseAliases } = require("./desktop-launch");
function read(file, initial = "") {
  try {
    if (!fs.existsSync(file)) {
      parseAliases(initial);
      fs.writeFileSync(file, initial, { flag: "wx", mode: 0o600 });
    }
    const info = fs.lstatSync(file);
    if (!info.isFile() || info.size > 16000) return "";
    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    parseAliases(text);
    return text;
  } catch {
    return "";
  }
}
function write(file, value) {
  parseAliases(value);
  const temp = file + "." + require("node:crypto").randomUUID() + ".tmp";
  fs.writeFileSync(temp, value, { flag: "wx", mode: 0o600 });
  try {
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}
module.exports = { read, write };
