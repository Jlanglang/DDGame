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

  SF.LEVELS = [
    {
      id: 1,
      key: 'meadow',
      name: '林间空地',
      subtitle: '先把家盖起来',
      presets: 1,
      need: 4,
      building: 'house',
      worldLimit: 12.5,
      terrain: [
        { x: 0, z: 0, r: 8.6, y: 0 }
      ],
      spawn: { x: 0.6, z: 2.4, face: Math.atan2(-4.0, -0.6) },
      camp: { x: -3.4, z: 1.8 },
      axe: { x: 0.9, z: -0.2 },
      trees: [
        { x: 4.3, z: 2.5 },
        { x: 5.2, z: -0.8 },
        { x: -4.8, z: -2.8 }
      ],
      stars: [
        { x: -6.4, z: -1.4, y: 0 },
        { x: 6.7, z: 3.6, y: 0 },
        { x: 2.4, z: -5.8, y: 0 }
      ],
      hints: [
        '点地面走路，或按 WASD / 方向键',
        '点右下角【拿】捡起斧子',
        '拿着斧子点【砍】，走近木头会自动捡',
        '攒够 4 根木头，点【建房子】'
      ]
    },
    {
      id: 2,
      key: 'creek',
      name: '对岸的木头',
      subtitle: '水沟要黏脚才跳得过去',
      presets: 2,
      need: 6,
      building: 'house',
      worldLimit: 14,
      terrain: [
        { x: -4.5, z: 0, r: 5.4, y: 0 },
        { x: 6.25, z: 0.3, r: 3.6, y: 0 }
      ],
      spawn: { x: -4.9, z: 2.0, face: Math.atan2(-1.3, -0.4) },
      camp: { x: -6.2, z: 1.6 },
      axe: { x: -3.4, z: -1.2 },
      trees: [
        { x: -2.6, z: 2.8 },
        { x: 6.5, z: 1.6 },
        { x: 7.6, z: -0.9 },
        { x: 5.5, z: -2.1 }
      ],
      stars: [
        { x: -8.0, z: -2.4, y: 0 },
        { x: 1.75, z: 0.15, y: 1.35 },
        { x: 8.5, z: 2.0, y: 0 }
      ],
      hints: [
        '水沟挡住了去路：按 2 切到【黏脚】',
        '按住【跳】蓄满力，松手起跳',
        '对岸的树也能砍，木头会自动捡'
      ]
    },
    {
      id: 3,
      key: 'lighthouse',
      name: '灯塔与高台',
      subtitle: '超黏跳最远，高台要黏脚',
      presets: 3,
      need: 8,
      building: 'lighthouse',
      worldLimit: 15,
      terrain: [
        { x: -2, z: 0, r: 6.2, y: 0 },
        { x: 4.6, z: -0.6, r: 2.6, y: 1.5, cliff: true },
        { x: 8.75, z: 3.5, r: 2.8, y: 0 }
      ],
      spawn: { x: -2.4, z: 3.4, face: Math.atan2(-3.0, -1.4) },
      camp: { x: -5.4, z: 2.0 },
      axe: { x: -0.8, z: 1.6 },
      trees: [
        { x: -4.4, z: -2.2 },
        { x: 0.1, z: -3.4 },
        { x: 4.9, z: -0.4 },
        { x: 7.9, z: 4.2 },
        { x: 9.7, z: 3.0 }
      ],
      stars: [
        { x: -7.0, z: -2.2, y: 0 },
        { x: 5.2, z: -1.0, y: 2.35 },
        { x: 9.4, z: 4.6, y: 1.2 }
      ],
      hints: [
        '高台要【黏脚】蓄满力跳上去',
        '远处的小岛要按 3 切【超黏】才能跳到',
        '岛上 5 棵树 = 10 根木头，够 8 根就行'
      ]
    }
  ];

  SF.SAVE_KEY = 'stickyfeet.v2.save';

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
    for (var i = 0; i < SF.LEVELS.length; i++) if (SF.LEVELS[i].id === id) return SF.LEVELS[i];
    return SF.LEVELS[0];
  };

  SF.woodTotal = function (level) {
    return level.trees.length * 2;
  };

  // 默认存档
  SF.defaultSave = function () {
    return { unlocked: 1, best: {}, muted: false, seenHelp: false };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SF;
})(typeof window !== 'undefined' ? window : globalThis);
