// test-logic.mjs — 黏脚小岛：自由岛纯逻辑自检（不依赖浏览器 / 任何 npm 包 / THREE）
// 跑：node games/stickyfeet/test-logic.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const ctx = vm.createContext({ console, Math, JSON });
vm.runInContext(fs.readFileSync(path.join(root, 'src', 'config.js'), 'utf8'), ctx, { filename: 'config.js' });
const SF = ctx.SF;

let pass = 0;
let fail = 0;
function check(name, cond, detail) {
  if (cond) {
    pass++;
    console.log('  PASS  ' + name + (detail ? '  [' + detail + ']' : ''));
  } else {
    fail++;
    console.log('  FAIL  ' + name + (detail ? '  [' + detail + ']' : ''));
  }
}
function near(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-3); }

// 自由岛 4 块地形：0 主岛 / 1 高台 / 2 溪岛 / 3 远岛
const lv = SF.FREE;
const T = lv.terrain;

// (x,z) 落在哪块地形上（取高度最高的那块；水面返回 -1）
function islandOf(l, x, z) {
  let best = -1;
  let bestY = -Infinity;
  for (let i = 0; i < l.terrain.length; i++) {
    const d = l.terrain[i];
    const dx = x - d.x;
    const dz = z - d.z;
    if (dx * dx + dz * dz <= d.r * d.r && d.y > bestY) {
      best = i;
      bestY = d.y;
    }
  }
  return best;
}

console.log('\n== 1. 三档黏度与跳跃手感（满蓄力）==');
const flat = { terrain: [{ x: 0, z: 0, r: 50, y: 0 }] };
check('PRESETS 共 3 档：轻快 / 黏脚 / 超黏',
  SF.PRESETS.length === 3 &&
  SF.PRESETS.map((p) => p.id).join(',') === 'quick,sticky,super' &&
  SF.PRESETS.map((p) => p.name).join(',') === '轻快,黏脚,超黏',
  SF.PRESETS.map((p) => p.name).join(' / '));
check('三档数值单调：走得快 ↔ 跳得远（speed 递减 / jumpPow、release 递增）',
  SF.PRESETS.every((p) => p.release > 0 && p.chargeRate > 0 && p.swing >= 0 && p.arc >= 0 && typeof p.ring === 'number') &&
  SF.PRESETS[0].speed > SF.PRESETS[1].speed && SF.PRESETS[1].speed > SF.PRESETS[2].speed &&
  SF.PRESETS[0].jumpPow < SF.PRESETS[1].jumpPow && SF.PRESETS[1].jumpPow < SF.PRESETS[2].jumpPow &&
  SF.PRESETS[0].release < SF.PRESETS[1].release && SF.PRESETS[1].release < SF.PRESETS[2].release,
  'speed ' + SF.PRESETS.map((p) => p.speed).join('/') + ' · jumpPow ' + SF.PRESETS.map((p) => p.jumpPow).join('/'));
for (let i = 0; i < SF.PRESETS.length; i++) {
  const p = SF.PRESETS[i];
  const J = SF.JUMP;
  const vy = (J.BASE + J.GAIN) * p.jumpPow;
  const vx = J.AIR_SPEED; // 满蓄力：START_SPEED + SPEED_SPAN = 1
  const expectedRange = vx * (2 * vy / J.GRAVITY);
  const expectedApex = (vy * vy) / (2 * J.GRAVITY);
  const r = SF.simJump(flat, 0, 0, Math.PI / 2, i, 1);
  check(p.name + ' 满蓄力跳距 = 公式', r.ok && near(r.dist, expectedRange, 0.03), '跳距 ' + r.dist.toFixed(2) + ' / 公式 ' + expectedRange.toFixed(2));
  check(p.name + ' 满蓄力跳高 = 公式', near(r.apex, expectedApex, 0.03), '最高 ' + r.apex.toFixed(2) + ' / 公式 ' + expectedApex.toFixed(2));
}
{
  const quick = SF.simJump(flat, 0, 0, Math.PI / 2, 0, 1).dist;
  const sticky = SF.simJump(flat, 0, 0, Math.PI / 2, 1, 1).dist;
  const superSticky = SF.simJump(flat, 0, 0, Math.PI / 2, 2, 1).dist;
  check('满蓄力跳距区间：轻快 < 1.6m / 黏脚 1.8~2.05m / 超黏 > 2.4m',
    quick < 1.6 && sticky > 1.8 && sticky < 2.05 && superSticky > 2.4,
    quick.toFixed(2) + ' / ' + sticky.toFixed(2) + ' / ' + superSticky.toFixed(2));
  const c0 = SF.simJump(flat, 0, 0, Math.PI / 2, 1, 0).dist;
  const c5 = SF.simJump(flat, 0, 0, Math.PI / 2, 1, 0.5).dist;
  const c1 = SF.simJump(flat, 0, 0, Math.PI / 2, 1, 1).dist;
  check('蓄力越大跳得越远（0 < 50% < 100%，0 蓄力明显更短）', c0 < c5 && c5 < c1 && c0 < c1 * 0.6,
    c0.toFixed(2) + ' → ' + c5.toFixed(2) + ' → ' + c1.toFixed(2));
}

console.log('\n== 2. 自由岛数据完整性 ==');
check('SF.FREE 是唯一自由地图（free:true，id/key = free）',
  !!lv && lv.free === true && lv.id === 'free' && lv.key === 'free');
check('名字/副标题是自由岛文案',
  lv.name === '自由岛' && lv.subtitle === '不赶时间，先逛逛、种点菜、钓钓鱼',
  lv.name + ' · ' + lv.subtitle);
check('三档黏度全开（presets = 3）', lv.presets === 3);
check('没有木头任务（need = 0，building = none）', lv.need === 0 && lv.building === 'none');
check('worldLimit = 26', lv.worldLimit === 26);
check('地形共 4 块（主岛 / 高台 / 溪岛 / 远岛）', T.length === 4);
const EXPECT_TERRAIN = [
  { x: 0, z: 0, r: 15, y: 0 },
  { x: 7.4, z: -4.2, r: 4, y: 1.5, cliff: true },
  { x: -12.81, z: 17.08, r: 4.6, y: 0 },
  { x: 16.88, z: 12.66, r: 3.8, y: 0 }
];
check('4 块地形数值不变（坐标 / 半径 / 高度 / 高台 cliff 标记）',
  EXPECT_TERRAIN.every((e, i) => {
    const d = T[i];
    return d.x === e.x && d.z === e.z && d.r === e.r && d.y === e.y && !!d.cliff === !!e.cliff;
  }),
  T.map((d) => '(' + d.x + ',' + d.z + ') r' + d.r + ' y' + d.y).join(' '));
check('出生点坐标不变且在陆地',
  lv.spawn.x === 0.5 && lv.spawn.z === 7.4 && near(lv.spawn.face, Math.atan2(-7.0, -2.9), 1e-6) &&
  SF.terrainHeight(lv, lv.spawn.x, lv.spawn.z) === 0);
check('营地坐标不变且不在水里',
  lv.camp.x === -6.5 && lv.camp.z === 4.5 && SF.terrainHeight(lv, lv.camp.x, lv.camp.z) === 0);
check('斧子坐标不变且在陆地',
  lv.axe.x === 2.2 && lv.axe.z === 3.2 && SF.terrainHeight(lv, lv.axe.x, lv.axe.z) === 0);
const EXPECT_TREES = [
  { x: 8.8, z: 3.8 }, { x: 11.4, z: -1.6 }, { x: -9.8, z: -6.4 }, { x: -3.4, z: 10.6 }, { x: 6.0, z: -9.8 },
  { x: 7.8, z: -4.0 }, { x: -14.2, z: 18.7 }, { x: -11.2, z: 15.6 }, { x: 16.2, z: 12.4 }, { x: 18.2, z: 13.6 }
];
check('树 10 棵、数值不变且都在陆地上',
  lv.trees.length === 10 &&
  lv.trees.every((t, i) => t.x === EXPECT_TREES[i].x && t.z === EXPECT_TREES[i].z) &&
  lv.trees.every((t) => SF.terrainHeight(lv, t.x, t.z) >= 0),
  lv.trees.length + ' 棵');
const EXPECT_STARS = [
  { x: -11.6, z: 5.8, y: 0 }, { x: 10.8, z: 7.6, y: 0 }, { x: 3.4, z: -10.8, y: 0 },
  { x: 8.6, z: -4.8, y: 2.35 }, { x: -13.4, z: 17.2, y: 0 }, { x: 17.2, z: 13.2, y: 0 }
];
let starsOk = true;
for (const s of lv.stars) {
  const g = SF.terrainHeight(lv, s.x, s.z);
  const h = s.y || 0;
  // 星星要么在陆地高度附近（0~1.5m 内），要么悬在空中（不落水）
  if (!((g >= 0 && h >= 0 && Math.abs(h - g) <= 1.5) || (h > 0 && g < 0))) starsOk = false;
}
check('星 6 颗、数值不变且位置合理',
  lv.stars.length === 6 &&
  lv.stars.every((s, i) => s.x === EXPECT_STARS[i].x && s.z === EXPECT_STARS[i].z && s.y === EXPECT_STARS[i].y) &&
  starsOk,
  lv.stars.length + ' 颗');
check('至少 1 棵树从营地走路可到',
  lv.trees.some((t) => SF.canWalkStraight(lv, lv.camp.x, lv.camp.z, t.x, t.z)));
check('提示 4 条', lv.hints.length === 4);
check('提示是自由岛文案（不含关卡 / 木头 / 任务，含种菜 / 钓鱼 / 看海 / 烤火）',
  lv.hints.every((h) => !/关卡|木头|任务|建房子|灯塔|解锁/.test(h)) &&
  lv.hints.some((h) => /种菜|钓鱼|看海|烤火|营火/.test(h)),
  lv.hints.join(' | '));
check('神奇果位置在自由岛陆地上', !!(lv.duang && SF.terrainHeight(lv, lv.duang.x, lv.duang.z) === 0),
  lv.duang ? JSON.stringify(lv.duang) : 'missing');

console.log('\n== 3. 自由岛地形高度 / 走路限制 / 跳跃门槛 ==');
check('主岛中心 h = 0', SF.terrainHeight(lv, T[0].x, T[0].z) === 0);
check('高台中心 h = 1.5', SF.terrainHeight(lv, T[1].x, T[1].z) === 1.5);
check('溪岛中心 h = 0', SF.terrainHeight(lv, T[2].x, T[2].z) === 0);
check('远岛中心 h = 0', SF.terrainHeight(lv, T[3].x, T[3].z) === 0);
check('水面返回 SF.WATER', SF.terrainHeight(lv, 0, 20) === SF.WATER, 'h=' + SF.terrainHeight(lv, 0, 20));

// 高台是主岛里的台地（没有沟，不能直接用 edgeTakeoff），在主岛一侧贴着高台边缘起跳：
const P = T[1];
const dirx = T[0].x - P.x;
const dirz = T[0].z - P.z;
const dl = Math.hypot(dirx, dirz);
const ux = dirx / dl;
const uz = dirz / dl;
const ptx = P.x + ux * (P.r + 0.03); // 高台边缘外侧 3cm（主岛地面，h=0）
const ptz = P.z + uz * (P.r + 0.03);
const pyaw = Math.atan2(-ux, -uz);   // 朝高台中心跳
{
  const outH = SF.terrainHeight(lv, ptx, ptz);
  const inH = SF.terrainHeight(lv, P.x + ux * (P.r - 0.03), P.z + uz * (P.r - 0.03));
  check('高台起跳点在主岛；台沿一步 0→1.5 超过 MAX_STEP（走路 tryStep 上不去）',
    outH === 0 && inH === 1.5 && inH - outH > SF.MAX_STEP,
    '外 ' + outH + ' / 内 ' + inH + ' / MAX_STEP ' + SF.MAX_STEP);
  const quick = SF.simJump(lv, ptx, ptz, pyaw, 0, 1);
  check('轻快满蓄力上不了高台', !quick.ok || quick.y < 1.5, quick.ok ? '落点 y=' + quick.y : '落水');
  const sticky = SF.simJump(lv, ptx, ptz, pyaw, 1, 1);
  check('黏脚满蓄力能上高台（落到 y = 1.5 的台面）',
    sticky.ok && sticky.y === 1.5 && islandOf(lv, sticky.x, sticky.z) === 1,
    sticky.ok ? '落点 (' + sticky.x.toFixed(2) + ',' + sticky.z.toFixed(2) + ') y=' + sticky.y : '落水');
}
check('营地到高台不能直线走（高台上下被台沿挡住）', !SF.canWalkStraight(lv, lv.camp.x, lv.camp.z, P.x, P.z));
check('高台到主岛出生点也不能直线走', !SF.canWalkStraight(lv, P.x, P.z, lv.spawn.x, lv.spawn.z));
check('同岛相连：出生点到营地能直线走', SF.canWalkStraight(lv, lv.spawn.x, lv.spawn.z, lv.camp.x, lv.camp.z));
check('跨沟为 false：营地到溪岛不能直线走', !SF.canWalkStraight(lv, lv.camp.x, lv.camp.z, T[2].x, T[2].z));
check('跨沟为 false：营地到远岛不能直线走', !SF.canWalkStraight(lv, lv.camp.x, lv.camp.z, T[3].x, T[3].z));

// 溪岛：沟宽 1.75m —— 轻快满蓄力过不去，黏脚满蓄力能过
{
  const tk = SF.edgeTakeoff(lv, 0, 2);
  check('主岛到溪岛的沟宽 ≈ 1.75m，起跳点在主岛',
    near(tk.gap, 1.75, 0.05) && SF.terrainHeight(lv, tk.x, tk.z) === 0, 'gap=' + tk.gap.toFixed(3));
  const quick = SF.simJump(lv, tk.x, tk.z, tk.yaw, 0, 1);
  const sticky = SF.simJump(lv, tk.x, tk.z, tk.yaw, 1, 1);
  check('溪岛沟：轻快满蓄力过不去',
    !quick.ok || islandOf(lv, quick.x, quick.z) !== 2,
    quick.ok ? '落点 (' + quick.x.toFixed(2) + ',' + quick.z.toFixed(2) + ')' : '落水');
  check('溪岛沟：黏脚满蓄力落到溪岛',
    sticky.ok && sticky.y === 0 && islandOf(lv, sticky.x, sticky.z) === 2,
    sticky.ok ? '落点 (' + sticky.x.toFixed(2) + ',' + sticky.z.toFixed(2) + ') h=' + SF.terrainHeight(lv, sticky.x, sticky.z) : '落水');
}

// 远岛：沟宽 2.3m —— 黏脚满蓄力跳不过，超黏满蓄力能过
{
  const tk = SF.edgeTakeoff(lv, 0, 3);
  check('主岛到远岛的沟宽 ≈ 2.3m，起跳点在主岛',
    near(tk.gap, 2.3, 0.05) && SF.terrainHeight(lv, tk.x, tk.z) === 0, 'gap=' + tk.gap.toFixed(3));
  const sticky = SF.simJump(lv, tk.x, tk.z, tk.yaw, 1, 1);
  const superSticky = SF.simJump(lv, tk.x, tk.z, tk.yaw, 2, 1);
  check('远岛沟：黏脚满蓄力跳不到远岛',
    !sticky.ok || islandOf(lv, sticky.x, sticky.z) !== 3,
    sticky.ok ? '落点 (' + sticky.x.toFixed(2) + ',' + sticky.z.toFixed(2) + ')' : '落水');
  check('远岛沟：超黏满蓄力落到远岛',
    superSticky.ok && superSticky.y === 0 && islandOf(lv, superSticky.x, superSticky.z) === 3,
    superSticky.ok ? '落点 (' + superSticky.x.toFixed(2) + ',' + superSticky.z.toFixed(2) + ') h=' + SF.terrainHeight(lv, superSticky.x, superSticky.z) : '落水');
}

console.log('\n== 4. 昼夜调色板 ==');
const K = SF.TOD_KEYS;
check('TOD_KEYS 8 个关键帧，t 从 0 递增到 1',
  K.length === 8 && K[0].t === 0 && K[K.length - 1].t === 1 &&
  K.every((k, i) => i === 0 || k.t > K[i - 1].t),
  K.map((k) => k.t).join(', '));
check('t = 0 与 t = 1 都是白天（night ≈ 0）',
  near(SF.timePalette(0).night, 0, 1e-6) && near(SF.timePalette(1).night, 0, 1e-6),
  '0 → ' + SF.timePalette(0).night + ' / 1 → ' + SF.timePalette(1).night);
check('t = 0.64 / 0.74 / 0.84 是夜（night ≈ 1）',
  [0.64, 0.74, 0.84].every((t) => near(SF.timePalette(t).night, 1, 1e-6)),
  [0.64, 0.74, 0.84].map((t) => t + ' → ' + SF.timePalette(t).night.toFixed(2)).join(' · '));
{
  const n22 = SF.timePalette(0.22).night;
  const n44 = SF.timePalette(0.44).night;
  const n54 = SF.timePalette(0.54).night;
  const n59 = SF.timePalette(0.59).night;
  const n93 = SF.timePalette(0.93).night;
  check('过渡平滑：0.22 微暗、0.44→0.32、0.54→0.72、0.59→0.86、0.93→0.28',
    n22 > 0 && n22 < 0.1 && near(n44, 0.32, 1e-6) && near(n54, 0.72, 1e-6) &&
    near(n59, 0.86, 0.005) && near(n93, 0.28, 1e-6),
    n22.toFixed(3) + ' / ' + n44 + ' / ' + n54 + ' / ' + n59.toFixed(3) + ' / ' + n93);
}
{
  let ok = true;
  let min = 1;
  let max = 0;
  for (let i = 0; i <= 120; i++) {
    const n = SF.timePalette(i / 120).night;
    if (!(typeof n === 'number' && Number.isFinite(n) && n >= -1e-9 && n <= 1 + 1e-9)) ok = false;
    if (n < min) min = n;
    if (n > max) max = n;
  }
  check('全天 121 个采样 night 都在 0~1', ok, 'min=' + min.toFixed(3) + ' max=' + max.toFixed(3));
}
{
  const EXPECT_KEYS = ['sunEl', 'sunAz', 'sunGlow', 'moonGlow', 'moonEl', 'moonAz',
    'lightEl', 'lightAz', 'lightColor', 'lightInt', 'hemiSky', 'hemiGround', 'hemiInt',
    'fog', 'skyTop', 'skyMid', 'skyHorizon', 'waterDeep', 'waterMid', 'waterShallow',
    'waterGlow', 'cloud', 'night'];
  const COLOR_KEYS = ['lightColor', 'hemiSky', 'hemiGround', 'fog', 'skyTop', 'skyMid', 'skyHorizon',
    'waterDeep', 'waterMid', 'waterShallow', 'waterGlow', 'cloud'];
  const NUM_KEYS = ['sunEl', 'sunAz', 'sunGlow', 'moonGlow', 'moonEl', 'moonAz', 'lightEl', 'lightAz', 'lightInt', 'hemiInt', 'night'];
  let ok = true;
  for (const k of K) {
    for (const f of EXPECT_KEYS) if (!(f in k)) ok = false;
    for (const f of COLOR_KEYS) {
      const c = k[f];
      if (!Array.isArray(c) || c.length !== 3 || c.some((v) => !(v >= 0 && v <= 1))) ok = false;
    }
    for (const f of NUM_KEYS) if (typeof k[f] !== 'number') ok = false;
  }
  check('每帧调色板字段齐全（光 / 雾 / 天空 / 水 / 云色为 3 通道）', ok);
}

console.log('\n== 5. 默认存档 ==');
{
  const s = SF.defaultSave();
  check('字段恰为 muted / seenHelp / cozy / house',
    Object.keys(s).sort().join(',') === 'cozy,house,muted,seenHelp', Object.keys(s).join(', '));
  check('默认不静音（muted = false）', s.muted === false);
  check('默认没看过帮助（seenHelp = false）', s.seenHelp === false);
  check('田园 / 图鉴存档默认空（cozy = null）', s.cozy === null);
  check('小房子存档默认空（house = null）', s.house === null);
  check('不再有旧三关字段 unlocked / best', !('unlocked' in s) && !('best' in s));
}

console.log('\n== 6. 三关模式数据已移除 ==');
check('SF.LEVELS 已删除', typeof SF.LEVELS === 'undefined');
check('SF.getLevel 已删除', typeof SF.getLevel === 'undefined');
check('SF.woodTotal 已删除', typeof SF.woodTotal === 'undefined');

console.log('\n结果: ' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) process.exit(1);
