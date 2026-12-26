import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const workspace = path.resolve("."),
  root = path.join(workspace, "测试资料", `草稿桌面-${Date.now()}`),
  data = path.join(root, "应用数据"),
  files = path.join(root, "中文资料");
await fs.mkdir(data, { recursive: true });
await fs.mkdir(files, { recursive: true });
await fs.writeFile(path.join(files, "笔记.txt"), "原始资料不可修改");
await fs.writeFile(path.join(files, "其他.txt"), "其他原件");
const meta = { tags: ["正式标签"], note: "已保存备注", favorite: false };
await fs.writeFile(
  path.join(data, "workbench.json"),
  JSON.stringify({
    version: 1,
    projects: [
      {
        id: "draft-a",
        name: "草稿验证",
        root: files,
        type: "其他",
        tags: [],
        description: "",
        status: "未开始",
        progress: 0,
        next: "",
        pinned: false,
        createdAt: Date.now(),
        visitedAt: 0,
      },
    ],
    meta: { "draft-a|笔记.txt": meta },
    recent: [],
  }),
);
const bundle = process.env.SHIGUANG_TEST_BUNDLE,
  reproduce = process.argv.includes("--reproduce"),
  report = { root, bundle: bundle || "源码构建", checks: [], errors: [] };
let app, page;
const env = { ...process.env, SHIGUANG_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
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
async function enter() {
  await page.locator(".nav-item").filter({ hasText: "全部资料" }).click();
  await page.locator(".card-title").filter({ hasText: "草稿验证" }).click();
  await page
    .getByRole("button", { name: "查看详情 笔记.txt", exact: true })
    .click();
  await page.getByLabel("文件备注").waitFor();
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="文件备注"]').disabled,
  );
}
async function check(name, fn) {
  await fn();
  report.checks.push({ name, passed: true });
  console.log("通过：" + name);
}
const saved = () => page.evaluate(() => window.workbench.snapshot());
const ref = { projectId: "draft-a", relative: "笔记.txt" };
try {
  await launch();
  await enter();
  if (reproduce) {
    await page.getByLabel("文件备注").fill("未保存草稿");
    await page.getByLabel("关闭文件详情").click();
    await page
      .getByRole("button", { name: "查看详情 笔记.txt", exact: true })
      .click();
    assert.equal(await page.getByLabel("文件备注").inputValue(), "已保存备注");
    report.checks.push({
      name: "1.3已复现关闭详情丢失未保存备注",
      passed: true,
    });
  } else {
    await check("关闭详情后恢复标签备注草稿，正式管理记录不变", async () => {
      await page.getByLabel("文件备注").fill("未保存草稿");
      await page.getByLabel("文件标签").fill("草稿标签，重点");
      await page.getByLabel("关闭文件详情").click();
      await page
        .getByRole("button", { name: "查看详情 笔记.txt", exact: true })
        .click();
      await page.waitForFunction(
        () =>
          document.querySelector('[aria-label="文件备注"]').value ===
          "未保存草稿",
      );
      assert.equal(
        await page.getByLabel("文件标签").inputValue(),
        "草稿标签，重点",
      );
      assert.deepEqual((await saved()).store.meta["draft-a|笔记.txt"], meta);
    });
    await page.screenshot({path:path.join(workspace,'tests/output/文件详情-草稿恢复.png')});
    await check("最后一次输入后立即关闭窗口，重启恢复最新草稿", async () => {
      await page.getByLabel("文件备注").fill("快速关闭前最后输入");
      const closed = app.waitForEvent("close");
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].close(),
      );
      await closed;
      await launch();
      await enter();
      await page.waitForFunction(
        () =>
          document.querySelector('[aria-label="文件备注"]').value ===
          "快速关闭前最后输入",
      );
      assert.equal(
        (await saved()).store.meta["draft-a|笔记.txt"].note,
        "已保存备注",
      );
    });
    await check("保存后写入正式数据并清除对应草稿", async () => {
      await page.getByRole("button", { name: /^保存标签与备注/ }).click();
      await page.waitForFunction(
        async () =>
          !(await window.workbench.readDraft({
            projectId: "draft-a",
            relative: "笔记.txt",
          })),
      );
      assert.equal(
        (await saved()).store.meta["draft-a|笔记.txt"].note,
        "快速关闭前最后输入",
      );
    });
    await check("保存期间继续输入不会被旧保存覆盖或清除", async () => {
      await page.getByLabel("文件备注").fill("准备正式保存");
      await app.evaluate(async () => {
        const fs = process.getBuiltinModule("fs/promises");
        globalThis.originalDraftRename = fs.rename;
        fs.rename = async (...args) => {
          if (String(args[1]).endsWith("workbench.json"))
            await new Promise((r) => setTimeout(r, 700));
          return globalThis.originalDraftRename(...args);
        };
      });
      await page.getByRole("button", { name: /^保存标签与备注/ }).click();
      await page.getByLabel("文件备注").fill("保存中继续编辑的新草稿");
      await page.waitForFunction(
        async () =>
          (await window.workbench.snapshot()).store.meta["draft-a|笔记.txt"]
            .note === "准备正式保存",
      );
      await page.waitForFunction(
        async () =>
          (
            await window.workbench.readDraft({
              projectId: "draft-a",
              relative: "笔记.txt",
            })
          )?.note === "保存中继续编辑的新草稿",
      );
      await page.waitForTimeout(350);
      assert.equal(
        await page.getByLabel("文件备注").inputValue(),
        "保存中继续编辑的新草稿",
      );
      await app.evaluate(async () => {
        const fs = process.getBuiltinModule("fs/promises");
        fs.rename = globalThis.originalDraftRename;
      });
    });
    await check("收藏变更保留未保存草稿，主动放弃只恢复正式内容", async () => {
      await page.evaluate(
        (ref) => window.workbench.setMeta(ref, { favorite: true }),
        ref,
      );
      assert.ok(
        await page.evaluate((ref) => window.workbench.readDraft(ref), ref),
      );
      page.once("dialog", (dialog) => dialog.accept());
      await page
        .getByRole("button", { name: "放弃草稿，恢复保存内容" })
        .click();
      await page.waitForFunction(
        () =>
          document.querySelector('[aria-label="文件备注"]').value ===
          "准备正式保存",
      );
      assert.equal(
        await page.evaluate((ref) => window.workbench.readDraft(ref), ref),
        null,
      );
    });
    await check("草稿越界引用被拒绝；原件内容未改变", async () => {
      const error = await page.evaluate(async () => {
        try {
          await window.workbench.writeDraft(
            { projectId: "draft-a", relative: "../外部.txt" },
            { tagText: "", note: "x", updatedAt: 0 },
          );
          return false;
        } catch {
          return true;
        }
      });
      assert.ok(error);
      assert.equal(
        await fs.readFile(path.join(files, "笔记.txt"), "utf8"),
        "原始资料不可修改",
      );
    });
    await check("草稿写入失败时阻止无提示关闭，返回后可重试保存", async () => {
      await app.evaluate(({ dialog }) => {
        const fs = process.getBuiltinModule("fs/promises");
        globalThis.draftRename = fs.rename;
        fs.rename = async (...args) => {
          if (String(args[1]).endsWith("drafts.json"))
            throw new Error("测试：磁盘写入失败");
          return globalThis.draftRename(...args);
        };
        dialog.showMessageBox = async () => {
          globalThis.closeWarningSeen = true;
          return { response: 0, checkboxChecked: false };
        };
      });
      const rejected = await page.evaluate(async (ref) => {
        try {
          await window.workbench.writeDraft(ref, {
            tagText: "",
            note: "失败后恢复",
            updatedAt: 0,
          });
          return false;
        } catch {
          return true;
        }
      }, ref);
      assert.ok(rejected);
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].close(),
      );
      for (let i = 0; i < 50; i++) {
        if (await app.evaluate(() => globalThis.closeWarningSeen)) break;
        await new Promise((r) => setTimeout(r, 40));
      }
      assert.equal(await app.evaluate(() => globalThis.closeWarningSeen), true);
      assert.equal(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].isEnabled(),
        ),
        true,
      );
      await app.evaluate(() => {
        process.getBuiltinModule("fs/promises").rename = globalThis.draftRename;
      });
      await page.evaluate(
        (ref) =>
          window.workbench.writeDraft(ref, {
            tagText: "",
            note: "失败后重试成功",
            updatedAt: 0,
          }),
        ref,
      );
      assert.match(
        await fs.readFile(path.join(data, "drafts.json"), "utf8"),
        /失败后重试成功/,
      );
    });
    await check("导出不包含未保存内容；导入前独立备份草稿", async () => {
      await page.getByLabel("文件备注").fill("导入前应保留的草稿");
      await page
        .getByText("本机草稿已保护，点击保存后用于搜索与筛选。", {
          exact: true,
        })
        .waitFor();
      const exported = path.join(root, "导出配置.json");
      await app.evaluate(({ dialog }, file) => {
        dialog.showSaveDialog = async () => ({
          canceled: false,
          filePath: file,
        });
      }, exported);
      await page.evaluate(() => window.workbench.exportConfig());
      const config = JSON.parse(await fs.readFile(exported, "utf8"));
      assert.equal(config.meta["draft-a|笔记.txt"].note, "准备正式保存");
      assert.ok(!JSON.stringify(config).includes("导入前应保留的草稿"));
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [file],
        });
        dialog.showMessageBox = async () => ({
          response: 1,
          checkboxChecked: false,
        });
      }, exported);
      assert.equal(
        await page.evaluate(() => window.workbench.importConfig()),
        true,
      );
      assert.equal(
        await page.evaluate((ref) => window.workbench.readDraft(ref), ref),
        null,
      );
      const backups = (await fs.readdir(data)).filter((name) =>
        name.startsWith("drafts.json.before-import-"),
      );
      assert.equal(backups.length, 1);
      assert.match(
        await fs.readFile(path.join(data, backups[0]), "utf8"),
        /导入前应保留的草稿/,
      );
    });
    await check("移除条目清理其草稿，原始文件保留", async () => {
      await page.evaluate(
        (ref) =>
          window.workbench.writeDraft(ref, {
            tagText: "",
            note: "移除测试草稿",
            updatedAt: 0,
          }),
        ref,
      );
      await page.evaluate(() => window.workbench.removeProject("draft-a"));
      assert.equal((await saved()).store.projects.length, 0);
      const draftStore = JSON.parse(
        await fs.readFile(path.join(data, "drafts.json"), "utf8"),
      );
      assert.equal(Object.keys(draftStore.drafts).length, 0);
      assert.equal(
        await fs.readFile(path.join(files, "笔记.txt"), "utf8"),
        "原始资料不可修改",
      );
    });
    await page.screenshot({
      path: path.join(workspace, "tests/output/草稿保护.png"),
    });
    assert.deepEqual(report.errors, []);
  }
} catch (e) {
  report.failure = e.stack;
  throw e;
} finally {
  if (app) await app.close().catch(() => {});
  await fs.mkdir(path.join(workspace, "tests/output"), { recursive: true });
  await fs.writeFile(
    path.join(
      workspace,
      `tests/output/draft-${reproduce ? "reproduction" : bundle ? "package" : "source"}-report.json`,
    ),
    JSON.stringify(report, null, 2),
  );
}
