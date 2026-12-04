// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// console-text.mjs — 자식 프로그램이 낸 바이트를 글자로 읽는다(기록 · 오류 안내용).
// cmd.exe 와 옛 콘솔 프로그램은 UTF-8 이 아니라 콘솔 코드 페이지로 글을 낸다(한국어 윈도우 = cp949).
// 그것을 UTF-8 로 읽으면 daemon.log 에 깨진 글이 남아, 현장에서 온 기록으로 원인을 읽지 못한다(2026-12-03 컴퓨터실 기록).
// 그래서: 바른 UTF-8 이면 그대로, 아니면 cp949(euc-kr 이름의 해석기 — WHATWG 표준에서 cp949 를 뜻한다)로 읽고,
// 그것도 안 되면 지금까지처럼 UTF-8(깨진 자리는 대체 문자)로 읽는다. 읽기만 한다 — 자식에게 보내는 글 · 화면 출력에는 쓰지 않는다.
const utf8Strict = new TextDecoder('utf-8', { fatal: true });
let cp949 = null;
try { cp949 = new TextDecoder('euc-kr', { fatal: true }); } catch { cp949 = null; } // ICU 가 작은 Node 에는 없을 수 있다 — 없으면 건너뛴다

/** 바이트(Buffer · Uint8Array) → 글자. 글자를 받으면 그대로 돌려준다. */
export function consoleText(buf) {
  if (buf == null) return '';
  if (typeof buf === 'string') return buf;
  if (!buf.length) return '';
  try { return utf8Strict.decode(buf); } catch { /* UTF-8 이 아니다 */ }
  if (cp949) { try { return cp949.decode(buf); } catch { /* cp949 도 아니다 */ } }
  return Buffer.from(buf).toString('utf8');
}
