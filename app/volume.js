const { execFile } = require("node:child_process");
const { python, helper } = require("./windows-runtime");

function number(value) {
  if (/^\d{1,3}(?:\.\d+)?$/.test(value)) return Number(value);
  if (value === "一百" || value === "百") return 100;
  const digits = "零一二三四五六七八九";
  if (value.length === 1 && digits.includes(value))
    return digits.indexOf(value);
  const tens = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(value);
  if (tens)
    return (digits.indexOf(tens[1]) || 1) * 10 + digits.indexOf(tens[2]);
  return NaN;
}
function amount(value) {
  if (/^(?:一?半|半数)$/.test(value)) return { fraction: 0.5 };
  if (value === "最大" || value === "满格") return { fraction: 1 };
  if (value === "最小") return { fraction: 0 };
  const fraction = /^(.+?)分之(.+)$/.exec(value);
  if (fraction)
    return {
      fraction: number(fraction[2]) / number(fraction[1]),
      percent: fraction[1] === "百" || fraction[1] === "100",
    };
  const slash = /^(\d+)\/(\d+)$/.exec(value);
  if (slash) return { fraction: Number(slash[1]) / Number(slash[2]) };
  if (value.endsWith("成"))
    return { fraction: number(value.slice(0, -1)) / 10 };
  if (value.endsWith("倍")) return { fraction: number(value.slice(0, -1)) };
  return {
    fraction: number(value.replace(/(?:%|个百分点|格|个点)$/u, "")) / 100,
    percent: true,
  };
}
function volumeCommand(input) {
  const text = input
    .normalize("NFKC")
    .replace(/[\s,，]/gu, "")
    .replaceAll("两", "二")
    .replaceAll("調", "调")
    .replace(/^(?:请你?|麻烦你?)?(?:你?帮我|给我)?(?:把|将)?/u, "")
    .replace(/(?:一下|吧|啊|呀)?[。.!！]?$/u, "");
  const subject =
    "(?:(?:这台)?(?:电脑|系统|扬声器|喇叭|耳机|主)的?)?(?:音量|声音)";
  if (
    new RegExp("^(?:查询|查看|告诉我)(?:现在|当前)?的?" + subject + "$").test(
      text,
    )
  )
    return { op: "read" };
  if (
    new RegExp(
      "^(?:查询|查看|告诉我)?(?:现在|当前)?的?" +
        subject +
        "(?:现在|当前)?(?:是|有)?(?:多少|多大)[?？]?$",
    ).test(text)
  )
    return { op: "read" };
  if (/^(?:(?:电脑|系统)(?:音量|声音)?)?(?:开启|打开)?静音$/.test(text))
    return { op: "mute", muted: true };
  if (/^(?:电脑|系统)?(?:取消静音|解除静音|关闭静音|恢复声音)$/.test(text))
    return { op: "mute", muted: false };
  const body = text.replace(new RegExp("^" + subject), "");
  const before = /^(调低|调小|降低|减小|调高|调大|提高|增大|增加|减少)/.exec(
    text,
  );
  if (body === text && !before) return;
  const phrase = before
    ? text.replace(new RegExp("^(" + before[1] + ")" + subject), "$1")
    : body;
  if (phrase === text) return;
  const match =
    /^(调低|调小|降低|减小|调高|调大|提高|增大|增加|减少|设置|设定|设|调节|调整|调|变|改|降|升|开|放大|缩小|大|小)(?:一下)?(至|成|到|为)?((?:现在|目前|原来|之前|当前|现有|此时)(?:音量|声音)?的?)?(.*)$/u.exec(
      phrase,
    );
  if (!match) return;
  const [, verb, to, relative, value] = match;
  const direction = /低|小|降|减/.test(verb)
    ? -1
    : /高|大|升|增/.test(verb)
      ? 1
      : 0;
  if (!to && direction && /^(?:一点点?|一些|点|一点儿|一下)?$/.test(value))
    return { op: "add", value: direction * 0.05 };
  const { fraction, percent } = amount(value);
  const ratio =
    !!relative || value.endsWith("倍") || (direction && !to && !percent);
  if (
    !Number.isFinite(fraction) ||
    fraction < 0 ||
    fraction > (value.endsWith("倍") ? 10 : 1)
  )
    return { op: "unknown" };
  if (!to && direction)
    return ratio
      ? { op: "scale", value: Math.max(0, 1 + direction * fraction) }
      : { op: "add", value: direction * fraction };
  return { op: ratio ? "scale" : "set", value: fraction };
}
function targetFor(before, command) {
  if (command.op === "mute") return { muted: command.muted };
  const level =
    command.op === "scale"
      ? before.level * command.value
      : command.op === "add"
        ? before.level + command.value
        : command.value;
  return {
    level: Math.min(100, Math.max(0, Math.round(level * 100 + 1e-5))) / 100,
  };
}
function audio(request, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      python,
      ["-I", "-B", helper("volume.py")],
      { signal, windowsHide: true, timeout: 3000 },
      (error, output) => {
        if (error) return reject(error);
        try {
          resolve(JSON.parse(output));
        } catch (e) {
          reject(e);
        }
      },
    );
    child.stdin.on("error", reject);
    child.stdin.end(JSON.stringify(request) + "\n");
  });
}
const label = ({ level, muted }) =>
  Math.round(level * 100) + "%" + (muted ? "（静音）" : "");
async function runVolume(command, guard, io = audio) {
  if (command.op === "unknown")
    return "没听清音量数值，请说“音量调到百分之三十”或“音量调到现在的一半”。";
  const { signal } = guard;
  try {
    const before = await io({}, signal);
    signal.throwIfAborted();
    if (command.op === "read") return "当前系统音量 " + label(before);
    const target = targetFor(before, command);
    const step = {
      action: "volume",
      text: label(before) + " → " + label({ ...before, ...target }),
    };
    if (guard.asks(step) && !(await guard.approve({ step, signal })))
      return "已取消调整音量。";
    signal.throwIfAborted();
    const after = await io({ before, target }, signal);
    if (after.changed) return "音量或输出设备已变化，未调整。";
    return "系统音量 " + label(before) + " → " + label(after);
  } catch {
    return signal.aborted
      ? "已取消调整音量。"
      : "无法访问系统音量，请检查默认音频输出设备。";
  }
}
module.exports = { volumeCommand, runVolume, targetFor };
