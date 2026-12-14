"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("meuDiaDesktop", {
  isDesktop: true,
  onOpenQuickCapture: (callback) => {
    if (typeof callback !== "function") return () => {};
    const handler = () => callback();
    ipcRenderer.on("desktop:open-quick-capture", handler);
    return () => ipcRenderer.removeListener("desktop:open-quick-capture", handler);
  }
});
