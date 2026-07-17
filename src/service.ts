import fs from "node:fs";
import path from "node:path";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type {
  MigrationChoices,
  RiskItem,
  RunMeta,
  ToolEnvelope,
} from "./types.js";
import {
  artifactPaths,
  createRun,
  forceStatus,
  loadRun,
  runDir,
  saveFileArtifacts,
  saveReport,
  saveVerdict,
  setStatus,
  writeMeta,
} from "./run/store.js";
import { nextActionsFor } from "./run/statusMachine.js";
import {
  buildChoiceQuestions,
  createPlan,
  scanProject,
} from "./scanner/scan.js";
import { convertFileContent } from "./transform/pipeline.js";
import { checkEquivalence } from "./equivalence/check.js";
import { assertCanApply, assertCanRollback } from "./policy/writeGate.js";
import { compareUiSkipped, verifyMigration } from "./verify/verify.js";
import { sha256 } from "./util/hash.js";
import { copyProject, listConvertibleFiles } from "./migrate/copyProject.js";
import {
  elicitMigrationChoices,
  normalizeChoices,
} from "./choices/elicitChoices.js";
import {
  recommendedPayload,
  validateChoices,
} from "./choices/validateChoices.js";
import { scaffoldVue3Project } from "./generate/scaffoldVue3.js";
import {
  assertPagesLookVue3,
  materializePreviews,
} from "./generate/materialize.js";
import { rewriteAtAliasImports } from "./generate/rewriteAtAlias.js";
import { reviewProduct } from "./review/productReview.js";

function envelope(
  meta: RunMeta,
  ok: boolean,
  data?: unknown,
  error?: { code: string; message: string },
  extraRisks: RiskItem[] = [],
): ToolEnvelope {
  const arts = artifactPaths(meta);
  const hasUnresolved = meta.unresolved.length > 0;
  const risks: RiskItem[] = [
    ...extraRisks,
    ...meta.unresolved.map((u) => ({
      level: "high" as const,
      message: u.message,
      ruleId: u.ruleId,
    })),
  ];
  return {
    ok,
    runId: meta.runId,
    status: meta.status,
    risks,
    artifacts: {
      runDir: arts.runDir,
      reportPath: fs.existsSync(arts.reportPath) ? arts.reportPath : undefined,
      diffPath: arts.diffPath,
      snapshotPath: arts.snapshotPath,
      verdictPath: fs.existsSync(arts.verdictPath) ? arts.verdictPath : undefined,
    },
    next_actions: nextActionsFor(meta.status, { hasUnresolved }),
    data,
    error,
  };
}

export function toolScanProject(projectRoot: string): ToolEnvelope {
  const meta = createRun(projectRoot);
  const scan = scanProject(meta.projectRoot);
  meta.scan = scan;
  meta.sourceRoot = meta.projectRoot;
  writeMeta(meta);
  setStatus(meta, "WaitingForChoices");
  const choice_questions = buildChoiceQuestions(scan);
  return envelope(
    meta,
    true,
    {
      scan,
      choice_questions,
      message_zh:
        "已完成 Vue2 扫描。请先完成架构选择题（ask_migration_choices 或 submit_migration_choices），禁止跳过直接生成。",
    },
    undefined,
    scan.risks as RiskItem[],
  );
}

export async function toolAskMigrationChoices(args: {
  projectRoot: string;
  runId: string;
  mcp?: Server;
}): Promise<ToolEnvelope> {
  const meta = loadRun(args.projectRoot, args.runId);
  const scan =
    (meta.scan as ReturnType<typeof scanProject>) ??
    scanProject(meta.projectRoot);
  meta.scan = scan;

  if (meta.status === "Scanned") setStatus(meta, "WaitingForChoices");
  if (meta.status !== "WaitingForChoices" && meta.status !== "ChoicesLocked") {
    return envelope(meta, false, undefined, {
      code: "BAD_STATUS",
      message: `ask_migration_choices expects WaitingForChoices, current=${meta.status}`,
    });
  }

  const questions = buildChoiceQuestions(scan);
  const recommended = recommendedPayload(scan);

  if (args.mcp) {
    // 校验失败时重弹表单，避免 CHOICES_INVALID 甩回聊天导致「流程中断」
    let retryHint: string | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      const elicited = await elicitMigrationChoices(args.mcp, scan, {
        retryHint,
      });
      if (!elicited.ok) {
        return envelope(meta, true, {
          choice_questions: questions,
          recommended_choices: recommended,
          elicit_fallback: elicited.reason,
          must_ask_user: true,
          message_zh:
            "IDE 表单未完成或已取消。请再次调用 ask_migration_choices 弹表，或展示 choice_questions 后 submit(userConfirmed=true)。禁止 Agent 自行代选。",
        });
      }
      if (!elicited.validation.ok) {
        const errMsg = elicited.validation.issues
          .filter((i) => i.level === "error")
          .map((i) => i.message)
          .join("；");
        retryHint = errMsg || "选择无效，请按推荐项重选";
        forceStatus(meta, "WaitingForChoices");
        meta.choices = undefined;
        meta.choicesConfirmedByUser = false;
        writeMeta(meta);
        continue;
      }
      meta.choices = elicited.choices;
      meta.choicesConfirmedByUser = true;
      meta.choicesConfirmSource = "elicitation";
      forceStatus(meta, "WaitingForChoices");
      setStatus(meta, "ChoicesLocked");
      meta.plan = createPlan(scan, elicited.choices);
      writeMeta(meta);
      const warnCount = elicited.validation.issues.filter(
        (i) => i.level === "warning",
      ).length;
      return envelope(meta, true, {
        choices: elicited.choices,
        recommended_choices: recommended,
        validation: elicited.validation,
        via: elicited.via,
        choicesConfirmedByUser: true,
        choice_questions: questions,
        message_zh:
          warnCount > 0
            ? `用户已在 IDE 表单确认架构（含 ${warnCount} 条提醒）。正在继续生成…`
            : "用户已在 IDE 表单确认架构。正在继续生成…",
      });
    }
    return envelope(
      meta,
      true,
      {
        phase: "waiting_for_choices",
        recommended_choices: recommended,
        choice_questions: questions,
        must_ask_user: true,
        message_zh: "多次校验未通过，请再次调用 ask_migration_choices。",
      },
      {
        code: "CHOICES_INVALID",
        message: retryHint || "choices invalid after retries",
      },
    );
  }

  return envelope(meta, true, {
    choice_questions: questions,
    recommended_choices: recommended,
    must_ask_user: true,
    message_zh:
      "必须先让用户选择题：展示 choice_questions，收集后 submit_migration_choices(userConfirmed=true)。禁止 Agent 自行代选。",
  });
}

export function toolSubmitMigrationChoices(args: {
  projectRoot: string;
  runId: string;
  choices: Record<string, unknown>;
  /** 明知偏离推荐仍要继续时传 true */
  force?: boolean;
  /**
   * 必须为 true：表示选项已由用户确认（聊天/表单），禁止 Agent 静默代填。
   */
  userConfirmed?: boolean;
}): ToolEnvelope {
  const meta = loadRun(args.projectRoot, args.runId);
  const scan =
    (meta.scan as ReturnType<typeof scanProject>) ??
    scanProject(meta.projectRoot);
  if (args.userConfirmed !== true) {
    return envelope(
      meta,
      false,
      {
        choice_questions: buildChoiceQuestions(scan),
        recommended_choices: recommendedPayload(scan),
        must_ask_user: true,
        message_zh:
          "submit_migration_choices 需要 userConfirmed=true（用户已确认架构）。禁止 Agent 跳过选择直接提交。",
      },
      {
        code: "USER_CONFIRM_REQUIRED",
        message:
          "必须先让用户完成架构选择。展示 choice_questions 或调用 ask_migration_choices，用户确认后再 submit(userConfirmed=true)。",
      },
    );
  }
  if (
    meta.status !== "WaitingForChoices" &&
    meta.status !== "Scanned" &&
    meta.status !== "ChoicesLocked" &&
    meta.status !== "Reviewed" &&
    meta.status !== "Planned" &&
    meta.status !== "ReadyToApply" &&
    meta.status !== "NeedsReview" &&
    meta.status !== "ConvertedPreview" &&
    meta.status !== "EquivChecked"
  ) {
    return envelope(meta, false, undefined, {
      code: "BAD_STATUS",
      message: `submit_migration_choices expects WaitingForChoices, current=${meta.status}`,
    });
  }
  if (meta.status === "Scanned") setStatus(meta, "WaitingForChoices");
  if (meta.status !== "WaitingForChoices") forceStatus(meta, "WaitingForChoices");

  const choices = normalizeChoices(args.choices, scan);
  const validation = validateChoices(choices, scan);
  if (!validation.ok) {
    return envelope(
      meta,
      false,
      {
        choices,
        recommended_choices: recommendedPayload(scan),
        validation,
        choice_questions: buildChoiceQuestions(scan),
      },
      {
        code: "CHOICES_INVALID",
        message: validation.issues
          .filter((i) => i.level === "error")
          .map((i) => i.message)
          .join("；"),
      },
    );
  }
  // warning（含 Pinia / 偏离推荐）不再要求 force；用户已 userConfirmed=true

  meta.choices = choices;
  meta.choicesConfirmedByUser = true;
  meta.choicesConfirmSource = "submit";
  meta.scan = scan;
  meta.plan = createPlan(scan, choices);
  setStatus(meta, "ChoicesLocked");
  return envelope(meta, true, {
    choices,
    validation,
    choicesConfirmedByUser: true,
    recommended_choices: recommendedPayload(scan),
    message_zh:
      "用户已确认架构并锁定。下一步：generate_vue3_project 或 migrate_project（带同一 runId）。",
  });
}

export function toolCreatePlan(projectRoot: string, runId: string): ToolEnvelope {
  const meta = loadRun(projectRoot, runId);
  const scan =
    (meta.scan as ReturnType<typeof scanProject>) ??
    scanProject(meta.projectRoot);
  meta.scan = scan;
  if (!meta.choices) {
    return envelope(meta, false, { choice_questions: buildChoiceQuestions(scan) }, {
      code: "CHOICES_REQUIRED",
      message: "必须先完成架构选择题（submit_migration_choices），不能跳过。",
    });
  }
  meta.plan = createPlan(scan, meta.choices);
  if (meta.status === "ChoicesLocked") setStatus(meta, "Planned");
  else writeMeta(meta);
  return envelope(meta, true, { plan: meta.plan, choices: meta.choices });
}

export function toolConvertFile(args: {
  projectRoot: string;
  filePath: string;
  runId?: string;
}): ToolEnvelope {
  let meta: RunMeta;
  if (args.runId) {
    meta = loadRun(args.projectRoot, args.runId);
  } else {
    meta = createRun(args.projectRoot);
    meta.scan = scanProject(meta.projectRoot);
    meta.plan = createPlan(meta.scan as ReturnType<typeof scanProject>);
    forceStatus(meta, "Planned");
  }

  if (meta.status === "ChoicesLocked") {
    setStatus(meta, "Planned");
  }

  // Re-convert allowed before apply; reset to Planned for clean transitions
  if (
    ["ConvertedPreview", "EquivChecked", "NeedsReview", "ReadyToApply"].includes(
      meta.status,
    )
  ) {
    forceStatus(meta, "Planned");
  }

  if (meta.status !== "Planned") {
    return envelope(meta, false, undefined, {
      code: "BAD_STATUS",
      message: `convert_file not allowed in status=${meta.status}（须先扫描并完成选择题）`,
    });
  }

  const abs = path.isAbsolute(args.filePath)
    ? args.filePath
    : path.join(meta.projectRoot, args.filePath);

  const converted = convertFileContent(
    meta.projectRoot,
    abs,
    meta.choices as MigrationChoices | undefined,
  );
  const source = fs.readFileSync(abs, "utf8");
  const equiv = checkEquivalence({
    source,
    preview: converted.preview.preview,
    changes: converted.changes,
    unresolved: converted.unresolved,
    relativePath: converted.preview.relativePath,
  });

  // Merge into run (single-file focus; replace same path)
  const otherFiles = meta.files.filter(
    (f) => f.relativePath !== converted.preview.relativePath,
  );
  const otherChanges = meta.changes.filter(
    (c) => c.file !== converted.preview.relativePath,
  );
  const files = [...otherFiles, converted.preview];
  const changes = [...otherChanges, ...converted.changes];
  const unresolved = equiv.unresolved;

  saveFileArtifacts(meta, files);
  saveReport(meta, changes, unresolved);

  setStatus(meta, "ConvertedPreview");
  setStatus(meta, "EquivChecked");

  const blocking = unresolved.some((u) =>
    [
      "BLOCKED_NO_SAFE_1TO1",
      "FILTER_NEEDS_MANUAL",
      "FILTERS_OPTION",
      "CUSTOM_MODEL_OPTION",
      "L1_STYLE_BYTES",
      "L1_STYLE_COUNT",
      "L1_TEMPLATE_REMOVED",
      "L2_UNREGISTERED_RULE",
      "ILLEGAL_CHANGE",
      "SFC_PARSE_ERROR",
    ].includes(u.code),
  );

  if (blocking || unresolved.length > 0 || equiv.needsReview) {
    setStatus(meta, "NeedsReview");
  } else {
    setStatus(meta, "ReadyToApply");
  }

  return envelope(meta, true, {
    file: converted.preview.relativePath,
    diff: converted.preview.diff,
    changeCount: converted.changes.length,
    unresolvedCount: unresolved.length,
    dry_run: true,
  });
}

export function toolConvertBatch(args: {
  projectRoot: string;
  filePaths: string[];
  runId?: string;
  limit?: number;
}): ToolEnvelope {
  const limit = args.limit ?? 20;
  const paths = args.filePaths.slice(0, limit);
  let last: ToolEnvelope | null = null;
  let runId = args.runId;
  for (const filePath of paths) {
    last = toolConvertFile({
      projectRoot: args.projectRoot,
      filePath,
      runId,
    });
    runId = last.runId;
  }
  if (!last) {
    const meta = createRun(args.projectRoot);
    return envelope(meta, false, undefined, {
      code: "EMPTY_BATCH",
      message: "filePaths empty",
    });
  }
  return {
    ...last,
    data: {
      ...(typeof last.data === "object" && last.data ? last.data : {}),
      batchSize: paths.length,
      truncated: args.filePaths.length > limit,
    },
  };
}

export function toolGetReport(projectRoot: string, runId: string): ToolEnvelope {
  const meta = loadRun(projectRoot, runId);
  return envelope(meta, true, {
    changes: meta.changes,
    unresolved: meta.unresolved,
    files: meta.files.map((f) => ({
      relativePath: f.relativePath,
      sourceHash: f.sourceHash,
      diff: f.diff,
    })),
  });
}

export function toolApplyChanges(args: {
  projectRoot: string;
  runId: string;
  confirm: boolean;
}): ToolEnvelope {
  const meta = loadRun(args.projectRoot, args.runId);
  const gate = assertCanApply(meta, args.confirm);
  if (gate) {
    return envelope(meta, false, undefined, gate);
  }

  const snapRoot = path.join(runDir(meta.projectRoot, meta.runId), "snapshot");
  for (const f of meta.files) {
    const snapPath = path.join(snapRoot, f.relativePath);
    fs.mkdirSync(path.dirname(snapPath), { recursive: true });
    fs.copyFileSync(f.absolutePath, snapPath);

    const tmp = `${f.absolutePath}.vue2vue3.tmp`;
    fs.writeFileSync(tmp, f.preview, "utf8");
    fs.renameSync(tmp, f.absolutePath);
  }

  setStatus(meta, "Applied");
  return envelope(meta, true, { applied: meta.files.map((f) => f.relativePath) });
}

export function toolReviewMigration(args: {
  projectRoot: string;
  runId: string;
}): ToolEnvelope {
  let meta = loadRun(args.projectRoot, args.runId);
  const root = meta.targetRoot || meta.projectRoot;
  const choices = meta.choices as MigrationChoices | undefined;
  const report = reviewProduct(root, choices);
  meta.productReview = report;
  const reviewPath = path.join(
    runDir(meta.projectRoot, meta.runId),
    "product-review.json",
  );
  fs.writeFileSync(reviewPath, JSON.stringify(report, null, 2), "utf8");
  writeMeta(meta);

  if (report.ok) {
    if (meta.status === "ReadyToApply") forceStatus(meta, "Applied");
    meta = loadRun(args.projectRoot, args.runId);
    if (meta.status === "Applied") setStatus(meta, "Reviewed");
    else if (meta.status !== "Reviewed") forceStatus(meta, "Reviewed");
  } else if (meta.status === "Applied" || meta.status === "Reviewed") {
    setStatus(meta, "NeedsReview");
  }

  meta = loadRun(args.projectRoot, args.runId);
  return envelope(meta, report.ok, {
    phase: "product_review",
    message_zh: report.summary_zh,
    productReview: report,
    reviewPath,
  });
}

export function toolVerify(args: {
  projectRoot: string;
  runId: string;
  scripts?: { typecheck?: string; build?: string; test?: string };
}): ToolEnvelope {
  const meta = loadRun(args.projectRoot, args.runId);
  if (
    meta.status !== "Applied" &&
    meta.status !== "Reviewed" &&
    meta.status !== "Verified"
  ) {
    return envelope(meta, false, undefined, {
      code: "BAD_STATUS",
      message: `verify_migration expects Applied/Reviewed, current=${meta.status}`,
    });
  }

  const verdict = verifyMigration(meta.projectRoot, args.scripts);
  saveVerdict(meta, verdict);

  if (meta.status === "Applied" || meta.status === "Reviewed") {
    forceStatus(meta, "Verified");
  }

  if (verdict.verify?.complete && verdict.verify.passed && meta.unresolved.length === 0) {
    setStatus(meta, "Succeeded");
  } else if (verdict.verify && !verdict.verify.passed) {
    // auto rollback on verify fail
    const rb = toolRollback({
      projectRoot: args.projectRoot,
      runId: args.runId,
      confirm: true,
      fromVerifyFail: true,
    });
    return {
      ...rb,
      data: { verify: verdict, rolledBack: true },
      error: {
        code: "VERIFY_FAILED",
        message: "verify failed; rolled back snapshot",
      },
    };
  } else {
    // incomplete
    forceStatus(meta, "Failed");
    return envelope(meta, false, { verdict }, {
      code: "VERIFY_INCOMPLETE",
      message: "verify incomplete; cannot mark Succeeded",
    });
  }

  return envelope(meta, true, { verdict });
}

export function toolCompareUi(projectRoot: string, runId: string): ToolEnvelope {
  const meta = loadRun(projectRoot, runId);
  const partial = compareUiSkipped();
  const merged = {
    ...meta.verdict,
    ...partial,
    code_ok: meta.verdict?.code_ok ?? false,
  };
  saveVerdict(meta, merged);
  return envelope(meta, true, { compare_ui: "skipped", verdict: merged });
}

export function toolRollback(args: {
  projectRoot: string;
  runId: string;
  confirm: boolean;
  fromVerifyFail?: boolean;
}): ToolEnvelope {
  const meta = loadRun(args.projectRoot, args.runId);
  const gate = assertCanRollback(meta, args.confirm);
  if (gate) return envelope(meta, false, undefined, gate);

  const snapRoot = path.join(runDir(meta.projectRoot, meta.runId), "snapshot");
  for (const f of meta.files) {
    const snapPath = path.join(snapRoot, f.relativePath);
    if (!fs.existsSync(snapPath)) {
      return envelope(meta, false, undefined, {
        code: "NO_SNAPSHOT",
        message: `Missing snapshot for ${f.relativePath}`,
      });
    }
    const tmp = `${f.absolutePath}.vue2vue3.rollback.tmp`;
    fs.copyFileSync(snapPath, tmp);
    fs.renameSync(tmp, f.absolutePath);
  }

  if (meta.status === "Verified" || meta.status === "Applied" || args.fromVerifyFail) {
    forceStatus(meta, "RolledBack");
    forceStatus(meta, "Failed");
  } else {
    forceStatus(meta, "RolledBack");
    forceStatus(meta, "Failed");
  }

  return envelope(meta, true, { restored: meta.files.map((f) => f.relativePath) });
}

export function toolGetStatus(projectRoot: string, runId: string): ToolEnvelope {
  const meta = loadRun(projectRoot, runId);
  return envelope(meta, true, {
    humanApproved: meta.humanApproved ?? false,
    unresolvedCount: meta.unresolved.length,
    fileCount: meta.files.length,
    sourceHashes: meta.files.map((f) => ({
      path: f.relativePath,
      hash: f.sourceHash,
      currentMatches:
        fs.existsSync(f.absolutePath) &&
        sha256(fs.readFileSync(f.absolutePath, "utf8")) === f.sourceHash,
    })),
  });
}

/**
 * 短触发入口：
 * 1) 扫描 Vue2
 * 2) **强制**弹出/返回架构选择题（禁止 Agent 用 choices 参数跳过）
 * 3) 仅当用户确认锁定后才生成
 */
export async function toolMigrateProject(args: {
  sourceRoot: string;
  targetRoot: string;
  runId?: string;
  /** @deprecated 已禁用：传入将被拒绝，必须走用户选择 */
  choices?: Record<string, unknown>;
  force?: boolean;
  fileLimit?: number;
  mcp?: Server;
}): Promise<ToolEnvelope> {
  const sourceRoot = path.resolve(args.sourceRoot);
  const targetRoot = path.resolve(args.targetRoot);

  let meta: RunMeta;
  if (args.runId) {
    meta = loadRun(sourceRoot, args.runId);
  } else {
    const scanned = toolScanProject(sourceRoot);
    meta = loadRun(sourceRoot, scanned.runId);
  }
  meta.sourceRoot = sourceRoot;
  meta.targetRoot = targetRoot;

  const scan =
    (meta.scan as ReturnType<typeof scanProject>) ?? scanProject(sourceRoot);
  meta.scan = scan;

  // 硬闸门：禁止 migrate_project 携带 choices 代填
  if (args.choices) {
    forceStatus(meta, "WaitingForChoices");
    meta.choices = undefined;
    meta.choicesConfirmedByUser = false;
    meta.choicesConfirmSource = undefined;
    writeMeta(meta);
    return envelope(
      meta,
      false,
      {
        sourceRoot,
        targetRoot,
        phase: "waiting_for_choices",
        must_ask_user: true,
        choice_questions: buildChoiceQuestions(scan),
        recommended_choices: recommendedPayload(scan),
        message_zh:
          "已禁止通过 migrate_project.choices 跳过用户选择。请调用 ask_migration_choices 弹出表单，或展示 choice_questions 后由用户确认再 submit(userConfirmed=true)。",
      },
      {
        code: "CHOICES_MUST_ELICIT",
        message:
          "migrate_project 不再接受 choices。必须触发用户架构选择题后再生成。",
      },
    );
  }

  // 每次短触发都重新要求用户确认（即使上次已锁定）
  if (meta.status !== "WaitingForChoices") {
    forceStatus(meta, "WaitingForChoices");
  }
  meta.choices = undefined;
  meta.choicesConfirmedByUser = false;
  meta.choicesConfirmSource = undefined;
  writeMeta(meta);

  const asked = await toolAskMigrationChoices({
    projectRoot: sourceRoot,
    runId: meta.runId,
    mcp: args.mcp,
  });
  meta = loadRun(sourceRoot, meta.runId);

  if (
    !meta.choices ||
    meta.status !== "ChoicesLocked" ||
    meta.choicesConfirmedByUser !== true
  ) {
    return {
      ...asked,
      ok: asked.ok,
      data: {
        ...(typeof asked.data === "object" && asked.data ? asked.data : {}),
        sourceRoot,
        targetRoot,
        phase: "waiting_for_choices",
        must_ask_user: true,
        message_zh:
          "已扫描 Vue2，正在等待用户完成架构选择题。确认前不会生成 Vue3 目录。请展示 choice_questions 或完成 IDE 表单。",
      },
    };
  }

  const preCheck = validateChoices(meta.choices as MigrationChoices, scan);
  if (!preCheck.ok) {
    forceStatus(meta, "WaitingForChoices");
    meta.choices = undefined;
    meta.choicesConfirmedByUser = false;
    writeMeta(meta);
    return envelope(meta, false, {
      validation: preCheck,
      recommended_choices: recommendedPayload(scan),
      sourceRoot,
      targetRoot,
      must_ask_user: true,
    }, {
      code: "CHOICES_INVALID",
      message: preCheck.issues.map((i) => i.message).join("；"),
    });
  }

  return toolGenerateVue3Project({
    sourceRoot,
    targetRoot,
    runId: meta.runId,
    fileLimit: args.fileLimit,
  });
}

/** 选择题锁定后：复制到目标目录，按选择搭建 Vue3，并做页面转换 preview */
export function toolGenerateVue3Project(args: {
  sourceRoot: string;
  targetRoot: string;
  runId: string;
  fileLimit?: number;
}): ToolEnvelope {
  const sourceRoot = path.resolve(args.sourceRoot);
  const targetRoot = path.resolve(args.targetRoot);
  const meta = loadRun(sourceRoot, args.runId);
  const scan =
    (meta.scan as ReturnType<typeof scanProject>) ?? scanProject(sourceRoot);

  if (!meta.choices || meta.choicesConfirmedByUser !== true) {
    return envelope(
      meta,
      false,
      {
        choice_questions: buildChoiceQuestions(scan),
        recommended_choices: recommendedPayload(scan),
        must_ask_user: true,
      },
      {
        code: "CHOICES_REQUIRED",
        message:
          "禁止跳过用户选择题。请先 ask_migration_choices（IDE 表单）或 submit_migration_choices(userConfirmed=true)。",
      },
    );
  }
  if (
    meta.status !== "ChoicesLocked" &&
    meta.status !== "Planned" &&
    meta.status !== "ReadyToApply" &&
    meta.status !== "NeedsReview" &&
    meta.status !== "ConvertedPreview" &&
    meta.status !== "EquivChecked" &&
    meta.status !== "Reviewed" &&
    meta.status !== "Applied"
  ) {
    if (meta.status === "WaitingForChoices") {
      return envelope(meta, false, { must_ask_user: true }, {
        code: "CHOICES_REQUIRED",
        message: "仍在 WaitingForChoices，请先让用户完成选择题。",
      });
    }
  }

  const choices = meta.choices as MigrationChoices;
  const validation = validateChoices(choices, scan);
  if (!validation.ok) {
    return envelope(meta, false, { validation, choices }, {
      code: "CHOICES_INVALID",
      message: validation.issues.map((i) => i.message).join("；"),
    });
  }

  const limit = args.fileLimit ?? 50;

  const copied = copyProject(sourceRoot, targetRoot);
  const scaffold = scaffoldVue3Project(targetRoot, choices, {
    sourceUiLibraries: scan.uiLibraries,
  });

  // 在目标工程上新建 run 做 convert preview（业务文件已 scaffold）
  let targetMeta = createRun(targetRoot);
  targetMeta.sourceRoot = sourceRoot;
  targetMeta.targetRoot = targetRoot;
  targetMeta.choices = choices;
  targetMeta.scan = scanProject(targetRoot);
  targetMeta.plan = createPlan(scan, choices);
  forceStatus(targetMeta, "WaitingForChoices");
  forceStatus(targetMeta, "ChoicesLocked");
  forceStatus(targetMeta, "Planned");
  writeMeta(targetMeta);

  // 同步源 run 状态
  meta.targetRoot = targetRoot;
  if (meta.status === "ChoicesLocked") setStatus(meta, "Planned");
  writeMeta(meta);

  const files = listConvertibleFiles(targetRoot)
    .filter(
      (f) =>
        !f.endsWith(`${path.sep}main.js`) &&
        !f.includes(`${path.sep}store${path.sep}`),
    )
    .slice(0, limit);

  let last: ToolEnvelope = envelope(targetMeta, true, {});
  if (files.length > 0) {
    last = toolConvertBatch({
      projectRoot: targetRoot,
      filePaths: files,
      runId: targetMeta.runId,
      limit,
    });
    targetMeta = loadRun(targetRoot, targetMeta.runId);
  } else {
    forceStatus(targetMeta, "ConvertedPreview");
    forceStatus(targetMeta, "EquivChecked");
    forceStatus(targetMeta, "ReadyToApply");
  }

  // 目标目录即产物：把 preview 写回 src，避免「入口 Vue3、页面仍是 Vue2」
  targetMeta = loadRun(targetRoot, targetMeta.runId);
  const materialized = materializePreviews(targetMeta);
  // store 等未进 convert 的文件仍可能保留 @/；统一改成相对路径，避免 Vite 解析失败
  const aliasRewritten = rewriteAtAliasImports(targetRoot);
  if (
    materialized.written.length > 0 &&
    (targetMeta.status === "ReadyToApply" || targetMeta.status === "NeedsReview")
  ) {
    // 目标工程已落盘；ReadyToApply 视为可直接使用，NeedsReview 仍落盘但保留待审
    if (targetMeta.status === "ReadyToApply") {
      forceStatus(targetMeta, "Applied");
    } else {
      writeMeta(targetMeta);
    }
  }

  const pageCheck = assertPagesLookVue3(
    targetRoot,
    files.filter((f) => f.endsWith(".vue")).map((f) => path.relative(targetRoot, f)),
  );

  // 还原度硬约束说明
  const fidelityNote =
    "业务+UIUX 还原度为硬约束（无开关）：禁止顺手改业务/UI；按所选组件库接入，页面结构应保持。";

  const report = toolGetReport(targetRoot, targetMeta.runId);
  const warningRisks: RiskItem[] = validation.issues
    .filter((i) => i.level === "warning")
    .map((i) => ({
      level: "medium" as const,
      message: i.message,
      ruleId: i.code,
    }));
  if (pageCheck.length > 0) {
    warningRisks.push(
      ...pageCheck.map((m) => ({
        level: "high" as const,
        message: m,
        ruleId: "materialize.page_check",
      })),
    );
  }

  // 转移完成后自动成品复检（依赖/入口/Router/残留 API/PDA）
  targetMeta = loadRun(targetRoot, targetMeta.runId);
  const productReview = reviewProduct(targetRoot, choices);
  targetMeta.productReview = productReview;
  fs.writeFileSync(
    path.join(runDir(targetRoot, targetMeta.runId), "product-review.json"),
    JSON.stringify(productReview, null, 2),
    "utf8",
  );
  if (productReview.ok) {
    if (targetMeta.status === "Applied") setStatus(targetMeta, "Reviewed");
    else forceStatus(targetMeta, "Reviewed");
  } else if (targetMeta.status === "Applied") {
    setStatus(targetMeta, "NeedsReview");
  } else {
    forceStatus(targetMeta, "NeedsReview");
  }
  for (const f of productReview.findings.filter((x) => x.severity === "blocker")) {
    warningRisks.push({
      level: "high",
      message: `${f.message}${f.file ? ` @ ${f.file}` : ""}`,
      ruleId: f.id,
    });
  }

  targetMeta = loadRun(targetRoot, targetMeta.runId);
  const finalReport = toolGetReport(targetRoot, targetMeta.runId);
  return {
    ...finalReport,
    ok: pageCheck.length === 0 && productReview.ok,
    risks: [...(finalReport.risks || []), ...warningRisks],
    data: {
      phase: "generated_reviewed",
      message_zh: productReview.ok
        ? `已生成并写入业务页，成品复检通过。${productReview.summary_zh}`
        : `已生成并写入业务页，但成品复检未通过。${productReview.summary_zh}`,
      fidelityNote,
      validation,
      choices,
      sourceRoot,
      targetRoot,
      copiedFiles: copied.copiedFiles,
      scaffoldWritten: scaffold.written,
      materializedFiles: materialized.written,
      materializeSkipped: materialized.skipped,
      aliasRewritten,
      page_check: pageCheck,
      productReview,
      scanPages: (scan.pages || []).map((p) => p.relativePath),
      unresolved: targetMeta.unresolved,
      changeCount: targetMeta.changes.length,
      apply_projectRoot: targetRoot,
      apply_runId: targetMeta.runId,
      next_hint: productReview.ok
        ? "可 npm install && npm run dev；或 verify_migration"
        : "请根据 productReview.findings 修复后调用 review_migration",
    },
  };
}

/** Explicit human approval to move NeedsReview → ReadyToApply when unresolved cleared externally */
export function toolApproveReview(args: {
  projectRoot: string;
  runId: string;
  confirm: boolean;
  allowWithUnresolved?: boolean;
}): ToolEnvelope {
  const meta = loadRun(args.projectRoot, args.runId);
  if (args.confirm !== true) {
    return envelope(meta, false, undefined, {
      code: "CONFIRM_REQUIRED",
      message: "approve_review requires confirm=true",
    });
  }
  if (meta.status !== "NeedsReview") {
    return envelope(meta, false, undefined, {
      code: "BAD_STATUS",
      message: `approve_review only from NeedsReview, current=${meta.status}`,
    });
  }
  if (meta.unresolved.length > 0 && !args.allowWithUnresolved) {
    return envelope(meta, false, undefined, {
      code: "UNRESOLVED",
      message: "Clear unresolved first, or pass allowWithUnresolved=true (discouraged).",
    });
  }
  meta.humanApproved = true;
  setStatus(meta, "ReadyToApply");
  return envelope(meta, true, { humanApproved: true });
}
