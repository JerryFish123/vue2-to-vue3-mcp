import type { ChangeRecord, UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * 常见自定义 v-model：props value + $emit('input') → modelValue + update:modelValue
 * （保守改写，复杂 model:{} 仍由 vmodel.custom 标审）
 */
export const vmodelValueRule: TransformRule = {
  ruleId: "vmodel.value_input",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];
    const unresolved: UnresolvedItem[] = [];

    if (!ctx.relativePath.endsWith(".vue")) {
      return { content, changes, unresolved };
    }

    // props: ['value'] / props: { value: ...
    const hadValueProp =
      /props\s*:\s*\[[^\]]*['"]value['"]/.test(content) ||
      /props\s*:\s*\{[^}]*\bvalue\s*:/.test(content);

    if (hadValueProp) {
      content = content.replace(
        /(\bprops\s*:\s*\[[^\]]*)(['"])value\2/,
        (match, head: string, q: string, offset: number) => {
          const after = `${head}${q}modelValue${q}`;
          changes.push({
            ruleId: "vmodel.value_input",
            file: ctx.relativePath,
            range: { start: offset, end: offset + match.length },
            before: match,
            after,
            rationale: "prop value → modelValue",
            risk: "medium",
            uiImpact: "none",
            businessImpact: "possible",
          });
          return after;
        },
      );
      content = content.replace(
        /(\bprops\s*:\s*\{[^}]*)\bvalue(\s*:)/,
        (match, head: string, colon: string, offset: number) => {
          const after = `${head}modelValue${colon}`;
          changes.push({
            ruleId: "vmodel.value_input",
            file: ctx.relativePath,
            range: { start: offset, end: offset + match.length },
            before: match,
            after,
            rationale: "prop value → modelValue",
            risk: "medium",
            uiImpact: "none",
            businessImpact: "possible",
          });
          return after;
        },
      );

      // this.value → this.modelValue（仅当改过 prop 时）
      content = content.replace(/\bthis\.value\b/g, (match, offset: number) => {
        const after = "this.modelValue";
        changes.push({
          ruleId: "vmodel.value_input",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "this.value → this.modelValue",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
        return after;
      });

      // watch: { value: { ... } } → modelValue（与 prop 对齐）
      content = content.replace(
        /(\bwatch\s*:\s*\{[\s\S]*?)(\n[ \t]*)value(\s*:\s*\{)/,
        (match, head: string, ws: string, rest: string, offset: number) => {
          const after = `${head}${ws}modelValue${rest}`;
          changes.push({
            ruleId: "vmodel.value_input",
            file: ctx.relativePath,
            range: { start: offset, end: offset + match.length },
            before: "watch.value",
            after: "watch.modelValue",
            rationale: "watch value → modelValue（与 prop 对齐）",
            risk: "medium",
            uiImpact: "none",
            businessImpact: "possible",
          });
          return after;
        },
      );
    }

    content = content.replace(
      /\$emit\s*\(\s*(['"])input\1\s*,/g,
      (match, q: string, offset: number) => {
        const after = `$emit(${q}update:modelValue${q},`;
        changes.push({
          ruleId: "vmodel.value_input",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "$emit('input') → update:modelValue",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
        return after;
      },
    );

    if (/\$emit\s*\(\s*['"]input['"]/.test(content) && !hadValueProp) {
      unresolved.push({
        ruleId: "vmodel.value_input",
        code: "EMIT_INPUT_REVIEW",
        message: "存在 $emit('input') 但未识别 value prop，请确认是否应改为 update:modelValue",
        file: ctx.relativePath,
      });
    }

    return { content, changes, unresolved };
  },
};
