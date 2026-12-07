/* 卡牌战斗 · sfx.js 单测（零依赖 Node）
   运行：node games/cardfight/test-sfx.js

   sfx.js 是浏览器脚本：加载时从 window.localStorage 读静音状态、往 window 上挂
   CF_SFX。测试用内存 localStorage stub 顶到 global.window 上，再 require；
   每个用例都清掉 sfx.js 的模块缓存并换一个新 window，保证互不影响。
   没有 AudioContext 也不允许抛错（Node 就是这种情况）。 */

const SFX_PATH = require.resolve('./sfx.js');
const MUTE_KEY = 'cf.muted.v1';
const ALL_NAMES = ['ui', 'pick', 'swing', 'hit', 'crit', 'heal', 'skill', 'rageReady', 'victory', 'defeat', 'round'];

let pass = 0;
let fail = 0;

function check(name, cond) {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.error('FAIL', name);
  }
}

function doesNotThrow(name, fn) {
  try {
    fn();
    pass += 1;
  } catch (e) {
    fail += 1;
    console.error('FAIL', name, '-', e && e.message ? e.message : String(e));
  }
}

/* ---------------- 隔离道具 ---------------- */

function makeStore(seed) {
  const data = Object.create(null);
  if (seed) Object.keys(seed).forEach(function (k) { data[k] = String(seed[k]); });
  const writes = [];
  return {
    data: data,
    writes: writes,
    getItem: function (k) {
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
    },
    setItem: function (k, v) { data[k] = String(v); writes.push(k); },
    removeItem: function (k) { delete data[k]; },
    clear: function () { Object.keys(data).forEach(function (k) { delete data[k]; }); },
  };
}

function makeThrowingStore() {
  return {
    getItem: function () { throw new Error('localStorage blocked'); },
    setItem: function () { throw new Error('localStorage blocked'); },
    removeItem: function () { throw new Error('localStorage blocked'); },
    clear: function () { throw new Error('localStorage blocked'); },
  };
}

/* 假 document / 按钮：只实现 sfx.js 用到的那几个方法 */
function makeFakeDoc(opts) {
  opts = opts || {};
  const listeners = Object.create(null);
  const doc = {
    readyState: opts.readyState || 'complete',
    listeners: listeners,
    getElementById: function (id) {
      if (id !== 'btnMute') return null;
      return opts.getButton ? opts.getButton() : (opts.button || null);
    },
    addEventListener: function (type, fn) {
      (listeners[type] || (listeners[type] = [])).push(fn);
    },
    removeEventListener: function (type, fn) {
      const arr = listeners[type];
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    fire: function (type, ev) {
      const arr = (listeners[type] || []).slice();
      for (let i = 0; i < arr.length; i++) {
        try { arr[i](ev || { type: type }); } catch (e) { /* 记录由用例断言 */ }
      }
    },
  };
  return doc;
}

function makeFakeButton() {
  const listeners = Object.create(null);
  const btn = {
    textContent: '',
    attrs: Object.create(null),
    addEventListener: function (type, fn) {
      (listeners[type] || (listeners[type] = [])).push(fn);
    },
    removeEventListener: function () {},
    setAttribute: function (k, v) { btn.attrs[k] = String(v); },
    getAttribute: function (k) {
      return Object.prototype.hasOwnProperty.call(btn.attrs, k) ? btn.attrs[k] : null;
    },
    fire: function (type) {
      const arr = (listeners[type] || []).slice();
      for (let i = 0; i < arr.length; i++) arr[i]({ type: type, preventDefault: function () {} });
    },
  };
  return btn;
}

/* 极简 AudioContext：只记录创建次数和发声次数，用来验解锁与静音门控 */
function makeFakeCtx() {
  const state = { created: 0, oscillators: [], noiseBuffers: 0, resumed: 0 };

  function makeNode() {
    return {
      type: '',
      connect: function () {},
      start: function () {},
      stop: function () {},
      frequency: {
        setValueAtTime: function () {},
        exponentialRampToValueAtTime: function () {},
      },
      gain: {
        setValueAtTime: function () {},
        exponentialRampToValueAtTime: function () {},
      },
      buffer: null,
    };
  }

  function FakeAudioContext() {
    state.created += 1;
    this.state = 'running';
    this.sampleRate = 44100;
    this.currentTime = 0;
    this.destination = {};
    this.createOscillator = function () {
      const o = makeNode();
      state.oscillators.push(o);
      return o;
    };
    this.createGain = function () { return makeNode(); };
    this.createBuffer = function (channels, length) {
      state.noiseBuffers += 1;
      return { getChannelData: function () { return new Float32Array(length); } };
    };
    this.createBufferSource = function () { return makeNode(); };
    this.createBiquadFilter = function () { return makeNode(); };
    this.resume = function () { state.resumed += 1; return Promise.resolve(); };
  }

  return { Ctx: FakeAudioContext, state: state };
}

/* 清模块缓存 + 换 window + 重新 require（模拟一次全新页面加载） */
function boot(opts) {
  opts = opts || {};
  delete require.cache[SFX_PATH];
  let win = opts.win;
  let store = opts.store;
  if (!win) {
    store = store === undefined ? makeStore(opts.seed) : store;
    win = { localStorage: store };
    if (opts.document) win.document = opts.document;
  } else if (store === undefined) {
    store = win.localStorage;
  }
  global.window = win;
  require(SFX_PATH);
  return { win: win, store: store, api: win.CF_SFX, mod: require(SFX_PATH) };
}

/* ================= 1. API 挂载 ================= */

const A = boot();
check('window.CF_SFX 已挂载', !!A.api && typeof A.api === 'object');
['play', 'unlock', 'toggleMute', 'isMuted', 'ready'].forEach(function (k) {
  check('CF_SFX.' + k + ' 是函数', typeof A.api[k] === 'function');
});
check('require() 返回值就是同一份 API（Node 兼容）', A.mod === A.api);
check('静音键为 cf.muted.v1', A.api.MUTE_KEY === 'cf.muted.v1');

/* ================= 2. 无 AudioContext：全部安全 ================= */

const B = boot();
check('无 AudioContext 时 ready() === false', B.api.ready() === false);
doesNotThrow('无 AudioContext 时 unlock() 不抛', function () { B.api.unlock(); });
doesNotThrow('无 AudioContext 时 unlock() 重复调用不抛', function () {
  B.api.unlock();
  B.api.unlock();
});
check('unlock() 后仍无 AudioContext：ready() === false', B.api.ready() === false);

ALL_NAMES.forEach(function (name) {
  doesNotThrow("无 AudioContext 时 play('" + name + "') 不抛", function () { B.api.play(name); });
});

doesNotThrow("play('not-a-sound') 未知名字静默", function () { B.api.play('not-a-sound'); });
doesNotThrow('play() 缺参数 / 非字符串静默', function () {
  B.api.play();
  B.api.play(null);
  B.api.play(123);
  B.api.play({});
});
check('不发声时静音状态不受影响', B.api.isMuted() === false);

/* ================= 3. 静音状态 + 持久化 ================= */

const C = boot();
check('isMuted() 初始 false', C.api.isMuted() === false);

check('toggleMute() 第一次返回 true', C.api.toggleMute() === true);
check('toggleMute() 后 isMuted() === true', C.api.isMuted() === true);
check("toggleMute() 写入 cf.muted.v1='1'", C.store.getItem(MUTE_KEY) === '1');

check('toggleMute() 第二次返回 false', C.api.toggleMute() === false);
check('toggleMute() 后 isMuted() === false', C.api.isMuted() === false);
check("取消静音写入 cf.muted.v1='0'", C.store.getItem(MUTE_KEY) === '0');

// 换新 window、清模块缓存重新加载：同一份 localStorage 数据要能读回
const persistStore = makeStore();
const P1 = boot({ store: persistStore });
P1.api.toggleMute(); // 静音，写入 '1'
check('第一次加载后 store 里是 1', persistStore.getItem(MUTE_KEY) === '1');

const P2 = boot({ store: persistStore });
check('新 window 重新 require 读回 muted=true', P2.api.isMuted() === true);
P2.api.toggleMute(); // 取消静音，写入 '0'

const P3 = boot({ store: persistStore });
check('取消静音后重新 require 读回 muted=false', P3.api.isMuted() === false);

const seeded = boot({ seed: { 'cf.muted.v1': '1' } });
check('存档 seed cf.muted.v1=1 时初始静音', seeded.api.isMuted() === true);

// localStorage 抛异常：加载和切换都不能炸
let throwing = null;
doesNotThrow('localStorage 抛异常时仍能加载 sfx.js', function () {
  throwing = boot({ store: makeThrowingStore() });
});
if (throwing) {
  check('localStorage 抛异常时 isMuted() 默认 false', throwing.api.isMuted() === false);
  doesNotThrow('localStorage 抛异常时 toggleMute() 不抛', function () { throwing.api.toggleMute(); });
  check('localStorage 抛异常时 toggleMute() 仍返回 true', throwing.api.isMuted() === true);
}

// 完全没有 localStorage 属性
const noStore = boot({ win: {} });
check('没有 localStorage 时 isMuted() 默认 false', noStore.api.isMuted() === false);
doesNotThrow('没有 localStorage 时 toggleMute() 不抛', function () { noStore.api.toggleMute(); });

/* ================= 4. 首次手势自动解锁 + 只建一个 AudioContext ================= */

const fake = makeFakeCtx();
const gDoc = makeFakeDoc();
const G = boot({ win: { localStorage: makeStore(), AudioContext: fake.Ctx, document: gDoc } });

check('加载时未创建 AudioContext', fake.state.created === 0);
check('未解锁时 ready() === false', G.api.ready() === false);
doesNotThrow('未解锁时 play(ui) 不抛', function () { G.api.play('ui'); });
check('未解锁时 play 不发声', fake.state.oscillators.length === 0);

gDoc.fire('pointerdown');
check('首次 pointerdown 自动 unlock：ready() === true', G.api.ready() === true);
check('首次 pointerdown 只创建一个 AudioContext', fake.state.created === 1);

gDoc.fire('keydown');
G.api.unlock();
G.api.unlock();
check('后续手势 / 重复 unlock 不重建 AudioContext', fake.state.created === 1);

G.api.play('hit');
check('解锁后 play(hit) 有振荡器 + 噪声', fake.state.oscillators.length === 1 && fake.state.noiseBuffers === 1);
G.api.play('not-a-sound');
G.api.play(null);
check('未知名字不发声', fake.state.oscillators.length === 1 && fake.state.noiseBuffers === 1);

const beforeMute = fake.state.oscillators.length;
check('toggleMute() 返回 true', G.api.toggleMute() === true);
G.api.play('crit');
check('静音时 play 不发声', fake.state.oscillators.length === beforeMute);

G.api.toggleMute(); // 取消静音
const afterUnmute = fake.state.oscillators.length;
G.api.play('round');
check('取消静音后 play 恢复发声', fake.state.oscillators.length === afterUnmute + 1);

/* ================= 5. #btnMute 绑定 ================= */

// 5.1 按钮已存在（脚本在 DOM 之后就绪）
const btn = makeFakeButton();
const bDoc = makeFakeDoc({ button: btn });
const H = boot({ win: { localStorage: makeStore(), document: bDoc } });
check('有 #btnMute 时初始文本 🔊', btn.textContent === '🔊');
check('有 #btnMute 时初始 aria-pressed=false', btn.getAttribute('aria-pressed') === 'false');

btn.fire('click');
check('点击按钮后 isMuted() === true', H.api.isMuted() === true);
check('点击按钮后文本 🔇', btn.textContent === '🔇');
check('点击按钮后 aria-pressed=true', btn.getAttribute('aria-pressed') === 'true');

btn.fire('click');
check('再点一次恢复 🔊', btn.textContent === '🔊');
check('再点一次恢复 aria-pressed=false', btn.getAttribute('aria-pressed') === 'false');

// 5.2 按钮还没解析出来（脚本在 <head>）：等 DOMContentLoaded 再绑定
let lateBtn = null;
const lDoc = makeFakeDoc({ readyState: 'loading', getButton: function () { return lateBtn; } });
const L = boot({ win: { localStorage: makeStore(), document: lDoc } });
check('DOM 未就绪时找不到按钮也不抛', lateBtn === null);
lateBtn = makeFakeButton();
doesNotThrow('触发 DOMContentLoaded 不抛', function () { lDoc.fire('DOMContentLoaded'); });
check('DOMContentLoaded 后绑定并同步 🔊', lateBtn.textContent === '🔊');
lateBtn.fire('click');
check('DOMContentLoaded 后点击可切换静音', L.api.isMuted() === true);
check('DOMContentLoaded 后按钮文本同步 🔇', lateBtn.textContent === '🔇');

// 5.3 页面上根本没有 document（Node / 无 DOM）：已在第 2 节覆盖，这里再确认加载安全
const noDoc = boot();
check('没有 document 时 API 仍可用', typeof noDoc.api.play === 'function' && noDoc.api.ready() === false);

/* ================= 汇总 ================= */

console.log('RESULT pass=' + pass + ' fail=' + fail);
if (fail > 0) process.exitCode = 1;
