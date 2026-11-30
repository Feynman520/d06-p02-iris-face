// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 작은 화면에서도 입력창이 보이는가(2026-10-28 신고: 960×540 화면에서 다른 앱에 갔다 오면 창이 화면보다 커져 입력창이 밖으로 밀림).
//   1) 크기 계산(app/electron/winsize.cjs — Electron 없이 불러 쓴다): 처음 크기 1440×920 · 최소 900×600 을 화면 작업 영역 안으로
//   2) 창 · 화면에 거는 일: 가짜 화면 · 가짜 창으로 — 옮겼을 때 · 해상도/화면 연결이 바뀔 때 최소 크기를 다시 맞춘다
//   3) 창 본체(main.cjs)가 그 모듈을 쓰는가(정적)
//   4) 화면: 실제 index.html 몸통 + style.css 를 작은 창 크기로 올려 — 입력창이 화면 안 · 무대가 스크롤되지 않음 · 대화 스크롤이 번지지 않음
// playwright 없으면 4 SKIP. 데몬 · CLI · 실제 창 접촉 0. 실제 작은 모니터에서의 동작은 기계로 보지 못한다(사람 확인).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

let fail = 0, pass = 0;
const ok = (name, cond, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const app = (f) => fs.readFileSync(new URL(`../app/${f}`, import.meta.url), 'utf8');
const req = createRequire(import.meta.url);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const BASE = { width: 1440, height: 920, minWidth: 900, minHeight: 600 };

// ---------- 1) · 2) 모듈 ----------
const modPath = fileURLToPath(new URL('../app/electron/winsize.cjs', import.meta.url));
let ws = null;
try { ws = req(modPath); } catch (e) { ok('1 winsize.cjs 를 Electron 없이 불러온다', false, String(e && e.message).split('\n')[0]); }
if (ws) {
  ok('1 winsize.cjs 를 Electron 없이 불러온다', !/require\(\s*['"]electron['"]\s*\)/.test(fs.readFileSync(modPath, 'utf8')));
  ok('1 기본 크기 = 처음 1440×920 · 최소 900×600', same({ width: ws.BASE.width, height: ws.BASE.height, minWidth: ws.BASE.minWidth, minHeight: ws.BASE.minHeight }, BASE));
  const fit = (w, h) => ws.fitSize({ width: w, height: h });
  ok('1 작은 화면(960×455): 처음 960×455 · 최소 900×455', same(fit(960, 455), { width: 960, height: 455, minWidth: 900, minHeight: 455 }), JSON.stringify(fit(960, 455)));
  ok('1 더 작은 화면(800×500): 전부 화면 크기로', same(fit(800, 500), { width: 800, height: 500, minWidth: 800, minHeight: 500 }), JSON.stringify(fit(800, 500)));
  ok('1 큰 화면(1920×1040): 기본 크기 그대로', same(fit(1920, 1040), BASE), JSON.stringify(fit(1920, 1040)));
  ok('1 딱 맞는 화면(1440×920): 기본 크기 그대로', same(fit(1440, 920), BASE));
  ok('1 가로만 좁은 화면(1000×1200): 처음 1000×920 · 최소 900×600', same(fit(1000, 1200), { width: 1000, height: 920, minWidth: 900, minHeight: 600 }), JSON.stringify(fit(1000, 1200)));
  const bad = [null, undefined, {}, { width: 0, height: 0 }, { width: NaN, height: 455 }, { width: 960 }, { width: '960', height: '455' }, { width: -960, height: 455 }, { width: Infinity, height: 455 }];
  ok('1 읽지 못한 작업 영역(없음 · 0 · 숫자 아님 · 음수 · 무한)은 null', bad.every(b => ws.fitSize(b) === null), JSON.stringify(bad.map(b => ws.fitSize(b))));
  const first = fit(960, 455); first.width = 1; ok('1 돌려준 값을 고쳐도 기본 크기는 그대로', ws.BASE.width === 1440 && fit(960, 455).width === 960);

  // 가짜 화면 · 가짜 창
  const mkScreen = (primary, matching) => { const h = {}; return { calls: [], handlers: h,
    getPrimaryDisplay() { if (primary === 'throw') throw new Error('no display'); return { workAreaSize: primary }; },
    getDisplayMatching(b) { this.calls.push(b); if (matching === 'throw') throw new Error('no display'); return { workAreaSize: matching }; },
    on(ev, fn) { (h[ev] = h[ev] || []).push(fn); }, emit(ev) { for (const fn of h[ev] || []) fn(); } }; };
  const mkWin = (bounds, destroyed = false) => ({ min: [], isDestroyed: () => destroyed, getBounds: () => bounds, setMinimumSize(w, h) { this.min.push([w, h]); } });

  ok('2 처음 크기 = 주 화면의 작업 영역 기준(960×455)', same(ws.initialSize(mkScreen({ width: 960, height: 455 })), { width: 960, height: 455, minWidth: 900, minHeight: 455 }));
  ok('2 처음 크기: 큰 화면이면 기본 크기', same(ws.initialSize(mkScreen({ width: 2560, height: 1400 })), BASE));
  ok('2 처음 크기: 화면을 읽지 못하면 기본 크기(오류 없이)', (() => { try { return same(ws.initialSize(mkScreen('throw')), BASE) && same(ws.initialSize(mkScreen(null)), BASE); } catch { return false; } })());
  const B = { x: 10, y: 20, width: 900, height: 455 };
  { const s = mkScreen(null, { width: 960, height: 455 }), w = mkWin(B); const r = ws.refit(w, s);
    ok('2 다시 맞추기: 창이 놓인 화면 기준으로 최소 크기 900×455', r === true && same(w.min, [[900, 455]]) && same(s.calls, [B]), JSON.stringify({ r, min: w.min, calls: s.calls })); }
  { const s = mkScreen(null, { width: 1920, height: 1040 }), w = mkWin(B); ws.refit(w, s); ok('2 다시 맞추기: 큰 화면으로 옮기면 최소 900×600 으로 되돌아옴', same(w.min, [[900, 600]]), JSON.stringify(w.min)); }
  { const s = mkScreen(null, { width: 960, height: 455 }), w = mkWin(B, true); let threw = false, r1, r2; try { r1 = ws.refit(null, s); r2 = ws.refit(w, s); } catch { threw = true; }
    ok('2 다시 맞추기: 창이 없거나 닫혔으면 아무것도 하지 않는다', !threw && r1 === false && r2 === false && w.min.length === 0 && s.calls.length === 0); }
  { const s = mkScreen(null, 'throw'), w = mkWin(B); let threw = false, r; try { r = ws.refit(w, s); } catch { threw = true; }
    const s2 = mkScreen(null, null), w2 = mkWin(B); let r2; try { r2 = ws.refit(w2, s2); } catch { threw = true; }
    ok('2 다시 맞추기: 화면을 읽지 못하면 아무것도 하지 않는다(오류 없이)', !threw && r === false && r2 === false && w.min.length === 0 && w2.min.length === 0); }
  { const s = mkScreen(null, { width: 960, height: 455 }); let cur = mkWin(B); ws.watchDisplays(s, () => cur);
    const evs = Object.keys(s.handlers).sort();
    ok('2 화면 사건 셋에만 건다(해상도 · 화면 더함 · 화면 뺌)', same(evs, ['display-added', 'display-metrics-changed', 'display-removed']) && evs.every(e => s.handlers[e].length === 1), JSON.stringify(evs));
    for (const e of evs) s.emit(e);
    ok('2 화면 사건마다 최소 크기를 다시 맞춘다', same(cur.min, [[900, 455], [900, 455], [900, 455]]), JSON.stringify(cur.min));
    const old = cur; cur = mkWin(B); s.emit('display-added');
    ok('2 창을 다시 만들면 새 창을 맞춘다(옛 창은 건드리지 않음)', cur.min.length === 1 && old.min.length === 3);
    cur = null; let threw = false; try { s.emit('display-removed'); } catch { threw = true; }
    ok('2 창이 없을 때 화면 사건이 와도 오류 없음', !threw); }
}

// ---------- 3) 창 본체가 그 모듈을 쓰는가 ----------
{
  const m = app('electron/main.cjs');
  ok('3 main.cjs: winsize 모듈을 불러온다', /require\(\s*['"]\.\/winsize(\.cjs)?['"]\s*\)/.test(m));
  ok('3 main.cjs: 창을 만들 때 맞춘 크기를 쓴다(고정 최소 크기 없음)', /initialSize\s*\(/.test(m) && !/minWidth:\s*900/.test(m) && !/minHeight:\s*600/.test(m));
  ok("3 main.cjs: 창을 옮기면('moved') 다시 맞춘다", /['"]moved['"]/.test(m) && /refit\s*\(/.test(m));
  ok('3 main.cjs: 화면 사건 감시를 건다', /watchDisplays\s*\(/.test(m));
}

// ---------- 4) 화면 ----------
let pw = null;
for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
if (!pw) console.log('SKIP 4 화면: playwright 없음');
else {
  const mod = await import(pathToFileURL(pw).href); const chromium = (mod.default || mod).chromium;
  const body = app('index.html').match(/<body>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/gi, '');
  const css = app('style.css');
  const browser = await chromium.launch();
  try {
    for (const [w, h] of [[960, 455], [900, 600], [1280, 800]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      await page.setContent(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`);
      const r = await page.evaluate(() => {
        const box = (el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), h: Math.round(b.height) }; };
        const stage = document.getElementById('stage'), dock = document.getElementById('dock'), text = document.getElementById('composer-text');
        const before = { dock: box(dock), text: box(text), docH: document.scrollingElement.scrollHeight, vh: innerHeight, vw: innerWidth };
        // 무대 안에 화면보다 긴 것이 생겨도(긴 대화 · 초점 이동 · 선택 끌기) 무대 자체는 밀리지 않아야 한다
        const tall = document.createElement('div'); tall.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:3000px;pointer-events:none';
        const far = document.createElement('button'); far.textContent = 'far'; far.style.cssText = 'position:absolute;left:0;top:2900px';
        stage.append(tall, far);
        stage.scrollTop = 500; far.scrollIntoView(); far.focus();
        const after = { top: stage.scrollTop, dock: box(dock), text: box(text) };
        tall.remove(); far.remove();
        const chat = document.getElementById('chat');
        return { before, after, chatOver: chat ? getComputedStyle(chat).overscrollBehaviorY : '(없음)' };
      });
      const b = r.before;
      ok(`4 [${w}×${h}] 입력창이 화면 안(아래 ${b.text.bottom} ≤ ${b.vh})`, b.text.h > 0 && b.text.top >= 0 && b.text.bottom <= b.vh && b.dock.bottom <= b.vh && b.text.right <= b.vw, JSON.stringify(b));
      ok(`4 [${w}×${h}] 창 전체가 세로로 스크롤되지 않는다`, b.docH <= b.vh, `문서 높이 ${b.docH} · 화면 ${b.vh}`);
      ok(`4 [${w}×${h}] 무대는 스크롤되지 않는다(밀어도 입력창이 제자리)`, r.after.top === 0 && same(r.after.dock, b.dock) && same(r.after.text, b.text), JSON.stringify(r.after));
      if (w === 960) ok('4 대화 영역의 스크롤이 바깥으로 번지지 않는다(overscroll-behavior: contain)', r.chatOver === 'contain', r.chatOver);
      await page.close();
    }
  } finally { await browser.close(); }
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
