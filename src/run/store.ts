import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type {
  ChangeRecord,
  FilePreview,
  RunMeta,
  RunStatus,
  UnresolvedItem,
  Verdict,
} from "../types.js";
import { assertTransition } from "./statusMachine.js";

const RUN_ROOT = ".vue2-vue3-mcp";

export function runsRoot(projectRoot: string): string {
  return path.join(projectRoot, RUN_ROOT, "runs");
}

export function runDir(projectRoot: string, runId: string): string {
  return path.join(runsRoot(projectRoot), runId);
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function createRun(projectRoot: string): RunMeta {
  const runId = randomUUID();
  const now = new Date().toISOString();
  const meta: RunMeta = {
    runId,
    projectRoot: path.resolve(projectRoot),
    status: "Scanned",
    createdAt: now,
    updatedAt: now,
    files: [],
    changes: [],
    unresolved: [],
  };
  const dir = runDir(meta.projectRoot, runId);
  ensureDir(dir);
  ensureDir(path.join(dir, "diffs"));
  ensureDir(path.join(dir, "preview"));
  ensureDir(path.join(dir, "snapshot"));
  ensureDir(path.join(dir, "logs"));
  writeMeta(meta);
  return meta;
}

export function loadRun(projectRoot: string, runId: string): RunMeta {
  const metaPath = path.join(runDir(path.resolve(projectRoot), runId), "meta.json");
  if (!fs.existsSync(metaPath)) {
    throw Object.assign(new Error(`Run not found: ${runId}`), {
      code: "RUN_NOT_FOUND",
    });
  }
  return JSON.parse(fs.readFileSync(metaPath, "utf8")) as RunMeta;
}

export function writeMeta(meta: RunMeta): void {
  meta.updatedAt = new Date().toISOString();
  const dir = runDir(meta.projectRoot, meta.runId);
  ensureDir(dir);
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify(meta, null, 2), "utf8");
}

export function setStatus(meta: RunMeta, to: RunStatus): void {
  assertTransition(meta.status, to);
  meta.status = to;
  writeMeta(meta);
}

export function forceStatus(meta: RunMeta, to: RunStatus): void {
  meta.status = to;
  writeMeta(meta);
}

export function saveReport(
  meta: RunMeta,
  changes: ChangeRecord[],
  unresolved: UnresolvedItem[],
): string {
  meta.changes = changes;
  meta.unresolved = unresolved;
  const reportPath = path.join(runDir(meta.projectRoot, meta.runId), "report.json");
  fs.writeFileSync(
    reportPath,
    JSON.stringify({ changes, unresolved }, null, 2),
    "utf8",
  );
  writeMeta(meta);
  return reportPath;
}

export function saveFileArtifacts(meta: RunMeta, files: FilePreview[]): void {
  meta.files = files;
  const dir = runDir(meta.projectRoot, meta.runId);
  for (const f of files) {
    const relSafe = f.relativePath.replace(/[\\/]/g, "__");
    fs.writeFileSync(path.join(dir, "preview", relSafe), f.preview, "utf8");
    fs.writeFileSync(path.join(dir, "diffs", `${relSafe}.diff`), f.diff, "utf8");
  }
  writeMeta(meta);
}

export function saveVerdict(meta: RunMeta, verdict: Verdict): string {
  meta.verdict = verdict;
  const verdictPath = path.join(runDir(meta.projectRoot, meta.runId), "verdict.json");
  fs.writeFileSync(verdictPath, JSON.stringify(verdict, null, 2), "utf8");
  writeMeta(meta);
  return verdictPath;
}

export function artifactPaths(meta: RunMeta) {
  const dir = runDir(meta.projectRoot, meta.runId);
  return {
    runDir: dir,
    reportPath: path.join(dir, "report.json"),
    diffPath: path.join(dir, "diffs"),
    snapshotPath: path.join(dir, "snapshot"),
    verdictPath: path.join(dir, "verdict.json"),
  };
}
