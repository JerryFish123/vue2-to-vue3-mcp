import type { RunStatus } from "../types.js";

const transitions: Record<RunStatus, RunStatus[]> = {
  Scanned: ["WaitingForChoices", "Aborted"],
  WaitingForChoices: ["ChoicesLocked", "Aborted"],
  ChoicesLocked: ["Planned", "Aborted"],
  Planned: ["ConvertedPreview", "Aborted"],
  ConvertedPreview: ["EquivChecked", "Aborted"],
  EquivChecked: ["NeedsReview", "ReadyToApply", "Aborted"],
  NeedsReview: ["ReadyToApply", "Aborted"],
  ReadyToApply: ["Applied", "Aborted"],
  Applied: ["Reviewed", "Verified", "NeedsReview", "Aborted"],
  Reviewed: ["Verified", "NeedsReview", "Succeeded", "Aborted"],
  Verified: ["Succeeded", "RolledBack"],
  Succeeded: [],
  RolledBack: ["Failed"],
  Failed: [],
  Aborted: [],
};

export function canTransition(from: RunStatus, to: RunStatus): boolean {
  return transitions[from]?.includes(to) ?? false;
}

export function assertTransition(from: RunStatus, to: RunStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`Illegal status transition: ${from} → ${to}`);
  }
}

export function nextActionsFor(
  status: RunStatus,
  opts?: { hasUnresolved?: boolean },
): string[] {
  switch (status) {
    case "Scanned":
      return ["ask_migration_choices（弹出选择题 / 或展示 choice_questions）"];
    case "WaitingForChoices":
      return [
        "向用户展示扫描结果与选择题",
        "submit_migration_choices（写入用户选择）",
      ];
    case "ChoicesLocked":
      return ["generate_vue3_project 或 migrate_project(续跑生成)"];
    case "Planned":
      return ["convert_file / convert_batch（preview）"];
    case "ConvertedPreview":
      return ["get_convert_report"];
    case "EquivChecked":
      return opts?.hasUnresolved
        ? ["get_convert_report"]
        : ["get_convert_report", "apply_changes"];
    case "NeedsReview":
      return [
        "STOP：展示 unresolved / productReview blockers",
        "get_convert_report / review_migration",
        "用户处理后再 approve_review(confirm=true)",
      ];
    case "ReadyToApply":
      return [
        "generate 已写回目标时可不需 apply；否则 apply_changes(confirm=true)",
        "review_migration",
        "verify_migration",
      ];
    case "Applied":
      return ["review_migration（成品复检）", "verify_migration"];
    case "Reviewed":
      return [
        "展示 productReview.summary_zh",
        "若 ok：verify_migration / npm install && npm run dev",
        "若有 blocker：修复后再次 review_migration",
      ];
    case "Verified":
      return ["get_run_status", "rollback_run(confirm=true) if verify failed"];
    case "Succeeded":
      return [];
    case "RolledBack":
      return ["get_run_status"];
    case "Failed":
    case "Aborted":
      return ["scan_project / migrate_project（新开 run）"];
    default:
      return ["get_run_status"];
  }
}
