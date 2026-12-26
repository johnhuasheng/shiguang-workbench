import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import {
  Repository,
  emptyStore,
  safePath,
  relativePath,
  validateStore,
  newProject,
  filterRows,
  sortRows,
  row,
  friendly,
  mergeProjectTags,
} from "../electron/core";
import type { ProjectInput, SearchRequest } from "../src/types";
import {
  matchesProject,
  matchesText,
  matchesKind,
  hasProgress,
} from "../src/library";
const root = path.resolve("测试资料/单元测试");
const input: ProjectInput = {
  name: "中文课程",
  type: "课程",
  tags: ["大三"],
  description: "测试条目",
  status: "进行中",
  progress: 35,
  next: "完成实验",
  pinned: true,
};
const req: SearchRequest = {
  query: "",
  projectId: "",
  kind: "",
  tag: "",
  favorite: false,
  sort: "name",
  offset: 0,
};
await fs.mkdir(root, { recursive: true });
test("批量目录标签合并去重、只移除指定标签并限制50个", () => {
  assert.deepEqual(
    mergeProjectTags(["保留", "常用"], ["期末", "常用"], ["常用"]),
    ["保留", "期末"],
  );
  assert.deepEqual(mergeProjectTags(["保留"], ["期末", "期末"]), [
    "保留",
    "期末",
  ]);
  assert.throws(
    () =>
      mergeProjectTags(
        Array.from({ length: 50 }, (_, i) => `标签${i}`),
        ["新增"],
      ),
    /最多 50/,
  );
  assert.equal(
    mergeProjectTags(
      Array.from({ length: 50 }, (_, i) => `标签${i}`),
      ["新增"],
      ["标签0"],
    ).length,
    50,
  );
  assert.throws(
    () => mergeProjectTags([], ["a", 2] as unknown as string[]),
    /标签格式/,
  );
});
test("实用查找：空格组合关键词、路径匹配、常用文件类型和可选进度", () => {
  const p = newProject(input, "C:\\课程资料\\电子技术");
  assert.equal(matchesProject(p, "课程 电子"), true);
  assert.equal(matchesText("期末 实验报告", "报告 期末"), true);
  assert.equal(matchesText("期末 实验报告", "报告 数学"), false);
  assert.equal(matchesKind({ kind: "xlsx" }, "@表格"), true);
  assert.equal(matchesKind({ kind: "png" }, "@文档"), false);
  assert.equal(hasProgress({ progress: 0, next: "", status: "未开始" }), false);
  assert.equal(
    hasProgress({ progress: 0, next: "完成实验", status: "未开始" }),
    true,
  );
});
test("路径边界：拒绝穿越、绝对路径和盘符；中文目录可读取", async () => {
  await fs.mkdir(path.join(root, "中文子目录"), { recursive: true });
  assert.equal(
    await safePath(root, "中文子目录"),
    path.join(root, "中文子目录"),
  );
  for (const bad of [
    "..\\资料",
    "C:\\Windows",
    "子目录/../逃逸",
    "file:other",
    "\0",
  ])
    assert.throws(() => relativePath(bad));
  await assert.rejects(safePath(root, "不存在"));
});
test("持久保存、并发事务与重启恢复；原配置自动备份", async () => {
  const file = path.join(root, "配置", "workbench.json");
  await fs.mkdir(path.dirname(file), { recursive: true });
  // Start each run from an explicit blank management store. No fixture source files are removed.
  await fs.writeFile(file, JSON.stringify(emptyStore()));
  const repo = new Repository(file);
  await repo.load();
  const p = newProject(input, root);
  await repo.transact((draft) => {
    draft.projects.push(p);
  });
  await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      repo.transact((draft) => {
        draft.meta[`${p.id}|文件${i}.txt`] = {
          favorite: true,
          note: `备注${i}`,
          tags: ["复习"],
        };
      }),
    ),
  );
  const restarted = new Repository(file);
  await restarted.load();
  assert.equal(restarted.store.projects[0].next, "完成实验");
  assert.equal(Object.keys(restarted.store.meta).length, 12);
  assert.equal(restarted.store.projects[0].progress, 35);
  assert.ok((await fs.stat(`${file}.bak`)).size > 0);
  const before = JSON.stringify(restarted.store);
  await assert.rejects(
    restarted.transact(() => {
      throw new Error("事务失败");
    }),
  );
  assert.equal(JSON.stringify(restarted.store), before);
});
test("配置验证：重复条目、未知引用、路径越界及错误版本", () => {
  const p = newProject(input, root),
    s = emptyStore();
  s.projects.push(p);
  assert.equal(validateStore(s).projects[0].name, "中文课程");
  assert.throws(() => validateStore({ ...s, version: 2 }));
  assert.throws(() =>
    validateStore({ ...s, projects: [p, { ...p, id: "second" }] }),
  );
  assert.throws(() =>
    validateStore({
      ...s,
      meta: {
        [`${p.id}|..\\外部.txt`]: { tags: [], note: "", favorite: true },
      },
    }),
  );
  assert.throws(() =>
    validateStore({
      ...s,
      recent: [{ projectId: "unknown", relative: "a.txt" }],
    }),
  );
});
test("文件名、继承条目标签、文件标签、备注与收藏组合搜索", () => {
  const p = newProject(input, root),
    s = emptyStore();
  s.projects.push(p);
  const files = ["实验报告10.txt", "实验报告2.pdf", "课堂笔记.md"].map(
    (name, i) =>
      row(p.id, root, name, {
        isDirectory: () => false,
        size: i * 20,
        mtimeMs: 100 + i,
      }),
  );
  s.meta[`${p.id}|实验报告2.pdf`] = {
    tags: ["重点"],
    note: "期末复习必看",
    favorite: true,
  };
  assert.equal(
    filterRows(
      files,
      {
        ...req,
        query: "期末",
        tag: "重点",
        favorite: true,
        kind: "pdf",
        projectId: p.id,
      },
      s,
    ).length,
    1,
  );
  assert.equal(filterRows(files, { ...req, tag: "大三" }, s).length, 3);
  assert.equal(sortRows(files, "size")[0].name, "课堂笔记.md");
  assert.equal(sortRows(files, "name")[0].name, "课堂笔记.md");
  assert.equal(filterRows(files, { ...req, projectId: "other" }, s).length, 0);
});
test("联接点不被跟随，指向已选根之外也不读取", async () => {
  const external = path.join(root, "外部目录"),
    selected = path.join(root, "已选目录");
  await fs.mkdir(external, { recursive: true });
  await fs.mkdir(selected, { recursive: true });
  const link = path.join(selected, "外链");
  try {
    await fs.symlink(external, link, "junction");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  await assert.rejects(safePath(selected, "外链"), /未跟随/);
});
test("权限错误具有明确中文提示", () => {
  assert.match(friendly({ code: "EACCES" }), /无访问权限/);
  assert.match(friendly({ code: "ENOENT" }), /文件不存在/);
});
test(
  "持久索引缓存：重新创建线程后直接搜索，越界缓存安全忽略",
  { timeout: 30000 },
  async () => {
    const folder = path.join(root, `缓存资料-${Date.now()}`),
      cacheDir = path.join(folder, "索引缓存");
    const source = path.join(folder, "资料");
    await fs.mkdir(source, { recursive: true });
    await fs.writeFile(path.join(source, "缓存课件.txt"), "验证缓存");
    const p = newProject(input, source),
      store = emptyStore();
    store.projects.push(p);
    const create = () =>
      new Worker(path.resolve("dist-electron/indexer.cjs"), {
        workerData: { cacheDir },
      });
    let worker = create();
    const request = (type: string, payload: object) =>
      new Promise<any>((resolve, reject) => {
        const listener = (m: any) => {
          if (m.requestId === 51) {
            worker.off("message", listener);
            m.error ? reject(new Error(m.error)) : resolve(m.result);
          }
        };
        worker.on("message", listener);
        worker.postMessage({ type, requestId: 51, ...payload });
      });
    try {
      await new Promise<void>((resolve, reject) => {
        worker.on("error", reject);
        worker.on("message", (m) => {
          if (m.event === "progress" && m.status.phase === "完成") resolve();
        });
        worker.postMessage({ type: "scan", project: p });
      });
      assert.ok((await fs.stat(path.join(cacheDir, `${p.id}.json`))).size > 0);
      await worker.terminate();
      worker = create();
      const counts = await request("restore", { projects: [p] });
      assert.equal(counts[p.id], 1);
      const found = await request("search", {
        request: { ...req, query: "缓存 课件" },
        store,
      });
      assert.equal(found.total, 1);
      await worker.terminate();
      await fs.writeFile(
        path.join(cacheDir, `${p.id}.json`),
        JSON.stringify({
          root: source,
          rows: [
            {
              relative: "..\\不允许.txt",
              kind: "txt",
              directory: false,
              size: 1,
              modified: 1,
            },
          ],
        }),
      );
      worker = create();
      const rejected = await request("restore", { projects: [p] });
      assert.equal(rejected[p.id], undefined);
      const empty = await request("search", { request: req, store });
      assert.equal(empty.total, 0);
    } finally {
      await worker.terminate();
    }
  },
);
test("损坏的配置不会静默清空；上次备份可恢复", async () => {
  const file = path.join(root, "损坏恢复.json");
  const s = emptyStore();
  s.projects.push(newProject(input, root));
  await fs.writeFile(file, "{broken");
  await fs.writeFile(`${file}.bak`, JSON.stringify(s));
  const repo = new Repository(file);
  await repo.load();
  assert.equal(repo.store.projects.length, 1);
  assert.match(repo.recovery, /备份恢复/);
});
test(
  "后台真实索引：3000文件、子目录、跳过外链、分页与响应",
  { timeout: 120000 },
  async () => {
    const selected = path.join(root, "批量目录"),
      outside = path.join(root, "不得扫描");
    await fs.mkdir(path.join(selected, "中文子目录"), { recursive: true });
    await fs.mkdir(outside, { recursive: true });
    for (let i = 0; i < 3000; i += 100)
      await Promise.all(
        Array.from({ length: 100 }, (_, j) =>
          fs.writeFile(path.join(selected, `资料-${i + j}.txt`), "测试"),
        ),
      );
    await fs.writeFile(
      path.join(selected, "中文子目录/复习重点.md"),
      "只读资料",
    );
    await fs.writeFile(path.join(outside, "绝不能索引.txt"), "外部测试文件");
    try {
      await fs.symlink(outside, path.join(selected, "不跟随联接"), "junction");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    const worker = new Worker(path.resolve("dist-electron/indexer.cjs"));
    const p = newProject(input, selected),
      store = emptyStore();
    store.projects.push(p);
    const started = Date.now();
    const progress: unknown[] = [];
    try {
      await new Promise<void>((resolve, reject) => {
        worker.on("error", reject);
        worker.on("message", (m) => {
          if (m.event === "progress") {
            progress.push(m.status);
            if (m.status.phase === "异常") reject(new Error(m.status.message));
            if (m.status.phase === "完成") {
              assert.equal(m.status.files, 3001);
              assert.equal(m.status.skipped, 1);
              resolve();
            }
          }
        });
        worker.postMessage({ type: "scan", project: p });
      });
      const query = (request: SearchRequest, id: number) =>
        new Promise<any>((resolve) => {
          const listener = (m: any) => {
            if (m.requestId === id) {
              worker.off("message", listener);
              resolve(m.result);
            }
          };
          worker.on("message", listener);
          worker.postMessage({ type: "search", requestId: id, request, store });
        });
      const a = await query({ ...req, query: "复习重点" }, 1);
      assert.equal(a.total, 1);
      assert.equal(a.rows[0].relative, path.join("中文子目录", "复习重点.md"));
      const b = await query({ ...req, query: "绝不能" }, 2);
      assert.equal(b.total, 0);
      const c = await query({ ...req, kind: "txt", offset: 150 }, 3);
      assert.equal(c.total, 3000);
      assert.equal(c.rows.length, 150);
      await fs.mkdir(path.resolve("tests/output"), { recursive: true });
      await fs.writeFile(
        path.resolve("tests/output/index-metrics.json"),
        JSON.stringify(
          {
            files: 3001,
            durationMs: Date.now() - started,
            progressEvents: progress.length,
            lastStatus: progress.at(-1),
          },
          null,
          2,
        ),
      );
    } finally {
      await worker.terminate();
    }
  },
);
