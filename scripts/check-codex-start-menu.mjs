// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 코덱스 시작 물음("Update available … 1. Update now / 2. Skip / 3. Skip until next version") 검사 — 가짜 pty, 진짜 CLI · 데몬 · 프로세스 접촉 0.
//   지키는 동작(2026-11-09 사고): 코덱스 0.165 부터 이 물음의 안내줄이 "enter continue · esc skip" 이고 커서 줄 "› 1. Update now" 가 입력 프롬프트처럼 보인다.
//   데몬이 그것을 대기로 읽으면 첫 요청문을 물음 위에 붙여넣고 Enter 를 쳐 「1. Update now」가 골라진다(코덱스가 스스로 업데이트하고 끝남 = 방금 만든 대화가 사라짐).
//   → 물음이 보이면 확인 필요(attention)로 읽고, 2(이번만 건너뜀) → Enter 로 한 번만 답한 뒤, 평소 입력 화면이 나온 다음에야 첫 요청문을 넣어야 한다.
//   코드의 글자를 대조하지 않는다 — SessionManager 를 실제로 돌리고, 띄우기(spawn)만 "받은 입력을 코덱스처럼 해석하는 가짜 코덱스"로 바꿔 동작을 본다.
//   0) 가짜 코덱스 자기 점검(데몬 없이): 물음 위의 Enter · 붙여넣기 · 글자를 사고로 기록하는가, 2 → Enter 는 건너뛰기로 읽는가
//   1) 물음이 바로 뜬다(건너뛴 뒤 평소 화면이 늦게 나와 폴링이 물음을 한 번 더 본다)   2) 물음이 없다(대조)   3) 물음이 조금 뒤에 뜬다
// 임시 상태 폴더 · 임시 작업 폴더만 쓴다(끝나면 지운다). 제목 짓기(nameSession)는 실제 CLI 를 부를 수 있어 빈 함수로 막는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

let pass = 0, fail = 0;
const J = (v) => JSON.stringify(v) ?? String(v); // 값이 없을 때도 글자로 적는다(실패 줄에 본 값이 남게)
const ok = (cond, name, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// 조건이 될 때까지 최대 ms 기다린다(고정 지연 대신 — PC 가 바빠도 코드 문제 없이 깨지지 않게). 돌려주는 값 = 마지막으로 본 값
const until = async (fn, ms = 20000, step = 25) => { const end = Date.now() + ms; let v; for (;;) { try { v = await fn(); } catch { v = undefined; } if (v || Date.now() > end) return v; await sleep(step); } };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T0 = Date.now();

// ── 가짜 코덱스 ────────────────────────────────────────────────────────────────
const PASTE_OPEN = '\x1b[200~', PASTE_CLOSE = '\x1b[201~';
const VER = { now: '0.165.0', next: '0.167.0' };
const paint = (lines) => '\x1b[2J\x1b[H' + lines.join('\r\n') + '\r\n'; // 화면을 지우고 처음부터 다시 그린다
const MENU_ITEMS = ['1. Update now (runs `npm install -g @openai/codex`)', '2. Skip', '3. Skip until next version'];
/** 시작 물음(코덱스 0.165 부터의 모양). sel = 커서(›)가 놓인 줄 */
const menuScreen = (sel) => paint([
  '',
  `  ✨ Update available! ${VER.now} -> ${VER.next}`,
  '',
  '  Release notes: https://github.com/openai/codex/releases/latest',
  '',
  ...MENU_ITEMS.map((t, i) => `${sel === i + 1 ? '›' : ' '} ${t}`),
  '',
  '  enter continue · esc skip',
]);
/** 평소 입력 화면. composer = 입력창에 든 글(없으면 빈 입력창의 안내 글) */
const homeScreen = (model, composer) => paint([
  '╭──────────────────────────────────────────────────╮',
  `│ >_ OpenAI Codex (v${VER.now})`,
  `│ model:     ${model}   /model to change`,
  '│ directory: ~/work',
  '╰──────────────────────────────────────────────────╯',
  '',
  '  To get started, describe a task or try one of these commands:',
  '',
  `› ${composer || 'Ask Codex to do anything'}`,
  '',
  `  ${model} · 100% context left`,
]);
const workingScreen = (sent) => paint([`› ${sent}`, '', '• Working (0s • esc to interrupt)']);
// 긴 붙여넣기는 코덱스가 입력창에 글 대신 이 표시를 보인다(안내문의 낱말이 화면 판정에 섞이지 않는다)
const pastedMark = (text) => `[Pasted Content ${text.length} chars]`;

/**
 * node-pty 자리에 끼우는 가짜 코덱스. 데몬이 쓰는 것(onData · onExit · write · resize · kill · pid · cols · rows)을 갖추고,
 * 받은 입력을 진짜 코덱스처럼 해석해 기록한다:
 *   물음이 떠 있는 동안  1~3 · ↑↓ = 커서 옮김 / Enter = 커서 줄 확정(1 이면 「Update now」 = 사고 → 업데이트하고 끝남, 2 · 3 이면 물음을 걷음) / Esc = 건너뜀
 *                        붙여넣기 · 그 밖의 글자 = 물음 위에 요청문을 넣은 것 = 사고
 *   물음이 걷힌 뒤       붙여넣기 = 입력창에 글 / Enter = 전송(작업 중 화면)
 * menu: 'start'(바로 물음) · 'late'(lateMs 뒤 물음) · 'none'(처음부터 평소 화면) · clearMs = 건너뛴 뒤 평소 화면이 나오기까지
 */
class FakeCodex {
  constructor({ pid = 0, cols = 120, rows = 36, model = 'codex-model', menu = 'start', lateMs = 400, clearMs = 5, statusOf = null } = {}) {
    Object.assign(this, { pid, cols, rows, model, menu, lateMs, clearMs, statusOf });
    this.menuUp = false; this.sel = 1; this.composer = ''; this.dead = false; this.exited = false; this.dismissedBy = null;
    this.events = [];    // 받은 입력을 차례대로 { kind, onMenu, status(그때 데몬이 본 상태) }
    this.accidents = []; // 사고 { kind, what }
    this.pastes = [];    // 물음이 걷힌 뒤 받은 붙여넣기 글
    this.submits = [];   // 평소 입력 화면에서 Enter 로 전송된 글
    this.statusLog = []; // 데몬이 방송한 상태 전환 { status, onMenu(그때 물음이 떠 있었나) }
    this.timers = new Set(); this.dataCb = null; this.exitCb = null;
  }
  onData(cb) { this.dataCb = cb; return { dispose() {} }; }
  onExit(cb) { this.exitCb = cb; return { dispose() {} }; }
  resize(cols, rows) { this.cols = cols; this.rows = rows; }
  kill() { this.dead = true; for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  later(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); if (!this.dead) fn(); }, ms); this.timers.add(t); }
  emit(s) { if (!this.dead) this.dataCb?.(s); }
  /** 프로세스가 뜬 직후의 화면(띄운 쪽이 onData 를 건 다음에 나오게 조금 뒤에 그린다) */
  begin() {
    if (this.menu === 'none') this.later(10, () => this.showHome());
    else if (this.menu === 'late') { this.later(10, () => this.emit('\x1b[?2004h\x1b[?25l')); this.later(this.lateMs, () => this.showMenu()); } // 물음 전에는 글자 없는 터미널 준비 신호만
    else this.later(10, () => this.showMenu());
  }
  showMenu() { this.menuUp = true; this.sel = 1; this.emit(menuScreen(this.sel)); }
  showHome() { this.emit(homeScreen(this.model, this.composer ? pastedMark(this.composer) : '')); }
  accident(kind, what) { this.accidents.push({ kind, what }); }
  dismiss(by) { this.menuUp = false; this.dismissedBy = by; this.later(this.clearMs, () => this.showHome()); }
  write(d) {
    if (this.dead) return;
    const s = String(d ?? '');
    const isPaste = s.startsWith(PASTE_OPEN);
    const kind = isPaste ? 'paste' : (s === '\r' || s === '\n') ? 'enter' : /^[1-3]$/.test(s) ? `digit${s}` : s === '\x1b' ? 'esc' : (s === '\x1b[A' || s === '\x1b[B') ? 'arrow' : 'text';
    const onMenu = this.menuUp;
    this.events.push({ kind, onMenu, status: this.statusOf?.() ?? null });
    if (onMenu) {
      if (kind.startsWith('digit') || kind === 'arrow') {
        this.sel = kind === 'arrow' ? Math.min(3, Math.max(1, this.sel + (s === '\x1b[B' ? 1 : -1))) : Number(s);
        this.later(5, () => { if (this.menuUp) this.emit(menuScreen(this.sel)); });
        return;
      }
      if (kind === 'esc') return this.dismiss('esc');
      if (kind === 'enter') {
        if (this.sel !== 1) return this.dismiss(String(this.sel));
        // 2 를 고르지 않은 Enter = 「1. Update now」 확정: 코덱스가 스스로 업데이트를 돌리고 끝난다
        this.accident('update-now', '2 없이 Enter — 「1. Update now」가 골라졌다');
        this.menuUp = false;
        this.emit('\r\nUpdating Codex via `npm install -g @openai/codex`...\r\n');
        this.later(40, () => { this.exited = true; this.kill(); this.exitCb?.({ exitCode: 0, signal: 0 }); });
        return;
      }
      this.accident(isPaste ? 'paste-on-menu' : 'text-on-menu', isPaste ? '물음 위에 붙여넣기가 왔다' : '물음 위에 글자가 왔다'); // 물음은 그대로 떠 있다
      return;
    }
    if (isPaste) {
      const text = s.slice(PASTE_OPEN.length, s.endsWith(PASTE_CLOSE) ? -PASTE_CLOSE.length : undefined);
      this.pastes.push(text); this.composer += text; this.later(5, () => this.showHome());
      return;
    }
    if (kind === 'enter') {
      if (!this.composer) return; // 빈 입력창의 Enter 는 아무 일도 없다
      const sent = this.composer; this.composer = ''; this.submits.push(sent);
      this.later(5, () => this.emit(workingScreen(pastedMark(sent))));
      return;
    }
    if (kind === 'esc' || kind === 'arrow') return;
    this.composer += s; this.later(5, () => this.showHome());
  }
}
const kindsOf = (f) => f.events.map(e => `${e.kind}${e.onMenu ? '@물음' : ''}`).join(' ');

// ── 0) 가짜 코덱스 자기 점검(데몬 없이 직접 입력을 넣는다) ─────────────────────────
{
  const a = new FakeCodex(); a.showMenu(); a.write('\r');
  ok(a.accidents.length === 1 && a.accidents[0].kind === 'update-now' && a.dismissedBy === null && a.submits.length === 0,
    '0 자기 점검: 물음 위에 Enter 만 보내면 「Update now」 사고로 기록된다', J(a.accidents));
  a.kill();
  const b = new FakeCodex(); b.showMenu(); b.write(`${PASTE_OPEN}안녕${PASTE_CLOSE}`); b.write('안녕');
  ok(b.accidents.map(x => x.kind).join(',') === 'paste-on-menu,text-on-menu' && b.pastes.length === 0 && b.menuUp === true,
    '0 자기 점검: 물음 위의 붙여넣기 · 글자도 사고로 기록된다(평소 입력으로 세지 않는다)', J(b.accidents));
  b.kill();
  const c = new FakeCodex(); c.showMenu(); c.write('2'); c.write('\r'); c.write(`${PASTE_OPEN}안녕${PASTE_CLOSE}`); c.write('\r');
  ok(c.accidents.length === 0 && c.dismissedBy === '2' && c.menuUp === false && c.pastes.join('|') === '안녕' && c.submits.join('|') === '안녕',
    '0 자기 점검: 2 → Enter 는 건너뛰기로 읽고, 그 뒤의 붙여넣기 · Enter 는 평소 입력(전송)으로 기록된다', J({ accidents: c.accidents, by: c.dismissedBy, pastes: c.pastes, submits: c.submits }));
  c.kill();
}

// ── 데몬의 세션 관리자를 가짜 코덱스에 물린다 ──────────────────────────────────────
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-codex-menu-'));
// 불러오기 전에: 상태 폴더 · 코덱스 설정 폴더를 임시 자리로 돌린다(코덱스 기록 찾기가 3초마다 설정 폴더를 본다 — 진짜 폴더 접촉 0)
process.env.IRIS_FACE_STATE = path.join(tmp, 'state-env'); fs.mkdirSync(process.env.IRIS_FACE_STATE);
process.env.CODEX_HOME = path.join(tmp, 'codex-home'); fs.mkdirSync(process.env.CODEX_HOME);

// 가짜 프로세스 번호: 지금 살아 있지 않은 번호만 쓴다(닫기는 살아 있는 번호를 끝내려 든다 — 남의 프로그램에 닿지 않게)
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };
let pidSeed = 999999;
const deadPid = () => { for (let i = 0; i < 400; i++) { const n = pidSeed; pidSeed -= 2; if (!alive(n)) return n; } return null; };

let SessionManager = null;
try { ({ SessionManager } = await import(pathToFileURL(path.join(ROOT, 'daemon', 'sessions.mjs')).href)); }
catch (e) { ok(false, '모듈 daemon/sessions.mjs 불러오기', String(e && e.message)); }

/** 새 코덱스 대화 하나를 첫 요청문과 함께 만들고, 전송되거나 사고가 날 때까지 지켜본 뒤 닫는다 */
async function scenario(tag, fakeOpts) {
  const dir = path.join(tmp, `state-${tag}`), cwd = path.join(tmp, `work-${tag}`); fs.mkdirSync(dir); fs.mkdirSync(cwd);
  const logs = [], fakes = new Map();
  class TestSM extends SessionManager {
    spawn(cmd, cwd2, cols, rows, id) { // 띄우기를 가짜 코덱스로 바꾼다 — 진짜 CLI · 프로세스 접촉 0
      const pid = deadPid(); if (!pid) throw new Error('살아 있지 않은 프로세스 번호를 고르지 못함');
      const mi = cmd.args.indexOf('-m');
      const f = new FakeCodex({ ...fakeOpts, pid, cols, rows, model: mi >= 0 ? cmd.args[mi + 1] : 'codex-model', statusOf: () => this.get(id)?.status });
      fakes.set(id, f); f.begin(); return f;
    }
    nameSession() {} // 제목 짓기는 실제 CLI 를 부를 수 있다
  }
  const marker = `시작-물음-검사-${tag}`;
  const prompt = `이 폴더에 무엇이 있는지 알려 줘.\n(${marker})`;
  const out = { tag, marker, prompt, logs, f: null, threw: '', timedOut: false };
  let sm = null, id = null;
  try {
    sm = new TestSM(dir, {
      onLog: (m) => logs.push(String(m)),
      onStatus: (sid, status) => { const f = fakes.get(sid); if (f) f.statusLog.push({ status, onMenu: f.menuUp }); },
      codexHome: process.env.CODEX_HOME,
    });
    id = sm.create({ cwd, agent: 'codex', prompt }).id;
    const f = out.f = fakes.get(id);
    const settled = await until(() => f.submits.length > 0 || f.accidents.length > 0 || f.exited, 20000);
    out.timedOut = !settled;
    await sleep(1500); // 전송 뒤에 더 오는 입력(Enter 재시도 · 2 를 또 보냄)이 있다면 드러날 틈 — 통과가 이 길이에 기대지는 않는다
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

/** 물음이 뜬 경우의 판정 */
function checkMenu(n, r) {
  const f = r.f;
  if (!f) { ok(false, `${n} 시험 준비: 코덱스 대화 만들기`, r.threw); return; }
  ok(!r.threw && !r.timedOut, `${n} 시험 진행: 첫 요청이 전송되거나 사고가 날 때까지 지켜봤다`, r.threw || `시간 안에 끝나지 않음 — 받은 입력: ${kindsOf(f) || '없음'}`);
  const ev = f.events;
  const i2 = ev.findIndex(e => e.kind === 'digit2' && e.onMenu);
  const iEnter = ev.findIndex(e => e.kind === 'enter' && e.onMenu);
  const iPaste = ev.findIndex(e => e.kind === 'paste');
  ok(i2 >= 0, `${n} 물음이 뜨면 데몬이 2(이번만 건너뜀)를 보낸다`, kindsOf(f) || '받은 입력 없음');
  ok(i2 >= 0 && iEnter > i2 && f.dismissedBy === '2', `${n} 그 뒤 Enter 를 보내 물음이 걷힌다(2 가 먼저)`, J({ 입력: kindsOf(f), 걷힌길: f.dismissedBy }));
  ok(f.accidents.length === 0, `${n} 물음 위에서 「Update now」를 고르는 일이 없다(2 없는 Enter · 물음 위 붙여넣기 · 글자 0)`, J(f.accidents));
  ok(ev.filter(e => e.kind === 'digit2').length === 1, `${n} 2 는 한 번만 보낸다`, kindsOf(f));
  const seen = f.statusLog.filter(e => e.onMenu).map(e => e.status);
  ok(seen.includes('attention') && !seen.includes('idle') && ev[i2]?.status === 'attention',
    `${n} 물음이 떠 있는 동안 상태는 확인 필요(attention)다 — 대기(idle)로 읽지 않는다`, J({ 물음중전환: seen, '2를받을때': ev[i2]?.status ?? null }));
  ok(f.pastes.length === 1 && f.pastes[0].includes(r.prompt) && iPaste > iEnter && iEnter >= 0,
    `${n} 첫 요청문은 물음이 걷힌 뒤에 한 번 붙여넣는다(요청문 글자가 들어 있음)`, J({ 붙여넣기수: f.pastes.length, 요청문포함: !!f.pastes[0]?.includes(r.prompt), 입력: kindsOf(f) }));
  ok(f.submits.length === 1 && f.submits[0].includes(r.marker), `${n} 붙여넣은 첫 요청이 Enter 로 전송된다`, J({ 전송수: f.submits.length }));
  const said = r.logs.filter(m => m.includes('codex update prompt'));
  ok(said.length === 1, `${n} 로그에 codex update prompt 줄이 한 번 남는다`, `${said.length}줄`);
}

if (SessionManager) {
  // 서로 다른 상태 폴더 · 대화라 함께 돌린다(걸리는 시간을 줄인다). 판정은 차례대로 적는다.
  const [r1, r2, r3] = await Promise.all([
    scenario('a', { menu: 'start', clearMs: 900 }), // 건너뛴 뒤 평소 화면이 0.9초 늦게 나온다 — 그사이 폴링이 물음을 한 번 더 본다(2 를 또 보내면 안 된다)
    scenario('b', { menu: 'none' }),
    scenario('c', { menu: 'late', lateMs: 400 }),
  ]);

  // ── 1) 물음이 바로 뜬다 ───────────────────────────────────────────────────────
  checkMenu('1', r1);

  // ── 2) 물음이 없다(대조: 업데이트 물음 처리가 평소 시작을 망치지 않는다) ─────────────
  if (!r2.f) ok(false, '2 시험 준비: 코덱스 대화 만들기', r2.threw);
  else {
    const f = r2.f;
    ok(!r2.threw && !r2.timedOut, '2 시험 진행: 첫 요청이 전송될 때까지 지켜봤다', r2.threw || `시간 안에 끝나지 않음 — 받은 입력: ${kindsOf(f) || '없음'}`);
    ok(!f.events.some(e => e.kind === 'digit2') && !r2.logs.some(m => m.includes('codex update prompt')), '2 물음이 없으면 2 를 보내지 않는다(로그에도 물음 처리 줄이 없다)', kindsOf(f));
    ok(f.events[0]?.kind === 'paste' && f.pastes.length === 1 && f.pastes[0].includes(r2.prompt), '2 첫 요청문이 그대로 한 번 붙여넣어진다(그 앞에 다른 입력 없음)', J({ 붙여넣기수: f.pastes.length, 입력: kindsOf(f) }));
    ok(f.submits.length === 1 && f.submits[0].includes(r2.marker), '2 붙여넣은 첫 요청이 Enter 로 전송된다', J({ 전송수: f.submits.length }));
    ok(!f.statusLog.some(e => e.status === 'attention') && f.statusLog.some(e => e.status === 'idle'), '2 평소 시작은 확인 필요로 읽지 않는다(대기를 거쳐 전송)', J(f.statusLog.map(e => e.status)));
  }

  // ── 3) 물음이 조금 뒤에 뜬다 ────────────────────────────────────────────────────
  checkMenu('3', r3);
}

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
console.log(`\n걸린 시간 ${((Date.now() - T0) / 1000).toFixed(1)}초`);
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0); // 폴링 · 기록 찾기 타이머가 남아 매달리지 않게
