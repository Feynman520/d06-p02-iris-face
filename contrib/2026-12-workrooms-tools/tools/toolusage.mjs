// IRIS-Face · 로컬 대화 기록(Claude·Codex·Gemini)과 MCP 중계 로그에서 스킬·MCP 마지막 사용 시각을 증분 캐시로 집계한다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const CACHE_SCHEMA = 3;
const CL_MCP_CALL_RE = /"type"\s*:\s*"tool_use"[^}]{0,260}?"name"\s*:\s*"mcp__([a-zA-Z0-9_-]+?)__/g;
const CX_MCP_CALL_RE = /"type"\s*:\s*"(?:function_call|custom_tool_call)"[^}]{0,260}?"name"\s*:\s*"mcp__([a-zA-Z0-9_-]+?)__/g;
const CL_SKILL_TOOL_RE = /"type"\s*:\s*"tool_use"[^}]{0,260}?"name"\s*:\s*"Skill"[^}]{0,300}?"skill"\s*:\s*"([^"]+)"/g;
const SKILL_READ_RE = /(?:"type"\s*:\s*"tool_use"|"type"\s*:\s*"(?:function_call|custom_tool_call)")[^\n]{0,600}?skills[\\\/]+([a-zA-Z0-9._-]+)[\\\/]+SKILL\.md/gi;
const GEMINI_READ_SKILL_RE = /"Path"\s*:\s*"[^"]*?[\\\/]skills[\\\/]+([a-zA-Z0-9._-]+)[\\\/]+SKILL\.md"/gi;
const TS_RE = /"timestamp"\s*:\s*"([^"]+)"/;

function bump(obj, id, ts, addCount = 1) {
  if (!id) return;
  const k = String(id).toLowerCase();
  const ms = typeof ts === 'number' ? ts : Date.parse(ts || '');
  const cur = obj[k] || { lastAt: 0, count: 0 };
  cur.count += addCount;
  if (Number.isFinite(ms) && ms > cur.lastAt) cur.lastAt = ms;
  obj[k] = cur;
}

function walkFiles(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, ext, out);
    else if (e.name.endsWith(ext)) out.push(p);
  }
  return out;
}

export function scanJsonlFile(filePath, { isCodex = false, mtimeMs = 0 } = {}) {
  const skills = {}, mcp = {};
  let txt;
  try { txt = fs.readFileSync(filePath, 'utf8'); } catch { return { skills, mcp }; }
  const hasMcp = txt.includes('mcp__');
  const hasSkill = txt.includes('SKILL.md') || (!isCodex && txt.includes('"Skill"'));
  if (!hasMcp && !hasSkill) return { skills, mcp };

  const mcpRe = isCodex ? CX_MCP_CALL_RE : CL_MCP_CALL_RE;
  let pos = 0;
  while (pos < txt.length) {
    let nl = txt.indexOf('\n', pos);
    if (nl < 0) nl = txt.length;
    const line = txt.slice(pos, nl);
    pos = nl + 1;
    if (!line) continue;

    const lineHasCall = isCodex
      ? (line.includes('"function_call"') || line.includes('"custom_tool_call"'))
      : line.includes('"tool_use"');
    if (!lineHasCall) continue;

    const lm = hasMcp && line.includes('mcp__');
    const ls = hasSkill && (line.includes('SKILL.md') || (!isCodex && line.includes('"Skill"')));
    if (!lm && !ls) continue;

    const tm = TS_RE.exec(line);
    const ts = tm ? Date.parse(tm[1]) : mtimeMs;

    if (lm) {
      mcpRe.lastIndex = 0;
      let m;
      while ((m = mcpRe.exec(line))) bump(mcp, m[1], ts);
    }
    if (ls) {
      if (!isCodex && line.includes('"Skill"')) {
        CL_SKILL_TOOL_RE.lastIndex = 0;
        let m;
        while ((m = CL_SKILL_TOOL_RE.exec(line))) {
          const key = m[1].split(':').pop();
          if (key) bump(skills, key, ts);
        }
      }
      if (line.includes('SKILL.md')) {
        SKILL_READ_RE.lastIndex = 0;
        let m;
        while ((m = SKILL_READ_RE.exec(line))) bump(skills, m[1], ts);
      }
    }
  }
  return { skills, mcp };
}

export function scanRelayLogFile(filePath) {
  const skills = {}, mcp = {};
  let txt;
  try { txt = fs.readFileSync(filePath, 'utf8'); } catch { return { skills, mcp }; }
  for (const line of txt.split('\n')) {
    if (!line || !line.includes('"shim-exit"') || !line.includes('"started": true')) continue;
    try {
      const j = JSON.parse(line);
      if (j.ev === 'shim-exit' && j.started === true && typeof j.id === 'string') {
        const name = j.id.split('.').slice(2).join('.');
        if (name) bump(mcp, name, Date.parse(j.t || ''));
      }
    } catch {}
  }
  return { skills, mcp };
}

export function scanGeminiDbFile(filePath, { mtimeMs = 0 } = {}) {
  const skills = {}, mcp = {};
  let db;
  try {
    db = new DatabaseSync(filePath, { readOnly: true, timeout: 150 });
    const rows = db.prepare('SELECT step_payload FROM steps WHERE step_type = 132').all();
    for (const r of rows) {
      if (!r?.step_payload) continue;
      const text = Buffer.from(r.step_payload).toString('utf8');
      if (!text.includes('read_file') || !text.includes('SKILL.md')) continue;
      GEMINI_READ_SKILL_RE.lastIndex = 0;
      let m;
      while ((m = GEMINI_READ_SKILL_RE.exec(text))) bump(skills, m[1], mtimeMs);
    }
  } catch {}
  finally { try { db?.close(); } catch {} }
  return { skills, mcp };
}

function mergeMaps(target, src) {
  for (const [k, v] of Object.entries(src || {})) {
    if (!v || !v.count) continue;
    const cur = target[k] || { lastAt: 0, count: 0 };
    cur.count += v.count;
    if (v.lastAt > cur.lastAt) cur.lastAt = v.lastAt;
    target[k] = cur;
  }
}

export class ToolUsageTracker {
  constructor({ root, stateDir, home = process.env.IRIS_AGENTS_HOME ?? os.homedir(), broadcast = () => {}, log = () => {} }) {
    this.root = root;
    this.stateDir = stateDir;
    this.home = home;
    this.broadcast = broadcast;
    this.log = log;
    this.cacheFile = path.join(stateDir, 'tool-usage-cache.json');
    this.cache = this.loadCache();
    this.scanning = false;
    this.lastScanAt = 0;
    this.agg = this.aggregate();
  }

  loadCache() {
    try {
      const j = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      if (j && j.schema === CACHE_SCHEMA && j.files && typeof j.files === 'object') return j;
    } catch {}
    return { schema: CACHE_SCHEMA, files: {} };
  }

  saveCache() {
    try {
      fs.mkdirSync(this.stateDir, { recursive: true });
      const tmp = `${this.cacheFile}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(this.cache), 'utf8');
      fs.renameSync(tmp, this.cacheFile);
    } catch {}
  }

  aggregate() {
    const skills = {}, mcp = {};
    for (const entry of Object.values(this.cache.files)) {
      mergeMaps(skills, entry.skills);
      mergeMaps(mcp, entry.mcp);
    }
    return { skills, mcp };
  }

  snapshot() {
    const hasCache = Object.keys(this.cache.files).length > 0;
    return {
      ready: hasCache || this.lastScanAt > 0,
      scanning: this.scanning,
      updatedAt: this.lastScanAt || null,
      skills: this.agg.skills,
      mcp: this.agg.mcp,
    };
  }

  collectSources() {
    const out = [];
    for (const f of walkFiles(path.join(this.root, '_agent', 'claude', 'projects'), '.jsonl')) out.push({ kind: 'claude', file: f });
    for (const f of walkFiles(path.join(this.root, '_agent', 'codex', 'sessions'), '.jsonl')) out.push({ kind: 'codex', file: f });
    for (const f of walkFiles(path.join(this.root, '_agent', 'shared', 'mcp-relay', 'logs'), '.log')) out.push({ kind: 'relay', file: f });
    if (this.home) {
      const gdir = path.join(this.home, '.gemini', 'antigravity-cli', 'conversations');
      if (fs.existsSync(gdir)) {
        try {
          for (const name of fs.readdirSync(gdir)) if (name.endsWith('.db')) out.push({ kind: 'gemini', file: path.join(gdir, name) });
        } catch {}
      }
    }
    return out;
  }

  refreshAsync({ minIntervalMs = 15_000 } = {}) {
    if (this.scanning) return Promise.resolve(false);
    if (this.lastScanAt && Date.now() - this.lastScanAt < minIntervalMs) return Promise.resolve(false);
    this.scanning = true;
    return this.doScan().catch((err) => {
      this.log(`toolusage scan error: ${err?.message || err}`);
      return false;
    }).finally(() => {
      this.scanning = false;
    });
  }

  async doScan() {
    const t0 = Date.now();
    const sources = this.collectSources();
    const liveKeys = new Set();
    let dirty = false, scanned = 0;

    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      let st;
      try { st = fs.statSync(s.file); } catch { continue; }
      liveKeys.add(s.file);
      const prev = this.cache.files[s.file];
      if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size) continue;

      let res;
      if (s.kind === 'claude') res = scanJsonlFile(s.file, { isCodex: false, mtimeMs: st.mtimeMs });
      else if (s.kind === 'codex') res = scanJsonlFile(s.file, { isCodex: true, mtimeMs: st.mtimeMs });
      else if (s.kind === 'relay') res = scanRelayLogFile(s.file);
      else res = scanGeminiDbFile(s.file, { mtimeMs: st.mtimeMs });

      this.cache.files[s.file] = { mtimeMs: st.mtimeMs, size: st.size, skills: res.skills, mcp: res.mcp };
      dirty = true;
      scanned++;
      // 이벤트 루프를 막지 않도록 6개 파일마다 양보한다.
      if (scanned % 6 === 0) await new Promise((r) => setImmediate(r));
    }

    for (const key of Object.keys(this.cache.files)) {
      if (!liveKeys.has(key)) { delete this.cache.files[key]; dirty = true; }
    }

    this.lastScanAt = Date.now();
    if (dirty) {
      this.agg = this.aggregate();
      this.saveCache();
      this.log(`toolusage: ${scanned}/${sources.length} files scanned in ${Date.now() - t0}ms`);
      this.broadcast({ type: 'tools', busy: null, changed: 'usage' });
    }
    return dirty;
  }
}
