// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 에이전트 어댑터 — Claude Code. 이 CLI 에만 해당하는 것(목록 뼈대·권한 칸·실행 명령·fast 설정)을 한 파일에 모은다.
// 바깥은 daemon/agents.mjs 의 공개 함수(normalize·buildCommand …)로만 쓴다 — 여기 함수는 그 안에서 불린다.
//   claude --chrome --model <id> --effort <effort> [--settings state\fast-mode.json] --session-id <UUID>      (재개: --resume <UUID>)
//           --settings = Opus 세션에만 fast 모드 항상 켬(사용자 결정 2026-09-10). settings.json 무접촉.
//           --chrome = Claude in Chrome(로그인된 실제 크롬 조작) 항상 켬 — 사용자 결정 2026-09-11. 확장 「Claude」가 없으면 도구만 안 붙고 세션은 정상.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { soulRoot } from '../paths.mjs';
import { normCwd } from '../recordutil.mjs';
import { preTrust as trustBeforeSpawn } from '../trust.mjs';

export const id = 'claude';
const FACE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(soulRoot(), '_agent', 'claude');
const STATE = process.env.IRIS_FACE_STATE || path.join(FACE_ROOT, 'state');

// 클로드 /fast 항상 켬(사용자 결정 2026-09-10) — fast를 지원하는 모델(Opus)에만, settings.json 무접촉:
// Face 소유의 작은 설정 파일 { fastMode: true } 를 --settings 로 넘긴다(--settings 는 user 설정보다 우선).
// 공백·한글·〖〗가 든 이 경로가 cmd.exe /c 를 거쳐도 그대로 도착함을 node-pty 로 실측(2026-09-10).
// 2026-09-23: `opus` 별칭이 CLI 2.1.280부터 Opus 5.5 — 이전 Opus 5 는 전체 ID 항목이며 둘 다 fast 지원.
// v2.102: 모델 목록은 daemon/models.mjs 가 그 PC CLI 에서 읽어 바꾼다 — fast 판정도 별칭이 아니라 풀어 낸 정확한 이름(opus 계열)으로.
export const isFast = (model, actual) => model === 'opus' || /^claude-opus-/.test(actual || model || '');
const FAST_SETTINGS = path.join(STATE, 'fast-mode.json');
function fastSettingsFile() {
  const want = JSON.stringify({ fastMode: true }, null, 2) + '\n';
  try { if (fs.readFileSync(FAST_SETTINGS, 'utf8') === want) return FAST_SETTINGS; } catch {}
  fs.mkdirSync(STATE, { recursive: true }); fs.writeFileSync(FAST_SETTINGS, want, 'utf8');
  return FAST_SETTINGS;
}

/** 목록 뼈대(AGENTS.claude 그 자체 — models 배열은 daemon/models.mjs 가 제자리에서 바꾼다) */
export const table = {
  label: 'Claude',
  // 🔴 아래는 **예비 목록**이다 — 그 PC 의 CLI 에게서 목록을 얻지 못했을 때만 보인다. 실제 목록 · 이름 · 순서 · 기본 모델은
  // daemon/models.mjs 가 그 PC 의 CLI 에게 물어 정한다(이름 = 실제 모델, 2026-11-10 · CLI 에게 직접 묻기, 2026-12-08).
  // 🔴 2026-12-12 사용자 규칙(모델 선택 목록의 세 규칙): 목록 = CLI 가 내놓는 모델 전부 · 이름 그대로 · 새 모델은 저절로.
  //   그래서 여기에는 판 번호도, CLI 가 내놓지 않는 지난 판 줄도 적지 않는다 — 터미널에 넘기는 짧은 이름 넷뿐이고,
  //   이름표도 그 짧은 이름 그대로다(손으로 적은 판 번호는 낡는다). CLI 가 답하면 「Opus 5.5」처럼 정확한 이름으로 바뀐다.
  //   순서 = 2026-12-12 CLI 2.1.346 이 준 순서. 검사 = npm run verify:model-list.
  models: [
    { id: 'opus',   label: 'opus' },
    { id: 'fable',  label: 'fable' },
    { id: 'sonnet', label: 'sonnet' },
    { id: 'haiku',  label: 'haiku' },
  ],
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  default: { model: 'opus', effort: 'high' },
  // --permission-mode (빈 값 = 설정 파일 settings.json 대로)
  permissions: [
    { id: '', label: '설정 파일대로' }, { id: 'bypassPermissions', label: '전부 허용' }, { id: 'acceptEdits', label: '편집 자동 허용' },
    { id: 'auto', label: '자동' }, { id: 'dontAsk', label: '묻지 않음' }, { id: 'manual', label: '매번 묻기' }, { id: 'plan', label: '계획만' },
  ],
};

/** 권한 칸: 클로드는 permission 하나만 쓴다(코덱스 칸 approval·sandbox 는 빈 값) */
export function permissionFields(sel, t) {
  return { permission: t.permissions.some(p => p.id === sel.permission) ? sel.permission : '', approval: '', sandbox: '' };
}
/** 목록 항목에 정확한 이름(actual)이 없을 때 CLI 에 넘길 이름: 모름(null — 판 번호 없는 별칭일 때) */
export const actualFallback = () => null;
/** 재개가 지켜도 되는 "쓰던 정확한 모델 이름"의 머리 글자(이름 모양 검사는 agents.mjs 가 먼저 한다) */
export const actualPrefix = 'claude-';
/** 권한 표시용 짧은 말(tables = AGENTS 표 — 이름표는 부르는 그 순간의 표에서 찾는다) */
export function permLabel(s, tables) {
  return [...(isFast(s.model, s.modelActual) ? ['⚡ fast'] : []), ...(s.permission ? [(tables.claude.permissions.find(p => p.id === s.permission)?.label || s.permission).replace('권한: ', '')] : [])].join(' · ');
}

/** 클로드 기록파일 폴더 이름: cwd에서 영숫자 외 전부 '-' (2026-09-08 실측 규칙) */
export const claudeProjectSlug = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');

/** 실행 명령(s = 정리된 선택값). 새 대화면 세션 id 를 여기서 정해 기록 경로를 미리 안다. */
export function buildCommand(s, cwd, { resumeId } = {}) {
  const sessionId = resumeId || randomUUID();
  const base = ['claude', '--chrome', '--model', s.modelActual || s.model, '--effort', s.effort, ...(s.permission ? ['--permission-mode', s.permission] : []), ...(isFast(s.model, s.modelActual) ? ['--settings', fastSettingsFile()] : [])];
  const args = resumeId ? [...base, '--resume', resumeId] : [...base, '--session-id', sessionId];
  const recordPath = path.join(CLAUDE_CONFIG_DIR, 'projects', claudeProjectSlug(cwd), `${sessionId}.jsonl`);
  return { file: 'cmd.exe', args: ['/c', ...args], sessionId, recordPath, resumeCmd: `claude --resume ${sessionId}`, cmdline: args.join(' ') };
}

// ───────────────────────── 세션을 띄우기 직전 ─────────────────────────
/** 폴더 신뢰 물음 선답: 이 폴더의 "Do you trust…" 를 미리 "예"로 적어 둔다(env = 자식에게 줄 환경 — 설정 폴더는 거기 것이 먼저). 절대 던지지 않는다. */
export const preTrust = (cwd, env) => trustBeforeSpawn({ agent: id, cwd, env, fallback: { claudeConfigDir: CLAUDE_CONFIG_DIR } });

// ───────────────────────── 보조 작업(서브에이전트) ─────────────────────────
//   <기록파일 폴더>\<세션id>\subagents\agent-<id>.jsonl + agent-<id>.meta.json(description·model·agentType·toolUseId)
//   부모 연결 = meta.toolUseId ↔ 부모의 Agent 도구호출 id. 완료 = 부모 기록에 그 id의 tool_result(동기형) 또는 <task-notification>(배경형).
//   (w = SubagentWatcher — 부모 세션의 기록 경로·세션 id 와 보조 목록 subs 를 지닌다)
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
/** 살펴볼 폴더들 */
export const subagentDirs = (w) => (w.sessionId ? [path.join(path.dirname(w.recordPath), w.sessionId, 'subagents')] : []);
export const subagentFilePrefix = 'agent-';
/** 보조 기록 파일 하나를 목록에 올린다(makeTail = 그 파일을 읽을 꼬리 읽기를 만드는 함수) */
export function addSubagent(w, file, makeTail) {
  const key = path.basename(file, '.jsonl').replace(/^agent-/, '');
  const meta = readJson(file.replace(/\.jsonl$/, '.meta.json')) || {};
  let born = null; try { born = fs.statSync(file).birthtime?.toISOString?.() || null; } catch {}
  w.subs.set(key, {
    key, file, agentType: meta.agentType || '', name: meta.description || meta.agentType || key, detail: meta.agentType ? `${meta.agentType}${meta.requestShape === 'background' ? ' · 배경 실행' : ''}` : '',
    model: meta.model || '', toolUseId: meta.toolUseId || null, background: meta.requestShape === 'background',
    status: 'running', startedAt: born, endedAt: null, lastAt: born, tools: 0, items: 0,
    tail: makeTail(file),
  });
  return true;
}
/** 끝났는가: 완료 신호 = 부모 기록의 tool_result/<task-notification>(같은 id면 최신 시각으로 갱신됨). 재개된 보조는 재개 시각보다 나중 신호만 완료로 본다.
 *  신호는 두 갈래 중 늦은 것: Agent 호출 id(finished) · 알림의 task-id = 보조 key(finishedByTask, SendMessage 재개 뒤의 알림은 이쪽에만 잡힌다 — v2.47.1). */
export function subagentDone(w, s, parentTail) {
  const fin = w.finishedAt(s, parentTail);
  return !!(fin && (!s.resumedAt || Date.parse(fin) > Date.parse(s.resumedAt)));
}
export const subagentEndedAt = (w, s, parentTail) => w.finishedAt(s, parentTail);

// ───────────────────────── 제목 생성(헤드리스) ─────────────────────────
/** 제목 한 줄을 짓게 할 실행 사양. 실행 파일을 못 찾으면 { skip: 이유 }. (exe 를 안 주면 findExe 로 찾는다) */
export function titleCommand({ system, request, exe, findExe, titleModel }) {
  const file = exe === undefined ? findExe() : exe;
  if (!file) return { skip: 'title gen skipped: claude.exe not found' };
  return { file, stdinText: null, args: ['-p', '--model', titleModel, '--effort', 'low', '--system-prompt', system, '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--output-format', 'text', '--', request] };
}
/** 헤드리스 출력에서 제목 재료: 출력 그대로 */
export const titleFromOutput = (out) => out;

// ───────────────────────── 기록 파일 찾기 ─────────────────────────
// 클로드는 세션 id 를 우리가 정해 넘기므로 기록 경로를 미리 안다(buildCommand 의 recordPath). 여기서는 그 기록이 "안 생겼을 때"만 본다.
const RELAUNCH_WATCH_MS = 15 * 60_000;
const UUID_JSONL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i;

/**
 * 클로드가 새 대화 번호로 스스로 재시작했는지 지켜본다(v2.99, 2026-11-09 학교 컴퓨터실 "대화창에 아무것도 안 나옴").
 * 클로드코드 2.1.27x 는 대화가 없을 때 시작 권유(전체화면 렌더러 등)를 수락하면 `--session-id` 로 준 번호를 버리고 새 번호로 다시 뜬다
 * → 우리가 예상한 기록 파일은 영영 안 생긴다. 예상 파일이 없으면 같은 프로젝트 폴더에서 이 세션 뒤에 생긴 새 기록 **하나**를 찾아 따라간다.
 * (sm = SessionManager — 카드 표·살아 있는 세션 표·저장·방송을 빌려 쓴다)
 */
export function watchRecord(sm, id, rec) {
  const since = Date.now(), expected = rec.recordPath;
  if (!expected) return;
  const tick = () => {
    if (!sm.sessions.has(id) || !sm.live.has(id) || rec.recordPath !== expected) return;
    if (fs.existsSync(expected) || Date.now() - since > RELAUNCH_WATCH_MS) return;
    const known = new Set([...sm.sessions.values()].filter(r => r !== rec).flatMap(r => [r.recordPath, ...(r.previous || []).map(p => p.recordPath)]).filter(Boolean).map(p => p.toLowerCase()));
    const found = findRelaunchedRecord({ dir: path.dirname(expected), cwd: rec.cwd, since, known });
    if (found) {
      rec.previous = [...(rec.previous || []), { agent: rec.agent, sessionId: rec.sessionId, recordPath: expected, until: new Date().toISOString(), reason: 'relaunched' }];
      rec.sessionId = found.sessionId; rec.recordPath = found.file; rec.resumeCmd = `claude --resume ${found.sessionId}`;
      sm.hooks.onLog?.(`${id} claude relaunched with a new session id → following ${found.sessionId} (expected ${path.basename(expected)} never appeared)`);
      sm.save(); sm.hooks.onList?.(); return;
    }
    setTimeout(tick, 3000);
  };
  setTimeout(tick, 3000);
}
/** 같은 프로젝트 폴더에서 since 뒤에 생긴, known 에 없는, cwd 가 같은 클로드 기록. 후보가 정확히 하나일 때만 돌려준다(둘 이상이면 고르지 않음).
 *  @returns {{file:string, sessionId:string}|null} */
export function findRelaunchedRecord({ dir, cwd, since, known = new Set() }) {
  let names; try { names = fs.readdirSync(dir); } catch { return null; }
  const hits = [];
  for (const f of names) {
    if (!UUID_JSONL.test(f)) continue;
    const full = path.join(dir, f);
    if (known.has(full.toLowerCase())) continue;
    let st; try { st = fs.statSync(full); } catch { continue; }
    if (!st.isFile() || Math.max(st.birthtimeMs || 0, st.mtimeMs) < since - 2000) continue;
    if (st.birthtimeMs && st.birthtimeMs < since - 2000) continue; // 이 세션보다 먼저 있던 기록(다른 창이 이어 쓰는 중)은 아니다
    const recCwd = readRecordCwd(full);
    if (recCwd == null || normCwd(recCwd) !== normCwd(cwd)) continue;
    hits.push({ file: full, sessionId: f.slice(0, -'.jsonl'.length) });
  }
  return hits.length === 1 ? hits[0] : null;
}
function readRecordCwd(file) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return null; }
  try {
    const buf = Buffer.alloc(256 * 1024); const n = fs.readSync(fd, buf, 0, buf.length, 0);
    for (const line of buf.subarray(0, n).toString('utf8').split('\n')) {
      if (!line.includes('"cwd"')) continue;
      try { const o = JSON.parse(line); if (typeof o.cwd === 'string') return o.cwd; } catch { /* 잘린 줄 */ }
    }
    return null;
  } finally { fs.closeSync(fd); }
}

// ───────────────────────── 계정이 바뀐 뒤 이어 열기(2026-12-14) ─────────────────────────
// 클로드코드(2.1.346 실측)는 기록에 그 대화를 시작한 계정(session-owner)을 적는다. 다른 계정으로 `--resume` 하면 뜨자마자 두 번 묻는다:
//   ① "This session belongs to another account" — ❯ Exit Claude Code / Change login / Copy to <메일> and continue   (처음 위치 = Exit)
//   ② "Copy this session to <메일>?"            — Continue / ❯ Go Back                                              (처음 위치 = Go Back)
// ②에서 Continue 를 고르면 **새 대화 번호**의 기록 파일이 곧바로 생기고(옛 대화의 사본 — 줄마다 forkedFrom.sessionId = 옛 번호), 그 뒤의 글은 새 파일에만 쓰인다.
// 창이 옛 파일만 보고 있으면 대화 화면에 새 글이 하나도 나오지 않는다(2026-12-14 사용자 신고: "터미널에는 출력이 됐는데 대화에서는 기록에 아직 안 보입니다").
// 실행 옵션(--fork-session · --session-id)으로는 이 물음을 없앨 수 없고 새 번호도 정할 수 없었다(같은 날 실측).
//   accountCopyPrompt = 그 두 화면을 알아본다(sessions.mjs 가 "사용자가 대시보드에서 고른 계정"일 때만 대신 답한다)
//   watchAccountCopy  = 이어 연 뒤 생긴 사본을 찾아 카드를 새 번호로 옮긴다
//   adoptAccountCopy  = 이미 어긋난 카드(옛 번호를 기억하는 카드)를 다시 열기 직전에 바로잡는다
// 검사 = npm run verify:account-copy
const HEAD_BYTES = 256 * 1024;
const COPY_FAST_MS = 1500, COPY_SLOW_MS = 10_000, COPY_FAST_FOR_MS = 3 * 60_000;

/**
 * 화면 맨 아래가 "다른 계정의 대화" 물음인가. 맨 아랫줄(안내줄)부터 줄 순서가 정확히 맞을 때만 알아본다 —
 * 대화 본문에 같은 낱말이 인용돼 있어도(이 물음을 설명하는 답 등) 걸리지 않게.
 * @param {string[]} lines 화면의 빈 줄을 뺀 줄들(sessions.mjs screenText 를 줄로 나눈 것)
 * @returns {{stage:1|2, email:string, move:number}|null} move = 목표 선택지까지 옮길 칸 수(양수 = 아래 · 음수 = 위 · 0 = 이미 그 자리)
 */
export function accountCopyPrompt(lines) {
  const L = (lines || []).map(l => String(l).replace(/\s+$/, '')).filter(l => l.trim());
  const n = L.length; if (n < 5) return null;
  const opt = (k) => (L[n + k] || '').replace(/^\s*❯?\s*/, '');
  const on = (ks) => { const hit = ks.filter(k => /^\s*❯/.test(L[n + k] || '')); return hit.length === 1 ? hit[0] : null; };
  const hint = opt(-1);
  if (/^enter to confirm\s+\S\s+esc to exit$/i.test(hint)) {
    const copy = opt(-2).match(/^Copy to (\S+@\S+) and continue$/);
    if (!copy || opt(-3) !== 'Change login' || opt(-4) !== 'Exit Claude Code') return null;
    const logged = opt(-5).match(/^Logged in as\s+(\S+@\S+)$/);
    if (!logged || logged[1] !== copy[1] || !/^Started as\s/.test(opt(-6)) || opt(-7) !== 'This session belongs to another account') return null;
    const cur = on([-4, -3, -2]); if (cur == null) return null;
    return { stage: 1, email: copy[1], move: -2 - cur };
  }
  if (/^enter to confirm\s+\S\s+esc to cancel$/i.test(hint)) {
    if (opt(-2) !== 'Go Back' || opt(-3) !== 'Continue') return null;
    const title = L.slice(Math.max(0, n - 9), n - 3).map(l => l.trim().match(/^Copy this session to (\S+@\S+)\?$/)).find(Boolean);
    if (!title) return null;
    const cur = on([-3, -2]); if (cur == null) return null;
    return { stage: 2, email: title[1], move: -3 - cur };
  }
  return null;
}

function readHead(file) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return null; }
  try { const buf = Buffer.alloc(HEAD_BYTES); const n = fs.readSync(fd, buf, 0, buf.length, 0); return buf.subarray(0, n).toString('utf8'); }
  catch { return null; } finally { fs.closeSync(fd); }
}
/** 기록 머리에서 읽는다: 맨 처음 적힌 주인 계정(owner) · 이 기록이 갈라져 나온 옛 대화 번호들(from, 소문자) */
export function recordLineage(file) {
  const text = readHead(file); if (text == null) return null;
  let owner = null; const from = new Set();
  for (const line of text.split('\n')) {
    if (!line.includes('"session-owner"') && !line.includes('"forkedFrom"') && !line.includes('"derived-from"')) continue;
    let o; try { o = JSON.parse(line); } catch { continue; } // 잘린 마지막 줄
    if (o.type === 'session-owner') { if (owner == null && typeof o.accountUuid === 'string') owner = o.accountUuid; continue; }
    if (typeof o.forkedFrom?.sessionId === 'string') from.add(o.forkedFrom.sessionId.toLowerCase());
    if (o.type === 'derived-from') for (const s of o.sessions || []) if (typeof s?.id === 'string') from.add(s.id.toLowerCase());
    if (owner != null && from.size) break; // 사본은 머리 몇 줄에서 다 알 수 있다
  }
  return { owner, from };
}
/**
 * oldFile 의 대화를 다른 계정으로 이어 가려고 클로드코드가 만든 사본을 같은 폴더에서 찾는다.
 * 조건 = 번호 꼴 이름 · known 에 없음 · 옛 기록보다(since 를 주면 그 시각보다) 나중에 생김 · 머리에 "옛 번호에서 갈라짐" 표시 ·
 *        주인 계정이 옛 기록과 다름(같은 계정이 만든 사본 = 사용자가 `--fork-session` 으로 따로 연 다른 대화) · 옛 기록보다 나중까지 쓰임.
 * newest=false(이어 연 직후) → 후보가 정확히 하나일 때만 · newest=true(다시 열기 직전) → 가장 나중까지 쓰인 것.
 * seen = 사본이 아님을 이미 확인한 파일 이름(지켜보는 동안 같은 파일을 다시 읽지 않으려고)
 * @returns {{file:string, sessionId:string}|null}
 */
export function findAccountCopy({ oldFile, known = new Set(), since = 0, newest = false, seen = null }) {
  const dir = path.dirname(oldFile), oldId = path.basename(oldFile, '.jsonl').toLowerCase();
  let names, oldSt; try { names = fs.readdirSync(dir); oldSt = fs.statSync(oldFile); } catch { return null; }
  let oldOwner; // 후보가 나왔을 때 한 번만 읽는다
  const hits = [];
  for (const f of names) {
    if (!UUID_JSONL.test(f)) continue;
    const full = path.join(dir, f), key = full.toLowerCase(), sid = f.slice(0, -'.jsonl'.length);
    if (sid.toLowerCase() === oldId || known.has(key) || seen?.has(key)) continue;
    let st; try { st = fs.statSync(full); } catch { continue; }
    if (!st.isFile()) continue;
    if ((st.birthtimeMs || st.mtimeMs) < Math.max(since, oldSt.birthtimeMs || 0) - 2000) { seen?.add(key); continue; } // 옛 기록보다 · 이어 열기보다 먼저 있던 기록
    const settled = Date.now() - st.mtimeMs > 15_000; // 방금 생겨 아직 쓰는 중인 파일은 다음에 다시 본다
    const lin = st.size ? recordLineage(full) : null;
    if (!lin || !lin.from.has(oldId)) { if (settled) seen?.add(key); continue; }
    if (oldOwner === undefined) oldOwner = recordLineage(oldFile)?.owner ?? null;
    if (!lin.owner || !oldOwner || lin.owner === oldOwner) { if (settled) seen?.add(key); continue; }
    if (st.mtimeMs < oldSt.mtimeMs - 5000) continue;
    hits.push({ file: full, sessionId: sid, mtime: st.mtimeMs });
  }
  if (!hits.length || (!newest && hits.length !== 1)) return null;
  const pick = hits.sort((a, b) => b.mtime - a.mtime)[0];
  return { file: pick.file, sessionId: pick.sessionId };
}
/** 다른 카드가 보고 있는 기록 · 이 카드가 지나온 기록(되돌아가지 않게) */
function takenRecords(sm, rec) {
  return new Set([...sm.sessions.values()].flatMap(r => [r === rec ? null : r.recordPath, ...(r.previous || []).map(p => p.recordPath)]).filter(Boolean).map(p => p.toLowerCase()));
}
function followCopy(sm, id, rec, found, why) {
  const was = rec.sessionId;
  rec.previous = [...(rec.previous || []), { agent: rec.agent, sessionId: rec.sessionId, recordPath: rec.recordPath, until: new Date().toISOString(), reason: 'account-copy' }];
  rec.sessionId = found.sessionId; rec.recordPath = found.file; rec.resumeCmd = `claude --resume ${found.sessionId}`;
  sm.hooks.onLog?.(`${id} claude continued this conversation in a copy for another account → following ${found.sessionId} (was ${was}; ${why})`);
}
/**
 * 이어 연(--resume) 뒤에 부른다: 클로드코드가 다른 계정용 사본을 만들면 카드를 그 사본으로 옮긴다(서버는 recordPath 가 바뀌면 그 파일을 처음부터 다시 읽는다).
 * 묻는 화면에 사용자가 한참 뒤에 답할 수도 있으므로 시간 제한을 두지 않는다 — 처음 3분은 1.5초, 그 뒤로는 10초마다 폴더의 새 파일만 본다.
 * 그만두는 때 = 사본을 찾음 · 세션이 끝남 · 다시 이어 엶(프로세스가 바뀜 — 그때 새로 지켜본다) · 다른 길로 기록이 바뀜.
 */
export function watchAccountCopy(sm, id, rec) {
  const since = Date.now(), expected = rec.recordPath, pid = rec.pid, seen = new Set();
  if (!expected) return;
  const tick = () => {
    if (sm.sessions.get(id) !== rec || !sm.live.has(id) || rec.recordPath !== expected || rec.pid !== pid) return;
    let found = null; try { found = findAccountCopy({ oldFile: expected, known: takenRecords(sm, rec), since, seen }); } catch { /* 폴더를 잠깐 못 읽음 — 다음에 다시 */ }
    if (found) { followCopy(sm, id, rec, found, 'after resume'); sm.save(); sm.hooks.onList?.(); return; }
    const t = setTimeout(tick, Date.now() - since < COPY_FAST_FOR_MS ? COPY_FAST_MS : COPY_SLOW_MS); t.unref?.();
  };
  const t = setTimeout(tick, 800); t.unref?.();
}
/**
 * 다시 열기(--resume) 직전에 부른다: 카드가 기억하는 대화가 이미 다른 계정용 사본으로 이어졌으면(이 장치가 없던 판에서 계정을 바꾼 카드 ·
 * 창 밖 터미널에서 이어 간 대화) 그 사본으로 옮긴다. 사본이 다시 사본으로 이어졌으면 끝까지 따라간다.
 * @returns {number} 옮긴 횟수
 */
export function adoptAccountCopy(sm, id, rec) {
  let moved = 0;
  for (; moved < 8 && rec.recordPath && rec.sessionId; moved++) {
    let found = null; try { found = findAccountCopy({ oldFile: rec.recordPath, known: takenRecords(sm, rec), newest: true }); } catch {}
    if (!found) break;
    followCopy(sm, id, rec, found, 'before resume');
  }
  if (moved) sm.save();
  return moved;
}
