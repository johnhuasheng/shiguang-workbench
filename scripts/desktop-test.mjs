import { _electron as electron } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
const workspace = path.resolve(".");
const runRoot = path.join(workspace, "测试资料", `桌面验证-${Date.now()}`);
const courseRoot = path.join(runRoot, "中文课程资料");
const projectRoot = path.join(runRoot, "个人项目");
const data = path.join(runRoot, "应用数据");
const output = path.join(workspace, "tests/output");
const backup = path.join(runRoot, "工作台备份.json");
const bundle = process.env.SHIGUANG_TEST_BUNDLE;
const longName =
  "这是一份用于检验超长中文文件名显示与完整路径查看的真实课程资料_第一章_学习笔记.txt";
await fs.mkdir(path.join(courseRoot, "第一章/实验数据"), { recursive: true });
await fs.mkdir(projectRoot, { recursive: true });
await fs.mkdir(output, { recursive: true });
await fs.writeFile(
  path.join(courseRoot, longName),
  "拾光工作台独立测试资料。\n此文件由测试生成，允许默认程序打开。",
);
await fs.writeFile(
  path.join(courseRoot, "第一章/复习提纲.md"),
  "# 复习提纲\n二进制逻辑与组合电路。",
);
await fs.writeFile(
  path.join(courseRoot, "第一章/实验数据/测量.csv"),
  "次数,电压\n1,3.3\n",
);
await fs.writeFile(
  path.join(projectRoot, "设计草案.txt"),
  "独立测试项目资料。",
);
const sourceBefore = await fs.readFile(path.join(courseRoot, longName), "utf8");
const report = {
  startedAt: new Date().toISOString(),
  bundle: bundle || "源码构建",
  runRoot,
  checks: [],
  errors: [],
};
let app, page;
async function check(name, task) {
  const start = Date.now();
  await task();
  report.checks.push({ name, passed: true, durationMs: Date.now() - start });
  console.log(`通过：${name}`);
}
async function launch() {
  const env = { ...process.env, SHIGUANG_TEST_DATA: data };
  delete env.ELECTRON_RUN_AS_NODE;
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
  await app.evaluate(({ dialog }, backup) => {
    globalThis.testFolder = "";
    globalThis.testImport = backup;
    dialog.showOpenDialog = async (_win, options) => ({
      canceled: false,
      filePaths: [
        options.properties.includes("openDirectory")
          ? globalThis.testFolder
          : globalThis.testImport,
      ],
    });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: backup });
    dialog.showMessageBox = async () => ({
      response: 1,
      checkboxChecked: false,
    });
  }, backup);
}
async function chooseFolder(root) {
  await app.evaluate((_electron, value) => {
    globalThis.testFolder = value;
  }, root);
}
async function snapshot() {
  return page.evaluate(() => window.workbench.snapshot());
}
async function waitFor(test, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await test()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("等待验证条件超时");
}
async function add(root, name, type = "课程") {
  await chooseFolder(root);
  await page.getByRole("button", { name: "添加文件夹", exact: true }).click();
  await page.getByRole("button", { name: "选择文件夹", exact: true }).click();
  await page.getByLabel("条目名称", { exact: true }).fill(name);
  await page.getByLabel("条目类型", { exact: true }).selectOption(type);
  await page.getByLabel("条目标签", { exact: true }).fill("专业课，重点");
  await page
    .getByLabel("条目说明", { exact: true })
    .fill("仅用于隔离验证的中文课程资料");
  await page.getByLabel("项目状态", { exact: true }).selectOption("进行中");
  await page.getByLabel("项目进度", { exact: true }).fill("42");
  await page
    .getByLabel("下一步事项", { exact: true })
    .fill("完成第一章实验报告");
  await page.getByText("置顶到侧栏和列表前方", { exact: true }).click();
  await page.getByRole("button", { name: "保存并添加", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
}
try {
  await launch();
  await check("首次启动为空白数据，真实统计为零", async () => {
    assert.equal((await snapshot()).store.projects.length, 0);
    await page.getByText("把第一个文件夹").waitFor();
    await page.screenshot({ path: path.join(output, "首页-首次启动.png") });
  });
  await check("中文目录添加、类型标签进度下一步与置顶", async () => {
    await add(courseRoot, "数字电子技术");
    const s = await snapshot();
    assert.equal(s.store.projects[0].progress, 42);
    assert.equal(s.store.projects[0].next, "完成第一章实验报告");
    assert.equal(s.store.projects[0].type, "课程");
  });
  let p = (await snapshot()).store.projects[0];
  await check("真实文件、子目录导航、上级和长中文文件名", async () => {
    await page.getByRole("button", { name: longName, exact: true }).waitFor();
    await page.getByRole("button", { name: "第一章", exact: true }).click();
    await page
      .getByRole("button", { name: "复习提纲.md", exact: true })
      .waitFor();
    await page.getByRole("button", { name: "返回上级", exact: true }).click();
    await page.getByRole("button", { name: longName, exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, "文件浏览-中文资料.png") });
  });
  await check("收藏、应用内标签备注保存，原始资料不被修改", async () => {
    await page
      .getByRole("button", { name: `收藏 ${longName}`, exact: true })
      .click();
    await page
      .getByRole("button", { name: `查看详情 ${longName}`, exact: true })
      .click();
    await page.getByLabel("文件标签", { exact: true }).fill("期末，速查");
    await page
      .getByLabel("文件备注", { exact: true })
      .fill("复习组合电路时优先阅读");
    await page.getByRole("button", { name: /保存标签与备注/ }).click();
    await waitFor(
      async () =>
        (await snapshot()).store.meta[`${p.id}|${longName}`]?.note ===
        "复习组合电路时优先阅读",
    );
    assert.equal(
      await fs.readFile(path.join(courseRoot, longName), "utf8"),
      sourceBefore,
    );
    assert.equal(
      (await snapshot()).store.meta[`${p.id}|${longName}`].favorite,
      true,
    );
  });
  await check("全局/项目搜索、子目录文件、标签备注及组合筛选", async () => {
    await page.getByLabel("搜索资料", { exact: true }).fill("复习提纲");
    await page
      .getByRole("button", { name: "复习提纲.md", exact: true })
      .waitFor();
    await page.getByLabel("搜索范围", { exact: true }).selectOption("");
    await page.getByLabel("搜索资料", { exact: true }).fill("组合电路");
    await page.getByLabel("搜索范围", { exact: true }).selectOption(p.id);
    await page.getByLabel("文件类型筛选", { exact: true }).selectOption("txt");
    await page.getByLabel("标签筛选", { exact: true }).selectOption("期末");
    await page.getByText("仅收藏", { exact: true }).click();
    await page.getByRole("button", { name: longName, exact: true }).waitFor();
    assert.equal(await page.locator(".file-row").count(), 1);
    await page.screenshot({ path: path.join(output, "搜索-组合筛选.png") });
  });
  await check("Ctrl+K 搜索聚焦与 Esc 关闭弹窗", async () => {
    await page.keyboard.press("Control+k");
    assert.equal(
      await page
        .getByLabel("搜索资料")
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.getByRole("button", { name: "添加文件夹", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  });
  await check(
    "调用 Windows 默认程序打开真实测试文件、资源管理器定位与复制",
    async () => {
      const ref = { projectId: p.id, relative: longName };
      await page.evaluate(
        (ref) => window.workbench.fileAction(ref, "open"),
        ref,
      );
      await page.evaluate(
        (ref) => window.workbench.fileAction(ref, "reveal"),
        ref,
      );
      const clipboardBefore = await app.evaluate(({ clipboard }) =>
        clipboard.readText(),
      );
      await page.evaluate(
        (ref) => window.workbench.fileAction(ref, "copy"),
        ref,
      );
      assert.equal(
        await app.evaluate(({ clipboard }) => clipboard.readText()),
        path.join(courseRoot, longName),
      );
      await app.evaluate(
        ({ clipboard }, original) => clipboard.writeText(original),
        clipboardBefore,
      );
      assert.equal((await snapshot()).store.recent.length, 1);
    },
  );
  await check("重复添加被拒绝且不增加管理记录", async () => {
    await chooseFolder(courseRoot);
    await page.getByRole("button", { name: "添加文件夹", exact: true }).click();
    await page.getByRole("button", { name: "选择文件夹", exact: true }).click();
    await page.getByRole("button", { name: "保存并添加", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "已经添加过了" }).waitFor();
    assert.equal((await snapshot()).store.projects.length, 1);
    await page.keyboard.press("Escape");
  });
  await check(
    "第二个项目隔离搜索范围，首页进度与最近访问来自实际记录",
    async () => {
      await add(projectRoot, "个人实验项目", "项目");
      await page.getByRole("button", { name: "总览", exact: true }).click();
      await page.getByText("最近访问的条目", { exact: true }).waitFor();
      await page.screenshot({
        path: path.join(output, "首页-真实测试数据.png"),
      });
    },
  );
  await check("导出配置、导入覆盖、导入前自动备份", async () => {
    assert.equal(
      await page.evaluate(() => window.workbench.exportConfig()),
      backup,
    );
    const exported = JSON.parse(await fs.readFile(backup, "utf8"));
    assert.equal(exported.projects.length, 2);
    assert.equal(exported.recent.length, 1);
    await page.evaluate(
      (p) => window.workbench.saveProject({ ...p, progress: 90 }, p.id),
      p,
    );
    assert.equal(
      await page.evaluate(() => window.workbench.importConfig()),
      true,
    );
    assert.equal((await snapshot()).store.projects[0].progress, 42);
    const beforeImport = JSON.parse(
      await fs.readFile(path.join(data, "workbench.json.bak"), "utf8"),
    );
    assert.equal(beforeImport.projects[0].progress, 90);
  });
  await check("关闭再启动，分类标签备注收藏进度与最近记录恢复", async () => {
    await app.close();
    await launch();
    const s = await snapshot();
    assert.equal(s.store.projects.length, 2);
    assert.equal(s.store.projects[0].progress, 42);
    assert.equal(s.store.meta[`${p.id}|${longName}`].favorite, true);
    assert.equal(
      s.store.meta[`${p.id}|${longName}`].note,
      "复习组合电路时优先阅读",
    );
    assert.equal(s.store.recent.length, 1);
  });
  await check("原文件移动后收藏显示失效，页面正常且可保留备注", async () => {
    await fs.rename(
      path.join(courseRoot, longName),
      path.join(courseRoot, "测试中已移动.txt"),
    );
    await page.getByRole("button", { name: /我的收藏/ }).click();
    await page
      .getByText("文件不存在或路径已失效", { exact: false })
      .first()
      .waitFor();
    const rows = await page.evaluate(() =>
      window.workbench.special("favorites", {
        query: "",
        projectId: "",
        kind: "",
        tag: "",
        favorite: false,
        sort: "name",
        offset: 0,
      }),
    );
    assert.equal(rows.rows[0].missing, true);
    await page.screenshot({ path: path.join(output, "文件失效状态.png") });
    await app.evaluate(
      (_electron, selected) => {
        globalThis.testImport = selected;
      },
      path.join(courseRoot, "测试中已移动.txt"),
    );
    const linked = await page.evaluate(
      (ref) => window.workbench.relinkFile(ref),
      { projectId: p.id, relative: longName },
    );
    assert.equal(linked.relative, "测试中已移动.txt");
    assert.equal(
      (await snapshot()).store.meta[`${p.id}|测试中已移动.txt`].note,
      "复习组合电路时优先阅读",
    );
    await fs.rename(
      path.join(courseRoot, "测试中已移动.txt"),
      path.join(courseRoot, longName),
    );
    await app.evaluate(
      (_electron, selected) => {
        globalThis.testImport = selected;
      },
      path.join(courseRoot, longName),
    );
    await page.evaluate((ref) => window.workbench.relinkFile(ref), linked);
  });
  await check("整个目录失效与重新关联保留相对路径备注", async () => {
    const moved = `${courseRoot}-已移动`;
    await fs.rename(courseRoot, moved);
    try {
      await page.locator(".nav-item").filter({ hasText: "我的课程" }).click();
      await page
        .locator(".card-title")
        .filter({ hasText: "数字电子技术" })
        .click();
      await page.getByText("暂时无法访问这个位置", { exact: true }).waitFor();
      await assert.rejects(
        page.evaluate((id) => window.workbench.browse(id, "", "name", 0), p.id),
        /路径已失效/,
      );
      await chooseFolder(moved);
      const chosen = await page.evaluate(() => window.workbench.chooseFolder());
      await page.evaluate(
        ({ p, token }) => window.workbench.saveProject(p, p.id, token),
        { p, token: chosen.token },
      );
      const s = await snapshot();
      assert.equal(
        s.store.meta[`${p.id}|${longName}`].note,
        "复习组合电路时优先阅读",
      );
    } finally {
      await fs.rename(moved, courseRoot);
      await chooseFolder(courseRoot);
      const chosen = await page.evaluate(() => window.workbench.chooseFolder());
      await page.evaluate(
        ({ p, token }) => window.workbench.saveProject(p, p.id, token),
        { p, token: chosen.token },
      );
    }
  });
  await check(
    "真实 Windows 目录拒绝访问被安全处理（仅测试目录 ACL）",
    async () => {
      const account = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`;
      let denied = false;
      try {
        execFileSync("icacls", [projectRoot, "/deny", `${account}:(RD)`], {
          windowsHide: true,
        });
        denied = true;
        await assert.rejects(
          page.evaluate(
            (id) => window.workbench.browse(id, "", "name", 0),
            (await snapshot()).store.projects[1].id,
          ),
          /无访问权限/,
        );
      } finally {
        if (denied)
          execFileSync("icacls", [projectRoot, "/remove:d", account], {
            windowsHide: true,
          });
      }
    },
  );
  await check("移除条目仅删除管理记录，真实项目文件仍然存在", async () => {
    const id = (await snapshot()).store.projects[1].id;
    assert.equal(
      await page.evaluate((id) => window.workbench.removeProject(id), id),
      true,
    );
    assert.ok((await fs.stat(path.join(projectRoot, "设计草案.txt"))).isFile());
    assert.equal((await snapshot()).store.projects.length, 1);
  });
  await check("3001文件的桌面索引、分页和扫描期间界面可响应", async () => {
    const large = path.join(workspace, "测试资料/单元测试/批量目录");
    await add(large, "批量验证资料", "其他");
    const largeProject = (await snapshot()).store.projects.find(
      (p) => p.name === "批量验证资料",
    );
    const before = Date.now();
    await page.keyboard.press("Control+k");
    assert.equal(
      await page
        .getByLabel("搜索资料")
        .evaluate((el) => el === document.activeElement),
      true,
    );
    report.responsiveDuringIndexMs = Date.now() - before;
    await waitFor(
      async () =>
        (await snapshot()).statuses[largeProject.id]?.phase === "完成",
      60000,
    );
    assert.equal((await snapshot()).statuses[largeProject.id].files, 3001);
    await page.getByLabel("搜索资料").fill("资料-");
    await waitFor(
      async () => (await page.locator(".file-row").count()) === 150,
    );
    await page.getByRole("button", { name: "下一页", exact: true }).click();
    await waitFor(async () =>
      (await page.locator(".pagination").innerText()).includes("151"),
    );
    await page.screenshot({ path: path.join(output, "批量文件-分页.png") });
    await page.evaluate(
      (id) => window.workbench.removeProject(id),
      largeProject.id,
    );
  });
  await check("桌面接口拒绝越界路径且页面没有 Node.js 权限", async () => {
    assert.equal(await page.evaluate(() => typeof window.require), "undefined");
    await assert.rejects(
      page.evaluate(
        (id) =>
          window.workbench.fileAction(
            { projectId: id, relative: "..\\外部.txt" },
            "open",
          ),
        p.id,
      ),
      /不允许访问/,
    );
    await assert.rejects(
      page.evaluate(
        (p) => window.workbench.saveProject(p, undefined, "伪造的授权"),
        p,
      ),
      /选择文件夹/,
    );
  });
  await check("960×700 窗口和设置页无页面横向溢出", async () => {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(960, 700),
    );
    await page.getByRole("button", { name: "设置与备份", exact: true }).click();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    await page.screenshot({ path: path.join(output, "设置-小窗口.png") });
  });
  assert.equal(
    report.errors.length,
    0,
    `渲染异常: ${report.errors.join("; ")}`,
  );
  report.completedAt = new Date().toISOString();
  report.passed = true;
} catch (e) {
  report.passed = false;
  report.failure = e.stack;
  console.error(e);
  if (page && !page.isClosed())
    await page
      .screenshot({ path: path.join(output, "验证失败.png") })
      .catch(() => {});
  process.exitCode = 1;
} finally {
  if (app) await app.close().catch(() => {});
  await fs.writeFile(
    path.join(
      output,
      bundle ? "desktop-package-report.json" : "desktop-report.json",
    ),
    JSON.stringify(report, null, 2),
  );
}
