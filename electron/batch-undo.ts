import type { Project, ProjectBatchUpdate } from "../src/types";
import { mergeProjectTags } from "./core";
type Fields = Partial<Pick<Project, "type" | "pinned" | "tags">>;
export interface BatchChange {
  id: string;
  before: Fields;
  after: Fields;
}
const fields = ["type", "pinned", "tags"] as const;
export function planProjectBatch(
  projects: Project[],
  ids: string[],
  patch: ProjectBatchUpdate,
) {
  const selected = new Set(ids);
  if ([...selected].some((id) => !projects.some((p) => p.id === id)))
    throw new Error("所选条目已发生变化，请刷新后重试。");
  const changes: BatchChange[] = [];
  for (const p of projects) {
    if (!selected.has(p.id)) continue;
    const proposed: Fields = {};
    if (patch.type !== undefined) proposed.type = patch.type;
    if (patch.pinned !== undefined) proposed.pinned = patch.pinned;
    if (patch.addTags !== undefined || patch.removeTags !== undefined)
      proposed.tags = mergeProjectTags(
        p.tags,
        patch.addTags || [],
        patch.removeTags || [],
      );
    const before: Fields = {},
      after: Fields = {};
    for (const field of fields)
      if (
        proposed[field] !== undefined &&
        JSON.stringify(proposed[field]) !== JSON.stringify(p[field])
      ) {
        Object.assign(before, { [field]: structuredClone(p[field]) });
        Object.assign(after, { [field]: structuredClone(proposed[field]) });
      }
    if (Object.keys(after).length) changes.push({ id: p.id, before, after });
  }
  return changes;
}
export function applyProjectBatch(projects: Project[], changes: BatchChange[]) {
  for (const change of changes) {
    const p = projects.find((p) => p.id === change.id);
    if (!p) throw new Error("条目已被移除，请刷新后重试。");
    Object.assign(p, structuredClone(change.after));
  }
}
export function restoreProjectBatch(
  projects: Project[],
  changes: BatchChange[],
) {
  // Validate every touched field before restoring any record. Newer edits must never be overwritten.
  for (const change of changes) {
    const p = projects.find((p) => p.id === change.id);
    if (!p) throw new Error("无法撤销：涉及的条目已被移除，当前数据未改变。");
    if (
      fields.some(
        (field) =>
          change.after[field] !== undefined &&
          JSON.stringify(p[field]) !== JSON.stringify(change.after[field]),
      )
    )
      throw new Error(
        `无法撤销：“${p.name}”的相关分类、置顶或标签后来又被修改。为保留新编辑，本次未改变任何数据。`,
      );
  }
  for (const change of changes)
    Object.assign(
      projects.find((p) => p.id === change.id)!,
      structuredClone(change.before),
    );
}
export function batchLabel(changes: BatchChange[]) {
  const touched = new Set(changes.flatMap((c) => Object.keys(c.after)));
  return touched.size !== 1
    ? "批量整理"
    : touched.has("type")
      ? "批量分类"
      : touched.has("pinned")
        ? "批量置顶"
        : "批量标签";
}
