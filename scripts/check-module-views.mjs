// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 모듈 계약 v2 의 화면 검사 — 한 모듈이 헤더에 보기 단추를 둘 내고, 설정 → 확장 모듈에서 창구의 동의를 켜고 끈다.
//   시험 데몬 3477(임시 상태 · 임시 모듈 폴더 · 시험용 모듈 둘)에 실제 화면(app/)을 헤드리스 브라우저로 붙여 본다.
//   진짜 데몬(3458) · 진짜 모듈 폴더 · 모델 접촉 0. playwright 가 없으면 화면 부분은 SKIP. 사용: node scripts/check-module-views.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3477;
let pass = 0, fail = 0;
const ok = (cond, name, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ---- 1) 정적 ----
{
  const main = read('app/main.js'), settings = read('app/settings.js'), icons = read('app/icons.js');
  ok(/person: '/.test(icons) && /robot: '/.test(icons) && /'person-robot': '/.test(icons), '아이콘: 사람 · 로봇 · 합친 아이콘이 있다');
  const grantBlock = settings.slice(settings.indexOf('const GRANTS = {'), settings.indexOf('const ACT_WORD'));
  ok(!/cowork|messenger/i.test(main.replace(/\/\/.*$/gm, '')) && grantBlock.length > 200 && !/cowork|messenger/i.test(grantBlock), '헤더 단추 · 동의 스위치 코드에 특정 모듈 이름이 없다(주석 제외)');
  ok(/Icons\.svg\(v\.icon\)/.test(main) && /esc\(v\.key\)/.test(main) && !/innerHTML[^;\n]*v\.label(?!\}`\)\})/.test(main.replace(/esc\(`\$\{v\.label\}[^`]*`\)/g, '')), '보기 단추: 아이콘은 이름으로만 그리고 모듈이 준 글자는 esc 를 거친다');
  ok(/\/api\/modules\/\$\{encodeURIComponent\(name\)\}\/grants/.test(settings) && !/moduleGrants/.test(settings), '설정: 동의는 전용 주소로만 바꾼다(설정을 통째로 저장하는 길에 싣지 않는다)');
  ok(/const GRANTS = \{/.test(settings) && /달력 쓰기/.test(settings) && /받은 글을 AI 로 읽기/.test(settings) && /요금제 사용량이 조금 듭니다/.test(settings), '설정: 동의 스위치의 글은 본체가 정한 것(무엇이 열리는지 · 사용량 안내)');
}

// ---- 2) 화면(시험 데몬 + 헤드리스 브라우저) ----
const req = createRequire(import.meta.url);
let pw = null;
for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch { /* 다음 */ } }
if (!pw) console.log('SKIP 화면: playwright 없음');
else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-views-'));
  const state = path.join(tmp, 'state'), modsDir = path.join(tmp, 'mods'); fs.mkdirSync(state, { recursive: true });
  const duo = path.join(modsDir, 'duo'); fs.mkdirSync(duo, { recursive: true });
  fs.writeFileSync(path.join(duo, 'module.json'), JSON.stringify({ name: 'duo', label: 'Duo <b>Module</b>', icon: 'person-robot', version: '1.0.0', contract: 2, grade: 0, entry: 'index.mjs', uses: ['calendar', 'reader'],
    views: [{ key: 'human', label: 'Human View', icon: 'person' }, { key: 'agent', label: 'Agent <i>View</i>', icon: 'robot' }], test: { panel: true, quiet: true } }));
  fs.copyFileSync(path.join(ROOT, 'scripts', 'fixtures', 'contract2-module', 'index.mjs'), path.join(duo, 'index.mjs'));
  const solo = path.join(modsDir, 'solo'); fs.mkdirSync(solo, { recursive: true });
  for (const f of ['module.json', 'index.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', 'fixtures', 'hello-module', f), path.join(solo, f));
  const soloInfo = JSON.parse(fs.readFileSync(path.join(solo, 'module.json'), 'utf8')); fs.writeFileSync(path.join(solo, 'module.json'), JSON.stringify({ ...soloInfo, name: 'solo', label: 'Solo' }));
  const daemon = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: modsDir, IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0' } });
  const pid = daemon.pid;
  const api = async (p, init) => { const r = await fetch(`http://127.0.0.1:${PORT}${p}`, init); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  let browser = null;
  try {
    let health = null;
    for (let i = 0; i < 60 && !health; i++) { await sleep(250); try { const r = await api('/api/health'); if (r.status === 200) health = r.body; } catch { /* 아직 */ } }
    ok(!!health && health.pid === pid, `시험 데몬이 ${PORT} 에 떴다(방금 띄운 그 프로세스)`);
    if (!health || health.pid !== pid) throw new Error('daemon not ready');
    let row = null;
    for (let i = 0; i < 40 && !(row && row.panel); i++) { await sleep(200); row = (await api('/api/modules')).body.list.find((m) => m.name === 'duo'); }
    ok(!!row?.panel && row.views.length === 2, '시험 모듈이 화면 주소와 보기 둘을 냈다');
    const cmd = (o) => fetch(row.panel.replace('/?t=', '/cmd?t='), { method: 'POST', body: JSON.stringify(o) });
    const mod = await import(pathToFileURL(pw).href); const chromium = (mod.default || mod).chromium;
    browser = await chromium.launch();
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await p.goto(`http://127.0.0.1:${PORT}/`);
    await p.waitForSelector('#mod-btns .mod-btn[data-mod="duo"]', { timeout: 15000 }); await sleep(400);
    const btns = () => p.evaluate(() => [...document.querySelectorAll('#mod-btns .mod-btn')].map((b) => ({ mod: b.dataset.mod, view: b.dataset.view || null, cls: b.className, title: b.title, svg: !!b.querySelector('svg'), badge: b.querySelector('.mod-badge')?.textContent || '', html: b.innerHTML })));
    const drawer = () => p.evaluate(() => ({ open: !document.querySelector('#dash').hidden && document.querySelector('#dash').classList.contains('open'), title: document.querySelector('#dash-title').textContent, src: document.querySelector('#dash-frame').src }));
    let b = await btns();
    const duoB = b.filter((x) => x.mod === 'duo'), soloB = b.filter((x) => x.mod === 'solo');
    ok(duoB.length === 2 && duoB[0].view === 'human' && duoB[1].view === 'agent' && duoB.every((x) => x.svg && /\bready\b/.test(x.cls)), '헤더: 보기가 둘인 모듈은 단추도 둘(사람 · 로봇 순서)', JSON.stringify(duoB.map((x) => [x.view, x.cls])));
    ok(soloB.length === 1 && soloB[0].view === null && /\bready\b/.test(soloB[0].cls), '헤더: 계약 1 모듈은 지금까지처럼 단추 하나');
    ok(duoB[0].title.startsWith('Human View · ') && duoB[1].title.includes('Agent <i>View</i>') && !/<i>|<b>/.test(duoB[1].html.replace(/<svg[\s\S]*?<\/svg>/g, '')), '헤더: 단추 설명에 보기 이름이 보이고, 모듈이 준 글자는 글자로만 들어간다');
    ok(b.some((x) => /\babsent\b/.test(x.cls) && x.view === null), '헤더: 설치하지 않은 카탈로그 모듈은 단추 하나(흐림)');
    await p.click('#mod-btns .mod-btn[data-mod="duo"][data-view="agent"]'); await sleep(700);
    let d = await drawer(); b = await btns();
    ok(d.open && d.title === 'Agent <i>View</i>' && /[?&]view=agent$/.test(d.src) && d.src.startsWith(row.panel), '서랍: 로봇 단추 → 그 보기의 이름과 view=agent 주소로 열린다', JSON.stringify(d));
    ok(/\bactive\b/.test(b.find((x) => x.view === 'agent').cls) && !/\bactive\b/.test(b.find((x) => x.view === 'human').cls), '서랍: 누른 보기의 단추만 켜진다');
    const inside = await p.frameLocator('#dash-frame').locator('#view').textContent({ timeout: 5000 }).catch(() => '');
    ok(inside === 'view=agent', '서랍: 모듈 화면이 보기 열쇠를 받는다', inside);
    await p.click('#mod-btns .mod-btn[data-mod="duo"][data-view="human"]'); await sleep(700);
    d = await drawer(); b = await btns();
    ok(d.open && d.title === 'Human View' && /[?&]view=human$/.test(d.src) && /\bactive\b/.test(b.find((x) => x.view === 'human').cls) && !/\bactive\b/.test(b.find((x) => x.view === 'agent').cls), '서랍: 같은 모듈의 다른 보기를 누르면 닫지 않고 바꾼다');
    await p.click('#mod-btns .mod-btn[data-mod="duo"][data-view="human"]'); await sleep(600);
    ok((await drawer()).open === false, '서랍: 보던 보기의 단추를 다시 누르면 닫힌다');
    await p.click('#mod-btns .mod-btn[data-mod="solo"]'); await sleep(600);
    d = await drawer();
    ok(d.open && d.title === 'Solo' && !/view=/.test(d.src), '서랍: 보기 없는 모듈은 지금까지처럼 화면 주소 그대로 연다');
    await p.click('#mod-btns .mod-btn[data-mod="solo"]'); await sleep(500);
    await cmd({ t: 'badge', count: 5, view: 'agent' }); await cmd({ t: 'badge', count: 7 }); await sleep(700);
    b = await btns();
    ok(b.find((x) => x.view === 'agent').badge === '5' && b.find((x) => x.view === 'human').badge === '', '배지: 보기별 배지는 그 단추에만 붙는다(전체 배지는 보기 단추에 쓰지 않는다)');
    await cmd({ t: 'views', show: ['human'] }); await sleep(700);
    b = await btns();
    ok(b.filter((x) => x.mod === 'duo').length === 1 && b.find((x) => x.mod === 'duo').view === 'human', '보기 고르기: 모듈이 하나만 보이라고 하면 그 단추만 남는다');
    await cmd({ t: 'views', show: ['human', 'agent'] }); await sleep(600);
    ok((await btns()).filter((x) => x.mod === 'duo').length === 2, '보기 고르기: 다시 둘을 보이라고 하면 둘');
    // 꺼진 보기: 단추는 흐리게 남고, 누르면 그 화면이 열리지 않고 켜는 곳을 알려 준다
    await cmd({ t: 'views', show: ['human', 'agent'], off: ['agent'] }); await sleep(700);
    b = await btns();
    const offB = b.find((x) => x.view === 'agent');
    ok(b.filter((x) => x.mod === 'duo').length === 2 && /\bviewoff\b/.test(offB.cls) && !/\bviewoff\b/.test(b.find((x) => x.view === 'human').cls) && /꺼져 있음/.test(offB.title) && offB.badge === '', '꺼진 보기: 단추는 남고 흐리게 보인다(배지 없음)', JSON.stringify([offB.cls, offB.title]));
    await p.click('#mod-btns .mod-btn[data-mod="duo"][data-view="agent"]'); await sleep(500);
    const dlg = await p.evaluate(() => ({ shown: !document.querySelector('.dlg')?.hidden, title: document.querySelector('#dlg-title')?.textContent || '', msg: document.querySelector('#dlg-msg')?.textContent || '', ok: document.querySelector('#dlg-ok')?.textContent || '', html: document.querySelector('#dlg-title')?.innerHTML || '' }));
    ok((await drawer()).open === false && dlg.shown && dlg.title.includes('Agent <i>View</i>') && /꺼져 있습니다/.test(dlg.title) && !/<i>/.test(dlg.html) && dlg.msg.includes('Human View') && /설정에서 켤 수 있습니다/.test(dlg.msg) && dlg.ok === '설정 열기', '꺼진 보기: 누르면 화면이 열리지 않고 켜는 곳을 알려 준다(모듈이 준 글자는 글자로만)', JSON.stringify(dlg));
    await p.click('#dlg-ok'); await sleep(700);
    d = await drawer();
    ok(d.open && d.title === 'Human View' && /[?&]view=human&open=settings$/.test(d.src), '꺼진 보기: 「설정 열기」 → 켜진 보기를 설정을 연 채로 연다', d.src);
    await p.click('#mod-btns .mod-btn[data-mod="duo"][data-view="human"]'); await sleep(500);
    ok((await drawer()).open === false, '꺼진 보기: 설정을 연 채로 열린 서랍도 그 단추로 닫힌다');
    await p.click('#mod-btns .mod-btn[data-mod="duo"][data-view="agent"]'); await sleep(400);
    await p.click('#dlg-cancel'); await sleep(400);
    ok((await drawer()).open === false, '꺼진 보기: 「닫기」를 누르면 아무것도 열리지 않는다');
    await cmd({ t: 'views', show: ['human', 'agent'] }); await sleep(600);
    ok(!/\bviewoff\b/.test((await btns()).find((x) => x.view === 'agent').cls), '꺼진 보기: 모듈이 다시 켜면 단추가 돌아온다');
    // 설정 → 확장 모듈: 동의 스위치
    await p.evaluate(() => window.Settings.show('mods')); await p.waitForSelector('#st-mods .mod-row[data-mod="duo"]', { timeout: 8000 }); await sleep(400);
    const grants = () => p.evaluate(() => [...document.querySelectorAll('#st-mods .mod-grant')].map((l) => ({ mod: l.dataset.mod, key: l.querySelector('input').dataset.grant, on: l.querySelector('input').checked, text: l.querySelector('.st-opt-text').textContent })));
    let g = await grants();
    ok(g.length === 2 && g.every((x) => x.mod === 'duo' && x.on === false) && g[0].key === 'calendar' && g[1].key === 'reader', '설정: 창구를 쓴다고 밝힌 모듈에만 스위치 둘(처음에는 꺼짐)', JSON.stringify(g));
    ok(/달력 쓰기/.test(g[0].text) && /메모와 대화는 볼 수 없습니다/.test(g[0].text) && /파일도 달력도 볼 수 없고/.test(g[1].text), '설정: 스위치마다 무엇이 열리고 무엇이 열리지 않는지 적혀 있다');
    await p.click('#st-mods .mod-grant[data-mod="duo"] input[data-grant="calendar"]'); await sleep(900);
    g = await grants(); const after = (await api('/api/modules')).body.list.find((m) => m.name === 'duo');
    ok(after.grants.calendar === true && after.grants.reader === false && g.find((x) => x.key === 'calendar')?.on === true, '설정: 스위치를 켜면 데몬에 동의가 적히고 화면도 켜진 채로 남는다');
    await p.click('#st-mods .mod-grant[data-mod="duo"] input[data-grant="calendar"]'); await sleep(900);
    ok((await api('/api/modules')).body.list.find((m) => m.name === 'duo').grants.calendar === false, '설정: 다시 누르면 꺼진다');
    if (process.env.IRIS_CAPTURE_DIR) { fs.mkdirSync(process.env.IRIS_CAPTURE_DIR, { recursive: true }); await p.screenshot({ path: path.join(process.env.IRIS_CAPTURE_DIR, 'module-grants.png') }); }
  } catch (e) { ok(false, '화면 검사가 끝까지 돌았다', String(e?.message || e).slice(0, 300)); }
  finally {
    try { await browser?.close(); } catch { /* 닫힘 */ }
    try { await api('/api/shutdown', { method: 'POST' }); } catch { /* 이미 끝남 */ }
    let alive = true; for (let i = 0; i < 20 && alive; i++) { await sleep(250); try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') alive = false; } }
    if (alive) { try { process.kill(pid); } catch { /* 이미 끝남 */ } await sleep(300); }
    ok(!alive, '시험 데몬이 스스로 끝났다');
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 남으면 임시 폴더 청소가 지운다 */ }
  }
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
