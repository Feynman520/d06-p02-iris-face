// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 설정 「끊긴 세션 이어 열기」 검사 — 판정 함수 · 끄면 아무것도 열지 않는지 · 데몬의 답 · 설정 화면의 스위치를 실제로 돌려 본다.
//   코드의 글자를 대조하지 않는다(구현을 바꿔도 동작이 같으면 통과한다).
//   1) 판정 표(순수 함수 daemon/auto-resume.mjs): 환경 변수 → 설정 → 켬
//   2) 끄면 아무것도 열지 않는다: 잃은 카드가 있는 임시 상태 폴더에서 resumeLost({ enabled: false }) = 빈 목록 · 띄운 것 0 · 잃은 카드 그대로 / enabled: true 면 띄운다
//      (가짜 pty — 진짜 CLI · 프로세스 접촉 0)
//   3) 데몬의 답: 시험 데몬을 세 번 차례로 띄워 /api/health 의 autoResume 를 본다(기본 · 설정 끔 · 환경 변수 끔)
//   4) 화면: 그 데몬들에 실제 화면을 열어 스위치의 자리 · 값 · 잠금 · 안내 · 저장을 본다(playwright 없으면 이 절만 SKIP)
// 시험 데몬 3469 + 임시 상태 폴더(진짜 데몬 3458 · 진짜 상태 폴더 · CLI 접촉 0). 시험 데몬의 세션 목록은 언제나 빈 배열이다 — 잃은 카드를 넣으면 데몬이 진짜 CLI 를 띄운다.
// 시험 데몬은 이 검사가 가진 자식 핸들로만 끈다. 포트에 다른 것이 떠 있으면 건드리지 않고 그 자리에서 멈춘다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

let pass = 0, fail = 0, skip = 0;
const J = (v) => JSON.stringify(v) ?? String(v); // 값이 없을 때도 "undefined" 로 적는다(실패 줄에 본 값이 남게)
const ok = (cond, name, note = '') => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}${note ? ' -> ' + note : ''}`); } };
const skipped = (name, why) => { skip++; console.log(`SKIP ${name} -> ${why}`); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// 조건이 될 때까지 최대 ms 기다린다(고정 마감 대신 — PC 가 느려도 코드 문제 없이 깨지지 않게). 돌려주는 값 = 마지막으로 본 값
const until = async (fn, ms = 8000, step = 150) => { const end = Date.now() + ms; let v; for (;;) { try { v = await fn(); } catch { v = undefined; } if (v || Date.now() > end) return v; await sleep(step); } };
const done = () => { if (skip) console.log(`\nSKIP ${skip}건(위의 SKIP 줄 — FAIL 로 세지 않는다)`); console.log(`\n${pass} PASS / ${fail} FAIL`); process.exit(fail ? 1 : 0); };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(import.meta.url);
const ENV_KEY = 'IRIS_FACE_AUTO_RESUME';
const SWITCH_NAME = '끊긴 세션 이어 열기';

// ── 1) 판정 표 ─────────────────────────────────────────────────────────────────
let autoResumeState;
try { ({ autoResumeState } = await import(pathToFileURL(path.join(ROOT, 'daemon', 'auto-resume.mjs')).href)); }
catch (e) { ok(false, '모듈 daemon/auto-resume.mjs 불러오기', String(e && e.message)); done(); }
ok(typeof autoResumeState === 'function', '1 모듈이 autoResumeState 를 내보낸다');
if (typeof autoResumeState !== 'function') done();
{
  const is = (r, enabled, source) => !!r && r.enabled === enabled && r.source === source && Object.keys(r).sort().join(',') === 'enabled,source';
  const row = (name, settings, env, enabled, source) => { let r, threw = ''; try { r = autoResumeState(settings, env); } catch (e) { threw = String(e && e.message); } ok(is(r, enabled, source), `1 ${name} → ${enabled ? '켬' : '끔'}/${source}`, threw || J(r)); };
  row('설정 · 환경 변수 없음', {}, {}, true, 'default');
  row('설정 끔', { autoResume: false }, {}, false, 'setting');
  row('설정 켬', { autoResume: true }, {}, true, 'setting');
  row("환경 변수 '0' 이 설정 켬을 이긴다", { autoResume: true }, { [ENV_KEY]: '0' }, false, 'env');
  row("환경 변수 '1' 이 설정 끔을 이긴다", { autoResume: false }, { [ENV_KEY]: '1' }, true, 'env');
  row("환경 변수 '0' + 설정 없음", {}, { [ENV_KEY]: '0' }, false, 'env');
  row("환경 변수가 '0' 이 아닌 다른 글자('off')면 켬", { autoResume: false }, { [ENV_KEY]: 'off' }, true, 'env');
  row('빈 환경 변수는 없는 것으로 본다(설정 끔을 따름)', { autoResume: false }, { [ENV_KEY]: '' }, false, 'setting');
  row('빈 환경 변수 + 설정 없음', {}, { [ENV_KEY]: '' }, true, 'default');
  row("설정 값이 글자('false')면 무시", { autoResume: 'false' }, {}, true, 'default');
  row('설정 값이 숫자(0)면 무시', { autoResume: 0 }, {}, true, 'default');
  row('설정 값이 null 이면 무시', { autoResume: null }, {}, true, 'default');
  row('settings 가 null 이어도 된다', null, {}, true, 'default');
  row("settings 가 null + 환경 변수 '0'", null, { [ENV_KEY]: '0' }, false, 'env');
  // 인자를 주지 않으면 이 프로세스의 환경 변수를 본다 — 잠깐 바꿔 보고 원래대로 돌려놓는다
  const had = Object.prototype.hasOwnProperty.call(process.env, ENV_KEY), before = process.env[ENV_KEY];
  try {
    process.env[ENV_KEY] = '0'; const off = autoResumeState({ autoResume: true });
    delete process.env[ENV_KEY]; const none = autoResumeState();
    ok(is(off, false, 'env') && is(none, true, 'default'), '1 환경 변수 인자를 주지 않으면 이 프로세스의 것을 본다 · 인자가 하나도 없어도 된다', J({ off, none }));
  } catch (e) { ok(false, '1 환경 변수 인자를 주지 않으면 이 프로세스의 것을 본다', String(e && e.message)); }
  finally { if (had) process.env[ENV_KEY] = before; else delete process.env[ENV_KEY]; }
  // 넘긴 것을 고치지 않는다(순수 함수)
  const s = { autoResume: false, theme: 'x' }, e = { [ENV_KEY]: '1', OTHER: 'y' }; const s0 = J(s), e0 = J(e); autoResumeState(s, e);
  ok(J(s) === s0 && J(e) === e0, '1 넘겨받은 설정 · 환경 변수 표를 고치지 않는다');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-face-autoresume-'));
let cur = null;      // 지금 떠 있는 시험 데몬(이 검사의 자식)
let browser = null;
try {
  // ── 2) 끄면 아무것도 열지 않는다(가짜 pty) ──────────────────────────────────────
  {
    let SessionManager = null;
    try { ({ SessionManager } = await import(pathToFileURL(path.join(ROOT, 'daemon', 'sessions.mjs')).href)); }
    catch (e) { ok(false, '2 모듈 daemon/sessions.mjs 불러오기', String(e && e.message)); }
    if (SessionManager) {
      // 살아 있지 않은 PID 하나(재개 길이 살아 있는 PID 를 끄려 들지 않게 — 실제로 없는 번호인지 확인하고 쓴다)
      const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; } };
      const DEAD = [999999, 999983, 999979, 999961].find((n) => !alive(n));
      if (!DEAD) skipped('2 끄면 아무것도 열지 않는다', '없는 PID 를 고르지 못함');
      else {
        const dir = path.join(tmp, 'lost'); fs.mkdirSync(dir);
        const cwd = process.cwd();
        fs.writeFileSync(path.join(dir, 'sessions.json'), JSON.stringify([
          { id: 's1', cwd, agent: 'claude', model: 'fable', effort: 'high', status: 'busy', pid: DEAD, sessionId: '11111111-1111-4111-8111-111111111111', title: '일하다 끊긴 카드' },
          { id: 's2', cwd, agent: 'codex', model: 'terra', effort: 'medium', status: 'idle', pid: DEAD, sessionId: '22222222-2222-4222-8222-222222222222', title: '기다리다 끊긴 카드' },
          { id: 's3', cwd, agent: 'claude', model: 'fable', effort: 'high', status: 'exited', pid: DEAD, sessionId: '33333333-3333-4333-8333-333333333333', title: '스스로 끝난 카드' },
        ], null, 2), 'utf8');
        class FakePty { constructor(cols, rows) { this.pid = 41000 + FakePty.n++; this.cols = cols; this.rows = rows; } onData() {} onExit() {} write() {} resize() {} kill() {} }
        FakePty.n = 1;
        class TestSM extends SessionManager { // 띄우기를 가짜 pty 로 바꾼다 — 진짜 CLI · 프로세스 접촉 0
          spawn(cmd, cwd, cols, rows) { this.spawned = [...(this.spawned || []), { cmd, cwd }]; return new FakePty(cols, rows); }
        }
        const sm = new TestSM(dir, { onLog: () => {}, codexHome: dir }); // 코덱스 재개 호환이 진짜 설정 폴더를 읽지 않게
        const lostIds = () => sm.lost().map(r => r.id).join(',');
        ok(lostIds() === 's1,s2', '2 시험 준비: 잃은 카드 둘(스스로 끝난 카드는 대상 아님)', lostIds());
        const off = sm.resumeLost({ gapMs: 0, enabled: false });
        await sleep(80); // 미뤄 둔 띄우기가 있다면 드러날 틈
        ok(Array.isArray(off) && off.length === 0, '2 끄면 돌려주는 목록이 비어 있다', J(off));
        ok(!(sm.spawned || []).length, '2 끄면 아무것도 띄우지 않는다', `띄운 수 ${(sm.spawned || []).length}`);
        ok(lostIds() === 's1,s2' && sm.get('s1').status === 'dead' && sm.get('s2').status === 'dead' && sm.get('s1').lost === true && !sm.get('s1').resumedAt,
          '2 끄면 잃은 카드는 그대로 남는다(손으로 재개할 수 있게)', J({ lost: lostIds(), s1: sm.get('s1').status, s2: sm.get('s2').status }));
        const on = sm.resumeLost({ gapMs: 0, enabled: true });
        await until(() => (sm.spawned || []).length >= 2, 3000, 20);
        ok(Array.isArray(on) && on.join(',') === 's1,s2', '2 같은 상태에서 켜면 잃은 카드가 대상이 된다', J(on));
        ok((sm.spawned || []).length === 2 && sm.get('s1').status === 'busy' && sm.get('s2').status === 'busy' && lostIds() === '', '2 켜면 그 카드들을 띄운다(가짜 pty 2회 · 잃은 카드 0)', J({ spawned: (sm.spawned || []).length, lost: lostIds() }));
        ok(sm.get('s3').status === 'dead' && !sm.get('s3').resumedAt, '2 켜도 스스로 끝난 카드는 열지 않는다');
      }
    }
  }

  // ── 3) 데몬의 답 · 4) 화면 ───────────────────────────────────────────────────────
  const PORT = 3469, BASE = `http://127.0.0.1:${PORT}`;
  const health = async () => { const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) }); return r.ok ? r.json() : null; };
  const savedSettings = async () => { const r = await fetch(`${BASE}/api/settings`, { signal: AbortSignal.timeout(2000) }); return r.json(); };
  const answering = async () => { try { await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
  const soul = path.join(tmp, 'soul'); fs.mkdirSync(path.join(soul, '_agent'), { recursive: true });

  // 띄우기 전에: 그 포트에 이미 무엇이 떠 있으면 이 검사의 것이 아니다 — 건드리지 않고 멈춘다
  if (await answering()) throw new Error(`포트 ${PORT} 에 이미 다른 것이 떠 있다 — 건드리지 않고 여기서 멈춘다`);

  let seq = 0;
  /** 시험 데몬 하나: envValue = 자식에게 줄 환경 변수 값(undefined = 그 키를 지운다), extra = settings.json 에 더할 값 */
  async function startDaemon(label, { envValue, extra = {} }) {
    const state = path.join(tmp, `state-${++seq}`); fs.mkdirSync(state);
    fs.writeFileSync(path.join(state, 'settings.json'), JSON.stringify({ voice: { preload: false }, ...extra }), 'utf8');
    fs.writeFileSync(path.join(state, 'sessions.json'), '[]', 'utf8'); // 반드시 빈 배열 — 잃은 카드가 있으면 데몬이 진짜 CLI 를 띄운다
    fs.writeFileSync(path.join(state, 'tutorial.json'), JSON.stringify({ done: true }), 'utf8');
    const env = { ...process.env, IRIS_ROOT: soul, IRIS_FACE_PORT: String(PORT), IRIS_FACE_STATE: state, IRIS_FACE_MODULES: path.join(tmp, 'mods'), IRIS_FACE_UPDATE_CHECK: '0' };
    for (const k of Object.keys(env)) if (k.toUpperCase() === ENV_KEY) delete env[k]; // "환경 변수 없음" = 키를 지운다(이 검사를 돌리는 셸에 걸려 있을 수 있다)
    if (envValue !== undefined) env[ENV_KEY] = envValue;
    const child = spawn(process.execPath, [path.join(ROOT, 'daemon', 'server.mjs')], { cwd: ROOT, windowsHide: true, stdio: 'ignore', env });
    const h = { child, state, label, gone: false }; child.on('exit', () => { h.gone = true; }); child.on('error', () => { h.gone = true; });
    cur = h;
    const hl = await until(async () => (h.gone ? { gone: true } : await health()), 30000, 250);
    const mine = !!hl && !hl.gone && hl.pid === child.pid;
    ok(mine, `3 ${label}: 시험 데몬 ${PORT}(방금 띄운 것)`, hl?.gone ? '데몬이 뜨지 않고 끝남' : hl ? `pid ${hl.pid} ≠ ${child.pid}` : '답 없음');
    if (!mine) throw new Error(`포트 ${PORT} 의 데몬이 방금 띄운 것이 아니다 — 여기서 멈춘다`);
    return { ...h, health: hl };
  }
  /** 자기 자식만 끈다 → 끝난 것과 포트가 풀린 것을 확인한 뒤 돌아온다 */
  async function stopDaemon(h) {
    if (!h) return;
    try { h.child.kill(); } catch {}
    await until(() => h.child.exitCode !== null || h.child.signalCode !== null, 8000, 100);
    const free = await until(async () => !(await answering()), 10000, 200);
    if (cur && cur.child === h.child) cur = null;
    if (!free) throw new Error(`시험 데몬을 껐는데 포트 ${PORT} 가 풀리지 않는다 — 여기서 멈춘다`);
  }
  const sameAR = (v, enabled, source) => !!v && v.enabled === enabled && v.source === source;

  // 화면 준비(없으면 4절만 SKIP)
  let chromium = null;
  { let pw = null;
    for (const c of ['playwright', path.join(process.env.APPDATA || '', 'npm/node_modules/playwright')]) { try { pw = req.resolve(c); break; } catch {} }
    if (pw) { try { const mod = await import(pathToFileURL(pw).href); chromium = (mod.default || mod).chromium; browser = await chromium.launch(); } catch (e) { browser = null; skipped('4 화면', `브라우저를 띄우지 못함: ${String(e && e.message).split('\n')[0]}`); } }
    else skipped('4 화면', 'playwright 없음'); }
  const errs = [];
  /** 데몬마다 새 브라우저 컨텍스트(localStorage 의 설정 사본이 앞 시험과 섞이지 않게) */
  async function openPage() {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${BASE}/`); await sleep(1800);
    await p.keyboard.press('Escape'); await sleep(200);
    return { ctx, p };
  }
  /** 설정 → 「세션 기본값」 묶음을 연다(다시 불러온 뒤에도 같은 길) */
  async function openSessionPane(p) {
    const shown = await p.evaluate(() => { const s = document.getElementById('settings'); return !!s && !s.hidden; });
    if (!shown) await p.click('#btn-settings');
    await p.click('#st-nav [data-pane="session"]');
    await until(() => p.evaluate(() => { const el = document.getElementById('st-autoresume'); return !!el && el.getClientRects().length > 0; }), 5000);
  }
  const look = (p) => p.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const sw = document.getElementById('st-autoresume'), note = document.getElementById('st-autoresume-env');
    const pane = document.querySelector('.st-pane[data-pane="session"]');
    const row = sw?.closest('.st-opt'), grp = sw?.closest('.st-grp');
    const shownGroups = pane ? [...pane.querySelectorAll('.st-grp')].filter(vis) : [];
    return {
      exists: !!sw, type: sw?.type, inPane: !!(sw && pane && pane.contains(sw)), paneShown: vis(pane), visible: vis(sw),
      checked: sw?.checked, disabled: sw?.disabled,
      noteExists: !!note, noteVisible: vis(note), noteInGroup: !!(note && grp && grp.contains(note)), noteText: (note?.textContent || '').trim(),
      name: (row?.querySelector('.st-opt-text')?.firstChild?.textContent || '').trim(),
      sub: (row?.querySelector('.st-opt-text small')?.textContent || '').trim(),
      title: (grp?.querySelector('h3')?.textContent || '').trim(),
      last: !!grp && shownGroups[shownGroups.length - 1] === grp && pane.lastElementChild === grp,
      hints: grp ? [...grp.querySelectorAll('.st-hint')].filter(vis).length : 0,
    };
  });

  // ⓐ 환경 변수 없음 + 설정 없음
  {
    const h = await startDaemon('ⓐ 환경 변수 없음 · 설정 없음', { envValue: undefined });
    ok(sameAR(h.health.autoResume, true, 'default'), '3 ⓐ /api/health 의 autoResume = 켬/default', J(h.health.autoResume));
    if (browser) {
      const { ctx, p } = await openPage();
      await openSessionPane(p);
      let s = await look(p);
      ok(s.exists && s.type === 'checkbox' && s.inPane && s.paneShown && s.visible, '4 ⓐ 스위치(체크박스)가 「세션 기본값」 묶음 안에 보인다', J(s));
      ok(s.name === SWITCH_NAME && s.sub.length > 0, `4 ⓐ 스위치 줄의 이름 = 「${SWITCH_NAME}」 + 한 줄 설명`, J({ name: s.name, sub: s.sub }));
      ok(s.title === '다시 켤 때' && s.last && s.hints >= 1, '4 ⓐ 카드 「다시 켤 때」가 묶음의 맨 끝에 있고 안내 글이 보인다', J({ title: s.title, last: s.last, hints: s.hints }));
      ok(s.checked === true, '4 ⓐ 처음에는 켜져 있다(기본)', J(s.checked));
      ok(s.disabled === false, '4 ⓐ 잠기지 않았다');
      ok(s.noteExists && s.noteInGroup && !s.noteVisible, '4 ⓐ 환경 변수 안내는 카드 안에 있지만 숨어 있다', J({ exists: s.noteExists, inGroup: s.noteInGroup, visible: s.noteVisible }));

      // 끄면 데몬의 설정에 저장된다
      await p.locator('#st-autoresume').click();
      let saved = await until(async () => { const v = await savedSettings(); return v && v.autoResume === false ? v : null; }, 6000);
      ok(!!saved, '4 ⓐ 스위치를 끄면 데몬의 설정에 autoResume: false 가 저장된다', J((await savedSettings().catch(() => null))?.autoResume));
      s = await look(p);
      ok(s.checked === false && s.disabled === false, '4 ⓐ 끈 뒤 화면의 스위치도 꺼져 있다', J({ checked: s.checked, disabled: s.disabled }));
      const h2 = await health();
      ok(sameAR(h2?.autoResume, false, 'setting'), '3 ⓐ 설정을 끈 뒤의 /api/health = 끔/setting(요청 때마다 지금 설정으로 판정)', J(h2?.autoResume));

      // 다시 불러와도 꺼져 있다
      await p.reload(); await sleep(1800); await p.keyboard.press('Escape'); await sleep(200);
      await openSessionPane(p);
      s = await look(p);
      ok(s.visible && s.checked === false && s.disabled === false && !s.noteVisible, '4 ⓐ 화면을 다시 불러와 설정을 다시 열면 스위치가 꺼져 있다', J({ visible: s.visible, checked: s.checked, disabled: s.disabled, note: s.noteVisible }));

      // 다시 켜면 true 가 저장된다
      await p.locator('#st-autoresume').click();
      saved = await until(async () => { const v = await savedSettings(); return v && v.autoResume === true ? v : null; }, 6000);
      ok(!!saved, '4 ⓐ 다시 켜면 autoResume: true 가 저장된다', J((await savedSettings().catch(() => null))?.autoResume));
      s = await look(p);
      ok(s.checked === true, '4 ⓐ 켠 뒤 화면의 스위치도 켜져 있다');
      await ctx.close();
    }
    await stopDaemon(h);
  }

  // ⓑ 환경 변수 없음 + 설정 끔
  {
    const h = await startDaemon('ⓑ 환경 변수 없음 · 설정 끔', { envValue: undefined, extra: { autoResume: false, updatedAt: new Date().toISOString() } });
    ok(sameAR(h.health.autoResume, false, 'setting'), '3 ⓑ /api/health 의 autoResume = 끔/setting', J(h.health.autoResume));
    if (browser) {
      const { ctx, p } = await openPage();
      await openSessionPane(p);
      const s = await until(async () => { const v = await look(p); return v.checked === false ? v : null; }, 6000) || await look(p);
      ok(s.visible && s.checked === false && s.disabled === false && !s.noteVisible, '4 ⓑ 데몬에 꺼짐으로 저장돼 있으면 새 화면에서도 꺼져 있다(잠기지 않음 · 안내 숨김)', J({ visible: s.visible, checked: s.checked, disabled: s.disabled, note: s.noteVisible }));
      await ctx.close();
    }
    await stopDaemon(h);
  }

  // ⓒ 환경 변수 '0' + 설정 켬
  {
    const h = await startDaemon("ⓒ 환경 변수 '0' · 설정 켬", { envValue: '0', extra: { autoResume: true, updatedAt: new Date().toISOString() } });
    ok(sameAR(h.health.autoResume, false, 'env'), '3 ⓒ /api/health 의 autoResume = 끔/env(환경 변수가 설정을 이긴다)', J(h.health.autoResume));
    if (browser) {
      const { ctx, p } = await openPage();
      await openSessionPane(p);
      const s = await until(async () => { const v = await look(p); return v.disabled === true ? v : null; }, 6000) || await look(p);
      ok(s.visible && s.checked === false, '4 ⓒ 환경 변수가 끄고 있으면 스위치가 꺼져 있다(설정은 켬인데도)', J({ visible: s.visible, checked: s.checked }));
      ok(s.disabled === true, '4 ⓒ 스위치가 잠겨 있다', J(s.disabled));
      ok(s.noteVisible && s.noteText.includes(ENV_KEY), '4 ⓒ 환경 변수 안내가 보이고 그 환경 변수의 이름을 알려 준다', J({ visible: s.noteVisible, text: s.noteText }));
      // 잠긴 스위치를 눌러도 설정은 바뀌지 않는다
      try { await p.locator('#st-autoresume').click({ force: true, timeout: 2000 }); } catch {}
      try { await p.locator('#st-autoresume').locator('xpath=ancestor::label[1]').click({ force: true, timeout: 2000 }); } catch {}
      await sleep(600);
      const after = await savedSettings().catch(() => null); const s2 = await look(p);
      ok(after?.autoResume === true && s2.checked === false && s2.disabled === true, '4 ⓒ 잠긴 스위치를 눌러도 저장된 설정 · 화면이 그대로다', J({ saved: after?.autoResume, checked: s2.checked, disabled: s2.disabled }));
      await ctx.close();
    }
    await stopDaemon(h);
  }

  if (browser) ok(errs.length === 0, '4 화면 오류 없음', errs.slice(0, 2).join(' | '));
} catch (e) { ok(false, '검사 실행', String(e && e.message)); } finally {
  try { await browser?.close(); } catch {}
  try { cur?.child.kill(); } catch {} // 남아 있으면 자기 자식만
  await sleep(300);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}

done();
