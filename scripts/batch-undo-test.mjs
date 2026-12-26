import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const workspace = path.resolve("."),
  root = path.join(workspace, "测试资料", `批量撤销验证-${Date.now()}`),
  data = path.join(root, "应用数据");
await fs.mkdir(data, { recursive: true });
const make = (id, name, type, tags, pinned) => ({
  id,
  name,
  type,
  tags,
  pinned,
  root: path.join(root, name),
  description: "原说明",
  status: "进行中",
  progress: 31,
  next: "原下一步",
  createdAt: Date.now(),
  visitedAt: 0,
});
const projects = [
  make("batch-a", "课程甲", "其他", ["保留", "共享"], false),
  make("batch-b", "项目乙", "其他", ["保留"], true),
  make("batch-c", "其他丙", "课程", ["共享"], false),
];
for (const p of projects) {
  await fs.mkdir(p.root);
  await fs.writeFile(path.join(p.root, "原始资料.txt"), "原始资料保持不变");
}
const meta = {
  "batch-a|原始资料.txt": {
    tags: ["文件标签"],
    note: "原备注",
    favorite: true,
  },
};
await fs.writeFile(
  path.join(data, "workbench.json"),
  JSON.stringify({ version: 1, projects, meta, recent: [] }),
);
const bundle = process.env.SHIGUANG_TEST_BUNDLE,
  reproduce = process.argv.includes("--reproduce"),
  env = { ...process.env, SHIGUANG_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
const report = { root, bundle: bundle || "源码构建", checks: [], errors: [] };
let app, page;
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
  page.on("pageerror", (e) => report.errors.push(e.message));
  await page.waitForSelector(".app-shell");
}
const snap = () => page.evaluate(() => window.workbench.snapshot());
async function waitFor(fn, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error("批量撤销条件等待超时");
}
const batch = (ids, patch) =>
  page.evaluate(
    ({ ids, patch }) => window.workbench.updateProjects(ids, patch),
    { ids, patch },
  );
const undo = (token) =>
  page.evaluate((token) => window.workbench.undoProjectBatch(token), token);
const edit = async (id, patch) => {
  const p = (await snap()).store.projects.find((p) => p.id === id);
  return page.evaluate(
    ({ p, patch }) => window.workbench.saveProject({ ...p, ...patch }, p.id),
    { p, patch },
  );
};
async function check(name, fn) {
  await fn();
  report.checks.push({ name, passed: true });
  console.log("通过：" + name);
}
try {
  await launch();
  await page.locator(".nav-item").filter({ hasText: "全部资料" }).click();
  if (reproduce) {
    await page.getByLabel("全选筛选后的文件夹").check();
    await page.getByLabel("批量修改分类").selectOption("课程");
    await waitFor(async () =>
      (await snap()).store.projects.every((p) => p.type === "课程"),
    );
    assert.equal(
      await page
        .getByRole("button", { name: "撤销这次整理", exact: true })
        .count(),
      0,
    );
    assert.equal((await snap()).batchUndo, undefined);
    report.checks.push({
      name: "1.7已复现批量误分类后没有撤销入口",
      passed: true,
    });
  } else {
    await check(
      "批量分类显示实际修改数，界面一键撤销且保留原资料",
      async () => {
        await page.getByLabel("全选筛选后的文件夹").check();
        await page.getByLabel("批量修改分类").selectOption("课程");
        await page
          .getByRole("button", { name: "撤销这次整理", exact: true })
          .waitFor();
        assert.equal((await snap()).batchUndo.count, 2);
        assert.match(
          await page.locator(".batch-undo").textContent(),
          /实际修改 2 个条目/,
        );
        await page
          .getByRole("button", { name: "撤销这次整理", exact: true })
          .click();
        await waitFor(async () => !(await snap()).batchUndo);
        assert.deepEqual(
          (await snap()).store.projects.map((p) => p.type),
          ["其他", "其他", "课程"],
        );
        assert.deepEqual((await snap()).store.meta, meta);
      },
    );
    await check(
      "置顶、添加与移除标签均可撤销，标签顺序和原有数据恢复",
      async () => {
        for (const patch of [
          { pinned: true },
          { addTags: ["共享", "新标签"] },
          { removeTags: ["保留"] },
        ]) {
          const before = (await snap()).store;
          const result = await batch(
            projects.map((p) => p.id),
            patch,
          );
          assert.ok(result.changed > 0);
          await undo(result.undo.token);
          assert.deepEqual((await snap()).store, before);
        }
      },
    );
    await check("无变化及失败批量请求不会丢掉上一笔有效撤销", async () => {
      const result = await batch(["batch-a"], { pinned: true });
      assert.equal(result.changed, 1);
      const noop = await batch(["batch-a"], { pinned: true });
      assert.equal(noop.changed, 0);
      assert.equal(noop.undo.token, result.undo.token);
      await assert.rejects(batch(["batch-a", "不存在"], { type: "课程" }));
      assert.equal((await snap()).batchUndo.token, result.undo.token);
      await undo(result.undo.token);
    });
    await check(
      "撤销保留后续进度说明与文件备注，相关字段冲突则整体拒绝",
      async () => {
        let result = await batch(["batch-a", "batch-b"], { type: "课程" });
        await edit("batch-a", {
          progress: 77,
          next: "后来安排",
          description: "后来修改的说明",
        });
        await page.evaluate(() =>
          window.workbench.setMeta(
            { projectId: "batch-a", relative: "原始资料.txt" },
            { note: "后来修改的文件备注" },
          ),
        );
        await undo(result.undo.token);
        let s = await snap();
        assert.equal(s.store.projects[0].type, "其他");
        assert.equal(s.store.projects[0].progress, 77);
        assert.equal(s.store.projects[0].next, "后来安排");
        assert.equal(
          s.store.meta["batch-a|原始资料.txt"].note,
          "后来修改的文件备注",
        );
        result = await batch(["batch-a", "batch-b"], { type: "课程" });
        await edit("batch-a", { type: "项目" });
        const before = (await snap()).store;
        await assert.rejects(undo(result.undo.token), /后来又被修改/);
        assert.deepEqual((await snap()).store, before);
        assert.equal((await snap()).store.projects[1].type, "课程");
        await page.evaluate(
          (token) => window.workbench.discardProjectBatchUndo(token),
          result.undo.token,
        );
      },
    );
    await check("旧令牌和重复撤销被拒绝，并发撤销只执行一次", async () => {
      const first = await batch(["batch-a"], { pinned: true });
      const second = await batch(["batch-b"], { pinned: false });
      await assert.rejects(undo(first.undo.token));
      const results = await page.evaluate(
        (token) =>
          Promise.all([
            window.workbench.undoProjectBatch(token).then(
              () => "ok",
              () => "rejected",
            ),
            window.workbench.undoProjectBatch(token).then(
              () => "ok",
              () => "rejected",
            ),
          ]),
        second.undo.token,
      );
      assert.deepEqual(results.sort(), ["ok", "rejected"]);
      assert.equal((await snap()).store.projects[1].pinned, true);
    });
    await check("写入失败不提交批量数据，也不替换已有撤销记录", async () => {
      const result = await batch(["batch-a"], { type: "其他" }),
        before = (await snap()).store;
      await app.evaluate(() => {
        const fs = process.getBuiltinModule("fs/promises");
        globalThis.batchRename = fs.rename;
        fs.rename = async (...args) => {
          if (String(args[1]).endsWith("workbench.json"))
            throw new Error("测试：配置写入失败");
          return globalThis.batchRename(...args);
        };
      });
      await assert.rejects(batch(["batch-c"], { pinned: true }));
      assert.deepEqual((await snap()).store, before);
      assert.equal((await snap()).batchUndo.token, result.undo.token);
      await app.evaluate(() => {
        process.getBuiltinModule("fs/promises").rename = globalThis.batchRename;
      });
      await undo(result.undo.token);
    });
    await check("导出不包含撤销历史，导入替换后清空撤销", async () => {
      const result = await batch(["batch-c"], { addTags: ["导入前标签"] }),
        target = path.join(root, "导出配置.json");
      await app.evaluate(({ dialog }, file) => {
        dialog.showSaveDialog = async () => ({
          canceled: false,
          filePath: file,
        });
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [file],
        });
        dialog.showMessageBox = async () => ({
          response: 1,
          checkboxChecked: false,
        });
      }, target);
      await page.evaluate(() => window.workbench.exportConfig());
      const exported = await fs.readFile(target, "utf8");
      assert.ok(!exported.includes(result.undo.token));
      assert.ok(!exported.includes("batchUndo"));
      await page.evaluate(() => window.workbench.importConfig());
      assert.equal((await snap()).batchUndo, null);
      await assert.rejects(undo(result.undo.token));
    });
    await check(
      "移除涉及条目会清除撤销，不会重新创建管理条目或删除文件",
      async () => {
        const result = await batch(["batch-b"], { addTags: ["移除测试"] });
        await page.evaluate(() => window.workbench.removeProject("batch-b"));
        assert.equal((await snap()).batchUndo, null);
        await assert.rejects(undo(result.undo.token));
        assert.equal((await snap()).store.projects.length, 2);
        assert.equal(
          await fs.readFile(
            path.join(projects[1].root, "原始资料.txt"),
            "utf8",
          ),
          "原始资料保持不变",
        );
      },
    );
    await check(
      "窄窗口撤销入口可用；关闭提示和重启仅清历史，已提交数据保留",
      async () => {
        const result = await batch(["batch-c"], { addTags: ["已整理待保留"] });
        await page
          .getByRole("button", { name: "撤销这次整理", exact: true })
          .waitFor();
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].setSize(960, 700),
        );
        await page.waitForTimeout(180);
        assert.ok(
          await page
            .getByRole("button", { name: "撤销这次整理", exact: true })
            .isVisible(),
        );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          true,
        );
        if (
          await page
            .getByRole("button", { name: "关闭通知", exact: true })
            .isVisible()
        )
          await page
            .getByRole("button", { name: "关闭通知", exact: true })
            .click();
        await page.screenshot({
          path: path.join(workspace, "tests/output/批量撤销-小窗口.png"),
        });
        await page.getByLabel("关闭撤销提示").click();
        await waitFor(async () => !(await snap()).batchUndo);
        assert.ok(
          (await snap()).store.projects
            .find((p) => p.id === "batch-c")
            .tags.includes("已整理待保留"),
        );
        await assert.rejects(undo(result.undo.token));
        await batch(["batch-a"], { pinned: false });
        const before = (await snap()).store;
        await app.close();
        await launch();
        assert.equal((await snap()).batchUndo, null);
        assert.deepEqual((await snap()).store, before);
        assert.equal(
          await fs.readFile(
            path.join(projects[0].root, "原始资料.txt"),
            "utf8",
          ),
          "原始资料保持不变",
        );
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
      `tests/output/batch-undo-${reproduce ? "reproduction" : bundle ? "package" : "source"}-report.json`,
    ),
    JSON.stringify(report, null, 2),
  );
}
