// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// IRIS 세션 데몬 — 127.0.0.1:3458 (HTTP 정적+API, WebSocket /ws). 단일 실행, PID 파일.
// 조합(에이전트·모델·사고깊이)은 사용자가 고른 그대로 CLI에 넘긴다. 자동 판정 없음(2026-09-09 폐기).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { SessionManager } from './sessions.mjs';
import { autoResumeState } from './auto-resume.mjs'; // 「끊긴 세션 이어 열기」 판정(환경 변수 → 설정 → 켬) — 시작할 때의 자동 재개와 /api/health 가 함께 쓴다
import { titleFromPrompt } from './title.mjs';
import { AGENTS, setModelRefresher } from './agents.mjs';
import { adapterOrDefault } from './agents/index.mjs';
import { ModelCatalog, codexVersion, refreshCodexModels } from './models.mjs';
import { TranscriptTail } from './transcript.mjs';
import { SubagentWatcher } from './subagents.mjs';
import { listFolders, checkFresh, RecentFolders } from './folders.mjs';
import { readLimits } from './limits.mjs';
import { findRoot, rootName, Settings } from './workspace.mjs';
import { dashDir, dashPort, sweeperPath, pythonExe, plannerDir, agentUpdaterPlace } from './paths.mjs';
import { AgentUpdateKick } from './agentkick.mjs';
import { Planner } from './planner.mjs';
import { PlannerRules } from './planner-rules.mjs';
import { PlannerTalk } from './planner-talk.mjs';
import { PlannerCli } from './planner-cli.mjs';
import { PlannerCheck } from './planner-check.mjs';
import { MemoryMonitor } from './memory.mjs';
import { toPdf, isConvertible } from './doc2pdf.mjs';
import { Voice } from './voice.mjs';
import { activeAgentsMap, sleepingAgents, agentStatus, wake, SleepWatcher, KNOWN_AGENTS } from './wake.mjs';
import { ModuleHost, NAME_RE } from './modules.mjs';
import { ModuleCalendar, ModuleReader, USES } from './module-bridge.mjs';
import { inspectZip, installZip, removeModule } from './modinstall.mjs';
import { loadCatalog, mergeCatalog, fetchReleaseZip, renamedMap } from './catalog.mjs';
import { Updater } from './update.mjs';
import { appInfo as feedbackInfo, sendFeedback, FALLBACK_URL as FEEDBACK_FALLBACK } from './feedback.mjs';
import { Checkin, checkinDir } from './checkin.mjs'; // 하루 한 번 새 판 · 공지 확인(보내는 것 = 무작위 설치 번호 + 판 번호뿐)
import { Finalizer } from './finalize.mjs';
import { SetupProgress } from './progress.mjs';
import { HandoffFlow, relayReady } from './handoff.mjs';
import { planStructure, createStructure, runOntology, ontologyPython, ontologyGraph, listTools, listExisting } from './tutorial.mjs';
import { AuthWatch } from './auth.mjs';
import { DoctorGate } from './doctor.mjs';
import { UpdateChat } from './update-chat.mjs';
import { startSweep } from './upload-keep.mjs'; // 첨부 보관 30일 — 첨부 폴더를 시작할 때 한 번 · 하루 한 번 정리
import { ToolManager, makeRunner } from './toolinstall.mjs';
import { childEnv } from './sessions.mjs';
import { CLAUDE_CONFIG_DIR, CODEX_HOME } from './agents.mjs';
import * as agyStatus from './agents/antigravity.status.mjs';
import * as agyGate from './agents/antigravity.gate.mjs'; // 2026-11-23 중계기 길 판정
import { connection as agyConnection } from './agents/antigravity.mjs';
import * as agyLock from './agents/antigravity.lock.mjs'; // 2026-11-27 화면 잠금 — 판정은 그 파일 한 곳
import { taskkillTree, pidAlive } from './proctree.mjs';

const PORT = Number(process.env.IRIS_FACE_PORT) || 3458;          // 시험용 두 번째 데몬: IRIS_FACE_PORT=3459 IRIS_FACE_STATE=<폴더>
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 버전·만든 사람·명함·허가서의 원천은 package.json 한 곳(2026-09-10 각인). 화면·창 제목·정보 대화상자는 전부 /api/health 로 이 값을 읽는다.
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
export const VERSION = PKG.version;
export const ABOUT = Object.freeze({ name: 'IRIS', version: PKG.version, author: PKG.author, homepage: PKG.homepage, license: PKG.license, since: PKG.iris?.since, motto: PKG.iris?.motto });
const STATE = process.env.IRIS_FACE_STATE || path.join(ROOT, 'state');
const APP = path.join(ROOT, 'app');
const PID_FILE = path.join(STATE, 'daemon.pid');
const LOG_FILE = path.join(STATE, 'daemon.log');
fs.mkdirSync(STATE, { recursive: true });
const log = (msg) => fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${msg}\n`, 'utf8');
// 🔴 안티그래비티 화면 잠금(2026-11-27 사용자 결정 — agents/antigravity.lock.mjs): 켜질 때 한 번 정하고 끝까지 쓴다(도는 중에 열쇠 파일이 바뀌어도 따라가지 않는다).
// 잠겨 있으면 아래의 안티그래비티 전용 일(상태 · 모델 갱신 타이머, 중계기에 구글 상태 묻기, 자동 재개)을 시작조차 하지 않는다. 클로드 · 코덱스의 일은 그대로다.
const AGY_LOCKED = agyLock.isLocked();

// ---- sessions + ws fan-out ----
const clients = new Set();
const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
const broadcast = (obj) => { for (const c of clients) send(c, obj); };
const publicList = () => sm.list().map(r => ({ ...r }));
const sm = new SessionManager(STATE, {
  onOutput: (id, data) => { for (const c of clients) if (c.attached === id) send(c, { type: 'output', id, data }); },
  onStatus: (id, status, extra) => { finalizer?.touch(); broadcast({ type: 'status', id, status, ...(extra || {}) }); }, // extra.done = 작업 완료 전환(화면 알림, 2026-09-11) · touch = 마무리 자동 실행의 "조용한 시간" 측정(v2.60)
  onActivity: (id, text) => { for (const c of clients) if (c.attached === id) send(c, { type: 'activity', id, text }); },
  onPrompt: (id, prompt) => broadcast({ type: 'prompt', id, prompt }), // 확인 카드(v2.43): 노란불의 질문·선택지, null = 카드 내림. 세션 목록(publicList)에도 rec.prompt 로 실린다.
  onList: () => broadcast({ type: 'sessions', list: publicList() }),
  onLog: (msg) => log(msg),
  // 터미널 연결 끊김(2026-12-03, sessions.mjs ptyDropped): 화면에 한 줄 알린다(대화 번호 · 이어 열었는지 · 일하던 중이었는지만 — 내용 없음).
  onDrop: (id, info) => broadcast({ type: 'drop', id, resumed: !!info?.resumed, busy: !!info?.busy, why: info?.why || '' }),
  autoResume: () => autoResumeState(settings.get()).enabled, // 끊긴 카드를 스스로 이어 열지 = 「끊긴 세션 이어 열기」와 같은 스위치
  sessionEnv: (env, { id }) => { try { updateChat.applyEnv(env, id); } catch {} return plannerCli.applyEnv(env, id); }, // + 대화형 업데이트 명령(iris-update)의 열쇠 — 플래너가 꺼져 있어도 준다(update-chat.mjs) // 세션용 플래너 명령의 열쇠 · 명령 폴더(planner-cli.mjs, 플래너가 꺼져 있으면 아무것도 안 함)
  noteExtra: () => plannerCli.note(),
  // v2.73: 대화 기록의 차례가 열려 있는가(transcript.mjs turnState) — 화면 글자 판정의 교차 확인(sessions.mjs idleCheck). 기록이 없으면 null.
  turnOpen: (id) => { const tl = tails.get(id); if (!tl) return null; const s = tl.turnState(); return s == null ? null : s === 'open'; },
});
const recent = new RecentFolders(STATE);
const WS_ROOT = findRoot(ROOT); const settings = new Settings(STATE);
// 플래너(설계 docs\설계-플래너-2026-11-13.md): 장부는 앱 폴더 밖(영혼 폴더 _agent\planner, 시험 데몬은 STATE\planner). 쓰기 전에는 폴더를 만들지 않는다.
// 여기서는 만들기만 하고 장부 파일은 건드리지 않는다 — 여는 것은 listen 뒤 planner.start().
const planner = new Planner({ dir: plannerDir(), stateDir: STATE, settings, broadcast: (o) => broadcast(o), log: (m) => log(m),
  openDir: (dir) => { spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref(); } }); // 설정의 「수첩 폴더 열기」 — windowsHide 를 주지 않는다(폴더 창이 안 보이게 된다, v2.92)
// 규칙 알림(아침 인사 · 시작 전 · 하루 끝 정리): AI 도 윈도우 예약도 쓰지 않고, 켜져 있는 동안 30초마다 장부와 시계를 견준다(listen 뒤 시작).
const plannerRules = new PlannerRules({ planner, stateDir: STATE, log: (m) => log(m), ready: () => clients.size > 0 }); // 받을 창이 붙은 뒤에만 말한다(데몬이 창보다 먼저 뜬다)
planner.rules = plannerRules;
// 아이리스에게 말하기: 말할 때만 숨은 AI 를 한 번 부른다(제목 생성기와 같은 길). 지금 쓸 수 있는 에이전트를 클로드 → 코덱스 순서로.
const plannerTalk = new PlannerTalk({ planner, stateDir: STATE, log: (m) => log(m), ready: () => clients.size > 0, agents: () => { const on = activeAgentsMap(AGENTS); return ['claude', 'codex'].filter((a) => on[a]); } });
planner.talkSvc = plannerTalk;
// 세션용 명령 iris-planner 의 창구: 다른 세션이 플래너에 넣는 길(사용자가 시킨 것 = 바로 + 되돌리기, 세션의 판단 = 제안). 숨은 AI 를 부르지 않는다.
const plannerCli = new PlannerCli({ planner, port: PORT, session: (id) => sm.get(id) || null, log: (m) => log(m) });
planner.cliSvc = plannerCli;
// 준비 점검: 아이리스가 먼저 AI 를 부르는 유일한 기능(처음 값 꺼짐). 하루 한 번, 첫 인사 뒤, 대상(폴더가 붙고 마감이 3일 안인 일)이 있을 때만.
const plannerCheck = new PlannerCheck({ planner, stateDir: STATE, log: (m) => log(m), root: WS_ROOT }); // 영혼 폴더 안의 폴더만 훑는다
planner.checkSvc = plannerCheck;
let plannerDrainTimer = null;
// 도구 설치·제거(판 B, 2026-11-10 — docs\설계-도구화면-2026-11-10.md): 엄선 목록만, 세션과 같은 환경으로 공식 CLI 실행.
// 살아 있는 세션 수 = 파일 삭제를 미루는 기준(세션이 지운 파일을 나중에 부르지 않게).
const tools = new ToolManager({
  root: WS_ROOT, claudeDir: CLAUDE_CONFIG_DIR, codexDir: CODEX_HOME, cacheDir: path.join(STATE, 'tools-cache'),
  run: makeRunner({ env: childEnv(), killTree: taskkillTree }), log: (m) => log(m), broadcast: (o) => broadcast(o),
  // orphan = 데몬이 다시 떠서 직접 붙잡지 못했지만 PID 가 살아 있던 세션 — 그 세션도 도구를 쓰므로 센다(코덱스 코드 검토 2차 B5).
  // orphan 표시는 시작 때 한 번 정해져 그대로 남으므로 PID 가 지금도 살아 있을 때만(안 그러면 「제거 대기」가 영영 안 풀림).
  liveSessions: () => sm.list().filter((r) => ['busy', 'idle', 'attention'].includes(r.status) || (r.status === 'orphan' && pidAlive(r.pid))).length,
});
// 세팅 마무리 자동 실행(v2.60): soul-state.json 이 pending-finalize 면 세션을 닫고 finalize-pipeline.ps1 을 돌린 뒤 이어 연다(finalize.mjs).
var finalizer = new Finalizer({ root: WS_ROOT, sm, stateDir: STATE, log, broadcast });
// 세팅 진행 막대(v2.65): 가이드가 기록하는 _agent\setup\setup-progress.json 을 읽어 화면 위에 그린다(progress.mjs).
const setupProgress = new SetupProgress({ root: WS_ROOT, broadcast, log });
// 인수 문서(설치 패키지 v2, P02 Task 21): `_agent\setup\handoff.json` 이 있으면 첫 실행을 여기서 가른다 —
// ready 면 주도 에이전트에 firstMessage 를 그대로 보내고, 아니면 안내 카드 + 「설치 이어하기」. 없으면(1.x) 아무 일도 하지 않는다.
// v2.90: ready 면 첫 세션을 자동으로 열지 않고 튜토리얼(화면)을 띄운다. relayReady 는 튜토리얼 「첫 대화 해 보기」·새 세션 전 확인에 쓴다(GET /api/relay/ready).
const handoff = new HandoffFlow({ root: WS_ROOT, stateDir: STATE, sm, log, broadcast });
const voice = new Voice(STATE, settings, log);   // 🎤 로컬 위스퍼 워커(자식 PID 하나) — 시작 때 모델 미리 올림
// 에이전트 자가 치유·계정 감시(v2.76): 시작 때 한 번 + 15초마다 — 프로그램이 있는 잠든/빠진 에이전트를 켜고,
// 계정 수·프로그램 없음이 바뀌면 화면에 알린다. 영수증이 없는 PC(이 개발 PC 포함)에서는 무동작.
const agentsMsg = (status = agentStatus()) => ({ type: 'agents', agents: activeAgentsMap(AGENTS), sleeping: status.sleeping, status });
// 안티그래비티(중계기 밖) 상태는 위 상태 객체에 섞지 않고 따로 보낸다(클로드 · 코덱스가 받는 모양 그대로 — 코덱스 코드 검토 1번, 2026-11-23).
// 시작 때 한 번 + 1분마다 로그인 · 한도를 읽고, 판정이 바뀌면 { type: 'agy' } 로 알린다(세션 시작은 기다리지 않는다).
// 중계기 길이면 한도는 중계기가 읽어 둔 값을 가져올 뿐이다(agy 를 띄우는 것은 켤 때 한 번 · 6시간마다 · agy 가 업데이트됐을 때 — antigravity.status.mjs, 2026-11-23 밤).
// 중계기 길(gate)의 첫 판정 — 끊긴 안티그래비티 세션의 자동 재개는 이것을 기다린다(아래 auto-resume). 그 밖에는 기다리는 곳이 없다.
let agyGateFirst = Promise.resolve();
// 사용자가 안티그래비티 세션을 열 · 바꿀 · 재개할 때: 미리 읽어 둔 판정이 '통과 · 1분 안'이 아니면 그 자리에서 한 번 다시 묻는다(비동기, 최대 약 3초 —
// 그 요청만 기다리고 데몬은 멈추지 않는다). 중계기를 막 다시 켠 직후에도 옛 실패 판정으로 거절하지 않게(코덱스 재검토 F-2). 다른 에이전트는 기다리지 않는다.
// 🔴 화면 잠금의 둘째 문턱(첫째 = 어댑터 preTrust): 잠겨 있으면 중계기에 묻기 전에 · 지금 프로세스를 끄기 전에 거절한다(code AGY_LOCKED → 400 + 「곧 열립니다」).
const agyGateReady = async (agent) => {
  if (agent === 'antigravity') agyLock.assertOpen();
  if (agent !== 'antigravity' || agyConnection !== 'gate') return;
  if (agyGate.current()?.ok && agyGate.fresh()) return;
  await agyGate.refresh().catch(() => {});
};
// 잠겨 있으면 이 묶음 전체(시작 3초 뒤 · 매분의 상태 · 모델 갱신, 시작 즉시와 5초/15초의 중계기 판정)를 걸지 않는다 — 타이머 0 · agy 실행 0 · 조회 0.
// 화면은 GET /api/antigravity/status 와 hello 의 agy 로 처음부터 state = locked 를 받는다.
if (!AGY_LOCKED) {
  let prevState = null;
  const tickAgy = () => {
    // 모델 목록은 상태(중계기 판정 포함)를 읽은 뒤에 묻는다 — 중계기 길의 판정이 먼저 있어야 목록도 그 길로 묻는다(2026-11-23)
    agyStatus.refresh().then((r) => { if (r?.state !== prevState) { prevState = r?.state; log(`antigravity status: ${r?.state}${r?.detail ? ` (${r.detail})` : ''}`); } broadcast({ type: 'agy', status: agyStatus.brief() }); }).catch(() => {})
      .then(() => agyStatus.refreshModels(AGENTS.antigravity, { log })).then((ch) => { if (ch) broadcast(agentsMsg()); }).catch(() => {});
  };
  setTimeout(tickAgy, 3000).unref?.();
  // 중계기 판정(2026-11-23 코덱스 코드 검토 F-1 · F-2): 세션을 띄울 때 기다리지 않도록 15초마다 미리 읽어 둔다(127.0.0.1 짧은 요청 하나) —
  // 중계기가 꺼졌다 켜져도 15초 안에 따라온다. 시작 직후 한 번 바로.
  if (AGENTS.antigravity && agyConnection === 'gate') {
    agyGateFirst = agyGate.refresh().catch(() => {});
    // 통과면 15초, 막힘 · 모름이면 5초 뒤 다시(중계기를 다시 켜면 몇 초 안에 따라오게 — 코덱스 재검토 F-2). 127.0.0.1 짧은 요청 하나.
    const loop = () => setTimeout(() => { agyGate.refresh().catch(() => {}).finally(loop); }, agyGate.current()?.ok ? 15_000 : 5_000).unref();
    agyGateFirst.finally(loop);
  }
  // 1분마다 부른다(2026-11-23 중계기 길) — 한도 · 모델은 각자의 저장 시간(5분 · 6시간) 안이면 다시 묻지 않으므로 agy 를 더 자주 띄우지 않는다.
  // 중계기를 못 쓰는 판정만 50초 뒤 다시 보아, 중계기를 다시 켜면 1분 안에 단추가 살아난다.
  // 2026-12-08: 모델 목록을 못 읽었으면 1분마다 다시 띄우지 않고 10 → 20 → 40 → 60분 간격으로 다시 묻는다(상태가 정상으로 돌아오거나 agy 가 업데이트되면 바로).
  setInterval(tickAgy, 60_000).unref();
}
const sleepWatcher = new SleepWatcher({
  log: (m) => log(`wake: ${m}`),
  onChange: (status) => broadcast(agentsMsg(status)),
});
sleepWatcher.start();
// 🔴 모델 이름 = 실제 모델(v2.102, 2026-11-10 사용자 지정): 그 PC 의 claude 실행 파일·코덱스 모델 목록에서 선택 칸을 만든다.
// 시작 때 한 번(실행 파일이 그대로면 저장해 둔 결과, 처음·업데이트 뒤엔 0.3~2초 읽기) + 세션 만들기 직전(normalize) + 10분마다.
// 2026-12-08: 클로드 이름의 출처 = CLI 에게 직접 묻기(약 1초 · 모델 호출 0) + 실행 파일 읽기(예비). 잘 읽었어도 6시간마다, 못 읽었으면 30분마다 다시 묻는다(models.mjs 머리말).
// 🔴 2026-12-12(모델 선택 목록의 세 규칙): 목록 = 그 PC 의 CLI 가 내놓는 모델 전부 · 이름 그대로 · 새 모델은 저절로(검사 = verify:model-list).
// 코덱스 판이 바뀌면 코덱스에게 목록을 한 번 새로 받아 오게 한다(codexVersion · refreshCodexModels) — 시험 데몬(IRIS_FACE_STATE)은 하지 않는다
// (코덱스가 자기 목록 파일을 다시 쓰는 일이라, 검사가 진짜 코덱스의 파일 · 바깥 망을 건드리지 않게).
const models = new ModelCatalog({ AGENTS, env: () => childEnv(), codexHome: CODEX_HOME, cacheFile: path.join(STATE, 'model-scan.json'), log: (m) => log(m),
  ...(process.env.IRIS_FACE_STATE ? {} : { codexVersion, refreshCodex: refreshCodexModels }) });
setModelRefresher(() => { if (models.refresh()) broadcast(agentsMsg()); });
try { models.refresh({ force: true }); log(`models: claude=${models.info().claude.source} ${AGENTS.claude.models.map((m) => `${m.id}=${m.label}`).join(', ')}`); } catch (e) { log(`models init error: ${e?.message || e}`); }
setInterval(() => { try { if (models.refresh()) broadcast(agentsMsg()); } catch {} }, 10 * 60_000).unref();
// 비서 CLI 업데이트 깨우기(2026-12-12): 창을 켜 둔 채 코덱스 대화를 열지 않으면 CLI 가 새 판을 만나지 못해 모델 목록도 옛것으로 남았다.
// 한 시간마다 CLI 업데이트 도구를 깨우기만 한다(받기 · 설치는 그 도구가) — CLI 가 바뀌면 위의 10분 확인이 목록을 새로 받는다.
// 도구가 없는 PC · 시험 데몬은 아무것도 하지 않는다(paths.mjs agentUpdaterPlace). 검사 = verify:agent-kick
const agentKick = new AgentUpdateKick({ place: () => agentUpdaterPlace(), env: () => childEnv(), log: (m) => log(`agent-update: ${m}`) });
agentKick.start();
// ---- 모듈 콘센트(계약 v1, 2026-09-11): modules\<이름>\ 을 별 프로세스로. 모듈이 없으면 아무것도 하지 않는다(바깥 연결 0 = verify:nomodule). ----
const MODULES_DIR = process.env.IRIS_FACE_MODULES || path.join(ROOT, 'modules');
// 계약 v2 의 두 창구(2026-12-11): 달력 = 플래너 장부(읽기 + 일정 하나 넣기) · 읽는 아이리스 = 도구 없는 숨은 호출 한 번.
// 모듈이 module.json 에 쓴다고 적었고 사용자가 설정 → 확장 모듈에서 켠 것만 답한다(동의 = settings.moduleGrants — 아래 grants 주소로만 바뀐다).
// 시험 데몬(IRIS_FACE_STATE 가 정해짐)은 읽는 아이리스를 부르지 않는다 — 검사가 진짜 모델에 닿지 않게.
const moduleReader = new ModuleReader({ log, agents: () => { if (process.env.IRIS_FACE_STATE) return []; const on = activeAgentsMap(AGENTS); return ['claude', 'codex'].filter((a) => on[a]); } });
const moduleGrants = () => { const g = settings.get()?.moduleGrants; return g && typeof g === 'object' && !Array.isArray(g) ? g : {}; };
const mods = new ModuleHost({
  dir: MODULES_DIR, faceVersion: VERSION, log,
  bridge: { calendar: new ModuleCalendar({ planner, log }), reader: moduleReader }, grants: moduleGrants,
  renamed: renamedMap(), // 이름이 바뀐 모듈의 옛 폴더(카탈로그 `formerly`) — 새 폴더가 있으면 상태를 한 번 옮겨 오고 옛 폴더는 목록에서 뺀다
  onChange: () => broadcast({ type: 'modules', list: uiModules() }),
  onNotify: (n) => { log(`module notify ${n.module}: ${n.title}`); broadcast({ type: 'module-notify', ...n }); },
  theme: () => ({ id: settings.get()?.theme || 'indigo', mode: 'dark' }),
  denyPorts: [PORT, dashPort()].filter(Boolean), // 모듈이 panel로 본체·대시보드 자기 포트를 내놓는 것 거부(F5)
});
// 화면(헤더 버튼·설정)에 주는 모듈 목록 = 공식 카탈로그 + 설치 여부 + 콘센트 상태(v2.56, 2026-09-13: 헤더는 미설치 모듈도 항상 보인다).
// 카탈로그는 저장소 안 정적 파일이라 바깥 연결이 없다(verify:nomodule). 설치된 것만 보려면 GET /api/modules(원본 mods.list()).
const uiModules = () => mergeCatalog(loadCatalog(), mods.list());

// ---- TeamClaude 대시보드 뷰어 서버(3457) 보장 — 한도 서랍을 열 때 화면이 부른다(POST /api/dash/ensure) ----
// 도구 폴더가 없는 PC(공개 배포본)면 alive:false 로 답하고 아무것도 띄우지 않는다. 브라우저는 열지 않는다.
// 폴더 탐색은 paths.mjs dashDir()(TEAMCLAUDE_DASH_DIR → 공유 도구 → 옛 자리) 한 곳.
const dashBase = dashDir();
const DASH_ENSURE = dashBase ? path.join(dashBase, 'ensure-dash.mjs') : null;
const DASH_AVAILABLE = !!(DASH_ENSURE && fs.existsSync(DASH_ENSURE));
async function ensureDash() {
  if (!DASH_AVAILABLE) return { alive: false, port: null, started: false, message: 'dashboard tool not installed' };
  try { const { ensureDash } = await import(pathToFileURL(DASH_ENSURE).href); return await ensureDash({ log: (m) => log(`dash: ${m}`) }); }
  catch (e) { return { alive: false, port: null, started: false, message: `dashboard ensure failed: ${e.message}` }; }
}
// 선택 기능 표 — 화면이 /api/health.features 로 읽어 없는 기능(배터리·Ctrl+D 서랍·🎤)을 숨기거나 안내만 한다(2026-09-11 매듭 풀기).
// voice 는 데몬 시작 뒤 probe 가 끝나기 전엔 null(확인 중) → 화면은 null 을 "있음"으로 보고, /api/voice/status 로 다시 확인한다.
// ---- 로그인 열쇠 만료 감시(v2.84): 도구(iris-auth)가 있을 때만. 30분마다 점검 + 곧 만료면 윈도 알림(도구가 띄움) + 화면 방송 {type:'auth'}. ----
// 화면 잠금(2026-11-27): 잠겨 있으면 감시에서 구글(Antigravity) 계정만 처음부터 뺀다 — 판정 도구에 `--skip-provider=google` 을 넘겨 윈도 알림 · 상태 파일 · 출력에서 빠지고,
// 받은 결과에서도 한 겹 더 뺀다(옛 도구 대비). 화면의 계정 줄 · 톱니 점 · 알림에 나오지 않는다. 클로드 · 코덱스 항목과 감시 주기는 그대로다.
const auth = new AuthWatch({ log: (m) => log(m), broadcast: (o) => broadcast(o), ensureDash, skipProviders: AGY_LOCKED ? ['google'] : [] });
// ---- IRIS Doctor 입구(선택 기능): 바깥 Doctor 를 여는 손잡이 + 복구에 쓸 계정의 상태 요약. Doctor 가 없으면 화면이 묶음을 숨긴다. 상주시키는 것은 없다(화면이 물을 때만 읽는다). ----
// 창 안 계정 연결(2026-12-04): 클로드는 IRIS 의 1년 열쇠를 Doctor 가 가져다 쓴다 — 쓸 열쇠가 없거나 다른 계정으로 바꿀 때만 열쇠 발급 도구를 먼저 돌린다(도구가 없는 PC 에서는 그 길만 없다).
const doctor = new DoctorGate({ log: (m) => log(m), keys: auth.available ? { issue: (o) => auth.issue(o), cancel: () => auth.cancelIssue() } : null });
const features = () => ({ doctor: doctor.public(), auth: auth.available, memory: memory.features(), dashboard: DASH_AVAILABLE, dashPort: dashPort(), voice: voice.status().available, python: !!voice.py, modules: uiModules(), update: { mode: updater.mode, enabled: updater.enabled } });

// ---- 업데이트(설계 2·3·4절, v2.58): 하루 1회 릴리스 확인 → 사용자가 누르면 받기·검증 → IRIS Cowork는 이 자리, IRIS 창·구조판은 적용기에 넘김. ----
// 데몬은 자기 파일을 바꾸지 않는다. 화면에 줄 진행은 웹소켓 {type:'update', …} 방송.
const updater = new Updater({
  stateDir: STATE, modulesDir: MODULES_DIR, faceRoot: ROOT, daemonPort: PORT,
  log: (m) => log(m), broadcast: (o) => broadcast(o),
  installCowork: (buf) => installFromBuffer(buf, { allow: false, via: 'update' }),
});
// ---- 하루 한 번 새 판 · 공지 확인(checkin.mjs): 켜지고 5분 뒤 한 번 + 24시간마다, 같은 서울 날짜에는 한 번만. 보내는 것 = 무작위 설치 번호 · 창의 판 · 설치 패키지의 판뿐. ----
// 스위치는 위 「하루 한 번 새 판 · 공지 확인」 하나다(IRIS_FACE_UPDATE_CHECK=0 도 꺼짐으로 본다). 보내지 않는 데몬: 개발 폴더에서 도는 창 · 허브 주소(IRIS_FACE_HUB_URL)를
// 따로 받지 않은 시험 데몬(포트 ≠ 3458) · 스위치 꺼짐 · 아직 알리지 않음. 환경 변수로 "강제로 보내기"를 만들지 않는다. 로그 · 방송에 설치 번호를 싣지 않는다.
const checkin = new Checkin({
  dir: checkinDir(), hubUrl: process.env.IRIS_FACE_HUB_URL || null, port: PORT, mode: () => updater.mode,
  isEnabled: () => updater.enabled && process.env.IRIS_FACE_UPDATE_CHECK !== '0', setEnabled: (on) => updater.setEnabled(on),
  versions: () => ({ face: VERSION, pkg: updater.installed().package }), // 창 = package.json 의 판 · 설치 패키지 = 영수증의 판(모르면 null)
  log: (m) => log(m), broadcast: (o) => broadcast(o),
});
updater.onEnabled = (on) => checkin.onSwitch(on); // 어느 길로 스위치를 꺼도(설정의 스위치 · 확인 끄기) 끄는 순간 설치 번호 파일이 지워진다
// ---- 메모리 계기판(v2.78, 2026-10-04): 실제 RAM·커밋 2초마다 → 최근 30분 → {type:'mem'} 방송. 시작은 listen 뒤(memory.mjs). ----
// 많이 차지하는 것의 세션 묶음에는 살아 있는 세션만 넘긴다 — 끝난 세션의 PID 는 윈도가 다른 프로그램에 다시 쓴다.
const memory = new MemoryMonitor({ log, broadcast, sessions: () => sm.list().filter(r => sm.live.has(r.id)).map(r => ({ id: r.id, title: r.title, pid: r.pid })), sweeper: sweeperPath(), python: () => pythonExe() });
let updateResult = null; // 적용기가 남긴 결과(첫 화면에 한 번만 토스트)
// ---- 대화형 업데이트(update-chat.mjs): 「대화로 업데이트」 대화의 명령(iris-update) 창구 + 업데이트 기록장 + 손댄 파일 대조. 기계식 길(위 updater 의 창구)은 그대로다. ----
const updateChat = new UpdateChat({ updater, port: PORT, stateDir: STATE, faceRoot: ROOT, session: (id) => sm.get(id) || null, sessions: () => sm.list(), broadcast: (o) => broadcast(o), log: (m) => log(m) });
const noteUpdate = (fn) => { try { fn(); } catch {} }; // 기록을 남기지 못해도 확인 · 내려받기 · 적용을 막지 않는다

// ---- transcript tails (기록파일 읽기 전용, 폴링) ----
// 폴링 간격은 두 단계(2026-09-10): 작업 중·확인 필요·요청을 보낸 직후 15초 = 0.3초(터미널처럼 바로 반영), 그 밖(대기·종료) = 1.5초.
// 읽기는 stat 한 번 + 새로 붙은 바이트만이라 빠른 간격도 비용이 거의 없다.
const POLL_FAST_MS = 300, POLL_SLOW_MS = 1500, HOT_AFTER_SEND_MS = 15000;
const tails = new Map();
const hotUntil = new Map(); // 세션 id → 이 시각까지는 빠르게 읽는다(요청 전송 직후)
const tailMeta = (tl) => ({ model: tl.model, usage: tl.lastUsage, unknown: tl.unknown, window: tl.contextWindow() });
function tailFor(rec) {
  if (!rec?.recordPath) return null;
  let tl = tails.get(rec.id);
  if (!tl || tl.file !== rec.recordPath) { tl = new TranscriptTail(rec.recordPath, rec.agent); tails.set(rec.id, tl); }
  return tl;
}
function pumpTail(rec) {
  const tl = tailFor(rec); if (!tl) return null;
  tl.polledAt = Date.now();
  let items; try { items = tl.poll(); } catch { return tl; }
  syncTitle(rec, tl);
  if (tl.reset) { tl.reset = false; broadcast({ type: 'transcript', id: rec.id, reset: true, items: tl.items, meta: tailMeta(tl) }); return tl; }
  if (items.length) for (const c of clients) if (c.attached === rec.id) send(c, { type: 'transcript', id: rec.id, items, meta: tailMeta(tl) });
  return tl;
}
// 작업목록 이름: 클로드 ai-title이 있으면 그것(ai), 없고 이름도 없으면 기록의 첫 요청문(first) — 이름이 바뀌면 sm.setTitle이 목록을 방송한다
function syncTitle(rec, tl) {
  if (tl.aiTitle) { if (sm.setTitle(rec.id, tl.aiTitle, 'ai')) log(`title ${rec.id} (ai) ${rec.title}`); return; }
  if (!rec.title && tl.firstUser) { const t = titleFromPrompt(tl.firstUser); if (t && sm.setTitle(rec.id, t, 'first')) log(`title ${rec.id} (first) ${rec.title}`); }
}
// ---- 보조 작업(서브에이전트) 감시 — 세션마다 SubagentWatcher 하나(읽기 전용, daemon/subagents.mjs, 2026-09-11) ----
// 목록·상태·횟수가 바뀌면 전체 방송(작업목록의 ⁺N 표시용). 기록 본문은 그 보조를 보고 있는(attachSub) 화면에만 보낸다.
const subs = new Map();      // 세션 id → SubagentWatcher
const subsSent = new Map();  // 세션 id → 마지막으로 방송한 version
function subsFor(rec) {
  if (!rec?.recordPath) return null;
  let w = subs.get(rec.id);
  if (!w || w.recordPath !== rec.recordPath) { w = new SubagentWatcher(rec, log); subs.set(rec.id, w); subsSent.delete(rec.id); }
  return w;
}
const subsList = (id) => subs.get(id)?.list() || [];
const allSubs = () => { const o = {}; for (const [id, w] of subs) if (w.subs.size) o[id] = w.list(); return o; };
function pumpSubs(rec, force = false) {
  const w = subsFor(rec); if (!w) return;
  const busy = rec.status === 'busy' || rec.status === 'attention';
  w.scan(busy, force);
  if (!w.subs.size) return;
  const { updates } = w.poll(tails.get(rec.id) || null, busy);
  if (subsSent.get(rec.id) !== w.version) { subsSent.set(rec.id, w.version); broadcast({ type: 'subagents', id: rec.id, list: w.list() }); }
  for (const u of updates) for (const c of clients) if (c.attached === rec.id && c.attachedSub === u.key) send(c, { type: 'subtranscript', id: rec.id, key: u.key, items: u.items });
}
// ---- 배경 작업(v2.80, 2026-10-07 사용자 신고): 배경 명령·감시·코덱스 위임이 남았는데 메인·보조가 쉬면 초록불(완료)이 켜지던 문제 ----
// 기록의 시작("running in background with ID")과 끝(같은 task-id 알림·TaskStop·감시 만료)을 짝지어 남은 것을 센다(transcript.mjs backgroundPending).
// 지금 CLI 프로세스(sm.live) 이전에 시작한 것은 죽은 것으로 본다. 바뀌면 {type:'bg', id, list} 방송 — 화면은 대기여도 '배경 작업 중'(파란 도는 고리).
const bgSent = new Map(); // 세션 id → 마지막으로 방송한 목록 서명
function bgFor(id) {
  const st = sm.live.get(id); const tl = tails.get(id);
  if (!st || !tl || typeof tl.backgroundPending !== 'function') return [];
  return tl.backgroundPending(st.procAt || 0);
}
const allBg = () => { const o = {}; for (const id of tails.keys()) { const l = bgFor(id); if (l.length) o[id] = l; } return o; };
function pumpBg(rec) {
  const list = bgFor(rec.id); const sig = list.map(b => b.id).join(',');
  if ((bgSent.get(rec.id) ?? '') === sig) return;
  bgSent.set(rec.id, sig); broadcast({ type: 'bg', id: rec.id, list });
}
setInterval(() => {
  const now = Date.now();
  for (const rec of sm.list()) {
    const fast = rec.status === 'busy' || rec.status === 'attention' || now < (hotUntil.get(rec.id) || 0);
    const tl = tails.get(rec.id);
    if (!fast && tl && now - (tl.polledAt || 0) < POLL_SLOW_MS) continue;
    pumpTail(rec);
    try { pumpSubs(rec); } catch (e) { log(`subs ${rec.id}: ${e.message}`); }
    try { pumpBg(rec); } catch (e) { log(`bg ${rec.id}: ${e.message}`); }
  }
  for (const id of [...tails.keys()]) if (!sm.get(id)) { tails.delete(id); hotUntil.delete(id); subs.delete(id); subsSent.delete(id); bgSent.delete(id); }
}, POLL_FAST_MS);

/** 이전 대화(요청·답만)를 새 에이전트에 넘길 글로 묶는다. 최근 것부터 8천 자 안쪽. */
function buildHandoff(items, rec) {
  const lines = [];
  for (const it of items) {
    if (it.kind === 'user') lines.push(`[사용자]\n${it.text}`);
    else if (it.kind === 'assistant') lines.push(`[이전 어시스턴트]\n${it.text}`);
    else if (it.kind === 'tool') lines.push(`(도구 ${it.name}: ${it.detail || ''})`);
  }
  let body = lines.join('\n\n');
  if (body.length > 8000) body = '…(앞부분 생략)…\n\n' + body.slice(-8000);
  const from = `${adapterOrDefault(rec.agent)?.table.label || '다른 에이전트'} ${rec.modelLabel || rec.model} · ${rec.effort}`;
  return `[이전 대화 이어받기 — ${from} 세션에서 옮겨 옴, 폴더 ${rec.cwd}]\n아래는 지금까지의 대화다. 이미 끝난 작업은 다시 하지 말고, 결정된 내용은 그대로 따른다.\n\n${body || '(이전 대화 없음)'}`;
}

// ---- http ----
const MIME = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };
const VENDOR = {
  '/vendor/xterm.js': path.join(ROOT, 'node_modules/@xterm/xterm/lib/xterm.js'),
  '/vendor/xterm.css': path.join(ROOT, 'node_modules/@xterm/xterm/css/xterm.css'),
  '/vendor/addon-fit.js': path.join(ROOT, 'node_modules/@xterm/addon-fit/lib/addon-fit.js'),
};
function serveFile(res, file, req = null) {
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  // 영상(튜토리얼 덱 시연, v2.95)은 구간 요청(Range)을 받아야 재생 막대로 건너뛸 수 있다
  const m = path.extname(file) === '.mp4' && /^bytes=(\d*)-(\d*)$/.exec(req?.headers?.range || '');
  if (m) {
    const size = fs.statSync(file).size; let a = m[1] === '' ? size - Number(m[2]) : Number(m[1]); let b = m[1] !== '' && m[2] !== '' ? Number(m[2]) : size - 1;
    a = Math.max(0, a); b = Math.min(size - 1, b);
    if (!(a <= b)) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${a}-${b}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, 'Cache-Control': 'no-store' });
    return fs.createReadStream(file, { start: a, end: b }).pipe(res);
  }
  if (path.extname(file) === '.mp4') res.setHeader('Accept-Ranges', 'bytes');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => { const s = Buffer.concat(chunks).toString('utf8'); if (!s) return resolve({}); try { resolve(JSON.parse(s)); } catch { reject(new Error('bad json')); } }); req.on('error', reject);
});
// 모듈 라우트 전용 출처 검사(F2) — Origin이 없으면(curl 등 로컬 도구) 통과, 있으면 이 데몬 주소만 허용. Sec-Fetch-Site도 같은 기준으로 본다.
const sameOrigin = (req) => {
  const o = req.headers.origin;
  if (o && o !== `http://127.0.0.1:${PORT}` && o !== `http://localhost:${PORT}`) return false;
  const s = req.headers['sec-fetch-site'];
  if (s && s !== 'same-origin' && s !== 'none') return false;
  return true;
};
/** 화면에서 누른 호출인가(업데이트 칸의 받아 놓기 · 고르기 — apply-now 의 문턱과 같은 기준). 출처 표시가 없는 로컬 호출은 아니다. */
const pageCall = (req) => { const o = req.headers.origin; return o === `http://127.0.0.1:${PORT}` || o === `http://localhost:${PORT}` || (!o && req.headers['sec-fetch-site'] === 'same-origin'); };
const MODULE_ACTION_RE =new RegExp(`^/api/modules/(${NAME_RE.source.slice(1, -1)})/(remove|restart)$`);
const MODULE_GRANTS_RE = new RegExp(`^/api/modules/(${NAME_RE.source.slice(1, -1)})/grants$`);
const CATALOG_INSTALL_RE = new RegExp(`^/api/catalog/(${NAME_RE.source.slice(1, -1)})/install$`);

/** zip 버퍼 → 설치(zip 업로드·카탈로그 공용). 거부될 zip 이면 실행 중인 모듈을 건드리지 않고(F6), 실패하면 돌던 모듈을 되살린다. { status, body }. */
async function installFromBuffer(buf, { allow, via }) {
  const pre = inspectZip(buf, { faceVersion: VERSION });
  const name = pre.name && NAME_RE.test(pre.name) ? pre.name : null;
  const wasRunning = !!(name && mods.list().find(m => m.name === name && m.status === 'running'));
  try {
    if (name && pre.errors.length === 0) await mods.stop(name);
    const r = installZip(buf, { modulesDir: MODULES_DIR, faceVersion: VERSION, allowUnofficial: allow });
    log(`module install ${r.name} v${String(r.version).slice(0, 40)} official=${r.official} unofficialAllowed=${allow} via=${via}`);
    mods.scan(); mods.start(r.name);
    return { status: 201, body: r };
  } catch (e) {
    if (wasRunning) { mods.scan(); mods.start(name); }
    if (e.code === 'UNOFFICIAL') { log(`409 module install unofficial: ${String(e.inspect?.name).slice(0, 40)} via=${via}`); return { status: 409, body: { error: 'unofficial', ...e.inspect } }; }
    log(`400 module install: ${String(e.message).slice(0, 200)} via=${via}`); return { status: 400, body: { error: e.message } };
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const p = url.pathname;
  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return serveFile(res, path.join(APP, 'index.html'));
    if (req.method === 'GET' && p.startsWith('/app/')) return serveFile(res, path.join(APP, path.normalize(p.slice(5)).replace(/^([.][.][\\/])+/, '')), req);
    if (req.method === 'GET' && VENDOR[p]) return serveFile(res, VENDOR[p]);
    if (req.method === 'GET' && p === '/favicon.ico') { res.writeHead(204); return res.end(); }
    // 전부 종료 중(v2.97)에는 새 세션·재개·전송을 받지 않는다 — 정리하는 사이에 새 CLI 가 떠서 남는 일이 없게(종료 요청·조회는 그대로)
    if (shuttingDown && req.method !== 'GET' && p !== '/api/shutdown') return json(res, 503, { error: 'IRIS 가 종료하는 중입니다' });
    // autoResume = 끊긴 세션 이어 열기의 지금 판정(요청 때마다 지금 설정으로) — 화면이 source 가 'env' 이면 스위치를 잠근다. 실제 적용은 다음에 켤 때다.
    if (req.method === 'GET' && p === '/api/health') {
      const info = { ok: true, version: VERSION, about: ABOUT, pid: process.pid, uptime: process.uptime(), sessions: sm.list().length, root: WS_ROOT, rootName: rootName(WS_ROOT), features: features() };
      info.autoResume = autoResumeState(settings.get());
      return json(res, 200, info);
    }
    if (req.method === 'GET' && p === '/api/settings') return json(res, 200, settings.get());
    if (req.method === 'PUT' && p === '/api/settings') {
      const b = await readBody(req);
      // 모듈 창구의 동의(moduleGrants)는 이 길로 바꾸지 못한다 — 화면에서 누른 호출만 받는 /api/modules/<이름>/grants 로만(대화의 에이전트가 스스로 켜지 못하게).
      if (b && typeof b === 'object' && !Array.isArray(b)) delete b.moduleGrants;
      const saved = settings.set(b);
      // 붙어 있는 화면 모두에 알린다 — 다른 창(브라우저 탭)이 옛 사본을 들고 있다가 나중에 통째로 저장해 이 변경을 되돌리지 않게
      try { if (b && typeof b === 'object' && !Array.isArray(b)) { const { updatedAt: _drop, ...patch } = b; broadcast({ type: 'settings', patch, updatedAt: saved.updatedAt, from: String(req.headers['x-iris-client'] || '').slice(0, 40) }); } } catch {}
      return json(res, 200, saved);
    }
    // ---- 플래너: 달력 보기 · 끝냄 · 되돌리기 · 제안에 답하기(daemon/planner.mjs 가 전부 맡는다) ----
    if (p.startsWith('/api/planner/')) return await planner.route(req, res, { url, json, readBody, sameOrigin });
    if (req.method === 'GET' && p === '/api/agents') return json(res, 200, activeAgentsMap(AGENTS));
    // 잠든 에이전트 목록(2026-09-23 다른 선생님 PC: Codex 버튼이 없어 고장으로 보였다) — /api/agents 모양은 그대로 두고 따로 준다.
    if (req.method === 'GET' && p === '/api/agents/sleeping') return json(res, 200, { sleeping: sleepingAgents() });
    // v2.76: 버튼 옆 안내의 재료 — 에이전트별 계정 수(null = 판단 안 함)·프로그램 없음·잠든 목록.
    if (req.method === 'GET' && p === '/api/agents/status') return json(res, 200, agentStatus());
    if (req.method === 'GET' && p === '/api/antigravity/status') return json(res, 200, agyStatus.current() || { state: 'unknown' });
    if (req.method === 'GET' && p === '/api/limits') return json(res, 200, await readLimits({ skip: AGY_LOCKED ? ['google'] : [] })); // 헤더 배터리 셋의 판정은 limits.mjs 한 곳 — 잠긴 PC 에서는 구글 값을 셈하지도 싣지도 않는다
    // 메모리 계기판(v2.78): 최근 30분 기록 · 많이 차지하는 것(펼쳤을 때만, 8초 캐시) · 잔여물 미리보기(종료 안 함, 같은 출처만)
    if (req.method === 'GET' && p === '/api/memory') return json(res, 200, memory.history());
    if (req.method === 'GET' && p === '/api/memory/top') return json(res, 200, await memory.top());
    if (req.method === 'POST' && p === '/api/memory/sweep-preview') {
      if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden origin' });
      return json(res, 200, await memory.sweepPreview());
    }
    if (req.method === 'POST' && p === '/api/dash/ensure') { const d = await ensureDash(); log(`dash ensure: ${d.message}`); return json(res, d.alive ? 200 : 503, d); }
    if (req.method === 'POST' && p === '/api/wake') {
      // 잠든 에이전트 수동으로 깨우기(installer Task 17) — 대시보드에서 relay 로그인 뒤 다시 시도할 때도 쓸 수 있는 멱등 경로.
      const b = await readBody(req);
      const agent = String(b.agent || '');
      if (!KNOWN_AGENTS.includes(agent)) return json(res, 400, { error: `알 수 없는 에이전트: ${agent}` });
      const { active } = wake(agent, { log: (m) => log(`wake: ${m}`) });
      broadcast(agentsMsg());
      return json(res, 200, { ok: true, active });
    }
    // ---- 모듈(계약 v1): 목록 · zip 설치 · 제거 · 재시작. 본체는 모듈 이름을 모른다 — 전부 module.json 에서 온다. ----
    if (req.method === 'GET' && p === '/api/modules') return json(res, 200, { list: mods.list(), dir: MODULES_DIR });
    if (req.method === 'POST' && p === '/api/modules/install') {
      if (!sameOrigin(req) || !req.headers['x-file-name']) { log(`403 module install: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      const chunks = []; let size = 0;
      const allow = url.searchParams.get('allowUnofficial') === '1';
      try {
        await new Promise((resolve, reject) => { req.on('data', (c) => { size += c.length; if (size > 50 * 1024 * 1024) { req.pause(); const e = new Error('too large (50MB)'); e.code = 'TOO_LARGE'; reject(e); } else chunks.push(c); }); req.on('end', resolve); req.on('error', reject); });
      } catch (e) {
        res.setHeader('Connection', 'close'); json(res, 413, { error: e.message }); setImmediate(() => { try { req.destroy(); } catch {} }); log('413 module install: too large'); return;
      }
      const r = await installFromBuffer(Buffer.concat(chunks), { allow, via: `zip ${size}B` });
      return json(res, r.status, r.body);
    }
    // ---- 카탈로그(v2.53): 공식 IRIS 모듈 목록 + 설치 여부. 「설치」는 그때만 GitHub 릴리스에서 zip 을 받아 같은 설치 길(서명 필수)로. ----
    if (req.method === 'GET' && p === '/api/catalog') return json(res, 200, { list: mergeCatalog(loadCatalog(), mods.list()) });
    const cm = p.match(CATALOG_INSTALL_RE);
    if (cm && req.method === 'POST') {
      if (!sameOrigin(req)) { log(`403 catalog install: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      const entry = loadCatalog().find(c => c.name === cm[1]);
      if (!entry) return json(res, 404, { error: `not in catalog: ${cm[1]}` });
      let z;
      try { z = await fetchReleaseZip(entry); log(`catalog fetch ${entry.name} ${z.asset} v${z.version} ${z.buf.length}B${z.viaFallback ? ' (release lookup failed → mirror, catalog fallback version)' : ''}`); }
      catch (e) { log(`502 catalog fetch ${entry.name}: ${String(e.message).slice(0, 200)}`); return json(res, 502, { error: `download failed: ${e.message}` }); }
      const r = await installFromBuffer(z.buf, { allow: false, via: `catalog ${z.asset}` });
      return json(res, r.status, r.body);
    }
    // ---- 인수 문서(설치 패키지 v2, Task 21): 상태·카드 읽기 / 「설치 이어하기」 / 「나중에」. POST 는 같은 출처만. ----
    if (req.method === 'GET' && p === '/api/handoff') return json(res, 200, handoff.info());
    // ---- 튜토리얼·온톨로지·도구(v2.90, 설계 = docs\설계-튜토리얼-2026-10-19.md). 쓰는 길은 전부 같은 출처만. ----
    if (req.method === 'GET' && p === '/api/tutorial') return json(res, 200, { ...handoff.info().tutorial, root: WS_ROOT, rootName: path.basename(WS_ROOT), leadAgent: handoff.info().leadAgent, year: new Date().getFullYear(), month: new Date().getMonth() + 1 });
    if (req.method === 'GET' && p === '/api/tutorial/existing') return json(res, 200, listExisting(WS_ROOT)); // v2.95 다시 보기 = 이미 있는 R/D/P(읽기만)
    if (req.method === 'POST' && (p === '/api/tutorial/plan' || p === '/api/tutorial/structure' || p === '/api/tutorial/done' || p === '/api/tutorial/prefs' || p === '/api/ontology/rebuild' || p === '/api/open-folder')) {
      if (!sameOrigin(req)) { log(`403 ${p}: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      const b = await readBody(req);
      if (p === '/api/tutorial/plan') return json(res, 200, planStructure(WS_ROOT, b.spec));
      if (p === '/api/tutorial/done') return json(res, 200, handoff.finishTutorial({ skipped: !!b.skipped }));
      if (p === '/api/tutorial/prefs') return json(res, 200, handoff.setTutorialPrefs(b)); // v2.95 성별·보던 쪽
      if (p === '/api/tutorial/structure') {
        let r; try { r = createStructure(WS_ROOT, b.spec, { log }); } catch (e) { log(`tutorial structure 실패: ${e?.message || e}`); return json(res, 500, { ok: false, errors: [{ where: '', message: `폴더를 만들지 못했습니다: ${e?.message || e}` }] }); }
        if (!r.ok) return json(res, 400, r);
        r.ontology = await runOntology(WS_ROOT, { python: ontologyPython(WS_ROOT, pythonExe()), log });
        return json(res, 200, r);
      }
      if (p === '/api/ontology/rebuild') { const o = await runOntology(WS_ROOT, { python: ontologyPython(WS_ROOT, pythonExe()), log }); return json(res, 200, { ontology: o, graph: ontologyGraph(WS_ROOT) }); }
      // 폴더 열기(튜토리얼 「폴더 열기」·온톨로지 노드): 영혼 폴더 안의 **폴더**만, explorer.exe 에 경로 하나만 넘긴다.
      const dir = path.resolve(WS_ROOT, String(b.rel || ''));
      if (!(dir + path.sep).toLowerCase().startsWith((path.resolve(WS_ROOT) + path.sep).toLowerCase()) || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return json(res, 404, { error: '영혼 폴더 안의 폴더만 열 수 있습니다' });
      // windowsHide 를 주지 않는다 — explorer.exe 는 받은 SW_HIDE 를 새 폴더 창에 그대로 써서 창이 "열렸지만 안 보이는" 상태가 된다(2026-10-21 실측·사용자 신고, v2.92).
      try { spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref(); log(`open-folder ${dir}`); return json(res, 200, { ok: true }); }
      catch (e) { return json(res, 500, { error: e.message }); }
    }
    if (req.method === 'GET' && p === '/api/relay/ready') {
      const agent = url.searchParams.get('agent') === 'codex' ? 'codex' : 'claude';
      if (!dashDir()) return json(res, 200, { ready: true, relay: false }); // 중계기 도구가 없는 설치 — 확인할 것이 없다
      return json(res, 200, { ready: await relayReady(agent), relay: true, agent });
    }
    if (req.method === 'GET' && p === '/api/ontology/graph') return json(res, 200, ontologyGraph(WS_ROOT));
    // 판 B: 설치된 도구(출처 base·iris·manual 붙임) + 엄선 목록 상태. 설치·제거는 같은 출처만, 한 번에 하나(엔진 큐).
    // agents = 이 PC 에서 쓰는 에이전트 이름들(도구 화면이 Antigravity 탭을 보일지 정한다, 2026-11-25)
    // 안티그래비티 프로그램이 없는 PC(state = missing)에서는 탭도 줄도 내놓지 않는다 — .gemini 폴더만 남아 있어도(2026-11-25 코덱스 검토 2번).
    if (req.method === 'GET' && p === '/api/tools') {
      // 화면 잠금(2026-11-27): 잠겨 있으면 탭은 보이되(agents 에 남는다) 줄은 내놓지 않고 ~/.gemini 도 읽지 않는다 — 화면은 locked 를 보고 「곧 열립니다」만 적는다.
      const agentIds = Object.keys(activeAgentsMap(AGENTS)).filter((a) => a !== 'antigravity' || agyStatus.current()?.state !== 'missing');
      const list = tools.annotate(listTools(WS_ROOT, AGY_LOCKED ? { antigravity: false } : {})); const keep = (rows) => (rows || []).filter((r) => r.agent !== 'antigravity' || (!AGY_LOCKED && agentIds.includes('antigravity')));
      const skills = keep(list.skills), mcp = keep(list.mcp), plugins = keep(list.plugins);
      return json(res, 200, { ...list, counts: { skills: skills.length, mcp: mcp.length, plugins: plugins.length }, skills, mcp, plugins, catalog: tools.status(), agents: agentIds, locked: AGY_LOCKED ? ['antigravity'] : [] });
    }
    if (req.method === 'POST' && (p === '/api/tools/install' || p === '/api/tools/remove' || p === '/api/tools/cancel')) {
      if (!sameOrigin(req)) { log(`403 tools: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      const b = await readBody(req); const id = String(b?.id || '');
      if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(id)) return json(res, 400, { error: 'bad id' });
      const r = p.endsWith('/install') ? await tools.install(id) : p.endsWith('/remove') ? await tools.remove(id) : await tools.cancelRemove(id);
      return json(res, r.ok ? 200 : 409, r);
    }
    if (req.method === 'POST' && (p === '/api/handoff/resume' || p === '/api/handoff/dismiss')) {
      if (!sameOrigin(req)) { log(`403 handoff ${p}: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      if (p === '/api/handoff/dismiss') { handoff.dismiss(); return json(res, 200, { ok: true, ...handoff.info() }); }
      const r = handoff.resume();
      return json(res, r.ok ? 200 : 400, r);
    }
    // ---- 인증(v2.84): 열쇠 만료 상태·다시 확인·갱신. 쓰기는 같은 출처만. ----
    // ?fresh=1(2026-11-25) = 설정의 계정 · 보안을 열 때: 사본이 1분보다 오래됐으면 다시 읽고 답한다(30분 주기만 기다리지 않게). 읽기만 — 바깥에 묻지 않는다.
    if (req.method === 'GET' && p === '/api/auth') {
      if (auth.available && !auth.info) await auth.refresh();
      else if (auth.available && url.searchParams.get('fresh') === '1') await auth.refreshIfStale(60_000).catch(() => {});
      return json(res, 200, auth.public());
    }
    if (p.startsWith('/api/auth/') && req.method === 'POST') {
      if (!sameOrigin(req)) { log(`403 auth ${p}: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      if (p === '/api/auth/refresh') { await auth.refresh(); return json(res, 200, auth.public()); }
      if (p === '/api/auth/renew') { const b = await readBody(req); const r = await auth.renew(String(b.id || '')); return json(res, r.ok ? 200 : 400, { ...r, auth: auth.public() }); }
    }
    // ---- IRIS Doctor 입구: 상태 요약 읽기(열쇠 없음 · 계정 이름은 실음 — 2026-12-03 창의 계정 띠, 그래서 읽기도 같은 출처만) · 열기(같은 출처만). Doctor 가 없으면 404. 상태를 읽지 못해도 열기는 된다. ----
    if (p === '/api/doctor' || p === '/api/doctor/open' || p === '/api/doctor/checkup' || p === '/api/doctor/records' || p === '/api/doctor/connect' || p === '/api/doctor/connect/cancel' || p === '/api/doctor/connect/reopen' || p === '/api/doctor/treat' || p === '/api/doctor/treat/answer' || p === '/api/doctor/treat/stop') {
      const d = doctor.public();
      if (!d.available) return json(res, 404, { error: 'not found' });
      // 창 안 치료(2026-12-04): 상태 읽기는 같은 출처만(계획 · 결과의 글이 실린다) · 시작 · 답 · 멈추기는 **화면에서 누른 호출만**(pageCall — 대화의 에이전트가 주소를 직접 불러 치료를 시작하거나 계획에 대신 답하지 못하게).
      // 적어 준 증상 · 계획 · 결과의 글은 로그에 싣지 않는다(로그에는 낱말만 — daemon/doctor.mjs).
      if (p.startsWith('/api/doctor/treat')) {
        if (req.method === 'GET' && p === '/api/doctor/treat') {
          if (!sameOrigin(req)) { log(`403 doctor treat status: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
          return json(res, 200, await doctor.treatStatus());
        }
        if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
        if (!sameOrigin(req) || !pageCall(req)) { log(`403 doctor treat: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { ok: false, why: 'forbidden' }); }
        if (p === '/api/doctor/treat/stop') return json(res, 200, await doctor.treatStop());
        const b = await readBody(req).catch(() => ({}));
        if (p === '/api/doctor/treat/answer') return json(res, 200, await doctor.treatAnswer(b?.answer === 'yes' ? 'yes' : b?.answer === 'no' ? 'no' : ''));
        return json(res, 200, await doctor.treatStart(typeof b?.symptom === 'string' ? b.symptom : null));
      }
      // 창 안 계정 연결(2026-12-04): 상태 읽기는 같은 출처만 · 시작 · 취소 · 다시 열기는 **화면에서 누른 호출만**(pageCall — 출처 표시 없는 로컬 호출이 브라우저 로그인을 띄우지 못하게).
      // 주고받는 것은 상태 낱말 · 까닭 낱말 · 남은 초뿐이다(열쇠 · 계정 이름 · 로그인 주소 없음).
      if (p.startsWith('/api/doctor/connect')) {
        if (req.method === 'GET' && p === '/api/doctor/connect') {
          if (!sameOrigin(req)) { log(`403 doctor connect status: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
          return json(res, 200, await doctor.connectStatus());
        }
        if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
        if (!sameOrigin(req) || !pageCall(req)) { log(`403 doctor connect: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { ok: false, why: 'forbidden' }); }
        if (p === '/api/doctor/connect/cancel') return json(res, 200, await doctor.connectCancel());
        if (p === '/api/doctor/connect/reopen') return json(res, 200, await doctor.connectReopen());
        const b = await readBody(req).catch(() => ({}));
        return json(res, 200, await doctor.connect(String(b?.service || ''), { mode: b?.mode === 'verify' ? 'verify' : 'link', issue: b?.issue === 'key' || b?.issue === 'private' ? b.issue : null }));
      }
      // 검진(읽기만 — Doctor 가 검진표를 이 PC 의 기록에 남긴다) · 기록 읽기. 검진은 누를 때만 돈다.
      if (req.method === 'GET' && p === '/api/doctor/records') return json(res, 200, await doctor.records());
      if (req.method === 'POST' && p === '/api/doctor/checkup') {
        if (!sameOrigin(req)) { log(`403 doctor checkup: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
        return json(res, 200, await doctor.checkup({ fresh: url.searchParams.get('fresh') === '1' }));
      }
      if (req.method === 'GET' && p === '/api/doctor') {
        // 답에 계정 이름이 실린다 — 다른 사이트의 페이지가 부른 것이면 주지 않는다(로그에는 출처만, 이름은 적지 않는다)
        if (!sameOrigin(req)) { log(`403 doctor status: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
        return json(res, 200, { ...d, link: await doctor.status({ fresh: url.searchParams.get('fresh') === '1' }) });
      }
      if (req.method === 'POST' && p === '/api/doctor/open') {
        if (!sameOrigin(req)) { log(`403 doctor open: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
        return json(res, 200, await doctor.open());
      }
    }
    // ---- 의견 보내기(v2.105): 정보 줄 읽기는 바깥 연결 없음. 보내기는 같은 출처만 + 누를 때만 바깥(IRIS 공용 DB) 연결. ----
    if (req.method === 'GET' && p === '/api/feedback') return json(res, 200, { info: feedbackInfo(updater.installed()), fallback: FEEDBACK_FALLBACK });
    if (req.method === 'POST' && p === '/api/feedback') {
      if (!sameOrigin(req)) { log(`403 feedback: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      let b; try { b = await readBody(req); } catch { return json(res, 400, { ok: false, error: 'bad' }); }
      // 시험 데몬(포트 ≠ 3458)은 받는 곳을 따로 정해 주지 않으면 진짜 의견함으로 보내지 않는다(2026-11-23 사고: 검사 둘이 같은 시험 포트를 써서
      // 한 검사의 시험 글 2통이 가짜 의견함 설정이 없는 다른 검사의 데몬을 거쳐 진짜 의견함 · 메일로 나갔다). 화면은 평소의 실패 길(홈페이지 주소)을 보인다.
      if (PORT !== 3458 && !process.env.IRIS_FACE_FEEDBACK_URL) { log('feedback: refused — 시험 데몬은 진짜 의견함으로 보내지 않음'); return json(res, 400, { ok: false, error: 'offline' }); }
      const r = await sendFeedback(b, { info: feedbackInfo(updater.installed()) });
      log(`feedback: ${r.ok ? `sent ${r.receipt}` : `failed ${r.error}`}`); // 내용·이메일은 로그에 싣지 않는다
      return json(res, r.ok ? 200 : 400, r);
    }
    // ---- 하루 한 번 새 판 · 공지 확인(checkin.mjs): 읽기 하나 + 쓰기 셋. 설치 번호를 돌려주는 곳은 이 읽기 하나뿐이다(화면의 「보낸 내용 보기」). ----
    if (req.method === 'GET' && p === '/api/checkin') {
      if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden origin' });
      return json(res, 200, checkin.info());
    }
    if (req.method === 'POST' && (p === '/api/checkin/ack' || p === '/api/checkin/off' || p === '/api/checkin/notices/dismiss')) {
      // 쓰는 창구 셋은 **화면에서 누른 호출만** 받는다(적용 창구 apply-now 와 같은 문턱 — 알림에 답하기 · 끄기 · 공지 닫기는 사용자가 한다).
      // 출처 표시가 없는 로컬 호출(대화의 에이전트가 주소를 직접 부르는 경우)은 403. 헤더는 로컬 프로그램이 흉내 낼 수 있으니 인증이 아니라 문턱이다.
      if (!sameOrigin(req) || !pageCall(req)) { log(`403 checkin ${p}: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { ok: false, why: 'forbidden', reason: 'IRIS 화면에서 사용자가 눌러야 합니다.' }); }
      const b = await readBody(req);
      if (p === '/api/checkin/ack') return json(res, 200, { ok: true, checkin: checkin.ack() }); // 알렸다고 적는다 — 보내는 것은 다음 차례부터
      if (p === '/api/checkin/off') { const r = await checkin.off({ forget: b?.forget === true }); return json(res, 200, { ...r, checkin: checkin.info(), update: updater.info() }); }
      const r = checkin.dismiss(b?.id);
      return json(res, r.ok ? 200 : 404, { ...r, notices: checkin.notices() });
    }
    // ---- 업데이트(v2.58): 확인·설정·내려받기·적용. 전부 같은 출처만(화면에서만 부른다). ----
    if (req.method === 'GET' && p === '/api/update') return json(res, 200, updater.info());
    // 대화형 업데이트의 명령 창구: 세션에만 준 열쇠로 가린다(웹 쪽은 못 부른다). 적용은 이 창구에 없다 — 사용자가 화면의 확인 카드에서 누른다.
    if (req.method === 'POST' && p === '/api/update/cli') {
      if (req.headers.origin) return json(res, 403, { ok: false, text: 'forbidden' }); // 브라우저가 부르는 길이 아니다
      const r = await updateChat.handle(req.headers, await readBody(req)); return json(res, r.code, r.out);
    }
    // 업데이트 칸(2026-11-26): 비교 자료 읽기 · 새 판 받아 놓기 · 고른 것 받기. 설치는 여기서 하지 않는다(확인 카드 → apply-now).
    if (req.method === 'GET' && p === '/api/update/review') return json(res, 200, updateChat.review({ settings: settings.get() }));
    if (req.method === 'POST' && (p === '/api/update/stage' || p === '/api/update/choose')) {
      // 받아 놓기 · 고르기는 **화면에서 누른 호출만** 받는다(적용 창구 apply-now 와 같은 문턱): Origin 이 이 창의 주소이거나 Sec-Fetch-Site: same-origin.
      // 출처 표시가 없는 로컬 호출(대화의 에이전트가 주소를 직접 부르는 경우)은 403 — 고르는 것은 사용자다. 헤더는 로컬 프로그램이 흉내 낼 수 있으니 인증이 아니라 문턱이다.
      if (!sameOrigin(req) || !pageCall(req)) { log(`403 update ${p}: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { ok: false, why: 'forbidden', reason: '업데이트 칸은 IRIS 화면에서 사용자가 눌러야 합니다.' }); }
      if (p === '/api/update/stage') { const r = await updateChat.stage(); return json(res, 200, { ...r, review: updateChat.review({ settings: settings.get() }) }); }
      const r = await updateChat.choose(await readBody(req), { settings: settings.get() });
      return json(res, 200, { ...r, info: updater.info() });
    }
    if (p.startsWith('/api/update/') && req.method === 'POST') {
      if (!sameOrigin(req)) { log(`403 update ${p}: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      if (p === '/api/update/check') { try { const info = await updater.check(); noteUpdate(() => updateChat.noteChecked(info)); return json(res, 200, info); } catch (e) { noteUpdate(() => updateChat.note('checked', { via: 'screen', ok: false, reason: e.message })); log(`502 update check: ${String(e.message).slice(0, 200)}`); return json(res, 502, { error: e.message }); } }
      if (p === '/api/update/settings') { const b = await readBody(req); return json(res, 200, updater.setEnabled(b.enabled !== false)); }
      if (p === '/api/update/apply') { const r = await updater.apply(); const out = { ...r, info: updater.info() }; noteUpdate(() => updateChat.noteDownload(out)); return json(res, r.ok ? 200 : 400, out); }
      // 비밀 금고(v2.62): 보관된 복구 문구를 엔진의 화면 창으로만 보여 준다. 문구는 데몬·응답·로그를 거치지 않는다(STA PowerShell 5.1 필요).
      if (p === '/api/vault/reveal') {
        if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden origin' });
        const script = path.join(WS_ROOT, '_agent', 'setup', 'secrets-vault.ps1');
        if (!fs.existsSync(script)) return json(res, 404, { error: 'secrets-vault.ps1 없음(세팅 전이거나 가이드 v13 이전)' });
        const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        const r = await new Promise((resolve) => {
          const child = spawn(ps, ['-STA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Action', 'ShowRecovery', '-SoulRoot', WS_ROOT], { env: applyReceiptEnv({ ...process.env }), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
          let err = ''; child.stderr.on('data', (d) => { err += d.toString('utf8'); if (err.length > 4000) err = err.slice(-2000); });
          child.on('close', (code) => resolve({ code, err })); child.on('error', (e) => resolve({ code: -1, err: e.message }));
        });
        log(`vault reveal exit=${r.code}`);
        return json(res, r.code === 0 ? 200 : 400, r.code === 0 ? { ok: true } : { error: (r.err.split(/\r?\n/).find((l) => /복구문구|봉투|STA|error/i.test(l)) || r.err.trim().split(/\r?\n/).pop() || `exit ${r.code}`).slice(0, 300) });
      }
      if (p === '/api/update/apply-now') {
        // 적용은 **화면에서 사용자가 누른 것**만 받는다(2026-11-26 — 대화형 업데이트를 넣으며 조임). 지금까지는 출처 표시가 없는 로컬 호출도 받았다 —
        // 이 창구를 부르는 것은 화면의 확인 카드 하나뿐이고(브라우저는 같은 출처의 POST 에 Origin · Sec-Fetch-Site 를 늘 싣는다), 대화의 에이전트가 주소를 직접 불러 사용자 확인을 건너뛰는 길을 막는다.
        // 같은 PC 의 프로그램이 마음먹고 표시를 흉내 내는 것까지 막는 장치는 아니다(적용기를 직접 실행할 수도 있다) — 실수와 "다른 방법으로 적용"을 막는 문턱이다.
        const o = req.headers.origin, fromPage = o === `http://127.0.0.1:${PORT}` || o === `http://localhost:${PORT}` || (!o && req.headers['sec-fetch-site'] === 'same-origin');
        if (!fromPage) { log('403 update apply-now: not from the page'); return json(res, 403, { ok: false, reason: '적용은 IRIS 화면의 확인 카드에서 사용자가 눌러야 합니다.' }); }
        const r = updater.applyNow();
        if (!r.ok) return json(res, 400, r);
        // 업데이트 칸에서 고른 "새 기능을 켤지"를 적용기에 넘기기 직전에 설정에 적는다(설정 파일은 새 판으로 옮겨 간다 — 옛 판은 모르는 키를 그냥 둔다)
        noteUpdate(() => { const patch = updateChat.featurePatch({ consume: true }); if (Object.keys(patch).length) { settings.set(patch); log(`update features: ${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(',')}`); } });
        noteUpdate(() => updateChat.noteHandoff(updater.info()));
        json(res, 200, r); log('update apply-now: shutting down for the updater'); setTimeout(shutdown, 300); return;   // ⏻ 와 같은 경로 — 적용기가 폴더를 바꾸고 다시 띄운다
      }
    }
    // 모듈 창구의 동의(계약 v2): 화면에서 누른 호출만 받는다. 그 모듈이 쓴다고 적은 창구만 켤 수 있다. 로그에는 이름과 켬 · 끔만.
    const mg = p.match(MODULE_GRANTS_RE);
    if (mg && req.method === 'POST') {
      if (!sameOrigin(req) || !pageCall(req)) { log(`403 module grants: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { ok: false, error: 'forbidden origin' }); }
      const name = mg[1]; const row = mods.list().find((m) => m.name === name);
      if (!row) return json(res, 404, { ok: false, error: 'no such module' });
      const b = await readBody(req).catch(() => null);
      const keys = b && typeof b === 'object' && !Array.isArray(b) ? USES.filter((k) => k in b) : [];
      if (!keys.length || keys.some((k) => typeof b[k] !== 'boolean' || (b[k] && !row.uses.includes(k)))) return json(res, 400, { ok: false, error: 'bad grants' });
      const all = moduleGrants(); const next = { calendar: all[name]?.calendar === true, reader: all[name]?.reader === true };
      for (const k of keys) next[k] = b[k];
      settings.set({ moduleGrants: { ...all, [name]: next } });
      log(`module grants ${name}: ${USES.map((k) => `${k}=${next[k] ? 'on' : 'off'}`).join(' ')}`);
      mods.grantsChanged(name);
      return json(res, 200, { ok: true, grants: mods.list().find((m) => m.name === name)?.grants || { calendar: false, reader: false } });
    }
    const mm = p.match(MODULE_ACTION_RE);
    if (mm && req.method === 'POST') {
      if (!sameOrigin(req)) { log(`403 module ${mm[2]}: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      const [, name, act] = mm;
      await mods.stop(name);
      if (act === 'remove') { removeModule(MODULES_DIR, name); log(`module remove ${name}`); mods.scan(); }
      else { mods.scan(); mods.start(name); log(`module restart ${name}`); }
      return json(res, 200, { ok: true, list: mods.list() });
    }
    if (req.method === 'GET' && p === '/api/sessions') return json(res, 200, publicList());
    if (req.method === 'POST' && p === '/api/sessions') {
      const body = await readBody(req);
      await agyGateReady(body.agent);
      const rec = sm.create(body);
      recent.touch(rec.cwd);
      log(`create ${rec.id} pid=${rec.pid} ${rec.cmdline} cwd=${rec.cwd}`);
      return json(res, 201, { ...rec });
    }
    if (req.method === 'GET' && p === '/api/folders') {
      const f = listFolders(); const fresh = await checkFresh();
      const live = {}; for (const s of sm.list()) (live[s.cwd.toLowerCase()] ||= []).push({ id: s.id, agent: s.agent, status: s.status });
      return json(res, 200, { ...f, recent: recent.get(), fresh, live });
    }
    if (req.method === 'POST' && p === '/api/upload') {
      // 사진·파일 첨부: state/uploads/<시각>-<이름> 에 저장하고 절대경로를 돌려준다(요청문에 경로로 삽입)
      //   이 폴더의 파일은 30일 지나면 지워진다(upload-keep.mjs — 아래 시작 구역이 같은 폴더를 넘긴다).
      const name = decodeURIComponent(req.headers['x-file-name'] || 'file.bin').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
      const dir = path.join(STATE, 'uploads'); fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${name}`);
      const chunks = []; let size = 0;
      await new Promise((resolve, reject) => { req.on('data', (c) => { size += c.length; if (size > 50 * 1024 * 1024) { reject(new Error('too large (50MB)')); req.destroy(); } else chunks.push(c); }); req.on('end', resolve); req.on('error', reject); });
      fs.writeFileSync(file, Buffer.concat(chunks)); log(`upload ${path.basename(file)} ${size}B`);
      return json(res, 201, { path: file, size });
    }
    if (req.method === 'GET' && p === '/api/voice/status') return json(res, 200, voice.status());
    if (req.method === 'POST' && p === '/api/transcribe') {
      // 🎤 음성 전사: 본문 = 오디오(webm/wav…), 헤더 x-audio-ext · x-folder-hint(현재 폴더 이름, 용어 힌트에 덧붙임) · x-retry-file(실패한 녹음 재시도)
      const retry = req.headers['x-retry-file'] ? decodeURIComponent(req.headers['x-retry-file']) : '';
      let file;
      if (retry) { if (path.dirname(path.resolve(retry)) !== path.resolve(voice.dir)) return json(res, 403, { error: '재시도는 state\\voice 안의 파일만' }); file = retry; }
      else {
        const chunks = []; let size = 0;
        await new Promise((resolve, reject) => { req.on('data', (c) => { size += c.length; if (size > 100 * 1024 * 1024) { reject(new Error('too large (100MB)')); req.destroy(); } else chunks.push(c); }); req.on('end', resolve); req.on('error', reject); });
        if (!size) return json(res, 400, { error: '오디오가 비어 있습니다' });
        file = voice.saveAudio(Buffer.concat(chunks), req.headers['x-audio-ext'] || 'webm');
      }
      const folderHint = req.headers['x-folder-hint'] ? decodeURIComponent(req.headers['x-folder-hint']) : '';
      try { const out = await voice.transcribe(file, { folderHint }); log(`transcribe ${path.basename(file)} ${out.audioSecs ?? '?'}s → ${out.text.length}c in ${out.wall}s (${out.device})`); return json(res, 200, out); }
      catch (e) { log(`502 transcribe ${path.basename(file)}: ${e.message}`); return json(res, 502, { error: e.message, file, status: voice.status() }); }
    }
    if (req.method === 'GET' && p === '/api/file') {
      // 대화 안 삽입용 로컬 파일(이미지·HTML·PDF 등). 이 PC 로컬 데몬 전용 — 시스템 폴더는 막는다.
      const raw = url.searchParams.get('path') || ''; const file = path.resolve(raw.replace(/^\/([A-Za-z]:)/, '$1'));
      const ext = path.extname(file).toLowerCase();
      const okExt = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.html', '.htm', '.pdf', '.txt', '.md', '.csv', '.json'];
      if (!okExt.includes(ext) || /^[A-Za-z]:\\(windows|program files|program files \(x86\)|programdata)\\/i.test(file)) { log(`403 file ${file}`); return json(res, 403, { error: `열 수 없는 파일 종류이거나 시스템 폴더입니다: ${file}` }); }
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { log(`404 file ${file}`); return json(res, 404, { error: `파일이 없습니다: ${file}` }); }
      return serveFile(res, file);
    }
    if (req.method === 'GET' && p === '/api/doc') {
      // 문서(한/글·워드·엑셀·PPT)를 PDF로 변환해 삽입용으로 서빙. 원본은 읽기 전용, 결과는 state/doc-cache 캐시.
      const raw = url.searchParams.get('path') || ''; const file = path.resolve(raw.replace(/^\/([A-Za-z]:)/, '$1'));
      if (/^[A-Za-z]:\\(windows|program files|program files \(x86\)|programdata)\\/i.test(file)) { log(`403 doc ${file}`); return json(res, 403, { error: `시스템 폴더는 열 수 없습니다: ${file}` }); }
      if (!isConvertible(file)) { log(`403 doc ext ${file}`); return json(res, 403, { error: `변환할 수 없는 문서 형식입니다: ${file}` }); }
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { log(`404 doc ${file}`); return json(res, 404, { error: `파일이 없습니다: ${file}` }); }
      try {
        const pdf = await toPdf(file, path.join(STATE, 'doc-cache'), log);
        return serveFile(res, pdf);
      } catch (e) { log(`502 doc ${file}: ${e.message}`); return json(res, 502, { error: e.message }); }
    }
    if (req.method === 'POST' && p === '/api/open') {
      // 원본 파일을 이 PC의 기본 앱(한/글·워드·엑셀 …)으로 연다. 브라우저가 못 여는 문서의 ⧉ 전용.
      // explorer.exe 에 경로 하나만 넘긴다(cmd.exe /c start 는 인용부호 재해석으로 한글·공백 경로가 깨질 수 있음).
      const b = await readBody(req); const file = path.resolve(String(b.path || '').replace(/^\/([A-Za-z]:)/, '$1'));
      if (!/^[A-Za-z]:\\/.test(file) || /^[A-Za-z]:\\(windows|program files|program files \(x86\)|programdata)\\/i.test(file)) { log(`403 open ${file}`); return json(res, 403, { error: `시스템 폴더는 열 수 없습니다: ${file}` }); }
      if (/\.(exe|bat|cmd|com|ps1|vbs|js|msi|scr|lnk)$/i.test(file)) { log(`403 open exec ${file}`); return json(res, 403, { error: `실행 파일은 열지 않습니다: ${file}` }); }
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { log(`404 open ${file}`); return json(res, 404, { error: `파일이 없습니다: ${file}` }); }
      try { spawn('explorer.exe', [file], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); log(`open ${file}`); return json(res, 200, { ok: true }); }
      catch (e) { log(`500 open ${file}: ${e.message}`); return json(res, 500, { error: e.message }); }
    }
    if (req.method === 'GET' && p === '/api/transcript-preview') {
      const file = url.searchParams.get('path'); const agent = url.searchParams.get('agent') || 'claude';
      if (!file || !fs.existsSync(file)) return json(res, 404, { error: 'file not found' });
      const tl = new TranscriptTail(file, agent); tl.poll();
      return json(res, 200, { items: tl.items, meta: tailMeta(tl) });
    }
    // 보조 작업(서브에이전트): 목록 / 한 보조의 전체 기록(2026-09-11)
    const ms = p.match(/^\/api\/sessions\/([a-z0-9]+)\/subagents(?:\/([^/]+)\/transcript)?$/);
    if (ms && req.method === 'GET') {
      const rec = sm.get(ms[1]); if (!rec) return json(res, 404, { error: 'no session' });
      const w = subsFor(rec); if (w) { try { pumpSubs(rec, true); } catch {} }
      if (!ms[2]) return json(res, 200, { list: w?.list() || [], running: w?.running() || 0 });
      const tr = w?.transcript(decodeURIComponent(ms[2])); if (!tr) return json(res, 404, { error: 'no subagent' });
      return json(res, 200, tr);
    }
    // 세션 이름 바꾸기(v2.85): 사이드바·머리 제목 두 번 클릭. 빈 글 = 자동 이름으로 되돌림. 같은 출처만(화면에서만 부른다).
    const mt = p.match(/^\/api\/sessions\/([a-z0-9]+)\/title$/);
    if (mt && req.method === 'POST') {
      if (!sameOrigin(req)) { log(`403 title ${mt[1]}: origin=${String(req.headers.origin || '(none)').slice(0, 120)}`); return json(res, 403, { error: 'forbidden origin' }); }
      const b = await readBody(req); const rec = sm.renameByUser(mt[1], b.title);
      if (!rec) return json(res, 404, { error: 'no session' });
      log(`title ${rec.id} (${rec.titleSource || 'auto'}) ${rec.title}`);
      return json(res, 200, { ok: true, title: rec.title, titleSource: rec.titleSource });
    }
    const m = p.match(/^\/api\/sessions\/([a-z0-9]+)(?:\/(input|resize|buffer|forget|transcript|send|switch|resume))?$/);
    if (m) {
      const [, id, action] = m;
      if (!sm.get(id)) return json(res, 404, { error: 'no session' });
      if (req.method === 'GET' && !action) return json(res, 200, { ...sm.get(id) });
      if (req.method === 'GET' && action === 'transcript') { const tl = pumpTail(sm.get(id)); return json(res, 200, tl ? { items: tl.items, meta: tailMeta(tl) } : { items: [], meta: null, pending: true }); }
      if (req.method === 'GET' && action === 'buffer') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(sm.buffer(id)); }
      if (req.method === 'POST' && action === 'send') { const b = await readBody(req); const text = String(b.text || '').trim(); if (!text) return json(res, 400, { error: 'empty' }); sm.send(id, text); hotUntil.set(id, Date.now() + HOT_AFTER_SEND_MS); log(`send ${id} ${text.length}c status=${sm.get(id)?.status}`); return json(res, 200, { ok: true }); }
      if (req.method === 'POST' && action === 'input') { const b = await readBody(req); sm.write(id, String(b.data ?? '')); return json(res, 200, { ok: true }); }
      if (req.method === 'POST' && action === 'resize') { const b = await readBody(req); sm.resize(id, Number(b.cols), Number(b.rows)); return json(res, 200, { ok: true }); }
      if (req.method === 'POST' && action === 'switch') {
        const b = await readBody(req);
        // 맨 먼저: 열 수 없는 카드 · 명부에 없는 에이전트 값(0 · false · 목록 · 모르는 이름)은 아무 일도 하기 전에 거절(400). 값이 비었으면 지금 에이전트 그대로.
        const toOtherAgent = sm.checkSwitch(id, b.agent);
        const before = sm.get(id); const beforeCmd = before.cmdline;
        await agyGateReady(b.agent || before.agent); // 거절 검사(checkSwitch) 뒤 · 지금 세션을 끄기 전(2026-11-23)
        await sm.releaseDropHold(id); // 끊김 처리가 프로그램을 남긴 채 멈춘 카드만: 남은 프로그램을 확인 · 정리한 뒤에 연다(안 되면 여기서 멈춘다 · 그 밖의 카드는 곧바로 지나간다)
        let rec;
        if (toOtherAgent) {
          // 다른 에이전트로: 이전 대화를 글로 묶어 새 CLI의 첫 요청으로 넘긴다(맥락 이어받기)
          const tl = tailFor(before); try { tl?.poll(); } catch {}
          const handoff = buildHandoff(tl?.items || [], before);
          const first = handoff + (b.text ? `\n\n[이어지는 요청]\n${b.text}` : '\n\n위 대화를 이어받았으면 한 줄로 확인만 하고, 다음 요청을 기다려라.');
          rec = sm.replaceAgent(id, { agent: b.agent, model: b.model, expectModel: b.expectModel, effort: b.effort, readOnly: b.readOnly, permission: b.permission, approval: b.approval, sandbox: b.sandbox, prompt: first });
          tails.delete(id);
          log(`handoff ${id} [${beforeCmd}] -> [${rec.cmdline}] pid=${rec.pid} items=${(tl?.items || []).length} chars=${first.length}`);
        } else {
          rec = sm.switchTo(id, { model: b.model, expectModel: b.expectModel, effort: b.effort, readOnly: b.readOnly, permission: b.permission, approval: b.approval, sandbox: b.sandbox, prompt: b.text || '' });
          log(`switch ${id} [${beforeCmd}] -> [${rec.cmdline}] pid=${rec.pid}`);
        }
        broadcast({ type: 'sessions', list: publicList() });
        return json(res, 200, { ...rec });
      }
      // 죽은 카드 그 자리에서 재개(화면 "여기서 재개" 버튼, 2026-09-11 v2.42). 살아 있는 세션이면 400.
      if (req.method === 'POST' && action === 'resume') { const b = await readBody(req); await sm.releaseDropHold(id); await agyGateReady(sm.get(id)?.agent); const rec = sm.resume(id, { prompt: String(b.text || '') }); log(`resume ${id} pid=${rec.pid} [${rec.cmdline}]`); broadcast({ type: 'sessions', list: publicList() }); return json(res, 200, { ...rec }); }
      if (req.method === 'POST' && action === 'forget') { sm.forget(id); log(`forget ${id}`); return json(res, 200, { ok: true }); }
      if (req.method === 'DELETE' && !action) { const rec = sm.close(id); log(`close ${id} pid=${rec.pid}`); return json(res, 200, { ok: true }); }
    }
    // 전부 종료(v2.97): ?wait=1 이면 세션·MCP 정리와 확인이 끝난 뒤 보고를 돌려주고 내려간다(창 ×·⏻·트레이가 이 길).
    // wait 없이 부르면 옛날처럼 접수만 바로 답한다(버전 불일치 재시작 등 내부 호출 호환). 두 번 불러도 정리는 한 번만 돈다.
    if (req.method === 'POST' && p === '/api/shutdown') {
      if (url.searchParams.get('wait') === '1') { const report = await shutdown(); return json(res, 200, { ok: report.ok, report }); }
      json(res, 200, { ok: true, closing: sm.list().length }); setTimeout(shutdown, 100); return;
    }
    log(`404 ${req.method} ${p}${url.search}`);
    json(res, 404, { error: `not found: ${req.method} ${p}` });
  } catch (e) { log(`400 ${req.method} ${p}: ${e.message}`); json(res, 400, { error: e.message }); }
});

// ---- websocket ----
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  clients.add(ws); ws.attached = null; ws.attachedSub = null;
  // 적용기가 남긴 결과는 첫 화면에 한 번만 실어 보낸다(v2.58) — 새로고침마다 같은 토스트가 다시 뜨지 않게.
  send(ws, { type: 'hello', version: VERSION, sessions: publicList(), subs: allSubs(), bg: allBg(), modules: uiModules(), update: updater.info(), updateResult, setup: setupProgress.info(), handoff: handoff.info(), mem: memory.latest(), auth: auth.public(), planner: planner.hello(), agy: agyStatus.brief(), checkin: checkin.brief() }); // checkin = 새 판 · 공지 확인의 요약(알렸는가 · 스위치 · 보내는 PC 인가 · 보일 공지 수 — 설치 번호 없음) · agy(2026-11-27) = 안티그래비티 판정 — 잠겨 있으면 처음부터 state = locked
  if (updateResult) updateResult = null;
  // 화면 잠금: 잠겨 있으면 주기 방송(1분마다의 { type: 'agy' })이 없으므로 붙자마자 한 번 보낸다 — 화면이 받는 첫 agy 방송부터 state = locked
  if (AGY_LOCKED) send(ws, { type: 'agy', status: agyStatus.brief() });
  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw.toString('utf8')); } catch { return; }
    try {
      if (msg.type === 'attach') { ws.attached = msg.id; ws.attachedSub = null; send(ws, { type: 'replay', id: msg.id, data: sm.buffer(msg.id), session: sm.get(msg.id) || null }); const rec = sm.get(msg.id); if (rec) { try { pumpSubs(rec, true); } catch {} send(ws, { type: 'subagents', id: msg.id, list: subsList(msg.id) }); } }
      else if (msg.type === 'detach') { ws.attached = null; ws.attachedSub = null; }
      // 보조 작업 서랍: 이 보조(key)의 기록을 실시간으로 받는다. key 없음 = 서랍 닫음. 첫 응답은 전체 기록(reset).
      else if (msg.type === 'attachSub') {
        ws.attachedSub = msg.key || null; if (!ws.attachedSub) return;
        const rec = sm.get(msg.id); const w = rec && subsFor(rec); const tr = w?.transcript(msg.key);
        send(ws, { type: 'subtranscript', id: msg.id, key: msg.key, reset: true, items: tr?.items || [], meta: tr?.meta || null, missing: !tr });
      }
      else if (msg.type === 'input') sm.write(msg.id, String(msg.data ?? ''), { typed: msg.typed === true }); // typed = 화면이 "사람이 친 키"라고 표시한 것
      else if (msg.type === 'resize') sm.resize(msg.id, Number(msg.cols), Number(msg.rows));
    } catch (e) { send(ws, { type: 'error', id: msg.id, error: e.message }); }
  });
  ws.on('close', () => clients.delete(ws));
});

// ---- single instance / pid / shutdown ----
// 전부 종료는 이 함수 하나(v2.97): 창 ×·Alt+F4·⏻·트레이·업데이트 적용·버전 불일치 재시작이 모두 여기로 온다. 여러 번 불려도 같은 약속(Promise)을 돌려준다.
// 순서 = 모듈 shutdown(최대 2.5초) → 세션 가계도 종료·확인(sm.endAll, 최대 20초) → 음성·감시·측정기 → 보고 파일 → 데몬 종료.
// 보고는 응답과 state\shutdown-report.json 두 곳에 남는다 — 창이 결과를 못 받더라도 무엇이 남았는지 나중에 알 수 있게.
const SHUTDOWN_SESSIONS_MS = 20_000;
let shuttingDown = null;
function shutdown() {
  if (shuttingDown) return shuttingDown;
  log('shutdown: start (all sessions by PID tree)');
  try { broadcast({ type: 'shutdown', phase: 'start' }); } catch {}
  let plannerHidden = null; // 플래너의 숨은 호출을 끝내려 했으면 { pid, gone } — 끝내지 못했으면 보고에 남긴다
  try { plannerHidden = planner.stop(); clearInterval(plannerDrainTimer); } catch {} // 플래너: 규칙 점검 · 받아 둔 말 정리를 멈추고, 돌던 숨은 호출은 그 가계도만 끝낸다
  try { moduleReader.stop(); } catch {} // 모듈이 청한 읽기(숨은 호출)가 돌고 있으면 그 프로세스만 끝낸다
  shuttingDown = (async () => {
    await Promise.race([mods.stopAll(), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
    let report = null;
    try { report = await Promise.race([sm.endAll(), new Promise(r => setTimeout(() => r(null), SHUTDOWN_SESSIONS_MS))]); }
    catch (e) { log(`shutdown: endAll error ${e?.stack || e}`); }
    if (!report) report = { ok: false, verified: false, timeout: true, sessions: [], ended: 0, survivors: [] };
    // 플래너의 숨은 호출을 끝내지 못했으면 "다 끝났다"고 하지 않는다 — 남은 것으로 보고에 넣어 창이 그대로 알리게 한다
    if (plannerHidden && !plannerHidden.gone) { report.ok = false; for (const pid of plannerHidden.left || [plannerHidden.pid]) report.survivors.push({ pid, name: '플래너의 숨은 호출', session: '' }); }
    try { agentKick.stop(); } catch {} // 다음 깨우기만 멈춘다 — 이미 깨운 업데이트 도구는 데몬의 대화가 아니므로 끝내지 않는다
    try { voice.stop(); } catch {} try { sleepWatcher.stop(); } catch {} try { updater.stop(); } catch {} try { checkin.stop(); } catch {} try { memory.stop(); } catch {}
    try { fs.writeFileSync(path.join(STATE, 'shutdown-report.json'), JSON.stringify({ ...report, ...(plannerHidden ? { plannerHidden } : {}), at: new Date().toISOString(), version: VERSION }, null, 2), 'utf8'); } catch {}
    if (plannerHidden && !plannerHidden.gone) log(`shutdown: planner hidden call still alive pid=${plannerHidden.pid}`);
    try { fs.unlinkSync(PID_FILE); } catch {}
    log(`daemon exit (shutdown ok=${report.ok} verified=${report.verified} survivors=${report.survivors.length}${report.timeout ? ' TIMEOUT' : ''})`);
    return report;
  })();
  shuttingDown.then(() => setTimeout(() => process.exit(0), 400)); // 기다리던 요청에 보고가 나갈 틈
  return shuttingDown;
}
server.on('error', (e) => { if (e.code === 'EADDRINUSE') { console.error(`[iris-face] port ${PORT} in use — daemon already running`); process.exit(2); } console.error(e); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => { fs.writeFileSync(PID_FILE, String(process.pid), 'utf8'); log(`daemon start v${VERSION} pid=${process.pid} sessions=${sm.list().length}`); console.log(`[iris-face] daemon v${VERSION} http://127.0.0.1:${PORT}/ pid=${process.pid}`); log(`features: dashboard=${DASH_AVAILABLE ? dashBase : 'off'} python=${voice.py || 'off'}`); log(`antigravity: ${AGY_LOCKED ? 'locked (coming soon — no agy, no gate query, no timers)' : `open (${agyLock.lockInfo().source})`}`); voice.sweep();
  // 메모리 계기판(v2.78): 포트를 잡은 뒤에만 측정기(typeperf)를 띄운다 — 두 번째 실행이 포트 충돌로 끝날 때 고아 측정기를 남기지 않게.
  try { auth.start(); log(`auth: ${auth.available ? 'on' : 'off (tool not installed)'}`); } catch (e) { log(`auth init error: ${e?.message || e}`); }
  try { memory.start(); log(`memory: commit=${memory.features().commit} sweep=${memory.features().sweep ? 'on' : 'off'}`); } catch (e) { log(`memory init error: ${e?.message || e}`); }
  try { mods.scan(); mods.startAll(); log(`modules: ${mods.list().length} in ${MODULES_DIR}`); } catch (e) { log(`modules error: ${e?.message || e}`); }
  // 데몬과 함께 죽은 세션 자동 재개(v2.42): 살아 있던 카드를 같은 자리에서 --resume. 사용자가 닫은 세션은 기록에 없으므로 되살아나지 않는다.
  // 화면 잠금(2026-11-27): 잠긴 안티그래비티 카드는 처음부터 뺀다(sessions.mjs resumeLost 가 잠긴 에이전트의 카드를 거른다 — 재개 시도 · 실패 기록 · 중계기 기다림 없음).
  //   카드와 기록은 지우지 않는다 — 열린 뒤 「여기서 재개」로 잇는다.
  try { const ar = autoResumeState(settings.get()); const agyKept = AGY_LOCKED ? sm.lost().filter((r) => r.agent === 'antigravity').map((r) => r.id) : []; if (agyKept.length) log(`auto-resume: antigravity locked — ${agyKept.length} card(s) kept as they are, not resumed (${agyKept.join(', ')})`); const waitGate = ar.enabled && agyConnection === 'gate' && sm.lost().some((r) => r.agent === 'antigravity') && !AGY_LOCKED; const ids = waitGate ? sm.resumeLost({ enabled: ar.enabled, filter: (r) => r.agent !== 'antigravity' }) : sm.resumeLost({ enabled: ar.enabled }); if (waitGate) { const agyLost = () => sm.resumeLost({ enabled: ar.enabled, filter: (r) => r.agent === 'antigravity' }); agyGateFirst.then(agyLost, agyLost); ids.push(...sm.lost().filter((r) => r.agent === 'antigravity').map((r) => r.id)); } if (!ar.enabled) log(`auto-resume: off (${ar.source}), ${sm.lost().length} lost session(s) left for manual resume`); else if (ids.length) log(`auto-resume: ${ids.length} lost session(s) → ${ids.join(', ')}`); } catch (e) { log(`auto-resume error: ${e?.message || e}`); } try { Promise.resolve(voice.preload()).catch((e) => log(`voice: preload skipped ${e.message}`)); } catch (e) { log(`voice: preload skipped ${e.message}`); }
  // 업데이트(v2.58): 적용기가 남긴 결과를 한 번 집어 두고(화면 토스트), 다 쓴 내려받기 폴더를 치운 뒤 하루 1회 확인을 건다.
  try { updateResult = updater.consumeResult(); if (updateResult) noteUpdate(() => updateChat.noteResult(updateResult, updater.installed())); updater.sweep(); const on = updater.start(); log(`update: mode=${updater.mode} daily=${on && updater.enabled ? 'on' : 'off'}`); } catch (e) { log(`update init error: ${e?.message || e}`); }
  // 하루 한 번 새 판 · 공지 확인: 포트를 잡은 뒤에만 건다(5분 뒤 한 번 + 24시간마다, 타이머는 unref). 로그에는 보내는지와 까닭만 — 설치 번호 없음.
  try { checkin.start(); const cw = checkin.why(); log(`checkin: ${cw ? `not sending (${cw})` : 'on'}`); } catch (e) { log(`checkin init error: ${e?.code || e?.name || 'error'}`); }
  // 첨부 보관 30일: 화면 캡처 · 카메라 사진은 첨부 폴더에만 남으므로 바로 지우지 않고 30일 둔 뒤 지운다 — 시작할 때 한 번, 그 뒤 하루 한 번(타이머는 unref). 로그에는 개수만(파일 이름 없음).
  try { startSweep(path.join(STATE, 'uploads'), { log }); } catch (e) { log(`uploads sweep init error: ${e?.code || e?.name || 'error'}`); }
  // 플래너: 장부는 포트를 잡은 뒤에 연다(두 번째로 뜬 데몬이 장부를 건드리고 끝나지 않게). 여는 데 실패해도 플래너만 쉰다.
  // 휴지통 30일 · 사본 30장 정리는 시작할 때와 하루 한 번(꺼져 있으면 안 함). 장부가 없으면 아무것도 만들지 않는다.
  try { planner.start(); planner.sweep(); plannerRules.start(); setInterval(() => planner.sweep(), 24 * 60 * 60 * 1000).unref();
    // 받아 둔 말(아이리스를 부를 수 없었을 때 적어 둔 것)이 있으면 5분마다 정리를 시도한다. 없으면 아무것도 부르지 않는다.
    plannerDrainTimer = setInterval(() => { plannerTalk.drain().catch((e) => log(`planner-talk drain error: ${e?.code || e?.name || 'error'}`)).then(() => plannerCheck.tick()).catch((e) => log(`planner-check error: ${e?.code || e?.name || 'error'}`)); }, 5 * 60 * 1000); plannerDrainTimer.unref(); log(`planner: ${planner.failed ? 'failed' : planner.enabled ? 'on' : 'off'} rev=${planner.store.rev}${planner.store.readOnly ? ' (read-only)' : ''}${planner.store.recovered ? ' (recovered)' : ''}`); }
  catch (e) { log(`planner init error: ${e?.code || e?.name || 'error'}`); }
  // 도구(판 B): 중간에 끊긴 설치·제거를 실제 상태와 맞추고(같은 잠금 아래), 세션이 0 일 때 「제거 대기」를 처리한다(1분마다 확인 — 세션이 있으면 아무것도 안 함).
  tools.reconcile().then((r) => { if (r?.changed) log('tools: reconciled ledger'); }).catch((e) => log(`tools reconcile error: ${e?.message || e}`));
  setInterval(() => { tools.processPending().catch((e) => log(`tools pending error: ${e?.message || e}`)); }, 60 * 1000).unref();
  // 세팅 마무리 자동 실행(v2.60): 가이드가 pending-finalize 를 남기면 창이 대신 마무리한다.
  try { const on = finalizer.start(); log(`finalize: watcher ${on ? 'on' : 'off'} root=${WS_ROOT}`); } catch (e) { log(`finalize init error: ${e?.message || e}`); }
  try { setupProgress.start(); } catch (e) { log(`setup progress init error: ${e?.message || e}`); }
  // 인수 문서 첫 실행 분기(Task 21) — 잃은 세션 자동 재개가 끝난 뒤 한 번만. 인수 문서가 없으면(1.x·손 설치) 조용히 아무 일도 하지 않는다.
  try { const r = handoff.runOnce(); if (r.state !== 'none') log(`handoff: first run state=${r.state} action=${r.action}${r.reason ? ` (${r.reason})` : ''}`); }
  catch (e) { log(`handoff init error: ${e?.stack || e}`); } });
// 데몬이 죽으면 ConPTY 세션도 죽으므로 예외로는 절대 죽지 않게 한다(기록만).
process.on('uncaughtException', (e) => { log(`uncaughtException: ${e?.stack || e}`); });
process.on('unhandledRejection', (e) => { log(`unhandledRejection: ${e?.stack || e}`); });
process.on('SIGINT', () => { try { memory.stop(); } catch {} Promise.race([mods.stopAll(), new Promise(r => setTimeout(r, 2500))]).catch(() => {}).then(() => { try { fs.unlinkSync(PID_FILE); } catch {} log('daemon interrupted (sessions left as-is)'); process.exit(0); }); });
