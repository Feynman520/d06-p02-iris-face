// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 경로 자립 — 다른 영혼 폴더(예: C:\NOVA\_agent\shared\tools\iris-face)에서 실행돼도
// 이 파일 위치를 기준으로 영혼 폴더 루트·공유 도구 폴더를 스스로 찾는다.
// 루트 탐색 자체는 workspace.mjs 의 findRoot() 를 재사용한다(여기서 새로 만들지 않는다).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRoot } from './workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** 영혼 폴더 루트. IRIS_ROOT 환경변수가 있으면 그것이 우선(findRoot 안에서 처리). */
export const soulRoot = () => findRoot(path.join(HERE, '..'));

/** 여러 프로젝트가 공유하는 도구 폴더: <root>\_agent\shared\tools */
export const toolsDir = () => path.join(soulRoot(), '_agent', 'shared', 'tools');

/**
 * 플래너 장부 폴더(설계 조각 ③, 2026-11-22). 앱 폴더 밖에 둔다 — 앱을 지우거나 다시 깔아도 일정은 남는다.
 * (시험 데몬) IRIS_FACE_STATE\planner → IRIS_PLANNER_DIR → <영혼>\_agent\planner.
 * 시험 데몬은 진짜 장부를 건드리지 않는다 — 시험 상태 폴더가 정해져 있으면 다른 지정보다 그것이 먼저다.
 */
export function plannerDir(env = process.env) {
  if (env.IRIS_FACE_STATE) return path.join(env.IRIS_FACE_STATE, 'planner');
  if (env.IRIS_PLANNER_DIR) return env.IRIS_PLANNER_DIR;
  return path.join(soulRoot(), '_agent', 'planner');
}

/** 공유 도구 폴더 아래 한 도구의 경로: toolPath('document-mcp', 'hwp') 형태 */
export const toolPath = (name, ...rel) => path.join(toolsDir(), name, ...rel);

/** TeamClaude 대시보드 폴더 — 환경변수 TEAMCLAUDE_DASH_DIR → 공유 도구 폴더 → 옛 자리(이 PC 자리) 순서로 첫 존재. 없으면 null(= 한도·대시보드 기능 끔). */
export function dashDir() {
  const candidates = [
    process.env.TEAMCLAUDE_DASH_DIR,
    path.join(toolsDir(), 'teamclaude-dash'),
    path.join(soulRoot(), '_agent', 'claude', 'tools', 'teamclaude-dash'),
  ].filter(Boolean);
  for (const c of candidates) { try { if (fs.existsSync(c)) return c; } catch {} }
  return null;
}

/**
 * IRIS Doctor(먹통일 때 부르는 진단 · 치료 도구)의 자리 — IRIS_DOCTOR_DIR → 공유 도구 폴더 → 이 PC 자리 순서. 없으면 null(= 설정의 IRIS Doctor 묶음 숨김).
 * → { dir, startFile, program, broken } · broken = 폴더는 있는데 시작 파일 · 프로그램 가운데 하나가 없음(설치가 상한 것 — "없음"으로 숨기지 않는다: 고장 난 복구 도구의 입구가 사라지면 안 된다).
 * IRIS_DOCTOR_DIR 이 정해져 있으면 그 자리만 본다(시험 폴더를 잘못 적었을 때 진짜 자리로 넘어가지 않게).
 */
export function doctorPlace(env = process.env) {
  // 시험 데몬(IRIS_FACE_STATE 가 정해짐)은 자리를 따로 적어 주지 않으면 Doctor 가 없는 것으로 본다 — 시험이 진짜 Doctor(연결 카드 · 바깥 창)에 닿지 않게.
  const candidates = env.IRIS_DOCTOR_DIR ? [env.IRIS_DOCTOR_DIR] : env.IRIS_FACE_STATE ? [] : [path.join(toolsDir(), 'iris-doctor'), path.join(soulRoot(), '_agent', 'claude', 'tools', 'iris-doctor')];
  const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
  for (const dir of candidates) {
    const startFile = path.join(dir, 'IRIS Doctor.cmd'), program = path.join(dir, 'iris-doctor.mjs');
    const a = isFile(startFile), b = isFile(program);
    if (a || b) return { dir, startFile, program, broken: !(a && b), hasStart: a, hasProgram: b };
  }
  return null;
}

/**
 * 비서 CLI(클로드 · 코덱스)를 새 판으로 올리는 바깥 도구의 자리(2026-12-12). 데몬은 이 도구를 한 시간마다 깨우기만 한다(daemon/agentkick.mjs)
 * — 새 판 확인 · 받기 · 검증 · 설치는 전부 그 도구가 한다.
 *   installed = <공유 도구 폴더>\updater\agents.mjs      설치 패키지의 비서 업데이트 도구(`--kick`)
 *   dev       = <영혼>\_agent\claude\scripts\codex-autoupdate.ps1   이 PC 자리 — 코덱스 대화를 열 때 돌던 그 스크립트(`-Hook`)
 * 둘 다 없으면 null(= 깨우지 않음). 시험 데몬(IRIS_FACE_STATE 가 정해짐)은 없는 것으로 본다 — 시험이 진짜 CLI 를 업데이트하지 않게.
 * root · tools 는 시험용 주입 지점.
 */
export function agentUpdaterPlace(env = process.env, { root = soulRoot, tools = toolsDir } = {}) {
  if (env.IRIS_FACE_STATE) return null;
  const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
  const installed = path.join(tools(), 'updater', 'agents.mjs');
  if (isFile(installed)) return { kind: 'installed', file: installed };
  const dev = path.join(root(), '_agent', 'claude', 'scripts', 'codex-autoupdate.ps1');
  if (isFile(dev)) return { kind: 'dev', file: dev };
  return null;
}

/** 로그인 열쇠 감시 도구(iris-auth: status.mjs·longkey.mjs) 폴더 — IRIS_AUTH_DIR → 공유 도구 폴더 → 옛 자리 순서로 첫 존재. 없으면 null(= 인증 절 숨김). */
export function authDir() {
  const candidates = [
    process.env.IRIS_AUTH_DIR,
    path.join(toolsDir(), 'iris-auth'),
    path.join(soulRoot(), '_agent', 'claude', 'tools', 'iris-auth'),
  ].filter(Boolean);
  for (const c of candidates) { try { if (fs.existsSync(path.join(c, 'status.mjs'))) return c; } catch {} }
  return null;
}

/** TeamClaude 대시보드 뷰어 포트(기본 3457). 환경변수 TEAMCLAUDE_DASH_PORT 로 바꾼다. */
export const dashPort = () => Number(process.env.TEAMCLAUDE_DASH_PORT) || 3457;

// ---- 파이썬 실행 파일(2026-09-11 매듭 풀기): 환경변수 → 자동 탐색 → null(그 기능 끔). 사람 PC마다 다른 경로를 소스에 굳히지 않는다. ----
let pyCache; // undefined = 아직 안 찾음, null = 없음
/**
 * 파이썬 3 실행 파일 경로. 우선순위: IRIS_FACE_PYTHON → %LOCALAPPDATA%\Programs\Python\Python3xx(높은 버전 먼저)
 * → PATH 의 python.exe(스토어 스텁 WindowsApps 는 제외) → null. 결과는 프로세스 안에서 한 번만 계산한다.
 */
export function pythonExe() {
  if (pyCache !== undefined) return pyCache;
  const found = [];
  const env = process.env.IRIS_FACE_PYTHON; if (env) found.push(env);
  const la = process.env.LOCALAPPDATA;
  if (la) {
    const base = path.join(la, 'Programs', 'Python');
    try {
      fs.readdirSync(base).filter(d => /^Python3\d+$/i.test(d)).sort((a, b) => Number(b.slice(6)) - Number(a.slice(6)))
        .forEach(d => found.push(path.join(base, d, 'python.exe')));
    } catch {}
  }
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir || /WindowsApps/i.test(dir)) continue;
    found.push(path.join(dir, process.platform === 'win32' ? 'python.exe' : 'python3'));
  }
  pyCache = found.find(p => { try { return fs.existsSync(p); } catch { return false; } }) || null;
  return pyCache;
}

/** IRIS 잔여물 청소기(orphan-sweeper.py) — 환경변수 IRIS_FACE_SWEEPER → CLAUDE_CONFIG_DIR\scripts → <root>\_agent\claude\scripts 순서로 첫 존재. 없으면 null(= 메모리 계기판의 「잔여물 미리보기」 숨김, v2.78). */
export function sweeperPath() {
  const candidates = [
    process.env.IRIS_FACE_SWEEPER,
    process.env.CLAUDE_CONFIG_DIR && path.join(process.env.CLAUDE_CONFIG_DIR, 'scripts', 'orphan-sweeper.py'),
    path.join(soulRoot(), '_agent', 'claude', 'scripts', 'orphan-sweeper.py'),
  ].filter(Boolean);
  for (const c of candidates) { try { if (fs.existsSync(c)) return c; } catch {} }
  return null;
}

/** 설치기가 남긴 영수증(package-receipt.json). 없으면 null. */
export function readReceipt() {
  try {
    const p = path.join(soulRoot(), '_agent', 'setup', 'package-receipt.json');
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch { return null; }
}
