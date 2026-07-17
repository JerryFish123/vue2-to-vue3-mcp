import fs from "node:fs";
import path from "node:path";
import type { RunMeta } from "../types.js";
import { runDir } from "../run/store.js";

/**
 * 将 convert preview 写回目标工程 src。
 * 目标目录本身就是迁移产物，不应只把转换结果停在 preview。
 * 写前备份到 snapshot，便于 rollback。
 */
export function materializePreviews(meta: RunMeta): {
  written: string[];
  skipped: string[];
} {
  const written: string[] = [];
  const skipped: string[] = [];
  const snapRoot = path.join(runDir(meta.projectRoot, meta.runId), "snapshot");

  for (const f of meta.files) {
    if (f.preview === undefined) {
      skipped.push(f.relativePath);
      continue;
    }
    try {
      const snapPath = path.join(snapRoot, f.relativePath);
      fs.mkdirSync(path.dirname(snapPath), { recursive: true });
      if (fs.existsSync(f.absolutePath)) {
        fs.copyFileSync(f.absolutePath, snapPath);
      }
      fs.mkdirSync(path.dirname(f.absolutePath), { recursive: true });
      const tmp = `${f.absolutePath}.v2v3.tmp`;
      fs.writeFileSync(tmp, f.preview, "utf8");
      fs.renameSync(tmp, f.absolutePath);
      written.push(f.relativePath);
    } catch {
      skipped.push(f.relativePath);
    }
  }

  return { written, skipped };
}

/** generate 后抽查：业务页不应再残留典型 Vue2 / Element UI 写法 */
export function assertPagesLookVue3(projectRoot: string, relPaths: string[]): string[] {
  const problems: string[] = [];
  for (const rel of relPaths) {
    const abs = path.join(projectRoot, rel);
    if (!fs.existsSync(abs)) {
      problems.push(`${rel}: missing`);
      continue;
    }
    const text = fs.readFileSync(abs, "utf8");
    if (text.includes(":visible.sync") || text.includes("visible.sync")) {
      problems.push(`${rel}: still has visible.sync`);
    }
    if (/\sslot=["']header["']/.test(text)) {
      problems.push(`${rel}: still has slot="header"`);
    }
    if (/slot-scope=/.test(text)) {
      problems.push(`${rel}: still has slot-scope`);
    }
    if (/\bbeforeDestroy\b/.test(text)) {
      problems.push(`${rel}: still has beforeDestroy`);
    }
    if (/class=["']el-icon-/.test(text)) {
      problems.push(`${rel}: still has el-icon-* class`);
    }
    if (/<(div|span)[^>]*#(header|footer|extra)/.test(text)) {
      problems.push(`${rel}: invalid #slot on native element`);
    }
    if (/from ['"]vuex['"]/.test(text)) {
      problems.push(`${rel}: still imports vuex`);
    }
    if (/\{\{[^}]*\|[^=][^}]*\}\}/.test(text)) {
      problems.push(`${rel}: still has template filters`);
    }
    if (/require\s*\(/.test(text)) {
      problems.push(`${rel}: still has require()`);
    }
  }
  return problems;
}
