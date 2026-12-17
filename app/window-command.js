const { setTimeout: delay } = require("node:timers/promises");

// A local command only. Model-generated tool calls cannot supply a window handle.
function normalizeClose(text) {
  return text
    .trim()
    .replace(/[ \t　]/gu, "")
    .replace(/[。！!，,.]+$/u, "")
    .replace(
      /[關閉這個當頁幫請給視軟應]/gu,
      (ch) =>
        ({
          關: "关",
          閉: "闭",
          這: "这",
          個: "个",
          當: "当",
          頁: "页",
          幫: "帮",
          請: "请",
          給: "给",
          視: "视",
          軟: "软",
          應: "应",
        })[ch],
    )
    .replace(
      /^(?:嗯|呃|那个)?[，,]?(?:请你?|麻烦你?|麻煩你?)?(?:你?帮我|给我)?[，,]?/u,
      "",
    )
    .replace(/^(关闭|关掉|关了|关)(?:一下)?[，,]?/u, "$1")
    .replace(/这(?:一|1)个/gu, "这个")
    .replace(/(这个|当前的?)[，,]/u, "$1")
    .replace(/(?:一下|吧|啊|呀|呢|啦)$/u, "");
}
const object =
  "(?:这个|当前的?|这|现在的)?(?:页面|界面|窗口|视窗|软件|软體|应用|应用程序|文件夹|資料夾)";
const closePattern = new RegExp(
  "^(?:(?:关闭|关掉|关了|关)" +
    object +
    "|(?:把|将)" +
    object +
    "(?:关闭|关掉|关了)|" +
    object +
    "(?:关闭|关掉))$",
  "u",
);
function isCloseWindow(text) {
  return closePattern.test(normalizeClose(text));
}
function isCloseFragment(text) {
  return /^(?:(?:关|关闭|关掉|关了)(?:这|这个|当|当前的?|这一|这个页|这个窗)?|把(?:这|这个|当前)?(?:页面|窗口)?)$/u.test(
    normalizeClose(text),
  );
}
async function closeWindow(driver, guard, target, wait = delay) {
  if (!target) return "未关闭，请先选中要关闭的软件窗口再说一次。";
  const changed = "前台窗口已变化，已取消关闭。";
  const { signal } = guard;
  if (signal.aborted || driver.windowState(target) !== "active") return changed;
  const step = { action: "close_window", text: target.title || target.name };
  if (guard.asks(step) && !(await guard.approve({ step, signal })))
    return "已取消关闭窗口。";
  if (signal.aborted || driver.windowState(target) !== "active") return changed;
  if (driver.typing() || driver.mouseHeld())
    return "正在操作键盘或鼠标，已取消关闭。";
  if (!driver.requestClose(target))
    return "系统未接受关闭请求，请检查窗口或权限。";
  for (let i = 0; i < 14 && !signal.aborted; i++) {
    await wait(50);
    const state = driver.windowState(target);
    if (state === "closed") return "已关闭当前窗口。";
    if (state === "hidden") return "窗口已隐藏到后台。";
  }
  return "已请求关闭，窗口仍在。请检查是否有保存提示。";
}
module.exports = { isCloseWindow, isCloseFragment, closeWindow };
