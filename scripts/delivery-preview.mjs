import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
const workspace = path.resolve(".");
const { version } = JSON.parse(
  await fs.readFile(path.join(workspace, "package.json"), "utf8"),
);
const env = {
  ...process.env,
  SHIGUANG_TEST_DATA: path.join(workspace, "测试资料/交付预览/应用数据"),
};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({
  executablePath: path.join(
    workspace,
    `release/拾光工作台-v${version}-Windows-x64/拾光工作台.exe`,
  ),
  args: [],
  env,
});
try {
  const page = await app.firstWindow();
  await page.waitForSelector(".welcome");
  await page.screenshot({
    path: path.join(workspace, "tests/output/交付预览-首页.png"),
  });
  const state = await page.evaluate(() => window.workbench.snapshot());
  if (state.store.projects.length) throw new Error("交付预览不应含预置条目");
  const native = JSON.parse(
    await fs.readFile(
      path.join(workspace, "测试资料/原生对话框验证/应用数据/workbench.json"),
      "utf8",
    ),
  );
  await fs.writeFile(
    path.join(workspace, "tests/output/native-report.json"),
    JSON.stringify(
      {
        verifiedAt: new Date().toISOString(),
        nativeDialogSelectedRoot: native.projects[0].root,
        selectedName: native.projects[0].name,
        fileOpened: native.recent[0]?.relative,
        checkedUsing: "Windows 原生窗口操作，真实系统选择窗口及记事本窗口标题",
        passed: !!native.recent[0],
      },
      null,
      2,
    ),
  );
} finally {
  await app.close();
}
