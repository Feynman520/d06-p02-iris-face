// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 스크롤바 검사(2026-12-08 사용자 지정 "시안 스크롤바 방식 … 현재 아이리스 모든 부분의 스크롤바에 적용").
//   규칙 = 평소에는 보이지 않고, 마우스를 올린 칸에서만 가는 막대가 나타난다. 자리(폭)는 늘 같다.
//   1) 정적: app/style.css 에 창 전체 규칙 두 줄이 있다 · 다른 CSS · JS · HTML 이 칸마다 따로 색 · 굵기를 주지 않는다
//      (일부러 숨긴 칸 `scrollbar-width: none` + `::-webkit-scrollbar { display: none }` 은 허용)
//   2) 화면: 실제 app/index.html 몸통 + 창이 읽는 CSS 전부를 헤드리스 브라우저에 올리고 스크롤 칸 둘 · 글상자 하나로 잰다
//      올리기 전 = 막대 투명 · 올린 칸만 막대가 보임 · 옆 칸은 그대로 투명 · 올려도 칸 안 너비가 변하지 않음 · 떠나면 다시 투명
// playwright 없으면 2 는 SKIP. 데몬 · CLI 접촉 0.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

let fail = 0, pass = 0;
const ok = (name, cond, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const appDir = fileURLToPath(new URL('../app/', import.meta.url));
const read = (f) => fs.readFileSync(path.join(appDir, f), 'utf8');

// 창이 읽는 스타일 = index.html 의 <link> 가운데 /app/ 것(순서 그대로)
const indexHtml = read('index.html');
const sheets = [...indexHtml.matchAll(/<link[^>]+href="\/app\/([^"]+\.css)"/g)].map((m) => m[1]);
ok('index.html: 창의 스타일 파일을 찾음', sheets.length >= 1 && sheets[0] === 'style.css', sheets.join(', '));

// 1) 정적
const styleCss = read('style.css');
ok('style.css: 창 전체 규칙(평소 투명)', /(^|\n)\*\s*\{\s*scrollbar-width:\s*thin;\s*scrollbar-color:\s*transparent\s+transparent;\s*\}/.test(styleCss));
ok('style.css: 창 전체 규칙(올린 칸만 보임)', /(^|\n)\*:hover\s*\{\s*scrollbar-color:\s*[^;]*var\(--ink-2\)[^;]*\s+transparent;\s*\}/.test(styleCss));

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(css|js|html)$/i.test(e.name)) out.push(p);
  }
  return out;
};
const stray = [];
for (const p of walk(appDir)) {
  const rel = path.relative(appDir, p).replace(/\\/g, '/');
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    if (!/scrollbar/i.test(line)) return;
    if (/^\s*(\/\*|\/\/|\*)/.test(line) && !/[{;]\s*scrollbar/i.test(line)) return;            // 설명 글
    let rest = line;
    if (rel === 'style.css') rest = rest.replace(/^\*(:hover)?\s*\{[^}]*\}\s*$/, '');           // 창 전체 규칙 두 줄
    rest = rest.replace(/scrollbar-width:\s*none\s*;?/gi, '').replace(/::-webkit-scrollbar\s*\{\s*display:\s*none;?\s*\}/gi, ''); // 일부러 숨긴 칸
    rest = rest.replace(/scrollbar-gutter:[^;}]*;?/gi, '');                                    // 자리만 잡는 것은 막대의 모양이 아니다
    if (/scrollbar-(width|color)|::-webkit-scrollbar/i.test(rest)) stray.push(`${rel}:${i + 1}`);
  });
}
ok('칸마다 따로 준 스크롤바 색 · 굵기 0', stray.length === 0, stray.slice(0, 6).join(' · '));

// 2) 화면
const req = createRequire(import.meta.url);
let pw = null;
for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
if (!pw) console.log('SKIP renderer: playwright 없음');
else {
  const mod = await import(pathToFileURL(pw).href); const chromium = (mod.default || mod).chromium;
  const css = sheets.map(read).join('\n');
  const tall = '<p style="margin:0;height:600px">.</p>';
  const body = `<div id="t-a" style="position:fixed;left:20px;top:20px;width:220px;height:120px;overflow:auto">${tall}</div>`
    + `<div id="t-b" style="position:fixed;left:300px;top:20px;width:220px;height:120px;overflow:auto">${tall}</div>`
    + `<textarea id="t-c" style="position:fixed;left:580px;top:20px;width:220px;height:120px">${'줄\n'.repeat(40)}</textarea>`;
  // 헤드리스 브라우저는 기본으로 스크롤바를 숨긴다(--hide-scrollbars) — 그 인자를 빼야 창과 같은 진짜 막대가 그려진다.
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 400 } });
    await page.setContent(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`);
    const supported = await page.evaluate(() => CSS.supports('scrollbar-color', 'red blue') && CSS.supports('scrollbar-width', 'thin'));
    if (!supported) console.log('SKIP renderer: 이 브라우저는 scrollbar-color 를 모른다');
    else {
      const snap = () => page.evaluate(() => Object.fromEntries(['t-a', 't-b', 't-c'].map((id) => {
        const el = document.getElementById(id); const cs = getComputedStyle(el);
        const thumb = cs.scrollbarColor.match(/rgba?\([^)]*\)|color\([^)]*\)|transparent/g) || [];
        const clear = (c) => !c || c === 'transparent' || /,\s*0\)$/.test(c) || /\/\s*0\)$/.test(c);
        return [id, { width: cs.scrollbarWidth, thumbClear: clear(thumb[0]), trackClear: clear(thumb[1]), inner: el.clientWidth, gutter: el.offsetWidth - el.clientWidth }];
      })));
      await page.mouse.move(880, 380);
      const idle = await snap();
      ok('평소: 세 칸 모두 가는 막대 자리 + 막대 투명', ['t-a', 't-b', 't-c'].every((k) => idle[k].width === 'thin' && idle[k].thumbClear && idle[k].trackClear), JSON.stringify(idle));
      if (idle['t-a'].gutter > 0) ok('평소에도 막대 자리는 잡혀 있다(나타날 때 글이 밀리지 않게) · 가는 막대(12px 이하)', idle['t-a'].gutter <= 12, String(idle['t-a'].gutter));
      else console.log('SKIP 막대 자리: 이 브라우저는 스크롤바를 화면 위에 겹쳐 그린다');
      await page.mouse.move(120, 80);
      const onA = await snap();
      ok('올린 칸: 막대가 보인다 · 바탕은 투명', !onA['t-a'].thumbClear && onA['t-a'].trackClear, JSON.stringify(onA['t-a']));
      ok('옆 칸 · 글상자는 그대로 투명', onA['t-b'].thumbClear && onA['t-c'].thumbClear);
      ok('올려도 칸 안 너비가 변하지 않는다', onA['t-a'].inner === idle['t-a'].inner, `${idle['t-a'].inner} -> ${onA['t-a'].inner}`);
      await page.mouse.move(680, 80);
      const onC = await snap();
      ok('글상자에 올리면 글상자의 막대가 보인다 · 떠난 칸은 다시 투명', !onC['t-c'].thumbClear && onC['t-a'].thumbClear, JSON.stringify(onC));
      const capDir = process.env.IRIS_CAPTURE_DIR || '';
      if (capDir) { fs.mkdirSync(capDir, { recursive: true }); await page.mouse.move(120, 80); await page.screenshot({ path: path.join(capDir, '스크롤바-올린 칸.png') }); }
    }
    await page.close();
  } finally { await browser.close(); }
}

console.log(`\n${fail ? 'FAIL' : 'OK'} — ${pass} 통과 · ${fail} 실패`);
process.exit(fail ? 1 : 0);
