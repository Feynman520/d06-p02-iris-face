// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 가상 터미널의 호스트 고르기(2026-12-03 현장 신고 — 윈도우 10 에서 코덱스 대화가 "좀 있다가" 끊김).
//   system  = 윈도우에 든 호스트(conhost). 지금까지의 길이고 기본값이다.
//   bundled = node-pty 에 함께 들어 있는 새 호스트(conpty.dll + OpenConsole.exe, node-pty 의 useConptyDll).
//   고르는 규칙: 윈도우 10(빌드 22000 미만) + 코덱스 대화 + 두 파일이 제자리에 있을 때만 bundled. 그 밖은 전부 system(한 글자도 바뀌지 않는다).
//   손잡이(현장 · 시험용): 환경 변수 IRIS_FACE_PTY_HOST = system(언제나 기본 호스트) | bundled(윈도우 판과 상관없이 코덱스 대화에 새 호스트).
//   새 호스트로 바꾼다고 끊김이 고쳐진다는 증거는 아직 없다 — 끊겼을 때 스스로 다시 잇는 길(sessions.mjs ptyDropped)이 따로 있다.
// 새 호스트는 프로그램이 터미널에 묻는 질문(장치 확인 ESC[c 등)에 스스로 답하지 않고 터미널(우리)에게 넘긴다(2026-12-03 실측:
//   답이 없으면 코덱스 첫 화면이 0.6초 → 3.2초). 그래서 데몬의 머리 없는 화면이 한 번 답하고(sessions.mjs wire),
//   화면(터미널 보기)의 xterm 이 같은 질문에 또 답한 것은 여기 isTerminalReply 로 걸러 버린다 — 걸러 내지 않으면 답이 입력창에 글자로 들어간다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

export const PTY_HOST_ENV = 'IRIS_FACE_PTY_HOST';
export const WIN11_FIRST_BUILD = 22000;

/** os.release() 글자("10.0.19045") → 빌드 번호. 모르면 0. */
export function winBuild(release = os.release()) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(release || ''));
  return m ? Number(m[3]) || 0 : 0;
}

/** node-pty 폴더에서 새 호스트의 두 파일이 로더가 찾는 자리에 있는가.
 *  node-pty 는 conpty.node 를 build/Release → build/Debug → prebuilds/<플랫폼>-<칩> 차례로 찾고(lib/utils.js), 새 호스트는 그 옆 conpty\ 에서 찾는다. */
export function bundledHostFiles(ptyRoot = defaultPtyRoot(), { platform = process.platform, arch = process.arch, exists = fs.existsSync } = {}) {
  if (!ptyRoot) return { ok: false, dir: null };
  // 로더는 앞 자리의 conpty.node 가 있어도 불러오지 못하면 다음 자리의 것을 쓴다 — 어느 것이 실제로 불렸는지는 여기서 알 수 없다.
  // 그래서 conpty.node 가 있는 자리 **모두**에 두 파일이 있을 때만 "있다"고 한다(하나라도 빠졌으면 기본 호스트로 — 안전한 쪽).
  let first = null;
  for (const rel of ['build/Release', 'build/Debug', `prebuilds/${platform}-${arch}`]) {
    const dir = path.join(ptyRoot, rel);
    if (!exists(path.join(dir, 'conpty.node'))) continue;
    if (!(exists(path.join(dir, 'conpty', 'conpty.dll')) && exists(path.join(dir, 'conpty', 'OpenConsole.exe')))) return { ok: false, dir };
    first ??= dir;
  }
  return { ok: !!first, dir: first };
}
function defaultPtyRoot() {
  try { return path.dirname(createRequire(import.meta.url).resolve('node-pty/package.json')); } catch { return null; }
}

/**
 * 이 대화에 쓸 호스트.
 * @returns {{ host: 'system' | 'bundled', why: string, build: number }}
 */
export function ptyHostFor({ agent, platform = process.platform, release = os.release(), env = process.env, files = bundledHostFiles } = {}) {
  const build = winBuild(release);
  const out = (host, why) => ({ host, why, build });
  if (platform !== 'win32') return out('system', 'not-windows');
  const knob = String(env?.[PTY_HOST_ENV] || '').trim().toLowerCase();
  if (knob === 'system') return out('system', 'env');
  if (agent !== 'codex') return out('system', 'agent'); // 클로드 등 다른 대화는 손잡이로도 바꾸지 않는다(확인한 것은 코덱스 화면뿐)
  const forced = knob === 'bundled';
  if (!forced && !(build > 0 && build < WIN11_FIRST_BUILD)) return out('system', build ? 'windows-11' : 'unknown-build');
  let ok = false; try { ok = !!(typeof files === 'function' ? files() : files)?.ok; } catch { ok = false; }
  if (!ok) return out('system', 'files-missing');
  return out('bundled', forced ? 'env' : 'win10-codex');
}

// 터미널이 스스로 내는 답(사람이 친 키가 아닌 것). 한 덩어리가 통째로 답 하나일 때만 참 — 다른 글자가 섞였으면 건드리지 않는다.
const REPLIES = [
  /^\x1b\[\?[0-9;]*c$/,                                // 장치 속성(DA1) 답
  /^\x1b\[>[0-9;]*c$/,                                 // 장치 속성(DA2) 답
  /^\x1b\[[0-9]+;[0-9]+R$/,                            // 커서 자리(CPR) 답
  /^\x1b\[\??[0-9;]*\$y$/,                             // 모드 상태(DECRPM) 답
  /^\x1b\[[0-9;]*n$/,                                  // 장치 상태(DSR) 답
  /^\x1b\](?:4;[0-9]+|1[0-9]);[^\x07\x1b]*(?:\x07|\x1b\\)$/, // 색 질의(OSC 4 · 10~19) 답
  /^\x1bP[^\x1b]*\x1b\\$/,                             // DCS 답(판 이름 · 설정 질의)
];
// 커서 자리 답 가운데 사람이 친 키와 글자가 똑같은 꼴: Ctrl · Shift · Alt + F3 = ESC [ 1 ; <2~16> R (첫 줄 2~16번째 칸의 커서 자리 답과 구별되지 않는다)
const F3_WITH_MODIFIER = /^\x1b\[1;(?:[2-9]|1[0-6])R$/;
/** 화면 쪽 터미널이 보낸 이 덩어리가 "질문에 대한 자동 답"인가.
 *  글자만으로는 키와 구별되지 않는 꼴(조합 키 + F3)은 **어디서 왔는지**로 가른다 — 화면이 "사람이 친 키"라고 표시해 보냈으면(typed) 키, 아니면 답.
 *  (화면의 터미널은 키보드 입력일 때만 키 사건을 먼저 낸다 — app/main.js 가 그것을 보고 표시한다.) */
export function isTerminalReply(data, { typed = false } = {}) {
  const s = String(data ?? '');
  if (s.length < 3 || s.length > 256 || s[0] !== '\x1b') return false;
  if (F3_WITH_MODIFIER.test(s)) return !typed;
  return REPLIES.some((re) => re.test(s));
}
