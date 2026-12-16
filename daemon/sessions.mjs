// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 세션 관리자: node-pty 세션 생성·입력·크기·종료(PID) · 200KB 링버퍼 · 헤드리스 화면 상태 판정 · sessions.json
import fs from 'node:fs';
import { subscriptionEnv, CODEX_OPTIONS, sessionProgram } from './official-cli.mjs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { buildCommand, adapterOfCommand, normalize, CODEX_HOME, assertExpected, modelForResume, keepResumeModel } from './agents.mjs';
import { strictAdapter, adapterOrDefault, hasAgent, isMissingAgent, unknownAgentError } from './agents/index.mjs';
import { withFaceNote } from './facenote.mjs';
import { titleFromPrompt, clipTitle } from './title.mjs';
import { generateTitle } from './titler.mjs';
import { parseApproval, hasChoicePrompt } from './approval.mjs';
import { readReceipt, soulRoot, toolPath } from './paths.mjs';
import { exitReasonFrom } from './codexcompat.mjs';
import { readTable, readTableSync, descendants, isOwnProcess, stillRunning, taskkillTree, killExact as killExactProc, waitGone, sleep } from './proctree.mjs';
import { ptyHostFor, isTerminalReply, winBuild } from './pty-host.mjs';
import { killTreeUnix, fillEnv } from './mac.mjs';

// 그 PID 와 자손을 끝낸다. 윈도우 = 지금까지와 같은 taskkill /T /F, 맥 = mac.mjs 의 가계도 끝내기(이름으로 고르지 않는다).
const killPidTree = (pid) => (process.platform === 'win32'
  ? spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
  : killTreeUnix(pid));

const require = createRequire(import.meta.url);
const pty = require('node-pty');
const { Terminal: HeadlessTerminal } = require('@xterm/headless');

const BUFFER_MAX = 200 * 1024;
const BUSY_WINDOW_MS = 2000;
const ACCOUNT_COPY_STEP_MS = Number(process.env.IRIS_FACE_ACCOUNT_COPY_STEP_MS ?? 350); // 계정 물음에 대신 답할 때 키 하나와 다음 확인 사이(화면이 키를 반영할 시간)
const ACCOUNT_COPY_KEY_MAX = 24;                                                         // 한 프로세스에서 대신 치는 키의 상한(물음 둘 = 보통 5번)
// 붙여넣기 뒤 Enter 타이밍(2026-09-10 사고 원인 — docs/구현계획.md v2.21):
//   코덱스 TUI는 빠르게 들어온 글자 묶음을 "붙여넣기 폭주"로 보고, 마지막 글자 뒤 120ms 안에 온 Enter를 전송이 아니라 줄바꿈으로 삼킨다
//   (Windows ConPTY는 괄호 붙여넣기 표식을 키 입력으로 풀어 전달하므로 이 휴리스틱을 피할 수 없다). 고정 150ms 뒤 Enter는 긴 한글 요청·MCP 15개
//   기동 중 같은 부하에서 그 창 안에 떨어져 요청이 입력창에 남은 채 "생각중"으로 굳었다.
//   → 화면 출력이 ENTER_QUIET_MS 동안 멈춘(붙여넣기를 다 소화한) 뒤 Enter를 치고, 이후에도 입력창에 요청이 남아 있으면 Enter를 다시 친다(최대 ENTER_TRIES회).
// 첨부 그림이 든 요청(2026-11-05 실측, 클로드코드 2.1.311 — 글의 끝이 그림 파일 경로): CLI 는 그림을 읽는 동안(0.5~1.8초, 큰 그림 · 첫 읽기일수록 길다)
//   화면에 아무것도 그리지 않다가 글과 [Image #1] 을 한꺼번에 그린다. 경로 글자는 화면에 한 번도 나오지 않는다.
//   "조용함"을 붙여넣기 전의 마지막 출력부터 재면 그 침묵 동안(붙여넣은 지 0.15초쯤) Enter 를 치게 되고, 그 Enter 는 빠진다.
//   → 조용함은 "이번 붙여넣기 뒤에 나온 출력"부터 잰다. 화면이 끝내 반응하지 않으면 ENTER_NO_ECHO_MAX_MS 뒤에 친다. 검사 = scripts/check-send-attach.mjs
const ENTER_QUIET_MS = Number(process.env.IRIS_FACE_ENTER_QUIET_MS ?? 300);     // 붙여넣기에 반응한 화면 출력이 멎고 이만큼 조용해야 Enter
const ENTER_MAX_WAIT_MS = Number(process.env.IRIS_FACE_ENTER_MAX_WAIT_MS ?? 3000); // 반응한 뒤 스피너 등으로 화면이 계속 움직여도 보낸 지 이 시간 뒤엔 Enter
const ENTER_NO_ECHO_MAX_MS = Number(process.env.IRIS_FACE_ENTER_NO_ECHO_MAX_MS ?? 10000); // 화면이 붙여넣기에 끝내 반응하지 않아도 보낸 지 이 시간 뒤엔 Enter
const ENTER_VERIFY_MS = 1200;   // Enter 뒤 이만큼 지나도 요청이 입력창에 그대로면 미전송으로 판정
const ENTER_TRIES = 3;
// 작업 중 표식(두 CLI 공통 "esc to interrupt" + 클로드 스피너 문구 + 코덱스 MCP 기동 상태줄). 화면이 계속 갱신돼도 이 표식이 없으면 대기로 본다.
// "Starting MCP servers"가 보이는 동안은 세션이 아직 준비 전이라 첫 요청을 보내지 않는다(보내면 코덱스가 큐에 넣고 상태를 못 보여 준다).
const WORKING_RE = /(esc to interrupt|ctrl\+c to interrupt|Cogitating|Thinking…|Working \(|\(\d+s • esc|Starting MCP servers)/i;
// 클로드 스피너 줄(2.1.26x): "✢ Propagating…  11m 11s · ↓ 21.5k tokens)" — 글리프 + 동사…  (안내줄 "esc to interrupt"는 별도 줄로 내려갔다)
const SPINNER_RE = /^\s*[✢✶✻✽✳·•*]\s*([A-Za-z가-힣][A-Za-z가-힣 ]{1,30}…)/;
// 주의: 답변 본문에도 흔히 나오는 낱말("승인" 등)은 넣지 않는다 — 2026-09-10 "ISBN 승인" 답변이 노란불(확인 필요)로 오판된 사례.
const ATTENTION_RE = /(Do you trust|trust the contents|Press t to trust|enter to review hooks|Yes, continue|Yes, proceed|\(y\/n\)|\[Y\/n\]|Press enter|Esc to cancel|Enter to confirm|Enter to select|Do you want to proceed\?|Would you like to proceed\?|Ready to submit|Submit answers|1\. Yes|허용하시겠|계속하시겠|승인하시겠|승인할까요)/i; // v2.50: AskUserQuestion 답 검토 화면(❯ 1. Submit answers)·번호 없는 승인 화면도 노란불
// 코덱스 시작 시 업데이트 물음(대화형 3지선다) — idleCheck가 2(Skip)로 자동 응답한다
const CODEX_UPDATE_PROMPT_RE = /Update available[\s\S]*2\. Skip/;
// 입력 프롬프트: 클로드 ❯(~2.1.265) 또는 >(2.1.266부터) / 코덱스 ›(빈 입력창)·»(글이 든 입력창) — 헤드리스 화면의 아래쪽 줄에서만 찾는다
const PROMPT_RE = /(^|\n)\s*(❯|›|»|>)(\s|$)/;
// 구분선 · 상자 테두리로 끝나는 줄(2026-12-15 사고): 윈도우 가상 터미널은 창 너비를 꽉 채운 줄 뒤에 줄바꿈을 보내지 않아, 화면 버퍼에서 그 다음 줄이
// "이어진 줄"로 표시된다. 클로드코드는 입력 칸 위아래에 창 너비만 한 구분선을 그리므로, 잘린 줄을 붙여 읽으면 입력 칸 줄("> …")이 구분선 끝에 붙어
// 줄 머리에서 사라진다 → 대기 판정이 입력 칸을 못 찾아 끝까지 "작업 중"으로 읽고 첫 요청문을 보내지 않았다. 테두리 글자로 끝나는 줄은 잘린 낱말이 아니다.
// 검사 = npm run verify:send(scripts/check-first-prompt.mjs)
const FRAME_END_RE = /[─━═╌╍┄┅┈┉│┃╮╯┐┘┤]$/;
// 입력 칸의 안내 글(2026-12-16 맥미니 실측, 코덱스 0.167.0 — 사용자 신고 "확인 필요가 떴는데 선택해도 터미널로 안 넘어감"):
// 코덱스는 빈 입력 칸에 흐린 글씨로 안내 글("› Ask Codex to do anything")을 그린다. 화면 글자만 보면 입력 표시 뒤에 글이 있어 빈 입력 칸이 아니고,
// 답의 마지막 줄이 물음표로 끝나면 작업 시간 줄 · 안내 글 · 상태 줄을 번호 없는 선택지 세 개로 읽어 확인 카드를 띄웠다(물음이 없으니 무엇을 눌러도 반응이 없다).
// 선택 화면을 판정하려고 읽을 때는 안내 글을 지우고 입력 표시만 남긴다 = 빈 입력 칸. 조건을 좁게 둔다(inputHint): 입력 표시 뒤의 글이 **모두** 흐리고,
// 위아래 줄이 비었거나 테두리일 때만. 선택 목록은 줄이 붙어 있고 커서가 있는 줄이 흐리지 않아 걸리지 않는다. 검사 = npm run verify:approval
const HINT_ROW_RE = /^(\s*)(?:❯|›|»|>)\s+\S/;
const QUIET_ROW_RE = /^[\s─━═╌╍┄┅┈┉│┃╭╮╰╯┌┐└┘├┤▔▁]*$/;
function inputHint(buf, y, line) {
  const m = line.match(HINT_ROW_RE); if (!m) return false;
  const quiet = (r) => !r || QUIET_ROW_RE.test(r.translateToString(true));
  if (!quiet(y > 0 ? buf.getLine(y - 1) : null) || !quiet(buf.getLine(y + 1))) return false;
  const row = buf.getLine(y); let seen = 0;
  for (let x = m[1].length + 1; x < row.length; x++) {   // 입력 표시(한 칸) 다음 칸부터
    const cell = row.getCell(x); if (!cell || !cell.getChars().trim()) continue;
    if (!cell.isDim()) return false;
    seen++;
  }
  return seen > 0;
}

// 데몬 재시작 뒤 잃어버린 세션 자동 재개(2026-09-11 16:31 사고 — 데몬 PID 종료 = ConPTY 자식인 세션 전부 동반 종료):
//   저장 상태가 살아 있던 것(busy·idle·attention)인데 PID가 없으면 "예기치 않게 잃은 세션(lost)"으로 보고 시작 뒤 같은 카드에서 --resume 한다.
//   CLI가 스스로 끝난 세션(exited)·이미 dead 였던 카드·세션 id를 모르는 카드(첫 메시지 전)는 되살리지 않는다. 끄기: IRIS_FACE_AUTO_RESUME=0
//   끄는 길은 둘 = 설정 → 세션 기본값 「끊긴 세션 이어 열기」 스위치 또는 위 환경 변수(환경 변수가 먼저). 그 판정은 auto-resume.mjs 가 하고 데몬이 resumeLost({ enabled }) 로 넘긴다 — 아래 값은 enabled 를 넘기지 않았을 때만 쓰인다.
const AUTO_RESUME = process.env.IRIS_FACE_AUTO_RESUME !== '0';
const AUTO_RESUME_GAP_MS = Number(process.env.IRIS_FACE_AUTO_RESUME_GAP_MS ?? 2500); // 여러 대화가 한꺼번에 시작되지 않도록 둔 간격
const LIVE_STATUSES = new Set(['busy', 'idle', 'attention']);
export const RESUME_NOTE = '[IRIS-Face 자동 재개] IRIS-Face 데몬이 재시작되어 이 세션이 끊겼다가 같은 카드에서 자동으로 다시 열렸습니다. 파일은 그대로입니다. 직전에 하던 작업과 어디까지 끝났는지를 3줄 이내로 알리고 새 지시를 기다리세요(스스로 이어서 실행하지 마세요).';

// 터미널 연결 끊김(2026-12-03 현장 신고 — 윈도우 10 에서 코덱스 대화가 "좀 있다가" 「종료됨」이 되는데 프로그램은 살아 있었다):
//   node-pty 는 출력 통로가 닫히면 프로그램이 끝났는지와 상관없이 exit 를 내고, 그때 종료 코드는 비어 있다(undefined).
//   종료 코드 없는 exit 는 곧바로 "끝남"으로 적지 않는다 → 아주 잠깐(DROP_GRACE_MS) 뒤에 프로그램이 살아 있는지 본다:
//     이미 끝났으면    프로그램이 먼저 끝나고 종료 코드만 늦은 것 — 지금까지처럼 「종료됨」(종료 코드만 모름)
//     살아 있으면      터미널(호스트)이 먼저 끊긴 것 — 화면도 입력도 닿지 않는 프로그램이므로 그 PID 의 가계도만 끝내고 같은 카드에서 이어 연다(resume)
//                      끝내는 것은 프로세스 표로 "우리 것"(부모 = 이 데몬 + 카드가 PID 를 받기 전에 시작)임이 확인된 것뿐이고, 끝낼 때도 번호 + 시작 시각이 같은 프로세스만
//                      끝낸다(proctree killExact). 확인하지 못하면 아무것도 끝내지 않고 멈춘다 — 그 카드는 표시(dropHold)를 달고, 손 재개가 다시 확인 · 정리한 뒤에만 열린다.
//                      끝낸 뒤에는 항상 표를 다시 읽어 맞춰 본다(_endConfirmed · dropSweep): 아직 도는 것 · 표를 읽은 뒤 새로 뜬 것 · 가를 수 없는 것이 없을 때만 연다.
//   (2026-12-03 실험, 이 저장소의 node-pty 1.1.0: 내가 띄운 터미널의 호스트만 끝내면 — 기본 호스트(윈도우 11)는 프로그램도 함께 끝나 종료 코드 1 이 오고,
//    새 호스트는 종료 코드 없는 exit 가 먼저 온 뒤 프로그램이 1 ~ 3초 살아 있다. 그래서 "잠깐 뒤에도 살아 있음"을 끊김으로 본다 — 오래 기다리면 그 프로그램이
//    뒤늦게 끝난 것을 "스스로 끝남"으로 잘못 읽는다. 스스로 끝난 프로그램은 exit 가 올 때 이미 없다.)
//   스스로 이어 여는 것은 카드마다 DROP_RESUME_WINDOW_MS 안에 DROP_RESUME_MAX 번까지. 넘으면 멈추고 「여기서 재개」를 남긴다(되풀이 방지).
//   이어 열 때 요청을 다시 보내지 않는다(하던 일이 있었으면 화면이 한 줄 알린다 — 다시 시킬지는 사용자가 정한다).
//   「끊긴 세션 이어 열기」를 꺼 두었으면 이어 열지 않고 「종료됨」 + 이유만 남긴다. 검사 = npm run verify:ptydrop
const DROP_GRACE_MS = Number(process.env.IRIS_FACE_DROP_GRACE_MS ?? 300);
const DROP_KILL_WAIT_MS = Number(process.env.IRIS_FACE_DROP_KILL_WAIT_MS ?? 2500);
const DROP_KILL_ROUNDS = 3; // 끝내기 → 표 다시 읽기 → 그사이 새로 뜬 것 끝내기를 이만큼까지(그래도 남으면 열지 않고 멈춘다)
export const DROP_RESUME_MAX = 2;
export const DROP_RESUME_WINDOW_MS = 10 * 60 * 1000;
export const DROP_REASONS = {
  off: '터미널 연결이 끊겼습니다. 「여기서 재개」를 누르면 같은 대화를 이어 엽니다',
  limit: '터미널 연결이 잇달아 끊겨 자동으로 다시 열지 않았습니다. 「여기서 재개」로 이어 열 수 있습니다',
  'no-record': '터미널 연결이 끊겼습니다. 첫 요청이 전해지기 전이라 이어 열 대화가 없습니다 — 새 대화로 다시 시작해 주세요',
  stuck: '터미널 연결이 끊겼고 남은 프로그램이 아직 끝나지 않았습니다. 잠시 뒤 「여기서 재개」를 눌러 주세요',
  error: '터미널 연결이 끊겼습니다. 자동으로 다시 열지 못했습니다 — 「여기서 재개」를 눌러 주세요',
  unverified: '터미널 연결이 끊겼습니다. 남은 프로그램이 이 대화의 것인지 확인하지 못해 자동으로 다시 열지 않았습니다 — 「여기서 재개」를 누르면 다시 확인한 뒤 이어 엽니다',
  other: '터미널 연결이 끊겼습니다',
};
/** 이 표의 줄이 카드가 PID 를 받은 **바로 그 프로그램**인가(끊김 처리 전용 — 스스로 끝내는 일이라 가장 엄격하게). true | false | null(모름)
 *  카드가 PID 를 받은 시각(pidAt)에 그 번호는 우리 프로그램의 것이었다 → 그 번호로 pidAt 보다 먼저 시작한 프로세스는 그 프로그램 하나뿐이다.
 *  pidAt 보다 늦게 시작했으면 우리 프로그램이 끝난 뒤 번호를 이어받은 다른 프로그램이다(proctree 의 isOwnProcess 는 10초 여유를 두므로 여기에 쓰지 않는다). */
const START_SLACK_MS = 50; // 시계 반올림 폭 — 이 안은 "모름"이다(우리 것으로 치지 않는다)
export const sameProgram = (row, pidAt) => {
  if (!row?.start || !pidAt) return null;
  if (row.start <= pidAt) return true;                       // PID 를 받기 전에 시작 = 바로 그 프로그램
  return row.start > pidAt + START_SLACK_MS ? false : null;   // 한참 뒤 = 번호를 이어받은 다른 프로그램 · 바로 뒤 = 어느 쪽인지 모름
};
export const DROP_HOLD_MSG = '남아 있는 프로그램을 확인한 뒤에 열 수 있습니다. 「여기서 재개」를 다시 눌러 주세요';
const DROP_UNSURE_MSG = '남아 있는 프로그램이 이 대화의 것인지 확인하지 못했습니다. 잠시 뒤 다시 눌러 주세요';
const DROP_STUCK_MSG = '남아 있는 프로그램이 아직 끝나지 않았습니다. 잠시 뒤 다시 눌러 주세요';
/** 끊긴 카드의 프로그램 가운데 지금 끝낼 것을 표에서 고른다(순수 함수 — 끊김 처리와 손 재개 전 정리가 함께 쓴다).
 *  root = 'ours'    맨 위 프로그램이 살아 있고 우리 것(sameProgram · parent 를 주면 부모도 그것이어야 한다)
 *         'gone'    맨 위 프로그램은 이미 없다
 *         'other'   그 번호를 다른 프로그램이 쓰고 있다(그것과 그 밑은 고르지 않는다)
 *         'unknown' 확인하지 못했다(아무것도 고르지 않는다 — 부르는 쪽은 끝내지도 열지도 않는다)
 *  list = 끝낼 것: 맨 위와 그 자손 + held(지난번에 확인해 둔 것) 가운데 번호 · 시작 시각이 그대로인 것과 그 자손.
 *  맨 위를 표에서 한 번도 보지 못한 채(시작 시각을 모른다) 그 번호를 부모로 둔 것이 남아 있으면 'unknown' 이다 —
 *  우리 프로그램의 자식인지, 그 번호의 옛 주인이 낳은 남의 프로그램인지 시각만으로는 가를 수 없다(끝내지 않는다). */
export function dropTargets(table, { pid, pidAt, at = 0, parent = 0, held = [] } = {}) {
  const unknown = { root: 'unknown', list: [] };
  const out = new Map(); const addTree = (p) => { for (const d of descendants(table, p.pid)) if (!out.has(d.pid)) out.set(d.pid, d); };
  const n = Number(pid) || 0; let root = 'gone';
  const top = n ? table.get(n) : null;
  if (top) {
    const same = sameProgram(top, pidAt);
    if (same === false) root = 'other';
    else if (same !== true || (parent && top.ppid !== parent)) return unknown;
    else { root = 'ours'; addTree(top); }
  } else if (n && pidAlive(n)) return unknown; // 표에는 없는데 그 번호가 살아 있다 — 무엇인지 알 수 없다
  else if (n && pidAt && !(held || []).some((h) => Number(h?.pid) === n)) { // held 에 맨 위의 신원이 있으면 그 밑의 것은 dropSweep 이 가른다
    const mine = (p) => (held || []).some((h) => Number(h?.pid) === p.pid && h.start && h.start === p.start);
    for (const p of table.values()) if (p.ppid === n && p.pid !== n && p.start && p.start >= pidAt - 1000 && (!at || p.start <= at) && !mine(p)) return unknown;
  }
  for (const h of held || []) {
    const now = table.get(Number(h?.pid)); if (!now) { if (pidAlive(Number(h?.pid))) return unknown; continue; }
    if (!h.start || !now.start) return unknown;   // 시작 시각을 모르면 같은 프로그램인지 가를 수 없다
    if (now.start === h.start) addTree(now);       // 다르면 번호를 이어받은 다른 프로그램 — 건드리지 않는다
  }
  return { root, list: [...out.values()] };
}
/** 끝낸 뒤의 표로 다시 맞춰 본다(순수 함수). known = 지금까지 확인한 신원 [{pid, start, end}] — end = 끝낸 때 · 없음을 본 때(모르면 0).
 *  left   = 아직 돌고 있는 것(번호가 살아 있고 시작 시각이 같다 · 살아 있는데 표에 없다 · 시작 시각을 몰라 가를 수 없다 — 셋 다 "끝났다"고 보지 않는다)
 *  fresh  = 처음 표를 읽은 뒤에 그 가계에서 새로 뜬 것과 그 자손(끝낼 것): 아직 도는 것의 자손 /
 *           끝난 것(k)의 번호를 부모로 두고 k 가 살아 있던 동안(k.start ~ k.end) 시작한 것 — 그 번호는 그동안 k 의 것이었다
 *  unsure = 끝난 것의 번호를 부모로 둔 것이 있는데 k 가 언제 끝났는지 몰라 가를 수 없다(끝내지 않는다 — 부르는 쪽은 열지 않는다)
 *  k 보다 먼저 시작한 것(그 번호의 옛 주인이 낳은 것) · k 가 끝난 뒤에 시작한 것 · 그 번호를 이어받은 프로그램보다 늦게 시작한 것은 남의 것이다(고르지 않는다). */
export function dropSweep(table, known, alive = pidAlive) {
  const left = [], fresh = new Map(); let unsure = false;
  const has = (p) => known.some((k) => k.pid === p.pid && k.start === p.start);
  const add = (p) => { for (const d of descendants(table, p.pid)) if (!has(d) && !fresh.has(d.pid)) fresh.set(d.pid, d); };
  for (const k of known) {
    const row = table.get(k.pid);
    if (alive(k.pid)) {
      if (!row || !row.start || !k.start) { left.push(k); continue; }
      if (row.start === k.start) { left.push(k); add(row); continue; }
    }
    const heir = row && row.start && row.start !== k.start ? row : null; // 그 번호를 이어받은 다른 프로그램
    for (const p of table.values()) {
      if (p.ppid !== k.pid || p.pid === k.pid || !p.start || has(p) || fresh.has(p.pid)) continue;
      if (!k.start || p.start < k.start) continue;
      if (heir && p.start >= heir.start) continue;
      if (!k.end) unsure = true;
      else if (p.start <= k.end + 1) add(p);
    }
  }
  return { left, fresh: [...fresh.values()], unsure };
}
const heldOf = (list) => (list || []).map((p) => ({ pid: p.pid, start: p.start || 0, ...(p.end ? { end: p.end } : {}) }));
const secs = (ms) => Math.max(0, Math.round(ms / 1000));
/** 프로세스 목록 → "cmd.exe×1 node.exe×2" (기록용 — 이름으로 프로세스를 고르는 데 쓰지 않는다) */
const tally = (list) => { const m = new Map(); for (const p of list) { const n = p.name || '?'; m.set(n, (m.get(n) || 0) + 1); } return [...m].map(([n, c]) => `${n}×${c}`).join(' ') || '-'; };

const EARLY_EXIT_MS = 20000; // 이보다 빨리 끝난 CLI 는 시작 실패로 보고 화면에서 원인 줄을 고른다(v2.98)
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** 명부에 없는 에이전트의 카드에 보일 이유 글(죽은 카드 띠의 "원인:" 자리 · 재개를 눌렀을 때의 오류 글) */
const unsupportedReason = (agent) => `이 판에서 열 수 없는 에이전트의 세션입니다(${typeof agent === 'string' ? agent.slice(0, 40) : '알 수 없는 값'})`;

// 데몬이 클로드코드 세션 안에서 시작됐을 때 물려받는 "자식 세션" 표식을 걷어낸다(남으면 새 세션이 기록파일을 저장하지 않음).
export function childEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (k === 'CLAUDE_CONFIG_DIR') continue;
    if (/^CLAUDE_CODE_/.test(k) || k === 'CLAUDECODE' || k === 'CLAUDE_PID' || k === 'CLAUDE_EFFORT') delete env[k];
  }
  const out = subscriptionEnv(applyReceiptEnv(env));
  // 맥: 독에서 띄운 앱은 PATH 가 기본값뿐이고 언어 설정이 없다 — 에이전트가 프로그램을 찾고 한글을 제대로 쓰도록 채운다(윈도우는 그대로)
  return process.platform === 'win32' ? out : fillEnv(out);
}

// 설치기 영수증(package-receipt.json, installer Task 16)이 있으면 그 값으로 env를 보강한다 — 이 PC(영수증 없음)는 무접촉·현행 그대로.
// receipt 인자는 시험용 주입 지점(check-first-session.mjs가 실제 파일을 건드리지 않고 가짜 영수증을 넣을 수 있게).
/** "화살표(들) + Enter" 한 덩어리를 [화살표, Enter] 로 가른다(아니면 null). CLI 입력기가 한 청크를 한 키로 읽어 Enter 를 버리는 것을 막는다(2026-09-19). */
export function splitArrowEnter(data) {
  const m = /^((?:\x1b\[[ABCD])+|[0-9a-z])(\r)$/i.exec(String(data ?? ''));
  return m ? [m[1], m[2]] : null;
}

// 확인 카드의 키 고치기(코덱스: 한 글자 키 뒤에 Enter)는 코덱스 어댑터의 promptKeys 로 옮겼다 — 여기서 가져다 쓰던 이름은 그대로 내보낸다
export { promptKeys as codexKeys } from './agents/codex.mjs';

export function applyReceiptEnv(env, receipt = readReceipt()) {
  const r = receipt?.env;
  if (!r) return env;
  if (r.CLAUDE_CONFIG_DIR && !env.CLAUDE_CONFIG_DIR) env.CLAUDE_CONFIG_DIR = r.CLAUDE_CONFIG_DIR;
  if (r.CODEX_HOME && !env.CODEX_HOME) env.CODEX_HOME = r.CODEX_HOME;
  const root = soulRoot();
  const shims = path.join(root, '_agent', 'shared', 'shims');
  const nodeDir = toolPath('node');
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  const cur = env[key] || '';
  const already = new Set(cur.split(path.delimiter).map((s) => s.trim().toLowerCase()).filter(Boolean));
  // shims → node → git → python 순으로 PATH 맨 앞에(2026-09-14 실기: 다른 PC 의 시스템 Git 2.51 이 먼저 잡혀 v7 기반 검사기가 WinGet 업그레이드를 시도하다 멈췄다.
  // 동봉본이 정본(가이드 8-1)이므로 세션·마무리 파이프라인 모두 동봉 Git·Node·Python 을 먼저 본다).
  // 맥의 동봉 도구는 실행 파일이 각 도구의 bin 폴더에 있다(윈도우는 지금까지와 같은 자리)
  const dirs = process.platform === 'win32'
    ? [shims, nodeDir, toolPath('git', 'cmd'), toolPath('python')]
    : [shims, path.join(nodeDir, 'bin'), toolPath('git', 'bin'), toolPath('python', 'bin')];
  const add = dirs.filter((p) => !already.has(p.toLowerCase()));
  if (add.length) env[key] = [...add, cur].filter(Boolean).join(path.delimiter);
  return env;
}

export class SessionManager {
  constructor(stateDir, hooks = {}) {
    this.stateDir = stateDir;
    this.file = path.join(stateDir, 'sessions.json');
    this.hooks = hooks; // onOutput(id,data) onStatus(id,status) onActivity(id,text) onList()
    this.codexHome = hooks.codexHome ?? CODEX_HOME;
    this.sessions = new Map(); this.live = new Map(); this.seq = 0;
    this.dropWork = new Map(); // id → 끊김 처리(ptyDropped)의 약속. 검사가 끝나기를 기다릴 때 쓴다
    this.dropRelease = new Map(); // id → 손 재개 전 정리(releaseDropHold)의 약속. 겹친 요청을 하나로 합친다
    this.dropLog = new Map();  // id → 스스로 이어 연 시각들(되풀이 막기 — 메모리에만)
    this.load();
  }
  load() {
    fs.mkdirSync(this.stateDir, { recursive: true });
    if (!fs.existsSync(this.file)) return;
    let arr = []; try { arr = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { arr = []; }
    for (const r of arr) {
      const alive = pidAlive(r.pid);
      // 명부에 없는 에이전트의 카드(더 새 판이 만든 것 · 손상된 값): 다른 에이전트로 바꿔 열지 않는다 — 카드는 그대로 두고 이유만 보인다(자동 재개 제외, 걸음 5)
      // 표식(unsupported)은 열 수 없는 카드에만 단다. 이 판이 다시 열 수 있게 된 카드(판을 올린 뒤)는 표식과 그때 적은 이유를 지운다.
      //   그 카드에 원래 있던 종료 이유는 따로 보관해 두었다가(exitReasonSaved) 표식을 뗄 때 되돌린다 — 안내 글이 원래 이유를 지우지 않게.
      const wasUnsupported = r.unsupported === true;
      if (!adapterOrDefault(r.agent)) { if (!wasUnsupported) r.exitReasonSaved = r.exitReason ?? null; r.unsupported = true; r.exitReason = unsupportedReason(r.agent); }
      else { if (wasUnsupported) r.exitReason = r.exitReasonSaved ?? null; delete r.unsupported; delete r.exitReasonSaved; }
      r.lost = !alive && LIVE_STATUSES.has(r.status) && !!r.sessionId && !r.unsupported; // 살아 있다고 저장돼 있었는데 PID가 없다 = 데몬과 함께 죽은 세션
      r.status = alive ? 'orphan' : 'dead'; r.titlePending = false; r.prompt = null; // 확인 카드는 살아 있는 화면에서만 뜬다
      this.sessions.set(r.id, r); this.seq = Math.max(this.seq, Number(r.id.replace(/\D/g, '')) || 0);
    }
  }
  /** 잃은 세션(lost) 목록 */
  lost() { return this.list().filter(r => r.lost && r.status === 'dead'); }
  /** 시작 직후: 잃은 세션을 하나씩 간격을 두고 자동 재개한다. 돌려주는 값 = 재개 대상 id 목록(비동기로 진행). */
  resumeLost({ gapMs = AUTO_RESUME_GAP_MS, note = RESUME_NOTE, enabled = AUTO_RESUME, filter = null } = {}) {
    // 자동 재개 대상 중 선택한 카드만 재개한다.
    // 잠긴 에이전트의 카드(2026-11-27 안티그래비티 화면 잠금 — 어댑터의 locked())는 처음부터 뺀다: 재개를 시도하지 않고 실패 기록도 남기지 않는다.
    // 카드와 기록은 그대로 둔다(잠금이 풀린 뒤 「여기서 재개」로 잇는다). 클로드 · 코덱스 어댑터에는 locked 가 없어 지금까지와 같다.
    const ids = this.lost().filter(r => !filter || filter(r)).filter(r => !adapterOrDefault(r.agent)?.locked?.()).map(r => r.id);
    if (!enabled) return []; // 꺼 두었으면 아무것도 열지 않는다 — 잃은 카드는 손으로 재개할 수 있게 그대로 남는다
    if (!ids.length) return [];
    ids.forEach((id, i) => setTimeout(() => {
      const rec = this.sessions.get(id); if (!rec || rec.status !== 'dead') return; // 그 사이 사용자가 지웠거나 손으로 재개함
      if(this.hooks.official) {
        this.hooks.official.sessions.prepare(rec.agent,rec).then(()=>{
          if(this.get(id)===rec && rec.status==='dead')this.resume(id,{prompt:note});
        }).catch(()=>this.hooks.onLog?.(id+' auto-resume waiting for manual confirmation'));
        return;
      }
      try { this.resume(id, { prompt: note }); this.hooks.onLog?.(`${id} auto-resume ok pid=${rec.pid} [${rec.cmdline}]`); }
      catch (e) { this.hooks.onLog?.(`${id} auto-resume failed: ${e?.message || e}`); }
    }, i * gapMs));
    return ids;
  }
  /** 죽은 카드 그 자리에서 재개(--resume / codex resume). 살아 있는 세션에는 쓰지 않는다(그건 switchTo). */
  resume(id, { prompt = '' } = {}) {
    const rec = this.sessions.get(id); if (!rec) throw new Error(`no session: ${id}`);
    if (this.live.has(id)) throw new Error('session is live; nothing to resume');
    const out = this.switchTo(id, { prompt });
    rec.lost = false; rec.resumedAt = new Date().toISOString(); this.save();
    return out;
  }
  save() { const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify([...this.sessions.values()], null, 2), 'utf8'); fs.renameSync(tmp, this.file); }
  list() { return [...this.sessions.values()]; }
  get(id) { return this.sessions.get(id); }
  buffer(id) { return this.live.get(id)?.buffer || ''; }

  /** 새 세션: 폴더 + 에이전트·모델·사고깊이(사용자가 고른 그대로) + 첫 요청문(선택) */
  create({ cwd, agent, model, expectModel, effort, readOnly, permission, approval, sandbox, prompt, cols = 120, rows = 36 }) {
    if (!cwd || !fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error(`folder not found: ${cwd}`);
    const sel = normalize({ agent, model, effort, readOnly, permission, approval, sandbox });
    assertExpected(sel, expectModel, effort);
    const cmd = buildCommand(sel, cwd);
    const id = `s${++this.seq}`;
    const proc = this.spawn(cmd, cwd, cols, rows, id);
    const rec = {
      id, cwd, ...sel, cmdline: cmd.cmdline,
      startedAt: new Date().toISOString(), pid: proc.pid, pidAt: Date.now(), // pidAt(v2.97) = 이 PID 를 받은 시각 — 이전 실행이 남긴 카드의 PID 가 재사용됐는지 가르는 근거
      sessionId: cmd.sessionId || null, recordPath: cmd.recordPath || null, resumeCmd: cmd.resumeCmd || '',
      status: 'busy', exitCode: null, lastOutputAt: Date.now(),
      // 작업목록 이름: 헤드리스 Haiku가 첫 요청문에서 짧은 명사형 제목을 만든다(source=gen, 10~25초). 그 전까지는 빈 이름(화면은 폴더 이름을 보인다).
      // 클로드가 기록에 ai-title을 적으면 그것으로 바뀐다(source=ai, CLI의 재개 목록과 같은 이름). 생성 실패 시에만 첫 요청문 한 줄(source=first).
      title: '', titleSource: '', titlePending: true,
    };
    this.sessions.set(id, rec);
    this.nameSession(id, prompt);
    // Face 안내문을 첫 요청 앞에 붙인다(새 세션에만; 이어가기는 맥락에 이미 있음)
    this.wire(id, rec, proc, cols, rows, withFaceNote(prompt, this.hooks.noteExtra?.() || ''));
    strictAdapter(sel.agent).watchRecord(this, id, rec); // 기록 파일 찾기(에이전트마다 다르다 — agents/<id>.mjs)
    this.save(); this.hooks.onList?.();
    return rec;
  }
  spawn(cmd, cwd, cols, rows, id = null) {
    // 띄우기 직전에 그 에이전트의 일(폴더 신뢰 선답 · 열쇠)을 한다 — 이 명령을 만든 어댑터로(agents.mjs buildCommand 가 짝지어 둔다).
    // buildCommand 가 만들지 않은 명령은 띄우지 않는다(명령 글자로 에이전트를 짐작하지 않는다 — 걸음 5).
    const ad = adapterOfCommand(cmd);
    if (!ad) throw new Error('spawn: buildCommand 가 만든 명령이 아닙니다(어느 에이전트의 명령인지 알 수 없음)');
    const manual = this.hooks.official;
    if (manual) manual.gate.ticket(ad.id);
    const env = manual?.forAccount ? manual.forAccount(ad.id,childEnv()) : childEnv();
    if (ad.id === 'codex') cmd={...cmd,args:[...cmd.args.slice(0,2),...CODEX_OPTIONS,...cmd.args.slice(2)]};
    // 세션용 플래너 명령(daemon/planner-cli.mjs): 그 세션만의 열쇠와 명령 폴더를 환경 변수로 준다(플래너가 꺼져 있으면 아무것도 더하지 않음)
    try { this.hooks.sessionEnv?.(env, { id, cwd }); } catch (e) { this.hooks.onLog?.(`[planner] session env skipped: ${e?.code || e?.name || 'error'}`); }
    // 폴더 신뢰 물음 선답(daemon/trust.mjs, 2026-09-19): CLI 가 이 폴더를 처음 볼 때 묻는 "Do you trust…" 를 미리 "예"로 적어 둔다.
    const t = ad.preTrust(cwd, env);
    if (t.result !== 'unchanged') this.hooks.onLog?.(`[trust] ${ad.id} ${cwd} → ${t.result}`);
    cmd=sessionProgram(cmd,ad.id,env);
    return this.openPty(cmd, ad.id, { cols, rows, cwd, env }, id);
  }
  /** 가상 터미널 열기. 호스트는 daemon/pty-host.mjs 가 고른다(윈도우 10 + 코덱스만 node-pty 에 든 새 호스트, 그 밖은 지금까지와 같은 기본 호스트).
   *  새 호스트로 열지 못하면 같은 자리에서 기본 호스트로 연다 — 호스트 때문에 대화가 안 열리는 일은 없어야 한다. */
  openPty(cmd, agent, { cols, rows, cwd, env }, id = null) {
    const opts = { name: 'xterm-256color', cols, rows, cwd, env, useConpty: true };
    let pick; try { pick = (this.hooks.ptyHost ?? ptyHostFor)({ agent }); } catch { pick = null; }
    if (pick?.host === 'bundled') {
      try {
        const proc = this.ptySpawn(cmd.file, cmd.args, { ...opts, useConptyDll: true });
        proc.irisHost = 'bundled';
        this.hooks.onLog?.(`[pty] ${id || '-'} ${agent} host=bundled (${pick.why}, win ${pick.build})`);
        return proc;
      } catch (e) { this.hooks.onLog?.(`[pty] ${id || '-'} ${agent} bundled host failed → system host: ${String(e?.message || e).slice(0, 160)}`); }
    }
    return this.ptySpawn(cmd.file, cmd.args, opts);
  }
  ptySpawn(file, args, opts) { return pty.spawn(file, args, opts); } // 검사(scripts/check-ptydrop.mjs)가 바꿔 끼우는 자리
  procTable() { return readTable(); }                                // 〃 (끊김 처리가 읽는 프로세스 표)

  /**
   * 모델·에이전트 바꾸기 요청을 받기 전에 본다(요청 처리의 맨 앞 — 아무 일도 하기 전에 거절하려고):
   *   그 카드가 이 판에서 열 수 있는 것이어야 하고, 요청의 에이전트 값은 비었거나(= 지금 에이전트 그대로) 명부에 있는 것이어야 한다.
   * @returns {boolean} 다른 에이전트로 바꾸는 요청인가(true = replaceAgent · false = switchTo)
   */
  checkSwitch(id, agent) {
    const rec = this.sessions.get(id); if (!rec) throw new Error(`no session: ${id}`);
    if (!adapterOrDefault(rec.agent)) throw new Error(unsupportedReason(rec.agent));
    if (!isMissingAgent(agent) && !hasAgent(agent)) throw unknownAgentError(agent);
    return !isMissingAgent(agent) && agent !== adapterOrDefault(rec.agent).id; // 에이전트 칸이 없는 옛 카드 = 기본 에이전트의 카드
  }

  /** 모델·사고깊이 바꾸기 = 재개 재시작: 현 PID 종료 → 같은 카드로 --resume / codex resume. 에이전트는 못 바꾼다. */
  switchTo(id, { model, expectModel, effort, readOnly, permission, approval, sandbox, prompt } = {}) {
    const rec = this.sessions.get(id); if (!rec) throw new Error(`no session: ${id}`);
    if (!adapterOrDefault(rec.agent)) throw new Error(unsupportedReason(rec.agent)); // 다른 에이전트로 바꿔 열지 않는다(카드는 그대로 둔다)
    if (!rec.sessionId) throw new Error('세션 id를 아직 모릅니다(첫 메시지 뒤에 바꿀 수 있습니다)');
    // 모델을 따로 고르지 않은 재개(자동 재개·↻)는 이 세션이 실제로 쓰던 모델을 이어 간다(v2.102)
    const base = normalize({ agent: rec.agent, model: model ?? modelForResume(rec), effort: effort ?? rec.effort, readOnly: readOnly ?? rec.readOnly, permission: permission ?? rec.permission, approval: approval ?? rec.approval, sandbox: sandbox ?? rec.sandbox });
    const sel = model == null ? keepResumeModel(base, rec) : base; // 쓰던 정확한 모델이 목록에서 사라져도 재개는 그 모델 그대로(2차 검토 3번)
    assertExpected(sel, expectModel, effort ?? rec.effort);
    // 이 대화가 이미 다른 계정용 사본으로 이어졌으면(계정을 바꾼 뒤 클로드코드가 새 번호의 기록을 만든 카드) 그 사본으로 다시 연다 — 옛 번호로 열면 계정을 바꾼 뒤의 대화가 빠진다(2026-12-14)
    if (!this.live.has(id)) { try { strictAdapter(sel.agent)?.adoptAccountCopy?.(this, id, rec); } catch (e) { this.hooks.onLog?.(`${id} account copy lookup failed: ${e?.message || e}`); } }
    const cmd = buildCommand(sel, rec.cwd, { resumeId: rec.sessionId });
    strictAdapter(sel.agent)?.readyCheck?.(rec.cwd); // 띄울 준비가 안 되면 지금 프로세스를 끄기 **전에** 멈춘다(안티그래비티만 가짐 — 2026-11-23 코덱스 재검토)
    if (rec.dropHold) throw new Error(DROP_HOLD_MSG); // 끊김 처리가 프로그램을 남긴 채 멈춘 카드: releaseDropHold(비동기)가 확인 · 정리를 끝낸 뒤에만 연다(그 밖의 카드는 아무 일 없음)
    this.hooks.official?.gate.ticket(sel.agent);
    this.hooks.official?.forAccount?.(sel.agent); // 이전 대화를 닫기 전에 기록 폴더를 확인한다.
    const st = this.live.get(id); clearTimeout(st?.timer);
    const cols = st?.pty.cols || 120, rows = st?.pty.rows || 36;
    if (pidAlive(rec.pid) && (!this.hooks.official || st?.pty.pid===rec.pid)) killPidTree(rec.pid);
    this.live.delete(id);
    const proc = this.spawn(cmd, rec.cwd, cols, rows, id);
    Object.assign(rec, sel, { cmdline: cmd.cmdline, pid: proc.pid, pidAt: Date.now(),status: 'busy', exitCode: null, exitReason: null, switchedAt: new Date().toISOString(), resumeCmd: cmd.resumeCmd || rec.resumeCmd });
    this.wire(id, rec, proc, cols, rows, (prompt || '').trim());
    strictAdapter(sel.agent)?.watchAccountCopy?.(this, id, rec); // 이어 연 뒤 클로드코드가 다른 계정용 사본(새 번호의 기록)을 만들면 그 기록을 따라간다 — 대화 화면이 옛 기록에 멈추지 않게
    this.save(); this.hooks.onList?.();
    return rec;
  }

  /** 에이전트 바꾸기(Claude↔Codex): 같은 카드에서 다른 CLI를 새로 띄우고, 이전 대화를 첫 요청으로 넘겨 맥락을 잇는다 */
  replaceAgent(id, { agent, model, expectModel, effort, readOnly, permission, approval, sandbox, prompt } = {}) {
    const rec = this.sessions.get(id); if (!rec) throw new Error(`no session: ${id}`);
    if (!adapterOrDefault(rec.agent)) throw new Error(unsupportedReason(rec.agent)); // 열 수 없는 카드는 그대로 둔다(새 세션은 새 카드로)
    const sel = normalize({ agent, model, effort, readOnly, permission, approval, sandbox });
    assertExpected(sel, expectModel, effort);
    const cmd = buildCommand(sel, rec.cwd);
    strictAdapter(sel.agent)?.readyCheck?.(rec.cwd); // 띄울 준비가 안 되면 지금 프로세스를 끄기 **전에** 멈춘다(안티그래비티만 가짐)
    if (rec.dropHold) throw new Error(DROP_HOLD_MSG); // 끊김 처리가 프로그램을 남긴 채 멈춘 카드(switchTo 와 같다)
    const st = this.live.get(id); clearTimeout(st?.timer);
    const cols = st?.pty.cols || 120, rows = st?.pty.rows || 36;
    if (pidAlive(rec.pid)) killPidTree(rec.pid);
    this.live.delete(id);
    const proc = this.spawn(cmd, rec.cwd, cols, rows, id);
    if (rec.title && rec.titleSource !== 'user') rec.titleSource = 'fixed'; // 이어받기 요청문("이전 대화…")으로 이름이 바뀌지 않게 고정(사용자가 지은 이름은 그대로)
    if (rec.autoTitle) rec.autoTitle.source = 'fixed';                       // 사용자 이름을 지워 되돌릴 때도 이어받기 요청문 이름이 끼어들지 않게
    rec.previous = [...(rec.previous || []), { agent: rec.agent, model: rec.model, effort: rec.effort, sessionId: rec.sessionId, recordPath: rec.recordPath, resumeCmd: rec.resumeCmd, until: new Date().toISOString() }];
    Object.assign(rec, sel, { cmdline: cmd.cmdline, pid: proc.pid, pidAt: Date.now(),status: 'busy', exitCode: null, exitReason: null, switchedAt: new Date().toISOString(), sessionId: cmd.sessionId || null, recordPath: cmd.recordPath || null, resumeCmd: cmd.resumeCmd || '' });
    delete rec.officialProvider; delete rec.originalConversation;
    // 다른 에이전트로 새로 띄우는 것이므로 안내문을 이어받기 요청 앞에 붙인다
    this.wire(id, rec, proc, cols, rows, withFaceNote(prompt, this.hooks.noteExtra?.() || ''));
    strictAdapter(sel.agent).watchRecord(this, id, rec); // 기록 파일 찾기(에이전트마다 다르다 — agents/<id>.mjs)
    this.save(); this.hooks.onList?.();
    return rec;
  }

  wire(id, rec, proc, cols, rows, firstPrompt, { preReason = null } = {}) {
    const screen = new HeadlessTerminal({ cols, rows, allowProposedApi: true, scrollback: 0 });
    // procAt(v2.80) = 이 CLI 프로세스가 뜬 시각 — 그 전에 시작한 배경 작업은 이전 프로세스와 함께 죽었다(server.mjs bgFor)
    const state = { pty: proc, screen, buffer: '', timer: null, pendingPrompt: firstPrompt || '', promptSent: false, activity: '', procAt: Date.now(), host: proc.irisHost === 'bundled' ? 'bundled' : 'system' };
    if (this.hooks.official) {
      state.gateTicket = this.hooks.official.gate.ticket(rec.agent);
      if(rec.agent==='codex')rec.officialProvider=true;
    }
    this.live.set(id, state);
    // 새 호스트(bundled)는 프로그램의 질문(장치 확인 ESC[c 등)을 터미널에 넘긴다 — 데몬의 머리 없는 화면이 한 번 답한다(답이 없으면 코덱스 첫 화면이 3초 늦는다).
    // 기본 호스트는 스스로 답하고 질문을 넘기지 않으므로 이 길을 달지 않는다(지금까지와 한 글자도 다르지 않게).
    if (state.host === 'bundled') { try { screen.onData((d) => { if (this.live.get(id) === state && !state.dropping) { try { proc.write(d); } catch {} } }); } catch {} }
    proc.onData((data) => {
      state.buffer += data; if (state.buffer.length > BUFFER_MAX) state.buffer = state.buffer.slice(-BUFFER_MAX);
      state.screen.write(data);
      rec.lastOutputAt = Date.now();
      if (!state.timer) state.timer = setTimeout(() => this.idleCheck(id), 700); // 스로틀
      this.hooks.onOutput?.(id, data);
    });
    proc.onExit(({ exitCode } = {}) => {
      if (this.live.get(id) !== state || state.dropping) return;
      // 종료 코드가 없는 exit = 출력 통로가 먼저 닫힌 것. 프로그램이 살아 있을 수 있으므로 곧바로 끝남으로 적지 않는다(맨 위 「터미널 연결 끊김」).
      if (exitCode === undefined || exitCode === null) { this.ptyDropped(id, rec, state, { preReason }); return; }
      this.finishExit(id, rec, state, exitCode, { preReason });
    });
  }
  /** CLI 가 끝남 → 카드를 「종료됨」으로. reason 을 주면 그 글을 이유로 적는다(끊김 처리). */
  finishExit(id, rec, state, exitCode, { preReason = null, reason = null } = {}) {
    clearTimeout(state.timer); rec.exitCode = exitCode;
    // 실제 원인(v2.98): 곧바로(20초 안) 끝났거나 0 이 아닌 코드로 끝나면 화면 마지막 줄에서 원인 한두 줄을 골라 카드에 남긴다.
    // "프로세스가 없습니다" 만 보이면 사용자는 재개만 되풀이한다(2026-11-04 신고).
    if (reason) { rec.exitReason = reason; this.hooks.onLog?.(`${id} exit reason: ${reason}`); }
    else if (exitCode !== 0 || Date.now() - state.procAt < EARLY_EXIT_MS) {
      let lines = [];
      try { const buf = state.screen.buffer.active; for (let y = 0; y < state.screen.rows; y++) lines.push(buf.getLine(y)?.translateToString(true) ?? ''); } catch { /* 화면 없음 */ }
      const seen = exitReasonFrom(lines);
      rec.exitReason = [preReason, seen].filter(Boolean).join(' / ') || null;
      if (rec.exitReason) this.hooks.onLog?.(`${id} exit ${exitCode} reason: ${rec.exitReason}`);
    }
    this.setStatus(id, 'exited');
    if (this.live.get(id) === state) this.live.delete(id); // 이 화면의 것만 지운다(다른 터미널이 이미 붙어 있으면 그것은 건드리지 않는다)
    this.save();
  }

  /** 종료 코드 없이 온 exit 의 처리(맨 위 「터미널 연결 끊김」). 돌려주는 약속은 처리가 끝나면 풀린다(던지지 않는다). */
  ptyDropped(id, rec, state, { preReason = null } = {}) {
    const work = this._dropFlow(id, rec, state, preReason)
      .catch((e) => {
        this.hooks.onLog?.(`${id} pty drop: handling failed — ${String(e?.message || e).slice(0, 200)}`);
        // 끊긴 그 화면이 아직 이 카드의 것일 때만 「종료됨」으로 마무리한다 — 이미 새 터미널로 이어 열렸으면(또는 닫혔으면) 건드리지 않는다
        try { if (this.sessions.get(id) === rec && this.live.get(id) === state) this.finishExit(id, rec, state, null, { reason: DROP_REASONS.error }); } catch {}
      })
      .finally(() => { if (this.dropWork.get(id) === work) this.dropWork.delete(id); });
    this.dropWork.set(id, work);
    return work;
  }
  async _dropFlow(id, rec, state, preReason) {
    this.hooks.official?.assertLive(rec,state);
    const log = (m) => this.hooks.onLog?.(`${id} ${m}`);
    const pid = rec.pid, at = Date.now();
    clearTimeout(state.timer); state.timer = null; state.dropping = true; // 이 뒤로 이 화면에 입력 · 크기 바꾸기를 보내지 않는다
    const wasBusy = rec.status === 'busy' && !!state.worked;                // 요청을 받아 일하던 중이었나(화면의 알림 글이 달라진다)
    // 그사이 사용자가 닫았거나(✕) 전부 종료 · 손 재개가 지나갔으면 손을 뗀다
    const mine = () => this.sessions.get(id) === rec && this.live.get(id) === state && rec.pid === pid;
    // 기록(이 PC 의 daemon.log 에만 — 대화 내용은 싣지 않는다): 어떤 대화가 · 어느 호스트에서 · 얼마 만에 끊겼는가
    log(`pty drop: exit without code · agent=${rec.agent} host=${state.host} win=${winBuild()} pid=${pid} alive=${pidAlive(pid)} age=${secs(at - state.procAt)}s quiet=${secs(at - (rec.lastOutputAt || at))}s status=${rec.status}${state.worked ? ' worked' : ''}${state.promptSent ? '' : ' before-first-send'}`);
    // ① 프로그램이 먼저 끝나고 종료 코드만 늦은 경우: 이때는 PID 가 이미 없다(아주 잠깐만 다시 본다)
    while (pidAlive(pid) && Date.now() - at < DROP_GRACE_MS) { await sleep(50); if (!mine()) return; }
    if (!pidAlive(pid)) { log('pty drop: program has ended (exit code unknown)'); this.finishExit(id, rec, state, null, { preReason }); return; }
    // ② 프로그램은 살아 있다 = 터미널 연결이 먼저 끊겼다. 우리가 띄운 그 프로그램인지 확인한 뒤(PID 재사용) 그 가계도만 끝낸다
    const tell = (info) => { try { this.hooks.onDrop?.(id, info); } catch { /* 알림 실패가 카드 상태를 흔들지 않게 */ } };
    // 프로그램을 남긴 채 멈추는 두 경우(확인 못 함 · 안 끝남)는 카드에 표시해 둔다 — 손 재개가 그것을 확인 · 정리한 뒤에만 열게(releaseDropHold)
    //   표시 = { at: 끊김을 안 때, list: 끝내지 못한 것의 번호 + 시작 시각 } — 맨 위 프로그램이 그사이 끝나도 남은 자식을 잊지 않는다.
    const stop = (why, left = []) => { if (why === 'unverified' || why === 'stuck') rec.dropHold = { at, list: heldOf(left) }; this.finishExit(id, rec, state, null, { reason: DROP_REASONS[why] || DROP_REASONS.other }); tell({ resumed: false, why, busy: wasBusy }); };
    // 스스로 끝내는 일이므로 "우리 것"이라는 확인이 **될 때만** 끝낸다(확인하지 못하면 아무것도 끝내지 않고 멈춘다 — 사람이 「여기서 재개」를 누르는 길은 그대로).
    let table = await this.procTable(); if (!mine()) return;
    if (!table) { await sleep(400); if (!mine()) return; table = await this.procTable(); if (!mine()) return; } // 한 번 더 읽어 본다
    if (!table) { log('pty drop: process table unreadable — nothing killed, not resumed'); stop('unverified'); return; }
    // 우리 것 = 이 데몬이 띄웠고(부모 = 데몬), 카드가 PID 를 받기 전에 시작한 프로그램(dropTargets · sameProgram).
    // 끝낼 것 = 그 프로그램과 그 자손. 표를 읽는 사이 맨 위 프로그램이 스스로 끝났고 그 번호를 부모로 둔 것이 남아 있으면 "확인 못 함"이다(시작 시각을 본 적이 없어 가를 수 없다).
    const pick = dropTargets(table, { pid, pidAt: rec.pidAt, at, parent: process.pid });
    if (pick.root === 'other') {
      log(`pty drop: pid ${pid} now belongs to another program — not killed`);
      rec.pid = null; this.finishExit(id, rec, state, null, { preReason }); return;
    }
    // 시작 시각을 모름 · 부모가 이 데몬이 아님 · 표에는 없는데 번호가 살아 있음 — 끝내지도 이어 열지도 않는다(같은 대화를 두 프로그램이 쓰지 않게)
    if (pick.root === 'unknown') { log(`pty drop: cannot confirm that pid ${pid} is this card's program — nothing killed, not resumed`); stop('unverified'); return; }
    const list = pick.list;
    const kids = [...table.values()].filter((p) => p.ppid === process.pid); // 데몬 바로 아래(터미널 호스트가 여기 산다) — 기록만
    log(`pty drop: confirmed — terminal went away first · left to end=${list.length} [${tally(list)}] daemon-children=[${tally(kids)}]`);
    // 끝내기 = 번호 + 시작 시각이 표와 같은 프로세스만(killExact — 표를 읽은 뒤 번호를 이어받은 남의 프로그램은 끝내지 않는다).
    // 끝낸 뒤에는 **항상** 표를 다시 읽어 맞춰 본다(_endConfirmed): 아직 도는 것 · 그사이 새로 뜬 것 · 가를 수 없는 것이 하나라도 있으면 열지 않는다.
    const end = await this._endConfirmed(list, { table });
    if (!mine()) return;
    if (!end.clean) { log(`pty drop: not all ended after the kill (still running or new=${end.left.length}${end.unsure ? ', unconfirmed children' : ''}) — not resumed`); stop('stuck', end.known); return; }
    // ③ 같은 카드에서 이어 열기(요청은 다시 보내지 않는다)
    const why = this.dropBlock(id, rec);
    if (why) { log(`pty drop: not resumed (${why})`); stop(why); return; }
    // resume() 는 살아 있는 카드를 거절하므로 그 속의 switchTo 를 바로 부른다(화면 크기를 이 카드의 것 그대로 물려준다 · 끝낸 PID 는 다시 건드리지 않는다)
    // 끝난 것을 확인한 PID 는 카드에서 지운다 — switchTo 가 그 번호를 다시 끝내려 하지 않게(그사이 다른 프로그램이 번호를 이어받았을 수 있다)
    rec.pid = null;
    try {
      // 복구 중 계정이 바뀌었거나 이용이 중단되면 전송하거나 새 계정을 고르지 않는다.
      if (this.hooks.official) {
        await this.hooks.official.gate.verify(rec.agent);
        if (this.sessions.get(id)!==rec || this.live.get(id)!==state || rec.pid!==null) return;
        this.hooks.official.assertLive(rec,state);
      }
      this.switchTo(id, { prompt: '' });
    }
    catch (e) {
      // 새 터미널이 이미 이 카드에 붙은 뒤의 실패(목록 저장 실패 등)면 그 대화는 살아 있다 — 「종료됨」으로 적지 않고 이어 간다.
      const now = this.live.get(id);
      if (!now || now === state) { log(`pty drop: resume failed — ${String(e?.message || e).slice(0, 200)}`); stop('error'); return; }
      log(`pty drop: resumed, but a step after the new terminal started failed — ${String(e?.message || e).slice(0, 200)}`);
      try { this.hooks.onList?.(); } catch { /* 목록 방송 실패 */ }
    }
    rec.lost = false; rec.resumedAt = new Date().toISOString(); rec.droppedAt = rec.resumedAt;
    try { this.save(); } catch (e) { log(`pty drop: could not save the session list — ${String(e?.message || e).slice(0, 160)}`); }
    const times = [...(this.dropLog.get(id) || []), Date.now()]; this.dropLog.set(id, times);
    log(`pty drop: resumed in the same card pid=${rec.pid} (${times.length}/${DROP_RESUME_MAX} within ${DROP_RESUME_WINDOW_MS / 60000} min)`);
    tell({ resumed: true, busy: wasBusy });
  }
  /** 끊김 처리가 프로그램을 남긴 채 멈춘 카드(dropHold)를 다시 열기 전에 부른다(server.mjs 의 재개 · 바꾸기 창구가 switchTo · replaceAgent 앞에서 기다린다):
   *  남은 프로그램(맨 위 + 지난번에 끝내지 못한 것)이 이 카드의 것임을 확인하고, 끝난 것까지 본 뒤에만 표시를 지운다.
   *  확인하지 못하거나 끝나지 않으면 던진다(표시는 그대로 → switchTo · replaceAgent 가 열기를 거절한다) — 같은 대화를 두 프로그램이 쓰거나, 번호를 이어받은 남의 프로그램을 끝내지 않게.
   *  표시가 없는 카드(지금까지의 모든 카드)는 곧바로 돌아온다. 전부 비동기다(표 읽기 · 끝내기 · 기다리기가 데몬을 세우지 않는다). */
  releaseDropHold(id) {
    const rec = this.sessions.get(id); if (!rec?.dropHold) return Promise.resolve();
    const going = this.dropRelease.get(id); if (going) return going; // 같은 카드에 겹쳐 불리면 하나로 합친다
    const work = this._releaseHold(id, rec).finally(() => { if (this.dropRelease.get(id) === work) this.dropRelease.delete(id); });
    this.dropRelease.set(id, work);
    return work;
  }
  async _releaseHold(id, rec) {
    const log = (m) => this.hooks.onLog?.(`${id} ${m}`);
    const hold = rec.dropHold, pid = rec.pid;
    // 그사이 카드가 닫혔거나 다른 길로 정리 · 재개됐으면 손을 뗀다(다시 여는 쪽이 그 상태를 보고 판단한다)
    const mine = () => this.sessions.get(id) === rec && rec.dropHold === hold && !this.live.has(id);
    const table = await this.procTable(); if (!mine()) return;
    if (!table) throw new Error(DROP_UNSURE_MSG);
    // 부모는 보지 않는다(데몬을 다시 켠 뒤일 수 있다) — "PID 를 받기 전에 시작"만으로 그 프로그램임이 정해진다.
    const pick = dropTargets(table, { pid, pidAt: rec.pidAt, at: hold?.at || 0, held: hold?.list || [] });
    if (pick.root === 'unknown') throw new Error(DROP_UNSURE_MSG);
    if (pick.root === 'other') log(`drop hold: pid ${pid} now belongs to another program — not killed`);
    // 지난번에 확인해 둔 신원(hold.list — 끝난 것 포함)을 이어받아, 끝낸 뒤의 표로 다시 맞춰 본다
    const end = await this._endConfirmed(pick.list, { seed: hold?.list || [], table });
    if (!mine()) return;
    if (!end.clean) {
      rec.dropHold = { at: hold?.at || 0, list: heldOf(end.known) }; try { this.save(); } catch { /* 저장 실패가 판정을 바꾸지 않는다 */ }
      throw new Error(end.left.length ? DROP_STUCK_MSG : DROP_UNSURE_MSG);
    }
    if (pick.list.length) log(`drop hold: leftover program ended (${pick.list.length}) — reopening`);
    rec.pid = null; delete rec.dropHold;
  }
  /** 확인된 것(list)을 끝내고, **끝낸 뒤의 표**로 다시 맞춰 본다(끊김 처리 · 손 재개 전 정리가 함께 쓴다).
   *  표를 읽은 뒤에 그 가계에서 새로 뜬 것도 찾아 끝낸다(DROP_KILL_ROUNDS 번까지 — dropSweep).
   *  → { clean, known, left, unsure }: clean = 확인된 것이 모두 끝났고 가를 수 없는 것도 없다(이때만 다시 열어도 된다).
   *    known = 지금까지 확인한 신원 전부(끝난 것은 끝난 때와 함께 — 멈출 때 카드의 표시에 적어 둔다). */
  async _endConfirmed(list, { seed = [], table = null } = {}) {
    const known = [];
    const find = (p) => known.find((k) => k.pid === p.pid && k.start === (p.start || 0));
    const learn = (p, end = 0) => { if (p?.pid && !find(p)) known.push({ pid: p.pid, start: p.start || 0, end: Number(end) || 0 }); };
    for (const h of seed) learn(h, h?.end);
    for (const p of list) learn(p);
    let batch = list, left = [], unsure = false;
    for (let round = 0; round < DROP_KILL_ROUNDS; round++) {
      if (batch.length) {
        const res = await this.killExact(batch); const t = Date.now();
        for (const p of batch) { const how = res?.get(p.pid), k = find(p); if (k && !k.end && (how === 'killed' || how === 'gone')) k.end = res.when?.get(p.pid) || t; }
        await waitGone(batch, DROP_KILL_WAIT_MS);
        table = await this.procTable();
      }
      if (!table) return { clean: false, known, left: known.filter((k) => pidAlive(k.pid)), unsure: true }; // 끝났는지 볼 수 없다
      const sweep = dropSweep(table, known);
      for (const p of sweep.fresh) learn(p);
      left = [...sweep.left, ...sweep.fresh]; unsure = sweep.unsure;
      if (!sweep.fresh.length) break; // 새로 뜬 것이 없다 — 남은 것이 있으면 부르는 쪽이 멈춘다(같은 것을 되풀이해 끝내려 하지 않는다)
      batch = left; table = null;
    }
    return { clean: !left.length && !unsure, known, left, unsure };
  }
  /** 번호 + 시작 시각이 같은 프로세스만 끝낸다(proctree killExact). 검사가 바꿔 끼우는 자리 */
  killExact(list) { return killExactProc(list); }

  /** 끊긴 카드를 스스로 이어 열면 안 되는 까닭(없으면 null): 이어 열 대화 없음 · 열 수 없는 에이전트 · 설정이 꺼짐 · 잇달아 끊김 */
  dropBlock(id, rec) {
    if (!rec.sessionId) return 'no-record';
    const ad = adapterOrDefault(rec.agent);
    if (!ad || ad.locked?.()) return 'other';
    let on = AUTO_RESUME; try { if (this.hooks.autoResume) on = !!this.hooks.autoResume(); } catch { /* 설정을 못 읽으면 처음 값 */ }
    if (!on) return 'off';
    const recent = (this.dropLog.get(id) || []).filter((t) => Date.now() - t < DROP_RESUME_WINDOW_MS);
    this.dropLog.set(id, recent);
    return recent.length >= DROP_RESUME_MAX ? 'limit' : null;
  }

  /** 입력창 → 괄호 붙여넣기 → (화면이 잠잠해진 뒤) Enter → 전송됐는지 확인, 안 됐으면 Enter 재시도. 여러 줄을 한 메시지로. */
  send(id, text, { first = false } = {}) {
    const st = this.live.get(id); if (!st || st.dropping) throw new Error(`session not live: ${id}`); // dropping = 터미널 연결이 끊겨 다시 잇는 중(몇 초)
    const rec = this.sessions.get(id);
    const log = (m) => this.hooks.onLog?.(`${id} ${m}`);
    // 입력창에 요청이 남아 있는지 볼 때 쓰는 글자 = 꼬리 10글자 또는 첫 줄(비어 있지 않은 첫 줄)의 머리 10글자.
    // 첨부 그림이 든 요청은 꼬리가 그림 경로인데 CLI 가 경로를 [Image #N] 으로 바꿔 그려 화면에 없다 — 꼬리만 보면 빠진 Enter 를 성공으로 적는다(2026-11-05 실측:
    // 요청이 입력창에 남아 있다가 다음 요청과 함께 나갔다). 그림만 첨부한 요청은 첫 줄이 "[첨부 파일]" 이라 그것으로 알아본다.
    const oneSpace = (s) => String(s).replace(/\s+/g, ' '); // 화면의 줄바꿈 · 들여쓰기와 견줄 수 있게 공백 묶음을 한 칸으로
    const tail = oneSpace(text).trim().slice(-10);
    const head = oneSpace(text.split(/\r?\n/).find(l => l.trim()) || '').trim().slice(0, 10);
    const sentAt = Date.now();
    this.hooks.official?.assertLive(rec,st);
    st.worked = true; // 이 뒤의 busy→끝 전환은 '작업 완료'(setStatus done) — 화면 알림 근거
    st.pty.write('\x1b[200~' + text + '\x1b[201~');
    if(this.hooks.official) st.sending=true;
    log(`send${first ? ' first' : ''} ${text.length}c`);
    const alive = () => {
      if(this.live.get(id)!==st || st.dropping)return false;
      try {this.hooks.official?.assertLive(rec,st);return true;}
      catch{st.sending=false;return false;}
    };
    // 화면 신호가 다른 에이전트(안티그래비티)는 어댑터가 자기 식을 낸다. 클로드 · 코덱스는 공용 식 그대로(2026-11-23).
    const scr = strictAdapter(rec?.agent)?.screen;
    const W = scr?.working || WORKING_RE, A = scr?.attention || ATTENTION_RE;
    const composerHolds = (screen) => { const s = oneSpace(screen); return ((!!tail && s.includes(tail)) || (!!head && s.includes(head))) && !W.test(screen); };
    const verify = (n) => {
      if (!alive()) return;
      if(this.hooks.official) st.sending=false;
      const screen = this.screenText(id, 10);
      if (W.test(screen)) { log(`enter ok (${n}) working`); return; }
      if (!composerHolds(screen)) { log(`enter ok (${n})`); return; }
      if (A.test(screen) || hasChoicePrompt(this.screenText(id, 40, true))) { log(`enter (${n}): 확인 프롬프트가 떠 있어 재시도하지 않음`); return; }
      if (n >= ENTER_TRIES) { log(`enter FAILED: ${n}회 뒤에도 요청이 입력창에 남아 있음 — 터미널에서 Enter를 눌러야 함`); return; }
      log(`enter retry ${n + 1}: 요청이 입력창에 남아 있음`);
      pressEnter(n + 1);
    };
    const pressEnter = (n) => {
      if (!alive()) return;
      // 붙여넣기와 엔터 사이에 실제 선택 질문이 끼어들면 첫 엔터도 멈춘다.
      // 사용자가 질문의 예시 자체를 입력 중인 경우는 입력 칸의 원문으로 구별한다.
      const screen = this.screenText(id, 40, true);
      if (hasChoicePrompt(screen, text)) {
        if (this.hooks.official) st.sending = false;
        log('선택을 기다리는 화면으로 바뀌어 대화 전송용 Enter를 보내지 않음');
        return;
      }
      try { st.pty.write('\r'); } catch { return; }
      setTimeout(() => verify(n), ENTER_VERIFY_MS);
    };
    // 화면이 "이번 붙여넣기에 반응한 뒤" ENTER_QUIET_MS 동안 멈추면(붙여넣기를 다 소화함) Enter. 붙여넣기 전의 출력만 가지고 조용하다고 보지 않는다 —
    // CLI 가 첨부 그림을 읽느라 아무것도 그리지 않는 동안 친 Enter 는 빠진다(위 ENTER_… 주석).
    //   반응했고 조용해짐                 → 곧바로(보통 글: 반응이 멎은 뒤 약 0.3초)
    //   반응했는데 계속 움직임(스피너 등) → 보낸 지 ENTER_MAX_WAIT_MS 뒤(반응이 그보다 늦게 왔으면 반응을 본 그때 — 그 Enter 가 빠지면 아래 verify 가 남은 요청을 보고 다시 친다)
    //   끝내 반응 없음                    → 보낸 지 ENTER_NO_ECHO_MAX_MS 뒤
    let echoAt = 0; // 이번 붙여넣기 뒤에 나온 화면 출력을 처음 알아챘을 때의 그 출력 시각(0 = 아직 반응 없음)
    const settle = () => {
      if (!alive()) return;
      const now = Date.now(), waited = now - sentAt, lastOut = rec?.lastOutputAt || 0;
      if (!echoAt && lastOut > sentAt) echoAt = lastOut;
      const go = echoAt
        ? (now - lastOut >= ENTER_QUIET_MS || waited >= ENTER_MAX_WAIT_MS)
        : waited >= ENTER_NO_ECHO_MAX_MS;
      if (go) return pressEnter(1);
      setTimeout(settle, 50);
    };
    setTimeout(settle, Math.min(ENTER_QUIET_MS, 150));
  }

  idleCheck(id) {
    const rec = this.sessions.get(id); const st = this.live.get(id);
    if (!rec || !st || st.dropping) return;
    st.timer = null;
    const screen = this.screenText(id, 40, true);
    const lines = screen.split('\n').slice(-14);
    const tail = lines.join('\n');
    const spinner = lines.map(l => l.match(SPINNER_RE)).find(Boolean);
    // 화면 맨 아래 4줄 안에 "빈 입력 프롬프트"(❯ › > 만 있는 줄; 입력틀 테두리·상태줄이 그 아래 1~3줄)가 보이면 대기가 우선 —
    // 승인 대화상자는 입력틀을 통째로 덮으므로 빈 프롬프트가 보이면 확인 요청이 아니다. 사용자가 보낸 글의 메아리("> 좋아 …")는 빈 줄이 아니라 안 걸린다.
    const promptNear = lines.slice(-4).some(l => /^\s*(❯|›|>)\s*$/.test(l));
    // 코덱스 업데이트 물음은 물음 글 자체(CODEX_UPDATE_PROMPT_RE)가 보이면 확인 필요로 읽는다(2026-11-09 사고, 코덱스 0.165+): 맨 아래 안내줄이
    // "Press enter …" 가 아니라 "enter continue · esc skip" 이라 ATTENTION_RE 에 걸리지 않고, 커서 줄 "› 1. Update now" 는 입력 프롬프트(›)처럼 보여 대기로 읽혔다
    // → 첫 요청을 물음 위에 붙여넣고 친 Enter 가 「1. Update now」를 골라 코덱스가 스스로 업데이트한 뒤 끝났다(방금 만든 대화가 사라짐). 검사 = npm run verify:codex-update
    // 화면 신호가 다른 에이전트(안티그래비티)는 어댑터의 판정을 쓴다(2026-11-23). 클로드 · 코덱스는 아래 공용 판정 그대로.
    const scr = strictAdapter(rec.agent)?.screen;
    // 선택지나 조작 안내가 여러 줄이면 질문이 마지막 14줄 밖으로 밀릴 수 있다.
    const choosing = hasChoicePrompt(screen);
    let status = choosing ? 'attention' : scr ? scr.status(tail, lines) : ((WORKING_RE.test(tail) || spinner) ? 'busy' : (promptNear ? 'idle' : ((ATTENTION_RE.test(tail) || CODEX_UPDATE_PROMPT_RE.test(tail)) ? 'attention' : (PROMPT_RE.test(tail) ? 'idle' : 'busy'))));
    // v2.73(2026-09-21): 화면 글자로는 '대기'라도 대화 기록의 차례가 아직 열려 있으면(도구 결과 대기·요청 직후) 바쁨으로 둔다.
    // 도구 출력에 섞인 `>` 줄·빈 프롬프트 줄 때문에 진행 중인 세션을 "작업 완료"로 알린 사건(2026-09-20 사용자 실측)의 교차 확인.
    // 기록이 답 글로 끝나 있으면(null) 화면 판정을 그대로 믿는다 — 기록이 잠시 뒤처져도 다음 폴링에서 따라잡는다.
    if (status === 'idle' && rec.status === 'busy' && this.hooks.turnOpen?.(id) === true) { status = 'busy'; st.turnHold = (st.turnHold || 0) + 1; }
    else st.turnHold = 0;
    // 계정을 바꿔 이어 연 클로드의 "다른 계정의 대화" 물음에는 데몬이 대신 답한다(아래 answerAccountCopy) — 답하는 동안은 확인 필요(노란불 · 확인 카드)로 올리지 않는다
    if (status !== 'idle' && this.answerAccountCopy(id, rec, st)) status = 'busy';
    this.setStatus(id, status);
    // 코덱스 시작 시 "Update available … 1. Update now / 2. Skip / 3. Skip until next version" 물음 → 2(이번만 건너뜀)로 자동 응답.
    // 실제 업데이트는 코덱스 SessionStart 훅(_agent\claude\scripts\codex-autoupdate.ps1)이 같은 세션에서 배경 설치한다(사용자 규칙 2026-09-10).
    if (!scr && status === 'attention' && !st.updateAnswered && CODEX_UPDATE_PROMPT_RE.test(tail)) { // 자기 화면 신호를 가진 에이전트(안티그래비티)에는 이 자동 입력을 하지 않는다
      st.updateAnswered = true; this.hooks.onLog?.(`${id} codex update prompt → 2(Skip); 설치는 훅이 배경에서`);
      try { st.pty.write('2'); setTimeout(() => { try { st.pty.write('\r'); } catch {} }, 200); } catch {}
      return;
    }
    // 확인 카드(v2.43): 노란불이면 화면 글자에서 질문·선택지를 뽑아 rec.prompt 에 두고 방송한다(같은 내용이면 조용). 꺼지면 setStatus 가 비운다.
    if (status === 'attention') {
      const p = parseApproval(screen), ad = strictAdapter(rec.agent);
      this.setPrompt(id, ad?.promptKeys ? ad.promptKeys(p, screen) : p);
    }
    // 진행 문구: 스피너 줄의 동사("Propagating…")를 우선 쓰고, 없으면 옛 형식(스피너와 안내가 한 줄)에서 뽑는다
    const actLine = status === 'busy' ? (lines.find(l => WORKING_RE.test(l)) || '') : '';
    // 스피너 문구만 남긴다: 상태줄(⏵⏵ bypass permissions…, ← for agents, shift+tab to cycle)과 스피너 글리프 제거
    const legacy = actLine.split(/⏵|bypass permissions|← for agents|\(shift\+tab/)[0].replace(/[✢✶✻✽·•◦*]+/g, ' ').replace(/\(?\s*esc to interrupt\)?/i, '').replace(/ctrl\+c to interrupt/i, '').replace(/\s{2,}/g, ' ').replace(/^[\s·]+|[\s·]+$/g, '').trim().slice(0, 80);
    const act = status === 'busy' ? (scr ? scr.activity(lines) : (spinner ? spinner[1].trim() : legacy)) : '';
    if (act !== st.activity) { st.activity = act; this.hooks.onActivity?.(id, act); }
    if (status === 'busy' && !st.timer) st.timer = setTimeout(() => this.idleCheck(id), BUSY_WINDOW_MS);
    if (status !== 'busy') this.hooks.official?.failed(rec,st,lines);
    if (status === 'idle' && st.pendingPrompt && !st.promptSent) { // 첫 요청문: 프롬프트가 처음 보일 때 1회
      st.promptSent = true; const text = st.pendingPrompt; st.pendingPrompt = '';
      if(this.hooks.official)st.sending=true;
      setTimeout(() => { if(this.live.get(id)!==st)return; try { this.send(id, text, { first: true }); } catch (e) { st.sending=false; this.hooks.onLog?.(`${id} first send failed: ${e?.message || e}`); } }, 300);
    }
  }
  /**
   * 계정을 바꿔 이어 연 클로드가 띄우는 물음 두 개("This session belongs to another account" → "Copy this session to <메일>?")에 대신 답한다
   * (2026-12-14 사용자 지정 "세션 도중 다른 계정으로 바꿔도 무조건 이어서 작업하는 것이니 터미널에서 묻지 말고 바로 이어서").
   * 지킬 것: ① 화면의 메일이 **사용자가 대시보드에서 고른 계정**과 같을 때만 답한다(다르거나 모르면 손대지 않는다 — 노란불로 두고 사용자가 답한다)
   *          ② 두 물음 모두 처음 위치가 "끝내기 · 돌아가기"라 Enter 만 치면 대화가 닫힌다 → 화살표를 한 칸씩 옮기고, 커서가 목표("복사해서 계속" · "계속")에 있는 것을
   *             **두 번 이어서** 본 뒤에만 Enter 를 친다 ③ 키 입력은 간격을 두고, 한 프로세스에 정해진 횟수까지만(넘으면 사용자에게 넘긴다).
   * 답하면 클로드코드가 새 번호의 기록(옛 대화의 사본)을 만든다 → agents/claude.mjs watchAccountCopy 가 카드를 그 기록으로 옮긴다. 검사 = npm run verify:account-copy
   * @returns {boolean} 대신 답하는 중인가(참이면 이번 판정을 "작업 중"으로 둔다)
   */
  answerAccountCopy(id, rec, st) {
    const ad = adapterOrDefault(rec.agent);
    if (!ad?.accountCopyPrompt || !this.hooks.official?.selectedEmail) return false;
    const ask = ad.accountCopyPrompt(this.screenText(id, 14).split('\n'));
    if (!ask) { st.copyOnTarget = 0; return false; }
    let mine = null; try { mine = this.hooks.official.selectedEmail(ad.id); } catch {}
    if (!mine || String(mine).toLowerCase() !== ask.email.toLowerCase()) {
      if (!st.copyDeclined) { st.copyDeclined = true; this.hooks.onLog?.(`${id} account copy prompt: 화면의 계정이 고른 계정과 달라 대신 답하지 않음(사용자 확인 대기)`); }
      return false;
    }
    if ((st.copyKeys || 0) >= ACCOUNT_COPY_KEY_MAX) {
      if (!st.copyGaveUp) { st.copyGaveUp = true; this.hooks.onLog?.(`${id} account copy prompt: 키 입력 ${ACCOUNT_COPY_KEY_MAX}번으로도 넘어가지 않아 사용자에게 넘김`); }
      return false;
    }
    // 다음 확인은 이 물음 전용 타이머로 잡는다(평소의 화면 확인 타이머를 먼저 지워 확인이 겹쳐 돌지 않게)
    const again = () => { clearTimeout(st.copyTimer); st.copyTimer = setTimeout(() => { if (this.live.get(id) !== st || st.dropping) return; clearTimeout(st.timer); this.idleCheck(id); }, ACCOUNT_COPY_STEP_MS); st.copyTimer.unref?.(); };
    const now = Date.now();
    if (now - (st.copyKeyAt || 0) < ACCOUNT_COPY_STEP_MS - 20) { again(); return true; } // 방금 친 키가 화면에 반영되기를 기다린다
    // Enter 를 친 물음이 아직 화면에 남아 있으면(다음 화면으로 넘어가는 데 1~2초) 같은 물음에 Enter 를 또 치지 않는다 — 늦게 닿은 Enter 가 다음 물음의 처음 위치(돌아가기)를 고른다
    if (st.copyEnter && st.copyEnter.stage === ask.stage && now - st.copyEnter.at < ACCOUNT_COPY_STEP_MS * 12) { again(); return true; }
    let key;
    if (ask.move !== 0) { st.copyOnTarget = 0; key = ask.move > 0 ? '\x1b[B' : '\x1b[A'; }
    else if ((st.copyOnTarget = (st.copyOnTarget || 0) + 1) < 2) { again(); return true; } // 목표 위에 있는 것을 한 번 더 본 뒤에 Enter
    else { st.copyOnTarget = 0; key = '\r'; st.copyEnter = { stage: ask.stage, at: now }; this.hooks.onLog?.(`${id} account copy prompt ${ask.stage}/2 → ${ask.stage === 1 ? 'copy to the selected account and continue' : 'continue'}`); }
    st.copyKeys = (st.copyKeys || 0) + 1; st.copyKeyAt = now;
    try { st.pty.write(key); } catch {}
    again();
    return true;
  }
  /** 화면 글자. joinWrapped = 선택 화면 · 대기 판정용(잘린 줄을 붙이고, 입력 칸의 흐린 안내 글은 지워 빈 입력 칸으로 읽는다 — blankHints). */
  screenText(id, n = 14, joinWrapped = false, blankHints = joinWrapped) {
    const st = this.live.get(id); if (!st) return '';
    const buf = st.screen.buffer.active; const lines = [];
    let afterFrame = false; // 바로 윗줄이 구분선 · 상자 테두리로 끝났는가
    for (let y = 0; y < st.screen.rows; y++) {
      const row = buf.getLine(y);
      if (!row) continue;
      // 창 너비 때문에 잘린 단어와 경로는 붙인다. 프로그램이 직접 넣은 줄바꿈은 남긴다.
      // 구분선 · 상자 테두리로 끝나는 줄은 잘린 낱말이 아니므로 다음 줄과 붙이지 않는다(FRAME_END_RE 의 설명).
      const frame = joinWrapped && FRAME_END_RE.test(row.translateToString(true));
      const wrap = joinWrapped && !frame && buf.getLine(y + 1)?.isWrapped;
      let line = row.translateToString(!wrap);
      if (blankHints && !wrap && !row.isWrapped && inputHint(buf, y, line)) line = line.slice(0, line.search(/\S/) + 1);
      if (joinWrapped && row.isWrapped && !afterFrame && lines.length) lines[lines.length - 1] += line;
      else if (line.trim()) lines.push(line);
      afterFrame = frame;
    }
    return lines.slice(-n).join('\n');
  }
  /** 새 세션 이름 짓기(비동기): 헤드리스 Haiku → 실패하면 첫 요청문 한 줄. 끝나면 titlePending을 내린다. */
  nameSession(id, prompt) {
    const log = (m) => this.hooks.onLog?.(`${id} ${m}`);
    const rec0 = this.sessions.get(id);
    const generate = base => generateTitle(prompt, { log, agent: rec0?.agent, model: rec0?.model, base });
    (this.hooks.official ? this.hooks.official.run(rec0?.agent,generate) : generate()).then((t) => {
      const rec = this.sessions.get(id); if (!rec) return;
      rec.titlePending = false;
      const changed = this.setTitle(id, t, 'gen') || (!rec.title && this.setTitle(id, titleFromPrompt(prompt), 'first'));
      if (!changed) { this.save(); this.hooks.onList?.(); } // 이름은 그대로여도 pending 해제는 저장·방송한다
    }).catch((e) => { const rec = this.sessions.get(id); if (rec) { rec.titlePending = false; log(`title gen threw: ${e?.message || e}`); if (!this.setTitle(id, titleFromPrompt(prompt), 'first')) { this.save(); this.hooks.onList?.(); } } });
  }
  /** 작업목록 이름 갱신. 우선순위 ai > gen > first. fixed(이어받기 뒤)·user(사용자가 지음)는 건드리지 않고, 생성 대기 중엔 first를 받지 않는다. 바뀌었을 때만 true */
  setTitle(id, title, source) {
    const RANK = { first: 1, gen: 2, ai: 3 };
    const rec = this.sessions.get(id); const t = clipTitle(title, source === 'first' ? undefined : 48); if (!rec || !t) return false; // first만 24자, ai·gen은 원문대로(짧게 만들어 옴)
    if (rec.titleSource === 'fixed' || rec.titleSource === 'user') return false;
    if (source === 'first' && rec.titlePending) return false;
    if ((RANK[rec.titleSource] || 0) > (RANK[source] || 0)) return false;
    if (rec.title === t && rec.titleSource === source) return false;
    rec.title = t; rec.titleSource = source; this.save(); this.hooks.onList?.(); return true;
  }
  /** 사용자가 고친 이름(v2.85, 사이드바·머리 제목 두 번 클릭). source=user 는 자동 이름(ai·gen·first)이 덮지 못한다.
   *  빈 글 = 자동 이름으로 되돌림: 처음 고칠 때 맡겨 둔 자동 이름(autoTitle)을 돌려놓고, 그 뒤로는 다시 자동 갱신을 받는다. */
  renameByUser(id, title) {
    const rec = this.sessions.get(id); if (!rec) return null;
    const t = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 48);
    if (t) {
      if (rec.titleSource !== 'user') rec.autoTitle = { title: rec.title || '', source: rec.titleSource || '' };
      rec.title = t; rec.titleSource = 'user';
    } else if (rec.titleSource === 'user') {
      const a = rec.autoTitle || { title: '', source: '' };
      rec.title = a.title; rec.titleSource = a.source; delete rec.autoTitle;
    } else return rec;
    this.save(); this.hooks.onList?.(); return rec;
  }
  /** 상태 전환 방송. done = "요청을 실제로 받은 뒤(worked)의 busy → 끝(idle·attention·exited)" 전환에만 true — 화면의 작업 완료 알림 근거(2026-09-11).
   *  세션 시작 직후 첫 프롬프트가 뜨는 busy→idle(아직 요청 전)은 worked=false 라 알림이 나가지 않는다. */
  setStatus(id, status) {
    const rec = this.sessions.get(id); if (!rec || rec.status === status) return;
    const st = this.live.get(id);
    const done = rec.status === 'busy' && status !== 'busy' && !!st?.worked;
    // v2.73: 전환마다 화면 마지막 줄들을 로그에 남긴다 — 오판의 원인을 나중에 되짚을 수 있게(2026-09-20 사건 때는 근거가 없었다).
    if (st && !this.hooks.official) { let tail = ''; try { tail = this.screenText(id, 4).split('\n').map(l => l.trim()).filter(Boolean).slice(-3).join(' ⏎ ').slice(0, 160); } catch {} this.hooks.onLog?.(`${id} status ${rec.status}→${status}${done ? ' (done)' : ''}${st.turnHold ? ` hold=${st.turnHold}` : ''} | ${tail}`); }
    rec.status = status; this.hooks.onStatus?.(id, status, done ? { done: true } : undefined);
    if (status !== 'attention') this.setPrompt(id, null);
  }
  /** 확인 카드 내용(질문·선택지) 갱신·방송. null = 카드 내림. 같은 내용이면 아무것도 하지 않는다(idleCheck 는 700ms 마다 돈다). */
  setPrompt(id, prompt) {
    const rec = this.sessions.get(id); if (!rec) return;
    const next = prompt ? JSON.stringify(prompt) : '';
    const prev = rec.prompt ? JSON.stringify(rec.prompt) : '';
    if (next === prev) return;
    rec.prompt = prompt || null; this.hooks.onPrompt?.(id, rec.prompt);
  }
  /** 터미널 보기 · 확인 카드의 키를 그대로 전한다. typed = 화면이 "사람이 친 키"라고 표시해 보낸 것(새 호스트의 대화에서 자동 답과 가를 때만 쓴다). */
  write(id, data, { typed = false } = {}) {
    const st = this.live.get(id); if (!st) throw new Error(`session not live: ${id}`);
    if (st.dropping) return; // 터미널 연결이 끊겨 다시 잇는 몇 초 동안의 키는 버린다(닿을 곳이 없다)
    if(this.hooks.official && !/^[\x03\x1b]$/.test(data)) this.hooks.official.assertLive(this.sessions.get(id),st);
    // 새 호스트(bundled)의 대화: 화면 쪽 터미널이 프로그램의 질문에 스스로 답한 덩어리는 버린다 — 답은 데몬의 머리 없는 화면이 이미 했다(wire).
    // 그대로 보내면 같은 답이 두 번 가고, 터미널 보기를 열 때 다시 그리는 옛 출력에 대한 답은 입력창에 글자로 들어간다. 기본 호스트의 대화는 건드리지 않는다.
    // 사람이 친 키와 글자가 같은 꼴(조합 키 + F3)은 화면이 "친 키"라고 표시했을 때 키로 보낸다(표시 없으면 터미널이 스스로 낸 답).
    if (st.host === 'bundled' && isTerminalReply(data, { typed })) { if (!st.replySkipped) { st.replySkipped = true; this.hooks.onLog?.(`${id} [pty] terminal auto-reply from the page skipped (bundled host answers once in the daemon)`); } return; }
    if (/[\r\n]/.test(data)) st.worked = true; // 터미널 보기에서 Enter를 친 것도 요청으로 본다
    // 화살표 뒤에 바로 Enter 가 붙은 한 덩어리(확인 카드의 "↓ + Enter" — 폴더 신뢰 물음·코덱스 샌드박스 물음)는 CLI 의 입력기가
    // 한 청크를 한 키로 읽어 Enter 를 버린다(2026-09-19 실제 사용자 실측: 눌러도 선택이 안 됨). 화살표를 먼저 보내고 Enter 는 잠깐 뒤에.
    const parts = splitArrowEnter(data);
    if (parts) {
      st.pty.write(parts[0]);
      setTimeout(() => {
        if (this.live.get(id) !== st || st.dropping) return;
        try {
          this.hooks.official?.assertLive(this.sessions.get(id), st);
          st.pty.write(parts[1]);
        } catch {}
      }, 160);
      return;
    }
    st.pty.write(data);
  }
  resize(id, cols, rows) { const st = this.live.get(id); if (st && !st.dropping && cols > 0 && rows > 0) { st.pty.resize(Math.floor(cols), Math.floor(rows)); st.screen.resize(Math.floor(cols), Math.floor(rows)); } }

  /** 이 카드의 PID 를 끝내도 되는가(v2.97). 이번 데몬이 띄운 세션(live)은 늘 우리 것. 이전 실행이 남긴 카드(orphan)는
   *  그 PID 의 프로그램이 카드가 PID 를 받은 무렵에 시작했을 때만 — 늦게 시작했다면 윈도가 번호를 다른 프로그램에 넘긴 것이다.
   *  돌려주는 값: 'own' | 'reused' | 'gone' | 'unknown'(표 없음·시각 없음 → 옛 동작처럼 끝내되 보고에 남긴다) */
  ownership(id, table) {
    const rec = this.sessions.get(id); if (!rec) return 'gone';
    if (this.live.has(id)) return 'own';
    if (!pidAlive(rec.pid)) return 'gone';
    const since = rec.pidAt || Math.max(Date.parse(rec.startedAt || '') || 0, Date.parse(rec.switchedAt || '') || 0);
    const own = isOwnProcess(table, rec.pid, since);
    return own === true ? 'own' : own === false ? 'reused' : 'unknown';
  }
  /** 명시적 닫기: 그 세션의 cmd.exe PID 트리 하나만 종료하고 목록에서 제거.
   *  이 판에서 열 수 없는 카드도 사용자가 직접 닫기·지우기(close · forget)를 누르면 지운다 — "지우지 않는다"는 프로그램이 스스로 지우지 않는다는 약속이다. */
  close(id) {
    const rec = this.sessions.get(id); if (!rec) throw new Error(`no session: ${id}`);
    const st = this.live.get(id); clearTimeout(st?.timer);
    // 이전 실행이 남긴 카드는 PID 재사용부터 확인한다(v2.97) — 남의 프로그램이면 건드리지 않고 카드만 치운다
    const owner = this.live.has(id) ? 'own' : pidAlive(rec.pid) ? this.ownership(id, readTableSync()) : 'gone';
    if (owner === 'reused') this.hooks.onLog?.(`${id} close: pid ${rec.pid} now belongs to another program — not killed`);
    else if (pidAlive(rec.pid)) killPidTree(rec.pid);
    this.live.delete(id); this.sessions.delete(id); this.save(); this.hooks.onList?.();
    return rec;
  }
  /** CLI 만 끝내고 카드는 남긴다(마무리 자동 실행, v2.60): 뒤에 resume() 으로 같은 카드에서 --resume. 자기 자식 PID 하나만 끝낸다. */
  pause(id) {
    const rec = this.sessions.get(id); if (!rec) throw new Error(`no session: ${id}`);
    const st = this.live.get(id); clearTimeout(st?.timer);
    if (pidAlive(rec.pid)) killPidTree(rec.pid);
    this.live.delete(id); rec.pid = null; this.setStatus(id, 'exited'); this.save();
    return rec;
  }
  forget(id) {
    const rec = this.sessions.get(id); if (!rec) return null;
    if (this.live.has(id) || pidAlive(rec.pid)) throw new Error('session still alive; use close');
    this.sessions.delete(id); this.save(); this.hooks.onList?.(); return rec;
  }
  /** 전부 종료(v2.97 — 창 ×·Alt+F4·⏻·트레이 「전부 종료」·업데이트 적용이 모두 이 한 길). 개별 ✕(close)와 달리 카드는 지우지 않는다.
   *  ① 프로세스 표를 한 번 읽어 세션마다 가계도(세션 PID + 자손 = 로컬 MCP 포함)를 적는다 — 이름으로 고르는 일은 없다
   *  ② 카드를 먼저 '종료됨'(exited·lost 아님)으로 저장한다 → 다음 실행에서 자동 부활하지 않고, 기록이 있으면 「↻ 여기서 재개」로 이어 갈 수 있다
   *     (첫 메시지 전 카드는 이어 갈 대화가 없으므로 지운다)
   *  ③ 세션 PID 마다 taskkill /T /F → ④ 가계도의 프로그램이 정말 사라졌는지 확인, 남은 것은 같은 프로그램임을 다시 확인한 뒤에만 한 번 더 끝낸다
   *  ⑤ 보고: { ok, verified, sessions[{id,title,pid,result}], ended, survivors[{pid,name,session}] } — 거짓 완료를 내지 않는다(표를 못 읽으면 verified=false) */
  killTree(pid) { taskkillTree(pid); } // 검사(scripts/check-shutdown.mjs)가 "끝내기 실패"를 흉내 낼 때 바꿔 끼우는 자리
  async endAll({ settleMs = 1500 } = {}) {
    const t0 = Date.now();
    const table = await readTable();
    const report = { ok: false, verified: !!table, sessions: [], ended: 0, survivors: [], ms: 0 };
    const targets = [];
    for (const [id, rec] of [...this.sessions]) {
      const st = this.live.get(id); clearTimeout(st?.timer);
      const owner = this.ownership(id, table);
      const row = { id, title: rec.title || '', pid: rec.pid || null, result: owner === 'gone' ? 'not-running' : owner === 'reused' ? 'skipped-reused' : 'ended' };
      if (owner === 'own' || owner === 'unknown') {
        const tree = table ? descendants(table, rec.pid) : [];
        targets.push({ id, pid: rec.pid, tree: tree.length ? tree : [{ pid: rec.pid, ppid: 0, start: 0, name: '' }] });
        row.procs = tree.length || 1; if (owner === 'unknown') row.note = 'identity-unchecked';
      }
      this.live.delete(id);
      // 이어 갈 대화가 없는 카드(첫 메시지 전)는 지운다 — 단, 이 판에서 열 수 없는 카드는 세션 id 가 없어도 지우지 않는다(보존이 약속)
      if (rec.sessionId || rec.unsupported) Object.assign(rec, { status: 'exited', lost: false, pid: null, prompt: null, titlePending: false, closedAt: new Date().toISOString(), closedBy: 'shutdown' });
      else this.sessions.delete(id);
      report.sessions.push(row);
    }
    this.save(); this.hooks.onList?.();
    for (const t of targets) this.killTree(t.pid);
    const all = targets.flatMap(t => t.tree.map(p => ({ ...p, session: t.id })));
    let left = await waitGone(all, settleMs);
    if (left.length) {
      // 아직 PID 가 살아 있는 것: 새 표로 "같은 프로그램(시작 시각 같음)"인지 확인한 것만 한 번 더 끝낸다. 새 표가 없으면 끝내지 않고 남은 것으로 보고한다.
      const t2 = await readTable();
      if (t2) {
        left = stillRunning(left, t2);
        for (const p of left) this.killTree(p.pid);
        left = await waitGone(left, 1000);
        if (left.length) { const t3 = await readTable(); if (t3) left = stillRunning(left, t3); }
      }
    }
    report.ended = all.length - left.length;
    report.survivors = left.map(p => ({ pid: p.pid, name: p.name || '', session: p.session }));
    report.ok = report.verified && !left.length;
    report.ms = Date.now() - t0;
    this.hooks.onLog?.(`endAll: sessions=${report.sessions.length} procs=${all.length} ended=${report.ended} survivors=${left.length} verified=${report.verified} ${report.ms}ms`);
    return report;
  }

  // 기록 파일 찾기(클로드 = 새 번호로 재시작했을 때 따라가기 · 코덱스 = rollout 파일 짝 맞추기)는 daemon/agents/<id>.mjs 의 watchRecord 가 한다.
}
// 다른 곳(검사 포함)이 여기서 가져다 쓰던 이름 — 자리는 클로드 어댑터로 옮겼다
export { findRelaunchedRecord } from './agents/claude.mjs';
