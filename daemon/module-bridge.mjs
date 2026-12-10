// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 모듈 계약 v2 의 두 창구(2026-12-11): ① 달력(플래너를 읽고 일정 하나를 넣는다) ② 읽는 아이리스(도구가 없는 숨은 호출 한 번).
// 본체는 모듈의 이름도 하는 일도 모른다 — module.json 이 "쓴다"고 밝혔고 사용자가 설정에서 켠 창구만, 정해진 말로만 답한다.
// 모듈에 주는 것: 달력 = 시각 · 이름 · 넣은 일의 번호뿐(메모 · 폴더 · 세션은 주지 않는다) · 읽기 = 글 하나뿐.
// 로그에는 모듈이 준 글 · 일정의 이름을 싣지 않는다. 정본 = docs/모듈-계약-v2.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { isDate, isTime, addDays, localDate, localTime, endOf, isPeriod, occursOn, doneOn } from './planner-core.mjs';
import { findClaudeExe, childEnv, TITLE_MODEL, CODEX_TITLE_MODEL } from './titler.mjs';

export const USES = ['calendar', 'reader'];
export const VIEWS_MAX = 4;
const VIEW_KEY_RE = /^[a-z][a-z0-9-]{0,15}$/;
const ICON_RE = /^[a-z][a-z0-9-]{0,23}$/;

/** module.json 의 uses — 아는 낱말만, 겹침 없이. 계약 2 가 아니면 빈 목록. */
export function cleanUses(info) {
  if (Number(info?.contract) < 2 || !Array.isArray(info?.uses)) return [];
  return USES.filter((u) => info.uses.includes(u));
}
/** module.json 의 views — 헤더에 따로 보일 화면(최대 4). 모양이 하나라도 어긋나면 빈 목록(단추 하나로 보인다). */
export function cleanViews(info) {
  if (Number(info?.contract) < 2 || !Array.isArray(info?.views) || info.views.length < 2 || info.views.length > VIEWS_MAX) return [];
  const out = [];
  for (const v of info.views) {
    if (!v || typeof v !== 'object' || !VIEW_KEY_RE.test(String(v.key || '')) || out.some((o) => o.key === v.key)) return [];
    const label = String(v.label || '').trim().slice(0, 40); if (!label) return [];
    out.push({ key: v.key, label, icon: ICON_RE.test(String(v.icon || '')) ? v.icon : 'plug' });
  }
  return out;
}

export class BridgeError extends Error { constructor(code) { super(code); this.code = code; this.name = 'BridgeError'; } }
const fail = (code) => { throw new BridgeError(code); };
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

// ---- 달력 ----
export const CAL_RANGE_MAX_MS = 62 * 86400_000; // 한 번에 물을 수 있는 범위
export const CAL_ITEMS_MAX = 500;
export const CAL_DEFAULT_MS = 3600_000;        // 끝 시각이 없는 일정은 1시간으로 본다
const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
const LINK = (key) => `module-key:${key}`;

const localMs = (date, time) => new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +time.slice(0, 2), +time.slice(3, 5)).getTime();
const sysTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; } };
/** 그 시간대의 벽시계 시각 → 밀리초. 시간대를 모르면 null. */
export function zonedMs(date, time, tz) {
  let fmt; try { fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return null; }
  const want = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +time.slice(0, 2), +time.slice(3, 5));
  const wall = (ms) => { const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second); };
  let ms = want; for (let i = 0; i < 3; i++) ms += want - wall(ms); // 서머타임 경계에서도 두세 번이면 맞는다
  return wall(ms) === want ? ms : null;
}

/**
 * 시각이 있는 일정만 "바쁜 때"로 본다(날짜만 있는 할 일은 바쁜 것으로 보지 않는다). 끝낸 것은 뺀다.
 * 반복하는 일은 범위와 겹치는 회차만, 기간이 있는 일은 시작 날의 시각부터 마지막 날의 끝 시각까지 한 덩어리로 본다.
 */
export function busyBlocks(items, fromMs, toMs) {
  const out = [];
  const first = addDays(localDate(new Date(fromMs)), -1), last = localDate(new Date(toMs));
  for (const it of items) {
    if (!it || it.state !== 'active' || !isTime(it.time)) continue;
    const push = (startMs, endMs) => { if (endMs > fromMs && startMs < toMs && out.length < CAL_ITEMS_MAX) out.push({ startMs, endMs, title: String(it.title || '') }); };
    if (isPeriod(it)) {
      if (doneOn(it, it.start)) continue;
      const s = localMs(it.start, it.time);
      const e = isTime(it.timeEnd) ? localMs(endOf(it), it.timeEnd) : localMs(endOf(it), it.time) + CAL_DEFAULT_MS;
      push(s, Math.max(e, s + 60_000));
      continue;
    }
    for (let d = first; d <= last; d = addDays(d, 1)) {
      if (!occursOn(it, d) || doneOn(it, d)) continue;
      const s = localMs(d, it.time);
      const e = isTime(it.timeEnd) && it.timeEnd > it.time ? localMs(d, it.timeEnd) : s + CAL_DEFAULT_MS;
      push(s, e);
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

export class ModuleCalendar {
  /** @param {{ planner: object, log?: (m: string) => void }} o planner = daemon/planner.mjs 의 Planner */
  constructor({ planner, log = () => {} }) { this.pl = planner; this.log = log; }
  get available() { const p = this.pl; return !!p && p.started && !p.failed && p.enabled; }
  #range(args) {
    const { fromMs, toMs } = isObj(args) ? args : {};
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || !(toMs > fromMs) || toMs - fromMs > CAL_RANGE_MAX_MS) fail('failed');
    return { fromMs, toMs };
  }
  #find(key) { return this.pl.store.list('active').find((it) => Array.isArray(it.links) && it.links.includes(LINK(key))) || null; }
  /** what = busy | names | find | add. 못 쓰는 상태면 unavailable, 인자가 어긋나거나 넣지 못했으면 failed. */
  call(moduleName, what, args) {
    if (!this.available) fail('unavailable');
    const rev = String(this.pl.store.rev);
    if (what === 'busy' || what === 'names') {
      const { fromMs, toMs } = this.#range(args);
      const blocks = busyBlocks(this.pl.store.list('active'), fromMs, toMs);
      return what === 'busy' ? { rev, items: blocks.map((b) => ({ startMs: b.startMs, endMs: b.endMs })) } : { rev, names: blocks.map((b) => b.title).filter(Boolean) };
    }
    const key = isObj(args) ? args.key : null;
    if (typeof key !== 'string' || !KEY_RE.test(key)) fail('failed');
    if (what === 'find') { const hit = this.#find(key); return hit ? { found: true, id: hit.id } : { found: false }; }
    if (what !== 'add') fail('failed');
    const hit = this.#find(key); if (hit) return { id: hit.id, existed: true }; // 같은 번호로 두 번 불러도 일정은 하나
    const { title, date, start, endDate, end, tz, place } = args;
    if (typeof title !== 'string' || !isDate(date) || !isTime(start) || (endDate != null && !isDate(endDate)) || (end != null && !isTime(end))) fail('failed');
    // 모듈이 준 시간대가 이 PC 의 시간대와 다르면 이 PC 의 벽시계로 옮겨 적는다(플래너는 이 PC 의 날짜 · 시각으로 보여 준다).
    let s = { date, time: start }, e = { date: endDate || date, time: end || null };
    const here = sysTz();
    if (typeof tz === 'string' && tz && here && tz !== here) {
      const conv = (d, t) => { const ms = zonedMs(d, t, tz); if (ms == null) fail('failed'); const x = new Date(ms); return { date: localDate(x), time: localTime(x) }; };
      s = conv(date, start); if (e.time) e = conv(e.date, e.time); else e = { date: s.date, time: null };
    }
    const item = { title, start: s.date, time: s.time, links: [LINK(key)] };
    if (e.time) { if (e.date !== s.date) item.end = e.date; if (e.date !== s.date || e.time > s.time) item.timeEnd = e.time; }
    if (typeof place === 'string' && place.trim()) item.place = place;
    let r;
    try { r = this.pl.apply([{ op: 'add', item }], { by: 'user', via: 'module', evidence: `module:${String(moduleName).slice(0, 32)}` }); }
    catch (err) { this.log(`module ${moduleName} cal add failed: ${err?.code || err?.name || 'error'}`); fail(err?.code === 'disabled' || err?.code === 'unavailable' ? 'unavailable' : 'failed'); }
    return { id: r.ids[0], existed: false };
  }
}

// ---- 읽는 아이리스 ----
export const READER_TIMEOUT_MS = 60_000;
export const READER_PER_MIN = 6;
export const READER_TEXT_MAX = 16_000;
const READER_OUT_MAX = 400_000;
/** 도구가 0개가 되는 것을 확인한 코덱스 판. 판이 다르면 코덱스로는 읽지 않는다(그 조합이 그 판에서도 도구를 비우는지 모른다). */
export const CODEX_READER_VERSIONS = Object.freeze(['0.175.0']);
const CODEX_OFF = ['shell_tool', 'unified_exec', 'unified_exec_tty', 'sleep_tool', 'multi_agent', 'view_image', 'apps', 'plugins', 'remote_plugin', 'hooks', 'browser_use', 'browser_use_external', 'computer_use', 'image_generation', 'tool_suggest', 'goals'];

const jsonLines = (text) => String(text).split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

/** claude 의 stream-json 출력에서 답을 꺼낸다 — 시작 줄의 도구 목록이 비어 있고 도구를 쓴 흔적이 없을 때만. */
export function readClaudeStream(out) {
  const lines = jsonLines(out);
  const init = lines.find((l) => l.type === 'system' && l.subtype === 'init');
  if (!init || !Array.isArray(init.tools) || init.tools.length !== 0) return { ok: false, why: 'tools-not-empty' };
  if (Array.isArray(init.mcp_servers) && init.mcp_servers.length !== 0) return { ok: false, why: 'mcp-not-empty' };
  if (lines.some((l) => l.type === 'assistant' && Array.isArray(l.message?.content) && l.message.content.some((c) => c?.type === 'tool_use'))) return { ok: false, why: 'tool-use' };
  const result = lines.find((l) => l.type === 'result');
  if (!result || result.is_error || typeof result.result !== 'string' || !result.result.trim()) return { ok: false, why: 'no-answer' };
  return { ok: true, text: result.result };
}
/** codex exec --json 의 출력에서 답을 꺼낸다 — 말 · 생각 · 경고 말고 다른 종류의 사건이 하나도 없을 때만. */
export function readCodexStream(out) {
  const items = jsonLines(out).filter((l) => l.item && typeof l.item.type === 'string').map((l) => l.item);
  if (items.some((i) => !['agent_message', 'error', 'reasoning'].includes(i.type))) return { ok: false, why: 'tool-events' };
  const said = items.filter((i) => i.type === 'agent_message' && typeof i.text === 'string' && i.text.trim());
  return said.length ? { ok: true, text: said[said.length - 1].text } : { ok: false, why: 'no-answer' };
}

function findCodexExe(env) {
  for (const d of String(env.PATH || env.Path || '').split(path.delimiter)) { if (!d) continue; const p = path.join(d, 'codex.exe'); try { if (fs.statSync(p).isFile()) return p; } catch { /* 없음 */ } }
  return null;
}
const execText = (file, args, opt) => new Promise((resolve) => { execFile(file, args, { windowsHide: true, timeout: 30_000, maxBuffer: 8_000_000, encoding: 'utf8', ...opt }, (err, stdout) => resolve(err ? null : String(stdout))); });

/** 프로그램 하나를 띄워 표준입력으로 글을 주고 끝까지 기다린다. 시간이 넘거나 출력이 넘치면 그 PID 만 끝낸다. */
function runOnce(file, args, input, { env, cwd, timeoutMs, onSpawn }) {
  return new Promise((resolve) => {
    let proc, out = '', done = false, timer = null;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
    try { proc = spawn(file, args, { env, cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return finish({ code: -1, out: '', why: 'spawn-failed' }); }
    try { onSpawn?.(proc); } catch { /* 알림 실패는 넘어간다 */ }
    const cut = (why) => { try { proc.kill(); } catch { /* 이미 끝남 */ } finish({ code: -1, out: '', why }); };
    timer = setTimeout(() => cut('timeout'), timeoutMs);
    proc.on('error', () => finish({ code: -1, out: '', why: 'spawn-failed' }));
    proc.stdin.on('error', () => { /* 읽기 전에 끝난 프로세스 */ });
    proc.stdout.on('data', (d) => { out += d; if (out.length > READER_OUT_MAX) cut('too-big'); });
    proc.on('close', (code) => finish({ code, out }));
    try { proc.stdin.end(input); } catch { /* 닫힘 */ }
  });
}

/** 클로드로 한 번 읽힌다: 가장 작은 모델 · 도구 없음 · 세션 기록 없음. 돌려주는 것 { ok, text } | { ok:false, why } */
export async function readWithClaude({ system, prompt, env = childEnv(), exe = undefined, timeoutMs = READER_TIMEOUT_MS, onSpawn = null }) {
  const file = exe === undefined ? findClaudeExe() : exe;
  if (!file) return { ok: false, why: 'no-program' };
  const r = await runOnce(file, ['-p', '--model', TITLE_MODEL, '--effort', 'low', '--system-prompt', system, '--tools', '', '--strict-mcp-config',
    '--disable-slash-commands', '--no-session-persistence', '--safe-mode', '--output-format', 'stream-json', '--verbose'], prompt, { env, cwd: os.tmpdir(), timeoutMs, onSpawn });
  return r.why ? { ok: false, why: r.why } : readClaudeStream(r.out);
}

const codexSeen = new Map(); // 실행 파일 → { stamp, version, model }(판과 모델 목록은 한 번만 묻는다 — 파일이 바뀌면 다시)
async function codexBase(exe, env) {
  let stamp = ''; try { const s = fs.statSync(exe); stamp = `${s.size}:${s.mtimeMs}`; } catch { return null; }
  const had = codexSeen.get(exe); if (had && had.stamp === stamp) return had;
  const v = /(\d+\.\d+\.\d+)/.exec((await execText(exe, ['--version'], { env })) || '');
  const info = { stamp, version: v ? v[1] : null, model: null };
  if (info.version && CODEX_READER_VERSIONS.includes(info.version)) {
    try { const all = JSON.parse((await execText(exe, ['debug', 'models'], { env, cwd: os.tmpdir() })) || 'null'); info.model = (all?.models ?? all ?? []).find((x) => x?.slug === CODEX_TITLE_MODEL) || null; } catch { info.model = null; }
  }
  codexSeen.set(exe, info);
  return info;
}
/**
 * 코덱스로 한 번 읽힌다: 쓸 모델 한 줄의 도구 설정을 비운 모델 목록 파일을 건네고(지침은 그 파일의 기본 지침 칸), 사용자 설정은 읽지 않게 한다.
 * 확인한 판이 아니면 읽지 않는다(no-program). relayPort = 이 PC 의 중계기(사용자 설정을 읽지 않으므로 다시 건넨다).
 */
export async function readWithCodex({ system, prompt, env = childEnv(), exe = undefined, timeoutMs = READER_TIMEOUT_MS, onSpawn = null, relayPort = Number(process.env.IRIS_RELAY_PORT || 3456) }) {
  const file = exe === undefined ? findCodexExe(env) : exe;
  if (!file) return { ok: false, why: 'no-program' };
  const base = await codexBase(file, env);
  if (!base?.model) return { ok: false, why: 'no-program' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-reader-'));
  try {
    const blank = { ...base.model, shell_type: 'disabled', apply_patch_tool_type: null, experimental_supported_tools: [], tool_mode: 'direct', supports_search_tool: false, node_repl_disabled: true,
      base_instructions: system, model_messages: null, include_apps_usage_instructions: false, include_plugin_usage_instructions: false, include_skills_usage_instructions: false };
    delete blank.multi_agent_version; delete blank.multi_agent_reasoning_effort;
    const catalog = path.join(dir, 'catalog.json'); fs.writeFileSync(catalog, JSON.stringify({ models: [blank] }));
    const gate = `model_providers.gate={name="OpenAI",base_url="http://127.0.0.1:${relayPort}/backend-api/codex",wire_api="responses",requires_openai_auth=true,supports_websockets=false}`;
    const r = await runOnce(file, ['exec', '--skip-git-repo-check', '-s', 'read-only', '--ephemeral', '--json', '--ignore-user-config', '--ignore-rules', ...CODEX_OFF.flatMap((f) => ['--disable', f]),
      '-c', `model_catalog_json="${catalog.replace(/\\/g, '/')}"`,
      '-c', 'include_permissions_instructions=false', '-c', 'include_environment_context=false', '-c', 'include_collaboration_mode_instructions=false', '-c', 'include_apps_instructions=false',
      '-c', 'tools.experimental_request_user_input.enabled=false', '-c', 'tools.update_plan.enabled=false', '-c', 'skills.include_instructions=false', '-c', 'web_search="disabled"',
      '-c', 'model_provider="gate"', '-c', gate, '-m', CODEX_TITLE_MODEL, '-c', 'model_reasoning_effort="low"', '-'], prompt, { env, cwd: dir, timeoutMs, onSpawn });
    return r.why ? { ok: false, why: r.why } : readCodexStream(r.out);
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 남으면 임시 폴더 청소가 지운다 */ } }
}

export class ModuleReader {
  /**
   * @param {{ agents?: () => string[], readers?: Record<string, Function>, log?: (m: string) => void, now?: () => number, perMinute?: number }} o
   *   agents() = 지금 쓸 수 있는 에이전트를 먼저 부를 순서대로. readers = 에이전트 → 읽는 함수(시험에서 바꿔 끼운다).
   */
  constructor({ agents = () => ['claude', 'codex'], readers = { claude: readWithClaude, codex: readWithCodex }, log = () => {}, now = () => Date.now(), perMinute = READER_PER_MIN }) {
    Object.assign(this, { agents, readers, log, now, perMinute });
    this.busy = false; this.calls = new Map(); this.procs = new Set(); this.stopped = false;
  }
  /** 한 번에 하나 · 모듈마다 1분에 perMinute 번. 돌려주는 것 { text }. 실패 = BridgeError(unavailable | busy | failed). */
  async call(moduleName, args) {
    const { system, prompt } = isObj(args) ? args : {};
    if (typeof system !== 'string' || typeof prompt !== 'string' || !system || !prompt || system.length > READER_TEXT_MAX || prompt.length > READER_TEXT_MAX) fail('failed');
    if (this.stopped) fail('unavailable');
    const list = (this.agents() || []).filter((a) => typeof this.readers[a] === 'function');
    if (!list.length) fail('unavailable');
    const t = this.now(); const recent = (this.calls.get(moduleName) || []).filter((x) => t - x < 60_000);
    if (this.busy || recent.length >= this.perMinute) { this.calls.set(moduleName, recent); fail('busy'); }
    recent.push(t); this.calls.set(moduleName, recent);
    this.busy = true; const t0 = this.now();
    try {
      let last = 'no-program';
      for (const agent of list) {
        const r = await this.readers[agent]({ system, prompt, onSpawn: (p) => { this.procs.add(p); p.once?.('close', () => this.procs.delete(p)); } });
        this.log(`module ${moduleName} ai: ${r.ok ? 'ok' : r.why} agent=${agent} ${this.now() - t0}ms`); // 글은 싣지 않는다
        if (r.ok) return { text: String(r.text).slice(0, READER_TEXT_MAX) };
        last = r.why;
        if (r.why !== 'no-program') break; // 그 에이전트를 쓸 수 없을 때만 다음 에이전트로 넘어간다(실패한 글을 다른 회사에 다시 보내지 않는다)
      }
      fail(last === 'no-program' ? 'unavailable' : 'failed');
    } finally { this.busy = false; }
  }
  /** 전부 종료 때: 아직 돌고 있는 숨은 호출을 끝낸다(우리가 띄운 그 프로세스만). */
  stop() { this.stopped = true; for (const p of this.procs) { try { p.kill(); } catch { /* 이미 끝남 */ } } this.procs.clear(); }
}

export const newCallId = () => crypto.randomBytes(6).toString('hex');
