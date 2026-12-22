// test-house.mjs — 黏脚小岛 P3-B：SF.HouseLogic 纯逻辑 + cozy.pay 自检（不依赖浏览器 / THREE / npm）
// 跑：node games/stickyfeet/test-house.mjs
// 覆盖：3 张图纸数据合法 / 建房点在陆地且避开现有设施 / 存档容错 / 缺料提示 /
//       首次盖房扣料 / 建好后换图纸免费 / 坏参数不崩 / cozy.pay 原子扣料 / 存档往返。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

const ctx = vm.createContext({ console, Math, JSON });
for (const f of ['config.js', 'cozy.js', 'house.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'src', f), 'utf8'), ctx, { filename: f });
}
const SF = ctx.SF;
const H = SF.HouseLogic;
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
function keysOf(o) { return (o && typeof o === 'object') ? Object.keys(o).sort().join(',') : String(o); }
function stock(crops, fish) { return { crops: crops || {}, fish: fish || {} }; }

console.log('\n== 1. 图纸数据 ==');
{
  const bs = H.BLUEPRINTS;
  check('3 张图纸', Array.isArray(bs) && bs.length === 3, bs && bs.length);
  const ids = bs.map((b) => b.id).join(',');
  check('id 唯一：cabin / mushroom / seaside', ids === 'cabin,mushroom,seaside', ids);
  const names = bs.map((b) => b.name).join('/');
  check('名字齐全', names === '小木屋/蘑菇屋/海风小屋', names);
  const cropIds = C.CROPS.map((c) => c.id);
  const fishIds = C.FISH.map((f) => f.id);
  let costOk = true;
  let detail = '';
  for (const b of bs) {
    if (!b.name || !b.tagline) { costOk = false; detail += b.id + ':name '; }
    if (!(b.cost.wood > 0)) { costOk = false; detail += b.id + ':wood '; }
    for (const id of Object.keys(b.cost.crops || {})) {
      if (!cropIds.includes(id) || !(b.cost.crops[id] > 0)) { costOk = false; detail += b.id + ':crop:' + id + ' '; }
    }
    for (const id of Object.keys(b.cost.fish || {})) {
      if (!fishIds.includes(id) || !(b.cost.fish[id] > 0)) { costOk = false; detail += b.id + ':fish:' + id + ' '; }
    }
    if (!b.theme || !b.theme.wall || !b.theme.roof || !b.theme.floor) { costOk = false; detail += b.id + ':theme '; }
  }
  check('每张图纸材料/主题字段合法（菜/鱼 id 对得上 cozy 数据表）', costOk, detail || 'ok');
  check('好拿的图纸：小木屋 5 木 + 1 胡萝卜 + 1 草莓',
    eq(bs[0].cost, { wood: 5, crops: { carrot: 1, strawberry: 1 }, fish: {} }));
  check('蘑菇屋 4 木 + 2 南瓜', eq(bs[1].cost, { wood: 4, crops: { pumpkin: 2 }, fish: {} }));
  check('海风小屋 5 木 + 1 小沙丁 + 1 小丑鱼', eq(bs[2].cost, { wood: 5, crops: {}, fish: { sardine: 1, clown: 1 } }));
  check('get 按 id 取图纸', H.get('cabin') === bs[0] && H.get('mushroom') === bs[1] && H.get('seaside') === bs[2]);
  check('get 不认识返回 null', H.get('nope') === null && H.get(null) === null && H.get(undefined) === null);
}

console.log('\n== 2. 建房点 ==');
{
  const lv = SF.FREE;
  const spot = lv.house;
  check('SF.FREE.house 存在', !!(spot && typeof spot.x === 'number' && typeof spot.z === 'number'));
  check('H.spot(level) 读到地图上的点', H.spot(lv).x === spot.x && H.spot(lv).z === spot.z);
  check('兜底点与地图一致', H.spot(null).x === spot.x && H.spot(null).z === spot.z);
  check('建房点在主岛陆地（heightAt===0）', SF.terrainHeight(lv, spot.x, spot.z) === 0,
    'h=' + SF.terrainHeight(lv, spot.x, spot.z));
  const near = (p, r) => Math.hypot(spot.x - p.x, spot.z - p.z) < r;
  const conflicts = [];
  if (near(lv.camp, 3.0)) conflicts.push('camp');
  if (near(lv.spawn, 2.0)) conflicts.push('spawn');
  if (near(lv.axe, 2.0)) conflicts.push('axe');
  if (lv.duang && near(lv.duang, 2.0)) conflicts.push('duang');
  for (const t of lv.trees) if (near(t, 2.6)) conflicts.push('tree');
  for (const s of lv.stars) if (near(s, 2.0)) conflicts.push('star');
  for (const g of C.GARDEN_PLOTS) if (near(g, 2.2)) conflicts.push('garden');
  if (near({ x: 5.5, z: -5.2 }, 3.0)) conflicts.push('base');
  check('建房点避开营地/出生点/斧子/神奇果/树/海星/菜地/基地', conflicts.length === 0, conflicts.join(',') || 'ok');
  check('建房点离岛心 3.5~12m（在空投落点环内，空投要避开它）',
    Math.hypot(spot.x, spot.z) >= 3.5 && Math.hypot(spot.x, spot.z) <= 12,
    Math.hypot(spot.x, spot.z).toFixed(2) + 'm');
}

console.log('\n== 3. 存档容错 ==');
{
  check('null → { built: null }', eq(H.normalize(null), { built: null }));
  check('空对象 → { built: null }', eq(H.normalize({}), { built: null }));
  check('数组 → { built: null }', eq(H.normalize([]), { built: null }));
  check('乱字符串 → { built: null }', eq(H.normalize({ built: 'not-a-house' }), { built: null }));
  check('数字 id → { built: null }', eq(H.normalize({ built: 3 }), { built: null }));
  check('好 id → 保留', eq(H.normalize({ built: 'mushroom' }), { built: 'mushroom' }));
  check('多余字段被丢掉', eq(H.normalize({ built: 'cabin', foo: 1 }), { built: 'cabin' }));
  check('serialize 返回全新对象（不是原引用）', (() => {
    const src = { built: 'seaside' };
    const out = H.serialize(src);
    out.built = null;
    return src.built === 'seaside' && keysOf(out) === 'built';
  })());
}

console.log('\n== 4. 缺料提示 ==');
{
  const all = stock();
  const m0 = H.missingFor(H.get('cabin').cost, 0, all);
  check('0 木 0 菜：3 条缺料提示', m0.length === 3, m0.join('，'));
  check('缺料文案：木头 / 胡萝卜 / 草莓',
    m0[0] === '木头还差 5 根' && m0[1] === '胡萝卜还差 1 个' && m0[2] === '草莓还差 1 个', m0.join('，'));
  const m1 = H.missingFor(H.get('seaside').cost, 5, stock({}, { sardine: 1, clown: 0 }));
  check('鱼只缺小丑鱼', m1.length === 1 && m1[0] === '小丑鱼还差 1 条', m1.join('，'));
  const m2 = H.missingFor(H.get('mushroom').cost, 4, stock({ pumpkin: 2 }));
  check('材料齐了 → []', m2.length === 0);
  check('costText 小木屋', H.costText(H.get('cabin').cost) === '木头 5 · 胡萝卜 1 · 草莓 1',
    H.costText(H.get('cabin').cost));
  check('costText 海风小屋', H.costText(H.get('seaside').cost) === '木头 5 · 小沙丁 1 · 小丑鱼 1',
    H.costText(H.get('seaside').cost));
  check('costText 空材料 → 不用材料', H.costText({ wood: 0, crops: {}, fish: {} }) === '不用材料');
  check('负数/NaN 库存当 0', H.missingFor(H.get('mushroom').cost, NaN, stock({ pumpkin: -3 }))[0] === '木头还差 4 根');
}

console.log('\n== 5. 图纸列表 ==');
{
  const none = H.list(0, stock(), null);
  check('列表 3 项', none.length === 3);
  check('没盖过 & 缺料：全部 affordable=false、isBuilt=false、freeSwitch=false',
    none.every((b) => !b.affordable && !b.isBuilt && !b.freeSwitch));
  check('缺料文案带在列表里', none[0].missing.length === 3, none[0].missing.join('，'));
  const rich = H.list(9, stock({ carrot: 1, strawberry: 1 }), null);
  check('材料够：小木屋 affordable=true', rich[0].affordable === true);
  check('材料够：蘑菇屋/海风小屋仍不够', rich[1].affordable === false && rich[2].affordable === false);
  const built = H.list(0, stock(), { built: 'mushroom' });
  check('已盖好：当前图纸高亮 isBuilt，其余可免费换', built[1].isBuilt === true && built[0].freeSwitch === true &&
    built[2].freeSwitch === true);
  check('已盖好：换图纸不要求材料（affordable 全 true、missing 全空）',
    built.every((b) => b.affordable && b.missing.length === 0));
  const info = H.info({ built: 'cabin' }, 0, stock());
  check('info 返回当前图纸对象', info.built === 'cabin' && info.blueprint === H.get('cabin') && info.list.length === 3);
  check('info 坏存档 → built null', H.info({ built: 'x' }, 0, stock()).built === null);
}

console.log('\n== 6. 盖房 / 换图纸 ==');
{
  const saved = { built: null };
  const noMat = H.build(saved, 'cabin', 0, stock());
  check('缺料不能盖：ok=false、带缺料、存档不变', noMat.ok === false && noMat.missing.length === 3 && saved.built === null,
    noMat.missing.join('，'));
  const bad = H.build(saved, 'nope', 99, stock());
  check('未知图纸：ok=false、不改存档', bad.ok === false && saved.built === null);
  check('坏存档对象不崩', H.build(null, 'cabin', 9, stock()).ok === false &&
    H.build('x', 'cabin', 9, stock()).ok === false && H.build([], 'cabin', 9, stock()).ok === false);

  const ok = H.build(saved, 'cabin', 5, stock({ carrot: 1, strawberry: 1 }));
  check('材料齐：首次盖房 ok、free=false、写进 saved.built',
    ok.ok === true && ok.free === false && saved.built === 'cabin' && ok.blueprint === H.get('cabin'));
  check('首次盖房返回要扣的料', eq(ok.cost, H.get('cabin').cost));
  const again = H.build(saved, 'cabin', 0, stock());
  check('重复盖同一张：same=true、不当作新盖', again.ok === false && again.same === true && saved.built === 'cabin');
  const sw = H.build(saved, 'seaside', 0, stock());
  check('建好后换图纸：免费、不用材料', sw.ok === true && sw.free === true && saved.built === 'seaside');
  check('坏存档直接 build 不崩且不改', (() => {
    const s = { built: null };
    const r = H.build(s, 'mushroom', 0, null);
    return r.ok === false && s.built === null;
  })());
}

console.log('\n== 7. cozy.pay 原子扣料 ==');
{
  const cs = C.create();
  check('新存档库存为空', cs.crops.carrot === 0 && cs.fish.clown === 0);
  C.grant(cs, 'crop', 'carrot', 1);
  C.grant(cs, 'crop', 'strawberry', 0);
  const fail1 = C.pay(cs, H.get('cabin').cost);
  check('草莓不够：整体失败、不扣胡萝卜', fail1.ok === false && cs.crops.carrot === 1, JSON.stringify(fail1.missing));
  C.grant(cs, 'crop', 'strawberry', 2);
  const ok1 = C.pay(cs, H.get('cabin').cost);
  check('材料齐：扣 1 胡萝卜 + 1 草莓（留 1 草莓）', ok1.ok === true && cs.crops.carrot === 0 && cs.crops.strawberry === 1,
    JSON.stringify(cs.crops));
  const fail2 = C.pay(cs, H.get('seaside').cost);
  check('鱼不够：失败、不动库存', fail2.ok === false && cs.crops.strawberry === 1 && cs.fish.sardine === 0);
  C.grant(cs, 'fish', 'sardine', 1);
  C.grant(cs, 'fish', 'clown', 1);
  const ok2 = C.pay(cs, H.get('seaside').cost);
  check('鱼够：扣 1 小沙丁 + 1 小丑鱼', ok2.ok === true && cs.fish.sardine === 0 && cs.fish.clown === 0);
  check('pay 空成本 → ok（不扣东西）', C.pay(cs, { crops: {}, fish: {} }).ok === true);
  check('pay 坏参数不崩', C.pay(null, H.get('cabin').cost).ok === false && C.pay(cs, null).ok === false);
  check('缺料文案带名字和数量', (() => {
    const r = C.pay(cs, H.get('mushroom').cost);
    return r.ok === false && r.missing.some((s) => s.indexOf('南瓜还差 2 个') >= 0);
  })());
}

console.log('\n== 8. 存档往返 ==');
{
  const saved = { built: null };
  H.build(saved, 'mushroom', 4, stock({ pumpkin: 2 }));
  const json = JSON.parse(JSON.stringify(H.serialize(saved)));
  check('JSON 往返后仍保留 built', json.built === 'mushroom');
  const norm = H.normalize(json);
  check('normalize 往返稳定', eq(norm, { built: 'mushroom' }));
  check('house 不进 cozy 存档（各存各的）', !('house' in C.serialize(C.create())));
}

console.log('\n结果: ' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) process.exit(1);
