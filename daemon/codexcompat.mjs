// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 이전 대화의 연결 방식을 읽어서 사본이 필요한지 판단한다. 원본 기록은 수정하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// node:sqlite 는 Node 22.13+/24 에 있다. 없거나 막혔으면 DB 는 건너뛰고(재개 검사가 DB 를 보므로) 이유를 화면에 보인다.
function sqlite() { try { return require('node:sqlite'); } catch { return null; } }

function openDb(file, { readOnly }) {
  if (!fs.existsSync(file)) return null;
  try {
    const { DatabaseSync } = sqlite() || {};
    if (!DatabaseSync) return null;
    const db = new DatabaseSync(file, { readOnly });
    try { db.exec('PRAGMA busy_timeout = 3000'); } catch { /* 읽기 전용이면 무시 */ }
    return db;
  } catch { return null; }
}

/** sessions\ 와 archived_sessions\ 아래에서 rollout-…-<id>.jsonl 을 찾는다(목록 DB 에 없을 때). */
export function findRollout(codexHome, threadId, { fsImpl = fs } = {}) {
  const suffix = `-${threadId}.jsonl`;
  const walk = (dir, depth) => {
    let ents; try { ents = fsImpl.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isFile() && e.name.startsWith('rollout-') && e.name.endsWith(suffix)) return p;
      if (e.isDirectory() && depth < 4) { const r = walk(p, depth + 1); if (r) return r; }
    }
    return null;
  };
  return walk(path.join(codexHome, 'sessions'), 0) || walk(path.join(codexHome, 'archived_sessions'), 0);
}

function readFirstLine(file) {
  const b = fs.readFileSync(file);
  const nl = b.indexOf(0x0a);
  return { bytes: b, nl, first: nl < 0 ? b.toString('utf8') : b.subarray(0, nl).toString('utf8') };
}

/** 이 대화가 어느 연결로 만들어졌는지(DB 우선, 없으면 기록 파일 첫 줄). → { provider, rollout, inDb } */
export function threadProvider(codexHome, threadId) {
  let provider = null, rollout = null, inDb = false;
  const db = openDb(path.join(codexHome, 'state_5.sqlite'), { readOnly: true });
  if (db) {
    try {
      const row = db.prepare('SELECT model_provider, rollout_path FROM threads WHERE id = ?').get(threadId);
      if (row) { provider = row.model_provider ?? null; rollout = row.rollout_path || null; inDb = true; }
    } catch { /* 표가 없거나 잠김 — 파일로 본다 */ } finally { try { db.close(); } catch {} }
  }
  if (!rollout || !fs.existsSync(rollout)) rollout = findRollout(codexHome, threadId);
  let fileProvider = null;
  if (rollout) {
    try { const j = JSON.parse(readFirstLine(rollout).first); if (j?.type === 'session_meta') fileProvider = j.payload?.model_provider ?? null; } catch { /* 첫 줄이 이상함 */ }
  }
  return { provider: provider ?? fileProvider, fileProvider, rollout, inDb };
}

export function providerReason(from, to) {
  return `이 대화는 '${from}' 연결로 만들어졌고 지금 코덱스 설정은 '${to}' 연결입니다.`;
}

/** 프로세스가 곧바로 끝났을 때 화면 마지막 줄들에서 실제 원인 한두 줄을 고른다(ANSI 는 헤드리스 터미널이 이미 걷어 냄). */
export function exitReasonFrom(lines) {
  const ls = (lines || []).map((l) => String(l).trim()).filter(Boolean);
  const hit = ls.filter((l) => /(error|failed|fatal|오류|실패|not found|denied|refused)/i.test(l));
  const pick = (hit.length ? hit.slice(-2) : ls.slice(-2)).join(' · ');
  if (!pick) return null;
  const mismatch = pick.match(/This chat uses ([\w-]+), but your current provider is ([\w-]+)/i);
  const text = mismatch ? `${providerReason(mismatch[1], mismatch[2])} (${pick})` : pick;
  return text.length > 400 ? text.slice(0, 399) + '…' : text;
}
