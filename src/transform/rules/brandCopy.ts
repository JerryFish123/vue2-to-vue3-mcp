import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/** About / 文案中的 Vue2 工程标识 → Vue3 迁移后表述 */
export const brandCopyRule: TransformRule = {
  ruleId: "copy.vue3_brand",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    const pairs: Array<[RegExp, string]> = [
      [/Vue2 Demo/g, "Vue3 Demo"],
      [/Vue 2\.6（Options API）/g, "Vue 3（Options API）"],
      [/Vue 2\.x（Options API）/g, "Vue 3（Options API）"],
      [/Vue 2 \+ Element/g, "Vue 3 + Element"],
      [/vue-router 3（懒加载 \+ meta）/g, "vue-router 4（懒加载 + meta）"],
      [/vue-router 3/g, "vue-router 4"],
      [/vuex 3（namespaced modules）/g, "Pinia / Vuex 4（兼容层）"],
      [/vuex 3/g, "Vuex 4 / Pinia"],
      [/@vue\/cli-service/g, "Vite"],
      [/npm run serve 后看 Local \/ Network/g, "npm run dev 后看 Local / Network"],
      [/业务只调 Vuex action/g, "业务只调 store action"],
      [/Vue2 专有：/g, "已迁移特征："],
      [/Vue2 特征/g, "迁移覆盖点"],
    ];

    for (const [re, after] of pairs) {
      content = content.replace(re, (match, offset: number) => {
        changes.push({
          ruleId: "copy.vue3_brand",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "更新迁移后工程文案",
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      });
    }

    return { content, changes, unresolved: [] };
  },
};
