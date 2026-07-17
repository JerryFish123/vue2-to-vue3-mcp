import fs from "node:fs";
import path from "node:path";
import type { MigrationChoices } from "../types.js";
import {
  writePiniaStoreFromVuexModules,
  writeVuex4Store,
} from "./migrateStore.js";
import { VITE_MOCK_PLUGIN_SOURCE } from "./viteMockPluginTemplate.js";

export type ScaffoldOptions = {
  /** 扫描得到的源 UI 库，用于决定是否 EP 桥接 */
  sourceUiLibraries?: string[];
};

function extractRoutesFromRouter(routerSrc: string): string | null {
  if (!fs.existsSync(routerSrc)) return null;
  const text = fs.readFileSync(routerSrc, "utf8");
  const m = text.match(/const routes\s*=\s*(\[[\s\S]*?\])\s*\n/);
  return m ? m[1] : null;
}

function preserveRuntimeDeps(
  prev: Record<string, string>,
): Record<string, string> {
  const keep = ["axios", "lodash", "dayjs", "moment", "qs", "uuid"];
  const out: Record<string, string> = {};
  for (const k of keep) {
    if (prev[k]) out[k] = prev[k];
  }
  return out;
}

function rewriteEnvFiles(targetRoot: string): string[] {
  const written: string[] = [];
  for (const name of fs.readdirSync(targetRoot)) {
    if (!name.startsWith(".env")) continue;
    const p = path.join(targetRoot, name);
    if (!fs.statSync(p).isFile()) continue;
    const raw = fs.readFileSync(p, "utf8");
    const next = raw.replace(/\bVUE_APP_/g, "VITE_");
    if (next !== raw) {
      fs.writeFileSync(p, next, "utf8");
      written.push(name);
    }
  }
  return written;
}

function cleanupVueCliArtifacts(targetRoot: string): string[] {
  const removed: string[] = [];
  for (const rel of [
    "vue.config.js",
    "vue.config.ts",
    "babel.config.js",
    "babel.config.ts",
    "public/index.html",
  ]) {
    const p = path.join(targetRoot, rel);
    if (fs.existsSync(p)) {
      fs.rmSync(p, { force: true });
      removed.push(rel);
    }
  }
  return removed;
}

/** 去掉 Vue2 锁文件，强制按新 package.json 解析（否则可能缺 vite / 残留 element-ui） */
function cleanupLockfiles(targetRoot: string): string[] {
  const removed: string[] = [];
  for (const name of [
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "npm-shrinkwrap.json",
    "bun.lockb",
    "bun.lock",
  ]) {
    const p = path.join(targetRoot, name);
    if (fs.existsSync(p)) {
      fs.rmSync(p, { force: true });
      removed.push(name);
    }
  }
  return removed;
}

function resolveEpBridge(
  choices: MigrationChoices,
  sourceUiLibraries?: string[],
): boolean {
  if (typeof choices.epBridge === "boolean") return choices.epBridge;
  const libs = sourceUiLibraries || [];
  const fromElement =
    libs.includes("element-ui") || libs.includes("element-plus");
  return (
    fromElement &&
    choices.uiLibrary !== "element-plus" &&
    choices.uiLibrary !== "manual"
  );
}

function needsElementPlus(choices: MigrationChoices, epBridge: boolean): boolean {
  return choices.uiLibrary === "element-plus" || epBridge;
}

function needsVant(choices: MigrationChoices, epBridge: boolean): boolean {
  // 桥接 EP 时页面仍是 el-*：不装/不挂 Vant，避免双库冗余与样式冲突
  return choices.uiLibrary === "vant" && !epBridge;
}

function needsAntd(choices: MigrationChoices, epBridge: boolean): boolean {
  return choices.uiLibrary === "ant-design-vue" && !epBridge;
}

/** 按用户选择题写入 Vue3 工程骨架（目标目录已是源码副本） */
export function scaffoldVue3Project(
  targetRoot: string,
  choices: MigrationChoices,
  options: ScaffoldOptions = {},
): { written: string[]; epBridge: boolean } {
  const written: string[] = [];
  const epBridge = resolveEpBridge(choices, options.sourceUiLibraries);
  // 回写到 choices，供后续 transform / review 使用
  choices.epBridge = epBridge;
  if (
    epBridge &&
    (choices.uiLibrary === "vant" || choices.uiLibrary === "ant-design-vue")
  ) {
    choices.uiDeferred = choices.uiLibrary;
  } else {
    delete choices.uiDeferred;
  }

  const pkgPath = path.join(targetRoot, "package.json");
  const pkg = fs.existsSync(pkgPath)
    ? (JSON.parse(fs.readFileSync(pkgPath, "utf8")) as Record<string, unknown>)
    : { name: "vue3-migrated", private: true };

  const prevAll = {
    ...((pkg.dependencies as Record<string, string>) || {}),
    ...((pkg.devDependencies as Record<string, string>) || {}),
  };

  const dependencies: Record<string, string> = {
    vue: "^3.5.13",
    "vue-router": "^4.5.0",
    "core-js": "^3.8.3",
    mitt: "^3.0.1",
    ...preserveRuntimeDeps(prevAll),
  };
  if (!dependencies.axios) dependencies.axios = "^1.7.0";

  if (choices.stateLib === "vuex4") dependencies.vuex = "^4.1.0";
  else dependencies.pinia = "^2.3.0";

  if (needsElementPlus(choices, epBridge)) {
    dependencies["element-plus"] = "^2.9.0";
    dependencies["@element-plus/icons-vue"] = "^2.3.1";
  }
  if (needsVant(choices, epBridge)) {
    dependencies.vant = "^4.9.0";
  }
  if (needsAntd(choices, epBridge)) {
    dependencies["ant-design-vue"] = "^4.2.0";
  }

  const devDependencies: Record<string, string> = {};
  const prevDev =
    typeof pkg.devDependencies === "object" && pkg.devDependencies
      ? (pkg.devDependencies as Record<string, string>)
      : {};
  for (const [k, v] of Object.entries(prevDev)) {
    if (
      k === "vue-template-compiler" ||
      k.startsWith("@vue/cli-plugin") ||
      k === "@vue/cli-service"
    ) {
      if (choices.buildTool !== "vite") {
        if (k === "vue-template-compiler") continue;
        devDependencies[k] = v;
      }
      continue;
    }
    if (
      k === "eslint" ||
      k === "eslint-plugin-vue" ||
      k === "@babel/core" ||
      k === "@babel/eslint-parser"
    ) {
      if (choices.buildTool !== "vite") devDependencies[k] = v;
    }
    if (k === "sass") devDependencies[k] = v;
    if (k === "sass-loader" && choices.buildTool !== "vite") {
      devDependencies[k] = v;
    }
  }

  const useAutoImport =
    choices.autoImport !== false && choices.buildTool === "vite";
  const hasMock = fs.existsSync(path.join(targetRoot, "mock/api-server.js"));

  if (choices.buildTool === "vite") {
    devDependencies.vite = "^6.0.0";
    devDependencies["@vitejs/plugin-vue"] = "^5.2.0";
    devDependencies.typescript = "^5.7.0";
    devDependencies.sass = devDependencies.sass || "^1.32.7";
    if (useAutoImport) {
      devDependencies["unplugin-auto-import"] = "^0.19.0";
      devDependencies["unplugin-vue-components"] = "^0.28.0";
    }
    pkg.scripts = {
      dev: "vite",
      serve: "vite",
      build: "vite build",
      preview: "vite preview",
    };

    const resolverImports: string[] = [];
    const autoResolvers: string[] = [];
    const compResolvers: string[] = [];
    if (useAutoImport) {
      resolverImports.push(
        `import AutoImport from 'unplugin-auto-import/vite'`,
        `import Components from 'unplugin-vue-components/vite'`,
      );
      if (needsElementPlus(choices, epBridge)) {
        resolverImports.push(
          `import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'`,
        );
        autoResolvers.push("ElementPlusResolver()");
        compResolvers.push("ElementPlusResolver()");
      }
      if (needsVant(choices, epBridge)) {
        resolverImports.push(
          `import { VantResolver } from 'unplugin-vue-components/resolvers'`,
        );
        autoResolvers.push("VantResolver()");
        compResolvers.push("VantResolver()");
      }
    }

    const autoImportBlock = useAutoImport
      ? resolverImports.join("\n") + "\n"
      : "";

    const mockImport = hasMock
      ? `import { viteMockApiPlugin } from './vite-plugin-mock-api'\n`
      : "";

    const pluginsParts: string[] = ["vue()"];
    if (useAutoImport) {
      pluginsParts.push(
        `AutoImport({ resolvers: [${autoResolvers.join(", ")}] })`,
        `Components({ resolvers: [${compResolvers.join(", ")}] })`,
      );
    }
    if (hasMock) pluginsParts.push("viteMockApiPlugin()");

    const viteConfig = `import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
${autoImportBlock}${mockImport}
const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [
    ${pluginsParts.join(",\n    ")}
  ],
  resolve: {
    alias: [
      { find: '@/', replacement: path.resolve(__dirname, 'src') + '/' },
      { find: '@', replacement: path.resolve(__dirname, 'src') }
    ],
    extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json', '.vue']
  },
  server: { host: true, port: 5173 }
})
`;
    fs.writeFileSync(path.join(targetRoot, "vite.config.ts"), viteConfig, "utf8");
    written.push("vite.config.ts");
    const legacyViteJs = path.join(targetRoot, "vite.config.js");
    if (fs.existsSync(legacyViteJs)) fs.rmSync(legacyViteJs);

    if (hasMock) {
      fs.writeFileSync(
        path.join(targetRoot, "vite-plugin-mock-api.ts"),
        VITE_MOCK_PLUGIN_SOURCE,
        "utf8",
      );
      written.push("vite-plugin-mock-api.ts");
    }

    const tsconfig = {
      compilerOptions: {
        target: "ES2020",
        module: "ESNext",
        moduleResolution: "bundler",
        strict: true,
        jsx: "preserve",
        resolveJsonModule: true,
        isolatedModules: true,
        esModuleInterop: true,
        lib: ["ES2020", "DOM", "DOM.Iterable"],
        skipLibCheck: true,
        noEmit: true,
        paths: { "@/*": ["./src/*"] },
        types: ["vite/client"],
      },
      include: [
        "src/**/*.ts",
        "src/**/*.tsx",
        "src/**/*.vue",
        "vite.config.ts",
        "vite-plugin-mock-api.ts",
      ],
    };
    fs.writeFileSync(
      path.join(targetRoot, "tsconfig.json"),
      JSON.stringify(tsconfig, null, 2) + "\n",
      "utf8",
    );
    written.push("tsconfig.json");

    fs.writeFileSync(
      path.join(targetRoot, "jsconfig.json"),
      JSON.stringify(
        {
          compilerOptions: {
            baseUrl: ".",
            paths: { "@/*": ["src/*"] },
            checkJs: false,
          },
          exclude: ["node_modules", "dist"],
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    written.push("jsconfig.json");

    fs.mkdirSync(path.join(targetRoot, "src"), { recursive: true });
    fs.writeFileSync(
      path.join(targetRoot, "src/vite-env.d.ts"),
      `/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_TITLE?: string
  readonly VITE_API_BASE?: string
  readonly MODE: string
  readonly BASE_URL: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
`,
      "utf8",
    );
    written.push("src/vite-env.d.ts");

    fs.writeFileSync(
      path.join(targetRoot, "index.html"),
      `<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0,viewport-fit=cover" />
    <meta name="format-detection" content="telephone=no,email=no" />
    <title>Vue3 Migrated</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
`,
      "utf8",
    );
    written.push("index.html");

    for (const r of cleanupVueCliArtifacts(targetRoot)) {
      written.push(`removed:${r}`);
    }
    for (const r of cleanupLockfiles(targetRoot)) {
      written.push(`removed:${r}`);
    }
    for (const r of rewriteEnvFiles(targetRoot)) {
      written.push(`env:${r}`);
    }
  } else {
    pkg.scripts = {
      serve: "vue-cli-service serve",
      build: "vue-cli-service build",
      lint: "vue-cli-service lint",
    };
    devDependencies["@vue/cli-service"] = "~5.0.0";
    devDependencies["@vue/cli-plugin-babel"] = "~5.0.0";
    devDependencies["@vue/cli-plugin-router"] = "~5.0.0";
    if (choices.stateLib === "vuex4") {
      devDependencies["@vue/cli-plugin-vuex"] = "~5.0.0";
    }
    devDependencies.sass = devDependencies.sass || "^1.32.7";
    devDependencies["sass-loader"] = "^12.0.0";
  }

  pkg.dependencies = dependencies;
  pkg.devDependencies = devDependencies;
  if (typeof pkg.name === "string" && pkg.name.includes("vue2")) {
    pkg.name = pkg.name.replace("vue2", "vue3");
  }
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");
  written.push("package.json");

  if (choices.stateLib === "pinia") {
    written.push(...writePiniaStoreFromVuexModules(targetRoot).written);
  } else {
    written.push(...writeVuex4Store(targetRoot).written);
  }

  const hasFilters = fs.existsSync(path.join(targetRoot, "src/filters/index.js"));
  const hasBus = fs.existsSync(path.join(targetRoot, "src/utils/eventBus.js"));
  const hasFocus = fs.existsSync(path.join(targetRoot, "src/directives/focus.js"));
  const hasPerm = fs.existsSync(
    path.join(targetRoot, "src/directives/permission.js"),
  );

  // Pinia：单次挂载 — store.install 内部 use(pinia)
  let storeImport = "import store from './store'";
  let storeUse = "app.use(store)";
  if (choices.stateLib === "pinia") {
    storeImport = "import store from './store'";
    storeUse = "app.use(store)";
  }

  const uiBlocks = buildUiBlocks(choices, epBridge);

  const extraImports = [
    hasFilters ? "import filters from './filters'" : "",
    hasBus ? "import { installBus } from './utils/eventBus'" : "",
    hasFocus ? "import focus from './directives/focus'" : "",
    hasPerm ? "import permission from './directives/permission'" : "",
  ]
    .filter(Boolean)
    .join("\n");

  const extraSetup = [
    hasBus ? "installBus(app)" : "",
    hasFilters ? "app.config.globalProperties.$filters = filters" : "",
    hasFocus ? "app.directive('focus', focus)" : "",
    hasPerm ? "app.directive('permission', permission)" : "",
    uiBlocks.globalApi,
  ]
    .filter(Boolean)
    .join("\n");

  const main = `import { createApp } from 'vue'
${uiBlocks.imports}
import App from './App.vue'
import router from './router'
${storeImport}
import './styles/responsive.scss'
${extraImports}

const app = createApp(App)
${storeUse}
app.use(router)
${uiBlocks.use}
${extraSetup}
app.mount('#app')
`;
  fs.writeFileSync(path.join(targetRoot, "src/main.js"), main, "utf8");
  written.push("src/main.js");

  const routerSrc = path.join(targetRoot, "src/router/index.js");
  if (fs.existsSync(routerSrc)) {
    const routesLiteral =
      extractRoutesFromRouter(routerSrc) ||
      `[
  { path: '/', name: 'home', component: () => import('../views/HomeView.vue'), meta: { title: '首页' } },
  { path: '/orders', name: 'orders', component: () => import('../views/OrdersView.vue'), meta: { title: '订单' } },
  { path: '/about', name: 'about', component: () => import('../views/AboutView.vue'), meta: { title: '关于' } }
]`;
    const router = `import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'

const routes = ${routesLiteral}

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

router.afterEach((to) => {
  const title = (to.meta && to.meta.title) || 'Vue3'
  document.title = String(title) + ' · Vue3'
})

export default router
`;
    fs.writeFileSync(routerSrc, router, "utf8");
    written.push("src/router/index.js");
  }

  const metaPath = path.join(targetRoot, ".v2v3", "choices.json");
  fs.mkdirSync(path.dirname(metaPath), { recursive: true });
  fs.writeFileSync(
    metaPath,
    JSON.stringify(
      { choices, epBridge, generatedAt: new Date().toISOString() },
      null,
      2,
    ),
    "utf8",
  );
  written.push(".v2v3/choices.json");

  fs.writeFileSync(
    path.join(targetRoot, ".v2v3", "README.md"),
    `# v2v3 生成说明

- buildTool: ${choices.buildTool}
- uiLibrary: ${choices.uiLibrary}${choices.uiDeferred ? `（运行时延期，当前落地 Element Plus）` : ""}
- epBridge: ${epBridge}
- stateLib: ${choices.stateLib}
- fidelity: always
- mock: ${hasMock ? "vite-plugin-mock-api → mock/api-server.js" : "none"}

${
  choices.uiDeferred
    ? `> 选题为 ${choices.uiDeferred}，但源页面为 el-*：为避免双库体积/样式冲突，本次只接入 Element Plus。待 el→van 映射就绪后再装 ${choices.uiDeferred}。\n`
    : ""
}
请先 \`npm install\` 再 \`npm run dev\`。
`,
    "utf8",
  );
  written.push(".v2v3/README.md");

  return { written, epBridge };
}

function buildUiBlocks(
  choices: MigrationChoices,
  epBridge: boolean,
): { imports: string; use: string; globalApi: string } {
  const imports: string[] = [];
  const use: string[] = [];
  let globalApi = "";

  if (needsElementPlus(choices, epBridge)) {
    imports.push(
      `import ElementPlus from 'element-plus'`,
      `import 'element-plus/dist/index.css'`,
      `import zhCn from 'element-plus/es/locale/lang/zh-cn'`,
      `import { ElMessage, ElMessageBox } from 'element-plus'`,
    );
    use.push(`app.use(ElementPlus, { size: 'small', locale: zhCn })`);
    globalApi = `app.config.globalProperties.$message = ElMessage
app.config.globalProperties.$confirm = ElMessageBox.confirm
app.config.globalProperties.$prompt = ElMessageBox.prompt
app.config.globalProperties.$alert = ElMessageBox.alert`;
  }

  if (needsVant(choices, epBridge)) {
    imports.push(`import Vant from 'vant'`, `import 'vant/lib/index.css'`);
    if (!needsElementPlus(choices, epBridge)) {
      imports.push(
        `import { showToast, showConfirmDialog, showDialog } from 'vant'`,
      );
      globalApi = `app.config.globalProperties.$message = Object.assign(
  (opts) => showToast(typeof opts === 'string' ? opts : opts?.message || ''),
  {
    success: (m) => showToast({ message: m, type: 'success' }),
    warning: (m) => showToast({ message: m, type: 'fail' }),
    error: (m) => showToast({ message: m, type: 'fail' }),
    info: (m) => showToast(m),
  },
)
app.config.globalProperties.$confirm = (message, title, opts = {}) =>
  showConfirmDialog({ title: title || '提示', message, ...opts })
app.config.globalProperties.$prompt = async (message, title, opts = {}) => {
  // Vant 无原生 prompt；用 confirm + 简单 prompt 降级
  await showConfirmDialog({ title: title || '输入', message })
  const value = window.prompt(String(message), opts.inputValue || '')
  if (value == null) return Promise.reject('cancel')
  return { value }
}
app.config.globalProperties.$alert = (message, title) =>
  showDialog({ title: title || '提示', message })`;
    }
    use.push(`app.use(Vant)`);
  }

  if (needsAntd(choices, epBridge)) {
    imports.push(
      `import Antd from 'ant-design-vue'`,
      `import 'ant-design-vue/dist/reset.css'`,
    );
    use.push(`app.use(Antd)`);
    if (!needsElementPlus(choices, epBridge) && !needsVant(choices, epBridge)) {
      globalApi = `// ant-design-vue: 请使用 message / Modal，未自动桥接 $message`;
    }
  }

  return {
    imports: imports.join("\n"),
    use: use.join("\n"),
    globalApi,
  };
}
