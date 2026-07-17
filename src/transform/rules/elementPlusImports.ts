import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

const NAMED_MAP: Record<string, string> = {
  Message: "ElMessage",
  MessageBox: "ElMessageBox",
  Notification: "ElNotification",
  Loading: "ElLoading",
};

/**
 * element-ui 命名导入 → element-plus（Message 等）
 */
export const elementPlusImportsRule: TransformRule = {
  ruleId: "ui.element_plus_imports",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    content = content.replace(
      /import\s*\{([^}]+)\}\s*from\s*['"]element-ui['"]/g,
      (match, body: string, offset: number) => {
        const names = body.split(",").map((s) => s.trim()).filter(Boolean);
        const mapped = names.map((n) => {
          const [orig, alias] = n.split(/\s+as\s+/).map((x) => x.trim());
          const next = NAMED_MAP[orig] || orig;
          return alias ? `${next} as ${alias}` : next;
        });
        const after = `import { ${mapped.join(", ")} } from 'element-plus'`;
        changes.push({
          ruleId: "ui.element_plus_imports",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "element-ui named import → element-plus",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
        return after;
      },
    );

    content = content.replace(
      /import\s+(\w+)\s+from\s*['"]element-ui['"]/g,
      (match, name: string, offset: number) => {
        const after = `import ${name} from 'element-plus'`;
        changes.push({
          ruleId: "ui.element_plus_imports",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "element-ui default import → element-plus",
          risk: "medium",
          uiImpact: "none",
          businessImpact: "possible",
        });
        return after;
      },
    );

    // Message.xxx → ElMessage.xxx（若已改导入名）
    if (/ElMessage\b/.test(content)) {
      content = content.replace(/\bMessage\./g, (match, offset: number) => {
        if (content.slice(Math.max(0, offset - 2), offset) === "El") return match;
        const after = "ElMessage.";
        changes.push({
          ruleId: "ui.element_plus_imports",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "Message. → ElMessage.",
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
