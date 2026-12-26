import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const workspace = path.resolve("."),
  runRoot = path.join(workspace, "测试资料", `夜间首轮验证-${Date.now()}`),
  data = path.join(runRoot, "应用数据"),
  output = path.join(workspace, "tests/output");
const rootA = path.join(runRoot, "课程甲"),
  rootB = path.join(runRoot, "项目乙");
await fs.mkdir(path.join(rootA, "子目录"), { recursive: true });
await fs.mkdir(rootB, { recursive: true });
await fs.mkdir(data, { recursive: true });
await fs.mkdir(output, { recursive: true });
for (const [name, body] of [
  ["一级报告.txt", "原始测试文本保持不变"],
  ["预算.csv", "名称,数值\n项目,1"],
  ["示意图.png", "只用于名称与类型测试，不用于图片打开"],
])
  await fs.writeFile(path.join(rootA, name), body);
await fs.writeFile(
  path.join(rootA, "子目录/深层报告.md"),
  "只在子目录中的报告",
);
for (let i = 0; i < 160; i++)
  await fs.writeFile(
    path.join(rootA, `分页资料-${String(i).padStart(3, "0")}.txt`),
    "分页验证",
  );
const initialText = await fs.readFile(path.join(rootA, "一级报告.txt"));
const make = (id, name, root) => ({
  id,
  name,
  root,
  type: "其他",
  tags: ["保留标签"],
  description: "",
  status: "未开始",
  progress: 0,
  next: "",
  pinned: false,
  createdAt: Date.now(),
  visitedAt: 0,
});
const store = {
  version: 1,
  projects: [
    make("night-a", "课程甲", rootA),
    make("night-b", "项目乙", rootB),
  ],
  meta: {
    "night-a|预算.csv": { tags: ["账单"], note: "财务重点", favorite: true },
  },
  recent: [],
};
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
  bundle: bundle || "源码构建",
  checks: [],
  errors: [],
};
const snap = () => page.evaluate(() => window.workbench.snapshot());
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
async function waitFor(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw Error("验证条件等待超时");
}
async function check(name, fn) {
  await fn();
  report.checks.push({ name, passed: true });
  console.log(`通过：${name}`);
}
async function enterA() {
  await page.locator(".nav-item").filter({ hasText: "全部资料" }).click();
  await page.locator(".card-title").filter({ hasText: "课程甲" }).click();
  await page.getByLabel("筛选当前文件夹", { exact: true }).waitFor();
}
try {
  await launch();
  await check("当前文件夹筛选只查当前层，Ctrl+F聚焦正确", async () => {
    await enterA();
    await page.keyboard.press("Control+f");
    assert.equal(
      await page
        .getByLabel("筛选当前文件夹")
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.getByLabel("筛选当前文件夹").fill("报告");
    await page
      .getByRole("button", { name: "一级报告.txt", exact: true })
      .waitFor();
    assert.equal(await page.locator(".file-row").count(), 1);
    await page.getByLabel("筛选当前文件夹").fill("深层报告");
    await page.getByText("当前文件夹没有匹配结果", { exact: true }).waitFor();
  });
  await check("当前层可按文件类型、标签和备注组合筛选", async () => {
    await page.getByLabel("筛选当前文件夹").fill("财务");
    await page.getByLabel("当前文件夹类型筛选").selectOption("@表格");
    await page.getByRole("button", { name: "预算.csv", exact: true }).waitFor();
    assert.equal(await page.locator(".file-row").count(), 1);
    await page.getByLabel("筛选当前文件夹").fill("账单");
    await page.getByRole("button", { name: "预算.csv", exact: true }).waitFor();
    await page.getByLabel("当前文件夹类型筛选").selectOption("@图片");
    await page.getByText("当前文件夹没有匹配结果", { exact: true }).waitFor();
  });
  await check("当前文件夹筛选先匹配再分页，160项的第二页为10项", async () => {
    await page
      .getByRole("button", { name: "清除当前筛选", exact: true })
      .click();
    await page.getByLabel("筛选当前文件夹").fill("分页");
    await waitFor(
      async () => (await page.locator(".file-row").count()) === 150,
    );
    await page.getByRole("button", { name: "下一页", exact: true }).click();
    await waitFor(async () => (await page.locator(".file-row").count()) === 10);
    assert.ok(
      await page.locator(".content").evaluate((el) => el.scrollTop < 20),
      "分页后应回到结果起点",
    );
    await page.screenshot({
      path: path.join(output, "夜间首轮-当前层筛选分页.png"),
    });
  });
  await check(
    "进入子文件夹自动清空当前层筛选，仍能递归搜索整个项目",
    async () => {
      await page.getByLabel("筛选当前文件夹").fill("子目录");
      await page.getByRole("button", { name: "子目录", exact: true }).click();
      await page
        .getByRole("button", { name: "深层报告.md", exact: true })
        .waitFor();
      assert.equal(await page.getByLabel("筛选当前文件夹").inputValue(), "");
      await page.getByRole("button", { name: "返回上级", exact: true }).click();
      await page.getByLabel("搜索资料").fill("深层报告");
      await page
        .getByRole("button", { name: "深层报告.md", exact: true })
        .waitFor();
    },
  );
  await check(
    "目录批量添加多个标签自动去重，保留已有标签和文件备注收藏",
    async () => {
      await page.locator(".nav-item").filter({ hasText: "全部资料" }).click();
      await page.getByLabel("全选筛选后的文件夹").check();
      await page.getByLabel("批量添加标签").fill("期末，常用，期末");
      await page.getByRole("button", { name: "添加标签", exact: true }).click();
      await waitFor(async () =>
        (await snap()).store.projects.every((p) => p.tags.includes("期末")),
      );
      const s = await snap();
      assert.deepEqual(s.store.projects[0].tags, ["保留标签", "期末", "常用"]);
      assert.equal(s.store.meta["night-a|预算.csv"].note, "财务重点");
      assert.equal(s.store.meta["night-a|预算.csv"].favorite, true);
    },
  );
  await check(
    "批量移除当前筛选标签后自动恢复列表，不误显示资料消失",
    async () => {
      await page.getByLabel("文件夹标签筛选").selectOption("期末");
      await page.getByLabel("全选筛选后的文件夹").check();
      await page.getByLabel("批量移除标签").selectOption("期末");
      await waitFor(async () =>
        (await snap()).store.projects.every((p) => !p.tags.includes("期末")),
      );
      await waitFor(
        async () => (await page.locator(".library-item").count()) === 2,
      );
      assert.equal(await page.getByLabel("文件夹标签筛选").inputValue(), "");
      assert.ok(
        (await snap()).store.projects.every(
          (p) => p.tags.includes("保留标签") && p.tags.includes("常用"),
        ),
      );
      await page.screenshot({
        path: path.join(output, "夜间首轮-批量标签.png"),
      });
    },
  );
  await check("标签超限时批量事务整体不生效，非法参数被拒绝", async () => {
    const s = await snap(),
      p = s.store.projects[1];
    await page.evaluate(
      (p) =>
        window.workbench.saveProject(
          { ...p, tags: Array.from({ length: 50 }, (_, i) => `标签${i}`) },
          p.id,
        ),
      p,
    );
    const before = JSON.stringify((await snap()).store);
    await assert.rejects(
      page.evaluate(() =>
        window.workbench.updateProjects(["night-a", "night-b"], {
          addTags: ["额外"],
        }),
      ),
      /最多 50/,
    );
    assert.equal(JSON.stringify((await snap()).store), before);
    await assert.rejects(
      page.evaluate(() =>
        window.workbench.updateProjects(["night-a"], {
          removeTags: "不是数组",
        }),
      ),
      /标签格式/,
    );
    await assert.rejects(
      page.evaluate(() =>
        window.workbench.browse("night-a", "", "name", 0, { query: 5 }),
      ),
      /筛选条件无效/,
    );
  });
  await check(
    "批量标签重启后恢复，原始资料字节不改变，小窗口无横向溢出",
    async () => {
      await app.close();
      await launch();
      assert.ok((await snap()).store.projects[0].tags.includes("常用"));
      assert.deepEqual(
        await fs.readFile(path.join(rootA, "一级报告.txt")),
        initialText,
      );
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setSize(960, 700),
      );
      await enterA();
      await page.getByLabel("筛选当前文件夹").fill("一级报告");
      await page
        .getByRole("button", { name: "一级报告.txt", exact: true })
        .waitFor();
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.screenshot({ path: path.join(output, "夜间首轮-小窗口.png") });
    },
  );
  await check("编辑弹窗打开时Ctrl+K不会把焦点带到背景搜索框", async () => {
    await page.getByRole("button", { name: "添加文件夹", exact: true }).click();
    await page.getByRole("dialog", { name: "添加一个文件夹" }).waitFor();
    await page.keyboard.press("Control+k");
    assert.equal(
      await page.evaluate(
        () => !!document.activeElement?.closest('[role="dialog"]'),
      ),
      true,
    );
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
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
      .screenshot({ path: path.join(output, "夜间首轮-失败.png") })
      .catch(() => {});
} finally {
  if (app) await app.close().catch(() => {});
  await fs.writeFile(
    path.join(
      output,
      bundle
        ? "night-features-package-report.json"
        : "night-features-report.json",
    ),
    JSON.stringify(report, null, 2),
  );
}
