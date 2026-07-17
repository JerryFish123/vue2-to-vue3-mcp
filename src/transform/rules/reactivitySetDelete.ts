import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/** Vue.set(obj, key, val) → obj[key] = val; Vue.delete(obj, key) → delete obj[key] */
export const reactivitySetDeleteRule: TransformRule = {
  ruleId: "reactivity.set_delete",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    const setRe =
      /Vue\.set\s*\(\s*([^,]+?)\s*,\s*([^,]+?)\s*,\s*([^)]+?)\s*\)/g;
    content = content.replace(setRe, (match, obj, key, val, offset) => {
      const after = `(${obj})[${key}] = (${val})`;
      changes.push({
        ruleId: "reactivity.set_delete",
        file: ctx.relativePath,
        range: { start: offset, end: offset + match.length },
        before: match,
        after,
        rationale: "Vue.set removed; direct assignment is reactive in Vue 3.",
        risk: "low" as const,
        uiImpact: "none" as const,
        businessImpact: "none" as const,
      });
      return after;
    });

    const delRe = /Vue\.delete\s*\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)/g;
    content = content.replace(delRe, (match, obj, key, offset) => {
      const after = `delete (${obj})[${key}]`;
      changes.push({
        ruleId: "reactivity.set_delete",
        file: ctx.relativePath,
        range: { start: offset, end: offset + match.length },
        before: match,
        after,
        rationale: "Vue.delete removed; use delete operator in Vue 3.",
        risk: "low" as const,
        uiImpact: "none" as const,
        businessImpact: "none" as const,
      });
      return after;
    });

    const thisSetRe =
      /this\.\$set\s*\(\s*([^,]+?)\s*,\s*([^,]+?)\s*,\s*([^)]+?)\s*\)/g;
    content = content.replace(thisSetRe, (match, obj, key, val, offset) => {
      const after = `(${obj})[${key}] = (${val})`;
      changes.push({
        ruleId: "reactivity.set_delete",
        file: ctx.relativePath,
        range: { start: offset, end: offset + match.length },
        before: match,
        after,
        rationale: "this.$set removed; direct assignment in Vue 3.",
        risk: "low" as const,
        uiImpact: "none" as const,
        businessImpact: "none" as const,
      });
      return after;
    });

    const thisDelRe =
      /this\.\$delete\s*\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)/g;
    content = content.replace(thisDelRe, (match, obj, key, offset) => {
      const after = `delete (${obj})[${key}]`;
      changes.push({
        ruleId: "reactivity.set_delete",
        file: ctx.relativePath,
        range: { start: offset, end: offset + match.length },
        before: match,
        after,
        rationale: "this.$delete removed; use delete operator in Vue 3.",
        risk: "low" as const,
        uiImpact: "none" as const,
        businessImpact: "none" as const,
      });
      return after;
    });

    return { content, changes, unresolved: [] };
  },
};
