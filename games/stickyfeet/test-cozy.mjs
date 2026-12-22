// test-cozy.mjs — 黏脚小岛 P2：SF.CozyLogic 纯逻辑自检（不依赖浏览器 / THREE / npm）
// 跑：node games/stickyfeet/test-cozy.mjs
// vm 里只加载 config.js + cozy.js（不放 THREE），验证纯逻辑（种菜 / 钓鱼 / 秘密基地 / 图鉴 / 存档）。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const ctx = vm.createContext({ console, Math, JSON });
vm.runInContext(fs.readFileSync(path.join(root, 'src', 'config.js'), 'utf8'), ctx, { filename: 'config.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'src', 'cozy.js'), 'utf8'), ctx, { filename: 'cozy.js' });
const SF = ctx.SF;
const L = SF.CozyLogic;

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
function rngConst(v) { return function () { return v; }; }
function rngSeq(list) {
  let i = 0;
  return function () { return list[Math.min(i++, list.length - 1)]; };
}
// 固定种子随机（用来验证权重分布，结果可复现）
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const CROP_IDS = ['carrot', 'strawberry', 'pumpkin'];
const FISH_IDS = ['sardine', 'clown', 'puffer', 'moonfish'];

console.log('\n== 1. 数据表：菜 / 鱼 / 菜地 / 基地 / 节奏 ==');
{
  check('CozyLogic 已挂到 SF，且不依赖 THREE', !!L && typeof L === 'object' && typeof ctx.THREE === 'undefined');
  ['create', 'update', 'gardenPeek', 'gardenUse', 'fishStart', 'fishAction', 'fishCancel', 'fishState',
    'baseInfo', 'baseBuild', 'collection', 'grant', 'serialize', 'debugGrow', 'debugBite'].forEach((fn) => {
    check('接口 ' + fn + ' 是函数', typeof L[fn] === 'function');
  });

  check('CROPS 3 种', Array.isArray(L.CROPS) && L.CROPS.length === 3);
  check('CROPS id = carrot,strawberry,pumpkin', eq(L.CROPS.map((c) => c.id), CROP_IDS));
  check('CROPS 中文名 胡萝卜/草莓/南瓜', eq(L.CROPS.map((c) => c.name), ['胡萝卜', '草莓', '南瓜']));
  check('CROPS grow = 16/24/32 秒', eq(L.CROPS.map((c) => c.grow), [16, 24, 32]));
  check('CROPS 颜色：橙 / 红 / 黄橙（数字色且互不相同）',
    L.CROPS.every((c) => typeof c.color === 'number') && new Set(L.CROPS.map((c) => c.color)).size === 3,
    L.CROPS.map((c) => '0x' + c.color.toString(16)).join(' / '));

  check('FISH 4 种', Array.isArray(L.FISH) && L.FISH.length === 4);
  check('FISH id = sardine,clown,puffer,moonfish', eq(L.FISH.map((f) => f.id), FISH_IDS));
  check('FISH 中文名 小沙丁/小丑鱼/河豚/月光鱼', eq(L.FISH.map((f) => f.name), ['小沙丁', '小丑鱼', '河豚', '月光鱼']));
  check('FISH 权重都为正数', L.FISH.every((f) => typeof f.weight === 'number' && f.weight > 0));
  const moon = L.FISH.find((f) => f.id === 'moonfish');
  check('月光鱼权重最低（严格小于其它）', L.FISH.filter((f) => f.id !== 'moonfish').every((f) => f.weight > moon.weight),
    'moonfish=' + moon.weight);
  check('FISH 权重合计 100', L.FISH.reduce((s, f) => s + f.weight, 0) === 100);
  check('FISH 颜色为数字且互不相同',
    L.FISH.every((f) => typeof f.color === 'number') && new Set(L.FISH.map((f) => f.color)).size === 4);

  check('GARDEN_PLOTS 4 个固定点', eq(L.GARDEN_PLOTS, [
    { x: -3.95, z: 3.15 }, { x: -2.95, z: 3.15 }, { x: -3.95, z: 4.15 }, { x: -2.95, z: 4.15 }
  ]));
  const gx = new Set(L.GARDEN_PLOTS.map((p) => p.x));
  const gz = new Set(L.GARDEN_PLOTS.map((p) => p.z));
  check('菜地 2×2，x/z 间距都是 1.0',
    gx.size === 2 && gz.size === 2 &&
    near(Math.abs([...gx][0] - [...gx][1]), 1.0) && near(Math.abs([...gz][0] - [...gz][1]), 1.0));
  check('4 块菜地都在自由岛主岛陆地（y=0）',
    SF.FREE ? L.GARDEN_PLOTS.every((p) => SF.terrainHeight(SF.FREE, p.x, p.z) === 0) : false);
  check('基地点 BASE_SPOT = (5.5,-5.2)，在高台 y=1.5',
    L.BASE_SPOT.x === 5.5 && L.BASE_SPOT.z === -5.2 &&
    (!SF.FREE || SF.terrainHeight(SF.FREE, 5.5, -5.2) === 1.5));

  check('BASE_STAGES 3 级', Array.isArray(L.BASE_STAGES) && L.BASE_STAGES.length === 3);
  check('① 搭个小木棚：wood 2 / crops 0 / fish 0',
    eq(L.BASE_STAGES[0], { label: '搭个小木棚', wood: 2, crops: 0, fish: 0 }));
  check('② 挂灯串、铺小毯：wood 2 / crops 2 / fish 0',
    eq(L.BASE_STAGES[1], { label: '挂灯串、铺小毯', wood: 2, crops: 2, fish: 0 }));
  check('③ 藏宝箱、插小旗：wood 2 / crops 3 / fish 1',
    eq(L.BASE_STAGES[2], { label: '藏宝箱、插小旗', wood: 2, crops: 3, fish: 1 }));

  check('咬钩窗口 = 1.15s', L.BITE_WINDOW === 1.15);
  check('首次咬钩等待 1.8~3.2s', L.BITE_WAIT_MIN === 1.8 && L.BITE_WAIT_MAX === 3.2);
  check('错过后再等 1.6~3.2s', L.MISS_WAIT_MIN === 1.6 && L.MISS_WAIT_MAX === 3.2);

  const fs1 = L.fishingSpot({ x: 10, z: 5, dirx: 0.6, dirz: 0.8, yaw: 0.6435 });
  check('钓鱼点公式 e=pierSeat-dir*3.0 再横移 lat*1.6',
    !!fs1 && near(fs1.x, 6.92) && near(fs1.z, 3.56) && near(fs1.yaw, 0.6435),
    fs1 ? fs1.x.toFixed(2) + ',' + fs1.z.toFixed(2) : 'null');
  check('钓鱼点离栈桥入口横向 1.6m', !!fs1 && near(Math.hypot(fs1.x - (10 - 0.6 * 3), fs1.z - (5 - 0.8 * 3)), 1.6));
  check('fishingSpot(null) → null', L.fishingSpot(null) === null);
}

console.log('\n== 2. create：默认值 / 坏存档容错 ==');
{
  const s = L.create();
  check('默认 crops 全 0', eq(s.crops, { carrot: 0, strawberry: 0, pumpkin: 0 }));
  check('默认 fish 全 0', eq(s.fish, { sardine: 0, clown: 0, puffer: 0, moonfish: 0 }));
  check('默认 ever 全 false', eq(s.ever, {
    crops: { carrot: false, strawberry: false, pumpkin: false },
    fish: { sardine: false, clown: false, puffer: false, moonfish: false }
  }));
  check('默认 baseStage 0', s.baseStage === 0);
  check('默认 garden = 4 个 null', eq(s.garden, [null, null, null, null]));
  check('默认钓鱼 idle', L.fishState(s) === 'idle');
  check('create(null) 同默认', eq(L.serialize(L.create(null)), L.serialize(s)));

  const raw = {
    crops: { carrot: 2.9, strawberry: -3, pumpkin: '4', bogus: 7 },
    fish: { sardine: 1, clown: 'x', puffer: 0, moonfish: 2 },
    ever: { crops: { carrot: 1, bogus: true, strawberry: 0 }, fish: { moonfish: 'true', sardine: 'false' } },
    baseStage: 9,
    garden: [{ crop: 'carrot', t: 5 }, { crop: 'bogus', t: 2 }, null, { crop: 'pumpkin', t: -4 }],
    extra: 'ignored'
  };
  const bad = L.create(raw);
  check('坏存档：crops 只留合法 id，计数取整/负数清零/数字字符串可收',
    eq(bad.crops, { carrot: 2, strawberry: 0, pumpkin: 4 }) && !('bogus' in bad.crops));
  check('坏存档：fish 只留合法 id，非法计数清零',
    eq(bad.fish, { sardine: 1, clown: 0, puffer: 0, moonfish: 2 }));
  check('坏存档：ever 只留合法 id，0/"false" 视为未发现',
    eq(bad.ever, {
      crops: { carrot: true, strawberry: false, pumpkin: false },
      fish: { sardine: false, clown: false, puffer: false, moonfish: true }
    }));
  check('坏存档：baseStage 超界夹到 3', bad.baseStage === 3);
  check('坏存档：garden 非法 crop 清成 null，负 t 归 0',
    eq(bad.garden, [{ crop: 'carrot', t: 5 }, null, null, { crop: 'pumpkin', t: 0 }]));

  check('坏存档：baseStage -5 → 0', L.create({ baseStage: -5 }).baseStage === 0);
  check('坏存档：baseStage "abc" → 0', L.create({ baseStage: 'abc' }).baseStage === 0);
  check('坏存档：baseStage 2.9 → 2', L.create({ baseStage: 2.9 }).baseStage === 2);
  check('坏存档：garden 短数组补齐 4 格',
    eq(L.create({ garden: [{ crop: 'carrot', t: 1 }] }).garden, [{ crop: 'carrot', t: 1 }, null, null, null]));
  check('坏存档：garden 不是数组 → 4 个 null', eq(L.create({ garden: 'oops' }).garden, [null, null, null, null]));
  check('坏存档：create("bad") / create(123) / create([]) 都安全',
    eq(L.serialize(L.create('bad')), L.serialize(s)) &&
    eq(L.serialize(L.create(123)), L.serialize(s)) &&
    eq(L.serialize(L.create([])), L.serialize(s)));
  check('create 不吃 saved.fishing（钓鱼总是从 idle 开始）',
    L.fishState(L.create({ fishing: { phase: 'bite', timer: 1, fishId: 'sardine' } })) === 'idle');
  check('create 不保留 saved 的未知字段', !('extra' in bad) && !('wood' in bad));

  const keys = Object.keys(s).sort().join(',');
  check('状态对象只有约定的可枚举键（rng 不可枚举）', keys === 'baseStage,crops,ever,fish,fishing,garden', keys);
  let jsonOk = true;
  let jsonStr = '';
  try {
    jsonStr = JSON.stringify(s);
    jsonOk = eq(JSON.parse(jsonStr), JSON.parse(JSON.stringify(s)));
  } catch (e) { jsonOk = false; }
  check('状态可 JSON 序列化且不含函数/THREE 引用',
    jsonOk && jsonStr.indexOf('function') < 0 && jsonStr.indexOf('_rng') < 0);
  check('create 不传 rng 时也能播种（默认 Math.random）',
    CROP_IDS.indexOf(L.gardenUse(L.create(), 0).cropId) >= 0);
}

console.log('\n== 3. 菜园：播种 → 生长 → 成熟 → 收获 ==');
{
  const s = L.create(null, rngConst(0));
  const p0 = L.gardenPeek(s, 0);
  check('空地 peek：{stage:empty, cropId:null, cropName:null, remaining:0}',
    eq(p0, { stage: 'empty', cropId: null, cropName: null, remaining: 0 }));

  const plant = L.gardenUse(s, 0);
  check('空地 gardenUse → 播种（rng=0 选胡萝卜）',
    eq(plant, { ok: true, action: 'plant', cropId: 'carrot', cropName: '胡萝卜', grow: 16 }));
  check('播种写入 garden[0] = {crop:"carrot", t:0}', eq(s.garden[0], { crop: 'carrot', t: 0 }));
  check('播种即记 ever.crops.carrot = true', s.ever.crops.carrot === true);
  check('播种不加收获计数', s.crops.carrot === 0);
  check('播种后 peek = growing / 剩 16 秒',
    eq(L.gardenPeek(s, 0), { stage: 'growing', cropId: 'carrot', cropName: '胡萝卜', remaining: 16 }));

  const noEvents = L.update(s, 5);
  check('update 只推进菜地时不推事件', eq(noEvents, []));
  check('update 5s 后 t=5，剩 11 秒',
    s.garden[0].t === 5 && eq(L.gardenPeek(s, 0), { stage: 'growing', cropId: 'carrot', cropName: '胡萝卜', remaining: 11 }));
  check('还在长时 gardenUse → wait（remaining 11）',
    eq(L.gardenUse(s, 0), { ok: true, action: 'wait', remaining: 11 }) &&
    eq(s.garden[0], { crop: 'carrot', t: 5 }));

  L.update(s, 11);
  check('t=16 到点成熟：peek = ripe / remaining 0',
    s.garden[0].t === 16 &&
    eq(L.gardenPeek(s, 0), { stage: 'ripe', cropId: 'carrot', cropName: '胡萝卜', remaining: 0 }));
  check('成熟未收时计数仍为 0', s.crops.carrot === 0);

  const harvest = L.gardenUse(s, 0);
  check('成熟 gardenUse → 收获胡萝卜',
    eq(harvest, { ok: true, action: 'harvest', cropId: 'carrot', cropName: '胡萝卜' }));
  check('收获：crops.carrot +1、菜地清空', s.crops.carrot === 1 && s.garden[0] === null);
  check('收获后 peek 回到 empty', eq(L.gardenPeek(s, 0), { stage: 'empty', cropId: null, cropName: null, remaining: 0 }));
  check('收获后同一块地再点 → 重新播种', L.gardenUse(s, 0).action === 'plant' && s.garden[0].crop === 'carrot');

  // 草莓 24s / 南瓜 32s
  const s2 = L.create(null, rngSeq([0.4, 0.7]));
  check('rng=0.4 → 草莓', L.gardenUse(s2, 0).cropId === 'strawberry');
  check('rng=0.7 → 南瓜', L.gardenUse(s2, 1).cropId === 'pumpkin');
  L.update(s2, 23);
  check('23s：草莓剩 1 秒、南瓜剩 9 秒（都还在长）',
    eq(L.gardenPeek(s2, 0), { stage: 'growing', cropId: 'strawberry', cropName: '草莓', remaining: 1 }) &&
    eq(L.gardenPeek(s2, 1), { stage: 'growing', cropId: 'pumpkin', cropName: '南瓜', remaining: 9 }));
  L.update(s2, 1);
  check('24s：草莓成熟、南瓜未熟',
    L.gardenPeek(s2, 0).stage === 'ripe' && L.gardenPeek(s2, 1).stage === 'growing' && L.gardenPeek(s2, 1).remaining === 8);
  check('收获草莓 → crops.strawberry=1', L.gardenUse(s2, 0).cropId === 'strawberry' && s2.crops.strawberry === 1);
  L.update(s2, 8);
  check('32s：南瓜成熟', L.gardenPeek(s2, 1).stage === 'ripe');
  check('收获南瓜 → crops.pumpkin=1', L.gardenUse(s2, 1).cropId === 'pumpkin' && s2.crops.pumpkin === 1);
  check('南瓜地清空、草莓地也是空', s2.garden[0] === null && s2.garden[1] === null);

  // 多块地互不影响
  const s3 = L.create(null, rngConst(0));
  L.gardenUse(s3, 0);
  L.gardenUse(s3, 1);
  L.update(s3, 16);
  check('两块地都成熟', L.gardenPeek(s3, 0).stage === 'ripe' && L.gardenPeek(s3, 1).stage === 'ripe');
  L.gardenUse(s3, 0);
  check('只收一块，另一块仍 ripe', s3.garden[0] === null && L.gardenPeek(s3, 1).stage === 'ripe' && s3.crops.carrot === 1);

  // 负 / 非数字 dt 不回退、不报错
  const beforeT = s3.garden[1].t;
  L.update(s3, -5);
  L.update(s3, NaN);
  L.update(s3, 'abc');
  L.update(s3, 0);
  check('负 / NaN / 非数字 / 0 dt 不推进也不回退', s3.garden[1].t === beforeT);

  // 越界
  const s4 = L.create(null, rngConst(0));
  check('gardenUse 越界 -1 / 4 / 1.5 / "0" / null 都 {ok:false}',
    [-1, 4, 1.5, '0', null, undefined].every((i) => eq(L.gardenUse(s4, i), { ok: false })));
  check('越界 gardenUse 不改状态', eq(s4.garden, [null, null, null, null]) && s4.crops.carrot === 0);
  check('gardenPeek 越界返回 empty 不抛错',
    [L.gardenPeek(s4, -1), L.gardenPeek(s4, 4), L.gardenPeek(null, 0)].every((p) => p && p.stage === 'empty' && p.cropId === null));
}

console.log('\n== 4. 秘密基地：baseInfo / baseBuild ==');
{
  const s = L.create();
  const i0 = L.baseInfo(s, 0);
  check('初始 baseInfo：stage 0 / maxStage 3 / next ①',
    i0.stage === 0 && i0.maxStage === 3 &&
    eq(i0.next, { label: '搭个小木棚', wood: 2, crops: 0, fish: 0 }));
  check('木头 0：不能建，缺 "木头还差 2 根"', i0.canBuild === false && eq(i0.missing, ['木头还差 2 根']));
  check('木头 1：缺 "木头还差 1 根"', eq(L.baseInfo(s, 1).missing, ['木头还差 1 根']) && L.baseInfo(s, 1).canBuild === false);
  check('木头 2：可以建，missing []', eq(L.baseInfo(s, 2).missing, []) && L.baseInfo(s, 2).canBuild === true);
  check('wood 非法（-3 / "abc" / undefined）按 0 算',
    eq(L.baseInfo(s, -3).missing, ['木头还差 2 根']) &&
    eq(L.baseInfo(s, 'abc').missing, ['木头还差 2 根']) &&
    eq(L.baseInfo(s, undefined).missing, ['木头还差 2 根']));

  const s1 = L.create({ baseStage: 1, crops: { carrot: 1 } });
  const i1 = L.baseInfo(s1, 2);
  check('二级：木头够但作物 1/2 → 缺 "作物还差 1 个"，不能建',
    i1.stage === 1 && i1.canBuild === false && eq(i1.missing, ['作物还差 1 个']) &&
    eq(i1.next, { label: '挂灯串、铺小毯', wood: 2, crops: 2, fish: 0 }));
  check('二级：木头 1 + 作物 1 → missing 顺序 木→作物',
    eq(L.baseInfo(s1, 1).missing, ['木头还差 1 根', '作物还差 1 个']));
  const s2 = L.create({ baseStage: 2, crops: { carrot: 3 }, fish: {} });
  check('三级：作物够但鱼 0 → 缺 "鱼还差 1 条"',
    eq(L.baseInfo(s2, 2).missing, ['鱼还差 1 条']) && L.baseInfo(s2, 2).canBuild === false);
  check('三级：木 2 + 作物 3 + 鱼 1 → 可以建',
    L.baseInfo(L.create({ baseStage: 2, crops: { carrot: 3 }, fish: { moonfish: 1 } }), 2).canBuild === true);

  // 一级
  const b = L.create();
  const br1 = L.baseBuild(b, 2);
  check('一级 baseBuild → ok / stage 1 / label / cost',
    eq(br1, { ok: true, stage: 1, label: '搭个小木棚', cost: { wood: 2, crops: 0, fish: 0 } }));
  check('一级 baseBuild 后 baseStage=1，不扣菜鱼', b.baseStage === 1 && b.crops.carrot === 0 && b.fish.sardine === 0);
  check('baseBuild 不存 wood（状态里没有 wood 字段）', !('wood' in b));
  check('升到一级后 next 变成二级、缺木缺菜',
    eq(L.baseInfo(b, 0).next, { label: '挂灯串、铺小毯', wood: 2, crops: 2, fish: 0 }) &&
    eq(L.baseInfo(b, 0).missing, ['木头还差 2 根', '作物还差 2 个']));

  // 不够时不扣、不升级
  const insuf = L.create({ baseStage: 1, crops: { carrot: 1 } });
  const brBad = L.baseBuild(insuf, 2);
  check('不够时 baseBuild → {ok:false, missing}，不升级不扣菜',
    eq(brBad, { ok: false, missing: ['作物还差 1 个'] }) &&
    insuf.baseStage === 1 && insuf.crops.carrot === 1);
  check('木头不够的 baseBuild 返回 missing',
    eq(L.baseBuild(L.create(), 1), { ok: false, missing: ['木头还差 1 根'] }));

  // 二级：按 CROPS 顺序跨种类扣 2 个菜
  const c2 = L.create({
    baseStage: 1,
    crops: { carrot: 1, strawberry: 2, pumpkin: 1 },
    fish: { sardine: 1, moonfish: 1 },
    ever: { crops: { carrot: true }, fish: { sardine: true } }
  });
  const br2 = L.baseBuild(c2, 2);
  check('二级 baseBuild → stage 2 / label / cost',
    eq(br2, { ok: true, stage: 2, label: '挂灯串、铺小毯', cost: { wood: 2, crops: 2, fish: 0 } }));
  check('二级扣菜：先胡萝卜 1 再草莓 1（跨种类）',
    eq(c2.crops, { carrot: 0, strawberry: 1, pumpkin: 1 }));
  check('二级不扣鱼', eq(c2.fish, { sardine: 1, clown: 0, puffer: 0, moonfish: 1 }));
  check('二级后 baseStage=2', c2.baseStage === 2);

  // 三级：扣 3 个菜 + 1 条鱼（按 CROPS/FISH 顺序）
  const c3 = L.create({
    baseStage: 2,
    crops: { carrot: 1, strawberry: 1, pumpkin: 2 },
    fish: { sardine: 1, puffer: 1, moonfish: 1 }
  });
  const br3 = L.baseBuild(c3, 2);
  check('三级 baseBuild → stage 3 / label / cost',
    eq(br3, { ok: true, stage: 3, label: '藏宝箱、插小旗', cost: { wood: 2, crops: 3, fish: 1 } }));
  check('三级扣菜：胡萝卜 1 + 草莓 1 + 南瓜 1',
    eq(c3.crops, { carrot: 0, strawberry: 0, pumpkin: 1 }));
  check('三级扣鱼：先扣小沙丁（FISH 顺序），剩河豚/月光鱼',
    eq(c3.fish, { sardine: 0, clown: 0, puffer: 1, moonfish: 1 }));
  check('满级后 baseInfo：next=null / canBuild=false / missing []',
    (() => {
      const info = L.baseInfo(c3, 99);
      return info.stage === 3 && info.maxStage === 3 && info.next === null && info.canBuild === false && eq(info.missing, []);
    })());
  check('满级后 baseBuild → {ok:false, missing:[]}，不再升级',
    eq(L.baseBuild(c3, 99), { ok: false, missing: [] }) && c3.baseStage === 3 &&
    eq(c3.crops, { carrot: 0, strawberry: 0, pumpkin: 1 }));

  // 从零一路搭到满级
  const full = L.create({ crops: { carrot: 4, strawberry: 2, pumpkin: 1 }, fish: { moonfish: 1 } });
  const r1 = L.baseBuild(full, 2);
  const r2 = L.baseBuild(full, 2);
  const r3 = L.baseBuild(full, 2);
  check('三级推进：stage 1→2→3 全部成功',
    r1.ok && r1.stage === 1 && r2.ok && r2.stage === 2 && r3.ok && r3.stage === 3);
  check('三级推进后：菜/鱼刚好够扣完（剩草莓 1 + 南瓜 1，鱼 0）',
    eq(full.crops, { carrot: 0, strawberry: 1, pumpkin: 1 }) &&
    eq(full.fish, { sardine: 0, clown: 0, puffer: 0, moonfish: 0 }));
  check('满级后下一次 baseBuild 不再动菜鱼',
    eq(L.baseBuild(full, 5), { ok: false, missing: [] }) &&
    eq(full.crops, { carrot: 0, strawberry: 1, pumpkin: 1 }));
}

console.log('\n== 5. 钓鱼：wait → bite → catch / miss → wait ==');
{
  const s = L.create(null, rngConst(0));
  check('初始钓鱼 idle', L.fishState(s) === 'idle');
  check('idle 时 fishAction → {ok:false}', eq(L.fishAction(s), { ok: false }));
  check('idle 时 fishCancel → false', L.fishCancel(s) === false);

  const f0 = L.fishStart(s);
  check('fishStart → {ok:true, phase:"wait"}', eq(f0, { ok: true, phase: 'wait' }) && L.fishState(s) === 'wait');
  check('wait 时再 fishStart → {ok:false}', eq(L.fishStart(s), { ok: false }));
  check('wait 时 fishAction → {ok:true, action:"wait"}', eq(L.fishAction(s), { ok: true, action: 'wait' }));
  check('wait 时 fishCancel → true 且回 idle', L.fishCancel(s) === true && L.fishState(s) === 'idle');
  check('再次 fishCancel → false', L.fishCancel(s) === false);

  // 最小等待 1.8s + 咬钩窗口 1.15s + 错过重等 1.6s
  L.fishStart(s); // 重新抛竿（rng=0 → 等 1.8s）
  check('fishStart 后 1.79s 还没咬钩', eq(L.update(s, 1.79), []) && L.fishState(s) === 'wait');
  let ev = L.update(s, 0.02);
  check('1.8s 咬钩：推 fish-bite 事件、进入 bite',
    ev.length === 1 && ev[0].type === 'fish-bite' && Object.keys(ev[0]).join(',') === 'type' && L.fishState(s) === 'bite');
  check('咬钩时已按权重选好鱼（rng=0 → 小沙丁）', s.fishing.fishId === 'sardine');
  check('bite 时再 fishStart → {ok:false}', eq(L.fishStart(s), { ok: false }));

  // 错过窗口（bite 后 1.14s 还在窗口内，再 0.02s 越界）
  check('咬钩后 1.14s 还在窗口内', eq(L.update(s, 1.14), []) && L.fishState(s) === 'bite');
  ev = L.update(s, 0.02);
  check('窗口错过：推 fish-missed 事件、自动回 wait',
    ev.length === 1 && ev[0].type === 'fish-missed' && L.fishState(s) === 'wait');
  check('错过时清空已选鱼（下次咬钩重新选）', s.fishing.fishId === null);
  check('错过不记鱼获、不写 ever', s.fish.sardine === 0 && s.ever.fish.sardine === false);

  // 重等 1.6s 后再次咬钩
  check('错过重等 1.59s 还没咬钩', eq(L.update(s, 1.59), []) && L.fishState(s) === 'wait');
  ev = L.update(s, 0.02);
  check('1.6s 后再次咬钩', ev.length === 1 && ev[0].type === 'fish-bite' && L.fishState(s) === 'bite');
  const catchR = L.fishAction(s);
  check('bite 时 fishAction → catch 小沙丁（含 color）',
    eq(catchR, { ok: true, action: 'catch', fishId: 'sardine', fishName: '小沙丁', color: L.FISH[0].color }));
  check('钓到后 fish.sardine=1、ever.fish.sardine=true、回 idle',
    s.fish.sardine === 1 && s.ever.fish.sardine === true && L.fishState(s) === 'idle' &&
    s.fishing.fishId === null && s.fishing.timer === 0);
  check('钓到后 fishAction → {ok:false}', eq(L.fishAction(s), { ok: false }));

  // 等待上限 3.2s / 窗口精确 1.15s
  const sMax = L.create(null, rngConst(1));
  L.fishStart(sMax);
  check('rng=1：3.19s 还没咬钩', eq(L.update(sMax, 3.19), []) && L.fishState(sMax) === 'wait');
  ev = L.update(sMax, 0.02);
  check('rng=1：3.2s 咬钩（不超出 3.2）', ev.length === 1 && ev[0].type === 'fish-bite');
  ev = L.update(sMax, 1.15);
  check('bite 满 1.15s 整即算错过', ev.length === 1 && ev[0].type === 'fish-missed' && L.fishState(sMax) === 'wait');

  // 错过 → 重新选鱼（权重不同）
  const sRe = L.create(null, rngSeq([0, 0.5, 0, 0.95]));
  L.fishStart(sRe);                       // wait 1.8
  L.update(sRe, 1.8);                     // bite，0.5 → 小丑鱼
  check('首次咬钩 rng=0.5 → 小丑鱼', sRe.fishing.fishId === 'clown');
  L.update(sRe, 1.15);                    // 错过，重等 1.6
  check('错过回 wait 后 fishId 清空', L.fishState(sRe) === 'wait' && sRe.fishing.fishId === null);
  L.update(sRe, 1.6);                     // 再次咬钩，0.95 → 月光鱼
  check('重等后 rng=0.95 → 月光鱼（重新选鱼）', L.fishState(sRe) === 'bite' && sRe.fishing.fishId === 'moonfish');
  check('收竿钓到月光鱼',
    eq(L.fishAction(sRe), { ok: true, action: 'catch', fishId: 'moonfish', fishName: '月光鱼', color: L.FISH[3].color }) &&
    sRe.fish.moonfish === 1 && sRe.ever.fish.moonfish === true);

  // 咬钩时 cancel
  const sC = L.create(null, rngConst(0));
  L.fishStart(sC);
  L.update(sC, 1.8);
  check('bite 时 fishCancel → true 回 idle', L.fishState(sC) === 'bite' && L.fishCancel(sC) === true && L.fishState(sC) === 'idle');
  check('cancel 后 fishAction → {ok:false}', eq(L.fishAction(sC), { ok: false }));

  // 权重边界：按 46/30/17/7 分档
  function fishFor(r) {
    const st = L.create(null, rngConst(r));
    L.fishStart(st);
    L.update(st, 4.0);
    const res = L.fishAction(st);
    return res.ok && res.action === 'catch' ? res.fishId : null;
  }
  check('权重边界 0 → 小沙丁', fishFor(0) === 'sardine');
  check('权重边界 0.4599 → 小沙丁', fishFor(0.4599) === 'sardine');
  check('权重边界 0.46 → 小丑鱼', fishFor(0.46) === 'clown');
  check('权重边界 0.7599 → 小丑鱼', fishFor(0.7599) === 'clown');
  check('权重边界 0.76 → 河豚', fishFor(0.76) === 'puffer');
  check('权重边界 0.9299 → 河豚', fishFor(0.9299) === 'puffer');
  check('权重边界 0.93 → 月光鱼', fishFor(0.93) === 'moonfish');
  check('权重边界 0.9999 → 月光鱼', fishFor(0.9999) === 'moonfish');
  check('rng=1（极端）→ 月光鱼（不越界）', fishFor(1) === 'moonfish');

  // 6000 次抽样：只出 FISH 里的鱼，频率贴近权重
  const rnd = mulberry32(20261222);
  const counts = { sardine: 0, clown: 0, puffer: 0, moonfish: 0 };
  let bad = 0;
  const trials = 6000;
  for (let i = 0; i < trials; i++) {
    const st = L.create(null, rnd);
    if (!L.fishStart(st).ok || !L.debugBite(st)) { bad++; continue; }
    const res = L.fishAction(st);
    if (!res.ok || res.action !== 'catch' || FISH_IDS.indexOf(res.fishId) < 0) { bad++; continue; }
    counts[res.fishId]++;
  }
  check('6000 次抽样全部成功且鱼种只来自 FISH', bad === 0 && FISH_IDS.every((id) => counts[id] > 0), JSON.stringify(counts));
  check('抽样频率：小沙丁最常见（≈46%）', counts.sardine > counts.clown && Math.abs(counts.sardine / trials - 0.46) < 0.04,
    (counts.sardine / trials * 100).toFixed(1) + '%');
  check('抽样频率：小丑鱼（≈30%）', Math.abs(counts.clown / trials - 0.30) < 0.04,
    (counts.clown / trials * 100).toFixed(1) + '%');
  check('抽样频率：河豚（≈17%）', Math.abs(counts.puffer / trials - 0.17) < 0.03,
    (counts.puffer / trials * 100).toFixed(1) + '%');
  check('抽样频率：月光鱼最少（≈7%）', counts.moonfish < counts.puffer && Math.abs(counts.moonfish / trials - 0.07) < 0.02,
    (counts.moonfish / trials * 100).toFixed(1) + '%');
  check('月光鱼频次显著低于小沙丁', counts.moonfish * 3 < counts.sardine);
}

console.log('\n== 6. 图鉴 collection ==');
{
  const s = L.create();
  const col0 = L.collection(s);
  check('collection.crops 3 项、字段齐全（id/name/color/count/found）',
    col0.crops.length === 3 &&
    col0.crops.every((c) => typeof c.id === 'string' && typeof c.name === 'string' &&
      typeof c.color === 'number' && c.count === 0 && c.found === false));
  check('collection.fish 4 项、字段齐全',
    col0.fish.length === 4 &&
    col0.fish.every((f) => typeof f.id === 'string' && typeof f.name === 'string' &&
      typeof f.color === 'number' && f.count === 0 && f.found === false));
  check('collection.base = {stage 0, maxStage 3, next ①}',
    eq(col0.base, { stage: 0, maxStage: 3, next: { label: '搭个小木棚', wood: 2, crops: 0, fish: 0 } }));

  const s2 = L.create(null, rngConst(0));
  L.gardenUse(s2, 0);
  const colPlant = L.collection(s2);
  check('播种即 found=true 但 count 仍 0',
    colPlant.crops[0].id === 'carrot' && colPlant.crops[0].found === true && colPlant.crops[0].count === 0);
  check('没种过的菜 found=false', colPlant.crops[1].found === false && colPlant.crops[2].found === false);

  L.update(s2, 16);
  L.gardenUse(s2, 0);
  const colHarvest = L.collection(s2);
  check('收获后 carrots count=1、found=true',
    colHarvest.crops[0].count === 1 && colHarvest.crops[0].found === true);

  L.fishStart(s2);
  L.debugBite(s2);
  L.fishAction(s2);
  const colFish = L.collection(s2);
  check('钓到小沙丁后 fish[0] count=1、found=true，其它鱼未发现',
    colFish.fish[0].id === 'sardine' && colFish.fish[0].count === 1 && colFish.fish[0].found === true &&
    colFish.fish[1].found === false && colFish.fish[2].found === false && colFish.fish[3].found === false);

  const s3 = L.create({ crops: { carrot: 3 }, fish: { moonfish: 1 } });
  const built = L.baseBuild(s3, 2);
  check('基地升到 1 级后 collection.base.next 变成二级',
    built.ok && eq(L.collection(s3).base.next, { label: '挂灯串、铺小毯', wood: 2, crops: 2, fish: 0 }));
  L.baseBuild(L.create({ baseStage: 2, crops: { carrot: 3 }, fish: { moonfish: 1 } }), 2);
  check('满级后 collection.base.next = null',
    (() => {
      const full = L.create({ baseStage: 2, crops: { carrot: 3 }, fish: { moonfish: 1 } });
      L.baseBuild(full, 2);
      const c = L.collection(full);
      return c.base.stage === 3 && c.base.maxStage === 3 && c.base.next === null;
    })());

  // found 来自 ever：有库存但没 ever 时不算发现（契约）
  const odd = L.collection(L.create({ crops: { carrot: 2 } }));
  check('found 严格来自 ever（有计数没 ever → found=false）',
    odd.crops[0].count === 2 && odd.crops[0].found === false);

  // 返回的是副本，改它不影响状态
  const before = L.serialize(s2);
  const colMut = L.collection(s2);
  colMut.crops[0].count = 999;
  colMut.base.stage = 99;
  check('collection 返回副本，外部改动不影响状态',
    eq(L.serialize(s2), before) && L.collection(s2).crops[0].count === 1);
}

console.log('\n== 7. 存档：serialize / create 往返 ==');
{
  const s = L.create(null, rngConst(0));
  L.gardenUse(s, 0);          // 胡萝卜 t=0
  L.update(s, 16);
  L.gardenUse(s, 0);          // 收获 → carrot 1
  L.gardenUse(s, 1);          // 胡萝卜 t=0
  L.update(s, 16);
  L.gardenUse(s, 1);          // 收获 → carrot 2
  L.gardenUse(s, 2);          // 胡萝卜 t=0
  L.update(s, 6);             // plot2 t=6（还在长）
  L.fishStart(s);
  L.debugBite(s);
  L.fishAction(s);            // 钓到小沙丁
  L.baseBuild(s, 2);          // → 1 级
  L.baseBuild(s, 2);          // → 2 级（扣 2 个胡萝卜）

  const ser = L.serialize(s);
  check('serialize 键 = crops/fish/ever/baseStage/garden（无 fishing / _rng）',
    Object.keys(ser).sort().join(',') === 'baseStage,crops,ever,fish,garden');
  check('serialize：crops/fish 全 id 计数',
    eq(ser.crops, { carrot: 0, strawberry: 0, pumpkin: 0 }) &&
    eq(ser.fish, { sardine: 1, clown: 0, puffer: 0, moonfish: 0 }));
  check('serialize：ever 全 id 布尔',
    eq(ser.ever, {
      crops: { carrot: true, strawberry: false, pumpkin: false },
      fish: { sardine: true, clown: false, puffer: false, moonfish: false }
    }));
  check('serialize：baseStage=2、garden 4 格（第 3 格胡萝卜 t=6）',
    ser.baseStage === 2 &&
    eq(ser.garden, [null, null, { crop: 'carrot', t: 6 }, null]));

  const json = JSON.parse(JSON.stringify(ser));
  const back = L.create(json, rngConst(0));
  check('create(serialize) 往返：crops/fish/ever/baseStage 一致',
    eq(back.crops, s.crops) && eq(back.fish, s.fish) &&
    eq(back.ever, s.ever) && back.baseStage === s.baseStage);
  check('create(serialize) 往返：garden 一致（crop/t）', eq(back.garden, s.garden));
  check('create(serialize) 往返：gardenPeek 一致',
    eq(L.gardenPeek(back, 2), L.gardenPeek(s, 2)) && eq(L.gardenPeek(back, 0), L.gardenPeek(s, 0)));
  check('create(serialize) 往返：collection 一致', eq(L.collection(back), L.collection(s)));
  check('往返后钓鱼从 idle 重新开始', L.fishState(back) === 'idle');

  // 往返后还能接着玩
  L.update(back, 10);
  check('往返后继续生长：plot2 成熟', L.gardenPeek(back, 2).stage === 'ripe');
  check('往返后收获：胡萝卜 +1', L.gardenUse(back, 2).action === 'harvest' && back.crops.carrot === 1);

  // serialize 是深拷贝
  ser.crops.carrot = 99;
  ser.ever.crops.carrot = false;
  ser.baseStage = 0;
  ser.garden[2] = { crop: 'pumpkin', t: 1 };
  check('serialize 是深拷贝（改返回值不影响原状态）',
    s.crops.carrot === 0 && s.ever.crops.carrot === true && s.baseStage === 2 &&
    s.garden[2].crop === 'carrot' && s.garden[2].t === 6);

  // 带多种成熟作物的存档往返
  const mix = L.create({
    crops: { carrot: 2, strawberry: 1 },
    fish: { puffer: 2 },
    ever: { crops: { carrot: true, strawberry: true }, fish: { puffer: true } },
    baseStage: 2,
    garden: [{ crop: 'strawberry', t: 7 }, null, { crop: 'pumpkin', t: 32 }, { crop: 'carrot', t: 0 }]
  });
  const mixBack = L.create(JSON.parse(JSON.stringify(L.serialize(mix))));
  check('混合存档往返：状态与 collection 完全一致',
    eq(L.serialize(mixBack), L.serialize(mix)) && eq(L.collection(mixBack), L.collection(mix)));
  check('混合存档：成熟南瓜可收、草莓还在长',
    L.gardenPeek(mixBack, 2).stage === 'ripe' && L.gardenPeek(mixBack, 0).stage === 'growing' &&
    L.gardenUse(mixBack, 2).action === 'harvest' && mixBack.crops.pumpkin === 1);
}

console.log('\n== 8. 调试口 debugGrow / debugBite ==');
{
  const s = L.create(null, rngSeq([0, 0.4]));
  L.gardenUse(s, 0);   // 胡萝卜
  L.gardenUse(s, 1);   // 草莓
  L.gardenUse(s, 2);   // rng 重复 0.4 → 草莓
  L.update(s, 3);
  check('debugGrow 前：3 块地都在长', L.gardenPeek(s, 0).stage === 'growing' && L.gardenPeek(s, 1).stage === 'growing');
  const n = L.debugGrow(s);
  check('debugGrow 返回催熟块数 = 3', n === 3);
  check('debugGrow 后全部 ripe 且 t = grow',
    L.gardenPeek(s, 0).stage === 'ripe' && s.garden[0].t === 16 &&
    L.gardenPeek(s, 1).stage === 'ripe' && s.garden[1].t === 24 &&
    L.gardenPeek(s, 2).stage === 'ripe' && s.garden[2].t === 24);
  check('debugGrow 不动空地（plot3 仍 empty）', L.gardenPeek(s, 3).stage === 'empty');
  check('debugGrow 后可收获：胡萝卜 1 + 草莓 2',
    L.gardenUse(s, 0).cropId === 'carrot' && L.gardenUse(s, 1).cropId === 'strawberry' &&
    L.gardenUse(s, 2).cropId === 'strawberry' &&
    s.crops.carrot === 1 && s.crops.strawberry === 2);
  check('debugGrow 空地状态返回 0 且不报错', L.debugGrow(L.create()) === 0 && L.debugGrow(null) === 0);

  const b = L.create(null, rngConst(0));
  check('idle 时 debugBite → false', L.debugBite(b) === false && L.fishState(b) === 'idle');
  L.fishStart(b);
  check('wait 时 debugBite → true，直接切 bite', L.debugBite(b) === true && L.fishState(b) === 'bite');
  check('debugBite 选到合法鱼（rng=0 → 小沙丁）', b.fishing.fishId === 'sardine');
  check('debugBite 后 fishAction 能收竿', L.fishAction(b).action === 'catch' && b.fish.sardine === 1);
  check('收竿后 debugBite → false', L.debugBite(b) === false && L.fishState(b) === 'idle');

  // 错过时 fishId 为 null，debugBite 要补选一条
  const b2 = L.create(null, rngSeq([0, 0.5, 0, 0.95]));
  L.fishStart(b2);
  L.update(b2, 1.8);         // bite（0.5 → 小丑鱼）
  check('debugBite 前置：已选小丑鱼', b2.fishing.fishId === 'clown');
  L.update(b2, 1.15);        // 错过 → wait（fishId=null）
  check('错过回 wait：fishId 空、准备重新选', L.fishState(b2) === 'wait' && b2.fishing.fishId === null);
  check('wait 且无鱼时 debugBite 自动补选（0.95 → 月光鱼）',
    L.debugBite(b2) === true && L.fishState(b2) === 'bite' && b2.fishing.fishId === 'moonfish');
  check('补选后收竿得月光鱼', L.fishAction(b2).fishId === 'moonfish' && b2.fish.moonfish === 1);
}

console.log('\n== 9. 空投奖励 grant（直接发菜 / 发鱼）==');
{
  check('MAX_COUNT 常量暴露 = 999999', L.MAX_COUNT === 999999);

  // ---- 发菜 ----
  const s = L.create(null, rngConst(0));
  const g1 = L.grant(s, 'crop', 'carrot', 3);
  check('grant crop → {ok:true, kind:"crop", id, name, n, total}',
    eq(g1, { ok: true, kind: 'crop', id: 'carrot', name: '胡萝卜', n: 3, total: 3 }));
  check('grant crop 后 crops.carrot=3、ever.crops.carrot=true',
    s.crops.carrot === 3 && s.ever.crops.carrot === true);
  check('grant crop 不动其它菜 / 鱼 / 菜地 / 基地',
    s.crops.strawberry === 0 && s.crops.pumpkin === 0 &&
    eq(s.fish, { sardine: 0, clown: 0, puffer: 0, moonfish: 0 }) &&
    eq(s.garden, [null, null, null, null]) && s.baseStage === 0);
  check('grant crop 不误写 ever.fish', s.ever.fish.sardine === false && s.ever.fish.moonfish === false);
  const colCrop = L.collection(s);
  check('图鉴 collection 立即可见发来的菜（count=3 / found=true）',
    colCrop.crops[0].id === 'carrot' && colCrop.crops[0].count === 3 && colCrop.crops[0].found === true &&
    colCrop.crops[1].found === false && colCrop.crops[2].found === false);

  // ---- 发鱼 + 默认 n ----
  const f1 = L.grant(s, 'fish', 'moonfish');
  check('grant fish 省略 n → 默认 1',
    eq(f1, { ok: true, kind: 'fish', id: 'moonfish', name: '月光鱼', n: 1, total: 1 }));
  check('grant fish 后 fish.moonfish=1、ever.fish.moonfish=true、ever.fish.sardine 不变',
    s.fish.moonfish === 1 && s.ever.fish.moonfish === true && s.ever.fish.sardine === false);
  check('grant fish 不动菜', s.crops.carrot === 3 && s.crops.pumpkin === 0 && s.garden[0] === null);
  const colFish = L.collection(s);
  check('图鉴 collection 立即可见发来的鱼（月光鱼 count=1 / found=true，其它鱼未发现）',
    colFish.fish[3].id === 'moonfish' && colFish.fish[3].count === 1 && colFish.fish[3].found === true &&
    colFish.fish[0].found === false && colFish.fish[1].found === false && colFish.fish[2].found === false);

  // ---- 累加 ----
  const f2 = L.grant(s, 'fish', 'sardine', 2);
  check('grant fish 累加：小沙丁 2 条',
    eq(f2, { ok: true, kind: 'fish', id: 'sardine', name: '小沙丁', n: 2, total: 2 }) && s.fish.sardine === 2);
  const g2 = L.grant(s, 'crop', 'carrot', 4);
  check('grant crop 累加：胡萝卜 3→7',
    eq(g2, { ok: true, kind: 'crop', id: 'carrot', name: '胡萝卜', n: 4, total: 7 }) && s.crops.carrot === 7);

  // ---- 默认 n：显式 undefined / 只传 3 个参数 ----
  const d1 = L.create();
  check('n 显式 undefined → 默认 1',
    eq(L.grant(d1, 'crop', 'strawberry', undefined), { ok: true, kind: 'crop', id: 'strawberry', name: '草莓', n: 1, total: 1 }) &&
    d1.crops.strawberry === 1 && d1.ever.crops.strawberry === true);
  const d2 = L.create();
  check('只传 3 个参数 → 默认 1',
    eq(L.grant(d2, 'fish', 'puffer'), { ok: true, kind: 'fish', id: 'puffer', name: '河豚', n: 1, total: 1 }) &&
    d2.fish.puffer === 1 && d2.ever.fish.puffer === true);

  // ---- 无效参数：全部 {ok:false} 且状态一点不动 ----
  const snap = L.serialize(s);
  check('无效 kind 全部 {ok:false}',
    ['crops', 'CROP', 'Crop', '', 'fishs', 'carrot', null, undefined, 1].every((k) =>
      eq(L.grant(s, k, 'carrot', 1), { ok: false })));
  check('无效 id 全部 {ok:false}（不存在 / 菜鱼串表 / 空 / 大小写）',
    [['crop', 'bogus'], ['crop', 'sardine'], ['fish', 'carrot'], ['fish', 'bogus'],
      ['crop', ''], ['crop', null], ['fish', undefined], ['crop', 'Carrot']].every((pair) =>
      eq(L.grant(s, pair[0], pair[1], 1), { ok: false })));
  check('无效 n 全部 {ok:false}（0 / 负 / 小数 / NaN / Infinity / 字符串 / null / 布尔 / 对象）',
    [0, -1, -0, 0.5, 1.5, -1.5, NaN, Infinity, -Infinity, '2', '', null, true, false, {}].every((n) =>
      eq(L.grant(s, 'crop', 'carrot', n), { ok: false })));
  check('所有无效 grant 调用后状态完全不变', eq(L.serialize(s), snap));
  check('非法 state（null / undefined / 字符串 / 数字 / 数组）→ {ok:false} 不抛错',
    [null, undefined, 'x', 42, []].every((st) => eq(L.grant(st, 'crop', 'carrot', 1), { ok: false })));

  // ---- 脏计数 / 缺表兜底 ----
  const dirty = L.create();
  dirty.crops.carrot = 'oops';
  const gd = L.grant(dirty, 'crop', 'carrot', 2);
  check('状态里计数是脏值 → 按 0 起算再发（不产生 NaN）',
    eq(gd, { ok: true, kind: 'crop', id: 'carrot', name: '胡萝卜', n: 2, total: 2 }) && dirty.crops.carrot === 2);
  const bare = {};
  const gb = L.grant(bare, 'crop', 'pumpkin', 2);
  check('state 缺 crops / ever 时自动补表再发',
    eq(gb, { ok: true, kind: 'crop', id: 'pumpkin', name: '南瓜', n: 2, total: 2 }) &&
    bare.crops.pumpkin === 2 && bare.ever.crops.pumpkin === true);

  // ---- 库存上限钳制（MAX_COUNT）----
  const cap1 = L.create({ crops: { carrot: 999998 } });
  const c1 = L.grant(cap1, 'crop', 'carrot', 5);
  check('菜超上限：999998 + 5 钳到 999999，返回实际入账 n=1、total=999999',
    eq(c1, { ok: true, kind: 'crop', id: 'carrot', name: '胡萝卜', n: 1, total: 999999 }) &&
    cap1.crops.carrot === 999999 && cap1.ever.crops.carrot === true);
  const c2 = L.grant(cap1, 'crop', 'carrot', 3);
  check('已满仓再发：ok:true、n=0、total=999999，计数不变',
    eq(c2, { ok: true, kind: 'crop', id: 'carrot', name: '胡萝卜', n: 0, total: 999999 }) &&
    cap1.crops.carrot === 999999);
  const cap2 = L.create({ fish: { sardine: 999990 } });
  const c3 = L.grant(cap2, 'fish', 'sardine', 20);
  check('鱼超上限：999990 + 20 钳到 999999，返回实际入账 n=9',
    eq(c3, { ok: true, kind: 'fish', id: 'sardine', name: '小沙丁', n: 9, total: 999999 }) &&
    cap2.fish.sardine === 999999);
  const cap3 = L.create({ crops: { carrot: 999999 } });
  const c4 = L.grant(cap3, 'crop', 'carrot', 999999);
  check('满仓 + 超大批量：total 不溢出（仍 999999）、n=0',
    c4.ok && c4.total === 999999 && c4.n === 0 && cap3.crops.carrot === 999999);
  check('钳制不影响其它菜/鱼计数', cap1.crops.strawberry === 0 && cap2.fish.moonfish === 0 && cap1.baseStage === 0);

  // ---- 存档往返：granted 的计数与 ever 都要留住 ----
  const r = L.create(null, rngConst(0));
  L.grant(r, 'crop', 'carrot', 2);
  L.grant(r, 'crop', 'pumpkin', 5);
  L.grant(r, 'fish', 'moonfish', 2);
  L.grant(r, 'fish', 'clown', 1);
  const ser = L.serialize(r);
  check('grant 后 serialize：crops/fish/ever 都带上',
    eq(ser.crops, { carrot: 2, strawberry: 0, pumpkin: 5 }) &&
    eq(ser.fish, { sardine: 0, clown: 1, puffer: 0, moonfish: 2 }) &&
    eq(ser.ever, {
      crops: { carrot: true, strawberry: false, pumpkin: true },
      fish: { sardine: false, clown: true, puffer: false, moonfish: true }
    }));
  const back = L.create(JSON.parse(JSON.stringify(ser)), rngConst(0));
  check('grant → serialize → create 往返保留计数与 ever',
    eq(L.serialize(back), ser) && eq(L.collection(back), L.collection(r)));
  const back2 = L.grant(back, 'crop', 'carrot', 1);
  check('往返后再 grant 仍正确累加', back2.ok && back2.total === 3 && back.crops.carrot === 3 && back.ever.crops.carrot === true);
  check('grant 不碰菜地 / 基地等级 / 钓鱼相位',
    eq(r.garden, [null, null, null, null]) && r.baseStage === 0 && L.fishState(r) === 'idle');
  L.fishStart(r);
  const fr = L.grant(r, 'fish', 'sardine', 1);
  check('钓鱼 wait 中 grant 不打断钓鱼状态',
    fr.ok && fr.total === 1 && L.fishState(r) === 'wait' && r.fish.sardine === 1);
  L.fishCancel(r);

  // ---- 空投来的菜/鱼能直接拿去搭基地 ----
  const bs = L.create({ baseStage: 1 });
  L.grant(bs, 'crop', 'carrot', 2);
  const b1 = L.baseBuild(bs, 2);
  check('空投发的菜可直接建二级基地（扣 2 胡萝卜）',
    b1.ok && b1.stage === 2 && bs.crops.carrot === 0 && bs.ever.crops.carrot === true);
  L.grant(bs, 'crop', 'pumpkin', 3);
  L.grant(bs, 'fish', 'moonfish', 1);
  check('空投发的菜/鱼补齐三级基地材料', L.baseInfo(bs, 2).canBuild === true);
  const b2 = L.baseBuild(bs, 2);
  check('三级基地建成：空投菜/鱼扣完，ever 仍保留',
    b2.ok && b2.stage === 3 &&
    eq(bs.crops, { carrot: 0, strawberry: 0, pumpkin: 0 }) &&
    eq(bs.fish, { sardine: 0, clown: 0, puffer: 0, moonfish: 0 }) &&
    bs.ever.crops.pumpkin === true && bs.ever.fish.moonfish === true);

  // ---- 视觉层入口：vm 里没有 THREE 时整个模块照常加载、createCozy 安全返回 null ----
  check('没有 THREE 时 SF.createCozy 安全返回 null（不崩）',
    typeof SF.createCozy === 'function' &&
    SF.createCozy(null, null, null, null) === null &&
    SF.createCozy({ add() {} }, null, null, null) === null);
  check('grant 之后 collection 的 base.next / canBuild 判断不受影响',
    (() => {
      const c = L.create({ baseStage: 1 });
      L.grant(c, 'crop', 'carrot', 1);
      const info = L.baseInfo(c, 2);
      return info.stage === 1 && info.canBuild === false && eq(info.missing, ['作物还差 1 个']) &&
        L.collection(c).base.next.label === '挂灯串、铺小毯';
    })());
}

console.log('\n结果: ' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) process.exit(1);
