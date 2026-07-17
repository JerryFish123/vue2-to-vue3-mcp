import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * Common one-to-one: $listeners → $attrs (Vue 3 merges listeners into attrs).
 * Flag medium risk for review in report.
 */
export const listenersRule: TransformRule = {
  ruleId: "instance.listeners",
  apply(ctx) {
    const re = /\$listeners\b/g;
    const changes: ChangeRecord[] = [];
    let content = ctx.content;
    content = content.replace(re, (match, offset: number) => {
      changes.push({
        ruleId: "instance.listeners",
        file: ctx.relativePath,
        range: { start: offset, end: offset + match.length },
        before: match,
        after: "$attrs",
        rationale:
          "Vue 3 removed $listeners; event listeners are included in $attrs.",
        risk: "medium" as const,
        uiImpact: "possible" as const,
        businessImpact: "possible" as const,
      });
      return "$attrs";
    });
    return { content, changes, unresolved: [] };
  },
};
