const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const portable = [
  "拾光工作台-v1.9.0-Windows-x64",
  "拾光工作台-v1.8.0-Windows-x64",
  "拾光工作台-v1.7.0-Windows-x64",
  "拾光工作台-v1.6.0-Windows-x64",
  "拾光工作台-v1.5.0-Windows-x64",
  "拾光工作台-v1.4.0-Windows-x64",
  "拾光工作台-v1.3.0-Windows-x64",
  "拾光工作台-v1.2.0-Windows-x64",
  "拾光工作台-v1.1.0-Windows-x64",
  "拾光工作台-Windows-x64",
]
  .map((folder) => path.join(root, "release", folder, "拾光工作台.exe"))
  .find((file) => fs.existsSync(file));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.SHIGUANG_TEST_DATA;
if (portable) {
  spawn(portable, [], {
    detached: true,
    stdio: "ignore",
    env,
  }).unref();
} else {
  const electron = require("electron");
  if (!fs.existsSync(path.join(root, "dist/index.html"))) {
    console.error("请先在本目录运行 npm run build。");
    process.exit(1);
  }
  spawn(electron, [root], {
    detached: true,
    stdio: "ignore",
    env,
  }).unref();
}
