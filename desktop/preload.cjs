// Bridge for the workspace page. Shape: VieDesktopBridge in src/control-plane/setup-types.ts.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const versionArg = process.argv.find((arg) => arg.startsWith("--vie-version="));

function markDesktop() {
  document.documentElement.classList.add("vie-desktop", `vie-${process.platform}`);
}
if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", markDesktop);
else markDesktop();

contextBridge.exposeInMainWorld("vie", {
  isDesktop: true,
  platform: process.platform,
  version: versionArg ? versionArg.slice("--vie-version=".length) : "0.0.0",
  pickFolder: () => ipcRenderer.invoke("vie:pickFolder"),
  revealPath: (target) => ipcRenderer.invoke("vie:revealPath", target),
  openExternal: (url) => ipcRenderer.invoke("vie:openExternal", url),
});
