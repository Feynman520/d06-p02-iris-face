// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 계정을 바꾼 뒤 이어 열기(2026-12-14 사용자 신고 "터미널에는 출력이 됐는데 대화에서는 기록에 아직 안 보입니다") 무접촉 검사.
//   클로드코드는 다른 계정으로 --resume 하면 두 번 묻고("다른 계정의 대화" → "이 계정으로 복사할까요"), 답하면 새 번호의 기록(옛 대화의 사본)에 이어 쓴다.
//   1) 화면 알아보기(accountCopyPrompt) — 실측 화면 두 개 · 커서 자리 · 대화 본문의 인용 · 모양이 다른 화면
//   2) 사본 찾기(findAccountCopy · recordLineage) — 갈라져 나온 표시 · 주인 계정 · 먼저 있던 기록 · 다른 카드의 기록
//   3) 이어 연 뒤 따라가기(watchAccountCopy) · 다시 열기 직전 바로잡기(adoptAccountCopy) — 가짜 pty
//   4) 대신 답하기(answerAccountCopy) — 가짜 CLI 화면: 고른 계정일 때만 · 화살표 뒤 Enter · 처음 위치에서 Enter 금지
// 임시 폴더와 가짜 pty 만 쓴다(실제 CLI · 실 데몬 · 계정 접촉 0). 주소는 모두 지어낸 것이다.
process.env.IRIS_FACE_ACCOUNT_COPY_STEP_MS = '30';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const { SessionManager } = await import('../daemon/sessions.mjs');
const { accountCopyPrompt, recordLineage, findAccountCopy, watchAccountCopy, adoptAccountCopy } = await import('../daemon/agents/claude.mjs');

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${extra ? ' — ' + extra : ''}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(20); } return !!fn(); };

const ME = 'new.user@example.org', OTHER = 'someone.else@example.org';
const DOT = '\u00b7';
// ── 실측 화면(클로드코드 2.1.346, 2026-12-14) — 주소만 지어낸 것으로 바꿈 ──
const screen1 = (cur = 0, mail = ME) => [
  ' This session belongs to another account',
  '',
  ' Started as    another account',
  ` Logged in as  ${mail}`,
  '',
  ` ${cur === 0 ? '❯' : ' '} Exit Claude Code`,
  ` ${cur === 1 ? '❯' : ' '} Change login`,
  ` ${cur === 2 ? '❯' : ' '} Copy to ${mail} and continue`,
  '',
  ` enter to confirm ${DOT} esc to exit`,
];
const screen2 = (cur = 1, mail = ME) => [
  ` Copy this session to ${mail}?`,
  '',
  ' Continuing this conversation in a new account shares its history, including the files that',
  ' Claude read, with that account.',
  '',
  ` ${cur === 0 ? '❯' : ' '} Continue`,
  ` ${cur === 1 ? '❯' : ' '} Go Back`,
  '',
  ` enter to confirm ${DOT} esc to cancel`,
];
const idle = ['∷ Copied to the new account. The original stays with the account that started it.', '', '────────', '❯ ', '────────', '  ⏵⏵ bypass permissions on'];

// ───────── 1) 화면 알아보기 ─────────
{
  const a = accountCopyPrompt(screen1(0));
  ok(a && a.stage === 1 && a.email === ME && a.move === 2, '물음 1: 처음 위치(끝내기)에서 목표까지 아래로 두 칸', JSON.stringify(a));
  ok(accountCopyPrompt(screen1(1))?.move === 1 && accountCopyPrompt(screen1(2))?.move === 0, '물음 1: 커서 자리에 따라 남은 칸 수');
  const b = accountCopyPrompt(screen2(1));
  ok(b && b.stage === 2 && b.email === ME && b.move === -1, '물음 2: 처음 위치(돌아가기)에서 목표까지 위로 한 칸', JSON.stringify(b));
  ok(accountCopyPrompt(screen2(0))?.move === 0, '물음 2: 계속 위에 있으면 0');
  ok(accountCopyPrompt(idle) === null && accountCopyPrompt([]) === null && accountCopyPrompt(null) === null, '평소 화면 · 빈 화면 = 물음 아님');
  // 대화 본문이 이 물음을 그대로 인용해도 맨 아래가 입력창이면 물음이 아니다
  ok(accountCopyPrompt([...screen1(0), '', '────────', '❯ ', '────────']) === null, '본문에 인용된 물음 + 아래 입력창 = 물음 아님');
  ok(accountCopyPrompt([...screen1(0), '  some later output']) === null, '물음 아래에 다른 줄이 있으면 물음 아님');
  ok(accountCopyPrompt(screen1(0).map(l => l.replace('❯', ' '))) === null, '커서가 안 보이면 답하지 않음');
  ok(accountCopyPrompt(screen1(0).map(l => l.replace('Exit Claude Code', '❯ Exit Claude Code'))) !== undefined, '모양이 달라도 던지지 않음');
  const twoMails = screen1(0); twoMails[3] = ` Logged in as  ${OTHER}`;
  ok(accountCopyPrompt(twoMails) === null, '로그인한 주소와 복사 대상 주소가 다르면 물음으로 보지 않음');
  const moved = screen1(0); moved[6] = '   Sign in again';
  ok(accountCopyPrompt(moved) === null, '선택지 글이 바뀐 화면(새 CLI 판) = 답하지 않음');
}

// ───────── 2) 사본 찾기 ─────────
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-acctcopy-'));
const proj = path.join(tmp, 'projects', 'C--work'); fs.mkdirSync(proj, { recursive: true });
const uid = (n) => `${String(n).padStart(8, '0')}-aaaa-4bbb-8ccc-dddddddddddd`;
const A = 'acct-aaaa', B = 'acct-bbbb';
const line = (o) => JSON.stringify(o);
const original = (id, owner = A) => {
  const f = path.join(proj, `${id}.jsonl`);
  fs.writeFileSync(f, [
    line({ type: 'mode', mode: 'normal', sessionId: id }),
    line({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'hi' }, cwd: 'C:\\work', sessionId: id }),
    line({ type: 'session-owner', accountUuid: owner, sessionId: id }),
    line({ type: 'assistant', uuid: 'a1', message: { role: 'assistant', content: [{ type: 'text', text: 'hello' }] }, sessionId: id }),
  ].join('\n') + '\n', 'utf8');
  return f;
};
const copyOf = (newId, oldId, owner = B, { via = true } = {}) => {
  const f = path.join(proj, `${newId}.jsonl`);
  fs.writeFileSync(f, [
    line({ type: 'session-owner', accountUuid: owner, sessionId: newId }),
    line({ type: 'api-request-route', sessionId: newId }),
    line({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'hi' }, cwd: 'C:\\work', sessionId: newId, forkedFrom: { sessionId: oldId, messageUuid: 'u1' } }),
    line({ type: 'assistant', uuid: 'a1', message: { role: 'assistant', content: [{ type: 'text', text: 'hello' }] }, sessionId: newId, forkedFrom: { sessionId: oldId, messageUuid: 'a1' } }),
    ...(via ? [line({ type: 'derived-from', sessions: [{ id: oldId, via: 'branch' }, { id: oldId, via: 'fork' }] })] : []),
  ].join('\n') + '\n', 'utf8');
  return f;
};
{
  const old = original(uid(1));
  const lin = recordLineage(old);
  ok(lin.owner === A && lin.from.size === 0, '원본 기록: 주인 계정 읽음 · 갈라진 표시 없음');
  ok(findAccountCopy({ oldFile: old }) === null, '사본이 없으면 null');
  const c = copyOf(uid(2), uid(1));
  const lc = recordLineage(c);
  ok(lc.owner === B && lc.from.has(uid(1)), '사본 기록: 새 주인 계정 · 옛 번호에서 갈라졌다는 표시');
  const f = findAccountCopy({ oldFile: old });
  ok(f && f.file === c && f.sessionId === uid(2), '다른 계정이 만든 사본 하나 = 그것');
  ok(findAccountCopy({ oldFile: old, known: new Set([c.toLowerCase()]) }) === null, '다른 카드가 보고 있는 기록은 제외');
  ok(findAccountCopy({ oldFile: old, since: Date.now() + 60_000 }) === null, '이어 열기보다 먼저 있던 기록은 제외(살아 있는 감시)');
  // 같은 계정이 만든 사본(사용자가 따로 갈라 연 다른 대화) · 다른 대화의 사본 · 갈라진 표시가 없는 기록은 따라가지 않는다
  fs.rmSync(c);
  copyOf(uid(3), uid(1), A);
  ok(findAccountCopy({ oldFile: old }) === null, '같은 계정이 만든 사본은 따라가지 않음');
  copyOf(uid(4), uid(9), B);
  ok(findAccountCopy({ oldFile: old }) === null, '다른 대화에서 갈라진 사본은 따라가지 않음');
  original(uid(5), B);
  ok(findAccountCopy({ oldFile: old }) === null, '갈라진 표시가 없는 새 기록은 따라가지 않음');
  fs.writeFileSync(path.join(proj, 'notes.jsonl'), line({ type: 'session-owner', accountUuid: B }) + '\n' + line({ forkedFrom: { sessionId: uid(1) } }) + '\n');
  ok(findAccountCopy({ oldFile: old }) === null, '번호 꼴이 아닌 이름은 제외');
  // 후보 둘: 이어 연 직후에는 고르지 않고, 다시 열기 직전에는 가장 나중까지 쓰인 것
  const c6 = copyOf(uid(6), uid(1)); const c7 = copyOf(uid(7), uid(1));
  const later = new Date(Date.now() + 30_000); fs.utimesSync(c7, later, later);
  ok(findAccountCopy({ oldFile: old }) === null, '후보 둘 = 이어 연 직후에는 고르지 않음');
  ok(findAccountCopy({ oldFile: old, newest: true })?.file === c7, '후보 둘 = 다시 열기 직전에는 가장 나중까지 쓰인 것');
  // 원본이 사본보다 나중까지 쓰였으면(사용자가 원본을 따로 이어 감) 옮기지 않는다
  const much = new Date(Date.now() + 600_000); fs.utimesSync(old, much, much);
  ok(findAccountCopy({ oldFile: old, newest: true }) === null, '원본이 더 나중까지 쓰였으면 옮기지 않음');
  ok(findAccountCopy({ oldFile: path.join(proj, `${uid(99)}.jsonl`) }) === null, '옛 기록이 없으면 null(던지지 않음)');
  for (const f2 of fs.readdirSync(proj)) fs.rmSync(path.join(proj, f2));
}

// ───────── 3) · 4) 가짜 pty 로 이어 열기 ─────────
// 가짜 CLI: 화면을 지우고 줄을 다시 그리는 방식으로 물음 두 개를 흉내 낸다. 키를 받으면 커서를 옮기고, Enter 는 그 자리의 선택지를 실행한다.
class FakeCli {
  constructor(cols, rows, script) { this.pid = 50000 + FakeCli.n++; this.cols = cols; this.rows = rows; this.keys = []; this.data = null; this.exit = null; Object.assign(this, script); this.cur = 0; this.picked = []; }
  onData(fn) { this.data = fn; if (this.stage) setTimeout(() => this.draw(), 5); }
  onExit(fn) { this.exit = fn; }
  resize() {} kill() {}
  show(lines) { this.data?.('\x1b[2J\x1b[H' + lines.join('\r\n')); }
  draw() { if (this.stage === 1) this.show(screen1(this.cur, this.mail)); else if (this.stage === 2) this.show(screen2(this.cur, this.mail)); else this.show(idle); }
  write(d) {
    this.keys.push(d);
    if (!this.stage) { this.typed = (this.typed || '') + d; return; } // 평소 입력창: 받은 글을 그대로 적어 둔다
    const n = this.stage === 1 ? 3 : 2;
    for (const k of d.match(/\x1b\[[AB]|\r|[^\x1b\r]+/g) || []) {
      if (k === '\x1b[B') this.cur = Math.min(n - 1, this.cur + 1);
      else if (k === '\x1b[A') this.cur = Math.max(0, this.cur - 1);
      else if (k === '\r') {
        const name = this.stage === 1 ? ['exit', 'login', 'copy'][this.cur] : ['continue', 'back'][this.cur];
        this.picked.push(name);
        if (name === 'copy') { this.stage = 2; this.cur = 1; }
        else if (name === 'back') { this.stage = 1; this.cur = 0; }
        else if (name === 'continue') { this.stage = 0; this.onCopied?.(); }
        else { this.stage = 0; this.ended = name; }
      } else this.typedOnPrompt = (this.typedOnPrompt || '') + k; // 물음이 떠 있는데 글이 들어옴(있으면 안 되는 일)
    }
    setTimeout(() => this.draw(), this.lag ?? 5); // 화면은 키보다 조금 늦게 바뀐다
  }
}
FakeCli.n = 1;
const makeSM = (cards, { script = () => ({}), official } = {}) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'state-'));
  fs.writeFileSync(path.join(dir, 'sessions.json'), JSON.stringify(cards, null, 2), 'utf8');
  const procs = [];
  class TestSM extends SessionManager { spawn(cmd, cwd, cols, rows) { const p = new FakeCli(cols, rows, script(cmd)); p.cmd = cmd; procs.push(p); return p; } }
  const logs = []; let lists = 0;
  const sm = new TestSM(dir, { onLog: (m) => logs.push(m), onList: () => { lists++; }, codexHome: dir });
  if (official) sm.hooks.official = official;
  return { sm, procs, logs, lists: () => lists, dir };
};
const card = (id, sessionId, extra = {}) => ({ id, cwd: process.cwd(), agent: 'claude', model: 'opus', effort: 'medium', status: 'exited', pid: 999999, sessionId, recordPath: path.join(proj, `${sessionId}.jsonl`), resumeCmd: `claude --resume ${sessionId}`, title: '시험 카드', ...extra });
const gateStub = (email) => ({ selectedEmail: (agent) => (agent === 'claude' ? email : null), gate: { ticket: () => 't1' }, forAccount: () => ({}), failed: () => {}, assertLive: () => {} });

// 3-1) 이어 연 뒤 사본이 생기면 카드가 새 번호로 옮겨 간다
{
  const old = original(uid(11));
  const { sm, procs, logs, lists, dir: stateDir } = makeSM([card('s1', uid(11))]);
  sm.resume('s1', { prompt: '' });
  ok(procs.length === 1 && /--resume 00000011-/.test(sm.get('s1').cmdline), '이어 열기: 옛 번호로 --resume(사본이 아직 없음)');
  const before = lists();
  await sleep(900); // 첫 확인(0.8초)이 지나도 사본이 없으면 그대로
  ok(sm.get('s1').sessionId === uid(11), '사본이 없으면 카드는 그대로');
  const c = copyOf(uid(12), uid(11));
  ok(await until(() => sm.get('s1').sessionId === uid(12), 5000), '사본이 생기면 카드의 대화 번호가 새 번호로');
  const r = sm.get('s1');
  ok(r.recordPath === c && r.resumeCmd === `claude --resume ${uid(12)}`, '기록 파일 · 다시 여는 명령도 새 번호로');
  ok(r.previous?.at(-1)?.sessionId === uid(11) && r.previous.at(-1).recordPath === old && r.previous.at(-1).reason === 'account-copy', '옛 기록은 지나온 기록으로 남음(지우지 않음)');
  ok(lists() > before && logs.some(m => /following 00000012-/.test(m)), '목록 방송 + 로그');
  const saved = JSON.parse(fs.readFileSync(path.join(stateDir, 'sessions.json'), 'utf8')).find(x => x.id === 's1');
  ok(saved.sessionId === uid(12) && saved.recordPath === c, 'sessions.json 에 저장');
  ok(fs.existsSync(old), '원본 기록 파일은 그대로 있음');
  sm.live.delete('s1');
}

// 3-2) 이미 어긋난 카드(옛 번호를 기억) → 다시 열기 직전에 사본으로 바로잡는다. 사본의 사본도 끝까지.
{
  original(uid(21)); copyOf(uid(22), uid(21), B); const c3 = copyOf(uid(23), uid(22), A);
  const { sm, procs } = makeSM([card('s1', uid(21))]);
  sm.resume('s1', { prompt: '' });
  const r = sm.get('s1');
  ok(r.sessionId === uid(23) && r.recordPath === c3, '어긋난 카드: 다시 열 때 마지막 사본으로 바로잡음(사본의 사본까지)');
  ok(procs[0].cmd.cmdline.includes(`--resume ${uid(23)}`) && !procs[0].cmd.cmdline.includes(uid(21)), '바로잡은 번호로 --resume');
  ok(r.previous?.map(p => p.sessionId).join(',') === `${uid(21)},${uid(22)}`, '지나온 기록 두 개가 순서대로 남음');
  sm.live.delete('s1');
}

// 3-3) 다른 카드가 이미 보고 있는 사본은 가져가지 않는다 · 살아 있는 카드는 바로잡지 않는다
{
  original(uid(31)); const c = copyOf(uid(32), uid(31));
  const { sm } = makeSM([card('s1', uid(31)), card('s2', uid(32))]);
  ok(adoptAccountCopy(sm, 's1', sm.get('s1')) === 0 && sm.get('s1').sessionId === uid(31), '다른 카드가 보는 사본은 가져가지 않음');
  ok(sm.get('s2').recordPath === c, '그 카드는 그대로');
}

// 4-1) 고른 계정의 물음 → 화살표로 옮긴 뒤 Enter, 두 물음을 차례로 넘기고 사본을 따라가며 첫 요청은 그 뒤에 보낸다
{
  original(uid(41));
  const { sm, procs, logs } = makeSM([card('s1', uid(41))], { official: gateStub(ME.toUpperCase()), script: () => ({ stage: 1, mail: ME, onCopied: () => copyOf(uid(42), uid(41)) }) });
  const seen = []; sm.hooks.onStatus = (id, s) => seen.push(s);
  sm.resume('s1', { prompt: '이어서 해 줘' });
  const p = procs[0];
  ok(await until(() => p.picked.includes('continue'), 6000), '두 물음에 대신 답함(복사해서 계속 → 계속)', JSON.stringify(p.picked));
  ok(p.picked.join(',') === 'copy,continue', '고른 것은 둘뿐 — 끝내기 · 로그인 바꾸기 · 돌아가기를 고르지 않음', p.picked.join(','));
  const k = p.keys.join('|').replace(/\x1b\[B/g, 'D').replace(/\x1b\[A/g, 'U').replace(/\r/g, 'E');
  ok(/^D\|D\|E\|U\|E/.test(k), '키 순서 = 아래 · 아래 · Enter · 위 · Enter(한 번에 하나씩)', k.slice(0, 40));
  ok(await until(() => sm.get('s1').sessionId === uid(42), 5000), '사본이 생기자 카드가 새 번호로 옮겨 감');
  ok(await until(() => (p.typed || '').includes('이어서 해 줘'), 6000), '첫 요청은 물음이 끝난 뒤 입력창에 보냄');
  ok(!p.typedOnPrompt && !p.ended, '요청 글이 물음 위에 붙지 않음 · 대화가 끝나지 않음', p.typedOnPrompt);
  ok(!seen.includes('attention'), '답하는 동안 확인 필요(노란불)로 올리지 않음', seen.join(','));
  ok(logs.filter(m => /account copy prompt [12]\/2/.test(m)).length === 2 && !logs.some(m => m.includes('@')), '로그 두 줄 · 로그에 주소 없음');
  sm.live.delete('s1');
}

// 4-2) 화면의 계정이 고른 계정과 다르면 손대지 않는다(사용자가 직접 답한다)
{
  original(uid(51));
  const { sm, procs, logs } = makeSM([card('s1', uid(51))], { official: gateStub(OTHER), script: () => ({ stage: 1, mail: ME }) });
  sm.resume('s1', { prompt: '보낼 글' });
  await until(() => sm.get('s1').status === 'attention', 4000);
  await sleep(400);
  ok(procs[0].keys.length === 0 && procs[0].picked.length === 0, '다른 계정의 물음에는 키를 하나도 치지 않음');
  ok(sm.get('s1').status === 'attention', '확인 필요로 남김(사용자가 답함)');
  ok(logs.some(m => /대신 답하지 않음/.test(m)) && !logs.some(m => m.includes('@')), '사유 로그 한 줄 · 주소 없음');
  ok(!procs[0].typedOnPrompt && !(procs[0].typed || '').includes('보낼 글'), '물음이 떠 있는 동안 요청 글을 보내지 않음');
  sm.live.delete('s1');
}

// 4-3) 고른 계정을 알 수 없거나(계정 연결을 안 쓰는 창) 계정 연결 기능이 없으면 손대지 않는다
{
  original(uid(61));
  for (const [name, official] of [['고른 계정 모름', gateStub(null)], ['계정 연결 없음', undefined]]) {
    const { sm, procs } = makeSM([card('s1', uid(61))], { official, script: () => ({ stage: 1, mail: ME }) });
    sm.resume('s1', { prompt: '' });
    await until(() => sm.get('s1').status === 'attention', 4000); await sleep(200);
    ok(procs[0].keys.length === 0, `${name}: 키를 치지 않음`);
    sm.live.delete('s1');
  }
}

// 4-4) 화면이 키보다 한참 늦게 바뀌어도(느린 PC) 처음 위치에서 Enter 를 치지 않는다
{
  original(uid(71));
  const { sm, procs } = makeSM([card('s1', uid(71))], { official: gateStub(ME), script: () => ({ stage: 1, mail: ME, lag: 140, onCopied: () => copyOf(uid(72), uid(71)) }) });
  sm.resume('s1', { prompt: '' });
  const p = procs[0];
  ok(await until(() => p.picked.includes('continue'), 12000), '느린 화면에서도 끝까지 넘어감', JSON.stringify(p.picked));
  ok(!p.picked.includes('exit') && !p.picked.includes('login') && !p.ended, '느린 화면: 끝내기 · 로그인 바꾸기를 고르지 않음', p.picked.join(','));
  sm.live.delete('s1');
}

// 4-5) 코덱스 카드에는 이 장치가 없다
{
  const { sm, procs } = makeSM([{ id: 's1', cwd: process.cwd(), agent: 'codex', model: 'terra', effort: 'medium', status: 'exited', pid: 999999, sessionId: uid(81), title: '코덱스' }], { official: gateStub(ME), script: () => ({ stage: 1, mail: ME }) });
  let threw = null; try { sm.resume('s1', { prompt: '' }); } catch (e) { threw = e; }
  await sleep(500);
  ok(threw || (procs[0]?.keys.length ?? 0) === 0, '코덱스 대화에는 대신 답하지 않음');
  sm.live.delete('s1');
}

await sleep(50);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
