// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 프로세스 가계도(v2.97, 2026-10-28 "창 닫기 = 전부 종료"): 세션이 띄운 프로그램(로컬 MCP 포함)만 골라 끝내고, 정말 끝났는지 확인한다.
//   - 프로세스 표 = PID·부모 PID·이름·시작 시각(ms). 윈도는 PID 번호를 재사용하므로 "부모보다 먼저 시작한 자식"은 자식으로 보지 않는다.
//   - 이름으로 프로그램을 고르는 코드는 두지 않는다 — 항상 Face가 띄운 세션 PID에서 시작하는 가계도만 쓴다.
//   - 표를 못 읽으면(PowerShell 실패·시간 초과) null 을 돌려주고, 부르는 쪽은 "확인 불가"로 보고한다(거짓 완료 금지).
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { readTableUnix, readTableUnixSync, killTreeUnix, killExactUnix } from './mac.mjs';

const WIN = process.platform === 'win32'; // 윈도우가 아니면(맥) 아래 네 함수가 mac.mjs 의 구현으로 간다 — 윈도우 길은 그대로다

const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
// FileTime(1601년부터 100ns) → 유닉스 ms 로 바꾸는 것은 JS 에서 한다(PowerShell 쪽은 숫자만 낸다).
const SCRIPT = "$ErrorActionPreference='Stop';Get-CimInstance Win32_Process | ForEach-Object { '{0}|{1}|{2}|{3}' -f $_.ProcessId,$_.ParentProcessId,$(if($_.CreationDate){$_.CreationDate.ToFileTimeUtc()}else{0}),$_.Name }";
const ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT];
const FILETIME_EPOCH_MS = 11644473600000;

export const pidAlive = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch { return false; } };

/** PowerShell 출력(줄마다 pid|ppid|filetime|name) → Map(pid → {pid, ppid, start, name}) */
export function parseTable(text) {
  const map = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^(\d+)\|(\d+)\|(\d+)\|(.*)$/); if (!m) continue;
    const ft = Number(m[3]);
    map.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), start: ft ? Math.round(ft / 10000 - FILETIME_EPOCH_MS) : 0, name: m[4].trim() });
  }
  return map.size ? map : null;
}

/** 프로세스 표(비동기). 실패·시간 초과면 null. */
export function readTable({ timeoutMs = 8000 } = {}) {
  if (!WIN) return readTableUnix({ timeoutMs });
  return new Promise((resolve) => {
    let out = '', done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    let child; try { child = spawn(PS, ARGS, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return resolve(null); }
    const t = setTimeout(() => { try { child.kill(); } catch {} finish(null); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.on('error', () => finish(null));
    child.on('close', () => finish(parseTable(out)));
  });
}
/** 프로세스 표(동기 — 개별 ✕의 "이전 실행이 남긴 카드" 확인에만 쓴다). 실패면 null. */
export function readTableSync({ timeoutMs = 8000 } = {}) {
  if (!WIN) return readTableUnixSync({ timeoutMs });
  try { const r = spawnSync(PS, ARGS, { windowsHide: true, encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'ignore'] }); return r.status === 0 ? parseTable(r.stdout) : null; } catch { return null; }
}

/** root 와 그 자손 전부(root 포함). 자식 판정 = 부모 PID 일치 + 부모보다 늦게(같거나) 시작. root 가 표에 없으면 빈 배열. */
export function descendants(table, rootPid) {
  const root = table?.get(Number(rootPid)); if (!root) return [];
  const kids = new Map();
  for (const p of table.values()) { if (p.pid === p.ppid) continue; if (!kids.has(p.ppid)) kids.set(p.ppid, []); kids.get(p.ppid).push(p); }
  const out = [root], seen = new Set([root.pid]);
  for (let i = 0; i < out.length; i++) {
    const parent = out[i];
    for (const c of kids.get(parent.pid) || []) { if (seen.has(c.pid) || c.start < parent.start) continue; seen.add(c.pid); out.push(c); }
  }
  return out;
}

/** 이 PID 가 우리가 띄운 그 프로그램인가: 카드가 PID 를 받은 시각(sinceMs) 이후 GRACE 안에 시작했어야 한다.
 *  더 늦게 시작했다면 원래 프로그램이 죽고 다른 프로그램이 번호를 이어받은 것이다. 표에 없으면 null(모름). */
export const OWN_GRACE_MS = 10_000;
export function isOwnProcess(table, pid, sinceMs) {
  const p = table?.get(Number(pid)); if (!p) return null;
  if (!sinceMs || !p.start) return null;
  return p.start <= sinceMs + OWN_GRACE_MS;
}

/** 목록의 프로세스 가운데 아직 같은 프로그램으로 살아 있는 것(PID 살아 있음 + 표의 시작 시각 같음). 표를 못 읽으면 PID 생존만 본다. */
export function stillRunning(list, table) {
  return list.filter((p) => {
    if (!pidAlive(p.pid)) return false;
    if (!table) return true;
    const now = table.get(p.pid); return !!now && (!p.start || !now.start || now.start === p.start);
  });
}

export function taskkillTree(pid) {
  if (!WIN) return killTreeUnix(pid);
  try { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 10_000 }); } catch {}
}

/** 목록의 프로세스를 "번호 + 시작 시각이 같은 그 프로세스"일 때만 끝낸다(2026-12-03, 터미널 연결 끊김 처리 전용 — 가계도 전체를 목록으로 받고 /T 를 쓰지 않는다).
 *  번호만 보고 끝내면, 표를 읽은 뒤 그 번호를 이어받은 남의 프로그램을 끝낼 수 있다. 그래서 PowerShell 이 프로세스 핸들을 잡은 채
 *  (핸들을 잡고 있는 동안 그 번호는 다른 프로그램에 넘어가지 않는다) 시작 시각을 대조하고, 같을 때만 그 핸들로 끝낸다.
 *  돌려주는 값 = Map(pid → 'killed' | 'other'(번호를 남이 씀 — 끝내지 않음) | 'gone'(이미 없음) | 'error'(확인 못 함 — 끝내지 않음)).
 *  그 Map 의 when = Map(pid → 끝낸 때 · 없음을 본 때(ms)). 잡은 핸들은 이 PowerShell 이 끝날 때까지 놓지 않는다($held) —
 *  그래서 "끝낸 때"까지 그 번호는 다른 프로그램에 넘어가지 않았고, 그때까지 그 번호를 부모로 뜬 것은 모두 그 프로세스의 자식이다(부르는 쪽이 끝낸 뒤에 새로 뜬 것을 가려내는 근거).
 *  시작 시각을 모르는 줄은 건너뛴다(끝내지 않는다). 실행 자체가 안 되면 null(아무것도 끝내지 않음). */
const KILL_EXACT = "$ErrorActionPreference='Stop';$held=@();$now={[long][math]::Round([DateTime]::UtcNow.ToFileTimeUtc()/10000-11644473600000)};"
  + "foreach($it in '@SPEC@'.Split(',')){$a=$it.Split(':');$id=[int]$a[0];$want=[double]$a[1];$p=$null;"
  + "try{$p=[System.Diagnostics.Process]::GetProcessById($id)}catch{('G|'+$id+'|'+(& $now));continue};$held+=$p;"
  + "try{$null=$p.Handle;$ms=[math]::Round($p.StartTime.ToFileTimeUtc()/10000-11644473600000);if([math]::Abs($ms-$want) -le 2){$p.Kill();('K|'+$id+'|'+(& $now))}else{('X|'+$id)}}"
  + "catch{$gone=$false;try{$gone=$p.HasExited}catch{};if($gone){('G|'+$id+'|'+(& $now))}else{('E|'+$id)}}}";
const KILL_WORD = { K: 'killed', X: 'other', G: 'gone', E: 'error' };
export function killExact(list, { timeoutMs = 10_000 } = {}) {
  if (!WIN) return killExactUnix(list, { timeoutMs });
  const items = (list || []).filter((p) => Number.isInteger(p?.pid) && p.pid > 0 && Number.isFinite(p?.start) && p.start > 0);
  if (!items.length) return Promise.resolve(new Map());
  const spec = items.map((p) => `${p.pid}:${Math.round(p.start)}`).join(','); // 숫자 · 쌍점 · 쉼표뿐이다
  return new Promise((resolve) => {
    let out = '', done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    let child; try { child = spawn(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', KILL_EXACT.replace('@SPEC@', spec)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return resolve(null); }
    const t = setTimeout(() => { try { child.kill(); } catch {} finish(null); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.on('error', () => finish(null));
    child.on('close', () => {
      const map = new Map(); map.when = new Map();
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/^([KXGE])\|(\d+)(?:\|(\d+))?$/); if (!m) continue;
        map.set(Number(m[2]), KILL_WORD[m[1]]); if (m[3]) map.when.set(Number(m[2]), Number(m[3]));
      }
      finish(map.size ? map : null);
    });
  });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** 목록이 전부 사라질 때까지 기다린다(최대 maxMs). 돌려주는 값 = 아직 PID 가 살아 있는 것. */
export async function waitGone(list, maxMs = 1500, stepMs = 150) {
  const t0 = Date.now();
  let alive = list.filter((p) => pidAlive(p.pid));
  while (alive.length && Date.now() - t0 < maxMs) { await sleep(stepMs); alive = alive.filter((p) => pidAlive(p.pid)); }
  return alive;
}
