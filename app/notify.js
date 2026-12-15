// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
/* 작업 완료 알림(2026-09-11): 작업목록의 어떤 세션이 '작업 중'에서 '대기·확인 필요·종료'로 바뀌면 알린다.
   - 2026-11-22(플래너): 알림은 창 오른쪽 아래 네모 대신 육각 단추의 말풍선으로 말한다(app/planner.js). 아래 규칙은 그대로다(verify:notify).
   - 근거는 데몬의 status 방송에 실린 done 표시(요청을 실제로 받은 뒤의 busy→끝 전환에만 true — 세션 시작 직후 첫 프롬프트는 제외).
   - 지금 보고 있는 세션이고 창이 앞에 있으면 띄우지 않는다(화면에서 이미 끝난 것이 보이므로).
   - 창이 뒤에 있거나 숨어 있으면 윈도 OS 알림(화면 오른쪽 아래)도 함께(설정으로 끔). 누르면 창을 앞으로 가져와 그 세션을 연다.
   - 설정(⚙ → 알림 · 플래너): notifyDone(전체 켬/끔) · notifyOs(OS 알림). 알림은 초점을 뺏지 않는다(pointerdown preventDefault + tabindex -1).
   - 보조 작업 보류(v2.40, 2026-09-11): done이 왔는데 그 세션에 실행 중인 보조(서브에이전트)가 있으면 알림을 보류한다. 보조가 끝나 메인이 다시 '작업 중'이 되면
     보류를 지우고(진짜 끝날 때 원래 방식으로 알림), 마지막 보조가 끝나고 3초가 지나도 메인이 안 깨어나면 보류했던 알림을 '보조 N개 포함'을 붙여 띄운다.
     보조 자체의 완료 알림은 만들지 않는다(2026-09-11 사용자 결정).
   사용: Notify.init({ onPick, current, enabled, osEnabled }) · Notify.onStatus(msg, session, subsRunning) · Notify.onSubs(id, running, total, session) · Notify.push({...}) */
window.Notify = (() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const STATUS_KO = { idle: '작업이 끝났습니다', attention: '확인이 필요합니다', exited: '세션이 종료됐습니다', dead: '세션이 종료됐습니다' };
  const AGENT_KO = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };
  const MAX = 4, TTL = 8000;
  let opts = { onPick: () => {}, current: () => null, enabled: () => true, osEnabled: () => true };
  const busyAt = new Map(); // 세션별 '작업 중' 시작 시각(걸린 시간 표시용)
  const pending = new Map(); // 세션별 보류한 완료 알림 { m, s, started, timer } — 보조가 아직 실행 중일 때
  const SUBS_GRACE_MS = 3000; // 마지막 보조가 끝난 뒤 메인이 깨어나길 기다리는 시간
  // 세션별 떠 있는 「확인을 기다려요」 말풍선(2026-11-23): 이 말풍선은 누를 때까지 남으므로, 그 세션의 확인이 끝나면(상태가 바뀌면) 스스로 거둔다
  const asking = new Map();
  function dropAsking(id) { const h = asking.get(id); if (!h) return; asking.delete(id); try { if (typeof h.close === 'function') h.close(); } catch { /* 이미 닫힘 */ } }

  function box() {
    let el = $('#toasts');
    if (!el) { el = document.createElement('div'); el.id = 'toasts'; el.className = 'toasts'; el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
    return el;
  }
  const fmtDur = (ms) => { if (!ms || ms < 1000) return ''; const s = Math.round(ms / 1000); if (s < 60) return `${s}초`; const m = Math.floor(s / 60); return m < 60 ? `${m}분 ${s % 60}초` : `${Math.floor(m / 60)}시간 ${m % 60}분`; };
  const shortPath = (p) => String(p || '').split(/[\\/]/).filter(Boolean).slice(-1)[0] || p || '';

  // 그리는 곳(2026-11-22, 플래너 설계 조각 ⑦): 알림은 육각 단추의 말풍선으로 말한다(app/planner.js Planner.say).
  // "언제 알리는가"의 규칙은 이 파일에 그대로 있고 바뀌지 않았다(verify:notify). 같은 종류는 한 말풍선에 줄로 쌓이고(최대 4줄), 다른 종류는 차례로 뜬다.
  // 아래의 네모 알림(#toasts)은 planner.js 가 없는 쪽(작은 시험 쪽 등)에서만 쓰는 대체 길이다.
  const SAY = {
    idle: { group: 'done', tone: 'ok', text: (t) => `「${t}」 작업이 끝났어요.` },
    attention: { group: 'attention', tone: 'warn', text: (t) => `「${t}」에서 확인을 기다려요.` },
    exited: { group: 'exited', tone: 'dim', text: (t) => `「${t}」 세션이 끝났어요.` },
    dead: { group: 'exited', tone: 'dim', text: (t) => `「${t}」 세션이 끝났어요.` },
  };
  /** 알림 하나. { id, title, sub, status, force, session } — force = 설정·초점 규칙을 무시(설정의 미리보기). session = 세션의 상태 알림(문장으로 말하고 자세한 것은 올렸을 때). */
  function push({ id, title, sub, status = 'idle', force = false, session = false }) {
    if (!force && !opts.enabled()) return null;
    if (window.Planner && typeof window.Planner.say === 'function') {
      const k = SAY[status] || SAY.idle;
      return window.Planner.say({
        force, group: k.group, tone: k.tone, id: id || null, pick: id ? (x) => opts.onPick(x) : null, meta: { title, sub: sub || '', status },
        ...(session ? { text: k.text(title), tip: sub || '' } : { text: title, sub: sub || '' }),
      });
    }
    const host = box();
    while (host.children.length >= MAX) host.firstElementChild.remove();
    const el = document.createElement('div'); el.className = `toast ${status}`; el.setAttribute('role', 'status');
    el.innerHTML = `<span class="dot ${esc(status)}"></span><span class="toast-body"><span class="toast-title">${esc(title)}</span><span class="toast-sub">${esc(sub || '')}</span></span><button class="toast-x" tabindex="-1" title="닫기">✕</button>`;
    let timer = 0;
    const close = () => { clearTimeout(timer); el.classList.remove('in'); el.classList.add('out'); setTimeout(() => el.remove(), 220); };
    const arm = () => { clearTimeout(timer); timer = setTimeout(close, TTL); };
    // 초점을 뺏지 않는다: 누르는 순간의 기본 동작(초점 이동)을 막고 click만 처리
    el.addEventListener('pointerdown', (e) => e.preventDefault());
    el.querySelector('.toast-x').addEventListener('click', (e) => { e.stopPropagation(); close(); });
    el.addEventListener('click', () => { close(); if (id) opts.onPick(id); });
    el.addEventListener('mouseenter', () => clearTimeout(timer)); el.addEventListener('mouseleave', arm);
    host.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
    arm();
    return el;
  }

  // ---- 윈도 OS 알림(창이 뒤에 있을 때) ----
  function osNotify({ id, title, sub, onClick = null }) {
    try { window.irisHost?.attention?.()?.catch?.(() => {}); } catch {} // 맥: 서명 없는 앱은 OS 알림이 뜨지 않아 독 아이콘으로 알린다(윈도우에서는 아무 일도 없음)
    if (!('Notification' in window)) return;
    const fire = () => {
      try {
        const n = new Notification(title, { body: sub || '', tag: `iris-${id || 'preview'}`, silent: false });
        n.onclick = () => { try { n.close(); } catch {} window.focus(); window.irisHost?.refocus?.().catch?.(() => {}); if (onClick) onClick(); else if (id) opts.onPick(id); };
      } catch {}
    };
    if (Notification.permission === 'granted') fire();
    else if (Notification.permission === 'default') Notification.requestPermission().then((p) => { if (p === 'granted') fire(); }).catch(() => {});
  }
  /** 사용자가 OS 알림을 켤 때 부른다(브라우저 모드에서는 권한을 미리 받아 둔다; Electron은 기본 허용). */
  function requestOs() { try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); } catch {} }

  function dropPending(id) { const p = pending.get(id); if (!p) return; if (p.timer) clearTimeout(p.timer); pending.delete(id); }

  /** 창이 숨어 있거나(hidden) 보이지 않거나(visibilityState) 초점이 없으면 true — fire()·external() 이 같은 기준으로 판단(F10). */
  function winAway() { return document.hidden || document.visibilityState !== 'visible' || !document.hasFocus(); }

  /** 데몬 status 방송 → 알림 판단. m = { id, status, done }, s = 세션 레코드(상태 갱신 전·후 무관: 제목·폴더·조합만 쓴다).
   *  subsAlive = 그 세션에서 살아 있는 보조 수(running + quiet; 있으면 알림 보류 — 조용한 것도 끝난 게 아니다, v2.40.1). */
  function onStatus(m, s, subsAlive = 0) {
    if (m.status !== 'attention') dropAsking(m.id);   // 확인이 끝났다(다시 일함 · 끝남 · 종료): 남아 있던 「확인을 기다려요」를 거둔다
    if (m.status === 'busy') {
      // 보류 중이던 세션이 다시 일한다(보조가 끝나 메인이 깨어남): 보류를 지우되 시작 시각은 이어 간다(보조 시간까지 걸린 시간에 포함)
      const p = pending.get(m.id); dropPending(m.id);
      busyAt.set(m.id, p?.started || Date.now()); return;
    }
    if (!m.done) return;
    const started = busyAt.get(m.id); busyAt.delete(m.id);
    if (subsAlive > 0) { dropPending(m.id); pending.set(m.id, { m, s, started, timer: null }); return; }
    fire(m, s, started, 0);
  }
  /** 보조 목록 변화(살아 있는 수·전체 수). 보류가 있는 세션만 본다: 살아 있는 보조가 0이 되면 3초 뒤에도 메인이 조용하면 보류 알림을 띄운다. */
  function onSubs(id, alive, total, s) {
    const p = pending.get(id); if (!p) return;
    if (alive > 0) { if (p.timer) { clearTimeout(p.timer); p.timer = null; } return; }
    if (p.timer) return;
    p.timer = setTimeout(() => { if (pending.get(id) !== p) return; pending.delete(id); fire(p.m, s || p.s, p.started, total); }, SUBS_GRACE_MS);
  }
  function fire(m, s, started, subsTotal) {
    if (!opts.enabled()) return;
    const away = winAway();
    if (m.id === opts.current() && !away) return; // 보고 있는 세션은 화면이 이미 말해 준다
    const title = (s?.title || shortPath(s?.cwd) || m.id).trim();
    const took = fmtDur(started ? Date.now() - started : 0);
    const combo = s ? `${AGENT_KO[s.agent] || s.agent || ''} ${s.modelLabel || s.model || ''}`.trim() : '';
    const sub = [STATUS_KO[m.status] || m.status, subsTotal > 0 && `보조 ${subsTotal}개 포함`, took && `${took} 걸림`, combo].filter(Boolean).join(' · ');
    const h = push({ id: m.id, title, sub, status: m.status, session: true });
    if (m.status === 'attention' && h && typeof h.close === 'function') { dropAsking(m.id); asking.set(m.id, h); }   // 같은 세션의 물음은 하나만 남긴다
    if (away && opts.osEnabled()) osNotify({ id: m.id, title, sub });
  }

  /** 모듈(콘센트)이 부탁한 알림: 화면 알림 + 창이 뒤면 OS 알림. 내용은 모듈이 준 title·sub 뿐(코어는 아무것도 덧붙이지 않음). */
  function external({ id, title, sub }) {
    const el = push({ id, title, sub, status: 'idle' });
    if (el && winAway() && opts.osEnabled?.()) osNotify({ id, title, sub });
    return el;
  }

  /** 설정의 미리보기: 규칙을 무시하고 예시 알림 한 개(+OS 알림 켜져 있으면 그것도) */
  function preview() {
    const sample = { id: null, title: '예시 · 데이터 분석 보고서', sub: `${STATUS_KO.idle} · 2분 14초 걸림 · Claude Opus`, status: 'idle', force: true };
    push(sample);
    if (opts.osEnabled()) osNotify(sample);
  }
  /** 플래너의 약속 알림: 창이 뒤에 있고 「윈도우 알림」이 켜져 있을 때만 OS 알림(누르면 onClick). 알림을 끈 사용자에게는 띄우지 않는다. */
  let osSeq = 0;
  function os({ title, sub, onClick }) { if (!opts.enabled() || !opts.osEnabled() || !winAway()) return false; osNotify({ id: `planner-${++osSeq}`, title, sub, onClick: onClick || (() => {}) }); return true; }
  function init(o) { opts = { ...opts, ...o }; if (!(window.Planner && typeof window.Planner.say === 'function')) box(); } // 말풍선으로 말하는 쪽에서는 네모 알림 자리를 만들지 않는다
  return { init, onStatus, onSubs, push, preview, requestOs, external, os };
})();
