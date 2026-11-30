// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 하루 한 번 새 판 · 공지 확인(daemon/checkin.mjs) 검사 — 보내는 쪽의 약속을 실제로 돌려 본다(코드의 글자가 아니라 동작).
//   1) 보내는 것: 주소 · 머리 넷 · 몸통의 키 셋(p_install · p_face · p_pkg) · 판 모양
//   2) 대화와 무관: 이 모듈이 불러오는 것 · 확인 폴더의 파일과 그 키
//   3) 보내지 않는 경우: 개발 폴더 · 시험 데몬 · 스위치 끔 · 알리기 전 · 같은 서울 날짜
//   4) 때: 켠 뒤 5분에 한 번 · 24시간 간격 · unref · 제한 시간
//   5) 알림과 끄기: ack · 설치기 표시 · 끔으로 설치(enabled: false → 처음 켜질 때 한 번 끔) · 끄면 번호 삭제 · forget_install · 다시 켜면 다른 번호 · 기존 길로 꺼도 삭제
//   6) 공지: 서명 · 모양 · 링크 · 기간 · below · shown · 닫기 · 글자 그대로
//   7) 흔적: 로그 · 방송에 설치 번호 없음 · 실패해도 조용히, 다음 차례에 다시
//   8) 데몬 연결: 시험 데몬 3470 + 임시 상태 폴더 + 가짜 허브(127.0.0.1)
//   9) 의견 보내기 무회귀: 허브 주소 · 키는 hub.mjs 한 곳
// 진짜 데몬(3458) · 진짜 허브 · 진짜 상태 폴더 · 진짜 영혼에 닿지 않는다: 1)~7) · 9)는 임시 폴더와 가짜 fetch · 가짜 타이머만 쓰고,
// 이 검사 프로세스의 fetch 는 127.0.0.1 밖으로 나가지 못하게 막아 둔다(나가려던 호출이 있으면 FAIL). 8)의 시험 데몬은 자기 자식 핸들로만 끈다.
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

let pass = 0, fail = 0;
const ok = (cond, name, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = () => { console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0); };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const J = (v) => JSON.stringify(v);
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// 이 검사가 불러오는 모듈이 바깥의 시험 설정을 물려받지 않게
delete process.env.IRIS_FACE_FEEDBACK_URL; delete process.env.IRIS_FACE_HUB_URL;
// 안전망: 이 검사 프로세스에서 127.0.0.1 밖으로 나가는 fetch 는 막고 적어 둔다(가짜 fetch 를 빠뜨린 실수가 진짜 허브에 닿지 않게)
const realFetch = globalThis.fetch; const leaks = [];
globalThis.fetch = (u, init) => { const s = String(u?.url || u); if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(s)) { leaks.push(s.slice(0, 80)); return Promise.reject(new Error('blocked by check-checkin')); } return realFetch(u, init); };

const load = (f) => import(pathToFileURL(path.join(ROOT, 'daemon', f)).href);
let C, H, F, S, U;
try { C = await load('checkin.mjs'); H = await load('hub.mjs'); F = await load('feedback.mjs'); S = await load('modsign.mjs'); U = await load('update.mjs'); }
catch (e) { ok(false, '모듈 불러오기(checkin · hub · feedback · modsign · update)', String(e && e.message)); done(); }
const { Checkin } = C;
ok(typeof Checkin === 'function' && typeof C.checkinDir === 'function' && typeof C.seoulDay === 'function', '모듈이 Checkin · checkinDir · seoulDay 를 내보낸다');
if (typeof Checkin !== 'function') done();

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-checkin-'));
const HOUR = 60 * 60 * 1000, DAY = 24 * HOUR;
const T0 = Date.parse('2026-11-30T03:00:00Z'); // 서울 2026-11-30 12:00
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const FILES = ['install.json', 'notices.json', 'sent.json', 'told.json'];

// 서명: 검사 안에서 즉석 열쇠 쌍을 만들어 keys 로 넣는다(공식 열쇠는 쓰지 않는다)
const kp = S.generateKeyPair(), kpOther = S.generateKeyPair(), kpRevoked = S.generateKeyPair();
const KEYS = [{ id: 'check-key', pem: kp.publicPem }, { id: 'check-revoked', pem: kpRevoked.publicPem }];
let noticeSeq = 0;
/** 공지 한 건(허브가 주는 모양 { id, text, sig }). over = 글의 값 바꾸기 · opt = 서명 열쇠 · 바깥 id · 키 순서 바꾸기 */
function notice(over = {}, opt = {}) {
  const base = { id: `N-20261130-${String(++noticeSeq).padStart(6, '0')}`, kind: 'info', title: '새 판 안내', body: '새 판이 나왔습니다.', link: '', starts: '2026-11-01', ends: '2026-12-31', below: '' };
  const inner = { ...base, ...over };
  const text = opt.text ?? JSON.stringify(opt.order ? Object.fromEntries(opt.order.map((k) => [k, inner[k]])) : inner);
  return { id: opt.outerId ?? inner.id, text, sig: opt.sig ?? S.signManifest(text, opt.key || kp.privatePem) };
}
const answerOk = (notices = []) => ({ status: 200, body: JSON.stringify({ ok: true, stored: true, notices }) });

const fakeTimers = () => {
  const box = { timeouts: [], intervals: [], unrefs: 0, cleared: 0,
    setTimeout(fn, ms) { const h = { unref() { box.unrefs++; return h; } }; box.timeouts.push({ fn, ms, h }); return h; },
    setInterval(fn, ms) { const h = { unref() { box.unrefs++; return h; } }; box.intervals.push({ fn, ms, h }); return h; },
    clearTimeout(h) { if (h) box.cleared++; }, clearInterval(h) { if (h) box.cleared++; } };
  return box;
};

let seq = 0;
/** 가짜를 꽂은 Checkin 하나. 기본 = 설치본(mode package) · 진짜 포트 번호 · 스위치 켬 · 아직 알리지 않음. dir 은 아직 없는 폴더다. */
function mk(over = {}) {
  const dir = over.dir || path.join(tmp, `c${++seq}`, 'checkin');
  const calls = [], logs = [], casts = [];
  const st = { enabled: true, now: T0, face: '2.108.0', pkg: '2.0.68', answer: () => answerOk() };
  const fetchFake = async (url, init) => {
    calls.push({ url: String(url), init });
    const a = await st.answer(String(url), init);
    if (a?.throw) throw a.throw;
    return { ok: a.status >= 200 && a.status < 300, status: a.status, text: async () => a.body };
  };
  const timers = fakeTimers();
  let c;
  // setEnabled 는 진짜 짜임(update.mjs 의 스위치 + 고리)을 흉내 낸다: 값을 바꾸고 고리를 부른다
  c = new Checkin({ hubUrl: 'https://hub.test', anonKey: 'ANON', fetch: fetchFake, now: () => st.now, mode: 'package', port: 3458,
    isEnabled: () => st.enabled, setEnabled: (on) => { st.enabled = !!on; c.onSwitch(st.enabled); }, versions: () => ({ face: st.face, pkg: st.pkg }),
    log: (m) => logs.push(String(m)), broadcast: (o) => casts.push(o), keys: KEYS, timers, ...over, dir });
  return { c, dir, calls, logs, casts, st, timers };
}
const has = (dir, name) => fs.existsSync(path.join(dir, name));
const fileJ = (dir, name) => { try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch { return null; } };
const bodyOf = (call) => { try { return JSON.parse(call.init.body); } catch { return null; } };
const plant = (dir, name, obj) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), JSON.stringify(obj), 'utf8'); };
/** 타이머가 울린 것처럼: which = 'first'(5분 뒤 한 번) | 'every'(24시간마다) */
const fire = async (m, which = 'every') => { (which === 'first' ? m.timers.timeouts[0] : m.timers.intervals[0]).fn(); await m.c.running; await sleep(0); };
/** 던지는지 본다 */
const settle = async (p) => { try { return { v: await p }; } catch (e) { return { threw: String(e && e.message) }; } };

let d = null, mock = null; // 8절의 시험 데몬 · 가짜 허브
try {
  // ── 1) 보내는 것 ─────────────────────────────────────────────────────────────
  {
    const m = mk(); m.c.ack();
    const r = await m.c.run();
    const call = m.calls[0], b = call ? bodyOf(call) : null, h = call?.init?.headers || {};
    ok(r?.sent === true && m.calls.length === 1, '1 알린 설치본은 한 차례에 한 번 보낸다', J({ r, calls: m.calls.length }));
    ok(call?.url === 'https://hub.test/rest/v1/rpc/check_in' && call?.init?.method === 'POST', '1 주소 = {허브 주소}/rest/v1/rpc/check_in · POST', J(call?.url));
    ok(!!b && Object.keys(b).join(',') === 'p_install,p_face,p_pkg', '1 🔴 몸통의 키는 정확히 p_install,p_face,p_pkg 셋뿐', J(b && Object.keys(b)));
    ok(Object.keys(h).sort().join(',') === 'Authorization,Content-Type,User-Agent,apikey', '1 🔴 머리는 apikey · Authorization · Content-Type · User-Agent 넷뿐', J(Object.keys(h)));
    ok(h.apikey === 'ANON' && h.Authorization === 'Bearer ANON' && h['Content-Type'] === 'application/json' && h['User-Agent'] === 'iris-face', '1 머리의 값(anon 키 · Bearer · JSON · iris-face)', J(h));
    ok(!!call && Object.keys(call.init).sort().join(',') === 'body,headers,method,redirect,signal' && call.init.redirect === 'error' && typeof call.init.body === 'string', '1 요청에 실린 것 = 방식 · 머리 · 몸통 · 제한 시간 신호 · 넘겨 보내기 금지뿐', J(call && Object.keys(call.init)));
    ok(!!b && UUID4.test(b.p_install) && fileJ(m.dir, 'install.json')?.id === b.p_install, '1 p_install = uuid 모양 · install.json 에 적힌 번호와 같다', J(b?.p_install?.length));
    ok(b?.p_face === '2.108.0' && b?.p_pkg === '2.0.68', '1 p_face · p_pkg = 창 · 설치 패키지의 판', J([b?.p_face, b?.p_pkg]));
    ok(!/[?#]/.test(call?.url || '?'), '1 주소에 덧붙인 값(쿼리)이 없다');
  }
  {
    const m = mk(); m.c.ack(); m.st.pkg = null;
    await m.c.run(); const b = m.calls[0] ? bodyOf(m.calls[0]) : null;
    ok(m.calls.length === 1 && !!b && Object.keys(b).join(',') === 'p_install,p_face,p_pkg' && b.p_pkg === null, '1 설치 패키지의 판을 모르면 p_pkg = null(키는 그대로 셋)', J(b));
  }
  for (const [label, face, pkg] of [['창의 판이 2.108', '2.108', '2.0.68'], ['창의 판이 2.108.0-beta', '2.108.0-beta', '2.0.68'], ['창의 판을 모름', null, '2.0.68'], ['설치 패키지의 판이 글자', '2.108.0', 'abc'], ['설치 패키지의 판이 v2.0.68', '2.108.0', 'v2.0.68']]) {
    const m = mk(); m.c.ack(); m.st.face = face; m.st.pkg = pkg;
    const q = await settle(m.c.run());
    ok(!q.threw && q.v?.sent === false && m.calls.length === 0 && !has(m.dir, 'install.json'), `1 판이 숫자.숫자.숫자 모양이 아니면 보내지 않는다(${label}) · 번호도 만들지 않는다`, J({ q, calls: m.calls.length }));
  }

  // ── 2) 대화와 무관 ───────────────────────────────────────────────────────────
  {
    const importsOf = (file) => { const t = fs.readFileSync(file, 'utf8'); const out = new Set(); for (const re of [/^\s*import\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g, /^\s*export\s+[^'"]*?\sfrom\s+['"]([^'"]+)['"]/gm]) for (const x of t.matchAll(re)) out.add(x[1]); return [...out]; };
    const file = path.join(ROOT, 'daemon', 'checkin.mjs');
    const direct = importsOf(file).sort();
    ok(direct.join(',') === ['./hub.mjs', './modsign.mjs', './paths.mjs', 'node:crypto', 'node:fs', 'node:path'].join(','), '2 🔴 checkin.mjs 가 불러오는 것 = fs · path · crypto · hub · modsign · paths 뿐', J(direct));
    // 그 모듈들이 다시 불러오는 것까지 따라가 본다
    const seen = new Set(), queue = [file];
    while (queue.length) { const f = queue.pop(); if (seen.has(f)) continue; seen.add(f); for (const s of importsOf(f)) if (s.startsWith('.')) queue.push(path.resolve(path.dirname(f), s)); }
    const names = [...seen].map((f) => path.basename(f));
    const talk = /session|transcript|planner|subagent|title|notify|approval|agents?\b|quick|chat/i;
    ok(names.every((n) => !talk.test(n)) && direct.every((s) => !talk.test(s)), '2 🔴 불러오는 것(따라 들어간 것 포함)에 세션 · 대화 기록 · 플래너 모듈이 없다', J(names));
    const text = fs.readFileSync(file, 'utf8');
    const envs = [...new Set(text.match(/IRIS_[A-Z_]+/g) || [])].sort();
    ok((text.match(/process\.env/g) || []).length === 1 && envs.every((e) => ['IRIS_FACE_STATE', 'IRIS_FACE_HUB_URL'].includes(e)), '2 환경 변수는 자리(IRIS_FACE_STATE) 하나만 읽는다 — "강제로 보내기" 같은 변수가 없다', J(envs));

    // 확인 폴더에 생기는 파일과 그 키 — 끝까지 한 바퀴 돈 뒤(보내기 · 공지 받기 · 닫기)
    const m = mk(); m.c.ack();
    const n1 = notice({ kind: 'important' });
    m.st.answer = () => answerOk([n1]);
    await m.c.run(); m.c.dismiss(n1.id);
    const files = fs.readdirSync(m.dir).sort();
    ok(files.join(',') === FILES.join(','), '2 확인 폴더의 파일 = install · notices · sent · told 넷(임시 파일이 남지 않는다)', J(files));
    const keys = { install: Object.keys(fileJ(m.dir, 'install.json') || {}), told: Object.keys(fileJ(m.dir, 'told.json') || {}), sent: Object.keys(fileJ(m.dir, 'sent.json') || {}), notices: Object.keys(fileJ(m.dir, 'notices.json') || {}), item: Object.keys(fileJ(m.dir, 'notices.json')?.items?.[0] || {}) };
    ok(keys.install.join() === 'id' && keys.told.join() === 'told,by' && keys.sent.join() === 'days,lastAt,face,pkg' && keys.notices.join() === 'items,dismissed' && keys.item.join() === 'id,text,sig,firstDay', '2 🔴 파일의 키 = 번호 / 알림 표시 / 보낸 날 · 마지막 때 · 판 / 공지 · 닫은 번호 — 그 밖의 칸이 없다', J(keys));
    const all = FILES.map((f) => fs.readFileSync(path.join(m.dir, f), 'utf8')).join('\n');
    ok(!/chat|talk|session|turn|message|prompt|count|transcript|대화|세션/i.test(all.split(JSON.stringify(n1.text)).join('').split(n1.sig).join('')), '2 🔴 파일 어디에도 대화에 관한 칸 · 값이 없다');
  }
  {
    const st = path.join(tmp, 'some-state');
    ok(C.checkinDir({ IRIS_FACE_STATE: st }) === path.join(st, 'checkin'), '2 시험 데몬의 자리 = 상태 폴더 아래 checkin');
    const soul = path.join(tmp, 'soul-for-dir'); fs.mkdirSync(soul, { recursive: true });
    const keep = process.env.IRIS_ROOT; process.env.IRIS_ROOT = soul;
    const got = C.checkinDir({});
    if (keep === undefined) delete process.env.IRIS_ROOT; else process.env.IRIS_ROOT = keep;
    ok(got === path.join(soul, '_agent', 'checkin') && !fs.existsSync(path.join(soul, '_agent')), '2 보통의 자리 = <영혼>\\_agent\\checkin(업데이트해도 남는 폴더) · 묻는 것만으로 폴더를 만들지 않는다', got);
  }

  // ── 3) 보내지 않는 경우 ──────────────────────────────────────────────────────
  {
    const m = mk({ mode: 'dev' }); m.c.ack();
    const r = await m.c.run();
    ok(r.sent === false && r.why === 'dev' && m.calls.length === 0 && !has(m.dir, 'install.json') && m.c.sends() === false, '3 개발 폴더에서 도는 창(mode ≠ package) = 0건 · 번호 파일 없음', J({ r, calls: m.calls.length }));
    const mf = mk({ mode: () => 'dev' }); mf.c.ack(); await mf.c.run();
    ok(mf.calls.length === 0 && mf.c.why() === 'dev', '3 mode 를 함수로 줘도 같다');
  }
  {
    const m = mk({ port: 3470, hubUrl: null }); m.c.ack();
    const r = await m.c.run();
    ok(r.sent === false && r.why === 'test' && m.calls.length === 0 && !has(m.dir, 'install.json') && m.c.sends() === false, '3 시험 데몬(포트 ≠ 3458 · 허브 주소 미지정) = 0건 · 번호 파일 없음', J({ r, calls: m.calls.length }));
    const r2 = await m.c.off({ forget: true });
    ok(m.calls.length === 0 && r2.forgot === false, '3 그 시험 데몬은 끄기의 지워 달라는 요청도 허브로 보내지 않는다', J(r2));
    const m2 = mk({ port: 3470, hubUrl: 'http://127.0.0.1:9/' }); m2.c.ack(); await m2.c.run();
    ok(m2.calls.length === 1 && m2.calls[0].url === 'http://127.0.0.1:9/rest/v1/rpc/check_in', '3 허브 주소를 따로 정해 준 시험 데몬(설치본)은 그 주소로만 보낸다', J(m2.calls.map((c) => c.url)));
  }
  {
    const m = mk(); m.c.ack(); m.st.enabled = false;
    const r = await m.c.run();
    ok(r.sent === false && r.why === 'off' && m.calls.length === 0 && !has(m.dir, 'install.json'), '3 스위치가 꺼져 있으면 0건 · 번호 파일 없음', J({ r, calls: m.calls.length }));
  }
  {
    const m = mk();
    const r = await m.c.run();
    ok(r.sent === false && r.why === 'untold' && m.calls.length === 0 && !has(m.dir, 'install.json') && !fs.existsSync(m.dir), '3 🔴 알리기 전에는 0건 · 번호 파일 없음(폴더도 만들지 않는다)', J({ r, calls: m.calls.length, dir: fs.existsSync(m.dir) }));
    plant(m.dir, 'told.json', { told: false, by: 'installer' }); await m.c.run();
    plant(m.dir, 'told.json', { told: 'yes' }); await m.c.run();
    fs.writeFileSync(path.join(m.dir, 'told.json'), '{broken', 'utf8'); await m.c.run();
    ok(m.calls.length === 0 && m.c.told() === false, '3 알림 표시가 참이 아니거나 깨져 있으면 알리지 않은 것으로 본다(0건)', `${m.calls.length}건`);
  }
  {
    const m = mk(); m.c.ack();
    await m.c.run(); const id1 = fileJ(m.dir, 'install.json')?.id;
    const r2 = await m.c.run();
    ok(m.calls.length === 1 && r2.sent === false && r2.why === 'today', '3 같은 서울 날짜의 두 번째 차례 = 0건', J(r2));
    m.st.now = Date.parse('2026-11-30T14:59:00Z'); await m.c.run(); // 서울 11-30 23:59
    ok(m.calls.length === 1, '3 서울 23:59 까지는 같은 날이다(0건)', `${m.calls.length}건`);
    const again = mk({ dir: m.dir }); again.c.ack(); again.st.now = m.st.now; await again.c.run();
    ok(again.calls.length === 0, '3 데몬을 다시 켜도(같은 폴더의 새 Checkin) 같은 날에는 보내지 않는다', `${again.calls.length}건`);
    m.st.now = Date.parse('2026-11-30T15:00:30Z'); await m.c.run(); // 서울 12-01 00:00:30 — UTC 로는 같은 날
    ok(m.calls.length === 2, '3 서울 자정을 넘기면 다시 한 번 보낸다(UTC 날짜가 아니라 서울 날짜)', `${m.calls.length}건`);
    m.st.now = Date.parse('2026-12-01T00:01:00Z'); await m.c.run(); // UTC 자정을 넘겼지만 서울은 여전히 12-01
    ok(m.calls.length === 2, '3 UTC 자정을 넘겨도 서울 날짜가 같으면 보내지 않는다', `${m.calls.length}건`);
    const sent = fileJ(m.dir, 'sent.json');
    ok(J(sent?.days) === J(['2026-11-30', '2026-12-01']) && sent?.lastAt === '2026-11-30T15:00:30.000Z' && sent?.face === '2.108.0' && sent?.pkg === '2.0.68', '3 sent.json = 보낸 서울 날짜들 · 마지막으로 보낸 때 · 그때의 판', J(sent));
    ok(bodyOf(m.calls[1])?.p_install === id1 && fileJ(m.dir, 'install.json')?.id === id1, '3 날이 바뀌어도 번호는 그대로다(끄기 전까지)');
    for (let i = 2; i < 66; i++) { m.st.now = T0 + i * DAY; await m.c.run(); }
    const days = fileJ(m.dir, 'sent.json')?.days || [];
    ok(m.calls.length === 66 && days.length === 60 && days.at(-1) === C.seoulDay(T0 + 65 * DAY) && !days.includes('2026-11-30'), '3 보낸 날 목록은 최근 60개까지만 둔다', `${m.calls.length}건 · ${days.length}개`);
  }

  // ── 4) 때 ────────────────────────────────────────────────────────────────────
  {
    ok(C.FIRST_MS === 5 * 60 * 1000 && C.EVERY_MS === 24 * HOUR && C.TIMEOUT_MS === 15000, '4 처음 값 = 5분 뒤 · 24시간마다 · 제한 시간 15초', J([C.FIRST_MS, C.EVERY_MS, C.TIMEOUT_MS]));
    const m = mk(); m.c.ack();
    const started = m.c.start();
    ok(started === true && m.calls.length === 0, '4 켠 순간에는 보내지 않는다');
    ok(m.timers.timeouts.length === 1 && m.timers.timeouts[0].ms === 5 * 60 * 1000, '4 켠 뒤 5분에 한 번(setTimeout 하나)', J(m.timers.timeouts.map((t) => t.ms)));
    ok(m.timers.intervals.length === 1 && m.timers.intervals[0].ms === 24 * HOUR, '4 그 뒤 24시간 간격(setInterval 하나)', J(m.timers.intervals.map((t) => t.ms)));
    ok(m.timers.unrefs === 2, '4 두 타이머 모두 unref(데몬이 끝나는 것을 붙잡지 않는다)', `unref ${m.timers.unrefs}번`);
    await fire(m, 'first');
    ok(m.calls.length === 1, '4 5분 타이머가 울리면 한 번 보낸다', `${m.calls.length}건`);
    await fire(m, 'every');
    ok(m.calls.length === 1, '4 같은 날 24시간 타이머가 울려도 다시 보내지 않는다', `${m.calls.length}건`);
    m.st.now = T0 + DAY; await fire(m, 'every');
    ok(m.calls.length === 2, '4 다음 날 타이머가 울리면 다시 한 번', `${m.calls.length}건`);
    ok(m.c.start() === false && m.timers.timeouts.length === 1 && m.timers.intervals.length === 1, '4 start 를 두 번 불러도 타이머를 더 걸지 않는다');
    m.c.stop();
    ok(m.timers.cleared === 2, '4 stop 은 두 타이머를 거둔다', `${m.timers.cleared}`);
    const mi = mk({ firstMs: 111, everyMs: 2222 }); mi.c.start();
    ok(mi.timers.timeouts[0]?.ms === 111 && mi.timers.intervals[0]?.ms === 2222, '4 firstMs · everyMs 를 주면 그 값으로 건다');
    // 진짜 타이머(생성 인자 없이) — 프로세스를 붙잡지 않는 상태여야 한다
    const real = new Checkin({ dir: path.join(tmp, 'real-timers', 'checkin'), mode: 'dev', fetch: async () => { throw new Error('no'); } });
    real.start(); const refs = real.handles.map((h) => (typeof h?.hasRef === 'function' ? h.hasRef() : null)); real.stop();
    ok(refs.length === 2 && refs.every((r) => r === false), '4 진짜 타이머도 프로세스를 붙잡지 않는다(hasRef = false)', J(refs));
  }
  {
    // 제한 시간: 답이 오지 않으면 그 시간 뒤에 접는다(검사는 60ms 로 줄여 본다) — 다음 차례에 다시
    const m = mk({ timeoutMs: 60 }); m.c.ack(); m.st.answer = () => new Promise(() => {});
    const t0 = Date.now(); const q = await settle(Promise.race([m.c.run(), sleep(5000).then(() => ({ hung: true }))]));
    ok(!q.threw && q.v?.sent === false && !q.v?.hung && Date.now() - t0 < 4000, '4 답이 없으면 제한 시간 뒤 조용히 접는다(던지지 않는다)', J(q));
    ok(m.calls[0]?.init?.signal?.aborted === true && m.logs.filter((l) => /timeout/.test(l)).length === 1 && !has(m.dir, 'sent.json'), '4 그 요청은 끊고 · 로그 한 줄 · 보낸 날로 적지 않는다', J(m.logs));
    m.st.answer = () => answerOk(); await m.c.run();
    ok(m.calls.length === 2 && has(m.dir, 'sent.json'), '4 그다음 차례에 다시 보낸다');
  }

  // ── 5) 알림과 끄기 ───────────────────────────────────────────────────────────
  {
    const m = mk(); m.c.start();
    await fire(m, 'first');
    ok(m.calls.length === 0, '5 알리기 전의 차례 = 0건');
    const info = m.c.ack();
    ok(info?.told === true && J(fileJ(m.dir, 'told.json')) === J({ told: true, by: 'window' }), '5 ack = 알렸다고 적는다(told.json { told, by: window })', J(fileJ(m.dir, 'told.json')));
    ok(m.calls.length === 0 && !has(m.dir, 'install.json'), '5 ack 한 순간에는 보내지 않는다(번호도 아직 없다)');
    await fire(m, 'every');
    ok(m.calls.length === 1 && has(m.dir, 'install.json'), '5 ack 뒤 다음 차례에 보낸다', `${m.calls.length}건`);
  }
  {
    const m = mk(); plant(m.dir, 'told.json', { told: true, by: 'installer' });
    ok(m.c.told() === true && m.c.why() === '', '5 설치기의 표시(told.json { told: true, by: installer })가 있으면 알린 것으로 읽는다');
    await m.c.run();
    ok(m.calls.length === 1, '5 그 PC 는 처음 차례부터 보낸다', `${m.calls.length}건`);
    m.c.ack();
    ok(J(fileJ(m.dir, 'told.json')) === J({ told: true, by: 'installer' }), '5 이미 있는 표시는 ack 가 덮어쓰지 않는다', J(fileJ(m.dir, 'told.json')));
  }
  {
    // 설치 화면에서 체크를 끄고 설치함(told.json { told, by: installer, enabled: false }) — 창이 처음 켜질 때 한 번 그 뜻을 따른다
    const PX = '22222222-2222-4222-8222-222222222222', OFF = { told: true, by: 'installer', enabled: false };
    const m = mk(); plant(m.dir, 'told.json', OFF);
    plant(m.dir, 'install.json', { id: PX }); plant(m.dir, 'sent.json', { days: ['2026-11-29'], lastAt: null, face: '2.107.0', pkg: null });
    const q = await settle(Promise.resolve().then(() => m.c.start()));
    ok(!q.threw && m.st.enabled === false, '5 끔으로 설치(enabled: false) → 켜질 때 스위치가 꺼진다', J({ q, enabled: m.st.enabled }));
    ok(!has(m.dir, 'install.json') && !has(m.dir, 'sent.json') && m.c.installId() === null, '5 끔으로 설치 → 설치 번호 · 보낸 날 파일이 없다', J(fs.readdirSync(m.dir)));
    ok(J(fileJ(m.dir, 'told.json')) === J({ ...OFF, applied: true }), '5 끔으로 설치 → 표시에 applied: true 를 덧붙인다(다른 칸은 그대로)', J(fileJ(m.dir, 'told.json')));
    await fire(m, 'first'); await fire(m, 'every');
    ok(m.calls.length === 0 && m.c.why() === 'off' && !has(m.dir, 'install.json'), '5 끔으로 설치한 PC 는 보내지 않는다(0건 · why: off · 번호 없음)', J({ calls: m.calls.length, why: m.c.why() }));
    ok(m.logs.every((l) => !l.includes(PX)) && m.casts.every((c) => !J(c).includes(PX)), '5 그 과정의 로그 · 방송에 설치 번호가 없다');
    // 사용자가 설정에서 다시 켠 뒤 재시작 — 적용은 한 번뿐이라 켜진 채로 남는다
    let touched = 0;
    const m2 = mk({ dir: m.dir }); m2.st.enabled = true;
    const c2 = new Checkin({ dir: m.dir, hubUrl: 'https://hub.test', anonKey: 'ANON', fetch: async () => { throw new Error('no network in this check'); }, now: () => T0, mode: 'package', port: 3458,
      isEnabled: () => m2.st.enabled, setEnabled: (on) => { touched++; m2.st.enabled = !!on; }, versions: () => ({ face: '2.108.0', pkg: '2.0.68' }), keys: KEYS, timers: fakeTimers() });
    c2.start();
    ok(touched === 0 && m2.st.enabled === true && J(fileJ(m.dir, 'told.json')) === J({ ...OFF, applied: true }), '5 다시 켠 뒤 재시작해도 켜진 채다(applied 가 있으면 스위치를 건드리지 않는다)', J({ touched, enabled: m2.st.enabled }));
    m2.c.start(); await fire(m2, 'first');
    ok(m2.st.enabled === true && m2.calls.length === 1 && m2.c.told() === true, '5 다시 켠 PC 는 다음 차례부터 보낸다(설치 화면에서 이미 알렸다)', `${m2.calls.length}건`);
  }
  for (const [label, mark] of [['enabled: true', { told: true, by: 'installer', enabled: true }], ['enabled 없음', { told: true, by: 'installer' }], ['enabled 가 글자 "false"', { told: true, by: 'installer', enabled: 'false' }]]) {
    let touched = 0;
    const m = mk({ setEnabled: () => { touched++; } }); plant(m.dir, 'told.json', mark);
    m.c.start();
    ok(touched === 0 && m.st.enabled === true && J(fileJ(m.dir, 'told.json')) === J(mark), `5 설치기 표시가 ${label} 이면 스위치를 건드리지 않는다(표시도 그대로)`, J({ touched, told: fileJ(m.dir, 'told.json') }));
  }
  {
    // 끄지 못했으면 적용했다고 적지 않는다(다음에 켤 때 다시) · 켜지는 것을 막지 않는다
    const OFF = { told: true, by: 'installer', enabled: false };
    const m = mk({ setEnabled: () => { throw new Error('disk full'); } }); plant(m.dir, 'told.json', OFF);
    const q = await settle(Promise.resolve().then(() => m.c.start()));
    ok(!q.threw && q.v === true && J(fileJ(m.dir, 'told.json')) === J(OFF), '5 스위치를 끄지 못하면 applied 를 적지 않고, 데몬이 켜지는 것을 막지 않는다', J({ q, told: fileJ(m.dir, 'told.json') }));
  }
  {
    const m = mk(); m.c.ack(); await m.c.run();
    const id1 = fileJ(m.dir, 'install.json')?.id;
    const q = await settle(m.c.off({ forget: false }));
    ok(!q.threw && q.v?.ok === true && q.v?.enabled === false && m.st.enabled === false, '5 끄기 = 스위치를 끈다(setEnabled(false) 와 같은 길)', J(q));
    ok(!has(m.dir, 'install.json') && !has(m.dir, 'sent.json'), '5 🔴 끄면 설치 번호 파일과 보낸 날 목록이 지워진다', J(fs.readdirSync(m.dir)));
    ok(has(m.dir, 'told.json') && m.calls.length === 1 && q.v?.forgot === false && q.v?.hadNumber === true, '5 forget 이 아니면 허브를 부르지 않는다(알림 표시는 남는다)', J({ calls: m.calls.length, r: q.v }));
    await m.c.run();
    ok(m.calls.length === 1, '5 꺼진 동안의 차례 = 0건');
    m.c.setEnabled(true);
    ok(!has(m.dir, 'install.json'), '5 켜는 순간에는 번호를 만들지 않는다(다음에 보낼 때)');
    await m.c.run();
    const id2 = fileJ(m.dir, 'install.json')?.id;
    ok(m.calls.length === 2 && UUID4.test(id2 || '') && id2 !== id1 && bodyOf(m.calls[1])?.p_install === id2, '5 🔴 다시 켜면 다음에 보낼 때 다른 번호', J({ same: id1 === id2, calls: m.calls.length }));
  }
  {
    const m = mk(); m.c.ack(); await m.c.run();
    const id = fileJ(m.dir, 'install.json')?.id;
    m.st.answer = (url) => (/forget_install$/.test(url) ? { status: 200, body: '3' } : answerOk());
    const q = await settle(m.c.off({ forget: true }));
    const call = m.calls[1], b = call ? bodyOf(call) : null;
    ok(m.calls.length === 2 && call?.url === 'https://hub.test/rest/v1/rpc/forget_install' && call?.init?.method === 'POST', '5 forget: true → forget_install 을 한 번 부른다', J(m.calls.map((c) => c.url)));
    ok(!!b && Object.keys(b).join(',') === 'p_install' && b.p_install === id, '5 그 몸통 = { p_install: 그 번호 } 뿐', J(b && Object.keys(b)));
    ok(Object.keys(call?.init?.headers || {}).sort().join(',') === 'Authorization,Content-Type,User-Agent,apikey', '5 그 머리도 넷뿐');
    ok(!q.threw && q.v?.forgot === true && q.v?.enabled === false && !has(m.dir, 'install.json') && !has(m.dir, 'sent.json'), '5 허브가 지웠다고 답하면 forgot: true · 이 PC 의 번호 · 보낸 날도 지워진다', J(q));
  }
  for (const [label, answer] of [['연결 실패', () => ({ throw: new Error('ECONNREFUSED') })], ['HTTP 500', () => ({ status: 500, body: 'oops' })], ['이상한 답', () => ({ status: 200, body: '{"deleted":1}' })]]) {
    const m = mk(); m.c.ack(); await m.c.run();
    m.st.answer = answer;
    const q = await settle(m.c.off({ forget: true }));
    ok(!q.threw && q.v?.ok === true && q.v?.forgot === false && m.st.enabled === false && !has(m.dir, 'install.json') && !has(m.dir, 'sent.json'), `5 forget_install 이 실패해도(${label}) 끄기는 끝난다 · forgot: false`, J(q));
  }
  {
    const m = mk(); m.c.ack();
    const q = await settle(m.c.off({ forget: true }));
    ok(!q.threw && m.calls.length === 0 && q.v?.hadNumber === false && q.v?.forgot === false && m.st.enabled === false, '5 번호가 없던 PC 의 끄기 = 허브를 부르지 않는다(hadNumber: false)', J(q));
  }
  {
    // 꺼진 채로 남아 있던 번호 파일(스위치 파일을 손으로 고친 경우 등): 켤 때 · 차례마다 지운다
    const m = mk(); m.st.enabled = false;
    plant(m.dir, 'install.json', { id: '11111111-1111-4111-8111-111111111111' }); plant(m.dir, 'sent.json', { days: ['2026-11-29'], lastAt: null, face: '2.107.0', pkg: null });
    m.c.start();
    ok(!has(m.dir, 'install.json') && !has(m.dir, 'sent.json'), '5 꺼진 채 켜지면 남아 있던 번호 파일을 지운다');
    plant(m.dir, 'install.json', { id: '11111111-1111-4111-8111-111111111111' });
    await fire(m, 'every');
    ok(!has(m.dir, 'install.json') && m.calls.length === 0, '5 꺼진 동안의 차례도 번호 파일을 남기지 않는다');
    const md = mk({ mode: 'dev' }); md.st.enabled = false; plant(md.dir, 'install.json', { id: '11111111-1111-4111-8111-111111111111' }); await md.c.run();
    ok(!has(md.dir, 'install.json'), '5 개발 폴더의 창이어도 스위치가 꺼져 있으면 번호 파일을 남기지 않는다');
  }
  {
    // 기존 길: 진짜 Updater 의 스위치(설정의 「하루 한 번 새 판 · 공지 확인」)만 꺼도 번호 파일이 없어진다 — server.mjs 가 꽂는 고리와 같은 짜임
    const stateDir = path.join(tmp, 'upd-state'), soul = path.join(tmp, 'upd-soul'); fs.mkdirSync(stateDir, { recursive: true }); fs.mkdirSync(soul, { recursive: true });
    const up = new U.Updater({ stateDir, root: soul, modulesDir: path.join(tmp, 'upd-mods'), mode: 'package', fetchImpl: async () => { throw new Error('no network in this check'); } });
    const m = mk({ isEnabled: () => up.enabled, setEnabled: (on) => up.setEnabled(on) });
    up.onEnabled = (on) => m.c.onSwitch(on);
    m.c.ack(); await m.c.run();
    const id1 = fileJ(m.dir, 'install.json')?.id;
    ok(m.calls.length === 1 && !!id1 && up.enabled === true, '5 (진짜 Updater) 스위치가 켜져 있으면 보낸다');
    const info = up.setEnabled(false);
    ok(info?.enabled === false && fileJ(stateDir, 'update.json')?.enabled === false, '5 (진짜 Updater) setEnabled(false) 는 지금까지처럼 스위치를 끄고 적는다');
    ok(!has(m.dir, 'install.json') && !has(m.dir, 'sent.json'), '5 🔴 기존 길(스위치만 끔)로 꺼도 설치 번호 파일이 없어진다');
    ok(m.casts.some((c) => c.type === 'checkin' && c.enabled === false), '5 그때 화면에 { type: checkin } 을 방송한다');
    await m.c.run();
    ok(m.calls.length === 1, '5 (진짜 Updater) 꺼진 뒤 0건');
    up.setEnabled(true); await m.c.run();
    const id2 = fileJ(m.dir, 'install.json')?.id;
    ok(m.calls.length === 2 && !!id2 && id2 !== id1, '5 (진짜 Updater) 다시 켜면 다른 번호로 보낸다');
    const q = await settle(m.c.off({ forget: false }));
    ok(!q.threw && up.enabled === false && fileJ(stateDir, 'update.json')?.enabled === false && !has(m.dir, 'install.json'), '5 (진짜 Updater) 확인 끄기 = 같은 스위치가 꺼진다', J(q));
    up.onEnabled = () => { throw new Error('hook broke'); };
    const q2 = settle(Promise.resolve().then(() => up.setEnabled(true)));
    ok(!(await q2).threw && up.enabled === true, '5 (진짜 Updater) 고리가 실패해도 스위치는 바뀐다');
  }
  {
    // 답을 기다리는 사이에 끄면: 끈 뒤에 보낸 날 · 번호가 다시 생기지 않는다
    const m = mk(); m.c.ack();
    let release; m.st.answer = () => new Promise((r) => { release = () => r(answerOk([notice({ kind: 'important' })])); });
    const running = m.c.run(); for (let i = 0; i < 50 && !release; i++) await sleep(10);
    await m.c.off({ forget: false }); release?.(); await running;
    ok(!has(m.dir, 'install.json') && !has(m.dir, 'sent.json') && m.c.notices().length === 0, '5 보내는 도중에 끄면 끈 뒤에 번호 · 보낸 날이 다시 생기지 않는다', J(fs.readdirSync(m.dir)));
  }

  // ── 6) 공지 ──────────────────────────────────────────────────────────────────
  /** 공지들을 받은 PC 하나(알림 · 한 번 보내기까지) */
  const got = async (list, over = {}) => { const m = mk(over); m.c.ack(); m.st.answer = () => answerOk(list); await m.c.run(); return m; };
  {
    const n = notice({ kind: 'important', title: '중요한 알림', body: '첫 줄\n둘째 줄', link: 'https://iris-workspace.com/install' });
    const m = await got([n]); const list = m.c.notices();
    ok(list.length === 1 && Object.keys(list[0]).join(',') === 'id,kind,title,body,link,starts,ends,shown', '6 바른 서명 = 받는다 · 화면에 주는 칸 = id,kind,title,body,link,starts,ends,shown', J(list));
    ok(J(list[0]) === J({ id: n.id, kind: 'important', title: '중요한 알림', body: '첫 줄\n둘째 줄', link: 'https://iris-workspace.com/install', starts: '2026-11-01', ends: '2026-12-31', shown: true }), '6 값은 서명된 글 그대로다', J(list[0]));
    const item = fileJ(m.dir, 'notices.json')?.items?.[0];
    ok(item?.firstDay === '2026-11-30' && item?.text === n.text && item?.sig === n.sig, '6 notices.json 에 서명된 글 · 서명 · 처음 받은 날(서울 날짜)을 적는다', J(item?.firstDay));
    ok(m.c.info().notices.length === 1 && m.c.brief().notices === 1, '6 info 의 notices = 목록 · brief 의 notices = 띠로 보일 수');
  }
  {
    const drop = async (label, n) => { const m = await got([n]); ok(m.c.notices().length === 0 && (fileJ(m.dir, 'notices.json')?.items || []).length === 0 && has(m.dir, 'sent.json'), `6 ${label} = 버린다(보낸 날은 그대로 적힌다)`, J(m.c.notices())); };
    await drop('다른 열쇠의 서명', notice({}, { key: kpOther.privatePem }));
    const t = notice({ title: '원래 제목' });
    await drop('서명 뒤 글을 한 글자 바꿈', { ...t, text: t.text.replace('원래 제목', '원래 제묵') });
    await drop('서명이 없음', notice({}, { sig: '' }));
    await drop('서명이 서명 모양이 아님', notice({}, { sig: 'not-a-signature' }));
    await drop('안팎의 id 가 다름', notice({ id: 'N-20261130-aaaaaa' }, { outerId: 'N-20261130-bbbbbb' }));
    await drop('제목 41자', notice({ title: '가'.repeat(41) }));
    await drop('제목이 빈칸뿐', notice({ title: '   ' }));
    await drop('본문 301자', notice({ body: '나'.repeat(301) }));
    await drop('모르는 종류(kind)', notice({ kind: 'urgent' }));
    await drop('키의 순서가 다름', notice({}, { order: ['kind', 'id', 'title', 'body', 'link', 'starts', 'ends', 'below'] }));
    await drop('모르는 키가 더 있음', notice({ extra: 'x' }));
    await drop('키 하나가 빠짐', notice({}, { order: ['id', 'kind', 'title', 'body', 'link', 'starts', 'ends'] }));
    await drop('값이 글자가 아님', notice({ below: 0 }));
    await drop('날짜 모양이 아님', notice({ starts: '2026/11/01' }));
    await drop('달력에 없는 날짜', notice({ ends: '2026-12-32' }));
    await drop('끝나는 날이 시작하는 날보다 앞', notice({ starts: '2026-12-10', ends: '2026-12-01' }));
    await drop('below 가 판 모양이 아님', notice({ below: 'latest' }));
    await drop('글이 JSON 이 아님', notice({}, { text: 'hello' }));
    await drop('글이 목록', notice({}, { text: '[1,2,3]' }));
    S.REVOKED_KEY_IDS.push('check-revoked');
    try { await drop('폐기된 열쇠의 서명', notice({}, { key: kpRevoked.privatePem })); } finally { S.REVOKED_KEY_IDS.splice(S.REVOKED_KEY_IDS.indexOf('check-revoked'), 1); }
    const keep = await got([notice({ title: '가'.repeat(40), body: '나'.repeat(300) })]);
    ok(keep.c.notices().length === 1, '6 제목 40자 · 본문 300자까지는 받는다');
  }
  {
    for (const [label, link] of [['다른 주소', 'https://evil.example.com/x'], ['비슷한 이름의 다른 주소', 'https://iris-workspace.com.evil.example/'], ['http 주소', 'http://iris-workspace.com/install'], ['주소가 아닌 것', 'javascript:alert(1)'], ['계정을 끼운 주소', 'https://iris-workspace.com@evil.example/']]) {
      const m = await got([notice({ link })]); const l = m.c.notices();
      ok(l.length === 1 && l[0].link === '', `6 ${label}의 링크 = 공지는 두고 링크만 비운다`, J(l));
    }
    const m = await got([notice({ link: 'https://iris-workspace.com/' }), notice({ link: '' })]);
    ok(J(m.c.notices().map((n) => n.link)) === J(['https://iris-workspace.com/', '']), '6 홈페이지 주소와 빈 링크는 그대로 둔다');
  }
  {
    const past = notice({ starts: '2026-11-01', ends: '2026-11-29' }), future = notice({ starts: '2026-12-02', ends: '2026-12-05' }), today = notice({ starts: '2026-11-30', ends: '2026-11-30' });
    const m = await got([past, future, today]);
    ok(J(m.c.notices().map((n) => n.id)) === J([today.id]), '6 기간 밖(이미 끝남 · 아직 시작 전) = 뺀다 · 오늘 하루짜리는 준다', J(m.c.notices().map((n) => n.id)));
    ok(!(fileJ(m.dir, 'notices.json')?.items || []).some((x) => x.id === past.id), '6 이미 끝난 공지는 적어 두지도 않는다');
    m.st.now = Date.parse('2026-12-01T15:00:00Z'); // 서울 12-02
    ok(J(m.c.notices().map((n) => [n.id, n.shown])) === J([[future.id, true]]), '6 날이 지나 기간에 들어오면 주고(그날이 첫날), 기간이 끝난 것은 뺀다', J(m.c.notices()));
    m.st.now = Date.parse('2026-12-06T03:00:00Z');
    ok(m.c.notices().length === 0, '6 기간이 끝나면 목록에서 빠진다');
  }
  {
    const same = notice({ below: '2.108.0' }), lower = notice({ below: '2.107.9' }), higher = notice({ below: '2.109.0' }), all = notice({ below: '' }), num = notice({ below: '2.1000.0' });
    const m = await got([same, lower, higher]);
    ok(J(m.c.notices().map((n) => n.id)) === J([higher.id]), '6 below 가 지금 판보다 낮거나 같으면 뺀다 · 높으면 준다', J(m.c.notices().map((n) => n.id)));
    m.st.face = '2.109.0';
    ok(m.c.notices().length === 0, '6 새 판을 받아 판이 올라가 below 에 더는 해당하지 않으면 목록에서 뺀다');
    const m2 = await got([all, num]);
    ok(m2.c.notices().length === 2, '6 below 가 비었으면 모든 판에 · 판은 숫자로 견준다(2.108.0 < 2.1000.0)', J(m2.c.notices().map((n) => n.id)));
    m2.st.face = null;
    ok(J(m2.c.notices().map((n) => n.id)) === J([all.id]), '6 창의 판을 모르면 below 가 있는 공지는 주지 않는다');
  }
  {
    const info = notice({ kind: 'info' }), imp = notice({ kind: 'important' });
    const m = await got([info, imp]);
    const view = () => Object.fromEntries(m.c.notices().map((n) => [n.id, n.shown]));
    ok(J(m.c.notices().map((n) => n.kind)) === J(['important', 'info']) && view()[info.id] === true && view()[imp.id] === true, '6 받은 날: info · important 모두 shown: true(중요 먼저)', J(m.c.notices()));
    m.st.now = Date.parse('2026-11-30T14:59:00Z');
    ok(view()[info.id] === true, '6 info 는 받은 날(서울 날짜)이 끝날 때까지 shown: true');
    m.st.now = T0 + DAY; await m.c.run(); // 다음 날 — 허브가 같은 공지를 다시 준다
    ok(m.calls.length === 2 && view()[info.id] === false && info.id in view(), '6 info 는 받은 다음 날 shown: false(목록에는 있다) — 다시 받아도', J(view()));
    ok(view()[imp.id] === true, '6 important 는 다음 날에도 shown: true');
    ok(fileJ(m.dir, 'notices.json')?.items?.find((x) => x.id === info.id)?.firstDay === '2026-11-30', '6 다시 받아도 처음 받은 날은 그대로다');
    m.st.now = T0 + 20 * DAY;
    ok(view()[imp.id] === true, '6 important 는 닫을 때까지 shown: true(20일 뒤에도)');
    const r = m.c.dismiss(imp.id);
    ok(r.ok === true && view()[imp.id] === false && imp.id in view(), '6 닫으면 shown: false(목록에는 있다)', J(view()));
    const n0 = m.calls.length; m.st.now = T0 + 21 * DAY; await m.c.run();
    ok(m.calls.length === n0 + 1 && view()[imp.id] === false, '6 닫은 공지는 다시 받아도 shown: false');
    ok(mk({ dir: m.dir }).c.notices().find((n) => n.id === imp.id)?.shown === false, '6 데몬을 다시 켜도 닫은 것은 닫힌 채다');
    ok(m.calls.every((c) => /\/rpc\/check_in$/.test(c.url)) && m.calls.every((c) => Object.keys(bodyOf(c)).join(',') === 'p_install,p_face,p_pkg'), '6 🔴 "봤다 · 닫았다"는 PC 에만 적는다 — 허브로 가는 것은 여전히 그 셋뿐');
    const bad = m.c.dismiss('N-never-received');
    ok(bad.ok === false && !(fileJ(m.dir, 'notices.json')?.dismissed || []).includes('N-never-received'), '6 받은 적 없는 번호의 닫기는 적지 않는다', J(bad));
  }
  {
    const title = '<script>alert(1)</script>', body = '<img src=x onerror=alert(1)> & "따옴표" \'작은\' </b>';
    const m = await got([notice({ title, body })]); const n = m.c.notices()[0];
    ok(n?.title === title && n?.body === body, '6 글에 <script> 같은 글자가 있어도 그대로 글자로 돌려준다(바꾸지도 해석하지도 않는다)', J(n));
  }
  {
    const five = [1, 2, 3, 4, 5].map(() => notice());
    const m = await got(five);
    ok(J(m.c.notices().map((n) => n.id)) === J(five.slice(0, 3).map((n) => n.id)), '6 한 번에 받는 공지는 많아야 3건(약속) — 더 와도 앞의 셋만', `${m.c.notices().length}건`);
    for (const [label, shape] of [['목록이 아님', '{"ok":true,"stored":true,"notices":"x"}'], ['notices 가 없음', '{"ok":true,"stored":false}'], ['항목이 이상함', '{"ok":true,"stored":true,"notices":[null,1,"a",{},{"id":1,"text":2,"sig":3}]}']]) {
      const mm = mk(); mm.c.ack(); mm.st.answer = () => ({ status: 200, body: shape });
      const q = await settle(mm.c.run());
      ok(!q.threw && q.v?.sent === true && mm.c.notices().length === 0 && has(mm.dir, 'sent.json'), `6 공지 칸이 이상해도(${label}) 던지지 않고 보낸 것으로 적는다`, J(q));
    }
    // PC 의 notices.json 을 손으로 고쳐도 서명이 맞지 않으면 화면에 주지 않는다
    const mt = await got([notice({ title: '진짜 공지' })]);
    const box = fileJ(mt.dir, 'notices.json'); box.items[0].text = box.items[0].text.replace('진짜 공지', '가짜 공지'); plant(mt.dir, 'notices.json', box);
    ok(mt.c.notices().length === 0, '6 적어 둔 공지의 글이 바뀌어 있으면(서명 불일치) 주지 않는다');
  }

  // ── 7) 흔적 ──────────────────────────────────────────────────────────────────
  {
    const m = mk(); m.c.ack();
    const tell = (url, init) => `leak ${bodyOf({ init })?.p_install || ''} at ${url}`; // 오류 글 · 답에 설치 번호가 섞여 들어오는 상황
    // 가짜 fetch 가 던짐
    m.st.answer = (url, init) => ({ throw: new Error(tell(url, init)) });
    let q = await settle(m.c.run());
    const id = fileJ(m.dir, 'install.json')?.id;
    ok(!q.threw && q.v?.sent === false && m.calls.length === 1 && !has(m.dir, 'sent.json'), '7 연결이 실패해도 예외가 밖으로 나오지 않는다 · 보낸 날로 적지 않는다', J(q));
    const failLines = () => m.logs.filter((l) => /failed/.test(l));
    ok(failLines().length === 1 && /^checkin: /.test(failLines()[0]) && !/[\r\n]/.test(failLines()[0]), '7 실패 = 로그 한 줄', J(m.logs));
    // 500
    m.st.answer = (url, init) => ({ status: 500, body: tell(url, init) });
    q = await settle(m.c.run());
    ok(!q.threw && q.v?.sent === false && m.calls.length === 2 && !has(m.dir, 'sent.json') && failLines().length === 2, '7 HTTP 500 → 조용히 접고 다음 차례에 다시 보낸다(같은 날이어도) · 로그 한 줄 더', J({ q, calls: m.calls.length, logs: m.logs }));
    // 깨진 JSON · ok 가 아닌 답
    m.st.answer = () => ({ status: 200, body: '{oops' });
    q = await settle(m.c.run());
    ok(!q.threw && q.v?.sent === false && m.calls.length === 3 && !has(m.dir, 'sent.json'), '7 깨진 JSON → 조용히 접고 다음 차례에 다시', J(q));
    m.st.answer = (url, init) => ({ status: 200, body: JSON.stringify({ ok: false, echo: tell(url, init) }) });
    q = await settle(m.c.run());
    ok(!q.threw && q.v?.sent === false && m.calls.length === 4 && !has(m.dir, 'sent.json'), '7 ok 가 아닌 답 → 보낸 것으로 적지 않는다', J(q));
    ok(m.calls.every((c) => bodyOf(c)?.p_install === id), '7 실패한 차례들도 같은 번호를 쓴다(실패마다 번호를 새로 만들지 않는다)');
    // 성공 · 공지 · 닫기 · 끄기(지워 달라기 실패)까지 한 바퀴
    const n = notice({ kind: 'important' });
    m.st.answer = () => answerOk([n]);
    q = await settle(m.c.run());
    ok(!q.threw && q.v?.sent === true && m.calls.length === 5 && has(m.dir, 'sent.json'), '7 그다음 차례에 성공하면 그때 적는다', J(q));
    ok(m.c.info().installId === id && !('installId' in m.c.brief()), '7 번호를 돌려주는 곳은 info() 하나(요약 brief 에는 없다)');
    m.c.dismiss(n.id);
    m.st.answer = (url, init) => ({ throw: new Error(tell(url, init)) });
    await m.c.off({ forget: true });
    m.c.setEnabled(true); m.st.answer = () => answerOk(); await m.c.run();
    const id2 = fileJ(m.dir, 'install.json')?.id;
    const trace = m.logs.join('\n') + '\n' + JSON.stringify(m.casts);
    ok(!!id && !!id2 && !trace.includes(id) && !trace.includes(id2), '7 🔴 로그 · 방송 글 어디에도 설치 번호가 없다(오류 글에 섞여 들어와도)', `${m.logs.length}줄 · 방송 ${m.casts.length}건`);
    ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(trace), '7 로그 · 방송에 번호처럼 생긴 글자 자체가 없다');
    ok(m.casts.length > 0 && m.casts.every((c) => c.type === 'checkin' && Object.keys(c).sort().join(',') === 'enabled,notices,sends,told,type,why'), '7 방송 = { type: checkin, told, enabled, sends, why, notices(수) } 뿐', J(m.casts[0]));
    ok(m.logs.every((l) => !/새 판 안내|새 판이 나왔습니다/.test(l)), '7 로그에 공지의 글을 싣지 않는다');
  }
  {
    // 로그 · 방송이 던져도 차례는 끝난다
    const m = mk({ log: () => { throw new Error('log broke'); }, broadcast: () => { throw new Error('cast broke'); } });
    const a = await settle(Promise.resolve().then(() => m.c.ack())); const q = await settle(m.c.run()); const o = await settle(m.c.off({ forget: true }));
    ok(!a.threw && !q.threw && q.v?.sent === true && !o.threw && o.v?.ok === true, '7 로그 · 방송이 실패해도 보내기 · 끄기는 끝난다', J({ a: a.threw, q, o }));
    // 번호 파일을 쓸 수 없는 상황(그 이름의 자리에 폴더가 있음)에서도 차례는 던지지 않는다 — 번호를 적지 못했으면 보내지도 않는다
    const mb = mk(); plant(mb.dir, 'told.json', { told: true, by: 'installer' }); fs.mkdirSync(path.join(mb.dir, 'install.json'));
    const qb = await settle(mb.c.run());
    ok(!qb.threw && qb.v?.sent === false && mb.calls.length === 0 && mb.logs.filter((l) => /failed/.test(l)).length === 1, '7 번호 파일을 쓸 수 없어도 예외가 밖으로 나오지 않는다(적지 못한 번호로 보내지 않는다 · 로그 한 줄)', J({ qb, logs: mb.logs }));
    // 겹친 차례는 하나로
    const mo = mk(); mo.c.ack();
    const [r1, r2] = await Promise.all([mo.c.run(), mo.c.run()]);
    ok(mo.calls.length === 1 && r1 === r2, '7 겹쳐 부른 차례는 한 번만 보낸다', `${mo.calls.length}건`);
  }

  // ── 9) 의견 보내기 무회귀(데몬을 띄우기 전에 — 가짜 fetch 만 쓴다) ───────────
  {
    ok(F.HUB === H.HUB && F.HUB.url === H.HUB.url && F.HUB.anonKey === H.HUB.anonKey, '9 feedback.mjs 가 내보내는 HUB = hub.mjs 의 것(주소 · 키 같음)');
    ok(/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(H.HUB.url) && /^eyJ/.test(H.HUB.anonKey) && Object.isFrozen(H.HUB), '9 hub.mjs = 허브 주소 · 공개(anon) 키(고칠 수 없게 얼려 둠)');
    const where = ['daemon/feedback.mjs', 'daemon/checkin.mjs', 'daemon/server.mjs'].filter((f) => /supabase\.co|eyJhbGci/.test(src(f)));
    ok(where.length === 0 && /supabase\.co/.test(src('daemon/hub.mjs')), '9 허브 주소 · 키를 적은 곳은 hub.mjs 한 곳뿐', J(where));
    ok(['HUB', 'KINDS', 'PLACES', 'MAX_BODY', 'FALLBACK_URL', 'osLabel', 'appInfo', 'validate', 'sendFeedback'].every((k) => k in F), '9 feedback.mjs 가 내보내던 이름이 그대로다', J(Object.keys(F)));
    const seen = [];
    const r = await F.sendFeedback({ kind: 'bug', place: 'face', body: 'x' }, { info: 'I', fetchImpl: async (url, init) => { seen.push({ url, init }); return { ok: true, status: 200, text: async () => '"F-20261130-abcdef"' }; } });
    ok(r.ok && seen[0]?.url === `${H.HUB.url}/rest/v1/rpc/submit_feedback` && seen[0]?.init?.headers?.apikey === H.HUB.anonKey, '9 의견 보내기의 받는 곳 · 키는 지금까지와 같다(가짜 fetch 로 봄)', J(seen[0]?.url));
    const m = mk({ hubUrl: null, anonKey: undefined }); m.c.ack(); await m.c.run();
    ok(m.calls.length === 1 && m.calls[0].url === `${H.HUB.url}/rest/v1/rpc/check_in` && m.calls[0].init.headers.apikey === H.HUB.anonKey, '9 확인의 기본 받는 곳 · 키 = 같은 hub.mjs(가짜 fetch 로 봄)', J(m.calls[0]?.url));
    ok(/\bimport\b[^\n]*['"]\.\/hub\.mjs['"]/.test(src('daemon/feedback.mjs')) && !/^\s*(await\s+)?fetch\(/m.test(src('daemon/hub.mjs')) && !/process\.env/.test(src('daemon/hub.mjs')), '9 hub.mjs 는 값만 내보낸다(불러와도 연결 · 환경 변수 읽기 없음)');
  }

  // ── 8) 데몬 연결 ─────────────────────────────────────────────────────────────
  {
    const PORT = 3470, PAGE = { Origin: `http://127.0.0.1:${PORT}`, 'Content-Type': 'application/json' };
    const hits = [];
    mock = http.createServer((q, s) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
      let body = null; try { body = b ? JSON.parse(b) : null; } catch {}
      hits.push({ url: q.url, method: q.method, headers: q.headers, body });
      s.writeHead(200, { 'content-type': 'application/json' });
      s.end(/forget_install/.test(q.url) ? '1' : JSON.stringify({ ok: true, stored: true, notices: [] }));
    }); });
    await new Promise((r) => mock.listen(0, '127.0.0.1', r));
    const hubUrl = `http://127.0.0.1:${mock.address().port}`;
    const soul = path.join(tmp, 'd-soul'); fs.mkdirSync(path.join(soul, '_agent'), { recursive: true });
    const state = path.join(tmp, 'd-state'); fs.mkdirSync(state);
    fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ voice: { preload: false } }), 'utf8');
    fs.writeFileSync(path.join(state, 'sessions.json'), '[]', 'utf8');
    fs.writeFileSync(path.join(state, 'tutorial.json'), JSON.stringify({ done: true }), 'utf8');
    const cdir = path.join(state, 'checkin');
    const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', P2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', P3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
    // 데몬을 띄우기 전에 심어 둔 번호: 이 시험 데몬은 스위치가 꺼진 채(IRIS_FACE_UPDATE_CHECK=0) 켜지므로 켜질 때 지워져야 한다
    plant(cdir, 'install.json', { id: P1 }); plant(cdir, 'sent.json', { days: ['2026-11-29'], lastAt: '2026-11-29T03:00:00.000Z', face: '2.107.0', pkg: null });
    // IRIS_FACE_UPDATE_CHECK=0 = 이 데몬이 GitHub 에 새 판을 물으러 나가지 않게(바깥 네트워크 0). 환경 변수로 "강제로 보내기"는 없다 — 개발 폴더에서 도는 데몬이라 허브에는 0건이어야 한다.
    const env = { ...process.env, IRIS_ROOT: soul, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: path.join(tmp, 'd-mods'), IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0', IRIS_FACE_HUB_URL: hubUrl };
    delete env.IRIS_FACE_FEEDBACK_URL;
    d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore', env });
    let exited = false; d.on('exit', () => { exited = true; });
    const api = async (p, init) => { const r = await fetch(`http://127.0.0.1:${PORT}${p}`, init); return { status: r.status, body: await r.json().catch(() => ({})) }; };
    let health = null;
    for (let i = 0; i < 120 && !health && !exited; i++) { await sleep(250); try { const r = await api('/api/health'); if (r.status === 200) health = r.body; } catch {} } // 될 때까지 최대 30초
    ok(!!health && health.pid === d.pid, `8 시험 데몬 ${PORT} — /api/health 의 pid = 방금 띄운 것`, J({ health: health?.pid, mine: d.pid }));
    if (!(health && health.pid === d.pid)) throw new Error(`포트 ${PORT} 에서 답하는 것이 방금 띄운 데몬이 아니다 — 여기서 멈춘다`);

    // 화면처럼 붙어서 hello 와 방송을 받는다
    const { WebSocket } = createRequire(path.join(ROOT, 'package.json'))('ws');
    const msgs = []; const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.on('message', (raw) => { try { msgs.push(JSON.parse(raw.toString('utf8'))); } catch {} }); ws.on('error', () => {});
    for (let i = 0; i < 40 && !msgs.some((x) => x.type === 'hello'); i++) await sleep(250); // 될 때까지 최대 10초
    const hello = msgs.find((x) => x.type === 'hello');
    ok(!!hello?.checkin && Object.keys(hello.checkin).sort().join(',') === 'enabled,notices,sends,told,why' && hello.checkin.sends === false && hello.checkin.told === false && hello.checkin.notices === 0, '8 hello 에 요약(told · enabled · sends · why · 보일 공지 수)이 실린다 — 번호 없음', J(hello?.checkin));

    ok(!has(cdir, 'install.json') && !has(cdir, 'sent.json'), '8 스위치가 꺼진 채 켜진 데몬은 남아 있던 번호 · 보낸 날 파일을 지운다');
    let g = await api('/api/checkin');
    ok(g.status === 200 && Object.keys(g.body).sort().join(',') === 'days,enabled,face,installId,lastAt,notices,pkg,sends,told,why', '8 GET /api/checkin 의 칸 = enabled,told,sends,why,installId,face,pkg,lastAt,days,notices', J(Object.keys(g.body)));
    ok(g.body.sends === false && g.body.why === 'dev', '8 개발 폴더에서 도는 시험 데몬 = sends: false · why: dev', J({ sends: g.body.sends, why: g.body.why }));
    ok(g.body.told === false && g.body.enabled === false && g.body.installId === null && g.body.lastAt === null && J(g.body.days) === '[]' && J(g.body.notices) === '[]', '8 처음 상태 = 알리지 않음 · 번호 없음 · 보낸 날 없음 · 공지 없음', J(g.body));
    ok(g.body.face === JSON.parse(src('package.json')).version && g.body.pkg === null, '8 face = package.json 의 판 · pkg = 영수증이 없으면 null', J([g.body.face, g.body.pkg]));

    // 쓰는 창구 셋: 화면에서 누른 호출만(출처 표시 없는 로컬 호출 · 다른 출처 = 403)
    const posts = [['/api/checkin/ack', {}], ['/api/checkin/off', { forget: true }], ['/api/checkin/notices/dismiss', { id: 'N-20261130-000001' }]];
    for (const [p, body] of posts) {
      const bare = await api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const evil = await api(p, { method: 'POST', headers: { Origin: 'http://evil.example.com', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      ok(bare.status === 403 && evil.status === 403, `8 ${p} — 출처 표시 없는 호출 · 다른 출처는 403`, J([bare.status, evil.status]));
    }
    g = await api('/api/checkin');
    ok(g.body.told === false && !has(cdir, 'told.json') && hits.length === 0, '8 거절된 호출은 아무것도 바꾸지 않는다');

    // 화면에서 누른 ack
    const nb = msgs.length;
    const a = await api('/api/checkin/ack', { method: 'POST', headers: PAGE, body: '{}' });
    ok(a.status === 200 && a.body.ok === true && a.body.checkin?.told === true && J(fileJ(cdir, 'told.json')) === J({ told: true, by: 'window' }), '8 화면의 ack → told: true · 상태 폴더 아래 checkin\\told.json', J(a.body));
    for (let i = 0; i < 20 && !msgs.slice(nb).some((x) => x.type === 'checkin'); i++) await sleep(100); // 될 때까지 최대 2초
    const cast = msgs.slice(nb).find((x) => x.type === 'checkin');
    ok(!!cast && cast.told === true && !('installId' in cast), '8 상태가 바뀌면 붙어 있는 화면에 { type: checkin } 방송', J(cast));
    const sameSite = await api('/api/checkin/ack', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: '{}' });
    ok(sameSite.status === 200, '8 Origin 없이 Sec-Fetch-Site: same-origin 인 호출(화면)도 받는다', String(sameSite.status));
    const dm = await api('/api/checkin/notices/dismiss', { method: 'POST', headers: PAGE, body: JSON.stringify({ id: 'N-20261130-000001' }) });
    ok(dm.status === 404 && dm.body.ok === false && Array.isArray(dm.body.notices), '8 받은 적 없는 공지의 닫기 = 404(아무것도 적지 않는다)', J(dm));

    // 기존 길(설정의 스위치)로 꺼도 번호 파일이 지워진다 — server.mjs 가 꽂은 고리
    await api('/api/update/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
    plant(cdir, 'install.json', { id: P2 }); plant(cdir, 'sent.json', { days: ['2026-11-29'], lastAt: null, face: '2.107.0', pkg: null });
    g = await api('/api/checkin');
    ok(g.body.installId === P2 && J(g.body.days) === J(['2026-11-29']), '8 GET /api/checkin 은 번호 · 보낸 날을 돌려준다(화면의 「보낸 내용 보기」)', J(g.body));
    const offOld = await api('/api/update/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
    ok(offOld.status === 200 && offOld.body.enabled === false && !has(cdir, 'install.json') && !has(cdir, 'sent.json'), '8 🔴 기존 길(POST /api/update/settings 로 끔)로 꺼도 번호 파일이 지워진다', J({ status: offOld.status, files: fs.readdirSync(cdir) }));

    // 확인 끄기 + 허브에 지워 달라기(가짜 허브) — 스위치가 꺼지고, 번호가 지워지고, forget_install 을 그 번호로 한 번
    await api('/api/update/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
    plant(cdir, 'install.json', { id: P3 });
    const off = await api('/api/checkin/off', { method: 'POST', headers: PAGE, body: JSON.stringify({ forget: true }) });
    ok(off.status === 200 && off.body.ok === true && off.body.forgot === true && off.body.hadNumber === true && off.body.update?.enabled === false && off.body.checkin?.installId === null, '8 화면의 끄기(forget: true) → 스위치 꺼짐 · forgot: true', J({ status: off.status, ok: off.body.ok, forgot: off.body.forgot, upd: off.body.update?.enabled }));
    ok(!has(cdir, 'install.json') && fileJ(state, 'update.json')?.enabled === false, '8 번호 파일이 지워지고 스위치 파일(update.json)이 꺼짐으로 적힌다');
    const fg = hits.filter((h) => /forget_install/.test(h.url));
    ok(fg.length === 1 && fg[0].url === '/rest/v1/rpc/forget_install' && fg[0].method === 'POST' && J(fg[0].body) === J({ p_install: P3 }) && fg[0].headers['user-agent'] === 'iris-face' && fg[0].headers.apikey === H.HUB.anonKey, '8 가짜 허브가 받은 것 = forget_install 한 번 · 몸통 { p_install } 뿐', J(fg.map((h) => [h.url, h.body])));
    ok(hits.filter((h) => /check_in/.test(h.url)).length === 0 && hits.length === 1, '8 🔴 개발 폴더에서 도는 시험 데몬 → 가짜 허브에 check_in 0건', J(hits.map((h) => h.url)));

    // 바깥 연결 0 · 로그와 방송에 번호 없음
    const ps = `Get-NetTCPConnection -OwningProcess ${d.pid} -ErrorAction SilentlyContinue | Where-Object { $_.RemoteAddress -notmatch '^(127\\.|::1$|0\\.0\\.0\\.0$|::$)' } | ForEach-Object { $_.RemoteAddress + ':' + $_.RemotePort }`;
    const out = (spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true }).stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    ok(out.length === 0, '8 시험 데몬의 바깥(127.0.0.1 밖) 연결 0', out.join(', '));
    const logText = fs.existsSync(path.join(state, 'daemon.log')) ? fs.readFileSync(path.join(state, 'daemon.log'), 'utf8') : '';
    ok(/checkin: not sending \(dev\)/.test(logText), '8 데몬 로그에 "보내지 않음(까닭)" 한 줄', (logText.match(/^.*checkin.*$/gm) || []).join(' | ').slice(0, 300));
    const trace = logText + '\n' + JSON.stringify(msgs);
    ok([P1, P2, P3].every((x) => !trace.includes(x)), '8 🔴 데몬 로그 · hello · 방송 어디에도 설치 번호가 없다');
    try { ws.close(); } catch {}
    ok(!exited, '8 검사가 끝날 때까지 시험 데몬이 살아 있었다(끄는 것은 이 검사의 자식 핸들로만)');
  }
} catch (e) { ok(false, '검사 실행', String(e && (e.stack || e.message))); } finally {
  if (d) { let gone = d.exitCode !== null; d.once('exit', () => { gone = true; }); try { d.kill(); } catch {} for (let i = 0; i < 30 && !gone; i++) await sleep(100); await sleep(300); }
  try { mock?.close(); } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
ok(leaks.length === 0, '이 검사가 127.0.0.1 밖으로 내보내려던 호출 0', J(leaks));
done();
