const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs");
test("release profile cannot inherit previous installation credentials", () => {
  const source = fs.readFileSync("app/main.js", "utf8");
  assert.doesNotMatch(source, /setPath\("userData"/);
  const pkg = require("../package.json");
  assert.equal(pkg.name, "screen-ripper");
  assert.ok(!pkg.build.publish);
  assert.equal(fs.existsSync("app/preferences.json"), false);
});
