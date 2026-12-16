// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 맥 판의 환경 값 다루기 검사(순수 함수 — 윈도우 · 맥 어디서나 돈다). npm run verify:mac-env
//   고장 기록(2026-12-16 맥미니): 원격 접속(SSH)에서 `open` 으로 띄운 IRIS 가 SSH_CLIENT · SSH_CONNECTION 을 물려받아,
//   안티그래비티 로그인 프로그램이 "원격 접속"으로 보고 브라우저를 열지 않았다. 앱으로 뜬 프로세스는 그 표시를 지운다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dropRemoteMarks, REMOTE_MARKS, fillEnv } from '../daemon/mac.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const ok = (cond, name, detail = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ''}`); } };
const J = JSON.stringify;

const ssh = { SSH_CLIENT: '10.0.0.2 5 22', SSH_CONNECTION: '10.0.0.2 5 10.0.0.3 22', SSH_TTY: '/dev/ttys001', SSH_AUTH_SOCK: '/tmp/agent', HOME: '/Users/x', PATH: '/usr/bin' };

let e = dropRemoteMarks({ ...ssh, __CFBundleIdentifier: 'com.iris-workspace.iris' });
ok(REMOTE_MARKS.every((k) => !(k in e)), '앱으로 뜬 프로세스: 원격 접속 표시 셋을 지운다', J(Object.keys(e)));
ok(e.SSH_AUTH_SOCK === '/tmp/agent' && e.HOME === '/Users/x' && e.PATH === '/usr/bin' && e.__CFBundleIdentifier === 'com.iris-workspace.iris', '앱으로 뜬 프로세스: 다른 값은 그대로(SSH_AUTH_SOCK 포함)', J(e));

e = dropRemoteMarks({ ...ssh });
ok(REMOTE_MARKS.every((k) => e[k] === ssh[k]), '앱이 아닌 프로세스(터미널 · 원격 접속에서 직접 띄운 것): 건드리지 않는다', J(e));

const same = {}; ok(dropRemoteMarks(same) === same && Object.keys(same).length === 0, '빈 환경: 그대로 돌려준다');
ok(J([...REMOTE_MARKS].sort()) === J(['SSH_CLIENT', 'SSH_CONNECTION', 'SSH_TTY']), '지우는 이름은 셋뿐이다', J(REMOTE_MARKS));

e = fillEnv({ PATH: '/x/bin:/usr/bin', SSH_CLIENT: 'a' }, { home: '/Users/x', locale: 'ko_KR.UTF-8' });
ok(e.PATH.startsWith('/x/bin:/usr/bin') && e.PATH.split(':').includes(path.join('/Users/x', '.local', 'bin')) && e.LANG === 'ko_KR.UTF-8' && e.SSH_CLIENT === 'a', '세션 환경 채우기(fillEnv)는 원격 접속 표시를 건드리지 않는다(지우는 곳은 앱 시작 한 곳)', J(e));

const server = fs.readFileSync(path.join(ROOT, 'daemon', 'server.mjs'), 'utf8');
const main = fs.readFileSync(path.join(ROOT, 'app', 'electron', 'main.cjs'), 'utf8');
ok(/^if \(NOT_WIN\) dropRemoteMarks\(process\.env\);/m.test(server), '데몬: 윈도우가 아닐 때만, 시작하자마자 한 번 지운다');
ok(/^if \(MAC && process\.env\.__CFBundleIdentifier\) for \(const k of \['SSH_CLIENT', 'SSH_CONNECTION', 'SSH_TTY'\]\) delete process\.env\[k\];$/m.test(main), '창 프로그램: 맥에서 앱으로 떴을 때만 같은 셋을 지운다(윈도우는 이 줄을 타지 않는다)');

// 고장 기록(2026-12-16 맥미니): 맥 설치는 비서 프로그램의 .cmd 를 놓지 않는데 "프로그램 없음" 판정이 .cmd 만 찾아서,
// 맥에서 클로드 · 코덱스가 둘 다 없다고 나왔다(단추로 여는 대화가 막힌다). 윈도우 판정은 그대로다.
{
  const { agentStatus, toolCmdPath } = await import('../daemon/wake.mjs');
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-macenv-'));
  try {
    const receipt = { installed: { claude: { active: true }, codex: { active: true } } };
    const put = (...seg) => { const f = path.join(dir, '_agent', 'shared', 'tools', ...seg); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); };
    put('claude', 'claude'); put('codex', 'codex');
    ok(J(agentStatus(receipt, dir, 'darwin').missing) === '[]', '맥: 실행 파일(claude · codex)이 있으면 "프로그램 없음"이 아니다', J(agentStatus(receipt, dir, 'darwin').missing));
    ok(J(agentStatus(receipt, dir, 'win32').missing) === J(['claude', 'codex']), '윈도우: 여전히 .cmd 를 본다(.cmd 가 없으면 둘 다 없음)');
    put('claude', 'claude.cmd');
    ok(J(agentStatus(receipt, dir, 'win32').missing) === J(['codex']) && path.basename(toolCmdPath(dir, 'codex', 'win32')) === 'codex.cmd' && path.basename(toolCmdPath(dir, 'codex', 'darwin')) === 'codex', '윈도우는 <이름>.cmd · 맥은 <이름>');
    fs.rmSync(path.join(dir, '_agent', 'shared', 'tools', 'codex', 'codex'));
    ok(J(agentStatus(receipt, dir, 'darwin').missing) === J(['codex']), '맥: 실행 파일이 없으면 그 비서만 없음으로 나온다');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// 설치 패키지의 묶음 검사(build/sanitize-rules.json)는 'iris:' 뒤에 소문자·숫자 8자가 이어진 글을 온톨로지 등록번호로 보고
// 묶음을 만들지 않는다(자리표시자 0000000N 만 통과). 2026-12-16: 맥용 통로 이름 하나가 이 모양과 겹쳐 윈도우 묶음이 멈췄다.
// 창이 싣는 글(app · daemon)에 그 모양이 하나도 없어야 한다.
const ID_SHAPE = new RegExp('iris' + ':(?!0000000[0-9])[a-z0-9]{8}');
const shipped = [];
const walk = (dir) => { for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
  if (d.name === 'node_modules' || d.name.startsWith('.')) continue;
  const f = path.join(dir, d.name);
  if (d.isDirectory()) walk(f); else if (/\.(?:js|cjs|mjs|html|css|json|md|txt|svg)$/i.test(d.name)) shipped.push(f);
} };
for (const top of ['app', 'daemon']) walk(path.join(ROOT, top));
const shaped = shipped.filter((f) => ID_SHAPE.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
ok(shipped.length > 50 && shaped.length === 0, "창이 싣는 글에 'iris:' + 소문자·숫자 8자 모양이 없다(설치 패키지의 묶음 검사에 걸린다)", shaped.join(', '));
// (보기 글은 이 파일이 스스로 그 모양에 걸리지 않게 이어 붙여 만든다)
const sample = (name) => `invoke('${'iris'}:${name}')`;
ok(ID_SHAPE.test(sample('attention')) && !ID_SHAPE.test(sample('nudge')) && !ID_SHAPE.test(sample('close-request')) && !ID_SHAPE.test(sample('00000001')), '그 모양의 보기: 8자 이름은 걸리고 · 짧은 이름 · 붙임표가 든 이름 · 자리표시자는 통과');

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
