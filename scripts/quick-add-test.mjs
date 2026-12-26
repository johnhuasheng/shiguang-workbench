import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const workspace = path.resolve(".");
const runRoot = path.join(workspace, "测试资料", `自动添加验证-${Date.now()}`);
const rootA = path.join(runRoot, "中文项目 甲");
const rootB = path.join(runRoot, "课程资料乙");
const rootC = path.join(runRoot, "课程资料丙");
const rootD = path.join(runRoot, "项目补充");
const outside = path.join(runRoot, "链接目标");
const junction = path.join(runRoot, "不跟随的联接点");
const missing = path.join(runRoot, "已不存在的目录");
for (const root of [rootA, rootB, rootC, rootD, outside])
  await fs.mkdir(root, { recursive: true });
await fs.mkdir(path.join(rootB, "子目录"), { recursive: true });
await fs.writeFile(
  path.join(rootA, "项目记录.txt"),
  "自动添加验证：保持原文件内容。",
);
await fs.writeFile(
  path.join(rootB, "子目录/第一讲.txt"),
  "子目录中文课程资料。",
);
await fs.writeFile(path.join(rootC, "第三课.md"), "# 第三课");
await fs.writeFile(path.join(rootD, "补充.txt"), "项目补充资料");
await fs.symlink(outside, junction, "junction");
const source = await fs.readFile(path.join(rootA, "项目记录.txt"));
const env = {
  ...process.env,
  SHIGUANG_TEST_DATA: path.join(runRoot, "应用数据"),
};
delete env.ELECTRON_RUN_AS_NODE;
const output = path.join(workspace, "tests/output");
await fs.mkdir(output, { recursive: true });
const report = {
  startedAt: new Date().toISOString(),
  runRoot,
  checks: [],
  errors: [],
};
const bundle = process.env.SHIGUANG_TEST_BUNDLE;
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
  await page.waitForSelector(".app-shell");
  page.on("pageerror", (e) => report.errors.push(e.message));
  await app.evaluate(({ dialog }) => {
    globalThis.nextSelection = { canceled: true, filePaths: [] };
    dialog.showOpenDialog = async (_win, options) => {
      globalThis.lastDialogOptions = options;
      return globalThis.nextSelection;
    };
  });
}
async function selection(filePaths, canceled = false) {
  await app.evaluate(
    (_electron, value) => {
      globalThis.nextSelection = value;
    },
    { filePaths, canceled },
  );
}
const snapshot = () => page.evaluate(() => window.workbench.snapshot());
async function waitFor(test) {
  const until = Date.now() + 15000;
  while (Date.now() < until) {
    if (await test()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error("等待状态超时");
}
async function check(name, task) {
  await task();
  report.checks.push({ name, passed: true });
  console.log(`通过：${name}`);
}
try {
  await launch();
  await check("首次启动可见自动添加和一键批量添加，详细添加保留", async () => {
    await page
      .getByRole("button", { name: "自动添加文件夹", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "一键批量添加", exact: true })
      .waitFor();
    await page.getByRole("button", { name: "添加文件夹", exact: true }).click();
    await page.getByRole("dialog", { name: "添加一个文件夹" }).waitFor();
    await page.keyboard.press("Escape");
    await page.screenshot({ path: path.join(output, "自动添加-首页入口.png") });
  });
  await check("自动添加中文目录，不填写表单即保存并浏览真实文件", async () => {
    await selection([rootA]);
    await page
      .getByRole("button", { name: "自动添加第一个文件夹", exact: true })
      .click();
    await page
      .getByRole("button", { name: "项目记录.txt", exact: true })
      .waitFor();
    const s = await snapshot();
    assert.equal(s.store.projects.length, 1);
    assert.equal(s.store.projects[0].name, "中文项目 甲");
    assert.equal(s.store.projects[0].type, "其他");
    assert.equal(await page.getByRole("dialog").count(), 0);
    const options = await app.evaluate(() => globalThis.lastDialogOptions);
    assert.equal(options.properties.includes("multiSelections"), false);
  });
  const p = (await snapshot()).store.projects[0];
  await check(
    "已有条目再次自动添加直接打开，保留分类进度标签与备注",
    async () => {
      await page.evaluate(
        (p) =>
          window.workbench.saveProject(
            {
              ...p,
              type: "项目",
              tags: ["保留标签"],
              progress: 63,
              next: "继续原计划",
              pinned: true,
            },
            p.id,
          ),
        p,
      );
      await page.evaluate(
        (p) =>
          window.workbench.setMeta(
            { projectId: p.id, relative: "项目记录.txt" },
            { tags: ["重点"], note: "既有备注", favorite: true },
          ),
        p,
      );
      await selection([rootA.toUpperCase()]);
      await page
        .getByRole("button", { name: "自动添加文件夹", exact: true })
        .click();
      await page
        .getByRole("status")
        .filter({ hasText: "该文件夹已经添加过" })
        .waitFor();
      const s = await snapshot();
      assert.equal(s.store.projects.length, 1);
      assert.equal(s.store.projects[0].progress, 63);
      assert.equal(s.store.projects[0].type, "项目");
      assert.deepEqual(s.store.projects[0].tags, ["保留标签"]);
      assert.equal(s.store.meta[`${p.id}|项目记录.txt`].note, "既有备注");
    },
  );
  await check("取消单个或批量选择不写入管理数据", async () => {
    const before = JSON.stringify((await snapshot()).store);
    for (const label of ["自动添加文件夹", "一键批量添加"]) {
      await selection([], true);
      await page.getByRole("button", { name: label, exact: true }).click();
      await waitFor(
        async () =>
          !(await page
            .getByRole("button", { name: label, exact: true })
            .isDisabled()),
      );
      assert.equal(JSON.stringify((await snapshot()).store), before);
    }
  });
  await check(
    "批量多选、自动沿用课程分类、重复跳过并显示失效路径和联接点原因",
    async () => {
      await page.locator(".nav-item").filter({ hasText: "我的课程" }).click();
      await selection([rootA, rootB, rootB, rootC, missing, junction]);
      await page
        .getByRole("button", { name: "一键批量添加", exact: true })
        .click();
      await page.getByRole("dialog", { name: "文件夹添加结果" }).waitFor();
      const s = await snapshot();
      assert.equal(s.store.projects.length, 3);
      assert.equal(s.store.projects.find((p) => p.root === rootB).type, "课程");
      assert.equal(s.store.projects.find((p) => p.root === rootC).type, "课程");
      assert.equal(s.store.projects.find((x) => x.id === p.id).progress, 63);
      assert.equal(await page.locator(".quick-result-row").count(), 5);
      assert.equal(await page.locator(".quick-result-row.failed").count(), 2);
      const options = await app.evaluate(() => globalThis.lastDialogOptions);
      assert.ok(options.properties.includes("multiSelections"));
      await page.screenshot({
        path: path.join(output, "自动添加-批量结果.png"),
      });
      await page.getByRole("button", { name: "完成", exact: true }).click();
    },
  );
  await check(
    "全部重复时不重写配置、不重建索引，仍可打开已有条目",
    async () => {
      const file = (await snapshot()).dataPath,
        before = (await fs.stat(file)).mtimeMs;
      await selection([rootB, rootC]);
      await page
        .getByRole("button", { name: "一键批量添加", exact: true })
        .click();
      await page.getByRole("dialog", { name: "文件夹添加结果" }).waitFor();
      assert.equal((await fs.stat(file)).mtimeMs, before);
      assert.equal((await snapshot()).store.projects.length, 3);
      await page
        .getByRole("button", { name: "打开管理", exact: true })
        .first()
        .click();
      await page.getByRole("button", { name: "子目录", exact: true }).waitFor();
    },
  );
  await check(
    "自动加入的真实子目录可浏览，文件可搜索，管理数据重启后恢复",
    async () => {
      await page.getByRole("button", { name: "子目录", exact: true }).click();
      await page
        .getByRole("button", { name: "第一讲.txt", exact: true })
        .waitFor();
      await page.getByLabel("搜索资料", { exact: true }).fill("第一讲");
      await page
        .getByRole("button", { name: "第一讲.txt", exact: true })
        .waitFor();
      await app.close();
      await launch();
      const s = await snapshot();
      assert.equal(s.store.projects.length, 3);
      assert.equal(s.store.projects.find((x) => x.id === p.id).progress, 63);
      assert.equal(s.store.meta[`${p.id}|项目记录.txt`].favorite, true);
    },
  );
  await check(
    "项目内自动添加沿用项目分类，未选择的链接目标不被添加",
    async () => {
      await page
        .locator(".card-title")
        .filter({ hasText: "中文项目 甲" })
        .click();
      await selection([rootD]);
      await page
        .getByRole("button", { name: "自动添加文件夹", exact: true })
        .click();
      await page
        .getByRole("button", { name: "补充.txt", exact: true })
        .waitFor();
      const s = await snapshot();
      assert.equal(s.store.projects.find((x) => x.root === rootD).type, "项目");
      assert.equal(
        s.store.projects.some((x) => x.root === outside),
        false,
      );
      assert.deepEqual(
        await fs.readFile(path.join(rootA, "项目记录.txt")),
        source,
      );
      await assert.rejects(
        page.evaluate(() => window.workbench.quickAddFolders("无效分类", true)),
        /分类无效/,
      );
    },
  );
  await check("960×700窗口的三个添加入口均可见且没有横向溢出", async () => {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(960, 700),
    );
    for (const label of ["自动添加文件夹", "一键批量添加", "添加文件夹"]) {
      const box = await page
        .getByRole("button", { name: label, exact: true })
        .boundingBox();
      assert.ok(
        box && box.x >= 0 && box.x + box.width <= 960,
        `${label} 超出窗口`,
      );
    }
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.screenshot({ path: path.join(output, "自动添加-小窗口.png") });
  });
  assert.equal(report.errors.length, 0);
  report.passed = true;
  report.completedAt = new Date().toISOString();
  report.bundle = bundle || "源码构建";
} catch (e) {
  report.passed = false;
  report.failure = e.stack;
  console.error(e);
  process.exitCode = 1;
  if (page && !page.isClosed())
    await page
      .screenshot({ path: path.join(output, "自动添加-失败.png") })
      .catch(() => {});
} finally {
  if (app) await app.close().catch(() => {});
  await fs.writeFile(
    path.join(
      output,
      bundle ? "quick-add-package-report.json" : "quick-add-report.json",
    ),
    JSON.stringify(report, null, 2),
  );
}
