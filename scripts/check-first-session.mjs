// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// installer Task 16 — applyReceiptEnv() 무접촉 검사.
//   실제 package-receipt.json 파일은 절대 건드리지 않는다(이 PC는 영수증 없음이 정상) —
//   applyReceiptEnv(env, receipt) 의 receipt 인자로 가짜 영수증 객체를 직접 주입해서 시험한다.
import path from 'node:path';
import { applyReceiptEnv } from '../daemon/sessions.mjs';

let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}`); } };

// 1) 영수증 없음(null) → env 그대로(이 PC의 현재 상태)
{
  const before = { FOO: 'bar', PATH: 'C:\\Windows;C:\\Windows\\System32' };
  const after = applyReceiptEnv({ ...before }, null);
  ok(JSON.stringify(after) === JSON.stringify(before), '영수증 없음: env 무변경(현행 그대로)');
}

// 2) 영수증 있음, 필드 비어 있음 → 채워짐 + PATH 앞에 shims·node 붙음
{
  const receipt = { env: { CLAUDE_CONFIG_DIR: 'C:\\NOVA\\_agent\\claude', CODEX_HOME: 'C:\\NOVA\\_agent\\codex', ANTHROPIC_BASE_URL: 'http://127.0.0.1:3456' } };
  const before = { PATH: 'C:\\Windows;C:\\Windows\\System32' };
  const after = applyReceiptEnv({ ...before }, receipt);
  ok(after.CLAUDE_CONFIG_DIR === receipt.env.CLAUDE_CONFIG_DIR, '영수증 있음: CLAUDE_CONFIG_DIR 채워짐');
  ok(after.CODEX_HOME === receipt.env.CODEX_HOME, '영수증 있음: CODEX_HOME 채워짐');
  ok(after.ANTHROPIC_BASE_URL === receipt.env.ANTHROPIC_BASE_URL, '영수증 있음: ANTHROPIC_BASE_URL 채워짐');
  const parts = after.PATH.split(path.delimiter);
  ok(parts[0].toLowerCase().endsWith(path.join('_agent', 'shared', 'shims').toLowerCase()), 'PATH 맨 앞 = <root>\\_agent\\shared\\shims');
  ok(parts[1].toLowerCase().endsWith(path.join('_agent', 'shared', 'tools', 'node').toLowerCase()), '두 번째 = <tools>\\node');
  ok(parts[2].toLowerCase().endsWith(path.join('_agent', 'shared', 'tools', 'git', 'cmd').toLowerCase()), '세 번째 = <tools>\\git\\cmd (2026-09-14: 시스템 Git 이 먼저 잡히던 결함)');
  ok(parts[3].toLowerCase().endsWith(path.join('_agent', 'shared', 'tools', 'python').toLowerCase()), '네 번째 = <tools>\\python');
  ok(after.PATH.endsWith(before.PATH), '원래 PATH 는 뒤에 그대로 보존');
}

// 3) 영수증 있지만 이미 값이 있는 env(설치기 이전에 사용자가 이미 세팅) → 덮어쓰지 않음(없을 때만 채운다)
{
  const receipt = { env: { CLAUDE_CONFIG_DIR: 'C:\\NOVA\\_agent\\claude', ANTHROPIC_BASE_URL: 'http://127.0.0.1:3456' } };
  const before = { CLAUDE_CONFIG_DIR: 'C:\\IRIS\\_agent\\claude', PATH: 'C:\\Windows' };
  const after = applyReceiptEnv({ ...before }, receipt);
  ok(after.CLAUDE_CONFIG_DIR === 'C:\\IRIS\\_agent\\claude', '이미 있는 CLAUDE_CONFIG_DIR 은 덮어쓰지 않음');
  ok(after.ANTHROPIC_BASE_URL === receipt.env.ANTHROPIC_BASE_URL, '없던 ANTHROPIC_BASE_URL 은 채움');
}

// 4) 같은 env 에 두 번 적용해도 PATH 가 계속 늘어나지 않음(dedupe) — 실제 soulRoot() 기준 shims·node 가 이미 들어간 뒤 재적용
{
  const receipt = { env: {} };
  const before = { PATH: 'C:\\Windows;C:\\Windows\\System32' };
  const after1 = applyReceiptEnv({ ...before }, receipt);
  const after2 = applyReceiptEnv({ ...after1 }, receipt);
  ok(JSON.stringify(after1) === JSON.stringify(after2), '두 번 적용해도 PATH 가 계속 늘어나지 않음(dedupe, 대소문자 무시)');
}

// 5) Windows 대문자 아닌 'Path' 키(스프레드 결과에서 흔함)도 case-insensitive 로 찾아 처리
{
  const receipt = { env: { CODEX_HOME: 'C:\\NOVA\\_agent\\codex' } };
  const before = { Path: 'C:\\Windows' };
  const after = applyReceiptEnv({ ...before }, receipt);
  ok(after.CODEX_HOME === receipt.env.CODEX_HOME, "'Path'(대문자 아님) 키에서도 CODEX_HOME 채움");
  ok(!('PATH' in after) && typeof after.Path === 'string' && after.Path.endsWith('C:\\Windows'), "기존 'Path' 키 이름 그대로 갱신(새 PATH 키를 만들지 않음)");
}

// 6) 제목 생성기(titler.childEnv)도 세션과 같은 환경 만들기(applyReceiptEnv)를 거친다 — 2026-12-03 컴퓨터실 현장:
//    설치 PC 에서 코덱스 대화의 제목 짓기(`cmd.exe /c codex exec …`)가 codex 를 못 찾아 대화마다 `title gen(codex) exit=1` 이 쌓였다
//    (세션은 PATH 맨 앞에 shims 를 두는데 제목 생성기만 그 길을 안 거쳤다). 플래너 대화(planner-talk.mjs)도 같은 childEnv 를 쓴다.
{
  const { childEnv } = await import('../daemon/titler.mjs');
  const receipt = { env: { CODEX_HOME: 'C:\\NOVA\\_agent\\codex', ANTHROPIC_BASE_URL: 'http://127.0.0.1:3456' } };
  const base = { PATH: 'C:\\Windows;C:\\Windows\\System32', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDECODE: '1', KEEP: 'x' };
  const env = childEnv({ receipt, base });
  const parts = String(env.PATH || '').split(path.delimiter);
  ok(parts[0].toLowerCase().endsWith(path.join('_agent', 'shared', 'shims').toLowerCase()), '제목 생성기: PATH 맨 앞 = <root>\\_agent\\shared\\shims (codex.cmd · claude 심을 찾는 자리)');
  ok(parts[1].toLowerCase().endsWith(path.join('_agent', 'shared', 'tools', 'node').toLowerCase()), '제목 생성기: 두 번째 = <tools>\\node (세션과 같은 순서)');
  ok(String(env.PATH).endsWith(base.PATH), '제목 생성기: 원래 PATH 는 뒤에 그대로');
  ok(env.CODEX_HOME === receipt.env.CODEX_HOME && env.ANTHROPIC_BASE_URL === receipt.env.ANTHROPIC_BASE_URL, '제목 생성기: 영수증의 CODEX_HOME · ANTHROPIC_BASE_URL 채움');
  ok(env.MAX_THINKING_TOKENS === '0' && env.KEEP === 'x' && !('CLAUDE_CODE_ENTRYPOINT' in env) && !('CLAUDECODE' in env), '제목 생성기: 생각 끄기 · 자식 세션 표식 걷기는 그대로');
  ok(base.PATH === 'C:\\Windows;C:\\Windows\\System32' && !('MAX_THINKING_TOKENS' in base), '제목 생성기: 받은 환경 객체는 고치지 않음(사본에 만든다)');
  const plain = childEnv({ receipt: null, base });
  ok(plain.PATH === base.PATH && !('CODEX_HOME' in plain), '제목 생성기: 영수증 없음 = PATH 그대로(이 PC 의 현행)');
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
