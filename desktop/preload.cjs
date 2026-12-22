/** What pages can ask the desktop app for. See src/ui/desktop.ts for the other side. */
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const mark = () => document.documentElement.classList.add("desktop", `desktop-${process.platform}`);
if (document.documentElement) mark();
else addEventListener("DOMContentLoaded", mark, { once: true });

contextBridge.exposeInMainWorld("crowdDesktop", {
  go: (where) => ipcRenderer.invoke("crowd:go", where),
  status: (status) => ipcRenderer.send("crowd:status", status),
  notify: (note) => ipcRenderer.send("crowd:notify", note),
  connect: (code) => ipcRenderer.invoke("crowd:connect", code),
  onOpen: (listener) => {
    const handler = (_event, path) => listener(path);
    ipcRenderer.on("crowd:open", handler);
    return () => ipcRenderer.off("crowd:open", handler);
  },
});
