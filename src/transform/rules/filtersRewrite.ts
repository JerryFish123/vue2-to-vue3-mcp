import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * Vue3 移除 filters：{{ a | f }} / {{ a | f(x) }} → {{ $filters.f(a) }}
 */
export const filtersRewriteRule: TransformRule = {
  ruleId: "template.filters_rewrite",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    content = content.replace(
      /\{\{\s*([^|{}]+?)\s*\|\s*([A-Za-z_]\w*)(?:\s*\(([^)]*)\))?\s*\}\}/g,
      (match, expr: string, name: string, filterArgs: string | undefined, offset: number) => {
        const trimmed = expr.trim();
        const after = filterArgs
          ? `{{ $filters.${name}(${trimmed}, ${filterArgs.trim()}) }}`
          : `{{ $filters.${name}(${trimmed}) }}`;
        changes.push({
          ruleId: "template.filters_rewrite",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "Vue3 removed filters → $filters.fn()",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    content = content.replace(
      /this\.\$options\.filters\.(\w+)/g,
      (match, name: string, offset: number) => {
        const after = `this.$filters.${name}`;
        changes.push({
          ruleId: "template.filters_rewrite",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "$options.filters → $filters",
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    return { content, changes, unresolved: [] };
  },
};
