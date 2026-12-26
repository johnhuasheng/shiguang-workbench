import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const workspace = path.resolve("."),
  root = path.join(workspace, "测试资料", `自动更新验证-${Date.now()}`),
  data = path.join(root, "应用数据"),
  folder = path.join(root, "中文资料"),
  second = path.join(root, "恢复资料"),
  outside = path.join(root, "未添加目录");
for (const dir of [data, path.join(folder, "子目录/深层"), second, outside])
  await fs.mkdir(dir, { recursive: true });
await fs.writeFile(path.join(folder, "原始笔记.txt"), "只读原始内容");
await fs.writeFile(path.join(folder, "待改名.txt"), "改名测试");
await fs.writeFile(path.join(folder, "子目录/深层/待删除.txt"), "删除测试");
await fs.writeFile(path.join(second, "恢复课件.txt"), "恢复");
await fs.writeFile(path.join(outside, "绝不应被索引的外部.txt"), "不扫描");
const pages = Array.from({ length: 160 }, (_, i) =>
  path.join(folder, `分页资料-${String(i).padStart(3, "0")}.txt`),
);
for (const file of pages) await fs.writeFile(file, "分页测试");
const make = (id, name, root) => ({
  id,
  name,
  root,
  type: "其他",
  tags: ["保留"],
  description: "",
  status: "进行中",
  progress: 23,
  next: "保持原进度",
  pinned: false,
  createdAt: Date.now(),
  visitedAt: 0,
});
const initialMeta = {
  "auto-a|原始笔记.txt": {
    tags: ["正式标签"],
    note: "正式备注不改变",
    favorite: true,
  },
};
await fs.writeFile(
  path.join(data, "workbench.json"),
  JSON.stringify({
    version: 1,
    projects: [
      make("auto-a", "自动更新资料", folder),
      make("auto-b", "失效恢复资料", second),
    ],
    meta: initialMeta,
    recent: [],
  }),
);
const bundle = process.env.SHIGUANG_TEST_BUNDLE,
  reproduce = process.argv.includes("--reproduce");
const report = {
  startedAt: new Date().toISOString(),
  root,
  bundle: bundle || "源码构建",
  checks: [],
  errors: [],
};
const env = { ...process.env, SHIGUANG_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
let app, page;
const snap = () => page.evaluate(() => window.workbench.snapshot());
async function waitFor(fn, timeout = 36000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 160));
  }
  throw new Error("等待自动更新超时");
}
const search = (query, projectId = "") =>
  page.evaluate(
    ({ query, projectId }) =>
      window.workbench.search({
        query,
        projectId,
        kind: "",
        tag: "",
        favorite: false,
        sort: "name",
        offset: 0,
      }),
    { query, projectId },
  );
async function check(name, fn) {
  const start = Date.now();
  await fn();
  report.checks.push({ name, passed: true, durationMs: Date.now() - start });
  console.log("通过：" + name);
}
async function enter() {
  await page.locator(".nav-item").filter({ hasText: "全部资料" }).click();
  await page.locator(".card-title").filter({ hasText: "自动更新资料" }).click();
  await page.getByLabel("筛选当前文件夹").waitFor();
}
try {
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
  page.on("pageerror", (e) => report.errors.push(e.message));
  await page.waitForSelector(".app-shell");
  await waitFor(async () => {
    const snapshot=await snap();return snapshot.store.projects.length>0&&snapshot.store.projects.every(project=>snapshot.statuses[project.id]?.phase==='完成')&&(!snapshot.indexer||snapshot.indexer.phase==='就绪');
  });
  if (reproduce) {
    await fs.writeFile(
      path.join(folder, "子目录/深层/新资料不可见.txt"),
      "新建",
    );
    await page.waitForTimeout(16000);
    assert.equal((await search("新资料不可见")).total, 0);
    report.checks.push({
      name: "1.4已复现外部新增文件不会自动进入搜索",
      passed: true,
    });
  } else {
    await enter();
    await page.getByLabel("筛选当前文件夹").fill("原始笔记");
    await page
      .getByRole("button", { name: "查看详情 原始笔记.txt", exact: true })
      .click();
    await page.getByLabel("文件备注").fill("自动更新期间保留的草稿");
    await page.getByLabel("筛选当前文件夹").fill("课件");
    await check(
      "外部新建文件与多层目录自动进入搜索，当前文件列表同步更新且不丢草稿",
      async () => {
        await fs.mkdir(path.join(folder, "子目录/深层/新增层"), {
          recursive: true,
        });
        await fs.writeFile(
          path.join(folder, "子目录/深层/新增层/新深层课件.txt"),
          "新文件",
        );
        await fs.writeFile(path.join(folder, "新增根课件.txt"), "新文件");
        await waitFor(async () => (await search("新深层课件")).total === 1);
        await page
          .getByRole("button", { name: "新增根课件.txt", exact: true })
          .waitFor();
        assert.equal(
          await page.getByLabel("文件备注").inputValue(),
          "自动更新期间保留的草稿",
        );
        assert.deepEqual((await snap()).store.meta, initialMeta);
      },
    );
    await check("外部改名与删除自动修正搜索结果，项目范围正确", async () => {
      await fs.rename(
        path.join(folder, "待改名.txt"),
        path.join(folder, "改名后课件.txt"),
      );
      await fs.unlink(path.join(folder, "子目录/深层/待删除.txt"));
      await waitFor(
        async () =>
          (await search("改名后课件")).total === 1 &&
          (await search("待删除")).total === 0,
      );
      assert.equal((await search("待改名")).total, 0);
      assert.equal((await search("改名后课件", "auto-b")).total, 0);
    });
    await page.getByLabel("关闭文件详情").click();
    await page.getByLabel("筛选当前文件夹").fill("");
    await page.getByRole("button", { name: "下一页", exact: true }).click();
    await waitFor(
      async () => (await page.locator(".file-row").count()) < 150,
      5000,
    );
    await check(
      "资料减少后自动回到有效页码；失效根目录与外部联接点安全处理",
      async () => {
        for (const file of pages) await fs.unlink(file);
        await fs.rename(second, `${second}-暂存`);
        await fs.symlink(outside, path.join(folder, "外部联接"), "junction");
        await waitFor(
          async () =>
            (await snap()).statuses["auto-b"].phase === "异常" &&
            (await search("分页资料")).total === 0,
        );
        await page
          .getByRole("button", { name: "原始笔记.txt", exact: true })
          .waitFor();
        await waitFor(
          async () =>
            page
              .getByRole("button", { name: "上一页", exact: true })
              .isDisabled(),
          5000,
        );
        assert.equal((await search("绝不应被索引")).total, 0);
        assert.ok((await snap()).statuses["auto-a"].skipped >= 1);
      },
    );
    await check("原目录恢复后无需重新添加或重启即可自动恢复索引", async () => {
      await fs.rename(`${second}-暂存`, second);
      await waitFor(
        async () =>
          (await snap()).statuses["auto-b"].phase === "完成" &&
          (await search("恢复课件", "auto-b")).total === 1,
      );
      const s = await snap();
      assert.deepEqual(s.store.meta, initialMeta);
      assert.equal(s.store.projects[0].progress, 23);
      assert.equal(s.store.projects[0].next, "保持原进度");
    });
    await check(
      "设置显示真实自动检查状态与有限批量；页面保持可交互",
      async () => {
        await page
          .locator(".nav-item")
          .filter({ hasText: "设置与备份" })
          .click();
        await page.getByText(/自动更新已启用/).waitFor();
        const s = await snap();
        assert.ok(s.autoIndex.lastCheckedAt > 0);
        assert.ok(s.autoIndex.checked > 0 && s.autoIndex.checked <= 64);
        await page.keyboard.press("Control+k");
        assert.ok(
          await page
            .getByLabel("搜索资料")
            .evaluate((el) => el === document.activeElement),
        );
        assert.equal(
          await fs.readFile(path.join(folder, "原始笔记.txt"), "utf8"),
          "只读原始内容",
        );
      await page.getByText(/自动更新已启用/).scrollIntoViewIfNeeded();
        await page.screenshot({
          path: path.join(workspace, "tests/output/自动索引-设置状态.png"),
        });
      },
    );
    assert.deepEqual(report.errors, []);
  }
  report.completedAt = new Date().toISOString();
} catch (e) {
  report.failure = e.stack;
  process.exitCode = 1;
  console.error(e);
} finally {
  if (app) await app.close().catch(() => {});
  await fs.mkdir(path.join(workspace, "tests/output"), { recursive: true });
  await fs.writeFile(
    path.join(
      workspace,
      `tests/output/auto-index-${reproduce ? "reproduction" : bundle ? "package" : "source"}-report.json`,
    ),
    JSON.stringify(report, null, 2),
  );
}
