// 黏脚小岛 · 主逻辑：状态机、输入、镜头、任务链、UI、存档
(function () {
  'use strict';
  var THREE = window.THREE;
  var SF = window.SF;
  if (!THREE || !SF) return;

  var $ = function (id) { return document.getElementById(id); };
  var clamp = THREE.MathUtils.clamp;
  var damp = THREE.MathUtils.damp;
  var dampAngle = function (cur, target, lambda, dt) {
    var diff = Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
    return cur + diff * (1 - Math.exp(-lambda * dt));
  };
  function detectTouchUI() {
    try {
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return true;
    } catch (e) { /* ignore */ }
    return (navigator.maxTouchPoints || 0) > 0;
  }

  // ---------- 横竖屏：自动（触屏 + 物理横屏）+ 手动按钮强制切换 ----------
  // 旧做法只靠 CSS 媒体查询 (hover:none)/(pointer:coarse)，部分手机内置浏览器不匹配；
  // 现在由 JS 算出逻辑视口并加 class，强制切换时整页旋转 90°（竖着拿 → 横屏布局 / 横着拿 → 竖屏布局）。
  var ORIENT_KEY = 'stickyfeet.v2.orient';
  function readOrientPref() {
    try {
      var m = window.localStorage.getItem(ORIENT_KEY);
      return m === 'landscape' || m === 'portrait' ? m : 'auto';
    } catch (e) { return 'auto'; }
  }
  var orientPref = readOrientPref();
  function isHandheld() {
    return detectTouchUI() && Math.min(window.innerWidth, window.innerHeight) <= 560;
  }
  function computeView() {
    var pw = window.innerWidth, ph = window.innerHeight;
    var touch = detectTouchUI();
    var handheld = touch && Math.min(pw, ph) <= 560;
    var rot = '', landscape = false;
    if (handheld && orientPref === 'landscape') {
      landscape = true;
      if (pw <= ph) rot = 'cw';
    } else if (handheld && orientPref === 'portrait') {
      landscape = false;
      if (pw > ph) rot = 'ccw';
    } else {
      // 自动：触屏 + 物理横屏 + 高度 ≤ 560 → 横屏 HUD（与旧媒体查询一致，触摸判定用 detectTouchUI 兜底）
      landscape = touch && pw > ph && ph <= 560;
    }
    var w = rot ? ph : pw;
    var h = rot ? pw : ph;
    return { w: w, h: h, rot: rot, landscape: landscape, narrow: w <= 760, pw: pw, ph: ph };
  }
  var view = computeView();
  function toLogical(clientX, clientY) {
    if (view.rot === 'cw') return { x: clientY, y: view.pw - clientX };
    if (view.rot === 'ccw') return { x: view.ph - clientY, y: clientX };
    return { x: clientX, y: clientY };
  }
  function syncOrientBtn() {
    var b = $('orientBtn');
    if (!b) return;
    b.classList.toggle('on-touch', isHandheld());
    var lab = $('orientLabel');
    if (lab) lab.textContent = view.landscape ? '竖屏' : '横屏';
    var t = view.landscape ? '切到竖屏' : '切到横屏';
    b.title = t;
    b.setAttribute('aria-label', t);
  }
  function applyOrient() {
    view = computeView();
    var de = document.documentElement;
    de.style.setProperty('--sf-vw', view.pw + 'px');
    de.style.setProperty('--sf-vh', view.ph + 'px');
    de.classList.toggle('sf-rot-cw', view.rot === 'cw');
    de.classList.toggle('sf-rot-ccw', view.rot === 'ccw');
    de.classList.toggle('sf-landscape', view.landscape);
    de.classList.toggle('sf-landscape-sm', view.landscape && view.w <= 640);
    de.classList.toggle('sf-narrow', view.narrow);
    syncOrientBtn();
  }

  // ---------- 渲染基础 ----------
  var renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(view.w, view.h);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  var canvas = renderer.domElement;
  canvas.id = 'game-canvas';
  canvas.tabIndex = 0;
  document.body.prepend(canvas);

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(40, view.w / view.h, 0.2, 300);

  var hemi = new THREE.HemisphereLight(0xffeedb, 0x8cbd7c, 1.22);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xffc98a, 2.55);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 52;
  sun.shadow.camera.left = -16;
  sun.shadow.camera.right = 16;
  sun.shadow.camera.top = 16;
  sun.shadow.camera.bottom = -16;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  sun.shadow.camera.updateProjectionMatrix();
  var sunTarget = new THREE.Object3D();
  scene.add(sunTarget);
  sun.target = sunTarget;
  scene.add(sun);

  // 点地指示圈
  var tapRing = new THREE.Mesh(
    new THREE.RingGeometry(0.16, 0.24, 20),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
  );
  tapRing.rotation.x = -Math.PI / 2;
  tapRing.visible = false;
  scene.add(tapRing);
  var tapRingLife = 0;

  // 蓄力跳落点预览
  var landPreview = new THREE.Group();
  var landRingMat = new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide });
  var landDotMat = new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0.38, depthWrite: false });
  var landRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.32, 28), landRingMat);
  landRing.rotation.x = -Math.PI / 2;
  var landDot = new THREE.Mesh(new THREE.CircleGeometry(0.1, 18), landDotMat);
  landDot.rotation.x = -Math.PI / 2;
  landPreview.add(landRing, landDot);
  landPreview.visible = false;
  scene.add(landPreview);

  // ---------- 存档 ----------
  function loadSave() {
    var base = SF.defaultSave();
    try {
      var raw = window.localStorage.getItem(SF.SAVE_KEY);
      if (!raw) return base;
      var s = JSON.parse(raw);
      if (typeof s.unlocked === 'number') base.unlocked = clamp(Math.floor(s.unlocked), 1, SF.LEVELS.length);
      if (s.best && typeof s.best === 'object') base.best = s.best;
      base.muted = !!s.muted;
      base.seenHelp = !!s.seenHelp;
    } catch (e) { /* 无 localStorage 时内存存档 */ }
    return base;
  }
  function writeSave() {
    try {
      window.localStorage.setItem(SF.SAVE_KEY, JSON.stringify(state.save));
    } catch (e) { /* ignore */ }
  }

  // ---------- 状态 ----------
  var state = {
    phase: 'boot', // menu | playing | won_pending | won
    paused: false,
    levelId: 1,
    level: null,
    world: null,
    char: null,
    save: loadSave(),
    time: 0,
    menuTime: 0,
    tod: 0.22,
    stars: 0,
    wood: 0,
    held: null,
    job: null,
    hasGoal: false,
    goal: new THREE.Vector3(),
    built: false,
    presetIndex: 0,
    preset: SF.PRESETS[0],
    pos: new THREE.Vector3(),
    feetY: 0,
    floorY: 0,
    grounded: true,
    vy: 0,
    yaw: 0,
    prevX: 0,
    prevZ: 0,
    velx: 0,
    velz: 0,
    speed: 0,
    moving: false,
    charging: false,
    charge: 0,
    airX: 0,
    airZ: 0,
    airSpeed: 0,
    chopT: 0,
    chopDur: 0,
    chopTree: null,
    chopHit: false,
    chopFree: false,
    swingQueued: false,
    swingStyle: 0,
    swingVar: 0,
    land: 0,
    hitstop: 0,
    dying: 0,
    lastSafe: { x: 0, z: 0, y: 0 },
    cam: { yaw: 0, pitch: 0.46, dist: 7 },
    camReady: false,
    reachedPlateau: false,
    reachedFar: false,
    winCamAngle: 0,
    winCamReady: false,
    hintText: '',
    toastTimer: null,
    winDelay: 0,
    result: null,
    cinema: null,
    interact: null,
    freeTasks: { chop: false, island: false, sea: false, horse: false, cat: false, fire: false },
    freeStarDone: false,
    celebrate: 0,
    celebrateSpawn: 0,
    lastIsland: -1,
    landing: null
  };

  var FREE_TASK_LABELS = { chop: '砍树', island: '跳岛', sea: '看海', horse: '摇木马', cat: '找猫', fire: '烤火' };

  function updateFreeCardUI() {
    var card = $('freeCard');
    if (!card) return;
    var items = card.querySelectorAll('.fc-item');
    var done = 0;
    for (var i = 0; i < items.length; i++) {
      var key = items[i].getAttribute('data-task');
      var on = !!(state.freeTasks && state.freeTasks[key]);
      items[i].classList.toggle('done', on);
      if (on) done++;
    }
    var total = items.length || 6;
    var dn = $('fcDone');
    if (dn) dn.textContent = done + '/' + total;
    var title = $('fcTitle');
    if (title) title.textContent = done >= total ? '全做完啦' : '小岛小事';
    card.classList.toggle('all-done', done >= total);
  }

  function resetFreeTasks() {
    state.freeTasks = { chop: false, island: false, sea: false, horse: false, cat: false, fire: false };
    state.freeStarDone = false;
    state.celebrate = 0;
    state.celebrateSpawn = 0;
    state.lastIsland = -1;
    if (state.world && state.world.setLitBoost) state.world.setLitBoost(0);
    updateFreeCardUI();
  }

  function markFreeTask(key) {
    if (!state.level || !state.level.free) return;
    if (!state.freeTasks || state.freeTasks[key] === undefined) return;
    if (state.freeTasks[key]) return;
    state.freeTasks[key] = true;
    updateFreeCardUI();
    var done = 0, total = 0;
    for (var k in state.freeTasks) {
      total++;
      if (state.freeTasks[k]) done++;
    }
    SF.Audio.sfx('pickup');
    floater('✓ ' + (FREE_TASK_LABELS[key] || key), state.pos.x, state.feetY + 1.35, state.pos.z, 'star');
    if (done >= total) {
      toast('小岛上的小事都做完啦！');
      state.celebrate = Math.max(state.celebrate, 1.6);
      state.celebrateSpawn = 0.35;
      if (state.world) state.world.burstSparkle(state.pos.x, state.feetY + 1.2, state.pos.z, 10);
    }
  }

  function startFreeStarCelebration() {
    state.freeStarDone = true;
    state.celebrate = Math.max(state.celebrate, 3.2);
    state.celebrateSpawn = 0.05;
    if (state.world && state.world.setLitBoost) state.world.setLitBoost(1);
    SF.Audio.sfx('win');
    toast('6 颗星全找到啦！小岛亮起来了');
  }

  function islandIndexOf(x, z) {
    var lv = state.level;
    if (!lv || !lv.terrain) return -1;
    var best = -1, bestY = -999;
    for (var i = 0; i < lv.terrain.length; i++) {
      var d = lv.terrain[i];
      var dx = x - d.x, dz = z - d.z;
      if (dx * dx + dz * dz <= d.r * d.r && d.y > bestY) {
        best = i;
        bestY = d.y;
      }
    }
    return best;
  }

  function predictLanding() {
    if (!state.level || !state.world) return null;
    var lv = state.level;
    var J = SF.JUMP;
    var p = state.preset;
    var c = clamp(state.charge, 0, 1);
    var dir = inputAxis();
    var lx, lz, mag;
    if (dir.on) {
      var w = camDirFromKeys(dir);
      lx = w.x;
      lz = w.z;
      mag = dir.mag;
    } else {
      lx = Math.sin(state.yaw);
      lz = Math.cos(state.yaw);
      mag = 1;
    }
    var x = state.pos.x, z = state.pos.z, y = Math.max(0, state.feetY);
    var vy = (J.BASE + J.GAIN * c) * p.jumpPow;
    var hs = J.AIR_SPEED * (J.START_SPEED + J.SPEED_SPAN * c) * mag;
    var dt = 1 / 120;
    var t = 0;
    while (t < 4) {
      t += dt;
      vy -= J.GRAVITY * dt;
      y += vy * dt;
      var nx = x + lx * hs * dt;
      var nz = z + lz * hs * dt;
      var rad = Math.hypot(nx, nz);
      if (rad > lv.worldLimit) {
        nx *= lv.worldLimit / rad;
        nz *= lv.worldLimit / rad;
      }
      var nh = state.world.heightAt(nx, nz);
      if (!(nh > y + 0.05)) {
        x = nx;
        z = nz;
      }
      var h = state.world.heightAt(x, z);
      if (vy <= 0 && h >= 0 && y <= h) return { x: x, z: z, y: h, water: false };
      if (h < 0 && y <= SF.WATER_SURFACE) return { x: x, z: z, y: SF.WATER_SURFACE, water: true };
    }
    return { x: x, z: z, y: y, water: false };
  }

  function updateLandPreview() {
    var show = state.phase === 'playing' && state.charging && !state.paused && !state.cinema && state.world && state.level;
    if (!show) {
      state.landing = null;
      if (landPreview.visible) landPreview.visible = false;
      return;
    }
    var res = predictLanding();
    state.landing = res;
    if (!res) {
      landPreview.visible = false;
      return;
    }
    landPreview.visible = true;
    landPreview.position.set(res.x, res.y + 0.07, res.z);
    var col = res.water ? 0xff8b7a : 0xfff2a8;
    landRingMat.color.setHex(col);
    landDotMat.color.setHex(col);
    landPreview.scale.setScalar(1 + 0.08 * Math.sin(state.time * 10));
  }

  var heightAtCurrent = function (x, z) {
    return state.world ? state.world.heightAt(x, z) : SF.WATER;
  };

  var keys = new Set();
  var activePointers = new Map();
  var joy = { id: null, x: 0, y: 0, mag: 0, on: false, cx: 0, cy: 0, radius: 24 };
  var actHold = { id: null, on: false };
  var raycaster = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  var clock = new THREE.Clock();
  var camTarget = new THREE.Vector3();
  var camDesired = new THREE.Vector3();
  var lookAt = new THREE.Vector3();
  var tmpV = new THREE.Vector3();
  var groundPoint = new THREE.Vector3();

  // ---------- 场景/存档 ----------
  function applyMute() {
    SF.Audio.setMuted(state.save.muted);
    var b = $('muteBtn');
    if (b) {
      b.classList.toggle('muted', state.save.muted);
      b.setAttribute('aria-label', state.save.muted ? '打开声音' : '关掉声音');
    }
  }

  function buildMenuWorld() {
    if (state.world) {
      if (state.world.axe.parent && state.world.axe.parent !== state.world.root) {
        state.world.axe.parent.remove(state.world.axe);
      }
      state.world.dispose();
    }
    state.level = SF.getLevel(1);
    state.levelId = 1;
    state.world = SF.createWorld(scene, state.level);
    if (!state.char) {
      state.char = SF.createCharacter(scene, heightAtCurrent);
      state.char.onFootLand(function (x, y, z) {
        if (state.phase === 'playing' && state.world) {
          state.world.burstDust(x, y, z, 3);
          SF.Audio.sfx('step');
        }
      });
    }
    var sp = state.level.spawn;
    var fy = state.world.heightAt(sp.x, sp.z);
    state.pos.set(sp.x, 0, sp.z);
    state.feetY = fy;
    state.floorY = fy;
    state.yaw = sp.face;
    state.char.reset(state.pos, fy, sp.face);
    state.char.setRingColor(SF.PRESETS[0].ring);
    state.char.update(0.016, idleCharState());
  }

  function idleCharState() {
    return {
      pos: state.pos, feetY: state.feetY, yaw: state.yaw, speed: 0, velx: 0, velz: 0,
      moving: false, grounded: true, preset: SF.PRESETS[0], charging: false, charge: 0,
      chop: -1, swingStyle: 0, swingVar: 0, holdingAxe: false, land: 0, dip: 0, vy: 0
    };
  }

  function startLevel(id) {
    SF.Audio.init();
    SF.Audio.sfx('ui');
    if (state.world) {
      if (state.world.axe.parent && state.world.axe.parent !== state.world.root) {
        state.world.axe.parent.remove(state.world.axe);
      }
      state.world.dispose();
    }
    state.levelId = id;
    state.level = SF.getLevel(id);
    state.world = SF.createWorld(scene, state.level);
    if (!state.char) {
      state.char = SF.createCharacter(scene, heightAtCurrent);
      state.char.onFootLand(function (x, y, z) {
        if (state.phase === 'playing' && state.world) {
          state.world.burstDust(x, y, z, 3);
          SF.Audio.sfx('step');
        }
      });
    }
    state.phase = 'playing';
    state.paused = false;
    state.time = 0;
    state.tod = state.level.free ? 0.24 : 0.22;
    state.stars = 0;
    state.wood = 0;
    state.held = null;
    state.job = null;
    state.hasGoal = false;
    state.built = false;
    state.charging = false;
    state.charge = 0;
    state.chopT = 0;
    state.chopDur = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    state.swingStyle = 0;
    state.swingVar = 0;
    state.hitstop = 0;
    state.dying = 0;
    state.land = 0;
    state.vy = 0;
    state.grounded = true;
    state.winDelay = 0;
    state.result = null;
    state.cinema = null;
    document.body.classList.remove('cinema-mode');
    state.interact = null;
    state.landing = null;
    landPreview.visible = false;
    resetFreeTasks();
    state.reachedPlateau = false;
    state.reachedFar = false;
    state.hintText = '';
    resetJoy();
    resetActHold();
    var sp = state.level.spawn;
    var fy = state.world.heightAt(sp.x, sp.z);
    state.pos.set(sp.x, 0, sp.z);
    state.prevX = sp.x;
    state.prevZ = sp.z;
    state.feetY = fy;
    state.floorY = fy;
    state.yaw = sp.face;
    state.lastIsland = islandIndexOf(sp.x, sp.z);
    state.lastSafe = { x: sp.x, z: sp.z, y: fy };
    state.cam.yaw = sp.face;
    state.cam.pitch = 0.46;
    state.cam.dist = defaultCamDist();
    state.camReady = false;
    state.presetIndex = 0;
    applyPreset(0, true);
    state.char.reset(state.pos, fy, sp.face);
    state.char.setVisible(true);
    state.char.setRingColor(state.preset.ring);
    // DOM
    document.body.classList.toggle('free-mode', !!state.level.free);
    document.body.classList.add('in-game');
    $('overlayStart').classList.add('hidden');
    $('overlayWin').classList.add('hidden');
    $('overlayMenu').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('questLevel').textContent = state.level.free ? '自由模式' : ('第 ' + state.level.id + ' 关');
    $('questName').textContent = state.level.name;
    $('buildBtn').textContent = state.level.building === 'lighthouse' ? '盖灯塔' : '建房子';
    $('buildBtn').disabled = true;
    refreshPresetButtons();
    updateActButton();
    showIntro();
    refreshHint(true);
    updateHUD();
  }

  function restartLevel() {
    closeMenu();
    startLevel(state.levelId);
  }

  function backToMenu() {
    closeMenu();
    state.cinema = null;
    state.interact = null;
    state.landing = null;
    landPreview.visible = false;
    resetJoy();
    resetActHold();
    document.body.classList.remove('cinema-mode');
    document.body.classList.remove('free-mode');
    document.body.classList.remove('in-game');
    $('hud').classList.add('hidden');
    $('overlayWin').classList.add('hidden');
    buildMenuWorld();
    state.phase = 'menu';
    state.paused = false;
    renderStartOverlay();
    $('overlayStart').classList.remove('hidden');
  }

  function openMenu() {
    if (state.phase !== 'playing' && state.phase !== 'won_pending') return;
    if (state.paused) return;
    state.paused = true;
    if (state.charging) cancelCharge();
    keys.clear();
    resetJoy();
    resetActHold();
    $('overlayMenu').classList.remove('hidden');
  }
  function closeMenu() {
    state.paused = false;
    var m = $('overlayMenu');
    if (m) m.classList.add('hidden');
  }

  // ---------- 开始界面 ----------
  function fmtTime(t) {
    var s = Math.max(0, Math.floor(t));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  function renderStartOverlay() {
    var list = $('levelList');
    list.innerHTML = '';
    SF.LEVELS.forEach(function (lv) {
      var unlocked = lv.id <= state.save.unlocked;
      var best = state.save.best[lv.id];
      var stars = best ? best.stars || 0 : 0;
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card' + (unlocked ? '' : ' locked');
      card.disabled = !unlocked;
      card.dataset.level = String(lv.id);
      var starHtml = '';
      for (var i = 0; i < 3; i++) starHtml += '<span class="' + (i < stars ? 'star on' : 'star') + '">★</span>';
      card.innerHTML =
        '<span class="lv-no">' + (unlocked ? ('第 ' + lv.id + ' 关') : '🔒 未解锁') + '</span>' +
        '<span class="lv-name">' + lv.name + '</span>' +
        '<span class="lv-sub">' + lv.subtitle + '</span>' +
        '<span class="lv-stars">' + starHtml + '</span>' +
        '<span class="lv-best">' + (best ? ('最好 ' + fmtTime(best.time)) : '还没通过') + '</span>' +
        '<span class="lv-go">' + (unlocked ? '出发 →' : '先通过上一关') + '</span>';
      if (unlocked) {
        card.addEventListener('click', function () {
          startLevel(lv.id);
        });
      }
      list.appendChild(card);
    });
  }

  // ---------- 预设/按钮 ----------
  function refreshPresetButtons() {
    for (var i = 0; i < 3; i++) {
      var b = $('preset' + i);
      if (!b) continue;
      var unlocked = i < state.level.presets;
      b.classList.toggle('on', i === state.presetIndex && unlocked);
      b.classList.toggle('locked', !unlocked);
      b.disabled = false;
      b.setAttribute('aria-label', SF.PRESETS[i].name + (unlocked ? '' : '（未解锁）'));
      b.title = unlocked ? SF.PRESETS[i].hint : '通过前面的关卡解锁';
    }
  }

  function applyPreset(i, silent) {
    if (i < 0 || i >= 3) return;
    if (i >= state.level.presets) {
      if (!silent) {
        SF.Audio.sfx('locked');
        toast('这一档还没解锁：通过前面的关卡才有');
      }
      return;
    }
    state.presetIndex = i;
    state.preset = SF.PRESETS[i];
    if (state.char) state.char.setRingColor(state.preset.ring);
    refreshPresetButtons();
  }

  function updateActButton() {
    var act = $('actBtn');
    var has = state.held === 'axe';
    var drop = $('dropBtn');
    if (drop) drop.disabled = !has || state.phase !== 'playing';
    if (!act) return;
    act.classList.toggle('take', !has);
    act.classList.toggle('chop', has);
    act.setAttribute('aria-label', has ? '砍树' : '拿斧子');
    act.title = has ? '砍树' : '拿斧子';
    var label = $('actLabel');
    if (label) label.textContent = has ? '砍' : '拿';
  }

  function showIntro() {
    var el = $('intro');
    if (!el) return;
    $('introTitle').textContent = state.level.free
      ? '自由岛 · ' + state.level.name
      : '第 ' + state.level.id + ' 关 · ' + state.level.name;
    $('introSub').textContent = state.level.subtitle;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  // ---------- 提示/飘字 ----------
  function toast(text) {
    var el = $('toast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }

  function floater(text, x, y, z, cls) {
    var host = $('floaters');
    if (!host) return;
    tmpV.set(x, y, z).project(camera);
    if (tmpV.z > 1) return;
    var px = (tmpV.x * 0.5 + 0.5) * view.w;
    var py = (-tmpV.y * 0.5 + 0.5) * view.h;
    var el = document.createElement('div');
    el.className = 'floater' + (cls ? ' ' + cls : '');
    el.textContent = text;
    el.style.left = px.toFixed(0) + 'px';
    el.style.top = py.toFixed(0) + 'px';
    host.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 950);
  }

  function refreshHint(force) {
    var lv = state.level;
    if (!lv) return;
    var h = '';
    if (state.phase === 'won' || state.phase === 'won_pending' || state.built) {
      h = lv.building === 'lighthouse' ? '灯塔亮了，晚上不怕找不到路！' : '家盖好了，今晚有地方歇脚！';
    } else if (lv.free) {
      if (state.cinema) h = '海风正好，慢慢看 · 点屏幕或按 E 起身';
      else if (state.interact) h = state.interact.hint;
      else if (state.held === 'axe') h = '拿着斧子点/按住【砍】原地挥 · 贴近树会自动劈中';
      else h = lv.hints[Math.floor(state.time / 7) % lv.hints.length];
    } else if (lv.id === 1) {
      if (state.held !== 'axe') {
        h = state.wood > 0 || state.level.trees.some(function (t) { return t.hp < t.maxHp; })
          ? lv.hints[2] : lv.hints[1];
      } else if (state.wood >= lv.need) {
        h = lv.hints[3];
      } else {
        h = lv.hints[2];
      }
    } else if (lv.id === 2) {
      if (state.wood >= lv.need) h = '木头够啦，跳回营地那边点【建房子】';
      else if (state.held !== 'axe') h = '先把斧子捡起来，再去对岸砍树';
      else if (state.presetIndex < 1) h = lv.hints[0];
      else if (!state.reachedFar) h = lv.hints[1];
      else h = lv.hints[2];
    } else {
      if (state.wood >= lv.need) h = '木头够啦，回营地那边点【盖灯塔】';
      else if (!state.reachedPlateau) h = lv.hints[0];
      else if (!state.reachedFar) h = lv.hints[1];
      else if (state.held !== 'axe') h = '先把斧子捡起来，再去砍树';
      else h = lv.hints[2];
    }
    if (h !== state.hintText || force) {
      state.hintText = h;
      var el = $('hintText');
      if (el) {
        el.textContent = h;
        var bar = $('hintBar');
        if (bar) {
          bar.classList.toggle('can-interact', !!(lv.free && (state.interact || state.cinema)));
          bar.classList.remove('pop');
          void bar.offsetWidth;
          bar.classList.add('pop');
        }
      }
    }
  }

  function defaultCamDist() {
    var mobile = view.w < 760 || (detectTouchUI() && view.h < 600);
    return mobile ? 8.2 : 7.0;
  }

  function updateHUD() {
    var lv = state.level;
    if (!lv) return;
    $('timer').textContent = fmtTime(state.time);
    $('starCount').textContent = state.stars + '/' + lv.stars.length;
    if (lv.free) return;
    $('woodText').textContent = '木头 ' + state.wood + '/' + lv.need;
    var fill = $('woodFill');
    if (fill) fill.style.width = Math.min(100, (state.wood / lv.need) * 100) + '%';
    var qs = $('questStep');
    if (state.built) {
      qs.textContent = lv.building === 'lighthouse' ? '灯塔亮了' : '家盖好了';
    } else if (state.wood >= lv.need) {
      qs.textContent = '木头够了，回营地建起来';
    } else if (state.held !== 'axe') {
      qs.textContent = state.wood > 0 ? '捡起斧子继续砍树' : '先捡起斧子（走近或点斧子）';
    } else {
      qs.textContent = '砍树、捡木头 ' + state.wood + '/' + lv.need;
    }
    var b = $('buildBtn');
    b.disabled = state.built || state.wood < lv.need || state.phase !== 'playing';
    if (state.built) b.textContent = lv.building === 'lighthouse' ? '灯塔已亮' : '已建成';
  }

  function pulseChargeUI() {
    var jb = $('jumpBtn');
    if (!jb) return;
    jb.style.setProperty('--charge', state.charging ? state.charge.toFixed(3) : '0');
    jb.classList.toggle('charging', state.charging);
  }

  // ---------- 输入：键盘 ----------
  window.addEventListener('keydown', function (e) {
    var tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) e.preventDefault();
    if (state.phase === 'menu') {
      if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
        var n = Number(e.code.slice(5));
        if (n <= state.save.unlocked) startLevel(n);
      }
      return;
    }
    if (e.code === 'Escape') {
      if (state.paused) closeMenu();
      else openMenu();
      return;
    }
    if (state.paused) return;
    if (state.cinema) {
      if (e.code === 'KeyE' && !e.repeat) doInteract();
      else if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) doInteract();
      return;
    }
    if (e.repeat) {
      if (e.code === 'KeyE' || e.code === 'KeyQ') return;
    }
    keys.add(e.code);
    if (state.phase !== 'playing' || state.dying > 0) return;
    if (e.code === 'Digit1') applyPreset(0);
    else if (e.code === 'Digit2') applyPreset(1);
    else if (e.code === 'Digit3') applyPreset(2);
    else if (e.code === 'Space') {
      if (!e.repeat) startCharge();
    } else if (e.code === 'KeyE' && !e.repeat) {
      if (state.level && state.level.free && state.interact) doInteract();
      else pressAct();
    }
    else if (e.code === 'KeyQ' && !e.repeat) pressDrop();
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) {
      cancelJobForManual();
    }
  });
  window.addEventListener('keyup', function (e) {
    keys.delete(e.code);
    if (e.code === 'Space' && state.phase === 'playing' && !state.paused) endCharge();
  });
  window.addEventListener('blur', function () {
    keys.clear();
    resetJoy();
    resetActHold();
    if (state.charging) cancelCharge();
  });

  function keyAxis() {
    var x = 0;
    var z = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) z += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) z -= 1;
    return { x: x, z: z, on: x !== 0 || z !== 0 };
  }

  function inputAxis() {
    var k = keyAxis();
    if (k.on) return { x: k.x, z: k.z, on: true, mag: 1 };
    if (!joy.on) return { x: 0, z: 0, on: false, mag: 0 };
    return { x: joy.x, z: -joy.y, on: true, mag: joy.mag };
  }

  function resetJoy() {
    joy.id = null;
    joy.x = 0;
    joy.y = 0;
    joy.mag = 0;
    joy.on = false;
    var knob = $('joyKnob');
    if (knob) knob.style.transform = '';
    var el = $('joy');
    if (el) el.classList.remove('active');
  }

  function resetActHold() {
    actHold.id = null;
    actHold.on = false;
  }

  function bindJoystick() {
    var el = $('joy');
    if (!el) return;
    function setFrom(lx, ly) {
      var dx = lx - joy.cx;
      var dy = ly - joy.cy;
      var len = Math.hypot(dx, dy);
      var max = joy.radius;
      if (len > max) { dx *= max / len; dy *= max / len; len = max; }
      joy.x = dx / max;
      joy.y = dy / max;
      joy.mag = Math.min(1, len / max);
      joy.on = joy.mag > 0.16;
      var knob = $('joyKnob');
      if (knob) knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
    }
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      SF.Audio.init();
      if (joy.id !== null) return;
      joy.id = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
      var rect = el.getBoundingClientRect();
      // 整页旋转时 getBoundingClientRect 是物理坐标，换算回逻辑坐标再算圆心/位移
      var c = toLogical(rect.left + rect.width / 2, rect.top + rect.height / 2);
      joy.cx = c.x;
      joy.cy = c.y;
      joy.radius = Math.max(16, Math.min(el.offsetWidth, el.offsetHeight) / 2 - 26);
      el.classList.add('active');
      var lp = toLogical(e.clientX, e.clientY);
      setFrom(lp.x, lp.y);
    });
    el.addEventListener('pointermove', function (e) {
      if (e.pointerId !== joy.id) return;
      e.preventDefault();
      var lp = toLogical(e.clientX, e.clientY);
      setFrom(lp.x, lp.y);
    });
    function endJoy(e) {
      if (e.pointerId !== joy.id) return;
      try { el.releasePointerCapture(e.pointerId); } catch (err) { /* 已经松开 */ }
      resetJoy();
    }
    el.addEventListener('pointerup', endJoy);
    el.addEventListener('pointercancel', endJoy);
    el.addEventListener('lostpointercapture', function (e) {
      if (e.pointerId === joy.id) resetJoy();
    });
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  // ---------- 输入：按钮 ----------
  function bindButtons() {
    var jump = $('jumpBtn');
    jump.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      SF.Audio.init();
      try { jump.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
      startCharge();
    });
    var releaseJump = function (e) {
      if (e) e.preventDefault();
      endCharge();
    };
    jump.addEventListener('pointerup', releaseJump);
    jump.addEventListener('pointercancel', releaseJump);
    jump.addEventListener('lostpointercapture', function () { if (state.charging) endCharge(); });

    var actBtn = $('actBtn');
    actBtn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      SF.Audio.init();
      if (actHold.id !== null) return;
      actHold.id = e.pointerId;
      actHold.on = state.held === 'axe';
      try { actBtn.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
      pressAct();
    });
    function endActHold(e) {
      if (e && e.pointerId !== actHold.id) return;
      resetActHold();
    }
    actBtn.addEventListener('pointerup', endActHold);
    actBtn.addEventListener('pointercancel', endActHold);
    actBtn.addEventListener('lostpointercapture', function (e) {
      if (e.pointerId === actHold.id) resetActHold();
    });
    $('dropBtn').addEventListener('pointerdown', function (e) {
      e.preventDefault();
      pressDrop();
    });
    $('buildBtn').addEventListener('pointerdown', function (e) {
      e.preventDefault();
      pressBuild();
    });
    for (var i = 0; i < 3; i++) {
      (function (idx) {
        $('preset' + idx).addEventListener('click', function () {
          SF.Audio.init();
          if (state.phase === 'playing') {
            SF.Audio.sfx('ui');
            applyPreset(idx);
            refreshHint(false);
          }
        });
      })(i);
    }
    $('menuBtn').addEventListener('click', function () { SF.Audio.init(); openMenu(); });
    var orientBtn = $('orientBtn');
    if (orientBtn) orientBtn.addEventListener('click', function () {
      SF.Audio.init();
      SF.Audio.sfx('ui');
      // 按钮写的是「切到哪边」：当前横屏 → 切竖屏；当前竖屏 → 切横屏
      orientPref = view.landscape ? 'portrait' : 'landscape';
      try { window.localStorage.setItem(ORIENT_KEY, orientPref); } catch (e) { /* ignore */ }
      activePointers.clear();
      state.pinch = null;
      keys.clear();
      resetJoy();
      resetActHold();
      if (state.charging) cancelCharge();
      onResize();
    });
    var freeBtn = $('freeRoamBtn');
    if (freeBtn) freeBtn.addEventListener('click', function () {
      SF.Audio.init();
      SF.Audio.sfx('ui');
      startLevel('free');
    });
    var hintBarEl = $('hintBar');
    if (hintBarEl) hintBarEl.addEventListener('click', function () {
      if (state.phase === 'playing' && !state.paused && state.level && state.level.free &&
        (state.cinema || state.interact)) doInteract();
    });
    $('muteBtn').addEventListener('click', function () {
      state.save.muted = !state.save.muted;
      applyMute();
      SF.Audio.init();
      writeSave();
      SF.Audio.sfx('ui');
    });
    $('menuMuteBtn').addEventListener('click', function () {
      state.save.muted = !state.save.muted;
      applyMute();
      SF.Audio.init();
      writeSave();
      SF.Audio.sfx('ui');
      syncMenuMuteText();
    });
    $('resumeBtn').addEventListener('click', closeMenu);
    $('menuReplayBtn').addEventListener('click', function () {
      SF.Audio.sfx('ui');
      restartLevel();
    });
    $('menuBackBtn').addEventListener('click', function () {
      SF.Audio.sfx('ui');
      backToMenu();
    });
    $('winReplay').addEventListener('click', function () {
      SF.Audio.sfx('ui');
      startLevel(state.levelId >= SF.LEVELS.length ? 1 : state.levelId);
    });
    $('winMenu').addEventListener('click', function () {
      SF.Audio.sfx('ui');
      backToMenu();
    });
    $('winNext').addEventListener('click', function () {
      SF.Audio.sfx('ui');
      var next = state.levelId + 1;
      if (next <= SF.LEVELS.length && next <= state.save.unlocked) startLevel(next);
      else backToMenu();
    });
  }

  function syncMenuMuteText() {
    var b = $('menuMuteBtn');
    if (b) b.textContent = state.save.muted ? '声音：关' : '声音：开';
  }

  // ---------- 输入：画布（点地/点物/转镜头/缩放） ----------
  function bindCanvas() {
    canvas.addEventListener('pointerdown', function (e) {
      SF.Audio.init();
      if (e.button === 2) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
      var lp = toLogical(e.clientX, e.clientY);
      activePointers.set(e.pointerId, {
        id: e.pointerId,
        startX: lp.x,
        startY: lp.y,
        lastX: lp.x,
        lastY: lp.y,
        moved: false
      });
      if (activePointers.size === 2) {
        var ps = Array.from(activePointers.values());
        state.pinch = {
          dist: Math.hypot(ps[0].startX - ps[1].startX, ps[0].startY - ps[1].startY),
          camDist: state.cam.dist
        };
        ps.forEach(function (p) { p.moved = true; });
      }
    });
    canvas.addEventListener('pointermove', function (e) {
      var p = activePointers.get(e.pointerId);
      if (!p) return;
      var lp = toLogical(e.clientX, e.clientY);
      var dx = lp.x - p.lastX;
      var dy = lp.y - p.lastY;
      p.lastX = lp.x;
      p.lastY = lp.y;
      if (state.phase !== 'playing' && state.phase !== 'won') return;
      if (state.paused) return;
      if (activePointers.size >= 2 && state.pinch) {
        var ps = Array.from(activePointers.values());
        var d = Math.hypot(ps[0].lastX - ps[1].lastX, ps[0].lastY - ps[1].lastY);
        if (state.pinch.dist > 10 && d > 10) {
          state.cam.dist = clamp(state.pinch.camDist * (state.pinch.dist / d), 3.0, 12);
        }
        return;
      }
      var total = Math.hypot(lp.x - p.startX, lp.y - p.startY);
      if (!p.moved && total > 8) p.moved = true;
      if (p.moved) {
        state.cam.yaw -= dx * 0.007;
        state.cam.pitch = clamp(state.cam.pitch + dy * 0.005, 0.16, 1.28);
      }
    });
    function endPointer(e) {
      var p = activePointers.get(e.pointerId);
      if (!p) return;
      activePointers.delete(e.pointerId);
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* 已经松开 */ }
      if (activePointers.size < 2) state.pinch = null;
      if (activePointers.size === 0 && !p.moved && e.type === 'pointerup') {
        handleTap(toLogical(e.clientX, e.clientY));
      }
    }
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', function (e) {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) state.pinch = null;
    });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      state.cam.dist = clamp(state.cam.dist + e.deltaY * 0.0022, 3.0, 12);
    }, { passive: false });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function handleTap(lp) {
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
    if (state.cinema) { doInteract(); return; }
    // lp 已是逻辑视口坐标（整页旋转时 canvas 仍铺满逻辑视口）
    ndc.x = (lp.x / view.w) * 2 - 1;
    ndc.y = -(lp.y / view.h) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    var hits = raycaster.intersectObjects(state.world.pickList, false);
    if (hits.length) {
      var ref = hits[0].object.userData.ref;
      if (ref && ref.kind === 'tree') {
        if (state.held !== 'axe') {
          toast('先捡起斧子才能砍树');
          SF.Audio.sfx('locked');
          return;
        }
        if (!ref.alive) return;
        if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, ref.x, ref.z)) {
          toast('隔着水/高台走不过去，先黏脚蓄力跳过去');
          SF.Audio.sfx('locked');
          return;
        }
        state.job = { type: 'chop', tree: ref };
        state.hasGoal = false;
        SF.Audio.sfx('ui');
        return;
      }
      if (ref && ref.kind === 'axe') {
        if (state.held === 'axe') return;
        if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, state.world.axeState.x, state.world.axeState.z)) {
          toast('斧子在对岸，先跳过去');
          SF.Audio.sfx('locked');
          return;
        }
        state.job = { type: 'take' };
        state.hasGoal = false;
        SF.Audio.sfx('ui');
        return;
      }
      if (ref && ref.kind === 'pad') {
        pressBuild();
        return;
      }
    }
    var ghits = raycaster.intersectObjects(state.world.groundMeshes, false);
    if (ghits.length) {
      var pt = ghits[0].point;
      cancelJobForManual();
      state.goal.set(pt.x, 0, pt.z);
      state.hasGoal = true;
      tapRing.position.set(pt.x, pt.y + 0.04, pt.z);
      tapRing.visible = true;
      tapRingLife = 0.5;
    }
  }

  // ---------- 动作 ----------
  function cancelJobForManual() {
    if (state.job) state.job = null;
    state.hasGoal = false;
  }

  function startCharge() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || state.cinema) return;
    if (!state.grounded || state.charging) return;
    state.charging = true;
    state.charge = 0;
    state.job = null;
    state.hasGoal = false;
    SF.Audio.chargeStart();
  }

  function cancelCharge() {
    if (!state.charging) return;
    state.charging = false;
    state.charge = 0;
    state.landing = null;
    landPreview.visible = false;
    SF.Audio.chargeEnd();
  }

  function endCharge() {
    if (!state.charging) return;
    var c = clamp(state.charge, 0, 1);
    state.charging = false;
    state.charge = 0;
    state.landing = null;
    landPreview.visible = false;
    SF.Audio.chargeEnd();
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || !state.grounded) return;
    var J = SF.JUMP;
    var p = state.preset;
    // 起跳方向：方向键优先，否则沿当前朝向
    var dir = inputAxis();
    var lx = Math.sin(state.yaw);
    var lz = Math.cos(state.yaw);
    if (dir.on) {
      var w = camDirFromKeys(dir);
      if (w.x !== 0 || w.z !== 0) {
        lx = w.x;
        lz = w.z;
        state.yaw = Math.atan2(lx, lz);
      }
    }
    state.grounded = false;
    state.vy = (J.BASE + J.GAIN * c) * p.jumpPow;
    state.airX = lx;
    state.airZ = lz;
    state.airSpeed = J.AIR_SPEED * (J.START_SPEED + J.SPEED_SPAN * c);
    state.lastPy = state.feetY;
    state.jumpCharge = c;
    SF.Audio.sfx('jump');
    if (state.world) {
      state.world.burstDust(state.pos.x, state.feetY, state.pos.z, 6);
      state.world.burstSparkle(state.pos.x, state.feetY + 0.15, state.pos.z, 4);
    }
  }

  function camDirFromKeys(dir) {
    var fx = -Math.sin(state.cam.yaw);
    var fz = -Math.cos(state.cam.yaw);
    var rx = Math.cos(state.cam.yaw);
    var rz = -Math.sin(state.cam.yaw);
    var x = fx * dir.z + rx * dir.x;
    var z = fz * dir.z + rz * dir.x;
    var len = Math.hypot(x, z);
    if (len < 1e-5) return { x: 0, z: 0 };
    return { x: x / len, z: z / len };
  }

  function pressAct() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || state.cinema) return;
    if (state.charging) return;
    if (state.held !== 'axe') {
      if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, state.world.axeState.x, state.world.axeState.z)) {
        toast('斧子在水那边，先跳过去');
        SF.Audio.sfx('locked');
        return;
      }
      state.job = { type: 'take' };
      state.hasGoal = false;
      SF.Audio.sfx('ui');
      return;
    }
    // 自由挥砍：原地就挥，不用先走过去；近处有树会自动转身劈它
    state.job = null;
    state.hasGoal = false;
    freeSwing();
  }

  function pressBuild() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
    if (state.level && state.level.free) return;
    if (state.built) return;
    if (state.charge > 0) return;
    if (state.wood < state.level.need) {
      toast('木头还差 ' + (state.level.need - state.wood) + ' 根');
      SF.Audio.sfx('locked');
      return;
    }
    if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, state.world.camp.x, state.world.camp.z)) {
      toast('先回到营地那一侧（跳过去），再建');
      SF.Audio.sfx('locked');
      return;
    }
    state.job = { type: 'build' };
    state.hasGoal = false;
    SF.Audio.sfx('ui');
  }

  function pressDrop() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || state.cinema) return;
    if (state.held !== 'axe') return;
    state.held = null;
    if (state.job && state.job.type === 'chop') state.job = null;
    state.chopT = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    state.world.setAxeHeld(false);
    state.char.detachAxe(state.world.axe);
    var dx = Math.sin(state.yaw) * 0.75;
    var dz = Math.cos(state.yaw) * 0.75;
    state.world.layAxeAt(state.pos.x + dx, state.pos.z + dz);
    SF.Audio.sfx('land');
    state.world.burstDust(state.pos.x + dx, state.feetY, state.pos.z + dz, 4);
    updateActButton();
    refreshHint(false);
  }

  function gripAxe() {
    if (state.held === 'axe') return;
    state.held = 'axe';
    state.world.setAxeHeld(true);
    state.char.attachAxe(state.world.axe);
    SF.Audio.sfx('pickup');
    state.world.burstSparkle(state.pos.x, state.feetY + 0.7, state.pos.z, 8);
    floater('斧子到手', state.pos.x, state.feetY + 1.2, state.pos.z);
    updateActButton();
  }

  // 挥砍命中：劈到 HIT_AT 这一刻才结算伤害/掉木头
  function resolveChopHit() {
    var tree = state.chopTree;
    state.chopHit = true;
    if (state.chopFree) {
      // 自由挥砍：命中帧按当前位置/朝向找树（砍空就是空挥）
      tree = findTreeInFront(2.3, 0.2);
      state.chopTree = tree;
    }
    if (!tree || !tree.alive) return;
    var result = state.world.damageTree(tree);
    SF.Audio.sfx('chop');
    state.hitstop = 0.045;
    state.world.spawnLog(tree.x, tree.z, state.pos.x, state.pos.z);
    var hx = tree.x + (state.pos.x - tree.x) * 0.18;
    var hz = tree.z + (state.pos.z - tree.z) * 0.18;
    state.world.burstChips(hx, tree.groundY + 0.72, hz, 7);
    state.world.burstDust(tree.x, tree.groundY + 0.1, tree.z, 3);
    if (result === 'fall') {
      SF.Audio.sfx('treefall');
      markFreeTask('chop');
      if (state.job && state.job.tree === tree) {
        state.job = null;
        state.hasGoal = false;
      }
    }
  }

  // 起手：只起动画和风声，命中在 updatePlaying 里按 HIT_AT 结算
  function startSwing(tree, free) {
    state.chopT = SF.SWING.DUR;
    state.chopDur = SF.SWING.DUR;
    state.chopTree = tree;
    state.chopHit = false;
    state.chopFree = !!free;
    // 每次挥砍带一点姿态变化（直劈 / 斜抡）
    state.swingStyle = Math.random() < 0.35 ? 1 : 0;
    state.swingVar = (Math.random() - 0.5) * 2;
    SF.Audio.sfx('swing');
  }

  function strike(tree) {
    startSwing(tree, false);
  }

  // 身边能走到的最近一棵树（自由挥砍起手自动转身用）
  function nearestTreeInReach(maxDist) {
    var best = null;
    var bestD = maxDist;
    state.world.trees.forEach(function (t) {
      if (!t.alive) return;
      var d = Math.hypot(t.x - state.pos.x, t.z - state.pos.z);
      if (d >= bestD) return;
      if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, t.x, t.z)) return;
      best = t;
      bestD = d;
    });
    return best;
  }

  // 命中帧：朝向前方一定距离/角度内的树
  function findTreeInFront(maxDist, minDot) {
    var ux = Math.sin(state.yaw);
    var uz = Math.cos(state.yaw);
    var best = null;
    var bestD = maxDist;
    state.world.trees.forEach(function (t) {
      if (!t.alive) return;
      var dx = t.x - state.pos.x;
      var dz = t.z - state.pos.z;
      var d = Math.hypot(dx, dz);
      if (d > bestD) return;
      if (d > 0.05 && (dx * ux + dz * uz) / d < minDot) return;
      if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, t.x, t.z)) return;
      best = t;
      bestD = d;
    });
    return best;
  }

  function freeSwing() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || state.cinema) return;
    if (state.held !== 'axe') return;
    if (state.chopT > 0) {
      state.swingQueued = true; // 连按接力下一刀
      return;
    }
    var t = nearestTreeInReach(2.2);
    if (t) state.yaw = Math.atan2(t.x - state.pos.x, t.z - state.pos.z);
    startSwing(t, true);
  }

  function placeBuilding() {
    if (state.built) return;
    state.built = true;
    state.job = null;
    state.hasGoal = false;
    state.world.build();
    state.world.burstSparkle(state.world.camp.x, state.world.camp.y, state.world.camp.z, 14);
    state.world.burstDust(state.world.camp.x, state.world.camp.y, state.world.camp.z, 8);
    SF.Audio.sfx('build');
    state.hitstop = 0.08;
    state.phase = 'won_pending';
    state.winDelay = 1.25;
    state.winCamAngle = state.cam.yaw;
    state.winCamReady = false;
    // 记录成绩（用时在建成这一刻定格）
    var id = state.levelId;
    var prev = state.save.best[id];
    var rec = {
      time: prev ? Math.min(prev.time, state.time) : state.time,
      stars: prev ? Math.max(prev.stars || 0, state.stars) : state.stars
    };
    state.save.best[id] = rec;
    if (state.save.unlocked < Math.min(SF.LEVELS.length, id + 1)) {
      state.save.unlocked = Math.min(SF.LEVELS.length, id + 1);
    }
    writeSave();
    state.result = { time: state.time, stars: state.stars, best: rec };
    state.charging = false;
    state.charge = 0;
    SF.Audio.chargeEnd();
    refreshHint(true);
    updateHUD();
  }

  // ---------- 自动任务 ----------
  function approach(x, z, dist) {
    var dx = state.pos.x - x;
    var dz = state.pos.z - z;
    var len = Math.hypot(dx, dz) || 1;
    state.goal.set(x + (dx / len) * dist, 0, z + (dz / len) * dist);
    state.hasGoal = true;
  }

  function updateJob(dt) {
    var job = state.job;
    if (!job || state.dying > 0) return;
    if (job.type === 'take') {
      if (state.held === 'axe') { state.job = null; return; }
      var ax = state.world.axeState.x;
      var az = state.world.axeState.z;
      var d = Math.hypot(state.pos.x - ax, state.pos.z - az);
      if (d > 0.9) {
        if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, ax, az)) {
          state.job = null; state.hasGoal = false;
          toast('斧子在水那边，先跳过去');
          return;
        }
        approach(ax, az, 0.55);
        return;
      }
      state.hasGoal = false;
      gripAxe();
      state.job = null;
      return;
    }
    if (job.type === 'chop') {
      if (state.held !== 'axe') { state.job = { type: 'take' }; return; }
      var tree = job.tree;
      if (!tree || !tree.alive) { state.job = null; state.hasGoal = false; return; }
      var dt2 = Math.hypot(state.pos.x - tree.x, state.pos.z - tree.z);
      if (dt2 > 1.2) {
        if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, tree.x, tree.z)) {
          state.job = null; state.hasGoal = false;
          toast('隔着水/高台走不过去，先黏脚蓄力跳过去');
          return;
        }
        approach(tree.x, tree.z, 0.95);
        return;
      }
      state.hasGoal = false;
      state.yaw = dampAngle(state.yaw, Math.atan2(tree.x - state.pos.x, tree.z - state.pos.z), 14, dt);
      if (state.chopT <= 0) strike(tree);
      return;
    }
    if (job.type === 'build') {
      if (state.built) { state.job = null; return; }
      if (state.wood < state.level.need) { state.job = null; toast('木头不够'); return; }
      var cx = state.world.camp.x;
      var cz = state.world.camp.z;
      var dc = Math.hypot(state.pos.x - cx, state.pos.z - cz);
      if (dc > 1.5) {
        if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, cx, cz)) {
          state.job = null; state.hasGoal = false;
          toast('先回到营地那一侧（跳过去），再建');
          return;
        }
        approach(cx, cz, 1.15);
        return;
      }
      state.hasGoal = false;
      placeBuilding();
    }
  }

  // ---------- 落水/复活 ----------
  function splash() {
    state.dying = 0.55;
    state.charging = false;
    state.charge = 0;
    state.landing = null;
    landPreview.visible = false;
    state.chopT = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    SF.Audio.chargeEnd();
    SF.Audio.sfx('splash');
    state.time += SF.RESPAWN_PENALTY;
    state.world.burstSplash(state.pos.x, SF.WATER_SURFACE + 0.1, state.pos.z);
    floater('扑通！+2 秒', state.pos.x, 0.6, state.pos.z, 'pen');
    state.char.setVisible(false);
    state.job = null;
    state.hasGoal = false;
    state.vy = 0;
  }

  function finishRespawn() {
    state.dying = 0;
    state.pos.x = state.lastSafe.x;
    state.pos.z = state.lastSafe.z;
    state.floorY = state.lastSafe.y;
    state.feetY = state.lastSafe.y;
    state.grounded = true;
    state.vy = 0;
    state.charging = false;
    state.charge = 0;
    state.char.setVisible(true);
    state.char.reset(state.pos, state.feetY, state.yaw);
    state.camReady = false;
    toast('回到岸上，再来一次');
  }

  // ---------- 自由岛互动 ----------
  function updateFreeInteract() {
    var best = null;
    var bestD = 1.9;
    var p = state.world.pierSeat;
    if (p) {
      // 互动点在栈桥入口（岸上），看海时再走到桥尽头
      var ex = p.x - p.dirx * 3.0;
      var ez = p.z - p.dirz * 3.0;
      var d = Math.hypot(state.pos.x - ex, state.pos.z - ez);
      if (d < bestD) { bestD = d; best = { type: 'pier', hint: '在栈桥边看会儿海 · 按 E 或点这里' }; }
    }
    var h = state.world.horsePos;
    if (h) {
      var dh = Math.hypot(state.pos.x - h.x, state.pos.z - h.z);
      if (dh < bestD) { bestD = dh; best = { type: 'horse', hint: '摇一摇木马 · 按 E 或点这里' }; }
    }
    var cp = state.world.catPos;
    if (cp && !(state.world.isCatFollowing && state.world.isCatFollowing())) {
      var dc = Math.hypot(state.pos.x - cp.x, state.pos.z - cp.z);
      if (dc < bestD) { bestD = dc; best = { type: 'cat', hint: '摸摸小猫 · 按 E 或点这里' }; }
    }
    var fp = state.world.campfirePos;
    if (fp) {
      var df = Math.hypot(state.pos.x - fp.x, state.pos.z - fp.z);
      if (df < bestD) { bestD = df; best = { type: 'fire', hint: '烤烤火 · 按 E 或点这里' }; }
    }
    state.interact = best;
  }

  function doInteract() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
    if (state.cinema) { exitCinema(); return; }
    var it = state.interact;
    if (!it) return;
    if (it.type === 'pier') enterCinema();
    else if (it.type === 'horse') {
      state.world.rockHorse();
      SF.Audio.sfx('squeak');
      floater('嘎吱嘎吱～', state.pos.x, state.feetY + 1.0, state.pos.z);
      markFreeTask('horse');
    } else if (it.type === 'cat') {
      state.world.petCat();
      SF.Audio.sfx('meow');
      floater('喵～', state.pos.x, state.feetY + 1.0, state.pos.z);
      markFreeTask('cat');
    } else if (it.type === 'fire') {
      state.world.pokeCampfire();
      SF.Audio.sfx('ui');
      floater('暖烘烘～', state.pos.x, state.feetY + 1.0, state.pos.z);
      markFreeTask('fire');
    }
  }

  function enterCinema() {
    var p = state.world.pierSeat;
    if (!p) return;
    state.job = null;
    state.hasGoal = false;
    state.charging = false;
    state.charge = 0;
    state.landing = null;
    landPreview.visible = false;
    SF.Audio.chargeEnd();
    state.chopT = 0;
    state.chopTree = null;
    state.chopHit = false;
    state.chopFree = false;
    state.swingQueued = false;
    state.cinema = { t: 0, seat: p };
    markFreeTask('sea');
    document.body.classList.add('cinema-mode');
    state.pos.set(p.x, 0, p.z);
    state.prevX = p.x;
    state.prevZ = p.z;
    state.feetY = p.y;
    state.floorY = p.y;
    state.grounded = true;
    state.vy = 0;
    state.yaw = p.yaw;
    state.speed = 0;
    state.moving = false;
    state.velx = 0;
    state.velz = 0;
    state.lastSafe = { x: p.x, z: p.z, y: p.y };
    state.char.reset(state.pos, p.y, p.yaw);
    state.camReady = false;
    state.hintText = '';
    refreshHint(true);
    SF.Audio.sfx('ui');
  }

  function exitCinema() {
    if (!state.cinema) return;
    state.cinema = null;
    document.body.classList.remove('cinema-mode');
    state.interact = null;
    state.hintText = '';
    camTarget.set(state.pos.x, state.feetY + 0.66, state.pos.z);
    state.camReady = true;
    refreshHint(true);
  }

  function updateCinemaCamera(dt) {
    var c = state.cinema;
    var p = c.seat;
    var px = -p.dirz;
    var pz = p.dirx;
    var side = 2.5 + Math.sin(c.t * 0.12) * 0.55;
    var back = 2.9;
    var camY = p.y + 1.75 + Math.sin(c.t * 0.09) * 0.12;
    tmpV.set(p.x - p.dirx * back + px * side, camY, p.z - p.dirz * back + pz * side);
    camera.position.lerp(tmpV, 1 - Math.exp(-2.6 * dt));
    tmpV.set(p.x + p.dirx * 7.5, p.y + 0.25, p.z + p.dirz * 7.5);
    camera.lookAt(tmpV);
  }

  // ---------- 主循环 ----------
  function updatePlaying(dt) {
    var lv = state.level;
    if (!lv) return;
    if (state.phase === 'won_pending') {
      state.winDelay -= dt;
      if (state.winDelay <= 0) showWin();
    } else if (state.phase === 'playing') {
      state.time += dt;
    }
    if (state.chopT > 0) {
      state.chopT = Math.max(0, state.chopT - dt);
      if (!state.chopHit && state.chopDur > 0 && state.chopDur - state.chopT >= SF.SWING.HIT_AT) {
        resolveChopHit();
      }
      if (state.chopT <= 0) {
        state.chopTree = null;
        state.chopHit = false;
        state.chopFree = false;
        if (state.swingQueued) {
          state.swingQueued = false;
          if (state.held === 'axe') freeSwing();
        }
      }
    }
    state.land = Math.max(0, state.land - dt * 5);
    if (state.dying > 0) {
      state.dying -= dt;
      if (state.dying <= 0) finishRespawn();
      return;
    }
    if (state.phase !== 'playing') return;
    if (state.cinema) {
      state.cinema.t += dt;
      state.interact = { type: 'stand', hint: '海风正好，慢慢看 · 点屏幕或按 E 起身' };
      if (joy.on) doInteract();
      return;
    }
    // 自由岛庆祝烟花（集齐星星 / 做完小事）
    if (state.celebrate > 0) {
      state.celebrate -= dt;
      state.celebrateSpawn -= dt;
      if (state.celebrateSpawn <= 0 && state.world) {
        state.celebrateSpawn = 0.26;
        var ca = Math.random() * Math.PI * 2;
        var cr = 2.2 + Math.random() * 4.2;
        var cfx = state.pos.x + Math.cos(ca) * cr;
        var cfz = state.pos.z + Math.sin(ca) * cr;
        var cfy = state.feetY + 3.0 + Math.random() * 2.4;
        state.world.burstFirework(cfx, cfy, cfz);
      }
    }

    var axis = inputAxis();
    if (axis.on) {
      cancelJobForManual();
    } else {
      updateJob(dt);
    }

    // 蓄力
    if (state.charging) {
      state.charge = Math.min(1, state.charge + dt * state.preset.chargeRate / SF.JUMP.CHARGE_TIME);
      SF.Audio.chargeUpdate(state.charge);
    }
    // 手机按住【砍】连劈：一次按住自动接下一刀，松手后这一刀收势为止
    if (actHold.on) {
      if (state.held !== 'axe') actHold.on = false;
      else if (!state.charging && state.chopT <= 0) freeSwing();
    }

    // 期望方向
    var wishx = 0;
    var wishz = 0;
    if (!state.charging) {
      if (axis.on) {
        var w = camDirFromKeys(axis);
        wishx = w.x * axis.mag;
        wishz = w.z * axis.mag;
      } else if (state.hasGoal) {
        var gx = state.goal.x - state.pos.x;
        var gz = state.goal.z - state.pos.z;
        var gl = Math.hypot(gx, gz);
        if (gl < 0.14) {
          state.hasGoal = false;
        } else {
          wishx = gx / gl;
          wishz = gz / gl;
        }
      }
    }

    if (state.grounded) {
      var sp = state.preset.speed;
      var moved = false;
      if (wishx !== 0 || wishz !== 0) {
        var nx = state.pos.x + wishx * sp * dt;
        var nz = state.pos.z + wishz * sp * dt;
        var rad = Math.hypot(nx, nz);
        if (rad > lv.worldLimit) {
          nx *= lv.worldLimit / rad;
          nz *= lv.worldLimit / rad;
        }
        var movedStep = tryGroundMove(nx, nz);
        moved = movedStep;
        if (!movedStep && state.hasGoal && !state.job) state.hasGoal = false;
      }
      if (state.grounded) {
        // 站在这块地上，更新安全点
        if (state.floorY >= 0) {
          state.lastSafe.x = state.pos.x;
          state.lastSafe.z = state.pos.z;
          state.lastSafe.y = state.floorY;
        }
        var mx = state.pos.x - state.prevX;
        var mz = state.pos.z - state.prevZ;
        var md = Math.hypot(mx, mz);
        if (md > 0.0008) state.yaw = dampAngle(state.yaw, Math.atan2(mx, mz), 10, dt);
        state.lastIsland = islandIndexOf(state.pos.x, state.pos.z);
      } else {
        // 刚走出边缘，开始下落
        state.vy = 0;
      }
    } else {
      // 空中
      var J = SF.JUMP;
      state.vy -= J.GRAVITY * dt;
      state.feetY += state.vy * dt;
      var airx = 0;
      var airz = 0;
      if (!state.charging && axis.on) {
        var w2 = camDirFromKeys(axis);
        airx = w2.x * axis.mag * state.airSpeed;
        airz = w2.z * axis.mag * state.airSpeed;
      } else {
        airx = state.airX * state.airSpeed;
        airz = state.airZ * state.airSpeed;
      }
      var anx = state.pos.x + airx * dt;
      var anz = state.pos.z + airz * dt;
      var arad = Math.hypot(anx, anz);
      if (arad > lv.worldLimit) {
        anx *= lv.worldLimit / arad;
        anz *= lv.worldLimit / arad;
      }
      var nh = state.world.heightAt(anx, anz);
      if (nh > state.feetY + 0.05) {
        // 撞高台侧面：水平被挡
      } else {
        state.pos.x = anx;
        state.pos.z = anz;
      }
      var hNow = state.world.heightAt(state.pos.x, state.pos.z);
      if (state.vy <= 0 && hNow >= 0 && state.feetY <= hNow) {
        // 落地
        state.feetY = hNow;
        state.floorY = hNow;
        state.grounded = true;
        state.vy = 0;
        var landIdx = islandIndexOf(state.pos.x, state.pos.z);
        if (lv.free && state.lastIsland >= 0 && landIdx >= 0 && landIdx !== state.lastIsland) markFreeTask('island');
        state.lastIsland = landIdx;
        state.land = 1.35;
        state.char.landOn(hNow);
        state.world.burstDust(state.pos.x, hNow, state.pos.z, 8);
        state.world.burstSparkle(state.pos.x, hNow + 0.2, state.pos.z, 3);
        SF.Audio.sfx('land');
        if (hNow >= 1.4) state.reachedPlateau = true;
      } else if (hNow < 0 && state.feetY <= SF.WATER_SURFACE) {
        splash();
        return;
      }
    }

    // 速度/朝向/移动标记
    var movedX = state.pos.x - state.prevX;
    var movedZ = state.pos.z - state.prevZ;
    var movedD = Math.hypot(movedX, movedZ);
    state.speed = dt > 0 ? movedD / dt : 0;
    state.moving = state.grounded && state.speed > 0.25;
    state.velx = dt > 0 ? movedX / dt : 0;
    state.velz = dt > 0 ? movedZ / dt : 0;
    state.prevX = state.pos.x;
    state.prevZ = state.pos.z;
    if (state.moving || !state.grounded) {
      // 空中也保持面向
    }

    // 到达标记
    var onFar = lv.id === 3 && SF.terrainHeight(lv, state.pos.x, state.pos.z) === 0 &&
      Math.hypot(state.pos.x - lv.terrain[2].x, state.pos.z - lv.terrain[2].z) < lv.terrain[2].r + 0.1 &&
      state.pos.x > 5.8;
    if (onFar) state.reachedFar = true;
    if (lv.id === 2 && SF.terrainHeight(lv, state.pos.x, state.pos.z) === 0 &&
      Math.hypot(state.pos.x - lv.terrain[1].x, state.pos.z - lv.terrain[1].z) < lv.terrain[1].r) state.reachedFar = true;

    // 自由岛互动点
    if (lv.free) {
      updateFreeInteract();
      if (state.world.catPos && state.freeTasks && !state.freeTasks.cat &&
        Math.hypot(state.pos.x - state.world.catPos.x, state.pos.z - state.world.catPos.z) < 2.1) {
        markFreeTask('cat');
      }
    } else state.interact = null;

    // 收集
    var picked = state.world.updateLogs(dt, state.pos.x, state.pos.z, state.feetY, true);
    if (picked > 0) {
      state.wood += picked;
      SF.Audio.sfx('pickup');
      floater('木头 +' + picked, state.pos.x, state.feetY + 1.3, state.pos.z, 'wood');
    }
    var got = state.world.collectStars(state.pos.x, state.feetY + 0.7, state.pos.z);
    if (got.length > 0) {
      state.stars += got.length;
      SF.Audio.sfx('star');
      floater('★ +' + got.length, state.pos.x, state.feetY + 1.5, state.pos.z, 'star');
      if (lv.free && state.stars >= lv.stars.length && !state.freeStarDone) startFreeStarCelebration();
    }

    state.world.setCampReady(!lv.free && state.wood >= lv.need && !state.built);
  }

  function tryGroundMove(nx, nz) {
    var lv = state.level;
    var curY = state.floorY;
    var ox = state.pos.x;
    var oz = state.pos.z;
    var res = attemptGroundStep(ox, oz, nx, nz, curY);
    if (res.ok) {
      var movedNow = Math.hypot(res.nx - ox, res.nz - oz) > 0.0005;
      applyGroundStep(res);
      return movedNow;
    }
    // 沿岸滑动：先试 x，再试 z
    var r1 = attemptGroundStep(ox, oz, nx, oz, curY);
    if (r1.ok) {
      applyGroundStep(r1);
      return Math.abs(r1.nx - ox) > 0.0005;
    }
    var r2 = attemptGroundStep(ox, oz, ox, nz, curY);
    if (r2.ok) {
      applyGroundStep(r2);
      return Math.abs(r2.nz - oz) > 0.0005;
    }
    return false;
  }

  function attemptGroundStep(fromX, fromZ, nx, nz, curY) {
    var h = state.world.heightAt(nx, nz);
    if (h < 0) return { ok: false, h: h };
    if (h > curY + SF.MAX_STEP) return { ok: false, h: h };
    return { ok: true, h: h, nx: nx, nz: nz };
  }

  function applyGroundStep(r) {
    state.pos.x = r.nx;
    state.pos.z = r.nz;
    if (r.h < state.floorY - SF.MAX_STEP) {
      // 走出台沿：进入下落
      state.floorY = r.h;
      state.grounded = false;
      state.vy = 0;
    } else {
      state.floorY = r.h;
      state.feetY = r.h;
    }
  }

  function showWin() {
    state.phase = 'won';
    SF.Audio.sfx('win');
    var res = state.result;
    var lv = state.level;
    $('winTitle').textContent = lv.building === 'lighthouse'
      ? '灯塔亮了，晚归的船有方向了'
      : (lv.id === 1 ? '新家落成，烟囱冒烟啦' : '对岸的新家也盖好啦');
    $('winSub').textContent = lv.doneText || ('第 ' + lv.id + ' 关 · ' + lv.name);
    $('winTime').textContent = fmtTime(res.time);
    $('winStars').textContent = res.stars + ' / 3';
    $('winWoodNeed').textContent = lv.need + ' 根';
    var starEls = '';
    for (var i = 0; i < 3; i++) starEls += '<span class="' + (i < res.stars ? 'star on' : 'star') + '">★</span>';
    $('winStarRow').innerHTML = starEls;
    $('winNote').textContent = res.best.time < res.time
      ? '上次更快：' + fmtTime(res.best.time) + '，下次再压一点'
      : '新的最好成绩！';
    var next = lv.id + 1;
    var nextBtn = $('winNext');
    if (next <= SF.LEVELS.length) {
      nextBtn.textContent = '下一关：' + SF.getLevel(next).name;
      nextBtn.style.display = '';
    } else {
      nextBtn.style.display = 'none';
    }
    $('winReplay').textContent = next <= SF.LEVELS.length ? '再玩一次' : '从头再玩';
    $('overlayWin').classList.remove('hidden');
  }

  function updateMenu(dt) {
    state.menuTime += dt;
    var lv = state.level;
    if (!lv) return;
    state.world.update(dt, state.menuTime, null);
    state.char.update(dt, idleCharState());
    // 镜头慢绕
    var ang = state.menuTime * 0.08 + 0.6;
    var rad = 19.5;
    var h = 6.8;
    camera.position.set(Math.cos(ang) * rad, h, Math.sin(ang) * rad);
    camera.lookAt(0, 0.6, 0);
    state.camReady = false;
    applyEnvironment(SF.timePalette(0.22));
  }

  function applyEnvironment(pal) {
    var lx = Math.cos(pal.lightEl) * Math.sin(pal.lightAz);
    var ly = Math.sin(pal.lightEl);
    var lz = Math.cos(pal.lightEl) * Math.cos(pal.lightAz);
    hemi.color.setRGB(pal.hemiSky[0], pal.hemiSky[1], pal.hemiSky[2], THREE.SRGBColorSpace);
    hemi.groundColor.setRGB(pal.hemiGround[0], pal.hemiGround[1], pal.hemiGround[2], THREE.SRGBColorSpace);
    hemi.intensity = pal.hemiInt;
    sun.color.setRGB(pal.lightColor[0], pal.lightColor[1], pal.lightColor[2], THREE.SRGBColorSpace);
    sun.intensity = pal.lightInt;
    sun.position.set(state.pos.x + lx * 18, state.feetY + Math.max(0.8, ly * 18), state.pos.z + lz * 18);
    sunTarget.position.set(state.pos.x, state.feetY + 0.4, state.pos.z);
    scene.fog.color.setRGB(pal.fog[0], pal.fog[1], pal.fog[2], THREE.SRGBColorSpace);
    if (state.world) state.world.setPalette(pal);
  }

  function updateCamera(dt) {
    var lookY = state.feetY + 0.66;
    lookAt.set(state.pos.x, lookY, state.pos.z);
    if (!state.camReady) camTarget.copy(lookAt);
    else camTarget.lerp(lookAt, 1 - Math.exp(-10 * dt));
    var horiz = Math.cos(state.cam.pitch) * state.cam.dist;
    camDesired.set(
      camTarget.x + Math.sin(state.cam.yaw) * horiz,
      camTarget.y + Math.sin(state.cam.pitch) * state.cam.dist,
      camTarget.z + Math.cos(state.cam.yaw) * horiz
    );
    var minY = (state.level ? state.feetY + 0.25 : 0.35);
    if (camDesired.y < minY) camDesired.y = minY;
    // 镜头遮挡：角色与镜头之间隔着高台/山崖/树冠时，把镜头收近到遮挡物之前
    if (state.world && state.level) {
      var ox = camTarget.x, oy = camTarget.y, oz = camTarget.z;
      var odx = camDesired.x - ox, ody = camDesired.y - oy, odz = camDesired.z - oz;
      var full = Math.hypot(odx, ody, odz);
      if (full > 0.01) {
        var oSteps = Math.ceil(full / 0.22);
        var hitT = 1;
        for (var oi = 2; oi <= oSteps; oi++) {
          var ot = oi / oSteps;
          var opx = ox + odx * ot;
          var opy = oy + ody * ot;
          var opz = oz + odz * ot;
          var blocked = false;
          var oh = state.world.heightAt(opx, opz);
          if (oh > -0.5 && oh + 0.18 > opy) blocked = true;
          if (!blocked) {
            var otrees = state.world.trees;
            for (var oti = 0; oti < otrees.length; oti++) {
              var otr = otrees[oti];
              if (!otr.alive) continue;
              if (opy < otr.groundY + 0.45 || opy > otr.groundY + 2.65) continue;
              var otdx = opx - otr.x, otdz = opz - otr.z;
              if (otdx * otdx + otdz * otdz < 0.9 * 0.9) { blocked = true; break; }
            }
          }
          if (blocked) {
            hitT = Math.max(0.12, (oi - 1.4) / oSteps);
            break;
          }
        }
        if (hitT < 1) camDesired.set(ox + odx * hitT, oy + ody * hitT, oz + odz * hitT);
      }
    }
    if (!state.camReady) {
      camera.position.copy(camDesired);
      state.camReady = true;
    } else {
      camera.position.lerp(camDesired, 1 - Math.exp(-10 * dt));
    }
    camera.lookAt(camTarget);
  }

  function updateWinCamera(dt) {
    var lv = state.level;
    if (!lv || !state.world) return;
    var b = state.world.camp;
    var lighthouse = lv.building === 'lighthouse';
    var rad = lighthouse ? 10.5 : 7.6;
    var high = lighthouse ? 2.1 : 1.1;
    state.winCamAngle += dt * 0.16;
    var ang = state.winCamAngle;
    var camY = b.groundY + (lighthouse ? 4.3 : 2.9);
    var tx = b.x + Math.sin(ang) * rad;
    var tz = b.z + Math.cos(ang) * rad;
    tmpV.set(tx, camY, tz);
    if (!state.winCamReady) {
      camera.position.copy(tmpV);
      state.winCamReady = true;
    } else {
      camera.position.lerp(tmpV, 1 - Math.exp(-5 * dt));
    }
    camera.lookAt(b.x, b.groundY + high, b.z);
  }

  function frame() {
    var rawDt = Math.min(clock.getDelta() || 0.016, 0.05);
    if (state.paused) {
      renderer.render(scene, camera);
      requestAnimationFrame(frame);
      return;
    }
    if (state.phase === 'menu') {
      updateMenu(rawDt);
      renderer.render(scene, camera);
      requestAnimationFrame(frame);
      return;
    }
    var dt = rawDt;
    if (state.hitstop > 0) {
      state.hitstop -= rawDt;
      dt = rawDt * 0.12;
    }
    updatePlaying(dt);
    if (!state.world) {
      requestAnimationFrame(frame);
      return;
    }
    var worldEvents = state.world.update(dt, state.time + state.menuTime, state);
    if (worldEvents && worldEvents.length && state.phase === 'playing') {
      for (var wei = 0; wei < worldEvents.length; wei++) {
        if (worldEvents[wei] === 'mushroom') SF.Audio.sfx('boing');
        else if (worldEvents[wei] === 'sign') SF.Audio.sfx('creak');
      }
    }

    // 角色
    var charState = {
      pos: state.pos,
      feetY: state.feetY,
      yaw: state.yaw,
      speed: state.speed,
      velx: state.velx,
      velz: state.velz,
      moving: state.moving,
      grounded: state.grounded,
      preset: state.preset,
      charging: state.charging,
      charge: state.charge,
      chop: state.chopT > 0 && state.chopDur > 0 ? 1 - state.chopT / state.chopDur : -1,
      swingStyle: state.swingStyle,
      swingVar: state.swingVar,
      holdingAxe: state.held === 'axe',
      land: state.land,
      dip: state.charging ? 0.9 * state.charge : 0,
      vy: state.vy
    };
    state.char.update(dt, charState);
    if (state.phase === 'won_pending' || state.phase === 'won') {
      updateWinCamera(rawDt);
    } else if (state.cinema) {
      updateCinemaCamera(rawDt);
    } else {
      updateCamera(rawDt);
    }
    pulseChargeUI();
    refreshHint(false);
    updateHUD();
    updateLandPreview();

    // 点地圈
    if (tapRingLife > 0) {
      tapRingLife -= rawDt;
      tapRing.material.opacity = Math.max(0, tapRingLife / 0.5) * 0.8;
      tapRing.scale.setScalar(1 + (0.5 - tapRingLife) * 1.2);
      if (tapRingLife <= 0) tapRing.visible = false;
    }

    // 昼夜调色板：自由岛 300s 走完一圈，关卡固定下午
    if (state.level && state.level.free && state.phase === 'playing') {
      state.tod = (state.tod + rawDt / 300) % 1;
    }
    applyEnvironment(SF.timePalette(state.tod));

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  function onResize() {
    applyOrient();
    camera.aspect = view.w / view.h;
    camera.updateProjectionMatrix();
    renderer.setSize(view.w, view.h);
    resetJoy();
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', function () { setTimeout(onResize, 150); });

  // ---------- 启动 ----------
  function boot() {
    applyOrient();
    SF.Audio._mutedBeforeInit(state.save.muted);
    applyMute();
    bindButtons();
    bindCanvas();
    bindJoystick();
    syncMenuMuteText();
    updateFreeCardUI();
    buildMenuWorld();
    state.phase = 'menu';
    renderStartOverlay();
    $('overlayStart').classList.remove('hidden');
    clock.getDelta();
    requestAnimationFrame(frame);
  }

  // ---------- 调试/测试口（沿用 __sticky 名字）----------
  window.__sticky = {
    startLevel: startLevel,
    restart: restartLevel,
    backToMenu: backToMenu,
    setPreset: applyPreset,
    pressAct: pressAct,
    interact: doInteract,
    pressDrop: pressDrop,
    pressBuild: pressBuild,
    startCharge: startCharge,
    endCharge: endCharge,
    teleport: function (x, z) {
      if (!state.world) return false;
      var h = state.world.heightAt(x, z);
      if (h < 0) return false;
      state.pos.x = x; state.pos.z = z;
      state.prevX = x; state.prevZ = z;
      state.floorY = h; state.feetY = h;
      state.grounded = true; state.vy = 0;
      state.job = null; state.hasGoal = false;
      state.charging = false; state.charge = 0;
      state.landing = null; landPreview.visible = false;
      state.chopT = 0; state.chopTree = null; state.chopHit = false;
      state.chopFree = false; state.swingQueued = false;
      state.cinema = null; state.interact = null;
      document.body.classList.remove('cinema-mode');
      state.dying = 0;
      state.char.setVisible(true);
      state.char.reset(state.pos, h, state.yaw);
      state.lastSafe = { x: x, z: z, y: h };
      state.lastIsland = islandIndexOf(x, z);
      state.camReady = false;
      return true;
    },
    setYaw: function (a) { state.yaw = a; },
    setTod: function (t) { state.tod = t; },
    setCamera: function (yaw, pitch, dist) {
      if (yaw !== undefined) state.cam.yaw = yaw;
      if (pitch !== undefined) state.cam.pitch = pitch;
      if (dist !== undefined) state.cam.dist = dist;
      state.camReady = false;
    },
    getState: function () {
      return {
        phase: state.phase, paused: state.paused, level: state.levelId,
        pos: { x: state.pos.x, z: state.pos.z },
        feetY: state.feetY, floorY: state.floorY, grounded: state.grounded,
        yaw: state.yaw, preset: state.presetIndex, charging: state.charging,
        charge: state.charge, wood: state.wood, need: state.level ? state.level.need : 0,
        stars: state.stars, held: state.held, built: state.built, time: state.time,
        job: state.job ? state.job.type : null, dying: state.dying,
        free: !!(state.level && state.level.free), cinema: !!state.cinema,
        interact: state.interact ? state.interact.type : null,
        swinging: state.chopT > 0,
        tod: state.tod,
        cam: { yaw: state.cam.yaw, pitch: state.cam.pitch, dist: state.cam.dist },
        joy: { on: joy.on, x: joy.x, y: joy.y },
        preview: state.landing ? { x: state.landing.x, z: state.landing.z, y: state.landing.y, water: state.landing.water } : null,
        freeTasks: Object.assign({}, state.freeTasks),
        freeStarDone: state.freeStarDone,
        camActual: Math.round(camera.position.distanceTo(camTarget) * 100) / 100,
        decor: state.world && state.world.decorCounts ? { mushroom: state.world.decorCounts.mushroom, sign: state.world.decorCounts.sign } : null,
        terrain: state.world && state.level ? SF.terrainHeight(state.level, state.pos.x, state.pos.z) : -999,
        unlocked: state.save.unlocked
      };
    },
    getSave: function () { return JSON.parse(JSON.stringify(state.save)); },
    freeSpots: function () {
      if (!state.world) return null;
      return {
        pier: state.world.pierSeat || null,
        horse: state.world.horsePos || null,
        cat: state.world.catPos || null,
        fire: state.world.campfirePos || null,
        mushrooms: state.world.mushroomSpots ? state.world.mushroomSpots() : [],
        sign: state.world.signPos || null
      };
    },
    terrainHeight: function (x, z) { return state.world ? state.world.heightAt(x, z) : -999; },
    worldToScreen: function (x, y, z) {
      tmpV.set(x, y, z).project(camera);
      return {
        x: (tmpV.x * 0.5 + 0.5) * view.w,
        y: (-tmpV.y * 0.5 + 0.5) * view.h
      };
    },
    viewInfo: function () {
      return {
        w: view.w, h: view.h, rot: view.rot, landscape: view.landscape,
        narrow: view.narrow, orient: orientPref,
        pw: window.innerWidth, ph: window.innerHeight
      };
    },
    // 逻辑坐标 → 物理 clientX/clientY（强制旋转时测试/调试点屏幕用）
    logicalToClient: function (x, y) {
      if (view.rot === 'cw') return { x: view.pw - y, y: x };
      if (view.rot === 'ccw') return { x: y, y: view.ph - x };
      return { x: x, y: y };
    },
    setOrient: function (pref) {
      orientPref = pref === 'landscape' || pref === 'portrait' ? pref : 'auto';
      try {
        if (orientPref === 'auto') window.localStorage.removeItem(ORIENT_KEY);
        else window.localStorage.setItem(ORIENT_KEY, orientPref);
      } catch (e) { /* ignore */ }
      activePointers.clear();
      state.pinch = null;
      resetJoy();
      resetActHold();
      if (state.charging) cancelCharge();
      onResize();
    },
    charState: function () {
      return {
        holdingAxe: state.held === 'axe',
        x: state.pos.x, z: state.pos.z, y: state.feetY
      };
    },
    rendererInfo: function () { return renderer.info && renderer.info.render ? renderer.info.render : null; }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
