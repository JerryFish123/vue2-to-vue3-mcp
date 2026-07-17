import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/** Remove .native modifier: @click.native -> @click */
export const eventNativeRule: TransformRule = {
  ruleId: "event.native",
  apply(ctx) {
    const re = /((?:@|v-on:)[A-Za-z0-9_-]+)\.native\b/g;
    const changes: ChangeRecord[] = [];
    let content = ctx.content;
    content = content.replace(re, (match, head: string, offset: number) => {
      changes.push({
        ruleId: "event.native",
        file: ctx.relativePath,
        range: { start: offset, end: offset + match.length },
        before: match,
        after: head,
        rationale:
          "Vue 3 removed .native; listeners on components fall through by default.",
        risk: "low" as const,
        uiImpact: "none" as const,
        businessImpact: "none" as const,
      });
      return head;
    });
    return { content, changes, unresolved: [] };
  },
};
