# Vue2 → Vue3 MCP 闭环技术方案

> 文档版本：1.0  
> 创建日期：2026-07-17  
> 目标对齐：[GOALS.md](./GOALS.md)  
> 范围：本文件夹仅承载 **一个** MCP Server；本文为技术方案唯一真源，后续实现严格按本文拆分。

---

## 1. 背景与目标对齐

本 MCP 协助将 Vue 2 项目安全、渐进地升级到 Vue 3，核心约束：

| 约束 | 含义 |
|------|------|
| 业务逻辑不变 | 接口契约、分支、状态更新顺序、副作用时机不擅自改变 |
| UIUX 不变 | 布局、文案、交互、响应式表现无非预期变化 |
| 文件一比一 | 输入 Vue2 文件 A → 输出语义与表现等价的 Vue3 文件 |
| Agent 可调用 | 标准 MCP；设计基线为**弱 Agent**（举例 DeepSeek V3.2 档，非绑定厂商）；强/弱 Agent 共用同一工具契约 |
| 跨平台 | Windows / macOS；Node.js ≥ 18 |

工程形态对齐本仓库 `hitl_mcp`：TypeScript、`@modelcontextprotocol/sdk`、**stdio MCP** 为主。

**成功定义（代码级）**：状态机到达 `Succeeded`——已 `apply`、工程验证全绿、report 无 unresolved `blocked`。  
**成功定义（UIUX 级）**：在上述基础上，`compare_ui` 已配置且通过；未配置时**不得**宣称「UIUX 已证明不变」。

---

## 2. 设计原则与威胁模型

### 2.1 设计原则（防隐患）

1. **确定性优先**：一比一转换以 AST/规则引擎为主；禁止「纯 LLM 直接覆写」作为默认真源。
2. **默认不现代化**：保留 Options API；禁止顺手 Composition 化、拆组件、改样式/文案。
3. **默认 dry-run**：`convert_*` 只产出 preview/diff/report；落盘必须显式 `apply` + `confirm=true`。
4. **无法证明等价则失败**：不确定规则命中 → `blocked` / `needs_review`，禁止 silent success。
5. **全程可追溯可回滚**：每次 run 有 `runId`、快照、变更清单、验证结果；失败可 `rollback_run`。
6. **弱 Agent 可盲跟**：JSON Schema 固定；每次返回可执行的 `next_actions`；不要求 Agent 具备强规划能力（DeepSeek V3.2 仅作弱 Agent 举例）。

### 2.2 威胁模型（必须显式防守）

| 威胁 | 表现 | 防守 |
|------|------|------|
| 静默改业务 | LLM/规则「顺手优化」分支或文案 | 无规则 ID 的变更 = 非法；L1/L2 门禁 |
| 假绿 | 跳过验证或未跑测试却报成功 | 状态机强制；`incomplete` ≠ Succeeded |
| 不可回滚 | 直接覆写无备份 | apply 前强制 snapshot |
| Agent 乱写 | 口头批准即写盘 | 必须 `confirm=true` + 合法 `runId` + Equiv 通过 |
| UI 漂移 | 自动换 UI 库导致观感变化 | V1 不自动 Element-UI→Plus；仅检测报告 |
| 假 UIUX 承诺 | 未做视觉对比却声称不变 | L4 未启用时报告必须写明「未证明」 |

---

## 3. 架构与模块

```mermaid
flowchart TB
  subgraph clients [Clients]
    Cursor[Cursor]
    VSCode[VSCode]
    WeakAgent[Weak_Agent_e_g_DeepSeek_class]
  end

  subgraph mcp [vue2_to_vue3_mcp]
    Tools[MCP_Tools]
    Orchestrator[Run_Orchestrator]
    Scanner[Project_Scanner]
    Transform[Deterministic_Transform]
    Equiv[Equivalence_Checker]
    Verify[Verify_Pipeline]
    Snapshot[Snapshot_Rollback]
    Policy[Write_Gate]
  end

  subgraph artifacts [Artifacts_per_run]
    Report[report.json]
    Diff[diff_bundle]
    Snap[snapshot_dir]
    Verdict[verdict]
  end

  clients --> Tools
  Tools --> Orchestrator
  Orchestrator --> Scanner
  Orchestrator --> Transform
  Orchestrator --> Equiv
  Orchestrator --> Verify
  Orchestrator --> Snapshot
  Orchestrator --> Policy
  Orchestrator --> artifacts
```

| 层 | 职责 |
|----|------|
| MCP Tools | 稳定工具面：scan / plan / convert / apply / verify / rollback / status |
| Orchestrator | 状态机驱动一次 migration run |
| Scanner | 识别 Vue2 栈、依赖、入口、路由/Vuex/UI 库 |
| Transform | SFC 拆分 + JS/TS AST + template AST 规则改写 |
| Equivalence | 结构/语义/清单级等价检查（非视觉） |
| Verify | 项目级 build/test/typecheck；可选视觉对比 |
| Write Gate | 写盘前强制 dry-run 通过 + 显式确认 |
| Artifacts | 落盘到 `.vue2-vue3-mcp/runs/<runId>/` |

### 3.1 建议目录结构（实现阶段）

```
vue2-to-vue3-mcp/
  GOALS.md
  TECH_DESIGN.md
  package.json
  src/
    index.ts                 # MCP entry (stdio)
    tools/                   # tool handlers + zod schemas
    scanner/
    transform/
      rules/                 # 每条规则独立文件，含 ruleId
    equivalence/
    verify/
    run/store.ts             # run 状态与 artifacts
    policy/writeGate.ts
  fixtures/                  # 黄金用例：Vue2 输入 → 期望 Vue3
  docs/agent-workflow.md     # 弱 Agent 盲跟步骤 + Cursor 示例
  mcp.cursor.example.json
  mcp.vscode.example.json
```

---

## 4. 状态机与成功标准

```mermaid
stateDiagram_v2
  [*] --> Scanned
  Scanned --> Planned
  Planned --> ConvertedPreview
  ConvertedPreview --> EquivChecked
  EquivChecked --> NeedsReview: high_risk_or_unknown
  EquivChecked --> ReadyToApply: all_green
  NeedsReview --> ReadyToApply: human_approved
  NeedsReview --> Aborted: rejected
  ReadyToApply --> Applied: apply_confirmed
  Applied --> Verified
  Verified --> Succeeded: verify_pass
  Verified --> RolledBack: verify_fail
  RolledBack --> Failed
  Succeeded --> [*]
  Aborted --> [*]
  Failed --> [*]
```

| 状态 | 含义 | 允许的下一动作 |
|------|------|----------------|
| `Scanned` | 项目扫描完成 | `create_migration_plan` |
| `Planned` | 计划已生成 | `convert_file` / `convert_batch` |
| `ConvertedPreview` | 已有 preview/diff | `get_convert_report`；进入等价检查 |
| `EquivChecked` | L1/L2 已跑 | 按结果分支 |
| `NeedsReview` | 存在 high/blocked/unknown | 人审通过或 abort |
| `ReadyToApply` | 可写盘 | `apply_changes` |
| `Applied` | 已写盘 | `verify_migration`（强制） |
| `Verified` | 验证结束 | pass→Succeeded / fail→rollback |
| `Succeeded` | 闭环成功 | 结束 |
| `RolledBack` / `Failed` / `Aborted` | 失败终态 | 可新开 run |

**禁止**：

- 跳过 Equiv / Verify 直接宣称完成  
- 用聊天口头「可以」代替 `apply_changes` 的 `confirm=true`  
- `verify` 返回 `incomplete` 时标记 `Succeeded`  
- L4 未跑时在 verdict 中写 `uiux_proven: true`

---

## 5. 一比一转换管线（文件 A → Vue3）

### 5.1 策略（已选定）

| 项 | V1 决策 |
|----|---------|
| 主路径 | 确定性规则转换 + **保留 Options API** |
| 兼容层 | 项目级可建议 `@vue/compat` 作过渡；单文件仍产出可在 Vue3/compat 下运行的代码 |
| LLM | 仅用于 `unknown_pattern` 的**建议草稿**；默认不写盘；风险 `high`；必须人审 |
| 格式化 | **最小 diff**；不整文件 prettier，除非用户显式要求 |
| UI 库 | 仅检测报告；**不**自动 Element-UI → Element Plus |
| 状态库 | Vuex 3→4 兼容点；**不默认**改 Pinia |

### 5.2 单文件流水线

1. 读取 A（绝对路径规范化 + content hash）  
2. 解析 `.vue` → template / script / style（`@vue/compiler-sfc`）  
3. 按规则目录逐条改写；每条产生 `ChangeRecord`  
4. 重组 SFC（最小 diff）  
5. Equivalence Checker（L1 + L2）  
6. 输出 `preview` + unified diff + `risk` + `unresolved[]`

非 `.vue` 的入口/路由/store JS/TS：走 script AST 规则子集，同样产出 `ChangeRecord`。

### 5.3 ChangeRecord 契约

```ts
type ChangeRecord = {
  ruleId: string;           // 必须来自已注册规则目录
  file: string;
  range?: { start: number; end: number };
  before: string;
  after: string;
  rationale: string;        // 为何必须改（Vue3 breaking）
  risk: "low" | "medium" | "high";
  uiImpact: "none" | "possible" | "unknown";
  businessImpact: "none" | "possible" | "unknown";
};
```

无 `ruleId` 或不在注册表 → **非法变更**，整次 convert 失败或标 `blocked`。

### 5.4 V1 规则目录（未覆盖即 blocked）

| ruleId（示例） | 范围 | 行为 |
|----------------|------|------|
| `global.createApp` | entry | `new Vue` → `createApp` |
| `global.use_plugin` | entry | `Vue.use` 等迁移点检测/改写或报告 |
| `lifecycle.destroy` | script | `beforeDestroy/destroyed` → `beforeUnmount/unmounted` |
| `template.filters` | template | filters → methods/computed（显示结果等价） |
| `instance.listeners` | script/template | `$listeners` → 等价或 blocked |
| `instance.scopedSlots` | script/template | `$scopedSlots` → `$slots` 等 |
| `instance.children` | script | `$children` → blocked（无安全一比一） |
| `vmodel.custom` | SFC | 自定义 `model` / `v-model` 参数 |
| `event.native` | template | `.native` 移除策略 |
| `reactivity.set_delete` | script | `Vue.set/delete` 等 |
| `router.v4` | router 文件 | mode/catchAll/守卫签名；跨文件标联动 |
| `vuex.v4` | store | 兼容点；不改 Pinia |
| `ui.element_detect` | deps | 仅检测 Element-UI 等，不自动替换 |

凡规则无法保证 UI/业务等价 → `status: blocked`，附官方迁移文档引用；不得 silent 跳过。

---

## 6. MCP 工具 API 契约

传输：**stdio**（主）；工具名与入参跨 Cursor / VS Code / 任意弱 Agent 宿主保持一致。

### 6.1 工具一览

| 工具 | 副作用 | 说明 |
|------|--------|------|
| `scan_project` | 无 | 栈识别、风险热力 |
| `create_migration_plan` | 无 | 分阶段计划 + 依赖顺序 |
| `convert_file` | 无（preview） | A→Vue3 preview；`dry_run` 默认 `true` |
| `convert_batch` | 无（preview） | 批量 preview；有上限与依赖图 |
| `get_convert_report` | 无 | 取某 run 的 change/diff/unresolved |
| `apply_changes` | **有** | 需 `confirm=true` + `runId`；先快照再写 |
| `verify_migration` | 只读命令 | typecheck/build/test（可配置脚本） |
| `compare_ui` | 可选 | 关键页截图对比；未配置则 `skipped` |
| `rollback_run` | **有** | 从 snapshot 恢复 |
| `get_run_status` | 无 | 状态机当前位置与阻塞原因 |

### 6.2 统一响应 envelope

```ts
type ToolEnvelope = {
  ok: boolean;
  runId: string;
  status: RunStatus;          // 状态机枚举
  risks: Array<{ level: string; message: string; ruleId?: string }>;
  artifacts: {
    reportPath?: string;
    diffPath?: string;
    snapshotPath?: string;
    verdictPath?: string;
  };
  next_actions: string[];     // 建议下一步工具名
  data?: unknown;             // 工具特有载荷
  error?: { code: string; message: string };
};
```

### 6.3 关键写工具约束

**`apply_changes`**

| 参数 | 要求 |
|------|------|
| `runId` | 必须处于 `ReadyToApply`（或人审后等价状态） |
| `confirm` | 必须为字面量 `true` |
| 前置 | L2：`unresolved` 为空；preview 与源文件 hash 未漂移（漂移则拒绝并要求重新 convert） |

**`rollback_run`**

| 参数 | 要求 |
|------|------|
| `runId` | 存在 snapshot |
| `confirm` | 必须为 `true` |

### 6.4 典型入参（节选）

```ts
// convert_file
{
  projectRoot: string;
  filePath: string;          // Vue2 文件 A
  runId?: string;            // 省略则创建新 run
  dry_run?: boolean;         // 默认 true；false 仍不落盘，仅语义强调
}

// apply_changes
{
  runId: string;
  confirm: true;
  projectRoot: string;
}

// verify_migration
{
  runId: string;
  projectRoot: string;
  scripts?: { typecheck?: string; build?: string; test?: string };
}
```

---

## 7. 等价与验证四级门禁

### L1 结构等价（强制）

- **template**：节点类型序列、静态 class/文案、事件名（合法 rename 除外）保持；禁止无关 DOM 改动  
- **script**：导出选项键集合、`methods`/`computed`/`watch` 名集合不丢；业务函数体除规则替换外 hash 稳定  
- **style**：默认**字节级保留**（除可证明必要的 scoped 属性调整）

### L2 清单等价（强制）

- 每个 `ChangeRecord` 必须映射到已知 `ruleId`  
- `unresolved` 非空 → **不得**进入 `ReadyToApply`

### L3 工程验证（apply 后强制）

- 运行项目声明的 `typecheck` / `build` / `test`  
- 缺省从 `package.json` 探测；探测失败 → `verify` 报 `incomplete`，**不得**标 `Succeeded`

### L4 UIUX（配置后才计入「UIUX 已证明」）

- `compare_ui`：关键路由列表 + 像素/阈值阈值  
- 未配置：报告写明「UI 门禁未启用」；整体最多到「代码/构建级成功」  
- verdict 字段约定：

```ts
type Verdict = {
  code_ok: boolean;          // L1+L2+L3
  uiux_proven: boolean;      // 仅当 L4 配置且通过
  uiux_note?: string;        // 未启用时必填说明
};
```

---

## 8. 写盘、审批与回滚

### 8.1 产物目录

```
<projectRoot>/.vue2-vue3-mcp/runs/<runId>/
  meta.json
  report.json              # ChangeRecord[] + unresolved
  diffs/                   # 每文件 unified diff
  preview/                 # 转换后内容（未 apply 前）
  snapshot/                # apply 前原文件备份
  verdict.json
  logs/
```

建议将 `.vue2-vue3-mcp/` 加入目标项目 `.gitignore`（文档说明）。

### 8.2 写盘流程

1. Write Gate：状态、`confirm`、hash、L2 全检  
2. 将待改文件拷贝至 `snapshot/`  
3. 原子写：写 `*.tmp` → `fs.rename`（Windows/macOS 统一 Node API）  
4. 更新 `meta.json` → `Applied`  
5. 强制提示 `next_actions: ["verify_migration"]`

### 8.3 与 HITL 对齐

- 本 MCP **自带**写闸门（`confirm` + 状态机）  
- 在启用仓库 `hitl_mcp` 的环境中：批量/高风险 `apply` 前，Agent 仍应先走 `assess_and_gate`（与本仓库 HITL 规则一致）  
- 接口约定：HITL `approved` ≠ 本 MCP `confirm`；两者在高风险场景应**同时**满足，不可互相替代

### 8.4 回滚

- `rollback_run`：用 `snapshot/` 覆盖工作区对应文件  
- 状态 → `RolledBack` → `Failed`  
- 保留 artifacts 供审计，不自动删除

---

## 9. Agent 工作流（弱 Agent 基线）

### 9.0 能力假设（重要）

文中「DeepSeek V3.2」= **较弱 Agent 的能力下限举例**，含义是：

- 会按 schema 调工具，但**不善**自行规划多步迁移  
- 可能漏步骤、误解自然语言；因此 **智能必须沉在 MCP 侧**，不沉在 Agent 侧  
- **不**表示必须对接 DeepSeek 官方产品或 SDK  

弱 Agent 友好硬性要求：

| 要求 | 做法 |
|------|------|
| 少工具 | 工具面固定约 10 个，禁止爆炸式细分 |
| 可盲跟 | 每次 `ToolEnvelope.next_actions` 给出下一步工具名 + 必填参数提示 |
| 机读错误 | `error.code` 稳定（如 `HASH_DRIFT` / `UNRESOLVED` / `CONFIRM_REQUIRED`） |
| 短路径 | 单文件闭环步骤固定，文档给「复制即用」的最短 prompt |
| 无 IDE 依赖 | 不依赖 Cursor 弹窗才能继续（写盘仍要 `confirm=true`，可由宿主注入） |

### 9.1 标准编排（单文件一比一）

```text
scan_project
  → create_migration_plan
  → convert_file(A)
  → get_convert_report
  → (若 NeedsReview：停，等人审)
  → apply_changes(confirm=true)
  → verify_migration
  → (可选) compare_ui
  → get_run_status 确认 Succeeded
  → (verify 失败) rollback_run(confirm=true)
```

弱 Agent 只需：读取上次响应的 `next_actions[0]` → 调用 → 重复，直到 `status` 为终态。

### 9.2 Agent 约束（写入 agent-workflow 文档）

1. 不得在 `unresolved.length > 0` 时调用 `apply_changes`  
2. 不得伪造 `confirm`；用户/编排层未明确批准则停在 `NeedsReview`  
3. 不得跳过 `verify_migration` 宣布迁移完成  
4. 弱/强 Agent、Cursor / VS Code 使用**同一工具名与 schema**；差异仅在 MCP 启动配置  

### 9.3 配置示例（实现时落地文件）

**Cursor**（`.cursor/mcp.json`）：

```json
{
  "mcpServers": {
    "vue2-to-vue3": {
      "command": "node",
      "args": ["<ABS>/vue2-to-vue3-mcp/dist/index.js"]
    }
  }
}
```

**VS Code**（`.vscode/mcp.json`）：同命令；字段名按 VS Code MCP 规范使用 `servers` 若需要。

**弱 Agent 宿主**（任意支持 MCP/stdio 工具调用的运行时）：启动同一 `dist/index.js`；按协议 list/call tools，无 IDE 依赖。

---

## 10. 跨平台与客户端

| 要求 | 做法 |
|------|------|
| 路径 | 一律 `path.resolve` / `path.join`；禁止手写 `/`、`\` 拼接业务路径 |
| 子进程 | Node `spawn`/`execFile`；跨平台调用 `npm`/`npx`；避免 bash 管道 |
| Shell | 转换与验证逻辑用 Node 实现，不依赖 zsh/cmd 专属语法 |
| 换行 | diff/读写尊重原文件 EOL，避免整文件 CRLF↔LF 造成伪 diff |
| Node | `engines.node: >=18` |

---

## 11. 测试策略

### 11.1 黄金 fixtures

```
fixtures/
  <case-id>/
    input.vue          # Vue2 A
    expected.vue       # 期望 Vue3（人工审定）
    meta.json          # 期望 ruleId 集合、risk
```

- CI：对每个 case 跑 transform + L1/L2，diff 必须与 `expected.vue` 一致（允许声明的空白策略）  
- 新增规则必须带至少 1 个 fixture  

### 11.2 状态机与写闸门单测

- 非法状态转换被拒绝  
- 无 `confirm` 不能 apply  
- hash 漂移拒绝 apply  
- `unresolved` 非空不能 ReadyToApply  
- rollback 后文件内容与 snapshot 一致  

### 11.3 冒烟

- `npm run smoke`：启动 MCP stdio、list tools、对 fixture 调 `convert_file`（不写用户工程）

---

## 12. 里程碑

| 里程碑 | 交付 | 退出标准 |
|--------|------|----------|
| **M1** 单文件闭环 | MCP 骨架 + convert_file preview + L1/L2 + fixtures | 黄金用例全绿；无落盘 |
| **M2** 工程 verify | apply + snapshot + rollback + verify_migration | 样例工程 apply 后 build 通过或自动 rollback |
| **M3** UI 门禁 | compare_ui + verdict.uiux_proven | 配置关键页后可证明/否证 UI |
| **M4** 批量 | convert_batch + 依赖图 + 上限 | 批量 preview 稳定；写仍需 confirm |

V1 产品范围 = M1 + M2；M3/M4 为增强但设计已预留，避免后期返工留隐患。

---

## 13. 非目标与开放边界

### 13.1 明确不做（V1）

- 不自动 Element-UI → Element Plus  
- 不自动 Vuex → Pinia  
- 不强制 Options → Composition  
- 不借升级做产品重构或 UI 改版  
- 不保证「无测试项目业务 100% 正确」——保证 **可证明或阻塞**  
- 不绑定单一 Agent 厂商；不以强 Agent 为唯一可用前提

### 13.2 V2 及以后

- Nuxt 2 特有 API（`asyncData`/`fetch` 等）完整规则包  
- UI 库官方迁移映射（仍须 L4 视觉门禁）  
- 可选「用户显式要求」下的 Composition 迁移模式（与一比一默认模式隔离）

### 13.3 诚实边界（写入对外 README）

> 静态转换无法数学证明 UIUX 完全不变。本 MCP 通过规则可追溯、结构等价、工程验证与可选视觉对比，把差异暴露出来；无法证明时阻塞，而不是假装成功。

---

## 14. 实现检查清单（防隐患验收）

- [ ] 所有写路径经 Write Gate；默认无落盘  
- [ ] 每个变更有 `ruleId`；无注册规则不可写  
- [ ] 状态机不可跳步到 Succeeded  
- [ ] verify `incomplete` / fail → 不 Succeeded；fail 可自动或指令 rollback  
- [ ] L4 未启用时 `uiux_proven === false` 且有说明  
- [ ] Windows / macOS 路径与 spawn 测过  
- [ ] Cursor / VS Code / 弱 Agent 宿主配置示例与同一 schema  
- [ ] 弱 Agent 仅跟 `next_actions` 可完成单文件闭环（文档/用例验证）
- [ ] fixtures + smoke 在 CI 可跑  

---

## 15. 修订记录

| 版本 | 日期 | 说明 |
|------|------|------|
| 1.0 | 2026-07-17 | 首版：闭环架构、状态机、工具契约、四级门禁、Agent/跨平台 |
| 1.1 | 2026-07-17 | 明确 DeepSeek V3.2 仅为弱 Agent 能力下限举例；强化 next_actions 盲跟 |
