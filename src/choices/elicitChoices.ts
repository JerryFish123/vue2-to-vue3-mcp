import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { ElicitRequestFormParams } from "@modelcontextprotocol/sdk/types.js";
import type { MigrationChoices } from "../types.js";
import type { ScanResult } from "../scanner/scan.js";
import { recommendedPayload, validateChoices } from "./validateChoices.js";

export type ElicitChoicesResult =
  | {
      ok: true;
      choices: MigrationChoices;
      via: "elicitation";
      validation: ReturnType<typeof validateChoices>;
    }
  | { ok: false; reason: string; via: "fallback" };

function asEnum(
  v: unknown,
  allowed: string[],
  fallback: string,
): string {
  const s = String(v ?? "").trim();
  return allowed.includes(s) ? s : fallback;
}

export function normalizeChoices(
  raw: Record<string, unknown>,
  scan: ScanResult,
): MigrationChoices {
  const rec = recommendedPayload(scan);
  return {
    buildTool: asEnum(
      raw.buildTool,
      ["vite", "vue-cli", "webpack"],
      rec.buildTool,
    ) as MigrationChoices["buildTool"],
    uiLibrary: asEnum(
      raw.uiLibrary,
      ["element-plus", "vant", "ant-design-vue", "manual"],
      rec.uiLibrary,
    ) as MigrationChoices["uiLibrary"],
    stateLib: asEnum(
      raw.stateLib,
      ["vuex4", "pinia"],
      rec.stateLib,
    ) as MigrationChoices["stateLib"],
    // 还原度硬约束：无论表单/入参如何，一律 Options
    apiStyle: "options",
    // 还原度为硬约束，忽略用户/Agent 传入的 false
    fidelity1to1: true,
    autoImport:
      raw.autoImport === false ||
      raw.autoImport === "false" ||
      raw.autoImport === 0
        ? false
        : true,
  };
}

/**
 * IDE 选择题。推荐值写进 message，enum 把推荐项放第一位。
 * apiStyle 固定 Options（不进表单可选 Composition，避免选错后流程中断）。
 * 校验失败时由 ask 侧重弹表单，不把错误甩回聊天。
 */
export async function elicitMigrationChoices(
  mcp: Server,
  scan: ScanResult,
  opts?: { retryHint?: string },
): Promise<ElicitChoicesResult> {
  const rec = recommendedPayload(scan);
  const viewList = scan.pages
    .filter((p) => p.kind === "view" || p.kind === "entry")
    .map((p) => p.relativePath)
    .slice(0, 20)
    .join("、");

  // 把推荐值放在 enum 第一位，降低客户端忽略 default 时选错的概率
  const buildEnum = ["vite", "vue-cli", "webpack"].sort((a, b) =>
    a === rec.buildTool ? -1 : b === rec.buildTool ? 1 : 0,
  );
  const uiEnum = [
    "element-plus",
    "vant",
    "ant-design-vue",
    "manual",
  ].sort((a, b) => (a === rec.uiLibrary ? -1 : b === rec.uiLibrary ? 1 : 0));
  const stateEnum = ["vuex4", "pinia"].sort((a, b) =>
    a === rec.stateLib ? -1 : b === rec.stateLib ? 1 : 0,
  );

  try {
    const result = await mcp.elicitInput({
      mode: "form",
      message: [
        "【Vue2→Vue3】请确认架构（决定最终产物）",
        opts?.retryHint ? `⚠ ${opts.retryHint}` : "",
        `扫描: ${scan.pages.length} 个 .vue | 路由: ${scan.routeHints.join(", ") || "无"}`,
        `源组件库: ${scan.uiLibraries.join(", ") || "无"} | 源构建: ${scan.bundler}`,
        viewList ? `页面: ${viewList}` : "",
        `推荐: build=${rec.buildTool}, ui=${rec.uiLibrary}, state=${rec.stateLib}`,
        "业务+UIUX 还原度为硬约束；组件 API 固定 Options（表单不再提供 Composition）。",
        "选 Vant/Ant 且源为 Element UI 时，将自动桥接 Element Plus 以保证可运行。",
      ]
        .filter(Boolean)
        .join("\n"),
      requestedSchema: {
        type: "object",
        properties: {
          buildTool: {
            type: "string",
            title: `构建工具（推荐 ${rec.buildTool}）`,
            enum: buildEnum,
            default: rec.buildTool,
          },
          uiLibrary: {
            type: "string",
            title: `Vue3 组件库（推荐 ${rec.uiLibrary}）`,
            enum: uiEnum,
            default: rec.uiLibrary,
          },
          stateLib: {
            type: "string",
            title: `状态管理（推荐 ${rec.stateLib}）`,
            enum: stateEnum,
            default: rec.stateLib,
          },
        },
        required: ["buildTool", "uiLibrary", "stateLib"],
      } as ElicitRequestFormParams["requestedSchema"],
    });

    if (result.action !== "accept" || !result.content) {
      return { ok: false, reason: `elicit_${result.action}`, via: "fallback" };
    }

    const choices = normalizeChoices(
      {
        ...(result.content as Record<string, unknown>),
        apiStyle: "options",
      },
      scan,
    );
    const validation = validateChoices(choices, scan);
    return { ok: true, choices, via: "elicitation", validation };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : String(err),
      via: "fallback",
    };
  }
}
