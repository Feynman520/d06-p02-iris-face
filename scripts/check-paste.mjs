// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 붙여넣기 첨부(Ctrl+V) 동작 검사 — 화면에 실제로 붙여넣기 사건을 보내 보고, 첨부 올리기(/api/upload)가 어떻게 불리는지 본다.
//   코드의 글자를 대조하지 않는다(구현을 바꿔도 동작이 같으면 통과한다).
//   1) 그림 · 파일만 실린 붙여넣기 = 첨부(끌어다 놓기 · 단추 첨부와 같은 올리기 길) · 기본 붙여넣기는 막는다
//   2) 캡처 그림(image.png)은 시각을 밀리초까지 넣은 paste-… 이름으로 — 같은 초에 두 번 붙여도 겹치지 않는다 · 한 번에 여럿이면 번호
//   3) 이름이 있는 파일은 그 이름 그대로
//   4) 글이 함께 실리면(엑셀 칸 복사) 평소 붙여넣기 — 첨부하지 않고 막지도 않는다
//   5) 터미널 보기 · 한 줄 입력칸(이름 바꾸기 등)에서의 붙여넣기는 건드리지 않는다
//   6) 대화를 보고 있으면 붙인 뒤 입력창으로 초점이 간다
// 시험 데몬 3467 + 임시 상태 폴더(진짜 데몬 3458 · CLI 접촉 0). 올리기는 화면에서 가로채 가짜 답을 준다(파일을 남기지 않는다).
// playwright 없으면 SKIP.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

let pass = 0, fail = 0;
const ok = (cond, name, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(import.meta.url);

let pw = null;
for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
if (!pw) { console.log('SKIP 붙여넣기 첨부: playwright 없음'); console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(0); }

const mod = await import(pathToFileURL(pw).href); const chromium = (mod.default || mod).chromium;
const PORT = 3467;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-paste-'));
const soul = path.join(tmp, 'soul'); fs.mkdirSync(path.join(soul, '_agent'), { recursive: true });
const state = path.join(tmp, 'state'); fs.mkdirSync(state);
fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ voice: { preload: false } }), 'utf8');
fs.writeFileSync(path.join(state, 'sessions.json'), '[]', 'utf8');
fs.writeFileSync(path.join(state, 'tutorial.json'), JSON.stringify({ done: true }), 'utf8');
const d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore',
  env: { ...process.env, IRIS_ROOT: soul, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: path.join(tmp, 'mods'), IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0' } });
let browser;
try {
  let up = false, health = null;
  for (let i = 0; i < 60 && !up; i++) { await sleep(250); try { const r = await fetch(`http://127.0.0.1:${PORT}/api/health`); up = r.ok; if (up) health = await r.json(); } catch {} }
  ok(up && health?.pid === d.pid, `시험 데몬 ${PORT}(방금 띄운 것)`);
  if (!(up && health?.pid === d.pid)) throw new Error(`포트 ${PORT} 의 데몬이 방금 띄운 것이 아니다 — 여기서 멈춘다`);
  browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));

  // 올리기 가로채기: 어떤 이름으로 몇 번 불렸는지만 적고 가짜 자리를 돌려준다
  const ups = [];
  await p.route('**/api/upload', async (route) => {
    const rq = route.request(); const name = decodeURIComponent(rq.headers()['x-file-name'] || '');
    ups.push({ name, size: (rq.postDataBuffer() || Buffer.alloc(0)).length });
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ path: `C:/fake/uploads/${name}` }) });
  });
  // 가짜 대화 하나(6절): 화면의 웹소켓은 시험 데몬에 그대로 잇고, 목록만 끼워 보낸다
  let pageWs = null;
  await p.routeWebSocket(/\/ws$/, (ws) => { pageWs = ws; ws.connectToServer(); });

  await p.goto(`http://127.0.0.1:${PORT}/`); await sleep(1800);
  await p.keyboard.press('Escape'); await sleep(200);

  // 붙여넣기 사건 보내기: files = [[이름, 종류, 바이트 수]], text = 함께 실린 글, where = 사건을 받을 자리
  const paste = (files, { text = '', where = 'composer' } = {}) => p.evaluate(async ({ files, text, where }) => {
    const dt = new DataTransfer();
    for (const [name, type, n] of files) dt.items.add(new File([new Uint8Array(n).fill(7)], name, { type }));
    if (text) dt.setData('text/plain', text);
    let target = document.getElementById('composer-text'), made = null;
    if (where === 'input') { made = document.createElement('input'); made.type = 'text'; made.className = 'rename-in'; document.body.append(made); target = made; }
    if (where === 'term') { const host = document.getElementById('term-wrap'); if (!host) return { noHost: true }; made = document.createElement('textarea'); host.append(made); target = made; }
    if (where === 'body') target = document.body;
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
    await new Promise(r => setTimeout(r, 500)); // 올리기가 끝날 틈
    if (made) made.remove();
    return { prevented: ev.defaultPrevented, files: ev.clipboardData.files.length, chips: [...document.querySelectorAll('#attach-list .attach code')].map(c => c.textContent), active: document.activeElement?.id || document.activeElement?.tagName };
  }, { files, text, where });
  const PNG = ['image.png', 'image/png', 40];

  // 1) · 2) 캡처 그림 한 장
  let n0 = ups.length;
  let r = await paste([PNG]);
  const one = ups.slice(n0);
  ok(r.files === 1, '시험 준비: 붙여넣기 사건에 파일이 실린다', JSON.stringify(r));
  ok(one.length === 1 && one[0].size === 40, '1 그림만 붙여 넣으면 첨부로 올린다(한 번 · 내용 그대로)', JSON.stringify(one));
  ok(r.prevented === true, '1 첨부할 때는 기본 붙여넣기를 막는다');
  ok(/^paste-\d{8}-\d{6}-\d{3}\.png$/.test(one[0]?.name || ''), `2 캡처 그림 image.png → 시각을 밀리초까지 넣은 paste-… 이름(${one[0]?.name})`);
  { const m = /^paste-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})\./.exec(one[0]?.name || '');
    const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]) : 0;
    ok(m && Math.abs(Date.now() - t) < 60000, '2 이름의 시각 = 지금(UTC, 1분 안)', m ? `${Math.round((Date.now() - t) / 1000)}초 차이` : '모양이 다름'); }
  ok(r.chips.includes(one[0]?.name), '1 입력창 위 첨부 목록에 그 이름으로 뜬다', JSON.stringify(r.chips));

  // 2) 같은 초에 한 번 더 — 이름이 겹치지 않는다
  n0 = ups.length; await paste([PNG]); await sleep(5); await paste([PNG]);
  const two = ups.slice(n0).map(u => u.name);
  ok(two.length === 2 && two[0] !== two[1] && two[0] !== one[0].name, '2 잇달아 붙여도 이름이 겹치지 않는다', JSON.stringify(two));

  // 2) 한 번에 그림 둘 — 번호가 붙는다
  n0 = ups.length; r = await paste([PNG, ['image.jpeg', 'image/jpeg', 30]]);
  const multi = ups.slice(n0).map(u => u.name);
  ok(multi.length === 2 && /^paste-\d{8}-\d{6}-\d{3}-1\.png$/.test(multi[0]) && /^paste-\d{8}-\d{6}-\d{3}-2\.jpeg$/.test(multi[1]), '2 한 번에 여럿이면 차례 번호(-1 · -2)와 원래 확장자', JSON.stringify(multi));

  // 3) 이름이 있는 파일은 그대로
  n0 = ups.length; r = await paste([['결과 보고서.pdf', 'application/pdf', 64], ['photo-2026.png', 'image/png', 20]]);
  const named = ups.slice(n0).map(u => u.name);
  ok(named.length === 2 && named[0] === '결과 보고서.pdf' && named[1] === 'photo-2026.png' && r.prevented, '3 이름이 있는 파일은 그 이름 그대로 첨부', JSON.stringify(named));

  // 4) 글이 함께 실리면 평소 붙여넣기
  n0 = ups.length; r = await paste([PNG], { text: '가\t나\n다\t라' });
  ok(ups.length === n0 && r.prevented === false, '4 글이 함께 실리면(표의 칸 복사) 첨부하지 않고 평소 붙여넣기에 맡긴다', JSON.stringify({ ups: ups.length - n0, prevented: r.prevented }));
  n0 = ups.length; r = await paste([], { text: '그냥 글' });
  ok(ups.length === n0 && r.prevented === false, '4 글만 붙여 넣으면 아무것도 하지 않는다');

  // 5) 건드리지 않는 자리
  n0 = ups.length; r = await paste([PNG], { where: 'input' });
  ok(ups.length === n0 && r.prevented === false, '5 한 줄 입력칸(이름 바꾸기 등)에서는 첨부하지 않는다', JSON.stringify({ ups: ups.length - n0, prevented: r.prevented }));
  n0 = ups.length; r = await paste([PNG], { where: 'term' });
  ok(!r.noHost && ups.length === n0 && r.prevented === false, '5 터미널 보기 안에서는 첨부하지 않는다(터미널의 붙여넣기에 맡긴다)', JSON.stringify(r.noHost ? { noHost: true } : { ups: ups.length - n0, prevented: r.prevented }));
  n0 = ups.length; r = await paste([PNG], { where: 'body' });
  ok(ups.length === n0 + 1 && r.prevented === true, '1 입력창 밖(창의 다른 자리)에 붙여도 첨부한다');

  // 끌어다 놓기(같은 올리기 길을 쓰는 이웃 — 붙여넣기를 고치다 망가지지 않았는지): 파일을 창에 놓으면 그 이름 그대로 첨부
  n0 = ups.length;
  const dropped = await p.evaluate(async () => {
    const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(25).fill(3)], '놓은 파일.txt', { type: 'text/plain' }));
    const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev); await new Promise(r => setTimeout(r, 500));
    return { prevented: ev.defaultPrevented };
  });
  ok(ups.length === n0 + 1 && ups[n0]?.name === '놓은 파일.txt' && ups[n0]?.size === 25 && dropped.prevented, '이웃: 끌어다 놓은 파일도 그 이름 그대로 첨부한다', JSON.stringify({ ups: ups.slice(n0), dropped }));

  // 6) 대화를 보고 있으면 붙인 뒤 입력창으로 초점
  const fake = { id: 'paste-fake-1', cwd: soul, agent: 'claude', model: 'opus', effort: '', status: 'idle', startedAt: new Date().toISOString(), title: '붙여넣기 시험' };
  try { pageWs?.send(JSON.stringify({ type: 'sessions', list: [fake] })); } catch {}
  await sleep(400);
  const row = p.locator('#session-list .srow').first();
  if (await row.count()) {
    await row.click(); await sleep(600);
    const inChat = await p.evaluate(() => !document.getElementById('view').hidden);
    await p.evaluate(() => { document.activeElement?.blur?.(); });
    n0 = ups.length; r = await paste([PNG], { where: 'body' });
    ok(inChat && ups.length === n0 + 1 && r.active === 'composer-text', '6 대화를 보고 있으면 붙인 뒤 입력창으로 초점이 간다', JSON.stringify({ inChat, ups: ups.length - n0, active: r.active }));
  } else ok(false, '6 대화를 보고 있으면 붙인 뒤 입력창으로 초점이 간다', '가짜 대화가 목록에 뜨지 않음');

  ok(errs.length === 0, '화면 오류 없음', errs.slice(0, 2).join(' | '));
} catch (e) { ok(false, '검사 실행', String(e && e.message)); } finally {
  try { await browser?.close(); } catch {}
  try { d.kill(); } catch {}
  await sleep(300);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
