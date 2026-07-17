import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  toolGenerateVue3Project,
  toolMigrateProject,
  toolScanProject,
  toolSubmitMigrationChoices,
} from "./service.js";
import { convertFileContent } from "./transform/pipeline.js";
import { validateChoices } from "./choices/validateChoices.js";
import { scanProject } from "./scanner/scan.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const fixturesDir = path.join(root, "fixtures");

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function runFixture(caseId: string): void {
  const dir = path.join(fixturesDir, caseId);
  const input = path.join(dir, "input.vue");
  const expected = path.join(dir, "expected.vue");
  const result = convertFileContent(dir, input);
  const exp = fs.readFileSync(expected, "utf8");
  assert(result.preview.preview === exp, `[${caseId}] preview mismatch`);
  console.log(`[smoke] fixture OK: ${caseId}`);
}

async function runChoicesGate(): Promise<void> {
  const tmpSrc = path.join(root, ".smoke-src");
  const tmpDst = path.join(root, ".smoke-dst");
  fs.rmSync(tmpSrc, { recursive: true, force: true });
  fs.rmSync(tmpDst, { recursive: true, force: true });
  fs.mkdirSync(path.join(tmpSrc, "src/views"), { recursive: true });
  fs.writeFileSync(
    path.join(tmpSrc, "package.json"),
    JSON.stringify({
      name: "smoke-src",
      dependencies: { vue: "^2.7.0", "element-ui": "^2.15.0", vuex: "^3.6.0", "vue-router": "^3.5.0" },
    }),
  );
  // 模拟 Vue2 锁文件：若被复制会导致目标工程按旧树安装、缺 vite
  fs.writeFileSync(
    path.join(tmpSrc, "package-lock.json"),
    JSON.stringify({
      name: "smoke-src",
      lockfileVersion: 2,
      packages: {
        "": { dependencies: { "element-ui": "^2.15.0" } },
        "node_modules/element-ui": { version: "2.15.14" },
      },
    }),
  );
  fs.writeFileSync(
    path.join(tmpSrc, "src/views/Home.vue"),
    `<template><div>{{x}}</div></template>
<script>
export default { data(){return{x:1}}, beforeDestroy(){ this.x=0 } }
</script>
`,
  );
  fs.writeFileSync(path.join(tmpSrc, "src/main.js"), "import Vue from 'vue'\n");
  fs.writeFileSync(
    path.join(tmpSrc, "src/App.vue"),
    `<template><router-view/></template><script>export default { name:'App' }</script>\n`,
  );

  const scan = toolScanProject(tmpSrc);
  assert(scan.status === "WaitingForChoices", `want WaitingForChoices got ${scan.status}`);
  assert(scan.data && (scan.data as { choice_questions?: unknown }).choice_questions, "missing questions");

  const noConfirm = toolSubmitMigrationChoices({
    projectRoot: tmpSrc,
    runId: scan.runId,
    choices: {
      buildTool: "vite",
      uiLibrary: "element-plus",
      stateLib: "vuex4",
      apiStyle: "options",
    },
  });
  assert(
    !noConfirm.ok && noConfirm.error?.code === "USER_CONFIRM_REQUIRED",
    "submit without userConfirmed must fail",
  );

  const coerced = toolSubmitMigrationChoices({
    projectRoot: tmpSrc,
    runId: scan.runId,
    userConfirmed: true,
    choices: {
      buildTool: "vite",
      uiLibrary: "vant",
      stateLib: "pinia",
      apiStyle: "composition",
    },
  });
  assert(
    coerced.ok && coerced.status === "ChoicesLocked",
    `composition must coerce to options and lock, got ${coerced.error?.code}`,
  );
  const coercedChoices = (coerced.data as { choices?: { apiStyle?: string } })
    ?.choices;
  assert(
    coercedChoices?.apiStyle === "options",
    "normalize must force apiStyle=options",
  );

  const scanInfo = scanProject(tmpSrc);
  const v = validateChoices(
    {
      buildTool: "vite",
      uiLibrary: "element-plus",
      stateLib: "vuex4",
      apiStyle: "options",
      fidelity1to1: true,
    },
    scanInfo,
  );
  assert(v.ok, "recommended combo should be valid");

  const skipViaMigrate = await toolMigrateProject({
    sourceRoot: tmpSrc,
    targetRoot: tmpDst,
    choices: {
      buildTool: "vite",
      uiLibrary: "element-plus",
      stateLib: "vuex4",
      apiStyle: "options",
    },
  });
  assert(
    !skipViaMigrate.ok && skipViaMigrate.error?.code === "CHOICES_MUST_ELICIT",
    "migrate_project.choices must be rejected",
  );
  assert(!fs.existsSync(path.join(tmpDst, "package.json")), "must not generate before user choice");

  const submitted = toolSubmitMigrationChoices({
    projectRoot: tmpSrc,
    runId: scan.runId,
    userConfirmed: true,
    choices: {
      buildTool: "vite",
      uiLibrary: "element-plus",
      stateLib: "vuex4",
      apiStyle: "options",
    },
  });
  assert(submitted.status === "ChoicesLocked", `want ChoicesLocked got ${submitted.status}`);

  // Pinia 应为 warning 可锁定
  const piniaSubmit = toolSubmitMigrationChoices({
    projectRoot: tmpSrc,
    runId: scan.runId,
    userConfirmed: true,
    choices: {
      buildTool: "vite",
      uiLibrary: "element-plus",
      stateLib: "pinia",
      apiStyle: "options",
    },
  });
  assert(
    piniaSubmit.ok && piniaSubmit.status === "ChoicesLocked",
    `pinia should lock, got ${piniaSubmit.error?.code} ${piniaSubmit.status}`,
  );

  // 生成前改回 vuex4 推荐组合，保持后续产物断言稳定
  toolSubmitMigrationChoices({
    projectRoot: tmpSrc,
    runId: scan.runId,
    userConfirmed: true,
    choices: {
      buildTool: "vite",
      uiLibrary: "element-plus",
      stateLib: "vuex4",
      apiStyle: "options",
    },
  });

  const gen = toolGenerateVue3Project({
    sourceRoot: tmpSrc,
    targetRoot: tmpDst,
    runId: scan.runId,
  });
  assert(gen.ok, `generate failed: ${JSON.stringify(gen.error || gen.data)}`);
  assert(fs.existsSync(path.join(tmpDst, "package.json")), "dst package missing");
  assert(fs.existsSync(path.join(tmpDst, "vite.config.ts")), "vite.config.ts missing");
  assert(fs.existsSync(path.join(tmpDst, "tsconfig.json")), "tsconfig missing");
  assert(
    !fs.existsSync(path.join(tmpDst, "package-lock.json")),
    "Vue2 package-lock must not be copied (breaks vite install)",
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(tmpDst, "package.json"), "utf8"));
  assert(String(pkg.dependencies.vue).includes("3"), "vue3 not set");
  assert(pkg.dependencies["element-plus"], "element-plus not set");
  assert(pkg.devDependencies?.vite, "vite must be in package.json");

  // 业务页必须已写回目标 src（不能只停在 preview）
  const home = fs.readFileSync(path.join(tmpDst, "src/views/Home.vue"), "utf8");
  assert(home.includes("beforeUnmount"), "Home.vue should be materialized with beforeUnmount");
  assert(!home.includes("beforeDestroy"), "Home.vue should not keep beforeDestroy");
  const data = gen.data as {
    materializedFiles?: string[];
    page_check?: string[];
    productReview?: { ok?: boolean; summary_zh?: string };
  };
  assert(
    (data.materializedFiles || []).some((f) => f.includes("Home.vue")),
    "materializedFiles should include Home.vue",
  );
  assert(!(data.page_check && data.page_check.length), `page_check: ${data.page_check}`);
  assert(data.productReview, "productReview missing after generate");
  assert(data.productReview?.ok, `productReview failed: ${data.productReview?.summary_zh}`);
  assert(gen.status === "Reviewed", `want Reviewed got ${gen.status}`);

  // Vant + Element 源：须桥接 EP，且注册 $message；有 mock 时挂 Vite 插件
  fs.mkdirSync(path.join(tmpSrc, "mock"), { recursive: true });
  fs.writeFileSync(
    path.join(tmpSrc, "mock/api-server.js"),
    `function mountMockApi(app){ app.get('/api/health',(req,res)=>res.json({ok:1})) }\nmodule.exports={mountMockApi}\n`,
  );
  const tmpDstVant = path.join(root, ".smoke-dst-vant");
  fs.rmSync(tmpDstVant, { recursive: true, force: true });
  toolSubmitMigrationChoices({
    projectRoot: tmpSrc,
    runId: scan.runId,
    userConfirmed: true,
    choices: {
      buildTool: "vite",
      uiLibrary: "vant",
      stateLib: "pinia",
      apiStyle: "options",
    },
  });
  const genVant = toolGenerateVue3Project({
    sourceRoot: tmpSrc,
    targetRoot: tmpDstVant,
    runId: scan.runId,
  });
  assert(genVant.ok, `vant generate failed: ${JSON.stringify(genVant.error || genVant)}`);
  const pkgV = JSON.parse(
    fs.readFileSync(path.join(tmpDstVant, "package.json"), "utf8"),
  );
  assert(!pkgV.dependencies.vant, "epBridge must NOT install vant (avoid dual UI)");
  assert(pkgV.dependencies["element-plus"], "ep bridge missing when source is element-ui");
  const mainV = fs.readFileSync(path.join(tmpDstVant, "src/main.js"), "utf8");
  assert(mainV.includes("$message"), "main must register $message");
  assert(!mainV.includes("from 'vant'"), "main must not import vant under epBridge");
  assert(!mainV.includes("app.use(createPinia())"), "pinia should not double-mount in main");
  assert(
    fs.existsSync(path.join(tmpDstVant, "vite-plugin-mock-api.ts")),
    "mock plugin missing",
  );
  const viteV = fs.readFileSync(path.join(tmpDstVant, "vite.config.ts"), "utf8");
  assert(viteV.includes("viteMockApiPlugin"), "vite must use mock plugin");
  const storeV = fs.readFileSync(path.join(tmpDstVant, "src/store/index.js"), "utf8");
  assert(!storeV.includes("createAppStore"), "createAppStore should be removed");
  // 有 modules 时 pinia 挂在 vuexCompat；无 modules 时在 index
  const compatPath = path.join(tmpDstVant, "src/store/vuexCompat.js");
  if (fs.existsSync(compatPath)) {
    const compatV = fs.readFileSync(compatPath, "utf8");
    assert(compatV.includes("export const storeMap"), "storeMap must be in vuexCompat");
    assert(
      /export function mapGetters/.test(compatV),
      "mapGetters must live in vuexCompat (cycle-safe)",
    );
    assert(compatV.includes("app.use(pinia)"), "vuexCompat install should mount pinia");
  } else {
    assert(storeV.includes("app.use(pinia)"), "store install should mount pinia");
  }

  fs.rmSync(tmpSrc, { recursive: true, force: true });
  fs.rmSync(tmpDst, { recursive: true, force: true });
  fs.rmSync(tmpDstVant, { recursive: true, force: true });
  console.log("[smoke] choices→generate→review OK");
}

async function main(): Promise<void> {
  for (const c of fs.readdirSync(fixturesDir, { withFileTypes: true })) {
    if (c.isDirectory()) runFixture(c.name);
  }
  await runChoicesGate();
  console.log("[smoke] all passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
