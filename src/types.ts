export type RunStatus =
  | "Scanned"
  | "WaitingForChoices"
  | "ChoicesLocked"
  | "Planned"
  | "ConvertedPreview"
  | "EquivChecked"
  | "NeedsReview"
  | "ReadyToApply"
  | "Applied"
  | "Reviewed"
  | "Verified"
  | "Succeeded"
  | "RolledBack"
  | "Failed"
  | "Aborted";

export type RiskLevel = "low" | "medium" | "high";
export type Impact = "none" | "possible" | "unknown";

export type ChangeRecord = {
  ruleId: string;
  file: string;
  range?: { start: number; end: number };
  before: string;
  after: string;
  rationale: string;
  risk: RiskLevel;
  uiImpact: Impact;
  businessImpact: Impact;
};

export type UnresolvedItem = {
  ruleId?: string;
  code: string;
  message: string;
  file: string;
  snippet?: string;
  docUrl?: string;
};

export type FilePreview = {
  relativePath: string;
  absolutePath: string;
  sourceHash: string;
  preview: string;
  diff: string;
};

export type Verdict = {
  code_ok: boolean;
  uiux_proven: boolean;
  uiux_note?: string;
  verify?: {
    complete: boolean;
    passed: boolean;
    details: Record<string, { ok: boolean; output?: string }>;
  };
};

export type RiskItem = {
  level: RiskLevel | "critical";
  message: string;
  ruleId?: string;
};

/** 用户选择题结果（生成 Vue3 前必须锁定） */
export type MigrationChoices = {
  /** 构建工具 */
  buildTool: "vite" | "vue-cli" | "webpack";
  /** Vue3 侧组件库策略 */
  uiLibrary: "element-plus" | "vant" | "ant-design-vue" | "manual";
  /** 状态管理 */
  stateLib: "vuex4" | "pinia";
  /** 默认 options 以保还原度；composition 会被拒绝 */
  apiStyle: "options" | "composition";
  /**
   * 业务+UIUX 还原度：产品硬约束，恒为 true，不再作为用户选项。
   * @deprecated 勿再作为选择题字段；normalize 时强制 true
   */
  fidelity1to1: true;
  /** Vite 下是否接入自动导入（默认 true） */
  autoImport?: boolean;
  /**
   * 源为 Element UI、目标选了非 element-plus 时，自动桥接 Element Plus，
   * 保证 el-* / $message 可运行（与所选 UI 库并存）。
   */
  epBridge?: boolean;
  /**
   * 因 epBridge 暂缓安装的选题 UI 库（vant / ant-design-vue）。
   * 运行时只落地 Element Plus，避免双库冗余。
   */
  uiDeferred?: "vant" | "ant-design-vue";
};

export type ToolEnvelope = {
  ok: boolean;
  runId: string;
  status: RunStatus;
  risks: RiskItem[];
  artifacts: {
    reportPath?: string;
    diffPath?: string;
    snapshotPath?: string;
    verdictPath?: string;
    runDir?: string;
  };
  next_actions: string[];
  data?: unknown;
  error?: { code: string; message: string };
};

export type RunMeta = {
  runId: string;
  projectRoot: string;
  sourceRoot?: string;
  targetRoot?: string;
  status: RunStatus;
  createdAt: string;
  updatedAt: string;
  humanApproved?: boolean;
  choices?: MigrationChoices;
  /** 必须为 true 才允许 generate：来自 IDE 表单或 submit(userConfirmed=true) */
  choicesConfirmedByUser?: boolean;
  choicesConfirmSource?: "elicitation" | "submit";
  files: FilePreview[];
  changes: ChangeRecord[];
  unresolved: UnresolvedItem[];
  plan?: unknown;
  scan?: unknown;
  verdict?: Verdict;
  /** generate 后成品复检报告 */
  productReview?: unknown;
};
