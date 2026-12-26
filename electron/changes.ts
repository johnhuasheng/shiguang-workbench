import fs from "node:fs/promises";
import type { Stats, Dirent } from "node:fs";
import { createHash } from "node:crypto";
import type { Project } from "../src/types";
import { safePath } from "./core";

export const directoryStamp = (stat: Stats, entries: Dirent[]) => {
  const names = entries
    .map((e) =>
      JSON.stringify([
        e.name,
        e.isSymbolicLink() ? "link" : e.isDirectory() ? "dir" : "file",
      ]),
    )
    .sort();
  return `${stat.mtimeMs}|${stat.birthtimeMs}|${stat.ino}|${createHash("sha256").update(JSON.stringify(names)).digest("hex")}`;
};
type Observation = {
  root: string;
  entries: [string, string | null][];
  cursor: number;
  dirty: boolean;
};
/** Poll only directories visited by an authorized scan, in bounded batches. No recursive OS watcher. */
export class DirectoryMonitor {
  private observations = new Map<string, Observation>();
  private projectCursor = 0;
  private probing = false;
  replace(id: string, root: string, entries: Map<string, string | null>) {
    this.observations.set(id, {
      root,
      entries: [...entries],
      cursor: 0,
      dirty: false,
    });
  }
  forget(id: string) {
    this.observations.delete(id);
  }
  async probe(projects: Project[], budget = 64) {
    if (this.probing)
      return { busy: true, changed: [], checked: 0, knownDirectories: 0 };
    this.probing = true;
    try {
      return await this.probeBatch(projects, budget);
    } finally {
      this.probing = false;
    }
  }
  private async probeBatch(projects: Project[], budget: number) {
    const eligible = projects.flatMap((p) => {
      const observation = this.observations.get(p.id);
      return observation && observation.root === p.root && !observation.dirty
        ? [{ id: p.id, observation, remaining: observation.entries.length }]
        : [];
    });
    const knownDirectories = projects.reduce((n, p) => {
      const o = this.observations.get(p.id);
      return n + (o?.root === p.root ? o.entries.length : 0);
    }, 0);
    const changed: { id: string; root: string }[] = [];
    let checked = 0;
    const limit = Math.max(1, Math.min(256, Math.floor(budget) || 64));
    let cursor = eligible.length ? this.projectCursor % eligible.length : 0;
    while (eligible.length && checked < limit) {
      if (cursor >= eligible.length) cursor = 0;
      const item = eligible[cursor],
        o = item.observation;
      if (!item.remaining || o.dirty || this.observations.get(item.id) !== o) {
        eligible.splice(cursor, 1);
        continue;
      }
      const [relative, previous] = o.entries[o.cursor++ % o.entries.length];
      item.remaining--;
      checked++;
      let current: string | null = null;
      try {
        const full = await safePath(o.root, relative),
          stat = await fs.lstat(full);
        if (!stat.isDirectory()) throw new Error("目录失效");
        const entries = await fs.readdir(full, { withFileTypes: true });
        current = directoryStamp(stat, entries);
      } catch {
        /* Keep inaccessible paths as null until a later check can read them. */
      }
      if (current !== previous && this.observations.get(item.id) === o) {
        o.dirty = true;
        changed.push({ id: item.id, root: o.root });
      }
      cursor++;
    }
    // Rotate the initial project when the batch is smaller than the project count.
    this.projectCursor = projects.length
      ? (this.projectCursor + checked) % projects.length
      : 0;
    return { busy:false,changed, checked, knownDirectories };
  }
}
