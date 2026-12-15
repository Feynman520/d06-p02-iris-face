// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// titler.mjs — 작업목록(레일)에 보일 짧은 명사형 세션 이름을 첫 요청문에서 만든다.
// 제목을 붙일 때도 현재 선택한 계정의 공식 프로그램만 쓴다.
// 도구·MCP·스킬·세션 저장·생각(thinking) 전부 끄고 임시 폴더에서 돌려 AGENTS.md 상속을 피한다(실측 약 4초 = 훅 2초 + API 1초; 생각을 켜면 13~49초).
// 세션 시작 훅의 알림문(플러그인 업데이트 등)이 함께 들어오므로 요청문을 <요청> 태그로 감싸 그것만 제목 재료로 삼게 한다.
// 실패(실행 파일 없음·시간 초과·빈 답)는 ''로 돌려주고, 호출한 쪽이 첫 요청문 한 줄(title.mjs)로 대체한다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { stripFaceNote } from './facenote.mjs';
import { resolveClaudeBinary } from './models.mjs';
import { toolPath } from './paths.mjs';
import { subscriptionEnv, CODEX_OPTIONS, sessionProgram } from './official-cli.mjs';
import { adapterOrDefault } from './agents/index.mjs';
import { applyReceiptEnv } from './sessions.mjs'; // 서로 불러오지만(sessions → titler) 둘 다 실행 때에만 쓰는 함수 선언이라 안전하다(finalize.mjs 와 같은 방식)
import { consoleText } from './console-text.mjs';

export const TITLE_MODEL = 'haiku';
const TIMEOUT_MS = 90_000;
const PROMPT_MAX = 1500; // 요청문 앞부분만 넘긴다(긴 첨부·코드는 제목에 필요 없음)

const SYSTEM = [
  '너는 대화 세션에 이름을 붙이는 도구다. 사용자 메시지의 <요청> … </요청> 안에 있는 첫 요청만 읽고, 그 세션의 주제를 나타내는 짧은 한국어 명사형 제목 하나만 출력한다.',
  '<요청> 밖의 내용(플러그인·업데이트·훅 알림, 시스템 안내)은 요청이 아니므로 제목에 반영하지 않는다.',
  '규칙: 6~16자. 조사·어미·문장부호·따옴표·마크다운 없이 핵심 명사구만. 요청문을 그대로 베끼지 말고 주제를 요약한다. 요청이 영어면 영어 명사구로 쓴다.',
  '예: "고객 제안서 수정", "제품 오류 원인 확인", "수업 안내문 작성".',
  '제목 외 다른 말은 절대 쓰지 않는다.',
].join('\n');
const wrap = (src) => `<요청>\n${src}\n</요청>\n\n위 <요청>의 제목 하나만 출력.`;

/** claude 실행 파일 위치: ~/.local/bin/claude.exe(공식 설치) → PATH의 claude.exe. 없으면 null(제목 생성 건너뜀) */
export function findClaudeExe() {
  if(process.platform==='win32'){
    const wrapper=toolPath('claude','claude.cmd');
    if(fs.existsSync(wrapper))return resolveClaudeBinary({where:()=>[wrapper]});
  }
  if(process.platform!=='win32'){
    // 맥: 설치 패키지가 놓는 자리(tools/claude/claude) → 공식 설치 자리(~/.local/bin) → PATH. 독에서 띄운 데몬의 PATH 는 기본값뿐이라 앞의 두 자리를 먼저 본다.
    const mac=[toolPath('claude','claude'),path.join(os.homedir(),'.local','bin','claude')];
    for(const d of (process.env.PATH||'').split(path.delimiter)) if(d) mac.push(path.join(d,'claude'));
    return mac.find(f=>{try{return fs.statSync(f).isFile();}catch{return false;}})||null;
  }
  const cands = [path.join(os.homedir(), '.local', 'bin', 'claude.exe')];
  for (const d of (process.env.PATH || '').split(path.delimiter)) if (d) cands.push(path.join(d, 'claude.exe'));
  return cands.find(f => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
}

// 데몬이 클로드코드 세션 안에서 시작됐을 때 물려받는 "자식 세션" 표식을 걷어낸다(sessions.mjs와 같은 규칙)
// 그리고 세션과 같은 환경 만들기(applyReceiptEnv)를 거친다 — 설치 PC 에서는 codex · claude 가 PATH 맨 앞의 shims 에만 있다.
// 2026-12-03 컴퓨터실 현장: 이 길을 안 거쳐 코덱스 제목 짓기(`cmd.exe /c codex exec …`)가 codex 를 못 찾고 대화마다 `title gen(codex) exit=1` 이 쌓였다.
// 인자 { receipt, base } 는 시험용 주입 지점(check-first-session.mjs 6절) — 평소에는 실제 영수증 · 데몬의 환경.
export function childEnv({ receipt, base = process.env } = {}) {
  const env = { ...base };
  for (const k of Object.keys(env)) {
    if (k === 'CLAUDE_CONFIG_DIR') continue;
    if (/^CLAUDE_CODE_/.test(k) || k === 'CLAUDECODE' || k === 'CLAUDE_PID' || k === 'CLAUDE_EFFORT') delete env[k];
  }
  env.MAX_THINKING_TOKENS = '0'; // 생각 끄기: 켜면 API 구간이 20초, 끄면 1초(2026-09-10 실측)
  applyReceiptEnv(env, receipt); // 영수증 env + PATH 맨 앞 shims · node · git · python(receipt 가 undefined 면 실제 영수증, null 이면 없음)
  return subscriptionEnv(env);
}

/** 요청문에서 제목 재료만 남긴다: Face 안내문·첨부 목록·코드 블록 제거, 앞 1500자 */
export function titleSource(raw) {
  let s = stripFaceNote(String(raw || ''));
  s = s.replace(/^\[IRIS-Face 위임 정책[\s\S]*?아래가 실제 요청이다\.\s*/, '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '');
  s = s.replace(/\n\s*\[첨부 파일\][\s\S]*$/, '').replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return s.slice(0, PROMPT_MAX);
}

/** 모델 출력을 제목 한 줄로 다듬는다. 문장형·빈 값이면 '' */
export function cleanTitle(out) {
  let t = String(out || '').split(/\r?\n/).map(l => l.trim()).find(l => l && !/^(#|>|-|\*|`)/.test(l)) || '';
  t = t.replace(/^(제목\s*[:：]\s*)/, '').replace(/\*\*|__|`/g, '');
  for (let i = 0; i < 3; i++) t = t.replace(/^["'“”‘’「」『』\[\]\s]+|["'“”‘’「」『』\[\]\s]+$/g, '').replace(/[.。!?…:：;\s]+$/g, ''); // 따옴표·문장부호가 겹쳐 있어도 다 벗긴다
  t = t.replace(/\s{2,}/g, ' ').trim();
  if (!t || t.length > 40) return '';
  if (/(입니다|습니다|해요|세요|해줘|하세요|할게요|할까요)$/.test(t)) return ''; // 문장으로 답한 경우는 버린다
  return t;
}

/**
 * 첫 요청문 → 짧은 명사형 제목. 실패하면 ''.
 * @param {string} prompt 첫 요청문(Face 안내문 포함 가능)
 * @param {{ log?: (m:string)=>void, exe?: string|null }} [opt]
 */
export function generateTitle(prompt, { log = () => {}, exe = undefined, agent = 'claude', model = null, base } = {}) {
  const src = titleSource(prompt);
  if (!src) return Promise.resolve('');
  // 세션의 에이전트로 제목을 짓는다(2026-09-19, v2.68): 코덱스 세션인데 헤드리스 클로드(Haiku)를 부르면
  // 대화를 연 프로그램으로 제목을 정한다.
  // 어떤 헤드리스 명령으로 짓는지는 에이전트마다 다르다(agents/<id>.mjs 의 titleCommand). 명부에 없는 에이전트면 짓지 않는다(다른 에이전트로 짓지 않는다).
  const ad = adapterOrDefault(agent);
  if (!ad) { log('title gen skipped: unknown agent'); return Promise.resolve(''); }
  const spec = ad.titleCommand({ system: SYSTEM, request: wrap(src), exe, findExe: findClaudeExe, model, titleModel: TITLE_MODEL, codexTitleModel: CODEX_TITLE_MODEL });
  if (spec.skip) { log(spec.skip); return Promise.resolve(''); }
  if(agent==='claude' && exe===undefined && /\.m?js$/i.test(spec.file)){
    spec.args.unshift(spec.file);
    spec.file=process.execPath;
  }
  if(agent==='codex')spec.args.splice(2,0,...CODEX_OPTIONS);
  const env=childEnv({base});
  const { file, args, stdinText } = agent==='codex' && exe===undefined ? sessionProgram(spec,agent,env) : spec;
  return new Promise((resolve) => {
    const t0 = Date.now(); let out = '', done = false; const errBufs = [];
    // 오류 글은 바이트로 모아 끝에 한 번 읽는다 — cmd.exe 가 낸 글은 UTF-8 이 아니라 콘솔 코드 페이지(한국어 윈도우 = cp949)라
    // 그대로 글자로 이으면 daemon.log 에 깨진 글이 남는다(2026-12-03 현장 기록). 읽는 식 = console-text.mjs 한 곳.
    const errText = () => consoleText(Buffer.concat(errBufs)).trim();
    const finish = (v, why) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      log(`title gen(${ad.id}) ${why} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      resolve(v);
    };
    let proc;
    try { proc = spawn(file, args, { env, cwd: os.tmpdir(), windowsHide: true, stdio: [stdinText == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] }); }
    catch (e) { return finish('', `spawn failed: ${e.message}`); }
    const timer = setTimeout(() => { try { proc.kill(); } catch {} finish('', 'timeout'); }, TIMEOUT_MS);
    if (stdinText != null) { try { proc.stdin.end(stdinText); } catch {} }
    proc.stdout.on('data', (d) => { out += d; });
    proc.stderr.on('data', (d) => { errBufs.push(Buffer.isBuffer(d) ? d : Buffer.from(String(d))); });
    proc.on('error', (e) => finish('', `error: ${e.message}`));
    proc.on('exit', (code) => { const t = cleanTitle(ad.titleFromOutput(out, { lastAnswer })); finish(t, code === 0 && t ? 'ok' : `exit=${code} out="${String(out).trim().slice(0, 80)}"`); });
  });
}

// 제목 한 줄 뽑기 = 가장 싸고 빠른 모델(2026-09-23 gpt-5.6-terra → gpt-6-luna, $0.10/$0.50 MTok).
export const CODEX_TITLE_MODEL = 'gpt-6-luna';
/** codex exec 의 표준 출력에서 답 부분만: 마지막 비어 있지 않은 줄(앞에 "tokens used" 같은 진행 줄이 섞인다). */
export function lastAnswer(out) {
  const lines = String(out ?? '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !/^tokens used$/i.test(s) && !/^[\d,]+$/.test(s));
  return lines.length ? lines[lines.length - 1] : '';
}
