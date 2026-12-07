/* 卡牌战斗 · 程序化音效（零外部资源 / 零依赖）
   页面直接 <script src="sfx.js"></script>，之后 window.CF_SFX.play('hit')。

   - 浏览器自动播放限制：AudioContext 只在 unlock() 时创建。
     首次 pointerdown / keydown（capture + 一次性）会自动 unlock()，
     也可以在真实手势里显式调用 CF_SFX.unlock()。play() 不会擅自创建。
   - Node / 没有 window / 没有 AudioContext：所有 API 都静默安全、不抛错
     （test-sfx.js 直接 require 本文件即可，不需要 DOM）。
   - 静音状态存 localStorage 键 'cf.muted.v1'（'1' 表示静音）；读写失败静默。
   - 页面若有 #btnMute，自动绑定点击切换，并同步按钮文本 🔊/🔇 与 aria-pressed。
*/
(function (root) {
  'use strict';

  const win = root && root.window ? root.window : null;
  if (!win) return;

  const MUTE_KEY = 'cf.muted.v1';

  /* ---------------- 状态 ---------------- */

  let AC = null;          // AudioContext；只在 unlock() 里创建
  let acDead = false;     // 构造失败过：不再重试（重复 unlock 也安全）
  let muted = false;
  let gestureTarget = null;
  let muteBtn = null;

  try {
    const ls = win.localStorage;
    if (ls && typeof ls.getItem === 'function') muted = ls.getItem(MUTE_KEY) === '1';
  } catch {
    /* localStorage 被禁用 / 抛异常：按未静音处理 */
  }

  /* ---------------- 基础音频 ---------------- */

  function clampVol(v) {
    if (!(v > 0)) return 0.04;
    return Math.min(0.06, Math.max(0.02, v));
  }

  function resumeCtx() {
    try {
      if (AC && AC.state === 'suspended' && typeof AC.resume === 'function') {
        const p = AC.resume();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      }
    } catch {
      /* 忽略音频错误 */
    }
  }

  function ensureCtx() {
    if (AC && AC.state === 'closed') AC = null;
    if (AC) {
      resumeCtx();
      return AC;
    }
    if (acDead) return null;
    let Ctor = null;
    try {
      Ctor = win.AudioContext || win.webkitAudioContext || null;
    } catch {
      Ctor = null;
    }
    if (typeof Ctor !== 'function') {
      acDead = true;
      return null;
    }
    try {
      AC = new Ctor();
    } catch {
      AC = null;
      acDead = true;
      return null;
    }
    if (!AC) {
      acDead = true;
      return null;
    }
    resumeCtx();
    return AC;
  }

  /* 一个振荡器音：freq → endFreq（可省略），指数包络，音量压在 0.02–0.06 */
  function tone(freq, dur, type, vol, endFreq, delay) {
    const a = AC;
    if (!a) return;
    try {
      const t0 = a.currentTime + (delay || 0);
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = type || 'triangle';
      const f0 = Math.max(20, Number(freq) || 440);
      o.frequency.setValueAtTime(f0, t0);
      if (endFreq && endFreq !== f0) {
        o.frequency.exponentialRampToValueAtTime(Math.max(20, Number(endFreq) || f0), t0 + dur);
      }
      const peak = clampVol(vol);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.015, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(a.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.03);
    } catch {
      /* 部分浏览器 / 已销毁的 context：静默 */
    }
  }

  /* 短噪声：createBuffer 白噪声 → lowpass → 快速衰减（打击感） */
  function noise(dur, vol, delay, cutoff) {
    const a = AC;
    if (!a) return;
    try {
      const d = Math.max(0.02, Number(dur) || 0.06);
      const sr = a.sampleRate || 44100;
      const len = Math.max(1, Math.floor(sr * d));
      const buf = a.createBuffer(1, len, sr);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

      const src = a.createBufferSource();
      src.buffer = buf;
      const lp = a.createBiquadFilter();
      lp.type = 'lowpass';
      const t0 = a.currentTime + (delay || 0);
      try {
        lp.frequency.setValueAtTime(Math.max(200, Number(cutoff) || 900), t0);
      } catch {
        /* 忽略 */
      }
      const g = a.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(clampVol(vol == null ? 0.03 : vol), t0 + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      src.connect(lp);
      lp.connect(g);
      g.connect(a.destination);
      src.start(t0);
      src.stop(t0 + d + 0.02);
    } catch {
      /* 忽略音频错误 */
    }
  }

  /* ---------------- 音名表 ---------------- */

  const SFX = {
    /* 按钮 / 切页 */
    ui: function () { tone(660, 0.06, 'triangle', 0.035, 880); },
    /* 选中卡牌 / 目标 */
    pick: function () { tone(520, 0.07, 'triangle', 0.04); },
    /* 挥击 / 出手 */
    swing: function () { tone(220, 0.07, 'sawtooth', 0.035, 120); },
    /* 普攻命中 */
    hit: function () {
      tone(150, 0.05, 'square', 0.045, 90);
      noise(0.06, 0.03, 0, 800);
    },
    /* 暴击 */
    crit: function () {
      tone(520, 0.09, 'square', 0.05, 340);
      noise(0.12, 0.04, 0, 1400);
    },
    /* 治疗：520 / 660 / 784 琶音 */
    heal: function () {
      tone(520, 0.09, 'triangle', 0.04, 0, 0);
      tone(660, 0.09, 'triangle', 0.04, 0, 0.08);
      tone(784, 0.12, 'triangle', 0.04, 0, 0.16);
    },
    /* 怒气技能：220 → 840 长滑音 + 噪声 */
    skill: function () {
      tone(220, 0.35, 'sawtooth', 0.045, 840);
      noise(0.2, 0.03, 0.02, 1200);
    },
    /* 怒气攒满提示：880 / 1320 */
    rageReady: function () {
      tone(880, 0.08, 'triangle', 0.045, 0, 0);
      tone(1320, 0.1, 'triangle', 0.045, 0, 0.09);
    },
    /* 胜利：523 / 659 / 784 / 1046 琶音 */
    victory: function () {
      tone(523, 0.12, 'triangle', 0.045, 0, 0);
      tone(659, 0.12, 'triangle', 0.045, 0, 0.1);
      tone(784, 0.14, 'triangle', 0.045, 0, 0.2);
      tone(1046, 0.22, 'triangle', 0.045, 0, 0.32);
    },
    /* 失败：220 → 80 下沉 */
    defeat: function () { tone(220, 0.4, 'sawtooth', 0.05, 80); },
    /* 回合开始 */
    round: function () { tone(440, 0.1, 'triangle', 0.04); },
  };

  /* ---------------- 对外 API ---------------- */

  function play(name) {
    if (muted) return;                        // 静音：直接不响
    if (!AC || AC.state === 'closed') return; // 未解锁 / 无 AudioContext：静默
    resumeCtx();
    if (typeof name !== 'string') return;
    if (!Object.prototype.hasOwnProperty.call(SFX, name)) return; // 不认识的名字静默
    try {
      SFX[name]();
    } catch {
      /* 忽略音频错误 */
    }
  }

  function ready() {
    return !!(AC && AC.state !== 'closed');
  }

  function unlock() {
    try {
      ensureCtx();
    } catch {
      /* 忽略音频错误 */
    }
    unbindGesture();
    return ready();
  }

  function isMuted() {
    return muted;
  }

  function persistMute() {
    try {
      const ls = win.localStorage;
      if (ls && typeof ls.setItem === 'function') ls.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      /* localStorage 不可用：静默 */
    }
  }

  function syncMuteBtn() {
    if (!muteBtn) return;
    try {
      muteBtn.textContent = muted ? '🔇' : '🔊';
      if (typeof muteBtn.setAttribute === 'function') {
        muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      }
    } catch {
      /* 忽略 DOM 错误 */
    }
  }

  function toggleMute() {
    muted = !muted;
    persistMute();
    syncMuteBtn();
    if (!muted && ready()) {
      try { SFX.ui(); } catch { /* 忽略 */ }
    }
    return muted;
  }

  /* ---------------- 首次手势自动解锁 ---------------- */

  const GESTURES = ['pointerdown', 'keydown'];

  function onFirstGesture() {
    try {
      unlock();
    } catch {
      /* 忽略 */
    }
  }

  function unbindGesture() {
    const target = gestureTarget;
    if (!target) return;
    gestureTarget = null;
    for (let i = 0; i < GESTURES.length; i++) {
      const ev = GESTURES[i];
      try { target.removeEventListener(ev, onFirstGesture, true); } catch { /* 忽略 */ }
      try { target.removeEventListener(ev, onFirstGesture, { capture: true }); } catch { /* 忽略 */ }
    }
  }

  function bindGesture() {
    if (gestureTarget) return;
    const doc = win.document;
    let target = null;
    try {
      if (doc && typeof doc.addEventListener === 'function') target = doc;
      else if (typeof win.addEventListener === 'function') target = win;
    } catch {
      target = null;
    }
    if (!target) return;
    gestureTarget = target;
    for (let i = 0; i < GESTURES.length; i++) {
      const ev = GESTURES[i];
      try {
        target.addEventListener(ev, onFirstGesture, { capture: true, once: true, passive: true });
      } catch {
        try { target.addEventListener(ev, onFirstGesture, true); } catch { /* 忽略 */ }
      }
    }
  }

  /* ---------------- #btnMute 绑定 ---------------- */

  function onMuteClick(ev) {
    try {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    } catch {
      /* 忽略 */
    }
    toggleMute();
  }

  function bindMuteButton() {
    if (muteBtn) return true;
    const doc = win.document;
    if (!doc || typeof doc.getElementById !== 'function') return false;
    let el = null;
    try {
      el = doc.getElementById('btnMute');
    } catch {
      el = null;
    }
    if (!el) return false;
    muteBtn = el;
    try {
      if (typeof el.addEventListener === 'function') el.addEventListener('click', onMuteClick);
    } catch {
      /* 忽略 DOM 错误 */
    }
    syncMuteBtn();
    return true;
  }

  function initMuteButton() {
    if (bindMuteButton()) return;
    const doc = win.document;
    if (!doc || typeof doc.addEventListener !== 'function') return;
    let state = '';
    try {
      state = doc.readyState || '';
    } catch {
      state = '';
    }
    // 脚本在 <head> 里、按钮还没解析出来：等 DOMContentLoaded 再试一次
    if (state === 'loading') {
      try {
        doc.addEventListener('DOMContentLoaded', function onReady() {
          try { bindMuteButton(); } catch { /* 忽略 */ }
        }, { once: true });
      } catch {
        try {
          doc.addEventListener('DOMContentLoaded', function onReady() {
            try { bindMuteButton(); } catch { /* 忽略 */ }
          });
        } catch {
          /* 忽略 */
        }
      }
    }
  }

  /* ---------------- 初始化 ---------------- */

  bindGesture();
  initMuteButton();

  const CF_SFX = {
    play: play,
    unlock: unlock,
    toggleMute: toggleMute,
    isMuted: isMuted,
    ready: ready,
    MUTE_KEY: MUTE_KEY,
  };

  try {
    win.CF_SFX = CF_SFX;
  } catch {
    /* window 被冻结等极端情况：静默 */
  }

  // Node 下 require('./sfx.js') 也能拿到同一份 API（浏览器无 module，忽略）
  if (typeof module !== 'undefined' && module && module.exports) {
    module.exports = CF_SFX;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
