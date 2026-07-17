#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  toolApproveReview,
  toolApplyChanges,
  toolAskMigrationChoices,
  toolCompareUi,
  toolConvertBatch,
  toolConvertFile,
  toolCreatePlan,
  toolGenerateVue3Project,
  toolGetReport,
  toolGetStatus,
  toolMigrateProject,
  toolReviewMigration,
  toolRollback,
  toolScanProject,
  toolSubmitMigrationChoices,
  toolVerify,
} from "./service.js";

function textResult(payload: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const code =
    err && typeof err === "object" && "code" in err
      ? String((err as { code: unknown }).code)
      : "INTERNAL";
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ ok: false, error: { code, message } }, null, 2),
      },
    ],
    isError: true,
  };
}

async function main(): Promise<void> {
  const server = new McpServer({
    name: "v2v3-mcp",
    version: "0.4.0",
  });

  server.tool(
    "migrate_project",
    "短触发：扫描→强制用户架构选择题（IDE 表单）→确认后才生成。禁止传入 choices 代填；未选完绝不生成。",
    {
      sourceRoot: z.string().describe("Vue2 源工程路径"),
      targetRoot: z.string().describe("Vue3 产出目录"),
      runId: z.string().optional(),
      fileLimit: z.number().int().optional(),
    },
    async (args) => {
      try {
        return textResult(
          await toolMigrateProject({
            sourceRoot: args.sourceRoot,
            targetRoot: args.targetRoot,
            runId: args.runId,
            fileLimit: args.fileLimit,
            mcp: server.server,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "scan_project",
    "深扫 Vue2：页面/路由/组件库/构建工具，并进入 WaitingForChoices（返回 choice_questions）。",
    {
      projectRoot: z.string(),
    },
    async (args) => {
      try {
        return textResult(toolScanProject(args.projectRoot));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "ask_migration_choices",
    "弹出 IDE 选择题表单（构建/组件库/状态/API）。还原度为硬约束，无开关。失败则返回 choice_questions。",
    {
      projectRoot: z.string(),
      runId: z.string(),
    },
    async (args) => {
      try {
        return textResult(
          await toolAskMigrationChoices({
            projectRoot: args.projectRoot,
            runId: args.runId,
            mcp: server.server,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "submit_migration_choices",
    "提交【用户已确认】的架构选择。必须 userConfirmed=true；禁止 Agent 自行代选后静默提交。",
    {
      projectRoot: z.string(),
      runId: z.string(),
      choices: z.object({
        buildTool: z.enum(["vite", "vue-cli", "webpack"]),
        uiLibrary: z.enum(["element-plus", "vant", "ant-design-vue", "manual"]),
        stateLib: z.enum(["vuex4", "pinia"]),
        apiStyle: z.enum(["options", "composition"]),
      }),
      userConfirmed: z
        .literal(true)
        .describe("必须为 true：表示用户已确认这些选项"),
      force: z
        .boolean()
        .optional()
        .describe("已废弃：偏离推荐不再需要 force"),
    },
    async (args) => {
      try {
        return textResult(
          toolSubmitMigrationChoices({
            projectRoot: args.projectRoot,
            runId: args.runId,
            choices: args.choices as Record<string, unknown>,
            force: args.force,
            userConfirmed: args.userConfirmed,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "generate_vue3_project",
    "选择题锁定后：复制到 target，按选择搭建 Vue3，转换并写回业务页，然后自动 product review。",
    {
      sourceRoot: z.string(),
      targetRoot: z.string(),
      runId: z.string(),
      fileLimit: z.number().int().optional(),
    },
    async (args) => {
      try {
        return textResult(
          toolGenerateVue3Project({
            sourceRoot: args.sourceRoot,
            targetRoot: args.targetRoot,
            runId: args.runId,
            fileLimit: args.fileLimit,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "review_migration",
    "转移完成后复检成品：package/vite/tsconfig/main/router、Vue2 API 残留、Router4/Pinia|Vuex、UI 库、自动导入、PDA 兼容。",
    {
      projectRoot: z.string().describe("通常为目标工程根目录"),
      runId: z.string(),
    },
    async (args) => {
      try {
        return textResult(
          toolReviewMigration({
            projectRoot: args.projectRoot,
            runId: args.runId,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "create_migration_plan",
    "在选择题锁定后生成分阶段计划。",
    {
      projectRoot: z.string(),
      runId: z.string(),
    },
    async (args) => {
      try {
        return textResult(toolCreatePlan(args.projectRoot, args.runId));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "convert_file",
    "单文件 preview 转换（须已 Planned）。默认 Options 1:1。",
    {
      projectRoot: z.string(),
      filePath: z.string(),
      runId: z.string().optional(),
      dry_run: z.boolean().optional(),
    },
    async (args) => {
      try {
        return textResult(
          toolConvertFile({
            projectRoot: args.projectRoot,
            filePath: args.filePath,
            runId: args.runId,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "convert_batch",
    "批量 preview。",
    {
      projectRoot: z.string(),
      filePaths: z.array(z.string()),
      runId: z.string().optional(),
      limit: z.number().int().optional(),
    },
    async (args) => {
      try {
        return textResult(
          toolConvertBatch({
            projectRoot: args.projectRoot,
            filePaths: args.filePaths,
            runId: args.runId,
            limit: args.limit,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_convert_report",
    "查看 ChangeRecords / unresolved / diff。",
    {
      projectRoot: z.string(),
      runId: z.string(),
    },
    async (args) => {
      try {
        return textResult(toolGetReport(args.projectRoot, args.runId));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "approve_review",
    "NeedsReview → ReadyToApply。confirm=true。",
    {
      projectRoot: z.string(),
      runId: z.string(),
      confirm: z.boolean(),
      allowWithUnresolved: z.boolean().optional(),
    },
    async (args) => {
      try {
        return textResult(
          toolApproveReview({
            projectRoot: args.projectRoot,
            runId: args.runId,
            confirm: args.confirm,
            allowWithUnresolved: args.allowWithUnresolved,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "apply_changes",
    "写入 preview。须 ReadyToApply + confirm=true。projectRoot 用目标工程。",
    {
      projectRoot: z.string(),
      runId: z.string(),
      confirm: z.literal(true),
    },
    async (args) => {
      try {
        return textResult(
          toolApplyChanges({
            projectRoot: args.projectRoot,
            runId: args.runId,
            confirm: args.confirm,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "verify_migration",
    "apply 后验证。失败可自动 rollback。",
    {
      projectRoot: z.string(),
      runId: z.string(),
      scripts: z
        .object({
          typecheck: z.string().optional(),
          build: z.string().optional(),
          test: z.string().optional(),
        })
        .optional(),
    },
    async (args) => {
      try {
        return textResult(
          toolVerify({
            projectRoot: args.projectRoot,
            runId: args.runId,
            scripts: args.scripts,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "compare_ui",
    "UI 门禁。未配置则 skipped，不得宣称 UIUX 已证明。",
    {
      projectRoot: z.string(),
      runId: z.string(),
    },
    async (args) => {
      try {
        return textResult(toolCompareUi(args.projectRoot, args.runId));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rollback_run",
    "从 snapshot 恢复。confirm=true。",
    {
      projectRoot: z.string(),
      runId: z.string(),
      confirm: z.literal(true),
    },
    async (args) => {
      try {
        return textResult(
          toolRollback({
            projectRoot: args.projectRoot,
            runId: args.runId,
            confirm: args.confirm,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "get_run_status",
    "状态机位置与 next_actions。",
    {
      projectRoot: z.string(),
      runId: z.string(),
    },
    async (args) => {
      try {
        return textResult(toolGetStatus(args.projectRoot, args.runId));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[v2v3] ready on stdio (scan → choices → generate)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
