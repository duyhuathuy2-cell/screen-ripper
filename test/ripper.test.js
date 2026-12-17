const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { aim } = require("../app/aim");
const { gate, createFilter } = require("../app/microphone");
const { pointerCommand } = require("../app/pointer-command");
const bounds = { width: 1000, height: 600 };
const button = {
  name: "搜索",
  role: "button",
  x: 500,
  y: 500,
  left: 460,
  top: 475,
  w: 80,
  h: 50,
};
test("a named button can be recovered from a half-width error, but not across a second target", () => {
  const step = { action: "click", x: 540, y: 500 };
  assert.equal(aim(step, "点击搜索", [button], bounds).x, 500);
  const next = { ...button, name: "关闭", left: 540, x: 580 };
  assert.throws(() => aim(step, "点击搜索", [button, next], bounds), /不一致/);
  assert.equal(
    aim({ ...step, x: 500 }, "点击搜索", [button], bounds, assert.fail, -15).x,
    500,
  );
});
test("pixel centering across display scales, positions, widths and noisy labels", () => {
  for (const scale of [1, 1.25, 1.5, 2]) {
    const width = bounds.width * scale,
      height = bounds.height * scale;
    const data = Buffer.alloc(width * height * 4, 255);
    for (const [cx, w] of [
      [150, 40],
      [500, 88],
      [850, 136],
    ]) {
      const left = (cx - w / 2) * scale,
        right = left + w * scale;
      for (let y = height / 2 - 16 * scale; y < height / 2 + 16 * scale; y++) {
        data.fill(40, (y * width + left) * 4, (y * width + right) * 4);
        if (Math.abs(y - height / 2) < 6 * scale)
          data.fill(
            210,
            (y * width + left + 8) * 4,
            (y * width + right - 8) * 4,
          );
      }
      const read = () => ({ data, width, height });
      const step = { action: "click", x: cx + w / 2, y: 500 };
      assert.equal(aim(step, "点击图标", [], bounds, read).x, cx);
      assert.equal(aim({ ...step, x: cx }, "点击图标", [], bounds, read).x, cx);
    }
  }
});
test("manual trim applies only to unmatched visual clicks", () => {
  const here = { action: "click" },
    move = { action: "move", x: 176, y: 317 };
  for (const step of [here, move])
    assert.equal(aim(step, "", [], bounds, assert.fail, -22), step);
  assert.equal(
    aim({ ...move, action: "click" }, "", [], bounds, null, -22).x,
    154,
  );
  assert.equal(
    aim({ ...move, action: "click", x: 4 }, "", [], bounds, null, -22).x,
    4,
  );
  assert.deepEqual(pointerCommand("请你帮我按一下这里吧"), here);
  assert.equal(pointerCommand("不要按一下这里"), undefined);
});
function frame(level) {
  const data = Buffer.alloc(640);
  for (let i = 0; i < 640; i += 2) data.writeInt16LE(level, i);
  return data;
}
test("near mode rejects isolated impulses and quiet speech but recovers the beginning of an utterance", () => {
  const filter = gate();
  for (const value of [310, 310, 9000, 310, 310, 310, 310, 310, 800])
    assert.ok(filter(frame(value))[0].equals(frame(0)));
  const out = filter(frame(820));
  assert.ok(out.at(-2).equals(frame(800)));
  assert.ok(out.at(-1).equals(frame(820)));
  for (let i = 0; i < 20; i++) filter(frame(0));
  assert.ok(filter(frame(240))[0].equals(frame(0)));
  const strict = gate("strict");
  for (let i = 0; i < 24; i++)
    assert.ok(strict(frame(820))[0].equals(frame(0)));
  assert.ok(gate("normal")(frame(120))[0].equals(frame(120)));
});
test(
  "SpeexDSP consumes 20 ms packets and releases the native handle",
  { skip: process.platform !== "win32" },
  () => {
    const f = createFilter("normal");
    try {
      assert.deepEqual(f.process(Buffer.alloc(641)), []);
      assert.equal(f.process(frame(1234))[0].length, 640);
    } finally {
      f.close();
      f.close();
    }
    assert.deepEqual(f.process(frame(2000)), []);
  },
);
test("no application updater or publisher remains", () => {
  const pkg = require("../package.json");
  assert.equal(pkg.productName, "屏幕撕裂者");
  assert.equal(pkg.build.publish, undefined);
  assert.equal(pkg.dependencies["electron-updater"], undefined);
  assert.ok(!fs.existsSync("app/updates.js"));
  for (const name of [
    "main.js",
    "preload.js",
    "bar.html",
    "bar.js",
    "setup.js",
    "i18n.js",
  ])
    assert.doesNotMatch(
      fs.readFileSync("app/" + name, "utf8"),
      /checkUpdates|automaticUpdates|updateProgress|electron-updater|releases\/latest\/download/,
    );
});
