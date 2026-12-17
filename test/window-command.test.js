const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Guard } = require("../app/controls/guard");
const { isCloseWindow, closeWindow } = require("../app/window-command");

test("only a complete instruction to close a window matches", () => {
  for (const t of [
    "帮我关闭这个页面",
    "关闭这个页面",
    "关闭一下这个页面",
    "关闭这个界面",
    "关闭这个页面啊",
    "关闭这一个页面",
    "关闭这个，页面。",
    "你帮我把这个页面关了",
    "麻烦你帮我关掉当前的窗口吧",
    "请把这个窗口关掉",
    "关闭当前文件夹。",
    "关闭 窗口",
    "幫我關閉這個頁面",
  ])
    assert(isCloseWindow(t), t);
  for (const t of [
    "别关闭这个页面",
    "关闭页面吗",
    "关闭窗口然后打开微信",
    "关闭这个标签页",
    "帮我关闭",
    "关闭麦克风",
    "关闭全部窗口",
    "取消关闭窗口",
    "页面关了",
    "这个页面关闭了吗",
    "关闭这个页面的弹窗",
    "先不要关闭这个页面",
    "把鼠标移到关闭这个页面的按钮",
  ])
    assert(!isCloseWindow(t), t);
});
function fixture(mode = "never") {
  const target = { name: "test" },
    calls = [],
    driver = {
      typing: () => false,
      mouseHeld: () => false,
      windowState: () => (calls.length ? "closed" : "active"),
      requestClose: (t) => {
        calls.push(t);
        return true;
      },
    };
  const guard = new Guard({
    access: { close() {} },
    reviewMode: () => mode,
    approve: assert.fail,
  });
  return {
    guard,
    driver,
    calls,
    target,
    run: () => closeWindow(driver, guard, target, async () => {}),
  };
}
test("direct mode posts once, including when the window remains open", async () => {
  for (const [state, pattern] of [
    ["closed", /已关闭/],
    ["hidden", /隐藏/],
    ["active", /保存提示/],
  ]) {
    const { calls, driver, target, run } = fixture();
    driver.windowState = () => (calls.length ? state : "active");
    assert.match(await run(), pattern);
    assert.deepEqual(calls, [target]);
  }
});
test("approval, cancellation and focus changes are checked before posting", async () => {
  for (const option of ["yes", "no", "switch", "abort", "typing"]) {
    const { calls, guard, driver, run } = fixture("all");
    let asked = 0;
    guard.approve = async ({ step }) => {
      asked++;
      assert.equal(step.action, "close_window");
      if (option === "switch") driver.windowState = () => "background";
      if (option === "abort") guard.reset();
      if (option === "typing") driver.typing = () => true;
      return option !== "no";
    };
    await run();
    assert.equal(asked, 1);
    assert.equal(calls.length, option === "yes" ? 1 : 0);
  }
});
test("Windows foreground overrides stale renderer focus in both directions", () => {
  const { hasInputFocus } = require("../app/visibility");
  const handle = Buffer.alloc(8);
  handle.writeBigUInt64LE(32n);
  const bar = { isFocused: () => true, getNativeWindowHandle: () => handle };
  assert.equal(hasInputFocus(bar, 36n), false);
  assert.equal(hasInputFocus(bar, null), true);
  bar.isFocused = () => false;
  assert.equal(hasInputFocus(bar, 32n), true);
});
