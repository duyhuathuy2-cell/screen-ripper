// Loads only an isolated, unsigned test profile. No model inference.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const dir = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "screen-ripper-check-"),
);
app.setPath("userData", dir);
for (const key of Object.keys(process.env))
  if (/_API_KEY$/i.test(key)) delete process.env[key];
const root = process.argv[2]
  ? path.resolve(process.argv[2], "resources/app.asar/app")
  : path.resolve(__dirname, "../app");
const noCLI = process.argv.includes("--offline");
if (noCLI)
  require(path.join(root, "codex")).Server = class {
    constructor() {
      throw Error("Codex unavailable");
    }
  };
require(path.join(root, "main"));
app
  .whenReady()
  .then(async () => {
    const wait = require("node:timers/promises").setTimeout;
    for (let i = 0; i < 100; i++) {
      await wait(200);
      const bar = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().endsWith("/bar.html"),
      );
      if (!bar) continue;
      const info = await bar.webContents.executeJavaScript(
        'typeof prefs!=="undefined" && prefs && !document.getElementById("settings").hidden ? [prefs.onboarded,document.getElementById("provider").value,document.getElementById("modelList").options.length,document.getElementById("key").value.length,Array.from(document.getElementById("provider").options,o=>o.value).join(",")]:null',
      );
      if (
        !info ||
        (noCLI ? info[1] !== "deepseek" : info[1] !== "chatgpt" || info[2] < 2)
      )
        continue;
      assert.equal(info[0], false);
      assert.equal(info[3], 0);
      assert.equal(info[4], "deepseek,chatgpt,custom");
      assert.equal(
        fs.readFileSync(path.join(dir, "app-aliases.txt"), "utf8"),
        "",
      );
      console.log("Clean profile OK", info);
      return;
    }
    throw Error("Provider not detected");
  })
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => app.quit());
