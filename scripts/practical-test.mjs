import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const workspace = path.resolve("."),
  runRoot = path.join(workspace, "测试资料", `实用优化验证-${Date.now()}`),
  data = path.join(runRoot, "应用数据"),
  output = path.join(workspace, "tests/output");
await fs.mkdir(data, { recursive: true });
await fs.mkdir(output, { recursive: true });
const store = { version: 1, projects: [], meta: {}, recent: [] };
for (let i = 0; i < 45; i++) {
  const root =
    i === 44
      ? path.join(workspace, "测试资料/单元测试/批量目录")
      : path.join(runRoot, `资料目录${String(i + 1).padStart(2, "0")}`);
  await fs.mkdir(root, { recursive: true });
  if (i !== 44)
    await fs.writeFile(
      path.join(
        root,
        i === 0
          ? "实验报告.txt"
          : i === 1
            ? "数据记录.csv"
            : i === 2
              ? "课程说明.md"
              : "资料.txt",
      ),
      "独立验证资料，不属于用户真实文件。",
    );
  store.projects.push({
    id: `practical-${i}`,
    name:
      i === 0
        ? "电子技术课程"
        : i === 1
          ? "实验数据"
          : i === 44
            ? "批量文件验证"
            : `资料目录${String(i + 1).padStart(2, "0")}`,
    type: "其他",
    root,
    tags: i < 2 ? ["本学期"] : [],
    description: "",
    status: "未开始",
    progress: 0,
    next: "",
    pinned: false,
    createdAt: Date.now() - i,
    visitedAt: 0,
  });
}
await fs.writeFile(
  path.join(data, "workbench.json"),
  JSON.stringify(store, null, 2),
);
const env = { ...process.env, SHIGUANG_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
const bundle = process.env.SHIGUANG_TEST_BUNDLE;
let app, page;
const report = {
  startedAt: new Date().toISOString(),
  runRoot,
  checks: [],
  errors: [],
  bundle: bundle || "源码构建",
};
const snap = () => page.evaluate(() => window.workbench.snapshot());
async function waitFor(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw Error("等待检查条件超时");
}
async function launch() {
  app = await electron.launch(
    bundle
      ? {
          executablePath: path.resolve(bundle, "拾光工作台.exe"),
          args: [],
          cwd: path.resolve(bundle),
          env,
        }
      : { args: [workspace], env },
  );
  page = await app.firstWindow();
  await page.waitForSelector(".app-shell");
  page.on("pageerror", (e) => report.errors.push(e.message));
}
async function check(name, fn) {
  await fn();
  report.checks.push({ name, passed: true });
  console.log(`通过：${name}`);
}
try {
  await launch();
  await check("45个目录默认紧凑列表，不显示未填写的0%进度", async () => {
    await page.locator(".nav-item").filter({ hasText: "全部资料" }).click();
    await waitFor(
      async () => (await page.locator(".library-item").count()) === 45,
    );
    assert.equal(
      await page
        .getByRole("button", { name: "紧凑列表" })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(await page.locator(".library-progress").count(), 0);
    await page.screenshot({
      path: path.join(output, "实用优化-45目录列表.png"),
    });
  });
  await check("文件夹名称、路径、多关键词和标签查找准确", async () => {
    const input = page.getByLabel("查找已添加的文件夹");
    await input.fill("电子 技术");
    assert.equal(await page.locator(".library-item").count(), 1);
    await input.fill("资料目录03");
    assert.equal(await page.locator(".library-item").count(), 1);
    await input.fill("");
    await page.getByLabel("文件夹标签筛选").selectOption("本学期");
    assert.equal(await page.locator(".library-item").count(), 2);
    await page.getByLabel("文件夹标签筛选").selectOption("");
  });
  await check("多选批量归类保持原目录、进度和文件元数据", async () => {
    await page.getByLabel("选择 电子技术课程", { exact: true }).check();
    await page.getByLabel("选择 实验数据", { exact: true }).check();
    await page.getByLabel("批量修改分类").selectOption("课程");
    await waitFor(
      async () =>
        (await snap()).store.projects.filter((p) => p.type === "课程")
          .length === 2,
    );
    const s = await snap();
    assert.equal(s.store.projects[0].root, store.projects[0].root);
    assert.equal(s.store.projects[0].progress, 0);
    assert.equal(s.store.projects.length, 45);
    await page.locator(".nav-item").filter({ hasText: "我的课程" }).click();
    assert.equal(await page.locator(".library-item").count(), 2);
  });
  await check("批量置顶、侧栏快捷入口与列表/卡片切换可保存", async () => {
    await page.getByLabel("全选筛选后的文件夹").check();
    await page.getByRole("button", { name: "置顶所选", exact: true }).click();
    await waitFor(
      async () =>
        (await snap()).store.projects.filter((p) => p.pinned).length === 2,
    );
    await page.getByRole("button", { name: "卡片视图", exact: true }).click();
    assert.equal(await page.locator(".library-card").count(), 2);
    await page.getByRole("button", { name: "紧凑列表", exact: true }).click();
  });
  await check("首页直接搜索实际文件，扫描期间结果不会被持续推迟", async () => {
    await page.locator(".nav-item").filter({ hasText: "总览" }).click();
    await page.getByLabel("首页查找文件").fill("实验 报告");
    await page.getByRole("button", { name: "查找文件", exact: true }).click();
    await page
      .getByRole("button", { name: "实验报告.txt", exact: true })
      .waitFor();
    assert.ok(
      await page
        .getByRole("button", { name: "打开所在位置 实验报告.txt", exact: true })
        .isVisible(),
    );
  });
  await check(
    "文档、表格快捷筛选对应真实扩展名，相关目录也可查找",
    async () => {
      await page.locator(".nav-item").filter({ hasText: "总览" }).click();
      await page.getByRole("button", { name: "表格", exact: true }).click();
      await page
        .getByRole("button", { name: "数据记录.csv", exact: true })
        .waitFor();
      assert.equal(await page.locator(".file-row").count(), 1);
      await page.getByLabel("搜索资料").fill("电子技术");
      await page.getByLabel("文件类型筛选").selectOption("");
      await page
        .locator(".related-folders")
        .getByRole("button", { name: "电子技术课程", exact: true })
        .waitFor();
      await page.screenshot({
        path: path.join(output, "实用优化-目录与文件搜索.png"),
      });
    },
  );
  await check(
    "目录整行可进入、默认关闭详情面板、文件键盘操作可用",
    async () => {
      await page.locator(".nav-item").filter({ hasText: "我的课程" }).click();
      await page
        .locator(".library-item")
        .filter({ hasText: "电子技术课程" })
        .click({ position: { x: 190, y: 45 } });
      await page
        .getByRole("button", { name: "实验报告.txt", exact: true })
        .waitFor();
      assert.equal(await page.locator(".project-details").count(), 0);
      await page.locator(".file-row").first().focus();
      assert.equal(
        await page
          .locator(".file-row")
          .first()
          .evaluate((el) => el === document.activeElement),
        true,
      );
      await page
        .getByRole("button", { name: "查看详情 实验报告.txt", exact: true })
        .click();
      await page.getByLabel("文件备注").fill("便于期末复习的应用内备注");
      await page.getByRole("button", { name: /保存标签与备注/ }).click();
      await waitFor(async () =>
        (await snap()).store.meta["practical-0|实验报告.txt"]?.note?.includes(
          "期末",
        ),
      );
    },
  );
  await check(
    "文件索引确实写入缓存，刷新队列最多两个目录同时扫描",
    async () => {
      await waitFor(
        async () =>
          Object.values((await snap()).statuses).every(
            (s) => s.phase === "完成",
          ),
        60000,
      );
      const cache = await fs.readdir(path.join(data, "index-cache"));
      assert.equal(cache.filter((n) => n.endsWith(".json")).length, 45);
      await page.evaluate(() => window.workbench.refresh());
      const s = await snap();
      assert.ok(
        Object.values(s.statuses).filter((s) => s.phase === "扫描中").length <=
          2,
      );
      assert.ok(Object.values(s.statuses).some((s) => s.phase === "等待中"));
      await page.getByLabel("搜索资料").fill("实验报告");
      await page
        .getByRole("button", { name: "实验报告.txt", exact: true })
        .waitFor();
    },
  );
  await check("重启恢复分类置顶和备注，已有索引可恢复并后台更新", async () => {
    await app.close();
    await launch();
    const s = await snap();
    assert.equal(s.store.projects.length, 45);
    assert.equal(s.store.projects.filter((p) => p.type === "课程").length, 2);
    assert.equal(s.store.projects.filter((p) => p.pinned).length, 2);
    assert.ok(s.store.meta["practical-0|实验报告.txt"].note.includes("期末"));
    await page.getByLabel("搜索资料").fill("实验报告");
    await page
      .getByRole("button", { name: "实验报告.txt", exact: true })
      .waitFor();
  });
  await check("无效批量参数被拒绝，配置不被部分修改", async () => {
    const before = JSON.stringify((await snap()).store);
    await assert.rejects(
      page.evaluate(() =>
        window.workbench.updateProjects(["practical-0", "不存在"], {
          type: "项目",
        }),
      ),
      /发生变化/,
    );
    await assert.rejects(
      page.evaluate(() =>
        window.workbench.updateProjects(["practical-0"], {
          root: "C:\\Windows",
        }),
      ),
      /不支持/,
    );
    assert.equal(JSON.stringify((await snap()).store), before);
  });
  await check("960×700窗口的目录查找、批量操作和导航不溢出", async () => {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(960, 700),
    );
    await page.locator(".nav-item").filter({ hasText: "全部资料" }).click();
    await page.getByLabel("全选筛选后的文件夹").check();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.screenshot({
      path: path.join(output, "实用优化-小窗口批量整理.png"),
    });
  });
  assert.equal(report.errors.length, 0);
  report.passed = true;
  report.completedAt = new Date().toISOString();
} catch (e) {
  report.passed = false;
  report.failure = e.stack;
  console.error(e);
  process.exitCode = 1;
  if (page && !page.isClosed())
    await page
      .screenshot({ path: path.join(output, "实用优化-失败.png") })
      .catch(() => {});
} finally {
  if (app) await app.close().catch(() => {});
  await fs.writeFile(
    path.join(
      output,
      bundle ? "practical-package-report.json" : "practical-report.json",
    ),
    JSON.stringify(report, null, 2),
  );
}
