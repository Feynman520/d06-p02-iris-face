// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 안티그래비티 계정 폴더(daemon/google-home.mjs) 검사 — 임시 폴더만 쓴다. 실제 홈 폴더 · 실제 프로그램 · 로그인 접촉 0.
// 가장 중요한 줄 = "접합점을 따라 들어가 지우는 도구가 계정 폴더를 지워도 진짜 자료가 남는다"(윈도우 PowerShell 5.1 의 Remove-Item -Recurse 로 실제로 해 본다).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { prepareGoogleHome, googleProfileEnv, realHome, realGemini, listingDenied, allowListing, FILE_LOGIN_VAR, SHARED_CLI_DIRS } from '../daemon/google-home.mjs';

const win = process.platform === 'win32';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-ghome-'));
const profiles = [];
// 정리: 거부를 풀고, 계정 폴더 안의 연결을 "연결만" 끊은 뒤 지운다(Node 의 rm 은 접합점을 따라 들어가지 않는다)
test.after(() => {
  for (const p of profiles) allowListing(p);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
function world(name) {
  const home = path.join(tmp, name, 'home'), gemini = path.join(home, '.gemini');
  write(path.join(gemini, 'AGENTS.md'), 'rules v1\n');
  write(path.join(gemini, 'AGENTS.md.iris-bak-20261214'), 'old\n');
  write(path.join(gemini, 'antigravity-unified-session'), '');
  write(path.join(gemini, 'config', 'hooks.json'), '{}\n');
  write(path.join(gemini, 'antigravity-cli', 'brain', 'c1', 'log.txt'), 'talk\n');
  write(path.join(gemini, 'antigravity-cli', 'conversations', 'c1.pb'), 'pb');
  write(path.join(gemini, 'antigravity-cli', 'settings.json'), JSON.stringify({ trustedWorkspaces: ['C:\\Work\\A'], theme: 'real' }));
  write(path.join(gemini, 'antigravity-cli', 'jetski_state.pbtxt'), 'account state');
  write(path.join(home, '.ssh', 'config'), 'Host x\n');
  write(path.join(home, 'Documents', 'report.txt'), 'important\n');
  write(path.join(home, '.npmrc'), 'registry=x\n');
  write(path.join(home, 'notes.txt'), 'plain file\n');
  write(path.join(home, 'NTUSER.DAT'), 'registry');
  write(path.join(home, 'AppData', 'Roaming', 'tool', 'cfg'), 'x');
  const dir = path.join(tmp, name, 'state', 'IRIS', 'GateProfiles', 'antigravity', 'p1');
  fs.mkdirSync(dir, { recursive: true });
  profiles.push(dir);
  return { home, gemini, dir, base: { ...process.env, USERPROFILE: home, IRIS_GEMINI_DIR: '' } };
}
const linked = (p) => fs.lstatSync(p).isSymbolicLink();
const sameFile = (a, b) => { const x = fs.statSync(a, { bigint: true }), y = fs.statSync(b, { bigint: true }); return x.ino === y.ino && x.dev === y.dev; };

test('환경: 홈 폴더를 계정 폴더로 주고 로그인을 파일에 두게 한다 — 다른 값은 그대로', () => {
  const env = googleProfileEnv({ PATH: 'p', UserProfile: 'C:\\Users\\Real', LOCALAPPDATA: 'L', APPDATA: 'A', HOMEDRIVE: 'C:', HOMEPATH: '\\Users\\Real' }, 'D:\\prof');
  assert.equal(env.USERPROFILE, 'D:\\prof');
  assert.equal(env[FILE_LOGIN_VAR], '1');
  assert.ok(!('UserProfile' in env), '대소문자만 다른 옛 값이 남지 않는다');
  assert.deepEqual([env.PATH, env.LOCALAPPDATA, env.APPDATA, env.HOMEDRIVE, env.HOMEPATH], ['p', 'L', 'A', 'C:', '\\Users\\Real']);
});

test('진짜 홈 폴더: 계정 폴더를 홈으로 받은 환경에서도 진짜 자리를 돌려준다', () => {
  assert.equal(realHome({ USERPROFILE: 'C:\\Users\\Real' }), 'C:\\Users\\Real');
  assert.equal(realHome({ USERPROFILE: 'C:\\Users\\Real\\AppData\\Local\\IRIS\\GateProfiles\\antigravity\\x' }), os.homedir());
  assert.equal(realGemini({ USERPROFILE: 'C:\\Users\\Real' }), path.join('C:\\Users\\Real', '.gemini'));
  assert.equal(realGemini({ IRIS_GEMINI_DIR: 'D:\\g' }), 'D:\\g');
});

test('대화 기록 · 지침 · 훅은 진짜 자리로 잇고, 로그인 · 계정 상태가 들 수 있는 것은 잇지 않는다', { skip: !win }, () => {
  const w = world('share');
  const r = prepareGoogleHome(w.dir, w.base, { mirror: false });
  assert.deepEqual(r.shared, ['brain', 'conversations'], '있는 대화 폴더만 이었다(annotations · implicit 는 진짜 자리에 없으면 만들지 않는다)');
  const cli = path.join(w.dir, '.gemini', 'antigravity-cli');
  for (const name of ['brain', 'conversations']) assert.ok(linked(path.join(cli, name)), name);
  assert.equal(fs.readFileSync(path.join(cli, 'brain', 'c1', 'log.txt'), 'utf8'), 'talk\n');
  // 계정 폴더에서 쓴 대화가 진짜 자리에 생긴다(IRIS 는 진짜 자리에서 기록을 읽는다)
  write(path.join(cli, 'brain', 'c2', 'log.txt'), 'new\n');
  assert.equal(fs.readFileSync(path.join(w.gemini, 'antigravity-cli', 'brain', 'c2', 'log.txt'), 'utf8'), 'new\n');
  assert.ok(linked(path.join(w.dir, '.gemini', 'config')), '훅 · MCP 설정 폴더');
  assert.ok(sameFile(path.join(w.dir, '.gemini', 'AGENTS.md'), path.join(w.gemini, 'AGENTS.md')), '지침 = 같은 파일');
  assert.ok(!fs.existsSync(path.join(w.dir, '.gemini', 'antigravity-unified-session')), '로그인 방식 표시는 잇지 않는다');
  assert.ok(!fs.existsSync(path.join(w.dir, '.gemini', 'AGENTS.md.iris-bak-20261214')), '사본 파일은 잇지 않는다');
  // 설치 상태(첫 실행 안내를 이미 봤는지)는 처음 한 번 베낀다 — 잇지는 않는다(그 뒤에는 계정 폴더의 것)
  assert.equal(fs.readFileSync(path.join(cli, 'jetski_state.pbtxt'), 'utf8'), 'account state');
  assert.ok(!sameFile(path.join(cli, 'jetski_state.pbtxt'), path.join(w.gemini, 'antigravity-cli', 'jetski_state.pbtxt')));
  fs.writeFileSync(path.join(cli, 'jetski_state.pbtxt'), 'changed in profile');
  prepareGoogleHome(w.dir, w.base, { mirror: false });
  assert.equal(fs.readFileSync(path.join(cli, 'jetski_state.pbtxt'), 'utf8'), 'changed in profile', '다시 맞출 때 덮지 않는다');
  assert.ok(!linked(cli), 'antigravity-cli 는 계정마다 따로다(로그인 파일이 여기에 생긴다)');
  assert.equal(r.mirrored, 0); assert.equal(r.protected, false);
  assert.ok(!fs.existsSync(path.join(w.dir, '.ssh')), '홈 폴더 잇기를 끄면 맨 위는 잇지 않는다');
});

test('다시 맞추기: 지침이 새로 쓰이면 다시 잇고, 신뢰 폴더는 합치고, 그 계정의 설정은 그대로 둔다', { skip: !win }, () => {
  const w = world('resync');
  prepareGoogleHome(w.dir, w.base, { mirror: false });
  const mine = path.join(w.dir, '.gemini', 'antigravity-cli', 'settings.json'), real = path.join(w.gemini, 'antigravity-cli', 'settings.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(mine, 'utf8')).trustedWorkspaces, ['C:\\Work\\A']);
  // 그 계정에서 바꾼 설정
  fs.writeFileSync(mine, JSON.stringify({ trustedWorkspaces: ['C:\\Work\\A', 'C:\\Mine'], theme: 'mine' }));
  // IRIS 가 진짜 설정에 신뢰 폴더를 더했다 · 지침을 새로 썼다(이름 바꾸기 방식 = 다른 파일이 된다)
  fs.writeFileSync(real, JSON.stringify({ trustedWorkspaces: ['C:\\Work\\A', 'c:\\work\\B'], theme: 'real' }));
  const rules = path.join(w.gemini, 'AGENTS.md');
  fs.writeFileSync(rules + '.new', 'rules v2\n'); fs.renameSync(rules + '.new', rules);
  assert.equal(fs.readFileSync(path.join(w.dir, '.gemini', 'AGENTS.md'), 'utf8'), 'rules v1\n', '다시 맞추기 전에는 옛 지침');
  prepareGoogleHome(w.dir, w.base, { mirror: false });
  assert.equal(fs.readFileSync(path.join(w.dir, '.gemini', 'AGENTS.md'), 'utf8'), 'rules v2\n');
  const after = JSON.parse(fs.readFileSync(mine, 'utf8'));
  assert.deepEqual(after.trustedWorkspaces, ['C:\\Work\\A', 'C:\\Mine', 'c:\\work\\B']);
  assert.equal(after.theme, 'mine', '다른 키는 그 계정의 것 그대로');
  assert.equal(JSON.parse(fs.readFileSync(real, 'utf8')).theme, 'real', '진짜 설정은 고치지 않는다');
  // 세 번째는 아무것도 바꾸지 않는다
  const before = fs.statSync(mine).mtimeMs;
  prepareGoogleHome(w.dir, w.base, { mirror: false });
  assert.equal(fs.statSync(mine).mtimeMs, before);
});

test('공식 프로그램이 먼저 만든 빈 대화 폴더는 연결로 바꾸고, 내용이 든 폴더는 원본을 보존하고 멈춘다', { skip: !win }, () => {
  const w = world('conflict');
  const cli = path.join(w.dir, '.gemini', 'antigravity-cli');
  fs.mkdirSync(path.join(cli, 'brain'), { recursive: true });
  prepareGoogleHome(w.dir, w.base, { mirror: false });
  assert.ok(linked(path.join(cli, 'brain')));
  const w2 = world('conflict2');
  write(path.join(w2.dir, '.gemini', 'antigravity-cli', 'conversations', 'own.pb'), 'own');
  assert.throws(() => prepareGoogleHome(w2.dir, w2.base, { mirror: false }), /대화 폴더의 위치가 다릅니다/);
  assert.equal(fs.readFileSync(path.join(w2.dir, '.gemini', 'antigravity-cli', 'conversations', 'own.pb'), 'utf8'), 'own');
});

test('홈 폴더 잇기: 목록 보기 거부를 건 뒤에만 맨 위 폴더와 점 파일을 잇는다 — AppData · .gemini · 시스템 파일은 잇지 않는다', { skip: !win }, () => {
  const w = world('mirror');
  const r = prepareGoogleHome(w.dir, w.base, { mirror: true });
  assert.equal(r.protected, true);
  assert.ok(listingDenied(w.dir), '계정 폴더 안을 훑을 수 없다');
  assert.ok(r.mirrored >= 3);
  // 이름으로 여는 것은 된다
  assert.equal(fs.readFileSync(path.join(w.dir, '.ssh', 'config'), 'utf8'), 'Host x\n');
  assert.equal(fs.readFileSync(path.join(w.dir, 'Documents', 'report.txt'), 'utf8'), 'important\n');
  assert.deepEqual(fs.readdirSync(path.join(w.dir, 'Documents')), ['report.txt'], '이어 붙인 폴더의 안은 훑을 수 있다');
  assert.ok(sameFile(path.join(w.dir, '.npmrc'), path.join(w.home, '.npmrc')));
  for (const name of ['AppData', 'NTUSER.DAT', 'notes.txt']) assert.ok(!fs.existsSync(path.join(w.dir, name)), name + ' 는 잇지 않는다');
  assert.ok(!linked(path.join(w.dir, '.gemini')), '.gemini 는 통째로 잇지 않는다');
  // 나중에 진짜 홈에 생긴 폴더는 다음에 맞출 때 이어진다 · 계정 폴더에서 도구가 만든 폴더는 그대로 둔다
  write(path.join(w.home, '.newtool', 'cfg'), 'n');
  fs.mkdirSync(path.join(w.dir, '.owntool'));
  write(path.join(w.dir, '.owntool', 'x'), 'mine');
  write(path.join(w.home, '.owntool', 'x'), 'real');
  prepareGoogleHome(w.dir, w.base, { mirror: true });
  assert.equal(fs.readFileSync(path.join(w.dir, '.newtool', 'cfg'), 'utf8'), 'n');
  assert.equal(fs.readFileSync(path.join(w.dir, '.owntool', 'x'), 'utf8'), 'mine');
});

test('🔴 접합점을 따라 들어가 지우는 도구가 계정 폴더를 지워도 진짜 자료는 남는다', { skip: !win }, () => {
  const w = world('delete');
  const r = prepareGoogleHome(w.dir, w.base, { mirror: true });
  assert.equal(r.protected, true);
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const target = path.join(tmp, 'delete', 'state');   // 계정 폴더들의 윗자리를 통째로 지우려는 사람
  if (fs.existsSync(ps)) {
    spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', 'Remove-Item -LiteralPath $env:IRIS_T -Recurse -Force -ErrorAction SilentlyContinue'],
      { env: { ...process.env, IRIS_T: target }, windowsHide: true, stdio: 'ignore', timeout: 60000 });
  }
  try { fs.rmSync(target, { recursive: true, force: true }); } catch { /* 훑지 못해 실패하는 것이 맞다 */ }
  assert.equal(fs.readFileSync(path.join(w.home, 'Documents', 'report.txt'), 'utf8'), 'important\n', '문서');
  assert.equal(fs.readFileSync(path.join(w.home, '.ssh', 'config'), 'utf8'), 'Host x\n', '도구 설정');
  assert.equal(fs.readFileSync(path.join(w.gemini, 'antigravity-cli', 'brain', 'c1', 'log.txt'), 'utf8'), 'talk\n', '대화 기록');
  assert.equal(fs.readFileSync(path.join(w.gemini, 'config', 'hooks.json'), 'utf8'), '{}\n', '훅');
  assert.equal(fs.readFileSync(path.join(w.gemini, 'AGENTS.md'), 'utf8'), 'rules v1\n', '지침');
});

test('거부를 걸 수 없는 곳에서는 홈 폴더를 잇지 않는다 · 계정 폴더가 없거나 진짜 홈이면 멈춘다', () => {
  const w = world('guard');
  if (!win) {
    const r = prepareGoogleHome(w.dir, w.base, { mirror: true });
    assert.equal(r.protected, false); assert.equal(r.mirrored, 0);
  }
  assert.throws(() => prepareGoogleHome(path.join(tmp, 'guard', 'none'), w.base), /계정 폴더를 확인할 수 없습니다/);
  assert.throws(() => prepareGoogleHome(w.home, w.base), /계정 폴더를 확인할 수 없습니다/);
  assert.throws(() => prepareGoogleHome('relative', w.base), /계정 폴더를 확인할 수 없습니다/);
  assert.ok(SHARED_CLI_DIRS.includes('brain') && SHARED_CLI_DIRS.includes('conversations'));
});
