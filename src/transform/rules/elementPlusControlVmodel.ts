import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * Element UI → Plus：表单控件 :value + @input → :modelValue + @update:modelValue
 *（比盲目合成 v-model 更安全：store 只读属性仍可用 update 回调）
 */
export const elementPlusControlVmodelRule: TransformRule = {
  ruleId: "ui.element_plus_control_vmodel",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    if (!ctx.relativePath.endsWith(".vue")) {
      return { content, changes, unresolved: [] };
    }

    // <el-xxx ... :value="A" ... @input="B" ...> 或属性顺序相反
    content = content.replace(
      /<(el-[\w-]+)([^>]*?):value\s*=\s*(["'`][^"'`]+["'`])([^>]*?)@input\s*=\s*(["'`][^"'`]+["'`])([^>]*?)(\/?)>/gi,
      (
        match,
        tag: string,
        pre: string,
        valExpr: string,
        mid: string,
        handler: string,
        post: string,
        slash: string,
        offset: number,
      ) => {
        const after = `<${tag}${pre}:modelValue=${valExpr}${mid}@update:modelValue=${handler}${post}${slash}>`;
        changes.push({
          ruleId: "ui.element_plus_control_vmodel",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: `${tag} :value/@input → :modelValue/@update:modelValue`,
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    content = content.replace(
      /<(el-[\w-]+)([^>]*?)@input\s*=\s*(["'`][^"'`]+["'`])([^>]*?):value\s*=\s*(["'`][^"'`]+["'`])([^>]*?)(\/?)>/gi,
      (
        match,
        tag: string,
        pre: string,
        handler: string,
        mid: string,
        valExpr: string,
        post: string,
        slash: string,
        offset: number,
      ) => {
        const after = `<${tag}${pre}@update:modelValue=${handler}${mid}:modelValue=${valExpr}${post}${slash}>`;
        changes.push({
          ruleId: "ui.element_plus_control_vmodel",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: `${tag} @input/:value → @update:modelValue/:modelValue`,
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    // 只读/单向展示：:value= → :modelValue=（无 @input 时，如 disabled input）
    content = content.replace(
      /<(el-(?:input|switch|radio-group|checkbox|checkbox-group|select|slider|rate|color-picker|transfer|cascader|time-picker|date-picker|input-number))(\s[^>]*?):value(\s*=)/gi,
      (match, tag: string, mid: string, eq: string, offset: number) => {
        if (/:modelValue\s*=/.test(match) || /v-model\s*=/.test(match)) {
          return match;
        }
        const after = `<${tag}${mid}:modelValue${eq}`;
        changes.push({
          ruleId: "ui.element_plus_control_vmodel",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: `${tag} :value → :modelValue`,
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
