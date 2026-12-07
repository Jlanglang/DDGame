/* 卡牌战斗 · economy.js 单测（零依赖）
   运行：node games/cardfight/test-economy.js

   economy.js 是 (function (global) { ... })(window)，读 window.localStorage /
   window.HERO_DB / window.HERO_LIST，结果挂在 window.ECO。
   所以先造 window（内存 localStorage stub），把真实 heroes.js 挂上 HERO_DB/HERO_LIST，
   再 require economy.js，然后测 window.ECO。每个用例前 fresh() 重建 localStorage，
   用例之间不共享存档。等级/金币的期望值尽量从 HERO_DB / ECONOMY 常量推导，避免写死。 */

const GOLD_KEY = 'cf.gold.v1';
const LV_KEY = 'cf.heroLv.v1';
const START_GOLD = 500; // economy.js 的 START_GOLD，任务要求的初始金币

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
  };
}

global.window = { localStorage: makeStore() };
require('./heroes.js'); // 提供真实 HERO_DB / HERO_LIST（页面里也是先引 heroes.js）
require('./economy.js');

const W = global.window;
const ECO = W.ECO;
const HERO_DB = W.HERO_DB;
const HERO_LIST = W.HERO_LIST;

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

// 从真实英雄库推导的期望值
const INITIAL = HERO_LIST.filter(function (id) { return HERO_DB[id] && HERO_DB[id].unlockAt === 0; });
const INITIAL_MAX = Math.max.apply(null, INITIAL.map(function (id) { return HERO_DB[id].lv; }));
const TOP = INITIAL.reduce(function (a, b) { return HERO_DB[b].lv > HERO_DB[a].lv ? b : a; }, INITIAL[0]);
const LOCKED = HERO_LIST.filter(function (id) { return HERO_DB[id] && HERO_DB[id].unlockAt > 0; })[0];
const UNOPEN = HERO_LIST.filter(function (id) { return HERO_DB[id] && HERO_DB[id].unlockAt === undefined; })[0];

/* ================= 0. 依赖数据自检（heroes.js 挂载正确） ================= */
check('heroes.js 把 HERO_DB / HERO_LIST 挂到 window', !!HERO_DB && Array.isArray(HERO_LIST));
check('初始英雄（unlockAt === 0）至少 3 个', INITIAL.length >= 3);
check('初始英雄里有紫垣 dajian', INITIAL.indexOf('dajian') >= 0);
check('存在通关解锁英雄（unlockAt > 0）', !!LOCKED);
check('存在暂未开放英雄（没写 unlockAt）', !!UNOPEN);

/* ================= 1. gold() 初始值 / 读回 / 坏值回退 ================= */
fresh();
check('无存档初始金币 500', ECO.gold() === START_GOLD);
check('START_GOLD 常量是 500', ECO.START_GOLD === 500);

fresh({ [GOLD_KEY]: '999' });
check('有存档读回 999', ECO.gold() === 999);

fresh({ [GOLD_KEY]: '0' });
check('0 金币是合法值（不回退）', ECO.gold() === 0);

fresh({ [GOLD_KEY]: 'abc' });
check('非数字回退 500', ECO.gold() === 500);

fresh({ [GOLD_KEY]: '-5' });
check('负数回退 500', ECO.gold() === 500);

fresh({ [GOLD_KEY]: '' });
check('空串回退 500', ECO.gold() === 500);

fresh({ [GOLD_KEY]: '{bad json' });
check('坏 JSON 回退 500', ECO.gold() === 500);

fresh({ [GOLD_KEY]: '12.9' });
check('小数按整数截断（parseInt）', ECO.gold() === 12);

/* ================= 2. addGold() 累加 / 负数按 0 / 取整 / 写回 ================= */
let store = fresh();
check('addGold(100) 返回 600', ECO.addGold(100) === 600);
check('addGold 写回存档', store.getItem(GOLD_KEY) === '600');
check('addGold 后 gold() 读回 600', ECO.gold() === 600);

check('addGold(-50) 负数按 0，不扣金币', ECO.addGold(-50) === 600 && ECO.gold() === 600);
check('addGold(-50) 后存档仍是 600', store.getItem(GOLD_KEY) === '600');

check('addGold(10.6) 四舍五入 +11', ECO.addGold(10.6) === 611);
check('addGold(0.4) 四舍五入 +0', ECO.addGold(0.4) === 611);
check('连续 addGold 正常累加', ECO.addGold(89) === 700);
check('连续 addGold 后存档同步', store.getItem(GOLD_KEY) === '700');

/* ================= 3. stageReward() ================= */
check('stageReward(1) = 40 + 1*12 = 52', ECO.stageReward(1) === 52);
check('stageReward(0) = 40', ECO.stageReward(0) === 40);
check('stageReward(5) = 40 + 5*12 = 100', ECO.stageReward(5) === 100);
check('stageReward(20) = 40 + 20*12 = 280', ECO.stageReward(20) === 280);
check('stageReward 通式 = 40 + id*12', [0, 1, 3, 7, 20].every(function (id) {
  return ECO.stageReward(id) === 40 + id * 12;
}));

/* ================= 4. levelOf() ================= */
fresh();
check('无存档取 HERO_DB[id].lv', ECO.levelOf('dajian') === HERO_DB.dajian.lv);
check('无存档时所有初始英雄都取 HERO_DB 的 lv', INITIAL.every(function (id) {
  return ECO.levelOf(id) === HERO_DB[id].lv;
}));
check('未知 id 回退 1 级', ECO.levelOf('no_such_hero') === 1);

fresh({ [LV_KEY]: JSON.stringify({ dajian: 20 }) });
check('heroLv 存档覆盖值优先读取', ECO.levelOf('dajian') === 20);
check('没覆盖的英雄仍取 HERO_DB', ECO.levelOf('aurora') === HERO_DB.aurora.lv);

fresh({ [LV_KEY]: JSON.stringify({ dajian: 0 }) });
check('覆盖值 0 视为没覆盖，回退 HERO_DB', ECO.levelOf('dajian') === HERO_DB.dajian.lv);

/* ================= 5. cost() ================= */
fresh();
check('cost(dajian) = 30 + 初始等级*12', ECO.cost('dajian') === 30 + HERO_DB.dajian.lv * 12);
check('所有初始英雄 cost 都 = 30 + levelOf*12', INITIAL.every(function (id) {
  return ECO.cost(id) === 30 + ECO.levelOf(id) * 12;
}));

fresh({ [LV_KEY]: JSON.stringify({ dajian: 20 }) });
check('等级被存档覆盖后 cost 跟着变', ECO.cost('dajian') === 30 + 20 * 12);
check('未知 id 按 1 级算 cost = 42', ECO.cost('no_such_hero') === 42);

/* ================= 6. upgrade() ================= */
// 6.1 金币够 → 扣钱、+1 级、返回 {ok, lv, cost}
store = fresh();
const lv0 = ECO.levelOf('dajian');
const cost0 = ECO.cost('dajian');
const up = ECO.upgrade('dajian');
check('金币够 → 升级成功返回 {ok:true, lv, cost}', up.ok === true && up.lv === lv0 + 1 && up.cost === cost0);
check('升级扣掉正好 cost 的金币', ECO.gold() === START_GOLD - cost0);
check('升级后等级 +1 且已持久化', ECO.levelOf('dajian') === lv0 + 1);
check('升级后存档里是 {dajian: lv+1}', store.getItem(LV_KEY) === JSON.stringify({ dajian: lv0 + 1 }));
check('升级后金币写回存档', store.getItem(GOLD_KEY) === String(START_GOLD - cost0));
check('升级后 cost 按新等级变高', ECO.cost('dajian') === 30 + (lv0 + 1) * 12);

// 6.2 连续升级按当前等级累计扣钱
store = fresh();
const first = ECO.upgrade('dajian');
const second = ECO.upgrade('dajian');
check('连续升级等级逐次 +1', first.ok && second.ok && second.lv === first.lv + 1);
check('连续升级累计扣钱', ECO.gold() === START_GOLD - first.cost - second.cost);

// 6.3 金币刚好等于 cost → 可以升，花到 0；差 1 就失败
store = fresh({ [GOLD_KEY]: String(cost0) });
const exact = ECO.upgrade('dajian');
check('金币刚好够 → 升级成功并花到 0', exact.ok === true && exact.cost === cost0 && ECO.gold() === 0);

store = fresh({ [GOLD_KEY]: String(cost0 - 1) });
const short = ECO.upgrade('dajian');
check('差 1 金币 → 失败且 reason 写明还差 1', short.ok === false && short.reason === '金币不够（还差 1）');
check('差 1 金币时不扣钱不加级', ECO.gold() === cost0 - 1 && ECO.levelOf('dajian') === lv0);

// 6.4 金币不够 → {ok:false, reason}，不扣钱不加级
store = fresh({ [GOLD_KEY]: '10' });
const poor = ECO.upgrade('dajian');
check('金币不够 → 返回 ok:false 和 reason', poor.ok === false && typeof poor.reason === 'string');
check('失败 reason 写明还差多少', poor.reason === '金币不够（还差 ' + (cost0 - 10) + '）');
check('金币不够不扣钱不加级', ECO.gold() === 10 && ECO.levelOf('dajian') === lv0);
check('金币不够不写任何存档', store.writes.length === 0);

// 6.5 满级 → {ok:false, reason}
store = fresh({ [LV_KEY]: JSON.stringify({ dajian: ECO.MAX_LV }) });
const maxed = ECO.upgrade('dajian');
check('MAX_LV 常量是 30', ECO.MAX_LV === 30);
check('满级 → ok:false 且 reason 说明满级', maxed.ok === false && maxed.reason === '已经满级');
check('满级不扣钱不写存档', ECO.gold() === START_GOLD && store.writes.length === 0);

// 6.6 差一级到满级：能升到 30，再升就失败
store = fresh({ [LV_KEY]: JSON.stringify({ dajian: ECO.MAX_LV - 1 }) });
const last = ECO.upgrade('dajian');
check('29 级能升到 30 级', last.ok === true && last.lv === ECO.MAX_LV);
check('29→30 的 cost = 30 + 29*12', last.cost === 30 + (ECO.MAX_LV - 1) * 12);
check('升到满级后金币正确', ECO.gold() === START_GOLD - last.cost);
check('升到满级后再升失败', ECO.upgrade('dajian').ok === false);
check('满级失败后金币不变', ECO.gold() === START_GOLD - last.cost);

/* ================= 7. playerLevel() ================= */
fresh();
check('初始 playerLevel = 初始英雄里的最高等级', ECO.playerLevel() === INITIAL_MAX);
check('初始英雄最高等级取自 HERO_DB', INITIAL_MAX === Math.max.apply(null, INITIAL.map(function (id) {
  return HERO_DB[id].lv;
})));

fresh({ [LV_KEY]: JSON.stringify({ dajian: INITIAL_MAX + 5 }) });
check('heroLv 覆盖后 playerLevel 跟着变高', ECO.playerLevel() === INITIAL_MAX + 5);

fresh({ [LV_KEY]: JSON.stringify({ [LOCKED]: 45 }) });
check('未解锁英雄等级再高也不计入 playerLevel', ECO.playerLevel() === INITIAL_MAX);
check('未解锁英雄自己的 levelOf 仍是覆盖值', ECO.levelOf(LOCKED) === 45);

fresh({ [LV_KEY]: JSON.stringify({ [UNOPEN]: 45 }) });
check('没写 unlockAt 的英雄不计入 playerLevel', ECO.playerLevel() === INITIAL_MAX);

fresh({ [GOLD_KEY]: '99999' });
const beforeLevel = ECO.playerLevel();
const topDbLv = HERO_DB[TOP].lv;
const topUp = ECO.upgrade(TOP);
check('升级初始最高英雄成功', topUp.ok === true && topUp.lv === topDbLv + 1);
check('升级初始英雄后 playerLevel 跟着变高', ECO.playerLevel() === topUp.lv && ECO.playerLevel() > beforeLevel);

/* ================= 8. 坏 JSON 回退 ================= */
fresh({ [GOLD_KEY]: '{bad json' });
check('金币坏 JSON → 500', ECO.gold() === 500);

fresh({ [LV_KEY]: 'not-json' });
check('heroLv 坏 JSON → 回退 HERO_DB 等级', ECO.levelOf('dajian') === HERO_DB.dajian.lv);

fresh({ [LV_KEY]: 'null' });
check('heroLv 存档是 null → 回退 HERO_DB 等级', ECO.levelOf('dajian') === HERO_DB.dajian.lv);

fresh({ [LV_KEY]: '[]' });
check('heroLv 存档是数组 → 回退 HERO_DB 等级', ECO.levelOf('dajian') === HERO_DB.dajian.lv);

fresh({ [LV_KEY]: '"字符串"' });
check('heroLv 存档是字符串 → 回退 HERO_DB 等级', ECO.levelOf('dajian') === HERO_DB.dajian.lv);

fresh({ [GOLD_KEY]: 'oops', [LV_KEY]: 'oops' });
check('两个存档都坏 → gold=500 且等级回退', ECO.gold() === 500 && ECO.levelOf('dajian') === HERO_DB.dajian.lv);
check('坏存档下仍能正常升级', ECO.upgrade('dajian').ok === true);

/* ================= 9. localStorage 抛异常时的兜底 ================= */
global.window.localStorage = {
  getItem: function () { throw new Error('denied'); },
  setItem: function () { throw new Error('denied'); },
  removeItem: function () { throw new Error('denied'); },
};
check('localStorage 抛异常时 gold 回退 500', ECO.gold() === 500);
check('localStorage 抛异常时 levelOf 回退 HERO_DB', ECO.levelOf('dajian') === HERO_DB.dajian.lv);
check('localStorage 抛异常时 playerLevel 取 HERO_DB 初始最高', ECO.playerLevel() === INITIAL_MAX);

console.log('RESULT pass=' + pass + ' fail=' + fail);
process.exitCode = fail ? 1 : 0;
