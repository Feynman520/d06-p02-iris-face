// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 새 대화의 첫 요청문이 터미널에 실제로 들어가는지 검사 — 가짜 pty, 진짜 CLI · 데몬 · 프로세스 접촉 0.
//   지키는 동작(2026-12-15 사고, 클로드코드 2.1.347): 대화 화면에는 요청이 보이는데 터미널에는 들어가지 않았다(로그에 send first 줄이 없음).
//   까닭 = 클로드코드는 입력 칸 위아래에 창 너비를 꽉 채운 구분선을 그리고, 윈도우 가상 터미널은 너비를 꽉 채운 줄 뒤에 줄바꿈을 보내지 않는다.
//   그래서 화면 버퍼에는 입력 칸 줄("> …")이 구분선에서 "이어진 줄"로 표시된다. 같은 날 아침에 더한 "창 너비 때문에 잘린 줄 붙이기"가
//   입력 칸 줄을 구분선 끝에 붙여 버려, 상태 판정이 입력 칸을 찾지 못하고 끝까지 "작업 중"으로 읽었다 → 첫 요청문을 보낼 때가 오지 않았다.
//   → 구분선만 있는 줄은 잘린 낱말이 아니므로 다음 줄과 붙이지 않는다. 진짜로 잘린 낱말 · 경로는 지금처럼 붙인다.
//   코드의 글자를 대조하지 않는다 — SessionManager 를 실제로 돌리고, 띄우기(spawn)만 "받은 입력을 클로드코드처럼 그리는 가짜 CLI"로 바꿔 동작을 본다.
//   0) 가짜 CLI 자기 점검(데몬 없이)   1) 구분선이 창 너비를 꽉 채움(사고의 모양)   2) 구분선이 창보다 짧음(대조)
//   3) 창 너비 때문에 잘린 긴 낱말은 여전히 한 줄로 붙는다(아침에 더한 기능을 잃지 않는다)
// 임시 상태 폴더 · 임시 작업 폴더만 쓴다(끝나면 지운다). 제목 짓기(nameSession)는 실제 CLI 를 부를 수 있어 빈 함수로 막는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

let pass = 0, fail = 0;
const J = (v) => JSON.stringify(v) ?? String(v);
const ok = (cond, name, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// 조건이 될 때까지 최대 ms 기다린다(고정 지연 대신 — PC 가 바빠도 코드 문제 없이 깨지지 않게)
const until = async (fn, ms = 20000, step = 25) => { const end = Date.now() + ms; let v; for (;;) { try { v = await fn(); } catch { v = undefined; } if (v || Date.now() > end) return v; await sleep(step); } };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T0 = Date.now();

// ── 가짜 클로드코드 ────────────────────────────────────────────────────────────
const PASTE_OPEN = '\x1b[200~', PASTE_CLOSE = '\x1b[201~';
const PLACEHOLDER = 'Try "edit <filepath> to…"';
const STATUS = '  ⏵⏵ bypass permissions on (shift+tab to cycle)';

/**
 * node-pty 자리에 끼우는 가짜 클로드코드. 데몬이 쓰는 것(onData · onExit · write · resize · kill · pid · cols · rows)을 갖춘다.
 *   fullWidth = 구분선이 창 너비를 꽉 채운다. 그때는 윈도우 가상 터미널이 하듯 구분선 뒤에 줄바꿈을 보내지 않는다(다음 글자가 저절로 다음 줄로 넘어간다).
 *   붙여넣기 = 입력 칸에 글(여러 줄이면 클로드코드처럼 "[Pasted text …]" 표시) / Enter = 전송(작업 중 화면)
 */
class FakeClaude {
  constructor({ pid = 0, cols = 120, rows = 36, fullWidth = true, statusOf = null } = {}) {
    Object.assign(this, { pid, cols, rows, fullWidth, statusOf });
    this.composer = ''; this.dead = false; this.homeAt = 0;
    this.pastes = [];    // 받은 붙여넣기 글
    this.submits = [];   // Enter 로 전송된 글
    this.others = [];    // 그 밖의 입력(있으면 안 된다)
    this.statusLog = []; // 데몬이 방송한 상태 전환
    this.timers = new Set(); this.dataCb = null; this.exitCb = null;
  }
  onData(cb) { this.dataCb = cb; return { dispose() {} }; }
  onExit(cb) { this.exitCb = cb; return { dispose() {} }; }
  resize(cols, rows) { this.cols = cols; this.rows = rows; }
  kill() { this.dead = true; for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  later(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); if (!this.dead) fn(); }, ms); this.timers.add(t); }
  emit(s) { if (!this.dead) this.dataCb?.(s); }
  /** 구분선 한 줄. 창 너비를 꽉 채우면 줄바꿈 없이 끝난다 */
  rule() { return this.fullWidth ? '─'.repeat(this.cols) : '─'.repeat(Math.max(20, this.cols - 6)) + '\r\n'; }
  shown() { return !this.composer ? PLACEHOLDER : (this.composer.includes('\n') ? `[Pasted text #1 +${this.composer.split('\n').length - 1} lines]` : this.composer); }
  box(text) { return this.rule() + `> ${text}\r\n` + this.rule() + STATUS + '\r\n'; }
  head() { return '\x1b[2J\x1b[H' + [' ▐▛███▜▌   Claude Code v2.1.347', '▝▜█████▛▘  Fable 5.2 with high effort · Claude Ultra', '  ▘▘ ▝▝    ~/work', ''].join('\r\n') + '\r\n'; }
  showHome() { this.homeAt = this.homeAt || Date.now(); this.emit(this.head() + this.box(this.shown())); }
  showWorking(sent) { this.emit(this.head() + `> ${sent.split('\n')[0]}\r\n\r\n✻ Sprouting… (2s · esc to interrupt)\r\n\r\n` + this.box('')); }
  /** 프로세스가 뜬 직후의 화면(띄운 쪽이 onData 를 건 다음에 나오게 조금 뒤에 그린다) */
  begin() { this.later(10, () => this.showHome()); }
  write(d) {
    if (this.dead) return;
    const s = String(d ?? '');
    if (s.startsWith(PASTE_OPEN)) {
      const text = s.slice(PASTE_OPEN.length, s.endsWith(PASTE_CLOSE) ? -PASTE_CLOSE.length : undefined);
      this.pastes.push(text); this.composer += text; this.later(5, () => this.showHome());
      return;
    }
    if (s === '\r' || s === '\n') {
      if (!this.composer) return; // 빈 입력 칸의 Enter 는 아무 일도 없다
      const sent = this.composer; this.composer = ''; this.submits.push(sent);
      this.later(5, () => this.showWorking(sent));
      return;
    }
    this.others.push(s);
  }
}

// ── 0) 가짜 CLI 자기 점검(데몬 없이) ───────────────────────────────────────────
{
  const a = new FakeClaude({ cols: 80, fullWidth: true }); let out = ''; a.onData(d => { out += d; });
  a.showHome();
  const at = out.indexOf('─'.repeat(80));
  ok(at >= 0 && out.slice(at + 80, at + 82) === '> ', '0 자기 점검: 창 너비를 꽉 채운 구분선 뒤에는 줄바꿈 없이 입력 칸 줄이 바로 온다', J(out.slice(at + 78, at + 90)));
  a.write(`${PASTE_OPEN}안녕${PASTE_CLOSE}`); a.write('\r'); await sleep(30);
  ok(a.pastes.join('|') === '안녕' && a.submits.join('|') === '안녕' && /esc to interrupt/.test(out), '0 자기 점검: 붙여넣기 뒤의 Enter 는 전송으로 받아 작업 중 화면을 그린다', J({ pastes: a.pastes, submits: a.submits }));
  a.kill();
  const b = new FakeClaude({ cols: 80, fullWidth: false }); let outB = ''; b.onData(d => { outB += d; });
  b.showHome();
  ok(!outB.includes('─'.repeat(80)) && /─\r\n> /.test(outB), '0 자기 점검: 짧은 구분선 뒤에는 줄바꿈이 온다(대조용)', J(outB.slice(-120)));
  b.kill();
}

// ── 데몬의 세션 관리자를 가짜 CLI 에 물린다 ──────────────────────────────────────
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-first-prompt-'));
// 불러오기 전에: 상태 폴더 · 두 CLI 의 설정 폴더를 임시 자리로 돌린다(기록 찾기가 설정 폴더를 본다 — 진짜 폴더 접촉 0)
for (const [k, d] of [['IRIS_FACE_STATE', 'state-env'], ['CODEX_HOME', 'codex-home'], ['CLAUDE_CONFIG_DIR', 'claude-home']]) { process.env[k] = path.join(tmp, d); fs.mkdirSync(process.env[k]); }

// 가짜 프로세스 번호: 지금 살아 있지 않은 번호만 쓴다(닫기는 살아 있는 번호를 끝내려 든다 — 남의 프로그램에 닿지 않게)
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };
let pidSeed = 979999;
const deadPid = () => { for (let i = 0; i < 400; i++) { const n = pidSeed; pidSeed -= 2; if (!alive(n)) return n; } return null; };

let SessionManager = null;
try { ({ SessionManager } = await import(pathToFileURL(path.join(ROOT, 'daemon', 'sessions.mjs')).href)); }
catch (e) { ok(false, '모듈 daemon/sessions.mjs 불러오기', String(e && e.message)); }

const LONG = 'C:/work/' + 'abcdefghij'.repeat(16) + '/끝.txt'; // 창 너비(120)보다 긴 경로 — 터미널이 두 줄로 자른다

/** 새 클로드 대화 하나를 첫 요청문과 함께 만들고, 전송될 때까지 지켜본 뒤 닫는다 */
async function scenario(tag, fakeOpts) {
  const dir = path.join(tmp, `state-${tag}`), cwd = path.join(tmp, `work-${tag}`); fs.mkdirSync(dir); fs.mkdirSync(cwd);
  const logs = [], fakes = new Map();
  class TestSM extends SessionManager {
    spawn(cmd, cwd2, cols, rows, id) { // 띄우기를 가짜 CLI 로 바꾼다 — 진짜 CLI · 프로세스 접촉 0
      const pid = deadPid(); if (!pid) throw new Error('살아 있지 않은 프로세스 번호를 고르지 못함');
      const f = new FakeClaude({ ...fakeOpts, pid, cols, rows, statusOf: () => this.get(id)?.status });
      fakes.set(id, f); f.begin(); return f;
    }
    nameSession() {} // 제목 짓기는 실제 CLI 를 부를 수 있다
  }
  const marker = `첫-요청-검사-${tag}`;
  const prompt = `이 폴더에 무엇이 있는지 알려 줘. (${marker})`;
  const out = { tag, marker, prompt, logs, f: null, threw: '', timedOut: false, idleScreen: '', joined: '', plain: '' };
  let sm = null, id = null;
  try {
    sm = new TestSM(dir, {
      onLog: (m) => logs.push(String(m)),
      onStatus: (sid, status) => { const f = fakes.get(sid); if (f) f.statusLog.push(status); },
      codexHome: process.env.CODEX_HOME,
    });
    id = sm.create({ cwd, agent: 'claude', prompt }).id;
    const f = out.f = fakes.get(id);
    if (await until(() => f.homeAt, 5000)) { await sleep(60); out.idleScreen = sm.screenText(id, 40, true); }
    const settled = await until(() => f.submits.length > 0, 15000);
    out.timedOut = !settled;
    await sleep(1500); // 전송 뒤에 더 오는 입력(Enter 재시도 · 두 번째 붙여넣기)이 있다면 드러날 틈 — 통과가 이 길이에 기대지는 않는다
    // 3) 창 너비보다 긴 낱말을 한 줄 찍는다(터미널이 잘라 두 줄이 된다)
    f.emit(`\r\n${LONG}\r\n`);
    await until(() => sm.screenText(id, 40, true).includes('끝.txt'), 3000);
    out.joined = sm.screenText(id, 40, true); out.plain = sm.screenText(id, 40);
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

function checkSent(n, r, what) {
  const f = r.f;
  if (!f) { ok(false, `${n} 시험 준비: 클로드 대화 만들기`, r.threw); return; }
  ok(!r.threw, `${n} 시험 진행: 오류 없이 지켜봤다`, r.threw);
  const idleLines = r.idleScreen.split('\n');
  ok(idleLines.some(l => /^\s*>(\s|$)/.test(l)), `${n} ${what}: 화면 글에서 입력 칸 줄("> …")이 줄 머리에 그대로 있다(구분선 끝에 붙지 않는다)`, J(idleLines.slice(-4).map(l => l.slice(0, 12) + '…' + l.slice(-34))));
  ok(f.statusLog.includes('idle'), `${n} ${what}: 빈 입력 칸이 보이면 대기(idle)로 읽는다`, J(f.statusLog));
  ok(f.pastes.length === 1 && f.pastes[0].includes(r.prompt), `${n} ${what}: 첫 요청문이 터미널에 한 번 붙여넣어진다`, J({ 붙여넣기수: f.pastes.length, 상태전환: f.statusLog }));
  ok(f.submits.length === 1 && f.submits[0].includes(r.marker) && !r.timedOut, `${n} ${what}: 붙여넣은 첫 요청이 Enter 로 전송된다`, J({ 전송수: f.submits.length }));
  ok(f.others.length === 0 && !f.statusLog.includes('attention'), `${n} ${what}: 그 밖의 입력을 보내지 않고 확인 필요로 읽지 않는다`, J({ 그밖: f.others.length, 상태전환: f.statusLog }));
  ok(r.logs.filter(m => /send first/.test(m)).length === 1, `${n} ${what}: 로그에 send first 줄이 한 번 남는다`, `${r.logs.filter(m => /send first/.test(m)).length}줄`);
}

if (SessionManager) {
  const [r1, r2] = await Promise.all([scenario('full', { fullWidth: true }), scenario('short', { fullWidth: false })]);

  // ── 1) 구분선이 창 너비를 꽉 채운다(2026-12-15 사고의 모양) ─────────────────────
  checkSent('1', r1, '꽉 찬 구분선');

  // ── 2) 구분선이 창보다 짧다(대조) ─────────────────────────────────────────────
  checkSent('2', r2, '짧은 구분선');

  // ── 3) 창 너비 때문에 잘린 긴 낱말은 여전히 한 줄로 붙는다 ─────────────────────
  for (const [n, r] of [['3a', r1], ['3b', r2]]) {
    if (!r.f) continue;
    ok(r.joined.split('\n').some(l => l.trim() === LONG), `${n} 잘린 줄을 붙여 읽으면 긴 경로가 한 줄이다`, J(r.joined.split('\n').slice(-3).map(l => l.slice(0, 40))));
    ok(!r.plain.split('\n').some(l => l.trim() === LONG), `${n} (전제) 붙이지 않고 읽으면 그 경로는 두 줄로 나뉘어 있다`, '터미널이 줄을 자르지 않았다');
  }
}

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
console.log(`\n걸린 시간 ${((Date.now() - T0) / 1000).toFixed(1)}초`);
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0); // 폴링 · 기록 찾기 타이머가 남아 매달리지 않게
