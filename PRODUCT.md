# v2v3 产品形态（纠正后）

> 2026-07-17：纠正「复制 + 少量规则 patch」的错误方向。

## 用户期望的正确流程

```text
用 v2v3 MCP 把 vue2Demo（vue2）转换成 vue2Demo1（vue3）
```

Agent / MCP **必须**：

1. **先扫描** Vue2 工程：页面/路由/组件、构建工具、组件库、状态库、风险点  
2. **选择题确认架构**（选择式，不是 Agent 擅自决定），例如：  
   - 构建：Vite / 继续 Vue CLI / Webpack  
   - 组件库：Element Plus / Vant / Ant Design Vue / 暂不自动换库  
   - 状态：Vuex 4 / Pinia  
   - API 风格：默认 Options（1:1）/ 可选 Composition  
   - 目标目录名等  
3. **用户确认选择后**，才生成 Vue3 产物到目标目录  
4. **业务逻辑 + UIUX 1:1 还原** 为硬约束；无法保证时标 `NeedsReview` / blocked，禁止假完成  

## 明确不是

- 不是「复制一份 Vue2 再改几个生命周期」就算转换完成  
- 不是跳过扫描与选择题、直接 apply 几条 AST 规则  
- 不是 Agent 替用户决定用不用 Vite、用什么组件库  

## 短触发与流程锁

短句只触发入口；扫描→选择题→生成→验证 **不可跳过**（Skill + MCP 状态机双锁）。

## 选择题护栏（0.3.x）

- 扫描推荐值会预填；enum 把推荐项放第一位  
- **非法组合直接拒绝生成**：如 Composition + 1:1、Element UI 源却选 Vant 且要求 1:1  
- 偏离推荐时：不自动锁定，需 `submit_migration_choices`（必要时 `force=true`）  
- 覆盖：全局 API、SFC、Router4、Vuex4/Pinia、UI 库、Vite 关键配置、env/glob、自动导入、PDA  
- generate 后自动 `review_migration`（成品复检）；也可手工再跑  
- Element Plus：`visible.sync` / slots / icons / `Message` 导入等
