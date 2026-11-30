// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
/* 공지 띠 — 「하루 한 번 새 판 · 공지 확인」의 화면 쪽(2026-11-30 사용자 지정 "공지는 세션의 제목헤더 아래에 띠로 눈에 띄게").
   시안 = docs\시안-새 판 · 공지 확인-2026-11-30\ (시안 3 공지 띠 · 시안 1 의 3번 설정 · 4번 「보낸 내용 보기」). 데몬 쪽 = daemon/checkin.mjs.

   자리: 대화를 보고 있으면 제목 머리(#view-head) 바로 아래, 대화를 열지 않은 첫 화면이면 무대(#stage)의 맨 위.
         띠는 흐름 안의 한 줄이다 — 대화 · 입력창을 덮지 않고 그만큼 아래로 민다. 보일 것이 없으면 숨어서 자리를 차지하지 않는다.
         대화 아래의 배경 작업 띠(#bg-bar, v2.81.2 에 뺀 것)와는 다른 것이다 — 그 띠를 되살리지 않는다.
   무엇을: GET /api/checkin 의 notices 가운데 shown 이 참인 것(차례는 데몬이 준 그대로 = 중요 먼저). 둘 이상이면 "1 / N", 닫으면 다음 것.
   알림 띠: enabled 이고 아직 알리지 않았으며(told 가 아님) why 가 'untold' 일 때 공지보다 먼저. 답할 때까지 남는다(× 없음).
   🔴 공지의 글은 글자로만 넣는다(textContent — innerHTML 에 넣지 않는다). 공지의 글을 입력창에 넣거나 요청에 붙이는 길을 만들지 않는다.
   🔴 「자세히 보기」는 https://iris-workspace.com/ 으로 시작하는 주소만, 바깥 브라우저로 연다(이 창 안에서 그 주소로 가지 않는다).
   Esc 로 닫히지 않는다(떠 있는 창이 아니다 — main.js onEscape 와 무관). 클래스는 nb- 접두로만 짓는다.

   window.NoticeBand = { init, reload, onHello, onMessage, askOff, showSent, loadCard, info } */
window.NoticeBand = (() => {
  const $ = (s) => document.querySelector(s);
  const LINK_PREFIX = 'https://iris-workspace.com/';
  const ALERT_TITLE = '하루 한 번 새 판 · 공지 확인이 달라졌습니다';
  const ALERT_BODY = '이 판부터 새 판 · 공지를 확인할 때 무작위 설치 번호와 판 번호를 IRIS 서버로 보냅니다. 대화와 파일에 관한 것은 보내지 않습니다.';
  const WHY = { // 보내지 않는 PC 의 까닭(「보낸 내용 보기」의 한 줄)
    dev: '이 PC는 개발 폴더에서 실행 중이라 보내지 않습니다.',
    test: '시험용으로 실행 중이라 보내지 않습니다.',
    off: '새 판 · 공지 확인을 꺼 두어 보내지 않습니다.',
    untold: '아직 알리지 않아 보내지 않았습니다.',
  };
  const X_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>'; // 우리 코드의 고정 그림(공지의 글이 아니다)
  const FOCUS_GAP_MS = 5000; // 창이 다시 앞으로 올 때 다시 읽는 간격의 아래쪽(자주 오가도 5초에 한 번)

  /** 글자로만 짓는 요소 — 공지의 글은 언제나 이 길(textContent)로 들어간다 */
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
  const btn = (cls, text, key) => { const b = el('button', cls, text); b.type = 'button'; if (key) b.dataset.nb = key; return b; };

  let info = null;      // GET /api/checkin 의 마지막 답(없으면 아직 읽지 못함)
  let band = null;      // 띠 요소(하나를 두 자리 사이에서 옮긴다)
  let openId = null;    // 펼쳐 둔 공지의 번호
  let busy = false;     // 닫기 · 답하기가 도는 중(같은 단추를 잇달아 눌러도 한 번만)
  let drawn = '';       // 지금 그려 둔 모습의 지문(같으면 다시 그리지 않는다 — 초점 · 읽어 주기를 흔들지 않게)
  let loading = null, again = false, lastLoad = 0;

  async function call(method, url, body) {
    const init = { method };
    if (body !== undefined) { init.headers = { 'content-type': 'application/json' }; init.body = JSON.stringify(body); }
    const r = await fetch(url, init);
    return { ok: r.ok, status: r.status, body: await r.json().catch(() => null) };
  }

  /** 홈페이지 주소일 때만 그 주소를, 아니면 빈 글자 — 데몬도 거르지만 화면에서 한 번 더 본다 */
  function safeLink(link) {
    if (typeof link !== 'string' || !link.startsWith(LINK_PREFIX)) return '';
    try { const u = new URL(link); return u.protocol === 'https:' && u.hostname === 'iris-workspace.com' && !u.username && !u.password && !u.port ? link : ''; } catch { return ''; }
  }
  /** 바깥 브라우저로 연다 — Electron 창은 새 창 요청을 기본 브라우저로 넘긴다(대시보드 「브라우저에서 열기」와 같은 길). 이 창의 주소는 바꾸지 않는다. */
  function openLink(link) { const u = safeLink(link); if (u) { try { window.open(u, '_blank', 'noopener,noreferrer'); } catch {} } }

  const allNotices = () => (Array.isArray(info?.notices) ? info.notices.filter((n) => n && typeof n === 'object' && typeof n.id === 'string') : []);
  const shownNotices = () => allNotices().filter((n) => n.shown === true);
  const untold = () => !!info && info.enabled === true && info.told === false && info.why === 'untold';

  // ---- 띠 ----
  function ensure() {
    if (band) return band;
    band = el('div', 'nb'); band.id = 'nb'; band.hidden = true;
    return band;
  }
  /** 띠의 자리: 대화를 보고 있으면 제목 머리 바로 아래 · 아니면 무대 맨 위. 옮길 때 띠 안의 초점은 지킨다. */
  function place() {
    const b = ensure(); const view = $('#view'), head = $('#view-head'), stage = $('#stage');
    const act = b.contains(document.activeElement) ? document.activeElement : null;
    if (view && head && !view.hidden) { if (head.nextElementSibling !== b) head.after(b); }
    else if (stage) { if (stage.firstElementChild !== b) stage.prepend(b); }
    if (act && act.isConnected && document.activeElement !== act) { try { act.focus(); } catch {} }
  }

  function render() {
    const b = ensure();
    const alertOn = untold(), list = alertOn ? [] : shownNotices(), n = list[0] || null;
    if (!alertOn && !n) { if (!b.hidden || drawn) { b.hidden = true; b.textContent = ''; b.className = 'nb'; delete b.dataset.kind; delete b.dataset.id; drawn = ''; } place(); return; }
    const open = alertOn || openId === n.id;
    const key = alertOn ? 'alert' : JSON.stringify(['notice', n.id, n.kind, n.title, n.body, safeLink(n.link), list.length, open]);
    if (key === drawn && !b.hidden) { place(); return; }
    const had = b.contains(document.activeElement) ? document.activeElement.dataset?.nb : null; // 다시 그린 뒤 같은 단추로 초점을 돌려준다
    b.textContent = '';
    if (alertOn) drawAlert(b); else drawNotice(b, n, list.length, open);
    drawn = key; b.hidden = false; place();
    if (had) { try { b.querySelector(`[data-nb="${had}"]`)?.focus(); } catch {} }
  }

  function drawNotice(b, n, count, open) {
    const imp = n.kind === 'important';
    b.className = `nb${imp ? ' imp' : ''}${open ? ' open' : ''}`;
    b.dataset.kind = 'notice'; b.dataset.id = n.id;
    b.setAttribute('role', 'status'); b.removeAttribute('aria-label');
    b.append(el('span', 'nb-tag', imp ? 'IRIS 공지 · 중요' : 'IRIS 공지'));
    // 글 자리 = 누르면 펼치고 다시 누르면 접는 단추(키보드로도 닿는다)
    const tx = btn('nb-tx', null, 'tx');
    tx.setAttribute('aria-expanded', open ? 'true' : 'false'); tx.title = open ? '누르면 접습니다' : '누르면 전체를 봅니다';
    tx.append(el('b', 'nb-title', n.title));
    if (n.body) tx.append(el('span', 'nb-body', n.body));
    tx.onclick = () => { openId = open ? null : n.id; render(); };
    b.append(tx);
    if (count > 1) { const more = el('span', 'nb-more', `1 / ${count}`); more.title = `공지 ${count}건 — 닫으면 다음 것이 보입니다`; b.append(more); }
    const link = safeLink(n.link);
    if (link) { const go = btn('nb-btn go', '자세히 보기', 'go'); go.title = 'IRIS 홈페이지에서 엽니다'; go.onclick = () => openLink(link); b.append(go); }
    const x = btn('nb-x', null, 'x'); x.setAttribute('aria-label', '공지 닫기'); x.title = '닫기 — 다시 뜨지 않습니다'; x.innerHTML = X_SVG;
    x.onclick = () => dismiss(n.id);
    b.append(x);
  }

  function drawAlert(b) {
    b.className = 'nb alert open';
    b.dataset.kind = 'alert'; delete b.dataset.id;
    b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'IRIS 알림');
    b.append(el('span', 'nb-tag', 'IRIS 알림'));
    const tx = el('div', 'nb-tx');
    tx.append(el('b', 'nb-title', ALERT_TITLE), el('span', 'nb-body', ALERT_BODY));
    b.append(tx);
    const acts = el('span', 'nb-acts');
    const keep = btn('nb-btn go', '그대로 두기', 'keep'); keep.onclick = () => ack();
    const off = btn('nb-btn', '끄기', 'off'); off.onclick = () => { askOff(); };
    const sent = btn('nb-btn', '보낸 내용 보기', 'sent'); sent.onclick = () => { showSent(); };
    acts.append(keep, off, sent);
    b.append(acts); // × 는 두지 않는다 — 답할 때까지 남는다
  }

  // ---- 데몬과 ----
  /** GET /api/checkin 으로 다시 읽는다. 읽지 못하면 조용히 지난 것을 둔다. 겹친 요청은 하나로, 그사이 또 불리면 끝난 뒤 한 번 더. */
  function reload() {
    if (loading) { again = true; return loading; }
    lastLoad = Date.now();
    loading = (async () => {
      try { const r = await call('GET', '/api/checkin'); if (r.ok && r.body && typeof r.body === 'object') { info = r.body; render(); renderCard(); } } catch {}
    })().finally(() => { loading = null; if (again) { again = false; reload(); } });
    return loading;
  }
  /** 창이 다시 앞으로 왔다 — 보통 공지는 서울 자정에 방송 없이 shown 이 꺼지므로 다시 읽는다(너무 잦지 않게) */
  function onFront() { if (document.visibilityState === 'hidden') return; if (Date.now() - lastLoad >= FOCUS_GAP_MS) reload(); }
  /** 잠깐만 기다려 가장 새 상태를 본다(창을 띄우기 전 — 데몬이 늦으면 가진 것으로 간다) */
  const fresh = () => Promise.race([reload(), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});

  /** 공지 닫기: 그 공지는 모든 대화에서 사라지고 다시 뜨지 않는다("봤다"는 이 PC 에만 적힌다). 실패하면 조용히 그대로 둔다. */
  async function dismiss(id) {
    if (busy) return; busy = true;
    try {
      const r = await call('POST', '/api/checkin/notices/dismiss', { id });
      if (r.ok && r.body?.ok === true && info) {
        const next = Array.isArray(r.body.notices) ? r.body.notices : allNotices().map((n) => (n.id === id ? { ...n, shown: false } : n));
        info = { ...info, notices: next };
        if (openId === id) openId = null;
      } else reload(); // 닫지 못했다(그사이 끝난 공지 등) — 알리지 않고 데몬의 지금 목록을 다시 읽는다
    } catch {} finally { busy = false; render(); renderCard(); }
  }
  /** 알림 띠의 「그대로 두기」: 알렸다고 적는다(보내는 것은 다음 차례부터). 실패하면 띠는 그대로 남는다. */
  async function ack() {
    if (busy) return; busy = true;
    try {
      const r = await call('POST', '/api/checkin/ack', {});
      if (r.ok && r.body?.checkin && typeof r.body.checkin === 'object') info = r.body.checkin;
      else if (r.ok && info) info = { ...info, told: true, why: '' };
    } catch {} finally { busy = false; render(); renderCard(); }
  }

  // ---- 끌 때 묻는 창(설정의 스위치 · 알림 띠의 「끄기」가 함께 쓴다) ----
  /** → { off: 껐는가 }. 「취소」면 아무것도 부르지 않는다. */
  async function askOff() {
    await fresh();
    const node = el('div', 'nb-off');
    node.append(el('p', 'nb-off-p', '끄면 설치 번호를 이 PC에서 지우고 더 보내지 않습니다. 새 판은 「지금 확인」으로 직접 확인할 수 있습니다.'));
    let chk = null;
    if (info?.installId) { // 지울 기록이 있을 수 있는 PC(설치 번호가 있음)에서만 묻는다
      const lab = el('label', 'nb-chk'); chk = el('input'); chk.type = 'checkbox'; chk.id = 'nb-forget'; chk.checked = false;
      lab.append(chk, el('span', null, '지금까지 서버에 보낸 기록도 지우기'));
      node.append(lab);
    }
    const yes = await Dialog.confirm('', { title: '새 판 · 공지 확인을 끌까요?', node, okLabel: '끄기', cancelLabel: '취소', danger: true });
    if (yes !== true) return { off: false };
    const forget = !!chk?.checked;
    let r = null;
    try { r = await call('POST', '/api/checkin/off', { forget }); } catch { r = null; }
    if (!r || !r.ok || !r.body) { Dialog.notice('새 판 · 공지 확인을 끄지 못했습니다.', { sub: '잠시 뒤 다시 해 주세요.' }); return { off: false }; }
    if (r.body.checkin && typeof r.body.checkin === 'object') info = r.body.checkin; else reload();
    if (r.body.update) { try { window.Settings?.setUpdate?.(r.body.update); } catch {} } // 설정의 스위치가 꺼진 값을 따라오게
    render(); renderCard();
    // 서버의 기록을 지워 달라고 했는데 지우지 못했을 때만 한 번 알린다(지울 번호가 없었으면 알릴 것이 없다)
    if (forget && r.body.forgot !== true && r.body.hadNumber === true) Dialog.notice('서버의 기록은 지우지 못했습니다. 인터넷이 될 때 의견 보내기로 알려 주세요.');
    return { off: r.body.enabled === false || r.body.ok === true };
  }

  // ---- 「보낸 내용 보기」 ----
  const p2 = (n) => String(n).padStart(2, '0');
  function whenText(iso) {
    const t = Date.parse(iso || ''); if (!t) return '';
    const d = new Date(t), now = new Date(), hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    const same = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    return same ? `오늘 ${hm}` : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${hm}`;
  }
  /** 보낸 날: 최근 것부터 많아야 10개 + "외 N일" */
  function daysText(days) {
    const list = (Array.isArray(days) ? days : []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice().reverse();
    if (!list.length) return '아직 없음';
    const head = list.slice(0, 10).map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`).join(' · ');
    return list.length > 10 ? `${head} 외 ${list.length - 10}일` : head;
  }
  async function showSent() {
    await fresh();
    if (!info) { Dialog.notice('보낸 내용을 읽지 못했습니다.', { sub: '잠시 뒤 다시 해 주세요.' }); return; }
    const i = info, node = el('div', 'nb-sent'), kv = el('dl', 'nb-kv');
    /** 한 줄: 이름 | 값(mono = 고정폭) + 딸린 설명 */
    const row = (name, value, { mono = false, sub = '', id = '' } = {}) => {
      const dd = el('dd'); const v = el(mono ? 'code' : 'span', mono ? 'nb-mono' : null, value); if (id) v.id = id;
      dd.append(v); if (sub) dd.append(el('small', null, sub));
      kv.append(el('dt', null, name), dd);
    };
    row('설치 번호', i.installId || '없음 — 아직 보내지 않았습니다', { mono: !!i.installId, id: 'nb-sent-id', sub: i.installId ? '무작위로 만든 번호 · 이 PC의 IRIS 폴더에만 있습니다' : '' });
    row('IRIS 창의 판', i.face || '알 수 없음', { mono: !!i.face, id: 'nb-sent-face' });
    row('설치 패키지의 판', i.pkg || '알 수 없음', { mono: !!i.pkg, id: 'nb-sent-pkg' });
    row('마지막으로 보낸 때', whenText(i.lastAt) || '아직 없음', { id: 'nb-sent-last' });
    row('보낸 날', daysText(i.days), { id: 'nb-sent-days' });
    node.append(kv);
    const note = el('p', 'nb-sent-note');
    note.append(el('b', null, '보내는 것은 설치 번호와 판 번호가 전부입니다.'), ' 받는 쪽은 받은 날짜를 함께 적습니다. 대화 · 파일 · 폴더 이름 · 계정에 관한 것은 보내지 않습니다.');
    node.append(note);
    if (WHY[i.why]) { const w = el('p', 'nb-sent-why', WHY[i.why]); w.id = 'nb-sent-why'; node.append(w); }
    await Dialog.info({ title: 'IRIS가 보낸 내용', node, okLabel: '닫기' });
  }

  // ---- 설정 → 업데이트·정보의 「공지」 카드(띠에서 내려간 것 포함 전부) ----
  function renderCard() {
    const host = $('#st-notices'); if (!host) return;
    host.textContent = '';
    const list = allNotices();
    if (!list.length) { host.append(el('p', 'nb-empty', '지금 볼 공지가 없습니다.')); return; }
    for (const n of list) {
      const row = el('div', `nb-row${n.kind === 'important' ? ' imp' : ''}`); row.dataset.id = n.id;
      const h = el('div', 'nb-row-h');
      if (n.kind === 'important') h.append(el('span', 'nb-tag', '중요'));
      h.append(el('b', 'nb-row-t', n.title), el('span', 'nb-row-d', n.starts || ''));
      row.append(h);
      if (n.body) row.append(el('p', 'nb-row-b', n.body));
      const link = safeLink(n.link);
      if (link) { const go = btn('nb-link nb-row-go', '자세히 보기'); go.title = 'IRIS 홈페이지에서 엽니다'; go.onclick = () => openLink(link); row.append(go); }
      host.append(row);
    }
  }
  /** 묶음을 열 때마다 다시 읽는다(가진 것을 먼저 그리고, 읽은 뒤 다시 그린다) */
  function loadCard() { renderCard(); return reload(); }

  function init() {
    ensure(); place();
    // 대화를 열고 닫을 때(#view 의 hidden) 자리를 옮긴다 — main.js 의 그리기에 끼어들지 않고 지켜보기만 한다
    const view = $('#view');
    if (view && window.MutationObserver) new MutationObserver(() => place()).observe(view, { attributes: true, attributeFilter: ['hidden'] });
    window.addEventListener('focus', onFront);
    document.addEventListener('visibilitychange', onFront);
    reload(); // 언제나 한 번
  }

  return {
    init, reload, askOff, showSent, loadCard,
    onHello: () => { reload(); },                                   // 데몬과 (다시) 붙었다 — 그사이 바뀐 것을 다시 읽는다
    onMessage: (m) => { if (m && m.type === 'checkin') reload(); }, // 방송 { type: 'checkin' } = "바뀌었다"만 온다(번호 없음) — 다시 읽는다
    info: () => info,
  };
})();
