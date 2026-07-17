import type { ChangeRecord, UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * Vue.prototype.xxx = y → app.config.globalProperties.xxx = y（同文件已有 app 时改写）
 * 否则标 unresolved。
 */
export const globalPropertiesRule: TransformRule = {
  ruleId: "global.globalProperties",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];
    const unresolved: UnresolvedItem[] = [];
    const hasApp = /\bconst\s+app\s*=\s*createApp\b/.test(content);

    content = content.replace(
      /Vue\.prototype\.(\$?[\w$]+)\s*=\s*/g,
      (match, key: string, offset: number) => {
        if (!hasApp) {
          unresolved.push({
            ruleId: "global.globalProperties",
            code: "PROTOTYPE_NEEDS_APP",
            message: `Vue.prototype.${key} 需改为 app.config.globalProperties.${key}（在 createApp 之后）`,
            file: ctx.relativePath,
            snippet: match,
            docUrl:
              "https://v3-migration.vuejs.org/breaking-changes/global-api.html#vue-prototype-replaced-by-config-globalproperties",
          });
          return match;
        }
        const after = `app.config.globalProperties.${key} = `;
        changes.push({
          ruleId: "global.globalProperties",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "Vue.prototype → app.config.globalProperties",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
        return after;
      },
    );

    // Vue.use(X) → app.use(X) when app exists
    if (hasApp) {
      content = content.replace(
        /\bVue\.use\s*\(/g,
        (match, offset: number) => {
          const after = "app.use(";
          changes.push({
            ruleId: "global.globalProperties",
            file: ctx.relativePath,
            range: { start: offset, end: offset + match.length },
            before: match,
            after,
            rationale: "Vue.use → app.use",
            risk: "medium",
            uiImpact: "none",
            businessImpact: "possible",
          });
          return after;
        },
      );
      content = content.replace(
        /\bVue\.component\s*\(/g,
        (match, offset: number) => {
          const after = "app.component(";
          changes.push({
            ruleId: "global.globalProperties",
            file: ctx.relativePath,
            range: { start: offset, end: offset + match.length },
            before: match,
            after,
            rationale: "Vue.component → app.component",
            risk: "medium",
            uiImpact: "none",
            businessImpact: "possible",
          });
          return after;
        },
      );
    }

    return { content, changes, unresolved };
  },
};
