// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 손 시험(검사 아님) — 실제 알림을 한 번 띄운 뒤에도 진짜 시작 메뉴의 「Electron.lnk」에 IRIS 아이콘이 남는지 본다.
//
// 왜: verify:shortcut 은 임시 폴더에서만 돌아 "Electron 이 알림 때 실제로 어느 바로가기를 검사하고 다시 쓰는지"를 보지 못한다
// (2026-12-02 고장 — v2.103 은 그 이름을 IRIS.lnk 로 잘못 믿었다). Electron 은 알림을 처음 쓸 때 진짜 시작 메뉴의
// 「<electron.exe 제품 이름>.lnk」를 검사하고, 네 가지가 맞지 않으면 아이콘 없이 다시 쓴다 — 이 시험은 그 순간을 실제로 일으킨다.
//
// 하는 일: 창 없는 Electron 을 IRIS 와 같은 앱 ID 로 띄워 조용한 알림 하나를 보이고(화면 오른쪽 아래에 한 번 뜬다),
// 알림 앞뒤의 「Electron.lnk」를 읽어 견준다. 사용자 데이터는 임시 폴더 · 단일 실행 잠금을 잡지 않으므로 떠 있는 IRIS 창과 무관하다.
// 진짜 시작 메뉴는 **읽기만** 한다 — 다만 시험이 실패하면(= Electron 이 아이콘 없이 다시 씀) 같은 내용으로 되돌려 놓는다.
// 미리 있어야 하는 것: 이 판의 IRIS 창을 한 번 켠 적이 있어 두 바로가기가 아이콘째 놓여 있을 것(없으면 건너뜀).
//   node scripts/try-shortcut-live.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const SHORTCUT = path.join(ROOT, 'app', 'electron', 'shortcut.cjs');
const ICON = path.join(ROOT, 'app', 'iris.ico');
const MAIN = path.join(ROOT, 'app', 'electron', 'main.cjs');
if (process.platform !== 'win32' || !fs.existsSync(ELECTRON)) { console.log('SKIP 윈도·electron.exe 가 아님'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-lnk-live-'));
const harness = path.join(tmp, 'harness.cjs'), out = path.join(tmp, 'out.json');
fs.writeFileSync(harness, `
const { app, shell, Notification } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const { ensureShortcut, ELECTRON_NAME } = require(${JSON.stringify(SHORTCUT)});
app.setName('IRIS');
app.setPath('userData', ${JSON.stringify(path.join(tmp, 'ud'))});
app.setAppUserModelId('IRIS-Face');
const res = {};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    const dir = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const twin = path.join(dir, ELECTRON_NAME);
    const read = () => { try { return fs.existsSync(twin) ? shell.readShortcutLink(twin) : null; } catch (e) { return { error: e.message }; } };
    res.exe = process.execPath; res.twinName = ELECTRON_NAME; res.supported = Notification.isSupported();
    res.before = read();
    if (res.before && res.before.icon && res.supported) {
      const n = new Notification({ title: 'IRIS', body: '작업표시줄 아이콘 손 시험 — 곧 사라집니다', silent: true });
      n.show();
      await sleep(5000); // Electron 은 바로가기 검사를 배경 스레드에서 한다
      res.after = read();
      try { n.close(); } catch {}
      if (!res.after || !res.after.icon) {
        res.restored = ensureShortcut({ shell, dir, name: 'IRIS', exe: process.execPath, mainScript: ${JSON.stringify(MAIN)}, icon: ${JSON.stringify(ICON)}, aumid: 'IRIS-Face' });
      }
    }
  } catch (e) { res.error = String(e && e.stack || e); }
  fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify(res));
  app.exit(0);
});
`);
const r = spawnSync(ELECTRON, [harness], { cwd: tmp, encoding: 'utf8', timeout: 60000 });
let res = null;
try { res = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* 아래에서 알림 */ }
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }); } catch { /* 판정과 무관 */ }

const same = (a, b) => typeof a === 'string' && typeof b === 'string' && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
if (!res || res.error) { console.log(`FAIL 시험용 Electron 실행 — ${res?.error || r.stderr?.slice(0, 300) || `code ${r.status}`}`); process.exit(1); }
if (!res.supported) { console.log('SKIP 이 PC 는 윈도 알림을 쓸 수 없음'); process.exit(0); }
if (!res.before || !same(res.before.icon, ICON) || res.before.appUserModelId !== 'IRIS-Face' || !same(res.before.target, res.exe)) {
  console.log(`SKIP 진짜 시작 메뉴의 ${res.twinName} 가 아직 이 판의 모양이 아님 — IRIS 창을 이 판으로 한 번 켠 뒤 다시 돌린다`);
  console.log(`     지금 값: ${JSON.stringify(res.before)}`);
  process.exit(0);
}
const a = res.after || {};
const kept = same(a.icon, ICON) && a.args === res.before.args
  && String(a.toastActivatorClsid || '').toUpperCase() === String(res.before.toastActivatorClsid || '').toUpperCase();
if (kept) { console.log(`PASS 실제 알림 뒤에도 ${res.twinName} 에 IRIS 아이콘·인자·CLSID 가 그대로 — Electron 이 다시 쓰지 않음`); process.exit(0); }
console.log(`FAIL 실제 알림 뒤 ${res.twinName} 가 바뀜 — Electron 이 다시 썼다(작업표시줄 아이콘이 Electron 으로 돌아간다)`);
console.log(`     앞: ${JSON.stringify(res.before)}`);
console.log(`     뒤: ${JSON.stringify(res.after)}`);
console.log(`     되돌림: ${JSON.stringify(res.restored)}`);
process.exit(1);
