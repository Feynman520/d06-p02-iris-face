// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 실제 계정·모델 호출 없이 대화 연결, 공식 로그인 확인, 사본 동의를 검사한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { OfficialGate } from '../daemon/official-gate.mjs';
import { OfficialSessions } from '../daemon/official-sessions.mjs';
import { gateMode } from '../daemon/official-mode.mjs';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function temp(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'iris-gate-fixture-'));
  t.after(()=>{if(path.dirname(base)===os.tmpdir()&&path.basename(base).startsWith('iris-gate-fixture-')) fs.rmSync(base,{force:true,recursive:true,maxRetries:5,retryDelay:120});});
  return base;
}
function make(t){
  const dir=temp(t);
  let who='first',copies=0;
  const gate=new OfficialGate({dir,locked:true,login:async()=>true,probe:async()=>({state:'ok',email:who+'@example.org'})});
  const calls=[];
  const rows=[{id:'one',agent:'claude',status:'idle',cwd:dir,sessionId:randomUUID()},{id:'two',agent:'claude',status:'idle',cwd:dir,sessionId:randomUUID()},{id:'three',agent:'codex',status:'dead',cwd:dir,sessionId:randomUUID()}];
  const sm={get:id=>rows.find(r=>r.id===id),list:()=>rows,hooks:{},live:new Map(),save:()=>{},
    switchTo:(id,{prompt})=>{sm.live.set(id,{gateTicket:gate.ticket('claude')}); calls.push(['reopen',id,prompt]);},
    send:(id,text)=>calls.push(['send',id,text])};
  const sessions=new OfficialSessions({gate,sm,env:()=>({}),provider:()=>({provider:'iris'}),
    copy:async()=>{copies++;return {sessionId:randomUUID(),recordPath:'new.jsonl'};}});
  return {gate,sm,sessions,rows,calls,change:v=>{who=v;},count:()=>copies};
}
test('여러 대화에 같은 계정을 적용하고, 다시 열 때 보낸 글을 중복 전송하지 않는다',async t=>{
  const {gate,sm,sessions,calls,change}=make(t);await gate.refresh();
  for(const id of ['one','two'])sm.live.set(id,{gateTicket:gate.ticket('claude')});
  await sessions.send('one','첫 문장');
  change('second'); await gate.connect('claude');
  await sessions.send('two','첨부 파일과 요청');
  await sessions.send('one','계속');
  await sessions.send('one','다음');
  assert.deepEqual(calls,[['send','one','첫 문장'],['reopen','two','첨부 파일과 요청'],['reopen','one','계속'],['send','one','다음']]);
});
test('진행 중인 대화와 로그인 확인 중인 대화는 다시 열지 않는다',async t=>{
  const {gate,sm,sessions,rows,calls,change}=make(t);await gate.refresh();
  sm.live.set('one',{gateTicket:gate.ticket('claude')});
  rows[0].status='busy'; assert.ok(sessions.busy('claude'));
  change('second');await assert.rejects(sessions.send('one','취소'));
  await gate.connect('claude');
  await assert.rejects(sessions.send('one','재시도'));
  assert.equal(calls.length,0);
});
test('코덱스 연결이 달라지면 동의받은 원본에 한해 한 번만 사본을 만든다',async t=>{
  const {gate,rows,sessions,count}=make(t);await gate.refresh();
  const rec=rows[2],sourceId=rec.sessionId;
  const revision=gate.ticket('codex');
  await assert.rejects(sessions.prepare('codex',rec),{code:'GATE_COPY'});
  await assert.rejects(sessions.prepare('codex',rec,{confirmCopy:true,sourceId:'wrong',revision}),{code:'GATE_COPY'});
  await assert.rejects(sessions.prepare('codex',rec,{confirmCopy:true,sourceId,revision:'wrong'}),{code:'GATE_COPY'});
  assert.equal(count(),0);assert.equal(sourceId,rec.sessionId);
  await sessions.prepare('codex',rec,{confirmCopy:true,sourceId,revision});
  assert.equal(rec.originalConversation.sessionId,sourceId);
  assert.notEqual(rec.sessionId,sourceId);
  await sessions.prepare('codex',rec);assert.equal(count(),1);
});
test('계정 목록과 실행 설정이 손상되면 자동으로 계정을 고르지 않는다',async t=>{
  const dir=temp(t);
  fs.writeFileSync(path.join(dir,'gate-claude.json'),'{');
  fs.writeFileSync(path.join(dir,'iris-gate-mode.json'),'{');
  const {claude}=new OfficialGate({dir}).view();assert.equal(claude.state,'damaged');
  assert.throws(()=>gateMode(dir));
});
test('연결을 확인하지 못해도 이전 대화 내용을 보존한다',async t=>{
  const {gate,sm,rows,sessions}=make(t);await gate.refresh();
  const rec=rows[2],prev={...rec};
  sessions.copy=async()=>{throw new Error('sample');};
  const args={confirmCopy:true,sourceId:rec.sessionId,revision:gate.ticket('codex')};
  await assert.rejects(sessions.prepare('codex',rec,args));
  assert.deepEqual(rec,prev);
  sessions.copy=async()=>({sessionId:'copy',recordPath:'path'});
  sm.save=()=>{throw new Error('full');};
  await assert.rejects(sessions.prepare('codex',rec,args));
  assert.deepEqual(rec,prev);
});
async function freePort(){
  const s=net.createServer();s.listen(0,'127.0.0.1');await once(s,'listening');
  const port=s.address().port;await new Promise(resolve=>s.close(resolve));return port;
}
async function until(fn,ms=18000){
  const end=Date.now()+ms;
  do {const result=await fn();if(result)return result;await wait(100);}while(Date.now()<end);
  assert.fail('정해진 시간 안에 시험 상태에 도달하지 못했습니다.');
}
function fakeCli(){
  const fs=require('node:fs'),path=require('node:path');
  const [agent,...args]=process.argv.slice(2),home=process.env.IRIS_ROOT;
  const login=path.join(home,agent+'.identity');
  const who=fs.existsSync(login)?fs.readFileSync(login,'utf8'):'one@example.org';
  if(process.env.ANTHROPIC_BASE_URL||process.env.CLAUDE_CODE_OAUTH_TOKEN||process.env.OPENAI_API_KEY)process.exit(11);
  const send=x=>console.log(JSON.stringify(x));
  if(args.includes('login')){
    fs.writeFileSync(login,'two@example.org');
    process.exit(0);
  }
  if(agent==='claude' && args.includes('status')){
    send({loggedIn:true,authMethod:'claude.ai',email:who,apiProvider:'firstParty',other:'EXCLUDED_FROM_OUTPUT'});
  }else if(agent==='codex' && args.includes('app-server')){
    if(!args.includes('forced_login_method=chatgpt')||!args.includes('model_provider=openai'))process.exit(12);
    const input=require('node:readline').createInterface({input:process.stdin});
    input.on('line',line=>{
      const m=JSON.parse(line);if(!m.id)return;
      const result=m.method==='account/read'?{account:{type:'chatgpt',email:who}}:m.method==='account/rateLimits/read'?{rateLimits:{secondary:{usedPercent:30,windowDurationMins:10080}}}:{};
      send({id:m.id,result});
    });
  }
}
test('시험용 창에서 공식 로그인 조회, 계정 선택, 이전 중계기 차단을 함께 점검한다',{skip:process.platform!=='win32'},async t=>{
  const base=temp(t),dir=path.join(base,'state'),soul=path.join(base,'soul'),port=await freePort();
  const helpers=path.join(soul,'_agent','shared','tools');
  for(const d of [dir,soul,path.join(base,'modules'),path.join(base,'home'),path.join(soul,'_agent','claude'),path.join(soul,'_agent','codex')])fs.mkdirSync(d,{recursive:true});
  fs.writeFileSync(path.join(dir,'iris-gate-mode.json'),JSON.stringify({version:1,mode:'official'}));
  for(const agent of ['claude','codex']){
    const bin=path.join(helpers,agent);fs.mkdirSync(bin,{recursive:true});
    fs.writeFileSync(path.join(bin,'stub.cjs'),'('+fakeCli.toString()+')()');
    fs.writeFileSync(path.join(bin,agent+'.cmd'),'@echo off\r\n"'+process.execPath+'" "%~dp0stub.cjs" '+agent+' %*\r\n','ascii');
  }
  const env={...process.env,IRIS_ROOT:soul,IRIS_FACE_PORT:String(port),IRIS_FACE_STATE:dir,IRIS_FACE_MODULES:path.join(base,'modules'),
    USERPROFILE:path.join(base,'home'),HOME:path.join(base,'home'),CLAUDE_CONFIG_DIR:path.join(soul,'_agent','claude'),CODEX_HOME:path.join(soul,'_agent','codex'),
    IRIS_FACE_AUTO_RESUME:'0',IRIS_FACE_UPDATE_CHECK:'0',ANTHROPIC_BASE_URL:'http://127.0.0.1:1',OPENAI_API_KEY:'EXCLUDED_FROM_OUTPUT',
    IRIS_FACE_HUB_URL:'',IRIS_AUTH_DIR:'',IRIS_DOCTOR_DIR:'',TEAMCLAUDE_DASH_DIR:'',IRIS_FACE_FEEDBACK_URL:''};
  const child=spawn(process.execPath,['daemon/server.mjs'],{cwd:ROOT,env,windowsHide:true,stdio:['ignore','ignore','pipe']});
  let errors='';child.stderr.on('data',s=>{errors+=s;});
  const end=once(child,'exit');
  try{
    const origin='http://127.0.0.1:'+port;
    const api=(op='',body=null,site=origin)=>fetch(origin+'/api/gate'+op,{method:body?'POST':'GET',
      headers:{origin:site,'X-IRIS-Gate':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    const status=await until(async()=>{
      if(child.exitCode!=null)assert.fail('시험 서버가 종료됐습니다. '+errors.slice(-500));
      try{const r=await api();const state=await r.json();return state.claude?.state==='ok' && state.codex?.state==='ok' && state;}catch{return false;}
    });
    assert.equal(status.antigravity.state,'locked');
    assert.equal((await api('/connect',{agent:'claude',consent:true},'https://example.org')).status,403);
    assert.equal((await api('/connect',{agent:'claude'})).status,409);
    assert.equal((await api('/connect',{agent:'antigravity',consent:true})).status,409);
    assert.equal((await api('/connect',{agent:'claude',consent:true})).status,200);
    const result=await until(async()=>{const j=await (await api()).json();return !j.claude.pending && j;});
    assert.equal(result.claude.actual,'two@example.org');
    assert.equal(result.codex.actual,'one@example.org');
    await api('/refresh',{agent:'codex'});
    const l=await (await fetch(origin+'/api/limits')).json();
    assert.ok(Math.abs(l.codex.d7-0.3)<0.001);
    assert.equal(l.anthropic.state,'unknown');
    const health=await (await fetch(origin+'/api/health')).json();
    assert.ok(health.features.officialGate);
    for(const k of ['doctor','auth','dashPort']) assert.equal(health.features[k],undefined);
    for(const route of ['/api/auth/renew','/api/auth/refresh','/api/doctor/connect','/api/doctor/checkup',
        '/api/doctor/open','/api/doctor/treat','/api/dash/ensure','/api/wake']){
      assert.equal((await fetch(origin+route,{method:'POST',headers:{origin}})).status,404,route);
    }
    for(const route of ['/api/auth','/api/doctor','/api/doctor/records','/api/relay/ready','/app/doctor.js']){
      assert.equal((await fetch(origin+route,{headers:{origin}})).status,404,route);
    }
    for(const file of fs.readdirSync(dir).filter(f=>/^gate-|daemon\.log/.test(f))){
      assert.doesNotMatch(fs.readFileSync(path.join(dir,file),'utf8'),/EXCLUDED_FROM_OUTPUT/);
    }
    for(const name of ['official-gate.js','official-gate.css'])assert.equal((await fetch(origin+'/app/'+name)).status,200);
  }finally{
    if(child.exitCode==null)child.kill();await end;await wait(300);
  }
});
