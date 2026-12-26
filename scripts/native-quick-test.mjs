import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
const workspace = path.resolve(".");
const root = path.join(workspace, "测试资料/快捷原生验证");
const picker = path.join(root, "只选择这里的两个文件夹");
for (const name of ["中文课程甲", "中文项目乙"]) {
  await fs.mkdir(path.join(picker, name), { recursive: true });
  await fs.writeFile(
    path.join(picker, name, "测试文件.txt"),
    "原生多选验证资料。",
  );
}
const env = {
  ...process.env,
  SHIGUANG_TEST_DATA: path.join(root, `应用数据-${Date.now()}`),
};
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: [workspace], env });
try {
  const page = await app.firstWindow();
  await page.waitForSelector(".app-shell");
  console.log(`请在原生多选窗口中选择：${picker}`);
  await page.getByRole("button", { name: "一键批量添加", exact: true }).click();
  const until = Date.now() + 600000;
  let s;
  while (Date.now() < until) {
    s = await page.evaluate(() => window.workbench.snapshot());
    if (s.store.projects.length === 2) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  if (s.store.projects.length !== 2) throw new Error("原生多选未在时限内完成");
  await page.getByRole("dialog", { name: "文件夹添加结果" }).waitFor();
  await page.screenshot({
    path: path.join(workspace, "tests/output/自动添加-原生多选结果.png"),
  });
  await fs.writeFile(
    path.join(workspace, "tests/output/native-quick-add-report.json"),
    JSON.stringify(
      {
        passed: true,
        verifiedAt: new Date().toISOString(),
        nativeDialog: true,
        projects: s.store.projects.map((p) => ({ name: p.name, root: p.root })),
        count: 2,
      },
      null,
      2,
    ),
  );
  console.log("原生多选已实际添加两个中文目录并保存。");
} finally {
  await app.close();
}
