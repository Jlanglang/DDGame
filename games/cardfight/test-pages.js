'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname);
const PAGES = ['index.html', 'battle.html', 'heroes.html', 'hero.html'];

const REQUIRED_SCRIPTS = {
  'index.html': ['formation.js', 'levels.js', 'heroes.js', 'economy.js', 'ui-qol.js', 'sfx.js'],
  'battle.html': ['formation.js', 'economy.js', 'levels.js', 'combat.js', 'ui-qol.js', 'sfx.js'],
  'heroes.html': ['formation.js', 'heroes.js', 'economy.js', 'levels.js', 'ui-qol.js', 'sfx.js'],
  'hero.html': ['formation.js', 'heroes.js', 'economy.js', 'combat.js', 'ui-qol.js', 'sfx.js'],
};

const FORBIDDEN = [
  'layer-detail',
  'detail-',
  'ragebar',
  'hptxt',
  'rtag',
  'readyBlink',
  'openDetail',
  '点 i',
  '装备 / 道具',
  '手机先不管',
];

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

function scriptSrcs(html) {
  const out = [];
  const re = /<script\s+[^>]*src=["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1].replace(/^\.\//, ''));
  return out;
}

function inlineScripts(html) {
  const out = [];
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (/\ssrc\s*=/.test(m[1] || '')) continue;
    const body = (m[2] || '').trim();
    if (body) out.push(body);
  }
  return out;
}

function htmlIds(html) {
  const ids = [];
  const re = /(?<![\w-])id\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) ids.push(m[1]);
  return ids;
}

function scriptTags(html) {
  const out = [];
  const re = /<script(\s[^>]*)?>[\s\S]*?<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    const srcMatch = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
    out.push({ index: m.index, tag: m[0], src: srcMatch ? srcMatch[1] : null });
  }
  return out;
}

function linkHrefs(html) {
  const out = [];
  const re = /<link\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    if (!/\brel\s*=\s*["']stylesheet["']/i.test(tag)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (href) out.push(href[1].replace(/^\.\//, ''));
  }
  return out;
}

function firstInlineIndex(html) {
  const tags = scriptTags(html);
  for (const t of tags) if (t.src === null) return t.index;
  return Infinity;
}

function getElementIdsFromJs(content) {
  const ids = [];
  const re = /getElementById\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(content))) {
    const id = m[1];
    if (/^u-/.test(id)) continue;
    if (id === 'endcard' || id === 'endAgain') continue;
    if (id.indexOf('${') >= 0) continue;
    ids.push(id);
  }
  return ids;
}

function collectJsTexts(page, html) {
  const texts = [];
  scriptSrcs(html).forEach((src) => {
    const fp = path.join(ROOT, src);
    if (fs.existsSync(fp)) texts.push({ file: src, content: read(src) });
  });
  inlineScripts(html).forEach((body, i) => {
    texts.push({ file: `${page}#inline${i + 1}`, content: body, inline: true });
  });
  return texts;
}

// All local .js syntax
fs.readdirSync(ROOT)
  .filter((f) => f.endsWith('.js'))
  .forEach((f) => {
    try {
      new vm.Script(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f });
      check(`syntax ${f}`, true);
    } catch (e) {
      check(`syntax ${f}`, false);
    }
  });

PAGES.forEach((page) => {
  const html = read(page);
  const ids = htmlIds(html);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  check(`${page} 无重复 id`, dup.length === 0);

  const srcs = scriptSrcs(html);
  srcs.forEach((src) => {
    const fp = path.join(ROOT, src);
    check(`${page} script 存在 ${src}`, fs.existsSync(fp));
  });

  const links = linkHrefs(html);
  ['theme.css'].forEach((href) => {
    check(`${page} 引入样式 ${href}`, links.indexOf(href) >= 0);
  });
  links.forEach((href) => {
    const fp = path.join(ROOT, href);
    check(`${page} 样式存在 ${href}`, fs.existsSync(fp));
  });

  (REQUIRED_SCRIPTS[page] || []).forEach((req) => {
    check(`${page} 引入 ${req}`, srcs.indexOf(req) >= 0);
  });

  const inlineStart = firstInlineIndex(html);
  if (inlineStart !== Infinity) {
    scriptTags(html).forEach((t) => {
      if (t.src) check(`${page} ${t.src} 在内联脚本之前`, t.index < inlineStart);
    });
  }

  const jsText = collectJsTexts(page, html).map((x) => x.content).join('\n');
  const allText = html + '\n' + jsText;
  FORBIDDEN.forEach((tok) => {
    check(`${page} 无残留「${tok}」`, allText.indexOf(tok) < 0);
  });

  const idSet = new Set(ids);
  collectJsTexts(page, html).forEach(({ file, content, inline }) => {
    if (inline) {
      try {
        new vm.Script(content, { filename: file });
        check(`inline 语法 ${file}`, true);
      } catch (e) {
        check(`inline 语法 ${file}`, false);
      }
    }
    getElementIdsFromJs(content).forEach((gid) => {
      check(`${page} getElementById('${gid}') 在 HTML 中存在`, idSet.has(gid));
    });
  });
});

// battle.js 单独挂在 battle.html，也在此校验 id
const battleJs = read('battle.js');
getElementIdsFromJs(battleJs).forEach((gid) => {
  const battleHtml = read('battle.html');
  const battleIds = new Set(htmlIds(battleHtml));
  check(`battle.html getElementById('${gid}') 存在`, battleIds.has(gid));
});

console.log(`RESULT pass=${pass} fail=${fail}`);
if (fail) process.exitCode = 1;