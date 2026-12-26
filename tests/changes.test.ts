import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { DirectoryMonitor, directoryStamp } from "../electron/changes";
import { newProject, emptyStore } from "../electron/core";
import type { Project } from "../src/types";
const root = path.resolve("测试资料", `目录变动单元-${Date.now()}`);
const make = (folder: string) =>
  newProject(
    {
      name: path.basename(folder),
      type: "其他",
      tags: [],
      description: "",
      status: "未开始",
      progress: 0,
      next: "",
      pinned: false,
    },
    folder,
  );
test("分批检查遵守预算并轮转；只接受匹配的条目根路径", async () => {
  await fs.mkdir(root, { recursive: true });
  const monitor = new DirectoryMonitor(),
    projects: Project[] = [];
  for (let i = 0; i < 11; i++) {
    const folder = path.join(root, `目录-${i}`);
    await fs.mkdir(folder);
    const p = make(folder);
    projects.push(p);
    monitor.replace(
      p.id,
      p.root,
      new Map([
        [
          "",
          directoryStamp(
            await fs.lstat(folder),
            await fs.readdir(folder, { withFileTypes: true }),
          ),
        ],
      ]),
    );
  }
  const unchangedTime = await fs.lstat(projects[10].root);
  await fs.writeFile(path.join(projects[10].root, "新资料.txt"), "测试");
  await fs.utimes(projects[10].root, unchangedTime.atime, unchangedTime.mtime);
  let found = false;
  const inFlight = monitor.probe(projects, 3);
  assert.equal((await monitor.probe(projects, 3)).busy, true);
  await inFlight;
  for (let i = 0; i < 5; i++) {
    const result = await monitor.probe(projects, 3);
    assert.ok(result.checked <= 3);
    if (result.changed.some((c) => c.id === projects[10].id)) found = true;
  }
  assert.ok(found);
  const changedRoot = { ...projects[0], root: path.join(root, "未授权替换") };
  assert.equal((await monitor.probe([changedRoot])).checked, 0);
});
test("子目录替换为联接点时拒绝跟随，失效根恢复后可检测", async () => {
  const selected = path.join(root, "链接资料"),
    external = path.join(root, "不应扫描");
  await fs.mkdir(path.join(selected, "子目录"), { recursive: true });
  await fs.mkdir(external, { recursive: true });
  await fs.writeFile(path.join(external, "外部私密.txt"), "不跟随");
  const p = make(selected),
    monitor = new DirectoryMonitor();
  monitor.replace(
    p.id,
    p.root,
    new Map([
      [
        "子目录",
        directoryStamp(
          await fs.lstat(path.join(selected, "子目录")),
          await fs.readdir(path.join(selected, "子目录"), {
            withFileTypes: true,
          }),
        ),
      ],
    ]),
  );
  await fs.rename(
    path.join(selected, "子目录"),
    path.join(selected, "原子目录"),
  );
  await fs.symlink(external, path.join(selected, "子目录"), "junction");
  assert.equal((await monitor.probe([p])).changed.length, 1);
  const absent = make(path.join(root, "暂时失效"));
  monitor.replace(absent.id, absent.root, new Map([["", null]]));
  assert.equal((await monitor.probe([absent])).changed.length, 0);
  await fs.mkdir(absent.root);
  assert.equal((await monitor.probe([absent])).changed.length, 1);
});
test(
  "后台索引检测深层新建、改名、删除和失效恢复，不访问外链",
  { timeout: 30000 },
  async () => {
    const folder = path.join(root, "递归资料");
    await fs.mkdir(path.join(folder, "深层/第二层"), { recursive: true });
    await fs.writeFile(path.join(folder, "深层/第二层/原课件.txt"), "测试");
    const p = make(folder),
      store = emptyStore();
    store.projects.push(p);
    const worker = new Worker(path.resolve("dist-electron/indexer.cjs"));
    let requestId = 0;
    const request = (type: string, payload: object) =>
      new Promise<any>((resolve, reject) => {
        const id = ++requestId;
        const handler = (m: any) => {
          if (m.requestId === id) {
            worker.off("message", handler);
            m.error ? reject(new Error(m.error)) : resolve(m.result);
          }
        };
        worker.on("message", handler);
        worker.postMessage({ type, requestId: id, ...payload });
      });
    const scan = () =>
      new Promise<any>((resolve, reject) => {
        const handler = (m: any) => {
          if (m.event === "progress" && m.status.phase !== "扫描中") {
            worker.off("message", handler);
            resolve(m.status);
          }
        };
        worker.once("error", reject);
        worker.on("message", handler);
        worker.postMessage({ type: "scan", project: p });
      });
    const probe = () => request("probe", { projects: [p], budget: 64 });
    const search = (query: string) =>
      request("search", {
        store,
        request: {
          query,
          projectId: p.id,
          kind: "",
          tag: "",
          favorite: false,
          sort: "name",
          offset: 0,
        },
      });
    try {
      await scan();
      assert.equal((await probe()).changed.length, 0);
      await fs.writeFile(path.join(folder, "深层/第二层/新课件.txt"), "新建");
      assert.equal((await probe()).changed.length, 1);
      await scan();
      assert.equal((await search("新课件")).total, 1);
      await fs.rename(
        path.join(folder, "深层/第二层/新课件.txt"),
        path.join(folder, "深层/第二层/改名课件.txt"),
      );
      assert.equal((await probe()).changed.length, 1);
      await scan();
      assert.equal((await search("新课件")).total, 0);
      assert.equal((await search("改名课件")).total, 1);
      await fs.unlink(path.join(folder, "深层/第二层/改名课件.txt"));
      assert.equal((await probe()).changed.length, 1);
      await scan();
      assert.equal((await search("改名课件")).total, 0);
      await fs.rename(folder, `${folder}-暂存`);
      assert.equal((await probe()).changed.length, 1);
      assert.equal((await scan()).phase, "异常");
      assert.equal((await probe()).changed.length, 0);
      await fs.rename(`${folder}-暂存`, folder);
      assert.equal((await probe()).changed.length, 1);
      assert.equal((await scan()).phase, "完成");
    } finally {
      await worker.terminate();
    }
  },
);
