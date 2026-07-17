import type { MigrationChoices } from "../types.js";
import type { ScanResult } from "../scanner/scan.js";

export type ChoiceIssue = {
  level: "error" | "warning";
  code: string;
  message: string;
};

/**
 * 校验选择题。
 * 还原度（业务+UIUX）为产品硬约束，不再可选。
 * UI 库选择只提醒、不阻断。
 */
export function validateChoices(
  choices: MigrationChoices,
  scan: ScanResult,
): { ok: boolean; issues: ChoiceIssue[]; matchesRecommended: boolean } {
  const issues: ChoiceIssue[] = [];
  const rec = scan.recommendedChoices;

  const matchesRecommended =
    choices.buildTool === rec.buildTool &&
    choices.uiLibrary === rec.uiLibrary &&
    choices.stateLib === rec.stateLib &&
    choices.apiStyle === "options";

  if (choices.apiStyle === "composition") {
    issues.push({
      level: "error",
      code: "COMPOSITION_VS_FIDELITY",
      message:
        "本 MCP 固定保证业务+UIUX 还原度，请使用 Options API（禁止 Composition）。",
    });
  }

  if (
    scan.uiLibraries.includes("element-ui") &&
    choices.uiLibrary === "vant"
  ) {
    issues.push({
      level: "warning",
      code: "UI_LIB_MISMATCH",
      message:
        "源为 Element UI、目标选 Vant：将桥接 Element Plus 落地 el-*（不装 Vant，避免双库冗余）。选题记为 uiDeferred=vant，待组件映射后再接入。",
    });
  }

  if (
    scan.uiLibraries.includes("element-ui") &&
    choices.uiLibrary === "ant-design-vue"
  ) {
    issues.push({
      level: "warning",
      code: "UI_LIB_MISMATCH",
      message:
        "源为 Element UI、目标选 Ant Design Vue：将桥接 Element Plus 落地 el-*（不装 Ant，避免双库冗余）。选题记为 uiDeferred。",
    });
  }

  if (choices.uiLibrary === "manual") {
    issues.push({
      level: "warning",
      code: "UI_MANUAL",
      message:
        "选择了「暂不自动换库」：入口/语法迁移照常进行，UI 库接入需人工处理。",
    });
  }

  if (scan.hasVuex && choices.stateLib === "pinia") {
    issues.push({
      level: "warning",
      code: "STATE_LIB_DEVIATION",
      message:
        "源项目使用 Vuex：选 Pinia 仍允许转换继续，store 会改为 defineStore。更贴近原写法可选 vuex4。",
    });
  }

  if (!matchesRecommended) {
    issues.push({
      level: "warning",
      code: "DEVIATE_FROM_RECOMMENDED",
      message: `与扫描推荐不完全一致（推荐: build=${rec.buildTool}, ui=${rec.uiLibrary}, state=${rec.stateLib}, api=options）。仅提醒，不阻断生成。`,
    });
  }

  const ok = !issues.some((i) => i.level === "error");
  return { ok, issues, matchesRecommended };
}

export function recommendedPayload(scan: ScanResult): MigrationChoices {
  return {
    buildTool: scan.recommendedChoices.buildTool,
    uiLibrary: scan.recommendedChoices.uiLibrary,
    stateLib: scan.recommendedChoices.stateLib,
    apiStyle: "options",
    fidelity1to1: true,
  };
}
