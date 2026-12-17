// Only an explicit user command can resolve an installed shortcut. Model tools
// have no access to link paths or to this launcher.
const { win32: path } = require("node:path");
const fs = require("node:fs");
const key = (value) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_-]/gu, "");
const aliases = new Map([
  ["workbody", "workbuddy"],
  ["workbady", "workbuddy"],
  ["workbadi", "workbuddy"],
  ["沃克巴迪", "workbuddy"],
  ["沃克巴蒂", "workbuddy"],
  ["work巴迪", "workbuddy"],
  ["qianwen", "千问"],
  ["qwen", "千问"],
  ["通义千问", "千问"],
  ["千問", "千问"],
  ["千文", "千问"],
  ["千问ai", "千问"],
  ["千问app", "千问"],
  ["钱问", "千问"],
  ["wps", "wpsoffice"],
  ["b站", "哔哩哔哩"],
  ["谷歌浏览器", "googlechrome"],
  ["wechat", "微信"],
  ["weixin", "微信"],
]);
const prefix = /^(?:请你?|麻烦你?)?(?:你?帮我|给我)?[，,]?(?:用鼠标|鼠标)?/u;
function commandText(input) {
  return input
    .normalize("NFKC")
    .replace(/\s+/gu, "")
    .replaceAll("雙擊", "双击")
    .replaceAll("打開", "打开")
    .replace(prefix, "")
    .replace(/(?:吧|一下)?[。！!.]?$/u, "");
}
function launchFragment(input) {
  return /^(?:双击(?:一下)?(?:打开|启动|打)?(?:桌面上?的?)?|(?:打开|启动|双击打开|双击)work)$/iu.test(
    commandText(input),
  );
}
function parseAliases(value = "") {
  if (typeof value !== "string" || value.length > 3000)
    throw Error("应用别名最多 3000 字。");
  const pairs = new Map();
  for (const row of value.split(/\r?\n/)) {
    if (!row.trim()) continue;
    const names = row.split(/[=＝]/u).map(key);
    if (
      names.length !== 2 ||
      names.some((n) => !n || n.length > 80 || /[\\/:*?"<>|]/u.test(n)) ||
      pairs.has(names[0])
    )
      throw Error("每行填写一个不重复的别名，例如“小千=千问”。");
    pairs.set(names[0], names[1]);
  }
  return pairs;
}
function request(input, custom = new Map()) {
  if (launchFragment(input)) return;
  const match =
    /^(双击(?:一下)?(?:打开|启动)?|打开|启动|运行|点开)(?:一下)?(桌面上?的?)?[「“"]?(.{1,80}?)[」”"]?(?:的?快捷方式|的?图标|这个软件)?$/u.exec(
      commandText(input),
    );
  if (!match) return;
  const name = key(match[3]);
  if (
    !name ||
    /^(?:这里|这儿|此处|当前位置|鼠标位置)$|然后|接着|之后|并且|不要|取消|[，,？?]/u.test(
      name,
    )
  )
    return;
  const id = custom.get(name) ?? aliases.get(name) ?? name;
  return {
    id,
    explicit:
      match[1].startsWith("双击") ||
      !!match[2] ||
      id === "workbuddy" ||
      id === "千问" ||
      custom.has(name),
  };
}
// Only enumerate subdirectories under the Start menu. Index names, not
// executable paths: links are validated again on each resolution.
function catalog(roots, files = fs) {
  const records = [];
  function scan(root, depth) {
    let entries;
    try {
      entries = files.readdirSync(root, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const name = typeof entry === "string" ? entry : entry.name;
      const file = path.join(root, name);
      if (typeof entry !== "string") {
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory() && depth > 0) scan(file, depth - 1);
        if (!entry.isFile()) continue;
      }
      if (!/\.lnk$/i.test(name)) continue;
      const label = name.slice(0, -4);
      if (/卸载|解除安装|uninstall|remove program/i.test(label)) continue;
      records.push({ label, file, id: key(label) });
    }
  }
  for (const root of roots)
    scan(root, /Start Menu[\\/]Programs$/i.test(root) ? 4 : 0);
  return records;
}
// Pass only known startup flags to the matching executable. Never execute
// arbitrary shortcut arguments, a shell command, or the shortcut itself.
function startupArgs(base, args = "") {
  if (!args.trim()) return [];
  const allowed = {
    "qianwen.exe": /^--launch-from=(?:desktopicon|startmenu)$/,
    "xlsmartui.exe": /^--xlsource=desktop$/,
    "msedge.exe": /^--source-shortcut-location=(?:taskbar|desktop)$/,
    "chrome.exe": /^--source-shortcut-location=(?:taskbar|desktop)$/,
    "ksolaunch.exe": /^\/prometheus \/fromksolaunch \/from=desktop_shortcut$/,
  };
  return allowed[base]?.test(args.trim()) ? args.trim().split(" ") : null;
}
function resolveLaunch(input, roots, readLink, files = fs, custom, records) {
  const query = request(input, custom);
  if (!query) return;
  const list = records ?? catalog(roots, files);
  const exact = list.filter((c) => c.id === query.id);
  const candidates = exact.length
    ? exact
    : list
        .filter((c) => query.id.length >= 2 && c.id.includes(query.id))
        .slice(0, 24);
  const found = new Map();
  for (const { file, label, id } of candidates) {
    try {
      const link = readLink(file);
      const exe = link.target,
        base = path.basename(exe).toLowerCase();
      const args = startupArgs(base, link.args);
      if (
        !args ||
        !/^[a-z]:\\.+\.exe$/i.test(exe) ||
        /^(?:cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|regsvr32|explorer|node|pythonw?|unins\d*|uninstall)\.exe$/i.test(
          base,
        ) ||
        (id === "workbuddy" && base !== "workbuddy.exe") ||
        (id === "千问" && base !== "qianwen.exe") ||
        (id !== "微信" && /^(?:weixin|wechat)\.exe$/i.test(base)) ||
        !files.statSync(exe).isFile() ||
        files.realpathSync.native(exe).toLowerCase() !== exe.toLowerCase()
      )
        continue;
      if (!found.has(exe.toLowerCase()))
        found.set(exe.toLowerCase(), { label, exe, args });
    } catch {
      continue;
    }
  }
  if (exact.length && found.size === 1) return found.values().next().value;
  if (found.size) {
    const choices = [...found.values()].slice(0, 5);
    const display = choices
      .map(
        (p, i) =>
          i +
          1 +
          ". " +
          p.label +
          (exact.length ? " (" + path.dirname(p.exe) + ")" : ""),
      )
      .join(" · ");
    return { choices, error: display + "。请在 15 秒内说“选第一个”或“取消”。" };
  }
  if (query.explicit || exact.length)
    return {
      error: exact.length
        ? "快捷方式无法安全启动，请检查目标或启动参数。"
        : "没找到匹配的应用。可以在偏好设置里添加应用别名。",
    };
}
function createLauncher(roots, readLink, files = fs, now = Date.now) {
  let records,
    expires = 0,
    pending;
  return {
    clear() {
      pending = undefined;
    },
    plan(input, custom) {
      const current = pending;
      pending = undefined;
      if (current && /^取消[。！!]?$/u.test(input.trim()))
        return { error: "已取消打开应用。" };
      const pick = /^(?:选|选择|打开)第?([一二三四五12345])个[。！!]?$/u.exec(
        input.replace(/\s/g, ""),
      );
      if (pick && current) {
        if (now() >= current.until)
          return { error: "选择已过期，请重新说出应用名。" };
        const index = Number(pick[1]) || "一二三四五".indexOf(pick[1]) + 1;
        const chosen = current.choices[index - 1];
        if (!chosen) return { error: "没有这个编号。" };
        const fresh = resolveLaunch(
          current.input,
          roots,
          readLink,
          files,
          custom,
          catalog(roots, files),
        );
        return (
          fresh?.choices?.find(
            (c) => c.exe === chosen.exe && c.label === chosen.label,
          ) ?? { error: "应用列表已变化，请重试。" }
        );
      }
      if (!request(input, custom)) return;
      if (!records || now() >= expires) {
        records = catalog(roots, files);
        expires = now() + 15000;
      }
      const result = resolveLaunch(
        input,
        roots,
        readLink,
        files,
        custom,
        records,
      );
      if (result?.choices)
        pending = { choices: result.choices, input, until: now() + 15000 };
      return result;
    },
  };
}
async function launch(plan, guard, open) {
  if (plan.error) return plan.error;
  const { signal } = guard;
  const step = { action: "open", text: plan.label + " · " + plan.exe };
  if (
    signal.aborted ||
    (guard.asks(step) && !(await guard.approve({ step, signal }))) ||
    signal.aborted
  )
    return "已取消打开软件。";
  const error = await open(plan.exe, plan.args ?? []);
  return error
    ? "未能打开 " + plan.label + "，请检查安装位置。"
    : "已请求打开 " + plan.label + "。";
}
module.exports = {
  parseAliases,
  createLauncher,
  launchFragment,
  request,
  resolveLaunch,
  launch,
};
