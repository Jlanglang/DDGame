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
check('桌面不显示横竖屏切换按钮', await page.evaluate(() => getComputedStyle(document.getElementById('orientBtn')).display === 'none'));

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
  let lastPress = Date.now();
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    const st = await getState();
    if (st.wood >= targetWood) return true;
    // 自由挥砍：连按接力下一刀（0.44s 一刀），掉落的木头走近自动捡
    if (st.grounded && Date.now() - lastPress > 320) {
      await api('pressAct');
      lastPress = Date.now();
    }
    await sleep(80);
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
check('起跳后离地', !(await getState()).grounded || (await getState()).pos.x > tk2.x);
let landed2 = await waitFor(async () => {
  const st = await getState();
  return st.grounded && st.dying === 0 && st.pos.x > tk2.x + 0.3;
}, 6000, '黏脚满蓄力跳到对岸');
let st2 = await getState();
check('黏脚满蓄力跳到对岸岛', landed2 && st2.terrain === 0 && st2.pos.x > tk2.x + 1.2, 'x=' + st2.pos.x.toFixed(2) + ' terrain=' + st2.terrain);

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
  return st.dying > 0 || (st.grounded && st.pos.x <= tk2.x + 0.05 && st.time > tBefore + 1.5);
}, 6000, '轻快跳沟落水');
const respawned = await waitFor(async () => {
  const st = await getState();
  return st.grounded && st.dying === 0 && st.pos.x <= tk2.x + 0.05 && st.terrain === 0;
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
  return st.grounded && st.dying === 0 && st.terrain === 0 && st.pos.x > tk3.x + 1.5;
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
        for (let pi = 0; pi < 4; pi++) {
          await api('pressAct');
          await sleep(320);
        }
        await sleep(500);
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

console.log('\n== 5b. 自由岛：随便逛逛 / 看海 / 摇木马 ==');
await page.locator('#freeRoamBtn').click();
await waitFor(async () => (await getState()).phase === 'playing' && (await getState()).free, 5000, '进入自由岛');
let fst = await getState();
check('自由岛进入且隐藏任务卡', fst.free && !(await page.locator('#questCard').isVisible()));
await page.locator('#preset2').click();
check('自由岛三档黏度全开', (await getState()).preset === 2);
// 自由挥砍：原地挥、空挥也行；贴近树自动转身劈中
const freeLv = await page.evaluate(() => window.SF.FREE);
await api('teleport', freeLv.axe.x + 0.5, freeLv.axe.z);
await api('pressAct');
const gotAxe = await waitFor(async () => (await getState()).held === 'axe', 5000, '自由岛拿斧子');
check('自由岛能拿斧子', gotAxe);
await waitFor(async () => (await getState()).grounded && (await getState()).swinging === false, 3000, '等站稳');
const airRes = await page.evaluate(() => { window.__sticky.pressAct(); return window.__sticky.getState(); });
check('原地自由挥砍（不走路、空挥也挥）', airRes.job === null && airRes.swinging === true);
await waitFor(async () => (await getState()).swinging === false, 3000, '等这一刀收势');
const freeTree = freeLv.trees[1];
await api('teleport', freeTree.x - 0.65, freeTree.z);
await api('setYaw', 0);
await sleep(120);
await api('pressAct');
const freeChopped = await waitFor(async () => (await getState()).wood >= 1, 6000, '自由挥砍劈中近处的树');
check('自由挥砍劈中近处的树（自动转身）', freeChopped);
const spots = await page.evaluate(() => window.__sticky.freeSpots());
await api('teleport', spots.pier.x - spots.pier.dirx * 3, spots.pier.z - spots.pier.dirz * 3);
const pierNear = await waitFor(async () => (await getState()).interact === 'pier', 4000, '栈桥边看海互动');
check('栈桥边出现看海互动', pierNear, 'interact=' + (await getState()).interact);
await api('interact');
const cinemaOn = await waitFor(async () => (await getState()).cinema === true, 4000, '看海镜头');
check('看海镜头进入', cinemaOn);
const cinemaHudHidden = await waitFor(() => page.evaluate(() =>
  document.body.classList.contains('cinema-mode') &&
  getComputedStyle(document.getElementById('actions')).opacity === '0' &&
  getComputedStyle(document.getElementById('stickyBar')).opacity === '0' &&
  getComputedStyle(document.getElementById('freeCard')).opacity === '0'), 2500, '看海收起操作 HUD');
check('看海时收起操作 HUD', cinemaHudHidden);
await page.locator('#hintBar').click();
const cinemaOff = await waitFor(async () => (await getState()).cinema === false, 4000, '起身');
check('点提示条起身回到自由漫游', cinemaOff);
await api('teleport', spots.horse.x + 0.9, spots.horse.z);
const horseNear = await waitFor(async () => (await getState()).interact === 'horse', 4000, '木马互动');
fst = await getState();
check('木马边出现摇木马互动', horseNear, 'interact=' + fst.interact);
await api('interact');
await sleep(400);
check('摇木马后仍正常游玩', (await getState()).phase === 'playing');
await api('backToMenu');
await sleep(300);
check('自由岛返回选关界面', await page.locator('#overlayStart').isVisible());

console.log('\n== 5c. 自由岛 P1：小岛小事 / 星星 / 落点 / 镜头 ==');
await api('startLevel', 'free');
await waitFor(async () => (await getState()).phase === 'playing' && (await getState()).free, 5000, '重进自由岛');
const p1s = await getState();
check('自由岛显示小岛小事清单', await page.locator('#freeCard').isVisible() && p1s.freeTasks && Object.keys(p1s.freeTasks).length === 6, JSON.stringify(p1s.freeTasks));
// 蓄力跳落点预览 + 跳岛
await api('setPreset', 1);
await api('teleport', 7.4, 0.55);
await api('setCamera', 0, 0.46, 8.2);
await api('setYaw', Math.PI);
await sleep(200);
await api('startCharge');
const previewOk = await waitFor(async () => {
  const s = await getState();
  return s.charge >= 0.95 && !!s.preview && s.preview.water === false && s.preview.y >= 1.4;
}, 4000, '蓄力落点预览高台');
const prevState = await getState();
check('蓄力时出现落点预览圈', previewOk, prevState.preview ? JSON.stringify(prevState.preview) : 'null');
await api('endCharge');
const jumpedIsland = await waitFor(async () => {
  const s = await getState();
  return s.grounded && s.floorY >= 1.4 && s.freeTasks.island === true;
}, 5000, '跳到高台并记跳岛');
check('跳上高台 + 清单记跳岛', jumpedIsland, 'floorY=' + (await getState()).floorY);
check('起跳后落点预览收起', (await getState()).preview === null);
await sleep(200);
// 看海
const spots1 = await page.evaluate(() => window.__sticky.freeSpots());
await api('teleport', spots1.pier.x - spots1.pier.dirx * 3, spots1.pier.z - spots1.pier.dirz * 3);
await waitFor(async () => (await getState()).interact === 'pier', 4000, '栈桥互动');
await api('interact');
await waitFor(async () => (await getState()).cinema === true, 4000, '看海');
await sleep(150);
check('看海记清单', (await getState()).freeTasks.sea === true);
await api('interact');
await waitFor(async () => (await getState()).cinema === false, 3000, '起身');
// 木马 / 猫 / 火
await api('teleport', spots1.horse.x + 0.9, spots1.horse.z);
await waitFor(async () => (await getState()).interact === 'horse', 4000, '木马互动');
await api('interact');
await sleep(150);
check('摇木马记清单', (await getState()).freeTasks.horse === true);
const cat0 = spots1.cat;
await api('teleport', cat0.x + 1.2, cat0.z);
const catNear = await waitFor(async () => (await getState()).freeTasks.cat === true, 4000, '接近小猫记找猫');
check('靠近小猫记找猫', catNear);
await waitFor(async () => (await getState()).interact === 'cat', 3000, '小猫互动');
await api('interact');
await sleep(150);
await api('teleport', cat0.x + 3.6, cat0.z + 0.6);
const catFollowed = await waitFor(async () => {
  const c = (await page.evaluate(() => window.__sticky.freeSpots())).cat;
  return Math.hypot(c.x - cat0.x, c.z - cat0.z) > 1.4;
}, 4000, '猫跟随');
check('摸摸小猫后猫会跟上', catFollowed);
await api('teleport', spots1.fire.x + 1.0, spots1.fire.z);
await waitFor(async () => (await getState()).interact === 'fire', 4000, '篝火互动');
await api('interact');
await sleep(150);
check('烤火记清单', (await getState()).freeTasks.fire === true);
// 砍倒一棵树记清单
await api('teleport', freeLv.axe.x + 0.4, freeLv.axe.z);
await api('pressAct');
await waitFor(async () => (await getState()).held === 'axe', 3000, '拿斧子');
const ft2 = freeLv.trees[0];
await api('teleport', ft2.x - 0.65, ft2.z);
await api('pressAct');
let chopTask = false;
const taskT0 = Date.now();
while (Date.now() - taskT0 < 9000) {
  const s = await getState();
  if (s.freeTasks.chop) { chopTask = true; break; }
  if (s.grounded && !s.swinging) await api('pressAct');
  await sleep(100);
}
check('砍倒一棵树记清单', chopTask, JSON.stringify((await getState()).freeTasks));
const cardDone = await page.evaluate(() => ({
  title: document.getElementById('fcTitle').textContent,
  done: document.getElementById('fcDone').textContent,
  all: document.getElementById('freeCard').classList.contains('all-done')
}));
check('六件小事做完清单全亮', cardDone.all && cardDone.done === '6/6', JSON.stringify(cardDone));
// 蘑菇 / 路牌
const m0 = spots1.mushrooms[0];
await api('teleport', m0.x, m0.z);
const mushOk = await waitFor(async () => ((await getState()).decor || {}).mushroom >= 1, 3000, '踩蘑菇');
check('踩到蘑菇会弹一下', mushOk, JSON.stringify((await getState()).decor));
await api('teleport', spots1.sign.x, spots1.sign.z);
const signOk = await waitFor(async () => ((await getState()).decor || {}).sign >= 1, 3000, '碰路牌');
check('路过歪路牌会晃', signOk, JSON.stringify((await getState()).decor));
// 星星全收
for (const star of freeLv.stars) {
  await api('teleport', star.x, star.z);
  await sleep(150);
}
const starsAll = await waitFor(async () => (await getState()).freeStarDone === true, 4000, '6 星集齐庆祝');
check('6 颗星集齐触发庆祝', starsAll && (await getState()).stars === 6);
// 镜头遮挡
await api('teleport', 11.4, -4.2);
await api('setCamera', -Math.PI / 2, 0.46, 8.2);
const occShort = await waitFor(async () => (await getState()).camActual < 6.5, 3000, '镜头遮挡收近');
check('镜头被树/高台挡住时自动收近', occShort, 'camActual=' + (await getState()).camActual);
await api('teleport', -6, 6);
await api('setCamera', 0, 0.46, 8.2);
const occClear = await waitFor(async () => Math.abs((await getState()).camActual - 8.2) < 0.8, 3000, '空旷处镜头恢复');
check('空旷处镜头恢复原距离', occClear, 'camActual=' + (await getState()).camActual);
await page.close();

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
const mscr = await mpage.evaluate(() => {
  const st = window.__sticky.getState();
  const lv = window.SF.LEVELS[st.level - 1];
  const fx = -Math.sin(lv.spawn.face), fz = -Math.cos(lv.spawn.face);
  return window.__sticky.worldToScreen(st.pos.x + fx * 2.4, 0.02, st.pos.z + fz * 2.4);
});
await mpage.touchscreen.tap(mscr.x, mscr.y);
await mpage.waitForTimeout(1800);
const mp1 = await mpage.evaluate(() => window.__sticky.getState().pos);
check('手机触摸点地能移动', Math.hypot(mp1.x - mp0.x, mp1.z - mp0.z) > 0.3, '移动 ' + Math.hypot(mp1.x - mp0.x, mp1.z - mp0.z).toFixed(2) + 'm');
await mpage.screenshot({ path: path.join(root, '..', '..', 'tmp', 'sticky-m-play.png') });
await mpage.evaluate(() => window.__sticky.backToMenu());
await sleep(200);
await mpage.locator('#freeRoamBtn').tap();
await mpage.waitForFunction(() => window.__sticky.getState().phase === 'playing' && window.__sticky.getState().free, null, { timeout: 5000 });
await sleep(300);
const fport = await mpage.evaluate(() => {
  const g = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; };
  const a = g('freeCard'), b = g('hintBar'), c = g('topRight');
  const overlap = (p, q) => !(p.r <= q.x || q.r <= p.x || p.b <= q.y || q.b <= p.y);
  return {
    freeVisible: getComputedStyle(document.getElementById('freeCard')).display !== 'none',
    overlapHint: overlap(a, b),
    overlapTop: overlap(a, c),
    hintBelow: b.y >= a.b,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1
  };
});
check('手机竖屏自由岛清单不压提示条/状态栏', fport.freeVisible && !fport.overlapHint && !fport.overlapTop && fport.hintBelow && !fport.overflow, JSON.stringify(fport));
await mctx.close();

console.log('\n== 7. 手机横屏 844×390 布局/摇杆 ==');
const lctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const lpage = await lctx.newPage();
const lerrors = [];
lpage.on('pageerror', (e) => lerrors.push(e.message));
await lpage.goto(url);
await lpage.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const startFit = await lpage.evaluate(() => {
  const list = document.getElementById('levelList');
  const cols = getComputedStyle(list).gridTemplateColumns.split(' ').filter(Boolean).length;
  const help = document.querySelector('.help-line').getBoundingClientRect();
  return {
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    cards: document.querySelectorAll('.level-card').length,
    cols,
    fits: document.getElementById('overlayStart').scrollHeight <= window.innerHeight + 2,
    helpBottom: help.bottom
  };
});
check('横屏开始界面不横向溢出', !startFit.overflow);
check('横屏选关三张卡一行', startFit.cols === 3 && startFit.cards === 3, 'cols=' + startFit.cols);
check('横屏开始界面一屏放下', startFit.fits && startFit.helpBottom <= 390, 'helpBottom=' + startFit.helpBottom.toFixed(0));
await lpage.locator('.level-card').nth(0).tap();
await lpage.waitForFunction(() => window.__sticky.getState().phase === 'playing', null, { timeout: 5000 });
await lpage.waitForTimeout(600);
const lstate0 = await lpage.evaluate(() => window.__sticky.getState());
check('横屏手机默认镜头按手机拉远 8.2', Math.abs(lstate0.cam.dist - 8.2) < 0.01, 'dist=' + lstate0.cam.dist);
const llayout = await lpage.evaluate(() => {
  const ids = ['questCard', 'topRight', 'hintBar', 'stickyBar', 'actions', 'joy'];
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
  const joyEl = document.getElementById('joy');
  const joyVisible = getComputedStyle(joyEl).display !== 'none' && rects.joy.w >= 88 && rects.joy.h >= 88;
  return { pairs, small, overflow: document.documentElement.scrollWidth > window.innerWidth + 1, joyVisible, rects };
});
check('横屏 HUD 各块不重叠', llayout.pairs.length === 0, llayout.pairs.join(', ') || 'ok');
check('横屏按钮都 ≥ 44px', llayout.small.length === 0, llayout.small.join(', ') || 'ok');
check('横屏页面不横向溢出', !llayout.overflow);
check('横屏出现走路摇杆', llayout.joyVisible);
const jr = llayout.rects.joy;
const jx = jr.x + jr.w / 2;
const jy = jr.y + jr.h / 2;
const lp0 = await lpage.evaluate(() => window.__sticky.getState().pos);
await lpage.mouse.move(jx, jy);
await lpage.mouse.down();
await lpage.mouse.move(jx, jy - 24, { steps: 4 });
await lpage.waitForTimeout(1200);
const midJoy = await lpage.evaluate(() => window.__sticky.getState());
await lpage.mouse.up();
await lpage.waitForTimeout(180);
const afterJoy = await lpage.evaluate(() => window.__sticky.getState());
const jmoved = Math.hypot(afterJoy.pos.x - lp0.x, afterJoy.pos.z - lp0.z);
check('摇杆往上推能走路', jmoved > 0.3 && midJoy.joy.on === true, '移动 ' + jmoved.toFixed(2) + 'm joy=' + JSON.stringify(midJoy.joy));
check('松手摇杆自动回中', afterJoy.joy.on === false && afterJoy.joy.x === 0 && afterJoy.joy.y === 0);
await lpage.evaluate(() => window.__sticky.backToMenu());
await sleep(200);
await lpage.locator('#freeRoamBtn').tap();
await lpage.waitForFunction(() => window.__sticky.getState().phase === 'playing' && window.__sticky.getState().free, null, { timeout: 5000 });
await lpage.waitForTimeout(300);
const lfree = await lpage.evaluate(() => {
  const ids = ['topRight', 'hintBar', 'stickyBar', 'actions', 'joy', 'freeCard'];
  const rects = {};
  ids.forEach((id) => {
    const r = document.getElementById(id).getBoundingClientRect();
    rects[id] = { x: r.x, y: r.y, r: r.right, b: r.bottom };
  });
  function overlap(a, b) { return !(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y); }
  const pairs = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    if (overlap(rects[ids[i]], rects[ids[j]])) pairs.push(ids[i] + '×' + ids[j]);
  }
  return {
    questHidden: getComputedStyle(document.getElementById('questCard')).display === 'none',
    freeVisible: getComputedStyle(document.getElementById('freeCard')).display !== 'none',
    hintTop: rects.hintBar.y,
    pairs
  };
});
check('横屏自由岛任务卡隐藏、清单显示、提示条在顶部', lfree.questHidden && lfree.freeVisible && lfree.hintTop < 20, 'hintTop=' + lfree.hintTop.toFixed(0));
check('横屏自由岛 HUD 不重叠', lfree.pairs.length === 0, lfree.pairs.join(', ') || 'ok');
// 手机横屏：按住【砍】连劈（一次按住，不用连点）
const freeLv2 = await lpage.evaluate(() => window.SF.FREE);
await lpage.evaluate(({ x, z }) => window.__sticky.teleport(x, z), { x: freeLv2.axe.x + 0.4, z: freeLv2.axe.z });
await lpage.locator('#actBtn').tap();
await lpage.waitForFunction(() => window.__sticky.getState().held === 'axe', null, { timeout: 4000 });
const ft = freeLv2.trees[0];
await lpage.evaluate(({ x, z }) => window.__sticky.teleport(x, z), { x: ft.x - 0.65, z: ft.z });
await sleep(150);
const abox = await lpage.locator('#actBtn').boundingBox();
await lpage.mouse.move(abox.x + abox.width / 2, abox.y + abox.height / 2);
await lpage.mouse.down();
const heldChop = await waitFor(async () => (await lpage.evaluate(() => window.__sticky.getState())).wood >= 2, 15000, '按住砍连劈');
await lpage.mouse.up();
check('横屏按住【砍】能连劈', heldChop, 'wood=' + (await lpage.evaluate(() => window.__sticky.getState())).wood);
// 看海：收起操作 HUD，点屏幕起身
const fspots = await lpage.evaluate(() => window.__sticky.freeSpots());
await lpage.evaluate(({ x, z }) => window.__sticky.teleport(x, z), { x: fspots.pier.x - fspots.pier.dirx * 3, z: fspots.pier.z - fspots.pier.dirz * 3 });
await lpage.waitForFunction(() => window.__sticky.getState().interact === 'pier', null, { timeout: 4000 });
await lpage.locator('#hintBar').tap();
await lpage.waitForFunction(() => window.__sticky.getState().cinema === true, null, { timeout: 4000 });
const cinemaHudHidden2 = await waitFor(async () => {
  const ui = await lpage.evaluate(() => ({
    cls: document.body.classList.contains('cinema-mode'),
    act: getComputedStyle(document.getElementById('actions')).opacity,
    joy: getComputedStyle(document.getElementById('joy')).pointerEvents
  }));
  return ui.cls && ui.act === '0' && ui.joy === 'none';
}, 2500, '横屏看海收起操作 HUD');
check('横屏看海收起操作 HUD', cinemaHudHidden2);
await lpage.touchscreen.tap(422, 200);
const cinemaTapOff = await waitFor(async () => (await lpage.evaluate(() => window.__sticky.getState())).cinema === false, 3000, '点屏幕起身');
check('横屏看海点屏幕起身', cinemaTapOff);
await lpage.screenshot({ path: path.join(root, '..', '..', 'tmp', 'sticky-landscape.png') });
// 物理横屏：按钮可强制切竖屏（整页反向旋转）
const lrot0 = await lpage.evaluate(() => ({
  cls: document.documentElement.className,
  label: document.getElementById('orientLabel').textContent
}));
check('横屏手机自动用横屏布局、按钮提示切竖屏', lrot0.label === '竖屏' && lrot0.cls.includes('sf-landscape') && !lrot0.cls.includes('sf-rot'), lrot0.cls);
await lpage.locator('#orientBtn').tap();
await sleep(250);
const lrot1 = await lpage.evaluate(() => ({
  v: window.__sticky.viewInfo(),
  cls: document.documentElement.className,
  transform: getComputedStyle(document.body).transform
}));
check('横屏手机点按钮强制竖屏：ccw 旋转 + 竖屏逻辑视口', lrot1.v.rot === 'ccw' && lrot1.v.w === 390 && lrot1.v.h === 844 && !lrot1.v.landscape && lrot1.cls.includes('sf-narrow') && lrot1.transform !== 'none', JSON.stringify(lrot1));
await lctx.close();

console.log('\n== 8. 手机竖屏 → 按钮强制横屏（整页旋转）==');
const octx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const opage = await octx.newPage();
const oerrors = [];
opage.on('pageerror', (e) => oerrors.push(e.message));
await opage.goto(url);
await opage.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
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
await sleep(250);
const o1 = await oinfo();
check('点按钮强制横屏：整页旋转、逻辑视口 844×390', o1.v.landscape && o1.v.rot === 'cw' && o1.v.w === 844 && o1.v.h === 390 && o1.transform !== 'none' && o1.label === '竖屏', JSON.stringify(o1));
await opage.locator('.level-card').nth(0).tap();
await opage.waitForFunction(() => window.__sticky.getState().phase === 'playing', null, { timeout: 5000 });
await sleep(400);
const olayout = await opage.evaluate(() => {
  const vi = window.__sticky.viewInfo();
  const ids = ['questCard', 'topRight', 'hintBar', 'stickyBar', 'actions', 'joy', 'orientBtn'];
  const rects = {};
  ids.forEach((id) => {
    const r = document.getElementById(id).getBoundingClientRect();
    // cw 旋转：物理 (x, y) = (pw - 逻辑y, 逻辑x)，反算逻辑矩形
    rects[id] = { x: r.y, y: vi.pw - r.right, r: r.bottom, b: vi.pw - r.x };
  });
  function overlap(a, b) { return !(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y); }
  const pairs = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    if (overlap(rects[ids[i]], rects[ids[j]])) pairs.push(ids[i] + '×' + ids[j]);
  }
  const small = [];
  document.querySelectorAll('#hud button, #orientBtn').forEach((b) => {
    const r = b.getBoundingClientRect();
    if (Math.min(r.width, r.height) < 44) small.push(b.id + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
  });
  return {
    pairs, small,
    joyVisible: getComputedStyle(document.getElementById('joy')).display !== 'none',
    camDist: window.__sticky.getState().cam.dist
  };
});
check('强制横屏后横屏 HUD 各块不重叠', olayout.pairs.length === 0, olayout.pairs.join(', ') || 'ok');
check('强制横屏后按钮尺寸 ≥ 44px', olayout.small.length === 0, olayout.small.join(', ') || 'ok');
check('强制横屏后摇杆出现、镜头按手机拉远', olayout.joyVisible && Math.abs(olayout.camDist - 8.2) < 0.01, 'dist=' + olayout.camDist);
const op0 = await opage.evaluate(() => window.__sticky.getState().pos);
const oscr = await opage.evaluate(() => {
  const st = window.__sticky.getState();
  const lv = window.SF.LEVELS[st.level - 1];
  const fx = -Math.sin(lv.spawn.face), fz = -Math.cos(lv.spawn.face);
  const l = window.__sticky.worldToScreen(st.pos.x + fx * 2.4, 0.02, st.pos.z + fz * 2.4);
  return window.__sticky.logicalToClient(l.x, l.y);
});
await opage.touchscreen.tap(oscr.x, oscr.y);
await sleep(1800);
const op1 = await opage.evaluate(() => window.__sticky.getState().pos);
check('强制横屏后点地走路坐标换算正确', Math.hypot(op1.x - op0.x, op1.z - op0.z) > 0.3, '移动 ' + Math.hypot(op1.x - op0.x, op1.z - op0.z).toFixed(2) + 'm');
const ojit = await opage.locator('#joy').boundingBox();
const ojx = ojit.x + ojit.width / 2;
const ojy = ojit.y + ojit.height / 2;
const op2 = await opage.evaluate(() => window.__sticky.getState().pos);
await opage.mouse.move(ojx, ojy);
await opage.mouse.down();
// cw 旋转下「逻辑往上推」= 物理往右拖
await opage.mouse.move(ojx + 24, ojy, { steps: 4 });
await sleep(1000);
const omid = await opage.evaluate(() => window.__sticky.getState());
await opage.mouse.up();
await sleep(180);
const oafter = await opage.evaluate(() => window.__sticky.getState());
check('强制横屏后摇杆方向换算正确', omid.joy.on === true && omid.joy.y < -0.3 && Math.hypot(oafter.pos.x - op2.x, oafter.pos.z - op2.z) > 0.3, JSON.stringify(omid.joy) + ' 移动 ' + Math.hypot(oafter.pos.x - op2.x, oafter.pos.z - op2.z).toFixed(2) + 'm');
await opage.locator('#orientBtn').tap();
await sleep(250);
const o2 = await oinfo();
check('点按钮切回竖屏：取消旋转', !o2.v.landscape && o2.v.rot === '' && o2.transform === 'none' && o2.label === '横屏', JSON.stringify(o2));
await opage.locator('#orientBtn').tap();
await sleep(250);
await opage.reload();
await opage.waitForFunction(() => !!window.__sticky && window.__sticky.getState().phase === 'menu', null, { timeout: 15000 });
const o3 = await oinfo();
check('强制横屏的选择刷新后仍保留', o3.v.landscape && o3.v.rot === 'cw' && o3.v.w === 844 && o3.v.h === 390, JSON.stringify(o3));
await octx.close();

check('桌面/手机均无页面错误', errors.length === 0 && merrors.length === 0 && lerrors.length === 0 && oerrors.length === 0, errors.concat(merrors, lerrors, oerrors).slice(0, 3).join(' | '));

console.log('\n结果: ' + pass + ' passed, ' + fail + ' failed');
await browser.close();
if (fail > 0) {
  console.log('errors: ' + JSON.stringify(errors.concat(merrors), null, 1));
  process.exit(1);
}
