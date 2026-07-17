import fs from "node:fs";
import type { RunMeta } from "../types.js";
import { sha256 } from "../util/hash.js";

export type GateError = { code: string; message: string };

export function assertCanApply(
  meta: RunMeta,
  confirm: boolean,
): GateError | null {
  if (confirm !== true) {
    return {
      code: "CONFIRM_REQUIRED",
      message: "apply_changes requires confirm=true (literal).",
    };
  }
  if (meta.status !== "ReadyToApply") {
    return {
      code: "BAD_STATUS",
      message: `apply_changes only allowed in ReadyToApply, current=${meta.status}`,
    };
  }
  if (meta.unresolved.length > 0) {
    return {
      code: "UNRESOLVED",
      message: `Cannot apply while unresolved.length=${meta.unresolved.length}`,
    };
  }
  for (const f of meta.files) {
    if (!fs.existsSync(f.absolutePath)) {
      return {
        code: "FILE_MISSING",
        message: `Source missing: ${f.absolutePath}`,
      };
    }
    const current = fs.readFileSync(f.absolutePath, "utf8");
    const hash = sha256(current);
    if (hash !== f.sourceHash) {
      return {
        code: "HASH_DRIFT",
        message: `Source changed since convert: ${f.relativePath}. Re-run convert_file.`,
      };
    }
  }
  return null;
}

export function assertCanRollback(
  meta: RunMeta,
  confirm: boolean,
): GateError | null {
  if (confirm !== true) {
    return {
      code: "CONFIRM_REQUIRED",
      message: "rollback_run requires confirm=true.",
    };
  }
  if (!["Applied", "Verified", "RolledBack", "Failed", "Succeeded"].includes(meta.status)) {
    // Allow rollback after apply attempts
    if (meta.files.length === 0) {
      return {
        code: "NO_SNAPSHOT",
        message: "No files recorded for this run.",
      };
    }
  }
  return null;
}
