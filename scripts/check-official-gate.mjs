// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 계정 선택은 서비스별로 한 번 한다. 실제 로그인이나 사용자 대화를 건드리지 않는다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {setImmediate as nextTurn} from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OfficialGate, identifyFailure } from '../daemon/official-gate.mjs';
import { parseIdentity, subscriptionEnv, codexUsage } from '../daemon/official-cli.mjs';
import { gateMode } from '../daemon/official-mode.mjs';
import { toolReady } from '../daemon/official-tool.mjs';

const user = (who, usage) => ({ state: 'ok', email: who + '@example.org', usage });
function fake(t, { locked = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-manual-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  const accounts = { claude: user('alice'), codex: user('alex'), antigravity: user('anna') };
  const calls = [];
  let done;
  const deps = { dir, locked, probe: async (a) => { calls.push(a); return accounts[a]; },
    login: (agent, signal) => new Promise(resolve => { done = resolve; signal.addEventListener('abort', () => resolve(false)); }) };
  const gate = new OfficialGate(deps);
  return { gate, deps, accounts, calls, finish: (ok = true) => done(ok) };
}
test('설치 기록이 공식 로그인 방식이면 설정 파일이 없어도 자동 전환을 다시 켜지 않는다', t=>{
  const {deps:{dir}}=fake(t);
  const receipt=path.join(dir,'package-receipt.json');
  const marker=path.join(dir,'iris-gate-mode.json');
  assert.equal(gateMode(dir),'official');
  fs.writeFileSync(receipt,'{');
  assert.throws(()=>gateMode(dir),/설치 기록/);
  fs.writeFileSync(receipt,JSON.stringify({env:{gateMode:'official'}}));
  assert.equal(gateMode(dir),'official');
  fs.writeFileSync(marker,'{"version":1,"mode":"legacy"}');
  assert.throws(()=>gateMode(dir),/연결 설정/);
  fs.writeFileSync(marker,'bad');
  assert.throws(()=>gateMode(dir),/연결 설정/);
});
test('보조 도구도 선택과 로그인이 다르거나 제한된 계정이면 멈춘다. 이메일은 출력에 없다', async t=>{
  const {gate,deps,accounts}=fake(t);
  const {dir,probe}=deps;
  fs.writeFileSync(path.join(dir,'iris-gate-mode.json'),'{"version":1,"mode":"official"}');
  assert.equal((await toolReady({dir,probe})).ok,false);
  await gate.refresh('codex');
  assert.deepEqual(await toolReady({dir,probe}),{ok:true,reason:'ok'});
  accounts.codex=user('another');
  assert.deepEqual(await toolReady({dir,probe}),{ok:false,reason:'login-required'});
  gate.report('codex',gate.ticket('codex'),'limit');
  assert.deepEqual(await toolReady({dir,probe}),{ok:false,reason:'limit'});
});
test('한 번 선택한 계정을 같은 서비스의 기존 대화 두 개와 새 대화에 적용한다', async t => {
  const { gate, accounts, finish, deps } = fake(t);
  await gate.refresh();
  const a = gate.ticket('claude'), x = gate.ticket('codex');
  const first = gate.view().claude.selected;
  const running = gate.connect('claude');
  assert.throws(() => gate.ticket('claude'));
  assert.equal(gate.ticket('codex'), x);
  accounts.claude = user('bob', { d7: 23 });
  finish(); await running;
  const b = gate.ticket('claude');
  assert.notEqual(a,b);
  assert.notEqual(gate.view().claude.selected, first);
  for (const conversation of ['old1','old2','new']) {
    await gate.verify('claude'); assert.equal(gate.ticket('claude'), b, conversation);
  }
  assert.equal(gate.ticket('codex'), x);
  assert.equal(gate.view().claude.accounts.length, 2);
  const fresh = new OfficialGate(deps);
  assert.throws(() => fresh.ticket('claude'));
  await fresh.refresh(); assert.equal(fresh.ticket('claude'), b);
  // 기본 로그인은 새 계정과 분리되어 있다. 예전 창의 전환 요청도 로그인 명령을 다시 띄우지 않는다.
  gate.probe=async (agent,opts)=>opts.profile?accounts[agent]:user('alice');
  gate.login=async()=>assert.fail('저장된 계정 전환에는 로그인하지 않는다');
  await gate.connect('claude', first);
  assert.equal(gate.view().claude.selected, first);
  assert.notEqual(gate.ticket('claude'), a);
});
test('공식 계정이 고른 계정과 다르거나 로그인이 풀리면 멈추고 잔량을 숨긴다', async t => {
  const { gate, accounts, finish } = fake(t);
  await gate.refresh();
  const a = gate.view().claude.selected;
  accounts.claude = user('bob', { d7: 95 });
  await assert.rejects(gate.verify('claude'));
  assert.equal(gate.view().claude.selected, a);
  assert.equal(gate.view().claude.state, 'mismatch');
  assert.equal(gate.view().claude.usage, null);
  const retry = gate.connect('claude', a);
  finish(); await retry;
  assert.throws(() => gate.ticket('claude'));
  accounts.claude = { state: 'signedOut' };
  await gate.refresh('claude');
  assert.equal(gate.view().claude.state, 'signedOut');
  assert.throws(() => gate.ticket('claude'));
});
test('선택을 취소하면 이전 로그인부터 확인한다. 중복 클릭과 임의 값은 거부한다', async t => {
  const { gate, accounts } = fake(t); await gate.refresh();
  const ticket = gate.ticket('codex');
  const pending = gate.connect('codex');
  assert.throws(() => gate.connect('codex')); assert.throws(() => gate.forget('codex', 'xxx'));
  gate.cancel('codex'); await pending;
  assert.equal(gate.ticket('codex'), ticket);
  const second = gate.connect('codex'); accounts.codex = user('bo');
  gate.cancel('codex'); await second;
  assert.throws(() => gate.ticket('codex'));
  assert.throws(() => gate.connect('__proto__'));
  assert.throws(() => gate.connect('codex','made-up'));
});
test('마지막 계정을 목록에서 빼도 공식 프로그램에서 로그아웃하거나 다시 선택하지 않는다', async t => {
  const { gate, accounts, deps } = fake(t);
  await gate.refresh(); const id = gate.view().claude.selected;
  gate.forget('claude', id); await gate.refresh();
  assert.equal(gate.view().claude.accounts.length, 0); assert.equal(accounts.claude.email,'alice@example.org');
  assert.equal(gate.view().claude.actual,null,'삭제한 주소를 바로 다시 제안하지 않는다');
  const reopened = new OfficialGate(deps); await reopened.refresh(); assert.throws(() => reopened.ticket('claude'));
  assert.equal(reopened.view().claude.accounts.length,0);
  assert.equal(reopened.view().claude.actual,null);
});
test('늦게 온 이전 계정의 응답은 새 선택을 덮지 않는다', async t => {
  const { deps, accounts, finish } = fake(t);
  let resolve;
  let late = false;
  const gate = new OfficialGate({ ...deps, probe: id => late ? new Promise(r => {resolve=r;}) : Promise.resolve(accounts[id]) });
  await gate.refresh(); late=true;
  const old=gate.refresh('codex'); late=false;
  const change=gate.connect('codex'); accounts.codex=user('beth',{d7:13}); finish(); await change;
  resolve(user('alex',{d7:98})); await old;
  assert.equal(gate.view().codex.usage.d7,13);
});

test('코덱스는 시작 직후와 주기마다 선택된 계정의 사용량만 읽고 로그인 확인과 구분한다', async t=>{
  const {deps}=fake(t);
  const calls=[];
  const gate=new OfficialGate({...deps,probe:async(agent,opts)=>{
    calls.push({agent,...opts});
    return user('one',opts.usage?{h5:0.75,d7:65}:null);
  }});
  await gate.pollCodexUsage();
  assert.equal(calls.length,0);
  await gate.refresh('codex');
  await gate.pollCodexUsage();
  const first=gate.view().codex;
  assert.equal(calls.length,2);
  assert.equal(calls[1].agent,'codex');
  assert.equal(calls[1].expectedEmail,'one@example.org');
  assert.equal(first.usage.d7,65);
  assert.ok(first.usageAt && first.usageAt<=Date.now());
  await gate.verify('codex');
  assert.equal(gate.view().codex.usageAt,first.usageAt);
  await gate.pollCodexUsage({now:first.usageAt+14500,eager:true});
  assert.equal(calls.length,3);
  await gate.pollCodexUsage({now:first.usageAt+15500,eager:true});
  assert.equal(calls.length,4);
  const when=gate.view().codex.usageAt;
  await gate.pollCodexUsage({now:when+29000});
  assert.equal(calls.length,4);
  await gate.pollCodexUsage({now:when+30000});
  assert.equal(calls.length,5);
  assert.equal(gate.view().codex.selected,first.selected);
  gate.forget('codex',first.selected);
  await gate.pollCodexUsage({now:when+60000});
  assert.equal(calls.length,5);
});

test('느린 코덱스 사용량 확인은 메시지 전송을 막지 않고, 뒤늦은 응답은 새 계정에 표시하지 않는다',async t=>{
  const {deps,finish}=fake(t);
  let name='one',resolve,reads=0;
  const gate=new OfficialGate({...deps,probe:async(_agent,{usage})=>{
    if(!usage)return user(name);
    reads++;
    if(name==='one')return new Promise(r=>{resolve=r;});
    return user(name,{d7:91});
  }});
  await gate.refresh('codex');
  const old=gate.pollCodexUsage();
  const again=gate.pollCodexUsage({eager:true});
  assert.equal(reads,1);
  const revision=gate.ticket('codex');
  assert.equal(await gate.verify('codex'),revision);
  const login=gate.connect('codex');
  name='two';finish();await login;
  resolve(user('one',{d7:0}));
  await Promise.all([old,again]);
  const current=gate.view().codex;
  assert.equal(current.state,'ok');
  assert.equal(current.usage.d7,91);
  assert.equal(current.actual,'two@example.org');
});

test('코덱스 자동 조회와 새로고침이 겹치면 한 번만 확인하고, 바뀐 로그인은 조회 결과에 섞지 않는다',async t=>{
  const {deps}=fake(t);
  const pending=[];
  const gate=new OfficialGate({...deps,probe:async(_agent,opts)=>{
    if (!opts.usage)return user('one');
    return new Promise(resolve=>pending.push({resolve,expected:opts.expectedEmail}));
  }});
  await gate.refresh('codex');
  const request=gate.pollCodexUsage();
  const manual=gate.refresh('codex',{usage:true});
  assert.equal(pending.length,1);
  assert.equal(pending[0].expected,'one@example.org');
  pending[0].resolve(user('one',{h5:63,d7:5}));
  await Promise.all([manual,request]);
  const original=gate.view().codex;
  assert.equal(original.usage.h5,63);
  const again=gate.pollCodexUsage({now:original.usageAt+30000});
  assert.equal(pending.length,2);
  pending[1].resolve(user('different',{h5:0,d7:90}));
  await again;
  const current=gate.view().codex;
  assert.equal(current.selected,original.selected);
  assert.equal(current.state,'mismatch');
  assert.equal(current.usage,null);
  assert.equal(current.usageAt,null);
  assert.throws(()=>gate.ticket('codex'));
});

test('코덱스 자동 확인은 이전 로그인 경고를 지우지 않으며 실패하면 빈칸과 재시도 간격을 둔다',async t=>{
  const {deps,finish}=fake(t);
  let reads=0,usage={d7:34};
  const gate=new OfficialGate({...deps,probe:async(_agent,opts)=>{
    if(opts.usage)reads++;
    return user('me',opts.usage?usage:undefined);
  }});
  await gate.refresh('codex');
  const login=gate.connect('codex');finish(false);await login;
  await gate.pollCodexUsage();
  const before=gate.view().codex;
  assert.equal(before.problem,'failed');
  assert.equal(before.usage.d7,34);
  usage=null;
  await gate.pollCodexUsage({now:before.usageAt+30000});
  assert.equal(gate.view().codex.usage,null);
  assert.equal(gate.view().codex.usageUnavailable,true);
  assert.equal(gate.view().codex.usageAt,null);
  assert.equal(reads,2);
  await gate.pollCodexUsage({now:before.usageAt+45000,eager:true});
  assert.equal(reads,2);
  usage={h5:0,d7:32};
  await gate.refresh('codex',{usage:true});
  assert.equal(gate.view().codex.state,'limit');
  assert.equal(gate.view().codex.problem,null);
  usage={h5:100,d7:35};
  await gate.pollCodexUsage({now:Date.now()+360000});
  assert.equal(gate.view().codex.state,'limit','자동 확인은 잠금을 해제하지 않는다');
  assert.equal(gate.view().codex.usage.h5,100);
});

test('코덱스는 다른 모델의 한도와 회복 시각이 지난 0을 계정 전체의 소진으로 처리하지 않는다',async t=>{
  const {gate,accounts}=fake(t);
  const other={limitId:'codex_other',primary:{windowDurationMins:300,usedPercent:100}};
  assert.equal(codexUsage({rateLimits:other}).h5,null);
  assert.equal(codexUsage({rateLimitsByLimitId:{codex_other:other},rateLimits:other}).h5,null);
  assert.equal(codexUsage({rateLimitsByLimitId:{codex_other:other},rateLimits:{primary:other.primary}}).h5,null);
  assert.equal(codexUsage({rateLimitsByLimitId:{},rateLimits:{primary:other.primary}}).h5,0);
  assert.equal(codexUsage({rateLimitsByLimitId:{codex:{primary:{...other.primary,usedPercent:9}}},rateLimits:other}).h5,91);
  accounts.codex=user('alex',{h5:0,reset5:Date.now()-5000,d7:72});
  await gate.refresh('codex',{usage:true});
  assert.equal(gate.view().codex.state,'ok');
  assert.equal(gate.view().codex.usage.h5,null);
  assert.equal(gate.view().codex.usage.d7,72);
});
test('자동 전환이 꺼져 있으면 코덱스의 공식 잔량이 0일 때 보내기 전 멈추고 다른 계정으로 바꾸지 않는다',async t=>{
  const {gate,deps,accounts,finish}=fake(t);
  accounts.codex=user('alex',{h5:0,d7:80});
  await gate.refresh('codex',{usage:true});
  const id=gate.view().codex.selected;
  assert.equal(gate.view().codex.state,'limit');
  assert.throws(()=>gate.retry('codex'),e=>e.gateReason==='limit');
  const reopened=new OfficialGate(deps);
  accounts.codex=user('alex');
  await assert.rejects(reopened.verify('codex'),e=>e.gateReason==='limit');
  assert.equal(reopened.view().codex.selected,id);
  const moving=reopened.connect('codex');
  accounts.codex=user('beth',{h5:15,d7:0.4});finish();await moving;
  assert.notEqual(reopened.view().codex.selected,id);
  assert.ok(reopened.ticket('codex'));
  assert.ok(reopened.view().codex.usage.d7>0);
  accounts.codex=user('beth',{h5:45,d7:0});
  await reopened.refresh('codex',{usage:true});
  await assert.rejects(reopened.verify('codex'),e=>e.gateReason==='limit');
  accounts.codex=user('beth',{h5:45,d7:90});
  await reopened.refresh('codex',{usage:true});
  assert.throws(()=>reopened.ticket('codex'));
  reopened.retry('codex');
  assert.ok(reopened.ticket('codex'));
});
test('코덱스는 소진된 시간대의 남은 양을 확인해야만 한도 잠금을 푼다',async t=>{
  const {gate,deps,accounts}=fake(t);
  accounts.codex=user('alex',{h5:0,d7:70});
  await gate.refresh('codex',{usage:true});
  const id=gate.view().codex.selected;
  for(const u of [null,{},{d7:70},{h5:65,reset5:Date.now()-1}]){
    const again=new OfficialGate(deps);
    accounts.codex=user('alex',u);
    await again.refresh('codex',{usage:true});
    assert.throws(()=>again.retry('codex'),e=>e.gateReason==='usageUnknown');
    assert.equal(again.view().codex.state,'limit');
    assert.equal(again.view().codex.selected,id);
  }
  const next=new OfficialGate(deps);
  accounts.codex=user('alex',{h5:23,d7:72});
  await next.refresh('codex',{usage:true});
  assert.throws(()=>next.ticket('codex'));
  next.retry('codex');
  assert.ok(next.ticket('codex'));
});
test('두 한도가 모두 소진되면 어느 한 쪽만 확인해서는 해제하지 않는다',async t=>{
  const {gate,accounts}=fake(t);
  accounts.codex=user('alex',{h5:0,d7:0});
  await gate.refresh('codex',{usage:true});
  accounts.codex=user('alex',{h5:99});
  await gate.refresh('codex',{usage:true});
  assert.throws(()=>gate.retry('codex'),e=>e.gateReason==='usageUnknown');
  accounts.codex=user('alex',{h5:65,d7:100});
  await gate.refresh('codex',{usage:true});
  gate.retry('codex');
  assert.equal(gate.view().codex.state,'ok');
});
test('한도를 다시 확인하는 도중 계정이 바뀌면 다른 계정의 잠금을 풀지 않는다',async t=>{
  const {gate,accounts,finish}=fake(t);
  await gate.refresh('codex');
  const old=gate.ticket('codex');
  gate.report('codex',old,'limit');
  const job=gate.connect('codex');
  accounts.codex=user('other',{h5:10,d7:50});
  finish();await job;
  gate.report('codex',gate.ticket('codex'),'limit');
  assert.throws(()=>gate.retry('codex',old),e=>e.gateReason==='changed');
  assert.equal(gate.view().codex.state,'limit');
});
test('자동 전환이 꺼져 있으면 한도가 차도 다른 계정으로 바꾸지 않고, 로그인 만료와 긴 대화를 구분한다',async t=>{
  const {gate}=fake(t); await gate.refresh();
  const id=gate.view().claude.selected, ticket=gate.ticket('claude');
  assert.equal(identifyFailure('You’ve hit your usage limit · resets 8pm'),'limit');
  assert.equal(identifyFailure('Your session has expired. Please log in again.'),'auth');
  assert.equal(identifyFailure('context window exceeded'),'context');
  assert.equal(identifyFailure('429건의 자료를 찾았습니다.'),null);
  gate.report('claude',ticket,'limit'); await gate.refresh();
  assert.equal(gate.view().claude.selected,id);
  assert.throws(()=>gate.ticket('claude'));
  gate.retry('claude'); assert.equal(gate.ticket('claude'),ticket);
});
test('잠긴 안티그래비티에는 조회와 연결 모두 하지 않는다',async t=>{
  const {gate,calls}=fake(t,{locked:true});await gate.refresh();
  assert.deepEqual(calls.sort(),['claude','codex']);assert.throws(()=>gate.connect('antigravity'));
  assert.equal(gate.view().antigravity.state,'locked');
});
test('공식 로그인 상태에서만 계정을 확인하고, 별도 요금이 발생하는 로그인은 거부한다',()=>{
  const email = 'abc@example.org';
  assert.equal(parseIdentity('claude',{loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',email}).email,email);
  assert.equal(parseIdentity('claude',{loggedIn:true,authMethod:'api_key',email}).state,'unsupported');
  assert.equal(parseIdentity('codex',{account:{type:'chatgpt',email,planType:'plus'}}).email,email);
  assert.equal(parseIdentity('codex',{account:{type:'apiKey'}}).state,'unsupported');
  assert.equal(parseIdentity('antigravity','Signed in as abc@example.org (Google OAuth).').email,email);
  assert.notEqual(parseIdentity('antigravity','Signed in using API key.').state,'ok');
  assert.equal(codexUsage({rateLimits:{primary:{usedPercent:100,windowDurationMins:300},secondary:{usedPercent:35,windowDurationMins:10080}}}).d7,65);
  assert.equal(codexUsage({rateLimits:{primary:{usedPercent:22,windowDurationMins:300}}}).d7,null);
});
test('구독제는 공식 계정의 확인된 항목만 읽고, 알 수 없는 값이나 로그인 정보는 표시하지 않는다',()=>{
  const email='sample@example.org';
  const claude=fields=>parseIdentity('claude',{loggedIn:true,authMethod:'claude.ai',email,...fields});
  const codex=planType=>parseIdentity('codex',{account:{type:'chatgpt',email,planType}});
  assert.equal(claude({subscriptionType:'max',planTier:'max_20x'}).plan,'Claude Max 20x');
  assert.equal(claude({subscriptionType:'max',planTier:'max_5x'}).plan,'Claude Max 5x');
  assert.equal(claude({subscriptionType:'pro'}).plan,'Claude Pro');
  assert.equal(claude({subscriptionType:'team'}).plan,'Claude Team');
  assert.equal(claude({subscriptionType:'max',planTier:'unknown'}).plan,'Claude Max');
  assert.equal(claude({subscriptionType:'pro',planTier:'max_20x'}).plan,'Claude Pro');
  assert.equal(codex('pro').plan,'ChatGPT Pro');
  assert.equal(codex('business').plan,'ChatGPT Business');
  assert.equal(codex('plus').plan,'ChatGPT Plus');
  assert.equal(codex('free').plan,'ChatGPT Free');
  for(const x of ['__proto__','PRIVATE_FIXTURE_FIELD',null,'unknown',{},'constructor']){
    assert.ok(!codex(x).plan);
    assert.ok(!claude({subscriptionType:x}).plan);
  }
  assert.ok(!claude({subscriptionType:'pro',authMethod:'api_key'}).plan);
  assert.equal(parseIdentity('antigravity','Signed in as '+email+' (Google OAuth).').plan,undefined);
});
test('공식 프로그램에 과금 열쇠와 기존 중계기 주소를 넘기지 않는다',()=>{
  const e={ PATH:'bin',CODEX_HOME:'home',CLAUDE_CONFIG_DIR:'cc',ANTHROPIC_API_KEY:'sample',Claude_Code_OAuth_Token:'sample',
    OPENAI_API_KEY:'sample',CODEX_API_KEY:'sample',CLOUD_CODE_URL:'sample',ANTHROPIC_BASE_URL:'sample',GEMINI_API_KEY:'sample' };
  const clean=subscriptionEnv(e); const {PATH,...rest}=clean;
  assert.equal(PATH.split(path.delimiter).at(-1),'bin');
  assert.deepEqual(rest,{CODEX_HOME:'home',CLAUDE_CONFIG_DIR:'cc'});
  assert.equal(e.ANTHROPIC_BASE_URL,'sample');
});
test('로그인 완료 뒤 상태를 확인하는 동안 취소해도 선택을 바꾸지 않는다',async t=>{
  const {gate,finish}=fake(t);await gate.refresh();
  const prior=gate.view().codex.selected;
  const ticket=gate.ticket('codex');
  let done;
  gate.probe=()=>new Promise(r=>{done=r;});
  const operation=gate.connect('codex');finish();
  await Promise.resolve();
  gate.cancel('codex');done(user('other'));await operation;
  assert.equal(gate.view().codex.selected,prior);
  assert.equal(gate.view().codex.problem,'cancelled');
  assert.equal(gate.ticket('codex'),ticket);
  assert.equal(gate.view().codex.actual,'alex@example.org');
});
test('구글 로그인이 늦게 저장되거나 종료 결과가 실패여도 확인된 새 주소만 등록한다',async t=>{
  for(const reported of [false,true]){
    const {deps}=fake(t);
    let reads=0;
    const a='antigravity';
    const gate=new OfficialGate({...deps,login:async()=>reported,
      probe:async(agent,opts)=>++reads<4?user('old',{d7:84}):user('new',{d7:17})});
    await gate.refresh(a,{usage:true});
    const {selected}=gate.view()[a], ticket=gate.ticket(a);
    const work=gate.link(a);
    assert.equal(gate.view()[a].adding,true);
    assert.equal(gate.view()[a].accounts[0].quota.usage?.d7,84);
    assert.equal(gate.view()[a].accounts[0].quota.cached,true);
    assert.throws(()=>gate.ticket(a),e=>e.gateReason==='pending');
    await work;
    const view=gate.view()[a];
    assert.equal(view.selected,selected);
    assert.equal(view.pending,false);
    assert.ok(!view.adding);
    assert.equal(view.problem,null);
    assert.equal(view.state,'mismatch');
    assert.equal(gate.slot(a).data.revision,ticket);
    assert.deepEqual(view.accounts.map(row=>row.email),['old@example.org','new@example.org']);
    assert.equal(view.accounts[0].quota.usage?.d7,84);
    assert.equal(view.accounts[1].quota.usage.d7,17);
    assert.equal(view.usage,null);
    assert.throws(()=>gate.ticket(a),e=>e.gateReason==='mismatch');
    assert.equal(new OfficialGate(deps).view()[a].accounts.length,2);
  }
});

test('구글 추가 직전의 주소를 새로 확인하고 진행 중인 옛 잔량 조회를 취소한다',async t=>{
  const {deps}=fake(t);
  const a='antigravity',events=[];
  let current='old',release;
  const gate=new OfficialGate({...deps,probe:async(agent,opts)=>{
    if(opts.usage && current==='old')return new Promise(resolve=>{
      release=()=>resolve(user('old',{d7:71}));
      opts.signal?.addEventListener('abort',()=>{events.push('stop');release();});
    });
    events.push(current);
    return user(current,{d7:27});
  },login:async()=>{events.push('login');current='new';return true;}});
  await gate.refresh(a);
  const poll=gate.pollUsage(a);
  current='outside';
  const start=gate.link(a);
  try{
    await start;
    assert.deepEqual(events.slice(0,4),['old','stop','outside','outside']);
    assert.ok(!events.includes('login'));
    assert.deepEqual(gate.view()[a].accounts.map(r=>r.email),['old@example.org','outside@example.org']);
  }finally{release();await poll;}
});

test('구글 계정 추가를 취소하면 나중에 다른 주소가 확인돼도 등록하지 않는다',async t=>{
  const {gate,accounts}=fake(t);
  const a='antigravity';
  await gate.refresh(a);
  const selected=gate.view()[a].selected;
  const work=gate.link(a);
  accounts[a]=user('other');
  gate.cancel(a);
  await work;
  const view=gate.view()[a];
  assert.equal(view.selected,selected);
  assert.equal(view.accounts.length,1);
  assert.equal(view.state,'mismatch');
  assert.equal(view.problem,'cancelled');
});

test('이미 로그인한 구글 계정은 주소를 다시 확인한 뒤 목록에 추가하고 이전 선택을 유지한다',async t=>{
  const {gate,accounts}=fake(t);
  const agent='antigravity';
  await gate.refresh(agent);
  const previous=gate.view()[agent].selected;
  accounts[agent]=user('changed',{d7:44});
  gate.login=async()=>assert.fail('로그인 불필요');
  await gate.link(agent);
  const s=gate.view()[agent];
  assert.equal(s.linkProblem,'added');
  assert.equal(s.selected,previous);
  assert.equal(s.actual,'changed@example.org');
  assert.equal(s.accounts.length,2);
  assert.equal(s.accounts[1].quota.usage.d7,44);
  assert.throws(()=>gate.ticket(agent));
});
test('확인된 구글 계정으로 전환할 때는 사용량 응답을 기다리거나 다시 로그인하지 않는다',async t=>{
  const {gate,accounts}=fake(t);
  const agent='antigravity';
  await gate.refresh(agent);
  const previous=gate.view()[agent].selected;
  accounts[agent]=user('other',{d7:22});
  await gate.link(agent);
  const target=gate.view()[agent].accounts[1];
  let release;
  gate.probe=async(a,opts)=>opts.usage?new Promise(r=>release=r):accounts[agent];
  await gate.switchAccount(agent,target.id,{from:previous,expected:target.email});
  assert.equal(gate.view()[agent].selected,target.id);
  assert.equal(gate.view()[agent].state,'ok');
  release(accounts[agent]);
  await gate.pollUsage(agent);
  assert.equal(gate.view()[agent].usage.d7,22);
});

test('목록에 먼저 적어 둔 구글 계정으로 공식 앱에서 로그인했다면 추가나 전환을 눌러도 인증을 반복하지 않는다',async t=>{
  for(const add of [false,true]){
    const {gate,accounts}=fake(t),agent='antigravity';
    await gate.refresh(agent);
    const old=gate.view()[agent].selected;
    const next=gate.register(agent,'other@example.org');
    accounts[agent]=user('other',{d7:30});
    let logins=0;
    gate.login=async()=>{logins++;return false;};
    if(add)await gate.link(agent);
    else await gate.connect(agent,next);
    assert.equal(logins,0);
    const view=gate.view()[agent];
    assert.equal(view.actual,'other@example.org');
    assert.equal(view.accounts.length,2);
    assert.equal(view.selected,add?old:next);
    assert.equal(view.state,add?'mismatch':'ok');
    if(add)assert.equal(view.linkProblem,'existing');
  }
});

test('구글 로그인 화면에서 기존 계정으로 돌아오면 기존 선택과 로그인, 한도는 그대로다',async t=>{
  const {gate,finish}=fake(t);
  const agent='antigravity';
  await gate.refresh(agent);
  const first=gate.view()[agent].selected;
  const other=gate.register(agent,'other@example.org');
  const work=gate.connect(agent,other);
  await nextTurn();finish();await work;
  const view=gate.view()[agent];
  assert.equal(view.state,'ok');
  assert.equal(view.selected,first);
  assert.equal(view.problem,'mismatch');
  assert.equal(typeof gate.retryGoogle,'undefined');
  assert.ok(gate.ticket(agent));
});

test('안티그래비티에 로그인한 계정을 추가하되 직접 선택하기 전에는 그 계정으로 대화를 보내지 않는다',async t=>{
  const {gate,deps,accounts,finish}=fake(t);
  const agent='antigravity';
  await gate.refresh();
  const selected=gate.view()[agent].selected,previous=gate.ticket(agent);
  const codex=gate.ticket('codex');
  const job=gate.link(agent);
  assert.equal(gate.view()[agent].pending,true);
  assert.equal(gate.view()[agent].adding,true);
  assert.throws(()=>gate.link(agent),e=>e.gateReason==='pending');
  assert.throws(()=>gate.ticket(agent),e=>e.gateReason==='pending');
  assert.equal(gate.ticket('codex'),codex);
  await nextTurn();
  accounts[agent]=user('other',{d7:22});
  finish();await job;
  const after=gate.view()[agent];
  assert.equal(after.selected,selected);
  assert.equal(after.state,'mismatch');
  assert.equal(after.problem,null);
  assert.equal(after.linkProblem,'added');
  assert.equal(after.actual,'other@example.org');
  assert.equal(after.accounts.length,2);
  assert.equal(after.accounts[1].email,after.actual);
  assert.equal(after.accounts[1].quota.usage.d7,22);
  assert.equal(after.usage,null);
  assert.equal(gate.slot(agent).data.revision,previous);
  await assert.rejects(gate.verify(agent),e=>e.gateReason==='mismatch');
  const again=gate.link(agent);await nextTurn();finish();await again;
  assert.equal(gate.view()[agent].accounts.length,2);
  const restored=new OfficialGate(deps);
  await restored.refresh(agent);
  assert.equal(restored.view()[agent].selected,selected);
  assert.equal(restored.view()[agent].accounts.length,2);
  assert.throws(()=>restored.ticket(agent),e=>e.gateReason==='mismatch');
  await restored.connect(agent,null,{adopt:true,expected:after.actual});
  assert.equal(restored.view()[agent].selected,after.accounts[1].id);
  assert.notEqual(restored.ticket(agent),previous);
});

test('안티그래비티에서 로그인 취소, 실패, 같은 주소와 진행 중인 작업은 기존 계정과 한도 잠금을 유지한다',async t=>{
  const {gate,finish}=fake(t);
  const agent='antigravity';
  await gate.refresh(agent);
  const before=gate.view()[agent].selected,revision=gate.ticket(agent);
  gate.report(agent,revision,'limit');
  const unchanged=()=>{
    const s=gate.view()[agent];
    assert.equal(s.selected,before);
    assert.equal(s.accounts.length,1);
    assert.equal(s.state,'limit');
    assert.equal(gate.slot(agent).data.revision,revision);
    assert.throws(()=>gate.ticket(agent),e=>e.gateReason==='limit');
  };
  let job=gate.link(agent);
  gate.cancel(agent);await job;unchanged();
  assert.equal(gate.view()[agent].problem,'cancelled');
  job=gate.link(agent);await nextTurn();finish(false);await job;unchanged();
  assert.equal(gate.view()[agent].problem,null);
  // 로그인 명령이 실패로 끝났으면 "기존 계정으로 연결됐다"가 아니라 "로그인이 끝나지 않았다"(2026-12-14 — 구글이 계정 확인을 요구하며 거절한 경우)
  assert.equal(gate.view()[agent].linkProblem,'stopped');
  job=gate.link(agent);await nextTurn();finish();await job;unchanged();
  assert.equal(gate.view()[agent].linkProblem,'unchanged');
  assert.throws(()=>gate.link(agent,before),e=>e.gateReason==='profile');
  gate.busy=()=>true;
  assert.throws(()=>gate.link(agent),e=>e.gateReason==='busy');
  unchanged();
});

test('로그인 시도가 실패해도 선택은 그대로 두고 직접 다시 확인한 서비스에서만 이전 안내를 지운다',async t=>{
  const {gate,finish,accounts}=fake(t);
  await gate.refresh();
  const before=gate.view();
  for(const agent of ['antigravity','codex','claude']){
    const job=gate.connect(agent);
    finish(false);await job;
    assert.equal(gate.view()[agent].state,'ok');
    assert.equal(gate.view()[agent].problem,'failed');
    await gate.verify(agent);
    assert.equal(gate.view()[agent].problem,'failed','대화를 보낼 때의 확인으로는 방금 발생한 실패가 사라지면 안 된다');
  }
  await gate.refresh('antigravity',{usage:true});
  assert.equal(gate.view().antigravity.problem,null);
  assert.equal(gate.view().codex.problem,'failed');
  accounts.claude=user('bob');
  await gate.refresh(undefined,{usage:true});
  assert.equal(gate.view().codex.problem,null);
  assert.equal(gate.view().claude.state,'mismatch');
  assert.equal(gate.view().claude.problem,'failed');
  for(const agent of ['antigravity','codex','claude']){
    assert.equal(gate.view()[agent].selected,before[agent].selected);
    assert.deepEqual(gate.view()[agent].accounts,before[agent].accounts);
  }
});

test('계정 전환을 취소한 뒤 확인이 성공하면 취소 안내만 지우고 한도와 계정을 유지한다',async t=>{
  const {gate}=fake(t);await gate.refresh();
  const prior=gate.view().codex.selected;
  gate.report('codex',gate.ticket('codex'),'limit');
  const job=gate.connect('codex');
  gate.cancel('codex');await job;
  assert.equal(gate.view().codex.problem,'cancelled');
  await gate.refresh('codex',{usage:true});
  const current=gate.view().codex;
  assert.equal(current.problem,null);
  assert.equal(current.selected,prior);
  assert.equal(current.state,'limit');
  assert.throws(()=>gate.ticket('codex'));
});

test('공식 로그인 계정이 확인창의 주소와 다르면 적용하지 않는다',async t=>{
  const {gate,accounts}=fake(t);await gate.refresh();
  const prior=gate.view().codex.selected;
  accounts.codex=user('second');await gate.refresh();
  assert.throws(()=>gate.connect('codex',null,{adopt:true,expected:'other@example.org'}));
  accounts.codex=user('third');
  await gate.connect('codex',null,{adopt:true,expected:'second@example.org'});
  assert.equal(gate.view().codex.selected,prior);
  assert.throws(()=>gate.ticket('codex'));
});
test('로그인이 만료되면 저장된 이름이 같아도 공식 로그인까지 기다린다',async t=>{
  const {gate,finish}=fake(t);await gate.refresh();
  const ticket=gate.ticket('claude');
  gate.report('claude',ticket,'auth');await gate.refresh();
  await assert.rejects(gate.verify('claude'));
  const job=gate.connect('claude');finish();await job;
  assert.notEqual(gate.ticket('claude'),ticket);
});
test('전송을 확인하는 사이 다른 계정을 선택하면 그 메시지를 새 계정으로 보내지 않는다',async t=>{
  const {gate,accounts,finish}=fake(t);await gate.refresh();
  let done;
  gate.probe=()=>new Promise(r=>{done=r;});
  const sent=gate.verify('claude');
  gate.probe=async()=>user('new-user');
  const job=gate.connect('claude');finish();await job;
  done(accounts.claude);await assert.rejects(sent);
  assert.equal(gate.view().claude.actual,'new-user@example.org');
});

test('설정이 손상되어도 창을 열 수 있고 선택된 계정에 요청을 보내지 않는다', async t=>{
  const {deps}=fake(t);
  let calls=0;
  const gate=new OfficialGate({...deps, disabledByConfig:true, probe:async()=>{calls++;}});
  await gate.refresh();
  assert.equal(calls,0);
  assert.equal(gate.view().codex.state,'damaged');
  assert.throws(()=>gate.connect('codex'),e=>e.gateReason==='damaged');
});

// ───────── 안티그래비티도 계정마다 로그인을 따로 둔다(2026-12-14 사용자 요청 "한 번 로그인하면 유지 — 새 계정을 추가해도 기존 로그인이 풀리지 않게") ─────────
// 계정 폴더마다 로그인이 따로인 가짜 공식 프로그램: 기본 로그인 = accounts.antigravity, 계정 폴더 = 그 폴더에서 로그인한 계정.
function googleWorld(t){
  const {deps,accounts}=fake(t);
  const world={deps,accounts,byProfile:new Map(),logins:[],prepared:[],next:null};
  world.options={...deps,googleProfiles:true,
    probe:async(a,opts={})=>a!=='antigravity'?accounts[a]:opts.profile?(world.byProfile.get(opts.profile)||{state:'signedOut'}):accounts.antigravity,
    login:async(a,signal,open,profile)=>{
      world.logins.push(profile);
      if(!world.next)return false;
      world.byProfile.set(profile,world.next);return true;
    },
    prepareProfile:(a,profile)=>{world.prepared.push(profile);}};
  world.gate=new OfficialGate(world.options);
  return world;
}
test('안티그래비티 계정을 추가해도 기존 로그인과 대화 계정은 그대로이고, 전환은 다시 로그인하지 않는다',async t=>{
  const w=googleWorld(t),{gate}=w,agent='antigravity';
  assert.equal(gate.single(agent),false);
  await gate.refresh(agent);
  const first=gate.view()[agent].selected,ticket=gate.ticket(agent);
  assert.equal(gate.view()[agent].oneLogin,undefined,'화면에 옛 방식이라고 알리지 않는다');
  // 추가 = 새 계정 폴더에서 로그인. 기본 로그인(anna)은 건드리지 않는다.
  w.next=user('bella',{d7:40});
  await gate.link(agent);
  let v=gate.view()[agent];
  assert.equal(v.accounts.length,2);
  assert.equal(v.selected,first);
  assert.equal(v.state,'ok');
  assert.equal(v.actual,'anna@example.org','기존 로그인이 그대로다');
  assert.equal(gate.ticket(agent),ticket,'대화 계정의 확인 번호도 그대로다');
  assert.equal(w.logins.length,1);
  assert.match(w.logins[0],/^[0-9a-f-]{36}$/,'계정 폴더에서 로그인했다');
  const second=v.accounts[1];
  assert.equal(second.email,'bella@example.org');
  assert.equal(second.quota.linked,true);
  assert.equal(second.quota.switchable,true);
  assert.equal(second.quota.usage.d7,40);
  assert.equal(v.linkProblem,null);
  // 전환 = 그 계정 폴더의 로그인을 확인만 한다
  gate.login=async()=>assert.fail('전환에는 로그인하지 않는다');
  await gate.switchAccount(agent,second.id,{from:first});
  v=gate.view()[agent];
  assert.equal(v.selected,second.id);
  assert.equal(v.state,'ok');
  assert.equal(v.actual,'bella@example.org');
  assert.equal(gate.profile(agent),w.logins[0],'대화는 그 계정의 폴더로 띄운다');
  assert.ok(w.prepared.includes(w.logins[0]),'대화 폴더를 이어 붙인 뒤에 바꾼다');
  assert.notEqual(gate.ticket(agent),ticket);
  // 되돌아가도 처음 계정의 로그인이 살아 있다
  await gate.switchAccount(agent,first,{from:second.id});
  assert.equal(gate.view()[agent].actual,'anna@example.org');
  assert.equal(gate.profile(agent),undefined);
  // 다시 켜도 두 계정이 그대로다
  const again=new OfficialGate(w.options);
  await again.refresh(agent);
  assert.equal(again.view()[agent].accounts.length,2);
  assert.equal(again.view()[agent].accounts[1].quota.linked,true);
  assert.equal(again.view()[agent].state,'ok');
});
test('안티그래비티 로그인이 실패로 끝나면 계정을 추가하지 않고, 로그인 창을 보라고 알린다. 다른 주소로 로그인하면 그 계정 줄에 붙이지 않는다',async t=>{
  const w=googleWorld(t),{gate}=w,agent='antigravity';
  await gate.refresh(agent);
  const first=gate.view()[agent].selected;
  w.next=null;   // 구글이 계정 확인을 요구하며 거절한 경우 = 로그인 명령이 실패로 끝난다
  await gate.link(agent);
  let v=gate.view()[agent];
  assert.equal(v.linkProblem,'stopped');
  assert.equal(v.accounts.length,1);
  assert.equal(v.selected,first);
  assert.equal(v.state,'ok');
  // 주소만 남은 계정에 다른 주소로 로그인하면 붙이지 않는다
  gate.register(agent,'carol@example.org');
  const carol=gate.view()[agent].accounts[1];
  assert.equal(carol.quota.linked,false);
  assert.equal(carol.quota.issue,'login','주소만 있는 계정은 로그인이 필요하다');
  w.next=user('dave');
  await gate.link(agent,carol.id);
  v=gate.view()[agent];
  assert.equal(v.linkProblem,'mismatch');
  assert.equal(v.accounts[1].quota.linked,false);
  w.next=user('carol');
  await gate.link(agent,carol.id);
  assert.equal(gate.view()[agent].accounts[1].quota.linked,true);
});
test('옛 방식에서 넘어온 PC: 공식 로그인이 다른 계정으로 바뀌어 있으면 그 계정을 다시 로그인 없이 쓰고, 나머지는 한 번 로그인해 자기 폴더에 둔다',async t=>{
  const w=googleWorld(t),{accounts}=w,agent='antigravity';
  // 옛 방식: anna 를 골라 쓰다가 gina 를 추가했다 → 공식 로그인이 gina 로 바뀌었다
  const old=new OfficialGate(w.deps);
  assert.equal(old.single(agent),true);
  await old.refresh(agent);
  old.register(agent,'gina@example.org');
  accounts.antigravity=user('gina');
  const gate=new OfficialGate(w.options);
  await gate.refresh(agent);
  let v=gate.view()[agent];
  assert.equal(v.state,'mismatch');
  assert.equal(v.actual,'gina@example.org');
  const [anna,gina]=v.accounts;
  await gate.connect(agent,gina.id,{adopt:true,expected:'gina@example.org'});
  v=gate.view()[agent];
  assert.equal(v.selected,gina.id);
  assert.equal(v.state,'ok');
  assert.equal(w.logins.length,0,'이미 로그인된 계정은 다시 로그인하지 않는다');
  assert.equal(gate.profile(agent),undefined);
  assert.equal(v.accounts[0].quota.issue,'login','처음 계정은 한 번 로그인해야 한다');
  w.next=user('anna');
  await gate.link(agent,anna.id);
  assert.equal(gate.view()[agent].accounts[0].quota.linked,true);
  assert.equal(gate.view()[agent].selected,gina.id,'추가 로그인은 대화 계정을 바꾸지 않는다');
  await gate.switchAccount(agent,anna.id,{from:gina.id});
  assert.equal(gate.view()[agent].actual,'anna@example.org');
  assert.equal(gate.profile(agent),w.logins[0]);
});
