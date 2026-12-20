// 黏脚小岛 · 角色：软绳腿、探险帽、围巾、背包、表情
(function (root) {
  'use strict';
  var SF = root.SF = root.SF || {};
  var THREE = root.THREE;

  function dampAngle(current, target, lambda, dt) {
    var diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + diff * (1 - Math.exp(-lambda * dt));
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
    bob.add(torso);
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
    var pack = mesh(new THREE.BoxGeometry(0.3, 0.34, 0.16), mat.pack, 0, 0.04, -0.3);
    torso.add(pack);
    var packFlap = mesh(new THREE.BoxGeometry(0.32, 0.1, 0.17), mat.packDark, 0, 0.16, -0.3);
    torso.add(packFlap);
    var roll = mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.34, 10), mat.scarf, 0, 0.25, -0.33);
    roll.rotation.z = Math.PI / 2;
    torso.add(roll);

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
    // 帽子：帽檐 + 帽顶 + 帽带
    var hatBrim = mesh(new THREE.CylinderGeometry(0.37, 0.38, 0.028, 24), mat.hat, 0, 0.31, 0.01);
    head.add(hatBrim);
    var hatCrown = mesh(new THREE.CylinderGeometry(0.17, 0.215, 0.17, 20), mat.hat, 0, 0.4, 0.01);
    head.add(hatCrown);
    var hatBand = mesh(new THREE.CylinderGeometry(0.221, 0.226, 0.045, 20), mat.hatBand, 0, 0.34, 0.01);
    head.add(hatBand);
    var hatTop = mesh(new THREE.SphereGeometry(0.17, 16, 10), mat.hat, 0, 0.48, 0.01, 1, 0.35, 1);
    head.add(hatTop);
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
      torso.add(arm);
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
      state.time += dt;

      // 下蹲（蓄力 / 髋高下降）
      var dip = 0;
      if (state.grounded) dip = Math.min(1, Math.max(0, s.dip || 0));
      var hipTarget = BASE_HIP - dip * 0.12;
      hipShown = THREE.MathUtils.damp(hipShown, hipTarget, 16, dt);

      // 脚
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

      // 身体
      var c = Math.cos(state.yaw);
      var sn = Math.sin(state.yaw);
      var lx = state.velx * c - state.velz * sn;
      var lz = state.velx * sn + state.velz * c;
      headLagX = THREE.MathUtils.damp(headLagX, -lx * 0.02, 6, dt);
      headLagZ = THREE.MathUtils.damp(headLagZ, -lz * 0.035, 6, dt);

      rig.position.set(state.pos.x, state.feetY, state.pos.z);
      rig.rotation.set(0, state.yaw, 0);

      var land = state.land || 0;
      var sq = land * 0.14;
      var rise = state.grounded ? 0 : THREE.MathUtils.clamp((s.vy || 0) * 0.03, -0.08, 0.12);
      var sx = Math.max(0.72, 1 + sq - rise);
      var sy = Math.max(0.72, 1 - sq + rise);
      body.position.set(0, 0, 0);
      torso.position.y = hipShown + chopDrop;
      torso.position.z = chopLunge;
      torso.rotation.y = chopTwist;
      body.scale.set(sx, sy, sx);
      // 头部
      var breath = Math.sin(state.time * 2.1) * 0.006;
      head.position.set(headLagX, 0.38 + breath, headLagZ);
      head.rotation.x = windAmt * (-0.10) + strikeAmt * 0.18;
      bodyLean = THREE.MathUtils.damp(bodyLean, THREE.MathUtils.clamp(state.speed * 0.03 + dip * 0.22, 0, 0.3), 8, dt);
      bob.rotation.x = bodyLean + chopLean;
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
        foot.pop = Math.max(0, foot.pop - dt * 6);
        var pop = foot.pop * 0.16;
        foot.mesh.position.set(foot.pos.x, foot.pos.y, foot.pos.z);
        foot.mesh.rotation.set(0, foot.yaw, 0);
        foot.mesh.scale.set(K * (1 + pop), K * (1 - pop * 0.25), K * (1 + pop * 0.3));
        // 黏度光环
        var showRing = state.grounded && foot.planted;
        foot.ring.visible = showRing;
        if (showRing) {
          var fhR = heightAt(foot.pos.x, foot.pos.z);
          foot.ring.position.set(foot.pos.x, (fhR >= 0 ? fhR : foot.pos.y - FOOT_Y) + 0.025, foot.pos.z);
          var pulse = 0.55 + 0.2 * Math.sin(state.time * 4 + foot.side);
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
        armR.rotation.x = armX + swingR * 0.3 - lift;
        armL.rotation.x = armL.userData.restX + swingL - lift + windAmt * (-0.62) + strikeAmt * 1.35;
        armL.rotation.z = armL.userData.side * 0.18 - windAmt * 0.26 + strikeAmt * 0.12;
      } else if (state.charging) {
        [armL, armR].forEach(function (arm) {
          arm.rotation.z = arm.userData.side * 0.35;
          arm.rotation.x = arm.userData.restX - 0.55 * state.charge - lift;
        });
      } else {
        armL.rotation.z = armL.userData.side * 0.18;
        armR.rotation.z = armR.userData.side * 0.18;
        armL.rotation.x = armL.userData.restX + swingL - lift;
        armR.rotation.x = armR.userData.restX + swingR - lift;
      }

      // 挥砍拖尾
      swingFx.visible = ch >= 0.34 && ch < 0.60;
      if (swingFx.visible) {
        var tf = Math.min(1, Math.max(0, (ch - 0.34) / 0.26));
        swingFx.material.opacity = Math.sin(Math.min(1, tf * 1.15) * Math.PI) * 0.55;
        swingFx.scale.setScalar(0.85 + tf * 0.3);
      }
      // 围巾随风飘
      scarfTail.rotation.x = 0.25 + Math.sin(state.time * 2.6) * 0.08 + Math.min(0.25, state.speed * 0.02);
      scarfTail.rotation.z = -0.2 + Math.sin(state.time * 3.3 + 0.6) * 0.07;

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
      state: state
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
