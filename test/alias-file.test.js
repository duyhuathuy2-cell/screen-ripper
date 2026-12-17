const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const { read, write } = require("../app/alias-file");
test("app aliases are per profile, editable outside the app and never executable paths", (t) => {
  const root = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "ripper-"),
  );
  const file = path.join(root, "app-aliases.txt");
  t.after(() => {
    fs.unlinkSync(file);
    fs.rmdirSync(root);
  });
  assert.equal(read(file), "");
  write(file, "小千=千问");
  assert.equal(read(file), "小千=千问");
  fs.writeFileSync(file, "\uFEFF小助手=WorkBuddy");
  assert.equal(read(file), "小助手=WorkBuddy");
  assert.throws(() => write(file, "应用=C:/private.exe"));
  assert.equal(read(file), "小助手=WorkBuddy");
});
