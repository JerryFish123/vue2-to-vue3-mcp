import fs from "node:fs";
import path from "node:path";

const SKIP_DIR_NAMES = new Set([
  "node_modules",
  "dist",
  ".git",
  ".vue2-vue3-mcp",
  ".DS_Store",
]);

/** Vue2 锁文件会钉死 element-ui/vuex3 等，导致 Vue3 产物 npm install 异常 / 找不到 vite */
const SKIP_FILE_NAMES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "npm-shrinkwrap.json",
  "bun.lockb",
  "bun.lock",
]);

function shouldSkipDir(name: string): boolean {
  return SKIP_DIR_NAMES.has(name);
}

function shouldSkipFile(name: string): boolean {
  return SKIP_FILE_NAMES.has(name);
}

/** Copy Vue project tree; skip heavy/generated dirs and lockfiles. Overwrites target if exists. */
export function copyProject(sourceRoot: string, targetRoot: string): {
  sourceRoot: string;
  targetRoot: string;
  copiedFiles: number;
} {
  const src = path.resolve(sourceRoot);
  const dst = path.resolve(targetRoot);
  if (!fs.existsSync(src)) {
    throw Object.assign(new Error(`Source not found: ${src}`), {
      code: "SOURCE_MISSING",
    });
  }
  if (src === dst) {
    throw Object.assign(new Error("sourceRoot and targetRoot must differ"), {
      code: "SAME_PATH",
    });
  }

  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });

  let copiedFiles = 0;

  function walk(fromDir: string, toDir: string): void {
    fs.mkdirSync(toDir, { recursive: true });
    for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue;
        walk(path.join(fromDir, entry.name), path.join(toDir, entry.name));
      } else if (entry.isFile()) {
        if (shouldSkipFile(entry.name)) continue;
        const from = path.join(fromDir, entry.name);
        const to = path.join(toDir, entry.name);
        fs.copyFileSync(from, to);
        copiedFiles += 1;
      }
    }
  }

  walk(src, dst);
  return { sourceRoot: src, targetRoot: dst, copiedFiles };
}

/** Collect convertible source files under src/ (and root entry files). */
export function listConvertibleFiles(projectRoot: string): string[] {
  const root = path.resolve(projectRoot);
  const out: string[] = [];
  const srcDir = path.join(root, "src");

  function walk(dir: string): void {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (/\.(vue|js|ts|jsx|tsx)$/.test(entry.name)) {
        out.push(path.join(dir, entry.name));
      }
    }
  }

  walk(srcDir);
  return out.sort();
}
