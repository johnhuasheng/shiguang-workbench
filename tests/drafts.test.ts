import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { DraftRepository } from "../electron/drafts";
const root = path.resolve("测试资料", `草稿单元-${Date.now()}`);
const ref = { projectId: "draft-a", relative: "中文/笔记.txt" };
const value = (note: string) => ({ tagText: "重点，课程", note, updatedAt: 1 });
test("草稿连续写入合并，刷盘与重启恢复，不改正式数据", async () => {
  const repo = new DraftRepository(path.join(root, "durable/drafts.json"));
  await repo.load();
  const a = repo.set(ref, value("一"));
  const b = repo.set(ref, value("二"));
  await repo.flush();
  await Promise.all([a, b]);
  const restored = new DraftRepository(repo.file);
  await restored.load();
  assert.equal(restored.get(ref)?.note, "二");
  await assert.rejects(
    fs.access(path.join(path.dirname(repo.file), "workbench.json")),
  );
  await restored.clearIfMatches(ref, {
    tags: ["重点", "课程"],
    note: "旧内容",
    favorite: false,
  });
  assert.equal(restored.count, 1);
  await restored.clearIfMatches(ref, {
    tags: ["重点", "课程"],
    note: "二",
    favorite: false,
  });
  assert.equal(restored.count, 0);
});
test("并发刷盘会等待正在写入期间收到的最新草稿", async () => {
  const repo = new DraftRepository(path.join(root, "concurrent/drafts.json"));
  await repo.load();
  const first = repo.set(ref, value("第一份")),
    flushing = repo.flush();
  const second = repo.set(ref, value("最新一份")),
    otherFlush = repo.flush();
  await Promise.all([first, flushing, second, otherFlush]);
  assert.match(await fs.readFile(repo.file, "utf8"), /最新一份/);
});
test("草稿移动、导入前备份与清空保留可恢复文件", async () => {
  const repo = new DraftRepository(path.join(root, "backup/drafts.json"));
  await repo.load();
  await repo.set(ref, value("保留"));
  const next = { ...ref, relative: "新文件.txt" };
  await repo.move(ref, next);
  assert.equal(repo.get(ref), null);
  assert.equal(repo.get(next)?.note, "保留");
  await repo.backupBeforeImport();
  await repo.clear();
  assert.equal(repo.count, 0);
  const files = await fs.readdir(path.dirname(repo.file));
  const backup = files.find((f) => f.includes("before-import"));
  assert.ok(backup);
  assert.match(
    await fs.readFile(path.join(path.dirname(repo.file), backup), "utf8"),
    /保留/,
  );
  assert.throws(() => repo.get({ ...ref, relative: "../越界.txt" }));
  assert.throws(() => repo.set(ref, value("字".repeat(10001))));
});
test("草稿写入失败会拒绝并可重试；损坏文件不会被覆盖", async () => {
  const file = path.join(root, "failure/drafts.json"),
    repo = new DraftRepository(file);
  await repo.load();
  await fs.mkdir(file);
  const pending = repo.set(ref, value("待恢复"));
  const rejection = assert.rejects(pending);
  await assert.rejects(repo.flush());
  await rejection;
  await fs.rmdir(file);
  await repo.flush();
  assert.match(await fs.readFile(file, "utf8"), /待恢复/);
  const broken = path.join(root, "corrupt/drafts.json");
  await fs.mkdir(path.dirname(broken), { recursive: true });
  await fs.writeFile(broken, "broken");
  const damaged = new DraftRepository(broken);
  await damaged.load();
  assert.ok(damaged.recovery);
  await assert.rejects(damaged.set(ref, value("不能覆盖")));
  assert.equal(await fs.readFile(broken, "utf8"), "broken");
});
