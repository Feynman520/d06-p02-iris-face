// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 자동 계정 전환(2026-12-15 사용자 요청): 쓰던 계정의 한도가 차면, 사용자가 대시보드의 화살표 단추를 누르는 대신
// IRIS Gate 가 같은 전환 기능(switchAccount)을 부르고, 한도 때문에 멈춘 대화에 정해진 문장을 보내 이어 가게 한다.
//   - 열쇠 파일(안티그래비티 잠금과 같은 파일)에 "gateAutoSwitch": "open" 이 있는 PC 에서만 열린다. 없으면 이 파일의 부품은 시작하지 않는다.
//     열쇠 파일의 이름은 판정 모듈(agents/antigravity.lock.mjs) 한 곳만 안다 — 여기에 그 이름을 적지 않는다(verify:agy-lock 이 본다).
//   - 설정 → 계정의 스위치(값 = Gate 폴더의 gate-auto.json, 처음 값 꺼짐)가 꺼져 있으면 전환 호출 0번 · 보내는 글 0개다.
//   - 한도를 알아채는 방법은 새로 만들지 않는다. official-runtime.mjs 의 failed() 와 Gate 의 잠금을 그대로 따른다.
//   - 수동 전환의 동작은 바꾸지 않는다. 이 부품이 자기 전환을 부르는 동안에만 그 서비스의 "작업 중" 판정을 바꾼다.
//   - 로그에는 서비스 이름 · 단계 · 결과 종류 · 개수만 적는다(계정 주소 · 대화 내용 없음).
// 떼어 내는 방법: 기존 파일에서 gate-auto 표시가 달린 줄을 지우고 이 파일 · app/gate-auto.js · scripts/check-gate-auto.mjs 를 지운다.
// 설계 = D09 「아이리스 게이트-자동 계정 전환 설계 … 2026-12-15」.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { gateError } from './official-gate.mjs';
import { KEY_FILE_NAME } from './agents/antigravity.lock.mjs';

export const KEY_FILE = KEY_FILE_NAME;        // 안티그래비티 잠금과 같은 열쇠 파일(이 기능의 판정은 아래 autoKeyOpen 이 따로 한다)
export const SWITCH_FILE = 'gate-auto.json';  // 스위치 값(계정 선택 파일과 같은 폴더)
export const RESUME_TEXT = '사용 한도 때문에 계정이 바뀌었습니다. 방금 하던 작업이 어디까지 끝났는지 먼저 확인하고, 끝나지 않은 부분부터 이어서 진행해 주세요. 이미 끝난 일은 다시 하지 마세요.';
export const HOUR_CAP = 3;                    // 서비스마다 한 시간에 자동 전환하는 횟수의 상한
export const WAIT_NOTICE_MS = 180_000;        // 작업이 멎기를 이만큼 기다리면 한 번 알린다
const HOUR = 3_600_000;
const FIRST_MS = 1500;        // 잠금을 알아챈 뒤 첫 확인까지(같은 한도 도달을 알리는 다른 대화를 함께 적으려고)
const WAIT_MS = 5000;         // 작업이 멎었는지 다시 보는 간격
const POLL_MAX_MS = 45_000;   // 다른 계정의 남은 양을 새로 확인할 때 기다리는 최대 시간
const NOTICE_MAX = 20;
const TITLES = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };

/** 열쇠 파일의 글이 이 기능을 여는가. 정확히 "gateAutoSwitch": "open" 일 때만 참이다. */
export function autoKeyOpen(text) {
  try {
    let s = String(text ?? '');
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    const j = JSON.parse(s);
    return !!j && typeof j === 'object' && !Array.isArray(j) && j.gateAutoSwitch === 'open';
  } catch { return false; }
}
function readKey(dir) {
  try { return autoKeyOpen(fs.readFileSync(path.join(dir, KEY_FILE), 'utf8')); } catch { return false; }
}
function readSwitch(file) {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return j?.version === 1 && j.enabled === true; } catch { return false; }
}

// 남은 양이 0 이고 다시 차는 시각이 아직 오지 않았는가(주간 또는 5시간)
const emptyNow = (u, now) => !!u && [['d7', 'reset7'], ['h5', 'reset5']].some(([w, r]) => u[w] === 0 && (!u[r] || u[r] > now));
/**
 * 다음 계정을 고른다. view = gate.view()[서비스] 한 칸, tried = 이번에 이미 시도한 계정 번호.
 * 빼는 것: 쓰던 계정 · 전환할 수 없는 계정(로그인 필요) · 남은 양이 0 이고 리셋 전인 계정 · 이미 시도한 계정.
 * 순서: 주간 한도가 다시 차는 시각이 가까운 순서 → 같으면 남은 주간 한도가 많은 순서 → 시각이나 남은 양을 모르는 계정은 이름순으로 그 뒤.
 * held = 예전에 한도가 찬 채로 떠난 계정. 같은 순서로 세우되 다른 후보를 다 써 본 뒤에 시도한다(두 계정 사이를 오가느라 남은 계정을 못 쓰는 일을 막는다).
 */
export function pickNext(view, tried = new Set(), now = Date.now(), held = new Set()) {
  const rows = (view?.accounts || []).filter(a => a.id !== view.selected && a.quota?.switchable === true
    && !tried.has(a.id) && !emptyNow(a.quota.usage, now));
  const known = a => { const u = a.quota.usage; return !!u && typeof u.reset7 === 'number' && u.reset7 > now && typeof u.d7 === 'number'; };
  const minute = a => Math.round(a.quota.usage.reset7 / 60_000);
  const order = list => [
    ...list.filter(known).sort((a, b) => minute(a) - minute(b) || b.quota.usage.d7 - a.quota.usage.d7 || String(a.email).localeCompare(String(b.email))),
    ...list.filter(a => !known(a)).sort((a, b) => String(a.email).localeCompare(String(b.email))),
  ];
  return [...order(rows.filter(a => !held.has(a.id))), ...order(rows.filter(a => held.has(a.id)))][0]?.id || null;
}

const closed = () => ({
  available: false, enabled: () => false, limit: () => false, flush: async () => {},
  action(body) {
    if (body && body.enabled !== undefined) throw gateError('unknown');
    return { available: false, enabled: false, notices: [] };
  },
});

/**
 * 부품을 만든다. unlocked 를 주지 않으면 dir 의 열쇠 파일을 한 번 읽는다(켜질 때 한 번 — 도는 중에 파일이 바뀌어도 따라가지 않는다).
 * 닫혀 있으면 아무것도 감싸지 않고 아무 일도 하지 않는 껍데기를 돌려준다.
 */
export function makeGateAuto({ gate, sessions, sm, broadcast = () => {}, helpers = new Map(), busy = () => false, dir, unlocked,
  now = () => Date.now(), timers = { setTimeout, clearTimeout }, log } = {}) {
  const open = unlocked === undefined ? readKey(dir) : unlocked === true;
  if (!open) return closed();
  return new GateAuto({ gate, sessions, sm, broadcast, helpers, outerBusy: busy, dir, now, timers,
    log: log || (m => { try { sm?.hooks?.onLog?.(m); } catch {} }) });
}

const mark = s => ({ revision: s.data?.revision || null, limited: s.data?.limited === true });

class GateAuto {
  constructor(o) {
    Object.assign(this, o);
    this.available = true;
    this.file = path.join(this.dir, SWITCH_FILE);
    this.on = readSwitch(this.file);
    this.pending = new Map();   // 서비스 → 지금 처리하는 한도 도달 하나
    this.finished = new Map();  // 서비스 → 후보 없음 · 상한으로 끝낸 선택 번호(같은 한도 도달을 되풀이해 알리지 않게)
    this.stamps = new Map();    // 서비스 → 자동 전환한 시각들
    this.notices = [];
    this.active = new Set();    // 돌고 있는 처리(검사가 끝나기를 기다릴 때 쓴다)
    this.own = new Set();       // 지금 이 부품이 전환 기능을 부르고 있는 서비스들(두 서비스가 한꺼번에 한도에 닿을 수 있다)
    this.seen = new Map();
    for (const [agent, s] of this.gate.slots) this.seen.set(agent, mark(s));
    // 연결 자리 둘은 이 파일 안에서 감싼다 — Gate 의 파일은 고치지 않는다.
    const baseBusy = this.gate.busy, baseChanged = this.gate.changed;
    this.gate.busy = a => (this.own.has(a) ? this.busyFor(a) : baseBusy(a));  // 수동 전환은 언제나 baseBusy 로 간다
    this.gate.changed = () => { baseChanged(); try { this.watch(); } catch {} };
    this.log(`gate auto: ready (switch ${this.on ? 'on' : 'off'})`);
  }
  enabled() { return this.on; }
  state() { return { available: true, enabled: this.on, notices: this.notices.slice() }; }

  /** 스위치 창구. 화면에서 누른 호출만 여기까지 온다(server.mjs 의 /api/gate 문턱). */
  action(body, { desktop = false } = {}) {
    if (body && body.enabled !== undefined) {
      if (desktop || typeof body.enabled !== 'boolean' || body.consent !== true) throw gateError('changed');
      this.setEnabled(body.enabled);
    }
    return this.state();
  }
  setEnabled(value) {
    const tmp = this.file + '.' + randomUUID() + '.tmp';
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, enabled: value }) + '\n', { encoding: 'utf8', flag: 'wx' });
      fs.renameSync(tmp, this.file);
    } catch { try { fs.unlinkSync(tmp); } catch {} throw gateError('save'); }
    this.on = value;
    if (!value) for (const agent of [...this.pending.keys()]) this.drop(agent, 'switch off');
    this.log(`gate auto: switch ${value ? 'on' : 'off'}`);
    try { this.broadcast({ type: 'gate' }); } catch {}
  }

  /**
   * 한도 도달 하나를 맡는다. 맡으면 참(그러면 한도 알림 창을 띄우지 않는다).
   * id = 그 한도를 알린 대화(없으면 null), ticket = 그 대화가 확인받은 선택 번호.
   */
  limit(agent, id = null, ticket) {
    if (!this.on) return false;
    const s = this.gate.slots.get(agent);
    if (!s?.data || s.state === 'locked' || !s.data.limited || !s.data.selected) return false;
    if (this.gate.single(agent) || this.gate.awaitingConsent(s)) return false;
    let p = this.pending.get(agent);
    if (!p) {
      if (ticket !== undefined && ticket !== s.data.revision) return false;      // 지난 선택의 대화가 늦게 알린 것
      if (this.finished.get(agent) === s.data.revision) return true;              // 이미 끝내고 알린 한도 도달
      p = { agent, ids: new Set(), since: this.now(), origin: s.data.revision, revision: s.data.revision,
        tried: new Set([s.data.selected]),   // 방금 한도에 닿은 계정으로는 이번에 되돌아가지 않는다
        waitSaid: false, polled: false, running: false, cancelled: false, transient: 0, timer: null };
      this.pending.set(agent, p);
      this.log(`gate auto: ${agent} limit noticed`);
      this.schedule(p, FIRST_MS);
    } else if (ticket !== undefined && ticket !== p.origin) return false;
    if (id) p.ids.add(id);
    return true;
  }

  /** Gate 의 상태가 바뀔 때마다: 대화가 알리지 않은 새 잠금을 알아채고, 사용자가 직접 바꾸거나 잠금을 풀면 그만둔다. */
  watch() {
    for (const [agent, s] of this.gate.slots) {
      const was = this.seen.get(agent) || mark(s), is = mark(s);
      this.seen.set(agent, is);
      if (this.own.has(agent)) continue;                      // 이 부품이 부른 전환의 변화
      if (!is.limited) this.finished.delete(agent);
      const p = this.pending.get(agent);
      if (p) {
        if (is.revision !== p.revision) p.cancelled = true;   // 사용자가 직접 계정을 바꿨다
        if (!p.running && (p.cancelled || !is.limited)) this.drop(agent, 'changed by user');
        continue;
      }
      if (is.limited && !was.limited && is.revision === was.revision) this.limit(agent, null);
    }
  }

  /** 자동 전환에서의 "작업 중" 판정. 한도를 알린 대화는 프로그램이 돌고 있을 때만 막는다(확인 필요 상태만으로는 막지 않는다). */
  busyFor(agent) {
    const ids = this.pending.get(agent)?.ids || new Set();
    if (this.helpers.get(agent)) return true;
    if (this.outerBusy(agent)) return true;                    // 배경 명령 · 보조 작업(한도를 알린 대화의 것도 막는다)
    if ([...(this.sessions?.preparing?.values?.() || [])].includes(agent)) return true;
    return this.sm.list().some(r => {
      if (r.agent !== agent || !this.sm.live.has(r.id)) return false;
      const st = this.sm.live.get(r.id);
      if (ids.has(r.id)) return r.status === 'busy' || !!st?.pendingPrompt || !!st?.sending;
      return r.status !== 'idle' || !!st?.pendingPrompt || !!st?.sending || this.sm.hooks?.turnOpen?.(r.id) === true;
    });
  }

  schedule(p, ms) {
    if (p.timer) this.timers.clearTimeout(p.timer);
    p.timer = this.timers.setTimeout(() => { p.timer = null; this.tick(p.agent); }, ms);
    p.timer?.unref?.();
  }
  drop(agent, why) {
    const p = this.pending.get(agent); if (!p) return;
    if (p.timer) this.timers.clearTimeout(p.timer);
    p.cancelled = true;
    this.pending.delete(agent);
    this.log(`gate auto: ${agent} stopped (${why})`);
  }
  end(p, why) {
    if (this.pending.get(p.agent) === p) {
      if (p.timer) this.timers.clearTimeout(p.timer);
      this.pending.delete(p.agent);
    }
    if (why !== 'switched') this.log(`gate auto: ${p.agent} stopped (${why})`);
    return 'done';
  }
  tick(agent) {
    const p = this.pending.get(agent);
    if (!p || p.running) return;
    p.running = true;
    const work = this.run(p).then(next => {
      p.running = false;
      if (next === 'wait' && this.pending.get(agent) === p) {
        if (p.cancelled) this.drop(agent, 'changed by user'); else this.schedule(p, WAIT_MS);
      }
    }, () => { p.running = false; this.end(p, 'error'); }).finally(() => this.active.delete(work));
    this.active.add(work);
  }
  /** 돌고 있는 처리가 끝나기를 기다린다(검사용). */
  async flush() { while (this.active.size) await Promise.allSettled([...this.active]); }

  count(agent) {
    const t = this.now(), list = (this.stamps.get(agent) || []).filter(x => t - x < HOUR);
    this.stamps.set(agent, list);
    return list.length;
  }
  async within(promise, ms) {
    let timer;
    const limit = new Promise(resolve => { timer = this.timers.setTimeout(resolve, ms); timer?.unref?.(); });
    try { await Promise.race([Promise.resolve(promise).catch(() => {}), limit]); }
    finally { this.timers.clearTimeout(timer); }
  }

  async run(p) {
    const agent = p.agent, s = this.gate.slots.get(agent);
    const stale = () => p.cancelled || this.pending.get(agent) !== p || !this.on || !s.data || s.data.revision !== p.revision || !s.data.limited;
    const waiting = () => {
      if (!p.waitSaid && this.now() - p.since >= WAIT_NOTICE_MS) { p.waitSaid = true; this.notify(agent, 'waiting'); }
      return 'wait';
    };
    if (stale()) return this.end(p, 'changed by user');
    if (s.job || s.linking) return waiting();
    if (this.busyFor(agent)) return waiting();
    if (!p.polled) {
      // 다른 계정의 남은 양을 한 번 새로 확인한다(대시보드의 「전체 한도 조회」와 같은 조회)
      p.polled = true;
      await this.within(this.gate.pollProfiles(s, { force: true }), POLL_MAX_MS);
      if (stale()) return this.end(p, 'changed by user');
      if (s.job || s.linking || this.busyFor(agent)) return waiting();
    }
    let to = null;
    for (;;) {
      if (this.count(agent) >= HOUR_CAP) { this.finished.set(agent, s.data.revision); this.notify(agent, 'cap'); return this.end(p, 'hour cap'); }
      const held = new Set(s.data.accounts.filter(a => Array.isArray(a.hold)).map(a => a.id));
      const id = pickNext(this.gate.view()[agent], p.tried, this.now(), held);
      if (!id) { this.finished.set(agent, s.data.revision); this.notify(agent, 'none'); return this.end(p, 'no candidate'); }
      p.tried.add(id);
      try {
        this.own.add(agent);
        await this.gate.switchAccount(agent, id, { from: s.data.selected });
      } catch (e) {
        this.own.delete(agent);
        const why = e?.gateReason;
        if (s.data.revision !== p.revision) return this.end(p, 'changed by user');
        if (why === 'busy' || why === 'pending') { p.tried.delete(id); return waiting(); }
        if (why === 'changed' && ++p.transient <= 3) { p.tried.delete(id); return 'wait'; }
        this.log(`gate auto: ${agent} candidate skipped (${why || 'error'})`);
        continue;
      } finally { this.own.delete(agent); }
      this.stamps.set(agent, [...(this.stamps.get(agent) || []), this.now()]);
      p.revision = s.data.revision;
      this.seen.set(agent, mark(s));
      if (s.data.limited) {
        // 예전에 한도가 찬 채로 떠난 계정이다. 「한도 회복 후 계속하기」 단추와 같은 확인을 대신 부른다.
        // 단추보다 엄격하게: 남은 양을 실제로 읽었고 0 이 아닐 때만 푼다(읽지 못했으면 회복을 확인하지 못한 것으로 본다).
        let recovered = false;
        try {
          await this.gate.refresh(agent, { usage: true });
          const u = s.usage;
          if (u && (u.d7 != null || u.h5 != null) && u.d7 !== 0 && u.h5 !== 0) { this.gate.retry(agent, p.revision); recovered = !s.data.limited; }
        } catch {}
        if (p.cancelled || s.data.revision !== p.revision) return this.end(p, 'changed by user');
        if (!recovered) { this.log(`gate auto: ${agent} switched but still limited`); continue; }
      }
      to = id;
      break;
    }
    const email = s.data.accounts.find(a => a.id === to)?.email || '';
    const ids = [...p.ids];
    let sent = 0;
    for (const id of ids) {
      const result = await this.resume(agent, id);
      if (result === 'sent') sent++;
      this.log(`gate auto: ${agent} resume ${result}`);
    }
    this.notify(agent, 'switched', { email, total: ids.length, sent });
    return this.end(p, 'switched');
  }

  /** 멈춘 대화 하나를 새 계정으로 다시 열고 정해진 문장을 보낸다. 원래 요청은 다시 보내지 않는다. */
  async resume(agent, id) {
    const rec = this.sm.get(id), st = this.sm.live.get(id);
    if (!rec || !st || st.dropping || rec.agent !== agent) return 'gone';
    let ticket;
    try { ticket = await this.sessions.prepare(agent, rec); }
    catch (e) { return e?.code === 'GATE_COPY' ? 'needs copy' : 'not ready'; }   // 예전 연결의 코덱스 대화는 사용자에게 남긴다
    let current; try { current = this.gate.ticket(agent); } catch { return 'not ready'; }
    if (this.sm.get(id) !== rec || this.sm.live.get(id) !== st || st.dropping || current !== ticket) return 'changed';
    if (st.gateTicket === ticket) return 'already';            // 그사이 사용자가 직접 이어 갔다
    if (rec.status === 'busy' || st.pendingPrompt || st.sending) return 'busy';
    if (!rec.sessionId) return 'no id';
    try { this.sm.switchTo(id, { prompt: RESUME_TEXT }); } catch { return 'failed'; }
    return 'sent';
  }

  notify(agent, kind, { email = '', total = 0, sent = 0 } = {}) {
    const T = TITLES[agent] || agent;
    const text = kind === 'switched'
      ? (total === 0 ? `${T}: 한도에 도달해 ${email} 계정으로 자동 전환했습니다. 이어 갈 대화는 없습니다.`
        : sent === total ? `${T}: 한도에 도달해 ${email} 계정으로 자동 전환했습니다. 멈춘 대화 ${total}개를 이어 갑니다.`
          : sent === 0 ? `${T}: ${email} 계정으로 자동 전환했습니다. 멈춘 대화 ${total}개는 이어 가지 못했습니다. 직접 확인해 주세요.`
            : `${T}: ${email} 계정으로 자동 전환했습니다. 멈춘 대화 ${total}개 가운데 ${sent}개를 이어 갑니다.`)
      : kind === 'waiting' ? `${T}: 한도에 도달했습니다. 진행 중인 작업이 끝나면 자동으로 전환합니다.`
        : kind === 'none' ? `${T}: 한도에 도달했지만 바꿀 수 있는 계정이 없습니다. 대시보드를 확인해 주세요.`
          : `${T}: 한 시간에 ${HOUR_CAP}번 자동 전환해 멈췄습니다. 대시보드를 확인해 주세요.`;
    const last = this.notices[this.notices.length - 1];
    this.notices.push({ at: Math.max(this.now(), (last?.at || 0) + 1), agent, kind, text });
    while (this.notices.length > NOTICE_MAX) this.notices.shift();
    this.log(`gate auto: ${agent} ${kind}${kind === 'switched' ? ` resumed=${sent}/${total}` : ''}`);
    try { this.broadcast({ type: 'gate' }); } catch {}
  }
}
