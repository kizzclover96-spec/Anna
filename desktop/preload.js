// preload.js
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("annaAPI", {
  getKnowledge: () => ipcRenderer.invoke("anna:get-knowledge"),
  saveKnowledge: (entry) => ipcRenderer.invoke("anna:save-knowledge", entry),
  setIgnoreMouse: (ignore) => ipcRenderer.send("anna:set-ignore-mouse", ignore),
  onSelection: (callback) => ipcRenderer.on("anna:selection", (_e, payload) => callback(payload)),
  onToggleVisibility: (callback) => ipcRenderer.on("anna:toggle-visibility", () => callback()),
  onShow: (callback) => ipcRenderer.on("anna:show", () => callback()),
});
