// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// IRIS 허브(IRIS 공용 DB)의 주소와 공개(anon) 키 — 이 한 곳에만 적는다.
// 쓰는 곳 = 의견 보내기(daemon/feedback.mjs · 사용자가 「보내기」를 누를 때만) · 하루 한 번 새 판 · 공지 확인(daemon/checkin.mjs).
// 이 파일은 값만 내보낸다 — 불러와도 아무 연결을 만들지 않는다.
// anon 키는 공개해도 안전하다: 허브의 표는 직접 읽기 · 쓰기가 전부 막혀 있고, 넣기 전용 함수 안에서 모양 · 길이 · 횟수 · 크기 상한을 건다.
// 시험용 주소 바꾸기는 쓰는 쪽이 따로 받는다(의견 보내기 = IRIS_FACE_FEEDBACK_URL · 확인 = IRIS_FACE_HUB_URL) — 여기서 환경 변수를 읽지 않는다.

export const HUB = Object.freeze({ url: 'https://bgintjgktcajltvmtpia.supabase.co', anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJnaW50amdrdGNhamx0dm10cGlhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkyMTc0NTQsImV4cCI6MjEwNDc5MzQ1NH0.X-b7j6cYkgG0rr_K5eOkT_Sxyzw3foYDnxbdMIi2AUo' });
