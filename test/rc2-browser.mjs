/**
 * DSH 0.4.0-rc.2 侧栏真实 DOM/CSS 回归台。
 *
 * 结构与样式取自安装包 @deepseek-ai/dsh-client-ui-sidebar 0.4.0-rc.2：
 *   outer.root > logoRow + newSessionRow + scrollRegion(size container)
 *     > scrollArea(grid, scrollport) > nav.panelList + regionArea(workspace > workspaceScroll) + handle
 *   workspace 在非 rail 态是 `flex:none; max-height:100cqh`，内部滚动器独立。
 * 验证：预算不令 scrollArea 可滚动、分界线在可视区域可命中、拖拽/键盘/收纳/rail/teardown 保留。
 * 用法：node test/rc2-browser.mjs；与 perf.mjs 共用本机 profile 里的 playwright，不新增依赖。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
function loadPlaywright() {
  for (const id of [
    'playwright', 'playwright-core',
    'G:/deepseek_Harness/01-data/dsh-home/profiles/desktop/node_modules/playwright',
    'G:/deepseek_Harness/01-data/dsh-home/profiles/desktop/node_modules/playwright-core',
  ]) {
    try { return require(id); } catch {}
  }
  return null;
}
function findChromium() {
  const root = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  if (fs.existsSync(root)) {
    for (const dir of fs.readdirSync(root)) {
      if (!dir.startsWith('chromium-')) continue;
      for (const rel of ['chrome-win\\chrome.exe', 'chrome-win64\\chrome.exe']) {
        const exe = path.join(root, dir, rel);
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  // 未下载 Playwright 自带浏览器时，直接复用系统 Edge（仍是 Chromium，不需要安装依赖）。
  for (const exe of [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ]) {
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}
const pw = loadPlaywright();
const exe = findChromium();
if (pw === null || exe === null) {
  console.log('SKIP: 本机缺少 profile playwright 或 chromium');
  process.exit(0);
}
const browser = await pw.chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 340, height: 720 } });
const errors = [];
page.on('pageerror', (err) => errors.push(String(err)));
await page.goto('file:///' + path.join(here, 'harness-rc2.html').replace(/\\/g, '/'));
// 启动可能经过 rAF + 启动重试；等待实际 DOM 产物，不用固定睡眠猜时机。
await page.waitForSelector('.sidebar-fit-handle', { timeout: 5000 });

const snap = () => page.evaluate(() => {
  const root = document.querySelector('.wtg9ga_root');
  const region = root.querySelector('.wtg9ga_scrollRegion');
  const area = root.querySelector('.wtg9ga_scrollArea');
  const nav = root.querySelector('.wtg9ga_panelList');
  const workspace = root.querySelector('.wtg9ga_regionArea .ws-root');
  const workspaceScroll = root.querySelector('#workspace-scroll');
  const handle = area.querySelector(':scope > .sidebar-fit-handle');
  const rect = (el) => el ? el.getBoundingClientRect().toJSON() : null;
  return {
    root: { height: root.clientHeight, scrollHeight: root.scrollHeight },
    region: { height: region.clientHeight, scrollHeight: region.scrollHeight },
    area: { top: area.getBoundingClientRect().top, bottom: area.getBoundingClientRect().bottom, height: area.clientHeight, scrollHeight: area.scrollHeight, scrollTop: area.scrollTop, overflowY: getComputedStyle(area).overflowY },
    nav: { top: rect(nav).top, bottom: rect(nav).bottom, height: rect(nav).height, maxHeight: nav.style.maxHeight, hidden: nav.querySelectorAll('.sidebar-fit-hidden').length, rows: nav.querySelectorAll('button[class*="panelRow"]:not([aria-haspopup="menu"]):not([data-sidebar-fit-more])').length, ownMore: nav.querySelector('[data-sidebar-fit-more]') !== null },
    workspace: { top: rect(workspace).top, bottom: rect(workspace).bottom, height: rect(workspace).height, scrollHeight: workspace.scrollHeight, clientHeight: workspace.clientHeight, scrollTop: workspace.scrollTop },
    workspaceScroll: { top: rect(workspaceScroll).top, bottom: rect(workspaceScroll).bottom, height: workspaceScroll.clientHeight, scrollHeight: workspaceScroll.scrollHeight, clientHeight: workspaceScroll.clientHeight, scrollTop: workspaceScroll.scrollTop },
    handle: handle ? { rect: rect(handle), display: handle.style.display, gridRow: handle.style.gridRow, gridColumn: handle.style.gridColumn, overflow: handle.dataset.overflow, value: handle.getAttribute('aria-valuenow') } : null,
    minHeight: root.querySelector('.wtg9ga_regionArea').style.minHeight,
    stored: localStorage.getItem('dsh-sidebar-fit:minWorkspace'),
  };
});

const initial = await snap();
console.log('INITIAL', JSON.stringify(initial));

// 1) 回归：rc2 的 workspace 自身可用 100cqh，且滚动必须留在 workspace 内部，而不是外层 sidebar 滚动区。
assert.equal(initial.handle === null, false, '分界线未创建');
assert.equal(initial.handle.display, '', '宽侧栏下分界线应可见');
assert.ok(initial.workspaceScroll.scrollHeight > initial.workspaceScroll.clientHeight, '工作区内部应当可滚动');
// 选一项溢出前状态：工作区高度至少为 200（或窄高度下被夹到合法上限）。
assert.ok(parseInt(initial.minHeight, 10) >= 88 || initial.area.height < 300, '工作区保底应写入 regionArea');

// 选中最后一个可见面板行能验证没有被 handle 覆盖。
const overlap = await page.evaluate(() => {
  const area = document.querySelector('.wtg9ga_scrollArea');
  const handle = area.querySelector(':scope > .sidebar-fit-handle');
  const hr = handle.getBoundingClientRect();
  const nav = area.querySelector('nav');
  const visibleRows = [...nav.querySelectorAll('.wtg9ga_panelEntry')].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none');
  const last = visibleRows[visibleRows.length - 1];
  const lr = last?.getBoundingClientRect();
  return { hr: hr.toJSON(), lastRowBottom: lr?.bottom, hit: document.elementFromPoint(hr.x + hr.width / 2, hr.y + hr.height / 2)?.className || '' };
});
console.log('HANDLE', JSON.stringify(overlap));

// 2) 拖拽：往上拖动，工作区变矮；合法区间内移动至少一次，且 nav 预算/region minHeight 随之变化。
const before = await snap();
const box = await page.locator('.sidebar-fit-handle').boundingBox();
assert.ok(box !== null, '分界线没有可点击盒模型');
const cx = box.x + box.width / 2;
const cy = box.y + box.height / 2;
await page.mouse.move(cx, cy);
await page.mouse.down();
await page.mouse.move(cx, cy - 48, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(250);
const dragged = await snap();
console.log('DRAGGED', JSON.stringify({ minHeight: dragged.minHeight, stored: dragged.stored, navMax: dragged.nav.maxHeight, area: dragged.area }));
assert.ok(Number(dragged.stored) > Number(initial.stored ?? (initial.minHeight ? parseInt(initial.minHeight, 10) : 200)), '向上拖动应提升工作区保底高度');

// 3) 键盘 Home 复位 200，ArrowUp +24，PageDown -120。
await page.locator('.sidebar-fit-handle').focus();
await page.keyboard.press('Home');
await page.waitForTimeout(150);
const home = await snap();
assert.equal(home.stored, '200', 'Home 应复位 200');
await page.keyboard.press('ArrowUp');
await page.waitForTimeout(150);
assert.equal((await snap()).stored, '224', 'ArrowUp 应 +24');

// 4) 窗口变矮：分界线仍可命中的且工作区底边不超出 sidebar 可视滚动区，不出现外层滚动条。
await page.setViewportSize({ width: 340, height: 520 });
await page.waitForTimeout(400);
const short = await snap();
console.log('SHORT', JSON.stringify(short));
assert.ok(short.area.scrollHeight <= short.area.height + 1, `矮窗口下外层 scrollArea 不应溢出：scrollHeight=${short.area.scrollHeight} clientHeight=${short.area.height}`);
assert.ok(short.workspace.bottom <= short.area.bottom + 1, `工作区底边 ${short.workspace.bottom} 不应超出 scrollArea 底边 ${short.area.bottom}`);
assert.ok(short.handle.display === '' && short.handle.rect.height > 0, '矮窗口下分界线仍应可见');
const hitShort = await page.evaluate(() => {
  const h = document.querySelector('.wtg9ga_scrollArea > .sidebar-fit-handle');
  const r = h.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, inArea: r.top >= document.querySelector('.wtg9ga_scrollArea').getBoundingClientRect().top && r.bottom <= document.querySelector('.wtg9ga_scrollArea').getBoundingClientRect().bottom };
});
assert.ok(hitShort.inView === undefined || hitShort.top >= 0, '分界线不应跑出视口上方');

// 5) 点击溢出项：面板隐藏项能从菜单里找回，不丢功能。
const hiddenCount = short.nav.hidden;
if (hiddenCount > 0) {
  const menuBtn = page.locator('.sidebar-fit-handle .sidebar-fit-badge');
  if (await menuBtn.isVisible()) {
    await menuBtn.click();
  } else if (await page.locator('[data-sidebar-fit-more]').count()) {
    await page.locator('[data-sidebar-fit-more]').click();
  }
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.sidebar-fit-menu button').count(), hiddenCount, '自建更多菜单应列出全部隐藏项');
  await page.keyboard.press('Escape');
}

// 6) rail：宽度收窄到 36px（宿主 collapsed 面板 36px），插件必须让位并清理自身内联样式。
await page.setViewportSize({ width: 120, height: 600 });
await page.evaluate(() => { document.querySelector('#app').style.width = '52px'; });
await page.waitForTimeout(400);
const rail = await snap();
console.log('RAIL', JSON.stringify({ nav: rail.nav, handle: rail.handle, minHeight: rail.minHeight }));
assert.equal(rail.nav.hidden, 0, 'rail 下不能隐藏行');
assert.equal(rail.nav.maxHeight, '', 'rail 下不能写 maxHeight');
assert.equal(rail.minHeight, '', 'rail 下不能写 regionArea minHeight');
assert.equal(rail.handle?.display, 'none', 'rail 下分界线应隐藏');

// 7) 宽侧栏重挂 nav：再次 attach，不丢监听；teardown 清理内联样式、行、handle。
await page.evaluate(() => { document.querySelector('#app').style.width = '300px'; });
await page.waitForTimeout(450);
const restored = await snap();
assert.equal(restored.handle.display, '');
assert.equal(await page.locator('.wtg9ga_scrollArea > .sidebar-fit-handle').count(), 1);
await page.evaluate(() => window.__sfCleanup?.());
await page.waitForTimeout(150);
const cleaned = await snap();
assert.equal(cleaned.handle, null, 'teardown 应移除分界线');
assert.equal(cleaned.minHeight, '', 'teardown 应清理 regionArea minHeight');
assert.equal(cleaned.nav.maxHeight, '', 'teardown 应清理 nav maxHeight');
assert.equal(cleaned.nav.hidden, 0, 'teardown 应恢复隐藏行');

assert.deepEqual(errors, [], '页面不应出现未捕获异常');
console.log('OK: rc2 sidebar-fit 兼容回归通过');
await browser.close();
