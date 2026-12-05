import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const standaloneSrc = path.join(rootDir, ".next", "standalone");
const staticSrc = path.join(rootDir, ".next", "static");
const publicSrc = path.join(rootDir, "public");
const envLocalSrc = path.join(rootDir, ".env.local");
const targetDir = path.join(rootDir, "desktop-dist", "app-server");

if (!fs.existsSync(path.join(standaloneSrc, "server.js"))) {
  throw new Error("Missing .next/standalone/server.js. Run `npm run build` first.");
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.mkdirSync(targetDir, { recursive: true });

// Copy Next.js standalone bundle (dereference symlinks for Windows zip/builder safety)
fs.cpSync(standaloneSrc, targetDir, { recursive: true, dereference: true });

// Copy static assets and public folder required by standalone server.js
if (fs.existsSync(staticSrc)) {
  const staticDest = path.join(targetDir, ".next", "static");
  fs.mkdirSync(staticDest, { recursive: true });
  fs.cpSync(staticSrc, staticDest, { recursive: true, dereference: true });
}

if (fs.existsSync(publicSrc)) {
  fs.cpSync(publicSrc, path.join(targetDir, "public"), { recursive: true, dereference: true });
}

if (fs.existsSync(envLocalSrc)) {
  fs.copyFileSync(envLocalSrc, path.join(targetDir, ".env.local"));
}

console.log(`Prepared EdgeLog desktop server bundle at ${targetDir}`);
