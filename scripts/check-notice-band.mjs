// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 공지 띠 · 「하루 한 번 새 판 · 공지 확인」의 화면 검사 — 실제 화면을 띄워 놓고 동작을 본다(app/notice-band.js · 설정 → 업데이트·정보 · app/dialog.js 의 node).
//   1) 공지 없음: 띠가 없고 자리를 차지하지 않는다
//   2) 보통 공지 · 대화를 보는 중: 제목 머리 바로 아래 · 대화가 그만큼 내려감(겹치지 않음) · 터미널 보기에서도 같은 자리
//   3) 첫 화면(대화 없음): 무대 맨 위
//   4) 중요 공지: 꼬리표 · 바탕색 · 「자세히 보기」는 홈페이지 주소로만
//   5) 글은 글자로만(HTML 로 풀지 않는다)
//   6) 펼치기 · 접기
//   7) 둘 이상: "1 / 2" · 닫으면 그 번호로 한 번 · 다음 것 · 다 닫으면 사라짐 · 닫기 실패는 조용히
//   8) 방송 { type: checkin } · 창이 다시 앞으로 올 때 다시 읽는다
//   9) 알림 띠: untold 일 때만 · × 없음 · 공지보다 먼저 · 「그대로 두기」 = ack 한 번
//  10) 설정: 스위치의 글 · 「보낸 내용 보기」 · 끌 때 묻는 창 · 「공지」 카드
//  11) 좁은 창(900×600)
//  12) 화면 오류 0 · 네이티브 대화상자 0 · 에이전트에게 가는 길 0
// 시험 데몬 3472 + 임시 상태 폴더(진짜 데몬 3458 · 진짜 허브 · 진짜 상태 폴더 · CLI 접촉 0). 시험 데몬은 개발 폴더에서 도는 시험 포트라 허브로 아무것도 보내지 않는다.
// /api/checkin(읽기) · 쓰는 창구 셋 · /api/update/settings 는 화면에서 가로채 가짜 답을 준다(부른 것을 적어 둔다). 이 화면이 127.0.0.1:3472 밖으로 내보내려던 요청은 끊고 센다.
// IRIS_CAPTURE_DIR 을 주면 장면마다 PNG 를 남긴다. playwright 없으면 SKIP.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

let pass = 0, fail = 0;
const ok = (cond, name, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (v) => JSON.stringify(v);
const near = (a, b, tol = 1.5) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= tol;
/** 될 때까지 기다린다(최대 ms) — 고정된 쉼에 기대지 않는다 */
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { let v = null; try { v = await fn(); } catch {} if (v) return v; if (Date.now() > end) return null; await sleep(60); } };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(import.meta.url);
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ── 0) 글자로 보는 것(지키기로 한 것이 코드에 그대로인지 — 동작은 아래에서 본다) ──
{
  const nb = src('app/notice-band.js'), html = src('app/index.html'), mainJs = src('app/main.js'), pkg = JSON.parse(src('package.json'));
  const inner = nb.split(/\r?\n/).filter((l) => /\.innerHTML\s*=/.test(l));
  ok(inner.length === 1 && /x\.innerHTML = X_SVG;/.test(inner[0]) && !/insertAdjacentHTML|outerHTML|document\.write/.test(nb), '0 notice-band.js 가 HTML 로 넣는 것은 닫기 그림(고정 글자) 하나뿐', J(inner.map((l) => l.trim().slice(0, 80))));
  ok(!/composer-text|QuickChat|\/api\/sessions|Transcript|ws\.send|Planner\.say/.test(nb), '0 notice-band.js 에 입력창 · 새 대화 · 대화 기록으로 가는 길이 없다(공지를 에이전트에게 보내지 않는다)');
  ok(!/\b(?:window\.)?confirm\(/.test(nb.replace(/Dialog\.confirm\(/g, '')) && !/[^.\w]alert\(/.test(nb), '0 notice-band.js 는 네이티브 alert · confirm 을 부르지 않는다');
  ok(!/id="bg-bar"/.test(html), '0 대화 아래의 배경 작업 띠(#bg-bar)를 되살리지 않았다(index.html)');
  const esc = (mainJs.match(/function onEscape\(\) \{[\s\S]*?\n  \}/) || [''])[0];
  ok(esc.length > 200 && !/NoticeBand/.test(esc), '0 onEscape 는 공지 띠를 건드리지 않는다(Esc 로 닫히지 않는다)');
  ok(pkg.scripts?.['verify:notice-band'] === 'node scripts/check-notice-band.mjs', '0 package.json 에 verify:notice-band');
  ok((html.match(/id="st-update-auto"/g) || []).length === 1 && /<script src="\/app\/notice-band\.js"><\/script>/.test(html), '0 스위치는 그대로 하나(#st-update-auto) · notice-band.js 를 불러온다');
}

let pw = null;
for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
if (!pw) { console.log('SKIP 공지 띠 화면: playwright 없음'); console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0); }
const mod = await import(pathToFileURL(pw).href); const chromium = (mod.default || mod).chromium;

const PORT = 3472, BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.IRIS_CAPTURE_DIR || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-noticeband-'));
const soul = path.join(tmp, 'soul'); fs.mkdirSync(path.join(soul, '_agent'), { recursive: true });
const state = path.join(tmp, 'state'); fs.mkdirSync(state);
fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ voice: { preload: false } }), 'utf8');
fs.writeFileSync(path.join(state, 'sessions.json'), '[]', 'utf8');
fs.writeFileSync(path.join(state, 'tutorial.json'), JSON.stringify({ done: true }), 'utf8');
const env = { ...process.env, IRIS_ROOT: soul, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: path.join(tmp, 'mods'), IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0' };
delete env.IRIS_FACE_HUB_URL; delete env.IRIS_FACE_FEEDBACK_URL; // 바깥의 시험 설정을 물려받지 않는다 — 허브 주소가 없는 시험 데몬은 아무것도 보내지 않는다
const d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore', env });

// ── 가짜 데몬 답(화면에서 가로챈다) ──
const UUID = '3f9c1e52-7a40-4b8e-9d21-6c5e0a7b1d44'; // 그림 · 시험용으로 지어낸 번호
const HOME = 'https://iris-workspace.com/notice/2026-12';
const N1 = { id: 'N-20261130-000001', kind: 'info', title: '사용 설명서가 생겼습니다', body: '설정 맨 아래의 「사용 설명서」에서 계정 · 업데이트 · IRIS Doctor 사용법을 찾아볼 수 있습니다.', link: '', starts: '2026-11-30', ends: '2026-12-31', shown: true };
const N2 = { id: 'N-20261130-000002', kind: 'important', title: 'IRIS 저장소 주소가 바뀝니다', body: '12월 20일부터 새 주소에서 새 판을 받습니다. 지금 판은 설정 → 업데이트·정보의 「지금 확인」으로 한 번 업데이트해 주세요. 업데이트하지 않으면 새 판 소식을 받지 못합니다. 업데이트한 뒤에는 따로 할 일이 없습니다.', link: HOME, starts: '2026-11-29', ends: '2026-12-31', shown: true };
const today = new Date(); const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
const DAYS3 = ['2026-11-28', '2026-11-29', '2026-11-30'];
const baseInfo = (over = {}) => ({ enabled: true, told: true, sends: true, why: '', installId: UUID, face: '2.108.0', pkg: '2.0.68', lastAt: new Date(today.getFullYear(), today.getMonth(), today.getDate(), 9, 12).toISOString(), days: DAYS3, notices: [], ...over });
const UPD = (enabled) => ({ mode: 'package', enabled, installed: { face: '2.108.0', package: '2.0.68' }, latest: {}, available: [], lastCheck: null, checkError: null });
const fake = { info: baseInfo(), gets: 0, calls: [], dismissOk: true, offAnswer: null };
const writes = () => fake.calls.filter((c) => c.path !== 'GET');
const setInfo = (over) => { fake.info = baseInfo(over); };

const now = Date.now();
const TITLE = '행사 결과 보고서';
const SESSIONS = [
  { id: 'nb1', cwd: soul, agent: 'claude', model: 'opus', effort: 'high', status: 'idle', title: TITLE, titleSource: 'user', pid: 1, createdAt: now - 600000 },
  { id: 'nb2', cwd: soul, agent: 'codex', model: 'gpt-5.5', effort: 'medium', status: 'idle', title: '11월 지출표', titleSource: 'ai', pid: 2, createdAt: now - 1200000 },
  { id: 'nb3', cwd: soul, agent: 'claude', model: 'sonnet', effort: 'medium', status: 'idle', title: '겨울 가족 여행', titleSource: 'ai', pid: 3, createdAt: now - 3600000 },
];
const T = new Date(now - 300000).toISOString();
const ITEMS = [
  { i: 1, t: T, kind: 'user', text: '작년 결과 보고서를 참고해서 올해 보고서 초안을 만들어 줘' },
  { i: 2, t: T, kind: 'assistant', text: '작년 보고서의 구성을 확인했습니다. 올해 참가자 명단과 사진을 읽고 초안을 쓰겠습니다.' },
];

let browser;
try {
  let health = null;
  for (let i = 0; i < 120 && !health; i++) { await sleep(250); try { const r = await fetch(`${BASE}/api/health`); if (r.ok) health = await r.json(); } catch {} }
  ok(!!health && health.pid === d.pid, `시험 데몬 ${PORT} — /api/health 의 pid = 방금 띄운 것`, J({ health: health?.pid, mine: d.pid }));
  if (!(health && health.pid === d.pid)) throw new Error(`포트 ${PORT} 에서 답하는 것이 방금 띄운 데몬이 아니다 — 여기서 멈춘다`);

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // 안전망: 이 화면이 시험 데몬 밖으로 내보내려던 요청은 끊고 적는다(진짜 홈페이지 · 진짜 허브에 닿지 않게)
  const leaks = [];
  await ctx.route('**/*', (route) => { const u = route.request().url(); if (u.startsWith(`${BASE}/`) || u.startsWith('data:') || u.startsWith('blob:')) return route.fallback(); leaks.push(u.slice(0, 100)); return route.abort(); });
  const p = await ctx.newPage();
  const errs = [], natives = [], sessionPosts = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', (dlg) => { natives.push(dlg.type()); dlg.dismiss().catch(() => {}); });
  p.on('request', (r) => { if (r.method() !== 'GET' && /\/api\/sessions/.test(r.url())) sessionPosts.push(`${r.method()} ${r.url()}`); });
  // 바깥 주소 열기는 화면 안에서 적기만 한다(진짜 창 · 진짜 주소를 열지 않는다)
  await p.addInitScript(() => { try { localStorage.setItem('iris.update.noticed', '1'); } catch {} /* 옛 한 줄 알림(업데이트 확인)이 그림을 가리지 않게 */ window.__opened = []; window.open = (u, t, f) => { window.__opened.push([String(u), String(t || ''), String(f || '')]); return null; }; });

  const reply = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const bodyOf = (route) => { try { return JSON.parse(route.request().postData() || '{}'); } catch { return null; } };
  await p.route(/\/api\/checkin$/, (route) => { if (route.request().method() !== 'GET') return reply(route, 405, {}); fake.gets++; return reply(route, 200, fake.info); });
  await p.route(/\/api\/checkin\/ack$/, (route) => { fake.calls.push({ path: 'ack', body: bodyOf(route) }); fake.info = { ...fake.info, told: true, why: fake.info.why === 'untold' ? '' : fake.info.why }; return reply(route, 200, { ok: true, checkin: fake.info }); });
  await p.route(/\/api\/checkin\/notices\/dismiss$/, (route) => {
    const b = bodyOf(route); fake.calls.push({ path: 'dismiss', body: b });
    if (!fake.dismissOk) return reply(route, 500, { ok: false });
    fake.info = { ...fake.info, notices: fake.info.notices.map((n) => (n.id === b?.id ? { ...n, shown: false } : n)) };
    return reply(route, 200, { ok: true, notices: fake.info.notices });
  });
  await p.route(/\/api\/checkin\/off$/, (route) => {
    const b = bodyOf(route); fake.calls.push({ path: 'off', body: b });
    const had = !!fake.info.installId; const a = fake.offAnswer || { forgot: b?.forget === true && had };
    fake.info = { ...fake.info, enabled: false, sends: false, why: 'off', installId: null, lastAt: null, days: [] };
    return reply(route, 200, { ok: true, enabled: false, forgot: !!a.forgot, hadNumber: had, checkin: fake.info, update: UPD(false) });
  });
  await p.route(/\/api\/update\/settings$/, (route) => { const b = bodyOf(route); fake.calls.push({ path: 'update-settings', body: b }); fake.info = { ...fake.info, enabled: b?.enabled !== false, why: b?.enabled !== false ? '' : 'off' }; return reply(route, 200, UPD(b?.enabled !== false)); });
  await p.route(/\/api\/update$/, (route) => (route.request().method() === 'GET' ? reply(route, 200, UPD(fake.info.enabled)) : route.fallback()));
  await p.route('**/api/sessions/nb1/transcript', (route) => reply(route, 200, { items: ITEMS, meta: {} }));

  // 가짜 대화: 화면의 웹소켓은 시험 데몬에 그대로 잇고, hello 의 목록만 갈아 끼운다(데몬의 목록 방송 · 이 검사가 가짜로 주는 종류의 방송은 거른다)
  let pageWs = null, lastHello = null;
  await p.routeWebSocket(/\/ws$/, (ws) => {
    pageWs = ws; const srv = ws.connectToServer();
    srv.onMessage((m) => { try { const o = JSON.parse(m); if (o.type === 'hello') { o.sessions = SESSIONS; o.handoff = null; lastHello = JSON.stringify(o); ws.send(lastHello); return; } if (o.type === 'sessions' || o.type === 'checkin' || o.type === 'update') return; } catch {} ws.send(m); });
    ws.onMessage((m) => { try { if (JSON.parse(m).type === 'attach') return; } catch {} srv.send(m); });
  });
  /** 데몬이 "바뀌었다"고 방송한 것처럼(번호 없음 — 화면이 GET /api/checkin 으로 다시 읽는다) */
  const cast = () => { const b = { told: fake.info.told, enabled: fake.info.enabled, sends: fake.info.sends, why: fake.info.why, notices: fake.info.notices.filter((n) => n.shown).length }; pageWs.send(JSON.stringify({ type: 'checkin', ...b })); };

  await p.goto(`${BASE}/`);
  await until(() => p.evaluate(() => !!window.NoticeBand && document.querySelectorAll('#session-list .srow').length >= 1), 15000);
  await sleep(900); await p.keyboard.press('Escape'); await sleep(200);
  await p.evaluate(() => { const sig = document.querySelector('#sig'); if (sig) sig.style.display = 'none'; });

  /** 띠와 둘레의 자리 */
  const look = () => p.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const R = (el) => { if (!vis(el)) return null; const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, w: r.width }; };
    const g = (id) => document.getElementById(id); const b = g('nb'); const q = (s) => (b ? b.querySelector(s) : null);
    const btns = b ? [...b.querySelectorAll('button')].filter(vis) : [];
    const tx = q('.nb-tx');
    return {
      exists: !!b, shown: vis(b), kind: b?.dataset.kind || '', id: b?.dataset.id || '', cls: b?.className || '', role: b?.getAttribute('role') || '', label: b?.getAttribute('aria-label') || '',
      tag: q('.nb-tag')?.textContent || '', title: q('.nb-title')?.textContent || '', body: q('.nb-body')?.textContent || '', more: vis(q('.nb-more')) ? q('.nb-more').textContent : '',
      go: vis(q('[data-nb="go"]')), x: vis(q('[data-nb="x"]')), btns: btns.map((x) => `${x.dataset.nb}:${x.textContent.trim()}`), btnRects: btns.map(R),
      expanded: q('[data-nb="tx"]')?.getAttribute('aria-expanded') || '', cut: tx ? tx.scrollWidth > tx.clientWidth + 1 : false, txR: R(tx), bodyR: R(q('.nb-body')),
      bg: b ? getComputedStyle(b).backgroundColor : '', pos: b ? getComputedStyle(b).position : '',
      parent: b?.parentElement?.id || '', prev: b?.previousElementSibling?.id || '', first: !!b && b.parentElement?.firstElementChild === b,
      kids: b ? b.querySelectorAll('img, script, iframe, a, .nb-title *, .nb-body *').length : 0,
      r: R(b), head: R(g('view-head')), chat: R(g('chat-wrap')), term: R(g('term-wrap')), dock: R(g('dock')), composer: R(g('composer')), stage: R(g('stage')), view: R(g('view')),
      vw: innerWidth, vh: innerHeight, docW: document.documentElement.scrollWidth, stageSW: g('stage').scrollWidth, stageCW: g('stage').clientWidth, nbSW: b ? b.scrollWidth : 0, nbCW: b ? b.clientWidth : 0,
      composerText: g('composer-text').value, xss: window.__xss || 0, active: document.activeElement?.dataset?.nb || document.activeElement?.id || document.activeElement?.tagName || '',
    };
  });
  /** 가짜 상태를 바꾸고 방송 → 띠가 그 모습이 될 때까지 */
  const show = async (over, want) => { setInfo(over); cast(); return (await until(async () => { const s = await look(); return want(s) ? s : null; }, 6000)) || look(); };
  const shot = async (name) => { if (!SHOTS) return; await sleep(250); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
  const openChat = async () => { await p.locator('#session-list').getByText(TITLE).first().click(); await until(() => p.evaluate(() => !document.getElementById('view').hidden && document.querySelectorAll('#chat .msg').length >= 2), 6000); await sleep(200); };
  const goHome = async () => { await p.locator('#btn-home').click(); await until(() => p.evaluate(() => document.getElementById('view').hidden), 4000); await sleep(150); };
  /** 안내 창(#dlg)의 모습 */
  const dlg = () => p.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0; const g = (id) => document.getElementById(id); const el = g('dlg');
    if (!el || el.hidden) return { open: false };
    const t = (id) => (vis(g(id)) ? g(id).textContent : null); const chk = g('nb-forget'); const idEl = g('nb-sent-id');
    return { open: true, title: g('dlg-title').textContent, msg: g('dlg-msg').textContent, okBtn: g('dlg-ok').textContent, cancelBtn: vis(g('dlg-cancel')) ? g('dlg-cancel').textContent : '', danger: g('dlg-ok').classList.contains('danger'),
      chk: vis(chk), chkOn: !!chk?.checked, chkLabel: vis(chk) ? chk.closest('label').textContent : '',
      sentId: t('nb-sent-id'), sentIdTag: vis(idEl) ? idEl.tagName : '', sentIdFont: vis(idEl) ? getComputedStyle(idEl).fontFamily : '', sentIdKids: vis(idEl) ? idEl.children.length : 0,
      face: t('nb-sent-face'), pkg: t('nb-sent-pkg'), last: t('nb-sent-last'), days: t('nb-sent-days'), why: t('nb-sent-why'), note: vis(document.querySelector('.nb-sent-note')) ? document.querySelector('.nb-sent-note').textContent : '',
      active: document.activeElement?.id || '' };
  });
  const dlgOpen = (title) => until(async () => { const s = await dlg(); return s.open && (!title || s.title === title) ? s : null; }, 5000);
  const dlgGone = () => until(async () => !(await dlg()).open, 5000);

  // ── 1) 공지 없음 ─────────────────────────────────────────────────────────────
  await until(() => fake.gets >= 1, 5000);
  ok(fake.gets >= 1, '8 창이 붙으면 GET /api/checkin 으로 한 번은 읽는다', `${fake.gets}번`);
  let s = await look();
  ok(s.exists && !s.shown && s.r === null, '1 공지가 없으면 띠가 보이지 않는다(자리 0)', J({ exists: s.exists, shown: s.shown }));
  const home0 = s;
  ok(!!home0.dock && !!home0.stage && home0.composer.bottom <= home0.vh, '1 첫 화면: 입력창이 화면 안', J(home0.composer));
  await openChat();
  const chat0 = await look();
  ok(!chat0.shown && near(chat0.chat.top, chat0.head.bottom), '1 대화를 보는 중: 띠가 없으면 대화가 제목 머리 바로 아래에서 시작한다', J({ head: chat0.head?.bottom, chat: chat0.chat?.top }));

  // ── 2) 보통 공지 1건 · 대화를 보는 중 ────────────────────────────────────────
  s = await show({ notices: [N1] }, (v) => v.shown && v.id === N1.id);
  ok(s.shown && s.kind === 'notice' && s.id === N1.id, '2 보통 공지 1건 → 띠가 보인다', J({ shown: s.shown, kind: s.kind, id: s.id }));
  ok(s.parent === 'view' && s.prev === 'view-head' && near(s.r.top, s.head.bottom), '2 띠는 제목 머리 바로 아래(띠의 위 = 머리의 아래)', J({ parent: s.parent, prev: s.prev, top: s.r?.top, head: s.head?.bottom }));
  ok(near(s.chat.top, s.r.bottom) && near(s.chat.top - chat0.chat.top, s.r.h) && s.r.h >= 24, '2 대화 영역이 띠의 높이만큼 내려간다(겹치지 않는다)', J({ band: s.r, chat: s.chat?.top, before: chat0.chat.top }));
  ok(near(s.head.top, chat0.head.top) && near(s.head.bottom, chat0.head.bottom) && near(s.dock.top, chat0.dock.top) && near(s.dock.bottom, chat0.dock.bottom), '2 제목 머리 · 입력창의 자리는 그대로(대화만 줄어든다)', J({ dock: [s.dock.top, chat0.dock.top] }));
  ok(s.composer.bottom <= s.vh && s.composer.top >= s.r.bottom, '2 입력창이 화면 안이고 띠와 겹치지 않는다', J(s.composer));
  ok(s.pos !== 'absolute' && s.pos !== 'fixed', '2 띠는 흐름 안의 줄이다(떠 있는 층이 아니다)', s.pos);
  ok(s.tag === 'IRIS 공지' && s.title === N1.title && s.body === N1.body, '2 꼬리표 「IRIS 공지」 · 제목 · 내용', J([s.tag, s.title]));
  ok(s.x === true && s.go === false && s.more === '' && J(s.btns) === J(['tx:' + N1.title + N1.body, 'x:']), '2 × 있음 · 링크가 없으면 「자세히 보기」 없음 · 한 건이면 "1 / N" 없음', J(s.btns));
  ok(s.role === 'status' && !/\bopen\b/.test(s.cls) && s.expanded === 'false', '2 role="status" · 접힌 채로 시작', J([s.role, s.cls, s.expanded]));
  const infoBg = s.bg;
  await shot('01-보통 띠');
  // 터미널 보기에서도 같은 자리
  await p.locator('#btn-mode-term').click(); await sleep(500);
  s = await look();
  ok(s.shown && s.prev === 'view-head' && near(s.r.top, s.head.bottom) && !!s.term && near(s.term.top, s.r.bottom), '2 터미널 보기에서도 제목 머리 바로 아래 · 터미널이 그만큼 내려간다', J({ band: s.r, term: s.term?.top }));
  await p.locator('#btn-mode-chat').click(); await sleep(300);
  // Esc 로 닫히지 않는다
  await p.keyboard.press('Escape'); await sleep(450); await p.keyboard.press('Escape'); await sleep(250);
  s = await look();
  ok(s.shown && s.id === N1.id && writes().length === 0, '2 Esc 로 닫히지 않는다(쓰는 창구 0건)', J({ shown: s.shown, writes: writes().length }));

  // ── 3) 첫 화면(대화 없음) ────────────────────────────────────────────────────
  await goHome();
  s = await look();
  ok(s.shown && s.parent === 'stage' && s.first && near(s.r.top, s.stage.top) && near(s.r.left, s.stage.left), '3 첫 화면: 띠가 무대 맨 위', J({ parent: s.parent, first: s.first, top: s.r?.top, stage: s.stage?.top }));
  ok(near(s.dock.top, home0.dock.top) && near(s.dock.bottom, home0.dock.bottom) && s.composer.bottom <= s.vh && s.composer.top >= s.r.bottom, '3 첫 화면: 입력창의 자리는 그대로 · 화면 안 · 띠와 겹치지 않는다', J({ dock: [s.dock.top, home0.dock.top] }));
  await shot('04-첫 화면');
  await openChat();
  s = await look();
  ok(s.shown && s.parent === 'view' && s.prev === 'view-head', '3 대화를 다시 열면 띠가 제목 머리 아래로 돌아온다', J({ parent: s.parent, prev: s.prev }));

  // ── 4) 중요 공지 ─────────────────────────────────────────────────────────────
  s = await show({ notices: [N2] }, (v) => v.shown && v.id === N2.id);
  ok(s.tag === 'IRIS 공지 · 중요' && /\bimp\b/.test(s.cls), '4 중요 공지: 꼬리표 「IRIS 공지 · 중요」', J([s.tag, s.cls]));
  ok(!!s.bg && s.bg !== infoBg, '4 중요 공지의 바탕색이 보통과 다르다', J([infoBg, s.bg]));
  ok(s.go === true && s.x === true, '4 홈페이지 링크가 있으면 「자세히 보기」가 보인다', J(s.btns));
  await p.locator('#nb [data-nb="go"]').click(); await sleep(200);
  let opened = await p.evaluate(() => window.__opened);
  ok(opened.length === 1 && opened[0][0] === HOME && opened[0][1] === '_blank' && (await p.evaluate(() => location.pathname)) === '/', '4 「자세히 보기」 = 그 홈페이지 주소를 새 창 요청으로 한 번(이 창의 주소는 그대로)', J(opened));
  await shot('02-중요 띠');
  for (const [label, link] of [['다른 주소', 'https://example.com/x'], ['http', 'http://iris-workspace.com/x'], ['비슷한 주소', 'https://iris-workspace.com.evil.example/x'], ['스크립트', 'javascript:alert(1)'], ['계정이 붙은 주소', 'https://user@iris-workspace.com/x']]) {
    s = await show({ notices: [{ ...N2, id: `N-link-${label.length}-${link.length}`, link }] }, (v) => v.shown && v.id.startsWith('N-link-') && v.id.endsWith(String(link.length)));
    ok(s.shown && s.go === false && s.title === N2.title, `4 링크가 홈페이지 주소가 아니면(${label}) 단추가 없다(공지는 보인다)`, J(s.btns));
  }
  opened = await p.evaluate(() => window.__opened);
  ok(opened.length === 1, '4 그 밖의 주소는 한 번도 열리지 않았다', J(opened));

  // ── 5) 글은 글자로만 ─────────────────────────────────────────────────────────
  const EVIL_T = '<img src=x onerror="window.__xss=1">공지', EVIL_B = '<b>굵게</b><script>window.__xss=2</script><img src=x onerror="window.__xss=3"> 끝';
  s = await show({ notices: [{ ...N1, id: 'N-evil-1', title: EVIL_T, body: EVIL_B }] }, (v) => v.shown && v.id === 'N-evil-1');
  ok(s.title === EVIL_T && s.body === EVIL_B, '5 제목 · 내용의 꺾쇠가 글자 그대로 보인다', J([s.title, s.body]));
  ok(s.kids === 0 && s.xss === 0, '5 띠 안에 img · script · 링크 · 글 속 요소가 하나도 만들어지지 않는다(스크립트도 돌지 않았다)', J({ kids: s.kids, xss: s.xss }));
  await p.locator('#nb [data-nb="tx"]').click(); await sleep(200);
  s = await look();
  ok(s.kids === 0 && s.xss === 0 && s.body === EVIL_B, '5 펼쳐도 글자 그대로다', J({ kids: s.kids, xss: s.xss }));

  // ── 6) 펼치기 · 접기 ─────────────────────────────────────────────────────────
  s = await show({ notices: [N2] }, (v) => v.shown && v.id === N2.id && v.expanded === 'false');
  const closedH = s.r.h;
  ok(s.cut === true && s.expanded === 'false', '6 접힌 띠: 긴 내용은 한 줄에서 말줄임', J({ cut: s.cut, h: s.r.h }));
  await p.locator('#nb [data-nb="tx"]').click();
  s = (await until(async () => { const v = await look(); return v.expanded === 'true' ? v : null; }, 3000)) || await look();
  ok(/\bopen\b/.test(s.cls) && s.expanded === 'true' && s.r.h > closedH + 10 && s.cut === false && !!s.bodyR && s.bodyR.bottom <= s.r.bottom + 0.5 && s.body === N2.body, '6 글 자리를 누르면 펼쳐져 내용 전체가 보인다', J({ cls: s.cls, h: [closedH, s.r.h], cut: s.cut }));
  ok(near(s.chat.top, s.r.bottom) && near(s.r.top, s.head.bottom) && s.composer.bottom <= s.vh, '6 펼친 만큼 대화가 더 내려간다(겹치지 않는다 · 입력창은 화면 안)', J({ band: s.r.bottom, chat: s.chat.top }));
  ok(s.active === 'tx', '6 펼친 뒤에도 초점이 글 자리 단추에 남는다(키보드로 다시 접을 수 있다)', s.active);
  await shot('03-펼친 띠');
  await p.keyboard.press('Enter');
  s = (await until(async () => { const v = await look(); return v.expanded === 'false' ? v : null; }, 3000)) || await look();
  ok(s.expanded === 'false' && near(s.r.h, closedH) && s.cut === true, '6 다시 누르면(키보드 Enter) 접힌다', J({ expanded: s.expanded, h: s.r.h }));
  ok(writes().length === 0, '6 여기까지 쓰는 창구 0건(펼치기 · 자세히 보기는 데몬에 적지 않는다)', J(writes()));

  // ── 7) 둘 이상 ───────────────────────────────────────────────────────────────
  const A = { ...N2, id: 'N-20261130-00000A' }, B = { ...N1, id: 'N-20261130-00000B' };
  s = await show({ notices: [A, B] }, (v) => v.shown && v.id === A.id && v.more !== '');
  ok(s.more === '1 / 2' && s.id === A.id && s.title === A.title, '7 띠로 보일 공지가 둘이면 "1 / 2" · 데몬이 준 차례의 첫 것(중요)이 먼저', J([s.more, s.id]));
  let w0 = writes().length;
  await p.locator('#nb [data-nb="x"]').click();
  s = (await until(async () => { const v = await look(); return v.id === B.id ? v : null; }, 4000)) || await look();
  let dz = writes().slice(w0);
  ok(dz.length === 1 && dz[0].path === 'dismiss' && J(dz[0].body) === J({ id: A.id }), '7 × → POST /api/checkin/notices/dismiss 가 그 번호로 한 번', J(dz));
  ok(s.shown && s.id === B.id && s.title === B.title && s.tag === 'IRIS 공지' && s.more === '', '7 닫으면 다음 공지가 보인다(한 건 남으면 "1 / N" 없음)', J([s.id, s.more]));
  // 닫기 실패는 조용히
  fake.dismissOk = false; w0 = writes().length;
  await p.locator('#nb [data-nb="x"]').click();
  await until(() => writes().length === w0 + 1, 3000); await sleep(400);
  s = await look(); let dg = await dlg();
  ok(writes().length === w0 + 1 && s.shown && s.id === B.id && !dg.open, '7 닫기가 실패하면 조용히 그대로 둔다(띠 그대로 · 알림 창 없음)', J({ writes: writes().length - w0, shown: s.shown, dlg: dg.open }));
  fake.dismissOk = true; w0 = writes().length;
  await p.locator('#nb [data-nb="x"]').click();
  s = (await until(async () => { const v = await look(); return !v.shown ? v : null; }, 4000)) || await look();
  dz = writes().slice(w0);
  ok(dz.length === 1 && J(dz[0].body) === J({ id: B.id }) && !s.shown, '7 다 닫으면 띠가 사라진다', J({ dz, shown: s.shown }));
  ok(near(s.chat.top, chat0.chat.top) && near(s.chat.bottom, chat0.chat.bottom) && near(s.dock.top, chat0.dock.top) && near(s.stage.bottom, chat0.stage.bottom), '1 띠가 사라지면 대화 · 입력창 · 무대의 자리가 띠 없는 때와 같다', J({ chat: [s.chat.top, chat0.chat.top] }));

  // ── 8) 다시 읽는 때 ──────────────────────────────────────────────────────────
  let g0 = fake.gets;
  s = await show({ notices: [N1] }, (v) => v.shown && v.id === N1.id);
  ok(s.shown && s.id === N1.id && fake.gets > g0, '8 방송 { type: checkin } 을 받으면 다시 읽어 띠가 바뀐다', J({ gets: fake.gets - g0, id: s.id }));
  // 데몬과 다시 붙었을 때(hello)
  setInfo({ notices: [{ ...N1, id: 'N-hello-1', title: '다시 붙은 뒤의 공지' }] }); g0 = fake.gets;
  pageWs.send(lastHello);
  s = (await until(async () => { const v = await look(); return v.id === 'N-hello-1' ? v : null; }, 5000)) || await look();
  ok(s.id === 'N-hello-1' && fake.gets > g0, '8 hello(데몬과 다시 붙음)를 받으면 다시 읽는다', J({ gets: fake.gets - g0, id: s.id }));
  // 창이 다시 앞으로: 보통 공지는 서울 자정에 방송 없이 shown 이 꺼진다
  setInfo({ notices: [{ ...N1, id: 'N-hello-1', shown: false }] });
  await sleep(5300); g0 = fake.gets;
  await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  s = (await until(async () => { const v = await look(); return !v.shown ? v : null; }, 4000)) || await look();
  ok(fake.gets === g0 + 1 && !s.shown, '8 창이 다시 앞으로 오면 다시 읽는다 — 방송 없이 내려간 보통 공지가 띠에서 사라진다', J({ gets: fake.gets - g0, shown: s.shown }));
  g0 = fake.gets;
  await p.evaluate(() => { for (let i = 0; i < 4; i++) window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(500);
  ok(fake.gets === g0, '8 잇달아 앞으로 와도 바로 또 읽지는 않는다(5초에 한 번)', `${fake.gets - g0}번`);

  // ── 9) 알림 띠 ───────────────────────────────────────────────────────────────
  const A_TITLE = '하루 한 번 새 판 · 공지 확인이 달라졌습니다';
  const A_BODY = '이 판부터 새 판 · 공지를 확인할 때 무작위 설치 번호와 판 번호를 IRIS 서버로 보냅니다. 대화와 파일에 관한 것은 보내지 않습니다.';
  const UNTOLD = { told: false, sends: false, why: 'untold', installId: null, lastAt: null, days: [], notices: [N2] };
  s = await show(UNTOLD, (v) => v.shown && v.kind === 'alert');
  ok(s.kind === 'alert' && s.tag === 'IRIS 알림' && s.title === A_TITLE && s.body === A_BODY, '9 아직 알리지 않은 PC(untold) → 알림 띠 · 꼬리표 「IRIS 알림」 · 제목 · 내용', J([s.kind, s.tag, s.title]));
  ok(J(s.btns) === J(['keep:그대로 두기', 'off:끄기', 'sent:보낸 내용 보기']) && s.x === false && s.go === false, '9 단추 셋(그대로 두기 · 끄기 · 보낸 내용 보기) · × 없음', J(s.btns));
  ok(s.id === '' && s.title !== N2.title && s.more === '', '9 알림 띠가 공지보다 먼저 보인다(띠로 보일 중요 공지가 있어도)', J([s.id, s.title]));
  ok(s.role === 'region' && s.label === 'IRIS 알림' && /\bopen\b/.test(s.cls) && s.cut === false && !!s.bodyR && s.bodyR.bottom <= s.r.bottom + 0.5, '9 role="region" + 이름 · 처음부터 펼친 모습(내용이 다 보인다)', J([s.role, s.label, s.cls]));
  ok(s.prev === 'view-head' && near(s.r.top, s.head.bottom) && near(s.chat.top, s.r.bottom) && s.composer.bottom <= s.vh, '9 알림 띠도 같은 자리(제목 머리 바로 아래 · 대화를 민다)', J({ band: s.r, chat: s.chat.top }));
  await shot('05-알림 띠');
  await p.keyboard.press('Escape'); await sleep(450);
  s = await look();
  ok(s.kind === 'alert' && writes().filter((c) => c.path === 'ack').length === 0, '9 Esc 로는 사라지지 않는다(답할 때까지 남는다)');
  // 「보낸 내용 보기」 — 아직 보내지 않은 PC
  await p.locator('#nb [data-nb="sent"]').click();
  dg = await dlgOpen('IRIS가 보낸 내용');
  ok(!!dg && dg.sentId === '없음 — 아직 보내지 않았습니다' && dg.last === '아직 없음' && dg.days === '아직 없음' && dg.why === '아직 알리지 않아 보내지 않았습니다.', '9 알림 띠의 「보낸 내용 보기」 → 설치 번호 없음 · 아직 없음 · 까닭(untold) 한 줄', J(dg));
  await p.locator('#dlg-ok').click(); await dlgGone();
  // 「끄기」 → 묻는 창 → 취소
  w0 = writes().length;
  await p.locator('#nb [data-nb="off"]').click();
  dg = await dlgOpen('새 판 · 공지 확인을 끌까요?');
  ok(!!dg && dg.chk === false && dg.okBtn === '끄기' && dg.cancelBtn === '취소', '9 알림 띠의 「끄기」 → 끄는 창(설치 번호가 없으니 체크 줄 없음)', J(dg));
  await p.locator('#dlg-cancel').click(); await dlgGone();
  s = await look();
  ok(writes().length === w0 && s.kind === 'alert', '9 「취소」면 아무것도 부르지 않고 알림 띠가 남는다', J({ writes: writes().length - w0, kind: s.kind }));
  // 「그대로 두기」
  await p.locator('#nb [data-nb="keep"]').click();
  s = (await until(async () => { const v = await look(); return v.kind === 'notice' ? v : null; }, 4000)) || await look();
  dz = writes().slice(w0);
  ok(dz.length === 1 && dz[0].path === 'ack', '9 「그대로 두기」 → POST /api/checkin/ack 한 번', J(dz));
  ok(s.kind === 'notice' && s.id === N2.id && s.x === true, '9 답하면 알림 띠가 사라지고 그 뒤의 공지가 보인다', J([s.kind, s.id]));
  for (const [i, [label, over]] of [['dev', { told: false, sends: false, why: 'dev' }], ['test', { told: false, sends: false, why: 'test' }], ['off', { enabled: false, told: false, sends: false, why: 'off' }], ['이미 알림', { told: true, why: '' }], ['why 가 untold 인데 꺼져 있음', { enabled: false, told: false, sends: false, why: 'untold' }]].entries()) {
    const id = `N-why-${i}`;
    s = await show({ ...over, notices: [{ ...N1, id }] }, (v) => v.shown && v.id === id);
    ok(s.kind === 'notice' && s.id === id && s.tag === 'IRIS 공지', `9 알림 띠는 보이지 않는다(${label}) — 공지만 보인다`, J([s.kind, s.id, s.tag]));
  }

  // ── 10) 설정 → 업데이트·정보 ─────────────────────────────────────────────────
  const EVIL = { ...N1, id: 'N-evil-2', title: '<img src=x onerror="window.__xss=4">', body: '<b>굵게</b><script>window.__xss=5</script>', link: 'https://example.com/x' };
  setInfo({ notices: [{ ...A, shown: false }, B, EVIL] }); cast();
  await until(async () => (await look()).id === B.id, 4000);
  g0 = fake.gets;
  await p.evaluate(() => Settings.show('about'));
  const st = () => p.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0; const g = (id) => document.getElementById(id);
    const sw = g('st-update-auto'), row = sw.closest('.st-opt'), grp = sw.closest('.st-grp'), card = g('st-notices-grp'), pane = document.querySelector('.st-pane[data-pane="about"]');
    const t = (el) => (el ? el.textContent : '');
    return { paneShown: vis(pane), name: t(row.querySelector('.st-opt-text label')), sub: t(row.querySelector('small')), sent: vis(g('st-sent')) ? g('st-sent').textContent : '', sentIn: !!g('st-sent') && row.contains(g('st-sent')),
      type: sw.type, checked: sw.checked, disabled: sw.disabled, sws: grp.querySelectorAll('input.sw').length, swShown: vis(sw),
      order: [...pane.querySelectorAll(':scope > .st-grp')].map((x) => t(x.querySelector('h3')).trim()), cardShown: vis(card),
      rows: [...card.querySelectorAll('.nb-row')].map((r) => ({ id: r.dataset.id, tag: t(r.querySelector('.nb-tag')), title: t(r.querySelector('.nb-row-t')), date: t(r.querySelector('.nb-row-d')), body: t(r.querySelector('.nb-row-b')), go: [...r.querySelectorAll('button')].map((b) => b.textContent).join('|'), kids: r.querySelectorAll('img, script, a, .nb-row-t *, .nb-row-b *').length })),
      empty: vis(card.querySelector('.nb-empty')) ? card.querySelector('.nb-empty').textContent : '', hint: t(card.querySelector('.st-hint')), xss: window.__xss || 0 };
  });
  let v = (await until(async () => { const x = await st(); return x.swShown && x.rows.length === 3 ? x : null; }, 6000)) || await st();
  ok(v.paneShown && v.swShown && v.type === 'checkbox' && v.sws === 1, '10 스위치는 그대로 하나(#st-update-auto · 업데이트 카드 안)', J({ type: v.type, sws: v.sws }));
  ok(v.name === '하루 한 번 새 판 · 공지 확인', '10 스위치의 새 제목 = 「하루 한 번 새 판 · 공지 확인」', v.name);
  ok(['새 판과 공지가 있는지 확인합니다.', '무작위 설치 번호와 판 번호만 IRIS 서버로 보냅니다.', '대화 · 파일에 관한 것은 보내지 않습니다.', '내려받기는 위 단추를 누를 때만 합니다.'].every((x) => v.sub.includes(x)), '10 설명: 무엇을 확인하고 · 무엇만 보내고 · 무엇을 보내지 않는지', v.sub);
  ok(v.sent === '보낸 내용 보기' && v.sentIn && v.sub.trim().endsWith('보낸 내용 보기'), '10 설명 끝에 글자 단추 「보낸 내용 보기」', J([v.sent, v.sentIn]));
  ok(v.checked === true && v.disabled === false, '10 켜져 있는 PC 에서는 스위치가 켜져 있다');
  ok(v.order.length === 3 && v.order[0].startsWith('업데이트') && v.order[1] === '공지' && v.order[2] === '정보' && v.cardShown, '10 「공지」 카드가 「업데이트」와 「정보」 사이에 있다', J(v.order));
  ok(fake.gets > g0, '10 묶음을 열면 GET /api/checkin 으로 다시 읽는다', `${fake.gets - g0}번`);
  ok(v.rows.length === 3 && v.rows[0].id === A.id && v.rows[0].tag === '중요' && v.rows[0].title === A.title && v.rows[0].date === A.starts && v.rows[0].body === A.body && v.rows[0].go === '자세히 보기', '10 「공지」 카드: 띠에서 내려간 것도 한 줄로([중요] · 제목 · 날짜 · 내용 · 자세히 보기)', J(v.rows[0]));
  ok(v.rows[1].id === B.id && v.rows[1].tag === '' && v.rows[1].title === B.title && v.rows[1].date === B.starts && v.rows[1].go === '', '10 「공지」 카드: 보통 공지는 꼬리표 없음 · 링크가 없으면 단추 없음', J(v.rows[1]));
  ok(v.rows[2].title === EVIL.title && v.rows[2].body === EVIL.body && v.rows[2].kids === 0 && v.rows[2].go === '' && v.xss === 0, '10 「공지」 카드의 글도 글자로만 · 홈페이지가 아닌 링크는 단추 없음', J(v.rows[2]));
  ok(v.hint === '공지는 하루 한 번 새 판 · 공지 확인 때 받습니다. 그 확인을 꺼 두면 공지도 오지 않습니다.', '10 「공지」 카드 맨 아래의 흐린 줄', v.hint);
  const o0 = (await p.evaluate(() => window.__opened)).length;
  await p.locator('#st-notices .nb-row button').first().click(); await sleep(200);
  opened = await p.evaluate(() => window.__opened);
  ok(opened.length === o0 + 1 && opened[opened.length - 1][0] === HOME, '10 카드의 「자세히 보기」도 홈페이지 주소를 새 창 요청으로', J(opened.slice(o0)));
  await shot('06-설정');

  // 「보낸 내용 보기」
  w0 = writes().length;
  await p.locator('#st-sent').click();
  dg = await dlgOpen('IRIS가 보낸 내용');
  ok(!!dg && dg.sentId === UUID && dg.sentIdTag === 'CODE' && dg.sentIdKids === 0 && /Cascadia|Consolas|D2Coding|monospace/i.test(dg.sentIdFont), '10 「보낸 내용 보기」: 설치 번호가 글자로 · 고정폭 글꼴', J([dg?.sentId, dg?.sentIdTag, dg?.sentIdFont]));
  ok(!!dg && dg.face === '2.108.0' && dg.pkg === '2.0.68' && dg.last === '오늘 09:12' && dg.days === '11/30 · 11/29 · 11/28', '10 「보낸 내용 보기」: 창의 판 · 설치 패키지의 판 · 마지막으로 보낸 때 · 보낸 날(최근 것부터)', J([dg?.face, dg?.pkg, dg?.last, dg?.days]));
  ok(!!dg && dg.note === '보내는 것은 설치 번호와 판 번호가 전부입니다. 받는 쪽은 받은 날짜를 함께 적습니다. 대화 · 파일 · 폴더 이름 · 계정에 관한 것은 보내지 않습니다.' && dg.why === null && dg.okBtn === '닫기' && dg.cancelBtn === '', '10 「보낸 내용 보기」: 아래 한 줄 · 보내는 PC 면 까닭 줄 없음 · 단추는 「닫기」 하나', J([dg?.note, dg?.why]));
  await shot('07-보낸 내용 보기');
  await p.locator('#dlg-ok').click(); await dlgGone();
  v = await st();
  ok(v.checked === true && writes().length === w0, '10 설명 안의 단추를 눌러도 스위치는 바뀌지 않는다(쓰는 창구 0건)', J({ checked: v.checked, writes: writes().length - w0 }));
  const DAYS12 = Array.from({ length: 12 }, (_, i) => `2026-11-${String(19 + i).padStart(2, '0')}`);
  for (const [why, line] of [['dev', '이 PC는 개발 폴더에서 실행 중이라 보내지 않습니다.'], ['test', '시험용으로 실행 중이라 보내지 않습니다.'], ['off', '새 판 · 공지 확인을 꺼 두어 보내지 않습니다.']]) {
    setInfo({ sends: false, why, enabled: why !== 'off', installId: why === 'dev' ? '<i>x</i>' : null, pkg: null, lastAt: null, days: why === 'dev' ? DAYS12 : [] });
    await p.locator('#st-sent').click();
    dg = await dlgOpen('IRIS가 보낸 내용');
    ok(!!dg && dg.why === line && dg.pkg === '알 수 없음' && dg.last === '아직 없음', `10 「보낸 내용 보기」: 보내지 않는 PC 의 까닭 한 줄(${why}) · 모르는 판 = 「알 수 없음」 · 보낸 적 없음 = 「아직 없음」`, J([dg?.why, dg?.pkg, dg?.last]));
    if (why === 'dev') ok(!!dg && dg.sentId === '<i>x</i>' && dg.sentIdKids === 0 && dg.days === '11/30 · 11/29 · 11/28 · 11/27 · 11/26 · 11/25 · 11/24 · 11/23 · 11/22 · 11/21 외 2일', '10 「보낸 내용 보기」: 번호 자리의 꺾쇠도 글자 그대로 · 보낸 날은 10개 + "외 N일"', J([dg?.sentId, dg?.days]));
    else ok(!!dg && dg.sentId === '없음 — 아직 보내지 않았습니다' && dg.days === '아직 없음', `10 「보낸 내용 보기」: 번호가 없으면 「없음 — 아직 보내지 않았습니다」(${why})`, J([dg?.sentId, dg?.days]));
    await p.keyboard.press('Enter'); await dlgGone();
  }

  // 「공지」 카드: 하나도 없을 때 · 묶음을 열 때마다 다시 읽기(방송 없이)
  setInfo({ notices: [] }); g0 = fake.gets;
  await p.evaluate(() => Settings.showPane('about'));
  v = (await until(async () => { const x = await st(); return x.empty ? x : null; }, 5000)) || await st();
  ok(fake.gets > g0 && v.rows.length === 0 && v.empty === '지금 볼 공지가 없습니다.', '10 「공지」 카드: 하나도 없으면 「지금 볼 공지가 없습니다.」(묶음을 다시 열면 다시 읽는다)', J({ gets: fake.gets - g0, empty: v.empty }));

  // 끌 때 묻는 창
  const sw = p.locator('#st-update-auto');
  const offCalls = () => writes().filter((c) => c.path === 'off');
  const NOTE = '서버의 기록은 지우지 못했습니다';
  const noteShown = () => p.evaluate((t) => document.body.innerText.includes(t), NOTE);
  setInfo({}); w0 = writes().length;
  await sw.click();
  dg = await dlgOpen('새 판 · 공지 확인을 끌까요?');
  v = await st();
  ok(!!dg && v.checked === true && writes().length === w0, '10 스위치를 끄면 바로 끄지 않고 창이 먼저 뜬다(묻는 동안 켜진 채 · 쓰는 창구 0건)', J({ dlg: !!dg, checked: v.checked, writes: writes().length - w0 }));
  ok(!!dg && dg.msg.includes('끄면 설치 번호를 이 PC에서 지우고 더 보내지 않습니다. 새 판은 「지금 확인」으로 직접 확인할 수 있습니다.'), '10 끄는 창: 묻는 말 한 문장 + 짧은 설명', dg?.msg);
  ok(!!dg && dg.chk === true && dg.chkOn === false && dg.chkLabel === '지금까지 서버에 보낸 기록도 지우기', '10 끄는 창: 체크 한 줄(꺼진 채로 시작) — 설치 번호가 있는 PC', J([dg?.chk, dg?.chkOn, dg?.chkLabel]));
  ok(!!dg && dg.okBtn === '끄기' && dg.cancelBtn === '취소', '10 끄는 창: 단추 = 「취소」 · 「끄기」', J([dg?.cancelBtn, dg?.okBtn]));
  await shot('08-끄는 창');
  // 키보드: Tab 으로 체크 줄에 닿고, 그 위의 Enter 는 「끄기」가 아니라 체크를 바꾼다
  await p.keyboard.press('Tab'); let k1 = await dlg();
  await p.keyboard.press('Enter'); let k2 = await dlg();
  await p.keyboard.press('Enter'); let k3 = await dlg();
  ok(k1.active === 'nb-forget' && k2.open && k2.chkOn === true && k3.open && k3.chkOn === false && writes().length === w0, '10 끄는 창: Tab 으로 체크 줄에 닿고 그 위의 Enter 는 체크만 바꾼다(창은 그대로 · 0건)', J([k1.active, k2.chkOn, k3.chkOn]));
  await p.locator('#dlg-cancel').click(); await dlgGone();
  v = await st();
  ok(v.checked === true && writes().length === w0, '10 「취소」면 스위치는 켜진 채(쓰는 창구 0건)', J({ checked: v.checked, writes: writes().length - w0 }));
  await sw.click(); await dlgOpen('새 판 · 공지 확인을 끌까요?');
  await p.keyboard.press('Escape'); await dlgGone();
  v = await st();
  ok(v.checked === true && writes().length === w0, '10 Esc 도 취소다(켜진 채 · 0건)', J({ checked: v.checked, writes: writes().length - w0 }));
  // 「끄기」 + 체크
  await sw.click(); await dlgOpen('새 판 · 공지 확인을 끌까요?');
  await p.locator('#nb-forget').click();
  await p.locator('#dlg-ok').click(); await dlgGone();
  v = (await until(async () => { const x = await st(); return x.checked === false ? x : null; }, 4000)) || await st();
  dz = writes().slice(w0);
  ok(dz.length === 1 && dz[0].path === 'off' && J(dz[0].body) === J({ forget: true }), '10 「끄기」 + 체크 → POST /api/checkin/off { forget: true } 한 번', J(dz));
  ok(v.checked === false, '10 끈 뒤 스위치가 꺼져 있다');
  await sleep(500);
  ok(!(await noteShown()) && !(await dlg()).open, '10 서버가 지웠으면 따로 알리지 않는다');
  // 다시 켜기 = 지금까지의 길
  w0 = writes().length;
  await sw.click();
  v = (await until(async () => { const x = await st(); return x.checked === true && writes().length === w0 + 1 ? x : null; }, 4000)) || await st();
  dz = writes().slice(w0); dg = await dlg();
  ok(dz.length === 1 && dz[0].path === 'update-settings' && J(dz[0].body) === J({ enabled: true }) && v.checked === true && !dg.open, '10 켤 때는 묻지 않고 지금까지의 길(POST /api/update/settings { enabled: true })', J(dz));
  // 설치 번호가 없는 PC: 체크 줄이 없다 · forget 은 거짓 · 알림 없음
  setInfo({ installId: null, lastAt: null, days: [] }); w0 = writes().length;
  await sw.click();
  dg = await dlgOpen('새 판 · 공지 확인을 끌까요?');
  ok(!!dg && dg.chk === false && dg.chkLabel === '', '10 설치 번호가 없으면 체크 줄이 없다', J([dg?.chk, dg?.chkLabel]));
  await p.locator('#dlg-ok').click(); await dlgGone();
  await until(() => writes().length === w0 + 1, 3000); await sleep(500);
  dz = writes().slice(w0);
  ok(dz.length === 1 && dz[0].path === 'off' && J(dz[0].body) === J({ forget: false }) && !(await noteShown()), '10 그때의 「끄기」 = { forget: false } 한 번 · 지울 번호가 없었으니 알리지 않는다', J(dz));
  // 서버의 기록을 지우지 못했을 때만 한 번 알린다
  await sw.click(); await until(async () => (await st()).checked === true, 4000);
  setInfo({}); fake.offAnswer = { forgot: false }; w0 = writes().length;
  await sw.click(); await dlgOpen('새 판 · 공지 확인을 끌까요?');
  await p.locator('#nb-forget').click();
  await p.locator('#dlg-ok').click();
  const told = await until(() => noteShown(), 5000);
  dz = writes().slice(w0);
  ok(dz.length === 1 && J(dz[0].body) === J({ forget: true }) && told === true, '10 체크했는데 서버가 지우지 못했으면(번호는 있었음) 한 번 알린다', J({ dz, told }));
  ok(await p.evaluate(() => document.body.innerText.includes('서버의 기록은 지우지 못했습니다. 인터넷이 될 때 의견 보내기로 알려 주세요.')), '10 그 알림의 글');
  if ((await dlg()).open) { await p.keyboard.press('Enter'); await dlgGone(); } // 말풍선을 쓸 수 없는 화면에서는 알림 창으로 뜬다 — 닫아 둔다
  fake.offAnswer = null;
  ok(offCalls().length === 3, '10 끄는 창구는 「끄기」를 누른 만큼만 불렸다(3번)', `${offCalls().length}번`);

  // ── 11) 좁은 창(900×600) ─────────────────────────────────────────────────────
  await p.evaluate(() => Settings.hide());
  if (SHOTS) await until(async () => !(await noteShown()), 14000); // 그림을 남길 때만: 앞의 알림 말풍선이 사라진 뒤에 찍는다
  await p.setViewportSize({ width: 900, height: 600 }); await sleep(500);
  const inside = (x) => !!x.r && x.btnRects.length > 0 && x.btnRects.every((b) => !!b && b.left >= x.r.left - 0.5 && b.right <= x.r.right + 0.5 && b.top >= x.r.top - 0.5 && b.bottom <= x.r.bottom + 0.5);
  const noScroll = (x) => x.docW <= x.vw && x.stageSW <= x.stageCW && x.nbSW <= x.nbCW + 1 && x.r.right <= x.stage.right + 0.5 && x.r.left >= x.stage.left - 0.5;
  s = await show({ notices: [A, B] }, (x) => x.shown && x.id === A.id && x.more === '1 / 2');
  ok(s.vw === 900 && inside(s) && s.go && s.x && s.more === '1 / 2', '11 좁은 창: 공지 띠의 단추(글 자리 · 자세히 보기 · ×)가 띠 안에 있다', J({ band: s.r, btns: s.btnRects }));
  ok(noScroll(s) && s.cut === true, '11 좁은 창: 가로 스크롤이 생기지 않는다 — 글이 줄어든다(말줄임)', J({ docW: s.docW, vw: s.vw, stage: [s.stageSW, s.stageCW], nb: [s.nbSW, s.nbCW], cut: s.cut }));
  ok(s.prev === 'view-head' && near(s.chat.top, s.r.bottom) && s.composer.bottom <= s.vh, '11 좁은 창: 자리는 같고 입력창이 화면 안', J({ composer: s.composer, vh: s.vh }));
  await shot('09-좁은 창 공지');
  s = await show(UNTOLD, (x) => x.shown && x.kind === 'alert');
  ok(inside(s) && s.btns.length === 3 && noScroll(s) && s.composer.bottom <= s.vh, '11 좁은 창: 알림 띠의 단추 셋도 띠 안 · 가로 스크롤 없음 · 입력창이 화면 안', J({ band: s.r, btns: s.btnRects, docW: s.docW }));
  ok(!!s.bodyR && s.bodyR.bottom <= s.r.bottom + 0.5 && s.cut === false, '11 좁은 창: 알림 띠의 내용이 잘리지 않는다(줄이 바뀐다)', J({ body: s.bodyR, band: s.r }));
  await shot('10-좁은 창 알림');
  await goHome();
  s = await look();
  ok(s.parent === 'stage' && s.first && inside(s) && noScroll(s) && s.composer.bottom <= s.vh, '11 좁은 창의 첫 화면에서도 띠가 무대 맨 위 · 넘치지 않는다', J({ band: s.r, composer: s.composer }));
  await p.setViewportSize({ width: 1280, height: 800 }); await sleep(300);

  // ── 12) 끝까지 ───────────────────────────────────────────────────────────────
  s = await look();
  ok(errs.length === 0, '12 화면 오류(pageerror) 0', errs.slice(0, 3).join(' | '));
  ok(natives.length === 0, '12 네이티브 대화상자(alert · confirm) 0', J(natives));
  ok(await p.evaluate(() => !document.getElementById('bg-bar') && document.querySelectorAll('#nb').length === 1), '12 띠는 하나(#nb)뿐이고 대화 아래의 배경 작업 띠(#bg-bar)는 없다');
  ok(s.composerText === '' && sessionPosts.length === 0 && s.xss === 0, '12 공지의 글이 입력창 · 대화 요청으로 가지 않았다(스크립트도 돌지 않았다)', J({ composer: s.composerText, posts: sessionPosts, xss: s.xss }));
  ok(leaks.length === 0, '12 이 화면이 시험 데몬 밖으로 내보내려던 요청 0', J(leaks.slice(0, 5)));
  ok(d.exitCode === null, '검사가 끝날 때까지 시험 데몬이 살아 있었다(끄는 것은 이 검사의 자식 핸들로만)');
} catch (e) { ok(false, '검사 실행', String(e && (e.stack || e.message))); } finally {
  try { await browser?.close(); } catch {}
  try { d.kill(); } catch {} // 시험 데몬은 이 검사의 자식 핸들로만 끈다
  await sleep(400);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
