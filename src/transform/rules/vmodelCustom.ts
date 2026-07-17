import type { UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

export const vmodelCustomRule: TransformRule = {
  ruleId: "vmodel.custom",
  apply(ctx) {
    const unresolved: UnresolvedItem[] = [];
    if (/\bmodel\s*:\s*\{/.test(ctx.content)) {
      unresolved.push({
        ruleId: "vmodel.custom",
        code: "CUSTOM_MODEL_OPTION",
        message:
          "Component `model: { prop, event }` changed in Vue 3 (v-model args). Manual review required.",
        file: ctx.relativePath,
        docUrl: "https://v3-migration.vuejs.org/breaking-changes/v-model.html",
      });
    }
    return { content: ctx.content, changes: [], unresolved };
  },
};
