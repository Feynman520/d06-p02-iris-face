// IRIS-Face · MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { subscriptionEnv, CODEX_OPTIONS } from '../daemon/official-cli.mjs';
import { gateMode } from '../daemon/official-mode.mjs';
import { OfficialGate } from '../daemon/official-gate.mjs';
import { SessionManager, childEnv } from '../daemon/sessions.mjs';
import { activeAgentsMap, agentStatus, toolCmdPath } from '../daemon/wake.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
function scratch(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'iris-retired-'));
  t.after(()=>{ if (path.dirname(dir)===os.tmpdir() && path.basename(dir).startsWith('iris-retired-')) fs.rmSync(dir,{recursive:true,force:true}); });
  return dir;
}

test('기존 설치본의 로그인 도구와 별도 복구 앱을 불러오지 않는다',()=>{
  for (const f of ['daemon/doctor.mjs','daemon/auth.mjs','daemon/agents/antigravity.gate.mjs','daemon/limits.mjs','app/doctor.js','app/manual/topics/doctor.html']) {
    assert.equal(fs.existsSync(path.join(root,f)),false,f);
  }
  for(const f of ['launch.mjs','daemon/server.mjs','app/index.html','app/main.js','app/settings.js','app/agent-gate.js']) {
    const src=fs.readFileSync(path.join(root,f),'utf8');
    assert.doesNotMatch(src,/teamclaude|iris[ -]?doctor|\/api\/(?:auth|relay|doctor|dash|wake)\b|ensure-(?:proxy|dash)|longkey|localhost:345[67]|127\.0\.0\.1:345[67]/i,f);
  }
});
test('프로그램을 불러올 때 과거 주소와 외부 결제용 변수를 전달하지 않는다',()=>{
  const dirty={...Object.fromEntries(['ANTHROPIC_BASE_URL','Anthropic_Api_Key','ANTHROPIC_AUTH_TOKEN',
    'CLAUDE_CODE_OAUTH_TOKEN','CLAUDE_CODE_USE_BEDROCK','IRIS_LONGKEY_FILE','TEAMCLAUDE_CONFIG',
    'OPENAI_API_KEY','OPENAI_BASE_URL','GEMINI_API_KEY','CLOUD_CODE_URL','CODEX_ACCESS_TOKEN'].map(k=>[k,'fixture'])),
    CLAUDE_CONFIG_DIR:'config',CODEX_HOME:'history'};
  assert.deepEqual(subscriptionEnv(dirty),{CLAUDE_CONFIG_DIR:'config',CODEX_HOME:'history'});
  const keep=process.env.ANTHROPIC_BASE_URL;
  try {process.env.ANTHROPIC_BASE_URL='test-old'; assert.equal(childEnv().ANTHROPIC_BASE_URL,undefined);}
  finally {if(keep===undefined)delete process.env.ANTHROPIC_BASE_URL;else process.env.ANTHROPIC_BASE_URL=keep;}
  assert.ok(CODEX_OPTIONS.includes('model_provider=openai') && CODEX_OPTIONS.includes('forced_login_method=chatgpt'));
});
test('선택 값이 잘못되면 사용을 중단하고 이전 방식으로 돌아가지 않는다',async t=>{
  const dir=scratch(t);
  for(const value of ['{',JSON.stringify({version:1,mode:'legacy'}),JSON.stringify({version:2,mode:'official'})]){
    fs.writeFileSync(path.join(dir,'iris-gate-mode.json'),value);
    assert.throws(()=>gateMode(dir));
  }
  let probes=0;
  const gate=new OfficialGate({dir,disabledByConfig:true,probe:async()=>{probes++;}});
  await gate.refresh();
  assert.equal(probes,0);
  for(const a of ['claude','codex','antigravity']) {
    assert.equal(gate.view()[a].state,'damaged');
    assert.throws(()=>gate.ticket(a));
  }
});
test('옛 설치 기록은 읽기만 하고, 프로그램이 없을 때도 계정 단추는 유지한다',t=>{
  const dir=scratch(t);
  const r={installed:{claude:{active:false},codex:{active:true}}};
  const before=JSON.stringify(r);
  const agents={claude:{},codex:{}};
  assert.deepEqual(activeAgentsMap(agents,r),agents);
  assert.deepEqual(agentStatus(r,dir).missing,['claude','codex']);
  assert.deepEqual(agentStatus(r,dir).sleeping,['claude']);
  const cmd=toolCmdPath(dir,'codex');fs.mkdirSync(path.dirname(cmd),{recursive:true});fs.writeFileSync(cmd,'');
  assert.deepEqual(agentStatus(r,dir).missing,['claude']);
  assert.equal(JSON.stringify(r),before);
});
test('종료 코드가 없을 때 끝난 대화를 정리하며 다시 전송하지 않는다',async()=>{
  const rec={pid:2147483647,agent:'codex'};
  const live={gateTicket:'one',procAt:Date.now()};
  let calls=0;
  const sm={hooks:{official:{assertLive:(_r,state)=>assert.equal(state,live)}},
    sessions:new Map([['a',rec]]),live:new Map([['a',live]]),
    finishExit:(id,r,state,code)=>{assert.equal(id,'a');assert.equal(r,rec);assert.equal(state,live);assert.equal(code,null);calls++;}};
  await SessionManager.prototype._dropFlow.call(sm,'a',rec,live);
  assert.equal(calls,1);
});
test('대화가 끊긴 동안 계정을 바꾼 경우에는 새 계정으로 재개하지 않는다',async()=>{
  const rec={agent:'codex'}, live={gateTicket:'old'};
  let sent=false;
  const sm={hooks:{official:{assertLive:(_r,state)=>{assert.equal(state,live);throw Error('선택이 바뀜');}}},
    sessions:new Map([['a',rec]]),live:new Map([['a',live]]),switchTo:()=>{sent=true;}};
  await assert.rejects(SessionManager.prototype._dropFlow.call(sm,'a',rec,live),/선택이 바뀜/);
  assert.equal(sent,false);
});

// 2026-12-15: 2.0 이후의 설치 패키지는 금고를 만들지 않아 「복구 문구 보기」가 늘 실패했다 — 단추와 창구를 함께 없앴다.
test('쓰지 않는 금고의 복구 문구 단추와 창구를 다시 만들지 않는다',()=>{
  const server=fs.readFileSync(path.join(root,'daemon','server.mjs'),'utf8');
  for(const name of ['settings.js','index.html']){
    assert.doesNotMatch(fs.readFileSync(path.join(root,'app',name),'utf8'),/st-recovery|vault\/reveal/);
  }
  assert.doesNotMatch(server,/vault\/reveal|ShowRecovery/);
  assert.doesNotMatch(server,/env: applyReceiptEnv\(/);
});

test('업데이트 압축 파일에서 아직 풀지 않은 항목도 정확히 꺼낸다',async t=>{
  const {zipWrite,zipIndex}=await import('../daemon/zip.mjs');
  const {extractTo}=await import('../daemon/update.mjs');
  const dir=scratch(t);
  const bytes=zipWrite([{name:'folder/note.txt',data:Buffer.from('content'),deflate:true}]);
  const entries=zipIndex(bytes);
  extractTo(bytes,entries,dir);
  assert.equal(fs.readFileSync(path.join(dir,'folder','note.txt'),'utf8'),'content');
});
