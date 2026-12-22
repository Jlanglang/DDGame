// test-airdrop.mjs — 黏脚小岛 P3：SF.AirdropLogic 纯逻辑自检（不依赖浏览器 / THREE / npm）
// 跑：node games/stickyfeet/test-airdrop.mjs
// vm 里只加载 config.js + cozy.js + airdrop.js（不放 THREE），验证纯逻辑
// （定时起飞 / 随机航线 / 投箱落点约束 / 伞降落地 / 开箱奖励 / 权重 / 序列化 / 兜底）。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

function loadCtx(files) {
  const context = vm.createContext({ console, Math, JSON });
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(root, 'src', f), 'utf8'), context, { filename: f });
  }
  return context;
}

const ctx = loadCtx(['config.js', 'cozy.js', 'airdrop.js']);
const SF = ctx.SF;
const L = SF.AirdropLogic;
const FREE = SF.FREE;
const COZY = SF.CozyLogic;
const heightAt = vm.runInContext('(function (x, z) { return SF.terrainHeight(SF.FREE, x, z); })', ctx);

// 自由岛上的固定坐标（从 config.js / cozy.js 读，不写死避免漂移）
const CAMP = FREE.camp;
const SPAWN = FREE.spawn;
const AXE = FREE.axe;
const TREES = FREE.trees;
const GARDEN = COZY.GARDEN_PLOTS;
const GARDEN_CENTER = { x: (GARDEN[0].x + GARDEN[1].x + GARDEN[2].x + GARDEN[3].x) / 4,
  z: (GARDEN[0].z + GARDEN[1].z + GARDEN[2].z + GARDEN[3].z) / 4 };
// 高台上的点（只在平台圆内，离树 / 营地 / 菜地都远；专门验证 heightAt===0 约束）
const PLATFORM_POINT = { x: 8.5, z: -1.5 };

const CROP_NAMES = { carrot: '胡萝卜', strawberry: '草莓', pumpkin: '南瓜' };
const FISH_NAMES = { sardine: '小沙丁', clown: '小丑鱼', puffer: '河豚', moonfish: '月光鱼' };
const CROP_IDS = Object.keys(CROP_NAMES);
const FISH_IDS = Object.keys(FISH_NAMES);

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
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function keysOf(o) { return (o && typeof o === 'object') ? Object.keys(o).sort().join(',') : String(o); }
function typesOf(events) { return events.map((e) => e.type).join(','); }
function findEvent(events, type) { return events.find((e) => e.type === type) || null; }
function rngConst(v) { return function () { return v; }; }
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 检查落点是否满足契约：主岛陆地 heightAt===0、半径 3.5~12、避开所有点
function spotIssue(x, z, hf, logic, free, garden) {
  logic = logic || L;
  free = free || FREE;
  garden = garden || GARDEN;
  const h = hf ? hf(x, z) : heightAt(x, z);
  if (h !== 0) return 'height=' + h;
  const r = Math.hypot(x, z);
  if (r < logic.DROP_R_MIN - 1e-9 || r > logic.DROP_R_MAX + 1e-9) return 'radius=' + r.toFixed(3);
  if (Math.hypot(x - free.camp.x, z - free.camp.z) < logic.AVOID_CAMP - 1e-9) return 'camp';
  if (Math.hypot(x - free.spawn.x, z - free.spawn.z) < logic.AVOID_SPAWN - 1e-9) return 'spawn';
  if (Math.hypot(x - free.axe.x, z - free.axe.z) < logic.AVOID_AXE - 1e-9) return 'axe';
  if (free.house && Math.hypot(x - free.house.x, z - free.house.z) < logic.AVOID_HOUSE - 1e-9) return 'house';
  for (let i = 0; i < free.trees.length; i++) {
    if (Math.hypot(x - free.trees[i].x, z - free.trees[i].z) < logic.AVOID_TREE - 1e-9) return 'tree#' + i;
  }
  for (let i = 0; i < garden.length; i++) {
    if (Math.hypot(x - garden[i].x, z - garden[i].z) < logic.AVOID_GARDEN - 1e-9) return 'garden#' + i;
  }
  return null;
}

// 构造一个 rng：飞行阶段固定 0.5（航线固定、落点固定 (-7.75,0)），开箱阶段按 rolls 依次吐值
function scriptedRng(rolls) {
  let openPhase = false;
  const q = (rolls || []).slice();
  const rng = function () {
    if (!openPhase) return 0.5;
    return q.length ? q.shift() : 0.5;
  };
  return {
    rng: rng,
    arm: function () { openPhase = true; }
  };
}

// 走完一趟（create → 300s 大 dt 内起飞/投箱/落地），返回落地后的 state；open 用的 rng 已切到 rolls
function landedWith(logic, hf, rolls) {
  const sc = scriptedRng(rolls);
  const state = logic.create(sc.rng);
  const events = logic.update(state, 300, { heightAt: hf });
  const ok = state.phase === 'landed' && typesOf(events) === 'plane-start,drop,crate-landed';
  sc.arm();
  return { state: state, events: events, ok: ok };
}

// 构造一个 rng：前 5 次（航线）给 0.5，之后 40 次落点尝试固定打在 target 上（测避让 / 兜底）
function rngForPoint(target, logic) {
  logic = logic || L;
  const r = Math.hypot(target.x, target.z);
  let ang = Math.atan2(target.z, target.x);
  if (ang < 0) ang += Math.PI * 2;
  const ra = ang / (Math.PI * 2);
  const rr = (r - logic.DROP_R_MIN) / (logic.DROP_R_MAX - logic.DROP_R_MIN);
  const pair = [ra, rr];
  let calls = 0;
  const rng = function () {
    if (calls < 5) { calls++; return 0.5; }
    const v = pair[(calls - 5) % 2];
    calls++;
    return v;
  };
  rng.calls = function () { return calls; };
  return rng;
}

function flightWith(logic, hf, rng) {
  const state = logic.create(rng);
  const events = logic.update(state, 300, { heightAt: hf });
  return {
    state: state,
    events: events,
    types: typesOf(events),
    drop: findEvent(events, 'drop'),
    landed: findEvent(events, 'crate-landed')
  };
}

function rewardOf(logic, hf, rolls) {
  const r = landedWith(logic, hf, rolls);
  const res = logic.open(r.state);
  return { landed: r.ok, state: r.state, res: res, reward: res && res.ok ? res.reward : null };
}

console.log('\n== 1. 接口与常量 ==');
{
  check('AirdropLogic 已挂到 SF，且 vm 里没有 THREE', !!L && typeof L === 'object' && typeof ctx.THREE === 'undefined');
  ['create', 'update', 'open', 'forceSpawn', 'cratePos', 'getState'].forEach((fn) => {
    check('接口 ' + fn + ' 是函数', typeof L[fn] === 'function');
  });
  check('FIRST_DELAY 约 25s', L.FIRST_DELAY === 25);
  check('INTERVAL_MIN=70 / INTERVAL_MAX=110', L.INTERVAL_MIN === 70 && L.INTERVAL_MAX === 110 && L.INTERVAL_MIN < L.INTERVAL_MAX);
  check('FLIGHT_TIME 约 6.5s', L.FLIGHT_TIME === 6.5);
  check('DROP_AT 约 0.55（0~1 之间）', L.DROP_AT === 0.55 && L.DROP_AT > 0 && L.DROP_AT < 1);
  check('FALL_SPEED 约 2.4 m/s', L.FALL_SPEED === 2.4);
  check('PLANE_ALT 约 9m', L.PLANE_ALT === 9);
  check('落点约束常量：半径 3.5~12 / 40 次尝试', L.DROP_R_MIN === 3.5 && L.DROP_R_MAX === 12 && L.DROP_TRIES === 40);
  check('避让半径：营地 2.5 / 树 1.2 / 出生点 1.2 / 斧子 1.2 / 菜地 1.5',
    L.AVOID_CAMP === 2.5 && L.AVOID_TREE === 1.2 && L.AVOID_SPAWN === 1.2 &&
    L.AVOID_AXE === 1.2 && L.AVOID_GARDEN === 1.5);
  check('奖励权重 35% / 35% / 30%，合计 1', L.REWARD_WOOD === 0.35 && L.REWARD_CROP === 0.35 &&
    L.REWARD_FISH === 0.30 && near(L.REWARD_WOOD + L.REWARD_CROP + L.REWARD_FISH, 1));
  check('奖励数量：木头 3 / 菜 1 / 鱼 1', L.WOOD_N === 3 && L.CROP_N === 1 && L.FISH_N === 1);
}

console.log('\n== 2. create 默认值 / 可 JSON 序列化 ==');
{
  const s = L.create();
  check('默认 phase=idle', s.phase === 'idle');
  check('默认 timer=FIRST_DELAY（25s）', s.timer === L.FIRST_DELAY);
  check('默认 t=0', s.t === 0);
  check('默认 dir/plane/crate 都是 null', s.dir === null && s.plane === null && s.crate === null);
  check('状态可枚举键 = crate,dir,phase,plane,t,timer',
    keysOf(s) === 'crate,dir,phase,plane,t,timer', keysOf(s));
  check('rng 不可枚举（_rng 不是可枚举键）', !Object.keys(s).includes('_rng') && typeof s._rng === 'function');
  check('create() 默认挂 Math.random', s._rng === ctx.Math.random);
  check('create(null) / create(123) 都按默认 Math.random 处理',
    L.create(null)._rng === ctx.Math.random && L.create(123)._rng === ctx.Math.random);

  const s2 = L.create(rngConst(0.5));
  check('固定 rng：_rng 指向传入函数', s2._rng !== ctx.Math.random && s2._rng() === 0.5);
  check('create 状态可 JSON 序列化且不泄漏函数',
    (() => {
      const j = JSON.stringify(s2);
      const back = JSON.parse(j);
      return j.indexOf('_rng') < 0 && j.indexOf('function') < 0 &&
        back.phase === 'idle' && back.timer === 25 && back.t === 0 &&
        back.plane === null && back.crate === null && back.dir === null;
    })());

  check('getState(默认) = {phase:"idle", timer:25, crate:null, plane:null}',
    eq(L.getState(s), { phase: 'idle', timer: L.FIRST_DELAY, crate: null, plane: null }));
  check('getState(null) 安全返回 idle 形状',
    eq(L.getState(null), { phase: 'idle', timer: 0, crate: null, plane: null }));
  check('cratePos(null) = null', L.cratePos(null) === null);
}

console.log('\n== 3. 定时到点起飞 + 随机航线 ==');
{
  const s = L.create(rngConst(0.5));
  const e0 = L.update(s, 24.99, { heightAt });
  check('24.99s 未到点：无事件 / 仍 idle / timer≈0.01',
    eq(e0, []) && s.phase === 'idle' && near(s.timer, 0.01), 'timer=' + s.timer);
  const e1 = L.update(s, 0.01, { heightAt });
  check('25s 到点：推 plane-start 并进入 flying',
    typesOf(e1) === 'plane-start' && s.phase === 'flying' && s.timer === 0);
  check('plane-start 事件只有 type 字段', e1.length === 1 && keysOf(e1[0]) === 'type');
  const gs1 = L.getState(s);
  check('起飞瞬间 plane = 航线起点、progress=0',
    !!gs1.plane && gs1.plane.progress === 0 && near(gs1.plane.x, 33.5) && near(gs1.plane.z, 0),
    gs1.plane ? gs1.plane.x.toFixed(2) + ',' + gs1.plane.z.toFixed(2) : 'null');

  const d = s.dir;
  check('航线含起终点 / 方向 / 两端高度',
    !!d && ['dx', 'dz', 'ex', 'ez', 'sx', 'sz', 'y0', 'y1'].every((k) => typeof d[k] === 'number'), keysOf(d));
  check('rng=0.5 航线：起点 (33.5,0) → 终点 (-36.5,0)',
    near(d.sx, 33.5) && near(d.sz, 0) && near(d.ex, -36.5) && near(d.ez, 0),
    d.sx.toFixed(2) + ',' + d.sz.toFixed(2) + ' → ' + d.ex.toFixed(2) + ',' + d.ez.toFixed(2));
  check('起点/终点都在主岛外（距岛心约 35m，>15m）',
    Math.abs(Math.hypot(d.sx, d.sz) - L.ROUTE_REACH) <= L.ROUTE_CENTER_R + 1e-9 &&
    Math.abs(Math.hypot(d.ex, d.ez) - L.ROUTE_REACH) <= L.ROUTE_CENTER_R + 1e-9 &&
    Math.hypot(d.sx, d.sz) > 15 && Math.hypot(d.ex, d.ez) > 15);
  check('航线中点 (-1.5,0) 在主岛上空（离岛心 ≤3m）',
    near((d.sx + d.ex) / 2, -1.5) && near((d.sz + d.ez) / 2, 0) &&
    Math.hypot((d.sx + d.ex) / 2, (d.sz + d.ez) / 2) <= L.ROUTE_CENTER_R + 1e-9);
  check('飞机高度 y0=y1=9（PLANE_ALT ± jitter 内）', near(d.y0, 9) && near(d.y1, 9));

  const e2 = L.update(s, 1, { heightAt });
  check('起飞后继续 update 不会重复 plane-start', eq(e2, []) && s.phase === 'flying' && near(s.plane.progress, 1 / 6.5));

  // 200 条随机航线
  const rnd = mulberry32(20261222);
  let routeOk = true, midOk = true, altOk = true;
  for (let i = 0; i < 200; i++) {
    const st = L.create(rnd);
    L.update(st, 25, { heightAt });
    const rd = st.dir;
    if (!rd) { routeOk = false; continue; }
    const r1 = Math.hypot(rd.sx, rd.sz);
    const r2 = Math.hypot(rd.ex, rd.ez);
    if (r1 <= 15 || r2 <= 15) routeOk = false;
    if (Math.abs(r1 - L.ROUTE_REACH) > L.ROUTE_CENTER_R + 1e-6 ||
        Math.abs(r2 - L.ROUTE_REACH) > L.ROUTE_CENTER_R + 1e-6) routeOk = false;
    if (Math.hypot((rd.sx + rd.ex) / 2, (rd.sz + rd.ez) / 2) > L.ROUTE_CENTER_R + 1e-9) midOk = false;
    if (rd.y0 < L.PLANE_ALT - L.PLANE_ALT_JITTER - 1e-9 || rd.y0 > L.PLANE_ALT + L.PLANE_ALT_JITTER + 1e-9) altOk = false;
    if (rd.y1 < L.PLANE_ALT - L.PLANE_ALT_JITTER - 1e-9 || rd.y1 > L.PLANE_ALT + L.PLANE_ALT_JITTER + 1e-9) altOk = false;
  }
  check('200 条随机航线：起终点都在岛外约 35m', routeOk);
  check('200 条随机航线：中点都在主岛上空（离岛心 ≤3m）', midOk);
  check('200 条随机航线：高度都在 PLANE_ALT ±1.5m 内', altOk);
}

console.log('\n== 4. 飞行 → 投箱 → 伞降 → 落地 ==');
let dropA = null;
let cpA = null;
{
  const sA = L.create(rngConst(0.5));
  L.update(sA, 25, { heightAt });
  const e35 = L.update(sA, 3.5, { heightAt });
  check('飞过 3.5s（< DROP_AT*FLIGHT_TIME=3.575s）还没投箱',
    eq(e35, []) && sA.phase === 'flying' && L.cratePos(sA) === null);
  check('3.5s 时 progress≈0.538、飞机 x≈-4.19',
    near(L.getState(sA).plane.progress, 3.5 / 6.5, 1e-6) &&
    near(L.getState(sA).plane.x, 33.5 - 70 * (3.5 / 6.5), 1e-6),
    'x=' + L.getState(sA).plane.x.toFixed(2));

  const e36 = L.update(sA, 0.1, { heightAt });
  dropA = findEvent(e36, 'drop');
  check('3.6s 跨过 DROP_AT：推 drop 事件', typesOf(e36) === 'drop' && !!dropA);
  check('drop 事件字段 = type,x,z', !!dropA && keysOf(dropA) === 'type,x,z');
  check('rng=0.5 落点合法（避开营地 / 房子等）', !!dropA && spotIssue(dropA.x, dropA.z) === null,
    dropA ? dropA.x.toFixed(3) + ',' + dropA.z.toFixed(6) : 'null');
  check('drop 事件坐标与 state.crate 一致',
    !!dropA && !!sA.crate && sA.crate.x === dropA.x && sA.crate.z === dropA.z);
  check('投箱后仍 flying：箱子从飞机高度 (9m) 开始伞降，地面 y=0',
    sA.phase === 'flying' && !!sA.crate && near(sA.crate.fallY, 8.94, 1e-6) && near(sA.crate.y, 0, 1e-9),
    'fallY=' + (sA.crate ? sA.crate.fallY.toFixed(3) : '-'));
  check('投箱后 getState().crate=null、cratePos()=null（未落地）',
    L.getState(sA).crate === null && L.cratePos(sA) === null && L.getState(sA).phase === 'flying');
  check('投箱后 plane.progress≈0.5538', near(L.getState(sA).plane.progress, 3.6 / 6.5, 1e-6));
  check('伞降途中 open() → {ok:false}，箱子还在',
    eq(L.open(sA), { ok: false }) && sA.phase === 'flying' && !!sA.crate);

  const e65 = L.update(sA, 2.9, { heightAt });
  check('飞满 6.5s：飞机离场（无事件）、箱子还在半空',
    eq(e65, []) && L.getState(sA).plane === null && L.getState(sA).phase === 'flying' && !!sA.crate,
    'fallY=' + (sA.crate ? sA.crate.fallY.toFixed(3) : '-'));
  check('6.5s 时箱子高度≈1.98m（2.4m/s 降了 2.925s）', near(sA.crate.fallY, 1.98, 1e-6));
  check('飞机离场后 getState：phase=flying、plane=null、crate=null',
    L.getState(sA).phase === 'flying' && L.getState(sA).plane === null && L.getState(sA).crate === null);
  check('飞机离场后 open() 仍 {ok:false}', eq(L.open(sA), { ok: false }) && sA.phase === 'flying');

  const eLand = L.update(sA, 1.0, { heightAt });
  const landA = findEvent(eLand, 'crate-landed');
  check('再 1s：推 crate-landed 并进入 landed', typesOf(eLand) === 'crate-landed' && sA.phase === 'landed' && !!landA);
  check('crate-landed 事件字段 = type,x,z，且与落点一致',
    !!landA && keysOf(landA) === 'type,x,z' && landA.x === dropA.x && landA.z === dropA.z);
  cpA = L.cratePos(sA);
  check('落地后 cratePos() = {x,y,z}：y=0、x/z 与落点一致',
    !!cpA && keysOf(cpA) === 'x,y,z' && near(cpA.y, 0, 1e-9) && near(cpA.x, dropA.x) && near(cpA.z, dropA.z));
  const gsLand = L.getState(sA);
  check('落地后 getState = {phase:"landed", timer:0, crate:cratePos, plane:null}',
    keysOf(gsLand) === 'crate,phase,plane,timer' && gsLand.phase === 'landed' &&
    gsLand.timer === 0 && gsLand.plane === null && eq(gsLand.crate, cpA));
  check('落地后 timer=0、dir/plane 清空、crate.fallY 归位',
    sA.timer === 0 && sA.dir === null && sA.plane === null && sA.crate.fallY === sA.crate.y);
  check('落地后箱子一直留着：再 update(1000) 无事件、cratePos 不变',
    eq(L.update(sA, 1000, { heightAt }), []) && sA.phase === 'landed' && eq(L.cratePos(sA), cpA) && sA.timer === 0);
}

{
  // 大 dt：一次 update 里跨过 drop 与落地
  const sB = L.create(rngConst(0.5));
  const eB0 = L.update(sB, 25, { heightAt });
  const eB1 = L.update(sB, 10, { heightAt });
  const dropB = findEvent(eB1, 'drop');
  const landB = findEvent(eB1, 'crate-landed');
  check('大 dt：update(25) 起飞 → update(10) 一次推 drop + crate-landed',
    typesOf(eB0) === 'plane-start' && typesOf(eB1) === 'drop,crate-landed' && sB.phase === 'landed');
  check('同一趟的 drop / crate-landed 坐标一致',
    !!dropB && !!landB && dropB.x === landB.x && dropB.z === landB.z);
  check('大 dt 落点与逐步推进一致', !!dropB && !!dropA && near(dropB.x, dropA.x) && near(dropB.z, dropA.z));
  check('大 dt 落点合法', !!dropB && spotIssue(dropB.x, dropB.z) === null, spotIssue(dropB.x, dropB.z) || 'ok');

  const sC = L.create(rngConst(0.5));
  const eC = L.update(sC, 200, { heightAt });
  check('一次 update(200)：事件顺序 plane-start → drop → crate-landed',
    typesOf(eC) === 'plane-start,drop,crate-landed');
  check('一次 update(200) 后已落地、cratePos 合法、t=200、timer=0',
    sC.phase === 'landed' && !!L.cratePos(sC) && sC.t === 200 && sC.timer === 0);
  check('一次 update(200) 落点合法', spotIssue(L.cratePos(sC).x, L.cratePos(sC).z) === null);

  // 落地时刻：DROP_AT*FLIGHT_TIME + 9/FALL_SPEED = 3.575 + 3.75 = 7.325s
  const sT = L.create(rngConst(0.5));
  L.update(sT, 25, { heightAt });
  let elapsed = 0;
  let landedT = null;
  for (let i = 0; i < 200 && !landedT; i++) {
    const ev = L.update(sT, 0.1, { heightAt });
    elapsed += 0.1;
    landedT = findEvent(ev, 'crate-landed');
  }
  check('落地总耗时 ≈ 7.325s（投箱 3.575s + 伞降 3.75s）',
    !!landedT && near(elapsed, 7.325, 0.11), elapsed.toFixed(2) + 's');

  // 默认 Math.random（不传 rng）也能完成一趟且落点合法
  const sRand = L.create();
  const eRand = L.update(sRand, 300, { heightAt });
  const dropRand = findEvent(eRand, 'drop');
  check('不传 rng（默认 Math.random）：完整一趟且落点合法',
    typesOf(eRand) === 'plane-start,drop,crate-landed' && !!dropRand &&
    spotIssue(dropRand.x, dropRand.z) === null,
    dropRand ? 'x=' + dropRand.x.toFixed(2) + ',z=' + dropRand.z.toFixed(2) : 'no-drop');
}

console.log('\n== 5. 落点约束：主岛陆地 / 半径 3.5~12 / 避开营地·树·出生点·斧子·菜地·高台 ==');
{
  check('自由岛基准：高台 (7.4,-4.2) 高度 1.5、基地点 (5.5,-5.2) 在台上、主岛中心高度 0',
    heightAt(7.4, -4.2) === 1.5 && heightAt(5.5, -5.2) === 1.5 && heightAt(0, 0) === 0);
  check('落点 A 满足全部约束', spotIssue(dropA.x, dropA.z) === null, spotIssue(dropA.x, dropA.z) || 'ok');
  check('落点 A 在主岛陆地（heightAt===0）', heightAt(dropA.x, dropA.z) === 0);
  check('落点 A 在半径 3.5~12 内', Math.hypot(dropA.x, dropA.z) >= L.DROP_R_MIN - 1e-9 &&
    Math.hypot(dropA.x, dropA.z) <= L.DROP_R_MAX + 1e-9, Math.hypot(dropA.x, dropA.z).toFixed(2) + 'm');
  check('落点 A 离营地 >2.5m', Math.hypot(dropA.x - CAMP.x, dropA.z - CAMP.z) > L.AVOID_CAMP,
    Math.hypot(dropA.x - CAMP.x, dropA.z - CAMP.z).toFixed(2) + 'm');
  check('落点 A 离出生点 / 斧子都 >1.2m',
    Math.hypot(dropA.x - SPAWN.x, dropA.z - SPAWN.z) > L.AVOID_SPAWN &&
    Math.hypot(dropA.x - AXE.x, dropA.z - AXE.z) > L.AVOID_AXE);
  check('落点 A 离每棵树 >1.2m',
    TREES.every((t) => Math.hypot(dropA.x - t.x, dropA.z - t.z) > L.AVOID_TREE));
  check('落点 A 离 4 块菜地都 >1.5m',
    GARDEN.every((p) => Math.hypot(dropA.x - p.x, dropA.z - p.z) > L.AVOID_GARDEN));

  // 500 趟随机空投全部合法，半径覆盖圆环
  const rnd = mulberry32(20261222);
  let bad = 0, minR = Infinity, maxR = 0, nearCnt = 0, farCnt = 0;
  const badList = [];
  for (let i = 0; i < 500; i++) {
    const st = L.create(rnd);
    const ev = L.update(st, 300, { heightAt });
    const drop = findEvent(ev, 'drop');
    const land = findEvent(ev, 'crate-landed');
    if (!drop || !land || st.phase !== 'landed') {
      bad++;
      if (badList.length < 3) badList.push('no-land');
      continue;
    }
    const why = spotIssue(drop.x, drop.z);
    if (why) {
      bad++;
      if (badList.length < 3) badList.push(why + '@' + drop.x.toFixed(1) + ',' + drop.z.toFixed(1));
      continue;
    }
    const r = Math.hypot(drop.x, drop.z);
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (r < 6) nearCnt++;
    if (r > 9) farCnt++;
  }
  check('500 趟随机空投：每趟都投箱并落地、落点全部合法',
    bad === 0, bad ? 'bad=' + bad + ' ' + badList.join(' ') : '500/500');
  check('500 趟落点半径覆盖 3.5~12 的圆环（min<6、max>9）',
    minR >= L.DROP_R_MIN - 1e-9 && maxR <= L.DROP_R_MAX + 1e-9 && minR < 6 && maxR > 9,
    'min=' + minR.toFixed(2) + ' max=' + maxR.toFixed(2));
  check('500 趟落点既有靠内也有靠外（非退化）', nearCnt > 10 && farCnt > 10,
    'r<6: ' + nearCnt + ' / r>9: ' + farCnt);
}

console.log('\n== 6. 落点兜底：40 次都踩禁区 → 扫描合法点；ctx.heightAt 优先 ==');
{
  // 前 5 次 rng 给 0.5（固定航线），之后每次落点尝试都打在 target 上
  const targets = [
    { name: '营地', pt: CAMP },
    { name: '树', pt: TREES[0] },
    { name: '菜地', pt: GARDEN_CENTER },
    { name: '出生点', pt: SPAWN },
    { name: '斧子', pt: AXE },
    { name: '高台', pt: PLATFORM_POINT }
  ];
  for (const t of targets) {
    const tgtWhy = spotIssue(t.pt.x, t.pt.z);
    check(t.name + '：目标点本身确实在禁区', tgtWhy !== null, tgtWhy || 'not-forbidden');
    const rng = rngForPoint(t.pt);
    const r = flightWith(L, heightAt, rng);
    const why = r.drop ? spotIssue(r.drop.x, r.drop.z) : 'no-drop';
    check(t.name + '：40 次随机都落禁区 → 兜底仍落在合法主岛点', why === null,
      why || 'x=' + r.drop.x.toFixed(2) + ',z=' + r.drop.z.toFixed(2));
    check(t.name + '：确实走满 40 次尝试 + 1 次兜底选点（5+80+1=86 次 rng）',
      rng.calls() === 5 + L.DROP_TRIES * 2 + 1, 'calls=' + rng.calls());
  }

  // 自定义 ctx.heightAt 优先于 SF.terrainHeight：只有高台圆内算陆地
  const onlyPlatform = (x, z) => (Math.hypot(x - 7.4, z + 4.2) <= 4 ? 0 : 1.5);
  const sP = L.create(rngConst(0.5));
  const eP = L.update(sP, 300, { heightAt: onlyPlatform });
  const dropP = findEvent(eP, 'drop');
  const whyP = dropP ? spotIssue(dropP.x, dropP.z, onlyPlatform) : 'no-drop';
  check('ctx.heightAt 优先：只在自定义高度=0 的圈里落（约束全满足）', whyP === null, whyP || 'ok');
  check('ctx.heightAt 优先：该点真实地形其实是高台 1.5（说明没用 SF.terrainHeight）',
    !!dropP && onlyPlatform(dropP.x, dropP.z) === 0 && heightAt(dropP.x, dropP.z) === 1.5,
    dropP ? 'realHeight=' + heightAt(dropP.x, dropP.z) : 'no-drop');

  // 不传 ctx / 只传 level：退回 SF.FREE + SF.terrainHeight，落点仍合法
  const sNoCtx = L.create(rngConst(0.5));
  const eNoCtx = L.update(sNoCtx, 300);
  const dropNoCtx = findEvent(eNoCtx, 'drop');
  check('update 不传 ctx：退回 SF.FREE / SF.terrainHeight，落点仍合法',
    !!dropNoCtx && spotIssue(dropNoCtx.x, dropNoCtx.z) === null &&
    near(dropNoCtx.x, dropA.x) && near(dropNoCtx.z, dropA.z),
    dropNoCtx ? dropNoCtx.x.toFixed(2) + ',' + dropNoCtx.z.toFixed(2) : 'no-drop');
  const sLvl = L.create(rngConst(0.5));
  const eLvl = L.update(sLvl, 300, { level: FREE });
  const dropLvl = findEvent(eLvl, 'drop');
  check('只传 ctx.level：SF.terrainHeight(level) 生效，落点合法',
    !!dropLvl && spotIssue(dropLvl.x, dropLvl.z) === null && near(dropLvl.x, dropA.x),
    dropLvl ? dropLvl.x.toFixed(2) + ',' + dropLvl.z.toFixed(2) : 'no-drop');
}

console.log('\n== 7. open 未落地 → {ok:false} ==');
{
  const s0 = L.create(rngConst(0.5));
  const before = L.getState(s0);
  check('idle 时 open() → {ok:false}，状态不变',
    eq(L.open(s0), { ok: false }) && eq(L.getState(s0), before));

  L.update(s0, 25, { heightAt });
  check('飞行中（未投箱）open() → {ok:false}',
    eq(L.open(s0), { ok: false }) && s0.phase === 'flying' && near(s0.plane.progress, 0));

  L.update(s0, 3.6, { heightAt });
  check('刚投箱（伞降中）open() → {ok:false}，箱子仍在',
    s0.phase === 'flying' && !!s0.crate && eq(L.open(s0), { ok: false }) && !!s0.crate && s0.phase === 'flying');

  const corrupt = L.create();
  corrupt.phase = 'landed';
  corrupt.crate = null;
  check('损坏状态（landed 但无 crate）open() → {ok:false}', eq(L.open(corrupt), { ok: false }));
  check('open(null) / open({}) → {ok:false}', eq(L.open(null), { ok: false }) && eq(L.open({}), { ok: false }));
}

console.log('\n== 8. 开箱奖励：木 / 菜 / 鱼 + label + 权重边界 + timer 重置 ==');
{
  const w = landedWith(L, heightAt, [0.1, 0.5]);
  check('开箱前置：落地成功（事件 plane-start,drop,crate-landed）', w.ok && w.state.phase === 'landed');
  const resW = L.open(w.state);
  check('open 木头 → {ok:true, reward:{type:"wood", n:3, label:"木头 ×3"}}',
    eq(resW, { ok: true, reward: { type: 'wood', n: 3, label: '木头 ×3' } }), JSON.stringify(resW));
  check('木头奖励不带 id 字段', resW.ok && !('id' in resW.reward));
  check('open 后 phase=idle、crate=null、cratePos=null、dir/plane 清空',
    w.state.phase === 'idle' && w.state.crate === null && L.cratePos(w.state) === null &&
    w.state.dir === null && w.state.plane === null);
  check('open 后 timer 重置为 90（rng=0.5 → 70 + 0.5*40）', near(w.state.timer, 90));
  check('open 后 getState = {phase:"idle", timer:90, crate:null, plane:null}',
    eq(L.getState(w.state), { phase: 'idle', timer: 90, crate: null, plane: null }));
  check('同一个箱子不能再开第二次', eq(L.open(w.state), { ok: false }) && w.state.phase === 'idle');
  check('open 后 89s 还没来下一趟（timer 重新计时）',
    eq(L.update(w.state, 89, { heightAt }), []) && w.state.phase === 'idle' && near(w.state.timer, 1));
  check('满 90s 后下一趟准时起飞',
    typesOf(L.update(w.state, 1, { heightAt })) === 'plane-start' && w.state.phase === 'flying');
}
{
  const r = landedWith(L, heightAt, [0.5, 0.0, 0.25]);
  const res = L.open(r.state);
  check('open 菜 → {ok:true, reward:{type:"crop", id:"carrot", n:1, label:"胡萝卜 ×1"}}',
    eq(res, { ok: true, reward: { type: 'crop', id: 'carrot', n: 1, label: '胡萝卜 ×1' } }), JSON.stringify(res));
  check('菜奖励 id 来自 CozyLogic.CROPS、label 用中文名',
    res.ok && CROP_IDS.indexOf(res.reward.id) >= 0 && res.reward.label === CROP_NAMES[res.reward.id] + ' ×1');
  check('open 后 timer = 80（rng=0.25）', near(r.state.timer, 80));

  const r2 = landedWith(L, heightAt, [0.5, 0.4, 0.5]);
  check('菜索引 0.4 → 草莓 ×1',
    eq(L.open(r2.state), { ok: true, reward: { type: 'crop', id: 'strawberry', n: 1, label: '草莓 ×1' } }));
  const r3 = landedWith(L, heightAt, [0.5, 0.7, 0.5]);
  check('菜索引 0.7 → 南瓜 ×1',
    eq(L.open(r3.state), { ok: true, reward: { type: 'crop', id: 'pumpkin', n: 1, label: '南瓜 ×1' } }));
}
{
  const r = landedWith(L, heightAt, [0.85, 0.0, 0.5]);
  const res = L.open(r.state);
  check('open 鱼 → {ok:true, reward:{type:"fish", id:"sardine", n:1, label:"小沙丁 ×1"}}',
    eq(res, { ok: true, reward: { type: 'fish', id: 'sardine', n: 1, label: '小沙丁 ×1' } }), JSON.stringify(res));
  check('鱼奖励 id 来自 CozyLogic.FISH、label 用中文名',
    res.ok && FISH_IDS.indexOf(res.reward.id) >= 0 && res.reward.label === FISH_NAMES[res.reward.id] + ' ×1');
  check('open 后 timer = 90（rng=0.5）', near(r.state.timer, 90));

  const r2 = landedWith(L, heightAt, [0.85, 0.5, 0.5]);
  check('鱼权重 0.5 → 小丑鱼 ×1',
    eq(L.open(r2.state), { ok: true, reward: { type: 'fish', id: 'clown', n: 1, label: '小丑鱼 ×1' } }));
}

// 权重边界（类型 / 鱼 / 菜）
{
  function rewardType(v) {
    const r = landedWith(L, heightAt, [v, 0.0, 0.5]);
    const res = L.open(r.state);
    return res.ok ? res.reward.type : 'ERR';
  }
  check('类型权重边界 0.3499 → 木头', rewardType(0.3499) === 'wood');
  check('类型权重边界 0.35 → 菜', rewardType(0.35) === 'crop');
  check('类型权重边界 0.6999 → 菜', rewardType(0.6999) === 'crop');
  check('类型权重边界 0.70 → 鱼', rewardType(0.70) === 'fish');
  check('类型权重边界 1 → 鱼（不越界）', rewardType(1) === 'fish');

  function fishIdFor(v) {
    const r = landedWith(L, heightAt, [0.85, v, 0.5]);
    const res = L.open(r.state);
    return res.ok && res.reward.type === 'fish' ? res.reward.id : 'ERR';
  }
  check('鱼权重边界 0 → 小沙丁', fishIdFor(0) === 'sardine');
  check('鱼权重边界 0.4599 → 小沙丁', fishIdFor(0.4599) === 'sardine');
  check('鱼权重边界 0.46 → 小丑鱼', fishIdFor(0.46) === 'clown');
  check('鱼权重边界 0.7599 → 小丑鱼', fishIdFor(0.7599) === 'clown');
  check('鱼权重边界 0.76 → 河豚', fishIdFor(0.76) === 'puffer');
  check('鱼权重边界 0.9299 → 河豚', fishIdFor(0.9299) === 'puffer');
  check('鱼权重边界 0.93 → 月光鱼', fishIdFor(0.93) === 'moonfish');
  check('鱼权重边界 0.9999 → 月光鱼', fishIdFor(0.9999) === 'moonfish');
  check('鱼权重边界 1 → 月光鱼（不越界）', fishIdFor(1) === 'moonfish');

  function cropIdFor(v) {
    const r = landedWith(L, heightAt, [0.5, v, 0.5]);
    const res = L.open(r.state);
    return res.ok && res.reward.type === 'crop' ? res.reward.id : 'ERR';
  }
  check('菜索引边界 0 → 胡萝卜', cropIdFor(0) === 'carrot');
  check('菜索引边界 0.3333 → 胡萝卜', cropIdFor(0.3333) === 'carrot');
  check('菜索引边界 0.3334 → 草莓', cropIdFor(0.3334) === 'strawberry');
  check('菜索引边界 0.6666 → 草莓', cropIdFor(0.6666) === 'strawberry');
  check('菜索引边界 0.6667 → 南瓜', cropIdFor(0.6667) === 'pumpkin');
  check('菜索引边界 1 → 南瓜（不越界）', cropIdFor(1) === 'pumpkin');

  const rMin = landedWith(L, heightAt, [0.0, 0.0]);
  L.open(rMin.state);
  check('timer 下限：rng=0 → 70s', rMin.state.timer === L.INTERVAL_MIN && rMin.state.timer === 70);
  const rMax = landedWith(L, heightAt, [0.0, 1.0]);
  L.open(rMax.state);
  check('timer 上限：rng=1 → 110s', rMax.state.timer === L.INTERVAL_MAX && rMax.state.timer === 110);
}

console.log('\n== 9. 奖励权重抽样（6000 次完整空投循环） ==');
{
  const rnd = mulberry32(20261222);
  const stD = L.create(rnd);
  const trials = 6000;
  const tCount = { wood: 0, crop: 0, fish: 0 };
  const cCount = { carrot: 0, strawberry: 0, pumpkin: 0 };
  const fCount = { sardine: 0, clown: 0, puffer: 0, moonfish: 0 };
  let bad = 0, badCrop = 0, badFish = 0, badLabel = 0, badWood = 0;
  for (let i = 0; i < trials; i++) {
    const ev = L.update(stD, 300, { heightAt });
    if (typesOf(ev) !== 'plane-start,drop,crate-landed') bad++;
    const res = L.open(stD);
    if (!res || !res.ok || !res.reward) { bad++; continue; }
    const rw = res.reward;
    if (rw.type === 'wood') {
      tCount.wood++;
      if (rw.n !== 3 || rw.label !== '木头 ×3' || 'id' in rw) badWood++;
    } else if (rw.type === 'crop') {
      tCount.crop++;
      if (!Object.prototype.hasOwnProperty.call(cCount, rw.id)) { badCrop++; continue; }
      cCount[rw.id]++;
      if (rw.n !== 1 || rw.label !== CROP_NAMES[rw.id] + ' ×1') badLabel++;
    } else if (rw.type === 'fish') {
      tCount.fish++;
      if (!Object.prototype.hasOwnProperty.call(fCount, rw.id)) { badFish++; continue; }
      fCount[rw.id]++;
      if (rw.n !== 1 || rw.label !== FISH_NAMES[rw.id] + ' ×1') badLabel++;
    } else {
      bad++;
    }
  }
  check('6000 次循环：事件顺序与开箱全部成功、奖励字段齐全', bad === 0, 'bad=' + bad);
  check('奖励 id 只来自 CROPS / FISH（鱼奖励只出 FISH 中的 id）', badCrop === 0 && badFish === 0);
  check('奖励 label 与 CROPS / FISH 名称表一致（木头 ×3）', badLabel === 0 && badWood === 0);

  const wf = tCount.wood / trials, cf = tCount.crop / trials, ff = tCount.fish / trials;
  check('奖励类型频率：木头 ≈35%', Math.abs(wf - 0.35) < 0.03, (wf * 100).toFixed(1) + '%');
  check('奖励类型频率：菜 ≈35%', Math.abs(cf - 0.35) < 0.03, (cf * 100).toFixed(1) + '%');
  check('奖励类型频率：鱼 ≈30%', Math.abs(ff - 0.30) < 0.03, (ff * 100).toFixed(1) + '%');

  check('四种鱼都出现过', FISH_IDS.every((id) => fCount[id] > 0), JSON.stringify(fCount));
  check('三种菜都出现过', CROP_IDS.every((id) => cCount[id] > 0), JSON.stringify(cCount));
  const fTot = tCount.fish;
  check('鱼内部权重：小沙丁 ≈46%', Math.abs(fCount.sardine / fTot - 0.46) < 0.05,
    (fCount.sardine / fTot * 100).toFixed(1) + '%');
  check('鱼内部权重：小丑鱼 ≈30%', Math.abs(fCount.clown / fTot - 0.30) < 0.05,
    (fCount.clown / fTot * 100).toFixed(1) + '%');
  check('鱼内部权重：河豚 ≈17%', Math.abs(fCount.puffer / fTot - 0.17) < 0.04,
    (fCount.puffer / fTot * 100).toFixed(1) + '%');
  check('鱼内部权重：月光鱼 ≈7% 且最少',
    Math.abs(fCount.moonfish / fTot - 0.07) < 0.03 && fCount.moonfish < fCount.puffer,
    (fCount.moonfish / fTot * 100).toFixed(1) + '%');
}

console.log('\n== 10. forceSpawn：忽略 timer 立刻起飞；flying 中不重复 ==');
{
  const s = L.create(rngConst(0.5));
  L.update(s, 24.9, { heightAt });
  check('前置：timer 还剩 0.1s、仍 idle', s.phase === 'idle' && near(s.timer, 0.1));
  check('forceSpawn 忽略 timer → 返回 true、进入 flying、timer 清零',
    L.forceSpawn(s, { heightAt }) === true && s.phase === 'flying' && s.timer === 0 &&
    near(L.getState(s).plane.progress, 0) && near(L.getState(s).plane.x, 33.5));
  check('flying 中再 forceSpawn → false，不重新起飞',
    L.forceSpawn(s, { heightAt }) === false && near(L.getState(s).plane.progress, 0));
  check('forceSpawn 后再 update(1) 不推 plane-start',
    eq(L.update(s, 1, { heightAt }), []) && near(L.getState(s).plane.progress, 1 / 6.5));
  const prog = L.getState(s).plane.progress;
  check('进度推进后 forceSpawn 仍返回 false 且不重置进度',
    L.forceSpawn(s, { heightAt }) === false && near(L.getState(s).plane.progress, prog));
  const ev = L.update(s, 10, { heightAt });
  const drop = findEvent(ev, 'drop');
  check('forceSpawn 起飞的这趟：update(10) 推 drop + crate-landed 并落地',
    typesOf(ev) === 'drop,crate-landed' && s.phase === 'landed' && !!drop && spotIssue(drop.x, drop.z) === null);
  const oldPos = L.cratePos(s);

  check('landed 时 forceSpawn → true（允许强制再来一趟，旧箱子清掉）',
    L.forceSpawn(s, { heightAt }) === true && s.phase === 'flying' && s.crate === null &&
    L.cratePos(s) === null && L.getState(s).crate === null);
  const ev2 = L.update(s, 10, { heightAt });
  const drop2 = findEvent(ev2, 'drop');
  check('强制再来一趟也能正常投箱落地，且落点合法',
    typesOf(ev2) === 'drop,crate-landed' && s.phase === 'landed' && !!drop2 && spotIssue(drop2.x, drop2.z) === null);
  check('新落点与旧落点都是合法点（不是沿用旧 crate）', !!oldPos && !!L.cratePos(s));

  const s2 = L.create(rngConst(0.5));
  check('forceSpawn 不传 ctx 也能起飞（航线不需要 ctx）',
    L.forceSpawn(s2) === true && s2.phase === 'flying' && near(s2.plane.x, 33.5));
  const ev3 = L.update(s2, 10, { heightAt });
  check('forceSpawn 不传 ctx → 后续 update 传 ctx 仍能落地', typesOf(ev3) === 'drop,crate-landed' && s2.phase === 'landed');
  check('forceSpawn(null) → false', L.forceSpawn(null) === false);
}

console.log('\n== 11. getState / cratePos 形状与副本 ==');
{
  const s = L.create(rngConst(0.5));
  check('idle：getState 键 = crate,phase,plane,timer',
    keysOf(L.getState(s)) === 'crate,phase,plane,timer');

  L.update(s, 25, { heightAt });
  const gsFly = L.getState(s);
  check('flying（未投箱）：plane 键 = progress,x,y,z、数值有限、crate=null',
    !!gsFly.plane && keysOf(gsFly.plane) === 'progress,x,y,z' &&
    ['x', 'y', 'z', 'progress'].every((k) => Number.isFinite(gsFly.plane[k])) &&
    gsFly.crate === null && gsFly.phase === 'flying' && gsFly.timer === 0);
  const gsCopy = L.getState(s);
  gsCopy.plane.x = 999;
  gsCopy.crate = 'hack';
  check('getState 返回副本：改返回值不影响内部状态',
    L.getState(s).plane.x !== 999 && L.getState(s).crate === null);

  L.update(s, 3.6, { heightAt });
  const gsFall = L.getState(s);
  check('伞降中：phase=flying、crate=null、cratePos=null、plane 仍在',
    gsFall.phase === 'flying' && gsFall.crate === null && L.cratePos(s) === null && !!gsFall.plane);

  L.update(s, 5, { heightAt });
  const gsLand = L.getState(s);
  const cp = L.cratePos(s);
  check('landed：getState 键 = crate,phase,plane,timer，plane=null，crate=cratePos',
    keysOf(gsLand) === 'crate,phase,plane,timer' && gsLand.phase === 'landed' &&
    gsLand.plane === null && gsLand.timer === 0 && eq(gsLand.crate, cp));
  check('cratePos 键 = x,y,z 且数值有限', keysOf(cp) === 'x,y,z' &&
    ['x', 'y', 'z'].every((k) => Number.isFinite(cp[k])) && near(cp.y, 0, 1e-9));
  const cpCopy = L.cratePos(s);
  cpCopy.x = 999;
  check('cratePos 返回副本：改返回值不影响内部状态', L.cratePos(s).x !== 999);
  const gsCopy2 = L.getState(s);
  gsCopy2.crate.x = 999;
  check('getState 的 crate 也是副本', L.cratePos(s).x !== 999);
  check('cratePos({phase:"idle"}) = null', L.cratePos({ phase: 'idle' }) === null);
  check('getState({phase:"weird"}) 安全返回 idle 形状',
    eq(L.getState({ phase: 'weird' }), { phase: 'idle', timer: 0, crate: null, plane: null }));

  // 序列化：飞了一半的状态也能 JSON 往返并继续飞完（rng 丢后自动用 Math.random）
  const sMid = L.create(rngConst(0.5));
  L.update(sMid, 25, { heightAt });
  const midJson = JSON.stringify(sMid);
  const midBack = JSON.parse(midJson);
  check('飞行中状态可 JSON 序列化：含 phase/plane/dir、不含函数或 _rng',
    midBack.phase === 'flying' && !!midBack.plane && !!midBack.dir &&
    midJson.indexOf('_rng') < 0 && midJson.indexOf('function') < 0);
  const evBack = L.update(midBack, 10, { heightAt });
  const dropBack = findEvent(evBack, 'drop');
  check('JSON 恢复后能继续飞完并落地（落点仍合法）',
    typesOf(evBack) === 'drop,crate-landed' && midBack.phase === 'landed' &&
    !!dropBack && spotIssue(dropBack.x, dropBack.z) === null);
}

console.log('\n== 12. 视觉层：无 THREE / scene 时安全返回 null ==');
{
  check('SF.createAirdrop 是函数', typeof SF.createAirdrop === 'function');
  check('vm 里确实没有 THREE', typeof ctx.THREE === 'undefined');
  check('无 THREE 时 createAirdrop() 返回 null 不抛错', SF.createAirdrop() === null);
  check('无 THREE 时传 scene/world/level 也返回 null 不抛错',
    SF.createAirdrop({ add: function () {} }, {}, FREE) === null);
  check('scene 非法（null / 缺 add）返回 null',
    SF.createAirdrop(null, null, FREE) === null && SF.createAirdrop({}, null, FREE) === null);
}

console.log('\n== 13. 没有 cozy.js 时的兜底数据 ==');
{
  const ctx2 = loadCtx(['config.js', 'airdrop.js']);
  const SF2 = ctx2.SF;
  const L2 = SF2.AirdropLogic;
  const FREE2 = SF2.FREE;
  const hf2 = vm.runInContext('(function (x, z) { return SF.terrainHeight(SF.FREE, x, z); })', ctx2);
  const GARDEN2 = [{ x: -3.95, z: 3.15 }, { x: -2.95, z: 3.15 }, { x: -3.95, z: 4.15 }, { x: -2.95, z: 4.15 }];

  check('不加载 cozy.js：CozyLogic 不存在，但 AirdropLogic 可独立工作',
    !!L2 && typeof L2.update === 'function' && typeof SF2.CozyLogic === 'undefined');

  const w2 = rewardOf(L2, hf2, [0.0, 0.5]);
  check('兜底：木头奖励（不依赖 CozyLogic）',
    w2.landed && eq(w2.res, { ok: true, reward: { type: 'wood', n: 3, label: '木头 ×3' } }), JSON.stringify(w2.res));
  const c2 = rewardOf(L2, hf2, [0.5, 0.7, 0.5]);
  check('兜底：菜奖励用内置 3 种（0.7 → 南瓜 ×1）',
    c2.landed && eq(c2.res, { ok: true, reward: { type: 'crop', id: 'pumpkin', n: 1, label: '南瓜 ×1' } }),
    JSON.stringify(c2.res));
  const f2 = rewardOf(L2, hf2, [0.85, 0.93, 0.5]);
  check('兜底：鱼奖励按内置 46/30/17/7 权重（0.93 → 月光鱼 ×1）',
    f2.landed && eq(f2.res, { ok: true, reward: { type: 'fish', id: 'moonfish', n: 1, label: '月光鱼 ×1' } }),
    JSON.stringify(f2.res));
  const f3 = rewardOf(L2, hf2, [0.85, 0.46, 0.5]);
  check('兜底：鱼权重 0.46 → 小丑鱼', f3.landed && f3.reward && f3.reward.id === 'clown');
  const f4 = rewardOf(L2, hf2, [0.85, 0.76, 0.5]);
  check('兜底：鱼权重 0.76 → 河豚', f4.landed && f4.reward && f4.reward.id === 'puffer');

  // 兜底菜地避让：40 次都打在内置菜地中心 → 兜底仍落合法点
  const rng2 = rngForPoint(GARDEN_CENTER, L2);
  const r2 = flightWith(L2, hf2, rng2);
  const why2 = r2.drop ? spotIssue(r2.drop.x, r2.drop.z, hf2, L2, FREE2, GARDEN2) : 'no-drop';
  check('兜底：菜地避让仍生效（40 次都落菜地 → 兜底合法）', why2 === null,
    why2 || 'x=' + r2.drop.x.toFixed(2) + ',z=' + r2.drop.z.toFixed(2));
  check('兜底：菜地用例走满 40 次尝试 + 兜底选点', rng2.calls() === 5 + L2.DROP_TRIES * 2 + 1, 'calls=' + rng2.calls());
}

console.log('\n结果: ' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) process.exit(1);
