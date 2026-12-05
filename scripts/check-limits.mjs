// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// verify:limits — 헤더 배터리(Claude · Codex · Antigravity)의 판정과 표시(2026-12-05 사용자 지정).
// 규칙: 연결된 계정 없음 = 배터리를 그리지 않음 · 계정은 있는데 값을 못 읽음 = 「—」 · 그 밖 = 남은 주간(7일) % · 주간 한도를 다 쓰면 0%.
// 고장의 원형(영구 시험): 구글 계정이 전부 소진되자 안티그래비티 배터리가 0% 가 아니라 사라졌다 — 안티그래비티만 따로 "agy 를 실제로 띄워 본 결과"로 그렸기 때문.
// 실제 중계기 · 대시보드(3456 · 3457) · 실제 데몬(3458) · agy 를 쓰지 않는다 — 가짜 대시보드(이 시험이 띄운 127.0.0.1 서버) · 시험 데몬 둘(3473 열림 · 3474 잠김) · 임시 폴더만.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (cond, name, detail = '') => { if (cond) { pass++; console.log(`  ok  ${name}`); } else { fail++; console.log(`FAIL  ${name}${detail ? `  — ${detail}` : ''}`); } };
const J = (v) => JSON.stringify(v);

const { judgeProvider, judgeLimits, weeklyOf, PROVIDERS } = await import(pathToFileURL(path.join(ROOT, 'daemon', 'limits.mjs')).href);

// ---------- 1) 판정 표(순수 함수) ----------
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const H = 3600_000;
const acc = (name, provider, d7, o = {}) => ({ name, provider, status: 'active', disabled: false, quota: { unified7d: d7, unified7dReset: NOW + 24 * H, unified5h: 0.1, ...(o.quota || {}) }, ...o, ...(o.quota ? { quota: { unified7d: d7, unified7dReset: NOW + 24 * H, unified5h: 0.1, ...o.quota } } : {}) });
let r;

r = judgeProvider([], null, NOW);
ok(r.state === 'none', '1 계정이 하나도 없음 = none(배터리 없음)', J(r));
r = judgeProvider([acc('a', 'codex', 0.2, { disabled: true })], null, NOW);
ok(r.state === 'none', '1 꺼 둔 계정뿐 = none', J(r));
r = judgeProvider([acc('a', 'codex', 0.2, { status: 'error' })], null, NOW);
ok(r.state === 'unknown' && r.why === 'login', '1 로그인이 끊긴 계정뿐 = unknown(—)', J(r));
r = judgeProvider([acc('a', 'anthropic', 0.8), acc('b', 'anthropic', 0.1)], 'a', NOW);
ok(r.state === 'ok' && r.account === 'a' && r.d7 === 0.8 && r.spent === false && !r.blocked, '1 지금 쓰는 계정의 주간 값(쓴 비율 0.8 = 남은 20%)', J(r));
r = judgeProvider([acc('a', 'anthropic', null), acc('b', 'anthropic', 0.1)], 'a', NOW);
ok(r.state === 'unknown' && r.why === 'unread', '1 지금 쓰는 계정의 값을 아직 못 읽음 = unknown(다른 계정의 값을 대신 보이지 않음)', J(r));
r = judgeProvider([acc('a', 'anthropic', 1)], 'a', NOW);
ok(r.state === 'ok' && r.d7 === 1 && r.spent === true, '1 지금 쓰는 계정이 주간을 다 씀 = 0%', J(r));
r = judgeProvider([acc('a', 'codex', 1)], null, NOW);
ok(r.state === 'ok' && r.d7 === 1 && r.spent === true, '1 계정 하나 · 주간 소진 · 지금 쓰는 계정 없음 = 0%(— 가 아님)', J(r));
r = judgeProvider([acc('a', 'codex', 1, { quota: { unified7dReset: NOW + 30 * H } }), acc('b', 'codex', 1, { quota: { unified7dReset: NOW + 5 * H } }), acc('c', 'codex', 1, { status: 'throttled', quota: { unified7dReset: NOW - H } })], null, NOW);
ok(r.state === 'ok' && r.d7 === 1 && r.spent === true && r.d7Reset === NOW + 5 * H && r.accounts === 3, '1 전부 소진 = 0% · 다시 차는 때 = 가장 이른 앞날', J(r));
r = judgeProvider([acc('a', 'codex', 1, { quota: { unified7dReset: NOW - H } })], null, NOW);
ok(r.state === 'ok' && r.spent === true && r.d7Reset === null, '1 소진인데 다시 차는 때가 이미 지남 = 때를 지어내지 않음(null)', J(r));
r = judgeProvider([acc('a', 'anthropic', 0.4, { status: 'throttled', quota: { unified7dReset: NOW + 50 * H } }), acc('b', 'anthropic', 0.6, { status: 'throttled', quota: { unified7dReset: NOW + 10 * H } }), acc('c', 'anthropic', 1)], null, NOW);
ok(r.state === 'ok' && r.account === 'b' && r.d7 === 0.6 && r.spent === false && r.blocked === true, '1 5시간 한도로 전부 막힘 = 소진이 아님 — 주간이 남은 계정 중 가장 먼저 다시 차는 계정의 주간 값', J(r));
r = judgeProvider([acc('a', 'codex', 1), acc('b', 'codex', null)], null, NOW);
ok(r.state === 'unknown', '1 소진 + 아직 못 읽은 계정이 섞임 = unknown(전부 소진이라고 단정하지 않음)', J(r));
r = judgeProvider([acc('a', 'codex', null)], null, NOW);
ok(r.state === 'unknown', '1 계정은 있는데 값이 없음(막 켜짐) = unknown', J(r));
r = judgeProvider([acc('gone', 'codex', 0.3, { disabled: true }), acc('b', 'codex', 0.5)], 'gone', NOW);
ok(r.state === 'ok' && r.account === 'b', '1 지금 쓰는 계정이 꺼 둔 계정이면 그 값을 쓰지 않음', J(r));

// 구글: 주간 묶음 = 기본 모델(Argon)의 주간 → 없으면 첫 주간 → 묶음이 없으면 통합 값
const gq = (buckets, unified7d = 0.5) => ({ quota: { unified7d, googleBuckets: buckets } });
r = weeklyOf(acc('g', 'google', 0.5, gq([{ group: 'Gemini Models', window: 'weekly', remaining: 0.9, resetAt: NOW + H }, { group: 'Gemini 4 Argon', window: '5h', remaining: 0.1 }, { group: 'Gemini 4 Argon', window: 'weekly', remaining: 0.25, resetAt: NOW + 2 * H }])));
ok(Math.abs(r.d7 - 0.75) < 1e-9 && r.reset === NOW + 2 * H, '1 구글: Argon 주간 묶음이 먼저', J(r));
r = weeklyOf(acc('g', 'google', 0.5, gq([{ group: 'Gemini Models', window: '5h', remaining: 0.2 }, { group: 'Gemini Models', window: 'weekly', remaining: 0, resetAt: NOW + H }])));
ok(r.d7 === 1 && r.reset === NOW + H, '1 구글: Argon 이 없으면 첫 주간 묶음(남은 0 = 쓴 비율 1)', J(r));
r = weeklyOf(acc('g', 'google', 0.3, gq([], 0.3)));
ok(r.d7 === 0.3, '1 구글: 묶음이 없으면 통합 주간 값', J(r));
r = weeklyOf(acc('a', 'anthropic', 0.3, gq([{ group: 'x', window: 'weekly', remaining: 0 }], 0.3)));
ok(r.d7 === 0.3, '1 구글이 아닌 계정은 묶음을 보지 않음', J(r));

// 고장의 원형: 2026-12-05 이 PC 의 실제 모양(구글 6계정 전부 주간 0 · 지금 쓰는 구글 계정 없음)
const gSpent = (name, status = 'active', reset = NOW + 20 * H) => ({ name, provider: 'google', status, disabled: false, unavailable: status === 'throttled' ? 'throttled' : 'quota', quota: { unified7d: 1, unified7dReset: reset, googleBuckets: [{ group: 'Gemini Models', id: 'w', window: 'weekly', remaining: 0, resetAt: reset }] } });
const REAL = {
  currentAccounts: { anthropic: 'c-main', codex: 'codex-3', google: null },
  accounts: [
    { name: 'c-main', status: 'active', disabled: false, quota: { unified5h: 0.02, unified7d: 0.8, unified7dFable: 1, unified7dReset: NOW + 8 * H } }, // provider 없음 = anthropic
    { name: 'c-2', provider: 'anthropic', status: 'active', disabled: false, quota: { unified7d: 0.36, unified7dReset: NOW + 90 * H } },
    acc('codex-3', 'codex', 0.15), acc('codex-1', 'codex', 0),
    gSpent('google-1', 'active', NOW + 30 * H), gSpent('google-2'), gSpent('google-3', 'active', NOW + 9 * H), gSpent('google-4'), gSpent('google-5', 'throttled'), gSpent('google-6'),
  ],
};
r = judgeLimits(REAL, { now: NOW });
ok(r.v === 2 && J(Object.keys(r).filter((k) => PROVIDERS.includes(k))) === J(PROVIDERS), '1 judgeLimits: 판 표시 v = 2 · 세 공급자 모두', J(Object.keys(r)));
ok(r.google?.state === 'ok' && r.google.d7 === 1 && r.google.spent === true && r.google.d7Reset === NOW + 9 * H, '1 ★ 원형: 구글 계정 전부 소진 · 지금 쓰는 계정 없음 = 0%(사라지지 않음)', J(r.google));
ok(r.anthropic?.state === 'ok' && r.anthropic.account === 'c-main' && r.anthropic.d7 === 0.8 && r.anthropic.d7Fable === 1 && r.anthropic.h5 === 0.02, '1 클로드: provider 표시가 없는 계정 = anthropic · 지금 쓰는 계정의 값', J(r.anthropic));
ok(r.codex?.state === 'ok' && r.codex.account === 'codex-3' && r.codex.d7 === 0.15, '1 코덱스: 지금 쓰는 계정의 값', J(r.codex));
ok(!/@|token|secret|key/i.test(J(r)), '1 결과에 이메일 · 열쇠 모양의 글자가 없음');
r = judgeLimits(REAL, { now: NOW, skip: ['google'] });
ok(!('google' in r) && r.anthropic?.state === 'ok' && r.codex?.state === 'ok', '1 skip(안티그래비티 잠금) = 구글 키 자체가 없음 · 클로드 · 코덱스는 그대로', J(Object.keys(r)));
r = judgeLimits({ accounts: [acc('a', 'anthropic', 0.5)], currentAccounts: { anthropic: 'a' } }, { now: NOW });
ok(r.codex?.state === 'none' && r.google?.state === 'none' && r.anthropic?.state === 'ok', '1 클로드만 연결한 PC = 코덱스 · 구글은 none', J(r));
r = judgeLimits(null, { now: NOW });
ok(r.anthropic?.state === 'none' && r.codex?.state === 'none', '1 빈 상태 = 전부 none(죽지 않음)', J(r));

// ---------- 2) 정적: 길이 하나인가 ----------
const settingsJs = src('app/settings.js'), serverJs = src('daemon/server.mjs'), limitsJs = src('daemon/limits.mjs');
const loadFn = settingsJs.slice(settingsJs.indexOf('async function loadLimits()'), settingsJs.indexOf('// ---- 패널 ----'));
const bare = (s) => s.replace(/^\s*\/\/.*$/gm, ''); // 주석 줄은 뺀다(까닭을 적은 주석에 옛 이름이 나온다)
ok(loadFn.length > 200 && !/antigravity\/status/.test(bare(loadFn)) && !/batt-agy/.test(bare(settingsJs)), '2 화면: 배터리를 그리는 길에 /api/antigravity/status · batt-agy 가 없음(안티그래비티만 따로 그리지 않음)');
ok(/BATTS = \[\['anthropic', 'Claude'\], \['codex', 'Codex'\], \['google', 'Antigravity'\]\]/.test(settingsJs) && /BATTS\.map\(\(\[key, label\]\) => batteryOf\(label, key, l\)\)/.test(loadFn), '2 화면: 세 배터리를 같은 함수(batteryOf)로 그림');
ok(/readLimits\(\{ skip: AGY_LOCKED \? \['google'\] : \[\] \}\)/.test(serverJs), '2 데몬: 잠긴 PC 에서는 구글을 빼고 판정(skip)');
ok(!/antigravity\.status|antigravity\.gate|agyStatus/.test(limitsJs.replace(/\/\/.*$/gm, '')), '2 데몬: 배터리 판정이 안티그래비티의 실제 확인(agy 띄워 보기)에 기대지 않음');
ok(/"verify:limits": "node scripts\/check-limits\.mjs"/.test(src('package.json')), '2 package.json 에 verify:limits 등록');

// ---------- 3) 가짜 대시보드 + 시험 데몬 둘(열림 · 잠김) ----------
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-limits-'));
const fake = http.createServer((req, res) => {
  if (req.url.startsWith('/api/status')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ...REAL, accounts: REAL.accounts.map((a) => ({ ...a, quota: { ...a.quota, unified7dReset: Date.now() + 9 * H, googleBuckets: a.quota.googleBuckets?.map((b) => ({ ...b, resetAt: Date.now() + 9 * H })) } })) })); }
  else { res.writeHead(404); res.end(); }
});
fake.listen(0, '127.0.0.1'); await once(fake, 'listening');
const dashDir = path.join(TMP, 'dash'); fs.mkdirSync(dashDir, { recursive: true });
fs.writeFileSync(path.join(dashDir, 'ensure-dash.mjs'), '// 시험용 빈 파일(대시보드 기능이 켜진 PC 의 모습을 만든다 — 실행되지 않는다)\n', 'utf8');
const ISOLATED = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(IRIS_AUTH_DIR|IRIS_DOCTOR_DIR|TEAMCLAUDE_DASH_DIR|TEAMCLAUDE_DASH_PORT|TEAMCLAUDE_CONFIG|IRIS_FACE_FEEDBACK_URL|IRIS_FACE_HUB_URL)$/i.test(k)));
const daemons = [];
async function startDaemon(port, { open }) {
  const state = path.join(TMP, `state-${port}`), soul = path.join(TMP, `soul-${port}`), mods = path.join(TMP, `mods-${port}`);
  for (const d of [state, path.join(soul, '_agent'), mods]) fs.mkdirSync(d, { recursive: true });
  if (open) fs.writeFileSync(path.join(state, 'iris-keys.json'), JSON.stringify({ antigravity: 'open' }), 'utf8'); // 열쇠는 시험 상태 폴더에만
  fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ voice: { preload: false } }), 'utf8');
  fs.writeFileSync(path.join(state, 'sessions.json'), '[]', 'utf8');
  fs.writeFileSync(path.join(state, 'planner-rules.json'), JSON.stringify({ intro: 'seen' }), 'utf8');
  // 열린 데몬이 진짜 중계기 · agy · ~/.gemini 에 닿지 않게 자리를 가짜로 준다(verify:settings 와 같은 격리)
  const AGY = { IRIS_AGY_GATE_URL: 'http://127.0.0.1:9', IRIS_AGY_EXE: path.join(state, 'no-agy.exe'), IRIS_GEMINI_DIR: path.join(state, 'gemini'), IRIS_AGY_STATUS_FILE: path.join(state, 'agy-status.json') };
  const d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore',
    env: { ...ISOLATED, ...AGY, IRIS_ROOT: soul, TEAMCLAUDE_DASH_DIR: dashDir, TEAMCLAUDE_DASH_PORT: String(fake.address().port), IRIS_FACE_PORT: String(port), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: mods, IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0' } });
  daemons.push(d);
  let h = null; for (let i = 0; i < 80 && !h; i++) { await sleep(250); try { const x = await fetch(`http://127.0.0.1:${port}/api/health`); if (x.ok) h = await x.json(); } catch {} }
  return { d, h, port };
}
const getLimits = async (port) => (await fetch(`http://127.0.0.1:${port}/api/limits`)).json();
let browser = null;
try {
  const A = await startDaemon(3473, { open: true });
  ok(A.h?.pid === A.d.pid && A.h?.features?.dashboard === true, `3 열린 시험 데몬 3473 pid=${A.d.pid} · 방금 띄운 것 · 대시보드 기능 켬`, J({ pid: A.h?.pid, dash: A.h?.features?.dashboard }));
  let l = await getLimits(3473);
  ok(l?.v === 2 && l.google?.state === 'ok' && l.google.d7 === 1 && l.google.spent === true, '3 ★ 열린 데몬: 구글 계정 전부 소진 = google 0%(d7 1)', J(l?.google));
  ok(l?.anthropic?.d7 === 0.8 && l?.codex?.d7 === 0.15, '3 열린 데몬: 클로드 · 코덱스 값', J([l?.anthropic?.d7, l?.codex?.d7]));
  const g = await (await fetch('http://127.0.0.1:3473/api/antigravity/status')).json();
  ok(g?.state !== 'ok', `3 그때 안티그래비티의 실제 확인은 실패 상태(${g?.state}) — 배터리 판정과 무관함을 본다`, J(g));
  const B = await startDaemon(3474, { open: false });
  ok(B.h?.pid === B.d.pid, `3 잠긴 시험 데몬 3474 pid=${B.d.pid}`);
  l = await getLimits(3474);
  ok(l?.v === 2 && !('google' in l) && l.anthropic?.state === 'ok' && l.codex?.state === 'ok', '3 잠긴 데몬(열쇠 없음 = 일반 PC): 구글 키가 없음 · 클로드 · 코덱스는 그대로', J(l && Object.keys(l)));

  // ---------- 4) 화면 ----------
  const req = createRequire(import.meta.url);
  let pw = null;
  for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
  if (!pw) console.log('SKIP 4절: playwright 없음');
  else {
    const mod = await import(pathToFileURL(pw).href); const chromium = (mod.default || mod).chromium;
    browser = await chromium.launch();
    const read = (p) => p.evaluate(() => ({ text: document.querySelector('#limits').textContent.trim(), hidden: document.querySelector('#limits').hidden,
      batts: [...document.querySelectorAll('#limits .batt')].map((b) => ({ label: b.querySelector('.batt-label').textContent, pct: b.querySelector('.batt-pct').textContent, cls: b.className.replace('batt ', ''), width: b.querySelector('.batt-fill').style.width, tip: b.title })) }));
    // 화면 A: 데몬의 답 그대로(가짜 대시보드 → 시험 데몬 → 화면)
    let p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await p.goto('http://127.0.0.1:3473/'); await p.waitForSelector('#limits .batt', { timeout: 15000 }); await sleep(600);
    let v = await read(p);
    ok(J(v.batts.map((b) => b.label)) === J(['Claude', 'Codex', 'Antigravity']), '4 열린 화면: 배터리 셋(Claude · Codex · Antigravity)', J(v.batts.map((b) => b.label)));
    const ag = v.batts.find((b) => b.label === 'Antigravity');
    ok(ag?.pct === '0%' && ag.cls === 'bad' && ag.width === '0%' && /주간 한도를 모두 썼습니다/.test(ag.tip), '4 ★ 원형: 구글 전부 소진이면 Antigravity = 빨간 0%(사라지지 않음)', J(ag));
    ok(v.batts[0].pct === '20%' && v.batts[0].cls === 'warn' && v.batts[1].pct === '85%' && v.batts[1].cls === 'ok', '4 Claude 20%(주황) · Codex 85%', J(v.batts.slice(0, 2)));
    if (process.env.IRIS_CAPTURE_DIR) { fs.mkdirSync(process.env.IRIS_CAPTURE_DIR, { recursive: true }); await p.locator('header, #limits').first().screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'limits-google-spent.png') }).catch(() => {}); }
    await p.close();
    p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await p.goto('http://127.0.0.1:3474/'); await p.waitForSelector('#limits .batt', { timeout: 15000 }); await sleep(600);
    v = await read(p);
    ok(J(v.batts.map((b) => b.label)) === J(['Claude', 'Codex']), '4 잠긴 화면(일반 PC): Antigravity 배터리 없음 · Claude · Codex 만', J(v.batts.map((b) => b.label)));
    await p.close();
    // 화면 B: 데몬의 답을 화면에서 가로채 표의 줄마다 본다
    const E = (d7, o = {}) => ({ state: 'ok', account: 'acc', h5: 0.1, d7, d7Fable: null, d7Sonnet: null, d7Reset: Date.now() + 5 * H, spent: d7 >= 1, ...o });
    const shot = async (body) => {
      const q = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await q.route('**/api/limits', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));
      await q.goto('http://127.0.0.1:3473/'); await q.waitForFunction(() => document.querySelector('#limits')?.textContent.trim().length > 0, null, { timeout: 15000 }); await sleep(500);
      const out = await read(q); await q.close(); return out;
    };
    v = await shot({ v: 2, anthropic: E(0.3), codex: { state: 'none' }, google: { state: 'unknown', why: 'unread' } });
    ok(v.batts.length === 2 && v.batts[0].label === 'Claude' && v.batts[0].pct === '70%' && v.batts[1].label === 'Antigravity' && v.batts[1].pct === '—' && v.batts[1].cls === 'na', '4 표: 계정 없음(Codex) = 그리지 않음 · 값을 못 읽음(Antigravity) = 「—」', J(v.batts));
    v = await shot({ v: 2, anthropic: E(1), codex: E(1), google: E(1) });
    ok(v.batts.length === 3 && v.batts.every((b) => b.pct === '0%' && b.cls === 'bad'), '4 표: 주간 한도를 다 쓰면 셋 다 빨간 0%', J(v.batts.map((b) => [b.label, b.pct, b.cls])));
    v = await shot({ v: 2, anthropic: { state: 'unknown', why: 'login' }, codex: E(0.9), google: E(0.5, { buckets: [{ group: 'Gemini Models', window: 'weekly', remaining: 0.5, reset: Date.now() + H }] }) });
    ok(v.batts[0].pct === '—' && /로그인을 확인/.test(v.batts[0].tip) && v.batts[1].pct === '10%' && v.batts[1].cls === 'bad' && v.batts[2].pct === '50%' && /Gemini Models 주간 50%/.test(v.batts[2].tip), '4 표: 로그인 끊김 = 「—」 · 10% = 빨강 · 구글 묶음 설명', J(v.batts.map((b) => [b.label, b.pct, b.cls])));
    v = await shot({ v: 2, anthropic: E(0.4, { blocked: true }), codex: { state: 'none' }, google: { state: 'none' } });
    ok(v.batts.length === 1 && v.batts[0].pct === '60%' && /잠깐 쉬는 중/.test(v.batts[0].tip), '4 표: 5시간 한도로 막혀도 주간 값 그대로(60%)', J(v.batts));
    v = await shot({ v: 2, anthropic: { state: 'none' }, codex: { state: 'none' }, google: { state: 'none' } });
    ok(v.batts.length === 0 && v.text === '대시보드' && !v.hidden, '4 표: 연결된 계정이 하나도 없음 = 배터리 없음 · 누를 자리(「대시보드」)는 남음', J(v));
    v = await shot(null);
    ok(v.batts.length === 0 && v.text === '대시보드', '4 대시보드에 닿지 못함(null) = 지금까지처럼 「대시보드」 글자', J(v));
    v = await shot({ anthropic: { account: 'a', h5: 0, d7: 0.25 }, codex: null, at: 'x' });
    ok(v.batts.length === 2 && v.batts[0].pct === '75%' && v.batts[1].label === 'Codex' && v.batts[1].pct === '—', '4 옛 데몬의 답(판 표시 없음)도 지금까지처럼 그림(화면만 새로 불린 때)', J(v.batts));
  }
} catch (e) { fail++; console.log(`FAIL  예외: ${e?.stack || e}`); }
finally {
  try { await browser?.close(); } catch {}
  for (const d of daemons) { try { d.kill(); } catch {} } // 이 시험이 띄운 PID 만
  fake.close();
  await sleep(400);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
}
console.log(`${pass} PASS / ${fail} FAIL`);
process.exitCode = fail ? 1 : 0;
setTimeout(() => process.exit(fail ? 1 : 0), 300);
