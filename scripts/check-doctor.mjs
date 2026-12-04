// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 설정 → IRIS Doctor(창 안 입구) 검사. 실 데몬(3458) · 진짜 IRIS Doctor(연결 카드 · 열쇠) · 진짜 탐색기는 건드리지 않는다. 사용: node scripts/check-doctor.mjs
//   1절 단위: 자리 찾기(없음 / 상함 / 있음 · 시험 데몬은 진짜 자리를 보지 않음) · 요약 다듬기(허용한 칸만) · 열기(한 번만 부름 · 겹친 요청 합침 · 연타 · 시간 초과 = 확인 못함 ·
//            답이 깨지면 시작 파일을 곧바로 · 시험 데몬은 곧바로 띄우지 않음) · 자식에게 열쇠 변수를 넘기지 않음
//   2절 정적: 묶음 · 목차 · 아이콘 · 네이티브 알림 없음 · 화면 글에 안쪽 이름 · 이모지 없음 · 창구는 같은 출처만 · 데몬이 Doctor 코드를 불러오지 않음
//   3절 시험 데몬(3463 = 가짜 Doctor 있음 · 3464 = 없음): 기능 표 · 요약에 계정 이름 없음 · 다른 출처 403 · 열기 한 번 · 없으면 404 ·
//       (playwright 있으면) 목차 줄 · 계정 줄 · 「복구 준비 미완료」 꼬리표 · 상태를 못 읽어도 열기 단추가 됨 · 페이지 오류 0
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log(`PASS ${n}`); } else { fail++; console.log(`FAIL ${n}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const D = await import(pathToFileURL(path.join(ROOT, 'daemon', 'doctor.mjs')).href);
const P = await import(pathToFileURL(path.join(ROOT, 'daemon', 'paths.mjs')).href);
const SECRET = 'sk-ant-oat01-' + 'Zz9'.repeat(20), MAIL = 'someone@example.com';

// ---- 가짜 Doctor: 받은 인자를 calls.jsonl 에 적고, behavior.json 이 시키는 대로 답한다 ----
const FAKE = [
  "import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';",
  "const here = path.dirname(fileURLToPath(import.meta.url)); const args = process.argv.slice(2);",
  // 표준 입력으로 받은 글(치료의 증상)은 받은 그대로 적어 둔다 — 명령 줄이 아니라 표준 입력으로 왔는지를 시험이 본다
  "let stdin = null; if (args.includes('--symptom-stdin')) { stdin = ''; process.stdin.setEncoding('utf8'); for await (const c of process.stdin) stdin += c; }",
  "fs.appendFileSync(path.join(here, 'calls.jsonl'), JSON.stringify({ args, stdin, env: Object.keys(process.env).filter((k) => /ANTHROPIC|OPENAI|CLAUDE|CODEX|TOKEN/i.test(k)), temp: process.env.TEMP || null }) + '\\n');",
  "let b = {}; try { b = JSON.parse(fs.readFileSync(path.join(here, 'behavior.json'), 'utf8')); } catch {}",
  "const m = b[args[0] === 'link' ? 'summary' : args[0] === 'connect' ? 'connect-' + args[1] : args[0] === 'treat' ? 'treat-' + args[1] : args[0]] || {};",
  "const out = (t) => process.stdout.write(t);",
  "if (m.stderr) process.stderr.write(m.stderr);",
  "if (m.mode === 'slow') await new Promise((r) => setTimeout(r, m.ms || 5000));",
  "if (m.mode === 'garbage') out('IRIS Doctor 가 깨졌습니다\\n');",
  "else if (m.mode === 'multi') out(JSON.stringify(m.json) + '\\n' + JSON.stringify(m.json) + '\\n');",
  "else if (m.mode === 'big') out('x'.repeat(20000) + '\\n');",
  "else if (m.mode === 'exit') process.exit(3);",
  "else out(JSON.stringify(m.json ?? {}) + '\\n');",
  '',
].join('\n');
function fakeDoctor({ start = true, program = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-dr-'));
  if (start) fs.writeFileSync(path.join(dir, 'IRIS Doctor.cmd'), '@echo off\r\n');
  if (program) fs.writeFileSync(path.join(dir, 'iris-doctor.mjs'), FAKE);
  const set = (b) => fs.writeFileSync(path.join(dir, 'behavior.json'), JSON.stringify(b));
  const calls = () => { try { return fs.readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  return { dir, set, calls, rm: () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} } };
}
// 2026-12-03 사용자 결정("계정 전체가 보이도록" — 창의 계정 띠): 요약에 계정 이름이 실린다(그 전에는 이름이 창 · 데몬을 거치지 않았다). 열쇠는 그대로 거치지 않는다.
const SUM_OK = { v: 1, protected: true, claude: { state: 'ready', okAt: '2026-11-26T05:43:33.058Z', failAt: null, daysLeft: 362, account: MAIL }, codex: { state: 'none', okAt: null, failAt: null, account: null } };
const SUM_NONE = { v: 1, protected: true, claude: { state: 'none', okAt: null, failAt: null, daysLeft: null, account: null }, codex: { state: 'none', okAt: null, failAt: null, account: null } };
/** 탐색기를 부르는 것은 가로채 적기만 하고, 나머지(node 자식)는 진짜로 띄운다 */
const spy = (seen, how = 'ok') => (exe, args, opt) => {
  if (!/explorer\.exe$/i.test(exe)) return spawn(exe, args, opt);
  seen.push({ exe, args, opt });
  const c = new EventEmitter(); c.unref = () => {};
  if (how === 'ok') { c.pid = 4242; setImmediate(() => c.emit('spawn')); } else setImmediate(() => c.emit('error', new Error('ENOENT'))); // 뜨지 못함은 나중에(비동기로) 알려 온다
  return c;
};

// ---------- 1) 단위 ----------
{
  const none = path.join(os.tmpdir(), 'iris-face-dr-none-' + process.pid);
  ok(P.doctorPlace({ IRIS_DOCTOR_DIR: none }) === null, '1 자리: 적어 준 폴더가 없으면 없음(진짜 자리로 넘어가지 않음)');
  ok(P.doctorPlace({ IRIS_FACE_STATE: os.tmpdir() }) === null, '1 자리: 시험 데몬은 따로 적어 주지 않으면 Doctor 없음');
  const a = fakeDoctor(), b = fakeDoctor({ program: false }), c = fakeDoctor({ start: false });
  ok(P.doctorPlace({ IRIS_DOCTOR_DIR: a.dir })?.broken === false, '1 자리: 시작 파일 + 프로그램 = 있음');
  ok(P.doctorPlace({ IRIS_DOCTOR_DIR: b.dir })?.broken === true && P.doctorPlace({ IRIS_DOCTOR_DIR: c.dir })?.broken === true, '1 자리: 둘 가운데 하나만 있으면 "없음"이 아니라 "상함"(입구를 숨기지 않는다)');

  const env = { ...process.env, ANTHROPIC_API_KEY: SECRET, OPENAI_API_KEY: SECRET, CLAUDE_CODE_OAUTH_TOKEN: SECRET, ANTHROPIC_BASE_URL: 'http://x' };
  const ce = D.childEnvFor(env);
  ok(!Object.keys(ce).some((k) => /ANTHROPIC|OPENAI|CLAUDE|TOKEN/i.test(k)) && ce.TEMP === process.env.TEMP && !!ce.SystemRoot, '1 자식 환경: 열쇠 · 연결 주소 변수는 넘기지 않고, 임시 폴더는 같게');

  // 요약 다듬기
  const dirty = { v: 1, protected: true, claude: { state: 'ready', okAt: '2026-11-26T05:43:33.058Z', failAt: `x ${MAIL}`, daysLeft: 362, account: MAIL, token: SECRET }, codex: { state: 'weird', okAt: '<script>', failAt: null, credit: 'x' }, extra: SECRET };
  const cl = D.cleanSummary(dirty), raw = JSON.stringify(cl);
  ok(cl.state === 'ok' && cl.claude.state === 'ready' && cl.claude.failAt === null && cl.codex.state === 'unknown' && cl.codex.okAt === null && !raw.includes(SECRET) && !raw.includes('script') && !raw.includes('token') && !raw.includes('extra'), '1 요약: 허용한 낱말 · 모양이 맞는 시각만(열쇠 · 엉뚱한 글 · 모르는 칸은 버림)');
  // 계정 이름: 연결이 있는 상태에서 이메일 모양일 때만 넘긴다(한 칸에만 — 다른 칸에 섞여 온 이름은 버려진다)
  ok(cl.claude.account === MAIL && raw.split(MAIL).length - 1 === 1 && cl.codex.account === null, '1 요약: 계정 이름은 제 칸 하나에만(시각 칸에 섞인 이름은 버림)');
  const acc = (account, state = 'ready') => D.cleanSummary({ v: 1, claude: { state, account }, codex: { state: 'none', account: MAIL } });
  ok(['<b>x@y.z</b>', 'no-at-sign', 'two@@x.y', 'has space@x.y', 'a@', '@b', `${'a'.repeat(260)}@x.y`, 'tab\t@x.y', 'q"uote@x.y', 42, null, { evil: 1 }, [MAIL]].every((v) => acc(v).claude.account === null), '1 요약: 이메일 모양이 아닌 이름(꺾쇠 · 빈칸 · 따옴표 · @ 둘 · 너무 긴 글 · 글이 아님)은 넘기지 않음');
  ok(acc(MAIL).codex.account === null && acc(MAIL, 'none').claude.account === null && acc(MAIL, 'unreadable').claude.account === null && acc(MAIL, 'weird').claude.account === null && ['card', 'failed', 'expired'].every((st) => acc(MAIL, st).claude.account === MAIL), '1 요약: 연결이 없는 상태(없음 · 못 읽음 · 모름)에는 이름을 붙이지 않음');
  ok(D.cleanSummary({ v: 1, busy: true }).state === 'busy' && D.cleanSummary(null) === null && D.cleanSummary([1]) === null && D.cleanSummary({ v: 1 }) === null, '1 요약: 바쁨 · 모양이 틀리면 없음');
  // 코덱스 검토 지적(2바퀴): 문법은 맞지만 계정 칸이 비었거나 글자인 답을 "정상으로 읽었다"고 하지 않는다
  ok([{ v: 1, claude: {}, codex: {} }, { v: 1, claude: 'ready', codex: 'none' }, { v: 1, claude: { state: 'ready' }, codex: {} }, { v: 1, claude: { state: 1 }, codex: { state: 'none' } }, { v: 1, claude: [], codex: { state: 'none' } }].every((j) => D.cleanSummary(j) === null), '1 요약: 계정 칸이 제 모양(객체 + 상태 낱말)이 아니면 없음(= 확인 못함)');

  const logs = [], seen = [];
  const gate = (f, extra = {}) => new D.DoctorGate({ log: (m) => logs.push(m), place: () => P.doctorPlace({ IRIS_DOCTOR_DIR: f.dir }), spawnFn: spy(seen), env, ...extra });

  // 상태
  a.set({ summary: { json: { ...SUM_OK, claude: { ...SUM_OK.claude, token: SECRET } }, stderr: `오류 ${SECRET}` } });
  let g = gate(a);
  let s = await g.status();
  ok(s.state === 'ok' && s.claude.state === 'ready' && s.claude.daysLeft === 362 && s.claude.account === MAIL && !JSON.stringify(s).includes(SECRET), '1 상태: 요약을 읽음(계정 이름은 있고 열쇠는 없음)');
  ok(a.calls().length === 1 && a.calls()[0].args.join(' ') === 'link summary' && a.calls()[0].env.length === 0, '1 상태: `link summary` 로 한 번 · 자식에 열쇠 변수 없음');
  await g.status(); ok(a.calls().length === 1, '1 상태: 30초 안에는 다시 부르지 않음');
  await g.status({ fresh: true }); ok(a.calls().length === 2, '1 상태: fresh 면 다시 읽음');
  for (const [mode, name] of [['garbage', '깨진 글'], ['multi', '여러 줄'], ['big', '너무 긴 글'], ['exit', '답 없이 끝남']]) {
    a.set({ summary: { mode, json: SUM_OK } });
    ok((await gate(a).status()).state === 'unknown', `1 상태: ${name} = "확인 못함"("연결 안 됨"이 아님)`);
  }
  a.set({ summary: { mode: 'slow', ms: 4000, json: SUM_OK } });
  let t0 = Date.now(); s = await gate(a, { statusMs: 600 }).status();
  ok(s.state === 'unknown' && Date.now() - t0 < 3000, '1 상태: 느리면 상한에서 끊고 "확인 못함"');
  a.set({ summary: { json: { v: 1, busy: true } } });
  ok((await gate(a).status()).state === 'busy', '1 상태: 연결 작업 중이면 "바쁨"');

  // 열기
  fs.rmSync(path.join(a.dir, 'calls.jsonl'), { force: true });
  a.set({ open: { json: { ok: true, others: 2, pid: 4321, path: 'C:\\x' } } });
  g = gate(a);
  const three = await Promise.all([g.open(), g.open(), g.open()]);
  ok(three.every((r) => r.ok === true && r.others === 2) && JSON.stringify(three[0]) === '{"ok":true,"others":2}', '1 열기: 성공 — 허용한 칸만(번호 · 경로 없음)');
  ok(a.calls().length === 1 && a.calls()[0].args.join(' ') === 'open', '1 열기: 겹친 요청 셋 = 자식 한 번(`open`)');
  const again = await g.open();
  ok(again.repeated === true && a.calls().length === 1, '1 열기: 끝난 뒤 5초 안의 연타는 부르지 않고 같은 답');
  ok(seen.length === 0, '1 열기: Doctor 가 답하면 데몬이 탐색기를 직접 부르지 않음');
  a.set({ open: { json: { ok: false, why: 'no-response', others: 0 } } });
  ok((await gate(a).open()).why === 'unconfirmed', '1 열기: 띄웠는데 표시가 없음 = "확인 못함"(열렸을 수 있다)');
  a.set({ open: { mode: 'slow', ms: 5000, json: { ok: true, others: 0 } } });
  t0 = Date.now(); let r = await gate(a, { openMs: 700 }).open();
  ok(r.ok === false && r.why === 'unconfirmed' && Date.now() - t0 < 3000 && seen.length === 0, '1 열기: 느리면 상한에서 자식만 끊고 "확인 못함"(곧바로 다시 띄우지 않음 — 창이 둘 뜨지 않게)');
  a.set({ open: { json: { ok: false, why: 'start-file-missing' } } });
  ok((await gate(a).open()).why === 'start-file-missing', '1 열기: 시작 파일 없음을 그대로 알림');
  // Doctor 프로그램이 깨져 답하지 못함 → 시작 파일을 탐색기에 곧바로(인자 하나 · shell 없음)
  a.set({ open: { mode: 'garbage' } });
  r = await gate(a, { direct: true }).open();
  ok(r.ok === true && r.direct === true && seen.length === 1 && seen[0].args.length === 1 && seen[0].args[0] === path.join(a.dir, 'IRIS Doctor.cmd') && seen[0].opt.shell === false, '1 열기: 답이 깨지면 시작 파일을 탐색기에 곧바로(인자 하나)');
  ok((await gate(a, { direct: false }).open()).why === 'failed' && seen.length === 1, '1 열기: 시험 데몬은 탐색기를 부르지 않음');
  r = await gate(b, { direct: true }).open();
  ok(r.ok === true && r.direct === true && seen.length === 2, '1 열기: 프로그램 파일이 없어도 시작 파일이 있으면 연다(시작 파일이 안내를 띄운다)');
  ok((await gate(c, { direct: true }).open()).ok === false, '1 열기: 시작 파일이 없으면 열지 못함을 알림');
  ok((await gate(b).status()).state === 'unknown' && gate(b).public().broken === true, '1 상함: 상태는 "확인 못함" · 기능 표에 broken');
  // 코덱스 검토 지적: 탐색기가 뜨지 못한 것(나중에 오는 오류)을 "띄웠다"고 하지 않는다
  const seenBad = [];
  r = await new D.DoctorGate({ log: (m) => logs.push(m), place: () => P.doctorPlace({ IRIS_DOCTOR_DIR: b.dir }), spawnFn: spy(seenBad, 'error'), env, direct: true }).open();
  ok(r.ok === false && r.why === 'spawn' && seenBad.length === 1, '1 열기: 탐색기가 뜨지 못하면(비동기 오류) 성공이 아님');
  // 코덱스 검토 지적: 프로그램 파일이 없을 때 읽은 "확인 못함"에 붙박이지 않는다 — 파일이 돌아오면 다시 읽는다
  const gb = gate(b);
  ok((await gb.status()).state === 'unknown' && (await gb.status({ fresh: true })).state === 'unknown', '1 상태: 프로그램 파일이 없으면 "확인 못함"');
  fs.writeFileSync(path.join(b.dir, 'iris-doctor.mjs'), FAKE); b.set({ summary: { json: SUM_OK } });
  ok((await gb.status({ fresh: true })).state === 'ok' && b.calls().length === 1, '1 상태: 프로그램 파일이 돌아온 뒤 다시 읽으면 새 상태');
  const allLogs = logs.join('\n');
  ok(logs.length > 0 && !allLogs.includes(a.dir) && !allLogs.includes(SECRET) && !allLogs.includes(MAIL) && !allLogs.includes('@') && !/[A-Za-z]:\\/.test(allLogs), `1 로그: 결과 낱말만(경로 · 열쇠 · 계정 이름 없음) — ${logs.slice(0, 3).join(' / ')}`);
  a.rm(); b.rm(); c.rm();
}

// ---------- 1b) 단위: 검진표 · 기록 ----------
// 묶음 이름과 name · say · more = Doctor 가 함께 주는 쉬운 말(2026-11-26). 셋째 항목은 일부러 쉬운 말 없이 둔다(옛 Doctor — 화면이 원래 글로 물러나는지 본다).
const G = [{ id: 'relay', title: 'IRIS Gate' }, { id: 'programs', title: '프로그램' }, { id: 'keys', title: '로그인' }];
const CK = (findings, extra = {}) => ({ ok: true, at: '2026-11-26T07:24:13.057Z', recorded: true, id: '20261126-072413-9cb7eb', groups: G, findings, ...extra });
const CK_BAD = CK([
  { id: 'relay.listening', group: 'relay', title: '중계기가 켜져 있는가', state: 'bad', summary: '꺼져 있습니다(포트 3456 에 아무도 없음).', name: 'IRIS Gate', say: 'IRIS Gate가 응답하지 않습니다', more: 'AI 계정과 이어 주는 문입니다. 꺼져 있으면 요청을 보낼 수 없습니다.' },
  { id: 'relay.owner', group: 'relay', title: '포트 주인이 중계기인가', state: 'ok', summary: '중계기 프로그램입니다(PID 19112).', name: 'IRIS Gate 자리', say: '제자리에 있습니다' },
  { id: 'programs.codex', group: 'programs', title: '코덱스 프로그램', state: 'bad', summary: '실제 프로그램이 없습니다.' },
  { id: 'keys.claude-longkey', group: 'keys', title: '클로드 1년 열쇠', state: 'ok', summary: '만료까지 362일 남았습니다.', name: 'Claude 로그인', say: '362일 남았습니다' },
]);
const CK_OK = CK([{ id: 'relay.owner', group: 'relay', title: '포트 주인이 중계기인가', state: 'ok', summary: '중계기 프로그램입니다.' }, { id: 'keys.claude-longkey', group: 'keys', title: '클로드 1년 열쇠', state: 'ok', summary: '만료까지 362일 남았습니다.' }]);
const RECS = { v: 1, ok: true, items: [{ at: '2026-11-26T07:24:13.057Z', kind: 'checkup', from: 'window', okCount: 2, warn: 0, bad: 2, account: MAIL }, { at: '2026-11-26T06:03:45.000Z', kind: 'treat-end', outcome: 'resolved', case: 'x' }, { at: 'nope', kind: 'checkup' }, { at: '2026-11-26T05:43:33.058Z', kind: 'weird' }] };
{
  const dirty = CK([{ id: 'relay.owner', group: 'relay', title: 'T'.repeat(500), state: 'ok', summary: `중계기 프로그램입니다(PID 19112). ${'x'.repeat(900)}`, detail: SECRET, source: 'C:\\Users\\x' }, { id: 'BAD ID', group: 'relay', title: 'x', state: 'ok', summary: '' }, { id: 'keys.x', group: 'nogroup', title: 'x', state: 'ok', summary: '' }, { id: 'keys.y', group: 'keys', title: 'x', state: 'exploded', summary: '' }], { token: SECRET });
  const c = D.cleanCheckup(dirty), raw = JSON.stringify(c);
  ok(c.findings.length === 1 && c.findings[0].title.length === 120 && c.findings[0].summary.length === 300 && !raw.includes('PID') && !raw.includes(SECRET) && !raw.includes('detail') && !raw.includes('Users'), '1 검진표: 허용한 칸 · 길이만(번호 · 자세한 칸 · 경로 · 모르는 항목은 버림)');
  ok(D.cleanCheckup({ ok: false, why: 'timeout' }) === null && D.cleanCheckup(CK([])) === null && D.cleanCheckup({ ok: true, findings: 'x', groups: [] }) === null, '1 검진표: 실패 · 빈 표 · 틀린 모양은 없음');
  // 쉬운 말(name · say · more): 글일 때만 · 길이를 잘라 · 번호는 빼고 싣는다. 없으면 싣지 않는다(화면이 원래 글로 물러난다)
  const pl = D.cleanCheckup(CK([{ id: 'relay.owner', group: 'relay', title: 't', state: 'ok', summary: 's', name: 'N'.repeat(99), say: `제자리(PID 19112) ${'y'.repeat(300)}`, more: { evil: 1 } }, { id: 'keys.a', group: 'keys', title: 't', state: 'ok', summary: 's' }])).findings;
  ok(pl[0].name.length === 40 && pl[0].say.length === 120 && !pl[0].say.includes('PID') && !('more' in pl[0]) && !('name' in pl[1]) && !('say' in pl[1]), '1 검진표: 쉬운 말은 글일 때만 · 길이 안에서 · 번호 없이(없으면 싣지 않음)');
  const rc = RECS.items.map(D.cleanRecord);
  ok(rc[0] && !('account' in rc[0]) && rc[0].bad === 2 && rc[1].outcome === 'resolved' && !('case' in rc[1]) && rc[2] === null && rc[3] === null, '1 기록: 허용한 칸만 · 시각 · 종류가 틀린 줄은 버림');

  const f = fakeDoctor(), logs = [];
  const gate = (extra = {}) => new D.DoctorGate({ log: (m) => logs.push(m), place: () => P.doctorPlace({ IRIS_DOCTOR_DIR: f.dir }), env: process.env, direct: false, ...extra });
  f.set({ checkup: { json: CK_BAD }, records: { json: RECS } });
  let g = gate();
  const three = await Promise.all([g.checkup(), g.checkup(), g.checkup()]);
  ok(three.every((r) => r.ok && r.findings.length === 4 && r.recorded === true) && f.calls().length === 1 && f.calls()[0].args.join(' ') === 'checkup --from window' && f.calls()[0].env.length === 0, '1 검진: 겹친 요청 셋 = Doctor 한 번(`checkup --from window`) · 자식에 열쇠 변수 없음');
  await g.checkup(); ok(f.calls().length === 1, '1 검진: 1분 안에는 같은 검진표를 다시 줌');
  await g.checkup({ fresh: true }); ok(f.calls().length === 2, '1 검진: 「다시 검진」 = 새로 돈다');
  // 코덱스 검토 지적(2바퀴): Doctor 가 "장부를 읽지 못했다"(ok:false)고 하면 "기록 없음"으로 바꾸지 않는다
  f.set({ checkup: { json: CK_BAD }, records: { json: { v: 1, ok: false, items: [] } } });
  ok((await g.records()).ok === false, '1 기록 읽기: 읽지 못함은 읽지 못함으로(빈 기록이 아님)');
  f.set({ checkup: { json: CK_BAD }, records: { json: { v: 1, ok: true, items: [] } } });
  const empty = await g.records(); ok(empty.ok === true && empty.items.length === 0, '1 기록 읽기: 아직 기록이 없음 = ok + 빈 목록');
  f.set({ checkup: { json: CK_BAD }, records: { json: RECS } });
  const r1 = await g.records();
  ok(r1.ok && r1.items.length === 2 && !JSON.stringify(r1).includes(MAIL), '1 기록 읽기: 장부의 줄(계정 이름 없음)');
  for (const [mode, name, why] of [['garbage', '깨진 글', 'failed'], ['exit', '답 없이 끝남', 'failed']]) { f.set({ checkup: { mode } }); const r = await gate().checkup(); ok(r.ok === false && r.why === why, `1 검진: ${name} = 실패(정상이라고 하지 않음)`); }
  f.set({ checkup: { json: { ok: false, why: 'timeout' } } }); ok((await gate().checkup()).why === 'timeout', '1 검진: Doctor 쪽 시간 초과를 그대로 알림');
  f.set({ checkup: { mode: 'slow', ms: 4000, json: CK_OK } });
  const t1 = Date.now(), slow = await gate({ checkMs: 600 }).checkup();
  ok(slow.ok === false && slow.why === 'timeout' && Date.now() - t1 < 3000, '1 검진: 느리면 상한에서 끊음');
  const g2 = gate(); f.set({ checkup: { mode: 'garbage' } }); await g2.checkup(); f.set({ checkup: { json: CK_OK } });
  ok((await g2.checkup()).ok === true, '1 검진: 실패한 검진표는 붙들어 두지 않음(다음에 새로 돈다)');
  ok(logs.some((l) => /^doctor checkup: ok findings=4 recorded=true$/.test(l)) && !logs.join('\n').includes(f.dir), '1 로그: 결과 낱말과 수만');
  f.rm();
}

// ---------- 1c) 단위: 창 안 계정 연결(2026-12-04 — 터미널 없이 브라우저로) ----------
// Doctor 의 `connect start|status|cancel|reopen` 을 가짜로 받고, 클로드 열쇠 발급은 가짜 손잡이(keys)로 받는다 — 실제 로그인 · 실제 브라우저 · 실제 열쇠 접촉 0.
const ST = (o) => ({ v: 1, state: 'idle', service: null, mode: null, why: null, left: null, at: '2026-12-04T00:00:00.000Z', age: null, ...o });
{
  // 상태 다듬기: 닫힌 낱말 · 정수만
  const c1 = D.cleanConnect(ST({ state: 'waiting', service: 'codex', mode: 'link', left: 840, age: 3, url: 'https://login.example/x', account: MAIL, id: '1-a', pid: 4321 })), raw1 = JSON.stringify(c1);
  ok(JSON.stringify(Object.keys(c1).sort()) === '["age","left","mode","service","state","why"]' && c1.left === 840 && c1.age === 3 && !raw1.includes('http') && !raw1.includes('@') && !raw1.includes('4321'), '1c 연결 상태: 허용한 칸만(주소 · 계정 이름 · 번호는 버림)');
  ok(D.cleanConnect(ST({ state: 'failed', service: 'claude', why: 'rm -rf <b>' })).why === 'failed' && D.cleanConnect(ST({ state: 'failed', service: 'claude', why: 'probe-auth' })).why === 'probe-auth' && D.cleanConnect(ST({ state: 'linked', service: 'claude', why: 'timeout', left: 5 })).why === null && D.cleanConnect(ST({ state: 'linked', service: 'claude', left: 5 })).left === null, '1c 연결 상태: 까닭은 닫힌 목록의 낱말만(실패일 때만) · 남은 시간은 승인을 기다릴 때만');
  ok(D.cleanConnect(ST({ state: 'exploded', service: 'codex' })) === null && D.cleanConnect(ST({ state: 'waiting', service: 'gemini' })) === null && D.cleanConnect(null) === null && D.cleanConnect([1]) === null && D.cleanConnect(ST({})).state === 'idle' && D.cleanConnect(ST({ state: 'waiting', service: 'codex', left: -1, age: 'x' })).left === null, '1c 연결 상태: 모르는 상태 · 모르는 서비스 · 틀린 모양은 없음 · 틀린 수는 비움');

  const f = fakeDoctor(), logs = [];
  const env = { ...process.env, ANTHROPIC_API_KEY: SECRET, CLAUDE_CODE_OAUTH_TOKEN: SECRET };
  const gate = (extra = {}) => new D.DoctorGate({ log: (m) => logs.push(m), place: () => P.doctorPlace({ IRIS_DOCTOR_DIR: f.dir }), env, direct: false, ...extra });
  const callsOf = (sub) => f.calls().filter((c) => c.args[0] === 'connect' && c.args[1] === sub);
  // 코덱스: 시작 → Doctor 를 한 번 부른다
  f.set({ 'connect-start': { json: { v: 1, ok: true, state: 'waiting', service: 'codex', url: 'https://x' } }, 'connect-status': { json: ST({ state: 'waiting', service: 'codex', mode: 'link', left: 899, age: 0 }) }, 'connect-cancel': { json: { v: 1, ok: true } }, 'connect-reopen': { json: { v: 1, ok: false } }, summary: { json: SUM_OK } });
  let g = gate();
  let r = await g.connect('codex');
  ok(JSON.stringify(r) === '{"ok":true,"state":"waiting"}' && callsOf('start').length === 1 && callsOf('start')[0].args.join(' ') === 'connect start codex --mode link' && callsOf('start')[0].env.length === 0, '1c 시작(코덱스): `connect start codex --mode link` 한 번 · 답은 상태 낱말만 · 자식에 열쇠 변수 없음');
  ok((await g.connect('gemini')).ok === false && (await g.connect('codex', { mode: 'rm' })).ok === false && callsOf('start').length === 1, '1c 시작: 모르는 서비스 · 방식은 Doctor 를 부르지 않고 거절');
  r = await g.connect('claude', { mode: 'verify' });
  ok(callsOf('start')[1].args.join(' ') === 'connect start claude --mode verify', '1c 시작(확인만): `--mode verify`');
  const s1 = await g.connectStatus();
  ok(s1.state === 'waiting' && s1.service === 'codex' && s1.left === 899 && callsOf('status').length === 1, '1c 상태: `connect status` 를 읽음');
  const two = await Promise.all([g.connectStatus(), g.connectStatus()]);
  ok(two[0] === two[1] && callsOf('status').length === 2, '1c 상태: 겹친 요청은 하나로');
  ok((await g.connectCancel()).ok === true && (await g.connectReopen()).ok === false && callsOf('cancel').length === 1 && callsOf('reopen').length === 1, '1c 취소 · 다시 열기: Doctor 의 답(ok)을 그대로');
  // 끝나면(진행 중 → 끝) 계정 요약의 보관을 비운다 — 「연결됨」을 본 화면이 옛 요약을 받지 않게
  await g.status(); const n0 = f.calls().filter((c) => c.args[0] === 'link').length;
  f.set({ 'connect-status': { json: ST({ state: 'linked', service: 'codex', mode: 'link', age: 0 }) }, summary: { json: SUM_OK } });
  await g.connectStatus(); await g.status();
  ok(f.calls().filter((c) => c.args[0] === 'link').length === n0 + 1, '1c 상태: 일이 끝난 것을 보면 계정 요약을 새로 읽게 한다');
  // 읽지 못함 = unknown(끊겼다고도 · 없다고도 하지 않는다)
  for (const mode of ['garbage', 'exit']) { f.set({ 'connect-status': { mode } }); ok((await gate().connectStatus()).state === 'unknown', `1c 상태: 답이 깨지면(${mode}) "모름" — 화면은 앞의 상태를 그대로 둔다`); }
  // 시작이 느리면: 일꾼이 떴는지 모른다 — 실패라고 하지 않고 상태를 이어 보게 한다
  f.set({ 'connect-start': { mode: 'slow', ms: 4000, json: { v: 1, ok: true, state: 'waiting' } } });
  const t0 = Date.now(); r = await gate({ connectMs: 600 }).connect('codex');
  ok(r.ok === true && r.state === 'starting' && Date.now() - t0 < 3000, '1c 시작: 느리면 상한에서 끊고 "준비 중"(상태를 이어 본다)');
  f.set({ 'connect-start': { mode: 'garbage' } }); ok((await gate().connect('codex')).why === 'failed', '1c 시작: 답이 깨지면 실패');
  for (const why of ['busy', 'treating', 'no-card']) { f.set({ 'connect-start': { json: { v: 1, ok: false, why } } }); r = await gate().connect('codex'); ok(r.ok === false && r.why === why && !('needKey' in r), `1c 시작: 거절의 까닭을 그대로(${why})`); }
  f.set({ 'connect-start': { json: { v: 1, ok: false, why: '<script>' } } }); ok((await gate().connect('codex')).why === 'failed', '1c 시작: 모르는 까닭 낱말은 내보내지 않음');

  // 클로드: IRIS 에 쓸 열쇠가 없다 → needKey(화면이 물은 뒤 issue 를 붙여 다시 부른다)
  const keyLog = []; let settle = null;
  const keys = { issue: (o) => { keyLog.push(['issue', o.priv, o.timeoutSec]); return { ok: true, done: new Promise((res) => { settle = res; }) }; }, cancel: () => { keyLog.push(['cancel']); settle?.({ ok: false, why: 'cancelled' }); } };
  f.set({ 'connect-start': { json: { v: 1, ok: false, why: 'no-iris-key' } }, 'connect-status': { json: ST({}) } });
  r = await gate({ keys }).connect('claude');
  ok(r.ok === false && r.why === 'no-iris-key' && r.needKey === true && keyLog.length === 0, '1c 클로드: 쓸 열쇠가 없으면 needKey(묻기 전에는 발급을 시작하지 않는다)');
  ok((await gate().connect('claude')).needKey === false && (await gate().connect('claude', { issue: 'key' })).why === 'no-tool', '1c 클로드: 열쇠를 받는 도구가 없는 PC = needKey 아님 · 발급 요청은 "여기서는 못 함"');
  r = await gate({ keys }).connect('codex', { issue: 'private' });
  ok(keyLog.length === 0, '1c 코덱스에는 열쇠 발급을 붙이지 않는다');
  // 발급 → 받는 동안 상태 = 승인 기다림 → 받으면 곧바로 Doctor 연결
  const n1 = callsOf('start').length;
  g = gate({ keys });
  r = await g.connect('claude', { issue: 'key' });
  let st = await g.connectStatus();
  ok(r.ok === true && r.state === 'waiting' && JSON.stringify(keyLog[0].slice(0, 2)) === '["issue",false]' && keyLog[0][2] > 880 && st.state === 'waiting' && st.service === 'claude' && st.left > 880 && callsOf('start').length === n1, '1c 클로드(열쇠 받기): 브라우저 승인을 기다림 — Doctor 는 아직 부르지 않음');
  ok((await g.connect('codex')).why === 'busy', '1c 클로드(열쇠 받기): 그동안 다른 연결은 "바쁨"');
  // 다시 열기 = 받던 것을 그만두고 같은 방식으로 새로
  ok((await g.connectReopen()).ok === true, '1c 클로드(열쇠 받기): 다시 열기 접수'); await sleep(50);
  ok(keyLog.map((k) => k[0]).join(',') === 'issue,cancel,issue' && (await g.connectStatus()).state === 'waiting', '1c 클로드(열쇠 받기): 다시 열기 = 그만두고 새로 받기(상태는 계속 승인 기다림)');
  f.set({ 'connect-start': { json: { v: 1, ok: true, state: 'verifying', service: 'claude' } }, 'connect-status': { json: ST({ state: 'verifying', service: 'claude', mode: 'link', age: 0 }) } });
  settle({ ok: true });
  for (let i = 0; i < 60; i++) { await sleep(100); st = await g.connectStatus(); if (st.state === 'verifying') break; } // 정해진 시간이 아니라 "넘어갈 때까지 최대 6초"
  ok(callsOf('start').length === n1 + 1 && callsOf('start').at(-1).args.join(' ') === 'connect start claude --mode link' && st.state === 'verifying', '1c 클로드(열쇠 받기): 받으면 곧바로 `connect start claude` → 상태는 Doctor 의 것');
  // 취소 = 우리가 띄운 발급만 그만둔다 → 상태 = 취소(Doctor 는 부르지 않음)
  keyLog.length = 0; f.set({ 'connect-status': { json: ST({}) } });
  g = gate({ keys }); await g.connect('claude', { issue: 'private' });
  ok(keyLog[0][1] === true, '1c 클로드(바꾸기): 시크릿 창으로 받는다');
  const n2 = callsOf('start').length;
  ok((await g.connectCancel()).ok === true, '1c 클로드(열쇠 받기): 취소 접수'); await sleep(50);
  st = await g.connectStatus();
  ok(st.state === 'cancelled' && st.service === 'claude' && callsOf('start').length === n2 && callsOf('cancel').length === 1, '1c 클로드(열쇠 받기): 취소하면 "취소됨" — Doctor 연결을 시작하지 않는다');
  // 발급 실패 · 시간 초과
  g = gate({ keys }); await g.connect('claude', { issue: 'key' }); settle({ ok: false, why: 'timeout' }); await sleep(50);
  st = await g.connectStatus(); ok(st.state === 'failed' && st.why === 'timeout', '1c 클로드(열쇠 받기): 승인 시간이 지나면 실패(timeout)');
  g = gate({ keys }); await g.connect('claude', { issue: 'key' }); settle({ ok: false, why: 'failed' }); await sleep(50);
  st = await g.connectStatus(); ok(st.state === 'failed' && st.why === 'key-failed', '1c 클로드(열쇠 받기): 받지 못하면 실패(key-failed)');
  ok((await gate({ keys: { issue: () => ({ ok: false, why: 'busy' }), cancel() {} } }).connect('claude', { issue: 'key' })).why === 'busy', '1c 클로드(열쇠 받기): 다른 갱신이 도는 중이면 "바쁨"');
  const all = logs.join('\n');
  ok(logs.some((l) => l === 'doctor connect: codex link waiting') && logs.some((l) => /^doctor connect: claude key (start|cancelled|failed)/.test(l)) && !all.includes(f.dir) && !all.includes(SECRET) && !all.includes('@') && !/https?:/.test(all), `1c 로그: 결과 낱말만(경로 · 열쇠 · 계정 이름 · 주소 없음) — ${logs.slice(0, 2).join(' / ')}`);
  f.rm();
}

// ---------- 1d) 단위: 창 안 치료(2026-12-04 — 걸음 띠 + 지금 걸음 한 장 · 증상을 적는 한 줄 칸) ----------
// Doctor 의 `treat start|status|answer|stop` 을 가짜로 받는다 — 실제 살펴보기 · 실제 에이전트 · 실제 처방 접촉 0.
const SYM = '코덱스 대화가 5분쯤 지나면 끊겨요';
const TS = (o) => ({ v: 1, state: 'idle', agent: null, left: null, since: null, plan: null, items: [], result: null, why: null, stopping: false, symptom: false, at: '2026-12-04T00:00:00.000Z', age: null, ...o });
const T_PLAN = { items: [
  { key: 'relay-start', kind: 'rx', agent: null, title: '꺼진 IRIS Gate 켜기', cause: 'IRIS Gate 프로그램이 꺼져 있습니다.', certainty: 'confirmed', does: ['파일을 바꾸지 않고 프로그램을 켭니다.'], alt: [], impact: '열려 있는 대화를 끊지 않습니다.', ends: false },
  { key: 'agent', kind: 'agent', agent: 'claude', title: 'Claude 가 직접 고칩니다', cause: '코덱스 설정 파일의 한 줄이 옛 자리를 가리킵니다.', certainty: 'likely', does: ['그 줄을 지금 자리로 고칩니다.'], alt: ['설정 파일을 처음 값으로 되돌립니다.'], impact: '새로 여는 코덱스 대화부터 적용됩니다.', ends: true },
], human: ['공유기를 껐다 켜 주세요'], notes: [], max: 4 };
const T_FIND = TS({ state: 'finding', agent: 'claude', since: 130, age: 1, symptom: true });
const T_ASK = TS({ state: 'asking', agent: 'claude', left: 840, plan: T_PLAN, age: 1 });
const T_RUN = TS({ state: 'treating', agent: 'claude', since: 200, plan: T_PLAN, age: 1, items: [
  { key: 'relay-start', title: '꺼진 IRIS Gate 켜기', state: 'done', outcome: 'resolved', note: 'IRIS Gate 가 답합니다.', did: ['프로그램을 켰습니다.'], attempt: null, max: null, agent: null, since: null },
  { key: 'agent', title: 'Claude 가 직접 고칩니다', state: 'run', outcome: null, note: '', did: [], attempt: 1, max: 4, agent: 'claude', since: 185 },
] });
const T_RES = (o = {}) => ({ outcome: 'resolved', halted: null, items: [
  { key: 'relay-start', title: '꺼진 IRIS Gate 켜기', outcome: 'resolved', note: 'IRIS Gate 가 답합니다.', did: ['프로그램을 켰습니다.'] },
  { key: 'agent', title: 'Claude 가 직접 고침', outcome: 'resolved', note: '', did: ['코덱스 설정 파일의 한 줄을 고쳤습니다.'] },
], pending: [], still: [], stale: false, human: [], notes: [], ...o });
const T_DONE = TS({ state: 'done', agent: 'claude', plan: T_PLAN, age: 2, result: T_RES() });
{
  // 상태 다듬기: 닫힌 낱말 · 정수 · 길이를 자른 글만 — 기록의 자리 · 번호 · 적은 증상 · 모르는 칸은 버린다
  const dirty = { ...T_ASK, id: '1-a', pid: 4321, record: 'C:\\Users\\x\\records\\c-1', text: SYM, token: SECRET, symptom: SYM,
    plan: { ...T_PLAN, path: 'C:\\x', items: [{ ...T_PLAN.items[0], title: 'T'.repeat(300), cause: `줄\n바꿈\t탭 ${'c'.repeat(400)}`, file: 'C:\\Users\\x', does: ['a', 42, 'b'.repeat(500)] }, { ...T_PLAN.items[1], key: 'BAD KEY' }, { key: 'k2', title: '' }, { ...T_PLAN.items[1], certainty: 'sure', agent: 'gemini' }] } };
  const c1 = D.cleanTreat(dirty), raw1 = JSON.stringify(c1);
  ok(JSON.stringify(Object.keys(c1).sort()) === '["age","agent","items","left","plan","result","since","state","stopping","symptom","why"]' && !raw1.includes('Users') && !raw1.includes('4321') && !raw1.includes(SECRET) && !raw1.includes(SYM) && !raw1.includes('"id"') && !raw1.includes('"at"') && c1.symptom === false, '1d 치료 상태: 허용한 칸만(기록의 자리 · 번호 · 열쇠 · 적은 증상 · 시각은 버림 · 증상은 "적었는가"만)');
  ok(c1.plan.items.length === 2 && c1.plan.items[0].title.length === 80 && c1.plan.items[0].cause.length === 240 && !/[\n\t]/.test(c1.plan.items[0].cause) && c1.plan.items[0].does.length === 2 && c1.plan.items[0].does[1].length === 200 && c1.plan.items[1].certainty === 'unknown' && c1.plan.items[1].agent === null && c1.left === 840, '1d 치료 상태: 글은 길이 안에서 · 한 줄로 · 모양이 틀린 줄(열쇠 낱말 · 빈 제목)은 버림 · 모르는 낱말은 "모름"');
  ok(D.cleanTreat(TS({ state: 'exploded' })) === null && D.cleanTreat(null) === null && D.cleanTreat([1]) === null && D.cleanTreat(TS({ state: 'asking' })) === null && D.cleanTreat(TS({ state: 'asking', plan: { items: [{ key: 'x y', title: 't' }] } })) === null && D.cleanTreat(TS({ state: 'done' })) === null && D.cleanTreat(TS({ state: 'done', result: T_RES({ outcome: 'great' }) })) === null, '1d 치료 상태: 모르는 상태 · 계획 없는 "묻는 중" · 결과 없는 "끝"은 없음(= 읽지 못함)');
  ok(D.cleanTreat(TS({ state: 'failed', why: '<script>' })).why === 'failed' && D.cleanTreat(TS({ state: 'failed', why: 'guard' })).why === 'guard' && D.cleanTreat(TS({ state: 'cancelled', why: 'timeout' })).why === 'timeout' && D.cleanTreat(TS({ state: 'cancelled', why: 'busy' })).why === null && D.cleanTreat(TS({ state: 'finding', why: 'guard', since: 5, left: 9 })).why === null && D.cleanTreat(TS({ state: 'finding', since: 5, left: 9 })).left === null && D.cleanTreat(TS({ state: 'finding', since: -1 })).since === null, '1d 치료 상태: 까닭은 닫힌 낱말만 · 제 상태에서만(남은 시간 = 묻는 중 · 경과 = 찾는 중 / 고치는 중)');
  const idle = D.cleanTreat(TS({ plan: T_PLAN, result: T_RES(), why: 'guard', symptom: true }));
  ok(idle.state === 'idle' && idle.plan === null && idle.result === null && idle.why === null && idle.symptom === false, '1d 치료 상태: 쉬는 중에는 아무 글도 없다');
  const run = D.cleanTreat({ ...T_RUN, items: [...T_RUN.items, { key: 'k3', title: '기다리는 것', state: 'weird', outcome: 'resolved', note: '아직', did: ['x'], since: 9 }] });
  ok(run.items.length === 3 && run.items[0].outcome === 'resolved' && run.items[1].outcome === null && run.items[1].since === 185 && run.items[1].attempt === 1 && run.items[2].state === 'wait' && run.items[2].outcome === null && run.items[2].note === '' && run.items[2].did.length === 0 && run.items[2].since === null, '1d 치료 상태: 결과 · 한 일은 끝난 줄에만 · 경과는 도는 줄에만(모르는 줄 상태 = 기다림)');
  const done = D.cleanTreat({ ...T_DONE, result: T_RES({ halted: 'crashed', pending: ['남은 처방', 7], still: [{ name: 'IRIS Gate', say: '응답하지 않습니다', id: 'relay.listening' }, { say: '이름 없음' }], human: [{ title: '공유기 확인', guide: 'g'.repeat(900), state: 'later' }], notes: ['n'.repeat(900)], record: 'C:\\x' }) });
  ok(done.result.halted === null && done.result.pending.length === 1 && done.result.still.length === 1 && !('id' in done.result.still[0]) && done.result.human[0].guide.length === 300 && done.result.human[0].state === 'todo' && done.result.notes[0].length === 240 && !JSON.stringify(done).includes('record'), '1d 치료 상태(결과): 허용한 칸 · 길이만');
  ok(D.tidySymptom(`  대화가\n끊겨요\t ${'x'.repeat(400)}`).length === D.SYMPTOM_MAX && !/[\n\t]/.test(D.tidySymptom('a\nb\tc')) && D.tidySymptom('a\nb\tc') === 'a b c' && D.tidySymptom('   ') === null && D.tidySymptom(42) === null && D.tidySymptom(null) === null, '1d 증상: 한 줄 · 300자 · 글이 없으면 없음');

  const f = fakeDoctor(), logs = [];
  const env = { ...process.env, ANTHROPIC_API_KEY: SECRET, CLAUDE_CODE_OAUTH_TOKEN: SECRET };
  const gate = (extra = {}) => new D.DoctorGate({ log: (m) => logs.push(m), place: () => P.doctorPlace({ IRIS_DOCTOR_DIR: f.dir }), env, direct: false, ...extra });
  const callsOf = (sub) => f.calls().filter((c) => c.args[0] === 'treat' && c.args[1] === sub);
  f.set({ 'treat-start': { json: { v: 1, ok: true, state: 'finding' } }, 'treat-status': { json: T_FIND }, 'treat-answer': { json: { v: 1, ok: true } }, 'treat-stop': { json: { v: 1, ok: true } }, summary: { json: SUM_OK }, checkup: { json: CK_BAD } });
  let g = gate();
  // 시작: 증상은 표준 입력으로만 — 명령 줄에는 싣지 않는다
  let r = await g.treatStart(`  ${SYM}\n`);
  const st0 = callsOf('start')[0];
  ok(JSON.stringify(r) === '{"ok":true,"state":"finding"}' && callsOf('start').length === 1 && st0.args.join(' ') === 'treat start --symptom-stdin' && st0.stdin === SYM && !st0.args.join(' ').includes('끊겨요') && st0.env.length === 0, '1d 시작(증상 있음): `treat start --symptom-stdin` 한 번 · 적은 글은 표준 입력으로만(한 줄로 다듬어) · 자식에 열쇠 변수 없음');
  r = await g.treatStart();
  ok(r.ok === true && callsOf('start')[1].args.join(' ') === 'treat start' && callsOf('start')[1].stdin === null, '1d 시작(증상 없음): `treat start`');
  await g.treatStart('   '); ok(callsOf('start')[2].args.join(' ') === 'treat start', '1d 시작: 빈 글은 증상이 아니다');
  // 거절 · 실패
  for (const why of ['busy', 'connecting']) { f.set({ 'treat-start': { json: { v: 1, ok: false, why } } }); r = await gate().treatStart(); ok(r.ok === false && r.why === why, `1d 시작: 거절의 까닭을 그대로(${why})`); }
  f.set({ 'treat-start': { json: { v: 1, ok: false, why: '<script>' } } }); ok((await gate().treatStart()).why === 'failed', '1d 시작: 모르는 까닭 낱말은 내보내지 않음');
  f.set({ 'treat-start': { mode: 'garbage' } }); ok((await gate().treatStart()).why === 'failed', '1d 시작: 답이 깨지면 실패(화면이 창 밖의 길로 물러난다)');
  f.set({ 'treat-start': { mode: 'slow', ms: 4000, json: { v: 1, ok: true, state: 'finding' } } });
  const t0 = Date.now(); r = await gate({ treatMs: 600 }).treatStart(SYM);
  ok(r.ok === true && r.state === 'starting' && Date.now() - t0 < 3000, '1d 시작: 느리면 상한에서 끊고 "준비 중"(상태를 이어 본다)');
  const nb = fakeDoctor({ program: false });
  ok((await new D.DoctorGate({ place: () => P.doctorPlace({ IRIS_DOCTOR_DIR: nb.dir }), env, direct: false }).treatStart(SYM)).why === 'broken', '1d 시작: Doctor 프로그램이 없으면 "상함"'); nb.rm();
  // 계정 연결이 도는 동안에는 치료를 시작하지 않는다(Doctor 를 부르기 전에 거절)
  let settle = null;
  const keys = { issue: () => ({ ok: true, done: new Promise((res) => { settle = res; }) }), cancel: () => settle?.({ ok: false, why: 'cancelled' }) };
  f.set({ 'treat-start': { json: { v: 1, ok: true, state: 'finding' } }, 'connect-start': { json: { v: 1, ok: false, why: 'no-iris-key' } }, 'connect-status': { json: { v: 1, state: 'idle' } } });
  g = gate({ keys }); await g.connect('claude', { issue: 'key' });
  const n0 = callsOf('start').length;
  ok((await g.treatStart(SYM)).why === 'connecting' && callsOf('start').length === n0, '1d 시작: 계정 연결(로그인 받기)이 도는 동안에는 시작하지 않는다');
  await g.connectCancel(); await sleep(50);
  // 상태: 읽기 · 겹친 요청 합침 · 읽지 못함 = 모름
  f.set({ 'treat-status': { json: { ...T_ASK, record: 'C:\\x', text: SYM } }, 'treat-answer': { json: { v: 1, ok: true } }, 'treat-stop': { json: { v: 1, ok: true } }, summary: { json: SUM_OK }, checkup: { json: CK_BAD } });
  g = gate();
  const s1 = await g.treatStatus();
  ok(s1.state === 'asking' && s1.plan.items.length === 2 && s1.left === 840 && callsOf('status').length === 1 && callsOf('status')[0].args.join(' ') === 'treat status' && !JSON.stringify(s1).includes(SYM), '1d 상태: `treat status` 를 읽음(계획의 글 포함 · 적은 증상은 없음)');
  const two = await Promise.all([g.treatStatus(), g.treatStatus()]);
  ok(two[0] === two[1] && callsOf('status').length === 2, '1d 상태: 겹친 요청은 하나로');
  for (const mode of ['garbage', 'exit', 'multi']) { f.set({ 'treat-status': { mode, json: T_ASK } }); ok((await gate().treatStatus()).state === 'unknown', `1d 상태: 답이 깨지면(${mode}) "모름" — 화면은 앞의 상태를 그대로 둔다`); }
  // 끝나면(진행 중 → 끝) 보관한 계정 요약 · 살펴본 결과를 버린다 — 「확인」을 누른 화면이 옛 결과를 받지 않게
  f.set({ 'treat-status': { json: T_RUN }, summary: { json: SUM_OK }, checkup: { json: CK_BAD } });
  g = gate(); await g.treatStatus(); await g.status(); await g.checkup();
  const nl = f.calls().filter((c) => c.args[0] === 'link').length, nc = f.calls().filter((c) => c.args[0] === 'checkup').length;
  f.set({ 'treat-status': { json: T_DONE }, summary: { json: SUM_OK }, checkup: { json: CK_OK } });
  const fin = await g.treatStatus(); await g.status(); const ck2 = await g.checkup();
  ok(fin.state === 'done' && fin.result.outcome === 'resolved' && f.calls().filter((c) => c.args[0] === 'link').length === nl + 1 && f.calls().filter((c) => c.args[0] === 'checkup').length === nc + 1 && ck2.findings.length === 2, '1d 상태: 치료가 끝난 것을 보면 계정 요약 · 살펴본 결과를 새로 읽게 한다');
  // 답 · 멈춤
  f.set({ 'treat-answer': { json: { v: 1, ok: true } }, 'treat-stop': { json: { v: 1, ok: false } } });
  g = gate();
  ok((await g.treatAnswer('yes')).ok === true && (await g.treatAnswer('no')).ok === true && callsOf('answer').map((c) => c.args[2]).join(',') === 'yes,no', '1d 답: `treat answer yes|no`');
  ok((await g.treatAnswer('rm -rf')).ok === false && (await g.treatAnswer('')).ok === false && callsOf('answer').length === 2, '1d 답: 그 밖의 말은 Doctor 를 부르지 않고 거절');
  ok((await g.treatStop()).ok === false && callsOf('stop').length === 1 && callsOf('stop')[0].args.join(' ') === 'treat stop', '1d 멈춤: `treat stop` · Doctor 의 답(ok)을 그대로');
  const all = logs.join('\n');
  ok(logs.some((l) => l === 'doctor treat: start finding symptom') && logs.some((l) => l === 'doctor treat: start finding') && logs.some((l) => l === 'doctor treat: done resolved') && logs.some((l) => l === 'doctor treat answer yes: ok') && !all.includes(SYM) && !all.includes('끊겨요') && !all.includes('IRIS Gate') && !all.includes(f.dir) && !all.includes(SECRET) && !/[A-Za-z]:\\/.test(all), `1d 로그: 결과 낱말만(적은 증상 · 계획과 결과의 글 · 경로 · 열쇠 없음) — ${logs.filter((l) => l.includes('treat')).slice(0, 4).join(' / ')}`);
  f.rm();
}

// ---------- 2) 정적 ----------
{
  const html = src('app/index.html'), js = src('app/doctor.js'), st = src('app/settings.js'), dm = src('daemon/doctor.mjs'), sv = src('daemon/server.mjs'), icons = src('app/icons.js'), main = src('app/main.js'), css = src('app/style.css');
  const win = (html.match(/<div id="dr-modal"[\s\S]*?<\/div>\s*\n<\/div>/) || [''])[0];
  ok(/<button id="rail-doctor" class="rail-doctor" type="button"[^>]*hidden>/.test(html) && html.indexOf('id="rail-doctor"') > html.indexOf('id="session-list"') && html.indexOf('id="rail-doctor"') < html.indexOf('id="rail-resize"'), '2 작업목록 바닥의 단추(처음엔 숨김 — Doctor 가 있을 때만 보임)');
  ok(['dr-strip', 'dr-seal', 'dr-big', 'dr-sub', 'dr-list', 'dr-rest', 'dr-open', 'dr-rec', 'dr-rec-n'].every((id) => win.includes(`id="${id}"`)) && /role="dialog" aria-modal="true"/.test(win) && !/dr-side|dr-chips|id="dr-link"/.test(win), '2 Doctor 창: 계정 띠 · 결론(도장 · 큰 글 · 한 줄) · 확인할 것 · 나머지 한 줄 · 치료 단추 · 바닥의 기록 뱃지(옛 옆 칸 · 숫자 칩은 없음)');
  // 2026-12-04 사용자 선택(시안 4 「6-가」 · 「7-가」): 치료는 창 안에서 — 걸음 띠 · 「치료하기」 바로 위의 한 줄 칸 · 치료 단추 줄 · 바닥 글
  ok(['dr-trail', 'dr-sym-in', 'dr-sym-lab', 'dr-sym-opt', 'dr-tact', 'dr-foot-note'].every((id) => win.includes(`id="${id}"`)) && win.indexOf('id="dr-trail"') < win.indexOf('id="dr-hero"') && win.indexOf('id="dr-sym-in"') > win.indexOf('id="dr-act"') && win.indexOf('id="dr-sym-in"') < win.indexOf('id="dr-open"') && /<input id="dr-sym-in" class="dr-in" type="text" maxlength="300"/.test(win) && !/<textarea/.test(win), '2 Doctor 창: 걸음 띠는 결론 위 · 이상한 점을 적는 칸은 「치료하기」 바로 위의 한 줄(300자) · 치료 단추 줄 · 바닥 글');
  // 2026-12-03 사용자 선택(시안 2 「B」): 계정은 머리 아래 띠에 — 바닥의 계정 뱃지로 되돌리지 않는다
  ok(win.indexOf('id="dr-strip"') > win.indexOf('</header>') && win.indexOf('id="dr-strip"') < win.indexOf('class="dr-main"') && win.indexOf('id="dr-rec"') > win.indexOf('<footer class="dr-foot">') && !/id="dr-accounts"|Doctor 계정<\/span>/.test(win), '2 Doctor 창: 계정 띠는 머리 바로 아래 · 바닥에는 기록 뱃지만(바닥의 계정 뱃지는 없음)');
  ok(!/console\.\w+\(|Dialog\.\w+\([^)]*account|localStorage|sessionStorage/.test(js.replace(/^\s*\/\/.*$/gm, '')) && /el\('span', name \? 'dr-mail' : 'dr-mail dim', name \|\| w\.dim\)/.test(js), '2 계정 이름: 화면에 글로만 넣고 알림 창 · 콘솔 · 저장소에 싣지 않음');
  ok(!/data-pane="doctor"/.test(html) && !/doctor/.test(st.match(/const PANES = \[[^\]]*\]/)[0]), '2 설정의 IRIS Doctor 탭은 없음(목차는 아홉 줄 그대로)');
  const spots = [...html.matchAll(/data-doctor="([a-z]+)"/g)].map((m) => m[1]).sort().join(',');
  ok(spots === 'account,dead,update', `2 곳곳의 단추: 계정·보안 · 끝난 대화 띠 · 업데이트 (${spots})`);
  ok(/agentOffHelp\(b\)/.test(main) && /retryLabel: 'IRIS Doctor'/.test(main) && /sendFails >= 2 && window\.DoctorView\?\.available\?\.\(\)/.test(main), '2 곳곳의 단추: 꺼진 에이전트 단추 · 잇달아 실패한 보내기');
  ok(/:root:not\(\.has-doctor\) \[data-doctor\], :root:not\(\.has-doctor\) \.dr-hint \{ display: none !important; \}/.test(css) && /if \(!window\.DoctorView\?\.available\?\.\(\)\) return;/.test(main), '2 Doctor 가 없는 PC: 곳곳의 단추가 보이지 않고 꺼진 에이전트 단추는 지금까지처럼 아무 일 없음');
  ok(/if \(window\.DoctorView\?\.isOpen\?\.\(\)\) \{ window\.DoctorView\.close\(\); return; \}/.test(main), '2 Esc = Doctor 창만 닫는다(작업 중단으로 새지 않음)');
  const shown = win.replace(/<!--[\s\S]*?-->/g, '') + js.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*\*[\s\S]*?\*\//g, '');
  ok(!/TeamClaude|데몬|PID|중계기|검진/.test(shown) && !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(shown), '2 화면 글: 안쪽 이름 · 번호 · 이모지 없음 · 쓰는 사람의 말(중계기 · 검진이라고 쓰지 않음)');
  ok(!/치료하면 해결/.test(js) && /bad: \['치료 대상', 'fix'\]/.test(js), '2 화면 글: 될지 모르는 것을 된다고 적지 않음("치료하면 해결"이 아니라 "치료 대상")');
  ok(!/\b(alert|confirm|prompt)\s*\(/.test(js.replace(/Dialog\.\w+\(/g, '')) && /Dialog\.error\(\{ title:/.test(js), '2 알림은 Dialog 로만');
  ok((js.replace(/^\s*\/\/.*$/gm, '').match(/innerHTML/g) || []).length === 1 && /node\.innerHTML = window\.Icons \? Icons\.svg\(name, size\) : ''/.test(js), '2 받은 값은 글로만 넣는다(innerHTML 은 우리 아이콘을 넣는 한 군데)');
  ok(['pulse', 'plus', 'swap', 'link', 'alert', 'help', 'window', 'box', 'gate', 'coin', 'pc', 'check', 'close', 'refresh', 'clock', 'key', 'chat', 'globe', 'stop', 'shield'].every((n) => new RegExp(`\\n\\s+'?${n}'?: '`).test(icons)) && html.includes('<script src="/app/doctor.js"></script>'), '2 아이콘(도장 · 항목 · 뱃지에 쓰는 이름이 모두 등록돼 있음) · 스크립트');
  // 2026-12-02 사용자 결정("바탕화면 바로가기 Doctor 는 필요없음") — 새 설치에는 바탕화면 바로가기가 없다(설치 패키지 2.0.69). 창 밖의 입구는 시작 메뉴라고만 말한다.
  ok(js.includes("const ELSEWHERE = '시작 메뉴의 「IRIS Doctor」로도 열 수 있습니다.';") && !/바탕화면/.test(js) && !/바탕화면/.test(src('app/manual/topics/doctor.html')) && src('app/manual/topics/doctor.html').includes('시작 메뉴의 「IRIS Doctor」'), '2 창 밖의 입구 = 시작 메뉴(바탕화면 바로가기를 안내하지 않는다 — 화면 · 사용 설명서)');
  ok(/if \(!sameOrigin\(req\)\) \{ log\(`403 doctor open/.test(sv) && /if \(!sameOrigin\(req\)\) \{ log\(`403 doctor checkup/.test(sv) && /if \(!sameOrigin\(req\)\) \{ log\(`403 doctor status/.test(sv) && /if \(!d\.available\) return json\(res, 404/.test(sv), '2 창구: 열기 · 검진 · 계정 요약(이름이 실린다)은 같은 출처만 · Doctor 가 없으면 404');
  ok(!/import\([^)]*iris-doctor|from '[^']*iris-doctor/.test(dm) && !/\bexec(Sync)?\(|shell: true/.test(dm), '2 데몬은 Doctor 코드를 불러오지 않고(자식으로만) · 명령 글을 만들지 않음');
  const num = (name) => Number((dm.match(new RegExp(`const ${name} = ([\\d_]+)`)) || [])[1]?.replace(/_/g, ''));
  ok(num('OPEN_MS') > 20_000 && num('CHECK_MS') > 90_000 && num('CONNECT_MS') > 8_000 && num('TREAT_MS') > 8_000, `2 바깥 상한이 Doctor 쪽 기다림보다 김(열기 ${num('OPEN_MS')} > 20초 · 검진 ${num('CHECK_MS')} > 90초 · 연결 시작 ${num('CONNECT_MS')} > 8초 · 치료 시작 ${num('TREAT_MS')} > 8초)`);
  // ---- 창 안 계정 연결(2026-12-04 사용자 결정: 터미널 없이 브라우저로 · 진행은 누른 그 줄에서) ----
  const code = js.replace(/^\s*\/\/.*$/gm, '');
  ok(/const accClick = \(e\) => \{ const a = e\.target\.closest\('button\[data-acc\]'\); if \(a\) return onAcc\(a\.dataset\.acc\), true;/.test(js) && !/addEventListener\('click', openOutside\)/.test(js), '2 연결: 계정 줄 · 연결 카드의 단추는 창 안에서 연결을 시작한다(바깥 Doctor 창을 바로 여는 단추는 없다)');
  ok(js.includes("'누르면 브라우저가 열립니다. 승인하면 이 창에 「연결됨」이 뜹니다.'") && !/IRIS Doctor 창이 열립니다/.test(js), '2 연결: 안내 글 = 브라우저가 열린다(Doctor 창이 열린다고 적지 않는다)');
  ok(/async function swapClaude\(\) \{\s*const yes = await Dialog\.confirm\('[^']*IRIS 창의 Claude 대화도 새 대화부터 그 계정을 씁니다\.'/.test(js) && /if \(yes\) begin\('claude', 'link', 'private'\);/.test(js) && /async function askKey\(why\) \{\s*const yes = await Dialog\.confirm\('[^']*IRIS 창의 Claude 대화도 함께 씁니다\.'/.test(js) && /if \(yes\) begin\('claude', 'link', 'key'\);/.test(js) && (js.match(/begin\('claude', 'link', '(key|private)'\)/g) || []).length === 2, '2 연결(Claude): 로그인을 새로 받거나 계정을 바꾸는 것은 물은 뒤에만 — IRIS 창의 Claude 대화도 그 계정을 쓴다고 미리 알린다');
  ok(/if \(!sameOrigin\(req\)\) \{ log\(`403 doctor connect status/.test(sv) && /if \(!sameOrigin\(req\) \|\| !pageCall\(req\)\) \{ log\(`403 doctor connect:/.test(sv) && sv.indexOf('403 doctor connect:') < sv.indexOf("p === '/api/doctor/connect/cancel') return") && sv.indexOf('403 doctor connect:') < sv.indexOf('await doctor.connect(String('), '2 연결 창구: 상태 읽기는 같은 출처만 · 시작 · 취소 · 다시 열기는 화면에서 누른 호출만(문턱이 부르기보다 앞)');
  // 까닭 낱말: 안쪽의 닫힌 목록에 있는 것은 모두 화면에 제 말이 있다(없으면 「연결하지 못했습니다」 하나로 뭉개진다) · Doctor 원본이 이 PC 에 있으면 그 목록과도 맞춰 본다
  const listOf = (text, name) => ((text.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`)) || [])[1] || '').split(',').map((w) => w.replace(/\/\/.*$/gm, '').trim().replace(/^'|'$/g, '')).filter(Boolean);
  const whys = listOf(dm, 'C_WHYS');
  const said = (w) => new RegExp(`(?:'${w}'|\\b${w}): '[^']+'`).test((js.match(/const CONN_WHY = \{[\s\S]*?\n  \};/) || [''])[0]);
  ok(whys.length >= 20 && whys.filter((w) => w !== 'failed').every(said) && ['no-tool', 'key-failed', 'broken'].every(said), `2 연결: 까닭 낱말 ${whys.length}개가 모두 화면의 말을 갖는다(+ 창 쪽의 셋)`);
  const real = P.doctorPlace(Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(IRIS_DOCTOR_DIR|IRIS_FACE_STATE)$/i.test(k))));
  let theirs = null; try { theirs = fs.readFileSync(path.join(real.dir, 'lib', 'connect.mjs'), 'utf8'); } catch {}
  if (!theirs) console.log('SKIP 2 연결: Doctor 원본(lib/connect.mjs)이 이 PC 에 없어 까닭 낱말 대조는 건너뜀');
  else { const w2 = ((theirs.match(/export const WHYS = \[([\s\S]*?)\];/) || [])[1] || '').replace(/\/\/.*$/gm, '').split(',').map((w) => w.trim().replace(/^'|'$/g, '')).filter(Boolean); ok(w2.length > 0 && JSON.stringify([...w2].sort()) === JSON.stringify([...whys].sort()), `2 연결: 까닭 낱말 목록이 Doctor 의 것과 같다(${w2.length}개)`); }
  // ---- 창 안 치료(2026-12-04 사용자 결정: 걸음 띠 + 지금 걸음 한 장 · 이상한 점을 적는 한 줄 칸) ----
  ok(/\$\('#dr-open'\)\.addEventListener\('click', beginTreat\)/.test(js) && (code.match(/\bopenOutside\b/g) || []).length === 3 && /if \(isOpen\) openOutside\(\);/.test(js) && /openOutside\(\); \/\/ 창 안에서 시작하지 못했다/.test(js), '2 치료: 「치료하기」는 창 안에서 시작한다 — 바깥 Doctor 창은 창 안에서 시작하지 못했을 때만(두 곳)');
  ok(/fetch\('\/api\/doctor\/treat', \{ method: 'POST', headers: \{ 'Content-Type': 'application\/json' \}, body: JSON\.stringify\(symptom \? \{ symptom \} : \{\}\) \}\)/.test(js) && !/symptom[^;\n]*(Dialog\.|title=|\.title)/.test(code) && !/\binp\.value\b[^;\n]*Dialog/.test(code), '2 치료: 적은 글은 시작할 때 한 번 몸통에 실어 보낼 뿐 — 알림 창 · 풍선에 싣지 않는다');
  ok(/if \(what === 'ok'\) \{ tHold = false; tClosedAt = Date\.now\(\); treat = null;/.test(js) && /body: JSON\.stringify\(what === 'stop' \? \{\} : \{ answer: what \}\)/.test(js) && /const T_BTN = \['yes', 'no', 'stop', 'ok'\]/.test(js), '2 치료: 단추는 넷(치료 시작 · 그만두기 · 멈추기 · 확인) — 답은 yes · no 낱말만 보낸다');
  ok(js.includes('`누르기 전에는 아무것도 바뀌지 않습니다') &&js.includes("'이 창을 닫아도 계속됩니다'") && js.includes("'해 봤습니다 — 직접 확인해 주세요'") && js.includes("unverified: ['직접 확인', '']") && !/unverified: \['[^']*(해결|고쳤)/.test(js), '2 치료: 화면 글 — 「치료 시작」 전에는 아무것도 바뀌지 않는다 · 창을 닫아도 계속된다 · 살펴보기에 안 잡히는 것은 「직접 확인」(고쳤다고 하지 않는다)');
  ok(/disabled = locked\(\)/.test(js) && /const locked = \(\) => active\(\) \|\| treating\(\);/.test(js) && /'치료가 끝난 뒤에 누를 수 있습니다'/.test(js), '2 치료: 치료가 도는 동안 계정 줄 · 연결 카드의 단추는 잠긴다');
  ok(/if \(!sameOrigin\(req\)\) \{ log\(`403 doctor treat status:/.test(sv) && /if \(!sameOrigin\(req\) \|\| !pageCall\(req\)\) \{ log\(`403 doctor treat:/.test(sv) && sv.indexOf('403 doctor treat:') < sv.indexOf('await doctor.treatStop()') && sv.indexOf('403 doctor treat:') < sv.indexOf('await doctor.treatAnswer(') && sv.indexOf('403 doctor treat:') < sv.indexOf('await doctor.treatStart('), '2 치료 창구: 상태 읽기는 같은 출처만 · 시작 · 답 · 멈추기는 화면에서 누른 호출만(문턱이 부르기보다 앞)');
  ok(/'treat', 'start', '--symptom-stdin'/.test(dm) && !/'--symptom',/.test(dm) && !/log\([^)\n]*symptom\b(?!\s*\?)/.test(dm.replace(/' symptom'/g, '')), '2 치료: 적은 글은 명령 줄이 아니라 표준 입력으로 넘기고 로그에는 "적었는가"만');
  // 낱말: 안쪽의 닫힌 목록(상태 · 까닭 · 결과)에 있는 것은 화면에 제 말이 있고, Doctor 원본이 이 PC 에 있으면 그 목록과도 맞춰 본다
  const tw = listOf(dm, 'T_WHYS'), tsd = listOf(dm, 'T_STATES'), tout = listOf(dm, 'T_OUTCOMES'), tres = listOf(dm, 'T_RESULTS');
  const block = (name) => (js.match(new RegExp(`const ${name} = \\{[\\s\\S]*?\\};`)) || [''])[0];
  const has = (text, w) => new RegExp(`(?:'${w}'|\\b${w}): \\[`).test(text);
  ok(tw.length === 11 && tw.every((w) => has(block('T_WHY'), w)) && tout.length === 8 && tout.every((w) => has(block('OUT_PILL'), w)) && tres.filter((w) => w !== 'nothing').every((w) => js.includes(`r.outcome === '${w}'`)) && js.includes("'고칠 것을 찾지 못했습니다'") && /const T_ACTIVE = \['starting', 'finding', 'asking', 'treating'\], T_STATES = \['idle', \.\.\.T_ACTIVE, 'done', 'failed', 'cancelled'\];/.test(js) && tsd.join() === 'idle,starting,finding,asking,treating,done,failed,cancelled', `2 치료: 까닭 낱말 ${tw.length}개 · 항목 결과 ${tout.length}개가 모두 화면의 말을 갖고 상태 낱말이 안쪽과 같다`);
  let tj = null; try { tj = fs.readFileSync(path.join(real.dir, 'lib', 'treatjob.mjs'), 'utf8'); } catch {}
  if (!tj) console.log('SKIP 2 치료: Doctor 원본(lib/treatjob.mjs)이 이 PC 에 없어 낱말 대조는 건너뜀');
  else {
    const theirList = (name) => ((tj.match(new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\];`)) || [])[1] || '').replace(/\/\/.*$/gm, '').split(',').map((w) => w.trim().replace(/^'|'$/g, '')).filter(Boolean);
    const same = (a, b) => a.length > 0 && a.join() === b.join();
    ok(same(theirList('STATES'), tsd) && same(theirList('WHYS'), tw) && same(theirList('RESULTS'), tres) && same(theirList('ITEM_OUTCOMES'), tout) && Number((tj.match(/export const SYMPTOM_MAX = (\d+)/) || [])[1]) === 300 && num('SYMPTOM_MAX') === 300, '2 치료: 상태 · 까닭 · 결과 · 항목 결과 낱말과 적은 글의 길이(300자)가 Doctor 의 것과 같다');
  }
}

// ---------- 3) 시험 데몬 ----------
const PORT = 3463, P2 = 3464;
const fake = fakeDoctor();
fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS } });
const mk = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `iris-face-dr-${name}-`));
const state = mk('st'), mods = mk('mods'), st2 = mk('st2');
for (const s of [state, st2]) { fs.writeFileSync(path.join(s, 'settings.json'), JSON.stringify({ voice: { preload: false } }), 'utf8'); fs.writeFileSync(path.join(s, 'sessions.json'), '[]', 'utf8'); fs.writeFileSync(path.join(s, 'planner-rules.json'), JSON.stringify({ intro: 'seen' }), 'utf8'); }
// 가짜 열쇠 도구(시험 데몬이 진짜 iris-auth 를 보지 않게 — 진짜 발급 도구는 진짜 브라우저 승인을 연다): 받은 인자를 적고, plan.json 대로 잠깐 기다렸다가 RESULT 한 줄을 낸다.
const fakeAuth = mk('auth'), fakeClaude = mk('claude');
fs.writeFileSync(path.join(fakeAuth, 'status.mjs'), "process.stdout.write(JSON.stringify({ items: [], worst: 'ok', due: [], nextExpiry: null }) + '\\n');\n");
fs.writeFileSync(path.join(fakeAuth, 'longkey.mjs'), [
  "import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';",
  "const here = path.dirname(fileURLToPath(import.meta.url));",
  "fs.appendFileSync(path.join(here, 'calls.log'), JSON.stringify(process.argv.slice(2)) + '\\n');",
  "let p = {}; try { p = JSON.parse(fs.readFileSync(path.join(here, 'plan.json'), 'utf8')); } catch {}",
  "console.log('https://claude.ai/oauth/authorize?state=FAKE-STATE');",
  "await new Promise((r) => setTimeout(r, p.ms ?? 1200));",
  `console.log('RESULT ' + JSON.stringify(p.ok === false ? { ok: false, error: 'x' } : { ok: true, email: '${MAIL}', expiresAt: 1 }));`,
  '',
].join('\n'));
const keyCalls = () => { try { return fs.readFileSync(path.join(fakeAuth, 'calls.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const baseEnv = { ...process.env, IRIS_FACE_MODULES: mods, IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0', IRIS_AUTH_DIR: fakeAuth, CLAUDE_CONFIG_DIR: fakeClaude };
const env2 = { ...baseEnv, IRIS_FACE_PORT: String(P2), IRIS_FACE_STATE: st2 }; delete env2.IRIS_DOCTOR_DIR;
const d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore', env: { ...baseEnv, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_DOCTOR_DIR: fake.dir } });
const d2 = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore', env: env2 });
let browser = null;
const up = async (port, pid) => { for (let i = 0; i < 80; i++) { await sleep(250); try { if ((await (await fetch(`http://127.0.0.1:${port}/api/health`)).json()).pid === pid) return true; } catch {} } return false; };
const called = (what) => fake.calls().filter((c) => c.args[0] === what).length;
try {
  const A = `http://127.0.0.1:${PORT}`, B = `http://127.0.0.1:${P2}`;
  const [u1, u2] = await Promise.all([up(PORT, d.pid), up(P2, d2.pid)]);
  ok(u1 && u2, `3 시험 데몬 ${PORT}(가짜 Doctor) · ${P2}(Doctor 없음)`);
  if (u1 && u2) {
    const h = await (await fetch(`${A}/api/health`)).json(), h2 = await (await fetch(`${B}/api/health`)).json();
    ok(h.features?.doctor?.available === true && h2.features?.doctor?.available === false, '3 기능 표: Doctor 있음 / 없음');
    ok((await fetch(`${B}/api/doctor`)).status === 404 && (await fetch(`${B}/api/doctor/open`, { method: 'POST' })).status === 404 && (await fetch(`${B}/api/doctor/checkup`, { method: 'POST' })).status === 404 && (await fetch(`${B}/api/doctor/records`)).status === 404, '3 Doctor 가 없으면 창구 넷 모두 404');
    const gt = await (await fetch(`${A}/api/doctor`)).text();
    ok(JSON.parse(gt).link?.claude?.state === 'ready' && JSON.parse(gt).link.claude.account === MAIL && gt.split('@').length - 1 === 1 && !/token|sk-ant/.test(gt), '3 GET /api/doctor: 계정 요약(계정 이름은 제 칸 하나에 · 열쇠 없음)');
    const sneak = await fetch(`${A}/api/doctor`, { headers: { Origin: 'http://evil.example' } }), sneak2 = await fetch(`${A}/api/doctor?fresh=1`, { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    ok(sneak.status === 403 && sneak2.status === 403 && !(await sneak.text()).includes('@') && !(await sneak2.text()).includes('@'), '3 GET /api/doctor: 다른 출처 = 403(계정 이름을 주지 않음)');
    for (const p of ['open', 'checkup']) { const bad = await fetch(`${A}/api/doctor/${p}`, { method: 'POST', headers: { Origin: 'http://evil.example' } }); ok(bad.status === 403 && called(p) === 0, `3 ${p}: 다른 출처 = 403 · Doctor 를 부르지 않음`); }
    const ck = await (await fetch(`${A}/api/doctor/checkup`, { method: 'POST', headers: { Origin: A } })).json();
    ok(ck.ok === true && ck.findings.length === 4 && !JSON.stringify(ck).includes('PID') && called('checkup') === 1, '3 검진: 검진표(번호 없음) · Doctor 한 번');
    const rj = await (await fetch(`${A}/api/doctor/records`)).json();
    ok(rj.ok === true && rj.items.length === 2 && rj.items[0].kind === 'checkup', '3 기록 읽기');
    // 창 안 계정 연결의 창구: 시작 · 취소 · 다시 열기는 화면에서 누른 호출만(출처 표시가 없는 로컬 호출 · 다른 출처는 403 — Doctor 를 부르지 않는다)
    const connCalls = () => fake.calls().filter((c) => c.args[0] === 'connect');
    const post = (path2, headers = {}, body = { service: 'codex' }) => fetch(`${A}${path2}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const shut = [await post('/api/doctor/connect'), await post('/api/doctor/connect', { Origin: 'http://evil.example' }), await post('/api/doctor/connect/cancel'), await post('/api/doctor/connect/reopen', { 'Sec-Fetch-Site': 'cross-site' }), await fetch(`${A}/api/doctor/connect`, { headers: { Origin: 'http://evil.example' } })];
    ok(shut.every((r) => r.status === 403) && connCalls().length === 0 && keyCalls().length === 0, `3 연결 창구: 출처 표시 없는 호출 · 다른 출처 = 403 · Doctor 도 열쇠 도구도 부르지 않음(${shut.map((r) => r.status).join(',')})`);
    ok((await fetch(`${B}/api/doctor/connect`)).status === 404 && (await fetch(`${B}/api/doctor/connect`, { method: 'POST', headers: { Origin: B } })).status === 404, '3 연결 창구: Doctor 가 없으면 404');
    fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS }, 'connect-start': { json: { v: 1, ok: false, why: 'treating' } }, 'connect-status': { json: ST({ state: 'failed', service: 'codex', mode: 'link', why: 'timeout', age: 4000, url: 'https://x' }) } });
    const cj = await (await post('/api/doctor/connect', { Origin: A })).json(), sj = await (await fetch(`${A}/api/doctor/connect`)).text();
    ok(cj.ok === false && cj.why === 'treating' && connCalls().some((c) => c.args.join(' ') === 'connect start codex --mode link') && JSON.parse(sj).state === 'failed' && JSON.parse(sj).why === 'timeout' && !/http|@|pid|"id"/.test(sj), '3 연결 창구: 화면의 호출 = Doctor 의 `connect start` · 상태는 낱말과 수만');
    // 창 안 치료의 창구: 시작 · 답 · 멈추기는 화면에서 누른 호출만(대화의 에이전트가 주소를 직접 불러 치료를 시작하거나 계획에 대신 답하지 못하게) · 적은 글은 표준 입력으로만
    const treatCalls = (sub) => fake.calls().filter((c) => c.args[0] === 'treat' && (!sub || c.args[1] === sub));
    const shutT = [await post('/api/doctor/treat', {}, { symptom: SYM }), await post('/api/doctor/treat', { Origin: 'http://evil.example' }, {}), await post('/api/doctor/treat/answer', {}, { answer: 'yes' }), await post('/api/doctor/treat/stop', { 'Sec-Fetch-Site': 'cross-site' }, {}), await fetch(`${A}/api/doctor/treat`, { headers: { Origin: 'http://evil.example' } })];
    ok(shutT.every((r) => r.status === 403) && treatCalls().length === 0, `3 치료 창구: 출처 표시 없는 호출 · 다른 출처 = 403 · Doctor 를 부르지 않음(${shutT.map((r) => r.status).join(',')})`);
    ok((await fetch(`${B}/api/doctor/treat`)).status === 404 && (await fetch(`${B}/api/doctor/treat`, { method: 'POST', headers: { Origin: B } })).status === 404, '3 치료 창구: Doctor 가 없으면 404');
    fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS }, 'treat-start': { json: { v: 1, ok: false, why: 'busy' } }, 'treat-status': { json: { ...T_ASK, record: 'C:\\x\\records', text: SYM } } });
    const tj1 = await (await post('/api/doctor/treat', { Origin: A }, { symptom: `  ${SYM}\n` })).json(), tsj = await (await fetch(`${A}/api/doctor/treat`)).text();
    const tc1 = treatCalls('start').at(-1);
    ok(tj1.ok === false && tj1.why === 'busy' && tc1?.args.join(' ') === 'treat start --symptom-stdin' && tc1.stdin.trim() === SYM && !tc1.args.join(' ').includes('코덱스'), '3 치료 창구: 화면의 호출 = Doctor 의 `treat start` · 적은 글은 명령 줄이 아니라 표준 입력으로');
    ok(JSON.parse(tsj).state === 'asking' && JSON.parse(tsj).plan.items.length === 2 && JSON.parse(tsj).left === 840 && !/records|"record"|"text"|pid|"id"/.test(tsj) && !tsj.includes(SYM), '3 치료 창구: 상태 = 낱말 · 계획의 글 · 남은 초(진료 기록 자리 · 적은 글 · 번호 없음)');
    fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS } });
    const log = fs.readFileSync(path.join(state, 'daemon.log'), 'utf8');
    ok(/doctor checkup: ok findings=4/.test(log) && /403 doctor status: origin=http:\/\/evil\.example/.test(log) && /403 doctor connect: origin=\(none\)/.test(log) && /doctor connect: codex link treating/.test(log) && !log.includes(fake.dir) && !log.includes(MAIL), '3 로그: 결과 낱말만(계정 이름 없음)');
    ok(/403 doctor treat: origin=\(none\)/.test(log) && /403 doctor treat status: origin=http:\/\/evil\.example/.test(log) && /doctor treat: start busy symptom/.test(log) && !log.includes('코덱스 대화') && !log.includes('꺼진 IRIS Gate'), '3 로그(치료): 낱말만 — 적은 글 · 계획의 글 없음');

    const req = createRequire(import.meta.url); let pw = null;
    for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
    if (!pw) console.log('SKIP 3절 화면: playwright 없음');
    else {
      const mod = await import(pathToFileURL(pw).href); const chromium = (mod.default || mod).chromium;
      browser = await chromium.launch();
      const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
      const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.text()) && !/^Failed to load resource/.test(m.text())) errs.push(m.text()); });
      const body = () => p.evaluate(() => document.body.innerText);
      const T = (sel) => p.locator(sel).textContent();
      await p.goto(`${A}/`); await sleep(2200);
      await p.keyboard.press('Escape'); await sleep(200);
      ok(await p.locator('#rail-doctor').isVisible() && !(await p.locator('#dr-modal').isVisible()), '3 화면: 작업목록 바닥에 IRIS Doctor 단추 · 창은 닫혀 있음');
      const n0 = called('checkup');
      await p.locator('#rail-doctor').click(); await sleep(1300);
      ok(await p.locator('#dr-modal').isVisible() && (await T('#dr-big')) === '고칠 것이 2가지 있습니다' && (await T('#dr-sub')) === 'IRIS Gate가 응답하지 않습니다 외 1가지' && await p.locator('#dr-seal').evaluate((s) => s.classList.contains('bad') && !!s.querySelector('svg')) && called('checkup') <= n0 + 1, `3 화면: 누르면 Doctor 창 · 결론 한 문장(${await T('#dr-big')} — ${await T('#dr-sub')})`);
      // 확인할 것만 카드로: 쉬운 말(무엇이 · 그래서) + 꼬리표 · 쉬운 말이 없는 항목은 원래 글로
      const items = await p.locator('#dr-list .dr-item').allTextContents();
      ok(items.length === 2 && /IRIS Gate가 응답하지 않습니다AI 계정과 이어 주는 문입니다\. 꺼져 있으면 요청을 보낼 수 없습니다\.치료 대상/.test(items[0]) && /코덱스 프로그램실제 프로그램이 없습니다\.치료 대상/.test(items[1]) && (await p.locator('#dr-list .dr-item .dr-ib svg').count()) === 2 && !items.join(' ').includes('포트'), `3 화면: 확인할 것만 카드로(쉬운 말 · 꼬리표 · 아이콘) — 쉬운 말이 없으면 원래 글로(${items.join(' | ')})`);
      ok((await T('#dr-rest')).replace(/\s+/g, ' ').includes('나머지 2가지는 정상입니다') && await p.locator('#dr-rest button[data-all]').isVisible(), '3 화면: 정상인 것은 "나머지 N가지는 정상입니다" 한 줄 + 「모두 보기」');
      // 머리 아래 계정 띠(시안 2 「B」): 계정마다 한 줄 — 이름 · 계정 전체 · 상태 · 뱃지 모양 단추. 바닥 = 지난 기록(건수)
      const cells = (kind) => p.locator(`#dr-strip .dr-acct:has(button[data-acc="${kind}"]) > *`).allTextContents();
      const rowC = (await cells('claude')).join('|'), rowX = (await cells('codex')).join('|');
      ok((await p.locator('#dr-strip .dr-acct').count()) === 2 && rowC === `|Claude|${MAIL}|연결됨 · 362일 남음|바꾸기` && rowX === '|Codex|연결된 계정이 없습니다||연결하기', `3 화면: 계정 띠 두 줄 — 이름 · 계정 전체 · 상태 · 단추(${rowC} / ${rowX})`);
      ok(await p.locator('#dr-strip .dr-btn.ok svg').count() === 1 && await p.locator('#dr-strip .dr-btn.add svg').count() === 1 && await p.locator('#dr-strip .dr-mail.dim').count() === 1 && await p.locator('#dr-strip .dr-dot.ok').count() === 1 && (await T('#dr-open')) === '치료하기', '3 화면: 단추는 뱃지 모양(바꾸기 · 연결하기) · 없는 계정은 흐린 글 · 치료 단추');
      ok((await T('#dr-rec-t')) === '지난 기록' && (await T('#dr-rec-n')) === '2' && await p.locator('#dr-rec-n').isVisible(), '3 화면: 지난 기록 뱃지 + 건수');
      ok(await p.evaluate(() => { const R = (s) => document.querySelector(s).getBoundingClientRect(); const h = R('.dr-head'), s = R('#dr-strip'), m = R('#dr-hero'), f = R('.dr-foot'), r = R('#dr-rec'), b = [...document.querySelectorAll('#dr-strip .dr-btn')].map((x) => x.getBoundingClientRect()); return s.top >= h.bottom - 1 && s.bottom <= m.top + 1 && r.right > f.right - 40 && b.length === 2 && Math.abs(b[0].right - b[1].right) < 1 && b.every((x) => x.right > s.right - 30 && x.height <= 28); }), '3 화면: 띠는 머리와 결론 사이 · 단추는 줄의 오른쪽 끝에 나란히 · 기록 뱃지는 바닥 오른쪽 끝');
      // 긴 계정도 줄이지 않고 다 보인다(넘치면 다음 줄로 — 띠가 창 밖으로 나가지 않는다)
      const LONG = 'science.teacher.2026.semester2.homeroom.class5@example-school.example';
      fake.set({ summary: { json: { ...SUM_OK, codex: { state: 'expired', okAt: null, failAt: null, account: LONG } } }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS } });
      await p.evaluate(() => fetch('/api/doctor?fresh=1')); await p.locator('#dr-close').click(); await sleep(200); await p.locator('#rail-doctor').click(); await sleep(1300);
      const rowL = (await cells('codex')).join('|');
      ok(rowL === `|Codex|${LONG}|기한이 지났습니다|다시 연결` && await p.locator('#dr-strip .dr-btn.warn').count() === 1 && await p.evaluate(() => { const w = document.querySelector('.dr-win').getBoundingClientRect(), s = document.querySelector('#dr-strip'); return s.scrollWidth <= s.clientWidth + 1 && [...s.querySelectorAll('.dr-acct > *')].every((x) => { const r = x.getBoundingClientRect(); return r.left >= w.left - 1 && r.right <= w.right + 1; }); }), `3 화면: 긴 계정도 전체가 보이고 띠가 창 밖으로 나가지 않음 · 만료 = 「다시 연결」(${rowL})`);
      if (process.env.IRIS_CAPTURE_DIR) { fs.mkdirSync(process.env.IRIS_CAPTURE_DIR, { recursive: true }); await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'doctor-window-long.png') }); }
      fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS } });
      await p.evaluate(() => fetch('/api/doctor?fresh=1')); await p.locator('#dr-close').click(); await sleep(200); await p.locator('#rail-doctor').click(); await sleep(1300);
      ok((await p.evaluate(() => document.querySelector('.dr-win').innerText.length)) < 420, `3 화면: 창의 글이 짧다(${await p.evaluate(() => document.querySelector('.dr-win').innerText.length)}자)`);
      // 이상한 점을 적는 칸이 더해져도 보통 창(860px)에서는 스크롤 없이 「치료하기」와 그 아래 한 줄까지 다 보인다
      ok(await p.evaluate(() => { const m = document.querySelector('.dr-main'), n = document.querySelector('#dr-cta-note').getBoundingClientRect(), f = document.querySelector('.dr-foot').getBoundingClientRect(); return m.scrollHeight <= m.clientHeight + 1 && n.bottom <= f.top + 1; }), '3 화면: 확인할 것 둘 + 적는 칸 + 「치료하기」가 스크롤 없이 한 화면에');
      if (process.env.IRIS_CAPTURE_DIR) { fs.mkdirSync(process.env.IRIS_CAPTURE_DIR, { recursive: true }); await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'doctor-window.png') }); }
      // 모두 보기: 묶음마다 쉬운 이름 — 상태 한 문장(번호는 보이지 않음) · 초점은 「돌아가기」로
      await p.locator('#dr-rest button[data-all]').click(); await sleep(250);
      const rows1 = await p.locator('#dr-list .dr-row').allTextContents();
      ok(rows1.length === 4 && (await p.locator('#dr-list .dr-grp').count()) === 3 && rows1.some((t) => /IRIS Gate 자리제자리에 있습니다/.test(t)) && rows1.some((t) => /Claude 로그인362일 남았습니다/.test(t)) && !rows1.join(' ').includes('PID') && !(await p.locator('#dr-hero').isVisible()) && !(await p.locator('#dr-open').isVisible()), `3 화면: 「모두 보기」 = 묶음 셋 · 살펴본 것 모두(쉬운 이름 — 상태, 번호 없음)`);
      ok(await p.evaluate(() => document.activeElement?.dataset.back === '1'), '3 화면: 목록으로 바뀐 뒤 초점이 「돌아가기」에');
      // 코덱스 검토 지적: 그 위에 안내 창이 뜨면 Tab 초점을 빼앗지 않는다
      await p.evaluate(() => { Dialog.error({ title: '시험', message: '시험' }); }); await sleep(400);
      await p.keyboard.press('Tab'); await sleep(150);
      ok(await p.evaluate(() => !!document.activeElement?.closest('#dlg')), '3 화면: 안내 창이 떠 있으면 Tab 초점이 안내 창 안에 머문다');
      await p.evaluate(() => document.querySelector('#dlg button')?.click()); await sleep(300);
      await p.locator('#dr-list button[data-back]').click(); await sleep(250);
      ok(await p.locator('#dr-hero').isVisible() && (await p.locator('#dr-list .dr-item').count()) === 2, '3 화면: 「돌아가기」 = 결론 화면으로');
      if (process.env.IRIS_CAPTURE_DIR) { await p.locator('#dr-rest button[data-all]').click(); await sleep(250); await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'doctor-window-all.png') }); await p.locator('#dr-list button[data-back]').click(); await sleep(250); }
      // 기록
      await p.locator('#dr-rec').click(); await sleep(700);
      const recs = await p.locator('#dr-list .dr-rec').allTextContents();
      ok(recs.length === 2 && /살펴봄 — 고장 2/.test(recs[0]) && /치료 끝 — 해결/.test(recs[1]) && /이 PC 에만/.test(await T('#dr-list')) && (await T('#dr-rec-t')) === '살펴본 결과' && !(await p.locator('#dr-rec-n').isVisible()), `3 화면: 기록(${recs.join(' | ')}) · "이 PC 에만" · 뱃지는 「살펴본 결과」로`);
      if (process.env.IRIS_CAPTURE_DIR) await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'doctor-window-records.png') });
      await p.locator('#dr-rec').click(); await sleep(300);
      // 이상한 점을 적는 칸(시안 4 「7-가」): 「치료하기」 바로 위의 한 줄 — 늘 보이고, 안 적어도 된다
      const symGeo = await p.evaluate(() => { const R = (s) => document.querySelector(s).getBoundingClientRect(); const i = R('#dr-sym-in'), b = R('#dr-open'), l = R('#dr-list'); return { h: Math.round(i.height), below: i.top >= l.bottom - 1, above: i.bottom <= b.top + 1 }; });
      const symSay = [await T('#dr-sym-lab'), await T('#dr-sym-opt'), await T('#dr-cta-note')].join(' | ');
      ok(symSay === '다른 이상한 점이 있으면 적어 주세요 | 안 적어도 됩니다 | Doctor가 원인을 찾아 고칩니다 · 시작하기 전에 한 번 묻습니다' && await p.locator('#dr-sym-in').isEnabled() && symGeo.h > 0 && symGeo.h <= 44 && symGeo.below && symGeo.above && !(await p.locator('#dr-trail').isVisible()) && !(await p.locator('#dr-tact').isVisible()), `3 화면: 이상한 점을 적는 한 줄 칸이 확인할 것 아래 · 「치료하기」 바로 위에(안 적어도 됨) · 치료 화면의 띠 · 단추 줄은 보이지 않음 — ${symSay} ${JSON.stringify(symGeo)}`);
      // 「치료하기」는 창 안에서 시작한다 — 안쪽이 시작하지 못하면(여기서는 가짜 Doctor 가 빈 답) 창 밖의 Doctor 창으로 물러난다
      const o0 = called('open'), ts0 = treatCalls('start').length;
      await p.locator('#dr-open').click();
      for (let i = 0; i < 40 && called('open') < o0 + 1; i++) await sleep(200);
      await sleep(500);
      ok(treatCalls('start').length === ts0 + 1 && treatCalls('start').at(-1).args.join(' ') === 'treat start' && called('open') === o0 + 1 && /IRIS Doctor 창을 열었습니다/.test(await body()) && !(await p.locator('#dr-trail').isVisible()) && await p.locator('#dr-open').isVisible(), `3 화면(치료): 창 안에서 시작하지 못하면 바깥 Doctor 창으로 물러난다(시작 1번 · 열기 ${called('open') - o0}번 · 화면은 살펴본 결과 그대로)`);
      // ---- 창 안 계정 연결(2026-12-04 사용자 결정): 계정 줄의 단추는 바깥 Doctor 창을 열지 않고 창 안에서 연결을 시작한다 — 누른 그 줄이 진행을 말한다 ----
      const X_MAIL = 'codex.user@example.com';
      const SUM_BOTH = { ...SUM_OK, codex: { state: 'ready', okAt: '2026-12-04T00:00:00.000Z', failAt: null, account: X_MAIL } };
      const setB = (o = {}, sum = SUM_OK) => fake.set({ summary: { json: sum }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS }, 'connect-cancel': { json: { v: 1, ok: true } }, 'connect-reopen': { json: { v: 1, ok: true } }, ...o });
      const subCalls = (sub) => fake.calls().filter((c) => c.args[0] === 'connect' && c.args[1] === sub);
      const until = async (fn, ms = 8000) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await sleep(200); } }; // 정해진 시간이 아니라 "될 때까지 최대 N초"
      const busyRow = async () => (await p.locator('#dr-strip .dr-acct.busy > *').allTextContents()).join('|');
      const WAIT = { 'connect-start': { json: { v: 1, ok: true, state: 'waiting', service: 'codex' } }, 'connect-status': { json: ST({ state: 'waiting', service: 'codex', mode: 'link', left: 840, age: 0 }) } };
      let openReqs = 0; p.on('request', (rq) => { if (rq.method() === 'POST' && rq.url().endsWith('/api/doctor/open')) openReqs++; });
      const s0 = subCalls('start').length;
      setB(WAIT);
      await p.locator('#dr-strip button[data-acc="codex"]').click();
      const gotWait = await until(async () => (await busyRow()) === '|Codex|브라우저에서 승인해 주세요|14분 남음|브라우저 다시 열기취소');
      ok(gotWait && subCalls('start').length === s0 + 1 && subCalls('start').at(-1).args.join(' ') === 'connect start codex --mode link' && openReqs === 0 && called('open') === o0 + 1, `3 화면(연결): 「연결하기」 = 창 안에서 시작 · 그 줄이 「브라우저에서 승인해 주세요 · 14분 남음 · 다시 열기 · 취소」(바깥 Doctor 창은 열지 않음) — ${await busyRow()}`);
      ok(await p.locator('#dr-strip button[data-acc="claude"]').isDisabled() && await p.locator('#dr-strip .dr-dot.run').count() === 1 && (await p.evaluate(() => document.querySelector('.dr-win').innerText.length)) < 420 && !(await p.locator('#dr-strip').innerText()).includes('http'), `3 화면(연결): 도는 동안 다른 계정의 단추는 잠김 · 창의 글은 짧다(${await p.evaluate(() => document.querySelector('.dr-win').innerText.length)}자)`);
      if (process.env.IRIS_CAPTURE_DIR) await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'doctor-window-connecting.png') });
      await p.locator('#dr-strip button[data-conn="reopen"]').click();
      ok(await until(async () => subCalls('reopen').length === 1 && /브라우저를 다시 엽니다/.test(await body())), '3 화면(연결): 「브라우저 다시 열기」 = 안쪽에 다시 열기를 알림');
      // 창을 닫았다 열어도 이어 보인다(일은 안쪽에서 계속 돈다)
      await p.locator('#dr-close').click(); await sleep(300); await p.locator('#rail-doctor').click();
      ok(await until(async () => (await busyRow()).startsWith('|Codex|브라우저에서 승인해 주세요|')), '3 화면(연결): 창을 닫았다 열어도 진행이 이어 보인다');
      // 승인이 끝나면 → 확인 중(단추 없음) → 연결됨(계정 이름 + 「바꾸기」)
      setB({ ...WAIT, 'connect-status': { json: ST({ state: 'verifying', service: 'codex', mode: 'link', age: 0 }) } });
      ok(await until(async () => (await busyRow()) === '|Codex|연결을 확인하는 중입니다|1분 안팎|') && (await p.locator('#dr-strip button[data-conn]').count()) === 0, '3 화면(연결): 승인 뒤 = 「연결을 확인하는 중입니다 · 1분 안팎」(단추 없음)');
      setB({ ...WAIT, 'connect-status': { json: ST({ state: 'linked', service: 'codex', mode: 'link', age: 0 }) } }, SUM_BOTH);
      ok(await until(async () => (await cells('codex')).join('|') === `|Codex|${X_MAIL}|연결됨|바꾸기`) && (await p.locator('#dr-strip .dr-acct.busy').count()) === 0 && await p.locator('#dr-strip button[data-acc="claude"]').isEnabled(), '3 화면(연결): 끝나면 누르지 않아도 그 줄이 계정 이름 + 「연결됨」 + 「바꾸기」로');
      // 실패 = 그 줄에 까닭 한 마디(옛 연결 · 단추는 그대로)
      setB(WAIT, SUM_BOTH);
      await p.locator('#dr-strip button[data-acc="codex"]').click(); await until(async () => (await busyRow()).startsWith('|Codex|브라우저에서'));
      setB({ ...WAIT, 'connect-status': { json: ST({ state: 'failed', service: 'codex', mode: 'link', why: 'timeout', age: 0 }) } }, SUM_BOTH);
      ok(await until(async () => (await cells('codex')).join('|') === `|Codex|${X_MAIL}|승인 시간이 지났습니다|바꾸기`) && await p.locator('#dr-strip .dr-acct:has(button[data-acc="codex"]) .dr-ast.warn').count() === 1, '3 화면(연결): 실패 = 그 줄에 까닭 한 마디(승인 시간이 지났습니다) · 옛 연결과 단추는 그대로');
      // 취소 = 안쪽에 알리고, 끝나면 평소 줄로(까닭을 적지 않는다)
      setB(WAIT, SUM_BOTH);
      await p.locator('#dr-strip button[data-acc="codex"]').click(); await until(async () => (await busyRow()).startsWith('|Codex|브라우저에서'));
      const c0 = subCalls('cancel').length;
      await p.locator('#dr-strip button[data-conn="cancel"]').click(); await until(async () => subCalls('cancel').length === c0 + 1);
      setB({ ...WAIT, 'connect-status': { json: ST({ state: 'cancelled', service: 'codex', mode: 'link', age: 0 }) } }, SUM_BOTH);
      ok(await until(async () => (await cells('codex')).join('|') === `|Codex|${X_MAIL}|연결됨|바꾸기`) && subCalls('cancel').length === c0 + 1, '3 화면(연결): 「취소」 = 안쪽에 알림 · 끝나면 평소 줄로(옛 연결 그대로)');
      // 시작이 거절되면(치료 중) 그 줄에 까닭
      setB({ 'connect-start': { json: { v: 1, ok: false, why: 'treating' } }, 'connect-status': { json: ST({}) } }, SUM_BOTH);
      await p.locator('#dr-strip button[data-acc="codex"]').click();
      ok(await until(async () => (await cells('codex')).join('|') === `|Codex|${X_MAIL}|치료가 끝난 뒤에 해 주세요|바꾸기`), '3 화면(연결): 시작이 거절되면 그 줄에 까닭(치료가 끝난 뒤에 해 주세요)');
      // Claude 「바꾸기」 = 먼저 묻는다(IRIS 창의 Claude 대화도 그 계정을 쓴다) — 「취소」면 아무것도 시작하지 않는다
      const s1 = subCalls('start').length, k0 = keyCalls().length;
      await p.locator('#dr-strip button[data-acc="claude"]').click(); await until(async () => p.locator('#dlg').isVisible());
      const ask = await p.locator('#dlg .dlg-box').innerText();
      ok(/Claude 계정을 바꿀까요\?/.test(ask) && /IRIS 창의 Claude 대화도 새 대화부터 그 계정을 씁니다/.test(ask) && (await T('#dlg-ok')) === '브라우저 열기' && !ask.includes(MAIL), `3 화면(연결 · Claude 바꾸기): 누르면 먼저 묻는다 — 계정 이름은 싣지 않음`);
      // 영구 시험(2026-12-04 고장): 안내 창이 Doctor 창 뒤에 깔려 단추가 눌리지 않았다 — 단추 한가운데의 맨 위 요소가 그 단추여야 한다(아래의 누름도 실제 마우스로 한다)
      ok(await p.evaluate(() => ['#dlg-ok', '#dlg-cancel'].every((s) => { const b = document.querySelector(s), r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; })), '3 화면: Doctor 창 위에 뜬 안내 창의 단추가 맨 위에 있다(뒤에 깔리지 않음)');
      await p.locator('#dlg-cancel').click(); await sleep(700);
      ok(subCalls('start').length === s1 && keyCalls().length === k0 && (await p.locator('#dr-strip .dr-acct.busy').count()) === 0, '3 화면(연결 · Claude 바꾸기): 「취소」 = 아무것도 시작하지 않음');
      // 「브라우저 열기」 = 로그인을 시크릿 창으로 새로 받고(가짜 도구) → 받으면 곧바로 Doctor 연결 → 연결됨
      fs.writeFileSync(path.join(fakeAuth, 'plan.json'), JSON.stringify({ ms: 6000 }));
      setB({ 'connect-start': { json: { v: 1, ok: true, state: 'verifying', service: 'claude' } }, 'connect-status': { json: ST({ state: 'linked', service: 'claude', mode: 'link', age: 0 }) } }, SUM_BOTH);
      await p.locator('#dr-strip button[data-acc="claude"]').click(); await until(async () => p.locator('#dlg').isVisible()); await p.locator('#dlg-ok').click();
      const keyWait = await until(async () => /^\|Claude\|브라우저에서 승인해 주세요\|1[45]분 남음\|브라우저 다시 열기취소$/.test(await busyRow()), 5000);
      ok(keyWait && keyCalls().length === k0 + 1 && keyCalls().at(-1)[0] === '--private' && keyCalls().at(-1).includes('--timeout') && subCalls('start').length === s1, `3 화면(연결 · Claude 바꾸기): 「브라우저 열기」 = 로그인을 시크릿 창으로 새로 받는다(그동안 그 줄이 승인을 기다림 · Doctor 는 아직 부르지 않음) — ${await busyRow()}`);
      ok(await until(async () => subCalls('start').length === s1 + 1 && (await cells('claude')).join('|') === `|Claude|${MAIL}|연결됨 · 362일 남음|바꾸기`, 12000) && subCalls('start').at(-1).args.join(' ') === 'connect start claude --mode link', '3 화면(연결 · Claude 바꾸기): 로그인을 받으면 곧바로 Doctor 연결 → 그 줄이 「연결됨」으로');
      const dlog = fs.readFileSync(path.join(state, 'daemon.log'), 'utf8');
      ok(/doctor connect: claude key start/.test(dlog) && /auth: 1년 열쇠 발급\(doctor\) ok/.test(dlog) && !dlog.includes('FAKE-STATE') && !dlog.includes(MAIL) && !dlog.includes(X_MAIL), '3 화면(연결): 로그에는 결과 낱말만(승인 주소 · 계정 이름 없음)');
      setB({}, SUM_OK); await p.evaluate(() => fetch('/api/doctor?fresh=1')); await p.locator('#dr-close').click(); await sleep(200); await p.locator('#rail-doctor').click(); await sleep(1300);
      // 코덱스 검토 지적: 다시 그려져도(계정 · 살펴보기 답이 늦게 와도) 키보드 초점이 같은 단추에 남는다
      // (살펴보는 도중에 단추로 초점을 옮긴다 → 살펴보기 답과 기록 건수 답이 늦게 와서 화면이 두 번 다시 그려진다)
      await p.evaluate(() => { document.querySelector('#dr-again').click(); document.querySelector('#dr-strip button[data-acc="codex"]').focus(); });
      const midFocus = await p.evaluate(() => document.activeElement?.dataset.acc === 'codex' && document.querySelector('#dr-big').textContent === '살펴보는 중');
      await sleep(1500);
      ok(midFocus && await p.evaluate(() => document.activeElement?.dataset.acc === 'codex' && document.activeElement.isConnected && document.querySelector('#dr-big').textContent !== '살펴보는 중'), '3 화면: 살펴보는 도중 뱃지에 둔 초점이, 답이 와서 다시 그려진 뒤에도 같은 뱃지에');
      // 코덱스 검토 지적: 살펴보기는 됐지만 기록하지 못했으면 그렇다고 알린다(치료 단추는 그대로)
      fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: { ...CK_BAD, recorded: false } }, records: { json: RECS } });
      await p.locator('#dr-again').click(); await sleep(1300);
      ok(await p.locator('#dr-rec-warn').isVisible() && (await T('#dr-rec-warn')) === '이번 결과는 기록하지 못했습니다' && (await T('#dr-big')) === '고칠 것이 2가지 있습니다' && await p.locator('#dr-open').isEnabled(), '3 화면: 기록하지 못했으면 "이번 결과는 기록하지 못했습니다"(결과와 치료 단추는 그대로)');
      // 모두 정상
      fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_OK }, records: { json: RECS } });
      await p.locator('#dr-again').click(); await sleep(1300);
      ok((await T('#dr-big')) === '모두 정상입니다' && (await T('#dr-sub')) === '2가지를 살펴봤습니다' && await p.locator('#dr-seal').evaluate((s) => s.classList.contains('ok')) && (await p.locator('#dr-list .dr-item').count()) === 0 && (await T('#dr-rest')).trim() === '살펴본 것 보기' && (await T('#dr-open')) === '적은 내용으로 원인 찾기' && await p.locator('#dr-open').evaluate((b) => b.classList.contains('ghost') && b.disabled) && (await T('#dr-sym-lab')) === '그래도 이상한 점이 있으면 적어 주세요' && await p.locator('#dr-sym-in').isEnabled() &&!(await p.locator('#rail-doctor').evaluate((b) => b.classList.contains('warn'))), '3 화면: 모두 정상 = 초록 도장 · 치료 단추를 내세우지 않음 · 작업목록 단추도 평소 모양');
      if (process.env.IRIS_CAPTURE_DIR) await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'doctor-window-ok.png') });
      // 검진 실패 = 정상이라고 하지 않고, 치료 단추는 그대로
      fake.set({ summary: { mode: 'garbage' }, open: { json: { ok: true, others: 0 } }, checkup: { mode: 'garbage' }, records: { json: RECS } });
      await p.locator('#dr-again').click(); await sleep(1300);
      ok((await T('#dr-big')) === '살펴보지 못했습니다' && await p.locator('#dr-seal').evaluate((s) => s.classList.contains('warn')) && await p.locator('#dr-open').isEnabled() && (await T('#dr-open')) === '치료하기' && !(await p.locator('#dr-rest').isVisible()), '3 화면: 살펴보기 실패 = "살펴보지 못했습니다"(정상이라고 하지 않음) · 치료 단추는 됨');
      await p.evaluate(() => fetch('/api/doctor?fresh=1')); await p.locator('#dr-close').click(); await sleep(200); await p.locator('#rail-doctor').click(); await sleep(1300);
      ok((await p.locator('#dr-strip .dr-acct').allTextContents()).every((t) => /계정 상태를 읽지 못했습니다확인 못 함확인하기$/.test(t)) && (await p.locator('#dr-strip .dr-btn.off').count()) === 2 && (await p.locator('#dr-strip .dr-btn.add').count()) === 0 && (await T('#dr-big')) !== '먼저 계정을 연결해 주세요' && !(await p.locator('#dr-strip').innerText()).includes('@'), '3 화면: 계정 상태를 못 읽으면 "확인 못 함"(「연결하기」 · 계정 연결 화면으로 보이지 않고, 앞서 본 이름도 남기지 않음)');
      // ---- 계정이 하나도 없을 때(시안 1-나): 결과 대신 계정 연결 화면 ----
      const reopen = async () => { await p.evaluate(() => fetch('/api/doctor?fresh=1')); await p.locator('#dr-close').click(); await sleep(200); await p.locator('#rail-doctor').click(); await sleep(1300); };
      fake.set({ summary: { json: SUM_NONE }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS } });
      await reopen();
      const cards = await p.locator('#dr-list .dr-acard').allTextContents();
      ok((await T('#dr-big')) === '먼저 계정을 연결해 주세요' && await p.locator('#dr-seal').evaluate((s) => s.classList.contains('link') && !!s.querySelector('svg')) && cards.length === 2 && /^Claude.*Claude 연결하기$/.test(cards[0]) && /^Codex.*Codex 연결하기$/.test(cards[1]) && (await p.locator('#dr-list .dr-item').count()) === 0, `3 화면(계정 없음): 결과 대신 계정 연결 — 카드 둘(${cards.join(' | ')})`);
      ok(!(await p.locator('#dr-strip').isVisible()) && !(await p.locator('#dr-open').isVisible()) && !(await p.locator('#dr-rest').isVisible()) && !(await p.locator('#dr-again').isVisible()) && (await T('#dr-when')) === '' && await p.locator('#dr-rec').isVisible() && await p.locator('#dr-list button[data-skip]').isVisible(), '3 화면(계정 없음): 띠 · 치료 단추 · 「다시 살펴보기」는 없고, 맨 아래 「계정 없이 살펴보기만 하기」와 지난 기록은 있음');
      if (process.env.IRIS_CAPTURE_DIR) await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'doctor-window-connect.png') });
      ok((await T('#dr-list .dr-tip')) === '누르면 브라우저가 열립니다. 승인하면 이 창에 「연결됨」이 뜹니다.', '3 화면(계정 없음): 안내 = 브라우저가 열린다');
      // Claude 카드: IRIS 에 쓸 로그인이 없으면 먼저 묻는다 — 「취소」면 아무것도 시작하지 않는다
      const o1 = called('open'), k1 = keyCalls().length;
      setB({ 'connect-start': { json: { v: 1, ok: false, why: 'no-iris-key' } }, 'connect-status': { json: ST({}) } }, SUM_NONE);
      await p.locator('#dr-list .dr-acard button[data-acc="claude"]').click(); await until(async () => p.locator('#dlg').isVisible());
      const ask2 = await p.locator('#dlg .dlg-box').innerText();
      ok(/Claude 로그인을 새로 받을까요\?/.test(ask2) && /IRIS 창의 Claude 대화도 함께 씁니다/.test(ask2) && subCalls('start').at(-1).args.join(' ') === 'connect start claude --mode link', '3 화면(계정 없음 · Claude): IRIS 에 쓸 로그인이 없으면 새로 받을지 먼저 묻는다');
      await p.locator('#dlg-cancel').click(); await sleep(700);
      ok(keyCalls().length === k1 && called('open') === o1 && (await p.locator('#dr-list .dr-acard.busy').count()) === 0 && (await p.locator('#dr-list .dr-acard').count()) === 2, '3 화면(계정 없음 · Claude): 「취소」 = 아무것도 시작하지 않음(바깥 Doctor 창도 열지 않음)');
      // Codex 카드: 누른 카드가 진행을 말한다 → 연결되면 이 화면이 결과 화면 + 계정 띠로 바뀐다
      setB(WAIT, SUM_NONE);
      await p.locator('#dr-list .dr-acard button[data-acc="codex"]').click();
      const cardBusy = await until(async () => (await p.locator('#dr-list .dr-acard.busy').allTextContents()).join('') === 'Codex브라우저에서 승인해 주세요 · 14분 남음브라우저 다시 열기취소');
      ok(cardBusy && await p.locator('#dr-list .dr-acard button[data-acc="claude"]').isDisabled() && (await T('#dr-big')) === '먼저 계정을 연결해 주세요' && called('open') === o1, `3 화면(계정 없음 · Codex): 누른 카드가 「브라우저에서 승인해 주세요 · 남은 시간 · 다시 열기 · 취소」로 · 다른 카드는 잠김 — ${(await p.locator('#dr-list .dr-acard.busy').allTextContents()).join('')}`);
      if (process.env.IRIS_CAPTURE_DIR) await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'doctor-window-connect-busy.png') });
      setB({ ...WAIT, 'connect-status': { json: ST({ state: 'linked', service: 'codex', mode: 'link', age: 0 }) } }, { ...SUM_NONE, codex: { state: 'ready', okAt: '2026-12-04T00:00:00.000Z', failAt: null, account: X_MAIL } });
      ok(await until(async () => (await T('#dr-big')) !== '먼저 계정을 연결해 주세요' && await p.locator('#dr-strip').isVisible() && (await cells('codex')).join('|') === `|Codex|${X_MAIL}|연결됨|바꾸기`), '3 화면(계정 없음 · Codex): 연결되면 누르지 않아도 결과 화면 + 계정 띠(계정 이름 · 「연결됨」)로 바뀜');
      setB({}, SUM_NONE); await reopen();
      // 살펴보기만 하기 = 지금까지의 결과 화면(띠에는 두 계정 모두 「연결하기」) — 창을 닫았다 열면 다시 계정 연결 화면
      await p.locator('#dr-list button[data-skip]').click(); await sleep(400);
      ok((await T('#dr-big')) === '고칠 것이 2가지 있습니다' && await p.locator('#dr-strip').isVisible() && (await p.locator('#dr-strip .dr-btn.add').count()) === 2 && await p.locator('#dr-open').isVisible() && /위의 계정 줄에서 계정을 연결해 주세요/.test(await T('#dr-cta-note')), '3 화면(계정 없음): 「살펴보기만 하기」 = 결과 화면 · 띠의 두 줄 모두 「연결하기」 · 치료 단추');
      ok(await p.locator('#dr-sym-in').isDisabled() && (await T('#dr-sym-opt')) === '계정을 연결하면 쓸 수 있습니다' && await p.locator('#dr-open').isEnabled() && /정해진 처방은 계정 없이도 됩니다/.test(await T('#dr-cta-note')), '3 화면(계정 없음): 이상한 점을 적는 칸은 잠기고 까닭을 말한다(정해진 처방의 「치료하기」는 그대로 됨)');
      await p.keyboard.press('Escape'); await sleep(300);
      ok((await T('#rail-doctor-st')) === '고장' || (await T('#rail-doctor-st')) === '계정 없음', `3 화면(계정 없음): 작업목록 단추의 꼬리표(${await T('#rail-doctor-st')})`);
      await p.locator('#rail-doctor').click(); await sleep(1300);
      ok((await T('#dr-big')) === '먼저 계정을 연결해 주세요', '3 화면(계정 없음): 창을 닫았다 열면 다시 계정 연결 화면');
      // 바깥 창에서 연결을 마치고 돌아오면(창이 다시 앞으로 오면) 스스로 바뀐다 — 정해진 시간이 아니라 "바뀔 때까지 최대 12초"
      fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS } });
      let turned = false; for (let i = 0; i < 24 && !turned; i++) { await p.evaluate(() => window.dispatchEvent(new Event('focus'))); await sleep(500); turned = (await T('#dr-big')) !== '먼저 계정을 연결해 주세요' && await p.locator('#dr-strip').isVisible(); }
      ok(turned && (await cells('claude')).join('|') === `|Claude|${MAIL}|연결됨 · 362일 남음|바꾸기`, '3 화면(계정 없음): 연결을 마치고 돌아오면 누르지 않아도 결과 화면 + 계정 띠로 바뀜');
      // 하나는 「없음」, 하나는 「못 읽음」 = 계정 없음이 아니다(계정 연결 화면으로 가지 않는다)
      fake.set({ summary: { json: { ...SUM_NONE, codex: { state: 'unreadable', okAt: null, failAt: null, account: null } } }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS } });
      await reopen();
      ok((await T('#dr-big')) === '고칠 것이 2가지 있습니다' && (await cells('codex')).join('|') === '|Codex|연결 정보를 읽지 못했습니다|확인 필요|다시 연결', '3 화면: 한 계정이 「못 읽음」이면 계정 없음으로 치지 않음(결과 화면 그대로)');
      // 고장이 나온 뒤 작업목록 단추의 꼬리표
      fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: CK_BAD }, records: { json: RECS } });
      await p.locator('#dr-again').click(); await sleep(1300);
      await p.keyboard.press('Escape'); await sleep(400);
      ok(!(await p.locator('#dr-modal').isVisible()) && (await T('#rail-doctor-st')) === '고장' && await p.locator('#rail-doctor').evaluate((b) => b.classList.contains('warn')), '3 화면: Esc = 창 닫기 · 고장이 나온 뒤 작업목록 단추에 「고장」');
      // ---- 창 안 치료(2026-12-04 사용자 결정 — 시안 4 「6-가」 걸음 띠 + 지금 걸음 한 장 · 「7-가」 이상한 점을 적는 한 줄 칸) ----
      // 가짜 Doctor 의 `treat status` 답을 바꿔 가며 네 화면을 끝까지 본다 — 실제 살펴보기 · 에이전트 · 처방 접촉 0.
      const setT = (o = {}, ck = CK_BAD) => fake.set({ summary: { json: SUM_OK }, open: { json: { ok: true, others: 0 } }, checkup: { json: ck }, records: { json: RECS }, 'treat-start': { json: { v: 1, ok: true, state: 'finding' } }, 'treat-status': { json: TS({}) }, 'treat-answer': { json: { v: 1, ok: true } }, 'treat-stop': { json: { v: 1, ok: true } }, ...o });
      const trail = () => p.evaluate(() => [...document.querySelectorAll('#dr-trail .dr-st')].map((s) => `${s.classList.contains('now') ? '>' : s.classList.contains('past') ? 'v' : '-'}${s.textContent.replace(/^\d/, '')}`).join(' '));
      const tact = async () => (await p.locator('#dr-tact button').allTextContents()).join('|');
      const frame = () => p.evaluate(() => document.querySelector('.dr-win').innerText.length - document.querySelector('#dr-list').innerText.length); // 계획 · 결과 카드의 글(안쪽이 준 글)을 뺀 틀의 글
      const shot = async (name) => { if (process.env.IRIS_CAPTURE_DIR) await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, name) }); };
      const o2 = called('open'), r2 = openReqs, tsA = treatCalls('start').length, an0 = treatCalls('answer').length, sp0 = treatCalls('stop').length;
      setT();
      await p.evaluate(() => fetch('/api/doctor?fresh=1')); await p.locator('#rail-doctor').click(); await sleep(1300); // 계정 줄을 새로 읽는다(앞의 시험이 「못 읽음」으로 두었다 — 계정이 없으면 칸이 잠긴다)
      // ① 칸에 글을 친다(숫자 · 글자가 본체의 단축키로 새지 않는다) → Enter = 「치료하기」
      await p.locator('#dr-sym-in').click(); await p.keyboard.type(SYM, { delay: 5 });
      ok((await p.locator('#dr-sym-in').inputValue()) === SYM && await p.locator('#dr-modal').isVisible() && (await T('#dr-open')) === '치료하기' && treatCalls('start').length === tsA, '3 화면(치료): 칸에 친 글이 그대로 들어간다(숫자 · 글자가 단축키로 새지 않음) · 치기만 해서는 아무것도 시작하지 않음');
      setT({ 'treat-status': { json: T_FIND } });
      await p.keyboard.press('Enter');
      const found = await until(async () => (await T('#dr-big')) === '원인을 찾는 중입니다' && (await trail()) === '>원인 찾기 -계획 확인 -고치는 중 -결과' && (await T('#dr-sub')).startsWith('Claude가 ')); // 누른 직후의 자리 표시(「Doctor가 …」)가 아니라 안쪽의 상태가 올 때까지
      const tcA = treatCalls('start').at(-1);
      ok(found && treatCalls('start').length === tsA + 1 && tcA.args.join(' ') === 'treat start --symptom-stdin' && tcA.stdin.trim() === SYM && (await p.locator('#dr-sym-in').inputValue()) === '' && openReqs === r2 && called('open') === o2, `3 화면(치료): Enter = 창 안에서 시작 — 적은 글은 표준 입력으로 · 걸음 띠 「원인 찾기」(바깥 Doctor 창은 열지 않음) — ${await trail()}`);
      ok((await T('#dr-sub')) === 'Claude가 살펴보고 있습니다 · 아무것도 바꾸지 않습니다 · 2분째(길면 10분)' && (await tact()) === '그만두기' && (await T('#dr-foot-note')) === '이 창을 닫아도 계속됩니다' && !(await p.locator('#dr-act').isVisible()) && !(await p.locator('#dr-again').isVisible()) && !(await p.locator('#dr-rest').isVisible()) && (await p.locator('#dr-list .dr-item').count()) === 0 && await p.locator('#dr-strip button[data-acc="claude"]').isDisabled() && await p.locator('#dr-strip button[data-acc="codex"]').isDisabled() && (await p.evaluate(() => document.querySelector('.dr-win').innerText.length)) < 420, `3 화면(치료 · 원인 찾기): 누가 · 아무것도 바꾸지 않음 · 몇 분째 · 〔그만두기〕 · "이 창을 닫아도 계속됩니다" · 계정 단추와 「다시 살펴보기」는 잠김(${await T('#dr-sub')})`);
      await shot('doctor-treat-finding.png');
      // ② 창을 닫아도 계속 — 작업목록 단추에 「치료 중」 · 계획이 나오면 한 번 알린다
      await p.locator('#dr-close').click(); await sleep(400);
      ok((await T('#rail-doctor-st')) === '치료 중' && await p.locator('#rail-doctor').evaluate((b) => b.classList.contains('run') && !b.classList.contains('warn')), '3 화면(치료): 창을 닫으면 작업목록 단추에 「치료 중」');
      setT({ 'treat-status': { json: T_ASK } });
      const told = await until(async () => /IRIS Doctor가 고칠 계획을 세웠습니다/.test(await body()), 14000);
      ok(told && (await T('#rail-doctor-st')) === '확인 필요', `3 화면(치료): 창을 닫아 둔 사이 계획이 나오면 한 번 알리고 단추에 「확인 필요」(${await T('#rail-doctor-st')})`);
      await p.locator('#rail-doctor').click();
      const asked = await until(async () => (await trail()) === 'v원인 찾기 >계획 확인 -고치는 중 -결과' && (await p.locator('#dr-list .dr-pl').count()) === 2);
      const plan = await p.locator('#dr-list .dr-pl').allTextContents(), planAll = await T('#dr-list');
      ok(asked && /^1꺼진 IRIS Gate 켜기원인IRIS Gate 프로그램이 꺼져 있습니다\.하는 일파일을 바꾸지 않고 프로그램을 켭니다\.영향열려 있는 대화를 끊지 않습니다\.$/.test(plan[0]) && /^2Claude 가 직접 고칩니다원인 추정원인코덱스 설정 파일의 한 줄이 옛 자리를 가리킵니다\.하는 일그 줄을 지금 자리로 고칩니다\.안 되면설정 파일을 처음 값으로 되돌립니다\.영향새로 여는 코덱스 대화부터 적용됩니다\.주의열려 있는 대화가 끝납니다\.$/.test(plan[1]), `3 화면(치료 · 계획): 카드 = 원인 · 하는 일 · 안 되면 · 영향 · 주의(확인하지 못한 원인은 「원인 추정」) — ${plan.join(' | ')}`);
      ok(/직접 하실 일공유기를 껐다 켜 주세요/.test(planAll) && /지키는 것 — 바꾸기 전을 떠 두고, 하나 바꿀 때마다 다시 살펴봅니다\. 나빠지면 되돌립니다\./.test(planAll) && (await tact()) === '그만두기|치료 시작' && (await T('#dr-foot-note')) === '누르기 전에는 아무것도 바뀌지 않습니다' && !(await p.locator('#dr-hero').isVisible()) && treatCalls('answer').length === an0 && (await frame()) < 420, `3 화면(치료 · 계획): 직접 하실 일 · 지키는 것 · 〔그만두기〕〔치료 시작〕 · "누르기 전에는 아무것도 바뀌지 않습니다"(틀의 글 ${await frame()}자)`);
      ok(await p.evaluate(() => { const R = (s) => document.querySelector(s).getBoundingClientRect(); const w = R('.dr-win'), t = R('#dr-tact'), f = R('.dr-foot'), b = [...document.querySelectorAll('#dr-tact button')].map((x) => x.getBoundingClientRect()); return w.bottom <= innerHeight + 1 && w.top >= -1 && t.bottom <= f.top + 1 && b.length === 2 && b.every((x) => x.height > 20 && x.bottom <= w.bottom && document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)?.closest('#dr-tact')); }), '3 화면(치료 · 계획): 카드가 길어도 창이 화면 밖으로 나가지 않고 단추 줄은 늘 보인다');
      await shot('doctor-treat-plan.png');
      // ③ 「치료 시작」(실제 마우스) = 안쪽에 yes 한 번 → 고치는 중
      await p.locator('#dr-tact button[data-treat="yes"]').click();
      await until(async () => treatCalls('answer').length === an0 + 1);
      setT({ 'treat-status': { json: T_RUN } });
      const running = await until(async () => (await trail()) === 'v원인 찾기 v계획 확인 >고치는 중 -결과' && (await p.locator('#dr-list .dr-pl').count()) === 2);
      const runc = await p.locator('#dr-list .dr-pl').allTextContents();
      ok(running && treatCalls('answer').length === an0 + 1 && treatCalls('answer').at(-1).args.join(' ') === 'treat answer yes' && runc[0] === '1꺼진 IRIS Gate 켜기해결확인IRIS Gate 가 답합니다.' && runc[1] === '2Claude 가 직접 고칩니다고치는 중 · 3분째지금방법 1 / 4 · 끝나면 다시 살펴봅니다(길면 20분)' && await p.locator('#dr-list .dr-pl.run .dr-pill.run').count() === 1 && (await tact()) === '멈추기' && (await T('#dr-foot-note')) === '이 창을 닫아도 계속됩니다' && await p.locator('#dr-strip button[data-acc="codex"]').isDisabled(), `3 화면(치료 · 고치는 중): 「치료 시작」 = 안쪽에 yes 한 번 · 끝난 것은 꼬리표 · 도는 것은 "고치는 중 · N분째 · 방법 a / m" · 〔멈추기〕 — ${runc.join(' | ')}`);
      await shot('doctor-treat-running.png');
      // ④ 창을 닫아 둔 사이에 끝나면 한 번 알리고, 열면 결과가 보인다(새로 살펴본다)
      const ck0 = called('checkup');
      await p.locator('#dr-close').click(); await sleep(400);
      setT({ 'treat-status': { json: T_DONE } }, CK_OK);
      const ended = await until(async () => /IRIS Doctor가 치료를 마쳤습니다/.test(await body()), 14000);
      ok(ended && await until(async () => called('checkup') > ck0) && (await T('#rail-doctor-st')) !== '치료 중', '3 화면(치료): 창을 닫아 둔 사이에 끝나면 한 번 알리고 새로 살펴본다(단추의 「치료 중」은 사라짐)');
      await p.locator('#rail-doctor').click();
      const doneUp = await until(async () => (await T('#dr-big')) === '고쳤습니다' && (await trail()) === 'v원인 찾기 v계획 확인 v고치는 중 >결과');
      const resc = await p.locator('#dr-list .dr-pl').allTextContents();
      ok(doneUp && (await T('#dr-sub')) === '2가지를 고치고, 다시 살펴보니 모두 정상입니다' && resc.length === 2 && resc[0] === '1꺼진 IRIS Gate 켜기해결한 일프로그램을 켰습니다.확인IRIS Gate 가 답합니다.' && resc[1] === '2Claude 가 직접 고침해결한 일코덱스 설정 파일의 한 줄을 고쳤습니다.' && (await tact()) === '확인' && (await T('#dr-foot-note')) === '고치기 전의 상태는 이 PC 의 진료 기록에 남아 있습니다' && await p.locator('#dr-seal').evaluate((s) => s.classList.contains('ok')) && (await frame()) < 420 && !(await p.locator('.dr-win').innerText()).includes('records'), `3 화면(치료 · 결과): 「고쳤습니다」 + 한 일 · 확인 · 〔확인〕 · 진료 기록은 "이 PC 에" 라고만(자리는 싣지 않음) — ${resc.join(' | ')}`);
      await shot('doctor-treat-done.png');
      // ⑤ 「확인」 = 새로 살펴본 화면으로 · 이미 확인한 지난 결과는 창을 다시 열어도 뜨지 않는다
      await p.locator('#dr-tact button[data-treat="ok"]').click();
      ok(await until(async () => (await T('#dr-big')) === '모두 정상입니다' && !(await p.locator('#dr-trail').isVisible())) && await p.locator('#dr-act').isVisible() && !(await p.locator('#dr-tact').isVisible()) && (await T('#dr-foot-note')) === '' && await p.locator('#dr-again').isVisible() && await p.locator('#dr-strip button[data-acc="codex"]').isEnabled() && (await T('#dr-sym-lab')) === '그래도 이상한 점이 있으면 적어 주세요', '3 화면(치료): 「확인」 = 새로 살펴본 결과 화면으로(띠 · 단추 줄은 사라지고 계정 단추 · 「다시 살펴보기」가 풀림)');
      setT({ 'treat-status': { json: { ...T_DONE, age: 3600 } } }, CK_OK);
      await p.locator('#dr-close').click(); await sleep(300); await p.locator('#rail-doctor').click(); await sleep(1300);
      ok((await T('#dr-big')) === '모두 정상입니다' && !(await p.locator('#dr-trail').isVisible()), '3 화면(치료): 오래전에 끝난 결과는 창을 다시 열어도 뜨지 않는다');
      // ⑥ 모두 정상이어도 적은 글이 있으면 원인을 찾는다 → 계획에서 「그만두기」 = 안쪽에 no · 결과 화면 없이 돌아온다
      await p.locator('#dr-sym-in').fill('인쇄가 안 돼요');
      ok(await p.locator('#dr-open').isEnabled() && !(await p.locator('#dr-open').evaluate((b) => b.classList.contains('ghost'))) && (await T('#dr-cta-note')) === '아무것도 바꾸지 않고 원인부터 찾습니다 · 고치기 전에 한 번 묻습니다', '3 화면(치료): 모두 정상이어도 이상한 점을 적으면 「적은 내용으로 원인 찾기」가 켜진다');
      setT({ 'treat-status': { json: T_ASK } }, CK_OK);
      await p.locator('#dr-open').click();
      await until(async () => (await tact()) === '그만두기|치료 시작');
      await p.locator('#dr-tact button[data-treat="no"]').click();
      await until(async () => treatCalls('answer').length === an0 + 2);
      setT({ 'treat-status': { json: TS({ state: 'cancelled', age: 0 }) } }, CK_OK);
      ok(await until(async () => !(await p.locator('#dr-trail').isVisible()) && (await T('#dr-big')) === '모두 정상입니다') && treatCalls('answer').at(-1).args.join(' ') === 'treat answer no' && treatCalls('start').at(-1).stdin.trim() === '인쇄가 안 돼요' && !/치료를 그만두었습니다/.test(await body()), '3 화면(치료 · 계획): 「그만두기」 = 안쪽에 no · 결과 화면 없이 살펴본 화면으로 돌아온다');
      // ⑦ 고치는 중 「멈추기」 = 안쪽에 stop 한 번 → 「멈추는 중」(잠김) → 「멈췄습니다」 + 시작하지 않은 것
      await p.locator('#dr-sym-in').fill('인쇄가 안 돼요');
      setT({ 'treat-status': { json: T_RUN } }, CK_OK);
      await p.locator('#dr-open').click();
      await until(async () => (await tact()) === '멈추기');
      await p.locator('#dr-tact button[data-treat="stop"]').click();
      await until(async () => treatCalls('stop').length === sp0 + 1);
      setT({ 'treat-status': { json: { ...T_RUN, stopping: true } } }, CK_OK);
      ok(await until(async () => (await tact()) === '멈추는 중' && await p.locator('#dr-tact button').isDisabled() && /멈추는 중입니다 — 새로 바꾸지 않고, 나빠진 것이 있으면 되돌립니다\./.test(await T('#dr-list'))) && treatCalls('stop').length === sp0 + 1 && treatCalls('stop').at(-1).args.join(' ') === 'treat stop', '3 화면(치료 · 고치는 중): 「멈추기」 = 안쪽에 stop 한 번 → 「멈추는 중」(다시 누를 수 없음)');
      setT({ 'treat-status': { json: TS({ state: 'done', agent: 'claude', age: 0, result: T_RES({ outcome: 'improved', halted: 'stopped', pending: ['Claude 가 직접 고칩니다'], items: [T_RES().items[0]] }) }) } }, CK_OK);
      ok(await until(async () => (await T('#dr-big')) === '멈췄습니다') && (await T('#dr-sub')) === '시작하지 않은 것이 1가지 있습니다' && /시작하지 않은 것 — Claude 가 직접 고칩니다/.test(await T('#dr-list')) && await p.locator('#dr-seal').evaluate((s) => s.classList.contains('warn') && !!s.querySelector('svg')), '3 화면(치료 · 결과): 멈춘 치료 = 「멈췄습니다」 + 시작하지 않은 것');
      await p.locator('#dr-tact button[data-treat="ok"]').click(); await until(async () => !(await p.locator('#dr-trail').isVisible()));
      // ⑧ 살펴보기에 잡히지 않는 문제 = 「해 봤습니다 — 직접 확인해 주세요」(고쳤다고 하지 않는다)
      await p.locator('#dr-sym-in').fill('인쇄가 안 돼요');
      setT({ 'treat-status': { json: TS({ state: 'done', agent: 'claude', age: 0, symptom: true, result: T_RES({ outcome: 'improved', items: [{ key: 'agent', title: 'Claude 가 직접 고침', outcome: 'unverified', note: '살펴보기로는 확인할 수 없습니다.', did: ['프린터 설정을 바꿨습니다.'] }] }) }) } }, CK_OK);
      await p.locator('#dr-open').click();
      const tried = await until(async () => (await T('#dr-big')) === '해 봤습니다 — 직접 확인해 주세요');
      ok(tried && (await p.locator('#dr-list .dr-pl .dr-pill').allTextContents()).join('|') === '직접 확인' && await p.locator('#dr-seal').evaluate((s) => !s.classList.contains('ok')) && !/고쳤습니다|해결/.test((await p.locator('.dr-main').innerText()).replace('고쳐졌는지는', '')), `3 화면(치료 · 결과): 살펴보기에 잡히지 않는 문제는 「해 봤습니다 — 직접 확인해 주세요」 · 꼬리표 「직접 확인」(고쳤다고 하지 않음)`);
      await shot('doctor-treat-unverified.png');
      await p.locator('#dr-tact button[data-treat="ok"]').click(); await until(async () => !(await p.locator('#dr-trail').isVisible()));
      // ⑨ 끝내지 못한 치료 = 까닭의 말(안전 점검)
      await p.locator('#dr-sym-in').fill('인쇄가 안 돼요');
      setT({ 'treat-status': { json: TS({ state: 'failed', why: 'guard', age: 0 }) } }, CK_OK);
      await p.locator('#dr-open').click();
      ok(await until(async () => (await T('#dr-big')) === '안전 점검에서 멈췄습니다') && /IRIS 설치 프로그램을 다시 실행해 주세요/.test(await T('#dr-sub')) && (await tact()) === '확인' && (await T('#dr-foot-note')) === '' && (await trail()).endsWith('>결과'), '3 화면(치료): 끝내지 못하면 까닭의 말(안전 점검에서 멈췄습니다) + 〔확인〕');
      await p.locator('#dr-tact button[data-treat="ok"]').click(); await until(async () => !(await p.locator('#dr-trail').isVisible()));
      // ⑩ 시작이 거절되면: 다른 치료 중 · 계정 연결 중 = 한 줄로 알리고 바깥 창은 열지 않는다(적은 글은 그대로 남는다)
      await p.locator('#dr-sym-in').fill('인쇄가 안 돼요');
      setT({ 'treat-start': { json: { v: 1, ok: false, why: 'busy' } } }, CK_OK);
      await p.locator('#dr-open').click();
      const saidBusy = await until(async () => /다른 치료가 진행 중입니다/.test(await body()));
      setT({ 'treat-start': { json: { v: 1, ok: false, why: 'connecting' } } }, CK_OK);
      await p.locator('#dr-open').click();
      const saidConn = await until(async () => /계정 연결이 끝난 뒤에 해 주세요/.test(await body()));
      ok(saidBusy && saidConn && called('open') === o2 && openReqs === r2 && !(await p.locator('#dr-trail').isVisible()) && (await p.locator('#dr-sym-in').inputValue()) === '인쇄가 안 돼요', '3 화면(치료): 시작이 거절되면(다른 치료 중 · 계정 연결 중) 한 줄로 알림 — 바깥 Doctor 창은 열지 않고 적은 글은 남는다');
      const tlog = fs.readFileSync(path.join(state, 'daemon.log'), 'utf8');
      ok(/doctor treat: start finding symptom/.test(tlog) && /doctor treat answer yes: ok/.test(tlog) && /doctor treat answer no: ok/.test(tlog) && /doctor treat stop: ok/.test(tlog) && /doctor treat: done resolved/.test(tlog) && !tlog.includes('코덱스 대화') && !tlog.includes('인쇄가') && !tlog.includes('꺼진 IRIS Gate') && !tlog.includes('프린터'), '3 화면(치료): 로그에는 낱말만(적은 글 · 계획 · 결과의 글 없음)');
      await p.locator('#dr-sym-in').fill(''); setT(); await p.locator('#dr-again').click(); await sleep(1300);
      await p.keyboard.press('Escape'); await sleep(400);
      // 설정: 목차는 아홉 줄 그대로
      await p.locator('#btn-settings').click(); await sleep(900);
      ok((await p.locator('#st-nav .st-nav-i').count()) === 9, '3 화면: 설정 목차 아홉 줄(IRIS Doctor 탭 없음)');
      ok(errs.length === 0, `3 화면: 페이지 오류 0${errs.length ? ' — ' + errs.join(' | ') : ''}`);
      // Doctor 가 없는 데몬: 단추가 하나도 보이지 않는다
      const q = await browser.newPage({ viewport: { width: 1280, height: 860 } });
      await q.goto(`${B}/`); await sleep(2200);
      ok(!(await q.locator('#rail-doctor').isVisible()) && (await q.evaluate(() => [...document.querySelectorAll('[data-doctor]')].every((b) => getComputedStyle(b).display === 'none'))) && !(await q.evaluate(() => DoctorView.show())), '3 화면(Doctor 없음): 작업목록 단추 · 곳곳의 단추가 보이지 않고 창도 뜨지 않음');
    }
  }
} catch (x) { fail++; console.log(`FAIL unexpected — ${x.message}`); }
finally {
  try { await browser?.close(); } catch {}
  for (const c of [d, d2]) { try { process.kill(c.pid); } catch {} } // 이 검사가 띄운 두 시험 데몬만(번호로)
  await sleep(600);
  fake.rm(); for (const s of [state, mods, st2, fakeAuth, fakeClaude]) { try { fs.rmSync(s, { recursive: true, force: true }); } catch {} }
}
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
