import fs from "node:fs";
import path from "node:path";

/**
 * 把源码中的 `@/xxx` 改成相对路径，避免 Vite 对 alias 解析失败
 *（webpack/vue-cli 的 @ 在部分场景下 Vite import-analysis 会报 Does the file exist?）。
 */
export function rewriteAtAliasImports(targetRoot: string): string[] {
  const srcRoot = path.join(targetRoot, "src");
  if (!fs.existsSync(srcRoot)) return [];

  const touched: string[] = [];

  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules") continue;
        walk(full);
        continue;
      }
      if (!/\.(vue|js|ts|jsx|tsx|mjs|cjs)$/.test(entry.name)) continue;
      const before = fs.readFileSync(full, "utf8");
      const after = rewriteFileContent(before, full, srcRoot);
      if (after !== before) {
        fs.writeFileSync(full, after, "utf8");
        touched.push(path.relative(targetRoot, full));
      }
    }
  }

  walk(srcRoot);
  return touched;
}

function rewriteFileContent(
  content: string,
  absoluteFile: string,
  srcRoot: string,
): string {
  const fromDir = path.dirname(absoluteFile);

  const toRelative = (atPath: string): string => {
    // @/api/modules/order → src/api/modules/order
    const absTarget = path.resolve(srcRoot, atPath);
    let rel = path.relative(fromDir, absTarget).replace(/\\/g, "/");
    if (!rel.startsWith(".")) rel = `./${rel}`;
    return rel;
  };

  // from '@/xxx' / from "@/xxx"
  let next = content.replace(
    /from\s+(['"])@\/([^'"]+)\1/g,
    (_m, q: string, atPath: string) => `from ${q}${toRelative(atPath)}${q}`,
  );

  // import('@/xxx') / import("@/xxx")
  next = next.replace(
    /import\s*\(\s*(['"])@\/([^'"]+)\1\s*\)/g,
    (_m, q: string, atPath: string) => `import(${q}${toRelative(atPath)}${q})`,
  );

  // export ... from '@/xxx'
  next = next.replace(
    /export\s+([^\n]*?)\s+from\s+(['"])@\/([^'"]+)\2/g,
    (_m, mid: string, q: string, atPath: string) =>
      `export ${mid} from ${q}${toRelative(atPath)}${q}`,
  );

  // require('@/xxx') 兜底
  next = next.replace(
    /require\s*\(\s*(['"])@\/([^'"]+)\1\s*\)/g,
    (_m, q: string, atPath: string) => `require(${q}${toRelative(atPath)}${q})`,
  );

  return next;
}
