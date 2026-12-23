// 黏脚小岛 · P3-C 出海小支线：栈桥边的小船出海，顺风冲一段，躲礁石、捡漂流物
// - SF.BoatLogic：纯数据 + 状态（不依赖 THREE，node vm 可直接单测）
// - SF.createBoatRun(opts)：独立海面场景（独立 scene/camera），全程序化低模（零外链、零贴图）
// 脚本加载顺序：config.js → audio.js → character.js → world.js → cozy.js → airdrop.js → house.js → boat.js → game.js
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};
  var THREE = root.THREE;

  // ============================================================
  // 一、纯逻辑 SF.BoatLogic
  // ============================================================
  // 航程与节奏（一局约 45~60 秒；休闲的鲁宾孙漂流记，不扣血不失败）
  var RUN_LENGTH = 160;       // 航程（米），到浮标拱门就算靠岸
  var BASE_SPEED = 3.0;       // 顺风基础航速 m/s
  var SPEED_UP = 0.55;        // 越往深处越顺风（到终点共 +0.55）
  var STEER_SPEED = 4.4;      // 左右掌舵横向速度 m/s
  var STEER_ACCEL = 9;        // 横向速度跟随（指数趋近）
  var HALF_WIDTH = 4.6;       // 航道半宽（横向 -4.6 ~ 4.6）
  var BOAT_RADIUS = 0.42;     // 船身碰撞半径
  var ITEM_RADIUS = 0.95;     // 漂流物拾取半径
  var HIT_INVULN = 0.9;       // 撞礁后的短暂无敌（不连环计撞）
  var HIT_SLOW = 0.75;        // 撞礁后减速持续（秒）
  var HIT_SLOW_FACTOR = 0.45; // 撞礁后的航速倍率
  var HIT_PUSH = 0.35;        // 撞礁被弹开的额外横向距离
  var ROW_START = 26;         // 第一排礁石
  var ROW_GAP = 11;           // 礁石排间距
  var ROW_END_MARGIN = 14;    // 终点前留白
  var ITEM_START = 14;        // 第一件漂流物
  var ITEM_GAP = 9.5;         // 漂流物间距
  var ITEM_END_MARGIN = 8;    // 终点前漂流物留白
  var BOARD_LAT = -3.0;       // 上船点：栈桥入口横向 -3.0m（钓鱼点在另一侧 +1.6m，互不抢）
  var DEFAULT_SEED = 20261223;
  var PICKUP_WOOD = 'wood';
  var PICKUP_BOTTLE = 'bottle';

  // 没有 cozy.js 时的兜底数据（正常加载顺序下走 SF.CozyLogic）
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

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function rand01(rng) {
    var r = rng();
    if (!isNum(r)) r = 0;
    return clamp(r, 0, 1);
  }
  function cropList() {
    var c = SF.CozyLogic && SF.CozyLogic.CROPS;
    return (Array.isArray(c) && c.length) ? c : DEF_CROPS;
  }
  function fishList() {
    var f = SF.CozyLogic && SF.CozyLogic.FISH;
    return (Array.isArray(f) && f.length) ? f : DEF_FISH;
  }
  // 线性同余随机（固定 seed → 同一趟航道，方便单测；游戏里换 seed 每趟不同）
  function makeRng(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // 某条横向通道能不能过这一排障碍（留 0.35m 余量，保证永远有路可走）
  function passableRow(row) {
    for (var lane = -HALF_WIDTH + 0.4; lane <= HALF_WIDTH - 0.4 + 1e-9; lane += 0.25) {
      var ok = true;
      for (var i = 0; i < row.length; i++) {
        if (Math.abs(lane - row[i].x) <= row[i].r + BOAT_RADIUS + 0.35) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  }

  function clearOfObstacles(x, d, clearance, obstacles) {
    for (var i = 0; i < obstacles.length; i++) {
      var o = obstacles[i];
      var need = o.r + BOAT_RADIUS + clearance;
      var dx = x - o.x;
      var dd = d - o.d;
      if (dx * dx + dd * dd < need * need) return false;
    }
    return true;
  }

  function buildObstacles(rng) {
    var list = [];
    for (var d = ROW_START; d <= RUN_LENGTH - ROW_END_MARGIN + 1e-9; d += ROW_GAP) {
      var count = rng() < 0.55 ? 2 : 1;
      var row = null;
      for (var tries = 0; tries < 40; tries++) {
        var cand = [];
        for (var i = 0; i < count; i++) {
          var kind = rng() < 0.68 ? 'rock' : 'drift';
          var r = kind === 'rock' ? 0.62 + rng() * 0.32 : 0.55;
          var x = (rng() * 2 - 1) * (HALF_WIDTH - 1.0);
          cand.push({ kind: kind, x: Math.round(x * 1000) / 1000, d: d, r: Math.round(r * 1000) / 1000 });
        }
        if (count === 2 && Math.abs(cand[0].x - cand[1].x) < 2.2) continue;
        if (passableRow(cand)) { row = cand; break; }
      }
      if (!row) {
        // 兜底：放一个靠边的礁石，保证永远能过
        var side = rng() < 0.5 ? -1 : 1;
        row = [{ kind: 'rock', x: side * (HALF_WIDTH - 1.6), d: d, r: 0.7 }];
      }
      for (var j = 0; j < row.length; j++) list.push(row[j]);
    }
    return list;
  }

  function buildItems(rng, obstacles) {
    var list = [];
    for (var d = ITEM_START; d <= RUN_LENGTH - ITEM_END_MARGIN + 1e-9; d += ITEM_GAP) {
      var kind = rng() < 0.46 ? PICKUP_WOOD : PICKUP_BOTTLE;
      var placed = false;
      for (var tries = 0; tries < 24; tries++) {
        var x = (rng() * 2 - 1) * (HALF_WIDTH - 0.7);
        if (!clearOfObstacles(x, d, 1.0, obstacles)) continue;
        list.push({ kind: kind, x: Math.round(x * 1000) / 1000, d: d, taken: false });
        placed = true;
        break;
      }
      if (!placed) {
        // 尽量找一条没被挡的通道
        for (var lane = -HALF_WIDTH + 0.7; lane <= HALF_WIDTH - 0.7 + 1e-9; lane += 0.5) {
          if (clearOfObstacles(lane, d, 1.0, obstacles)) {
            list.push({ kind: kind, x: Math.round(lane * 1000) / 1000, d: d, taken: false });
            break;
          }
        }
      }
    }
    return list;
  }

  function create(opts) {
    opts = opts || {};
    var seed = isNum(opts.seed) ? (opts.seed >>> 0) : DEFAULT_SEED;
    var rng = makeRng(seed || 1);
    var obstacles = buildObstacles(rng);
    var items = buildItems(rng, obstacles);
    return {
      phase: 'running',
      dist: 0,
      lane: 0,
      vx: 0,
      speed: BASE_SPEED,
      time: 0,
      finishTime: 0,
      slowT: 0,
      invuln: 0,
      hits: 0,
      collected: { wood: 0, bottle: 0 },
      obstacles: obstacles,
      items: items,
      seed: seed
    };
  }

  // 推进一趟出海。input = { x: -1..1 }（左右掌舵）；返回事件数组：
  //   { type:'pickup', kind:'wood'|'bottle', x, d, index }
  //   { type:'hit', kind:'rock'|'drift', x, d, index }
  //   { type:'finish', time, hits, collected }
  function update(state, dt, input) {
    var events = [];
    if (!state || typeof state !== 'object' || state.phase !== 'running') return events;
    var total = isNum(dt) ? Math.max(0, Math.min(dt, 2)) : 0;
    var steer = 0;
    if (input && isNum(input.x)) steer = clamp(input.x, -1, 1);
    var remain = total;
    var guard = 0;
    while (remain > 1e-9 && state.phase === 'running' && guard++ < 400) {
      var h = Math.min(remain, 1 / 60);
      remain -= h;
      state.time += h;
      if (state.slowT > 0) state.slowT = Math.max(0, state.slowT - h);
      if (state.invuln > 0) state.invuln = Math.max(0, state.invuln - h);

      // 横向掌舵：速度指数趋近目标，到航道边就截住
      var targetVx = steer * STEER_SPEED;
      state.vx += (targetVx - state.vx) * (1 - Math.exp(-STEER_ACCEL * h));
      state.lane += state.vx * h;
      if (state.lane < -HALF_WIDTH) { state.lane = -HALF_WIDTH; state.vx = 0; }
      if (state.lane > HALF_WIDTH) { state.lane = HALF_WIDTH; state.vx = 0; }

      // 顺风前进
      var prog = clamp(state.dist / RUN_LENGTH, 0, 1);
      var sp = (BASE_SPEED + SPEED_UP * prog) * (state.slowT > 0 ? HIT_SLOW_FACTOR : 1);
      state.speed = sp;
      state.dist += sp * h;

      // 捡漂流物
      var items = state.items || [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it.taken) continue;
        var idx = state.lane - it.x;
        var idd = state.dist - it.d;
        if (idx * idx + idd * idd <= ITEM_RADIUS * ITEM_RADIUS) {
          it.taken = true;
          if (it.kind === PICKUP_WOOD) state.collected.wood++;
          else state.collected.bottle++;
          events.push({ type: 'pickup', kind: it.kind, x: it.x, d: it.d, index: i });
        }
      }

      // 撞礁石/浮木：弹开 + 减速 + 短暂无敌，不扣血不失败
      if (state.invuln <= 0) {
        var obstacles = state.obstacles || [];
        for (var k = 0; k < obstacles.length; k++) {
          var o = obstacles[k];
          var dx = state.lane - o.x;
          var dd = state.dist - o.d;
          var need = o.r + BOAT_RADIUS;
          if (dx * dx + dd * dd < need * need) {
            state.hits++;
            state.invuln = HIT_INVULN;
            state.slowT = HIT_SLOW;
            state.speed = sp * HIT_SLOW_FACTOR;
            var side = Math.abs(dx) < 0.02 ? (state.lane >= o.x ? 1 : -1) : (dx > 0 ? 1 : -1);
            state.lane = clamp(o.x + side * (need + HIT_PUSH), -HALF_WIDTH, HALF_WIDTH);
            state.vx = side * 1.8;
            events.push({ type: 'hit', kind: o.kind, x: o.x, d: o.d, index: k });
            break;
          }
        }
      }

      // 到终点
      if (state.dist >= RUN_LENGTH) {
        state.dist = RUN_LENGTH;
        state.phase = 'finished';
        state.speed = 0;
        state.vx = 0;
        state.finishTime = state.time;
        events.push({
          type: 'finish',
          time: state.time,
          hits: state.hits,
          collected: { wood: state.collected.wood, bottle: state.collected.bottle }
        });
        break;
      }
    }
    return events;
  }

  // 漂流瓶里的小礼物：一半菜、一半鱼（鱼按 46/30/17/7 的权重）
  function rollBottle(rng) {
    var r = rand01(typeof rng === 'function' ? rng : Math.random);
    var crops = cropList();
    if (r < 0.55) {
      var ci = Math.floor(rand01(typeof rng === 'function' ? rng : Math.random) * crops.length);
      if (ci >= crops.length) ci = crops.length - 1;
      if (ci < 0) ci = 0;
      var c = crops[ci];
      return { type: 'crop', id: c.id, n: 1, label: c.name + ' ×1' };
    }
    var fish = fishList();
    var total = 0;
    var weights = [];
    for (var i = 0; i < fish.length; i++) {
      var w = (isNum(fish[i].weight) && fish[i].weight > 0) ? fish[i].weight : 1;
      weights.push(w);
      total += w;
    }
    var roll = rand01(typeof rng === 'function' ? rng : Math.random) * total;
    var chosen = fish[fish.length - 1];
    for (var j = 0; j < fish.length; j++) {
      roll -= weights[j];
      if (roll < 0) { chosen = fish[j]; break; }
    }
    return { type: 'fish', id: chosen.id, n: 1, label: chosen.name + ' ×1' };
  }

  // 栈桥边的小船上船点：栈桥入口 e = pierSeat - dir*3.0，横向 -3.0m（钓鱼点在 +1.6m）
  function boardingSpot(pierSeat) {
    if (!pierSeat || !isNum(pierSeat.x) || !isNum(pierSeat.z)) return null;
    var dx = isNum(pierSeat.dirx) ? pierSeat.dirx : 0;
    var dz = isNum(pierSeat.dirz) ? pierSeat.dirz : 0;
    var ex = pierSeat.x - dx * 3.0;
    var ez = pierSeat.z - dz * 3.0;
    return {
      x: ex - dz * BOARD_LAT,
      z: ez + dx * BOARD_LAT,
      yaw: isNum(pierSeat.yaw) ? pierSeat.yaw : 0
    };
  }

  // 调试 / 测试：把船直接放到 (lane, dist)
  function setPos(state, lane, dist) {
    if (!state || typeof state !== 'object') return null;
    if (isNum(lane)) state.lane = clamp(lane, -HALF_WIDTH, HALF_WIDTH);
    if (isNum(dist)) state.dist = clamp(dist, 0, RUN_LENGTH);
    state.vx = 0;
    return getState(state);
  }

  function getState(state) {
    if (!state || typeof state !== 'object') return null;
    var items = state.items || [];
    var left = 0;
    for (var i = 0; i < items.length; i++) if (!items[i].taken) left++;
    return {
      phase: state.phase,
      dist: Math.round(state.dist * 100) / 100,
      lane: Math.round(state.lane * 100) / 100,
      time: Math.round(state.time * 100) / 100,
      speed: Math.round(state.speed * 100) / 100,
      hits: state.hits,
      slowT: state.slowT,
      invuln: state.invuln,
      remaining: Math.round(Math.max(0, RUN_LENGTH - state.dist) * 100) / 100,
      collected: { wood: state.collected.wood, bottle: state.collected.bottle },
      itemsLeft: left,
      items: items.map(function (it) { return { kind: it.kind, x: it.x, d: it.d, taken: !!it.taken }; }),
      obstacles: (state.obstacles || []).map(function (o) { return { kind: o.kind, x: o.x, d: o.d, r: o.r }; })
    };
  }

  var BoatLogic = {
    RUN_LENGTH: RUN_LENGTH,
    BASE_SPEED: BASE_SPEED,
    SPEED_UP: SPEED_UP,
    STEER_SPEED: STEER_SPEED,
    STEER_ACCEL: STEER_ACCEL,
    HALF_WIDTH: HALF_WIDTH,
    BOAT_RADIUS: BOAT_RADIUS,
    ITEM_RADIUS: ITEM_RADIUS,
    HIT_INVULN: HIT_INVULN,
    HIT_SLOW: HIT_SLOW,
    HIT_SLOW_FACTOR: HIT_SLOW_FACTOR,
    HIT_PUSH: HIT_PUSH,
    ROW_START: ROW_START,
    ROW_GAP: ROW_GAP,
    ROW_END_MARGIN: ROW_END_MARGIN,
    ITEM_START: ITEM_START,
    ITEM_GAP: ITEM_GAP,
    ITEM_END_MARGIN: ITEM_END_MARGIN,
    BOARD_LAT: BOARD_LAT,
    DEFAULT_SEED: DEFAULT_SEED,
    PICKUP_WOOD: PICKUP_WOOD,
    PICKUP_BOTTLE: PICKUP_BOTTLE,
    create: create,
    update: update,
    rollBottle: rollBottle,
    boardingSpot: boardingSpot,
    setPos: setPos,
    getState: getState
  };
  SF.BoatLogic = BoatLogic;

  // ============================================================
  // 二、视觉层：SF.createBoatRun(opts)
  //     opts = { palette: SF.timePalette(tod), aspect, duangPower, seed }
  //     独立 scene / camera；返回 update/getState/resize/debugPut/dispose
  // ============================================================
  SF.createBoatRun = function (opts) {
    if (!THREE || typeof THREE.Scene !== 'function') return null;
    opts = opts || {};
    var pal = opts.palette || (SF.timePalette ? SF.timePalette(0.24) : null);
    if (!pal || !pal.skyTop) return null;

    function col(arr) { return new THREE.Color().setRGB(arr[0], arr[1], arr[2], THREE.SRGBColorSpace); }
    function clampv(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
    function dampv(a, b, l, dt) { return a + (b - a) * (1 - Math.exp(-l * dt)); }
    function dirFrom(el, az) {
      return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    }

    var state = BoatLogic.create({ seed: opts.seed });
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(44, opts.aspect || 1.5, 0.12, 340);
    var portrait = false, camBack = 8.6, camUp = 4.6, camAhead = 6.5;
    scene.fog = new THREE.Fog(col(pal.fog), 36, 150);

    // ---------- 灯光 ----------
    var hemi = new THREE.HemisphereLight(col(pal.hemiSky), col(pal.hemiGround), isNum(pal.hemiInt) ? pal.hemiInt : 1.1);
    scene.add(hemi);
    var sun = new THREE.DirectionalLight(col(pal.lightColor), isNum(pal.lightInt) ? pal.lightInt : 1.8);
    var lel = isNum(pal.lightEl) ? pal.lightEl : 0.48;
    var laz = isNum(pal.lightAz) ? pal.lightAz : 1.0;
    sun.position.set(Math.cos(lel) * Math.sin(laz) * 40, Math.max(5, Math.sin(lel) * 40 + 8), Math.cos(lel) * Math.cos(laz) * 40);
    scene.add(sun);

    // ---------- 天空穹顶（渐变 + 太阳/月亮 + 星星，跟随相机）----------
    var sunDir = dirFrom(isNum(pal.sunEl) ? pal.sunEl : 0.45, isNum(pal.sunAz) ? pal.sunAz : 1.0);
    var moonDir = dirFrom(isNum(pal.moonEl) ? pal.moonEl : 0.6, isNum(pal.moonAz) ? pal.moonAz : 2.2);
    var skyU = {
      uTime: { value: 0 },
      uTop: { value: col(pal.skyTop) },
      uMid: { value: col(pal.skyMid) },
      uHorizon: { value: col(pal.skyHorizon) },
      uSunDir: { value: sunDir },
      uSunColor: { value: col(pal.waterGlow) },
      uSunGlow: { value: isNum(pal.sunGlow) ? pal.sunGlow : 1 },
      uMoonDir: { value: moonDir },
      uMoonGlow: { value: isNum(pal.moonGlow) ? pal.moonGlow : 0 },
      uStars: { value: isNum(pal.night) ? pal.night : 0 }
    };
    var skyMat = new THREE.ShaderMaterial({
      uniforms: skyU,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: [
        'varying vec3 vDir;',
        'void main() {',
        '  vDir = position;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vDir;',
        'uniform float uTime;',
        'uniform vec3 uTop;',
        'uniform vec3 uMid;',
        'uniform vec3 uHorizon;',
        'uniform vec3 uSunDir;',
        'uniform vec3 uSunColor;',
        'uniform float uSunGlow;',
        'uniform vec3 uMoonDir;',
        'uniform float uMoonGlow;',
        'uniform float uStars;',
        'float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }',
        'void main() {',
        '  vec3 d = normalize(vDir);',
        '  float h = max(d.y, 0.0);',
        '  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.34, h));',
        '  col = mix(col, uTop, smoothstep(0.26, 0.9, h));',
        '  col = mix(col, uHorizon, smoothstep(0.0, -0.2, d.y));',
        '  float sd = max(dot(d, normalize(uSunDir)), 0.0);',
        '  float sunDisc = smoothstep(0.9993, 0.9998, sd);',
        '  float sunHalo = pow(sd, 180.0) * 0.55 + pow(sd, 14.0) * 0.16;',
        '  col += uSunColor * (sunDisc * 2.6 + sunHalo) * uSunGlow;',
        '  float md = max(dot(d, normalize(uMoonDir)), 0.0);',
        '  float moonDisc = smoothstep(0.9994, 0.99985, md);',
        '  col += vec3(0.82, 0.9, 1.0) * (moonDisc * 1.8 + pow(md, 140.0) * 0.4 + pow(md, 16.0) * 0.08) * uMoonGlow;',
        '  vec3 sp = floor(d * 230.0);',
        '  float rnd = hash3(sp);',
        '  float star = step(0.992, rnd) * smoothstep(0.06, 0.28, d.y);',
        '  float tw = 0.6 + 0.4 * sin(uTime * 2.2 + rnd * 50.0);',
        '  col += vec3(0.85, 0.92, 1.0) * star * tw * uStars;',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    var sky = new THREE.Mesh(new THREE.SphereGeometry(220, 32, 20), skyMat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    scene.add(sky);

    // ---------- 海面（开阔海：渐变 + 波纹法线 + 太阳/月亮反光 + 白浪花 + 雾）----------
    var waterU = {
      uTime: { value: 0 },
      uDeep: { value: col(pal.waterDeep) },
      uMid: { value: col(pal.waterMid) },
      uShallow: { value: col(pal.waterShallow) },
      uGlow: { value: col(pal.waterGlow) },
      uFog: { value: col(pal.fog) },
      uSunDir: { value: sfLightDir() },
      uSunGlow: { value: isNum(pal.sunGlow) ? pal.sunGlow : 1 },
      uMoonDir: { value: moonDir.clone() },
      uMoonGlow: { value: isNum(pal.moonGlow) ? pal.moonGlow : 0 },
      uNight: { value: isNum(pal.night) ? pal.night : 0 },
      uCam: { value: new THREE.Vector3(0, 4, 8) }
    };
    function sfLightDir() {
      var el = isNum(pal.lightEl) ? pal.lightEl : 0.48;
      var az = isNum(pal.lightAz) ? pal.lightAz : 1.0;
      return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    }
    var waterMat = new THREE.ShaderMaterial({
      uniforms: waterU,
      vertexShader: [
        'uniform float uTime;',
        'varying vec3 vWorld;',
        'float waveH(vec2 p, float t) {',
        '  float h = sin(p.x * 0.32 + t * 0.9) * 0.5;',
        '  h += sin(p.y * 0.27 - t * 0.7 + p.x * 0.12) * 0.45;',
        '  h += sin((p.x + p.y) * 0.55 + t * 1.3) * 0.22;',
        '  h += sin((p.x - p.y) * 0.9 - t * 1.6) * 0.12;',
        '  h += sin(p.x * 1.7 + p.y * 0.6 + t * 2.0) * 0.05;',
        '  return h;',
        '}',
        'void main() {',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  wp.y += waveH(wp.xz, uTime) * 0.05;',
        '  vWorld = wp.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime;',
        'uniform vec3 uDeep;',
        'uniform vec3 uMid;',
        'uniform vec3 uShallow;',
        'uniform vec3 uGlow;',
        'uniform vec3 uFog;',
        'uniform vec3 uSunDir;',
        'uniform float uSunGlow;',
        'uniform vec3 uMoonDir;',
        'uniform float uMoonGlow;',
        'uniform float uNight;',
        'uniform vec3 uCam;',
        'varying vec3 vWorld;',
        'float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }',
        'float vnoise(vec2 p) {',
        '  vec2 i = floor(p);',
        '  vec2 f = fract(p);',
        '  f = f * f * (3.0 - 2.0 * f);',
        '  float a = hash21(i);',
        '  float b = hash21(i + vec2(1.0, 0.0));',
        '  float c = hash21(i + vec2(0.0, 1.0));',
        '  float d = hash21(i + vec2(1.0, 1.0));',
        '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
        '}',
        'float fbm2(vec2 p) { return vnoise(p) * 0.66 + vnoise(p * 2.03 + vec2(17.1, 9.2)) * 0.34; }',
        'void main() {',
        '  vec2 p = vWorld.xz;',
        '  float t = uTime;',
        '  float w1 = sin(p.y * 0.22 + t * 0.9 + sin(p.x * 0.08) * 1.2);',
        '  float w2 = sin((p.x + p.y) * 0.42 - t * 1.2);',
        '  float nx = cos(p.x * 0.33 + t * 1.0) * 0.09 + cos((p.x + p.y) * 0.8 + t * 1.5) * 0.05 + (vnoise(p * 0.6 + vec2(t * 0.25, 0.0)) - 0.5) * 0.12;',
        '  float nz = cos(p.y * 0.28 - t * 0.8) * 0.08 + cos((p.x - p.y) * 0.7 - t * 1.3) * 0.05 + (vnoise(p * 0.55 + vec2(0.0, -t * 0.22)) - 0.5) * 0.12;',
        '  vec3 n = normalize(vec3(-nx, 1.0, -nz));',
        '  vec3 V = normalize(uCam - vWorld);',
        '  float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);',
        '  float big = fbm2(p * 0.05 + vec2(t * 0.02, -t * 0.015));',
        '  vec3 col = mix(uDeep, uMid, clamp(0.35 + big * 0.55 + w1 * 0.08, 0.0, 1.0));',
        '  col = mix(col, uShallow, smoothstep(0.58, 0.9, big) * (1.0 - uNight * 0.5) * 0.35);',
        '  col += vec3(0.05, 0.08, 0.08) * smoothstep(0.55, 1.0, w1) * (1.0 - uNight * 0.6);',
        '  col = mix(col, uFog, fres * 0.5);',
        '  vec3 R = reflect(-V, n);',
        '  float sunA = max(dot(R, normalize(uSunDir)), 0.0);',
        '  float sunPath = pow(sunA, 24.0) + pow(sunA, 90.0) * 1.2;',
        '  float sparkle = vnoise(p * 2.7 + vec2(t * 0.5, t * 0.35)) * vnoise(p * 5.1 - vec2(t * 0.4, 0.0));',
        '  col += uGlow * sunPath * uSunGlow * 0.9;',
        '  col += vec3(1.0, 0.94, 0.78) * smoothstep(0.34, 0.58, sparkle) * pow(sunA, 12.0) * uSunGlow * 1.8;',
        '  float moonA = max(dot(R, normalize(uMoonDir)), 0.0);',
        '  col += vec3(0.78, 0.86, 1.0) * (pow(moonA, 30.0) * 0.45 + pow(moonA, 120.0) * 0.8) * uMoonGlow;',
        '  float foam = smoothstep(0.82, 0.97, vnoise(p * 1.9 + vec2(t * 0.18, t * 0.12))) * smoothstep(0.7, 0.95, w2 * 0.5 + 0.5);',
        '  col = mix(col, vec3(0.96, 0.97, 0.96), foam * 0.35 * (1.0 - uNight * 0.5));',
        '  float d = length(vWorld - uCam);',
        '  col = mix(col, uFog, smoothstep(50.0, 150.0, d));',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    var water = new THREE.Mesh(new THREE.PlaneGeometry(560, 540, 72, 64), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -0.03, -130);
    scene.add(water);

    // ---------- 材质 ----------
    var M = {
      hull: new THREE.MeshLambertMaterial({ color: 0xd85f4a }),
      white: new THREE.MeshLambertMaterial({ color: 0xfff4e2 }),
      wood: new THREE.MeshLambertMaterial({ color: 0xb97b4f }),
      woodDark: new THREE.MeshLambertMaterial({ color: 0x7a4f31 }),
      sail: new THREE.MeshLambertMaterial({ color: 0xfff1d6, side: THREE.DoubleSide }),
      stripe: new THREE.MeshLambertMaterial({ color: 0xe8654a, side: THREE.DoubleSide }),
      shirt: new THREE.MeshLambertMaterial({ color: 0x5b8fd6 }),
      overalls: new THREE.MeshLambertMaterial({ color: 0x395a8c }),
      skin: new THREE.MeshLambertMaterial({ color: 0xf6cfa8 }),
      hair: new THREE.MeshLambertMaterial({ color: 0x4a3526 }),
      hat: new THREE.MeshLambertMaterial({ color: 0xe9c46a }),
      hatBand: new THREE.MeshLambertMaterial({ color: 0x9a5a3a }),
      scarf: new THREE.MeshLambertMaterial({ color: 0xe8644c }),
      rock: new THREE.MeshLambertMaterial({ color: 0x77828c }),
      rockLight: new THREE.MeshLambertMaterial({ color: 0x99a3ab }),
      moss: new THREE.MeshLambertMaterial({ color: 0x6b9a5e }),
      sand: new THREE.MeshLambertMaterial({ color: 0xe8d6a6 }),
      leaf: new THREE.MeshLambertMaterial({ color: 0x5f9a54 }),
      bottle: new THREE.MeshLambertMaterial({ color: 0xbfe9e4, transparent: true, opacity: 0.86 }),
      foam: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
      glow: new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }),
      spark: new THREE.MeshBasicMaterial({ color: 0xfff3b0 }),
      cloud: new THREE.MeshLambertMaterial({ color: col(pal.cloud) })
    };

    function addBox(parent, w, h, d, mat, x, y, z, ry) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      if (ry) m.rotation.y = ry;
      parent.add(m);
      return m;
    }
    function addSphere(parent, r, mat, x, y, z, sx, sy, sz) {
      var m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), mat);
      m.position.set(x, y, z);
      if (sx) m.scale.set(sx, sy, sz);
      parent.add(m);
      return m;
    }
    function addCyl(parent, rt, rb, h, mat, x, y, z, seg) {
      var m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 8), mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    }

    // ---------- 小船 ----------
    var boat = new THREE.Group();
    scene.add(boat);
    var boatBody = new THREE.Group();
    boat.add(boatBody);
    // 船身：红船壳 + 白舷边 + 木船底 + 船头船尾尖
    addBox(boatBody, 0.86, 0.34, 2.05, M.hull, 0, 0.17, 0);
    addBox(boatBody, 0.68, 0.06, 1.66, M.wood, 0, 0.35, 0);
    [-0.43, 0.43].forEach(function (rx) {
      addBox(boatBody, 0.07, 0.1, 2.12, M.white, rx, 0.35, 0);
    });
    [1.08, -1.08].forEach(function (ez) {
      var tip = addBox(boatBody, 0.58, 0.34, 0.58, M.hull, 0, 0.17, ez, Math.PI / 4);
      tip.scale.y = 0.98;
    });
    addBox(boatBody, 0.72, 0.06, 0.18, M.woodDark, 0, 0.4, 0.58);
    addBox(boatBody, 0.72, 0.06, 0.18, M.woodDark, 0, 0.4, -0.58);
    // 桅杆 + 三角帆 + 小旗
    addCyl(boatBody, 0.034, 0.046, 2.25, M.woodDark, 0, 1.5, -0.3, 8);
    var boom = addCyl(boatBody, 0.026, 0.026, 1.3, M.wood, 0.28, 1.32, -0.3, 7);
    boom.rotation.z = Math.PI / 2;
    var sailShape = new THREE.Shape();
    sailShape.moveTo(0, 0);
    sailShape.lineTo(1.18, 0.08);
    sailShape.lineTo(0.04, 1.5);
    sailShape.closePath();
    var sail = new THREE.Mesh(new THREE.ShapeGeometry(sailShape), M.sail);
    sail.position.set(-0.03, 1.34, -0.32);
    boatBody.add(sail);
    var stripeShape = new THREE.Shape();
    stripeShape.moveTo(0.02, 0.5);
    stripeShape.lineTo(0.82, 0.25);
    stripeShape.lineTo(0.86, 0.46);
    stripeShape.lineTo(0.1, 0.82);
    stripeShape.closePath();
    var sailStripe = new THREE.Mesh(new THREE.ShapeGeometry(stripeShape), M.stripe);
    sailStripe.position.set(-0.03, 1.34, -0.315);
    boatBody.add(sailStripe);
    var flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0);
    flagShape.lineTo(0.42, 0.14);
    flagShape.lineTo(0, 0.28);
    flagShape.closePath();
    var flag = new THREE.Mesh(new THREE.ShapeGeometry(flagShape), M.stripe);
    flag.position.set(0.02, 2.5, -0.3);
    boatBody.add(flag);
    // 船头小灯
    addSphere(boatBody, 0.06, M.glow, 0, 0.5, -1.12);

    // 船上的小探险家（程序化小人，坐在船尾）
    var rider = new THREE.Group();
    rider.position.set(0, 0.38, 0.46);
    boatBody.add(rider);
    addSphere(rider, 0.21, M.shirt, 0, 0.3, 0, 1, 1.05, 0.88);
    addSphere(rider, 0.2, M.overalls, 0, 0.19, 0, 1, 0.62, 0.9);
    addSphere(rider, 0.17, M.skin, 0, 0.62, 0);
    addSphere(rider, 0.18, M.hair, 0, 0.67, -0.02, 1.02, 0.95, 1.0);
    addCyl(rider, 0.24, 0.25, 0.028, M.hat, 0, 0.78, 0.01, 20);
    addCyl(rider, 0.12, 0.15, 0.13, M.hat, 0, 0.85, 0.01, 16);
    addCyl(rider, 0.151, 0.155, 0.035, M.hatBand, 0, 0.81, 0.01, 16);
    var rScarf = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.042, 8, 16), M.scarf);
    rScarf.rotation.x = Math.PI / 2;
    rScarf.position.set(0, 0.46, 0);
    rider.add(rScarf);
    [-1, 1].forEach(function (side) {
      var arm = addCyl(rider, 0.045, 0.04, 0.24, M.shirt, side * 0.22, 0.36, 0.05, 7);
      arm.rotation.z = side * 0.55;
    });
    [-1, 1].forEach(function (side) {
      addSphere(rider, 0.045, M.skin, side * 0.285, 0.27, 0.1);
    });

    // 船尾水花（随船移动）
    var wake = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 2.6), M.foam);
    wake.rotation.x = -Math.PI / 2;
    wake.position.set(0, 0.02, 2.0);
    scene.add(wake);
    var wake2 = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 1.9), M.foam);
    wake2.rotation.x = -Math.PI / 2;
    wake2.position.set(0.25, 0.025, 1.7);
    scene.add(wake2);

    // ---------- 障碍（礁石 / 浮木）----------
    var obsVis = [];
    for (var oi = 0; oi < state.obstacles.length; oi++) {
      var o = state.obstacles[oi];
      var og = new THREE.Group();
      og.position.set(o.x, 0, -o.d);
      var oring = new THREE.Mesh(new THREE.RingGeometry(o.r * 1.12, o.r * 1.5, 22), M.foam);
      oring.rotation.x = -Math.PI / 2;
      oring.position.y = 0.02;
      og.add(oring);
      if (o.kind === 'rock') {
        var r1 = new THREE.Mesh(new THREE.DodecahedronGeometry(o.r * 0.9, 0), M.rock);
        r1.position.y = 0.22;
        r1.scale.y = 0.82;
        og.add(r1);
        var r2 = new THREE.Mesh(new THREE.DodecahedronGeometry(o.r * 0.52, 0), M.rockLight);
        r2.position.set(o.r * 0.42, 0.58, -0.12);
        og.add(r2);
        var moss = new THREE.Mesh(new THREE.SphereGeometry(o.r * 0.36, 9, 7), M.moss);
        moss.position.set(-o.r * 0.22, 0.63, 0.12);
        moss.scale.y = 0.5;
        og.add(moss);
      } else {
        var log = new THREE.Mesh(new THREE.CylinderGeometry(o.r * 0.55, o.r * 0.62, 1.8, 9), M.woodDark);
        log.rotation.z = Math.PI / 2;
        log.rotation.y = 0.35;
        log.position.y = 0.13;
        og.add(log);
        var log2 = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.72, 7), M.wood);
        log2.rotation.z = Math.PI / 2;
        log2.position.set(0.36, 0.22, 0.26);
        og.add(log2);
      }
      scene.add(og);
      obsVis.push({ group: og, ring: oring, phase: oi * 0.9 });
    }

    // ---------- 漂流物（漂流木 / 漂流瓶）----------
    var itemVis = [];
    for (var ii = 0; ii < state.items.length; ii++) {
      var it = state.items[ii];
      var ig = new THREE.Group();
      ig.position.set(it.x, 0, -it.d);
      var iring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.56, 20), M.glow);
      iring.rotation.x = -Math.PI / 2;
      iring.position.y = 0.02;
      ig.add(iring);
      var inner = new THREE.Group();
      inner.position.y = 0.22;
      ig.add(inner);
      if (it.kind === PICKUP_WOOD) {
        var p1 = addBox(inner, 0.56, 0.12, 0.22, M.wood, 0, 0, 0, 0.3);
        addBox(inner, 0.4, 0.1, 0.18, M.woodDark, 0.12, 0.1, 0.06, 0.1);
        p1.scale.y = 1;
      } else {
        var b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.34, 10), M.bottle);
        b1.position.y = 0.12;
        inner.add(b1);
        var b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.14, 8), M.bottle);
        b2.position.y = 0.34;
        inner.add(b2);
        var cork = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.04, 0.06, 8), M.wood);
        cork.position.y = 0.43;
        inner.add(cork);
        addBox(inner, 0.1, 0.16, 0.03, M.sail, 0, 0.12, 0.075);
        inner.rotation.z = 0.32;
        inner.rotation.x = 0.2;
      }
      scene.add(ig);
      itemVis.push({ group: ig, inner: inner, ring: iring, phase: ii * 1.31 });
    }

    // ---------- 终点拱门（浮标 + 终点横幅）----------
    var finishGroup = new THREE.Group();
    finishGroup.position.set(0, 0, -RUN_LENGTH);
    scene.add(finishGroup);
    [-1, 1].forEach(function (side) {
      var px = side * (HALF_WIDTH + 0.55);
      var pole = addCyl(finishGroup, 0.07, 0.09, 3.0, M.white, px, 1.5, 0, 8);
      pole.scale.y = 1;
      for (var k = 0; k < 4; k++) {
        var band = addCyl(finishGroup, 0.085, 0.085, 0.24, M.hull, px, 0.55 + k * 0.62, 0, 8);
        band.scale.y = 1;
      }
      addSphere(finishGroup, 0.14, M.hat, px, 3.05, 0);
      var bring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.72, 20), M.foam);
      bring.rotation.x = -Math.PI / 2;
      bring.position.set(px, 0.02, 0);
      finishGroup.add(bring);
    });
    function makeBannerTexture() {
      var cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = 112;
      var c = cv.getContext('2d');
      c.fillStyle = '#fff6e2';
      c.fillRect(0, 0, 512, 112);
      c.strokeStyle = '#e8654a';
      c.lineWidth = 10;
      c.strokeRect(5, 5, 502, 102);
      c.fillStyle = '#d8553f';
      c.font = 'bold 62px "Microsoft YaHei", "PingFang SC", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('终 点', 256, 60);
      var tex = new THREE.CanvasTexture(cv);
      if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }
    var bannerMat = new THREE.MeshBasicMaterial({ map: makeBannerTexture(), side: THREE.DoubleSide, transparent: true });
    var banner = new THREE.Mesh(new THREE.PlaneGeometry(HALF_WIDTH * 2 + 0.7, 0.78), bannerMat);
    banner.position.set(0, 2.78, 0);
    finishGroup.add(banner);
    // 拱门两侧浮标
    var buoyVis = [];
    for (var bd = 28; bd < RUN_LENGTH - 10; bd += 30) {
      [-1, 1].forEach(function (side) {
        var bg = new THREE.Group();
        bg.position.set(side * (HALF_WIDTH + 1.15), 0, -bd);
        addCyl(bg, 0.09, 0.13, 0.42, M.white, 0, 0.16, 0, 8);
        addCyl(bg, 0.1, 0.1, 0.16, M.hull, 0, 0.28, 0, 8);
        addSphere(bg, 0.08, M.hat, 0, 0.44, 0);
        var brg = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.46, 16), M.foam);
        brg.rotation.x = -Math.PI / 2;
        brg.position.y = 0.02;
        bg.add(brg);
        scene.add(bg);
        buoyVis.push({ group: bg, phase: bd * 0.17 + side });
      });
    }

    // ---------- 远景：小岛 / 云 ----------
    function makeIslet(x, z, s) {
      var g = new THREE.Group();
      g.position.set(x, 0, z);
      g.scale.setScalar(s);
      addCyl(g, 3.2, 3.5, 0.5, M.sand, 0, 0.05, 0, 16);
      addSphere(g, 2.6, M.leaf, 0, 0.72, 0, 1, 0.55, 1);
      addSphere(g, 1.5, M.leaf, 1.6, 0.55, 0.6, 1, 0.5, 1);
      var trunk = addCyl(g, 0.1, 0.15, 2.2, M.woodDark, -0.5, 1.7, 0, 7);
      trunk.rotation.z = 0.12;
      addSphere(g, 0.55, M.leaf, -0.65, 2.85, 0, 1, 0.55, 1);
      addSphere(g, 0.4, M.leaf, -1.15, 2.65, 0.2, 1, 0.55, 1);
      var rg = new THREE.Mesh(new THREE.RingGeometry(3.6, 4.3, 22), M.foam);
      rg.rotation.x = -Math.PI / 2;
      rg.position.y = 0.03;
      g.add(rg);
      scene.add(g);
    }
    makeIslet(-34, -62, 1.1);
    makeIslet(38, -100, 1.3);
    makeIslet(-44, -138, 1.25);
    makeIslet(30, -186, 1.15);

    var cloudVis = [];
    [[-26, 15, -30, 1.2], [30, 17, -62, 1.1], [-38, 18, -98, 1.3], [26, 16, -128, 1.2], [-20, 19, -166, 1.35], [40, 20, -196, 1.2]].forEach(function (c, i) {
      var cg = new THREE.Group();
      cg.position.set(c[0], c[1], c[2]);
      cg.scale.setScalar(c[3]);
      addSphere(cg, 2.4, M.cloud, 0, 0, 0, 1, 0.6, 0.75);
      addSphere(cg, 1.7, M.cloud, 2.1, 0.15, 0, 1, 0.62, 0.7);
      addSphere(cg, 1.5, M.cloud, -2.0, 0.05, 0, 1, 0.58, 0.7);
      scene.add(cg);
      cloudVis.push({ group: cg, baseX: c[0], phase: i * 1.7 });
    });

    // ---------- 星星碎片（拾取/撞礁的小反馈）----------
    var SPARK_N = 24;
    var sparkGeo = new THREE.SphereGeometry(0.075, 6, 5);
    var sparks = [];
    for (var si = 0; si < SPARK_N; si++) {
      var sm = new THREE.Mesh(sparkGeo, M.spark);
      sm.visible = false;
      scene.add(sm);
      sparks.push({ mesh: sm, vx: 0, vy: 0, vz: 0, life: 0, max: 0 });
    }
    var sparkCursor = 0;
    function spawnSparks(x, y, z, n) {
      for (var k = 0; k < n; k++) {
        var s = sparks[sparkCursor % sparkN()];
        sparkCursor++;
        var a = Math.random() * Math.PI * 2;
        var sp = 0.8 + Math.random() * 1.6;
        s.vx = Math.cos(a) * sp;
        s.vy = 1.2 + Math.random() * 1.6;
        s.vz = Math.sin(a) * sp;
        s.life = 0.5 + Math.random() * 0.25;
        s.max = s.life;
        s.mesh.position.set(x, y, z);
        s.mesh.visible = true;
        s.mesh.scale.setScalar(0.6 + Math.random() * 0.6);
      }
    }
    function sparkN() { return SPARK_N; }

    // ---------- 镜头 / 动画状态 ----------
    var portraitMode = false;
    function applyAspect(a) {
      aspect = isNum(a) && a > 0 ? a : 1.5;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      portraitMode = aspect < 0.95;
      if (portraitMode) { camBack = 11.2; camUp = 5.7; camAhead = 8.2; }
      else { camBack = 8.6; camUp = 4.6; camAhead = 6.5; }
    }
    var aspect = 1.5;
    applyAspect(opts.aspect || 1.5);

    var time = 0;
    var trauma = 0;
    var steerShown = 0;
    var duang = 0;
    var camPos = new THREE.Vector3(state.lane * 0.55, camUp, camBack);
    var camLook = new THREE.Vector3(state.lane * 0.8, 0.55, -camAhead);
    var disposed = false;
    var riderBaseY = 0.38;

    function update(dt, input) {
      if (disposed) return [];
      var step = isNum(dt) ? Math.max(0, Math.min(dt, 0.05)) : 0;
      var events = BoatLogic.update(state, step, input);
      time += step;

      // 反馈
      for (var ei = 0; ei < events.length; ei++) {
        var ev = events[ei];
        if (ev.type === 'pickup') {
          if (itemVis[ev.index]) itemVis[ev.index].group.visible = false;
          spawnSparks(ev.x, 0.7, -ev.d, 7);
          duang = Math.min(0.14, duang + 0.07);
        } else if (ev.type === 'hit') {
          trauma = Math.max(trauma, 0.55);
          duang = 0.2;
          spawnSparks(ev.x, 0.6, -ev.d, 10);
        } else if (ev.type === 'finish') {
          spawnSparks(0, 2.4, -RUN_LENGTH, 18);
        }
      }
      duang = dampv(duang, 0, 9, step);
      trauma = Math.max(0, trauma - step * 1.5);
      steerShown = dampv(steerShown, input && isNum(input.x) ? clampv(input.x, -1, 1) : 0, 6, step);

      // 船
      var moving = state.phase !== 'finished';
      var bob = Math.sin(time * 2.1) * 0.05 + Math.sin(time * 3.3 + 0.7) * 0.022 * (moving ? 1 : 0.45);
      boat.position.set(state.lane, bob, -state.dist);
      boat.rotation.y = -steerShown * 0.09;
      boat.rotation.z = -steerShown * 0.15 + Math.sin(time * 1.6) * 0.028;
      boat.rotation.x = Math.sin(time * 1.25) * 0.022 - (state.slowT > 0 ? 0.035 : 0);
      boatBody.scale.set(1 + duang * 0.42, 1 - duang, 1 + duang * 0.42);
      // 小探险家：跟着船轻轻弹；神奇果开着时更弹
      var gait = opts.duangPower ? 1 : 0;
      rider.position.y = 0.38 + Math.sin(time * (2.1 + gait * 1.1) + 0.5) * (0.015 + gait * 0.05);
      rider.scale.set(1 + gait * Math.abs(Math.sin(time * 3.1)) * 0.05, 1 - gait * Math.abs(Math.sin(time * 3.1)) * 0.09, 1 + gait * Math.abs(Math.sin(time * 3.1)) * 0.05);
      var wOp = moving ? 0.16 + 0.14 * Math.abs(steerShown) + 0.05 * Math.sin(time * 6) : 0.06;
      wake.material.opacity = wOp;
      wake2.material.opacity = wOp * 0.7;
      wake.position.set(state.lane, 0.025, -state.dist + 2.05);
      wake.rotation.z = -steerShown * 0.08;
      wake2.position.set(state.lane + 0.22 * Math.sin(time * 2.2), 0.03, -state.dist + 1.75);

      // 障碍 / 漂流物 / 浮标
      var i;
      for (i = 0; i < obsVis.length; i++) {
        var ov = obsVis[i];
        ov.group.position.y = Math.sin(time * 1.4 + ov.phase) * 0.028;
        var oo = state.obstacles[i];
        if (oo) {
          var rp = 1 + Math.sin(time * 2.0 + ov.phase) * 0.05;
          ov.ring.scale.setScalar(rp);
        }
      }
      for (i = 0; i < itemVis.length; i++) {
        var iv = itemVis[i];
        if (!iv.group.visible) continue;
        iv.group.position.y = Math.sin(time * 2.3 + iv.phase) * 0.07;
        iv.inner.rotation.y = time * 1.1 + iv.phase;
        iv.ring.scale.setScalar(1 + Math.sin(time * 2.6 + iv.phase) * 0.08);
      }
      for (i = 0; i < buoyVis.length; i++) {
        var bv = buoyVis[i];
        bv.group.position.y = Math.sin(time * 1.8 + bv.phase) * 0.04;
        bv.group.rotation.z = Math.sin(time * 1.5 + bv.phase) * 0.08;
      }
      for (i = 0; i < cloudVis.length; i++) {
        var cv = cloudVis[i];
        cv.group.position.x = cv.baseX + Math.sin(time * 0.06 + cv.phase) * 3.5;
      }
      // 终点横幅到点后微微摆动
      if (state.phase === 'finished') {
        banner.rotation.z = Math.sin(time * 3) * 0.02;
        finishGroup.position.y = Math.sin(time * 2.0) * 0.02;
      }

      // 星星碎片
      for (i = 0; i < sparks.length; i++) {
        var sp = sparks[i];
        if (sp.life <= 0) continue;
        sp.life -= step;
        if (sp.life <= 0) { sp.mesh.visible = false; continue; }
        sp.vy -= 4.2 * step;
        sp.mesh.position.x += sp.vx * step;
        sp.mesh.position.y += sp.vy * step;
        sp.mesh.position.z += sp.vz * step;
        var k = Math.max(0, sp.life / sp.max);
        sp.mesh.scale.setScalar(0.35 + k * 0.8);
        sp.mesh.visible = true;
      }

      // 镜头
      var tx = state.lane, tz = -state.dist;
      camPos.x = dampv(camPos.x, tx * 0.55, 3.2, step);
      camPos.y = dampv(camPos.y, camUp + bob * 0.4, 3.0, step);
      camPos.z = dampv(camPos.z, tz + camBack, 4.0, step);
      camLook.x = dampv(camLook.x, tx * 0.8, 4.0, step);
      camLook.y = dampv(camLook.y, 0.55, 3.0, step);
      camLook.z = dampv(camLook.z, tz - camAhead, 4.2, step);
      camera.position.copy(camPos);
      if (trauma > 0) {
        camera.position.x += Math.sin(time * 47) * trauma * 0.12;
        camera.position.y += Math.sin(time * 53) * trauma * 0.08;
      }
      camera.lookAt(camLook);

      // 天空/海面 uniform
      skyU.uTime.value = time;
      sky.position.copy(camera.position);
      waterU.uTime.value = time;
      waterU.uCam.value.copy(camera.position);
      return events;
    }

    function resize(a) { applyAspect(a); }

    function debugPut(lane, dist) {
      var out = BoatLogic.setPos(state, lane, dist);
      return out;
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      var geos = [], mats = [], seenG = [], seenM = [];
      scene.traverse(function (o) {
        if (o.geometry && seenG.indexOf(o.geometry) < 0) { seenG.push(o.geometry); geos.push(o.geometry); }
        if (o.material) {
          var ms = Array.isArray(o.material) ? o.material : [o.material];
          for (var k = 0; k < ms.length; k++) {
            if (ms[k] && seenM.indexOf(ms[k]) < 0) { seenM.push(ms[k]); mats.push(ms[k]); }
          }
        }
      });
      for (var i = 0; i < geos.length; i++) { try { geos[i].dispose(); } catch (e) { /* ignore */ } }
      for (var j = 0; j < mats.length; j++) {
        try {
          var m = mats[j];
          if (m.map && m.map.dispose) m.map.dispose();
          m.dispose();
        } catch (e2) { /* ignore */ }
      }
      while (scene.children.length) scene.remove(scene.children[0]);
    }

    // 初始镜头 + 初始画面
    camera.position.set(camPos.x, camPos.y, camPos.z);
    camera.lookAt(camLook);
    update(0, {});

    return {
      scene: scene,
      camera: camera,
      update: update,
      getState: function () { return BoatLogic.getState(state); },
      resize: resize,
      debugPut: debugPut,
      dispose: dispose
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
