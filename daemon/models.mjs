// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// models.mjs — 모델 선택 칸의 이름 = 그 PC 에서 실제로 쓰는 모델(v2.102, 2026-11-10 사용자 지정 🔴).
//
// 사연: 클로드 `opus`·`fable` 같은 별칭이 실제로 어떤 모델인지는 그 PC 의 CLI 판이 정한다
//   (11/10 실측: CLI 2.1.321 `fable`=Fable 5.2 · 설치 패키지 2.1.272 `opus`=Opus 5 · `haiku`=Haiku 4.5).
//   그런데 화면 이름은 손으로 적어 두어 판이 바뀌면 어긋났다. 이제
//   ① 클로드: PATH 의 `claude` 를 심·전달 .cmd 를 따라가 실제 실행 파일까지 찾고, 그 안의 별칭 표
//      (`fable:"claude-fable-5-2"`)와 모델 표(`{id:"…",family:"…",display_name:"…"}`)를 읽어 이름을 정한다.
//      세션에는 별칭 대신 **풀어 낸 정확한 모델 이름**을 넘긴다 — 이름과 실제가 구조적으로 같다.
//      실행 파일이 바뀌면(자동 업데이트) 크기·수정 시각이 달라져 다시 읽는다.
//   ② 코덱스: 정확한 이름을 그대로 넘기므로 이름 = 실제. 다만 그 PC 코덱스가 모르는 모델은 오류가 나므로
//      코덱스가 스스로 받아 둔 `models_cache.json`(visibility=list)에 있는 것만 보인다(없으면 손 표 그대로).
//   ③ 그래도 어긋나면(세션 기록의 실제 응답 모델 ≠ 고른 모델) 화면이 경고한다(main.js · verify:models).
// 읽기 실패·실행 파일 없음이면 손 표로 돌아가되 클로드 별칭 이름에서 판 번호를 빼 거짓 판을 말하지 않는다.
//
// 🔴 2026-12-08 고침(사용자 원문: "다음에도 업데이트하더라도 정확한 모델명이 표시되어 선택할 수 있도록"):
//   CLI 2.1.339 부터 실행 파일 안에 위 ①의 표가 글자로 남지 않아 읽은 결과가 0건 → 전부 판 번호 없는 이름으로 물러났다.
//   남의 프로그램 속을 뒤지는 방식은 속 모양이 바뀌면 조용히 깨진다. 그래서 이름의 출처를 바꾼다:
//   ①-가 **CLI 에게 직접 묻는다**(askClaudeModels) — 질문 없이 띄우고 '초기화' 제어 요청 한 줄만 보내면 CLI 가 자기 모델 목록
//        (별칭 value · 실제 모델 resolvedModel · 설명)을 돌려준다. 모델 호출 0(대화가 시작되지 않는다) · 약 1초 · 안전 모드(훅 · MCP 안 돎) · 기록 안 남김.
//   ①-나 실행 파일 읽기(옛 방식)는 예비로 남긴다 — CLI 가 답하지 않을 때(옛 CLI)의 둘째 길이다.
//   ①-다 둘 다 못 얻으면 터미널에 넘기는 이름(opus …) 그대로 보이되 **빈 결과를 저장하지 않고**, 로그에 ⚠ 를 남기고, 30분 뒤 다시 묻는다.
//   새 CLI 는 별칭 표를 서버에서 받아 바꿀 수 있으므로(실행 파일은 그대로) 잘 읽었어도 6시간마다 다시 묻는다.
//   ②-나 코덱스도 같은 원칙: 목록 파일을 못 읽으면(없음 · 모양이 바뀜) 조용히 손 표로 가지 않고 **코덱스에게 묻는다**
//        (askCodexModels — `codex debug models --bundled` = 그 판에 든 목록, 네트워크 0). 그것도 안 되면 손 표 + ⚠ 로그, 30분 뒤 다시 본다.
//
// 🔴 2026-12-12 고침 — 모델 선택 목록의 세 규칙(사용자 원문: "1.현재 CLI 방식에서 사용가능한 모든 모델을 목록에서 보여준다.
//   2.모델명은 그대로 정확하게 보여준다. (구 이전 이런 말은 붙이지말자 그냥 있는 모델 이름 그대로 표기) 3.업데이트를하면 신규 모델까지 반영해서 보여준다."):
//   ⓐ 목록 = 그 PC 의 CLI 가 고를 수 있다고 내놓는 모델 전부. 창이 빼지도 더하지도 않는다.
//      클로드 = CLI 가 준 줄을 준 순서대로 한 줄씩(claudeListFromInit — 모델 이름을 미리 알지 않는다. 새 이름의 모델이 나와도 그대로 뜬다).
//      코덱스 = 코덱스가 「목록에 보임」으로 표시한 모델 전부(codexModelsFrom — 설명 글로 세대를 판단해 빼던 코드는 없앴다).
//   ⓑ 이름 뒤에 어떤 말도 덧붙이지 않는다. 이름은 CLI 가 준 글이고, 그 글이 실제로 넘기는 모델의 이름일 때만 쓴다(아니면 실제 모델 이름에서 만든다).
//   ⓒ 코덱스 판이 바뀌면(목록 파일을 쓴 판 ≠ `codex --version`) 코덱스에게 목록을 한 번 새로 받아 오게 한다(refreshCodexModels) —
//      목록 파일은 코덱스가 실행될 때만 새로 쓰여, 새 판을 깔아도 코덱스 대화를 한 번 열기 전에는 새 모델이 안 보였다.
//   검사 = npm run verify:model-list (새 판을 낼 때마다 · CLI 판을 올릴 때마다).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { subscriptionEnv, CODEX_OPTIONS } from './official-cli.mjs';

// 옛 CLI 의 실행 파일 읽기(예비 길)만 쓰는 이름 넷 — 그 실행 파일 안의 별칭 표가 이 넷뿐이었다. CLI 에게 묻는 길은 이름을 미리 알지 않는다.
const BIN_ALIASES = ['opus', 'sonnet', 'fable', 'haiku'];

/** 'claude-opus-5-5' → [5,5] · 'claude-fable-5' → [5] · 'claude-3-5-haiku' → [3,5] */
export function versionOf(id) {
  const m = String(id).match(/^claude-(?:[a-z]+-)?(\d+(?:-\d+)*)(?:-[a-z]+)?$/);
  return m ? m[1].split('-').map(Number) : [];
}
/** 모델 이름의 낱말: 'claude-opus-5-5' → 'opus' · 'claude-nova-6' → 'nova'(어떤 낱말이든 — 이름을 미리 정해 두지 않는다). 그 꼴이 아니면 null. */
export const familyOf = (id) => (String(id).match(/^claude-([a-z]+)-\d/) || [])[1] || null;

// ---------- 실행 파일 찾기 ----------
import { which as macWhich } from './mac.mjs';
/** .cmd 한 장에서 다음 단계 경로를 뽑는다: 따옴표 안 `%~dp0…` 를 그 파일 폴더로 풀어 실존하는 첫 경로. */
export function nextFromCmd(cmdFile, read = (f) => fs.readFileSync(f, 'latin1'), exists = fs.existsSync) {
  let text = ''; try { text = read(cmdFile); } catch { return null; }
  const dir = path.dirname(cmdFile);
  // 코덱스 검토 1번(2026-11-10): 설치 PC 심에는 `if exist "%~dp0relay-ensure.cmd" call "%~dp0relay-ensure.cmd"` 같은 사전 실행 줄이 먼저 있다.
  // 인수를 넘기는(`%*`) 줄 = 실제 전달 줄만 따라간다. 그런 줄이 하나도 없을 때만 다른 줄을 본다.
  const lines = text.split(/\r?\n/);
  const pick = (ls) => {
    for (const line of ls) for (const m of line.matchAll(/"([^"\r\n]*%~dp0[^"\r\n]*)"/g)) {
      const p = path.resolve(m[1].replace(/%~dp0/gi, dir + path.sep));
      if (/\.(exe|cmd|bat|js|mjs)$/i.test(p) && exists(p)) return p;
    }
    return null;
  };
  const fwd = lines.filter((l) => /%\*/.test(l));
  return fwd.length ? pick(fwd) : pick(lines);
}
/** PATH 의 `claude` → 심·전달 .cmd 를 최대 5단 따라가 .exe(또는 npm 판 cli.js)까지. 못 찾으면 null. */
export function resolveClaudeBinary(opts = {}) { return resolveClaudeChain(opts).file; }
/** 같은 길을 따라가며 거친 .cmd 들도 돌려준다 — IRIS 업데이트 도구는 새 판을 새 폴더에 받고 전달 .cmd 만 바꾸므로
 *  ModelCatalog 가 그 .cmd 의 수정 시각을 보고 즉시 다시 따라간다(최대 10분 늦던 것을 세션 열 때마다로). */
export function resolveClaudeChain({ env = process.env, where = defaultWhere, read, exists = fs.existsSync } = {}) {
  // 맥: .cmd 를 따라갈 일이 없다 — PATH 의 claude 를 찾고, 그것이 링크이면 실제 파일도 함께 적어 새 판으로 바뀐 것을 알아챈다. (찾는 방법을 바꿔 끼운 시험은 윈도우 길 그대로)
  if (process.platform !== 'win32' && where === defaultWhere && !read) {
    const f = macWhich('claude', env);
    if (!f) return { file: null, chain: [] };
    let real = f; try { real = fs.realpathSync(f); } catch { /* 링크가 아님 */ }
    return { file: f, chain: real === f ? [f] : [f, real] };
  }
  const hits = where('claude', env);
  for (const first of hits) {
    let cur = first; const chain = [];
    for (let i = 0; i < 5 && cur; i++) {
      if (/\.(exe|js|mjs)$/i.test(cur)) return { file: exists(cur) ? cur : null, chain };
      if (/\.(cmd|bat)$/i.test(cur)) {
        chain.push(cur);
        const nxt = nextFromCmd(cur, read, exists);
        // npm 판 claude.cmd 는 `"%dp0%\node_modules\@anthropic-ai\claude-code\cli.js"` 꼴 — %~dp0 이 아니라 %dp0%
        if (!nxt) return { file: npmCliFromCmd(cur, read, exists), chain };
        cur = nxt; continue;
      }
      break;
    }
  }
  return { file: null, chain: [] };
}
const mtimeKey = (files) => files.map((f) => { try { const s = fs.statSync(f); return `${s.size}:${Math.round(s.mtimeMs)}`; } catch { return 'x'; } }).join('|');
function npmCliFromCmd(cmdFile, read = (f) => fs.readFileSync(f, 'latin1'), exists = fs.existsSync) {
  let text = ''; try { text = read(cmdFile); } catch { return null; }
  const m = text.match(/%dp0%\\([^"\r\n]*?cli\.(?:js|mjs))/i);
  if (!m) return null;
  const p = path.resolve(path.dirname(cmdFile), m[1]);
  return exists(p) ? p : null;
}
function defaultWhere(name, env) {
  try {
    const r = spawnSync('where', [name], { env, windowsHide: true, encoding: 'utf8', timeout: 5000 });
    return String(r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch { return []; }
}

// ---------- CLI 에게 묻기 ----------
/** 질문 없이(-p + 입력 = 제어 요청 한 줄) · 안전 모드 · 기록 안 남김. 대화가 시작되지 않으므로 모델 호출이 없다. */
export const ASK_ARGS = ['-p', '--safe-mode', '--output-format', 'stream-json', '--verbose', '--input-format', 'stream-json', '--no-session-persistence'];
const ASK_ID = 'iris-models';
const ASK_INPUT = JSON.stringify({ type: 'control_request', request_id: ASK_ID, request: { subtype: 'initialize' } }) + '\n';
const MODEL_ID_RE = /^claude-[a-z0-9.-]+$/;
/** CLI 가 표준출력에 낸 줄들에서 초기화 답의 모델 목록을 꺼낸다. 없으면 null. (계정 칸 등 다른 내용은 보지도 남기지도 않는다) */
export function parseClaudeInit(stdout) {
  for (const line of String(stdout || '').split(/\r?\n/)) {
    if (!line.includes('"control_response"')) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const r = o?.response;
    if (o?.type !== 'control_response' || r?.subtype !== 'success' || r?.request_id !== ASK_ID) continue;
    const rows = r?.response?.models;
    return Array.isArray(rows) && rows.length ? rows : null;
  }
  return null;
}
/** 'claude-fable-5-2' → 'Fable 5.2' · 'claude-nova-6' → 'Nova 6' (날짜 꼬리는 뺀다). 그 꼴이 아니면 받은 이름 그대로. */
export function prettyClaude(id) {
  const f = familyOf(id); const v = versionOf(id).filter((n) => n < 100000);
  return f && v.length ? `${f[0].toUpperCase()}${f.slice(1)} ${v.join('.')}` : String(id);
}
const NAME_SHAPE_RE = /^[A-Z][A-Za-z0-9]*(?: [A-Za-z0-9.]+){0,3}$/;
/**
 * CLI 가 적어 준 글(설명의 머리 「Fable 5.2」 · 보이는 이름)이 **그 모델의 이름**인가 — 🔴 이름 = 실제 모델(2026-11-10).
 * 글을 모델 이름 모양으로 바꾼 것('Fable 5.2' → 'fable-5-2')이 실제로 넘길 이름('claude-fable-5-2', 날짜 꼬리는 뗌)과 같을 때만 그렇다.
 * 'Opus 5.5' 라고 적혀 있는데 실제가 claude-opus-5 이면 그 글을 쓰지 않는다.
 */
function nameFits(text, actual) {
  const t = String(text ?? '').trim();
  if (!t || t.length > 40 || !/\d/.test(t) || !NAME_SHAPE_RE.test(t)) return false;
  const slug = t.toLowerCase().replace(/[ .]+/g, '-');
  const bare = String(actual).replace(/-\d{8}$/, '');
  return bare === `claude-${slug}` || bare === slug;
}
/**
 * 🔴 CLI 가 준 모델 목록 → 화면 목록(2026-12-12). CLI 가 준 줄을 **준 순서대로 한 줄씩** 옮긴다 — 모델 이름을 미리 알지 않는다.
 *   { value: 'default',   resolvedModel: 'claude-opus-5-5',  displayName: 'Default (recommended)' }  ← CLI 가 추천하는 기본 모델
 *   { value: 'opus',      resolvedModel: 'claude-opus-5-5',  displayName: 'Opus',  description: 'Opus 5.5 · …' }
 *   { value: 'fable[1m]', resolvedModel: 'claude-fable-5-2', displayName: 'Fable', description: 'Fable 5.2 · …' }   (2.1.346 — 고르는 값에 [1m] 이 붙어 온다)
 *   { value: 'claude-fable-5-1[1m]', resolvedModel: 'claude-fable-5-1', displayName: 'Fable 5.1' }                   (CLI 가 지난 판을 내놓을 때)
 * 규칙: ① 같은 모델(resolvedModel)을 가리키는 줄이 여럿이면 한 줄(자리 = 처음 나온 자리).
 *       ② 넘기는 이름(actual) = CLI 가 적어 준 resolvedModel 만 믿는다. 클로드 모델 이름이 아닌 줄은 버린다.
 *       ③ 보이는 이름 = CLI 가 적은 글이 그 모델의 이름일 때 그 글(nameFits), 아니면 넘기는 이름에서 만든 것. 뒤에 아무 말도 붙이지 않는다.
 *       ④ 줄의 id(화면이 기억하는 선택값) = CLI 의 짧은 이름('opus' · 'fable' — 판이 올라도 선택이 이어진다). 짧은 이름이 없거나
 *          한 짧은 이름을 서로 다른 모델이 함께 쓰면 짐작하지 않고 정확한 이름을 id 로 쓴다.
 * @returns {{ models: {id,label,actual}[], defaultId: string|null }}
 */
export function claudeListFromInit(rows) {
  const groups = new Map(); // actual → { actual, shorts:Set, texts:[] }
  let defActual = null;
  for (const r of Array.isArray(rows) ? rows : []) {
    const value = String(r?.value ?? '').trim(), actual = String(r?.resolvedModel ?? '');
    if (!value || !MODEL_ID_RE.test(actual)) continue;
    const bare = value.replace(/\[[^\]]*\]$/, ''); // 'fable[1m]' → 'fable'
    if (!groups.has(actual)) groups.set(actual, { actual, shorts: new Set(), texts: [] });
    const g = groups.get(actual);
    if (bare === 'default') { if (!defActual) defActual = actual; continue; } // 기본 줄 = "추천 모델이 무엇인가"만 알려 준다(이름의 근거로 쓰지 않는다)
    const word = familyOf(actual);
    if (word && (bare === word || String(r?.displayName ?? '').trim().toLowerCase() === word)) g.shorts.add(word);
    g.texts.push(String(r?.description ?? '').split(' · ')[0], r?.displayName);
  }
  const claims = new Map(); // 짧은 이름 → 그 이름을 쓰는 모델 수
  for (const g of groups.values()) for (const s of g.shorts) claims.set(s, (claims.get(s) || 0) + 1);
  const models = [];
  for (const g of groups.values()) {
    const short = [...g.shorts].find((s) => claims.get(s) === 1);
    const text = g.texts.find((t) => nameFits(t, g.actual));
    models.push({ id: short || g.actual, label: text ? String(text).trim() : prettyClaude(g.actual), actual: g.actual });
  }
  return { models, defaultId: models.find((m) => m.actual === defActual)?.id ?? null };
}
/**
 * 그 PC 의 claude(실행 파일 또는 npm 판 cli.js)를 한 번 띄워 모델 목록을 묻는다(동기, 약 1초). 못 얻으면 이유를 담아 던진다.
 * 프로그램이 제공하는 모델 이름만 읽는다. 임시 폴더에서 실행해 프로젝트 설정과 분리한다.
 * @returns CLI 가 준 줄 그대로(배열)
 */
export function askClaudeRows(file, { env = process.env, cwd = os.tmpdir(), timeoutMs = 10_000, spawn = spawnSync } = {}) {
  const js = /\.(js|mjs)$/i.test(file);
  const node = /^node(\.exe)?$/i.test(path.basename(process.execPath)) ? process.execPath : 'node';
  const r = spawn(js ? node : file, [...(js ? [file] : []), ...ASK_ARGS], { input: ASK_INPUT, env: subscriptionEnv(env), cwd, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r?.error) throw new Error(r.error.code === 'ETIMEDOUT' ? `${timeoutMs}ms 안에 답 없음` : (r.error.code || r.error.message));
  const rows = parseClaudeInit(r?.stdout);
  if (!rows) throw new Error(`모델 목록이 없는 답(exit ${r?.status})`);
  return rows;
}
/** 위와 같이 묻고 화면 목록으로 — { models, defaultId }. 쓸 줄이 하나도 없으면 던진다(예비 길로). */
export function askClaudeModels(file, opts = {}) {
  const got = claudeListFromInit(askClaudeRows(file, opts));
  if (!got.models.length) throw new Error('쓸 수 있는 모델 줄이 없는 답');
  return got;
}
const hasActual = (list) => Array.isArray(list) && list.some((m) => m && typeof m.actual === 'string' && m.actual);
/** 받은 목록(CLI 답 · 저장해 둔 것)에서 화면이 쓰는 세 칸만, 모양이 맞는 줄만 남긴다. */
const cleanList = (list) => (Array.isArray(list) ? list : [])
  .filter((m) => m && typeof m.id === 'string' && m.id && typeof m.label === 'string' && m.label && (m.actual === null || typeof m.actual === 'string'))
  .map((m) => ({ id: m.id, label: m.label, actual: m.actual }));

// ---------- 실행 파일 읽기(예비) ----------
export const SCAN_VER = 4; // bump when the saved shape or the reading rules change (saved results are re-read)
export const REASK_MS = 6 * 3600_000;  // 잘 읽었어도 이만큼 지나면 다시 묻는다(새 CLI 는 별칭 표를 실행 파일 밖에서 바꿀 수 있다)
export const RETRY_MS = 30 * 60_000;   // 못 읽었을 때 다시 묻는 간격
const ALIAS_RE = /\b(opus|sonnet|fable|haiku):"(claude-[a-z0-9-]+)"/g;
const TABLE_RE = /\{id:"(claude-[a-z0-9-]+)",family:"([a-z]+)",display_name:"([^"]{1,40})"/g;
/** 실행 파일(수백 MB)을 16MB 씩 겹쳐 읽으며 별칭 표·모델 표를 모은다(동기, 처음 한 번 1~2초). */
export function scanClaudeBinary(file, { chunk = 16 * 1024 * 1024, overlap = 4096 } = {}) {
  const alias = {}, names = {}, ambiguous = [];
  // 코덱스 검토 5번: 같은 글자가 겹친 구간에서 두 번 세지지 않게 절대 위치로 한 번만. 한 별칭에 서로 다른 값이 나오면 '모호' — 추측하지 않는다.
  const seen = new Map(); // family → Set(값)
  const at = new Set();
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(chunk + overlap);
    let pos = 0, carry = 0;
    for (;;) {
      const n = fs.readSync(fd, buf, carry, chunk, pos);
      if (n <= 0) break;
      const s = buf.toString('latin1', 0, carry + n);
      const base = pos - carry; // s[0] 의 파일 안 절대 위치
      for (const m of s.matchAll(ALIAS_RE)) {
        const abs = base + m.index; if (at.has(abs)) continue; at.add(abs);
        if (!seen.has(m[1])) seen.set(m[1], new Set()); seen.get(m[1]).add(m[2]);
      }
      for (const m of s.matchAll(TABLE_RE)) names[m[1]] = { family: m[2], name: m[3] };
      pos += n;
      const total = carry + n, keep = Math.min(overlap, total);
      buf.copy(buf, 0, total - keep, total); // 끝 overlap 바이트를 앞으로(경계에 걸친 표를 놓치지 않게)
      carry = keep;
    }
  } finally { fs.closeSync(fd); }
  for (const f of BIN_ALIASES) {
    const vals = [...(seen.get(f) || [])];
    if (vals.length === 1) alias[f] = vals[0];
    else if (vals.length > 1) ambiguous.push(f);
  }
  return { alias, names, ambiguous };
}

/**
 * 실행 파일에서 읽은 표(예비 길 — CLI 가 답하지 않는 옛 판) → 화면 목록. 짧은 이름마다 그것이 가리키는 모델 한 줄.
 * 표에 다른 모델이 더 적혀 있어도 줄을 더하지 않는다(CLI 가 고르라고 내놓은 것은 짧은 이름들뿐이다).
 * 한 짧은 이름에 서로 다른 값이 나왔으면(모호) 짐작하지 않고 그 짧은 이름 그대로 보인다(실제 모델은 화면 경고가 대조).
 */
export function claudeListFromBinary(scan) {
  const out = [];
  for (const f of BIN_ALIASES) {
    const target = scan?.alias?.[f];
    if (!target) { if ((scan?.ambiguous || []).includes(f)) out.push({ id: f, label: f, actual: null }); continue; }
    const text = scan.names?.[target]?.name;
    out.push({ id: f, label: nameFits(text, target) ? String(text).trim() : prettyClaude(target), actual: target });
  }
  return out;
}

/**
 * 아무것도 알아내지 못했을 때(CLI 답 없음 · 실행 파일 표 없음): 예비 목록의 줄을 **터미널에 넘기는 이름 그대로** 보인다.
 * 창이 판 번호를 지어내지 않는다 — 「opus」는 그 PC 의 CLI 가 정하는 모델이다. CLI 가 다시 답하면 정확한 이름(「Opus 5.5」)으로 바뀐다.
 */
export function claudeFallback(staticModels) {
  return (staticModels || []).map((m) => (MODEL_ID_RE.test(m.id) ? { id: m.id, label: prettyClaude(m.id), actual: m.id } : { id: m.id, label: m.id, actual: null }));
}

// ---------- 코덱스 ----------
/** 코덱스가 받아 둔 모델 목록(visibility=list). 없거나 못 읽으면 null. */
export function readCodexCache(codexHome, read = (f) => fs.readFileSync(f, 'utf8')) {
  try { return parseCodexModels(read(path.join(codexHome, 'models_cache.json'))); } catch { return null; }
}
/** 코덱스 목록(JSON 글 또는 객체) → { clientVersion, list }(visibility=list, priority 순). 목록이 없으면 null. */
export function parseCodexModels(src) {
  try {
    const d = typeof src === 'string' ? JSON.parse(src) : src;
    const list = (d?.models || []).filter((m) => m && m.slug && m.visibility === 'list').sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
    return list.length ? { clientVersion: d.client_version || null, list } : null;
  } catch { return null; }
}
/**
 * 예비 길(2026-12-08): 목록 파일을 못 읽을 때 **코덱스에게 묻는다** — `codex debug models --bundled` = 그 코덱스 판에 들어 있는 목록
 * (네트워크 0 · 약 0.05초 · 목록 파일을 건드리지 않음 — 12/8 0.174.0 실측). 계정별로 걸러진 목록이 아니라 '그 판이 아는 모델'이므로
 * 목록 파일을 읽을 수 있으면 언제나 파일이 먼저다. codex(심 .cmd 포함)는 세션과 같은 길(PATH)로 찾는다. 못 얻으면 null.
 */
export function askCodexModels({ env = process.env, cwd = os.tmpdir(), timeoutMs = 8000, spawn = spawnSync } = {}) {
  try {
    const win = process.platform === 'win32';
    const args = ['debug', 'models', '--bundled'];
    const r = spawn(win ? 'cmd.exe' : 'codex', win ? ['/d', '/c', 'codex', ...args] : args, { env: subscriptionEnv(env), cwd, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    if (r?.error || r?.status !== 0) return null;
    return parseCodexModels(r.stdout);
  } catch { return null; }
}
const effortsOf = (m) => {
  let lv = m.supported_reasoning_levels;
  if (typeof lv === 'string') { try { lv = JSON.parse(lv.replace(/'/g, '"')); } catch { lv = null; } }
  return Array.isArray(lv) ? lv.map((x) => (typeof x === 'string' ? x : x?.effort)).filter(Boolean) : null;
};
/**
 * 그 PC 코덱스 목록 → 화면 목록. 🔴 2026-12-12 사용자 규칙: 코덱스가 「목록에 보임」으로 표시한 모델을 **전부**, 코덱스가 매긴 순서로,
 * **이름 그대로**(= 터미널에 넘기는 이름) 보인다. 창이 설명 글을 읽어 세대를 판단해 빼거나 이름 뒤에 말을 붙이지 않는다
 * (2026-12-11 의 "옛 모델은 뺀다 · 앞 세대에 꼬리표"를 대체). 사고깊이 = 그 목록의 값(없으면 예비 목록의 값).
 * 목록을 못 얻었으면(cache 없음) 예비 목록 그대로.
 */
export function codexModelsFrom(staticModels, cache) {
  if (!cache) return (staticModels || []).map((m) => ({ ...m, actual: m.id }));
  const hand = new Map((staticModels || []).map((m) => [m.id, m]));
  const out = [];
  for (const m of cache.list) {
    // 코덱스 검토 6번: 사고깊이도 그 PC 코덱스 목록을 따른다(없으면 예비 목록 값) — 2nd review 6: an explicit empty list stays empty (null = not listed -> hand table)
    const e = effortsOf(m) || hand.get(m.slug)?.efforts || null;
    out.push({ id: m.slug, label: m.slug, actual: m.slug, ...(e ? { efforts: e } : {}) });
  }
  return out;
}
/** `codex --version` → '0.177.3'. 코덱스가 없거나 답이 낯설면 null(약 0.1초 · 네트워크 0). */
export function codexVersion({ env = process.env, cwd = os.tmpdir(), timeoutMs = 5000, spawn = spawnSync } = {}) {
  try {
    const win = process.platform === 'win32';
    const r = spawn(win ? 'cmd.exe' : 'codex', win ? ['/d', '/c', 'codex', '--version'] : ['--version'], { env, cwd, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 });
    if (r?.error || r?.status !== 0) return null;
    return (String(r.stdout || '').match(/\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\b/) || [])[1] || null;
  } catch { return null; }
}
/**
 * 코덱스에게 모델 목록을 **새로 받아 오게** 한다 — `codex debug models`(--bundled 없이). 코덱스가 자기 서버에서 목록을 받아
 * 자기 목록 파일(`models_cache.json`)을 다시 쓴다(2026-12-12 0.175.0 실측: 2~3초 · 모델 호출 0 · 대화 기록 0).
 * 창은 그 파일을 고치지 않는다 — 코덱스가 쓴 것을 읽을 뿐이다. 받았으면 true.
 */
export function refreshCodexModels({ env = process.env, cwd = os.tmpdir(), timeoutMs = 12_000, spawn = spawnSync } = {}) {
  try {
    const win = process.platform === 'win32';
    const args = [...CODEX_OPTIONS, 'debug', 'models'];
    const r = spawn(win ? 'cmd.exe' : 'codex', win ? ['/d', '/c', 'codex', ...args] : args, { env: subscriptionEnv(env), cwd, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    if (r?.error || r?.status !== 0) return false;
    return !!parseCodexModels(r.stdout);
  } catch { return false; }
}
export const CODEX_VER_CHECK_MS = 10 * 60_000; // 코덱스 판을 다시 보는 간격(대화를 열 때마다 묻지 않는다)

// ---------- 붙이기 ----------
/**
 * 데몬이 쓰는 한 곳. AGENTS 의 models 배열을 제자리에서 바꾼다(GET /api/agents·normalize 가 같은 배열을 본다).
 * 클로드 실행 파일이 바뀌었는지(경로·크기·수정 시각)는 refresh() 마다 stat 한 번으로 본다 — 세션 만들기 직전에 부른다.
 */
export class ModelCatalog {
  /**
   * codexVersion · refreshCodex = 코덱스 판이 바뀌면 목록을 새로 받아 오게 하는 두 손잡이(2026-12-12). **처음 값은 꺼짐**이다 —
   * 진짜 데몬만 진짜 함수(codexVersion · refreshCodexModels)를 꽂는다(daemon/server.mjs). 검사 · 시험 데몬이 모르고 진짜 코덱스의 목록 파일을 다시 쓰게 하지 않으려는 것.
   */
  constructor({ AGENTS, env = () => process.env, codexHome, cacheFile, log = () => {}, resolve = resolveClaudeChain, scan = scanClaudeBinary, ask = askClaudeModels, askCodex = askCodexModels,
    codexVersion: codexVer = () => null, refreshCodex = () => false, now = () => Date.now() } = {}) {
    Object.assign(this, { AGENTS, env, codexHome, cacheFile, log, resolve, scan, ask, askCodex, codexVer, refreshCodex, now });
    this.codexSource = 'none'; this.codexAt = 0;
    this.codexVerAt = null; this.codexTried = { ver: null, at: 0 };
    this.staticClaude = AGENTS.claude.models.map((m) => ({ ...m }));
    this.staticClaudeDefault = AGENTS.claude.default.model;
    this.staticCodex = AGENTS.codex.models.map((m) => ({ ...m }));
    this.claude = { file: null, key: '', source: 'none', askedAt: 0 };
    this.codexKey = '';
    this.whereAt = 0;
    this.claudeAccount = '';
    this.codexAccount = '';
  }
  // Gate의 선택과 공식 로그인이 일치할 때만 계정별 목록을 갱신한다.
  // 선택 번호는 로컬에서 만든 임의 값이다. 주소와 로그인 정보는 저장하지 않는다.
  syncAccounts(view) {
    const confirmed = s => s?.state === 'ok' && !s.pending ? s.selected : null;
    const claude = confirmed(view.claude), codex = confirmed(view.codex);
    const changed = {claude: !!claude && claude !== this.claudeAccount, codex: !!codex && codex !== this.codexAccount};
    if (changed.codex) this.codexKey = ''; // 공식 프로그램이 쓴 목록을 다시 읽는다.
    if (view.claude?.state !== 'limit') this.claudeAccount = claude || '';
    if (view.codex?.state !== 'limit') this.codexAccount = codex || '';
    return changed.claude || changed.codex ? this.refresh({only:changed}) : false;
  }
  /** @returns {boolean} 목록이 바뀌었으면 true */
  refresh({ force = false, only = null } = {}) {
    let changed = false;
    // 클로드
    if (!only || only.claude) try {
      const chainMoved = (this.claude.chain || []).length > 0 && mtimeKey(this.claude.chain) !== this.claude.chainKey;
      if (force || !this.claude.file || chainMoved || Date.now() - this.whereAt > 10 * 60_000) {
        const r = this.resolve({ env: this.env('claude') });
        const o = r && typeof r === 'object' ? r : { file: r || null, chain: [] };
        this.claude.file = o.file; this.claude.chain = o.chain || []; this.claude.chainKey = mtimeKey(this.claude.chain); this.whereAt = Date.now();
      }
      const st = this.claude.file ? fs.statSync(this.claude.file) : null;
      const scope = this.claudeAccount ? '|' + this.claudeAccount : '';
      const key = st ? `${this.claude.file}|${st.size}|${Math.round(st.mtimeMs)}${scope}` : 'none';
      const keyMoved = key !== this.claude.key;
      // 같은 실행 파일이어도 다시 묻는 때: 잘 읽었으면 6시간 뒤(별칭 표가 실행 파일 밖에서 바뀔 수 있다), 못 읽었으면 30분 뒤
      const good = this.claude.source === 'cli' || this.claude.source === 'binary';
      const due = !keyMoved && !!st && this.now() - this.claude.askedAt > (good ? REASK_MS : RETRY_MS);
      if (keyMoved || due) {
        let models = null, source = 'fallback', askedAt = this.now(), defaultId = null;
        if (st) {
          const saved = keyMoved ? this.readCache(key) : null; // 저장해 둔 결과는 그 실행 파일을 처음 볼 때(데몬 시작)만, 6시간 안의 것만
          let got = saved ? { models: saved.models, defaultId: saved.defaultId, source: saved.source } : null;
          if (saved) askedAt = saved.at;
          else {
            const t0 = Date.now(), base = path.basename(this.claude.file);
            // ① CLI 에게 묻는다 — 답한 줄이 곧 목록이다(창이 빼지도 더하지도 않는다)
            try {
              const a = this.ask(this.claude.file, { env: this.env('claude') });
              if (hasActual(a?.models)) got = { models: cleanList(a.models), defaultId: a.defaultId ?? null, source: 'cli' };
              else this.log('models: claude CLI 의 답에 쓸 수 있는 모델 줄이 없음 — 실행 파일 읽기로');
            } catch (e) { this.log(`models: claude CLI 가 모델 목록을 답하지 않음(${e?.message || e}) — 실행 파일 읽기로`); }
            // ② CLI 가 답하지 않을 때만 실행 파일 읽기(예비 — 옛 CLI). 답했으면 실행 파일 속을 읽지 않는다.
            if (!got) {
              try { const list = claudeListFromBinary(this.scan(this.claude.file)); if (hasActual(list)) got = { models: list, defaultId: null, source: 'binary' }; }
              catch (e) { this.log(`models: claude 실행 파일 읽기 실패 ${e?.message || e}`); }
            }
            if (got) { // 🔴 빈 결과는 저장하지 않는다(2026-12-08: 빈 결과가 저장돼 다음 시작 때도 조용히 물러난 이름이 나왔다)
              this.writeCache(key, got, askedAt);
              this.log(`models: claude ${got.source === 'cli' ? 'CLI 에게 물음' : '실행 파일 읽음'} ${base} ${Date.now() - t0}ms → ${got.models.map((m) => `${m.id}=${m.actual}`).join(', ')}`);
            }
          }
          if (got) { models = got.models; source = got.source; defaultId = got.defaultId; }
        }
        if (!models && !keyMoved && good) {
          // 같은 실행 파일을 다시 물었는데 이번에만 답이 없다(바쁨 · 시간 초과) — 잘 읽어 둔 목록을 지우지 않고 30분 뒤 다시 묻는다
          this.claude.askedAt = this.now() - REASK_MS + RETRY_MS;
          this.log('models: claude 다시 묻기에 답이 없어 읽어 둔 목록을 그대로 둠(30분 뒤 다시 물음)');
        } else {
          if (!models) {
            models = claudeFallback(this.staticClaude);
            if (keyMoved) this.log(`models: ⚠ claude 모델 이름을 알아내지 못함(${st ? 'CLI 답 없음 · 실행 파일 표 없음' : 'claude 실행 파일 없음'}) — 판 번호 없는 이름으로 표시${st ? ', 30분 뒤 다시 물음' : ''}`);
          }
          const a = this.AGENTS.claude, defWas = a.default.model;
          const same = JSON.stringify(a.models) === JSON.stringify(models);
          // 새 대화의 기본 모델 = CLI 가 추천으로 표시한 모델(기본 줄). CLI 가 말하지 않으면(예비 길) 예비 목록의 기본 그대로.
          // 화면이 기억한 마지막 선택은 건드리지 않는다(이 값은 선택이 없거나 그 모델이 목록에서 사라졌을 때만 쓰인다).
          const wantDef = defaultId && models.some((m) => m.id === defaultId) ? defaultId : this.staticClaudeDefault;
          if (models.some((m) => m.id === wantDef)) a.default.model = wantDef;
          this.replace('claude', models); this.claude.key = key; this.claude.source = source; this.claude.askedAt = askedAt;
          if (a.default.model !== defWas) this.log(`models: claude 기본 모델 ${defWas} → ${a.default.model}`);
          if (keyMoved || !same || a.default.model !== defWas) changed = true;
        }
      }
    } catch (e) {
      this.log(`models: claude 확인 실패 ${e?.message || e}`);
      if (this.claude.source !== 'error') { this.replace('claude', claudeFallback(this.staticClaude)); this.claude.source = 'error'; this.claude.key = 'error'; this.claude.askedAt = this.now(); changed = true; }
    }
    // 코덱스
    if (!only || only.codex) try {
      const env=this.env('codex');
      const home=typeof this.codexHome==='function'?this.codexHome(env):this.codexHome;
      const f = path.join(home, 'models_cache.json');
      // 🔴 코덱스 판이 바뀌었으면(목록 파일을 쓴 판 ≠ 지금 코덱스) 코덱스에게 목록을 한 번 새로 받아 오게 한다(2026-12-12).
      // 목록 파일은 코덱스가 실행될 때만 새로 쓰인다 — 이 걸음이 없으면 새 판을 깔아도 코덱스 대화를 한 번 열기 전에는 새 모델이 안 보인다.
      // 판 확인은 10분에 한 번, 새로 받기는 판마다 한 번(못 받았으면 6시간 뒤 다시 — 그동안은 지난 목록 그대로).
      if (force || this.codexVerAt === null || this.now() - this.codexVerAt > CODEX_VER_CHECK_MS) {
        this.codexVerAt = this.now();
        const ver = this.codexVer({ env });
        const was = ver ? readCodexCache(home)?.clientVersion : null;
        if (ver && was && was !== ver && (this.codexTried.ver !== ver || this.now() - this.codexTried.at > REASK_MS)) {
          this.codexTried = { ver, at: this.now() };
          const t0 = Date.now(), got = this.refreshCodex({ env });
          this.log(got ? `models: codex 판이 바뀜(${was} → ${ver}) — 코덱스에게 모델 목록을 새로 받음 ${Date.now() - t0}ms`
            : `models: ⚠ codex 판이 바뀌었는데(${was} → ${ver}) 모델 목록을 새로 받지 못함 — 지난 목록 그대로, 6시간 뒤 다시 받음`);
        }
      }
      let k = 'none'; try { const st = fs.statSync(f); k = `${st.size}|${Math.round(st.mtimeMs)}`; } catch {}
      // 목록 파일이 바뀌면 바로, 파일에서 못 읽어 예비 길(코덱스에게 묻기 · 손 표)로 서 있으면 30분마다 다시 본다(코덱스가 업데이트되면 따라가게)
      const retry = this.codexSource !== 'cache' && this.now() - this.codexAt > RETRY_MS;
      if (k !== this.codexKey || retry) {
        let cache = readCodexCache(home), source = 'cache';
        if (!cache) {
          // 파일이 없거나(코덱스를 아직 한 번도 안 켬) 못 읽었다(코덱스가 파일 모양을 바꿨을 수 있다) — 조용히 손 표로 넘어가지 않는다
          cache = this.askCodex({ env }); source = cache ? 'bundled' : 'static';
          if (source !== this.codexSource) this.log(cache
            ? `models: codex 목록 파일${k === 'none' ? '이 없어' : '에서 목록을 읽지 못해'} 코덱스에게 물음(이 판에 든 목록 ${cache.list.length}개)`
            : `models: ⚠ codex 모델 목록을 알아내지 못함(목록 파일 ${k === 'none' ? '없음' : '읽기 실패'} · 코덱스 답 없음) — 손 표 그대로 표시, 30분 뒤 다시 봄`);
        }
        const list = codexModelsFrom(this.staticCodex, cache);
        const a = this.AGENTS.codex, defWas = a.default.model;
        const same = JSON.stringify(a.models) === JSON.stringify(list);
        this.replace('codex', list);
        // 새 대화의 기본 모델 = 코덱스가 첫째로 꼽은 모델(2026-12-11) — 새 모델이 나오면 기본도 따라간다. 손 표로 서 있을 때는 손 표의 기본 그대로.
        // 화면이 기억한 마지막 선택은 건드리지 않는다(이 값은 선택이 없거나 그 모델이 목록에서 사라졌을 때만 쓰인다).
        if (cache && list.length) a.default.model = list[0].id;
        if (a.default.model !== defWas) this.log(`models: codex 기본 모델 ${defWas} → ${a.default.model}`);
        if (k !== this.codexKey || !same || a.default.model !== defWas) changed = true;
        this.codexKey = k; this.codexSource = source; this.codexAt = this.now();
      }
    } catch (e) { this.log(`models: codex 확인 실패 ${e?.message || e}`); }
    return changed;
  }
  replace(agent, models) {
    const a = this.AGENTS[agent];
    a.models.splice(0, a.models.length, ...models);
    if (!models.some((m) => m.id === a.default.model) && models.length) a.default.model = models[0].id;
  }
  readCache(key) {
    // 2nd review 5: results saved by an older scanner (different rules) are not trusted - rescan
    // 빈 결과 · 출처 모름 · 6시간 넘은 것도 믿지 않는다 — 다시 묻는다
    try {
      const c = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      const at = Date.parse(c.at);
      if (c.key !== key || c.ver !== SCAN_VER || !hasActual(c.list) || !['cli', 'binary'].includes(c.source)) return null;
      if (!Number.isFinite(at) || at > this.now() || this.now() - at > REASK_MS) return null;
      const models = cleanList(c.list);
      if (!hasActual(models)) return null;
      return { models, defaultId: typeof c.defaultId === 'string' && models.some((m) => m.id === c.defaultId) ? c.defaultId : null, source: c.source, at };
    } catch { return null; }
  }
  writeCache(key, got, at) {
    try { fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true }); const tmp = this.cacheFile + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ ver: SCAN_VER, key, source: got.source, at: new Date(at).toISOString(), defaultId: got.defaultId ?? null, list: got.models }, null, 2)); fs.renameSync(tmp, this.cacheFile); } catch {}
  }
  info() { return { claude: { file: this.claude.file, source: this.claude.source }, codex: { cache: this.codexKey !== 'none', source: this.codexSource } }; }
}

/** 고른 모델(정확한 이름) ↔ 세션 기록의 실제 응답 모델이 같은가. 모르면 null. */
export function modelMatches(expected, actual) {
  if (!expected || !actual || actual === '<synthetic>') return null;
  const norm = (s) => String(s).toLowerCase().replace(/\[1m\]$/, '').replace(/-\d{8}$/, '');
  return norm(expected) === norm(actual);
}
