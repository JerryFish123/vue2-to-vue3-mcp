# v2v3-mcp（vue2-to-vue3-mcp）

闭环 MCP：协助 **Vue 2 → Vue 3** 文件级一比一转换。默认 dry-run，可追溯、可回滚。

**Cursor 配置名：`v2v3-mcp`**

短触发：

```text
用 v2v3 MCP 把 vue2Demo（vue2）转换成 vue3Demo（vue3）
```

正确流程：**扫描 Vue2 页面 → 选择题（Vite/组件库/状态/API）→ 再生成 Vue3**。  
详见 [PRODUCT.md](./PRODUCT.md)。

- 目标：[GOALS.md](./GOALS.md)
- 技术方案：[TECH_DESIGN.md](./TECH_DESIGN.md)
- Agent 步骤：[docs/agent-workflow.md](./docs/agent-workflow.md)

## 要求

- Node.js ≥ 18
- macOS / Windows

## 安装与构建

```bash
cd vue2-to-vue3-mcp
npm install
npm run build
npm run smoke
```

## Cursor

参考 [mcp.cursor.example.json](./mcp.cursor.example.json)，把路径换成本机 `dist/index.js` 绝对路径。服务器名使用 **`v2v3-mcp`**。

也可：

```bash
npm i -g v2v3-mcp
```

```json
{
  "mcpServers": {
    "v2v3-mcp": {
      "command": "npx",
      "args": ["-y", "v2v3-mcp"]
    }
  }
}
```

## VS Code

参考 [mcp.vscode.example.json](./mcp.vscode.example.json)。

## 弱 Agent / stdio

```bash
node dist/index.js
# 或
npx v2v3-mcp
```

按 MCP 协议 list/call tools；与 IDE 共用同一工具名。

## 工具（摘要）

| 工具 | 写盘 |
|------|------|
| scan_project / create_migration_plan | 否 |
| convert_file / convert_batch | 否（preview） |
| get_convert_report / get_run_status | 否 |
| approve_review | 否（状态） |
| apply_changes | **是**（需 confirm=true） |
| verify_migration | 否（跑脚本；失败自动 rollback） |
| compare_ui | 否（V1 默认 skipped） |
| rollback_run | **是**（需 confirm=true） |

## V1 边界

- 保留 Options API；业务+UIUX 还原度为硬约束
- 无法安全一比一的模式 → `NeedsReview` / blocked
- 未配置视觉对比时 **不**宣称 UIUX 已证明不变
