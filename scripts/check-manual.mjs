// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 사용 설명서 검사(2026-11-30 — 설계 = D09 사업화 준비 순서표 6절 조각 ⑤ "기능이 바뀔 때 글을 맞추는 법"). 설명서가 낡으면 여기서 멈춘다.
//   1절(파일): 목차(manual.json) · 주제 15개의 글 · 한 주제의 꼴(한눈에 → 이렇게 합니다/돌아갑니다 → 이럴 땐 → 바로 가기)
//             · 본문에 <kbd> 로 적은 화면의 이름이 실제 화면 소스에 글자 그대로 있는가(단추 이름이 바뀌면 멈춘다)
//             · 바로 가기(data-go)가 아는 자리인가 · 설정 묶음이 실제로 있는가 · 그림 파일 · 함께 보기 · 바깥 주소 0 · 금지 낱말 0
//   2절(화면, playwright 있을 때): 설정의 입구 → 큰 판 · 목차 · 첫 화면 · 주제 · 찾기(다른 말로도) · Esc 한 단계씩 · 다시 열면 보던 주제 · 바로 가기가 그 화면을 연다 · 그림이 그려진다
// 시험 데몬 3459 + 가짜 영혼(임시) — 실 C:\IRIS·실 데몬(3458)은 건드리지 않는다. 사용: node scripts/check-manual.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'app'), MN = path.join(APP, 'manual');
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log(`PASS ${n}`); } else { fail++; console.log(`FAIL ${n}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const read = (f) => fs.readFileSync(f, 'utf8');

// ---------- 1) 파일 ----------
const man = JSON.parse(read(path.join(MN, 'manual.json')));
const ids = man.topics.map(t => t.id), byId = new Map(man.topics.map(t => [t.id, t]));
ok(man.topics.length === 15 && new Set(ids).size === 15 && man.topics.every((t, i) => t.no === i + 1 && /^[a-z][a-z-]*$/.test(t.id) && t.title && t.ask && Array.isArray(t.tags) && t.tags.length >= 3 && /^\d+\.\d+$/.test(t.checked || '')), `1 목차 = 주제 15개(번호 1~15 · 제목 · 물음 · 꼬리표 3개 이상 · 확인한 판) (${man.topics.length})`);
const grouped = man.groups.flatMap(g => g.topics);
ok(man.groups.length === 4 && grouped.join() === ids.join(), '1 묶음 넷이 열다섯 주제를 차례대로 빠짐없이 한 번씩 담음');
ok(man.frequent.length === 5 && man.frequent.every(id => byId.has(id)) && man.topics.every(t => (t.see || []).every(id => byId.has(id) && id !== t.id)), '1 「자주 찾는 것」 다섯 · 함께 보기가 모두 있는 주제를 가리킴');
const bodies = new Map(); for (const id of ids) { const f = path.join(MN, 'topics', `${id}.html`); if (fs.existsSync(f)) bodies.set(id, read(f)); }
const missing = ids.filter(id => !(bodies.get(id) || '').trim());
const drafts = man.topics.filter(t => t.draft).map(t => t.id); // "쓰는 중" 표시 = 글이 없는 주제에만(화면이 없는 파일을 읽으러 가지 않게) — 하나라도 남아 있으면 판을 낼 수 없다
ok(!missing.length && !drafts.length, `1 주제 15개의 글이 모두 있음 (${15 - missing.length}/15${missing.length ? ` — 아직 없는 것: ${missing.join(', ')}` : ''})`);
ok(drafts.slice().sort().join() === missing.slice().sort().join(), `1 「쓰는 중」 표시는 글이 없는 주제에만 붙어 있음${drafts.length ? ` (${drafts.length}개)` : ''}`);
const stray = fs.readdirSync(path.join(MN, 'topics')).filter(n => !ids.includes(n.replace(/\.html$/, '')));
ok(!stray.length, `1 목차에 없는 주제 파일 없음${stray.length ? ` — ${stray.join(', ')}` : ''}`);
// 한 주제의 꼴
const shape = [...bodies].filter(([, h]) => !(/class="mn-gist"/.test(h) && /<b>한눈에\.<\/b>/.test(h) && /<h3>이렇게 (합니다|돌아갑니다)<\/h3>/.test(h) && /<h3>이럴 땐<\/h3>\s*<table>/.test(h) && /<h3>바로 가기<\/h3>\s*<div class="mn-go">/.test(h))).map(([id]) => id);
ok(!shape.length, `1 쓴 주제마다 꼴을 갖춤(한눈에 → 이렇게 합니다/돌아갑니다 → 이럴 땐 표 → 바로 가기)${shape.length ? ` — ${shape.join(', ')}` : ''}`);
// 화면의 이름(<kbd>)이 실제 화면 소스에 있는가 — 단추 · 메뉴 이름이 바뀌면 여기서 멈춘다
const ui = ['index.html', ...fs.readdirSync(APP).filter(n => n.endsWith('.js') && n !== 'manual.js')].map(n => read(path.join(APP, n))).join('\n');
const gone = []; let nKbd = 0;
for (const [id, h] of bodies) for (const m of h.matchAll(/<kbd>([^<]+)<\/kbd>/g)) { nKbd++; if (!ui.includes(m[1])) gone.push(`${id}: 「${m[1]}」`); }
ok(nKbd > 0 && !gone.length, `1 본문에 적은 화면의 이름 ${nKbd}곳이 모두 실제 화면에 있음${gone.length ? ` — 화면에 없는 이름: ${gone.join(' | ')}` : ''}`);
// 바로 가기
const mjs = read(path.join(APP, 'manual.js')), goBlock = (mjs.match(/const GO = \{([\s\S]*?)\n  \};/) || [])[1] || '';
const goKeys = new Set([...goBlock.matchAll(/(?:'([\w:-]+)'|\b(\w+)): \(\) =>/g)].map(m => m[1] || m[2]));
const panes = new Set(((read(path.join(APP, 'settings.js')).match(/const PANES = \[([^\]]+)\]/) || [])[1] || '').split(',').map(s => s.trim().replace(/'/g, '')));
const badGo = []; let nGo = 0;
for (const [id, h] of bodies) for (const m of h.matchAll(/data-go="([^"]+)"/g)) { nGo++; const k = m[1]; if (!goKeys.has(k) || (k.startsWith('settings:') && !panes.has(k.slice(9)))) badGo.push(`${id}: ${k}`); }
ok(nGo > 0 && !badGo.length && [...goKeys].filter(k => k.startsWith('settings:')).every(k => panes.has(k.slice(9))), `1 바로 가기 ${nGo}곳이 아는 자리이고 설정 묶음이 실제로 있음${badGo.length ? ` — ${badGo.join(' | ')}` : ''}`);
// 그림 · 고리 · 바깥 주소
const badImg = [], badLink = [], outside = [];
for (const [id, h] of bodies) {
  for (const m of h.matchAll(/<img [^>]*src="([^"]+)"[^>]*>/g)) { if (!/^\/app\/manual\/img\/[\w-]+\.webp$/.test(m[1]) || !fs.existsSync(path.join(ROOT, m[1])) || !/alt="[^"]+"/.test(m[0])) badImg.push(`${id}: ${m[1]}`); }
  for (const m of h.matchAll(/data-topic="([^"]+)"/g)) if (!byId.has(m[1])) badLink.push(`${id}: ${m[1]}`);
  if (/<script|\son\w+=|(src|href)="(https?:)?\/\//i.test(h)) outside.push(id);
}
ok(!badImg.length && !badLink.length && !outside.length, `1 그림(파일 · 설명 글) · 주제 고리 · 바깥 주소 0 · 스크립트 0${[...badImg, ...badLink, ...outside].length ? ` — ${[...badImg, ...badLink, ...outside].join(' | ')}` : ''}`);
const usedImg = new Set([...bodies.values()].flatMap(h => [...h.matchAll(/\/app\/manual\/img\/([\w-]+\.webp)/g)].map(m => m[1])));
const haveImg = fs.existsSync(path.join(MN, 'img')) ? fs.readdirSync(path.join(MN, 'img')) : [];
ok(haveImg.every(n => usedImg.has(n)), `1 쓰지 않는 그림이 남아 있지 않음(${haveImg.length}장)`);
const bannedF = path.join(ROOT, 'docs', '공개금지낱말.txt');
const banned = fs.existsSync(bannedF) ? read(bannedF).split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#')) : [];
const all = (JSON.stringify(man) + [...bodies.values()].join('\n')).toLowerCase();
ok(!banned.some(w => all.includes(w.toLowerCase())) && !/antigravity|안티그래비티/i.test(all), `1 개인 · 기관 낱말 ${banned.length}개 중 0건 · 아직 잠긴 기능(Antigravity)은 적지 않음`);

// ---------- 2) 화면 ----------
let pw = null; const req = createRequire(import.meta.url);
for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
if (!pw) { console.log('SKIP 2절: playwright 없음'); console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0); }
const { chromium } = (await import(pathToFileURL(pw).href)).default || await import(pathToFileURL(pw).href);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-manual-')); const soul = path.join(tmp, 'IRIS'), state = path.join(tmp, 'st');
fs.mkdirSync(path.join(soul, 'R01-가족(Family)'), { recursive: true }); fs.mkdirSync(state);
fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ voice: { preload: false } })); fs.writeFileSync(path.join(state, 'sessions.json'), '[]'); fs.writeFileSync(path.join(state, 'tutorial.json'), JSON.stringify({ done: true }));
const PORT = 3459;
const d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, stdio: 'ignore', windowsHide: true, env: { ...process.env, IRIS_ROOT: soul, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: path.join(tmp, 'mods'), IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0', IRIS_AGENTS_HOME: path.join(tmp, 'home') } });
let b;
try {
  let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(250); try { const h = await (await fetch(`http://127.0.0.1:${PORT}/api/health`)).json(); up = h.pid === d.pid; } catch {} }
  ok(up, `2 시험 데몬 ${PORT}(방금 띄운 것)`);
  b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1360, height: 860 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.text())) errs.push(m.text()); });
  await p.goto(`http://127.0.0.1:${PORT}/`); await sleep(2000);
  const shot = async (n) => { if (process.env.IRIS_CAPTURE_DIR) { fs.mkdirSync(process.env.IRIS_CAPTURE_DIR, { recursive: true }); await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, `설명서-${n}.png`) }); } };
  await p.evaluate(() => Settings.show('design')); await sleep(400);
  const navOrder = await p.evaluate(() => [...document.querySelectorAll('#st-nav .st-nav-i')].map(x => x.dataset.pane).join(','));
  ok(await p.locator('#st-manual').isVisible() && navOrder === 'design,session,ontology,tools,planner,mods,account,about,feedback', `2 설정 목차에 「사용 설명서」 입구 · 묶음 아홉의 차례는 그대로 (${navOrder})`);
  await p.locator('#st-manual').click(); await sleep(900);
  ok(await p.locator('#manual').isVisible() && !(await p.locator('#settings').isVisible()), '2 입구를 누르면 설정이 닫히고 큰 판이 열림');
  const home = await p.evaluate(() => ({ toc: document.querySelectorAll('.mn-toc a').length, groups: [...document.querySelectorAll('.mn-toc h5')].map(h => h.textContent).join('|'), cards: [...document.querySelectorAll('.mn-cards .mn-card b')].map(x => x.textContent).join('|'), bg: getComputedStyle(document.querySelector('.mn-panel')).backgroundColor }));
  ok(home.toc === 15 && home.groups === man.groups.map(g => g.title).join('|') && home.cards === man.frequent.map(id => byId.get(id).title).join('|') && home.bg === 'rgb(249, 250, 255)', `2 첫 화면 = 목차 15줄 · 묶음 넷 · 「자주 찾는 것」 다섯 · 밝은 판 (${home.cards})`);
  await shot('home');
  await p.locator('.mn-cards .mn-card').first().click(); await sleep(500);
  const t9 = await p.evaluate(() => ({ h: document.querySelector('.mn-doc h2').textContent, kick: document.querySelector('.mn-kick').textContent, on: document.querySelector('.mn-toc a.on')?.textContent, foot: document.querySelector('.mn-foot')?.textContent, see: document.querySelectorAll('.mn-see a').length, img: [...document.querySelectorAll('.mn-doc img')].map(i => i.complete && i.naturalWidth > 0) }));
  ok(t9.h === '계정이 만료됐을 때' && /다\. 계정과 연결 · 9/.test(t9.kick) && /계정이 만료됐을 때/.test(t9.on || '') && /기준입니다/.test(t9.foot || '') && t9.see === 3, `2 주제 = 제목 · 묶음과 번호 · 목차의 지금 자리 · 함께 보기 · 기준 판 (${t9.h})`);
  await p.waitForFunction(() => [...document.querySelectorAll('.mn-doc img')].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 5000 }).catch(() => {});
  ok(await p.evaluate(() => { const im = [...document.querySelectorAll('.mn-doc img')]; return im.length >= 1 && im.every(i => i.complete && i.naturalWidth > 0); }), '2 화면 그림이 그려짐');
  await shot('topic');
  await p.locator('.mn-pic').first().click(); await sleep(200);
  const zoomed = await p.locator('.mn-zoom').isVisible(); await p.keyboard.press('Escape'); await sleep(200);
  ok(zoomed && !(await p.locator('.mn-zoom').isVisible()) && await p.locator('#manual').isVisible(), '2 그림을 누르면 크게 · Esc = 크게 보기만 닫힘');
  // 찾기: 다른 말 · 화면에 뜨는 오류 글자로도
  const find = async (q) => { await p.locator('#mn-q').fill(q); await sleep(250); return p.evaluate(() => [...document.querySelectorAll('.mn-results .mn-res b')].map(x => x.textContent)); };
  const f1 = await find('Login expired'), f2 = await find('먹통'), f3 = await find('새 판'), f0 = await find('zzz-없는-말');
  ok(/계정이 만료됐을 때/.test(f1[0] || '') && /IRIS Doctor/.test(f2[0] || '') && /업데이트/.test(f3[0] || '') && f0.length === 0 && /찾는 말이 없습니다/.test(await p.locator('.mn-doc').textContent()), `2 찾기 = 다른 말로도(「Login expired」 → ${f1[0]} · 「먹통」 → ${f2[0]} · 「새 판」 → ${f3[0]}) · 없는 말은 안내`);
  await p.locator('#mn-q').fill('먹통'); await p.locator('#mn-q').press('1'); await p.locator('#mn-q').press('Backspace'); await sleep(250); await shot('find');
  await p.keyboard.press('Escape'); await sleep(200);
  ok((await p.locator('#mn-q').inputValue()) === '' && await p.locator('#manual').isVisible() && (await p.locator('.mn-doc h2').textContent()) === '계정이 만료됐을 때', '2 찾는 중 Esc = 찾기만 지움(보던 주제로)');
  await p.keyboard.press('Escape'); await sleep(300);
  ok(!(await p.locator('#manual').isVisible()), '2 한 번 더 Esc = 설명서 닫힘');
  await p.evaluate(() => Manual.open()); await sleep(600);
  ok((await p.locator('.mn-doc h2').textContent()) === '계정이 만료됐을 때', '2 다시 열면 마지막에 보던 주제');
  // 바로 가기: 설명서를 닫고 그 화면을 연다
  await p.locator('.mn-go [data-go="settings:account"]').click(); await sleep(700);
  ok(!(await p.locator('#manual').isVisible()) && await p.locator('#settings').isVisible() && await p.evaluate(() => Settings.pane()) === 'account', '2 「계정·보안 열기」 = 설명서가 닫히고 설정의 그 묶음이 열림');
  await p.evaluate(() => { Settings.hide(); Manual.open('doctor'); }); await sleep(600);
  await p.locator('.mn-go [data-go="doctor"]').click(); await sleep(300);
  const hasDoc = await p.evaluate(() => !!window.DoctorView?.available?.());
  ok(hasDoc || (await p.locator('#manual').isVisible() && /아직 없습니다/.test(await p.locator('.mn-go-note').textContent())), `2 IRIS Doctor 가 없는 PC 에서는 닫지 않고 알림(이 시험 데몬: Doctor ${hasDoc ? '있음' : '없음'})`);
  if (hasDoc) await p.evaluate(() => { try { DoctorView.close(); } catch {} Manual.open('doctor'); });
  await p.locator('.mn-brand').click(); await sleep(300);
  ok((await p.locator('.mn-doc h2').textContent()) === '무엇이 궁금하세요?', '2 머리의 이름을 누르면 첫 화면');
  await p.locator('.mn-x').click(); await sleep(200);
  ok(!(await p.locator('#manual').isVisible()), '2 × = 닫힘');
  ok(errs.length === 0, `2 페이지 오류 ${errs.length}건${errs.length ? ' ' + errs.join(' | ').slice(0, 300) : ''}`);
} catch (e) { ok(false, '2 예외 ' + e.message); }
finally { try { await b?.close(); } catch {} try { d.kill(); } catch {} await sleep(500); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
