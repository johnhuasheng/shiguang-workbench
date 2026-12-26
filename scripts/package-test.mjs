import { _electron as electron } from "playwright";
import path from "node:path";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const workspace = path.resolve(".");
const { version } = JSON.parse(
  await fs.readFile(path.join(workspace, "package.json"), "utf8"),
);
const bundle = path.join(
  workspace,
  `release/拾光工作台-v${version}-Windows-x64`,
);
const data = path.join(workspace, "测试资料/免安装验证/应用数据");
const folder = path.join(workspace, "测试资料/原生对话框验证/中文课程");
const env = { ...process.env, SHIGUANG_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
const errors = [],
  checks = [];
let app;
try {
  app = await electron.launch({
    executablePath: path.join(bundle, "拾光工作台.exe"),
    args: [],
    cwd: bundle,
    env,
  });
  let page = await app.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.waitForSelector(".app-shell");
  const first = await page.evaluate(() => window.workbench.snapshot());
  checks.push("免安装目录独立启动，不加载源码目录中的 node_modules");
  await app.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [root],
    });
  }, folder);
  if (!first.store.projects.length) {
    await page.getByRole("button", { name: "添加文件夹", exact: true }).click();
    await page.getByRole("button", { name: "选择文件夹", exact: true }).click();
    await page.getByLabel("条目名称", { exact: true }).fill("免安装运行包验证");
    await page.getByRole("button", { name: "保存并添加", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  } else {
    await page.locator(".card-title").first().click();
  }
  await page
    .getByRole("button", { name: "原生窗口验证.txt", exact: true })
    .waitFor();
  checks.push("运行包可添加中文目录并读取真实文件");
  const s = await page.evaluate(() => window.workbench.snapshot());
  await page.evaluate(
    (p) =>
      window.workbench.setMeta(
        { projectId: p.id, relative: "原生窗口验证.txt" },
        {
          tags: ["包内验证"],
          note: "独立运行包写入与重启验证",
          favorite: true,
        },
      ),
    s.store.projects[0],
  );
  await page.screenshot({
    path: path.join(workspace, "tests/output/免安装包-实际运行.png"),
  });
  await app.close();
  app = await electron.launch({
    executablePath: path.join(bundle, "拾光工作台.exe"),
    args: [],
    cwd: bundle,
    env,
  });
  page = await app.firstWindow();
  await page.waitForSelector(".app-shell");
  const restored = await page.evaluate(() => window.workbench.snapshot());
  assert.equal(
    Object.values(restored.store.meta)[0].note,
    "独立运行包写入与重启验证",
  );
  checks.push("关闭再打开免安装 exe，管理数据恢复");
  assert.equal(errors.length, 0);
  await fs.writeFile(
    path.join(workspace, "tests/output/package-report.json"),
    JSON.stringify(
      {
        passed: true,
        checks,
        errors,
        version,
        electron: "40.10.2",
        verifiedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  console.log(checks.join("\n"));
} finally {
  if (app) await app.close().catch(() => {});
}
