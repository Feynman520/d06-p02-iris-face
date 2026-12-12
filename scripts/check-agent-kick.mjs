// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// verify:agent-kick — 비서 CLI 업데이트 깨우기(2026-12-12) 영구 시험.
//   고장의 원형: 코덱스 새 판(새 모델이 든 판)이 나왔는데 창을 켜 둔 채 코덱스 대화를 열지 않아 CLI 가 옛 판에 머물렀고,
//   모델 목록도 함께 옛것이었다. 데몬이 한 시간마다 CLI 업데이트 도구를 깨우기만 한다(daemon/agentkick.mjs).
// 1~4절은 가짜 spawn · 가짜 타이머 · 임시 폴더로 본다 — 실제 CLI · 데몬 · 네트워크 · 업데이트 도구 접촉 0.
// 5절은 이 PC 에 깨울 도구가 실제로 있는지 자리만 본다(실행하지 않는다). 건너뛰기 = IRIS_VERIFY_NO_CLI=1
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { AgentUpdateKick, kickCommand, KICK_FIRST_MS, KICK_EVERY_MS, KICK_TIMEOUT_MS } from '../daemon/agentkick.mjs';
import { agentUpdaterPlace } from '../daemon/paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-akick-'));

// ───────── 가짜 부품 ─────────
const fakeChild = () => { const c = new EventEmitter(); c.killed = 0; c.kill = () => { c.killed += 1; }; return c; };
const fakeSpawn = () => { const calls = []; const fn = (cmd, args, opts) => { const child = fakeChild(); calls.push({ cmd, args, opts, child }); return child; }; fn.calls = calls; return fn; };
const fakeTimers = () => {
  const list = [];
  return { list,
    setTimer: (fn, ms) => { const t = { fn, ms, cleared: false, fired: false }; list.push(t); return t; },
    clearTimer: (t) => { if (t) t.cleared = true; },
    live: () => list.filter((t) => !t.cleared && !t.fired),
    fire: (t) => { t.fired = true; t.fn(); } };
};
const DEV = { kind: 'dev', file: 'C:\\somewhere\\codex-autoupdate.ps1' };
const INST = { kind: 'installed', file: 'C:\\somewhere\\updater\\agents.mjs' };
const mk = (over = {}) => {
  const logs = []; const spawnFn = fakeSpawn(); const timers = fakeTimers();
  const k = new AgentUpdateKick({ place: () => DEV, env: () => ({ PATH: 'x' }), log: (m) => logs.push(m), spawnFn, node: 'NODE.EXE',
    setTimer: timers.setTimer, clearTimer: timers.clearTimer, ...over });
  return { k, logs, spawnFn, timers };
};

// ───────── 1. 명령: 자리의 종류에 맞게 · 도구가 스스로 정한 "깨우기" 인자만 ─────────
{
  const d = kickCommand(DEV, { node: 'NODE.EXE' });
  ok(d && d.cmd === 'powershell.exe' && d.args.join(' ') === `-NoProfile -ExecutionPolicy Bypass -File ${DEV.file} -Hook`, `1-1 이 PC 자리(dev) = 코덱스 대화를 열 때와 같은 명령(-Hook) (${d && d.args.join(' ')})`);
  const i = kickCommand(INST, { node: 'NODE.EXE' });
  ok(i && i.cmd === 'NODE.EXE' && i.args.length === 2 && i.args[0] === INST.file && i.args[1] === '--kick', '1-2 설치한 PC 자리(installed) = 실행기가 부르던 것과 같은 명령(--kick)');
  ok(kickCommand(null) === null && kickCommand({ kind: 'dev' }) === null && kickCommand({ kind: 'other', file: 'x' }) === null && kickCommand({ kind: 'dev', file: '' }) === null, '1-3 자리가 없거나 모르는 종류면 명령 없음');
  const all = [...d.args, ...i.args].join(' ');
  ok(!/-Now\b|--apply|--force|install/i.test(all), '1-4 🔴 데몬이 설치를 직접 시키는 인자(-Now · --apply · --force)는 넘기지 않는다 — 판 고르기 · 설치는 도구의 몫');
}

// ───────── 2. 한 번 깨우기 ─────────
{
  const { k, logs, spawnFn, timers } = mk();
  ok(k.kick() === 'started' && spawnFn.calls.length === 1, '2-1 자리가 있으면 한 번 띄운다');
  const c0 = spawnFn.calls[0];
  ok(c0.opts.stdio === 'ignore' && c0.opts.windowsHide === true && c0.opts.cwd === os.tmpdir() && c0.opts.env.PATH === 'x' && !c0.opts.detached && !c0.opts.shell,
    '2-1 창 없이 · 출력 통로 없이 · 임시 폴더에서 · 세션과 같은 환경으로(셸을 거치지 않는다)');
  ok(timers.live().length === 1 && timers.live()[0].ms === KICK_TIMEOUT_MS, '2-1 시간 상한 타이머 하나');
  ok(k.kick() === 'busy' && spawnFn.calls.length === 1, '2-2 🔴 앞에 깨운 것이 안 끝났으면 겹쳐 띄우지 않는다');
  c0.child.emit('exit', 0);
  ok(k.child === null && timers.live().length === 0, '2-3 끝나면 자리와 시간 상한 타이머를 비운다');
  ok(k.kick() === 'started' && spawnFn.calls.length === 2, '2-3 끝난 뒤에는 다시 깨울 수 있다');
  spawnFn.calls[1].child.emit('exit', 0);
  ok(logs.length === 1 && /깨움/.test(logs[0]), `2-4 같은 글을 깨울 때마다 로그에 쌓지 않는다(${logs.length}줄)`);
  ok(!logs.join('\n').includes('somewhere'), '2-4 로그에는 파일 이름만(폴더 경로를 싣지 않는다)');
}
{
  const { k, logs, spawnFn } = mk();
  k.kick(); spawnFn.calls[0].child.emit('exit', 3);
  ok(k.child === null && logs.some((l) => l.startsWith('⚠') && l.includes('3')), '2-5 도구가 오류 코드로 끝나면 ⚠ 한 줄(데몬은 계속 간다)');
  k.kick(); spawnFn.calls[1].child.emit('error', new Error('ENOENT'));
  ok(k.child === null && logs.some((l) => l.includes('ENOENT')), '2-6 도구를 띄우지 못한 오류(error 사건)도 ⚠ 로 남기고 자리를 비운다');
}
{
  const { k, spawnFn, logs } = mk({ env: () => ({ IRIS_FACE_AGENT_KICK: '0' }) });
  ok(k.kick() === 'off' && spawnFn.calls.length === 0 && logs.length === 1, '2-7 끄기 스위치(IRIS_FACE_AGENT_KICK=0) = 띄우지 않음');
}
{
  const { k, spawnFn } = mk({ place: () => null });
  ok(k.kick() === 'none' && spawnFn.calls.length === 0, '2-8 🔴 업데이트 도구가 없는 PC = 아무것도 띄우지 않음');
  let r1, r2, threw = false;
  try {
    r1 = mk({ place: () => { throw new Error('boom'); } }).k.kick();
    r2 = mk({ spawnFn: () => { throw new Error('spawn EPERM'); } }).k.kick();
  } catch { threw = true; }
  ok(!threw && r1 === 'error' && r2 === 'error', '2-9 🔴 자리 찾기 · 띄우기가 실패해도 데몬으로 오류가 올라오지 않는다');
}
{
  // 자리는 매번 다시 묻는다 — 도구가 나중에 깔려도 다음 차례에 깨운다
  let place = null; const { k, spawnFn } = mk({ place: () => place });
  const a = k.kick(); place = INST; const b = k.kick();
  ok(a === 'none' && b === 'started' && spawnFn.calls[0].args[1] === '--kick', '2-10 도구가 나중에 깔리면 다음 차례부터 깨운다(자리를 굳혀 두지 않는다)');
}

// ───────── 3. 시간 상한: 그 자식만 ─────────
{
  const { k, spawnFn, timers, logs } = mk();
  k.kick();
  const c = spawnFn.calls[0].child; const killT = timers.live()[0];
  timers.fire(killT);
  ok(c.killed === 1 && k.child === null && logs.some((l) => l.includes('끝나지 않아')), '3-1 상한을 넘기면 방금 띄운 그 자식 하나만 끝내고 ⚠ 한 줄');
  c.emit('exit', 1);
  ok(k.child === null && k.kick() === 'started', '3-2 늦게 온 종료 사건이 다음 깨우기를 망치지 않는다');
  const src = fs.readFileSync(path.join(ROOT, 'daemon', 'agentkick.mjs'), 'utf8');
  ok(!/taskkill|Stop-Process|killTree|process\.kill\(/.test(src), '3-3 🔴 이름 · 가계도로 프로세스를 끝내는 코드 없음(자식 손잡이의 kill 하나뿐)');
}

// ───────── 4. 주기 · 자리 찾기 · 데몬 연결 ─────────
{
  ok(KICK_FIRST_MS === 3 * 60_000 && KICK_EVERY_MS === 60 * 60_000, '4-1 처음 = 데몬 시작 3분 뒤 · 그 뒤 = 한 시간마다');
  const { k, spawnFn, timers } = mk();
  k.start(); k.start();
  ok(timers.live().length === 1 && timers.live()[0].ms === KICK_FIRST_MS && spawnFn.calls.length === 0, '4-2 start() 는 바로 띄우지 않고 첫 타이머 하나만(두 번 불러도 하나)');
  timers.fire(timers.live()[0]);
  const next = timers.live().find((t) => t.ms === KICK_EVERY_MS);
  ok(spawnFn.calls.length === 1 && !!next, '4-2 첫 차례에 한 번 깨우고 한 시간 뒤 차례를 건다');
  spawnFn.calls[0].child.emit('exit', 0);
  timers.fire(next);
  ok(spawnFn.calls.length === 2 && timers.live().some((t) => t.ms === KICK_EVERY_MS), '4-2 그다음 차례도 이어진다');
  k.stop();
  ok(timers.live().length === 0, '4-3 stop() = 남은 타이머를 모두 거둔다');
  const before = spawnFn.calls.length; k.start();
  ok(timers.live().length === 0 && spawnFn.calls.length === before, '4-3 멈춘 뒤에는 다시 돌지 않는다');
}
{
  // 깨우기가 실패한 차례 뒤에도 다음 차례는 온다
  const { k, timers } = mk({ spawnFn: () => { throw new Error('x'); } });
  k.start(); timers.fire(timers.live()[0]);
  ok(timers.live().some((t) => t.ms === KICK_EVERY_MS), '4-4 실패한 차례 뒤에도 다음 차례가 걸린다');
  k.stop();
}
{
  const soul = path.join(tmp, 'soul'); const tools = path.join(soul, '_agent', 'shared', 'tools');
  const inj = { root: () => soul, tools: () => tools };
  ok(agentUpdaterPlace({}, inj) === null, '4-5 도구가 하나도 없는 PC = 자리 없음');
  const dev = path.join(soul, '_agent', 'claude', 'scripts', 'codex-autoupdate.ps1');
  fs.mkdirSync(path.dirname(dev), { recursive: true }); fs.writeFileSync(dev, '# fake\n');
  const p1 = agentUpdaterPlace({}, inj);
  ok(p1 && p1.kind === 'dev' && p1.file === dev, '4-5 이 PC 자리의 스크립트만 있으면 dev');
  const inst = path.join(tools, 'updater', 'agents.mjs');
  fs.mkdirSync(path.dirname(inst), { recursive: true }); fs.writeFileSync(inst, '// fake\n');
  const p2 = agentUpdaterPlace({}, inj);
  ok(p2 && p2.kind === 'installed' && p2.file === inst, '4-5 설치 패키지의 도구가 있으면 그것이 먼저(installed)');
  ok(agentUpdaterPlace({ IRIS_FACE_STATE: path.join(tmp, 'state') }, inj) === null, '4-6 🔴 시험 데몬(IRIS_FACE_STATE)은 도구가 있어도 자리 없음 — 시험이 진짜 CLI 를 업데이트하지 않는다');
  fs.rmSync(inst); fs.mkdirSync(inst); // 같은 이름의 폴더는 도구가 아니다
  const p3 = agentUpdaterPlace({}, inj);
  ok(p3 && p3.kind === 'dev', '4-7 같은 이름의 폴더는 도구로 치지 않는다');
}
{
  const server = fs.readFileSync(path.join(ROOT, 'daemon', 'server.mjs'), 'utf8');
  const kick = fs.readFileSync(path.join(ROOT, 'daemon', 'agentkick.mjs'), 'utf8');
  ok(/import \{ AgentUpdateKick \} from '\.\/agentkick\.mjs';/.test(server) && /agentUpdaterPlace/.test(server.split('\n').find((l) => l.includes("from './paths.mjs'")) || ''),
    '4-8 데몬이 모듈과 자리 함수를 불러온다');
  ok(/new AgentUpdateKick\(\{ place: \(\) => agentUpdaterPlace\(\), env: \(\) => childEnv\(\)/.test(server) && /agentKick\.start\(\);/.test(server) && /agentKick\.stop\(\)/.test(server),
    '4-8 🔴 데몬이 실제로 연결한다(자리 = paths 한 곳 · 환경 = 세션과 같은 것 · 시작 · 종료 때 멈춤)');
  const imports = [...kick.matchAll(/^import .* from '([^']+)';/gm)].map((m) => m[1]).sort().join(',');
  ok(imports === 'node:child_process,node:os,node:path', `4-9 🔴 깨우기 모듈은 세션 · 대화 기록 · 망 모듈을 불러오지 않는다(${imports})`);
  ok(!/\bfetch\(|https?:\/\/(?!feynman520\.github\.io)/.test(kick), '4-9 데몬 쪽 코드에는 바깥 주소 · 망 호출이 없다(새 판 확인은 도구가 한다)');
}

// ───────── 5. 이 PC: 깨울 도구가 실제로 있는가(자리만 본다 — 실행하지 않는다) ─────────
if (process.env.IRIS_VERIFY_NO_CLI === '1') console.log('SKIP 5 이 PC 의 실제 자리(IRIS_VERIFY_NO_CLI=1)');
else {
  const env = { ...process.env }; delete env.IRIS_FACE_STATE;
  let p = null, err = null; try { p = agentUpdaterPlace(env); } catch (e) { err = e; }
  ok(!err, `5-1 이 PC 에서 자리 찾기가 오류 없이 끝난다${err ? ` (${err.message})` : ''}`);
  if (p) {
    const c = kickCommand(p);
    ok(!!c && fs.statSync(p.file).isFile(), `5-2 이 PC 에서 깨울 도구 = ${p.kind} · ${path.basename(p.file)}`);
  } else console.log('INFO 5-2 이 PC 에는 깨울 업데이트 도구가 없음 — 데몬은 아무것도 하지 않는다');
}

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
