import { parentPort, workerData } from "node:worker_threads";
import fs from "node:fs/promises";
import path from "node:path";
import { DirectoryMonitor, directoryStamp } from "./changes";
import {
  safePath,
  row,
  friendly,
  filterRows,
  sortRows,
  normalizeRoot,
  relativePath,
} from "./core";
import type {
  FileRow,
  Project,
  IndexStatus,
  SearchRequest,
  Store,
} from "../src/types";
const indexes = new Map<string, FileRow[]>();
const generations = new Map<string, number>();
const monitor = new DirectoryMonitor();
const cacheDir: string | undefined = workerData?.cacheDir;
async function saveCache(project: Project, rows: FileRow[], gen: number) {
  if (!cacheDir) return;
  try {
    await fs.mkdir(cacheDir, { recursive: true });
    const target = path.join(cacheDir, `${project.id}.json`),
      temp = `${target}.${gen}.tmp`;
    await fs.writeFile(
      temp,
      JSON.stringify({ root: project.root, rows }),
      "utf8",
    );
    if (generations.get(project.id) === gen) await fs.rename(temp, target);
    else await fs.unlink(temp).catch(() => {});
  } catch {
    /* Index files are disposable; read-only browsing remains available if caching fails. */
  }
}
async function restore(projects: Project[]) {
  const counts: Record<string, number> = {};
  if (!cacheDir) return counts;
  for (const p of projects)
    try {
      const cached = JSON.parse(
        await fs.readFile(path.join(cacheDir, `${p.id}.json`), "utf8"),
      );
      if (
        typeof cached.root !== "string" ||
        normalizeRoot(cached.root) !== normalizeRoot(p.root) ||
        !Array.isArray(cached.rows)
      )
        continue;
      const records: FileRow[] = cached.rows.map((r: FileRow) => {
        const relative = relativePath(r.relative);
        if (
          !relative ||
          r.directory ||
          typeof r.kind !== "string" ||
          typeof r.size !== "number" ||
          typeof r.modified !== "number"
        )
          throw new Error("缓存无效");
        return {
          ...r,
          projectId: p.id,
          relative,
          name: path.basename(relative),
          path: path.join(p.root, relative),
        };
      });
      if (!indexes.has(p.id)) indexes.set(p.id, records);
      counts[p.id] = records.length;
    } catch {
      /* Ignore stale, absent or malformed caches. */
    }
  return counts;
}
async function scan(project: Project, job?: number) {
  const gen = (generations.get(project.id) || 0) + 1;
  generations.set(project.id, gen);
  const records: FileRow[] = [];
  const observed = new Map<string, string | null>();
  if (!indexes.has(project.id)) indexes.set(project.id, records);
  const status: IndexStatus = {
    phase: "扫描中",
    files: 0,
    folders: 0,
    skipped: 0,
    errors: 0,
    current: "",
  };
  let last = 0;
  const report = (force = false) => {
    if (force || Date.now() - last > 180) {
      parentPort!.postMessage({
        event: "progress",
        id: project.id,
        job,
        status,
      });
      last = Date.now();
    }
  };
  report(true);
  try {
    await safePath(project.root);
    const queue = [""];
    while (queue.length && generations.get(project.id) === gen) {
      const relative = queue.pop()!;
      status.current = relative || project.root;
      try {
        const full = await safePath(project.root, relative);
        const directoryStat = await fs.lstat(full);
        const entries = await fs.readdir(full, { withFileTypes: true });
        observed.set(relative, directoryStamp(directoryStat, entries));
        status.folders++;
        for (const ent of entries) {
          if (generations.get(project.id) !== gen) return;
          if (ent.isSymbolicLink()) {
            status.skipped++;
            continue;
          }
          const child = path.join(relative, ent.name);
          try {
            const checked = await safePath(project.root, child);
            const stat = await fs.lstat(checked);
            if (stat.isSymbolicLink()) {
              status.skipped++;
              continue;
            }
            if (stat.isDirectory()) queue.push(child);
            else if (stat.isFile()) {
              records.push(row(project.id, project.root, child, stat));
              status.files++;
            }
          } catch {
            if (ent.isDirectory()) observed.set(child, null);
            status.errors++;
          }
          report();
        }
      } catch (e) {
        observed.set(relative, null);
        if (!relative) throw e;
        status.errors++;
      }
      report();
    }
    if (generations.get(project.id) !== gen) return;
    status.phase = "完成";
    monitor.replace(project.id, project.root, observed);
    indexes.set(project.id, records);
    await saveCache(project, records, gen);
    if (generations.get(project.id) !== gen) return;
    status.current = "";
    report(true);
  } catch (e) {
    if (generations.get(project.id) !== gen) return;
    status.phase = "异常";
    monitor.replace(project.id, project.root, new Map([["", null]]));
    indexes.delete(project.id);
    status.message = friendly(e);
    report(true);
  }
}
parentPort!.on("message", async (message) => {
  if (message.type === "scan") {
    void scan(message.project, message.job);
    return;
  }
  if (message.type === "remove") {
    generations.set(message.id, (generations.get(message.id) || 0) + 1);
    indexes.delete(message.id);
    monitor.forget(message.id);
    if (cacheDir)
      void fs.unlink(path.join(cacheDir, `${message.id}.json`)).catch(() => {});
    return;
  }
  if (message.type === "cancel") {
    generations.set(message.id, (generations.get(message.id) || 0) + 1);
    if (message.clear) {
      indexes.delete(message.id);
      monitor.forget(message.id);
    }
    return;
  }
  try {
    if (message.type === "probe") {
      const result = await monitor.probe(message.projects, message.budget);
      parentPort!.postMessage({ requestId: message.requestId, result });
      return;
    }
    if (message.type === "restore") {
      const result = await restore(message.projects);
      parentPort!.postMessage({ requestId: message.requestId, result });
      return;
    }
    if (message.type === "search") {
      const req = message.request as SearchRequest,
        store = message.store as Store;
      const all = store.projects.flatMap((p) =>
        req.projectId && req.projectId !== p.id ? [] : indexes.get(p.id) || [],
      );
      const scoped = all.filter(
        (r) => !req.projectId || r.projectId === req.projectId,
      );
      const kinds = [...new Set(scoped.map((r) => r.kind))].sort();
      const found = sortRows(filterRows(all, req, store), req.sort);
      const offset = Math.max(0, Number(req.offset) || 0);
      parentPort!.postMessage({
        requestId: message.requestId,
        result: {
          rows: found.slice(offset, offset + 150),
          total: found.length,
          kinds,
        },
      });
    }
  } catch (e) {
    parentPort!.postMessage({
      requestId: message.requestId,
      error: friendly(e),
    });
  }
});
