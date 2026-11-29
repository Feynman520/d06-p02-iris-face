// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 사용 설명서의 화면 그림을 한꺼번에 다시 찍는다(2026-11-30). 시험 데몬(3459, 임시 영혼) + 가짜 상태 — 실제 계정 · 실제 대화 · 실 데몬(3458) 접촉 0.
// 사용: node scripts/capture-manual.mjs <저장소 폴더> <PNG 를 둘 폴더>   → <폴더>\<이름>.png (그 뒤 1200px WebP 로 줄여 app/manual/img/<이름>.webp)
// 그림을 더하려면 SHOTS 에 한 줄(이름 · 준비 · 찍을 자리)을 더하고, 주제 글의 <figure class="mn-pic"> 에서 그 이름을 가리킨다. 그림 속 내용은 어느 직업의 것도 아니게.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawn } from 'node:child_process'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const [ROOT, OUT] = process.argv.slice(2);
if (!ROOT || !OUT) { console.error('사용: node scripts/capture-manual.mjs <저장소 폴더> <PNG 를 둘 폴더>'); process.exit(2); }
const req = createRequire(import.meta.url);
const pw = req.resolve(path.join(process.env.APPDATA, 'npm/node_modules/playwright'));
const { chromium } = (await import(pathToFileURL(pw).href)).default;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mn-shot-'));
const soul = path.join(tmp, 'IRIS'), state = path.join(tmp, 'st'), mods = path.join(tmp, 'm');
for (const d of [state, mods, path.join(soul, 'R01-회사원(Office Worker)', 'D01-행사(Events)', 'P02-고객 초청 행사 〖2026년〗')]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ voice: { preload: false } }));
fs.writeFileSync(path.join(state, 'sessions.json'), '[]');
fs.writeFileSync(path.join(state, 'tutorial.json'), JSON.stringify({ done: true }));
const PORT = 3459;
const d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore',
  env: { ...process.env, IRIS_ROOT: soul, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: mods, IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0', IRIS_AGENTS_HOME: tmp, CLAUDE_CONFIG_DIR: path.join(soul, '_agent', 'claude'), CODEX_HOME: path.join(soul, '_agent', 'codex') } });

// 가짜 계정 상태: 정상 · 만료(갱신 단추) · 곧 만료가 한 화면에 보이게
const AUTH = { available: true, info: { checkedAt: new Date().toISOString(), items: [
  { id: 'iris', group: 'iris', label: 'IRIS 창', name: 'iris', provider: 'claude', level: 'ok', daysLeft: 300, longKey: true },
  { id: 'c1', group: 'relay', label: 'claude-1', name: 'claude-1', provider: 'claude', level: 'expired', daysLeft: 0 },
  { id: 'c2', group: 'relay', label: 'claude-2', name: 'claude-2', provider: 'claude', level: 'ok', daysLeft: 24 },
  { id: 'x1', group: 'relay', label: 'codex-1', name: 'codex-1', provider: 'codex', level: 'soon', daysLeft: 2 }] } };
const SHOTS = [
  // height = 찍을 자리의 위에서부터 몇 px 까지(설명과 상관없는 아래쪽 — 잠긴 기능의 카드 · 말풍선 — 은 싣지 않는다)
  // 1번 주제 「IRIS 화면 한눈에」의 그림(screen)은 튜토리얼의 사용법 그림과 같은 것이다 — scripts/capture-tutorial-usage.mjs 로 찍은 PNG 를 screen.png 라는 이름으로 같은 폴더에 둔다
  { name: 'tools', prep: async (p) => { await p.evaluate(() => Settings.show('tools')); await sleep(1500); }, target: '#settings', height: 560 },
  // 업데이트·정보 화면은 아직 싣지 않는다: 시험 데몬은 개발 폴더에서 돌아 "개발 폴더에서 실행 중 — git pull 로 갱신"이 찍힌다(설치한 사람이 보는 모습이 아니다). 설치본의 모습을 가짜로 넣을 수 있게 된 뒤에 더한다.
  { name: 'account', prep: async (p) => { await p.evaluate(() => Settings.show('account')); await sleep(900); await p.evaluate((a) => Settings.setAuth(a), AUTH); await sleep(400); }, target: '#settings', height: 570 },
];
let browser, fail = 0;
try {
  let up = false; for (let i = 0; i < 60 && !up; i++) { await sleep(250); try { const h = await (await fetch(`http://127.0.0.1:${PORT}/api/health`)).json(); up = h.pid === d.pid; } catch {} }
  if (!up) throw new Error('시험 데몬이 뜨지 않았습니다(3459 를 다른 것이 쓰고 있을 수 있습니다)');
  browser = await chromium.launch();
  fs.mkdirSync(OUT, { recursive: true });
  for (const s of SHOTS) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    try {
      await p.goto(`http://127.0.0.1:${PORT}/`); await sleep(1500);
      await s.prep(p);
      const f = path.join(OUT, `${s.name}.png`);
      const box = await p.locator(s.target).boundingBox();
      await p.screenshot({ path: f, clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, s.height || box.height) } });
      console.log('saved', f);
    } catch (e) { fail++; console.log('FAIL', s.name, e.message); }
    await p.close();
  }
} finally { try { await browser?.close(); } catch {} try { process.kill(d.pid); } catch {} await sleep(400); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
process.exit(fail ? 1 : 0);
