import fs from "node:fs";
import path from "node:path";

/** 将 Vuex module 对象包装为 Pinia defineStore（保留原 modules 文件结构） */
export function writePiniaStoreFromVuexModules(
  targetRoot: string,
): { written: string[] } {
  const written: string[] = [];
  const storeDir = path.join(targetRoot, "src/store");
  fs.mkdirSync(storeDir, { recursive: true });
  const modulesDir = path.join(storeDir, "modules");
  if (!fs.existsSync(modulesDir)) {
    const empty = `import { createPinia } from 'pinia'
export const pinia = createPinia()
export default {
  install(app) {
    app.use(pinia)
  },
}
`;
    fs.writeFileSync(path.join(storeDir, "index.js"), empty, "utf8");
    return { written: ["src/store/index.js"] };
  }

  const moduleFiles = fs
    .readdirSync(modulesDir)
    .filter((f) => f.endsWith(".js") || f.endsWith(".ts"))
    .map((f) => f.replace(/\.(js|ts)$/, ""));

  /**
   * vuexCompat 不依赖 modules / api，打破：
   * store/index → modules → api/request → store（TDZ: mapGetters）
   */
  const compatJs = `import { createPinia } from 'pinia'

export const pinia = createPinia()

/** 由 store/index 注册各 module factory；此处先建空表避免循环依赖 */
export const storeMap = Object.create(null)

function useStore(ns) {
  const factory = storeMap[ns]
  if (!factory) throw new Error('[v2v3] unknown store module: ' + ns)
  return factory(pinia)
}

export function mapState(namespace, states) {
  if (Array.isArray(states)) {
    const out = {}
    for (const key of states) {
      out[key] = function () {
        return useStore(namespace)[key]
      }
    }
    return out
  }
  const out = {}
  for (const [localKey, srcKey] of Object.entries(states || {})) {
    out[localKey] = function () {
      return useStore(namespace)[srcKey]
    }
  }
  return out
}

export function mapGetters(namespace, getters) {
  return mapState(namespace, getters)
}

export function installVuexCompat(app) {
  app.use(pinia)
  app.config.globalProperties.$store = storeApi
}

export const storeApi = {
  get state() {
    const state = {}
    for (const ns of Object.keys(storeMap)) {
      state[ns] = useStore(ns).$state
    }
    return state
  },
  commit(type, payload) {
    const [ns, name] = String(type).split('/')
    const store = useStore(ns)
    if (typeof store[name] !== 'function') {
      throw new Error('[v2v3] missing mutation/action: ' + type)
    }
    return store[name](payload)
  },
  dispatch(type, payload) {
    const [ns, name] = String(type).split('/')
    const store = useStore(ns)
    if (typeof store[name] !== 'function') {
      throw new Error('[v2v3] missing action: ' + type)
    }
    return store[name](payload)
  },
  install(app) {
    installVuexCompat(app)
  },
}

export default storeApi
`;

  const wrapJs = `import { defineStore } from 'pinia'

/**
 * 把 Vuex module（state/getters/mutations/actions）包成 Pinia store，
 * 使 commit/dispatch 名与 Vuex 一致，利于页面还原。
 */
export function wrapVuexModule(id, mod) {
  const initial =
    typeof mod.state === 'function' ? mod.state() : { ...(mod.state || {}) }

  const getters = {}
  for (const [key, fn] of Object.entries(mod.getters || {})) {
    getters[key] = (state) => fn(state)
  }

  const actions = {}
  for (const [name, mut] of Object.entries(mod.mutations || {})) {
    actions[name] = function (payload) {
      mut(this, payload)
    }
  }
  for (const [name, act] of Object.entries(mod.actions || {})) {
    actions[name] = async function (payload) {
      const ctx = {
        state: this.$state,
        getters: this,
        commit: (type, p) => {
          const local = String(type).includes('/') ? String(type).split('/').pop() : type
          return this[local](p)
        },
        dispatch: (type, p) => {
          const local = String(type).includes('/') ? String(type).split('/').pop() : type
          return this[local](p)
        },
      }
      return act(ctx, payload)
    }
  }

  return defineStore(id, {
    state: () => ({ ...initial }),
    getters,
    actions,
  })
}
`;

  const indexJs = `/**
 * 注册 Pinia stores，并 re-export 兼容层。
 * mapState/mapGetters/default 来自 vuexCompat（无 modules 依赖），避免与 api/request 循环。
 */
import { storeMap } from './vuexCompat'
import { wrapVuexModule } from './wrapVuexModule'
${moduleFiles.map((id) => `import ${id}Mod from './modules/${id}'`).join("\n")}

${moduleFiles
  .map(
    (id) =>
      `export const use${id[0].toUpperCase()}${id.slice(1)}Store = wrapVuexModule('${id}', ${id}Mod)
storeMap.${id} = use${id[0].toUpperCase()}${id.slice(1)}Store`,
  )
  .join("\n")}

export {
  pinia,
  mapState,
  mapGetters,
  storeApi,
  installVuexCompat,
} from './vuexCompat'
export { default } from './vuexCompat'
`;

  fs.writeFileSync(path.join(targetRoot, "src/store/wrapVuexModule.js"), wrapJs, "utf8");
  written.push("src/store/wrapVuexModule.js");
  fs.writeFileSync(path.join(targetRoot, "src/store/vuexCompat.js"), compatJs, "utf8");
  written.push("src/store/vuexCompat.js");
  fs.writeFileSync(path.join(targetRoot, "src/store/index.js"), indexJs, "utf8");
  written.push("src/store/index.js");

  return { written };
}

export function writeVuex4Store(targetRoot: string): { written: string[] } {
  const written: string[] = [];
  const storePath = path.join(targetRoot, "src/store/index.js");
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const modulesDir = path.join(targetRoot, "src/store/modules");
  if (!fs.existsSync(modulesDir)) {
    const store = `import { createStore } from 'vuex'\nexport default createStore({ state: {}, mutations: {}, actions: {}, modules: {} })\n`;
    fs.writeFileSync(storePath, store, "utf8");
    return { written: ["src/store/index.js"] };
  }
  const moduleFiles = fs
    .readdirSync(modulesDir)
    .filter((f) => f.endsWith(".js"))
    .map((f) => f.replace(/\.js$/, ""));

  const store = `import { createStore } from 'vuex'
${moduleFiles.map((id) => `import ${id} from './modules/${id}'`).join("\n")}

export default createStore({
  modules: {
${moduleFiles.map((id) => `    ${id},`).join("\n")}
  }
})
`;
  fs.writeFileSync(storePath, store, "utf8");
  written.push("src/store/index.js");
  return { written };
}
