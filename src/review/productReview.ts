import fs from "node:fs";
import path from "node:path";
import type { MigrationChoices } from "../types.js";

export type ReviewSeverity = "blocker" | "warning" | "info";

export type ReviewFinding = {
  id: string;
  severity: ReviewSeverity;
  category: string;
  message: string;
  file?: string;
  hint?: string;
};

export type ProductReviewReport = {
  ok: boolean;
  score: number;
  summary_zh: string;
  findings: ReviewFinding[];
  checklist: Record<string, "pass" | "fail" | "warn" | "skip">;
  reviewedAt: string;
  projectRoot: string;
};

function walkSrc(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === "dist" ||
      entry.name === ".vue2-vue3-mcp"
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSrc(full, out);
    else if (/\.(vue|js|ts|jsx|tsx|mjs|cjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function rel(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join("/");
}

function readJson(p: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 迁移完成后对成品做静态复检（依赖/构建/残留 API / PDA） */
export function reviewProduct(
  projectRoot: string,
  choices?: MigrationChoices,
): ProductReviewReport {
  const root = path.resolve(projectRoot);
  const findings: ReviewFinding[] = [];
  const checklist: ProductReviewReport["checklist"] = {};

  const pkg = readJson(path.join(root, "package.json"));
  const deps = {
    ...((pkg?.dependencies as Record<string, string>) || {}),
    ...((pkg?.devDependencies as Record<string, string>) || {}),
  };

  // —— package.json ——
  const vueVer = String(deps.vue || "");
  if (vueVer.includes("3")) {
    checklist.vue3_dependency = "pass";
  } else {
    checklist.vue3_dependency = "fail";
    findings.push({
      id: "dep.vue3",
      severity: "blocker",
      category: "dependencies",
      message: `package.json 未声明 Vue 3（当前: ${vueVer || "无"}）`,
      file: "package.json",
    });
  }
  if (deps["element-ui"] || deps["vue-template-compiler"]) {
    checklist.no_vue2_deps = "fail";
    findings.push({
      id: "dep.vue2_leftover",
      severity: "blocker",
      category: "dependencies",
      message: "仍残留 Vue2 / Element UI 依赖",
      file: "package.json",
      hint: "移除 element-ui、vue-template-compiler、vue@2",
    });
  } else {
    checklist.no_vue2_deps = "pass";
  }

  if (choices?.uiLibrary === "element-plus") {
    checklist.ui_element_plus = deps["element-plus"] ? "pass" : "fail";
    if (!deps["element-plus"]) {
      findings.push({
        id: "dep.element_plus",
        severity: "blocker",
        category: "dependencies",
        message: "选择题为 element-plus，但 package.json 缺少依赖",
        file: "package.json",
      });
    }
  } else if (choices?.uiLibrary === "vant") {
    if (choices.epBridge || choices.uiDeferred === "vant") {
      // 桥接模式：运行时只要求 Element Plus，Vant 延期
      checklist.ui_vant4 = deps.vant ? "warn" : "skip";
      checklist.ui_element_plus = deps["element-plus"] ? "pass" : "fail";
      if (!deps["element-plus"]) {
        findings.push({
          id: "dep.ep_bridge",
          severity: "blocker",
          category: "dependencies",
          message: "选题 Vant 已延期，桥接需要 element-plus，但 package.json 缺少",
          file: "package.json",
        });
      }
      if (deps.vant) {
        findings.push({
          id: "dep.vant_redundant",
          severity: "warning",
          category: "dependencies",
          message:
            "epBridge 下仍安装了 vant，建议移除以免双库体积/样式冲突（页面仍为 el-*）",
          file: "package.json",
        });
      }
    } else {
      const v = String(deps.vant || "");
      checklist.ui_vant4 =
        v.startsWith("^4") || v.startsWith("4") ? "pass" : "fail";
      if (checklist.ui_vant4 === "fail") {
        findings.push({
          id: "dep.vant4",
          severity: "blocker",
          category: "dependencies",
          message: `期望 Vant 4，当前: ${v || "无"}`,
          file: "package.json",
        });
      }
    }
  }

  if (choices?.stateLib === "pinia") {
    checklist.state_pinia = deps.pinia ? "pass" : "fail";
  } else if (choices?.stateLib === "vuex4") {
    const v = String(deps.vuex || "");
    checklist.state_vuex4 =
      v.includes("4") ? "pass" : "fail";
  }

  const routerV = String(deps["vue-router"] || "");
  checklist.router4 = routerV.includes("4") ? "pass" : "fail";
  if (checklist.router4 === "fail") {
    findings.push({
      id: "dep.router4",
      severity: "blocker",
      category: "dependencies",
      message: `期望 vue-router 4，当前: ${routerV || "无"}`,
      file: "package.json",
    });
  }

  // —— 关键配置 ——
  const hasViteJs = fs.existsSync(path.join(root, "vite.config.js"));
  const hasViteTs = fs.existsSync(path.join(root, "vite.config.ts"));
  const hasTsconfig = fs.existsSync(path.join(root, "tsconfig.json"));
  const hasJsconfig = fs.existsSync(path.join(root, "jsconfig.json"));
  const mainJs = fs.existsSync(path.join(root, "src/main.js"));
  const mainTs = fs.existsSync(path.join(root, "src/main.ts"));
  const routerJs = fs.existsSync(path.join(root, "src/router/index.js"));
  const routerTs = fs.existsSync(path.join(root, "src/router/index.ts"));

  if (choices?.buildTool === "vite" || hasViteJs || hasViteTs) {
    checklist.vite_config = hasViteJs || hasViteTs ? "pass" : "fail";
    if (checklist.vite_config === "fail") {
      findings.push({
        id: "cfg.vite",
        severity: "blocker",
        category: "build",
        message: "缺少 vite.config.js / vite.config.ts",
      });
    }
    checklist.ts_or_js_config = hasTsconfig || hasJsconfig ? "pass" : "warn";
    if (checklist.ts_or_js_config === "warn") {
      findings.push({
        id: "cfg.tsconfig",
        severity: "warning",
        category: "build",
        message: "缺少 tsconfig.json / jsconfig.json（建议补齐路径别名）",
      });
    }
  } else {
    checklist.vite_config = "skip";
    checklist.ts_or_js_config = "skip";
  }

  checklist.main_entry = mainJs || mainTs ? "pass" : "fail";
  if (checklist.main_entry === "fail") {
    findings.push({
      id: "cfg.main",
      severity: "blocker",
      category: "entry",
      message: "缺少 src/main.js 或 src/main.ts",
    });
  }

  checklist.router_entry =
    routerJs || routerTs || !fs.existsSync(path.join(root, "src/router"))
      ? "pass"
      : "fail";

  // —— 源码残留 ——
  const files = walkSrc(path.join(root, "src"));
  const patterns: Array<{
    id: string;
    re: RegExp;
    severity: ReviewSeverity;
    message: string;
    category: string;
  }> = [
    {
      id: "api.new_vue",
      re: /\bnew\s+Vue\s*\(/,
      severity: "blocker",
      message: "仍有 new Vue(",
      category: "vue_api",
    },
    {
      id: "api.vue_use",
      re: /\bVue\.use\s*\(/,
      severity: "blocker",
      message: "仍有 Vue.use(",
      category: "vue_api",
    },
    {
      id: "api.prototype",
      re: /\bVue\.prototype\./,
      severity: "blocker",
      message: "仍有 Vue.prototype",
      category: "vue_api",
    },
    {
      id: "api.beforeDestroy",
      re: /\bbeforeDestroy\b/,
      severity: "blocker",
      message: "仍有 beforeDestroy",
      category: "vue_api",
    },
    {
      id: "api.destroyed",
      re: /\bdestroyed\s*\(/,
      severity: "blocker",
      message: "仍有 destroyed()",
      category: "vue_api",
    },
    {
      id: "api.sync",
      re: /\.sync\s*=/,
      severity: "blocker",
      message: "仍有 .sync=",
      category: "vue_api",
    },
    {
      id: "api.slot_scope",
      re: /\bslot-scope\s*=/,
      severity: "blocker",
      message: "仍有 slot-scope",
      category: "vue_api",
    },
    {
      id: "api.listeners",
      re: /\$listeners\b/,
      severity: "warning",
      message: "仍有 $listeners（Vue3 已合并进 $attrs）",
      category: "vue_api",
    },
    {
      id: "api.set",
      re: /\b(Vue\.set|this\.\$set)\s*\(/,
      severity: "warning",
      message: "仍有 Vue.set / this.$set",
      category: "vue_api",
    },
    {
      id: "api.process_env",
      re: /\bprocess\.env\./,
      severity: "warning",
      message: "仍有 process.env（Vite 应使用 import.meta.env）",
      category: "build",
    },
    {
      id: "api.require_context",
      re: /\brequire\.context\s*\(/,
      severity: "blocker",
      message: "仍有 require.context",
      category: "build",
    },
    {
      id: "api.el_icon_class",
      re: /class=["']el-icon-/,
      severity: "warning",
      message: "仍有 Element UI 图标 class",
      category: "ui",
    },
    {
      id: "api.element_ui_import",
      re: /from\s+['"]element-ui['"]/,
      severity: "blocker",
      message: "仍 import element-ui",
      category: "ui",
    },
  ];

  for (const abs of files) {
    const raw = fs.readFileSync(abs, "utf8");
    // 去掉注释，避免文案里的 new Vue( 等误报
    const text = raw
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const file = rel(root, abs);
    for (const p of patterns) {
      if (p.re.test(text)) {
        findings.push({
          id: p.id,
          severity: p.severity,
          category: p.category,
          message: p.message,
          file,
        });
      }
    }
    if (/<route\s+lang=["']yaml["']/.test(raw)) {
      findings.push({
        id: "route.yaml_block",
        severity: "info",
        category: "router",
        message: "发现 <route lang=\"yaml\">，需确认已接入自动路由插件",
        file,
        hint: "vite-plugin-pages / unplugin-vue-router",
      });
    }
  }

  checklist.no_vue2_api_residue = findings.some(
    (f) => f.category === "vue_api" && f.severity === "blocker",
  )
    ? "fail"
    : "pass";

  // —— main 入口形态 ——
  const mainPath = mainTs
    ? path.join(root, "src/main.ts")
    : mainJs
      ? path.join(root, "src/main.js")
      : null;
  if (mainPath) {
    const main = fs.readFileSync(mainPath, "utf8");
    checklist.createApp =
      /createApp\s*\(/.test(main) && !/\bnew\s+Vue\s*\(/.test(main)
        ? "pass"
        : "fail";
    checklist.app_use = /app\.use\s*\(/.test(main) ? "pass" : "warn";
    if (checklist.createApp === "fail") {
      findings.push({
        id: "entry.createApp",
        severity: "blocker",
        category: "entry",
        message: "main 未使用 createApp",
        file: rel(root, mainPath),
      });
    }

    const pagesUseMsg = files.some((abs) => {
      const t = fs.readFileSync(abs, "utf8");
      return /\$message|\$confirm|\$prompt/.test(t);
    });
    if (pagesUseMsg) {
      const ok =
        /\$message\s*=/.test(main) || /globalProperties\.\$message/.test(main);
      checklist.global_message = ok ? "pass" : "fail";
      if (!ok) {
        findings.push({
          id: "entry.global_message",
          severity: "blocker",
          category: "entry",
          message: "页面使用 $message/$confirm，但 main 未注册全局 API",
          file: rel(root, mainPath),
        });
      }
    } else {
      checklist.global_message = "skip";
    }
  } else {
    checklist.global_message = "skip";
  }

  // mock：有 mock/api-server 时 Vite 须挂插件
  const hasMockServer = fs.existsSync(path.join(root, "mock/api-server.js"));
  if (hasMockServer && (choices?.buildTool === "vite" || hasViteTs || hasViteJs)) {
    const viteCfg = hasViteTs
      ? fs.readFileSync(path.join(root, "vite.config.ts"), "utf8")
      : hasViteJs
        ? fs.readFileSync(path.join(root, "vite.config.js"), "utf8")
        : "";
    const mockOk =
      /viteMockApiPlugin|vite-plugin-mock-api|mountMockApi/.test(viteCfg) ||
      fs.existsSync(path.join(root, "vite-plugin-mock-api.ts"));
    checklist.vite_mock = mockOk ? "pass" : "fail";
    if (!mockOk) {
      findings.push({
        id: "cfg.vite_mock",
        severity: "blocker",
        category: "build",
        message: "存在 mock/api-server.js，但 Vite 未挂载 mock 插件",
        file: "vite.config.ts",
        hint: "应包含 viteMockApiPlugin()",
      });
    }
  } else {
    checklist.vite_mock = "skip";
  }

  // —— Router 4 ——
  const routerPath = routerTs
    ? path.join(root, "src/router/index.ts")
    : routerJs
      ? path.join(root, "src/router/index.js")
      : null;
  if (routerPath) {
    const r = fs.readFileSync(routerPath, "utf8");
    checklist.router_createRouter = /createRouter\s*\(/.test(r)
      ? "pass"
      : "fail";
    if (checklist.router_createRouter === "fail") {
      findings.push({
        id: "router.createRouter",
        severity: "blocker",
        category: "router",
        message: "router 未使用 createRouter（Router 4）",
        file: rel(root, routerPath),
      });
    }
  } else {
    checklist.router_createRouter = "skip";
  }

  // —— API 模式 ——
  if (choices?.apiStyle === "composition") {
    const hasSetup = files.some((f) => {
      if (!f.endsWith(".vue")) return false;
      return /<script\s[^>]*\bsetup\b/.test(fs.readFileSync(f, "utf8"));
    });
    checklist.composition_script_setup = hasSetup ? "pass" : "warn";
    if (!hasSetup) {
      findings.push({
        id: "api.script_setup",
        severity: "warning",
        category: "api_style",
        message:
          "选择题为 composition，但成品几乎无 <script setup>；Options 保留转换已完成，script setup 需继续迁移或改选 options",
      });
    }
  } else {
    checklist.composition_script_setup = "skip";
  }

  if (fs.existsSync(path.join(root, "vue.config.js"))) {
    findings.push({
      id: "cfg.vue_cli_leftover",
      severity: "blocker",
      category: "build",
      message: "仍残留 vue.config.js（Vite 工程应清理）",
      file: "vue.config.js",
    });
  }
  if (fs.existsSync(path.join(root, "public/index.html")) && (hasViteJs || hasViteTs)) {
    findings.push({
      id: "cfg.public_index_leftover",
      severity: "warning",
      category: "build",
      message: "Vite 工程仍有 public/index.html（易与根 index.html 冲突）",
      file: "public/index.html",
    });
  }

  const pkgAxios = Boolean(deps.axios);
  if (files.some((f) => /from ['"]axios['"]/.test(fs.readFileSync(f, "utf8"))) && !pkgAxios) {
    findings.push({
      id: "dep.axios",
      severity: "blocker",
      category: "dependencies",
      message: "代码使用 axios 但 package.json 未声明",
      file: "package.json",
    });
  }

  const viteCfg = hasViteTs
    ? fs.readFileSync(path.join(root, "vite.config.ts"), "utf8")
    : hasViteJs
      ? fs.readFileSync(path.join(root, "vite.config.js"), "utf8")
      : "";
  if (viteCfg) {
    const auto =
      /unplugin-auto-import|AutoImport/.test(viteCfg) ||
      /unplugin-vue-components|Components\(/.test(viteCfg);
    if (!auto) {
      findings.push({
        id: "cfg.auto_import",
        severity: "info",
        category: "build",
        message: "未检测到 unplugin-auto-import / 组件自动导入（可选）",
        hint: "可在 vite.config 接入 AutoImport + Components",
      });
      checklist.auto_import = "warn";
    } else {
      checklist.auto_import = "pass";
    }
  } else {
    checklist.auto_import = "skip";
  }

  // —— PDA / 移动端 ——
  const indexHtml = path.join(root, "index.html");
  let pdaPass = true;
  if (fs.existsSync(indexHtml)) {
    const html = fs.readFileSync(indexHtml, "utf8");
    if (!/viewport/i.test(html)) {
      pdaPass = false;
      findings.push({
        id: "pda.viewport",
        severity: "warning",
        category: "pda",
        message: "index.html 缺少 viewport meta（PDA/移动端）",
        file: "index.html",
      });
    }
    if (!/viewport-fit\s*=\s*cover/i.test(html)) {
      findings.push({
        id: "pda.safe_area",
        severity: "info",
        category: "pda",
        message: "建议 viewport-fit=cover 以兼容刘海/安全区",
        file: "index.html",
      });
    }
  } else if (choices?.buildTool === "vite") {
    pdaPass = false;
    findings.push({
      id: "pda.index_html",
      severity: "warning",
      category: "pda",
      message: "Vite 工程缺少 index.html",
    });
  }
  const hasResponsive = files.some((f) => /responsive\.(scss|css|sass)/.test(f));
  if (!hasResponsive) {
    findings.push({
      id: "pda.responsive_style",
      severity: "info",
      category: "pda",
      message: "未发现 responsive 样式文件，请确认 PDA/多端布局仍在",
    });
  }
  checklist.pda_compat = pdaPass ? "pass" : "warn";

  // —— 打分 ——
  const blockers = findings.filter((f) => f.severity === "blocker");
  const warnings = findings.filter((f) => f.severity === "warning");
  let score = 100 - blockers.length * 15 - warnings.length * 5;
  if (score < 0) score = 0;
  const ok = blockers.length === 0;

  const summary_zh = ok
    ? `成品复检通过（score=${score}）：依赖/入口/Router4/无阻断级 Vue2 残留。警告 ${warnings.length} 条。`
    : `成品复检未通过（score=${score}）：${blockers.length} 个阻断项，${warnings.length} 个警告。请先处理 blocker。`;

  return {
    ok,
    score,
    summary_zh,
    findings,
    checklist,
    reviewedAt: new Date().toISOString(),
    projectRoot: root,
  };
}
