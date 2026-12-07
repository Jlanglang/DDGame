'use strict';

/* 卡牌战斗 · 场景/ cut-in 静态自检
   校验 levels.js 的章节场景、素材文件、大小和 cut-in 映射，零依赖。 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
let pass = 0;
let fail = 0;

function check(name, cond) {
  if (cond) pass += 1;
  else {
    fail += 1;
    console.error('FAIL', name);
  }
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

function sizeOf(file) {
  try { return fs.statSync(path.join(ROOT, file)).size; } catch (e) { return -1; }
}

/* levels.js 通过 window 挂 CF，用 VM 跑一份隔离副本 */
const windowStub = {};
const sandbox = { window: windowStub, CF: {} };
windowStub.CF = sandbox.CF;
vm.runInNewContext(read('levels.js'), sandbox, { filename: 'levels.js' });
const CF = sandbox.CF;

const SCENES = ['trial', 'moss', 'lava', 'cliff'];
const CUTINS = ['dajian', 'aurora', 'yueguang'];
const SCENE_DIR = 'assets/scenes';
const CUTIN_DIR = 'assets/cutins';

check('CF.SCENES 存在', Array.isArray(CF.SCENES));
check('CF.SCENES 四章齐全', Array.isArray(CF.SCENES) && CF.SCENES.join(',') === SCENES.join(','));
check('20 关都有合法 scene', Array.isArray(CF.LEVELS) && CF.LEVELS.length === 20 &&
  CF.LEVELS.every((lv) => SCENES.indexOf(lv.scene) >= 0));
check('每章 5 关', CF.LEVELS.filter((lv) => lv.chapter === 1).length === 5 &&
  CF.LEVELS.filter((lv) => lv.chapter === 4).length === 5);
check('章节名仍是四章', Array.isArray(CF.CHAPTERS) && CF.CHAPTERS.length === 4);
check('关卡倍率未被场景改动', CF.LEVELS[0].mult.hp === 1 && Math.abs(CF.LEVELS[19].mult.hp - 2.9) < 1e-9 &&
  Math.abs(CF.LEVELS[19].mult.atk - 2.14) < 1e-9);

SCENES.forEach((id) => {
  const file = `${SCENE_DIR}/${id}.webp`;
  const size = sizeOf(file);
  check(`场景存在 ${file}`, size > 0);
  check(`场景大小合理 ${file}`, size > 20 * 1024 && size < 600 * 1024);
});

CUTINS.forEach((id) => {
  const file = `${CUTIN_DIR}/${id}.webp`;
  const size = sizeOf(file);
  check(`cut-in 存在 ${file}`, size > 0);
  check(`cut-in 大小合理 ${file}`, size > 20 * 1024 && size < 500 * 1024);
});

check('素材说明存在', sizeOf('assets/README.md') > 0);

/* battle.js 的场景 / cut-in 映射必须和素材一致 */
const battleJs = read('battle.js');
SCENES.forEach((id) => check(`battle.js 映射场景 ${id}`, battleJs.indexOf(`assets/scenes/${id}.webp`) >= 0));
CUTINS.forEach((id) => check(`battle.js 映射 cut-in ${id}`, battleJs.indexOf(`assets/cutins/${id}.webp`) >= 0));
check('battle.js 有 applyScene', battleJs.indexOf('function applyScene') >= 0);
check('battle.js 有 playCutin', battleJs.indexOf('function playCutin') >= 0);

const battleHtml = read('battle.html');
check('battle.html 有 sceneBg', battleHtml.indexOf('id="sceneBg"') >= 0);
check('battle.html 有 cutin 容器', battleHtml.indexOf('id="cutin"') >= 0);
const indexHtml = read('index.html');
check('index.html 有章节场景层', indexHtml.indexOf('id="stageScene"') >= 0);
check('index.html 有 setStageScene', indexHtml.indexOf('function setStageScene') >= 0);

/* 总大小预算：4 场景 + 3 cut-in <= 5MB */
let total = 0;
SCENES.forEach((id) => { total += Math.max(0, sizeOf(`${SCENE_DIR}/${id}.webp`)); });
CUTINS.forEach((id) => { total += Math.max(0, sizeOf(`${CUTIN_DIR}/${id}.webp`)); });
check('场景 + cut-in 总大小 < 5MB', total > 0 && total < 5 * 1024 * 1024);

console.log(`RESULT pass=${pass} fail=${fail}`);
if (fail) process.exitCode = 1;
