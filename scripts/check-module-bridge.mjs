// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 모듈 계약 v2 의 두 창구(달력 · 읽는 아이리스) 검사 — 임시 장부 · 가짜 읽는 함수. 실제 데몬 · CLI · 모델 접촉 0. 사용: node scripts/check-module-bridge.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Planner } from '../daemon/planner.mjs';
import { localDate, localTime } from '../daemon/planner-core.mjs';
import { cleanUses, cleanViews, busyBlocks, zonedMs, ModuleCalendar, ModuleReader, BridgeError, readClaudeStream, readCodexStream,
  CAL_RANGE_MAX_MS, CAL_DEFAULT_MS, READER_PER_MIN, READER_TEXT_MAX, CODEX_READER_VERSIONS } from '../daemon/module-bridge.mjs';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-bridge-'));
const codeOf = (fn) => { try { fn(); return 'no-throw'; } catch (e) { return e instanceof BridgeError ? e.code : `other:${e?.message}`; } };
const codeOfAsync = async (fn) => { try { await fn(); return 'no-throw'; } catch (e) { return e instanceof BridgeError ? e.code : `other:${e?.message}`; } };
const at = (date, time) => new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +time.slice(0, 2), +time.slice(3, 5)).getTime();

// ---- 1) module.json 의 uses · views ----
{
  ok(cleanUses({ contract: 2, uses: ['reader', 'calendar', 'sessions', 'reader'] }).join(',') === 'calendar,reader', 'uses: 아는 낱말만 · 겹침 없이 · 정해진 순서');
  ok(cleanUses({ contract: 1, uses: ['calendar'] }).length === 0 && cleanUses({ contract: 2 }).length === 0 && cleanUses({ contract: 2, uses: 'calendar' }).length === 0, 'uses: 계약 1 · 없음 · 목록이 아니면 빈 목록');
  const two = [{ key: 'human', label: ' Human Cowork ', icon: 'person' }, { key: 'agent', label: 'Agent Cowork', icon: '🤖' }];
  ok(JSON.stringify(cleanViews({ contract: 2, views: two })) === '[{"key":"human","label":"Human Cowork","icon":"person"},{"key":"agent","label":"Agent Cowork","icon":"plug"}]', 'views: 이름은 다듬고 아이콘 이름이 규칙 밖이면 plug');
  ok(cleanViews({ contract: 1, views: two }).length === 0, 'views: 계약 1 은 빈 목록');
  ok(cleanViews({ contract: 2, views: [two[0]] }).length === 0, 'views: 하나뿐이면 빈 목록(단추 하나로 충분하다)');
  ok(cleanViews({ contract: 2, views: [two[0], { ...two[1], key: 'human' }] }).length === 0, 'views: 열쇠가 겹치면 빈 목록');
  ok(cleanViews({ contract: 2, views: [two[0], { ...two[1], key: 'Agent' }] }).length === 0 && cleanViews({ contract: 2, views: [two[0], { key: 'agent', label: '  ', icon: 'x' }] }).length === 0, 'views: 열쇠 규칙 밖 · 빈 이름이면 빈 목록');
  ok(cleanViews({ contract: 2, views: [1, 2, 3, 4, 5].map((n) => ({ key: 'v' + n, label: 'v', icon: 'plug' })) }).length === 0, 'views: 넷을 넘으면 빈 목록');
  ok(cleanViews({ contract: 2, views: [two[0], { ...two[1], label: 'x'.repeat(60) }] })[1].label.length === 40, 'views: 이름은 40자까지');
}

// ---- 2) 바쁜 때 계산 ----
{
  const A = (o) => ({ state: 'active', title: 't', end: null, time: null, timeEnd: null, done: false, ...o });
  const from = at('2026-12-14', '00:00'), to = at('2026-12-21', '00:00');
  const blocks = (items) => busyBlocks(items, from, to).map((b) => [localDate(new Date(b.startMs)) + ' ' + localTime(new Date(b.startMs)), Math.round((b.endMs - b.startMs) / 60000)]);
  ok(JSON.stringify(blocks([A({ start: '2026-12-15', time: '15:00', timeEnd: '16:30' })])) === '[["2026-12-15 15:00",90]]', '바쁜 때: 시작 · 끝 시각이 있는 일정');
  ok(JSON.stringify(blocks([A({ start: '2026-12-15', time: '15:00' })])) === '[["2026-12-15 15:00",60]]' && CAL_DEFAULT_MS === 3600_000, '바쁜 때: 끝 시각이 없으면 1시간');
  ok(blocks([A({ start: '2026-12-15' })]).length === 0, '바쁜 때: 날짜만 있는 할 일은 바쁜 것으로 보지 않는다');
  ok(blocks([A({ start: '2026-12-15', time: '15:00', done: true })]).length === 0, '바쁜 때: 끝낸 일은 뺀다');
  ok(blocks([A({ start: '2026-12-15', time: '15:00', state: 'trash' }), A({ start: '2026-12-15', time: '15:00', state: 'proposed' })]).length === 0, '바쁜 때: 휴지통 · 제안은 뺀다');
  ok(blocks([A({ start: '2026-12-13', time: '09:00' }), A({ start: '2026-12-21', time: '09:00' })]).length === 0, '바쁜 때: 범위 밖은 뺀다');
  ok(JSON.stringify(blocks([A({ start: '2026-12-13', time: '23:30', timeEnd: '23:50' }), A({ start: '2026-12-13', time: '23:30' })])) === '[["2026-12-13 23:30",60]]', '바쁜 때: 전날 밤에 시작해 범위에 걸치는 일정은 넣는다');
  const daily = A({ start: '2026-12-01', time: '08:00', timeEnd: '08:30', repeat: { freq: 'daily', interval: 2, done: { '2026-12-17': true } } });
  ok(JSON.stringify(blocks([daily]).map((b) => b[0])) === '["2026-12-15 08:00","2026-12-19 08:00"]', '바쁜 때: 반복하는 일은 범위 안의 회차만 · 끝낸 날은 뺀다');
  ok(JSON.stringify(blocks([A({ start: '2026-12-16', end: '2026-12-18', time: '09:00', timeEnd: '18:00' })])) === `[["2026-12-16 09:00",${(48 + 9) * 60}]]`, '바쁜 때: 기간이 있는 일은 시작 날의 시각부터 마지막 날의 끝 시각까지 한 덩어리');
  ok(JSON.stringify(blocks([A({ start: '2026-12-18', time: '10:00' }), A({ start: '2026-12-15', time: '10:00' })]).map((b) => b[0])) === '["2026-12-15 10:00","2026-12-18 10:00"]', '바쁜 때: 시작 시각 순서로 준다');
  ok(zonedMs('2026-12-20', '09:00', 'Asia/Seoul') === Date.UTC(2026, 11, 20, 0, 0) && zonedMs('2026-07-01', '09:00', 'America/New_York') === Date.UTC(2026, 6, 1, 13, 0), '시간대: 그 시간대의 벽시계 시각을 밀리초로(서머타임 포함)');
  ok(zonedMs('2026-12-20', '09:00', 'Nowhere/Land') === null, '시간대: 모르는 시간대 → null');
}

// ---- 3) 달력 창구(진짜 장부 · 임시 폴더) ----
{
  const cfg = { plannerEnabled: true }; const logs = [];
  const mk = (name) => new Planner({ dir: path.join(tmp, name, 'planner'), stateDir: path.join(tmp, name), settings: { get: () => cfg }, log: (m) => logs.push(m), now: () => new Date(2026, 11, 11, 9, 0) });
  const idle = mk('idle');
  ok(codeOf(() => new ModuleCalendar({ planner: idle }).call('m', 'busy', { fromMs: 1, toMs: 2 })) === 'unavailable', '달력: 장부를 열지 않았으면 unavailable');
  ok(codeOf(() => new ModuleCalendar({ planner: null }).call('m', 'busy', { fromMs: 1, toMs: 2 })) === 'unavailable', '달력: 플래너가 없으면 unavailable');
  const pl = mk('live'); pl.start();
  const cal = new ModuleCalendar({ planner: pl, log: (m) => logs.push(m) });
  pl.apply([{ op: 'add', item: { title: '치과 예약', start: '2026-12-15', time: '15:00', timeEnd: '16:00', note: '비밀 메모' } }, { op: 'add', item: { title: '장보기', start: '2026-12-15' } }], { by: 'user', via: 'test' });
  const from = at('2026-12-14', '00:00'), to = at('2026-12-21', '00:00');
  const busy = cal.call('m', 'busy', { fromMs: from, toMs: to });
  ok(typeof busy.rev === 'string' && busy.rev === String(pl.store.rev) && JSON.stringify(busy.items) === JSON.stringify([{ startMs: at('2026-12-15', '15:00'), endMs: at('2026-12-15', '16:00') }]), '달력 busy: 판 번호(글자) + 시작 · 끝 시각만');
  ok(!/치과|비밀|장보기/.test(JSON.stringify(busy)), '달력 busy: 이름 · 메모를 주지 않는다');
  const names = cal.call('m', 'names', { fromMs: from, toMs: to });
  ok(JSON.stringify(names.names) === '["치과 예약"]' && !/비밀/.test(JSON.stringify(names)), '달력 names: 시각이 있는 일정의 이름만(메모는 주지 않는다)');
  ok(codeOf(() => cal.call('m', 'busy', { fromMs: from, toMs: from + CAL_RANGE_MAX_MS + 1 })) === 'failed' && codeOf(() => cal.call('m', 'busy', { fromMs: to, toMs: from })) === 'failed' && codeOf(() => cal.call('m', 'busy', null)) === 'failed' && codeOf(() => cal.call('m', 'busy', { fromMs: 'a', toMs: 2 })) === 'failed', '달력: 범위가 62일을 넘거나 어긋나면 failed');
  const KEY = 'ap_0123456789abcdef';
  ok(JSON.stringify(cal.call('m', 'find', { key: KEY })) === '{"found":false}', '달력 find: 없으면 found:false');
  const before = pl.store.list('active').length;
  const a1 = cal.call('cowork', 'add', { key: KEY, title: '회의', date: '2026-12-18', start: '14:00', endDate: '2026-12-18', end: '15:00', tz: Intl.DateTimeFormat().resolvedOptions().timeZone, place: '3층' });
  const made = pl.store.list('active').find((it) => it.id === a1.id);
  ok(a1.existed === false && made && made.title === '회의' && made.start === '2026-12-18' && made.time === '14:00' && made.timeEnd === '15:00' && made.place === '3층' && !made.end, '달력 add: 일정 하나를 넣는다(날짜 · 시각 · 장소)');
  ok(JSON.stringify(made.links) === `["module-key:${KEY}"]`, '달력 add: 같은 일정을 알아볼 표시를 연결 칸에 남긴다');
  ok(logs.some((l) => /by=user\/module/.test(l)), '달력 add: 넣은 길 = module 로 기록된다');
  const a2 = cal.call('cowork', 'add', { key: KEY, title: '회의(다른 이름)', date: '2026-12-19', start: '10:00' });
  ok(a2.existed === true && a2.id === a1.id && pl.store.list('active').length === before + 1, '달력 add: 같은 번호로 두 번 불러도 일정은 하나');
  ok(JSON.stringify(cal.call('m', 'find', { key: KEY })) === JSON.stringify({ found: true, id: a1.id }), '달력 find: 넣은 뒤에는 found:true + 번호');
  pl.apply([{ op: 'remove', id: a1.id }], { by: 'user', via: 'test' });
  ok(cal.call('m', 'find', { key: KEY }).found === false, '달력 find: 사용자가 지운 일정은 없는 것으로 본다');
  const span = cal.call('m', 'add', { key: 'ap_span_0001', title: '출장', date: '2026-12-22', start: '09:00', endDate: '2026-12-23', end: '18:00' });
  const sp = pl.store.list('active').find((it) => it.id === span.id);
  ok(sp.end === '2026-12-23' && sp.timeEnd === '18:00', '달력 add: 끝 날짜가 다르면 기간으로 넣는다');
  const other = Intl.DateTimeFormat().resolvedOptions().timeZone === 'America/New_York' ? 'Asia/Seoul' : 'America/New_York';
  const z = cal.call('m', 'add', { key: 'ap_zone_0001', title: '화상 회의', date: '2026-12-20', start: '09:00', end: '10:00', tz: other });
  const zi = pl.store.list('active').find((it) => it.id === z.id); const zs = new Date(zonedMs('2026-12-20', '09:00', other));
  ok(zi.start === localDate(zs) && zi.time === localTime(zs), '달력 add: 다른 시간대의 시각은 이 PC 의 날짜 · 시각으로 옮겨 적는다');
  for (const [name, args] of [['번호 없음', { title: 'x', date: '2026-12-18', start: '14:00' }], ['번호 모양', { key: 'a b', title: 'x', date: '2026-12-18', start: '14:00' }], ['날짜', { key: 'ap_bad_00001', title: 'x', date: '2026-13-40', start: '14:00' }], ['시각', { key: 'ap_bad_00002', title: 'x', date: '2026-12-18', start: '25:00' }], ['이름', { key: 'ap_bad_00003', date: '2026-12-18', start: '14:00' }], ['시간대', { key: 'ap_bad_00004', title: 'x', date: '2026-12-18', start: '14:00', tz: 'Nowhere/Land' }]])
    ok(codeOf(() => cal.call('m', 'add', args)) === 'failed', `달력 add: 어긋난 인자(${name}) → failed`);
  ok(codeOf(() => cal.call('m', 'erase', { key: KEY })) === 'failed', '달력: 모르는 일 → failed(지우기 · 고치기는 없다)');
  ok(!logs.some((l) => /회의|출장|3층|치과/.test(l)), '달력: 로그에 일정의 이름 · 장소를 싣지 않는다');
  cfg.plannerEnabled = false;
  ok(codeOf(() => cal.call('m', 'busy', { fromMs: from, toMs: to })) === 'unavailable' && codeOf(() => cal.call('m', 'add', { key: 'ap_off_00001', title: 'x', date: '2026-12-18', start: '14:00' })) === 'unavailable', '달력: 플래너를 껐으면 unavailable(읽기도 넣기도)');
}

// ---- 4) 읽은 결과 꺼내기(도구가 0개였을 때만) ----
{
  const L = (...o) => o.map((x) => JSON.stringify(x)).join('\n');
  const init = (o = {}) => ({ type: 'system', subtype: 'init', tools: [], mcp_servers: [], ...o });
  const res = (o = {}) => ({ type: 'result', subtype: 'success', is_error: false, result: '{"a":1}', ...o });
  ok(JSON.stringify(readClaudeStream(L(init(), { type: 'assistant', message: { content: [{ type: 'text', text: 'x' }] } }, res()))) === '{"ok":true,"text":"{\\"a\\":1}"}', '클로드: 도구 0개 · 답 있음 → 답');
  ok(readClaudeStream(L(init({ tools: ['Read'] }), res())).why === 'tools-not-empty' && readClaudeStream(L(res())).why === 'tools-not-empty' && readClaudeStream(L(init({ tools: undefined }), res())).why === 'tools-not-empty', '클로드: 시작 줄이 없거나 도구가 하나라도 있으면 답을 버린다');
  ok(readClaudeStream(L(init({ mcp_servers: [{ name: 'x' }] }), res())).why === 'mcp-not-empty', '클로드: MCP 서버가 붙어 있으면 답을 버린다');
  ok(readClaudeStream(L(init(), { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } }, res())).why === 'tool-use', '클로드: 도구를 쓴 흔적이 있으면 답을 버린다');
  ok(readClaudeStream(L(init(), res({ is_error: true }))).why === 'no-answer' && readClaudeStream(L(init(), res({ result: '  ' }))).why === 'no-answer' && readClaudeStream(L(init())).why === 'no-answer', '클로드: 오류 · 빈 답 · 답 없음 → 답 없음');
  ok(readClaudeStream('not json\n' + L(init(), res())).ok === true, '클로드: JSON 이 아닌 줄은 건너뛴다');
  const item = (type, o = {}) => ({ type: 'item.completed', item: { type, ...o } });
  ok(JSON.stringify(readCodexStream(L({ type: 'thread.started' }, item('reasoning', { text: 'r' }), item('agent_message', { text: 'first' }), item('agent_message', { text: 'last' })))) === '{"ok":true,"text":"last"}', '코덱스: 말 · 생각만 있으면 마지막 말이 답');
  ok(readCodexStream(L(item('command_execution', { command: 'dir' }), item('agent_message', { text: 'x' }))).why === 'tool-events' && readCodexStream(L(item('mcp_tool_call'), item('agent_message', { text: 'x' }))).why === 'tool-events', '코덱스: 다른 종류의 사건(명령 · 도구)이 하나라도 있으면 답을 버린다');
  ok(readCodexStream(L(item('reasoning', { text: 'r' }))).why === 'no-answer' && readCodexStream('').why === 'no-answer', '코덱스: 말이 없으면 답 없음');
  ok(CODEX_READER_VERSIONS.length >= 1 && CODEX_READER_VERSIONS.every((v) => /^\d+\.\d+\.\d+$/.test(v)), '코덱스: 도구 0개를 확인한 판 목록이 있다');
}

// ---- 5) 읽는 아이리스 창구(가짜 읽는 함수) ----
{
  let clock = 1_000_000; const logs = []; const seen = [];
  const mkReader = (readers, agents = ['claude', 'codex']) => new ModuleReader({ agents: () => agents, readers, log: (m) => logs.push(m), now: () => clock });
  const good = (tag) => async ({ system, prompt }) => { seen.push([tag, system, prompt]); return { ok: true, text: `${tag}:${prompt}` }; };
  const r1 = mkReader({ claude: good('C'), codex: good('X') });
  ok(JSON.stringify(await r1.call('m', { system: '지침', prompt: '비밀 글' })) === '{"text":"C:비밀 글"}' && seen.length === 1 && seen[0].join('|') === 'C|지침|비밀 글', '읽기: 순서의 첫 에이전트로 한 번 읽는다');
  ok(logs.length === 1 && /module m ai: ok agent=claude \d+ms/.test(logs[0]) && !/비밀|지침/.test(logs.join('\n')), '읽기: 로그에는 결과 낱말 · 에이전트 · 걸린 시간만(글은 싣지 않는다)');
  seen.length = 0;
  const r2 = mkReader({ claude: async () => ({ ok: false, why: 'no-program' }), codex: good('X') });
  ok((await r2.call('m', { system: 's', prompt: 'p' })).text === 'X:p', '읽기: 첫 에이전트를 쓸 수 없으면 다음 에이전트로');
  const r3 = mkReader({ claude: async () => ({ ok: false, why: 'tools-not-empty' }), codex: good('X') }); seen.length = 0;
  ok(await codeOfAsync(() => r3.call('m', { system: 's', prompt: 'p' })) === 'failed' && seen.length === 0, '읽기: 읽다가 실패한 글은 다른 에이전트에 다시 보내지 않는다(failed)');
  ok(await codeOfAsync(() => mkReader({ claude: async () => ({ ok: false, why: 'no-program' }), codex: async () => ({ ok: false, why: 'no-program' }) }).call('m', { system: 's', prompt: 'p' })) === 'unavailable', '읽기: 쓸 수 있는 에이전트가 없으면 unavailable');
  ok(await codeOfAsync(() => mkReader({ claude: good('C') }, []).call('m', { system: 's', prompt: 'p' })) === 'unavailable' && await codeOfAsync(() => mkReader({ claude: good('C') }, ['antigravity']).call('m', { system: 's', prompt: 'p' })) === 'unavailable', '읽기: 켜진 에이전트가 없거나 읽는 함수가 없는 에이전트뿐이면 unavailable');
  for (const [name, args] of [['지침 없음', { prompt: 'p' }], ['글 없음', { system: 's', prompt: '' }], ['글자가 아님', { system: 's', prompt: 5 }], ['너무 김', { system: 's', prompt: 'x'.repeat(READER_TEXT_MAX + 1) }], ['인자 없음', null]])
    ok(await codeOfAsync(() => r1.call('m', args)) === 'failed', `읽기: 어긋난 인자(${name}) → failed`);
  let release; let turn = 0;
  const slow = mkReader({ claude: () => (turn++ ? Promise.resolve({ ok: true, text: 'next' }) : new Promise((res) => { release = () => res({ ok: true, text: 'slow' }); })) });
  const first = slow.call('m', { system: 's', prompt: 'p' });
  ok(await codeOfAsync(() => slow.call('other', { system: 's', prompt: 'p' })) === 'busy', '읽기: 한 번에 하나 — 도는 동안의 청은 busy');
  release(); ok((await first).text === 'slow' && (await slow.call('other', { system: 's', prompt: 'p' })).text === 'next', '읽기: 끝나면 다음 청을 받는다');
  const many = mkReader({ claude: good('C') }); let done = 0;
  for (let i = 0; i < READER_PER_MIN; i++) { await many.call('m', { system: 's', prompt: 'p' }); done++; clock += 1000; }
  ok(done === READER_PER_MIN && await codeOfAsync(() => many.call('m', { system: 's', prompt: 'p' })) === 'busy', `읽기: 모듈 하나가 1분에 ${READER_PER_MIN}번까지`);
  ok((await many.call('other', { system: 's', prompt: 'p' })).text === 'C:p', '읽기: 횟수는 모듈마다 따로 센다');
  clock += 61_000; ok((await many.call('m', { system: 's', prompt: 'p' })).text === 'C:p', '읽기: 1분이 지나면 다시 받는다');
  const long = mkReader({ claude: async () => ({ ok: true, text: 'y'.repeat(READER_TEXT_MAX + 500) }) });
  ok((await long.call('m', { system: 's', prompt: 'p' })).text.length === READER_TEXT_MAX, '읽기: 답의 길이를 자른다');
  let killed = 0; const fake = { kill: () => { killed++; }, once: () => {} }; let go;
  const st = mkReader({ claude: ({ onSpawn }) => { onSpawn(fake); return new Promise((res) => { go = () => res({ ok: false, why: 'timeout' }); }); } });
  const pending = st.call('m', { system: 's', prompt: 'p' }).catch((e) => e.code);
  await new Promise((r) => setTimeout(r, 10)); st.stop(); go();
  ok(killed === 1 && await pending === 'failed' && await codeOfAsync(() => st.call('m', { system: 's', prompt: 'p' })) === 'unavailable', '읽기: 전부 종료 때 돌고 있는 그 프로세스만 끝내고 새 청은 받지 않는다');
}

// ---- 6) 정적: 본체는 모듈을 모르고, 창구는 대화를 보지 않는다 ----
{
  const src = fs.readFileSync(new URL('../daemon/module-bridge.mjs', import.meta.url), 'utf8');
  const host = fs.readFileSync(new URL('../daemon/modules.mjs', import.meta.url), 'utf8');
  ok(!/cowork|messenger/i.test(src) && !/cowork|messenger/i.test(host.replace(/\/\/.*$/gm, '')), '정적: 창구 · 모듈 관리 코드에 특정 모듈 이름이 없다');
  const imports = [...src.matchAll(/from '(\.\/[^']+)'/g)].map((m) => m[1]).sort().join(',');
  ok(imports === './planner-core.mjs,./titler.mjs', `정적: 창구가 불러오는 본체 파일은 날짜 계산 · 숨은 호출 환경뿐(${imports}) — 세션 · 대화 기록을 불러오지 않는다`);
  ok(/'--tools', ''/.test(src) && /'--strict-mcp-config'/.test(src) && /'--no-session-persistence'/.test(src) && /'--safe-mode'/.test(src), '정적: 클로드 읽기 = 도구 없음 · MCP 없음 · 기록 안 남김 · 안전 모드');
  ok(/'--ignore-user-config'/.test(src) && /'--ephemeral'/.test(src) && /'read-only'/.test(src) && /shell_tool/.test(src) && /web_search="disabled"/.test(src), '정적: 코덱스 읽기 = 사용자 설정 안 읽음 · 기록 안 남김 · 읽기 전용 · 셸 끔 · 웹 검색 끔');
  ok(!/api\.anthropic\.com|api\.openai\.com/.test(src) && /127\.0\.0\.1:\$\{relayPort\}/.test(src), '정적: 코덱스 읽기는 이 PC 의 중계기로만 나간다(바깥 주소 직접 연결 없음)');
}

// ---- 7) 시험 데몬(3476 · 임시 상태 · 임시 모듈 폴더): 동의 주소 · 달력 창구가 실제로 이어지는가. 진짜 데몬(3458) · 진짜 장부 · 모델 접촉 0 ----
{
  const { spawn } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const PORT = 3476; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const state = path.join(tmp, 'd-state'), modsDir = path.join(tmp, 'd-mods'); fs.mkdirSync(state, { recursive: true });
  const put = (name, info) => { const d = path.join(modsDir, name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'module.json'), JSON.stringify({ name, label: name, icon: 'plug', version: '1.0.0', grade: 0, entry: 'index.mjs', ...info })); fs.copyFileSync(path.join(ROOT, 'scripts', 'fixtures', 'contract2-module', 'index.mjs'), path.join(d, 'index.mjs')); };
  put('two', { contract: 2, uses: ['calendar', 'reader'], views: [{ key: 'human', label: 'Human', icon: 'person' }, { key: 'agent', label: 'Agent', icon: 'robot' }] });
  put('nouse', { contract: 2 });
  const daemon = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: modsDir, IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0' } });
  const pid = daemon.pid; const ORIGIN = { Origin: `http://127.0.0.1:${PORT}`, 'Content-Type': 'application/json' };
  const api = async (p, init) => { const r = await fetch(`http://127.0.0.1:${PORT}${p}`, init); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  const logText = () => { try { return fs.readFileSync(path.join(state, 'daemon.log'), 'utf8'); } catch { return ''; } };
  const until = async (re, ms = 6000) => { for (let t = 0; t < ms; t += 200) { if (re.test(logText())) return true; await sleep(200); } return false; };
  try {
    let health = null;
    for (let i = 0; i < 60 && !health; i++) { await sleep(250); try { const r = await api('/api/health'); if (r.status === 200) health = r.body; } catch { /* 아직 */ } }
    ok(!!health && health.pid === pid, `데몬: 시험 데몬이 ${PORT} 에 떴다(방금 띄운 그 프로세스)`);
    if (health && health.pid === pid) {
      ok(await until(/module notify two: cal c1 no unavailable/) && /module notify two: ai a1 no unavailable/.test(logText()), '데몬: 동의 전에는 달력 · 읽기 모두 unavailable');
      const row = (await api('/api/modules')).body.list.find((m) => m.name === 'two');
      ok(row && row.contract === 2 && row.uses.join(',') === 'calendar,reader' && row.grants.calendar === false && row.views.map((v) => v.key).join(',') === 'human', '데몬: 모듈 목록에 쓰는 창구 · 동의 · 보기(모듈이 지금 보이라고 한 것)가 실린다');
      const ui = health.features.modules.find((m) => m.name === 'two');
      ok(ui && ui.installed === true && Array.isArray(ui.views) && ui.views.length >= 1 && ui.grants && ui.uses.length === 2, '데몬: 화면용 목록(카탈로그와 합친 것)에도 실린다');
      const body = JSON.stringify({ calendar: true });
      ok((await api('/api/modules/two/grants', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } })).status === 403, '동의: 출처 표시가 없는 로컬 호출은 거절(403) — 화면에서 누른 호출만');
      ok((await api('/api/modules/two/grants', { method: 'POST', body, headers: { Origin: 'http://evil.example.com', 'Content-Type': 'application/json' } })).status === 403, '동의: 다른 출처는 거절(403)');
      ok((await api('/api/modules/ghost/grants', { method: 'POST', body, headers: ORIGIN })).status === 404, '동의: 없는 모듈은 404');
      ok((await api('/api/modules/nouse/grants', { method: 'POST', body, headers: ORIGIN })).status === 400, '동의: 그 모듈이 쓴다고 적지 않은 창구는 켤 수 없다(400)');
      ok((await api('/api/modules/two/grants', { method: 'POST', body: JSON.stringify({ calendar: 'yes' }), headers: ORIGIN })).status === 400, '동의: 참 · 거짓이 아닌 값은 400');
      const g = await api('/api/modules/two/grants', { method: 'POST', body, headers: ORIGIN });
      ok(g.status === 200 && g.body.grants.calendar === true && g.body.grants.reader === false, '동의: 화면에서 누르면 켜진다(달력만)');
      ok(await until(/module notify two: grants 2 C-/) && await until(/module notify two: cal c2 ok \{"rev":"\d+","items":\[\]\}/), '동의: 모듈에 다시 알리고, 달력 창구가 진짜 장부(시험 폴더)에서 답한다');
      ok(/module notify two: ai a2 no unavailable/.test(logText()), '동의: 읽기는 켜지 않았으므로 unavailable');
      const saved = JSON.parse(fs.readFileSync(path.join(state, 'settings.json'), 'utf8'));
      ok(saved.moduleGrants?.two?.calendar === true && saved.moduleGrants.two.reader !== true, '동의: 설정 파일에 모듈 이름으로 적힌다');
      const put2 = await api('/api/settings', { method: 'PUT', body: JSON.stringify({ moduleGrants: { two: { calendar: true, reader: true } }, theme: 'ember' }), headers: { 'Content-Type': 'application/json' } });
      const after = (await api('/api/modules')).body.list.find((m) => m.name === 'two');
      ok(put2.status === 200 && put2.body.theme === 'ember' && after.grants.reader === false && put2.body.moduleGrants?.two?.reader !== true, '동의: 설정을 통째로 저장하는 길로는 동의를 바꿀 수 없다(다른 설정은 그대로 저장)');
      const r2 = await api('/api/modules/two/grants', { method: 'POST', body: JSON.stringify({ reader: true }), headers: ORIGIN });
      ok(r2.status === 200 && r2.body.grants.reader === true && await until(/module notify two: ai a3 no unavailable/), '읽기: 시험 데몬에서는 읽기를 켜도 모델을 부르지 않는다(unavailable)');
      const off = await api('/api/modules/two/grants', { method: 'POST', body: JSON.stringify({ calendar: false, reader: false }), headers: ORIGIN });
      ok(off.status === 200 && off.body.grants.calendar === false && await until(/module notify two: cal c4 no unavailable/), '동의: 끄면 그 자리에서 다시 unavailable');
      ok(!/비밀|READ:/.test(logText()) && /module grants two: calendar=on reader=off/.test(logText()), '동의: 로그에는 모듈 이름과 켬 · 끔만 남는다');
    }
  } finally {
    try { await api('/api/shutdown', { method: 'POST' }); } catch { /* 이미 끝남 */ }
    let alive = true; for (let i = 0; i < 20 && alive; i++) { await sleep(250); try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') alive = false; } }
    if (alive) { try { process.kill(pid); } catch { /* 이미 끝남 */ } await sleep(300); }
    ok(!alive, '데몬: 시험 데몬이 스스로 끝났다');
  }
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
