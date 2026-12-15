// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 맥에서 도는 검사 실행기(2026-12-16) — package.json 의 verify:* 를 하나씩 돌리고, 아래 "맥에서 아직 돌리지 않는 검사"만 건너뛴다.
//   node scripts/verify-mac.mjs [--only 이름,이름] [--seconds 120] [--list]
// 새 verify:* 가 생기면 저절로 맥 검사에 들어온다. 건너뛰는 검사는 까닭을 함께 적어 두고, 맥에 맞게 고치면 이 표에서 뺀다.
// 윈도우에서는 아무것도 돌리지 않고 끝난다(윈도우 검사는 지금까지처럼 verify:* 를 직접 돈다).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** 맥에서 아직 돌리지 않는 검사와 그 까닭. 시험이 윈도우 모양을 기대하는 것이지, 맥에서 그 기능이 안 된다는 뜻이 아니다. */
export const MAC_SKIP = Object.freeze({
  'verify:first-session': '시험이 도구 폴더 경로를 역슬래시 모양으로 기대한다',
  'verify:update': '시험 자료가 윈도우 묶음(zip) 이름뿐이다 — 맥 묶음의 확인은 설치 패키지 저장소의 mac/ci.sh 가 한다',
  'verify:handoff': '시험이 영혼 안 설치기 사본(.cmd)을 띄우는 윈도우 길을 본다',
  'verify:trust': '시험이 코덱스의 폴더 신뢰 키를 윈도우 경로 모양으로 기대한다',
  'verify:modelname': '시험 자료가 윈도우 명령 전달자(.cmd)다',
  'verify:agent-kick': '비서 프로그램을 올리는 도구는 윈도우 전용이고, 시험 자료의 경로가 역슬래시 모양이다',
  'verify:planner-talk': '시험의 가짜 프로그램이 윈도우의 출력 방식(한 번에 다 씀)에 기대고 있다',
  'verify:planner-cli': '시험이 cmd.exe 와 윈도우 폴더 경로를 쓴다',
  'verify:rename-drop': '윈도우에서도 고치기 전부터 한 항목이 실패한다(맥 작업과 무관)',
  'verify:tutorial': '시험이 폴더 상대 경로를 역슬래시 모양으로 기대한다',
  'verify:update-chat': '시험이 PATH 구분 글자를 세미콜론으로 기대한다',
  'verify:agent-baseline': '시험이 가짜 비서 프로그램을 윈도우 명령 파일(.cmd)로 놓고, 윈도우에서 찍어 둔 기준 자료와 견준다',
  'verify:antigravity': '시험이 cmd.exe 로 감싼 명령과 윈도우 설치 자리를 기대한다',
  'verify:agy-lock': '시험이 PATH 에 비서 프로그램이 있다고 본다(윈도우 명령 창이 찾아 줌)',
  'verify:official-gate': '시험이 홈 폴더를 USERPROFILE 로 주고, PATH 에 비서 프로그램이 있다고 본다',
  'verify:gate-fork': '시험이 PATH 에 코덱스가 있다고 본다',
});

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const only = opt('--only')?.split(',').map((s) => (s.startsWith('verify:') ? s : `verify:${s}`)) ?? null;
const perMs = Number(opt('--seconds') || 120) * 1000;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const all = Object.keys(pkg.scripts).filter((k) => k.startsWith('verify:'));
  const unknown = Object.keys(MAC_SKIP).filter((k) => !all.includes(k));
  const names = (only ?? all).filter((n) => only || !MAC_SKIP[n]);
  if (args.includes('--list')) { for (const n of all) console.log(`${MAC_SKIP[n] ? 'skip' : 'run '} ${n}${MAC_SKIP[n] ? ` — ${MAC_SKIP[n]}` : ''}`); process.exit(0); }
  if (process.platform === 'win32') { console.log('verify-mac: 윈도우에서는 돌리지 않는다(verify:* 를 직접 돈다)'); process.exit(0); }
  const failed = [];
  for (const name of names) {
    const t0 = Date.now();
    const r = spawnSync('/bin/sh', ['-c', pkg.scripts[name]], { cwd: ROOT, env: process.env, encoding: 'utf8', timeout: perMs, maxBuffer: 64 * 1024 * 1024 });
    const sec = Math.round((Date.now() - t0) / 1000);
    if (r.status === 0) { console.log(`PASS ${name} (${sec}s)`); continue; }
    failed.push(name);
    console.log(`FAIL ${name} (${sec}s) exit=${r.status}${r.signal ? ` signal=${r.signal}` : ''}`);
    const text = `${r.stdout || ''}\n${r.stderr || ''}`.split('\n').filter((s) => /FAIL|✖|not ok|Error|expected|actual/.test(s)).slice(0, 12);
    for (const line of text) console.log(`    ${line.slice(0, 300)}`);
  }
  console.log(`\nverify-mac: ${names.length - failed.length} PASS / ${failed.length} FAIL (건너뜀 ${only ? 0 : Object.keys(MAC_SKIP).length - unknown.length}개)`);
  if (unknown.length) console.log(`표에 있지만 package.json 에 없는 이름: ${unknown.join(', ')}`);
  process.exit(failed.length || unknown.length ? 1 : 0);
}
