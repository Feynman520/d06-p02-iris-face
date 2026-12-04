// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 터미널 연결 끊김(2026-12-03 현장 신고 — 윈도우 10 에서 코덱스 대화가 "좀 있다가" 「종료됨」이 되는데 프로그램은 살아 있었다)의 재현 검사.
//   node-pty 는 출력 통로가 닫히면 프로그램이 끝났는지와 상관없이 exit 를 내고 그때 종료 코드는 비어 있다. 옛 코드는 그것을 곧바로 「종료됨」으로 적었다.
//   1) 호스트 고르기(daemon/pty-host.mjs): 윈도우 10 + 코덱스 + 두 파일이 있을 때만 새 호스트, 그 밖은 전부 기본 호스트 · 손잡이 · 터미널 자동 답 가려내기
//   2) openPty: 새 호스트로 열지 못하면 같은 자리에서 기본 호스트로 · 기본 호스트의 대화에는 새 선택 항목이 붙지 않는다
//   3) 새 호스트의 대화만: 프로그램의 질문에 데몬이 한 번 답하고, 화면이 보낸 같은 답은 버린다(기본 호스트의 대화는 한 글자도 그대로)
//   4) 끊김: 종료 코드 없는 exit + 살아 있는 프로그램 → 그 PID 만 끝내고 같은 카드에서 이어 연다(요청을 다시 보내지 않는다)
//      · 종료 코드가 있는 exit / 종료 코드는 없지만 이미 끝난 프로그램 = 지금까지처럼 「종료됨」
//      · 잇달아 끊김 · 설정이 꺼짐 · 이어 열 대화 없음 · 프로그램이 안 끝남 · PID 를 남이 이어받음 · 그사이 사용자가 닫음
//   5) 실제 가상 터미널(이 PC 에 새 호스트 파일이 있을 때): 새 호스트가 뜨고, 질문이 터미널로 넘어오며, 데몬의 답이 프로그램에 닿는다
//   6) 소스: 데몬은 node-pty 의 kill() 을 부르지 않는다(같은 터미널에 두 번 부르면 프로세스가 죽는 버그 — PID 로만 끝낸다)
// 실제 CLI · 실제 데몬 · 설정 접촉 0. 띄우는 프로세스는 이 검사의 자식(node)뿐이고 끝에 PID 로 치운다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.env.IRIS_FACE_DROP_GRACE_MS = '200';
process.env.IRIS_FACE_DROP_KILL_WAIT_MS = '2000';
delete process.env.IRIS_FACE_PTY_HOST; delete process.env.IRIS_FACE_AUTO_RESUME; // 이 검사를 돌리는 셸의 값에 기대지 않는다
const { SessionManager, DROP_RESUME_MAX, DROP_REASONS, DROP_HOLD_MSG, sameProgram, dropTargets, dropSweep } = await import('../daemon/sessions.mjs');
const { ptyHostFor, bundledHostFiles, isTerminalReply, winBuild, PTY_HOST_ENV } = await import('../daemon/pty-host.mjs');
const { pidAlive, taskkillTree, sleep, readTable, killExact } = await import('../daemon/proctree.mjs');

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}`); } };
const ESC = String.fromCharCode(27), BEL = String.fromCharCode(7);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// ── 1) 호스트 고르기 ─────────────────────────────────────────────────────────────
{
  const yes = () => ({ ok: true }), no = () => ({ ok: false });
  const pick = (o) => ptyHostFor({ platform: 'win32', env: {}, files: yes, ...o });
  ok(winBuild('10.0.19045') === 19045 && winBuild('10.0.26200') === 26200 && winBuild('') === 0 && winBuild('weird') === 0, 'winBuild: 빌드 번호 읽기 · 모르면 0');
  ok(pick({ agent: 'codex', release: '10.0.19045' }).host === 'bundled' && pick({ agent: 'codex', release: '10.0.19045' }).why === 'win10-codex', '윈도우 10 + 코덱스 + 파일 있음 → 새 호스트');
  ok(pick({ agent: 'codex', release: '10.0.22000' }).host === 'system' && pick({ agent: 'codex', release: '10.0.26200' }).host === 'system', '윈도우 11 의 코덱스 → 기본 호스트(그대로)');
  ok(pick({ agent: 'claude', release: '10.0.19045' }).host === 'system' && pick({ agent: 'antigravity', release: '10.0.19045' }).host === 'system', '윈도우 10 의 클로드 · 다른 에이전트 → 기본 호스트(그대로)');
  ok(pick({ agent: 'codex', release: '10.0.19045', files: no }).host === 'system' && pick({ agent: 'codex', release: '10.0.19045', files: no }).why === 'files-missing', '파일이 없으면 → 기본 호스트');
  ok(pick({ agent: 'codex', release: '10.0.19045', files: () => { throw new Error('x'); } }).host === 'system', '파일 확인이 던져도 → 기본 호스트');
  ok(pick({ agent: 'codex', release: 'weird' }).host === 'system', '윈도우 판을 모르면 → 기본 호스트');
  ok(ptyHostFor({ platform: 'linux', agent: 'codex', release: '10.0.19045', env: {}, files: yes }).host === 'system', '윈도우가 아니면 → 기본 호스트');
  ok(pick({ agent: 'codex', release: '10.0.19045', env: { [PTY_HOST_ENV]: 'system' } }).host === 'system', '손잡이 system → 윈도우 10 코덱스도 기본 호스트');
  ok(pick({ agent: 'codex', release: '10.0.26200', env: { [PTY_HOST_ENV]: 'bundled' } }).host === 'bundled', '손잡이 bundled → 윈도우 11 코덱스도 새 호스트(시험용)');
  ok(pick({ agent: 'claude', release: '10.0.19045', env: { [PTY_HOST_ENV]: 'bundled' } }).host === 'system', '손잡이 bundled 여도 클로드는 기본 호스트');
  ok(pick({ agent: 'codex', release: '10.0.26200', env: { [PTY_HOST_ENV]: 'bundled' }, files: no }).host === 'system', '손잡이 bundled 여도 파일이 없으면 기본 호스트');
  // 파일 자리: 로더가 처음 찾는 자리의 것만 본다
  const has = (set) => (p) => set.some((s) => p.replace(/\\/g, '/').endsWith(s));
  ok(bundledHostFiles('X', { platform: 'win32', arch: 'x64', exists: has(['build/Release/conpty.node', 'build/Release/conpty/conpty.dll', 'build/Release/conpty/OpenConsole.exe']) }).ok === true, '파일 자리: build/Release 에 셋 다 → 있음');
  ok(bundledHostFiles('X', { platform: 'win32', arch: 'x64', exists: has(['prebuilds/win32-x64/conpty.node', 'prebuilds/win32-x64/conpty/conpty.dll', 'prebuilds/win32-x64/conpty/OpenConsole.exe']) }).ok === true, '파일 자리: prebuilds(설치본의 꼴)에 셋 다 → 있음');
  ok(bundledHostFiles('X', { platform: 'win32', arch: 'x64', exists: has(['build/Release/conpty.node', 'prebuilds/win32-x64/conpty/conpty.dll', 'prebuilds/win32-x64/conpty/OpenConsole.exe']) }).ok === false, '파일 자리: 로더가 쓰는 자리(build/Release)에 없으면 다른 자리에 있어도 없음');
  ok(bundledHostFiles('X', { platform: 'win32', arch: 'x64', exists: () => false }).ok === false, '파일 자리: 아무것도 없으면 없음');
  // 로더는 앞 자리의 것을 불러오지 못하면 다음 자리의 것을 쓴다 → conpty.node 가 있는 자리는 모두 갖춰야 "있음"
  const full = (d) => [`${d}/conpty.node`, `${d}/conpty/conpty.dll`, `${d}/conpty/OpenConsole.exe`];
  ok(bundledHostFiles('X', { platform: 'win32', arch: 'x64', exists: has([...full('build/Release'), 'prebuilds/win32-x64/conpty.node']) }).ok === false, '파일 자리: 뒤 자리(prebuilds)에 conpty.node 만 있고 호스트가 없으면 없음(로더가 그쪽을 쓸 수 있다)');
  ok(bundledHostFiles('X', { platform: 'win32', arch: 'x64', exists: has([...full('build/Release'), ...full('prebuilds/win32-x64')]) }).ok === true, '파일 자리: 두 자리 모두 갖췄으면 있음');
  // 터미널이 스스로 내는 답
  const replies = [`${ESC}[?1;2c`, `${ESC}[?61;6;7;21;22;23;24;28;32;42c`, `${ESC}[>0;276;0c`, `${ESC}[12;40R`, `${ESC}[?2026;2$y`, `${ESC}[0n`, `${ESC}]10;rgb:ffff/ffff/ffff${ESC}\\`, `${ESC}]11;rgb:0000/0000/0000${BEL}`, `${ESC}P>|xterm.js(5.5.0)${ESC}\\`];
  ok(replies.every(isTerminalReply), `자동 답 ${replies.length}가지를 알아본다`);
  const keys = ['a', '\r', ESC, `${ESC}[A`, `${ESC}[B`, `${ESC}OP`, `${ESC}[15~`, `${ESC}[I`, `${ESC}[O`, `${ESC}[200~안녕${ESC}[201~`, '2', `${ESC}[?1;2c` + 'x', 'x' + `${ESC}[?1;2c`, `${ESC}[Z`, `${ESC}[1;5C`, '', null];
  ok(keys.every((k) => !isTerminalReply(k)), `사람이 친 키 · 붙여넣기 ${keys.length}가지는 자동 답이 아니다`);
  // 조합 키 + F3 은 커서 자리 답과 글자가 같다(ESC [ 1 ; 5 R) → 키로 본다. 데몬이 방금 커서 자리 답을 했을 때만 답으로 본다
  const f3 = [`${ESC}[1;2R`, `${ESC}[1;5R`, `${ESC}[1;6R`, `${ESC}[1;8R`, `${ESC}[1;16R`];
  ok(f3.every((k) => !isTerminalReply(k, { typed: true })), `조합 키 + F3 ${f3.length}가지: 화면이 "친 키"라고 표시했으면 자동 답이 아니다`);
  ok(f3.every((k) => isTerminalReply(k)) && isTerminalReply(`${ESC}[2;5R`, { typed: true }) === true && isTerminalReply(`${ESC}[?1;2c`, { typed: true }) === true, '같은 꼴이라도 표시가 없으면 답(터미널이 스스로 낸 것) · 키일 수 없는 꼴은 표시와 상관없이 답');
}

// ── 가짜 터미널 ─────────────────────────────────────────────────────────────────
class FakePty {
  constructor(pid, opts = {}) { this.pid = pid; this.cols = opts.cols || 120; this.rows = opts.rows || 36; this.opts = opts; this.written = []; this.dataCb = null; this.exitCb = null; }
  onData(cb) { this.dataCb = cb; } onExit(cb) { this.exitCb = cb; }
  write(d) { this.written.push(d); } resize() {} kill() { FakePty.killCalls++; }
  emit(d) { this.dataCb?.(d); } exit(e) { this.exitCb?.(e); }
}
FakePty.killCalls = 0;
const mineKids = new Set();
/** 살아 있는 내 자식(node) 하나 — "프로그램은 살아 있다"를 진짜 PID 로 만든다 */
function liveChild() { const c = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true }); mineKids.add(c.pid); return c.pid; }
const DEAD = 999999;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-ptydrop-'));
const cwd = process.cwd();
const card = (id, agent, extra = {}) => ({ id, cwd, agent, model: agent === 'codex' ? 'terra' : 'fable', effort: 'medium', status: 'exited', pid: DEAD, sessionId: `${id.padEnd(8, '0').slice(0, 8)}-1111-4111-8111-111111111111`, title: `${id} 카드`, ...extra });
const CARDS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9', 'd1', 'd2', 'd3'];
fs.writeFileSync(path.join(dir, 'sessions.json'), JSON.stringify(CARDS.map((id) => card(id, id === 'a2' ? 'claude' : 'codex')), null, 2), 'utf8');

class TestSM extends SessionManager {
  constructor(...a) { super(...a); this.spawned = []; this.killed = []; this.nextPid = () => DEAD; this.nextHost = 'system'; this.tableFn = null; }
  spawn(cmd, cwd2, cols, rows, id) { const p = new FakePty(this.nextPid(), { cols, rows }); if (this.nextHost === 'bundled') p.irisHost = 'bundled'; this.spawned.push({ cmd, pty: p, pidSeen: this.sessions.get(id)?.pid }); return p; }
  // 끝내기(가짜 표의 시작 시각은 진짜가 아니므로 여기서는 내 자식을 그냥 끝낸다 — 진짜 killExact 는 5절에서 실제 표로 본다)
  //   killOnly = 실제로 끝낼 PID 들(null = 전부). 여기 없는 것은 "끝내지 못함"을 흉내 낸다.
  async killExact(list) { const m = new Map(); for (const p of list) { this.killed.push(p.pid); if (!this.killOnly || this.killOnly.has(p.pid)) { taskkillTree(p.pid); m.set(p.pid, 'killed'); } else m.set(p.pid, 'error'); } return m; }
  killTree(pid) { this.treeKills = (this.treeKills || 0) + 1; super.killTree(pid); } // 끊김 처리는 이 길(번호만 보고 가계도 끝내기)을 쓰지 않는다
  procTable() { this.tableReads = (this.tableReads || 0) + 1; return Promise.resolve(this.tableFn ? this.tableFn() : null); }
  save() { if (this.failSave > 0) { this.failSave--; throw new Error('ENOSPC: no space left on device'); } return super.save(); }
}
/** 손 재개 = 데몬 창구(server.mjs)와 같은 차례: 남은 프로그램 확인 · 정리(releaseDropHold)를 기다린 뒤 resume */
const handResume = async (s, id) => { await s.releaseDropHold(id); return s.resume(id, { prompt: '' }); };
const tryHand = async (s, id) => { try { await handResume(s, id); return null; } catch (e) { return e; } };
const logs = [], drops = [];
let autoOn = true;
const sm = new TestSM(dir, { onLog: (m) => logs.push(m), codexHome: dir, alignCodex: () => null, onDrop: (id, info) => drops.push({ id, ...info }), autoResume: () => autoOn });
/** 죽은 카드를 가짜 터미널로 살린다(실제 CLI 접촉 0). 돌려주는 값 = 그 가짜 터미널 */
function open(id, { pid = DEAD, host = 'system' } = {}) { sm.nextPid = () => pid; sm.nextHost = host; sm.resume(id, { prompt: '' }); sm.nextPid = () => DEAD; sm.nextHost = 'system'; return sm.live.get(id).pty; }
const settle = async (id) => { for (let i = 0; i < 100 && sm.dropWork.has(id); i++) await sleep(50); await sleep(20); };
/** 프로세스 표(가짜): 내 자식들을 이 검사의 자식으로 */
// 시작 시각의 처음 값 = 이 검사가 시작한 때(= 어느 카드가 PID 를 받은 때보다도 먼저 — "카드가 받은 바로 그 프로그램"의 조건)
const BORN = Date.now() - 1000;
const tableOf = (rows) => new Map(rows.map((r) => [r.pid, { ppid: process.pid, name: 'node.exe', start: BORN, ...r }]));

// ── 2) openPty ──────────────────────────────────────────────────────────────────
{
  const calls = []; const cmd = { file: 'x.exe', args: ['a'] };
  class HostSM extends SessionManager { load() {} ptySpawn(file, args, opts) { calls.push(opts); if (this.failDll && opts.useConptyDll) throw new Error('conpty.dll not loadable'); return new FakePty(DEAD, opts); } }
  const hlogs = [];
  const h1 = new HostSM(dir, { onLog: (m) => hlogs.push(m), ptyHost: () => ({ host: 'system', why: 'agent', build: 19045 }) });
  const p1 = h1.openPty(cmd, 'claude', { cols: 100, rows: 30, cwd, env: {} }, 's1');
  ok(calls.length === 1 && !('useConptyDll' in calls[0]) && calls[0].useConpty === true && calls[0].cols === 100 && p1.irisHost === undefined, '기본 호스트: 선택 항목이 지금까지와 같다(useConptyDll 없음)');
  const h2 = new HostSM(dir, { onLog: (m) => hlogs.push(m), ptyHost: () => ({ host: 'bundled', why: 'win10-codex', build: 19045 }) });
  calls.length = 0; const p2 = h2.openPty(cmd, 'codex', { cols: 100, rows: 30, cwd, env: {} }, 's2');
  ok(calls.length === 1 && calls[0].useConptyDll === true && p2.irisHost === 'bundled' && hlogs.some((m) => /host=bundled \(win10-codex, win 19045\)/.test(m)), '새 호스트: useConptyDll 로 열고 기록에 남긴다');
  h2.failDll = true; calls.length = 0; const p3 = h2.openPty(cmd, 'codex', { cols: 100, rows: 30, cwd, env: {} }, 's3');
  ok(calls.length === 2 && calls[0].useConptyDll === true && !('useConptyDll' in calls[1]) && p3.irisHost === undefined && hlogs.some((m) => /bundled host failed → system host/.test(m)), '새 호스트로 못 열면 같은 자리에서 기본 호스트로 연다');
  const h3 = new HostSM(dir, { ptyHost: () => { throw new Error('boom'); } });
  calls.length = 0; h3.openPty(cmd, 'codex', { cols: 80, rows: 24, cwd, env: {} });
  ok(calls.length === 1 && !('useConptyDll' in calls[0]), '호스트 판정이 던져도 기본 호스트로 연다');
}

// ── 3) 새 호스트의 대화만: 질문에 한 번 답하고, 화면이 보낸 답은 버린다 ──────────────
{
  const sysPty = open('a1', { host: 'system' }); const bunPty = open('b1', { host: 'bundled' });
  ok(sm.live.get('a1').host === 'system' && sm.live.get('b1').host === 'bundled', '대화마다 호스트를 적어 둔다');
  sysPty.emit(`${ESC}[c`); bunPty.emit(`${ESC}[c`); await sleep(60);
  ok(sysPty.written.length === 0, '기본 호스트의 대화: 질문이 와도 데몬은 답하지 않는다(지금까지와 같다)');
  ok(bunPty.written.length === 1 && /^\x1b\[\?[0-9;]*c$/.test(bunPty.written[0]), '새 호스트의 대화: 장치 확인 질문에 데몬이 한 번 답한다');
  const reply = `${ESC}[?1;2c`;
  sm.write('a1', reply); sm.write('b1', reply); sm.write('b1', reply);
  ok(sysPty.written.length === 1 && sysPty.written[0] === reply, '기본 호스트의 대화: 화면이 보낸 것은 무엇이든 그대로 전한다');
  ok(bunPty.written.length === 1 && logs.filter((m) => /auto-reply from the page skipped/.test(m)).length === 1, '새 호스트의 대화: 화면이 보낸 자동 답은 버린다(기록은 한 번만)');
  sm.write('b1', 'y'); sm.write('b1', `${ESC}[B`); sm.write('b1', '\r');
  ok(bunPty.written.slice(1).join('|') === `y|${ESC}[B|\r` && sm.live.get('b1').worked === true, '새 호스트의 대화: 사람이 친 키는 그대로 전한다');
  // Ctrl+F3(ESC [ 1 ; 5 R)은 커서 자리 답과 글자가 같다 — 화면이 "친 키"라고 표시해 보냈으면 키로 전하고, 표시가 없으면(터미널이 스스로 낸 답) 버린다
  const ctrlF3 = `${ESC}[1;5R`; let n0 = bunPty.written.length;
  sm.write('b1', ctrlF3, { typed: true });
  ok(bunPty.written.length === n0 + 1 && bunPty.written.at(-1) === ctrlF3, '새 호스트의 대화: 사람이 친 Ctrl+F3 은 키로 전한다(자동 답으로 버리지 않는다)');
  bunPty.emit(`${ESC}[6n`); await sleep(60); n0 = bunPty.written.length;
  ok(/^\x1b\[[0-9]+;[0-9]+R$/.test(bunPty.written.at(-1) || ''), '새 호스트의 대화: 커서 자리 질문에 데몬이 답한다');
  sm.write('b1', ctrlF3);
  ok(bunPty.written.length === n0, '새 호스트의 대화: 표시 없이 온 같은 꼴(다시 그린 옛 질문에 대한 답 포함)은 버린다');
  sm.write('b1', ctrlF3, { typed: true });
  ok(bunPty.written.length === n0 + 1, '새 호스트의 대화: 데몬이 방금 커서 자리 답을 했어도 사람이 친 키는 전한다');
  const s0 = sysPty.written.length; sm.write('a1', ctrlF3); sm.write('a1', ctrlF3, { typed: true });
  ok(sysPty.written.length === s0 + 2, '기본 호스트의 대화: 표시가 있든 없든 그대로 전한다(지금까지와 같다)');
  sm.close('a1'); sm.close('b1');
}

// ── 4) 끊김 ─────────────────────────────────────────────────────────────────────
// 4-0 판정 함수(순수): 같은 프로그램인가 · 끝낼 것 고르기
{
  ok(sameProgram({ start: 1000 }, 1000) === true && sameProgram({ start: 400 }, 1000) === true, '판정: PID 를 받기 전(같은 때 포함)에 시작 = 그 프로그램');
  ok(sameProgram({ start: 1001 }, 1000) === null && sameProgram({ start: 1050 }, 1000) === null, '판정: 바로 뒤(50ms 안)에 시작 = 모름(우리 것으로 치지 않는다)');
  ok(sameProgram({ start: 1051 }, 1000) === false && sameProgram({ start: 0 }, 1000) === null && sameProgram({ start: 5 }, 0) === null && sameProgram(null, 1000) === null, '판정: 한참 뒤 = 다른 프로그램 · 시각을 모르면 모름');
  const T = (rows) => new Map(rows.map((r) => [r.pid, { name: 'x', ...r }]));
  const pids = (r) => r.list.map((p) => p.pid).sort((a, b) => a - b).join();
  const t1 = T([{ pid: 10, ppid: 1, start: 100 }, { pid: 11, ppid: 10, start: 150 }, { pid: 12, ppid: 11, start: 160 }, { pid: 20, ppid: 1, start: 100 }]);
  let r = dropTargets(t1, { pid: 10, pidAt: 200, at: 900, parent: 1 });
  ok(r.root === 'ours' && pids(r) === '10,11,12', '고르기: 우리 것이면 그 프로그램과 자손만(옆의 것은 고르지 않는다)');
  ok(dropTargets(t1, { pid: 10, pidAt: 200, at: 900, parent: 7 }).root === 'unknown' && dropTargets(t1, { pid: 10, pidAt: 200, at: 900 }).root === 'ours', '고르기: 부모를 주면 부모도 맞아야 한다(다르면 모름 — 아무것도 고르지 않음)');
  r = dropTargets(t1, { pid: 10, pidAt: 20, at: 900, parent: 1 });
  ok(r.root === 'other' && r.list.length === 0, '고르기: 번호를 남이 쓰고 있으면 그것과 그 밑은 고르지 않는다');
  // 맨 위(DEAD)를 표에서 한 번도 못 본 채 그 번호를 부모로 둔 것이 남음: 우리 프로그램의 자식인지 그 번호의 옛 주인이 낳은 것인지 시각만으로는 가를 수 없다 → 모름(아무것도 고르지 않는다)
  const t2 = T([{ pid: 31, ppid: DEAD, start: 500 }, { pid: 32, ppid: 31, start: 600 }, { pid: 33, ppid: DEAD, start: 950 }, { pid: 34, ppid: DEAD, start: 0 }]);
  r = dropTargets(t2, { pid: DEAD, pidAt: 400, at: 900, parent: 1 });
  ok(r.root === 'unknown' && r.list.length === 0, '고르기: 맨 위를 본 적 없이 그 번호를 부모로 둔 것이 남아 있으면 모름 — 시각만 보고 끝내지 않는다(그 번호의 옛 주인이 낳은 남의 프로그램일 수 있다)');
  r = dropTargets(T([{ pid: 33, ppid: DEAD, start: 950 }, { pid: 34, ppid: DEAD, start: 0 }]), { pid: DEAD, pidAt: 400, at: 900, parent: 1 });
  ok(r.root === 'gone' && r.list.length === 0, '고르기: 끊김을 안 뒤에 뜬 것 · 시작 시각 모르는 것만 있으면 맨 위는 끝난 것이다(고를 것 없음)');
  r = dropTargets(t2, { pid: DEAD, pidAt: 400, at: 900, held: [{ pid: DEAD, start: 390, end: 700 }, { pid: 31, start: 500 }] });
  ok(r.root === 'gone' && pids(r) === '31,32', '고르기: 맨 위의 신원을 확인해 둔 적이 있으면(held) 모름이 아니다 — 확인해 둔 것과 그 자손만 고른다');
  // 끝낸 뒤 다시 맞춰 보기(dropSweep): 아직 도는 것 · 그사이 새로 뜬 것 · 가를 수 없는 것
  const aliveOnly = (...a) => (pid) => a.includes(pid);
  const t3 = T([{ pid: 11, ppid: 10, start: 150 }, { pid: 13, ppid: 11, start: 250 }, { pid: 14, ppid: 10, start: 280 }, { pid: 17, ppid: 14, start: 290 }, { pid: 15, ppid: 10, start: 50 }, { pid: 16, ppid: 10, start: 400 }]);
  let s = dropSweep(t3, [{ pid: 10, start: 100, end: 300 }, { pid: 11, start: 150, end: 0 }], aliveOnly(11));
  const ids = (l) => l.map((p) => p.pid).sort((a, b) => a - b).join();
  ok(ids(s.left) === '11' && ids(s.fresh) === '13,14,17' && s.unsure === false, '다시 맞춰 보기: 아직 도는 것의 새 자식 · 끝낸 것이 살아 있던 동안 뜬 것(과 그 자손)을 찾는다 — 그보다 먼저 뜬 것(옛 주인이 낳음) · 끝난 뒤에 뜬 것은 고르지 않는다');
  s = dropSweep(T([{ pid: 10, ppid: 1, start: 500 }, { pid: 18, ppid: 10, start: 600 }]), [{ pid: 10, start: 100, end: 0 }], aliveOnly(10));
  ok(s.left.length === 0 && s.fresh.length === 0 && s.unsure === false, '다시 맞춰 보기: 번호를 이어받은 프로그램과 그 자식은 남은 것으로도 끝낼 것으로도 세지 않는다');
  s = dropSweep(T([{ pid: 10, ppid: 1, start: 500 }, { pid: 18, ppid: 10, start: 600 }, { pid: 19, ppid: 10, start: 200 }]), [{ pid: 10, start: 100, end: 0 }], aliveOnly(10));
  ok(s.left.length === 0 && s.fresh.length === 0 && s.unsure === true, '다시 맞춰 보기: 끝난 것이 언제 끝났는지 모르는데 그 번호를 부모로 둔 것이 있으면 "가를 수 없음"(끝내지 않는다)');
  s = dropSweep(T([{ pid: 22, ppid: 1, start: 100 }, { pid: 23, ppid: 1, start: 0 }]), [{ pid: 21, start: 100, end: 0 }, { pid: 22, start: 100, end: 0 }, { pid: 23, start: 100, end: 0 }], aliveOnly(21, 23));
  ok(ids(s.left) === '21,23', '다시 맞춰 보기: 살아 있는데 표에 없는 것 · 시작 시각을 몰라 가를 수 없는 것은 "끝났다"고 보지 않는다(표에 있어도 번호가 죽었으면 끝난 것)');
  // 지난번에 끝내지 못한 것(held): 번호 + 시작 시각이 그대로인 것만
  r = dropTargets(t1, { pid: DEAD, pidAt: 200, at: 900, held: [{ pid: 11, start: 150 }, { pid: 20, start: 999 }, { pid: DEAD, start: 5 }] });
  ok(r.root === 'gone' && pids(r) === '11,12', '고르기: 남겨 둔 것은 번호 · 시작 시각이 같은 것과 그 자손만(시작 시각이 달라진 번호 = 남의 것 · 없어진 것은 뺀다)');
  ok(dropTargets(t1, { pid: DEAD, pidAt: 200, held: [{ pid: 11, start: 0 }] }).root === 'unknown' && dropTargets(t1, { pid: null, pidAt: 200, held: [] }).list.length === 0, '고르기: 남겨 둔 것의 시작 시각을 모르면 모름 · 번호가 없으면 아무것도 고르지 않는다');
  ok(dropTargets(T([{ pid: 40, ppid: 1, start: 5 }]), { pid: process.pid, pidAt: 200 }).root === 'unknown', '고르기: 표에는 없는데 그 번호가 살아 있으면 모름');
}
// 4-1 종료 코드가 있는 exit = 지금까지와 같다(곧바로 「종료됨」)
{
  const p = open('a2'); p.exit({ exitCode: 0 });
  ok(sm.get('a2').status === 'exited' && sm.get('a2').exitCode === 0 && !sm.live.has('a2') && !sm.dropWork.has('a2'), '종료 코드 0: 곧바로 「종료됨」(끊김 처리 없음)');
  const p2 = open('a2'); p2.emit('error: boom\r\n'); p2.exit({ exitCode: 1 });
  ok(sm.get('a2').status === 'exited' && sm.get('a2').exitCode === 1 && sm.spawned.length >= 2, '종료 코드 1: 곧바로 「종료됨」');
}
// 4-2 종료 코드는 없지만 프로그램이 이미 끝났다 = 「종료됨」(다시 열지 않는다)
{
  const n = sm.spawned.length; const p = open('a3', { pid: DEAD }); drops.length = 0;
  p.exit({ exitCode: undefined });
  await settle('a3');
  ok(sm.get('a3').status === 'exited' && sm.get('a3').exitCode === null && sm.spawned.length === n + 1 && drops.length === 0 && sm.killed.length === 0, '프로그램이 이미 끝났으면: 「종료됨」 · 끝내기 0 · 다시 열지 않음');
  ok(logs.some((m) => /a3 pty drop: program has ended/.test(m)), '기록: 프로그램이 끝난 것으로 적는다');
}
// 4-3 ★ 신고된 고장: 종료 코드 없는 exit + 살아 있는 프로그램 → 그 PID 만 끝내고 같은 카드에서 이어 연다
{
  const pid = liveChild(); const p = open('a4', { pid, host: 'system' });
  const st = sm.live.get('a4'); st.worked = true; sm.get('a4').status = 'busy'; st.promptSent = true; // 요청을 받아 일하던 중
  const n = sm.spawned.length; drops.length = 0; sm.killed.length = 0; logs.length = 0;
  sm.tableFn = () => tableOf([{ pid }]);
  p.exit({});
  ok(sm.get('a4').status !== 'exited' && sm.live.has('a4') && sm.dropWork.has('a4'), '★ 종료 코드 없는 exit + 살아 있는 프로그램: 「종료됨」으로 적지 않는다(옛 코드는 여기서 끝남으로 적었다)');
  let threw = ''; try { sm.send('a4', '안녕'); } catch (e) { threw = e.message; }
  ok(/not live/.test(threw), '다시 잇는 동안의 보내기는 거절한다');
  sm.write('a4', 'x'); sm.resize('a4', 90, 30);
  ok(p.written.length === 0, '다시 잇는 동안의 키는 끊긴 터미널에 보내지 않는다');
  await settle('a4');
  const r = sm.get('a4'); const st2 = sm.live.get('a4');
  ok(sm.killed.join() === String(pid) && !pidAlive(pid), '살아 있던 프로그램: 그 PID 만 끝낸다');
  ok(r.status === 'busy' && sm.spawned.length === n + 1 && st2 && st2 !== st && !st2.dropping, '같은 카드에서 새 터미널로 이어 연다');
  ok(/codex[^\n]*\bresume a4000000-1111-4111-8111-111111111111/.test(r.cmdline) && r.title === 'a4 카드', '이어 여는 명령 = 같은 대화의 codex resume · 카드 이름 그대로');
  ok(st2.pendingPrompt === '' && sm.spawned.at(-1).pty.written.length === 0, '요청을 다시 보내지 않는다(첫 요청 없음)');
  ok(sm.spawned.at(-1).pidSeen === null, '이어 열 때 끝낸 PID 는 카드에서 이미 지워져 있다(그 번호를 다시 끝내지 않는다)');
  ok(drops.length === 1 && drops[0].id === 'a4' && drops[0].resumed === true && drops[0].busy === true, '화면 알림: 다시 열었음 · 일하던 중이었음');
  ok(r.exitReason == null && r.lost === false && !!r.droppedAt, '카드에 종료 이유를 남기지 않는다(끝난 것이 아니다)');
  const line = logs.find((m) => /a4 pty drop: exit without code/.test(m)) || '';
  ok(/agent=codex host=system win=\d+ pid=\d+ alive=true age=\d+s quiet=\d+s status=busy worked/.test(line), '기록: 에이전트 · 호스트 · 윈도우 판 · 나이 · 상태');
  ok(logs.some((m) => /a4 pty drop: confirmed/.test(m) && /daemon-children=\[/.test(m)) && logs.some((m) => /a4 pty drop: resumed in the same card .*\(1\/2 within 10 min\)/.test(m)), '기록: 확인 · 이어 열기(몇 번째인지)');
  ok(!logs.some((m) => /안녕/.test(m)), '기록에 요청 글을 싣지 않는다');
  // 4-4 잇달아 끊김: 두 번째까지 이어 열고 세 번째는 멈춘다
  const pidB = liveChild(); sm.spawned.at(-1).pty.pid = pidB; r.pid = pidB; sm.tableFn = () => tableOf([{ pid: pidB }]);
  sm.spawned.at(-1).pty.exit({}); await settle('a4');
  ok(sm.get('a4').status === 'busy' && drops.length === 2 && drops[1].resumed === true && drops[1].busy === false && !pidAlive(pidB), `두 번째 끊김: 이어 연다(${DROP_RESUME_MAX}번까지)`);
  const pidC = liveChild(); sm.spawned.at(-1).pty.pid = pidC; r.pid = pidC; sm.tableFn = () => tableOf([{ pid: pidC }]);
  const n3 = sm.spawned.length; sm.spawned.at(-1).pty.exit({}); await settle('a4');
  ok(sm.get('a4').status === 'exited' && sm.spawned.length === n3 && !pidAlive(pidC) && sm.get('a4').exitReason === DROP_REASONS.limit, '세 번째 끊김: 프로그램은 끝내고, 다시 열지 않고, 이유를 남긴다');
  ok(drops.length === 3 && drops[2].resumed === false && drops[2].why === 'limit', '화면 알림: 닫혔음(잇달아 끊김)');
  const again = sm.resume('a4', { prompt: '' });
  ok(again.status === 'busy' && again.exitReason == null, '멈춘 뒤에도 손으로 「여기서 재개」는 된다');
  sm.close('a4');
}
// 4-5 「끊긴 세션 이어 열기」가 꺼져 있으면: 끝내고 「종료됨」 + 이유
{
  const pid = liveChild(); const p = open('a5', { pid }); sm.tableFn = () => tableOf([{ pid }]); const n = sm.spawned.length; drops.length = 0;
  autoOn = false; p.exit({ exitCode: null }); await settle('a5'); autoOn = true;
  ok(sm.get('a5').status === 'exited' && sm.spawned.length === n && !pidAlive(pid) && sm.get('a5').exitReason === DROP_REASONS.off && drops[0]?.why === 'off', '설정이 꺼져 있으면: 다시 열지 않는다(프로그램은 끝냄 · 이유 남김)');
}
// 4-6 이어 열 대화가 없으면(첫 요청 전): 「종료됨」 + 이유
{
  const pid = liveChild(); const p = open('a6', { pid }); sm.get('a6').sessionId = null; sm.tableFn = () => tableOf([{ pid }]); const n = sm.spawned.length; drops.length = 0;
  p.exit({}); await settle('a6');
  ok(sm.get('a6').status === 'exited' && sm.spawned.length === n && !pidAlive(pid) && sm.get('a6').exitReason === DROP_REASONS['no-record'] && drops[0]?.why === 'no-record', '이어 열 대화가 없으면: 다시 열지 않는다(이유 남김)');
}
// 4-7 프로그램이 끝나지 않으면: 다시 열지 않는다(같은 대화를 두 프로그램이 쓰지 않게)
{
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-ptydrop2-'));
  fs.writeFileSync(path.join(d2, 'sessions.json'), JSON.stringify([card('c1', 'codex'), card('c2', 'codex')]), 'utf8');
  const drops2 = []; const s2 = new TestSM(d2, { codexHome: d2, alignCodex: () => null, onDrop: (id, info) => drops2.push(info), autoResume: () => true });
  const waitDrop = async (id) => { for (let i = 0; i < 160 && s2.dropWork.has(id); i++) await sleep(50); };
  s2.killOnly = new Set(); // 아무것도 끝내지 못한다
  const pid = liveChild(); s2.nextPid = () => pid; s2.resume('c1', { prompt: '' }); s2.nextPid = () => DEAD;
  const born = Date.now() - 500; s2.tableFn = () => tableOf([{ pid, start: born }]); // 같은 프로그램 = 다시 읽어도 시작 시각이 같다
  const n = s2.spawned.length; s2.live.get('c1').pty.exit({});
  await waitDrop('c1');
  const hold = s2.get('c1').dropHold;
  ok(s2.get('c1').status === 'exited' && s2.spawned.length === n && s2.get('c1').exitReason === DROP_REASONS.stuck && drops2[0]?.why === 'stuck' && pidAlive(pid), '프로그램이 안 끝나면: 다시 열지 않는다(이유 남김)');
  ok(hold && hold.at > 0 && hold.list.length === 1 && hold.list[0].pid === pid && hold.list[0].start === born, '그때 카드의 표시(dropHold)에는 끝내지 못한 것의 번호 · 시작 시각이 남는다');
  // 표시가 있는 카드는 확인 · 정리를 거치지 않고는 열리지 않는다(다시 여는 두 길 모두)
  let direct = null; try { s2.resume('c1', { prompt: '' }); } catch (e) { direct = e; }
  let direct2 = null; try { s2.replaceAgent('c1', { agent: 'claude', model: 'fable', prompt: 'x' }); } catch (e) { direct2 = e; }
  ok(direct?.message === DROP_HOLD_MSG && direct2?.message === DROP_HOLD_MSG && s2.spawned.length === n && pidAlive(pid), '표시가 있는 카드: 확인 · 정리 없이는 재개 · 에이전트 바꾸기 모두 거절한다(아무것도 끝내지 않음)');
  // 그 카드의 손 재개: 여전히 안 끝나면 열지 않는다(같은 대화를 두 프로그램이 쓰지 않게) → 끝난 뒤에는 연다
  let err = await tryHand(s2, 'c1');
  ok(err && /아직 끝나지 않았습니다/.test(err.message) && s2.spawned.length === n && pidAlive(pid) && s2.get('c1').dropHold?.list?.[0]?.pid === pid, '손 재개: 남은 프로그램이 안 끝나면 열지 않는다(표시 그대로)');
  // 겹쳐 누른 손 재개는 정리를 한 번만 돈다
  { const r0 = s2.tableReads; const [e1, e2] = await Promise.all([tryHand(s2, 'c1'), tryHand(s2, 'c1')]); ok(e1 && e2 && s2.tableReads - r0 === 2 && s2.spawned.length === n, '손 재개를 겹쳐 눌러도: 정리는 한 번만 돈다(표 읽기 2번 = 고르기 + 끝난 뒤 확인)'); }
  taskkillTree(pid); await sleep(300); await handResume(s2, 'c1');
  ok(s2.spawned.length === n + 1 && s2.get('c1').status === 'busy' && s2.get('c1').dropHold === undefined && s2.spawned.at(-1).pidSeen === null, '손 재개: 남은 프로그램이 없어진 뒤에는 연다(표시 지움)');
  s2.close('c1');
  // 4-7b 맨 위 프로그램만 끝나고 그 밑의 것이 남으면: 남은 것을 잊지 않는다(맨 위가 없어졌다고 열지 않는다)
  const top = liveChild(), kid = liveChild(); s2.nextPid = () => top; s2.resume('c2', { prompt: '' }); s2.nextPid = () => DEAD;
  s2.tableFn = () => tableOf([{ pid: top }, { pid: kid, ppid: top }].filter((r) => pidAlive(r.pid)));
  s2.killOnly = new Set([top]); const n2 = s2.spawned.length; drops2.length = 0;
  s2.live.get('c2').pty.exit({}); await waitDrop('c2');
  const hold2 = s2.get('c2').dropHold;
  ok(s2.get('c2').status === 'exited' && drops2[0]?.why === 'stuck' && !pidAlive(top) && pidAlive(kid) && hold2?.list?.length === 2 && hold2.list.find((h) => h.pid === top)?.end > 0 && hold2.list.some((h) => h.pid === kid && !h.end), '맨 위만 끝나고 밑의 것이 남으면: 다시 열지 않고, 확인해 둔 신원(남은 것 · 끝낸 것은 끝낸 때와 함께)을 표시에 적는다');
  s2.killOnly = new Set(); err = await tryHand(s2, 'c2');
  ok(err && /아직 끝나지 않았습니다/.test(err.message) && s2.spawned.length === n2 && pidAlive(kid) && s2.get('c2').dropHold?.list?.some((h) => h.pid === kid), '손 재개: 맨 위가 없어도 남은 밑의 것이 끝나기 전에는 열지 않는다');
  // 그 번호를 다른 프로그램이 이어받았으면(시작 시각이 다르다) 그것은 끝내지 않고 연다
  s2.killOnly = null; s2.killed.length = 0; s2.tableFn = () => tableOf([{ pid: kid, ppid: 4, start: BORN + 777 }]);
  await handResume(s2, 'c2');
  ok(s2.killed.length === 0 && pidAlive(kid) && s2.spawned.length === n2 + 1 && s2.get('c2').dropHold === undefined, '손 재개: 남은 번호를 다른 프로그램이 이어받았으면 끝내지 않고 연다');
  ok(!s2.treeKills, '끊김 처리 · 손 재개 전 정리는 번호만 보고 가계도를 끝내는 길(taskkill /T)을 쓰지 않는다');
  s2.close('c2'); taskkillTree(kid); fs.rmSync(d2, { recursive: true, force: true });
}
// 4-8 PID 를 다른 프로그램이 이어받았으면: 끝내지 않는다
{
  const pid = liveChild(); const p = open('a7', { pid }); const n = sm.spawned.length; sm.killed.length = 0; drops.length = 0;
  sm.tableFn = () => tableOf([{ pid, start: Date.now() + 60_000 }]); // 카드가 PID 를 받은 것보다 한참 뒤에 시작한 프로그램
  p.exit({}); await settle('a7');
  ok(sm.get('a7').status === 'exited' && sm.killed.length === 0 && pidAlive(pid) && sm.spawned.length === n && sm.get('a7').pid === null && drops.length === 0, 'PID 를 남이 이어받았으면: 끝내지 않고 「종료됨」');
  taskkillTree(pid);
}
// 4-9 다시 잇는 사이에 사용자가 카드를 닫으면: 손을 뗀다
{
  const pid = liveChild(); const p = open('a8', { pid }); const n = sm.spawned.length; drops.length = 0;
  let release; sm.tableFn = () => new Promise((r) => { release = () => r(tableOf([{ pid }])); });
  p.exit({}); await sleep(400);
  sm.close('a8'); release?.(); await settle('a8');
  ok(!sm.get('a8') && sm.spawned.length === n && drops.length === 0 && !pidAlive(pid), '그사이 닫은 카드: 다시 열지 않는다(닫기가 프로그램을 끝냄)');
}
// 4-10 프로세스 표를 읽지 못하면: 우리 것인지 확인할 수 없다 → 아무것도 끝내지 않고 멈춘다(한 번 더 읽어 본 뒤)
{
  const pid = liveChild(); const p = open('a9', { pid }); const n = sm.spawned.length; drops.length = 0; sm.killed.length = 0; sm.tableReads = 0; sm.tableFn = () => null;
  p.exit({}); await settle('a9');
  ok(sm.get('a9').status === 'exited' && sm.spawned.length === n && sm.killed.length === 0 && pidAlive(pid) && sm.tableReads === 2, '프로세스 표를 못 읽으면: 한 번 더 읽어 보고, 끝내지도 이어 열지도 않는다');
  ok(sm.get('a9').exitReason === DROP_REASONS.unverified && drops[0]?.why === 'unverified' && sm.get('a9').pid === pid && sm.get('a9').dropHold?.list?.length === 0, '그때 카드에는 이유 · PID · 표시(dropHold)가 남는다');
  // 그 카드의 손 재개: 남은 프로그램을 확인하지 못하면 열지 않는다(끝내지도 않는다) → 확인되면 끝낸 뒤 연다
  let err = await tryHand(sm, 'a9');
  ok(err && /확인하지 못했습니다/.test(err.message) && sm.spawned.length === n && sm.killed.length === 0 && pidAlive(pid) && !!sm.get('a9').dropHold && !sm.live.has('a9'), '손 재개: 표를 못 읽으면 열지 않는다(끝내지 않음 · 표시 그대로)');
  sm.tableFn = () => tableOf([{ pid }].filter((r) => pidAlive(r.pid))); await handResume(sm, 'a9');
  ok(sm.killed.join() === String(pid) && !pidAlive(pid) && sm.spawned.length === n + 1 && sm.get('a9').status === 'busy' && sm.get('a9').dropHold === undefined && sm.spawned.at(-1).pidSeen === null, '손 재개: 우리 것으로 확인되면 끝난 것까지 본 뒤 연다(표시 지움)');
  sm.close('a9');
}
// 4-10b 첫 읽기는 실패하고 다시 읽기가 되면: 평소처럼 끝내고 이어 연다
{
  const pid = liveChild(); const p = open('b7', { pid }); const n = sm.spawned.length; drops.length = 0; let reads = 0;
  sm.tableFn = () => (++reads === 1 ? null : tableOf([{ pid }]));
  p.exit({}); await settle('b7');
  ok(sm.get('b7').status === 'busy' && sm.spawned.length === n + 1 && !pidAlive(pid) && drops[0]?.resumed === true, '표를 다시 읽어 확인되면: 그 PID 를 끝내고 이어 연다');
  sm.close('b7');
}
// 4-13 그 PID 가 이 데몬이 띄운 것이 아니면(부모가 다름): 끝내지 않는다
{
  const pid = liveChild(); const p = open('b4', { pid }); const n = sm.spawned.length; sm.killed.length = 0; drops.length = 0;
  sm.tableFn = () => tableOf([{ pid, ppid: 4 }]);
  p.exit({}); await settle('b4');
  ok(sm.get('b4').status === 'exited' && sm.killed.length === 0 && pidAlive(pid) && sm.spawned.length === n && sm.get('b4').pid === pid && sm.get('b4').exitReason === DROP_REASONS.unverified && !!sm.get('b4').dropHold, '부모가 이 데몬이 아닌 PID: 스스로 끝내지 않고 멈춘다(확인 못 함 · 표시 남김)');
  taskkillTree(pid);
}
// 4-14 시작 시각을 알 수 없으면(우리 것인지 모름): 끝내지 않고 멈춘다
{
  const pid = liveChild(); const p = open('b5', { pid }); const n = sm.spawned.length; sm.killed.length = 0; drops.length = 0;
  sm.tableFn = () => tableOf([{ pid, start: 0 }]);
  p.exit({}); await settle('b5');
  ok(sm.get('b5').status === 'exited' && sm.killed.length === 0 && pidAlive(pid) && sm.spawned.length === n && sm.get('b5').exitReason === DROP_REASONS.unverified, '시작 시각을 모르는 PID: 끝내지 않고 멈춘다(이유 남김)');
  // 그 카드의 손 재개 때 번호를 남이 이어받은 것으로 확인되면: 그 프로그램은 끝내지 않고 대화만 다시 연다
  sm.tableFn = () => tableOf([{ pid, start: Date.now() + 60_000 }]); await handResume(sm, 'b5');
  ok(sm.killed.length === 0 && pidAlive(pid) && sm.spawned.length === n + 1 && sm.get('b5').status === 'busy' && sm.spawned.at(-1).pidSeen === null, '손 재개: 번호를 남이 이어받았으면 끝내지 않고 연다');
  sm.close('b5'); taskkillTree(pid);
}
// 4-16 카드가 PID 를 받은 뒤에 시작한 프로그램은 부모가 이 데몬이어도 우리 것이 아니다(옛 판정의 10초 여유 안이어도)
{
  const pid = liveChild(); const p = open('b8', { pid }); const n = sm.spawned.length; sm.killed.length = 0; drops.length = 0;
  const later = sm.get('b8').pidAt + 3000; sm.tableFn = () => tableOf([{ pid, start: later }]);
  p.exit({}); await settle('b8');
  ok(sm.get('b8').status === 'exited' && sm.killed.length === 0 && pidAlive(pid) && sm.spawned.length === n && sm.get('b8').pid === null, 'PID 를 받은 뒤(3초)에 시작한 같은 번호: 끝내지 않고 「종료됨」');
  taskkillTree(pid);
  // 4-16b PID 를 받은 바로 뒤(시계 반올림 폭 안)에 시작한 같은 번호: 어느 쪽인지 모른다 — 우리 것으로 치지 않는다(끝내지 않고 멈춤)
  const pid2 = liveChild(); const p2 = open('b9', { pid: pid2 }); const m = sm.spawned.length; sm.killed.length = 0; drops.length = 0;
  const near = sm.get('b9').pidAt + 20; sm.tableFn = () => tableOf([{ pid: pid2, start: near }]);
  p2.exit({}); await settle('b9');
  ok(sm.get('b9').status === 'exited' && sm.killed.length === 0 && pidAlive(pid2) && sm.spawned.length === m && sm.get('b9').exitReason === DROP_REASONS.unverified && !!sm.get('b9').dropHold, 'PID 를 받은 바로 뒤(20ms)에 시작한 같은 번호: 끝내지 않고 멈춘다(우리 것이라는 증거가 아니다)');
  taskkillTree(pid2);
}
// 4-15 새 터미널이 붙은 뒤 목록 저장이 실패해도: 그 대화를 「종료됨」으로 적지 않고 살려 둔다
{
  const pid = liveChild(); const p = open('b6', { pid }); const st = sm.live.get('b6'); sm.tableFn = () => tableOf([{ pid }]); const n = sm.spawned.length; drops.length = 0; logs.length = 0;
  sm.failSave = 1; // switchTo 안의 저장(새 터미널을 붙인 바로 뒤)이 던진다
  p.exit({}); await settle('b6'); sm.failSave = 0;
  const st2 = sm.live.get('b6');
  ok(sm.get('b6').status === 'busy' && st2 && st2 !== st && sm.spawned.length === n + 1 && sm.get('b6').exitReason == null, '저장이 실패해도: 새 터미널이 붙은 대화는 살아 있다(종료됨 아님)');
  ok(drops[0]?.resumed === true && logs.some((m) => /resumed, but a step after the new terminal started failed/.test(m)), '그때도 화면에는 "다시 열었다"고 알리고 기록에 남긴다');
  sm.close('b6');
}
// 4-11 표를 읽는 사이 맨 위 프로그램이 스스로 끝났고 그 번호를 부모로 둔 것이 남았으면: 우리 것인지 가를 수 없다(맨 위의 시작 시각을 본 적이 없다) → 끝내지 않고 멈춘다
//      (2026-12-03 독립 검토 4차: 시각만 보고 끝내면 그 번호의 옛 주인이 낳은 남의 프로그램을 끝낼 수 있다)
{
  const top = liveChild(); const kid = liveChild(); const p = open('b2', { pid: top }); const n = sm.spawned.length; drops.length = 0; sm.killed.length = 0;
  // 밑의 것 둘: 끊기기 전에 뜬 것 · 끊긴 뒤에 뜬 것(번호를 이어받은 남의 프로그램의 자식 — 어느 길에서도 건드리지 않는다)
  const late = liveChild(); const kidBorn = Date.now();
  sm.tableFn = () => { taskkillTree(top); return tableOf([{ pid: kid, ppid: top, start: kidBorn }, { pid: late, ppid: top, start: Date.now() + 5000 }].filter((r) => pidAlive(r.pid))); }; // 표에는 밑의 것만 있다
  p.exit({}); await settle('b2');
  ok(sm.killed.length === 0 && pidAlive(kid) && pidAlive(late) && sm.get('b2').status === 'exited' && sm.spawned.length === n && sm.get('b2').exitReason === DROP_REASONS.unverified && !!sm.get('b2').dropHold, '맨 위가 스스로 끝났고 그 번호를 부모로 둔 것이 남았으면: 끝내지도 이어 열지도 않는다(확인 못 함 · 표시 남김)');
  const err = await tryHand(sm, 'b2');
  ok(err && /확인하지 못했습니다/.test(err.message) && sm.killed.length === 0 && pidAlive(kid) && sm.spawned.length === n && !!sm.get('b2').dropHold, '손 재개: 그것이 남아 있는 동안은 열지 않는다(끝내지도 않는다)');
  taskkillTree(kid); await sleep(300); await handResume(sm, 'b2');
  ok(sm.killed.length === 0 && pidAlive(late) && sm.spawned.length === n + 1 && sm.get('b2').status === 'busy' && sm.get('b2').dropHold === undefined, '손 재개: 그것이 없어지면 연다 — 끊김을 안 뒤에 뜬 같은 부모 번호의 프로그램은 끝까지 건드리지 않는다');
  sm.close('b2'); taskkillTree(late);
}
// 4-17 처음 표를 읽은 뒤에 그 가계에서 새로 뜬 것: 끝낸 뒤의 표에서 찾아 끝낸 다음에야 연다(2026-12-03 독립 검토 4차)
//      그 번호의 옛 주인이 낳은 것(맨 위보다 먼저 시작) · 맨 위가 끝난 뒤에 뜬 것은 건드리지 않는다
{
  const top = liveChild(); const p = open('d1', { pid: top }); const n = sm.spawned.length; drops.length = 0; sm.killed.length = 0; sm.tableReads = 0;
  const kid = liveChild(), old = liveChild(), late = liveChild(); const kidBorn = Date.now(); let reads = 0;
  sm.tableFn = () => (++reads === 1 ? tableOf([{ pid: top }]) // 처음 표: 맨 위뿐(새 자식은 아직 없다)
    : tableOf([{ pid: top }, { pid: kid, ppid: top, start: kidBorn }, { pid: old, ppid: top, start: BORN - 5000 }, { pid: late, ppid: top, start: Date.now() + 60_000 }].filter((r) => pidAlive(r.pid))));
  p.exit({}); await settle('d1');
  ok(sm.killed.join() === `${top},${kid}` && !pidAlive(top) && !pidAlive(kid) && sm.tableReads === 3, '표를 읽은 뒤 새로 뜬 자식: 끝낸 뒤의 표에서 찾아 끝낸다(표 읽기 3번 = 고르기 + 끝낸 뒤 + 다시 끝낸 뒤)');
  ok(sm.get('d1').status === 'busy' && sm.spawned.length === n + 1 && drops[0]?.resumed === true, '그것까지 끝난 것을 본 뒤에 이어 연다');
  ok(pidAlive(old) && pidAlive(late), '같은 부모 번호라도 맨 위보다 먼저 뜬 것(옛 주인이 낳음) · 맨 위가 끝난 뒤에 뜬 것은 끝내지 않는다');
  sm.close('d1'); taskkillTree(old); taskkillTree(late);
}
// 4-18 끝낸 뒤의 표에 없더라도 번호가 살아 있으면 끝난 것이 아니다 → 다시 열지 않는다(2026-12-03 독립 검토 4차)
{
  const pid = liveChild(); const p = open('d2', { pid }); const n = sm.spawned.length; drops.length = 0; let reads = 0;
  sm.killOnly = new Set(); // 아무것도 끝내지 못한다
  sm.tableFn = () => (++reads === 1 ? tableOf([{ pid }]) : new Map()); // 끝낸 뒤의 표에는 그 줄이 없다
  p.exit({}); await settle('d2');
  ok(pidAlive(pid) && sm.get('d2').status === 'exited' && sm.spawned.length === n && sm.get('d2').exitReason === DROP_REASONS.stuck && sm.get('d2').dropHold?.list?.some((h) => h.pid === pid), '끝낸 뒤의 표에 줄이 없어도 번호가 살아 있으면: 끝났다고 보지 않고 멈춘다(표시 남김)');
  sm.killOnly = null; sm.tableFn = () => tableOf([{ pid }].filter((r) => pidAlive(r.pid))); await handResume(sm, 'd2');
  ok(!pidAlive(pid) && sm.spawned.length === n + 1 && sm.get('d2').status === 'busy', '그 카드의 손 재개: 확인해 둔 그 프로그램을 끝낸 뒤 연다');
  sm.close('d2');
}
// 4-19 가계의 한 프로그램이 언제 끝났는지 모르는데 그 번호를 부모로 둔 것이 남았으면: 가를 수 없다 → 끝내지 않고 열지 않는다
{
  const top = liveChild(), mid = liveChild(), grand = liveChild(); const p = open('d3', { pid: top }); const n = sm.spawned.length; drops.length = 0; sm.killed.length = 0; let reads = 0;
  const grandBorn = Date.now();
  sm.killOnly = new Set([top]); // 가운데 것은 우리가 끝낸 것이 아니다(스스로 끝남 — 끝난 때를 모른다)
  sm.tableFn = () => { if (++reads === 1) return tableOf([{ pid: top }, { pid: mid, ppid: top }]); taskkillTree(mid); return tableOf([{ pid: grand, ppid: mid, start: grandBorn }].filter((r) => pidAlive(r.pid))); };
  p.exit({}); await settle('d3');
  ok(sm.killed.join() === `${top},${mid}` && pidAlive(grand) && sm.get('d3').status === 'exited' && sm.spawned.length === n && !!sm.get('d3').dropHold, '끝난 때를 모르는 프로그램의 번호를 부모로 둔 것이 남으면: 그것을 끝내지 않고, 열지도 않는다');
  sm.killOnly = null; const err = await tryHand(sm, 'd3');
  ok(err && /확인하지 못했습니다/.test(err.message) && pidAlive(grand) && sm.spawned.length === n, '손 재개: 그것이 남아 있는 동안은 열지 않는다(끝내지도 않는다)');
  taskkillTree(grand); await sleep(300); await handResume(sm, 'd3');
  ok(sm.spawned.length === n + 1 && sm.get('d3').status === 'busy' && sm.get('d3').dropHold === undefined, '손 재개: 그것이 없어지면 연다');
  sm.close('d3');
}
// 4-12 새 호스트의 대화가 끊겨도 같은 길(호스트가 기록에 남는다)
{
  const pid = liveChild(); const p = open('b3', { pid, host: 'bundled' }); sm.tableFn = () => tableOf([{ pid }]); logs.length = 0;
  p.exit({}); await settle('b3');
  ok(logs.some((m) => /b3 pty drop: exit without code · agent=codex host=bundled/.test(m)) && sm.get('b3').status === 'busy', '새 호스트의 대화: 끊기면 같은 길로 이어 열고 호스트를 기록한다');
  sm.close('b3');
}
ok(FakePty.killCalls === 0, '어느 길에서도 node-pty 의 kill() 을 부르지 않았다');

// ── 5) 실제 가상 터미널: 새 호스트가 뜨고, 질문이 넘어오고, 데몬의 답이 닿는다 ────────
if (process.platform === 'win32' && bundledHostFiles().ok) {
  class RealSM extends SessionManager { load() {} }
  const rlogs = []; let out = '';
  const rs = new RealSM(dir, { onLog: (m) => rlogs.push(m), onOutput: (id, d) => { out += d; }, ptyHost: () => ({ host: 'bundled', why: 'test', build: winBuild() }) });
  // 자식: 장치 확인을 묻고 2.5초 안에 답이 오는지 적은 뒤 종료 코드 7 로 끝난다
  const child = "let g='';try{process.stdin.setRawMode(true)}catch{};process.stdin.resume();process.stdin.on('data',d=>{g+=d});process.stdout.write(String.fromCharCode(27)+'[c');const t=Date.now();const i=setInterval(()=>{if(g||Date.now()-t>2500){clearInterval(i);console.log(g?'ANSWERED':'SILENT');setTimeout(()=>process.exit(7),150)}},20)";
  const proc = rs.openPty({ file: process.execPath, args: ['-e', child] }, 'codex', { cols: 100, rows: 30, cwd: os.tmpdir(), env: process.env }, 'r1');
  mineKids.add(proc.pid);
  const rec = { id: 'r1', cwd, agent: 'codex', status: 'busy', pid: proc.pid, pidAt: Date.now(), sessionId: null };
  rs.sessions.set('r1', rec); rs.wire('r1', rec, proc, 100, 30, '');
  // 끊김 처리는 "부모가 이 데몬인 PID"만 우리 것으로 본다 — 실제 가상 터미널의 프로그램이 정말 그런지 표로 확인한다(이 가정이 깨지면 여기서 멈춘다)
  // (두 호스트 모두 · 오래 사는 자식으로 — 표를 읽는 데 1~2초 걸린다)
  {
    const base = { name: 'xterm-256color', cols: 80, rows: 24, cwd: os.tmpdir(), env: process.env, useConpty: true };
    const idle = ['-e', 'setInterval(()=>{},1000)'];
    const kids = [['기본 호스트', rs.ptySpawn(process.execPath, idle, base)], ['새 호스트', rs.ptySpawn(process.execPath, idle, { ...base, useConptyDll: true })]];
    const got = Date.now(); // 카드가 PID 를 받는 때(pidAt)에 해당
    for (const [, k] of kids) { mineKids.add(k.pid); k.onData(() => {}); k.onExit(() => {}); }
    await sleep(300);
    const t = await readTable();
    for (const [name, k] of kids) {
      const row = t?.get(k.pid);
      if (row) ok(row.ppid === process.pid && sameProgram(row, got) === true, `실제(${name}): 가상 터미널로 띄운 프로그램 = 부모가 띄운 프로세스 · 시작이 PID 를 받은 때보다 먼저(${row.start - got}ms)`);
      else ok(false, `실제(${name}): 부모를 확인하지 못했다(${t ? '표에 그 PID 가 없다' : '프로세스 표를 읽지 못했다'})`);
      // 진짜 끝내기(killExact): 번호가 같아도 시작 시각이 다르면 끝내지 않고, 표의 시작 시각과 같을 때만 끝낸다
      if (row) {
        const wrong = await killExact([{ pid: row.pid, start: row.start + 5000 }]); await sleep(300);
        ok(wrong?.get(row.pid) === 'other' && pidAlive(row.pid), `실제(${name}): 번호는 같고 시작 시각이 다른 것은 끝내지 않는다(번호를 이어받은 남의 프로그램)`);
        const right = await killExact([{ pid: row.pid, start: row.start }, { pid: DEAD, start: row.start }, { pid: row.pid + 2, start: 0 }]);
        for (let i = 0; i < 40 && pidAlive(row.pid); i++) await sleep(50);
        ok(right?.get(row.pid) === 'killed' && right.get(DEAD) === 'gone' && !right.has(row.pid + 2) && !pidAlive(row.pid), `실제(${name}): 표의 시작 시각과 같은 그 프로세스만 끝낸다(없는 번호 = 없음 · 시작 시각 모르는 줄 = 건너뜀)`);
        { const w = right?.when?.get(row.pid) || 0; ok(w >= row.start && Math.abs(w - Date.now()) < 60_000 && right.when.get(DEAD) > 0 && !wrong.when.has(row.pid), `실제(${name}): 끝낸 때 · 없음을 본 때를 함께 돌려준다(끝내지 않은 것에는 없다)`); }
      }
      if (pidAlive(k.pid)) taskkillTree(k.pid);
    }
  }
  for (let i = 0; i < 160 && rec.status !== 'exited'; i++) await sleep(50);
  ok(proc.irisHost === 'bundled' && rlogs.some((m) => /host=bundled/.test(m)), '실제: 이 저장소의 node-pty 로 새 호스트가 뜬다');
  ok(rec.status === 'exited' && rec.exitCode === 7, `실제: 프로그램이 끝나면 종료 코드가 온다(받은 값 ${rec.exitCode})`);
  ok(!rs.dropWork.has('r1') && !rlogs.some((m) => /pty drop/.test(m)), '실제: 스스로 끝난 프로그램을 끊김으로 읽지 않는다');
  if (rec.status !== 'exited' && pidAlive(proc.pid)) taskkillTree(proc.pid);
  ok(out.includes(`${ESC}[c`), '실제: 새 호스트는 프로그램의 질문을 터미널로 넘긴다');
  ok(/ANSWERED/.test(out) && !/SILENT/.test(out), '실제: 그 질문에 데몬의 답이 닿는다(자식이 적은 낱말로 확인)');
} else console.log('SKIP 5) 실제 가상 터미널 — 윈도우가 아니거나 새 호스트 파일이 없다');

// ── 6) 소스 ─────────────────────────────────────────────────────────────────────
{
  const src = fs.readFileSync(path.join(ROOT, 'daemon', 'sessions.mjs'), 'utf8');
  const code = src.split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join('\n');
  ok(!/\.pty\.kill\(|\bproc\.kill\(|\bst\.pty\.kill\(/.test(code), '소스: 데몬은 node-pty 의 kill() 을 부르지 않는다');
  ok(/useConptyDll: true/.test(code) && (code.match(/useConptyDll/g) || []).length === 1, '소스: useConptyDll 은 openPty 한 곳에서만 켠다');
  const srv = fs.readFileSync(path.join(ROOT, 'daemon', 'server.mjs'), 'utf8');
  ok(/onDrop: \(id, info\) => broadcast\(\{ type: 'drop', id, resumed: !!info\?\.resumed, busy: !!info\?\.busy, why: info\?\.why \|\| '' \}\)/.test(srv), '소스: 방송에 싣는 것은 번호 · 이어 열었는지 · 일하던 중이었는지 · 까닭뿐');
  ok(/autoResume: \(\) => autoResumeState\(settings\.get\(\)\)\.enabled/.test(srv), '소스: 스스로 이어 열지는 「끊긴 세션 이어 열기」와 같은 스위치');
  ok(/msg\.type === 'input'\) sm\.write\(msg\.id, String\(msg\.data \?\? ''\), \{ typed: msg\.typed === true \}\)/.test(srv), '소스: 화면의 "친 키" 표시를 그대로 넘긴다(참일 때만)');
  const flow = code.slice(code.indexOf('async _dropFlow('), code.indexOf('dropBlock(id, rec) {'));
  ok(!/isOwnProcess\(/.test(flow) && /dropTargets\(table, \{ pid, pidAt: rec\.pidAt, at, parent: process\.pid \}\)/.test(flow), '소스: 스스로 끝내기 전의 판정은 가장 엄격한 것(부모 = 데몬 + PID 를 받기 전에 시작)');
  ok(!/killTree\(|taskkill|spawnSync\(|readTableSync\(|Atomics\.wait/.test(flow) && (flow.match(/await this\.killExact\(/g) || []).length === 1 && (flow.match(/await this\._endConfirmed\(/g) || []).length === 2, '소스: 끊김 처리 · 손 재개 전 정리는 한 곳(_endConfirmed)에서 번호 + 시작 시각이 같은 것만 끝내고(killExact), 데몬을 세우는 동기 호출을 쓰지 않는다');
  ok(!/stillRunning\(/.test(flow) && /const sweep = dropSweep\(table, known\);/.test(flow) && /if \(!table\) return \{ clean: false,/.test(flow), '소스: 끝낸 뒤에는 항상 새 표로 다시 맞춰 본다(표에 없다고 끝난 것으로 치는 느슨한 확인을 쓰지 않는다 · 표를 못 읽으면 열지 않는다)');
  ok((code.match(/if \(rec\.dropHold\) throw new Error\(DROP_HOLD_MSG\)/g) || []).length === 2 && (srv.match(/await sm\.releaseDropHold\(id\);/g) || []).length === 2, '소스: 프로그램을 남긴 카드는 다시 여는 두 길(switchTo · replaceAgent)이 거절하고, 창구 둘(재개 · 바꾸기)이 확인 · 정리를 먼저 기다린다');
  const tree = fs.readFileSync(path.join(ROOT, 'daemon', 'proctree.mjs'), 'utf8');
  ok(/\$null=\$p\.Handle;/.test(tree) && /\$p\.StartTime\.ToFileTimeUtc\(\)/.test(tree) && /\$p\.Kill\(\)/.test(tree), '소스: killExact 는 프로세스 핸들을 잡은 채 시작 시각을 대조한 뒤 그 핸들로 끝낸다');
  ok(/\$held\+=\$p;/.test(tree) && !/\$p\.Dispose\(\)/.test(tree) && /\$p\.Kill\(\);\('K\|'\+\$id\+'\|'\+\(& \$now\)\)/.test(tree), '소스: killExact 는 잡은 핸들을 끝까지 놓지 않고 끝낸 때를 함께 돌려준다(그때까지 그 번호가 남에게 넘어가지 않았다는 근거)');
  const main = fs.readFileSync(path.join(ROOT, 'app', 'main.js'), 'utf8');
  ok(/term\.onKey\(\(\{ key \}\) => \{ lastKey = key;/.test(main) && /const typed = lastKey !== null && lastKey === d;/.test(main) && /send\(typed \? \{ type: 'input', id: current, data: d, typed: true \} : \{ type: 'input', id: current, data: d \}\)/.test(main), '소스: 화면은 키 사건이 앞선 입력에만 "친 키" 표시를 단다(그 밖의 입력은 지금까지와 같은 꼴)');
  const at = main.indexOf('function dropNotice(m)'); const body = at < 0 ? '' : main.slice(at, main.indexOf('\n  }', at));
  ok(/m\.type === 'drop'\) dropNotice\(m\)/.test(main) && (body.match(/Dialog\.notice\(/g) || []).length === 2 && !/Dialog\.(alert|error|confirm|info)\(/.test(body), '소스: 화면은 말풍선으로만 알린다(창으로 막지 않는다)');
}

for (const pid of mineKids) if (pidAlive(pid)) taskkillTree(pid);
fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
