# v2v3 短触发（纠正后）

```text
用 v2v3 MCP 把 vue2Demo（vue2）转换成 vue2Demo1（vue3）
```

## 实际顺序（不可跳过）

```text
migrate_project(source, target)   ← 禁止传 choices
  → 扫描 Vue2
  → 强制 ask_migration_choices（IDE 表单）
  → 未确认：phase=waiting_for_choices，STOP，展示 choice_questions
  → 用户确认后：
       · 表单 accept → ChoicesLocked
       · 或 submit_migration_choices(userConfirmed=true)
  → generate（scaffold + 转换写回 + 自动 review）
  → Reviewed / NeedsReview
```

闸门：`CHOICES_MUST_ELICIT`（禁止 migrate 代填）· `USER_CONFIRM_REQUIRED`（submit 必须用户确认）

覆盖范围（不止 SFC 替换）：`new Vue`/`Vue.use`/`Vue.prototype`、生命周期、`.sync`/`slot-scope`/`$listeners`/`$set`、Router4、Vuex4|Pinia、Element Plus|Vant4、Vite、`import.meta.env`/`import.meta.glob`、可选自动导入；Options 保留 vs composition（script setup）两种模式。

选择题：构建工具 / 组件库 / 状态 / API（Options）。**还原度为硬约束，无开关。**

## MCP 名

**`v2v3`**

