import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

const MAP: Record<string, string> = {
  beforeDestroy: "beforeUnmount",
  destroyed: "unmounted",
};

export const lifecycleDestroyRule: TransformRule = {
  ruleId: "lifecycle.destroy",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];
    for (const [from, to] of Object.entries(MAP)) {
      const re = new RegExp(`\\b${from}\\b`, "g");
      if (!re.test(content)) continue;
      re.lastIndex = 0;
      content = content.replace(re, (match, offset) => {
        changes.push({
          ruleId: "lifecycle.destroy",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after: to,
          rationale: "Vue 3 renamed destroy lifecycle hooks to unmount.",
          risk: "low" as const,
          uiImpact: "none" as const,
          businessImpact: "none" as const,
        });
        return to;
      });
    }
    return { content, changes, unresolved: [] };
  },
};
