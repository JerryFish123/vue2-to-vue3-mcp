import type { ChangeRecord, UnresolvedItem } from "../types.js";
import { REGISTERED_RULE_IDS } from "../transform/rules/registry.js";

export type EquivResult = {
  ok: boolean;
  unresolved: UnresolvedItem[];
  needsReview: boolean;
};

/**
 * L1 (lightweight): style blocks byte-stable when present; no wholesale template wipe.
 * L2: every ChangeRecord must have registered ruleId; unresolved blocks ReadyToApply.
 */
export function checkEquivalence(args: {
  source: string;
  preview: string;
  changes: ChangeRecord[];
  unresolved: UnresolvedItem[];
  relativePath: string;
}): EquivResult {
  const extra: UnresolvedItem[] = [...args.unresolved];

  // L2: illegal rule ids
  for (const c of args.changes) {
    if (!REGISTERED_RULE_IDS.has(c.ruleId)) {
      extra.push({
        code: "L2_UNREGISTERED_RULE",
        message: `Unregistered ruleId: ${c.ruleId}`,
        file: args.relativePath,
        ruleId: c.ruleId,
      });
    }
  }

  // L1: preserve <style> blocks when present (byte-level)
  const styleRe = /<style\b[^>]*>[\s\S]*?<\/style>/gi;
  const srcStyles = args.source.match(styleRe) ?? [];
  const outStyles = args.preview.match(styleRe) ?? [];
  if (srcStyles.length !== outStyles.length) {
    extra.push({
      code: "L1_STYLE_COUNT",
      message: "Style block count changed; forbidden for one-to-one convert.",
      file: args.relativePath,
    });
  } else {
    for (let i = 0; i < srcStyles.length; i++) {
      if (normalizeStyle(srcStyles[i]) !== normalizeStyle(outStyles[i])) {
        extra.push({
          code: "L1_STYLE_BYTES",
          message: "Style block bytes changed; default policy is byte-preserve.",
          file: args.relativePath,
        });
      }
    }
  }

  // L1: do not drop entire template
  const hasTpl = /<template[\s>]/.test(args.source);
  if (hasTpl && !/<template[\s>]/.test(args.preview)) {
    extra.push({
      code: "L1_TEMPLATE_REMOVED",
      message: "Template removed during convert; blocked.",
      file: args.relativePath,
    });
  }

  const blocked = extra.some(
    (u) =>
      u.code.startsWith("L1_") ||
      u.code.startsWith("L2_") ||
      u.code === "ILLEGAL_CHANGE" ||
      u.code === "BLOCKED_NO_SAFE_1TO1" ||
      u.code === "FILTER_NEEDS_MANUAL" ||
      u.code === "FILTERS_OPTION" ||
      u.code === "CUSTOM_MODEL_OPTION" ||
      u.code === "SFC_PARSE_ERROR",
  );

  const highRiskChange = args.changes.some((c) => c.risk === "high");
  const needsReview =
    blocked ||
    highRiskChange ||
    extra.some((u) => u.code === "GLOBAL_API_APP_SCOPE") ||
    extra.length > 0;

  return {
    ok: !blocked && extra.filter((u) => u.code.startsWith("L2_")).length === 0,
    unresolved: dedupeUnresolved(extra),
    needsReview,
  };
}

/** 允许 ::v-deep /deep/ → :deep() 的样式等价改写 */
function normalizeStyle(block: string): string {
  return block
    .replace(/::v-deep\s+(\.[A-Za-z0-9_-]+)/g, ":deep($1)")
    .replace(/\/deep\/\s+(\.[A-Za-z0-9_-]+)/g, ":deep($1)");
}

function dedupeUnresolved(items: UnresolvedItem[]): UnresolvedItem[] {
  const seen = new Set<string>();
  const out: UnresolvedItem[] = [];
  for (const u of items) {
    const key = `${u.file}|${u.code}|${u.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(u);
  }
  return out;
}
