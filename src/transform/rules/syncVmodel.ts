import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * 通用 :foo.sync="bar" → v-model:foo="bar"
 * （Element visible.sync 已由 elementPlusTemplate 处理为 v-model）
 */
export const syncVmodelRule: TransformRule = {
  ruleId: "vmodel.sync",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    content = content.replace(
      /:([A-Za-z_][\w-]*)\.sync\s*=\s*(["'`][^"'`]+["'`]|[^\s>]+)/g,
      (match, prop: string, expr: string, offset: number) => {
        if (prop === "visible") {
          // 留给 elementPlusTemplate / 或统一成 v-model
          const after = `v-model=${expr}`;
          changes.push({
            ruleId: "vmodel.sync",
            file: ctx.relativePath,
            range: { start: offset, end: offset + match.length },
            before: match,
            after,
            rationale: ":visible.sync → v-model",
            risk: "low",
            uiImpact: "none",
            businessImpact: "none",
          });
          return after;
        }
        const after = `v-model:${prop}=${expr}`;
        changes.push({
          ruleId: "vmodel.sync",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: `.sync → v-model:${prop}`,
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
