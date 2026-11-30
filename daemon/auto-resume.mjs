// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 「끊긴 세션 이어 열기」 판정 — 데몬이 시작할 때 잃은 대화 카드를 자동으로 다시 열지를 정한다(순수 함수, 의존성 없음).
//   차례: ① 환경 변수 IRIS_FACE_AUTO_RESUME 가 있으면 그 값('0' = 끔, 그 밖의 값 = 켬 · 빈 글자는 없는 것으로 본다)
//         ② 없으면 설정의 autoResume(참/거짓일 때만 — 글자 · 숫자 등은 무시)
//         ③ 둘 다 없으면 켬
//   source 는 그 값을 정한 곳이다. 화면은 'env' 일 때 스위치를 잠근다(설정을 바꿔도 환경 변수가 이기므로).
//   여기서는 판정만 한다 — 실제로 여는 일은 sessions.mjs resumeLost({ enabled }) 가 한다.
export const AUTO_RESUME_ENV = 'IRIS_FACE_AUTO_RESUME';

/**
 * @param {object|null} [settings] 저장된 설정(없거나 null 이어도 된다)
 * @param {object|null} [env] 환경 변수 표(기본 = 이 프로세스의 것)
 * @returns {{ enabled: boolean, source: 'env' | 'setting' | 'default' }}
 */
export function autoResumeState(settings = {}, env = process.env) {
  const raw = env?.[AUTO_RESUME_ENV];
  if (raw !== undefined && raw !== null && raw !== '') return { enabled: String(raw) !== '0', source: 'env' };
  const saved = settings?.autoResume;
  if (saved === true || saved === false) return { enabled: saved, source: 'setting' };
  return { enabled: true, source: 'default' };
}
