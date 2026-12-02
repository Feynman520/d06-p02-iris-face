// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// verify:shortcut — 시작 메뉴 「IRIS.lnk」 + 쌍둥이 「Electron.lnk」(작업표시줄 아이콘의 원천, v2.103 · 2026-12-02 다시 짬) 시험.
// 실제 Electron(node_modules 의 electron.exe)을 시험용 작은 주 파일로 띄워 진짜 shell.readShortcutLink/writeShortcutLink 로
// **임시 폴더 안에서만** 바로가기를 만들고 읽는다 — 진짜 시작 메뉴·실행 중인 IRIS 창(3458)은 건드리지 않는다.
// 보는 것: ① 새로 만들 때 두 바로가기 모두 아이콘·인자·앱 ID·CLSID·작업 폴더(CLSID 는 둘이 같음) ② 다시 불러도 안 씀
// ③ Electron 이 아이콘 없이 쓴 Electron.lnk(우리 것)에 아이콘을 넣고 **지우지 않음** · CLSID 넘겨받음
// ④ 남의 Electron.lnk 도 우리 것으로 씀(두면 이 창의 Electron 이 첫 알림 때 아이콘 없이 덮어쓴다) · 남의 CLSID 는 넘겨받지 않음
// ⑤ 아이콘 없이 다시 쓰인 IRIS.lnk 를 아이콘째 되돌림(CLSID 유지) ⑥ Electron 의 검사 네 가지(대상·작업 폴더·앱 ID·CLSID)가 맞음
// ⑦ main.cjs 가 이름 IRIS·사용자 데이터 고정·--launch 를 지킴
// ⑧ 🔴 쌍둥이의 이름 = electron.exe 의 제품 이름(Electron 은 app.setName 이 아니라 이 이름으로 바로가기를 검사·작성한다 —
//    2026-12-02 고장의 원인. 실행 파일의 제품 이름이 바뀌면 여기서 멈춘다) · 어떤 바로가기도 지우지 않음.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const SHORTCUT = path.join(ROOT, 'app', 'electron', 'shortcut.cjs');
const ICON = path.join(ROOT, 'app', 'iris.ico');
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${extra ? ` — ${extra}` : ''}`); } };

// ⑦ main.cjs 정적 검사(윈도가 아니어도)
const mainSrc = fs.readFileSync(path.join(ROOT, 'app', 'electron', 'main.cjs'), 'utf8');
const iName = mainSrc.indexOf("app.setName('IRIS')"), iKeep = mainSrc.indexOf("app.setPath('userData', USER_DATA)"), iGet = mainSrc.indexOf("const USER_DATA = app.getPath('userData')");
ok(iGet >= 0 && iName > iGet && iKeep > iName, '⑦ 앱 이름 IRIS 로 바꾸기 전에 사용자 데이터 폴더를 잡고 되돌림(화면 설정 보존)');
ok(/process\.argv\.includes\('--launch'\)[\s\S]{0,200}launch-hidden\.vbs|LAUNCHER_VBS[\s\S]{0,300}--launch/.test(mainSrc), '⑦ --launch 로 켜지면 실행기(launch-hidden.vbs)에 넘김');
ok(/ensureStartMenuShortcut\(\);[^\n]*\n\s*const h = await ensureDaemon\(\)/.test(mainSrc), '⑦ 바로가기는 창을 만들기 전에 맞춤');
ok(/PORT !== 3458/.test(mainSrc.slice(mainSrc.indexOf('function ensureStartMenuShortcut'), mainSrc.indexOf('function ensureStartMenuShortcut') + 300)), '⑦ 시험 창(포트 ≠ 3458)은 진짜 시작 메뉴를 건드리지 않음');

// ⑧ 지우는 코드가 없음(정적) — 켤 때마다 Electron.lnk 를 지우던 것이 빈 아이콘의 원인이었다
const scSrc = fs.readFileSync(SHORTCUT, 'utf8').replace(/^\s*\/\/.*$/gm, '');
ok(!/\b(rmSync|unlinkSync|rm|unlink)\s*\(/.test(scSrc), '⑧ shortcut.cjs 는 어떤 바로가기도 지우지 않음');
const { ELECTRON_NAME } = createRequire(import.meta.url)(SHORTCUT);

if (process.platform !== 'win32' || !fs.existsSync(ELECTRON)) {
  console.log('SKIP 윈도·electron.exe 가 아니라 실제 바로가기 시험은 건너뜀');
  console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0);
}

// ⑧ 쌍둥이 이름 = 실행 파일의 제품 이름(경로는 환경 변수로 넘긴다 — 한글·괄호 경로를 명령 글에 넣지 않게)
const pn = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-Item -LiteralPath $env:IRIS_VERIFY_EXE).VersionInfo.ProductName'],
  { encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, IRIS_VERIFY_EXE: ELECTRON } });
const productName = String(pn.stdout || '').trim();
ok(productName !== '' && `${productName}.lnk` === ELECTRON_NAME, `⑧ 쌍둥이 이름(${ELECTRON_NAME}) = electron.exe 의 제품 이름 + .lnk`, `제품 이름 = "${productName}" ${String(pn.stderr || '').slice(0, 200)}`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-lnk-'));
const menu = path.join(tmp, 'Programs');
fs.mkdirSync(menu);
const harness = path.join(tmp, 'harness.cjs');
const out = path.join(tmp, 'out.json');
// 시험용 주 파일: 시나리오를 차례로 돌려 결과를 JSON 으로 남기고 끝난다(창 없음).
fs.writeFileSync(harness, `
const { app, shell } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const { ensureShortcut } = require(${JSON.stringify(SHORTCUT)});
const menu = ${JSON.stringify(menu)}, icon = ${JSON.stringify(ICON)}, exe = process.execPath, main = ${JSON.stringify(path.join(ROOT, 'app', 'electron', 'main.cjs'))};
const AUMID = 'IRIS-Face', TWIN = ${JSON.stringify(ELECTRON_NAME)};
const run = () => ensureShortcut({ shell, dir: menu, name: 'IRIS', exe, mainScript: main, icon, aumid: AUMID });
const read = (n) => { const p = path.join(menu, n); return fs.existsSync(p) ? shell.readShortcutLink(p) : null; };
const res = {};
app.whenReady().then(() => {
  try {
    res.exe = exe;
    res.s1 = run(); res.l1 = read('IRIS.lnk'); res.t1 = read(TWIN);
    res.s2 = run();
    // ③ Electron 이 알림 때 쓴 모양의 Electron.lnk(우리 것 · 아이콘·인자 없음 · CLSID 있음), IRIS.lnk 없음 — 9/13 이 PC 와 같은 모양
    fs.rmSync(path.join(menu, 'IRIS.lnk')); fs.rmSync(path.join(menu, TWIN));
    const OLD = '{AC04A2E2-9FDC-46AB-906E-883EEDE56F71}';
    shell.writeShortcutLink(path.join(menu, TWIN), 'create', { target: exe, cwd: path.dirname(exe), appUserModelId: AUMID, toastActivatorClsid: OLD });
    res.s3 = run(); res.l3 = read('IRIS.lnk'); res.t3 = read(TWIN); res.oldClsid = OLD;
    // ③-b 두 바로가기가 다 있는데 Electron 이 쌍둥이만 아이콘 없이 다시 쓴 경우(첫 알림 뒤의 모양) — CLSID 는 IRIS.lnk 것을 지킴
    const keepB = read('IRIS.lnk').toastActivatorClsid;
    shell.writeShortcutLink(path.join(menu, TWIN), 'replace', { target: exe, args: '', cwd: path.dirname(exe), appUserModelId: AUMID, toastActivatorClsid: '{22222222-3333-4444-5555-666666666666}', description: 'Electron' });
    res.t3bBefore = read(TWIN); res.s3b = run(); res.t3b = read(TWIN); res.l3b = read('IRIS.lnk'); res.keepB = keepB;
    // ④ 남의 Electron.lnk(다른 앱 ID) — 우리 것으로 쓴다, 남의 CLSID 는 넘겨받지 않는다
    const FOREIGN = '{11111111-2222-3333-4444-555555555555}';
    shell.writeShortcutLink(path.join(menu, TWIN), 'replace', { target: exe, cwd: path.dirname(exe), appUserModelId: 'Someone.Else', toastActivatorClsid: FOREIGN });
    res.s4 = run(); res.t4 = read(TWIN); res.l4 = read('IRIS.lnk'); res.foreign = FOREIGN;
    // ⑤ 아이콘·인자 없이 다시 쓰인 IRIS.lnk(CLSID 만 같음) — 아이콘째 되돌림, CLSID 유지
    const keep = read('IRIS.lnk').toastActivatorClsid;
    shell.writeShortcutLink(path.join(menu, 'IRIS.lnk'), 'replace', { target: exe, args: '', cwd: path.dirname(exe), appUserModelId: AUMID, toastActivatorClsid: keep, description: 'IRIS' });
    res.l5before = read('IRIS.lnk'); res.s5 = run(); res.l5 = read('IRIS.lnk'); res.t5 = read(TWIN); res.keep5 = keep;
    res.files = fs.readdirSync(menu).sort();
  } catch (e) { res.error = String(e && e.stack || e); }
  fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify(res));
  app.exit(0);
});
`);
const r = spawnSync(ELECTRON, [harness], { cwd: tmp, encoding: 'utf8', timeout: 60000, env: { ...process.env, ELECTRON_ENABLE_LOGGING: '' } });
let res = null;
try { res = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* 아래에서 FAIL */ }
ok(!!res && !res.error, '시험용 Electron 실행', res?.error || r.stderr?.slice(0, 400) || `code ${r.status}`);
if (res && !res.error) {
  const same = (a, b) => typeof a === 'string' && typeof b === 'string' && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  const up = (s) => String(s || '').toUpperCase();
  const GUID = /^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/i;
  const ARGS = `"${path.join(ROOT, 'app', 'electron', 'main.cjs')}" --launch`;
  // Electron 의 검사 네 가지(windows_toast_activator.cc ExistingShortcutValid)와 같은 눈으로 본다
  const electronValid = (s) => !!s && same(s.target, res.exe) && same(s.cwd, path.dirname(res.exe)) && s.appUserModelId === 'IRIS-Face' && GUID.test(s.toastActivatorClsid || '');
  const full = (s) => electronValid(s) && same(s.icon, ICON) && s.args === ARGS;
  const l1 = res.l1 || {}, t1 = res.t1 || {};
  ok(res.s1.written && same(l1.icon, ICON), '① 새로 만든 IRIS.lnk 에 IRIS 아이콘', JSON.stringify(l1.icon));
  ok(res.s1.writtenTwin && same(t1.icon, ICON), `① 새로 만든 쌍둥이 ${ELECTRON_NAME} 에도 IRIS 아이콘(윈도가 작업표시줄 아이콘을 읽는 쪽)`, JSON.stringify(t1.icon));
  ok(l1.args === ARGS && t1.args === ARGS, '① 두 바로가기 인자 = main.cjs --launch(시작 메뉴·고정에서 실행기로)', `${l1.args} | ${t1.args}`);
  ok(l1.appUserModelId === 'IRIS-Face' && GUID.test(l1.toastActivatorClsid || '') && up(l1.toastActivatorClsid) === up(t1.toastActivatorClsid), '① 앱 ID = IRIS-Face · 알림 CLSID 채움 · 두 바로가기의 CLSID 가 같음', `${l1.toastActivatorClsid} | ${t1.toastActivatorClsid}`);
  ok(electronValid(l1) && electronValid(t1), '⑥ Electron 검사 네 가지(대상·작업 폴더·앱 ID·CLSID)가 두 바로가기 모두 Electron 이 기대하는 값 — 알림 때 다시 쓰이지 않음', `${t1.target} | ${t1.cwd}`);
  ok(!res.s2.written && !res.s2.writtenTwin, '② 다시 불러도 쓰지 않음(맞으면 무접촉)');
  ok(res.s3.written && res.s3.writtenTwin && full(res.t3) && full(res.l3), '③ Electron 이 아이콘 없이 쓴 Electron.lnk 를 지우지 않고 아이콘·인자를 넣음 + IRIS.lnk 도 만듦', JSON.stringify(res.t3));
  ok(up(res.t3?.toastActivatorClsid) === res.oldClsid && up(res.l3?.toastActivatorClsid) === res.oldClsid, '③ 그 바로가기의 알림 CLSID 를 넘겨받음(알림 등록이 끊기지 않게)', `${res.t3?.toastActivatorClsid} | ${res.l3?.toastActivatorClsid}`);
  ok(!res.t3bBefore?.icon && res.s3b.writtenTwin && !res.s3b.written && full(res.t3b), '③ 첫 알림 뒤 아이콘 없이 다시 쓰인 쌍둥이만 되돌림(IRIS.lnk 는 무접촉)', JSON.stringify(res.t3b));
  ok(up(res.t3b?.toastActivatorClsid) === up(res.keepB) && up(res.l3b?.toastActivatorClsid) === up(res.keepB), '③ 되돌릴 때 CLSID 는 IRIS.lnk 것을 지킴');
  ok(res.s4.writtenTwin && full(res.t4), '④ 남의 Electron.lnk 도 우리 것으로 씀(아이콘째)', JSON.stringify(res.t4));
  ok(up(res.t4?.toastActivatorClsid) !== res.foreign && up(res.t4?.toastActivatorClsid) === up(res.l4?.toastActivatorClsid), '④ 남의 CLSID 는 넘겨받지 않음(IRIS.lnk 것과 같게)');
  ok(!res.l5before?.icon && res.s5.written && !res.s5.writtenTwin && full(res.l5), '⑤ 아이콘 없이 다시 쓰인 IRIS.lnk 를 아이콘·인자째 되돌림(쌍둥이는 무접촉)');
  ok(up(res.l5?.toastActivatorClsid) === up(res.keep5) && up(res.t5?.toastActivatorClsid) === up(res.keep5), '⑤ 되돌릴 때 CLSID 유지');
  ok(JSON.stringify(res.files) === JSON.stringify([ELECTRON_NAME, 'IRIS.lnk'].sort()), '⑧ 끝난 뒤 두 바로가기가 모두 남아 있음(지워진 것 없음)', JSON.stringify(res.files));
}
// 뒷정리는 판정이 아니다(2026-11-13): 방금 만든 .lnk 를 탐색기·백신이 잠깐 쥐고 있으면 rmSync 가 EPERM 으로 던져,
// 판정 16개가 전부 통과하고도 검사가 "실패"로 끝났다(6번 중 4번). 잠시 기다리며 다시 지워 보고, 그래도 남으면 알리기만 한다.
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 }); }
catch (e) { console.log(`(뒷정리: 임시 폴더를 지우지 못했습니다 — ${e.code || e.message}. 판정과는 무관하며 %TEMP% 의 ${path.basename(tmp)} 가 남았습니다)`); }
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
