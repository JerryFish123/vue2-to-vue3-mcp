import type { ChangeRecord, UnresolvedItem, MigrationChoices } from "../types.js";

export type RuleContext = {
  filePath: string;
  relativePath: string;
  content: string;
  choices?: MigrationChoices;
};

export type RuleResult = {
  content: string;
  changes: ChangeRecord[];
  unresolved: UnresolvedItem[];
};

export type TransformRule = {
  ruleId: string;
  apply: (ctx: RuleContext) => RuleResult;
};
