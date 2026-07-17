import type { ChangeRecord, UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/** process.env.VUE_APP_* / NODE_ENV → import.meta.env；require.context → import.meta.glob */
export const envAndGlobRule: TransformRule = {
  ruleId: "build.env_glob",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];
    const unresolved: UnresolvedItem[] = [];

    content = content.replace(
      /\bprocess\.env\.NODE_ENV\b/g,
      (match, offset: number) => {
        const after = "import.meta.env.MODE";
        changes.push({
          ruleId: "build.env_glob",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "Vite: process.env.NODE_ENV → import.meta.env.MODE",
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    content = content.replace(
      /\bprocess\.env\.BASE_URL\b/g,
      (match, offset: number) => {
        const after = "import.meta.env.BASE_URL";
        changes.push({
          ruleId: "build.env_glob",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "Vite: BASE_URL → import.meta.env.BASE_URL",
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    content = content.replace(
      /\bprocess\.env\.(VUE_APP_[\w]+)\b/g,
      (match, name: string, offset: number) => {
        const viteName = name.replace(/^VUE_APP_/, "VITE_");
        const after = `import.meta.env.${viteName}`;
        changes.push({
          ruleId: "build.env_glob",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: `Vite: ${name} → import.meta.env.${viteName}（请同步改 .env 前缀）`,
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
        return after;
      },
    );

    // require.context('./dir', false, /\.vue$/) → import.meta.glob
    content = content.replace(
      /require\.context\s*\(\s*(['"`][^'"`]+['"`])\s*,\s*(true|false)\s*,\s*(\/.*?\/[gimsuy]*)\s*\)/g,
      (match, dir: string, recursive: string, re: string, offset: number) => {
        const eager = "true";
        const after = `import.meta.glob(${dir}, { eager: ${eager}, import: 'default' }) /* was require.context recursive=${recursive} ${re} — 请按需调整 */`;
        changes.push({
          ruleId: "build.env_glob",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "Webpack require.context → import.meta.glob（需手工核对用法）",
          risk: "high",
          uiImpact: "none",
          businessImpact: "possible",
        });
        unresolved.push({
          ruleId: "build.env_glob",
          code: "REQUIRE_CONTEXT_REVIEW",
          message:
            "require.context 已改为 import.meta.glob 草稿，返回值 API 不同，请手工核对遍历逻辑",
          file: ctx.relativePath,
          snippet: after.slice(0, 120),
        });
        return after;
      },
    );

    if (/\brequire\.context\s*\(/.test(content)) {
      unresolved.push({
        ruleId: "build.env_glob",
        code: "REQUIRE_CONTEXT_UNPARSED",
        message: "仍有 require.context，未能自动改写，请改为 import.meta.glob",
        file: ctx.relativePath,
      });
    }

    return { content, changes, unresolved };
  },
};
