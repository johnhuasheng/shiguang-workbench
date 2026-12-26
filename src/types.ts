export type ProjectType = "课程" | "项目" | "其他";
export type Status = "未开始" | "进行中" | "已完成" | "已归档";
export interface Project {
  id: string;
  name: string;
  type: ProjectType;
  root: string;
  tags: string[];
  description: string;
  status: Status;
  next: string;
  progress: number;
  pinned: boolean;
  createdAt: number;
  visitedAt: number;
}
export interface FileMeta {
  tags: string[];
  note: string;
  favorite: boolean;
}
export interface FileDraft {
  tagText: string;
  note: string;
  updatedAt: number;
}
export interface FileRef {
  projectId: string;
  relative: string;
}
export interface Recent extends FileRef {
  openedAt: number;
}
export interface Store {
  version: 1;
  projects: Project[];
  meta: Record<string, FileMeta>;
  recent: Recent[];
}
export interface FileRow extends FileRef {
  name: string;
  path: string;
  kind: string;
  directory: boolean;
  size: number;
  modified: number;
  missing?: boolean;
  blocked?: boolean;
  problem?: string;
}
export interface IndexStatus {
  phase: "等待中" | "扫描中" | "完成" | "异常";
  files: number;
  folders: number;
  skipped: number;
  errors: number;
  current: string;
  message?: string;
  cachedFiles?: number;
  updatedAt?: number;
}
export interface Snapshot {
  batchUndo?: BatchUndoInfo | null;
  indexer?: {
    phase: "启动中" | "就绪" | "等待恢复" | "已暂停";
    automaticRetries: number;
    lastError: string;
    lastFailureAt: number;
    lastRecoveredAt: number;
    retryAt: number;
  };
  store: Store;
  dataPath: string;
  statuses: Record<string, IndexStatus>;
  recovery?: string;
  draftPath?: string;
  draftCount?: number;
  autoIndex?: {
    intervalSeconds: number;
    batchLimit: number;
    lastCheckedAt: number;
    checked: number;
    knownDirectories: number;
    lastError: string;
  };
}
export interface SearchRequest {
  query: string;
  projectId: string;
  kind: string;
  tag: string;
  favorite: boolean;
  sort: string;
  offset: number;
}
export interface FileResult {
  rows: FileRow[];
  total: number;
  kinds: string[];
}
export type ProjectInput = Pick<
  Project,
  | "name"
  | "type"
  | "tags"
  | "description"
  | "status"
  | "next"
  | "progress"
  | "pinned"
>;
export interface QuickAddResult {
  canceled: boolean;
  added: Project[];
  existing: Project[];
  failed: { path: string; reason: string }[];
}
export interface ProjectBatchUpdate {
  type?: ProjectType;
  pinned?: boolean;
  addTags?: string[];
  removeTags?: string[];
}
export interface BatchUndoInfo {
  token: string;
  count: number;
  label: string;
  createdAt: number;
}
export interface ProjectBatchResult {
  changed: number;
  undo: BatchUndoInfo | null;
}
export interface BrowseFilter {
  query?: string;
  kind?: string;
}
export interface Bridge {
  snapshot(): Promise<Snapshot>;
  chooseFolder(): Promise<{ token: string; path: string } | null>;
  quickAddFolders(
    type: ProjectType,
    multiple: boolean,
  ): Promise<QuickAddResult>;
  updateProjects(
    ids: string[],
    patch: ProjectBatchUpdate,
  ): Promise<ProjectBatchResult>;
  undoProjectBatch(token: string): Promise<void>;
  discardProjectBatchUndo(token: string): Promise<void>;
  saveProject(
    data: ProjectInput,
    id?: string,
    folderToken?: string,
  ): Promise<Project>;
  removeProject(id: string): Promise<boolean>;
  visit(id: string): Promise<void>;
  browse(
    id: string,
    relative: string,
    sort: string,
    offset: number,
    filter?: BrowseFilter,
  ): Promise<FileResult>;
  search(request: SearchRequest): Promise<FileResult>;
  special(
    mode: "favorites" | "recent",
    request: SearchRequest,
  ): Promise<FileResult>;
  setMeta(ref: FileRef, meta: Partial<FileMeta>): Promise<void>;
  readDraft(ref: FileRef): Promise<FileDraft | null>;
  writeDraft(ref: FileRef, draft: FileDraft | null): Promise<void>;
  onPrepareClose(listener: () => void): () => void;
  finishClose(): Promise<boolean>;
  fileAction(ref: FileRef, action: "open" | "reveal" | "copy"): Promise<void>;
  relinkFile(ref: FileRef): Promise<FileRef | null>;
  refresh(id?: string): Promise<void>;
  restartIndexer(): Promise<boolean>;
  exportConfig(): Promise<string | null>;
  importConfig(): Promise<boolean>;
  openDataFolder(): Promise<void>;
  onChange(listener: () => void): () => void;
}
declare global {
  interface Window {
    workbench: Bridge;
  }
}
export const fileKey = (ref: FileRef) => `${ref.projectId}|${ref.relative}`;
