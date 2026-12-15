// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
/* 설정(⚙): 테마·중앙 애니메이션·성능·권한·알림·확장 모듈. 헤더 이름·마크·글자체는 BRAND 로 고정(v2.54, 2026-09-13 사용자 결정). 고른 것만 실제로 적용되고, 나머지 후보는 패널을 열 때만 미리보기로 돈다.
   저장: localStorage(즉시) + 데몬 state/settings.json(브라우저·Electron 공유). 사용량 배터리도 여기서 그린다. */
window.Settings = (() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const R = window.Registry;
  const BRAND = { name: 'IRIS', mark: 'cube', font: 'segoe-script', markSpeed: 2 }; // 고정 정체성 — 설정에서 바꿀 수 없다
  // 권한 기본값(2026-09-14 사용자 결정): 새 설치는 처음부터 최대 권한 — Claude 「전부 허용」, Codex 「묻지 않음」+「전체 접근」. 저장된 설정이 있으면 그 값이 우선.
  const DEF = { theme: 'indigo', stage: 'sphere', density: 1, pauseWhenDim: true, permission: 'bypassPermissions', approval: 'never', sandbox: 'danger-full-access', notifyDone: true, notifyOs: true }; // pauseWhenDim 기본 켬(2026-09-12 발열 사건): 저장된 설정이 있으면 그 값이 우선
  let cfg = { ...DEF }, health = null, open = false, themeKeys = new Set(), agents = null, previews = [], opts = {};
  const destroyPreviews = () => { for (const p of previews) { try { p.destroy(); } catch {} } previews = []; };

  // ---- 저장/불러오기 ----
  function load() { try { const s = JSON.parse(localStorage.getItem('iris.settings') || 'null'); if (s) cfg = { ...DEF, ...s }; } catch {} }
  async function pullServer() { try { const r = await fetch('/api/settings'); const s = await r.json(); if (s && s.updatedAt) { const local = JSON.parse(localStorage.getItem('iris.settings') || '{}'); if (!local.updatedAt || s.updatedAt > local.updatedAt) cfg = { ...DEF, ...s }; } } catch {} }
  const CLIENT = Math.random().toString(36).slice(2, 12); // 이 화면이 보낸 저장인지 가리는 표(데몬이 방송에 그대로 실어 준다 — 자기 저장의 메아리로 값을 되돌리지 않게)
  function save() { cfg.updatedAt = new Date().toISOString(); try { localStorage.setItem('iris.settings', JSON.stringify(cfg)); } catch {} return fetch('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-iris-client': CLIENT }, body: JSON.stringify(cfg) }).catch(() => {}); }

  // ---- 적용 ----
  function applyTheme() {
    const th = R.THEMES.find(t => t.id === cfg.theme) || R.THEMES[0]; const root = document.documentElement.style;
    for (const k of themeKeys) root.removeProperty(k); themeKeys = new Set();
    for (const [k, v] of Object.entries(th.vars)) { root.setProperty(k, v); themeKeys.add(k); }
    document.documentElement.dataset.irisTheme = th.id; // data-theme 는 패널의 클릭 위임 선택자와 겹치므로 쓰지 않는다
    IrisStars.configure({ colors: { a: th.vars['--star-a'], b: th.vars['--star-b'], c: th.vars['--star-c'], glow: th.vars['--glow'] } });
  }
  function markSvg(m, cls = 'mark') { return `<svg class="${cls} mk-${m.id}" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">${m.svg}</svg>`; }
  function markCss(m, scope) { return m.css.replace(/\.a(\d)/g, `${scope}.mk-${m.id} .a$1`); }
  function applyMark() {
    const m = R.MARKS.find(x => x.id === BRAND.mark) || R.MARKS[0];
    $('#mark-slot').innerHTML = markSvg(m);
    let st = $('#mark-style'); if (!st) { st = document.createElement('style'); st.id = 'mark-style'; document.head.appendChild(st); }
    st.textContent = R.MARK_KEYFRAMES + '\n' + markCss(m, '.mark') + `\n.mark.mk-${m.id} *{animation-duration:calc(var(--mk-dur,1s) / ${BRAND.markSpeed})}`;
    // animation-duration 은 개별 keyframe 정의가 우선하므로, 속도는 애니메이션 전체에 playbackRate로 적용
    $('#mark-slot').querySelectorAll('*').forEach(el => { for (const a of el.getAnimations?.() || []) a.playbackRate = BRAND.markSpeed; });
  }
  function applyFont() { const f = R.FONTS.find(x => x.id === BRAND.font) || R.FONTS[0]; $('#wordmark').style.cssText = f.css; }
  function applyName() { const n = BRAND.name; $('#wordmark').textContent = n; document.title = n; }
  function applyStage() { IrisStars.configure({ style: cfg.stage, density: cfg.density, pauseWhenDim: cfg.pauseWhenDim }); }
  // 자동 조절 표시(2026-09-12): 이 컴퓨터의 상한 밀도·지금 그리는 별 수·프레임 상한. 엔진이 'iris:stage' 이벤트로 바뀔 때마다 알린다.
  // v2.51.2(2026-09-13, 사용자 결정 "fps만 보여주자"): 부드러움 = fps 가 결정하고 부담 = fps × 화소인데 화소는 100%로 고정하므로, 사용자에겐 fps 칩만 보인다.
  // 칩 = 60·30·20fps, ★ = 이 컴퓨터 실측 추천(예산 안 첫 후보), 강조 = 지금 값, 실측 뒤엔 칩마다 "+n%"(추가 CPU 부담, 한 코어=100). 측정 중엔 진행만.
  function renderStage(s) {
    const el = $('#st-fps'), btn = $('#st-remeasure'); if (!el || !s) return;
    if (s.calib) { el.innerHTML = `<span class="st-sub">이 컴퓨터에 맞춰 측정 중… ${s.calib.step}/${s.calib.total}</span>`; btn.disabled = true; return; }
    btn.disabled = false;
    const r = s.rec, measured = !!(r && r.precise && r.costs && r.costs.length);
    const list = measured ? r.costs : [{ fps: 60 }, { fps: 30 }, { fps: 20 }];
    const chips = list.map(c => {
      const cur = c.fps === s.fps, isRec = measured && c.fps === r.fps, heavy = c.cost != null && c.cost > r.budget;
      const tip = c.cost != null ? `이 컴퓨터에서 추가 CPU 부담 ${c.cost}% (한 코어=100, 예산 ${r.budget}%)${isRec ? ' — 추천' : ''}` : '아직 실측 전 — 「다시 측정」을 누르면 부담이 표시돼요';
      return `<button class="st-chip${cur ? ' cur' : ''}${heavy ? ' heavy' : ''}" type="button" data-fps="${c.fps}" title="${esc(tip)}">${isRec ? '★ ' : ''}${c.fps}fps${c.cost != null ? `<small>+${c.cost}%</small>` : ''}</button>`;
    }).join('');
    const note = measured ? '' : r && r.failed ? `<span class="st-sub">측정이 끊겨 이전 값 유지</span>` : s.precise ? '' : `<span class="st-sub" title="트레이 → 화면 다시 띄우기(세션 유지)">실측은 창을 다시 연 뒤</span>`;
    el.innerHTML = chips + note;
  }
  document.addEventListener('iris:stage', (e) => { if (open) renderStage(e.detail); });
  function applyAll() { applyTheme(); applyMark(); applyFont(); applyName(); applyStage(); }

  // ---- 배터리 = 현재 우선(왕관) 계정의 **남은 주간 잔량**(100 − 사용률) ----
  // 사용 비율을 남은 퍼센트로 되돌릴 때 6.5가 6.499999…로 바뀌는 오차를 없앤다.
  const left = (v) => !Number.isFinite(v) || v<0 || v>1 ? null : Math.round((1 - v) * 100 + 1e-10);
  const remainingLabel = v => left(v)==null ? '—' : v>0.99 && v<1 ? '1% 미만' : v>0 && v<0.01 ? '99% 초과' : left(v)+'%';
  const shortAcc = (a) => (a || '?').replace(/@.*/, '');
  function battery(label, acc, v, title, cached=false) {
    const p = left(v); const lvl = window.IrisGate.quotaLevel(p);
    return `<span class="batt ${lvl}" title="${esc(title)}"><span class="batt-label">${label}</span><span class="batt-body"><span class="batt-fill" style="width:${p ?? 0}%"></span></span><span class="batt-pct">${cached?'<span aria-label="마지막 확인값">◷ </span>':''}${remainingLabel(v)}</span></span>`;
  }
  let limitsRequest=0;
  async function loadLimits() {
    const request=++limitsRequest;
    // IRIS Gate에서 알려 준 남은 사용량을 표시한다.
    //   연결된 계정 없음(none) = 그리지 않음 · 계정은 있는데 값을 못 읽음(unknown) = 빈 배터리 「—」 · 그 밖 = 남은 주간 % · 주간 한도를 다 쓰면 0%.
    // 안티그래비티만 따로 물어(/api/antigravity/status) 그리던 길은 없앴다 — 그 판정이 실패하면 0% 가 아니라 배터리가 사라졌다. 다시 만들지 않는다.
    try {
      const r = await fetch('/api/limits',{cache:'no-store'});
      if (!r.ok) throw Error('사용량을 확인하지 못했습니다.');
      const l = await r.json();
      if(request!==limitsRequest)return;
      const html = l ? BATTS.map(([key, label]) => batteryOf(label, key, l)).join('') : '';
      $('#limits').innerHTML = html || '<span class="batt-off">IRIS Gate</span>';
    } catch { if(request===limitsRequest) $('#limits').innerHTML = '<span class="batt-off">IRIS Gate</span>'; }
  }
  const BATTS = [['anthropic', 'Claude'], ['codex', 'Codex'], ['google', 'Antigravity']];
  const whenText = (t) => { const d = t ? new Date(t) : null; return d && !isNaN(d) ? `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '?'; };
  function batteryOf(label, key, l) {
    const e = l[key];
    // 옛 데몬(판정 표시 v 없음 — 화면만 새로 불린 때): 값이 있으면 %, 없으면 「—」 로 지금까지처럼
    const st = e ? (e.state || (e.d7 == null ? 'unknown' : 'ok')) : (l.v ? 'none' : (key === 'google' ? 'none' : 'unknown'));
    if (st === 'none') return '';
    const tail = '  (누르면 IRIS Gate)';
    if (st !== 'ok') return battery(label, null, null, `${label} — ${e?.why === 'login' ? '연결된 계정의 로그인을 확인해야 합니다' : '연결된 계정의 주간 한도를 아직 읽지 못했습니다'}${tail}`);
    const L = (v) => v == null ? '?' : left(v) + '%';
    let tip;
    if (health?.features?.officialGate) {
      if (e.d7Reset>0 && e.d7Reset<=Date.now()) return battery(label,null,null,label+' — 주간 한도 초기화 시각이 지났습니다. 다시 확인해 주세요.'+tail);
      const checked=e.usageAt?' · '+(e.cached?'마지막 확인 '+whenText(e.usageAt):new Date(e.usageAt).toTimeString().slice(0,8)+' 사용량 확인'):'';
      const extra=Number.isFinite(e.h5) && (!e.h5Reset || e.h5Reset>Date.now())?' · 5시간 '+remainingLabel(e.h5):'';
      const reset=e.d7Reset?' · '+whenText(e.d7Reset)+' 주간 초기화':'';
      return battery(label, null, e.d7, label+' — 남은 주간 한도 '+remainingLabel(e.d7)+extra+checked+reset+tail,e.cached);
    }
    if (e.spent) tip = `${label} — 주간 한도를 모두 썼습니다 · 다시 참 ${whenText(e.d7Reset)}`;
    else if (key === 'google' && Array.isArray(e.buckets) && e.buckets.length) tip = `계정 ${e.account || '?'} — 남은 한도: ${e.buckets.map((b) => `${b.group} ${b.window === '5h' ? '5시간' : b.window === 'weekly' ? '주간' : b.window} ${Math.round(b.remaining * 100)}%(다시 참 ${whenText(b.reset)})`).join(' · ')}`;
    else tip = `${e.blocked ? '계정' : '왕관 계정'} ${e.account || '?'} — 남은 잔량: 주간 ${L(e.d7)}${key === 'anthropic' ? ` · Fable 주간 ${L(e.d7Fable)}` : ''} · 5시간 ${L(e.h5)}`;
    if (e.blocked && !e.spent) tip += ' · 지금은 5시간 한도 등으로 잠깐 쉬는 중';
    return battery(label, e.account, e.d7, tip + tail);
  }

  // ---- 패널 ----
  function renderPanel() {
    // 테마 = 작은 견본(바탕 | 면 대각선 + 강조색 점, v2.87)
    $('#st-themes').innerHTML = R.THEMES.map(t => `<button class="st-theme${t.id === cfg.theme ? ' cur' : ''}" data-theme="${t.id}" title="${esc(t.name)}"><i style="--th-b:${t.vars['--base']};--th-s:${t.vars['--surface']};--th-a:${t.vars['--iris']}"></i><span>${esc(t.name)}</span></button>`).join('');
    // 중앙 애니메이션: 카드마다 작은 캔버스에서 실제로 돌려 보여 준다(패널을 닫거나 다른 묶음으로 가면 정리)
    destroyPreviews();
    $('#st-stages').innerHTML = R.STAGES.map(s => `<button class="st-card stage${s.id === cfg.stage ? ' cur' : ''}" data-stage="${s.id}" title="${esc(s.desc)}"><canvas class="stage-pv" data-pv="${s.id}"></canvas><span>${esc(s.name)}</span></button>`).join('');
    startPreviews();
    $('#st-density').value = cfg.density; $('#st-density-v').textContent = Math.round(cfg.density * 100) + '%';
    renderStage(IrisStars.status());
    $('#st-pause').checked = !!cfg.pauseWhenDim;
    $('#st-root').textContent = health?.root || '';
    // 알림(2026-09-11): 작업 완료 알림 켬/끔 · 창이 뒤에 있을 때 OS 알림
    $('#st-notify').checked = cfg.notifyDone !== false; $('#st-notify-os').checked = cfg.notifyOs !== false; $('#st-notify-os').disabled = cfg.notifyDone === false;
    // 권한 기본값(Claude --permission-mode / Codex -a · --sandbox). 목록은 데몬 /api/agents 에서.
    // 목록은 데몬(/api/agents)이 주지만, 데몬이 재시작 전이라 목록이 없으면 같은 내용을 화면 쪽 사본으로 보여 준다
    const FALLBACK = {
      permissions: [{ id: '', label: '설정 파일대로' }, { id: 'bypassPermissions', label: '전부 허용' }, { id: 'acceptEdits', label: '편집 자동 허용' }, { id: 'auto', label: '자동' }, { id: 'dontAsk', label: '묻지 않음' }, { id: 'manual', label: '매번 묻기' }, { id: 'plan', label: '계획만' }],
      approvals: [{ id: '', label: '설정 파일대로' }, { id: 'never', label: '묻지 않음' }, { id: 'on-request', label: '모델이 필요할 때 묻기' }],
      sandboxes: [{ id: '', label: '설정 파일대로' }, { id: 'read-only', label: '읽기 전용' }, { id: 'workspace-write', label: '작업 폴더 쓰기' }, { id: 'danger-full-access', label: '전체 접근' }],
    };
    const fill = (el, list, val) => { el.innerHTML = list.map(o => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join(''); el.value = val ?? ''; };
    fill($('#st-perm'), agents?.claude?.permissions || FALLBACK.permissions, cfg.permission);
    fill($('#st-approval'), agents?.codex?.approvals || FALLBACK.approvals, cfg.approval);
    fill($('#st-sandbox'), agents?.codex?.sandboxes || FALLBACK.sandboxes, cfg.sandbox);
    // Antigravity 권한 모드(2026-11-25): 목록은 데몬만 준다(화면 쪽 사본 없음 — 데몬이 모르는 값을 고르게 하지 않는다). 저장된 값이 목록에 없으면 처음 값(전부 허용).
    syncAgyPerm();
    syncAutoResume();
    renderMods();
    renderAccounts();
    renderUpdate();
    renderPlanner();
    renderNav();
  }
  // ---- 묶음과 오른쪽 목차(v2.87, 사용자 선택 = 시안 A′): 한 번에 한 묶음만. 마지막으로 본 묶음을 기억한다. ----
  const PANES = ['design', 'session', 'ontology', 'tools', 'planner', 'mods', 'account', 'about', 'feedback']; // v2.90: 온톨로지·도구 묶음(app/ontology.js·tools.js — 보일 때 읽음) · v2.105: 의견 보내기(app/feedback.js) · 플래너(설계 조각 ⑧)
  // 2026-11-25: 옛 「알림」 묶음(notify)은 「알림 · 플래너」(planner)에 합쳤다 — 기억해 둔 마지막 묶음 · 다른 코드가 부르는 옛 이름은 새 묶음으로 읽는다.
  const paneOf = (p) => (p === 'notify' ? 'planner' : p);
  let pane = (() => { try { const p = paneOf(localStorage.getItem('iris.settings.pane')); return PANES.includes(p) ? p : 'design'; } catch { return 'design'; } })();
  let modsSum = '', accountsSum = '등록된 계정 보기';
  // 미리보기 캔버스는 「디자인」 묶음이 보일 때만 돌린다(다른 묶음에서 숨은 캔버스 11개가 GPU 를 쓰지 않게)
  function startPreviews() {
    destroyPreviews(); if (!open || pane !== 'design') return;
    const th = R.THEMES.find(t => t.id === cfg.theme) || R.THEMES[0]; const colors = { a: th.vars['--star-a'], b: th.vars['--star-b'], c: th.vars['--star-c'], glow: th.vars['--glow'] };
    for (const c of $('#st-stages').querySelectorAll('canvas.stage-pv')) previews.push(IrisStars.preview(c, { style: c.dataset.pv, colors }));
  }
  function showPane(p) {
    p = paneOf(p);
    if (!PANES.includes(p)) return;
    pane = p; try { localStorage.setItem('iris.settings.pane', p); } catch {}
    for (const el of document.querySelectorAll('#settings .st-pane')) el.hidden = el.dataset.pane !== p;
    for (const el of document.querySelectorAll('#st-nav .st-nav-i')) el.classList.toggle('cur', el.dataset.pane === p);
    const body = document.querySelector('#settings .st-body'); if (body) body.scrollTop = 0;
    if (p === 'design') startPreviews(); else destroyPreviews();
    if (open && p === 'ontology') window.OntologyView?.show();
    if (open && p === 'tools') window.ToolsView?.show();
    if (open && p === 'feedback') window.FeedbackView?.show();
    if (open && p === 'planner') loadPlannerUsage();
    if (open && p === 'about') window.NoticeBand?.loadCard(); // 「공지」 카드: 묶음을 열 때마다 받은 공지를 다시 읽는다(app/notice-band.js)
    if (open && p === 'account') loadAccounts(); // 열 때마다 지금 등록된 계정을 다시 읽는다
  }
  // ---- 플래너(설계 조각 ⑧, 2026-11-23): 스위치 여덟 줄 + 딸린 값 · 잠시 조용히 · 사용량 한 줄 · 수첩 폴더 ----
  // 처음 값은 데몬 daemon/planner.mjs PLANNER_DEFAULTS 와 같아야 한다(verify:settings 가 대조). DEF 에 넣지 않는다 —
  // 사용자가 바꾼 키만 저장되어야 "없는 키 = 처음 값"이 지켜진다(나중에 처음 값을 바꿔도 손대지 않은 사람은 따라온다).
  const PL_DEF = { plannerEnabled: true, plannerMorning: true, plannerMorningAt: '08:00', plannerStartAlert: true, plannerStartMin: 10, plannerEvening: true, plannerEveningAt: '16:30', plannerOverlap: true, plannerTalk: true, plannerFromSessions: true, plannerCheck: false, plannerQuietUntil: null };
  const PL_SW = { 'st-pl-on': 'plannerEnabled', 'st-pl-morning': 'plannerMorning', 'st-pl-start': 'plannerStartAlert', 'st-pl-evening': 'plannerEvening', 'st-pl-overlap': 'plannerOverlap', 'st-pl-talk': 'plannerTalk', 'st-pl-sessions': 'plannerFromSessions', 'st-pl-check': 'plannerCheck' };
  const PL_LEADS = [5, 10, 15, 30];
  const plv = (k) => (cfg[k] === undefined || cfg[k] === null ? PL_DEF[k] : cfg[k]);
  const plTime = (k) => (/^\d\d:\d\d$/.test(cfg[k] || '') ? cfg[k] : PL_DEF[k]);
  /** 조용히가 끝나는 때(ms). 지났거나 없으면 0. */
  const plQuietMs = () => { const t = cfg.plannerQuietUntil ? Date.parse(cfg.plannerQuietUntil) : NaN; return Number.isFinite(t) && t > Date.now() ? t : 0; };
  const clockWord = (ms) => { const d = new Date(ms), h = d.getHours(), m = d.getMinutes(); const day = new Date(); const tomorrow = d.getDate() !== day.getDate(); return h === 0 && m === 0 && tomorrow ? '오늘 밤 12시' : `${tomorrow ? '내일 ' : ''}${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시${m ? ` ${m}분` : ''}`; };
  let plQuietTimer = 0;
  function renderPlanner() {
    if (!$('#st-pl-on')) return;
    const on = plv('plannerEnabled') !== false;
    for (const [id, k] of Object.entries(PL_SW)) { const el = $('#' + id); el.checked = plv(k) !== false && plv(k) !== 0; if (id !== 'st-pl-on') el.disabled = !on; }
    $('#st-pl-check').checked = plv('plannerCheck') === true;
    const lead = PL_LEADS.includes(Number(plv('plannerStartMin'))) ? Number(plv('plannerStartMin')) : PL_DEF.plannerStartMin;
    const leadOff = !on || plv('plannerStartAlert') === false;
    $('#st-pl-lead').innerHTML = PL_LEADS.map(n => `<button class="st-chip${n === lead ? ' cur' : ''}" type="button" data-lead="${n}"${leadOff ? ' disabled' : ''}>${n}분</button>`).join('');
    $('#st-pl-morning-at').value = plTime('plannerMorningAt'); $('#st-pl-morning-at').disabled = !on || plv('plannerMorning') === false;
    $('#st-pl-evening-at').value = plTime('plannerEveningAt'); $('#st-pl-evening-at').disabled = !on || plv('plannerEvening') === false;
    // 잠시 조용히: 끝나는 시각 하나(plannerQuietUntil). 끝나면 데몬이 그사이 지나간 약속을 모아 말한다.
    const q = plQuietMs();
    $('#st-pl-quiet').innerHTML = q
      ? `<button class="st-chip cur" type="button" data-quiet="off"${on ? '' : ' disabled'}>다시 알리기</button>`
      : `<button class="st-chip" type="button" data-quiet="60"${on ? '' : ' disabled'}>1시간</button><button class="st-chip" type="button" data-quiet="today"${on ? '' : ' disabled'}>오늘 하루</button>`;
    // 조용히 하는 동안에만 한 줄로 알린다(평소 설명은 「잠시 조용히」에 마우스를 올리면 나오는 글 — 2026-11-25 묶음을 합치며 줄을 줄임)
    $('#st-pl-quiet-note').hidden = !q;
    $('#st-pl-quiet-note').textContent = q ? `${clockWord(q)}까지 조용히 하는 중입니다(플래너의 말풍선만 — 작업 알림은 그대로). 끝나면 그사이 지나간 약속을 모아서 말합니다` : '';
    clearTimeout(plQuietTimer); if (q && open) plQuietTimer = setTimeout(() => { if (open) { renderPlanner(); renderNav(); } }, Math.min(q - Date.now() + 500, 2 ** 31 - 1));
  }
  /** 사용량 한 줄 — 실제 응답에 실린 값만 더한 것(어림을 지어내지 않는다). 토큰 수를 알려 주지 않은 호출은 "모름"으로 따로 센다. */
  let plUsageSeq = 0;
  async function loadPlannerUsage() {
    const el = $('#st-pl-usage'); if (!el) return; const seq = ++plUsageSeq;
    let u = null; try { const r = await fetch('/api/planner/usage'); if (r.ok) u = await r.json(); } catch {}
    if (seq !== plUsageSeq) return;
    if (!u || u.ok === false) { el.textContent = '사용량을 읽지 못했습니다.'; return; }
    const n = (v) => Number(v || 0).toLocaleString('ko-KR');
    const part = (p) => { const bits = [`${n(p.calls)}번`]; if (p.tokens) bits.push(`약 ${n(p.tokens)}토큰`); if (p.unknown) bits.push(`토큰 모름 ${n(p.unknown)}번`); if (p.fails) bits.push(`답을 못 받음 ${n(p.fails)}번`); return bits.join(' · '); };
    const lines = [`오늘 아이리스를 부른 횟수 ${part(u.today || {})}`, `최근 7일 ${part(u.week || {})}`];
    if (u.model) lines.push(u.modelActual ? `마지막으로 쓴 모델: ${u.model}` : `마지막으로 부른 모델: ${u.model}(응답에서 실제 이름을 확인하지 못함)`);
    if (u.inbox) lines.push(`받아 둔 말 ${n(u.inbox)}개 — 아이리스와 연결되면 정리합니다`);
    el.textContent = lines.join('\n'); // 줄바꿈은 CSS(white-space: pre-line)로 — 데몬이 준 글을 HTML 로 넣지 않는다
  }
  async function openPlannerFolder() {
    try { const r = await fetch('/api/planner/open-folder', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); const d = await r.json().catch(() => ({})); if (!r.ok) Dialog.notice(d.error || `폴더를 열지 못했습니다(${r.status}).`); }
    catch (e) { Dialog.notice('폴더를 열지 못했습니다.', { sub: e.message }); }
  }
  function setQuiet(v) {
    const now = new Date();
    const until = v === 'off' ? null : v === 'today' ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) : new Date(now.getTime() + Number(v) * 60000);
    pick({ plannerQuietUntil: until ? until.toISOString() : null });
  }
  /**
   * 데몬이 알려 온 설정 변화를 화면의 사본에 맞춘다 — 말로 한 「잠시 조용히」(데몬이 바꿈)와, 어느 창에서든 저장한 설정(PUT 뒤의 방송).
   * 데몬에는 이미 적혀 있으므로 다시 보내지 않는다. 사본의 시각(updatedAt)은 화면의 지금 시각이 아니라 데몬이 적은 시각(at)으로 맞춘다 —
   * 일부 키만 받은 사본이 "가장 새것"인 척해서 나중에 데몬의 값을 밀어내지 않게.
   */
  function applyRemote(patch, at, from) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return;
    if (from && from === CLIENT) return;   // 이 화면이 방금 보낸 저장의 메아리 — 그 뒤에 또 바꾼 값을 옛 값으로 되돌리지 않는다
    let changed = false;
    for (const [k, v] of Object.entries(patch)) { if (k === 'updatedAt') continue; if (JSON.stringify(cfg[k]) !== JSON.stringify(v)) { cfg[k] = v; changed = true; } }
    if (typeof at === 'string' && at) cfg.updatedAt = at;
    try { localStorage.setItem('iris.settings', JSON.stringify(cfg)); } catch {}
    if (!changed) return;
    applyAll(); if (open) renderPanel();
    opts.onChange?.(cfg);
  }
  /** 데몬과 다시 붙었을 때(웹소켓 hello): 그사이 놓친 설정 변화를 데몬에서 다시 읽는다. */
  async function resync() { const before = JSON.stringify(cfg); await pullServer(); if (JSON.stringify(cfg) === before) return; applyAll(); if (open) renderPanel(); opts.onChange?.(cfg); }
  const optText = (id) => $(id)?.selectedOptions?.[0]?.textContent || '';
  /** 목차 아래 작은 글씨 = 지금 값 한 줄, 노란·빨간 숫자 = 갱신이 필요한 로그인 열쇠, 청보라 = 새 판. */
  function renderNav() {
    const set = (id, t) => { const el = $(id); if (el) { el.textContent = t; el.title = t; } };
    const th = R.THEMES.find(t => t.id === cfg.theme) || R.THEMES[0], st = R.STAGES.find(s => s.id === cfg.stage) || R.STAGES[0];
    set('#st-sum-design', `${th.name} · ${st.name}`);
    set('#st-sum-session', `Claude ${optText('#st-perm')} · Codex ${optText('#st-approval')}${$('#st-agy-grp').hidden ? '' : ` · Antigravity ${agyInfo?.state === 'locked' ? '곧 열립니다' : optText('#st-agy-perm')}`}`);
    set('#st-sum-ontology', '역할 캐릭터 · 폴더 나무');
    set('#st-sum-tools', 'Skill · MCP · Plugin');
    set('#st-sum-feedback', '개발자에게 바로');
    set('#st-sum-notify', cfg.notifyDone === false ? '알림 꺼짐' : '알림 켜짐'); // 목차 한 줄 = "알림 켜짐 · 플래너 켜짐"(2026-11-25 묶음을 합침)
    const plQ = plQuietMs();
    set('#st-sum-planner', plv('plannerEnabled') === false ? '꺼짐' : plQ ? `조용히 · ${clockWord(plQ)}까지` : `켜짐${plv('plannerCheck') === true ? ' · 준비 점검' : ''}`);
    set('#st-sum-mods', modsSum);
    set('#st-sum-account', accountsSum);
    const dev = upd?.mode === 'dev', newV = !dev && upd?.headline?.version;
    set('#st-sum-about', newV ? `새 판 v${newV}` : `v${health?.version || '—'}${dev ? ' · 개발 폴더' : ''}`);
    const bu = $('#st-badge-about'); if (bu) { bu.hidden = !newV; bu.textContent = '새'; }
  }
  // ---- 모듈(콘센트, 2026-09-11): 목록은 데몬 /api/modules. 이름·아이콘·설명은 전부 module.json 에서 온다(본체는 어떤 모듈인지 모른다). ----
  // 목록 = 데몬 /api/catalog(공식 IRIS 모듈 카탈로그 + 설치 여부, v2.53). 행마다 설치됨/미설치 표와 그에 맞는 버튼(설치 / 재시작·제거).
  // 상태 → 낱말 + 점 색(ok 초록 · warn 노랑 · bad 빨강). 아이콘은 app/icons.js 이름(모르면 plug) — 모듈이 준 문자열을 HTML 에 넣지 않는다(v2.52).
  const MOD_STATUS = { running: ['실행 중', 'ok'], stopped: ['멈춤', 'warn'], failed: ['실패', 'bad'], incompatible: ['맞지 않음', 'bad'], 'grade-unsupported': ['동의 필요', 'warn'] };
  const installing = new Set();
  async function renderMods() {
    const host = $('#st-mods'); if (!host) return;
    let list = [];
    try {
      const r = await fetch('/api/catalog');
      if (r.ok) list = (await r.json()).list || [];
      else { const r2 = await fetch('/api/modules'); list = ((await r2.json()).list || []).map(m => ({ ...m, installed: true, catalog: false })); } // 카탈로그 라우트가 없는 옛 데몬(⏻ 재실행 전): 설치된 것만
    } catch { host.innerHTML = '<div class="mods-empty">데몬에 연결되지 않아 목록을 읽지 못했습니다.</div>'; modsSum = '목록을 읽지 못함'; renderNav(); return; }
    const nIn = list.filter(m => m.installed).length;
    modsSum = !list.length ? '없음' : nIn ? `설치 ${nIn}개${list.length > nIn ? ` · 미설치 ${list.length - nIn}개` : ''}` : list.length === 1 ? `${list[0].label} 미설치` : `미설치 ${list.length}개`;
    renderNav();
    if (!list.length) { host.innerHTML = '<div class="mods-empty">모듈이 없습니다.</div>'; return; }
    host.innerHTML = list.map(m => {
      let meta, actions;
      if (m.installed) {
        const [word, tone] = MOD_STATUS[m.status] || [m.status, 'warn'];
        meta = `<span class="mod-tag on">설치됨</span>v${esc(m.version)} · <span class="${m.official ? '' : 'mod-unofficial'}">${m.official ? '공식' : '비공식'}</span> · <i class="mod-dot ${tone}"></i>${esc(word)}${m.reason ? ' — ' + esc(m.reason) : ''}`;
        actions = `<button class="text-btn outline" data-act="restart" title="모듈 프로세스를 다시 띄웁니다">재시작</button><button class="text-btn outline danger" data-act="remove" title="모듈 폴더를 지웁니다(그 모듈의 데이터 포함)">제거</button>`;
      } else {
        const busy = installing.has(m.name);
        // v2.106: 선택 모듈은 처음에 깔리지 않는다 — 카탈로그가 추천으로 표시한 것은 미설치 줄에 '추천' 꼬리표(깔지는 않되 눈에 띄게).
        meta = `<span class="mod-tag">미설치</span>${m.recommended ? '<span class="mod-tag rec">추천</span>' : ''}${esc(m.desc)}`;
        actions = `<button class="text-btn accent" data-act="install" ${busy ? 'disabled' : ''} title="최신 릴리스를 내려받아 서명을 확인한 뒤 설치합니다">${busy ? '설치 중…' : '설치'}</button>`;
      }
      return `<div class="mod-row" data-mod="${esc(m.name)}"><span class="mod-ic">${Icons.svg(m.icon, 18)}</span><span class="mod-text"><b>${esc(m.label)}</b><small>${meta}</small></span><span class="dash-actions">${actions}</span></div>${m.installed ? grantRows(m) : ''}`;
    }).join('');
  }
  // 모듈이 쓰겠다고 밝힌 창구(계약 v2)의 동의 스위치 — 사용자가 켠 것만 모듈에 열린다. 글은 본체가 정한 것만 쓴다(모듈이 준 글자를 넣지 않는다).
  const GRANTS = {
    calendar: ['달력 쓰기', '이 모듈이 내 달력에서 바쁜 시간을 읽고 일정을 더할 수 있습니다. 메모와 대화는 볼 수 없습니다.'],
    reader: ['받은 글을 AI 로 읽기', '상대가 보낸 글을 내 Claude(없으면 Codex)가 읽습니다. 읽는 쪽은 파일도 달력도 볼 수 없고, 요금제 사용량이 조금 듭니다.'],
  };
  function grantRows(m) {
    const uses = Array.isArray(m.uses) ? m.uses.filter((u) => GRANTS[u]) : [];
    return uses.map((u) => `<label class="st-opt child mod-grant" data-mod="${esc(m.name)}"><span class="st-opt-text">${GRANTS[u][0]}<small>${GRANTS[u][1]}</small></span><input class="sw" type="checkbox" data-grant="${u}" ${m.grants && m.grants[u] === true ? 'checked' : ''}></label>`).join('');
  }
  async function setGrant(box) {
    const name = box.closest('[data-mod]')?.dataset.mod; const key = box.dataset.grant; const want = box.checked;
    if (!name || !GRANTS[key]) return;
    box.disabled = true;
    try {
      const r = await fetch(`/api/modules/${encodeURIComponent(name)}/grants`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [key]: want }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(String(d.error || r.status));
      box.checked = d.grants?.[key] === true;
    } catch (e) { box.checked = !want; Dialog.error({ title: '설정을 바꾸지 못했습니다', message: 'IRIS 를 다시 켠 뒤 한 번 더 해 주세요.', detail: e.message }); }
    box.disabled = false;
  }
  const ACT_WORD = { remove: '제거', restart: '재시작', install: '설치' };
  // 설치 중 상태는 여기 한 곳(installing)이 원천 — 헤더 버튼(main.js)은 isInstalling() 으로 읽고, 바뀔 때마다 'iris:mod-installing' 사건으로 다시 그린다(v2.56).
  const bumpInstalling = () => { try { window.dispatchEvent(new CustomEvent('iris:mod-installing')); } catch {} };
  /** 성공 여부(boolean)를 돌려준다 — 헤더 설치 흐름이 실패 때 자동 열기 예약을 거두려고 본다. */
  async function modAct(name, act) {
    if (act === 'remove' && !(await Dialog.confirm('모듈이 백업 문구를 줬다면 적어 두셨는지 먼저 확인하세요.', { title: '이 모듈을 제거할까요?', tag: name, icon: 'trash', okLabel: '제거', danger: true,
      ledger: [['end', '지워지는 것', '모듈 폴더와 그 안의 데이터(로그인 · 설정 · 기록) — 되돌릴 수 없습니다'], ['keep', '그대로인 것', 'IRIS 의 대화와 다른 모듈']] }))) return false;
    if (act === 'install') { if (installing.has(name)) return false; installing.add(name); bumpInstalling(); if (open) renderMods(); }
    let okay = false;
    try {
      const r = await fetch(act === 'install' ? `/api/catalog/${encodeURIComponent(name)}/install` : `/api/modules/${encodeURIComponent(name)}/${act}`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) Dialog.error({ title: `모듈 ${ACT_WORD[act]}에 실패했습니다`, message: act === 'install' ? '인터넷 연결을 확인한 뒤 다시 설치해 주세요.' : '', detail: String(d.error || r.status) }); else okay = true;
    } catch (e) { Dialog.error({ title: `모듈 ${ACT_WORD[act]}에 실패했습니다`, message: act === 'install' ? '인터넷 연결을 확인한 뒤 다시 설치해 주세요.' : '', detail: e.message }); }
    if (installing.delete(name)) bumpInstalling();
    if (open) renderMods();
    return okay;
  }
  // ---- 업데이트(v2.58, 2026-09-14): 절 머리의 유일한 행동 단추 하나로 확인 → 내려받기 → 적용까지. ----
  // 상태는 데몬 GET /api/update 가 원천(mode·enabled·installed·latest·available·applying·plan). 화면은 그대로 그리기만 한다.
  // 부품 행은 스위치 없는 .st-opt(제목 + 한 줄 설명 | 오른쪽 값), 새 판이 있는 행의 오른쪽 값만 청보라.
  const UPD_PART = {
    face: ['IRIS 창', '세션을 지휘하는 창과 데몬'],
    cowork: ['IRIS Cowork', '확장 모듈 — 설치돼 있을 때만'],
    package: ['패키지', '동봉 런타임·도구를 담은 구조판'],
  };
  let upd = null, updBusy = false;
  const fmtWhen = (iso) => { const t = Date.parse(iso || ''); if (!t) return ''; const d = new Date(t); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  function renderUpdate() {
    const host = $('#st-update'), btn = $('#st-update-act'), auto = $('#st-update-auto'), head = $('#st-update-h');
    if (!host) return;
    renderNav();
    if (head && !head.dataset.iced) { head.innerHTML = Icons.svg('bolt', 15) + '<span>업데이트</span>'; head.dataset.iced = '1'; } // 아이콘은 icons.js 이름만(이모지 0)
    const dev = upd?.mode === 'dev';
    auto.checked = upd ? upd.enabled !== false : true; auto.disabled = !upd;
    // 단추 4종: 적용 중(비활성·진행) · 받아 둠 · 새 판 있음 · 그 밖(지금 확인)
    const a = upd?.applying;
    if (updBusy || a) {
      const pct = a && a.total ? Math.floor((a.received / a.total) * 100) : 0;
      btn.textContent = a ? `내려받는 중 ${a.index}/${a.count} · ${pct}%` : '내려받는 중…';
      btn.className = 'text-btn outline'; btn.disabled = true; btn.dataset.act = '';
    } else if (!dev && upd?.plan) { btn.textContent = '적용 (받아 둠)'; btn.className = 'text-btn accent'; btn.disabled = false; btn.dataset.act = 'apply-now'; }
    else if (!dev && upd?.headline?.version) { const h = upd.headline; btn.textContent = `업데이트 v${h.version}${h.more > 0 ? ` 외 ${h.more}개` : ''}`; btn.className = 'text-btn accent'; btn.disabled = false; btn.dataset.act = 'apply'; }
    else { btn.textContent = '지금 확인'; btn.className = 'text-btn outline'; btn.disabled = false; btn.dataset.act = 'check'; }
    if (!upd) { host.innerHTML = '<div class="upd-line st-sub">데몬에 연결되지 않아 판을 읽지 못했습니다.</div>'; return; }
    // 부품별 실패 사유(데몬 lastResult.items — 한 부품이 걸려도 나머지는 계속 간다, v2.58.0 검토 2회차).
    // 사유는 그 부품 행에만 붙인다. 릴리스가 준 글이라 HTML 로 넣지 않고 아래에서 textContent 로 채운다.
    const failedBy = {};
    for (const it of (upd.lastResult?.items || [])) if (it && it.ok === false && it.part) failedBy[it.part] = it.reason || '실패';
    const rows = Object.keys(UPD_PART).map((k) => {
      const [name, desc] = UPD_PART[k], ins = upd.installed?.[k], lat = upd.latest?.[k]?.version;
      // 1.x → 2.0 은 자동으로 갈아 끼우지 않는다(Task 21) — 구조판 행은 "→ v2.x" 대신 아래 안내만 보인다.
      const isNew = upd.available?.includes(k) && !(k === 'package' && upd.reinstall);
      const val = ins ? `v${esc(ins)}` : '미설치';
      const bad = failedBy[k] ? `<small class="upd-bad" data-part="${esc(k)}"></small>` : '';
      return `<div class="st-opt upd-row"><span class="st-opt-text">${esc(name)}<small>${esc(desc)}</small>${bad}</span><span class="upd-ver">${val}${isNew ? ` <span class="upd-new">→ v${esc(lat)}</span>` : ''}</span></div>`;
    }).join('');
    const when = fmtWhen(upd.lastCheck);
    // 1.x 영혼인데 구조판 최신 판이 2.x — 받지 않고 글과 홈페이지 링크만(Task 21). 링크는 Electron 이 기본 브라우저로 넘긴다.
    const re = upd.reinstall;
    const reinstall = re ? `<div class="upd-reinstall">${esc(re.note)}<br><a href="${esc(re.url)}" target="_blank" rel="noreferrer">${esc(re.url)}</a>${re.version ? ` <span class="st-sub">(새 판 v${esc(re.version)})</span>` : ''}</div>` : '';
    const lines = [
      dev ? `<div class="upd-line st-sub">${esc(DEV_NOTE)}</div>` : '',
      upd.checkError ? `<div class="upd-line st-sub bad">확인 실패: ${esc(upd.checkError)}</div>` : '',
      !upd.checkError && upd.lastResult && upd.lastResult.ok === false ? `<div class="upd-line st-sub bad">지난 내려받기 실패: ${esc(upd.lastResult.reason)}</div>` : '',
      `<div class="upd-line st-sub">${when ? `마지막 확인 ${esc(when)}` : '아직 확인하지 않았습니다'}</div>`,
    ].join('');
    host.innerHTML = rows + reinstall + lines;
    for (const el of host.querySelectorAll('.upd-bad')) el.textContent = failedBy[el.dataset.part] || '';
    // 릴리스 노트 첫 5줄 — 텍스트만 넣는다(HTML 로 해석하지 않음)
    const h = upd.headline, notes = h && upd.latest?.[h.part]?.notes;
    if (notes) {
      const el = document.createElement('div'); el.className = 'upd-notes';
      el.textContent = String(notes).split(/\r?\n/).slice(0, 5).join('\n').trim();
      if (el.textContent) host.appendChild(el);
    }
  }
  const DEV_NOTE = '개발 폴더에서 실행 중 — git pull로 갱신';
  async function loadUpdate() {
    try { const r = await fetch('/api/update'); upd = r.ok ? await r.json() : null; } catch { upd = null; }
    notice(); if (open) renderUpdate();
  }
  /** 첫 실행 한 줄 고지(1회) — 하루 한 번 확인한다는 사실과 끄는 곳.
   *  dev 모드(개발 폴더 실행)에서는 고지도 하지 않고 1회 표시도 쓰지 않는다 — 설치본에서 처음 볼 때 나와야 한다. */
  function notice() {
    if (!upd || upd.enabled === false || upd.mode === 'dev') return;
    try { if (localStorage.getItem('iris.update.noticed')) return; localStorage.setItem('iris.update.noticed', '1'); } catch { return; }
    Notify.push({ title: '업데이트 확인', sub: '하루 한 번 새 판과 공지를 확인합니다 — 설정에서 끌 수 있습니다', status: 'idle', force: true });
  }
  /** 데몬의 {type:'update', …} 방송. info 가 실려 오면 그대로 갈아 끼우고, 내려받기 진행은 단추 글만 바꾼다. */
  let offering = false; // 대화가 띄운 적용 확인이 떠 있는 동안
  function onUpdate(m) {
    if (m.info) { upd = m.info; updBusy = false; }
    else if (m.phase === 'download' && upd) upd.applying = { part: m.part, index: m.index || 1, count: m.count || 1, received: m.received, total: m.total };
    if (m.phase === 'error' || m.phase === 'ready' || m.phase === 'checked') updBusy = false;
    if (open) renderUpdate();
    window.UpdatePanel?.onUpdate(m); // 업데이트 칸이 열려 있으면 진행 · 준비됨을 따라간다
    // 대화형 업데이트(update-chat): 대화가 "적용 확인을 띄워 달라"고 하면 받아 둔 계획이 있을 때 같은 확인 카드를 띄운다 — 누르는 것은 사용자다. 이미 떠 있으면 또 띄우지 않는다.
    if (m.phase === 'offer' && upd?.plan && upd.mode !== 'dev' && !offering) { offering = true; updAct('confirm-apply').finally(() => { offering = false; }); }
  }
  const setUpdate = (info) => { if (info) { upd = info; notice(); if (open) renderUpdate(); } };
  /** 적용기가 남긴 결과(데몬 hello 의 updateResult) → 토스트 한 개. */
  function showUpdateResult(r) {
    const items = Array.isArray(r?.items) ? r.items : [];
    const okList = items.filter(i => i.ok).map(i => `${(UPD_PART[i.kind] || [i.kind])[0]} v${i.version}`);
    const bad = items.find(i => !i.ok);
    Notify.push({ title: r?.ok && !bad ? '업데이트 완료' : '업데이트 일부 실패', sub: [okList.join(' · '), bad ? `실패: ${(UPD_PART[bad.kind] || [bad.kind])[0]} — ${bad.reason || ''}` : ''].filter(Boolean).join(' / ') || '적용을 마쳤습니다', status: bad ? 'attention' : 'idle', force: true });
  }
  async function updAct(act) {
    if (act === 'check') { updBusy = true; renderUpdate(); try { const r = await fetch('/api/update/check', { method: 'POST' }); upd = r.ok ? await r.json() : upd; if (!r.ok) Dialog.error({ title: '새 판이 있는지 확인하지 못했습니다', message: '새 판 목록을 읽지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.' }); } catch (e) { Dialog.error({ title: '새 판이 있는지 확인하지 못했습니다', message: '인터넷 연결을 확인한 뒤 다시 눌러 주세요.', detail: e.message }); } finally { updBusy = false; renderUpdate(); } return; }
    // 업데이트 단추(2026-11-26 사용자 결정): 누르면 곧바로 받지 않고 **업데이트 칸 + 설명 대화**가 열린다 — 거기서 원하는 것만 체크해 업데이트한다.
    // 지금까지의 길(전부 받아 확인 카드까지)은 칸의 「전부 업데이트」가 그대로 부른다(act 'apply-all'). 칸을 쓸 수 없으면(스크립트 없음) 옛 길로 간다.
    if (act === 'apply' && window.UpdatePanel) { window.UpdatePanel.start(); return; }
    if (act === 'apply' || act === 'apply-all') {
      updBusy = true; renderUpdate();
      let r;
      try { const res = await fetch('/api/update/apply', { method: 'POST' }); r = await res.json().catch(() => ({})); } catch (e) { r = { ok: false, reason: e.message }; }
      updBusy = false; if (r.info) upd = r.info; renderUpdate();
      // 1.x → 2.0 은 실패가 아니라 "새로 설치하세요" 안내다 — 실패 문구를 붙이지 않는다(Task 21).
      if (!r.ok && r.reinstall) { Dialog.alert(`${r.reinstall.note}\n\n${r.reinstall.url}`, { title: '새로 설치해야 하는 판입니다' }); return; }
      if (!r.ok) { Dialog.error({ title: '업데이트하지 못했습니다', message: '대화는 그대로입니다.', detail: r.reason || r.error || '알 수 없는 오류' }); return; }
      // 부품 하나가 걸려도 나머지는 끝까지 간다 — 성공했다고만 말하지 않고 실패한 부품의 사유를 함께 알린다.
      if (!upd?.plan) { if (r.reason) Dialog.alert('바꾸지 못한 부품이 있습니다. 대화는 그대로입니다.', { title: '일부만 바꿨습니다', kind: 'warn', detail: r.reason }); else Dialog.notice('최신 판으로 바꿨습니다.', { sub: '대화는 그대로입니다.', tone: 'ok' }); return; }
      act = 'confirm-apply';
    }
    if (act === 'apply-now' || act === 'confirm-apply') {
      const n = opts.sessionCount?.() ?? 0;
      const kinds = (upd?.plan?.items || []).map(i => `${(UPD_PART[i.kind] || [i.kind])[0]} v${i.version}`).join(' · ');
      // 사실대로(2026-11-26): 전부 종료로 닫힌 대화는 자동으로 다시 열리지 않는다(v2.97 — 「종료됨」 카드의 「여기서 재개」로 잇는다). 옛 문구 "자동으로 다시 열립니다"는 그 전의 동작이었다.
      const msg = `${n ? `대화 ${n}개가 닫힙니다 — 적용 뒤 「여기서 재개」로 이어 갈 수 있습니다. ` : ''}IRIS 창이 잠시 닫혔다 스스로 다시 켜집니다.`;
      if (!(await Dialog.confirm(msg, { title: '받아 둔 새 판을 지금 적용할까요?', tag: kinds, icon: 'download', okLabel: '지금 적용', cancelLabel: '나중에' }))) { renderUpdate(); return; }
      try {
        const res = await fetch('/api/update/apply-now', { method: 'POST' }); const d = await res.json().catch(() => ({}));
        if (!res.ok) { Dialog.error({ title: '새 판을 적용하지 못했습니다', message: '대화는 그대로입니다.', detail: String(d.reason || d.error || res.status) }); return; }
        Notify.push({ title: '업데이트 적용 중', sub: '창이 잠시 닫혔다 다시 열립니다', status: 'idle', force: true });
      } catch (e) { Dialog.error({ title: '새 판을 적용하지 못했습니다', detail: e.message }); }
    }
  }

  let agyInfo = null;
  /** 세션 기본값의 Antigravity 권한 카드(2026-11-25): 목록은 데몬만 준다(화면 쪽 사본 없음 — 데몬이 모르는 값을 고르게 하지 않는다).
   *  목록이 없거나(다시 켜기 전의 옛 데몬) 프로그램이 없는 PC(상태 missing)면 숨긴다. 저장된 값이 목록에 없으면 처음 값(전부 허용)으로 보인다.
   *  상태를 늦게 읽어도(loadAgy) 다시 불러 보이기 · 숨기기를 맞춘다. */
  // 끊긴 세션 이어 열기(세션 기본값 → 다시 켤 때): 환경 변수가 정하고 있으면(데몬 /api/health 의 autoResume.source === 'env') 스위치는 그 값을 보이며 잠기고 안내가 보인다.
  // 아니면 스위치 = 설정의 autoResume(값이 없으면 켬). 데몬 상태를 아직 못 읽었으면 설정 값대로 두었다가 읽은 뒤 다시 맞춘다(init 의 health 읽기).
  function syncAutoResume() {
    const sw = $('#st-autoresume'), note = $('#st-autoresume-env'); if (!sw) return;
    const ar = health?.autoResume, byEnv = ar?.source === 'env';
    sw.checked = byEnv ? !!ar.enabled : cfg.autoResume !== false;
    sw.disabled = byEnv;
    if (note) note.hidden = !byEnv;
  }
  function syncAgyPerm() {
    const grp = $('#st-agy-grp'), sel = $('#st-agy-perm'); if (!grp || !sel) return;
    const list = agents?.antigravity?.permissions;
    grp.hidden = !Array.isArray(list) || !list.length || agyInfo?.state === 'missing';
    if (grp.hidden) return;
    sel.innerHTML = list.map(o => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('');
    sel.value = list.some(o => o.id === cfg.agyPermission) ? cfg.agyPermission : '';
    // 화면 잠금(2026-11-27): 카드는 보이되 고를 수 없다 + 꼬리표 「곧 열립니다」. 저장된 값은 건드리지 않는다(열린 뒤 그대로 쓴다).
    const lock = agyLocked();
    sel.disabled = lock; sel.title = lock ? AGY_SOON_TIP : '';
    const tag = $('#st-agy-soon'); if (tag) tag.hidden = !lock;
  }
  /** 안티그래비티 화면 잠금인가(데몬의 판정 state = locked — daemon/agents/antigravity.lock.mjs). 판정을 아직 못 읽었으면 아니다. */
  const agyLocked = () => agyInfo?.state === 'locked';
  const AGY_SOON = '곧 열립니다', AGY_SOON_TIP = 'Antigravity 는 준비 중입니다. 곧 열립니다.';
  let agyAt = 0;
  async function loadAgy() { agyAt = Date.now(); try { const r = await fetch('/api/antigravity/status'); agyInfo = r.ok ? await r.json() : null; } catch { agyInfo = null; } }
  function renderAccounts() {
    // 패널을 그릴 때마다 30초가 지났으면 다시 묻는다(로그인 · 로그아웃 뒤에도 따라오게 — 코덱스 코드 검토 B)
    if (Date.now() - agyAt > 30000) { const was = JSON.stringify(agyInfo); loadAgy().then(() => { if (open && JSON.stringify(agyInfo) !== was) { renderAccounts(); syncAgyPerm(); renderNav(); } }); }
    loadAccounts();
  }
  // ---- 계정(2026-12-15 사용자 지정): 등록된 계정을 보여 주기만 한다. 추가 · 전환 · 삭제는 대시보드(IRIS Gate)에서만 한다. ----
  // 순서와 상태의 말은 대시보드와 같은 함수(IrisGate.registered)에서 온다 — 여기서 따로 판정하지 않는다.
  let accountsRequest = 0, accountsHtml = '';
  async function loadAccounts() {
    const request = ++accountsRequest; let groups = null;
    try { groups = await window.IrisGate?.registered(); } catch {}
    if (request !== accountsRequest) return;
    const host = $('#st-accounts'); if (!host) return;
    const row = (a) => `<div class="st-opt acct-row"><span class="st-opt-text"><span class="acct-mail" title="${esc(a.email)}">${esc(a.email)}</span><small>${esc(a.plan || '구독제 미확인')}</small></span>`
      + `<span class="acct-tags">${a.status ? `<span class="mod-tag warn">${esc(a.status)}</span>` : ''}${a.inUse ? '<span class="mod-tag on">사용 중</span>' : ''}</span></div>`;
    const card = (g) => `<section class="st-grp"><h3 class="st-h-row"><span class="chip ${g.agent}">${esc(g.title)}</span><span class="acct-count">${g.locked ? '곧 열립니다' : `${g.accounts.length}개`}</span></h3>`
      + (g.locked ? '' : g.accounts.map(row).join('') || '<p class="st-hint">등록된 계정이 없습니다.</p>') + '</section>';
    const html = groups?.length ? groups.map(card).join('') : '<section class="st-grp"><p class="st-hint">계정 정보를 읽지 못했습니다. 잠시 뒤 다시 열어 주세요.</p></section>';
    if (html !== accountsHtml) { host.innerHTML = html; accountsHtml = html; }
    accountsSum = groups?.length ? `등록된 계정 ${groups.reduce((n, g) => n + g.accounts.length, 0)}개` : '등록된 계정 보기';
    renderNav();
  }
  // ---- 정보(만든 사람) 대화상자 — 값은 전부 데몬 /api/health 의 about(원천 = package.json). 데몬이 아직 없으면 화면 쪽 기본값. ----
  const ABOUT_DEF = { name: 'IRIS', version: '—', author: 'Sejun Ham (함세준)', homepage: 'https://feynman520.github.io/card/#home', license: 'MIT', since: '2026-09-08', motto: '해결은 에이전트가, 정의는 우리가.' };
  function about() {
    const a = { ...ABOUT_DEF, ...(health?.about || {}) };
    const card = a.homepage.replace(/^https?:\/\//, '').replace(/\/?#.*$/, '');
    const html = `<div class="about">
      <div class="about-head"><span class="about-mark" aria-hidden="true">${$('#mark-slot').innerHTML}</span><span class="about-name">${esc(BRAND.name)}</span></div>
      <p class="about-motto">“${esc(a.motto)}”</p>
      <dl class="about-grid">
        <dt>만든 사람</dt><dd>${esc(a.author)}</dd>
        <dt>처음 만든 날</dt><dd>${esc(a.since)}</dd>
        <dt>명함</dt><dd><a href="${esc(a.homepage)}" target="_blank" rel="noreferrer">${esc(card)}</a></dd>
        <dt>버전</dt><dd>${esc(a.version)}${health?.pid ? ` <span class="about-dim">· 데몬 pid ${esc(health.pid)}</span>` : ''}</dd>
        <dt>영혼 폴더</dt><dd><code>${esc(health?.root || '')}</code></dd>
        <dt>허가서</dt><dd>${esc(a.license)} <span class="about-dim">· © ${esc(String(a.since).slice(0, 4))} ${esc(a.author.replace(/\s*\(.*\)$/, ''))}</span></dd>
      </dl></div>`;
    return Dialog.info({ title: '정보', html, wide: true });
  }
  const koName = (s) => (String(s || '').match(/\(([^)]+)\)\s*$/) || [])[1] || s; // 'Sejun Ham (함세준)' → '함세준'
  function applyMaker() { $('#maker').textContent = `v${health?.version || '—'} · ${koName(health?.about?.author || ABOUT_DEF.author)}`; }
  /** p = 열 묶음(없으면 마지막으로 본 묶음). 예: 헤더 모듈 버튼이 멈춘 모듈을 보여 줄 때 show('mods'). */
  function show(p) { if (!open) opts.onShow?.(); open = true; $('#settings').hidden = false; $('#btn-settings').classList.add('active'); if (PANES.includes(paneOf(p))) pane = paneOf(p); showPane(pane); renderPanel(); }
  function hide() { open = false; $('#settings').hidden = true; $('#btn-settings').classList.remove('active'); destroyPreviews(); }
  function pick(patch) { Object.assign(cfg, patch); applyAll(); const sent = save(); renderPanel(); opts.onChange?.(cfg); sent.then(() => opts.onChange?.(cfg)); } // onChange 두 번: 화면은 바로, 데몬에 적힌 뒤 한 번 더(데몬이 준 한 장을 다시 읽는 쪽을 위해)

  function init(o) {
    opts = o || {};
    load(); applyAll();
    $('#btn-settings').onclick = () => (open ? hide() : show());
    $('#st-close').onclick = hide;
    // 오른쪽 목차(v2.87): 아이콘은 icons.js 이름만(이모지 0)
    for (const el of document.querySelectorAll('#st-nav [data-icon]')) el.innerHTML = Icons.svg(el.dataset.icon, 17);
    for (const el of document.querySelectorAll('#st-nav .st-nav-i')) el.title = el.querySelector('.st-nav-t').firstChild.textContent.trim(); // 좁은 창(아이콘만)에서도 이름이 보이게
    $('#st-nav').addEventListener('click', (e) => { const b = e.target.closest('.st-nav-i[data-pane]'); if (b) showPane(b.dataset.pane); });
    $('#settings').addEventListener('click', (e) => {
      const t = e.target.closest('#st-themes [data-theme]'); if (t) return pick({ theme: t.dataset.theme });
      const s = e.target.closest('#st-stages [data-stage]'); if (s) return pick({ stage: s.dataset.stage });
    });
    $('#st-density').addEventListener('input', (e) => { cfg.density = Number(e.target.value); $('#st-density-v').textContent = Math.round(cfg.density * 100) + '%'; applyStage(); });
    $('#st-density').addEventListener('change', save);
    $('#st-remeasure').addEventListener('click', () => { IrisStars.calibrate().then((st) => { if (open) renderStage(st); }); renderStage(IrisStars.status()); });
    $('#st-fps').addEventListener('click', (e) => { const chip = e.target.closest('.st-chip[data-fps]'); if (!chip) return; IrisStars.configure({ profile: { fps: Number(chip.dataset.fps), dprCap: 1 } }); renderStage(IrisStars.status()); });
    $('#st-pause').addEventListener('change', (e) => pick({ pauseWhenDim: e.target.checked }));
    $('#st-perm').addEventListener('change', (e) => pick({ permission: e.target.value }));
    $('#st-approval').addEventListener('change', (e) => pick({ approval: e.target.value }));
    $('#st-sandbox').addEventListener('change', (e) => pick({ sandbox: e.target.value }));
    $('#st-agy-perm').addEventListener('change', (e) => pick({ agyPermission: e.target.value }));
    $('#st-autoresume')?.addEventListener('change', (e) => pick({ autoResume: e.target.checked })); // 끊긴 세션 이어 열기 — 다음에 켤 때부터 적용(데몬이 시작할 때 읽는다)
    $('#st-notify').addEventListener('change', (e) => pick({ notifyDone: e.target.checked }));
    $('#st-notify-os').addEventListener('change', (e) => { if (e.target.checked) Notify.requestOs(); pick({ notifyOs: e.target.checked }); });
    $('#st-notify-test').onclick = () => Notify.preview();
    // 플래너(설계 조각 ⑧): 스위치 여덟 줄 · 몇 분 전 · 시각 둘 · 잠시 조용히 · 수첩 폴더
    for (const [id, k] of Object.entries(PL_SW)) $('#' + id)?.addEventListener('change', (e) => pick({ [k]: e.target.checked }));
    $('#st-pl-lead')?.addEventListener('click', (e) => { const b = e.target.closest('[data-lead]'); if (b && !b.disabled) pick({ plannerStartMin: Number(b.dataset.lead) }); });
    for (const [id, k] of [['st-pl-morning-at', 'plannerMorningAt'], ['st-pl-evening-at', 'plannerEveningAt']]) $('#' + id)?.addEventListener('change', (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) pick({ [k]: e.target.value }); else renderPlanner(); });
    $('#st-pl-quiet')?.addEventListener('click', (e) => { const b = e.target.closest('[data-quiet]'); if (b && !b.disabled) setQuiet(b.dataset.quiet); });
    $('#st-pl-folder')?.addEventListener('click', openPlannerFolder);
    fetch('/api/agents').then(r => r.json()).then((a) => { agents = a; if (open) renderPanel(); }).catch(() => {});
    // 안티그래비티 판정을 켤 때 한 번 미리 읽어 둔다(2026-11-27) — 화면 잠금인 PC 에서 설정을 처음 열 때부터 「곧 열립니다」로 보이게(늦게 읽어 잠깐 고를 수 있어 보이지 않게)
    loadAgy().then(() => { if (open) { renderAccounts(); syncAgyPerm(); renderNav(); } }).catch(() => {});
    $('#st-mods').addEventListener('click', (e) => { const b = e.target.closest('button[data-act]'); if (!b) return; modAct(b.closest('[data-mod]').dataset.mod, b.dataset.act); });
    $('#st-mods').addEventListener('change', (e) => { const box = e.target.closest('input[data-grant]'); if (box) setGrant(box); });
    // 업데이트(v2.58): 절 머리 단추 하나 + 하루 1회 스위치. 상태는 데몬이 준다(웹소켓 방송은 main.js 가 onUpdate 로 넘긴다).
    window.UpdateChatView?.init(); // 「대화로 업데이트」 단추(app/update-chat.js)
    // 「적용 (받아 둠)」도 업데이트 칸을 연다(단추는 하나의 흐름으로 — 칸에서 고른 것만 적용한다). 받아 둔 것이니 설명 대화는 또 열지 않는다. 칸이 없으면 지금까지처럼 확인 카드로.
    $('#st-update-act').addEventListener('click', (e) => { const act = e.currentTarget.dataset.act; if (!act) return; if (act === 'apply-now' && window.UpdatePanel) return window.UpdatePanel.start({ chat: false }); updAct(act); });
    // 하루 한 번 새 판 · 공지 확인(2026-11-30): 끌 때는 바로 끄지 않고 묻는 창을 먼저(app/notice-band.js askOff — 끄면 설치 번호를 지우고, 고르면 서버의 기록도 지워 달라고 한다).
    // 묻는 동안 스위치는 켜진 채로 둔다 — 「취소」면 그대로, 「끄기」면 데몬이 준 값으로 다시 그린다. 켤 때는 지금까지의 길(/api/update/settings).
    $('#st-update-auto').addEventListener('change', async (e) => {
      const on = e.target.checked;
      if (!on && window.NoticeBand?.askOff) {
        e.target.checked = true;
        try { await window.NoticeBand.askOff(); } catch (err) { Dialog.notice('설정을 바꾸지 못했습니다.', { sub: err.message }); }
        renderUpdate();
        return;
      }
      try { const r = await fetch('/api/update/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: on }) }); if (r.ok) upd = await r.json(); }
      catch (err) { Dialog.notice('설정을 바꾸지 못했습니다.', { sub: err.message }); }
      renderUpdate();
    });
    $('#st-sent')?.addEventListener('click', () => { window.NoticeBand?.showSent(); }); // 「보낸 내용 보기」: 이 PC 가 실제로 보낸 것(설치 번호 · 판 · 보낸 날)을 그대로
    loadUpdate();
    $('#st-tutorial')?.addEventListener('click', () => { hide(); window.Tutorial?.open({ replay: true }); }); // v2.90
    $('#maker').onclick = about;
    applyMaker();
    fetch('/api/health').then(r => r.json()).then(async (h) => { health = h; applyMaker(); loadLimits(); await pullServer(); applyAll(); if (open) syncAutoResume(); opts.onChange?.(cfg); }).catch(() => {});
    window.addEventListener('iris:gate-change', loadLimits);
    window.addEventListener('iris:gate-change', () => { if (open && pane === 'account') loadAccounts(); });
    loadLimits(); setInterval(loadLimits, 60000);
  }
  return { init, show, hide, about, showPane, setUpdate, confirmApply: () => updAct('confirm-apply'), updateAll: () => updAct('apply-all'), /* 업데이트 칸이 쓴다: 받아 둔 것의 확인 카드 · 지금까지의 "전부" 길 */ pane: () => pane, isOpen: () => open, get: () => cfg, health: () => health, refreshModules: () => { if (open) renderMods(); }, installModule: (name) => modAct(name, 'install'), isInstalling: (name) => installing.has(name), onUpdate, showUpdateResult, applyRemote, resync };
})();
