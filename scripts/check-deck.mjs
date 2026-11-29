// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 튜토리얼 덱 검사(2026-11-29 새 덱 「모두를 위한 에이전트」 — 손으로 쓴 11쪽). 옛 판은 연수 원본 덱과 글자를 대조했다(v2.95.1) — 원본이 이 저장소의 덱 자신이 되어, 이제 덱이 제대로 그려지는지를 본다.
//   1절(파일): 쪽 목록 ↔ 쪽 · 덱을 고친 뒤 마무리 도구(scripts/build-tutorial-deck.py)를 돌렸는가(지문) · 그림 · 글꼴
//   2절(화면, playwright 있을 때): 쪽마다 ① 글자가 무대 밖으로 나가거나 카드 · 나무 줄에서 잘리지 않음 ② 흐린 글자(명암비 3 미만) 없음 ③ 그림이 그려짐 ④ 덱 글꼴이 실제로 쓰임
// 생긴 이유(그대로 지킨다): 색 변수 줄이 무효가 되어 파란 쪽 바탕이 사라지고 흰 글자가 안 보였던 결함(2026-10-23 사용자 신고).
// 시험 데몬 3459 + 가짜 영혼(임시) — 실 C:\IRIS·실 데몬(3458)은 건드리지 않는다. 사용: node scripts/check-deck.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawn } from 'node:child_process';
import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { HANDOFF_SCHEMA, SETUP_STAGES, handoffFile, receiptFile } from '../daemon/handoff.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DECK = path.join(ROOT, 'app', 'tutorial', 'deck');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log(`PASS ${n}`); } else { fail++; console.log(`FAIL ${n}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---------- 1) 파일 ----------
const html = fs.readFileSync(path.join(DECK, 'slides.html'), 'utf8'), css = fs.readFileSync(path.join(DECK, 'deck.css'), 'utf8');
const man = JSON.parse(fs.readFileSync(path.join(DECK, 'manifest.json'), 'utf8'));
const secs = [...html.matchAll(/<section class="slide([^"]*)" data-no="(\d+)" data-chap="(\w+)">/g)];
ok(secs.length === 11 && man.slides.length === 11 && secs.every((m, i) => +m[2] === i + 1 && man.slides[i].no === i + 1 && man.slides[i].chap === m[3] && !!man.slides[i].blue === /cobalt/.test(m[1])), `1 쪽 11장 = 쪽 목록(번호 · 장 · 파란 쪽)과 같음 (${secs.length}/${man.slides.length})`);
const digest = crypto.createHash('sha256').update(html).update(css).digest('hex').slice(0, 16);
ok(man.sourceSha256_16 === digest, `1 덱을 고친 뒤 마무리 도구를 돌림(지문 ${digest} = 쪽 목록의 ${man.sourceSha256_16}) — 다르면 python scripts/build-tutorial-deck.py`);
ok(!/\r/.test(html + css) && css.startsWith(':host{--blue:#2149EF') && (css.match(/\{/g) || []).length === (css.match(/\}/g) || []).length && !/@font-face/.test(css), '1 꼴 파일: 맨 윗줄 = 색 변수 · 괄호 짝 · 글꼴 선언 없음(그림자 DOM 안에서는 먹지 않는다) · 줄끝 LF');
const used = [...new Set([...html.matchAll(/src="([^"]+)"/g)].map(m => m[1]))];
const pics = used.filter(u => /^\/app\/tutorial\/deck\/img\/[\w-]+\.webp$/.test(u)), icons = used.filter(u => /^\/app\/tool-icons\/[\w.-]+$/.test(u)); // 그림 5장(3 · 4쪽) + 7쪽 「연장」의 도구 아이콘 6개(설정 → 도구가 쓰는 것)
ok(pics.length === 5 && icons.length === 6 && pics.length + icons.length === used.length && pics.every(u => fs.statSync(path.join(ROOT, u)).size > 5000) && icons.every(u => fs.existsSync(path.join(ROOT, u))) && [...html.matchAll(/<img [^>]*deck\/img[^>]*>/g)].every(m => /alt="[^"]+"/.test(m[0])), `1 그림 5장(설명 글 alt 있음) + 도구 아이콘 6개가 모두 있음 (${pics.length} + ${icons.length} / ${used.length})`);
ok(fs.statSync(path.join(DECK, 'deck-kr.woff2')).size > 20000 && /'IRIS Deck KR'/.test(css) && /font-family: 'IRIS Deck KR'; src: url\(\/app\/tutorial\/deck\/deck-kr\.woff2\)/.test(fs.readFileSync(path.join(ROOT, 'app', 'tutorial.css'), 'utf8')), '1 덱 글꼴 파일 · 선언(app/tutorial.css)');

// ---------- 2) 화면 ----------
let pw = null; const req = createRequire(import.meta.url);
for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
if (!pw) { console.log('SKIP 2절: playwright 없음'); console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0); }
const { chromium } = (await import(pathToFileURL(pw).href)).default || await import(pathToFileURL(pw).href);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-deck-')); const soul = path.join(tmp, 'IRIS');
const wj = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2)); };
wj(handoffFile(soul), { schema: HANDOFF_SCHEMA, packageVersion: '2.0.46', writtenAt: '2026-10-19T12:00:00+09:00', state: 'ready', subscriptions: ['chatgpt'], leadAgent: 'codex', login: { claude: 'not-needed', chatgpt: 'done' }, relay: { state: 'done', accounts: 1 }, setup: { allDone: true, failed: null }, folders: [], firstMessage: 'x', messenger: { installed: false, prompted: false }, resume: { installerPath: '_agent/setup/installer/IRIS-설치.cmd', args: ['--resume'] } });
wj(receiptFile(soul), { schema: 2, package: { version: '2.0.46' }, setup: Object.fromEntries(SETUP_STAGES.map((id) => [id, { status: 'done', finishedAt: 't' }])), online: { stage: 'done', net: { ok: true, blocked: [] }, logins: { claude: { state: 'not-needed' }, chatgpt: { state: 'done' } }, relay: { state: 'done', accounts: 1 } } });
fs.mkdirSync(path.join(soul, 'R01-가족(Family)'), { recursive: true }); // 역할 폴더가 있으면 「다음」 잠금이 없어 끝까지 넘길 수 있다
const state = path.join(tmp, 'st'); fs.mkdirSync(state); wj(path.join(state, 'settings.json'), { voice: { preload: false } }); fs.writeFileSync(path.join(state, 'sessions.json'), '[]');
const PORT = 3459;
const d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, stdio: 'ignore', windowsHide: true, env: { ...process.env, IRIS_ROOT: soul, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: path.join(tmp, 'mods'), IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0', IRIS_AGENTS_HOME: path.join(tmp, 'home') } });

// 페이지 안 수집기: 켜진 쪽(section)의 글자 · 그림 · 넘침
const COLLECT = (sec) => {
  const stage = sec.parentElement.getBoundingClientRect(), k = stage.width / 1920;
  const solid = (c) => c && !/^rgba\(\d+, \d+, \d+, 0\)$/.test(c) && c !== 'transparent';
  const effBg = (el) => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage && cs.backgroundImage !== 'none') return 'image'; if (solid(cs.backgroundColor)) return cs.backgroundColor; } return 'none'; };
  const effOp = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) { o *= +getComputedStyle(e).opacity; if (e.tagName === 'SECTION') break; } return Math.round(o * 100) / 100; };
  const texts = [], out = [], clip = []; const w = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.textContent.replace(/\s+/g, ' ').trim(); if (!t) continue;
    const el = n.parentElement, cs = getComputedStyle(el), r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); if (!b.width) continue;
    texts.push({ t: t.slice(0, 24), color: cs.color, bg: effBg(el), op: effOp(el), font: cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim() });
    if (b.left < stage.left - 1 || b.right > stage.right + 1 || b.top < stage.top - 1 || b.bottom > stage.bottom + 1) out.push(t.slice(0, 24));
    const box = el.closest('.card, .tree, .did, .bubble, .tip'); if (box) { const c = box.getBoundingClientRect(); if (b.left < c.left - 1 || b.right > c.right + 1 || b.bottom > c.bottom + 1) clip.push(t.slice(0, 24)); }
  }
  const rows = [...sec.querySelectorAll('.tr')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.trim().slice(0, 24));
  const imgs = [...sec.querySelectorAll('img')].map(i => i.complete && i.naturalWidth > 0);
  return { no: +sec.dataset.no, loaded: [...document.fonts].some(f => /IRIS Deck KR/.test(f.family) && f.status === 'loaded'), blue: sec.classList.contains('cobalt'), bg: getComputedStyle(sec).backgroundColor, texts, out, clip, rows, imgs, k: Math.round(k * 1000) / 1000 };
};
const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
const contrast = (a, c) => { if (c === 'image' || c === 'none') return null; const x = rgb(a), y = rgb(c); if (x.length < 3 || y.length < 3 || (y.length > 3 && y[3] < 1)) return null; const L1 = lum(x), L2 = lum(y); return ((Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05)); };
let b;
try {
  let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(250); try { const h = await (await fetch(`http://127.0.0.1:${PORT}/api/health`)).json(); up = h.pid === d.pid; } catch {} }
  ok(up, `2 시험 데몬 ${PORT}(방금 띄운 것)`);
  b = await chromium.launch();
  const got = {};
  for (const [vw, vh] of [[1360, 860], [1000, 700]]) { // 보통 창 · 작은 창(판이 줄어도 넘치지 않아야 한다)
    const pt = await b.newPage({ viewport: { width: vw, height: vh } });
    await pt.goto(`http://127.0.0.1:${PORT}/`); await sleep(2000); await pt.evaluate(() => Tutorial.open()); await sleep(1200);
    await pt.locator('[data-nav="restart"]').click({ timeout: 800 }).catch(() => {});
    const seen = {};
    for (let i = 0; i < 20; i++) {
      await sleep(1500); // 쪽 넘김 · 떠오르기가 끝난 뒤에 잰다
      const s = await pt.evaluate((fn) => { const h = document.querySelector('.tu-deck'); if (h.hidden) return null; return (0, eval)(fn)(h.shadowRoot.querySelector('section.slide.on')); }, COLLECT.toString());
      if (s) seen[s.no] = s;
      if (await pt.locator('.tu-modal').count()) await pt.locator('.tu-modal [data-m="skip"]').click().catch(() => {});
      if (await pt.locator('[data-nav="next"]').isHidden()) break;
      await pt.keyboard.press('ArrowRight');
    }
    got[vw] = seen; await pt.close();
  }
  for (const [vw, seen] of Object.entries(got)) {
    const nos = Object.keys(seen).map(Number), all = Object.values(seen);
    ok(nos.length === 11, `2 [${vw}] 덱 11쪽을 모두 지나감 (${nos.join(',')})`);
    const out = all.flatMap(s => s.out.map(t => `${s.no}쪽 「${t}」`)), clip = all.flatMap(s => s.clip.map(t => `${s.no}쪽 「${t}」`)), rows = all.flatMap(s => s.rows.map(t => `${s.no}쪽 「${t}」`));
    ok(!out.length, `2 [${vw}] 글자가 무대 밖으로 나가지 않음${out.length ? ` — ${out.slice(0, 5).join(' | ')}` : ''}`);
    ok(!clip.length && !rows.length, `2 [${vw}] 카드 · 말풍선 · 폴더 나무 줄에서 글자가 잘리지 않음${clip.length + rows.length ? ` — ${[...clip, ...rows].slice(0, 5).join(' | ')}` : ''}`);
    const low = all.flatMap(s => s.texts.map(x => ({ s: s.no, x, c: contrast(x.color, x.bg) })).filter(o => o.c != null && o.c < 3).map(o => `${o.s}쪽 「${o.x.t}」 ${o.c.toFixed(1)}`));
    const dim = all.flatMap(s => s.texts.filter(x => x.op < .95).map(x => `${s.no}쪽 「${x.t}」 투명도 ${x.op}`));
    ok(!low.length && !dim.length, `2 [${vw}] 흐린 글자(명암비 3 미만 · 덜 떠오른 글자) 없음${low.length + dim.length ? ` — ${[...low, ...dim].slice(0, 5).join(' | ')}` : ''}`);
    const blueBad = all.filter(s => s.blue ? s.bg !== 'rgb(33, 73, 239)' : s.bg !== 'rgb(249, 250, 255)').map(s => `${s.no}쪽 ${s.bg}`);
    ok(!blueBad.length && all.filter(s => s.blue).map(s => s.no).join() === '2,5,11', `2 [${vw}] 파란 쪽(2 · 5 · 11) = 파란 바탕, 나머지 = 밝은 바탕${blueBad.length ? ` — ${blueBad.join(' | ')}` : ''}`);
    const imgBad = all.filter(s => s.imgs.some(v => !v)).map(s => s.no), nImg = all.reduce((n, s) => n + s.imgs.length, 0);
    ok(!imgBad.length && nImg === 11, `2 [${vw}] 그림 ${nImg}장이 모두 그려짐${imgBad.length ? ` — 안 그려진 쪽 ${imgBad.join(',')}` : ''}`);
    const fonts = [...new Set(all.flatMap(s => s.texts.map(x => x.font)))];
    ok(fonts.length === 1 && fonts[0] === 'IRIS Deck KR' && all.every(s => s.loaded), `2 [${vw}] 글자 = 덱 글꼴(파일을 실제로 불러옴) (${fonts.join(',')})`);
  }
} catch (e) { ok(false, '예외 ' + e.message); }
finally { try { await b?.close(); } catch {} try { d.kill(); } catch {} await sleep(500); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
