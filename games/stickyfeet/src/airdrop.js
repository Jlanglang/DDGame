// 黏脚小岛 · P3 随机空投：小飞机横穿岛屿 → 投下带降落伞的物资箱 → 落地后玩家来开
// - SF.AirdropLogic：纯数据 + 状态机（不依赖 THREE，node vm 可直接单测）
// - SF.createAirdrop(scene, world, level)：全程序化低模视觉（零外链、零贴图），
//   状态与 AirdropLogic 共用同一份纯对象；game.js 只调下面的出口。
// 脚本加载顺序：config.js → ... → world.js → cozy.js → airdrop.js → game.js
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};
  var THREE = root.THREE;

  // ============================================================
  // 一、纯逻辑 SF.AirdropLogic
  // ============================================================
  // 节奏（秒）
  var FIRST_DELAY = 25;      // 开局约 25s 来第一趟
  var INTERVAL_MIN = 70;     // 开箱后 70~110s 下一趟
  var INTERVAL_MAX = 110;
  var FLIGHT_TIME = 6.5;     // 飞机横穿全岛所需时间
  var DROP_AT = 0.55;        // 飞过 55% 航程时投箱
  var FALL_SPEED = 2.4;      // 箱子伞降速度 m/s
  var PLANE_ALT = 9;         // 飞机高度 m

  // 航线：起终点在岛外约 ±35m，航线中点离岛心 ≤3m（保证横穿主岛上空）
  var ROUTE_CENTER_R = 3;
  var ROUTE_REACH = 35;
  var PLANE_ALT_JITTER = 1.5;

  // 落点：主岛陆地 heightAt===0，岛心半径 3.5~12m；
  // 避开营地 >2.5m、树 >1.2m、出生点/斧子 >1.2m、4 块菜地 >1.5m。
  // 基地点 (5.5,-5.2) 在高台上，由 heightAt===0 自然排除，不用单独判断。
  var DROP_R_MIN = 3.5;
  var DROP_R_MAX = 12;
  var DROP_TRIES = 40;
  var AVOID_CAMP = 2.5;
  var AVOID_TREE = 1.2;
  var AVOID_SPAWN = 1.2;
  var AVOID_AXE = 1.2;
  var AVOID_GARDEN = 1.5;
  var AVOID_HOUSE = 3.0;
  var LAST_RESORT_X = 0;
  var LAST_RESORT_Z = -8.5;

  // 开箱奖励：木头 35% / 菜 35% / 鱼 30%
  var REWARD_WOOD = 0.35;
  var REWARD_CROP = 0.35;
  var REWARD_FISH = 0.30;
  var WOOD_N = 3;
  var CROP_N = 1;
  var FISH_N = 1;

  // 没有 cozy.js / config.js 时的兜底数据（正常加载顺序下走 SF.CozyLogic / SF.FREE）
  var DEF_CROPS = [
    { id: 'carrot', name: '胡萝卜' },
    { id: 'strawberry', name: '草莓' },
    { id: 'pumpkin', name: '南瓜' }
  ];
  var DEF_FISH = [
    { id: 'sardine', name: '小沙丁', weight: 46 },
    { id: 'clown', name: '小丑鱼', weight: 30 },
    { id: 'puffer', name: '河豚', weight: 17 },
    { id: 'moonfish', name: '月光鱼', weight: 7 }
  ];
  var DEF_GARDEN = [
    { x: -3.95, z: 3.15 }, { x: -2.95, z: 3.15 },
    { x: -3.95, z: 4.15 }, { x: -2.95, z: 4.15 }
  ];
  var DEF_FREE = {
    spawn: { x: 0.5, z: 7.4 },
    camp: { x: -6.5, z: 4.5 },
    axe: { x: 2.2, z: 3.2 },
    house: { x: -8.8, z: -1.8 },
    trees: [
      { x: 8.8, z: 3.8 }, { x: 11.4, z: -1.6 }, { x: -9.8, z: -6.4 },
      { x: -3.4, z: 10.6 }, { x: 6.0, z: -9.8 }, { x: 7.8, z: -4.0 },
      { x: -14.2, z: 18.7 }, { x: -11.2, z: 15.6 }, { x: 16.2, z: 12.4 },
      { x: 18.2, z: 13.6 }
    ]
  };

  // ---------- 小工具 ----------
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function rand01(rng) {
    var r = rng();
    if (!isNum(r)) r = 0;
    return clamp(r, 0, 1);
  }
  function getRng(state) {
    return state && typeof state._rng === 'function' ? state._rng : Math.random;
  }

  function levelFor(ctx) {
    if (ctx && ctx.level && typeof ctx.level === 'object') return ctx.level;
    if (SF.FREE && typeof SF.FREE === 'object') return SF.FREE;
    return DEF_FREE;
  }
  function cropList() {
    var c = SF.CozyLogic && SF.CozyLogic.CROPS;
    return (Array.isArray(c) && c.length) ? c : DEF_CROPS;
  }
  function fishList() {
    var f = SF.CozyLogic && SF.CozyLogic.FISH;
    return (Array.isArray(f) && f.length) ? f : DEF_FISH;
  }
  function gardenList() {
    var g = SF.CozyLogic && SF.CozyLogic.GARDEN_PLOTS;
    return (Array.isArray(g) && g.length) ? g : DEF_GARDEN;
  }

  // 落点用的高度函数：优先 ctx.heightAt（调用方传 world.heightAt），
  // 其次用 SF.terrainHeight(ctx.level || SF.FREE)；都没有就返回 null（按 0 处理）。
  function heightFnFor(ctx) {
    if (ctx && typeof ctx.heightAt === 'function') return ctx.heightAt;
    var lv = levelFor(ctx);
    if (lv && Array.isArray(lv.terrain) && typeof SF.terrainHeight === 'function') {
      return function (x, z) { return SF.terrainHeight(lv, x, z); };
    }
    return null;
  }

  function avoidFor(ctx) {
    var lv = levelFor(ctx);
    var f = DEF_FREE;
    var camp = (lv && lv.camp && isNum(lv.camp.x) && isNum(lv.camp.z)) ? lv.camp : f.camp;
    var spawn = (lv && lv.spawn && isNum(lv.spawn.x) && isNum(lv.spawn.z)) ? lv.spawn : f.spawn;
    var axe = (lv && lv.axe && isNum(lv.axe.x) && isNum(lv.axe.z)) ? lv.axe : f.axe;
    var house = (lv && lv.house && isNum(lv.house.x) && isNum(lv.house.z)) ? lv.house : f.house;
    var trees = (lv && Array.isArray(lv.trees)) ? lv.trees : f.trees;
    return { camp: camp, spawn: spawn, axe: axe, trees: trees, garden: gardenList(), house: house };
  }

  // 距离 <= radius 视为踩到（要求严格大于）
  function hits(x, z, pt, radius) {
    if (!pt || !isNum(pt.x) || !isNum(pt.z)) return false;
    var dx = x - pt.x, dz = z - pt.z;
    return dx * dx + dz * dz <= radius * radius;
  }

  function spotOk(x, z, heightFn, avoid) {
    var d2 = x * x + z * z;
    if (d2 < DROP_R_MIN * DROP_R_MIN || d2 > DROP_R_MAX * DROP_R_MAX) return false;
    // 主岛陆地（y=0）：水(-999) / 高台(1.5) / 别的地形都排除
    if (heightFn) {
      var h = heightFn(x, z);
      if (h !== 0) return false;
    }
    if (hits(x, z, avoid.camp, AVOID_CAMP)) return false;
    if (hits(x, z, avoid.spawn, AVOID_SPAWN)) return false;
    if (hits(x, z, avoid.axe, AVOID_AXE)) return false;
    if (hits(x, z, avoid.house, AVOID_HOUSE)) return false;
    var i;
    for (i = 0; i < avoid.trees.length; i++) {
      if (hits(x, z, avoid.trees[i], AVOID_TREE)) return false;
    }
    for (i = 0; i < avoid.garden.length; i++) {
      if (hits(x, z, avoid.garden[i], AVOID_GARDEN)) return false;
    }
    return true;
  }

  // 随机挑落点：先试 DROP_TRIES 次（岛心圆环内随机），都不合法则扫描一圈候选点兜底；
  // 兜底仍找不到（正常地形不会）才退到固定安全点 (0,-8.5)。
  function pickDropSpot(ctx, rng) {
    var heightFn = heightFnFor(ctx);
    var avoid = avoidFor(ctx);
    var i, a, r, x, z;
    for (i = 0; i < DROP_TRIES; i++) {
      a = rand01(rng) * Math.PI * 2;
      r = DROP_R_MIN + rand01(rng) * (DROP_R_MAX - DROP_R_MIN);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
      if (spotOk(x, z, heightFn, avoid)) return { x: x, z: z, y: 0 };
    }
    var valid = [];
    for (var ri = 0; ri < 12; ri++) {
      var rad = 4 + ri * 0.7;
      for (var ai = 0; ai < 24; ai++) {
        var ang = ai * Math.PI * 2 / 24;
        var fx = Math.cos(ang) * rad;
        var fz = Math.sin(ang) * rad;
        if (spotOk(fx, fz, heightFn, avoid)) valid.push({ x: fx, z: fz });
      }
    }
    if (valid.length) {
      var idx = Math.floor(rand01(rng) * valid.length);
      if (idx >= valid.length) idx = valid.length - 1;
      if (idx < 0) idx = 0;
      return { x: valid[idx].x, z: valid[idx].z, y: 0 };
    }
    var ly = heightFn ? heightFn(LAST_RESORT_X, LAST_RESORT_Z) : 0;
    if (!(ly >= 0)) ly = 0;
    return { x: LAST_RESORT_X, z: LAST_RESORT_Z, y: ly };
  }

  // 航线：随机方向横穿主岛上空；中点落在离岛心 ≤ROUTE_CENTER_R 的圆内，
  // 起终点在岛外约 ±ROUTE_REACH（远在 r15 主岛外）。
  // 注意 rng 调用顺序固定：航向角 → 中点极角 → 中点半径 → 起点高度 → 终点高度（共 5 次）。
  function makeRoute(rng) {
    var ang = rand01(rng) * Math.PI * 2;
    var dx = Math.cos(ang);
    var dz = Math.sin(ang);
    var ca = rand01(rng) * Math.PI * 2;
    var cr = rand01(rng) * ROUTE_CENTER_R;
    var cx = Math.cos(ca) * cr;
    var cz = Math.sin(ca) * cr;
    var y0 = PLANE_ALT + (rand01(rng) * 2 - 1) * PLANE_ALT_JITTER;
    var y1 = PLANE_ALT + (rand01(rng) * 2 - 1) * PLANE_ALT_JITTER;
    return {
      sx: cx - dx * ROUTE_REACH, sz: cz - dz * ROUTE_REACH,
      ex: cx + dx * ROUTE_REACH, ez: cz + dz * ROUTE_REACH,
      dx: dx, dz: dz, y0: y0, y1: y1
    };
  }

  function setPlaneProgress(state, p) {
    var dir = state.dir;
    var plane = state.plane;
    if (!dir || !plane) return;
    var k = clamp(p, 0, 1);
    plane.progress = k;
    plane.x = dir.sx + (dir.ex - dir.sx) * k;
    plane.y = dir.y0 + (dir.y1 - dir.y0) * k;
    plane.z = dir.sz + (dir.ez - dir.sz) * k;
  }

  function normalizeState(state) {
    if (state.phase !== 'idle' && state.phase !== 'flying' && state.phase !== 'landed') {
      state.phase = 'idle';
      state.dir = null;
      state.plane = null;
      state.crate = null;
      state.timer = FIRST_DELAY;
    }
    if (!isNum(state.timer) || state.timer < 0) state.timer = 0;
    if (!isNum(state.t)) state.t = 0;
  }

  function startFlight(state, events) {
    var dir = makeRoute(getRng(state));
    state.phase = 'flying';
    state.timer = 0;
    state.dir = dir;
    state.plane = { x: dir.sx, y: dir.y0, z: dir.sz, progress: 0 };
    state.crate = null;
    if (events) events.push({ type: 'plane-start' });
  }

  function dropCrate(state, ctx, events) {
    var spot = pickDropSpot(ctx, getRng(state));
    var planeY = state.plane && isNum(state.plane.y) ? state.plane.y : PLANE_ALT;
    var groundY = isNum(spot.y) ? spot.y : 0;
    if (planeY < groundY) planeY = groundY;
    state.crate = { x: spot.x, y: groundY, z: spot.z, fallY: planeY };
    events.push({ type: 'drop', x: spot.x, z: spot.z });
  }

  function landCrate(state, events) {
    var c = state.crate;
    if (!c) return;
    c.fallY = c.y;
    state.phase = 'landed';
    state.plane = null;
    state.dir = null;
    events.push({ type: 'crate-landed', x: c.x, z: c.z });
  }

  // 推进飞机 / 下落中的箱子 t 秒（不处理事件，调用方保证 t 不越过下一个事件点）
  function advanceWorld(state, t) {
    if (!(t > 0)) return;
    if (state.plane && state.plane.progress < 1) {
      setPlaneProgress(state, Math.min(1, state.plane.progress + t / FLIGHT_TIME));
    }
    if (state.crate) {
      var nextY = state.crate.fallY - FALL_SPEED * t;
      state.crate.fallY = nextY < state.crate.y ? state.crate.y : nextY;
    }
  }

  // 推进 flying 阶段，按“下一个事件”分段，保证大 dt 也能把 drop / 落地按顺序触发
  function advanceFlying(state, dt, ctx, events) {
    var left = dt;
    var guard = 0;
    while (state.phase === 'flying' && guard++ < 32) {
      var dropT = Infinity;
      if (!state.crate && state.plane && state.plane.progress < DROP_AT) {
        dropT = (DROP_AT - state.plane.progress) * FLIGHT_TIME;
        if (dropT < 0) dropT = 0;
      }
      var endT = Infinity;
      if (state.plane && state.plane.progress < 1) {
        endT = (1 - state.plane.progress) * FLIGHT_TIME;
        if (endT < 0) endT = 0;
      }
      var landT = Infinity;
      if (state.crate) {
        if (state.crate.fallY - state.crate.y <= 1e-9) {
          landT = 0;
        } else {
          landT = (state.crate.fallY - state.crate.y) / FALL_SPEED;
        }
      }
      var nextT = Math.min(dropT, endT, landT);
      if (nextT === Infinity) {
        // 飞机、箱子都没了却还在 flying：脏状态，回 idle，别卡死
        state.phase = 'idle';
        state.timer = 0;
        state.dir = null;
        state.plane = null;
        state.crate = null;
        break;
      }
      var kind = 'land';
      if (dropT <= endT && dropT <= landT) kind = 'drop';
      else if (endT <= landT) kind = 'end';

      if (nextT > left + 1e-9) {
        advanceWorld(state, left);
        left = 0;
        break;
      }
      if (nextT > 1e-9) {
        advanceWorld(state, nextT);
        left -= nextT;
        if (left < 0) left = 0;
      }

      // 处理此刻的事件；同一时刻并列时按 投箱 → 飞机离场 → 落地 顺序
      if (kind === 'drop') {
        if (state.plane) setPlaneProgress(state, DROP_AT);
        dropCrate(state, ctx, events);
      } else if (kind === 'end') {
        if (state.plane) setPlaneProgress(state, 1);
        state.plane = null;
        state.dir = null;
      } else {
        landCrate(state, events);
      }
    }
    return dt - left;
  }

  function create(rng) {
    var r = typeof rng === 'function' ? rng : Math.random;
    var state = { phase: 'idle', timer: FIRST_DELAY, t: 0, dir: null, plane: null, crate: null };
    // rng 挂成不可枚举，JSON.stringify 不带函数；从 JSON 恢复后自动退回 Math.random
    Object.defineProperty(state, '_rng', {
      value: r, enumerable: false, writable: true, configurable: true
    });
    return state;
  }

  function update(state, dt, ctx) {
    var events = [];
    if (!state || typeof state !== 'object') return events;
    normalizeState(state);
    var step = (isNum(dt) && dt > 0) ? dt : 0;
    state.t += step;
    var remain = step;
    // 已经到点（或手改 timer<=0）→ 立刻起飞
    if (state.phase === 'idle' && state.timer <= 0) startFlight(state, events);

    var guard = 0;
    while (remain > 1e-9 && guard++ < 8) {
      if (state.phase === 'idle') {
        // 倒计时还没走完：只扣 timer。留 1e-9 容差，避免 25 - 24.99 之类的浮点误差
        // 让“刚好到点”的那一步被误判成还差一点点。
        if (state.timer > remain + 1e-9) {
          state.timer -= remain;
          remain = 0;
          break;
        }
        var used = state.timer > 0 ? state.timer : 0;
        state.timer = 0;
        remain -= used;
        startFlight(state, events);
        if (remain <= 1e-9) break;
      } else if (state.phase === 'flying') {
        var consumed = advanceFlying(state, remain, ctx, events);
        remain -= consumed;
        if (consumed <= 1e-9) break;
      } else {
        break; // landed：箱子一直留着等玩家开
      }
    }
    return events;
  }

  // 开箱：只有 landed 且箱子坐标完整时可开；奖励权重 木 35% / 菜 35% / 鱼 30%
  function rollReward(rng) {
    var r = rand01(rng);
    if (r < REWARD_WOOD) {
      return { type: 'wood', n: WOOD_N, label: '木头 ×' + WOOD_N };
    }
    if (r < REWARD_WOOD + REWARD_CROP) {
      var crops = cropList();
      var ci = Math.floor(rand01(rng) * crops.length);
      if (ci >= crops.length) ci = crops.length - 1;
      if (ci < 0) ci = 0;
      var c = crops[ci];
      return { type: 'crop', id: c.id, n: CROP_N, label: c.name + ' ×' + CROP_N };
    }
    var fish = fishList();
    var weights = [];
    var total = 0;
    var i;
    for (i = 0; i < fish.length; i++) {
      var w = (isNum(fish[i].weight) && fish[i].weight > 0) ? fish[i].weight : 1;
      weights.push(w);
      total += w;
    }
    var roll = rand01(rng) * total;
    var chosen = fish[fish.length - 1];
    for (i = 0; i < fish.length; i++) {
      roll -= weights[i];
      if (roll < 0) { chosen = fish[i]; break; }
    }
    return { type: 'fish', id: chosen.id, n: FISH_N, label: chosen.name + ' ×' + FISH_N };
  }

  function open(state) {
    if (!state || typeof state !== 'object') return { ok: false };
    if (state.phase !== 'landed') return { ok: false };
    if (!cratePos(state)) return { ok: false };
    var rng = getRng(state);
    var reward = rollReward(rng);
    state.phase = 'idle';
    state.crate = null;
    state.plane = null;
    state.dir = null;
    state.timer = INTERVAL_MIN + rand01(rng) * (INTERVAL_MAX - INTERVAL_MIN);
    return { ok: true, reward: reward };
  }

  // 调试 / 测试：忽略 timer 立刻开始飞行；flying 中不重复触发。
  // 允许在 landed 时强制再来一趟（会丢掉还没开的旧箱子），返回是否成功起飞。
  function forceSpawn(state, ctx) {
    if (!state || typeof state !== 'object') return false;
    normalizeState(state);
    if (state.phase === 'flying') return false;
    startFlight(state, null);
    return true;
  }

  // 仅落地后可取：{x, y, z}（y 是地面高度）
  function cratePos(state) {
    if (!state || state.phase !== 'landed' || !state.crate) return null;
    var c = state.crate;
    if (!isNum(c.x) || !isNum(c.y) || !isNum(c.z)) return null;
    return { x: c.x, y: c.y, z: c.z };
  }

  function getState(state) {
    if (!state || typeof state !== 'object') {
      return { phase: 'idle', timer: 0, crate: null, plane: null };
    }
    var phase = (state.phase === 'flying' || state.phase === 'landed') ? state.phase : 'idle';
    var timer = (isNum(state.timer) && state.timer > 0) ? state.timer : 0;
    var plane = null;
    if (state.plane && isNum(state.plane.x) && isNum(state.plane.y) && isNum(state.plane.z)) {
      plane = {
        x: state.plane.x,
        y: state.plane.y,
        z: state.plane.z,
        progress: isNum(state.plane.progress) ? clamp(state.plane.progress, 0, 1) : 0
      };
    }
    return { phase: phase, timer: timer, crate: cratePos(state), plane: plane };
  }

  var AirdropLogic = {};
  AirdropLogic.FIRST_DELAY = FIRST_DELAY;
  AirdropLogic.INTERVAL_MIN = INTERVAL_MIN;
  AirdropLogic.INTERVAL_MAX = INTERVAL_MAX;
  AirdropLogic.FLIGHT_TIME = FLIGHT_TIME;
  AirdropLogic.DROP_AT = DROP_AT;
  AirdropLogic.FALL_SPEED = FALL_SPEED;
  AirdropLogic.PLANE_ALT = PLANE_ALT;
  AirdropLogic.ROUTE_REACH = ROUTE_REACH;
  AirdropLogic.ROUTE_CENTER_R = ROUTE_CENTER_R;
  AirdropLogic.PLANE_ALT_JITTER = PLANE_ALT_JITTER;
  AirdropLogic.DROP_R_MIN = DROP_R_MIN;
  AirdropLogic.DROP_R_MAX = DROP_R_MAX;
  AirdropLogic.DROP_TRIES = DROP_TRIES;
  AirdropLogic.AVOID_CAMP = AVOID_CAMP;
  AirdropLogic.AVOID_TREE = AVOID_TREE;
  AirdropLogic.AVOID_SPAWN = AVOID_SPAWN;
  AirdropLogic.AVOID_AXE = AVOID_AXE;
  AirdropLogic.AVOID_GARDEN = AVOID_GARDEN;
  AirdropLogic.AVOID_HOUSE = AVOID_HOUSE;
  AirdropLogic.REWARD_WOOD = REWARD_WOOD;
  AirdropLogic.REWARD_CROP = REWARD_CROP;
  AirdropLogic.REWARD_FISH = REWARD_FISH;
  AirdropLogic.WOOD_N = WOOD_N;
  AirdropLogic.CROP_N = CROP_N;
  AirdropLogic.FISH_N = FISH_N;
  AirdropLogic.create = create;
  AirdropLogic.update = update;
  AirdropLogic.open = open;
  AirdropLogic.forceSpawn = forceSpawn;
  AirdropLogic.cratePos = cratePos;
  AirdropLogic.getState = getState;
  SF.AirdropLogic = AirdropLogic;

  // ============================================================
  // 二、视觉层：SF.createAirdrop(scene, world, level)
  //     全程序化低模（圆/锥/盒/线），零外链、零贴图；
  //     不往 world.pickList 里塞东西（主控按 cratePos() 做 E / 提示条互动）。
  // ============================================================
  SF.createAirdrop = function (scene, world, level) {
    if (!THREE || !scene || typeof scene.add !== 'function') return null;

    var state = AirdropLogic.create();
    var disposed = false;
    var clock = 0;
    var night = 0;
    var dropStart = null;   // 本次投箱时飞机所在点（仅视觉：伞降横漂的起点）

    // ---------- duang 手感参数（只影响视觉，不改逻辑层任何坐标/事件/时序/接口） ----------
    // 飞机：轻微上下浮动 + 侧倾 / 点头 / 机头轻晃 + 螺旋桨转速
    var PLANE_BOB = 0.16;         // 上下浮动幅度 m
    var PLANE_BOB_W = 2.6;        // 主浮动角速度 rad/s
    var PLANE_BOB_W2 = 4.4;       // 叠加的次浮动角速度（更 Q）
    var PLANE_ROLL = 0.10;        // 左右轻摆 rad
    var PLANE_PITCH = 0.055;      // 前后点头 rad
    var PLANE_YAW_WOBBLE = 0.035; // 机头轻晃 rad
    var PLANE_PROP_SPIN = 36;     // 螺旋桨转速 rad/s

    // 物资箱落地：压扁一下 → 弹起 → 再压一下 → 再弹一下 → 回正（阻尼余弦弹簧）
    var LAND_BOUNCE_T = 0.34;     // 一次「落地 → 弹起 → 再落地」的周期 s
    var LAND_SQUASH = 0.32;       // 压扁幅度：1 - 0.32 = 压到 68%
    var LAND_SQUASH_DAMP = 4.2;   // 压扁回弹衰减（决定弹几下）
    var LAND_HOP_H = 0.28;        // 弹起高度 m
    var LAND_HOP_DAMP = 3.0;      // 弹起高度衰减
    var LAND_WOBBLE = 0.06;       // 落地歪一下 rad
    var LAND_DUANG_TIME = 1.02;   // = 3 × LAND_BOUNCE_T，之后完全回正
    var FX_DT_CAP = 0.1;          // 低帧率时单帧最多推进的动画时间（落地/开箱共用，防跳帧、防漂移）
    var LAND_TIME_MAX = 2.0;      // 落地计时上限（纯视觉）
    var LAND_SQUASH_WIDE = 0.55;  // 压扁时横向鼓出比例（保持体积感）
    var LAND_SQUASH_MIN = 0.55;   // 压扁 / 拉伸安全夹取，避免穿地或夸张
    var LAND_SQUASH_MAX = 1.35;
    var LAND_WIDE_MIN = 0.65;
    var LAND_WIDE_MAX = 1.4;

    // 降落伞：落地后先软一下，再带一点过冲地塌到箱顶（延迟 + 软弹簧）
    var CHUTE_Y = 1.95;
    var CHUTE_DELAY = 0.14;       // 落地后延迟多久开始塌
    var CHUTE_COLLAPSE = 0.52;    // 塌伞时长 s
    var CHUTE_SOFT_DAMP = 4.2;    // 软塌弹簧衰减
    var CHUTE_SOFT_FREQ = 4.4;    // 软塌弹簧频率（收尾带一点回弹）
    var CHUTE_DROP = 0.68;        // 伞心向箱顶落下的比例
    var CHUTE_SHRINK = 0.66;      // 伞盖水平收拢比例
    var CHUTE_FLATTEN = 0.86;     // 伞盖垂直压扁比例
    var CHUTE_SWAY = 0.14;        // 塌伞时摇摆 rad
    var CHUTE_SWAY_W1 = 9.0;
    var CHUTE_SWAY_W2 = 7.0;
    var CHUTE_FOLLOW = 1.0;       // 伞随箱顶起伏（1 = 绳端始终贴着箱顶一起 duang）

    // 开箱：逻辑立刻清空，视觉先蓄力压扁 → 弹起拉伸 → 缩小消失（约 0.3s）+ 小星屑
    var OPEN_FX_TIME = 0.30;
    var OPEN_SQUASH = 0.22;       // 蓄力压扁
    var OPEN_POP = 0.34;          // 弹起拉伸
    var OPEN_HOP = 0.24;          // 弹起高度 m
    var OPEN_SPIN = 0.22;         // 弹起时歪一下 rad
    var OPEN_SHRINK_AT = 0.72;    // 从 72% 开始缩小退场
    var OPEN_SPARK_N = 8;         // 小星屑数量
    var OPEN_SPARK_R = 1.05;      // 水平散开半径 m
    var OPEN_SPARK_UP_MIN = 1.1;  // 上抛高度范围 m
    var OPEN_SPARK_UP_MAX = 1.9;
    var OPEN_SPARK_ARC = 0.9;     // 星屑上抛后的回落
    var OPEN_SPARK_SIZE_MIN = 0.085;
    var OPEN_SPARK_SIZE_MAX = 0.15;

    // 视觉动画状态
    var landT = 0;                // 本次落地后经过的动画时间
    var landStartPending = true;  // 刚落地第一帧：先显示最大压扁
    var openFx = { active: false, t: 0, x: 0, y: 0, z: 0, serial: 0 };

    var root = new THREE.Group();
    root.name = 'airdrop';
    scene.add(root);

    // 资源账本：几何 / 材质统一登记，dispose 时一起清
    var geos = [];
    var mats = [];
    function tg(g) { geos.push(g); return g; }
    function tm(m) { mats.push(m); return m; }

    function groundAt(x, z) {
      var y;
      if (world && typeof world.heightAt === 'function') y = world.heightAt(x, z);
      else if (level && Array.isArray(level.terrain) && typeof SF.terrainHeight === 'function') y = SF.terrainHeight(level, x, z);
      else y = 0;
      if (!isNum(y) || y < 0) y = 0;
      return y;
    }
    // 逻辑层优先吃 world.heightAt；没有就让它退回 SF.terrainHeight(level || SF.FREE)
    var logicCtx = {
      heightAt: (world && typeof world.heightAt === 'function') ? world.heightAt : null,
      level: level || SF.FREE || null
    };

    // ---------- 材质（共享） ----------
    var M = {
      planeBody: tm(new THREE.MeshLambertMaterial({ color: 0xef5b4c, flatShading: true })),
      planeCream: tm(new THREE.MeshLambertMaterial({ color: 0xfff1d6, flatShading: true })),
      planeBlue: tm(new THREE.MeshLambertMaterial({ color: 0x5ab8e8, flatShading: true })),
      planeDark: tm(new THREE.MeshLambertMaterial({ color: 0x454150, flatShading: true })),
      planeYellow: tm(new THREE.MeshLambertMaterial({ color: 0xffd166, flatShading: true })),
      light: tm(new THREE.MeshBasicMaterial({ color: 0xfff3b0, fog: false })),
      crateWood: tm(new THREE.MeshLambertMaterial({ color: 0xc98f52, flatShading: true })),
      crateWoodDark: tm(new THREE.MeshLambertMaterial({ color: 0x9c6b3a, flatShading: true })),
      strap: tm(new THREE.MeshLambertMaterial({ color: 0xffcf5c, flatShading: true })),
      chute: tm(new THREE.MeshLambertMaterial({ color: 0xff8a5c, side: THREE.DoubleSide, flatShading: true })),
      chuteStripe: tm(new THREE.MeshLambertMaterial({ color: 0xfff1d6, side: THREE.DoubleSide, flatShading: true })),
      rope: tm(new THREE.LineBasicMaterial({ color: 0xf7ecd2 })),
      ring: tm(new THREE.MeshBasicMaterial({
        color: 0xfff0a8, transparent: true, opacity: 0.7, depthWrite: false,
        side: THREE.DoubleSide, fog: false
      })),
      beam: tm(new THREE.MeshBasicMaterial({
        color: 0xffe9a0, transparent: true, opacity: 0.14, depthWrite: false,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false
      })),
      gem: tm(new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.95, fog: false }))
    };

    // 所有方块共用一个单位盒几何，mesh.scale 调尺寸（少建几何、省内存）
    var unitBox = tg(new THREE.BoxGeometry(1, 1, 1));
    function box(parent, w, h, d, mat, x, y, z, cast) {
      var m = new THREE.Mesh(unitBox, mat);
      m.scale.set(w, h, d);
      m.position.set(x || 0, y || 0, z || 0);
      if (cast) m.castShadow = true;
      parent.add(m);
      return m;
    }
    function mesh(parent, geo, mat, x, y, z, cast) {
      var m = new THREE.Mesh(geo, mat);
      m.position.set(x || 0, y || 0, z || 0);
      if (cast) m.castShadow = true;
      parent.add(m);
      return m;
    }

    // ============================================================
    // 2.1 小飞机：机身 + 机翼 + 尾翼 + 转动螺旋桨（机头朝 +Z）
    // ============================================================
    var planeG = new THREE.Group();
    planeG.name = 'airdrop-plane';
    root.add(planeG);

    var fuselage = mesh(planeG, tg(new THREE.CylinderGeometry(0.2, 0.23, 1.5, 8)), M.planeBody, 0, 0, 0, true);
    fuselage.rotation.x = Math.PI / 2;
    var nose = mesh(planeG, tg(new THREE.ConeGeometry(0.21, 0.42, 8)), M.planeCream, 0, 0, 0.96, true);
    nose.rotation.x = Math.PI / 2;
    var canopy = mesh(planeG, tg(new THREE.SphereGeometry(0.19, 7, 5)), M.planeBlue, 0, 0.17, 0.28, false);
    canopy.scale.set(0.95, 0.7, 1.45);
    // 主翼 + 翼尖
    box(planeG, 3.0, 0.07, 0.62, M.planeCream, 0, 0.02, 0.04, true);
    box(planeG, 0.34, 0.09, 0.64, M.planeBody, -1.32, 0.02, 0.04, false);
    box(planeG, 0.34, 0.09, 0.64, M.planeBody, 1.32, 0.02, 0.04, false);
    // 尾翼：垂直尾翼 + 水平尾翼
    box(planeG, 0.07, 0.56, 0.36, M.planeBody, 0, 0.34, -0.62, true);
    box(planeG, 1.0, 0.06, 0.34, M.planeCream, 0, 0.1, -0.68, true);
    // 翼尖小灯（两道暖黄）
    mesh(planeG, tg(new THREE.SphereGeometry(0.055, 6, 4)), M.light, -1.48, 0.07, 0.08, false);
    mesh(planeG, tg(new THREE.SphereGeometry(0.055, 6, 4)), M.light, 1.48, 0.07, 0.08, false);

    // 螺旋桨（绕 Z 轴转）
    var propG = new THREE.Group();
    propG.name = 'airdrop-prop';
    propG.position.set(0, 0, 1.2);
    planeG.add(propG);
    var hub = mesh(propG, tg(new THREE.ConeGeometry(0.1, 0.22, 6)), M.planeDark, 0, 0, 0.08, false);
    hub.rotation.x = Math.PI / 2;
    var bladeGeo = tg(new THREE.BoxGeometry(0.075, 0.76, 0.035));
    mesh(propG, bladeGeo, M.planeYellow, 0, 0, 0.02, false);
    var blade2 = mesh(propG, bladeGeo, M.planeYellow, 0, 0, 0.02, false);
    blade2.rotation.z = Math.PI / 2;

    // ============================================================
    // 2.2 物资箱 + 降落伞（半圆伞盖 + 4 根绳）
    // ============================================================
    var crateG = new THREE.Group();
    crateG.name = 'airdrop-crate';
    root.add(crateG);

    // 箱体单独一层：落地压扁 / 开箱弹起只缩放这一层；原点在箱底 y=0，压扁不会穿地
    var crateBodyG = new THREE.Group();
    crateBodyG.name = 'airdrop-crate-body';
    crateG.add(crateBodyG);

    box(crateBodyG, 0.6, 0.5, 0.6, M.crateWood, 0, 0.28, 0, true);       // 箱体
    box(crateBodyG, 0.66, 0.08, 0.66, M.crateWoodDark, 0, 0.55, 0, true); // 箱盖
    // 亮黄绑带：四面各一条 + 顶面十字
    box(crateBodyG, 0.16, 0.52, 0.025, M.strap, 0, 0.28, 0.31, false);
    box(crateBodyG, 0.16, 0.52, 0.025, M.strap, 0, 0.28, -0.31, false);
    box(crateBodyG, 0.025, 0.52, 0.16, M.strap, 0.31, 0.28, 0, false);
    box(crateBodyG, 0.025, 0.52, 0.16, M.strap, -0.31, 0.28, 0, false);
    box(crateBodyG, 0.16, 0.02, 0.68, M.strap, 0, 0.6, 0, false);
    box(crateBodyG, 0.68, 0.02, 0.16, M.strap, 0, 0.6, 0, false);

    var chuteG = new THREE.Group();
    chuteG.name = 'airdrop-chute';
    chuteG.position.set(0, CHUTE_Y, 0);
    crateG.add(chuteG);

    // 半圆伞盖（上半球），橙色底 + 4 片奶白条纹
    var canopyGeo = tg(new THREE.SphereGeometry(1.05, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.5));
    var canopyMesh = mesh(chuteG, canopyGeo, M.chute, 0, 0, 0, true);
    canopyMesh.name = 'airdrop-canopy';
    var stripeGeo = tg(new THREE.SphereGeometry(1.065, 3, 4, 0, Math.PI * 0.28, 0, Math.PI * 0.5));
    for (var si = 0; si < 4; si++) {
      var stripe = mesh(chuteG, stripeGeo, M.chuteStripe, 0, 0, 0, false);
      stripe.rotation.y = si * Math.PI / 2;
    }
    // 伞绳：伞沿 4 点 → 箱顶 4 角
    var ropePts = [];
    var rimR = 0.7;
    var corner = 0.26;
    var ropeDefs = [
      [rimR, -0.02, rimR, corner, 0.6 - CHUTE_Y, corner],
      [-rimR, -0.02, rimR, -corner, 0.6 - CHUTE_Y, corner],
      [-rimR, -0.02, -rimR, -corner, 0.6 - CHUTE_Y, -corner],
      [rimR, -0.02, -rimR, corner, 0.6 - CHUTE_Y, -corner]
    ];
    for (var ri = 0; ri < ropeDefs.length; ri++) {
      var rd = ropeDefs[ri];
      ropePts.push(new THREE.Vector3(rd[0], rd[1], rd[2]));
      ropePts.push(new THREE.Vector3(rd[3], rd[4], rd[5]));
    }
    var ropeGeo = tg(new THREE.BufferGeometry().setFromPoints(ropePts));
    var ropes = new THREE.LineSegments(ropeGeo, M.rope);
    ropes.name = 'airdrop-ropes';
    ropes.frustumCulled = false;
    chuteG.add(ropes);

    // ============================================================
    // 2.3 落地标记：柔和光柱 + 小圈 + 浮动指示晶
    // ============================================================
    var markerG = new THREE.Group();
    markerG.name = 'airdrop-marker';
    root.add(markerG);

    var ringMesh = mesh(markerG, tg(new THREE.RingGeometry(0.7, 0.96, 22)), M.ring, 0, 0.035, 0, false);
    ringMesh.rotation.x = -Math.PI / 2;
    var beamMesh = mesh(markerG, tg(new THREE.CylinderGeometry(0.22, 0.6, 3.2, 10, 1, true)), M.beam, 0, 1.62, 0, false);
    beamMesh.name = 'airdrop-beam';
    var gemMesh = mesh(markerG, tg(new THREE.OctahedronGeometry(0.13, 0)), M.gem, 0, 1.55, 0, false);
    gemMesh.name = 'airdrop-gem';

    // ============================================================
    // 2.3b 开箱小星屑：8 颗共用 2 个几何，复用已有暖黄材质（只在开箱那 0.3s 出现）
    // ============================================================
    var sparkG = new THREE.Group();
    sparkG.name = 'airdrop-sparkles';
    root.add(sparkG);
    var sparkGeoA = tg(new THREE.OctahedronGeometry(1, 0));
    var sparkGeoB = tg(new THREE.SphereGeometry(1, 6, 4));
    var sparkMeshes = [];
    var sparkMeta = [];
    for (var spi = 0; spi < OPEN_SPARK_N; spi++) {
      var ballSpark = (spi % 3 === 0);
      var sparkMesh = mesh(sparkG, ballSpark ? sparkGeoB : sparkGeoA, ballSpark ? M.light : M.gem, 0, 0, 0, false);
      sparkMesh.name = 'airdrop-spark-' + spi;
      sparkMesh.visible = false;
      sparkMeshes.push(sparkMesh);
      sparkMeta.push({
        ang: spi * Math.PI * 2 / OPEN_SPARK_N + (spi % 2) * 0.3,
        r: 0.62 + 0.4 * ((spi * 3) % 5) / 4,
        up: OPEN_SPARK_UP_MIN + (OPEN_SPARK_UP_MAX - OPEN_SPARK_UP_MIN) * ((spi * 5) % 8) / 7,
        size: OPEN_SPARK_SIZE_MIN + (OPEN_SPARK_SIZE_MAX - OPEN_SPARK_SIZE_MIN) * ((spi * 7) % 5) / 4
      });
    }

    // ============================================================
    // 2.4 视觉刷新（只读逻辑层 state；坐标/落点全部来自逻辑层）
    // ============================================================
    // ---------- duang 辅助 ----------
    function resetCrateBody() {
      crateBodyG.scale.set(1, 1, 1);
      crateBodyG.position.set(0, 0, 0);
      crateBodyG.rotation.set(0, 0, 0);
    }
    function hideSparkles() {
      sparkG.visible = false;
      for (var i = 0; i < sparkMeshes.length; i++) sparkMeshes[i].visible = false;
    }
    function hideOpenFx() {
      openFx.active = false;
      hideSparkles();
    }
    // 开箱视觉：逻辑层已立即清空，这里只把箱子演完（蓄力压扁 → 弹起拉伸 → 缩小消失）再藏。
    function applyOpenFx(tm) {
      var u = clamp(openFx.t / OPEN_FX_TIME, 0, 1);
      var pop = Math.sin(Math.PI * u);     // 0 → 1 → 0：弹起 / 拉伸
      var antic = Math.pow(1 - u, 4);      // 开头一瞬间蓄力压扁，很快衰减
      var sy = 1 + OPEN_POP * pop - OPEN_SQUASH * antic;
      var sxz = 1 - OPEN_POP * 0.35 * pop + OPEN_SQUASH * 0.55 * antic;
      var shrink = 1;
      if (u > OPEN_SHRINK_AT) {
        shrink = 1 - (u - OPEN_SHRINK_AT) / (1 - OPEN_SHRINK_AT); // 1 → 0
        if (shrink < 0) shrink = 0;
      }
      var fade = Math.max(0.02, shrink);

      crateG.visible = true;
      crateG.position.set(openFx.x, openFx.y, openFx.z);
      crateG.rotation.set(0, 0, 0);
      chuteG.visible = false;
      markerG.visible = false;
      crateBodyG.scale.set(
        Math.max(0.02, sxz * fade),
        Math.max(0.02, sy * fade),
        Math.max(0.02, sxz * fade)
      );
      crateBodyG.position.set(0, OPEN_HOP * pop, 0);
      crateBodyG.rotation.set(-OPEN_SPIN * 0.45 * pop, 0, OPEN_SPIN * pop);

      // 小星屑：从箱顶向外散开、上抛再回落，同时缩小淡出
      sparkG.visible = true;
      for (var i = 0; i < sparkMeshes.length; i++) {
        var m = sparkMeshes[i];
        var meta = sparkMeta[i];
        var ang = meta.ang + openFx.serial * 0.55;
        var rad = meta.r * OPEN_SPARK_R * (1 - Math.pow(1 - u, 2));
        var y = meta.up * u - OPEN_SPARK_ARC * u * u;
        m.visible = true;
        m.position.set(
          openFx.x + Math.cos(ang) * rad,
          openFx.y + 0.42 + y,
          openFx.z + Math.sin(ang) * rad
        );
        var grow = Math.min(1, u / 0.18);
        var sc = meta.size * grow * (0.35 + 0.65 * (1 - u));
        if (sc < 0.003) sc = 0.003;
        m.scale.setScalar(sc);
        m.rotation.y = ang + u * 3.6;
        m.rotation.z = u * 2.2;
      }
    }

    function refresh(step, t) {
      var dt = (isNum(step) && step > 0) ? step : 0;
      var tm = isNum(t) ? t : 0;

      // 飞机：有 plane 就显示；上下浮动 / 侧倾 / 点头 / 机头轻晃，螺旋桨持续转
      var p = state.plane;
      if (p) {
        planeG.visible = true;
        var bob = Math.sin(tm * PLANE_BOB_W) * PLANE_BOB +
          Math.sin(tm * PLANE_BOB_W2 + 0.7) * PLANE_BOB * 0.35;
        planeG.position.set(p.x, p.y + bob, p.z);
        var dx = (state.dir && isNum(state.dir.dx)) ? state.dir.dx : 0;
        var dz = (state.dir && isNum(state.dir.dz)) ? state.dir.dz : 1;
        planeG.rotation.y = Math.atan2(dx, dz) + Math.sin(tm * 2.2 + 1.1) * PLANE_YAW_WOBBLE;
        planeG.rotation.z = Math.sin(tm * 1.7) * PLANE_ROLL + Math.sin(tm * 5.1) * PLANE_ROLL * 0.25;
        planeG.rotation.x = Math.sin(tm * 1.3) * PLANE_PITCH;
        propG.rotation.z = tm * PLANE_PROP_SPIN;
      } else {
        planeG.visible = false;
      }

      // 开箱视觉：逻辑层已经清空，但箱子要弹一下、撒星屑、约 0.3s 后再隐藏
      if (openFx.active) {
        openFx.t += Math.min(dt, FX_DT_CAP);
        if (openFx.t < OPEN_FX_TIME) {
          applyOpenFx(tm);
          return;
        }
        hideOpenFx();
        landT = 0;
        landStartPending = false;
      }

      var c = state.crate;
      if (c && state.phase === 'flying') {
        // 伞降中：从投箱点（飞机下方）向落点缓缓横漂，落地时正好到逻辑落点
        landT = 0;
        landStartPending = true;
        resetCrateBody();
        hideSparkles();
        crateG.visible = true;
        chuteG.visible = true;
        var fx = c.x;
        var fz = c.z;
        if (dropStart) {
          var spanY = dropStart.y - c.y;
          var frac = spanY > 1e-6 ? 1 - (c.fallY - c.y) / spanY : 1;
          frac = clamp(frac, 0, 1);
          fx = dropStart.x + (c.x - dropStart.x) * frac;
          fz = dropStart.z + (c.z - dropStart.z) * frac;
        }
        var sway = Math.sin(tm * 1.5);
        crateG.position.set(fx + sway * 0.1, c.fallY, fz + Math.cos(tm * 1.2) * 0.08);
        crateG.rotation.set(0, sway * 0.16, Math.cos(tm * 1.1) * 0.05);
        chuteG.position.set(0, CHUTE_Y, 0);
        chuteG.scale.set(1, 1, 1);
        chuteG.rotation.set(Math.sin(tm * 1.25) * 0.07, 0, Math.cos(tm * 1.05) * 0.07);
        markerG.visible = false;
      } else if (c && state.phase === 'landed') {
        // 落地：箱子 duang（压扁 → 弹起 → 再压 → 再弹 → 回正）+ 延迟软塌收伞 + 落地标记
        if (landStartPending) {
          landStartPending = false;
          landT = 0;
        } else {
          landT = Math.min(LAND_TIME_MAX, landT + Math.min(dt, FX_DT_CAP));
        }
        hideSparkles();
        crateG.visible = true;
        crateG.position.set(c.x, c.y, c.z);
        crateG.rotation.set(0, 0, 0);

        // 箱体弹簧：sq=1 压扁，sq<0 拉伸；hop 弹起；wob 歪一下。全部归零后完全回正。
        var sq = 0, hop = 0, wob = 0;
        if (landT < LAND_DUANG_TIME) {
          var damp = Math.exp(-LAND_SQUASH_DAMP * landT);
          sq = Math.cos(landT * Math.PI * 2 / LAND_BOUNCE_T) * damp;
          hop = LAND_HOP_H * Math.abs(Math.sin(landT * Math.PI / LAND_BOUNCE_T)) * Math.exp(-LAND_HOP_DAMP * landT);
          wob = LAND_WOBBLE * damp * Math.sin(landT * Math.PI / LAND_BOUNCE_T);
        }
        var sy = clamp(1 - LAND_SQUASH * sq, LAND_SQUASH_MIN, LAND_SQUASH_MAX);
        var sxz = clamp(1 + LAND_SQUASH * LAND_SQUASH_WIDE * sq, LAND_WIDE_MIN, LAND_WIDE_MAX);
        crateBodyG.scale.set(sxz, sy, sxz);
        crateBodyG.position.set(0, hop, 0);
        crateBodyG.rotation.set(wob * 0.8, 0, wob * 2.0);

        // 伞盖：延迟 + 带一点过冲地软塌到箱顶，然后隐藏
        // 伞绳下端钉在箱顶，所以让伞先跟着箱顶的压扁/弹起一起起伏（CHUTE_FOLLOW），塌伞再叠加。
        var topShift = 0.6 * sy + hop - 0.6;
        var chuteT = landT - CHUTE_DELAY;
        var ck = chuteT <= 0 ? 0 : clamp(chuteT / CHUTE_COLLAPSE, 0, 1);
        var e = 0;
        if (ck > 0) {
          e = 1 - Math.exp(-CHUTE_SOFT_DAMP * ck) * Math.cos(CHUTE_SOFT_FREQ * ck);
          if (e < 0) e = 0;
          if (e > 1.12) e = 1.12;
        }
        chuteG.visible = ck < 0.999;
        chuteG.position.set(0, CHUTE_Y * (1 - CHUTE_DROP * e) + topShift * CHUTE_FOLLOW, 0);
        var csxz = Math.max(0.05, 1 - CHUTE_SHRINK * e);
        var csy = Math.max(0.05, 1 - CHUTE_FLATTEN * e);
        chuteG.scale.set(csxz, csy, csxz);
        var swayAmp = (1 - clamp(e, 0, 1)) * CHUTE_SWAY;
        chuteG.rotation.set(
          Math.sin(landT * CHUTE_SWAY_W1) * swayAmp,
          0,
          Math.sin(landT * CHUTE_SWAY_W2) * swayAmp * 0.8
        );

        markerG.visible = true;
        markerG.position.set(c.x, c.y, c.z);
        var pulse = 0.5 + 0.5 * Math.sin(tm * 3.0);
        ringMesh.scale.setScalar(0.94 + 0.12 * pulse);
        M.ring.opacity = 0.55 + 0.3 * pulse;
        M.beam.opacity = 0.11 + 0.07 * pulse + night * 0.08;
        gemMesh.position.y = 1.55 + Math.sin(tm * 2.2) * 0.12;
        gemMesh.rotation.y = tm * 1.3;
      } else {
        crateG.visible = false;
        chuteG.visible = false;
        markerG.visible = false;
        hideSparkles();
        resetCrateBody();
        landT = 0;
        landStartPending = false;
      }
    }

    function computeNight(gameState) {
      if (gameState && isNum(gameState.tod) && typeof SF.timePalette === 'function') {
        try {
          var pal = SF.timePalette(gameState.tod);
          if (pal && isNum(pal.night)) return clamp(pal.night, 0, 1);
        } catch (e) { return 0; }
      }
      return 0;
    }

    // ============================================================
    // 2.5 对外出口
    // ============================================================
    function update(dt, time, gameState) {
      if (disposed) return [];
      var step = (isNum(dt) && dt > 0) ? dt : 0;
      var t = isNum(time) ? time : 0;
      clock = t;
      night = computeNight(gameState);
      var events = AirdropLogic.update(state, step, logicCtx);
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        if (!ev || typeof ev !== 'object') continue;
        if (ev.type === 'drop') {
          // 记录投箱瞬间飞机的位置（视觉横漂起点；落点仍以逻辑层 crate.x/z 为准）
          var d = state.dir;
          if (d && isNum(d.sx) && isNum(d.ex)) {
            dropStart = {
              x: d.sx + (d.ex - d.sx) * AirdropLogic.DROP_AT,
              y: d.y0 + (d.y1 - d.y0) * AirdropLogic.DROP_AT,
              z: d.sz + (d.ez - d.sz) * AirdropLogic.DROP_AT
            };
          } else if (state.crate) {
            dropStart = { x: ev.x, y: state.crate.fallY, z: ev.z };
          }
        } else if (ev.type === 'crate-landed') {
          // 从落地这一帧开始播 duang（第一帧先显示最大压扁）
          landT = 0;
          landStartPending = true;
          var gy = (state.crate && isNum(state.crate.y)) ? state.crate.y : groundAt(ev.x, ev.z);
          if (world && typeof world.burstDust === 'function') world.burstDust(ev.x, gy + 0.07, ev.z, 5);
          if (world && typeof world.burstSparkle === 'function') world.burstSparkle(ev.x, gy + 0.4, ev.z, 4);
        }
      }
      refresh(step, t);
      return events;
    }

    function open() {
      if (disposed) return { ok: false };
      var pos = AirdropLogic.cratePos(state);
      var res = AirdropLogic.open(state);
      if (res && res.ok && pos) {
        // 逻辑层已立即清空 cratePos()/getState()；视觉上从原地弹一下、撒星屑，约 OPEN_FX_TIME 后再隐藏
        openFx.active = true;
        openFx.t = 0;
        openFx.x = pos.x;
        openFx.y = pos.y;
        openFx.z = pos.z;
        openFx.serial++;
        dropStart = null;
        landT = 0;
        landStartPending = false;
        resetCrateBody();
        refresh(0, clock);
        if (world) {
          if (typeof world.burstSparkle === 'function') world.burstSparkle(pos.x, pos.y + 0.55, pos.z, 9);
          if (typeof world.burstDust === 'function') world.burstDust(pos.x, pos.y + 0.08, pos.z, 4);
        }
      } else {
        refresh(0, clock);
      }
      return res;
    }

    function forceSpawn() {
      if (disposed) return false;
      var ok = AirdropLogic.forceSpawn(state, logicCtx);
      if (ok) {
        dropStart = null;
        // 强制再来一趟：若上一次开箱视觉还没演完，直接收掉
        hideOpenFx();
        resetCrateBody();
        landT = 0;
        landStartPending = false;
      }
      refresh(0, clock);
      return ok;
    }

    function cratePos() {
      if (disposed) return null;
      return AirdropLogic.cratePos(state);
    }

    function getState() {
      return AirdropLogic.getState(state);
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      try { scene.remove(root); } catch (e) { /* ignore */ }
      for (var i = 0; i < geos.length; i++) {
        var g = geos[i];
        if (g && typeof g.dispose === 'function') {
          try { g.dispose(); } catch (e1) { /* ignore */ }
        }
      }
      for (var j = 0; j < mats.length; j++) {
        var m = mats[j];
        if (m && typeof m.dispose === 'function') {
          try { m.dispose(); } catch (e2) { /* ignore */ }
        }
      }
      geos.length = 0;
      mats.length = 0;
    }

    // 初始视觉（idle：全隐藏）
    refresh(0, 0);

    return {
      update: update,
      open: open,
      forceSpawn: forceSpawn,
      cratePos: cratePos,
      getState: getState,
      dispose: dispose
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
