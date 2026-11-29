// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
/* 사용 설명서(2026-11-30 사용자 요청 "IRIS 메뉴얼을 설정에 … 튜토리얼처럼 언제든지 열어서 볼 수 있는 사용법" — 설계 = D09 사업화 준비 순서표 6절, 시안 = docs\시안-사용 설명서-2026-11-30\).
   튜토리얼 = 처음 한 번 끝까지 / 사용 설명서 = 필요할 때 궁금한 주제만 찾아보는 자세한 설명.
   · 큰 판 하나(#manual, 클래스 mn-): 왼쪽 주제 목차 · 오른쪽 본문 · 위 찾기 칸. 여는 곳 = 설정 목차의 「사용 설명서」(#st-manual) 또는 Manual.open('주제 id').
   · 글 = 창 안에 미리 써 둔 파일(app/manual/manual.json = 목차 · 꼬리표, app/manual/topics/<id>.html = 주제 하나). 인터넷 · AI 호출 0 — 데몬 창구도 쓰지 않는다(정적 파일만 읽는다).
   · 찾기 = 제목 · 물음 · 꼬리표 · 본문의 글자 찾기(창 안에서). 첫 화면 = 「자주 찾는 것」. 다시 열면 마지막에 보던 주제(localStorage — 이 창의 편의일 뿐).
   · 본문의 「바로 가기」 단추(data-go)는 설명서를 닫고 그 화면을 연다. 화면의 이름은 <kbd> 로 적는다 — verify:manual 이 그 글자가 실제 화면 소스에 있는지 본다(이름이 바뀌면 검사가 멈춘다).
   · Esc = 한 단계만(크게 보기 → 찾기 지우기 → 닫기). 판 안의 키는 문서로 올려 보내지 않는다(확인 카드 1~9 · 단축키가 찾기 칸의 글자에 반응하지 않게). */
window.Manual = (() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const BASE = '/app/manual', LAST = 'iris.manual.last';
  let man = null, loadP = null, cur = '', bodies = new Map(), texts = new Map();
  const el = () => $('#manual');
  const isOpen = () => !!el() && !el().hidden;
  const topic = (id) => man?.topics?.find(t => t.id === id) || null;

  function load() {
    if (loadP) return loadP;
    loadP = (async () => {
      const r = await fetch(`${BASE}/manual.json`); if (!r.ok) throw new Error('manual.json');
      man = await r.json();
      await Promise.all(man.topics.map(async (t) => {
        if (t.draft) { bodies.set(t.id, ''); texts.set(t.id, ''); return; } // 아직 쓰는 중인 주제 — 없는 파일을 읽으러 가지 않는다(verify:manual 은 draft 가 하나라도 있으면 멈춘다)
        try { const h = await (await fetch(`${BASE}/topics/${t.id}.html`)).text(); bodies.set(t.id, h); const d = document.createElement('div'); d.innerHTML = h; texts.set(t.id, d.textContent.replace(/\s+/g, ' ').trim()); } catch { bodies.set(t.id, ''); texts.set(t.id, ''); }
      }));
      return man;
    })().catch(() => { loadP = null; return null; });
    return loadP;
  }

  function ensureDom() {
    if (el()) return;
    const d = document.createElement('div'); d.id = 'manual'; d.className = 'mn'; d.hidden = true;
    d.innerHTML = `<div class="mn-panel" role="dialog" aria-label="IRIS 사용 설명서" tabindex="-1">
      <div class="mn-head"><button class="mn-brand" type="button" data-mn="home" title="첫 화면"><span class="mn-word">IRIS</span><span class="mn-sub">사용 설명서</span></button>
        <label class="mn-find"><span class="mn-find-ic" aria-hidden="true"></span><input id="mn-q" type="search" placeholder="무엇이 궁금하세요? 예: 재로그인" spellcheck="false" autocomplete="off" aria-label="사용 설명서에서 찾기"></label>
        <button class="mn-x" type="button" data-mn="close" title="닫기" aria-label="사용 설명서 닫기"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></button></div>
      <div class="mn-body"><nav class="mn-toc" aria-label="주제 목차"></nav><article class="mn-doc" tabindex="-1"></article></div>
      <div class="mn-zoom" hidden data-mn="unzoom"><img alt="" src=""></div></div>`;
    document.body.appendChild(d);
    d.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); back(); } });
    d.addEventListener('input', (e) => { if (e.target.id === 'mn-q') paint(); });
    d.addEventListener('click', (e) => {
      const m = e.target.closest('[data-mn]')?.dataset.mn;
      if (m === 'close') return close();
      if (m === 'home') { $('#mn-q', d).value = ''; return show(''); }
      if (m === 'unzoom') return unzoom();
      if (e.target === d) return close(); // 판 바깥(어두운 자리)을 누르면 닫힘
      const t = e.target.closest('[data-topic]'); if (t) { e.preventDefault(); $('#mn-q', d).value = ''; return show(t.dataset.topic, t.dataset.at); }
      const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
      const pic = e.target.closest('.mn-pic'); if (pic) { const z = $('.mn-zoom', d), img = pic.querySelector('img'); if (img) { z.querySelector('img').src = img.src; z.querySelector('img').alt = img.alt; z.hidden = false; } }
    });
  }

  /** 본문의 「바로 가기」: 설명서를 닫고 그 화면을 연다. 모르는 자리 · 이 PC 에 없는 기능이면 닫지 않고 한 줄로 알린다. */
  const GO = {
    'settings:design': () => Settings.show('design'), 'settings:session': () => Settings.show('session'), 'settings:ontology': () => Settings.show('ontology'), 'settings:tools': () => Settings.show('tools'),
    'settings:planner': () => Settings.show('planner'), 'settings:mods': () => Settings.show('mods'), 'settings:account': () => Settings.show('account'), 'settings:about': () => Settings.show('about'), 'settings:feedback': () => Settings.show('feedback'),
    doctor: () => window.DoctorView.show(),
    tutorial: () => window.Tutorial?.open({ replay: true }),
  };
  function go(key) {
    const f = GO[key]; if (!f) return;
    if (key === 'doctor' && !window.DoctorView?.available?.()) { // IRIS Doctor 가 실리기 전 판에서 올라온 PC
      const n = $('.mn-go-note', el()); if (n) { n.textContent = '이 PC 에는 IRIS Doctor 가 아직 없습니다. IRIS 를 업데이트하면 들어옵니다.'; n.hidden = false; n.scrollIntoView({ block: 'nearest' }); }
      return;
    }
    close(); try { f(); } catch {}
  }

  const hit = (s, q) => s.toLowerCase().includes(q);
  /** 찾기: 제목 · 물음 · 꼬리표 · 본문. 꼬리표나 제목에 걸린 주제가 앞에 온다. */
  function search(q) {
    q = q.trim().toLowerCase(); if (!q) return [];
    const out = [];
    for (const t of man.topics) {
      const body = texts.get(t.id) || '', top = hit(t.title, q) || hit(t.ask || '', q) || (t.tags || []).some(x => hit(x, q)), i = body.toLowerCase().indexOf(q);
      if (!top && i < 0) continue;
      const line = i >= 0 ? body.slice(Math.max(0, i - 28), i + q.length + 46) : (t.ask || '');
      out.push({ t, top, line: (i > 28 ? '… ' : '') + line + (i >= 0 && i + q.length + 46 < body.length ? ' …' : '') });
    }
    return out.sort((a, b) => Number(b.top) - Number(a.top) || a.t.no - b.t.no);
  }

  function tocHtml() {
    return man.groups.map(g => `<h5>${esc(g.title)}</h5>` + g.topics.map(id => { const t = topic(id); return t ? `<a href="#" data-topic="${esc(t.id)}"${t.id === cur ? ' class="on" aria-current="page"' : ''}><b>${t.no}</b><span>${esc(t.title)}</span></a>` : ''; }).join('')).join('');
  }
  function homeHtml() {
    return `<p class="mn-kick">IRIS 사용 설명서</p><h2>무엇이 궁금하세요?</h2><p class="mn-ask">다 읽지 않아도 됩니다. 위 칸에서 찾거나, 왼쪽에서 주제를 고르세요.</p><div class="mn-rule"></div>
      <h3>자주 찾는 것</h3><div class="mn-cards">${(man.frequent || []).map(id => { const t = topic(id); return t ? `<a href="#" class="mn-card" data-topic="${esc(t.id)}"><b>${esc(t.title)}</b><span>${esc(t.ask || '')}</span></a>` : ''; }).join('')}</div>
      <h3>처음이신가요?</h3><div class="mn-go"><button class="mn-btn" type="button" data-go="tutorial">튜토리얼 다시 보기</button></div><p class="mn-go-note" hidden></p>`;
  }
  function topicHtml(t) {
    const g = man.groups.find(x => x.topics.includes(t.id)), body = bodies.get(t.id) || '';
    const see = (t.see || []).map(id => topic(id)).filter(Boolean).map(s => `<a href="#" data-topic="${esc(s.id)}">${s.no} ${esc(s.title)}</a>`).join('');
    return `<p class="mn-kick">${esc(g?.title || '')} · ${t.no}</p><h2>${esc(t.title)}</h2><p class="mn-ask">${esc(t.ask || '')}</p><div class="mn-rule"></div>${body || '<p class="mn-empty">이 주제는 아직 쓰는 중입니다.</p>'}
      <p class="mn-go-note" hidden></p>${see ? `<h3>함께 보기</h3><p class="mn-see">${see}</p>` : ''}<p class="mn-foot">이 글은 IRIS 창 ${esc(t.checked || man.checked || '')} 기준입니다.</p>`;
  }
  function resultsHtml(q) {
    const rs = search(q);
    return `<p class="mn-kick">찾기</p><h2>「${esc(q.trim())}」</h2><p class="mn-ask">${rs.length ? `${rs.length}개 주제에서 찾았습니다.` : '찾는 말이 없습니다. 다른 말로 찾아보거나 왼쪽 목차에서 골라 주세요.'}</p><div class="mn-rule"></div>
      <div class="mn-results">${rs.map(r => `<a href="#" class="mn-res" data-topic="${esc(r.t.id)}"><b>${r.t.no} ${esc(r.t.title)}</b><span>${esc(r.line)}</span></a>`).join('')}</div>`;
  }
  function paint() {
    const root = el(); if (!root || !man) return;
    const q = $('#mn-q', root).value, doc = $('.mn-doc', root), t = topic(cur);
    $('.mn-toc', root).innerHTML = tocHtml();
    doc.innerHTML = q.trim() ? resultsHtml(q) : t ? topicHtml(t) : homeHtml();
    doc.className = `mn-doc ${q.trim() ? 'v-find' : t ? 'v-topic' : 'v-home'}`;
    if (!q.trim()) doc.scrollTop = 0;
  }
  function show(id, at) {
    cur = topic(id) ? id : ''; try { localStorage.setItem(LAST, cur); } catch {}
    paint();
    if (at) { const n = $(`.mn-doc [id="${CSS.escape(at)}"]`, el()); if (n) n.scrollIntoView({ block: 'start' }); }
    $('.mn-toc a.on', el())?.scrollIntoView({ block: 'nearest' });
  }
  /** 연다. id 를 주면 그 주제로, 없으면 마지막에 보던 주제(없으면 첫 화면). */
  async function open(id) {
    ensureDom(); unzoom();
    const root = el(); root.hidden = false; document.body.classList.add('mn-open');
    $('.mn-doc', root).innerHTML = '<p class="mn-empty">불러오는 중…</p>';
    if (!(await load())) { $('.mn-doc', root).innerHTML = '<p class="mn-empty">사용 설명서를 불러오지 못했습니다. 창을 다시 열어 주세요.</p>'; return; }
    let last = ''; try { last = localStorage.getItem(LAST) || ''; } catch {}
    $('#mn-q', root).value = '';
    show(id != null ? id : last);
    try { $('.mn-panel', root).focus({ preventScroll: true }); } catch {}
  }
  function close() { const d = el(); if (d) d.hidden = true; document.body.classList.remove('mn-open'); }
  function unzoom() { const z = el() && $('.mn-zoom', el()); if (!z || z.hidden) return false; z.hidden = true; return true; }
  /** Esc: 크게 보기 → 찾기 지우기 → 닫기. 처리했으면 true. */
  function back() {
    if (!isOpen()) return false;
    if (unzoom()) return true;
    const q = $('#mn-q', el()); if (q && q.value) { q.value = ''; paint(); return true; }
    close(); return true;
  }
  function init() {
    ensureDom();
    document.getElementById('st-manual')?.addEventListener('click', () => { try { Settings.hide(); } catch {} open(); });
  }
  return { init, open, close, isOpen, back, _search: (q) => search(q).map(r => r.t.id) };
})();
