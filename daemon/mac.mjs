// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 맥(macOS)에서 쓰는 구현을 한곳에 모은 파일(2026-12-16 맥 판).
//   윈도우에서는 이 파일의 함수가 하나도 불리지 않는다 — 부르는 쪽이 `process.platform !== 'win32'` 일 때만 이 길로 온다.
//   그래서 윈도우 동작은 한 글자도 바뀌지 않는다(D09 업데이트 무회귀 원칙).
//   여기 있는 것: 프로그램 찾기 · 직접 실행 명령 만들기 · 프로세스 표(ps) · 가계도 끝내기 · 파일과 폴더 열기 · 자식에게 줄 환경 값.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

export const WIN = process.platform === 'win32';
export const MAC = process.platform === 'darwin';

// ───────────────────────── 프로그램 찾기 · 실행 명령 ─────────────────────────
const isExec = (f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } };

/** PATH 에서 실행 파일의 절대 경로를 찾는다(없으면 null). 이름에 '/' 가 있으면 그 파일 자체를 본다. */
export function which(name, env = process.env) {
  if (typeof name !== 'string' || !name) return null;
  if (name.includes('/')) return isExec(name) ? name : null;
  for (const dir of String(env?.PATH || '').split(':')) {
    if (!dir || !path.isAbsolute(dir)) continue; // 작업 폴더의 같은 이름 파일을 잘못 고르지 않는다
    const f = path.join(dir, name);
    if (isExec(f)) return f;
  }
  return null;
}

/**
 * 윈도우 꼴 명령({ file:'cmd.exe', args:['/c', 이름, ...] })을 맥에서 직접 실행하는 꼴로 바꾼다.
 * 코드의 다른 곳은 명령을 윈도우 꼴 그대로 다루고(검사 · 기록이 그 모양을 본다), 가상 터미널에 넘기기 직전에만 이것을 부른다.
 * cmd.exe 꼴이 아니면 그대로 돌려준다. 프로그램이 PATH 에 없으면 ENOENT 오류.
 */
export function directCommand(cmd, env = process.env) {
  if (!cmd || cmd.file !== 'cmd.exe' || !Array.isArray(cmd.args)) return cmd;
  let i = 0;
  while (i < cmd.args.length && /^\/[dsc]$/i.test(cmd.args[i])) i++;
  if (i === 0 || i >= cmd.args.length) return cmd;
  const name = cmd.args[i];
  const file = which(name, env);
  if (!file) throw Object.assign(new Error(`프로그램을 찾지 못했습니다: ${name}`), { code: 'ENOENT' });
  return { ...cmd, file, args: cmd.args.slice(i + 1) };
}

// ───────────────────────── 프로세스 표 ─────────────────────────
// ps 의 시작 시각(lstart)은 "Wed Dec 16 05:19:01 2026" 꼴이다. 글자가 언어 설정을 따라 바뀌지 않도록 LC_ALL=C 로 부른다.
const PS_BIN = '/bin/ps';
const PS_ARGS = ['-axo', 'pid=,ppid=,pgid=,lstart=,comm='];
const psEnv = () => ({ PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LC_ALL: 'C', LANG: 'C' });
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

/** ps 출력 → Map(pid → {pid, ppid, pgid, start(ms), name}). 한 줄도 못 읽으면 null. start 는 초 단위까지만 정확하다. */
export function parsePs(text) {
  const map = new Map();
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+\w{3}\s+(\w{3})\s+(\d+)\s+(\d\d):(\d\d):(\d\d)\s+(\d{4})\s+(.*)$/);
    if (!m) continue;
    const mon = MONTHS[m[4]];
    const start = mon === undefined ? 0 : new Date(Number(m[9]), mon, Number(m[5]), Number(m[6]), Number(m[7]), Number(m[8])).getTime();
    map.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), start: Number.isFinite(start) ? start : 0, name: path.basename(m[10].trim()) });
  }
  return map.size ? map : null;
}

/** 프로세스 표(비동기). 실패 · 시간 초과면 null. */
export function readTableUnix({ timeoutMs = 8000 } = {}) {
  return new Promise((resolve) => {
    let out = '', done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    let child; try { child = spawn(PS_BIN, PS_ARGS, { env: psEnv(), stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return resolve(null); }
    const t = setTimeout(() => { try { child.kill(); } catch {} finish(null); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.on('error', () => finish(null));
    child.on('close', () => finish(parsePs(out)));
  });
}
/** 프로세스 표(동기). 실패면 null. */
export function readTableUnixSync({ timeoutMs = 8000 } = {}) {
  try {
    const r = spawnSync(PS_BIN, PS_ARGS, { env: psEnv(), encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 });
    return r.status === 0 ? parsePs(r.stdout) : null;
  } catch { return null; }
}

/** root 와 그 자손(root 포함). proctree.mjs 의 descendants 와 같은 규칙(부모 PID 일치 + 부모보다 먼저 시작하지 않음). */
function family(table, rootPid) {
  const root = table?.get(Number(rootPid)); if (!root) return [];
  const kids = new Map();
  for (const p of table.values()) { if (p.pid === p.ppid) continue; if (!kids.has(p.ppid)) kids.set(p.ppid, []); kids.get(p.ppid).push(p); }
  const out = [root], seen = new Set([root.pid]);
  for (let i = 0; i < out.length; i++) {
    for (const c of kids.get(out[i].pid) || []) { if (seen.has(c.pid) || c.start < out[i].start) continue; seen.add(c.pid); out.push(c); }
  }
  return out;
}
const sendKill = (pid, signal) => { try { process.kill(pid, signal); return true; } catch { return false; } };

/**
 * 그 PID 와 자손을 모두 끝낸다(윈도우의 `taskkill /PID n /T /F` 자리). 이름으로 고르지 않는다 — 항상 그 PID 에서 시작하는 가계도만.
 * 가상 터미널로 띄운 프로그램은 자기 프로세스 그룹의 우두머리이므로, 표에서 그것이 확인될 때만 그룹에 남은 것도 함께 끝낸다.
 */
export function killTreeUnix(pid, { table = readTableUnixSync(), signal = 'SIGKILL' } = {}) {
  pid = Number(pid);
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid || pid === process.ppid) return;
  const list = table ? family(table, pid) : [];
  const me = table?.get(process.pid);
  for (const p of [...list].reverse()) { if (p.pid !== process.pid && p.pid > 1) sendKill(p.pid, signal); }
  const root = table?.get(pid);
  if (root && root.pgid === pid && (!me || me.pgid !== pid)) sendKill(-pid, signal);
  if (!list.length) sendKill(pid, signal); // 표를 못 읽었거나 표에 없을 때: 그 PID 하나만
}

/**
 * 목록의 프로세스를 "번호 + 시작 시각이 같은 그 프로세스"일 때만 끝낸다(윈도우 killExact 자리).
 * 돌려주는 값 = Map(pid → 'killed' | 'other' | 'gone' | 'error'), 그 Map 의 when = Map(pid → 끝낸 때 · 없음을 본 때(ms)).
 * 표를 못 읽으면 null(아무것도 끝내지 않음).
 */
export async function killExactUnix(list, { timeoutMs = 10_000 } = {}) {
  const items = (list || []).filter((p) => Number.isInteger(p?.pid) && p.pid > 1 && Number.isFinite(p?.start) && p.start > 0);
  if (!items.length) return new Map();
  const table = await readTableUnix({ timeoutMs });
  if (!table) return null;
  const map = new Map(); map.when = new Map();
  for (const p of items) {
    const now = table.get(p.pid);
    if (!now) { map.set(p.pid, 'gone'); map.when.set(p.pid, Date.now()); continue; }
    if (Math.abs(now.start - p.start) > 1000) { map.set(p.pid, 'other'); continue; }
    if (p.pid === process.pid) { map.set(p.pid, 'error'); continue; }
    if (sendKill(p.pid, 'SIGKILL')) { map.set(p.pid, 'killed'); map.when.set(p.pid, Date.now()); }
    else { map.set(p.pid, 'gone'); map.when.set(p.pid, Date.now()); }
  }
  return map.size ? map : null;
}

/**
 * 그 PID 의 프로세스가 아직 돌고 있는가. 끝났지만 부모가 아직 거두지 않은 것(좀비)은 "없음"으로 본다 —
 * 방금 끝낸 자식은 이벤트 루프가 한 번 돌기 전까지 좀비로 남아 신호 0 검사에는 살아 있는 것처럼 보이기 때문이다.
 */
export function aliveUnix(pid) {
  try { process.kill(pid, 0); } catch (e) { return e?.code === 'EPERM'; }
  try {
    const r = spawnSync(PS_BIN, ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000 });
    const st = String(r.stdout || '').trim();
    return st !== '' && !st.startsWith('Z');
  } catch { return true; }
}

// ───────────────────────── 파일 · 폴더 · 주소 열기 ─────────────────────────
const OPEN_BIN = '/usr/bin/open';
/** 파일을 기본 앱으로, 폴더를 파인더로, 주소를 기본 브라우저로 연다(윈도우의 explorer.exe · `cmd /c start` 자리). */
export function openWithSystem(target) {
  spawn(OPEN_BIN, [String(target)], { detached: true, stdio: 'ignore' }).unref();
}

// ───────────────────────── 경로 ─────────────────────────
/** 화면 · 대화에서 온 경로 글자가 맥의 절대 경로인가 */
export const isAbsPath = (p) => typeof p === 'string' && p.startsWith('/');
/** 미리보기 · 열기를 막는 시스템 자리(윈도우의 windows · program files · programdata 자리) */
const SYSTEM_DIRS = /^\/(?:System|Library|usr|bin|sbin|etc|var|private|dev|cores|Applications)(?:\/|$)/;
export const isSystemPath = (file) => SYSTEM_DIRS.test(String(file || '')) && !/^\/(?:private\/)?(?:var\/folders|tmp)\//.test(String(file || ''));
/** 경로 비교용 글자: 끝의 '/' 를 떼고 소문자로(맥의 기본 파일 시스템은 대소문자를 가리지 않는다) */
export const pathKey = (p) => String(p || '').replace(/\/+$/, '').normalize('NFC').toLowerCase();

// ───────────────────────── 자식 프로그램에 줄 환경 값 ─────────────────────────
// 독(Dock)에서 띄운 앱은 PATH 가 기본값(/usr/bin:/bin:/usr/sbin:/sbin)뿐이고 언어 설정(LANG)이 없다(2026-12-15 맥미니 실측).
// 그래서 에이전트를 띄우기 전에 흔한 설치 자리와 UTF-8 언어 설정을 채워 준다. 이미 있는 값은 건드리지 않는다.
let localeCache;
/** 이 맥의 UTF-8 언어 설정 이름(예: ko_KR.UTF-8). 시스템에 없는 조합이면 en_US.UTF-8. */
export function systemLocale() {
  if (localeCache !== undefined) return localeCache;
  let name = '';
  try { name = String(spawnSync('/usr/bin/defaults', ['read', '-g', 'AppleLocale'], { encoding: 'utf8', timeout: 3000 }).stdout || '').trim().replace(/@.*$/, ''); } catch {}
  const ok = /^[a-z]{2,3}_[A-Z]{2}$/.test(name) && fs.existsSync(`/usr/share/locale/${name}.UTF-8`);
  localeCache = ok ? `${name}.UTF-8` : 'en_US.UTF-8';
  return localeCache;
}
/** env 를 고쳐서 돌려준다: PATH 뒤에 흔한 자리를 더하고(이미 있으면 그대로), LANG · LC_ALL 이 다 없으면 LANG 을 채운다. */
export function fillEnv(env, { home = os.homedir(), locale = systemLocale } = {}) {
  const cur = String(env.PATH || '').split(':').filter(Boolean);
  const extra = [path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  for (const d of extra) if (!cur.includes(d)) cur.push(d);
  env.PATH = cur.join(':');
  if (!env.LANG && !env.LC_ALL) env.LANG = typeof locale === 'function' ? locale() : locale;
  return env;
}

/** 원격 접속(SSH)의 표시. 이 값이 있으면 공식 프로그램(agy 1.5.31)은 "원격 접속"으로 보고 로그인 때 브라우저를 열지 않는다. */
export const REMOTE_MARKS = Object.freeze(['SSH_CLIENT', 'SSH_CONNECTION', 'SSH_TTY']);
/** 맥이 앱으로 띄운 프로세스(__CFBundleIdentifier 가 있다)가 물려받은 원격 접속 표시를 env 에서 지운다.
 *  원격 접속에서 `open` 으로 앱을 띄우면 그 접속의 환경 값이 앱에 그대로 들어온다(2026-12-16 맥미니 확인). 앱이 아닌 프로세스의 env 는 건드리지 않는다. */
export function dropRemoteMarks(env) {
  if (!env.__CFBundleIdentifier) return env;
  for (const k of REMOTE_MARKS) delete env[k];
  return env;
}

// ───────────────────────── 안티그래비티 ─────────────────────────
/** 진짜 홈 폴더(HOME 을 계정 폴더로 바꿔 받은 환경에서도 같은 값) */
export function realHomeMac() { try { return os.userInfo().homedir; } catch { return os.homedir(); } }
/** 공식 설치 자리(~/.local/bin/agy — 공식 설치 스크립트의 기본 자리)의 실행 파일. 없으면 PATH 에서 찾고, 그래도 없으면 null. */
export function agyPathMac(env = process.env) {
  const p = path.join(realHomeMac(), '.local', 'bin', 'agy');
  try { fs.accessSync(p, fs.constants.X_OK); if (fs.statSync(p).isFile()) return p; } catch {}
  return which('agy', env) || null;
}

/** `open` 에 넘기면 실행돼 버리는 파일인가 — 실행 묶음·스크립트 확장자이거나, 확장자가 없는데 실행 권한이 있는 파일(터미널에서 실행된다). */
const RUNNABLE_EXT = /\.(app|command|tool|sh|zsh|bash|pkg|mpkg|dmg|scpt|scptd|applescript|workflow|action|terminal|jar|py|rb|pl)$/i;
export function isRunnableFile(file) {
  const f = String(file || '');
  if (RUNNABLE_EXT.test(f)) return true;
  if (/\.[A-Za-z0-9]{1,8}$/.test(f)) return false;
  try { return (fs.statSync(f).mode & 0o111) !== 0; } catch { return false; }
}

// ───────────────────────── 메모리 ─────────────────────────
/** 맥에서 "쓸 수 있는 메모리"(바이트). os.freemem() 은 완전히 빈 쪽만 세어 늘 꽉 찬 것처럼 보이므로,
 *  바로 내줄 수 있는 쪽(비활성 · 추측 · 비울 수 있는 쪽)을 더한다. 재지 못하면 os.freemem(). */
export function freeMemoryMac({ run = spawnSync } = {}) {
  try {
    const r = run('/usr/bin/vm_stat', [], { encoding: 'utf8', timeout: 2000 });
    const out = String(r?.stdout || '');
    const page = Number((/page size of (\d+) bytes/.exec(out) || [])[1]) || 16384;
    const n = (label) => Number((new RegExp(label + ':\\s+(\\d+)').exec(out) || [])[1]) || 0;
    const pages = n('Pages free') + n('Pages inactive') + n('Pages speculative') + n('Pages purgeable');
    return pages > 0 ? Math.min(os.totalmem(), pages * page) : os.freemem();
  } catch { return os.freemem(); }
}
