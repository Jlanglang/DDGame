// test-logic.mjs — 黏脚小岛：纯逻辑自检（不依赖浏览器 / 任何 npm 包）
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

console.log('\n== 1. 三档跳距/跳高（满蓄力）==');
const flat = { terrain: [{ x: 0, z: 0, r: 50, y: 0 }] };
for (let i = 0; i < SF.PRESETS.length; i++) {
  const p = SF.PRESETS[i];
  const J = SF.JUMP;
  const vy = (J.BASE + J.GAIN) * p.jumpPow;
  const vx = J.AIR_SPEED;
  const expectedRange = vx * (2 * vy / J.GRAVITY);
  const expectedApex = (vy * vy) / (2 * J.GRAVITY);
  const r = SF.simJump(flat, 0, 0, Math.PI / 2, i, 1);
  check(p.name + ' 满蓄力落点 = 公式', r.ok && near(r.dist, expectedRange, 0.03), '跳距 ' + r.dist.toFixed(2) + ' / 公式 ' + expectedRange.toFixed(2));
  check(p.name + ' 满蓄力跳高 = 公式', near(r.apex, expectedApex, 0.03), '最高 ' + r.apex.toFixed(2) + ' / 公式 ' + expectedApex.toFixed(2));
}
check('轻快跳距 < 1.6m', SF.simJump(flat, 0, 0, Math.PI / 2, 0, 1).dist < 1.6);
check('黏脚跳距 1.8~2.05m', SF.simJump(flat, 0, 0, Math.PI / 2, 1, 1).dist > 1.8 && SF.simJump(flat, 0, 0, Math.PI / 2, 1, 1).dist < 2.05);
check('超黏跳距 > 2.4m', SF.simJump(flat, 0, 0, Math.PI / 2, 2, 1).dist > 2.4);
check('蓄力 0 时跳距明显更短', SF.simJump(flat, 0, 0, Math.PI / 2, 1, 0).dist < SF.simJump(flat, 0, 0, Math.PI / 2, 1, 1).dist * 0.6);

console.log('\n== 2. 关卡数据完整性 ==');
for (const lv of SF.LEVELS) {
  check('关' + lv.id + ' 名字非空', !!lv.name);
  check('关' + lv.id + ' 可达木头 ≥ 需求', SF.woodTotal(lv) >= lv.need, SF.woodTotal(lv) + ' ≥ ' + lv.need);
  check('关' + lv.id + ' 解锁档位数符合 1/2/3', lv.presets === lv.id, 'presets=' + lv.presets);
  check('关' + lv.id + ' 星星 3 颗', lv.stars.length === 3);
  check('关' + lv.id + ' 出生点在陆地', SF.terrainHeight(lv, lv.spawn.x, lv.spawn.z) >= 0);
  check('关' + lv.id + ' 营地不在水里', SF.terrainHeight(lv, lv.camp.x, lv.camp.z) >= 0);
  check('关' + lv.id + ' 出生点到营地能走到', SF.canWalkStraight(lv, lv.spawn.x, lv.spawn.z, lv.camp.x, lv.camp.z));
  check('关' + lv.id + ' 斧子在陆地', SF.terrainHeight(lv, lv.axe.x, lv.axe.z) >= 0);
  let treesOk = true;
  for (const t of lv.trees) if (SF.terrainHeight(lv, t.x, t.z) < 0) treesOk = false;
  check('关' + lv.id + ' 树都在陆地上', treesOk);
  let starsOk = true;
  for (const s of lv.stars) {
    const g = SF.terrainHeight(lv, s.x, s.z);
    const h = s.y || 0;
    // 星星要么在陆地高度附近（0~1.5m 内），要么悬在空中（不落水）
    if (!((g >= 0 && h >= 0 && Math.abs(h - g) <= 1.5) || (h > 0 && g < 0))) starsOk = false;
  }
  check('关' + lv.id + ' 星星位置合理', starsOk);
  // 每棵树必须在营地可走直线到达的陆地，或存在可跳过去的岛
  check('关' + lv.id + ' 至少 1 棵树从营地走路可到', lv.trees.some((t) => SF.canWalkStraight(lv, lv.camp.x, lv.camp.z, t.x, t.z)));
}

console.log('\n== 3. 地形门槛：跳跃才能过去 ==');
// 关 2：水沟 1.75m，轻快跳不过、黏脚满蓄力能过
{
  const lv = SF.getLevel(2);
  const tk = SF.edgeTakeoff(lv, 0, 1);
  check('关2 水沟宽度 ≈ 1.75m', near(tk.gap, 1.75, 0.05), tk.gap.toFixed(3));
  const quick = SF.simJump(lv, tk.x, tk.z, tk.yaw, 0, 1);
  const sticky = SF.simJump(lv, tk.x, tk.z, tk.yaw, 1, 1);
  const stickyLow = SF.simJump(lv, tk.x, tk.z, tk.yaw, 1, 0.4);
  check('关2 轻快满蓄力跳不过去', !quick.ok, quick.ok ? '落点 ' + quick.x.toFixed(2) : '落水');
  check('关2 黏脚满蓄力能到对岸', sticky.ok && SF.terrainHeight(lv, sticky.x, sticky.z) === 0, sticky.ok ? '落点 x=' + sticky.x.toFixed(2) : '落水');
  check('关2 黏脚只蓄 40% 力跳不过去', !stickyLow.ok);
}
// 关 3：高台 h=1.5，轻快上不去、黏脚满蓄力能上；远岛 2.3m，黏脚跳不过、超黏能过
{
  const lv = SF.getLevel(3);
  const P = lv.terrain[1];
  const M = lv.terrain[0];
  const dirx = (M.x - P.x), dirz = (M.z - P.z);
  const dl = Math.hypot(dirx, dirz);
  const ux = dirx / dl, uz = dirz / dl;
  // 起跳点在高台边缘外侧（主岛地面上）
  const tx = P.x + ux * (P.r + 0.03);
  const tz = P.z + uz * (P.r + 0.03);
  const yaw = Math.atan2(-ux, -uz);
  check('关3 高台起跳点在主岛', SF.terrainHeight(lv, tx, tz) === 0);
  const quick = SF.simJump(lv, tx, tz, yaw, 0, 1);
  const sticky = SF.simJump(lv, tx, tz, yaw, 1, 1);
  check('关3 轻快满蓄力上不了高台', !quick.ok || quick.y < 1.5, quick.ok ? '落点 y=' + quick.y : '落水');
  check('关3 黏脚满蓄力能上高台', sticky.ok && sticky.y === 1.5, sticky.ok ? '落点 y=' + sticky.y : '落水');
  const tk = SF.edgeTakeoff(lv, 0, 2);
  check('关3 远岛水沟 ≈ 2.3m', near(tk.gap, 2.3, 0.05), tk.gap.toFixed(3));
  const s2 = SF.simJump(lv, tk.x, tk.z, tk.yaw, 1, 1);
  const s3 = SF.simJump(lv, tk.x, tk.z, tk.yaw, 2, 1);
  const s3low = SF.simJump(lv, tk.x, tk.z, tk.yaw, 2, 0.6);
  check('关3 黏脚满蓄力跳不到远岛', !s2.ok);
  check('关3 超黏满蓄力能到远岛', s3.ok && SF.terrainHeight(lv, s3.x, s3.z) === 0, s3.ok ? '落点 x=' + s3.x.toFixed(2) : '落水');
  check('关3 超黏只蓄 60% 力跳不到远岛', !s3low.ok);
  // 从高台走到主岛会掉下去（should not be blocked）
  check('关3 营地到高台不能直线走', !SF.canWalkStraight(lv, lv.camp.x, lv.camp.z, P.x, P.z));
  check('关2 主岛到对岸不能直线走', !SF.canWalkStraight(SF.getLevel(2), SF.getLevel(2).camp.x, SF.getLevel(2).camp.z, 6.5, 1.6));
}

console.log('\n== 4. 存档默认值 ==');
{
  const s = SF.defaultSave();
  check('初始只解锁第 1 关', s.unlocked === 1);
  check('初始没有最好成绩', Object.keys(s.best).length === 0);
  check('初始不静音', s.muted === false);
}

console.log('\n结果: ' + pass + ' passed, ' + fail + ' failed');
if (fail > 0) process.exit(1);
