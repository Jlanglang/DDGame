// 黏脚小岛 · 角色：软绳腿、探险帽、围巾、背包、表情、duang 弹性反馈
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};
  var THREE = root.THREE;

  function dampAngle(current, target, lambda, dt) {
    var diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  // 角色 duang（弹性反馈）参数：频率 Hz / 阻尼比 / 幅度（压扁比例，1 = 100%）。
  // 只驱动视觉弹簧，不参与移动/碰撞/骨架世界坐标；调手感只改这一张表（另挂 SF.CHAR_DUANG 方便调参）。
  var DUANG = {
    // 身体主弹簧：落地压扁 → 回弹 → 轻微拉长 → 回正
    BODY_HZ: 3.1,
    BODY_DAMP: 0.36,
    LAND_SQUASH: 0.085,     // 落地最大压扁（Y 压 8.5%，XZ 反向补）
    LAND_MIN: 0.4,
    XZ_COMP: 0.62,          // XZ 鼓胀 = 压扁量 × 0.62
    TAKEOFF_STRETCH: 0.07,  // 起跳瞬间拉长
    CHARGE_SQUASH: 0.05,    // 满蓄力微蹲的横向鼓胀
    CHOP_SQUASH: 0.06,      // 挥砍到命中段身体跟一下
    STEP_SQUASH: 0.022,     // 走路每一步轻压
    STEP_DIP: 0.016,        // 走路每一步身体小下沉
    // 神奇果（duang 果）：吃了之后不管走不走都一直duang（只改视觉，不改步速/跳力）
    GAIT_HZ: 1.0,           // 一直duang 的频率（每秒上下起伏次数；慢一点才软乎乎）
    GAIT_HOP: 0.24,         // 整个角色直上直下的弹起高度（角色局部单位×CHAR_SCALE；2026-12-23 按参考视频放大一档）
    GAIT_STEP_SQUASH: 0.26, // 身体压扁量（与身体主弹簧叠加；要肉眼可见地压扁）
    GAIT_STEP_BOOST: 1.6,   // 踩地瞬间压扁/下沉额外放大
    GAIT_BLEND_HZ: 10,      // 开关混入/淡出速度
    GAIT_SQUASH_MIN: -0.24,
    GAIT_SQUASH_MAX: 0.28,
    // 参考视频（邦友的酒DJ）：拉伸-压扁的果冻弹 + 头发/帽/包/围巾慢半拍跟晃（只加竖直方向，不加左右）
    GAIT_HEAD_LAG: 0.016,   // 头比身体晚一点落下的竖直滞后
    GAIT_HEAD_NOD: 0.10,    // 点头幅度
    GAIT_HAT_BOB: 0.035,    // 帽子上下滞后
    GAIT_PACK_BOB: 0.026,   // 背包上下滞后
    GAIT_SCARF_AMP: 0.22,   // 围巾尾巴甩动
    GAIT_AHOGE_AMP: 0.17,   // 呆毛甩动
    GAIT_ARM_AMP: 0.20,     // 手臂随弹跳摆
    AIR_VY_GAIN: 0.018,     // 空中按 vy 拉伸/压缩
    AIR_STRETCH_MAX: 0.075,
    AIR_SQUASH_MAX: 0.06,
    HOP_HZ: 3.6,
    HOP_DAMP: 0.34,
    BODY_JIGGLE: 0.32,      // 肚子比身体再慢半拍抖一下
    BODY_JIGGLE_HZ: 2.4,
    // 附件慢半拍：频率比身体低，各自一条 spring；相对根节点的小位移/小角度，必须回正
    FOLLOW_HZ: 1.9,
    FOLLOW_DAMP: 0.26,
    HEAD_FOLLOW: 0.42,
    HEAD_NOD_HZ: 2.8,
    HEAD_NOD_DAMP: 0.34,
    HEAD_NOD_CHOP: 0.09,
    HEAD_NOD_LAND: 0.06,
    HAT_FOLLOW: 0.55,
    HAT_TILT: 1.0,
    HAT_CHOP: 0.10,
    PACK_FOLLOW: 0.48,
    PACK_TILT: 0.75,
    PACK_CHOP: 0.08,
    SCARF_HZ: 2.3,
    SCARF_DAMP: 0.24,
    SCARF_TILT: 1.7,
    SCARF_SWAY: 1.0,
    SCARF_LIFT: 0.42,
    SCARF_CHOP: 0.16,
    AHOGE_HZ: 2.6,
    AHOGE_DAMP: 0.22,
    AHOGE_TILT: 2.2,
    AHOGE_SWAY: 1.1,
    AHOGE_CHOP: 0.18,
    // 安全钳制：极端 dt / 叠加也不把角色压变形
    SQUASH_MIN: -0.11,
    SQUASH_MAX: 0.12
  };
  SF.CHAR_DUANG = DUANG;

  // 弹簧-阻尼积分：半隐式欧拉 + 120Hz 子步；低帧率也稳定，target=0 时必然回正、不累积漂移。
  function springTo(sp, target, hz, damp, dt) {
    var h = dt > 0.1 ? 0.1 : dt;
    if (!(h > 0)) return;
    var steps = Math.ceil(h * 120);
    var step = h / steps;
    var w = hz * 6.283185307179586;
    var k = w * w;
    var c = 2 * damp * w;
    for (var i = 0; i < steps; i++) {
      sp.v += (-k * (sp.x - target) - c * sp.v) * step;
      sp.x += sp.v * step;
    }
    if (Math.abs(sp.x - target) < 0.0004 && Math.abs(sp.v) < 0.004) {
      sp.x = target;
      sp.v = 0;
    }
  }
  function springReset(sp) {
    sp.x = 0;
    sp.v = 0;
  }

  SF.createCharacter = function (scene, heightAt) {
    var P = SF.POINT_COUNT;
    var RADIAL = SF.RADIAL;
    var REST = SF.REST;
    var SOCKET_DROP = SF.SOCKET_DROP;
    var FOOT_Y = SF.FOOT_Y;
    var BASE_HIP = SF.BASE_HIP;
    // 整个角色（身体/脚/绳/光环）按 K 缩放；REST、FOOT_Y 是“世界单位”的脚部参数，先乘进去
    var K = SF.CHAR_SCALE || 1;
    REST *= K;
    FOOT_Y *= K;

    var mat = {
      skin: new THREE.MeshLambertMaterial({ color: 0xf6c9a8 }),
      hair: new THREE.MeshLambertMaterial({ color: 0x2e4d63 }),
      shirt: new THREE.MeshLambertMaterial({ color: 0xfff2dd }),
      overalls: new THREE.MeshLambertMaterial({ color: 0x3e6c8f }),
      legs: new THREE.MeshLambertMaterial({ color: 0x3e6c8f }),
      scarf: new THREE.MeshLambertMaterial({ color: 0xe8644c }),
      pack: new THREE.MeshLambertMaterial({ color: 0xc89458 }),
      packDark: new THREE.MeshLambertMaterial({ color: 0xa6763f }),
      hat: new THREE.MeshLambertMaterial({ color: 0xf0cf87 }),
      hatBand: new THREE.MeshLambertMaterial({ color: 0xe8644c }),
      shoe: new THREE.MeshLambertMaterial({ color: 0x9b5f3a }),
      sole: new THREE.MeshLambertMaterial({ color: 0xf7e8cf }),
      eyeDark: new THREE.MeshBasicMaterial({ color: 0x2a2520 }),
      eyeWhite: new THREE.MeshBasicMaterial({ color: 0xfffdfb }),
      shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      blush: new THREE.MeshLambertMaterial({ color: 0xf39b9b }),
      mouth: new THREE.MeshBasicMaterial({ color: 0x8a4a3c })
    };

    function mesh(geo, material, x, y, z, sx, sy, sz) {
      var m = new THREE.Mesh(geo, material);
      m.position.set(x || 0, y || 0, z || 0);
      if (sx) m.scale.set(sx, sy, sz);
      m.castShadow = true;
      return m;
    }

    var rig = new THREE.Group();
    var bob = new THREE.Group();
    var torso = new THREE.Group();
    // 手臂单独挂在 armsRoot 上：位置/扭转跟随躯干，但不吃躯干的 duang 缩放，
    // 这样拿在手里的斧子世界大小始终不变（斧子挂在 armR.hand 下）。
    var armsRoot = new THREE.Group();
    bob.add(torso);
    bob.add(armsRoot);
    rig.add(bob);
    rig.scale.setScalar(K);
    scene.add(rig);

    // ---- 身体 ----
    var body = mesh(new THREE.SphereGeometry(0.285, 24, 18), mat.shirt, 0, 0, 0, 1, 1.04, 0.9);
    torso.add(body);
    // 背带裤下半身 + 胸兜
    var hips = mesh(new THREE.SphereGeometry(0.29, 20, 14), mat.overalls, 0, -0.1, 0, 1.01, 0.62, 0.92);
    torso.add(hips);
    var bib = mesh(new THREE.BoxGeometry(0.24, 0.16, 0.03), mat.overalls, 0, 0.02, 0.235);
    torso.add(bib);
    [-1, 1].forEach(function (side) {
      var strap = mesh(new THREE.BoxGeometry(0.045, 0.2, 0.03), mat.overalls, side * 0.1, 0.12, 0.21);
      strap.rotation.x = -0.35;
      torso.add(strap);
    });
    // 围巾
    var scarf = mesh(new THREE.TorusGeometry(0.19, 0.055, 8, 18), mat.scarf, 0, 0.27, 0.01);
    scarf.rotation.x = Math.PI / 2;
    torso.add(scarf);
    var scarfTail = mesh(new THREE.BoxGeometry(0.1, 0.24, 0.04), mat.scarf, 0.13, 0.16, -0.16);
    scarfTail.rotation.set(0.25, 0, -0.2);
    torso.add(scarfTail);
    // 背包
    var packRig = new THREE.Group();
    torso.add(packRig);
    var pack = mesh(new THREE.BoxGeometry(0.3, 0.34, 0.16), mat.pack, 0, 0.04, -0.3);
    packRig.add(pack);
    var packFlap = mesh(new THREE.BoxGeometry(0.32, 0.1, 0.17), mat.packDark, 0, 0.16, -0.3);
    packRig.add(packFlap);
    var roll = mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.34, 10), mat.scarf, 0, 0.25, -0.33);
    roll.rotation.z = Math.PI / 2;
    packRig.add(roll);

    // ---- 头 ----
    var head = new THREE.Group();
    head.position.set(0, 0.38, 0);
    torso.add(head);
    var headMesh = mesh(new THREE.SphereGeometry(0.235, 24, 18), mat.skin, 0, 0.1, 0);
    head.add(headMesh);
    // 头发：后脑 + 发顶 + 刘海 + 鬓角
    var hairBack = mesh(new THREE.SphereGeometry(0.255, 20, 16), mat.hair, 0, 0.14, -0.035, 1.03, 1.0, 1.0);
    head.add(hairBack);
    var hairTop = mesh(new THREE.SphereGeometry(0.248, 20, 14), mat.hair, 0, 0.23, 0.01, 1.02, 0.62, 1.02);
    head.add(hairTop);
    [-0.13, 0, 0.13].forEach(function (x, i) {
      var bang = mesh(new THREE.SphereGeometry(0.085, 12, 10), mat.hair, x, 0.235 - (i === 1 ? 0.012 : 0), 0.185, 1, 0.85, 0.55);
      head.add(bang);
    });
    [-1, 1].forEach(function (side) {
      var tuft = mesh(new THREE.SphereGeometry(0.09, 12, 10), mat.hair, side * 0.215, 0.08, 0.03, 0.7, 1.15, 0.85);
      head.add(tuft);
    });
    // 帽子：帽檐 + 帽顶 + 帽带（挂在 hatRig 上，可整顶滞后/后仰）
    var hatRig = new THREE.Group();
    head.add(hatRig);
    var hatBrim = mesh(new THREE.CylinderGeometry(0.37, 0.38, 0.028, 24), mat.hat, 0, 0.31, 0.01);
    hatRig.add(hatBrim);
    var hatCrown = mesh(new THREE.CylinderGeometry(0.17, 0.215, 0.17, 20), mat.hat, 0, 0.4, 0.01);
    hatRig.add(hatCrown);
    var hatBand = mesh(new THREE.CylinderGeometry(0.221, 0.226, 0.045, 20), mat.hatBand, 0, 0.34, 0.01);
    hatRig.add(hatBand);
    var hatTop = mesh(new THREE.SphereGeometry(0.17, 16, 10), mat.hat, 0, 0.48, 0.01, 1, 0.35, 1);
    hatRig.add(hatTop);
    // 呆毛：从帽后翘出来的一小撮，duang 的时候慢半拍甩（不挡脸）
    var ahogeRig = new THREE.Group();
    ahogeRig.position.set(0.03, 0.385, -0.2);
    head.add(ahogeRig);
    var ahogeStem = mesh(new THREE.CylinderGeometry(0.009, 0.022, 0.18, 8), mat.hair, 0, 0.09, 0, 1, 1, 1);
    ahogeStem.rotation.x = -0.55;
    var ahogeTip = mesh(new THREE.SphereGeometry(0.026, 10, 8), mat.hair, 0, 0.18, -0.058, 1, 1, 1);
    ahogeRig.add(ahogeStem, ahogeTip);
    // 脸
    var eyes = [];
    [-1, 1].forEach(function (side) {
      var white = mesh(new THREE.SphereGeometry(0.056, 14, 12), mat.eyeWhite, side * 0.088, 0.09, 0.192, 1, 1.18, 0.5);
      white.castShadow = false;
      var pupil = mesh(new THREE.SphereGeometry(0.031, 12, 10), mat.eyeDark, side * 0.085, 0.083, 0.228, 1, 1.12, 0.5);
      pupil.castShadow = false;
      var shine = mesh(new THREE.SphereGeometry(0.012, 8, 6), mat.shine, side * 0.072, 0.1, 0.252);
      shine.castShadow = false;
      head.add(white, pupil, shine);
      eyes.push({ white: white, pupil: pupil, shine: shine });
    });
    [-1, 1].forEach(function (side) {
      var cheek = mesh(new THREE.SphereGeometry(0.05, 10, 8), mat.blush, side * 0.15, 0.025, 0.165, 1, 0.6, 0.45);
      cheek.castShadow = false;
      head.add(cheek);
    });
    var mouth = mesh(new THREE.TorusGeometry(0.036, 0.01, 6, 14, Math.PI * 0.9), mat.mouth, 0, 0.015, 0.222);
    mouth.rotation.set(0, 0, Math.PI * 1.05);
    mouth.castShadow = false;
    head.add(mouth);

    // ---- 手臂 ----
    function makeArm(side) {
      var arm = new THREE.Group();
      arm.userData.side = side;
      arm.userData.restX = -0.95;
      var shoulder = mesh(new THREE.SphereGeometry(0.085, 12, 10), mat.shirt, 0, 0, 0);
      arm.add(shoulder);
      var sleeve = mesh(new THREE.CylinderGeometry(0.062, 0.055, 0.12, 10), mat.shirt, 0, -0.09, 0.01);
      arm.add(sleeve);
      var armSkin = mesh(new THREE.CylinderGeometry(0.048, 0.045, 0.12, 10), mat.skin, 0, -0.19, 0.02);
      arm.add(armSkin);
      var hand = new THREE.Group();
      hand.position.set(0, -0.245, 0.02);
      var palm = mesh(new THREE.SphereGeometry(0.058, 12, 10), mat.skin, 0, 0, 0, 0.9, 0.85, 1.05);
      hand.add(palm);
      var thumb = mesh(new THREE.SphereGeometry(0.026, 8, 6), mat.skin, side * -0.045, -0.01, 0.02, 1, 1.2, 1);
      hand.add(thumb);
      arm.add(hand);
      arm.userData.hand = hand;
      arm.rotation.z = side * 0.18;
      arm.rotation.x = arm.userData.restX;
      armsRoot.add(arm);
      return arm;
    }
    var armL = makeArm(-1);
    var armR = makeArm(1);

    // ---- 脚 & 绳子 ----
    function createRope() {
      var geo = new THREE.BufferGeometry();
      var positions = new Float32Array(P * RADIAL * 3);
      var normals = new Float32Array(P * RADIAL * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      var idx = [];
      for (var i = 0; i < P - 1; i++) {
        for (var j = 0; j < RADIAL; j++) {
          var j2 = (j + 1) % RADIAL;
          var a = i * RADIAL + j;
          var b = i * RADIAL + j2;
          var c = (i + 1) * RADIAL + j;
          var d = (i + 1) * RADIAL + j2;
          idx.push(a, c, b, b, c, d);
        }
      }
      geo.setIndex(idx);
      var m = new THREE.Mesh(geo, mat.legs);
      m.castShadow = true;
      m.frustumCulled = false;
      scene.add(m);
      return m;
    }

    function makeFootMesh() {
      var group = new THREE.Group();
      var shoe = mesh(new THREE.SphereGeometry(0.115, 16, 12), mat.shoe, 0, 0, 0.03, 1.0, 0.62, 1.35);
      var sole = mesh(new THREE.SphereGeometry(0.115, 14, 8), mat.sole, 0, -0.035, 0.03, 1.02, 0.3, 1.38);
      group.add(shoe, sole);
      group.castShadow = true;
      return group;
    }

    var feet = [-1, 1].map(function (side) {
      var meshFoot = makeFootMesh();
      scene.add(meshFoot);
      var ring = new THREE.Mesh(
        new THREE.RingGeometry(0.13, 0.19, 24),
        new THREE.MeshBasicMaterial({ color: 0xf5a742, transparent: true, opacity: 0.65, depthWrite: false, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.scale.setScalar(K);
      scene.add(ring);
      return {
        side: side,
        pos: new THREE.Vector3(),
        from: new THREE.Vector3(),
        to: new THREE.Vector3(),
        sock: new THREE.Vector3(),
        planted: true,
        swing: 1,
        dur: 0.15,
        yaw: 0,
        pop: 0,
        mesh: meshFoot,
        rope: createRope(),
        ring: ring
      };
    });

    var chargeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.42, 32),
      new THREE.MeshBasicMaterial({ color: 0xf5a742, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
    );
    chargeRing.rotation.x = -Math.PI / 2;
    chargeRing.visible = false;
    scene.add(chargeRing);

    // 挥砍拖尾（挂在躯干上，跟着 rig 一起缩）
    var swingFx = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.95, 20, 1, -2.02, 2.9),
      new THREE.MeshBasicMaterial({ color: 0xfff1cf, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false })
    );
    swingFx.rotation.y = -Math.PI / 2;
    swingFx.position.set(0.27, 0.08, 0.02);
    swingFx.visible = false;
    torso.add(swingFx);

    // 临时向量
    var ropeTan = [];
    var ropeN = [];
    var ropeB = [];
    var curvePts = [];
    for (var i = 0; i < P; i++) {
      ropeTan.push(new THREE.Vector3());
      ropeN.push(new THREE.Vector3());
      ropeB.push(new THREE.Vector3());
      curvePts.push(new THREE.Vector3());
    }
    var _up = new THREE.Vector3(0, 1, 0);
    var _alt = new THREE.Vector3(1, 0, 0);
    var knee = new THREE.Vector3();
    var ankle = new THREE.Vector3();
    var hover = new THREE.Vector3();

    var state = {
      pos: { x: 0, z: 0 },
      feetY: 0,
      yaw: 0,
      hip: BASE_HIP,
      speed: 0,
      velx: 0,
      velz: 0,
      moving: false,
      grounded: true,
      preset: SF.PRESETS[0],
      charging: false,
      charge: 0,
      chop: -1,
      holdingAxe: false,
      land: 0,
      duangPower: false,
      time: 0
    };
    var hipShown = BASE_HIP;
    var bodyLean = 0;
    var headLagX = 0;
    var headLagZ = 0;
    var blinkAt = 2.5;
    var blink = 0;
    var stretch = 1;
    var ringColor = 0xf5a742;
    var callbacks = { footLand: null };

    // ---- duang 弹簧状态（纯视觉）：各自独立、target 有界，必然回正、不累积漂移 ----
    var duangS = { x: 0, v: 0 };     // 身体压扁（+压扁 / -拉长）
    var hopS = { x: 0, v: 0 };       // 走路上下弹（bob.position.y）
    var jellyS = { x: 0, v: 0 };     // 肚子慢半拍跟一下（body.scale）
    var headS = { x: 0, v: 0 };      // 头滞后（Y 位移）
    var headNod = { x: 0, v: 0 };    // 头点一下（rotation.x）
    var hatS = { x: 0, v: 0 };       // 帽子滞后（Y 位移）
    var hatTilt = { x: 0, v: 0 };    // 帽子后仰/前倾（rotation.x）
    var packS = { x: 0, v: 0 };      // 背包滞后（Y 位移）
    var packTilt = { x: 0, v: 0 };   // 背包甩动（rotation.x）
    var scarfX = { x: 0, v: 0 };     // 围巾尾巴（rotation.x）
    var scarfZ = { x: 0, v: 0 };     // 围巾尾巴（rotation.z）
    var scarfLift = { x: 0, v: 0 };  // 围巾尾巴（Y 位移）
    var ahogeX = { x: 0, v: 0 };     // 呆毛（rotation.x）
    var ahogeZ = { x: 0, v: 0 };     // 呆毛（rotation.z）
    var gaitPower = 0;               // 神奇果步态混入 0~1
    var gaitPhase = 0;               // 步态相位（时间驱动，不看是否走路）
    var gaitSquashNow = 0;           // 当前帧步态压扁量（调试/测试用）
    var gaitHopNow = 0;              // 当前帧整个角色直上直下的弹起（局部单位；身/脚/绳一起动）
    var duangAll = [duangS, hopS, jellyS, headS, headNod, hatS, hatTilt, packS, packTilt, scarfX, scarfZ, scarfLift, ahogeX, ahogeZ];
    var lastGrounded = true;
    var lastVy = 0;
    var lastLand = 1.35;
    var lastChop = -1;
    var ignoreLandPulse = false;

    function resetDuang() {
      duangAll.forEach(springReset);
      lastGrounded = true;
      lastVy = 0;
      lastLand = 1.35;
      lastChop = -1;
      ignoreLandPulse = false;
      gaitPower = 0;
      gaitPhase = 0;
      gaitSquashNow = 0;
      gaitHopNow = 0;
    }

    function localToWorld(lx, ly, lz, out) {
      var c = Math.cos(state.yaw);
      var s = Math.sin(state.yaw);
      out.x = state.pos.x + lx * c + lz * s;
      out.y = ly;
      out.z = state.pos.z - lx * s + lz * c;
      return out;
    }

    function socketAt(foot, out) {
      localToWorld(foot.side * 0.16 * K, state.feetY + (hipShown - SOCKET_DROP) * K, 0, out);
      return out;
    }

    function placeFootTarget(foot, out, ahead) {
      var lx = foot.side * 0.2 * K;
      var lz = ahead * K;
      var c = Math.cos(state.yaw);
      var s = Math.sin(state.yaw);
      out.x = state.pos.x + state.velx * 0.1 + lx * c + lz * s;
      out.z = state.pos.z + state.velz * 0.1 - lx * s + lz * c;
      out.y = FOOT_Y;
      return out;
    }

    function beginSwing(foot, ahead, dur) {
      placeFootTarget(foot, foot.to, ahead);
      if (heightAt(foot.to.x, foot.to.z) < 0) return false;
      foot.planted = false;
      foot.swing = 0;
      foot.dur = dur;
      foot.from.copy(foot.pos);
      return true;
    }

    function radiusAt(t, stretch01) {
      var end = THREE.MathUtils.lerp(0.086, 0.064, t) * K;
      var pinch = Math.sin(Math.PI * t) * 0.55 * stretch01;
      var flare = Math.exp(-t * 7) * 0.03 * K;
      return Math.max(0.036 * K, end * (1 - pinch) + flare);
    }

    function updateRope(meshRope, points, stretch01) {
      var radial = RADIAL;
      var count = points.length;
      var pos = meshRope.geometry.attributes.position.array;
      var nrm = meshRope.geometry.attributes.normal.array;
      for (var i = 0; i < count; i++) {
        var tan = ropeTan[i];
        if (i === 0) tan.subVectors(points[1], points[0]);
        else if (i === count - 1) tan.subVectors(points[i], points[i - 1]);
        else tan.subVectors(points[i + 1], points[i - 1]);
        if (tan.lengthSq() < 1e-8) tan.set(0, -1, 0);
        else tan.normalize();
        var ref = Math.abs(tan.dot(_up)) > 0.92 ? _alt : _up;
        var side = ropeN[i];
        side.crossVectors(ref, tan);
        if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
        else side.normalize();
        ropeB[i].crossVectors(tan, side).normalize();
      }
      var p = 0;
      for (var i2 = 0; i2 < count; i2++) {
        var t = i2 / (count - 1);
        var radius = radiusAt(t, stretch01);
        var sd = ropeN[i2];
        var bt = ropeB[i2];
        var point = points[i2];
        for (var j = 0; j < radial; j++) {
          var ang = (j / radial) * Math.PI * 2;
          var cx = Math.cos(ang);
          var sy = Math.sin(ang);
          var nx = sd.x * cx + bt.x * sy;
          var ny = sd.y * cx + bt.y * sy;
          var nz = sd.z * cx + bt.z * sy;
          pos[p] = point.x + nx * radius;
          nrm[p] = nx;
          pos[p + 1] = point.y + ny * radius;
          nrm[p + 1] = ny;
          pos[p + 2] = point.z + nz * radius;
          nrm[p + 2] = nz;
          p += 3;
        }
      }
      meshRope.geometry.attributes.position.needsUpdate = true;
      meshRope.geometry.attributes.normal.needsUpdate = true;
    }

    function reset(pos, floorY, yaw) {
      state.pos.x = pos.x;
      state.pos.z = pos.z;
      state.feetY = floorY;
      state.yaw = yaw;
      state.hip = BASE_HIP;
      hipShown = BASE_HIP;
      stretch = 1;
      headLagX = 0;
      headLagZ = 0;
      // duang：清掉上一段的弹簧和落地/挥砍检测状态，传送/复活后不残留形变或突然抖一下
      resetDuang();
      state.grounded = true;
      state.vy = 0;
      state.land = 0;
      state.charging = false;
      state.charge = 0;
      state.chop = -1;
      state.holdingAxe = false;
      feet.forEach(function (foot) {
        localToWorld(foot.side * 0.2 * K, floorY + FOOT_Y, 0.02 * K, foot.pos);
        if (heightAt(foot.pos.x, foot.pos.z) < 0) {
          foot.pos.x = pos.x;
          foot.pos.z = pos.z;
          foot.pos.y = floorY + FOOT_Y;
        }
        foot.from.copy(foot.pos);
        foot.to.copy(foot.pos);
        foot.planted = true;
        foot.swing = 1;
        foot.yaw = yaw;
        foot.pop = 0;
        foot.sock.copy(foot.pos);
      });
      update(0.016, state);
      // 传送/复活后若 game.js 里还残留上一帧的落地脉冲，下一帧别补抖一下（等它落回 0 再说）
      ignoreLandPulse = true;
    }

    // 落地：把没踩实的脚收到脚下一带
    function landOn(floorY) {
      feet.forEach(function (foot) {
        if (foot.planted) return;
        localToWorld(foot.side * 0.2 * K, floorY + FOOT_Y, 0.03 * K, foot.pos);
        var h = heightAt(foot.pos.x, foot.pos.z);
        if (h < 0) {
          foot.pos.x = state.pos.x;
          foot.pos.z = state.pos.z;
          foot.pos.y = floorY + FOOT_Y;
        } else {
          foot.pos.y = h + FOOT_Y;
        }
        foot.planted = true;
        foot.swing = 1;
        foot.pop = 1;
        foot.yaw = state.yaw;
      });
    }

    function setRingColor(color) {
      ringColor = color;
      feet.forEach(function (f) { f.ring.material.color.setHex(color); });
      chargeRing.material.color.setHex(color);
    }

    function attachAxe(axe) {
      armR.userData.hand.add(axe);
      axe.position.set(0, -0.02, 0.06);
      axe.rotation.set(Math.PI * 0.5, 0, 0);
      axe.scale.setScalar(1 / K);
    }

    function detachAxe(axe) {
      if (axe.parent) axe.parent.remove(axe);
      axe.scale.setScalar(1);
      scene.add(axe);
    }

    function update(dt, s) {
      if (!rig.visible) return;
      state.pos = s.pos;
      state.feetY = s.feetY;
      state.yaw = s.yaw;
      state.speed = s.speed;
      state.velx = s.velx;
      state.velz = s.velz;
      state.moving = s.moving;
      state.grounded = s.grounded;
      state.preset = s.preset;
      state.charging = s.charging;
      state.charge = s.charge;
      state.chop = s.chop === undefined ? -1 : s.chop;
      state.swingStyle = s.swingStyle || 0;
      state.swingVar = s.swingVar || 0;
      state.holdingAxe = s.holdingAxe;
      state.land = s.land;
      state.duangPower = !!s.duangPower;
      state.time += dt;

      // 神奇果步态：吃了之后不管走不走、站不站都一直duang（时间驱动，不靠走路触发）
      gaitPower = THREE.MathUtils.damp(gaitPower, state.duangPower ? 1 : 0, DUANG.GAIT_BLEND_HZ, dt);
      gaitPhase = (gaitPhase + dt * DUANG.GAIT_HZ * 6.283185307179586) % 6.283185307179586;
      var gaitRun = gaitPower;
      var gs = Math.sin(gaitPhase);
      // 直上直下：相位 0 在底(压扁) → π 在顶(拉长)；身/脚/绳整体一起垂直起落，不左右画圆也不脱开
      gaitHopNow = (1 - Math.cos(gaitPhase)) * 0.5 * DUANG.GAIT_HOP * gaitRun;

      // 下蹲（蓄力 / 髋高下降）
      var dip = 0;
      if (state.grounded) dip = Math.min(1, Math.max(0, s.dip || 0));
      var hipTarget = BASE_HIP - dip * 0.12;
      hipShown = THREE.MathUtils.damp(hipShown, hipTarget, 16, dt);

      // 脚
      var stepCount = 0;
      feet.forEach(function (foot, index) {
        var other = feet[1 - index];
        socketAt(foot, foot.sock);
        if (!state.grounded) {
          var distAir = foot.sock.distanceTo(foot.pos);
          if (foot.planted && distAir > state.preset.release * K) foot.planted = false;
          if (foot.planted) {
            var fhA = heightAt(foot.pos.x, foot.pos.z);
            if (fhA >= 0) foot.pos.y = fhA + FOOT_Y;
            return;
          }
          localToWorld(foot.side * 0.14 * K, state.feetY + 0.12 * K, 0.04 * K, hover);
          var k = 1 - Math.exp(-9 * dt);
          foot.pos.x += (hover.x - foot.pos.x) * k;
          foot.pos.y += (hover.y - foot.pos.y) * k;
          foot.pos.z += (hover.z - foot.pos.z) * k;
          foot.yaw = dampAngle(foot.yaw, state.yaw, 10, dt);
          return;
        }
        if (!foot.planted) {
          foot.swing += dt / foot.dur;
          var t = Math.min(foot.swing, 1);
          var e = 1 - Math.pow(1 - t, 3);
          foot.pos.x = foot.from.x + (foot.to.x - foot.from.x) * e;
          foot.pos.z = foot.from.z + (foot.to.z - foot.from.z) * e;
          var fh = heightAt(foot.pos.x, foot.pos.z);
          if (fh < 0) fh = Math.max(0, foot.from.y - FOOT_Y);
          foot.pos.y = fh + FOOT_Y + Math.sin(Math.PI * t) * state.preset.arc * K;
          foot.yaw = dampAngle(foot.yaw, state.yaw, 14, dt);
          if (t >= 1) {
            foot.planted = true;
            foot.pos.x = foot.to.x;
            foot.pos.z = foot.to.z;
            var fh2 = heightAt(foot.pos.x, foot.pos.z);
            foot.pos.y = (fh2 >= 0 ? fh2 : Math.max(0, fh)) + FOOT_Y;
            foot.pop = 1;
            foot.yaw = state.yaw;
            stepCount++;
            if (callbacks.footLand) callbacks.footLand(foot.pos.x, foot.pos.y - FOOT_Y, foot.pos.z, false);
          }
          return;
        }
        // 踩地
        var fhG = heightAt(foot.pos.x, foot.pos.z);
        if (fhG >= 0) foot.pos.y = fhG + FOOT_Y;
        var dist = foot.sock.distanceTo(foot.pos);
        if (state.moving) {
          var otherBusy = !other.planted;
          if (dist > state.preset.release * K * 1.6 || (dist > state.preset.release * K && !otherBusy)) {
            beginSwing(foot, 0.22, state.preset.swing);
          }
        }
      });

      // 拉伸量
      var maxDist = REST;
      feet.forEach(function (foot) {
        if (!foot.planted) return;
        socketAt(foot, foot.sock);
        maxDist = Math.max(maxDist, foot.sock.distanceTo(foot.pos));
      });
      stretch = maxDist / REST;

      // 挥砍姿态：起手（0~0.34）→ 劈下（0.34~0.54）→ 收势
      var ch = state.holdingAxe ? state.chop : -1;
      var style = state.swingStyle ? 1 : 0;
      var svar = state.swingVar || 0;
      var armHold = -0.72;
      // 直劈（style 0）与斜抡（style 1）两种挥法，每次再带一点随机偏摆
      var armWind = (style === 1 ? -2.12 : -2.45) + svar * 0.1;
      var armEnd = (style === 1 ? 0.62 : 0.42) + svar * 0.08;
      var twistAmp = (style === 1 ? 0.52 : 0.36) * (1 + svar * 0.12);
      var armX = armHold;
      var chopLean = 0;
      var chopTwist = 0;
      var chopDrop = 0;
      var chopLunge = 0;
      var windAmt = 0;
      var strikeAmt = 0;
      if (ch >= 0) {
        if (ch < 0.34) {
          var tw = Math.min(1, ch / 0.34);
          var ew = 1 - Math.pow(1 - tw, 3);
          armX = armHold + (armWind - armHold) * ew;
          chopLean = -0.16 * ew;
          chopTwist = twistAmp * ew;
          chopDrop = -0.02 * ew;
          windAmt = ew;
        } else if (ch < 0.54) {
          var tc = Math.min(1, (ch - 0.34) / 0.2);
          var ec = tc * tc;
          armX = armWind + (armEnd - armWind) * ec;
          chopLean = -0.16 + 0.56 * ec;
          chopTwist = twistAmp - twistAmp * 1.95 * ec;
          chopDrop = -0.02 + 0.10 * ec;
          chopLunge = 0.055 * ec;
          windAmt = 1 - ec;
          strikeAmt = ec;
        } else {
          var tr = Math.min(1, (ch - 0.54) / 0.46);
          var er = 1 - Math.pow(1 - tr, 3);
          armX = armEnd + (armHold - armEnd) * er;
          chopLean = 0.40 * (1 - er);
          chopTwist = -twistAmp * 0.95 * (1 - er);
          chopDrop = 0.08 * (1 - er);
          chopLunge = 0.055 * (1 - er);
          strikeAmt = 1 - er;
        }
      }

      // ---- duang：落地/起跳/挥砍/脚步的弹性反馈 + 附件慢半拍（纯视觉，不动骨架世界坐标）----
      var groundedNow = !!state.grounded;
      var vyNow = s.vy || 0;
      var landNow = state.land || 0;
      if (landNow <= 0.6) ignoreLandPulse = false;
      var landHit = 0;
      if (groundedNow && (lastGrounded === false || (landNow > 0.6 && lastLand <= 0.6 && !ignoreLandPulse))) {
        if (lastGrounded === false) {
          // 按落地前的下落速度决定压扁力度：小跳轻一点，满蓄力大跳压满
          var fallSpd = Math.max(0, -lastVy);
          landHit = THREE.MathUtils.clamp(0.4 + fallSpd * 0.09, DUANG.LAND_MIN, 1);
        } else {
          landHit = THREE.MathUtils.clamp(landNow / 1.35, 0.5, 1);
        }
      }
      var takeoffHit = 0;
      // 只有往上跳（vy > 0）才拉长；走出台沿（vy=0 开始下落）不弹
      if (!groundedNow && lastGrounded && vyNow > 0.5) takeoffHit = THREE.MathUtils.clamp(vyNow / 8, 0.3, 1);
      var chopHit = ch >= 0.5 && lastChop < 0.5;

      // 目标形变：空中按 vy 拉伸/压缩；蓄力微蹲横向鼓胀；其余回正
      var duangTarget = 0;
      if (!groundedNow) {
        duangTarget = THREE.MathUtils.clamp(-vyNow * DUANG.AIR_VY_GAIN, -DUANG.AIR_STRETCH_MAX, DUANG.AIR_SQUASH_MAX);
      } else if (state.charging) {
        duangTarget = state.charge * DUANG.CHARGE_SQUASH;
      }

      // 先步进弹簧（沿用上一帧的形变），再把本帧事件（落地/起跳/脚步/挥砍）叠上去；
      // 这样低帧率（10~20fps）下事件那一帧的压扁/拉长也不会被同一帧的弹簧衰减吃掉。
      springTo(duangS, duangTarget, DUANG.BODY_HZ, DUANG.BODY_DAMP, dt);
      var stepK = 0;
      // 神奇果开着时，走路自带的步点弹跳淡出（由「一直duang」接管），避免两套弹跳打架
      if (stepCount > 0 && groundedNow && !landHit) {
        stepK = THREE.MathUtils.clamp(state.speed / 2.2, 0.3, 1) * (1 - gaitPower);
      }
      if (landHit > 0) {
        duangS.x = Math.max(duangS.x, DUANG.LAND_SQUASH * landHit);
        duangS.v = 0;
      }
      if (takeoffHit > 0) {
        duangS.x = Math.min(duangS.x, -DUANG.TAKEOFF_STRETCH * takeoffHit);
        duangS.v = 0;
      }
      if (stepK > 0) duangS.x = Math.max(duangS.x, DUANG.STEP_SQUASH * stepK * (1 + gaitPower * DUANG.GAIT_STEP_BOOST));
      if (chopHit) duangS.x = Math.max(duangS.x, DUANG.CHOP_SQUASH);
      duangS.x = THREE.MathUtils.clamp(duangS.x, DUANG.SQUASH_MIN, DUANG.SQUASH_MAX);

      // 身体主弹簧 + 肚子/附件各自慢半拍跟随（频率比身体低，所以滞后 + 过冲）
      springTo(hopS, 0, DUANG.HOP_HZ, DUANG.HOP_DAMP, dt);
      if (stepK > 0) hopS.x = Math.min(hopS.x, -DUANG.STEP_DIP * stepK * (1 + gaitPower * DUANG.GAIT_STEP_BOOST));
      springTo(jellyS, duangS.x * DUANG.BODY_JIGGLE, DUANG.BODY_JIGGLE_HZ, DUANG.BODY_DAMP, dt);
      springTo(headS, duangS.x * DUANG.HEAD_FOLLOW, DUANG.FOLLOW_HZ, DUANG.FOLLOW_DAMP, dt);
      springTo(headNod, 0, DUANG.HEAD_NOD_HZ, DUANG.HEAD_NOD_DAMP, dt);
      springTo(hatS, duangS.x * DUANG.HAT_FOLLOW, DUANG.FOLLOW_HZ, DUANG.FOLLOW_DAMP, dt);
      springTo(hatTilt, -duangS.x * DUANG.HAT_TILT, DUANG.FOLLOW_HZ, DUANG.FOLLOW_DAMP, dt);
      springTo(packS, duangS.x * DUANG.PACK_FOLLOW, DUANG.FOLLOW_HZ, DUANG.FOLLOW_DAMP, dt);
      springTo(packTilt, -duangS.x * DUANG.PACK_TILT, DUANG.FOLLOW_HZ, DUANG.FOLLOW_DAMP, dt);
      springTo(scarfX, duangS.x * DUANG.SCARF_TILT, DUANG.SCARF_HZ, DUANG.SCARF_DAMP, dt);
      springTo(scarfZ, duangS.x * DUANG.SCARF_SWAY, DUANG.SCARF_HZ, DUANG.SCARF_DAMP, dt);
      springTo(scarfLift, duangS.x * DUANG.SCARF_LIFT, DUANG.SCARF_HZ, DUANG.SCARF_DAMP, dt);
      springTo(ahogeX, -duangS.x * DUANG.AHOGE_TILT, DUANG.AHOGE_HZ, DUANG.AHOGE_DAMP, dt);
      springTo(ahogeZ, duangS.x * DUANG.AHOGE_SWAY, DUANG.AHOGE_HZ, DUANG.AHOGE_DAMP, dt);

      // 事件附加的小冲量（同样放在各自弹簧步进之后，低帧率也看得见）
      if (landHit > 0) headNod.x = Math.max(headNod.x, DUANG.HEAD_NOD_LAND * landHit);
      if (chopHit) {
        // 挥到命中段：头点一下，帽子/背包/围巾/呆毛慢半拍甩一下
        headNod.x += DUANG.HEAD_NOD_CHOP;
        hatTilt.x -= DUANG.HAT_CHOP;
        packTilt.x -= DUANG.PACK_CHOP;
        scarfX.x += DUANG.SCARF_CHOP;
        ahogeX.x -= DUANG.AHOGE_CHOP;
        ahogeZ.x += (style === 1 ? 1 : -0.5) * DUANG.AHOGE_CHOP * 0.6;
      }
      lastGrounded = groundedNow;
      lastVy = vyNow;
      lastLand = landNow;
      lastChop = ch;

      // 身体
      var c = Math.cos(state.yaw);
      var sn = Math.sin(state.yaw);
      var lx = state.velx * c - state.velz * sn;
      var lz = state.velx * sn + state.velz * c;
      headLagX = THREE.MathUtils.damp(headLagX, -lx * 0.02, 6, dt);
      headLagZ = THREE.MathUtils.damp(headLagZ, -lz * 0.035, 6, dt);

      rig.position.set(state.pos.x, state.feetY + gaitHopNow * K, state.pos.z);
      rig.rotation.set(0, state.yaw, 0);

      // duang：躯干绕脚底（rig 原点）压扁/拉长 —— 脚（独立 mesh）与软绳 socket 都不动，不悬空不陷地；
      // 手臂/斧子走 armsRoot：只跟随躯干位置和扭转，不跟着缩放，拿斧子世界大小保持不变。
      // 直上直下的一duang一duang：压扁/拉长 + 整个角色垂直起落（一秒钟一个完整 duang）
      var gaitSq = Math.cos(gaitPhase) * DUANG.GAIT_STEP_SQUASH * gaitRun;
      gaitSquashNow = gaitSq;
      var du = THREE.MathUtils.clamp(duangS.x + gaitSq, DUANG.GAIT_SQUASH_MIN, DUANG.GAIT_SQUASH_MAX);
      var sqx = 1 + du * DUANG.XZ_COMP;
      var sqy = 1 - du;
      var hipY = hipShown + chopDrop;
      body.position.set(0, 0, 0);
      torso.position.y = hipY * sqy;
      torso.position.z = chopLunge * sqx;
      torso.rotation.y = chopTwist;
      torso.scale.set(sqx, sqy, sqx);
      armsRoot.position.set(0, hipY * sqy, chopLunge * sqx);
      armsRoot.rotation.y = chopTwist;
      // 肚子比身体慢半拍再抖一下
      var jg = jellyS.x;
      body.scale.set(1 + jg * 0.5, 1 - jg, 1 + jg * 0.5);
      // 头部
      var breath = Math.sin(state.time * 2.1) * 0.006;
      head.position.set(headLagX, 0.38 + breath + headS.x + Math.sin(gaitPhase - 0.5) * DUANG.GAIT_HEAD_LAG * gaitRun, headLagZ);
      head.rotation.x = windAmt * (-0.10) + strikeAmt * 0.18 + headNod.x + Math.sin(gaitPhase + 0.6) * DUANG.GAIT_HEAD_NOD * gaitRun;
      bodyLean = THREE.MathUtils.damp(bodyLean, THREE.MathUtils.clamp(state.speed * 0.03 + dip * 0.22, 0, 0.3), 8, dt);
      bob.rotation.x = bodyLean + chopLean;
      bob.position.y = hopS.x;
      // 附件：慢半拍跟着弹（相对根节点的小位移/小角度，弹簧回正）
      hatRig.position.set(0, hatS.x + Math.sin(gaitPhase - 0.4) * DUANG.GAIT_HAT_BOB * gaitRun, 0);
      hatRig.rotation.x = hatTilt.x;
      packRig.position.set(0, packS.x + Math.sin(gaitPhase - 0.7) * DUANG.GAIT_PACK_BOB * gaitRun, 0);
      packRig.rotation.x = packTilt.x;
      ahogeRig.rotation.x = ahogeX.x + Math.sin(state.time * 1.9) * 0.02 + Math.sin(gaitPhase + 0.5) * DUANG.GAIT_AHOGE_AMP * gaitRun;
      ahogeRig.rotation.z = ahogeZ.x + Math.sin(state.time * 2.4 + 0.4) * 0.025;
      armL.position.set(-0.27, 0.08, 0.02);
      armR.position.set(0.27, 0.08, 0.02);

      // 眨眼
      blinkAt -= dt;
      if (blinkAt <= 0) {
        blink = 0.11;
        blinkAt = 2.2 + Math.random() * 3;
      }
      var eyeScaleY = blink > 0 ? 0.15 : 1;
      if (blink > 0) blink -= dt;
      eyes.forEach(function (e) {
        e.white.scale.y = 1.18 * eyeScaleY;
        e.pupil.scale.y = 1.12 * eyeScaleY;
        e.shine.visible = eyeScaleY > 0.5;
      });

      // 每只脚的绳子、鞋、手臂、光环
      feet.forEach(function (foot) {
        socketAt(foot, foot.sock);
        var dist = foot.sock.distanceTo(foot.pos);
        var stretch01 = THREE.MathUtils.clamp((dist - REST) / Math.max(0.2 * K, state.preset.release * K - REST), 0, 1);
        var slack = THREE.MathUtils.clamp(1 - (dist - REST) / (0.55 * K), 0, 1);
        ankle.copy(foot.pos);
        knee.copy(foot.sock).lerp(ankle, 0.45);
        knee.y -= 0.14 * K * slack;
        knee.x += foot.side * c * 0.06 * K * slack;
        knee.z += -foot.side * sn * 0.06 * K * slack;
        for (var p = 0; p < P; p++) {
          var tp = p / (P - 1);
          var u = 1 - tp;
          var pt = curvePts[p];
          pt.set(
            u * u * foot.sock.x + 2 * u * tp * knee.x + tp * tp * ankle.x,
            u * u * foot.sock.y + 2 * u * tp * knee.y + tp * tp * ankle.y,
            u * u * foot.sock.z + 2 * u * tp * knee.z + tp * tp * ankle.z
          );
        }
        updateRope(foot.rope, curvePts, stretch01);
        foot.rope.position.y = gaitHopNow * K;
        foot.pop = Math.max(0, foot.pop - dt * 6);
        var pop = foot.pop * 0.16 * (1 + gaitPower * 0.8);
        foot.mesh.position.set(foot.pos.x, foot.pos.y + gaitHopNow * K, foot.pos.z);
        foot.mesh.rotation.set(0, foot.yaw, 0);
        foot.mesh.scale.set(K * (1 + pop), K * (1 - pop * 0.25), K * (1 + pop * 0.3));
        // 黏度光环
        var showRing = state.grounded && foot.planted;
        foot.ring.visible = showRing;
        if (showRing) {
          var fhR = heightAt(foot.pos.x, foot.pos.z);
          foot.ring.position.set(foot.pos.x, (fhR >= 0 ? fhR : foot.pos.y - FOOT_Y) + 0.025, foot.pos.z);
          var pulse = 0.55 + 0.2 * Math.sin(state.time * 4 + foot.side) + gaitPower * 0.22 * Math.abs(gs);
          foot.ring.material.opacity = state.preset.id === 'quick' ? 0.28 : pulse;
        }
      });

      // 手臂：持斧手走挥砍曲线，另一只手做配重
      var lift = state.grounded ? 0 : 0.8;
      var swingL = 0;
      var swingR = 0;
      [0, 1].forEach(function (fi) {
        var ft = feet[fi];
        var fz = (ft.pos.x - state.pos.x) * sn + (ft.pos.z - state.pos.z) * c;
        var sw = THREE.MathUtils.clamp(-fz * 0.35, -0.24, 0.24);
        if (ft.side < 0) swingL = sw; else swingR = sw;
      });
      if (state.holdingAxe) {
        armR.rotation.z = 0.42 + windAmt * (style === 1 ? 0.46 : 0.16) - strikeAmt * (style === 1 ? 0.02 : 0.08);
        armR.rotation.x = armX + swingR * 0.3 - lift - Math.abs(gs) * DUANG.GAIT_ARM_AMP * 0.7 * gaitRun;
        armL.rotation.x = armL.userData.restX + swingL - lift + windAmt * (-0.62) + strikeAmt * 1.35 - Math.abs(gs) * DUANG.GAIT_ARM_AMP * gaitRun;
        armL.rotation.z = armL.userData.side * 0.18 - windAmt * 0.26 + strikeAmt * 0.12;
      } else if (state.charging) {
        [armL, armR].forEach(function (arm) {
          arm.rotation.z = arm.userData.side * 0.35;
          arm.rotation.x = arm.userData.restX - 0.55 * state.charge - lift;
        });
      } else {
        armL.rotation.z = armL.userData.side * 0.18;
        armR.rotation.z = armR.userData.side * 0.18;
        armL.rotation.x = armL.userData.restX + swingL - lift - Math.abs(gs) * DUANG.GAIT_ARM_AMP * gaitRun;
        armR.rotation.x = armR.userData.restX + swingR - lift - Math.abs(gs) * DUANG.GAIT_ARM_AMP * gaitRun;
      }

      // 挥砍拖尾
      swingFx.visible = ch >= 0.34 && ch < 0.60;
      if (swingFx.visible) {
        var tf = Math.min(1, Math.max(0, (ch - 0.34) / 0.26));
        swingFx.material.opacity = Math.sin(Math.min(1, tf * 1.15) * Math.PI) * 0.55;
        swingFx.scale.setScalar(0.85 + tf * 0.3);
      }
      // 围巾随风飘 + duang 滞后（在原有摆动上叠自己的 spring）
      scarfTail.position.y = 0.16 + scarfLift.x;
      scarfTail.rotation.x = 0.25 + Math.sin(state.time * 2.6) * 0.08 + Math.min(0.25, state.speed * 0.02) + scarfX.x +
        gaitRun * Math.sin(gaitPhase + 0.7) * DUANG.GAIT_SCARF_AMP;
      scarfTail.rotation.z = -0.2 + Math.sin(state.time * 3.3 + 0.6) * 0.07 + scarfZ.x;

      // 蓄力环
      chargeRing.visible = state.charging && state.grounded;
      if (chargeRing.visible) {
        chargeRing.position.set(state.pos.x, state.feetY + 0.035, state.pos.z);
        var sc = K * (0.55 + state.charge * 1.05);
        chargeRing.scale.setScalar(sc);
        chargeRing.material.opacity = 0.28 + state.charge * 0.55;
      }
    }

    function setVisible(v) {
      rig.visible = v;
      feet.forEach(function (foot) {
        foot.mesh.visible = v;
        foot.rope.visible = v;
        foot.ring.visible = v;
      });
      if (!v) chargeRing.visible = false;
    }

    return {
      rig: rig,
      body: body,
      head: head,
      armL: armL,
      armR: armR,
      feet: feet,
      reset: reset,
      landOn: landOn,
      setVisible: setVisible,
      update: update,
      setRingColor: setRingColor,
      attachAxe: attachAxe,
      detachAxe: detachAxe,
      onFootLand: function (fn) { callbacks.footLand = fn; },
      stretch: function () { return stretch; },
      duangInfo: function () { return { power: gaitPower, phase: gaitPhase, squash: gaitSquashNow, hop: gaitHopNow }; },
      state: state
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
