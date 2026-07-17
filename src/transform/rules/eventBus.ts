import type { ChangeRecord, UnresolvedItem } from "../../types.js";
import type { TransformRule } from "../ruleTypes.js";

/**
 * Vue2 EventBus：new Vue() → mitt，并挂 $emit/$on/$off 兼容别名
 */
export const eventBusRule: TransformRule = {
  ruleId: "global.event_bus",
  apply(ctx) {
    let content = ctx.content;
    const changes: ChangeRecord[] = [];
    const unresolved: UnresolvedItem[] = [];

    const isBusPattern =
      (/new\s+Vue\s*\(\s*\)/.test(content) &&
        !/\.\$mount\s*\(/.test(content) &&
        (/\$on\b|\$off\b|\$emit\b|event.?bus|EventBus/i.test(content) ||
          /utils\/eventBus|eventBus\.js/.test(ctx.relativePath))) ||
      (/from ['"]mitt['"]/.test(content) && /eventBus/.test(ctx.relativePath));

    if (!isBusPattern && /new\s+Vue\s*\(\s*\)/.test(content) && !/\.\$mount/.test(content)) {
      unresolved.push({
        ruleId: "global.event_bus",
        code: "NEW_VUE_NO_MOUNT",
        message: "存在 new Vue() 且无 $mount，可能是 EventBus；请改为 mitt",
        file: ctx.relativePath,
      });
      return { content, changes, unresolved };
    }

    if (!isBusPattern && !/eventBus/.test(ctx.relativePath)) {
      return { content, changes, unresolved };
    }

    // 已是 mitt 但缺 $ 别名 → 补齐
    if (/from ['"]mitt['"]/.test(content) && !/\$emit\s*=/.test(content)) {
      const before = content;
      content = `import mitt from 'mitt'

/** Vue3 event bus (migrated from Vue2 EventBus) */
const bus = mitt()

bus.$emit = bus.emit.bind(bus)
bus.$on = bus.on.bind(bus)
bus.$off = bus.off.bind(bus)
bus.$once = (type, handler) => {
  const wrap = (...args) => {
    bus.off(type, wrap)
    handler(...args)
  }
  bus.on(type, wrap)
}

export default bus

export function installBus(app) {
  app.config.globalProperties.$bus = bus
}
`;
      changes.push({
        ruleId: "global.event_bus",
        file: ctx.relativePath,
        before: before.slice(0, 120),
        after: content.slice(0, 120),
        rationale: "mitt + $emit/$on/$off 兼容别名",
        risk: "medium",
        uiImpact: "none",
        businessImpact: "possible",
      });
      return { content, changes, unresolved };
    }

    if (/new\s+Vue\s*\(\s*\)/.test(content)) {
      const before = content;
      content = `import mitt from 'mitt'

/** Vue3 event bus (migrated from Vue2 EventBus) */
const bus = mitt()

bus.$emit = bus.emit.bind(bus)
bus.$on = bus.on.bind(bus)
bus.$off = bus.off.bind(bus)
bus.$once = (type, handler) => {
  const wrap = (...args) => {
    bus.off(type, wrap)
    handler(...args)
  }
  bus.on(type, wrap)
}

export default bus

export function installBus(app) {
  app.config.globalProperties.$bus = bus
}
`;
      changes.push({
        ruleId: "global.event_bus",
        file: ctx.relativePath,
        before: before.slice(0, 200),
        after: content.slice(0, 200),
        rationale: "EventBus: new Vue() → mitt + $ 兼容 API",
        risk: "medium",
        uiImpact: "none",
        businessImpact: "possible",
      });
    }

    return { content, changes, unresolved };
  },
};
