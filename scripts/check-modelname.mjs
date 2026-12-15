// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// verify:modelname — 🔴 모델 선택 이름 = 실제 모델(v2.102, 2026-11-10 사용자 지정) 영구 시험.
// (verify:models 는 손 표 = 실행 파일을 못 읽었을 때의 뼈대를 본다. 이 검사는 그 PC CLI 에서 읽은 실제 목록을 본다.)
// 2026-12-12(모델 선택 목록의 세 규칙 — 목록 = CLI 가 내놓는 모델 전부 · 이름 그대로 · 새 모델은 저절로): 이 검사의 기대값을 그 규칙에 맞췄다.
//   이름 뒤에 말을 붙이던 줄 · 창이 지난 판 줄을 더하던 줄 · 코덱스의 옛 모델을 빼던 줄의 기대가 바뀌었다. 세 규칙 자체의 검사 = verify:model-list.
// 가짜 CLI 실행 파일(2.1.272 꼴 · 2.1.321 꼴)과 가짜 심 사슬·코덱스 목록으로 확인한다. 실제 CLI·데몬 접촉 0
// (이 PC 에 실제 claude 가 있으면 마지막 절에서 읽기만 해 본다).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from '../daemon/models.mjs';
import {
  scanClaudeBinary, claudeListFromBinary, claudeFallback, resolveClaudeBinary, nextFromCmd,
  readCodexCache, codexModelsFrom, ModelCatalog, modelMatches, versionOf,
} from '../daemon/models.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-models-'));
// 1~7절은 실행 파일 읽기(예비 길)만 본다 — CLI 에게 묻는 길은 9절. 가짜 실행 파일을 실제로 띄우지 않게 '답 없음'을 꽂는다.
const noAsk = () => { throw new Error('시험: CLI 없음'); };
// 이 검사는 실제 codex 를 띄우지 않는다 — 따로 꽂지 않은 ModelCatalog 는 '코덱스 답 없음'으로 선다(9-5 가 예비 길을 가짜 답으로 본다).
const _MC = ModelCatalog;
const NoCodexCatalog = class extends _MC { constructor(o = {}) { super({ askCodex: () => null, ...o }); } };
process.env.IRIS_FACE_STATE = path.join(tmp, 'state'); // agents.mjs 의 fast-mode.json 을 실 state 가 아닌 곳에(무접촉)

// ---- 가짜 실행 파일: 실제 CLI 안의 글자 모양 그대로(11/10 실측) + 경계 시험용 잡음 ----
const table = (ids) => ids.map(([id, fam, name]) => `{id:"${id}",family:"${fam}",display_name:"${name}",knowledge_cutoff:"x"}`).join(',');
const OLD = [ // 2.1.272 꼴
  ['claude-opus-4-8', 'opus', 'Opus 4.8'], ['claude-opus-5', 'opus', 'Opus 5'], ['claude-sonnet-5', 'sonnet', 'Sonnet 5'],
  ['claude-fable-5', 'fable', 'Fable 5'], ['claude-fable-5-1', 'fable', 'Fable 5.1'], ['claude-haiku-4-5', 'haiku', 'Haiku 4.5'],
];
const NEW = [...OLD, ['claude-opus-5-5', 'opus', 'Opus 5.5'], ['claude-sonnet-5-5', 'sonnet', 'Sonnet 5.5'], ['claude-fable-5-2', 'fable', 'Fable 5.2'], ['claude-haiku-5-5', 'haiku', 'Haiku 5.5']];
function fakeBin(file, ids, alias, { pad = 0 } = {}) {
  const head = Buffer.from('MZ' + 'x'.repeat(pad));
  const body = Buffer.from(`var a={${Object.entries(alias).map(([k, v]) => `${k}:"${v}"`).join(',')}};var t=[${table(ids)}];`, 'latin1');
  fs.writeFileSync(file, Buffer.concat([head, body, Buffer.from('tail')]));
  return file;
}
const oldBin = fakeBin(path.join(tmp, 'old.exe'), OLD, { opus: 'claude-opus-5', sonnet: 'claude-sonnet-5', fable: 'claude-fable-5-1', haiku: 'claude-haiku-4-5' });
const newBin = fakeBin(path.join(tmp, 'new.exe'), NEW, { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', fable: 'claude-fable-5-2', haiku: 'claude-haiku-5-5' });

// 1. 읽기
const so = scanClaudeBinary(oldBin), sn = scanClaudeBinary(newBin);
ok(so.alias.opus === 'claude-opus-5' && so.alias.fable === 'claude-fable-5-1' && so.alias.haiku === 'claude-haiku-4-5', '2.1.272 꼴: 별칭이 옛 모델로 읽힘');
ok(sn.alias.opus === 'claude-opus-5-5' && sn.alias.fable === 'claude-fable-5-2', '2.1.321 꼴: 별칭이 새 모델로 읽힘');
// 조각 경계에 걸친 표도 읽힘(작은 조각으로 강제)
const edge = scanClaudeBinary(newBin, { chunk: 37, overlap: 200 });
ok(edge.alias.fable === 'claude-fable-5-2' && edge.names['claude-fable-5-2']?.name === 'Fable 5.2', '조각 경계에 걸쳐도 같은 결과');

// 2. 🔴 핵심 불변식: 모든 줄의 이름 = 실제(넘기는) 모델의 이름
function invariant(list, tag) {
  const bad = list.filter((m) => !m.actual || m.label !== M.prettyClaude(m.actual));
  ok(list.length > 0 && bad.length === 0, `${tag}: 모든 줄 이름 = 실제 모델 이름 · 덧붙인 말 없음 (${list.map((m) => `${m.label}→${m.actual}`).join(', ')})`);
}
const lo = claudeListFromBinary(so), ln = claudeListFromBinary(sn);
invariant(lo, '2.1.272 꼴'); invariant(ln, '2.1.321 꼴');
ok(lo.find((m) => m.id === 'opus').label === 'Opus 5' && lo.find((m) => m.id === 'haiku').label === 'Haiku 4.5', '옛 CLI 에서 opus·haiku 를 5.5 라고 부르지 않음');
ok(ln.find((m) => m.id === 'fable').label === 'Fable 5.2' && ln.length === 4 && !ln.some((m) => m.id === 'claude-fable-5-1'), '예비 길(실행 파일 읽기): 짧은 이름 네 줄뿐 — 표에 적힌 다른 모델(Fable 5.1)을 창이 줄로 더하지 않음(2026-12-12)');
ok(lo.length === 4 && !lo.some((m) => /4\.8/.test(m.label)), '예비 길: 옛 CLI 도 네 줄뿐(Opus 4.8 같은 줄을 더하지 않음)');
ok(versionOf('claude-opus-5-5').join('.') === '5.5' && versionOf('claude-fable-5').join('.') === '5', '판 번호 읽기');

// 3. 못 읽으면 판 번호를 말하지 않음 — 터미널에 넘기는 이름 그대로(2026-12-12: 창이 이름을 지어내지 않는다)
const fb = claudeFallback([{ id: 'opus', label: 'Opus 5.5' }, { id: 'claude-opus-5', label: 'Opus 5' }, { id: 'fable', label: 'Fable 5.1' }]);
ok(fb.filter((m) => ['opus', 'fable'].includes(m.id)).every((m) => m.label === m.id && m.actual === null), '읽기 실패: 짧은 이름 줄 = 그 이름 그대로(「opus」 · 「fable」) · 손 표에 적힌 판 번호를 쓰지 않음');
ok(fb.find((m) => m.id === 'claude-opus-5').actual === 'claude-opus-5' && fb.find((m) => m.id === 'claude-opus-5').label === 'Opus 5', '읽기 실패: 정확한 이름 줄은 그대로');

// 4. 심 사슬 따라가기(설치 PC 모양: shims\claude.cmd → tools\claude\claude.cmd → tools\claude\2.1.272\claude.exe)
const soul = path.join(tmp, 'soul'); const shims = path.join(soul, '_agent', 'shared', 'shims'); const tdir = path.join(soul, '_agent', 'shared', 'tools', 'claude');
fs.mkdirSync(shims, { recursive: true }); fs.mkdirSync(path.join(tdir, '2.1.272'), { recursive: true });
fs.writeFileSync(path.join(shims, 'claude.cmd'), '@echo off\r\nsetlocal\r\nif exist "%~dp0relay-ensure.cmd" call "%~dp0relay-ensure.cmd"\r\ncall "%~dp0..\\tools\\claude\\claude.cmd" %*\r\nexit /b %errorlevel%\r\n');
fs.writeFileSync(path.join(tdir, 'claude.cmd'), '@echo off\r\n"%~dp02.1.272\\claude.exe" %*\r\n');
fs.copyFileSync(oldBin, path.join(tdir, '2.1.272', 'claude.exe'));
const got = resolveClaudeBinary({ where: () => [path.join(shims, 'claude.cmd')] });
ok(got && path.normalize(got) === path.normalize(path.join(tdir, '2.1.272', 'claude.exe')), `심 → 전달자 → 실행 파일(${got && path.relative(soul, got)})`);
ok(nextFromCmd(path.join(shims, 'claude.cmd')) === path.join(tdir, 'claude.cmd'), '없는 relay-ensure.cmd 는 건너뜀');
ok(resolveClaudeBinary({ where: () => [] }) === null, 'PATH 에 claude 없음 = null');
// npm 판(cli.js)
const npmDir = path.join(tmp, 'npm'); fs.mkdirSync(path.join(npmDir, 'node_modules', '@anthropic-ai', 'claude-code'), { recursive: true });
fs.writeFileSync(path.join(npmDir, 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js'), 'x');
fs.writeFileSync(path.join(npmDir, 'claude.cmd'), '@ECHO off\r\nSET dp0=%~dp0\r\n"%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n');
ok(/cli\.js$/.test(resolveClaudeBinary({ where: () => [path.join(npmDir, 'claude.cmd')] }) || ''), 'npm 판 claude.cmd → cli.js');

// 5. 코덱스: 그 PC 코덱스가 모르는 모델은 빼고, 새 모델은 더함
const cx = path.join(tmp, 'codex'); fs.mkdirSync(cx);
fs.writeFileSync(path.join(cx, 'models_cache.json'), JSON.stringify({ client_version: '0.154.0', models: [
  { slug: 'gpt-6-astra', visibility: 'list', priority: 1 }, { slug: 'gpt-6-sol', visibility: 'list', priority: 2 },
  { slug: 'gpt-6-luna', visibility: 'list', priority: 3 }, { slug: 'gpt-hidden', visibility: 'hide', priority: 4 },
  { slug: 'gpt-7-new', visibility: 'list', priority: 5, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
] }));
const stCodex = [{ id: 'gpt-6.1-sol', label: 'gpt-6.1-sol' }, { id: 'gpt-6-astra', label: 'gpt-6-astra' }, { id: 'gpt-6-sol', label: 'gpt-6-sol' }, { id: 'gpt-6-luna', label: 'gpt-6-luna', efforts: ['low', 'max'] }];
const cl = codexModelsFrom(stCodex, readCodexCache(cx));
ok(!cl.some((m) => m.id === 'gpt-6.1-sol'), '코덱스: 그 PC 가 모르는 gpt-6.1-sol 은 뺌');
ok(cl.some((m) => m.id === 'gpt-7-new' && m.efforts?.join() === 'low,high') && !cl.some((m) => m.id === 'gpt-hidden'), '코덱스: 새 모델(목록 표시)은 더하고 숨김 모델은 뺌');
ok(cl.every((m) => m.actual === m.id && m.label === m.id), '코덱스: 이름 = 넘기는 정확한 이름 그대로');
ok(codexModelsFrom(stCodex, null).length === stCodex.length, '코덱스 목록 파일 없음 = 손 표 그대로');
// 5-1. 순서 · 기본 모델은 코덱스가 주는 목록을 따른다(2026-12-11). 2026-12-12 사용자 규칙: 코덱스가 목록에 보이게 한 모델은 **전부** 보이고 이름 뒤에 말을 붙이지 않는다
//      (12/11 의 "옛 모델은 빼고 앞 세대에 꼬리표"를 대체 — 설명 글로 세대를 판단하던 코드는 없앴다).
{
  const live = M.parseCodexModels({ client_version: '0.175.0', models: [ // 0.175.0 models_cache.json 실측(설명 글 그대로, 일부러 순서를 섞음)
    { slug: 'gpt-6-luna', visibility: 'list', priority: 8, description: 'Fast and affordable model for easier tasks.', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'max' }] },
    { slug: 'gpt-6.1-sol', visibility: 'list', priority: 5, description: 'Previous generation model for coding and everyday work.' },
    { slug: 'gpt-6.2-astra', visibility: 'list', priority: 2, description: 'Our most capable model for complex coding and professional work.' },
    { slug: 'gpt-6-sol', visibility: 'list', priority: 7, description: 'Legacy model for coding and everyday work.' },
    { slug: 'gpt-6.2-sol', visibility: 'list', priority: 1, description: 'Fast, go-to model for coding and everyday work.' },
    { slug: 'gpt-5.6-luna', visibility: 'list', priority: 11, description: 'Legacy fast model for simpler tasks.' },
    { slug: 'gpt-6-astra', visibility: 'list', priority: 6, description: 'Previous generation model for complex coding and professional work.' },
    { slug: 'gpt-6.1-terra', visibility: 'list', priority: 3, description: 'Efficient model that excels at visual understanding.' },
    { slug: 'gpt-reserve', visibility: 'hide', priority: 4, description: 'x' },
  ] });
  // 손 표가 낡았을 때(6.2 를 모름)에도 코덱스의 목록이 이긴다
  const got = codexModelsFrom(stCodex, live);
  ok(got.map((m) => m.label).join(' | ') === 'gpt-6.2-sol | gpt-6.2-astra | gpt-6.1-terra | gpt-6.1-sol | gpt-6-astra | gpt-6-sol | gpt-6-luna | gpt-5.6-luna', `★ 코덱스 목록을 따름: 코덱스가 매긴 순서 · 목록에 보이는 여덟 모델 전부(Legacy 도 빼지 않음) · 이름 그대로 (${got.map((m) => m.label).join(' | ')})`);
  ok(got.every((m) => m.actual === m.id && m.label === m.id) && got.find((m) => m.id === 'gpt-6-luna').efforts.join() === 'low,max' && !got.some((m) => m.id === 'gpt-reserve'), '코덱스 목록을 따름: 이름 = 넘기는 이름 · 사고깊이 = 그 목록 · 숨김 모델 제외');
  ok(typeof M.codexTier === 'undefined', '설명 글로 세대를 판단하는 코드(codexTier)는 없다(2026-12-12)');
  // 설명이 없는 목록(옛 코덱스)도 같다: 그 목록의 모델 전부 · 이름 그대로
  const oldHand = [...stCodex, { id: 'gpt-5.6-sol', label: 'gpt-5.6-sol' }];
  const plain = codexModelsFrom(oldHand, M.parseCodexModels({ models: [{ slug: 'gpt-5.6-sol', visibility: 'list', priority: 1 }, { slug: 'gpt-6-sol', visibility: 'list', priority: 2 }, { slug: 'gpt-6-astra', visibility: 'list', priority: 3 }] }));
  ok(plain.map((m) => m.label).join(' | ') === 'gpt-5.6-sol | gpt-6-sol | gpt-6-astra', '설명이 없는 목록: 그 목록의 모델 전부 · 이름 그대로');
  ok(codexModelsFrom(oldHand, null).map((m) => m.id).join() === oldHand.map((m) => m.id).join(), '목록을 못 얻음: 손 표 그대로(빼지 않는다)');
  // 기본 모델 = 코덱스가 첫째로 꼽은 모델(새 모델이 나오면 기본도 따라간다)
  const cx5 = path.join(tmp, 'codex5'); fs.mkdirSync(cx5);
  fs.writeFileSync(path.join(cx5, 'models_cache.json'), JSON.stringify({ models: live.list }));
  const AG5 = { claude: { models: [{ id: 'opus', label: 'x' }], default: { model: 'opus' } }, codex: { models: stCodex.map((m) => ({ ...m })), default: { model: 'gpt-6.1-sol', effort: 'medium' } } };
  const log5 = [];
  const cat5 = new NoCodexCatalog({ AGENTS: AG5, codexHome: cx5, cacheFile: path.join(tmp, 'scan-5.json'), resolve: () => null, ask: () => null, log: (m) => log5.push(m) });
  ok(cat5.refresh({ force: true }) === true && AG5.codex.default.model === 'gpt-6.2-sol' && AG5.codex.default.effort === 'medium' && log5.some((l) => /codex 기본 모델 gpt-6\.1-sol → gpt-6\.2-sol/.test(l)), '★ 기본 모델: 목록에 남아 있는 옛 기본(6.1-sol) 대신 코덱스가 첫째로 꼽은 모델(6.2-sol) · 사고깊이 기본은 그대로 · 로그');
}

// 6. 붙이기: 실행 파일이 바뀌면(자동 업데이트) 다시 읽고 목록·기본값이 따라감 + normalize·buildCommand 가 정확한 이름을 넘김
const AG = { claude: { models: [{ id: 'opus', label: 'Opus 5.5' }, { id: 'fable', label: 'Fable 5.1' }], default: { model: 'opus' } }, codex: { models: stCodex.map((m) => ({ ...m })), default: { model: 'gpt-6.1-sol' } } };
const live = path.join(tmp, 'live.exe'); fs.copyFileSync(oldBin, live);
let scans = 0;
const cat = new NoCodexCatalog({ AGENTS: AG, ask: noAsk, codexHome: cx, cacheFile: path.join(tmp, 'scan.json'), resolve: () => live, scan: (f) => { scans++; return scanClaudeBinary(f); } });
cat.refresh({ force: true });
ok(AG.claude.models.find((m) => m.id === 'opus').label === 'Opus 5' && scans === 1, '붙이기: 옛 CLI → Opus 5');
ok(AG.codex.default.model === 'gpt-6-astra', '코덱스 기본 모델이 그 PC 에 없으면 목록 첫 모델로');
cat.refresh(); ok(scans === 1, '실행 파일 그대로면 다시 읽지 않음');
fs.copyFileSync(newBin, live); const t = new Date(Date.now() + 5000); fs.utimesSync(live, t, t);
const changed = cat.refresh();
ok(changed && scans === 2 && AG.claude.models.find((m) => m.id === 'fable').label === 'Fable 5.2', '실행 파일이 바뀌면 다시 읽어 Fable 5.2');
const cat2 = new NoCodexCatalog({ AGENTS: { claude: { models: [{ id: 'opus', label: 'x' }], default: { model: 'opus' } }, codex: { models: [], default: { model: '' } } }, ask: noAsk, codexHome: cx, cacheFile: path.join(tmp, 'scan.json'), resolve: () => live, scan: () => { throw new Error('should use cache'); } });
cat2.refresh({ force: true }); ok(cat2.AGENTS.claude.models[0].label === 'Opus 5.5', '저장해 둔 읽기 결과를 다시 씀(데몬 재시작)');

// IRIS 업데이트 도구 방식: 새 판을 새 폴더(2.1.321\claude.exe)에 받고 전달 claude.cmd 만 바꾼다(옛 판 폴더는 남김)
// → 10분을 기다리지 않고 다음 refresh(세션 열 때)에 바로 새 판을 읽어야 한다
fs.mkdirSync(path.join(tdir, '2.1.321'), { recursive: true }); fs.copyFileSync(newBin, path.join(tdir, '2.1.321', 'claude.exe'));
const AG2 = { claude: { models: [{ id: 'fable', label: 'x' }], default: { model: 'fable' } }, codex: { models: [], default: { model: '' } } };
const cat3 = new NoCodexCatalog({ AGENTS: AG2, ask: noAsk, codexHome: cx, cacheFile: path.join(tmp, 'scan3.json'), resolve: () => (M.resolveClaudeChain({ where: () => [path.join(shims, 'claude.cmd')] })) });
cat3.refresh({ force: true });
ok(AG2.claude.models.find((m) => m.id === 'fable').label === 'Fable 5.1', '업데이트 전: 전달자가 2.1.272 → Fable 5.1');
fs.writeFileSync(path.join(tdir, 'claude.cmd'), '@echo off\r\n"%~dp02.1.321\\claude.exe" %*\r\n');
const later = new Date(Date.now() + 9000); fs.utimesSync(path.join(tdir, 'claude.cmd'), later, later);
ok(cat3.refresh() && AG2.claude.models.find((m) => m.id === 'fable').label === 'Fable 5.2', '전달 .cmd 가 바뀌면 바로 새 판(Fable 5.2) — 10분 기다리지 않음');

// 실제 agents.mjs 경로: normalize → buildCommand 가 별칭이 아닌 정확한 이름을 넘김
const A = await import('../daemon/agents.mjs');
const realCat = new NoCodexCatalog({ AGENTS: A.AGENTS, ask: noAsk, codexHome: cx, cacheFile: path.join(tmp, 'scan2.json'), resolve: () => newBin });
A.setModelRefresher(() => realCat.refresh());
const s = A.normalize({ agent: 'claude', model: 'fable', effort: 'high' });
const cmd = A.buildCommand(s, tmp);
ok(s.modelLabel === 'Fable 5.2' && s.modelActual === 'claude-fable-5-2' && cmd.args.join(' ').includes('--model claude-fable-5-2'), `normalize·buildCommand: 「Fable 5.2」 → --model claude-fable-5-2`);
const so5 = A.normalize({ agent: 'claude', model: 'opus', effort: 'high' });
ok(A.buildCommand(so5, tmp).args.includes('--settings'), 'Opus 는 풀어 낸 이름이어도 fast 설정 유지');
ok(!A.buildCommand(s, tmp).args.includes('--settings'), 'Fable 은 fast 아님(9/10 결정: Opus 만)');
const sc = A.normalize({ agent: 'codex', model: 'gpt-6.1-sol', effort: 'high' });
ok(sc.model === 'gpt-6-astra' && A.buildCommand(sc, tmp).args.join(' ').includes('-m gpt-6-astra'), '코덱스: 그 PC 에 없는 모델을 고르면 있는 모델로 바뀌고 이름도 그것');
// 검토3: 5.1 로 시작한 세션이 업데이트(→ fable = 5.2) 뒤 재개되면 쓰던 5.1 그대로 이어 감(몰래 5.2 로 바뀌지 않음).
// 2026-12-12: 목록에는 CLI 가 내놓는 줄만 있으므로(5.1 줄 없음) 지키는 것은 keepResumeModel 이다 — 이름표는 옛 판이 남긴 꼬리를 떼고 「Fable 5.1」.
const rec51 = { agent: 'claude', model: 'fable', modelActual: 'claude-fable-5-1', modelLabel: 'Fable 5.1 (이전)' };
const k51 = A.keepResumeModel(A.normalize({ agent: 'claude', model: A.modelForResume(rec51), effort: 'high' }), rec51);
ok(k51.modelActual === 'claude-fable-5-1' && k51.modelLabel === 'Fable 5.1' && A.buildCommand(k51, tmp).args.join(' ').includes('--model claude-fable-5-1'), '검토3: 재개 = 쓰던 정확한 모델(5.1) 유지 · 이름은 「Fable 5.1」(꼬리 없음)');
ok(A.modelForResume({ agent: 'claude', model: 'fable', modelActual: 'claude-fable-5-2' }) === 'fable', '검토3: 쓰던 모델이 지금 최신이면 그 줄 그대로');
A.setModelRefresher(null);

// 7-0. 코덱스 검토(2026-11-10) 지적 재발 방지
// ① 설치 PC 심에 relay-ensure.cmd 가 실제로 있어도 그 사전 실행 줄이 아니라 인수(%*)를 넘기는 줄을 따라간다
fs.writeFileSync(path.join(shims, 'relay-ensure.cmd'), '@echo off\r\nexit /b 0\r\n');
const viaRelay = M.resolveClaudeChain({ where: () => [path.join(shims, 'claude.cmd')] });
ok(viaRelay.file && /2\.1\.321[\\/]claude\.exe$/.test(viaRelay.file) && !viaRelay.chain.some((c) => /relay-ensure/.test(c)), `검토1: relay-ensure.cmd 가 있어도 실제 전달 줄을 따라감(${viaRelay.file && path.relative(soul, viaRelay.file)})`);
// ② 읽기 중 오류 → 손 표의 판 번호를 남기지 않음
const AG3 = { claude: { models: [{ id: 'opus', label: 'Opus 5.5' }], default: { model: 'opus' } }, codex: { models: [], default: { model: '' } } };
const cat4 = new NoCodexCatalog({ AGENTS: AG3, ask: noAsk, codexHome: cx, cacheFile: path.join(tmp, 'scan4.json'), resolve: () => newBin, scan: () => { const e = new Error('EACCES'); e.code = 'EACCES'; throw e; } });
cat4.refresh({ force: true });
ok(AG3.claude.models.find((m) => m.id === 'opus').label === 'opus' && AG3.claude.models.find((m) => m.id === 'opus').actual === null, '검토2: 읽기 오류면 「opus」(넘기는 이름 그대로 — 손 표의 판 번호를 남기지 않음)');
// ⑤ 같은 별칭이 겹친 구간에서 두 번 세지지 않고, 서로 다른 값이면 추측하지 않음
const amb = fakeBin(path.join(tmp, 'amb.exe'), NEW, { fable: 'claude-fable-5-2' });
fs.appendFileSync(amb, Buffer.from('xx;var b={fable:"claude-fable-5-1"};', 'latin1'));
const sa = scanClaudeBinary(amb, { chunk: 64, overlap: 300 });
ok(!sa.alias.fable && sa.ambiguous.includes('fable') && claudeListFromBinary(sa).find((m) => m.id === 'fable')?.label === 'fable' && claudeListFromBinary(sa).find((m) => m.id === 'fable')?.actual === null, '검토5: 한 별칭에 다른 값 둘 = 모호 → 짐작하지 않고 「fable」 그대로');
const sameTwice = scanClaudeBinary(newBin, { chunk: 40, overlap: 400 });
ok(sameTwice.alias.fable === 'claude-fable-5-2' && !sameTwice.ambiguous.length, '검토5: 겹친 구간 중복은 한 번만');
// ⑥ 코덱스 사고깊이는 그 PC 목록을 따름
const cx2 = path.join(tmp, 'codex2'); fs.mkdirSync(cx2);
fs.writeFileSync(path.join(cx2, 'models_cache.json'), JSON.stringify({ models: [{ slug: 'gpt-6-astra', visibility: 'list', priority: 1, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }] }] }));
ok(codexModelsFrom(stCodex, readCodexCache(cx2)).find((m) => m.id === 'gpt-6-astra').efforts.join() === 'low,medium', '검토6: 아는 모델도 사고깊이 = 그 PC 코덱스 목록');
// ③ 고른 뒤 목록이 바뀌면 실행하지 않음 + 재개는 쓰던 모델 유지
const A0 = await import('../daemon/agents.mjs');
let thrown = null; try { A0.assertExpected({ modelActual: 'claude-fable-5-2' }, 'claude-fable-5-1'); } catch (e) { thrown = e; }
ok(thrown?.code === 'MODEL_CHANGED' && /다시/.test(thrown.message), '검토3: 고른 모델(5.1) ≠ 지금(5.2) → 실행 거절·다시 고르기');
let none = null; try { A0.assertExpected({ modelActual: 'claude-fable-5-2' }, 'claude-fable-5-2'); A0.assertExpected({ modelActual: 'x' }, null); } catch (e) { none = e; }
ok(!none, '검토3: 같거나 기대값이 없으면 통과(옛 화면 호환)');
// 2차 검토 3번: 고를 때 정확한 이름이 보였는데 지금 확인 못 함(읽기 실패) → 거절
let t2 = null; try { A0.assertExpected({ modelActual: null }, 'claude-fable-5-2'); } catch (e) { t2 = e; }
ok(t2?.code === 'MODEL_CHANGED', '2차3: 지금 모델을 확인 못 하면 거절');
// 2차 검토 3번: 쓰던 정확한 모델이 목록에서 사라져도 재개는 그 모델·그 이름 그대로(버전 안 바뀜), buildCommand 재정규화에도 유지
const kept = A0.keepResumeModel({ agent: 'claude', model: 'fable', modelLabel: 'Fable 5.3', modelActual: 'claude-fable-5-3', effort: 'high' }, { agent: 'claude', model: 'fable', modelLabel: 'Fable 5.1', modelActual: 'claude-fable-5-1' });
const kcmd = A0.buildCommand(kept, tmp);
ok(kept.modelActual === 'claude-fable-5-1' && kept.modelLabel === 'Fable 5.1' && kcmd.args.join(' ').includes('--model claude-fable-5-1'), '2차3: 목록에서 사라진 5.1 세션 재개 = 5.1 그대로(이름도)');
// 3차 검토 3번: 코덱스도 목록에서 빠진 모델로 시작한 세션의 재개는 그 모델 그대로(기본 모델로 몰래 바뀌지 않음, 이름도 쓰던 이름)
const ck = A0.keepResumeModel({ agent: 'codex', model: 'gpt-6.1-sol', modelLabel: 'gpt-6.1-sol', modelActual: 'gpt-6.1-sol', effort: 'high' }, { agent: 'codex', model: 'gpt-5.6-sol', modelLabel: 'gpt-5.6-sol (구)', modelActual: 'gpt-5.6-sol' });
ok(ck.modelActual === 'gpt-5.6-sol' && ck.modelLabel === 'gpt-5.6-sol' && A0.buildCommand(ck, tmp).args.join(' ').includes('-m gpt-5.6-sol'), '3차3: 코덱스 재개 = 쓰던 모델 그대로 · 이름은 옛 판이 남긴 꼬리를 떼고 이름만');
ok(A0.keepResumeModel({ agent: 'claude', model: 'opus', modelActual: 'claude-opus-5-5' }, { agent: 'codex', modelActual: 'gpt-5.6-sol' }).modelActual === 'claude-opus-5-5', '3차3: 다른 에이전트 기록은 섞지 않음');
// 2차 검토 5번: 옛 스캐너가 남긴 저장 결과는 믿지 않고 다시 읽음
const cf = path.join(tmp, 'scan-old.json');
const k0 = (() => { const s = fs.statSync(newBin); return `${newBin}|${s.size}|${Math.round(s.mtimeMs)}`; })();
fs.writeFileSync(cf, JSON.stringify({ key: k0, scan: { alias: { fable: 'claude-fable-9-9' }, names: {} } }));
let rescans = 0;
const AG5 = { claude: { models: [{ id: 'fable', label: 'x' }], default: { model: 'fable' } }, codex: { models: [], default: { model: '' } } };
new NoCodexCatalog({ AGENTS: AG5, ask: noAsk, codexHome: cx, cacheFile: cf, resolve: () => newBin, scan: (f) => { rescans++; return scanClaudeBinary(f); } }).refresh({ force: true });
ok(rescans === 1 && AG5.claude.models.find((m) => m.id === 'fable').label === 'Fable 5.2', '2차5: 옛 형식 저장 결과 무시 → 다시 읽음');
// 2차 검토 6번: 명시적인 빈 사고깊이 목록은 손 표로 되살리지 않음
fs.writeFileSync(path.join(cx2, 'models_cache.json'), JSON.stringify({ models: [{ slug: 'gpt-6-luna', visibility: 'list', priority: 1, supported_reasoning_levels: [] }] }));
ok(codexModelsFrom(stCodex, readCodexCache(cx2)).find((m) => m.id === 'gpt-6-luna').efforts.length === 0, '2차6: 빈 목록은 빈 목록 그대로');
// 3차 검토 6번: 빈 목록이면 실행 명령에도 사고깊이를 넣지 않는다(기본값으로 되살리지 않음)
const lunaIdx = A0.AGENTS.codex.models.findIndex((m) => m.id === 'gpt-6-luna');
if (lunaIdx >= 0) {
  const keep = A0.AGENTS.codex.models[lunaIdx];
  A0.AGENTS.codex.models[lunaIdx] = { ...keep, efforts: [] };
  const sl = A0.normalize({ agent: 'codex', model: 'gpt-6-luna', effort: 'high' });
  ok(sl.effort === '' && !A0.buildCommand(sl, tmp).args.join(' ').includes('model_reasoning_effort'), '3차6: 빈 사고깊이 목록 = 깊이 안 넘김');
  A0.AGENTS.codex.models[lunaIdx] = keep;
} else ok(false, '3차6: 시험용 gpt-6-luna 줄이 없음');

// 목록이 새 사고깊이를 제공하면 화면 선택과 세션 실행이 그 값을 그대로 보존한다.
const codexRows = A0.AGENTS.codex.models;
const codexRowsBefore = [...codexRows];
A0.setModelRefresher(() => {});
codexRows.push({ id: 'test-persistent', label: 'test-persistent', efforts: ['low', 'medium', 'high', 'persistent'] });
const sp = A0.normalize({ agent: 'codex', model: 'test-persistent', effort: 'persistent' });
const cp = A0.buildCommand(sp, tmp);
ok(sp.effort === 'persistent' && cp.args.includes('model_reasoning_effort=persistent'), '3차7: 모델 목록의 persistent 선택 = 정규화와 실제 실행 인자에 그대로 전달');
const resumed = A0.buildCommand(sp, tmp, { resumeId: 'test-resume' });
ok(resumed.args.includes('model_reasoning_effort=persistent'), '재개할 때도 persistent 유지');
codexRows.at(-1).efforts.pop();
let blocked = false;
try { A0.buildCommand(sp, tmp); } catch (e) { blocked = e.code === 'EFFORT_CHANGED'; }
ok(blocked, '실행 직전에 persistent가 사라지면 medium으로 실행하지 않고 중단');
const { parseRecord } = await import('../daemon/agents/codex.records.mjs');
const probeTail = {};
parseRecord(probeTail, { type: 'turn_context', timestamp: '2026-01-01T00:00:00Z', payload: { effort: 'medium' } });
ok(probeTail.effort === 'medium' && probeTail.effortAt === Date.UTC(2026, 0, 1), '코덱스가 기록한 강도와 시각을 읽음');
parseRecord(probeTail, { type: 'turn_context', payload: {} });
ok(!probeTail.effort, '다음 응답에 추론 강도가 없으면 이전 값을 지움');
codexRows.splice(0, codexRows.length, ...codexRowsBefore);

// 7. 실제 응답 모델 대조
ok(modelMatches('claude-fable-5-2', 'claude-fable-5-2') === true && modelMatches('claude-fable-5-1', 'claude-fable-5-2') === false, '대조: 같음/다름');
ok(modelMatches('claude-opus-5-5', '<synthetic>') === null && modelMatches(null, 'x') === null, '대조: 모르면 판단 안 함');
ok(modelMatches('claude-opus-5-5', 'claude-opus-5-5[1m]') === true, '대조: [1m] 꼬리는 같은 모델');
// 화면 쪽(main.js)도 같은 규칙을 쓴다 — 글자 확인
const mainJs = fs.readFileSync(path.join(ROOT, 'app', 'main.js'), 'utf8');
const { runInNewContext } = await import('node:vm');
const testModel = { id: 'astra', efforts: ['medium', 'persistent'] };
const pickedEffort = { agent: 'codex', model: 'astra', effort: 'persistent' };
const validatePick = runInNewContext(
  mainJs.slice(mainJs.indexOf('  function effortProblem('), mainJs.indexOf("  $('#setup-apply').onclick")) +
  '\neffortProblem', { AGENTS: { codex: { models: [testModel] } } });
ok(!validatePick(pickedEffort), '화면에서 persistent를 그대로 허용');
testModel.efforts.pop();
ok(validatePick(pickedEffort).includes('persistent'), '화면에서 사라진 강도는 실행 전에 알림');
testModel.efforts.push('future');
ok(!validatePick({ ...pickedEffort, effort: 'future' }), '새로 추가되는 추론 강도도 허용');
const ui = { agent: 'codex', effort: 'persistent', pidAt: 100 };
const warning = {};
const display = runInNewContext(
  mainJs.slice(mainJs.indexOf('  function effortText('), mainJs.indexOf('  const label = (r)')) +
  mainJs.slice(mainJs.indexOf('  const normModel ='), mainJs.indexOf('  function afterTranscript(')) +
  '\n({effortText, checkModel})', { cur: () => ui, $: () => warning });
const recorded = { effort: 'medium', effortAt: 105 };
display.checkModel(recorded);
ok(!warning.hidden && warning.textContent.includes('medium') && display.effortText(ui, recorded).includes('실제 medium'), '선택과 다른 코덱스 기록을 표시하고 경고');
display.checkModel({ ...recorded, effortAt: 99 });
ok(warning.hidden && display.effortText(ui, { ...recorded, effortAt: 99 }).includes('기록 대기'), '재개 전 기록은 현재 강도로 표시하지 않음');
const matching = { ...recorded, effort: 'persistent' };
display.checkModel(matching);
ok(warning.hidden && display.effortText(ui, matching) === '실제 persistent', '일치하면 실제 persistent 표시');
ok(/efforts\.includes\(sel\.effort\[sel\.agent\]\) \? sel\.effort\[sel\.agent\]/.test(mainJs), '화면: 모델 목록에 있는 새 사고깊이 값은 저장값을 그대로 유지');
ok(/function checkModel\(meta\)/.test(mainJs) && /모델 불일치/.test(mainJs) && /id="vh-mwarn"/.test(fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8')), '화면: 불일치 경고 자리·문구 있음');
ok(/afterTranscript\(meta\) \{\s*checkModel\(meta\);/.test(mainJs), '화면: 기록이 올 때마다 대조');

// 9. 🔴 CLI 에게 직접 묻기(2026-12-08 — CLI 2.1.339 가 실행 파일 안의 표를 없애 전부 「(이 PC 최신)」으로 물러난 사고의 영구 시험)
const row = (value, resolvedModel, displayName, description) => ({ value, resolvedModel, displayName, description, supportsEffort: true });
const R_DEF = row('default', 'claude-opus-5-5', 'Default (recommended)', 'Use the default model (currently Opus 5.5) · $4/$20 per Mtok');
const R_OPUS = row('opus', 'claude-opus-5-5', 'Opus', 'Opus 5.5 · Best for everyday, complex tasks · $4/$20 per Mtok');
const R_SONNET = row('sonnet', 'claude-sonnet-5-5', 'Sonnet', 'Sonnet 5.5 · Efficient for routine tasks · $2/$10 per Mtok');
const R_HAIKU = row('haiku', 'claude-haiku-5-5', 'Haiku', 'Haiku 5.5 · Fastest for quick answers · $0.10/$0.50 per Mtok');
// 실측 두 모양(2026-12-08 이 PC): ⓐ 별칭 줄로 옴(2.1.339 · --model fable) ⓑ Fable 이 판을 적은 줄로 옴 + 이전 판 줄(2.1.337 · 2.1.339)
const INIT_A = [R_DEF, R_OPUS, row('fable', 'claude-fable-5-2', 'Fable', 'Fable 5.2 · Most capable for your hardest and longest-running tasks'), R_SONNET, R_HAIKU];
const INIT_B = [R_DEF, R_OPUS, row('claude-fable-5-2[1m]', 'claude-fable-5-2', 'Fable', 'Fable 5.2 · Most capable for your hardest and longest-running tasks'),
  row('claude-fable-5-1[1m]', 'claude-fable-5-1', 'Fable 5.1', 'Fable 5.1 · Most capable for your hardest and longest-running tasks'), R_SONNET, R_HAIKU];
const initOut = (rows, id = 'iris-models') => [
  JSON.stringify({ type: 'system', subtype: 'ui_invalidate', event: 'ui.render' }),
  JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response: { commands: [], models: rows, account: { tokenSource: 'x' } } } }),
].join('\n') + '\n';
const HAND = [{ id: 'opus', label: 'opus' }, { id: 'fable', label: 'fable' }, { id: 'sonnet', label: 'sonnet' }, { id: 'haiku', label: 'haiku' }]; // 예비 목록(2026-12-12 — 판 번호 없음)
const show = (list) => list.map((m) => `${m.id}=${m.label}`).join(', ');
const mkAG = () => ({ claude: { models: HAND.map((m) => ({ ...m })), default: { model: 'opus' } }, codex: { models: [], default: { model: '' } } });
// 9-1. 답 읽기
ok(M.parseClaudeInit(initOut(INIT_A))?.length === 5 && M.parseClaudeInit('') === null && M.parseClaudeInit('not json\n{"type":"result"}\n') === null, '9-1 초기화 답에서 모델 목록을 꺼냄 · 답이 없으면 null');
ok(M.parseClaudeInit(initOut(INIT_A, 'someone-else')) === null && M.parseClaudeInit(initOut([])) === null, '9-1 다른 요청의 답 · 빈 목록은 받지 않음');
const sA = M.claudeListFromInit(INIT_A), sB = M.claudeListFromInit(INIT_B);
ok(show(sA.models) === 'opus=Opus 5.5, fable=Fable 5.2, sonnet=Sonnet 5.5, haiku=Haiku 5.5' && sA.models.every((m) => m.actual === `claude-${m.id}-5-${m.id === 'fable' ? 2 : 5}`), `9-1 짧은 이름 줄: CLI 가 준 네 줄 · CLI 순서 · 모두 CLI 가 적어 준 실제 모델로 (${show(sA.models)})`);
ok(show(sB.models) === 'opus=Opus 5.5, fable=Fable 5.2, claude-fable-5-1=Fable 5.1, sonnet=Sonnet 5.5, haiku=Haiku 5.5', `9-1 판을 적은 줄: Fable = 5.2 · CLI 가 내놓은 지난 판 5.1 은 「Fable 5.1」 이름 그대로 제자리에 (${show(sB.models)})`);
ok(sA.defaultId === 'opus' && sB.defaultId === 'opus' && !sA.models.some((m) => m.id === 'default' || /default/i.test(m.label)), '9-1 기본 줄("Use the default…")은 목록의 줄이 되지 않고 추천 모델만 알려 줌');
// 한 짧은 이름에 서로 다른 답 = 짐작하지 않고 둘 다 정확한 이름으로 · 엉뚱한 값은 버림
const sAmb = M.claudeListFromInit([...INIT_A, row('fable', 'claude-fable-5-1', 'Fable', 'Fable 5.1 · x')]);
ok(!sAmb.models.some((m) => m.id === 'fable') && sAmb.models.some((m) => m.id === 'claude-fable-5-2' && m.label === 'Fable 5.2') && sAmb.models.some((m) => m.id === 'claude-fable-5-1' && m.label === 'Fable 5.1') && sAmb.models.find((m) => m.id === 'opus')?.actual === 'claude-opus-5-5', `9-1 한 짧은 이름에 다른 답 둘 = 둘 다 정확한 이름으로(--model 에 넘길 값이 모호하지 않게) (${show(sAmb.models)})`);
const sBad = M.claudeListFromInit([row('opus', 'gpt-6-sol', 'Opus', 'x'), row('fable', '', 'Fable', 'x'), { value: 'haiku' }, null, row('sonnet', 'claude-sonnet-5-5', 'Sonnet', '이상한 설명')]);
ok(show(sBad.models) === 'sonnet=Sonnet 5.5', '9-1 클로드 이름이 아닌 답은 버림 · 설명이 낯설면 이름은 실제 모델에서 만듦');
// 9-2. CLI 의 답 → 화면 목록(2026-12-12: CLI 가 준 줄 그대로 — 창이 더하지도 빼지도 않는다)
const listVia = (ask, extra = {}) => {
  const AGx = mkAG(), lg = [];
  const c = new NoCodexCatalog({ AGENTS: AGx, codexHome: cx, cacheFile: path.join(tmp, `scan-via-${Math.random().toString(36).slice(2)}.json`), resolve: () => newBin, log: (m) => lg.push(m), ask, ...extra });
  c.refresh({ force: true });
  return { list: AGx.claude.models, source: c.info().claude.source, def: AGx.claude.default.model, log: lg };
};
const vNew = listVia(() => sB, { scan: () => { throw new Error('실행 파일을 읽으면 안 됨'); } });
ok(vNew.source === 'cli' && show(vNew.list) === show(sB.models), `9-2 새 CLI: 화면 목록 = CLI 가 준 다섯 줄 그대로 (${show(vNew.list)})`);
invariant(vNew.list, '9-2 새 CLI');
const vNewA = listVia(() => sA);
ok(vNewA.list.find((m) => m.id === 'fable')?.actual === 'claude-fable-5-2' && vNewA.list.length === 4 && !vNewA.list.some((m) => /^claude-/.test(m.id)), '9-2 짧은 이름 줄 모양: 네 줄뿐 · CLI 가 말하지 않은 지난 판(Opus 5 · Sonnet 5 · Fable 5.1)은 창이 더하지 않음');
// 옛 CLI: 그 CLI 가 답한 그대로(이름 = 그 판의 실제 모델)
const askOld = M.claudeListFromInit([row('opus', 'claude-opus-5', 'Opus', 'Opus 5 · x'), row('sonnet', 'claude-sonnet-5', 'Sonnet', 'Sonnet 5 · x'), row('fable', 'claude-fable-5-1', 'Fable', 'Fable 5.1 · x'), row('haiku', 'claude-haiku-4-5', 'Haiku', 'Haiku 4.5 · x')]);
const vOld = listVia(() => askOld);
ok(show(vOld.list) === 'opus=Opus 5, sonnet=Sonnet 5, fable=Fable 5.1, haiku=Haiku 4.5', `9-2 옛 CLI: 그 CLI 가 답한 순서 · 이름 그대로 (${show(vOld.list)})`);
// CLI 가 답하면 실행 파일 표는 읽지도 섞지도 않는다(표가 다른 말을 해도 CLI 답)
let scansVia = 0;
const vDiff = listVia(() => sA, { resolve: () => oldBin, scan: (f) => { scansVia++; return scanClaudeBinary(f); } });
ok(vDiff.list.find((m) => m.id === 'fable')?.actual === 'claude-fable-5-2' && scansVia === 0, '9-2 CLI 답 ≠ 실행 파일 표 → CLI 답 · 실행 파일은 읽지 않음');
// CLI 가 일부만 내놓음: 그 줄만 보인다(창이 다른 줄을 채워 넣지 않는다)
const vPart = listVia(() => M.claudeListFromInit([R_OPUS, R_SONNET]));
ok(show(vPart.list) === 'opus=Opus 5.5, sonnet=Sonnet 5.5' && vPart.def === 'opus', `9-2 CLI 가 두 모델만 내놓음 = 두 줄만(창이 채워 넣지 않음) (${show(vPart.list)})`);
// 기본 모델 = CLI 가 추천으로 표시한 모델
const vDef = listVia(() => M.claudeListFromInit([row('default', 'claude-sonnet-5-5', 'Default (recommended)', 'x'), R_OPUS, R_SONNET]));
ok(vDef.def === 'sonnet' && vDef.log.some((l) => /claude 기본 모델 opus → sonnet/.test(l)), '9-2 기본 모델 = CLI 가 추천으로 표시한 모델(바뀌면 로그)');
// CLI 답 없음: 실행 파일 표가 있으면 그것(예비 길) · 둘 다 없으면 예비 목록
const vBin = listVia(noAsk);
ok(vBin.source === 'binary' && show(vBin.list) === show(ln), '9-2 CLI 답 없음 + 실행 파일 표 있음 = 예비 길(짧은 이름 네 줄)');
// 9-3. 묻는 명령: 질문(프롬프트) 없이 · 안전 모드 · 기록 안 남김 · 세션에 주는 환경 그대로
let spawned = null;
const fakeSpawn = (out) => (cmd, args, opt) => { spawned = { cmd, args, opt }; return { status: 0, stdout: out, stderr: '' }; };
const viaSpawn = M.askClaudeModels('C:\\x\\claude.exe', { env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:3456' }, spawn: fakeSpawn(initOut(INIT_A)) });
ok(viaSpawn.models.find((m) => m.id === 'fable')?.actual === 'claude-fable-5-2' && spawned.cmd === 'C:\\x\\claude.exe', '9-3 실행 파일을 직접 띄워 답을 읽음');
ok(['-p', '--safe-mode', '--no-session-persistence'].every((a) => spawned.args.includes(a)) && spawned.args.every((a) => a.startsWith('-') || a === 'stream-json'), '9-3 인수: 한 번 실행 · 안전 모드 · 기록 안 남김 · 질문 글 없음');
ok(!spawned.args.includes('--model') && !spawned.args.includes('--dangerously-skip-permissions') && !spawned.args.includes('--resume'), '9-3 인수: 모델 · 권한 · 재개를 건드리지 않음');
const sent = JSON.parse(spawned.opt.input);
ok(spawned.opt.input.endsWith('\n') && spawned.opt.input.trim().split('\n').length === 1 && sent.type === 'control_request' && sent.request.subtype === 'initialize', '9-3 보내는 것 = 초기화 제어 요청 한 줄뿐(대화 글 0 → 모델 호출 0)');
ok(!('ANTHROPIC_BASE_URL' in spawned.opt.env) && spawned.opt.timeout > 0 && spawned.opt.windowsHide === true, '9-3 옛 주소를 제거하고 정해진 시간 동안 숨은 창에서 이름을 읽는다');
M.askClaudeModels('C:\\x\\cli.js', { spawn: fakeSpawn(initOut(INIT_A)) });
ok(/node/i.test(path.basename(spawned.cmd)) && spawned.args[0] === 'C:\\x\\cli.js', '9-3 npm 판(cli.js)은 node 로 띄움');
const throws = (fn) => { try { fn(); return null; } catch (e) { return e; } };
ok(/모델 목록이 없는 답/.test(throws(() => M.askClaudeModels('x.exe', { spawn: fakeSpawn('error: unknown option --safe-mode\n') }))?.message || ''), '9-3 옛 CLI 가 인수를 모르면 = 답 없음(던짐 → 예비 길로)');
ok(/답 없음/.test(throws(() => M.askClaudeModels('x.exe', { timeoutMs: 5, spawn: () => ({ error: Object.assign(new Error('t'), { code: 'ETIMEDOUT' }) }) }))?.message || ''), '9-3 시간 초과 = 답 없음');
// 9-4. 붙이기: 새 CLI 꼴 실행 파일(표 없음 — 12/8 실측: 이름이 한데 붙은 문자열뿐)
const bin339 = path.join(tmp, 'c339.exe');
fs.writeFileSync(bin339, Buffer.from('MZ....claude-haiku-4-5claude-fable-5-2tier_4_20us.anthropic.claude-fable-5-2(claude-fable-5-1|claude-fable-5-2|claude-fable-5)....tail', 'latin1'));
ok(!Object.keys(scanClaudeBinary(bin339).alias).length && !Object.keys(scanClaudeBinary(bin339).names).length, '9-4 새 CLI 꼴 실행 파일: 옛 읽기는 0건(사고 재현)');
let clock = Date.parse('2026-12-08T00:00:00Z'), asks = 0, answer = () => M.claudeListFromInit(INIT_B);
const logs = [];
const AG9 = mkAG(), cf9 = path.join(tmp, 'scan9.json');
const cat9 = new NoCodexCatalog({ AGENTS: AG9, codexHome: cx, cacheFile: cf9, resolve: () => bin339, now: () => clock, log: (m) => logs.push(m), ask: () => { asks++; return answer(); } });
cat9.refresh({ force: true });
ok(asks === 1 && cat9.info().claude.source === 'cli' && show(AG9.claude.models) === show(sB.models), `9-4 🔴 새 CLI 에서도 정확한 이름 (${show(AG9.claude.models)})`);
ok(AG9.claude.models.filter((m) => ['opus', 'sonnet', 'fable', 'haiku'].includes(m.id)).length === 4 && AG9.claude.models.every((m) => m.actual && /\d/.test(m.label) && m.label === M.prettyClaude(m.actual)), '9-4 🔴 모든 줄이 판 번호가 있는 이름 + 넘길 정확한 모델 · 덧붙인 말 없음');
const saved9 = JSON.parse(fs.readFileSync(cf9, 'utf8'));
ok(saved9.source === 'cli' && saved9.ver === M.SCAN_VER && saved9.list.find((m) => m.id === 'fable')?.actual === 'claude-fable-5-2' && saved9.defaultId === 'opus' && logs.some((l) => /CLI 에게 물음/.test(l)), '9-4 읽은 결과(목록 · 추천 모델)를 출처와 함께 저장');
clock += 60_000; cat9.refresh(); ok(asks === 1, '9-4 같은 실행 파일 · 6시간 안 = 다시 묻지 않음');
// 실제 경로: 이 목록으로 세션 명령이 정확한 이름을 넘김
const A9 = await import('../daemon/agents.mjs');
const cat9r = new NoCodexCatalog({ AGENTS: A9.AGENTS, codexHome: cx, cacheFile: path.join(tmp, 'scan9r.json'), resolve: () => bin339, ask: () => M.claudeListFromInit(INIT_B) });
A9.setModelRefresher(() => cat9r.refresh());
const s9 = A9.normalize({ agent: 'claude', model: 'fable', effort: 'high' });
ok(s9.modelLabel === 'Fable 5.2' && s9.modelActual === 'claude-fable-5-2' && A9.buildCommand(s9, tmp).args.join(' ').includes('--model claude-fable-5-2'), '9-4 🔴 새 CLI: 「Fable 5.2」 → --model claude-fable-5-2');
A9.setModelRefresher(null);
// 데몬 재시작: 6시간 안이면 저장한 결과, 지났으면 다시 물음
let asks2 = 0;
const mkCat = (AG, extra = {}) => new NoCodexCatalog({ AGENTS: AG, codexHome: cx, cacheFile: cf9, resolve: () => bin339, now: () => clock, ask: () => { asks2++; return answer(); }, ...extra });
const AGr = mkAG(); mkCat(AGr).refresh({ force: true });
ok(asks2 === 0 && AGr.claude.models.find((m) => m.id === 'fable').label === 'Fable 5.2', '9-4 재시작(6시간 안): 저장한 결과를 씀');
clock += M.REASK_MS + 60_000;
const AGr2 = mkAG(); mkCat(AGr2).refresh({ force: true });
ok(asks2 === 1 && AGr2.claude.models.find((m) => m.id === 'fable').label === 'Fable 5.2', '9-4 재시작(6시간 지남): 저장한 결과를 믿지 않고 다시 물음');
// 🔴 실행 파일은 그대로인데 별칭이 바뀜(새 CLI 는 별칭 표를 밖에서 받는다) → 6시간 뒤 다시 물어 따라감
answer = () => M.claudeListFromInit([R_DEF, R_OPUS, row('fable', 'claude-fable-5-3', 'Fable', 'Fable 5.3 · x'), row('claude-fable-5-2', 'claude-fable-5-2', 'Fable 5.2', 'Fable 5.2 · x'), R_SONNET, R_HAIKU]);
const before = asks; const ch6 = cat9.refresh();
ok(asks === before + 1 && ch6 === true && show(AG9.claude.models).includes('fable=Fable 5.3, claude-fable-5-2=Fable 5.2,'), `9-4 🔴 실행 파일 그대로 + 새 모델이 나옴(Fable 5.3) → 6시간 뒤 따라감 · 지난 판도 이름 그대로 (${show(AG9.claude.models)})`);
// 다시 물었는데 이번만 답이 없음 → 읽어 둔 목록을 지우지 않고 30분 뒤 다시
answer = () => { throw new Error('ETIMEDOUT'); };
clock += M.REASK_MS + 60_000; const keepList = show(AG9.claude.models); const a0 = asks;
ok(cat9.refresh() === false && asks === a0 + 1 && show(AG9.claude.models) === keepList && cat9.info().claude.source === 'cli', '9-4 다시 묻기 실패: 읽어 둔 정확한 이름을 그대로 둠(물러나지 않음)');
clock += 60_000; cat9.refresh(); ok(asks === a0 + 1, '9-4 다시 묻기 실패 뒤 30분 안에는 또 묻지 않음');
answer = () => M.claudeListFromInit(INIT_B); clock += M.RETRY_MS;
ok(cat9.refresh() === true && asks === a0 + 2 && AG9.claude.models.find((m) => m.id === 'fable').label === 'Fable 5.2', '9-4 30분 뒤 다시 물어 따라감');
// 🔴 둘 다 못 얻음: 판 번호 없는 이름 + 빈 결과를 저장하지 않음 + ⚠ 로그 + 30분 뒤 다시 물어 스스로 회복
const AGf = mkAG(), cff = path.join(tmp, 'scan-f.json'), flog = []; let fAsks = 0, fAnswer = () => { throw new Error('exit 1'); };
const catF = new NoCodexCatalog({ AGENTS: AGf, codexHome: cx, cacheFile: cff, resolve: () => bin339, now: () => clock, log: (m) => flog.push(m), ask: () => { fAsks++; return fAnswer(); } });
catF.refresh({ force: true });
ok(show(AGf.claude.models) === 'opus=opus, fable=fable, sonnet=sonnet, haiku=haiku' && AGf.claude.models.every((m) => m.actual === null) && catF.info().claude.source === 'fallback', '9-4 둘 다 못 얻음: 터미널에 넘기는 이름 그대로(「fable」 — 거짓 판도, 덧붙인 말도 없음)');
ok(!fs.existsSync(cff), '9-4 🔴 빈 결과는 저장하지 않음(12/8: 빈 결과가 저장돼 조용히 굳었다)');
ok(flog.some((l) => /⚠/.test(l) && /알아내지 못함/.test(l)) && flog.some((l) => /답하지 않음\(exit 1\)/.test(l)), '9-4 못 얻으면 ⚠ 와 이유를 로그에 남김');
clock += 5 * 60_000; catF.refresh(); ok(fAsks === 1, '9-4 못 얻은 뒤 30분 안에는 다시 묻지 않음(세션을 열 때마다 1초씩 멈추지 않게)');
fAnswer = () => M.claudeListFromInit(INIT_B); clock += M.RETRY_MS;
ok(catF.refresh() === true && fAsks === 2 && AGf.claude.models.find((m) => m.id === 'fable').label === 'Fable 5.2' && fs.existsSync(cff), '9-4 🔴 30분 뒤 다시 물어 스스로 회복(재시작 없이)');
// 빈 결과가 저장된 옛 파일(12/8 이 PC 의 state\model-scan.json 모양)은 믿지 않음
const kOld = (() => { const s = fs.statSync(bin339); return `${bin339}|${s.size}|${Math.round(s.mtimeMs)}`; })();
const cfe = path.join(tmp, 'scan-empty.json'); fs.writeFileSync(cfe, JSON.stringify({ ver: 2, key: kOld, scan: { alias: {}, names: {}, ambiguous: [] } }));
const AGe = mkAG(); let eAsks = 0;
new NoCodexCatalog({ AGENTS: AGe, codexHome: cx, cacheFile: cfe, resolve: () => bin339, ask: () => { eAsks++; return M.claudeListFromInit(INIT_B); } }).refresh({ force: true });
ok(eAsks === 1 && AGe.claude.models.find((m) => m.id === 'fable').label === 'Fable 5.2', '9-4 🔴 옛 판이 저장한 빈 결과는 무시하고 다시 물음(새 판을 켜면 바로 회복)');
// 9-5. 코덱스: 목록 파일이 있는데 못 읽으면 조용히 넘어가지 않음(이름은 넘기는 이름 그대로)
const cx3 = path.join(tmp, 'codex3'); fs.mkdirSync(cx3); fs.writeFileSync(path.join(cx3, 'models_cache.json'), '{"catalog":{"entries":[]}}');
const AGc = { claude: { models: [{ id: 'opus', label: 'x' }], default: { model: 'opus' } }, codex: { models: stCodex.map((m) => ({ ...m })), default: { model: 'gpt-6.1-sol' } } };
const clog = [];
let cAsks = 0, cAnswer = () => null, cClock = Date.parse('2026-12-08T00:00:00Z');
const catC = new NoCodexCatalog({ AGENTS: AGc, codexHome: cx3, cacheFile: path.join(tmp, 'scan-c.json'), resolve: () => null, ask: noAsk, now: () => cClock, log: (m) => clog.push(m), askCodex: () => { cAsks++; return cAnswer(); } });
catC.refresh({ force: true });
ok(cAsks === 1 && clog.some((l) => /⚠ codex/.test(l)) && AGc.codex.models.length === stCodex.length && AGc.codex.models.every((m) => m.actual === m.id) && catC.info().codex.source === 'static', '9-5 코덱스 목록 파일 모양이 바뀜 + 코덱스도 답 없음: ⚠ 로그 + 손 표(이름 = 넘기는 이름)');
cClock += 5 * 60_000; catC.refresh(); ok(cAsks === 1 && clog.filter((l) => /⚠ codex/.test(l)).length === 1, '9-5 30분 안에는 다시 묻지 않음 · 같은 ⚠ 를 되풀이해 적지 않음');
// 예비 길: 코덱스에게 묻기(그 판에 든 목록) — 목록 파일을 못 읽어도 그 PC 코덱스가 아는 모델로 맞춘다
const BUNDLED = JSON.stringify({ models: [
  { slug: 'gpt-6.2-sol', visibility: 'list', priority: 1, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'ultra' }] },
  { slug: 'gpt-6-astra', visibility: 'list', priority: 5 }, { slug: 'gpt-6-luna', visibility: 'list', priority: 7 }, { slug: 'gpt-internal', visibility: 'hide', priority: 9 },
] });
cAnswer = () => M.parseCodexModels(BUNDLED); cClock += M.RETRY_MS;
const chC = catC.refresh();
ok(chC === true && cAsks === 2 && catC.info().codex.source === 'bundled' && AGc.codex.models.map((m) => m.id).join() === 'gpt-6.2-sol,gpt-6-astra,gpt-6-luna', `9-5 🔴 30분 뒤 코덱스에게 물어 회복: 모르는 모델(6.1-sol · 6-sol)은 빼고 새 모델(6.2-sol)은 코덱스가 매긴 자리(맨 앞)에 (${AGc.codex.models.map((m) => m.id).join()})`);
ok(AGc.codex.models.every((m) => m.actual === m.id) && AGc.codex.models.find((m) => m.id === 'gpt-6.2-sol').efforts.join() === 'low,ultra' && !AGc.codex.models.some((m) => m.id === 'gpt-internal') && clog.some((l) => /코덱스에게 물음/.test(l)), '9-5 코덱스에게 물은 목록: 이름 = 넘기는 이름 · 사고깊이 · 숨김 모델 제외 · 로그');
// 목록 파일이 다시 읽히면 파일이 먼저(계정에 맞게 걸러진 목록)
fs.writeFileSync(path.join(cx3, 'models_cache.json'), JSON.stringify({ models: [{ slug: 'gpt-6-astra', visibility: 'list', priority: 1 }] }));
const tc = new Date(Date.now() + 7000); fs.utimesSync(path.join(cx3, 'models_cache.json'), tc, tc);
ok(catC.refresh() === true && cAsks === 2 && catC.info().codex.source === 'cache' && AGc.codex.models.map((m) => m.id).join() === 'gpt-6-astra', '9-5 목록 파일이 다시 읽히면 파일이 먼저(코덱스에게 묻지 않음)');
cClock += M.RETRY_MS * 3; catC.refresh(); ok(cAsks === 2, '9-5 파일에서 읽고 있으면 주기적으로 묻지 않음');
// 목록 파일이 아예 없는 PC(코덱스를 아직 안 켬)도 같은 길
const cx4 = path.join(tmp, 'codex4'); fs.mkdirSync(cx4);
const AGn = { claude: { models: [{ id: 'opus', label: 'x' }], default: { model: 'opus' } }, codex: { models: stCodex.map((m) => ({ ...m })), default: { model: 'gpt-6.1-sol' } } };
const catN = new NoCodexCatalog({ AGENTS: AGn, codexHome: cx4, cacheFile: path.join(tmp, 'scan-n.json'), resolve: () => null, ask: noAsk, askCodex: () => M.parseCodexModels(BUNDLED) });
catN.refresh({ force: true });
ok(catN.info().codex.source === 'bundled' && AGn.codex.default.model === 'gpt-6.2-sol' && !AGn.codex.models.some((m) => m.id === 'gpt-6.1-sol'), '9-5 목록 파일 없음: 코덱스에게 물어 맞춤(기본 모델 = 그 목록의 첫 모델)');
// 묻는 명령: 네트워크 없는 내장 목록(--bundled) · 세션과 같은 길(PATH) · 실패는 조용히 null
let cSp = null;
const viaC = M.askCodexModels({ env: { X: '1' }, spawn: (cmd, args, opt) => { cSp = { cmd, args, opt }; return { status: 0, stdout: BUNDLED }; } });
ok(viaC?.list.length === 3 && cSp.args.join(' ').endsWith('codex debug models --bundled') === (process.platform === 'win32') && cSp.args.includes('--bundled') && cSp.opt.env.X === '1' && cSp.opt.timeout > 0, '9-5 묻는 명령 = codex debug models --bundled(네트워크 0) · 환경 그대로 · 시간 제한');
ok(M.askCodexModels({ spawn: () => ({ status: 1, stdout: '' }) }) === null && M.askCodexModels({ spawn: () => ({ status: 0, stdout: 'error: unrecognized subcommand' }) }) === null && M.askCodexModels({ spawn: () => { throw new Error('ENOENT'); } }) === null && M.parseCodexModels('{"models":[]}') === null, '9-5 코덱스가 답하지 않음(옛 판 · 없음 · 빈 목록) = null(손 표로)');

// 8. 이 PC 실제 CLI(있으면) — 🔴 새 CLI 판을 넣을 때의 대조 시험: 실제로 한 번 물어(모델 호출 0 · 약 1초) 별칭 네 줄 모두 정확한 이름이 나와야 한다.
//    (12/8 사고는 이 절이 실행 파일 읽기만 보아, 새 판에서 0건이 되는 것을 CLI 가 올라온 뒤에야 알 수 있었다.) 건너뛰기 = IRIS_VERIFY_NO_CLI=1
const real = resolveClaudeBinary();
if (!real) console.log('SKIP 이 PC 에 claude 없음');
else if (process.env.IRIS_VERIFY_NO_CLI === '1') console.log('SKIP 이 PC 실제 CLI(IRIS_VERIFY_NO_CLI=1)');
else {
  const AGl = mkAG(), rlog = [];
  const catL = new NoCodexCatalog({ AGENTS: AGl, codexHome: cx, cacheFile: path.join(tmp, 'scan-real.json'), log: (m) => rlog.push(m) });
  catL.refresh({ force: true });
  const al = AGl.claude.models.filter((m) => ['opus', 'sonnet', 'fable', 'haiku'].includes(m.id));
  ok(al.length === 4 && al.every((m) => m.actual && /^claude-/.test(m.actual) && /\d/.test(m.label)), `이 PC 실제 CLI(${path.basename(real)} · ${catL.info().claude.source}): 별칭 네 줄 모두 정확한 이름 (${show(AGl.claude.models)})`);
  ok(AGl.claude.models.every((m) => m.actual && M.prettyClaude(m.actual) === m.label), '이 PC 실제 CLI: 모든 줄 이름 = 넘기는 모델의 이름 그대로(덧붙인 말 없음)');
  if (!al.every((m) => m.actual)) console.log(rlog.join('\n'));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
