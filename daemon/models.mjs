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
//   CLI 2.1.339 부터 실행 파일 안에 위 ①의 표가 글자로 남지 않아 읽은 결과가 0건 → 전부 「○○ (이 PC 최신)」으로 물러났다.
//   남의 프로그램 속을 뒤지는 방식은 속 모양이 바뀌면 조용히 깨진다. 그래서 이름의 출처를 바꾼다:
//   ①-가 **CLI 에게 직접 묻는다**(askClaudeModels) — 질문 없이 띄우고 '초기화' 제어 요청 한 줄만 보내면 CLI 가 자기 모델 목록
//        (별칭 value · 실제 모델 resolvedModel · 설명)을 돌려준다. 모델 호출 0(대화가 시작되지 않는다) · 약 1초 · 안전 모드(훅 · MCP 안 돎) · 기록 안 남김.
//   ①-나 실행 파일 읽기(옛 방식)는 예비로 남긴다 — 옛 CLI 는 그 표가 「이전」 줄의 근거이고, CLI 가 답하지 않을 때의 둘째 길이다.
//   ①-다 둘 다 못 얻으면 「(이 PC 최신)」으로 물러나되 **빈 결과를 저장하지 않고**, 로그에 ⚠ 를 남기고, 30분 뒤 다시 묻는다.
//   새 CLI 는 별칭 표를 서버에서 받아 바꿀 수 있으므로(실행 파일은 그대로) 잘 읽었어도 6시간마다 다시 묻는다.
//   ②-나 코덱스도 같은 원칙: 목록 파일을 못 읽으면(없음 · 모양이 바뀜) 조용히 손 표로 가지 않고 **코덱스에게 묻는다**
//        (askCodexModels — `codex debug models --bundled` = 그 판에 든 목록, 네트워크 0). 그것도 안 되면 손 표 + ⚠ 로그, 30분 뒤 다시 본다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const FAMILIES = ['opus', 'sonnet', 'fable', 'haiku'];
const FAMILY_KO = { opus: 'Opus', sonnet: 'Sonnet', fable: 'Fable', haiku: 'Haiku' };
// 「(이전)」으로 함께 보일 수 있는 가장 낮은 세대 — 4.x 는 사고깊이(effort)가 없거나 옛 모델이라 넣지 않는다.
const PREV_MIN_MAJOR = 5;

/** 'claude-opus-5-5' → [5,5] · 'claude-fable-5' → [5] · 'claude-3-5-haiku' → [3,5] */
export function versionOf(id) {
  const m = String(id).match(/^claude-(?:[a-z]+-)?(\d+(?:-\d+)*)(?:-[a-z]+)?$/);
  return m ? m[1].split('-').map(Number) : [];
}
const cmpVer = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
export const familyOf = (id) => (String(id).match(/^claude-(opus|sonnet|fable|haiku|mythos)\b/) || [])[1] || null;

// ---------- 실행 파일 찾기 ----------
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
/**
 * CLI 의 모델 목록 → 실행 파일 읽기와 같은 모양({ alias, names, ambiguous })으로.
 *   별칭 줄        { value: 'fable', resolvedModel: 'claude-fable-5-2', description: 'Fable 5.2 · …' }
 *   판을 적은 줄   { value: 'claude-fable-5-2[1m]', resolvedModel: 'claude-fable-5-2', displayName: 'Fable' }  (현재 모델에 따라 별칭 대신 이렇게 온다)
 *   이전 판 줄     { value: 'claude-fable-5-1[1m]', resolvedModel: 'claude-fable-5-1', displayName: 'Fable 5.1' } → 「(이전)」 후보
 * 별칭이 가리키는 모델은 CLI 가 적어 준 resolvedModel 만 믿는다. 한 별칭에 서로 다른 답이 있으면 '모호' — 추측하지 않는다.
 */
export function scanFromInit(rows) {
  const alias = {}, names = {}, ambiguous = [];
  const cand = new Map(FAMILIES.map((f) => [f, new Set()]));
  for (const row of Array.isArray(rows) ? rows : []) {
    const value = String(row?.value ?? ''), id = String(row?.resolvedModel ?? '');
    if (!MODEL_ID_RE.test(id)) continue;
    const fam = familyOf(id);
    // 보이는 이름 = CLI 설명의 머리(「Fable 5.2」)가 그 계열 이름 + 판 번호 꼴일 때만. 아니면 실제 이름에서 만든다.
    const lead = String(row?.description ?? '').split(' · ')[0].trim();
    const leadOk = !!fam && FAMILY_KO[fam] && new RegExp(`^${FAMILY_KO[fam]} \\d+(?:\\.\\d+)*$`).test(lead);
    if (leadOk || !names[id]) names[id] = { family: fam, name: leadOk ? lead : prettyClaude(id) };
    for (const f of FAMILIES) {
      if (value === f) cand.get(f).add(id);
      else if (fam === f && row?.displayName === FAMILY_KO[f] && value.replace(/\[1m\]$/, '') === id) cand.get(f).add(id);
    }
  }
  for (const f of FAMILIES) {
    const vals = [...cand.get(f)];
    if (vals.length === 1) alias[f] = vals[0];
    else if (vals.length > 1) ambiguous.push(f);
  }
  return { alias, names, ambiguous };
}
/**
 * 그 PC 의 claude(실행 파일 또는 npm 판 cli.js)를 한 번 띄워 모델 목록을 묻는다(동기, 약 1초). 못 얻으면 이유를 담아 던진다.
 * env = 세션에 주는 환경 그대로(중계기 주소 포함 — 우회 없음). 작업 폴더는 임시 폴더(프로젝트 설정 · 신뢰 물음과 무관하게).
 */
export function askClaudeModels(file, { env = process.env, cwd = os.tmpdir(), timeoutMs = 10_000, spawn = spawnSync } = {}) {
  const js = /\.(js|mjs)$/i.test(file);
  const node = /^node(\.exe)?$/i.test(path.basename(process.execPath)) ? process.execPath : 'node';
  const r = spawn(js ? node : file, [...(js ? [file] : []), ...ASK_ARGS], { input: ASK_INPUT, env, cwd, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r?.error) throw new Error(r.error.code === 'ETIMEDOUT' ? `${timeoutMs}ms 안에 답 없음` : (r.error.code || r.error.message));
  const rows = parseClaudeInit(r?.stdout);
  if (!rows) throw new Error(`모델 목록이 없는 답(exit ${r?.status})`);
  return scanFromInit(rows);
}
const hasAlias = (scan) => !!scan && Object.keys(scan.alias || {}).length > 0;
/**
 * CLI 의 답(asked)과 실행 파일 읽기(bin)를 하나로. 별칭 → 실제 모델은 **CLI 의 답이 먼저**(둘이 다르면 note 로 알린다).
 * CLI 가 말하지 않은 계열은 실행 파일 표로 채우고, 그것도 없으면 '모름'(판 번호 없는 이름)으로 둔다 — 줄을 없애지 않는다.
 * 실행 파일에 모델 표가 없으면(새 CLI) 손 표의 정확한 이름 줄(claude-opus-5 …)을 「이전」 후보로 넣는다(이름 = 그 이름에서 만든 것).
 * @returns {{ scan, source: 'cli'|'binary' } | null}
 */
export function mergeClaudeScans(asked, bin, staticModels = [], note = () => {}) {
  const A = asked && (hasAlias(asked) || (asked.ambiguous || []).length) ? asked : null;
  if (!A) return hasAlias(bin) || (bin?.ambiguous || []).length ? { scan: bin, source: 'binary' } : null;
  const alias = {}, ambiguous = [], names = { ...(bin?.names || {}), ...A.names };
  for (const f of FAMILIES) {
    if (A.alias[f]) {
      alias[f] = A.alias[f];
      if (bin?.alias?.[f] && bin.alias[f] !== A.alias[f]) note(`${f}: CLI 답 ${A.alias[f]} ≠ 실행 파일 표 ${bin.alias[f]} — CLI 답을 따름`);
    } else if ((A.ambiguous || []).includes(f)) ambiguous.push(f);
    else if (bin?.alias?.[f]) alias[f] = bin.alias[f];
    else ambiguous.push(f); // 어느 쪽도 모름 = 판 번호를 말하지 않는 줄로 남긴다
  }
  if (!Object.keys(bin?.names || {}).length) {
    for (const m of staticModels) if (MODEL_ID_RE.test(m.id) && familyOf(m.id) && !names[m.id]) names[m.id] = { family: familyOf(m.id), name: prettyClaude(m.id) };
  }
  return { scan: { alias, names, ambiguous }, source: 'cli' };
}

// ---------- 실행 파일 읽기(예비) ----------
export const SCAN_VER = 3; // bump when the saved shape or the reading rules change (saved results are re-read)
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
  for (const f of FAMILIES) {
    const vals = [...(seen.get(f) || [])];
    if (vals.length === 1) alias[f] = vals[0];
    else if (vals.length > 1) ambiguous.push(f);
  }
  return { alias, names, ambiguous };
}

/** 스캔 결과 → 모델 선택 목록. 별칭 줄은 풀어 낸 정확한 이름을 `actual` 로 갖는다. */
export function claudeModelsFrom(scan) {
  const out = [];
  for (const f of FAMILIES) {
    const target = scan.alias[f];
    // 모호(서로 다른 값) = 판 번호를 말하지 않고 별칭 그대로(실제는 화면 경고가 대조)
    if (!target) { if ((scan.ambiguous || []).includes(f)) out.push({ id: f, label: `${FAMILY_KO[f]} (이 PC 최신)`, actual: null }); continue; }
    const label = scan.names[target]?.name || prettyClaude(target);
    out.push({ id: f, label, actual: target });
    const tv = versionOf(target);
    const prev = Object.keys(scan.names)
      .filter((id) => scan.names[id].family === f && id !== target)
      .map((id) => ({ id, v: versionOf(id) }))
      .filter((x) => x.v.length && x.v[0] >= PREV_MIN_MAJOR && cmpVer(x.v, tv) < 0)
      .sort((a, b) => cmpVer(b.v, a.v))[0];
    if (prev) out.push({ id: prev.id, label: `${scan.names[prev.id].name} (이전)`, actual: prev.id });
  }
  return out;
}
export function prettyClaude(id) {
  const f = familyOf(id); const v = versionOf(id);
  return f ? `${FAMILY_KO[f] || f} ${v.join('.')}` : id;
}

/** 스캔을 못 했을 때: 손 표에서 별칭 줄의 판 번호를 지운다(거짓 판을 말하지 않음). 정확한 이름 줄은 그대로. */
export function claudeFallback(staticModels) {
  return staticModels.map((m) => FAMILIES.includes(m.id) ? { id: m.id, label: `${FAMILY_KO[m.id]} (이 PC 최신)`, actual: null } : { ...m, actual: m.id });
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
    const r = spawn(win ? 'cmd.exe' : 'codex', win ? ['/d', '/c', 'codex', ...args] : args, { env, cwd, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    if (r?.error || r?.status !== 0) return null;
    return parseCodexModels(r.stdout);
  } catch { return null; }
}
const effortsOf = (m) => {
  let lv = m.supported_reasoning_levels;
  if (typeof lv === 'string') { try { lv = JSON.parse(lv.replace(/'/g, '"')); } catch { lv = null; } }
  return Array.isArray(lv) ? lv.map((x) => (typeof x === 'string' ? x : x?.effort)).filter(Boolean) : null;
};
/** 꼬리표 「(구)」 = 옛 모델 — 고르는 목록에서 뺀다(2026-12-11 사용자 규칙). 손 표에 남아 있어도 같다. */
const OLD_LABEL_RE = /\((구|옛날)\)\s*$/;
/**
 * 코덱스가 모델에 붙인 설명 → 세대. 'old' = 옛 모델("Legacy …" — 목록에서 뺀다) · 'prev' = 이전 세대("Previous generation …" — 「(이전)」) ·
 * 'now' = 지금 모델 · null = 설명이 없어 모름(손 표의 꼬리표를 따른다). 코덱스가 말을 바꾸면 꼬리표만 안 붙는다(이름 · 고르기는 그대로).
 */
export function codexTier(m) {
  const d = String(m?.description ?? '').trim();
  if (!d) return null;
  if (/^legacy\b/i.test(d)) return 'old';
  if (/^previous[- ]generation\b/i.test(d)) return 'prev';
  return 'now';
}
/**
 * 그 PC 코덱스 목록 → 화면 목록(2026-12-11 사용자 규칙 "앞으로 계속 최신 모델이 나올 텐데" — 새 모델이 나와도 손 표를 고치지 않게).
 *   순서 = 코덱스가 매긴 순서(priority) · 이전 세대 = 「(이전)」 · 옛 모델 = 목록에서 뺌 · 사고깊이 = 그 목록의 값(없으면 손 표 값).
 *   설명이 없는 목록(옛 코덱스)은 손 표의 꼬리표를 따른다. 목록을 못 얻었으면(cache 없음) 손 표 그대로(옛 모델 줄만 뺀다).
 */
export function codexModelsFrom(staticModels, cache) {
  if (!cache) return staticModels.filter((m) => !OLD_LABEL_RE.test(m.label || '')).map((m) => ({ ...m, actual: m.id }));
  const hand = new Map(staticModels.map((m) => [m.id, m]));
  const out = [];
  for (const m of cache.list) {
    const h = hand.get(m.slug), tier = codexTier(m);
    if (tier === 'old' || (tier === null && h && OLD_LABEL_RE.test(h.label || ''))) continue;
    const label = tier === 'prev' ? `${m.slug} (이전)` : tier === 'now' ? m.slug : (h?.label || m.slug);
    // 코덱스 검토 6번: 사고깊이도 그 PC 코덱스 목록을 따른다(없으면 손 표 값) — 2nd review 6: an explicit empty list stays empty (null = not listed -> hand table)
    const e = effortsOf(m) || h?.efforts || null;
    out.push({ id: m.slug, label, actual: m.slug, ...(e ? { efforts: e } : {}) });
  }
  return out;
}

// ---------- 붙이기 ----------
/**
 * 데몬이 쓰는 한 곳. AGENTS 의 models 배열을 제자리에서 바꾼다(GET /api/agents·normalize 가 같은 배열을 본다).
 * 클로드 실행 파일이 바뀌었는지(경로·크기·수정 시각)는 refresh() 마다 stat 한 번으로 본다 — 세션 만들기 직전에 부른다.
 */
export class ModelCatalog {
  constructor({ AGENTS, env = () => process.env, codexHome, cacheFile, log = () => {}, resolve = resolveClaudeChain, scan = scanClaudeBinary, ask = askClaudeModels, askCodex = askCodexModels, now = () => Date.now() } = {}) {
    Object.assign(this, { AGENTS, env, codexHome, cacheFile, log, resolve, scan, ask, askCodex, now });
    this.codexSource = 'none'; this.codexAt = 0;
    this.staticClaude = AGENTS.claude.models.map((m) => ({ ...m }));
    this.staticCodex = AGENTS.codex.models.map((m) => ({ ...m }));
    this.claude = { file: null, key: '', source: 'none', askedAt: 0 };
    this.codexKey = '';
    this.whereAt = 0;
  }
  /** @returns {boolean} 목록이 바뀌었으면 true */
  refresh({ force = false } = {}) {
    let changed = false;
    // 클로드
    try {
      const chainMoved = (this.claude.chain || []).length > 0 && mtimeKey(this.claude.chain) !== this.claude.chainKey;
      if (force || !this.claude.file || chainMoved || Date.now() - this.whereAt > 10 * 60_000) {
        const r = this.resolve({ env: this.env() });
        const o = r && typeof r === 'object' ? r : { file: r || null, chain: [] };
        this.claude.file = o.file; this.claude.chain = o.chain || []; this.claude.chainKey = mtimeKey(this.claude.chain); this.whereAt = Date.now();
      }
      const st = this.claude.file ? fs.statSync(this.claude.file) : null;
      const key = st ? `${this.claude.file}|${st.size}|${Math.round(st.mtimeMs)}` : 'none';
      const keyMoved = key !== this.claude.key;
      // 같은 실행 파일이어도 다시 묻는 때: 잘 읽었으면 6시간 뒤(별칭 표가 실행 파일 밖에서 바뀔 수 있다), 못 읽었으면 30분 뒤
      const good = this.claude.source === 'cli' || this.claude.source === 'binary';
      const due = !keyMoved && !!st && this.now() - this.claude.askedAt > (good ? REASK_MS : RETRY_MS);
      if (keyMoved || due) {
        let models = null, source = 'fallback', askedAt = this.now();
        if (st) {
          const saved = keyMoved ? this.readCache(key) : null; // 저장해 둔 결과는 그 실행 파일을 처음 볼 때(데몬 시작)만, 6시간 안의 것만
          let got = saved ? { scan: saved.scan, source: saved.source } : null;
          if (saved) askedAt = saved.at;
          else {
            const t0 = Date.now(), base = path.basename(this.claude.file);
            let asked = null, bin = null;
            try { asked = this.ask(this.claude.file, { env: this.env() }); } catch (e) { this.log(`models: claude CLI 가 모델 목록을 답하지 않음(${e?.message || e}) — 실행 파일 읽기로`); }
            // 코덱스 검토 2번: 읽다 실패해도 손 표의 판 번호(「Opus 5.5」)를 남기지 않는다 — 아래에서 판 번호 없는 이름으로
            try { bin = this.scan(this.claude.file); } catch (e) { this.log(`models: claude 실행 파일 읽기 실패 ${e?.message || e}`); }
            got = mergeClaudeScans(asked, bin, this.staticClaude, (m) => this.log(`models: claude ${m}`));
            if (got && hasAlias(got.scan)) { // 🔴 빈 결과는 저장하지 않는다(2026-12-08: 빈 결과가 저장돼 다음 시작 때도 조용히 물러난 이름이 나왔다)
              this.writeCache(key, got.scan, got.source, askedAt);
              this.log(`models: claude ${got.source === 'cli' ? 'CLI 에게 물음' : '실행 파일 읽음'} ${base} ${Date.now() - t0}ms → ${JSON.stringify(got.scan.alias)}`);
            }
          }
          const list = got ? claudeModelsFrom(got.scan) : [];
          if (list.some((m) => m.actual)) { models = list; source = got.source; }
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
          const same = JSON.stringify(this.AGENTS.claude.models) === JSON.stringify(models);
          this.replace('claude', models); this.claude.key = key; this.claude.source = source; this.claude.askedAt = askedAt;
          if (keyMoved || !same) changed = true;
        }
      }
    } catch (e) {
      this.log(`models: claude 확인 실패 ${e?.message || e}`);
      if (this.claude.source !== 'error') { this.replace('claude', claudeFallback(this.staticClaude)); this.claude.source = 'error'; this.claude.key = 'error'; this.claude.askedAt = this.now(); changed = true; }
    }
    // 코덱스
    try {
      const f = path.join(this.codexHome, 'models_cache.json');
      let k = 'none'; try { const st = fs.statSync(f); k = `${st.size}|${Math.round(st.mtimeMs)}`; } catch {}
      // 목록 파일이 바뀌면 바로, 파일에서 못 읽어 예비 길(코덱스에게 묻기 · 손 표)로 서 있으면 30분마다 다시 본다(코덱스가 업데이트되면 따라가게)
      const retry = this.codexSource !== 'cache' && this.now() - this.codexAt > RETRY_MS;
      if (k !== this.codexKey || retry) {
        let cache = readCodexCache(this.codexHome), source = 'cache';
        if (!cache) {
          // 파일이 없거나(코덱스를 아직 한 번도 안 켬) 못 읽었다(코덱스가 파일 모양을 바꿨을 수 있다) — 조용히 손 표로 넘어가지 않는다
          cache = this.askCodex({ env: this.env() }); source = cache ? 'bundled' : 'static';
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
      if (c.key !== key || c.ver !== SCAN_VER || !hasAlias(c.scan) || !['cli', 'binary'].includes(c.source)) return null;
      if (!Number.isFinite(at) || at > this.now() || this.now() - at > REASK_MS) return null;
      return { scan: c.scan, source: c.source, at };
    } catch { return null; }
  }
  writeCache(key, scan, source, at) {
    try { fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true }); const tmp = this.cacheFile + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ ver: SCAN_VER, key, source, at: new Date(at).toISOString(), scan }, null, 2)); fs.renameSync(tmp, this.cacheFile); } catch {}
  }
  info() { return { claude: { file: this.claude.file, source: this.claude.source }, codex: { cache: this.codexKey !== 'none', source: this.codexSource } }; }
}

/** 고른 모델(정확한 이름) ↔ 세션 기록의 실제 응답 모델이 같은가. 모르면 null. */
export function modelMatches(expected, actual) {
  if (!expected || !actual || actual === '<synthetic>') return null;
  const norm = (s) => String(s).toLowerCase().replace(/\[1m\]$/, '').replace(/-\d{8}$/, '');
  return norm(expected) === norm(actual);
}
