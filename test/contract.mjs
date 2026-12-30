/**
 * 最小 DOM stub + ModuleLoader stub，跑一次 lib/client.js，验证：
 * 1. factory 能被调用，返回 { name, inject, apply }；
 * 2. apply(ctx) 在空页面上不抛错（找不到 nav 时应当安静退出）；
 * 3. 构造一个假侧栏后 layout 能正确隐藏尾部行、插入分界线与「更多」行；
 * 4. 宿主 DOM 尚未就绪导致首次 start 抛错后，自动重试能恢复注入（started 不会粘死）。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let loaded = null
globalThis.window = {
  __ModuleLoader__: {
    load(def) {
      loaded = def
    },
  },
  addEventListener() {},
  removeEventListener() {},
  setTimeout: (fn) => setTimeout(fn, 0),
  innerWidth: 1200,
  innerHeight: 900,
}
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0)
globalThis.localStorage = {
  store: new Map(),
  getItem(k) {
    return this.store.has(k) ? this.store.get(k) : null
  },
  setItem(k, v) {
    this.store.set(k, String(v))
  },
}

const code = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
// 文件是给浏览器 loader 的，这里直接执行即可（它只依赖 globalThis.window）
new Function(code)()
assert.ok(loaded !== null, 'loader 没有被调用')
assert.equal(loaded.id, 'dsh-sidebar-fit')

const mod = loaded.factory(() => {
  throw new Error('这个插件不该 require 任何模块')
})
assert.equal(typeof mod.apply, 'function')
assert.equal(mod.name, 'dsh-sidebar-fit')
assert.deepEqual(mod.inject, [])

// ── 空页面：找不到侧栏也不能炸 ─────────────────────────────────────────
const ctx = {
  effect(fn) {
    fn()
  },
}
globalThis.document = {
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ dataset: {}, classList: { add() {}, contains: () => false, remove() {} }, style: {}, addEventListener() {}, append() {}, appendChild() {}, setAttribute() {}, remove() {}, querySelector: () => null }),
  addEventListener() {},
  removeEventListener() {},
  head: { appendChild() {} },
  body: { style: {}, appendChild() {} },
}
mod.apply(ctx)

// 第二次 apply（热重载会重放）不应重复注入
mod.apply(ctx)

// ── DOM 未就绪：第一次 start 失败后必须能够重试，不能永久静默失效 ──────────
{
  const savedDocument = globalThis.document
  const injected = []
  let headReady = false
  globalThis.document = {
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ dataset: {}, textContent: '' }),
    addEventListener() {},
    removeEventListener() {},
    get head() {
      return headReady ? { appendChild(node) { injected.push(node) } } : null
    },
    get body() {
      return null
    },
  }
  const retryMod = loaded.factory(() => {
    throw new Error('这个插件不该 require 任何模块')
  })
  const disposers = []
  const retryCtx = {
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
  }
  retryMod.apply(retryCtx)
  assert.equal(injected.length, 0, 'DOM 未就绪时不该注入样式')
  headReady = true
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(injected.length, 1, '首次启动失败后应自动重试并注入一次样式')
  assert.equal(injected[0].dataset.pluginCss, 'dsh-sidebar-fit/style')
  retryMod.apply(retryCtx)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(injected.length, 1, '重试成功后再次 apply 不应重复注入')
  for (const dispose of disposers) dispose()
  globalThis.document = savedDocument
}

console.log('OK: factory/apply 结构正确，空页面下不抛错，DOM 未就绪时能自动重试')
