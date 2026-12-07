/* 卡牌战斗 · formation.js 单测（零依赖）
   运行：node games/cardfight/test-formation.js

   formation.js 是 (function (global) { ... })(window)，结果挂在 window.CF。
   所以先用一个内存 localStorage stub 顶到 global.window 上，再 require，
   然后测 window.CF。每个用例开头 fresh() 重建 store，避免用例间顺序依赖。 */

const FORM_KEY = 'cf.formation.v1';
const PROG_KEY = 'cf.progress.v1';
// formation.js 内部的透视锚点，没导出（FAR_Y / NEAR_Y），测试里按源码常量写
const FAR_Y = 445;
const NEAR_Y = 637;
const MIRROR_X = 640; // 舞台中线：敌方站位是玩家关于 x=640 的镜像
const EPS = 1e-9;

function makeStore(seed) {
  const data = Object.create(null);
  Object.keys(seed || {}).forEach(function (k) { data[k] = String(seed[k]); });
  const writes = [];
  return {
    writes: writes,
    getItem: function (k) {
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
    },
    setItem: function (k, v) { data[k] = String(v); writes.push(k); },
    removeItem: function (k) { delete data[k]; },
    clear: function () { Object.keys(data).forEach(function (k) { delete data[k]; }); },
  };
}

global.window = { localStorage: makeStore() };
require('./formation.js');
const CF = global.window.CF;

let pass = 0;
let fail = 0;

function check(name, cond) {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.error('FAIL', name);
  }
}

// 每个用例开始前换一个新的 store（可带初始存档），用例之间互不影响
function fresh(seed) {
  const store = makeStore(seed);
  global.window.localStorage = store;
  return store;
}

function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function near(a, b) { return Math.abs(a - b) <= EPS; }
function f(hero, slot) { return { hero: hero, slot: slot }; }

const DEFAULT_FORMATION = [f('dajian', 2), f('aurora', 3), f('yueguang', 5)];
function defaultJson() { return JSON.stringify(DEFAULT_FORMATION); }

/* ================= 1. 站位几何 computeSlots ================= */
const slotW = { 1: CF.widthOf('dajian'), 3: CF.widthOf('aurora'), 4: CF.widthOf('yueguang') };
const P = CF.computeSlots('player', slotW);
const E = CF.computeSlots('enemy', slotW);

check('computeSlots 输出 1~5 号位', [1, 2, 3, 4, 5].every(function (k) { return P[k] && E[k]; }));

// 玩家：1 号 left 直接用锚点；3 号 = 锚点 + BACK_FWD（3/4/5 整列往对面挪半个圈）
check('玩家 1 号 left = 524（定稿锚点）', near(P[1].left, 524));
check('玩家 1 号 left 取自 ANCHOR.player[1]', P[1].left === CF.ANCHOR.player[1].left);
check('玩家 3 号 left = ANCHOR.player[3].left + BACK_FWD', near(P[3].left, CF.ANCHOR.player[3].left + CF.BACK_FWD));
check('玩家 3 号 left = 394（定稿锚点）', near(P[3].left, 394));
check('玩家 3 号 bottom = 275（定稿锚点）', near(P[3].bottom, 275));
check('玩家 3 号 bottom 取自 ANCHOR.player[3].bottom', near(P[3].bottom, CF.ANCHOR.player[3].bottom));

// 敌方：关于 x=640 镜像
check('敌方 1 号 left = 756（定稿锚点）', near(E[1].left, 756));
check('敌方 3 号 left = 886（定稿锚点）', near(E[3].left, 886));
check('敌方 3 号 left = ANCHOR.enemy[3].left - BACK_FWD', near(E[3].left, CF.ANCHOR.enemy[3].left - CF.BACK_FWD));
check('敌方 1 号是玩家 1 号关于 x=640 的镜像', near(P[1].left + E[1].left, 2 * MIRROR_X));
check('敌方 3 号是玩家 3 号关于 x=640 的镜像', near(P[3].left + E[3].left, 2 * MIRROR_X));
check('敌我同一号位 bottom 相同（只镜像 X）', [1, 2, 3, 4, 5].every(function (k) {
  return near(P[k].bottom, E[k].bottom);
}));

// 2 号在 1 号的切面上；4 接 3、5 接 4，整列向对方方向退
check('玩家 2 号在 1 号左切面（更靠左）', P[2].left < P[1].left);
check('敌方 2 号在 1 号右切面（更靠右）', E[2].left > E[1].left);
check('玩家 3→4→5 向对面退（越来越左）', P[4].left < P[3].left && P[5].left < P[4].left);
check('敌方 3→4→5 向对面退（越来越右）', E[4].left > E[3].left && E[5].left > E[4].left);

// Y 轴：3→4 一格 STEP_Y*Y_FAR，4→5 一格 STEP_Y*Y_NEAR；1 = 3 下方 0.75 格、2 = 4 下方 0.75 格
check('3→4 的身位 = STEP_Y * Y_FAR', near(P[3].bottom - P[4].bottom, CF.STEP_Y * CF.Y_FAR));
check('4→5 的身位 = STEP_Y * Y_NEAR', near(P[4].bottom - P[5].bottom, CF.STEP_Y * CF.Y_NEAR));
check('1 号在 3 号下方 0.75 格', near(P[3].bottom - P[1].bottom, CF.STEP_Y * CF.Y_FAR * CF.STAGGER));
check('2 号在 4 号下方 0.75 格', near(P[4].bottom - P[2].bottom, CF.STEP_Y * CF.Y_NEAR * CF.STAGGER));
check('越靠后排 bottom 越高（3 最高）', P[3].bottom > P[4].bottom && P[4].bottom > P[5].bottom);

// slotW 决定 2/4/5 的横向步进（单位越宽，横向挪得越多）
const wide = CF.computeSlots('player', { 1: 200, 3: 200, 4: 200 });
check('slotW 变宽时 2 号更靠左', wide[2].left < P[2].left);
check('slotW 变宽时 4 号更靠左', wide[4].left < P[4].left);
check('锚点 1/3 号位不随 slotW 变', near(wide[1].left, P[1].left) && near(wide[3].left, P[3].left));

/* ================= 2. 尺寸与透视 widthOf / depthScale ================= */
check('widthOf(dajian) = BODY_H * ART_W.dajian', CF.widthOf('dajian') === CF.BODY_H * CF.ART_W.dajian);
check('widthOf(aurora) = BODY_H * ART_W.aurora', CF.widthOf('aurora') === CF.BODY_H * CF.ART_W.aurora);
check('widthOf 未知立绘回退 0.72 身位', CF.widthOf('__no_such_art__') === CF.BODY_H * 0.72);

check('depthScale(FAR_Y) = DEPTH_FAR', CF.depthScale(FAR_Y) === CF.DEPTH_FAR);
check('depthScale(NEAR_Y) = DEPTH_NEAR', CF.depthScale(NEAR_Y) === CF.DEPTH_NEAR);
check('depthT(FAR_Y) = 0', CF.depthT(FAR_Y) === 0);
check('depthT(NEAR_Y) = 1', CF.depthT(NEAR_Y) === 1);
check('depthScale 在远端之外钳到 DEPTH_FAR', CF.depthScale(FAR_Y - 200) === CF.DEPTH_FAR);
check('depthScale 在近端之外钳到 DEPTH_NEAR', CF.depthScale(NEAR_Y + 200) === CF.DEPTH_NEAR);
check('depthScale 单调：远 < 中 < 近', CF.depthScale(FAR_Y) < CF.depthScale((FAR_Y + NEAR_Y) / 2)
  && CF.depthScale((FAR_Y + NEAR_Y) / 2) < CF.depthScale(NEAR_Y));

/* ================= 3. loadFormation ================= */
fresh();
check('无存档 → 默认阵容（紫垣2 / 极光3 / 银翎5）', same(CF.loadFormation(), DEFAULT_FORMATION));
check('默认阵容名字是紫垣 / 极光 / 银翎', CF.loadFormation().map(function (it) {
  return CF.HEROES[it.hero].name;
}).join('') === '紫垣极光银翎');
check('defaultFormation() 与默认阵容一致', same(CF.defaultFormation(), DEFAULT_FORMATION));

fresh({ [FORM_KEY]: '{这不是 json' });
check('坏 JSON → 默认阵容', same(CF.loadFormation(), DEFAULT_FORMATION));

fresh({ [FORM_KEY]: 'null' });
check('JSON null → 默认阵容', same(CF.loadFormation(), DEFAULT_FORMATION));

fresh({ [FORM_KEY]: '"只是一段字符串"' });
check('非数组 JSON → 默认阵容', same(CF.loadFormation(), DEFAULT_FORMATION));

fresh({ [FORM_KEY]: '[]' });
check('空数组 → 默认阵容', same(CF.loadFormation(), DEFAULT_FORMATION));

fresh({ [FORM_KEY]: JSON.stringify([f('dajian', 2), f('dajian', 4)]) });
check('重复英雄只留第一个', same(CF.loadFormation(), [f('dajian', 2)]));

fresh({ [FORM_KEY]: JSON.stringify([f('aurora', 2), f('yueguang', 2)]) });
check('重复号位只留第一个', same(CF.loadFormation(), [f('aurora', 2)]));

fresh({ [FORM_KEY]: JSON.stringify([f('dajian', 0), f('aurora', 3)]) });
check('0 号位非法被过滤', same(CF.loadFormation(), [f('aurora', 3)]));

fresh({ [FORM_KEY]: JSON.stringify([f('dajian', 6), f('aurora', 3)]) });
check('6 号位越界被过滤', same(CF.loadFormation(), [f('aurora', 3)]));

fresh({ [FORM_KEY]: JSON.stringify([f('dajian', 'x'), f('aurora', 3)]) });
check('非数字号位被过滤', same(CF.loadFormation(), [f('aurora', 3)]));

fresh({ [FORM_KEY]: JSON.stringify([f('nope', 2), f('aurora', 3)]) });
check('未知英雄被过滤', same(CF.loadFormation(), [f('aurora', 3)]));

fresh({ [FORM_KEY]: JSON.stringify([null, f('aurora', 3)]) });
check('空项 null 被跳过', same(CF.loadFormation(), [f('aurora', 3)]));

fresh({ [FORM_KEY]: JSON.stringify([f('chixing', 2)]) });
check('旧 id chixing 并回 yueguang', same(CF.loadFormation(), [f('yueguang', 2)]));

fresh({ [FORM_KEY]: JSON.stringify([f('chixing', 2), f('yueguang', 4)]) });
check('chixing 与 yueguang 算同一英雄，后者被过滤', same(CF.loadFormation(), [f('yueguang', 2)]));

fresh({ [FORM_KEY]: JSON.stringify([f('dajian', 1), f('aurora', 2), f('yueguang', 3), f('dajian', 4), f('aurora', 5)]) });
const capped = CF.loadFormation();
check('超过 HERO_ORDER.length 只保留 3 个', capped.length === 3 && capped.length === CF.HERO_ORDER.length);
check('只保留前 3 个合法项', same(capped, [f('dajian', 1), f('aurora', 2), f('yueguang', 3)]));

fresh({ [FORM_KEY]: JSON.stringify([f('dajian', 4)]) });
check('单个合法项原样读回', same(CF.loadFormation(), [f('dajian', 4)]));

/* ================= 4. saveFormation ================= */
let store = fresh();
check('保存合法项返回 true', CF.saveFormation([f('dajian', 2), f('nope', 3), f('aurora', 9), f('aurora', 3)]) === true);
check('非法项被过滤后写入 store', store.getItem(FORM_KEY) === JSON.stringify([f('dajian', 2), f('aurora', 3)]));
check('写入后 loadFormation 能读回', same(CF.loadFormation(), [f('dajian', 2), f('aurora', 3)]));
check('内容不变时返回 false', CF.saveFormation([f('dajian', 2), f('aurora', 3)]) === false);
check('内容不变时不重复写 store', store.writes.filter(function (k) { return k === FORM_KEY; }).length === 1);

store = fresh();
check('保存空列表 → 落回默认阵容并写入', CF.saveFormation([]) === true && store.getItem(FORM_KEY) === defaultJson());

fresh();
check('保存全非法项 → 落回默认阵容', CF.saveFormation([f('nope', 2), f('dajian', 9)]) === true
  && same(CF.loadFormation(), DEFAULT_FORMATION));

store = fresh();
check('saveFormation 也做 chixing 别名归一', CF.saveFormation([f('chixing', 2)]) === true
  && store.getItem(FORM_KEY) === JSON.stringify([f('yueguang', 2)]));

store = fresh();
CF.saveFormation([f('dajian', 2), f('aurora', 3)]);
check('顺序不同算内容变化，返回 true', CF.saveFormation([f('aurora', 3), f('dajian', 2)]) === true);
check('顺序按写入的来', same(CF.loadFormation(), [f('aurora', 3), f('dajian', 2)]));

store = fresh();
store.setItem(FORM_KEY, defaultJson());
check('store 里已是默认阵容时保存默认返回 false', CF.saveFormation(DEFAULT_FORMATION) === false);
check('返回 false 时 store 未被重写', store.writes.filter(function (k) { return k === FORM_KEY; }).length === 1);

/* ================= 5. 进度存档 ================= */
fresh();
check('进度默认 {cleared: []}', same(CF.loadProgress(), { cleared: [] }));
check('默认下一关是 1', CF.nextUncleared() === 1);
check('第 1 关默认解锁', CF.isUnlocked(1) === true);
check('第 2 关默认没解锁', CF.isUnlocked(2) === false);
check('默认 isCleared(1) 为假', CF.isCleared(1) === false);

store = fresh();
CF.markCleared(3);
check('markCleared(3) 后 isCleared(3) 为真', CF.isCleared(3) === true);
check('markCleared(3) 后 isUnlocked(3) 为真', CF.isUnlocked(3) === true);
check('markCleared(3) 后 isUnlocked(4) 为真', CF.isUnlocked(4) === true);
check('markCleared(3) 后 isUnlocked(5) 仍为假', CF.isUnlocked(5) === false);
check('markCleared(3) 后 nextUncleared 是 1', CF.nextUncleared() === 1);
check('markCleared(3) 写进了进度存档', same(JSON.parse(store.getItem(PROG_KEY)), { cleared: [3] }));

CF.markCleared(1);
CF.markCleared(2);
check('清掉 1/2/3 后 nextUncleared 是 4', CF.nextUncleared() === 4);
check('cleared 升序排列', same(CF.loadProgress(), { cleared: [1, 2, 3] }));

store = fresh();
CF.markCleared(3);
CF.markCleared(3);
check('重复 markCleared 不重复记也不重复写', CF.loadProgress().cleared.length === 1
  && store.writes.filter(function (k) { return k === PROG_KEY; }).length === 1);

store = fresh();
store.setItem(PROG_KEY, JSON.stringify({ cleared: [1] }));
CF.markCleared(3);
check('markCleared 不清掉已有进度', same(CF.loadProgress(), { cleared: [1, 3] }));

store = fresh({ [PROG_KEY]: JSON.stringify({ cleared: [0, 1, 3, 21, -5, 20, 999] }) });
check('读档清理 1..20 之外的值', same(CF.loadProgress(), { cleared: [1, 3, 20] }));

fresh({ [PROG_KEY]: 'not-json' });
check('进度坏 JSON → 默认', same(CF.loadProgress(), { cleared: [] }));

fresh({ [PROG_KEY]: JSON.stringify({ nope: 1 }) });
check('没有 cleared 数组 → 默认', same(CF.loadProgress(), { cleared: [] }));

fresh({ [PROG_KEY]: JSON.stringify({ cleared: 'x' }) });
check('cleared 不是数组 → 默认', same(CF.loadProgress(), { cleared: [] }));

fresh({ [PROG_KEY]: JSON.stringify({ cleared: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] }) });
check('全清后 nextUncleared 兜底 20', CF.nextUncleared() === 20);

console.log('RESULT pass=' + pass + ' fail=' + fail);
process.exitCode = fail ? 1 : 0;
