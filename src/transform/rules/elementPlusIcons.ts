import type { ChangeRecord, UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/** Element UI class / icon 属性 → Element Plus Icons（保持位置与含义） */
const ICON_MAP: Record<string, string> = {
  "el-icon-s-unfold": "Fold",
  "el-icon-s-fold": "Expand",
  "el-icon-s-home": "HomeFilled",
  "el-icon-s-order": "List",
  "el-icon-info": "InfoFilled",
  "el-icon-plus": "Plus",
  "el-icon-close": "Close",
  "el-icon-edit": "Edit",
  "el-icon-delete": "Delete",
  "el-icon-search": "Search",
  "el-icon-refresh": "Refresh",
  "el-icon-goods": "Goods",
  "el-icon-user": "User",
  "el-icon-setting": "Setting",
};

function injectIconImports(content: string, icons: string[]): string {
  if (icons.length === 0) return content;
  const uniq = [...new Set(icons)].sort();
  const importLine = `import { ${uniq.join(", ")} } from '@element-plus/icons-vue'\n`;

  if (/from ['"]@element-plus\/icons-vue['"]/.test(content)) {
    // 合并进已有 import
    content = content.replace(
      /import\s*\{([^}]+)\}\s*from\s*['"]@element-plus\/icons-vue['"]/,
      (_m, body: string) => {
        const existing = body
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const merged = [...new Set([...existing, ...uniq])].sort();
        return `import { ${merged.join(", ")} } from '@element-plus/icons-vue'`;
      },
    );
  } else if (/<script\b[^>]*>/.test(content)) {
    content = content.replace(/(<script\b[^>]*>\n?)/, `$1${importLine}`);
  } else {
    return content;
  }

  if (/components\s*:\s*\{/.test(content)) {
    const missing = uniq.filter((name) => {
      const re = new RegExp(`\\b${name}\\b`);
      const compBlock = content.match(/components\s*:\s*\{[^}]*\}/);
      return !compBlock || !re.test(compBlock[0]);
    });
    if (missing.length) {
      content = content.replace(/components\s*:\s*\{/, (m) => {
        return `${m}\n    ${missing.join(", ")},`;
      });
    }
  } else if (/export default\s*\{/.test(content)) {
    content = content.replace(
      /export default\s*\{/,
      `export default {\n  components: { ${uniq.join(", ")} },`,
    );
  }

  return content;
}

export const elementPlusIconsRule: TransformRule = {
  ruleId: "ui.element_plus_icons",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];
    const unresolved: UnresolvedItem[] = [];
    const used: string[] = [];

    // <i class="el-icon-xxx" /> 或 <i class="el-icon-xxx"></i>
    content = content.replace(
      /<i\s+class=["'](el-icon-[a-z0-9-]+)["']\s*(?:\/>|><\/i>)/gi,
      (match, cls: string, offset: number) => {
        const name = ICON_MAP[cls];
        if (!name) {
          unresolved.push({
            ruleId: "ui.element_plus_icons",
            code: "ICON_UNMAPPED",
            message: `未映射图标 ${cls}，请手工改为 el-icon 组件`,
            file: ctx.relativePath,
            snippet: match,
          });
          return match;
        }
        used.push(name);
        const after = `<el-icon><${name} /></el-icon>`;
        changes.push({
          ruleId: "ui.element_plus_icons",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: `Element Plus: ${cls} → ${name}`,
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    // <i :class="item.icon" /> → <el-icon><component :is="item.icon" /></el-icon>
    content = content.replace(
      /<i\s+:class=["']([^"']+)["']\s*(?:\/>|><\/i>)/gi,
      (match, expr: string, offset: number) => {
        const after = `<el-icon><component :is="${expr}" /></el-icon>`;
        changes.push({
          ruleId: "ui.element_plus_icons",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: "动态 el-icon class → el-icon + component :is",
          risk: "medium",
          uiImpact: "possible",
          businessImpact: "none",
        });
        return after;
      },
    );

    // icon="el-icon-xxx" on el-button → :icon="Plus"
    content = content.replace(
      /(\s)icon=["'](el-icon-[a-z0-9-]+)["']/gi,
      (match, sp: string, cls: string, offset: number) => {
        const name = ICON_MAP[cls];
        if (!name) {
          unresolved.push({
            ruleId: "ui.element_plus_icons",
            code: "ICON_UNMAPPED",
            message: `未映射图标属性 ${cls}`,
            file: ctx.relativePath,
            snippet: match,
          });
          return match;
        }
        used.push(name);
        const after = `${sp}:icon="${name}"`;
        changes.push({
          ruleId: "ui.element_plus_icons",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match.trim(),
          after: after.trim(),
          rationale: `Element Plus button icon → :icon="${name}"`,
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    // data / router meta 里的 'el-icon-xxx' 字符串 → 组件名
    content = content.replace(
      /(['"])(el-icon-[a-z0-9-]+)\1/gi,
      (match, q: string, cls: string, offset: number) => {
        const name = ICON_MAP[cls.toLowerCase()];
        if (!name) {
          unresolved.push({
            ruleId: "ui.element_plus_icons",
            code: "ICON_UNMAPPED",
            message: `未映射图标字符串 ${cls}`,
            file: ctx.relativePath,
            snippet: match,
          });
          return match;
        }
        used.push(name);
        const after = `${q}${name}${q}`;
        changes.push({
          ruleId: "ui.element_plus_icons",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after,
          rationale: `图标字符串 ${cls} → ${name}`,
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return after;
      },
    );

    if (/Element UI/.test(content)) {
      content = content.replace(/Element UI/g, (match, offset: number) => {
        changes.push({
          ruleId: "ui.element_plus_icons",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after: "Element Plus",
          rationale: "组件库标识随迁移更新",
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return "Element Plus";
      });
    }

    if (used.length > 0) {
      const before = content;
      content = injectIconImports(content, used);
      if (content !== before) {
        changes.push({
          ruleId: "ui.element_plus_icons",
          file: ctx.relativePath,
          before: "script imports",
          after: `import { ${[...new Set(used)].join(", ")} } from '@element-plus/icons-vue'`,
          rationale: "注入 Element Plus Icons 引用",
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
      }
    }

    return { content, changes, unresolved };
  },
};
