import type { ChangeRecord } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/** $bus.$emit/$on/$off/$once → mitt emit/on/off（兼容层也会挂 $ 别名，双保险） */
export const busApiRule: TransformRule = {
  ruleId: "instance.bus_api",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];

    const pairs: Array<[RegExp, string, string]> = [
      [/\$bus\.\$emit\b/g, "$bus.emit", "$bus.$emit → $bus.emit"],
      [/\$bus\.\$on\b/g, "$bus.on", "$bus.$on → $bus.on"],
      [/\$bus\.\$off\b/g, "$bus.off", "$bus.$off → $bus.off"],
      [/\$bus\.\$once\b/g, "$bus.on", "$bus.$once → $bus.on（mitt 无 once，需自行 off）"],
    ];

    for (const [re, afterToken, rationale] of pairs) {
      content = content.replace(re, (match, offset: number) => {
        changes.push({
          ruleId: "instance.bus_api",
          file: ctx.relativePath,
          range: { start: offset, end: offset + match.length },
          before: match,
          after: afterToken,
          rationale,
          risk: "low",
          uiImpact: "none",
          businessImpact: "none",
        });
        return afterToken;
      });
    }

    return { content, changes, unresolved: [] };
  },
};
