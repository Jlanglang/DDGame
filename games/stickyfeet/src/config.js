// 黏脚小岛 · 数据与纯逻辑（不依赖 THREE，可用 node vm 直接跑测试）
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};
  SF.VERSION = 'v2';

  // 角色骨架（沿用原型比例）
  SF.BASE_HIP = 0.66;
  SF.SOCKET_DROP = 0.18;
  SF.FOOT_Y = 0.06;
  SF.REST = 0.42;
  // 角色相对世界的整体缩放（人小一点，岛大一点）
  SF.CHAR_SCALE = 0.72;
  SF.POINT_COUNT = 12;
  SF.RADIAL = 8;

  // 地形
  SF.WATER = -999;
  SF.WATER_SURFACE = -0.05;
  SF.MAX_STEP = 0.35;
  SF.RESPAWN_PENALTY = 2;

  // 三档黏度：走得快 ↔ 跳得远
  SF.PRESETS = [
    { id: 'quick', name: '轻快', hint: '走得快 · 跳得近', short: '赶路',
      release: 0.72, swing: 0.2, arc: 0.13, speed: 2.25, jumpPow: 0.85, chargeRate: 0.95, ring: 0x63b3ed },
    { id: 'sticky', name: '黏脚', hint: '步速中 · 跳得远', short: '过沟',
      release: 1.25, swing: 0.1, arc: 0.045, speed: 1.85, jumpPow: 1.1, chargeRate: 1.05, ring: 0xf5a742 },
    { id: 'super', name: '超黏', hint: '走得慢 · 跳最远', short: '远跳',
      release: 1.95, swing: 0.14, arc: 0.03, speed: 1.5, jumpPow: 1.45, chargeRate: 1.2, ring: 0xef6b4f }
  ];

  // 跳跃参数（测试里会按这张表算出每档满蓄力的跳距/跳高）
  SF.JUMP = {
    BASE: 4.2,
    GAIN: 2.8,
    GRAVITY: 16,
    AIR_SPEED: 2.0,
    CHARGE_TIME: 0.75,
    START_SPEED: 0.45,
    SPEED_SPAN: 0.55
  };

  // 挥砍节奏：起手 → 劈下（HIT_AT 秒时命中）→ 收势
  SF.SWING = { DUR: 0.44, HIT_AT: 0.22 };

  SF.LEVELS = [
    {
      id: 1,
      key: 'meadow',
      name: '林间空地',
      subtitle: '风刚好，先把家盖起来',
      doneText: '小屋的烟囱冒出第一缕烟，海风正好。',
      presets: 1,
      need: 4,
      building: 'house',
      worldLimit: 20,
      terrain: [
        { x: 0, z: 0, r: 14, y: 0 }
      ],
      spawn: { x: 1.0, z: 5.5, face: Math.atan2(-7.2, -1.5) },
      camp: { x: -6.2, z: 4.0 },
      axe: { x: 1.6, z: 0.2 },
      trees: [
        { x: 7.6, z: 4.4 },
        { x: 9.2, z: -1.4 },
        { x: -8.6, z: -5.0 }
      ],
      stars: [
        { x: -10.4, z: -2.4, y: 0 },
        { x: 10.8, z: 6.0, y: 0 },
        { x: 4.2, z: -9.6, y: 0 }
      ],
      hints: [
        '点一下地面就走过去；WASD / 方向键也行',
        '右下角点一下【拿】，把斧子捡起来',
        '拿着斧子点【砍】，走近木头它会自己跟回来',
        '4 根木头就够啦，回营地【建房子】'
      ]
    },
    {
      id: 2,
      key: 'creek',
      name: '对岸的木头',
      subtitle: '水沟不算宽，黏脚蓄满力就飞过去',
      doneText: '跨过水沟的木头，一根都没浪费。',
      presets: 2,
      need: 6,
      building: 'house',
      worldLimit: 19,
      terrain: [
        { x: -6, z: 0, r: 8.2, y: 0 },
        { x: 9.75, z: 0, r: 5.8, y: 0 }
      ],
      spawn: { x: -6.4, z: 3.0, face: Math.atan2(-2.2, -0.6) },
      camp: { x: -8.6, z: 2.4 },
      axe: { x: -4.8, z: -1.8 },
      trees: [
        { x: -3.6, z: 4.4 },
        { x: 11.8, z: 2.4 },
        { x: 13.2, z: -1.2 },
        { x: 9.2, z: -3.4 }
      ],
      stars: [
        { x: -11.8, z: -4.0, y: 0 },
        { x: 3.075, z: 0, y: 1.35 },
        { x: 12.4, z: 1.6, y: 0 }
      ],
      hints: [
        '水沟拦路：按 2 切到【黏脚】',
        '按住【跳】蓄满力，松手——飞过去',
        '对岸的树也能砍，木头会自己跟回来'
      ]
    },
    {
      id: 3,
      key: 'lighthouse',
      name: '灯塔与高台',
      subtitle: '高台用黏脚，远岛靠超黏',
      doneText: '灯塔亮了，晚归的船都能找到家。',
      presets: 3,
      need: 8,
      building: 'lighthouse',
      worldLimit: 20,
      terrain: [
        { x: -4, z: 0, r: 9.4, y: 0 },
        { x: 4.8, z: -1.0, r: 3.4, y: 1.5, cliff: true },
        { x: 11.22, z: 4.61, r: 4.2, y: 0 }
      ],
      spawn: { x: -4.4, z: 5.6, face: Math.atan2(-6.0, -2.4) },
      camp: { x: -10.4, z: 3.2 },
      axe: { x: -2.6, z: 2.4 },
      trees: [
        { x: -7.8, z: -3.8 },
        { x: -0.6, z: -4.4 },
        { x: 4.9, z: -0.8 },
        { x: 10.0, z: 5.8 },
        { x: 13.2, z: 3.6 }
      ],
      stars: [
        { x: -11.0, z: -3.4, y: 0 },
        { x: 5.0, z: -1.2, y: 2.35 },
        { x: 11.4, z: 5.0, y: 1.2 }
      ],
      hints: [
        '高台得用【黏脚】蓄满力才跳得上去',
        '远处的小岛，按 3 切【超黏】跳过去',
        '岛上 5 棵树 = 10 根木头，够 8 根就行'
      ]
    }
  ];

  SF.SAVE_KEY = 'stickyfeet.v2.save';

  // 自由岛：不赶任务，随便逛逛（拿斧子砍树、跳岛、看海、摇木马都行）
  SF.FREE = {
    id: 'free',
    key: 'free',
    free: true,
    name: '随便逛逛',
    subtitle: '不赶时间，先在岛上晃一晃',
    presets: 3,
    need: 0,
    building: 'none',
    worldLimit: 26,
    terrain: [
      { x: 0, z: 0, r: 15, y: 0 },
      { x: 7.4, z: -4.2, r: 4.0, y: 1.5, cliff: true },
      { x: -12.81, z: 17.08, r: 4.6, y: 0 },
      { x: 16.88, z: 12.66, r: 3.8, y: 0 }
    ],
    spawn: { x: 0.5, z: 7.4, face: Math.atan2(-7.0, -2.9) },
    camp: { x: -6.5, z: 4.5 },
    axe: { x: 2.2, z: 3.2 },
    trees: [
      { x: 8.8, z: 3.8 },
      { x: 11.4, z: -1.6 },
      { x: -9.8, z: -6.4 },
      { x: -3.4, z: 10.6 },
      { x: 6.0, z: -9.8 },
      { x: 7.8, z: -4.0 },
      { x: -14.2, z: 18.7 },
      { x: -11.2, z: 15.6 },
      { x: 16.2, z: 12.4 },
      { x: 18.2, z: 13.6 }
    ],
    stars: [
      { x: -11.6, z: 5.8, y: 0 },
      { x: 10.8, z: 7.6, y: 0 },
      { x: 3.4, z: -10.8, y: 0 },
      { x: 8.6, z: -4.8, y: 2.35 },
      { x: -13.4, z: 17.2, y: 0 },
      { x: 17.2, z: 13.2, y: 0 }
    ],
    hints: [
      '随便逛逛：砍树、跳岛、看海都行',
      '栈桥边能看海，营地旁能摇木马',
      '按 E 或点提示条 · 三档黏度都开着'
    ]
  };

  // ---------- 纯地形逻辑 ----------
  SF.terrainHeight = function (level, x, z) {
    var best = SF.WATER;
    for (var i = 0; i < level.terrain.length; i++) {
      var d = level.terrain[i];
      var dx = x - d.x;
      var dz = z - d.z;
      if (dx * dx + dz * dz <= d.r * d.r && d.y > best) best = d.y;
    }
    return best;
  };

  // 直线走过去会不会被水/高台挡住（自动任务用）
  SF.canWalkStraight = function (level, ax, az, bx, bz) {
    var dx = bx - ax;
    var dz = bz - az;
    var len = Math.hypot(dx, dz);
    var steps = Math.max(1, Math.ceil(len / 0.2));
    var prev = SF.terrainHeight(level, ax, az);
    if (prev < 0) return false;
    for (var i = 1; i <= steps; i++) {
      var t = i / steps;
      var h = SF.terrainHeight(level, ax + dx * t, az + dz * t);
      if (h < 0) return false;
      if (Math.abs(h - prev) > SF.MAX_STEP + 0.001) return false;
      prev = h;
    }
    return true;
  };

  // 跳跃预测（和 game.js 的空中运动同一套数）：返回落点/是否落水
  SF.simJump = function (level, x, z, yaw, presetIndex, charge) {
    var p = SF.PRESETS[presetIndex];
    var J = SF.JUMP;
    var c = Math.max(0, Math.min(1, charge));
    var sx = x;
    var sz = z;
    var y = SF.terrainHeight(level, x, z);
    if (y < 0) return { ok: false, water: true, x: x, z: z, y: y };
    var vy = (J.BASE + J.GAIN * c) * p.jumpPow;
    var vx = Math.sin(yaw) * J.AIR_SPEED * (J.START_SPEED + J.SPEED_SPAN * c);
    var vz = Math.cos(yaw) * J.AIR_SPEED * (J.START_SPEED + J.SPEED_SPAN * c);
    var dt = 1 / 240;
    var t = 0;
    var apex = y;
    while (t < 6) {
      t += dt;
      vy -= J.GRAVITY * dt;
      var ny = y + vy * dt;
      if (ny > apex) apex = ny;
      var nx = x + vx * dt;
      var nz = z + vz * dt;
      var nh = SF.terrainHeight(level, nx, nz);
      if (!(nh > ny + 0.05)) {
        x = nx;
        z = nz;
      }
      y = ny;
      var h = SF.terrainHeight(level, x, z);
      if (vy <= 0 && h >= 0 && y <= h) {
        return { ok: true, water: false, x: x, z: z, y: h, apex: apex, time: t, dist: Math.hypot(x - sx, z - sz) };
      }
      if (y <= SF.WATER_SURFACE) {
        return { ok: false, water: true, x: x, z: z, y: y, apex: apex, time: t };
      }
    }
    return { ok: false, water: true, x: x, z: z, y: y, apex: apex, time: t };
  };

  // 从 from 岛朝向 to 岛的方向，在 from 岛边缘内侧 takeoff 处起跳
  SF.edgeTakeoff = function (level, fromIndex, toIndex) {
    var a = level.terrain[fromIndex];
    var b = level.terrain[toIndex];
    var dx = b.x - a.x;
    var dz = b.z - a.z;
    var len = Math.hypot(dx, dz) || 1;
    return {
      x: a.x + (dx / len) * (a.r - 0.02),
      z: a.z + (dz / len) * (a.r - 0.02),
      yaw: Math.atan2(dx, dz),
      gap: len - a.r - b.r
    };
  };

  SF.getLevel = function (id) {
    if (id === 'free') return SF.FREE;
    for (var i = 0; i < SF.LEVELS.length; i++) if (SF.LEVELS[i].id === id) return SF.LEVELS[i];
    return SF.LEVELS[0];
  };

  SF.woodTotal = function (level) {
    return level.trees.length * 2;
  };

  // ---------- 昼夜调色板（纯数据；世界/灯光按 tod 0~1 取色）----------
  function hex3(h) { return [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255]; }
  SF.TOD_KEYS = [
    { t: 0.0, sunEl: 0.49, sunAz: 0.996, sunGlow: 1, moonGlow: 0, moonEl: 0.62, moonAz: 2.2,
      lightEl: 0.49, lightAz: 0.996, lightColor: hex3(0xffc98a), lightInt: 2.55,
      hemiSky: hex3(0xffeedb), hemiGround: hex3(0x8cbd7c), hemiInt: 1.22, fog: hex3(0xf2ddbd),
      skyTop: hex3(0x4d9fe0), skyMid: hex3(0x9ccbe6), skyHorizon: hex3(0xf6d9ae),
      waterDeep: hex3(0x2f86a6), waterMid: hex3(0x49adc4), waterShallow: hex3(0x82d3cd), waterGlow: hex3(0xffd9a0),
      cloud: hex3(0xfff6e8), night: 0 },
    { t: 0.3, sunEl: 0.24, sunAz: 1.35, sunGlow: 1, moonGlow: 0, moonEl: 0.62, moonAz: 2.2,
      lightEl: 0.24, lightAz: 1.35, lightColor: hex3(0xffb066), lightInt: 2.4,
      hemiSky: hex3(0xffd9b0), hemiGround: hex3(0x9a9a6e), hemiInt: 1.05, fog: hex3(0xf4cfa0),
      skyTop: hex3(0x5b97d2), skyMid: hex3(0xdcb9b0), skyHorizon: hex3(0xffc27a),
      waterDeep: hex3(0x2d7a99), waterMid: hex3(0x559cae), waterShallow: hex3(0x8cc9bd), waterGlow: hex3(0xffc27a),
      cloud: hex3(0xffe1b8), night: 0.04 },
    { t: 0.44, sunEl: 0.05, sunAz: 1.85, sunGlow: 1, moonGlow: 0, moonEl: 0.62, moonAz: 2.2,
      lightEl: 0.07, lightAz: 1.85, lightColor: hex3(0xff8f52), lightInt: 1.8,
      hemiSky: hex3(0xffb48a), hemiGround: hex3(0x8a7a76), hemiInt: 0.82, fog: hex3(0xf0b489),
      skyTop: hex3(0x4a6fa8), skyMid: hex3(0xe2958a), skyHorizon: hex3(0xffb36b),
      waterDeep: hex3(0x2c6283), waterMid: hex3(0x5b7f99), waterShallow: hex3(0x9bb3ad), waterGlow: hex3(0xffa870),
      cloud: hex3(0xffb58f), night: 0.32 },
    { t: 0.54, sunEl: -0.1, sunAz: 1.9, sunGlow: 0.15, moonGlow: 0.35, moonEl: 0.62, moonAz: 2.2,
      lightEl: 0.58, lightAz: 2.15, lightColor: hex3(0xb9a6d6), lightInt: 0.75,
      hemiSky: hex3(0x8a79b0), hemiGround: hex3(0x4a4a66), hemiInt: 0.7, fog: hex3(0xa88da8),
      skyTop: hex3(0x1e2a52), skyMid: hex3(0x5a4a7a), skyHorizon: hex3(0xd08a7e),
      waterDeep: hex3(0x1c3555), waterMid: hex3(0x315175), waterShallow: hex3(0x5f7d92), waterGlow: hex3(0xcf9ab0),
      cloud: hex3(0xb68fa8), night: 0.72 },
    { t: 0.64, sunEl: -0.3, sunAz: 2.0, sunGlow: 0, moonGlow: 1, moonEl: 0.62, moonAz: 2.2,
      lightEl: 0.62, lightAz: 2.2, lightColor: hex3(0xa9c0e8), lightInt: 0.72,
      hemiSky: hex3(0x4a6a9e), hemiGround: hex3(0x263450), hemiInt: 0.62, fog: hex3(0x1c2c4a),
      skyTop: hex3(0x081230), skyMid: hex3(0x16264e), skyHorizon: hex3(0x2c4266),
      waterDeep: hex3(0x10203a), waterMid: hex3(0x1a3354), waterShallow: hex3(0x34577a), waterGlow: hex3(0xbdd2ff),
      cloud: hex3(0x3a4a6a), night: 1 },
    { t: 0.84, sunEl: -0.3, sunAz: 2.0, sunGlow: 0, moonGlow: 1, moonEl: 0.62, moonAz: 2.2,
      lightEl: 0.62, lightAz: 2.2, lightColor: hex3(0xa9c0e8), lightInt: 0.72,
      hemiSky: hex3(0x4a6a9e), hemiGround: hex3(0x263450), hemiInt: 0.62, fog: hex3(0x1c2c4a),
      skyTop: hex3(0x081230), skyMid: hex3(0x16264e), skyHorizon: hex3(0x2c4266),
      waterDeep: hex3(0x10203a), waterMid: hex3(0x1a3354), waterShallow: hex3(0x34577a), waterGlow: hex3(0xbdd2ff),
      cloud: hex3(0x3a4a6a), night: 1 },
    { t: 0.93, sunEl: 0.12, sunAz: 4.03, sunGlow: 0.8, moonGlow: 0.15, moonEl: 0.62, moonAz: 2.2,
      lightEl: 0.14, lightAz: 4.03, lightColor: hex3(0xffb78a), lightInt: 1.5,
      hemiSky: hex3(0xe8c6d8), hemiGround: hex3(0x6a6f78), hemiInt: 0.82, fog: hex3(0xe8c4bd),
      skyTop: hex3(0x4a78b0), skyMid: hex3(0xd9a9b8), skyHorizon: hex3(0xffc79b),
      waterDeep: hex3(0x2b5f80), waterMid: hex3(0x587f9e), waterShallow: hex3(0x9dc0bd), waterGlow: hex3(0xffc79b),
      cloud: hex3(0xffd6c4), night: 0.28 },
    { t: 1.0, sunEl: 0.49, sunAz: 7.279, sunGlow: 1, moonGlow: 0, moonEl: 0.62, moonAz: 2.2,
      lightEl: 0.49, lightAz: 7.279, lightColor: hex3(0xffc98a), lightInt: 2.55,
      hemiSky: hex3(0xffeedb), hemiGround: hex3(0x8cbd7c), hemiInt: 1.22, fog: hex3(0xf2ddbd),
      skyTop: hex3(0x4d9fe0), skyMid: hex3(0x9ccbe6), skyHorizon: hex3(0xf6d9ae),
      waterDeep: hex3(0x2f86a6), waterMid: hex3(0x49adc4), waterShallow: hex3(0x82d3cd), waterGlow: hex3(0xffd9a0),
      cloud: hex3(0xfff6e8), night: 0 }
  ];

  SF.timePalette = function (tod) {
    var t = ((tod % 1) + 1) % 1;
    var K = SF.TOD_KEYS;
    var i = 0;
    while (i < K.length - 2 && t >= K[i + 1].t) i++;
    var a = K[i], b = K[i + 1];
    var k = (t - a.t) / Math.max(1e-6, b.t - a.t);
    k = k * k * (3 - 2 * k);
    var out = {};
    for (var key in a) {
      if (key === 't') continue;
      var va = a[key], vb = b[key];
      if (Array.isArray(va)) {
        out[key] = [va[0] + (vb[0] - va[0]) * k, va[1] + (vb[1] - va[1]) * k, va[2] + (vb[2] - va[2]) * k];
      } else {
        out[key] = va + (vb - va) * k;
      }
    }
    return out;
  };

  // 默认存档
  SF.defaultSave = function () {
    return { unlocked: 1, best: {}, muted: false, seenHelp: false };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SF;
})(typeof window !== 'undefined' ? window : globalThis);
