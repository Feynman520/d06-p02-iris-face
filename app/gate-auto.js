// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
/* 자동 계정 전환의 화면(2026-12-15 사용자 요청 — 데몬 쪽 = daemon/gate-auto.mjs).
   - 열쇠 파일이 있는 PC 에서만 설정 → 계정 맨 위(#st-gate-auto)에 스위치 한 줄을 그린다. 닫힌 PC 에서는 아무것도 그리지 않는다.
   - 값은 데몬의 /api/gate/auto 하나로만 읽고 바꾼다(화면에서 누른 호출만 받는 IRIS Gate 창구 — 일반 설정 저장으로는 바꿀 수 없다).
   - 자동 전환이 한 일(전환함 · 기다리는 중 · 바꿀 계정 없음 · 상한)은 육각 단추의 말풍선으로 알린다. 누를 때까지 남고, 누르면 대시보드가 열린다.
     창이 뒤에 있으면 윈도우 알림도 띄운다(설정의 알림 스위치를 따른다).
   - 본체 파일에는 이 파일을 싣는 줄과 스위치 자리 한 줄만 있다. 계정 상태가 바뀌었다는 사건(iris:gate-change)을 듣고 스스로 다시 읽는다.
   떼어 내는 방법: app/index.html 의 gate-auto 표시 두 줄과 이 파일을 지운다. */
window.IrisGateAuto = (() => {
  const TITLE = '한도가 차면 자동으로 다음 계정으로 전환';
  const NOTE = '한도에 도달하면 주간 한도가 가장 빨리 다시 차는 계정으로 바꾸고, 멈춘 대화에 이어서 진행해 달라고 보냅니다. 이어 가는 대화의 내용은 새 계정에서 처리됩니다.';
  const SEEN_KEY = 'iris.gateAuto.seen';
  const FRESH_MS = 12 * 3600_000;   // 이보다 오래된 알림은 다시 붙었을 때 되풀이하지 않는다
  let state = null;                 // 마지막으로 읽은 { available, enabled, notices }
  let closed = false;               // 닫힌 PC 로 확인되면 더 묻지 않는다
  let reading = null, again = false, saving = false;
  const waiting = new Map();        // 서비스 → 떠 있는 「기다리는 중」 말풍선

  const host = () => document.getElementById('st-gate-auto');
  const seenAt = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };
  const markSeen = (at) => { try { localStorage.setItem(SEEN_KEY, String(at)); } catch { /* 저장하지 못해도 알림은 뜬다 */ } };

  async function call(body) {
    const r = await fetch('/api/gate/auto', { method: 'POST', cache: 'no-store',
      headers: { 'content-type': 'application/json', 'X-IRIS-Gate': '1' }, body: JSON.stringify(body || {}) });
    if (!r.ok) { const e = new Error('자동 전환 설정을 읽지 못했습니다.'); e.status = r.status; throw e; }
    return r.json();
  }

  function draw() {
    const el = host(); if (!el) return;
    if (!state || !state.available) { if (!el.hidden || el.firstChild) { el.hidden = true; el.textContent = ''; } return; }
    let box = el.querySelector('input.sw');
    if (!box) {
      // 글자는 textContent 로만 넣는다
      const grp = document.createElement('section'); grp.className = 'st-grp';
      const row = document.createElement('label'); row.className = 'st-opt';
      const text = document.createElement('span'); text.className = 'st-opt-text'; text.textContent = TITLE;
      const small = document.createElement('small'); small.textContent = NOTE; text.appendChild(small);
      box = document.createElement('input'); box.type = 'checkbox'; box.className = 'sw'; box.id = 'st-gate-auto-on';
      box.addEventListener('change', () => save(box.checked));
      row.append(text, box); grp.appendChild(row); el.textContent = ''; el.appendChild(grp);
    }
    if (!saving) box.checked = !!state.enabled;
    box.disabled = saving;
    el.hidden = false;
  }

  async function save(value) {
    if (saving) return;
    saving = true; draw();
    try { state = await call({ enabled: !!value, consent: true }); }
    catch {
      try { state = await call({}); } catch { /* 아래에서 지난 값으로 되돌린다 */ }
      window.Dialog?.notice?.('자동 전환 설정을 바꾸지 못했습니다.', { sub: '잠시 뒤 다시 시도해 주세요.' });
    }
    saving = false; draw();
  }

  function say(n) {
    const problem = n.kind !== 'switched';
    const open = () => { try { window.IrisGate?.open?.(n.agent); } catch { /* 대시보드를 열지 못해도 알림은 남는다 */ } };
    if (n.kind !== 'waiting') { const old = waiting.get(n.agent); waiting.delete(n.agent); try { old?.close?.(); } catch { /* 이미 닫힘 */ } }
    let line = null;
    if (window.Planner && typeof window.Planner.say === 'function')
      line = window.Planner.say({ group: problem ? 'attention' : 'info', tone: problem ? 'warn' : 'iris', ttl: 0, text: n.text, id: 'gate-auto:' + n.agent, pick: open });
    else window.Dialog?.notice?.(n.text);
    if (n.kind === 'waiting' && line) waiting.set(n.agent, line);
    try { window.Notify?.os?.({ title: 'IRIS Gate', sub: n.text, onClick: open }); } catch { /* 윈도우 알림은 덤이다 */ }
  }

  function tell() {
    const list = (state && state.notices) || []; if (!list.length) return;
    const last = seenAt(), floor = Date.now() - FRESH_MS;
    let top = last;
    for (const n of list) {
      if (!n || typeof n.at !== 'number' || typeof n.text !== 'string' || n.at <= last) continue;
      if (n.at > top) top = n.at;
      if (n.at >= floor) say(n);
    }
    if (top > last) markSeen(top);
  }

  /** 데몬에서 지금 상태를 다시 읽는다. 겹쳐 불려도 한 번에 하나만 읽고, 읽는 사이에 온 요청은 끝난 뒤 한 번 더 읽는다. */
  function refresh() {
    if (closed) return Promise.resolve();
    if (reading) { again = true; return reading; }
    reading = (async () => {
      try {
        const next = await call({});
        if (next && next.available === false) closed = true;
        state = next; draw(); tell();
      } catch (e) {
        // 읽기를 거절당했다(4xx) = 이 기능을 모르는 데몬이다(코드만 바뀌고 아직 다시 켜지 않은 창 등). 더 묻지 않는다.
        // 그 밖의 실패(연결 끊김 등)는 다음 사건에서 다시 읽는다.
        if (e && e.status >= 400 && e.status < 500) closed = true;
      }
      finally { reading = null; if (again) { again = false; refresh(); } }
    })();
    return reading;
  }

  window.addEventListener('iris:gate-change', () => { refresh(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { refresh(); });
  else setTimeout(refresh, 0);
  return { refresh, state: () => state };
})();
