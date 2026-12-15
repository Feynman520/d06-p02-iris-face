// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 예전에 만든 대화를 읽을 때 원본 파일과 대화 목록을 바꾸지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { threadProvider, exitReasonFrom } from '../daemon/codexcompat.mjs';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');
let pass = 0, fail = 0;
const ok = (cond, name) => { if (cond) { pass++; console.log(`PASS ${name}`); } else { fail++; console.log(`FAIL ${name}`); } };

const RELAY_CFG = 'model_provider = "iris"\napproval_policy = "never"\n\n[model_providers.iris]\nname = "OpenAI"\nbase_url = "http://127.0.0.1:3456/backend-api/codex"\nwire_api = "responses"\nrequires_openai_auth = true\nsupports_websockets = false\n\n[mcp_servers.x]\ncommand = "y"\n';
const ID = '01a03c8d-5039-7fd0-b759-6a27c4ebef51';
const ID2 = '01a03c8d-0000-7fd0-b759-000000000002';

function makeHome({ cfg = RELAY_CFG, inDb = true, id = ID, provider = 'openai' } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-cxc-'));
  if (cfg != null) fs.writeFileSync(path.join(home, 'config.toml'), cfg, 'utf8');
  const day = path.join(home, 'sessions', '2026', '11', '02');
  fs.mkdirSync(day, { recursive: true });
  const rollout = path.join(day, `rollout-2026-11-02T10-00-00-${id}.jsonl`);
  const meta = { timestamp: '2026-11-02T01:00:00.000Z', type: 'session_meta', payload: { id, cwd: 'C:\\x', model_provider: provider, base_instructions: { text: '한글 지시 — 그대로' } } };
  const rest = '{"type":"response_item","payload":{"text":"안녕 \\u0007 그대로"}}\r\n{"type":"event_msg"}\n';
  fs.writeFileSync(rollout, JSON.stringify(meta) + '\n' + rest, 'utf8');
  const db = new DatabaseSync(path.join(home, 'state_5.sqlite'));
  db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, model_provider TEXT NOT NULL, title TEXT NOT NULL DEFAULT "")');
  if (inDb) db.prepare('INSERT INTO threads (id, rollout_path, model_provider) VALUES (?, ?, ?)').run(id, rollout, provider);
  db.close();
  return { home, rollout, rest };
}
const dbProvider = (home, id) => { const db = new DatabaseSync(path.join(home, 'state_5.sqlite'), { readOnly: true }); try { return db.prepare('SELECT model_provider FROM threads WHERE id = ?').get(id)?.model_provider ?? null; } finally { db.close(); } };
const firstMeta = (f) => JSON.parse(fs.readFileSync(f, 'utf8').split('\n')[0]);
const homes = [];
try {
  for (const provider of ['iris','teamclaude','openai']) {
    for (const inDb of [false,true]) {
      const home=makeHome({provider,inDb}); homes.push(home.home);
      const before=fs.readFileSync(home.rollout);
      const info=threadProvider(home.home,ID);
      ok(info.provider===provider && info.inDb===inDb, '기존 대화의 연결 이름을 읽는다');
      ok(fs.readFileSync(home.rollout).equals(before), '대화 원본을 보존한다');
      if (inDb) ok(dbProvider(home.home,ID)===provider, '대화 목록을 보존한다');
      ok(!fs.existsSync(path.join(home.home,'iris-backup')), '자동 변환을 하지 않는다');
    }
  }
  ok(!!exitReasonFrom(['Error: login failed']),'시작 실패 이유를 표시한다');
} finally {
for (const h of homes) { try { fs.rmSync(h, { recursive: true, force: true }); } catch {} }
}
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
