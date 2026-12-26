import { useEffect, useMemo, useState } from "react";
import {
  Search,
  List,
  LayoutGrid,
  Folder,
  ExternalLink,
  Pin,
  Pencil,
  ArrowUpRight,
  Check,
  X,
  Tag,
  FolderOpen,
} from "lucide-react";
import type {
  Project,
  ProjectType,
  IndexStatus,
  ProjectBatchUpdate,
} from "./types";
import { hasProgress, matchesProject } from "./library";
interface Props {
  initialState?: LibraryState;
  rememberState?: (state: LibraryState) => void;
  projects: Project[];
  statuses: Record<string, IndexStatus>;
  compact?: boolean;
  open: (p: Project) => void;
  edit: (p: Project) => void;
  reveal: (p: Project) => void;
  batch: (ids: string[], patch: ProjectBatchUpdate) => Promise<boolean>;
}
export interface LibraryState {
  query: string;
  tag: string;
  sort: string;
  page: number;
}
const getView = () => {
  try {
    return localStorage.getItem("shiguang-folder-view") === "cards"
      ? "cards"
      : "list";
  } catch {
    return "list";
  }
};
export default function FolderLibrary({
  projects,
  statuses,
  compact = false,
  open,
  edit,
  reveal,
  batch,
  initialState,
  rememberState,
}: Props) {
  const [query, setQuery] = useState(initialState?.query || ""),
    [tag, setTag] = useState(initialState?.tag || ""),
    [sort, setSort] = useState(initialState?.sort || "recent"),
    [mode, setMode] = useState(getView);
  const [chosen, setChosen] = useState<string[]>([]),
    [page, setPage] = useState(initialState?.page || 0),
    [saving, setSaving] = useState(false);
  const [batchTag, setBatchTag] = useState("");
  useEffect(() => {
    rememberState?.({ query, tag, sort, page });
  }, [query, tag, sort, page, rememberState]);
  const selectedTags = [
    ...new Set(
      projects.filter((p) => chosen.includes(p.id)).flatMap((p) => p.tags),
    ),
  ].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const tags = [...new Set(projects.flatMap((p) => p.tags))].sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  );
  const filtered = useMemo(
    () =>
      projects
        .filter(
          (p) => matchesProject(p, query) && (!tag || p.tags.includes(tag)),
        )
        .sort(
          (a, b) =>
            Number(b.pinned) - Number(a.pinned) ||
            (sort === "name"
              ? a.name.localeCompare(b.name, "zh-CN", { numeric: true })
              : sort === "files"
                ? Math.max(
                    statuses[b.id]?.files || 0,
                    statuses[b.id]?.cachedFiles || 0,
                  ) -
                  Math.max(
                    statuses[a.id]?.files || 0,
                    statuses[a.id]?.cachedFiles || 0,
                  )
                : sort === "type"
                  ? a.type.localeCompare(b.type, "zh-CN") ||
                    a.name.localeCompare(b.name, "zh-CN")
                  : b.visitedAt - a.visitedAt || b.createdAt - a.createdAt),
        ),
    [projects, query, tag, sort, statuses],
  );
  useEffect(() => {
    if (tag && !tags.includes(tag)) {
      setTag("");
      setPage(0);
      setChosen([]);
    }
  }, [tag, JSON.stringify(tags)]);
  useEffect(() => {
    const last = Math.max(0, Math.ceil(filtered.length / 50) - 1);
    if (page > last) setPage(last);
  }, [filtered.length, page]);
  const shown = filtered.slice(
    compact ? 0 : page * 50,
    compact ? 6 : (page + 1) * 50,
  );
  const changeView = (value: string) => {
    setMode(value);
    try {
      localStorage.setItem("shiguang-folder-view", value);
    } catch {}
  };
  const allSelected =
    filtered.length > 0 && filtered.every((p) => chosen.includes(p.id));
  const update = async (patch: ProjectBatchUpdate, ids = chosen) => {
    setSaving(true);
    try {
      const done = await batch(ids, patch);
      if (done) setChosen([]);
      return done;
    } finally {
      setSaving(false);
    }
  };
  const select = (id: string) =>
    setChosen((ids) =>
      ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
    );
  return (
    <div className="folder-library">
      {!compact && (
        <div className="library-tools">
          <div className="library-search">
            <Search size={16} />
            <input
              aria-label="查找已添加的文件夹"
              placeholder="查找文件夹名称、路径或标签…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
                setChosen([]);
              }}
            />
            {query && (
              <button
                className="icon-button"
                aria-label="清空文件夹查找"
                onClick={() => {
                  setQuery("");
                  setPage(0);
                  setChosen([]);
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {tags.length > 0 && (
            <select
              aria-label="文件夹标签筛选"
              value={tag}
              onChange={(e) => {
                setTag(e.target.value);
                setPage(0);
                setChosen([]);
              }}
            >
              <option value="">全部标签</option>
              {tags.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          )}
          <select
            aria-label="文件夹排序"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(0);
            }}
          >
            <option value="recent">最近访问优先</option>
            <option value="name">按名称排列</option>
            <option value="files">按文件数量</option>
            <option value="type">按资料分类</option>
          </select>
          <div className="view-switch">
            <button
              aria-label="紧凑列表"
              aria-pressed={mode === "list"}
              className={mode === "list" ? "active" : ""}
              onClick={() => changeView("list")}
            >
              <List size={17} />
            </button>
            <button
              aria-label="卡片视图"
              aria-pressed={mode === "cards"}
              className={mode === "cards" ? "active" : ""}
              onClick={() => changeView("cards")}
            >
              <LayoutGrid size={16} />
            </button>
          </div>
        </div>
      )}
      {!compact && (
        <div className="library-selection">
          <label className="check-label">
            <input
              type="checkbox"
              aria-label="全选筛选后的文件夹"
              checked={allSelected}
              disabled={saving}
              onChange={() =>
                setChosen(allSelected ? [] : filtered.map((p) => p.id))
              }
            />
            全选筛选结果（{filtered.length} 个）
          </label>
          <span>置顶优先 · 点击名称浏览 · 右侧可直接打开原目录</span>
        </div>
      )}
      {!compact && chosen.length > 0 && (
        <div className="batch-toolbar">
          <b>已选 {chosen.length} 个</b>
          <select
            aria-label="批量修改分类"
            value=""
            disabled={saving}
            onChange={(e) =>
              void update({ type: e.target.value as ProjectType })
            }
          >
            <option value="" disabled>
              批量归类到…
            </option>
            {["课程", "项目", "其他"].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button
            className="secondary small"
            disabled={saving}
            onClick={() => void update({ pinned: true })}
          >
            <Pin size={13} />
            置顶所选
          </button>
          <button
            className="text-button"
            disabled={saving}
            onClick={() => void update({ pinned: false })}
          >
            取消置顶
          </button>
          <div className="batch-tag-input">
            <Tag size={14} />
            <input
              aria-label="批量添加标签"
              value={batchTag}
              maxLength={1000}
              disabled={saving}
              onChange={(e) => setBatchTag(e.target.value)}
              placeholder="用逗号分隔多个标签"
              onKeyDown={(e) => {
                if (e.key === "Enter" && batchTag.trim()) {
                  e.preventDefault();
                  void update({
                    addTags: batchTag
                      .split(/[,，、\n]/)
                      .map((t) => t.trim())
                      .filter(Boolean),
                  }).then((done) => {
                    if (done) setBatchTag("");
                  });
                }
              }}
            />
            <button
              className="secondary small"
              disabled={saving || !batchTag.trim()}
              onClick={() =>
                void update({
                  addTags: batchTag
                    .split(/[,，、\n]/)
                    .map((t) => t.trim())
                    .filter(Boolean),
                }).then((done) => {
                  if (done) setBatchTag("");
                })
              }
            >
              添加标签
            </button>
          </div>
          {selectedTags.length > 0 && (
            <select
              aria-label="批量移除标签"
              value=""
              disabled={saving}
              onChange={(e) => void update({ removeTags: [e.target.value] })}
            >
              <option value="" disabled>
                移除所选条目的标签…
              </option>
              {selectedTags.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          )}
          <button
            className="text-button"
            disabled={saving}
            onClick={() => setChosen([])}
          >
            取消选择
          </button>
          <small>仅整理工作台记录，原文件不动</small>
        </div>
      )}
      {shown.length === 0 ? (
        <div className="library-empty">
          <Search size={24} />
          <b>没有匹配的资料文件夹</b>
          <span>试试更短的名称，或清除标签条件。</span>
        </div>
      ) : (
        <div
          className={
            !compact && mode === "cards" ? "library-card-grid" : "library-list"
          }
        >
          {shown.map((p) => {
            const s = statuses[p.id],
              tracking = hasProgress(p);
            return (
              <article
                className={`library-item ${!compact && mode === "cards" ? "library-card" : ""} ${chosen.includes(p.id) ? "checked" : ""}`}
                key={p.id}
                onClick={(e) => {
                  if (
                    !(e.target as HTMLElement).closest(
                      "button,input,select,label",
                    )
                  )
                    open(p);
                }}
              >
                {!compact && (
                  <input
                    className="library-checkbox"
                    type="checkbox"
                    aria-label={`选择 ${p.name}`}
                    checked={chosen.includes(p.id)}
                    disabled={saving}
                    onChange={() => select(p.id)}
                  />
                )}
                <span
                  className={`library-folder-icon ${p.type === "课程" ? "blue" : p.type === "项目" ? "teal" : "sand"}`}
                >
                  <Folder size={21} />
                </span>
                <div className="library-name">
                  <button
                    className="card-title"
                    onClick={() => open(p)}
                    title={p.root}
                  >
                    {p.name}
                    {p.pinned && <Pin size={12} />}
                  </button>
                  <p title={p.root}>{p.root}</p>
                  {p.tags.length > 0 && (
                    <div className="tag-list">
                      {p.tags.slice(0, 3).map((t) => (
                        <span className="tag" key={t}>
                          # {t}
                        </span>
                      ))}
                    </div>
                  )}
                  {tracking && (
                    <div
                      className="library-progress"
                      title="手动填写的学习或项目进度"
                    >
                      <span>手动进度 {p.progress}%</span>
                      {p.next && <span title={p.next}>下一步：{p.next}</span>}
                    </div>
                  )}
                </div>
                <span className="library-category">
                  {p.type === "其他" ? "资料" : p.type}
                </span>
                <div className="library-files">
                  <b>
                    {Math.max(
                      s?.files || 0,
                      s?.cachedFiles || 0,
                    ).toLocaleString()}
                  </b>
                  <small>
                    {s?.phase === "异常"
                      ? "无法访问"
                      : s?.phase === "等待中"
                        ? "等待更新"
                        : s?.phase === "扫描中"
                          ? "更新中"
                          : "个文件"}
                  </small>
                </div>
                <div className="library-item-actions">
                  <button
                    className={`icon-button ${p.pinned ? "pinned" : ""}`}
                    aria-label={`${p.pinned ? "取消置顶" : "置顶"} ${p.name}`}
                    title={p.pinned ? "取消置顶" : "置顶到侧栏"}
                    disabled={saving}
                    onClick={() => void update({ pinned: !p.pinned }, [p.id])}
                  >
                    <Pin size={15} fill={p.pinned ? "currentColor" : "none"} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`编辑 ${p.name}`}
                    title="修改分类、标签和说明"
                    onClick={() => edit(p)}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`打开原目录 ${p.name}`}
                    title="在 Windows 资源管理器打开"
                    onClick={() => reveal(p)}
                  >
                    <FolderOpen size={17} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {!compact && filtered.length > 50 && (
        <div className="pagination">
          <span>
            第 {page + 1} 页 · 共 {filtered.length} 个文件夹
          </span>
          <button
            className="secondary small"
            disabled={!page}
            onClick={() => setPage((v) => v - 1)}
          >
            上一页
          </button>
          <button
            className="secondary small"
            disabled={(page + 1) * 50 >= filtered.length}
            onClick={() => setPage((v) => v + 1)}
          >
            下一页
          </button>
        </div>
      )}
    </div>
  );
}
