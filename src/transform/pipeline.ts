import fs from "node:fs";
import path from "node:path";
import { parse as parseSfc } from "@vue/compiler-sfc";
import type { ChangeRecord, FilePreview, MigrationChoices, UnresolvedItem } from "../types.js";
import { sha256 } from "../util/hash.js";
import { unifiedDiff } from "../util/diff.js";
import { RULE_REGISTRY, REGISTERED_RULE_IDS } from "./rules/registry.js";

export type ConvertFileResult = {
  preview: FilePreview;
  changes: ChangeRecord[];
  unresolved: UnresolvedItem[];
};

function applyRules(
  relativePath: string,
  content: string,
  choices?: MigrationChoices,
): { content: string; changes: ChangeRecord[]; unresolved: UnresolvedItem[] } {
  let current = content;
  const changes: ChangeRecord[] = [];
  const unresolved: UnresolvedItem[] = [];

  for (const rule of RULE_REGISTRY) {
    if (rule.ruleId === "state.vuex_import_pinia" && choices?.stateLib !== "pinia") {
      continue;
    }
    // 未选 EP 且无桥接时，禁止注入 element-plus / icons 依赖
    const skipEpDeps =
      !!choices &&
      choices.uiLibrary !== "element-plus" &&
      !choices.epBridge;
    if (
      skipEpDeps &&
      (rule.ruleId === "ui.element_plus_icons" ||
        rule.ruleId === "ui.element_plus_imports")
    ) {
      continue;
    }
    const result = rule.apply({
      filePath: relativePath,
      relativePath,
      content: current,
      choices,
    });
    current = result.content;
    changes.push(...result.changes);
    unresolved.push(...result.unresolved);
  }

  for (const c of changes) {
    if (!REGISTERED_RULE_IDS.has(c.ruleId)) {
      unresolved.push({
        code: "ILLEGAL_CHANGE",
        message: `Change has unregistered ruleId: ${c.ruleId}`,
        file: relativePath,
        ruleId: c.ruleId,
      });
    }
  }

  return { content: current, changes, unresolved };
}

/** Soft parse check for .vue — does not rewrite; ensures SFC is parseable. */
function assertVueParsable(content: string, relativePath: string): UnresolvedItem[] {
  if (!relativePath.endsWith(".vue")) return [];
  try {
    const { errors } = parseSfc(content, { filename: relativePath });
    if (errors?.length) {
      return [
        {
          code: "SFC_PARSE_ERROR",
          message: errors.map((e) => String(e)).join("; "),
          file: relativePath,
        },
      ];
    }
  } catch (err) {
    return [
      {
        code: "SFC_PARSE_ERROR",
        message: err instanceof Error ? err.message : String(err),
        file: relativePath,
      },
    ];
  }
  return [];
}

export function convertFileContent(
  projectRoot: string,
  absolutePath: string,
  choices?: MigrationChoices,
): ConvertFileResult {
  const root = path.resolve(projectRoot);
  const abs = path.resolve(absolutePath);
  const relativePath = path.relative(root, abs);
  const source = fs.readFileSync(abs, "utf8");
  const sourceHash = sha256(source);

  const parseIssues = assertVueParsable(source, relativePath);
  const { content, changes, unresolved } = applyRules(
    relativePath,
    source,
    choices,
  );
  unresolved.push(...parseIssues);

  const preview: FilePreview = {
    relativePath,
    absolutePath: abs,
    sourceHash,
    preview: content,
    diff: unifiedDiff(relativePath, source, content),
  };

  return { preview, changes, unresolved };
}
