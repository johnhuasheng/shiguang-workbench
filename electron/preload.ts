import { contextBridge, ipcRenderer } from "electron";
import type { Bridge } from "../src/types";
// Deliberately expose specific operations, never fs, shell, ipcRenderer or arbitrary channel names.
const api: Bridge = {
  snapshot: () => ipcRenderer.invoke("snapshot"),
  chooseFolder: () => ipcRenderer.invoke("chooseFolder"),
  quickAddFolders: (type, multiple) =>
    ipcRenderer.invoke("quickAddFolders", type, multiple),
  updateProjects: (ids, patch) =>
    ipcRenderer.invoke("updateProjects", ids, patch),
  undoProjectBatch: (token) => ipcRenderer.invoke("undoProjectBatch", token),
  discardProjectBatchUndo: (token) =>
    ipcRenderer.invoke("discardProjectBatchUndo", token),
  saveProject: (data, id, token) =>
    ipcRenderer.invoke("saveProject", data, id, token),
  removeProject: (id) => ipcRenderer.invoke("removeProject", id),
  visit: (id) => ipcRenderer.invoke("visit", id),
  browse: (id, relative, sort, offset, filter) =>
    ipcRenderer.invoke("browse", id, relative, sort, offset, filter),
  search: (request) => ipcRenderer.invoke("search", request),
  special: (mode, request) => ipcRenderer.invoke("special", mode, request),
  setMeta: (ref, meta) => ipcRenderer.invoke("setMeta", ref, meta),
  readDraft: (ref) => ipcRenderer.invoke("readDraft", ref),
  writeDraft: (ref, draft) => ipcRenderer.invoke("writeDraft", ref, draft),
  onPrepareClose: (listener) => {
    const fn = () => listener();
    ipcRenderer.on("prepare-close", fn);
    return () => ipcRenderer.removeListener("prepare-close", fn);
  },
  finishClose: () => ipcRenderer.invoke("finishClose"),
  fileAction: (ref, action) => ipcRenderer.invoke("fileAction", ref, action),
  relinkFile: (ref) => ipcRenderer.invoke("relinkFile", ref),
  refresh: (id) => ipcRenderer.invoke("refresh", id),
  restartIndexer: () => ipcRenderer.invoke("restartIndexer"),
  exportConfig: () => ipcRenderer.invoke("exportConfig"),
  importConfig: () => ipcRenderer.invoke("importConfig"),
  openDataFolder: () => ipcRenderer.invoke("openDataFolder"),
  onChange: (listener) => {
    const fn = () => listener();
    ipcRenderer.on("changed", fn);
    return () => ipcRenderer.removeListener("changed", fn);
  },
};
contextBridge.exposeInMainWorld("workbench", api);
