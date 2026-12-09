// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 모듈 콘센트(계약 v1, 2026-09-11 설계 조각 1): modules\<이름>\module.json 을 읽어 별 프로세스로 띄우고 stdio JSON 한 줄 계약으로만 대화한다.
// 코어는 모듈에 세션·폴더·기록·사용자 정보를 주지 않는다. 허용 목록 밖의 말은 버리고 로그만 남긴다. 정본 = docs/모듈-계약-v1.md.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import readline from 'node:readline';

export const CONTRACT = 1;
export const NAME_RE = /^[a-z][a-z0-9-]{1,31}$/;
const STATUSES = ['stopped', 'running', 'failed', 'incompatible', 'grade-unsupported'];

export function semverGte(a, b) {
  const pa = String(a || '0').split('.').map(n => parseInt(n, 10) || 0), pb = String(b || '0').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x > y; }
  return true;
}

/** module.json 내용만 검증(파일 존재는 호출자가 본다). */
export function validateInfo(info, faceVersion) {
  if (!info || typeof info !== 'object') return { ok: false, status: 'incompatible', reason: 'module.json is not an object' };
  if (!NAME_RE.test(String(info.name || ''))) return { ok: false, status: 'incompatible', reason: `bad name: ${info.name}` };
  if (Number(info.contract) !== CONTRACT) return { ok: false, status: 'incompatible', reason: `contract ${info.contract} (Face supports ${CONTRACT})` };
  if (info.minFace && !semverGte(faceVersion, info.minFace)) return { ok: false, status: 'incompatible', reason: `needs Face ≥ ${info.minFace} (this is ${faceVersion})` };
  const grade = Number(info.grade ?? 0);
  if (![0, 1, 2].includes(grade)) return { ok: false, status: 'incompatible', reason: `bad grade: ${info.grade}` };
  if (grade !== 0) return { ok: false, status: 'grade-unsupported', reason: `grade ${grade} needs consent (not in contract v1)` };
  return { ok: true, status: 'ok', reason: '' };
}

export function readModuleJson(dir) {
  const file = path.join(dir, 'module.json');
  if (!fs.existsSync(file)) return { error: 'module.json missing' };
  let content; try { content = fs.readFileSync(file, 'utf8'); } catch (e) { return { error: `module.json unreadable: ${e.message}` }; }
  try { return { info: JSON.parse(content) }; } catch (e) { return { error: `module.json invalid JSON: ${e.message}` }; }
}

export class ModuleHost {
  constructor({ dir, faceVersion, log = () => {}, onChange = () => {}, onNotify = () => {}, theme = () => ({ id: 'indigo', mode: 'dark' }), lang = 'ko', restartMax = 3, restartDelayMs = 1000, healthyMs = 60000, denyPorts = [], renamed = {} }) {
    Object.assign(this, { renamed, dir, faceVersion, log, onChange, onNotify, theme, lang, restartMax, restartDelayMs, healthyMs, denyPorts: new Set(denyPorts.map(Number)) });
    this.mods = new Map(); // name → { name, dir, info, status, reason, panel, badge, official, proc, pid, restarts, stopping, restartTimer, startedAt }
    this.skipped = new Set(); // 이름 규칙 밖이라 건너뛴 폴더(로그 1회용)
    this.adopted = new Set(); // 옛 이름 폴더에서 상태를 옮겨 온 새 이름(로그 1회용)
  }
  // 이름이 바뀐 모듈(2026-12-09): `renamed` = { 옛 이름: 새 이름 } — 본체는 모듈 이름을 모르고, 표는 카탈로그(`formerly`)에서 온다.
  // 새 이름 폴더가 있고 옛 이름 모듈이 돌고 있지 않을 때만: ① 새 폴더의 state 가 비어 있으면 옛 state 를 한 번 복사해 온다(로그인 · 열쇠를 잇는다)
  // ② 옛 폴더는 목록에서 뺀다(같은 계정으로 두 모듈이 함께 뜨지 않게). 옛 폴더는 지우지도 고치지도 않는다 — 되돌리려면 새 폴더만 지우면 된다.
  retired() {
    const out = new Map(); const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
    for (const [old, neu] of Object.entries(this.renamed || {})) {
      if (!NAME_RE.test(old) || !NAME_RE.test(String(neu)) || old === neu) continue;
      const od = path.join(this.dir, old), nd = path.join(this.dir, neu);
      if (!isDir(od) || !isDir(nd) || this.mods.get(old)?.proc) continue;
      out.set(old, neu);
      try {
        const os = path.join(od, 'state'), ns = path.join(nd, 'state');
        if (isDir(os) && fs.readdirSync(os).length && !(isDir(ns) && fs.readdirSync(ns).length) && !this.mods.get(neu)?.proc) {
          fs.cpSync(os, ns, { recursive: true });
          if (!this.adopted.has(neu)) { this.adopted.add(neu); this.log(`module "${neu}": adopted state from "${old}" (old folder kept)`); }
        }
      } catch (e) { this.log(`module "${neu}": state adopt from "${old}" failed: ${String(e.message).slice(0, 120)}`); }
    }
    return out;
  }
  scan() {
    const seen = new Set(); const retired = fs.existsSync(this.dir) ? this.retired() : new Map();
    if (fs.existsSync(this.dir)) for (const f of fs.readdirSync(this.dir).sort()) {
      try {
        const d = path.join(this.dir, f); if (!fs.statSync(d).isDirectory() || /\.(installing|old)$/.test(f)) continue;
        if (retired.has(f)) { if (!this.skipped.has(f)) { this.skipped.add(f); this.log(`module skip "${f}": renamed to "${retired.get(f)}" (old folder kept, not listed)`); } continue; }
        // v2.73.1(2026-09-21 사용자 실측): 이름 규칙(NAME_RE) 밖 폴더 — 설치기 ≤2.0.33 이 남긴 `messenger.prev(-N)` 같은 것 — 는 모듈로 읽지 않는다.
        // 읽으면 "맞지 않음" 두 번째 모듈로 보이는데, 제거 창구는 규칙 안 이름만 받아 지울 수도 없었다. 한 번만 로그에 남기고 건너뛴다.
        if (!NAME_RE.test(f)) { if (!this.skipped.has(f)) { this.skipped.add(f); this.log(`module skip "${f}": folder name outside the module name rule (not listed)`); } continue; }
        seen.add(f);
        const prev = this.mods.get(f);
        const m = prev || { name: f, restarts: 0, panel: null, badge: 0, proc: null, pid: null, stopping: false, restartTimer: null };
        m.dir = d; m.official = fs.existsSync(path.join(d, '.official'));
        const r = readModuleJson(d);
        if (r.error) { m.info = null; m.status = 'incompatible'; m.reason = r.error; }
        else {
          m.info = r.info; const v = validateInfo(r.info, this.faceVersion);
          const entry = path.join(d, String(r.info.entry || 'index.mjs'));
          if (v.ok && r.info.name !== f) { m.status = 'incompatible'; m.reason = `folder "${f}" ≠ module.json name "${r.info.name}"`; }
          else if (v.ok && !fs.existsSync(entry)) { m.status = 'incompatible'; m.reason = `entry missing: ${r.info.entry || 'index.mjs'}`; }
          else if (!v.ok) { m.status = v.status; m.reason = v.reason; }
          else if (!m.proc) { m.status = 'stopped'; m.reason = ''; }
        }
        this.mods.set(f, m);
      } catch (e) {
        seen.add(f);
        const prev = this.mods.get(f);
        const m = prev || { name: f, restarts: 0, panel: null, badge: 0, proc: null, pid: null, stopping: false, restartTimer: null };
        m.status = 'incompatible'; m.reason = `scan error: ${e.message}`;
        this.mods.set(f, m);
      }
    }
    for (const name of [...this.mods.keys()]) if (!seen.has(name) && !this.mods.get(name).proc) { clearTimeout(this.mods.get(name).restartTimer); this.mods.delete(name); }
    this.onChange();
    return this.list();
  }
  list() {
    return [...this.mods.values()].map(m => ({ name: m.name, label: String(m.info?.label || m.name), icon: String(m.info?.icon || 'plug'), version: String(m.info?.version || '?'), contract: Number(m.info?.contract) || null, grade: Number(m.info?.grade ?? 0), status: m.status, reason: m.reason || '', panel: m.panel, badge: m.badge || 0, official: !!m.official, pid: m.pid }));
  }
  // ---- 프로세스: node <entry> 를 자식으로. stdin/stdout = 계약 전선, stderr = 로그. PID 는 메모리 + 로그. ----
  start(name) {
    const m = this.mods.get(name); if (!m || m.proc || m.status !== 'stopped') return;
    clearTimeout(m.restartTimer); m.restartTimer = null; // 방어: 대기 중이던 재시작 타이머가 있었다면 새 기동이 그걸 대체
    const stateDir = path.join(m.dir, 'state'); fs.mkdirSync(stateDir, { recursive: true });
    const entry = path.join(m.dir, String(m.info.entry || 'index.mjs'));
    const proc = spawn(process.execPath, [entry], { cwd: m.dir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, IRIS_MODULE_NAME: name, IRIS_MODULE_STATE: stateDir } });
    m.proc = proc; m.pid = proc.pid; m.status = 'running'; m.reason = ''; m.stopping = false; m.panel = null; m.badge = 0; m.startedAt = Date.now();
    this.log(`module start ${name} pid=${proc.pid}`);
    readline.createInterface({ input: proc.stdout }).on('line', (line) => this._line(m, line));
    readline.createInterface({ input: proc.stderr }).on('line', (line) => this.log(`module ${name} stderr: ${line.slice(0, 300)}`));
    proc.on('error', (e) => { this.log(`module ${name} spawn error: ${e.message}`); if (!proc.pid) { m.proc = null; m.pid = null; m.status = 'failed'; m.reason = `spawn error: ${e.message}`; this.onChange(); } });
    proc.stdin.on('error', (e) => this.log(`module ${name} stdin error: ${e.code || e.message}`));
    proc.on('exit', (code, sig) => {
      const wasStopping = m.stopping; m.proc = null; m.pid = null; m.panel = null; m.badge = 0;
      if (!wasStopping && Date.now() - m.startedAt >= this.healthyMs) m.restarts = 0;
      if (wasStopping) { m.status = 'stopped'; m.reason = ''; this.log(`module exit ${name} (requested)`); }
      else if (m.restarts < this.restartMax) { m.restarts++; m.status = 'stopped'; this.log(`module exit ${name} code=${code} sig=${sig} → restart ${m.restarts}/${this.restartMax}`); m.restartTimer = setTimeout(() => { m.restartTimer = null; if (!m.proc && m.status === 'stopped') this.start(name); }, this.restartDelayMs); }
      else { m.status = 'failed'; m.reason = `crashed ${this.restartMax} times (last code=${code})`; this.log(`module exit ${name} → failed`); }
      this.onChange();
    });
    this._send(m, { t: 'hello', contract: CONTRACT, face: this.faceVersion, stateDir, lang: this.lang, theme: this.theme() });
    this.onChange();
  }
  stop(name) {
    const m = this.mods.get(name); if (!m) return Promise.resolve();
    clearTimeout(m.restartTimer); m.restartTimer = null; // 재시작 대기 중이었으면 여기서 취소 — 안 그러면 stop 뒤에도 새 프로세스가 뜬다
    if (!m.proc) return Promise.resolve(); // 이미 stopped·incompatible·grade-unsupported·failed 등 — 상태를 건드리지 않는다
    m.stopping = true; const proc = m.proc; this._send(m, { t: 'shutdown' });
    return new Promise((resolve) => {
      const timer = setTimeout(() => { if (m.proc === proc) { this.log(`module ${name} ignored shutdown → kill pid=${proc.pid}`); try { proc.kill(); } catch {} } }, 2000);
      proc.once('exit', () => { clearTimeout(timer); setTimeout(resolve, 10); });
    });
  }
  startAll() { for (const m of this.mods.values()) if (m.status === 'stopped') this.start(m.name); }
  stopAll() { return Promise.all([...this.mods.keys()].map(n => this.stop(n))); }
  _send(m, obj) { try { m.proc?.stdin.write(JSON.stringify(obj) + '\n'); } catch (e) { this.log(`module ${m.name} stdin write failed: ${e.message}`); } }
  // 허용 목록: panel · badge · notify · queue(무시). 그 밖은 버리고 로그.
  _line(m, line) {
    let msg; try { msg = JSON.parse(line); } catch { this.log(`module ${m.name} not json: ${line.slice(0, 120)}`); return; }
    const t = msg?.t;
    if (t === 'panel') {
      const url = String(msg.url || ''); const pm = /^http:\/\/127\.0\.0\.1:(\d+)\//.exec(url);
      if (pm && url.length <= 300 && this.denyPorts.has(Number(pm[1]))) this.log(`module ${m.name} panel rejected (own port): ${url.slice(0, 120)}`);
      else if (pm && url.length <= 300) { m.panel = url; this.onChange(); }
      else this.log(`module ${m.name} panel rejected: ${url.slice(0, 120)}`);
    }
    else if (t === 'badge') { m.badge = Math.max(0, Math.min(999, Math.floor(Number(msg.count) || 0))); this.onChange(); }
    else if (t === 'notify') { const s = (v, n) => String(v ?? '').slice(0, n); this.onNotify({ module: m.name, title: s(msg.title, 80) || m.info?.label || m.name, sub: s(msg.sub, 120), target: s(msg.target, 120) }); }
    else if (t === 'queue') this.log(`module ${m.name} queue ignored (contract v1)`);
    else this.log(`module ${m.name} dropped: ${String(t).slice(0, 60)}`);
  }
}
