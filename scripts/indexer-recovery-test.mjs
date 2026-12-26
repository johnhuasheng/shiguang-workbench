import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const workspace = path.resolve("."),
  root = path.join(workspace, "测试资料", `索引故障验证-${Date.now()}`),
  data = path.join(root, "应用数据"),
  folder = path.join(root, "中文资料");
await fs.mkdir(data, { recursive: true });
await fs.mkdir(path.join(folder, "子目录"), { recursive: true });
await fs.writeFile(path.join(folder, "只读笔记.txt"), "原始资料保持不变");
await fs.writeFile(path.join(folder, "子目录/恢复课件.txt"), "恢复索引测试");
for (let i = 0; i < 320; i++)
  await fs.writeFile(path.join(folder, `资料-${i}.txt`), "索引数据");
const project = {
    id: "recovery-a",
    name: "索引故障验证",
    root: folder,
    type: "课程",
    tags: ["原有标签"],
    description: "原有说明",
    status: "进行中",
    progress: 31,
    next: "原下一步",
    pinned: false,
    createdAt: Date.now(),
    visitedAt: 0,
  },
  meta = {
    "recovery-a|只读笔记.txt": {
      tags: ["重点"],
      note: "原备注",
      favorite: true,
    },
  };
await fs.writeFile(
  path.join(data, "workbench.json"),
  JSON.stringify({ version: 1, projects: [project], meta, recent: [] }),
);
const bundle = process.env.SHIGUANG_TEST_BUNDLE,
  reproduce = process.argv.includes("--reproduce"),
  env = { ...process.env, SHIGUANG_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
const report = { root, bundle: bundle || "源码构建", checks: [], errors: [] };
let app, page;
const snap = () => page.evaluate(() => window.workbench.snapshot());
const request = {
  query: "恢复课件",
  projectId: "",
  kind: "",
  tag: "",
  favorite: false,
  sort: "name",
  offset: 0,
};
const search = (query = "恢复课件") =>
  page.evaluate((request) => window.workbench.search(request), {
    ...request,
    query,
  });
async function waitFor(fn, ms = 22000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 65));
  }
  throw new Error("索引恢复条件等待超时");
}
const ready = () =>
  waitFor(async () => {
    const s = await snap();
    return (
      s.indexer?.phase === "就绪" && s.statuses["recovery-a"]?.phase === "完成"
    );
  });
async function check(name, fn) {
  const start = Date.now();
  await fn();
  report.checks.push({ name, passed: true, durationMs: Date.now() - start });
  console.log("通过：" + name);
}
async function terminate() {
  await app.evaluate(async () => {
    await globalThis.testIndexer.terminate();
  });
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
  await waitFor(
    async () => (await snap()).statuses["recovery-a"]?.phase === "完成",
  );
  await app.evaluate(() => {
    const proto = process.getBuiltinModule("worker_threads").Worker.prototype;
    globalThis.originalIndexerPost = proto.postMessage;
    globalThis.testThreads = new Set();
    proto.postMessage = function (message, ...args) {
      globalThis.testIndexer = this;
      globalThis.testThreads.add(this.threadId);
      if (globalThis.dropSearch && message.type === "search") return;
      return globalThis.originalIndexerPost.call(this, message, ...args);
    };
  });
  await page.evaluate(() => window.workbench.refresh("recovery-a"));
  await waitFor(
    async () => (await snap()).statuses["recovery-a"]?.phase === "完成",
  );
  if (reproduce) {
    await terminate();
    await page.evaluate(() => window.workbench.refresh("recovery-a"));
    const result = await Promise.race([
      search().then(
        () => "resolved",
        () => "rejected",
      ),
      new Promise((r) => setTimeout(() => r("timeout"), 1600)),
    ]);
    assert.equal(result, "timeout");
    assert.equal((await snap()).statuses["recovery-a"].phase, "扫描中");
    report.checks.push({
      name: "1.6已复现线程退出后刷新卡在扫描中且搜索不及时响应",
      passed: true,
    });
  } else {
    await page.locator(".nav-item").filter({ hasText: "全部资料" }).click();
    await page
      .locator(".card-title")
      .filter({ hasText: "索引故障验证" })
      .click();
    await page.getByLabel("筛选当前文件夹").fill("只读笔记");
    await page
      .getByRole("button", { name: "查看详情 只读笔记.txt", exact: true })
      .click();
    await page.getByLabel("文件备注").fill("故障过程保留的草稿");
    await check(
      "实际线程退出后自动恢复；损坏缓存不影响重新扫描，浏览和草稿仍可用",
      async () => {
        await terminate();
        await fs.writeFile(
          path.join(data, "index-cache/recovery-a.json"),
          "损坏的测试缓存",
        );
        const rows = await page.evaluate(() =>
          window.workbench.browse("recovery-a", "", "name", 0),
        );
        assert.ok(rows.total > 300);
        assert.equal(
          await page.getByLabel("文件备注").inputValue(),
          "故障过程保留的草稿",
        );
        await ready();
        assert.equal((await search()).total, 1);
        assert.equal((await snap()).indexer.automaticRetries, 1);
      },
    );
    await check(
      "中断中的搜索及时失败，不遗留30秒等待；第二次自动恢复成功",
      async () => {
        await app.evaluate(() => {
          globalThis.dropSearch = true;
        });
        const pending = page.evaluate(async (request) => {
          try {
            await window.workbench.search(request);
            return { status: "resolved" };
          } catch (e) {
            return { status: "rejected", message: String(e) };
          }
        }, request);
        await new Promise((r) => setTimeout(r, 70));
        const started = Date.now();
        await terminate();
        const result = await Promise.race([
          pending,
          new Promise((r) => setTimeout(() => r({ status: "timeout" }), 1700)),
        ]);
        assert.equal(result.status, "rejected");
        assert.ok(Date.now() - started < 2000);
        assert.match(result.message, /索引服务/);
        await app.evaluate(() => {
          globalThis.dropSearch = false;
        });
        await ready();
        assert.equal((await snap()).indexer.automaticRetries, 2);
      },
    );
    await check(
      "自动恢复有三次上限，连续失败后暂停并提供手动入口",
      async () => {
        await terminate();
        await ready();
        assert.equal((await snap()).indexer.automaticRetries, 3);
        await terminate();
        await waitFor(async () => (await snap()).indexer.phase === "已暂停");
        await page.waitForTimeout(2200);
        assert.equal((await snap()).indexer.phase, "已暂停");
        await page.getByText(/文件搜索已暂停自动恢复/).waitFor();
        assert.match(
          await page.locator(".sidebar-version").textContent(),
          /文件搜索已暂停/,
        );
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].setSize(960, 700),
        );
        await page.waitForTimeout(180);
        assert.ok(
          await page
            .getByRole("button", { name: "恢复文件搜索", exact: true })
            .first()
            .isVisible(),
        );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          true,
        );
        await page.screenshot({
          path: path.join(workspace, "tests/output/索引恢复-暂停状态.png"),
        });
      },
    );
    await check(
      "点击恢复入口无需重启应用；新增文件、标签备注进度和草稿保留",
      async () => {
        await fs.writeFile(path.join(folder, "暂停期间新增.txt"), "新增");
        await page
          .getByRole("button", { name: "恢复文件搜索", exact: true })
          .first()
          .click();
        await ready();
        assert.equal((await search("暂停期间新增")).total, 1);
        const s = await snap();
        assert.deepEqual(s.store.meta, meta);
        assert.equal(s.store.projects[0].progress, 31);
        assert.equal(s.store.projects[0].next, "原下一步");
        assert.equal(
          await page.getByLabel("文件备注").inputValue(),
          "故障过程保留的草稿",
        );
        assert.equal(s.indexer.automaticRetries, 0);
      },
    );
    await check(
      "普通刷新也能恢复服务；并发手动重启不会创建多个新线程",
      async () => {
        await terminate();
        await page.evaluate(() => window.workbench.refresh("recovery-a"));
        await ready();
        const before = await app.evaluate(() => globalThis.testThreads.size);
        const results = await page.evaluate(() =>
          Promise.all([
            window.workbench.restartIndexer(),
            window.workbench.restartIndexer(),
          ]),
        );
        assert.deepEqual(results, [true, true]);
        await ready();
        assert.equal(
          (await app.evaluate(() => globalThis.testThreads.size)) - before,
          1,
        );
      },
    );
    await check(
      "未捕获线程错误与随后退出只算一次失败，恢复后可搜索",
      async () => {
        await app.evaluate(() =>
          globalThis.testIndexer.postMessage({ type: "scan", project: null }),
        );
        await waitFor(async () => (await snap()).indexer.phase !== "就绪");
        await ready();
        assert.equal((await snap()).indexer.automaticRetries, 1);
        assert.equal((await search()).total, 1);
        assert.equal(
          await fs.readFile(path.join(folder, "只读笔记.txt"), "utf8"),
          "原始资料保持不变",
        );
      },
    );
    await check(
      "等待恢复期间取消关闭后状态准确，最终正常关闭并保留草稿",
      async () => {
        await terminate();
        await waitFor(async () => (await snap()).indexer.phase === "等待恢复");
        await app.evaluate(({ dialog }) => {
          const fs = process.getBuiltinModule("fs/promises");
          globalThis.recoveryOriginalRename = fs.rename;
          fs.rename = async (...args) => {
            if (String(args[1]).endsWith("drafts.json"))
              throw new Error("测试草稿写入失败");
            return globalThis.recoveryOriginalRename(...args);
          };
          dialog.showMessageBox = async () => {
            globalThis.recoveryCloseCancelled = true;
            return { response: 0, checkboxChecked: false };
          };
        });
        await page.evaluate(async () => {
          try {
            await window.workbench.writeDraft(
              { projectId: "recovery-a", relative: "只读笔记.txt" },
              { tagText: "重点", note: "故障过程保留的草稿", updatedAt: 0 },
            );
          } catch {}
        });
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].close(),
        );
        await waitFor(async () =>
          app.evaluate(
            ({ BrowserWindow }) =>
              globalThis.recoveryCloseCancelled &&
              BrowserWindow.getAllWindows()[0].isEnabled(),
          ),
        );
        assert.equal((await snap()).indexer.phase, "已暂停");
        await app.evaluate(() => {
          process.getBuiltinModule("fs/promises").rename =
            globalThis.recoveryOriginalRename;
        });
        await page.evaluate(() =>
          window.workbench.writeDraft(
            { projectId: "recovery-a", relative: "只读笔记.txt" },
            { tagText: "重点", note: "故障过程保留的草稿", updatedAt: 0 },
          ),
        );
        const closed = app.waitForEvent("close");
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].close(),
        );
        await closed;
        const drafts = JSON.parse(
          await fs.readFile(path.join(data, "drafts.json"), "utf8"),
        );
        assert.equal(
          drafts.drafts["recovery-a|只读笔记.txt"].note,
          "故障过程保留的草稿",
        );
        app = null;
      },
    );
    assert.deepEqual(report.errors, []);
  }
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
      `tests/output/indexer-recovery-${reproduce ? "reproduction" : bundle ? "package" : "source"}-report.json`,
    ),
    JSON.stringify(report, null, 2),
  );
}
