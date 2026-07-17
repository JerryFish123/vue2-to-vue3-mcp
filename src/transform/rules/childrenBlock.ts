import type { UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

export const childrenBlockRule: TransformRule = {
  ruleId: "instance.children",
  apply(ctx) {
    const re = /\$children\b/g;
    const unresolved: UnresolvedItem[] = [];
    let m: RegExpExecArray | null;
    const copy = new RegExp(re);
    while ((m = copy.exec(ctx.content)) !== null) {
      unresolved.push({
        ruleId: "instance.children",
        code: "BLOCKED_NO_SAFE_1TO1",
        message:
          "$children has no safe one-to-one equivalent in Vue 3. Refactor required; blocked.",
        file: ctx.relativePath,
        snippet: ctx.content.slice(Math.max(0, m.index - 20), m.index + 30),
        docUrl: "https://v3-migration.vuejs.org/breaking-changes/#removed-apis",
      });
    }
    return { content: ctx.content, changes: [], unresolved };
  },
};
