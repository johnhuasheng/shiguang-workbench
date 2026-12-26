import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  clipboard,
  session,
  Menu,
} from "electron";
import { Worker } from "node:worker_threads";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { DraftRepository } from "./drafts";
import {
  planProjectBatch,
  applyProjectBatch,
  restoreProjectBatch,
  batchLabel,
} from "./batch-undo";
import type { BatchChange } from "./batch-undo";
import type { BatchUndoInfo } from "../src/types";
import {
  Repository,
  projectInput,
  newProject,
  normalizeRoot,
  safePath,
  friendly,
  row,
  sortRows,
  filterRows,
  metadata,
  relativePath,
  validateStore,
  tags,
} from "./core";
import type {
  Project,
  FileRef,
  FileRow,
  IndexStatus,
  ProjectInput,
  SearchRequest,
  FileMeta,
  ProjectType,
  QuickAddResult,
  ProjectBatchUpdate,
  BrowseFilter,
  FileDraft,
} from "../src/types";

// A separate, opt-in process environment is used only by the integration harness.
if (process.env.SHIGUANG_TEST_DATA)
  app.setPath("userData", path.resolve(process.env.SHIGUANG_TEST_DATA));
else
  app.setPath(
    "userData",
    path.join(app.getPath("appData"), "ShiguangWorkbench"),
  );
let win: BrowserWindow;
let repo: Repository;
let drafts: DraftRepository;
let worker: Worker;
let pendingBatchUndo: { info: BatchUndoInfo; changes: BatchChange[] } | null =
  null;
let workerLive = false,
  stopping = false;
let rebuilding: Promise<boolean> | null = null;
let restartTimer: NodeJS.Timeout | undefined;
const expectedStops = new WeakSet<Worker>();
const retryTimes: number[] = [];
const indexerHealth = {
  phase: "启动中",
  automaticRetries: 0,
  lastError: "",
  lastFailureAt: 0,
  lastRecoveredAt: 0,
  retryAt: 0,
};
let closeApproved = false,
  closeRequested = false,
  closing = false;
let closeTimer: NodeJS.Timeout | undefined;
let autoTimer: NodeJS.Timeout | undefined,
  autoChecking = false;
const autoIndex = {
  intervalSeconds: 15,
  batchLimit: 64,
  lastCheckedAt: 0,
  checked: 0,
  knownDirectories: 0,
  lastError: "",
};
async function checkChanges() {
  if (
    autoChecking ||
    !workerLive ||
    rebuilding ||
    closeRequested ||
    !repo.store.projects.length ||
    win.isDestroyed()
  )
    return;
  autoChecking = true;
  try {
    const projects = repo.store.projects.filter(
      (p) => !activeScans.has(p.id) && !scanQueue.has(p.id),
    );
    if (!projects.length) return;
    const result = await askWorker("probe", {
      projects,
      budget: autoIndex.batchLimit,
    });
    if (result.busy) return;
    Object.assign(autoIndex, {
      lastCheckedAt: Date.now(),
      checked: result.checked,
      knownDirectories: result.knownDirectories,
      lastError: "",
    });
    for (const changed of result.changed) {
      const project = repo.store.projects.find(
        (p) => p.id === changed.id && p.root === changed.root,
      );
      if (project && !activeScans.has(project.id) && !scanQueue.has(project.id))
        scan(project);
    }
    notify();
  } catch (e) {
    autoIndex.lastError = `自动检查暂时失败：${friendly(e)}`;
    notify();
  } finally {
    autoChecking = false;
  }
}
async function finishClose() {
  if (closing) return false;
  closing = true;
  if (closeTimer) clearTimeout(closeTimer);
  try {
    await repo.flush();
    await drafts.flush();
    closeApproved = true;
    setImmediate(() => win.close());
    return true;
  } catch (e) {
    win.setEnabled(true);
    const answer = await dialog.showMessageBox(win, {
      type: "warning",
      title: "草稿尚未写入",
      message: "尚有标签或备注草稿未能保存，是否继续关闭？",
      detail: `${friendly(e)}\n返回应用后可重试或手动保存正式备注。仍然关闭可能丢失本次草稿，原始资料不会改变。`,
      buttons: ["返回应用", "重试保存草稿", "仍然关闭"],
      defaultId: 0,
      cancelId: 0,
    });
    if (answer.response === 2) {
      closeApproved = true;
      setImmediate(() => win.close());
      return true;
    }
    closeRequested = false;
    if (answer.response === 1) {
      closing = false;
      return finishClose();
    }
    return false;
  } finally {
    closing = false;
    if (!closeApproved) win.setEnabled(true);
  }
}
const statuses: Record<string, IndexStatus> = {};
const tokens = new Map<string, string>();
const pending = new Map<
  number,
  {
    resolve: (v: any) => void;
    reject: (e: Error) => void;
    timer: NodeJS.Timeout;
  }
>();
let requestId = 0;
let notifyTimer: NodeJS.Timeout | undefined;
const notify = () => {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = undefined;
    if (win && !win.isDestroyed()) win.webContents.send("changed");
  }, 120);
};
const getProject = (id: string) => {
  const p = repo.store.projects.find((p) => p.id === id);
  if (!p) throw new Error("此管理条目已移除。");
  return p;
};
const refPath = async (ref: FileRef) => {
  if (!ref || typeof ref.projectId !== "string")
    throw new Error("文件引用无效。");
  return safePath(getProject(ref.projectId).root, relativePath(ref.relative));
};
const scanQueue = new Map<string, { project: Project; job: number }>();
const activeScans = new Map<string, number>();
const scanJobs = new Map<string, number>();
const scanRoots = new Map<string, string>();
function drainScans() {
  if (!workerLive) {
    notify();
    return;
  }
  while (activeScans.size < 2 && scanQueue.size) {
    const [id, task] = scanQueue.entries().next().value!;
    scanQueue.delete(id);
    activeScans.set(id, task.job);
    if (
      !repo.store.projects.some(
        (p) => p.id === id && p.root === task.project.root,
      )
    ) {
      activeScans.delete(id);
      continue;
    }
    statuses[id] = { ...statuses[id], phase: "扫描中" };
    try {
      worker.postMessage({
        type: "scan",
        project: task.project,
        job: task.job,
      });
    } catch (e) {
      indexerFailed(e as Error);
      return;
    }
  }
  notify();
}
function forgetScan(id: string) {
  scanJobs.set(id, (scanJobs.get(id) || 0) + 1);
  scanQueue.delete(id);
  activeScans.delete(id);
  scanRoots.delete(id);
  if (workerLive) worker.postMessage({ type: "remove", id });
  delete statuses[id];
  drainScans();
}
function scan(p: Project) {
  const job = (scanJobs.get(p.id) || 0) + 1;
  scanJobs.set(p.id, job);
  const rootChanged = scanRoots.has(p.id) && scanRoots.get(p.id) !== p.root;
  scanRoots.set(p.id, p.root);
  if (activeScans.has(p.id) || rootChanged) {
    if (workerLive)
      worker.postMessage({ type: "cancel", id: p.id, clear: rootChanged });
    activeScans.delete(p.id);
  }
  const cachedFiles = rootChanged
    ? 0
    : Math.max(statuses[p.id]?.files || 0, statuses[p.id]?.cachedFiles || 0);
  statuses[p.id] = {
    phase: "等待中",
    files: 0,
    folders: 0,
    skipped: 0,
    errors: 0,
    current: p.root,
    cachedFiles,
  };
  scanQueue.set(p.id, { project: p, job });
  drainScans();
}
function askWorker(type: string, payload: object): Promise<any> {
  if (!workerLive)
    return Promise.reject(
      new Error("索引服务暂不可用，正在等待恢复；可在设置中恢复文件搜索。"),
    );
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error("索引响应超时，请稍后刷新重试。"));
    }, 30000);
    pending.set(id, { resolve, reject, timer });
    try {
      worker.postMessage({ type, requestId: id, ...payload });
    } catch (e) {
      clearTimeout(timer);
      pending.delete(id);
      reject(e);
    }
  });
}
function handle(channel: string, fn: (...args: any[]) => any) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      event.senderFrame.url !==
        pathToFileURL(path.join(__dirname, "../dist/index.html")).href
    )
      throw new Error("不受信任的调用来源。");
    try {
      return await fn(...args);
    } catch (e) {
      throw new Error(friendly(e));
    }
  });
}
async function inspect(ref: FileRef): Promise<FileRow> {
  const p = getProject(ref.projectId);
  try {
    const full = await refPath(ref);
    return row(p.id, p.root, ref.relative, await fs.lstat(full));
  } catch (e) {
    return {
      projectId: p.id,
      relative: ref.relative,
      name: path.basename(ref.relative),
      path: path.join(p.root, ref.relative),
      directory: false,
      kind: path.extname(ref.relative).slice(1).toLowerCase() || "无扩展名",
      size: 0,
      modified: 0,
      missing: true,
      problem: friendly(e),
    };
  }
}
function register() {
  handle("snapshot", () => ({
    store: repo.store,
    dataPath: repo.file,
    statuses,
    recovery: [repo.recovery, drafts.recovery].filter(Boolean).join("\n"),
    draftPath: drafts.file,
    draftCount: drafts.count,
    autoIndex,
    indexer: indexerHealth,
    batchUndo: pendingBatchUndo?.info || null,
  }));
  handle("readDraft", (ref: FileRef) => {
    getProject(ref.projectId);
    return drafts.get(ref);
  });
  handle("writeDraft", (ref: FileRef, value: FileDraft | null) => {
    getProject(ref.projectId);
    return drafts.set(ref, value);
  });
  handle("finishClose", () => {
    if (!closeRequested) return false;
    return finishClose();
  });
  handle("updateProjects", async (ids: string[], patch: ProjectBatchUpdate) => {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 2000 ||
      ids.some((id) => typeof id !== "string")
    )
      throw new Error("请选择有效的资料条目。");
    if (
      !patch ||
      typeof patch !== "object" ||
      Object.keys(patch).some(
        (k) => !["type", "pinned", "addTags", "removeTags"].includes(k),
      ) ||
      !Object.keys(patch).length
    )
      throw new Error("不支持的批量修改。");
    if (
      patch.type !== undefined &&
      !["课程", "项目", "其他"].includes(patch.type)
    )
      throw new Error("分类无效。");
    if (patch.pinned !== undefined && typeof patch.pinned !== "boolean")
      throw new Error("置顶设置无效。");
    const addTags = patch.addTags === undefined ? [] : tags(patch.addTags),
      removeTags = patch.removeTags === undefined ? [] : tags(patch.removeTags);
    let record: typeof pendingBatchUndo = null;
    let changedCount = 0;
    await repo.transact(
      (draft) => {
        const changes = planProjectBatch(draft.projects, ids, {
          ...patch,
          addTags: patch.addTags === undefined ? undefined : addTags,
          removeTags: patch.removeTags === undefined ? undefined : removeTags,
        });
        applyProjectBatch(draft.projects, changes);
        changedCount = changes.length;
        if (changes.length)
          record = {
            info: {
              token: randomUUID(),
              count: changes.length,
              label: batchLabel(changes),
              createdAt: Date.now(),
            },
            changes,
          };
      },
      () => {
        if (record) pendingBatchUndo = record;
      },
    );
    notify();
    return {
      changed: changedCount,
      undo: pendingBatchUndo?.info || null,
    };
  });
  handle("undoProjectBatch", async (token: string) => {
    const record = pendingBatchUndo;
    if (!record || typeof token !== "string" || record.info.token !== token)
      throw new Error("这次批量整理已不再可撤销，请查看当前撤销提示。");
    await repo.transact(
      (draft) => {
        if (pendingBatchUndo !== record)
          throw new Error("已有更新的批量整理，本次撤销已失效。");
        restoreProjectBatch(draft.projects, record.changes);
      },
      () => {
        if (pendingBatchUndo === record) pendingBatchUndo = null;
      },
    );
    notify();
  });
  handle("discardProjectBatchUndo", (token: string) => {
    if (typeof token === "string" && pendingBatchUndo?.info.token === token) {
      pendingBatchUndo = null;
      notify();
    }
  });
  handle("chooseFolder", async () => {
    const chosen = await dialog.showOpenDialog(win, {
      title: "选择要加入工作台的文件夹（只读访问）",
      properties: ["openDirectory", "dontAddToRecent"],
    });
    if (chosen.canceled || !chosen.filePaths[0]) return null;
    const root = await safePath(path.resolve(chosen.filePaths[0]));
    if (!(await fs.lstat(root)).isDirectory())
      throw new Error("请选择文件夹。");
    const token = randomUUID();
    tokens.set(token, root);
    if (tokens.size > 50) tokens.delete(tokens.keys().next().value!);
    return { token, path: root };
  });
  handle("quickAddFolders", async (type: ProjectType, multiple: boolean) => {
    if (
      !["课程", "项目", "其他"].includes(type) ||
      typeof multiple !== "boolean"
    )
      throw new Error("添加方式或分类无效。");
    const result: QuickAddResult = {
      canceled: false,
      added: [],
      existing: [],
      failed: [],
    };
    const chosen = await dialog.showOpenDialog(win, {
      title: multiple
        ? `一键批量添加到${type}（按住 Ctrl 选择多个文件夹）`
        : `自动添加到${type}（选中后直接保存）`,
      buttonLabel: multiple ? "添加所选文件夹" : "添加此文件夹",
      properties: multiple
        ? ["openDirectory", "multiSelections", "dontAddToRecent"]
        : ["openDirectory", "dontAddToRecent"],
    });
    if (chosen.canceled || !chosen.filePaths.length) {
      result.canceled = true;
      return result;
    }
    const roots: string[] = [],
      seen = new Set<string>();
    for (const selected of multiple
      ? chosen.filePaths
      : chosen.filePaths.slice(0, 1)) {
      try {
        const root = await safePath(path.resolve(selected));
        if (!(await fs.lstat(root)).isDirectory())
          throw new Error("请选择文件夹。");
        const key = normalizeRoot(root);
        if (!seen.has(key)) {
          roots.push(root);
          seen.add(key);
        }
      } catch (e) {
        result.failed.push({ path: selected, reason: friendly(e) });
      }
    }
    if (
      roots.length &&
      roots.every((root) =>
        repo.store.projects.some(
          (p) => normalizeRoot(p.root) === normalizeRoot(root),
        ),
      )
    ) {
      result.existing = roots.map((root) =>
        repo.store.projects.find(
          (p) => normalizeRoot(p.root) === normalizeRoot(root),
        )!,
      );
      return result;
    }
    if (roots.length)
      await repo.transact((draft) => {
        for (const root of roots) {
          const existing = draft.projects.find(
            (p) => normalizeRoot(p.root) === normalizeRoot(root),
          );
          if (existing) {
            result.existing.push(existing);
            continue;
          }
          if (draft.projects.length >= 2000) {
            result.failed.push({
              path: root,
              reason: "工作台已达到 2,000 个条目的上限。",
            });
            continue;
          }
          const p = newProject(
            {
              name: path.basename(root) || root,
              type,
              tags: [],
              description: "",
              status: "未开始",
              progress: 0,
              next: "",
              pinned: false,
            },
            root,
          );
          draft.projects.push(p);
          result.added.push(p);
        }
      });
    result.added.forEach(scan);
    if (result.added.length) notify();
    return result;
  });
  handle(
    "saveProject",
    async (input: ProjectInput, id?: string, token?: string) => {
      const values = projectInput(input),
        original = id ? getProject(id) : undefined;
      const root = token ? tokens.get(token) : original?.root;
      if (!root) throw new Error("请使用“选择文件夹”关联本地目录。");
      if (!original || token) await safePath(root);
      let saved!: Project;
      await repo.transact((draft) => {
        if (
          draft.projects.some(
            (p) => p.id !== id && normalizeRoot(p.root) === normalizeRoot(root),
          )
        )
          throw new Error("这个文件夹已经添加过了，请编辑已有条目。");
        const existing = id
          ? draft.projects.find((p) => p.id === id)
          : undefined;
        if (id && !existing) throw new Error("条目已移除。");
        saved = existing
          ? { ...existing, ...values, root }
          : newProject(values, root);
        if (existing)
          draft.projects[draft.projects.findIndex((p) => p.id === id)] = saved;
        else draft.projects.push(saved);
      });
      if (token) tokens.delete(token);
      if (!original || original.root !== root) scan(saved);
      notify();
      return saved;
    },
  );
  handle("removeProject", async (id: string) => {
    const p = getProject(id);
    const answer = await dialog.showMessageBox(win, {
      type: "warning",
      title: "移除管理条目",
      message: `从工作台移除“${p.name}”？`,
      detail:
        "仅删除此条目的分类、标签、备注、收藏、最近记录和未保存草稿，并清除涉及它的批量撤销记录。电脑中的真实文件夹和文件不会删除。",
      buttons: ["取消", "移除管理记录"],
      defaultId: 0,
      cancelId: 0,
    });
    if (answer.response !== 1) return false;
    await repo.transact(
      (draft) => {
        draft.projects = draft.projects.filter((p) => p.id !== id);
        draft.recent = draft.recent.filter((r) => r.projectId !== id);
        for (const key of Object.keys(draft.meta))
          if (key.startsWith(`${id}|`)) delete draft.meta[key];
      },
      () => {
        if (pendingBatchUndo?.changes.some((c) => c.id === id))
          pendingBatchUndo = null;
      },
    );
    await drafts.removeProject(id);
    forgetScan(id);
    notify();
    return true;
  });
  handle("visit", async (id: string) => {
    getProject(id);
    await repo.transact((draft) => {
      const p = draft.projects.find((p) => p.id === id);
      if (p) p.visitedAt = Date.now();
    });
    notify();
  });
  handle(
    "browse",
    async (
      id: string,
      relative: string,
      sort: string,
      offset: number,
      filter: BrowseFilter = {},
    ) => {
      if (
        !filter ||
        typeof filter !== "object" ||
        (filter.query !== undefined && typeof filter.query !== "string") ||
        (filter.kind !== undefined && typeof filter.kind !== "string")
      )
        throw new Error("当前文件夹筛选条件无效。");
      const p = getProject(id),
        full = await safePath(p.root, relativePath(relative));
      const entries = await fs.readdir(full, { withFileTypes: true });
      const rows: FileRow[] = [];
      // Bounded batches avoid saturating the filesystem when a directory contains many files.
      for (let i = 0; i < entries.length; i += 32) {
        await Promise.all(
          entries.slice(i, i + 32).map(async (ent) => {
            const rel = path.join(relative, ent.name);
            try {
              if (ent.isSymbolicLink()) {
                rows.push({
                  projectId: id,
                  relative: rel,
                  name: ent.name,
                  path: path.join(p.root, rel),
                  directory: false,
                  kind: "链接（未跟随）",
                  size: 0,
                  modified: 0,
                  blocked: true,
                });
                return;
              }
              const checked = await safePath(p.root, rel);
              rows.push(row(id, p.root, rel, await fs.lstat(checked)));
            } catch (e) {
              rows.push({
                ...(await inspect({ projectId: id, relative: rel })),
                problem: friendly(e),
              });
            }
          }),
        );
      }
      const filtered = filterRows(
        rows,
        {
          query: filter.query || "",
          kind: filter.kind || "",
          projectId: id,
          tag: "",
          favorite: false,
          sort,
          offset,
        },
        repo.store,
      );
      sortRows(filtered, sort);
      const start = Math.max(0, Number(offset) || 0);
      return {
        rows: filtered.slice(start, start + 150),
        total: filtered.length,
        kinds: [...new Set(rows.map((r) => r.kind))],
      };
    },
  );
  handle("search", async (request: SearchRequest) => {
    const result = await askWorker("search", { request, store: repo.store });
    const checked: FileRow[] = [];
    for (let i = 0; i < result.rows.length; i += 32) {
      checked.push(
        ...(await Promise.all(result.rows.slice(i, i + 32).map(inspect))),
      );
    }
    return { ...result, rows: checked };
  });
  handle("special", async (mode: string, req: SearchRequest) => {
    const refs: FileRef[] =
      mode === "recent"
        ? repo.store.recent
        : Object.keys(repo.store.meta)
            .filter((key) => repo.store.meta[key].favorite)
            .map((key) => ({
              projectId: key.slice(0, key.indexOf("|")),
              relative: key.slice(key.indexOf("|") + 1),
            }));
    const rows: FileRow[] = [];
    for (let i = 0; i < refs.length; i += 32)
      rows.push(...(await Promise.all(refs.slice(i, i + 32).map(inspect))));
    const filtered = filterRows(rows, req, repo.store);
    if (mode !== "recent" || req.sort !== "recent")
      sortRows(filtered, req.sort);
    const start = Math.max(0, Number(req.offset) || 0);
    return {
      rows: filtered.slice(start, start + 150),
      total: filtered.length,
      kinds: [...new Set(rows.map((r) => r.kind))].sort(),
    };
  });
  handle("setMeta", async (ref: FileRef, value: Partial<FileMeta>) => {
    getProject(ref.projectId);
    const rel = relativePath(ref.relative);
    if (!value || typeof value !== "object") throw new Error("备注格式无效。");
    if (!rel) throw new Error("请为具体文件设置备注。");
    // Missing files retain editable metadata, allowing notes and favorites to survive a relink.
    await repo.transact((draft) => {
      if (!draft.projects.some((p) => p.id === ref.projectId))
        throw new Error("条目已移除。");
      const key = `${ref.projectId}|${rel}`;
      draft.meta[key] = metadata({
        ...(draft.meta[key] || { tags: [], note: "", favorite: false }),
        ...value,
      });
    });
    if (value.tags !== undefined || value.note !== undefined)
      await drafts
        .clearIfMatches(ref, repo.store.meta[`${ref.projectId}|${rel}`])
        .catch(() => {});
    notify();
  });
  handle("fileAction", async (ref: FileRef, action: string) => {
    const full = await refPath(ref),
      stat = await fs.lstat(full);
    if (action === "copy") {
      clipboard.writeText(full);
      return;
    }
    if (action === "reveal") {
      shell.showItemInFolder(full);
      return;
    }
    if (action !== "open") throw new Error("不支持的文件操作。");
    const error = await shell.openPath(full);
    if (error) throw new Error(`Windows 无法打开此文件：${error}`);
    if (stat.isFile())
      await repo.transact((draft) => {
        draft.recent = [
          {
            projectId: ref.projectId,
            relative: relativePath(ref.relative),
            openedAt: Date.now(),
          },
          ...draft.recent.filter(
            (r) => r.projectId !== ref.projectId || r.relative !== ref.relative,
          ),
        ].slice(0, 200);
      });
    notify();
  });
  handle("relinkFile", async (ref: FileRef) => {
    const p = getProject(ref.projectId);
    const oldRelative = relativePath(ref.relative);
    const chosen = await dialog.showOpenDialog(win, {
      title: "重新关联文件（请选择此条目关联目录中的文件）",
      defaultPath: p.root,
      properties: ["openFile", "dontAddToRecent"],
    });
    if (chosen.canceled || !chosen.filePaths[0]) return null;
    const rel = relativePath(path.relative(p.root, chosen.filePaths[0]));
    const full = await safePath(p.root, rel);
    if (!(await fs.lstat(full)).isFile()) throw new Error("请选择文件。");
    if (oldRelative === rel) return ref;
    const oldKey = `${p.id}|${oldRelative}`,
      newKey = `${p.id}|${rel}`;
    if (
      repo.store.meta[newKey] ||
      drafts.get({ projectId: p.id, relative: rel })
    )
      throw new Error(
        "新文件已有标签或备注，请先在工作台确认后再关联，避免覆盖其管理数据。",
      );
    await repo.transact((draft) => {
      if (draft.meta[oldKey]) {
        draft.meta[newKey] = draft.meta[oldKey];
        delete draft.meta[oldKey];
      }
      draft.recent = draft.recent
        .map((r) =>
          r.projectId === p.id && r.relative === oldRelative
            ? { ...r, relative: rel }
            : r,
        )
        .filter(
          (r, i, all) =>
            all.findIndex(
              (x) => x.projectId === r.projectId && x.relative === r.relative,
            ) === i,
        );
    });
    await drafts.move(ref, { projectId: p.id, relative: rel });
    scan(p);
    notify();
    return { projectId: p.id, relative: rel };
  });
  handle("restartIndexer", () => restartIndexer(true));
  handle("refresh", async (id?: string) => {
    if (id) getProject(id);
    if (!workerLive) {
      if (!(await restartIndexer(true)))
        throw new Error("索引服务尚未恢复，请查看索引状态。");
      return;
    }
    if (id) scan(getProject(id));
    else repo.store.projects.forEach(scan);
    notify();
  });
  handle("exportConfig", async () => {
    const chosen = await dialog.showSaveDialog(win, {
      title: "导出工作台管理数据（不复制原文件）",
      defaultPath: `拾光工作台备份-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: "工作台配置 JSON", extensions: ["json"] }],
    });
    if (chosen.canceled || !chosen.filePath) return null;
    const target = path.resolve(chosen.filePath);
    if (
      normalizeRoot(target) === normalizeRoot(repo.file) ||
      repo.store.projects.some((p) => {
        const rel = path.relative(p.root, target);
        return !rel || (!rel.startsWith("..") && !path.isAbsolute(rel));
      })
    )
      throw new Error("请导出到资料目录和运行配置以外的位置，以保持资料只读。");
    await fs.writeFile(target, JSON.stringify(repo.store, null, 2), {
      encoding: "utf8",
    });
    return target;
  });
  handle("importConfig", async () => {
    const chosen = await dialog.showOpenDialog(win, {
      title: "导入拾光工作台配置",
      properties: ["openFile", "dontAddToRecent"],
      filters: [{ name: "工作台配置 JSON", extensions: ["json"] }],
    });
    if (chosen.canceled || !chosen.filePaths[0]) return false;
    const stat = await fs.stat(chosen.filePaths[0]);
    if (stat.size > 50 * 1024 * 1024)
      throw new Error("配置大于 50 MB，已拒绝导入。");
    const imported = validateStore(
      JSON.parse(await fs.readFile(chosen.filePaths[0], "utf8")),
    );
    const answer = await dialog.showMessageBox(win, {
      type: "warning",
      title: "覆盖工作台管理数据",
      message: `导入 ${imported.projects.length} 个管理条目并替换当前工作台数据？`,
      detail: `当前分类、标签、备注、收藏和最近记录将被替换，未保存草稿将先单独备份后清除，本次会话的批量撤销记录将清空，原管理数据另存为带时间戳的 before-import 备份。导入后将只读索引以下目录；原始资料不会被复制或修改。\n\n${imported.projects
        .map((p) => p.root)
        .join("\n")
        .slice(0, 12000)}`,
      buttons: ["取消", "替换管理数据并索引"],
      defaultId: 0,
      cancelId: 0,
    });
    if (answer.response !== 1) return false;
    const oldIds = repo.store.projects.map((p) => p.id);
    await fs.writeFile(
      `${repo.file}.before-import-${Date.now()}.bak`,
      JSON.stringify(repo.store, null, 2),
      "utf8",
    );
    await drafts.backupBeforeImport();
    await repo.replace(imported, () => {
      pendingBatchUndo = null;
    });
    await drafts.clear();
    for (const id of oldIds) {
      forgetScan(id);
    }
    imported.projects.forEach(scan);
    notify();
    return true;
  });
  handle("openDataFolder", async () => {
    const error = await shell.openPath(path.dirname(repo.file));
    if (error) throw new Error(error);
  });
}
function rejectWorkerRequests(error: Error) {
  for (const job of pending.values()) {
    clearTimeout(job.timer);
    job.reject(error);
  }
  pending.clear();
}
function indexerFailed(error: Error) {
  workerLive = false;
  activeScans.clear();
  scanQueue.clear();
  if (worker) {
    expectedStops.add(worker);
    void worker.terminate().catch(() => {});
  }
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = undefined;
  }
  const now = Date.now();
  while (retryTimes.length && retryTimes[0] < now - 300000) retryTimes.shift();
  const delay = [1000, 3000, 10000][retryTimes.length];
  const retry = delay !== undefined && !stopping && !closeRequested;
  if (retry) retryTimes.push(now);
  Object.assign(indexerHealth, {
    phase: retry ? "等待恢复" : "已暂停",
    automaticRetries: retryTimes.length,
    lastError: friendly(error),
    lastFailureAt: now,
    retryAt: retry ? now + delay : 0,
  });
  const message = retry
    ? "索引服务意外中断，正在自动恢复。"
    : "索引服务已暂停，请点击“恢复文件搜索”。";
  for (const p of repo.store.projects) {
    scanJobs.set(p.id, (scanJobs.get(p.id) || 0) + 1);
    statuses[p.id] = {
      phase: "异常",
      files: 0,
      folders: 0,
      skipped: 0,
      errors: 1,
      current: "",
      message,
      updatedAt: now,
    };
  }
  rejectWorkerRequests(new Error(message));
  notify();
  if (retry)
    restartTimer = setTimeout(() => {
      restartTimer = undefined;
      void restartIndexer(false);
    }, delay);
}
function launchWorker() {
  let instance: Worker;
  try {
    instance = new Worker(path.join(__dirname, "indexer.cjs"), {
      workerData: {
        cacheDir: path.join(app.getPath("userData"), "index-cache"),
      },
    });
  } catch (e) {
    indexerFailed(e as Error);
    return null;
  }
  worker = instance;
  workerLive = true;
  let failed = false;
  const fail = (error: Error) => {
    if (
      failed ||
      instance !== worker ||
      !workerLive ||
      expectedStops.has(instance) ||
      stopping
    )
      return;
    failed = true;
    indexerFailed(error);
  };
  instance.on("message", (message) => {
    if (instance !== worker || !workerLive) return;
    if (message.event === "progress") {
      if (message.job !== scanJobs.get(message.id)) return;
      if (repo.store.projects.some((p) => p.id === message.id)) {
        statuses[message.id] = {
          ...message.status,
          updatedAt:
            message.status.phase === "扫描中"
              ? statuses[message.id]?.updatedAt
              : Date.now(),
          cachedFiles:
            message.status.phase === "扫描中"
              ? statuses[message.id]?.cachedFiles
              : 0,
        };
        if (message.status.phase !== "扫描中") {
          activeScans.delete(message.id);
          drainScans();
        }
        notify();
      }
      return;
    }
    const waiting = pending.get(message.requestId);
    if (!waiting) return;
    clearTimeout(waiting.timer);
    pending.delete(message.requestId);
    if (message.error) waiting.reject(new Error(message.error));
    else waiting.resolve(message.result);
  });
  instance.on("error", fail);
  instance.on("exit", (code) =>
    fail(new Error(`后台索引线程已退出（${code}）。`)),
  );
  return instance;
}
function restartIndexer(manual = false): Promise<boolean> {
  if (stopping || closeRequested) return Promise.resolve(false);
  if (rebuilding) return rebuilding;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = undefined;
  }
  if (manual) {
    retryTimes.length = 0;
    indexerHealth.automaticRetries = 0;
  }
  if (worker) {
    expectedStops.add(worker);
    void worker.terminate().catch(() => {});
  }
  workerLive = false;
  activeScans.clear();
  scanQueue.clear();
  scanRoots.clear();
  rejectWorkerRequests(new Error("索引服务正在重新启动，请稍后重试。"));
  Object.assign(indexerHealth, { phase: "启动中", retryAt: 0 });
  autoIndex.lastError = "";
  notify();
  rebuilding = (async () => {
    const instance = launchWorker();
    if (!instance) return false;
    const initialProjects = repo.store.projects.slice();
    let cached: Record<string, number> = {};
    try {
      cached = await askWorker("restore", { projects: initialProjects });
    } catch {
      if (!workerLive || instance !== worker) return false;
    }
    if (!workerLive || instance !== worker) return false;
    for (const p of initialProjects) {
      if (
        !repo.store.projects.some(
          (current) => current.id === p.id && current.root === p.root,
        ) ||
        activeScans.has(p.id) ||
        scanQueue.has(p.id)
      )
        continue;
      scanRoots.set(p.id, p.root);
      if (cached[p.id])
        statuses[p.id] = {
          phase: "等待中",
          files: 0,
          folders: 0,
          skipped: 0,
          errors: 0,
          current: p.root,
          cachedFiles: cached[p.id],
        };
    }
    for (const p of repo.store.projects)
      if (!activeScans.has(p.id) && !scanQueue.has(p.id)) scan(p);
    if (!workerLive || instance !== worker) return false;
    Object.assign(indexerHealth, {
      phase: "就绪",
      lastError: "",
      lastRecoveredAt: manual || indexerHealth.lastFailureAt ? Date.now() : 0,
    });
    notify();
    return true;
  })().finally(() => {
    rebuilding = null;
  });
  return rebuilding;
}
async function start() {
  repo = new Repository(path.join(app.getPath("userData"), "workbench.json"));
  await repo.load();
  drafts = new DraftRepository(
    path.join(app.getPath("userData"), "drafts.json"),
  );
  await drafts.load();
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler(
    (_wc, _permission, callback) => callback(false),
  );
  session.defaultSession.webRequest.onBeforeRequest((details, callback) =>
    callback({
      cancel:
        !details.url.startsWith("file:") &&
        !details.url.startsWith("devtools:"),
    }),
  );
  win = new BrowserWindow({
    icon: path.join(__dirname, "../assets/icon.ico"),
    title: "拾光工作台",
    width: 1440,
    height: 940,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: "#f6f7f9",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webSecurity: true,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.on("close", (event) => {
    if (closeApproved) return;
    event.preventDefault();
    if (closeRequested) return;
    closeRequested = true;
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = undefined;
      indexerHealth.phase = "已暂停";
      indexerHealth.retryAt = 0;
      notify();
    }
    win.setEnabled(false);
    win.webContents.send("prepare-close");
    closeTimer = setTimeout(() => void finishClose(), 3000);
  });
  register();
  await win.loadFile(path.join(__dirname, "../dist/index.html"));
  win.show();
  autoTimer = setInterval(
    () => void checkChanges(),
    autoIndex.intervalSeconds * 1000,
  );
  await restartIndexer(false);
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app
    .whenReady()
    .then(start)
    .catch((e) => {
      dialog.showErrorBox("拾光工作台无法启动", friendly(e));
      app.quit();
    });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => {
    stopping = true;
    if (restartTimer) clearTimeout(restartTimer);
    if (autoTimer) clearInterval(autoTimer);
    if (worker) void worker.terminate();
  });
}
