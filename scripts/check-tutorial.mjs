// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 첫 실행 튜토리얼·폴더 만들기·온톨로지/도구 API(v2.90) 검사 — 실 C:\IRIS·실 데몬(3458)은 건드리지 않는다. 사용: node scripts/check-tutorial.mjs
//   1절 이름 검사·번호 매기기(planStructure) · 2절 폴더·규칙 메모 만들기(createStructure, 임시 폴더) · 3절 도구 목록(값이 새지 않음)·SKILL 머리말·코덱스 MCP
//   4절 온톨로지 그래프 요약 · 5절 HandoffFlow: ready 면 세션 자동 생성 없이 튜토리얼, R 폴더가 있으면 자동 표시 안 함, 끝나면 IRIS Cowork 안내
//   6절(playwright 있을 때) 가짜 영혼(IRIS_ROOT 임시) + 시험 데몬 3459 + 헤드리스: 자동 표시 → 덱 11쪽(그림자 DOM, 2026-11-29 새 튜토리얼) + IRIS 장면 3개 → 성별·역할 그림 → 폴더 생성 → 「첫 대화 해 보기」
//   7절 끝: 다시 보기 = 이어서 · 「처음부터」 · 이미 있는 구조 잠김 · 한글 이름 매칭 · × 닫기 확인 (v2.95)
// IRIS_CAPTURE_DIR 를 주면 장면별 캡처 PNG 를 남긴다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkName, planStructure, createStructure, folderName, miniAgents, listTools, skillMeta, codexMcp, ontologyGraph, parseFolder, listExisting } from '../daemon/tutorial.mjs';
import { HandoffFlow, HANDOFF_SCHEMA, SETUP_STAGES, handoffFile, receiptFile, rootHasRoles } from '../daemon/handoff.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log(`PASS ${n}`); } else { fail++; console.log(`FAIL ${n}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-tutorial-'));
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2), 'utf8'); };
const handoffDoc = (over = {}) => ({ schema: HANDOFF_SCHEMA, packageVersion: '2.0.46', writtenAt: '2026-10-19T12:00:00+09:00', state: 'ready', subscriptions: ['chatgpt'], leadAgent: 'codex', login: { claude: 'not-needed', chatgpt: 'done' }, relay: { state: 'done', accounts: 1 }, setup: { allDone: true, failed: null }, folders: [], firstMessage: '옛 설치기의 첫 요청문 — 창은 이제 이것을 보내지 않는다', cowork: { installed: true, prompted: false }, resume: { installerPath: '_agent/setup/installer/IRIS-설치.cmd', args: ['--resume'] }, ...over });
const receiptDoc = () => ({ schema: 2, package: { version: '2.0.46' }, setup: Object.fromEntries(SETUP_STAGES.map((id) => [id, { status: 'done', finishedAt: 't' }])), online: { stage: 'done', net: { ok: true, blocked: [] }, logins: { claude: { state: 'not-needed' }, chatgpt: { state: 'done' } }, relay: { state: 'done', accounts: 1 } } });
function makeSoul(name) {
  const r = path.join(tmp, name); fs.mkdirSync(path.join(r, '_agent', 'setup'), { recursive: true });
  writeJson(handoffFile(r), handoffDoc()); writeJson(receiptFile(r), receiptDoc()); return r;
}

// ---------- 1) 이름 검사·번호 ----------
ok(checkName('수업') === '' && checkName('물리학 2') === '', '1 보통 한글 이름 통과');
ok(checkName('') && checkName(' 수업') && checkName('수업.') && checkName('a/b') && checkName('수업(x)') && checkName('〖태그〗'), '1 빈칸·앞뒤 공백·마침표 끝·금지 글자 거절');
ok(checkName('開発') && checkName('かな'), '1 한자·일본 글자 거절(전역 경로 가드와 같은 규칙)');
ok(checkName('CON') && checkName('가'.repeat(31)), '1 윈도 예약어·30자 초과 거절');
ok(checkName('Office Worker', { lang: 'en' }) === '' && checkName('수업', { lang: 'en' }), '1 영어 이름은 영어·숫자만');
ok(folderName('R01', '교사', 'Teacher') === 'R01-교사(Teacher)' && folderName('P01', '물리학', '', '2026년.2학기') === 'P01-물리학 〖2026년.2학기〗', '1 이름 모양 = 번호-한글(영어) 〖기간〗');
{
  const r = path.join(tmp, 'plan'); fs.mkdirSync(path.join(r, 'R01-연구자(Researcher)'), { recursive: true });
  const spec = { role: { ko: '교사', en: 'Teacher' }, domains: [{ ko: '수업', en: 'Teaching', projects: [{ ko: '물리학', en: '', period: '2026년.2학기' }, { ko: '과학탐구실험', en: '', period: '' }] }, { ko: '담임', en: '', projects: [] }] };
  const p = planStructure(r, spec);
  ok(p.ok && p.items.map(i => i.rel).join('|') === ['R02-교사(Teacher)', 'R02-교사(Teacher)\\D01-수업(Teaching)', 'R02-교사(Teacher)\\D01-수업(Teaching)\\P01-물리학 〖2026년.2학기〗', 'R02-교사(Teacher)\\D01-수업(Teaching)\\P02-과학탐구실험', 'R02-교사(Teacher)\\D02-담임'].join('|'), '1 번호 = 비어 있는 첫 번호(R01 이 있으면 R02) · D·P 01부터');
  ok(planStructure(r, { role: { ko: '연구자', en: 'Researcher' }, domains: [{ ko: '논문', projects: [] }] }).items[0].rel === 'R01-연구자(Researcher)', '1 같은 이름 역할이 있으면 그 폴더에 더한다(새 번호 아님)');
  const bad = planStructure(r, { role: { ko: '', en: '' }, domains: [] });
  ok(!bad.ok && bad.errors.some(e => e.where === 'role.ko') && bad.errors.some(e => e.where === 'domains'), '1 역할·영역이 비면 오류(아무것도 쓰지 않음)');
  ok(!planStructure(r, { role: { ko: '교사' }, domains: [{ ko: '수업', projects: [{ ko: '물리', period: '2학기' }] }] }).ok, '1 기간 모양이 틀리면 오류');
  ok(!planStructure(r, { role: { ko: '교사' }, domains: [{ ko: '수업' }, { ko: '수업' }] }).ok, '1 같은 영역 두 번 = 오류');
  // v2.94: 역할 여러 개(spec.roles) — 새 역할끼리 번호가 겹치지 않고, 이미 있는 역할은 그 폴더에 더한다
  const mr = planStructure(r, { roles: [{ ko: '교사', en: 'Teacher', domains: [{ ko: '수업', en: 'Teaching' }] }, { ko: '연구자', en: 'Researcher', domains: [{ ko: '논문' }] }, { ko: '학생', en: 'Student', domains: [{ ko: '과제' }] }] });
  ok(mr.ok && mr.items.filter(i => i.level === 'R').map(i => i.rel).join('|') === 'R02-교사(Teacher)|R01-연구자(Researcher)|R03-학생(Student)', `1 역할 여러 개 = 번호 R02·(있던 R01)·R03 (${mr.items?.filter(i => i.level === 'R').map(i => i.rel).join('|')})`);
  const mbad = planStructure(r, { roles: [{ ko: '교사', domains: [{ ko: '수업' }] }, { ko: '교사', domains: [] }] });
  ok(!mbad.ok && mbad.errors.some(e => /두 번/.test(e.message)) && mbad.errors.some(e => e.where.startsWith('roles.1.')), '1 역할 여러 개: 같은 역할 두 번·빈 영역 = 역할별 오류');
  ok(!planStructure(r, { roles: [] }).ok, '1 역할 0개 = 오류');
}
// v2.95: 이미 있는 구조(다시 보기) — 한글 이름이 같으면 같은 폴더 · existing(실제 폴더 이름)으로 가리키기 · 읽기 목록
{
  const f = parseFolder('〖교재〗D01-입문 물리학(Intro Physics) 〖2026년〗'), g = parseFolder('P01-물리학 〖2026년.2학기〗');
  ok(f.group === '교재' && f.code === 'D01' && f.ko === '입문 물리학' && f.en === 'Intro Physics' && f.tags.join() === '2026년' && g.ko === '물리학' && g.en === '' && parseFolder('_tools') === null && parseFolder('D02.01-작은 것').code === 'D02.01', '1b 폴더 이름 풀기(그룹·코드·한글·영어·태그·.NN)');
  const r = path.join(tmp, 'exist');
  for (const p of ['R01-교사(Teacher)/D05-담임(Homeroom Teacher)', 'R01-교사(Teacher)/D03-인지 시스템 〖화재〗', 'R01-교사(Teacher)/〖교재〗D01-수업', 'R02-연구원(Researcher)']) fs.mkdirSync(path.join(r, p), { recursive: true });
  const k = planStructure(r, { roles: [{ ko: '교사', en: 'Teacher', domains: [{ ko: '담임', en: 'Homeroom', projects: [{ ko: '상담', period: '' }] }] }] });
  ok(k.ok && k.items[1].rel === 'R01-교사(Teacher)\\D05-담임(Homeroom Teacher)' && k.items[1].exists && k.items[2].rel === 'R01-교사(Teacher)\\D05-담임(Homeroom Teacher)\\P01-상담', `1b 한글 이름이 같으면 영어가 달라도 그 폴더(「담임」 → D05-담임(Homeroom Teacher)) (${k.items?.[1]?.rel})`);
  const t = planStructure(r, { role: { ko: '교사', en: 'Teacher' }, domains: [{ ko: '인지 시스템' }, { ko: '수업', en: 'Teaching' }] });
  ok(t.ok && t.items[1].rel === 'R01-교사(Teacher)\\D01-인지 시스템' && !t.items[1].exists && t.items[2].rel === 'R01-교사(Teacher)\\D02-수업(Teaching)', `1b 태그 붙은 폴더(〖화재〗)·그룹 접두(〖교재〗D01)는 같은 이름이어도 다른 폴더 (${t.items?.map(i => i.rel).slice(1).join(' | ')})`);
  const e = planStructure(r, { roles: [{ existing: 'R01-교사(Teacher)', domains: [{ existing: 'D03-인지 시스템 〖화재〗', projects: [{ ko: '열화상', period: '2026년' }] }] }] });
  ok(e.ok && e.items.map(i => i.rel).join('|') === 'R01-교사(Teacher)|R01-교사(Teacher)\\D03-인지 시스템 〖화재〗|R01-교사(Teacher)\\D03-인지 시스템 〖화재〗\\P01-열화상 〖2026년〗' && e.items[0].exists && e.items[1].exists && !e.items[2].exists, '1b existing = 실제 폴더 이름으로 그 안에(태그 붙은 영역도)');
  ok(!planStructure(r, { roles: [{ existing: '..\\밖', domains: [{ ko: '수업' }] }] }).ok && !planStructure(r, { roles: [{ existing: 'R01-교사(Teacher)', domains: [{ existing: 'D99-없음', projects: [{ ko: 'x' }] }] }] }).ok, '1b existing 이 실제 폴더가 아니거나 경로를 벗어나면 오류');
  const NAMES = '가나다라마바사아자차카타파하거너더러머버서어저처'; // 새 역할 이름용 한 글자
  const rolesOf = (nNew) => [...Array(2 + nNew)].map((_, i) => ({ existing: i < 2 ? ['R01-교사(Teacher)', 'R02-연구원(Researcher)'][i] : undefined, ko: i < 2 ? '' : `역할${NAMES[i - 2]}`, domains: [{ ko: '영역' }] }));
  const many = planStructure(r, { roles: rolesOf(20) }), tooMany = planStructure(r, { roles: rolesOf(21) });
  ok(many.ok && !tooMany.ok && /20개까지/.test(tooMany.errors[0].message), `1b 역할 상한(20, v2.95.1)은 새 역할에만 — 이미 있는 2 + 새 20 = 통과 · 새 21 = 거절 (${many.errors?.[0]?.message || ''})`);
  const ls = listExisting(r);
  const t1 = ls.roles.find(x => x.name === 'R01-교사(Teacher)');
  ok(ls.ok && ls.roles.length === 2 && t1.ko === '교사' && t1.domains.map(d => d.name).join('|') === 'D03-인지 시스템 〖화재〗|D05-담임(Homeroom Teacher)|〖교재〗D01-수업' && t1.domains[2].group === '교재', `1b 기존 구조 읽기 = R·D(그룹 접두는 맨 아래)·P (${t1?.domains.map(d => d.name).join('|')})`);
}

// ---------- 2) 만들기 ----------
{
  const r = path.join(tmp, 'make'); fs.mkdirSync(r, { recursive: true });
  const spec = { role: { ko: '교사', en: 'Teacher' }, domains: [{ ko: '수업', en: 'Teaching', projects: [{ ko: '물리학', en: 'Physics', period: '2026년.2학기' }] }] };
  const out = createStructure(r, spec);
  const pDir = path.join(r, 'R01-교사(Teacher)', 'D01-수업(Teaching)', 'P01-물리학(Physics) 〖2026년.2학기〗');
  ok(out.ok && out.created.length === 3 && fs.existsSync(pDir), '2 R/D/P 세 폴더를 만든다');
  ok(fs.readFileSync(path.join(pDir, 'AGENTS.md'), 'utf8') === miniAgents('P01-물리학(Physics) 〖2026년.2학기〗', '프로젝트: 물리학 — 끝이 있는 구체적인 일') && fs.readFileSync(path.join(pDir, 'CLAUDE.md'), 'utf8') === '@AGENTS.md\n', '2 폴더마다 미니 AGENTS.md(정체성 + 무중복 가드) · CLAUDE.md(@AGENTS.md)');
  ok(/상위 규칙 재서술 금지/.test(fs.readFileSync(path.join(r, 'R01-교사(Teacher)', 'AGENTS.md'), 'utf8')), '2 무중복 가드 주석');
  fs.writeFileSync(path.join(pDir, 'AGENTS.md'), '# 내가 고친 규칙\n', 'utf8');
  const again = createStructure(r, { ...spec, domains: [{ ...spec.domains[0], projects: [...spec.domains[0].projects, { ko: '물리학Ⅱ', en: '', period: '' }] }] });
  ok(again.ok && again.created.length === 1 && again.kept.length === 3 && fs.readFileSync(path.join(pDir, 'AGENTS.md'), 'utf8') === '# 내가 고친 규칙\n', '2 다시 만들면 새것만 · 사람이 고친 규칙 메모는 그대로');
  ok(!createStructure(r, { role: { ko: '../밖' }, domains: [{ ko: '수업' }] }).ok, '2 경로를 벗어나는 이름은 검사에서 막힌다');
  const bare = path.join(r, 'R05-가족(Family)'); fs.mkdirSync(bare); // 규칙 메모 없이 사람이 만들어 둔 역할 폴더
  const into = createStructure(r, { roles: [{ existing: 'R05-가족(Family)', domains: [{ ko: '여행', en: 'Travel' }] }] });
  ok(into.ok && into.created.length === 1 && !fs.existsSync(path.join(bare, 'AGENTS.md')) && fs.existsSync(path.join(bare, 'D01-여행(Travel)', 'AGENTS.md')), '2 v2.95: 이미 있는 폴더 안에는 아무것도 쓰지 않음(규칙 메모가 없어도) · 새 폴더에만 메모');
}

// ---------- 3) 도구 목록 ----------
{
  const r = path.join(tmp, 'tools'); const cl = path.join(r, '_agent', 'claude'), cx = path.join(r, '_agent', 'codex');
  fs.mkdirSync(path.join(cl, 'skills', 'hwp'), { recursive: true });
  fs.writeFileSync(path.join(cl, 'skills', 'hwp', 'SKILL.md'), '---\nname: hwp\ndescription: >\n  한글 문서를 읽고\n  고친다\n---\n본문', 'utf8');
  writeJson(path.join(cl, '.claude.json'), { mcpServers: { 'google-workspace': { type: 'stdio', command: 'C:\\tools\\uvx.exe', args: ['--secret-arg'], env: { API_KEY: 'SECRET-VALUE-123' } }, canva: { type: 'http', url: 'https://mcp.example/secret-token-abc' } } });
  writeJson(path.join(cl, 'plugins', 'installed_plugins.json'), { version: 2, plugins: { 'superpowers@claude-plugins-official': [{ installPath: path.join(cl, 'plugins', 'x'), version: 'abc' }] } });
  writeJson(path.join(cl, 'settings.json'), { enabledPlugins: { 'superpowers@claude-plugins-official': true } });
  fs.mkdirSync(cx, { recursive: true });
  fs.writeFileSync(path.join(cx, 'config.toml'), '[mcp_servers.hwp-automation]\ncommand = "C:\\\\py\\\\python.exe"\nargs = ["-m", "x"]\n[mcp_servers.hwp-automation.env]\nTOKEN = "SECRET-CODEX-9"\n[mcp_servers.canva]\nurl = "https://mcp.example/k"\n', 'utf8');
  const t = listTools(r, { home: path.join(r, 'home') }); const all = JSON.stringify(t);
  ok(t.counts.skills === 1 && t.skills[0].name === 'hwp' && t.skills[0].description === '한글 문서를 읽고 고친다', '3 스킬: 이름 · 접힌 설명 한 줄');
  ok(t.counts.mcp === 4 && t.mcp.find(m => m.agent === 'claude' && m.name === 'google-workspace').program === 'uvx.exe' && t.mcp.find(m => m.agent === 'codex' && m.name === 'canva').kind === 'http', '3 MCP: Claude·Codex 둘 다 · 실행 파일 이름만 · 종류');
  ok(!/SECRET|secret-arg|secret-token|mcp\.example|C:\\\\tools/.test(all), '3 env·인자·주소·전체 경로 값은 싣지 않는다');
  ok(t.plugins.length === 1 && t.plugins[0].name === 'superpowers' && t.plugins[0].enabled === true, '3 플러그인: 이름 · 켜짐');
  ok(skillMeta('---\nname: "a"\ndescription: \'b c\'\n---').description === 'b c' && skillMeta('본문만') === null, '3 SKILL 머리말: 따옴표 · 머리말 없음');
  ok(codexMcp('[mcp_servers.a]\ncommand = "x.exe"\n[other]\ncommand = "y.exe"').length === 1, '3 코덱스 MCP: 다른 절의 command 는 섞지 않는다');
  ok(listTools(path.join(tmp, 'nothing'), { home: path.join(tmp, 'nothing') }).counts.skills === 0, '3 설정이 없는 영혼 = 빈 목록(오류 없음)');
  fs.mkdirSync(path.join(r, 'home', '.agents', 'skills', 'cx'), { recursive: true });
  fs.writeFileSync(path.join(r, 'home', '.agents', 'skills', 'cx', 'SKILL.md'), '---\nname: cx-skill\ndescription: 코덱스 공용 자리\n---\n', 'utf8');
  const th = listTools(r, { home: path.join(r, 'home') });
  ok(th.counts.skills === 2 && th.skills.find(s => s.name === 'cx-skill')?.agent === 'codex', '3 사용자 폴더 .agents\\skills = Codex 스킬로 셈(v2.92)');
  // 안티그래비티(2026-11-25, 보이기만): <사용자 폴더>\.gemini 의 MCP · 사용자가 넣은 스킬. 값(주소 · 인자 · env)은 싣지 않는다.
  ok(!th.mcp.some(m => m.agent === 'antigravity') && !th.skills.some(s => s.agent === 'antigravity'), '3 .gemini 가 없으면 Antigravity 줄 없음');
  const gm = path.join(r, 'home', '.gemini');
  writeJson(path.join(gm, 'config', 'mcp_config.json'), { mcpServers: { docs: { command: 'C:\\agy-tools\\node.exe', args: ['--agy-secret-arg'], env: { K: 'AGY-SECRET-1' } }, remote: { serverUrl: 'https://mcp.example/agy-secret-path' }, off: { command: 'x.exe', disabled: true } } });
  fs.mkdirSync(path.join(gm, 'config', 'skills', 'ag'), { recursive: true });
  fs.writeFileSync(path.join(gm, 'config', 'skills', 'ag', 'SKILL.md'), '---\nname: ag-skill\ndescription: 안티그래비티 스킬\n---\n', 'utf8');
  const tg = listTools(r, { home: path.join(r, 'home') }); const ag = tg.mcp.filter(m => m.agent === 'antigravity');
  ok(ag.length === 3 && ag.find(m => m.name === 'docs').program === 'node.exe' && ag.find(m => m.name === 'remote').kind === 'http' && ag.find(m => m.name === 'off').enabled === false, '3 Antigravity MCP: 이름 · 실행 파일 이름 · 종류 · 꺼짐');
  ok(tg.skills.find(s => s.name === 'ag-skill')?.agent === 'antigravity' && tg.counts.mcp === th.counts.mcp + 3 && tg.counts.skills === th.counts.skills + 1, '3 Antigravity 스킬(config\\skills) · 개수에 더해짐 · Claude · Codex 줄은 그대로');
  ok(!/AGY-SECRET|agy-secret|agy-tools/.test(JSON.stringify(tg)), '3 Antigravity 줄에도 env · 인자 · 주소 · 전체 경로 값 없음');
  fs.writeFileSync(path.join(gm, 'config', 'mcp_config.json'), '', 'utf8'); // 빈 파일(agy 가 처음 만드는 모양)
  ok(listTools(r, { home: path.join(r, 'home') }).mcp.filter(m => m.agent === 'antigravity').length === 0, '3 빈 mcp_config.json = 줄 없음(오류 없음)');
}

// ---------- 4) 온톨로지 그래프 ----------
{
  const r = path.join(tmp, 'ont');
  writeJson(path.join(r, '_ontology', 'graph.json'), { schema: 1, generated: 't', nodes: { 'iris:r': { path: 'R01-교사', type: 'role', code: 'R01' }, 'iris:d': { path: 'R01-교사/D01-수업', type: 'domain', code: 'D01' }, 'iris:p': { path: 'R01-교사/D01-수업/P01-물리', type: 'project', code: 'P01', tags: [{ kind: '기간', value: '2026년' }] }, 'iris:f': { path: 'x.md', type: 'file' } }, edges: [{ from: 'iris:p', rel: 'part_of', to: 'iris:d' }, { from: 'iris:p', rel: 'canonical', to: 'iris:r' }, { from: 'iris:p', rel: 'template', to: 'iris:r/README.md' }] });
  const g = ontologyGraph(r);
  ok(g.ok && g.counts.role === 1 && g.counts.domain === 1 && g.counts.project === 1 && g.nodes.length === 3, '4 R·D·P 노드만(파일 노드 뺌)');
  ok(g.nodes.find(n => n.id === 'iris:p').parent === 'iris:d' && g.nodes.find(n => n.id === 'iris:d').parent === 'iris:r', '4 부모 = 경로로 이음(나무)');
  ok(g.links.length === 1 && g.links[0].rel === 'canonical', '4 나무 밖 관계만 따로(노드 아닌 끝은 뺌)');
  ok(ontologyGraph(path.join(tmp, 'none')).reason === 'missing', '4 그래프 파일 없음 = 안내용 reason');
}

// ---------- 4b) 온톨로지 명령 실행(runPy) · 콘솔 글 읽기 ----------
// 2026-12-03 컴퓨터실 현장: 설치본의 파이썬은 전달 파일(`…\shims\python.cmd`)인데, `cmd.exe /d /s /c` 에 넘기는 명령줄에
// 바깥 따옴표 한 겹이 빠져 온톨로지 명령이 한 번도 돌지 못했다(/s 는 맨 앞 · 맨 뒤 따옴표를 벗긴다 → 경로가 깨짐).
// 그때 cmd 가 낸 오류 글(cp949)을 UTF-8 로 읽어 daemon.log 에는 깨진 글만 남았다. 진짜 cmd.exe 로 돌려 본다(영혼 · 데몬 접촉 0).
{
  const T = await import('../daemon/tutorial.mjs');
  const C = await import('../daemon/console-text.mjs').catch(() => ({}));
  const BAD = String.fromCharCode(0xFFFD); // 깨진 자리 표시(대체 문자)
  const soul = path.join(tmp, '영혼 폴더 (시험)');
  const shimDir = path.join(soul, '_agent', 'shared', 'shims'); fs.mkdirSync(shimDir, { recursive: true });
  const shim = path.join(shimDir, 'python.cmd'); fs.writeFileSync(shim, '@echo off\r\necho SHIM-RAN %*\r\nexit /b 7\r\n');
  const script = path.join(soul, '_ontology', 'build_graph.py'); fs.mkdirSync(path.dirname(script), { recursive: true }); fs.writeFileSync(script, '');
  const run = (py, args) => (typeof T.runPy === 'function' ? T.runPy(py, args, { cwd: tmp, env: process.env, timeoutMs: 20000 }) : Promise.resolve({ code: null, out: '' }));
  const a = await run(shim, [script, '--init', '--write']);
  ok(a.code === 7 && /SHIM-RAN/.test(a.out), `4b 전달 파일(python.cmd)이 실제로 돈다 — 공백 · 괄호 · 한글이 든 영혼 폴더에서도 (code=${a.code})`);
  ok(a.out.includes('build_graph.py') && a.out.includes('--init') && a.out.includes('--write') && a.out.includes('영혼 폴더 (시험)') && !a.out.includes(BAD), '4b 인자가 그대로 넘어가고(스크립트 경로 · 옵션) 한글 경로가 깨지지 않게 읽힌다');
  const b = await run(process.execPath, ['-e', "process.stdout.write('DIRECT-RAN'); process.exit(3)"]);
  ok(b.code === 3 && b.out === 'DIRECT-RAN', '4b 실행 파일(.exe)은 지금까지처럼 바로 띄운다');
  const c = await run(path.join(shimDir, '없는 파일.cmd'), [script]);
  ok(c.code !== 0 && c.code !== null && c.out.trim().length > 0 && !c.out.includes(BAD), `4b 없는 전달 파일 = 실패 코드 + 읽을 수 있는 오류 글(깨진 글자 없음) (code=${c.code})`);
  const ct = C.consoleText;
  ok(typeof ct === 'function' && ct(Buffer.from([0xC7, 0xD1, 0xB1, 0xDB, 0x20, 0x6F, 0x6B])) === '한글 ok', '4b consoleText: cp949 바이트 = 한글');
  ok(typeof ct === 'function' && ct(Buffer.from('한글 — ok ✓', 'utf8')) === '한글 — ok ✓' && ct(Buffer.from('plain ascii')) === 'plain ascii', '4b consoleText: UTF-8 · 영문은 그대로');
  ok(typeof ct === 'function' && ct(null) === '' && ct(Buffer.alloc(0)) === '' && ct('이미 글자') === '이미 글자' && typeof ct(Buffer.from([0xFF, 0xFE, 0x41])) === 'string', '4b consoleText: 빈 값 · 글자 · 어느 쪽도 아닌 바이트에도 던지지 않는다');
  const tsrc = fs.readFileSync(path.join(ROOT, 'daemon', 'titler.mjs'), 'utf8'), usrc = fs.readFileSync(path.join(ROOT, 'daemon', 'tutorial.mjs'), 'utf8');
  ok(/consoleText\(/.test(tsrc) && /consoleText\(/.test(usrc) && !/err \+= d/.test(tsrc), '4b 제목 생성기의 오류 글 · 온톨로지 명령의 출력은 consoleText 로 읽는다(바이트를 그대로 글자로 잇지 않는다)');
}

// ---------- 5) 첫 실행 흐름 ----------
{
  const r = makeSoul('flow'); const calls = [];
  const sm = { list: () => [], send: (...a) => calls.push(a), create: (o) => { calls.push(o); return { id: 'sX' }; } };
  const pubs = []; const f = new HandoffFlow({ root: r, stateDir: path.join(r, '_state'), sm, log: () => {}, broadcast: (m) => pubs.push(m) });
  const out = f.runOnce();
  ok(out.state === 'ready' && out.action === 'tutorial' && calls.length === 0, '5 ready = 세션 자동 생성 없음 · 튜토리얼');
  ok(f.info().tutorial.due === true && f.card === null, '5 info.tutorial.due · IRIS Cowork 안내는 아직(튜토리얼과 겹치지 않게)');
  const pr = f.setTutorialPrefs({ gender: 'f', step: 'd12' }), bad = f.setTutorialPrefs({ gender: 'x', step: '../../a' });
  ok(pr.ok && f.info().tutorial.gender === 'f' && f.info().tutorial.step === 'd12' && bad.gender === 'f' && bad.step === 'd12' && f.info().tutorial.due === true, '5 v2.95 취향(성별·보던 쪽) 저장 · 이상한 값은 무시 · 완료로 치지 않음');
  const d = f.finishTutorial({ skipped: false });
  ok(d.ok && fs.existsSync(f.tutorialFile()) && f.info().tutorial.due === false, '5 끝내면 기록 · 다시 안 뜸');
  ok(f.info().tutorial.gender === 'f' && f.info().tutorial.step === 'd12', '5 끝내도 성별·보던 쪽은 그대로(온톨로지 그림·다시 보기)');
  ok(f.card?.kind === 'cowork-prompt' && pubs.at(-1)?.card?.kind === 'cowork-prompt', '5 튜토리얼이 끝난 뒤 IRIS Cowork 안내');
  const r2 = makeSoul('flow-roles'); fs.mkdirSync(path.join(r2, 'R01-교사(Teacher)'));
  const f2 = new HandoffFlow({ root: r2, stateDir: path.join(r2, '_state'), sm, log: () => {} });
  ok(rootHasRoles(r2) && f2.runOnce().action === 'none' && f2.info().tutorial.due === false, '5 이미 R 폴더가 있는 PC = 자동 표시 안 함');
  const src = fs.readFileSync(path.join(ROOT, 'daemon', 'handoff.mjs'), 'utf8');
  ok(!/sm\.create\(|this\.sm\.send\(/.test(src), '5 handoff.mjs 에 세션을 만들거나 보내는 코드가 없다');
}

// ---------- 6) 시험 데몬 + 헤드리스 ----------
const req = createRequire(import.meta.url);
let pw = null;
for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
if (!pw) console.log('SKIP 6절: playwright 없음');
else {
  const mod = await import(pathToFileURL(pw).href); const chromium = (mod.default || mod).chromium;
  const PORT = 3459, capDir = process.env.IRIS_CAPTURE_DIR || '';
  const soulR = makeSoul('e2e');
  const state = path.join(tmp, 'e2e-state'); const mods = path.join(tmp, 'e2e-mods'); fs.mkdirSync(state); fs.mkdirSync(mods);
  const agentsHome = path.join(tmp, 'e2e-home'); fs.mkdirSync(path.join(agentsHome, '.agents', 'skills', 'chs'), { recursive: true }); // 가짜 사용자 폴더(실제 홈을 읽지 않게) + Codex 스킬 하나
  fs.writeFileSync(path.join(agentsHome, '.agents', 'skills', 'chs', 'SKILL.md'), '---\nname: codex-home-skill\ndescription: 코덱스 전용 시험 스킬\n---\n', 'utf8');
  writeJson(path.join(state, 'settings.json'), { voice: { preload: false } }); fs.writeFileSync(path.join(state, 'sessions.json'), '[]', 'utf8');
  const d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, IRIS_ROOT: soulR, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: mods, IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0', IRIS_AGENTS_HOME: agentsHome } });
  let browser;
  try {
    let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(250); try { up = (await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok; } catch {} }
    ok(up, `6 시험 데몬 ${PORT} (영혼 = 임시 폴더)`);
    browser = await chromium.launch();
    const p = await browser.newPage({ viewport: { width: 1360, height: 860 } });
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text()); });
    await p.goto(`http://127.0.0.1:${PORT}/`);
    await p.waitForSelector('#tutorial:not([hidden])', { timeout: 15000 }).catch(() => {});
    const vis0 = await p.locator('#tutorial').isVisible();
    ok(vis0, `6 설치·로그인 끝난 첫 실행 = 튜토리얼 자동 표시${vis0 ? '' : ` — handoff=${JSON.stringify(await (await fetch(`http://127.0.0.1:${PORT}/api/handoff`)).json()).slice(0, 200)} dom=${await p.locator('#tutorial').count()} errs=${errs.join('|').slice(0, 200)}`}`);
    const sessCount = async () => (await (await fetch(`http://127.0.0.1:${PORT}/api/sessions`)).json()).length;
    ok(await sessCount() === 0, '6 세션은 하나도 자동으로 열리지 않았다');
    const shot = async (n) => { if (capDir) { fs.mkdirSync(capDir, { recursive: true }); await p.screenshot({ path: path.join(capDir, `튜토리얼-${n}.png`) }); } };
    // v2.95: 본문 = 연수 덱 그대로(그림자 DOM) + IRIS 장면 3개 · 역할 그림 = 같은 사람 8모습 · × 닫기 · 이어 보기
    const A = `http://127.0.0.1:${PORT}`;
    const deckDir = path.join(ROOT, 'app', 'tutorial', 'deck'), man = JSON.parse(fs.readFileSync(path.join(deckDir, 'manifest.json'), 'utf8'));
    const slidesHtml = fs.readFileSync(path.join(deckDir, 'slides.html'), 'utf8');
    // 2026-11-29 새 튜토리얼 「모두를 위한 에이전트」: 덱 = 손으로 쓴 11쪽(연수 덱 변환을 그만둠) · 14장면 · 장 5개 · 영상 없음 · 어느 직업의 것도 아니게
    ok(man.slides.length === 11 && man.slides.map(s => s.no).join() === '1,2,3,4,5,6,7,8,9,10,11' && (slidesHtml.match(/<section /g) || []).length === 11, `6 덱 = 11쪽(손으로 쓴 「모두를 위한 에이전트」) (${man.slides.length})`);
    const textFiles = fs.readdirSync(deckDir).filter(n => /\.(html|css|json)$/.test(n)).map(n => fs.readFileSync(path.join(deckDir, n), 'utf8')).join('\n');
    const bannedF = path.join(ROOT, 'docs', '공개금지낱말.txt'); // 개인·학교 낱말 목록 = 비공개 docs\ (없으면 기본 2개만)
    const banned = ['avatar', 'QR:card', ...(fs.existsSync(bannedF) ? fs.readFileSync(bannedF, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#')) : [])];
    const hit = banned.filter(w => textFiles.toLowerCase().includes(w.toLowerCase()));
    const deckText = slidesHtml.replace(/<[^>]+>/g, ' ') + ' ' + (slidesHtml.match(/alt="[^"]*"/g) || []).join(' ');
    const SCHOOL = ['교사', '교무', '학교', '학생', '학급', '수업', '학기', '세특', '생기부', '수행평가', '연수', '교육청', '담임']; // 덱의 글과 그림 설명에 한 직업(학교)의 낱말이 없어야 한다
    const sch = SCHOOL.filter(w => deckText.includes(w));
    ok(!hit.length && !sch.length && /모두를 위한/.test(deckText) && /회사원이 맡깁니다/.test(deckText) && /가게 사장이 맡깁니다/.test(deckText) && /일이 아니어도 맡깁니다/.test(deckText), `6 덱 = 개인·기관 낱말 ${banned.length}개 중 0건 · 학교 낱말 0건 · 세 장면(회사원 · 가게 사장 · 가족)${hit.length ? ` (발견 ${hit.length}개)` : ''}${sch.length ? ` (학교 낱말 ${sch.join(',')})` : ''}`);
    const assetOk = []; for (const u of ['deck/deck.css', 'deck/slides.html', 'deck/deck-kr.woff2', ...['tell', 'do', 'think', 'work', 'check'].map(n => `deck/img/${n}.webp`), 'usage.webp', 'people/people.json', ...['m', 'f'].flatMap(g => [...Array(20)].map((_, n) => `people/${g}${n + 1}.webp`))]) { const r = await fetch(`${A}/app/tutorial/${u}`); assetOk.push(r.ok ? '' : u); }
    ok(assetOk.every(x => !x), `6 덱 파일·사람 그림 40장(남녀 20모습) 내보냄 (${assetOk.filter(Boolean).join(',')})`);
    const walkT = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walkT(path.join(dir, e.name)) : [path.join(dir, e.name)]);
    const tFiles = walkT(path.join(ROOT, 'app', 'tutorial')), tBytes = tFiles.reduce((s, f) => s + fs.statSync(f).size, 0);
    ok(!tFiles.some(f => /\.(mp4|webm|mov)$/i.test(f)) && tBytes < 3e6 && !fs.existsSync(path.join(deckDir, 'logo')) && !fs.existsSync(path.join(deckDir, 'qr')) && !fs.existsSync(path.join(deckDir, 'video')), `6 영상 · 회사 로고 · QR 없음 · 튜토리얼 묶음 ${(tBytes / 1e6).toFixed(1)}MB(3MB 안)`);
    const usedImgs = [...new Set([...slidesHtml.matchAll(/src="\/app\/tutorial\/deck\/img\/([\w-]+\.webp)"/g)].map(m => m[1]))].sort(), haveImgs = fs.readdirSync(path.join(deckDir, 'img')).sort();
    ok(usedImgs.length === 5 && usedImgs.join() === haveImgs.join(), `6 덱 그림 5장 = 쪽이 쓰는 것과 폴더에 있는 것이 같음(남은 옛 그림 없음) (${haveImgs.join(',')})`);
    const peopleJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'tutorial', 'people', 'people.json'), 'utf8'));
    ok(Object.keys(peopleJ.people).length === 40 && Object.values(peopleJ.people).every(v => Array.isArray(v.badge) && v.badge[0] > .5 && v.badge[0] < .8 && v.badge[1] > .5 && v.badge[1] < .8), `6 사람 그림 40장 모두 명찰 자리(가슴 오른쪽) 있음 (${Object.entries(peopleJ.people).filter(([, v]) => !v.badge).map(([k]) => k).join(',')})`);
    const bg = await p.evaluate(() => getComputedStyle(document.querySelector('.tu-panel')).backgroundColor);
    ok(bg === 'rgb(249, 250, 255)', `6 판 = 밝은 판(연수 슬라이드 색, 테마와 무관) (${bg})`);
    const brand = await p.evaluate(() => ({ f: getComputedStyle(document.querySelector('.tu-word')).fontFamily, w: getComputedStyle(document.querySelector('#wordmark')).fontFamily, t: [...document.querySelectorAll('.tu-brand > span')].map(e => e.textContent.trim()).filter(Boolean).join(' '), mark: !!document.querySelector('.tu-mark *') }));
    ok(/Segoe Script/.test(brand.f) && brand.f === brand.w && brand.t === 'IRIS 시작하기' && brand.mark, `6 머리 「IRIS」 = 앱 헤더와 같은 마크·글자체 (${brand.f} · ${brand.t} · 마크 ${brand.mark})`);
    const cen = await p.evaluate(() => { const a = document.querySelector('.tu-panel').getBoundingClientRect(), b = document.querySelector('.tu-steps').getBoundingClientRect(); return Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2); });
    const dots = await p.evaluate(() => [...document.querySelectorAll('.tu-steps li')].map(e => e.textContent).join(','));
    ok(cen < 2 && dots === '1시작,2에이전트,3IRIS,4세 장면,5마무리', `6 장 5개 = 판 가운데(어긋남 ${cen.toFixed(1)}px) (${dots})`);
    const pno = () => p.locator('.tu-pno').textContent();
    const onSlide = () => p.evaluate(() => { const s = document.querySelector('.tu-deck')?.shadowRoot?.querySelector('section.slide.on'); return s && !document.querySelector('.tu-deck').hidden ? { no: +s.dataset.no, text: s.textContent.replace(/\s+/g, ' ') } : null; });
    await sleep(600);
    const s1 = await onSlide();
    ok(await pno() === '1 / 14' && s1?.no === 1 && /IRIS 시작하기/.test(s1.text) && /모두를 위한\s*에이전트/.test(s1.text) && !/교사/.test(s1.text) && !(await p.locator('[data-nav="restart"]').isVisible()), `6 첫 장면 = 덱 1쪽(그림자 DOM, 표지 「모두를 위한 에이전트」) · 1 / 14 (${await pno()} · ${s1?.text.slice(0, 40)})`);
    const fit = await p.evaluate(() => { const h = document.querySelector('.tu-deck'), st = h.shadowRoot.getElementById('stage').getBoundingClientRect(), hb = h.getBoundingClientRect(); return { w: st.width, h: st.height, hw: hb.width, hh: hb.height, font: getComputedStyle(h.shadowRoot.querySelector('h1')).fontFamily }; });
    ok(Math.abs(fit.w / fit.h - 16 / 9) < .01 && fit.w <= fit.hw + 1 && fit.h <= fit.hh + 1 && (Math.abs(fit.w - fit.hw) < 2 || Math.abs(fit.h - fit.hh) < 2) && /IRIS Deck KR/.test(fit.font), `6 덱 무대 16:9 를 판에 맞춰 줄임 (${Math.round(fit.w)}×${Math.round(fit.h)} / 판 ${Math.round(fit.hw)}×${Math.round(fit.hh)}) · 글꼴 ${fit.font.split(',')[0]}`);
    ok(await p.evaluate((ws) => { const t = document.querySelector('.tu-deck').shadowRoot.innerHTML.toLowerCase(); return ws.every(w => !t.includes(w.toLowerCase())); }, banned) && (await p.locator('[data-nav="later"]').count()) === 0 && await p.locator('.tu-x').isVisible(), '6 화면의 덱에도 금지 낱말 없음 · 아래 「나중에 하기」 없음 · 오른쪽 위 ×');
    // v2.95.1: 원본 CSS 의 색 변수가 그림자 DOM 안에서 실제로 적용되는지(글꼴 선언 찌꺼기로 :root 색 줄이 통째로 무효 → 파란 장 바탕이 사라져 흰 글자가 안 보였던 결함)
    const vars = await p.evaluate(() => { const h = document.querySelector('.tu-deck'), sr = h.shadowRoot, s1 = sr.querySelector('section.slide.on'), bl = s1.querySelector('.bl'); return { blue: getComputedStyle(h).getPropertyValue('--blue').trim(), bg: getComputedStyle(s1).backgroundColor, accent: bl ? getComputedStyle(bl).color : '', css: sr.querySelector('style').textContent.slice(0, 12) }; });
    ok(vars.blue === '#2149EF' && vars.bg === 'rgb(249, 250, 255)' && vars.accent === 'rgb(33, 73, 239)' && vars.css === ':host{--blue', `6 덱 색 변수 적용(--blue ${vars.blue} · 바탕 ${vars.bg} · 강조 글자 ${vars.accent})`);
    await shot('01');
    await p.keyboard.press('ArrowRight'); await sleep(300);
    ok(await pno() === '2 / 14' && (await onSlide())?.no === 2 && /묻는 것과 맡기는 것은/.test((await onSlide()).text) && await p.locator('[data-nav="restart"]').isVisible(), '6 → 키 = 다음 쪽(2쪽 「묻는 것과 맡기는 것은 무엇이 다른가」) · 「처음부터」 보임');
    await p.keyboard.press('ArrowLeft'); await sleep(200);
    ok(await pno() === '1 / 14', '6 ← 키 = 앞 쪽');
    await p.locator('.tu-steps li[data-chap="agent"]').click(); await sleep(1600);
    const cob = await p.evaluate(() => { const h = document.querySelector('.tu-deck'), s = h.shadowRoot.querySelector('section.slide.on'); const em = s.querySelector('.eyebrow em'); return { no: +s.dataset.no, cls: s.className, bg: getComputedStyle(s).backgroundColor, host: h.classList.contains('blue'), em: em ? [getComputedStyle(em).color, getComputedStyle(em).backgroundColor] : null }; });
    ok(cob.no === 2 && /cobalt/.test(cob.cls) && cob.bg === 'rgb(33, 73, 239)' && cob.host, `6 파란 쪽(2쪽 물음) = 파란 바탕 위 흰 글자 · 무대 밖 여백도 파랑 (${cob.bg} · 여백 ${cob.host})`);
    await shot('02');
    for (const n of [3, 4]) { await p.locator('[data-nav="next"]').click(); await sleep(2400); await shot(String(n).padStart(2, '0')); } // 4쪽의 돌아오는 화살표가 다 그려진 뒤에 찍는다
    // 4쪽 = 세 걸음이 도는 고리(2026-11-30 사용자 지정 "루프로 표현할 것"): 카드 사이 화살표 둘 + 셋째에서 첫째로 돌아오는 화살표 + 「되풀이」
    const loop4 = await p.evaluate(() => { const s = document.querySelector('.tu-deck').shadowRoot.querySelector('section.slide.on'), c = [...s.querySelectorAll('.steps .card')].map(e => e.getBoundingClientRect()), g = [...s.querySelectorAll('.steps .go')].map(e => e.getBoundingClientRect()), ln = s.querySelector('.back .ln'), b = ln?.getBoundingClientRect(), mid = (r) => (r.left + r.right) / 2;
      return { cards: c.length, between: g.length === 2 && g[0].left > c[0].right - 2 && g[0].right < c[1].left + 2 && g[1].left > c[1].right - 2 && g[1].right < c[2].left + 2, back: !!b && b.top >= c[2].bottom - 2 && Math.abs(b.right - mid(c[2])) < 8 && Math.abs(b.left - mid(c[0])) < 8, drawn: ln ? getComputedStyle(ln).strokeDashoffset : '', head: !!s.querySelector('.back .hd'), say: s.querySelector('.again')?.textContent || '' }; });
    ok(loop4.cards === 3 && loop4.between && loop4.back && parseFloat(loop4.drawn) === 0 && loop4.head && /되풀이/.test(loop4.say), `6 4쪽 = 고리(카드 사이 화살표 둘 · 확인에서 생각으로 돌아오는 화살표 · 「${loop4.say}」) ${JSON.stringify({ between: loop4.between, back: loop4.back, drawn: loop4.drawn })}`);
    const imgs4 = await p.evaluate(() => [...document.querySelector('.tu-deck').shadowRoot.querySelectorAll('section.slide.on img')].map(i => i.complete && i.naturalWidth > 0));
    ok((await onSlide())?.no === 4 && imgs4.length === 3 && imgs4.every(Boolean), `6 4쪽 = 그림 카드 세 장이 모두 그려짐 (${imgs4.join()})`);
    await p.locator('.tu-steps li[data-chap="iris"]').click(); await sleep(900);
    const s5 = await onSlide(); await shot('05');
    ok(s5?.no === 5 && await pno() === '5 / 14' && /에이전트 작업대/.test(s5.text), `6 장 원 누르기 = 그 장 첫 쪽(IRIS = 5쪽) (${s5?.no})`);
    await p.locator('[data-nav="next"]').click(); await sleep(900);
    const s6 = await onSlide(); await shot('06');
    ok(s6?.no === 6 && /무료이고 소스가 열려 있습니다/.test(s6.text) && /읽은 내용만 그 AI 회사로 갑니다/.test(s6.text) && !banned.some(w => s6.text.toLowerCase().includes(w.toLowerCase())), '6 6쪽 = IRIS는 무료 · 두뇌는 내 계정 · 내 파일에서 무엇이 나가는지 밝힘');
    ok(await p.evaluate(() => ['scenes', 'end'].every(c => document.querySelector(`.tu-steps li[data-chap="${c}"]`).classList.contains('lock'))), '6 폴더를 만들기 전 = 세 장면·마무리 장 원 잠김');
    await p.locator('.tu-steps li[data-chap="scenes"]').click(); await sleep(200);
    ok((await onSlide())?.no === 6, '6 잠긴 장 원은 눌러도 건너뛰지 않음');
    await p.locator('[data-nav="next"]').click(); await sleep(900); await shot('07');
    ok((await onSlide())?.no === 7 && /온톨로지/.test((await onSlide()).text) && /레퍼런스/.test((await onSlide()).text) && /도구/.test((await onSlide()).text) && !/연장/.test((await onSlide()).text), '6 7쪽 = 일을 잘하게 하는 세 가지(온톨로지 · 레퍼런스 · 도구 — 2026-11-30 사용자 지정 "명칭을 정확하게")');
    // 7쪽 = 그림 대신 실제 예시(2026-11-30 사용자 지정): 일할 자리 = 폴더 나무 · 지난 자료 = 폴더 안의 지난 파일 · 연장 = 들어 있는 도구(아이콘이 실제로 그려짐)
    const ex7 = await p.evaluate(() => { const s = document.querySelector('.tu-deck').shadowRoot.querySelector('section.slide.on'), ex = [...s.querySelectorAll('.card .ex')]; return { n: ex.length, tree: ex[0]?.querySelectorAll('.tr').length, levels: ['R01-', 'D01-', 'P01-', 'P02-'].every(k => (ex[0]?.textContent || '').includes(k)), files: ex[1]?.querySelectorAll('.tr.f').length, old: /레퍼런스/.test(ex[1]?.querySelector('em.old')?.textContent || ''), kit: [...(ex[2]?.querySelectorAll('.kit img') || [])].map(i => i.complete && i.naturalWidth > 0), names: [...(ex[2]?.querySelectorAll('.kit b') || [])].map(e => e.firstChild.textContent.trim()).join(','), ids: [...(ex[2]?.querySelectorAll('.kit small') || [])].map(e => e.textContent.trim().split(' ')[0]), fit: [...(ex[2]?.querySelectorAll('.kit span') || [])].every(t => { const a = t.getBoundingClientRect(); return [...t.querySelectorAll('b, small')].every(x => x.getBoundingClientRect().right <= a.right + 1); }), pics: s.querySelectorAll('img[src*="/deck/img/"]').length }; });
    ok(ex7.n === 3 && ex7.tree === 5 && ex7.levels && ex7.files === 4 && ex7.old && ex7.kit.length === 6 && ex7.kit.every(Boolean) && ex7.fit && ex7.pics === 0, `6 7쪽 = 실제 예시(폴더 나무 ${ex7.tree}줄 · 지난 파일 ${ex7.files}개 · 도구 타일 6개의 그림 · 글자가 타일 안에)`);
    // 「연장」 = 정확한 이름으로(2026-11-30 사용자 지정 "한글 MCP가 정확하게 맞는거지... 정확하게 표기바람"): 프로그램 이름(한글 · 워드)이 아니라 MCP 이름 + 실제 서버 이름, 그리고 설치 패키지가 넣어 주는 기본 도구(카탈로그 base.mcp)에 있는 것만
    const baseMcp = JSON.parse(fs.readFileSync(path.join(ROOT, 'daemon', 'tools-catalog.json'), 'utf8')).base.mcp;
    ok(ex7.names === '한글 MCP,워드 MCP,엑셀 MCP,파워포인트 MCP,PDF MCP,Playwright MCP' && ex7.ids.join() === 'hwp-automation,word-automation,excel-automation,ppt-automation,pdf-automation,playwright' && ex7.ids.every(id => baseMcp.includes(id)), `6 7쪽 연장 = MCP 이름 + 실제 서버 이름(모두 기본 도구 목록에 있음) (${ex7.names} · ${ex7.ids.join()})`);
    await p.locator('[data-nav="next"]').click(); await sleep(300);
    // 내 폴더(7쪽 뒤): 성별 → 역할 카드(× 빼기 · + 추가) → 폴더 나무 → 확인 창 → 승인해야 「다음」
    ok(await pno() === '8 / 14' && await p.locator('.tu-deck').isHidden() && (await p.locator('.tu-gpick .tu-gcard').count()) === 2, `6 7쪽 다음 = 내 폴더 · 성별 먼저(남성·여성) (${await pno()})`);
    ok(await p.locator('[data-nav="next"]').isDisabled() && await p.locator('.tu-gate').isVisible(), '6 내 폴더: 폴더를 만들기 전엔 「다음」 잠김 + 안내');
    await p.keyboard.press('ArrowRight'); await sleep(150);
    ok(await pno() === '8 / 14', '6 → 키로도 잠금을 넘지 못함');
    await shot('27-gender');
    await p.locator('.tu-gcard[data-gender="m"]').click(); await sleep(500);
    const cardsM = await p.evaluate(() => [...document.querySelectorAll('.tu-rg .tu-rc[data-role] .ps-img')].map(i => i.getAttribute('src').split('/').pop()).join(','));
    ok(cardsM === 'm1.webp,m2.webp,m3.webp,m4.webp,m5.webp' && (await p.locator('[data-act="add-role"]').count()) === 1, `6 남성 = 역할 순서대로 같은 사람 1~5번 모습 + 「+ 역할 추가」 (${cardsM})`);
    await shot('27-roles');
    const roleNames = await p.evaluate(() => [...document.querySelectorAll('.tu-rg .tu-rc[data-role] .ps-name')].map(e => e.textContent).join(','));
    ok(roleNames === '개발자,교사,연구자,직장인,학생', `6 역할 목록 = 가나다순(어느 직업도 앞세우지 않음) (${roleNames})`);
    ok((await p.locator('.tu-rc[data-role="0"] .ps-name').textContent()) === '개발자' && await p.evaluate(() => { const n = document.querySelector('.tu-rc[data-role="0"] .ps-name').getBoundingClientRect(), im = document.querySelector('.tu-rc[data-role="0"] .ps-img').getBoundingClientRect(); const cx = (n.left + n.right) / 2 - im.left; return cx > im.width * .5 && cx < im.width * .8; }), '6 이름표 = 그림의 명찰 자리(가슴 오른쪽)에 역할 이름');
    await p.locator('.tu-gsw [data-gender="f"]').click(); await sleep(400);
    ok(/f1\.webp/.test(await p.locator('.tu-rc[data-role="0"] .ps-img').getAttribute('src')) && JSON.parse(fs.readFileSync(path.join(state, 'tutorial.json'), 'utf8')).gender === 'f', '6 머리의 「여성」 = 그림이 여성으로 · state\\tutorial.json 에 저장');
    await p.locator('.tu-gsw [data-gender="m"]').click(); await sleep(300);
    await p.locator('[data-rx="4"]').click(); await sleep(100);
    const afterX = await p.locator('.tu-rc[data-role]').count(), toast = await p.locator('.tu-toast').textContent().catch(() => '');
    await p.locator('[data-act="undo"]').click(); await sleep(100);
    ok(afterX === 4 && /학생/.test(toast) && (await p.locator('.tu-rc[data-role]').count()) === 5, `6 × = 그 역할 빼기 → 「되돌리기」 (${afterX}장 · ${toast.trim()})`);
    await p.locator('[data-act="add-role"]').click(); await sleep(100);
    ok(/디자이너/.test(await p.locator('#tu-newrole').getAttribute('placeholder')), '6 역할 이름 칸의 예시 = 직업과 무관한 낱말');
    await p.locator('#tu-newrole').fill('디자이너'); await p.locator('#tu-newrole').press('Enter'); await sleep(250);
    ok(await p.locator('.tu-tree').isVisible() && (await p.locator('[data-k="r"]').inputValue()) === '디자이너' && /\(Designer\)/.test(await p.locator('.tu-tr.lv1 .tu-ten').textContent()) && (await p.locator('#tu-me .ps-name').textContent()) === '디자이너' && /m6\.webp/.test(await p.locator('#tu-me .ps-img').getAttribute('src')), '6 + 역할 추가 = 이름 칸 → Enter → 폴더 나무(6번째 역할 = 6번 모습, 이름표 = 새 이름)');
    await shot('27-new-role');
    await p.locator('[data-act="rm-role"]').click(); await sleep(200);
    ok((await p.locator('.tu-rc[data-role]').count()) === 5 && /디자이너/.test(await p.locator('.tu-toast').textContent().catch(() => '')), '6 나무 안 「이 역할 빼기」 = 역할 목록으로 + 되돌리기');
    // 영어 사전: 뜻이 여럿인 말은 직업과 무관한 쪽으로(2026-11-29 — 「업무」가 School Affairs 로 붙던 것)
    await p.locator('.tu-rc[data-role="3"]').click(); await sleep(250);
    await p.locator('[data-q="업무"]').click(); await sleep(150);
    const workEn = await p.locator('#tu-tree .tu-tr.lv2 .tu-ten').first().textContent();
    ok((await p.locator('[data-k="r"]').inputValue()) === '직장인' && workEn === '(Work)', `6 직장인의 「업무」 = (Work) — 학교 뜻의 영어가 붙지 않음 (${workEn})`);
    await p.locator('[data-rm="d.0"]').click(); await sleep(100); await p.locator('[data-act="grid"]').click(); await sleep(150);
    await p.locator('[data-act="add-role"]').click(); await p.locator('#tu-newrole').fill('임시'); await p.locator('#tu-newrole').press('Enter'); await sleep(200);
    await p.keyboard.press('Escape'); await sleep(150);
    ok(await p.locator('#tutorial').isVisible() && (await p.locator('.tu-rc[data-role]').count()) === 6, '6 Esc = 나무 → 역할 카드로(튜토리얼은 그대로)');
    await p.locator('[data-rx="5"]').click(); await sleep(100);
    await p.locator('.tu-rc[data-role="1"]').click(); await sleep(250);
    ok((await p.locator('[data-k="r"]').inputValue()) === '교사' && /\(Teacher\)/.test(await p.locator('.tu-tr.lv1 .tu-ten').textContent()), '6 「교사」 카드 = 교사 폴더 나무 · 영어는 자동(Teacher)');
    ok((await p.locator('#tutorial input[data-k$=".en"], #tutorial [data-k="r.en"]').count()) === 0, '6 영어 입력칸 없음(사용자에게 묻지 않음)');
    await p.locator('[data-q="수업"]').click(); await p.locator('[data-q="담임"]').click(); await sleep(100);
    await p.locator('[data-add="p.0"]').click(); await p.keyboard.type('물리학'); await p.locator('[data-k="per.0.0"]').selectOption({ index: 4 }); // 기간 = 없음 · 올해 · 내년 · 1학기 · 2학기(연도 먼저)
    await p.locator('[data-add="p.0"]').click(); await p.keyboard.type('과학탐구실험');
    await p.locator('[data-k="p.0.1"]').press('1'); await p.locator('[data-k="p.0.1"]').press('Backspace'); // 숫자 키가 확인 카드로 새지 않고 입력칸에만
    ok(await p.evaluate(() => [...document.querySelectorAll('#tutorial [class]')].every(e => !e.classList.contains('sub'))), '6 튜토리얼이 전역 클래스 .sub(보조 작업 서랍)를 쓰지 않음');
    await sleep(700);
    const treeTxt = (await p.locator('#tu-tree').textContent()).replace(/\s+/g, ' ');
    const ens = await p.evaluate(() => [...document.querySelectorAll('#tu-tree .tu-tr.lv3 .tu-ten')].map(e => e.textContent));
    ok(/R01-/.test(treeTxt) && /D01-/.test(treeTxt) && /D02-/.test(treeTxt) && /P02-/.test(treeTxt) && ens[0] === '(Physics)' && ens[1] === '', `6 나무 = 실제 번호(R01·D01·P02) · 사전에 있는 말만 영어, 없으면 생략 (${ens.join(',')})`);
    ok(/눌러서 고치기/.test(await p.locator('.tu-howto').textContent()), '6 사용법 띠(눌러서 고치기·더하기·빼기)');
    await shot('27-build');
    await p.locator('#tu-make').click(); await sleep(200);
    const mlist = await p.locator('.tu-mlist').textContent().catch(() => '');
    ok(/이대로 폴더를 만들까요/.test(await p.locator('.tu-mbox').textContent().catch(() => '')) && /P01-물리학\(Physics\) 〖\d{4}년\.2학기〗/.test(mlist) && /P02-과학탐구실험/.test(mlist), `6 「폴더 만들기」 = 확인 창(만들어질 폴더 이름 전체) (${mlist.replace(/\s+/g, ' ').slice(0, 90)})`);
    await shot('27-confirm');
    await p.locator('[data-m="no"]').click(); await sleep(100);
    ok(!(await p.locator('.tu-modal').count()) && !fs.existsSync(path.join(soulR, 'R01-교사(Teacher)')) && await p.locator('[data-nav="next"]').isDisabled(), '6 「다시 고칠래요」 = 아무것도 만들지 않음 · 「다음」 그대로 잠김');
    await p.locator('#tu-make').click(); await sleep(150); await p.locator('[data-m="yes"]').click();
    await p.waitForSelector('#tu-made', { timeout: 30000 }).catch(() => {});
    ok(/새 폴더 5개를 만들었습니다/.test(await p.locator('#tu-made').textContent().catch(() => '')) && !(await p.locator('[data-nav="next"]').isDisabled()), '6 「이대로 만들기」 = 새 폴더 5개 · 「다음」 열림');
    ok((await p.locator('#tu-made [data-open]').getAttribute('data-open').catch(() => '')) === 'R01-교사(Teacher)', '6 v2.96 만든 뒤 「폴더 열기」 = 새 역할 폴더(탐색기는 시험에서 누르지 않음)');
    const pDir = fs.readdirSync(path.join(soulR, 'R01-교사(Teacher)', 'D01-수업(Teaching)'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort();
    ok(/^P01-물리학\(Physics\) 〖\d{4}년\.2학기〗$/.test(pDir[0]) && pDir[1] === 'P02-과학탐구실험' && fs.existsSync(path.join(soulR, 'R01-교사(Teacher)', 'D01-수업(Teaching)', pDir[0], 'AGENTS.md')), `6 디스크에 실제 폴더 + 규칙 메모 (${pDir.join(' | ')})`);
    await shot('27-made');
    await p.locator('[data-k="p.0.1"]').press('End'); await p.keyboard.type('x'); await sleep(100);
    const warned = await p.locator('.tu-bbar.warn').count(), relock = await p.locator('[data-nav="next"]').isDisabled();
    await p.keyboard.press('Backspace'); await sleep(600);
    await p.locator('#tu-make').click(); await sleep(150); await p.locator('[data-m="yes"]').click(); await p.waitForSelector('#tu-made', { timeout: 30000 }).catch(() => {});
    ok(warned === 1 && relock && /모두 이미 있습니다/.test(await p.locator('#tu-made').textContent().catch(() => '')) && !(await p.locator('[data-nav="next"]').isDisabled()), '6 만든 뒤 고치면 노란 띠 + 「다음」 다시 잠김 → 다시 승인하면 열림(이미 있는 폴더는 그대로)');
    await p.locator('[data-nav="next"]').click(); await sleep(300);
    await sleep(700);
    const s8 = await onSlide(); await shot('08');
    const tree8 = await p.evaluate(() => { const s = document.querySelector('.tu-deck').shadowRoot.querySelector('section.slide.on'); return { rows: s.querySelectorAll('.tree .tr').length, sel: s.querySelector('.tree .tr.sel')?.textContent || '', made: s.querySelectorAll('.tree .tr.new').length, old: s.querySelectorAll('.tree em.old').length }; });
    ok(s8?.no === 8 && await pno() === '9 / 14' && /회사원이 맡깁니다/.test(s8.text) && !(await p.evaluate(() => document.querySelector('.tu-steps li[data-chap="scenes"]').classList.contains('lock'))), '6 다음 = 8쪽 첫 장면(회사원의 보고서) · 세 장면 장 잠금 풀림');
    ok(tree8.rows === 8 && /P02-고객 초청 행사/.test(tree8.sel) && /여기서 맡김/.test(tree8.sel) && tree8.made === 1 && tree8.old === 1, `6 장면 쪽 = 폴더 나무(고른 폴더 「여기서 맡김」 · 지난 자료 · 새로 만듦) (${tree8.rows}줄 · ${tree8.sel.trim()})`);
    await p.locator('[data-nav="next"]').click(); await sleep(900); await shot('09');
    ok((await onSlide())?.no === 9 && /가게 사장이 맡깁니다/.test((await onSlide()).text), '6 9쪽 = 가게 사장의 지출표');
    await p.locator('[data-nav="next"]').click(); await sleep(900); await shot('10');
    ok((await onSlide())?.no === 10 && /일이 아니어도 맡깁니다/.test((await onSlide()).text), '6 10쪽 = 가족 여행(일이 아니어도)');
    await p.locator('.tu-steps li[data-chap="end"]').click(); await sleep(400); await shot('usage');
    ok(await pno() === '12 / 14' && await p.locator('.tu-deck').isHidden(), `6 마무리 장 = IRIS 사용법부터(10쪽 뒤) (${await pno()})`);
    // 사용법 = 실제 화면 캡처 · 누르면 크게 보기, Esc 는 크게 보기만 닫는다
    await p.locator('.tu-pic.shot').click(); await sleep(150);
    const zoomed = await p.locator('.tu-zoom').isVisible();
    await p.keyboard.press('Escape'); await sleep(150);
    ok(zoomed && !(await p.locator('.tu-zoom').isVisible()) && await p.locator('#tutorial').isVisible() && /여러 에이전트/.test(await p.locator('.tu-text h2').textContent()), '6 10쪽 다음 = IRIS 사용법 캡처 · 크게 보기 → Esc = 크게 보기만 닫힘');
    await p.locator('[data-nav="next"]').click(); await sleep(900);
    const s11 = await onSlide(); await shot('11');
    ok(s11?.no === 11 && /이제 첫 대화를/.test(s11.text) && /무엇을\s*·\s*어떤 자료로\s*·\s*어떤 모양으로/.test(s11.text) && /먼저 확인하세요/.test(s11.text) && await p.evaluate(() => document.querySelector('.tu-deck').classList.contains('blue')), '6 사용법 다음 = 11쪽 마무리(맡길 때 말할 세 가지 · 개인정보 · 비공개 자료 확인)');
    await p.locator('[data-nav="next"]').click(); await sleep(250); await shot('finish');
    const fin = await p.evaluate(() => ({ h: document.querySelector('.tu-text h2').textContent, icons: [...document.querySelectorAll('.tu-icons b')].map(b => b.textContent).join(','), imgs: [...document.querySelectorAll('.tu-art img')].map(i => i.complete && i.naturalWidth > 0) }));
    ok(/첫 요청/.test(fin.h) && fin.icons === '온톨로지,레퍼런스,도구' && fin.imgs.length === 1 && fin.imgs[0], `6 마지막 장면 = 일하는 IRIS 그림 한 장 + 세 가지(온톨로지 · 레퍼런스 · 도구)를 글로 (${fin.icons})`);
    ok(await pno() === '14 / 14' && (await p.locator('#tu-fc-agent').inputValue()) === 'codex' && /물리학/.test(await p.locator('#tu-fc-folder').inputValue()) && await p.locator('[data-nav="next"]').isHidden(), '6 마지막 = 「첫 대화 해 보기」: 주도 에이전트(코덱스) · 방금 만든 폴더');
    await p.keyboard.press('Escape'); await sleep(150);
    ok(await p.locator('#tutorial').isVisible(), '6 Esc 는 튜토리얼을 닫거나 작업 중단으로 새지 않는다');
    await p.locator('[data-act="first"]').click();
    await p.waitForSelector('#tutorial[hidden]', { state: 'attached', timeout: 20000 }).catch(async () => { await p.locator('[data-act="first-anyway"]').click().catch(() => {}); await p.waitForSelector('#tutorial[hidden]', { state: 'attached', timeout: 8000 }).catch(() => {}); });
    ok(!(await p.locator('#tutorial').isVisible()), '6 첫 대화 해 보기 → 튜토리얼 닫힘');
    const ta = await p.locator('#composer-text').inputValue();
    ok(/이 폴더에서 무엇을 하면 좋을지/.test(ta) && /물리학/.test(await p.locator('#folder-name').textContent()), '6 입력창에 예시 문장 + 폴더 선택(보내기는 사용자)');
    ok(await sessCount() === 0, '6 그래도 세션은 자동으로 열리지 않았다');
    const tj = JSON.parse(fs.readFileSync(path.join(state, 'tutorial.json'), 'utf8'));
    ok(tj.skipped === false && tj.gender === 'm' && tj.step === 'finish', `6 완료 기록(state\\tutorial.json) · 성별 m · 보던 쪽 = finish (${tj.gender}/${tj.step})`);
    await shot('after');
    await p.reload(); await sleep(2000);
    ok(!(await p.locator('#tutorial').isVisible()), '6 다시 열어도 튜토리얼은 다시 뜨지 않는다');
    // ---------- 7) 설정: 묶음 8개 · 열쇠 카드 세 장 · 온톨로지 그래프 · 도구 · 튜토리얼 다시 보기 ----------
    const navOrder = await p.evaluate(() => [...document.querySelectorAll('#st-nav .st-nav-i')].map(b => b.dataset.pane).join(','));
    ok(navOrder === 'design,session,ontology,tools,planner,mods,account,about,feedback', `7 목차 9묶음 순서 (${navOrder})`); // v2.105: 의견 보내기 · 플래너 · 2026-11-25: 「알림」(notify)을 「알림 · 플래너」(planner)에 합침
    // 2026-11-25: 계정 · 보안을 열면 화면이 데몬에 상태를 새로 묻는다(fresh=1) — 그 답이 온 뒤에 시험용 상태를 넣는다(먼저 넣으면 데몬의 답이 덮는다)
    await p.evaluate(() => Settings.show('account')); await sleep(900);
    await p.evaluate(() => Settings.setAuth({ available: true, info: { checkedAt: new Date().toISOString(), items: [
      { id: 'iris', group: 'iris', label: 'IRIS 창', name: 'iris', provider: 'claude', level: 'ok', daysLeft: 300, longKey: true },
      { id: 'c1', group: 'relay', label: 'claude-a', name: 'a', provider: 'claude', level: 'soon', daysLeft: 2 },
      { id: 'c2', group: 'relay', label: 'claude-b', name: 'b', provider: 'claude', level: 'ok', daysLeft: 20 }] } }));
    await sleep(300);
    const cards = await p.evaluate(() => [...document.querySelectorAll('#st-auth .auth-card')].map(c => `${c.dataset.kind}:${c.querySelectorAll('.auth-row').length}:${c.querySelector('.auth-empty') ? 'empty' : ''}`).join(','));
    // 2026-11-23: 이 PC 에 agy 가 있으면 넷째 카드 「Antigravity 로그인」(줄 하나)이 맨 뒤에 붙는다 — 그 밖의 세 장은 그대로여야 한다
    // 2026-11-27 화면 잠금: 시험 데몬에는 열쇠가 없어 잠겨 있다 → 넷째 카드는 계정 줄 · 단추 없이 「곧 열립니다」 한 줄(antigravity:0:empty). 앞의 세 장은 그대로다.
    ok(cards === 'iris:1:,claude:2:,codex:0:empty,antigravity:0:empty', `7 계정·보안 = 열쇠 카드 세 장 + 잠긴 안티그래비티 카드(줄 0 · 안내 한 줄), 빈 카드는 안내 (${cards})`);
    ok(await p.evaluate(() => { const c = document.querySelector('#st-auth .auth-card[data-kind="antigravity"]'); return !!c && c.dataset.locked === '1' && /곧 열립니다/.test(c.textContent) && !c.querySelector('button'); }), '7 잠긴 안티그래비티 카드 = 「곧 열립니다」 · 단추 없음');
    ok(/대시보드에서 추가/.test(await p.locator('#st-auth .auth-card[data-kind="codex"]').textContent()), '7 Codex 0개 = "계정 없음 — 대시보드에서 추가"');
    await p.locator('#st-auth-act').isVisible().then(v => ok(v, '7 머리 「다시 확인」은 카드 밖에 그대로'));
    await shot('s-account');
    // 온톨로지: 처음엔 그래프 파일 없음 안내 → (이 PC 의 실제 크기 그래프가 있으면 사본으로) 그리기·검색·선택
    await p.locator('#st-nav [data-pane="ontology"]').click(); await sleep(600);
    ok(/그래프 파일이 없습니다/.test(await p.locator('#st-onto').textContent()), '7 온톨로지: 그래프 없으면 안내 한 줄');
    // 실제 크기 시험용 그래프 = IRIS_GRAPH_SAMPLE(영혼 폴더) 또는 이 저장소 위쪽에서 처음 만나는 _ontology\graph.json(개발 PC). 없으면 작은 가짜 그래프.
    let realGraph = process.env.IRIS_GRAPH_SAMPLE ? path.join(process.env.IRIS_GRAPH_SAMPLE, '_ontology', 'graph.json') : '';
    for (let d = path.dirname(ROOT); !realGraph && d !== path.dirname(d); d = path.dirname(d)) { const g = path.join(d, '_ontology', 'graph.json'); if (fs.existsSync(g)) realGraph = g; }
    const big = !!realGraph && fs.existsSync(realGraph);
    if (big) { fs.mkdirSync(path.join(soulR, '_ontology'), { recursive: true }); fs.copyFileSync(realGraph, path.join(soulR, '_ontology', 'graph.json')); } // 읽기만(사본은 임시 영혼 안, 끝나면 함께 지움)
    else writeJson(path.join(soulR, '_ontology', 'graph.json'), { generated: '2026-10-20T09:00:00', nodes: { r: { type: 'role', path: 'R01-교사(Teacher)' }, d: { type: 'domain', path: 'R01-교사(Teacher)/D01-수업(Teaching)' }, p: { type: 'project', path: 'R01-교사(Teacher)/D01-수업(Teaching)/P01-물리학' }, d2: { type: 'domain', path: 'R01-교사(Teacher)/D02-담임(Homeroom)', lifecycle: 'dormant' } }, edges: [{ from: 'p', rel: 'canonical', to: 'd2' }] });
    // v2.91: 구조 = 역할 캐릭터 격자 → 고르면 트리 · 관계 = 나무 밖 관계 그래프(설계 = docs\설계-온톨로지분신-2026-10-20.md)
    const t0 = Date.now();
    await p.locator('#on-rebuild').click();
    await p.waitForSelector('#st-onto .ps-fig[data-role]', { timeout: 20000 }).catch(() => {});
    const drawMs = Date.now() - t0;
    const api = JSON.parse(await (await fetch(`http://127.0.0.1:${PORT}/api/ontology/graph`)).text());
    const apiRoles = api.nodes.filter(n => n.type === 'role' || !n.parent).sort((a, b) => a.path.localeCompare(b.path, 'ko'));
    const kidsOf = (id) => api.nodes.filter(n => n.parent === id);
    const nFig = await p.locator('#st-onto .ps-fig[data-role]').count();
    ok(nFig > 0 && nFig === apiRoles.length, `7 격자 캐릭터 ${nFig}명 = 역할 ${apiRoles.length}개${big ? ' (이 PC 그래프 사본)' : ''}`);
    const badge = await p.locator(`#st-onto .ps-fig[data-role="${apiRoles[0].id}"] .ps-name`).textContent();
    const wantBadge = await p.evaluate((name) => OntologyView._short({ name }, 10), apiRoles[0].name);
    ok(badge === wantBadge, `7 명찰 = 역할 이름 (${badge})`);
    ok(/그래프 도구\(_ontology\)가 없어/.test(await p.locator('#on-status').textContent()), '7 「다시 그리기」: 도구 없는 영혼이면 이유를 말하고 지금 그래프를 보여 줌');
    ok(drawMs < 6000, `7 다시 그리기→그림 ${drawMs}ms (6초 안)`);
    await shot('s-ontology');
    // 영역이 가장 많은 역할을 고른다(이 PC = 저자, 접어서 시작) — 영역이 3개 이하인 역할은 펼쳐서 시작
    const bigRole = apiRoles.slice().sort((a, b) => kidsOf(b.id).length - kidsOf(a.id).length)[0];
    await p.locator(`#st-onto .ps-fig[data-role="${bigRole.id}"]`).click();
    await p.waitForSelector('#ot-tree', { timeout: 5000 }).catch(() => {}); await sleep(1300);
    const top = kidsOf(bigRole.id), rows0 = await p.locator('#ot-tree .ot-row').count();
    const startOpen = top.length <= 3 ? top.reduce((s, d) => s + kidsOf(d.id).length, 0) : 0;
    ok(rows0 === top.length + startOpen && /← 모든 역할/.test(await p.locator('#st-onto').textContent()), `7 고르면 트리: 첫 단 ${top.length}줄${startOpen ? ` + 펼친 ${startOpen}줄` : '(접힌 채)'} = ${rows0}`);
    ok(await p.locator('#ot-me.ps-turned').count() === 1, '7 걸어간 뒤 캐릭터가 트리 쪽으로 몸을 돌림');
    await shot('s-ontology-tree');
    const dWith = top.find(d => kidsOf(d.id).length > 0);
    if (dWith && top.length > 3) {
      await p.locator(`#ot-tree .ot-row[data-row="${dWith.id}"]`).click(); await sleep(150);
      ok((await p.locator('#ot-tree .ot-row').count()) === rows0 + kidsOf(dWith.id).length, `7 영역 누르기 = 펼침(+${kidsOf(dWith.id).length}줄)`);
      await p.locator(`#ot-tree .ot-row[data-row="${dWith.id}"]`).press('Enter'); await sleep(150);
      ok((await p.locator('#ot-tree .ot-row').count()) === rows0, '7 그 줄에서 Enter = 다시 접힘');
    }
    await p.keyboard.press('Escape'); await sleep(200);
    ok((await p.locator('#st-onto .ps-fig[data-role]').count()) === nFig && await p.locator('#settings').isVisible(), '7 Esc = 격자로 돌아감(설정 서랍은 그대로)');
    await p.locator('#on-q').fill('물리'); await p.locator('#on-q').press('1'); await p.locator('#on-q').press('Backspace'); await sleep(150);
    const nHit = api.nodes.filter(n => n.path.toLowerCase().includes('물리')).length, nRes = await p.locator('#on-res .on-r').count();
    ok(nHit > 0 && nRes === Math.min(30, nHit) && new RegExp(`${nHit}개`).test(await p.locator('#on-hits').textContent()), `7 검색 = 일치 ${nHit}개, 목록 ${nRes}줄(숫자 키는 입력칸에만)`);
    await p.locator('#on-q').press('Enter'); await sleep(600);
    const firstHit = api.nodes.find(n => n.path.toLowerCase().includes('물리'));
    ok((await p.locator(`#ot-tree .ot-row.sel[data-row="${firstHit.id}"]`).count()) === 1 && await p.locator('#on-res').isHidden(), '7 Enter = 그 역할로 가서 그 줄을 펼쳐 고름');
    await shot('s-ontology-sel');
    await p.locator('#on-q').press('Escape'); await sleep(150);
    ok((await p.locator('#on-q').inputValue()) === '' && await p.locator('#ot-tree').isVisible(), '7 검색칸 Esc = 검색만 지움(트리는 그대로)');
    // 관계 화면(v2.92): 문장 카드 — 종류 탭 · 「A」 ──화살표── 「B」 + 한 문장 · 형제는 묶음 카드
    await p.locator('#st-onto [data-mode="relation"]').click(); await sleep(400);
    const relKinds = [...new Set(api.links.map(l => l.rel))];
    const nPair = api.links.filter(l => l.rel !== 'sibling_group').length;
    const nCards = await p.locator('#st-onto .rl-card').count(), nTabs = await p.locator('#st-onto .rl-tabs [data-kind]').count();
    ok(nTabs === relKinds.length + 1 && nCards >= nPair && nCards > 0, `7 관계 화면 = 종류 탭 ${nTabs - 1}개 + 「모두」 · 카드 ${nCards}장(방향 있는 관계 ${nPair}개 + 형제 묶음)`);
    const say = await p.locator('#st-onto .rl-card .rl-say').first().textContent();
    ok(/「[^」]+」(은|는|의|이|가) /.test(say) && /니다\.$/.test(say), `7 카드마다 쉬운 문장 (${say})`);
    ok((await p.locator('#st-onto .on-svg').count()) === 0 && (await p.locator('#on-fit').count()) === 0, '7 원형 점·선 그래프와 「전체 보기」는 없음');
    ok(await p.evaluate(() => [OntologyView._jo('「물리학」', '은', '는'), OntologyView._jo('「교사」', '은', '는'), OntologyView._jo('「인지–행동 시스템 〖화재〗」', '을', '를'), OntologyView._jo('「Web」', '이', '가')].join(',')) === '은,는,을,이(가)', '7 조사(은/는·을/를) = 받침에 맞춤, 태그·영어 끝은 괄호');
    await shot('s-ontology-rel');
    const k1 = relKinds[0];
    await p.locator(`#st-onto .rl-tabs [data-kind="${k1}"]`).click(); await sleep(150);
    ok((await p.locator('#st-onto .rl-grp').count()) === 1 && (await p.locator(`#st-onto .rl-tabs [data-kind="${k1}"]`).getAttribute('aria-pressed')) === 'true', `7 종류 탭 = 그 종류만 (${k1})`);
    await p.locator('#st-onto .rl-tabs [data-kind="all"]').click(); await sleep(150);
    const chipA = p.locator('#st-onto .rl-card .rl-f').first(); const goId = await chipA.getAttribute('data-go');
    await chipA.click(); await sleep(400);
    ok((await p.locator('#st-onto [data-mode="structure"]').getAttribute('aria-pressed')) === 'true' && (apiRoles.some(r => r.id === goId) ? (await p.locator('#ot-tree').count()) === 1 : (await p.locator(`#ot-tree .ot-row.sel[data-row="${goId}"]`).count()) === 1), '7 카드의 폴더 누르기 = 구조 화면의 그 줄');
    const ring = p.locator('#st-onto .ot-ring').first();
    if (await ring.count()) {
      const rid = await ring.getAttribute('data-ring'); await ring.click(); await sleep(400);
      const nMine = await p.locator('#st-onto .rl-card').count(), wantMine = api.links.filter(l => l.rel !== 'sibling_group' && (l.from === rid || l.to === rid)).length;
      ok((await p.locator('#st-onto [data-mode="relation"]').getAttribute('aria-pressed')) === 'true' && /관계만 보는 중/.test(await p.locator('#st-onto .rl-focus').textContent()) && nMine >= wantMine && nMine <= wantMine + 1 && (await p.locator(`#st-onto .rl-f.me[data-go="${rid}"]`).count()) >= 1, `7 관계 고리 = 그 폴더의 관계만(${nMine}장)`);
    } else ok(false, '7 관계 고리가 트리에 없음');
    await p.keyboard.press('Escape'); await sleep(200);
    ok((await p.locator('#st-onto .rl-focus').count()) === 0 && await p.locator('#settings').isVisible(), '7 관계 화면 Esc = 한 폴더 보기만 풀기');
    await p.locator('#on-q').fill('zzz-없는-이름'); await sleep(150);
    ok((await p.locator('#st-onto .rl-card').count()) === 0 && /맞는 관계가 없습니다/.test(await p.locator('#st-onto').textContent()), '7 관계 화면 검색 = 카드 거르기');
    await p.locator('#on-q').fill(''); await sleep(100);
    await p.locator('#st-onto [data-mode="structure"]').click(); await sleep(200);
    // 상세 화면: 왼쪽 캐릭터 칸이 넓어지고(320px) 「모두 펼치기/접기」는 없음
    if (await p.locator('#st-onto [data-on="back"]').count()) { await p.locator('#st-onto [data-on="back"]').click(); await sleep(200); } // 앞에서 고른 역할이 남아 있으면 격자로
    await p.locator(`#st-onto .ps-fig[data-role="${apiRoles[0].id}"]`).click(); await sleep(1300);
    const meW = await p.locator('#ot-me').evaluate(e => e.getBoundingClientRect().width), sideW = await p.locator('.ot-side').evaluate(e => e.getBoundingClientRect().width);
    ok(sideW >= 300 && meW >= 200 && !/모두 펼치기|모두 접기/.test(await p.locator('#st-onto').textContent()), `7 상세: 왼쪽 칸 ${Math.round(sideW)}px · 캐릭터 ${Math.round(meW)}px · 펼치기/접기 단추 없음`);
    await p.keyboard.press('Escape'); await sleep(200);
    const errsBefore = errs.length; // 아래 거절(404)은 일부러 낸 것 — 콘솔 오류 집계에서 뺀다
    const keep = await p.evaluate(async () => (await fetch('/api/open-folder', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rel: '..\\..' }) })).status);
    ok(keep === 404, '7 폴더 열기 = 영혼 밖 경로 거절');
    await sleep(100); errs.splice(errsBefore).filter(m => !/404/.test(m)).forEach(m => errs.push(m));
    // 도구: 가짜 스킬 + 비밀 값이 든 MCP 를 심고 화면에 값이 안 나오는지
    fs.mkdirSync(path.join(soulR, '_agent', 'claude', 'skills', 'demo-skill'), { recursive: true });
    fs.writeFileSync(path.join(soulR, '_agent', 'claude', 'skills', 'demo-skill', 'SKILL.md'), '---\nname: demo-skill\ndescription: 시험용 스킬 설명\n---\n본문', 'utf8');
    writeJson(path.join(soulR, '_agent', 'claude', '.claude.json'), { mcpServers: { 'demo-mcp': { command: 'C:\\x\\demo.exe', args: ['--token', 'SECRET-ARG-123'], env: { API_KEY: 'SECRET-ENV-456' } } } });
    await p.locator('#st-nav [data-pane="tools"]').click(); await sleep(800);
    const tt = await p.locator('#st-tools').textContent();
    // 판 B(2026-11-10): 도구 = Skill·MCP·Plugin 탭(첫 탭 Skill) · 탭마다 「설치됨」/「설치할 수 있음」 두 묶음
    ok(/demo-skill/.test(tt) && /시험용 스킬 설명/.test(tt) && /codex-home-skill/.test(tt) && !/demo-mcp/.test(tt), '7 도구 = Skill 탭 먼저(사용자 폴더 .agents\\skills 의 Codex 스킬 포함, MCP 는 MCP 탭에)');
    const kinds = await p.locator('#tl-kinds [data-kind]').evaluateAll(bs => bs.map(b => b.textContent.replace(/\s*\d+$/, '').trim()).join(','));
    ok(kinds === 'Skill,MCP,Plugin', `7 탭 이름 영어(${kinds})`);
    // v2.104: 설치된 것은 세 묶음(기본 도구 · IRIS 로 설치함 · 직접 설치함, 빈 묶음은 숨김) + 「설치할 수 있음」
    const secs = await p.locator('#st-tools section[data-sec]').evaluateAll((ss) => ss.map((x) => x.dataset.sec));
    ok(secs.at(-1) === 'available' && secs.slice(0, -1).every((x) => ['base', 'iris', 'manual'].includes(x)) && (await p.locator('#st-tools [data-sec="available"] [data-act="install"]').count()) >= 1, `7 묶음(${secs.join(',')}) · 엄선 목록에 「설치」 단추`);
    ok(/직접 설치함/.test(await p.locator('#st-tools [data-sec="manual"]').textContent()), '7 손으로 깐 스킬 = 「직접 설치함」 묶음(버튼 없음)');
    await p.locator('#tl-kinds [data-kind="mcp"]').click(); await sleep(150);
    const tm = await p.locator('#st-tools').textContent();
    ok(/demo-mcp/.test(tm) && /demo\.exe/.test(tm) && !/demo-skill/.test(tm), '7 MCP 탭 = MCP 행(실행 파일 이름만)');
    ok(!/SECRET-/.test(await p.content()), '7 MCP 의 인자·env 값은 화면에 없음(MCP 탭을 연 채로)');
    await p.locator('#tl-kinds [data-kind="skills"]').click(); await sleep(150);
    const tabs = await p.locator('#tl-agents [data-agent]').evaluateAll(bs => bs.map(b => b.textContent.replace(/\s*\d+$/, '').trim()).join(','));
    // 2026-11-25: 이 PC 에 agy 가 있으면 「Antigravity 전용」 탭이 더해지고 마지막 탭 이름이 「여럿이 함께」가 된다 — 없으면 예전 넷 그대로
    // 2026-11-27 화면 잠금: 시험 데몬에는 열쇠가 없어 잠겨 있다 → 「Antigravity 전용」 탭은 보이되 개수 대신 꼬리표 「곧 열립니다」(고를 수 없음). 다른 탭은 그대로다.
    ok(tabs === '전체,Claude 전용,Codex 전용,Antigravity 전용 곧 열립니다,여럿이 함께', `7 에이전트 탭 — 잠긴 Antigravity 탭은 「곧 열립니다」 (${tabs})`);
    ok(await p.locator('#tl-agents [data-agent="antigravity"]').getAttribute('aria-disabled') === 'true', '7 잠긴 Antigravity 탭은 누를 수 없음');
    await p.locator('#tl-agents [data-agent="codex"]').click(); await sleep(100);
    const tc = await p.locator('#st-tools').textContent();
    ok(/codex-home-skill/.test(tc) && !/demo-skill/.test(tc), '7 Codex 전용 탭 = Codex 에만 있는 것');
    await p.locator('#tl-agents [data-agent="claude"]').click(); await sleep(100);
    const tcl = await p.locator('#st-tools').textContent();
    ok(/demo-skill/.test(tcl) && !/codex-home-skill/.test(tcl), '7 Claude 전용 탭 = Claude 에만 있는 것');
    await shot('s-tools-claude');
    await p.locator('#tl-agents [data-agent="all"]').click(); await sleep(100);
    await p.locator('#tl-q').fill('zzz-없음'); await sleep(100);
    ok(/찾는 이름이 없습니다/.test(await p.locator('#st-tools').textContent()), '7 도구 검색');
    await p.locator('#tl-q').fill(''); await shot('s-tools');
    await p.locator('#st-nav [data-pane="about"]').click(); await sleep(200);
    await p.locator('#st-tutorial').click(); await sleep(1200);
    ok(await p.locator('#tutorial').isVisible() && !(await p.locator('#settings').isVisible()) && await p.locator('.tu-pno').textContent() === '1 / 14', '7 「튜토리얼 다시 보기」 = 설정 닫고 엶 · 끝까지 봤으면 처음부터');
    for (let i = 0; i < 3; i++) { await p.keyboard.press('ArrowRight'); await sleep(150); }
    await sleep(900); await p.locator('.tu-x').click(); await sleep(400);
    ok(!(await p.locator('#tutorial').isVisible()) && JSON.parse(fs.readFileSync(path.join(state, 'tutorial.json'), 'utf8')).step === 'd4', '7 × = 바로 닫힘(적던 것 없음) · 보던 쪽 d4 저장');
    await p.evaluate(() => Settings.show('about')); await sleep(200); await p.locator('#st-tutorial').click(); await sleep(1200);
    ok(await p.locator('.tu-pno').textContent() === '4 / 14' && await p.locator('[data-nav="restart"]').isVisible(), '7 다시 보기 = 보던 쪽(4쪽)에서 이어서 · 「처음부터」 보임');
    await p.locator('[data-nav="restart"]').click(); await sleep(200);
    ok(await p.locator('.tu-pno').textContent() === '1 / 14', '7 「처음부터」 = 1쪽');
    // 이미 역할 폴더가 있는 다시 보기: 실제 구조를 「이미 있음」으로 · 잠금 없음 · 같은 한글 이름은 그 폴더로
    await p.locator('.tu-steps li[data-chap="iris"]').click(); await sleep(150); for (let i = 0; i < 3; i++) { await p.locator('[data-nav="next"]').click(); await sleep(150); }
    await sleep(300);
    const exCards = await p.locator('.tu-rc.exist').count();
    ok(exCards === 1 && (await p.locator('.tu-rc.exist .tu-rx').count()) === 0 && /이미 있음/.test(await p.locator('.tu-rc.exist').textContent()) && !(await p.locator('[data-nav="next"]').isDisabled()) && !(await p.evaluate(() => document.querySelector('.tu-steps li[data-chap="scenes"]').classList.contains('lock'))), `7 다시 보기 내 폴더 = 실제 역할 카드 「이미 있음」(× 없음) · 「다음」·장 잠금 없음 (${exCards}장)`);
    await shot('r-grid');
    await p.locator('.tu-rc.exist').first().click(); await sleep(400);
    const ro = await p.locator('#tu-tree .tu-tr.ro').count(), roIn = await p.locator('#tu-tree .tu-tr.ro input').count();
    ok(ro >= 5 && roIn === 0 && (await p.locator('#tu-tree .tu-tr.ro .tu-tx').count()) === 0 && (await p.locator('[data-act="rm-role"]').count()) === 0, `7 나무 = 이미 있는 줄 ${ro}개 잠김(이름 칸·× 없음) · 이 역할 빼기 없음`);
    await p.locator('.tu-tadd[data-add="d"]').click(); await p.keyboard.type('담임'); await sleep(900);
    const chip = await p.locator('#tu-tree .tu-tr.lv2:not(.ro) .tu-exist').textContent().catch(() => '');
    ok(/D02-담임\(Homeroom\)/.test(chip), `7 새로 적은 「담임」 = 이미 있는 D02-담임 으로 들어감(새 폴더 아님) (${chip})`);
    await shot('r-tree');
    const dCount = () => fs.readdirSync(path.join(soulR, 'R01-교사(Teacher)')).filter(n => /^D/.test(n)).length;
    const buildNo = await pno();
    await p.locator('[data-nav="next"]').click(); await sleep(500);
    ok(!(await p.locator('.tu-modal').count()) && await pno() !== buildNo, '7 v2.96: 새로 생길 폴더가 0개(모두 이미 있음)면 「다음」에 묻지 않는다');
    await p.locator('[data-nav="prev"]').click(); await sleep(400);
    if (!(await p.locator('#tu-tree').count())) { await p.locator('.tu-rc.exist').first().click(); await sleep(400); }
    await p.locator('.tu-tadd[data-add="d"]').click(); await p.keyboard.type('연수'); await sleep(900);
    // v2.96(2026-10-27 신고): 잠금 없는 다시 보기에서 나무만 적고 「다음」 → 폴더가 안 생기던 것 — 이제 지나가기 전에 묻는다
    await p.locator('[data-nav="next"]').click(); await sleep(500);
    const lv = await p.locator('.tu-mbox').textContent().catch(() => '');
    ok(/아직 만들지 않았어요/.test(lv) && /D03-연수\(Training\)/.test(lv) && (await p.locator('.tu-mbox [data-m]').count()) === 3 && await pno() === buildNo, `7 만들지 않은 계획 + 「다음」 = 확인 창(새 폴더 이름 · 돌아가기/안 만들고/만들고) (${lv.replace(/\s+/g, ' ').slice(0, 80)})`);
    await shot('r-leave-ask');
    await p.locator('[data-m="no"]').click(); await sleep(150);
    ok(!(await p.locator('.tu-modal').count()) && await pno() === buildNo && dCount() === 2, '7 「돌아가기」 = 내 폴더 그대로 · 아무것도 만들지 않음');
    await p.keyboard.press('ArrowRight'); await sleep(500);
    ok(await p.locator('.tu-modal').isVisible(), '7 → 키로 지나가도 같은 확인 창');
    await p.locator('[data-m="skip"]').click(); await sleep(300);
    ok(await pno() !== buildNo && dCount() === 2, '7 「안 만들고 넘어가기」 = 다음 장면 · 폴더 없음');
    for (let i = 0; i < 30 && await pno() !== '14 / 14'; i++) { await p.locator('[data-nav="next"]').click(); await sleep(120); }
    const fopts = await p.locator('#tu-fc-folder option').evaluateAll(os => os.map(o => o.value));
    ok(await p.locator('.tu-first .tu-made.warn [data-act="to-build"]').isVisible() && fopts.includes('') && fopts.includes('R01-교사(Teacher)\\D01-수업(Teaching)') && (await p.locator('[data-act="open-sel"]').count()) === 1, `7 마지막 장면 = 「아직 만들지 않았어요」 + 되돌아가기 · 폴더 고르기에 있던 폴더도 · 「폴더 열기」 (${fopts.slice(0, 4).join(' | ')})`);
    await shot('r-finish-left');
    await p.locator('[data-act="to-build"]').click(); await sleep(400);
    ok(await pno() === buildNo && (await p.locator('#tu-tree input[data-k]').evaluateAll(xs => xs.map(x => x.value))).includes('연수'), '7 「내 폴더로 돌아가 만들기」 = 내 폴더 · 적던 계획 그대로');
    await p.locator('.tu-x').click(); await sleep(500);
    ok(await p.locator('.tu-modal').isVisible() && /튜토리얼을 닫을까요/.test(await p.locator('.tu-mbox').textContent()) && (await p.locator('.tu-mbox [data-m="make"]').count()) === 1, '7 적던 폴더 계획이 있으면 × = 한 번 묻는다(만들고 닫기도)');
    await shot('r-close-ask');
    await p.locator('[data-m="no"]').click(); await sleep(150);
    ok(await p.locator('#tutorial').isVisible() && !(await p.locator('.tu-modal').count()), '7 「계속 보기」 = 그대로');
    await p.locator('.tu-x').click(); await sleep(500); await p.locator('[data-m="skip"]').click(); await sleep(400);
    ok(!(await p.locator('#tutorial').isVisible()) && dCount() === 2, '7 「안 만들고 닫기」 = 닫힘 · 아무 폴더도 만들지 않음');
    // 다시 열어 「만들고 넘어가기」 = 실제 폴더가 생기고 다음 장면 · 마지막 장면 폴더 고르기 맨 앞
    await p.evaluate(() => Settings.show('about')); await sleep(200); await p.locator('#st-tutorial').click(); await sleep(1200);
    await p.locator('.tu-steps li[data-chap="iris"]').click(); await sleep(150); for (let i = 0; i < 3; i++) { await p.locator('[data-nav="next"]').click(); await sleep(150); }
    await sleep(300); await p.locator('.tu-rc.exist').first().click(); await sleep(400);
    await p.locator('.tu-tadd[data-add="d"]').click(); await p.keyboard.type('연수'); await sleep(900);
    await p.locator('[data-nav="next"]').click(); await sleep(500); await p.locator('[data-m="make"]').click();
    await p.waitForSelector('.tu-modal', { state: 'detached', timeout: 30000 }).catch(() => {}); await sleep(300);
    ok(fs.existsSync(path.join(soulR, 'R01-교사(Teacher)', 'D03-연수(Training)', 'AGENTS.md')) && await pno() !== buildNo, '7 「만들고 넘어가기」 = 디스크에 D03-연수(Training) + 규칙 메모 · 다음 장면');
    for (let i = 0; i < 30 && await pno() !== '14 / 14'; i++) { await p.locator('[data-nav="next"]').click(); await sleep(120); }
    ok((await p.locator('#tu-fc-folder').inputValue()) === 'R01-교사(Teacher)\\D03-연수(Training)' && !(await p.locator('.tu-first .tu-made.warn').count()), `7 마지막 장면 = 방금 만든 폴더가 맨 앞 · 경고 없음 (${await p.locator('#tu-fc-folder').inputValue()})`);
    await p.locator('.tu-x').click(); await sleep(400);
    ok(!(await p.locator('#tutorial').isVisible()), '7 만든 뒤 × = 묻지 않고 닫힘');
    ok(errs.length === 0, `6 페이지 오류 ${errs.length}건${errs.length ? ' ' + errs.join(' | ') : ''}`);
  } catch (e) { ok(false, '6 예외 ' + e.message); }
  finally { try { await browser?.close(); } catch {} try { d.kill(); } catch {} await sleep(500); }
}
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
