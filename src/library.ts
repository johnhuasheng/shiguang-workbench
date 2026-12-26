import type { Project, FileRow } from "./types";
export const fileGroups: Record<string, string[]> = {
  文档: [
    "pdf",
    "doc",
    "docx",
    "ppt",
    "pptx",
    "txt",
    "md",
    "rtf",
    "odt",
    "epub",
  ],
  PDF: ["pdf"],
  表格: ["xls", "xlsx", "csv", "tsv", "ods"],
  图片: [
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "bmp",
    "svg",
    "heic",
    "tif",
    "tiff",
  ],
  视频: ["mp4", "mkv", "avi", "mov", "wmv", "webm", "flv", "m4v"],
  音频: ["mp3", "wav", "flac", "m4a", "aac", "ogg"],
  代码: [
    "js",
    "jsx",
    "ts",
    "tsx",
    "py",
    "c",
    "cpp",
    "h",
    "hpp",
    "java",
    "html",
    "css",
    "json",
    "vue",
    "ino",
    "rs",
    "go",
    "sql",
  ],
  压缩包: ["zip", "rar", "7z", "tar", "gz", "bz2"],
};
export function matchesText(text: string, query: string) {
  const haystack = text.toLocaleLowerCase();
  return query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}
export function matchesProject(p: Project, query: string) {
  return matchesText(
    `${p.name}\n${p.root}\n${p.tags.join(" ")}\n${p.description}`,
    query,
  );
}
export function hasProgress(p: Pick<Project, "progress" | "next" | "status">) {
  return (
    p.progress > 0 ||
    !!p.next.trim() ||
    p.status === "进行中" ||
    p.status === "已完成"
  );
}
export function matchesKind(file: Pick<FileRow, "kind">, kind: string) {
  return (
    !kind ||
    (kind.startsWith("@")
      ? !!fileGroups[kind.slice(1)]?.includes(file.kind)
      : file.kind === kind)
  );
}
