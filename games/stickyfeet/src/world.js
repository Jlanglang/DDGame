// 黏脚小岛 · 3D 世界：岛屿、水面、天空、树、斧子、营地、建筑、星星、粒子
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};
  var THREE = root.THREE;

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeCanvasTex(size, paint) {
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    paint(c.getContext('2d'), size);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  }

  SF.makeGrassTexture = function () {
    return makeCanvasTex(128, function (g, s) {
      g.fillStyle = '#8ad264';
      g.fillRect(0, 0, s, s);
      var rnd = mulberry32(7);
      for (var i = 0; i < 520; i++) {
        var x = rnd() * s;
        var y = rnd() * s;
        var r = 1 + rnd() * 2.4;
        g.fillStyle = rnd() < 0.5 ? 'rgba(120,200,86,0.55)' : 'rgba(160,226,116,0.5)';
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
      for (var j = 0; j < 70; j++) {
        g.strokeStyle = 'rgba(96,176,74,0.55)';
        g.lineWidth = 1;
        var bx = rnd() * s;
        var by = rnd() * s;
        g.beginPath();
        g.moveTo(bx, by);
        g.lineTo(bx + (rnd() - 0.5) * 5, by - 4 - rnd() * 5);
        g.stroke();
      }
    });
  };

  SF.makeSandTexture = function () {
    return makeCanvasTex(128, function (g, s) {
      g.fillStyle = '#f2d8a2';
      g.fillRect(0, 0, s, s);
      var rnd = mulberry32(19);
      for (var i = 0; i < 460; i++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(226,196,140,0.7)' : 'rgba(255,240,206,0.65)';
        g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
      }
    });
  };

  SF.makeSkyTexture = function () {
    var c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    var g = c.getContext('2d');
    var grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, '#67aee3');
    grd.addColorStop(0.38, '#9fd0eb');
    grd.addColorStop(0.64, '#eedcbc');
    grd.addColorStop(0.86, '#ffd09a');
    grd.addColorStop(1, '#ffc384');
    g.fillStyle = grd;
    g.fillRect(0, 0, 4, 256);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  SF.makeGlowTexture = function () {
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,236,190,0.95)');
    grd.addColorStop(0.25, 'rgba(255,206,130,0.72)');
    grd.addColorStop(0.6, 'rgba(255,178,96,0.24)');
    grd.addColorStop(1, 'rgba(255,160,80,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  // ---- duang：弹性 squash-stretch 反馈（纯视觉，不改坐标/碰撞/拾取/事件）----
  // 每个受击物件存一个 { p, v }：p > 0 压扁（Y 缩、XZ 鼓），p < 0 回弹拉长。
  // 弹簧 + 阻尼逐帧衰减；单帧步长封顶，低帧率也稳定，最终归零不漂移。
  var DUANG_SPRING = 220;      // 弹簧刚度（回弹快慢）
  var DUANG_DAMP = 10;         // 阻尼（约 0.34 阻尼比：过冲约 30% 再收回）
  var DUANG_MAX_DT = 1 / 30;   // 单帧积分步长上限（低帧率不抖）
  var DUANG_REST = 0.002;      // 静止阈值：|p|、|v| 都低于它即归零
  var DUANG_SQUASH_Y = 0.55;   // 最大压扁时 Y 方向收缩比例（×p）
  var DUANG_BULGE_XZ = 0.35;   // 最大压扁时 XZ 方向鼓出比例（×p）
  var DUANG_BRUSH_R = 0.72;    // 花草/灌木被蹭到的感应半径
  var DUANG_BRUSH_COOL = 0.9;  // 同一株花草再次被蹭的最短间隔（秒）
  var DUANG_AMP = {
    sign: 0.7,       // 路牌被路过蹭到
    horse: 0.6,      // 摇摇马被摇
    cat: 0.6,        // 猫被摸
    tree: 0.55,      // 树被砍中
    treeFall: 0.75,  // 树被砍倒
    mushroom: 0.6,   // 蘑菇被踩
    campfire: 0.5,   // 篝火被戳旺 / 点灯
    brush: 0.42,     // 花草/灌木被蹭
    axe: 0.5         // 斧子落地
  };

  function duangKick(s, amp) {
    if (!s) return;
    // 连续触发取更强的那次；如果正在回弹（p<0），重新压扁
    if (amp > s.p) s.p = amp;
    s.v = 0;
  }

  function duangStep(s, dt) {
    if (!s || (s.p === 0 && s.v === 0)) return 0;
    var h = Math.max(0, Math.min(dt, DUANG_MAX_DT));
    if (h <= 0) return s.p;
    s.v -= (DUANG_SPRING * s.p + DUANG_DAMP * s.v) * h;
    s.p += s.v * h;
    if (s.p > 1) s.p = 1; else if (s.p < -1) s.p = -1;
    if (Math.abs(s.p) < DUANG_REST && Math.abs(s.v) < DUANG_REST * 12) { s.p = 0; s.v = 0; }
    return s.p;
  }

  function duangScale(obj, base, p) {
    var xz = base * (1 + p * DUANG_BULGE_XZ);
    obj.scale.set(xz, base * (1 - p * DUANG_SQUASH_Y), xz);
  }

  SF.createWorld = function (scene, level) {
    var root = new THREE.Group();
    root.name = 'world-' + level.id;
    scene.add(root);

    var heightAt = function (x, z) { return SF.terrainHeight(level, x, z); };
    var pickList = [];
    var groundMeshes = [];
    var trees = [];
    var stars = [];
    var logs = [];
    var puffs = [];
    var sparkles = [];
    var droplets = [];
    var chips = [];
    var sway = [];
    var butterflies = [];
    var birds = [];
    var boats = [];
    var pierSeat = null;
    var horseGroup = null;
    var horsePos = null;
    var horseRock = 0;
    var nightNow = 0;
    var campfire = null;
    var catGroup = null;
    var catTail = null;
    var catHead = null;
    var catPos = null;
    var catFollow = false;
    var catPet = 0;
    var signGroup = null;
    var signPos = null;
    var signWobble = 0;
    var signCool = 0;
    var mushrooms = [];
    var campfirePos = null;
    var campfireBoost = 0;
    // duang 弹性状态：路牌/木马/猫/篝火/斧子各一个；树、蘑菇、花草挂在各自对象上
    var signDuang = { p: 0, v: 0 };
    var horseDuang = { p: 0, v: 0 };
    var catDuang = { p: 0, v: 0 };
    var campfireDuang = { p: 0, v: 0 };
    var axeDuang = { p: 0, v: 0 };
    var brushPrev = false;
    var brushPrevX = 0;
    var brushPrevZ = 0;
    var brushMoving = false;
    var litBoost = 0;
    var embers = [];
    var emberTimer = 0;
    var fireworks = [];
    var duangGroup = null;
    var duangPos = null;
    var duangBob = null;
    var duangBerry = null;
    var duangGlow = null;
    var duangSparkles = [];
    var decorCounts = { mushroom: 0, sign: 0 };
    var fireflies = [];
    var disposables = [];

    function track(obj) {
      disposables.push(obj);
      return obj;
    }

    var M = {
      grassTex: track(SF.makeGrassTexture()),
      sandTex: track(SF.makeSandTexture()),
      grass: track(new THREE.MeshLambertMaterial({ color: 0xffffff })),
      sand: track(new THREE.MeshLambertMaterial({ color: 0xfffbf0 })),
      sandSide: track(new THREE.MeshLambertMaterial({ color: 0xdcc08f })),
      cliff: track(new THREE.MeshLambertMaterial({ color: 0xb3875d, flatShading: true })),
      cliffTop: track(new THREE.MeshLambertMaterial({ color: 0x7cc45c })),
      bark: track(new THREE.MeshLambertMaterial({ color: 0x9a6b45, flatShading: true })),
      stone: track(new THREE.MeshLambertMaterial({ color: 0x9aa1a8, flatShading: true })),
      stoneDark: track(new THREE.MeshLambertMaterial({ color: 0x7c848c, flatShading: true })),
      bush: track(new THREE.MeshLambertMaterial({ color: 0x5fae63 })),
      leaf1: track(new THREE.MeshLambertMaterial({ color: 0x66ba5c })),
      leaf2: track(new THREE.MeshLambertMaterial({ color: 0x7bcc6c })),
      leaf3: track(new THREE.MeshLambertMaterial({ color: 0x52a862 })),
      fruit: track(new THREE.MeshLambertMaterial({ color: 0xf05a4a })),
      cloud: track(new THREE.MeshBasicMaterial({ color: 0xffffff })),
      foam: track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false })),
      wood: track(new THREE.MeshLambertMaterial({ color: 0xc99a63 })),
      woodDark: track(new THREE.MeshLambertMaterial({ color: 0x9c7246 })),
      sandWet: track(new THREE.MeshLambertMaterial({ color: 0xd9bf90 })),
      stepCream: track(new THREE.MeshLambertMaterial({ color: 0xe6d8b8 })),
      boatRed: track(new THREE.MeshLambertMaterial({ color: 0xd85f4a })),
      boatWhite: track(new THREE.MeshLambertMaterial({ color: 0xfff4e2 })),
      shell: track(new THREE.MeshLambertMaterial({ color: 0xfff1dd })),
      shellPink: track(new THREE.MeshLambertMaterial({ color: 0xffc7bd })),
      toyCream: track(new THREE.MeshLambertMaterial({ color: 0xffe8c7 })),
      toyRed: track(new THREE.MeshLambertMaterial({ color: 0xe87058 })),
      toyBlue: track(new THREE.MeshLambertMaterial({ color: 0x7fb6d4 })),
      toyDark: track(new THREE.MeshBasicMaterial({ color: 0x3a2f2a })),
      catFur: track(new THREE.MeshLambertMaterial({ color: 0xeda85e })),
      catCream: track(new THREE.MeshLambertMaterial({ color: 0xfff3df })),
      catPink: track(new THREE.MeshLambertMaterial({ color: 0xf3a3a0 }))
    };
    M.grass.map = M.grassTex;
    var texRep = level.terrain[0].r / 2.7;
    M.grassTex.repeat.set(texRep, texRep);
    M.sand.map = M.sandTex;
    M.sandTex.repeat.set(texRep * 0.75, texRep * 0.75);

    // ---- 天空穹顶（渐变 + 太阳/月亮 + 星星；颜色由昼夜调色板驱动）----
    var cloudMat = track(new THREE.MeshLambertMaterial({ color: 0xfff6e8 }));
    var skyUniforms = {
      uTime: { value: 0 },
      uTop: { value: new THREE.Color(0x4d9fe0) },
      uMid: { value: new THREE.Color(0x9ccbe6) },
      uHorizon: { value: new THREE.Color(0xf6d9ae) },
      uSunDir: { value: new THREE.Vector3(0.7, 0.47, 0.47) },
      uSunColor: { value: new THREE.Color(0xffd9a0) },
      uSunGlow: { value: 1 },
      uMoonDir: { value: new THREE.Vector3(0.45, 0.58, -0.5) },
      uMoonGlow: { value: 0 },
      uStars: { value: 0 }
    };
    var skyMat = track(new THREE.ShaderMaterial({
      uniforms: skyUniforms,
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
        '  col += vec3(0.85, 0.92, 1.0) * star * tw * uStars * 1.0;',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    }));
    var skyDome = new THREE.Mesh(new THREE.SphereGeometry(240, 32, 20), skyMat);
    skyDome.renderOrder = -10;
    skyDome.frustumCulled = false;
    root.add(skyDome);
    track(skyDome.geometry);
    scene.background = null;
    scene.fog = new THREE.Fog(0xf2ddbd, 30, 92);

    // ---- 水面（多层波 / 近岸浅水 / 岸线泡沫 / 焦散 / 太阳波光）----
    var shoreList = [];
    level.terrain.forEach(function (d) {
      if (!d.cliff && shoreList.length < 3) shoreList.push(d);
    });
    var waterUniforms = {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(0x2f86a6) },
      uMid: { value: new THREE.Color(0x49adc4) },
      uShallow: { value: new THREE.Color(0x82d3cd) },
      uSand: { value: new THREE.Color(0xdfe7c4) },
      uFoam: { value: new THREE.Color(0xfffbf2) },
      uFog: { value: new THREE.Color(0xf2ddbd) },
      uNight: { value: 0 },
      uSunCol: { value: new THREE.Color(0xffd9a0) },
      uSunDir: { value: new THREE.Vector3(0.741, 0.471, 0.479) },
      uMoonDir: { value: new THREE.Vector3(0.45, 0.58, -0.5) },
      uMoonGlow: { value: 0 },
      uIsland0: { value: new THREE.Vector3(0, 0, -100) },
      uIsland1: { value: new THREE.Vector3(0, 0, -100) },
      uIsland2: { value: new THREE.Vector3(0, 0, -100) },
      uIslandCount: { value: shoreList.length }
    };
    shoreList.forEach(function (d, i) {
      waterUniforms['uIsland' + i].value.set(d.x, d.z, d.r);
    });
    var waterMat = track(new THREE.ShaderMaterial({
      uniforms: waterUniforms,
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
        '  wp.y += waveH(wp.xz, uTime) * 0.04;',
        '  vWorld = wp.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime;',
        'uniform vec3 uDeep;',
        'uniform vec3 uMid;',
        'uniform vec3 uShallow;',
        'uniform vec3 uSand;',
        'uniform vec3 uFoam;',
        'uniform vec3 uFog;',
        'uniform float uNight;',
        'uniform vec3 uSunCol;',
        'uniform vec3 uSunDir;',
        'uniform vec3 uMoonDir;',
        'uniform float uMoonGlow;',
        'uniform vec3 uIsland0;',
        'uniform vec3 uIsland1;',
        'uniform vec3 uIsland2;',
        'uniform float uIslandCount;',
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
        'float fbm3(vec2 p) {',
        '  float s = 0.0;',
        '  float a = 0.5;',
        '  for (int i = 0; i < 3; i++) {',
        '    s += a * vnoise(p);',
        '    p = p * 2.03 + vec2(17.1, 9.2);',
        '    a *= 0.5;',
        '  }',
        '  return s / 0.875;',
        '}',
        'float fbm2(vec2 p) {',
        '  return vnoise(p) * 0.66 + vnoise(p * 2.03 + vec2(17.1, 9.2)) * 0.34;',
        '}',
        'float shoreD(vec2 p, vec3 isl) {',
        '  vec2 dv = p - isl.xy;',
        '  float th = atan(dv.y, dv.x);',
        '  float a = min(0.4, isl.z * 0.045);',
        '  float e = sin(th * 3.0 + isl.x * 1.7 + isl.y * 0.9) * a + sin(th * 5.0 + isl.y * 2.1 + 0.7) * a * 0.55;',
        '  return length(dv) - (isl.z + e + 0.72);',
        '}',
        'void main() {',
        '  vec2 p = vWorld.xz;',
        '  float t = uTime;',
        '  float a1 = p.x * 0.32 + t * 0.9;',
        '  float a2 = p.y * 0.27 - t * 0.7 + p.x * 0.12;',
        '  float a3 = (p.x + p.y) * 0.55 + t * 1.3;',
        '  float a4 = (p.x - p.y) * 0.9 - t * 1.6;',
        '  vec2 g = vec2(0.0);',
        '  g.x += cos(a1) * 0.16;',
        '  g.x += cos(a2) * 0.054; g.y += cos(a2) * 0.1215;',
        '  g.x += cos(a3) * 0.121; g.y += cos(a3) * 0.121;',
        '  g.x += cos(a4) * 0.108; g.y -= cos(a4) * 0.108;',
        '  // 域扭曲的中高频波纹：不规则、随时间流动（不是重复的规则条纹）',
        '  float w1 = sin(p.y * 0.55 + t * 0.35 + sin(p.x * 0.25 + t * 0.2) * 1.1);',
        '  float w2 = sin(p.x * 0.75 - t * 0.42 + sin(p.y * 0.35 - t * 0.18) * 1.1);',
        '  vec2 warped = p + vec2(w1, w2) * 0.42;',
        '  g.x += cos(warped.x * 1.9 + warped.y * 0.7 + t * 1.7) * 0.10;',
        '  g.y += cos(warped.y * 2.1 - warped.x * 0.6 - t * 1.35) * 0.10;',
        '  vec2 q = warped * 2.9 + vec2(t * 0.32, -t * 0.25);',
        '  g.x += cos(q.x + q.y) * 0.065;',
        '  g.y += cos(q.x - q.y) * 0.065;',
        '  g.x += cos(p.x * 2.7 - p.y * 1.1 + w1 * 1.4 + t * 2.3) * 0.045;',
        '  g.y += cos(p.y * 2.9 + p.x * 0.9 + w2 * 1.4 - t * 1.9) * 0.045;',
        '  vec3 n = normalize(vec3(-g.x * 1.25, 1.0, -g.y * 1.25));',
        '  float shore = 1000.0;',
        '  float sd;',
        '  sd = shoreD(p, uIsland0); shore = min(shore, sd);',
        '  if (uIslandCount > 1.5) { sd = shoreD(p, uIsland1); shore = min(shore, sd); }',
        '  if (uIslandCount > 2.5) { sd = shoreD(p, uIsland2); shore = min(shore, sd); }',
        '  float wob = sin(p.x * 0.8 + t * 0.6) * 0.09 + sin(p.y * 0.9 - t * 0.5) * 0.09;',
        '  float nShore = vnoise(p * 0.5 + vec2(t * 0.08, -t * 0.06));',
        '  float shoreW = shore + wob + (nShore - 0.5) * 0.55;',
        '  float hN = sin(a1) * 0.5 + sin(a2) * 0.45 + sin(a3) * 0.22 + sin(a4) * 0.12;',
        '  vec3 col = mix(uShallow, uMid, smoothstep(0.2, 4.2, shoreW));',
        '  col = mix(col, uDeep, smoothstep(3.2, 17.0, shoreW));',
        '  float sandMask = 1.0 - smoothstep(0.0, 1.5, shoreW);',
        '  col = mix(col, uSand, sandMask * 0.42);',
        '  // 浅水能看见海底的沙纹 + 流动的焦散网',
        '  float sandRip = 0.5 + 0.5 * sin(p.y * 6.5 + sin(p.x * 2.1 + t * 0.25) * 1.2 + shoreW * 3.4);',
        '  col = mix(col, uSand * 1.04, sandMask * 0.16 * sandRip);',
        '  vec2 cp = p * 1.25 + vec2(sin(p.y * 0.6 + t * 0.45), cos(p.x * 0.5 - t * 0.35)) * 0.35;',
        '  float c1 = sin(cp.x * 2.4 + t * 0.8 + sin(cp.y * 1.9 + t * 0.55) * 1.35);',
        '  float c2 = sin(cp.y * 2.6 - t * 0.65 + sin(cp.x * 2.1 - t * 0.45) * 1.35);',
        '  float web = smoothstep(0.42, 0.0, abs(c1 * c2));',
        '  float caustK = (1.0 - smoothstep(0.8, 3.6, shoreW)) * (1.0 - uNight * 0.85);',
        '  col += vec3(0.92, 1.0, 0.88) * web * 0.2 * caustK;',
        '  // 浅水海底的深色海草斑块（固定噪声，水深越浅越明显）',
        '  float weed = smoothstep(0.58, 0.78, fbm2(p * 0.9 + vec2(11.0, 4.0))) * (1.0 - smoothstep(0.4, 2.6, shoreW));',
        '  col = mix(col, uMid * 0.62, weed * 0.25 * (1.0 - uNight * 0.5));',
        '  // 涌浪大起伏带着水色明暗变化',
        '  col *= 0.93 + 0.11 * smoothstep(-0.85, 0.85, hN);',
        '  col += uSunCol * smoothstep(0.55, 1.05, hN) * 0.035 * (1.0 - uNight * 0.5);',
        '  vec3 sunDir = normalize(uSunDir);',
        '  float sunUp = smoothstep(-0.05, 0.1, sunDir.y);',
        '  float face = max(dot(n, normalize(vec3(sunDir.x, 0.5, sunDir.z))), 0.0);',
        '  col *= 0.9 + 0.16 * smoothstep(0.0, 1.0, face);',
        '  col += mix(uShallow, uSunCol, 0.4) * pow(face, 3.0) * 0.1 * sunUp * (1.0 - uNight * 0.6);',
        '  // 泡沫：贴岸一圈（噪声破边）+ 两道往岸推的浪带 + 外海少量白浪尖',
        '  float phase = shoreW * 0.5 + t * 0.2;',
        '  float f1 = fract(phase);',
        '  float roll1 = smoothstep(0.0, 0.05, f1) * (1.0 - smoothstep(0.05, 0.2, f1));',
        '  float f2 = fract(phase * 1.7 + 0.34);',
        '  float roll2 = smoothstep(0.0, 0.04, f2) * (1.0 - smoothstep(0.04, 0.15, f2));',
        '  float lace = fbm3(p * 1.35 + vec2(t * 0.15, -t * 0.1));',
        '  float lace2 = 0.5 + 0.5 * sin(p.x * 5.1 + p.y * 4.3 + w1 * 3.0 + t * 0.9);',
        '  float edgeW = 0.34 + 0.3 * nShore;',
        '  float edgeFoam = 1.0 - smoothstep(0.0, edgeW, shoreW);',
        '  float swash = (roll1 * 0.8 + roll2 * 0.55) * (1.0 - smoothstep(1.1, 3.2, shoreW));',
        '  float foam = clamp(edgeFoam * (0.5 + 0.5 * lace) + swash * (0.3 + 0.7 * lace2) + edgeFoam * 0.25, 0.0, 1.0);',
        '  foam *= 1.0 - smoothstep(2.6, 3.4, shoreW);',
        '  float crestN = fbm2(p * 0.8 + vec2(t * 0.1, t * 0.045));',
        '  float crest = smoothstep(0.72, 0.95, crestN) * smoothstep(0.6, 1.05, hN) * smoothstep(5.5, 11.0, shoreW);',
        '  foam = clamp(foam + crest * 0.32, 0.0, 1.0);',
        '  vec3 foamCol = mix(uFoam, vec3(0.42, 0.54, 0.74), uNight);',
        '  col = mix(col, foamCol, foam * 0.9);',
        '  float wetLine = 1.0 - smoothstep(0.0, 0.16, shoreW);',
        '  col = mix(col, uSand * 0.76, wetLine * 0.3 * (1.0 - foam * 0.6));',
        '  vec3 viewDir = normalize(cameraPosition - vWorld);',
        '  vec3 moonDir = normalize(uMoonDir);',
        '  float fres = clamp(pow(1.0 - max(dot(n, viewDir), 0.0), 4.0), 0.0, 1.0);',
        '  float cloud = fbm2(p * 0.24 + n.xz * 0.7 + vec2(t * 0.01, 0.0));',
        '  vec3 skyRefl = mix(uFog, vec3(0.94, 0.96, 1.0), 0.16 + 0.2 * smoothstep(0.45, 0.75, cloud) * (1.0 - uNight * 0.9));',
        '  vec3 nightRefl = mix(uMid * 0.75, vec3(0.14, 0.2, 0.34), 0.45);',
        '  skyRefl = mix(skyRefl, nightRefl, smoothstep(0.25, 0.95, uNight));',
        '  col = mix(col, skyRefl, fres * mix(0.28, 0.18, smoothstep(0.2, 0.9, uNight)));',
        '  // 太阳：高光点 + 沿视线方向的一条反光柱（sparkle 只落在光柱里）',
        '  vec3 flatV = normalize(vec3(viewDir.x, 0.001, viewDir.z));',
        '  vec3 sunFlat = normalize(vec3(sunDir.x, 0.001, sunDir.z));',
        '  float sunAlign = max(dot(flatV, sunFlat), 0.0);',
        '  float sunPath = pow(sunAlign, 16.0);',
        '  vec3 halfV = normalize(viewDir + sunDir);',
        '  float spec = pow(max(dot(n, halfV), 0.0), 240.0);',
        '  float sp1 = vnoise(p * 5.2 + n.xz * 2.6 + vec2(t * 1.1, -t * 0.8));',
        '  float sp2 = vnoise(p * 12.0 - n.xz * 3.4 + vec2(-t * 1.6, t * 1.2));',
        '  float spark = smoothstep(0.78, 0.97, sp1 * 0.55 + sp2 * 0.55);',
        '  float sunGain = (spec * 1.35 + sunPath * (spark * 0.7 + 0.045) + sunPath * smoothstep(0.55, 1.05, hN) * 0.04) * sunUp;',
        '  col += uSunCol * sunGain * 0.8;',
        '  // 月亮：月光柱 + 细碎波光（用月亮方向，不是太阳方向）',
        '  vec3 moonFlat = normalize(vec3(moonDir.x, 0.001, moonDir.z));',
        '  float moonAlign = max(dot(flatV, moonFlat), 0.0);',
        '  float moonPath = pow(moonAlign, 12.0);',
        '  vec3 moonHalf = normalize(viewDir + moonDir);',
        '  float moonSpec = pow(max(dot(n, moonHalf), 0.0), 200.0);',
        '  float moonShim = 0.55 + 0.45 * sin(p.y * 6.5 + sin(p.x * 3.4 - t * 0.9) * 1.8 + t * 1.2);',
        '  float moonSp = smoothstep(0.7, 0.95, sp1 * 0.5 + sp2 * 0.5);',
        '  float moonGain = (moonSpec * 1.2 + moonPath * (moonSp * 0.45 + 0.04) * 0.8 + moonPath * moonShim * 0.08) * uNight * uMoonGlow;',
        '  col += vec3(0.78, 0.88, 1.0) * moonGain * 0.85;',
        '  float d = distance(cameraPosition, vWorld);',
        '  float fogF = smoothstep(30.0, 92.0, d);',
        '  col = mix(col, uFog, fogF);',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    }));
    var water = new THREE.Mesh(new THREE.PlaneGeometry(300, 300, 64, 64), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.065;
    root.add(water);
    track(water.geometry);

    // ---- 岛屿 ----
    var foamMeshes = [];
    // 岛岸线：按角度轻微起伏（纯视觉；碰撞仍是圆 r）
    function edgeR(d, th) {
      var a = Math.min(0.4, d.r * 0.045);
      return d.r + Math.sin(th * 3 + d.x * 1.7 + d.z * 0.9) * a + Math.sin(th * 5 + d.z * 2.1 + 0.7) * a * 0.55;
    }
    function makeDiscGeo(Rfn, y, seg, uvs) {
      var pos = [0, y, 0], uv = [0.5, 0.5], idx = [];
      for (var i = 0; i <= seg; i++) {
        var th = (i / seg) * Math.PI * 2;
        var r = Rfn(th);
        var cx = Math.cos(th) * r, cz = Math.sin(th) * r;
        pos.push(cx, y, cz);
        uv.push(cx * uvs + 0.5, cz * uvs + 0.5);
        if (i < seg) idx.push(0, i + 2, i + 1);
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }
    function makeStripGeo(innerFn, outerFn, y, seg, uvs) {
      var pos = [], uv = [], idx = [];
      for (var i = 0; i <= seg; i++) {
        var th = (i / seg) * Math.PI * 2;
        var c = Math.cos(th), s = Math.sin(th);
        var ri = innerFn(th), ro = outerFn(th);
        pos.push(c * ri, y, s * ri, c * ro, y, s * ro);
        uv.push(c * ri * uvs + 0.5, s * ri * uvs + 0.5, c * ro * uvs + 0.5, s * ro * uvs + 0.5);
        if (i < seg) {
          var a = i * 2, b = a + 1, c2 = a + 2, d2 = a + 3;
          idx.push(a, c2, b, b, c2, d2);
        }
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }
    function makeWallGeo(topFn, botFn, yTop, yBot, seg) {
      var pos = [], uv = [], idx = [];
      for (var i = 0; i <= seg; i++) {
        var th = (i / seg) * Math.PI * 2;
        var c = Math.cos(th), s = Math.sin(th);
        var rt = topFn(th), rb = botFn(th);
        pos.push(c * rt, yTop, s * rt, c * rb, yBot, s * rb);
        uv.push(i / seg * 4, 1, i / seg * 4, 0);
        if (i < seg) {
          var a = i * 2, b = a + 1, c2 = a + 2, d2 = a + 3;
          idx.push(a, c2, b, b, c2, d2);
        }
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }
    level.terrain.forEach(function (d) {
      var seg = 84;
      var uvs = 1 / (2 * d.r);
      var E = function (th) { return edgeR(d, th); };
      var topGeo = makeDiscGeo(E, d.y + 0.015, seg, uvs);
      track(topGeo);
      var topMat;
      if (d.cliff) {
        topMat = M.cliffTop;
        var wallGeo = makeWallGeo(function (th) { return edgeR(d, th) + 0.06; }, function (th) { return edgeR(d, th) + 0.28; }, d.y, -1.3, seg);
        track(wallGeo);
        var wall = new THREE.Mesh(wallGeo, M.cliff);
        wall.position.set(d.x, 0, d.z);
        wall.castShadow = true;
        wall.receiveShadow = true;
        root.add(wall);
        var rimGeo = makeStripGeo(function (th) { return edgeR(d, th) - 0.16; }, function (th) { return edgeR(d, th) + 0.05; }, d.y + 0.025, seg, uvs);
        track(rimGeo);
        var rim = new THREE.Mesh(rimGeo, M.cliff);
        rim.position.set(d.x, 0, d.z);
        rim.castShadow = true;
        root.add(rim);
      } else {
        topMat = M.grass;
        // 沙滩环（外沿跟着岸线走）
        var sandGeo = makeStripGeo(function (th) { return edgeR(d, th) - 0.06; }, function (th) { return edgeR(d, th) + 0.72; }, d.y - 0.012, seg, uvs);
        track(sandGeo);
        var sand = new THREE.Mesh(sandGeo, M.sand);
        sand.position.set(d.x, 0, d.z);
        sand.receiveShadow = true;
        root.add(sand);
        // 湿沙线：贴水的一圈深色
        var wetGeo = makeStripGeo(function (th) { return edgeR(d, th) + 0.36; }, function (th) { return edgeR(d, th) + 0.72; }, d.y - 0.008, seg, uvs);
        track(wetGeo);
        var wet = new THREE.Mesh(wetGeo, M.sandWet);
        wet.position.set(d.x, 0, d.z);
        wet.receiveShadow = true;
        root.add(wet);
        // 岛体侧壁
        var baseGeo = makeWallGeo(function (th) { return edgeR(d, th) + 0.72; }, function (th) { return edgeR(d, th) + 0.95; }, d.y - 0.012, d.y - 1.362, seg);
        track(baseGeo);
        var base = new THREE.Mesh(baseGeo, M.sandSide);
        base.position.set(d.x, 0, d.z);
        root.add(base);
      }
      var top = new THREE.Mesh(topGeo, topMat);
      top.position.set(d.x, 0, d.z);
      top.receiveShadow = true;
      top.userData.ground = true;
      root.add(top);
      groundMeshes.push(top);
    });

    // 远处装饰小岛
    var seedBase = 31;
    var rndD = mulberry32(seedBase * 97 + 5);
    [[-30, -23, 5.8], [26, -29, 4.6], [35, 12, 6.4], [-35, 15, 4.8], [3, -41, 5.2], [-6, 38, 5.6]].forEach(function (p) {
      var g = new THREE.Group();
      var base = new THREE.Mesh(new THREE.CylinderGeometry(p[2] + 0.8, p[2] + 1.3, 1.4, 22, 1, true), M.sandSide);
      base.position.y = -0.8;
      var sand = new THREE.Mesh(new THREE.CircleGeometry(p[2] + 0.8, 24), M.sand);
      sand.rotation.x = -Math.PI / 2;
      sand.position.y = -0.05;
      var grass = new THREE.Mesh(new THREE.CircleGeometry(p[2], 24), M.grass);
      grass.rotation.x = -Math.PI / 2;
      grass.position.y = 0.02;
      var hill = new THREE.Mesh(new THREE.SphereGeometry(p[2] * 0.55, 12, 8), M.leaf3);
      hill.position.set(p[2] * 0.15, 0.2, -p[2] * 0.1);
      hill.scale.y = 0.75;
      // 树影：让小岛剪影更像小岛
      var tr1 = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, 1.2, 6), M.bark);
      tr1.position.set(-p[2] * 0.25, 0.8, p[2] * 0.22);
      var can1 = new THREE.Mesh(new THREE.SphereGeometry(p[2] * 0.23, 8, 6), M.leaf1);
      can1.position.set(-p[2] * 0.25, 1.7, p[2] * 0.22);
      can1.scale.y = 0.85;
      var can2 = new THREE.Mesh(new THREE.SphereGeometry(p[2] * 0.18, 8, 6), M.leaf2);
      can2.position.set(p[2] * 0.3, 1.35, -p[2] * 0.28);
      var tr2 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 1.0, 6), M.bark);
      tr2.position.set(p[2] * 0.3, 0.72, -p[2] * 0.28);
      g.add(base, sand, grass, hill, tr1, can1, can2, tr2);
      g.position.set(p[0], 0, p[1]);
      root.add(g);
    });

    // 云
    var clouds = [];
    for (var ci = 0; ci < 7; ci++) {
      var cg = new THREE.Group();
      var parts = [[0, 0, 0.9], [0.75, 0.1, 0.62], [-0.68, 0.06, 0.55], [0.25, 0.28, 0.5]];
      parts.forEach(function (p) {
        var b = new THREE.Mesh(new THREE.SphereGeometry(p[2], 10, 8), cloudMat);
        b.position.set(p[0], p[1], 0);
        b.scale.set(1.35, 0.7, 1);
        cg.add(b);
      });
      var ang = (ci / 7) * Math.PI * 2 + rndD() * 0.5;
      var rad = 27 + rndD() * 20;
      cg.position.set(Math.cos(ang) * rad, 8.8 + rndD() * 4.6, Math.sin(ang) * rad);
      cg.scale.setScalar(1.15 + rndD() * 0.9);
      root.add(cg);
      clouds.push({ g: cg, ang: ang, rad: rad, speed: 0.008 + rndD() * 0.01, y: cg.position.y });
    }
    // 贴着海平线的低云（远景层次）
    for (var hci = 0; hci < 5; hci++) {
      var hcg = new THREE.Group();
      [[0, 0, 1.5], [1.2, 0.12, 1.0], [-1.1, 0.08, 0.9], [0.4, 0.3, 0.75]].forEach(function (p) {
        var b = new THREE.Mesh(new THREE.SphereGeometry(p[2], 10, 8), cloudMat);
        b.position.set(p[0], p[1], 0);
        b.scale.set(1.4, 0.65, 1);
        hcg.add(b);
      });
      var ha = (hci / 5) * Math.PI * 2 + 0.9;
      var hr = 52 + (hci % 3) * 8;
      hcg.position.set(Math.cos(ha) * hr, 4.6 + (hci % 2) * 1.6, Math.sin(ha) * hr);
      hcg.scale.setScalar(1.8 + (hci % 3) * 0.5);
      root.add(hcg);
      clouds.push({ g: hcg, ang: ha, rad: hr, speed: 0.004 + (hci % 3) * 0.001, y: hcg.position.y });
    }

    // 远处的海鸥（白色小 V，绕岛飞）
    (function makeBirds() {
      var wingB = new THREE.BoxGeometry(0.62, 0.025, 0.2);
      track(wingB);
      var bodyB = new THREE.SphereGeometry(0.07, 6, 5);
      track(bodyB);
      for (var k = 0; k < 3; k++) {
        var b = new THREE.Group();
        var bd = new THREE.Mesh(bodyB, M.cloud);
        bd.scale.set(0.8, 0.7, 2.2);
        b.add(bd);
        var wl = new THREE.Group();
        var wr = new THREE.Group();
        var wm = new THREE.Mesh(wingB, M.cloud);
        wm.position.x = 0.31;
        var wm2 = new THREE.Mesh(wingB, M.cloud);
        wm2.position.x = -0.31;
        wl.add(wm);
        wr.add(wm2);
        b.add(wl, wr);
        root.add(b);
        birds.push({
          g: b, wl: wl, wr: wr,
          rad: 13 + k * 5 + seedBase,
          height: 7.5 + k * 1.6,
          ang: k * 2.1 + seedBase,
          speed: 0.16 + k * 0.035,
          flap: 5 + k
        });
      }
    })();

    // ---- 树 ----
    function makeTree(t, index) {
      var gy = heightAt(t.x, t.z);
      var group = new THREE.Group();
      var scale = 0.92 + ((index * 37) % 10) * 0.02;
      var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.115 * scale, 0.2 * scale, 1.22 * scale, 10), M.bark);
      trunk.position.y = 0.61 * scale;
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      group.add(trunk);
      var blobs = [
        [0, 1.56, 0, 0.64, M.leaf1],
        [0.42, 1.33, 0.14, 0.5, M.leaf2],
        [-0.4, 1.37, -0.08, 0.52, M.leaf3],
        [0.06, 2.02, -0.05, 0.47, M.leaf1],
        [-0.2, 1.22, 0.4, 0.44, M.leaf2],
        [0.3, 1.64, -0.4, 0.42, M.leaf3]
      ];
      var foliage = [];
      blobs.forEach(function (b) {
        var m = new THREE.Mesh(new THREE.SphereGeometry(b[3] * scale, 10, 8), b[4]);
        m.position.set(b[0] * scale, b[1] * scale, b[2] * scale);
        m.userData.bx = b[0] * scale;
        m.userData.by = b[1] * scale;
        m.userData.bz = b[2] * scale;
        m.castShadow = true;
        group.add(m);
        foliage.push(m);
      });
      // 两颗小果子
      var f1 = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), M.fruit);
      f1.position.set(0.48 * scale, 1.34 * scale, 0.36 * scale);
      var f2 = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 6), M.fruit);
      f2.position.set(-0.44 * scale, 1.4 * scale, 0.3 * scale);
      group.add(f1, f2);
      group.position.set(t.x, gy, t.z);
      group.rotation.y = index * 1.3;
      root.add(group);
      var rec = {
        kind: 'tree', x: t.x, z: t.z, groundY: gy, hp: 2, maxHp: 2,
        group: group, alive: true, shake: 0, fall: 0, index: index, foliage: foliage,
        duang: { p: 0, v: 0 }
      };
      trunk.userData.ref = rec;
      foliage.forEach(function (f) { f.userData.ref = rec; });
      pickList.push(trunk);
      foliage.forEach(function (f) { pickList.push(f); });
      trees.push(rec);
      return rec;
    }
    level.trees.forEach(makeTree);

    // ---- 斧子 ----
    var axeGroup = new THREE.Group();
    var handleMat = track(new THREE.MeshLambertMaterial({ color: 0x8d5a34 }));
    var headMat = track(new THREE.MeshLambertMaterial({ color: 0xd7dee8 }));
    var edgeMat = track(new THREE.MeshLambertMaterial({ color: 0xfff8ef }));
    var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.5, 8), handleMat);
    handle.castShadow = true;
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.09, 0.05), headMat);
    head.position.y = 0.21;
    head.castShadow = true;
    var blade = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.16, 4), edgeMat);
    blade.rotation.z = Math.PI / 2;
    blade.position.set(0.15, 0.21, 0);
    blade.castShadow = true;
    axeGroup.add(handle, head, blade);
    var axeRec = { kind: 'axe' };
    axeGroup.traverse(function (o) {
      if (o.isMesh) {
        o.userData.ref = axeRec;
        pickList.push(o);
      }
    });
    var axeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.4, 28),
      track(new THREE.MeshBasicMaterial({ color: 0xfff0b8, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }))
    );
    axeRing.rotation.x = -Math.PI / 2;
    axeRing.userData.ref = axeRec;
    pickList.push(axeRing);
    var axeBaseY = heightAt(level.axe.x, level.axe.z);
    var axeState = { x: level.axe.x, z: level.axe.z, groundY: axeBaseY, held: false };

    function placeAxeFree() {
      axeState.held = false;
      if (axeGroup.parent) axeGroup.parent.remove(axeGroup);
      root.add(axeGroup);
      axeGroup.scale.setScalar(1.15);
      axeGroup.rotation.set(0.12, 0.5, Math.PI / 2);
      axeGroup.position.set(axeState.x, axeState.groundY + 0.12, axeState.z);
      axeRing.visible = true;
      setAxePickable(true);
    }
    function setAxePickable(on) {
      axeGroup.traverse(function (o) {
        if (!o.isMesh) return;
        var idx = pickList.indexOf(o);
        if (on && idx < 0) pickList.push(o);
        if (!on && idx >= 0) pickList.splice(idx, 1);
      });
      var ridx = pickList.indexOf(axeRing);
      if (!on && ridx >= 0) pickList.splice(ridx, 1);
    }
    function layAxeAt(x, z) {
      var h = heightAt(x, z);
      if (h < 0) {
        // 落水的话放回原位
        x = level.axe.x;
        z = level.axe.z;
        h = axeBaseY;
      }
      axeState.x = x;
      axeState.z = z;
      axeState.groundY = h;
      placeAxeFree();
      duangKick(axeDuang, DUANG_AMP.axe);
    }

    // ---- 星星 ----
    var starMat = track(new THREE.MeshLambertMaterial({ color: 0xffd24a, emissive: 0x8a5a00, flatShading: true }));
    var starHaloMat = track(new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.35, depthWrite: false }));
    level.stars.forEach(function (s, i) {
      var gy = heightAt(s.x, s.z);
      var baseY = s.y && s.y > 0 ? s.y : (gy >= 0 ? gy + 0.8 : 0.8);
      var group = new THREE.Group();
      var starMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), starMat);
      starMesh.scale.set(1, 1.4, 1);
      starMesh.castShadow = true;
      var halo = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.5, 20), starHaloMat);
      halo.rotation.x = -Math.PI / 2;
      group.add(starMesh, halo);
      group.position.set(s.x, baseY + 0.3, s.z);
      root.add(group);
      stars.push({ kind: 'star', x: s.x, z: s.z, baseY: baseY + 0.3, group: group, mesh: starMesh, halo: halo, phase: i * 1.9, taken: false });
    });

    // ---- 营地 ----
    var camp = { x: level.camp.x, z: level.camp.z, groundY: heightAt(level.camp.x, level.camp.z) };
    var campGroup = new THREE.Group();
    campGroup.position.set(camp.x, camp.groundY, camp.z);
    root.add(campGroup);
    var padRec = { kind: 'pad', x: camp.x, z: camp.z };
    var padMat = track(new THREE.MeshLambertMaterial({ color: 0xe8c995 }));
    var pad = new THREE.Mesh(new THREE.CircleGeometry(1.25, 32), padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.025;
    pad.receiveShadow = true;
    pad.userData.ref = padRec;
    campGroup.add(pad);
    pickList.push(pad);
    var padRingMat = track(new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
    var padRing = new THREE.Mesh(new THREE.RingGeometry(1.12, 1.36, 32), padRingMat);
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.y = 0.035;
    campGroup.add(padRing);
    // 四根木桩 + 木牌 + 小木堆
    var postMat = track(new THREE.MeshLambertMaterial({ color: 0xc4956a }));
    [[-0.85, -0.5], [0.85, -0.5], [-0.85, 0.55], [0.85, 0.55]].forEach(function (p) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.5, 8), postMat);
      post.position.set(p[0], 0.25, p[1]);
      post.castShadow = true;
      post.userData.ref = padRec;
      campGroup.add(post);
      pickList.push(post);
    });
    var signPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.95, 8), postMat);
    signPole.position.set(-1.55, 0.47, 0.9);
    signPole.castShadow = true;
    signPole.userData.ref = padRec;
    var signBoard = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.06), track(new THREE.MeshLambertMaterial({ color: 0xd9a86a })));
    signBoard.position.set(-1.55, 0.88, 0.9);
    signBoard.rotation.y = 0.45;
    signBoard.castShadow = true;
    signBoard.userData.ref = padRec;
    campGroup.add(signPole, signBoard);
    pickList.push(signPole, signBoard);
    var campWoodMat = track(new THREE.MeshLambertMaterial({ color: 0xa97445 }));
    [[0.5, 0.55, 0.3], [0.72, 0.42, -0.4], [0.42, 0.3, 1.0]].forEach(function (p) {
      var logm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.42, 8), campWoodMat);
      logm.rotation.z = Math.PI / 2;
      logm.rotation.y = p[2];
      logm.position.set(p[0], 0.09, p[1]);
      logm.castShadow = true;
      campGroup.add(logm);
    });
    // 营地小提灯（纯装饰，不参与拾取）
    var lanternHaloMat = track(new THREE.MeshBasicMaterial({ color: 0xffcf7a, transparent: true, opacity: 0.32, depthWrite: false }));
    var lampMat2 = track(new THREE.MeshBasicMaterial({ color: 0xffe9b0 }));
    (function makeLantern() {
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.55, 7), postMat);
      pole.position.set(1.32, 0.77, -0.95);
      pole.castShadow = true;
      var arm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.05), postMat);
      arm.position.set(1.08, 1.52, -0.95);
      arm.castShadow = true;
      var cap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.09, 6), M.woodDark);
      cap.position.set(0.86, 1.47, -0.95);
      var lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.16, 8), lampMat2);
      lamp.position.set(0.86, 1.34, -0.95);
      var halo = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), lanternHaloMat);
      halo.position.set(0.86, 1.34, -0.95);
      campGroup.add(pole, arm, cap, lamp, halo);
    })();

    // ---- 装饰（花 / 草 / 石头 / 灌木 / 贝壳 / 栈道 / 路牌 / 摇摇马）----
    var rnd = mulberry32(seedBase * 7919 + 13);
    var reserved = [];
    var terrainArea = 0;
    level.terrain.forEach(function (d) { terrainArea += d.r * d.r; });
    var areaK = Math.max(1, terrainArea / 74);
    function landmarkPts() {
      var pts = [level.camp, level.axe, level.spawn, camp].concat(level.trees, level.stars, reserved);
      if (level.house) pts.push(level.house);
      return pts;
    }
    function isFree(x, z, need) {
      var pts = landmarkPts();
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i];
        var d = Math.hypot(x - p.x, z - p.z);
        var min = need;
        if (p === level.camp || p === camp) min = Math.max(need, 2.15);
        if (level.house && p === level.house) min = Math.max(need, 3.0);
        if (d < min) return false;
      }
      return true;
    }
    function scatter(count, fn, minEdge, avoidDist) {
      var placed = 0;
      var tries = 0;
      while (placed < count && tries < count * 30) {
        tries++;
        var d = level.terrain[Math.floor(rnd() * level.terrain.length)];
        var ang = rnd() * Math.PI * 2;
        var rr = Math.sqrt(rnd()) * d.r * 0.9;
        var x = d.x + Math.cos(ang) * rr;
        var z = d.z + Math.sin(ang) * rr;
        if (rr > d.r - minEdge) continue;
        if (heightAt(x, z) !== d.y) continue;
        var ok = true;
        var pts = landmarkPts();
        for (var i = 0; i < pts.length; i++) {
          var avoid = avoidDist || 1.1;
          if (pts[i] === level.camp || pts[i] === camp) avoid = 1.9;
          if (level.house && pts[i] === level.house) avoid = Math.max(avoid, 3.0);
          if (reserved.indexOf(pts[i]) >= 0) avoid = Math.max(avoid, 1.4);
          if (Math.hypot(x - pts[i].x, z - pts[i].z) < avoid) { ok = false; break; }
        }
        if (!ok) continue;
        fn(x, d.y, z);
        placed++;
      }
    }

    // 木栈道：从主岛安静的岸边伸进海里（纯装饰）
    (function makeBoardwalk() {
      var main = level.terrain[0];
      var pts = [level.camp, level.axe, level.spawn].concat(level.trees, level.stars, reserved);
      if (level.house) pts.push(level.house);
      var best = 0;
      var bestD = -1;
      for (var k = 0; k < 48; k++) {
        var a = (k / 48) * Math.PI * 2;
        var px = main.x + Math.cos(a) * (main.r + 1.6);
        var pz = main.z + Math.sin(a) * (main.r + 1.6);
        var md = 1e9;
        for (var i = 0; i < pts.length; i++) md = Math.min(md, Math.hypot(px - pts[i].x, pz - pts[i].z));
        if (md > bestD) { bestD = md; best = a; }
      }
      var dirx = Math.cos(best);
      var dirz = Math.sin(best);
      var g = new THREE.Group();
      var start = main.r - 1.6;
      var end = main.r + 2.5;
      var n = 0;
      for (var dd = start; dd <= end; dd += 0.36, n++) {
        var plank = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.07, 0.35), n % 3 === 0 ? M.woodDark : M.wood);
        plank.position.set((rnd() - 0.5) * 0.06, main.y + 0.05 + Math.sin(n * 1.3) * 0.012, dd);
        plank.rotation.y = (rnd() - 0.5) * 0.07;
        plank.castShadow = true;
        plank.receiveShadow = true;
        g.add(plank);
      }
      [-0.36, 0.36].forEach(function (sx) {
        var beam = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, end - start + 0.3), M.woodDark);
        beam.position.set(sx, main.y, (start + end) / 2);
        beam.castShadow = true;
        g.add(beam);
      });
      [[-0.4, end - 0.35], [0.4, end - 0.35], [-0.4, main.r + 0.9], [0.4, main.r + 0.9]].forEach(function (p) {
        var post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.3, 7), M.woodDark);
        post.position.set(p[0], main.y - 0.32, p[1]);
        post.castShadow = true;
        g.add(post);
      });
      g.position.set(main.x, 0, main.z);
      g.rotation.y = Math.atan2(dirx, dirz);
      root.add(g);
      reserved.push({ x: main.x + dirx * (main.r - 1.0), z: main.z + dirz * (main.r - 1.0) });

      // 栈桥边拴着的小木船（随波轻晃）
      var boat = new THREE.Group();
      var hull = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.24, 1.5), M.boatRed);
      hull.position.y = 0.1;
      hull.castShadow = true;
      var inside = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 1.2), M.wood);
      inside.position.y = 0.225;
      boat.add(hull, inside);
      [-0.31, 0.31].forEach(function (rx) {
        var rim = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 1.56), M.boatWhite);
        rim.position.set(rx, 0.22, 0);
        rim.castShadow = true;
        boat.add(rim);
      });
      [0.78, -0.78].forEach(function (ez) {
        var endP = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.24, 0.44), M.boatRed);
        endP.position.set(0, 0.1, ez);
        endP.rotation.y = Math.PI / 4;
        endP.castShadow = true;
        boat.add(endP);
      });
      var seat = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.2), M.woodDark);
      seat.position.set(0, 0.26, 0.12);
      boat.add(seat);
      var oar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.5, 6), M.wood);
      oar.rotation.x = Math.PI / 2;
      oar.rotation.z = 0.25;
      oar.position.set(0.1, 0.32, 0.05);
      boat.add(oar);
      var paddle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.26), M.woodDark);
      paddle.position.set(0.0, 0.33, 0.72);
      paddle.rotation.y = 0.1;
      boat.add(paddle);
      var bx = main.x + dirx * (end + 0.95) - dirz * 1.2;
      var bz = main.z + dirz * (end + 0.95) + dirx * 1.2;
      boat.position.set(bx, -0.14, bz);
      boat.rotation.y = Math.atan2(dirx, dirz) + 0.2;
      root.add(boat);
      boats.push({ g: boat, baseY: -0.14, phase: best * 3.1 });
      // 看海的位置：栈桥尽头
      pierSeat = {
        x: main.x + dirx * (end - 0.5),
        z: main.z + dirz * (end - 0.5),
        y: main.y + 0.09,
        yaw: Math.atan2(dirx, dirz),
        dirx: dirx,
        dirz: dirz
      };
    })();

    // 贝壳：撒在沙滩环上
    level.terrain.forEach(function (d) {
      if (d.cliff) return;
      var count = Math.max(6, Math.round(d.r * 1.2));
      for (var i = 0; i < count; i++) {
        var ang = rnd() * Math.PI * 2;
        var rr = d.r + 0.16 + rnd() * 0.44;
        var shell = new THREE.Mesh(
          new THREE.SphereGeometry(0.085 + rnd() * 0.045, 8, 6),
          rnd() < 0.5 ? M.shell : M.shellPink
        );
        shell.position.set(d.x + Math.cos(ang) * rr, d.y + 0.02, d.z + Math.sin(ang) * rr);
        shell.scale.set(1, 0.42, 1.18);
        shell.rotation.y = rnd() * Math.PI * 2;
        shell.receiveShadow = true;
        root.add(shell);
      }
    });

    // 歪路牌 / 摇摇马：营地旁边的小摆设（不进拾取表）
    function placeAroundCamp(makeFn, preferAngle, dist, need) {
      var base = Math.atan2(level.spawn.x - level.camp.x, level.spawn.z - level.camp.z);
      for (var k = 0; k < 10; k++) {
        var a = base + preferAngle + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
        var x = level.camp.x + Math.sin(a) * dist;
        var z = level.camp.z + Math.cos(a) * dist;
        if (heightAt(x, z) !== heightAt(level.camp.x, level.camp.z)) continue;
        if (!isFree(x, z, need)) continue;
        var g = makeFn(x, heightAt(x, z), z);
        root.add(g);
        reserved.push({ x: x, z: z });
        return g;
      }
      return null;
    }
    function makeLeaningSign(x, y, z) {
      var g = new THREE.Group();
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.25, 7), M.woodDark);
      pole.position.y = 0.62;
      pole.rotation.z = 0.16;
      pole.rotation.x = -0.05;
      pole.castShadow = true;
      g.add(pole);
      var board1 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.2, 0.055), M.wood);
      board1.position.set(0.16, 1.06, 0.02);
      board1.rotation.z = -0.14;
      board1.rotation.y = 0.25;
      board1.castShadow = true;
      g.add(board1);
      var board2 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.18, 0.05), M.wood);
      board2.position.set(0.05, 0.78, 0.05);
      board2.rotation.z = 0.1;
      board2.rotation.y = -0.2;
      board2.castShadow = true;
      g.add(board2);
      var tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.16, 4), M.woodDark);
      tip.rotation.z = -Math.PI / 2;
      tip.position.set(0.52, 1.14, 0.1);
      tip.scale.z = 0.35;
      tip.castShadow = true;
      g.add(tip);
      g.position.set(x, y, z);
      g.rotation.y = Math.atan2(level.spawn.x - x, level.spawn.z - z);
      return g;
    }
    // 神奇果（duang 果）：吃了走路会一duang一duang（开关道具）
    function makeDuangFruit(x, y, z) {
      var g = new THREE.Group();
      var magicMat = track(new THREE.MeshLambertMaterial({ color: 0xb98cff, emissive: 0x6b3fd6, emissiveIntensity: 0.55 }));
      var magicLight = track(new THREE.MeshLambertMaterial({ color: 0xfff0ff, emissive: 0xd9b8ff, emissiveIntensity: 0.6 }));
      var leafMat = track(new THREE.MeshLambertMaterial({ color: 0x6fcf73 }));
      var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.34, 6), M.woodDark);
      stem.position.y = 0.17;
      stem.castShadow = true;
      g.add(stem);
      var bobG = new THREE.Group();
      bobG.position.y = 0.52;
      var berry = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), magicMat);
      berry.castShadow = true;
      bobG.add(berry);
      var shine = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), magicLight);
      shine.position.set(0.07, 0.08, 0.12);
      bobG.add(shine);
      var leaf = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.18, 5), leafMat);
      leaf.position.set(0.07, 0.24, -0.02);
      leaf.rotation.z = -0.7;
      leaf.rotation.x = 0.2;
      bobG.add(leaf);
      g.add(bobG);
      duangBob = bobG;
      duangBerry = berry;
      var glowTex = track(SF.makeGlowTexture());
      var glow = new THREE.Mesh(
        new THREE.PlaneGeometry(2.0, 2.0),
        track(new THREE.MeshBasicMaterial({
          map: glowTex, color: 0xc9a2ff, transparent: true, opacity: 0.4,
          depthWrite: false, blending: THREE.AdditiveBlending
        }))
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.05;
      g.add(glow);
      duangGlow = glow;
      duangSparkles = [];
      for (var i = 0; i < 3; i++) {
        var sp = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), track(new THREE.MeshBasicMaterial({ color: 0xffe9ff })));
        sp.userData.a = (i / 3) * Math.PI * 2;
        g.add(sp);
        duangSparkles.push(sp);
      }
      g.position.set(x, y, z);
      return g;
    }
    function makeRockingHorse(x, y, z) {
      var g = new THREE.Group();
      var rk = 0.62;
      var arc = 1.55;
      var rockGeo = new THREE.TorusGeometry(rk, 0.04, 6, 18, arc);
      [-0.17, 0.17].forEach(function (zz) {
        var r = new THREE.Mesh(rockGeo, M.toyRed);
        r.rotation.z = -Math.PI / 2 - arc / 2;
        r.position.set(0, rk + 0.045, zz);
        r.castShadow = true;
        g.add(r);
      });
      [[-0.27, -0.17, -0.1], [-0.27, 0.17, -0.1], [0.27, -0.17, 0.1], [0.27, 0.17, 0.1]].forEach(function (p) {
        var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.85, 6), M.toyCream);
        leg.position.set(p[0], 0.56, p[1]);
        leg.rotation.z = p[2];
        leg.castShadow = true;
        g.add(leg);
      });
      var body = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), M.toyCream);
      body.scale.set(1.45, 0.82, 0.82);
      body.position.set(0, 0.95, 0);
      body.castShadow = true;
      g.add(body);
      var saddle = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.36), M.toyRed);
      saddle.position.set(-0.03, 1.17, 0);
      saddle.castShadow = true;
      g.add(saddle);
      var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.42, 8), M.toyCream);
      neck.position.set(0.38, 1.2, 0);
      neck.rotation.z = -0.5;
      neck.castShadow = true;
      g.add(neck);
      var head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), M.toyCream);
      head.scale.set(1.25, 0.9, 0.8);
      head.position.set(0.56, 1.4, 0);
      head.castShadow = true;
      g.add(head);
      var mane = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 5), M.toyBlue);
      mane.position.set(0.36, 1.46, 0);
      mane.rotation.z = -0.55;
      g.add(mane);
      [-0.08, 0.08].forEach(function (ez) {
        var ear = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.13, 4), M.toyCream);
        ear.position.set(0.53, 1.58, ez);
        g.add(ear);
        var eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 5), M.toyDark);
        eye.position.set(0.66, 1.45, ez * 0.9);
        g.add(eye);
      });
      var tail = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.26, 5), M.toyBlue);
      tail.position.set(-0.42, 0.98, 0);
      tail.rotation.z = 1.05;
      g.add(tail);
      g.position.set(x, y, z);
      g.rotation.y = rnd() * Math.PI * 2;
      return g;
    }
    function makeCat(x, y, z) {
      var g = new THREE.Group();
      // 身子（坐姿）
      var body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), M.catFur);
      body.scale.set(0.82, 1.12, 0.9);
      body.position.set(0, 0.27, -0.02);
      body.castShadow = true;
      g.add(body);
      var chest = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), M.catCream);
      chest.scale.set(0.8, 1.1, 0.6);
      chest.position.set(0, 0.3, 0.16);
      g.add(chest);
      // 前爪
      [-0.09, 0.09].forEach(function (px) {
        var paw = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), M.catCream);
        paw.scale.set(0.9, 0.6, 1.3);
        paw.position.set(px, 0.04, 0.22);
        g.add(paw);
      });
      // 头
      var head = new THREE.Group();
      head.position.set(0, 0.56, 0.04);
      var skull = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), M.catFur);
      skull.castShadow = true;
      head.add(skull);
      var muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), M.catCream);
      muzzle.scale.set(1.25, 0.8, 0.8);
      muzzle.position.set(0, -0.045, 0.13);
      head.add(muzzle);
      var nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 5), M.catPink);
      nose.position.set(0, -0.025, 0.19);
      head.add(nose);
      [-1, 1].forEach(function (side) {
        var ear = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.13, 4), M.catFur);
        ear.position.set(side * 0.1, 0.15, 0);
        ear.rotation.z = side * -0.22;
        head.add(ear);
        var inner = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.08, 4), M.catPink);
        inner.position.set(side * 0.1, 0.14, 0.025);
        inner.rotation.z = side * -0.22;
        head.add(inner);
        var eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 5), M.toyDark);
        eye.scale.set(0.8, 1.1, 0.5);
        eye.position.set(side * 0.068, 0.03, 0.152);
        head.add(eye);
      });
      g.add(head);
      catHead = head;
      // 尾巴（会摆）
      var tail = new THREE.Group();
      tail.position.set(0.08, 0.12, -0.2);
      for (var i = 0; i < 3; i++) {
        var seg = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 6), i === 2 ? M.catCream : M.catFur);
        seg.position.set(0.06 * i, 0.1 + 0.09 * i, -0.12 - 0.1 * i);
        tail.add(seg);
      }
      g.add(tail);
      catTail = tail;
      g.position.set(x, y, z);
      g.scale.setScalar(0.78);
      g.rotation.y = Math.atan2(level.camp.x - x, level.camp.z - z) + (rnd() - 0.5) * 0.5;
      catGroup = g;
      catPos = { x: x, z: z, y: y };
      return g;
    }
    function makeCampfire(x, y, z) {
      var g = new THREE.Group();
      for (var i = 0; i < 7; i++) {
        var a = (i / 7) * Math.PI * 2;
        var st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.085 + (i % 3) * 0.018, 0), i % 2 ? M.stone : M.stoneDark);
        st.position.set(Math.cos(a) * 0.33, 0.05, Math.sin(a) * 0.33);
        st.rotation.set(i, i * 2, 0);
        st.castShadow = true;
        g.add(st);
      }
      for (var k = 0; k < 3; k++) {
        var lg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.5, 6), M.woodDark);
        lg.rotation.z = Math.PI / 2;
        lg.rotation.y = k * 1.05;
        lg.position.y = 0.08;
        g.add(lg);
      }
      var flameMat1 = track(new THREE.MeshBasicMaterial({ color: 0xff8a3c, transparent: true, opacity: 0.92 }));
      var flameMat2 = track(new THREE.MeshBasicMaterial({ color: 0xffc44d, transparent: true, opacity: 0.95 }));
      var flameMat3 = track(new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.95 }));
      var f1 = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 7), flameMat1);
      f1.position.y = 0.3;
      var f2 = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.32, 6), flameMat2);
      f2.position.y = 0.32;
      var f3 = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 5), flameMat3);
      f3.position.y = 0.34;
      g.add(f1, f2, f3);
      var glowTex = track(SF.makeGlowTexture());
      var glow = new THREE.Mesh(
        new THREE.PlaneGeometry(2.4, 2.4),
        track(new THREE.MeshBasicMaterial({
          map: glowTex, color: 0xffb060, transparent: true, opacity: 0.4,
          depthWrite: false, blending: THREE.AdditiveBlending
        }))
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.04;
      g.add(glow);
      g.position.set(x, y, z);
      root.add(g);
      campfire = { g: g, f1: f1, f2: f2, f3: f3, glow: glow, phase: rnd() * 6 };
      campfirePos = { x: x, z: z, y: y };
      return g;
    }
    var sign = placeAroundCamp(makeLeaningSign, Math.PI * 0.55, 2.6, 0.8);
    if (sign) {
      signGroup = sign;
      signPos = { x: sign.position.x, z: sign.position.z };
    }
    var horse = placeAroundCamp(makeRockingHorse, -Math.PI * 0.55, 2.7, 0.9);
    if (horse) {
      horseGroup = horse;
      horsePos = { x: horse.position.x, z: horse.position.z, y: horse.position.y };
    }
    placeAroundCamp(makeCat, Math.PI * 0.95, 2.3, 0.7);
    placeAroundCamp(makeCampfire, -Math.PI * 1.35, 2.9, 0.9);
    if (level.duang) {
      var dfx = level.duang.x, dfz = level.duang.z;
      var dfy = heightAt(dfx, dfz);
      if (dfy >= 0) {
        duangGroup = makeDuangFruit(dfx, dfy, dfz);
        root.add(duangGroup);
        duangPos = { x: dfx, z: dfz, y: dfy };
        reserved.push({ x: dfx, z: dfz });
      }
    }

    // 踏脚石：从出生点通向斧子的小径（纯装饰）
    (function makeStones() {
      var ax = level.spawn.x, az = level.spawn.z;
      var dx = level.axe.x - ax, dz = level.axe.z - az;
      var len = Math.hypot(dx, dz) || 1;
      var px = -dz / len, pz = dx / len;
      var count = Math.max(3, Math.round(len / 0.85));
      for (var i = 1; i < count; i++) {
        var t = i / count;
        var wob = Math.sin(t * 7.0 + seedBase * 1.7) * 0.35;
        var sx = ax + dx * t + px * wob;
        var sz = az + dz * t + pz * wob;
        if (heightAt(sx, sz) < 0) continue;
        var st = new THREE.Mesh(
          new THREE.CylinderGeometry(0.17 + rnd() * 0.08, 0.22 + rnd() * 0.06, 0.035, 7),
          rnd() < 0.5 ? M.stepCream : M.stone
        );
        st.position.set(sx, heightAt(sx, sz) + 0.033, sz);
        st.rotation.y = rnd() * Math.PI;
        st.receiveShadow = true;
        root.add(st);
        reserved.push({ x: sx, z: sz });
      }
    })();

    // 树根边的小蘑菇（纯装饰）
    (function makeMushrooms() {
      var stemGeo = new THREE.CylinderGeometry(0.035, 0.052, 0.18, 6);
      var capGeo = new THREE.SphereGeometry(0.11, 8, 6);
      track(stemGeo);
      track(capGeo);
      var dotGeo = new THREE.SphereGeometry(0.026, 5, 4);
      track(dotGeo);
      level.trees.forEach(function (tr) {
        var placed = 0;
        for (var k = 0; k < 10 && placed < 3; k++) {
          var a = rnd() * Math.PI * 2;
          var rr = 1.0 + rnd() * 0.9;
          var mx = tr.x + Math.cos(a) * rr;
          var mz = tr.z + Math.sin(a) * rr;
          if (heightAt(mx, mz) !== 0) continue;
          if (level.house && Math.hypot(mx - level.house.x, mz - level.house.z) < 2.8) continue;
          var g = new THREE.Group();
          var stem = new THREE.Mesh(stemGeo, M.shell);
          stem.position.y = 0.09;
          var cap = new THREE.Mesh(capGeo, M.toyRed);
          cap.position.y = 0.2;
          cap.scale.y = 0.62;
          cap.castShadow = true;
          g.add(stem, cap);
          [[0.04, 0.235, 0.055], [-0.05, 0.225, 0.04], [0.01, 0.25, -0.065]].forEach(function (dp) {
            var dot = new THREE.Mesh(dotGeo, M.shell);
            dot.position.set(dp[0], dp[1], dp[2]);
            g.add(dot);
          });
          var gs = 0.75 + rnd() * 0.7;
          g.scale.setScalar(gs);
          g.position.set(mx, heightAt(mx, mz) + 0.01, mz);
          root.add(g);
          reserved.push({ x: mx, z: mz });
          mushrooms.push({ g: g, x: mx, z: mz, y: heightAt(mx, mz) + 0.01, base: gs, cool: 0, bump: 0, duang: { p: 0, v: 0 } });
          placed++;
        }
      });
    })();

    var flowerMats = [
      track(new THREE.MeshLambertMaterial({ color: 0xff8fa3 })),
      track(new THREE.MeshLambertMaterial({ color: 0xffd257 })),
      track(new THREE.MeshLambertMaterial({ color: 0xffffff })),
      track(new THREE.MeshLambertMaterial({ color: 0xb18cff }))
    ];
    var stemMat = track(new THREE.MeshLambertMaterial({ color: 0x4f9f4a }));
    scatter(Math.round(24 * areaK), function (x, y, z) {
      var g = new THREE.Group();
      var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.16, 5), stemMat);
      stem.position.y = 0.08;
      var headF = new THREE.Mesh(new THREE.SphereGeometry(0.055, 7, 6), flowerMats[Math.floor(rnd() * flowerMats.length)]);
      headF.position.y = 0.18;
      headF.scale.set(1, 0.75, 1);
      g.add(stem, headF);
      g.position.set(x, y + 0.01, z);
      g.scale.setScalar(0.8 + rnd() * 0.6);
      root.add(g);
      sway.push({ obj: g, x: x, y: y, z: z, baseScale: g.scale.x, duang: { p: 0, v: 0 }, cool: 0, phase: rnd() * 6.283, amp: 0.06 + rnd() * 0.05, speed: 1.1 + rnd() * 0.7 });
    }, 0.7, 0.8);
    scatter(Math.round(12 * areaK), function (x, y, z) {
      var rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13 + rnd() * 0.16, 0), rnd() < 0.5 ? M.stone : M.stoneDark);
      rock.position.set(x, y + 0.07, z);
      rock.rotation.set(rnd() * 2, rnd() * 2, rnd());
      rock.scale.y = 0.7;
      rock.castShadow = true;
      root.add(rock);
    }, 0.8, 1.0);
    scatter(Math.round(8 * areaK), function (x, y, z) {
      var g = new THREE.Group();
      for (var i = 0; i < 3; i++) {
        var b = new THREE.Mesh(new THREE.SphereGeometry(0.24 + rnd() * 0.12, 8, 6), M.bush);
        b.position.set((rnd() - 0.5) * 0.35, 0.16 + rnd() * 0.08, (rnd() - 0.5) * 0.35);
        b.scale.y = 0.8;
        b.castShadow = true;
        g.add(b);
      }
      g.position.set(x, y, z);
      root.add(g);
      sway.push({ obj: g, x: x, y: y, z: z, baseScale: 1, duang: { p: 0, v: 0 }, cool: 0, phase: rnd() * 6.283, amp: 0.025 + rnd() * 0.02, speed: 0.9 + rnd() * 0.5 });
    }, 1.0, 1.3);
    // 草丛（三片小叶）
    scatter(Math.round(22 * areaK), function (x, y, z) {
      for (var i = 0; i < 3; i++) {
        var blade = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.2, 4), M.leaf3);
        blade.position.set(x + (rnd() - 0.5) * 0.12, y + 0.1, z + (rnd() - 0.5) * 0.12);
        blade.rotation.z = (rnd() - 0.5) * 0.5;
        root.add(blade);
        sway.push({ obj: blade, x: blade.position.x, y: blade.position.y, z: blade.position.z, baseScale: 1, duang: { p: 0, v: 0 }, cool: 0, baseRotZ: blade.rotation.z, phase: rnd() * 6.283, amp: 0.06 + rnd() * 0.08, speed: 1.3 + rnd() * 0.9 });
      }
    }, 0.4, 0.5);

    // 沙滩上的小海星（纯装饰）
    var starfishArmGeo = new THREE.ConeGeometry(0.05, 0.2, 4);
    starfishArmGeo.rotateZ(-Math.PI / 2);
    starfishArmGeo.translate(0.1, 0, 0);
    starfishArmGeo.scale(1, 0.45, 1);
    track(starfishArmGeo);
    var starfishMats = [
      track(new THREE.MeshLambertMaterial({ color: 0xff9a6b, flatShading: true })),
      track(new THREE.MeshLambertMaterial({ color: 0xffb3a0, flatShading: true }))
    ];
    level.terrain.forEach(function (d) {
      if (d.cliff) return;
      var n = Math.max(2, Math.round(d.r * 0.35));
      for (var i = 0; i < n; i++) {
        var ang = rnd() * Math.PI * 2;
        var rr = d.r + 0.2 + rnd() * 0.38;
        var g = new THREE.Group();
        var mat = starfishMats[rnd() < 0.5 ? 0 : 1];
        for (var k = 0; k < 5; k++) {
          var arm = new THREE.Mesh(starfishArmGeo, mat);
          arm.rotation.y = -(k / 5) * Math.PI * 2 + rnd() * 0.2;
          g.add(arm);
        }
        g.position.set(d.x + Math.cos(ang) * rr, d.y + 0.02, d.z + Math.sin(ang) * rr);
        g.rotation.y = rnd() * Math.PI * 2;
        root.add(g);
      }
    });

    // 蝴蝶：花丛边绕圈飞
    var bfWingGeo = new THREE.CircleGeometry(0.075, 5);
    bfWingGeo.translate(0.075, 0, 0);
    bfWingGeo.rotateX(-Math.PI / 2);
    track(bfWingGeo);
    var bfBodyGeo = new THREE.SphereGeometry(0.02, 5, 4);
    track(bfBodyGeo);
    var bfMats = [
      track(new THREE.MeshLambertMaterial({ color: 0xffd257, side: THREE.DoubleSide })),
      track(new THREE.MeshLambertMaterial({ color: 0xff9fb4, side: THREE.DoubleSide })),
      track(new THREE.MeshLambertMaterial({ color: 0xfff6e0, side: THREE.DoubleSide })),
      track(new THREE.MeshLambertMaterial({ color: 0x9fd0ff, side: THREE.DoubleSide }))
    ];
    (function makeButterflies() {
      var want = 7;
      var made = 0;
      for (var tries = 0; tries < want * 12 && made < want; tries++) {
        var d = level.terrain[Math.floor(rnd() * level.terrain.length)];
        if (d.cliff) continue;
        var a = rnd() * Math.PI * 2;
        var rr = Math.sqrt(rnd()) * d.r * 0.7;
        var hx = d.x + Math.cos(a) * rr;
        var hz = d.z + Math.sin(a) * rr;
        if (heightAt(hx, hz) !== d.y) continue;
        var g = new THREE.Group();
        var mat = bfMats[Math.floor(rnd() * bfMats.length)];
        var wl = new THREE.Mesh(bfWingGeo, mat);
        var wr = new THREE.Mesh(bfWingGeo, mat);
        wr.scale.x = -1;
        var bd = new THREE.Mesh(bfBodyGeo, M.toyDark);
        bd.scale.set(0.8, 0.8, 2.6);
        g.add(wl, wr, bd);
        g.scale.setScalar(0.9 + rnd() * 0.5);
        root.add(g);
        butterflies.push({
          g: g, wl: wl, wr: wr, hx: hx, hz: hz,
          baseY: d.y + 0.55 + rnd() * 0.35,
          radius: 0.5 + rnd() * 0.6,
          speed: 0.7 + rnd() * 0.6,
          phase: rnd() * Math.PI * 2
        });
        made++;
      }
    })();

    // 萤火虫：入夜后出现在草地上
    var fireflyMat = track(new THREE.MeshBasicMaterial({ color: 0xdcff9a, transparent: true, opacity: 0 }));
    (function makeFireflies() {
      var geo = new THREE.SphereGeometry(0.035, 5, 4);
      track(geo);
      var made = 0;
      for (var tries = 0; tries < 80 && made < 16; tries++) {
        var d = level.terrain[Math.floor(rnd() * level.terrain.length)];
        if (d.cliff) continue;
        var a = rnd() * Math.PI * 2;
        var rr = Math.sqrt(rnd()) * d.r * 0.75;
        var hx = d.x + Math.cos(a) * rr;
        var hz = d.z + Math.sin(a) * rr;
        if (heightAt(hx, hz) !== d.y) continue;
        var mesh = new THREE.Mesh(geo, fireflyMat);
        mesh.visible = false;
        root.add(mesh);
        fireflies.push({
          mesh: mesh, hx: hx, hz: hz, hy: d.y + 0.45 + rnd() * 0.7,
          radius: 0.5 + rnd() * 0.9, speed: 0.35 + rnd() * 0.45, phase: rnd() * Math.PI * 2,
          follow: made >= 10
        });
        made++;
      }
    })();

    // ---- 粒子池 ----
    var puffMat = track(new THREE.MeshBasicMaterial({ color: 0xfff8ee, transparent: true, opacity: 0.75, depthWrite: false }));
    for (var pi = 0; pi < 26; pi++) {
      var pm = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), puffMat);
      pm.visible = false;
      root.add(pm);
      puffs.push({ mesh: pm, life: 0, max: 0.3, vx: 0, vy: 0, vz: 0, kind: 'puff' });
    }
    var sparkMat = track(new THREE.MeshBasicMaterial({ color: 0xffe066 }));
    for (var si = 0; si < 26; si++) {
      var sm2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), sparkMat);
      sm2.visible = false;
      root.add(sm2);
      sparkles.push({ mesh: sm2, life: 0, max: 0.5, vx: 0, vy: 0, vz: 0 });
    }
    var dropMat = track(new THREE.MeshBasicMaterial({ color: 0x9fdcf3, transparent: true, opacity: 0.9 }));
    for (var di = 0; di < 24; di++) {
      var dm = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), dropMat);
      dm.visible = false;
      root.add(dm);
      droplets.push({ mesh: dm, life: 0, max: 0.6, vx: 0, vy: 0, vz: 0 });
    }
    var chipMat = track(new THREE.MeshLambertMaterial({ color: 0xc08a55 }));
    var chipMat2 = track(new THREE.MeshLambertMaterial({ color: 0xe6c48c }));
    for (var cpi = 0; cpi < 18; cpi++) {
      var cm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 0.11), cpi % 3 === 0 ? chipMat2 : chipMat);
      cm.visible = false;
      root.add(cm);
      chips.push({ mesh: cm, life: 0, max: 0.65, vx: 0, vy: 0, vz: 0 });
    }
    // 篝火火星
    var emberMat = track(new THREE.MeshBasicMaterial({ color: 0xffb75c, transparent: true, opacity: 0.9, depthWrite: false }));
    for (var ei = 0; ei < 18; ei++) {
      var em = new THREE.Mesh(new THREE.SphereGeometry(0.026, 5, 4), emberMat);
      em.visible = false;
      root.add(em);
      embers.push({ mesh: em, life: 0, max: 1.1, vx: 0, vy: 0, vz: 0, phase: 0 });
    }
    // 烟花（自由岛集齐星星）
    var fwMats = [
      track(new THREE.MeshBasicMaterial({ color: 0xffd257 })),
      track(new THREE.MeshBasicMaterial({ color: 0xff9fb4 })),
      track(new THREE.MeshBasicMaterial({ color: 0x9fd0ff })),
      track(new THREE.MeshBasicMaterial({ color: 0xbcffb0 }))
    ];
    var fwGeo = track(new THREE.OctahedronGeometry(0.09, 0));
    for (var fwi = 0; fwi < 48; fwi++) {
      var fwm = new THREE.Mesh(fwGeo, fwMats[fwi % fwMats.length]);
      fwm.visible = false;
      root.add(fwm);
      fireworks.push({ mesh: fwm, life: 0, max: 1.0, vx: 0, vy: 0, vz: 0 });
    }

    function spawnFrom(pool, x, y, z, n, speed, up) {
      var made = 0;
      for (var i = 0; i < pool.length; i++) {
        var p = pool[i];
        if (p.life > 0) continue;
        p.life = p.max * (0.75 + Math.random() * 0.4);
        p.mesh.visible = true;
        p.mesh.position.set(x, y, z);
        var a = Math.random() * Math.PI * 2;
        var sp = speed * (0.4 + Math.random() * 0.7);
        p.vx = Math.cos(a) * sp;
        p.vz = Math.sin(a) * sp;
        p.vy = up * (0.5 + Math.random() * 0.8);
        if (++made >= n) break;
      }
    }
    function burstDust(x, y, z, n) { spawnFrom(puffs, x, y + 0.04, z, n || 5, 0.6, 0.5); }
    function burstSparkle(x, y, z, n) { spawnFrom(sparkles, x, y, z, n || 8, 1.1, 1.7); }
    function burstSplash(x, y, z) { spawnFrom(droplets, x, y, z, 14, 1.3, 2.4); }
    function burstChips(x, y, z, n) { spawnFrom(chips, x, y, z, n || 6, 1.4, 1.9); }

    function spawnEmber() {
      if (!campfirePos) return;
      for (var i = 0; i < embers.length; i++) {
        var e = embers[i];
        if (e.life > 0) continue;
        e.max = 0.9 + Math.random() * 0.5;
        e.life = e.max;
        e.mesh.visible = true;
        e.mesh.position.set(
          campfirePos.x + (Math.random() - 0.5) * 0.22,
          campfirePos.y + 0.3 + Math.random() * 0.15,
          campfirePos.z + (Math.random() - 0.5) * 0.22
        );
        e.vx = (Math.random() - 0.5) * 0.16;
        e.vy = 0.42 + Math.random() * 0.38;
        e.vz = (Math.random() - 0.5) * 0.16;
        e.phase = Math.random() * 6.28;
        return;
      }
    }
    function updateEmbers(dt, time) {
      for (var i = 0; i < embers.length; i++) {
        var e = embers[i];
        if (e.life <= 0) continue;
        e.life -= dt;
        e.mesh.position.x += (e.vx + Math.sin(time * 3.2 + e.phase) * 0.12) * dt;
        e.mesh.position.y += e.vy * dt;
        e.mesh.position.z += (e.vz + Math.cos(time * 2.6 + e.phase) * 0.1) * dt;
        var k = Math.max(0, e.life / e.max);
        e.mesh.scale.setScalar(0.35 + k * 0.9);
        if (e.life <= 0) e.mesh.visible = false;
      }
    }
    function burstFirework(x, y, z) {
      var made = 0;
      for (var i = 0; i < fireworks.length && made < 14; i++) {
        var p = fireworks[i];
        if (p.life > 0) continue;
        p.max = 0.85 + Math.random() * 0.45;
        p.life = p.max;
        p.mesh.material = fwMats[Math.floor(Math.random() * fwMats.length)];
        p.mesh.visible = true;
        p.mesh.position.set(x, y, z);
        var th = Math.random() * Math.PI * 2;
        var ph = Math.acos(2 * Math.random() - 1);
        var sp = 1.5 + Math.random() * 1.5;
        p.vx = Math.sin(ph) * Math.cos(th) * sp;
        p.vy = Math.cos(ph) * sp * 0.8 + 0.5;
        p.vz = Math.sin(ph) * Math.sin(th) * sp;
        made++;
      }
    }
    function updateFireworks(dt) {
      for (var i = 0; i < fireworks.length; i++) {
        var p = fireworks[i];
        if (p.life <= 0) continue;
        p.life -= dt;
        p.vy -= 1.6 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += dt * 4;
        p.mesh.rotation.y += dt * 3;
        var k = Math.max(0, p.life / p.max);
        p.mesh.scale.setScalar(0.3 + k * 0.85);
        if (p.life <= 0) p.mesh.visible = false;
      }
    }

    function updateParticles(list, dt, gravity) {
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (p.life <= 0) continue;
        p.life -= dt;
        p.vy -= gravity * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += dt * 5;
        p.mesh.rotation.z += dt * 3.5;
        var k = Math.max(p.life / p.max, 0);
        p.mesh.scale.setScalar(0.4 + k * (i % 2 ? 0.9 : 0.6));
        if (p.mesh.position.y < 0.02) {
          p.mesh.position.y = 0.02;
          p.vy = 0;
          p.vx *= 0.85;
          p.vz *= 0.85;
        }
        if (p.life <= 0) p.mesh.visible = false;
      }
    }

    // ---- 木头 ----
    var logMat = track(new THREE.MeshLambertMaterial({ color: 0xb07a46 }));
    var logEndMat = track(new THREE.MeshLambertMaterial({ color: 0xe8c48f }));
    function spawnLog(x, z, tx, tz) {
      var gy = heightAt(x, z);
      var g = new THREE.Group();
      var body = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.36, 9), logMat);
      body.rotation.z = Math.PI / 2;
      body.castShadow = true;
      g.add(body);
      var e1 = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.01, 9), logEndMat);
      e1.rotation.z = Math.PI / 2;
      e1.position.x = 0.182;
      var e2 = e1.clone();
      e2.position.x = -0.182;
      g.add(e1, e2);
      var dx = tx - x;
      var dz = tz - z;
      var len = Math.hypot(dx, dz) || 1;
      var ang = Math.atan2(dz, dx) + (Math.random() - 0.5) * 0.6;
      g.position.set(x + Math.cos(ang) * 0.25, gy + 0.55, z + Math.sin(ang) * 0.25);
      g.rotation.y = Math.random() * Math.PI;
      root.add(g);
      logs.push({
        group: g, vx: Math.cos(ang) * 0.7, vz: Math.sin(ang) * 0.7, vy: 2.0,
        settled: false, siteX: x, siteZ: z, age: 0
      });
    }
    function updateLogs(dt, px, pz, py, pickup) {
      var got = 0;
      for (var i = logs.length - 1; i >= 0; i--) {
        var l = logs[i];
        l.age += dt;
        if (!l.settled) {
          l.vy -= 9 * dt;
          l.group.position.y += l.vy * dt;
          l.group.position.x += l.vx * dt;
          l.group.position.z += l.vz * dt;
          l.group.rotation.z += dt * 5;
          var hh = heightAt(l.group.position.x, l.group.position.z);
          if (hh < 0) {
            l.group.position.y = Math.max(l.group.position.y, 0.1);
            if (l.group.position.y <= 0.12) {
              l.group.position.x = l.siteX;
              l.group.position.z = l.siteZ;
              l.group.position.y = heightAt(l.siteX, l.siteZ) + 0.1;
              l.group.rotation.z = Math.PI / 2;
              l.settled = true;
            }
          } else if (l.group.position.y <= hh + 0.09) {
            l.group.position.y = hh + 0.1;
            l.group.rotation.z = Math.PI / 2;
            l.settled = true;
          }
        } else if (pickup) {
          var dist = Math.hypot(l.group.position.x - px, l.group.position.z - pz);
          if (dist < 1.15 && Math.abs(l.group.position.y - py) < 1.6) {
            burstSparkle(l.group.position.x, l.group.position.y + 0.2, l.group.position.z, 5);
            root.remove(l.group);
            logs.splice(i, 1);
            got++;
          }
        }
      }
      return got;
    }

    function update(dt, time, state) {
      var events = [];
      waterUniforms.uTime.value = time;
      skyUniforms.uTime.value = time;
      clouds.forEach(function (c) {
        c.ang += c.speed * dt;
        c.g.position.set(Math.cos(c.ang) * c.rad, c.y + Math.sin(time * 0.25 + c.ang) * 0.25, Math.sin(c.ang) * c.rad);
      });
      // 花草风摆 + 被角色蹭到时的 duang 回弹
      var brushOn = false, bpx = 0, bpz = 0, bpy = 0;
      if (state && state.pos) {
        bpx = state.pos.x;
        bpz = state.pos.z;
        bpy = state.feetY === undefined ? 0 : state.feetY;
        brushMoving = brushPrev && ((bpx - brushPrevX) * (bpx - brushPrevX) + (bpz - brushPrevZ) * (bpz - brushPrevZ)) > 1e-6;
        brushPrev = true;
        brushPrevX = bpx;
        brushPrevZ = bpz;
        brushOn = brushMoving;
      } else {
        brushPrev = false;
        brushMoving = false;
      }
      for (var swi = 0; swi < sway.length; swi++) {
        var sw = sway[swi];
        sw.obj.rotation.z = (sw.baseRotZ || 0) + Math.sin(time * sw.speed + sw.phase) * sw.amp;
        sw.obj.rotation.x = Math.sin(time * sw.speed * 0.8 + sw.phase * 1.7) * sw.amp * 0.45;
        if (sw.cool > 0) sw.cool -= dt;
        if (brushOn && sw.cool <= 0 && Math.abs(bpy - sw.y) < 0.85) {
          var bdx = bpx - sw.x;
          var bdz = bpz - sw.z;
          if (bdx * bdx + bdz * bdz < DUANG_BRUSH_R * DUANG_BRUSH_R) {
            sw.cool = DUANG_BRUSH_COOL;
            duangKick(sw.duang, DUANG_AMP.brush);
          }
        }
        var bd = duangStep(sw.duang, dt);
        var bsc = sw.baseScale || 1;
        var bxz = bsc * (1 + bd * DUANG_BULGE_XZ);
        sw.obj.scale.set(bxz, bsc * (1 - bd * DUANG_SQUASH_Y), bxz);
      }
      // 蝴蝶
      butterflies.forEach(function (bf) {
        var ph = time * bf.speed + bf.phase;
        bf.g.position.set(
          bf.hx + Math.cos(ph) * bf.radius + Math.sin(ph * 2.3) * 0.25,
          bf.baseY + Math.sin(ph * 2.1) * 0.22 + Math.sin(time * 0.9 + bf.phase) * 0.1,
          bf.hz + Math.sin(ph) * bf.radius
        );
        bf.g.rotation.y = -ph + Math.PI * 0.5;
        var flap = Math.sin(time * 11 + bf.phase * 3) * 0.85;
        bf.wl.rotation.z = flap;
        bf.wr.rotation.z = -flap;
      });
      // 海鸥
      birds.forEach(function (b) {
        b.ang += b.speed * dt;
        b.g.position.set(
          Math.cos(b.ang) * b.rad,
          b.height + Math.sin(time * 0.7 + b.ang * 2) * 0.5,
          Math.sin(b.ang) * b.rad
        );
        b.g.rotation.y = -b.ang;
        var fl = Math.sin(time * b.flap + b.ang) * 0.55;
        b.wl.rotation.z = fl;
        b.wr.rotation.z = -fl;
      });
      // 小船随波
      boats.forEach(function (bt) {
        bt.g.position.y = bt.baseY + Math.sin(time * 1.1 + bt.phase) * 0.035;
        bt.g.rotation.z = Math.sin(time * 0.9 + bt.phase) * 0.05;
        bt.g.rotation.x = Math.cos(time * 0.8 + bt.phase) * 0.035;
      });
      // 提灯光晕呼吸（入夜后更亮）
      lanternHaloMat.opacity = (0.2 + 0.08 * Math.sin(time * 2.6)) * (1 - nightNow * 0.4) + nightNow * 0.5 + litBoost * 0.22;
      // 篝火
      if (campfire) {
        campfireBoost = Math.max(0, campfireBoost - dt);
        var ft = time * 9 + campfire.phase;
        var fl = 0.85 + nightNow * 0.45 + campfireBoost * 0.35;
        campfire.f1.scale.set(1 + 0.12 * Math.sin(ft), (1.05 + 0.22 * Math.sin(ft * 1.3)) * fl, 1 + 0.12 * Math.cos(ft * 0.9));
        campfire.f2.scale.set(1 + 0.15 * Math.sin(ft * 1.2 + 1), (1 + 0.28 * Math.sin(ft * 1.5 + 2)) * fl, 1);
        campfire.f2.position.y = 0.3 + 0.03 * Math.sin(ft * 1.7);
        campfire.f3.scale.set(1, 0.9 + 0.25 * Math.sin(ft * 1.9 + 0.5), 1);
        campfire.glow.material.opacity = (0.16 + nightNow * 0.44) * (0.85 + 0.15 * Math.sin(ft * 0.7)) + campfireBoost * 0.1 + litBoost * 0.06;
        duangScale(campfire.g, 1, duangStep(campfireDuang, dt));
      }
      // 猫：尾巴晃 + 呼吸
      // 神奇果：果子上下一duang一duang + 小光点绕着飞（吃了之后更亮）
      if (duangGroup) {
        var duangOn = !!(state && state.duangPower);
        if (duangBob) duangBob.position.y = 0.52 + Math.sin(time * 2.2) * 0.055;
        duangGroup.rotation.y += dt * (duangOn ? 1.6 : 0.6);
        if (duangBerry) duangBerry.scale.setScalar(1 + Math.sin(time * (duangOn ? 6 : 3.2)) * 0.07);
        if (duangGlow) duangGlow.material.opacity = (duangOn ? 0.62 : 0.36) + Math.sin(time * 2.8) * 0.08;
        for (var dsi = 0; dsi < duangSparkles.length; dsi++) {
          var dsp = duangSparkles[dsi];
          var da = dsp.userData.a + time * (duangOn ? 2.2 : 1.1);
          dsp.position.set(Math.cos(da) * 0.32, 0.52 + Math.sin(da * 2 + dsi) * 0.09, Math.sin(da) * 0.32);
          dsp.visible = duangOn || Math.sin(time * 3 + dsi * 2) > -0.25;
        }
      }
      if (catTail) catTail.rotation.y = Math.sin(time * 1.5) * 0.45 + Math.sin(time * 2.3 + 1) * 0.15;
      if (catHead) catHead.rotation.x = Math.sin(time * 0.6) * 0.06;
      if (catGroup) {
        var catBounce = 1;
        if (catPet > 0) {
          catPet = Math.max(0, catPet - dt);
          catBounce = 1 + Math.sin(catPet * 22) * 0.08 * Math.min(1, catPet * 2);
        }
        var catD = duangStep(catDuang, dt);
        var catXZ = 0.78 * (1 + catD * DUANG_BULGE_XZ);
        catGroup.scale.set(catXZ, 0.78 * (1 - catD * DUANG_SQUASH_Y) * (1 + Math.sin(time * 1.8) * 0.012) * catBounce, catXZ);
        if (catFollow && state && state.pos && state.grounded) {
          var pcat = state.pos;
          var ctx = pcat.x - Math.sin(state.yaw) * 1.0 - Math.cos(state.yaw) * 0.55;
          var ctz = pcat.z - Math.cos(state.yaw) * 1.0 + Math.sin(state.yaw) * 0.55;
          var ccx = catGroup.position.x;
          var ccz = catGroup.position.z;
          var cdx = ctx - ccx;
          var cdz = ctz - ccz;
          var cd = Math.hypot(cdx, cdz);
          if (cd > 0.12) {
            var cstep = Math.min(cd, 2.3 * dt);
            var cnx = ccx + (cdx / cd) * cstep;
            var cnz = ccz + (cdz / cd) * cstep;
            var cnh = heightAt(cnx, cnz);
            var cch = heightAt(ccx, ccz);
            if (cnh >= 0 && Math.abs(cnh - cch) < 0.6) {
              catGroup.position.x = cnx;
              catGroup.position.z = cnz;
              catGroup.position.y = cnh;
              if (catPos) { catPos.x = cnx; catPos.z = cnz; catPos.y = cnh; }
            }
            var cyaw = Math.atan2(cdx, cdz);
            var cdiff = Math.atan2(Math.sin(cyaw - catGroup.rotation.y), Math.cos(cyaw - catGroup.rotation.y));
            catGroup.rotation.y += cdiff * Math.min(1, dt * 8);
          } else if (cd < 6) {
            var pyaw = Math.atan2(pcat.x - ccx, pcat.z - ccz);
            var pdiff = Math.atan2(Math.sin(pyaw - catGroup.rotation.y), Math.cos(pyaw - catGroup.rotation.y));
            catGroup.rotation.y += pdiff * Math.min(1, dt * 4);
          }
        }
      }
      // 歪路牌：路过会晃一晃
      if (signGroup && signPos) {
        if (signCool > 0) signCool -= dt;
        if (state && state.grounded && state.pos && signCool <= 0) {
          var sdx = state.pos.x - signPos.x;
          var sdz = state.pos.z - signPos.z;
          if (sdx * sdx + sdz * sdz < 0.72 * 0.72) {
            signWobble = 0.7;
            signCool = 1.4;
            decorCounts.sign++;
            events.push('sign');
            duangKick(signDuang, DUANG_AMP.sign);
          }
        }
        if (signWobble > 0) {
          signWobble = Math.max(0, signWobble - dt);
          var swk = signWobble / 0.7;
          signGroup.rotation.z = Math.sin(signWobble * 34) * 0.16 * swk;
          signGroup.rotation.x = Math.cos(signWobble * 27) * 0.06 * swk;
        } else {
          signGroup.rotation.z = 0;
          signGroup.rotation.x = 0;
        }
        duangScale(signGroup, 1, duangStep(signDuang, dt));
      }
      // 小蘑菇：踩到会弹一下
      for (var mi = 0; mi < mushrooms.length; mi++) {
        var mm = mushrooms[mi];
        if (mm.cool > 0) mm.cool -= dt;
        if (mm.bump > 0) mm.bump = Math.max(0, mm.bump - dt);
        if (state && state.grounded && state.pos && mm.cool <= 0) {
          var mdx = state.pos.x - mm.x;
          var mdz = state.pos.z - mm.z;
          if (mdx * mdx + mdz * mdz < 0.44 * 0.44) {
            mm.cool = 0.9;
            mm.bump = 0.5;
            duangKick(mm.duang, DUANG_AMP.mushroom);
            decorCounts.mushroom++;
            events.push('mushroom');
            burstSparkle(mm.x, mm.y + 0.25, mm.z, 3);
          }
        }
        var mb = mm.bump > 0 ? Math.sin(mm.bump * 26) * (mm.bump / 0.5) * 0.35 : 0;
        var md = duangStep(mm.duang, dt);
        var mxz = mm.base * (1 + mb) * (1 + md * DUANG_BULGE_XZ);
        var my = mm.base * (1 - mb * 1.2) * (1 - md * DUANG_SQUASH_Y);
        mm.g.scale.set(mxz, my, mxz);
      }
      // 萤火虫：入夜出现
      fireflyMat.opacity = nightNow * (0.9 + litBoost * 0.25);
      for (var ffi = 0; ffi < fireflies.length; ffi++) {
        var ff = fireflies[ffi];
        var on = nightNow > 0.05;
        ff.mesh.visible = on;
        if (!on) continue;
        var fp = time * ff.speed + ff.phase;
        var blink = 0.55 + 0.45 * Math.sin(time * 2.6 + ff.phase * 3);
        ff.mesh.scale.setScalar(blink * (1 + litBoost * 0.25));
        if (ff.follow && state && state.pos) {
          var fr = 1.5 + (ffi % 3) * 0.45;
          ff.mesh.position.set(
            state.pos.x + Math.cos(fp * 0.7) * fr,
            state.feetY + 0.85 + Math.sin(fp * 1.9 + ff.phase) * 0.35,
            state.pos.z + Math.sin(fp * 0.7) * fr
          );
        } else {
          ff.mesh.position.set(
            ff.hx + Math.cos(fp) * ff.radius,
            ff.hy + Math.sin(fp * 1.7) * 0.28,
            ff.hz + Math.sin(fp * 0.8) * ff.radius
          );
        }
      }
      // 摇摇马：被摇时前后晃 + duang 回弹
      if (horseGroup) {
        if (horseRock > 0) {
          horseRock = Math.max(0, horseRock - dt);
          var hk = Math.min(1, horseRock / 0.5);
          horseGroup.rotation.z = Math.sin((2.4 - horseRock) * 9.5) * 0.16 * hk;
        }
        duangScale(horseGroup, 1, duangStep(horseDuang, dt));
      }
      // 树
      trees.forEach(function (t) {
        if (t.shake > 0) {
          t.shake = Math.max(0, t.shake - dt);
          t.group.rotation.z = Math.sin(t.shake * 46) * t.shake * 0.7;
        }
        if (!t.alive) {
          t.fall = Math.min(1.45, t.fall + dt * 2.2);
          t.group.rotation.z = t.fall;
          t.group.position.y = t.groundY - Math.min(t.fall, 0.4) * 0.12;
        } else {
          var tp = time * 1.15 + t.index * 1.3;
          for (var fi = 0; fi < t.foliage.length; fi++) {
            var fm = t.foliage[fi];
            var u = fm.userData;
            fm.rotation.z = Math.sin(tp + fi * 0.9) * 0.045;
            fm.rotation.x = Math.cos(tp * 0.8 + fi * 1.3) * 0.035;
            fm.position.x = u.bx + Math.sin(tp * 0.7 + fi) * 0.02;
            fm.position.y = u.by + Math.sin(tp * 1.1 + fi * 0.6) * 0.012;
            fm.position.z = u.bz;
          }
        }
        duangScale(t.group, 1, duangStep(t.duang, dt));
      });
      // 斧子
      if (!axeState.held) {
        duangScale(axeGroup, 1.15, duangStep(axeDuang, dt));
        axeGroup.position.y = axeState.groundY + 0.12 + Math.sin(time * 2.4) * 0.035;
        axeRing.position.set(axeState.x, axeState.groundY + 0.04, axeState.z);
        axeRing.material.opacity = 0.65 + 0.25 * Math.sin(time * 3);
      }
      // 星星
      stars.forEach(function (s) {
        if (s.taken) return;
        s.group.position.y = s.baseY + Math.sin(time * 2 + s.phase) * 0.09;
        s.mesh.rotation.y = time * 1.6 + s.phase;
        s.halo.rotation.z = time * 0.8;
        s.halo.material.opacity = 0.28 + 0.14 * Math.sin(time * 3 + s.phase);
      });
      updateParticles(puffs, dt, 1.6);
      updateParticles(sparkles, dt, 4.2);
      updateParticles(droplets, dt, 7.5);
      updateParticles(chips, dt, 9.5);
      emberTimer -= dt;
      if (campfirePos && emberTimer <= 0) {
        emberTimer = (nightNow > 0.3 ? 0.16 : 0.32) + Math.random() * 0.18;
        spawnEmber();
      }
      updateEmbers(dt, time);
      updateFireworks(dt);
      return events;
    }

    function collectStars(px, py, pz) {
      var got = [];
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        if (s.taken) continue;
        var dx = s.group.position.x - px;
        var dy = s.group.position.y - py;
        var dz = s.group.position.z - pz;
        if (dx * dx + dy * dy + dz * dz < 0.78 * 0.78) {
          s.taken = true;
          s.group.visible = false;
          burstSparkle(s.group.position.x, s.group.position.y, s.group.position.z, 9);
          got.push(i);
        }
      }
      return got;
    }

    function damageTree(tree) {
      if (!tree.alive) return 'dead';
      tree.hp -= 1;
      tree.shake = 0.34;
      duangKick(tree.duang, tree.hp > 0 ? DUANG_AMP.tree : DUANG_AMP.treeFall);
      burstSparkle(tree.x, tree.groundY + 1.3, tree.z, 4);
      if (tree.hp > 0) return 'hit';
      tree.alive = false;
      // 从可点击列表移除
      for (var i = pickList.length - 1; i >= 0; i--) {
        if (pickList[i].userData && pickList[i].userData.ref === tree) pickList.splice(i, 1);
      }
      return 'fall';
    }

    function rockHorse() {
      horseRock = 2.4;
      duangKick(horseDuang, DUANG_AMP.horse);
    }

    function setPalette(p) {
      function cset(u, arr) { u.value.setRGB(arr[0], arr[1], arr[2], THREE.SRGBColorSpace); }
      cset(skyUniforms.uTop, p.skyTop);
      cset(skyUniforms.uMid, p.skyMid);
      cset(skyUniforms.uHorizon, p.skyHorizon);
      var sel = p.sunEl, saz = p.sunAz;
      skyUniforms.uSunDir.value.set(Math.cos(sel) * Math.sin(saz), Math.sin(sel), Math.cos(sel) * Math.cos(saz));
      cset(skyUniforms.uSunColor, p.waterGlow);
      skyUniforms.uSunGlow.value = p.sunGlow;
      var mel = p.moonEl, maz = p.moonAz;
      skyUniforms.uMoonDir.value.set(Math.cos(mel) * Math.sin(maz), Math.sin(mel), Math.cos(mel) * Math.cos(maz));
      skyUniforms.uMoonGlow.value = p.moonGlow;
      skyUniforms.uStars.value = p.night;
      cset(waterUniforms.uDeep, p.waterDeep);
      cset(waterUniforms.uMid, p.waterMid);
      cset(waterUniforms.uShallow, p.waterShallow);
      cset(waterUniforms.uSunCol, p.waterGlow);
      cset(waterUniforms.uFog, p.fog);
      waterUniforms.uNight.value = p.night;
      var lel = p.lightEl, laz = p.lightAz;
      waterUniforms.uSunDir.value.set(Math.cos(lel) * Math.sin(laz), Math.sin(lel), Math.cos(lel) * Math.cos(laz));
      waterUniforms.uMoonDir.value.set(Math.cos(mel) * Math.sin(maz), Math.sin(mel), Math.cos(mel) * Math.cos(maz));
      waterUniforms.uMoonGlow.value = p.moonGlow;
      cloudMat.color.setRGB(p.cloud[0], p.cloud[1], p.cloud[2], THREE.SRGBColorSpace);
      nightNow = p.night;
    }

    function petCat() {
      catFollow = true;
      catPet = 1.4;
      duangKick(catDuang, DUANG_AMP.cat);
    }
    function pokeCampfire() {
      if (!campfirePos) return;
      campfireBoost = 1.6;
      duangKick(campfireDuang, DUANG_AMP.campfire);
      for (var i = 0; i < 5; i++) spawnEmber();
      burstSparkle(campfirePos.x, campfirePos.y + 0.55, campfirePos.z, 5);
    }
    function setLitBoost(v) {
      var on = v ? 1 : 0;
      if (on && !litBoost && campfire) duangKick(campfireDuang, DUANG_AMP.campfire * 0.8);
      litBoost = on;
    }

    function dispose() {
      scene.remove(root);
      root.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
      });
      disposables.forEach(function (d) {
        if (d && d.dispose) {
          try { d.dispose(); } catch (e) { /* ignore */ }
        }
      });
      if (scene.background && scene.background.dispose) {
        try { scene.background.dispose(); } catch (e2) { /* ignore */ }
      }
      scene.background = null;
    }

    placeAxeFree();

    return {
      root: root,
      level: level,
      heightAt: heightAt,
      trees: trees,
      stars: stars,
      logs: logs,
      axe: axeGroup,
      axeRing: axeRing,
      axeState: axeState,
      camp: camp,
      pickList: pickList,
      groundMeshes: groundMeshes,
      placeAxeFree: placeAxeFree,
      layAxeAt: layAxeAt,
      setAxePickable: setAxePickable,
      setAxeHeld: function (held) { axeState.held = !!held; if (held) { axeRing.visible = false; setAxePickable(false); axeDuang.p = 0; axeDuang.v = 0; } },
      spawnLog: spawnLog,
      updateLogs: updateLogs,
      damageTree: damageTree,
      collectStars: collectStars,
      burstDust: burstDust,
      burstSparkle: burstSparkle,
      burstSplash: burstSplash,
      burstChips: burstChips,
      pierSeat: pierSeat,
      horsePos: horsePos,
      catPos: catPos,
      campfirePos: campfirePos,
      rockHorse: rockHorse,
      petCat: petCat,
      isCatFollowing: function () { return catFollow; },
      pokeCampfire: pokeCampfire,
      setLitBoost: setLitBoost,
      burstFirework: burstFirework,
      mushroomSpots: function () { return mushrooms.map(function (m) { return { x: m.x, z: m.z }; }); },
      signPos: signPos,
      duangPos: duangPos,
      decorCounts: decorCounts,
      setPalette: setPalette,
      update: update,
      dispose: dispose
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
