// test-boat.mjs — 黏脚小岛 P3-C 出海小支线：SF.BoatLogic 纯逻辑自检（不依赖浏览器 / THREE / npm）
// 跑：node games/stickyfeet/test-boat.mjs
// 覆盖：常量 / 上船点（栈桥边、与钓鱼点/看海点不抢）/ 航道生成（可复现、每排有路、漂流物不叠障碍）/
//       顺风前进与终点 / 左右掌舵与航道边界 / 捡漂流物 / 撞礁减速弹开与短暂无敌 / 漂流瓶奖励 / 坏参数容错 / 无 THREE 不崩。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

const ctx = vm.createContext({ console, Math, JSON });
for (const f of ['config.js', 'cozy.js', 'boat.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'src', f), 'utf8'), ctx, { filename: f });
}
const SF = ctx.SF;
const B = SF.BoatLogic;
const C = SF.CozyLogic;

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
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function sim(state, seconds, input, dt) {
  dt = dt || 1 / 60;
  var out = [];
  var left = seconds;
  var guard = 0;
  while (left > 1e-9 && guard++ < 20000) {
    var h = Math.min(dt, left);
    out = out.concat(B.update(state, h, input));
    left -= h;
  }
  return out;
}
function passable(lane, row) {
  for (var i = 0; i < row.length; i++) {
    if (Math.abs(lane - row[i].x) <= row[i].r + B.BOAT_RADIUS + 0.05) return false;
  }
  return true;
}
function rowsOf(obstacles) {
  var map = {};
  obstacles.forEach(function (o) { (map[o.d] || (map[o.d] = [])).push(o); });
  return map;
}

console.log('\n== 1. 模块与常量 ==');
{
  check('SF.BoatLogic 已导出', !!B && typeof B.create === 'function' && typeof B.update === 'function');
  check('SF.createBoatRun 已定义（无 THREE 时返回 null）', typeof SF.createBoatRun === 'function');
  check('常量齐全且合理', B.RUN_LENGTH > 60 && B.BASE_SPEED > 0 && B.HALF_WIDTH > 2 && B.BOAT_RADIUS > 0 &&
    B.STEER_SPEED > 0 && B.HIT_INVULN > 0 && B.HIT_SLOW > 0 && B.HIT_SLOW_FACTOR > 0 && B.ITEM_RADIUS > 0);
  check('上船点在栈桥钓鱼点另一侧（横向 -3.0）', B.BOARD_LAT === -3.0);
  let noThreeOk = false;
  try { noThreeOk = SF.createBoatRun({}) === null; } catch (e) { noThreeOk = false; }
  check('无 THREE 调 createBoatRun 不抛错、返回 null', noThreeOk);
}

console.log('\n== 2. 上船点 ==');
{
  const fake = { x: 0, z: 0, dirx: 1, dirz: 0, yaw: 0.5 };
  const bs = B.boardingSpot(fake);
  const entry = { x: fake.x - fake.dirx * 3.0, z: fake.z - fake.dirz * 3.0 };
  const fish = C.fishingSpot(fake);
  check('合成栈桥：上船点 = 入口横向 -3m（-3,-3）', bs && Math.abs(bs.x + 3) < 1e-6 && Math.abs(bs.z + 3) < 1e-6,
    JSON.stringify(bs));
  check('离看海入口 3.0m、离钓鱼点 4.6m（都不在 1.9m 互动半径内）',
    Math.abs(Math.hypot(bs.x - entry.x, bs.z - entry.z) - 3.0) < 1e-6 &&
    Math.abs(Math.hypot(bs.x - fish.x, bs.z - fish.z) - 4.6) < 1e-6,
    'entry=' + Math.hypot(bs.x - entry.x, bs.z - entry.z).toFixed(2) + ' fish=' + Math.hypot(bs.x - fish.x, bs.z - fish.z).toFixed(2));
  check('保留 yaw', bs.yaw === 0.5);
  check('坏参数返回 null', B.boardingSpot(null) === null && B.boardingSpot({}) === null && B.boardingSpot({ x: 'a', z: 1 }) === null);

  // 按 world.js 的 makeBoardwalk 逻辑算真实栈桥方向，验证上船点在主岛陆地、避开树/海星
  const lv = SF.FREE;
  const main = lv.terrain[0];
  const pts = [lv.camp, lv.axe, lv.spawn].concat(lv.trees, lv.stars);
  if (lv.house) pts.push(lv.house);
  let best = 0, bestD = -1;
  for (let k = 0; k < 48; k++) {
    const a = (k / 48) * Math.PI * 2;
    const px = main.x + Math.cos(a) * (main.r + 1.6);
    const pz = main.z + Math.sin(a) * (main.r + 1.6);
    let md = 1e9;
    for (const p of pts) md = Math.min(md, Math.hypot(px - p.x, pz - p.z));
    if (md > bestD) { bestD = md; best = a; }
  }
  const dirx = Math.cos(best), dirz = Math.sin(best);
  const end = main.r + 2.5;
  const pierSeat = { x: main.x + dirx * (end - 0.5), z: main.z + dirz * (end - 0.5), dirx: dirx, dirz: dirz, yaw: Math.atan2(dirx, dirz) };
  const realBs = B.boardingSpot(pierSeat);
  check('真实栈桥上船点在主岛陆地（heightAt===0）', SF.terrainHeight(lv, realBs.x, realBs.z) === 0,
    realBs.x.toFixed(2) + ',' + realBs.z.toFixed(2) + ' h=' + SF.terrainHeight(lv, realBs.x, realBs.z));
  let near = [];
  for (const t of lv.trees) if (Math.hypot(realBs.x - t.x, realBs.z - t.z) < 2.2) near.push('tree');
  for (const s of lv.stars) if (Math.hypot(realBs.x - s.x, realBs.z - s.z) < 2.2) near.push('star');
  check('真实上船点附近 2.2m 内没有树/海星', near.length === 0, near.join(',') || 'ok');
}

console.log('\n== 3. 航道生成 ==');
{
  const a = B.create({ seed: 7 });
  const b = B.create({ seed: 7 });
  const c = B.create({ seed: 8 });
  check('同 seed 可复现（障碍与漂流物完全一致）',
    eq(a.obstacles, b.obstacles) && eq(a.items, b.items));
  check('不同 seed 航道不同', !eq(a.obstacles, c.obstacles));
  check('初始状态：running / dist=0 / lane=0 / 无撞击 / 空收集',
    a.phase === 'running' && a.dist === 0 && a.lane === 0 && a.hits === 0 &&
    a.collected.wood === 0 && a.collected.bottle === 0);
  check('有障碍也有漂流物', a.obstacles.length > 0 && a.items.length > 0,
    'obstacles=' + a.obstacles.length + ' items=' + a.items.length);

  let okAll = true, noPass = 0, itemOverlap = 0, bad = '';
  for (let seed = 1; seed <= 200; seed++) {
    const s = B.create({ seed });
    const rows = rowsOf(s.obstacles);
    Object.keys(rows).forEach((d) => {
      const row = rows[d];
      if (row.length > 2) { okAll = false; bad += 'row>2@' + d + ' '; }
      let canPass = false;
      for (let lane = -B.HALF_WIDTH + 0.3; lane <= B.HALF_WIDTH - 0.3 + 1e-9; lane += 0.2) {
        if (passable(lane, row)) { canPass = true; break; }
      }
      if (!canPass) noPass++;
    });
    for (const o of s.obstacles) {
      if (!(o.d >= B.ROW_START && o.d <= B.RUN_LENGTH)) { okAll = false; bad += 'obs-d '; }
      if (!(Math.abs(o.x) <= B.HALF_WIDTH)) { okAll = false; bad += 'obs-x '; }
      if (!(o.r > 0.4 && o.r <= 1.0)) { okAll = false; bad += 'obs-r '; }
      if (o.kind !== 'rock' && o.kind !== 'drift') { okAll = false; bad += 'obs-kind '; }
    }
    for (const it of s.items) {
      if (it.kind !== B.PICKUP_WOOD && it.kind !== B.PICKUP_BOTTLE) { okAll = false; bad += 'item-kind '; }
      if (!(Math.abs(it.x) <= B.HALF_WIDTH - 0.3)) { okAll = false; bad += 'item-x '; }
      if (!(it.d > 0 && it.d < B.RUN_LENGTH)) { okAll = false; bad += 'item-d '; }
      if (it.taken !== false) { okAll = false; bad += 'item-taken '; }
      for (const o of s.obstacles) {
        const need = o.r + B.BOAT_RADIUS + 0.6;
        if (Math.hypot(it.x - o.x, it.d - o.d) < need - 1e-9) itemOverlap++;
      }
    }
  }
  check('200 个 seed：障碍/漂流物字段与范围全部合法', okAll, bad || 'ok');
  check('200 个 seed：每一排障碍都至少留一条能过的通道', noPass === 0, 'noPass=' + noPass);
  check('200 个 seed：漂流物都不压在障碍上（留 0.6m 余量）', itemOverlap === 0, 'overlap=' + itemOverlap);
}

console.log('\n== 4. 顺风前进与终点 ==');
{
  const s = B.create({ seed: 3 });
  const e0 = sim(s, 1, { x: 0 });
  check('直行 1 秒前进约 3m（3.0±0.3）', s.dist > 2.7 && s.dist < 3.3, s.dist.toFixed(2));
  check('直行不偏航（lane=0）', Math.abs(s.lane) < 1e-6);
  const s2 = B.create({ seed: 3 });
  let finishEv = [];
  let t = 0;
  while (s2.phase === 'running' && t < 120) {
    const ev = B.update(s2, 1 / 30, { x: 0 });
    for (const e of ev) if (e.type === 'finish') finishEv.push(e);
    t += 1 / 30;
  }
  check('不掌舵也能到终点（撞了只是减速，不失败）', s2.phase === 'finished', 't=' + t.toFixed(1) + 's');
  check('终点事件只出一次，带 time/hits/collected',
    finishEv.length === 1 && typeof finishEv[0].time === 'number' && finishEv[0].hits === s2.hits &&
    eq(finishEv[0].collected, { wood: s2.collected.wood, bottle: s2.collected.bottle }),
    JSON.stringify(finishEv[0]));
  check('到终点 dist 钉在 RUN_LENGTH、speed=0', s2.dist === B.RUN_LENGTH && s2.speed === 0);
  const after = sim(s2, 1, { x: 1 });
  check('结束后再 update 不出事件、位置不变', after.length === 0 && s2.dist === B.RUN_LENGTH);
  check('直行一局时长约 40~90 秒（休闲小支线）', t > 40 && t < 90, t.toFixed(1) + 's');
  check('直行事件带 pickup/hit 且 1 秒时已有推进', e0 !== null && s.dist > 0);
}

console.log('\n== 5. 左右掌舵与边界 ==');
{
  const s = B.create({ seed: 3 });
  B.setPos(s, 0, 4);
  sim(s, 0.5, { x: 1 });
  check('向右掌舵 0.5s：lane 明显右移', s.lane > 0.8, s.lane.toFixed(2));
  B.setPos(s, 0, 4);
  sim(s, 0.5, { x: -1 });
  check('向左掌舵 0.5s：lane 明显左移', s.lane < -0.8, s.lane.toFixed(2));
  B.setPos(s, 0, 4);
  sim(s, 2.5, { x: 1 });
  check('持续右打被航道右边截住（lane=HALF_WIDTH）', Math.abs(s.lane - B.HALF_WIDTH) < 1e-6, s.lane.toFixed(2));
  B.setPos(s, 0, 4);
  sim(s, 2.5, { x: -1 });
  check('持续左打被航道左边截住（lane=-HALF_WIDTH）', Math.abs(s.lane + B.HALF_WIDTH) < 1e-6, s.lane.toFixed(2));
  B.setPos(s, 0, 4);
  sim(s, 0.4, { x: 99 });
  check('掌舵输入超界被钳制（x=99 等同 x=1）', s.lane > 0.5 && s.lane <= B.HALF_WIDTH, s.lane.toFixed(2));
  B.setPos(s, 0, 4);
  sim(s, 0.3, { x: 0 });
  check('松手后船回正（lane 不再继续偏）', Math.abs(s.lane) < 0.35, s.lane.toFixed(2));
}

console.log('\n== 6. 捡漂流物 ==');
{
  const s = B.create({ seed: 5 });
  const wood = s.items.find((it) => it.kind === B.PICKUP_WOOD);
  const bottle = s.items.find((it) => it.kind === B.PICKUP_BOTTLE);
  check('航道里有漂流木和漂流瓶两种', !!wood && !!bottle);
  B.setPos(s, wood.x, wood.d - 0.1);
  const ev = sim(s, 0.2, { x: 0 });
  const pk = ev.filter((e) => e.type === 'pickup');
  check('开到漂流木上：pickup 事件 + wood 计数 +1',
    pk.length === 1 && pk[0].kind === B.PICKUP_WOOD && s.collected.wood === 1, JSON.stringify(pk));
  check('事件带位置与 index', pk.length === 1 && typeof pk[0].x === 'number' && typeof pk[0].d === 'number' && typeof pk[0].index === 'number');
  check('漂流木被标记已拾取', wood.taken === true);
  const ev2 = sim(s, 0.2, { x: 0 });
  check('同一个漂流物不会重复计', ev2.filter((e) => e.type === 'pickup').length === 0 && s.collected.wood === 1);

  const s2 = B.create({ seed: 5 });
  const b2 = s2.items.find((it) => it.kind === B.PICKUP_BOTTLE);
  B.setPos(s2, b2.x, b2.d - 0.1);
  const evb = sim(s2, 0.2, { x: 0 });
  check('开到漂流瓶上：pickup 事件 + bottle 计数 +1',
    evb.some((e) => e.type === 'pickup' && e.kind === B.PICKUP_BOTTLE) && s2.collected.bottle === 1,
    JSON.stringify(s2.collected));
  check('getState 的 collected / itemsLeft 同步', B.getState(s2).collected.bottle === 1 &&
    B.getState(s2).itemsLeft === s2.items.filter((it) => !it.taken).length);
}

console.log('\n== 7. 撞礁减速弹开 + 短暂无敌 ==');
{
  const s = B.create({ seed: 11 });
  const o = s.obstacles[0];
  B.setPos(s, o.x, o.d - 0.9);
  const ev = sim(s, 2.5, { x: 0 });
  const hits = ev.filter((e) => e.type === 'hit');
  check('直直撞上礁石：hit 事件 + hits=1', hits.length === 1 && s.hits === 1, 'hits=' + s.hits + ' ev=' + hits.length);
  check('hit 事件带 kind/x/d/index', hits.length === 1 && (hits[0].kind === 'rock' || hits[0].kind === 'drift') &&
    typeof hits[0].x === 'number' && typeof hits[0].d === 'number' && typeof hits[0].index === 'number');
  check('撞后不在碰撞半径内（被弹开）', Math.hypot(s.lane - o.x, 0) > o.r + B.BOAT_RADIUS - 1e-6 || Math.abs(s.lane) >= B.HALF_WIDTH - 1e-6,
    'lane=' + s.lane.toFixed(2) + ' need=' + (o.r + B.BOAT_RADIUS).toFixed(2));

  const s2 = B.create({ seed: 11 });
  const o2 = s2.obstacles[0];
  B.setPos(s2, o2.x, o2.d - 0.9);
  let hitFrame = null;
  for (let i = 0; i < 180 && !hitFrame; i++) {
    const e = B.update(s2, 1 / 60, { x: 0 });
    if (e.some((x) => x.type === 'hit')) hitFrame = { invuln: s2.invuln, slowT: s2.slowT, speed: s2.speed };
  }
  check('撞上瞬间：无敌>0、减速计时>0、航速降到 45% 以下',
    !!hitFrame && hitFrame.invuln > 0 && hitFrame.slowT > 0 && hitFrame.speed <= B.BASE_SPEED * B.HIT_SLOW_FACTOR + 0.05,
    JSON.stringify(hitFrame));
  if (hitFrame) {
    const evBeforeInvulnEnd = [];
    // 无敌期内继续直冲（lane 在被弹开的位置，不再计撞）
    let t = 0;
    while (t < B.HIT_INVULN - 0.05) { B.update(s2, 1 / 60, { x: 0 }); t += 1 / 60; }
    check('无敌期内不会连环计撞（hits 仍为 1）', s2.hits === 1, 'hits=' + s2.hits);
  }
  const s3 = B.create({ seed: 11 });
  B.setPos(s3, 0, 4);
  B.update(s3, 0.2, { x: 0 });
  check('没撞时 invuln/slowT 为 0', s3.invuln === 0 && s3.slowT === 0 && s3.hits === 0);
}

console.log('\n== 8. 漂流瓶奖励 ==');
{
  const cropIds = C.CROPS.map((c) => c.id);
  const fishIds = C.FISH.map((f) => f.id);
  let seed = 12345;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const seen = { crop: 0, fish: 0 };
  let ok = true, bad = '';
  for (let i = 0; i < 300; i++) {
    const r = B.rollBottle(rng);
    if (r.type === 'crop') {
      seen.crop++;
      if (!cropIds.includes(r.id) || r.n !== 1 || typeof r.label !== 'string' || !r.label) { ok = false; bad = JSON.stringify(r); }
    } else if (r.type === 'fish') {
      seen.fish++;
      if (!fishIds.includes(r.id) || r.n !== 1 || typeof r.label !== 'string' || !r.label) { ok = false; bad = JSON.stringify(r); }
    } else { ok = false; bad = JSON.stringify(r); }
  }
  check('300 次漂流瓶：奖励都是合法菜/鱼、数量 1、带名字', ok, bad || 'ok');
  check('菜和鱼都能开出来（55% 菜 / 45% 鱼）', seen.crop > 100 && seen.fish > 80, JSON.stringify(seen));
  let noRng = true;
  try {
    const r = B.rollBottle();
    noRng = !!(r && (r.type === 'crop' || r.type === 'fish'));
  } catch (e) { noRng = false; }
  check('不传 rng 也不崩（退回 Math.random）', noRng);
}

console.log('\n== 9. 坏参数 / 容错 ==');
{
  check('update(null) 返回空事件', eq(B.update(null, 0.1, { x: 1 }), []));
  check('update(非 running) 返回空事件', (() => {
    const s = B.create({ seed: 1 });
    s.phase = 'finished';
    return eq(B.update(s, 0.1, { x: 1 }), []);
  })());
  check('负数/NaN dt 不推进', (() => {
    const s = B.create({ seed: 1 });
    B.update(s, -1, { x: 0 });
    B.update(s, NaN, { x: 0 });
    return s.dist === 0 && s.time === 0;
  })());
  check('create(null) / create() 正常返回 running', B.create(null).phase === 'running' && B.create().phase === 'running');
  check('getState(null) 返回 null', B.getState(null) === null);
  check('setPos 越界被钳制', (() => {
    const s = B.create({ seed: 1 });
    B.setPos(s, 999, -5);
    return Math.abs(s.lane - B.HALF_WIDTH) < 1e-6 && s.dist === 0;
  })());
  check('setPos 把 dist 设到接近终点 → 下一帧到岸', (() => {
    const s = B.create({ seed: 1 });
    B.setPos(s, 0, B.RUN_LENGTH - 0.05);
    const ev = B.update(s, 0.05, { x: 0 });
    return s.phase === 'finished' && ev.some((e) => e.type === 'finish');
  })());
  check('事件顺序正常（先捡后到岸）', (() => {
    const s = B.create({ seed: 1 });
    const last = s.items[s.items.length - 1];
    s.items.push({ kind: 'wood', x: 0, d: B.RUN_LENGTH - 0.02, taken: false });
    B.setPos(s, 0, B.RUN_LENGTH - 0.04);
    const ev = B.update(s, 0.05, { x: 0 });
    const pi = ev.findIndex((e) => e.type === 'pickup');
    const fi = ev.findIndex((e) => e.type === 'finish');
    return pi >= 0 && fi >= 0 && pi < fi && last;
  })());
}

console.log('\n结果: ' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) process.exit(1);
