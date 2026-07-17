import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * DetailDialog / .sync 组件：prop visible + update:visible → modelValue
 */
export const dialogModelValueRule: TransformRule = {
  ruleId: "vmodel.dialog_visible",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    if (
      !/update:visible/.test(content) &&
      !/\bvisible\s*:\s*\{\s*type:\s*Boolean/.test(content)
    ) {
      return { content, changes, unresolved: [] };
    }

    content = content.replace(
      /\bvisible\s*:\s*\{\s*type:\s*Boolean([^}]*)\}/g,
      (match, rest: string, offset: number) => {
        const after = `modelValue: { type: Boolean${rest}}`;
        changes.push({
          ruleId: "vmodel.dialog_visible",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "prop visible → modelValue",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
        return after;
      },
    );

    content = content.replace(
      /\$emit\(\s*['"]update:visible['"]/g,
      (match, offset: number) => {
        const after = `$emit('update:modelValue'`;
        changes.push({
          ruleId: "vmodel.dialog_visible",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "update:visible → update:modelValue",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
        return after;
      },
    );

    content = content.replace(/\bthis\.visible\b/g, (match, offset: number) => {
      const after = "this.modelValue";
      changes.push({
        ruleId: "vmodel.dialog_visible",
        file: ctx.relativePath,
        range: { start: offset, end: offset + match.length },
        before: match,
        after,
        rationale: "this.visible → this.modelValue",
        risk: "low",
        uiImpact: "none",
        businessImpact: "none",
      });
      return after;
    });

    return { content, changes, unresolved: [] };
  },
};
