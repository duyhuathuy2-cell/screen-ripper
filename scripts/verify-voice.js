const { readdirSync, readFileSync, lstatSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");
const root = join(__dirname, "../dist/runtime");
const python = join(root, "python/python.exe");
const files = readdirSync(root, { recursive: true })
  .map((p) => p.replaceAll("\\", "/"))
  .sort();
const hash = createHash("sha256");
for (const name of files) {
  const path = join(root, name),
    info = lstatSync(path);
  if (info.isDirectory() || name.startsWith("python/bin/")) continue;
  if (
    !info.isFile() ||
    /(?:^|\/)(?:__pycache__|preferences\.json|\.env|\.git|.*\.(?:key|wav|pyc|pfx|log))$/i.test(
      name,
    )
  )
    throw Error("Unexpected resource: " + name);
  hash
    .update(name + "\0")
    .update(createHash("sha256").update(readFileSync(path)).digest());
}
const digest = hash.digest("hex");
if (process.argv.includes("--digest")) console.log(digest);
else if (
  digest !==
  readFileSync(
    join(__dirname, "../packaging/windows-runtime.sha256"),
    "utf8",
  ).trim()
)
  throw Error(
    "Unexpected Windows runtime contents. Recheck the Python runtime and speech models before packaging.",
  );
const check = spawnSync(
  python,
  [
    "-I",
    "-B",
    "-c",
    "import numpy,sherpa_onnx,langchain_core.runnables,PIL.ImageGrab",
  ],
  { stdio: "inherit" },
);
if (check.status !== 0) throw Error("Python dependency check failed");
