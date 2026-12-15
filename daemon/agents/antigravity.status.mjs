// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 화면에 표시할 사용량과 모델 목록을 공식 프로그램에서 조회한다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { agyExe, connection } from './antigravity.mjs';
import { subscriptionEnv } from '../official-cli.mjs';
import { soulRoot } from '../paths.mjs';
import { cliHome } from './antigravity.setup.mjs';
import { groupModels, fitDefault, withUnavailable, DEFAULT_TIER_RE, HAND_LIST } from './antigravity.models.mjs';
import { isLocked, lockedStatus } from './antigravity.lock.mjs';

const FACE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STATE = process.env.IRIS_FACE_STATE || path.join(FACE_ROOT, 'state');
export const STATUS_FILE = process.env.IRIS_AGY_STATUS_FILE || path.join(soulRoot(), '_agent', 'claude', 'state', 'antigravity-status.json');
const MAX_AGE_MS = 5 * 60_000;
const TIMEOUT_MS = 25_000;
const now = () => new Date().toISOString();

// ───────── 자식 실행(공용) — 출력은 'close'(표준 출력 · 오류가 다 닫힌 뒤)에서 확정한다 ─────────
function run(exe, args, { cwd = os.tmpdir(), timeoutMs = TIMEOUT_MS, env = undefined } = {}) {
  return new Promise((resolve) => {
    let out = '', err = '', done = false, timer = null, p;
    const fin = (r) => { if (done) return; done = true; if (timer) clearTimeout(timer); resolve(r); };
    try { p = spawn(exe, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return fin({ code: null, out, err, error: `spawn failed: ${e.message}` }); }
    timer = setTimeout(() => { try { p.kill(); } catch {} fin({ code: null, out, err, error: 'timeout' }); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => fin({ code: null, out, err, error: `error: ${e.message}` }));
    p.on('close', (code) => fin({ code, out, err, error: null }));
  });
}

// ───────── 로그인 · 한도 ─────────
let last = null;      // { state, groups, at, detail, source?, account? }
let running = null;
let runner = run;     // 시험이 가짜로 바꾼다(_setRunner)
let wroteAt = 0, wroteSig = '';
// Gate가 발급한 임의 식별자만 구분한다. 계정 주소는 목록 파일에 쓰지 않는다.
let activeAccount = null, generation = 0;
const exeKey = (exe) => { try { const st = fs.statSync(exe); return `${st.size}|${Math.round(st.mtimeMs)}`; } catch { return ''; } };
/** /usage JSON 글 → 판정 결과(순수 함수 — 시험이 직접 부른다) */
export function parseUsage(stdout, { code = 0, stderr = '', strict = false } = {}) {
  const at = now();
  const text = `${stdout || ''}\n${stderr || ''}`;
  if (/sign in|not signed in|log ?in to|please authenticate|unauthenticated/i.test(text) && !/"status"\s*:\s*"SUCCESS"/.test(stdout || '')) return { state: 'auth', groups: [], at, detail: 'sign-in required' };
  let j; try { j = JSON.parse(String(stdout || '').trim()); } catch { return { state: 'unknown', groups: [], at, detail: `unparsed (exit ${code})` }; }
  const groups = Array.isArray(j?.command?.data?.groups) ? j.command.data.groups : null;
  if (j?.status !== 'SUCCESS' || !groups) return { state: 'unknown', groups: [], at, detail: `status ${j?.status ?? '?'}` };
  const out = groups.map((g) => ({
    name: String(g?.name ?? ''),
    buckets: (Array.isArray(g?.buckets) ? g.buckets : []).map((b) => ({
      id: String(b?.id ?? ''), name: String(b?.name ?? ''), window: String(b?.window ?? ''),
      remaining: Number.isFinite(b?.remaining_fraction) &&
        (!strict || (b.remaining_fraction>=0 && b.remaining_fraction<=1)) ? Math.max(0,Math.min(1,b.remaining_fraction)) : null,
      reset: typeof b?.reset_time === 'string' ? b.reset_time : null,
    })),
  }));
  return { state: 'ok', groups: out, at, detail: '' };
}

/** 헤더 배터리 하나에 보일 값: 기본 모델(가운데 등급 — Carbon · 옛 판은 Argon)의 주간 → 없으면 첫 주간. 남은 비율(1 = 가득) */
export function headline(r) {
  if (!r || r.state !== 'ok') return null;
  const all = r.groups.flatMap((g) => g.buckets.map((b) => ({ ...b, group: g.name })));
  const pick = all.find((b) => DEFAULT_TIER_RE.test(b.group) && b.window === 'weekly') || all.find((b) => b.window === 'weekly') || all[0];
  return pick ? { group: pick.group, window: pick.window, remaining: pick.remaining, reset: pick.reset } : null;
}

function writeStatus(r) {
  // 내용이 같으면 5분에 한 번만 적는다.
  const sig = JSON.stringify([r.state, r.detail, r.groups, r.source || '', r.account || '']);
  if (sig === wroteSig && Date.now() - wroteAt < MAX_AGE_MS) return;
  wroteSig = sig; wroteAt = Date.now();
  try {
    fs.mkdirSync(path.dirname(STATUS_FILE), { recursive: true });
    const tmp = `${STATUS_FILE}.${process.pid}.tmp`;
    let tokens = null; try { tokens = tokenTotals(); } catch {}
    fs.writeFileSync(tmp, JSON.stringify({ schema: 1, agent: 'antigravity', connection, writtenAt: now(), ...r, tokens }, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, STATUS_FILE);
  } catch {}
}

// 계정이 조회 전후로 같은지 확인한 결과를 Gate와 함께 쓴다.
export function acceptUsage(overview,account) {
  if (isLocked() || !account || activeAccount!==account || overview?.state!=='ok' || last===overview) return false;
  last=overview;
  writeStatus(last);
  return true;
}

export function refresh({ force = false } = {}) {
  // 화면 잠금(antigravity.lock.mjs): 다른 판정보다 먼저 — agy 를 띄우지 않고 · 임시 폴더도 상태 파일도 만들지 않는다
  if (isLocked()) return Promise.resolve(lockedStatus());
  const exe = agyExe();
  if (!exe) { const was = last?.state; last = { state: 'missing', groups: [], at: now(), detail: 'agy.exe not found' }; if (was !== 'missing') { wroteSig = ''; writeStatus(last); } return Promise.resolve(last); }
  const maxAge = MAX_AGE_MS;
  if (!force && last && last.state !== 'missing' && Date.now() - Date.parse(last.at) < maxAge) return Promise.resolve(last);
  if (running) return running;
  const cwd = path.join(os.tmpdir(), 'iris-agy-usage'); try { fs.mkdirSync(cwd, { recursive: true }); } catch {}
  const started = generation;
  const done = (r) => {
    if (started !== generation) return null;
    last = r; running = null; writeStatus(r); return r;
  };
  running = (async () => {
    await null; // running 이 먼저 정해지도록(아래에서 running = null 로 비우는 것이 그 뒤가 되게)
    if (started !== generation) return null;
    const env = subscriptionEnv(process.env);
    try {
      const x = await runner(exe, ['--print', '/usage', '--output-format', 'json'], { cwd, env });
      const r = x.error ? { state: 'unknown', groups: [], at: now(), detail: x.error } : parseUsage(x.out, { code: x.code, stderr: x.err });
      return done(r);
    } catch { return done({ state: 'unknown', groups: [], at: now(), detail: 'usage unavailable' }); }
  })();
  return running;
}
/** 시험용: agy 를 띄우는 함수를 가짜로 바꾼다(null = 되돌림) · 실제로 띄워 본 기록을 지운다 */
export function _setRunner(f) { runner = f || run; }
function resetUsage() { last = null; running = null; wroteSig = ''; wroteAt = 0; }
export { resetUsage as _resetReal };
export function _ageReal(ms) { if (last) last.at = new Date(Date.parse(last.at) - ms).toISOString(); }
/** 지금 아는 값(기다리지 않음). 잠겨 있으면 처음부터 state = locked(아직 안 물었을 때의 '모름'을 거치지 않는다 — 화면 단추가 잠깐 켜졌다 꺼지지 않게) */
export const current = () => (isLocked() ? lockedStatus() : last);
/** 화면에 보낼 짧은 값 */
export const brief = () => (isLocked() ? { state: 'locked', at: lockedStatus().at, headline: null, connection } : last ? { state: last.state, at: last.at, headline: headline(last), connection, ...(last.account ? { account: last.account } : {}), ...(last.state === 'gate' ? { detail: last.detail } : {}) } : { state: 'unknown', at: null, headline: null, connection });

// ───────── 토큰 수(보여 주기 전용) — ~/.gemini 의 기록 전체(IRIS 창 + 직접 띄운 agy), 한도가 계정 전체 기준이라서 ─────────
// 파일마다 (크기 · 수정 시각)이 같으면 다시 읽지 않는다 · 없어진 파일은 캐시에서 뺀다. 5분에 한 번(상태를 적을 때)만 돈다.
const tokCache = new Map();
export function tokenTotals(home = cliHome(), at = new Date()) {
  const day0 = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime(), week0 = at.getTime() - 7 * 86400000;
  const tot = { today: { input: 0, output: 0, cache: 0 }, week: { input: 0, output: 0, cache: 0 }, all: { input: 0, output: 0, cache: 0 }, files: 0 };
  let dirs = []; try { dirs = fs.readdirSync(path.join(home, 'brain')); } catch { tokCache.clear(); return tot; }
  const seen = new Set();
  for (const d of dirs) {
    const f = path.join(home, 'brain', d, '.system_generated', 'logs', 'transcript.jsonl');
    let st; try { st = fs.statSync(f); } catch { continue; }
    seen.add(f);
    const key = `${st.size}|${Math.round(st.mtimeMs)}`;
    let rows = tokCache.get(f);
    if (!rows || rows.key !== key) {
      const list = [];
      try {
        for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
          if (!line.includes('_tokens')) continue;
          let r; try { r = JSON.parse(line); } catch { continue; }
          const t = Date.parse(r.created_at || ''); if (!Number.isFinite(t)) continue;
          list.push([t, Number(r.input_tokens) || 0, Number(r.output_tokens) || 0, Number(r.cache_read_tokens) || 0]);
        }
      } catch {}
      rows = { key, list }; tokCache.set(f, rows);
    }
    tot.files++;
    for (const [t, i, o, c] of rows.list) {
      for (const [k, ok] of [['all', true], ['week', t >= week0], ['today', t >= day0]]) if (ok) { tot[k].input += i; tot[k].output += o; tot[k].cache += c; }
    }
  }
  for (const k of tokCache.keys()) if (!seen.has(k)) tokCache.delete(k);
  return tot;
}

// ───────── 모델 목록(agy models) — 클로드 · 코덱스의 ModelCatalog(동기)와 따로, 기다리지 않고 뒤에서 ─────────
// 출력 한 줄 = "<정확한 이름>\t<보이는 이름>". 실행 파일이 같으면(크기 · 수정 시각) 6시간에 한 번만.
// 저장한 목록은 **같은 실행 파일에서 읽은 것일 때만** 쓴다. 읽지 못하면 목록을 바꾸지 않는다(손 표 = 1.5.14 실측 그대로 — agy 가 모르는 이름이면 세션 화면에 오류가 보인다).
// 저장 파일 · parseModels 는 agy 가 준 줄 그대로(정확한 이름)이고, 화면 목록(모델 + 사고 깊이)으로 묶는 것은 applyModels 가 한다.
const MODELS_FILE = path.join(STATE, 'agy-models.json');
export function parseModels(stdout) {
  const out = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = line.match(/^([a-z0-9][a-z0-9.-]*[a-z0-9])\t(.+)$/);
    if (m) out.push({ id: m[1], label: m[2].trim() });
  }
  return out;
}
/**
 * agy models 의 줄들(정확한 이름 그대로)을 화면 목록(모델 + 사고 깊이, 다른 회사 모델 제외 — antigravity.models.mjs)으로 묶어 입힌다.
 * 묶고 나서 남는 줄이 없으면(구글 모델이 하나도 없는 목록) 목록을 바꾸지 않는다. 기본값이 목록에 없으면 목록 안에서 다시 고른다.
 * 2026-12-11(사용자 규칙): 손 표에는 있는데 이 목록에 없는 모델(연결된 계정이 못 쓰는 모델 — 무료 계정의 Neon · Carbon 등)은
 * 지우지 않고 disabled 줄로 뒤에 붙인다(이름은 보이되 고르지 못한다). known = 전체 목록(기본 = 손 표, 시험이 바꿔 넣는다).
 */
// 그 표의 원래 기본값(처음 입힐 때의 값). 기본 모델을 고를 수 없어 다른 줄로 옮겨 갔더라도, 다시 고를 수 있게 되면 원래 기본으로 돌아온다
// (옮겨 간 값에서 다시 고르면 무료 계정 목록을 한 번 본 뒤로는 계속 그 모델이 기본으로 남는다).
const HOME_DEFAULT = new WeakMap();
export function applyModels(table, list, { known = HAND_LIST } = {}) {
  const avail = groupModels(list);
  if (!avail.length) return false;
  const rows = withUnavailable(avail, groupModels(known));
  if (!HOME_DEFAULT.has(table)) HOME_DEFAULT.set(table, { ...table.default });
  const def = fitDefault(HOME_DEFAULT.get(table), rows);
  if (JSON.stringify(table.models) === JSON.stringify(rows) && def.model === table.default.model && def.effort === table.default.effort) return false;
  table.models.splice(0, table.models.length, ...rows);
  table.default.model = def.model; table.default.effort = def.effort;
  return true;
}
let modelsAt = 0, modelsKey = '', modelsRun = null, cacheTried = false;
// 못 읽은 뒤 다시 묻는 간격(2026-12-08 사용자 승인): 10분 → 20분 → 40분 → 60분(끝). 전에는 실패해도 1분마다 agy 를 띄워
// (계정 한도 소진 · 로그인 필요 같은 오래가는 실패에서) 하루 1,440번 · 로그 같은 줄 2,281개가 쌓였다. 상태 확인(위 refresh)의 '실패 뒤 10분'과 같은 생각이다.
// 기다리지 않고 바로 다시 묻는 때: agy 가 업데이트됐거나 길이 바뀜(열쇠가 달라짐) · 상태가 '정상'으로 돌아옴(로그인 · 한도 회복).
export const MODELS_FAIL_WAITS = [10, 20, 40, 60].map((m) => m * 60_000);
let modelsFail = { n: 0, at: 0, key: '', state: null };
const failWait = (n) => MODELS_FAIL_WAITS[Math.min(n, MODELS_FAIL_WAITS.length) - 1];
/** 시험용: 목록 읽기의 기억을 지운다 · 마지막 시도 시각을 옮긴다(시간이 지난 것처럼) */
function resetModels() { modelsAt = 0; modelsKey = ''; modelsRun = null; cacheTried = false; modelsFail = { n: 0, at: 0, key: '', state: null }; }
export { resetModels as _resetModels };

// 로그인 도중에는 선택을 비운다. 이전 요청이 늦게 끝나도 새 목록과 상태를 덮을 수 없다.
export function selectAccount(table, account) {
  if (isLocked() || account === activeAccount) return false;
  generation++;
  const hadStatus = !!last;
  activeAccount = account;
  resetUsage();
  resetModels();
  if (hadStatus) writeStatus({state:'unknown', groups:[], at:now(), detail:''});
  if (!HOME_DEFAULT.has(table)) HOME_DEFAULT.set(table, { ...table.default });
  const pending = withUnavailable([], groupModels(HAND_LIST));
  table.models.splice(0, table.models.length, ...pending);
  Object.assign(table.default, fitDefault(HOME_DEFAULT.get(table), pending));
  return true;
}
export function _ageModels(ms) { modelsAt -= ms; modelsFail.at -= ms; }
/** @returns {Promise<boolean>} 목록이 바뀌었으면 true(저장한 목록을 처음 입힌 것도 포함) */
export function refreshModels(table, { log = () => {}, account = activeAccount, env: given } = {}) {
  if (isLocked()) return Promise.resolve(false); // 화면 잠금: agy models 를 묻지 않고 저장한 목록도 읽지 않는다(목록은 손 표 그대로)
  const reset = selectAccount(table, account);
  const started = generation;
  const exe = agyExe(); if (!exe) return Promise.resolve(reset);
  // 예전 목록과 혼동하지 않도록 연결 방식까지 확인한다.
  let key = ''; try { const st = fs.statSync(exe); key = `${st.size}|${Math.round(st.mtimeMs)}|${connection}`; } catch {}
  let fromCache = reset;
  if (!cacheTried) {
    cacheTried = true;
    try {
      const c = JSON.parse(fs.readFileSync(MODELS_FILE, 'utf8'));
      // 같은 실행 파일 · 같은 길에서 읽은 목록 = 그대로 쓴다. agy 만 업데이트된 경우(길은 같음)의 지난 목록 = **새로 읽힐 때까지만** 쓴다(2026-12-11):
      // 어느 모델을 고를 수 있는지는 계정이 정하므로, 한도 소진 · 로그인 문제로 새 목록을 못 읽는 동안에도 "전부 고를 수 있음"(손 표)보다 지난 목록이 맞다.
      // 이름은 그때 agy 가 준 정확한 이름 그대로다(지어내지 않는다 — 새 agy 가 모르는 이름이면 대화 화면에 오류가 보인다). 곧바로 다시 묻는 것은 아래 그대로.
      const sameRoute = typeof c.key === 'string' && c.key.split('|')[2] === connection;
      if ((c.account ?? null) === account && Array.isArray(c.models) && (c.key === key || sameRoute) && applyModels(table, c.models)) {
        fromCache = true; log(`models: antigravity 저장한 목록 ${c.models.length}개(${c.at}${c.key === key ? '' : ' · 지난 판의 agy 에서 읽은 것 — 새로 읽힐 때까지'})`);
      }
    } catch {}
  }
  if (key === modelsKey && Date.now() - modelsAt < 6 * 3600_000) return Promise.resolve(fromCache);
  if (modelsRun) return modelsRun.then((ch) => ch || fromCache);
  // 지난번에 못 읽었으면 간격을 두고 다시 묻는다(같은 실행 파일 · 같은 길이고, 상태가 그 사이 '정상'으로 돌아온 것이 아닐 때)
  if (modelsFail.n && modelsFail.key === key && Date.now() - modelsFail.at < failWait(modelsFail.n)
    && !(last?.state === 'ok' && modelsFail.state !== 'ok')) return Promise.resolve(fromCache);
  // 어느 모델을 고를 수 있는지는 계정이 정한다 — 고른 계정의 환경(계정 폴더, google-home.mjs)을 받아 그 계정으로 묻는다. 안 받으면 기본 로그인.
  const env = subscriptionEnv(given || process.env);
  modelsRun = runner(exe, ['models'], { env }).catch(()=>({error:'unavailable'})).then((x) => {
    if (started !== generation) return false;
    modelsRun = null;
    const list = parseModels(x.out);
    if (x.error || x.code !== 0 || !groupModels(list).length) {
      modelsFail = { n: (modelsFail.key === key ? modelsFail.n : 0) + 1, at: Date.now(), key, state: last?.state || null };
      log(`models: antigravity 목록 못 읽음(${x.error || `exit ${x.code}`}) — 목록 그대로, ${Math.round(failWait(modelsFail.n) / 60_000)}분 뒤 다시 물음(${modelsFail.n}번째 실패)`);
      return fromCache;
    }
    if (modelsFail.n) log(`models: antigravity 목록이 다시 읽힘(${modelsFail.n}번 실패 뒤)`);
    modelsFail = { n: 0, at: 0, key: '', state: null };
    modelsKey = key; modelsAt = Date.now();
    try { fs.mkdirSync(STATE, { recursive: true }); fs.writeFileSync(MODELS_FILE, JSON.stringify({ at: now(), key, account, models: list }, null, 2) + '\n', 'utf8'); } catch {}
    const changed = applyModels(table, list);
    if (changed) log(`models: antigravity ${list.length}개 읽음 → 화면 ${table.models.length}줄 ${table.models.map((m) => `${m.id}[${m.disabled ? '못 씀' : m.efforts.join('/')}]`).join(', ')}`);
    return changed || fromCache;
  });
  return modelsRun;
}
