import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const workspace = path.resolve("."),
  root = path.join(workspace, "测试资料", `使用指引验证-${Date.now()}`),
  data = path.join(root, "应用数据"),
  folder = path.join(root, "中文课程资料"),
  outside = path.join(root, "没有添加的目录");
for (const dir of [data, path.join(folder, "子目录"), outside])
  await fs.mkdir(dir, { recursive: true });
await fs.writeFile(path.join(folder, "实际笔记.txt"), "原始内容保持不变");
await fs.writeFile(path.join(folder, "子目录/子课件.md"), "课件原件");
await fs.writeFile(path.join(outside, "不应被帮助扫描.txt"), "未添加资料");
const bundle = process.env.SHIGUANG_TEST_BUNDLE,
  reproduce = process.argv.includes("--reproduce"),
  env = { ...process.env, SHIGUANG_TEST_DATA: data };
delete env.ELECTRON_RUN_AS_NODE;
const report = { root, bundle: bundle || "源码构建", checks: [], errors: [] };
let app, page;
const snap = () => page.evaluate(() => window.workbench.snapshot());
async function waitFor(fn, ms = 12000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 65));
  }
  throw new Error("使用指引条件等待超时");
}
async function check(name, fn) {
  await fn();
  report.checks.push({ name, passed: true });
  console.log("通过：" + name);
}
async function help() {
  await page.keyboard.press("F1");
  await page.getByRole("dialog").waitFor();
  await page
    .getByRole("heading", { name: "拾光工作台怎么用", exact: true })
    .waitFor();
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
  if (reproduce) {
    assert.equal((await snap()).store.projects.length, 0);
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(
      await page.getByRole("button", { name: /使用帮助/ }).count(),
      0,
    );
    report.checks.push({
      name: "1.8已确认没有应用内使用帮助入口，首次上手需查外部说明",
      passed: true,
    });
  } else {
    await check(
      "首次空白状态下F1打开离线帮助，真实目录数为0且不自动添加资料",
      async () => {
        assert.equal((await snap()).store.projects.length, 0);
        await help();
        assert.match(
          await page.locator(".help-intro").textContent(),
          /当前已关联\s*0\s*个目录/,
        );
        assert.ok(await page.getByText(/进度由你手动填写/).isVisible());
        assert.equal((await snap()).store.projects.length, 0);
        await page.keyboard.press("Escape");
        assert.equal(await page.getByRole("dialog").count(), 0);
      },
    );
    await check(
      "帮助中的备份入口进入真实设置，查找入口正确聚焦搜索",
      async () => {
        await page
          .getByRole("button", { name: "使用帮助", exact: true })
          .click();
        await page
          .getByRole("button", { name: "查看数据与备份", exact: true })
          .click();
        await page
          .getByRole("heading", { name: "工作台设置", exact: true })
          .waitFor();
        assert.ok(
          await page
            .getByText((await snap()).dataPath, { exact: true })
            .isVisible(),
        );
        await help();
        await page
          .getByRole("button", { name: "开始查找文件", exact: true })
          .click();
        await waitFor(async () =>
          page
            .getByLabel("搜索资料")
            .evaluate((el) => el === document.activeElement),
        );
        assert.equal((await snap()).store.projects.length, 0);
      },
    );
    await check(
      "帮助中的添加操作调用现有选择窗口，只关联明确选中的中文目录",
      async () => {
        await app.evaluate(({ dialog }, folder) => {
          dialog.showOpenDialog = async () => ({
            canceled: false,
            filePaths: [folder],
          });
        }, folder);
        await help();
        await page
          .getByRole("button", { name: "添加资料文件夹", exact: true })
          .click();
        await page
          .getByRole("button", { name: "实际笔记.txt", exact: true })
          .waitFor();
        const s = await snap();
        assert.equal(s.store.projects.length, 1);
        assert.equal(s.store.projects[0].root, folder);
        await waitFor(
          async () =>
            (await snap()).statuses[s.store.projects[0].id]?.phase === "完成",
        );
        const result = await page.evaluate(() =>
          window.workbench.search({
            query: "不应被帮助扫描",
            projectId: "",
            kind: "",
            tag: "",
            favorite: false,
            sort: "name",
            offset: 0,
          }),
        );
        assert.equal(result.total, 0);
      },
    );
    await check(
      "帮助弹窗内CtrlK、Alt左右不切换背景，Tab焦点受控，Esc保留文件详情草稿",
      async () => {
        await page
          .getByRole("button", { name: "查看详情 实际笔记.txt", exact: true })
          .click();
        await page.getByLabel("文件备注").fill("查看帮助时保留的草稿");
        await help();
        await page.keyboard.press("Control+k");
        assert.ok(
          await page.evaluate(
            () => !!document.activeElement.closest('[role="dialog"]'),
          ),
        );
        await page.keyboard.press("Alt+ArrowLeft");
        await page
          .getByRole("heading", { name: "拾光工作台怎么用", exact: true })
          .waitFor();
        for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
        assert.ok(
          await page.evaluate(
            () => !!document.activeElement.closest('[role="dialog"]'),
          ),
        );
        await page.keyboard.press("Escape");
        assert.equal(
          await page.getByLabel("文件备注").inputValue(),
          "查看帮助时保留的草稿",
        );
        assert.ok(
          await page
            .getByLabel("文件备注")
            .evaluate((el) => el === document.activeElement),
        );
      },
    );
    await check(
      "从项目帮助开始查找仍使用当前项目范围，递归结果是真实文件",
      async () => {
        await help();
        await page
          .getByRole("button", { name: "开始查找文件", exact: true })
          .click();
        await waitFor(async () =>
          page
            .getByLabel("搜索资料")
            .evaluate((el) => el === document.activeElement),
        );
        await page.getByLabel("搜索资料").fill("子课件");
        await page
          .getByRole("button", { name: "子课件.md", exact: true })
          .waitFor();
        assert.equal(
          await page.getByLabel("搜索范围").inputValue(),
          (await snap()).store.projects[0].id,
        );
      },
    );
    await check(
      "编辑表单期间F1不覆盖未保存表单，原快捷键和数据保持正常",
      async () => {
        await page
          .getByRole("button", { name: "添加文件夹", exact: true })
          .click();
        await page.getByLabel("条目名称").fill("尚未保存的表单");
        await page.keyboard.press("F1");
        assert.equal(await page.getByRole("dialog").count(), 1);
        assert.equal(
          await page.getByLabel("条目名称").inputValue(),
          "尚未保存的表单",
        );
        await page.keyboard.press("Control+k");
        assert.ok(
          await page.evaluate(
            () => !!document.activeElement.closest('[role="dialog"]'),
          ),
        );
        await page.keyboard.press("Escape");
        assert.equal((await snap()).store.projects.length, 1);
        assert.equal(
          await fs.readFile(path.join(folder, "实际笔记.txt"), "utf8"),
          "原始内容保持不变",
        );
      },
    );
    await check(
      "960×700下帮助入口可见、弹窗不越界，滚动与返回工作台可用",
      async () => {
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].setSize(960, 700),
        );
        await page.waitForTimeout(200);
        const box = await page
            .getByRole("button", { name: "使用帮助", exact: true })
            .boundingBox(),
          height = await page.evaluate(() => innerHeight);
        assert.ok(box && box.y >= 0 && box.y + box.height <= height + 1);
        await help();
        assert.ok(
          await page.getByRole("dialog").evaluate((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.left >= 0 &&
              r.right <= innerWidth + 1 &&
              r.top >= 0 &&
              r.bottom <= innerHeight + 1
            );
          }),
        );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          true,
        );
        await page.screenshot({
          path: path.join(workspace, "tests/output/使用帮助-小窗口.png"),
        });
        await page
          .getByText("容易混淆的几件事", { exact: true })
          .scrollIntoViewIfNeeded();
        await page.getByText(/进度由你手动填写/).scrollIntoViewIfNeeded();
        await page.locator('.modal').evaluate(el=>{el.scrollTop=el.scrollHeight;});
        await page.waitForTimeout(100);
        assert.ok(await page.getByText(/进度由你手动填写/).evaluate(el=>{const r=el.getBoundingClientRect(),footer=el.closest('.modal').querySelector('.modal-footer').getBoundingClientRect();return r.top>=0&&r.bottom<=footer.top+1;}));
        await page.screenshot({
          path: path.join(workspace, "tests/output/使用帮助-进度与备份.png"),
        });
        await page
          .getByRole("button", { name: "回到工作台", exact: true })
          .click();
        assert.equal(await page.getByRole("dialog").count(), 0);
        await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(960,680));await page.waitForTimeout(100);
        const minimumBox=await page.getByRole('button',{name:'使用帮助',exact:true}).boundingBox();
        assert.ok(minimumBox&&minimumBox.y+minimumBox.height<=(await page.evaluate(()=>innerHeight))+1);
      },
    );
    assert.deepEqual(report.errors, []);
  }
} catch (e) {
  report.failure = e.stack;
  process.exitCode = 1;
  console.error(e);
  if (page && !page.isClosed())
    await page
      .screenshot({
        path: path.join(workspace, "tests/output/使用帮助-失败.png"),
      })
      .catch(() => {});
} finally {
  if (app) await app.close().catch(() => {});
  await fs.mkdir(path.join(workspace, "tests/output"), { recursive: true });
  await fs.writeFile(
    path.join(
      workspace,
      `tests/output/help-${reproduce ? "reproduction" : bundle ? "package" : "source"}-report.json`,
    ),
    JSON.stringify(report, null, 2),
  );
}
