// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 첨부 보관 30일 검사 — 첨부 폴더(상태 폴더의 uploads)를 30일 둔 뒤 지우는 동작을 실제로 돌려 본다.
//   코드의 글자를 대조하지 않는다(구현을 바꿔도 동작이 같으면 통과한다).
//   1) 지우는 규칙: 30일 넘은 보통 파일만 · 경계 직전과 새 파일은 남김 · 하위 폴더와 링크는 그대로 · 돌려주는 값 · 못 지운 파일 = 남긴 것 · 폴더가 없어도 조용히 0
//   2) 언제 · 기록: 부르는 즉시 한 번 + 하루 간격 타이머 하나(unref) · 지운 것이 있을 때만 로그 한 줄 · 로그에 파일 이름 없음 · 예외가 밖으로 나오지 않음
//   3) 데몬 연결: 데몬이 뜨면 오래된 첨부가 지워진다 · 정리하는 폴더 = 올리기(/api/upload)가 쓰는 폴더 · 데몬 로그에 정리 기록 한 줄
// 1) · 2)는 임시 폴더와 가짜 타이머만 쓴다. 3)은 시험 데몬 3468 + 임시 상태 폴더(진짜 데몬 3458 · 진짜 상태 폴더 · CLI 접촉 0).
// 링크를 만들 권한이 없거나 파일을 잠가 둘 수 없는 PC 에서는 그 항목만 SKIP(FAIL 로 세지 않는다).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

let pass = 0, fail = 0, skip = 0;
const ok = (cond, name, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const skipped = (name, why) => { skip++; console.log(`SKIP ${name} -> ${why}`); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const done = () => { if (skip) console.log(`\nSKIP ${skip}건(위의 SKIP 줄 — FAIL 로 세지 않는다)`); console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0); };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DAY = 24 * 60 * 60 * 1000;
const J = (v) => JSON.stringify(v);

let KEEP_DAYS, sweepOld, startSweep;
try { ({ KEEP_DAYS, sweepOld, startSweep } = await import(pathToFileURL(path.join(ROOT, 'daemon', 'upload-keep.mjs')).href)); }
catch (e) { ok(false, '모듈 daemon/upload-keep.mjs 불러오기', String(e && e.message)); done(); }
ok(typeof sweepOld === 'function' && typeof startSweep === 'function', '모듈이 sweepOld · startSweep 을 내보낸다');
if (typeof sweepOld !== 'function' || typeof startSweep !== 'function') done();

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-upkeep-'));
// 나이를 준 파일 하나: age = 지금(base)보다 얼마나 오래됐는가(ms)
const put = (dir, name, age, size, base = Date.now()) => { const f = path.join(dir, name); fs.writeFileSync(f, Buffer.alloc(size, 7)); const t = (base - age) / 1000; fs.utimesSync(f, t, t); return f; };
const there = (f) => { try { fs.lstatSync(f); return true; } catch { return false; } }; // 링크를 따라가지 않고 그 이름이 있는지
const quiet = (fn) => { try { return { v: fn() }; } catch (e) { return { threw: String(e && e.message) }; } };
const same = (r, removed, bytes, kept) => !!r && r.removed === removed && r.bytes === bytes && r.kept === kept;
const nums = (line) => (line.match(/\d+(?:\.\d+)?/g) || []).map(Number);

// 다른 프로그램이 파일을 열고 있는 상황을 만든다 — 이 검사가 띄운 자식 하나(끝나면 자기 핸들로만 끈다). 못 만들면 null.
async function holdOpen(file) {
  if (process.platform !== 'win32') return null;
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  if (!fs.existsSync(exe)) return null;
  const cmd = "$f=[IO.File]::Open($env:IRIS_CHECK_HOLD,'Open','Read','None'); [Console]::Out.WriteLine('held'); [Console]::Out.Flush(); [void][Console]::In.ReadLine(); $f.Close()";
  let child;
  try { child = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, IRIS_CHECK_HOLD: file } }); } catch { return null; }
  let out = '', gone = false;
  child.stdout.on('data', (c) => { out += c; }); child.on('exit', () => { gone = true; }); child.on('error', () => { gone = true; }); child.stdin.on('error', () => {});
  for (let i = 0; i < 120 && !gone && !out.includes('held'); i++) await sleep(250); // 될 때까지 최대 30초
  const release = async () => { try { child.stdin.end('\n'); } catch {} for (let i = 0; i < 50 && !gone; i++) await sleep(100); if (!gone) { try { child.kill(); } catch {} await sleep(300); } };
  if (!out.includes('held')) { await release(); return null; }
  return { release };
}

let d = null; // 시험 데몬(3절)
try {
  // ── 1) 지우는 규칙 ───────────────────────────────────────────────────────────
  const now = Date.now();
  const dir = path.join(tmp, 'rules'); fs.mkdirSync(dir);
  const old40 = put(dir, '2026-01-01T00-00-00-old40.png', 40 * DAY, 1000, now);
  const old31 = put(dir, '2026-01-02T00-00-00-오래된 보고서.pdf', 31 * DAY, 2000, now);
  const over = put(dir, '2026-01-03T00-00-00-over.txt', 30 * DAY + 60_000, 300, now);   // 30일을 1분 넘김
  const under = put(dir, '2026-01-04T00-00-00-under.txt', 30 * DAY - 60_000, 50, now);  // 30일에 1분 못 미침
  const d2999 = put(dir, '2026-01-05T00-00-00-d2999.jpg', 29.99 * DAY, 60, now);
  const fresh = put(dir, '2026-01-06T00-00-00-fresh.png', 0, 70, now);
  const sub = path.join(dir, 'sub'); fs.mkdirSync(sub);
  const subOld = put(sub, 'deep-old.png', 100 * DAY, 500, now);
  try { const t = (now - 100 * DAY) / 1000; fs.utimesSync(sub, t, t); } catch {} // 하위 폴더 자체도 오래된 것으로
  // 링크: 가리키는 곳은 첨부 폴더 밖의 오래된 파일 · 폴더
  const outside = path.join(tmp, 'outside'); fs.mkdirSync(outside);
  const target = put(outside, 'target-old.txt', 90 * DAY, 40, now);
  const linkF = path.join(dir, 'link-file.txt'), linkD = path.join(dir, 'link-dir');
  let haveF = false, haveD = false, whyF = '', whyD = '';
  try { fs.symlinkSync(target, linkF, 'file'); haveF = true; try { const t = (now - 90 * DAY) / 1000; fs.lutimesSync(linkF, t, t); } catch {} } catch (e) { whyF = e.code || String(e.message); }
  try { fs.symlinkSync(outside, linkD, 'junction'); haveD = true; } catch (e) { whyD = e.code || String(e.message); }

  ok(KEEP_DAYS === 30, '1 KEEP_DAYS === 30', String(KEEP_DAYS));
  let q = quiet(() => sweepOld(dir, { now })); let r = q.v;
  ok(!q.threw && !there(old40) && !there(old31) && !there(over), '1 30일 넘은 파일은 지운다(40일 · 31일 · 30일 + 1분)', q.threw || J({ old40: there(old40), old31: there(old31), over: there(over) }));
  ok(there(under) && there(d2999), '1 30일이 안 된 파일은 남긴다(30일 − 1분 · 29.99일)', J({ under: there(under), d2999: there(d2999) }));
  ok(there(fresh), '1 새 파일은 남긴다');
  ok(there(sub) && there(subOld), '1 하위 폴더와 그 안의 오래된 파일은 그대로다', J({ sub: there(sub), subOld: there(subOld) }));
  ok(same(r, 3, 3300, 3), '1 돌려주는 값 = 지운 수 3 · 바이트 합 3300 · 남긴 보통 파일 수 3(하위 폴더 · 링크는 세지 않는다)', J(r));
  if (haveF) ok(there(linkF) && there(target), '1 파일 링크는 지우지 않고 링크 너머의 오래된 파일도 그대로다', J({ link: there(linkF), target: there(target) }));
  else skipped('1 파일 링크를 건드리지 않는다', `이 PC 에서 심볼릭 링크를 만들 수 없음(${whyF})`);
  if (haveD) ok(there(linkD) && there(target) && fs.readdirSync(outside).length === 1, '1 폴더 링크(접합점)는 따라 들어가지도 지우지도 않는다', J({ link: there(linkD), target: there(target) }));
  else skipped('1 폴더 링크(접합점)를 건드리지 않는다', `이 PC 에서 접합점을 만들 수 없음(${whyD})`);

  q = quiet(() => sweepOld(dir, { now }));
  ok(!q.threw && same(q.v, 0, 0, 3), '1 두 번째 정리는 지울 것이 없다(0 · 0 · 남긴 3)', q.threw || J(q.v));
  q = quiet(() => sweepOld(dir, { now: now + 31 * DAY }));
  ok(!q.threw && same(q.v, 3, 180, 0) && !there(under) && !there(d2999) && !there(fresh), '1 now 를 한 달 뒤로 주면 남겨 둔 것도 지운다(3 · 180 · 0)', q.threw || J(q.v));
  ok(there(sub) && there(subOld) && (!haveF || there(linkF)) && (!haveD || there(linkD)) && there(target), '1 한 달 뒤에도 하위 폴더 · 링크 · 링크 너머는 그대로다');

  // 옵션 없이 부르면 지금 시각 · 30일 기준
  const dirDef = path.join(tmp, 'default'); fs.mkdirSync(dirDef);
  const defOld = put(dirDef, 'old.png', 40 * DAY, 10), def29 = put(dirDef, 'd29.png', 29 * DAY, 10), defNew = put(dirDef, 'new.png', 0, 10);
  q = quiet(() => sweepOld(dirDef));
  ok(!q.threw && same(q.v, 1, 10, 2) && !there(defOld) && there(def29) && there(defNew), '1 옵션 없이 부르면 지금 시각 · 30일 기준(40일은 지우고 29일 · 새 파일은 남김)', q.threw || J(q.v));

  // days 를 바꾸면 그 날수 기준
  const dirDays = path.join(tmp, 'days'); fs.mkdirSync(dirDays);
  const a10 = put(dirDays, 'a10.txt', 10 * DAY, 10, now), a3 = put(dirDays, 'a3.txt', 3 * DAY, 20, now), a0 = put(dirDays, 'a0.txt', 0, 30, now);
  q = quiet(() => sweepOld(dirDays, { days: 7, now }));
  ok(!q.threw && same(q.v, 1, 10, 2) && !there(a10) && there(a3) && there(a0), '1 days: 7 이면 7일 기준(10일 된 것만 지움)', q.threw || J(q.v));
  q = quiet(() => sweepOld(dirDays, { days: 1, now }));
  ok(!q.threw && same(q.v, 1, 20, 1) && !there(a3) && there(a0), '1 days: 1 이면 하루 기준(3일 된 것도 지움)', q.threw || J(q.v));

  // 폴더가 없음 · 폴더가 아닌 것
  const nope = path.join(tmp, 'never-attached', 'uploads');
  q = quiet(() => sweepOld(nope));
  ok(!q.threw && same(q.v, 0, 0, 0) && !there(nope), '1 폴더가 없으면 오류 없이 0 · 0 · 0(폴더를 만들지도 않는다)', q.threw || J(q.v));
  const notDir = put(tmp, 'not-a-folder.bin', 40 * DAY, 5);
  q = quiet(() => sweepOld(notDir));
  ok(!q.threw && same(q.v, 0, 0, 0) && there(notDir), '1 폴더가 아닌 것을 줘도 오류 없이 0 · 0 · 0', q.threw || J(q.v));

  // 못 지운 파일 = 남긴 것(다른 프로그램이 열고 있음) — 뒤의 파일은 계속 본다 · 풀리면 다음 차례에 지운다
  const dirBusy = path.join(tmp, 'busy'); fs.mkdirSync(dirBusy);
  const busy = put(dirBusy, 'a-held.png', 40 * DAY, 111), after = put(dirBusy, 'b-old.png', 40 * DAY, 222), busyNew = put(dirBusy, 'c-new.png', 0, 333);
  const hold = await holdOpen(busy);
  if (!hold) skipped('1 못 지운 파일은 남긴 것으로 센다', '이 PC 에서 파일을 잠가 둘 수 없음');
  else {
    q = quiet(() => sweepOld(dirBusy));
    const stillThere = there(busy);
    await hold.release();
    if (!q.threw && !stillThere) skipped('1 못 지운 파일은 남긴 것으로 센다', '이 PC 에서는 다른 프로그램이 연 파일도 지워짐');
    else {
      ok(!q.threw && same(q.v, 1, 222, 2) && stillThere && !there(after) && there(busyNew), '1 다른 프로그램이 연 파일은 오류 없이 남긴 것으로 세고 나머지는 계속 지운다(1 · 222 · 2)', q.threw || J(q.v));
      q = quiet(() => sweepOld(dirBusy));
      ok(!q.threw && same(q.v, 1, 111, 1) && !there(busy), '1 풀린 뒤 다음 차례에 지운다(1 · 111 · 1)', q.threw || J(q.v));
    }
  }

  // ── 2) 언제 · 기록 ───────────────────────────────────────────────────────────
  const fakeTimers = (handle) => { const calls = []; const box = { calls, unrefs: 0, setInterval(fn, ms) { const h = handle ? handle() : { unref() { box.unrefs++; return h; } }; calls.push({ fn, ms, h }); return h; } }; return box; };
  const dirT = path.join(tmp, 'timer'); fs.mkdirSync(dirT);
  const tNames = [];
  const tPut = (name, age, size) => { tNames.push(name); return put(dirT, name, age, size); };
  const tOld = [tPut('2026-02-01T00-00-00-비밀 회의록.png', 40 * DAY, 2048), tPut('2026-02-02T00-00-00-PRIVATE-NOTE.pdf', 50 * DAY, 2048), tPut('2026-02-03T00-00-00-camera-shot.jpg', 31 * DAY, 1024)]; // 합 5120B = 5KB
  const tNew = []; for (let i = 1; i <= 7; i++) tNew.push(tPut(`2026-02-1${i}T00-00-00-최근 첨부-${i}.png`, i * DAY, 100));
  const logs = []; const tm = fakeTimers();
  q = quiet(() => startSweep(dirT, { log: (m) => logs.push(String(m)), timers: tm }));
  ok(!q.threw && tOld.every(f => !there(f)) && tNew.every(there), '2 부르는 즉시 한 번 정리한다(오래된 3개 지움 · 새 7개 남김)', q.threw || J({ old: tOld.map(there), kept: tNew.filter(there).length }));
  ok(tm.calls.length === 1 && tm.calls[0].ms === 24 * 60 * 60 * 1000 && typeof tm.calls[0].fn === 'function', '2 반복 타이머는 하루(24시간) 간격으로 한 번만 건다', J(tm.calls.map(c => c.ms)));
  ok(tm.unrefs === 1, '2 그 타이머에 unref 를 부른다(데몬이 끝나는 것을 붙잡지 않는다)', `unref ${tm.unrefs}번`);
  ok(q.v === tm.calls[0]?.h, '2 타이머 핸들을 돌려준다');
  const n1 = nums(logs[0] || '');
  ok(logs.length === 1 && !/[\r\n]/.test(logs[0].trim()), '2 지운 것이 있으면 로그 한 줄', J(logs));
  ok(logs.length === 1 && n1.includes(3) && n1.includes(30) && n1.includes(7), '2 그 줄에 지운 개수(3) · 기준 날수(30) · 남긴 개수(7)가 들어 있다', J(logs));
  ok(logs.length === 1 && n1.includes(5), '2 그 줄에 지운 크기(5KB = 5120B)가 들어 있다', J(logs));
  const leak = (text) => tNames.filter((n) => text.includes(n) || text.includes(n.slice(20)) || text.includes(path.parse(n.slice(20)).name));
  ok(leak(logs.join('\n')).length === 0, '2 로그에 파일 이름이 없다', J(leak(logs.join('\n'))));

  // 타이머가 울리면 다시 정리한다 — 지운 것이 있을 때만 한 줄 더
  const late = tPut('2026-02-20T00-00-00-나중에 낡은 것.png', 45 * DAY, 3000);
  q = quiet(() => tm.calls[0].fn());
  ok(!q.threw && !there(late) && tNew.every(there), '2 타이머가 울리면 다시 정리한다', q.threw || J({ late: there(late) }));
  ok(logs.length === 2 && nums(logs[1]).includes(1) && nums(logs[1]).includes(30) && nums(logs[1]).includes(7) && leak(logs[1]).length === 0, '2 다시 정리해 지운 것이 있으면 한 줄 더(이름 없음)', J(logs.slice(1)));
  q = quiet(() => tm.calls[0].fn());
  ok(!q.threw && logs.length === 2, '2 지운 것이 없는 차례에는 로그가 없다', q.threw || J(logs.slice(2)));
  ok(tm.calls.length === 1, '2 타이머가 울려도 타이머를 더 걸지 않는다', `${tm.calls.length}개`);

  // 처음부터 지울 것이 없으면 조용하다
  const dirQ = path.join(tmp, 'quiet'); fs.mkdirSync(dirQ); put(dirQ, 'new-1.png', 0, 10); put(dirQ, 'new-2.png', 29 * DAY, 10);
  const logsQ = []; const tmQ = fakeTimers();
  q = quiet(() => startSweep(dirQ, { log: (m) => logsQ.push(String(m)), timers: tmQ }));
  ok(!q.threw && logsQ.length === 0 && tmQ.calls.length === 1 && fs.readdirSync(dirQ).length === 2, '2 지운 것이 없으면 로그 없음(타이머는 건다)', q.threw || J(logsQ));

  // everyMs 를 주면 그 간격 · unref 가 없는 타이머도 받아들인다
  const tmE = fakeTimers(() => 7);
  q = quiet(() => startSweep(dirQ, { everyMs: 1234, timers: tmE }));
  ok(!q.threw && tmE.calls.length === 1 && tmE.calls[0].ms === 1234 && q.v === 7, '2 everyMs 를 주면 그 간격으로 걸고, unref 가 없는 타이머여도 오류가 없다', q.threw || J({ ms: tmE.calls[0]?.ms, v: q.v }));

  // 폴더가 아닌 것 · 없는 폴더를 줘도 예외가 밖으로 나오지 않는다(부를 때도, 타이머가 울릴 때도)
  for (const [label, bad] of [['폴더가 아닌 것을', notDir], ['없는 폴더를', nope]]) {
    const logsB = []; const tmB = fakeTimers();
    q = quiet(() => startSweep(bad, { log: (m) => logsB.push(String(m)), timers: tmB }));
    const q2 = quiet(() => tmB.calls[0]?.fn());
    ok(!q.threw && !q2.threw && tmB.calls.length === 1 && logsB.length <= 1 && leak(logsB.join('\n')).length === 0, `2 ${label} 줘도 예외가 밖으로 나오지 않는다(타이머는 건다)`, q.threw || q2.threw || J(logsB));
  }
  ok(there(notDir) && !there(nope), '2 그 뒤에도 폴더가 아닌 것은 그대로고 없는 폴더를 만들지 않는다');

  // 옵션 없이 부르면 진짜 타이머 — 프로세스가 끝나는 것을 붙잡지 않는 상태여야 한다
  q = quiet(() => startSweep(dirQ));
  const realRef = q.v && typeof q.v.hasRef === 'function' ? q.v.hasRef() : null;
  try { clearInterval(q.v); } catch {}
  ok(!q.threw && realRef === false, '2 옵션 없이 부르면 진짜 타이머를 걸되 프로세스를 붙잡지 않는다(hasRef = false)', q.threw || String(realRef));

  // ── 3) 데몬 연결 ─────────────────────────────────────────────────────────────
  const PORT = 3468;
  const soul = path.join(tmp, 'soul'); fs.mkdirSync(path.join(soul, '_agent'), { recursive: true });
  const state = path.join(tmp, 'state'); fs.mkdirSync(state);
  fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ voice: { preload: false } }), 'utf8');
  fs.writeFileSync(path.join(state, 'sessions.json'), '[]', 'utf8');
  fs.writeFileSync(path.join(state, 'tutorial.json'), JSON.stringify({ done: true }), 'utf8');
  // 데몬을 띄우기 전에: 40일 넘은 첨부 3개(합 328704B = 321KB — 로그의 다른 줄에 우연히 나오지 않을 숫자) + 방금 만든 것 7개 + 하위 폴더 안의 오래된 것 하나
  const up = path.join(state, 'uploads'); fs.mkdirSync(up);
  const dNames = [];
  const dPut = (name, age, size) => { dNames.push(name); return put(up, name, age, size); };
  const dOld = [dPut('2026-03-01T00-00-00-예전 화면 캡처.png', 40 * DAY, 102400), dPut('2026-03-02T00-00-00-OLD-CAMERA.jpg', 45 * DAY, 102400), dPut('2026-03-03T00-00-00-old-doc.pdf', 60 * DAY, 123904)];
  const dNew = []; for (let i = 1; i <= 7; i++) dNew.push(dPut(`2026-03-1${i}T00-00-00-방금 붙인 것-${i}.png`, 0, 64));
  const upSub = path.join(up, 'kept-folder'); fs.mkdirSync(upSub); const upSubOld = put(upSub, 'inner-old.png', 80 * DAY, 9);

  d = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, IRIS_ROOT: soul, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: path.join(tmp, 'mods'), IRIS_FACE_AUTO_RESUME: '0', IRIS_FACE_UPDATE_CHECK: '0' } });
  let exited = false; d.on('exit', () => { exited = true; });
  let upOk = false, health = null;
  for (let i = 0; i < 120 && !upOk && !exited; i++) { await sleep(250); try { const rs = await fetch(`http://127.0.0.1:${PORT}/api/health`); upOk = rs.ok; if (upOk) health = await rs.json(); } catch {} }
  ok(upOk && health?.pid === d.pid, `3 시험 데몬 ${PORT}(방금 띄운 것)`);
  if (!(upOk && health?.pid === d.pid)) throw new Error(`포트 ${PORT} 의 데몬이 방금 띄운 것이 아니다 — 여기서 멈춘다`);

  for (let i = 0; i < 40 && dOld.some(there); i++) await sleep(250); // 될 때까지 최대 10초
  ok(dOld.every(f => !there(f)), '3 데몬이 뜨면 상태 폴더 uploads 의 오래된 첨부(40일 넘음)가 지워진다', J(dOld.map(there)));
  ok(dNew.every(there), '3 방금 만든 첨부는 남아 있다', `${dNew.filter(there).length}/7`);
  ok(there(upSub) && there(upSubOld), '3 uploads 안의 하위 폴더와 그 안의 오래된 파일은 그대로다');

  // 데몬 로그(상태 폴더의 daemon.log): 정리 기록 한 줄 · 파일 이름 없음 — 올리기를 하기 전에 읽는다(올리기 기록은 이 검사의 대상이 아니다)
  const logFile = path.join(state, 'daemon.log');
  if (!there(logFile)) skipped('3 데몬 로그에 정리 기록 한 줄', '시험 데몬이 상태 폴더에 로그 파일을 쓰지 않음');
  else {
    const text = fs.readFileSync(logFile, 'utf8');
    const lines = text.split(/\r?\n/).filter(Boolean).map((l) => l.replace(/^\S+\s/, '')); // 맨 앞의 시각을 뗀다
    const hit = lines.filter((l) => { const n = nums(l); return n.includes(3) && n.includes(30) && n.includes(321) && n.includes(7); });
    ok(hit.length === 1, '3 데몬 로그에 정리 기록 한 줄(지운 3 · 기준 30일 · 321KB · 남긴 7)', J(hit.length ? hit : lines.map((l) => l.slice(0, 60))));
    const leaked = dNames.concat('inner-old.png').filter((n) => text.includes(n) || text.includes(n.replace(/^\S{20}/, '')));
    ok(leaked.length === 0, '3 데몬 로그에 첨부 파일 이름이 없다', J(leaked));
  }

  // 올리기: 돌려받은 경로가 정리하는 바로 그 폴더(임시 상태 폴더의 uploads) 안인지
  const real = (p) => { let v = p; try { v = fs.realpathSync.native(p); } catch {} v = path.resolve(v); return process.platform === 'win32' ? v.toLowerCase() : v; };
  const body = Buffer.from('upload-keep check — 첨부 올리기 확인', 'utf8');
  let res = null, got = null;
  try { res = await fetch(`http://127.0.0.1:${PORT}/api/upload`, { method: 'POST', headers: { 'x-file-name': encodeURIComponent('검사 첨부.txt'), 'content-type': 'application/octet-stream' }, body }); got = await res.json(); } catch (e) { got = { error: String(e && e.message) }; }
  ok(res?.ok && typeof got?.path === 'string' && there(got.path), '3 시험 데몬에 올리기(/api/upload)가 된다', J({ status: res?.status, got }));
  if (typeof got?.path === 'string' && there(got.path)) {
    ok(real(path.dirname(got.path)) === real(up), '3 올린 파일의 자리 = 정리하는 폴더(임시 상태 폴더의 uploads) 바로 안', J({ got: path.dirname(got.path), want: up }));
    ok(Buffer.compare(fs.readFileSync(got.path), body) === 0 && got.size === body.length, '3 올린 내용 그대로 저장된다');
    ok(dNew.every(there) && there(got.path), '3 올린 뒤에도 새 첨부들은 그대로다');
  } else ok(false, '3 올린 파일의 자리 = 정리하는 폴더(임시 상태 폴더의 uploads) 바로 안', '올리기 실패');
} catch (e) { ok(false, '검사 실행', String(e && e.message)); } finally {
  if (d) { let gone = d.exitCode !== null; d.once('exit', () => { gone = true; }); try { d.kill(); } catch {} for (let i = 0; i < 30 && !gone; i++) await sleep(100); await sleep(300); }
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}

done();
