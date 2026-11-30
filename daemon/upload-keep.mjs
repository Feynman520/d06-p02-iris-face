// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 첨부 보관 30일 — 첨부 폴더(상태 폴더의 uploads)에 쌓인 파일을 30일 둔 뒤 지운다.
//   왜 바로 지우지 않나: 요청문에는 파일의 경로만 들어가므로 대화가 이어지는 동안 에이전트가 그 파일을 다시 읽을 수 있어야 한다.
//   왜 지우나: 사용자가 붙인 파일의 원본은 사용자 쪽에 남지만, 화면 캡처와 카메라 사진은 이 폴더에만 있다(사람이 찍힌 사진 같은 것이 끝없이 남는다).
//   지우는 것 = 폴더 바로 안의 보통 파일 가운데 마지막으로 고친 시각이 기준 날수보다 오래된 것뿐.
//   건드리지 않는 것 = 하위 폴더와 그 안의 파일, 링크(심볼릭 링크 · 접합점) — 따라 들어가지도 지우지도 않는다(링크 너머는 이 폴더의 것이 아니다).
//   로그에는 개수와 크기만 적는다 — 파일 이름은 싣지 않는다(첨부 이름에는 사용자의 내용이 묻어 있다).
import fs from 'node:fs';
import path from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 보관 날수 — 이보다 오래된 첨부를 지운다. */
export const KEEP_DAYS = 30;

/**
 * dir 바로 안의 보통 파일 가운데 mtime 이 days 일보다 오래된 것을 지운다(딱 days 일까지는 남긴다).
 * 돌려주는 값 = { removed 지운 수, bytes 지운 크기의 합, kept 남긴 보통 파일 수(기한 전 + 지우지 못한 것) }.
 * 폴더가 없거나 읽지 못하면 아무 일 없이 0 을 돌려준다 — 어떤 경우에도 예외를 밖으로 던지지 않는다.
 */
export function sweepOld(dir, { days = KEEP_DAYS, now = Date.now() } = {}) {
  const out = { removed: 0, bytes: 0, kept: 0 };
  let names;
  try { names = fs.readdirSync(dir); } catch { return out; } // 첨부한 적이 없으면 폴더가 없다
  const limit = now - days * DAY_MS;
  for (const name of names) {
    let file, st;
    // lstat = 링크를 따라가지 않고 그 이름 자체를 본다(링크 · 접합점은 isFile 이 아니다)
    try { file = path.join(dir, name); st = fs.lstatSync(file); } catch { continue; } // 보는 사이에 사라진 것
    if (!st.isFile()) continue; // 하위 폴더 · 링크 · 그 밖의 것은 세지도 않는다
    if (!(st.mtimeMs < limit)) { out.kept++; continue; }
    // 다른 프로그램이 열고 있으면 지워지지 않는다 — 남긴 것으로 세고 다음 차례에 다시 본다
    try { fs.unlinkSync(file); out.removed++; out.bytes += st.size; } catch { out.kept++; }
  }
  return out;
}

/**
 * 부르는 즉시 한 번 정리하고, everyMs(기본 하루)마다 다시 정리하게 건다. 돌려주는 값 = 타이머 핸들.
 * 지운 것이 있을 때만 log 한 줄(지운 수 · 기준 날수 · 지운 크기 · 남긴 수) — 없으면 조용하다.
 * timers 를 받는 까닭 = 검사가 가짜 타이머를 넣어 하루를 기다리지 않고 본다.
 */
export function startSweep(dir, { log = () => {}, everyMs = DAY_MS, timers = globalThis } = {}) {
  const say = (msg) => { try { log(msg); } catch {} }; // 기록하지 못해도 정리와 데몬은 그대로 간다
  const run = () => {
    try {
      const r = sweepOld(dir);
      if (r.removed > 0) say(`uploads sweep: removed=${r.removed} older-than=${KEEP_DAYS}d size=${Math.ceil(r.bytes / 1024)}KB kept=${r.kept}`);
    } catch (e) { say(`uploads sweep error: ${e?.code || e?.name || 'error'}`); } // 오류 글에는 경로가 섞이므로 종류만 적는다
  };
  run();
  const timer = timers.setInterval(run, everyMs);
  // 이 타이머가 데몬이 끝나는 것을 붙잡으면 안 된다
  try { if (timer && typeof timer.unref === 'function') timer.unref(); } catch {}
  return timer;
}
