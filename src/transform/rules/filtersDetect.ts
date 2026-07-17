import type { UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/** Detect template filters; block auto-convert (needs filter body). */
export const filtersDetectRule: TransformRule = {
  ruleId: "template.filters",
  apply(ctx) {
    const unresolved: UnresolvedItem[] = [];
    // {{ expr | filter }} or v-bind with filter — conservative
    const re = /\{\{[^}]*\|[^=][^}]*\}\}|:[\w-]+\s*=\s*"[^"]*\|\s*\w+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(ctx.content)) !== null) {
      unresolved.push({
        ruleId: "template.filters",
        code: "FILTER_NEEDS_MANUAL",
        message:
          "Vue 3 removed filters. Convert to method/computed manually to preserve display.",
        file: ctx.relativePath,
        snippet: m[0],
        docUrl: "https://v3-migration.vuejs.org/breaking-changes/filters.html",
      });
    }
    // filters: { ... } in options
    if (/\bfilters\s*:/.test(ctx.content)) {
      unresolved.push({
        ruleId: "template.filters",
        code: "FILTERS_OPTION",
        message: "Options API `filters` option is removed in Vue 3.",
        file: ctx.relativePath,
        docUrl: "https://v3-migration.vuejs.org/breaking-changes/filters.html",
      });
    }
    return { content: ctx.content, changes: [], unresolved };
  },
};
