const { spawn } = require("node:child_process");
const { python, helper } = require("./windows-runtime");
const { existsSync } = require("node:fs");
const { createInterface } = require("node:readline");
function createChain() {
  let child,
    pending,
    cooldown = 0;
  function close() {
    const old = child;
    child = null;
    pending?.(null);
    old?.kill();
  }
  function open() {
    const env = { LANGCHAIN_TRACING_V2: "false", LANGSMITH_TRACING: "false" };
    for (const key of [
      "SystemRoot",
      "TEMP",
      "TMP",
      "USERPROFILE",
      "LOCALAPPDATA",
      "APPDATA",
      "WINDIR",
    ])
      if (process.env[key]) env[key] = process.env[key];
    const proc = spawn(python, ["-I", "-B", "-u", helper("desktop_chain.py")], {
      windowsHide: true,
      env,
      stdio: ["pipe", "pipe", "ignore"],
    });
    child = proc;
    const fail = () => {
      if (proc === child) {
        cooldown = Date.now() + 15000;
        close();
      }
    };
    proc.on("error", fail).on("exit", fail);
    proc.stdin.on("error", fail);
    proc.stdout.on("error", fail);
    createInterface({ input: proc.stdout }).on("line", (line) => {
      if (child !== proc || !pending) return;
      try {
        pending(JSON.parse(line));
      } catch {
        fail();
      }
    });
  }
  function run(payload) {
    if (
      pending ||
      process.platform !== "win32" ||
      cooldown > Date.now() ||
      !existsSync(python)
    )
      return Promise.resolve(null);
    const cold = !child;
    if (!child) open();
    return new Promise((resolve) => {
      const timer = setTimeout(
        () => {
          cooldown = Date.now() + 15000;
          close();
        },
        cold ? 5000 : 1200,
      );
      pending = (result) => {
        clearTimeout(timer);
        pending = null;
        resolve(result);
      };
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  }
  async function snapshot(primary) {
    const target = primary(),
      { width, height } = target.bounds;
    const size = [width, height].map((n) => Math.round(n * target.scaleFactor));
    const jpeg = await run({ op: "frame", size });
    const now = primary();
    if (
      now.id !== target.id ||
      now.scaleFactor !== target.scaleFactor ||
      now.bounds.width !== width ||
      now.bounds.height !== height
    )
      throw Error("Display changed. Ask again.");
    return typeof jpeg === "string" && jpeg.startsWith("/9j/")
      ? "data:image/jpeg;base64," + jpeg
      : null;
  }
  return { run, close, snapshot };
}
module.exports = { createChain };
