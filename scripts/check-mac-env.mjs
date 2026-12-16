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

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
