// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 창 크기를 화면의 작업 영역(작업표시줄 · Dock 을 뺀 넓이) 안으로 맞춘다.
//
// 왜: 처음 크기 1440×920 · 최소 크기 900×600 이 고정이면, 작업 영역이 그보다 작은 화면(예: 960×455)에서
//   다른 앱에 갔다 돌아올 때 OS 가 창을 최소 크기로 다시 늘려 창 아래쪽의 입력창이 화면 밖으로 밀린다.
//   → 창을 만들 때는 주 화면 기준으로, 그 뒤에는 창이 놓인 화면 기준으로 최소 크기를 작업 영역 안에 둔다.
//
// 이 파일은 electron 을 불러오지 않는다 — screen 과 창은 인자로 받는다(Electron 없이 가짜 화면 · 가짜 창으로 검사: scripts/check-winsize.mjs).
// 읽지 못한 것(창 없음 · 닫힘 · 화면 정보 없음 · 예외)은 "아무것도 하지 않음"이다 — 크기 맞추기가 창을 죽이면 안 된다.
'use strict';

// 기본 크기(충분히 큰 화면에서의 값). 얼려 두고, 밖으로는 언제나 새 객체를 준다 — 받은 쪽이 고쳐도 여기는 그대로.
const BASE = Object.freeze({ width: 1440, height: 920, minWidth: 900, minHeight: 600 });

// 화면 정보가 덜 온 경우(0 · NaN · 글자 · 무한)를 "읽지 못함"으로 가른다 — 0 이나 NaN 이 최소 크기로 들어가지 않게.
const usable = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;

// 작업 영역 { width, height } → 그 안에 들어가는 { width, height, minWidth, minHeight }. 읽지 못한 작업 영역이면 null.
function fitSize(workArea) {
  if (!workArea || !usable(workArea.width) || !usable(workArea.height)) return null;
  const { width: w, height: h } = workArea;
  return {
    width: Math.min(BASE.width, w), height: Math.min(BASE.height, h),
    minWidth: Math.min(BASE.minWidth, w), minHeight: Math.min(BASE.minHeight, h),
  };
}

// 창을 만들 때 쓸 크기 = 주 화면의 작업 영역 기준(창이 아직 없어 "놓인 화면"을 물을 수 없다). 읽지 못하면 기본 크기.
function initialSize(screen) {
  let fit = null;
  try { fit = fitSize(screen.getPrimaryDisplay().workAreaSize); } catch {}
  return fit || { ...BASE };
}

// 창이 지금 놓인 화면 기준으로 최소 크기를 다시 맞춘다(큰 화면으로 가면 900×600 으로 되돌아온다). 맞췄으면 true.
// 창이 없거나 닫혔으면 화면에 묻지도 않는다.
function refit(win, screen) {
  try {
    if (!win || win.isDestroyed()) return false;
    const fit = fitSize(screen.getDisplayMatching(win.getBounds()).workAreaSize);
    if (!fit) return false;
    win.setMinimumSize(fit.minWidth, fit.minHeight);
    return true;
  } catch { return false; }
}

// 창을 옮기지 않아도 작업 영역이 바뀌는 경우: 해상도 · 배율 · 작업표시줄 변화, 화면을 더하거나 뺌.
const DISPLAY_EVENTS = ['display-metrics-changed', 'display-added', 'display-removed'];

// 화면 사건마다 "그때의 창"을 다시 맞춘다. getWin = 지금의 창(없으면 null)을 돌려주는 함수 — 창을 다시 만들어도 다시 걸 필요가 없다.
// 앱이 사는 동안 한 번만 부른다(부를 때마다 사건마다 하나씩 더 걸린다).
function watchDisplays(screen, getWin) {
  for (const ev of DISPLAY_EVENTS) {
    try { screen.on(ev, () => { try { refit(getWin(), screen); } catch {} }); } catch {}
  }
}

module.exports = { BASE, fitSize, initialSize, refit, watchDisplays };
