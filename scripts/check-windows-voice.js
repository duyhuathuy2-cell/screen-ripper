const { app, BrowserWindow } = require("electron"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  delay = require("node:timers/promises").setTimeout;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opensky-voice-check-"));
app.setPath("userData", dir);
fs.writeFileSync(
  path.join(dir, "preferences.json"),
  JSON.stringify({
    provider: "deepseek",
    language: "zh-Hans",
    onboarded: true,
    reviewMode: "never",
  }),
);
process.env.DEEPSEEK_API_KEY = "test-only";
let cross,
  hovered = false,
  visual = 0;
global.fetch = async (url, options) => {
  if (
    visual &&
    url === "https://api.deepseek.com/chat/completions" &&
    options.body.includes("点击右上角的叉号")
  ) {
    visual--;
    const { width, height, x, y } = screen.getPrimaryDisplay().bounds;
    const steps = [
      {
        action: visual ? "move" : "click",
        // The reported failure: model aimed at the right edge of a 48 px button.
        x: ((cross.x + 24 - x) * 1000) / width,
        y: ((cross.y - y) * 1000) / height,
      },
    ];
    return Response.json({
      choices: [
        {
          message: {
            tool_calls: [
              {
                id: "test-click-" + visual,
                function: {
                  name: "desktop",
                  arguments: JSON.stringify({ steps }),
                },
              },
            ],
          },
        },
      ],
    });
  }
  throw Error("network disabled");
};
const bundle = process.argv[2] === "source" ? null : process.argv[2];
const root = bundle
  ? path.resolve(bundle, "resources/app.asar/app") + "/"
  : path.resolve(__dirname, "../app") + "/";
if (bundle) {
  const dir = path.resolve(bundle, "resources/runtime");
  const runtime = require(root + "windows-runtime");
  Object.assign(runtime, {
    bundled: true,
    python: path.join(dir, "python/python.exe"),
    streamRoot: path.join(dir, "stream"),
  });
}
const audioDir = process.argv[3];
if (!audioDir) throw Error("Specify test WAV folder");
const driver = require(root + "native");
let scrolls = [],
  buttons = 0,
  gesture,
  expected,
  point,
  physicalClicks = 0,
  child,
  handle,
  closed = false,
  requests = 0;
driver.scroll = (dy) => scrolls.push(dy);
const mouseClick = driver.click,
  moveMouse = driver.move;
const { screen } = require("electron");
function verifyFixture() {
  if (
    !point ||
    !handle ||
    closed ||
    driver.active() !== handle ||
    driver.closeTarget()?.pid !== child.pid ||
    driver.windowAt(screen.dipToScreenPoint(point)) !== handle
  )
    throw Error("Only the fixture may receive mouse input");
}
driver.click = (p, button, count) => {
  verifyFixture();
  const cursor = screen.getCursorScreenPoint();
  if (
    cursor.x !== point.x ||
    cursor.y !== point.y ||
    !expected ||
    button !== expected[0] ||
    count !== expected[1]
  )
    throw Error("unexpected mouse input");
  physicalClicks++;
  expected = null;
  mouseClick(p, button, count);
};
driver.move = (p) => {
  verifyFixture();
  const physical = screen.dipToScreenPoint(cross);
  if (
    !expected ||
    point !== cross ||
    Math.abs(p.x - physical.x) > 1 ||
    p.y !== physical.y
  )
    throw Error("Unexpected move");
  moveMouse(p);
};
const type = driver.type,
  press = driver.press,
  sendKey = driver.key;
let allowedText = "",
  allowedKey = "",
  keyPhase = false,
  typedState = "";
driver.type = (value) => {
  verifyFixture();
  if (!value || !allowedText.startsWith(value))
    throw Error("Unexpected character");
  allowedText = allowedText.slice(value.length);
  return type(value);
};
driver.press = (value) => {
  verifyFixture();
  if (!value || value !== allowedKey) throw Error("Unexpected chord");
  allowedKey = "";
  keyPhase = true;
  try {
    return press(value);
  } finally {
    keyPhase = false;
  }
};
driver.key = (...args) => {
  if (!keyPhase) throw Error("Unexpected keystroke");
  verifyFixture();
  return sendKey(...args);
};
const request = driver.requestClose;
driver.requestClose = (t) => {
  console.log(
    "Fixture HWND and PID match",
    t.hwnd === handle,
    t.pid === child.pid,
  );
  if (t.hwnd !== handle || t.pid !== child.pid || closed || requests++)
    throw Error("not a test target");
  return request(t);
};
const focusFixture = driver.focus;
driver.focus = (hwnd) => {
  if (
    handle &&
    hwnd === handle &&
    !closed &&
    driver.closeTarget(handle)?.pid === child.pid
  )
    return focusFixture(handle);
};
const adapter = require(root + "controls/windows");
for (const method of ["snapshot", "matches", "press"]) {
  const original = adapter[method];
  adapter[method] = async (options) => {
    const same = () =>
      handle &&
      !closed &&
      driver.active() === handle &&
      driver.closeTarget()?.pid === child.pid;
    if (!same()) return null;
    const out = await original({
      ...options,
      check: async () => {
        await options.check?.();
        return !!same();
      },
    });
    console.log(
      method,
      method === "snapshot"
        ? out?.controls.filter((c) => c.name === "搜索").length
        : out,
    );
    return out;
  };
}

require(root + "main");
app
  .whenReady()
  .then(async () => {
    const chain = require(root + "desktop-chain").createChain();
    try {
      if (
        (await chain.run({
          op: "match",
          text: "点击搜索",
          controls: [["搜索", "button"]],
        })) !== 0
      )
        throw Error("LangChain unavailable");
    } finally {
      chain.close();
    }
    await delay(850);
    const bar = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith("/bar.html"),
    );
    bar.showInactive();
    bar.blur();
    const run = (code) => bar.webContents.executeJavaScript(code);
    await run("openSettings()");
    const settings = await run(
      '[Array.from($("provider").options,o=>o.value).join(","),$("nearMode").value,$("clickOffset").value,$("chooseSetup").hidden,!document.getElementById("checkUpdates"),document.title]',
    );
    console.log("Settings", settings);
    if (
      settings.join("|") !==
      "deepseek,chatgpt,custom|near|0|true|true|屏幕撕裂者"
    )
      throw Error("Unexpected local settings");
    await run("closeSettings()");
    bar.blur();
    child = require("node:child_process").spawn(
      process.execPath,
      [__dirname + "/voice-target.js"],
      { windowsHide: false, stdio: ["ignore", "pipe", "ignore"] },
    );
    require("node:readline")
      .createInterface({ input: child.stdout })
      .on("line", (line) => {
        if (line.startsWith("HWND ")) handle = BigInt(line.slice(5));
        if (line === "CLOSED") closed = true;
        if (["MIXED", "DICTATED", "ENTERED", "UNEXPECTED_KEY"].includes(line))
          typedState = line;
        if (line.startsWith("BUTTON-")) buttons = Number(line.slice(7));
        if (line.startsWith("CROSS ")) cross = JSON.parse(line.slice(6));
        if (line === "HOVERCLICK") hovered = true;
        if (line === "DOUBLE" || line === "RIGHT") gesture = line;
        if (line.startsWith("POINT ")) point = JSON.parse(line.slice(6));
      });
    for (let n = 0; n < 50 && !handle; n++) await delay(100);
    for (let n = 0; n < 150 && driver.active() !== handle; n++)
      await delay(100);
    await delay(350);
    if (!handle || driver.active() !== handle)
      throw Error(
        "fixture not foreground " +
          [
            bar.isFocused(),
            driver.active() === handle,
            driver.closeTarget()?.name,
          ],
      );
    allowedText = "AbC 123，测试";
    bar.focus();
    await delay(180);
    if (!bar.isFocused()) throw Error("Input bar did not receive focus");
    await run(
      'input.value="帮我输入：AbC 123，测试"; $("command").requestSubmit()',
    );
    for (
      let i = 0;
      i < 40 && (typedState !== "MIXED" || (await run("busy")));
      i++
    )
      await delay(75);
    if (typedState !== "MIXED" || allowedText)
      throw Error(
        "Literal text failed " +
          (await run('$("answer").textContent.slice(0,60)')),
      );
    allowedKey = "ctrl+a";
    await run('sky.send("command","按 Ctrl 加 A")');
    for (let i = 0; i < 40 && (allowedKey || (await run("busy"))); i++)
      await delay(75);
    if (allowedKey) throw Error("Select all failed");
    console.log("Chinese, case, spaces, digits and Ctrl+A delivered");
    await run(
      "navigator.mediaDevices.getUserMedia=async()=>{window.ctx=new AudioContext({sampleRate:16000});window.dest=ctx.createMediaStreamDestination();await ctx.resume();return dest.stream};void 0",
    );
    await run('document.getElementById("listenToggle").click()');
    for (
      let i = 0;
      i < 95 &&
      !(await run('!!window.ctx && !!context && context.state==="running"'));
      i++
    )
      await delay(100);
    console.log(
      "start",
      await run(
        '[voice,realtime,$("listenToggle").hidden,$("listenToggle").getAttribute("aria-checked"),$("answer").textContent]',
      ),
    );
    if (!(await run("voice && realtime && !!window.ctx")))
      throw Error("failed to start mic");
    for (const id of [
      "distant",
      "dictate",
      "enter",
      "scroll",
      "click",
      "here",
      "double",
      "right",
      "cancel",
      "close",
      "end",
    ]) {
      if (id === "dictate") allowedText = "你好世界";
      if (id === "enter") allowedKey = "enter";
      if (id === "close") {
        point = cross;
        verifyFixture();
        visual = 2;
        expected = ["left", 1];
        await run('sky.send("command","点击右上角的叉号")');
        for (let i = 0; i < 70 && (!hovered || (await run("busy"))); i++)
          await delay(100);
        if (!hovered || expected || visual)
          throw Error(
            "Hover click failed: " +
              (await run('$("answer").textContent.slice(0,70)')),
          );
        console.log("Hover click delivered");
      }
      expected = {
        here: ["left", 1],
        double: ["left", 2],
        right: ["right", 1],
      }[id];
      if (id === "here") {
        verifyFixture();
        moveMouse(screen.dipToScreenPoint(point));
        await delay(100);
      }
      if (id !== "end" && driver.active() !== handle)
        throw Error("Test window lost focus before " + id);
      const data = fs
        .readFileSync(
          audioDir + "/" + (id === "distant" ? "scroll" : id) + ".wav",
        )
        .toString("base64");
      const length = await run(
        '(async()=>{const s=ctx.createBufferSource();s.buffer=await ctx.decodeAudioData(Uint8Array.from(atob("' +
          data +
          '"),v=>v.charCodeAt(0)).buffer);const gain=ctx.createGain();gain.gain.value=' +
          (id === "distant" ? 0.02 : 1) +
          ";s.connect(gain);gain.connect(dest);s.start();return s.buffer.duration})()",
      );
      await delay(length * 1000 + (id === "click" ? 3000 : 900));
      if (
        expected ||
        (id === "dictate" && (allowedText || typedState !== "DICTATED")) ||
        (id === "enter" && (allowedKey || typedState !== "ENTERED")) ||
        (id === "distant" && scrolls.length !== 0) ||
        (id === "scroll" && scrolls.length !== 1) ||
        (id === "here" && buttons !== 2) ||
        (id === "click" && buttons !== 1) ||
        (id === "double" && gesture !== "DOUBLE") ||
        (id === "right" && gesture !== "RIGHT")
      )
        throw Error(
          "Missing fixture event for " +
            id +
            " / " +
            (await run(
              'input.placeholder+" "+$("answer").textContent.slice(0,64)',
            )),
        );
      if (id === "click" || id === "here")
        console.log(
          "click",
          buttons,
          physicalClicks,
          await run("input.placeholder"),
        );
      console.log(
        id,
        scrolls,
        requests,
        closed,
        await run(
          '[voice,$("answer").textContent.slice(0,55),$("listenToggle").getAttribute("aria-checked"),dest.stream.getTracks()[0].readyState]',
        ),
      );
    }
    if (
      !closed ||
      physicalClicks !== 4 ||
      requests !== 1 ||
      scrolls.length !== 1 ||
      scrolls[0] !== 600 ||
      (await run("voice || dest.stream.getTracks()[0].readyState!=='ended'"))
    )
      throw Error("flow failed");
    console.log("PASS");
  })
  .catch((e) => {
    process.exitCode = 1;
    console.log("FAIL", e.message.slice(0, 180));
  })
  .finally(async () => {
    if (child && !closed) child.kill();
    app.quit();
  });
setTimeout(() => app.exit(1), 70000).unref();
