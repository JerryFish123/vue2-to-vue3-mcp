import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

export const scopedSlotsRule: TransformRule = {
  ruleId: "instance.scopedSlots",
  apply(ctx) {
    const re = /\$scopedSlots\b/g;
    const changes: ChangeRecord[] = [];
    let content = ctx.content;
    content = content.replace(re, (match, offset: number) => {
      changes.push({
        ruleId: "instance.scopedSlots",
        file: ctx.relativePath,
        range: { start: offset, end: offset + match.length },
        before: match,
        after: "$slots",
        rationale: "Vue 3 merged $scopedSlots into $slots.",
        risk: "medium" as const,
        uiImpact: "possible" as const,
        businessImpact: "none" as const,
      });
      return "$slots";
    });
    return { content, changes, unresolved: [] };
  },
};
