const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { DeepSeek } = require("../app/deepseek");
const { predict } = require("../app/streaming-voice");

async function fixture() {
  const actions = [],
    preview = [],
    state = {};
  let emit;
  const client = new DeepSeek(
    null,
    {
      language: "zh-Hans",
      openStream(cb) {
        emit = cb;
        return {
          ready: Promise.resolve(true),
          close() {
            state.closed = true;
          },
          reset() {
            state.reset = true;
          },
          push() {},
        };
      },
      cancel() {},
      status() {},
      done() {},
      arm() {},
      frame: assert.fail,
      error: assert.fail,
      act: async (steps, local) => {
        assert(local);
        actions.push(...steps);
      },
      partial: (t) => preview.push(t),
      endVoice() {
        state.stop = true;
      },
      warmControls() {
        state.warmed = true;
      },
    },
    assert.fail,
  );
  await client.voiceReady();
  return { client, emit, actions, preview, state };
}

test("speculative previews cannot act or capture and corrections win", async () => {
  const { client, emit, actions, preview, state } = await fixture();
  emit("start");
  emit("partial", "向下");
  assert(state.warmed);
  assert.equal(preview.at(-1), "向下  › 滚动");
  emit("partial", "向下滚动");
  await tick();
  assert.deepEqual(actions, []);
  emit("final", "向上滚动");
  await tick();
  assert.deepEqual(actions, [{ action: "scroll", dy: -600 }]);
  client.close();
  assert(state.closed);
  emit("final", "向下滚动");
  await tick();
  assert.equal(actions.length, 1);
});
test("a fragment waits for its object, cancellation clears it", async () => {
  const { client, emit, actions } = await fixture();
  emit("start");
  emit("final", "帮我打开");
  await tick();
  assert.equal(actions.length, 0);
  emit("start");
  emit("final", "浏览器");
  await tick();
  assert.deepEqual(actions, [{ action: "open", text: "browser" }]);
  emit("start");
  emit("final", "打开");
  emit("start");
  emit("final", "取消");
  emit("start");
  emit("final", "向下滚动算了");
  await tick();
  assert.equal(actions.length, 1);
  client.close();
});
test("noise, discarded clips and spoken stop never call the model", async () => {
  const { client, emit, actions, state } = await fixture();
  for (const text of ["", "嗯", "停止", "算了", "不要执行"]) {
    emit("start");
    emit("final", text);
  }
  emit("start");
  emit("discard");
  emit("start");
  emit("final", "关闭麦克风");
  await tick();
  assert.equal(state.stop, true);
  assert.equal(actions.length, 0);
  client.interrupt();
  assert(state.reset);
  client.close();
});
test("no suggestion on ambiguous prefixes or compound requests", () => {
  assert.equal(predict("打开"), "");
  assert.equal(predict("点击"), "");
  assert.equal(predict("请帮我打开浏"), "览器");
  assert.equal(predict("向上滚动然后"), "");
});
test("a completed pointer instruction runs locally exactly once", async () => {
  const { client, emit, actions } = await fixture();
  emit("start");
  emit("partial", "点击这里");
  assert.equal(actions.length, 0);
  emit("final", "点击这里");
  await tick();
  emit("start");
  emit("final", "不要点击这里");
  emit("start");
  emit("final", "点击这里算了");
  await tick();
  assert.deepEqual(actions, [{ action: "click" }]);
  client.close();
});
test("a pause after the verb never sends both a pointer and a named click", async () => {
  const { client, emit, actions } = await fixture();
  const named = [];
  client.namedClick = async (text) => {
    named.push(text);
    return "OK";
  };
  emit("start");
  emit("final", "点击");
  emit("start");
  emit("final", "搜索");
  await tick();
  assert.deepEqual(named, ["点击搜索"]);
  emit("start");
  emit("final", "点一下");
  emit("start");
  emit("final", "取消");
  await new Promise((resolve) => setTimeout(resolve, 850));
  assert.deepEqual(actions, []);
  client.close();
});
test("short click by itself executes after the continuation window", async () => {
  const { client, emit, actions } = await fixture();
  emit("start");
  emit("final", "点一下");
  assert.deepEqual(actions, []);
  await new Promise((resolve) => setTimeout(resolve, 850));
  assert.deepEqual(actions, [{ action: "click" }]);
  client.close();
});
test("voice binds the target at onset, even across a pause, and never acts on a preview", async () => {
  const { client, emit } = await fixture();
  let current = 1;
  const calls = [];
  client.voiceTarget = () => current;
  client.windowCommand = (text, target) => {
    calls.push([text, target]);
    return Promise.resolve("ok");
  };
  emit("start");
  emit("partial", "帮我关闭这个页面");
  emit("final", "帮我关闭这个");
  assert.equal(calls.length, 0);
  current = 2;
  emit("start");
  emit("final", "页面");
  await tick();
  emit("start");
  emit("final", "关闭窗口");
  await tick();
  assert.deepEqual(calls, [
    ["帮我关闭这个页面", 1],
    ["关闭窗口", 2],
  ]);
  client.close();
});
test("an action failure leaves continuous speech ready without repeating the command", async () => {
  const { client, emit, actions } = await fixture();
  const act = client.act;
  client.keepListening = () => true;
  client.act = async () => {
    throw Error("invalid action");
  };
  const messages = [];
  client.done = (msg) => messages.push(msg);
  emit("start");
  emit("final", "向下滚动");
  await tick();
  assert.equal(messages[0], "invalid action");
  client.act = act;
  emit("start");
  emit("final", "向上滚动");
  await tick();
  assert.deepEqual(actions, [{ action: "scroll", dy: -600 }]);
  client.close();
});
test("unavailable streaming backend checks local Whisper", async () => {
  const client = new DeepSeek(
    null,
    {
      language: "zh-Hans",
      openStream: () => ({ ready: Promise.resolve(false) }),
      cancel() {},
    },
    async (url) => {
      assert.match(url, /127\.0\.0\.1:8178\/health$/);
      return Response.json({ status: "ok" });
    },
  );
  await client.voiceReady();
  assert.equal(client.worker, null);
  client.close();
});

test("two-part dictation keeps the original foreground window and types commands literally", async () => {
  const { client, emit, actions } = await fixture();
  let active = 1,
    sent;
  client.keyboardTarget = () => active;
  client.act = async (steps, local, target) => {
    assert.equal(local, true);
    actions.push(...steps);
    sent = target;
  };
  emit("start");
  emit("final", "帮我输入");
  assert.equal(actions.length, 0);
  active = 2;
  emit("start");
  emit("partial", "关闭这个");
  emit("final", "关闭这个页面");
  await tick();
  assert.equal(sent, 1);
  assert.deepEqual(actions, [{ action: "type", text: "关闭这个页面" }]);
  emit("start");
  emit("final", "按回车键");
  await tick();
  assert.equal(sent, 2);
  assert.deepEqual(actions[1], { action: "press", text: "enter" });
  client.close();
});
test("cancelling a dictated message leaves the next command independent", async () => {
  const { client, emit, actions } = await fixture();
  for (const text of [
    "输入",
    "取消",
    "不要输入明天见",
    "不要按回车",
    "帮我输入明天见",
  ]) {
    emit("start");
    emit("final", text);
    await tick();
  }
  assert.deepEqual(actions, [{ action: "type", text: "明天见" }]);
  client.close();
});

test("spoken volume request uses the local endpoint without capture, even after a short pause", async () => {
  const { client, emit, actions } = await fixture();
  const { volumeCommand, targetFor } = require("../app/volume");
  const values = [];
  client.volume = async (text) =>
    values.push(targetFor({ level: 0.39 }, volumeCommand(text)).level);
  for (const text of [
    "帮我把电脑音量调到现在的三分之二",
    "帮我把电脑音量调到现在的",
    "三分之二",
  ]) {
    emit("start");
    emit("final", text);
    await tick();
  }
  assert.deepEqual(values, [0.26, 0.26]);
  assert.deepEqual(actions, []);
  client.close();
});

test("split double-click name does not click the pointer before the app name arrives", async () => {
  const { client, emit, actions } = await fixture();
  const names = [];
  client.desktopLaunch = async (text) =>
    names.push(require("../app/desktop-launch").request(text).id);
  for (const text of ["双击", "打开", "WORK BODY"]) {
    emit("start");
    emit("final", text);
    await tick();
  }
  assert.deepEqual(names, ["workbuddy"]);
  assert.deepEqual(actions, []);
  client.close();
});
