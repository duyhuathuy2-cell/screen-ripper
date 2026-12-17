const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  resolveLaunch,
  request,
  launch,
  launchFragment,
} = require("../app/desktop-launch");
const { local } = require("../app/commands");
const files = {
  readdirSync: () => ["WorkBuddy.lnk", "微信.lnk", "百度网盘.lnk"],
  statSync: () => ({ isFile: () => true }),
  realpathSync: { native: (s) => s },
};
const exe = "F:\\ExamplePrograms\\WorkBuddy\\WorkBuddy.exe";
const read = (p) => ({
  target: p.includes("微信")
    ? "C:\\apps\\Weixin.exe"
    : p.includes("百度")
      ? "C:\\apps\\BaiduNetdisk.exe"
      : exe,
  args: "",
});
test("app names resolve to one exact executable, never the cursor or a neighboring shortcut", () => {
  for (const command of [
    "双击打开workbuddy",
    "双击打开 WORK BODY",
    "打开 Work Buddy",
    "帮我双击打开桌面上的WorkBuddy图标",
    "双击打开沃克巴迪",
  ]) {
    assert.equal(
      resolveLaunch(command, ["desktop", "programs"], read, files).exe,
      exe,
    );
  }
  assert.equal(
    resolveLaunch("双击打开微信", ["desktop"], read, files).exe,
    "C:\\apps\\Weixin.exe",
  );
  assert.equal(
    resolveLaunch("双击打开百度网盘", ["desktop"], read, files).exe,
    "C:\\apps\\BaiduNetdisk.exe",
  );
  assert.equal(local("双击这里", "zh-Hans").action, "double_click");
  assert.equal(local("双击打开记事本", "zh-Hans", "win32").text, "notepad");
});
test("incomplete, negated, ambiguous, redirected or missing targets cannot launch", () => {
  for (const phrase of ["双击", "双击打开", "双击打开work"])
    assert.ok(launchFragment(phrase));
  for (const phrase of ["不要双击打开微信", "输入打开微信", "双击这里"])
    assert.equal(request(phrase), undefined);
  for (const fn of [
    () => ({ target: "C:\\apps\\Weixin.exe" }),
    () => ({ target: exe, args: "--test" }),
    (p) => ({ target: p.startsWith("a") ? exe : "C:\\alt\\WorkBuddy.exe" }),
  ])
    assert.ok(resolveLaunch("双击打开WorkBuddy", ["a", "b"], fn, files).error);
  assert.ok(resolveLaunch("双击打开WorkB", ["a"], read, files).error);
});
test("review refusal, cancellation and failed lookups prevent dispatch", async () => {
  const guard = {
    signal: new AbortController().signal,
    asks: () => true,
    approve: () => false,
  };
  await launch({ exe, label: "WorkBuddy" }, guard, assert.fail);
  await launch({ error: "no match" }, guard, assert.fail);
  await launch(
    { exe, label: "WorkBuddy" },
    { ...guard, signal: AbortSignal.abort() },
    assert.fail,
  );
  let calls = 0;
  await launch(
    { exe, label: "WorkBuddy" },
    { ...guard, approve: () => true },
    async (target) => {
      assert.equal(target, exe);
      calls++;
      return "";
    },
  );
  assert.equal(calls, 1);
});

const { createLauncher, parseAliases } = require("../app/desktop-launch");
const qianwen = "F:\\ExamplePrograms\\QianwenApp\\qianwen.exe";
const catalogFiles = {
  ...files,
  readdirSync: () => ["千问.lnk", "腾讯会议.lnk", "腾讯视频.lnk"],
};
const lookup = (p) =>
  p.endsWith("千问.lnk")
    ? {
        target: qianwen,
        args: p.startsWith("desktop")
          ? "--launch-from=desktopicon"
          : "--launch-from=startmenu",
      }
    : {
        target: p.endsWith("腾讯会议.lnk")
          ? "F:\\ExamplePrograms\\meeting.exe"
          : "F:\\ExamplePrograms\\video.exe",
      };
test("Qianwen launch flags are limited to known origins, duplicates collapse and aliases work", () => {
  const dir = createLauncher(["desktop", "programs"], lookup, catalogFiles);
  for (const name of [
    "双击打开千问",
    "帮我打开通义千问",
    "双击打开 Qian Wen",
    "打开小千",
  ]) {
    const p = dir.plan(name, parseAliases("小千=千问"));
    assert.equal(p.exe, qianwen);
    assert.deepEqual(p.args, ["--launch-from=desktopicon"]);
  }
  for (const args of [
    "--launch-from=desktopicon --extra",
    "--launch-from=desktopicon&bad",
    "--launch-from=other",
  ]) {
    assert.ok(
      resolveLaunch(
        "打开千问",
        ["desktop"],
        () => ({ target: qianwen, args }),
        catalogFiles,
      ).error,
    );
  }
  assert.throws(() => parseAliases("小千=F:\\ExamplePrograms\\unknown.exe"));
  assert.throws(() => parseAliases("小千=千问\n小千=第二个"));
});
test("partial app names require a fresh, unambiguous selection", () => {
  let time = 0;
  const dir = createLauncher(["desktop"], lookup, catalogFiles, () => time);
  const p = dir.plan("双击打开腾讯");
  assert.equal(p.choices.length, 2);
  assert.ok(!p.exe);
  assert.equal(dir.plan("选第二个").label, "腾讯视频");
  assert.ok(!dir.plan("选第二个")?.exe);
  dir.plan("打开腾讯");
  time = 16000;
  assert.match(dir.plan("选第一个").error, /过期/);
  dir.plan("打开腾讯");
  dir.clear();
  assert.ok(!dir.plan("选第一个")?.exe);
});
test("nested start menu entries resolve without crawling desktop directories", () => {
  const seen = [];
  const dir = createLauncher(
    ["D:\\Desktop", "D:\\Start Menu\\Programs"],
    lookup,
    {
      ...files,
      readdirSync: (root) => {
        seen.push(root);
        return root.endsWith("vendor")
          ? ["千问.lnk"]
          : [
              {
                name: "vendor",
                isSymbolicLink: () => false,
                isDirectory: () => true,
                isFile: () => false,
              },
            ];
      },
    },
  );
  assert.equal(dir.plan("打开千问").exe, qianwen);
  assert.ok(!seen.includes("D:\\Desktop\\vendor"));
});
