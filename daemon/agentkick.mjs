// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 비서 CLI 업데이트 깨우기(2026-12-12 사용자 지정: "아이리스를 평소에 사용하다가 클로드, 코덱스, 안티그래비티 CLI 가
// 업데이트되면 자동 업데이트함. 거기에 새로운 모델이 있으면 목록도 새로운 CLI 와 맞아야 함").
//
// 계기: 그날 코덱스 0.177.3(새 모델이 든 판)이 아침에 나왔는데 저녁까지 이 PC 는 0.175.0 이었다. CLI 를 새 판으로 올리는
// 도구는 "코덱스 대화를 새로 열 때"(개발 PC 의 SessionStart 훅)나 "바탕화면 실행기로 창을 띄울 때"(설치한 PC)만 돌기 때문에,
// 창을 켜 둔 채 코덱스 대화를 열지 않으면 새 판을 영영 만나지 못했다. 모델 목록은 CLI 를 그대로 비추므로 함께 옛 목록이었다.
//
// 그래서 데몬이 켜져 있는 동안 한 시간에 한 번 그 도구를 **깨우기만** 한다.
//   · 새 판이 있는지 묻기 · 받기 · 검증 · 설치는 전부 그 도구가 지금까지 하던 그대로 한다(도구가 스스로 건너뛰기도 한다 —
//     설치한 PC 의 도구는 6시간 안에 확인했으면 바로 끝나고, 코덱스는 처음 본 지 72시간 지난 판만 받는다).
//   · 데몬은 판을 고르지도, 파일을 받지도, CLI 를 바꾸지도 않는다. 바깥 망에도 스스로 닿지 않는다.
//   · CLI 가 새 판으로 바뀌면 모델 목록은 models.mjs 가 10분 안에 알아채 새로 받는다(모델 선택 목록의 세 규칙 ③).
// 도구의 자리 = paths.mjs agentUpdaterPlace(). 없으면 아무것도 하지 않는다. 시험 데몬은 깨우지 않는다.
// 끄기 = 환경 변수 IRIS_FACE_AGENT_KICK=0.
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const KICK_FIRST_MS = 3 * 60_000;   // 데몬 시작 3분 뒤 첫 번째(창이 뜨는 동안에는 건드리지 않는다)
export const KICK_EVERY_MS = 60 * 60_000;  // 그 뒤 한 시간마다
export const KICK_TIMEOUT_MS = 60_000;     // 깨운 도구가 이보다 오래 붙잡고 있으면 그 자식만 끝낸다(설치 자체는 도구가 따로 띄운 프로세스가 한다)

/** 자리에 맞는 실행 명령. 모르는 종류면 null. */
export function kickCommand(place, { node = process.execPath } = {}) {
  if (!place || typeof place.file !== 'string' || !place.file) return null;
  if (place.kind === 'installed') return { cmd: node, args: [place.file, '--kick'] };
  if (place.kind === 'dev') return { cmd: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', place.file, '-Hook'] };
  return null;
}

export class AgentUpdateKick {
  /**
   * place = () => agentUpdaterPlace() 의 결과(매번 다시 묻는다 — 도구가 나중에 깔릴 수 있다) · env = 자식에게 줄 환경을 돌려주는 함수
   * spawnFn · setTimer · clearTimer · node 는 시험용 주입 지점.
   */
  constructor({ place = () => null, env = () => process.env, log = () => {}, spawnFn = spawn, node = process.execPath,
    firstMs = KICK_FIRST_MS, everyMs = KICK_EVERY_MS, timeoutMs = KICK_TIMEOUT_MS,
    setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; }, clearTimer = (t) => clearTimeout(t) } = {}) {
    Object.assign(this, { place, env, log, spawnFn, node, firstMs, everyMs, timeoutMs, setTimer, clearTimer });
    this.child = null; this.timer = null; this.killTimer = null; this.stopped = false;
    this.lastNote = null; // 같은 글을 한 시간마다 로그에 쌓지 않는다
    this.count = 0;
  }

  note(msg) { if (msg !== this.lastNote) { this.lastNote = msg; this.log(msg); } }

  /** 지금 한 번 깨운다. → 'started' | 'off' | 'none' | 'busy' | 'error' */
  kick() {
    let env; try { env = this.env() || process.env; } catch { env = process.env; }
    if (env.IRIS_FACE_AGENT_KICK === '0') { this.note('꺼짐(IRIS_FACE_AGENT_KICK=0)'); return 'off'; }
    let place = null; try { place = this.place(); } catch (e) { this.note(`⚠ 업데이트 도구의 자리를 찾다 실패 ${e?.message || e}`); return 'error'; }
    const c = kickCommand(place, { node: this.node });
    if (!c) { this.note('업데이트 도구가 없음 — 깨우지 않음'); return 'none'; }
    if (this.child) return 'busy'; // 앞에 깨운 것이 아직 안 끝났다 — 겹쳐 띄우지 않는다
    let child;
    try { child = this.spawnFn(c.cmd, c.args, { cwd: os.tmpdir(), env, stdio: 'ignore', windowsHide: true }); }
    catch (e) { this.note(`⚠ 업데이트 도구를 띄우지 못함(${path.basename(place.file)}) ${e?.message || e}`); return 'error'; }
    this.child = child; this.count += 1;
    this.note(`업데이트 도구를 깨움(${place.kind} · ${path.basename(place.file)}) — 한 시간마다`);
    const done = (why) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.killTimer) { this.clearTimer(this.killTimer); this.killTimer = null; }
      if (why) this.note(why);
    };
    child.on?.('error', (e) => done(`⚠ 업데이트 도구 실행 오류(${path.basename(place.file)}) ${e?.message || e}`));
    child.on?.('exit', (code) => done(code ? `⚠ 업데이트 도구가 오류 코드 ${code} 로 끝남(${path.basename(place.file)})` : null));
    this.killTimer = this.setTimer(() => {
      this.killTimer = null;
      if (this.child !== child) return;
      try { child.kill?.(); } catch {}
      done(`⚠ 업데이트 도구가 ${Math.round(this.timeoutMs / 1000)}초 넘게 끝나지 않아 그 자식만 끝냄(${path.basename(place.file)})`);
    }, this.timeoutMs);
    return 'started';
  }

  /** 첫 번째는 firstMs 뒤, 그다음부터 everyMs 마다. 깨우기가 실패해도 다음 차례는 온다. */
  start() {
    if (this.timer || this.stopped) return;
    const loop = (ms) => { this.timer = this.setTimer(() => { this.timer = null; if (this.stopped) return; try { this.kick(); } catch (e) { this.note(`⚠ 깨우기 실패 ${e?.message || e}`); } loop(this.everyMs); }, ms); };
    loop(this.firstMs);
  }

  stop() {
    this.stopped = true;
    if (this.timer) { this.clearTimer(this.timer); this.timer = null; }
    if (this.killTimer) { this.clearTimer(this.killTimer); this.killTimer = null; }
  }
}
