import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import pngToIco from "png-to-ico";

const rootDir = process.cwd();
const svgPath = path.join(rootDir, "public", "icons", "icon-512.svg");
const pngPath = path.join(rootDir, "electron", "icon.png");
const icoPath = path.join(rootDir, "electron", "icon.ico");
const tempScriptPath = path.join(rootDir, "electron", "_render_icon.cjs");

const electronExe = path.join(rootDir, "node_modules", "electron", "dist", "electron.exe");
if (!fs.existsSync(electronExe)) {
  throw new Error("Electron binary not found. Run node_modules/electron/install.js first.");
}

const svgContent = fs.readFileSync(svgPath, "utf8");
const dataUri = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html>
<body style="margin:0;padding:0;background:transparent;overflow:hidden;width:256px;height:256px;">
  <div style="width:256px;height:256px;">${svgContent.replace('width="512" height="512"', 'width="256" height="256"')}</div>
</body>
</html>`)}`;

fs.writeFileSync(
  tempScriptPath,
  `const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 256,
    height: 256,
    useContentSize: true,
    show: false,
    transparent: true,
    frame: false,
    webPreferences: { offscreen: true },
  });
  await win.loadURL(${JSON.stringify(dataUri)});
  await new Promise((r) => setTimeout(r, 250));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(${JSON.stringify(pngPath)}, img.toPNG());
  app.exit(0);
});
`
);

try {
  const res = spawnSync(electronExe, [tempScriptPath], { stdio: "inherit" });
  if (res.status !== 0 || !fs.existsSync(pngPath)) {
    throw new Error(`Icon render failed with status ${res.status}`);
  }
  const icoBuffer = await pngToIco(pngPath);
  fs.writeFileSync(icoPath, icoBuffer);
  console.log(`Generated ${icoPath} cleanly (${icoBuffer.byteLength} bytes).`);
} finally {
  fs.rmSync(tempScriptPath, { force: true });
}
