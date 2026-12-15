// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 자동 계정 전환(daemon/gate-auto.mjs · app/gate-auto.js)의 검사.
// 진짜 계정 선택 부품(OfficialGate · OfficialSessions)에 가짜 로그인 확인 함수 · 가짜 대화 관리자 · 가짜 시계를 붙여 본다.
// 실제 로그인 · 실제 CLI · 실 데몬(3458)에는 닿지 않는다. 끝의 두 시험만 시험 데몬(다른 포트 · 임시 폴더)을 띄운다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as nextTurn, setTimeout as sleep } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OfficialGate } from '../daemon/official-gate.mjs';
import { OfficialSessions } from '../daemon/official-sessions.mjs';
import { makeGateAuto, pickNext, autoKeyOpen, RESUME_TEXT, HOUR_CAP, WAIT_NOTICE_MS, SWITCH_FILE, KEY_FILE } from '../daemon/gate-auto.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const DAY = 86_400_000, HOUR = 3_600_000;
const mail = who => who + '@example.org';

// ---------- 가짜 세계 ----------
// people = [{ who, usage?, hold?, login? }] — 첫 사람이 지금 쓰는 계정(기본 로그인), 나머지는 계정마다 따로 저장된 로그인.
function world(t, { agent = 'claude', people, on = true, unlocked = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-gate-auto-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  const rows = people.map((p, i) => ({ id: randomUUID(), email: mail(p.who), ...(i ? { usageProfile: randomUUID() } : {}), ...(p.hold ? { hold: p.hold } : {}) }));
  fs.writeFileSync(path.join(dir, `gate-${agent}.json`), JSON.stringify({ version: 1, revision: randomUUID(), selected: rows[0].id, primary: rows[0].id,
    initial: false, limited: false, accounts: rows }) + '\n');
  if (on) fs.writeFileSync(path.join(dir, SWITCH_FILE), JSON.stringify({ version: 1, enabled: true }));
  const logins = new Map(), ids = {};
  people.forEach((p, i) => {
    ids[p.who] = rows[i].id;
    logins.set(rows[i].usageProfile || 'primary', p.login || { state: 'ok', email: mail(p.who), usage: p.usage });
  });
  const calls = [], logs = [], casts = [], sent = [], outer = new Set(), open = new Set();
  const recs = new Map(), live = new Map();
  let sessions;
  const gate = new OfficialGate({ dir, googleProfiles: true,
    probe: async (a, opts = {}) => {
      const key = opts.profile || 'primary', row = a === agent ? logins.get(key) : null;
      calls.push(key);
      if (!row) return { state: 'signedOut' };
      return typeof row === 'function' ? row(opts) : row;
    },
    login: async () => assert.fail('자동 전환은 로그인 명령을 띄우지 않는다'),
    busy: a => outer.has(a) || sessions.busy(a) });
  const sm = { codexHome: dir, live, hooks: { turnOpen: id => open.has(id), onLog: m => logs.push(m), onList() {} },
    list: () => [...recs.values()], get: id => recs.get(id), save() {},
    switchTo(id, { prompt } = {}) {
      const rec = recs.get(id);
      sent.push({ id, prompt });
      rec.status = 'busy';
      live.set(id, { gateTicket: gate.ticket(rec.agent), pendingPrompt: prompt });
      return rec;
    } };
  const clock = { t: Date.now() };
  const timers = { list: [], setTimeout(fn, ms) { const h = { fn, ms, dead: false }; this.list.push(h); return h; }, clearTimeout(h) { if (h) h.dead = true; } };
  const w = { agent, dir, gate, sm, sessions: null, logins, rows, ids, calls, logs, casts, sent, outer, open, recs, live, clock, timers, auto: null, provider: 'openai' };
  sessions = w.sessions = new OfficialSessions({ gate, sm, env: () => ({}), provider: () => ({ provider: w.provider }) });
  w.start = () => (w.auto = makeGateAuto({ gate, sessions, sm, broadcast: m => casts.push(m), helpers: new Map(), busy: a => outer.has(a), dir,
    unlocked: unlocked === 'file' ? undefined : unlocked, now: () => clock.t, timers }));
  // 대화 하나(이미 떠 있고 지금 계정으로 확인받은 대화)
  w.talk = (id, status = 'attention') => {
    recs.set(id, { id, agent, status, sessionId: randomUUID(), cwd: dir });
    live.set(id, { gateTicket: gate.slots.get(agent).data.revision });
    return recs.get(id);
  };
  // official-runtime.mjs failed() 가 하는 두 줄 그대로: 한도 잠금을 걸고, 자동 전환에 알린다
  w.hit = (id = 's1') => {
    const ticket = live.get(id).gateTicket;
    gate.report(agent, ticket, 'limit');
    return w.auto.limit(agent, id, ticket);
  };
  // 걸려 있는 확인 시각을 한 번 지나게 한다(다른 계정 사용량 조회의 45초 대기는 빼고)
  w.step = async () => {
    const due = timers.list.filter(h => !h.dead && !h.done && h.ms < 40_000);
    for (const h of due) { h.done = true; h.fn(); }
    await w.auto.flush(); await nextTurn();
    return due.length;
  };
  w.until = async (rounds = 8) => { for (let i = 0; i < rounds; i++) if (!(await w.step())) break; };
  // 이어 간 대화가 다시 멈춰 선 모습으로 되돌린다(다음 한도 도달을 알릴 수 있게)
  w.settle = (id = 's1') => { recs.get(id).status = 'attention'; live.set(id, { gateTicket: live.get(id).gateTicket }); };
  w.selected = () => gate.view()[agent].selected;
  w.who = () => rows.find(r => r.id === w.selected())?.email;
  w.kinds = () => w.auto.state().notices.map(n => n.kind);
  return w;
}
const week = (d7, days, h5 = 80) => ({ d7, h5, reset7: Date.now() + days * DAY, reset5: Date.now() + 2 * HOUR });
async function ready(w) { await w.gate.refresh(w.agent, { usage: true }); await nextTurn(); w.start(); return w; }
const three = () => [{ who: 'alice', usage: week(5, 1) }, { who: 'bob', usage: week(70, 5) }, { who: 'carol', usage: week(40, 2) }];

// ---------- 1) 다음 계정 고르기 ----------
test('다음 계정은 주간 한도가 다시 차는 날이 가까운 순서로 고른다. 같으면 남은 양이 많은 쪽, 모르는 계정은 그 뒤에 이름순이다', () => {
  const now = Date.now();
  const acct = (id, usage, extra = {}) => ({ id, email: id + '@example.org', quota: { usage, switchable: true, issue: null, ...extra } });
  const view = { selected: 'me', accounts: [
    acct('me', { d7: 0, reset7: now + DAY }),
    acct('late', { d7: 90, reset7: now + 6 * DAY }),
    acct('soon-low', { d7: 10, reset7: now + 2 * DAY }),
    acct('soon-high', { d7: 60, reset7: now + 2 * DAY }),
    acct('zeta', null), acct('beta', null),
    acct('empty', { d7: 0, reset7: now + 3 * DAY }),
    acct('five-empty', { d7: 50, reset7: now + DAY, h5: 0, reset5: now + HOUR }),
    acct('login', { d7: 80, reset7: now + HOUR }, { switchable: false, issue: 'login' }),
  ] };
  const order = [], tried = new Set();
  for (;;) { const id = pickNext(view, tried, now); if (!id) break; order.push(id); tried.add(id); }
  assert.deepEqual(order, ['soon-high', 'soon-low', 'late', 'beta', 'zeta']);
  // 예전에 한도가 찬 채로 떠난 계정은 다른 후보를 다 써 본 뒤에 시도한다
  assert.equal(pickNext(view, new Set(), now, new Set(['soon-high'])), 'soon-low');
  assert.equal(pickNext(view, new Set(['soon-low', 'late', 'beta', 'zeta']), now, new Set(['soon-high'])), 'soon-high');
  assert.equal(pickNext({ selected: 'me', accounts: [acct('me', null)] }, new Set(), now), null);
  assert.equal(pickNext(undefined), null);
});

// ---------- 2) 열쇠와 스위치 ----------
test('열쇠 파일에 정확히 "gateAutoSwitch": "open" 이 있을 때만 열린다. 닫힌 PC 에서는 아무 일도 하지 않고 스위치도 바꿀 수 없다', async t => {
  assert.equal(autoKeyOpen('{"gateAutoSwitch":"open"}'), true);
  assert.equal(autoKeyOpen(String.fromCharCode(0xFEFF) + '{"antigravity":"open","gateAutoSwitch":"open"}'), true, '맨 앞의 BOM 은 떼고 읽는다');
  for (const bad of ['', '{', '[]', 'null', '{"gateAutoSwitch":true}', '{"gateAutoSwitch":"Open"}', '{"gateAutoSwitch":"open "}', '{"antigravity":"open"}'])
    assert.equal(autoKeyOpen(bad), false, bad);
  const w = world(t, { people: three(), unlocked: 'file' });   // 열쇠 파일로 판정하게 둔다
  await w.gate.refresh(w.agent, { usage: true });
  const busy = w.gate.busy, changed = w.gate.changed;
  w.talk('s1');
  w.start();
  assert.equal(w.auto.available, false, '열쇠 파일이 없으면 닫힘(스위치 파일이 켜짐이어도)');
  assert.equal(w.gate.busy, busy, '닫힌 PC 에서는 계정 선택 부품을 감싸지 않는다');
  assert.equal(w.gate.changed, changed);
  assert.deepEqual(w.auto.action({}), { available: false, enabled: false, notices: [] });
  assert.throws(() => w.auto.action({ enabled: true, consent: true }), e => e.code === 'IRIS_GATE');
  assert.equal(w.hit(), false);
  assert.equal(w.timers.list.length, 0);
  assert.equal(w.sent.length, 0);
  // 열쇠 파일을 놓으면 다음에 켤 때 열린다. 환경 변수로 여는 길은 없다
  fs.writeFileSync(path.join(w.dir, KEY_FILE), '{"gateAutoSwitch":"open"}');
  const opened = makeGateAuto({ gate: w.gate, sessions: w.sessions, sm: w.sm, dir: w.dir, timers: w.timers });
  assert.equal(opened.available, true);
  assert.ok(!/process\.env/.test(src('daemon/gate-auto.mjs')), '환경 변수를 읽지 않는다');
});

test('스위치의 처음 값은 꺼짐이다. 값은 Gate 폴더의 파일에 남고, 화면에서 누른 호출만 바꾼다', async t => {
  const w = await ready(world(t, { people: three(), on: false }));
  assert.deepEqual(w.auto.action({}), { available: true, enabled: false, notices: [] });
  assert.throws(() => w.auto.action({ enabled: true }), e => e.gateReason === 'changed', '확인 표시가 없는 요청');
  assert.throws(() => w.auto.action({ enabled: 'yes', consent: true }), e => e.gateReason === 'changed');
  assert.throws(() => w.auto.action({ enabled: true, consent: true }, { desktop: true }), e => e.gateReason === 'changed', '코덱스 창의 호출');
  assert.equal(w.auto.enabled(), false);
  assert.equal(w.auto.action({ enabled: true, consent: true }).enabled, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.dir, SWITCH_FILE), 'utf8')), { version: 1, enabled: true });
  assert.deepEqual(w.casts.at(-1), { type: 'gate' });
  const again = makeGateAuto({ gate: w.gate, sessions: w.sessions, sm: w.sm, dir: w.dir, unlocked: true, timers: w.timers });
  assert.equal(again.enabled(), true, '다시 켜도 값이 남는다');
  fs.writeFileSync(path.join(w.dir, SWITCH_FILE), '{"version":1,"enabled":"true"}');
  assert.equal(makeGateAuto({ gate: w.gate, sessions: w.sessions, sm: w.sm, dir: w.dir, unlocked: true, timers: w.timers }).enabled(), false, '모양이 다른 값은 꺼짐');
  fs.writeFileSync(path.join(w.dir, SWITCH_FILE), 'bad');
  assert.equal(makeGateAuto({ gate: w.gate, sessions: w.sessions, sm: w.sm, dir: w.dir, unlocked: true, timers: w.timers }).enabled(), false, '깨진 파일은 꺼짐');
});

// ---------- 3) 꺼짐 = 지금의 수동 전환과 같다 ----------
test('스위치가 꺼져 있으면 한도에 닿아도 전환 호출 0번 · 보내는 글 0개이고, 한도 알림 창을 띄우는 길로 간다', async t => {
  const w = await ready(world(t, { people: three(), on: false }));
  w.talk('s1');
  const before = w.selected(), probes = w.calls.length;
  assert.equal(w.hit(), false, '거짓 = official-runtime 이 지금처럼 gateIssue 를 방송한다');
  await w.until();
  assert.equal(w.selected(), before);
  assert.equal(w.gate.view().claude.state, 'limit');
  assert.equal(w.sent.length, 0);
  assert.equal(w.calls.length, probes, '다른 계정의 사용량도 조회하지 않는다');
  assert.equal(w.timers.list.length, 0);
  assert.deepEqual(w.kinds(), []);
  // 켜 둔 채 기다리다가 끄면 그 자리에서 그만둔다
  w.auto.action({ enabled: true, consent: true });
  w.gate.retry('claude');
  assert.equal(w.hit(), true);
  w.auto.action({ enabled: false, consent: true });
  await w.until();
  assert.equal(w.selected(), before);
  assert.equal(w.sent.length, 0);
});

// ---------- 4) 켜짐 = 전환하고 멈춘 대화를 이어 간다 ----------
test('켜져 있으면 한도에 닿은 뒤 다음 계정으로 바꾸고, 한도를 알린 대화에만 정해진 문장을 한 번 보낸다', async t => {
  const w = await ready(world(t, { people: three() }));
  w.talk('s1'); w.talk('rest', 'idle');
  w.gate.login = async () => assert.fail('전환에는 로그인하지 않는다');
  assert.equal(w.hit(), true, '참 = 한도 알림 창을 띄우지 않는다');
  assert.equal(w.auto.limit('claude', 's1', w.live.get('s1').gateTicket), true, '같은 대화가 다시 알려도 하나로 센다');
  await w.until();
  assert.equal(w.who(), mail('carol'), '주간 한도가 2일 뒤에 다시 차는 계정이 5일 뒤인 계정보다 먼저다');
  assert.equal(w.gate.view().claude.state, 'ok');
  assert.deepEqual(w.sent, [{ id: 's1', prompt: RESUME_TEXT }]);
  assert.equal(RESUME_TEXT, '사용 한도 때문에 계정이 바뀌었습니다. 방금 하던 작업이 어디까지 끝났는지 먼저 확인하고, 끝나지 않은 부분부터 이어서 진행해 주세요. 이미 끝난 일은 다시 하지 마세요.');
  const notes = w.auto.state().notices;
  assert.deepEqual(notes.map(n => n.kind), ['switched']);
  assert.equal(notes[0].text, `Claude: 한도에 도달해 ${mail('carol')} 계정으로 자동 전환했습니다. 멈춘 대화 1개를 이어 갑니다.`);
  assert.equal(notes[0].agent, 'claude');
  assert.deepEqual(w.casts.at(-1), { type: 'gate' });
  assert.ok(w.logs.length && w.logs.every(l => l.startsWith('gate auto:') && !/@|example/.test(l)), '로그에 계정 주소가 없다');
  await w.until();
  assert.equal(w.sent.length, 1, '끝난 뒤에는 다시 돌지 않는다');
});

test('한도를 알린 대화가 「확인 필요」로 남아 있어도 자동 전환은 막히지 않는다. 단추로 하는 전환의 판정은 그대로다', async t => {
  const w = await ready(world(t, { people: three() }));
  w.talk('s1', 'attention'); w.open.add('s1');   // 안내 화면에서 선택을 기다리는 모습 · 차례도 아직 열려 있다
  assert.equal(w.hit(), true);
  await assert.rejects(w.gate.switchAccount('claude', w.ids.bob, { from: w.ids.alice }), e => e.gateReason === 'busy',
    '수동 전환은 지금처럼 작업 중으로 거절된다');
  assert.equal(w.selected(), w.ids.alice);
  await w.until();
  assert.equal(w.who(), mail('carol'));
  assert.equal(w.sent.length, 1);
  assert.equal(w.gate.busy('claude'), true, '전환이 끝난 뒤의 판정은 원래 함수가 한다(이어 간 대화가 작업 중)');
});

test('다른 대화가 작업 중이면 멎을 때까지 기다린다. 3분이 넘으면 한 번 알리고, 멎으면 전환한다', async t => {
  const w = await ready(world(t, { people: three() }));
  w.talk('s1'); const other = w.talk('other', 'busy');
  assert.equal(w.hit(), true);
  await w.step(); await w.step();
  assert.equal(w.selected(), w.ids.alice);
  assert.deepEqual(w.kinds(), []);
  w.clock.t += WAIT_NOTICE_MS + 1000;
  await w.step(); await w.step();
  assert.deepEqual(w.kinds(), ['waiting'], '기다린다는 알림은 한 번만');
  assert.equal(w.auto.state().notices[0].text, 'Claude: 한도에 도달했습니다. 진행 중인 작업이 끝나면 자동으로 전환합니다.');
  other.status = 'idle';
  await w.until();
  assert.equal(w.who(), mail('carol'));
  assert.deepEqual(w.kinds(), ['waiting', 'switched']);
  assert.deepEqual(w.sent.map(x => x.id), ['s1'], '쉬던 대화와 다른 대화에는 보내지 않는다');
});

test('한도를 알린 대화의 배경 작업이 돌고 있으면 기다리고, 그 대화가 다시 작업 중이면 문장을 보내지 않는다', async t => {
  const w = await ready(world(t, { people: three() }));
  const rec = w.talk('s1');
  assert.equal(w.hit(), true);
  w.outer.add('claude');            // server.mjs 가 넘기는 판정: 배경 명령 · 보조 작업
  await w.step(); await w.step();
  assert.equal(w.selected(), w.ids.alice);
  w.outer.delete('claude');
  rec.status = 'busy';              // 프로그램이 실제로 다시 돌기 시작했다
  await w.step();
  assert.equal(w.selected(), w.ids.alice, '돌고 있는 동안에는 바꾸지 않는다');
  rec.status = 'attention';
  await w.until();
  assert.equal(w.who(), mail('carol'));
  assert.equal(w.sent.length, 1);
});

// ---------- 5) 후보가 마땅치 않을 때 ----------
test('전환하려는 계정의 로그인 확인이 실패하면 그 계정을 건너뛰고 다음 계정으로 간다. IRIS 가 대신 로그인하지 않는다', async t => {
  const w = world(t, { people: three() });
  // carol: 사용량 조회 때는 멀쩡하지만 전환하려고 확인하면 로그인이 풀려 있다
  w.logins.set(w.rows[2].usageProfile, opts => (opts.usage ? { state: 'ok', email: mail('carol'), usage: week(40, 2) } : { state: 'signedOut' }));
  await ready(w); w.talk('s1');
  assert.equal(w.hit(), true);
  await w.until();
  assert.equal(w.who(), mail('bob'));
  assert.equal(w.sent.length, 1);
  assert.ok(w.logs.some(l => /candidate skipped/.test(l)));
  assert.equal(w.auto.count('claude'), 1, '실패한 시도는 전환 횟수로 세지 않는다');
});

test('바꿀 수 있는 계정이 없으면 계정을 그대로 두고 한 번만 알린다', async t => {
  const w = await ready(world(t, { people: [{ who: 'alice', usage: week(5, 1) }, { who: 'bob', usage: week(0, 3) },
    { who: 'carol', login: { state: 'signedOut' } }, { who: 'dave', usage: { d7: 60, h5: 0, reset7: Date.now() + DAY, reset5: Date.now() + HOUR } }] }));
  w.talk('s1');
  assert.equal(w.hit(), true);
  await w.until();
  assert.equal(w.who(), mail('alice'));
  assert.equal(w.gate.view().claude.state, 'limit', '지금처럼 한도 도달로 멈춰 있다');
  assert.equal(w.sent.length, 0);
  assert.deepEqual(w.kinds(), ['none']);
  assert.equal(w.auto.state().notices[0].text, 'Claude: 한도에 도달했지만 바꿀 수 있는 계정이 없습니다. 대시보드를 확인해 주세요.');
  // 같은 한도 도달을 대화가 다시 알려도 되풀이해 알리지 않는다
  assert.equal(w.hit(), true);
  w.talk('s2'); assert.equal(w.hit('s2'), true);
  await w.until();
  assert.deepEqual(w.kinds(), ['none']);
  // 사용자가 직접 잠금을 풀면 다음 한도 도달은 다시 처리한다
  w.logins.set(w.rows[1].usageProfile, { state: 'ok', email: mail('bob'), usage: week(55, 3) });
  w.gate.retry('claude');
  assert.equal(w.hit(), true);
  await w.until();
  assert.equal(w.who(), mail('alice'), '한도를 다시 알리지 않은 다른 대화가 「확인 필요」로 남아 있으면 기다린다(수동 전환이 거절되는 것과 같다)');
  w.recs.get('s2').status = 'idle';
  await w.until();
  assert.equal(w.who(), mail('bob'));
});

test('예전에 한도가 찬 채로 떠난 계정은 맨 나중에 시도하고, 회복을 확인한 뒤에만 이어 간다', async t => {
  const w = world(t, { agent: 'codex', people: [{ who: 'alex', usage: week(5, 1) }, { who: 'beth', usage: week(50, 2), hold: ['d7'] }, { who: 'cara', hold: [] }] });
  const chosen = who => w.gate.slots.get('codex').data.selected === w.ids[who];
  // beth: 떠나 있는 동안에는 남아 보였지만 돌아가 보면 주간 한도가 아직 0 이다
  w.logins.set(w.rows[1].usageProfile, () => ({ state: 'ok', email: mail('beth'), usage: chosen('beth') ? week(0, 2) : week(50, 2) }));
  // cara: 떠나 있는 동안에는 남은 양을 모르고, 돌아가 보면 회복되어 있다
  w.logins.set(w.rows[2].usageProfile, () => ({ state: 'ok', email: mail('cara'), usage: chosen('cara') ? week(60, 3) : undefined }));
  await ready(w); w.talk('s1');
  assert.equal(w.hit(), true);
  await w.until();
  assert.equal(w.who(), mail('cara'));
  assert.equal(w.gate.view().codex.state, 'ok', '「한도 회복 후 계속하기」와 같은 확인을 대신 했다');
  assert.ok(w.logs.some(l => /switched but still limited/.test(l)), 'beth 는 회복을 확인하지 못해 넘어갔다');
  assert.equal(w.auto.count('codex'), 2, '회복을 확인하지 못한 전환도 횟수에 센다');
  assert.equal(w.sent.length, 1);
  assert.equal(w.auto.state().notices.at(-1).text, `Codex: 한도에 도달해 ${mail('cara')} 계정으로 자동 전환했습니다. 멈춘 대화 1개를 이어 갑니다.`);
});

test('떠났던 계정과 지금 계정 사이만 오가지 않는다. 한 시간에 세 번 바꾸면 멈추고 알린다', async t => {
  const w = await ready(world(t, { people: [{ who: 'a1', usage: week(5, 1) }, { who: 'b2', usage: week(70, 2) }, { who: 'c3', usage: week(70, 3) },
    { who: 'd4', usage: week(70, 4) }, { who: 'e5', usage: week(70, 5) }] }));
  w.talk('s1');
  const seen = [];
  for (let i = 0; i < HOUR_CAP; i++) {
    assert.equal(w.hit(), true);
    await w.until();
    seen.push(w.who());
    w.settle(); w.clock.t += 60_000;
  }
  assert.deepEqual(seen, [mail('b2'), mail('c3'), mail('d4')], '방금 떠난 계정(다시 차는 날이 가장 가까워도)으로 되돌아가지 않는다');
  assert.equal(w.hit(), true);
  await w.until();
  assert.equal(w.who(), mail('d4'), '네 번째는 바꾸지 않는다');
  assert.equal(w.sent.length, HOUR_CAP);
  assert.equal(w.kinds().at(-1), 'cap');
  assert.equal(w.auto.state().notices.at(-1).text, 'Claude: 한 시간에 3번 자동 전환해 멈췄습니다. 대시보드를 확인해 주세요.');
  assert.equal(w.kinds().filter(k => k === 'cap').length, 1);
});

// ---------- 6) 사용자가 먼저 움직였을 때 · 한도가 아닌 문제 ----------
test('기다리는 동안 사용자가 직접 계정을 바꾸거나 잠금을 풀면 자동 전환은 그만둔다', async t => {
  const w = await ready(world(t, { people: three() }));
  w.talk('s1', 'idle');
  assert.equal(w.hit(), true);
  await w.gate.switchAccount('claude', w.ids.bob, { from: w.ids.alice });   // 화살표 단추
  await w.until();
  assert.equal(w.who(), mail('bob'), '사용자가 고른 계정 그대로');
  assert.equal(w.sent.length, 0);
  assert.deepEqual(w.kinds(), []);
  assert.ok(w.logs.some(l => /stopped \(changed by user\)/.test(l)));
  // 「한도 회복 후 계속하기」
  w.live.set('s1', { gateTicket: w.gate.ticket('claude') });
  assert.equal(w.hit(), true);
  w.gate.retry('claude');
  await w.until();
  assert.equal(w.who(), mail('bob'));
  assert.equal(w.sent.length, 0);
});

test('로그인 만료처럼 한도가 아닌 문제와, 지난 선택의 대화가 늦게 알린 한도에서는 전환하지 않는다', async t => {
  const w = await ready(world(t, { people: three() }));
  w.talk('s1');
  const ticket = w.live.get('s1').gateTicket;
  w.gate.report('claude', ticket, 'auth');
  assert.equal(w.auto.limit('claude', 's1', ticket), false, '거짓 = 지금처럼 멈추고 알린다');
  await w.until();
  assert.equal(w.selected(), w.ids.alice);
  assert.equal(w.timers.list.length, 0);
  await w.gate.refresh('claude');
  w.talk('late'); w.live.set('late', { gateTicket: randomUUID() });           // 계정을 바꾸기 전에 확인받은 대화
  assert.equal(w.hit('late'), false);
  await w.until();
  assert.equal(w.selected(), w.ids.alice);
  assert.equal(w.sent.length, 0);
  // 한도일 때만 자동 전환에 알리고, 맡았을 때만 알림 창을 건너뛴다(연결 자리의 글자)
  assert.match(src('daemon/official-runtime.mjs'), /if\(kind==='limit'&&auto\.limit\(rec\.agent,rec\.id,live\.gateTicket\)\)return; \/\/ gate-auto\r?\n\s*broadcast\(\{type:'gateIssue'/);
});

test('대화가 알리지 않은 코덱스의 한도 잠금에서도 전환한다. 켜기 전부터 잠겨 있던 계정은 건드리지 않는다', async t => {
  const w = await ready(world(t, { agent: 'codex', people: [{ who: 'alex', usage: week(50, 1) }, { who: 'beth', usage: week(60, 3) }] }));
  w.logins.set('primary', { state: 'ok', email: mail('alex'), usage: { d7: 80, h5: 0, reset7: Date.now() + DAY, reset5: Date.now() + 2 * HOUR } });
  await w.gate.refresh('codex', { usage: true });          // 사용량 조회에서 5시간 한도 0 → Gate 가 잠근다
  assert.equal(w.gate.view().codex.state, 'limit');
  await w.until();
  assert.equal(w.who(), mail('beth'), '5시간 한도에서도 전환한다');
  assert.deepEqual(w.sent, []);
  assert.equal(w.auto.state().notices.at(-1).text, `Codex: 한도에 도달해 ${mail('beth')} 계정으로 자동 전환했습니다. 이어 갈 대화는 없습니다.`);

  const v = world(t, { agent: 'codex', people: [{ who: 'alex', usage: { d7: 80, h5: 0, reset7: Date.now() + DAY, reset5: Date.now() + 2 * HOUR } }, { who: 'beth', usage: week(60, 3) }] });
  await ready(v);                                           // 자동 전환이 시작하기 전에 이미 잠겨 있다
  assert.equal(v.gate.view().codex.state, 'limit');
  v.gate.changed(); await v.gate.refresh('codex', { usage: true });
  await v.until();
  assert.equal(v.who(), mail('alex'));
  assert.equal(v.timers.list.length, 0);
});

test('예전 연결로 만든 코덱스 대화는 사본을 만들지 않고 사용자에게 남긴다', async t => {
  const w = await ready(world(t, { agent: 'codex', people: [{ who: 'alex', usage: week(50, 1) }, { who: 'beth', usage: week(60, 3) }] }));
  w.talk('s1'); w.provider = 'teamclaude';
  assert.equal(w.hit(), true);
  await w.until();
  assert.equal(w.who(), mail('beth'));
  assert.equal(w.sent.length, 0);
  assert.equal(w.auto.state().notices.at(-1).text, `Codex: ${mail('beth')} 계정으로 자동 전환했습니다. 멈춘 대화 1개는 이어 가지 못했습니다. 직접 확인해 주세요.`);
  assert.ok(w.logs.some(l => /resume needs copy/.test(l)));
});

// ---------- 7) 떼어 낼 수 있는가 ----------
// 저장소의 수동 Gate 파일들이 아직 커밋 전이라 자동 전환만 따로 커밋할 수 없다. 그래서 기존 파일에는 줄을 더하기만 하고 표시를 단다.
// 표시한 줄을 지우면 그 파일은 자동 전환을 넣기 전과 같아야 한다.
const SEAMS = [
  { file: 'daemon/official-runtime.mjs', mark: /\/\/ gate-auto$/, count: 4 },
  { file: 'app/index.html', mark: /<!-- gate-auto -->$/, count: 2 },
];
const marked = s => s.file === 'package.json' ? null : src(s.file).split('\n').filter(l => s.mark.test(l.replace(/\r$/, '')));
test('기존 파일의 연결 자리는 표시가 달린 줄뿐이고, 그 줄을 지워도 파일이 온전하다', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-gate-auto-seam-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  for (const s of SEAMS) {
    assert.equal(marked(s).length, s.count, `${s.file} 의 표시 줄 수`);
    const all = src(s.file).split('\n').filter(l => /gate-auto|gateAuto|GateAuto/.test(l));
    assert.equal(all.length, s.count, `${s.file} 에서 자동 전환을 말하는 줄은 표시 줄뿐이다`);
  }
  const stripped = src('daemon/official-runtime.mjs').split('\n').filter(l => !SEAMS[0].mark.test(l.replace(/\r$/, ''))).join('\n');
  assert.ok(!/auto\b/.test(stripped), '표시 줄을 지우면 새 부품을 부르는 곳이 남지 않는다');
  // 고친 사본을 원래 자리의 형제 이름으로 두면 import 경로가 그대로 풀린다(문법만 본다 — 실행하지 않는다)
  const copy = path.join(dir, 'official-runtime.stripped.mjs');
  fs.writeFileSync(copy, stripped);
  assert.equal(spawnSync(process.execPath, ['--check', copy], { encoding: 'utf8' }).status, 0, '표시 줄을 지운 사본의 문법');
  const html = src('app/index.html').split('\n').filter(l => !SEAMS[1].mark.test(l.replace(/\r$/, ''))).join('\n');
  assert.ok(!/gate-auto/.test(html));
  // 수동 전환의 파일은 한 줄도 고치지 않았다
  for (const file of ['daemon/official-gate.mjs', 'daemon/official-sessions.mjs', 'daemon/server.mjs', 'daemon/sessions.mjs', 'app/official-gate.js', 'app/settings.js', 'app/main.js'])
    assert.ok(!/gate-auto|gateAuto|GateAuto/.test(src(file)), `${file} 은 자동 전환을 모른다`);
  assert.equal(JSON.parse(src('package.json')).scripts['verify:gate-auto'], 'node scripts/check-gate-auto.mjs');
  // 화면: 네이티브 알림 창 · 이모지 · 바깥 주소 없음, 글은 글자로만 넣는다
  const page = src('app/gate-auto.js');
  assert.ok(!/\b(alert|confirm|prompt)\(/.test(page.replace(/Dialog\??\.\w+\??\.\(/g, '')) && !/innerHTML|https?:\/\//.test(page.replace(/^\/\/.*$/m, '')));
  assert.ok(!/\p{Emoji_Presentation}/u.test(page + src('daemon/gate-auto.mjs')), '이모지 없음');
});

// ---------- 8) 시험 데몬: 창구의 문턱과 설정 화면 ----------
// 실 데몬(3458)과 다른 포트 · 임시 상태 폴더 · 임시 모듈 폴더로 띄우고, 방금 띄운 그 프로세스인지 확인한 뒤에만 부른다.
async function daemon(t, port, keys) {
  const base = `http://127.0.0.1:${port}`;
  let taken = false; try { taken = (await fetch(base + '/api/health')).ok; } catch {}
  assert.equal(taken, false, `포트 ${port} 를 다른 프로그램이 쓰고 있다`);
  const mk = name => fs.mkdtempSync(path.join(os.tmpdir(), name));
  const state = mk('iris-gate-auto-st-'), soul = mk('iris-gate-auto-soul-'), mods = mk('iris-gate-auto-mods-');
  fs.mkdirSync(path.join(soul, '_agent'), { recursive: true });
  if (keys) fs.writeFileSync(path.join(state, KEY_FILE), JSON.stringify(keys), 'utf8');
  fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ voice: { preload: false } }), 'utf8');
  fs.writeFileSync(path.join(state, 'sessions.json'), '[]', 'utf8');
  fs.writeFileSync(path.join(state, 'planner-rules.json'), JSON.stringify({ intro: 'seen' }), 'utf8');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(IRIS_AUTH_DIR|IRIS_DOCTOR_DIR|TEAMCLAUDE_DASH_DIR|TEAMCLAUDE_CONFIG)$/i.test(k)));
  Object.assign(env, { IRIS_ROOT: soul, IRIS_FACE_PORT: String(port), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: mods,
    IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0' });
  const d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore', env });
  t.after(async () => {
    try { d.kill(); } catch {}
    await sleep(400);
    for (const dir of [state, soul, mods]) try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) { await sleep(250); try { const r = await fetch(base + '/api/health'); if (r.ok) health = await r.json(); } catch {} }
  assert.equal(health?.pid, d.pid, '방금 띄운 시험 데몬이 답했다');
  const page = { origin: base, 'content-type': 'application/json', 'x-iris-gate': '1' };
  const call = async (body, headers = page) => {
    const r = await fetch(base + '/api/gate/auto', { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return { base, state, page, call };
}
function playwright() {
  const req = createRequire(import.meta.url);
  for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { return req.resolve(c); } catch {} }
  return null;
}
async function settingsPage(t, base) {
  const pw = playwright(); if (!pw) return null;
  const mod = await import(pathToFileURL(pw).href);
  const browser = await (mod.default || mod).chromium.launch();
  t.after(() => browser.close().catch(() => {}));
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('response', r => { if (r.status() >= 400 && !/favicon/.test(r.url())) errs.push(`${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
  await p.goto(base + '/'); await sleep(2000);
  await p.keyboard.press('Escape'); await sleep(200);
  await p.locator('#btn-settings').click(); await sleep(800);
  await p.locator('#st-nav .st-nav-i[data-pane="account"]').click(); await sleep(800);
  return { p, errs };
}

test('열쇠가 있는 시험 데몬: 스위치는 화면에서 누른 호출로만 바뀌고, 일반 설정 저장으로는 바뀌지 않는다. 설정 → 계정에 스위치가 보인다', async t => {
  const d = await daemon(t, 3478, { gateAutoSwitch: 'open' });
  const file = path.join(d.state, SWITCH_FILE);
  assert.equal((await d.call({}, { 'content-type': 'application/json', 'x-iris-gate': '1' })).status, 403, '출처 표시가 없는 호출(대화의 에이전트가 주소를 직접 부름)');
  assert.equal((await d.call({}, { origin: d.base, 'content-type': 'application/json' })).status, 403, 'Gate 표시가 없는 호출');
  assert.equal((await d.call({}, { ...d.page, origin: 'http://evil.example' })).status, 403, '다른 출처');
  assert.deepEqual(await d.call({}), { status: 200, body: { available: true, enabled: false, notices: [] } });
  await fetch(d.base + '/api/settings', { method: 'PUT', headers: { origin: d.base, 'content-type': 'application/json' },
    body: JSON.stringify({ gateAutoSwitch: true, gateAuto: { enabled: true }, 'gate-auto': true }) });
  assert.equal((await d.call({})).body.enabled, false, '일반 설정 저장으로는 켜지지 않는다');
  assert.equal(fs.existsSync(file), false);
  assert.equal((await d.call({ enabled: true })).status, 409, '확인 표시가 없는 변경');
  assert.notEqual((await d.call({ enabled: true, consent: true }, { ...d.page, 'x-iris-codex-window': '1' })).status, 200, '코덱스 창의 호출');
  assert.equal((await d.call({})).body.enabled, false);

  const view = await settingsPage(t, d.base);
  if (!view) { t.diagnostic('playwright 없음: 화면 부분은 건너뜀'); }
  else {
    const { p, errs } = view;
    const box = p.locator('#st-gate-auto input.sw');
    assert.equal(await box.count(), 1, '스위치 하나');
    assert.equal(await p.locator('#st-gate-auto').isVisible(), true);
    assert.equal(await box.isChecked(), false, '처음 값은 꺼짐');
    assert.equal((await p.locator('#st-gate-auto .st-opt-text').textContent()).startsWith('한도가 차면 자동으로 다음 계정으로 전환'), true);
    const top = await p.locator('#st-gate-auto').boundingBox(), list = await p.locator('#st-accounts').boundingBox();
    assert.ok(top.y < list.y, '계정 목록 위에 놓인다');
    await box.click(); await sleep(700);
    assert.equal(await box.isChecked(), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { version: 1, enabled: true }, '누르면 Gate 폴더에 저장된다');
    await box.click(); await sleep(700);
    assert.equal((await d.call({})).body.enabled, false, '다시 누르면 꺼진다');
    // 자동 전환이 한 일은 육각 단추의 말풍선으로 알린다(데몬의 답을 화면에서 가로채 가짜 알림을 준다)
    const text = `Claude: 한도에 도달해 ${mail('carol')} 계정으로 자동 전환했습니다. 멈춘 대화 1개를 이어 갑니다.`;
    const fake = { available: true, enabled: true,
      notices: [{ at: Date.now() - 13 * HOUR, agent: 'codex', kind: 'none', text: '오래된 알림' }, { at: Date.now(), agent: 'claude', kind: 'switched', text }] };
    await p.route('**/api/gate/auto', route => route.fulfill({ json: fake }));
    const said = () => p.locator('.pl-say', { hasText: '자동 전환했습니다' }).count();
    await p.evaluate(() => window.dispatchEvent(new Event('iris:gate-change'))); await sleep(700);
    assert.equal(await said(), 1, '말풍선 한 줄');
    assert.equal(await p.locator('.pl-say', { hasText: '오래된 알림' }).count(), 0, '반나절 넘은 알림은 되풀이하지 않는다');
    assert.equal(await box.isChecked(), true, '스위치도 데몬의 값을 따라간다');
    await p.evaluate(() => window.dispatchEvent(new Event('iris:gate-change'))); await sleep(700);
    assert.equal(await said(), 1, '이미 보인 알림은 다시 띄우지 않는다');
    await sleep(6500);
    assert.equal(await said(), 1, '누를 때까지 남는다');
    await p.unroute('**/api/gate/auto');
    assert.deepEqual(errs, [], '페이지 오류 없음');
    // 이 기능을 모르는 데몬(코드만 바뀌고 아직 다시 켜지 않은 창)은 읽기를 거절한다 — 한 번 거절당하면 더 묻지 않는다
    let asked = 0;
    await p.route('**/api/gate/auto', route => { asked++; return route.fulfill({ status: 409, json: { error: 'unknown' } }); });
    await p.reload(); await sleep(2500);
    const first = asked;
    assert.ok(first >= 1, '새로 뜬 화면이 한 번은 묻는다');
    for (let i = 0; i < 3; i++) { await p.evaluate(() => window.dispatchEvent(new Event('iris:gate-change'))); await sleep(200); }
    assert.equal(asked, first, '거절당한 뒤에는 다시 묻지 않는다');
    assert.equal(await p.locator('#st-gate-auto *').count(), 0, '스위치도 그리지 않는다');
    await p.unroute('**/api/gate/auto');
  }
  assert.deepEqual((await d.call({ enabled: true, consent: true })).body, { available: true, enabled: true, notices: [] });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { version: 1, enabled: true });
});

test('열쇠가 없는 시험 데몬(일반 PC 의 모습): 스위치가 보이지 않고, 켜 달라는 요청은 거절되며, 화면에 오류가 없다', async t => {
  const d = await daemon(t, 3479, { antigravity: 'open' });
  assert.deepEqual(await d.call({}), { status: 200, body: { available: false, enabled: false, notices: [] } });
  assert.equal((await d.call({ enabled: true, consent: true })).status, 409);
  assert.equal(fs.existsSync(path.join(d.state, SWITCH_FILE)), false);
  const view = await settingsPage(t, d.base);
  if (!view) { t.diagnostic('playwright 없음: 화면 부분은 건너뜀'); return; }
  const { p, errs } = view;
  assert.equal(await p.locator('.st-pane[data-pane="account"]').isVisible(), true);
  assert.equal(await p.locator('#st-gate-auto').isVisible(), false);
  assert.equal(await p.locator('#st-gate-auto *').count(), 0, '아무것도 그리지 않는다');
  assert.equal(await p.locator('.st-pane[data-pane="account"] input').count(), 0, '계정 묶음은 지금처럼 보여 주기만 한다');
  assert.deepEqual(errs, [], '페이지 오류 없음');
});
