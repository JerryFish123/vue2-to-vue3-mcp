import type { ChangeRecord, UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * Heuristic: new Vue({...}).$mount('#app') → createApp({...}).mount('#app')
 * Also import Vue from 'vue' left as-is; suggest createApp import in unresolved if needed.
 */
export const createAppRule: TransformRule = {
  ruleId: "global.createApp",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];
    const unresolved: UnresolvedItem[] = [];

    const mountRe =
      /new\s+Vue\s*\(([\s\S]*?)\)\s*\.\$mount\s*\(([^)]*)\)/g;
    content = content.replace(mountRe, (match, options, el, offset) => {
      const after = `createApp(${options}).mount(${el})`;
      changes.push({
        ruleId: "global.createApp",
        file: ctx.relativePath,
        range: { start: offset, end: offset + match.length },
        before: match,
        after,
        rationale: "Vue 3 uses createApp().mount() instead of new Vue().$mount().",
        risk: "medium" as const,
        uiImpact: "none" as const,
        businessImpact: "possible" as const,
      });
      return after;
    });

    if (changes.some((c) => c.after.includes("createApp"))) {
      if (/import\s+Vue\s+from\s+['"]vue['"]/.test(content)) {
        content = content.replace(
          /import\s+Vue\s+from\s+['"]vue['"]/,
          (match, offset: number) => {
            const after = "import { createApp } from 'vue'";
            changes.push({
              ruleId: "global.createApp",
              file: ctx.relativePath,
              range: { start: offset, end: offset + match.length },
              before: match,
              after,
              rationale: "import Vue → { createApp }",
              risk: "medium" as const,
              uiImpact: "none" as const,
              businessImpact: "none" as const,
            });
            return after;
          },
        );
      } else if (!/import\s*\{[^}]*createApp/.test(content)) {
        changes.push({
          ruleId: "global.createApp",
          file: ctx.relativePath,
          before: "import Vue from 'vue'",
          after: "import { createApp } from 'vue'",
          rationale:
            "Reminder: ensure `import { createApp } from 'vue'` after createApp() conversion.",
          risk: "medium" as const,
          uiImpact: "none" as const,
          businessImpact: "none" as const,
        });
      }
    }

    // Vue.use / Vue.component：若本文件尚无 app，留给 globalProperties 或标审
    if (
      /\bVue\.(use|component|mixin|directive)\s*\(/.test(content) &&
      !/\bconst\s+app\s*=\s*createApp\b/.test(content)
    ) {
      unresolved.push({
        ruleId: "global.use_plugin",
        code: "GLOBAL_API_APP_SCOPE",
        message:
          "Vue.use/component/mixin/directive must move to app.use / app.component in Vue 3.",
        file: ctx.relativePath,
        docUrl: "https://v3-migration.vuejs.org/breaking-changes/global-api.html",
      });
    }

    return { content, changes, unresolved };
  },
};
