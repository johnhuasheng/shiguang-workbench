import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const workspace = path.resolve("."),
  root = path.join(workspace, "测试资料", `导航验证-${Date.now()}`),
  data = path.join(root, "应用数据"),
  folder = path.join(root, "导航资料甲");
await fs.mkdir(data, { recursive: true });
await fs.mkdir(path.join(folder, "子目录/深层"), { recursive: true });
await fs.writeFile(
  path.join(folder, "子目录/深层/深层课件.txt"),
  "原始测试课件",
);
for (let i = 0; i < 160; i++)
  await fs.writeFile(
    path.join(folder, `分页课件-${String(i).padStart(3, "0")}.txt`),
    "分页验证",
  );
const make = (id, name, root) => ({
  id,
  name,
  root,
  type: "课程",
  tags: ["常用目录"],
  description: "",
  status: "进行中",
  progress: 35,
  next: "保留下一步",
  pinned: false,
  createdAt: Date.now(),
  visitedAt: 0,
});
const projects = [make("nav-a", "导航资料甲", folder)];
for (let i = 0; i < 54; i++) {
  const dir = path.join(root, `其他目录-${String(i).padStart(2, "0")}`);
  await fs.mkdir(dir);
  projects.push(make(`nav-${i}`, path.basename(dir), dir));
}
const meta = {
  "nav-a|子目录\\深层\\深层课件.txt": {
    tags: ["复习"],
    note: "正式备注",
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
async function check(name, fn) {
  await fn();
  report.checks.push({ name, passed: true });
  console.log("通过：" + name);
}
async function waitFor(fn, ms = 12000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error("等待导航状态超时");
}
const nav = (name) =>
  page.locator(".nav-item").filter({ hasText: name }).click();
const back = () =>
  page.getByRole("button", { name: "后退", exact: true }).click();
const forward = () =>
  page.getByRole("button", { name: "前进", exact: true }).click();
const openTarget = async () => {
  await nav("全部资料");
  await page.getByLabel("查找已添加的文件夹").fill("导航资料");
  await page.locator(".card-title").filter({ hasText: "导航资料甲" }).click();
  await page.getByLabel("筛选当前文件夹").waitFor();
};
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
    await openTarget();
    await nav("全部资料");
    assert.equal(await page.getByLabel("查找已添加的文件夹").inputValue(), "");
    assert.equal(
      await page.getByRole("button", { name: "后退", exact: true }).count(),
      0,
    );
    report.checks.push({
      name: "1.5已复现返回目录列表丢失查找条件且无历史后退入口",
      passed: true,
    });
  } else {
    await check("返回与前进恢复目录列表查找条件", async () => {
      assert.equal(
        await page
          .getByRole("button", { name: "后退", exact: true })
          .isDisabled(),
        true,
      );
      await openTarget();
      await back();
      await page.getByLabel("查找已添加的文件夹").waitFor();
      assert.equal(
        await page.getByLabel("查找已添加的文件夹").inputValue(),
        "导航资料",
      );
      await forward();
      await page.getByLabel("筛选当前文件夹").waitFor();
    });
    await check(
      "后退恢复当前层筛选、类型、排序、第二页与滚动位置",
      async () => {
        await page.getByLabel("筛选当前文件夹").fill("分页课件");
        await page.getByLabel("当前文件夹类型筛选").selectOption("@文档");
        await page.getByLabel("排序方式").selectOption("name-desc");
        await waitFor(
          async () => (await page.locator(".file-row").count()) === 150,
        );
        await page.getByRole("button", { name: "下一页", exact: true }).click();
        await waitFor(
          async () => (await page.locator(".file-row").count()) === 10,
        );
        const scroll = await page.locator(".content").evaluate((el) => {
          el.scrollTop = 240;
          return el.scrollTop;
        });
        await nav("我的收藏");
        await back();
        await page.getByLabel("筛选当前文件夹").waitFor();
        await waitFor(
          async () => (await page.locator(".file-row").count()) === 10,
        );
        assert.equal(
          await page.getByLabel("筛选当前文件夹").inputValue(),
          "分页课件",
        );
        assert.equal(
          await page.getByLabel("当前文件夹类型筛选").inputValue(),
          "@文档",
        );
        assert.equal(
          await page.getByLabel("排序方式").inputValue(),
          "name-desc",
        );
        assert.equal(
          await page
            .getByRole("button", { name: "上一页", exact: true })
            .isEnabled(),
          true,
        );
        await waitFor(
          async () =>
            Math.abs(
              (await page.locator(".content").evaluate((el) => el.scrollTop)) -
                scroll,
            ) < 30,
        );
      },
    );
    await check(
      "返回搜索保留关键词、项目范围、文件类型、标签与收藏组合条件",
      async () => {
        await page.getByLabel("搜索资料").fill("深层课件");
        await page.getByLabel("文件类型筛选").selectOption("@文档");
        await page.getByLabel("标签筛选").selectOption("复习");
        await page.getByLabel("仅收藏", { exact: true }).check();
        await page
          .getByRole("button", { name: "深层课件.txt", exact: true })
          .waitFor();
        await nav("全部资料");
        await back();
        await page
          .getByRole("button", { name: "深层课件.txt", exact: true })
          .waitFor();
        assert.equal(
          await page.getByLabel("搜索资料").inputValue(),
          "深层课件",
        );
        assert.equal(await page.getByLabel("搜索范围").inputValue(), "nav-a");
        assert.equal(
          await page.getByLabel("文件类型筛选").inputValue(),
          "@文档",
        );
        assert.equal(await page.getByLabel("标签筛选").inputValue(), "复习");
        assert.ok(await page.getByLabel("仅收藏", { exact: true }).isChecked());
      },
    );
    await check("Alt左右支持多层目录、返回上级与草稿恢复", async () => {
      await openTarget();
      await page.getByLabel("筛选当前文件夹").fill("子目录");
      await page.getByRole("button", { name: "子目录", exact: true }).click();
      assert.equal(await page.getByLabel("筛选当前文件夹").inputValue(), "");
      await page.getByRole("button", { name: "深层", exact: true }).click();
      await page
        .getByRole("button", { name: "查看详情 深层课件.txt", exact: true })
        .click();
      await page.getByLabel("文件备注").fill("导航过程中的草稿");
      await page.keyboard.press("Alt+ArrowLeft");
      await page.getByRole("button", { name: "深层", exact: true }).waitFor();
      await page.keyboard.press("Alt+ArrowRight");
      await page
        .getByRole("button", { name: "深层课件.txt", exact: true })
        .waitFor();
      await page
        .getByRole("button", { name: "查看详情 深层课件.txt", exact: true })
        .click();
      await waitFor(
        async () =>
          (await page.getByLabel("文件备注").inputValue()) ===
          "导航过程中的草稿",
      );
      await page.getByLabel("关闭文件详情").click();
      await page.getByLabel("返回上级").click();
      await page.getByRole("button", { name: "深层", exact: true }).waitFor();
      await back();
      await page
        .getByRole("button", { name: "深层课件.txt", exact: true })
        .waitFor();
    });
    await check("编辑弹窗阻止后台历史导航，新跳转清除前进分支", async () => {
      await page
        .getByRole("button", { name: "添加文件夹", exact: true })
        .click();
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Alt+ArrowLeft");
      assert.equal(await page.getByRole("dialog").count(), 1);
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "深层课件.txt", exact: true })
        .waitFor();
      await back();
      await nav("设置与备份");
      assert.equal(
        await page
          .getByRole("button", { name: "前进", exact: true })
          .isDisabled(),
        true,
      );
    });
    await check("目录列表第二页返回后保留，批量勾选不会误恢复", async () => {
      await nav("全部资料");
      await page.getByLabel("查找已添加的文件夹").fill("");
      await page.getByLabel("文件夹排序").selectOption("name");
      await page.getByRole("button", { name: "下一页", exact: true }).click();
      await waitFor(
        async () => (await page.locator(".library-item").count()) === 5,
      );
      const item = page.locator(".card-title").first();
      await item.click();
      await page.getByLabel("筛选当前文件夹").waitFor();
      await back();
      await page.getByLabel("查找已添加的文件夹").waitFor();
      await waitFor(
        async () => (await page.locator(".library-item").count()) === 5,
      );
      assert.ok(
        await page
          .getByRole("button", { name: "上一页", exact: true })
          .isEnabled(),
      );
      assert.equal(
        await page
          .locator('.library-item input[type="checkbox"]:checked')
          .count(),
        0,
      );
    });
    await check("已移除条目的历史记录被跳过，原文件夹不删除", async () => {
      const itemName = await page.locator(".card-title").first().textContent();
      const snapshot = await page.evaluate(() => window.workbench.snapshot());
      const target = snapshot.store.projects.find(
        (p) => p.name === itemName.trim(),
      );
      assert.ok(target);
      await page.locator(".card-title").first().click();
      await page.getByLabel("筛选当前文件夹").waitFor();
      await nav("全部资料");
      await app.evaluate(({ dialog }) => {
        dialog.showMessageBox = async () => ({
          response: 1,
          checkboxChecked: false,
        });
      });
      await page.evaluate(
        (id) => window.workbench.removeProject(id),
        target.id,
      );
      await waitFor(
        async () =>
          (await page.evaluate(() => window.workbench.snapshot())).store
            .projects.length === 54,
      );
      await page.waitForTimeout(250);
      await back();
      await page.getByLabel("查找已添加的文件夹").waitFor();
      assert.equal(
        await page.getByText("条目已移除", { exact: true }).count(),
        0,
      );
      assert.ok((await fs.stat(target.root)).isDirectory());
    });
    await check(
      "960×700下历史按钮可见且无横向溢出，管理数据与原件保留",
      async () => {
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].setSize(960, 700),
        );
        await page.waitForTimeout(220);
        assert.ok(
          await page
            .getByRole("button", { name: "后退", exact: true })
            .isVisible(),
        );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          true,
        );
        const saved = await page.evaluate(() => window.workbench.snapshot());
        assert.deepEqual(saved.store.meta, meta);
        assert.equal(saved.store.projects[0].progress, 35);
        assert.equal(
          await fs.readFile(
            path.join(folder, "子目录/深层/深层课件.txt"),
            "utf8",
          ),
          "原始测试课件",
        );
        await page.screenshot({
          path: path.join(workspace, "tests/output/导航-小窗口.png"),
        });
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
      .screenshot({ path: path.join(workspace, "tests/output/导航-失败.png") })
      .catch(() => {});
} finally {
  if (app) await app.close().catch(() => {});
  await fs.mkdir(path.join(workspace, "tests/output"), { recursive: true });
  await fs.writeFile(
    path.join(
      workspace,
      `tests/output/navigation-${reproduce ? "reproduction" : bundle ? "package" : "source"}-report.json`,
    ),
    JSON.stringify(report, null, 2),
  );
}
