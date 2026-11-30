// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 요청 보내기(sessions.mjs send())의 Enter 시점 검사 — 첨부 그림이 든 요청. 가짜 pty, 진짜 CLI · 데몬 · 프로세스 접촉 0.
//   지키는 동작(2026-11-05 실측, 클로드코드 2.1.311): 끝이 그림 경로인 글을 붙여넣으면 CLI 는 그림을 읽는 동안(0.5~1.8초) 화면에 아무것도 그리지 않다가
//   글과 [Image #1] 을 한꺼번에 그린다. 경로 글자는 화면에 한 번도 나오지 않는다. 그 침묵 동안 친 Enter 는 그냥 빠진다(요청이 입력창에 남는다).
//   → ① Enter 는 화면이 "이번 붙여넣기에 반응한 뒤" 조용해지면 친다(붙여넣기 전의 출력만 보고 조용하다고 보지 않는다)
//     ② 화면이 끝내 반응하지 않으면 상한(IRIS_FACE_ENTER_NO_ECHO_MAX_MS) 뒤에 친다   ③ 반응은 했는데 계속 움직이면 지금처럼 3초 뒤에 친다
//     ④ 입력창에 요청이 남았는지는 마지막 10글자 또는 첫 줄의 머리 10글자로 본다(경로는 화면에 없으므로 꼬리만으로는 빠진 Enter 를 성공으로 적는다)
//   코드의 글자를 대조하지 않는다 — SessionManager 를 실제로 돌리고, 띄우기(spawn)만 "받은 입력을 CLI 처럼 해석하는 가짜 CLI"로 바꿔 동작을 본다.
//   0) 가짜 CLI 자기 점검(데몬 없이)
//   1) 그림 경로가 든 요청, 1초 침묵   2) 반응한 뒤의 Enter 가 한 번 빠짐   3) 그림만 첨부, Enter 한 번 빠짐   4) 보통 글, 곧바로 반응(대조)
//   5) 화면이 끝내 반응하지 않음(상한을 1.5초로 줄여 자식 프로세스에서 — 상수는 불러올 때 한 번 읽힌다)   6) 반응한 뒤 계속 움직이는 화면
//   7) 코덱스에서도 같다(대조)   8) 반응이 3초보다 늦게 온 경우에도 그 반응이 멎기를 기다린다
// 임시 상태 폴더 · 임시 작업 폴더만 쓴다(끝나면 지운다). 제목 짓기(nameSession)는 실제 CLI 를 부를 수 있어 빈 함수로 막는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn as spawnChild } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PART = process.argv.includes('--part=noecho') ? 'noecho' : 'main'; // noecho = 5번만(반응 없음 상한을 줄인 자식 프로세스)
const NO_ECHO_TEST_MS = 1500; // 5번에서 쓰는 줄인 상한

let pass = 0, fail = 0;
const J = (v) => JSON.stringify(v) ?? String(v); // 값이 없을 때도 글자로 적는다(실패 줄에 본 값이 남게)
const ok = (cond, name, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// 조건이 될 때까지 최대 ms 기다린다(고정 지연 대신 — PC 가 바빠도 코드 문제 없이 깨지지 않게). 돌려주는 값 = 마지막으로 본 값
const until = async (fn, ms = 20000, step = 25) => { const end = Date.now() + ms; let v; for (;;) { try { v = await fn(); } catch { v = undefined; } if (v || Date.now() > end) return v; await sleep(step); } };
const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), '..');
const T0 = Date.now();
// 이 검사 프로세스가 밀린 정도(타이머가 제때 못 돈 가장 긴 시간) — "늦어도 N초 안" 판정에 그만큼 여유를 더한다(PC 가 바쁠 때 코드 문제 없이 깨지지 않게)
let lagMax = 0;
{ let last = Date.now(); const t = setInterval(() => { const now = Date.now(); lagMax = Math.max(lagMax, now - last - 20); last = now; }, 20); t.unref(); }

// ── 가짜 CLI ────────────────────────────────────────────────────────────────
const PASTE_OPEN = '\x1b[200~', PASTE_CLOSE = '\x1b[201~';
const paint = (lines) => '\x1b[2J\x1b[H' + lines.join('\r\n') + '\r\n'; // 화면을 지우고 처음부터 다시 그린다
const IMG_LINE = /\.(png|jpe?g|gif|webp)$/i;
const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧'];
/** 입력창에 보이는 줄들: 그림 경로 줄은 화면에 나오지 않고 맨 앞의 [Image #N] 으로 바뀐다(실측 — 클로드코드. 코덱스 쪽은 같은 모양으로 흉내만 낸 것) */
function shownLines(text) {
  const src = String(text).split('\n');
  const tags = src.filter(l => IMG_LINE.test(l.trim())).map((_, i) => `[Image #${i + 1}]`).join('');
  const rest = src.filter(l => !IMG_LINE.test(l.trim()));
  while (rest.length && !rest[rest.length - 1].trim()) rest.pop();
  if (!rest.length) rest.push('');
  return [tags + rest[0], ...rest.slice(1)];
}
const LOOKS = {
  claude: { glyph: '❯', head: ['✻ Welcome to Claude Code', ''], foot: ['────────────────────────────────────────', '  ? for shortcuts'], working: '✻ Thinking… (esc to interrupt)' },
  codex: { glyph: '›', head: ['>_ OpenAI Codex', ''], foot: ['', '  100% context left'], working: '• Working (0s • esc to interrupt)' },
};

/**
 * node-pty 자리에 끼우는 가짜 CLI. 데몬이 쓰는 것(onData · onExit · write · resize · kill · pid · cols · rows)을 갖추고, 받은 입력과 시각을 모두 적는다.
 *   붙여넣기를 받으면 echoMs 동안 **아무것도 그리지 않다가**(그림을 읽는 중) 입력창 화면을 그린다. 그 전에 온 Enter 는 버린다(early).
 *   입력창을 그린 뒤의 Enter 는 전송으로 받아 작업 중 화면을 그린다. dropAfterEcho = 반응한 뒤의 Enter 도 처음 몇 번은 버린다(dropped).
 *   paint:false = 끝내 아무것도 그리지 않는다(Enter 는 echoMs 뒤부터 받는다)   spinMs = 붙여넣기 뒤 그 간격으로 스피너 글자를 계속 찍는다(전송되면 멈춤)
 */
class FakeCli {
  constructor({ pid = 0, cols = 120, rows = 36, look = 'claude', echoMs = 1000, paint: doPaint = true, dropAfterEcho = 0, spinMs = 0 } = {}) {
    Object.assign(this, { pid, cols, rows, look: LOOKS[look], echoMs, doPaint, dropLeft: dropAfterEcho, spinMs });
    this.pending = ''; this.ready = false; this.spinning = false; this.dead = false;
    this.homeAt = 0; this.echoAt = 0;
    this.pastes = [];  // { at, text }
    this.enters = [];  // { at, fate: 'empty'(빈 입력창) | 'early'(반응 전 — 버림) | 'dropped'(반응 뒤 — 버림) | 'sent'(전송) }
    this.others = [];  // 그 밖의 입력(있으면 안 된다)
    this.submits = []; // 전송된 글
    this.emits = [];   // 화면에 그린 시각
    this.timers = new Set(); this.dataCb = null; this.exitCb = null;
  }
  onData(cb) { this.dataCb = cb; return { dispose() {} }; }
  onExit(cb) { this.exitCb = cb; return { dispose() {} }; }
  resize(cols, rows) { this.cols = cols; this.rows = rows; }
  kill() { this.dead = true; for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  later(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); if (!this.dead) fn(); }, ms); this.timers.add(t); }
  emit(s) { if (this.dead) return; this.emits.push(Date.now()); this.dataCb?.(s); }
  /** 프로세스가 뜬 직후의 화면(띄운 쪽이 onData 를 건 다음에 나오게 조금 뒤에 그린다) */
  begin() { this.later(10, () => { this.homeAt = Date.now(); this.emit(paint([...this.look.head, `${this.look.glyph} `, ...this.look.foot])); }); }
  composerScreen() { const [first, ...more] = shownLines(this.pending); return paint([...this.look.head, `${this.look.glyph} ${first}`, ...more.map(l => (l.trim() ? `  ${l}` : '')), ...this.look.foot]); }
  spin(i = 0) { this.later(this.spinMs, () => { if (!this.spinning) return; this.emit(`\x1b7\x1b[1;1H${SPIN[i % SPIN.length]}\x1b8`); this.spin(i + 1); }); }
  write(d) {
    if (this.dead) return;
    const s = String(d ?? ''); const at = Date.now();
    if (s.startsWith(PASTE_OPEN)) {
      const text = s.slice(PASTE_OPEN.length, s.endsWith(PASTE_CLOSE) ? -PASTE_CLOSE.length : undefined);
      this.pastes.push({ at, text }); this.pending = text; this.ready = false;
      this.later(this.echoMs, () => { this.ready = true; if (this.doPaint) { this.echoAt = Date.now(); this.emit(this.composerScreen()); } });
      if (this.spinMs) { this.spinning = true; this.spin(); }
      return;
    }
    if (s === '\r') {
      let fate;
      if (!this.pending) fate = 'empty';
      else if (!this.ready) fate = 'early'; // 아직 붙여넣기를 소화하는 중 — 진짜 CLI 도 이 Enter 를 버린다
      else if (this.dropLeft > 0) { this.dropLeft--; fate = 'dropped'; }
      else {
        fate = 'sent';
        const [first, ...more] = shownLines(this.pending);
        this.submits.push(this.pending); this.pending = ''; this.spinning = false;
        this.later(5, () => this.emit(paint([`> ${first}`, ...more.map(l => (l.trim() ? `  ${l}` : '')), '', this.look.working])));
      }
      this.enters.push({ at, fate });
      return;
    }
    this.others.push(s);
  }
}
const fates = (f) => f.enters.map(e => `${e.fate}@+${e.at - (f.pastes[0]?.at ?? e.at)}ms`).join(' ') || '없음';
const wrap = (t) => `${PASTE_OPEN}${t}${PASTE_CLOSE}`;

// ── 0) 가짜 CLI 자기 점검(데몬 없이 직접 입력을 넣는다) ───────────────────────────
if (PART === 'main') {
  const text = '이 이미지 무슨 이미지야?\n\n[첨부 파일]\n/tmp/uploads/shot-000.png';
  const a = new FakeCli({ echoMs: 150 }); let outA = ''; a.onData(d => { outA += d; });
  a.write(wrap(text)); a.write('\r');
  ok(a.enters[0]?.fate === 'early' && a.submits.length === 0 && outA === '', '0 자기 점검: 붙여넣기에 반응하기 전에는 아무것도 그리지 않고, 그때 온 Enter 는 버린다', J({ enters: a.enters.map(e => e.fate), 그린글자수: outA.length }));
  await until(() => a.echoAt, 3000);
  ok(a.echoAt > 0 && outA.includes('❯ [Image #1]이 이미지 무슨 이미지야?') && outA.includes('[첨부 파일]') && !outA.includes('shot-000'),
    '0 자기 점검: 반응하면 글과 [Image #1] 을 한꺼번에 그리고 경로 글자는 그리지 않는다', J(outA.slice(0, 200)));
  a.write('\r'); await sleep(30);
  ok(a.enters[1]?.fate === 'sent' && a.submits[0] === text && /esc to interrupt/.test(outA), '0 자기 점검: 반응한 뒤의 Enter 는 전송으로 받아 작업 중 화면을 그린다', J(a.enters.map(e => e.fate)));
  a.kill();
  const b = new FakeCli({ echoMs: 20, dropAfterEcho: 1 }); b.onData(() => {});
  b.write(wrap(text)); await until(() => b.echoAt, 3000); b.write('\r'); b.write('\r');
  ok(b.enters.map(e => e.fate).join(',') === 'dropped,sent' && b.submits.length === 1, '0 자기 점검: "반응한 뒤의 첫 Enter 도 한 번 버린다"를 켜면 두 번째 Enter 에야 전송된다', J(b.enters.map(e => e.fate)));
  b.kill();
  const c = new FakeCli({ echoMs: 20, paint: false }); let outC = ''; c.onData(d => { outC += d; });
  c.write(wrap('안녕')); c.write('\r'); await sleep(80); const quietC = outC === ''; c.write('\r');
  ok(quietC && c.echoAt === 0 && c.enters.map(e => e.fate).join(',') === 'early,sent', '0 자기 점검: 끝내 반응하지 않는 가짜는 아무것도 그리지 않고, 늦은 Enter 는 받는다', J({ 그림: !quietC, enters: c.enters.map(e => e.fate) }));
  c.kill();
}

// ── 데몬의 세션 관리자를 가짜 CLI 에 물린다 ──────────────────────────────────────
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-send-attach-'));
// 불러오기 전에: 상태 폴더 · 두 CLI 의 설정 폴더를 임시 자리로 돌린다(기록 찾기가 3초마다 설정 폴더를 본다 — 진짜 폴더 접촉 0)
for (const [k, d] of [['IRIS_FACE_STATE', 'state-env'], ['CODEX_HOME', 'codex-home'], ['CLAUDE_CONFIG_DIR', 'claude-home']]) { process.env[k] = path.join(tmp, d); fs.mkdirSync(process.env[k]); }
// Enter 상수는 불러올 때 한 번 읽힌다: 바깥에서 물려받은 값은 지우고(기본값으로), 5번을 맡은 자식만 반응 없음 상한을 줄인다
delete process.env.IRIS_FACE_ENTER_QUIET_MS; delete process.env.IRIS_FACE_ENTER_MAX_WAIT_MS;
if (PART === 'noecho') process.env.IRIS_FACE_ENTER_NO_ECHO_MAX_MS = String(NO_ECHO_TEST_MS); else delete process.env.IRIS_FACE_ENTER_NO_ECHO_MAX_MS;

// 가짜 프로세스 번호: 지금 살아 있지 않은 번호만 쓴다(닫기는 살아 있는 번호를 끝내려 든다 — 남의 프로그램에 닿지 않게)
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };
let pidSeed = PART === 'noecho' ? 989999 : 999999;
const deadPid = () => { for (let i = 0; i < 400; i++) { const n = pidSeed; pidSeed -= 2; if (!alive(n)) return n; } return null; };

let SessionManager = null;
try { ({ SessionManager } = await import(pathToFileURL(path.join(ROOT, 'daemon', 'sessions.mjs')).href)); }
catch (e) { ok(false, '모듈 daemon/sessions.mjs 불러오기', String(e && e.message)); }

const IMG = path.join(tmp, 'uploads', 'paste-20261105-101500-000.png'); // 첨부 그림의 절대 경로(파일은 없어도 된다 — 가짜 CLI 는 읽지 않는다)
const IMG_MARK = 'paste-20261105';
const TEXT_IMG = `이 이미지 무슨 이미지야?\n\n[첨부 파일]\n${IMG}`;
const TEXT_IMG_ONLY = `\n\n[첨부 파일]\n${IMG}`;
const TEXT_PLAIN = '오늘 할 일을 세 줄로 정리해 줘.';
const PRE_QUIET_MS = 1500; // 시작 화면을 찍고 이만큼 지나서 보낸다 — 붙여넣기 전의 출력이 오래전이 되게(이 조건에서 옛 버그가 난다)

/** 대화를 하나 만들고(첫 요청문 없이) 시작 화면 뒤 1.5초쯤 지나 send() 한 다음, Enter 확인이 끝날 때까지 지켜보고 닫는다 */
async function scenario(tag, { agent = 'claude', text, fake: fakeOpts = {} }) {
  const dir = path.join(tmp, `state-${tag}`), cwd = path.join(tmp, `work-${tag}`); fs.mkdirSync(dir); fs.mkdirSync(cwd);
  const logs = [], fakes = new Map();
  class TestSM extends SessionManager {
    spawn(cmd, cwd2, cols, rows, id) { // 띄우기를 가짜 CLI 로 바꾼다 — 진짜 CLI · 프로세스 접촉 0
      const pid = deadPid(); if (!pid) throw new Error('살아 있지 않은 프로세스 번호를 고르지 못함');
      const f = new FakeCli({ ...fakeOpts, look: agent, pid, cols, rows });
      fakes.set(id, f); f.begin(); return f;
    }
    nameSession() {} // 제목 짓기는 실제 CLI 를 부를 수 있다
  }
  const out = { tag, text, logs, f: null, threw: '', timedOut: false, buffer: '', sentAt: 0 };
  let sm = null, id = null;
  try {
    sm = new TestSM(dir, { onLog: (m) => logs.push(String(m)), codexHome: process.env.CODEX_HOME });
    id = sm.create({ cwd, agent }).id;
    const f = out.f = fakes.get(id);
    if (!await until(() => f.homeAt, 5000)) throw new Error('가짜 CLI 의 시작 화면이 나오지 않음');
    await sleep(PRE_QUIET_MS);
    out.sentAt = Date.now();
    sm.send(id, text);
    // Enter 확인이 끝났다 = 로그에 enter ok / enter FAILED / "재시도하지 않음" 이 남았다(그 뒤로 send() 는 Enter 를 더 치지 않는다)
    const ended = await until(() => logs.some(m => /enter ok \(|enter FAILED|재시도하지 않음/.test(m)), 25000);
    out.timedOut = !ended;
    out.buffer = sm.buffer(id);
  } catch (e) { out.threw = String(e && e.message); }
  finally {
    try {
      const rec = id && sm?.get(id);
      if (rec && !alive(rec.pid)) sm.close(id);
      else if (rec) { clearTimeout(sm.live.get(id)?.timer); sm.live.delete(id); } // 그사이 그 번호를 누가 받았으면 닫기를 부르지 않는다
    } catch {}
    for (const f of fakes.values()) f.kill();
  }
  return out;
}

// 판정에 쓰는 것들
const enterLogs = (r) => r.logs.filter(m => /\benter\b/.test(m)).map(m => m.replace(/^\S+\s+/, '')); // 앞의 대화 번호를 뗀다
const okWorking = (r) => enterLogs(r).filter(m => /^enter ok \(\d+\) working$/.test(m));
const okPlain = (r) => enterLogs(r).filter(m => /^enter ok \(\d+\)$/.test(m)); // working 없는 성공 = 화면에서 요청을 못 찾아 성공으로 적은 것
const sinceP = (f, e) => (e ? e.at - f.pastes[0].at : null);
/** 시험이 제대로 돌았는가(대화 만들기 · 붙여넣기 한 번 · 글 그대로). 돌았으면 가짜 CLI 를 돌려준다 */
function ran(n, r) {
  const f = r.f;
  if (!f) { ok(false, `${n} 시험 준비: 대화 만들기`, r.threw); return null; }
  ok(!r.threw && !r.timedOut, `${n} 시험 진행: Enter 확인이 끝날 때까지 지켜봤다`, r.threw || `시간 안에 끝나지 않음 — Enter: ${fates(f)} / 로그: ${J(enterLogs(r))}`);
  ok(f.pastes.length === 1 && f.pastes[0].text === r.text && f.others.length === 0, `${n} 요청 글은 괄호 붙여넣기로 한 번, 글자 그대로 들어간다`, J({ 붙여넣기수: f.pastes.length, 같은글: f.pastes[0]?.text === r.text, 그밖의입력: f.others.length }));
  return f.pastes.length ? f : null;
}
/** 그림 경로가 든 요청의 공통 판정: 전송 · 이른 Enter 0 · 거짓 성공 없음 */
function checkAttach(n, r, what) {
  const f = ran(n, r); if (!f) return null;
  ok(!r.buffer.includes(IMG_MARK), `${n} (전제) 경로 글자는 화면에 한 번도 나오지 않는다`, '가짜 CLI 가 경로를 그렸다');
  ok(f.submits.length === 1 && f.submits[0] === r.text, `${n} ${what}: 요청이 실제로 전송된다`, J({ 전송수: f.submits.length, Enter: fates(f) }));
  const first = f.enters[0];
  ok(!!first && f.echoAt > 0 && first.at >= f.echoAt && f.enters.every(e => e.fate !== 'early'),
    `${n} 첫 Enter 는 화면이 붙여넣기에 반응한 뒤에 친다(붙여넣기 전의 출력만 보고 치지 않는다 — 버려진 이른 Enter 0번)`, J({ 반응: f.echoAt ? `+${f.echoAt - f.pastes[0].at}ms` : '없음', Enter: fates(f) }));
  ok(okWorking(r).length === 1 && okPlain(r).length === 0, `${n} 로그는 enter ok (n) working 한 줄이고 거짓 성공(working 없는 enter ok)이 없다`, J(enterLogs(r)));
  return f;
}
/** 반응한 뒤의 Enter 가 한 번 빠진 경우의 판정: 다시 쳐서 전송 */
function checkRetry(n, r, seenBy) {
  const f = r.f; if (!f || !f.pastes.length) return;
  const el = enterLogs(r);
  ok(f.enters.map(e => e.fate).join(',') === 'dropped,sent', `${n} 빠진 Enter 뒤에 한 번 더 쳐서 전송된다(Enter 두 번: 빠짐 → 전송)`, fates(f));
  ok(el.some(m => m.startsWith('enter retry 2')), `${n} ${seenBy} 남은 요청을 알아보고 다시 친다(로그 enter retry 2)`, J(el));
  ok(!el.some(m => m.startsWith('enter ok (1)')) && el.includes('enter ok (2) working'), `${n} 빠진 첫 Enter 를 성공으로 적지 않는다(enter ok (1) 없음 · enter ok (2) working)`, J(el));
}

if (SessionManager && PART === 'noecho') {
  // ── 5) 화면이 끝내 반응하지 않는다(자식 프로세스 — 상한 1.5초) ─────────────────────
  const r = await scenario('e', { text: TEXT_IMG, fake: { paint: false, echoMs: 400 } });
  const f = ran('5', r);
  if (f) {
    const first = f.enters[0], dt = sinceP(f, first);
    const drawn = first ? f.emits.filter(t => t >= f.pastes[0].at && t <= first.at).length : -1;
    ok(drawn === 0, '5 (전제) 붙여넣은 뒤 Enter 를 칠 때까지 화면에 아무것도 나오지 않았다', `그린 횟수 ${drawn}`);
    ok(!!first && dt >= NO_ECHO_TEST_MS - 20, `5 화면이 반응하지 않으면 상한(${NO_ECHO_TEST_MS}ms)이 되기 전에는 Enter 를 치지 않는다`, `첫 Enter = ${first ? `+${dt}ms` : '없음'}`);
    ok(!!first && dt <= NO_ECHO_TEST_MS + 1000 + lagMax && f.submits.length === 1 && f.enters.length === 1, '5 상한이 지나면 Enter 를 한 번 쳐서 전송된다(기본 10초가 아니라 환경 변수로 줄인 상한을 따른다)', J({ Enter: fates(f), 전송수: f.submits.length, 밀림: lagMax }));
    ok(okWorking(r).length === 1 && okPlain(r).length === 0, '5 로그는 enter ok (1) working 이다', J(enterLogs(r)));
  }
}

if (SessionManager && PART === 'main') {
  // 5번은 상한을 줄여야 해서 같은 검사를 자식 프로세스로 한 번 더 돌린다(자기가 띄운 프로세스 하나 — 스스로 끝나고, 30초가 넘으면 그 번호만 끝낸다)
  const child = new Promise((resolve) => {
    let outText = '', errText = '';
    let p; try { p = spawnChild(process.execPath, [SELF, '--part=noecho'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { return resolve({ code: -1, outText, errText: String(e && e.message) }); }
    p.stdout.setEncoding('utf8'); p.stdout.on('data', d => { outText += d; });
    p.stderr.setEncoding('utf8'); p.stderr.on('data', d => { errText += d; });
    const guard = setTimeout(() => { try { p.kill(); } catch {} }, 30000);
    p.on('error', (e) => { clearTimeout(guard); resolve({ code: -1, outText, errText: String(e && e.message) }); });
    p.on('close', (code) => { clearTimeout(guard); resolve({ code, outText, errText }); });
  });
  // 서로 다른 상태 폴더 · 대화라 함께 돌린다(걸리는 시간을 줄인다). 판정은 차례대로 적는다.
  const [r1, r2, r3, r4, r6, r7, r8, c5] = await Promise.all([
    scenario('a', { text: TEXT_IMG, fake: { echoMs: 1000 } }),
    scenario('b', { text: TEXT_IMG, fake: { echoMs: 1000, dropAfterEcho: 1 } }),
    scenario('c', { text: TEXT_IMG_ONLY, fake: { echoMs: 1000, dropAfterEcho: 1 } }),
    scenario('d', { text: TEXT_PLAIN, fake: { echoMs: 30 } }),
    scenario('f', { text: TEXT_IMG, fake: { echoMs: 30, spinMs: 100 } }),
    scenario('g', { agent: 'codex', text: TEXT_IMG, fake: { echoMs: 1000 } }),
    scenario('h', { text: TEXT_IMG, fake: { echoMs: 3300 } }),
    child,
  ]);

  // ── 1) 그림 경로가 든 요청, 1초 침묵 ─────────────────────────────────────────────
  { const f = checkAttach('1', r1, '그림 경로가 든 요청(1초 침묵)'); if (f) ok(f.enters.length === 1 && f.enters[0].fate === 'sent', '1 Enter 한 번에 전송된다(다시 칠 일이 없다)', fates(f)); }

  // ── 2) 반응한 뒤의 Enter 가 한 번 빠진다 ───────────────────────────────────────────
  if (ran('2', r2)) checkRetry('2', r2, '입력창에 남은 첫 줄 머리로');

  // ── 3) 그림만 첨부한 요청(글 없이 [첨부 파일] 로 시작), Enter 한 번 빠짐 ──────────────
  if (ran('3', r3)) {
    ok(r3.buffer.includes('[첨부 파일]') && !r3.buffer.includes(IMG_MARK), '3 (전제) 화면에는 [Image #1] 과 [첨부 파일] 만 보이고 경로는 없다', '');
    checkRetry('3', r3, '[첨부 파일] 로');
  }

  // ── 4) 보통 글, 곧바로 반응(대조: 느려지지 않았다) ──────────────────────────────────
  { const f = ran('4', r4);
    if (f) {
      const dt = sinceP(f, f.enters[0]);
      ok(f.enters.length === 1 && f.enters[0].fate === 'sent' && f.submits[0] === TEXT_PLAIN, '4 보통 글은 Enter 한 번에 전송된다', fates(f));
      ok(dt != null && dt >= 300 && dt <= 1000 + lagMax, '4 그 Enter 는 붙여넣은 지 0.3초~1초 사이다(반응이 멎으면 바로 — 느려지지 않았다)', `+${dt}ms (밀림 ${lagMax}ms)`);
      ok(enterLogs(r4).join('|') === 'enter ok (1) working', '4 로그는 enter ok (1) working 한 줄이다', J(enterLogs(r4)));
    } }

  // ── 5) 화면이 끝내 반응하지 않는다(자식 프로세스의 결과를 옮겨 적는다) ────────────────
  { const lines = c5.outText.split(/\r?\n/).filter(l => /^(PASS|FAIL) /.test(l));
    if (!lines.length) ok(false, '5 시험 진행: 반응 없음 상한을 줄인 자식 검사가 결과를 냈다', `종료 코드 ${c5.code} / ${(c5.errText || c5.outText).trim().slice(-300)}`);
    for (const l of lines) { const isPass = l.startsWith('PASS '); const [name, ...note] = l.slice(5).split(' -> '); ok(isPass, name, note.join(' -> ')); } }

  // ── 6) 반응한 뒤 계속 움직이는 화면(스피너) ────────────────────────────────────────
  { const f = ran('6', r6);
    if (f) {
      const first = f.enters[0], dt = sinceP(f, first);
      const moving = first ? f.emits.filter(t => t > f.pastes[0].at && t < first.at).length : 0;
      ok(moving >= 10, '6 (전제) 붙여넣은 뒤 Enter 를 칠 때까지 화면이 계속 움직였다', `그린 횟수 ${moving}`);
      ok(!!first && dt >= 2500, '6 조용해지지 않으면 2.5초 전에는 Enter 를 치지 않는다', `첫 Enter = ${first ? `+${dt}ms` : '없음'}`);
      ok(!!first && dt <= 4500 + lagMax && f.submits.length === 1 && f.enters.length === 1, '6 조용해지지 않아도 보낸 지 3초쯤에 Enter 를 쳐서 전송된다', J({ Enter: fates(f), 전송수: f.submits.length, 밀림: lagMax }));
      ok(okWorking(r6).length === 1 && okPlain(r6).length === 0, '6 로그는 enter ok (1) working 이다', J(enterLogs(r6)));
    } }

  // ── 7) 코덱스에서도 같다(대조) ─────────────────────────────────────────────────────
  { const f = checkAttach('7', r7, '코덱스 — 그림 경로가 든 요청(1초 침묵)'); if (f) ok(f.enters.length === 1 && f.enters[0].fate === 'sent', '7 Enter 한 번에 전송된다(다시 칠 일이 없다)', fates(f)); }

  // ── 8) 반응이 3초보다 늦게 온다: 그 반응이 멎기를 기다린 뒤에 친다 ─────────────────────
  { const f = checkAttach('8', r8, '반응이 3.3초 뒤에야 오는 요청');
    if (f) {
      const first = f.enters[0];
      ok(f.echoAt > 0 && !!first && first.at >= f.echoAt && f.submits.length === 1, '8 반응이 3초보다 늦게 와도 반응을 본 뒤에 쳐서 전송된다(반응 전에는 치지 않는다)', `반응 뒤 ${f.echoAt && first ? first.at - f.echoAt : '?'}ms / ${fates(f)}`);
    } }
}

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
if (PART === 'main') console.log(`\n걸린 시간 ${((Date.now() - T0) / 1000).toFixed(1)}초`);
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0); // 폴링 · 기록 찾기 타이머가 남아 매달리지 않게
