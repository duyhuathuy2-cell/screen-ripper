const { join } = require("node:path");

const { existsSync } = require("node:fs");

const embedded =
  process.resourcesPath && join(process.resourcesPath, "runtime");
const bundled =
  !!embedded && existsSync(join(embedded, "python", "python.exe"));
const runtime = bundled ? embedded : join(__dirname, "..", "dist", "runtime");
const python = join(runtime, "python", "python.exe");
const streamRoot = join(runtime, "stream");
function helper(name) {
  return join(
    __dirname.replace(/app\.asar([\\/])/, "app.asar.unpacked$1"),
    name,
  );
}
module.exports = { python, streamRoot, helper, bundled };
