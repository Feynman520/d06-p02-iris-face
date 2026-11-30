// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 하루 한 번 새 판 · 공지 확인 — 보내는 쪽. 받는 쪽 = IRIS 허브의 넣기 전용 함수 check_in(허브 저장소 server/migrations/0006_checkin.sql).
//
// 🔴 약속(검사 = scripts/check-checkin.mjs 가 박아 둔다 — 바꾸려면 허브 · 화면 · 알림 글과 같은 차례에):
//   · 보내는 몸통의 키는 p_install · p_face · p_pkg 셋뿐이다. 머리는 apikey · Authorization · Content-Type · User-Agent 넷뿐이다.
//   · 대화에 관한 것은 세지도 보내지도 적어 두지도 않는다(횟수 · 있었는지 · 시각 포함) — 이 파일은 세션 · 대화 기록 모듈을 불러오지 않는다.
//   · 로그 · 방송 · 오류 글에 설치 번호를 싣지 않는다(번호를 돌려주는 곳은 화면의 「보낸 내용 보기」가 읽는 info() 하나).
//   · 스위치는 「하루 한 번 새 판 · 공지 확인」(옛 이름 「하루 한 번 새 판 확인」) 하나다. 꺼진 동안에는 설치 번호 파일이 PC 에 없다(끄는 순간 지우고, 다시 켜면 다음에 보낼 때 새 번호).
//   · 알리기 전(told 가 아님)에는 보내지 않는다. 개발 폴더에서 도는 창 · 허브 주소를 따로 받지 않은 시험 데몬은 보내지 않는다.
//   · 공지는 공식 열쇠의 서명이 맞는 것만 받고, 글은 글자로만 다룬다(화면이 textContent 로 넣는다).
//
// 두는 자리 = 업데이트해도 남는 폴더(플래너 장부와 같은 꼴): <영혼>\_agent\checkin\ · 시험 데몬은 상태 폴더 아래 checkin\.
//   install.json { id }                         설치 번호(무작위 uuid) — 처음 보낼 때 만든다
//   told.json    { told, by }                   알렸는가(by = window: 화면에서 답함 · installer: 설치 화면에서 알림)
//                { told, by, enabled: false }   설치 화면에서 체크를 끄고 설치함 — 창이 처음 켜질 때 한 번 스위치를 끄고 applied: true 를 덧붙인다(applyInstallerChoice)
//   sent.json    { days, lastAt, face, pkg }    보낸 날(서울 날짜, 최근 60개) · 마지막으로 보낸 때 · 그때의 판
//   notices.json { items, dismissed }           받은 공지(서명된 글 · 서명 · 처음 받은 날) · 닫은 공지의 번호
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HUB } from './hub.mjs';
import { verifyManifest, OFFICIAL_PUBLIC_KEYS } from './modsign.mjs';
import { soulRoot } from './paths.mjs';

export const FIRST_MS = 5 * 60 * 1000;        // 데몬이 켜지고 5분 뒤 한 번
export const EVERY_MS = 24 * 60 * 60 * 1000;  // 그 뒤 24시간마다
export const TIMEOUT_MS = 15 * 1000;
export const REAL_PORT = 3458;                // 진짜 데몬의 포트 — 다른 포트 = 시험 데몬
export const MAX_DAYS = 60;                   // 보낸 날 목록의 길이
export const MAX_NOTICES = 3;                 // 허브가 한 번에 주는 공지 수(그보다 많이 와도 앞의 셋만 본다)
export const NOTICE_KEYS = Object.freeze(['id', 'kind', 'title', 'body', 'link', 'starts', 'ends', 'below']); // 서명된 글의 키와 그 순서
export const LINK_PREFIX = 'https://iris-workspace.com/';
export const MAX_TITLE = 40;
export const MAX_BODY = 300;
const MAX_LINK = 200, MAX_TEXT = 4000, MAX_SIG = 400, MAX_ANSWER = 64 * 1024, MAX_STORED = 20, MAX_DISMISSED = 200;
const VERSION_RE = /^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,5}$/; // 허브의 거르기와 같은 모양
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const NOTICE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;

/** 확인 폴더. 시험 데몬(IRIS_FACE_STATE 가 정해짐)은 그 상태 폴더 아래 — 진짜 영혼의 자리를 건드리지 않는다. */
export function checkinDir(env = process.env) {
  if (env.IRIS_FACE_STATE) return path.join(env.IRIS_FACE_STATE, 'checkin');
  return path.join(soulRoot(), '_agent', 'checkin');
}

/** 서울 날짜(YYYY-MM-DD) — 허브가 "받은 날"을 적는 기준과 같다. */
export const seoulDay = (ms) => new Date(Number(ms) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

const isVersion = (s) => typeof s === 'string' && VERSION_RE.test(s);
/** 판 비교(a > b 면 양수). 둘 다 숫자.숫자.숫자 모양일 때만 부른다. */
const cmpVersion = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
/** 달력에 있는 날짜인가(2026-02-30 같은 것을 거른다). */
const realDay = (s) => { if (typeof s !== 'string' || !DATE_RE.test(s)) return false; const t = Date.parse(`${s}T00:00:00Z`); return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s; };
/** 링크: 비었거나 홈페이지 주소일 때만 둔다. 다른 주소면 공지는 두되 링크만 비운다. */
function safeLink(link) {
  if (link === '' || link.length > MAX_LINK || /\s/.test(link) || !link.startsWith(LINK_PREFIX)) return '';
  try { const u = new URL(link); if (u.protocol !== 'https:' || u.hostname !== 'iris-workspace.com' || u.username || u.password || u.port) return ''; } catch { return ''; }
  return link;
}

/**
 * 서명된 글(JSON 한 줄) → 공지. 약속한 모양이 아니면 null. 서명 확인은 부르는 쪽이 먼저 한다.
 * 글은 글자 그대로 돌려준다 — 여기서도 화면에서도 HTML 로 해석하지 않는다.
 */
export function parseNotice(text) {
  let o; try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const keys = Object.keys(o);
  if (keys.length !== NOTICE_KEYS.length || keys.some((k, i) => k !== NOTICE_KEYS[i])) return null;
  if (NOTICE_KEYS.some((k) => typeof o[k] !== 'string')) return null;
  if (!NOTICE_ID_RE.test(o.id)) return null;
  if (o.kind !== 'info' && o.kind !== 'important') return null;
  if (!o.title.trim() || o.title.length > MAX_TITLE) return null;
  if (o.body.length > MAX_BODY) return null;
  if (!realDay(o.starts) || !realDay(o.ends) || o.ends < o.starts) return null;
  if (o.below !== '' && !VERSION_RE.test(o.below)) return null;
  return { id: o.id, kind: o.kind, title: o.title, body: o.body, link: safeLink(o.link), starts: o.starts, ends: o.ends, below: o.below };
}

const errKind = (e) => (e?.name === 'AbortError' ? 'timeout' : String(e?.code || e?.cause?.code || e?.name || 'error')).slice(0, 40);

export class Checkin {
  /**
   * 가짜를 넣어 시험할 수 있게 바깥에 닿는 것은 전부 인자로 받는다.
   * @param {object} o
   * @param {string} [o.dir]        확인 폴더(기본 = checkinDir())
   * @param {string|null} [o.hubUrl] 허브 주소를 따로 정해 준 것(IRIS_FACE_HUB_URL). 없으면 진짜 허브 — 단 시험 데몬(port ≠ 3458)은 정해 주지 않으면 보내지 않는다
   * @param {string} [o.anonKey]
   * @param {Function} [o.fetch]
   * @param {() => number|Date} [o.now]
   * @param {string|(() => string)} [o.mode] 'package' = 설치본. 그 밖(개발 폴더)은 보내지 않는다
   * @param {number} [o.port]
   * @param {() => boolean} [o.isEnabled]   「하루 한 번 새 판 확인」 스위치(이 확인의 스위치이기도 하다)
   * @param {(on: boolean) => void} [o.setEnabled]
   * @param {() => { face: string|null, pkg: string|null }} [o.versions]
   * @param {(m: string) => void} [o.log]
   * @param {(o: object) => void} [o.broadcast]
   * @param {Array} [o.keys]        공지 서명 공개 열쇠
   * @param {number} [o.firstMs] @param {number} [o.everyMs] @param {number} [o.timeoutMs]
   * @param {object} [o.timers]     setTimeout · setInterval(· clearTimeout · clearInterval)을 가진 것 — 검사가 가짜 타이머를 넣는다
   */
  constructor({ dir = null, hubUrl = null, anonKey = HUB.anonKey, fetch: fetchImpl = null, now = () => Date.now(), mode = 'dev', port = REAL_PORT,
    isEnabled = () => true, setEnabled = () => {}, versions = () => ({ face: null, pkg: null }), log = () => {}, broadcast = () => {},
    keys = OFFICIAL_PUBLIC_KEYS, firstMs = FIRST_MS, everyMs = EVERY_MS, timeoutMs = TIMEOUT_MS, timers = globalThis } = {}) {
    this.dir = dir || checkinDir();
    this.hubGiven = !!hubUrl; this.hubUrl = String(hubUrl || HUB.url).replace(/\/+$/, ''); this.anonKey = anonKey;
    this.fetchImpl = fetchImpl || ((...a) => globalThis.fetch(...a));
    this.now = now; this.modeOf = typeof mode === 'function' ? mode : () => mode; this.port = port;
    this.isEnabled = isEnabled; this.setEnabled = setEnabled; this.versions = versions;
    this.log = log; this.broadcast = broadcast; this.keys = keys;
    this.firstMs = firstMs; this.everyMs = everyMs; this.timeoutMs = timeoutMs; this.timers = timers;
    this.handles = []; this.running = null;
  }

  // ---- 작은 파일들(전부 작은 JSON — 임시 파일에 쓴 뒤 이름 바꾸기) ----
  #file(name) { return path.join(this.dir, name); }
  #read(name) { try { const o = JSON.parse(fs.readFileSync(this.#file(name), 'utf8')); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch { return null; } }
  #write(name, obj) {
    fs.mkdirSync(this.dir, { recursive: true });
    const file = this.#file(name), tmp = `${file}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8'); fs.renameSync(tmp, file); }
    catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; } // 임시 파일을 남기지 않는다
  }
  /** 있으면 지운다(폴더를 만들지 않는다). → 지웠는가 */
  #drop(name) { try { fs.unlinkSync(this.#file(name)); return true; } catch { return false; } }
  #ms() { try { return Number(this.now()); } catch { return Date.now(); } }
  /** 로그 한 줄. 설치 번호처럼 생긴 글자는 어떤 길로 들어와도 지운다. */
  #say(msg) { try { this.log(`checkin: ${String(msg).replace(UUID_ANY, '(번호)')}`); } catch {} }
  /** 붙어 있는 화면에 "바뀌었다"만 알린다 — 번호는 싣지 않는다(화면이 GET /api/checkin 으로 다시 읽는다). */
  #cast() { try { this.broadcast({ type: 'checkin', ...this.brief() }); } catch {} }

  // ---- 상태 ----
  #enabled() { try { return this.isEnabled() !== false; } catch { return false; } }
  /** 허브에 닿아도 되는 데몬인가 — 시험 데몬은 허브 주소를 따로 정해 주지 않으면 진짜 허브로 보내지 않는다(의견 보내기의 막이와 같은 꼴). */
  #hubAllowed() { return this.port === REAL_PORT || this.hubGiven; }
  /** 보내는 PC 인가(개발 폴더 · 시험 데몬이 아님). 스위치 · 알림과는 별개다. */
  sends() { return this.modeOf() === 'package' && this.#hubAllowed(); }
  /** 알렸는가 — 화면에서 답했거나(ack), 설치기가 설치 화면에서 알리고 표시를 남겼거나. 파일은 물을 때마다 읽는다. */
  told() { return this.#read('told.json')?.told === true; }
  /** 설치 번호(없으면 null). 화면의 「보낸 내용 보기」와 이 모듈의 보내기만 쓴다. */
  installId() { const id = this.#read('install.json')?.id; return typeof id === 'string' && UUID_RE.test(id) ? id : null; }
  /** 지금 보내지 않는 까닭: 'dev' 개발 폴더 · 'test' 시험 데몬 · 'off' 스위치 꺼짐 · 'untold' 아직 알리지 않음 · '' 보낸다 */
  why() {
    if (this.modeOf() !== 'package') return 'dev';
    if (!this.#hubAllowed()) return 'test';
    if (!this.#enabled()) return 'off';
    if (!this.told()) return 'untold';
    return '';
  }
  #rawVersions() { let v = null; try { v = this.versions(); } catch {} const s = (x) => (x == null || x === '' ? null : String(x)); return { face: s(v?.face), pkg: s(v?.pkg) }; }
  #sent() {
    const o = this.#read('sent.json') || {};
    const days = Array.isArray(o.days) ? o.days.filter((d) => typeof d === 'string' && DATE_RE.test(d)).slice(-MAX_DAYS) : [];
    return { days, lastAt: typeof o.lastAt === 'string' ? o.lastAt : null, face: typeof o.face === 'string' ? o.face : null, pkg: typeof o.pkg === 'string' ? o.pkg : null };
  }
  #box() {
    const o = this.#read('notices.json') || {};
    const items = Array.isArray(o.items) ? o.items.filter((x) => x && typeof x === 'object' && typeof x.id === 'string' && typeof x.text === 'string' && typeof x.sig === 'string') : [];
    const dismissed = Array.isArray(o.dismissed) ? o.dismissed.filter((x) => typeof x === 'string') : [];
    return { items, dismissed };
  }

  /** 화면에 주는 전부. installId 는 이 창구에만 실린다(「보낸 내용 보기」). */
  info() {
    const v = this.#rawVersions(), sent = this.#sent();
    return { enabled: this.#enabled(), told: this.told(), sends: this.sends(), why: this.why(), installId: this.installId(),
      face: v.face, pkg: v.pkg, lastAt: sent.lastAt, days: sent.days, notices: this.notices() };
  }
  /** hello · 방송에 싣는 요약 — 번호 없음. notices = 띠로 보일 공지 수 */
  brief() { return { told: this.told(), enabled: this.#enabled(), sends: this.sends(), why: this.why(), notices: this.notices().filter((n) => n.shown).length }; }

  // ---- 알림 · 스위치 ----
  /** 화면에서 사용자가 알림에 답했다. 이미 알린 표시(설치기의 것 포함)가 있으면 그대로 둔다. 다음 차례부터 보낸다. */
  ack() {
    if (!this.told()) { this.#write('told.json', { told: true, by: 'window' }); this.#say('told (window)'); }
    this.#cast();
    return this.info();
  }
  /** 이 PC 에서 설치 번호와 보낸 날 목록을 지운다(알림 표시 · 받은 공지는 둔다). */
  #forgetLocal() {
    const a = this.#drop('install.json'), b = this.#drop('sent.json');
    if (a || b) this.#say('install number and sent days removed from this PC');
    return a || b;
  }
  /** 스위치가 바뀌었다(update.mjs setEnabled 의 고리) — 어느 길로 꺼도 끄는 순간 번호 파일이 없어진다. 켤 때는 아무것도 만들지 않는다(다음에 보낼 때 새 번호). */
  onSwitch(on) { if (!on) this.#forgetLocal(); this.#cast(); }
  /**
   * 끄기. 스위치를 끄고 → 이 PC 의 번호 · 보낸 날을 지우고 → forget 이면 허브에 그 번호의 기록을 지워 달라고 한다.
   * 허브에 닿지 못해도 끄기는 끝난다. → { ok, enabled, forgot: 허브가 지웠다고 답함, hadNumber: 지울 번호가 있었는가 }
   */
  async off({ forget = false } = {}) {
    const id = this.installId(); // 지우기 전에 기억해 둔다(허브에 지워 달라고 할 때만 쓴다)
    try { this.setEnabled(false); } catch (e) { this.#say(`switch off failed (${errKind(e)})`); }
    this.#forgetLocal(); // 스위치의 고리가 이미 지웠어도 한 번 더 — 고리가 없는 짜임에서도 번호가 남지 않게
    let forgot = false;
    if (forget && id && this.#hubAllowed()) {
      try { const r = await this.#post('forget_install', { p_install: id }); forgot = r.ok && Number.isInteger(JSON.parse(r.text)); } catch { forgot = false; }
      this.#say(`forget on hub: ${forgot ? 'ok' : 'failed'}`);
    }
    this.#cast();
    return { ok: !this.#enabled(), enabled: this.#enabled(), forgot, hadNumber: !!id };
  }

  // ---- 보내기 ----
  /** 허브의 함수 하나를 부른다. 머리는 넷뿐 · 몸통은 받은 그대로. 제한 시간을 넘기면 던진다. */
  async #post(fn, body) {
    const ctl = new AbortController(); let t;
    const late = new Promise((_, rej) => { t = setTimeout(() => { try { ctl.abort(); } catch {} rej(Object.assign(new Error('timeout'), { name: 'AbortError' })); }, this.timeoutMs); });
    const go = (async () => {
      const r = await this.fetchImpl(`${this.hubUrl}/rest/v1/rpc/${fn}`, {
        method: 'POST', signal: ctl.signal, redirect: 'error', // 다른 주소로 넘겨 보내지 않는다
        headers: { apikey: this.anonKey, Authorization: `Bearer ${this.anonKey}`, 'Content-Type': 'application/json', 'User-Agent': 'iris-face' },
        body: JSON.stringify(body),
      });
      const text = await r.text();
      return { ok: !!r.ok, status: Number(r.status) || 0, text: typeof text === 'string' && text.length <= MAX_ANSWER ? text : '' };
    })();
    try { return await Promise.race([go, late]); } finally { clearTimeout(t); }
  }

  /**
   * 한 차례. 보낼 조건이 아니면 조용히 넘어간다. 어떤 경우에도 던지지 않는다(실패 = 로그 한 줄 · 다음 차례에 다시).
   * → { sent: boolean, why?: 'dev'|'test'|'off'|'untold'|'version'|'today'|'failed'|'changed'|'error', notices?: number }
   */
  run() {
    if (this.running) return this.running; // 겹친 차례는 하나로
    this.running = this.#run().catch((e) => { this.#say(`failed (${errKind(e)})`); return { sent: false, why: 'error' }; }).finally(() => { this.running = null; });
    return this.running;
  }
  async #run() {
    if (!this.#enabled()) this.#forgetLocal(); // 꺼진 동안에는 번호 파일이 없어야 한다(파일을 손으로 고쳐 껐을 때도)
    const w = this.why();
    if (w) return { sent: false, why: w };
    const v = this.#rawVersions();
    // 판은 숫자.숫자.숫자 모양이어야 한다 — 아니면 보내지 않는다(설치 패키지의 판은 모르면 null)
    if (!isVersion(v.face) || (v.pkg !== null && !isVersion(v.pkg))) { this.#say('skipped (version not in N.N.N form)'); return { sent: false, why: 'version' }; }
    const day = seoulDay(this.#ms());
    const before = this.#sent();
    if (before.days.includes(day)) return { sent: false, why: 'today' }; // 같은 서울 날짜에는 한 번만(IRIS 를 하루에 여러 번 켜도)
    let id = this.installId();
    if (!id) { id = crypto.randomUUID(); this.#write('install.json', { id }); }
    let r;
    try { r = await this.#post('check_in', { p_install: id, p_face: v.face, p_pkg: v.pkg }); }
    catch (e) { this.#say(`failed (${errKind(e)}) — will retry next time`); return { sent: false, why: 'failed' }; }
    let data = null;
    if (r.ok) { try { data = JSON.parse(r.text); } catch { data = null; } }
    if (!r.ok || !data || typeof data !== 'object' || data.ok !== true) { this.#say(`failed (${r.ok ? 'bad answer' : `HTTP ${r.status}`}) — will retry next time`); return { sent: false, why: 'failed' }; }
    // 답을 기다리는 사이에 꺼졌거나 번호가 지워졌으면 아무것도 적지 않는다(끈 뒤에 보낸 날이 다시 생기지 않게)
    if (this.why() || this.installId() !== id) return { sent: true, why: 'changed' };
    this.#write('sent.json', { days: [...before.days, day].slice(-MAX_DAYS), lastAt: new Date(this.#ms()).toISOString(), face: v.face, pkg: v.pkg });
    const n = this.#ingest(data.notices, day);
    this.#say(`sent face=${v.face} pkg=${v.pkg || '-'} stored=${data.stored === true} notices=${n}`);
    this.#cast();
    return { sent: true, notices: n };
  }

  // ---- 공지 ----
  /** 서명 확인 → 모양 확인 → 안의 id = 바깥 id. 하나라도 어긋나면 null(버림). */
  #accept(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const { id, text, sig } = raw;
    if (typeof id !== 'string' || typeof text !== 'string' || typeof sig !== 'string') return null;
    if (!sig.trim() || sig.length > MAX_SIG || text.length > MAX_TEXT) return null;
    let v; try { v = verifyManifest(text, sig, this.keys); } catch { return null; }
    if (!v?.ok || v.revoked) return null; // 서명 없음 · 다른 열쇠 · 글이 달라짐 · 폐기된 열쇠
    const n = parseNotice(text);
    return n && n.id === id ? n : null;
  }
  /** 받은 공지를 적는다(처음 받은 날을 함께). 끝난 것 · 서명이 더는 맞지 않는 것은 치운다. → 이번에 받아들인 수 */
  #ingest(list, day) {
    const box = this.#box(), was = JSON.stringify(box);
    let got = 0;
    for (const raw of (Array.isArray(list) ? list : []).slice(0, MAX_NOTICES)) {
      const n = this.#accept(raw);
      if (!n || n.ends < day) continue;
      got++;
      const i = box.items.findIndex((x) => x.id === n.id);
      if (i >= 0) box.items[i] = { id: n.id, text: raw.text, sig: raw.sig, firstDay: box.items[i].firstDay }; // 같은 번호 = 글만 나중 것으로, 처음 받은 날은 그대로
      else box.items.push({ id: n.id, text: raw.text, sig: raw.sig, firstDay: day });
    }
    box.items = box.items.filter((x) => { const n = this.#accept(x); return !!n && n.ends >= day; }).slice(-MAX_STORED);
    box.dismissed = box.dismissed.slice(-MAX_DISMISSED);
    if (JSON.stringify(box) !== was) this.#write('notices.json', box);
    return got;
  }
  /**
   * 화면에 줄 공지 = 서명과 거르기를 통과했고 오늘(서울 날짜)이 기간 안이며 below 에 해당하는 것.
   * shown(띠로 보일지): 닫은 것은 거짓 · info 는 처음 받은 날 하루만 · important 는 닫을 때까지.
   */
  notices() {
    const day = seoulDay(this.#ms()), face = this.#rawVersions().face;
    const box = this.#box(), gone = new Set(box.dismissed), out = [];
    for (const it of box.items) {
      const n = this.#accept(it);
      if (!n || day < n.starts || day > n.ends) continue;
      if (n.below && !(isVersion(face) && cmpVersion(face, n.below) < 0)) continue; // 판이 올라가 더는 해당하지 않으면 뺀다(판을 모르면 해당 없음)
      const first = typeof it.firstDay === 'string' && DATE_RE.test(it.firstDay) && it.firstDay > n.starts ? it.firstDay : n.starts; // 시작 전에 미리 받은 공지는 시작하는 날을 첫날로
      out.push({ id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, starts: n.starts, ends: n.ends,
        shown: !gone.has(n.id) && (n.kind === 'important' || day === first) });
    }
    return out.sort((a, b) => (b.kind === 'important') - (a.kind === 'important')); // 중요 먼저(같은 종류는 받은 차례)
  }
  /** 공지 닫기 — "봤다"는 이 PC 에만 적는다(허브로 보내지 않는다). 받은 적 없는 번호는 적지 않는다. */
  dismiss(id) {
    const key = String(id ?? '');
    const box = this.#box();
    if (!box.items.some((x) => x.id === key)) return { ok: false, why: 'unknown' };
    if (!box.dismissed.includes(key)) { box.dismissed = [...box.dismissed, key].slice(-MAX_DISMISSED); this.#write('notices.json', box); }
    this.#cast();
    return { ok: true };
  }

  // ---- 설치 화면에서 고른 것 ----
  /**
   * 설치기가 놓은 표시(told.json)에 "끄고 설치함"(enabled: false)이 적혀 있으면 그 뜻을 **한 번** 따른다:
   * 스위치를 끄고(끄는 길이 설치 번호 · 보낸 날 파일도 지운다) 표시에 applied: true 를 덧붙인다.
   * 한 번만인 까닭 = 나중에 사용자가 설정에서 다시 켠 것을 다음에 켤 때 되돌리지 않게. enabled 가 없거나 참이면 스위치를 건드리지 않는다.
   * 끄지 못했으면 applied 를 적지 않는다(다음에 켤 때 다시 해 본다). 던지지 않는다. → 이번에 껐는가
   */
  applyInstallerChoice() {
    const t = this.#read('told.json');
    if (!t || t.enabled !== false || t.applied === true) return false;
    try { this.setEnabled(false); } catch (e) { this.#say(`installer choice: switch off failed (${errKind(e)})`); return false; }
    if (this.#enabled()) { this.#say('installer choice: switch still on — will retry next start'); return false; }
    this.#forgetLocal(); // 스위치의 고리가 이미 지웠어도 한 번 더(고리가 없는 짜임에서도 번호가 남지 않게)
    try { this.#write('told.json', { ...t, applied: true }); } catch (e) { this.#say(`installer choice: could not record (${errKind(e)})`); }
    this.#say('installer choice applied (off)');
    return true;
  }

  // ---- 때 ----
  /** 켜지고 firstMs(5분) 뒤 한 번 + everyMs(24시간)마다. 타이머는 데몬이 끝나는 것을 붙잡지 않는다(unref). */
  start() {
    if (this.handles.length) return false;
    try { this.applyInstallerChoice(); } catch {} // 설치 화면에서 끄고 설치했으면 처음 켜질 때 한 번 끈다
    if (!this.#enabled()) this.#forgetLocal(); // 꺼진 채 켜졌으면 번호 파일이 남아 있지 않게
    const tick = () => { this.run(); }; // run 은 던지지 않는다
    const t1 = this.timers.setTimeout(tick, this.firstMs), t2 = this.timers.setInterval(tick, this.everyMs);
    for (const t of [t1, t2]) { try { if (t && typeof t.unref === 'function') t.unref(); } catch {} }
    this.handles = [t1, t2];
    return true;
  }
  stop() {
    const [t1, t2] = this.handles; this.handles = [];
    try { this.timers.clearTimeout?.(t1); } catch {} try { this.timers.clearInterval?.(t2); } catch {}
  }
}
