import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Sun,
  House,
  BookOpen,
  Layers3,
  Star,
  Clock3,
  Settings,
  Search,
  Plus,
  Folder,
  FolderOpen,
  FileText,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  X,
  MoreHorizontal,
  Pin,
  RefreshCw,
  Copy,
  Download,
  Upload,
  ShieldCheck,
  HardDrive,
  Check,
  AlertCircle,
  PanelRightClose,
  Tag,
  SlidersHorizontal,
  ArrowDownUp,
  ExternalLink,
  CircleHelp,
  Leaf,
  Archive,
  CheckCircle2,
  LoaderCircle,
  Pencil,
  FolderPlus,
  ListPlus,
  Undo2,
} from "lucide-react";
import type {
  Snapshot,
  Project,
  ProjectInput,
  FileRow,
  FileMeta,
  FileResult,
  SearchRequest,
  ProjectType,
  Status,
  QuickAddResult,
  FileDraft,
  FileRef,
} from "./types";
import { fileKey } from "./types";
import FolderLibrary from "./FolderLibrary";
import type { LibraryState } from "./FolderLibrary";
import { NavigationHistory } from "./navigation";
import HelpGuide from "./HelpGuide";
import { fileGroups, hasProgress, matchesProject } from "./library";
import type { ProjectBatchUpdate } from "./types";
const api = window.workbench;
type View =
  | "home"
  | "all"
  | "courses"
  | "projects"
  | "other"
  | "favorites"
  | "recent"
  | "settings"
  | "project"
  | "search";
interface LocationState {
  view: View;
  projectId: string;
  relative: string;
  query: string;
  scope: string;
  kind: string;
  tag: string;
  favorite: boolean;
  sort: string;
  offset: number;
  currentQuery: string;
  currentKind: string;
  homeQuery: string;
  showProjectDetails: boolean;
  scroll: number;
  library?: LibraryState;
}
const emptyResult: FileResult = { rows: [], total: 0, kinds: [] };
const blankMeta: FileMeta = { tags: [], note: "", favorite: false };
const splitTags = (value: string) => [
  ...new Set(
    value
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];
const size = (value: number) =>
  value < 1024
    ? `${value} B`
    : value < 1048576
      ? `${(value / 1024).toFixed(1)} KB`
      : value < 1073741824
        ? `${(value / 1048576).toFixed(1)} MB`
        : `${(value / 1073741824).toFixed(1)} GB`;
const date = (value: number) =>
  value
    ? new Date(value).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "—";
const typeClass = (r: FileRow) =>
  r.directory
    ? "folder"
    : ["pdf"].includes(r.kind)
      ? "pdf"
      : ["doc", "docx", "txt", "md"].includes(r.kind)
        ? "doc"
        : ["xls", "xlsx", "csv"].includes(r.kind)
          ? "sheet"
          : ["png", "jpg", "jpeg", "webp", "svg"].includes(r.kind)
            ? "image"
            : "generic";
function FileIcon({ file }: { file: FileRow }) {
  return (
    <span className={`file-icon ${typeClass(file)}`}>
      {file.directory ? (
        <Folder size={20} fill="currentColor" fillOpacity={0.15} />
      ) : (
        <FileText size={19} />
      )}
    </span>
  );
}
function Empty({
  title,
  text,
  children,
  compact = false,
}: {
  title: string;
  text: string;
  children?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`empty ${compact ? "compact" : ""}`}>
      <div className="empty-art">
        <FolderOpen size={compact ? 29 : 44} strokeWidth={1.3} />
        <span className="art-spark">✦</span>
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </div>
  );
}
function Modal({
  title,
  subtitle,
  children,
  close,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  close: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    box.current?.querySelector<HTMLElement>("input, button")?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
      if (event.key === "Tab") {
        const elements = [
          ...box.current!.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input, textarea, select, [tabindex="0"]',
          ),
        ];
        const first = elements[0],
          last = elements[elements.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      previous?.focus();
    };
  }, [close]);
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={box}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <div className="modal-heading">
          <div>
            <h2 id="modal-title">{title}</h2>
            <p>{subtitle}</p>
          </div>
          <button className="icon-button" onClick={close} aria-label="关闭弹窗">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [fatal, setFatal] = useState("");
  const [view, setView] = useState<View>("home"),
    [projectId, setProjectId] = useState(""),
    [relative, setRelative] = useState("");
  const [query, setQuery] = useState(""),
    [scope, setScope] = useState(""),
    [kind, setKind] = useState(""),
    [tag, setTag] = useState(""),
    [favorite, setFavorite] = useState(false),
    [sort, setSort] = useState("name");
  const [files, setFiles] = useState<FileResult>(emptyResult),
    [busy, setBusy] = useState(false),
    [loadError, setLoadError] = useState(""),
    [offset, setOffset] = useState(0),
    [refreshTick, setRefreshTick] = useState(0);
  const [selected, setSelected] = useState<FileRow | null>(null),
    [showProjectDetails, setShowProjectDetails] = useState(false);
  const [homeQuery, setHomeQuery] = useState("");
  const [currentQuery, setCurrentQuery] = useState(""),
    [currentKind, setCurrentKind] = useState("");
  const [editor, setEditor] = useState<Project | "new" | null>(null),
    [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const [quickBusy, setQuickBusy] = useState(false),
    [quickResult, setQuickResult] = useState<QuickAddResult | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const openHelp = useCallback(() => {
    setToast(null);
    setHelpOpen(true);
  }, []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  const [homeFavs, setHomeFavs] = useState<FileResult>(emptyResult),
    [homeRecent, setHomeRecent] = useState<FileResult>(emptyResult);
  const searchInput = useRef<HTMLInputElement>(null);
  const currentSearchInput = useRef<HTMLInputElement>(null);
  const history = useRef(new NavigationHistory<LocationState>());
  const libraryStates = useRef<Record<string, LibraryState>>({});
  const pendingScroll = useRef<number | null>(null);
  const [navigationRevision, setNavigationRevision] = useState(0);
  const pendingDrafts = useRef(new Set<Promise<void>>());
  const writeDraft = (ref: FileRef, value: FileDraft | null) => {
    const pending = api.writeDraft(ref, value);
    pendingDrafts.current.add(pending);
    void pending.then(
      () => pendingDrafts.current.delete(pending),
      () => pendingDrafts.current.delete(pending),
    );
    return pending;
  };
  useEffect(
    () =>
      api.onPrepareClose(() => {
        void (async () => {
          while (pendingDrafts.current.size)
            await Promise.allSettled([...pendingDrafts.current]);
          await api.finishClose();
        })().catch(() => {});
      }),
    [],
  );
  useEffect(() => {
    document.querySelector(".content")?.scrollTo({ top: 0 });
  }, [offset]);
  const notify = useCallback(
    (text: string, error = false) => setToast({ text, error }),
    [],
  );
  const run = useCallback(
    async <T,>(
      job: () => Promise<T>,
      success?: string,
    ): Promise<T | undefined> => {
      try {
        const result = await job();
        if (success) notify(success);
        return result;
      } catch (e) {
        notify(
          (e as Error).message.replace(
            /^Error invoking remote method '[^']+': Error: /,
            "",
          ),
          true,
        );
      }
    },
    [notify],
  );
  const readSnapshot = useCallback(async () => {
    try {
      setSnapshot(await api.snapshot());
    } catch (e) {
      setFatal(String(e));
    }
  }, []);
  useEffect(() => {
    void readSnapshot();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = api.onChange(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        void readSnapshot();
      }, 180);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [readSnapshot]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.error ? 8500 : 3500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "F1") {
        e.preventDefault();
        if (!editor && !quickResult) openHelp();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !editor &&
        !quickResult &&
        !helpOpen
      ) {
        e.preventDefault();
        searchInput.current?.focus();
        searchInput.current?.select();
      }
      if (e.key === "Escape" && !editor && !quickResult && !helpOpen)
        setSelected(null);
      if (
        e.ctrlKey &&
        e.key.toLowerCase() === "f" &&
        view === "project" &&
        !editor &&
        !quickResult &&
        !helpOpen
      ) {
        e.preventDefault();
        currentSearchInput.current?.focus();
        currentSearchInput.current?.select();
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [editor, view, quickResult, helpOpen, openHelp]);
  const store = snapshot?.store;
  const project = store?.projects.find((p) => p.id === projectId);
  const signature = JSON.stringify(store);
  const scanning = Object.values(snapshot?.statuses || {}).some(
    (s) => s.phase === "扫描中" || s.phase === "等待中",
  );
  const indexSignature = JSON.stringify(
    Object.entries(snapshot?.statuses || {}).map(([id, s]) => [
      id,
      s.phase,
      s.updatedAt,
    ]),
  );
  useEffect(() => {
    if (!scanning) return;
    const timer = setInterval(() => setRefreshTick((t) => t + 1), 1500);
    return () => clearInterval(timer);
  }, [scanning]);
  const allTags = [
    ...new Set([
      ...(store?.projects.flatMap((p) => p.tags) || []),
      ...Object.values(store?.meta || {}).flatMap((m) => m.tags),
    ]),
  ].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const request: SearchRequest = {
    query,
    projectId: scope,
    kind,
    tag,
    favorite,
    sort,
    offset,
  };
  useEffect(() => {
    if (!store) return;
    let active = true;
    const timer = setTimeout(
      async () => {
        if (!["project", "search", "favorites", "recent"].includes(view))
          return;
        setBusy(true);
        setLoadError("");
        try {
          const result =
            view === "project"
              ? await api.browse(projectId, relative, sort, offset, {
                  query: currentQuery,
                  kind: currentKind,
                })
              : view === "search"
                ? await api.search(request)
                : await api.special(view as "favorites" | "recent", request);
          if (active) {
            setFiles(result);
            if (offset > 0 && offset >= result.total)
              setOffset(
                Math.max(0, Math.floor((result.total - 1) / 150) * 150),
              );
          }
        } catch (e) {
          if (active) {
            setFiles(emptyResult);
            setLoadError(
              (e as Error).message.replace(
                /^Error invoking remote method '[^']+': Error: /,
                "",
              ),
            );
          }
        } finally {
          if (active) setBusy(false);
        }
      },
      view === "search" || (view === "project" && currentQuery) ? 230 : 50,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    view,
    projectId,
    relative,
    query,
    scope,
    kind,
    tag,
    favorite,
    sort,
    offset,
    signature,
    view === "search" ? indexSignature : "",
    view === "project" ? snapshot?.statuses[projectId]?.updatedAt : "",
    refreshTick,
    currentQuery,
    currentKind,
  ]);
  useEffect(() => {
    if (!store || view !== "home") return;
    let active = true;
    const req = {
      query: "",
      projectId: "",
      kind: "",
      tag: "",
      favorite: false,
      sort: "recent",
      offset: 0,
    };
    void Promise.all([
      api.special("favorites", req),
      api.special("recent", req),
    ])
      .then(([a, b]) => {
        if (active) {
          setHomeFavs(a);
          setHomeRecent(b);
        }
      })
      .catch((e) => notify(String(e), true));
    return () => {
      active = false;
    };
  }, [signature, view, refreshTick, indexSignature]);
  const resetFilters = () => {
    setCurrentQuery("");
    setCurrentKind("");
    setQuery("");
    setKind("");
    setTag("");
    setFavorite(false);
    setScope("");
    setOffset(0);
    setSelected(null);
  };
  const currentLocation = (): LocationState => ({
    view,
    projectId,
    relative,
    query,
    scope,
    kind,
    tag,
    favorite,
    sort,
    offset,
    currentQuery,
    currentKind,
    homeQuery,
    showProjectDetails,
    scroll: document.querySelector(".content")?.scrollTop || 0,
    library: libraryStates.current[view],
  });
  const checkpoint = () => {
    history.current.push(currentLocation());
    pendingScroll.current = null;
    setNavigationRevision((n) => n + 1);
  };
  const travel = (direction: "back" | "forward") => {
    const target = history.current.travel(
      direction,
      currentLocation(),
      (point) =>
        point.view !== "project" ||
        !!store?.projects.some((p) => p.id === point.projectId),
    );
    setNavigationRevision((n) => n + 1);
    if (!target) return;
    if (target.library) libraryStates.current[target.view] = target.library;
    setSelected(null);
    setView(target.view);
    setProjectId(target.projectId);
    setRelative(target.relative);
    setQuery(target.query);
    setScope(
      target.scope && store?.projects.some((p) => p.id === target.scope)
        ? target.scope
        : "",
    );
    setKind(target.kind);
    setTag(allTags.includes(target.tag) ? target.tag : "");
    setFavorite(target.favorite);
    setSort(target.sort);
    setOffset(target.offset);
    setCurrentQuery(target.currentQuery);
    setCurrentKind(target.currentKind);
    setHomeQuery(target.homeQuery);
    setShowProjectDetails(target.showProjectDetails);
    setLoadError("");
    setBusy(["project", "search", "favorites", "recent"].includes(target.view));
    pendingScroll.current = target.scroll;
    // Also reload when a history entry differs only in list controls or scroll position.
    setRefreshTick((n) => n + 1);
    if (target.view === "project") void run(() => api.visit(target.projectId));
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        editor ||
        quickResult ||
        helpOpen
      )
        return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        travel(event.key === "ArrowLeft" ? "back" : "forward");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });
  useEffect(() => {
    if (pendingScroll.current === null || busy) return;
    const frame = requestAnimationFrame(() => {
      const top = loadError ? 0 : pendingScroll.current || 0;
      document.querySelector(".content")?.scrollTo({ top });
      pendingScroll.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [view, busy, files, loadError, navigationRevision]);
  const changeDirectory = (next: string) => {
    if (next === relative) return;
    checkpoint();
    setRelative(next);
    setCurrentQuery("");
    setCurrentKind("");
    setOffset(0);
    setSelected(null);
  };
  const navigate = (v: View) => {
    checkpoint();
    resetFilters();
    setView(v);
    setSort(v === "recent" ? "recent" : "name");
  };
  const enterProject = (p: Project) => {
    checkpoint();
    resetFilters();
    setProjectId(p.id);
    setRelative("");
    setView("project");
    setShowProjectDetails(false);
    void run(() => api.visit(p.id));
  };
  const enterFolder = (file: FileRow) => {
    checkpoint();
    resetFilters();
    setProjectId(file.projectId);
    setRelative(file.relative);
    setView("project");
    void run(() => api.visit(file.projectId));
  };
  const openFile = (file: FileRow) => {
    if (file.directory) enterFolder(file);
    else
      void run(
        () => api.fileAction(file, "open"),
        "已交给 Windows 默认程序打开",
      );
  };
  const toggleFav = (file: FileRow) =>
    void run(
      () =>
        api.setMeta(file, {
          favorite: !store?.meta[fileKey(file)]?.favorite,
        }),
      store?.meta[fileKey(file)]?.favorite ? "已取消收藏" : "已收藏文件",
    );
  const searchNow = () => {
    if (view !== "search") checkpoint();
    if (view === "project") setScope(projectId);
    setView("search");
    setOffset(0);
  };
  const closeEditor = useCallback(() => setEditor(null), []);
  const closeQuickResult = useCallback(() => setQuickResult(null), []);
  const quickType: ProjectType =
    view === "courses"
      ? "课程"
      : view === "projects"
        ? "项目"
        : view === "project" && project
          ? project.type
          : "其他";
  const quickAdd = async (multiple: boolean) => {
    if (quickBusy) return;
    setQuickBusy(true);
    try {
      const result = await api.quickAddFolders(quickType, multiple);
      if (result.canceled) return;
      await readSnapshot();
      if (!multiple && !result.failed.length) {
        const p = result.added[0] || result.existing[0];
        if (p) {
          enterProject(p);
          notify(
            result.added.length
              ? `已自动添加“${p.name}”，以后可直接打开管理`
              : "该文件夹已经添加过，已为你打开",
          );
        }
      } else {
        if (result.added.length)
          navigate(
            quickType === "课程"
              ? "courses"
              : quickType === "项目"
                ? "projects"
                : "other",
          );
        setQuickResult(result);
      }
    } catch (e) {
      notify(
        (e as Error).message.replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        ),
        true,
      );
    } finally {
      setQuickBusy(false);
    }
  };
  if (!snapshot)
    return (
      <div className="boot">
        <Sun size={42} />
        <h2>拾光工作台</h2>
        <p>{fatal || "正在打开你的本地工作空间…"}</p>
        {fatal && <button onClick={() => location.reload()}>重新加载</button>}
      </div>
    );
  const projects = snapshot.store.projects;
  const statuses = snapshot.statuses;
  const indexing = scanning;
  const fileCount = Object.values(statuses).reduce(
    (sum, s) => sum + Math.max(s.files, s.cachedFiles || 0),
    0,
  );
  const favoritesCount = Object.values(snapshot.store.meta).filter(
    (m) => m.favorite,
  ).length;
  const navItems = [
    { view: "home", label: "总览", Icon: House },
    { view: "all", label: "全部资料", Icon: Folder, count: projects.length },
    {
      view: "courses",
      label: "我的课程",
      Icon: BookOpen,
      count: projects.filter((p) => p.type === "课程").length,
    },
    {
      view: "projects",
      label: "个人项目",
      Icon: Layers3,
      count: projects.filter((p) => p.type === "项目").length,
    },
    {
      view: "other",
      label: "其他资料",
      Icon: Archive,
      count: projects.filter((p) => p.type === "其他").length,
    },
    { view: "favorites", label: "我的收藏", Icon: Star, count: favoritesCount },
    { view: "recent", label: "最近使用", Icon: Clock3 },
  ];
  const title =
    view === "home"
      ? "今天要找哪份资料？"
      : view === "all"
        ? "全部资料"
        : view === "courses"
          ? "我的课程"
          : view === "projects"
            ? "个人项目"
            : view === "other"
              ? "其他资料"
              : view === "favorites"
                ? "我的收藏"
                : view === "recent"
                  ? "最近使用"
                  : view === "settings"
                    ? "工作台设置"
                    : view === "project"
                      ? project?.name || "条目已移除"
                      : "查找资料";
  const subtitle =
    view === "home"
      ? "直接搜索文件，或从收藏与常用目录继续。"
      : view === "project"
        ? project?.description || "浏览真实文件，整理你的下一步。"
        : view === "recent"
          ? "仅记录通过拾光工作台成功打开的文件，最多保留 200 条。"
          : view === "favorites"
            ? "把常用资料放在手边。收藏保留原位置，不复制文件。"
            : view === "settings"
              ? "资料留在本地，整理方式由你决定。"
              : view === "search"
                ? "搜索文件名、相对路径、标签和备注，空格可以组合多个关键词。"
                : "查找目录、批量归类、置顶常用资料，点击名称即可浏览。";
  const cardProjects = (
    view === "courses"
      ? projects.filter((p) => p.type === "课程")
      : view === "projects"
        ? projects.filter((p) => p.type === "项目")
        : view === "other"
          ? projects.filter((p) => p.type === "其他")
          : projects
  )
    .slice()
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        b.visitedAt - a.visitedAt ||
        b.createdAt - a.createdAt,
    );
  const activeFileMeta = selected
    ? snapshot.store.meta[fileKey(selected)] || blankMeta
    : blankMeta;
  const batchProjects = async (ids: string[], patch: ProjectBatchUpdate) =>
    !!(await run(async () => {
      const result = await api.updateProjects(ids, patch);
      await readSnapshot();
      const count = result.changed;
      notify(
        !count
          ? "所选条目已符合设置，没有更改数据"
          : patch.type
            ? `已将 ${count} 个条目归入“${patch.type}”`
            : patch.addTags
              ? `已为 ${count} 个条目添加标签`
              : patch.removeTags
                ? `已从 ${count} 个条目移除指定标签`
                : patch.pinned
                  ? `已置顶 ${count} 个条目`
                  : `已取消 ${count} 个条目的置顶`,
      );
      return true;
    }));
  const undoBatch = async () => {
    const token = snapshot.batchUndo?.token;
    if (!token || undoBusy) return;
    setUndoBusy(true);
    try {
      await run(async () => {
        await api.undoProjectBatch(token);
        await readSnapshot();
        notify("已撤销这次批量整理，其他编辑和原文件保留");
      });
    } finally {
      setUndoBusy(false);
    }
  };
  const restartIndex = () =>
    void run(async () => {
      if (await api.restartIndexer())
        notify("文件搜索已恢复，正在更新已添加目录");
      else notify("索引服务暂时未能恢复，请查看索引状态", true);
    });
  const library = (items: Project[], compact = false) => (
    <FolderLibrary
      key={`${view}-${navigationRevision}`}
      initialState={libraryStates.current[view]}
      rememberState={(state) => {
        libraryStates.current[view] = state;
      }}
      projects={items}
      statuses={statuses}
      compact={compact}
      open={enterProject}
      edit={setEditor}
      reveal={(p) =>
        void run(() =>
          api.fileAction({ projectId: p.id, relative: "" }, "open"),
        )
      }
      batch={batchProjects}
    />
  );
  const startSearch = (text = "", type = "") => {
    checkpoint();
    resetFilters();
    setView("search");
    setQuery(text);
    setKind(type);
    requestAnimationFrame(() => searchInput.current?.focus());
  };
  const relatedProjects =
    view === "search" && query.trim()
      ? projects
          .filter((p) => (!scope || scope === p.id) && matchesProject(p, query))
          .slice(0, 5)
      : [];
  const renderFileTable = (result: FileResult, compact = false) => (
    <div className={`file-table ${compact ? "mini" : ""}`}>
      <div className="table-head">
        <span>名称</span>
        {!compact && (
          <>
            <span>类型</span>
            <span>大小</span>
            <span>{view === "recent" ? "本应用打开时间" : "修改时间"}</span>
          </>
        )}
        <span />
      </div>
      {result.rows.map((file) => (
        <div
          className={`file-row ${selected && fileKey(selected) === fileKey(file) ? "selected" : ""} ${file.missing || file.blocked ? "unavailable" : ""}`}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.target === e.currentTarget) {
              e.preventDefault();
              openFile(file);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              const next =
                e.key === "ArrowDown"
                  ? e.currentTarget.nextElementSibling
                  : e.currentTarget.previousElementSibling;
              if (next?.classList.contains("file-row")) {
                e.preventDefault();
                (next as HTMLElement).focus();
              }
            }
          }}
          key={fileKey(file)}
          onClick={() => setSelected(file)}
        >
          <div className="file-main">
            <FileIcon file={file} />
            <div className="file-label">
              <button
                className="filename"
                title={file.path}
                onClick={(e) => {
                  e.stopPropagation();
                  openFile(file);
                }}
              >
                {file.name}
              </button>
              <div className="file-sub" title={file.problem || file.path}>
                {file.missing
                  ? file.problem || "文件不存在或路径已失效"
                  : file.blocked
                    ? "链接或联接点 · 未跟随"
                    : view === "project"
                      ? snapshot.store.meta[fileKey(file)]?.tags
                          .map((t) => `#${t}`)
                          .join("  ") || "点击名称打开 · 点击空白查看详情"
                      : `${projects.find((p) => p.id === file.projectId)?.name}  /  ${file.relative}`}
              </div>
            </div>
          </div>
          {!compact && (
            <>
              <span className="muted kind">{file.kind.toUpperCase()}</span>
              <span className="muted">
                {file.directory || file.missing || file.blocked
                  ? "—"
                  : size(file.size)}
              </span>
              <span className="muted">
                {view === "recent"
                  ? date(
                      snapshot.store.recent.find(
                        (r) => fileKey(r) === fileKey(file),
                      )?.openedAt || 0,
                    )
                  : date(file.modified)}
              </span>
            </>
          )}
          <div className="row-actions">
            {!compact && (
              <button
                className="icon-button reveal-file"
                aria-label={`打开所在位置 ${file.name}`}
                title="在资源管理器定位"
                disabled={file.missing || file.blocked}
                onClick={(e) => {
                  e.stopPropagation();
                  void run(() => api.fileAction(file, "reveal"));
                }}
              >
                <FolderOpen size={16} />
              </button>
            )}
            <button
              className={`icon-button ${snapshot.store.meta[fileKey(file)]?.favorite ? "favorited" : ""}`}
              aria-label={`${snapshot.store.meta[fileKey(file)]?.favorite ? "取消收藏" : "收藏"} ${file.name}`}
              title="收藏 / 取消收藏"
              disabled={file.directory || file.blocked}
              onClick={(e) => {
                e.stopPropagation();
                toggleFav(file);
              }}
            >
              <Star
                size={17}
                fill={
                  snapshot.store.meta[fileKey(file)]?.favorite
                    ? "currentColor"
                    : "none"
                }
              />
            </button>
            <button
              className="icon-button"
              aria-label={`查看详情 ${file.name}`}
              title="标签、备注与文件详情"
              onClick={(e) => {
                e.stopPropagation();
                setSelected(file);
              }}
            >
              <MoreHorizontal size={19} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <Sun size={25} strokeWidth={1.7} />
          </span>
          <div>
            <b>拾光工作台</b>
            <span>个人文件与项目管理</span>
          </div>
        </div>
        <div className="nav-caption">我的空间</div>
        <nav>
          {navItems.map(({ view: v, label, Icon, count }) => (
            <button
              key={v}
              className={`nav-item ${view === v ? "active" : ""}`}
              onClick={() => navigate(v as View)}
            >
              <Icon size={19} />
              <span>{label}</span>
              {count !== undefined && <small>{count}</small>}
            </button>
          ))}
        </nav>
        <div className="sidebar-divider" />
        <div className="nav-caption pinned-heading">
          置顶条目 <Pin size={12} />
        </div>
        <div className="pinned-list">
          {projects
            .filter((p) => p.pinned)
            .map((p) => (
              <button
                title={p.name}
                key={p.id}
                className={`pinned-item ${view === "project" && p.id === projectId ? "active" : ""}`}
                onClick={() => enterProject(p)}
              >
                <span
                  className={`tiny-dot ${p.type === "课程" ? "blue-dot" : ""}`}
                />
                <span>{p.name}</span>
              </button>
            ))}
          {projects.filter((p) => p.pinned).length === 0 && (
            <p className="sidebar-hint">
              置顶常用课程与项目，
              <br />
              下次回来，一眼找到。
            </p>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="local-note">
            <span className="local-symbol">
              <ShieldCheck size={18} />
            </span>
            <div>
              <b>只属于你的本地空间</b>
              <span>无需账号 · 离线可用</span>
            </div>
          </div>
          <button
            className={`nav-item ${view === "settings" ? "active" : ""}`}
            onClick={() => navigate("settings")}
          >
            <Settings size={19} />
            <span>设置与备份</span>
          </button>
          <button
            className="nav-item help-link"
            aria-label="使用帮助"
            title="使用帮助（F1）"
            onClick={openHelp}
          >
            <CircleHelp size={19} />
            <span>使用帮助</span>
            <kbd>F1</kbd>
          </button>
          <div className="sidebar-version">
            <span
              className={
                snapshot.indexer?.phase !== "就绪" || indexing
                  ? "scan-dot"
                  : "online-dot"
              }
            />
            {snapshot.indexer?.phase === "已暂停"
              ? "文件搜索已暂停"
              : snapshot.indexer?.phase === "等待恢复"
                ? "文件搜索正在恢复"
                : snapshot.indexer?.phase === "启动中"
                  ? "正在准备文件搜索"
                  : indexing
                    ? "正在整理文件索引"
                    : "本地工作台已就绪"}
            <span>v1.9</span>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="location-header">
            <div className="history-controls">
              <button
                className="icon-button"
                aria-label="后退"
                title="后退（Alt+←）"
                disabled={
                  !history.current.canBack ||
                  !!editor ||
                  !!quickResult ||
                  helpOpen
                }
                onClick={() => travel("back")}
              >
                <ArrowLeft size={17} />
              </button>
              <button
                className="icon-button"
                aria-label="前进"
                title="前进（Alt+→）"
                disabled={
                  !history.current.canForward ||
                  !!editor ||
                  !!quickResult ||
                  helpOpen
                }
                onClick={() => travel("forward")}
              >
                <ArrowRight size={17} />
              </button>
            </div>
            <div className="breadcrumb">
              <span>我的空间</span>
              <ChevronRight size={14} />
              <strong>
                {view === "home"
                  ? "总览"
                  : view === "project"
                    ? project?.name
                    : title}
              </strong>
            </div>
          </div>
          <div className="top-actions">
            <div className="global-search">
              <Search size={17} />
              <input
                ref={searchInput}
                aria-label="搜索资料"
                placeholder="搜索文件名、路径、标签或备注…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (view !== "search") {
                    checkpoint();
                    setScope(view === "project" ? projectId : "");
                    setView("search");
                  }
                  setOffset(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") searchNow();
                }}
              />
              {query ? (
                <button
                  className="icon-button"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery("");
                    setOffset(0);
                  }}
                >
                  <X size={14} />
                </button>
              ) : (
                <kbd>Ctrl K</kbd>
              )}
            </div>
            <div className="add-actions">
              <button
                className="primary"
                disabled={quickBusy}
                onClick={() => void quickAdd(false)}
                title={`选择文件夹后自动保存到“${quickType}”，无需填写表单`}
              >
                {quickBusy ? (
                  <LoaderCircle className="spin" size={17} />
                ) : (
                  <FolderPlus size={17} />
                )}
                自动添加文件夹
              </button>
              <button
                className="secondary"
                disabled={quickBusy}
                onClick={() => void quickAdd(true)}
                title="按住 Ctrl 选择多个文件夹，一次加入工作台"
              >
                <ListPlus size={17} />
                一键批量添加
              </button>
              <button
                className="text-button detailed-add"
                aria-label="添加文件夹"
                title="手动填写名称、分类、标签和进度后再保存"
                onClick={() => setEditor("new")}
              >
                <Plus size={15} />
                详细添加
              </button>
            </div>
          </div>
        </header>
        <div className="workspace">
          <main className="content">
            {snapshot.batchUndo && (
              <div className="notice batch-undo" role="status">
                <Undo2 size={17} />
                <span>
                  <b>{snapshot.batchUndo.label}</b> · 实际修改{" "}
                  {snapshot.batchUndo.count}{" "}
                  个条目。可撤销本次会话最近一次批量整理。
                </span>
                <button
                  className="secondary small"
                  disabled={undoBusy}
                  onClick={() => void undoBatch()}
                >
                  撤销这次整理
                </button>
                <button
                  className="icon-button"
                  aria-label="关闭撤销提示"
                  title="不再保留这次撤销，已整理的数据不变"
                  disabled={undoBusy}
                  onClick={() =>
                    void run(async () => {
                      await api.discardProjectBatchUndo(
                        snapshot.batchUndo!.token,
                      );
                      await readSnapshot();
                    })
                  }
                >
                  <X size={15} />
                </button>
              </div>
            )}
            {snapshot.indexer && snapshot.indexer.phase !== "就绪" && (
              <div
                className={`notice ${snapshot.indexer.phase === "启动中" ? "" : "warning"}`}
                role="status"
              >
                <RefreshCw size={17} />
                <div>
                  {snapshot.indexer.phase === "启动中"
                    ? "正在准备文件搜索，目录浏览与打开仍可使用。"
                    : snapshot.indexer.phase === "等待恢复"
                      ? `文件搜索暂时中断，正在等待第 ${snapshot.indexer.automaticRetries}/3 次自动恢复；目录浏览与打开仍可使用。`
                      : "文件搜索已暂停自动恢复，可手动恢复文件搜索；管理记录和原文件保留。"}
                </div>
                <button
                  className="secondary small"
                  disabled={snapshot.indexer.phase === "启动中"}
                  onClick={restartIndex}
                >
                  恢复文件搜索
                </button>
              </div>
            )}
            <div
              className={`page-heading ${view === "home" ? "home-heading" : ""}`}
            >
              <div>
                {view === "home" && (
                  <div className="eyebrow">
                    <span />
                    整理日常 · 留住积累
                  </div>
                )}
                <h1>{title}</h1>
                <p>{subtitle}</p>
              </div>
              {view === "home" ? (
                <div className="date-label">
                  <span>
                    {new Date().toLocaleDateString("zh-CN", {
                      month: "long",
                      day: "numeric",
                    })}
                  </span>
                  <small>
                    {new Date().toLocaleDateString("zh-CN", {
                      weekday: "long",
                    })}
                  </small>
                </div>
              ) : view === "project" && project ? (
                <button
                  onClick={() => setShowProjectDetails((s) => !s)}
                  className="secondary"
                >
                  <SlidersHorizontal size={16} />
                  项目详情
                </button>
              ) : null}
            </div>
            {snapshot.recovery && (
              <div className="notice warning">
                <AlertCircle size={18} />
                {snapshot.recovery}
              </div>
            )}
            {view === "home" && (
              <>
                <div className="home-find">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      startSearch(homeQuery);
                    }}
                  >
                    <Search size={22} />
                    <input
                      aria-label="首页查找文件"
                      value={homeQuery}
                      onChange={(e) => setHomeQuery(e.target.value)}
                      placeholder="输入文件名、路径关键词或备注，跨所有资料查找…"
                    />
                    <button className="primary" type="submit">
                      查找文件
                    </button>
                  </form>
                  <div className="quick-types">
                    <span>快速查找</span>
                    {[
                      "文档",
                      "PDF",
                      "表格",
                      "图片",
                      "视频",
                      "代码",
                      "压缩包",
                    ].map((t) => (
                      <button key={t} onClick={() => startSearch("", `@${t}`)}>
                        {t}
                      </button>
                    ))}
                    <button onClick={() => navigate("all")}>
                      <Folder size={13} />
                      整理资料目录
                    </button>
                  </div>
                </div>
                <div className="stats-grid">
                  <div className="stat">
                    <span className="stat-symbol blue">
                      <BookOpen size={21} />
                    </span>
                    <div>
                      <span>课程与项目</span>
                      <b>
                        {projects.length}
                        <small>个条目</small>
                      </b>
                    </div>
                  </div>
                  <div className="stat">
                    <span className="stat-symbol teal">
                      <FileText size={21} />
                    </span>
                    <div>
                      <span>已索引文件</span>
                      <b>
                        {fileCount.toLocaleString()}
                        <small>{indexing ? "持续整理中" : "份文件记录"}</small>
                      </b>
                    </div>
                  </div>
                  <div className="stat">
                    <span className="stat-symbol amber">
                      <Star size={21} />
                    </span>
                    <div>
                      <span>常用收藏</span>
                      <b>
                        {favoritesCount}
                        <small>份资料</small>
                      </b>
                    </div>
                  </div>
                  <div className="stat">
                    <span className="stat-symbol lilac">
                      <Layers3 size={21} />
                    </span>
                    <div>
                      <span>已置顶目录</span>
                      <b>
                        {projects.filter((p) => p.pinned).length}
                        <small>个条目</small>
                      </b>
                    </div>
                  </div>
                </div>
                {projects.length > 0 && (
                  <>
                    <div className="home-bottom">
                      <section className="panel">
                        <div className="section-heading">
                          <h2>
                            <Star size={17} />
                            手边的收藏
                          </h2>
                          <button
                            className="text-button"
                            onClick={() => navigate("favorites")}
                          >
                            查看全部 <ChevronRight size={14} />
                          </button>
                        </div>
                        {homeFavs.total ? (
                          renderFileTable(
                            { ...homeFavs, rows: homeFavs.rows.slice(0, 5) },
                            true,
                          )
                        ) : (
                          <Empty
                            compact
                            title="留个位置，放常用资料"
                            text="浏览文件时点亮星标，下次从这里直接打开。"
                          />
                        )}
                      </section>
                      <section className="panel">
                        <div className="section-heading">
                          <h2>
                            <Clock3 size={17} />
                            最近打开
                          </h2>
                          <button
                            className="text-button"
                            onClick={() => navigate("recent")}
                          >
                            查看全部 <ChevronRight size={14} />
                          </button>
                        </div>
                        {homeRecent.total ? (
                          renderFileTable(
                            {
                              ...homeRecent,
                              rows: homeRecent.rows.slice(0, 5),
                            },
                            true,
                          )
                        ) : (
                          <Empty
                            compact
                            title="从下一次打开开始记录"
                            text="这里只显示你通过本应用成功打开的文件。"
                          />
                        )}
                      </section>
                    </div>
                  </>
                )}
                <section>
                  <div className="section-heading">
                    <h2>
                      常用文件夹{" "}
                      <span>{projects.length.toString().padStart(2, "0")}</span>
                    </h2>
                    <span className="section-note">
                      置顶优先 · 按本应用最近访问排列
                    </span>
                  </div>
                  {projects.length === 0 ? (
                    <div className="welcome">
                      <div className="welcome-copy">
                        <div className="welcome-label">
                          <Leaf size={15} /> 从这里，慢慢整理
                        </div>
                        <h2>
                          把第一个文件夹
                          <br />
                          带进你的工作空间。
                        </h2>
                        <p>
                          课程讲义、正在做的项目、常翻阅的资料，
                          <br />
                          保留它们的位置，也给思路留一个位置。
                        </p>
                        <button
                          className="primary"
                          disabled={quickBusy}
                          onClick={() => void quickAdd(false)}
                        >
                          <Plus size={17} />
                          自动添加第一个文件夹
                        </button>
                        <span className="safe-hint">
                          <ShieldCheck size={13} />
                          只读浏览，不移动或修改原始资料
                        </span>
                      </div>
                      <div className="welcome-visual" aria-hidden="true">
                        <div className="orbit orbit-one" />
                        <div className="orbit orbit-two" />
                        <div className="paper paper-back" />
                        <div className="paper paper-front">
                          <div />
                          <div />
                          <div />
                          <span>
                            <Check size={16} />
                          </span>
                        </div>
                        <div className="big-folder">
                          <div className="folder-tab" />
                          <Sun size={35} strokeWidth={1.2} />
                          <span>每一份积累，都算数。</span>
                        </div>
                        <span className="spark spark-one">✦</span>
                        <span className="spark spark-two">+</span>
                        <span className="visual-label">
                          <span /> 井井有条，自在生长
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="home-library">
                      {library(cardProjects, true)}
                      <button
                        className="text-button"
                        onClick={() => navigate("all")}
                      >
                        查看全部 {projects.length} 个资料文件夹{" "}
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  )}
                </section>
                {projects.some((p) => p.visitedAt) && (
                  <section className="recent-projects">
                    <div className="section-heading">
                      <h2>最近访问的条目</h2>
                      <span className="section-note">仅记录本应用内的访问</span>
                    </div>
                    <div className="recent-chips">
                      {projects
                        .filter((p) => p.visitedAt)
                        .sort((a, b) => b.visitedAt - a.visitedAt)
                        .slice(0, 5)
                        .map((p) => (
                          <button key={p.id} onClick={() => enterProject(p)}>
                            <Folder size={16} />
                            <strong>{p.name}</strong>
                            <span>{date(p.visitedAt)}</span>
                            <ChevronRight size={14} />
                          </button>
                        ))}
                    </div>
                  </section>
                )}
                <footer className="content-footer">
                  <ShieldCheck size={13} />
                  资料与管理数据只留在这台电脑<span>拾起日常，积累成光。</span>
                </footer>
              </>
            )}
            {["all", "courses", "projects", "other"].includes(view) && (
              <>
                {cardProjects.length ? (
                  library(cardProjects)
                ) : (
                  <div className="panel">
                    <Empty
                      title="先添加你常用的资料文件夹"
                      text="选中后就能直接浏览和搜索，无需移动原文件。"
                    >
                      <button
                        className="primary"
                        disabled={quickBusy}
                        onClick={() => void quickAdd(false)}
                      >
                        <FolderPlus size={17} />
                        自动添加文件夹
                      </button>
                    </Empty>
                  </div>
                )}
              </>
            )}
            {["project", "search", "favorites", "recent"].includes(view) && (
              <>
                {relatedProjects.length > 0 && (
                  <section className="related-folders">
                    <div className="section-heading">
                      <h2>相关资料文件夹</h2>
                      <span className="section-note">名称、路径或标签匹配</span>
                    </div>
                    {relatedProjects.map((p) => (
                      <div key={p.id}>
                        <Folder size={17} />
                        <button onClick={() => enterProject(p)} title={p.root}>
                          {p.name}
                        </button>
                        <span>{p.type}</span>
                        <button
                          className="text-button"
                          onClick={() =>
                            void run(() =>
                              api.fileAction(
                                { projectId: p.id, relative: "" },
                                "open",
                              ),
                            )
                          }
                        >
                          <ExternalLink size={13} />
                          打开原目录
                        </button>
                      </div>
                    ))}
                  </section>
                )}
                {view === "project" ? (
                  <>
                    <div className="folder-toolbar">
                      <div className="folder-breadcrumb">
                        <button
                          className="icon-button"
                          aria-label="返回上级"
                          disabled={!relative}
                          onClick={() => {
                            changeDirectory(
                              relative.split(/[\\/]/).slice(0, -1).join("\\"),
                            );
                            setOffset(0);
                            setSelected(null);
                          }}
                        >
                          <ArrowLeft size={17} />
                        </button>
                        <button
                          title={project?.root}
                          onClick={() => {
                            changeDirectory("");
                            setOffset(0);
                          }}
                        >
                          <Folder size={16} />
                          {project?.name}
                        </button>
                        {relative
                          .split(/[\\/]/)
                          .filter(Boolean)
                          .map((part, i, arr) => (
                            <span key={i}>
                              <ChevronRight size={13} />
                              <button
                                title={arr.slice(0, i + 1).join("\\")}
                                onClick={() => {
                                  changeDirectory(
                                    arr.slice(0, i + 1).join("\\"),
                                  );
                                  setOffset(0);
                                }}
                              >
                                {part}
                              </button>
                            </span>
                          ))}
                      </div>
                      <button className="text-button" onClick={searchNow}>
                        <Search size={15} />
                        搜索此项目（含子文件夹）
                      </button>
                    </div>
                    <div className="current-folder-tools">
                      <div className="library-search">
                        <Search size={15} />
                        <input
                          ref={currentSearchInput}
                          aria-label="筛选当前文件夹"
                          placeholder="筛选当前文件夹：名称、标签或备注…"
                          value={currentQuery}
                          onChange={(e) => {
                            setCurrentQuery(e.target.value);
                            setOffset(0);
                          }}
                        />
                        <kbd>Ctrl F</kbd>
                      </div>
                      <select
                        aria-label="当前文件夹类型筛选"
                        value={currentKind}
                        onChange={(e) => {
                          setCurrentKind(e.target.value);
                          setOffset(0);
                        }}
                      >
                        <option value="">所有类型</option>
                        {Object.keys(fileGroups).map((group) => (
                          <option value={`@${group}`} key={group}>
                            {group}
                          </option>
                        ))}
                      </select>
                      {(currentQuery || currentKind) && (
                        <button
                          className="text-button"
                          onClick={() => {
                            setCurrentQuery("");
                            setCurrentKind("");
                            setOffset(0);
                          }}
                        >
                          清除当前筛选
                        </button>
                      )}
                      <small>只看当前层，不含子文件夹</small>
                    </div>
                  </>
                ) : (
                  <div className="filters">
                    <span className="filter-label">
                      <SlidersHorizontal size={15} />
                      筛选
                    </span>
                    <select
                      aria-label="搜索范围"
                      value={scope}
                      onChange={(e) => {
                        setScope(e.target.value);
                        setOffset(0);
                      }}
                    >
                      <option value="">全部已添加项目</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          当前项目内 · {p.name}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="文件类型筛选"
                      value={kind}
                      onChange={(e) => {
                        setKind(e.target.value);
                        setOffset(0);
                      }}
                    >
                      <option value="">全部文件类型</option>
                      <optgroup label="常用类型">
                        {Object.keys(fileGroups).map((group) => (
                          <option value={`@${group}`} key={group}>
                            {group}
                          </option>
                        ))}
                      </optgroup>
                      {[
                        ...new Set([
                          ...files.kinds,
                          ...(kind && !kind.startsWith("@") ? [kind] : []),
                        ]),
                      ].map((k) => (
                        <option key={k} value={k}>
                          {k.toUpperCase()}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="标签筛选"
                      value={tag}
                      onChange={(e) => {
                        setTag(e.target.value);
                        setOffset(0);
                      }}
                    >
                      <option value="">全部标签</option>
                      {allTags.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={favorite}
                        onChange={(e) => {
                          setFavorite(e.target.checked);
                          setOffset(0);
                        }}
                      />
                      <Star size={14} />
                      仅收藏
                    </label>
                    {(query || kind || tag || favorite) && (
                      <button
                        className="text-button"
                        onClick={() => {
                          setQuery("");
                          setKind("");
                          setTag("");
                          setFavorite(false);
                          setOffset(0);
                        }}
                      >
                        清除条件
                      </button>
                    )}
                  </div>
                )}
                <div className="results-heading">
                  <span>
                    {busy ? (
                      <LoaderCircle size={14} className="spin" />
                    ) : (
                      <FileText size={14} />
                    )}
                    <b>{files.total.toLocaleString()}</b>
                    {view === "project" ? "个文件与文件夹" : "个文件"}
                    {view === "search" && (
                      <span className="scope-label">
                        {scope
                          ? "当前项目内搜索 · 含子文件夹"
                          : "全部已添加项目搜索 · 含子文件夹"}
                      </span>
                    )}
                    {view === "recent" && (
                      <span className="scope-label">
                        时间列显示本应用内打开时间
                      </span>
                    )}
                  </span>
                  <div>
                    <label className="sort-control">
                      <ArrowDownUp size={14} />
                      <select
                        aria-label="排序方式"
                        value={sort}
                        onChange={(e) => {
                          setSort(e.target.value);
                          setOffset(0);
                        }}
                      >
                        {view === "recent" && (
                          <option value="recent">最近打开</option>
                        )}
                        <option value="name">名称 A → Z</option>
                        <option value="name-desc">名称 Z → A</option>
                        <option value="modified">修改时间（最新）</option>
                        <option value="oldest">修改时间（最早）</option>
                        <option value="size">大小（最大）</option>
                        <option value="type">文件类型</option>
                      </select>
                    </label>
                    <button
                      className="icon-button"
                      title="刷新真实文件及索引"
                      aria-label="刷新文件"
                      onClick={() => {
                        setRefreshTick((v) => v + 1);
                        void run(
                          () =>
                            api.refresh(
                              view === "project" ? projectId : undefined,
                            ),
                          "已开始刷新索引",
                        );
                      }}
                    >
                      <RefreshCw size={16} className={indexing ? "spin" : ""} />
                    </button>
                  </div>
                </div>
                {indexing && view === "search" && (
                  <div className="notice">
                    <LoaderCircle size={16} className="spin" />
                    正在后台更新索引，已有缓存可先搜索，结果会持续更新。当前可检索{" "}
                    {fileCount.toLocaleString()} 个文件；不预估未知总量。
                  </div>
                )}
                {loadError ? (
                  <div className="panel">
                    <Empty title="暂时无法访问这个位置" text={loadError}>
                      <div className="button-row">
                        <button
                          className="secondary"
                          onClick={() => setRefreshTick((v) => v + 1)}
                        >
                          <RefreshCw size={16} />
                          重试
                        </button>
                        {project && (
                          <button
                            className="primary"
                            onClick={() => setEditor(project)}
                          >
                            重新关联路径
                          </button>
                        )}
                      </div>
                    </Empty>
                  </div>
                ) : busy && files.total === 0 ? (
                  <div className="panel loading">
                    <LoaderCircle size={27} className="spin" />
                    <p>正在读取本地文件…</p>
                  </div>
                ) : files.total > 0 ? (
                  <div className="panel table-panel">
                    {renderFileTable(files)}
                    <div className="pagination">
                      <span>
                        显示 {offset + 1}–{Math.min(offset + 150, files.total)}{" "}
                        / {files.total} · 点击名称打开，更多按钮查看详情
                      </span>
                      <button
                        className="secondary small"
                        disabled={offset === 0}
                        onClick={() => setOffset((v) => Math.max(0, v - 150))}
                      >
                        上一页
                      </button>
                      <button
                        className="secondary small"
                        disabled={offset + 150 >= files.total}
                        onClick={() => setOffset((v) => v + 150)}
                      >
                        下一页
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="panel">
                    <Empty
                      title={
                        view === "project"
                          ? currentQuery || currentKind
                            ? "当前文件夹没有匹配结果"
                            : "这个文件夹暂时是空的"
                          : view === "favorites"
                            ? "还没有收藏的文件"
                            : view === "recent"
                              ? "还没有通过本应用打开文件"
                              : "没有找到匹配的资料"
                      }
                      text={
                        view === "search"
                          ? "试试更短的关键词，或调整所属项目、文件类型和标签。文件变化后可手动刷新索引。"
                          : view === "project" && (currentQuery || currentKind)
                            ? "可以清除当前筛选，或使用“搜索此项目”查找子文件夹中的资料。"
                            : "原始资料保持原位。你可以添加文件夹，或在资料发生变化后手动刷新。"
                      }
                    />
                  </div>
                )}
                {view === "project" && project && (
                  <p className="folder-footnote" title={project.root}>
                    <ShieldCheck size={13} />
                    只读浏览<span>{project.root}</span>
                    <button
                      className="text-button"
                      onClick={() =>
                        void run(() =>
                          api.fileAction(
                            { projectId: project.id, relative: "" },
                            "open",
                          ),
                        )
                      }
                    >
                      <ExternalLink size={13} />
                      在资源管理器打开
                    </button>
                  </p>
                )}
              </>
            )}
            {view === "settings" && (
              <div className="settings-stack">
                <section className="panel settings-panel">
                  <div className="settings-title">
                    <span className="stat-symbol teal">
                      <HardDrive size={22} />
                    </span>
                    <div>
                      <h2>本地数据</h2>
                      <p>
                        分类、标签、备注、收藏与最近记录保存在下方配置文件。
                      </p>
                    </div>
                  </div>
                  <label className="field-label">工作台数据保存位置</label>
                  <code className="path-box">{snapshot.dataPath}</code>
                  <p className="micro-copy">
                    未保存的文件标签和备注另存为本机草稿；重新打开文件详情可继续编辑。导出配置仅包含已保存内容。
                  </p>
                  <label className="field-label">本机草稿保存位置</label>
                  <code className="path-box">{snapshot.draftPath}</code>
                  <div className="button-row">
                    <button
                      className="secondary"
                      onClick={() => void run(() => api.openDataFolder())}
                    >
                      <FolderOpen size={16} />
                      打开数据文件夹
                    </button>
                  </div>
                  <div className="notice">
                    <ShieldCheck size={17} />
                    不复制或修改原始资料。文件名索引缓存在数据文件夹的
                    index-cache 中，重启后可先搜索缓存，再由后台更新。
                  </div>
                </section>
                <section className="panel settings-panel">
                  <div className="settings-title">
                    <span className="stat-symbol blue">
                      <Download size={22} />
                    </span>
                    <div>
                      <h2>配置备份与恢复</h2>
                      <p>备份工作台的整理方式，原始资料仍需由你单独备份。</p>
                    </div>
                  </div>
                  <div className="backup-options">
                    <div>
                      <h3>导出工作台配置</h3>
                      <p>
                        包含已关联路径、分类、标签、备注、收藏、进度和本应用最近记录。不包含资料文件。
                      </p>
                      <button
                        className="secondary"
                        onClick={() =>
                          void run(async () => {
                            const p = await api.exportConfig();
                            if (p) notify(`配置已导出：${p}`);
                          })
                        }
                      >
                        <Download size={16} />
                        导出 JSON 配置
                      </button>
                    </div>
                    <div>
                      <h3>导入工作台配置</h3>
                      <p>
                        确认后替换当前管理数据，并只读索引导入的路径。原配置与未保存草稿分别备份；原草稿和本次会话的批量撤销记录随后清空。
                      </p>
                      <button
                        className="secondary"
                        onClick={() =>
                          void run(async () => {
                            if (await api.importConfig()) {
                              history.current.clear();
                              libraryStates.current = {};
                              setNavigationRevision((n) => n + 1);
                              resetFilters();
                              notify("配置已导入，正在重新建立索引");
                            }
                          })
                        }
                      >
                        <Upload size={16} />
                        导入并替换管理数据
                      </button>
                    </div>
                  </div>
                </section>
                <section className="panel settings-panel">
                  <div className="settings-title">
                    <span className="stat-symbol lilac">
                      <RefreshCw size={22} />
                    </span>
                    <div>
                      <h2>文件索引</h2>
                      <p>
                        只索引主动添加的目录；不跟随链接和联接点。下面展示实际发现和处理的数量。
                      </p>
                    </div>
                    <button
                      className="secondary"
                      onClick={() =>
                        void run(() => api.refresh(), "已开始刷新全部索引")
                      }
                    >
                      <RefreshCw size={15} />
                      刷新全部
                    </button>
                  </div>
                  <div className="button-row">
                    <span className="micro-copy">
                      文件搜索：{snapshot.indexer?.phase || "准备中"}
                      {snapshot.indexer?.lastRecoveredAt
                        ? ` · 上次恢复 ${new Date(snapshot.indexer.lastRecoveredAt).toLocaleTimeString("zh-CN", { hour12: false })}`
                        : ""}
                    </span>
                    <button
                      className="secondary small"
                      disabled={snapshot.indexer?.phase === "启动中"}
                      onClick={restartIndex}
                    >
                      恢复文件搜索
                    </button>
                  </div>
                  {snapshot.indexer?.lastError && (
                    <p className="micro-copy">
                      异常原因：{snapshot.indexer.lastError}
                    </p>
                  )}
                  <div className="notice">
                    <RefreshCw size={17} />
                    <div>
                      自动更新已启用：每{" "}
                      {snapshot.autoIndex?.intervalSeconds || 15}{" "}
                      秒分批检查已索引目录，每批最多{" "}
                      {snapshot.autoIndex?.batchLimit || 64}{" "}
                      个；发现新增、移除或重命名后更新对应条目。目录很多时可能延迟，点击刷新可立即重建。
                      {snapshot.autoIndex?.lastCheckedAt ? (
                        <p className="micro-copy">
                          上次检查{" "}
                          {new Date(
                            snapshot.autoIndex.lastCheckedAt,
                          ).toLocaleTimeString("zh-CN", { hour12: false })}{" "}
                          · 实际检查 {snapshot.autoIndex.checked} 个目录 ·
                          当前可检查 {snapshot.autoIndex.knownDirectories}{" "}
                          个目录
                        </p>
                      ) : (
                        <p className="micro-copy">
                          首次索引完成后开始自动检查。
                        </p>
                      )}
                      {snapshot.autoIndex?.lastError && (
                        <p className="micro-copy">
                          {snapshot.autoIndex.lastError}
                        </p>
                      )}
                    </div>
                  </div>
                  {projects.length ? (
                    projects.map((p) => (
                      <div className="index-row" key={p.id}>
                        <Folder size={18} />
                        <div>
                          <b>{p.name}</b>
                          <span title={statuses[p.id]?.current || p.root}>
                            {statuses[p.id]?.message ||
                              statuses[p.id]?.current ||
                              p.root}
                          </span>
                        </div>
                        <div className="index-count">
                          <b>
                            {statuses[p.id]?.phase === "扫描中" && (
                              <LoaderCircle size={13} className="spin" />
                            )}
                            {statuses[p.id]?.phase || "待索引"}
                          </b>
                          <span>
                            {statuses[p.id]?.files || 0} 文件 ·{" "}
                            {statuses[p.id]?.folders || 0} 文件夹 · 跳过{" "}
                            {statuses[p.id]?.skipped || 0} 链接 ·{" "}
                            {statuses[p.id]?.errors || 0} 处无法访问
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="muted">
                      添加第一个文件夹后，这里会显示实际索引进度。
                    </p>
                  )}
                </section>
                <div className="privacy-footer">
                  <ShieldCheck size={22} />
                  <div>
                    <b>安静工作，资料不出电脑。</b>
                    <p>
                      无需登录，无云同步、在线 AI
                      或使用统计。最近使用仅记录本应用成功打开的文件。
                    </p>
                  </div>
                  <span>拾光工作台 1.9.0</span>
                </div>
              </div>
            )}
          </main>
          {selected ? (
            <FileDetails
              key={fileKey(selected)}
              file={selected}
              meta={activeFileMeta}
              project={projects.find((p) => p.id === selected.projectId)}
              close={() => setSelected(null)}
              writeDraft={(value) => writeDraft(selected, value)}
              save={async (m) =>
                !!(await run(async () => {
                  await api.setMeta(selected, { tags: m.tags, note: m.note });
                  await readSnapshot();
                  return true;
                }, "标签与备注已保存"))
              }
              open={() => openFile(selected)}
              relink={() =>
                void run(async () => {
                  if (await api.relinkFile(selected)) {
                    setSelected(null);
                    setRefreshTick((v) => v + 1);
                    notify("文件已重新关联，标签、备注与收藏已保留");
                  }
                })
              }
              action={(a) =>
                void run(
                  () => api.fileAction(selected, a),
                  a === "copy" ? "文件路径已复制" : undefined,
                )
              }
            />
          ) : view === "project" && project && showProjectDetails ? (
            <aside className="details project-details">
              <div className="details-heading">
                <h2>条目详情</h2>
                <button
                  className="icon-button"
                  aria-label="关闭项目详情"
                  onClick={() => setShowProjectDetails(false)}
                >
                  <PanelRightClose size={18} />
                </button>
              </div>
              <span className="detail-symbol">
                <Folder size={30} />
              </span>
              <h3>{project.name}</h3>
              <span className={`status status-${project.status}`}>
                {project.status}
              </span>
              <p className="detail-description">
                {project.description || "暂无说明"}
              </p>
              <div className="tag-list">
                {project.tags.map((t) => (
                  <span key={t} className="tag">
                    # {t}
                  </span>
                ))}
              </div>
              <div className="detail-section">
                {hasProgress(project) && (
                  <>
                    <label>
                      当前进度 <b>{project.progress}%</b>
                    </label>
                    <div className="progress-track">
                      <i style={{ width: `${project.progress}%` }} />
                    </div>
                    <h4>下一步要做的事</h4>
                    <p className="next-note">
                      {project.next || "还没有安排下一步。"}
                    </p>
                  </>
                )}
                <button
                  className="secondary full"
                  onClick={() => setEditor(project)}
                >
                  <Pencil size={15} />
                  编辑分类、标签与可选进度
                </button>
              </div>
              <div className="detail-section">
                <h4>关联文件夹</h4>
                <p className="detail-path">{project.root}</p>
                <button
                  className="text-button"
                  onClick={() => setEditor(project)}
                >
                  <FolderOpen size={14} />
                  重新关联路径
                </button>
                <p className="micro-copy">
                  重新关联后，文件标签与备注按相对路径保留。
                </p>
              </div>
              <div className="detail-section">
                <h4>索引状态 · {statuses[project.id]?.phase || "准备中"}</h4>
                <p className="micro-copy">
                  {statuses[project.id]?.files || 0} 个文件 ·{" "}
                  {statuses[project.id]?.folders || 0} 个文件夹
                </p>
                {statuses[project.id]?.message && (
                  <p className="error-text">{statuses[project.id].message}</p>
                )}
              </div>
              <button
                className="danger-link"
                onClick={() =>
                  void run(async () => {
                    if (await api.removeProject(project.id)) {
                      navigate("home");
                      notify("已移除管理记录，原文件夹保持原样");
                    }
                  })
                }
              >
                移除工作台管理条目
              </button>
              <p className="micro-copy">仅移除本应用记录，原文件不会删除。</p>
            </aside>
          ) : null}
        </div>
      </div>
      {helpOpen && (
        <Modal
          title="拾光工作台怎么用"
          subtitle="先加入一个资料目录，再从找文件和记录下一步开始。"
          close={closeHelp}
        >
          <HelpGuide
            count={projects.length}
            close={closeHelp}
            add={() => {
              closeHelp();
              setTimeout(() => void quickAdd(false), 0);
            }}
            search={() => {
              closeHelp();
              setTimeout(() => {
                searchInput.current?.focus();
                searchInput.current?.select();
              }, 0);
            }}
            backup={() => {
              closeHelp();
              setTimeout(() => {
                navigate("settings");
                document.querySelector(".content")?.scrollTo({ top: 0 });
              }, 0);
            }}
          />
        </Modal>
      )}
      {quickResult && (
        <Modal
          title="文件夹添加结果"
          subtitle="已添加的目录已经保存，下次打开工作台可直接管理；索引会在后台建立。"
          close={closeQuickResult}
        >
          <div className="quick-summary">
            <span>
              <CheckCircle2 size={17} />
              <b>{quickResult.added.length}</b>个已添加
            </span>
            <span>
              <Folder size={17} />
              <b>{quickResult.existing.length}</b>个已存在
            </span>
            <span>
              <AlertCircle size={17} />
              <b>{quickResult.failed.length}</b>个未添加
            </span>
          </div>
          <div className="quick-result-list">
            {[
              ...quickResult.added.map((p) => ({ p, added: true })),
              ...quickResult.existing.map((p) => ({ p, added: false })),
            ].map(({ p, added }) => (
              <div className="quick-result-row" key={p.id}>
                <Folder size={20} />
                <div>
                  <b>{p.name}</b>
                  <span title={p.root}>{p.root}</span>
                  <small>
                    {p.type} ·{" "}
                    {added
                      ? "已保存，可直接管理"
                      : "已有条目，未重复添加或修改"}
                  </small>
                </div>
                <button
                  className="secondary small"
                  onClick={() => {
                    closeQuickResult();
                    enterProject(p);
                  }}
                >
                  打开管理
                </button>
              </div>
            ))}
            {quickResult.failed.map((f, i) => (
              <div className="quick-result-row failed" key={i}>
                <AlertCircle size={19} />
                <div>
                  <b title={f.path}>{f.path}</b>
                  <small>{f.reason}</small>
                </div>
              </div>
            ))}
          </div>
          <div className="modal-footer">
            <span>
              <ShieldCheck size={13} />
              仅关联目录，不移动原文件
            </span>
            <button className="primary" onClick={closeQuickResult}>
              完成
            </button>
          </div>
        </Modal>
      )}
      {editor && (
        <ProjectEditor
          project={editor === "new" ? undefined : editor}
          defaultType={
            view === "courses" ? "课程" : view === "other" ? "其他" : "项目"
          }
          close={closeEditor}
          saved={(p) => {
            closeEditor();
            notify("条目已保存");
            enterProject(p);
          }}
          notify={notify}
        />
      )}
      {toast && (
        <div role="status" className={`toast ${toast.error ? "error" : ""}`}>
          {toast.error ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <span>{toast.text}</span>
          <button
            className="icon-button"
            aria-label="关闭通知"
            onClick={() => setToast(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
function ProjectEditor({
  project,
  defaultType,
  close,
  saved,
  notify,
}: {
  project?: Project;
  defaultType: ProjectType;
  close: () => void;
  saved: (p: Project) => void;
  notify: (s: string, error?: boolean) => void;
}) {
  const [form, setForm] = useState<ProjectInput>(
    project || {
      name: "",
      type: defaultType,
      tags: [],
      description: "",
      status: "未开始",
      next: "",
      progress: 0,
      pinned: false,
    },
  );
  const [tagText, setTagText] = useState(project?.tags.join("，") || ""),
    [root, setRoot] = useState(project?.root || ""),
    [token, setToken] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const update = <K extends keyof ProjectInput>(
    key: K,
    value: ProjectInput[K],
  ) => setForm((f) => ({ ...f, [key]: value }));
  const choose = async () => {
    try {
      const value = await api.chooseFolder();
      if (value) {
        setRoot(value.path);
        setToken(value.token);
        if (!form.name)
          update(
            "name",
            value.path.split(/[\\/]/).filter(Boolean).pop() || "新条目",
          );
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Modal
      title={project ? "编辑课程或项目" : "添加一个文件夹"}
      subtitle="关联电脑中已有的资料，只读浏览，原始文件保持原位。"
      close={close}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const p = await api.saveProject(
              { ...form, tags: splitTags(tagText) },
              project?.id,
              token || undefined,
            );
            saved(p);
          } catch (e) {
            setError(
              (e as Error).message.replace(
                /^Error invoking remote method '[^']+': Error: /,
                "",
              ),
            );
            notify("保存未完成，请检查表单提示", true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="field-label">
          关联文件夹 <em>*</em>
        </label>
        <div className="folder-picker">
          <Folder size={20} />
          <span title={root}>{root || "选择一个课程或项目文件夹"}</span>
          <button
            type="button"
            className="secondary small"
            onClick={() => void choose()}
          >
            {root ? "重新选择" : "选择文件夹"}
          </button>
        </div>
        <div className="form-grid">
          <label>
            名称 <em>*</em>
            <input
              aria-label="条目名称"
              required
              maxLength={100}
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="例如：数字电子技术"
            />
          </label>
          <label>
            类型
            <select
              aria-label="条目类型"
              value={form.type}
              onChange={(e) => update("type", e.target.value as ProjectType)}
            >
              {["课程", "项目", "其他"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="form-field">
          自定义标签
          <input
            aria-label="条目标签"
            maxLength={1000}
            value={tagText}
            onChange={(e) => setTagText(e.target.value)}
            placeholder="用逗号分隔，例如：大三，专业课，常用"
          />
        </label>
        <label className="form-field">
          简短说明
          <textarea
            aria-label="条目说明"
            rows={2}
            maxLength={2000}
            value={form.description}
            onChange={(e) => update("description", e.target.value)}
            placeholder="记录这个文件夹的用途…"
          />
        </label>
        <div className="form-grid">
          <label>
            当前状态
            <select
              aria-label="项目状态"
              value={form.status}
              onChange={(e) => update("status", e.target.value as Status)}
            >
              {["未开始", "进行中", "已完成", "已归档"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            手动进度（0–100%）
            <input
              aria-label="项目进度"
              type="number"
              min={0}
              max={100}
              value={form.progress}
              onChange={(e) => update("progress", Number(e.target.value))}
            />
          </label>
        </div>
        <label className="form-field">
          下一步事项
          <textarea
            aria-label="下一步事项"
            rows={2}
            maxLength={2000}
            value={form.next}
            onChange={(e) => update("next", e.target.value)}
            placeholder="下次打开这里，先做哪一件事？"
          />
        </label>
        <label className="check-label">
          <input
            type="checkbox"
            checked={form.pinned}
            onChange={(e) => update("pinned", e.target.checked)}
          />
          <Pin size={14} />
          置顶到侧栏和列表前方
        </label>
        {project && token && (
          <div className="notice">
            重新关联只更新资料根路径，原有文件标签、备注和收藏按相对路径保留。
          </div>
        )}
        {error && (
          <p role="alert" className="form-error">
            <AlertCircle size={16} />
            {error}
          </p>
        )}
        <div className="modal-footer">
          <span>
            <ShieldCheck size={13} />
            只保存管理信息
          </span>
          <button type="button" className="secondary" onClick={close}>
            取消
          </button>
          <button className="primary" type="submit" disabled={busy || !root}>
            {busy ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <Check size={16} />
            )}
            保存{project ? "更改" : "并添加"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function FileDetails({
  file,
  meta,
  project,
  close,
  save,
  open,
  action,
  relink,
  writeDraft,
}: {
  file: FileRow;
  meta: FileMeta;
  project?: Project;
  close: () => void;
  save: (m: FileMeta) => Promise<boolean>;
  open: () => void;
  action: (a: "copy" | "reveal") => void;
  relink: () => void;
  writeDraft: (value: FileDraft | null) => Promise<void>;
}) {
  const [tagText, setTagText] = useState(meta.tags.join("，")),
    [note, setNote] = useState(meta.note),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [loadingDraft, setLoadingDraft] = useState(true),
    [draftStatus, setDraftStatus] = useState("");
  const revision = useRef(0),
    mounted = useRef(true);
  const latest = useRef({ tagText: meta.tags.join("，"), note: meta.note });
  useEffect(() => {
    mounted.current = true;
    void api
      .readDraft(file)
      .then((draft) => {
        if (!mounted.current) return;
        if (
          draft &&
          (draft.note !== meta.note ||
            JSON.stringify(splitTags(draft.tagText)) !==
              JSON.stringify(meta.tags))
        ) {
          latest.current = draft;
          setTagText(draft.tagText);
          setNote(draft.note);
          setDirty(true);
          setDraftStatus("已恢复本机草稿，点击保存后用于搜索与筛选。");
        }
      })
      .catch(() => {
        if (mounted.current)
          setDraftStatus("读取草稿失败，请手动保存标签与备注。");
      })
      .finally(() => {
        if (mounted.current) setLoadingDraft(false);
      });
    return () => {
      mounted.current = false;
    };
  }, []);
  const changeDraft = (patch: Partial<{ tagText: string; note: string }>) => {
    const value = { ...latest.current, ...patch };
    latest.current = value;
    setTagText(value.tagText);
    setNote(value.note);
    setDirty(true);
    const current = ++revision.current;
    setDraftStatus("正在保护本机草稿…");
    void writeDraft({ ...value, updatedAt: Date.now() })
      .then(() => {
        if (mounted.current && revision.current === current)
          setDraftStatus("本机草稿已保护，点击保存后用于搜索与筛选。");
      })
      .catch(() => {
        if (mounted.current && revision.current === current)
          setDraftStatus(
            "草稿写入失败，请先手动保存标签与备注，再检查数据目录。",
          );
      });
  };
  useEffect(() => {
    if (!dirty && !loadingDraft) {
      latest.current = { tagText: meta.tags.join("，"), note: meta.note };
      setTagText(meta.tags.join("，"));
      setNote(meta.note);
    }
  }, [meta.tags.join(","), meta.note, dirty, loadingDraft]);
  return (
    <aside className="details">
      <div className="details-heading">
        <h2>文件详情</h2>
        <button
          className="icon-button"
          aria-label="关闭文件详情"
          onClick={close}
        >
          <PanelRightClose size={18} />
        </button>
      </div>
      <div className="detail-file-icon">
        <FileIcon file={file} />
      </div>
      <h3 className="detail-filename">{file.name}</h3>
      <p className="micro-copy">
        {project?.name} · {file.kind.toUpperCase()}
        {!file.directory && !file.missing && ` · ${size(file.size)}`}
      </p>
      {(file.missing || file.blocked) && (
        <div className="notice warning">
          {file.problem || "链接或联接点未跟随，不可打开。"}
        </div>
      )}
      <div className="detail-actions">
        {file.missing && (
          <button className="secondary full" onClick={relink}>
            <FolderOpen size={15} />
            重新关联文件
          </button>
        )}
        <button
          className="primary full"
          disabled={file.missing || file.blocked}
          onClick={open}
        >
          <ExternalLink size={16} />
          {file.directory ? "进入文件夹" : "用默认程序打开"}
        </button>
        <div>
          <button
            className="secondary"
            disabled={file.missing || file.blocked}
            onClick={() => action("reveal")}
          >
            <FolderOpen size={15} />
            所在位置
          </button>
          <button
            className="secondary"
            disabled={file.missing || file.blocked}
            onClick={() => action("copy")}
          >
            <Copy size={15} />
            复制路径
          </button>
        </div>
      </div>
      <div className="detail-section">
        <h4>完整路径</h4>
        <p className="detail-path">{file.path}</p>
        <h4>修改时间</h4>
        <p className="micro-copy">
          {file.modified
            ? new Date(file.modified).toLocaleString("zh-CN", { hour12: false })
            : "不可用"}
        </p>
      </div>
      {!file.directory && !file.blocked && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const savedRevision = revision.current;
            try {
              if (
                await save({
                  tags: splitTags(tagText),
                  note,
                  favorite: meta.favorite,
                })
              ) {
                if (savedRevision === revision.current) {
                  setDirty(false);
                  setDraftStatus("标签与备注已保存。");
                }
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="form-field">
            <span>
              <Tag size={14} />
              文件标签
            </span>
            <input
              aria-label="文件标签"
              maxLength={1000}
              disabled={loadingDraft}
              value={tagText}
              onChange={(e) => {
                changeDraft({ tagText: e.target.value });
              }}
              placeholder="用逗号分隔标签"
            />
          </label>
          <label className="form-field">
            应用内备注
            <textarea
              aria-label="文件备注"
              rows={6}
              maxLength={10000}
              disabled={loadingDraft}
              value={note}
              onChange={(e) => {
                changeDraft({ note: e.target.value });
              }}
              placeholder="写下重点、用途或阅读进度…"
            />
          </label>
          <button
            className="secondary full"
            disabled={busy || loadingDraft}
            type="submit"
          >
            {busy ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <Check size={15} />
            )}
            保存标签与备注{dirty ? "（未保存）" : ""}
          </button>
          <p className="micro-copy" role="status">
            {loadingDraft ? "正在读取本机草稿…" : draftStatus}
          </p>
          {dirty && (
            <button
              type="button"
              className="text-button"
              disabled={busy || loadingDraft}
              onClick={async () => {
                if (
                  !window.confirm(
                    "放弃这份未保存草稿，恢复已保存的标签与备注？原文件不受影响。",
                  )
                )
                  return;
                const discardedRevision = ++revision.current;
                setBusy(true);
                try {
                  await writeDraft(null);
                  if (revision.current === discardedRevision) {
                    setDirty(false);
                    setDraftStatus("已恢复保存内容。");
                  }
                } catch {
                  setDraftStatus("草稿未能清除，请检查数据目录。");
                } finally {
                  setBusy(false);
                }
              }}
            >
              放弃草稿，恢复保存内容
            </button>
          )}
          <p className="micro-copy">只保存在工作台数据中，不会写入原文件。</p>
        </form>
      )}
      <div className="details-tip">
        <CircleHelp size={15} />
        <span>
          文件移动或删除后，收藏与备注仍会保留。请在条目详情中重新关联根目录。
        </span>
      </div>
    </aside>
  );
}
