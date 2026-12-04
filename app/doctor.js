// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// IRIS Doctor 창(2026-11-26 사용자 선택: 자리 = 작업목록 바닥의 단추 + 곳곳의 단추 · "텍스트는 최소한으로").
// 설계 정본 = D09 「에이전트 업데이트·의사-설계」 D3 · 코덱스 협의 14차.
// 모양(같은 날 밤 다시 그림 — 사용자 선택 = 시안 「다」 문제만 크게 + 바닥 「다-1」 뱃지 줄, docs\시안-Doctor 창과 업데이트 칸 개선-v2-2026-11-26.html):
//   결론 한 문장(도장 + 큰 글) → 확인할 것만 카드로 → "나머지 N가지는 정상입니다" 한 줄 → 단추 하나(치료하기) → 바닥의 뱃지(지난 기록).
//   글은 쓰는 사람의 말로: Doctor 가 항목마다 주는 name · say · more 를 쓰고(Doctor 의 lib/plain.mjs), 없으면 title · summary 로 물러난다.
// 계정(2026-12-03 사용자 선택 — 컴퓨터실 점검 뒤, docs\시안-Doctor 창 계정-2026-12-03.html 「1-나」 + docs\시안2-Doctor 창 계정 띠-2026-12-03.html 「B」):
//   · 머리 아래 띠에 계정마다 한 줄 — 점 · 이름 · **계정 전체** · 상태 · 뱃지 모양 단추(바꾸기 · 연결하기 · 다시 연결 · 확인하기). 바닥의 계정 뱃지는 없앴다.
//   · Claude · Codex 가 **둘 다 「없음」**일 때만 결과 대신 계정 연결 화면(카드 둘 + 「계정 없이 살펴보기만 하기」)을 보인다. 못 읽었거나 만료 · 확인 필요는 「없음」이 아니다.
//   · 계정 이름은 화면에 글로만 넣고(textContent) 어디에도 적어 두지 않는다 — 알림 창 · 기록 · 콘솔에 싣지 않는다.
// 계정 연결(2026-12-04 사용자 결정 — "까만 터미널 창 없이 · 누르면 바로 브라우저로", 진행은 누른 그 줄에서):
//   · 계정 줄 · 연결 카드의 단추를 누르면 창 안에서 연결을 시작한다. 브라우저가 열리고, 그 줄이 「브라우저에서 승인해 주세요 → 연결을 확인하는 중 → 연결됨」으로 바뀐다.
//   · 이 화면이 받는 것은 상태 낱말 · 까닭 낱말 · 남은 초뿐이다(열쇠 · 로그인 주소는 오지 않는다). 2초마다 상태를 묻고, 창을 닫았다 열어도 이어 보인다.
//   · Claude 는 IRIS 의 로그인을 Doctor 가 함께 쓴다 — 쓸 로그인이 없을 때 · 다른 계정으로 바꿀 때만 먼저 묻고(확인 창) 브라우저 승인을 받는다.
// 치료(2026-12-04 사용자 결정 — "치료 과정이 Doctor 창 안에서 · 안 되는 점을 적어서도 치료", docs\시안4-Doctor 창 안 치료와 증상 입력-2026-12-04.html 「6-가」 · 「7-가」):
//   · 「치료하기」를 누르면 가운데가 치료 화면으로 바뀐다 — 걸음 띠(원인 찾기 → 계획 확인 → 고치는 중 → 결과) + 지금 걸음 한 장. 까만 창은 뜨지 않는다.
//   · 「치료하기」 바로 위에 늘 한 줄 칸이 있다. 적은 글은 치료를 시작할 때 한 번 안쪽으로 보내고, 이 화면은 그 글을 어디에도 적어 두지 않는다.
//   · 이 화면이 받는 것은 상태 낱말과 계획 · 결과에 보일 글(안쪽이 가리고 자른 것)뿐이다. 받은 글은 화면에만 보인다.
//   · 「치료 시작」을 누르기 전에는 아무것도 바뀌지 않는다. 창을 닫아도 치료는 계속되고, 작업목록의 단추에 「치료 중」이 보인다.
//   · 창 안에서 시작하지 못하면 창 밖의 Doctor 창을 여는 길로 물러난다(바깥 창을 여는 것은 그때뿐이다).
//  · 어느 단추(data-doctor · #rail-doctor)를 눌러도 같은 창이 뜬다. 창이 뜨면 살펴보기(읽기만)를 돌려 결과를 그린다.
//  · 열쇠는 이 화면을 거치지 않는다.
//  · 화면은 데몬에만 말한다: POST /api/doctor/checkup · GET /api/doctor · GET /api/doctor/records · POST /api/doctor/open · GET|POST /api/doctor/connect(+ /cancel · /reopen) · GET|POST /api/doctor/treat(+ /answer · /stop).
//  · 살펴보기나 계정 상태를 읽지 못해도 「치료하기」는 된다. 읽지 못한 것을 "정상" · "연결 안 됨"으로 적지 않는다.
//  · 받은 글은 textContent 로만 넣는다(아이콘은 icons.js 의 고정 마크업).
window.DoctorView = (() => {
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const setIcon = (node, name, size) => { node.innerHTML = window.Icons ? Icons.svg(name, size) : ''; return node; }; // HTML 로 넣는 곳은 여기 하나(icons.js 의 고정 마크업만 — 받은 글은 넣지 않는다)
  const icon = (name, size = 16, cls = '') => setIcon(el('span', cls), name, size);
  const NAME = { claude: 'Claude', codex: 'Codex' };
  const ST_WORD = { bad: '고장', warn: '확인', ok: '정상', unknown: '확인 못 함', skipped: '보지 않음' };
  const ORDER = ['bad', 'warn', 'unknown', 'ok', 'skipped'];
  const PILL = { bad: ['치료 대상', 'fix'], warn: ['직접 확인', ''], unknown: ['확인 못 함', ''] }; // 고쳐진다고 장담하지 않는다(치료 대상일 뿐)
  const GROUP_ICON = { relay: 'gate', keys: 'key', window: 'window', programs: 'box', wiring: 'coin', resume: 'chat', network: 'globe', resources: 'pc', update: 'refresh', doctor: 'pulse' };
  const REC_CAP = 40; // 안쪽이 주는 기록의 상한 — 이만큼이면 "40+"
  let avail = false, broken = false, wired = false, isOpen = false, view = 'report'; // view: report(결론) · all(살펴본 것 모두) · records(지난 기록)
  let check = { state: 'idle', data: null, why: '' }, link = null, records = null, opening = false, lastFocus = null, token = 0;
  let skipConnect = false, linkAt = 0; // skipConnect = 「계정 없이 살펴보기만 하기」를 눌렀다(창을 닫을 때까지) · linkAt = 계정 상태를 마지막으로 새로 읽은 때
  // 계정 연결 일: conn = 안쪽이 준 상태({ state, service, mode, why, left, age } + mine = 이 창이 지켜보던 일) · posting = 시작을 보내는 중 · expectUntil = 시작한 일이 상태에 나타나기를 기다리는 한도
  let conn = null, posting = false, connTimer = null, ticking = false, expectUntil = 0, beganAt = 0; // beganAt = 이 창이 시작을 누른 때(붙어서 보는 남의 일이면 0)
  const ACTIVE = ['starting', 'waiting', 'verifying'], CONN_STATES = ['idle', ...ACTIVE, 'linked', 'failed', 'cancelled'];
  const CONN_SAY = { starting: '준비하는 중입니다', waiting: '브라우저에서 승인해 주세요', verifying: '연결을 확인하는 중입니다' };
  // 실패의 까닭(안쪽의 낱말 → 쓰는 사람의 말). 여기 없는 낱말은 「연결하지 못했습니다」
  const CONN_WHY = {
    timeout: '승인 시간이 지났습니다', 'no-login': '로그인이 끝나지 않았습니다', 'no-program': '프로그램을 찾지 못했습니다', blocked: '안전 점검에서 멈췄습니다',
    'probe-timeout': '확인이 끝나지 않았습니다', 'probe-auth': '로그인이 받아들여지지 않았습니다', 'probe-limit': '사용 한도에 걸렸습니다', 'probe-network': '인터넷 연결을 확인해 주세요', 'probe-failed': '연결을 확인하지 못했습니다',
    busy: '다른 연결이 진행 중입니다', treating: '치료가 끝난 뒤에 해 주세요', stuck: '앞의 작업이 끝나지 않았습니다', 'swap-failed': '새 계정으로 바꾸지 못했습니다', interrupted: '도중에 끊겼습니다',
    'no-iris-key': 'IRIS에 Claude 로그인이 없습니다', expired: 'Claude 로그인 기한이 지났습니다', 'not-subscription-key': '구독 로그인이 아닙니다', 'expiry-unknown': '로그인 기한을 알 수 없습니다', 'no-card': '연결된 계정이 없습니다',
    'no-tool': '여기서는 로그인을 받을 수 없습니다', 'key-failed': '로그인을 받지 못했습니다', broken: 'Doctor 프로그램을 찾지 못했습니다',
  };
  const FRESH_S = 600; // 지켜보지 않던 실패는 끝난 지 10분 안의 것만 그 줄에 적는다
  // 창 안 치료: treat = 안쪽이 준 치료 일의 상태(낱말 + 계획 · 결과의 글) · tPosting = 시작을 보내는 중 · tExpect = 시작한 일이 상태에 나타나기를 기다리는 한도 · tBegan = 이 화면이 시작을 누른 때
  // tHold = 끝난 결과를 「확인」을 누를 때까지 붙들고 있다 · tClosedAt = 마지막으로 결과를 닫은 때(그 전에 끝난 결과는 다시 띄우지 않는다 — 기억만 하고 적어 두지 않는다) · tActing = 답 · 멈춤을 보내는 중
  let treat = null, tPosting = false, tTimer = null, tEvery = 0, tTicking = false, tExpect = 0, tBegan = 0, tHold = false, tClosedAt = 0, tActing = false;
  const T_ACTIVE = ['starting', 'finding', 'asking', 'treating'], T_STATES = ['idle', ...T_ACTIVE, 'done', 'failed', 'cancelled'];
  const T_BLANK = { state: 'idle', agent: null, left: null, since: null, plan: null, items: [], result: null, why: null, stopping: false, symptom: false, age: null };
  const TRAIL = ['원인 찾기', '계획 확인', '고치는 중', '결과'], T_STEP = { starting: 0, finding: 0, asking: 1, treating: 2, done: 3, failed: 3 };
  /** 치료가 도는 중(시작을 보내는 중 포함) */
  const treating = () => tPosting || (!!treat && T_ACTIVE.includes(treat.state));
  /** 가운데가 치료 화면일 때: 도는 중이거나, 끝난 결과를 아직 「확인」하지 않았을 때 */
  const treatView = () => view === 'report' && (treating() || (tHold && !!treat && (treat.state === 'done' || treat.state === 'failed')));
  const active = () => posting || (!!conn && ACTIVE.includes(conn.state));
  /** 계정 줄의 단추를 잠글 때: 연결이 도는 중이거나 치료가 도는 중 */
  const locked = () => active() || treating();
  /** 그 계정의 진행 중인 일(없으면 null) */
  const jobOf = (kind) => (conn && conn.service === kind && ACTIVE.includes(conn.state) ? conn : null);
  /** 그 계정의 방금 실패한 일의 말(없으면 '') — 취소는 적지 않는다(사용자가 한 일이다) */
  const failOf = (kind) => (conn && conn.service === kind && conn.state === 'failed' && (conn.mine || (Number.isInteger(conn.age) && conn.age < FRESH_S)) ? CONN_WHY[conn.why] || '연결하지 못했습니다' : '');
  const leftWord = (j) => (j.state === 'waiting' && Number.isInteger(j.left) ? `${Math.max(1, Math.ceil(j.left / 60))}분 남음` : j.state === 'verifying' ? '1분 안팎' : '');

  const hm = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const md = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()}`; };
  const counts = (fs) => Object.fromEntries(ORDER.map((s) => [s, fs.filter((f) => f.state === s).length]));
  const problems = (fs) => fs.filter((f) => f.state === 'bad' || f.state === 'warn' || f.state === 'unknown').sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  /** 항목의 말: Doctor 가 준 쉬운 말이 먼저, 없으면 원래 글 */
  const sayOf = (f) => f.say || f.title || '';
  const moreOf = (f) => (f.say ? f.more || '' : f.summary || '');

  // ---- 계정 줄 ----
  /**
   * 계정 하나의 줄에 쓸 말. → { lv, st, btn, ic, dim }
   *   lv(점 · 단추의 모양): ok(연결됨) · add(없음) · warn(다시 연결 · 확인 필요) · off(확인 못 함)
   *   st = 상태 글 · btn = 단추의 말 · ic = 단추의 아이콘 · dim = 계정 이름 자리에 대신 적을 흐린 글(이름이 없을 때)
   */
  function accountWord(a, kind) {
    switch (a?.state) {
      case 'ready': return { lv: 'ok', st: `연결됨${kind === 'claude' && Number.isInteger(a.daysLeft) && a.daysLeft >= 0 ? ` · ${a.daysLeft}일 남음` : ''}`, btn: '바꾸기', ic: 'swap', dim: '이름을 읽지 못했습니다' };
      case 'none': return { lv: 'add', st: '', btn: '연결하기', ic: 'plus', dim: '연결된 계정이 없습니다' };
      case 'expired': return { lv: 'warn', st: '기한이 지났습니다', btn: '다시 연결', ic: 'refresh', dim: '이름을 읽지 못했습니다' };
      case 'failed': case 'card': return { lv: 'warn', st: '확인 필요', btn: '확인하기', ic: 'alert', dim: '이름을 읽지 못했습니다' };
      case 'unreadable': return { lv: 'warn', st: '확인 필요', btn: '다시 연결', ic: 'refresh', dim: '연결 정보를 읽지 못했습니다' };
      default: return { lv: 'off', st: '확인 못 함', btn: '확인하기', ic: 'help', dim: '계정 상태를 읽지 못했습니다' };
    }
  }
  const DOT = { ok: 'ok', add: 'none', warn: 'warn', off: '' };
  const linkKnown = () => link?.state === 'ok' && link.claude && link.codex && typeof link.claude.state === 'string' && typeof link.codex.state === 'string';
  const readyCount = () => (linkKnown() ? ['claude', 'codex'].filter((k) => link[k].state === 'ready').length : 0);
  /** 계정이 하나도 없다 = 둘 다 「없음」으로 **읽혔을 때만**(못 읽음 · 만료 · 확인 필요는 아니다) */
  const noAccounts = () => linkKnown() && link.claude.state === 'none' && link.codex.state === 'none';
  /** 결과 대신 계정 연결 화면을 보일 때 */
  const connecting = () => view === 'report' && !skipConnect && noAccounts() && !treatView();

  // ---- 그리기 ----
  function renderHead() {
    const c = check;
    const con = connecting() || treatView();
    $('#dr-when').textContent = !con && view === 'report' && c.state === 'done' && c.data.at ? `살펴봄 ${hm(c.data.at)}` : '';
    $('#dr-again').hidden = con || treating() || view !== 'report' || c.state === 'running'; // 치료가 도는 동안에는 다시 살펴보지 않는다(치료가 스스로 다시 살펴본다)
  }
  /** 진행 중인 연결의 단추: 승인을 기다릴 때만 「브라우저 다시 열기」 · 「취소」(준비 · 확인 중에는 없다) */
  function connButtons(job) {
    const box = el('span', 'dr-btns'); if (job.state !== 'waiting' || posting) return box;
    for (const [what, ic, word] of [['reopen', 'globe', '브라우저 다시 열기'], ['cancel', 'close', '취소']]) { const b = el('button', 'dr-btn'); b.type = 'button'; b.dataset.conn = what; b.append(icon(ic, 13), word); box.append(b); }
    return box;
  }
  /** 머리 아래 계정 띠: 계정마다 한 줄(점 · 이름 · 계정 전체 · 상태 · 단추). 계정 연결 화면에서는 가운데 카드가 그 일을 하므로 숨긴다. */
  function renderStrip() {
    const box = $('#dr-strip'); box.textContent = ''; box.hidden = connecting(); if (box.hidden) return;
    for (const kind of ['claude', 'codex']) {
      const a = linkKnown() ? link[kind] : null;
      const w = link ? accountWord(a, kind) : { lv: 'off', st: '', btn: '', ic: '', dim: '…' }; // 아직 읽는 중이면 단추 없이 점 셋
      const row = el('div', 'dr-acct');
      // 이 계정의 연결이 진행 중이면 그 줄이 진행을 말한다(누른 그 줄에서 — 2026-12-04 사용자 선택)
      const job = jobOf(kind);
      if (job) { row.classList.add('busy'); row.append(el('i', 'dr-dot run'), el('span', 'dr-svc', NAME[kind]), el('span', 'dr-mail', CONN_SAY[job.state]), el('span', 'dr-ast', leftWord(job)), connButtons(job)); box.append(row); continue; }
      const name = a && typeof a.account === 'string' && a.account ? a.account : '';
      const bad = failOf(kind);
      row.append(el('i', `dr-dot ${DOT[w.lv]}`), el('span', 'dr-svc', NAME[kind]), el('span', name ? 'dr-mail' : 'dr-mail dim', name || w.dim), el('span', `dr-ast${w.lv === 'warn' || bad ? ' warn' : ''}`, bad || w.st));
      if (w.btn) {
        const b = el('button', `dr-btn dr-acc ${w.lv}`); b.type = 'button'; b.dataset.acc = kind; b.disabled = locked(); // 한 번에 하나만 — 다른 연결이나 치료가 도는 동안에는 누를 수 없다
        b.title = treating() ? '치료가 끝난 뒤에 누를 수 있습니다' : b.disabled ? '지금 하는 연결이 끝난 뒤에 누를 수 있습니다' : w.lv === 'ok' ? '누르면 브라우저에서 다른 계정으로 바꿉니다' : 'IRIS 가 먹통일 때도 Doctor 가 움직이도록 계정을 연결해 둡니다';
        b.append(icon(w.ic, 13), w.btn); row.append(b);
      } else row.append(el('span'));
      box.append(row);
    }
  }
  function renderHero() {
    const hero = $('#dr-hero'), seal = $('#dr-seal'), big = $('#dr-big'), sub = $('#dr-sub');
    const tv = treatView();
    hero.hidden = view !== 'report' || (tv && (treat.state === 'asking' || treat.state === 'treating')); if (hero.hidden) return; // 계획 · 고치는 중에는 카드가 그 자리를 쓴다
    const set = (lv, ic, title, text) => { seal.className = `dr-seal ${lv}`; setIcon(seal, ic, 31); big.textContent = title; sub.textContent = text; };
    if (tv) return treatHero(set);
    const c = check;
    if (connecting()) return set('link', 'link', '먼저 계정을 연결해 주세요', 'Doctor가 원인을 찾아 고치려면 계정이 하나 필요합니다. 하나만 연결해도 됩니다.');
    if (c.state === 'running' || c.state === 'idle') return set('run', 'refresh', '살펴보는 중', '');
    if (c.state === 'failed') return set('warn', 'alert', c.why === 'timeout' ? '살펴보기가 끝나지 않았습니다' : '살펴보지 못했습니다', '「다시 살펴보기」를 누르거나, 바로 「치료하기」를 누를 수 있습니다.');
    const fs = c.data.findings, n = counts(fs), ps = problems(fs);
    const lead = (k) => `${sayOf(ps[0])}${k > 1 ? ` 외 ${k - 1}가지` : ''}`;
    if (n.bad) return set('bad', 'close', `고칠 것이 ${n.bad}가지 있습니다`, lead(n.bad));
    if (ps.length) return set('warn', 'alert', `확인할 것이 ${ps.length}가지 있습니다`, lead(ps.length));
    set('ok', 'check', '모두 정상입니다', `${fs.length - n.skipped}가지를 살펴봤습니다`);
  }
  function renderList() {
    const box = $('#dr-list'); box.textContent = '';
    if (view === 'records') return renderRecords(box);
    const c = check;
    if (view === 'all') return renderAll(box);
    if (treatView()) return treatList(box);
    if (connecting()) return renderConnect(box);
    if (c.state === 'running' || c.state === 'idle') { for (let i = 0; i < 2; i++) box.append(el('div', 'dr-skel')); return; }
    if (c.state !== 'done') return;
    // 확인할 것만 카드로(고장 → 확인 → 확인 못 함 차례)
    for (const f of problems(c.data.findings)) {
      const row = el('div', `dr-item ${f.state}`); const t = el('div'); const more = moreOf(f);
      t.append(el('b', '', sayOf(f))); if (more) t.append(el('small', '', more));
      const [word, cls] = PILL[f.state];
      row.append(icon(GROUP_ICON[f.group] || 'pulse', 17, 'dr-ib'), t, el('span', `dr-pill ${cls}`, word)); box.append(row);
    }
  }
  /** 계정이 하나도 없을 때: 연결 카드 둘 + 맨 아래 작은 길 하나(연결조차 안 되는 날에도 살펴볼 수는 있게) */
  const CONNECT = { claude: 'Claude 구독 계정으로 연결합니다.', codex: 'ChatGPT 구독 계정으로 연결합니다.' };
  function renderConnect(box) {
    const pair = el('div', 'dr-pair');
    for (const kind of ['claude', 'codex']) {
      const card = el('div', 'dr-acard'); const job = jobOf(kind);
      // 누른 카드가 진행을 말한다: 승인 기다림(남은 시간 · 다시 열기 · 취소) → 확인 중 → (연결되면 이 화면이 결과 화면으로 바뀐다)
      if (job) { card.classList.add('busy'); const left = leftWord(job); card.append(el('b', '', NAME[kind]), el('small', '', `${CONN_SAY[job.state]}${left ? ` · ${left}` : ''}`), connButtons(job)); pair.append(card); continue; }
      const b = el('button', 'dr-cta dr-acc', `${NAME[kind]} 연결하기`); b.type = 'button'; b.dataset.acc = kind; b.disabled = locked();
      const bad = failOf(kind);
      card.append(el('b', '', NAME[kind]), el('small', '', CONNECT[kind])); if (bad) card.append(el('small', 'dr-cerr', bad)); card.append(b); pair.append(card);
    }
    const skip = el('p', 'dr-skip', '연결이 안 되나요?'); const s = el('button', 'dr-lnk', '계정 없이 살펴보기만 하기'); s.type = 'button'; s.dataset.skip = '1'; skip.append(s);
    box.append(pair, el('p', 'dr-tip', '누르면 브라우저가 열립니다. 승인하면 이 창에 「연결됨」이 뜹니다.'), skip);
  }
  /** 살펴본 것 모두: 묶음마다 쉬운 이름 — 상태 한 문장 */
  function renderAll(box) {
    const c = check; const back = el('div', 'dr-back'); const b = el('button', 'dr-lnk', '← 돌아가기'); b.type = 'button'; b.dataset.back = '1';
    back.append(el('b', '', '살펴본 것'), el('span', 'dr-sp'), b); box.append(back);
    if (c.state !== 'done') { box.append(el('p', 'dr-empty', '아직 살펴본 결과가 없습니다.')); return; }
    for (const g of c.data.groups) {
      const fs = c.data.findings.filter((f) => f.group === g.id); if (!fs.length) continue;
      const sec = el('section', 'dr-grp'); const head = el('div', 'dr-gh'); head.append(icon(GROUP_ICON[g.id] || 'pulse', 15, 'dr-ib'), el('span', '', g.title)); sec.append(head);
      for (const f of fs.slice().sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))) {
        const row = el('div', `dr-row ${f.state}`);
        if (f.say && f.title) row.title = `${f.title} — ${f.summary || ''}`; // 쉬운 말 뒤의 원래 글(정밀한 글)은 올렸을 때 풍선으로
        row.append(el('i', `dr-dot ${f.state}`), el('b', '', f.name || f.title), el('span', '', f.say || f.summary)); sec.append(row);
      }
      box.append(sec);
    }
  }
  const REC_WORD = {
    checkup: (r) => `살펴봄 — ${r.bad ? `고장 ${r.bad}` : r.warn ? `확인 ${r.warn}` : r.unknown ? `확인 못 함 ${r.unknown}` : '정상'}`, 'checkup-failed': () => '살펴보지 못함', open: () => 'Doctor 창 열림', close: () => 'Doctor 창 닫힘',
    link: (r) => `${NAME[r.service] || '계정'} 연결 ${r.ok ? '성공' : '실패'}`, probe: (r) => `${NAME[r.service] || '계정'} 연결 확인 ${r.ok ? '성공' : '실패'}`,
    'treat-start': () => '치료 시작', 'treat-end': (r) => `치료 끝 — ${({ resolved: '해결', improved: '나아짐', unresolved: '미해결', interrupted: '끊김' })[r.outcome] || '끝'}`,
  };
  function renderRecords(box) {
    const back = el('div', 'dr-back'); const b = el('button', 'dr-lnk', '← 돌아가기'); b.type = 'button'; b.dataset.back = '1';
    back.append(el('b', '', '지난 기록'), el('span', 'dr-when', '이 PC 에만 저장됩니다'), el('span', 'dr-sp'), b); box.append(back);
    if (!records) { for (let i = 0; i < 3; i++) box.append(el('div', 'dr-skel')); return; }
    if (!records.ok) { box.append(el('p', 'dr-empty', '기록을 읽지 못했습니다.')); return; }
    if (!records.items.length) { box.append(el('p', 'dr-empty', '아직 기록이 없습니다.')); return; }
    for (const r of records.items) {
      const lv = r.kind === 'checkup' ? (r.bad ? 'bad' : r.warn ? 'warn' : r.unknown ? 'unknown' : 'ok') : r.ok === false || r.kind === 'checkup-failed' ? 'warn' : r.kind === 'treat-end' ? (r.outcome === 'resolved' ? 'ok' : 'warn') : 'off';
      const row = el('div', 'dr-rec'); row.append(el('i', `dr-dot ${lv}`), el('span', 'dr-rt', `${md(r.at)} ${hm(r.at)}`), el('span', '', (REC_WORD[r.kind] || (() => r.kind))(r))); box.append(row);
    }
  }
  /** "나머지 N가지는 정상입니다 · 모두 보기" 한 줄(모두 정상이면 「살펴본 것 보기」만) */
  function renderRest() {
    const box = $('#dr-rest'); box.textContent = ''; box.className = 'dr-rest';
    const c = check; box.hidden = connecting() || treatView() || view !== 'report' || c.state !== 'done'; if (box.hidden) return;
    const n = counts(c.data.findings), ps = problems(c.data.findings);
    const all = el('button', 'dr-lnk', ps.length ? '모두 보기' : '살펴본 것 보기'); all.type = 'button'; all.dataset.all = '1';
    if (!ps.length) { box.classList.add('mid'); box.append(all); return; }
    if (n.ok) { const dots = el('span', 'dr-dots'); for (let i = 0; i < Math.min(8, n.ok); i++) dots.append(el('i')); box.append(dots, el('span', '', `나머지 ${n.ok}가지는 정상입니다`)); }
    box.append(el('span', 'dr-sp'), all);
  }
  /**
   * 「치료하기」와 그 바로 위의 한 줄 칸(늘 보인다 — 2026-12-04 사용자 선택 「7-가」).
   *   고칠 것이 있으면 칸은 덧붙이는 자리 · 모두 정상이면 칸이 주인공(적어야 단추가 눌린다) · 계정이 없으면 칸은 잠긴다(적은 글의 원인은 에이전트가 찾는다).
   *   칸에 적은 글은 건드리지 않는다(다시 그려도 그대로 — 한글 조합을 지킨다).
   */
  function renderAct() {
    const act = $('#dr-act'); act.hidden = view !== 'report' || connecting() || treatView(); if (act.hidden) return;
    const c = check, n = c.state === 'done' ? counts(c.data.findings) : null, cta = $('#dr-open'), inp = $('#dr-sym-in');
    const quiet = !!n && !n.bad && !n.warn && !n.unknown; // 모두 정상이면 적은 글이 있어야 할 일이 있다
    const noAcc = linkKnown() && !readyCount();
    inp.disabled = noAcc || opening;
    const typed = !inp.disabled && !!inp.value.trim();
    $('#dr-sym-lab').textContent = quiet ? '그래도 이상한 점이 있으면 적어 주세요' : n ? '다른 이상한 점이 있으면 적어 주세요' : '이상한 점이 있으면 적어 주세요';
    $('#dr-sym-opt').textContent = noAcc ? '계정을 연결하면 쓸 수 있습니다' : quiet ? '' : '안 적어도 됩니다';
    cta.textContent = opening ? '여는 중' : quiet ? '적은 내용으로 원인 찾기' : '치료하기'; cta.disabled = opening || (quiet && !typed); cta.classList.toggle('ghost', quiet && !typed);
    $('#dr-cta-note').textContent = quiet ? (noAcc ? '' : '아무것도 바꾸지 않고 원인부터 찾습니다 · 고치기 전에 한 번 묻습니다')
      : noAcc ? '원인을 찾아 고치려면 위의 계정 줄에서 계정을 연결해 주세요 · 정해진 처방은 계정 없이도 됩니다' : 'Doctor가 원인을 찾아 고칩니다 · 시작하기 전에 한 번 묻습니다';
  }
  /** 바닥: 오른쪽 = 지난 기록 뱃지(건수) */
  function renderFoot() {
    $('#dr-rec-t').textContent = view === 'records' ? '살펴본 결과' : '지난 기록';
    const n = $('#dr-rec-n'), k = records?.ok ? records.items.length : 0;
    n.hidden = view === 'records' || !k; n.textContent = k >= REC_CAP ? `${REC_CAP}+` : String(k);
    // 살펴보기는 됐지만 그 결과를 기록하지 못했으면 그렇다고 알린다(살펴보기 · 치료 단추는 그대로 쓴다)
    $('#dr-rec-warn').hidden = !(view === 'report' && !treatView() && check.state === 'done' && check.data.recorded === false);
  }
  /** 다시 그리면 계정 줄의 단추 · 「모두 보기」 · 「돌아가기」 · 치료 단추가 새로 만들어진다 — 키보드 초점이 그 위에 있었으면 같은 단추로 되돌린다 */
  const T_BTN = ['yes', 'no', 'stop', 'ok'];
  const focusKey = () => { const a = document.activeElement; if (!a || a === document.body || !$('#dr-modal').contains(a)) return null; return a.dataset.acc ? `button[data-acc="${a.dataset.acc === 'codex' ? 'codex' : 'claude'}"]` : a.dataset.conn ? `button[data-conn="${a.dataset.conn === 'reopen' ? 'reopen' : 'cancel'}"]` : a.dataset.treat ? (T_BTN.includes(a.dataset.treat) ? `button[data-treat="${a.dataset.treat}"]` : null) : a.dataset.back ? 'button[data-back]' : a.dataset.all ? 'button[data-all]' : a.dataset.skip ? 'button[data-skip]' : a.id ? `#${a.id}` : null; };
  function render() {
    if (!isOpen) return;
    const keep = focusKey();
    renderHead(); renderStrip(); renderTrail(); renderHero(); renderList(); renderRest(); renderAct(); renderTact(); renderFoot();
    if (keep) { const n = $('#dr-modal').querySelector(keep); if (n && n !== document.activeElement && !n.disabled && n.offsetParent !== null) n.focus(); }
  }
  /** 작업목록 단추의 꼬리표: 치료가 도는 중(계획을 물으면 「확인 필요」) · 마지막으로 살펴봤을 때 고장이 나왔거나, Doctor 계정이 하나도 준비되지 않았을 때만 */
  function renderRail() {
    const b = $('#rail-doctor'); if (!b) return;
    b.hidden = !avail;
    const bad = check.state === 'done' && check.data.findings.some((f) => f.state === 'bad');
    const noAcc = linkKnown() && !readyCount() && ['claude', 'codex'].every((k) => ['failed', 'card', 'expired', 'none', 'unreadable'].includes(link[k].state));
    const busy = !!treat && T_ACTIVE.includes(treat.state);
    const word = busy ? (treat.state === 'asking' ? '확인 필요' : '치료 중') : broken ? '확인 필요' : bad ? '고장' : noAcc ? '계정 없음' : '';
    b.classList.toggle('warn', !!word && word !== '치료 중'); b.classList.toggle('run', word === '치료 중'); $('#rail-doctor-st').textContent = word;
  }

  // ---- 데몬에 묻기 ----
  async function runCheckup(fresh) {
    const mine = ++token; check = { state: 'running', data: null, why: '' }; if (view === 'all') view = 'report'; render();
    let r = null;
    try { const res = await fetch(`/api/doctor/checkup${fresh ? '?fresh=1' : ''}`, { method: 'POST' }); r = await res.json().catch(() => null); } catch {}
    if (mine !== token) return;
    if (r?.ok && Array.isArray(r.findings) && Array.isArray(r.groups) && r.findings.length) check = { state: 'done', data: r, why: '' };
    else check = { state: 'failed', data: null, why: r?.why === 'timeout' ? 'timeout' : 'failed' };
    render(); renderRail();
    loadRecords(true); // 방금 살펴본 것이 기록에 더해졌다 — 건수를 맞춘다
  }
  async function loadLink(force) {
    if (force) linkAt = Date.now();
    let next = { state: 'unknown' };
    try { const res = await fetch(force ? '/api/doctor?fresh=1' : '/api/doctor'); const j = res.ok ? await res.json() : null; if (j && typeof j.link === 'object' && j.link) next = j.link; broken = !!j?.broken; } catch {}
    // 연결이 도는 동안에는 안쪽이 계정 요약을 "바쁨"으로 줄 수 있다 — 그때는 방금까지 읽은 것을 그대로 둔다(다른 계정 줄이 「확인 못 함」으로 바뀌지 않게)
    if (!(locked() && next.state !== 'ok' && link?.state === 'ok')) link = next; // 치료가 도는 동안에도 같다
    render(); renderRail();
  }

  // ---- 계정 연결(창 안에서 — 브라우저 승인) ----
  const KNOWN = ['ready', 'none', 'expired', 'failed', 'card', 'unreadable'];
  function watch() { if (!connTimer && isOpen) connTimer = setInterval(tick, 2000); }
  function unwatch() { clearInterval(connTimer); connTimer = null; }
  /** 연결 일의 상태를 한 번 읽어 화면에 옮긴다. 읽지 못하면 앞의 상태 그대로 둔다(끊겼다고 적지 않는다). */
  async function tick() {
    if (ticking) return; ticking = true;
    let j = null;
    try { const res = await fetch('/api/doctor/connect'); j = res.ok ? await res.json() : null; } catch {}
    ticking = false;
    if (!isOpen) return unwatch();
    if (posting || !j || !CONN_STATES.includes(j.state)) return;
    const was = conn, wasActive = !!was && ACTIVE.includes(was.state);
    if (ACTIVE.includes(j.state)) { conn = { state: j.state, service: j.service, mode: j.mode, why: null, left: j.left, age: j.age, mine: true }; watch(); return render(); }
    // 이 창이 시작한 일이면, 보이는 끝 상태가 그 일의 것인지 가린다(같은 계정 + 시작한 뒤에 적힌 것). 지난 일의 끝 상태 · 빈 상태면 조금 더 기다리고, 끝내 안 나타나면 실패로 적는다.
    if (wasActive && beganAt) {
      const ours = j.state !== 'idle' && j.service === was.service && Number.isInteger(j.age) && j.age * 1000 <= Date.now() - beganAt + 3000;
      if (!ours) { if (Date.now() < expectUntil) return; unwatch(); beganAt = 0; conn = { ...was, state: 'failed', why: 'failed' }; return loadLink(true); }
    }
    unwatch(); beganAt = 0;
    if (j.state === 'idle') conn = wasActive ? { ...was, state: 'failed', why: 'interrupted' } : null; // 지켜보던 일이 흔적 없이 사라졌다
    else conn = { state: j.state, service: j.service, mode: j.mode, why: j.why, left: null, age: j.age, mine: !!was?.mine };
    if (wasActive) return loadLink(true); // 방금 끝났다 — 계정 줄을 새로 읽는다(연결됐으면 이름 · 「연결됨」이 뜬다)
    render();
  }
  /** 연결을 시작한다. mode: link(연결 · 다시 연결 · 바꾸기) · verify(확인만) · issue: Claude 로그인을 새로 받는다('key') / 다른 계정으로('private') — 물은 뒤에만 */
  async function begin(kind, mode, issue = null) {
    if (locked()) return;
    posting = true; beganAt = Date.now(); conn = { state: 'starting', service: kind, mode, why: null, left: null, age: 0, mine: true }; render();
    let r = null;
    try { const res = await fetch('/api/doctor/connect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ service: kind, mode, ...(issue ? { issue } : {}) }) }); r = await res.json().catch(() => null); } catch {}
    posting = false;
    if (r?.ok) { expectUntil = Date.now() + 20000; watch(); render(); return tick(); }
    beganAt = 0;
    if (r?.needKey && !issue) { conn = null; render(); return askKey(r.why); }
    if (r?.why === 'busy') { conn = null; render(); watch(); return tick(); } // 이미 도는 연결이 있다 — 그 일에 붙어서 보인다
    conn = { state: 'failed', service: kind, mode, why: typeof r?.why === 'string' ? r.why : 'failed', left: null, age: 0, mine: true }; render();
  }
  /** Claude: IRIS 에 쓸 로그인이 없다 — 새로 받을지 묻는다(받은 로그인은 IRIS 창의 Claude 대화도 쓴다) */
  async function askKey(why) {
    const yes = await Dialog.confirm('브라우저가 열리면 Claude 구독 계정으로 승인해 주세요. 받은 로그인은 IRIS 창의 Claude 대화도 함께 씁니다.', { title: why === 'expired' ? 'Claude 로그인 기한이 지났습니다. 새로 받을까요?' : 'Claude 로그인을 새로 받을까요?', okLabel: '브라우저 열기' });
    if (yes) begin('claude', 'link', 'key');
  }
  /** Claude 「바꾸기」: IRIS 창의 Claude 대화도 그 계정으로 바뀐다 — 누르기 전에 알린다 */
  async function swapClaude() {
    const yes = await Dialog.confirm('시크릿(InPrivate) 창이 열리면 바꿀 계정으로 로그인해 승인해 주세요. IRIS 창의 Claude 대화도 새 대화부터 그 계정을 씁니다.', { title: 'Claude 계정을 바꿀까요?', okLabel: '브라우저 열기', kind: 'warn' });
    if (yes) begin('claude', 'link', 'private');
  }
  /** 계정 줄 · 연결 카드의 단추 */
  function onAcc(kind) {
    if (kind !== 'claude' && kind !== 'codex') return;
    if (locked()) return;
    const st = linkKnown() ? link[kind].state : null;
    if (!KNOWN.includes(st)) return loadLink(true); // 계정 상태를 읽지 못했다 — 「확인하기」 = 새로 읽기
    if (st === 'failed' || st === 'card') return begin(kind, 'verify');
    if (kind === 'claude' && st === 'ready') return swapClaude();
    begin(kind, 'link');
  }
  /** 진행 중인 연결의 단추(취소 · 브라우저 다시 열기) */
  async function connAct(what) {
    if (what !== 'cancel' && what !== 'reopen') return;
    let r = null;
    try { const res = await fetch(`/api/doctor/connect/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); r = await res.json().catch(() => null); } catch {}
    if (what === 'reopen') { if (r?.ok) Dialog.notice('브라우저를 다시 엽니다', { tone: 'info' }); else Dialog.notice('브라우저를 다시 열지 못했습니다', { sub: '「취소」한 뒤 다시 연결해 주세요.', tone: 'warn' }); }
    tick();
  }
  /** quiet = 건수만 맞추려는 읽기(화면을 비우지 않는다) */
  let recToken = 0;
  async function loadRecords(quiet = false) {
    const mine = ++recToken; // 늦게 온 옛 답이 새 목록을 덮지 않게
    if (!quiet) { records = null; render(); }
    let next;
    try { const res = await fetch('/api/doctor/records'); const j = res.ok ? await res.json() : null; next = j && Array.isArray(j.items) ? { ok: j.ok !== false, items: j.items } : { ok: false, items: [] }; } catch { next = { ok: false, items: [] }; }
    if (mine !== recToken) return;
    records = next; render();
  }

  // 실패의 까닭: [본문, 접힌 「자세히」 한 줄] — 안쪽 낱말을 화면에 그대로 내지 않는다
  const WHY = {
    'start-file-missing': ['IRIS Doctor 의 시작 파일이 없습니다. IRIS 설치 프로그램을 다시 실행하면 다시 놓입니다.', '시작 파일을 찾지 못했습니다.'],
    spawn: ['윈도우가 IRIS Doctor 를 띄우지 못했습니다.', '윈도우가 실행을 받아들이지 않았습니다.'],
    failed: ['IRIS Doctor 가 답하지 않았습니다.', 'IRIS Doctor 프로그램이 답을 주지 않았습니다.'],
    none: ['IRIS 가 요청에 답하지 않았습니다.', 'IRIS 창 안쪽에서 답을 받지 못했습니다.'],
  };
  const ELSEWHERE = '시작 메뉴의 「IRIS Doctor」로도 열 수 있습니다.';
  /** 창 밖의 Doctor 창을 연다 — 창 안에서 치료를 시작하지 못했을 때의 길. 말은 확인된 만큼만 한다. */
  async function openOutside() {
    if (opening) return;
    opening = true; render();
    let r = null;
    try { const res = await fetch('/api/doctor/open', { method: 'POST' }); r = await res.json().catch(() => null); } catch {}
    opening = false; render();
    if (r?.ok && !r.direct) Dialog.notice('IRIS Doctor 창을 열었습니다', { sub: r.others > 0 ? `작업 표시줄을 확인하세요. 이미 열려 있던 창이 ${r.others}개 있습니다.` : '작업 표시줄의 새 창을 확인하세요.', tone: 'info' });
    else if (r?.ok || r?.why === 'unconfirmed') Dialog.notice('IRIS Doctor 창을 띄웠습니다 — 떴는지는 확인하지 못했습니다', { sub: `작업 표시줄에 새 창이 없으면 한 번 더 누르거나, ${ELSEWHERE}`, tone: 'warn' });
    else { const [msg, detail] = WHY[r ? r.why : 'none'] || WHY.failed; Dialog.error({ title: 'IRIS Doctor 창을 열지 못했습니다', message: `${msg} ${ELSEWHERE}`, detail }); }
    loadLink(true); // 열린 창에서 계정을 바꿨을 수 있다
  }

  // ---- 창 안 치료(걸음 띠 + 지금 걸음 한 장) ----
  // 항목의 결과(안쪽의 낱말 → 꼬리표의 말 · 모양). 살펴보기에 잡히지 않는 문제는 「직접 확인」이다(고쳤다고 하지 않는다).
  const OUT_PILL = { resolved: ['해결', 'ok'], improved: ['나아짐', 'ok'], unverified: ['직접 확인', ''], unresolved: ['미해결', 'warn'], 'rolled-back': ['되돌림', 'warn'], conflict: ['확인 필요', 'warn'], skipped: ['하지 않음', ''], 'not-started': ['시작 안 함', ''] };
  // 치료를 끝내지 못한 까닭(안쪽의 낱말 → [큰 글, 그 아래 한 줄]). 여기 없는 낱말은 failed 의 말
  const T_WHY = {
    busy: ['다른 치료가 진행 중입니다', '그 치료가 끝난 뒤에 다시 눌러 주세요.'],
    updating: ['IRIS를 업데이트하는 중입니다', '업데이트가 끝난 뒤에 다시 눌러 주세요.'],
    connecting: ['계정 연결이 진행 중입니다', '연결이 끝난 뒤에 다시 눌러 주세요.'],
    'no-report': ['살펴보지 못해 시작하지 못했습니다', '「확인」을 누른 뒤 「다시 살펴보기」부터 해 주세요.'],
    'no-root': ['치료를 시작하지 못했습니다', `IRIS 폴더를 찾지 못했습니다. ${ELSEWHERE}`],
    'no-home': ['치료를 시작하지 못했습니다', `Doctor 가 쓸 자리를 만들지 못했습니다. ${ELSEWHERE}`],
    'no-record': ['치료를 시작하지 못했습니다', `진료 기록을 남기지 못해 시작하지 않았습니다. ${ELSEWHERE}`],
    interrupted: ['치료가 도중에 끊겼습니다', '「확인」을 누르면 새로 살펴본 결과가 보입니다.'],
    guard: ['안전 점검에서 멈췄습니다', 'Doctor 프로그램 파일이 배포본과 다릅니다. IRIS 설치 프로그램을 다시 실행해 주세요.'],
    timeout: ['답이 없어 그만두었습니다', '아무것도 바꾸지 않았습니다.'],
    failed: ['치료를 끝내지 못했습니다', ELSEWHERE],
  };
  const mins = (s) => (Number.isInteger(s) && s >= 60 ? `${Math.floor(s / 60)}분째` : '');
  /** 걸음 띠: 지난 걸음은 체크, 지금 걸음은 강조 */
  function renderTrail() {
    const box = $('#dr-trail'); box.textContent = ''; box.hidden = !treatView(); if (box.hidden) return;
    const at = T_STEP[treat.state] ?? 0;
    TRAIL.forEach((word, i) => {
      const s = el('span', `dr-st${i < at ? ' past' : i === at ? ' now' : ''}`), no = el('i', 'dr-sn');
      if (i < at) setIcon(no, 'check', 11); else no.textContent = String(i + 1);
      if (i === at) s.setAttribute('aria-current', 'step');
      s.append(no, el('span', '', word)); box.append(s); if (i < TRAIL.length - 1) box.append(el('i', 'dr-sl'));
    });
  }
  /** 치료 화면의 도장 + 큰 글(원인 찾기 · 결과 · 끝내지 못함). 말은 안쪽이 확인한 만큼만 한다. */
  function treatHero(set) {
    const t = treat, st = t.state;
    if (st === 'starting' || st === 'finding') {
      if (t.stopping) return set('run', 'refresh', '그만두는 중입니다', '');
      const m = mins(t.since);
      return set('run', 'refresh', '원인을 찾는 중입니다', [`${NAME[t.agent] || 'Doctor'}가 살펴보고 있습니다`, '아무것도 바꾸지 않습니다', m ? `${m}(길면 10분)` : '길면 10분'].join(' · '));
    }
    if (st === 'failed') { const [title, text] = T_WHY[t.why] || T_WHY.failed; return set('warn', 'alert', title, text); }
    const r = t.result, n = r.items.filter((x) => x.outcome === 'resolved' || x.outcome === 'improved').length;
    if (r.halted === 'stopped') return set('warn', 'stop', '멈췄습니다', r.pending.length ? `시작하지 않은 것이 ${r.pending.length}가지 있습니다` : '아래에서 한 일을 확인해 주세요');
    if (r.halted === 'safety') return set('warn', 'shield', '안전을 위해 멈췄습니다', '아래에서 한 일과 남은 것을 확인해 주세요');
    if (r.outcome === 'resolved') return set('ok', 'check', '고쳤습니다', r.stale ? `${n}가지를 고쳤습니다 · 다시 살펴보지는 못했습니다` : r.still.length ? `${n}가지를 고쳤습니다 · 확인할 것이 ${r.still.length}가지 남았습니다` : `${n}가지를 고치고, 다시 살펴보니 모두 정상입니다`);
    if (r.outcome === 'improved') return r.items.some((x) => x.outcome === 'unverified') ? set('warn', 'help', '해 봤습니다 — 직접 확인해 주세요', '살펴보기에 잡히지 않는 문제라, 고쳐졌는지는 직접 확인해 주셔야 합니다')
      : set('warn', 'alert', '나아졌습니다', '다 고치지는 못했습니다 · 아래에서 남은 것을 확인해 주세요');
    if (r.outcome === 'unresolved') return set('bad', 'close', '고치지 못했습니다', '아래에서 한 일과 남은 것을 확인해 주세요');
    set('', 'help', '고칠 것을 찾지 못했습니다', t.symptom ? '적어 주신 문제의 원인을 찾지 못했습니다' : '');
  }
  /** 카드 한 장: 번호 · 제목 · 꼬리표 + 「이름 — 글」 줄들(빈 줄은 뺀다) */
  function treatCard(no, title, pill, rows, cls = '') {
    const c = el('div', `dr-pl${cls ? ` ${cls}` : ''}`), h = el('div', 'dr-ph'), dl = el('dl', 'dr-pd');
    h.append(el('i', 'dr-pn', String(no)), el('b', '', title)); if (pill) h.append(el('span', `dr-pill ${pill[1]}`, pill[0])); c.append(h);
    for (const [k, v] of rows) if (v) dl.append(el('dt', '', k), el('dd', '', v));
    if (dl.childElementCount) c.append(dl);
    return c;
  }
  const lineUp = (box, head, rows) => { if (!rows.length) return; box.append(el('p', 'dr-th', head)); for (const [a, b] of rows) { const r = el('div', 'dr-tl'); r.append(el('b', '', a)); if (b) r.append(el('span', '', b)); box.append(r); } };
  /** 치료 화면의 가운데: 계획(카드) · 고치는 중(카드 — 끝난 것 · 도는 것 · 기다리는 것) · 결과(카드 + 남은 것 · 직접 하실 일) */
  function treatList(box) {
    const t = treat, st = t.state;
    if (st === 'asking') {
      t.plan.items.forEach((x, i) => box.append(treatCard(i + 1, x.title, x.certainty === 'confirmed' ? null : ['원인 추정', ''], [['원인', x.cause], ['하는 일', x.does.join(' ')], ['안 되면', x.alt.join(' · ')], ['영향', x.impact], ['주의', x.ends ? '열려 있는 대화가 끝납니다.' : '']])));
      lineUp(box, '직접 하실 일', t.plan.human.map((x) => [x, '']));
      for (const x of t.plan.notes) box.append(el('p', 'dr-keep', x));
      box.append(el('p', 'dr-keep', '지키는 것 — 바꾸기 전을 떠 두고, 하나 바꿀 때마다 다시 살펴봅니다. 나빠지면 되돌립니다.'));
      return;
    }
    if (st === 'treating') {
      t.items.forEach((x, i) => {
        if (x.state === 'done') return box.append(treatCard(i + 1, x.title, OUT_PILL[x.outcome] || null, [['확인', x.note]]));
        if (x.state !== 'run') return box.append(treatCard(i + 1, x.title, ['기다림', ''], []));
        const m = mins(x.since), way = x.attempt && x.max ? `방법 ${x.attempt} / ${x.max} · ` : '';
        box.append(treatCard(i + 1, x.title, [`고치는 중${m ? ` · ${m}` : ''}`, 'run'], [['지금', `${way}끝나면 다시 살펴봅니다${x.agent ? '(길면 20분)' : ''}`]], 'run'));
      });
      if (!t.items.length) box.append(el('div', 'dr-skel'));
      if (t.stopping) box.append(el('p', 'dr-keep', '멈추는 중입니다 — 새로 바꾸지 않고, 나빠진 것이 있으면 되돌립니다.'));
      return;
    }
    if (st !== 'done') return;
    const r = t.result;
    r.items.forEach((x, i) => box.append(treatCard(i + 1, x.title, OUT_PILL[x.outcome], [['한 일', x.did.join(' ')], ['확인', x.note]])));
    if (r.pending.length) box.append(el('p', 'dr-keep', `시작하지 않은 것 — ${r.pending.join(' · ')}`));
    lineUp(box, '아직 남은 것', r.still.map((x) => [x.name, x.say]));
    lineUp(box, '직접 하실 일', r.human.filter((x) => x.state !== 'cleared').map((x) => [x.title, x.guide]));
    for (const x of r.notes) box.append(el('p', 'dr-keep', x));
  }
  /** 치료 화면의 단추와 바닥의 한 줄. 원인 찾기 = 그만두기 · 계획 = 그만두기 / 치료 시작 · 고치는 중 = 멈추기 · 끝 = 확인 */
  function renderTact() {
    const box = $('#dr-tact'), note = $('#dr-foot-note'); box.textContent = ''; note.textContent = ''; box.hidden = !treatView(); if (box.hidden) return;
    const t = treat, st = t.state;
    const btn = (what, word, cls = '') => { const b = el('button', `dr-cta${cls ? ` ${cls}` : ''}`, word); b.type = 'button'; b.dataset.treat = what; b.disabled = tActing || tPosting; box.append(b); return b; };
    if (st === 'starting' || st === 'finding') { if (!tPosting && !t.stopping) btn('stop', '그만두기', 'ghost'); note.textContent = '이 창을 닫아도 계속됩니다'; }
    else if (st === 'asking') {
      btn('no', '그만두기', 'ghost'); btn('yes', '치료 시작');
      note.textContent = `누르기 전에는 아무것도 바뀌지 않습니다${Number.isInteger(t.left) && t.left <= 300 ? ` · ${Math.max(1, Math.ceil(t.left / 60))}분 뒤 스스로 그만둡니다` : ''}`;
    } else if (st === 'treating') { const b = btn('stop', t.stopping ? '멈추는 중' : '멈추기', 'ghost'); if (t.stopping) b.disabled = true; note.textContent = '이 창을 닫아도 계속됩니다'; }
    else { btn('ok', '확인'); if (st === 'done' && t.result.items.length) note.textContent = '고치기 전의 상태는 이 PC 의 진료 기록에 남아 있습니다'; }
  }
  function tWatch() { const ms = isOpen ? 2000 : 6000; if (tTimer && tEvery === ms) return; clearInterval(tTimer); tEvery = ms; tTimer = setInterval(tTick, ms); } // 창을 닫아 둔 동안에는 느리게(작업목록 단추의 「치료 중」과 끝 알림을 위해)
  function tUnwatch() { clearInterval(tTimer); tTimer = null; tEvery = 0; }
  /** 치료 일의 상태를 한 번 읽어 화면에 옮긴다. 읽지 못하면 앞의 상태 그대로 둔다(끊겼다고 적지 않는다). */
  async function tTick() {
    if (tTicking) return; tTicking = true;
    let j = null;
    try { const res = await fetch('/api/doctor/treat'); j = res.ok ? await res.json() : null; } catch {}
    tTicking = false;
    if (tPosting || !j || !T_STATES.includes(j.state)) return;
    if (j.state === 'asking' && !j.plan?.items?.length) return; // 물을 계획이 없는 답은 쓰지 않는다
    if (j.state === 'done' && !j.result) return;
    const was = treat, wasActive = !!was && T_ACTIVE.includes(was.state);
    if (T_ACTIVE.includes(j.state)) {
      const asked = j.state === 'asking' && was?.state !== 'asking';
      treat = j; tExpect = 0; tWatch();
      // 창을 닫아 둔 사이에 계획이 나왔다 — 답을 기다리는 시간이 정해져 있으니 한 번 알린다
      if (asked && !isOpen) Dialog.notice('IRIS Doctor가 고칠 계획을 세웠습니다', { sub: '작업목록 아래의 「IRIS Doctor」를 눌러 확인해 주세요.', tone: 'info' });
      render(); return renderRail();
    }
    // 이 화면이 방금 시작한 일이 아직 상태에 나타나지 않았다(지난 일의 끝 상태 · 빈 상태) — 조금 더 기다리고, 끝내 안 나타나면 창 밖의 길로 물러난다
    if (wasActive && tExpect) {
      const ours = j.state !== 'idle' && Number.isInteger(j.age) && j.age * 1000 <= Date.now() - tBegan + 3000;
      if (!ours) {
        if (Date.now() < tExpect) return;
        tUnwatch(); tExpect = 0; tBegan = 0; treat = null; tHold = false; render(); renderRail();
        if (isOpen) openOutside();
        return;
      }
    }
    tUnwatch(); tExpect = 0; tBegan = 0;
    if (j.state === 'idle') { treat = wasActive ? { ...T_BLANK, state: 'failed', why: 'interrupted' } : null; tHold = wasActive; } // 지켜보던 일이 흔적 없이 사라졌다
    else if (j.state === 'cancelled') {
      treat = null; tHold = false;
      if (wasActive && j.why === 'timeout') Dialog.notice('답이 없어 치료를 그만두었습니다', { sub: '아무것도 바꾸지 않았습니다.', tone: 'info' });
    } else {
      // 끝난 결과: 지켜보던 일이면 보이고, 아니면 끝난 지 10분 안이고 아직 「확인」하지 않은 것만 보인다
      const fresh = Number.isInteger(j.age) && j.age < FRESH_S && Date.now() - j.age * 1000 > tClosedAt;
      treat = wasActive || fresh ? j : null; tHold = !!treat;
      if (wasActive && !isOpen) Dialog.notice(j.state === 'done' ? 'IRIS Doctor가 치료를 마쳤습니다' : 'IRIS Doctor가 치료를 끝내지 못했습니다', { sub: '작업목록 아래의 「IRIS Doctor」를 눌러 결과를 확인해 주세요.', tone: j.state === 'done' ? 'info' : 'warn' });
    }
    render(); renderRail();
    if (wasActive) { runCheckup(true); loadLink(true); } // 방금 끝났다 — 새로 살펴보고 계정 줄도 새로 읽는다(「확인」을 누르면 그 결과가 보인다)
  }
  /** 「치료하기」: 창 안에서 치료를 시작한다. 칸에 적은 글이 있으면 함께 보낸다(보낸 뒤 칸을 비운다). */
  async function beginTreat() {
    if (treating() || opening) return;
    if (active()) return Dialog.notice('계정 연결이 끝난 뒤에 해 주세요', { tone: 'warn' });
    const inp = $('#dr-sym-in'), symptom = inp.disabled ? '' : inp.value.trim();
    tPosting = true; tHold = false; tBegan = Date.now(); treat = { ...T_BLANK, state: 'starting', symptom: !!symptom }; render();
    let r = null;
    try { const res = await fetch('/api/doctor/treat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(symptom ? { symptom } : {}) }); r = await res.json().catch(() => null); } catch {}
    tPosting = false;
    if (r?.ok) { inp.value = ''; tExpect = Date.now() + 20000; tWatch(); render(); renderRail(); return tTick(); }
    tBegan = 0; treat = null; render();
    if (r?.why === 'connecting') return Dialog.notice('계정 연결이 끝난 뒤에 해 주세요', { tone: 'warn' });
    if (r?.why === 'busy') { // 이미 도는 치료가 있다 — 창 안에서 시작한 일이면 그 일에 붙어서 보인다
      await tTick();
      if (!treating()) Dialog.notice('다른 치료가 진행 중입니다', { sub: '그 치료가 끝난 뒤에 다시 눌러 주세요.', tone: 'warn' });
      return;
    }
    openOutside(); // 창 안에서 시작하지 못했다 — 창 밖의 Doctor 창으로 물러난다
  }
  /** 치료 화면의 단추: yes(치료 시작) · no(그만두기 — 계획) · stop(그만두기 — 원인 찾기 / 멈추기 — 고치는 중) · ok(확인 — 결과를 닫고 새로 살펴본 화면으로) */
  async function treatAct(what) {
    if (tActing || !T_BTN.includes(what)) return;
    if (what === 'ok') { tHold = false; tClosedAt = Date.now(); treat = null; render(); renderRail(); $('#dr-close')?.focus(); return; }
    tActing = true; render();
    let r = null;
    try { const res = await fetch(what === 'stop' ? '/api/doctor/treat/stop' : '/api/doctor/treat/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(what === 'stop' ? {} : { answer: what }) }); r = await res.json().catch(() => null); } catch {}
    tActing = false;
    if (!r?.ok) Dialog.notice(what === 'yes' ? '치료를 시작하지 못했습니다' : '전하지 못했습니다', { sub: '잠시 뒤 다시 눌러 주세요.', tone: 'warn' });
    render(); tTick();
  }

  // ---- 열고 닫기 ----
  function show() {
    if (!avail) return false;
    wire();
    if (!isOpen) { lastFocus = document.activeElement; isOpen = true; view = 'report'; skipConnect = false; $('#dr-modal').hidden = false; }
    render();
    // 1분 안에 살펴본 것이 있으면 안쪽이 그 결과를 다시 준다(창을 여닫을 때마다 새로 돌지 않는다)
    if (check.state !== 'running') runCheckup(false);
    loadLink(false);
    tick(); // 도는 연결이 있으면(창을 닫았다 열었거나 다른 데서 시작했거나) 이어 보인다
    if (tTimer) tWatch(); // 치료를 지켜보던 중이면 다시 빠르게 묻는다
    tTick(); // 도는 치료가 있으면 그 자리부터 보인다
    setTimeout(() => $('#dr-close')?.focus(), 0);
    return true;
  }
  /** 창을 닫아도 도는 연결 · 치료는 그대로 간다(안쪽의 일꾼이 한다) — 연결은 묻는 것을 멈추고, 치료는 느리게 계속 묻는다(작업목록 단추의 「치료 중」 · 끝 알림) */
  function close() { if (!isOpen) return; isOpen = false; unwatch(); if (tTimer) tWatch(); $('#dr-modal').hidden = true; try { lastFocus?.focus?.(); } catch {} }
  /** 창이 떠 있는 동안 Tab 은 창 안에서만 돈다 */
  function keys(e) {
    if (!isOpen || e.key !== 'Tab') return;
    const dlg = document.getElementById('dlg'); if (dlg && !dlg.hidden) return; // 그 위에 안내 창이 떠 있으면 초점을 빼앗지 않는다(안내 창이 제 초점을 다룬다)
    const stops = [...$('#dr-modal').querySelectorAll('button:not([disabled]):not([hidden]), input:not([disabled])')].filter((b) => b.offsetParent !== null);
    if (!stops.length) return;
    const first = stops[0], last = stops[stops.length - 1], at = document.activeElement;
    if (!stops.includes(at)) { e.preventDefault(); first.focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
  }
  function wire() {
    if (wired) return; wired = true;
    for (const s of document.querySelectorAll('#dr-modal [data-dr-i]')) setIcon(s, s.dataset.drI, 14);
    $('#dr-close').addEventListener('click', close);
    $('#dr-modal').addEventListener('mousedown', (e) => { if (e.target === $('#dr-modal')) close(); });
    $('#dr-again').addEventListener('click', () => runCheckup(true));
    $('#dr-open').addEventListener('click', beginTreat);
    // 한 줄 칸: 적으면 단추의 모양만 맞춘다(적은 글은 건드리지 않는다) · Enter = 「치료하기」(한글을 조합하는 중의 Enter 는 아니다)
    $('#dr-sym-in').addEventListener('input', renderAct);
    $('#dr-sym-in').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !$('#dr-open').disabled) { e.preventDefault(); beginTreat(); } });
    $('#dr-tact').addEventListener('click', (e) => { const b = e.target.closest('button[data-treat]'); if (b) treatAct(b.dataset.treat); });
    // 계정 줄 · 연결 카드의 단추: 연결은 창 안에서 시작한다(브라우저 승인) · 진행 중인 줄의 단추 = 다시 열기 · 취소
    const accClick = (e) => { const a = e.target.closest('button[data-acc]'); if (a) return onAcc(a.dataset.acc), true; const c = e.target.closest('button[data-conn]'); if (c) return connAct(c.dataset.conn), true; return false; };
    $('#dr-strip').addEventListener('click', accClick);
    // 브라우저에서 승인하고 돌아왔을 때 이 창이 곧바로 따라오게: 창이 다시 앞으로 오면 연결 상태를 바로 묻고, 계정 상태도 새로 읽는다(5초에 한 번까지)
    window.addEventListener('focus', () => { if (!isOpen) return; if (connTimer) tick(); if (tTimer) tTick(); if (Date.now() - linkAt > 5000) loadLink(true); });
    $('#dr-rec').addEventListener('click', () => { view = view === 'records' ? 'report' : 'records'; if (view === 'records') loadRecords(); else render(); });
    $('#dr-rest').addEventListener('click', (e) => { if (e.target.closest('button[data-all]')) { view = 'all'; render(); $('#dr-list button[data-back]')?.focus(); } });
    $('#dr-list').addEventListener('click', (e) => {
      if (e.target.closest('button[data-back]')) { view = 'report'; render(); $('#dr-close')?.focus(); }
      else if (accClick(e)) { /* 계정 연결 화면의 카드 */ }
      else if (e.target.closest('button[data-skip]')) { skipConnect = true; render(); $('#dr-close')?.focus(); }
    });
    document.addEventListener('keydown', keys, true);
  }
  /** 화면이 뜰 때 한 번: IRIS Doctor 가 있는 PC 인지 보고 단추들을 살린다. 곳곳의 단추(data-doctor)는 눌리면 이 창을 연다. */
  async function init() {
    for (const s of document.querySelectorAll('[data-dr-icon]')) setIcon(s, 'pulse', 16);
    document.addEventListener('click', (e) => { const b = e.target.closest('[data-doctor], #rail-doctor'); if (b && avail) { e.preventDefault(); show(); } });
    try { const h = await (await fetch('/api/health')).json(); avail = !!h?.features?.doctor?.available; broken = !!h?.features?.doctor?.broken; } catch {}
    document.documentElement.classList.toggle('has-doctor', avail); // 곳곳의 단추는 이 표시가 있을 때만 보인다(CSS)
    renderRail();
    if (avail) { loadLink(false); tTick(); } // 화면을 다시 불러왔을 때 도는 치료가 있으면 작업목록 단추에 「치료 중」이 보이게
  }
  return { init, show, close, isOpen: () => isOpen, available: () => avail, _accountWord: accountWord };
})();
