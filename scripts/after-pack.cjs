const fs = require("node:fs");
const path = require("node:path");

/**
 * Copies the prepared Next.js standalone server (including node_modules, .next, public, .env.local)
 * into resources/app-server without electron-builder stripping dotfiles or node_modules.
 */
exports.default = async function afterPack(context) {
  const projectDir = context.packager.projectDir;
  const srcDir = path.join(projectDir, "desktop-dist", "app-server");
  const destDir = path.join(context.appOutDir, "resources", "app-server");

  if (!fs.existsSync(path.join(srcDir, "server.js"))) {
    throw new Error(`afterPack: missing ${srcDir}\\server.js`);
  }

  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  fs.cpSync(srcDir, destDir, { recursive: true, dereference: true });
  console.log(`  • afterPack copied standalone server (with node_modules) -> ${destDir}`);
};
