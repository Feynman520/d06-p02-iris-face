// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// verify:model-list — 🔴 모델 선택 목록의 세 규칙(2026-12-12 사용자 지정) 영구 시험.
//   ① 그 PC 의 CLI 가 고를 수 있다고 내놓는 모델을 전부 보인다(창이 빼지도 더하지도 않는다).
//   ② 이름은 그대로 — 창이 이름 뒤에 어떤 말도 덧붙이지 않는다.
//   ③ CLI 가 새 모델을 내놓으면 코드를 고치지 않아도 목록에 나타난다.
// 1~4절은 가짜 답(실제로 받은 답의 모양 그대로)으로 본다 — 실제 CLI · 데몬 · 네트워크 접촉 0.
// 5절만 이 PC 의 실제 CLI 와 견준다(클로드 = 한 번 물음, 모델 호출 0 · 코덱스 = 목록 파일 읽기만). 건너뛰기 = IRIS_VERIFY_NO_CLI=1
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from '../daemon/models.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-mlist-'));
process.env.IRIS_FACE_STATE = path.join(tmp, 'state'); // agents.mjs 가 만드는 파일을 실 state 가 아닌 곳에
const need = (name) => { const f = M[name]; if (typeof f !== 'function') { ok(false, `daemon/models.mjs 에 ${name}() 가 없음`); return null; } return f; };
const show = (list) => (list || []).map((m) => `${m.id}=${m.label}→${m.actual}`).join(' | ');
// 창이 이름 뒤에 덧붙이던 말(다시 생기면 안 되는 것). 글자를 쪼개 적는다 — 이 파일도 아래 3절의 글자 찾기에 걸리지 않게.
const TAGS = ['이전', '구', '옛날', '이 PC 최신'];
const TAG_RE = new RegExp(`\\((?:${TAGS.join('|')})\\)`);
const noTag = (list) => (list || []).every((m) => typeof m.label === 'string' && m.label.length > 0 && !TAG_RE.test(m.label));

// ───────── 1. 클로드: CLI 가 준 줄 그대로 ─────────
const row = (value, resolvedModel, displayName, description) => ({ value, resolvedModel, displayName, description, supportsEffort: true });
// 2026-12-12 이 PC 의 클로드코드 2.1.346 이 실제로 준 다섯 줄(모양 그대로 — Fable 줄의 고르는 값에 [1m] 이 붙어 온다)
const TODAY = [
  row('default', 'claude-opus-5-5', 'Default (recommended)', 'Use the default model (currently Opus 5.5) · $4/$20 per Mtok'),
  row('opus', 'claude-opus-5-5', 'Opus', 'Opus 5.5 · Best for everyday, complex tasks · $4/$20 per Mtok'),
  row('fable[1m]', 'claude-fable-5-2', 'Fable', 'Fable 5.2 · Most capable for your hardest and longest-running tasks'),
  row('sonnet', 'claude-sonnet-5-5', 'Sonnet', 'Sonnet 5.5 · Efficient for routine tasks · $2/$10 per Mtok'),
  row('haiku', 'claude-haiku-5-5', 'Haiku', 'Haiku 5.5 · Fastest for quick answers · $0.10/$0.50 per Mtok'),
];
const fromInit = need('claudeListFromInit');
if (fromInit) {
  const t = fromInit(TODAY);
  ok(show(t.models) === 'opus=Opus 5.5→claude-opus-5-5 | fable=Fable 5.2→claude-fable-5-2 | sonnet=Sonnet 5.5→claude-sonnet-5-5 | haiku=Haiku 5.5→claude-haiku-5-5',
    `1-1 🔴 오늘 받은 답(2.1.346 · fable[1m] 꼴): CLI 가 준 순서 그대로 네 줄 · 같은 모델의 두 줄(기본 · Opus)은 한 줄 (${show(t.models)})`);
  ok(t.defaultId === 'opus', '1-1 처음 쓰는 사람의 기본 모델 = CLI 가 추천으로 표시한 모델');
  ok(noTag(t.models), '1-1 이름 뒤에 덧붙인 말 없음');
  // ③ 세상에 없는 이름의 새 모델 — 창이 이름을 미리 몰라도 나타난다
  const withNew = fromInit([TODAY[0], row('nova', 'claude-nova-6', 'Nova', 'Nova 6 · A brand new family'), ...TODAY.slice(1)]);
  ok(show(withNew.models).startsWith('opus=Opus 5.5→claude-opus-5-5 | nova=Nova 6→claude-nova-6 | fable='), `1-2 🔴 처음 보는 모델(claude-nova-6)도 CLI 가 준 자리에 그대로 (${show(withNew.models)})`);
  ok(withNew.models.length === 5, '1-2 새 모델이 더해져도 다른 줄은 그대로(다섯 줄)');
  // 판을 적은 줄(2.1.337 · 2.1.339 가 주던 모양): 이름만 — 덧붙인 말 없음
  const full = fromInit([TODAY[0], TODAY[1], row('claude-fable-5-2[1m]', 'claude-fable-5-2', 'Fable', 'Fable 5.2 · x'), row('claude-fable-5-1[1m]', 'claude-fable-5-1', 'Fable 5.1', 'Fable 5.1 · x'), TODAY[3], TODAY[4]]);
  ok(show(full.models) === 'opus=Opus 5.5→claude-opus-5-5 | fable=Fable 5.2→claude-fable-5-2 | claude-fable-5-1=Fable 5.1→claude-fable-5-1 | sonnet=Sonnet 5.5→claude-sonnet-5-5 | haiku=Haiku 5.5→claude-haiku-5-5',
    `1-3 CLI 가 지난 판(Fable 5.1)을 내놓으면 그 줄도 보인다 — 이름은 「Fable 5.1」 그대로 (${show(full.models)})`);
  ok(noTag(full.models), '1-3 지난 판 줄에도 덧붙인 말 없음');
  // 이름 = 실제 모델(2026-11-10 규칙): CLI 가 적은 글이 그 모델의 이름이 아니면 쓰지 않고 실제 모델 이름에서 만든다
  const odd = fromInit([row('opus', 'claude-opus-5', 'Opus', 'Opus 5.5 · 설명과 실제가 다름'), row('sonnet', 'claude-sonnet-5-5', 'Sonnet', '이상한 설명'), row('haiku', 'claude-haiku-5-5', 'Haiku')]);
  ok(show(odd.models) === 'opus=Opus 5→claude-opus-5 | sonnet=Sonnet 5.5→claude-sonnet-5-5 | haiku=Haiku 5.5→claude-haiku-5-5', `1-4 이름은 실제로 넘기는 모델과 맞을 때만 CLI 의 글을 쓴다(아니면 실제 모델 이름에서) (${show(odd.models)})`);
  // 한 짧은 이름을 두 모델이 함께 쓰면 짐작하지 않는다 — 둘 다 정확한 이름으로
  const amb = fromInit([row('fable', 'claude-fable-5-2', 'Fable', 'Fable 5.2 · x'), row('fable', 'claude-fable-5-1', 'Fable', 'Fable 5.1 · x')]);
  ok(show(amb.models) === 'claude-fable-5-2=Fable 5.2→claude-fable-5-2 | claude-fable-5-1=Fable 5.1→claude-fable-5-1', `1-5 한 짧은 이름에 다른 모델 둘 = 짐작하지 않고 둘 다 정확한 이름으로 (${show(amb.models)})`);
  // 클로드 이름이 아닌 답 · 빈 줄은 버린다
  const bad = fromInit([row('opus', 'gpt-6-sol', 'Opus', 'x'), row('fable', '', 'Fable', 'x'), { value: 'haiku' }, null, TODAY[3]]);
  ok(show(bad.models) === 'sonnet=Sonnet 5.5→claude-sonnet-5-5' && fromInit([]).models.length === 0 && fromInit(null).models.length === 0, '1-6 클로드 모델이 아닌 답 · 빈 줄은 버림 · 빈 목록 = 빈 결과');
  // 기본 줄만 있고 같은 모델의 다른 줄이 없으면 그 모델도 한 줄로 나온다
  const onlyDef = fromInit([row('default', 'claude-opus-6', 'Default (recommended)', 'Use the default model (currently Opus 6)'), TODAY[3]]);
  ok(show(onlyDef.models) === 'claude-opus-6=Opus 6→claude-opus-6 | sonnet=Sonnet 5.5→claude-sonnet-5-5' && onlyDef.defaultId === 'claude-opus-6', `1-7 기본 줄만 있는 모델도 빠지지 않는다 (${show(onlyDef.models)})`);
}
// CLI 가 답하지 않을 때: 창이 지어낸 이름이 아니라 터미널에 실제로 넘기는 이름 그대로
const fallback = need('claudeFallback');
if (fallback) {
  const fb = fallback([{ id: 'opus', label: 'opus' }, { id: 'fable', label: 'fable' }]);
  ok(show(fb) === 'opus=opus→null | fable=fable→null' && noTag(fb), `1-8 CLI 가 답하지 않으면 = 실제로 넘기는 이름 그대로(${show(fb)}) · 덧붙인 말 없음`);
}

// ───────── 2. 코덱스: 코덱스가 「목록에 보임」으로 표시한 모델 전부 ─────────
// 0.175.0 models_cache.json 실측(2026-12-12 — 설명 글 그대로, 일부러 순서를 섞음)
const CODEX_LIVE = { client_version: '0.175.0', models: [
  { slug: 'gpt-6-luna', visibility: 'list', priority: 8, description: 'Fast and affordable model for easier tasks.', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'max' }] },
  { slug: 'gpt-6.1-sol', visibility: 'list', priority: 5, description: 'Previous generation model for coding and everyday work.' },
  { slug: 'gpt-6.2-astra', visibility: 'list', priority: 2, description: 'Previous generation model for complex coding and professional work.' },
  { slug: 'gpt-6-sol', visibility: 'list', priority: 7, description: 'Legacy model for coding and everyday work.' },
  { slug: 'gpt-6.2-sol', visibility: 'list', priority: 1, description: 'Fast, go-to model for coding and everyday work.' },
  { slug: 'gpt-5.6-luna', visibility: 'list', priority: 11, description: 'Legacy fast model for simpler tasks.' },
  { slug: 'gpt-6-astra', visibility: 'list', priority: 6, description: 'Previous generation model for complex coding and professional work.' },
  { slug: 'gpt-6.1-terra', visibility: 'list', priority: 3, description: 'Efficient model that excels at visual understanding.' },
  { slug: 'gpt-reserve', visibility: 'hide', priority: 4, description: 'x' }, { slug: 'codex-auto-review', visibility: 'hide', priority: 12, description: 'x' },
] };
const HAND_CODEX = [{ id: 'gpt-6.2-sol', label: 'gpt-6.2-sol' }, { id: 'gpt-6-luna', label: 'gpt-6-luna', efforts: ['low', 'max'] }];
const live = M.parseCodexModels(CODEX_LIVE);
const cl = M.codexModelsFrom(HAND_CODEX, live);
ok(cl.map((m) => m.label).join(' | ') === 'gpt-6.2-sol | gpt-6.2-astra | gpt-6.1-terra | gpt-6.1-sol | gpt-6-astra | gpt-6-sol | gpt-6-luna | gpt-5.6-luna',
  `2-1 🔴 코덱스가 목록에 보이게 한 여덟 모델 전부 · 코덱스가 매긴 순서 · 이름 그대로 (${cl.map((m) => m.label).join(' | ')})`);
ok(cl.every((m) => m.id === m.label && m.actual === m.id) && noTag(cl) && !cl.some((m) => /reserve|review/.test(m.id)), '2-1 이름 = 넘기는 이름 · 덧붙인 말 없음 · 코덱스가 숨긴 내부용 모델은 넣지 않음');
const withNewC = M.codexModelsFrom(HAND_CODEX, M.parseCodexModels({ models: [{ slug: 'gpt-7-x', visibility: 'list', priority: 0, description: 'Our newest model.', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'ultra' }] }, ...CODEX_LIVE.models] }));
ok(withNewC[0].id === 'gpt-7-x' && withNewC[0].label === 'gpt-7-x' && withNewC[0].efforts.join() === 'low,ultra' && withNewC.length === 9, `2-2 🔴 처음 보는 모델(gpt-7-x)도 코덱스가 준 자리(맨 앞)에 그대로 · 사고깊이도 그 목록의 값 (${withNewC.map((m) => m.id).join()})`);
const noCache = M.codexModelsFrom([...HAND_CODEX, { id: 'gpt-old', label: 'gpt-old' }], null);
ok(noCache.map((m) => m.id).join() === 'gpt-6.2-sol,gpt-6-luna,gpt-old' && noCache.every((m) => m.actual === m.id), '2-3 목록을 못 얻었을 때 = 예비 목록 그대로(빼지 않는다)');
ok(typeof M.codexTier === 'undefined', '2-4 「이 모델은 옛것」이라고 판단하는 코드(codexTier)가 없음');

// 2-5. 코덱스 판이 바뀌면 창이 코덱스에게 목록을 한 번 새로 받아 오게 한다(2026-12-12 — 새 판을 깔아도 코덱스 대화를 한 번 열기 전에는 새 모델이 안 보이던 빈틈)
{
  const cx = path.join(tmp, 'codex-ver'); fs.mkdirSync(cx);
  const file = path.join(cx, 'models_cache.json');
  const write = (obj, plusMs) => { fs.writeFileSync(file, JSON.stringify(obj)); const t = new Date(Date.now() + plusMs); fs.utimesSync(file, t, t); };
  write(CODEX_LIVE, 0);
  const AG = { claude: { models: [{ id: 'opus', label: 'opus' }], default: { model: 'opus' } }, codex: { models: HAND_CODEX.map((m) => ({ ...m })), default: { model: 'gpt-6.2-sol', effort: 'medium' } } };
  let clock = Date.parse('2026-12-12T10:00:00Z'), ver = '0.175.0', verAsks = 0, refreshes = 0, refreshOk = true;
  const logs = [];
  const NEW = { client_version: '0.177.3', models: [{ slug: 'gpt-6.3-astra', visibility: 'list', priority: 0, description: 'Our most capable model.' }, ...CODEX_LIVE.models] };
  let cat = null;
  try {
    cat = new M.ModelCatalog({ AGENTS: AG, codexHome: cx, cacheFile: path.join(tmp, 'scan-ver.json'), resolve: () => null, ask: () => null, askCodex: () => null, now: () => clock, log: (m) => logs.push(m),
      codexVersion: () => { verAsks++; return ver; }, refreshCodex: () => { refreshes++; if (refreshOk) write(NEW, 5000 * refreshes); return refreshOk; } });
    cat.refresh({ force: true });
  } catch (e) { ok(false, `2-5 ModelCatalog 가 codexVersion · refreshCodex 를 받지 않음(${e?.message || e})`); }
  if (cat) {
    ok(verAsks === 1 && refreshes === 0 && AG.codex.models.length === 8, '2-5 코덱스 판 = 목록을 받은 판 → 새로 받지 않음(여덟 줄 그대로)');
    clock += 60_000; cat.refresh(); ok(verAsks === 1, '2-5 판 확인은 10분에 한 번(대화를 열 때마다 묻지 않음)');
    // 새 판이 깔렸는데 이번에는 받지 못함(오프라인) → 지난 목록을 그대로 두고 ⚠, 곧바로 다시 조르지 않는다
    ver = '0.177.3'; refreshOk = false; clock += 11 * 60_000; cat.refresh();
    ok(verAsks === 2 && refreshes === 1 && AG.codex.models.length === 8 && logs.some((l) => /⚠/.test(l) && /codex/.test(l) && /0\.175\.0/.test(l) && /0\.177\.3/.test(l)), '2-5 새 판인데 목록을 못 받음: 지난 목록 그대로 + ⚠ 로그(어느 판에서 어느 판으로)');
    clock += 11 * 60_000; cat.refresh(); ok(refreshes === 1, '2-5 못 받은 뒤에는 곧바로 다시 받으러 가지 않음(대화를 열 때마다 멈추지 않게)');
    // 6시간 뒤 다시 → 이번엔 받음 → 새 모델이 맨 앞에, 기본 모델도 따라감
    refreshOk = true; clock += M.REASK_MS + 60_000; const ch = cat.refresh();
    ok(refreshes === 2 && ch === true && AG.codex.models[0].id === 'gpt-6.3-astra' && AG.codex.models.length === 9 && AG.codex.default.model === 'gpt-6.3-astra', `2-5 🔴 새 판의 목록을 받으면 새 모델(gpt-6.3-astra)이 바로 나타나고 기본 모델도 따라감 (${AG.codex.models.map((m) => m.id).join()})`);
    clock += 11 * 60_000; cat.refresh(); ok(refreshes === 2, '2-5 판이 다시 같아지면 더 받지 않음');
  }
  // 묻는 명령: 판 = `codex --version` · 새로 받기 = `codex debug models`(내장 목록만 읽는 --bundled 가 아님)
  const cv = need('codexVersion'), rf = need('refreshCodexModels');
  if (cv && rf) {
    let sp = null; const spy = (out) => (cmd, args, opt) => { sp = { cmd, args, opt }; return { status: 0, stdout: out }; };
    ok(cv({ env: { X: '1' }, spawn: spy('codex-cli 0.177.3\n') }) === '0.177.3' && sp.args.includes('--version') && sp.opt.env.X === '1' && sp.opt.timeout > 0 && sp.opt.windowsHide === true, '2-5 판 묻기 = codex --version · 환경 그대로 · 시간 제한 · 창 없음');
    ok(cv({ spawn: () => ({ status: 1, stdout: '' }) }) === null && cv({ spawn: () => { throw new Error('ENOENT'); } }) === null && cv({ spawn: spy('no version here') }) === null, '2-5 코덱스가 없거나 답이 낯설면 = 모름(null)');
    ok(rf({ env: { X: '1' }, spawn: spy(JSON.stringify(NEW)) }) === true && sp.args.join(' ').includes('debug models') && !sp.args.includes('--bundled') && sp.opt.timeout > 0, '2-5 새로 받기 = codex debug models(--bundled 없이 — 코덱스가 자기 목록 파일을 새로 쓴다)');
    ok(rf({ spawn: () => ({ status: 1, stdout: '' }) }) === false && rf({ spawn: spy('error') }) === false && rf({ spawn: () => { throw new Error('x'); } }) === false, '2-5 새로 받기 실패(오류 · 낯선 답) = false');
  }
  // 진짜 데몬이 두 손잡이를 실제로 꽂는다(꽂지 않으면 코덱스 판이 올라도 목록이 따라가지 않는다) — 시험 데몬은 꽂지 않는다(진짜 코덱스 목록 파일을 다시 쓰지 않게)
  const srv = fs.readFileSync(path.join(ROOT, 'daemon', 'server.mjs'), 'utf8');
  ok(/import \{[^}]*\bcodexVersion\b[^}]*\brefreshCodexModels\b[^}]*\} from '\.\/models\.mjs'/.test(srv) && /IRIS_FACE_STATE \? \{\} : \{ codexVersion, refreshCodex: refreshCodexModels \}/.test(srv), '2-5 데몬(server.mjs)이 코덱스 판 확인 · 목록 새로 받기를 꽂음(시험 데몬 제외)');
}

// ───────── 3. 이름 뒤에 말을 덧붙이는 코드가 다시 생기지 않는다 ─────────
{
  const A = await import('../daemon/agents.mjs');
  const hand = A.AGENTS;
  ok(noTag(hand.claude.models) && noTag(hand.codex.models), `3-1 예비 목록(손으로 적은 표)에 덧붙인 말 없음 (${hand.claude.models.map((m) => m.label).join(', ')} / ${hand.codex.models.map((m) => m.label).join(', ')})`);
  ok(hand.claude.models.every((m) => m.label === m.id) && hand.codex.models.every((m) => m.label === m.id), '3-1 예비 목록의 이름 = 터미널에 넘기는 이름 그대로(손으로 판 번호를 적어 두지 않는다 — 낡는다)');
  ok(!hand.claude.models.some((m) => /^claude-/.test(m.id)), '3-1 클로드 예비 목록에 CLI 가 내놓지 않는 지난 판 줄이 없음');
  try { const G = await import('../daemon/agents/antigravity.models.mjs'); ok(noTag(G.HAND_LIST) && noTag(G.groupModels(G.HAND_LIST)), '3-1 안티그래비티 목록에도 덧붙인 말 없음'); } catch (e) { ok(false, `3-1 안티그래비티 목록을 읽지 못함(${e?.message || e})`); }
  // 소스의 글자: 덧붙이던 말이 한 줄도 없어야 한다. 예외 = 옛 판이 대화 기록에 남긴 꼬리를 "떼어 내는" 한 곳(LEGACY_TAG)
  const files = ['daemon/models.mjs', 'daemon/agents.mjs', 'daemon/agents/claude.mjs', 'daemon/agents/codex.mjs', 'daemon/agents/antigravity.mjs', 'daemon/agents/antigravity.models.mjs', 'app/main.js', 'app/notify.js'];
  const hits = [];
  for (const f of files) {
    let text = ''; try { text = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { hits.push(`${f}: 읽지 못함`); continue; }
    text.split(/\r?\n/).forEach((line, i) => { if (TAG_RE.test(line) && !/LEGACY_TAG/.test(line)) hits.push(`${f}:${i + 1}`); });
  }
  ok(hits.length === 0, `3-2 🔴 소스에 이름 뒤에 붙이는 말((${TAGS.join(') · (')}))이 없음${hits.length ? ' — ' + hits.join(', ') : ''}`);
  // 옛 판이 남긴 대화 기록의 이름: 다시 열어도 꼬리 없이 이름만
  const kept = A.keepResumeModel({ agent: 'codex', model: 'gpt-6.2-sol', modelLabel: 'gpt-6.2-sol', modelActual: 'gpt-6.2-sol', effort: 'high' }, { agent: 'codex', model: 'gpt-6.1-sol', modelLabel: `gpt-6.1-sol (${TAGS[0]})`, modelActual: 'gpt-6.1-sol' });
  ok(kept.modelActual === 'gpt-6.1-sol' && kept.modelLabel === 'gpt-6.1-sol', `3-3 옛 판이 대화에 남긴 이름표(「gpt-6.1-sol (${TAGS[0]})」)도 다시 열면 이름만(${kept.modelLabel}) · 쓰던 모델은 그대로`);
  const keptC = A.keepResumeModel({ agent: 'claude', model: 'opus', modelLabel: 'Opus 5.5', modelActual: 'claude-opus-5-5', effort: 'high' }, { agent: 'claude', model: 'claude-opus-5', modelLabel: `Opus 5 (${TAGS[0]})`, modelActual: 'claude-opus-5' });
  ok(keptC.modelActual === 'claude-opus-5' && keptC.modelLabel === 'Opus 5' && A.buildCommand(keptC, tmp).args.join(' ').includes('--model claude-opus-5'), '3-3 목록에서 빠진 Opus 5 로 열어 둔 대화: 다시 열면 쓰던 모델 그대로 · 이름은 「Opus 5」');
}

// ───────── 4. 붙이기: 목록이 화면까지 그대로 간다 ─────────
if (fromInit) {
  const A = await import('../daemon/agents.mjs');
  const cx = path.join(tmp, 'codex-wire'); fs.mkdirSync(cx); fs.writeFileSync(path.join(cx, 'models_cache.json'), JSON.stringify(CODEX_LIVE));
  const fake = path.join(tmp, 'claude.exe'); fs.writeFileSync(fake, 'MZ');
  const rows = [TODAY[0], row('nova', 'claude-nova-6', 'Nova', 'Nova 6 · new'), ...TODAY.slice(1)];
  let scans = 0;
  const cat = new M.ModelCatalog({ AGENTS: A.AGENTS, codexHome: cx, cacheFile: path.join(tmp, 'scan-wire.json'), resolve: () => fake, ask: () => fromInit(rows), scan: () => { scans++; return { alias: {}, names: {}, ambiguous: [] }; }, askCodex: () => null, codexVersion: () => null, refreshCodex: () => false });
  A.setModelRefresher(() => cat.refresh());
  cat.refresh({ force: true });
  ok(show(A.AGENTS.claude.models).startsWith('opus=Opus 5.5→claude-opus-5-5 | nova=Nova 6→claude-nova-6 | fable=Fable 5.2') && A.AGENTS.claude.models.length === 5 && cat.info().claude.source === 'cli', `4-1 화면이 받는 클로드 목록 = CLI 가 준 줄 그대로 (${show(A.AGENTS.claude.models)})`);
  ok(scans === 0, '4-1 CLI 가 답했으면 실행 파일 속을 읽지 않는다(예비 길은 답이 없을 때만)');
  const s = A.normalize({ agent: 'claude', model: 'nova', effort: 'high' });
  ok(s.modelLabel === 'Nova 6' && s.modelActual === 'claude-nova-6' && A.buildCommand(s, tmp).args.join(' ').includes('--model claude-nova-6'), '4-2 🔴 새 모델을 고르면 그 이름 그대로 실행 명령에 실린다(「Nova 6」 → --model claude-nova-6)');
  const f = A.normalize({ agent: 'claude', model: 'fable', effort: 'high' });
  ok(f.modelLabel === 'Fable 5.2' && A.buildCommand(f, tmp).args.join(' ').includes('--model claude-fable-5-2'), '4-2 fable[1m] 꼴로 온 줄: 「Fable 5.2」 → --model claude-fable-5-2');
  const gone = A.normalize({ agent: 'claude', model: 'claude-opus-5', effort: 'high' });
  ok(gone.model === 'opus' && gone.modelLabel === 'Opus 5.5', '4-3 CLI 가 내놓지 않는 모델(Opus 5)을 새 대화용으로 골라 둔 값 → 기본 모델로');
  ok(A.AGENTS.codex.models.length === 8 && A.normalize({ agent: 'codex', model: 'gpt-6-sol', effort: 'medium' }).model === 'gpt-6-sol' && A.normalize({ agent: 'codex', model: 'gpt-5.6-luna', effort: 'medium' }).modelLabel === 'gpt-5.6-luna', '4-4 화면이 받는 코덱스 목록 = 여덟 줄 · 돌아온 두 모델(gpt-6-sol · gpt-5.6-luna)을 고를 수 있다');
  ok(noTag(A.AGENTS.claude.models) && noTag(A.AGENTS.codex.models), '4-5 화면이 받는 목록에 덧붙인 말 없음');
  A.setModelRefresher(null);
}

// 실행 파일의 버전과 수정 시각은 그대로이고 Gate에서 선택한 계정만 바뀐다.
if (fromInit) {
  const dir = path.join(tmp,'by-account');
  fs.mkdirSync(dir);
  const cli = path.join(dir,'example.exe'), list = path.join(dir,'models_cache.json');
  fs.writeFileSync(cli,'test');
  const writeList = slug => {
    fs.writeFileSync(list,JSON.stringify({models:[{slug,visibility:'list'}]}));
    fs.utimesSync(list,1000000,1000000);
  };
  const agents = () => ({claude:{models:[],default:{model:'opus'}},codex:{models:[],default:{model:''}}});
  let calls = 0;
  const setup = () => new M.ModelCatalog({ AGENTS:agents(), codexHome:dir, cacheFile:path.join(dir,'models.json'),
    resolve:()=>cli, ask:()=>{ calls++; return fromInit([TODAY[calls===1?1:3]]); }, scan:()=>null, askCodex:()=>null });
  const chosen = selected => ({claude:{state:'ok',selected},codex:{state:'ok',selected}});
  const cat = setup();
  if (typeof cat.syncAccounts === 'function') {
    writeList('gpt-first');
    cat.syncAccounts(chosen('a'));
    cat.syncAccounts(chosen('a'));
    ok(calls===1 && cat.AGENTS.codex.models[0]?.id==='gpt-first','4 계정이 같을 때 목록 확인을 반복하지 않는다');
    cat.syncAccounts({claude:{state:'mismatch',selected:'b'},codex:{state:'pending',selected:'b'}});
    ok(calls===1,'4 확인되지 않은 계정의 모델을 조회하지 않는다');
    writeList('gpt-other');
    cat.syncAccounts(chosen('b'));
    ok(calls===2 && cat.AGENTS.claude.models[0]?.actual===TODAY[3].resolvedModel,'4 다른 계정에서 이전 클로드 모델 목록을 사용하지 않는다');
    ok(cat.AGENTS.codex.models[0]?.id==='gpt-other','4 같은 시각과 크기여도 다른 계정이 저장한 코덱스 목록을 읽는다');
    setup().syncAccounts(chosen('b'));
    ok(calls===2,'4 같은 계정의 클로드 목록만 다시 시작할 때 사용할 수 있다');
    setup().syncAccounts(chosen('c'));
    ok(calls===3,'4 다른 계정에서 다시 시작하면 클로드 목록을 재확인한다');
    setup().syncAccounts({claude:{state:'pending'},codex:{state:'ok',selected:'d'}});
    ok(calls===3,'4 코덱스만 계정을 바꿀 때 로그인 중인 클로드를 호출하지 않는다');
  } else ok(false,'4 공식 계정을 바꿀 때 모델 목록도 다시 확인해야 한다');
}

// ───────── 5. 이 PC 의 실제 CLI 와 견주기(새 CLI 판을 넣을 때의 대조 시험) ─────────
if (process.env.IRIS_VERIFY_NO_CLI === '1') console.log('SKIP 5절 이 PC 실제 CLI(IRIS_VERIFY_NO_CLI=1)');
else {
  const askRows = need('askClaudeRows');
  const real = M.resolveClaudeBinary();
  if (!real) console.log('SKIP 5-1 이 PC 에 claude 없음');
  else if (askRows && fromInit) {
    let rows = null; try { rows = askRows(real); } catch (e) { ok(false, `5-1 이 PC 의 claude 가 모델 목록을 답하지 않음(${e?.message || e})`); }
    if (rows) {
      // 기대값은 이 검사가 따로 센다: CLI 가 준 줄의 실제 모델을 준 순서대로, 같은 모델은 한 번만
      const want = []; for (const r of rows) { const id = String(r?.resolvedModel ?? ''); if (/^claude-[a-z0-9.-]+$/.test(id) && !want.includes(id)) want.push(id); }
      const AG = { claude: { models: [{ id: 'opus', label: 'opus' }], default: { model: 'opus' } }, codex: { models: [], default: { model: '' } } };
      const cat = new M.ModelCatalog({ AGENTS: AG, codexHome: path.join(tmp, 'none'), cacheFile: path.join(tmp, 'scan-real.json'), ask: () => fromInit(rows), askCodex: () => null, codexVersion: () => null, refreshCodex: () => false });
      cat.refresh({ force: true });
      const got = AG.claude.models;
      ok(want.length > 0 && got.map((m) => m.actual).join() === want.join(), `5-1 🔴 이 PC 클로드(${path.basename(real)}): 창의 목록 = CLI 가 내놓은 모델 전부 · 같은 순서 (CLI ${want.length}개: ${want.join(', ')} / 창 ${got.length}개: ${show(got)})`);
      ok(got.every((m) => m.actual && M.prettyClaude(m.actual) === m.label) && noTag(got), '5-1 이 PC 클로드: 모든 줄의 이름 = 넘기는 모델의 이름 · 덧붙인 말 없음');
    }
  }
  // 코덱스: 코덱스가 스스로 받아 둔 목록 파일(읽기만)
  const A = await import('../daemon/agents.mjs');
  const liveCache = M.readCodexCache(A.CODEX_HOME);
  if (!liveCache) console.log('SKIP 5-2 이 PC 에 코덱스 목록 파일 없음');
  else {
    const want = liveCache.list.map((m) => m.slug);
    const AG = { claude: { models: [{ id: 'opus', label: 'opus' }], default: { model: 'opus' } }, codex: { models: A.AGENTS.codex.models.map((m) => ({ ...m })), default: { model: 'x', effort: 'medium' } } };
    const cat = new M.ModelCatalog({ AGENTS: AG, codexHome: A.CODEX_HOME, cacheFile: path.join(tmp, 'scan-real2.json'), resolve: () => null, ask: () => null, askCodex: () => null, codexVersion: () => null, refreshCodex: () => false });
    cat.refresh({ force: true });
    ok(AG.codex.models.map((m) => m.label).join() === want.join() && AG.codex.default.model === want[0] && noTag(AG.codex.models), `5-2 🔴 이 PC 코덱스(목록을 받은 판 ${liveCache.clientVersion || '모름'}): 창의 목록 = 코덱스가 내놓은 모델 전부 · 같은 순서 · 같은 이름 (${want.length}개: ${want.join(', ')})`);
  }
  console.log('SKIP 5-3 이 검사에서는 안티그래비티를 실행하지 않습니다. 계정별 모델과 사용량은 verify:antigravity에서, 잠금은 verify:agy-lock에서 시험합니다.');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
