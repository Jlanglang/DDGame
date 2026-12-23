// test-browser.mjs — 黏脚小岛：无头浏览器实测
// 覆盖：自由岛单模式（无三关）基础移动/黏度/蓄力/砍树/落水、P1 互动（看海/木马/猫/烤火/6 件事/6 星）、
//       P2 小菜园/钓鱼/秘密基地/图鉴/持久化、P3 空投（小飞机→投箱→伞降→开箱奖励）、
//       手机竖屏/横屏/强制横竖屏布局与触摸摇杆。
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
// 出错也要关掉浏览器，别留下孤儿 headless Chrome 吃 CPU
async function fatal(err) {
  console.error('\n测试异常中断: ' + (err && err.stack ? err.stack : err));
  try { await browser.close(); } catch (e) { /* ignore */ }
  process.exit(1);
}
process.on('uncaughtException', fatal);
process.on('unhandledRejection', fatal);

// ---- 通用小工具 ----
function sumVals(o) {
  return Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0);
}
function rectsOf(page, ids) {
  return page.evaluate((ids) => {
    const out = {};
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) { out[id] = null; return; }
      const r = el.getBoundingClientRect();
      out[id] = { x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width, h: r.height, display: getComputedStyle(el).display };
    });
    return out;
  }, ids);
}
function overlapPairs(rects) {
  const ids = Object.keys(rects).filter((id) => rects[id] && rects[id].display !== 'none');
  const pairs = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = rects[ids[i]], b = rects[ids[j]];
      if (!(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y)) pairs.push(ids[i] + '×' + ids[j]);
    }
  }
  return pairs;
}
function smallButtons(page, selector) {
  return page.evaluate((selector) => {
    const small = [];
    document.querySelectorAll(selector).forEach((b) => {
      const cs = getComputedStyle(b);
      if (cs.display === 'none' || b.getClientRects().length === 0) return;
      const r = b.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) small.push((b.id || b.tagName) + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
    });
    return small;
  }, selector);
}
// 给某个页面绑定 __sticky 快捷调用 + waitFor（每次轮询 80ms）
function bindPage(pg) {
  const call = (fn, ...args) => pg.evaluate(({ fn, args }) => {
    const A = window.__sticky;
    return A[fn](...args);
  }, { fn, args });
  const state = () => call('getState');
  async function waitFor(fn, timeout, label) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await fn()) return true;
      await sleep(80);
    }
    console.log('    timeout waiting: ' + (label || fn.toString().slice(0, 80)));
    return false;
  }
  return { call, state, waitFor };
}
function watchErrors(pg, bag, tag) {
  pg.on('pageerror', (e) => bag.push(tag + 'PAGEERROR: ' + e.message + ' | ' + (e.stack || '').split('\n').slice(0, 2).join(' / ')));
  pg.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/GL Driver Message|GPU stall/.test(t)) return;
    bag.push(tag + 'CONSOLE: ' + t);
  });
}

// ?lowcpu=1：无头软件渲染省 CPU（game.js 里关抗锯齿/阴影、pixelRatio=1、每 4 帧才 render，逻辑仍每帧跑）
const url = pathToFileURL(path.join(root, 'index.html')).href + '?lowcpu=1';

// ============================================================
// 桌面端：1280×800
// ============================================================
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
watchErrors(page, errors, '');
await page.goto(url);
await page.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const { call: api, state: getState, waitFor } = bindPage(page);

console.log('\n== 1. 开始界面（自由岛单模式）==');
check('标题界面可见', await page.locator('#overlayStart').isVisible());
const startDom = await page.evaluate(() => ({
  buttons: Array.from(document.querySelectorAll('#overlayStart button')).map((b) => b.id),
  startFree: !!document.getElementById('startFreeBtn') && document.getElementById('startFreeBtn').offsetParent !== null,
  freeRoam: !!document.getElementById('freeRoamBtn'),
  levelCards: document.querySelectorAll('.level-card').length,
  levelList: !!document.getElementById('levelList'),
  questCard: !!document.getElementById('questCard'),
  timer: !!document.getElementById('timer'),
  overlayWin: !!document.getElementById('overlayWin')
}));
check('开始界面只有一个主按钮 #startFreeBtn', startDom.buttons.length === 1 && startDom.buttons[0] === 'startFreeBtn' && startDom.startFree, JSON.stringify(startDom.buttons));
check('没有三关 / 旧自由岛入口 DOM（#freeRoamBtn / .level-card / #levelList）', !startDom.freeRoam && startDom.levelCards === 0 && !startDom.levelList, JSON.stringify(startDom));
check('没有旧关卡 HUD / 结算 DOM（#questCard / #timer / #overlayWin）', !startDom.questCard && !startDom.timer && !startDom.overlayWin);
check('桌面不显示横竖屏切换按钮', await page.evaluate(() => getComputedStyle(document.getElementById('orientBtn')).display === 'none'));
const scriptSrcs = await page.evaluate(() => Array.from(document.scripts).map((s) => s.getAttribute('src') || ''));
check('脚本版本 ?v=18，且含 src/cozy.js?v=18 / src/airdrop.js?v=18 / src/house.js?v=18 / src/boat.js?v=18',
  scriptSrcs.some((s) => /src\/cozy\.js\?v=18$/.test(s)) &&
  scriptSrcs.some((s) => /src\/airdrop\.js\?v=18$/.test(s)) &&
  scriptSrcs.some((s) => /src\/house\.js\?v=18$/.test(s)) &&
  scriptSrcs.some((s) => /src\/boat\.js\?v=18$/.test(s)) &&
  scriptSrcs.filter((s) => /\?v=18$/.test(s)).length >= 9,
  scriptSrcs.filter(Boolean).join(' '));

await page.locator('#startFreeBtn').click();
await waitFor(async () => (await getState()).phase === 'playing', 5000, '点击进入自由岛');
let s = await getState();
check('点 #startFreeBtn 进入自由岛', s.phase === 'playing' && s.level === 'free' && s.free === true, JSON.stringify({ phase: s.phase, level: s.level, free: s.free }));
check('开始界面收起、HUD 可见', !(await page.locator('#overlayStart').isVisible()) && await page.locator('#hud').isVisible());
check('小岛小事卡片可见且 6 个 .fc-item', await page.locator('#freeCard').isVisible() && (await page.locator('#freeCard .fc-item').count()) === 6, 'items=' + (await page.locator('#freeCard .fc-item').count()));
check('进入后无 questCard / timer / overlayWin', await page.evaluate(() => !document.getElementById('questCard') && !document.getElementById('timer') && !document.getElementById('overlayWin')));
const air0 = (await getState()).airdrop;
check('进入自由岛后空投初始为 idle（timer>0 / crate=null / plane=null）',
  !!air0 && air0.phase === 'idle' && air0.timer > 0 && air0.crate === null && air0.plane === null,
  air0 ? JSON.stringify(air0) : 'null');

console.log('\n== 2. 自由岛基础：移动 / 点地 / 黏度三档 / 蓄力跳高台 / 斧子 / 砍树 / 落水回岸 ==');
// WASD 走
const p0 = (await getState()).pos;
await page.keyboard.down('KeyW');
const walked = await waitFor(async () => {
  const q = await getState();
  return Math.hypot(q.pos.x - p0.x, q.pos.z - p0.z) > 0.6;
}, 4000, 'WASD 移动');
await page.keyboard.up('KeyW');
await sleep(150);
const p1 = (await getState()).pos;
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

// 三档黏度始终开放（没有锁）
check('初始黏度档为轻快', (await getState()).preset === 0);
await page.locator('#preset1').click();
const p1ok = await waitFor(async () => (await getState()).preset === 1, 2000, '点 #preset1 切黏脚');
await page.locator('#preset2').click();
const p2ok = await waitFor(async () => (await getState()).preset === 2, 2000, '点 #preset2 切超黏');
const presetDom = await page.evaluate(() => ({
  locked: document.querySelectorAll('.preset.locked, .preset[disabled]').length,
  on: Array.from(document.querySelectorAll('.preset')).map((b) => b.classList.contains('on')),
  cls: document.getElementById('preset2').className
}));
check('三档黏度始终开放：#preset1 / #preset2 点了就切', p1ok && p2ok, 'preset=' + (await getState()).preset);
check('黏度按钮无锁定态（无 .locked / disabled）', presetDom.locked === 0 && presetDom.on[2] === true && !presetDom.cls.includes('locked'), JSON.stringify(presetDom));

// 蓄力落点预览 + 黏脚满蓄力跳上高台（同时是「跳岛」）
await api('setPreset', 1);
await api('teleport', 7.4, 0.55);
await api('setCamera', 0, 0.46, 8.2);
await api('setYaw', Math.PI);
await sleep(200);
await api('startCharge');
const previewOk = await waitFor(async () => {
  const q = await getState();
  return q.charge >= 0.95 && !!q.preview && q.preview.water === false && q.preview.y >= 1.4;
}, 8000, '蓄力落点预览（高台）');
const prevState = await getState();
check('蓄力时出现落点预览圈（高台 y≈1.5）', previewOk, prevState.preview ? JSON.stringify(prevState.preview) : 'null');
await api('endCharge');
const jumped = await waitFor(async () => {
  const q = await getState();
  return q.grounded && q.dying === 0 && q.floorY >= 1.4 && q.freeTasks.island === true;
}, 8000, '黏脚满蓄力跳上高台并记跳岛');
const landSt = await getState();
check('黏脚满蓄力跳上高台 + 清单记「跳岛」', jumped, 'floorY=' + landSt.floorY + ' tasks=' + JSON.stringify(landSt.freeTasks));
check('起跳后落点预览收起', (await getState()).preview === null);

// 拿 / 丢 / 再捡斧子
await api('teleport', 2.7, 3.2);
await api('pressAct');
const gotAxe = await waitFor(async () => (await getState()).held === 'axe', 5000, '捡起斧子');
check('走到斧子旁按拿能捡起斧子', gotAxe);
await api('pressDrop');
const dropped = await waitFor(async () => (await getState()).held === null, 3000, '丢下斧子');
check('丢斧子', dropped);
await api('pressAct');
const reAxe = await waitFor(async () => (await getState()).held === 'axe', 4000, '再捡起斧子');
check('丢下后能再捡起来', reAxe);

// 自由挥砍（空挥也挥）
await waitFor(async () => { const q = await getState(); return q.grounded && !q.swinging; }, 3000, '等站稳');
const airRes = await page.evaluate(() => { window.__sticky.pressAct(); return window.__sticky.getState(); });
check('原地自由挥砍（不走路、空挥也挥）', airRes.job === null && airRes.swinging === true, JSON.stringify({ job: airRes.job, swinging: airRes.swinging }));
await waitFor(async () => !(await getState()).swinging, 6000, '等这一刀收势');

// 自由挥砍砍树 + 自动捡木头 + 记「砍树」清单
const freeLv = await page.evaluate(() => window.SF.FREE);
const chopTree = freeLv.trees[0]; // (8.8, 3.8)；别砍 (7.8,-4.0)：后面镜头遮挡用例要用
check('边上有树、树位与配置一致', Math.abs(chopTree.x - 8.8) < 0.01 && Math.abs(chopTree.z - 3.8) < 0.01, JSON.stringify(chopTree));
async function chopTreeAt(tree, targetWood) {
  await api('teleport', tree.x - 0.65, tree.z);
  await sleep(120);
  await api('pressAct');
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    const q = await getState();
    if (q.wood >= targetWood && q.freeTasks.chop) return true;
    // 自由挥砍：连按接力下一刀（0.44s 一刀），掉落的木头走近自动捡
    if (q.grounded && !q.swinging && q.dying === 0) await api('pressAct');
    await sleep(80);
  }
  return false;
}
const wood0 = (await getState()).wood;
const chopped = await chopTreeAt(chopTree, wood0 + 2);
const chopSt = await getState();
check('自由挥砍砍倒树 + 自动捡木头（wood +2）', chopped && chopSt.wood >= wood0 + 2, 'wood=' + wood0 + '→' + chopSt.wood);
check('砍倒树记「砍树」清单', chopSt.freeTasks.chop === true, JSON.stringify(chopSt.freeTasks));

// 轻快满蓄力跳不过 1.75m 的沟 → 落水自动回岸（不再 +2 秒，不卡死）
const tk = await page.evaluate(() => window.SF.edgeTakeoff(window.SF.FREE, 0, 2));
check('主岛→左远岛沟宽约 1.75m', Math.abs(tk.gap - 1.75) < 0.1, 'gap=' + tk.gap.toFixed(2));
check('传送到主岛缘起跳点', await api('teleport', tk.x, tk.z));
await api('setYaw', tk.yaw);
await api('setPreset', 0);
await api('startCharge');
const charged = await waitFor(async () => (await getState()).charge >= 0.98, 8000, '轻快蓄满力');
const beforeJump = await getState();
await api('endCharge');
const splashed = await waitFor(async () => (await getState()).dying > 0, 8000, '轻快跳沟落水');
const respawned = await waitFor(async () => {
  const q = await getState();
  return q.grounded && q.dying === 0 && q.terrain >= 0 && Math.hypot(q.pos.x - tk.x, q.pos.z - tk.z) < 0.35;
}, 8000, '落水后回岸');
const afterSplash = await getState();
const dtJump = afterSplash.time - beforeJump.time;
check('轻快满蓄力跳沟会落水并自动回岸', charged && splashed && respawned, '落点回 (' + afterSplash.pos.x.toFixed(2) + ', ' + afterSplash.pos.z.toFixed(2) + ') terrain=' + afterSplash.terrain);
check('落水回岸不再 +2 秒（只走飞行 + 入水时间）', dtJump < 2.4 && dtJump > 0.7, '计时 +' + dtJump.toFixed(2) + 's');
const pAfter0 = afterSplash.pos;
await page.keyboard.down('KeyW');
const walkAfter = await waitFor(async () => {
  const q = await getState();
  return Math.hypot(q.pos.x - pAfter0.x, q.pos.z - pAfter0.z) > 0.25;
}, 4000, '回岸后还能走');
await page.keyboard.up('KeyW');
check('落水回岸后不卡死，能继续走', walkAfter, '移动 ' + Math.hypot((await getState()).pos.x - pAfter0.x, (await getState()).pos.z - pAfter0.z).toFixed(2) + 'm');

console.log('\n== 3. P1 自由岛互动：看海 / 木马 / 猫 / 烤火 / 6 件事 / 6 星 / 镜头 / 菜单 ==');
const spots = await page.evaluate(() => window.__sticky.freeSpots());
check('freeSpots 带 P1 互动点（pier/horse/cat/fire/mushrooms/sign）', !!(spots.pier && spots.horse && spots.cat && spots.fire && spots.sign && spots.mushrooms && spots.mushrooms.length > 0), JSON.stringify({ pier: !!spots.pier, horse: !!spots.horse, cat: !!spots.cat, fire: !!spots.fire, sign: !!spots.sign, mushrooms: spots.mushrooms.length }));

// 看海
await api('teleport', spots.pier.x - spots.pier.dirx * 3, spots.pier.z - spots.pier.dirz * 3);
const pierNear = await waitFor(async () => (await getState()).interact === 'pier', 5000, '栈桥边看海互动');
// 提示条原文是「在栈桥边看会儿海 · 按 E 或点这里」——注意是「看会儿海」，别只匹配「看海」
const pierHintOk = await waitFor(async () => {
  const t = await page.locator('#hintText').textContent();
  return t.includes('看会儿海') || t.includes('看海');
}, 4000, '看海提示');
check('栈桥边出现看海互动 + 提示条', pierNear && pierHintOk, 'interact=' + (await getState()).interact + ' hint=' + (await page.locator('#hintText').textContent()));
await api('interact');
const cinemaOn = await waitFor(async () => (await getState()).cinema === true, 4000, '看海镜头');
const seaMarked = await waitFor(async () => (await getState()).freeTasks.sea === true, 2000, '看海记清单');
check('看海镜头进入并记「看海」', cinemaOn && seaMarked);
const cinemaHudHidden = await waitFor(() => page.evaluate(() =>
  document.body.classList.contains('cinema-mode') &&
  getComputedStyle(document.getElementById('actions')).opacity === '0' &&
  getComputedStyle(document.getElementById('stickyBar')).opacity === '0' &&
  getComputedStyle(document.getElementById('freeCard')).opacity === '0' &&
  getComputedStyle(document.getElementById('topRight')).opacity === '0'), 4000, '看海收起操作 HUD');
check('看海时收起操作 HUD（actions/stickyBar/freeCard/topRight）', cinemaHudHidden);
const cinemaHintOk = await waitFor(async () => {
  const t = await page.locator('#hintText').textContent();
  return t.includes('海风') && t.includes('起身');
}, 2000, '看海提示条文案');
check('看海提示条提示点屏幕 / 按 E 起身', cinemaHintOk, await page.locator('#hintText').textContent());
await page.locator('#hintBar').click();
const cinemaOff = await waitFor(async () => (await getState()).cinema === false, 4000, '点提示条起身');
check('点提示条起身回到自由漫游', cinemaOff && await page.evaluate(() => !document.body.classList.contains('cinema-mode')));

// 起身后应回到岸上并能走（回归：旧 exitCinema 把位置留在栈桥尽头 pierSeat，地形 -999，走不动也点不动）
const standPos = await getState();
await api('setCamera', spots.pier.yaw, 0.46, 8.2);
await page.keyboard.down('KeyW');
const walkBackLand = await waitFor(async () => {
  const q = await getState();
  return q.terrain >= 0 && Math.hypot(q.pos.x - standPos.pos.x, q.pos.z - standPos.pos.z) > 0.4;
}, 4000, '看海起身后走回岸上');
await page.keyboard.up('KeyW');
const standAfter = await getState();
check('看海起身后回到可走动的岸上（不卡在栈桥尽头）', walkBackLand && standAfter.terrain >= 0,
  '起身位置 (' + standPos.pos.x.toFixed(2) + ', ' + standPos.pos.z.toFixed(2) + ') terrain=' + standPos.terrain +
  ' → 移动 ' + Math.hypot(standAfter.pos.x - standPos.pos.x, standAfter.pos.z - standPos.pos.z).toFixed(2) + 'm terrain=' + standAfter.terrain);

// 摇木马
await api('teleport', spots.horse.x + 0.9, spots.horse.z);
const horseNear = await waitFor(async () => (await getState()).interact === 'horse', 4000, '木马互动');
check('木马边出现摇木马互动', horseNear, 'interact=' + (await getState()).interact);
await api('interact');
const horseDone = await waitFor(async () => (await getState()).freeTasks.horse === true, 2000, '摇木马记清单');
check('摇木马记清单', horseDone);

// 猫：靠近记任务、摸后跟随
const cat0 = spots.cat;
await api('teleport', cat0.x + 1.2, cat0.z);
const catMarked = await waitFor(async () => (await getState()).freeTasks.cat === true, 4000, '靠近小猫记找猫');
check('靠近小猫记「找猫」', catMarked);
const catNear = await waitFor(async () => (await getState()).interact === 'cat', 3000, '小猫互动');
check('小猫边出现摸摸互动', catNear, 'interact=' + (await getState()).interact);
await api('interact');
await sleep(150);
await api('teleport', cat0.x + 3.6, cat0.z + 0.6);
const catFollowed = await waitFor(async () => {
  const c = (await page.evaluate(() => window.__sticky.freeSpots())).cat;
  return Math.hypot(c.x - cat0.x, c.z - cat0.z) > 1.4;
}, 6000, '猫跟随');
const catNow = (await page.evaluate(() => window.__sticky.freeSpots())).cat;
check('摸摸小猫后猫会跟上', catFollowed, '猫从 (' + cat0.x.toFixed(1) + ',' + cat0.z.toFixed(1) + ') 到 (' + catNow.x.toFixed(1) + ',' + catNow.z.toFixed(1) + ')');

// 烤火
await api('teleport', spots.fire.x + 1.0, spots.fire.z);
const fireNear = await waitFor(async () => (await getState()).interact === 'fire', 4000, '篝火互动');
check('篝火边出现烤火互动', fireNear, 'interact=' + (await getState()).interact);
await api('interact');
const fireDone = await waitFor(async () => (await getState()).freeTasks.fire === true, 2000, '烤火记清单');
check('烤火记清单', fireDone);

// 小岛小事 6/6（砍树 / 跳岛在第二节已真实完成）
const tasksNow = (await getState()).freeTasks;
check('小岛小事 6 项全部完成', Object.keys(tasksNow).length === 6 && Object.values(tasksNow).every(Boolean), JSON.stringify(tasksNow));
const cardNow = await page.evaluate(() => ({
  title: document.getElementById('fcTitle').textContent,
  done: document.getElementById('fcDone').textContent,
  all: document.getElementById('freeCard').classList.contains('all-done'),
  doneItems: document.querySelectorAll('#freeCard .fc-item.done').length
}));
check('清单 6/6 全亮 + all-done + 标题「全做完啦」', cardNow.all && cardNow.done === '6/6' && cardNow.doneItems === 6 && cardNow.title === '全做完啦', JSON.stringify(cardNow));

// 装饰小互动：蘑菇 / 歪路牌
const m0 = spots.mushrooms[0];
await api('teleport', m0.x, m0.z);
const mushOk = await waitFor(async () => ((await getState()).decor || {}).mushroom >= 1, 3000, '踩蘑菇');
check('踩到蘑菇会弹一下', mushOk, JSON.stringify((await getState()).decor));
await api('teleport', spots.sign.x, spots.sign.z);
const signOk = await waitFor(async () => ((await getState()).decor || {}).sign >= 1, 3000, '碰路牌');
check('路过歪路牌会晃', signOk, JSON.stringify((await getState()).decor));

// 神奇果（duang 果）：吃了会一直duang（站着不动也算），再吃一颗是关
check('freeSpots 带神奇果位置', !!(spots.duang && typeof spots.duang.x === 'number'), JSON.stringify(spots.duang));
await api('teleport', spots.duang.x, spots.duang.z);
const duangNear = await waitFor(async () => (await getState()).interact === 'duang', 4000, '神奇果互动');
check('去营地路上的神奇果可互动', duangNear, 'interact=' + (await getState()).interact + ' hint=' + (await page.locator('#hintText').textContent()));
await api('interact');
check('吃下神奇果获得 duang 力量', (await getState()).duangPower === true);
const gaitCfg = await page.evaluate(() => ({
  hop: window.SF.CHAR_DUANG.GAIT_HOP,
  sq: window.SF.CHAR_DUANG.GAIT_STEP_SQUASH,
  head: window.SF.CHAR_DUANG.GAIT_HEAD_LAG,
  hat: window.SF.CHAR_DUANG.GAIT_HAT_BOB
}));
check('duang 参考视频放大档生效（hop 0.24 / squash 0.26 / 头帽滞后）',
  gaitCfg.hop === 0.24 && gaitCfg.sq === 0.26 && gaitCfg.head > 0 && gaitCfg.hat > 0, JSON.stringify(gaitCfg));
const idleDuang = await waitFor(async () => {
  const cs = await api('charState');
  return !!(cs.duang && cs.duang.power > 0.8 && Math.abs(cs.duang.squash) > 0.04);
}, 5000, '站着不动也一直duang');
check('站着不动也一直duang（不是靠走路触发）', idleDuang, JSON.stringify(await api('charState')));
await api('interact');
check('再吃一颗关掉 duang 力量', (await getState()).duangPower === false);

// 6 颗星：逐颗 teleport + waitFor stars 增加（不写死 sleep）
const starTotal = freeLv.stars.length;
let starsOk = starTotal === 6;
for (let i = 0; i < starTotal; i++) {
  const star = freeLv.stars[i];
  await api('teleport', star.x, star.z);
  const got = await waitFor(async () => (await getState()).stars >= i + 1, 5000, '收第 ' + (i + 1) + ' 颗星');
  if (!got) { starsOk = false; console.log('    第 ' + (i + 1) + ' 颗星没收到 @(' + star.x + ',' + star.z + ')'); }
}
const starDone = await waitFor(async () => {
  const q = await getState();
  return q.freeStarDone === true && q.stars === starTotal;
}, 4000, '6 星集齐庆祝');
const starSt = await getState();
check('6 颗星全部收集', starsOk && starSt.stars === starTotal, 'stars=' + starSt.stars + '/' + starTotal);
check('6 星集齐触发庆祝（freeStarDone）', starDone);
check('右上角海星计数显示 ★ 6/6', (await page.locator('#starCount').textContent()).trim() === '★ 6/6', await page.locator('#starCount').textContent());

// 镜头遮挡
await api('teleport', 11.4, -4.2);
await api('setCamera', -Math.PI / 2, 0.46, 8.2);
const occShort = await waitFor(async () => (await getState()).camActual < 6.5, 3000, '镜头遮挡收近');
check('镜头被树/高台挡住时自动收近', occShort, 'camActual=' + (await getState()).camActual);
await api('teleport', -6, 6);
await api('setCamera', 0, 0.46, 8.2);
const occClear = await waitFor(async () => Math.abs((await getState()).camActual - 8.2) < 0.8, 3000, '空旷处镜头恢复');
check('空旷处镜头恢复原距离', occClear, 'camActual=' + (await getState()).camActual);

// 菜单：按钮齐全 / 菜单开图鉴 / 继续 / 重开 / 回标题
await page.locator('#menuBtn').click();
const menuOpen = await waitFor(async () => (await getState()).paused === true, 3000, '打开菜单');
check('点 #menuBtn 打开菜单并暂停', menuOpen && await page.locator('#overlayMenu').isVisible());
const menuBtns = await page.evaluate(() => ['resumeBtn', 'menuCollectBtn', 'menuRestartBtn', 'menuBackBtn', 'menuMuteBtn'].map((id) => {
  const el = document.getElementById(id);
  return { id, ok: !!el && el.offsetParent !== null };
}));
check('菜单按钮齐全（继续 / 图鉴 / 重开 / 回标题 / 声音）', menuBtns.every((b) => b.ok), menuBtns.map((b) => b.id + ':' + b.ok).join(' '));
await page.locator('#menuCollectBtn').click();
const colFromMenu = await waitFor(async () => {
  const q = await getState();
  return q.collectOpen === true && await page.locator('#overlayCollect').isVisible();
}, 3000, '菜单打开图鉴');
const colDom = await page.evaluate(() => ({
  crops: document.querySelectorAll('#collectCrops .collect-item').length,
  fish: document.querySelectorAll('#collectFish .collect-item').length,
  base: document.getElementById('collectBase').textContent,
  stats: document.querySelectorAll('#collectStats .collect-item').length
}));
check('菜单能打开图鉴，四块内容齐全（菜 3 / 鱼 4 / 基地 / 收藏）', colFromMenu && colDom.crops === 3 && colDom.fish === 4 && colDom.stats >= 3 && colDom.base.includes('秘密基地'), JSON.stringify(colDom));
if (colFromMenu) await page.locator('#collectClose').click();
else await api('closeCollect');
const colClosed = await waitFor(async () => (await getState()).collectOpen === false, 3000, '关闭图鉴');
check('#collectClose 关闭图鉴并回到菜单', colFromMenu && colClosed && await page.locator('#overlayCollect').isHidden() && await page.locator('#overlayMenu').isVisible());
await page.locator('#resumeBtn').click();
const resumed = await waitFor(async () => {
  const q = await getState();
  return q.paused === false && q.phase === 'playing';
}, 3000, '继续游戏');
check('#resumeBtn 继续游戏', resumed && await page.locator('#overlayMenu').isHidden());

await page.locator('#menuBtn').click();
await waitFor(async () => (await getState()).paused === true, 3000, '再开菜单');
await page.locator('#menuRestartBtn').click();
const restarted = await waitFor(async () => {
  const q = await getState();
  return q.phase === 'playing' && q.paused === false && q.wood === 0 && q.stars === 0 && q.freeStarDone === false &&
    q.freeTasks && Object.values(q.freeTasks).every((v) => !v);
}, 6000, '重开自由岛');
const restSt = await getState();
check('#menuRestartBtn 重开自由岛（木头/星星/清单/庆祝归零）', restarted, JSON.stringify({ wood: restSt.wood, stars: restSt.stars, freeStarDone: restSt.freeStarDone, tasks: restSt.freeTasks }));

await page.locator('#menuBtn').click();
await waitFor(async () => (await getState()).paused === true, 3000, '第三次开菜单');
await page.locator('#menuBackBtn').click();
const backMenu = await waitFor(async () => (await getState()).phase === 'menu', 4000, '回标题');
check('#menuBackBtn 回标题：#overlayStart 可见、HUD 收起', backMenu && await page.locator('#overlayStart').isVisible() && await page.locator('#hud').isHidden());
await page.locator('#startFreeBtn').click();
const reEnter = await waitFor(async () => {
  const q = await getState();
  return q.phase === 'playing' && q.level === 'free' && q.free === true;
}, 5000, '从标题再进自由岛');
const reSt = await getState();
check('从标题再进自由岛状态干净（wood/stars/清单归零）', reEnter && reSt.wood === 0 && reSt.stars === 0 && Object.values(reSt.freeTasks).every((v) => !v), JSON.stringify({ wood: reSt.wood, stars: reSt.stars, tasks: reSt.freeTasks }));

console.log('\n== 4. P2：小菜园 / 钓鱼 / 秘密基地 / 图鉴 / 持久化 ==');
let p2 = await getState();
check('进入自由岛后 cozy 已初始化（4 格菜地 / 钓鱼 idle / 基地 0~3 级）',
  !!p2.cozy && Array.isArray(p2.cozy.garden) && p2.cozy.garden.length === 4 && p2.cozy.garden.every((g) => g.stage === 'empty' && g.cropId === null) &&
  !!p2.cozy.fishing && p2.cozy.fishing.phase === 'idle' && p2.cozy.base.stage === 0 && p2.cozy.base.maxStage === 3 &&
  !!p2.cozy.crops && Object.keys(p2.cozy.crops).length === 3 && !!p2.cozy.fish && Object.keys(p2.cozy.fish).length === 4,
  p2.cozy ? JSON.stringify({ garden: p2.cozy.garden.length, fishing: p2.cozy.fishing, base: p2.cozy.base, crops: p2.cozy.crops, fish: p2.cozy.fish }) : 'null');
const spots2 = await page.evaluate(() => window.__sticky.freeSpots());
const garden = spots2.garden;
check('freeSpots 提供菜园 4 点 / 钓鱼点 / 基地点',
  Array.isArray(garden) && garden.length === 4 && !!spots2.fishing && !!spots2.base,
  JSON.stringify({ garden, fishing: spots2.fishing, base: spots2.base }));
check('菜地点在主岛 y=0、基地点在高台 y=1.5、钓点在岸上 y=0',
  (await api('terrainHeight', garden[0].x, garden[0].z)) === 0 &&
  (await api('terrainHeight', spots2.base.x, spots2.base.z)) === 1.5 &&
  (await api('terrainHeight', spots2.fishing.x, spots2.fishing.z)) === 0,
  JSON.stringify({ gardenY: await api('terrainHeight', garden[0].x, garden[0].z), baseY: await api('terrainHeight', spots2.base.x, spots2.base.z), fishY: await api('terrainHeight', spots2.fishing.x, spots2.fishing.z) }));

// ---- 小菜园：4 块地播种 → 催熟 → 收获 ----
async function plantPlots(indices) {
  const out = [];
  for (const i of indices) {
    await api('teleport', garden[i].x, garden[i].z);
    const near = await waitFor(async () => {
      const q = await getState();
      return q.interact === 'garden' && q.interactIndex === i;
    }, 4000, '菜地 ' + i + ' 互动');
    await api('interact');
    const ok = await waitFor(async () => {
      const q = await getState();
      return q.cozy.garden[i].cropId !== null && q.cozy.garden[i].stage === 'growing';
    }, 2500, '菜地 ' + i + ' 播种');
    const st = await getState();
    out.push({ i, ok: near && ok, cropId: st.cozy.garden[i].cropId, cropName: st.cozy.garden[i].cropName, stage: st.cozy.garden[i].stage, grow: st.cozy.garden[i].grow });
  }
  return out;
}
async function harvestPlots(indices) {
  let ok = true;
  for (const i of indices) {
    await api('teleport', garden[i].x, garden[i].z);
    const near = await waitFor(async () => {
      const q = await getState();
      return q.interact === 'garden' && q.interactIndex === i;
    }, 4000, '菜地 ' + i + ' 收获互动');
    if (!near) { ok = false; continue; }
    await api('interact');
    const done = await waitFor(async () => {
      const q = await getState();
      return q.cozy.garden[i].cropId === null && q.cozy.garden[i].stage === 'empty';
    }, 2500, '菜地 ' + i + ' 收获');
    if (!done) ok = false;
  }
  return ok;
}

await api('teleport', garden[0].x, garden[0].z);
const emptyHintOk = await waitFor(async () => {
  const t = await page.locator('#hintText').textContent();
  return t.includes('空着') && t.includes('种');
}, 3000, '空地提示');
check('空地提示条提示种菜', emptyHintOk, await page.locator('#hintText').textContent());

const planted = await plantPlots([0, 1, 2, 3]);
check('4 块菜地都能播种（空 → 生长中，cropId 非空）',
  planted.every((p) => p.ok && !!p.cropId && p.stage === 'growing' && p.grow > 0),
  JSON.stringify(planted.map((p) => p.cropId + ':' + p.grow + 's:' + p.stage)));
const growHintOk = await waitFor(async () => {
  const t = await page.locator('#hintText').textContent();
  return t.includes('还在长') && t.includes('等');
}, 3000, '生长中提示');
check('生长中提示条显示还要等几秒', growHintOk, await page.locator('#hintText').textContent());

const growN = await api('cozyGrow');
const ripeOk = await waitFor(async () => (await getState()).cozy.garden.every((g) => g.stage === 'ripe' && g.t >= g.grow), 3000, 'cozyGrow 催熟');
const ripeHintOk = await waitFor(async () => {
  const t = await page.locator('#hintText').textContent();
  return t.includes('收获');
}, 3000, '成熟提示');
check('cozyGrow() 让 4 块地成熟，提示条变「收获」', growN === 4 && ripeOk && ripeHintOk, 'grow=' + growN + ' hint=' + (await page.locator('#hintText').textContent()));

const cropsBefore = Object.assign({}, (await getState()).cozy.crops);
const expectCrops = Object.assign({}, cropsBefore);
planted.forEach((p) => { expectCrops[p.cropId] = (expectCrops[p.cropId] || 0) + 1; });
const harvested = await harvestPlots([0, 1, 2, 3]);
const cropsAfter = (await getState()).cozy.crops;
const cropsMatch = Object.keys(expectCrops).every((k) => cropsAfter[k] === expectCrops[k]);
const gardenEmpty = (await getState()).cozy.garden.every((g) => g.cropId === null && g.stage === 'empty');
check('成熟后收获：地块清空、对应作物计数 +1', harvested && cropsMatch && gardenEmpty, JSON.stringify({ expect: expectCrops, actual: cropsAfter }));

// 图鉴：收获后对应 .collect-item.got 出现并带数量
await page.locator('#collectBtn').click();
const colOpen = await waitFor(async () => {
  const q = await getState();
  return q.collectOpen === true && await page.locator('#overlayCollect').isVisible();
}, 3000, '#collectBtn 打开图鉴');
const colCropDom = await page.evaluate(() => ({
  got: Array.from(document.querySelectorAll('#collectCrops .collect-item.got')).map((el) => el.textContent),
  all: document.querySelectorAll('#collectCrops .collect-item').length,
  fishGot: document.querySelectorAll('#collectFish .collect-item.got').length,
  base: document.getElementById('collectBase').textContent,
  stats: Array.from(document.querySelectorAll('#collectStats .collect-item')).map((el) => el.textContent),
  paused: window.__sticky.getState().paused
}));
const expectTypes = Object.keys(expectCrops).filter((k) => expectCrops[k] > 0);
check('HUD #collectBtn 打开图鉴并暂停游戏', colOpen && colCropDom.paused === true);
check('图鉴里已收获作物标 got 并带 ×数量', colCropDom.all === 3 && colCropDom.got.length === expectTypes.length && colCropDom.got.every((t) => /×\d+/.test(t)), JSON.stringify(colCropDom.got));
check('还没钓鱼时鱼篓没有 got', colCropDom.fishGot === 0, 'fishGot=' + colCropDom.fishGot);
check('图鉴基地/收藏块有内容', colCropDom.base.includes('秘密基地 0/3') && colCropDom.stats.length === 5 && colCropDom.stats.some((t) => t.includes('小岛小事')) && colCropDom.stats.some((t) => t.includes('小房子')), JSON.stringify({ base: colCropDom.base, stats: colCropDom.stats }));
if (colOpen) await page.locator('#collectClose').click();
else await api('closeCollect');
const colHudClosed = await waitFor(async () => {
  const q = await getState();
  return q.collectOpen === false && q.paused === false;
}, 3000, '关闭图鉴恢复游戏');
check('#collectClose 关闭图鉴并恢复游戏', colOpen && colHudClosed && await page.locator('#overlayCollect').isHidden());

// ---- 钓鱼：抛竿 → 咬钩 → 收竿 ----
const fishSpot = spots2.fishing;
await api('teleport', fishSpot.x, fishSpot.z);
const fishNear = await waitFor(async () => (await getState()).interact === 'fishing', 4000, '钓鱼点互动');
check('钓鱼点出现钓鱼互动', fishNear, 'interact=' + (await getState()).interact + ' hint=' + (await page.locator('#hintText').textContent()));
await api('interact');
const fishingOn = await waitFor(async () => {
  const q = await getState();
  return q.fishing === true && q.cozy && q.cozy.fishing.phase === 'wait';
}, 3000, '抛竿等待咬钩');
check('抛竿后进入等待咬钩（fishing=true, phase=wait）', fishingOn);
const waitHintOk = await waitFor(async () => (await page.locator('#hintText').textContent()).includes('等鱼儿咬钩'), 2000, '等咬钩提示');
check('等咬钩时提示条有提示', waitHintOk, await page.locator('#hintText').textContent());
const fishBefore = Object.assign({}, (await getState()).cozy.fish);
// cozyBite + 读咬钩相位/提示 一帧内同步做完，避免错过 1.15s 咬钩窗口
const biteRes = await page.evaluate(() => {
  window.__sticky.cozyBite();
  const st = window.__sticky.getState();
  return { phase: st.cozy.fishing.phase, hint: document.getElementById('hintText').textContent, fishing: st.fishing };
});
check('cozyBite() 让鱼咬钩（phase=bite，提示条变咬钩）', biteRes.fishing === true && biteRes.phase === 'bite' && biteRes.hint.includes('咬钩'), JSON.stringify(biteRes));
await api('interact');
const caught = await waitFor(async () => {
  const q = await getState();
  return q.fishing === false && q.cozy.fishing.phase === 'idle' && sumVals(q.cozy.fish) === sumVals(fishBefore) + 1;
}, 3000, '收竿钓到鱼');
const fishAfter = (await getState()).cozy.fish;
const caughtId = Object.keys(fishAfter).find((k) => fishAfter[k] > (fishBefore[k] || 0));
check('咬钩后收竿钓到鱼，鱼篓 +1', caught && !!caughtId, JSON.stringify({ before: fishBefore, after: fishAfter }));
const saveAfterCatch = await api('getSave');
check('钓到鱼后写入存档 cozy.fish', !!caughtId && !!saveAfterCatch.cozy && saveAfterCatch.cozy.fish[caughtId] === fishAfter[caughtId], JSON.stringify(saveAfterCatch.cozy && saveAfterCatch.cozy.fish));
await page.locator('#collectBtn').click();
const fishColOpen = await waitFor(async () => (await getState()).collectOpen === true, 3000, '开图鉴看鱼');
const fishGotDom = await page.evaluate(() => Array.from(document.querySelectorAll('#collectFish .collect-item.got')).map((el) => el.textContent));
if (fishColOpen) await page.locator('#collectClose').click();
else await api('closeCollect');
await waitFor(async () => (await getState()).collectOpen === false, 3000, '关图鉴');
check('图鉴鱼篓出现对应鱼的 got 项', fishColOpen && fishGotDom.length === 1 && /×1/.test(fishGotDom[0]), JSON.stringify(fishGotDom));

// ---- 秘密基地：三级（缺料提示 → 升级 → 扣木头/作物/鱼）----
const baseSpot = spots2.base;
await api('teleport', baseSpot.x, baseSpot.z);
const baseNear = await waitFor(async () => (await getState()).interact === 'base', 4000, '基地互动');
check('秘密基地出现建造互动', baseNear, 'interact=' + (await getState()).interact + ' hint=' + (await page.locator('#hintText').textContent()));
const miss0 = await page.evaluate(() => {
  window.__sticky.interact();
  const st = window.__sticky.getState();
  return { toast: document.getElementById('toast').textContent, stage: st.cozy.base.stage, wood: st.wood };
});
check('没木头时基地不升级并提示「木头还差 2 根」', miss0.stage === 0 && miss0.wood === 0 && miss0.toast.includes('木头还差 2 根'), JSON.stringify(miss0));

const giveRes = await api('giveWood', 6);
check('giveWood(6) 补到 6 根木头', giveRes === 6 && (await getState()).wood === 6, 'wood=' + giveRes);
const woodBefore1 = (await getState()).wood;
await api('interact');
const st1ok = await waitFor(async () => (await getState()).cozy.base.stage === 1, 3000, '基地升到 1 级');
const after1 = await getState();
check('基地升到 1 级（搭个小木棚），扣木头 2', st1ok && after1.wood === woodBefore1 - 2 && after1.cozy.crops.carrot + after1.cozy.crops.strawberry + after1.cozy.crops.pumpkin === 4,
  'stage=' + after1.cozy.base.stage + ' wood=' + woodBefore1 + '→' + after1.wood + ' crops=' + JSON.stringify(after1.cozy.crops));

const woodBefore2 = (await getState()).wood;
await api('interact');
const st2ok = await waitFor(async () => (await getState()).cozy.base.stage === 2, 3000, '基地升到 2 级');
const after2 = await getState();
check('基地升到 2 级（挂灯串、铺小毯），扣木头 2 + 作物 2', st2ok && after2.wood === woodBefore2 - 2 && sumVals(after2.cozy.crops) === 2,
  'stage=' + after2.cozy.base.stage + ' wood=' + woodBefore2 + '→' + after2.wood + ' crops=' + JSON.stringify(after2.cozy.crops));

// 3 级要 作物 3 + 鱼 1；此时只有 2 个作物 → 应拒绝并提示
const miss3 = await page.evaluate(() => {
  window.__sticky.interact();
  const st = window.__sticky.getState();
  return { toast: document.getElementById('toast').textContent, stage: st.cozy.base.stage, wood: st.wood, crops: st.cozy.crops, fish: st.cozy.fish };
});
check('材料不够升 3 级时拒绝并提示缺「作物还差 1 个」',
  miss3.stage === 2 && miss3.wood === 2 && sumVals(miss3.crops) === 2 && miss3.toast.includes('作物还差 1 个'),
  JSON.stringify({ toast: miss3.toast, stage: miss3.stage, wood: miss3.wood, crops: miss3.crops }));

// 再种一轮补齐作物（4 块地播种 → 催熟 → 收获 → 共 6 个）
const planted2 = await plantPlots([0, 1, 2, 3]);
check('第二轮 4 块地也能播种', planted2.every((p) => p.ok && !!p.cropId), JSON.stringify(planted2.map((p) => p.cropId)));
await api('cozyGrow');
const ripe2 = await waitFor(async () => (await getState()).cozy.garden.every((g) => g.stage === 'ripe'), 3000, '第二轮催熟');
const harvested2 = await harvestPlots([0, 1, 2, 3]);
const crops2 = (await getState()).cozy.crops;
check('第二轮收获后作物共 6 个', ripe2 && harvested2 && sumVals(crops2) === 6, JSON.stringify(crops2));

// 3 级：扣木头 2 + 作物 3 + 鱼 1，并触发满级庆祝（先走回基地点，别在菜地里按 E）
await api('teleport', baseSpot.x, baseSpot.z);
const baseNear3 = await waitFor(async () => {
  const q = await getState();
  return q.interact === 'base';
}, 5000, '第三轮回到基地互动');
check('收完菜回到基地点出现建造互动', baseNear3, 'interact=' + (await getState()).interact);
const build3 = await page.evaluate(() => {
  window.__sticky.interact();
  const st = window.__sticky.getState();
  return { toast: document.getElementById('toast').textContent, stage: st.cozy.base.stage, wood: st.wood, crops: st.cozy.crops, fish: st.cozy.fish, phase: st.phase };
});
check('基地升到 3 级（藏宝箱、插小旗），扣木头 2 + 作物 3 + 鱼 1',
  build3.stage === 3 && build3.wood === 0 && sumVals(build3.crops) === 3 && sumVals(build3.fish) === 0 && build3.toast.includes('秘密基地搭好啦'),
  JSON.stringify({ toast: build3.toast, stage: build3.stage, wood: build3.wood, crops: build3.crops, fish: build3.fish }));
check('满级后仍在正常游玩状态', build3.phase === 'playing');
const baseFullHint = await waitFor(async () => {
  const t = await page.locator('#hintText').textContent();
  return t.includes('搭好啦');
}, 3000, '满级基地提示');
check('满级基地提示条提示「搭好啦」', baseFullHint, await page.locator('#hintText').textContent());

// 满级后基地互动改为看图鉴
await api('interact');
const baseOpensCollect = await waitFor(async () => {
  const q = await getState();
  return q.collectOpen === true && await page.locator('#overlayCollect').isVisible();
}, 3000, '满级基地看图鉴');
const colBaseDom = await page.evaluate(() => ({
  base: document.getElementById('collectBase').textContent,
  stats: Array.from(document.querySelectorAll('#collectStats .collect-item')).map((el) => el.textContent),
  cropGot: Array.from(document.querySelectorAll('#collectCrops .collect-item.got')).map((el) => el.textContent),
  fishGot: Array.from(document.querySelectorAll('#collectFish .collect-item.got')).map((el) => el.textContent)
}));
check('满级后基地互动打开图鉴', baseOpensCollect);
check('图鉴显示基地 3/3 搭好啦 + 收藏项', colBaseDom.base.includes('3/3') && colBaseDom.base.includes('搭好啦') && colBaseDom.stats.some((t) => t.includes('秘密基地') && t.includes('3/3')), JSON.stringify(colBaseDom.base));
check('图鉴保留作物/鱼的已收集记录', colBaseDom.cropGot.length >= 1 && colBaseDom.fishGot.length === 1, JSON.stringify({ crops: colBaseDom.cropGot, fish: colBaseDom.fishGot }));
if (baseOpensCollect) {
  await page.locator('#collectClose').click();
  await waitFor(async () => (await getState()).collectOpen === false, 3000, '关图鉴');
} else {
  await api('closeCollect');
}

// ---- 持久化：存档形状 + 刷新后进度保留 ----
const saveBefore = await api('getSave');
const saveKeys = Object.keys(saveBefore).sort().join(',');
check('存档形状 {muted, seenHelp, cozy, house}，不再有 unlocked / best', saveKeys === 'cozy,house,muted,seenHelp' && saveBefore.unlocked === undefined && saveBefore.best === undefined, saveKeys);
const snapCozy = saveBefore.cozy;
check('存档 cozy 含 crops / fish / ever / baseStage / garden，且基地 3 级',
  !!snapCozy && !!snapCozy.crops && !!snapCozy.fish && !!snapCozy.ever && snapCozy.baseStage === 3 && Array.isArray(snapCozy.garden) && snapCozy.garden.length === 4,
  snapCozy ? JSON.stringify({ baseStage: snapCozy.baseStage, crops: snapCozy.crops, fish: snapCozy.fish, ever: snapCozy.ever, garden: snapCozy.garden }) : 'null');
const lsRaw = await page.evaluate(() => window.localStorage.getItem('stickyfeet.v2.save'));
let lsParsed = null;
try { lsParsed = JSON.parse(lsRaw); } catch (e) { /* ignore */ }
check('localStorage stickyfeet.v2.save 已写入 cozy 进度', !!lsParsed && JSON.stringify(lsParsed.cozy) === JSON.stringify(snapCozy), lsRaw ? lsRaw.slice(0, 120) : 'null');
const cozyBeforeReload = (await getState()).cozy;
const stateSnap = { crops: cozyBeforeReload.crops, fish: cozyBeforeReload.fish, base: cozyBeforeReload.base };

await page.reload();
await page.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const saveAfterReload = await api('getSave');
check('刷新后菜单阶段存档仍在（cozy 深比较一致）', !!saveAfterReload.cozy && JSON.stringify(saveAfterReload.cozy) === JSON.stringify(snapCozy), JSON.stringify(saveAfterReload.cozy && { baseStage: saveAfterReload.cozy.baseStage, crops: saveAfterReload.cozy.crops, fish: saveAfterReload.cozy.fish }));
check('刷新后开始界面仍是单按钮自由岛', await page.locator('#overlayStart').isVisible() && (await page.locator('#overlayStart button').count()) === 1);
await page.locator('#startFreeBtn').click();
await waitFor(async () => (await getState()).phase === 'playing', 5000, '刷新后再进自由岛');
const cozyAfterReload = (await getState()).cozy;
check('刷新后重新上岛：作物/鱼篓/基地与刷新前一致',
  !!cozyAfterReload && JSON.stringify(cozyAfterReload.crops) === JSON.stringify(stateSnap.crops) &&
  JSON.stringify(cozyAfterReload.fish) === JSON.stringify(stateSnap.fish) &&
  cozyAfterReload.base.stage === stateSnap.base.stage && cozyAfterReload.base.maxStage === 3,
  JSON.stringify({ before: stateSnap, after: cozyAfterReload && { crops: cozyAfterReload.crops, fish: cozyAfterReload.fish, base: cozyAfterReload.base } }));
await page.locator('#collectBtn').click();
const colAfterReload = await waitFor(async () => (await getState()).collectOpen === true, 3000, '刷新后开图鉴');
const colReloadDom = await page.evaluate(() => ({
  base: document.getElementById('collectBase').textContent,
  cropGot: document.querySelectorAll('#collectCrops .collect-item.got').length,
  fishGot: document.querySelectorAll('#collectFish .collect-item.got').length
}));
await page.locator('#collectClose').click();
await waitFor(async () => (await getState()).collectOpen === false, 3000, '刷新后关图鉴');
check('刷新后图鉴仍显示已收集内容（基地 3/3、作物/鱼 got）',
  colAfterReload && colReloadDom.base.includes('3/3') && colReloadDom.cropGot >= 1 && colReloadDom.fishGot === 1,
  JSON.stringify(colReloadDom));

// ============================================================
// P3 空投：小飞机 → 投箱 → 伞降落地 → 按 E 开箱 → 奖励入账 + 存档
// ============================================================
console.log('\n== 5. P3 空投：小飞机 → 投箱 → 伞降落地 → 开箱奖励入账与存档 ==');
const p3Start = await getState();
check('P3 开始时（刷新重进后）空投为 idle（timer>0 / crate=null / plane=null）',
  !!p3Start.airdrop && p3Start.airdrop.phase === 'idle' && p3Start.airdrop.timer > 0 &&
  p3Start.airdrop.crate === null && p3Start.airdrop.plane === null,
  p3Start.airdrop ? JSON.stringify(p3Start.airdrop) : 'null');

const flySt = await page.evaluate(() => window.__sticky.airdropNow());
check('airdropNow() 立刻起飞：phase=flying、plane 出现、crate=null',
  !!flySt && flySt.phase === 'flying' && !!flySt.plane && flySt.crate === null &&
  typeof flySt.plane.progress === 'number' && flySt.plane.progress < 0.2,
  flySt ? JSON.stringify({ phase: flySt.phase, plane: flySt.plane, crate: flySt.crate, timer: flySt.timer }) : 'null');

// 落地约 8s 游戏时间（投箱 0.55*6.5=3.575s + 伞降 3.1~4.4s）；软件渲染低帧率下超时放宽到 28s，期间不做别的等待
const landedOk = await waitFor(async () => {
  const q = await getState();
  return !!q.airdrop && q.airdrop.phase === 'landed' && !!q.airdrop.crate && q.airdrop.plane === null;
}, 28000, '空投箱伞降落地');
const landedSt = await getState();
const crate = await api('airdropPos');
const crateState = landedSt.airdrop.crate;
check('等至 airdrop.phase=landed 且 crate 非空、plane 收起',
  landedOk && !!crate && !!crateState && crate.x === crateState.x && crate.z === crateState.z && Math.abs(crate.y) < 0.01,
  JSON.stringify({ crate: crateState, timer: landedSt.airdrop.timer, phase: landedSt.airdrop.phase }));
const crateSafe = crate || { x: 0, z: 0, y: -999 };
const crateTerrain = await api('terrainHeight', crateSafe.x, crateSafe.z);
const crateR = Math.hypot(crateSafe.x, crateSafe.z);
check('空投箱落在主岛陆地（terrainHeight=0，岛心 3.5~12m）',
  !!crate && crateTerrain === 0 && crateR >= 3.4 && crateR <= 12.1,
  'crate=(' + crateSafe.x.toFixed(2) + ', ' + crateSafe.z.toFixed(2) + ') r=' + crateR.toFixed(2) + ' terrain=' + crateTerrain + ' y=' + crateSafe.y);

const crateTp = crate ? await api('teleport', crate.x, crate.z) : false;
const crateNear = await waitFor(async () => (await getState()).interact === 'airdrop', 5000, '空投箱互动');
const crateHintOk = await waitFor(async () => (await page.locator('#hintText').textContent()).includes('空投箱'), 4000, '空投箱提示');
check('传送到空投箱边出现开箱互动 + 提示条',
  crateTp && crateNear && crateHintOk,
  'interact=' + (await getState()).interact + ' hint=' + (await page.locator('#hintText').textContent()));

const beforeOpen = await getState();
const saveBeforeOpen = await api('getSave');
const openRes = await page.evaluate(() => {
  window.__sticky.interact();
  const st = window.__sticky.getState();
  return {
    toast: document.getElementById('toast').textContent,
    airdrop: st.airdrop,
    wood: st.wood,
    crops: st.cozy.crops,
    fish: st.cozy.fish,
    save: window.__sticky.getSave()
  };
});
check('开箱后箱子收起：airdrop 回 idle、crate=null、下一趟倒计时 70~110s',
  !!openRes.airdrop && openRes.airdrop.phase === 'idle' && openRes.airdrop.crate === null && openRes.airdrop.plane === null &&
  openRes.airdrop.timer >= 69.5 && openRes.airdrop.timer <= 110.5,
  JSON.stringify(openRes.airdrop));

// 奖励：木 +3（35%）/ 菜 +1（35%）/ 鱼 +1（30%），恰好一种到账
const dWood = openRes.wood - beforeOpen.wood;
const dCrops = sumVals(openRes.crops) - sumVals(beforeOpen.cozy.crops);
const dFish = sumVals(openRes.fish) - sumVals(beforeOpen.cozy.fish);
const rewardKind = (dWood === 3 && dCrops === 0 && dFish === 0) ? 'wood'
  : (dCrops === 1 && dWood === 0 && dFish === 0) ? 'crop'
    : (dFish === 1 && dWood === 0 && dCrops === 0) ? 'fish' : null;
check('开箱奖励到账：木头 +3 / 菜 +1 / 鱼 +1 恰好一种',
  !!rewardKind,
  JSON.stringify({
    reward: rewardKind, dWood, dCrops, dFish,
    wood: beforeOpen.wood + '→' + openRes.wood,
    cropsBefore: beforeOpen.cozy.crops, cropsAfter: openRes.crops,
    fishBefore: beforeOpen.cozy.fish, fishAfter: openRes.fish
  }));
let rewardId = null;
let rewardName = null;
if (rewardKind === 'crop') rewardId = Object.keys(openRes.crops).find((k) => openRes.crops[k] > beforeOpen.cozy.crops[k]);
if (rewardKind === 'fish') rewardId = Object.keys(openRes.fish).find((k) => openRes.fish[k] > beforeOpen.cozy.fish[k]);
if (rewardId) {
  rewardName = await page.evaluate(({ kind, id }) => {
    const list = kind === 'crop' ? window.SF.CozyLogic.CROPS : window.SF.CozyLogic.FISH;
    const it = list.find((x) => x.id === id);
    return it ? it.name : null;
  }, { kind: rewardKind, id: rewardId });
}
const expectLabel = rewardKind === 'wood' ? '木头 ×3' : (rewardName ? rewardName + ' ×1' : '');
check('开箱 toast 文案与奖励一致（空投补给：…）',
  !!rewardKind && !!expectLabel && openRes.toast.includes('空投补给：' + expectLabel),
  openRes.toast + ' / expect 空投补给：' + expectLabel);

// 菜/鱼：进 cozy 库存 + 图鉴 ever + 存档；木头：只加本次游玩，不动 cozy 存档
const cozyBeforeOpen = saveBeforeOpen.cozy;
const cozyAfterOpen = openRes.save.cozy;
if (rewardKind === 'crop' || rewardKind === 'fish') {
  const kindKey = rewardKind === 'crop' ? 'crops' : 'fish';
  const beforeN = cozyBeforeOpen ? (cozyBeforeOpen[kindKey][rewardId] || 0) : -1;
  const afterN = cozyAfterOpen ? (cozyAfterOpen[kindKey][rewardId] || 0) : -1;
  check('菜/鱼奖励写入存档 cozy 计数 +1，并记入图鉴 ever',
    afterN === beforeN + 1 && !!cozyAfterOpen.ever && cozyAfterOpen.ever[kindKey][rewardId] === true,
    JSON.stringify({ kind: rewardKind, id: rewardId, name: rewardName, before: beforeN, after: afterN, ever: cozyAfterOpen && cozyAfterOpen.ever && cozyAfterOpen.ever[kindKey] }));
} else {
  check('木头奖励不入 cozy 存档（wood 只算本次游玩，cozy 存档不变）',
    !!cozyAfterOpen && JSON.stringify(cozyAfterOpen) === JSON.stringify(cozyBeforeOpen),
    'wood +3, cozy save unchanged');
}
const lsAfterOpen = await page.evaluate(() => {
  try { return JSON.parse(window.localStorage.getItem('stickyfeet.v2.save')); } catch (e) { return null; }
});
check('开箱后 localStorage 存档与 getSave().cozy 一致',
  !!lsAfterOpen && JSON.stringify(lsAfterOpen.cozy) === JSON.stringify(cozyAfterOpen),
  lsAfterOpen ? JSON.stringify(lsAfterOpen.cozy).slice(0, 150) : 'null');

// idle 状态下再次 airdropNow() 能正常起飞（之后立刻刷新，不等它落地）
const againSt = await page.evaluate(() => window.__sticky.airdropNow());
check('idle 时再次 airdropNow() 能正常起飞',
  !!againSt && againSt.phase === 'flying' && !!againSt.plane && againSt.crate === null,
  JSON.stringify(againSt && { phase: againSt.phase, plane: !!againSt.plane, crate: againSt.crate }));

// 刷新：奖励保留（菜/鱼进存档）、木头不保留、空投重置为 idle
await page.reload();
await page.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const saveAfterP3 = await api('getSave');
check('刷新后 P3 开箱后的 cozy 进度仍在（与开箱后存档深比较一致，且存档无 airdrop 字段）',
  !!saveAfterP3.cozy && JSON.stringify(saveAfterP3.cozy) === JSON.stringify(cozyAfterOpen) && saveAfterP3.airdrop === undefined,
  JSON.stringify(saveAfterP3.cozy && { crops: saveAfterP3.cozy.crops, fish: saveAfterP3.cozy.fish, ever: saveAfterP3.cozy.ever }));
await page.locator('#startFreeBtn').click();
await waitFor(async () => (await getState()).phase === 'playing', 5000, 'P3 刷新后再进自由岛');
const p3After = await getState();
check('刷新后重进：菜/鱼库存与开箱后一致（木头不保留）',
  !!p3After.cozy && JSON.stringify(p3After.cozy.crops) === JSON.stringify(openRes.crops) &&
  JSON.stringify(p3After.cozy.fish) === JSON.stringify(openRes.fish) && p3After.wood === 0,
  JSON.stringify({ crops: p3After.cozy && p3After.cozy.crops, fish: p3After.cozy && p3After.cozy.fish, wood: p3After.wood }));
check('刷新后空投重置为 idle（timer>0、不落旧箱）',
  !!p3After.airdrop && p3After.airdrop.phase === 'idle' && p3After.airdrop.crate === null && p3After.airdrop.plane === null && p3After.airdrop.timer > 0,
  JSON.stringify(p3After.airdrop));
if (rewardKind === 'crop' || rewardKind === 'fish') {
  await page.locator('#collectBtn').click();
  const p3ColOpen = await waitFor(async () => (await getState()).collectOpen === true, 3000, 'P3 刷新后开图鉴');
  const p3GotText = await page.evaluate(({ kind }) => Array.from(
    document.querySelectorAll(kind === 'crop' ? '#collectCrops .collect-item.got' : '#collectFish .collect-item.got')
  ).map((el) => el.textContent), { kind: rewardKind });
  if (p3ColOpen) await page.locator('#collectClose').click();
  else await api('closeCollect');
  await waitFor(async () => (await getState()).collectOpen === false, 3000, 'P3 关图鉴');
  check('图鉴里能看到空投奖励的菜/鱼（刷新后仍在）',
    p3ColOpen && !!rewardName && p3GotText.some((t) => t.includes(rewardName) && /×\d+/.test(t)),
    JSON.stringify(p3GotText));
}

// ============================================================
// P3-B 图纸造房 + 室内小世界
// ============================================================
console.log('\n== 5b. P3-B 图纸造房 + 室内小世界 ==');
const hBefore = await getState();
const hSpots0 = await api('freeSpots');
check('刚上岛没盖房：house=null、place=island',
  hBefore.house === null && hBefore.place === 'island', JSON.stringify({ house: hBefore.house, place: hBefore.place }));
check('世界里一直有建房点 + 图纸桌（没盖房时没有门）',
  !!(hSpots0.house && hSpots0.house.plot && hSpots0.house.table) && !hSpots0.house.door,
  JSON.stringify(hSpots0.house));

await api('teleport', hSpots0.house.table.x, hSpots0.house.table.z);
const bpNear = await waitFor(async () => (await getState()).interact === 'blueprint', 5000, '图纸桌互动');
check('走到图纸桌出现 blueprint 互动', bpNear,
  'interact=' + (await getState()).interact + ' hint=' + (await page.locator('#hintText').textContent()));
await page.evaluate(() => window.__sticky.interact());
const bpOpen = await waitFor(async () => (await getState()).blueprintOpen === true, 3000, '打开图纸面板');
const bpCardCount = await page.locator('#bpList .bp-card').count();
const bpLack0 = await page.locator('#bpList .bp-card.lack').count();
check('图纸面板打开：3 张图纸、缺料全标 lack', bpOpen && bpCardCount === 3 && bpLack0 === 3,
  'cards=' + bpCardCount + ' lack=' + bpLack0);

// 材料不够点图纸：盖不起来、面板不关
await page.locator('#bpList .bp-card[data-bp="cabin"]').click();
await sleep(150);
const afterLack = await getState();
check('材料不够点图纸：盖不起来、面板还在', afterLack.house === null && afterLack.blueprintOpen === true,
  JSON.stringify({ house: afterLack.house, open: afterLack.blueprintOpen, toast: await page.locator('#toast').textContent() }));

// 备料：木头 9 + 胡萝卜 2 + 草莓 2 → 小木屋可盖（蘑菇屋也有 2 南瓜可用）
await api('closeBlueprint');
await api('giveWood', 9);
await api('giveCrop', 'carrot', 2);
await api('giveCrop', 'strawberry', 2);
await api('giveCrop', 'pumpkin', 2);
await api('openBlueprint');
await waitFor(async () => (await getState()).blueprintOpen === true, 3000, '备料后重开图纸');
const bpLack1 = await page.locator('#bpList .bp-card.lack').count();
check('备好料：小木屋可盖（面板里只剩海风小屋缺鱼）', bpLack1 === 1, 'lack=' + bpLack1);
const beforeBuild = await getState();
const woodB = beforeBuild.wood;
const cropB = beforeBuild.cozy.crops;
await page.locator('#bpList .bp-card[data-bp="cabin"]').click();
const builtOk = await waitFor(async () => (await getState()).house === 'cabin', 4000, '点击盖小木屋');
const afterBuild = await getState();
const saveBuild = await api('getSave');
check('点图纸盖出小木屋：house=cabin、面板关闭、存档写入',
  builtOk && afterBuild.blueprintOpen === false && !!saveBuild.house && saveBuild.house.built === 'cabin' &&
  saveBuild.house.built === afterBuild.house,
  JSON.stringify({ house: afterBuild.house, open: afterBuild.blueprintOpen, save: saveBuild.house }));
check('盖房扣料：木头 -5、胡萝卜/草莓各 -1',
  afterBuild.wood === woodB - 5 && afterBuild.cozy.crops.carrot === cropB.carrot - 1 &&
  afterBuild.cozy.crops.strawberry === cropB.strawberry - 1,
  JSON.stringify({ wood: woodB + '→' + afterBuild.wood, crops: cropB + '→' + JSON.stringify(afterBuild.cozy.crops) }));
const hSpots1 = await api('houseSpots');
check('盖好房出现门口互动点', !!(hSpots1.door && typeof hSpots1.door.x === 'number'), JSON.stringify(hSpots1));

// 进屋
await api('teleport', hSpots1.door.x, hSpots1.door.z);
const homeNear = await waitFor(async () => (await getState()).interact === 'home', 5000, '家门互动');
check('门口出现进屋互动', homeNear, 'interact=' + (await getState()).interact + ' hint=' + (await page.locator('#hintText').textContent()));
await page.evaluate(() => window.__sticky.interact());
const inHouse = await waitFor(async () => (await getState()).place === 'interior', 4000, '进入室内');
const inside = await api('interiorState');
check('进屋：place=interior、室内有 door/bed/shelf 三个互动点',
  inHouse && !!inside && inside.built === 'cabin' && inside.spots.length === 3 &&
  ['homeDoor', 'homeBed', 'homeShelf'].every((t) => inside.spots.some((s) => s.type === t)), JSON.stringify(inside));
const interiorHud = await page.evaluate(() => ({
  hidden: ['freeCard', 'stickyBar', 'actions'].every((id) => getComputedStyle(document.getElementById(id)).display === 'none'),
  cls: document.body.classList.contains('in-interior'),
  hint: document.getElementById('hintText').textContent
}));
check('室内收起岛上操作 HUD（freeCard/stickyBar/actions 隐藏、body.in-interior）',
  interiorHud.hidden && interiorHud.cls, JSON.stringify(interiorHud));

// 室内走路 + 睡觉跳时间（到床边自动互动）
await api('setTod', 0.6);
const sleepPos0 = (await api('interiorState')).pos;
const walkBed = await api('interiorWalkTo', 'bed');
const bedArrive = await waitFor(async () => {
  const q = await api('interiorState');
  return !!q && q.interact === 'homeBed';
}, 6000, '走到床边');
await sleep(250);
const afterSleep = await getState();
const sleepPos1 = (await api('interiorState')).pos;
check('室内点地/寻路能走动（床前位置变化）',
  walkBed && Math.hypot(sleepPos1.x - sleepPos0.x, sleepPos1.z - sleepPos0.z) > 0.1,
  JSON.stringify({ from: sleepPos0, to: sleepPos1 }));
check('到床边自动互动睡觉：tod 0.6 → 0.93、toast 报天亮',
  bedArrive && Math.abs(afterSleep.tod - 0.93) < 0.01 && (await page.locator('#toast').textContent()).includes('天亮'),
  JSON.stringify({ tod: afterSleep.tod, toast: await page.locator('#toast').textContent(), interact: (await getState()).interact }));

// 收藏柜 → 打开图鉴；关掉仍在室内
const walkShelf = await api('interiorWalkTo', 'shelf');
const shelfCol = await waitFor(async () => (await getState()).collectOpen === true, 9000, '走到收藏柜自动开图鉴');
const inStill = (await getState()).place;
check('走到收藏柜自动打开小岛图鉴、人在室内',
  walkShelf && shelfCol && inStill === 'interior' && await page.locator('#overlayCollect').isVisible(),
  JSON.stringify({ collectOpen: (await getState()).collectOpen, place: inStill }));
await page.locator('#collectClose').click();
await waitFor(async () => (await getState()).collectOpen === false, 3000, '室内关图鉴');
check('关图鉴后仍在室内', (await getState()).place === 'interior');

// 走到门 → 自动出门回小岛
const walkDoor = await api('interiorWalkTo', 'door');
const backOut = await waitFor(async () => (await getState()).place === 'island', 9000, '走到门自动出门');
const outSt = await getState();
const front = (await api('houseSpots')).front;
check('走到门自动出门：place=island、人站在家门口',
  walkDoor && backOut && !!front && Math.hypot(outSt.pos.x - front.x, outSt.pos.z - front.z) < 0.2,
  JSON.stringify({ pos: outSt.pos, front }));
check('出门后恢复岛上 HUD（in-interior 类去掉、小岛小事卡片可见）',
  await page.evaluate(() => !document.body.classList.contains('in-interior') &&
    getComputedStyle(document.getElementById('freeCard')).display !== 'none'));

// 刷新：房子还在（built 进存档）
await page.reload();
await page.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const houseSaveAfterReload = await api('getSave');
check('刷新后存档里 house.built 仍为 cabin', !!houseSaveAfterReload.house && houseSaveAfterReload.house.built === 'cabin',
  JSON.stringify(houseSaveAfterReload.house));
await page.locator('#startFreeBtn').click();
await waitFor(async () => (await getState()).phase === 'playing', 5000, '刷新后再进自由岛');
const houseReload = await getState();
check('刷新重进：房子还在（house=cabin、place=island）',
  houseReload.house === 'cabin' && houseReload.place === 'island', JSON.stringify({ house: houseReload.house, place: houseReload.place }));

// 建好后换图纸免费：木头/菜/鱼都不扣
const hSpots2 = await api('houseSpots');
await api('teleport', hSpots2.table.x, hSpots2.table.z);
const bpNear2 = await waitFor(async () => (await getState()).interact === 'blueprint', 5000, '换图纸桌互动');
await page.evaluate(() => window.__sticky.interact());
await waitFor(async () => (await getState()).blueprintOpen === true, 3000, '打开换图纸面板');
const bpLackBuilt = await page.locator('#bpList .bp-card.lack').count();
const bpOn = await page.locator('#bpList .bp-card.on').count();
check('已盖房：图纸面板无缺料（每张都可换）、当前图纸高亮',
  bpLackBuilt === 0 && bpOn === 1, 'lack=' + bpLackBuilt + ' on=' + bpOn);
const beforeSwitch = await getState();
await page.locator('#bpList .bp-card[data-bp="mushroom"]').click();
const switched = await waitFor(async () => (await getState()).house === 'mushroom', 4000, '免费换蘑菇屋');
const afterSwitch = await getState();
check('建好后换图纸免费：house→mushroom、木头/菜/鱼一个不扣',
  switched && afterSwitch.wood === beforeSwitch.wood &&
  JSON.stringify(afterSwitch.cozy.crops) === JSON.stringify(beforeSwitch.cozy.crops) &&
  JSON.stringify(afterSwitch.cozy.fish) === JSON.stringify(beforeSwitch.cozy.fish),
  JSON.stringify({ house: afterSwitch.house, wood: beforeSwitch.wood + '→' + afterSwitch.wood }));
const saveSwitch = await api('getSave');
check('换图纸写进存档 house.built=mushroom', !!saveSwitch.house && saveSwitch.house.built === 'mushroom',
  JSON.stringify(saveSwitch.house));
const hSpots3 = await api('houseSpots');
check('换图纸后房子门口/图纸桌仍可互动', !!(hSpots3.door && hSpots3.table),
  JSON.stringify(hSpots3));

// ============================================================
// P3-C 出海小支线
// ============================================================
console.log('\n== 5c. P3-C 出海小支线：小船出海 / 掌舵 / 漂流物 / 撞礁 / 到岸 / 回岛 ==');
const bSpots = await api('freeSpots');
check('栈桥边一直有上船点（freeSpots().boat）',
  !!(bSpots.boat && typeof bSpots.boat.x === 'number' && typeof bSpots.boat.z === 'number'), JSON.stringify(bSpots.boat));
const bSpotOk = await page.evaluate(({ x, z }) => {
  const S = window.__sticky;
  const sp = S.freeSpots();
  const p = sp.pier;
  const entry = { x: p.x - p.dirx * 3.0, z: p.z - p.dirz * 3.0 };
  return S.terrainHeight(x, z) === 0 && Math.hypot(x - sp.fishing.x, z - sp.fishing.z) > 2.5 &&
    Math.hypot(x - entry.x, z - entry.z) > 2.0;
}, bSpots.boat);
check('上船点在陆地、与钓鱼点/看海入口不抢互动（>2m）', bSpotOk);
await api('teleport', bSpots.boat.x, bSpots.boat.z);
const boatNear = await waitFor(async () => (await getState()).interact === 'boat', 5000, '栈桥边小船互动');
check('走到小船上船点出现 boat 互动', boatNear,
  'interact=' + (await getState()).interact + ' hint=' + (await page.locator('#hintText').textContent()));
await page.locator('#hintBar').click();
const inSea = await waitFor(async () => (await getState()).place === 'sea', 4000, '点提示条上船出海');
const bSt = await getState();
check('上船出海：place=sea、body.in-sea、船在跑',
  inSea && !!bSt.boat && bSt.boat.phase === 'running' &&
  await page.evaluate(() => document.body.classList.contains('in-sea')),
  JSON.stringify({ place: bSt.place, boat: bSt.boat && bSt.boat.phase }));
const seaDom = await page.evaluate(() => ({
  hidden: ['freeCard', 'stickyBar', 'actions', 'topRight'].every((id) => getComputedStyle(document.getElementById(id)).display === 'none'),
  hud: getComputedStyle(document.getElementById('seaHud')).display !== 'none',
  dist: document.getElementById('seaDist').textContent,
  loot: document.getElementById('seaLoot').textContent,
  hint: document.getElementById('hintText').textContent,
  controls: getComputedStyle(document.getElementById('seaControls')).display
}));
check('出海收起岛上 HUD、显示航程/漂流物/回岛；桌面不显示左右舵按钮',
  seaDom.hidden && seaDom.hud && seaDom.dist.includes('航程') && seaDom.loot.includes('漂流物') &&
  seaDom.hint.includes('掌舵') && seaDom.controls === 'none', JSON.stringify(seaDom));

// 桌面键盘掌舵
await api('boatPut', 0, 4);
await sleep(120);
let laneA = (await api('boatState')).lane;
await page.keyboard.down('KeyD');
const steerR = await waitFor(async () => {
  const b = await api('boatState');
  return b && b.lane > laneA + 0.4;
}, 3000, '按 D 掌舵右移');
await page.keyboard.up('KeyD');
check('键盘 D 右打方向：lane 右移', steerR, 'lane ' + laneA + ' → ' + (await api('boatState')).lane);

// 画布按住右半边（鼠标/触摸同一条路）
await api('boatPut', 0, 4);
await sleep(120);
laneA = (await api('boatState')).lane;
await page.mouse.move(980, 420);
await page.mouse.down();
const steerDrag = await waitFor(async () => {
  const b = await api('boatState');
  return b && b.lane > laneA + 0.4;
}, 3000, '按住画布右半边右移');
await page.mouse.up();
check('画布按住右半边掌舵（鼠标/触摸同一路）', steerDrag, 'lane ' + laneA + ' → ' + (await api('boatState')).lane);

// 漂流木
let bk = await api('boatState');
let woodItem = bk.items.find((it) => !it.taken && it.kind === 'wood');
let woodC0 = (await getState()).boat.collected.wood;
let woodState0 = (await getState()).wood;
await api('boatPut', woodItem.x, woodItem.d - 0.25);
const woodPick = await waitFor(async () => {
  const q = await getState();
  return q.boat && q.boat.collected.wood > woodC0;
}, 3000, '捡漂流木');
const afterWood = await getState();
check('漂流木：pickup → 木头 +1、collected.wood+1、HUD 更新',
  woodPick && afterWood.wood === woodState0 + 1 && afterWood.boat.collected.wood === woodC0 + 1 &&
  (await page.locator('#seaLoot').textContent()).includes('木' + afterWood.boat.collected.wood),
  JSON.stringify({ wood: woodState0 + '→' + afterWood.wood, collected: afterWood.boat.collected }));

// 漂流瓶
bk = await api('boatState');
let bottleItem = bk.items.find((it) => !it.taken && it.kind === 'bottle');
let bottleC0 = (await getState()).boat.collected.bottle;
let bag0 = await getState();
let total0 = sumVals(bag0.cozy.crops) + sumVals(bag0.cozy.fish);
await api('boatPut', bottleItem.x, bottleItem.d - 0.25);
const bottlePick = await waitFor(async () => {
  const q = await getState();
  return q.boat && q.boat.collected.bottle > bottleC0;
}, 3000, '捡漂流瓶');
await sleep(180);
const afterBottle = await getState();
const total1 = sumVals(afterBottle.cozy.crops) + sumVals(afterBottle.cozy.fish);
const saveBottle = await api('getSave');
check('漂流瓶：pickup → collected.bottle+1、随机菜/鱼入账并存档',
  bottlePick && afterBottle.boat.collected.bottle === bottleC0 + 1 && total1 === total0 + 1 &&
  !!saveBottle.cozy &&
  (sumVals(saveBottle.cozy.crops || {}) + sumVals(saveBottle.cozy.fish || {})) === total1,
  JSON.stringify({ bottle: bottleC0 + '→' + afterBottle.boat.collected.bottle, bag: total0 + '→' + total1 }));

// 撞礁石：不扣血不失败、弹开、减速、短暂无敌
bk = await api('boatState');
const obs0 = bk.obstacles[0];
const hits0 = bk.hits;
await api('boatPut', obs0.x, obs0.d - 0.9);
const hitOk = await waitFor(async () => {
  const b = await api('boatState');
  return b && b.hits > hits0;
}, 4000, '撞礁石');
await sleep(100);
const afterHit = await api('boatState');
check('撞礁石：hits+1、被弹开、仍是 running（不失败）',
  hitOk && afterHit.hits === hits0 + 1 && afterHit.phase === 'running' &&
  (Math.abs(afterHit.lane - obs0.x) > obs0.r + 0.2 || Math.abs(afterHit.lane) >= 4.5),
  JSON.stringify({ hits: hits0 + '→' + afterHit.hits, lane: afterHit.lane, obsX: obs0.x }));

// 到终点
const runLen = await page.evaluate(() => window.SF.BoatLogic.RUN_LENGTH);
await api('boatPut', 0, runLen - 0.6);
const finOk = await waitFor(async () => {
  const b = await api('boatState');
  return b && b.phase === 'finished';
}, 4000, '到浮标终点');
const finSt = await getState();
check('到终点：phase=finished、HUD/提示条改「到岸」',
  finOk && finSt.boat.phase === 'finished' && finSt.boat.dist === runLen &&
  (await page.locator('#seaDist').textContent()).includes('到岸') &&
  (await page.locator('#hintText').textContent()).includes('到岸'),
  JSON.stringify({ dist: finSt.boat.dist, distText: await page.locator('#seaDist').textContent() }));

// 按 E 回岛
await page.keyboard.press('KeyE');
const backOk = await waitFor(async () => (await getState()).place === 'island', 4000, '按 E 回小岛');
const backSt = await getState();
const backDom = await page.evaluate(() => ({
  cls: document.body.classList.contains('in-sea'),
  seaHud: getComputedStyle(document.getElementById('seaHud')).display,
  freeCard: getComputedStyle(document.getElementById('freeCard')).display
}));
check('按 E 回岛：place=island、人回到上船点、海面 HUD 收起、岛上 HUD 恢复',
  backOk && !backDom.cls && backDom.seaHud === 'none' && backDom.freeCard !== 'none' &&
  backSt.boat === null && Math.hypot(backSt.pos.x - bSpots.boat.x, backSt.pos.z - bSpots.boat.z) < 0.2,
  JSON.stringify({ pos: backSt.pos, boat: backSt.boat, dom: backDom }));

// 再出一次海，用【回岛】按钮退出（触屏路径）
await api('enterBoat');
const inSea2 = await waitFor(async () => (await getState()).place === 'sea', 4000, '再次出海');
await page.locator('#seaExitBtn').click();
const back2 = await waitFor(async () => (await getState()).place === 'island', 4000, '点回岛按钮回岛');
check('海面【回岛】按钮也能回岛（place=island、boat=null）',
  inSea2 && back2 && (await getState()).boat === null);

await page.close();

// ============================================================
// 手机竖屏 390×844
// ============================================================
console.log('\n== 6. 手机竖屏 390×844：开始界面 / HUD / 触摸点地 / 图鉴 ==');
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const mpage = await mctx.newPage();
const merrors = [];
watchErrors(mpage, merrors, 'm:');
await mpage.goto(url);
await mpage.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const M = bindPage(mpage);
const mStart = await mpage.evaluate(() => {
  const ov = document.getElementById('overlayStart');
  return {
    overflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
    fits: ov.scrollHeight <= window.innerHeight + 2,
    cards: document.querySelectorAll('.level-card').length,
    freeRoam: !!document.getElementById('freeRoamBtn'),
    startBtnVisible: !!document.getElementById('startFreeBtn') && document.getElementById('startFreeBtn').offsetParent !== null
  };
});
check('竖屏开始界面不溢出、一屏放下、无三关卡', mStart.overflow && mStart.fits && mStart.cards === 0 && !mStart.freeRoam && mStart.startBtnVisible, JSON.stringify(mStart));
await mpage.locator('#startFreeBtn').tap();
await M.waitFor(async () => (await M.state()).phase === 'playing', 6000, '竖屏进入自由岛');
await sleep(900);
const mFree = await mpage.evaluate(() => ({
  freeVisible: getComputedStyle(document.getElementById('freeCard')).display !== 'none',
  items: document.querySelectorAll('#freeCard .fc-item').length,
  hudVisible: getComputedStyle(document.getElementById('hud')).display !== 'none',
  orientationLabel: document.getElementById('orientLabel').textContent
}));
check('竖屏进入后 HUD / 小岛小事清单显示', mFree.freeVisible && mFree.hudVisible && mFree.items === 6, JSON.stringify(mFree));
const mRects = await rectsOf(mpage, ['freeCard', 'topRight', 'hintBar', 'stickyBar', 'actions', 'orientBtn']);
const mPairs = overlapPairs(mRects);
const mSmall = await smallButtons(mpage, '#hud button, #orientBtn');
const mOverflow = await mpage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
check('竖屏 HUD 各块不重叠（含 orientBtn）', mPairs.length === 0, mPairs.join(', ') || 'ok');
check('竖屏按钮都 ≥ 44px（含 orientBtn）', mSmall.length === 0, mSmall.join(', ') || 'ok');
check('竖屏页面不横向溢出', !mOverflow);
const mPort = await mpage.evaluate(() => {
  const g = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const a = g('freeCard'), b = g('hintBar'), c = g('topRight');
  const overlap = (p, q) => !(p.r <= q.x || q.r <= p.x || p.b <= q.y || q.b <= p.y);
  return { overlapHint: overlap(a, b), overlapTop: overlap(a, c), hintBelow: b.y >= a.b, collectBtn: g('collectBtn') };
});
check('竖屏 #freeCard 不压提示条/状态栏，且提示条在清单下方',
  !mPort.overlapHint && !mPort.overlapTop && mPort.hintBelow, JSON.stringify(mPort));
check('竖屏 #collectBtn ≥ 44px', mPort.collectBtn.w >= 44 && mPort.collectBtn.h >= 44, Math.round(mPort.collectBtn.w) + 'x' + Math.round(mPort.collectBtn.h));

// 触摸点地走
const mp0 = await M.state().then((q) => q.pos);
const mscr = await mpage.evaluate(() => {
  const st = window.__sticky.getState();
  const sp = window.SF.FREE.spawn;
  const fx = -Math.sin(sp.face), fz = -Math.cos(sp.face);
  const l = window.__sticky.worldToScreen(st.pos.x + fx * 2.4, 0.02, st.pos.z + fz * 2.4);
  return window.__sticky.logicalToClient(l.x, l.y);
});
await mpage.touchscreen.tap(mscr.x, mscr.y);
const mWalked = await M.waitFor(async () => {
  const q = await M.state();
  return Math.hypot(q.pos.x - mp0.x, q.pos.z - mp0.z) > 0.35;
}, 8000, '手机触摸点地能移动');
const mp1 = (await M.state()).pos;
check('竖屏触摸点地能移动', mWalked, '移动 ' + Math.hypot(mp1.x - mp0.x, mp1.z - mp0.z).toFixed(2) + 'm');

// 图鉴面板：不溢出一屏（可滚动或一屏放下），且能关
await mpage.locator('#collectBtn').tap();
const mColOpen = await M.waitFor(async () => (await M.state()).collectOpen === true, 4000, '竖屏打开图鉴');
const mCol = await mpage.evaluate(() => {
  const ov = document.getElementById('overlayCollect');
  const pn = document.querySelector('.collect-panel');
  const r = pn.getBoundingClientRect();
  return {
    visible: getComputedStyle(ov).display !== 'none',
    panel: { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), sw: pn.scrollWidth, cw: pn.clientWidth, sh: pn.scrollHeight, ch: pn.clientHeight },
    overflowY: getComputedStyle(pn).overflowY,
    crops: document.querySelectorAll('#collectCrops .collect-item').length,
    fish: document.querySelectorAll('#collectFish .collect-item').length,
    base: document.getElementById('collectBase').textContent,
    stats: document.querySelectorAll('#collectStats .collect-item').length,
    closeSize: (() => { const b = document.getElementById('collectClose').getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })()
  };
});
const panelFits = mCol.panel.l >= -1 && mCol.panel.r <= 391 && mCol.panel.t >= -1 && mCol.panel.b <= 845;
const panelUsable = mCol.panel.sh <= mCol.panel.ch + 2 || mCol.overflowY === 'auto' || mCol.overflowY === 'scroll';
check('竖屏图鉴面板不溢出视口（一屏放下或可滚动）', mColOpen && mCol.visible && panelFits && panelUsable, JSON.stringify(mCol.panel) + ' overflowY=' + mCol.overflowY);
check('竖屏图鉴内容齐全、关闭按钮可点', mCol.crops === 3 && mCol.fish === 4 && mCol.base.includes('秘密基地') && mCol.stats === 5 && mCol.closeSize.h >= 44, JSON.stringify({ crops: mCol.crops, fish: mCol.fish, stats: mCol.stats, close: mCol.closeSize }));
if (mColOpen) await mpage.locator('#collectClose').tap();
else await M.call('closeCollect');
const mColClosed = await M.waitFor(async () => {
  const q = await M.state();
  return q.collectOpen === false && q.paused === false;
}, 4000, '竖屏关闭图鉴');
check('竖屏图鉴能关上并恢复游戏', mColOpen && mColClosed && await mpage.locator('#overlayCollect').isHidden());

// P3-C 出海小支线（触屏）：提示条上船 → 左右舵按钮 → 回岛
const mSeaSpot = await mpage.evaluate(() => window.__sticky.freeSpots().boat);
await M.call('teleport', mSeaSpot.x, mSeaSpot.z);
const mBoatNear = await M.waitFor(async () => (await M.state()).interact === 'boat', 6000, '竖屏靠近小船上船点');
if (mBoatNear) await mpage.locator('#hintBar').tap();
const mInSea = await M.waitFor(async () => (await M.state()).place === 'sea', 5000, '竖屏点提示条出海');
const mSeaUi = await mpage.evaluate(() => {
  const g = (id) => {
    const el = document.getElementById(id);
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width, h: r.height, display: getComputedStyle(el).display };
  };
  return { hud: g('seaHud'), controls: g('seaControls'), left: g('seaLeft'), right: g('seaRight'), exit: g('seaExitBtn'), hint: g('hintBar'), orient: g('orientBtn') };
});
check('竖屏出海：左右舵按钮出现且 ≥44px、海面 HUD 在',
  mInSea && mSeaUi.controls.display === 'flex' && mSeaUi.hud.display === 'flex' &&
  mSeaUi.left.w >= 44 && mSeaUi.left.h >= 44 && mSeaUi.right.w >= 44 && mSeaUi.right.h >= 44 &&
  mSeaUi.exit.w >= 44 && mSeaUi.exit.h >= 44, JSON.stringify(mSeaUi));
const mSeaPairs = overlapPairs({ hintBar: mSeaUi.hint, seaHud: mSeaUi.hud, orientBtn: mSeaUi.orient, seaControls: mSeaUi.controls });
check('竖屏出海：海面 HUD / 提示条 / 切屏按钮 / 舵按钮互不重叠', mSeaPairs.length === 0, mSeaPairs.join(', ') || 'ok');
const mSeaSmall = await smallButtons(mpage, '#seaControls button, #seaHud button');
check('竖屏出海按钮都 ≥44px', mSeaSmall.length === 0, mSeaSmall.join(', ') || 'ok');
// 按住右舵按钮 → 船右移（合成 pointerdown/up，走真实按钮处理器）
await M.call('boatPut', 0, 4);
await sleep(150);
const mB0 = await M.call('boatState');
await mpage.locator('#seaRight').dispatchEvent('pointerdown', { pointerId: 41, pointerType: 'touch', isPrimary: true, button: 0 });
const mSteer = await M.waitFor(async () => {
  const b = await M.call('boatState');
  return b && b.lane > mB0.lane + 0.25;
}, 4000, '按住右舵按钮右移');
await mpage.locator('#seaRight').dispatchEvent('pointerup', { pointerId: 41, pointerType: 'touch', isPrimary: true, button: 0 });
check('竖屏按住右舵按钮能掌舵（船 lane 右移）', mSteer, 'lane ' + mB0.lane + ' → ' + (await M.call('boatState')).lane);
await mpage.locator('#seaExitBtn').tap();
const mBack = await M.waitFor(async () => (await M.state()).place === 'island', 4000, '竖屏点回岛');
check('竖屏点【回岛】按钮回岛', mBack && (await M.state()).boat === null);
await mctx.close();

// ============================================================
// 手机横屏 844×390
// ============================================================
console.log('\n== 7. 手机横屏 844×390：开始界面 / HUD / 摇杆 / 按住砍 / 看海 / 强制竖屏 ==');
const lctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const lpage = await lctx.newPage();
const lerrors = [];
watchErrors(lpage, lerrors, 'l:');
await lpage.goto(url);
await lpage.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const L = bindPage(lpage);
const lStart = await lpage.evaluate(() => {
  const ov = document.getElementById('overlayStart');
  const help = document.querySelector('.help-line').getBoundingClientRect();
  return {
    overflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
    fits: ov.scrollHeight <= window.innerHeight + 2,
    helpBottom: help.bottom,
    cards: document.querySelectorAll('.level-card').length,
    freeRoam: !!document.getElementById('freeRoamBtn'),
    startBtnVisible: !!document.getElementById('startFreeBtn') && document.getElementById('startFreeBtn').offsetParent !== null,
    cls: document.documentElement.className
  };
});
check('横屏开始界面不横向溢出、一屏放下（无三关卡）', lStart.overflow && lStart.fits && lStart.helpBottom <= 390 && lStart.cards === 0 && !lStart.freeRoam && lStart.startBtnVisible, JSON.stringify(lStart));
check('横屏手机自动用横屏布局', lStart.cls.includes('sf-landscape') && !lStart.cls.includes('sf-rot'), lStart.cls);
await lpage.locator('#startFreeBtn').tap();
await L.waitFor(async () => (await L.state()).phase === 'playing', 6000, '横屏进入自由岛');
await sleep(900);
const lstate0 = await L.state();
check('横屏手机默认镜头按手机拉远 8.2', Math.abs(lstate0.cam.dist - 8.2) < 0.01, 'dist=' + lstate0.cam.dist);
const lRects = await rectsOf(lpage, ['freeCard', 'topRight', 'hintBar', 'stickyBar', 'actions', 'joy', 'orientBtn']);
const lPairs = overlapPairs(lRects);
const lSmall = await smallButtons(lpage, '#hud button, #orientBtn');
const lOverflow = await lpage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
check('横屏 HUD 各块不重叠（含 orientBtn）', lPairs.length === 0, lPairs.join(', ') || 'ok');
check('横屏按钮都 ≥ 44px（含 orientBtn）', lSmall.length === 0, lSmall.join(', ') || 'ok');
check('横屏页面不横向溢出', !lOverflow);
check('横屏出现走路摇杆（≥88px）', lRects.joy && lRects.joy.display !== 'none' && lRects.joy.w >= 88 && lRects.joy.h >= 88, lRects.joy ? Math.round(lRects.joy.w) + 'x' + Math.round(lRects.joy.h) : 'none');
check('横屏小岛小事清单显示、提示条在顶部', lRects.freeCard && lRects.freeCard.display !== 'none' && lRects.hintBar.y < 20, 'hintTop=' + (lRects.hintBar ? lRects.hintBar.y.toFixed(0) : '?'));

// 摇杆：推上去能走路，松手回中
const jr = lRects.joy;
const jx = jr.x + jr.w / 2, jy = jr.y + jr.h / 2;
const lp0 = (await L.state()).pos;
await lpage.mouse.move(jx, jy);
await lpage.mouse.down();
await lpage.mouse.move(jx, jy - 24, { steps: 4 });
const jWalk = await L.waitFor(async () => {
  const q = await L.state();
  return q.joy.on === true && Math.hypot(q.pos.x - lp0.x, q.pos.z - lp0.z) > 0.35;
}, 8000, '摇杆往上推能走路');
const midJoy = await L.state();
await lpage.mouse.up();
const jBack = await L.waitFor(async () => {
  const q = await L.state();
  return q.joy.on === false && q.joy.x === 0 && q.joy.y === 0;
}, 3000, '松手摇杆回中');
const afterJoy = await L.state();
check('摇杆往上推能走路', jWalk && midJoy.joy.on === true, '移动 ' + Math.hypot(afterJoy.pos.x - lp0.x, afterJoy.pos.z - lp0.z).toFixed(2) + 'm joy=' + JSON.stringify(midJoy.joy));
check('松手摇杆自动回中', jBack && afterJoy.joy.on === false && afterJoy.joy.x === 0 && afterJoy.joy.y === 0, JSON.stringify(afterJoy.joy));

// 手机横屏：按住【砍】连劈（一次按住，不用连点）
const freeLv2 = await lpage.evaluate(() => window.SF.FREE);
await lpage.evaluate(({ x, z }) => window.__sticky.teleport(x, z), { x: freeLv2.axe.x + 0.4, z: freeLv2.axe.z });
await lpage.locator('#actBtn').tap();
const lGotAxe = await L.waitFor(async () => (await L.state()).held === 'axe', 6000, '横屏拿斧子');
check('横屏点【拿】能捡起斧子', lGotAxe);
const lTree = freeLv2.trees[0];
await lpage.evaluate(({ x, z }) => window.__sticky.teleport(x, z), { x: lTree.x - 0.65, z: lTree.z });
await sleep(200);
const abox = await lpage.locator('#actBtn').boundingBox();
await lpage.mouse.move(abox.x + abox.width / 2, abox.y + abox.height / 2);
await lpage.mouse.down();
const heldChop = await L.waitFor(async () => {
  const q = await L.state();
  return q.freeTasks.chop === true && q.wood >= 2;
}, 25000, '按住【砍】连劈到树倒+木头 2');
await lpage.mouse.up();
const lChopSt = await L.state();
check('横屏按住【砍】能连劈（不松手砍倒树 + 木头 2）', heldChop && lChopSt.freeTasks.chop === true && lChopSt.wood >= 2, 'wood=' + lChopSt.wood + ' tasks=' + JSON.stringify(lChopSt.freeTasks));
await L.waitFor(async () => (await L.state()).swinging === false, 4000, '松手后收势');

// 看海：收起操作 HUD，点屏幕起身
const fspots = await lpage.evaluate(() => window.__sticky.freeSpots());
await lpage.evaluate(({ x, z }) => window.__sticky.teleport(x, z), { x: fspots.pier.x - fspots.pier.dirx * 3, z: fspots.pier.z - fspots.pier.dirz * 3 });
await L.waitFor(async () => (await L.state()).interact === 'pier', 5000, '横屏栈桥互动');
await lpage.locator('#hintBar').tap();
await L.waitFor(async () => (await L.state()).cinema === true, 5000, '横屏看海');
const cinemaHudHidden2 = await L.waitFor(() => lpage.evaluate(() => {
  const ui = {
    cls: document.body.classList.contains('cinema-mode'),
    act: getComputedStyle(document.getElementById('actions')).opacity,
    joy: getComputedStyle(document.getElementById('joy')).pointerEvents,
    free: getComputedStyle(document.getElementById('freeCard')).opacity
  };
  return ui.cls && ui.act === '0' && ui.joy === 'none' && ui.free === '0';
}), 5000, '横屏看海收起操作 HUD');
check('横屏看海收起操作 HUD（含清单/摇杆）', cinemaHudHidden2);
await lpage.touchscreen.tap(422, 200);
const cinemaTapOff = await L.waitFor(async () => (await L.state()).cinema === false, 4000, '横屏点屏幕起身');
check('横屏看海点屏幕起身', cinemaTapOff);

// 横屏出海：摇杆/舵按钮/HUD 不打架，点【回岛】能回来
const lSeaSpot = await lpage.evaluate(() => window.__sticky.freeSpots().boat);
await lpage.evaluate(({ x, z }) => window.__sticky.teleport(x, z), lSeaSpot);
await L.waitFor(async () => (await L.state()).interact === 'boat', 5000, '横屏小船互动');
await lpage.locator('#hintBar').tap();
const lInSea = await L.waitFor(async () => (await L.state()).place === 'sea', 5000, '横屏出海');
const lSeaRects = await rectsOf(lpage, ['seaHud', 'seaControls', 'hintBar', 'orientBtn', 'joy', 'freeCard', 'topRight']);
const lSeaPairs = overlapPairs(lSeaRects);
const lSeaDom = await lpage.evaluate(() => ({
  hud: getComputedStyle(document.getElementById('seaHud')).display,
  controls: getComputedStyle(document.getElementById('seaControls')).display,
  joy: getComputedStyle(document.getElementById('joy')).display,
  free: getComputedStyle(document.getElementById('freeCard')).display,
  overflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
  hintTop: document.getElementById('hintBar').getBoundingClientRect().top
}));
const lSeaSmall = await smallButtons(lpage, '#seaControls button, #seaHud button');
check('横屏出海：海面 HUD / 提示条 / 舵按钮 / 切屏按钮 / 摇杆互不重叠',
  lInSea && lSeaPairs.length === 0 && lSeaDom.hud === 'flex' && lSeaDom.controls === 'flex' &&
  lSeaDom.joy !== 'none' && lSeaDom.free === 'none' && lSeaDom.overflow,
  JSON.stringify({ pairs: lSeaPairs, dom: lSeaDom }));
check('横屏出海按钮都 ≥44px', lSeaSmall.length === 0, lSeaSmall.join(', ') || 'ok');
await lpage.locator('#seaExitBtn').tap();
const lSeaBack = await L.waitFor(async () => (await L.state()).place === 'island', 4000, '横屏点回岛');
check('横屏点【回岛】回到小岛', lSeaBack && (await L.state()).boat === null);

// 物理横屏：按钮可强制切竖屏（整页反向旋转）
const lrot0 = await lpage.evaluate(() => ({
  cls: document.documentElement.className,
  label: document.getElementById('orientLabel').textContent
}));
check('横屏手机自动用横屏布局、按钮提示切竖屏', lrot0.label === '竖屏' && lrot0.cls.includes('sf-landscape') && !lrot0.cls.includes('sf-rot'), lrot0.cls);
await lpage.locator('#orientBtn').tap();
await L.waitFor(async () => (await lpage.evaluate(() => window.__sticky.viewInfo())).rot === 'ccw', 3000, '强制竖屏旋转');
const lrot1 = await lpage.evaluate(() => ({
  v: window.__sticky.viewInfo(),
  cls: document.documentElement.className,
  label: document.getElementById('orientLabel').textContent,
  transform: getComputedStyle(document.body).transform
}));
check('横屏手机点按钮强制竖屏：ccw 旋转 + 竖屏逻辑视口', lrot1.v.rot === 'ccw' && lrot1.v.w === 390 && lrot1.v.h === 844 && !lrot1.v.landscape && lrot1.cls.includes('sf-narrow') && lrot1.transform !== 'none' && lrot1.label === '横屏', JSON.stringify(lrot1));
await lctx.close();

// ============================================================
// 手机竖屏 → 按钮强制横屏（整页旋转）
// ============================================================
console.log('\n== 8. 手机竖屏 → 按钮强制横屏（cw 旋转 844×390）==');
const octx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const opage = await octx.newPage();
const oerrors = [];
watchErrors(opage, oerrors, 'o:');
await opage.goto(url);
await opage.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const O = bindPage(opage);
const oinfo = () => opage.evaluate(() => ({
  cls: document.documentElement.className,
  v: window.__sticky.viewInfo(),
  label: document.getElementById('orientLabel').textContent,
  btnVisible: getComputedStyle(document.getElementById('orientBtn')).display !== 'none',
  transform: getComputedStyle(document.body).transform
}));
const o0 = await oinfo();
check('竖屏手机自动用竖屏布局，出现横竖屏切换按钮', o0.btnVisible && !o0.v.landscape && o0.v.rot === '' && o0.label === '横屏' && o0.cls.includes('sf-narrow'), JSON.stringify(o0));
await opage.locator('#orientBtn').tap();
await O.waitFor(async () => (await opage.evaluate(() => window.__sticky.viewInfo())).rot === 'cw', 3000, '强制横屏旋转');
const o1 = await oinfo();
check('点按钮强制横屏：整页旋转、逻辑视口 844×390', o1.v.landscape && o1.v.rot === 'cw' && o1.v.w === 844 && o1.v.h === 390 && o1.transform !== 'none' && o1.label === '竖屏', JSON.stringify(o1));
await opage.locator('#startFreeBtn').tap();
await O.waitFor(async () => (await O.state()).phase === 'playing', 6000, '强制横屏后进入自由岛');
await sleep(900);
const olayout = await opage.evaluate(() => {
  const vi = window.__sticky.viewInfo();
  const ids = ['freeCard', 'topRight', 'hintBar', 'stickyBar', 'actions', 'joy', 'orientBtn'];
  const rects = {};
  ids.forEach((id) => {
    const r = document.getElementById(id).getBoundingClientRect();
    // cw 旋转：物理 (x, y) = (pw - 逻辑y, 逻辑x)，反算逻辑矩形
    rects[id] = { x: r.y, y: vi.pw - r.right, r: r.bottom, b: vi.pw - r.x, w: r.width, h: r.height, display: getComputedStyle(document.getElementById(id)).display };
  });
  return { rects, joyVisible: getComputedStyle(document.getElementById('joy')).display !== 'none', camDist: window.__sticky.getState().cam.dist };
});
const oPairs = overlapPairs(olayout.rects);
const oSmall = await opage.evaluate(() => {
  const small = [];
  document.querySelectorAll('#hud button, #orientBtn').forEach((b) => {
    const cs = getComputedStyle(b);
    if (cs.display === 'none' || b.getClientRects().length === 0) return;
    const r = b.getBoundingClientRect();
    if (Math.min(r.width, r.height) < 44) small.push((b.id || b.tagName) + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
  });
  return small;
});
check('强制横屏后横屏 HUD 各块不重叠', oPairs.length === 0, oPairs.join(', ') || 'ok');
check('强制横屏后按钮尺寸 ≥ 44px', oSmall.length === 0, oSmall.join(', ') || 'ok');
check('强制横屏后摇杆出现、镜头按手机拉远 8.2', olayout.joyVisible && Math.abs(olayout.camDist - 8.2) < 0.01, 'dist=' + olayout.camDist);

// 强制横屏下点地走路坐标换算
const op0 = (await O.state()).pos;
const oscr = await opage.evaluate(() => {
  const st = window.__sticky.getState();
  const sp = window.SF.FREE.spawn;
  const fx = -Math.sin(sp.face), fz = -Math.cos(sp.face);
  const l = window.__sticky.worldToScreen(st.pos.x + fx * 2.4, 0.02, st.pos.z + fz * 2.4);
  return window.__sticky.logicalToClient(l.x, l.y);
});
await opage.touchscreen.tap(oscr.x, oscr.y);
const oWalked = await O.waitFor(async () => {
  const q = await O.state();
  return Math.hypot(q.pos.x - op0.x, q.pos.z - op0.z) > 0.35;
}, 8000, '强制横屏后点地走路');
const op1 = (await O.state()).pos;
check('强制横屏后点地走路坐标换算正确', oWalked, '移动 ' + Math.hypot(op1.x - op0.x, op1.z - op0.z).toFixed(2) + 'm');

// 强制横屏下摇杆方向换算（cw 下「逻辑往上推」= 物理往右拖）
const ojit = await opage.locator('#joy').boundingBox();
const ojx = ojit.x + ojit.width / 2, ojy = ojit.y + ojit.height / 2;
const op2 = (await O.state()).pos;
await opage.mouse.move(ojx, ojy);
await opage.mouse.down();
await opage.mouse.move(ojx + 24, ojy, { steps: 4 });
const oJWalk = await O.waitFor(async () => {
  const q = await O.state();
  return q.joy.on === true && Math.hypot(q.pos.x - op2.x, q.pos.z - op2.z) > 0.35;
}, 8000, '强制横屏后摇杆走路');
const omid = await O.state();
await opage.mouse.up();
await O.waitFor(async () => {
  const q = await O.state();
  return q.joy.on === false && q.joy.x === 0 && q.joy.y === 0;
}, 3000, '强制横屏松手回中');
const oafter = await O.state();
check('强制横屏后摇杆方向换算正确', oJWalk && omid.joy.on === true && omid.joy.y < -0.3 && Math.hypot(oafter.pos.x - op2.x, oafter.pos.z - op2.z) > 0.35, JSON.stringify(omid.joy) + ' 移动 ' + Math.hypot(oafter.pos.x - op2.x, oafter.pos.z - op2.z).toFixed(2) + 'm');

// 切回竖屏
await opage.locator('#orientBtn').tap();
await O.waitFor(async () => (await opage.evaluate(() => window.__sticky.viewInfo())).rot === '', 3000, '切回竖屏');
const o2 = await oinfo();
check('点按钮切回竖屏：取消旋转', !o2.v.landscape && o2.v.rot === '' && o2.transform === 'none' && o2.label === '横屏', JSON.stringify(o2));
await opage.locator('#orientBtn').tap();
await O.waitFor(async () => (await opage.evaluate(() => window.__sticky.viewInfo())).rot === 'cw', 3000, '再切强制横屏');
await opage.reload();
await opage.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const o3 = await oinfo();
check('强制横屏的选择刷新后仍保留', o3.v.landscape && o3.v.rot === 'cw' && o3.v.w === 844 && o3.v.h === 390 && o3.cls.includes('sf-rot-cw'), JSON.stringify(o3));
await octx.close();

// ============================================================
// 收尾：页面无错误
// ============================================================
const allErrors = errors.concat(merrors, lerrors, oerrors);
check('桌面 / 手机页面均无页面错误', allErrors.length === 0, allErrors.slice(0, 4).join(' | ') || '0 errors');

console.log('\n结果: ' + pass + ' passed, ' + fail + ' failed');
await browser.close();
if (fail > 0) {
  console.log('errors: ' + JSON.stringify(allErrors, null, 1));
  process.exit(1);
}
