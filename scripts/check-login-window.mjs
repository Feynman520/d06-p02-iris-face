// IRIS-Face · 안티그래비티 로그인. 가짜 실행 파일과 메모리 안의 입출력만 사용한다.
// 시험을 시작하기 전에 자식 실행 자체를 가로챈다. 창이나 브라우저를 열지 않는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {test} from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'iris-face-loginwin-'));
const local=path.join(tmp,'Kim & Lee (PC) 선생님');
const bin=path.join(local,'agy','bin','agy.exe');
fs.mkdirSync(path.dirname(bin),{recursive:true});
fs.writeFileSync(bin,'');
const env={...process.env,LOCALAPPDATA:local,ANTHROPIC_API_KEY:'fake',OPENAI_API_KEY:'fake',TEAMCLAUDE_PORT:'1'};
for(const k of Object.keys(env))if(k.toUpperCase()==='IRIS_FACE_STATE')delete env[k];
const calls=[];
const real=childProcess.spawn;
childProcess.spawn=(file,args,options)=>{
  const child=Object.assign(new EventEmitter(),{pid:32100,spawnfile:file,stdin:new PassThrough(),stdout:new PassThrough(),
    stderr:new PassThrough(),writes:[],file,args,options,kill(){this.killed=true;this.emit('close',null);}});
  child.stdin.on('data',b=>child.writes.push(b.toString()));
  calls.push(child);
  return child;
};
syncBuiltinESMExports();
test.after(()=>{
  childProcess.spawn=real;syncBuiltinESMExports();
  if(path.dirname(tmp)===os.tmpdir() && path.basename(tmp).startsWith('iris-face-loginwin-'))fs.rmSync(tmp,{recursive:true,force:true});
});
const {officialLogin,officialStatus}=await import('../daemon/official-cli.mjs');
const starter='Antigravity Starter Quota';
const header='Opening your browser to sign in with Google...\r\nhttps://example.invalid/?state=PRIVATE_FIXTURE_FIELD\r\nWaiting for sign-in to complete...\r\n\r\n';
const plans=(names=[starter])=>'Select a plan for demo@example.org:\r\n'+
  names.map((n,i)=>'  '+(i+1)+'. '+n+'\r\n').join('')+'Enter plan number (1-'+names.length+', or q to cancel): ';
function begin(t,base=env){
  const ctl=new AbortController(),asks=[],issues=[];
  const result=officialLogin('antigravity',ctl.signal,base,undefined,undefined,undefined,{
    onPlans:(labels,reply)=>{if(labels)asks.push({labels,reply});},
    onIssue:code=>issues.push(code)
  });
  const child=calls.at(-1);
  t.after(()=>{child.emit('close',1);});
  return {child,asks,issues,ctl,result};
}
test('보이는 창을 거치지 않고 로그인 프로그램 한 개만 연다. 로그인 주소를 저장하거나 전달하지 않는다',async t=>{
  const n=calls.length;
  const {child,asks,issues,result}=begin(t);
  assert.equal(calls.length,n+1);
  assert.equal(child.file,process.platform==='win32'?bin:'agy');
  assert.deepEqual(child.args,['login']);
  assert.equal(child.options.windowsHide,true);
  assert.ok(!child.options.shell);
  assert.deepEqual(child.options.stdio,['pipe','pipe','pipe']);
  for(const key of ['ANTHROPIC_API_KEY','OPENAI_API_KEY','TEAMCLAUDE_PORT'])assert.ok(!(key in child.options.env));
  child.stdout.write(header);
  assert.deepEqual(child.writes,[]);
  child.emit('close',0);
  assert.equal(await result,true);
  assert.deepEqual([asks,issues],[[],[]]);
});
test('무료 항목 하나만 있을 때 입력 안내 끝까지 기다렸다가 1과 줄바꿈을 한 번만 보낸다',async t=>{
  for(const stream of ['stdout','stderr']){
    const {child,asks,result}=begin(t);
    const screen=header+plans().replace(starter,'\x1b[32m'+starter+'\x1b[0m');
    const out=child[stream];
    for(const byte of Buffer.from(screen.slice(0,-2)))out.write(Buffer.from([byte]));
    assert.deepEqual(child.writes,[],'마지막 콜론 전에는 대기');
    out.write(': ');
    await tick();
    assert.deepEqual(child.writes,['1\n']);
    assert.equal(asks.length,0);
    out.write('\r\n'+plans());
    await tick();
    assert.deepEqual(child.writes,['1\n'],'같은 로그인에서 재시도하지 않는다');
    child.emit('close',0);
    assert.equal(await result,true);
  }
});
test('여러 항목이나 낯선 단일 항목은 화면에서 고른 번호만 받는다',async t=>{
  for(const names of [[starter,'Google AI Pro'],['Google AI Ultra'],['New Plan']]){
    const {child,asks,result}=begin(t);
    child.stderr.write(header);child.stdout.write(plans(names));await tick();
    assert.deepEqual(child.writes,[]);
    assert.equal(asks.length,1);
    assert.deepEqual(asks[0].labels,names);
    assert.doesNotMatch(JSON.stringify(asks),/PRIVATE_FIXTURE_FIELD|demo@|https?:/);
    for(const bad of [0,names.length+1,1.5,'1','1\n2'])assert.equal(asks[0].reply(bad),false);
    assert.equal(asks[0].reply(names.length),true);
    assert.equal(asks[0].reply(1),false);
    assert.deepEqual(child.writes,[names.length+'\n']);
    child.emit('close',0);assert.equal(await result,true);
  }
});
test('일반 숫자 입력, 다른 질문, 변형된 요금제나 깨진 목록에는 대신 답하지 않는다',async t=>{
  for(const screen of ['Enter plan number (1-1, or q to cancel): ',plans().replace('plan for','region for'),
    plans().replace('1-1','1-2'), plans().replace('1. ','2. '),plans([starter+' Plus']),plans(['https://example.invalid/?state=PRIVATE_FIXTURE_FIELD']),
    plans().replace('  1.','  2. Google AI Pro\n  1.'),plans().replace('1. ','1. private@example.org\n  1. ')]){
    const {child,asks,result}=begin(t);
    child.stdout.write(header+screen);await tick();
    assert.deepEqual(child.writes,[]);
    assert.doesNotMatch(JSON.stringify(asks),/@|https?:|PRIVATE_FIXTURE_FIELD/);
    child.emit('close',1);assert.equal(await result,false);
  }
});
test('취소하거나 로그인이 끝난 뒤에는 예전 단추로 번호를 보낼 수 없다',async t=>{
  for(const abort of [true,false]){
    const {child,ctl,asks,result}=begin(t);
    child.stderr.write(plans(['Other']));await tick();
    assert.equal(asks.length,1);
    if(abort)ctl.abort();else child.emit('close',1);
    assert.equal(await result,false);
    assert.equal(asks[0].reply(1),false);
    child.stdout.write(plans());await tick();assert.deepEqual(child.writes,[]);
  }
});
test('구글 계정 확인 요구에는 정해진 분류만 남기고 주소와 오류 원문은 버린다',async t=>{
  const {child,issues,result}=begin(t);
  child.stdout.write(header);
  child.stderr.write('Your current account is not eligi');
  child.stderr.write('ble for Antigravity. Verify your account to continue.\nhttps://example.invalid/PRIVATE_FIXTURE_FIELD\n');
  child.emit('close',1);assert.equal(await result,false);
  assert.deepEqual(issues,['googleVerify']);
});
test('로그인 상태 조회는 입력을 보내지 않으며 표준 오류로 온 로그인 결과도 읽는다',async()=>{
  const status=officialStatus('antigravity',{env});
  const child=calls.at(-1);
  assert.deepEqual(child.args,['login','--status']);assert.equal(child.options.windowsHide,true);
  child.stderr.write('Signed in as demo@example.org (Google OAuth).');
  child.emit('close',0);
  assert.deepEqual(await status,{state:'ok',email:'demo@example.org'});assert.deepEqual(child.writes,[]);
});

test('두 출력 통로의 로그인 안내가 중간에 섞여도 요금제 이름이나 번호가 바뀌지 않는다',async t=>{
  for(const names of [[starter],[starter,'Google AI Pro']]){
    const {child,asks,result}=begin(t);
    const listing=plans(names), cut=listing.indexOf('Starter')+2;
    child.stdout.write(listing.slice(0,cut));
    child.stderr.write('Waiting for sign-in to complete...');
    child.stdout.write(listing.slice(cut));await tick();
    if(names.length===1)assert.deepEqual(child.writes,['1\n']);
    else{
      assert.deepEqual(child.writes,[]);assert.deepEqual(asks[0]?.labels,names);
      assert.equal(asks[0].reply(2),true);assert.deepEqual(child.writes,['2\n']);
    }
    child.emit('close',0);assert.equal(await result,true);
  }
});
test('계정 주소 없이 요금제를 나열하는 경우에도 모르는 상품은 직접 고른다',async t=>{
  const {child,asks,result}=begin(t);
  child.stderr.write(plans(['New Plan']).replace(' for demo@example.org',''));
  await tick();assert.deepEqual(child.writes,[]);assert.deepEqual(asks[0]?.labels,['New Plan']);
  assert.equal(asks[0].reply(1),true);child.emit('close',0);assert.equal(await result,true);
});
