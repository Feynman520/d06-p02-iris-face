// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 안티그래비티의 계정 폴더(2026-12-14 사용자 요청 "안티그래비티도 한 번 로그인하면 유지 — 새 계정을 추가해도 기존 로그인이 풀리지 않게").
//
// 공식 프로그램(agy 1.5.30 에서 확인)에는 계정마다 다른 폴더를 쓰는 옵션이 없다. 로그인은 윈도우 자격 증명 저장소 한 곳에 두고,
// 자료(대화 · 설정)는 홈 폴더(%USERPROFILE%) 아래 .gemini 에서 찾는다. 그래서 계정마다 로그인을 따로 지니게 하려면 둘을 함께 준다:
//   · USERPROFILE = 그 계정의 폴더                       → 자료와 로그인을 그 폴더에서 찾는다
//   · AGY_CLI_FORCE_FILE_TOKEN_STORAGE = 1               → 로그인을 공용 저장소가 아니라 그 폴더의 파일에 둔다
// 로그인 파일을 만들고 읽고 고치는 것은 끝까지 공식 프로그램이다 — 이 모듈은 그 파일의 이름도 모르고, 열지도 옮기지도 않는다.
//
// 홈 폴더를 바꾸면 안티그래비티가 대화 중에 띄우는 도구들도 바뀐 홈 폴더를 본다. 그래서 계정 폴더를 진짜 홈 폴더처럼 보이게 이어 붙인다:
//   ① .gemini 의 지침 · 훅 · MCP 설정(config\)과 대화 기록(antigravity-cli\brain · conversations …) = 진짜 자리로 이음(폴더 = 접합점, 파일 = 같은 파일)
//   ② 진짜 홈 폴더 맨 위의 폴더들(.ssh · .config · 문서 · 다운로드 …)과 점으로 시작하는 파일 = 진짜 자리로 이음. AppData 와 .gemini 는 잇지 않는다.
// 🔴 접합점은 지울 때 위험하다 — 접합점을 따라 들어가 지우는 도구(윈도우 PowerShell 5.1 의 Remove-Item -Recurse 등)가 계정 폴더를 지우면 진짜 자료가 지워진다.
//    그래서 ②는 계정 폴더에 "목록 보기 거부"를 건 뒤에만 만든다(윈도우가 옛 프로필 접합점에 쓰는 것과 같은 방법): 폴더 안을 훑지 못하므로 따라 들어가 지우는 도구가
//    접합점에 닿지 못한다. 이름으로 여는 것(…\.ssh\config)은 그대로 된다. 거부를 걸지 못한 PC 에서는 ②를 만들지 않는다(①만 — 도구가 홈 폴더의 설정을 못 찾을 수 있다).
//    이 모듈이 지우는 것은 둘뿐이다: 달라진 파일 연결의 이름 하나(진짜 파일은 그대로) · 공식 프로그램이 계정 폴더에 먼저 만든 빈 폴더(연결로 바꾸려고). 연결 대상은 건드리지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const FILE_LOGIN_VAR = 'AGY_CLI_FORCE_FILE_TOKEN_STORAGE';
/** 홈 폴더를 정하는 환경 변수의 이름 — 윈도우 USERPROFILE, 맥 HOME(agy 1.5.31 은 맥에서 HOME 아래 .gemini 를 본다 — 2026-12-16 맥미니 확인) */
export const HOME_VAR = process.platform === 'win32' ? 'USERPROFILE' : 'HOME';
/** 계정이 달라도 같은 대화를 이어 가게 진짜 자리로 잇는 폴더(antigravity-cli 아래). 로그인 · 계정 상태가 들 수 있는 나머지는 계정마다 따로 둔다. */
export const SHARED_CLI_DIRS = Object.freeze(['brain', 'conversations', 'annotations', 'implicit']);
const INSTALL_STATE = Object.freeze(['jetski_state.pbtxt', 'installation_id']);
const NOT_SHARED_GEMINI = /^(?:antigravity-cli|antigravity-unified-session)$/i;   // 뒤의 것 = 로그인 방식 표시(계정마다 다르다)
// 맥의 Library 는 윈도우의 AppData 와 같은 자리다 — 계정 폴더가 그 아래에 있고(이으면 자기 자신을 품는다), 앱 자료는 계정끼리 나누지 않는다.
const SKIP_TOP = process.platform === 'win32' ? /^(?:appdata|\.gemini|ntuser.*|desktop\.ini|thumbs\.db)$/i
  : /^(?:library|\.gemini|\.trash|\.ds_store|\.cfusertextencoding|\.localized)$/i;
const SKIP_FILE = /\.(?:tmp|lock)$|\.iris-bak-/i;
const MAX_FILE = 4 * 1024 * 1024;

const envKey = (env, name) => Object.keys(env).find((k) => k.toUpperCase() === name);
const entry = (p) => { try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const samePlace = (a, b) => { try { return fs.realpathSync(a).toLowerCase() === fs.realpathSync(b).toLowerCase(); } catch { return false; } };
const noBom = (s) => (s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s);
const isProfilePath = (p) => /[\\/]IRIS[\\/]GateProfiles[\\/]antigravity[\\/]/i.test(String(p || ''));

/** 진짜 홈 폴더(계정 폴더를 홈으로 받은 환경에서 다시 불려도 진짜 자리를 돌려준다) */
export function realHome(base = process.env) {
  const k = envKey(base, HOME_VAR);
  const given = k && base[k];
  if (given && path.isAbsolute(given) && !isProfilePath(given)) return given;
  // 맥의 os.homedir() 은 HOME 을 그대로 돌려준다 — 계정 폴더를 HOME 으로 받은 환경에서도 진짜 자리를 얻도록 사용자 정보에서 읽는다.
  if (process.platform !== 'win32') { try { return os.userInfo().homedir; } catch {} }
  return os.homedir();
}
/** 진짜 .gemini (시험은 IRIS_GEMINI_DIR 로 임시 폴더를 준다 — agents/antigravity.setup.mjs 와 같은 규칙) */
export const realGemini = (base = process.env) => base.IRIS_GEMINI_DIR || path.join(realHome(base), '.gemini');

/** 공식 프로그램을 그 계정으로 띄울 환경. clean = 중계기 · 유료 연결 값을 뺀 환경(official-cli.mjs subscriptionEnv 의 결과). */
export function googleProfileEnv(clean, dir) {
  const env = { ...clean };
  for (const k of Object.keys(env)) if ([HOME_VAR, FILE_LOGIN_VAR].includes(k.toUpperCase())) delete env[k];
  env[HOME_VAR] = dir;
  env[FILE_LOGIN_VAR] = '1';
  return env;
}

// 폴더 잇기: 없으면 접합점을 만든다. 이미 있으면 같은 자리를 가리키는지만 본다(다른 것이 있으면 손대지 않는다).
function linkDir(source, target) {
  const s = entry(source);
  if (!s?.isDirectory() || s.isSymbolicLink()) return 'skip';
  const t = entry(target);
  if (!t) { fs.symlinkSync(source, target, 'junction'); return 'made'; }
  if (t.isSymbolicLink()) return samePlace(source, target) ? 'ok' : 'other';
  // 공식 프로그램이 먼저 만든 빈 폴더는 연결로 바꾼다. 내용이 있으면 그대로 둔다(그 계정의 것).
  if (t.isDirectory()) {
    try { fs.rmdirSync(target); } catch { return 'own'; }   // rmdir 은 빈 폴더만 지운다
    fs.symlinkSync(source, target, 'junction'); return 'made';
  }
  return 'other';
}
// 파일 잇기: 같은 파일을 가리키는 이름을 하나 더 만든다(하드 링크). 진짜 파일이 새로 쓰여(이름 바꾸기 방식) 달라졌으면 다시 잇는다.
function linkFile(source, target) {
  const s = entry(source);
  if (!s?.isFile() || s.size > MAX_FILE) return 'skip';
  const t = entry(target);
  if (t) {
    if (!t.isFile()) return 'other';
    try {
      const a = fs.statSync(source, { bigint: true }), b = fs.statSync(target, { bigint: true });
      if (a.ino === b.ino && a.dev === b.dev) return 'ok';
    } catch { return 'other'; }
    try { fs.unlinkSync(target); } catch { return 'other'; }   // 이름 하나를 뗀다(진짜 파일은 그대로)
  }
  try { fs.linkSync(source, target); return 'made'; }
  catch { try { fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); return 'copied'; } catch { return 'skip'; } }
}

// 폴더 신뢰 목록만 합친다(설정 파일의 다른 키는 그 계정의 것 그대로) — IRIS 가 진짜 설정에 더한 신뢰 폴더가 계정 폴더에서도 통하게.
function mergeTrust(source, target) {
  let real; try { real = JSON.parse(noBom(fs.readFileSync(source, 'utf8'))); } catch { return 'skip'; }
  const want = Array.isArray(real?.trustedWorkspaces) ? real.trustedWorkspaces.filter((p) => typeof p === 'string') : [];
  if (!entry(target)) {
    try { fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); return 'copied'; } catch { return 'skip'; }
  }
  let mine; try { mine = JSON.parse(noBom(fs.readFileSync(target, 'utf8'))); } catch { return 'other'; }
  if (!mine || typeof mine !== 'object' || Array.isArray(mine)) return 'other';
  const have = Array.isArray(mine.trustedWorkspaces) ? mine.trustedWorkspaces : mine.trustedWorkspaces === undefined ? [] : null;
  if (!have) return 'other';
  const low = new Set(have.filter((p) => typeof p === 'string').map((p) => p.toLowerCase()));
  const add = want.filter((p) => !low.has(p.toLowerCase()));
  if (!add.length) return 'ok';
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify({ ...mine, trustedWorkspaces: [...have, ...add] }, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, target); return 'merged';
  } catch { try { fs.unlinkSync(tmp); } catch {} return 'skip'; }
}

/** 계정 폴더에 "목록 보기 거부"가 걸려 있는가(= 이 프로세스도 그 폴더 안을 훑지 못한다) */
export function listingDenied(dir) {
  try { fs.readdirSync(dir); return false; } catch (e) { return e.code === 'EPERM' || e.code === 'EACCES'; }
}
/** 계정 폴더 하나에만 "모든 사용자 · 목록 보기 거부"를 건다(아래 폴더로 물려주지 않는다). 걸렸으면 true. */
export function denyListing(dir, env = process.env) {
  if (process.platform !== 'win32') return false;
  if (listingDenied(dir)) return true;
  const root = env[envKey(env, 'SYSTEMROOT')] || process.env.SystemRoot;
  const tool = root && path.join(root, 'System32', 'icacls.exe');
  if (!tool || !fs.existsSync(tool)) return false;
  try { spawnSync(tool, [dir, '/deny', '*S-1-1-0:(RD)'], { windowsHide: true, stdio: 'ignore', timeout: 15000 }); } catch { return false; }
  return listingDenied(dir);
}
/** 시험 · 정리용: 위에서 건 거부를 푼다 */
export function allowListing(dir, env = process.env) {
  if (process.platform !== 'win32') return;
  const root = env[envKey(env, 'SYSTEMROOT')] || process.env.SystemRoot;
  try { spawnSync(path.join(root, 'System32', 'icacls.exe'), [dir, '/remove:d', '*S-1-1-0'], { windowsHide: true, stdio: 'ignore', timeout: 15000 }); } catch {}
}

/**
 * 계정 폴더를 맞춘다(여러 번 불러도 같다 — 없는 것만 만들고, 달라진 연결만 다시 잇는다).
 * @param dir   계정 폴더(= 그 계정의 홈 폴더)
 * @param base  데몬의 환경(진짜 홈 폴더 · 진짜 .gemini 를 여기서 읽는다)
 * @param opts.mirror  진짜 홈 폴더의 맨 위를 이어 붙일지(기본 = 시험 데몬이 아니면 켬)
 * @returns {{shared:string[], mirrored:number, protected:boolean}}
 */
export function prepareGoogleHome(dir, base = process.env, { mirror = !base.IRIS_FACE_STATE } = {}) {
  const home = realHome(base), gemini = realGemini(base);
  if (!path.isAbsolute(dir) || samePlace(dir, home) || !entry(dir)?.isDirectory()) throw Error('계정 폴더를 확인할 수 없습니다.');
  const mine = path.join(dir, '.gemini'), cli = path.join(mine, 'antigravity-cli'), realCli = path.join(gemini, 'antigravity-cli');
  fs.mkdirSync(cli, { recursive: true });
  // ① .gemini — 대화 기록은 반드시 이어야 한다(안 이어지면 계정을 바꿀 때 대화가 갈라진다)
  const shared = [];
  for (const name of SHARED_CLI_DIRS) {
    const source = path.join(realCli, name);
    if (!entry(source) && (name === 'brain' || name === 'conversations')) fs.mkdirSync(source, { recursive: true });
    const how = linkDir(source, path.join(cli, name));
    if (how === 'made' || how === 'ok') shared.push(name);
    else if (name === 'brain' || name === 'conversations') throw Error('기존 대화 폴더의 위치가 다릅니다. 원본을 보존했습니다.');
  }
  if (entry(path.join(realCli, 'settings.json'))) mergeTrust(path.join(realCli, 'settings.json'), path.join(cli, 'settings.json'));
  // 설치 상태(처음 쓸 때의 안내를 이미 봤는지 · 설치 번호)는 처음 한 번 베껴 둔다 — 없으면 계정 폴더로 띄운 대화가 첫 실행 안내에서 멈춘다.
  // 계정의 것이 아니라 이 PC 의 것이다. 잇지 않고 베끼는 까닭 = 공식 프로그램이 그 파일을 새로 쓰면 연결이 끊긴다.
  for (const name of INSTALL_STATE) {
    const source = path.join(realCli, name), target = path.join(cli, name);
    try { if (entry(source)?.isFile() && !entry(target)) fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); } catch {}
  }
  let names = []; try { names = fs.readdirSync(gemini); } catch {}
  for (const name of names) {
    if (NOT_SHARED_GEMINI.test(name) || SKIP_FILE.test(name)) continue;
    const source = path.join(gemini, name), s = entry(source);
    if (s?.isDirectory()) linkDir(source, path.join(mine, name));
    else if (s?.isFile()) linkFile(source, path.join(mine, name));
  }
  // ② 진짜 홈 폴더의 맨 위 — "목록 보기 거부"를 건 뒤에만
  let mirrored = 0, guarded = false;
  if (mirror) {
    guarded = denyListing(dir, base);
    // 맥은 거부를 걸지 않고 잇는다: 맥의 연결(심볼릭 링크)은 폴더를 통째로 지우는 도구가 따라 들어가지 않고 연결만 지운다(위 🔴 의 위험이 없다).
    if (guarded || process.platform !== 'win32') {
      let top = []; try { top = fs.readdirSync(home); } catch {}
      for (const name of top) {
        if (SKIP_TOP.test(name)) continue;
        const source = path.join(home, name);
        let s; try { s = entry(source); } catch { continue; }
        if (!s || s.isSymbolicLink()) continue;
        try {
          const how = s.isDirectory() ? linkDir(source, path.join(dir, name))
            : s.isFile() && /^[._]/.test(name) && !SKIP_FILE.test(name) ? linkFile(source, path.join(dir, name)) : 'skip';
          if (how === 'made' || how === 'ok') mirrored++;
        } catch { /* 하나가 안 이어져도 나머지는 잇는다 */ }
      }
    }
  }
  return { shared, mirrored, protected: guarded };
}
