// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
/* IRIS 클라이언트: 레일(작업목록) · 무대(별의 구 / 대화 / 터미널) · 도크(폴더 → 에이전트·모델·사고깊이 → 요청).
   터미널 방식 그대로: 사용자가 조합을 고르고 세션을 열면 그 세션에서 쭉 쓴다. 자동 판정 없음. */
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const STATUS_KO = { busy: '작업 중', idle: '대기', attention: '확인 필요', exited: '종료됨', dead: '재개 가능', orphan: '외부 소유', delegated: '보조 작업 중', waiting: '보조 응답 대기' };
  /** 겉보기 상태(v2.40, 2026-09-11): 데몬 상태가 '대기'인데 살아 있는 보조(서브에이전트)가 있으면 초록으로 그리지 않는다.
   *  running이 하나라도 있으면 'delegated'(보라 고리), running은 없고 quiet(60초 조용, 완료 미확정)만 남았으면 'waiting'(노란 고리, v2.40.1 — 조용하다고 끝난 게 아니다).
   *  데몬 상태(rec.status)는 터미널 화면 판정·Esc 중단에 묶여 있어 손대지 않고, 점·글자만 이 값으로 그린다. */
  // 배경 작업(v2.80, 2026-10-07): 데몬이 {type:'bg'} 로 주는 아직 안 끝난 배경 명령·감시(코덱스 위임 포함). 메인·보조가 쉬어도 이게 남으면
  // 초록(완료)이 아니라 'delegated'(파란 도는 고리 · "배경 작업 중 ⁺N")로 그린다 — 사용자 신고 "아직 안 끝났는데 초록불".
  const bgMap = new Map();
  const bgN = (id) => (bgMap.get(id) || []).length;
  const liveN = (id) => SubPanel.alive(id) + bgN(id); // 살아 있는 일 = 보조(running+quiet) + 배경 작업
  // 무엇이 몇 분째 도는지(v2.81, 2026-10-07 사용자 신고 "끝났는데 핀이 돌아 헷갈린다"): 툴팁·대화 아래 띠가 쓰는 한 줄씩.
  const bgLines = (id) => (bgMap.get(id) || []).map(b => {
    const min = Math.max(0, Math.floor((Date.now() - (Date.parse(b.t) || Date.now())) / 60000));
    return `${b.kind === 'monitor' ? '감시' : '배경 명령'} · ${b.desc || b.id} · ${min}분째`;
  });
  const viewStatus = (s) => (s.status !== 'idle' ? s.status : (SubPanel.running(s.id) || bgN(s.id)) ? 'delegated' : SubPanel.alive(s.id) ? 'waiting' : 'idle');
  const statusText = (s) => {
    const v = viewStatus(s);
    if (v === 'delegated') return `${SubPanel.running(s.id) ? STATUS_KO.delegated : '배경 작업 중'} ⁺${liveN(s.id)}`;
    return v === 'waiting' ? `${STATUS_KO[v]} ⁺${SubPanel.alive(s.id)}` : (STATUS_KO[v] || v);
  };
  const AGENT_KO = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };
  let sessions = [], current = null, ws = null, term = null, fit = null, mode = 'chat', AGENTS = null, ACCT = null, AGY = null;
  let folder = null;                 // 새 요청 모드에서 고른 폴더
  let setupMode = 'new';             // 'new' = 새 세션 조합 / 'switch' = 열린 세션의 조합 바꾸기
  let renaming = null;               // 이름 바꾸는 중 { id, cancel } — 그동안 render()가 목록·머리 제목을 다시 그리지 않는다(v2.85)
  // 단추로 여는 대화(quickStart, 2026-11-26): 진행 중 잠금 · 보관한 입력창 글(여러 번이면 쌓임 — 나중 것부터 되돌린다) · 만들었지만 아직 목록에 없는 대화(목록에 나타나면 연다)
  // sending = 입력창의 보내기(submit)가 답을 기다리는 중 — 그동안은 단추로 여는 대화를 시작하지 않고, 그 반대도 같다(보내기는 답이 오면 입력창을 통째로 비우므로 둘이 겹치면 글이 엇갈린다)
  let quickBusy = false, sending = false, wantSel = null; const stashes = [];
  const sel = loadSel();             // { agent, model:{claude,codex}, effort:{claude,codex}, readOnly }
  const api = async (method, path, body) => {
    const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if(r.status===409 && j.confirmCopy && !body?.confirmCopy && method==='POST'){
        if(await Dialog.confirm(j.error, { title:'코덱스 대화를 이어갈까요?', okLabel:'사본으로 이어가기' }))
          return api(method,path,{...body,confirmCopy:true,sourceId:j.sourceId,revision:j.revision});
        throw new Error('대화 사본을 만들지 않았습니다. 원본은 그대로 있습니다.');
      }
      if(j.gateReason)window.IrisGate?.open();
      throw Object.assign(new Error(j.error || r.statusText),{gateReason:j.gateReason});
    }
    return j;
  };
  const shortPath = (p) => p.split(/[\\/]/).filter(Boolean).slice(-1)[0] || p;
  const cur = () => sessions.find(s => s.id === current) || null;
  const PERM_KO = { bypassPermissions: '전부 허용', acceptEdits: '편집 자동 허용', auto: '자동', dontAsk: '묻지 않음', manual: '매번 묻기', plan: '계획만', never: '승인 없음', 'on-request': '필요 시 승인', 'read-only': '읽기 전용', 'workspace-write': '작업 폴더 쓰기', 'danger-full-access': '전체 접근' };
  const permText = (r) => [r.permission, r.approval, r.sandbox].filter(Boolean).map(k => PERM_KO[k] || k).join(' · ');
  // 사고 깊이 칸이 없는 에이전트(안티그래비티 — 깊이는 모델 이름에 들어 있음)는 빈 깊이를 적지 않는다. 클로드 · 코덱스는 늘 깊이가 있어 그대로.
  let lastContext = null;
  function effortText(s, meta) {
    if (s.agent !== 'codex') return s.effort || '';
    const selected = s.effort || '기본값';
    if (!meta?.effort || !meta.effortAt || meta.effortAt < (s.pidAt || 0)) return '선택 ' + selected + ' · 기록 대기';
    return (meta.effort === s.effort ? '' : '선택 ' + selected + ' · ') + '실제 ' + meta.effort;
  }
  const label = (r) => r ? `${AGENT_KO[r.agent] || r.agent} ${r.modelLabel || r.model}${r.agent === 'codex' || r.effort ? ` · ${effortText(r, lastContext?.id === r.id ? lastContext.meta : null)}` : ''}${permText(r) ? ' · ' + permText(r) : ''}` : '';

  IrisStars.mount($('#iris'));
  Transcript.mount($('#chat'));

  // ---------- 조합 선택 상태(마지막 선택 기억) ----------
  // 세팅 진행 막대(v2.65, 가이드 v14 0-6): 데몬이 _agent\setup\setup-progress.json 을 읽어 보낸다. 없으면 숨김, 전부 끝나면 잠시 보이고 숨김.
  let setupHideTimer = null;
  function renderSetup(p) {
    const bar = document.getElementById('setup-bar'); if (!bar) return;
    clearTimeout(setupHideTimer);
    if (!p || !p.total) { bar.hidden = true; return; }
    const st = { pending: '·', running: '▶', done: '✓', skipped: '–', blocked: '!' };
    document.getElementById('sb-title').textContent = p.title || 'IRIS 세팅';
    document.getElementById('sb-count').textContent = `${p.done}/${p.total} · ${p.pct}%`;
    document.getElementById('sb-fill').style.width = `${p.pct}%`;
    document.getElementById('sb-fill').className = 'sb-fill' + (p.blocked ? ' blocked' : p.complete ? ' complete' : '');
    document.getElementById('sb-steps').innerHTML = p.stages.map((s) => `<span class="sb-step ${s.status}" title="${esc(s.note || '')}">${st[s.status] || '·'} ${esc(s.label)}</span>`).join('');
    const now = document.getElementById('sb-now');
    now.textContent = p.blocked ? `멈춤: ${p.blocked.label}${p.blocked.note ? ` — ${p.blocked.note}` : ''}` : p.complete ? '세팅이 모두 끝났습니다.' : p.current ? `지금: ${p.current.label}` : '다음 단계를 기다리는 중';
    bar.hidden = false;
    if (p.complete) setupHideTimer = setTimeout(() => { bar.hidden = true; }, 5 * 60 * 1000);
  }
  function loadSel() { try { const s = JSON.parse(localStorage.getItem('iris.sel') || 'null'); if (s && s.model && s.effort) return { permission: '', approval: '', sandbox: '', ...s }; } catch {} return { agent: 'claude', model: { claude: 'opus', codex: 'gpt-6.2-sol' }, effort: { claude: 'high', codex: 'medium' }, permission: '', approval: '', sandbox: '' }; }
  function saveSel() { try { localStorage.setItem('iris.sel', JSON.stringify(sel)); } catch {} }
  // 새 세션 기본 에이전트 = 설치기가 고른 주도 에이전트(사용자가 한 번이라도 고르기 전까지만). 코덱스만 로그인한 PC 가 클로드로 서지 않게(2026-09-19).
  // v2.90: 에이전트 목록(/api/agents)보다 hello 가 먼저 오면 AGENTS 가 아직 null — 예전엔 여기서 오류가 나 hello 처리 전체가 멈췄다
  // (코덱스가 주도인 설치에서 목록·튜토리얼이 안 그려짐). 목록이 오면 그때 적용한다.
  let pendingLead = null;
  function applyLeadAgent(h) {
    const lead = h && h.leadAgent;
    if (!AGENTS) { if (lead) pendingLead = h; return; }
    let saved = null; try { saved = localStorage.getItem('iris.sel'); } catch {}
    if (!lead || saved || !AGENTS[lead] || sel.agent === lead) return;
    sel.agent = lead; renderSetup();
  }
  const flushLead = () => { if (pendingLead && AGENTS) { const h = pendingLead; pendingLead = null; applyLeadAgent(h); } };
  // 권한 기본값은 설정(⚙ → 권한 기본값)에서 온다
  // 안티그래비티의 사고 깊이가 없는 모델(Orchestrator — 목록의 efforts 가 빈 줄)은 깊이를 보내지 않는다 — 기억해 둔 깊이는 다른 모델로 돌아올 때 쓴다.
  // 클로드 · 코덱스는 예전 그대로(저장된 깊이를 보낸다 — 데몬이 정리한다).
  const effortFor = (agent) => { const m = agent === 'antigravity' ? AGENTS?.[agent]?.models?.find((x) => x.id === sel.model[agent]) : null; return (m && Array.isArray(m.efforts) && !m.efforts.length) ? '' : sel.effort[agent]; };
  function currentSel() { const st = Settings.get(); return { agent: sel.agent, model: sel.model[sel.agent], effort: effortFor(sel.agent), permission: sel.agent === 'claude' ? (st.permission || '') : sel.agent === 'antigravity' ? (st.agyPermission || '') : '', approval: sel.agent === 'codex' ? (st.approval || '') : '', sandbox: sel.agent === 'codex' ? (st.sandbox || '') : '' }; }
  const fill = (el, list, val) => { el.innerHTML = list.map(o => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join(''); el.value = val ?? ''; };
  const AGENT_NAME = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };
  // v2.96.2(2026-10-27 사용자 결정, 옛 v2.76 한 줄 안내 대체): 입력창 위 긴 안내 글은 없앴다. 프로그램이 없거나 계정이 0개인
  // 에이전트 버튼은 **비활성**(누를 수 없음) + 마우스를 올리면 짧은 말풍선. 고른 쪽이 꺼지면 켜진 쪽으로 옮긴다. 둘 다 꺼지면 막지 않는다(할 수 있는 게 없어짐).
  // 판정 · 말풍선 글은 app/agent-gate.js(순수 함수 — 화면 없이 검사한다, 2026-11-27): 단추마다 꺼진 까닭 = AgentGate.off, 그 에이전트 하나의 실제 상태 = AgentGate.block.
  // "모두 꺼졌으면 막지 않는다"는 클로드 · 코덱스 둘만으로 셈하고, 안티그래비티는 데몬이 따로 보내는 판정(AGY)으로만 끈다 — 화면 잠금(state = locked)이 다른 판정보다 먼저다.
  const agentOff = () => AgentGate.off(AGENTS, ACCT, AGY);
  // 단추로 여는 대화(quickStart)용 — 위 "모두 꺼졌으면 막지 않는다" 예외 없이 그 에이전트 하나의 실제 상태만 본다(없는 계정 · 없는 프로그램 · 잠긴 에이전트로 대화를 만들지 않게).
  // 계정 수를 모르는 PC(영수증 없음 = accounts null)는 판단하지 않는다 = 막지 않는다.
  const agentBlock = (k) => AgentGate.block(k, AGENTS, ACCT, AGY);
  const lockedNotice = (sub = '') => Dialog.notice(AgentGate.LOCK_TIP, { sub, tone: 'info' });
  /** 터미널 연결이 끊긴 대화의 알림(2026-12-03 — 데몬이 같은 카드에서 다시 열었거나 「종료됨」으로 남긴 뒤에 온다). 말풍선 하나, 고를 것은 없다. */
  function dropNotice(m) {
    const s = sessions.find(x => x.id === m.id); const name = s ? (s.title || shortPath(s.cwd)) : '';
    const head = name ? `「${name}」 대화의 연결이 끊겨` : '대화의 연결이 끊겨';
    if (m.resumed) Dialog.notice(`${head} 다시 열었습니다.`, { sub: m.busy ? '하던 일은 멈췄습니다. 이어서 할 일을 다시 말해 주세요.' : '대화 내용은 그대로입니다.', tone: m.busy ? 'warn' : 'info' });
    else Dialog.notice(`${head} 닫혔습니다.`, { sub: m.why === 'no-record' ? '첫 요청이 전해지기 전이었습니다. 새 대화로 다시 시작해 주세요.' : '「여기서 재개」를 누르면 같은 대화를 이어 엽니다.', tone: 'warn' });
  }
  function agentOffHelp(b) {
    if (b.classList.contains('locked')) { lockedNotice(); return; }
    const [name, ...why] = String(b.title || '').split(' · ');
    Dialog.error({ title: `${name || '이 에이전트'}를 지금 쓸 수 없습니다`, message: why.join(' · ') || 'IRIS Gate에서 계정을 확인해 주세요.', retryLabel: '계정 확인' })
      .then((go) => { if (go) window.IrisGate?.open(); });
  }
  function renderSetup() {
    if (!AGENTS) return;
    const off = agentOff();
    for (const b of document.querySelectorAll('.seg-agent .seg-btn')) {
      // 안티그래비티 단추는 데몬의 판정(AGY)을 받은 뒤에 보인다 — 잠긴 PC 에서 단추가 잠깐 켜졌다 꺼지지 않게(2026-11-27). 판정은 hello 와 GET /api/antigravity/status 로 곧바로 온다.
      const k = b.dataset.agent; b.hidden = !AGENTS[k] || (k === 'antigravity' && !AGY);
      const lock = off[k] === 'locked';
      // disabled 속성 대신 aria-disabled + 누름 무시: disabled 버튼은 마우스 사건을 안 받아 말풍선이 안 뜰 수 있다
      b.setAttribute('aria-disabled', off[k] ? 'true' : 'false'); b.classList.toggle('no-account', !!off[k] && !lock); b.title = off[k] ? AgentGate.tip(k, off[k]) : '';
      // 화면 잠금: 보이지만 눌리지 않음 + 꼬리표 「곧 열립니다」(CSS 가 data-tag 를 단추 옆에 그린다). 흐리게 만드는 no-account 는 쓰지 않는다 — 꼬리표가 읽혀야 한다.
      b.classList.toggle('locked', lock); if (lock) b.dataset.tag = AgentGate.LOCK_TAG; else delete b.dataset.tag;
    }
    if (!AGENTS[sel.agent] || (off[sel.agent] && setupMode !== 'switch')) { const on = Object.keys(AGENTS).find(k => !off[k]); if (on && on !== sel.agent) { sel.agent = on; saveSel(); } }
    const a = AGENTS[sel.agent];
    // 옛 값(안티그래비티: 모델 칸에 정확한 이름이 통째로 — gemini-4-argon-high)은 「모델 + 사고 깊이」로 옮겨 읽는다
    const legacy = a.models.find(m => m.id === sel.model[sel.agent]) ? null : a.models.find(m => m.actuals && Object.values(m.actuals).includes(sel.model[sel.agent]));
    if (legacy) sel.effort[sel.agent] = Object.keys(legacy.actuals).find(e => legacy.actuals[e] === sel.model[sel.agent]);
    // 고를 수 없는 줄(disabled — 연결된 계정이 못 쓰는 모델, 이름만 흐리게 보인다 · 2026-12-11)이 골라져 있으면 기본 모델로 옮긴다(데몬 normalize 와 같은 규칙)
    const usable = (m) => (m && !m.disabled ? m : null);
    const model = usable(legacy) || usable(a.models.find(m => m.id === sel.model[sel.agent])) || a.models.find(m => m.id === a.default.model) || a.models.find(m => !m.disabled) || a.models[0];
    const efforts = model.efforts || a.efforts;
    let effort = efforts.includes(sel.effort[sel.agent]) ? sel.effort[sel.agent] : (a.efforts.slice(0, a.efforts.indexOf(sel.effort[sel.agent]) + 1).reverse().find(e => efforts.includes(e)) || a.default.effort);
    // 코덱스에서 사라진 선택은 사용자가 직접 다시 고를 때까지 유지한다.
    const unavailable = sel.agent === 'codex' && sel.effort.codex && !efforts.includes(sel.effort.codex);
    if (unavailable) effort = sel.effort.codex;
    else if (sel.agent === 'codex' && !efforts.length) effort = '';
    // 사고 깊이가 모델 이름에 드는 목록(actuals — 안티그래비티): 맞춘 깊이는 반드시 그 모델이 가진 것으로(데몬 normalize 와 같은 규칙 — 기본 이하에서 가장 높은 것 → 가장 낮은 것)
    if (model.actuals && efforts.length && !efforts.includes(effort)) effort = a.efforts.slice(0, a.efforts.indexOf(a.default.effort) + 1).reverse().find(e => efforts.includes(e)) || efforts[0];
    if (sel.model[sel.agent] !== model.id || sel.effort[sel.agent] !== effort) {
      sel.model[sel.agent] = model.id; sel.effort[sel.agent] = effort; saveSel();
    }
    for (const b of document.querySelectorAll('.seg-agent .seg-btn')) b.classList.toggle('active', b.dataset.agent === sel.agent);
    const sm = $('#sel-model'); sm.innerHTML = a.models.map(m => `<option value="${esc(m.id)}"${m.disabled ? ' disabled title="연결된 계정으로는 쓸 수 없는 모델입니다"' : ''}>${esc(m.label)}</option>`).join(''); sm.value = sel.model[sel.agent];
    const se = $('#sel-effort'); se.innerHTML = efforts.map(e => `<option value="${esc(e)}">${esc(e)}</option>`).join(''); se.value = sel.effort[sel.agent];
    if (unavailable) {
      const missing = new Option(effort + ' 사용 불가 · 다시 선택', effort, true, true);
      missing.disabled = true;
      se.prepend(missing);
      if (!efforts.length) se.add(new Option('추론 강도 지정 안 함', ''));
      se.value = effort;
    }
    se.hidden = !efforts.length && !unavailable;
    se.title = unavailable ? '선택한 강도를 지원하지 않습니다. 다시 선택해 주세요.' : '추론 강도';
    const s = cur();
    // 세션 모드에서는 조합 줄을 감춘다. 입력창의 조합 아이콘을 누르면 '이어가기' 모드로 나타난다.
    $('#setup').hidden = !!s && setupMode !== 'switch';
    $('#setup').classList.toggle('switching', setupMode === 'switch');
    $('#btn-folder').hidden = setupMode === 'switch';
    $('#setup-apply').hidden = setupMode !== 'switch'; $('#setup-cancel').hidden = setupMode !== 'switch';
    $('#btn-tune').hidden = !s; $('#btn-tune').classList.toggle('active', setupMode === 'switch');
  }
  document.querySelectorAll('.seg-agent .seg-btn').forEach(b => b.onclick = () => { if (b.getAttribute('aria-disabled') === 'true') { agentOffHelp(b); return; } sel.agent = b.dataset.agent; saveSel(); renderSetup(); });
  $('#sel-model').onchange = (e) => { sel.model[sel.agent] = e.target.value; saveSel(); renderSetup(); };
  $('#sel-effort').onchange = (e) => { sel.effort[sel.agent] = e.target.value; saveSel(); };
  $('#btn-tune').onclick = () => {
    const s = cur(); if (!s) return;
    if (setupMode === 'switch') { setupMode = 'new'; renderSetup(); return; }
    setupMode = 'switch'; sel.agent = s.agent; sel.model[s.agent] = s.model; sel.effort[s.agent] = s.effort; renderSetup(); $('#sel-model').focus();
  };
  $('#setup-cancel').onclick = () => { setupMode = 'new'; renderSetup(); };
  function effortProblem(c) {
    if (c.agent !== 'codex' || !c.effort) return '';
    const table = AGENTS?.codex;
    const row = table?.models.find(m => m.id === c.model);
    if (row && (row.efforts || table.efforts).includes(c.effort)) return '';
    return `선택한 모델에서 추론 강도 ${c.effort}를 사용할 수 없습니다. 모델이나 추론 강도를 다시 선택해 주세요.`;
  }
  $('#setup-apply').onclick = async () => {
    const s = cur(); if (!s) return; const c = currentSel();
    const problem = effortProblem(c);
    if (problem) { await Dialog.notice(problem); return; }
    // 화면 잠금: 바꾸기 화면에서는 고른 에이전트가 스스로 옮겨지지 않으므로(위 renderSetup 의 예외) 잠긴 Antigravity 로의 제출을 여기서 막는다 — 데몬에 보내지 않는다
    if (agentBlock(c.agent) === 'locked') { lockedNotice('대화는 그대로입니다.'); return; }
    const to = `${AGENT_KO[c.agent]} ${$('#sel-model').selectedOptions[0]?.textContent}${c.effort ? ` · ${c.effort}` : ''}`;
    const cross = c.agent !== s.agent;
    if (!cross && !s.sessionId) { await Dialog.notice('첫 메시지를 보낸 뒤에 바꿀 수 있습니다.'); return; }
    const msg = cross
      ? `다른 에이전트라 같은 대화를 그대로 잇지는 못합니다. 지금까지의 대화를 글로 묶어(최근 8천 자) 새 ${AGENT_KO[c.agent]} 대화의 첫 요청으로 넘깁니다.`
      : '같은 대화를 다시 엽니다. 지금 하던 작업이 있으면 멈춥니다.';
    if (!(await Dialog.confirm(msg, { title: cross ? '에이전트를 바꿀까요?' : '모델을 바꿀까요?', tag: cross ? `${AGENT_KO[s.agent]} → ${to}` : to, icon: 'refresh', okLabel: '바꾸기' }))) return;
    try {
      await api('POST', `/api/sessions/${s.id}/switch`, { agent: c.agent, model: c.model, expectModel: expectOf(c), effort: c.effort, permission: c.permission, approval: c.approval, sandbox: c.sandbox });
      setupMode = 'new'; renderSetup(); if (cross) { Transcript.clear(); setTimeout(() => loadTranscript(s.id), 1500); }
    } catch (e) { Dialog.error({ title: cross ? '에이전트를 바꾸지 못했습니다' : '모델을 바꾸지 못했습니다', message: '대화는 그대로입니다.', detail: e.message }); }
  };

  // ---------- 연결 ----------
  function connect() {
    ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onopen = () => {
      $('#link-dot').className = 'link-dot ok';
      if (current && current !== 'preview') attach(current);
      window.IrisGate?.onReconnect?.();
    };
    ws.onclose = () => { $('#link-dot').className = 'link-dot bad'; setTimeout(connect, 1500); };
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.type === 'hello') { sessions = m.sessions; if (m.agy) AGY = m.agy; /* agy(2026-11-27) = 안티그래비티 판정(잠겨 있으면 처음부터 locked) — 아래 renderSetup 이 그린다 */ if (m.subs) for (const [id, l] of Object.entries(m.subs)) SubPanel.setList(id, l); bgMap.clear(); if (m.bg) for (const [id, l] of Object.entries(m.bg)) bgMap.set(id, l); if (Array.isArray(m.modules)) setModules(m.modules); if (m.update) Settings.setUpdate(m.update); if (m.updateResult) Settings.showUpdateResult(m.updateResult); renderSetup(m.setup); Handoff.apply(m.handoff); applyLeadAgent(m.handoff); Tutorial.maybeOpen(m.handoff); if (m.mem) MemGauge.onSample(m.mem); window.Planner?.onHello(m.planner); window.NoticeBand?.onHello(m.checkin); Settings.resync(); render();} // resync = 데몬과 (다시) 붙었을 때 그사이 놓친 설정 변화를 다시 읽는다
      else if (m.type === 'shutdown') showQuitting();                                                       // 전부 종료 시작(v2.97) — 어느 창·탭이 시작했든 「종료하는 중」
      else if (m.type === 'mem') MemGauge.onSample(m.s);                                                    // 메모리 계기판(v2.78): 2초마다 실제 RAM·커밋
      else if (m.type === 'setup') renderSetup(m.progress);                                                // 세팅 진행 막대(v2.65)
      else if (m.type === 'handoff') { Handoff.apply(m); Tutorial.maybeOpen(m); }                                                     // 인수 안내 카드(설치 패키지 v2, Task 21)
      else if (m.type === 'gate') window.IrisGate?.onChange();
      else if (m.type === 'gateIssue') window.IrisGate?.onIssue(m);
      else if (m.type === 'update') Settings.onUpdate(m);                                                  // 업데이트(v2.58): 확인 결과·내려받기 진행
      else if (m.type === 'finalize') {                                                                   // 세팅 마무리 자동 실행(v2.60): 시작·결과 토스트
        if (m.phase === 'start') Notify.push({ title: '세팅 마무리를 시작합니다', sub: '세션을 잠시 닫고 마무리 절차를 돌린 뒤 같은 자리에서 이어 엽니다. 복구 문구 창이 뜨면 안내대로 적어 두세요.', status: 'busy', force: true });
        else if (m.phase === 'ready') Notify.push({ title: '세팅 마무리 완료', sub: '세션을 이어 열었습니다. 비서가 나머지 검사와 보고를 계속합니다.', status: 'idle', force: true });
        else if (m.phase === 'pending') Notify.push({ title: '세팅 마무리가 아직 남았습니다', sub: (m.result?.explanation || '') + ' — 10분 뒤 다시 시도합니다.', status: 'attention', force: true });
        else if (m.phase === 'error' || m.phase === 'resume-failed') Notify.push({ title: '세팅 마무리 오류', sub: m.error || '', status: 'attention', force: true });
      }
      else if (m.type === 'modules') setModules(m.list);                                                   // 모듈 콘센트: 상태·panel·배지
      else if (m.type === 'settings') Settings.applyRemote(m.patch, m.updatedAt, m.from);                            // 설정이 바뀜(이 창이든 다른 창이든) — 화면의 사본을 데몬의 값 · 시각에 맞춘다
      else if (m.type === 'planner') window.Planner?.onMessage(m);                                        // 플래너: 장부가 바뀜 · 말풍선 한마디(2026-11-22)
      else if (m.type === 'checkin') window.NoticeBand?.onMessage(m);                                    // 새 판 · 공지 확인의 상태가 바뀜(번호 없음) → 공지 띠가 GET /api/checkin 으로 다시 읽는다(2026-11-30)
      else if (m.type === 'tools') window.ToolsView?.onTools(m);                                        // 도구 설치·제거 진행(판 B, 2026-11-10)
      else if (m.type === 'module-notify') Notify.external({ id: `mod:${m.module}:${m.target || ''}`, title: m.title, sub: m.sub });
      else if (m.type === 'subagents') SubPanel.setList(m.id, m.list);        // 보조 작업 목록(칩·⁺N·서랍 탭, 2026-09-11)
      else if (m.type === 'subtranscript') SubPanel.onTranscript(m);          // 서랍이 보고 있는 보조의 기록
      else if (m.type === 'bg') { bgMap.set(m.id, Array.isArray(m.list) ? m.list : []); render(); Notify.onSubs(m.id, liveN(m.id), SubPanel.list(m.id).length, sessions.find(x => x.id === m.id)); } // 배경 작업(v2.80)
      else if (m.type === 'sessions') { sessions = m.list; render(); renderQuitting(); adoptWanted(); }
      else if (m.type === 'status') { const s = sessions.find(x => x.id === m.id); if (s) { s.status = m.status; render(m); renderQuitting(); if (m.id === current) Transcript.setBusy(m.status === 'busy'); Notify.onStatus(m, s, liveN(m.id)); } }
      else if (m.type === 'drop') dropNotice(m);                                                         // 터미널 연결이 끊김(2026-12-03) — 데몬이 같은 카드에서 다시 열었거나 「종료됨」으로 남겼다
      else if (m.type === 'replay') { if (m.id === current && term) { term.reset(); term.write(m.data); } }
      else if (m.type === 'output') { if (m.id === current && term) term.write(m.data); }
      else if (m.type === 'transcript') { if (m.id === current) { if (m.reset) Transcript.render(m.items, m.meta); else Transcript.append(m.items, m.meta); afterTranscript(m.meta); } }
      else if (m.type === 'activity') { if (m.id === current) { const s = cur(); if (s?.status === 'busy') Transcript.setBusy(true, m.text); } }
      else if (m.type === 'prompt') { const s = sessions.find(x => x.id === m.id); if (s) { s.prompt = m.prompt; if (m.id === current) Approval.render(s); } } // 확인 카드(v2.43): 노란불의 질문·선택지
      else if (m.type === 'agy') { AGY = m.status || null; renderSetup(); } // 안티그래비티 로그인 판정(2026-11-23 — 클로드 · 코덱스 상태와 따로)
      else if (m.type === 'agents') { AGENTS = m.agents; if (m.status) ACCT = m.status; renderSetup(); flushLead(); } // v2.76: 계정 수·프로그램 없음이 바뀜 → 버튼 옆 안내 다시 그림
    };
  }
  const send = (o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

  // ---------- 그리기 ----------
  // 작업목록 순서: 사용자가 끌어서 정한 순서(localStorage 'iris.order' = id 배열). 모르는 세션(새 세션)은 데몬 순서대로 뒤에 붙는다.
  // sessions 배열 자체를 정렬해 두므로 Ctrl+1~9 번호와 화면 순서가 같다.
  const ORDER_KEY = 'iris.order';
  const loadOrder = () => { try { const a = JSON.parse(localStorage.getItem(ORDER_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
  const saveOrder = () => { try { localStorage.setItem(ORDER_KEY, JSON.stringify(sessions.map(s => s.id))); } catch {} };
  function sortSessions() {
    const order = loadOrder(); if (!order.length) return;
    const rank = new Map(order.map((id, i) => [id, i]));
    sessions = sessions.map((s, i) => ({ s, k: rank.has(s.id) ? rank.get(s.id) : order.length + i })).sort((a, b) => a.k - b.k).map(x => x.s);
  }
  let dragId = null;
  function moveSession(fromId, toId, after) {
    if (!fromId || !toId || fromId === toId) return;
    const from = sessions.findIndex(s => s.id === fromId); if (from < 0) return;
    const [rec] = sessions.splice(from, 1);
    let to = sessions.findIndex(s => s.id === toId); if (to < 0) { sessions.splice(from, 0, rec); return; }
    if (after) to += 1;
    sessions.splice(to, 0, rec); saveOrder(); render();
  }
  function render(statusEvent) {
    sortSessions();
    syncGateActivity(statusEvent);
    const list = $('#session-list');
    if (!renaming) { list.innerHTML = ''; // 이름을 고치는 동안은 목록을 다시 그리지 않는다(상태 방송마다 입력칸이 날아가지 않게, v2.85)
    sessions.forEach((s, i) => {
      const li = document.createElement('li'); li.className = 'srow' + (s.id === current ? ' active' : ''); li.dataset.id = s.id; li.draggable = true;
      li.innerHTML = `<span class="dot ${viewStatus(s)}" title="${statusText(s)}"></span>
        <span class="sname" title="${esc(`${s.title || shortPath(s.cwd)}\n(두 번 클릭 · F2 = 이름 바꾸기)`)}"><span class="stitle">${esc(s.title || shortPath(s.cwd))}</span>${liveN(s.id) ? `<span class="subn${SubPanel.running(s.id) || bgN(s.id) ? '' : ' quiet'}" title="${esc([`살아 있는 보조 작업 ${SubPanel.alive(s.id)}개(실행 중 ${SubPanel.running(s.id)}) · 배경 작업 ${bgN(s.id)}개`, ...bgLines(s.id)].join('\n'))}">⁺${liveN(s.id)}</span>` : ''}</span><span class="sside"><span class="sidx">${i + 1}</span><button class="srename" title="이름 바꾸기 (F2)" aria-label="이름 바꾸기">${Icons.svg('pencil', 14)}</button></span>
        <span class="smeta"><span class="chip ${s.agent}">${AGENT_KO[s.agent]}</span> ${s.title ? `<span class="sfold" title="${esc(s.cwd)}">${esc(shortPath(s.cwd))}</span> · ` : ''}${esc(s.modelLabel || s.model)}${s.effort ? (s.agent === 'codex' ? ' · 선택 ' : ' · ') + esc(s.effort) : ''}${permText(s) ? ' · ' + esc(permText(s)) : ''} · ${statusText(s)}</span>`;
      li.onclick = () => { if (s.id === current && setupMode === 'new') { uncoverStage(); return; } select(s.id); }; // 이미 보는 줄은 다시 그리지 않는다 — 두 번 클릭의 둘째 클릭이 사라진 줄에 떨어지지 않게(v2.85) · 서랍에 가려 있었으면 서랍만 걷는다
      li.querySelector('.srename').onclick = (e) => { e.stopPropagation(); startRename(s.id, li.querySelector('.stitle')); }; // 연필(v2.86) = 선택하지 않고 그 자리에서 고친다
      // 끌어서 순서 바꾸기(HTML5 DnD): 놓는 위치는 대상 행의 위/아래 절반으로 판단
      li.ondragstart = (e) => { dragId = s.id; li.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', s.id); e.dataTransfer.effectAllowed = 'move'; } catch {} };
      li.ondragend = () => { dragId = null; list.querySelectorAll('.srow').forEach(r => r.classList.remove('dragging', 'drop-before', 'drop-after')); };
      li.ondragover = (e) => { if (!dragId || dragId === s.id) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; const r = li.getBoundingClientRect(); const after = e.clientY > r.top + r.height / 2; li.classList.toggle('drop-before', !after); li.classList.toggle('drop-after', after); };
      li.ondragleave = () => li.classList.remove('drop-before', 'drop-after');
      li.ondrop = (e) => { if (!dragId) return; e.preventDefault(); const r = li.getBoundingClientRect(); moveSession(dragId, s.id, e.clientY > r.top + r.height / 2); dragId = null; };
      list.appendChild(li);
    }); }
    $('#rail-count').textContent = sessions.length ? `${sessions.length}` : '';
    if (current && current !== 'preview' && !cur()) { current = null; if (!wantSel) restoreStash(); } // 보던 대화가 목록에서 사라져 홈이 됨 — 보관한 글도 돌려준다(방금 만든 대화를 기다리는 중이면 아직)
    if (!current) window.IrisGate?.usage(null);
    $('#view').hidden = !current;
    IrisStars.setDim(!!current);
    IrisStars.setEnergy(sessions.some(s => s.status === 'busy' || viewStatus(s) === 'delegated') ? 0.7 : 0);
    renderComposer(); renderSetup();
    if (current && current !== 'preview') renderHead();
  }
  function renderCombo(s) {
    $('#vh-combo').textContent = `${s.title ? shortPath(s.cwd) + ' · ' : ''}${label(s)} · ${statusText(s)}`;
    $('#vh-combo').title = [$('#vh-combo').textContent, s.cwd, s.cmdline || '', ...bgLines(s.id)].join('\n');
  }
  function renderHead() {
    const s = cur(); if (!s) return;
    $('#vh-dot').className = 'dot ' + viewStatus(s);
    if (!renaming) { $('#vh-title').textContent = s.title || shortPath(s.cwd); $('#vh-title').title = `${s.title ? `${s.title}\n${s.cwd}` : s.cwd}\n(누르면 이름 바꾸기 · F2)`; }
    if (lastContext?.id !== s.id || lastContext?.pidAt !== s.pidAt) {
      lastContext = null;
      $('#vh-mwarn').hidden = true;
    }
    renderCombo(s);
    if (s.status !== 'busy') $('#activity').hidden = true;
    const dead = s.status === 'dead' || s.status === 'exited' || s.status === 'orphan';
    $('#dead-bar').hidden = !dead; $('#dead-resume').textContent = s.resumeCmd || '(재개 명령 없음)';
    // 곧바로 끝난 까닭(v2.98): 데몬이 화면 마지막 줄에서 고른 원인. 글로만 넣는다(HTML 아님).
    $('#dead-reason').hidden = !(dead && s.exitReason); $('#dead-reason').textContent = dead && s.exitReason ? `원인: ${s.exitReason}` : '';
    $('#btn-close').title = dead ? '기록 지우기' : '이 세션 종료(PID 기준)';
    Approval.render(s); // 노란불 + prompt 있을 때만 카드가 보인다(상태가 바뀌면 함께 내려감)
  }
  // 배경 작업은 파란 도는 고리 + ⁺N·머리 툴팁으로만 보인다 — 대화 아래 띠(v2.81)는 v2.81.2 에서 사용자 요청으로 뺐다.
  setInterval(() => { const s = cur(); if (s && bgN(s.id)) { renderHead(); } }, 30000); // 툴팁의 'N분째'를 30초마다 새로
  function renderComposer() {
    const s = cur(); const fb = $('#btn-folder'); const fn = $('#folder-name'); const ta = $('#composer-text');
    if (s) { fb.className = 'folder-btn locked'; fn.textContent = shortPath(s.cwd); fb.title = `이 세션의 폴더: ${s.cwd} — 누르면 다른 폴더에서 새 요청`; ta.placeholder = ''; }
    else if (folder) { fb.className = 'folder-btn picked'; fn.textContent = folder.name; fb.title = folder.path; ta.placeholder = ''; }
    else { fb.className = 'folder-btn'; fn.textContent = '폴더'; fb.title = '폴더 고르기 (Ctrl+O)'; ta.placeholder = '폴더를 고르고 요청을 적어 주세요'; }
  }

  // ---------- 세션 이름 바꾸기(v2.85): 사이드바 이름·머리 제목 두 번 클릭 → 그 자리 입력칸 ----------
  // Enter = 저장 · Esc·바깥 클릭 = 취소 · 빈칸 저장 = 자동 이름으로 되돌림. 저장은 데몬(source=user)이 하므로 자동 이름이 덮지 않는다.
  // 입력칸의 키는 문서로 올려 보내지 않는다(확인 카드 1~9·단축키가 먹지 않게). Esc 는 Electron 중계로도 오므로 onEscape() 맨 앞에서도 취소만 한다.
  function startRename(id, host) {
    const s = sessions.find(x => x.id === id); if (!s || !host || renaming) return;
    const row = host.closest('.srow'); if (row) row.draggable = false; // 고치는 동안은 끌어서 순서 바꾸기를 끈다(글자 선택 가능)
    const input = document.createElement('input');
    input.className = 'rename-in'; input.maxLength = 48; input.spellcheck = false; input.autocomplete = 'off';
    input.value = s.title || ''; input.placeholder = '빈칸 = 자동 이름';
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true; renaming = null;
      const v = input.value.replace(/\s+/g, ' ').trim();
      if (save && v !== (s.title || '')) {
        try {
          const r = await fetch(`/api/sessions/${id}/title`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: v }) });
          const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.statusText);
          const t = sessions.find(x => x.id === id); if (t) { t.title = j.title; t.titleSource = j.titleSource; }
        } catch (e) { Dialog.notice('이름을 바꾸지 못했습니다.', { sub: e.message }); }
      }
      render();
    };
    renaming = { id, cancel: () => finish(false) };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중 Enter 는 조합 확정용
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); lastEscAt = Date.now(); finish(false); } // 곧 올 Electron 중계 Esc 가 작업 중단으로 새지 않게
    });
    input.addEventListener('blur', () => finish(false));
    for (const ev of ['click', 'dblclick', 'mousedown']) input.addEventListener(ev, (e) => e.stopPropagation()); // 줄 클릭(세션 선택)으로 번지지 않게
    host.replaceChildren(input); input.focus(); input.select();
  }
  $('#session-list').addEventListener('dblclick', (e) => {
    const row = e.target.closest('.srow'); if (!row || !e.target.closest('.sname')) return;
    e.preventDefault(); startRename(row.dataset.id, row.querySelector('.stitle'));
  });
  // 머리 제목(v2.86): 한 번 클릭·연필로도 고친다(두 번 클릭은 첫 클릭에서 이미 열림). 입력칸은 제목 자리에만 — 연필은 CSS 로 숨는다.
  const renameHead = (e) => { if (current && current !== 'preview') { e.preventDefault(); startRename(current, $('#vh-title')); } };
  $('#vh-title').addEventListener('click', renameHead);
  $('#vh-rename').addEventListener('click', renameHead);
  // F2(v2.86, 윈도 탐색기와 같은 키): 보고 있는 세션 이름 — 사이드바 줄이 보이면 거기서, 사이드바를 접었으면 머리 제목에서.
  // 대화 보기에서만 — 터미널 보기의 F2 는 xterm 이 CLI 로 보낸다.
  function renameCurrentByKey() {
    if (!current || current === 'preview' || renaming || mode !== 'chat') return false;
    const t = $(`#session-list .srow[data-id="${current}"] .stitle`); // 접힌 사이드바는 줄(점)만 남고 이름이 숨으므로 이름 칸이 보이는지로 고른다
    startRename(current, t && t.offsetParent ? t : $('#vh-title')); return true;
  }

  // ---------- 세션 선택 / 새 요청 모드 ----------
  // 서랍(설정 · 대시보드 · 모듈)이 무대를 덮고 있으면 걷는다(2026-12-05 사용자 신고 "대시보드 서랍이 열린 상태에서 세션을 클릭해도 안 넘어감" —
  // 대화는 서랍 밑에서 바뀌는데 서랍이 그대로라 안 바뀐 것처럼 보였다). 대화 · 첫 화면으로 가는 길(select · goHome)이 모두 부른다 — 그 길을 새로 만들면 같이 부른다.
  function uncoverStage() { if (Settings.isOpen()) Settings.hide(); closeDrawer(); }
  // o.keepDrawer = 사용자가 누른 것이 아니라 늦게 온 목록을 따라 여는 길(adoptWanted)이 준다 — 그사이 사용자가 연 서랍을 닫지 않게.
  function select(id, o) { if (o?.keepDrawer !== true) uncoverStage(); if (wantSel && wantSel.id !== id) wantSel = null; /* 다른 대화를 열었다 = 방금 만든 대화를 기다렸다 여는 일을 접는다 */ current = id; setupMode = 'new'; ensureTerm(); render(); attach(id); SubPanel.onSession(id); if (mode === 'term') term.focus(); else $('#composer-text').focus(); }
  // o.keepStash = 홈으로 온 바로 뒤에 입력창을 다른 글로 채우는 길(플래너 「대화 이어가기」 · 튜토리얼 「첫 대화」)이 준다 — 보관한 글을 꺼냈다가 덮어쓰지 않게. 단추의 onclick 은 사건 객체를 넘기므로 true 일 때만 본다.
  function goHome(o) { uncoverStage(); wantSel = null; /* 사용자가 스스로 홈으로 갔다 — 늦게 온 목록이 인터뷰 대화로 끌고 가지 않게 */ current = null; setupMode = 'new'; send({ type: 'detach' }); SubPanel.onSession(null); Transcript.clear(); Approval.render(null); if (o?.keepStash !== true) restoreStash(); render(); $('#composer-text').focus(); }
  function attach(id) { send({ type: 'attach', id }); setTimeout(doFit, 50); loadTranscript(id); }
  async function loadTranscript(id) {
    lastContext = null;
    window.IrisGate?.usage(null);
    Transcript.clear(); $('#vh-usage').textContent = ''; $('#vh-mwarn').hidden = true; $('#activity').hidden = true;
    try { const j = await api('GET', `/api/sessions/${id}/transcript`); if (id !== current) return; Transcript.render(j.items || [], j.meta); Transcript.setBusy(cur()?.status === 'busy'); afterTranscript(j.meta); } catch (e) { console.warn('transcript', e); }
  }
  // 컨텍스트 사용률 = 마지막 요청의 입력 토큰 ÷ 컨텍스트 창(코덱스는 기록값, 클로드는 모델 추정)
  // 🔴 모델 이름 = 실제 모델(v2.102, 사용자 지정): 세션 기록의 실제 응답 모델이 고른 모델과 다르면 머리에 경고.
  // 기대값 = 데몬이 CLI 에 넘긴 정확한 이름(modelActual). 그 전 판 세션은 표시 이름(「Fable 5.1」)에서 만든다.
  // 고른 순간 화면에 보이던 모델의 정확한 이름 — 데몬이 그 사이 목록이 바뀌었으면(자동 업데이트) 실행하지 않고 다시 고르게 한다(v2.102 코덱스 검토 3번)
  // 사고 깊이가 이름에 드는 에이전트(안티그래비티)는 「모델 + 사고 깊이」가 가리키는 정확한 이름(actuals)
  const expectOf = (c) => { const m = AGENTS[c.agent]?.models?.find((x) => x.id === c.model); return (m?.actuals ? m.actuals[c.effort] : m?.actual) ?? null; };
  const normModel = (x) => String(x || '').toLowerCase().replace(/\[1m\]$/, '').replace(/-\d{8}$/, '');
  function expectedModel(s) {
    if (!s) return null;
    if (s.modelActual) return s.modelActual;
    if (s.agent === 'codex') return s.model || null;
    if (s.agent === 'antigravity') return s.model || null; // 목록 이름 = 정확한 이름(클로드 이름 짐작으로 보내지 않는다)
    const m = String(s.modelLabel || '').match(/^(Opus|Sonnet|Fable|Haiku) (\d+(?:\.\d+)?)/);
    return m ? `claude-${m[1].toLowerCase()}-${m[2].replace('.', '-')}` : null;
  }
  function checkModel(meta) {
    const el = $('#vh-mwarn'), s = cur(), act = meta?.model, exp = expectedModel(s);
    const bad = !!(exp && act && act !== '<synthetic>' && normModel(exp) !== normModel(act));
    const mismatch = s?.agent === 'codex' && s.effort && meta?.effort && meta.effortAt &&
      meta.effortAt >= (s.pidAt || 0) && meta.effort !== s.effort;
    el.hidden = !bad && !mismatch;
    if (bad) { el.textContent = `모델 불일치 · 실제 ${act}`; el.title = `고른 모델: ${s.modelLabel || s.model} (${exp})\n실제 응답한 모델: ${act}\n\nIRIS 가 보여 준 이름과 실제 모델이 다릅니다. 새 세션을 열면 그 PC 의 실제 모델 이름으로 다시 맞춰집니다.`; }
    if (mismatch) {
      el.textContent = (bad ? el.textContent + ' · ' : '') + '추론 강도 불일치 · 실제 ' + meta.effort;
      el.title = (bad ? el.title + '\n' : '') + '선택한 추론 강도는 ' + s.effort + '입니다. 코덱스 기록은 ' + meta.effort + '입니다.';
    }
  }
  function afterTranscript(meta) {
    checkModel(meta);
    window.IrisGate?.usage(meta?.usage);
    const active = cur();
    if (active?.agent === 'codex') {
      lastContext = { id: active.id, pidAt: active.pidAt, meta: { effort: meta?.effort, effortAt: meta?.effortAt } };
      renderCombo(active);
    }

    const u = meta?.usage, w = meta?.window; const el = $('#vh-usage');
    if (!Number.isSafeInteger(u?.in) || u.in < 0) {
      el.textContent = ''; el.title = ''; el.classList.remove('warn','bad');
      return;
    }
    const pct = w ? Math.min(100, Math.round(u.in / w * 100)) : null;
    el.textContent = pct == null ? `입력 ${fmtK(u.in)}` : `컨텍스트 ${pct}%`;
    el.title = `${meta.model || ''} · 마지막 입력 ${fmtK(u.in)} 토큰 / 창 ${w ? fmtK(w) : '?'} · 출력 ${fmtK(u.out)}`;
    el.classList.toggle('warn', pct != null && pct >= 70); el.classList.toggle('bad', pct != null && pct >= 90);
  }
  const fmtK = (n) => !Number.isSafeInteger(n) || n < 0 ? '—' :
    n >= 1000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n);

  // ---------- 터미널 ----------
  function ensureTerm() {
    if (term) return;
    term = new Terminal({ fontFamily: '"Cascadia Code", "Cascadia Mono", "D2Coding", Consolas, monospace', fontSize: 13, theme: { background: '#070910' }, cursorBlink: true, allowProposedApi: true, scrollback: 5000 });
    fit = new FitAddon.FitAddon(); term.loadAddon(fit); term.open($('#term'));
    // 터미널은 키보드 입력일 때만 키 사건을 먼저 내고 곧바로(같은 차례에) 같은 글자를 입력으로 낸다 — 프로그램의 질문에 스스로 낸 답에는 키 사건이 없다.
    // 그 차이를 typed 로 실어 보낸다(데몬이 조합 키 + F3 처럼 답과 글자가 같은 키를 가릴 때 쓴다).
    let lastKey = null;
    term.onKey(({ key }) => { lastKey = key; queueMicrotask(() => { lastKey = null; }); });
    term.onData((d) => { if (!current) return; const typed = lastKey !== null && lastKey === d; lastKey = null; send(typed ? { type: 'input', id: current, data: d, typed: true } : { type: 'input', id: current, data: d }); });
    new ResizeObserver(() => doFit()).observe($('#term-wrap'));
  }
  function doFit() { if (!term || !current || mode !== 'term') return; try { fit.fit(); send({ type: 'resize', id: current, cols: term.cols, rows: term.rows }); } catch {} }
  function setMode(m) {
    mode = m; $('#view').dataset.mode = m; $('#term-wrap').hidden = m !== 'term';
    $('#btn-mode-chat').classList.toggle('active', m === 'chat'); $('#btn-mode-term').classList.toggle('active', m === 'term');
    if (m === 'term') setTimeout(() => { doFit(); term?.focus(); }, 30); else $('#composer-text').focus();
  }
  $('#btn-mode-chat').onclick = () => setMode('chat'); $('#btn-mode-term').onclick = () => setMode('term');

  // ---------- 폴더 ----------
  FolderPicker.init({ onPick: (f) => { wantSel = null; folder = { path: f.path, rel: f.rel, name: f.name }; if (current) { current = null; setupMode = 'new'; send({ type: 'detach' }); Transcript.clear(); } restoreStash(); render(); $('#composer-text').focus(); } });
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const relOf = (p) => {
    const root = Settings.health()?.root;
    if (!root) return p;
    const pattern = '^' + root.split(/[\\/]/).filter(Boolean).map(escRe).join('[\\\\/]') + '[\\\\/]?';
    return p.replace(new RegExp(pattern, 'i'), '');
  };
  $('#btn-folder').onclick = () => FolderPicker.toggle(cur() ? relOf(cur().cwd) : folder?.rel);

  // ---------- 첨부: 사진·파일(업로드 → 경로 삽입) · 카메라 · 음성(준비 중) ----------
  const attachments = [];
  function renderAttach() { $('#attach-list').innerHTML = attachments.map((a, i) => `<span class="attach"><code title="${esc(a.path)}">${esc(a.name)}</code><button data-i="${i}" title="빼기">✕</button></span>`).join(''); }
  $('#attach-list').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { attachments.splice(Number(b.dataset.i), 1); renderAttach(); } });
  async function upload(file, name) {
    const r = await fetch('/api/upload', { method: 'POST', headers: { 'x-file-name': encodeURIComponent(name || file.name) }, body: file });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText);
    attachments.push({ name: name || file.name, path: j.path }); renderAttach();
  }
  $('#btn-photo').onclick = () => $('#file-in').click();
  $('#btn-file').onclick = () => $('#file-any').click();
  const UPLOAD_MAX = 50 * 1024 * 1024; // 데몬 /api/upload 한도와 같다
  async function uploadAll(files) {
    for (const f of files) {
      if (f.size > UPLOAD_MAX) { await Dialog.notice('50MB를 넘는 파일은 첨부할 수 없습니다.', { sub: f.name }); continue; }
      try { await upload(f); } catch (err) { await Dialog.notice('파일을 첨부하지 못했습니다.', { sub: `${f.name} — ${err.message}` }); }
    }
  }
  for (const id of ['#file-in', '#file-any']) $(id).addEventListener('change', async (e) => { await uploadAll([...e.target.files]); e.target.value = ''; });
  // 끌어다 놓기 첨부(v2.85): 창 어디에 놓든 버튼 첨부와 같은 길(uploadAll)로 들어간다.
  // 'Files' 가 실린 끌기만 받는다 — 사이드바 줄 순서 바꾸기(창 안 끌기)는 여기서 무시된다.
  // Electron 은 놓은 파일을 막지 않으면 창 전체를 그 파일로 이동(file://)해 버리므로 기본 동작을 문서 단계에서 항상 막는다.
  // 안내 막(#drop-hint)은 창 전체를 덮어 미리보기 iframe 이 놓기를 가로채지 못하게 하고, dragover 가 250ms 끊기면 내린다(dragleave 짝 세기보다 튼튼).
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  let dropHideTimer = 0;
  const dropHint = (on) => { clearTimeout(dropHideTimer); if (on) { $('#drop-hint').hidden = false; dropHideTimer = setTimeout(() => dropHint(false), 250); } else $('#drop-hint').hidden = true; };
  for (const ev of ['dragenter', 'dragover']) document.addEventListener(ev, (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; dropHint(true); });
  const backToComposer = () => { if (mode === 'chat') $('#composer-text').focus(); }; // 첨부한 뒤: 대화를 보고 있으면 입력창으로 돌아간다(끌어다 놓기 · 붙여넣기 공통)
  async function attachDropped(e) {
    if (!hasFiles(e)) return; e.preventDefault(); dropHint(false);
    // DataTransfer 는 이 처리기가 끝나면 비워지므로 파일·폴더 구분을 먼저 동기로 뽑아 둔다
    const picked = [...(e.dataTransfer.items || [])].filter(it => it.kind === 'file').map(it => ({ file: it.getAsFile(), dir: !!it.webkitGetAsEntry?.()?.isDirectory })).filter(x => x.file);
    const dirs = picked.filter(x => x.dir).map(x => x.file.name);
    if (dirs.length) await Dialog.notice('폴더는 첨부할 수 없습니다. 파일만 넣을 수 있어요.', { sub: dirs.join(', ') });
    await uploadAll(picked.filter(x => !x.dir).map(x => x.file));
    backToComposer();
  }
  document.addEventListener('drop', attachDropped);
  // 붙여넣기 첨부(Ctrl+V): 화면 캡처 · 복사한 그림을 바로 붙이면 버튼 · 끌어다 놓기와 같은 길(uploadAll)로 들어간다.
  // 파일만 실린 붙여넣기만 받는다 — 글이 함께 실리면(표의 칸을 복사하면 글과 그 칸의 그림이 같이 온다) 사용자가 원하는 것은 글이라 평소 붙여넣기에 맡긴다.
  // 터미널 보기(#term-wrap)와 한 줄 입력칸(<input> — 이름 바꾸기 등)은 자기 붙여넣기가 있으므로 건드리지 않는다. 그 밖의 자리는 어디든 첨부.
  // 캡처 그림은 늘 image.png 같은 이름으로 오는데 올린 파일의 저장 이름은 초 단위로만 갈려 같은 초에 두 번 붙이면 겹친다
  // → 밀리초까지 넣은 paste-YYYYMMDD-HHMMSS-mmm(UTC) 이름으로 바꿔 보낸다. 한 번에 여럿이면 그 붙여넣기 안의 차례(1부터)를 덧붙인다. 이름이 있는 파일은 그대로.
  const pasteStamp = () => { const s = new Date().toISOString().replace(/[-:]/g, ''); return `${s.slice(0, 8)}-${s.slice(9, 15)}-${s.slice(16, 19)}`; }; // 20261105T053012.345Z → 20261105-053012-345
  async function attachPasted(e) {
    const cd = e.clipboardData; if (!cd) return;
    const at = e.target instanceof Element ? e.target : null;
    if (at && (at.tagName === 'INPUT' || at.closest('#term-wrap'))) return;
    // 클립보드 자료도 이 처리기가 끝나면 비워지므로 파일을 먼저 동기로 뽑아 둔다
    const files = [...(cd.files || [])];
    if (!files.length || cd.getData('text/plain')) return;
    e.preventDefault(); // 기다리기(await) 전에 막아야 한다 — 뒤에 막으면 이미 기본 붙여넣기가 끝나 있다
    const stamp = pasteStamp();
    const named = files.map((f, i) => {
      const m = /^image\.([a-z0-9]+)$/i.exec(f.name); if (!m) return f;
      return new File([f], `paste-${stamp}${files.length > 1 ? `-${i + 1}` : ''}.${m[1]}`, { type: f.type, lastModified: f.lastModified });
    });
    await uploadAll(named);
    backToComposer();
  }
  document.addEventListener('paste', attachPasted);
  let camStream = null;
  $('#btn-cam').onclick = async () => { try { camStream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false }); $('#cam-video').srcObject = camStream; $('#cam').hidden = false; } catch (err) { Dialog.error({ title: '카메라를 열 수 없습니다', message: '윈도우 설정 → 개인 정보 → 카메라 허용을 확인해 주세요.', detail: err.message }); } };
  function camStop() { camStream?.getTracks().forEach(t => t.stop()); camStream = null; $('#cam').hidden = true; }
  $('#cam-cancel').onclick = camStop;
  $('#cam-shot').onclick = async () => {
    const v = $('#cam-video'); const c = document.createElement('canvas'); c.width = v.videoWidth || 1280; c.height = v.videoHeight || 720; c.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise(r => c.toBlob(r, 'image/png')); camStop();
    try { await upload(blob, `camera-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`); } catch (err) { Dialog.notice('사진을 첨부하지 못했습니다.', { sub: err.message }); }
  };
  // 🎤 음성 입력(app/voice.js): 녹음 → 데몬 로컬 위스퍼 → 글이 입력창에 들어옴(자동 전송 없음). 녹음·전사 중엔 보내기 잠금.
  Voice.init({ textarea: $('#composer-text'), button: $('#btn-mic'), strip: $('#voice-strip'), folderHint: () => shortPath(cur()?.cwd || folder?.path || ''), onBusy: (b) => { $('#btn-send').disabled = b; } });
  const withAttachments = (text) => attachments.length ? `${text}\n\n[첨부 파일]\n${attachments.map(a => a.path).join('\n')}` : text;

  // ---------- 오른쪽 서랍(대시보드·모듈 화면 공용) ----------
  // IRIS Gate와 선택 모듈이 같은 옆 칸을 사용한다.
  let modules = [];                 // ModuleInfo[] — 데몬이 준 그대로
  let drawerKey = null;             // 지금 서랍이 보여 주는 것
  let drawerView = null;            // 모듈 서랍이 보여 주는 보기(계약 v2 — 한 모듈이 헤더에 단추를 둘 이상 낼 때의 열쇠). 보기가 없는 모듈은 null
  let railAutoHidden = false;       // 모듈 서랍이 작업목록을 대신 접었는가(v2.57, 2026-09-13 사용자 결정: 모듈 화면과 작업목록이 이중으로 보이지 않게)
  const PANEL_RE = /^http:\/\/127\.0\.0\.1:\d+\//;  // 모듈이 준 panel 주소는 로컬 127.0.0.1 뿐이어야 신뢰(콘센트가 신뢰 못 할 값을 줄 수 있음)
  const fr = $('#dash-frame');
  function syncGateActivity(statusEvent) {
    if (!window.IrisGate?.active()) return;
    IrisGate.observe(sessions.map(s => ({
      id: s.id, agent: s.agent, status: viewStatus(s), pidAt: s.pidAt,
      model: s.model, modelLabel: s.modelLabel, modelActual: s.modelActual, effort: s.effort,
    })), statusEvent);
  }
  fetch('/api/health').then(r => r.json()).then((h) => {
    const f = h?.features; if (!f) return;
    MemGauge.setFeatures(f.memory);
    window.IrisGate?.configure(f, {
      uptime: h.uptime,
      show: () => openDrawer('gate', { title: '사용량 대시보드' }),
      visible: visible => send({type:'gateVisible',visible}),
      openingBrowser: () => clearTimeout(refocusTimer),
    });
    syncGateActivity();
    if (Array.isArray(f.modules)) setModules(f.modules);
  }).catch(() => {});
  let drawerCloseTimer = 0;
  const modBtnActive = (b) => drawerKey === `mod:${b.dataset.mod}` && (!b.dataset.view || b.dataset.view === drawerView);
  function openDrawer(key, { title, url, view = null }) {
    // 서랍은 한 번에 하나(v2.96.2, 2026-10-27 사용자 신고): 설정 서랍(z 21)이 열려 있으면 대시보드·모듈 서랍(z 20)이 그 밑에 깔려 안 바뀐 것처럼 보였다
    if (Settings.isOpen()) Settings.hide();
    const d = $('#dash'); clearTimeout(drawerCloseTimer);
    const switched = drawerKey !== key;
    if (switched && drawerKey === 'gate') IrisGate.close();
    if (key !== 'gate') $('#gate-dashboard').hidden = true;
    fr.hidden = key === 'gate';
    if (switched) { fr.src = 'about:blank'; }
    drawerKey = key; drawerView = view; $('#dash-title').textContent = title;
    $('#limits').classList.toggle('active', key === 'gate');
    for (const b of $('#mod-btns').querySelectorAll('.mod-btn')) b.classList.toggle('active', modBtnActive(b));
    d.hidden = false; requestAnimationFrame(() => requestAnimationFrame(() => {
      if (drawerKey === key) d.classList.add('open');
    }));
    // 모듈 서랍(mod:*)은 작업목록을 접고 연다. 사용자가 이미 접어 둔 것이면 손대지 않고(닫을 때도 그대로), 우리가 접은 것만 닫을 때 되돌린다.
    if (key.startsWith('mod:') && !$('#app').classList.contains('rail-hidden')) { $('#app').classList.add('rail-hidden'); railAutoHidden = true; }
    if (url && (switched || fr.src !== url)) loadFrame(url);
  }
  // 모듈 화면 넣기 + 빈 서랍 지킴이(v2.56.1): src 를 넣고도 load 가 4초 안에 안 오면(모듈 프로세스가 방금 다시 떠서 첫 연결이
  // 끊긴 경우 등) 한 번 더 넣는다. 그래도 안 뜨면 머리의 ↻ 가 남아 있다.
  let frameWatch = 0;
  function loadFrame(url) {
    clearTimeout(frameWatch);
    let loaded = false;
    const onLoad = () => { loaded = true; fr.removeEventListener('load', onLoad); };
    fr.addEventListener('load', onLoad);
    fr.src = url;
    frameWatch = setTimeout(() => { if (!loaded && !$('#dash').hidden && fr.src === url) { fr.src = 'about:blank'; requestAnimationFrame(() => { fr.src = url; }); } }, 4000);
  }
  function closeDrawer() {
    const d = $('#dash'); if (d.hidden) return;
    if (drawerKey === 'gate') IrisGate.close(true);
    d.classList.remove('open'); $('#limits').classList.remove('active');
    for (const b of $('#mod-btns').querySelectorAll('.mod-btn')) b.classList.remove('active');
    drawerCloseTimer = setTimeout(() => {
      if (!d.classList.contains('open')) { d.hidden = true; $('#gate-dashboard').hidden = true; }
    }, 360);
    drawerKey = null; drawerView = null; ta.focus();   // 서랍을 닫으면 초점은 반드시 입력창으로(iframe 초점 잔류 → "입력 불가" 재발 방지)
    if (railAutoHidden) { railAutoHidden = false; $('#app').classList.remove('rail-hidden'); }   // 우리가 접은 작업목록만 다시 편다
  }
  const drawerOpenFor = (key) => !$('#dash').hidden && drawerKey === key;
  function toggleDash(force) {
    if (window.IrisGate?.active()) {
      if (force ?? !drawerOpenFor('gate')) IrisGate.open();
      else if (drawerOpenFor('gate')) closeDrawer();
      return;
    }
  }
  // 모듈의 보기(계약 v2): 데몬이 준 views(열쇠 · 이름 · 아이콘 · 배지)에서 모양이 맞는 것만. 보기가 없으면 빈 목록 = 지금까지처럼 단추 하나.
  const VIEW_KEY_RE = /^[a-z][a-z0-9-]{0,15}$/;
  const modViews = (m) => (Array.isArray(m?.views) ? m.views.filter((v) => v && VIEW_KEY_RE.test(String(v.key || '')) && typeof v.label === 'string' && v.label) : []);
  // 보기가 있는 모듈은 panel 주소에 view=<열쇠>를 붙여 연다. 같은 보기를 다시 누르면 닫고, 같은 모듈의 다른 보기를 누르면 서랍 안에서 바꾼다.
  // 꺼진 보기(모듈이 off 로 알린 것)는 열지 않는다: 켜진 첫 보기로 물러난다. settings = 그 보기를 설정을 연 채로 연다(open=settings).
  function openModule(name, viewKey = null, { settings = false } = {}) {
    const m = modules.find(x => x.name === name); if (!m || !m.panel || !PANEL_RE.test(m.panel)) return false;
    const views = modViews(m); const live = views.filter((x) => !x.off);
    const v = live.find((x) => x.key === viewKey) || live[0] || views[0] || null;
    const key = `mod:${name}`;
    if (!settings && drawerOpenFor(key) && (drawerView || null) === (v ? v.key : null)) { closeDrawer(); return true; }
    const url = v ? `${m.panel}${m.panel.includes('?') ? '&' : '?'}view=${v.key}${settings ? '&open=settings' : ''}` : m.panel;
    openDrawer(key, { title: v ? v.label : m.label, url, view: v ? v.key : null });
    return true;
  }
  // 꺼진 보기의 단추를 눌렀을 때: 그 화면을 열지 않고, 켜는 곳(같은 모듈의 켜진 보기의 설정)을 알려 준다. 글은 본체가 짓고 모듈이 준 이름은 글자로만 넣는다.
  async function viewOffNotice(m, v) {
    const on = modViews(m).find((x) => !x.off);
    const where = on ? `「${on.label}」 화면의 설정에서 켤 수 있습니다.` : `「${m.label}」의 설정에서 켤 수 있습니다.`;
    if (await Dialog.confirm(where, { title: `「${v.label}」 기능은 꺼져 있습니다`, icon: 'info', okLabel: '설정 열기', cancelLabel: '닫기' })) openModule(m.name, on ? on.key : null, { settings: true });
  }
  // ---- 헤더 모듈 버튼(v2.56, 2026-09-13 사용자 결정): 데몬이 주는 목록 = 공식 카탈로그 + 설치 여부 + 콘센트 상태 → 미설치 모듈도 항상 버튼이 있다. 세 상태:
  //   absent(installed:false) = 흐림 + 오른쪽 아래 ↓ 점, 누르면 확인 → 설치(POST /api/catalog/:name/install) → 설치 중 고리 → 실행되면 서랍 자동 열림(pendingOpen, 60초 한도)
  //   ready(실행 중 + 127.0.0.1 panel) = 전과 같음(배지, 서랍 열기)
  //   off(설치됐지만 멈춤·실패·맞지 않음·동의 필요·panel 거부·아직 panel 없음) = 흐림 + ! 표(실행 중이 아닐 때), 누르면 설정 → 확장 모듈 절
  // 아이콘은 module.json.icon 이름을 app/icons.js 에서 찾고(모르면 plug) 모듈이 준 문자열은 HTML 에 넣지 않는다(v2.52). 옛 데몬(⏻ 전)은 installed 없이 설치된 것만 주므로 그대로 installed 로 본다.
  const MOD_STATUS_KO = { running: '실행 중', stopped: '멈춤', failed: '실패', incompatible: '맞지 않음', 'grade-unsupported': '동의 필요' };
  const pendingOpen = new Map();    // name → timer: 헤더에서 설치한 모듈이 처음 실행되면 서랍을 연다
  const isInstalling = (name) => { try { return !!window.Settings?.isInstalling?.(name); } catch { return false; } };
  function modState(m) {
    if (m.installed === false) return 'absent';
    return (m.status === 'running' && !!m.panel && PANEL_RE.test(m.panel)) ? 'ready' : 'off';
  }
  function modTitle(m, state) {
    if (isInstalling(m.name)) return `${m.label} · 설치 중…`;
    if (state === 'absent') return `${m.label} · 미설치 — 누르면 설치`;
    const head = `${m.label} v${m.version}${m.official ? ' · 공식' : ' · 비공식'}`;
    if (state === 'ready') return head;
    if (m.panel && !PANEL_RE.test(m.panel)) return `${head} · panel address rejected — 누르면 설정`;
    if (m.status === 'running') return `${head} · 시작 중… — 누르면 설정`;
    return `${head} · ${MOD_STATUS_KO[m.status] || m.status}${m.reason ? ': ' + m.reason : ''} — 누르면 설정`;
  }
  function setModules(list) {
    modules = Array.isArray(list) ? list : [];
    renderModules();
    for (const [name, t] of pendingOpen) { const m = modules.find(x => x.name === name); if (m && modState(m) === 'ready') { clearTimeout(t); pendingOpen.delete(name); if (!drawerOpenFor(`mod:${name}`)) openModule(name); } }
    if (drawerKey?.startsWith('mod:') && !modules.some(m => `mod:${m.name}` === drawerKey && m.panel && PANEL_RE.test(m.panel))) closeDrawer(); // 보던 모듈이 죽거나 panel 이 거부되면 서랍도 닫힘
    if (drawerKey?.startsWith('mod:') && drawerView) { const m = modules.find((x) => `mod:${x.name}` === drawerKey); if (m && modViews(m).some((v) => v.key === drawerView && v.off)) closeDrawer(); } // 보던 보기를 모듈이 껐으면 서랍도 닫힘
    try { window.Settings?.refreshModules?.(); } catch {}
  }
  function renderModules() {
    const host = $('#mod-btns');
    const badge = (n) => (n > 0 ? `<span class="mod-badge">${n > 99 ? '99+' : n}</span>` : '');
    host.innerHTML = modules.map(m => {
      const state = modState(m), busy = isInstalling(m.name);
      const base = ['mod-btn', 'icon-btn', state, busy ? 'installing' : '', state === 'off' && m.status !== 'running' ? 'warn' : ''];
      const views = state === 'ready' ? modViews(m) : [];
      // 실행 중이고 보기가 있으면 보기마다 단추(계약 v2). 설치 전 · 멈춤 · 보기 없는 모듈은 지금까지처럼 단추 하나.
      if (views.length) return views.map((v) => {
        const on = !v.off && drawerOpenFor(`mod:${m.name}`) && drawerView === v.key;
        const tip = v.off ? `${v.label} · 꺼져 있음 — 누르면 켜는 곳 안내` : `${v.label} · ${modTitle(m, state)}`;
        return `<button class="${[...base, v.off ? 'viewoff' : '', on ? 'active' : ''].filter(Boolean).join(' ')}" data-mod="${esc(m.name)}" data-view="${esc(v.key)}" title="${esc(tip)}">${Icons.svg(v.icon)}${v.off ? '' : badge(Number(v.badge) || 0)}</button>`;
      }).join('');
      const n = state === 'ready' ? (Number(m.badge) || 0) : 0;
      const cls = [...base, drawerOpenFor(`mod:${m.name}`) ? 'active' : ''].filter(Boolean).join(' ');
      return `<button class="${cls}" data-mod="${esc(m.name)}" ${busy ? 'disabled' : ''} title="${esc(modTitle(m, state))}">${Icons.svg(m.icon)}${badge(n)}</button>`;
    }).join('');
    for (const b of host.querySelectorAll('.mod-btn')) b.onclick = () => modClick(b.dataset.mod, b.dataset.view || null);
  }
  function modClick(name, viewKey = null) {
    const m = modules.find(x => x.name === name); if (!m || isInstalling(name)) return;
    const state = modState(m);
    const offView = state === 'ready' && viewKey ? modViews(m).find((v) => v.key === viewKey && v.off) : null;
    if (offView) viewOffNotice(m, offView);
    else if (state === 'ready') openModule(name, viewKey);
    else if (state === 'absent') installModule(name);
    else openSettingsModules();
  }
  function openSettingsModules() {
    if (!Settings.isOpen()) Settings.show('mods'); else Settings.showPane('mods'); // v2.87: 설정은 묶음별로 보이므로 「확장 모듈」 묶음을 연다
  }
  async function installModule(name) {
    const m = modules.find(x => x.name === name); if (!m || m.installed !== false || isInstalling(name)) return;
    if (!(await Dialog.confirm('최신 판을 내려받아 서명을 확인한 뒤 설치합니다.\n설치가 끝나면 바로 시작합니다.', { title: `${m.label} 모듈을 설치할까요?`, icon: 'download', okLabel: '설치' }))) return;
    clearTimeout(pendingOpen.get(name)); pendingOpen.set(name, setTimeout(() => pendingOpen.delete(name), 60000));
    renderModules();
    const ok = await (window.Settings?.installModule ? Settings.installModule(name) : installFallback(name));
    if (!ok) { clearTimeout(pendingOpen.get(name)); pendingOpen.delete(name); }
    renderModules();
  }
  async function installFallback(name) { // Settings 가 설치를 못 맡을 때만(같은 판이면 오지 않는 길). 실패 알림은 여기서.
    try { const r = await fetch(`/api/catalog/${encodeURIComponent(name)}/install`, { method: 'POST' }); const d = await r.json().catch(() => ({})); if (!r.ok) { Dialog.error({ title: '모듈을 설치하지 못했습니다', message: '인터넷 연결을 확인한 뒤 다시 설치해 주세요.', detail: String(d.error || r.status) }); return false; } return true; }
    catch (e) { Dialog.error({ title: '모듈을 설치하지 못했습니다', message: '인터넷 연결을 확인한 뒤 다시 설치해 주세요.', detail: e.message }); return false; }
  }
  window.addEventListener('iris:mod-installing', renderModules); // 설정 화면에서 설치를 시작·끝냈을 때도 헤더 고리를 맞춘다
  $('#limits').onclick = () => toggleDash(); $('#dash-close').onclick = () => closeDrawer();
  $('#dash-reload').onclick = () => {
    if (drawerKey === 'gate') return IrisGate.refresh();
    if (drawerKey) {
      const u = fr.src, key = drawerKey;
      fr.src = 'about:blank';
      requestAnimationFrame(() => { if (drawerKey === key) fr.src = u; });
    }
  };

  // ---------- 보내기: 세션이 있으면 그 세션으로, 없으면 고른 폴더·조합으로 새 세션 ----------
  const ta = $('#composer-text');
  ta.addEventListener('input', autoGrow);
  function autoGrow() { ta.style.height = 'auto'; ta.style.height = Math.min(190, ta.scrollHeight) + 'px'; }
  async function submit() {
    const typed = ta.value.replace(/\r\n/g, '\n').trim();
    const text = withAttachments(typed); if (!text.trim()) return;
    const btn = $('#btn-send'); if (btn.disabled) return;
    if (quickBusy) return; // 단추로 여는 대화가 만들어지는 중(1초 안팎) — 글은 입력창에 그대로 있다
    const s = cur();
    try {
      sending = true; btn.disabled = true; btn.classList.add('busy');
      History.push(typed);
      if (s) {
        await api('POST', `/api/sessions/${s.id}/send`, { text });
        if (cur()?.id === s.id) Transcript.pend(text); // 터미널처럼 보낸 즉시 요청문 + "요청 전달 중"을 그린다(기록파일을 기다리지 않음)
      } else {
        if (!folder) { FolderPicker.show(); return; }
        const c = currentSel();
        const problem = effortProblem(c);
        if (problem) { await Dialog.notice(problem); return; }
        if (agentBlock(c.agent) === 'locked') { lockedNotice('입력창의 글은 그대로입니다 — 다른 에이전트를 골라 주세요.'); return; } // 화면 잠금: 잠긴 Antigravity 로는 새 대화를 만들지 않는다(글은 입력창에 남는다)
        const rec = await api('POST', '/api/sessions', { cwd: folder.path, agent: c.agent, model: c.model, expectModel: expectOf(c), effort: c.effort, permission: c.permission, approval: c.approval, sandbox: c.sandbox, prompt: text });
        select(rec.id);
        Transcript.prime(text); // 기록파일이 생기기 전에도 요청문 + "세션 여는 중"을 바로 보여 준다(멈춘 것처럼 보이지 않게)
      }
      ta.value = ''; autoGrow(); attachments.length = 0; renderAttach();
    } catch (e) {
      if(e.gateReason){Dialog.error({title:'전송을 멈췄습니다',message:e.message,detail:'작성한 글과 첨부 파일은 그대로입니다.'});return;}
      Dialog.error({ title: '요청을 보내지 못했습니다', message: '작성한 글과 첨부 파일은 그대로입니다. 전송 여부를 확인한 뒤 다시 보내 주세요.', detail: e.message });
    }
    finally { sending = false; btn.disabled = false; btn.classList.remove('busy'); }
  }
  $('#btn-send').onclick = submit;
  // ---------- 단추로 여는 대화(공용 통로, 2026-11-26 — 설계 = D09 「에이전트 업데이트·의사-설계」 조각 ①②) ----------
  // 단추 → 정해진 폴더(기본 = IRIS 루트)에서 새 대화를 만들고 요청문을 보낸다. submit() 의 "새 대화 만들기"만 떼어 낸 것 — 데몬 무변경.
  //   · 에이전트 · 모델 · 권한 = 누른 순간 입력창에 골라 둔 값 그대로(권한을 높이지 않는다 · 쓸 수 없으면 다른 에이전트로 바꾸지 않고 돌려준다)
  //   · 잠금은 여기 한 곳(단추가 여럿이거나 화면이 다시 그려져도 한 번만 만든다)
  //   · 입력창에 쓰던 글 · 첨부는 대화가 만들어진 뒤에만 보관하고(실패하면 그대로 둔다) 홈으로 돌아오면 되돌린다(restoreStash)
  //   · POST 가 성공했다 = 대화가 만들어졌다(요청문은 CLI 가 처음 대기 상태가 될 때 데몬이 보낸다)
  //   · POST 의 답이 목록 방송보다 먼저 오면 select() 가 그 대화를 못 찾아 홈으로 돌아간다 — wantSel 에 적어 두었다가 목록에 나타나면 연다(adoptWanted)
  const WANT_MS = 8000; // 만든 대화가 목록에 나타나기를 기다리는 시간
  const planOnly = (c) => (c.agent === 'codex' ? c.sandbox === 'read-only' : c.permission === 'plan');
  function restoreStash() {
    if (!stashes.length) return;
    const box = $('#composer-text');
    if (box.value.trim() || attachments.length) return; // 그사이 새로 쓴 글이 있으면 덮지 않는다 — 다음에 홈으로 올 때 다시 본다
    const s = stashes.pop(); // 나중에 보관한 것부터. 남은 것은 입력창이 다시 비었을 때 홈으로 오면 나온다
    box.value = s.text; attachments.push(...s.files); renderAttach(); box.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function adoptWanted() {
    if (!wantSel) return;
    const w = wantSel;
    if (Date.now() > w.until) { wantSel = null; if (!current) restoreStash(); return; } // 끝내 목록에 안 나타남 — 기다림을 접고 보관한 글을 돌려준다
    if (!sessions.some((s) => s.id === w.id)) return;
    wantSel = null;
    if (current) return; // 그사이 사용자가 다른 대화를 열었으면 끼어들지 않는다
    select(w.id, { keepDrawer: true }); Transcript.prime(w.text);
  }
  async function quickStart({ prompt, cwd } = {}) {
    if (quickBusy) return { ok: false, reason: 'busy' };
    if (sending) return { ok: false, reason: 'sending' };
    quickBusy = true;
    try {
      const text = String(prompt || '').replace(/\r\n/g, '\n').trim();
      if (!text) return { ok: false, reason: 'error', message: '보낼 요청문이 없습니다' };
      if (!AGENTS) return { ok: false, reason: 'no-root' };
      const c = currentSel(); // 누른 순간의 값 — 아래에서 renderSetup() 을 부르지 않는다(고른 에이전트가 스스로 옮겨지지 않게)
      const where = cwd || Settings.health()?.root;
      const problem = effortProblem(c);
      if (problem) return { ok: false, reason: 'error', message: problem };
      if (!where) return { ok: false, reason: 'no-root' };
      const why = agentBlock(c.agent);
      if (why) return { ok: false, reason: 'agent-off', agent: AGENT_NAME[c.agent] || c.agent, why: AgentGate.word(why) }; // 프로그램 없음 · 계정 연결 안 됨 · (화면 잠금) 곧 열립니다
      let rec;
      try { rec = await api('POST', '/api/sessions', { cwd: where, agent: c.agent, model: c.model, expectModel: expectOf(c), effort: c.effort, permission: c.permission, approval: c.approval, sandbox: c.sandbox, prompt: text }); }
      catch (e) { return { ok: false, reason: 'error', message: e?.message || String(e) }; }
      const box = $('#composer-text');
      let kept = false;
      if (box.value.trim() || attachments.length) { // 인터뷰 대화의 입력창에 남아 잘못 보내지지 않게 — 이미 보관한 글이 있으면 그 위에 쌓는다
        stashes.push({ text: box.value, files: attachments.slice() }); kept = true;
        box.value = ''; attachments.length = 0; renderAttach(); box.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (Settings.isOpen()) Settings.hide();
      if (mode !== 'chat') setMode('chat'); // 터미널 보기였으면 요청문 · "세션 여는 중"이 보이지 않는다
      wantSel = { id: rec.id, text, until: Date.now() + WANT_MS }; // select() 보다 먼저 — 목록에 아직 없어 홈이 되더라도 보관한 글을 그 틈에 꺼내지 않게
      select(rec.id); Transcript.prime(text);
      if (current === rec.id) wantSel = null; // 목록에 이미 있었다(보통의 순서)
      else setTimeout(() => { if (wantSel?.id === rec.id) { wantSel = null; if (!current) restoreStash(); } }, WANT_MS + 200); // 목록 방송이 끝내 안 와도 기다림을 접는다(방송에 기대지 않는다)
      if (kept) Dialog.notice('입력창에 쓰던 글은 보관했습니다.', { sub: '홈(새 세션)으로 돌아오면 입력창에 되돌립니다.', tone: 'info' });
      return { ok: true, id: rec.id, kept, planOnly: planOnly(c) };
    } finally { quickBusy = false; }
  }
  const PLAN_LABEL = { claude: '계획만', antigravity: '계획만', codex: '읽기 전용' };
  window.QuickChat = { start: quickStart, hint: () => { const c = currentSel(); return { planOnly: planOnly(c), label: PLAN_LABEL[c.agent] || '계획만' }; } };
  function interrupt() { const s = cur(); if (!s || s.status !== 'busy') return; send({ type: 'input', id: s.id, data: '\x1b' }); }
  document.addEventListener('click', (e) => { if (e.target.closest('.stop-btn')) interrupt(); });

  // ---------- 입력 이력(터미널의 ↑/↓처럼) — 보낸 요청문을 기억해 ↑로 되부른다(2026-09-10) ----------
  // 저장: localStorage 'iris.history' 최근 200개(연속 중복 제외). ↑ = 캐럿이 첫 줄에 있을 때 이전 요청문, ↓ = 마지막 줄에서 다음(끝까지 가면 쓰던 글 복원).
  const History = (() => {
    const KEY = 'iris.history', MAX = 200; let list = []; let idx = -1, draft = '';
    try { list = JSON.parse(localStorage.getItem(KEY) || '[]'); if (!Array.isArray(list)) list = []; } catch { list = []; }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {} };
    const put = (v) => { ta.value = v; ta.selectionStart = ta.selectionEnd = v.length; autoGrow(); };
    return {
      push(text) { if (!text) return; if (list[list.length - 1] !== text) { list.push(text); if (list.length > MAX) list = list.slice(-MAX); save(); } idx = -1; },
      reset() { idx = -1; },
      up() { if (!list.length) return false; if (idx === -1) { draft = ta.value; idx = list.length; } if (idx === 0) return true; idx -= 1; put(list[idx]); return true; },
      down() { if (idx === -1) return false; idx += 1; if (idx >= list.length) { idx = -1; put(draft); } else put(list[idx]); return true; },
      list: () => list.slice(),
    };
  })();
  ta.addEventListener('input', () => History.reset());
  // 선택 상자의 단축키를 입력 이력보다 먼저 처리한다. 대화 위에 다른 창이 열려 있으면 그 창에 맡긴다.
  function choiceKey(e) {
    return mode === 'chat' && Approval.isOpen() && $('#dash').hidden && !Dialog.isOpen() &&
      !Settings.isOpen() && !FolderPicker.isOpen() && Approval.handleKey(e);
  }
  // Enter = 보내기 · Ctrl+Enter / Shift+Enter = 줄바꿈 · ↑/↓ = 이력 · 한글 조합 중 키는 무시
  ta.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (choiceKey(e)) { e.stopPropagation(); return; }
    if (e.key === 'ArrowUp' && !e.altKey && !e.ctrlKey && !e.shiftKey) { if (ta.value.slice(0, ta.selectionStart).includes('\n')) return; if (History.up()) e.preventDefault(); return; }
    if (e.key === 'ArrowDown' && !e.altKey && !e.ctrlKey && !e.shiftKey) { if (ta.value.slice(ta.selectionEnd).includes('\n')) return; if (History.down()) e.preventDefault(); return; }
    if (e.key !== 'Enter') return;
    if (e.ctrlKey || e.shiftKey) { e.preventDefault(); const p = ta.selectionStart, q = ta.selectionEnd; ta.value = ta.value.slice(0, p) + '\n' + ta.value.slice(q); ta.selectionStart = ta.selectionEnd = p + 1; autoGrow(); return; }
    e.preventDefault(); submit();
  });

  // ---------- 세션 닫기 · 전부 종료 · 레일 · 단축키 ----------
  $('#btn-close').onclick = async () => {
    const s = cur(); if (!s) return;
    const alive = !(s.status === 'dead' || s.status === 'exited');
    // 어느 대화인지 이름으로 보이고, 닫히는 것과 그대로인 것을 밝힌다(2026-11-24 — PID 는 화면에 적지 않는다: 이 대화의 프로세스 가계도만 끝난다는 뜻은 「닫히는 것」 줄이 말한다)
    const others = liveSessions().filter(x => x.id !== s.id).length;
    if (alive && !(await Dialog.confirm('', { title: '이 대화를 종료할까요?', tag: s.title || shortPath(s.cwd), icon: 'close', okLabel: '대화 종료', danger: true,
      ledger: [['end', '닫히는 것', '이 대화, 이 대화가 쓰던 도구'], ['keep', '그대로인 것', others ? `다른 대화 ${others}개, 이 대화의 기록` : '이 대화의 기록']] }))) return;
    try { if (alive) await api('DELETE', `/api/sessions/${s.id}`); else await api('POST', `/api/sessions/${s.id}/forget`); goHome(); } catch (e) { Dialog.error({ title: alive ? '대화를 종료하지 못했습니다' : '카드를 지우지 못했습니다', detail: e.message }); }
  };
  $('#btn-forget').onclick = () => $('#btn-close').click();
  // 죽은 카드 그 자리에서 재개(v2.42): 데몬이 같은 세션 id로 --resume / codex resume 을 띄운다. 세션 id를 모르는 카드(첫 메시지 전)는 데몬이 400으로 거절.
  $('#btn-resume').onclick = async () => {
    const s = cur(); if (!s) return;
    // 화면 잠금: 잠긴 Antigravity 의 옛 카드는 다시 열지 않는다(카드와 기록은 그대로 둔다 — 열린 뒤에 잇는다). 데몬도 같은 거절을 한다.
    if (s.agent === 'antigravity' && AgentGate.locked(AGY)) { lockedNotice('이 대화의 기록은 그대로 남아 있습니다.'); return; }
    const btn = $('#btn-resume'); btn.disabled = true;
    try { await api('POST', `/api/sessions/${s.id}/resume`, {}); } catch (e) { Dialog.error({ title: '대화를 다시 열지 못했습니다', detail: e.message }); } finally { btn.disabled = false; }
  };
  $('#btn-copy-resume').onclick = () => { const t = cur()?.resumeCmd; if (t) navigator.clipboard?.writeText(t); };
  $('#btn-home').onclick = goHome;
  // 전부 종료(v2.97): ⏻·창 ×·트레이가 같은 절차 — Electron 이면 메인의 quitAll() 한 길, 브라우저 모드면 여기서 같은 API(?wait=1)를 부른다.
  const liveSessions = () => sessions.filter(s => !['dead', 'exited', 'orphan'].includes(s.status));
  const workingSessions = () => sessions.filter(s => ['busy', 'attention', 'delegated', 'waiting'].includes(viewStatus(s)));
  // 「종료하는 중」(2026-11-24 새 모양): 어디까지 왔는지 두 단계로 보인다 — ① 대화와 도구 끝내기(데몬이 보내는 세션 목록에서 살아 있는 대화가 0 이 되면 끝) ② 남은 것이 없는지 확인(창이 닫힐 때까지).
  //   데몬은 종료 도중의 진행을 따로 알려 주지 않으므로, 이미 받는 세션 목록만으로 그린다(데몬 무수정). text 를 주면 단계 대신 그 글(브라우저 모드의 결과 · 실패)을 보인다.
  let quitShown = false, quitTotal = 0, quitText = '';
  function renderQuitting() {
    const el = $('#quitting'); if (!el || !quitShown) return;
    const result = !!quitText;
    $('#quitting-ico').innerHTML = Dialog.icon(result ? 'info' : 'power');
    $('#quitting-title').textContent = result ? 'IRIS 종료' : '종료하는 중입니다';
    $('#quitting-msg').textContent = result ? quitText : '끝나면 창이 저절로 닫힙니다.';
    const steps = $('#quitting-steps'); steps.hidden = result;
    if (result) return;
    const left = liveSessions().length; quitTotal = Math.max(quitTotal, left);
    const [a, b] = steps.children;
    a.className = left ? 'now' : 'done'; b.className = left ? '' : 'now';
    a.querySelector('small').textContent = quitTotal ? `${quitTotal - left} / ${quitTotal}` : '';
  }
  function showQuitting(text) {
    let el = $('#quitting');
    if (!el) {
      el = document.createElement('div'); el.id = 'quitting'; el.className = 'dlg quitting';
      el.innerHTML = '<div class="dlg-box" data-kind="busy" role="alertdialog" aria-live="polite"><div class="dlg-head"><span class="dlg-ico" id="quitting-ico"></span><div class="dlg-title" id="quitting-title"></div></div><div id="quitting-msg" class="dlg-msg"></div>'
        + '<ol class="dlg-steps" id="quitting-steps"><li><i></i><span>대화와 도구 끝내기</span><small></small></li><li><i></i><span>남은 것이 없는지 확인</span></li></ol></div>';
      document.body.appendChild(el);
    }
    if (!quitShown) quitTotal = liveSessions().length;
    quitShown = true; quitText = text || '';
    renderQuitting(); el.hidden = false;
  }
  const hideQuitting = () => { quitShown = false; quitText = ''; const el = $('#quitting'); if (el) el.hidden = true; };
  async function quitAll() {
    if (window.irisHost?.quitAll) { showQuitting(); return window.irisHost.quitAll(); }
    showQuitting();
    try {
      const r = await api('POST', '/api/shutdown?wait=1');
      const rep = r.report || {};
      showQuitting(rep.ok ? 'IRIS를 종료했습니다. 이 탭을 닫아도 됩니다.'
        : `종료했지만 확인하지 못한 것이 있습니다.\n${(rep.survivors || []).map(p => `· ${p.name || '이름 모름'} (PID ${p.pid})`).join('\n')}${rep.verified === false ? '\n· 대화가 쓰던 도구까지 끝났는지 확인하지 못했습니다.' : ''}\n자세한 기록: state\\shutdown-report.json`);
    } catch (e) { showQuitting(`종료 결과를 받지 못했습니다(${e.message}). 대화가 아직 실행 중일 수 있습니다.`); }
  }
  // 종료를 묻는 창(⏻ · 창 ×가 같이 쓴다): 닫히는 것과 남는 것을 두 줄로. 붉은 단추는 작업 중인 대화가 있을 때만(하던 일이 멈춘다).
  //   창 ×로 닫을 때는 「창만 내리기」(최소화 = 대화를 살려 둠)를 함께 내놓는다 — 창 쪽(preload)이 그 답을 알아들을 때만(closeMinimize).
  function askQuit(fromClose) {
    const n = liveSessions().length, w = workingSessions().length;
    const body = n ? `열려 있는 대화 ${n}개가 함께 닫힙니다.${w ? ` ${w}개는 작업 중이라 하던 일이 중간에 멈춥니다.` : ''}` : '열려 있는 대화가 없습니다.';
    return Dialog.confirm(body, { title: 'IRIS를 종료할까요?', icon: 'power', kind: w ? 'danger' : 'ask', danger: !!w, okLabel: '전부 종료',
      ledger: n ? [['end', '닫히는 것', `대화 ${n}개, 대화가 쓰던 도구`], ['keep', '남는 것', '대화 기록 — 다음에 「여기서 재개」로 이어 갑니다']] : null,
      extra: fromClose && window.irisHost?.closeMinimize ? '창만 내리기' : null });
  }
  $('#btn-shutdown').onclick = async () => { if ((await askQuit(false)) !== true) return; quitAll(); };
  // 창 × (Electron): 작업 중인 세션이 있을 때만 묻는다 — 대기 중 세션뿐이면 바로 닫는다(닫을 때마다 확인 창을 늘리지 않음)
  window.irisHost?.onCloseRequest?.(async () => {
    const w = workingSessions(); if (!w.length) return true;
    const r = await askQuit(true);
    return r === 'extra' ? 'minimize' : r === true;
  });
  window.irisHost?.onQuitting?.(() => showQuitting());
  window.irisHost?.onQuitCancel?.(() => hideQuitting());
  $('#btn-rail').onclick = () => { railAutoHidden = false; $('#app').classList.toggle('rail-hidden'); };   // 사용자가 직접 누르면 그 뜻을 존중(서랍 닫을 때 되돌리지 않음)
  // 작업목록 너비: 오른쪽 가장자리를 끌어 조절(180~560px), localStorage 'iris.railW'. 두 번 클릭 = 기본값(248). 접힌 상태에서는 끌지 않는다.
  (() => {
    const app = $('#app'), grip = $('#rail-resize'); if (!grip) return;
    const RAIL_MIN = 180, RAIL_MAX = 560, RAIL_DEF = 248;
    const apply = (w) => { app.style.setProperty('--rail-w', `${w}px`); };
    try { const w = Number(localStorage.getItem('iris.railW')); if (w >= RAIL_MIN && w <= RAIL_MAX) apply(w); } catch {}
    grip.onpointerdown = (e) => {
      if (app.classList.contains('rail-hidden') || e.button !== 0) return;
      e.preventDefault(); grip.setPointerCapture(e.pointerId); app.classList.add('resizing');
      const startX = e.clientX, startW = $('#rail').getBoundingClientRect().width; let w = startW;
      const move = (ev) => { w = Math.max(RAIL_MIN, Math.min(RAIL_MAX, Math.round(startW + ev.clientX - startX))); apply(w); };
      const up = () => { grip.onpointermove = null; grip.onpointerup = grip.onpointercancel = null; app.classList.remove('resizing'); try { localStorage.setItem('iris.railW', String(w)); } catch {} }; // 터미널 크기는 #term-wrap의 ResizeObserver가 맞춘다
      grip.onpointermove = move; grip.onpointerup = grip.onpointercancel = up;
    };
    grip.ondblclick = () => { apply(RAIL_DEF); try { localStorage.setItem('iris.railW', String(RAIL_DEF)); } catch {} };
  })();
  document.addEventListener('keydown', (e) => {
    // 확인 카드(v2.43): 대화 보기에서 카드가 떠 있고 입력창이 비어 있으면 숫자·y·n 한 글자 = 그 선택지(터미널과 같은 키)
    if (choiceKey(e)) return;
    if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); goHome(); FolderPicker.show(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); $('#btn-folder').click(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'b') { e.preventDefault(); $('#btn-rail').click(); }
    if (e.ctrlKey && e.key.toLowerCase() === 'd') { e.preventDefault(); toggleDash(); }
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); const first = modules.find(x => x.catalog !== false) || modules[0]; if (first) modClick(first.name); } // 첫 카탈로그 모듈: 미설치 → 설치 확인 · 실행 중 → 서랍 · 멈춤 → 설정
    if (e.ctrlKey && e.key === ',') { e.preventDefault(); Settings.isOpen() ? Settings.hide() : Settings.show(); }
    if (e.key === 'F2' && !e.ctrlKey && !e.altKey && !Settings.isOpen() && !FolderPicker.isOpen() && renameCurrentByKey()) { e.preventDefault(); return; }
    if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'm' && mode !== 'term') { e.preventDefault(); Voice.toggle(); }
    // Esc: 페이지 keydown(초점이 페이지 안일 때)과 Electron 메인의 before-input-event 중계(초점이 미리보기 iframe 안이라
    // keydown이 이 문서에 오지 않을 때) 두 길로 들어온다 → 한 함수(onEscape)로 처리, 같은 키를 두 번 처리하지 않게 300ms 가드.
    // e.code 도 보는 이유: 한글 IME가 키를 가로채면 e.key가 'Process'로 올 수 있다.
    if (e.key === 'Escape' || e.code === 'Escape') { e.preventDefault(); onEscape(); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 't' && current) { e.preventDefault(); setMode(mode === 'term' ? 'chat' : 'term'); }
    if (e.ctrlKey && /^[1-9]$/.test(e.key)) { const s = sessions[Number(e.key) - 1]; if (s) { e.preventDefault(); select(s.id); } }
  });
  let lastEscAt = 0;
  function onEscape() {
    const now = Date.now(); if (now - lastEscAt < 300) return; lastEscAt = now;
    if (drawerOpenFor('gate') && Dialog.isOpen()) return;
    if (renaming) { renaming.cancel(); return; }      // 이름 고치는 중 Esc = 고치기 취소만(작업 중단 아님, v2.85)
    if (window.Planner?.editing?.()) { window.Planner.onEscape(); return; } // 플래너에서 일정 이름을 고치는 중 Esc = 그 고치기 취소만(다른 서랍 · 판을 닫지 않는다)
    if (window.Manual?.isOpen?.()) { window.Manual.back(); return; } // 사용 설명서 위에서 Esc = 그 안의 한 단계만(크게 보기 → 찾기 지우기 → 닫기) — 작업 중단으로 새지 않는다
    if (Tutorial.isOpen()) { Tutorial.back(); return; } // 튜토리얼 위에서 Esc = 그 안의 한 단계 뒤로만(크게 보기 닫기·역할 다시 고르기) — 작업 중단으로 새지 않는다(v2.90 → v2.93)
    if (Voice.cancel()) return;                       // 🎤 녹음 중 Esc = 녹음 버림
    if (Settings.isOpen() && window.OntologyView?.back?.()) return; // 온톨로지에서 역할을 골랐거나 검색 중이면 Esc = 한 단계 뒤로만(서랍은 그대로, v2.91)
    if (Settings.isOpen()) { Settings.hide(); return; }
    if (MemGauge.isOpen()) { MemGauge.close(); return; } // 메모리 계기판 펼침 = Esc 로 닫기만(중단 아님)
    if (!$('#dash').hidden) { closeDrawer(); return; }
    if (SubPanel.isOpen()) { SubPanel.close(); ta.focus(); return; } // 보조 작업 서랍이 열려 있으면 Esc = 서랍만 닫힘(중단 아님)
    if (!$('#cam').hidden) { camStop(); return; }
    if (FolderPicker.isOpen()) { FolderPicker.hide(); return; }
    if (window.Planner?.onEscape()) return; // 플래너가 펴져 있으면 Esc = 대화 → 판 순서로 한 단계만 닫기 — 앞에 떠 있는 것(녹음 · 서랍 · 폴더 고르기)보다는 뒤, 작업 중단보다는 앞
    if (setupMode === 'switch') { setupMode = 'new'; renderSetup(); return; }
    if (window.UpdatePanel?.isOpen?.()) { window.UpdatePanel.close(); ta.focus(); return; } // 업데이트 칸이 열려 있으면 Esc = 그 칸만 닫힘(작업 중단 아님) — 앞에 떠 있는 것(설정 · 서랍 · 플래너)보다는 뒤
    // 확인 카드가 떠 있으면 Esc = 터미널과 같게 취소 키(ESC)를 그 세션에 보낸다(v2.43)
    if (mode === 'chat' && Approval.isOpen() && Approval.choose('\x1b')) { ta.focus(); return; }
    // 대화 화면에서도 터미널처럼 Esc = 진행 중인 작업 중단(작업 중인 세션에만 ESC 키를 보낸다). 터미널 화면은 xterm이 직접 보낸다.
    if (mode === 'chat' && cur()?.status === 'busy') { interrupt(); ta.focus(); return; }
    ta.focus();
  }
  // Electron 창: 메인이 잡은 Esc(초점이 어느 프레임에 있든)를 받는다. 브라우저 모드(irisHost 없음)면 keydown 한 길만.
  window.irisHost?.onEscape?.(() => { if (mode === 'term') return; onEscape(); });
  // 미리보기 iframe(PDF 뷰어 등)이 막 삽입되며 초점을 가져가면 입력창으로 되돌린다(삽입 4초 안에만 — 사용자가 직접 누른 미리보기는 그대로).
  window.addEventListener('blur', () => setTimeout(() => {
    const a = document.activeElement; if (!a || a.tagName !== 'IFRAME' || !a.closest('#chat')) return;
    const born = Number(a.dataset.born || 0); if (born && Date.now() - born < 4000) ta.focus();
  }, 0));

  // ---------- 꾸미기 설정 + 사용량 배터리 (app/settings.js) ----------
  Settings.init({ sessionCount: () => sessions.length, onShow: () => closeDrawer(), onChange: (c) => window.Planner?.applySettings(c) }); // 서랍은 한 번에 하나 — 설정을 열면 대시보드·모듈 서랍은 닫는다 · 설정이 바뀌면 플래너 화면도 바로 따라간다
  // ---------- 작업 완료 알림(app/notify.js, 2026-09-11): 데몬 status(done) → 오른쪽 아래 작은 알림(+창이 뒤면 OS 알림). 누르면 그 세션으로. ----------
  // ---------- 플래너(app/planner.js, 2026-11-22): 육각 단추 + 말풍선 + 달력 판. 폴더 열기는 영혼 안 폴더만(데몬이 검사), 대화 시작은 「첫 대화 해 보기」처럼 요청문만 채운다(보내기는 사용자). ----------
  Planner.init({
    openFolder: (p) => { fetch('/api/open-folder', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rel: p }) }).catch(() => {}); },
    chatIn: async (p, text) => {
      if (!p) return;
      // 입력창에 쓰던 요청이나 첨부가 있으면 다른 폴더의 새 작업에 섞이지 않게 먼저 묻는다(그대로 두기 = 아무 일도 하지 않음)
      const draftBox = $('#composer-text');
      if (draftBox.value.trim() || attachments.length) {
        if (!(await Dialog.confirm('입력창에 쓰던 요청이 있습니다. 이 폴더에서 새 작업을 시작하면 그 글은 지워집니다.', { title: '쓰던 요청을 지우고 시작할까요?', kind: 'warn', okLabel: '지우고 시작' }))) return;
        draftBox.value = ''; attachments.length = 0; renderAttach(); draftBox.dispatchEvent(new Event('input', { bubbles: true }));
      }
      wantSel = null; uncoverStage(); if (current) goHome({ keepStash: true });
      folder = { path: p, rel: p, name: String(p).split(/[\\/]/).filter(Boolean).pop() || p };
      render(); const box = $('#composer-text'); if (text) { box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); } box.focus(); box.setSelectionRange(box.value.length, box.value.length);
    },
    openSession: (id) => { if (sessions.some(s => s.id === id)) select(id); },
    hasSession: (id) => sessions.some(s => s.id === id),   // 줄의 「대화 열기」: 그 일을 넣은 대화가 아직 목록에 있는가
    openSettings: (pane) => { Settings.show(pane); },
    onCfg: (patch, at) => { Settings.applyRemote(patch, at); },   // 데몬이 바꾼 플래너 설정(말로 한 「잠시 조용히」)
    drawerOpen: () => Settings.isOpen() || !$('#dash').hidden,
  });
  Planner.applySettings(Settings.get());
  MemGauge.init({ notify: (n) => Notify.push(n), pick: (id) => { if (sessions.some(s => s.id === id)) select(id); } }); // 메모리 계기판(v2.78)
  Notify.init({ onPick: (id) => { if (String(id).startsWith('mod:')) { const [, name, view] = String(id).split(':'); if (!(drawerOpenFor(`mod:${name}`) && (!view || view === drawerView))) openModule(name, view || null); return; } if (sessions.some(s => s.id === id)) select(id); }, current: () => current, enabled: () => Settings.get().notifyDone !== false, osEnabled: () => Settings.get().notifyOs !== false });
  // ---------- 보조 작업(서브에이전트) 칩·서랍(app/subagents.js, 2026-09-11): 목록이 바뀌면 작업목록의 ⁺N을 다시 그린다 ----------
  // v2.40: 실행 중인 보조 수가 바뀌면 겉보기 상태(보조 작업 중)도 바뀌고, 보류해 둔 완료 알림의 해소 여부를 Notify가 판단한다.
  Approval.init({ send, current: () => current, onTerm: () => setMode('term') }); // 확인 카드(v2.43)
  // 인수 안내 카드(설치 패키지 v2, Task 21): IRIS Cowork 안내 카드는 그 모듈 서랍을 함께 펼친다.
  Handoff.init({ onOpenModule: (name) => { if (!drawerOpenFor(`mod:${name}`)) openModule(name); } });
  // 첫 실행 튜토리얼(v2.90): 「첫 대화 해 보기」 = 그 폴더를 고른 새 요청 화면 + 예시 문장을 채워 두기만(보내기는 사용자).
  window.Manual?.init(); // 사용 설명서: 설정 목차의 「사용 설명서」 → 큰 판(app/manual.js — 창 안의 글만 읽는다)
  window.NoticeBand?.init(); // 공지 띠: 제목 머리 바로 아래(첫 화면이면 무대 맨 위)의 한 줄 — 떠 있는 창이 아니라 Esc 와 무관하다(app/notice-band.js)
  Tutorial.init({ onFirstChat: ({ path: p, rel, name, agent, text }) => {
    wantSel = null; uncoverStage(); if (current) goHome({ keepStash: true });
    folder = { path: p, rel, name };
    if (AGENTS[agent] && sel.agent !== agent) { sel.agent = agent; saveSel(); renderSetup(); }
    render(); const ta2 = $('#composer-text'); ta2.value = text; ta2.dispatchEvent(new Event('input', { bubbles: true })); ta2.focus(); ta2.setSelectionRange(ta2.value.length, ta2.value.length);
  } });
  SubPanel.init({ send, current: () => current, onChange: (id) => { render(); if (id) Notify.onSubs(id, liveN(id), SubPanel.list(id).length, sessions.find(x => x.id === id)); } });

  // ---------- 각인(2026-09-10): 첫 실행 1회 `by SEJUN HAM` + 워드마크 두 번 클릭(Ctrl+Alt+I) = 별이 SEJUN HAM 으로 모임 ----------
  const SIG_NAME = 'SEJUN HAM';
  let sigTimer = 0;
  function sigShow({ name, motto, by, dur, delay, top }) {
    const el = $('#sig'); clearTimeout(sigTimer);
    el.classList.remove('run'); void el.offsetWidth; // 애니메이션 재시작
    $('#sig-name').textContent = name || ''; $('#sig-name').hidden = !name;
    $('#sig-motto').textContent = motto || '';
    el.classList.toggle('sig-by', !!by);
    el.classList.toggle('placed', top != null); el.style.top = top != null ? `${Math.round(top)}px` : ''; // placed = 별 글자 아래 정확한 자리(px), 아니면 세로 가운데
    el.style.setProperty('--sig-dur', dur + 'ms'); el.style.setProperty('--sig-delay', delay + 'ms');
    el.hidden = false; el.classList.add('run');
    sigTimer = setTimeout(() => { el.classList.remove('run'); el.hidden = true; }, dur + delay + 80);
  }
  function signature() {
    if (current) return; // 홈 화면(별이 보일 때)에서만
    const motto = Settings.health()?.about?.motto || '해결은 에이전트가, 정의는 우리가.';
    const r = IrisStars.signature(SIG_NAME);
    if (r) sigShow({ motto, dur: r.in + r.hold + r.out - 1400, delay: 1400, top: r.bottom + 44 }); // 별이 글자를 만들면 문장만 별 글자 아랫선에서 44px 아래, 가로 가운데(2026-09-11)
    else sigShow({ name: SIG_NAME, motto, dur: 4300, delay: 600 });                       // 끔·별자리·움직임 줄이기: 이름도 글자로
  }
  $('#wordmark').addEventListener('dblclick', (e) => { e.preventDefault(); signature(); });
  $('#iris').addEventListener('dblclick', (e) => { e.preventDefault(); signature(); }); // 중앙 애니메이션 두 번 클릭(v2.55, 2026-09-13 사용자 요청)
  document.addEventListener('keydown', (e) => { if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'i') { e.preventDefault(); signature(); } });
  // 첫 실행 각인(v2.55): `by SEJUN HAM` 크게 + 그 아래 문장, 둘 다 이스터에그 손글씨체(.sig-by). 별이 모이는 1.2초 연출이 끝난 뒤 한 번.
  // 손글씨체(3.2MB)는 글자가 보일 때에야 받기 시작해, 재실행 직후 데몬이 바쁘면 3초(font-display:block)를 넘겨
  // 대체 글자체(Segoe Script)로 그려졌다(v2.97.1, 2026-10-29 신고). → 페이지 시작 때 미리 받고, 다 받은 뒤 띄운다(최대 2.5초 더 기다림).
  const sigFont = (document.fonts?.load?.('40px "Nanum Pen Script"') || Promise.resolve()).catch(() => {});
  setTimeout(() => {
    Promise.race([sigFont, new Promise((r) => setTimeout(r, 2500))]).then(() => {
      if (!current) sigShow({ name: `by ${SIG_NAME}`, motto: Settings.health()?.about?.motto || '해결은 에이전트가, 정의는 우리가.', by: true, dur: 4200, delay: 500 });
    });
  }, 1300);
  window.irisHost?.onAbout?.(() => Settings.about()); // 트레이 메뉴 "IRIS-Face 정보…"

  // ---------- 검증용 미리보기 ?preview=<기록파일>&agent= ----------
  const qs = new URLSearchParams(location.search);
  if (qs.get('preview')) fetch(`/api/transcript-preview?path=${encodeURIComponent(qs.get('preview'))}&agent=${qs.get('agent') || 'claude'}`).then(r => r.json()).then((j) => { current = 'preview'; $('#view').hidden = false; IrisStars.setDim(true); $('#vh-title').textContent = '미리보기'; Transcript.render(j.items || [], j.meta); afterTranscript(j.meta); });

  fetch('/api/agents').then(r => r.json()).then((a) => { AGENTS = a; renderSetup(); flushLead(); });
  fetch('/api/agents/status').then(r => r.json()).then((j) => { ACCT = j || null; renderSetup(); }).catch(() => {});
  fetch('/api/antigravity/status').then(r => (r.ok ? r.json() : null)).then((j) => { if (j) { AGY = j; renderSetup(); } }).catch(() => {});
  connect(); autoGrow();

  // ---------- 키 입력 자가 복구(2026-09-10) ----------
  // 사용자가 창 안을 눌렀는데도 문서에 초점이 없으면(네이티브 대화상자·다른 창 간섭 뒤 OS 초점이 창 밖에 남은 상태)
  // 메인 프로세스에 blur→focus 를 부탁해 키보드 입력을 되살린다. 브라우저 모드(irisHost 없음)에서는 조용히 넘어간다.
  let refocusAt = 0, refocusTimer = 0;
  document.addEventListener('pointerdown', () => {
    // 방금 누른 단추로 브라우저가 열리면 그 창을 앞에 둔다.
    clearTimeout(refocusTimer);
    refocusTimer = setTimeout(() => {
      if (document.hasFocus() || !window.irisHost?.refocus || Date.now() - refocusAt < 1500) return;
      refocusAt = Date.now(); window.irisHost.refocus().catch(() => {});
      setTimeout(() => { if (mode === 'term' && term) term.focus(); else ta.focus(); }, 120);
    }, 60);
  }, true);
})();
