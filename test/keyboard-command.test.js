const { test } = require("node:test");
const assert = require("node:assert/strict");
const { local, validate } = require("../app/commands");
test("Chinese text entry keeps the payload literal and never adds a keypress", () => {
  for (const [command, text] of [
    ["帮我输入你好世界", "你好世界"],
    ["请在输入框里输入：AbC 123，测试。", "AbC 123，测试。"],
    ["输入“  a B  ”。", "  a B  "],
    ["打字：按回车", "按回车"],
    ["帮我键入关闭这个页面", "关闭这个页面"],
    ["帮我输入hello@example.com", "hello@example.com"],
    ["輸入「明天見！」", "明天見！"],
    ["请你帮我输入一二三🙂", "一二三🙂"],
    ["输入：你好，然后发送", "你好，然后发送"],
  ])
    assert.deepEqual(validate([local(command, "zh-Hans")]), [
      { action: "type", text },
    ]);
});
test("Chinese key names and keyboard shortcuts use validated chords", () => {
  for (const [command, text] of [
    ["按回车键", "enter"],
    ["按下空格", "space"],
    ["按一下退格键", "backspace"],
    ["按 Tab", "tab"],
    ["按 Ctrl 加 A", "ctrl+a"],
    ["请帮我按下Control+Shift+V", "ctrl+shift+v"],
    ["按 Ctrl 加 回车键", "ctrl+enter"],
    ["全选", "primary+a"],
    ["帮我粘贴", "primary+v"],
    ["撤销", "primary+z"],
    ["按一下 A 键", "a"],
  ])
    assert.deepEqual(validate([local(command, "zh-Hans")]), [
      { action: "press", text },
    ]);
});
test("invalid or negated requests never become local key presses", () => {
  for (const text of [
    "不要输入你好",
    "输入框在哪",
    "帮我输入法切换",
    "别按回车",
    "不要帮我粘贴",
    "按回车然后点击",
    "按Ctrl++A",
    "你会按回车吗",
    "输入",
    "按Ctrl",
    "按右键",
    "按回车？",
  ])
    assert.equal(local(text, "zh-Hans"), undefined, text);
  assert.equal(local("输入你好", "ja"), undefined);
});
