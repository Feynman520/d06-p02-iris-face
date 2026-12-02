// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 시작 메뉴 바로가기 두 개 관리 — 작업표시줄 단추 아이콘의 원천(v2.103, 2026-11-11 · 2026-12-02 다시 짬).
//
// 윈도 작업표시줄은 창의 앱 ID(AUMID)와 같은 ID 를 단 시작 메뉴 바로가기에서 단추 아이콘·이름을 가져온다.
// Electron 은 알림을 처음 쓸 때 시작 메뉴의 「<실행 파일의 제품 이름>.lnk」를 검사해 대상 실행 파일·작업 폴더·앱 ID·알림 CLSID
// 네 가지가 맞으면 그대로 두고, 아니면 아이콘 없이 새로 쓴다(Electron shell/browser/notifications/win/windows_toast_activator.cc
// EnsureShortcut — 아이콘·인자는 보지 않고, 이미 있는 바로가기의 CLSID 를 넘겨받는다).
//
// 🔴 그 이름은 app.setName() 을 따르지 않는다(2026-12-02 실측 · Electron 44.3.0 소스 shell/common/application_info_win.cc
// GetApplicationName = 실행 파일 버전 정보의 제품 이름). electron.exe 를 그대로 쓰는 한 언제나 「Electron.lnk」다.
// v2.103 은 "앱 이름을 IRIS 로 바꾸면 Electron 이 IRIS.lnk 를 본다"고 잘못 믿고 켜질 때마다 「Electron.lnk」를 지웠다 → 윈도는
// 이 앱 ID 의 아이콘을 「Electron.lnk」에서 읽으므로 ① 켠 직후 = 지워진 바로가기라 빈 종이 아이콘 ② 첫 알림 뒤 = Electron 이
// 아이콘 없이 다시 써서 Electron 아이콘이 되풀이됐다(같은 날 사용자 신고 · 켤 때마다 "old Electron.lnk removed" 로그 15번).
//
// 그래서 **두 바로가기를 같은 내용으로 둔다 — 지우지 않는다**:
//   「IRIS.lnk」     = 시작 메뉴에서 사람이 보는 이름.
//   「Electron.lnk」 = Electron 이 검사하고 윈도가 작업표시줄 아이콘을 읽는 것(쌍둥이). 네 가지를 Electron 과 똑같이 맞추고
//                      IRIS 아이콘·인자(--launch)를 넣어 두면 Electron 이 다시 쓰지 않아 아이콘이 남는다.
// 「Electron.lnk」가 남의 것(다른 앱 ID·다른 실행 파일)이어도 우리 것으로 쓴다 — 두면 이 창의 Electron 이 첫 알림 때 어차피
// 아이콘 없이 덮어쓴다. CLSID 는 우리 것에서만 넘겨받는다.
// 검사 = npm run verify:shortcut(임시 폴더에서 실제 Electron shell API 로 + 실행 파일의 제품 이름 대조).
// 손 시험(실제 알림 한 번 · 진짜 시작 메뉴를 읽음) = node scripts/try-shortcut-live.mjs.
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

// Electron 이 스스로 검사·작성하는 바로가기의 이름 = electron.exe 의 제품 이름(verify:shortcut 이 실행 파일과 대조한다).
const ELECTRON_NAME = 'Electron.lnk';

function samePath(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a !== '' && b !== ''
    && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

/** 바로가기 두 개(IRIS.lnk · Electron.lnk 를 읽은 값, 없으면 null)를 보고 무엇을 쓸지 정한다. 파일은 건드리지 않는다. */
function shortcutPlan({ exe, mainScript, icon, aumid, current, twin, newClsid = () => `{${crypto.randomUUID().toUpperCase()}}` }) {
  const ours = (s) => !!s && s.appUserModelId === aumid && samePath(s.target, exe);
  const clsid = (ours(current) && current.toastActivatorClsid) || (ours(twin) && twin.toastActivatorClsid) || newClsid();
  const want = {
    target: exe, args: `"${mainScript}" --launch`, cwd: path.dirname(exe), description: 'IRIS',
    icon, iconIndex: 0, appUserModelId: aumid, toastActivatorClsid: clsid,
  };
  const fine = (s) => ours(s) && samePath(s.cwd, want.cwd) && samePath(s.icon, icon) && s.args === want.args
    && String(s.toastActivatorClsid || '').toUpperCase() === clsid.toUpperCase();
  return { write: fine(current) ? null : want, writeTwin: fine(twin) ? null : want };
}

/**
 * dir(시작 메뉴 Programs) 안의 `<name>.lnk` 와 쌍둥이 「Electron.lnk」를 같은 내용으로 맞춘다. 아무것도 지우지 않는다.
 * shell = Electron shell(readShortcutLink·writeShortcutLink). 돌려주는 값 = { written, writtenTwin } — 실패는 던진다.
 */
function ensureShortcut({ shell, dir, name, exe, mainScript, icon, aumid }) {
  const lnk = path.join(dir, `${name}.lnk`), twinLnk = path.join(dir, ELECTRON_NAME);
  if (!fs.existsSync(dir)) return { written: false, writtenTwin: false, skipped: 'no-dir' };
  const one = samePath(lnk, twinLnk); // 앱 이름이 곧 제품 이름이면 바로가기는 하나다
  const read = (p) => { try { return fs.existsSync(p) ? shell.readShortcutLink(p) : null; } catch { return null; } };
  const put = (p, want) => { if (!shell.writeShortcutLink(p, fs.existsSync(p) ? 'replace' : 'create', want)) throw new Error(`writeShortcutLink failed: ${path.basename(p)}`); };
  const current = read(lnk);
  const plan = shortcutPlan({ exe, mainScript, icon, aumid, current, twin: one ? current : read(twinLnk) });
  // 쌍둥이 먼저 — 윈도가 작업표시줄 아이콘을 읽는 쪽이다.
  if (!one && plan.writeTwin) put(twinLnk, plan.writeTwin);
  if (plan.write) put(lnk, plan.write);
  return { written: !!plan.write, writtenTwin: !one && !!plan.writeTwin };
}

module.exports = { shortcutPlan, ensureShortcut, ELECTRON_NAME };
