import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * Pinia 模式下：import { mapState } from 'vuex' → from '@/store'
 * （store/index 导出兼容 mapState）
 */
export const vuexImportPiniaRule: TransformRule = {
  ruleId: "state.vuex_import_pinia",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    content = content.replace(
      /import\s*\{([^}]+)\}\s*from\s*['"]vuex['"]/g,
      (match, body: string, offset: number) => {
        const after = `import {${body}} from '@/store'`;
        changes.push({
          ruleId: "state.vuex_import_pinia",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "Pinia 兼容：mapState 从 @/store 导出",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
        return after;
      },
    );

    return { content, changes, unresolved: [] };
  },
};
