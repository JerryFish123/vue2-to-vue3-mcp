import type { ChangeRecord, UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * request.js：require → import；Vuex commit 保留（由 Pinia 兼容层提供 $store/default）
 * store 必须从 @/store/vuexCompat 引入，避免 store/index↔api 循环导致 mapGetters TDZ。
 */
export const requestLayerRule: TransformRule = {
  ruleId: "build.request_layer",
  apply(ctx) {
    if (!/request\.(js|ts)$/.test(ctx.relativePath) && !ctx.relativePath.includes(`${"api"}${"/"}request`)) {
      // still allow require('@/store') anywhere
    }
    let content = ctx.content;
    const changes: ChangeRecord[] = [];
    const unresolved: UnresolvedItem[] = [];

    const isRequestFile =
      /request\.(js|ts)$/.test(ctx.relativePath.replace(/\\/g, "/")) ||
      /\/api\/request\.(js|ts)$/.test(ctx.relativePath.replace(/\\/g, "/"));

    const storeImportPath = isRequestFile ? "@/store/vuexCompat" : "@/store";

    // 已有 import store from '@/store' → 在 request 中改为 vuexCompat
    if (isRequestFile) {
      content = content.replace(
        /import\s+store\s+from\s+['"]@\/store['"]/g,
        (match, offset: number) => {
          const after = `import store from '@/store/vuexCompat'`;
          changes.push({
            ruleId: "build.request_layer",
            file: ctx.relativePath,
            range: { start: offset, end: offset + match.length },
            before: match,
            after,
            rationale: "request 从 vuexCompat 取 store，打破与 store/index 的循环依赖",
            risk: "low",
            uiImpact: "none",
            businessImpact: "none",
          });
          return after;
        },
      );
    }

    if (/require\s*\(\s*['"]@\/store['"]\s*\)/.test(content)) {
      if (!/import\s+.*\sfrom\s+['"]@\/store/.test(content)) {
        content = `import store from '${storeImportPath}'\n` + content;
        changes.push({
          ruleId: "build.request_layer",
          file: ctx.relativePath,
          before: "require('@/store')",
          after: `import store from '${storeImportPath}'`,
          rationale: "Vite ESM: require → import（request 用 vuexCompat）",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
      }
      content = content.replace(
        /require\s*\(\s*['"]@\/store['"]\s*\)(?:\.default)?/g,
        (match, offset: number) => {
          changes.push({
            ruleId: "build.request_layer",
            file: ctx.relativePath,
            range: { start: offset, end: offset + match.length },
            before: match,
            after: "store",
            rationale: "use imported store",
            risk: "low",
            uiImpact: "none",
            businessImpact: "none",
          });
          return "store";
        },
      );
    }

    if (/require\s*\(\s*['"]@\/router['"]\s*\)/.test(content)) {
      if (!/import\s+.*\sfrom\s+['"]@\/router['"]/.test(content)) {
        content = `import router from '@/router'\n` + content;
      }
      content = content.replace(
        /require\s*\(\s*['"]@\/router['"]\s*\)(?:\.default)?/g,
        "router",
      );
      changes.push({
        ruleId: "build.request_layer",
        file: ctx.relativePath,
        before: "require('@/router')",
        after: "import router from '@/router'",
        rationale: "Vite ESM: require router → import",
        risk: "medium",
        uiImpact: "none",
        businessImpact: "possible",
      });
    }

    // getStore() { return require... } → getStore() { return store }
    content = content.replace(
      /function\s+getStore\s*\(\s*\)\s*\{[\s\S]*?return\s+[^}]+\s*\}/g,
      (match, offset: number) => {
        if (!match.includes("store") && !match.includes("require")) return match;
        const after = `function getStore() {\n  return store\n}`;
        changes.push({
          ruleId: "build.request_layer",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match.slice(0, 80),
          after,
          rationale: "getStore uses ESM store",
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    content = content.replace(
      /function\s+getRouter\s*\(\s*\)\s*\{[\s\S]*?return\s+[^}]+\s*\}/g,
      (match) => {
        if (!match.includes("router") && !match.includes("require")) return match;
        return `function getRouter() {\n  return router\n}`;
      },
    );

    if (/\brequire\s*\(/.test(content)) {
      unresolved.push({
        ruleId: "build.request_layer",
        code: "REQUIRE_LEFT",
        message: "仍有 require()，Vite 下请改为 import",
        file: ctx.relativePath,
      });
    }

    return { content, changes, unresolved };
  },
};
