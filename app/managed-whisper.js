const { spawn } = require("node:child_process");
const { join } = require("node:path");
const { homedir } = require("node:os");
const { existsSync } = require("node:fs");
const { bundled } = require("./windows-runtime");
const cwd = join(
  process.env.LOCALAPPDATA || homedir(),
  "ScreenRipper",
  "whisper",
);
function configured() {
  if (process.platform !== "win32") return false;
  if (process.env.SCREEN_RIPPER_MANAGE_WHISPER !== undefined)
    return process.env.SCREEN_RIPPER_MANAGE_WHISPER === "1";
  return (
    bundled &&
    existsSync(join(cwd, "whisper-server.exe")) &&
    existsSync(join(cwd, "models", "ggml-small.bin"))
  );
}
const { setTimeout: delay } = require("node:timers/promises");
const { endpoint, ready } = require("./local-services");
function managedWhisper(request = fetch, start = launch, enabled = configured) {
  let pending,
    child,
    closed = false;
  async function recover() {
    if (!child) {
      const next = start();
      child = next;
      const clear = () => {
        if (child === next) child = null;
      };
      next.once("error", clear);
      next.once("exit", clear);
    }
    for (let i = 0; i < 36 && child && !closed; i++) {
      await delay(150);
      if (!child || closed) break;
      try {
        await ready("whisper", request, AbortSignal.timeout(400));
        return;
      } catch {}
    }
    throw Error("Whisper failed to start");
  }
  return {
    async request(url, options) {
      try {
        return await request(url, options);
      } catch (error) {
        const base = endpoint("whisper");
        if (
          closed ||
          !enabled() ||
          base !== "http://127.0.0.1:8178" ||
          (url !== base + "/health" && url !== base + "/inference") ||
          error.cause?.code !== "ECONNREFUSED"
        )
          throw error;
        options?.signal?.throwIfAborted();
        pending ??= recover().finally(() => {
          pending = null;
        });
        try {
          await pending;
        } catch {
          throw error;
        }
        options?.signal?.throwIfAborted();
        if (closed) throw error;
        return request(url, options);
      }
    },
    close() {
      closed = true;
      child?.kill();
    },
  };
}
function launch() {
  const env = {};
  for (const name of [
    "SystemRoot",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "LOCALAPPDATA",
  ])
    if (process.env[name]) env[name] = process.env[name];
  return spawn(
    join(cwd, "whisper-server.exe"),
    [
      "--host",
      "127.0.0.1",
      "--port",
      "8178",
      "-m",
      "models/ggml-small.bin",
      "-nt",
      "-t",
      "6",
      "--language",
      "auto",
    ],
    { cwd, env, windowsHide: true, stdio: "ignore" },
  );
}
module.exports = { ...managedWhisper(), managedWhisper, configured };
