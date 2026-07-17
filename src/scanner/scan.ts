import fs from "node:fs";
import path from "node:path";

export type PageInfo = {
  relativePath: string;
  kind: "view" | "component" | "entry" | "other";
};

export type ScanResult = {
  projectRoot: string;
  vueMajor: 2 | 3 | "unknown";
  bundler: "vite" | "webpack" | "vue-cli" | "unknown";
  hasVueRouter: boolean;
  hasVuex: boolean;
  hasPinia: boolean;
  uiLibraries: string[];
  pages: PageInfo[];
  routeHints: string[];
  risks: Array<{ level: string; message: string; ruleId?: string }>;
  suggestedCompat: boolean;
  /** 推荐默认选项（供选择题预填，仍须用户确认） */
  recommendedChoices: {
    buildTool: "vite" | "vue-cli" | "webpack";
    uiLibrary: "element-plus" | "vant" | "ant-design-vue" | "manual";
    stateLib: "vuex4" | "pinia";
    apiStyle: "options";
    fidelity1to1: true;
  };
};

function readPkg(projectRoot: string): Record<string, unknown> | null {
  const p = path.join(projectRoot, "package.json");
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8")) as Record<string, unknown>;
}

function depVersion(
  deps: Record<string, string> | undefined,
  name: string,
): string | undefined {
  return deps?.[name];
}

function walkVueFiles(dir: string, root: string, out: PageInfo[]): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === "dist" ||
      entry.name === ".git"
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkVueFiles(full, root, out);
      continue;
    }
    if (!entry.name.endsWith(".vue")) continue;
    const relativePath = path.relative(root, full);
    let kind: PageInfo["kind"] = "other";
    if (relativePath.includes(`${path.sep}views${path.sep}`) || relativePath.includes("/views/")) {
      kind = "view";
    } else if (
      relativePath.includes(`${path.sep}components${path.sep}`) ||
      relativePath.includes("/components/")
    ) {
      kind = "component";
    } else if (/App\.vue$/i.test(relativePath)) {
      kind = "entry";
    }
    out.push({ relativePath, kind });
  }
}

function extractRouteHints(projectRoot: string): string[] {
  const routerFile = [
    path.join(projectRoot, "src/router/index.js"),
    path.join(projectRoot, "src/router/index.ts"),
    path.join(projectRoot, "src/router.js"),
  ].find((p) => fs.existsSync(p));
  if (!routerFile) return [];
  const text = fs.readFileSync(routerFile, "utf8");
  const paths = new Set<string>();
  const re = /path\s*:\s*['"`]([^'"`]+)['"`]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) paths.add(m[1]);
  return [...paths];
}

export function scanProject(projectRoot: string): ScanResult {
  const root = path.resolve(projectRoot);
  const pkg = readPkg(root);
  const deps = {
    ...((pkg?.dependencies as Record<string, string>) ?? {}),
    ...((pkg?.devDependencies as Record<string, string>) ?? {}),
  };

  const vueVer = depVersion(deps, "vue") ?? "";
  let vueMajor: ScanResult["vueMajor"] = "unknown";
  if (vueVer.startsWith("2") || vueVer.includes("2.")) vueMajor = 2;
  else if (vueVer.startsWith("3") || vueVer.includes("3.")) vueMajor = 3;

  let bundler: ScanResult["bundler"] = "unknown";
  if (
    deps.vite ||
    fs.existsSync(path.join(root, "vite.config.js")) ||
    fs.existsSync(path.join(root, "vite.config.ts"))
  ) {
    bundler = "vite";
  } else if (
    deps["@vue/cli-service"] ||
    fs.existsSync(path.join(root, "vue.config.js"))
  ) {
    bundler = "vue-cli";
  } else if (deps.webpack) {
    bundler = "webpack";
  }

  const uiLibraries: string[] = [];
  if (deps["element-ui"]) uiLibraries.push("element-ui");
  if (deps["element-plus"]) uiLibraries.push("element-plus");
  if (deps["ant-design-vue"]) uiLibraries.push("ant-design-vue");
  if (deps.vuetify) uiLibraries.push("vuetify");
  if (deps.vant) uiLibraries.push("vant");

  const pages: PageInfo[] = [];
  walkVueFiles(path.join(root, "src"), root, pages);
  pages.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  const routeHints = extractRouteHints(root);

  const risks: ScanResult["risks"] = [];
  if (uiLibraries.includes("element-ui")) {
    risks.push({
      level: "high",
      message:
        "检测到 element-ui：需在选择题中决定是否迁移到 Element Plus（1:1 UI 约束）。",
      ruleId: "ui.element_detect",
    });
  }
  if (deps.vuex) {
    risks.push({
      level: "medium",
      message: "检测到 Vuex：选择题中决定 Vuex4 或 Pinia。",
      ruleId: "vuex.v4",
    });
  }
  if (deps["vue-router"]) {
    risks.push({
      level: "medium",
      message: "检测到 vue-router：生成侧将升到 vue-router@4。",
      ruleId: "router.v4",
    });
  }
  if (pages.filter((p) => p.kind === "view").length === 0) {
    risks.push({
      level: "medium",
      message: "未在 src/views 发现页面，将扫描全部 .vue 组件。",
      ruleId: "scan.pages",
    });
  }

  const recommendedUi: ScanResult["recommendedChoices"]["uiLibrary"] =
    uiLibraries.includes("element-ui") || uiLibraries.includes("element-plus")
      ? "element-plus"
      : uiLibraries.includes("vant")
        ? "vant"
        : uiLibraries.includes("ant-design-vue")
          ? "ant-design-vue"
          : "manual";

  return {
    projectRoot: root,
    vueMajor,
    bundler,
    hasVueRouter: Boolean(deps["vue-router"]),
    hasVuex: Boolean(deps.vuex),
    hasPinia: Boolean(deps.pinia),
    uiLibraries,
    pages,
    routeHints,
    risks,
    suggestedCompat: vueMajor === 2,
    recommendedChoices: {
      buildTool: bundler === "vite" ? "vite" : "vite",
      uiLibrary: recommendedUi,
      stateLib: deps.vuex ? "vuex4" : "pinia",
      apiStyle: "options",
      fidelity1to1: true,
    },
  };
}

export function buildChoiceQuestions(scan: ScanResult) {
  return {
    title: "请确认 Vue3 转换架构（选择题）",
    description:
      "业务逻辑 + UIUX 还原度为硬约束（无开关）。请选择构建工具、组件库、状态库与 API 风格（须 Options）。",
    scan_summary: {
      vueMajor: scan.vueMajor,
      bundler: scan.bundler,
      uiLibraries: scan.uiLibraries,
      pageCount: scan.pages.length,
      views: scan.pages.filter((p) => p.kind === "view").map((p) => p.relativePath),
      components: scan.pages
        .filter((p) => p.kind === "component")
        .map((p) => p.relativePath),
      routes: scan.routeHints,
      risks: scan.risks,
      fidelity: "always（硬约束）",
    },
    questions: [
      {
        id: "buildTool",
        label: "构建工具",
        type: "single",
        options: [
          { value: "vite", label: "Vite（推荐）" },
          { value: "vue-cli", label: "继续 Vue CLI（webpack）" },
          { value: "webpack", label: "原生 Webpack" },
        ],
        recommended: scan.recommendedChoices.buildTool,
      },
      {
        id: "uiLibrary",
        label: "Vue3 组件库",
        type: "single",
        options: [
          { value: "element-plus", label: "Element Plus（对应 Element UI）" },
          { value: "vant", label: "Vant 4" },
          { value: "ant-design-vue", label: "Ant Design Vue" },
          { value: "manual", label: "暂不自动换库（仅语法迁移，UI 库手工处理）" },
        ],
        recommended: scan.recommendedChoices.uiLibrary,
      },
      {
        id: "stateLib",
        label: "状态管理",
        type: "single",
        options: [
          { value: "vuex4", label: "Vuex 4（更接近原 Vuex）" },
          { value: "pinia", label: "Pinia" },
        ],
        recommended: scan.recommendedChoices.stateLib,
      },
      {
        id: "apiStyle",
        label: "组件 API 风格",
        type: "single",
        options: [
          { value: "options", label: "Options API（固定，保证还原度）" },
        ],
        recommended: "options",
      },
    ],
  };
}

export function createPlan(scan: ScanResult, choices?: ScanResult["recommendedChoices"] | Record<string, unknown>) {
  return {
    phases: [
      { id: 1, title: "扫描 Vue2 页面与依赖", steps: ["已完成 scan"] },
      { id: 2, title: "用户选择题确认架构", steps: ["buildTool / uiLibrary / stateLib / apiStyle（还原度硬约束）"] },
      {
        id: 3,
        title: "按选择生成 Vue3 工程",
        steps: [
          "复制到目标目录",
          "按 buildTool 写入工程配置",
          "按 uiLibrary 接入组件库",
          "转换页面/组件（Options，保证还原度）",
        ],
      },
      { id: 4, title: "验证", steps: ["build/test", "可选 UI 对比"] },
    ],
    scanSummary: {
      vueMajor: scan.vueMajor,
      bundler: scan.bundler,
      uiLibraries: scan.uiLibraries,
      pages: scan.pages.length,
    },
    choices: choices ?? null,
  };
}
