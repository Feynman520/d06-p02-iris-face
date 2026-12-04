// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// doctor.mjs — 창 안의 IRIS Doctor 입구(선택 기능). 설계 정본 = D09 「에이전트 업데이트·의사-설계」 D3 · 코덱스 협의 14차.
//  · 창 안 입구는 "Doctor 를 부르는 손잡이"다. 검진 · 치료는 여기서 하지 않고(Doctor 의 자식 · 일꾼이 한다), 열쇠는 데몬을 거치지 않는다.
//  · 치료(2026-12-04)도 창 안에서 시작하고 진행을 본다: Doctor 의 `treat …` 명령을 부르고 상태 · 계획 · 결과를 받는다(아래 「창 안 치료」). 바깥 Doctor 창은 창 안에서 시작하지 못했을 때의 길로 남는다.
//  · 계정 이름은 거친다(2026-12-03 사용자 결정 "계정 전체가 보이도록" — 창의 계정 띠). 가는 길은 하나: Doctor 의 `link summary` → 여기 → GET /api/doctor → 화면.
//    이메일 모양일 때만 넘기고, 로그 · 상태 파일 · 신고 묶음 · 바깥으로 보내는 것에는 싣지 않는다(메모리의 30초 보관뿐).
//  · Doctor 의 코드를 데몬 안으로 불러오지 않는다(Doctor 가 깨져 있어도 데몬이 영향받지 않게) — 늘 짧게 끝나는 자식(node iris-doctor.mjs …)으로 부르고,
//    받은 답은 허용한 칸만 다시 짜서 내보낸다. 로그에는 결과 낱말만 적는다(경로 · 계정 · 원문 없음).
//  · Doctor 창은 그 자식이 탐색기에게 시작 파일 하나를 넘겨 띄운다(데몬 · 창의 자식이 아니게 — 「전부 종료」에서 살아남아야 한다. 완료 조건은 실제 ⏻ 뒤 생존 확인).
//  · 상태를 읽지 못해도(잠금 바쁨 · 깨짐 · 시간 초과) 열기는 막지 않는다. 열기 요청이 도는 동안의 중복 호출은 하나로 합친다.
//  · 계정 연결(2026-12-04)은 창 안에서 시작한다: Doctor 의 `connect …` 명령을 부르고 상태 낱말만 받는다 — 로그인은 Doctor 가 떼어 띄운 일꾼이 창 없이 하고 브라우저는 그 프로그램이 연다.
//    클로드는 IRIS 의 1년 열쇠를 Doctor 가 가져다 쓰므로, 쓸 열쇠가 없을 때 · 다른 계정으로 바꿀 때만 열쇠 발급(auth.mjs issue)을 먼저 돌린다. 어느 쪽이든 열쇠는 이 파일을 지나지 않는다.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { doctorPlace } from './paths.mjs';

const OPEN_MS = 30_000;   // 바깥 상한 — Doctor 쪽의 기다림(20초)보다 길어야 한다(먼저 끊으면 정상으로 뜨는 중인 것을 실패로 본다)
const STATUS_MS = 8_000;
const STATUS_KEEP_MS = 30_000;
const AGAIN_MS = 5_000;   // 끝난 뒤 이만큼은 같은 답을 돌려준다(연타)
const OUT_CAP = 8_192;
const STATES = ['ready', 'failed', 'card', 'expired', 'none', 'unreadable'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

// 자식에게 주는 환경: 윈도우가 프로그램을 띄우는 데 필요한 것 + 임시 폴더(Doctor 가 "떴다"는 표시를 남기는 자리 — 같아야 찾는다). 열쇠 · 연결 주소 변수는 넘기지 않는다.
const ENV_KEEP = ['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATHEXT', 'PATH', 'Path', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'IRIS_ROOT'];
// 윈도우의 변수 이름은 대소문자를 가리지 않는다(셸에 따라 SYSTEMROOT · SystemRoot 로 온다) — 이름을 가리지 않고 찾아 정해 둔 이름으로 넘긴다.
export const childEnvFor = (env = process.env) => {
  const have = new Map(Object.entries(env).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k.toLowerCase(), v]));
  const out = {};
  for (const k of ENV_KEEP) { const v = have.get(k.toLowerCase()); if (v !== undefined && !(k === 'Path' && 'PATH' in out)) out[k] = v; }
  return out;
};

const LINKED = ['ready', 'failed', 'card', 'expired'];
/** 계정 이름: 이메일 모양(@ 하나 · 빈칸 · 꺾쇠 · 따옴표 · 제어 문자 없음 · 254자 안)일 때만. 그 밖은 null — 엉뚱한 글을 화면으로 넘기지 않는다. */
export function cleanAccount(v) {
  if (typeof v !== 'string' || v.length < 3 || v.length > 254) return null;
  for (const ch of v) { const c = ch.codePointAt(0); if (c <= 32 || c === 127 || '<>"\'`\\'.includes(ch)) return null; }
  const at = v.indexOf('@');
  return at > 0 && at === v.lastIndexOf('@') && at < v.length - 1 ? v : null;
}
/** 요약의 한 계정: 허용한 낱말 · 모양이 맞는 시각 · 이메일 모양의 계정 이름(연결이 있을 때만). 그 밖은 버린다. */
function cleanOne(c, withDays) {
  const iso = (v) => (typeof v === 'string' && ISO.test(v) && Number.isFinite(Date.parse(v)) ? v : null);
  const o = { state: STATES.includes(c?.state) ? c.state : 'unknown', okAt: iso(c?.okAt), failAt: iso(c?.failAt) };
  o.account = LINKED.includes(o.state) ? cleanAccount(c?.account) : null;
  if (withDays) o.daysLeft = Number.isInteger(c?.daysLeft) && Math.abs(c.daysLeft) < 4000 ? c.daysLeft : null;
  return o;
}
/** Doctor 의 `link summary` 답 → 화면에 줄 것. 모양이 틀리면 null. */
export function cleanSummary(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  if (j.busy === true) return { state: 'busy' };
  // 두 계정 칸이 제 모양(객체 + 상태 낱말)이 아니면 판단할 수 없는 답이다 — "정상으로 읽었다"고 하지 않는다(화면이 "준비 안 됨"으로 경고하지 않게)
  const shaped = (c) => !!c && typeof c === 'object' && !Array.isArray(c) && typeof c.state === 'string';
  if (!shaped(j.claude) || !shaped(j.codex)) return null;
  return { state: 'ok', protected: j.protected === true, claude: cleanOne(j.claude, true), codex: cleanOne(j.codex, false) };
}

const CHECK_MS = 110_000;     // Doctor 쪽 검진 상한(90초)보다 길게
const CHECK_KEEP_MS = 60_000;
const CHECK_CAP = 400_000;
const F_STATES = ['ok', 'warn', 'bad', 'unknown', 'skipped'];
const ID_RE = /^[a-z0-9][a-z0-9._-]{0,59}$/;
// 화면에 줄 글: 길이를 자르고, 프로세스 번호는 뺀다(화면의 말에 번호를 적지 않는다)
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s*\(PID \d+\)/g, '').replace(/[\u0000-\u001f]/g, ' ').slice(0, max) : '');
/** Doctor 의 `checkup` 답 → 화면에 줄 것(허용한 칸만). 모양이 틀리면 null. */
export function cleanCheckup(j) {
  if (!j || typeof j !== 'object' || j.ok !== true || !Array.isArray(j.findings) || !Array.isArray(j.groups)) return null;
  const groups = j.groups.filter((g) => g && ID_RE.test(String(g.id))).slice(0, 30).map((g) => ({ id: g.id, title: text(g.title, 40) || g.id }));
  const findings = j.findings.filter((f) => f && ID_RE.test(String(f.id)) && F_STATES.includes(f.state) && groups.some((g) => g.id === f.group)).slice(0, 300)
    // name · say · more = Doctor 가 함께 주는 쉬운 말(없으면 화면이 title · summary 로 물러난다 — 옛 Doctor 와도 돈다)
    .map((f) => ({ id: f.id, group: f.group, title: text(f.title, 120), state: f.state, summary: text(f.summary, 300),
      ...(typeof f.name === 'string' && f.name ? { name: text(f.name, 40) } : {}), ...(typeof f.say === 'string' && f.say ? { say: text(f.say, 120) } : {}), ...(typeof f.more === 'string' && f.more ? { more: text(f.more, 200) } : {}) }));
  if (!findings.length) return null;
  return { ok: true, at: typeof j.at === 'string' && ISO.test(j.at) ? j.at : null, recorded: j.recorded === true, groups, findings };
}
const R_KINDS = ['checkup', 'checkup-failed', 'open', 'close', 'link', 'probe', 'treat-start', 'treat-end'];
const R_WORD = /^[a-z0-9][a-z0-9:._-]{0,59}$/i;
/** 장부 한 줄 → 화면에 줄 것. */
export function cleanRecord(r) {
  if (!r || typeof r !== 'object' || !R_KINDS.includes(r.kind) || typeof r.at !== 'string' || !ISO.test(r.at)) return null;
  const o = { at: r.at, kind: r.kind };
  for (const k of ['from', 'service', 'outcome', 'why']) if (typeof r[k] === 'string' && R_WORD.test(r[k])) o[k] = r[k];
  if (typeof r.ok === 'boolean') o.ok = r.ok;
  for (const k of ['okCount', 'warn', 'bad', 'unknown']) if (Number.isInteger(r[k]) && r[k] >= 0 && r[k] < 100000) o[k] = r[k];
  return o;
}

// ---- 창 안 계정 연결(2026-12-04 사용자 결정 "까만 터미널 창 없이 · 누르면 바로 브라우저로") ----
// Doctor 의 `connect start|status|cancel|reopen`(짧게 끝나는 명령 — 긴 기다림은 Doctor 가 떼어 띄운 일꾼이 한다)을 부르고, 답은 닫힌 낱말 목록으로만 내보낸다.
// 열쇠 · 계정 이름 · 로그인 주소는 이 길을 지나지 않는다(화면이 받는 것 = 상태 낱말 · 까닭 낱말 · 남은 초).
const CONNECT_MS = 14_000;      // Doctor 의 `connect start` 는 일꾼이 일을 잡는 것을 8초까지 본다 — 그보다 길게
const ISSUE_MS = 15 * 60_000;   // 클로드 1년 열쇠 발급(브라우저 승인)을 기다리는 한도 — Doctor 의 코덱스 로그인 한도와 같다
const C_SERVICES = ['claude', 'codex'];
const C_MODES = ['link', 'verify'];
const C_STATES = ['idle', 'starting', 'waiting', 'verifying', 'linked', 'failed', 'cancelled'];
const C_ACTIVE = ['starting', 'waiting', 'verifying'];
// Doctor 의 까닭 낱말(lib\connect.mjs WHYS 와 같아야 한다 — 한쪽에 더하면 다른 쪽과 화면의 말(app/doctor.js CONN_WHY)도 함께)
const C_WHYS = ['timeout', 'no-login', 'no-program', 'blocked', 'probe-timeout', 'probe-auth', 'probe-limit', 'probe-network', 'probe-failed', 'busy', 'treating', 'stuck', 'swap-failed', 'interrupted', 'failed', 'no-iris-key', 'expired', 'not-subscription-key', 'expiry-unknown', 'no-card'];
// 클로드: IRIS 의 1년 열쇠가 없거나 못 쓸 때의 낱말 — 열쇠를 새로 받으면(브라우저 승인) 풀린다
const C_KEY_WHYS = ['no-iris-key', 'expired', 'not-subscription-key', 'expiry-unknown'];
const IDLE = Object.freeze({ state: 'idle', service: null, mode: null, why: null, left: null, age: null });
/** Doctor 의 `connect status` 답 → 화면에 줄 것(닫힌 낱말 · 정수만). 모양이 틀리면 null. */
export function cleanConnect(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j) || !C_STATES.includes(j.state)) return null;
  if (j.state === 'idle') return { ...IDLE };
  if (!C_SERVICES.includes(j.service)) return null;
  const int = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
  return {
    state: j.state, service: j.service, mode: C_MODES.includes(j.mode) ? j.mode : 'link',
    why: j.state === 'failed' ? (C_WHYS.includes(j.why) ? j.why : 'failed') : null,
    left: j.state === 'waiting' ? int(j.left, 3600) : null, age: int(j.age, 86400 * 366),
  };
}

// ---- 창 안 치료(2026-12-04 사용자 결정 "치료 과정이 Doctor 창 안에서 · 안 되는 점을 적어서도 치료") ----
// Doctor 의 `treat start|status|answer|stop`(짧게 끝나는 명령 — 원인 찾기 · 고치기는 Doctor 가 떼어 띄운 일꾼이 한다)을 부른다.
// 이 길을 지나는 것 = 상태 낱말 · 까닭 낱말 · 초 + **화면에 보일 글**(계획 · 결과 — Doctor 가 열쇠 · 이메일 · 경로를 가리고 길이를 자른 것).
// 그 글은 화면으로만 간다: 여기서는 모양 · 길이 · 제어 문자만 다시 보고, **로그 · 상태 파일 · 밖으로 보내는 것에 싣지 않는다**(로그에는 낱말만).
// 사용자가 적은 증상은 자식의 표준 입력으로만 넘긴다(명령 줄 · 환경 변수 · 로그에 싣지 않는다).
const TREAT_MS = 14_000;        // Doctor 의 `treat start` 는 일꾼이 일을 잡는 것을 8초까지 본다 — 그보다 길게
const TREAT_CAP = 160_000;      // 상태 답(계획 · 결과의 글)은 요약보다 길다
export const SYMPTOM_MAX = 300; // Doctor 의 lib\treatjob.mjs SYMPTOM_MAX 와 같게
// Doctor 의 낱말(lib\treatjob.mjs STATES · WHYS · RESULTS · ITEM_OUTCOMES 와 같아야 한다 — 한쪽에 더하면 다른 쪽과 화면의 말(app/doctor.js)도 함께)
const T_STATES = ['idle', 'starting', 'finding', 'asking', 'treating', 'done', 'failed', 'cancelled'];
const T_ACTIVE = ['starting', 'finding', 'asking', 'treating'];
const T_WHYS = ['busy', 'updating', 'connecting', 'no-report', 'no-root', 'no-home', 'no-record', 'interrupted', 'guard', 'timeout', 'failed'];
const T_RESULTS = ['resolved', 'improved', 'unresolved', 'nothing'];
const T_OUTCOMES = ['resolved', 'improved', 'unverified', 'unresolved', 'rolled-back', 'conflict', 'skipped', 'not-started'];
const T_ITEM_STATES = ['wait', 'run', 'done'];
const T_CERT = ['confirmed', 'likely', 'unknown'];
const T_HUMAN = ['todo', 'cleared', 'unknown'];
const T_KEY = /^(?:post:)?[a-z0-9][a-z0-9:._-]{0,47}$/i;
const T_IDLE = Object.freeze({ state: 'idle', agent: null, left: null, since: null, plan: null, items: [], result: null, why: null, stopping: false, symptom: false, age: null });
const line = (v, max) => (typeof v === 'string' ? v.replace(/\p{Cc}+/gu, ' ').trim().slice(0, max) : '');
const lines = (a, n, max) => (Array.isArray(a) ? a.map((x) => line(x, max)).filter(Boolean).slice(0, n) : []);
const whole = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
/** 적어 준 증상 → 한 줄 · 300자. 글이 없으면 null. */
export function tidySymptom(v) {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, SYMPTOM_MAX);
  return s || null;
}
/** Doctor 의 `treat status` 답 → 화면에 줄 것(닫힌 낱말 · 정수 · 길이를 자른 글만). 모양이 틀리면 null. */
export function cleanTreat(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j) || !T_STATES.includes(j.state)) return null;
  if (j.state === 'idle') return { ...T_IDLE };
  const st = j.state;
  const agent = (v) => (C_SERVICES.includes(v) ? v : null);
  const key = (v) => (typeof v === 'string' && T_KEY.test(v) ? v : null);
  let plan = null;
  if ((st === 'asking' || st === 'treating' || st === 'done') && j.plan && typeof j.plan === 'object') {
    const items = (Array.isArray(j.plan.items) ? j.plan.items : []).slice(0, 6).map((x) => ({
      key: key(x?.key), kind: x?.kind === 'agent' ? 'agent' : 'rx', agent: agent(x?.agent), title: line(x?.title, 80), cause: line(x?.cause, 240),
      certainty: T_CERT.includes(x?.certainty) ? x.certainty : 'unknown', does: lines(x?.does, 6, 200), alt: lines(x?.alt, 3, 160), impact: line(x?.impact, 200), ends: x?.ends === true,
    })).filter((x) => x.key && x.title);
    if (items.length) plan = { items, human: lines(j.plan.human, 6, 120), notes: lines(j.plan.notes, 6, 240), max: whole(j.plan.max, 20) };
  }
  if (st === 'asking' && !plan) return null; // 물을 계획이 없는데 "묻는 중"이라는 답은 믿지 않는다
  const items = st !== 'treating' ? [] : (Array.isArray(j.items) ? j.items : []).slice(0, 10).map((x) => {
    const state = T_ITEM_STATES.includes(x?.state) ? x.state : 'wait';
    return { key: key(x?.key), title: line(x?.title, 80), state, outcome: state === 'done' && T_OUTCOMES.includes(x?.outcome) ? x.outcome : null, note: state === 'done' ? line(x?.note, 240) : '', did: state === 'done' ? lines(x?.did, 6, 160) : [],
      attempt: whole(x?.attempt, 20), max: whole(x?.max, 20), agent: agent(x?.agent), since: state === 'run' ? whole(x?.since, 86400) : null };
  }).filter((x) => x.key && x.title);
  let result = null;
  if (st === 'done') {
    const r = j.result;
    if (!r || typeof r !== 'object' || !T_RESULTS.includes(r.outcome)) return null;
    result = {
      outcome: r.outcome, halted: r.halted === 'stopped' || r.halted === 'safety' ? r.halted : null,
      items: (Array.isArray(r.items) ? r.items : []).slice(0, 10).map((x) => ({ key: key(x?.key), title: line(x?.title, 80), outcome: T_OUTCOMES.includes(x?.outcome) ? x.outcome : null, note: line(x?.note, 240), did: lines(x?.did, 6, 160) })).filter((x) => x.key && x.title && x.outcome),
      pending: lines(r.pending, 6, 80),
      still: (Array.isArray(r.still) ? r.still : []).slice(0, 8).map((x) => ({ name: line(x?.name, 40), say: line(x?.say, 120) })).filter((x) => x.name),
      stale: r.stale === true,
      human: (Array.isArray(r.human) ? r.human : []).slice(0, 6).map((x) => ({ title: line(x?.title, 120), guide: line(x?.guide, 300), state: T_HUMAN.includes(x?.state) ? x.state : 'todo' })).filter((x) => x.title),
      notes: lines(r.notes, 6, 240),
    };
  }
  return {
    state: st, agent: agent(j.agent), left: st === 'asking' ? whole(j.left, 3600) : null, since: st === 'finding' || st === 'treating' ? whole(j.since, 86400) : null,
    plan, items, result,
    why: st === 'failed' ? (T_WHYS.includes(j.why) ? j.why : 'failed') : st === 'cancelled' && j.why === 'timeout' ? 'timeout' : null,
    stopping: T_ACTIVE.includes(st) && j.stopping === true, symptom: j.symptom === true, age: whole(j.age, 86400 * 366),
  };
}

export class DoctorGate {
  /** keys = 클로드 1년 열쇠를 새로 받는 손잡이(daemon/auth.mjs AuthWatch 의 issue · cancelIssue 를 감싼 것 — 없으면 그 길은 "여기서는 못 함"). */
  constructor({ log = () => {}, place = () => doctorPlace(), spawnFn = spawn, node = process.execPath, env = process.env, now = () => Date.now(), openMs = OPEN_MS, statusMs = STATUS_MS, checkMs = CHECK_MS, connectMs = CONNECT_MS, issueMs = ISSUE_MS, treatMs = TREAT_MS, keys = null, systemRoot = process.env.SystemRoot || 'C:\\Windows', direct = !process.env.IRIS_FACE_STATE } = {}) {
    Object.assign(this, { log, place, spawnFn, node, env, now, openMs, statusMs, checkMs, connectMs, issueMs, treatMs, keys, systemRoot, direct });
    this.checking = null; this.report = null; this.reportAt = 0;
    this.opening = null; this.last = null; this.lastAt = 0; this.sum = null; this.sumAt = 0; this.reading = null;
    this.starting = false; this.issuing = null; this.issueEnd = null; this.connReading = null; this.connLast = 'idle';
    this.treatStarting = false; this.treatReading = null; this.treatLast = 'idle';
  }

  /**
   * 창 안 치료를 시작한다(까만 창 없이 — Doctor 가 일꾼을 떼어 띄운다). symptom = 사용자가 적은 증상(없어도 된다).
   * → { ok:true, state } | { ok:false, why }   why: busy(다른 치료가 진행 중) · connecting(계정 연결이 진행 중) · broken(Doctor 프로그램 없음) · failed
   * 여기서는 아무것도 바뀌지 않는다 — 일꾼은 살펴보고 원인을 찾아 계획을 적은 뒤 답(treatAnswer)을 기다린다.
   */
  async treatStart(symptom = null) {
    const pl = this.place();
    if (!pl?.hasProgram) return { ok: false, why: 'broken' };
    if (this.treatStarting) return { ok: false, why: 'busy' };
    if (this.starting || this.issuing) return { ok: false, why: 'connecting' };
    this.treatStarting = true;
    try {
      const sx = tidySymptom(symptom);
      const r = await this.run(pl.program, sx ? ['treat', 'start', '--symptom-stdin'] : ['treat', 'start'], this.treatMs, OUT_CAP, sx);
      let res;
      // 시간 안에 답이 없었다 = 일꾼이 떴는지 모른다 — 화면은 상태를 이어 본다(끝내 아무 일도 안 잡히면 화면이 바깥 창의 길로 물러난다)
      if (!r.ok) res = r.why === 'timeout' ? { ok: true, state: 'starting' } : { ok: false, why: 'failed' };
      else if (r.json.ok === true) res = { ok: true, state: T_ACTIVE.includes(r.json.state) || r.json.state === 'done' ? r.json.state : 'starting' };
      else res = { ok: false, why: ['busy', 'connecting'].includes(r.json.why) ? r.json.why : 'failed' };
      this.log(`doctor treat: start ${res.ok ? res.state : res.why}${sx ? ' symptom' : ''}`); // 적은 글은 싣지 않는다 — 적었는지만
      return res;
    } finally { this.treatStarting = false; }
  }

  /** 지금 치료 일의 상태. → cleanTreat 의 모양(state 에 unknown = 읽지 못함이 더해진다 — 화면은 앞의 상태를 그대로 둔다). 겹친 읽기는 하나로. */
  treatStatus() {
    if (this.treatReading) return this.treatReading;
    const job = (async () => {
      let doc = { ...T_IDLE, state: 'unknown' };
      const pl = this.place();
      if (pl?.hasProgram) { const r = await this.run(pl.program, ['treat', 'status'], this.statusMs, TREAT_CAP); if (r.ok) doc = cleanTreat(r.json) || doc; }
      if (doc.state !== 'unknown') {
        // 치료가 방금 끝났으면(진행 중 → 끝) 계정 요약 · 보관한 검진표를 버린다 — 다음에는 새로 읽는다. 로그에는 낱말만.
        if (T_ACTIVE.includes(this.treatLast) && !T_ACTIVE.includes(doc.state)) { this.sum = null; this.report = null; this.log(`doctor treat: ${doc.state}${doc.why ? ` ${doc.why}` : ''}${doc.result ? ` ${doc.result.outcome}` : ''}`); }
        this.treatLast = doc.state;
      }
      return doc;
    })();
    this.treatReading = job;
    const clear = () => { if (this.treatReading === job) this.treatReading = null; };
    job.then(clear, clear);
    return job;
  }

  /** 계획 화면의 답: yes = 「치료 시작」 · no = 「그만두기」. → { ok } */
  async treatAnswer(what) {
    if (what !== 'yes' && what !== 'no') return { ok: false };
    return this.treatSignal(['treat', 'answer', what], `answer ${what}`);
  }
  /** 「그만두기」(원인 찾는 중) · 「멈추기」(고치는 중). → { ok } */
  async treatStop() { return this.treatSignal(['treat', 'stop'], 'stop'); }
  async treatSignal(args, name) {
    const pl = this.place();
    if (!pl?.hasProgram) return { ok: false };
    const r = await this.run(pl.program, args, this.statusMs);
    const ok = r.ok && r.json.ok === true;
    this.log(`doctor treat ${name}: ${ok ? 'ok' : 'no'}`);
    return { ok };
  }

  /**
   * 계정 연결을 시작한다(창 없이 — 브라우저는 로그인 프로그램이 스스로 연다). → { ok:true, state } | { ok:false, why, needKey? }
   *   mode: link(연결 · 다시 연결 · 바꾸기) · verify(있는 연결을 한 번 확인만)
   *   issue(클로드 link 에서만): 'key' = IRIS 의 1년 열쇠를 새로 받은 뒤 연결 · 'private' = 시크릿 창으로 받는다(다른 계정으로 바꾸기). 화면이 사용자에게 물은 뒤에만 준다.
   *   needKey = 클로드인데 IRIS 에 쓸 수 있는 열쇠가 없다 — 화면이 물은 뒤 issue 를 붙여 다시 부른다.
   *   why: Doctor 의 까닭 낱말 + broken(Doctor 프로그램 없음) · no-tool(열쇠를 받는 도구 없음) · key-failed
   */
  async connect(kind, { mode = 'link', issue = null } = {}) {
    if (!C_SERVICES.includes(kind) || !C_MODES.includes(mode)) return { ok: false, why: 'failed' };
    const pl = this.place();
    if (!pl?.hasProgram) return { ok: false, why: 'broken' };
    if (this.starting || this.issuing) return { ok: false, why: 'busy' };
    if (kind === 'claude' && mode === 'link' && (issue === 'key' || issue === 'private')) {
      if (!this.keys) return { ok: false, why: 'no-tool' };
      const r = this.beginIssue(pl, issue === 'private', this.now() + this.issueMs);
      this.log(`doctor connect: claude key ${r.ok ? 'start' : r.why}`);
      return r;
    }
    return this.startConnect(pl, kind, mode);
  }

  async startConnect(pl, kind, mode) {
    this.starting = true;
    try {
      const r = await this.run(pl.program, ['connect', 'start', kind, '--mode', mode], this.connectMs);
      this.sum = null; // 연결이 바뀔 수 있다 — 다음 계정 요약은 새로 읽는다
      let res;
      // 시간 안에 답이 없었다 = 일꾼이 떴는지 모른다 — 화면은 상태를 이어 보고, 끝내 아무 일도 안 잡히면 실패로 적는다
      if (!r.ok) res = r.why === 'timeout' ? { ok: true, state: 'starting' } : { ok: false, why: 'failed' };
      else if (r.json.ok === true) res = { ok: true, state: C_ACTIVE.includes(r.json.state) || r.json.state === 'linked' ? r.json.state : 'starting' };
      else {
        const why = C_WHYS.includes(r.json.why) ? r.json.why : 'failed';
        res = { ok: false, why, ...(kind === 'claude' && mode === 'link' && C_KEY_WHYS.includes(why) ? { needKey: !!this.keys } : {}) };
      }
      if (res.ok) this.issueEnd = null;
      this.log(`doctor connect: ${kind} ${mode} ${res.ok ? res.state : res.why}`);
      return res;
    } finally { this.starting = false; }
  }

  /** 클로드 1년 열쇠를 새로 받고(브라우저 승인), 받으면 곧바로 Doctor 연결로 넘긴다. 받는 동안의 상태는 여기(메모리)에 있다 — connectStatus 가 합쳐 준다. */
  beginIssue(pl, priv, deadline) {
    const leftSec = Math.max(30, Math.round((deadline - this.now()) / 1000));
    let st = null;
    try { st = this.keys.issue({ priv, timeoutSec: leftSec }); } catch {}
    if (!st?.ok || typeof st.done?.then !== 'function') return { ok: false, why: st?.why === 'busy' ? 'busy' : 'no-tool' };
    const me = { phase: 'key', priv, deadline, cancelled: false, reopen: false };
    this.issuing = me; this.issueEnd = null;
    const end = (state, why) => { if (this.issuing === me) this.issuing = null; this.issueEnd = { state, why, at: this.now() }; this.log(`doctor connect: claude key ${state}${why ? ` ${why}` : ''}`); };
    st.done.then(async (r) => {
      if (this.issuing !== me) return;
      // 「브라우저 다시 열기」 = 받던 것을 그만두고 같은 방식 · 남은 시간으로 새로 받는다(주소를 붙잡아 두지 않는다)
      if (me.reopen && !me.cancelled && !r?.ok) { const again = this.beginIssue(pl, priv, deadline); if (!again.ok) end('failed', 'key-failed'); return; }
      if (me.cancelled) return end('cancelled', null);
      if (!r?.ok) return end('failed', r?.why === 'timeout' ? 'timeout' : 'key-failed');
      me.phase = 'start';
      const s = await this.startConnect(pl, 'claude', 'link');
      if (this.issuing === me) this.issuing = null;
      if (!s.ok) this.issueEnd = { state: 'failed', why: s.why, at: this.now() };
    }, () => end('failed', 'key-failed'));
    return { ok: true, state: 'waiting' };
  }

  /**
   * 지금 연결 일의 상태. → { state, service, mode, why, left, age } (state 에 unknown = 읽지 못함이 더해진다 — 화면은 앞의 상태를 그대로 둔다)
   * 클로드 열쇠를 받는 동안 · 받다 그만둔 직후는 여기(메모리)의 상태를 준다. 그 밖은 Doctor 의 상태 파일.
   */
  connectStatus() {
    const k = this.issuing;
    if (k) return Promise.resolve(k.phase === 'start' ? { state: 'starting', service: 'claude', mode: 'link', why: null, left: null, age: 0 } : { state: 'waiting', service: 'claude', mode: 'link', why: null, left: Math.max(0, Math.round((k.deadline - this.now()) / 1000)), age: 0 });
    if (this.connReading) return this.connReading;
    const job = (async () => {
      let doc = { ...IDLE, state: 'unknown' };
      const pl = this.place();
      if (pl?.hasProgram) { const r = await this.run(pl.program, ['connect', 'status'], this.statusMs); if (r.ok) doc = cleanConnect(r.json) || doc; }
      if (this.issuing) return this.connectStatus(); // 읽는 사이에 열쇠 받기가 시작됐다
      const e = this.issueEnd;
      if (e && !C_ACTIVE.includes(doc.state)) {
        const age = Math.max(0, Math.round((this.now() - e.at) / 1000));
        if (doc.state === 'idle' || doc.state === 'unknown' || doc.age === null || age <= doc.age) doc = { state: e.state, service: 'claude', mode: 'link', why: e.state === 'failed' ? e.why : null, left: null, age };
      }
      // 일이 방금 끝났으면(진행 중 → 끝) 계정 요약을 새로 읽게 한다
      if (doc.state !== 'unknown') { if (C_ACTIVE.includes(this.connLast) && !C_ACTIVE.includes(doc.state)) this.sum = null; this.connLast = doc.state; }
      return doc;
    })();
    this.connReading = job;
    const clear = () => { if (this.connReading === job) this.connReading = null; };
    job.then(clear, clear);
    return job;
  }

  /** 진행 중인 연결을 그만둔다(옛 연결은 그대로 남는다). → { ok } */
  async connectCancel() {
    const k = this.issuing;
    if (k) { if (k.phase !== 'key') return { ok: false }; k.cancelled = true; try { this.keys.cancel(); } catch {} return { ok: true }; }
    return this.signal('cancel');
  }
  /** 승인을 기다리는 중일 때 브라우저를 다시 연다. → { ok } */
  async connectReopen() {
    const k = this.issuing;
    if (k) { if (k.phase !== 'key' || k.cancelled) return { ok: false }; k.reopen = true; try { this.keys.cancel(); } catch {} return { ok: true }; }
    return this.signal('reopen');
  }
  async signal(what) {
    const pl = this.place();
    if (!pl?.hasProgram) return { ok: false };
    const r = await this.run(pl.program, ['connect', what], this.statusMs);
    const ok = r.ok && r.json.ok === true;
    this.log(`doctor connect ${what}: ${ok ? 'ok' : 'no'}`);
    return { ok };
  }

  /** 화면의 기능 표에 싣는 것 — 경로는 싣지 않는다. */
  public() { let p = null; try { p = this.place(); } catch {} return { available: !!p, broken: !!p?.broken }; }

  /**
   * 자식 하나를 돌려 표준 출력의 JSON 한 줄을 받는다. → { ok:true, json } | { ok:false, why: 'spawn'|'timeout'|'bad-answer'|'too-long' }
   * input = 자식의 표준 입력으로 넘길 글(사용자가 적은 증상 — 명령 줄에 싣지 않으려고). 없으면 표준 입력은 닫아 둔다.
   */
  run(program, args, ms, cap = OUT_CAP, input = null) {
    return new Promise((resolve) => {
      let child, out = '', over = false, done = false;
      const fin = (r) => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
      const feed = typeof input === 'string' && input.length > 0;
      try { child = this.spawnFn(this.node, [program, ...args], { cwd: path.dirname(program), env: childEnvFor(this.env), windowsHide: true, shell: false, stdio: [feed ? 'pipe' : 'ignore', 'pipe', 'ignore'] }); } catch { return resolve({ ok: false, why: 'spawn' }); }
      if (feed) { try { child.stdin?.on?.('error', () => {}); child.stdin?.end?.(input, 'utf8'); } catch {} }
      // 시간이 다 되면 이 짧은 자식만 끝낸다 — 이미 뜬 Doctor 창 · 탐색기는 건드리지 않는다
      const timer = setTimeout(() => { try { child.kill(); } catch {} fin({ ok: false, why: 'timeout' }); }, ms);
      child.on('error', () => fin({ ok: false, why: 'spawn' }));
      child.stdout?.on('data', (d) => { if (over) return; out += d; if (out.length > cap) { over = true; try { child.kill(); } catch {} fin({ ok: false, why: 'too-long' }); } });
      child.on('close', () => {
        const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
        if (lines.length !== 1) return fin({ ok: false, why: 'bad-answer' });
        let j = null; try { j = JSON.parse(lines[0]); } catch {}
        fin(j && typeof j === 'object' && !Array.isArray(j) ? { ok: true, json: j } : { ok: false, why: 'bad-answer' });
      });
    });
  }

  /**
   * 검진(읽기만)을 돌려 검진표를 받는다 — Doctor 가 검진표를 자기 집에 기록한다(이 PC 에만).
   * → { ok:true, at, recorded, groups, findings } | { ok:false, why: 'timeout' | 'failed' | 'broken' }
   * 한 번에 하나만 돌고(겹친 요청은 합침), 끝난 검진표는 1분 동안 다시 준다(fresh 면 새로).
   */
  checkup({ fresh = false } = {}) {
    if (this.checking) return this.checking;
    if (!fresh && this.report?.ok && this.now() - this.reportAt < CHECK_KEEP_MS) return Promise.resolve(this.report);
    const job = (async () => {
      const pl = this.place();
      if (!pl?.hasProgram) return { ok: false, why: 'broken' };
      const r = await this.run(pl.program, ['checkup', '--from', 'window'], this.checkMs, CHECK_CAP);
      const res = r.ok ? (cleanCheckup(r.json) || { ok: false, why: r.json?.why === 'timeout' ? 'timeout' : 'failed' }) : { ok: false, why: r.why === 'timeout' ? 'timeout' : 'failed' };
      this.report = res; this.reportAt = this.now();
      this.log(`doctor checkup: ${res.ok ? `ok findings=${res.findings.length} recorded=${res.recorded}` : res.why}`);
      return res;
    })();
    this.checking = job;
    const clear = () => { if (this.checking === job) this.checking = null; };
    job.then(clear, clear);
    return job;
  }

  /** 기록 장부의 마지막 줄들(새것이 앞). 읽지 못하면 { ok:false }. */
  async records() {
    const pl = this.place();
    if (!pl?.hasProgram) return { ok: false, items: [] };
    const r = await this.run(pl.program, ['records'], this.statusMs, CHECK_CAP);
    return r.ok && r.json.ok === true && Array.isArray(r.json.items) ? { ok: true, items: r.json.items.map(cleanRecord).filter(Boolean).slice(0, 40) } : { ok: false, items: [] };
  }

  /** 복구에 쓸 계정의 상태 요약. 읽지 못하면 { state: 'unknown' }(= "상태 확인 못함" — "연결 안 됨"이 아니다). 열기를 막지 않는다. */
  async status({ fresh = false } = {}) {
    const p = this.public();
    if (!p.available) return { state: 'none' };
    if (!fresh && this.sum && this.now() - this.sumAt < STATUS_KEEP_MS) return this.sum;
    if (this.reading) return this.reading;
    const job = (async () => {
      let sum = { state: 'unknown' };
      const pl = this.place();
      if (pl?.hasProgram) { const r = await this.run(pl.program, ['link', 'summary'], this.statusMs); if (r.ok) sum = cleanSummary(r.json) || sum; }
      this.sum = sum; this.sumAt = this.now();
      return sum;
    })();
    // "읽는 중" 표시는 바깥에서 걸고 푼다 — 안에서 풀면, 기다릴 것 없이 곧바로 끝난 읽기(프로그램 파일 없음)가 표시를 먼저 풀고 그 뒤에 표시가 다시 걸려 영영 옛 답만 돌려준다
    this.reading = job;
    const clear = () => { if (this.reading === job) this.reading = null; };
    job.then(clear, clear);
    return job;
  }

  /**
   * Doctor 를 바깥 창으로 연다. → { ok:true, others, direct? } | { ok:false, why }
   *   why: unconfirmed(띄웠는데 떴는지 확인하지 못함 — 열렸을 수 있다) · start-file-missing · spawn · failed
   *   direct = Doctor 프로그램이 답하지 못해 시작 파일을 탐색기에 곧바로 넘김(시작 파일이 스스로 고정 안내를 띄운다 — 떴는지는 확인하지 못한다)
   */
  open() {
    if (this.opening) return this.opening; // 도는 동안의 요청은 하나로
    if (this.last && this.now() - this.lastAt < AGAIN_MS) return Promise.resolve({ ...this.last, repeated: true });
    const job = (async () => {
      let res = { ok: false, why: 'failed' };
      try { res = await this.openOnce(); } catch {}
      this.last = res; this.lastAt = this.now();
      this.log(`doctor open: ${res.ok ? `ok${res.direct ? ' direct' : ''}` : res.why}`);
      return res;
    })();
    this.opening = job;
    const clear = () => { if (this.opening === job) this.opening = null; };
    job.then(clear, clear);
    return job;
  }

  async openOnce() {
    const pl = this.place();
    if (!pl) return { ok: false, why: 'failed' };
    if (pl.hasProgram) {
      const r = await this.run(pl.program, ['open'], this.openMs);
      if (r.ok) {
        const j = r.json, others = Number.isInteger(j.others) && j.others >= 0 && j.others < 100 ? j.others : 0;
        if (j.ok === true) return { ok: true, others };
        if (j.why === 'no-response') return { ok: false, why: 'unconfirmed' };
        if (j.why === 'start-file-missing' || j.why === 'spawn') return { ok: false, why: j.why };
        // 그 밖의 실패 낱말: 아래의 곧바로 띄우기로 한 번 더
      } else if (r.why === 'timeout') return { ok: false, why: 'unconfirmed' };
    }
    // Doctor 프로그램이 없거나 답하지 못함 → 시작 파일을 탐색기에 곧바로(시작 파일의 사다리가 다른 node 를 찾거나 고정 안내를 띄운다)
    if (!pl.hasStart) return { ok: false, why: 'start-file-missing' };
    if (!this.direct) return { ok: false, why: 'failed' }; // 시험 데몬은 진짜 탐색기를 부르지 않는다
    // 탐색기가 실제로 떴는지(spawn)와 뜨지 못했는지(error)를 가린 뒤에 답한다 — 뜨지 못한 것을 "띄웠다"고 하지 않는다.
    // 떴다는 것은 "탐색기에 넘겼다"까지다: Doctor 창이 보이는지는 여기서 확인하지 못한다(direct = 화면이 그렇게 말한다).
    let c;
    try { c = this.spawnFn(path.join(this.systemRoot, 'explorer.exe'), [pl.startFile], { detached: true, stdio: 'ignore', windowsHide: false, shell: false, env: childEnvFor(this.env) }); } catch { return { ok: false, why: 'spawn' }; }
    const started = await new Promise((resolve) => {
      if (typeof c?.once !== 'function') return resolve(Number.isInteger(c?.pid));
      const t = setTimeout(() => resolve(Number.isInteger(c.pid)), 3000);
      c.once('spawn', () => { clearTimeout(t); resolve(true); });
      c.once('error', () => { clearTimeout(t); resolve(false); });
    });
    try { c.unref?.(); } catch {}
    return started ? { ok: true, others: 0, direct: true } : { ok: false, why: 'spawn' };
  }
}
