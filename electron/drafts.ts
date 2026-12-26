import fs from "node:fs/promises";
import path from "node:path";
import type { FileDraft, FileMeta, FileRef } from "../src/types";
import { relativePath } from "./core";

function key(ref: FileRef) {
  if (
    !ref ||
    typeof ref.projectId !== "string" ||
    !/^[a-zA-Z0-9-]{1,80}$/.test(ref.projectId)
  )
    throw new Error("草稿条目无效。");
  const relative = relativePath(ref.relative);
  if (!relative) throw new Error("请选择具体文件。");
  return `${ref.projectId}|${relative}`;
}
export function validateDraft(v: unknown): FileDraft {
  const d = v as FileDraft;
  if (
    !d ||
    typeof d.tagText !== "string" ||
    d.tagText.length > 1000 ||
    typeof d.note !== "string" ||
    d.note.length > 10000
  )
    throw new Error("草稿格式无效，标签最多1000字，备注最多10000字。");
  return { tagText: d.tagText, note: d.note, updatedAt: Date.now() };
}
type Waiter = { resolve: () => void; reject: (e: unknown) => void };
export class DraftRepository {
  private records: Record<string, FileDraft> = Object.create(null);
  private timer: NodeJS.Timeout | undefined;
  private operation: Promise<void> | null = null;
  private waiters: Waiter[] = [];
  private dirty = false;
  private blocked = false;
  recovery = "";
  constructor(public file: string) {}
  get count() {
    return Object.keys(this.records).length;
  }
  private parse(raw: string) {
    const data = JSON.parse(raw);
    if (
      !data ||
      data.version !== 1 ||
      !data.drafts ||
      typeof data.drafts !== "object" ||
      Array.isArray(data.drafts)
    )
      throw new Error("草稿文件无效");
    const records: Record<string, FileDraft> = Object.create(null);
    for (const [name, draft] of Object.entries(data.drafts)) {
      const at = name.indexOf("|");
      if (at < 1) throw new Error("草稿引用无效");
      const normalized = key({
        projectId: name.slice(0, at),
        relative: name.slice(at + 1),
      });
      records[normalized] = validateDraft(draft);
    }
    return records;
  }
  async load() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      this.records = this.parse(await fs.readFile(this.file, "utf8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      const preserved = `${this.file}.unreadable-${Date.now()}.bak`;
      await fs.copyFile(this.file, preserved).catch(() => {});
      try {
        this.records = this.parse(
          await fs.readFile(`${this.file}.bak`, "utf8"),
        );
        this.recovery = `草稿文件异常，已从上次备份恢复。原文件保留于 ${preserved}`;
      } catch {
        this.blocked = true;
        this.recovery = `本地草稿暂时无法读取。原文件已保留，请先手动保存正式备注，再检查 ${this.file}。`;
      }
    }
  }
  get(ref: FileRef) {
    const value = this.records[key(ref)];
    return value ? { ...value } : null;
  }
  set(ref: FileRef, value: FileDraft | null) {
    const name = key(ref);
    if (value === null) delete this.records[name];
    else this.records[name] = validateDraft(value);
    return this.changed();
  }
  private changed() {
    this.dirty = true;
    const promise = new Promise<void>((resolve, reject) =>
      this.waiters.push({ resolve, reject }),
    );
    if (!this.timer)
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.flush().catch(() => {});
      }, 180);
    return promise;
  }
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.operation) {
      await this.operation;
      await this.flush();
      return;
    }
    if (!this.dirty) return;
    const snapshot = JSON.stringify(
        { version: 1, drafts: this.records },
        null,
        2,
      ),
      waiting = this.waiters.splice(0);
    this.dirty = false;
    this.operation = (async () => {
      if (this.blocked)
        throw new Error(
          "原草稿文件无法读取，为避免覆盖，尚未写入新草稿。请手动保存正式备注。",
        );
      const temp = `${this.file}.tmp`;
      await fs.writeFile(temp, snapshot, "utf8");
      try {
        await fs.copyFile(this.file, `${this.file}.bak`);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      await fs.rename(temp, this.file);
    })();
    try {
      await this.operation;
      waiting.forEach((w) => w.resolve());
    } catch (e) {
      this.dirty = true;
      [...waiting, ...this.waiters.splice(0)].forEach((w) => w.reject(e));
      throw e;
    } finally {
      this.operation = null;
    }
    if (this.dirty) await this.flush();
  }
  async clearIfMatches(ref: FileRef, meta: FileMeta) {
    const draft = this.get(ref);
    if (!draft) return;
    const parsed = [
      ...new Set(
        draft.tagText
          .split(/[,，、\n]/)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ];
    if (
      draft.note === meta.note &&
      JSON.stringify(parsed) === JSON.stringify(meta.tags)
    )
      await this.set(ref, null);
  }
  async removeProject(id: string) {
    for (const name of Object.keys(this.records))
      if (name.startsWith(`${id}|`)) delete this.records[name];
    await this.changed();
  }
  async move(oldRef: FileRef, newRef: FileRef) {
    const oldKey = key(oldRef),
      newKey = key(newRef);
    if (oldKey === newKey) return;
    if (this.records[newKey])
      throw new Error("新文件已有未保存草稿，不能覆盖。");
    if (this.records[oldKey]) {
      this.records[newKey] = this.records[oldKey];
      delete this.records[oldKey];
      await this.changed();
    }
  }
  async backupBeforeImport() {
    await this.flush();
    if (this.count)
      await fs.writeFile(
        `${this.file}.before-import-${Date.now()}.bak`,
        JSON.stringify({ version: 1, drafts: this.records }, null, 2),
        "utf8",
      );
  }
  async clear() {
    if (!this.count) return;
    this.records = Object.create(null);
    await this.changed();
  }
}
