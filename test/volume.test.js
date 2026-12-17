const { test } = require("node:test");
const assert = require("node:assert/strict");
const { volumeCommand, runVolume, targetFor } = require("../app/volume");
const { mutates } = require("../app/controls/guard");
const phrase = "帮我把电脑音量调到现在的三分之二";
test("relative, absolute and delta volume are different operations", () => {
  for (const [text, expected] of [
    [phrase, 0.4],
    ["音量降低三分之二", 0.2],
    ["音量调到三分之二", 0.67],
    ["请把系统音量设为百分之二十五", 0.25],
    ["音量调到当前的2/3", 0.4],
    ["把音量调成现在的50%", 0.3],
    ["声音调小一点", 0.55],
    ["提高音量10%", 0.7],
    ["声音调到最大", 1],
    ["音量调到七成", 0.7],
    ["音量调整为现在的一半", 0.3],
  ]) {
    assert.deepEqual(
      targetFor({ level: 0.6 }, volumeCommand(text)),
      { level: expected },
      text,
    );
  }
  assert.deepEqual(
    targetFor({ level: 0.38999998569488525 }, volumeCommand(phrase)),
    { level: 0.26 },
  );
});
test("unrelated, malformed and negative phrases do not change volume", () => {
  for (const text of [
    "不要调低音量",
    "输入音量调到20%",
    "麦克风音量调到60%",
    "请告诉我怎么调声音",
    "视频音量调到80%",
    "音量调到三分之一然后关机",
    "音量调到0/0",
    "音量调到200%",
  ])
    assert.ok([undefined, "unknown"].includes(volumeCommand(text)?.op), text);
});
test("volume review shows both levels and respects denial and abort", async () => {
  for (const mode of ["deny", "approve", "abort"]) {
    const controller = new AbortController(),
      calls = [];
    const guard = {
      signal: controller.signal,
      asks: mutates,
      approve: async ({ step }) => {
        assert.equal(step.text, "60% → 40%");
        if (mode === "abort") controller.abort();
        return mode !== "deny";
      },
    };
    const result = await runVolume(
      volumeCommand(phrase),
      guard,
      async (request) => {
        calls.push(request);
        return { level: request.target?.level ?? 0.6, muted: false };
      },
    );
    assert.equal(calls.length, mode === "approve" ? 2 : 1);
    if (mode === "approve") assert.equal(result, "系统音量 60% → 40%");
  }
});
test("query only reads, setting level preserves mute, device changes cancel", async () => {
  const guard = { signal: new AbortController().signal, asks: () => false };
  const io = async (request) => {
    assert.ok(!request.target);
    return { level: 0.4, muted: true };
  };
  assert.equal(
    await runVolume(volumeCommand("现在的电脑音量是多少"), guard, io),
    "当前系统音量 40%（静音）",
  );
  assert.match(
    await runVolume(volumeCommand(phrase), guard, async (request) =>
      request.target ? { changed: true } : io(request),
    ),
    /未调整/,
  );
  assert.deepEqual(volumeCommand("静音"), { op: "mute", muted: true });
  assert.deepEqual(volumeCommand("取消静音"), { op: "mute", muted: false });
});
