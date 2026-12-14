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

  // ---------- 渲染基础 ----------
  var renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  var canvas = renderer.domElement;
  canvas.id = 'game-canvas';
  canvas.tabIndex = 0;
  document.body.prepend(canvas);

  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 120);

  var hemi = new THREE.HemisphereLight(0xfff4e2, 0x86c47a, 1.35);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xfff3dc, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 32;
  sun.shadow.camera.left = -9;
  sun.shadow.camera.right = 9;
  sun.shadow.camera.top = 9;
  sun.shadow.camera.bottom = -9;
  sun.shadow.bias = -0.0006;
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
    land: 0,
    hitstop: 0,
    dying: 0,
    lastSafe: { x: 0, z: 0, y: 0 },
    cam: { yaw: 0, pitch: 0.46, dist: 4.9 },
    camReady: false,
    reachedPlateau: false,
    reachedFar: false,
    winCamAngle: 0,
    winCamReady: false,
    hintText: '',
    toastTimer: null,
    winDelay: 0,
    result: null
  };

  var heightAtCurrent = function (x, z) {
    return state.world ? state.world.heightAt(x, z) : SF.WATER;
  };

  var keys = new Set();
  var activePointers = new Map();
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
      b.setAttribute('aria-label', state.save.muted ? '打开音效' : '关掉音效');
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
      chopT: 0, holdingAxe: false, land: 0, dip: 0, vy: 0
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
    state.stars = 0;
    state.wood = 0;
    state.held = null;
    state.job = null;
    state.hasGoal = false;
    state.built = false;
    state.charging = false;
    state.charge = 0;
    state.chopT = 0;
    state.hitstop = 0;
    state.dying = 0;
    state.land = 0;
    state.vy = 0;
    state.grounded = true;
    state.winDelay = 0;
    state.result = null;
    state.reachedPlateau = false;
    state.reachedFar = false;
    state.hintText = '';
    var sp = state.level.spawn;
    var fy = state.world.heightAt(sp.x, sp.z);
    state.pos.set(sp.x, 0, sp.z);
    state.prevX = sp.x;
    state.prevZ = sp.z;
    state.feetY = fy;
    state.floorY = fy;
    state.yaw = sp.face;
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
    $('overlayStart').classList.add('hidden');
    $('overlayWin').classList.add('hidden');
    $('overlayMenu').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('questLevel').textContent = '第 ' + state.level.id + ' 关';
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
    $('introTitle').textContent = '第 ' + state.level.id + ' 关 · ' + state.level.name;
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
    var px = (tmpV.x * 0.5 + 0.5) * window.innerWidth;
    var py = (-tmpV.y * 0.5 + 0.5) * window.innerHeight;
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
      h = lv.building === 'lighthouse' ? '灯塔亮了！' : '家盖好了！';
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
      if (state.wood >= lv.need) h = '木头够了！跳回营地那一侧，点【建房子】';
      else if (state.held !== 'axe') h = '先捡起斧子，再去对岸砍树';
      else if (state.presetIndex < 1) h = lv.hints[0];
      else if (!state.reachedFar) h = lv.hints[1];
      else h = lv.hints[2];
    } else {
      if (state.wood >= lv.need) h = '木头够了！回营地那一侧，点【盖灯塔】';
      else if (!state.reachedPlateau) h = lv.hints[0];
      else if (!state.reachedFar) h = lv.hints[1];
      else if (state.held !== 'axe') h = '先捡起斧子，再去砍树';
      else h = lv.hints[2];
    }
    if (h !== state.hintText || force) {
      state.hintText = h;
      var el = $('hintText');
      if (el) {
        el.textContent = h;
        var bar = $('hintBar');
        if (bar) {
          bar.classList.remove('pop');
          void bar.offsetWidth;
          bar.classList.add('pop');
        }
      }
    }
  }

  function defaultCamDist() {
    return window.innerWidth < 760 ? 5.6 : 4.9;
  }

  function updateHUD() {
    var lv = state.level;
    if (!lv) return;
    $('timer').textContent = fmtTime(state.time);
    $('starCount').textContent = state.stars + '/3';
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
    } else if (e.code === 'KeyE' && !e.repeat) pressAct();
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

    $('actBtn').addEventListener('pointerdown', function (e) {
      e.preventDefault();
      SF.Audio.init();
      pressAct();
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
    if (b) b.textContent = state.save.muted ? '音效：关' : '音效：开';
  }

  // ---------- 输入：画布（点地/点物/转镜头/缩放） ----------
  function bindCanvas() {
    canvas.addEventListener('pointerdown', function (e) {
      SF.Audio.init();
      if (e.button === 2) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件 */ }
      var rect = canvas.getBoundingClientRect();
      activePointers.set(e.pointerId, {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
        rect: rect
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
      var dx = e.clientX - p.lastX;
      var dy = e.clientY - p.lastY;
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      if (state.phase !== 'playing' && state.phase !== 'won') return;
      if (state.paused) return;
      if (activePointers.size >= 2 && state.pinch) {
        var ps = Array.from(activePointers.values());
        var d = Math.hypot(ps[0].lastX - ps[1].lastX, ps[0].lastY - ps[1].lastY);
        if (state.pinch.dist > 10 && d > 10) {
          state.cam.dist = clamp(state.pinch.camDist * (state.pinch.dist / d), 2.4, 8.5);
        }
        return;
      }
      var total = Math.hypot(e.clientX - p.startX, e.clientY - p.startY);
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
        handleTap(e.clientX, e.clientY, p.rect);
      }
    }
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', function (e) {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) state.pinch = null;
    });
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      state.cam.dist = clamp(state.cam.dist + e.deltaY * 0.0022, 2.4, 8.5);
    }, { passive: false });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function handleTap(clientX, clientY, rect) {
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
    rect = rect || canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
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
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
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
    SF.Audio.chargeEnd();
  }

  function endCharge() {
    if (!state.charging) return;
    var c = clamp(state.charge, 0, 1);
    state.charging = false;
    state.charge = 0;
    SF.Audio.chargeEnd();
    if (state.phase !== 'playing' || state.paused || state.dying > 0 || !state.grounded) return;
    var J = SF.JUMP;
    var p = state.preset;
    // 起跳方向：方向键优先，否则沿当前朝向
    var dir = keyAxis();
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
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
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
    var best = null;
    var bestD = Infinity;
    state.world.trees.forEach(function (t) {
      if (!t.alive) return;
      if (!SF.canWalkStraight(state.level, state.pos.x, state.pos.z, t.x, t.z)) return;
      var d = Math.hypot(state.pos.x - t.x, state.pos.z - t.z);
      if (d < bestD) { bestD = d; best = t; }
    });
    if (!best) {
      toast('附近没有能走过去砍的树，先跳到别的岛');
      SF.Audio.sfx('locked');
      return;
    }
    state.job = { type: 'chop', tree: best };
    state.hasGoal = false;
    SF.Audio.sfx('ui');
  }

  function pressBuild() {
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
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
    if (state.phase !== 'playing' || state.paused || state.dying > 0) return;
    if (state.held !== 'axe') return;
    state.held = null;
    if (state.job && state.job.type === 'chop') state.job = null;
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

  function strike(tree) {
    state.chopT = 0.36;
    var result = state.world.damageTree(tree);
    SF.Audio.sfx('chop');
    state.hitstop = 0.05;
    state.world.spawnLog(tree.x, tree.z, state.pos.x, state.pos.z);
    state.world.burstDust(tree.x, tree.groundY + 0.1, tree.z, 4);
    if (result === 'fall') {
      SF.Audio.sfx('treefall');
      if (state.job && state.job.tree === tree) {
        state.job = null;
        state.hasGoal = false;
      }
    }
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
    if (state.chopT > 0) state.chopT = Math.max(0, state.chopT - dt);
    state.land = Math.max(0, state.land - dt * 5);
    if (state.dying > 0) {
      state.dying -= dt;
      if (state.dying <= 0) finishRespawn();
      return;
    }
    if (state.phase !== 'playing') return;

    var key = keyAxis();
    if (key.on) {
      cancelJobForManual();
    } else {
      updateJob(dt);
    }

    // 蓄力
    if (state.charging) {
      state.charge = Math.min(1, state.charge + dt * state.preset.chargeRate / SF.JUMP.CHARGE_TIME);
      SF.Audio.chargeUpdate(state.charge);
    }

    // 期望方向
    var wishx = 0;
    var wishz = 0;
    if (!state.charging) {
      if (key.on) {
        var w = camDirFromKeys(key);
        wishx = w.x;
        wishz = w.z;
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
      if (!state.charging && key.on) {
        var w2 = camDirFromKeys(key);
        airx = w2.x * state.airSpeed;
        airz = w2.z * state.airSpeed;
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
    }

    state.world.setCampReady(state.wood >= lv.need && !state.built);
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
    $('winTitle').textContent = lv.building === 'lighthouse' ? '灯塔亮了！' : '家盖好了！';
    $('winSub').textContent = '第 ' + lv.id + ' 关 · ' + lv.name;
    $('winTime').textContent = fmtTime(res.time);
    $('winStars').textContent = res.stars + ' / 3';
    $('winWoodNeed').textContent = lv.need + ' 根';
    var starEls = '';
    for (var i = 0; i < 3; i++) starEls += '<span class="' + (i < res.stars ? 'star on' : 'star') + '">★</span>';
    $('winStarRow').innerHTML = starEls;
    $('winNote').textContent = res.best.time < res.time
      ? '最好成绩 ' + fmtTime(res.best.time)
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
    var rad = 10.2;
    var h = 4.3;
    camera.position.set(Math.cos(ang) * rad, h, Math.sin(ang) * rad);
    camera.lookAt(0, 0.9, 0);
    state.camReady = false;
  }

  function updateCamera(dt) {
    var lookY = state.feetY + 0.82;
    lookAt.set(state.pos.x, lookY, state.pos.z);
    camTarget.lerp(lookAt, 1 - Math.exp(-10 * dt));
    var horiz = Math.cos(state.cam.pitch) * state.cam.dist;
    camDesired.set(
      camTarget.x + Math.sin(state.cam.yaw) * horiz,
      camTarget.y + Math.sin(state.cam.pitch) * state.cam.dist,
      camTarget.z + Math.cos(state.cam.yaw) * horiz
    );
    var minY = (state.level ? state.feetY + 0.25 : 0.35);
    if (camDesired.y < minY) camDesired.y = minY;
    if (!state.camReady) {
      camera.position.copy(camDesired);
      camTarget.copy(lookAt);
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
    var rad = lighthouse ? 9.2 : 6.6;
    var high = lighthouse ? 2.1 : 1.1;
    state.winCamAngle += dt * 0.16;
    var ang = state.winCamAngle;
    var camY = b.groundY + (lighthouse ? 4.0 : 2.6);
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
    state.world.update(dt, state.time + state.menuTime, state);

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
      chopT: state.chopT > 0 ? state.chopT / 0.36 : 0,
      holdingAxe: state.held === 'axe',
      land: state.land,
      dip: state.charging ? 0.9 * state.charge : 0,
      vy: state.vy
    };
    state.char.update(dt, charState);
    if (state.phase === 'won_pending' || state.phase === 'won') {
      updateWinCamera(rawDt);
    } else {
      updateCamera(rawDt);
    }
    pulseChargeUI();
    refreshHint(false);
    updateHUD();

    // 点地圈
    if (tapRingLife > 0) {
      tapRingLife -= rawDt;
      tapRing.material.opacity = Math.max(0, tapRingLife / 0.5) * 0.8;
      tapRing.scale.setScalar(1 + (0.5 - tapRingLife) * 1.2);
      if (tapRingLife <= 0) tapRing.visible = false;
    }

    // 阳光跟随
    sun.position.set(state.pos.x + 5, state.feetY + 9.5, state.pos.z + 3.5);
    sunTarget.position.set(state.pos.x, state.feetY + 0.4, state.pos.z);

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---------- 启动 ----------
  function boot() {
    SF.Audio._mutedBeforeInit(state.save.muted);
    applyMute();
    bindButtons();
    bindCanvas();
    syncMenuMuteText();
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
      state.dying = 0;
      state.char.setVisible(true);
      state.char.reset(state.pos, h, state.yaw);
      state.lastSafe = { x: x, z: z, y: h };
      state.camReady = false;
      return true;
    },
    setYaw: function (a) { state.yaw = a; },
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
        terrain: state.world && state.level ? SF.terrainHeight(state.level, state.pos.x, state.pos.z) : -999,
        unlocked: state.save.unlocked
      };
    },
    getSave: function () { return JSON.parse(JSON.stringify(state.save)); },
    terrainHeight: function (x, z) { return state.world ? state.world.heightAt(x, z) : -999; },
    worldToScreen: function (x, y, z) {
      tmpV.set(x, y, z).project(camera);
      return {
        x: (tmpV.x * 0.5 + 0.5) * window.innerWidth,
        y: (-tmpV.y * 0.5 + 0.5) * window.innerHeight
      };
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
