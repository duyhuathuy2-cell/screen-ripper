const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { managedWhisper } = require("../app/managed-whisper");
const { primarySnapshot } = require("../app/primary-snapshot");
const { local } = require("../app/commands");
test("explicit spoken clicks use the cursor without coordinates", () => {
  for (const text of [
    "点击这里",
    "點擊這裡。",
    "请帮我点一下这里",
    "麻烦你在这里点一下",
    "点击鼠标所在的位置",
    "在当前位置单击",
    "鼠标左键点击这里",
    "点这儿",
    "点击这里一下",
    "帮我点击一下",
  ]) {
    assert.deepEqual(local(text, "zh-Hans"), { action: "click" }, text);
  }
  for (const text of [
    "右击这里",
    "右键点击这里",
    "用鼠标右键点这里",
    "在这里右击",
  ])
    assert.deepEqual(local(text, "zh-Hans"), { action: "right_click" }, text);
  for (const text of ["双击这里", "在这里双击", "雙擊這裡", "点两下这里"])
    assert.deepEqual(local(text, "zh-Hans"), { action: "double_click" }, text);
  for (const text of [
    "别点击这里",
    "点击这里吗",
    "点击这里然后付款",
    "点一下搜索",
    "点击这里的设置",
    "点击搜索",
    "请问怎么点击这里",
    "取消点击",
    "这里",
    "点",
    "如果可以点击这里",
    "帮我点这个按钮",
  ])
    assert.equal(local(text, "zh-Hans"), undefined, text);
});
test("Chinese desktop requests match only complete commands", () => {
  for (const [t, a] of [
    ["请帮我打开浏览器。", "browser"],
    ["帮我往下翻一页", "pagedown"],
    ["切换到下一个标签页", "ctrl+tab"],
  ])
    assert.equal(local(t, "zh-Hans").text, a);
  for (const t of [
    "不要打开浏览器",
    "请帮我打开浏览器再搜索",
    "请不要向下滚动",
    "往下翻一夜",
  ])
    assert.equal(local(t, "zh-Hans"), undefined);
});
test("two requests share one restart and never retry remote traffic", async () => {
  let starts = 0,
    online = false;
  const request = async () => {
    if (!online)
      throw Object.assign(Error("fetch failed"), {
        cause: { code: "ECONNREFUSED" },
      });
    return Response.json({ status: "ok" });
  };
  const manager = managedWhisper(
    request,
    () => {
      starts++;
      setTimeout(() => (online = true), 40);
      return new EventEmitter();
    },
    () => true,
  );
  await assert.rejects(
    manager.request("https://api.deepseek.com/chat/completions"),
  );
  assert.equal(starts, 0);
  const base = "http://127.0.0.1:8178";
  await Promise.all([
    manager.request(base + "/health"),
    manager.request(base + "/inference"),
  ]);
  assert.equal(starts, 1);
});
test("aborted audio cannot be retried", async () => {
  let starts = 0;
  const m = managedWhisper(
    async () => {
      throw Object.assign(Error("fetch failed"), {
        cause: { code: "ECONNREFUSED" },
      });
    },
    () => starts++,
    () => true,
  );
  await assert.rejects(
    m.request("http://127.0.0.1:8178/inference", {
      signal: AbortSignal.abort(),
    }),
    { name: "AbortError" },
  );
  assert.equal(starts, 0);
});
test("snapshot uses primary display, handles an empty image and rejects a display change", async () => {
  const target = { id: 5, size: { width: 400, height: 300 }, scaleFactor: 2 };
  let attempt = 0;
  const image = { isEmpty: () => ++attempt === 1 };
  const capturer = {
    async getSources({ thumbnailSize }) {
      assert.equal(thumbnailSize.width, 800);
      return [{ display_id: "2" }, { display_id: "5", thumbnail: image }];
    },
  };
  assert.equal(await primarySnapshot(capturer, () => target), image);
  let reads = 0;
  await assert.rejects(
    primarySnapshot(capturer, () => ({ ...target, id: reads++ })),
    /Display changed/,
  );
});

test("sticky bar moves away from the pointer without hiding during capture", () => {
  const { Visibility } = require("../app/visibility");
  let bounds = { x: 300, y: 10, width: 360, height: 62 };
  const win = {
    getBounds: () => bounds,
    setBounds: (b) => (bounds = b),
    isVisible: () => true,
    isDestroyed: () => false,
    isFocused: () => false,
    hide: () => assert.fail("unexpected hide"),
  };
  const visibility = new Visibility(win, () => ({
    x: 0,
    y: 0,
    width: 1200,
    height: 900,
  }));
  assert.equal(visibility.park(), false);
  assert.equal(visibility.park({ x: 400, y: 31 }), true);
  assert(bounds.y > 700);
  assert.equal(visibility.park({ x: 400, y: 31 }), false);
});
test("model wait tolerates jitter but action checks remain strict", () => {
  const { watchMovement, movedDuringAction } = require("../app/input-guard");
  const watch = watchMovement("standard", 32),
    origin = { x: 10, y: 10 };
  assert(!watch(origin));
  assert(!watch({ x: 32, y: 10 }));
  assert(watch({ x: 50, y: 10 }));
  assert(movedDuringAction("standard", origin, { x: 32, y: 10 }));
});
test("local click resolution bypasses the network and releases an interrupted turn", async () => {
  const { DeepSeek } = require("../app/deepseek");
  let done = 0,
    lookups = 0;
  const client = new DeepSeek(
    null,
    {
      arm() {},
      status() {},
      cancel() {},
      done() {
        done++;
      },
      error: assert.fail,
      frame: assert.fail,
      namedClick: async () => {
        if (++lookups === 2) client.interrupt();
        return "Done";
      },
    },
    assert.fail,
  );
  await client.ask("请点击搜索按钮");
  await client.ask("请点击搜索按钮");
  assert.equal(done, 1);
  assert.equal(lookups, 2);
  assert.equal(client.history.length, 0);
  assert(client.clickReceipt("点击左侧的项目设置", [{ action: "click" }]));
  assert(
    !client.clickReceipt("点击左侧的项目设置然后修改名称", [
      { action: "click" },
    ]),
  );
});
test("a direct model click makes one request and retains no frame in history", async () => {
  const { DeepSeek } = require("../app/deepseek");
  let requests = 0,
    clicks = 0,
    done;
  const client = new DeepSeek(
    null,
    {
      arm() {},
      status() {},
      cancel() {},
      done: (r) => (done = r),
      error: assert.fail,
      frame: async () => "data:image/jpeg;base64,TEST",
      act: async () => {
        clicks++;
        return "changed";
      },
    },
    async (url, options) => {
      requests++;
      assert(options.body.includes("base64,TEST"));
      return Response.json({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: "a",
                  function: {
                    name: "desktop",
                    arguments: JSON.stringify({
                      steps: [{ action: "click", x: 100, y: 100 }],
                    }),
                  },
                },
              ],
            },
          },
        ],
      });
    },
  );
  await client.ask("点击上方工具栏的设置");
  assert.equal(done, "已点击一次");
  assert.equal(clicks, 1);
  assert.equal(requests, 1);
  assert.deepEqual(client.history, []);
});

test("Chinese desktop shortcuts skip vision only for complete commands", () => {
  for (const [query, key] of [
    ["请帮我聚焦地址栏。", "primary+l"],
    ["切换窗口", "alt+tab"],
    ["新建标签页", "primary+t"],
    ["返回上一页", "alt+left"],
    ["滚动到底部", "ctrl+end"],
  ]) {
    assert.deepEqual(local(query, "zh-Hans", "win32"), {
      action: "press",
      text: key,
    });
  }
  assert.deepEqual(local("打开下载文件夹", "zh-Hans", "win32"), {
    action: "open",
    text: "downloads",
  });
  for (const text of [
    "不要切换窗口",
    "打开下载文件夹然后找文件",
    "聚焦地址栏并输入网址",
  ])
    assert.equal(local(text, "zh-Hans", "win32"), undefined);
});
