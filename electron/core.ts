import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { matchesKind, matchesText } from "../src/library";
import type {
  Store,
  Project,
  ProjectInput,
  FileRow,
  FileMeta,
  SearchRequest,
} from "../src/types";
export const emptyStore = (): Store => ({
  version: 1,
  projects: [],
  meta: {},
  recent: [],
});
export function friendly(error: unknown): string {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === "ENOENT" || code === "ENOTDIR")
    return "文件不存在或路径已失效，请重新关联文件夹。";
  if (code === "EACCES" || code === "EPERM")
    return "无访问权限，请检查此目录的 Windows 访问权限。";
  return error instanceof Error ? error.message : "操作失败，请重试。";
}
const text = (v: unknown, max = 2000) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
export function tags(v: unknown): string[] {
  if (
    !Array.isArray(v) ||
    v.length > 50 ||
    v.some((x) => typeof x !== "string")
  )
    throw new Error("标签格式不正确（最多 50 个）。");
  return [...new Set(v.map((x) => text(x, 60)).filter(Boolean))];
}
export function projectInput(v: ProjectInput): ProjectInput {
  if (!v || !text(v.name, 100)) throw new Error("请填写名称。");
  if (
    !["课程", "项目", "其他"].includes(v.type) ||
    !["未开始", "进行中", "已完成", "已归档"].includes(v.status)
  )
    throw new Error("类型或状态无效。");
  return {
    name: text(v.name, 100),
    type: v.type,
    tags: tags(v.tags),
    description: text(v.description),
    status: v.status,
    next: text(v.next),
    progress: Math.round(Math.max(0, Math.min(100, Number(v.progress) || 0))),
    pinned: !!v.pinned,
  };
}
export function mergeProjectTags(
  current: string[],
  add: string[] = [],
  remove: string[] = [],
): string[] {
  const additions = tags(add),
    removed = new Set(tags(remove));
  return tags(
    [...new Set([...current, ...additions])].filter((t) => !removed.has(t)),
  );
}
export function metadata(v: FileMeta): FileMeta {
  if (!v || typeof v !== "object") throw new Error("文件备注格式无效。");
  return {
    tags: tags(v.tags),
    note: text(v.note, 10000),
    favorite: !!v.favorite,
  };
}
export function relativePath(v: unknown): string {
  if (
    typeof v !== "string" ||
    v.includes("\0") ||
    path.isAbsolute(v) ||
    /[:]/.test(v)
  )
    throw new Error("无效的相对路径。");
  if (v.split(/[\\/]/).some((x) => x === ".." || x === "."))
    throw new Error("不允许访问所选目录以外的位置。");
  return v.replace(/[\\/]+/g, path.sep);
}
export function normalizeRoot(root: string) {
  return path
    .resolve(root)
    .toLowerCase()
    .replace(/[\\/]+$/, "");
}
// Every component is checked, including the selected root's ancestors. Never follow a junction/symlink.
export async function safePath(root: string, relative = "") {
  const rel = relativePath(relative);
  const target = path.resolve(root, rel);
  const volume = path.parse(target).root;
  let current = volume;
  for (const part of target
    .slice(volume.length)
    .split(path.sep)
    .filter(Boolean)) {
    current = path.join(current, part);
    const stat = await fs.lstat(current);
    if (stat.isSymbolicLink())
      throw new Error("为保护访问范围，未跟随符号链接或目录联接点。");
  }
  return target;
}
export function validateStore(raw: unknown): Store {
  const v = raw as Store;
  if (
    !v ||
    v.version !== 1 ||
    !Array.isArray(v.projects) ||
    v.projects.length > 2000 ||
    !v.meta ||
    typeof v.meta !== "object" ||
    Array.isArray(v.meta) ||
    !Array.isArray(v.recent)
  )
    throw new Error("不是受支持的拾光工作台配置（版本 1）。");
  const ids = new Set<string>(),
    roots = new Set<string>();
  const projects: Project[] = v.projects.map((p) => {
    if (
      !p ||
      typeof p.id !== "string" ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(p.id) ||
      ids.has(p.id) ||
      typeof p.root !== "string" ||
      !path.isAbsolute(p.root) ||
      p.root.includes("\0")
    )
      throw new Error("配置中的条目或路径无效。");
    const norm = normalizeRoot(p.root);
    if (roots.has(norm)) throw new Error("配置中存在重复目录。");
    ids.add(p.id);
    roots.add(norm);
    return {
      ...projectInput(p),
      id: p.id,
      root: path.resolve(p.root),
      createdAt: Number(p.createdAt) || Date.now(),
      visitedAt: Number(p.visitedAt) || 0,
    };
  });
  const meta: Store["meta"] = Object.create(null);
  if (Object.keys(v.meta).length > 500000)
    throw new Error("配置中的备注数量过多。");
  for (const [key, value] of Object.entries(v.meta)) {
    const split = key.indexOf("|");
    if (!ids.has(key.slice(0, split)) || split < 0)
      throw new Error("备注引用了未知条目。");
    const rel = relativePath(key.slice(split + 1));
    meta[`${key.slice(0, split)}|${rel}`] = metadata(value);
  }
  const recent = v.recent.slice(0, 200).map((r) => {
    if (!r || !ids.has(r.projectId))
      throw new Error("最近记录引用了未知条目。");
    return {
      projectId: r.projectId,
      relative: relativePath(r.relative),
      openedAt: Number(r.openedAt) || 0,
    };
  });
  return { version: 1, projects, meta, recent };
}
export class Repository {
  store = emptyStore();
  recovery = "";
  constructor(public file: string) {}
  async load() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      this.store = validateStore(
        JSON.parse(await fs.readFile(this.file, "utf8")),
      );
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      const backup = `${this.file}.unreadable-${Date.now()}.bak`;
      await fs.copyFile(this.file, backup);
      try {
        this.store = validateStore(
          JSON.parse(await fs.readFile(`${this.file}.bak`, "utf8")),
        );
        this.recovery = `主配置损坏，已从上次备份恢复。原文件保留于 ${backup}`;
      } catch {
        throw new Error(
          `配置无法读取，已保留原文件：${backup}。请恢复有效的配置后再启动。`,
        );
      }
    }
  }
  // Mutations run serially in the main process; write temp + rename before changing the live state.
  private tail: Promise<unknown> = Promise.resolve();
  transact(update: (draft: Store) => void, afterCommit?: () => void) {
    const job = this.tail
      .catch(() => {})
      .then(async () => {
        const draft = structuredClone(this.store);
        update(draft);
        await this.persist(draft);
        this.store = draft;
        afterCommit?.();
      });
    this.tail = job;
    return job;
  }
  private async persist(store: Store) {
    const temp = `${this.file}.tmp`;
    await fs.writeFile(temp, JSON.stringify(store, null, 2), "utf8");
    try {
      await fs.copyFile(this.file, `${this.file}.bak`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    await fs.rename(temp, this.file);
  }
  async replace(store: Store, afterCommit?: () => void) {
    await this.transact((draft) => {
      Object.assign(draft, structuredClone(store));
    }, afterCommit);
  }
  async flush() {
    await this.tail.catch(() => {});
  }
}
export function newProject(input: ProjectInput, root: string): Project {
  return {
    ...projectInput(input),
    id: randomUUID(),
    root,
    createdAt: Date.now(),
    visitedAt: 0,
  };
}
export function row(
  projectId: string,
  root: string,
  relative: string,
  stat: { isDirectory(): boolean; size: number; mtimeMs: number },
): FileRow {
  const name = path.basename(relative),
    directory = stat.isDirectory();
  return {
    projectId,
    relative,
    name,
    path: path.join(root, relative),
    directory,
    kind: directory
      ? "文件夹"
      : path.extname(name).slice(1).toLowerCase() || "无扩展名",
    size: directory ? 0 : stat.size,
    modified: stat.mtimeMs,
  };
}
export function filterRows(rows: FileRow[], req: SearchRequest, store: Store) {
  const q = String(req.query || "")
    .toLocaleLowerCase()
    .trim();
  const projectTags = new Map(store.projects.map((p) => [p.id, p.tags]));
  return rows.filter((r) => {
    if (req.projectId && r.projectId !== req.projectId) return false;
    const m = store.meta[`${r.projectId}|${r.relative}`];
    if (!matchesKind(r, req.kind)) return false;
    if (req.favorite && !m?.favorite) return false;
    const allTags = [
      ...(projectTags.get(r.projectId) || []),
      ...(m?.tags || []),
    ];
    if (req.tag && !allTags.includes(req.tag)) return false;
    return (
      !q ||
      matchesText(
        `${r.name}\n${r.relative}\n${allTags.join(" ")}\n${m?.note || ""}`,
        q,
      )
    );
  });
}
export function sortRows(rows: FileRow[], sort: string) {
  return rows.sort(
    (a, b) =>
      Number(b.directory) - Number(a.directory) ||
      (sort === "modified"
        ? b.modified - a.modified
        : sort === "oldest"
          ? a.modified - b.modified
          : sort === "size"
            ? b.size - a.size
            : sort === "type"
              ? a.kind.localeCompare(b.kind, "zh-CN") ||
                a.name.localeCompare(b.name, "zh-CN", { numeric: true })
              : sort === "name-desc"
                ? b.name.localeCompare(a.name, "zh-CN", { numeric: true })
                : a.name.localeCompare(b.name, "zh-CN", { numeric: true })),
  );
}
