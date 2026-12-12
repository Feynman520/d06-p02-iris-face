// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 모델 표(daemon/agents.mjs) 무접촉 검사 — 2026-09-23 새 모델(Claude Opus 5.5 · Codex GPT-6 Sol/Luna) 반영.
//   2026-12-12(모델 선택 목록의 세 규칙): 손 표는 **예비 목록**이다 — 그 PC 의 CLI 에게서 목록을 얻지 못했을 때만 보인다.
//   실제 목록(CLI 가 내놓는 모델 전부 · 이름 그대로 · 새 모델은 저절로)의 검사는 verify:model-list 가 한다.
//   1) 클로드 예비 목록: 터미널에 넘기는 짧은 이름 넷(opus · fable · sonnet · haiku) — 판 번호도 지난 판 줄도 손으로 적지 않는다
//      (컨텍스트 창 추정: Haiku 5.5 · Opus = 1M, Haiku 4.x 만 200k)
//   2) 코덱스 예비 목록: 코덱스 0.175.0 이 내놓는 여덟 모델 · 코덱스 순서 · 이름 그대로(지난 세대도 빼지 않는다)
//   3) normalize(): 기본값·모르는 모델·그 모델이 못 쓰는 사고깊이의 한 단계 아래 조정(luna: ultra → max; sol·astra 는 ultra 지원)
//   4) buildCommand(): fast 설정은 Opus 계열에만(쓰던 claude-opus-5 로 재개해도), 코덱스는 service_tier=fast
//   5) 화면 기본값(app/main.js)·제목 생성 모델(daemon/titler.mjs)이 표와 어긋나지 않는다
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.IRIS_FACE_STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-models-'));
const { AGENTS, normalize, buildCommand, isFastModel } = await import('../daemon/agents.mjs');

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}`); } };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ids = (a) => AGENTS[a].models.map(m => m.id);
const label = (a, id) => AGENTS[a].models.find(m => m.id === id)?.label;

// 1) 클로드 표
// 🔴 2026-12-12 사용자 규칙(모델 선택 목록의 세 규칙): 여기서 보는 것은 **예비 목록**(그 PC 의 CLI 에게서 목록을 얻지 못했을 때만 보이는 손 표)이다.
//   실제 목록(= CLI 가 내놓는 모델 전부 · 이름 그대로 · 새 모델은 저절로)의 검사 = verify:model-list.
//   예비 목록에는 판 번호도, 이름 뒤에 붙는 말도, CLI 가 내놓지 않는 지난 판 줄도 없다.
ok(ids('claude').join(',') === 'opus,fable,sonnet,haiku', `claude 예비 목록: 터미널에 넘기는 짧은 이름 넷(${ids('claude').join(',')})`);
ok(AGENTS.claude.models.every(m => m.label === m.id), 'claude 예비 목록: 이름표 = 넘기는 이름 그대로(판 번호를 손으로 적지 않는다)');
ok(!ids('claude').some(id => /^claude-/.test(id)), 'claude 예비 목록: CLI 가 내놓지 않는 지난 판 줄(claude-opus-5 · claude-sonnet-5) 없음');
ok(ids('claude')[0] === 'opus' && AGENTS.claude.default.model === 'opus' && AGENTS.claude.default.effort === 'high', 'claude: 기본 opus·high 유지');

// 2) 코덱스 표
ok(ids('codex').join(',') === 'gpt-6.2-sol,gpt-6.2-astra,gpt-6.1-terra,gpt-6.1-sol,gpt-6-astra,gpt-6-sol,gpt-6-luna,gpt-5.6-luna', 'codex 예비 목록: 코덱스 0.175.0 이 내놓는 여덟 모델 · 코덱스 순서(2026-12-12 실측)');
ok(AGENTS.codex.models.every(m => m.label === m.id) && !AGENTS.codex.models.some(m => /\(/.test(m.label)), 'codex 예비 목록: 이름표 = 넘기는 이름 그대로 · 이름 뒤에 붙는 말 없음');
ok(ids('codex').includes('gpt-6-sol') && ids('codex').includes('gpt-5.6-luna'), 'codex 예비 목록: 코덱스가 내놓는 모델은 지난 세대도 빼지 않는다(gpt-6-sol · gpt-5.6-luna)');
ok(!ids('codex').includes('gpt-5.5'), 'codex: gpt-5.5(10/14 은퇴) 없음');
ok(AGENTS.codex.default.model === 'gpt-6.2-sol' && AGENTS.codex.default.effort === 'medium', 'codex: 기본 gpt-6.2-sol·medium');
const cm = (id) => AGENTS.codex.models.find(m => m.id === id);
ok(['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol'].every(id => !cm(id).efforts) && ['gpt-6-luna', 'gpt-5.6-luna'].every(id => cm(id).efforts?.join() === 'low,medium,high,xhigh,max'), 'codex: sol·astra·terra 는 ultra 까지, luna 계열은 max 까지(0.175.0 메타데이터 실측)');

// 3) normalize
let n = normalize({ agent: 'codex' });
ok(n.model === 'gpt-6.2-sol' && n.effort === 'medium', 'normalize: 코덱스 빈 선택 → gpt-6.2-sol·medium');
n = normalize({ agent: 'codex', model: 'gpt-5.5', effort: 'high' });
ok(n.model === 'gpt-6.2-sol', 'normalize: 모르는 모델(gpt-5.5) → 기본 gpt-6.2-sol');
n = normalize({ agent: 'codex', model: 'gpt-6.1-sol', effort: 'high' });
ok(n.model === 'gpt-6.1-sol' && n.modelLabel === 'gpt-6.1-sol', 'normalize: 저장된 선택(gpt-6.1-sol) 그대로 유효 · 이름 그대로');
n = normalize({ agent: 'codex', model: 'gpt-6.1-terra', effort: 'ultra' });
ok(n.model === 'gpt-6.1-terra' && n.effort === 'ultra', 'normalize: gpt-6.1-terra 는 ultra 그대로');
n = normalize({ agent: 'codex', model: 'gpt-6-luna', effort: 'ultra' });
ok(n.effort === 'max', 'normalize: gpt-6-luna 에 ultra → max 로 한 단계 조정');
n = normalize({ agent: 'codex', model: 'gpt-6.2-sol', effort: 'ultra' });
ok(n.effort === 'ultra', 'normalize: gpt-6.2-sol 은 ultra 그대로');
n = normalize({ agent: 'codex', model: 'gpt-6.2-astra', effort: 'ultra' });
ok(n.effort === 'ultra', 'normalize: gpt-6.2-astra 는 ultra 그대로');
n = normalize({ agent: 'codex', model: 'gpt-5.6-terra', effort: 'medium' });
ok(n.model === 'gpt-6.2-sol' && n.modelLabel === 'gpt-6.2-sol', 'normalize: 코덱스가 내놓지 않는 모델(5.6-terra)을 골라 둔 값 → 기본 모델로');
n = normalize({ agent: 'codex', model: 'gpt-6-sol', effort: 'medium' });
ok(n.model === 'gpt-6-sol' && n.modelLabel === 'gpt-6-sol', 'normalize: 코덱스가 내놓는 지난 세대(gpt-6-sol)는 고를 수 있다 · 이름 그대로');
n = normalize({ agent: 'codex', model: 'gpt-5.6-luna', effort: 'ultra' });
ok(n.model === 'gpt-5.6-luna' && n.effort === 'max', 'normalize: gpt-5.6-luna 도 고를 수 있다(ultra → max)');
n = normalize({ agent: 'claude', model: 'claude-opus-5', effort: 'high' });
ok(n.model === 'opus', 'normalize: CLI 가 내놓지 않는 모델(claude-opus-5)을 새 대화용으로 골라 둔 값 → 기본 모델로');
n = normalize({ agent: 'claude', model: 'opus', effort: 'high' });
ok(n.modelLabel === 'opus' && n.modelActual === null, 'normalize: 예비 목록으로 서 있을 때 opus → 이름 「opus」 그대로 · 정확한 이름은 모름(지어내지 않는다)');
n = normalize({ agent: 'claude', model: 'opus', effort: 'max', keepActual: true, modelActual: 'claude-sonnet-5', modelLabel: 'Sonnet 5' });
ok(n.modelActual === 'claude-sonnet-5' && n.effort === 'max' && n.modelLabel === 'Sonnet 5', 'normalize: 목록에 없는 모델로 열어 둔 대화의 재개(keepActual) = 쓰던 모델 · 이름 그대로');

// 4) buildCommand
const cwd = process.cwd();
const has = (cmd, s) => cmd.args.includes(s);
ok(has(buildCommand({ agent: 'claude', model: 'opus', effort: 'high' }, cwd), '--settings'), 'buildCommand: opus 에 fast 설정');
ok(has(buildCommand({ agent: 'claude', model: 'opus', effort: 'high', keepActual: true, modelActual: 'claude-opus-5', modelLabel: 'Opus 5' }, cwd), '--settings'), 'buildCommand: 쓰던 claude-opus-5 로 재개해도 fast 설정');
ok(!has(buildCommand({ agent: 'claude', model: 'sonnet', effort: 'low' }, cwd), '--settings'), 'buildCommand: sonnet 은 fast 설정 없음');
ok(!has(buildCommand({ agent: 'claude', model: 'sonnet', effort: 'low', keepActual: true, modelActual: 'claude-sonnet-5', modelLabel: 'Sonnet 5' }, cwd), '--settings'), 'buildCommand: 쓰던 claude-sonnet-5 로 재개해도 fast 설정 없음');
ok(isFastModel('claude', 'claude-opus-5') && isFastModel('claude', 'opus') && !isFastModel('claude', 'fable') && !isFastModel('claude', 'sonnet'), 'isFastModel: opus·claude-opus-5 만(Sonnet 5.5 는 CLI 카탈로그에 fast_mode 없음)');
const cx = buildCommand({ agent: 'codex', model: 'gpt-6-luna', effort: 'low' }, cwd);
ok(/^codex -m gpt-6-luna -c model_reasoning_effort=low -c service_tier=fast /.test(cx.cmdline), 'buildCommand: codex -m gpt-6-luna … service_tier=fast');
ok(fs.existsSync(path.join(process.env.IRIS_FACE_STATE, 'fast-mode.json')), 'fast-mode.json 은 IRIS_FACE_STATE 에만 생김(실 state 무접촉)');

// 5) 화면·제목 생성기 기본값
const mainJs = fs.readFileSync(path.join(ROOT, 'app', 'main.js'), 'utf8');
ok(new RegExp(`codex:\\s*'${AGENTS.codex.default.model.replace(/\./g, '\\.')}'`).test(mainJs) && !/gpt-5\.6-terra/.test(mainJs), `app/main.js: 저장값 없을 때 코덱스 기본 = 표의 기본(${AGENTS.codex.default.model})`);
ok(/<option value="\$\{esc\(m\.id\)\}"\$\{m\.disabled \? ' disabled/.test(mainJs) && /usable\(a\.models\.find/.test(mainJs), 'app/main.js: 고를 수 없는 모델(disabled)은 이름만 보이고 고르지 못함 · 골라져 있으면 기본 모델로(2026-12-11)');
const { TranscriptTail } = await import('../daemon/transcript.mjs');
const win = (model) => Object.assign(Object.create(TranscriptTail.prototype), { agent: 'claude', model, window: null }).contextWindow();
ok(win('claude-haiku-5-5') === 1000000 && win('claude-haiku-4-5-20251001') === 200000 && win('claude-opus-5-5') === 1000000, 'transcript: 컨텍스트 창 = Haiku 5.5·Opus 1M, Haiku 4.5 200k');
const titler = fs.readFileSync(path.join(ROOT, 'daemon', 'titler.mjs'), 'utf8');
ok(/CODEX_TITLE_MODEL = 'gpt-6-luna'/.test(titler), 'daemon/titler.mjs: 제목 생성 = gpt-6-luna');

fs.rmSync(process.env.IRIS_FACE_STATE, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
