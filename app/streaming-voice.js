const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { join } = require("node:path");
const { python, streamRoot: root, helper } = require("./windows-runtime");
const { existsSync } = require("node:fs");
const commands = [
  "向下滚动",
  "向上滚动",
  "往下翻一页",
  "往上翻一页",
  "打开浏览器",
  "打开计算器",
  "打开下载文件夹",
  "打开文档文件夹",
  "打开文件资源管理器",
  "打开记事本",
  "打开系统设置",
  "切换窗口",
  "关闭这个页面",
  "关闭这个窗口",
  "按回车键",
  "按退格键",
  "按空格键",
  "切换到下一个标签页",
  "切换到上一个标签页",
  "新建标签页",
  "返回上一页",
  "点击地址栏",
  "点击搜索框",
  "点击这里",
  "双击这里",
  "双击打开WorkBuddy",
  "双击打开千问",
  "右击这里",
  "聚焦地址栏",
  "放大页面",
  "缩小页面",
  "滚动到顶部",
  "滚动到底部",
];
function predict(text) {
  const prefix = text
    .replace(/^(?:请)?(?:帮我|给我)?/u, "")
    .replaceAll(" ", "");
  if (prefix.length < 2) return "";
  const matches = commands.filter((t) => t.startsWith(prefix));
  return matches.length === 1 ? matches[0].slice(prefix.length) : "";
}
function streamAvailable() {
  const model = join(
    root,
    "sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-int8-2026-06-05",
  );
  return (
    process.platform === "win32" &&
    existsSync(python) &&
    existsSync(helper("streaming_voice.py")) &&
    existsSync(join(root, "silero_vad.onnx")) &&
    [
      "tokens.txt",
      "encoder.int8.onnx",
      "decoder.onnx",
      "joiner.int8.onnx",
    ].every((name) => existsSync(join(model, name)))
  );
}
function openStream(onEvent) {
  if (!streamAvailable()) return null;
  const env = {};
  for (const key of [
    "SystemRoot",
    "WINDIR",
    "USERPROFILE",
    "LOCALAPPDATA",
    "TEMP",
    "TMP",
  ])
    if (process.env[key]) env[key] = process.env[key];
  const child = spawn(
    python,
    ["-I", "-B", "-u", helper("streaming_voice.py"), root],
    { windowsHide: true, env, stdio: ["pipe", "pipe", "ignore"] },
  );
  let generation = 1,
    started = false,
    closed = false,
    watchdog,
    lastPulse = 0,
    lastWrite = 0;
  const init = Promise.withResolvers();
  const boot = setTimeout(fail, 6000);
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(boot);
    clearTimeout(watchdog);
    init.resolve(false);
    child.kill();
  }
  function fail() {
    if (closed) return;
    close();
    if (started) onEvent("failure");
  }
  child.on("error", fail).on("exit", fail);
  child.stdin.on("error", fail);
  child.stdout.on("error", fail);
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (closed) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return fail();
    }
    const [id, kind, text] = msg;
    if (kind === "ready" && !started) {
      started = true;
      clearTimeout(boot);
      init.resolve(true);
      return;
    }
    if (id !== generation || !started) return;
    lastPulse = Date.now();
    if (kind !== "alive") onEvent(kind, text);
  });
  return {
    ready: init.promise,
    close,
    reset() {
      generation++;
      clearTimeout(watchdog);
      watchdog = null;
    },
    push(bytes) {
      if (closed || !started || bytes.byteLength !== 640) return;
      if (child.stdin.writableLength > 64000) return fail();
      if (Date.now() - lastWrite > 1000) lastPulse = Date.now();
      lastWrite = Date.now();
      const packet = Buffer.allocUnsafe(644);
      packet.writeUInt32LE(generation);
      Buffer.from(bytes).copy(packet, 4);
      child.stdin.write(packet);
      if (!watchdog) {
        lastPulse = Date.now();
        watchdog = setInterval(() => {
          if (Date.now() - lastWrite < 1000 && Date.now() - lastPulse > 3500)
            fail();
        }, 1000);
      }
    },
  };
}
module.exports = { openStream, predict, streamAvailable };
