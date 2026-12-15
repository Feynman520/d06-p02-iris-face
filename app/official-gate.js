// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 계정 목록은 이 화면에서만 요청한다. 로그인 주소, 비밀번호, 인증 코드는 받지 않는다.
window.IrisGate = (() => {
  const titles = {claude:'Claude', codex:'Codex', antigravity:'Antigravity'};
  const groups = {claude:'anthropic', codex:'codex', antigravity:'google'};
  const themes = ['panel','graphite','forest','light','term'];
  const $ = id => document.getElementById('ig-' + id);
  const esc = value => String(value ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const short = email => email?.split('@')[0] || '—';
  const icon = name => window.Icons.svg(name,16);
  let enabled = false, layer, info, host, last = null, timer, seq = 0, writing = false, currentAgent = '';
  let boot = null, pendingRead = false, showing = false, retryAt = 0;
  let accountUsage=false, readAt=0;
  // 응답 뒤에 같은 계정의 상태 알림이 늦게 와도 거절 사유를 그대로 보여 준다.
  let refusal = null;
  function rejectionText(data) {
    if (!refusal) return '';
    const s = data[refusal.agent];
    if (refusal.reason==='browser' && (s?.problem==='browser'||s?.linkProblem==='browser')) { refusal=null; return ''; }
    const key = JSON.stringify([s?.selected, s?.actual, s?.state, s?.pending]);
    if (refusal.key === undefined) refusal.key = key;
    if (refusal.key !== key) { refusal = null; return ''; }
    return refusal.message;
  }
  const tool = (action, agent, text, {id='', title=text, glyph, label=false, disabled=false}={}) =>
    `<button type="button" data-action="${action}" data-agent="${agent}" data-id="${esc(id)}"` +
    ` title="${esc(title)}" aria-label="${esc(title)}"${action==='forget'?' class="danger"':glyph==='key'?' class="sign-in"':''}${disabled?' disabled':''}>` +
    (glyph ? icon(glyph) : '') + (!glyph || label ? esc(text) : '') + '</button>';

  function theme(value) {
    layer.dataset.theme = themes.includes(value) ? value : 'panel';
    $('theme').value = layer.dataset.theme;
  }
  function mount() {
    if (layer) return;
    layer = document.getElementById('gate-dashboard');
    info = $('info');
    let saved;
    try { saved = localStorage.getItem('tc-theme'); } catch {}
    theme(saved);
    $('theme').addEventListener('change', e => {
      theme(e.target.value);
      try { localStorage.setItem('tc-theme', layer.dataset.theme); } catch {}
    });
    layer.addEventListener('click', e => {
      const b = e.target.closest('button[data-action]');
      if (!b || b.disabled) return;
      const {action, agent, id} = b.dataset;
      perform(action, agent, id);
    });
    document.addEventListener('visibilitychange', () => {
      clearTimeout(timer);
      host.visible?.(showing && !document.hidden);
      if (showing && !document.hidden) { reload(); tick(); }
    });
  }

  const elapsed = seconds => seconds < 3600 ? `${Math.floor(seconds/60)}분` :
    seconds < 86400 ? `${Math.floor(seconds/3600)}시간 ${Math.floor(seconds%3600/60)}분` :
    `${Math.floor(seconds/86400)}일 ${Math.floor(seconds%86400/3600)}시간`;
  function resetText(t) {
    const s = (t - Date.now()) / 1000;
    return s < 60 ? '1분 미만' : elapsed(s);
  }
  function checkedAt(at) {
    const d=new Date(at);
    return (d.toDateString()===new Date().toDateString()?'':(d.getMonth()+1)+'/'+d.getDate()+' ')+clock(at);
  }
  // 색은 남은 비율을 기준으로 두 화면에서 똑같이 정한다.
  const quotaLevel = pct => pct==null ? 'na' : pct<=15 ? 'bad' : pct<=40 ? 'warn' : 'ok';
  function gauge(label, remaining, reset, checked) {
    const known = Number.isFinite(remaining) && remaining >= 0 && remaining <= 100;
    const timed = Number.isFinite(reset) && reset > 0;
    const expired = timed && reset <= Date.now();
    if (!known || expired) {
      return `<div class="gauge none"><div class="lab"><span>${label}</span><b>—</b></div>` +
        `<div class="track"></div><div class="rst">${expired?'초기화 후 확인 중':'미확인'}</div></div>`;
    }
    const rounded=Math.round(remaining+1e-10);
    // 헤더에서 잔량을 먼저 반올림한다. 6.5% 남으면 잔량 7%, 사용률 93%다.
    const used=100-remaining;
    const pct = used>0 && used<1 ? '1% 미만' : remaining>0 && remaining<1 ? '99% 초과' : (100-rounded)+'%';
    const color = quotaLevel(rounded);
    const time = timed ? `<b>${resetText(reset)}</b> 뒤 초기화` : '초기화 시각 미확인';
    const note = `${label} 한도의 ${pct} 사용` + (checked ? ` · ${checkedAt(checked)} 확인` : '') +
      (timed ? ` · ${new Date(reset).toLocaleString('ko-KR')} 초기화` : '');
    return `<div class="gauge ${color}" title="${esc(note)}"><div class="lab"><span>${label}</span><b>${pct}</b></div>` +
      `<div class="track"><div class="fill ${color}" style="width:${used}%"></div></div><div class="rst">${time}</div></div>`;
  }
  // 계정 추가는 대화 계정을 바꾸지 않는다. 예전에 주소만 등록한 계정도 같은 공식 로그인을 사용한다.
  function needsLogin(agent,s,a) {
    // oneLogin = 공식 로그인이 하나뿐인 옛 방식의 안티그래비티(데몬이 알려 준다). 계정마다 폴더를 쓰는 방식에서는 클로드 · 코덱스와 같은 길이다.
    return accountUsage && !s.oneLogin && !s.needsConsent && s.selected!==a.id &&
      (!a.quota?.linked || a.quota.issue==='login');
  }
  // 계정은 추가한 순서가 아니라 이름순으로 보여 준다(2026-12-15 사용자 지정). 숫자는 크기로 견준다(gh2 다음에 gh10).
  // 저장된 순서는 바꾸지 않는다 — 대시보드와 설정의 「계정」이 이 함수를 함께 쓴다.
  const byName = list => [...list].sort((a,b)=>String(a.email).localeCompare(String(b.email),'en',{numeric:true}));
  // 계정 한 줄의 상태. 대시보드와 설정의 「계정」이 같은 말을 보여 주도록 판정은 여기 하나만 둔다.
  function accountState(agent, s, a) {
    const selected = s.selected === a.id;
    const confirmed = selected && !s.pending && (s.state === 'ok' || s.state === 'limit');
    const signedIn=agent==='antigravity' && !selected && s.actual===a.email && ['mismatch','unselected'].includes(s.state);
    const paused = selected && s.state === 'limit';
    const adding=selected && s.adding;
    const checking=selected && !adding && (s.pending || s.starting);
    // 공식 프로그램에 이미 이 계정으로 로그인되어 있으면 다시 로그인시키지 않고 「이 계정 사용」을 먼저 내놓는다
    const login=!signedIn && needsLogin(agent,s,a);
    const signedOut=selected && ['signedOut','auth','unsupported','mismatch'].includes(s.state);
    const failedLogin=selected && !confirmed && !checking && !signedOut && !adding;
    const status=paused?'한도 도달':checking?'확인 중':signedOut?'다시 로그인':
      login?(a.quota?.linked?'다시 로그인':'로그인 필요'):failedLogin?'확인 실패':'';
    return {selected,confirmed,signedIn,paused,adding,checking,login,signedOut,failedLogin,status,inUse:!!(confirmed||adding)};
  }
  function accountRow(agent, s, a) {
    const {selected,confirmed,signedIn,paused,adding,checking,login,signedOut,failedLogin,status,inUse}=accountState(agent,s,a);
    const details=a.quota;
    const googleHistory=agent==='antigravity' && (s.adding || s.state==='mismatch');
    const showRow=confirmed || !selected || ((s.starting || googleHistory) && details?.cached);
    const q = (showRow && details?.usage) || (confirmed && s.usage) || {};
    const claude = agent === 'claude';
    const type = a.plan || '구독제 미확인';
    const google=agent==='antigravity';
    const flag=status?`<span class="mk last ${checking?'checking':'relogin'}">${status}</span>`:'';
    const updated = showRow && (details?.at || (confirmed && s.usageAt)) || 0;
    const cached=!!details?.cached;
    const failed=(confirmed && s.usageUnavailable) || details?.issue==='unavailable';
    // 계정 줄에는 확인 시각을 적지 않는다(2026-12-14 사용자 지정 — 「사용량 확인 HH:MM:SS」에 이어 지난 값의 「마지막 확인 HH:MM:SS」도 삭제).
    // 언제 확인한 값인지는 막대에 마우스를 올렸을 때의 말풍선에만 남는다.
    // 구글 계정 줄의 「구글 로그인 완료」 · 「구글 로그인 필요」도 적지 않는다(같은 날 사용자 지정) — 로그인된 줄은 화살표 단추, 로그인이 필요한 줄은 열쇠 단추로 구별된다.
    const note=failed?'사용량 확인 실패':signedIn||(!selected&&google)?'':
      !updated&&!login&&(confirmed||details?.linked&&!selected)&&!s.needsConsent?'사용량 확인 중':'';
    const time=note?`<span class="usage-time${failed?' warn':''}">${note}</span>`:'';
    // 안티그래비티의 유료 계정은 Claude · GPT 몫도 주지만 쓰지 않으므로 Gemini 만 보여 준다(2026-12-15 사용자 지정).
    const usage = gauge(google?'Gemini 7일':'7일', q.d7, q.reset7, updated) +
      (q.h5!=null ? gauge(google?'Gemini 5시간':'5시간', q.h5, q.reset5, updated) : '') +
      (claude && q.fable!=null ? gauge('Fable 7일', q.fable, q.resetFable,updated) : '');
    const locked = !!s.pending || !!s.linking || s.state==='damaged';
    const googleLogin=google && !!s.oneLogin && !selected && !signedIn;
    const saved=!s.oneLogin && !selected && details?.linked;
    const title=login?(details?.linked?'다시 로그인':'로그인'):signedOut?'다시 로그인':googleLogin?'구글 로그인':'이 계정 사용';
    let primary='';
    if(inUse)primary=`<span class="selected" title="현재 선택한 계정">${icon('check')}${paused||adding?'선택됨':'사용 중'}</span>`;
    else if(!checking && !failedLogin)primary=tool(login?'login':signedIn?'adopt':saved?'switch':'connect',agent,title,{
      id:a.id,title:`${a.email} · ${title}`,glyph:login||signedOut||googleLogin?'key':'swap',disabled:locked
    });
    const actions=primary+tool('forget',agent,'목록에서 빼기',{
      id:a.id,title:`${a.email} 계정을 목록에서 빼기`,glyph:'close',disabled:locked
    });
    const working = confirmed && active.some(r=>r.agent===agent);
    // 지금 쓰는 계정 = 이름 앞의 노란 왕관(2026-12-14 사용자 지정 "사용 중인 계정에 노란색 왕관 다시 표시"). 「사용 중 · 선택됨」 표시와 같은 조건이다.
    const crown=inUse?`<span class="crown" title="지금 사용 중인 계정">${icon('crown')}</span>`:'';
    return `<div class="row${working?' working':''}"><div class="who"><b title="${esc(a.email)}">${crown}<span class="name">${esc(short(a.email))}</span>${flag}</b>` +
      `<span class="plan" title="${esc(a.planCached?'마지막으로 확인한 구독제 · '+type:type)}">${esc(type)}</span>${time}</div><div class="gauges${cached?' cached':''}">${usage}</div><div class="ops">${actions}</div></div>`;
  }
  function notice(text, actions='', kind='') {
    return `<div class="row note ${kind}"><span>${esc(text)}</span>${actions?`<div class="tools">${actions}</div>`:''}</div>`;
  }
  function service(agent, s) {
    const name = titles[agent], locked = s.state === 'locked';
    const heading = `<div class="row grp ${groups[agent]}" data-group="${agent}"><b>${name.toUpperCase()}</b>` +
      `<span>${locked?'곧 열립니다':'계정 '+s.accounts.length+'개 · 사용한 비율'+(s.refreshing?' · 확인 중':'')}</span></div>`;
    if (locked) return heading;
    const googleAdded=agent==='antigravity' && s.linkProblem==='added' && !!s.actual && s.state==='mismatch';
    const browserError='브라우저를 열지 못했습니다. 기본 브라우저 설정을 확인해 주세요.';
    const googleIssues={
      googleVerify:'구글에서 계정 확인을 요청했습니다. 브라우저에서 구글 계정 확인을 마친 뒤 다시 로그인해 주세요.',
      googleBrowser:browserError,
      googlePlan:'안티그래비티의 요금제 목록을 확인하지 못했습니다. 요금제를 선택하지 않았습니다. 다시 로그인해 주세요.',
      googleTimeout:'로그인 시간이 지났습니다. 계정 추가를 다시 눌러 주세요.'
    };
    const planOptions=agent==='antigravity' && (s.pending||s.linking) && s.planOptions;
    const picking=planOptions?.length>0;
    let notes = '';
    if (s.pending) {
      if(!picking)notes = notice(s.switching?'선택한 계정을 확인하고 있습니다.':s.adding?'구글 계정 추가 중입니다. 브라우저에서 새 계정으로 로그인해 주세요. 기존 대화에 쓸 계정은 그대로 유지됩니다.':
        '공식 로그인 화면에서 계정을 선택해 주세요. 연결을 확인하는 중입니다.',tool('cancel',agent,'취소'));
    } else {
      if (s.starting) {
        notes=notice('공식 프로그램에서 로그인한 계정을 확인하고 있습니다.');
      } else if (s.state==='limit') {
        notes = notice('현재 계정의 한도에 도달했습니다. 이전 요청은 자동으로 반복하지 않습니다.',
          tool('retry',agent,'한도 회복 후 계속하기'),'warn');
      } else if (googleAdded) {
        // 계정을 추가한 직후에는 안내 글을 띄우지 않는다(2026-12-14 사용자 지정 "이런 문구들은 아예 다 안 뜨게") — 새 계정의 줄에 「구글 로그인 완료」와 「이 계정 사용」 단추가 있다.
      } else if (s.actual && ['unselected','mismatch'].includes(s.state)) {
        notes = notice((s.state==='mismatch' ? '선택한 계정과 달라 요청을 멈췄습니다. ' : '') + `공식 프로그램에 로그인된 계정은 ${s.actual}입니다.`,
          tool('adopt',agent,'이 계정 사용'),s.state==='mismatch'?'warn':'');
      } else if (s.message || !s.accounts.length) {
        const message = s.needsConsent ? (s.accounts.some(a=>a.quota?.switchable)?
          '‘이 계정 사용’ 또는 ‘Claude 계정 추가하기’를 누르면 이 PC에서 클로드 구독 계정 연결과 사용량 확인을 허용합니다.' :
          '‘Claude 계정 추가하기’를 누르면 이 PC에서 클로드 구독 계정 연결과 사용량 확인을 허용합니다.') :
          s.message || '공식 프로그램에서 로그인해 주세요.';
        // 로그인은 해당 계정 옆에서만 안내한다. 일시적인 확인 실패로 로그인을 요구하지 않는다.
        notes = notice(s.state==='unknown' ? message+' 잠시 뒤 전체 한도 조회를 눌러 주세요.' : message,
          '',s.state==='unselected'?'':'warn');
      }
      if (s.problem==='failed') {
        const matched = s.state==='ok' || s.state==='limit';
        notes += notice(matched ? '직전 로그인 시도를 마치지 못했습니다. 현재 로그인한 계정은 선택한 계정과 일치합니다.' :
          '로그인을 끝내지 못했습니다. 공식 로그인 화면에서 다시 확인해 주세요.','','error');
      }
      // 잘 끝났거나 사용자가 스스로 한 일(추가됨 · 이미 있는 계정 · 취소함 · 같은 계정으로 돌아옴)은 글로 알리지 않는다(2026-12-14 사용자 지정).
      // 남기는 안내 = 진행 중(취소 단추가 달린 줄) · 사용자가 무언가 해야 하는 경고와 오류.
      if (s.problem==='mismatch') notes += notice(agent==='antigravity'?
        '구글에서 다른 계정을 확인했습니다. 안티그래비티 앱에서 원하는 계정으로 로그인한 뒤 ‘전체 한도 조회’를 눌러 주세요.':
        '선택한 계정과 다른 계정으로 로그인했습니다. 기존 선택을 유지했습니다.','','warn');
      if (s.problem==='folder') notes += notice('기존 대화 폴더를 연결할 수 없어 계정을 바꾸지 않았습니다.','','warn');
      if (s.problem==='browser') notes += notice(browserError,'','error');
      if (agent==='antigravity' && googleIssues[s.problem]) notes+=notice(googleIssues[s.problem],'','error');
    }
    if (picking) {
      const choices=planOptions.map(({id,label})=>tool('select-plan',agent,
        label==='Antigravity Starter Quota'?'기본 제공량 (Antigravity Starter Quota)':label,{id})).join('');
      notes+=notice('안티그래비티에서 사용할 요금제를 선택해 주세요.',choices+
        tool(s.linking?'cancel-link':'cancel',agent,'로그인 취소'),'plan-choice');
    } else if (s.linking) notes+=notice('브라우저에서 계정을 선택해 주세요. 기존 대화는 계속할 수 있습니다.',
      tool('cancel-link',agent,'로그인 취소'));
    const issue={
      ...googleIssues,
      unverified:'안티그래비티에서 새 계정을 확인하지 못했습니다. 기존 계정은 목록에 남겨 두었습니다.',
      stopped:'안티그래비티 로그인이 끝나지 않아 계정을 추가하지 못했습니다. 기존 계정은 그대로입니다. 구글 로그인 화면을 확인한 뒤 다시 시도해 주세요.',
      mismatch:'선택한 주소와 로그인한 계정이 다릅니다. 기존 연결은 그대로 유지했습니다.',
      browser:browserError,
      failed:'로그인을 마치지 못했습니다. 기존 계정으로 대화를 계속할 수 있습니다.'}[s.linkProblem];
    // 「이메일로 추가」(주소만 목록에 적는 단추와 입력 칸)는 없앴다(2026-12-14 사용자 지정) — 구글 계정은 공식 로그인으로만 추가한다.
    if(issue)notes+=notice(issue,'','warn');
    if(s.historyError)notes+=notice('마지막 확인값을 저장하지 못했습니다. 다시 시작하면 새로 확인합니다.','','warn');
    return heading + notes + byName(s.accounts).map(a=>accountRow(agent,s,a)).join('');
  }

  // 값이 그대로인 동안에는 버튼과 작업 애니메이션을 새로 만들지 않는다.
  const markup = new Map();
  function update(id, html) {
    if (markup.get(id)===html) return;
    const node = $(id), focused = node.contains(document.activeElement) ? document.activeElement.dataset : null;
    node.innerHTML = html;
    markup.set(id,html);
    if (focused) {
      const next = [...node.querySelectorAll('button:not(:disabled)')].find(b =>
        ['action','agent','id'].every(k=>b.dataset[k]===focused[k]));
      (next || document.getElementById('dash-close'))?.focus({preventScroll:true});
    }
  }
  // 화면을 닫거나 테마를 바꾸는 동작은 계정 응답과 무관하다.
  function syncButtons() {
    const reloadButton=document.getElementById('dash-reload');
    const busy=writing || refreshing();
    // 공용 서랍의 새로고침은 다른 모듈에서만 보인다.
    if(reloadButton){reloadButton.hidden=showing;reloadButton.disabled=showing && busy;}
    layer.setAttribute('aria-busy',String(busy));
    for(const b of layer.querySelectorAll('button[data-action]')) {
      const locked=writing || (retryAt>0 && !!b.dataset.agent);
      if(locked && !b.disabled){ b.dataset.gateBusy='1'; b.disabled=true; }
      else if(!locked && b.dataset.gateBusy){ delete b.dataset.gateBusy; b.disabled=false; }
    }
  }
  function disconnected(sent=false) {
    $('live').textContent='연결 끊김';
    $('dot').classList.add('off');
    layer.classList.add('stale');
    retryAt=Date.now()+5000;
    info.textContent=sent?'처리 결과를 확인하지 못했습니다. 같은 요청을 반복하지 않고 5초 뒤 계정 상태만 확인합니다.':
      '계정 정보를 읽지 못했습니다. 5초 뒤에 다시 확인합니다.';
    renderAccounts();
  }
  const refreshing=()=>!retryAt && Object.values(last || {}).some(s=>s.refreshing);
  // 첫 로그인은 대화에 쓸 계정을 정한다. 그 뒤의 추가 로그인은 선택을 유지한다.
  const addAction=s=>s.selected?'link':'connect';
  const addDisabled=s=>!s || s.pending || s.linking || s.state==='damaged' || s.state==='locked';
  function renderAccounts() {
    if (!showing) return;
    const agents = Object.keys(titles).filter(agent=>last?.[agent]);
    const add = agents.filter(agent=>last[agent].state!=='locked').map(agent=>{
      const s=last[agent];
      return tool(addAction(s),agent,'＋ '+titles[agent]+' 계정 추가하기',{disabled:addDisabled(s)});
    });
    const checking=refreshing();
    update('tools',add.join('') + tool('refresh','',checking?'전체 조회 중':'전체 한도 조회',
      {glyph:'refresh',label:true,disabled:checking}));
    // 처음 목록을 못 받아도 전체 조회 버튼은 사용할 수 있다.
    if(!last){syncButtons();return;}
    update('rows',agents.map(a=>service(a,last[a])).join('') || '<div class="empty">계정 정보를 확인할 수 없습니다.</div>');
    syncButtons();
    if (currentAgent) {
      layer.querySelector(`[data-group="${currentAgent}"]`)?.scrollIntoView({block:'nearest'});
      currentAgent = '';
    }
  }

  // 대화 상태와 화면에 이미 도착한 사용량만 쓴다. 대화 본문·작업 폴더·로그인 정보는 복제하지 않는다.
  const clock = t => new Date(t).toTimeString().slice(0,8);
  const tokenNumber = new Intl.NumberFormat('ko-KR');
  const count = n => Number.isSafeInteger(n) && n>=0 ? tokenNumber.format(n) : '—';
  const finished = new Set(['dead','exited','orphan']);
  const tasks = new Map(), recent = [];
  let active = [], total = 0, live = 0, tokens = null;
  function currentName(agent) {
    const s = last?.[agent];
    return s && !s.pending && ['ok','limit'].includes(s.state) ? short(s.accounts.find(a=>a.id===s.selected)?.email) : '—';
  }
  function observe(sessions, statusEvent) {
    if (!enabled) return;
    total = sessions.length;
    live = sessions.filter(s=>!finished.has(s.status)).length;
    const ids = new Set();
    for (const s of sessions) {
      if (!Object.hasOwn(titles,s.agent)) continue;
      ids.add(s.id);
      const prior = tasks.get(s.id);
      // 프로그램을 켜는 동안에도 잠시 busy가 된다. 실제 요청을 받았다는 신호가 있어야 기록한다.
      const done = statusEvent?.id===s.id && statusEvent.done===true;
      const busy = ['busy','delegated','waiting','attention'].includes(s.status);
      if (busy) {
        const unchanged = prior?.agent===s.agent && prior.pidAt===s.pidAt;
        tasks.set(s.id,{agent:s.agent, pidAt:s.pidAt, model:s.modelActual || s.modelLabel || s.model || '—',
          effort:s.effort || '—', status:s.status, done:done || (unchanged && prior.done),
          start:unchanged ? prior.start : Date.now(), account:unchanged ? prior.account : currentName(s.agent)});
      } else if (prior) {
        tasks.delete(s.id);
        if (!done && !prior.done) continue;
        recent.unshift({...prior, end:Date.now(), status:finished.has(s.status)?'종료됨':'작업 종료'});
        if (recent.length>25) recent.pop();
      }
    }
    for (const id of tasks.keys()) if (!ids.has(id)) tasks.delete(id);
    active = [...tasks.values()];
    if (showing) { renderActivity(); renderAccounts(); }
  }
  function usage(value) {
    tokens = value ? {in:value.in,out:value.out,read:value.cacheRead,create:value.cacheCreation} : null;
    if (showing) renderTokens();
  }
  function renderTokens() {
    $('input').textContent = count(tokens?.in);
    $('output').textContent = count(tokens?.out);
    $('read').textContent = count(tokens?.read);
    $('create').textContent = count(tokens?.create);
  }
  function renderActivity() {
    const now = Date.now();
    $('uptime').textContent = boot===null?'—':elapsed(Math.max(0,(now-boot)/1000));
    $('sessions').textContent = `${live} / ${total}`;
    $('active-count').textContent = active.length ? `${active.length}건` : '';
    const labels = {attention:'확인 필요',delegated:'보조 작업 중',waiting:'보조 응답 대기'};
    update('act',active.map(r => {
      const subtitle = [titles[r.agent], r.account==='—'?currentName(r.agent):r.account, labels[r.status]].filter(Boolean).join(' · ');
      return `<div class="act"><span class="spin"></span><div class="t"><b title="${esc(r.model)}">${esc(r.model)}</b>` +
        `<span class="eff">${esc(r.effort)}</span><span>${esc(subtitle)}</span></div>` +
        `<span class="el" title="이 창에서 작업을 확인한 뒤 지난 시간">${Math.max(0,Math.round((now-r.start)/1000))}<small> s</small></span></div>`;
    }).join('') || '<div class="act idle">대기 중 — 처리 중인 요청 없음</div>');
    $('recent-count').textContent = recent.length ? `이 창에서 확인한 ${recent.length}건` : '';
    update('recent', recent.map(r=>`<tr><td class="mute mono">${clock(r.start)}</td>` +
      `<td><span class="prov ${groups[r.agent]}">${titles[r.agent]}</span></td>` +
      `<td class="model" title="${esc(r.model)}">${esc(r.model)}</td><td class="mute account">${esc(r.account)}</td>` +
      `<td class="eff">${esc(r.effort)}</td><td class="r num">${((r.end-r.start)/1000).toFixed(1)}s</td><td>${r.status}</td></tr>`).join('') ||
      '<tr><td colspan="7" class="mute">아직 요청 없음</td></tr>');
  }

  // 평소에는 경과 시간만 바꾼다. 연결이 끊기면 저장된 상태만 다시 읽고 계정 조작은 반복하지 않는다.
  function tick() {
    clearTimeout(timer);
    if (!showing || document.hidden) return;
    renderActivity();
    renderAccounts();
    if (!pendingRead && !writing && (retryAt ? Date.now()>=retryAt :
      Date.now()-readAt>=15_000 || Object.values(last || {}).some(s=>s.pending || s.linking || s.refreshing))) reload();
    timer = setTimeout(tick,1000);
  }
  async function request(action,body) {
    const id=++seq;
    let status,data;
    // 공식 프로그램이 직접 브라우저를 여는 서비스에서도 창이 초점을 되찾지 않게 한다.
    if(action==='link'||action==='connect')host.openingBrowser?.();
    const desktop=action==='link'?window.irisHost?.linkCodex:action==='connect'?window.irisHost?.connectCodex:null;
    if(body?.agent==='codex' && desktop) {
      // 데스크톱에서는 앞에 있는 IRIS 창이 공식 브라우저를 연다. 실패해도 같은 요청을 반복하지 않는다.
      ({status,data}=await desktop(body.id,body.sameAccountOnly===true));
    } else {
      const r=await fetch('/api/gate'+(action?'/'+action:''),{method:action?'POST':'GET',cache:'no-store',
        signal:typeof AbortSignal!=='undefined'?AbortSignal.timeout?.(45000):undefined,
        headers:{'X-IRIS-Gate':'1','Content-Type':'application/json'},body:action?JSON.stringify(body):undefined});
      status=r.ok?200:r.status;
      data=await r.json();
    }
    if (id!==seq || !showing) return;
    if (status!==200) {
      const known=status===409 && !!data?.gateReason && typeof data.error==='string';
      throw Object.assign(new Error(known?data.error:'계정을 확인하지 못했습니다.'),{known,reason:data?.gateReason});
    }
    if (!data || !Object.keys(titles).some(a=>data[a]) ||
        Object.keys(titles).some(a=>data[a] && !Array.isArray(data[a].accounts))) throw Error('계정 상태를 읽지 못했습니다.');
    last=data;
    retryAt=0;
    readAt=Date.now();
    // 창이 열린 뒤 처음 계정을 확인했으면 아직 실행 중인 작업에만 붙인다.
    for (const task of active) if (task.account==='—') task.account=currentName(task.agent);
    $('live').textContent='연결됨';
    $('dot').classList.remove('off');
    layer.classList.remove('stale');
    info.textContent=rejectionText(data);
    renderAccounts();
    renderActivity();
  }
  // 안내는 한 줄에 한 문장씩 쓴다. 계정 주소는 공통 대화상자의 일반 텍스트로만 표시한다.
  function points(lines) {
    return '<ul class="ig-points">'+lines.map(line=>'<li>'+esc(line)+'</li>').join('')+'</ul>';
  }
  function accountPrompt(agent,s,a,adopt) {
    const target=adopt?s.actual:a.email;
    const same=!adopt && a.id===s.selected;
    const title=same?target+' 계정에 다시 로그인할까요?':target+' 계정으로 변경할까요?';
    const okLabel=same?'다시 로그인':'이 계정 사용';
    const lines=[];
    if(s.needsConsent) {
      lines.push('이 PC에서 클로드 구독 계정의 직접 연결을 허용합니다.',
        '사용량에 따라 따로 요금이 부과되는 방식으로 전환하지 않습니다.');
    }
    if(adopt) lines.push('공식 프로그램에 로그인한 계정을 사용합니다.');
    else lines.push('공식 로그인 창에서 위 계정으로 로그인해 주세요.');
    if(!same) lines.push('다음 요청부터 모든 '+titles[agent]+' 대화에 이 계정을 씁니다.',
      '대화를 이어가면 이전 메시지와 첨부 파일도 이 계정에서 처리할 수 있습니다.');
    else lines.push('기존 대화와 첨부 파일은 그대로 유지됩니다.');
    return {title,okLabel,html:points(lines)};
  }
  async function perform(action,agent,id){
    if (!showing || writing) return;
    if(!['refresh','link','login','connect','switch','adopt','forget','retry','cancel','cancel-link','select-plan'].includes(action))return;
    if(action==='refresh'){agent='';id='';}
    if (retryAt && action!=='refresh') return;
    const s=last?.[agent],a=s?.accounts.find(x=>x.id===id);
    const picking=action==='select-plan';
    if(picking && (agent!=='antigravity' || !(s?.pending || s?.linking) || !s.planOptions?.some(o=>o.id===id)))return;
    if(action==='refresh' && refreshing())return;
    // 저장한 로그인은 전환만 한다. 브라우저를 여는 동작과 구분한다.
    if((action==='switch' || action==='connect') && !s?.oneLogin && a?.quota?.linked && id!==s.selected){
      if(a.quota.switchable===undefined){
        info.textContent='계정 전환 기능을 적용하려면 작업을 마친 뒤 ⏻로 아이리스를 종료하고 다시 열어 주세요.';
        return;
      }
      action='switch';
    }
    if(action==='switch' && (addDisabled(s) || !a?.quota?.switchable || a.id===s.selected))return;
    const adding=!id && (action==='link'||action==='connect');
    const signingIn=action==='login';
    if(adding) {
      if(addDisabled(s) || action!==addAction(s))return;
    } else if(action==='link')return;
    if(signingIn){
      if(addDisabled(s) || !a || !needsLogin(agent,s,a))return;
      action='link';
    }
    const sameKey=action==='connect' && !!id && id===s?.selected && !s.needsConsent &&
      ['signedOut','auth','unsupported','mismatch'].includes(s.state);
    if(!adding && (action==='connect'||action==='adopt')){
      if(addDisabled(s) || (id && !a) || (action==='adopt' && !s.actual))return;
      const googleReady=agent==='antigravity' && action==='adopt' &&
        s.accounts.some(row=>row.email===s.actual && (!id || id===row.id));
      if(!sameKey && !googleReady && !await Dialog.confirm('',accountPrompt(agent,s,a,action==='adopt')))return;
    }
    if(action==='forget'&&(!a||!await Dialog.confirm('',{
      title:a.email+' 계정을 목록에서 뺄까요?',okLabel:'목록에서 빼기',
      html:points(['IRIS Gate 목록에서만 계정을 뺍니다.','공식 프로그램의 로그인과 대화 기록은 그대로 유지됩니다.'])
    })))return;
    if (!showing || writing || (retryAt && action!=='refresh')) return;
    // 사용자가 확인창을 읽는 사이 다른 창에서 현재 계정이나 대상이 바뀔 수 있다.
    const now=last?.[agent];
    if(agent && (!s || !now || s.selected!==now.selected || s.actual!==now.actual ||
       s.pending!==now.pending || s.linking!==now.linking || s.needsConsent!==now.needsConsent ||
       (id && !picking && (!a || !now.accounts.some(row=>row.id===id && row.email===a.email &&
         (!signingIn || needsLogin(agent,now,row))))))){
      info.textContent='계정 상태가 바뀌었습니다. 목록을 확인하고 다시 선택해 주세요.';
      return;
    }
    const next=seq+1;
    refusal=null;
    writing=true;
    syncButtons();
    info.classList.add('busy');
    info.textContent=action==='refresh'?'공식 프로그램에서 계정을 확인하고 있습니다.':
      action==='switch'?'선택한 계정을 확인하고 있습니다.':
      (action==='connect'||action==='link')?'브라우저를 열고 있습니다.':'처리 중입니다.';
    try {
      await request(action,action==='refresh'?(accountUsage?{background:true}:{}):
        {agent,id:id||null,consent:true,expected:action==='adopt'?s.actual:undefined,
        ...(action==='switch'||(action==='adopt'&&agent==='antigravity')?{from:s.selected??null}:{}),
        ...(sameKey?{sameAccountOnly:true}:{}),
        ...(adding && action==='connect'?{firstAccount:true}:{}),
        ...(agent==='claude' && (action==='link' || (s?.needsConsent && ['connect','switch','adopt'].includes(action)))?{allowClaudeSubscription:true}:{})});
      info.textContent='';
      window.dispatchEvent(new Event('iris:gate-change'));
    }catch(e){
      if (!showing || seq!==next) return;
      if(e.known){refusal={agent,message:e.message,reason:e.reason};info.textContent=e.message;}
      else disconnected(action!=='refresh');
    } finally {
      writing=false;
      syncButtons();
      info.classList.remove('busy');
      if (readAfterWrite || refusal) {
        readAfterWrite=false;
        // 한도 확인 도중 로그인 상태도 달라질 수 있다. 거절 이유를 남기고 목록만 다시 읽는다.
        if (!retryAt) await reload();
      }
    }
  }
  let readAfterWrite = false;
  async function reload() {
    if (!showing || document.hidden) return;
    if (writing) { readAfterWrite=true; return; }
    const next = seq+1;
    pendingRead=true;
    try {
      await request();
    } catch {
      if (!showing || seq!==next) return;
      disconnected();
    } finally { pendingRead=false; }
  }
  function open(agent) {
    if (!enabled) return false;
    mount();
    currentAgent=Object.hasOwn(titles,agent)?agent:'';
    host.show?.();
    showing=true;
    syncButtons();
    host.visible?.(!document.hidden);
    layer.hidden=false;
    layer.inert=false;
    if (!currentAgent) layer.scrollTop=0;
    document.getElementById('dash-close')?.focus({preventScroll:true});
    renderTokens();
    reload();
    tick();
    return true;
  }
  function close(sliding=false) {
    refusal=null;
    showing=false;
    host.visible?.(false);
    clearTimeout(timer);
    ++seq;
    // 닫기 동작이 끝날 때까지 내용은 보이되 클릭이나 키 입력은 즉시 막는다.
    if (layer) { layer.inert=true; if (!sliding) layer.hidden=true; syncButtons(); }
  }
  function configure(features, drawer={}) {
    if (!features?.officialGate) return;
    enabled=true; host=drawer;
    accountUsage=features.accountUsage===true;
    if (Number.isFinite(drawer.uptime)) boot=Date.now()-drawer.uptime*1000;
    const b=document.getElementById('limits');
    b.title='사용량 대시보드 열기/닫기 (Ctrl+D)';
    b.setAttribute('aria-label',b.title);
    window.dispatchEvent(new Event('iris:gate-change'));
  }
  function onReconnect(){
    if(!enabled)return;
    host.visible?.(showing && !document.hidden);
    onChange();
  }
  function onChange(){
    if(!enabled)return;
    if (!showing) {
      last=null;
      if (layer) {
        update('rows','<div class="empty">상태를 기다리는 중…</div>');
        update('tools','');
      }
    } else reload();
    window.dispatchEvent(new Event('iris:gate-change'));
  }
  function onIssue(event){
    if(!enabled||!titles[event.agent])return;
    if(event.kind==='context')return Dialog.alert('',{title:titles[event.agent]+' 대화가 너무 길어졌습니다',
      html:points(['한 번에 처리할 수 있는 분량을 넘었습니다.','대화를 요약한 뒤 이어가 주세요.'])});
    const limit=event.kind==='limit';
    const title=titles[event.agent]+(limit?' 사용 한도에 도달했습니다':' 로그인이 만료되었습니다');
    const html=points([limit?'한도가 다시 채워질 때까지 기다릴 수 있습니다.':'공식 프로그램에서 다시 로그인해 주세요.',
      '이전 요청은 자동으로 다시 보내지 않습니다.']);
    return Dialog.confirm('',{title,html,okLabel:limit?'다른 계정 선택':'다시 로그인',cancelLabel:'기다리기'}).then(v=>{if(v)open(event.agent);});
  }
  // 설정의 「계정」이 쓰는 읽기 전용 목록. 이미 확인된 상태만 읽고, 로그인이나 사용량 조회를 새로 시작하지 않는다.
  async function registered(){
    if(!enabled)return null;
    const r=await fetch('/api/gate',{cache:'no-store',headers:{'X-IRIS-Gate':'1'}});
    if(!r.ok)throw Error('계정 상태를 읽지 못했습니다.');
    const data=await r.json();
    return Object.keys(titles).filter(agent=>Array.isArray(data?.[agent]?.accounts)).map(agent=>{
      const s=data[agent];
      return {agent,title:titles[agent],locked:s.state==='locked',accounts:byName(s.accounts).map(a=>{
        const {inUse,status}=accountState(agent,s,a);
        return {email:a.email,plan:a.plan||'',inUse,status};
      })};
    });
  }
  return {configure,quotaLevel,registered,active:()=>enabled,open,close,onIssue,onChange,onReconnect,observe,usage,refresh:()=>perform('refresh')};
})();
