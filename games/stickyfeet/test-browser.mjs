// test-browser.mjs — 黏脚小岛：无头浏览器实测（三关通关、跳沟、落水、移动、手机布局）
// 跑：node games/stickyfeet/test-browser.mjs
// 需要 playwright-core（不随仓库分发；可用 PLAYWRIGHT_CORE 环境变量指定路径）
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean).find((p) => fs.existsSync(p));

async function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_CORE,
    'playwright-core',
    'file:///C:/Users/34789/Documents/deepseek-harness/default-workspace/ragdoll/node_modules/playwright-core/index.mjs'
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      const spec = c.startsWith('file:') ? c : (c.includes('/') || c.includes('\\') ? pathToFileURL(c).href : c);
      const mod = await import(spec);
      return mod.chromium || (mod.default && mod.default.chromium) || null;
    } catch (e) { /* 试下一个 */ }
  }
  return null;
}

const chromium = await loadPlaywright();
if (!chromium || !chrome) {
  console.log('SKIP test-browser: 需要 playwright-core + Chrome（设 PLAYWRIGHT_CORE / CHROME_PATH 后重跑）');
  process.exit(0);
}

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS  ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  [' + detail + ']' : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message + ' | ' + (e.stack || '').split('\n').slice(0, 3).join(' / ')));
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const t = m.text();
  if (/GL Driver Message|GPU stall/.test(t)) return;
  errors.push('CONSOLE: ' + t);
});
const url = pathToFileURL(path.join(root, 'index.html')).href;
await page.goto(url);
await page.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const api = (fn, ...args) => page.evaluate(({ fn, args }) => {
  const A = window.__sticky;
  return A[fn](...args);
}, { fn, args });
const getState = () => api('getState');
async function waitFor(fn, timeout, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await fn()) return true;
    await sleep(80);
  }
  console.log('    timeout waiting: ' + (label || fn.toString().slice(0, 80)));
  return false;
}

console.log('\n== 1. 开始界面 ==');
check('标题界面可见', await page.locator('#overlayStart').isVisible());
check('选关有 3 张卡', (await page.locator('.level-card').count()) === 3);
check('初始只有第 1 关解锁', (await page.locator('.level-card').nth(0).isEnabled()) && !(await page.locator('.level-card').nth(1).isEnabled()));

// 从界面点第 1 关
await page.locator('.level-card').nth(0).click();
await waitFor(async () => (await getState()).phase === 'playing', 5000, '进入第 1 关');
let s = await getState();
check('点卡片进入第 1 关', s.level === 1 && s.phase === 'playing');
check('HUD 可见', await page.locator('#hud').isVisible());

console.log('\n== 2. 第 1 关：移动 / 点地 / 黏度锁 / 完整通关 ==');
// 键盘走
let p0 = (await getState()).pos;
await page.keyboard.down('KeyW');
const walked = await waitFor(async () => {
  const q = await getState();
  return Math.hypot(q.pos.x - p0.x, q.pos.z - p0.z) > 0.6;
}, 4000, 'WASD 移动');
await page.keyboard.up('KeyW');
await sleep(150);
let p1 = (await getState()).pos;
check('WASD 能移动', walked && Math.hypot(p1.x - p0.x, p1.z - p0.z) > 0.5, '移动 ' + Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(2) + 'm');

// 点地走
const tapTarget = { x: 1.6, z: 4.6 };
const scr = await page.evaluate(({ x, z }) => window.__sticky.worldToScreen(x, 0.02, z), tapTarget);
await page.mouse.click(scr.x, scr.y);
const reached = await waitFor(async () => {
  const q = await getState();
  return Math.hypot(q.pos.x - tapTarget.x, q.pos.z - tapTarget.z) < 0.45;
}, 8000, '点地走到目标');
check('点地面能走过去', reached, '到 (' + (await getState()).pos.x.toFixed(1) + ', ' + (await getState()).pos.z.toFixed(1) + ')');

// 锁档
await api('setPreset', 1);
check('第 1 关锁住黏脚档', (await getState()).preset === 0);
await page.locator('#preset1').click();
check('点锁住的档位也不生效', (await getState()).preset === 0);

// 自动通关第 1 关
const L1 = await page.evaluate(() => window.SF.LEVELS[0]);
await api('teleport', L1.axe.x + 0.5, L1.axe.z);
await api('pressAct');
await waitFor(async () => (await getState()).held === 'axe', 3000, '拿起斧子');
check('拿斧子', (await getState()).held === 'axe');
await api('pressDrop');
await waitFor(async () => (await getState()).held === null, 2000, '丢下斧子');
check('丢斧子', (await getState()).held === null);
await api('pressAct');
await waitFor(async () => (await getState()).held === 'axe', 3000, '重新拿起斧子');
check('丢下后能再捡起来', (await getState()).held === 'axe');

async function chopTree(lv, tree, targetWood) {
  // 站在树旁边能站的位置
  const spots = [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]];
  let ok = false;
  for (const sp of spots) {
    ok = await api('teleport', tree.x + sp[0], tree.z + sp[1]);
    if (ok) break;
  }
  if (!ok) return false;
  await api('pressAct');
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    const st = await getState();
    if (st.wood >= targetWood) return true;
    // 树砍完还没捡到：挪近一点等自动捡
    await sleep(100);
  }
  return (await getState()).wood >= targetWood;
}

// 先顺手拿一颗地上的海星
await api('teleport', L1.stars[0].x, L1.stars[0].z);
await sleep(350);
check('走到海星能收集', (await getState()).stars >= 1, 'stars=' + (await getState()).stars);

let woodGot = 0;
for (const t of L1.trees) {
  if ((await getState()).wood >= L1.need) break;
  const target = (await getState()).wood + 2;
  const ok = await chopTree(L1, t, target);
  woodGot = (await getState()).wood;
  console.log('    砍树 ' + t.x + ',' + t.z + ' → 木头 ' + woodGot + ' ' + (ok ? 'OK' : '未到'));
  if (!ok) break;
}
check('砍树 + 自动捡木头够 4 根', (await getState()).wood >= L1.need, 'wood=' + (await getState()).wood);
await api('teleport', L1.camp.x + 1.0, L1.camp.z);
await api('pressBuild');
const won1 = await waitFor(async () => (await getState()).phase === 'won', 9000, '第 1 关结算');
check('第 1 关建成并结算', won1);
check('结算面板可见', await page.locator('#overlayWin').isVisible());
let save1 = await api('getSave');
check('解锁第 2 关并存档', save1.unlocked === 2 && !!save1.best[1], JSON.stringify(save1.best[1]));

console.log('\n== 3. 第 2 关：黏脚跳沟 / 落水复活 / 通关 ==');
await api('startLevel', 2);
await sleep(300);
check('第 2 关开始，解锁轻快+黏脚', (await getState()).level === 2);
await api('setPreset', 1);
const stickyOk = (await getState()).preset === 1;
await api('setPreset', 2);
check('第 2 关黏脚可用、超黏仍锁定', stickyOk && (await getState()).preset === 1);

// 用真实蓄力跳过 1.75m 水沟
const L2 = await page.evaluate(() => window.SF.LEVELS[1]);
const tk2 = await page.evaluate(() => window.SF.edgeTakeoff(window.SF.LEVELS[1], 0, 1));
await api('teleport', tk2.x, tk2.z);
await api('setYaw', tk2.yaw);
await api('setPreset', 1);
await api('startCharge');
await waitFor(async () => (await getState()).charge >= 0.98, 6000, '蓄满力');
await api('endCharge');
check('起跳后离地', !(await getState()).grounded || (await getState()).pos.x > 1.2);
let landed2 = await waitFor(async () => {
  const st = await getState();
  return st.grounded && st.dying === 0 && st.pos.x > tk2.x + 0.3;
}, 6000, '黏脚满蓄力跳到对岸');
let st2 = await getState();
check('黏脚满蓄力跳到对岸岛', landed2 && st2.terrain === 0 && st2.pos.x > 2.6, 'x=' + st2.pos.x.toFixed(2) + ' terrain=' + st2.terrain);

// 轻快满蓄力跳沟应落水并回岸（只扣 2 秒）
await api('teleport', tk2.x, tk2.z);
await api('setYaw', tk2.yaw);
await api('setPreset', 0);
const tBefore = (await getState()).time;
await api('startCharge');
await waitFor(async () => (await getState()).charge >= 0.98, 6000, '蓄满力');
await api('endCharge');
const splashed = await waitFor(async () => {
  const st = await getState();
  return st.dying > 0 || (st.grounded && st.pos.x < 1.2 && st.time > tBefore + 1.5);
}, 6000, '轻快跳沟落水');
const respawned = await waitFor(async () => {
  const st = await getState();
  return st.grounded && st.dying === 0 && st.pos.x < 1.2 && st.terrain === 0;
}, 6000, '落水后回岸');
let stAfterSplash = await getState();
check('轻快跳沟落水并回岸', splashed && respawned && stAfterSplash.time >= tBefore + 2, '落水回岸, 计时+' + (stAfterSplash.time - tBefore).toFixed(1) + 's');

// 通关第 2 关
await api('teleport', L2.axe.x + 0.5, L2.axe.z);
await api('pressAct');
await waitFor(async () => (await getState()).held === 'axe', 3000, '拿斧子');
for (const t of L2.trees) {
  if ((await getState()).wood >= L2.need) break;
  const target = (await getState()).wood + 2;
  await chopTree(L2, t, target);
  console.log('    砍树 ' + t.x + ',' + t.z + ' → 木头 ' + (await getState()).wood);
}
check('第 2 关木头够 6 根', (await getState()).wood >= L2.need, 'wood=' + (await getState()).wood);
await api('teleport', L2.camp.x + 1.0, L2.camp.z);
await api('pressBuild');
const won2 = await waitFor(async () => (await getState()).phase === 'won', 9000, '第 2 关结算');
check('第 2 关建成并结算', won2 && await page.locator('#overlayWin').isVisible());
let save2 = await api('getSave');
check('解锁第 3 关', save2.unlocked === 3 && !!save2.best[2]);

console.log('\n== 4. 第 3 关：黏脚上高台 / 超黏跳远岛 / 灯塔通关 ==');
await api('startLevel', 3);
await sleep(300);
await api('setPreset', 2);
check('第 3 关三档全开', (await getState()).preset === 2);
const L3 = await page.evaluate(() => window.SF.LEVELS[2]);
// 高台：站主岛边缘外侧，朝向高台
const P = L3.terrain[1], M = L3.terrain[0];
const dirx = M.x - P.x, dirz = M.z - P.z;
const dl = Math.hypot(dirx, dirz);
const ux = dirx / dl, uz = dirz / dl;
const ptx = P.x + ux * (P.r + 0.03), ptz = P.z + uz * (P.r + 0.03);
const pyaw = Math.atan2(-ux, -uz);
await api('teleport', ptx, ptz);
await api('setYaw', pyaw);
await api('setPreset', 1);
await api('startCharge');
await waitFor(async () => (await getState()).charge >= 0.98, 6000, '蓄满力');
await api('endCharge');
const onPlateau = await waitFor(async () => {
  const st = await getState();
  return st.grounded && st.floorY === 1.5;
}, 6000, '黏脚跳上高台');
check('黏脚满蓄力跳上高台 (y=1.5)', onPlateau, JSON.stringify((await getState()).floorY));

// 远岛：主岛边缘朝远岛
const tk3 = await page.evaluate(() => window.SF.edgeTakeoff(window.SF.LEVELS[2], 0, 2));
await api('teleport', tk3.x, tk3.z);
await api('setYaw', tk3.yaw);
await api('setPreset', 2);
await api('startCharge');
await waitFor(async () => (await getState()).charge >= 0.98, 6000, '蓄满力');
await api('endCharge');
const onFar = await waitFor(async () => {
  const st = await getState();
  return st.grounded && st.dying === 0 && st.terrain === 0 && st.pos.x > 6.0;
}, 6000, '超黏满蓄力跳远岛');
check('超黏满蓄力跳到远岛', onFar, 'pos=' + JSON.stringify((await getState()).pos));

// 通关第 3 关
await api('teleport', L3.axe.x + 0.5, L3.axe.z);
await api('pressAct');
await waitFor(async () => (await getState()).held === 'axe', 3000, '拿斧子');
for (const t of L3.trees) {
  if ((await getState()).wood >= L3.need) break;
  const target = (await getState()).wood + 2;
  const ok = await chopTree(L3, t, target);
  console.log('    砍树 ' + t.x + ',' + t.z + ' → 木头 ' + (await getState()).wood + (ok ? '' : ' (没够)'));
  if (!ok) {
    // 可能站的位置被水挡，换角度再试
    for (const sp of [[0, 1.2], [0, -1.2], [1.2, 0], [-1.2, 0]]) {
      if (await api('teleport', t.x + sp[0], t.z + sp[1])) {
        await api('pressAct');
        await sleep(3600);
        if ((await getState()).wood >= target) break;
      }
    }
  }
}
check('第 3 关木头够 8 根', (await getState()).wood >= L3.need, 'wood=' + (await getState()).wood);
await api('teleport', L3.camp.x + 1.0, L3.camp.z);
await api('pressBuild');
const won3 = await waitFor(async () => (await getState()).phase === 'won', 10000, '第 3 关结算');
check('第 3 关灯塔建成并结算', won3 && await page.locator('#overlayWin').isVisible());
check('结算标题是灯塔', (await page.locator('#winTitle').textContent()).includes('灯塔'));
let save3 = await api('getSave');
check('三关成绩都在存档里', !!save3.best[1] && !!save3.best[2] && !!save3.best[3]);
await page.screenshot({ path: path.join(root, '..', '..', 'tmp', 'sticky-win.png') });

console.log('\n== 5. 返回选关 + 刷新后存档仍在 ==');
await page.locator('#winMenu').click();
await waitFor(async () => (await getState()).phase === 'menu', 4000, '返回选关');
check('返回选关后三关卡片都可点', await page.locator('.level-card').nth(2).isEnabled());
await page.reload();
await page.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const saveReload = await api('getSave');
check('刷新页面后存档还在', saveReload.unlocked === 3 && !!saveReload.best[3]);
await page.screenshot({ path: path.join(root, '..', '..', 'tmp', 'sticky-title-final.png') });

console.log('\n== 6. 手机竖屏 390×844 布局/触摸 ==');
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const mpage = await mctx.newPage();
const merrors = [];
mpage.on('pageerror', (e) => merrors.push(e.message));
await mpage.goto(url);
await mpage.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
await mpage.screenshot({ path: path.join(root, '..', '..', 'tmp', 'sticky-m-title.png') });
check('手机开始界面不横向溢出', await mpage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
await mpage.locator('.level-card').nth(0).tap();
await mpage.waitForFunction(() => window.__sticky.getState().phase === 'playing', null, { timeout: 5000 });
await mpage.waitForTimeout(2700);
const layout = await mpage.evaluate(() => {
  const ids = ['questCard', 'topRight', 'hintBar', 'stickyBar', 'actions'];
  const rects = {};
  ids.forEach((id) => {
    const r = document.getElementById(id).getBoundingClientRect();
    rects[id] = { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom };
  });
  function overlap(a, b) {
    return !(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y);
  }
  const pairs = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    if (overlap(rects[ids[i]], rects[ids[j]])) pairs.push(ids[i] + '×' + ids[j]);
  }
  const small = [];
  document.querySelectorAll('#hud button').forEach((b) => {
    const r = b.getBoundingClientRect();
    if (r.width < 44 || r.height < 44) small.push(b.id + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
  });
  return { pairs, small, overflow: document.documentElement.scrollWidth > window.innerWidth + 1, rects };
});
check('手机 HUD 各块不重叠', layout.pairs.length === 0, layout.pairs.join(', ') || 'ok');
check('手机按钮都 ≥ 44px', layout.small.length === 0, layout.small.join(', ') || 'ok');
check('手机页面不横向溢出', !layout.overflow);
// 触摸点地走
const mp0 = await mpage.evaluate(() => window.__sticky.getState().pos);
const mscr = await mpage.evaluate(() => window.__sticky.worldToScreen(1.2, 0.02, 1.6));
await mpage.touchscreen.tap(mscr.x, mscr.y);
await mpage.waitForTimeout(1800);
const mp1 = await mpage.evaluate(() => window.__sticky.getState().pos);
check('手机触摸点地能移动', Math.hypot(mp1.x - mp0.x, mp1.z - mp0.z) > 0.3, '移动 ' + Math.hypot(mp1.x - mp0.x, mp1.z - mp0.z).toFixed(2) + 'm');
await mpage.screenshot({ path: path.join(root, '..', '..', 'tmp', 'sticky-m-play.png') });
await mctx.close();

check('桌面/手机均无页面错误', errors.length === 0 && merrors.length === 0, errors.concat(merrors).slice(0, 3).join(' | '));

console.log('\n结果: ' + pass + ' passed, ' + fail + ' failed');
await browser.close();
if (fail > 0) {
  console.log('errors: ' + JSON.stringify(errors.concat(merrors), null, 1));
  process.exit(1);
}
