import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {
  planProjectBatch,
  applyProjectBatch,
  restoreProjectBatch,
} from "../electron/batch-undo";
import { newProject, Repository } from "../electron/core";
const root = path.resolve("测试资料", `批量撤销单元-${Date.now()}`);
const make = (name: string) =>
  newProject(
    {
      name,
      type: "其他",
      tags: ["原标签"],
      description: "原说明",
      status: "进行中",
      progress: 31,
      next: "原下一步",
      pinned: false,
    },
    path.join(root, name),
  );
test("只记录实际变化，撤销保留后来修改的进度说明和未涉及字段", () => {
  const projects = [make("甲"), make("乙")];
  projects[1].type = "课程";
  const changes = planProjectBatch(
    projects,
    projects.map((p) => p.id),
    { type: "课程" },
  );
  assert.equal(changes.length, 1);
  assert.equal(projects[0].type, "其他");
  applyProjectBatch(projects, changes);
  projects[0].description = "新说明";
  projects[0].progress = 88;
  projects[0].tags.push("后来增加的标签");
  restoreProjectBatch(projects, changes);
  assert.equal(projects[0].type, "其他");
  assert.equal(projects[0].progress, 88);
  assert.equal(projects[0].description, "新说明");
  assert.deepEqual(projects[0].tags, ["原标签", "后来增加的标签"]);
});
test("相关字段冲突时整体拒绝，不部分恢复；标签限制检查不修改输入", () => {
  const projects = [make("丙"), make("丁")];
  const changes = planProjectBatch(
    projects,
    projects.map((p) => p.id),
    { type: "课程", addTags: ["新增"] },
  );
  applyProjectBatch(projects, changes);
  projects[1].type = "项目";
  const before = structuredClone(projects);
  assert.throws(() => restoreProjectBatch(projects, changes), /后来又被修改/);
  assert.deepEqual(projects, before);
  projects[0].tags = Array.from({ length: 50 }, (_, i) => `标签${i}`);
  const baseline = structuredClone(projects);
  assert.throws(
    () =>
      planProjectBatch(
        projects,
        projects.map((p) => p.id),
        { addTags: ["超限"] },
      ),
    /50/,
  );
  assert.deepEqual(projects, baseline);
});
test("提交回调只在成功写入后执行，并保持事务顺序", async () => {
  const repo = new Repository(path.join(root, "顺序/workbench.json"));
  await repo.load();
  const markers: string[] = [];
  const first = repo.transact(
    (s) => {
      s.projects.push(make("顺序甲"));
    },
    () => {
      assert.equal(repo.store.projects.length, 1);
      markers.push("第一笔");
    },
  );
  const second = repo.transact(
    (s) => {
      s.projects[0].description = "第二笔";
    },
    () => {
      assert.equal(repo.store.projects[0].description, "第二笔");
      markers.push("第二笔");
    },
  );
  await Promise.all([first, second]);
  assert.deepEqual(markers, ["第一笔", "第二笔"]);
  const failed = new Repository(path.join(root, "失败/workbench.json"));
  await failed.load();
  await fs.mkdir(failed.file);
  let committed = false;
  await assert.rejects(
    failed.transact(
      (s) => {
        s.projects.push(make("未提交"));
      },
      () => {
        committed = true;
      },
    ),
  );
  assert.equal(committed, false);
  assert.equal(failed.store.projects.length, 0);
  await fs.rmdir(failed.file);
});
