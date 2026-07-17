import type { TransformRule } from "../ruleTypes.js";
import { lifecycleDestroyRule } from "./lifecycleDestroy.js";
import { eventNativeRule } from "./eventNative.js";
import { scopedSlotsRule } from "./scopedSlots.js";
import { listenersRule } from "./listeners.js";
import { childrenBlockRule } from "./childrenBlock.js";
import { reactivitySetDeleteRule } from "./reactivitySetDelete.js";
import { filtersDetectRule } from "./filtersDetect.js";
import { filtersRewriteRule } from "./filtersRewrite.js";
import { eventBusRule } from "./eventBus.js";
import { busApiRule } from "./busApi.js";
import { createAppRule } from "./createApp.js";
import { globalPropertiesRule } from "./globalProperties.js";
import { vmodelCustomRule } from "./vmodelCustom.js";
import { vmodelValueRule } from "./vmodelValue.js";
import { syncVmodelRule } from "./syncVmodel.js";
import { elementPlusTemplateRule } from "./elementPlusTemplate.js";
import { elementPlusControlVmodelRule } from "./elementPlusControlVmodel.js";
import { elementPlusIconsRule } from "./elementPlusIcons.js";
import { elementPlusImportsRule } from "./elementPlusImports.js";
import { envAndGlobRule } from "./envAndGlob.js";
import { requestLayerRule } from "./requestLayer.js";
import { vuexImportPiniaRule } from "./vuexImportPinia.js";
import { dialogModelValueRule } from "./dialogModelValue.js";
import { brandCopyRule } from "./brandCopy.js";

export const RULE_REGISTRY: TransformRule[] = [
  lifecycleDestroyRule,
  eventNativeRule,
  scopedSlotsRule,
  listenersRule,
  childrenBlockRule,
  reactivitySetDeleteRule,
  filtersRewriteRule,
  filtersDetectRule,
  eventBusRule,
  busApiRule,
  createAppRule,
  globalPropertiesRule,
  vmodelCustomRule,
  vmodelValueRule,
  syncVmodelRule,
  elementPlusTemplateRule,
  elementPlusControlVmodelRule,
  dialogModelValueRule,
  elementPlusIconsRule,
  elementPlusImportsRule,
  brandCopyRule,
  envAndGlobRule,
  requestLayerRule,
  vuexImportPiniaRule,
];

export const REGISTERED_RULE_IDS = new Set(RULE_REGISTRY.map((r) => r.ruleId));

REGISTERED_RULE_IDS.add("global.use_plugin");
REGISTERED_RULE_IDS.add("router.v4");
REGISTERED_RULE_IDS.add("vuex.v4");
REGISTERED_RULE_IDS.add("ui.element_detect");
