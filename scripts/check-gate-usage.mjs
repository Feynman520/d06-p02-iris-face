// 시작과 응답 직후의 사용량, 계정별 보관, 대화와 분리된 등록을 가상 계정으로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OfficialGate } from '../daemon/official-gate.mjs';
import * as cli from '../daemon/official-cli.mjs';

const person=(name,d7)=>({state:'ok',email:name+'@example.org',usage:d7==null?null:{d7,h5:77}});
const agents=['claude','codex','antigravity'];
function fixture(t,overrides={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'iris-quota-'));
  t.after(()=>{
    assert.equal(path.dirname(dir),os.tmpdir());
    assert.match(path.basename(dir),/^iris-quota-[a-z0-9]+$/i);
    assert.equal(fs.realpathSync(dir),path.join(fs.realpathSync(os.tmpdir()),path.basename(dir)));
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  });
  const calls=[];
  const options={dir,probe:async (agent,opts)=>{
    calls.push({agent,...opts});
    return person(opts.profile?'second':'first',opts.usage?(opts.profile?28:64):null);
  },login:async()=>true,...overrides};
  return {gate:new OfficialGate(options),calls,options,dir};
}

test('안티그래비티 첫 화면에서 확인한 주소와 구독제만 쓴다. 다른 주소와 모델 이름은 무시한다',async()=>{
  const {googlePlan}=await import('../daemon/google-plan.mjs');
  const sample='Signed in as first@example.org\r\nplan · Gemini 4 Neon · high (Google AI Pro)';
  assert.equal(googlePlan(sample,'first@example.org'),'Google AI Pro');
  assert.equal(googlePlan(sample.replace('AI Pro','AI Ultra'),'first@example.org'),'Google AI Ultra');
  assert.equal(googlePlan(sample.replace('Google AI Pro','Free'),'first@example.org'),'Google AI Free');
  assert.equal(googlePlan(sample.replace('Google AI Pro','Google AI \x1b[32mPro\x1b[0m'),'first@example.org'),'Google AI Pro');
  for(const text of [sample.replace('first@','somefirst@'),sample.replace('org','org.uk'),sample.replace('first@','second@'),
    sample.replace('Google AI Pro','PRIVATE_FIXTURE_FIELD'),sample.replace('Google AI Pro','Gemini Pro'),
    sample.replace('first@example.org',''),sample.replace('Google AI Pro','')])
    assert.equal(googlePlan(text,'first@example.org'),null);
});

test('구독제 이름은 계정별로 확인한다. 조회 실패나 다른 계정의 응답으로 옮겨 붙지 않는다',async t=>{
  let changed=false, unavailable=false;
  const {gate,options}=fixture(t,{probe:async (a,o)=>{
    if(!o.profile)return {...person('first',72),plan:'ChatGPT Pro'};
    if(unavailable)return {state:'signedOut'};
    return changed?{...person('other',91),plan:'ChatGPT Business'}:{...person('second',22),plan:'ChatGPT Plus'};
  }});
  await gate.refresh('codex');
  await gate.link('codex');
  const labels=g=>g.view().codex.accounts.map(a=>a.plan);
  assert.deepEqual(labels(gate),['ChatGPT Pro','ChatGPT Plus']);
  const restored=new OfficialGate(options);
  assert.deepEqual(labels(restored),['ChatGPT Pro','ChatGPT Plus']);
  assert.ok(restored.view().codex.accounts.every(a=>a.planCached));
  await restored.refresh('codex');await restored.pollUsage('codex',{force:true});
  assert.deepEqual(labels(restored),['ChatGPT Pro','ChatGPT Plus']);
  assert.ok(restored.view().codex.accounts.every(a=>!a.planCached));
  changed=true;
  await restored.pollUsage('codex',{force:true});
  assert.equal(labels(restored)[0],'ChatGPT Pro');
  assert.notEqual(labels(restored)[1],'ChatGPT Business');
  unavailable=true;
  await restored.pollUsage('codex',{force:true});
  assert.notEqual(labels(restored)[1],'ChatGPT Pro');
  assert.equal(restored.view().codex.accounts[1].quota.issue,'login');
});

test('이력에는 공식 상품명만 남는다. 다른 회사의 이름이나 확인되지 않은 문구를 표시하지 않는다',async t=>{
  const {gate,options,dir}=fixture(t,{probe:async()=>({...person('first',72),plan:'Google AI Pro'})});
  await gate.refresh('antigravity',{usage:true});
  const file=path.join(dir,'gate-quota-antigravity.json');
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  const row=Object.values(data.accounts)[0];
  assert.equal(row.plan,'Google AI Pro');
  for(const bad of ['ChatGPT Plus','Google AI Private','private@example.org',{plan:'Google AI Pro'}]){
    row.plan=bad;
    fs.writeFileSync(file,JSON.stringify(data));
    assert.equal(new OfficialGate(options).view().antigravity.accounts[0].plan,undefined);
  }
});

test('시작하면 세 서비스의 사용량을 조회하고 같은 시점의 두 창과 답변 알림을 합친다',async t=>{
  const {gate,calls}=fixture(t);
  await gate.refresh();
  await Promise.all([gate.pollUsage(),gate.pollUsage()]);
  assert.deepEqual(calls.filter(c=>c.usage).map(c=>c.agent).sort(),[...agents].sort());
  for(const c of calls.filter(c=>c.usage)) assert.equal(c.expectedEmail,'first@example.org');
  for(const a of agents){
    const s=gate.view()[a];
    assert.equal(s.usage.d7,64);
    assert.ok(s.usageAt>0);
    assert.equal(s.accounts[0].quota.usage.d7,64);
    await gate.verify(a);
    assert.equal(gate.view()[a].usageAt,s.usageAt);
    await gate.pollUsage(a,{eager:true,now:s.usageAt+16000});
    assert.equal(calls.filter(c=>c.usage && c.agent===a).length,2);
  }
});

test('계정 일곱 개를 다시 열면 각자의 기록을 먼저 보여 주고 새 값으로 바꾼다',async t=>{
  const profiles=new Map(),calls=[];
  const initial={claude:[82,28,55],codex:[33,72,46],antigravity:[93]};
  let position,delta=0,failed='';
  const {gate,options}=fixture(t,{
    login:async(agent,signal,open,profile)=>{profiles.set(profile,{agent,position});return true;},
    probe:async(agent,o)=>{
      const p=o.profile?profiles.get(o.profile):{agent,position:0};
      if(!p||agent!==p.agent)return {state:'unknown'};
      const name=agent+p.position;
      if(o.usage)calls.push(o.expectedEmail);
      if(failed===name)return {state:'signedOut'};
      return person(name,o.usage?initial[agent][p.position]+delta:null);
    }
  });
  await gate.refresh();
  await gate.pollUsage();
  for(const agent of agents){
    for(position=1;position<initial[agent].length;position++){
      const id=gate.register(agent,agent+position+'@example.org');
      await gate.link(agent,id);
    }
  }
  const restored=new OfficialGate(options);
  const rows=()=>agents.flatMap(a=>restored.view()[a].accounts);
  const values=()=>rows().map(r=>r.quota.usage?.d7);
  const before=Object.values(initial).flat();
  assert.deepEqual(values(),before);
  assert.ok(rows().every(r=>r.quota.cached));
  delta=-1;calls.length=0;
  await restored.refresh();
  await Promise.all([restored.pollUsage(),restored.pollUsage()]);
  assert.deepEqual(calls.sort(),rows().map(r=>r.email).sort());
  assert.deepEqual(values(),before.map(x=>x-1));
  assert.ok(rows().every(r=>!r.quota.cached));
  for(const agent of agents){
    assert.equal(restored.ticket(agent),gate.ticket(agent));
    assert.equal(restored.view()[agent].usage.d7,initial[agent][0]-1);
  }
  failed='claude1';delta=-2;
  await restored.pollUsage(undefined,{force:true});
  assert.deepEqual(values(),before.map((x,i)=>x-(i===1?1:2)));
  assert.deepEqual(rows().filter(r=>r.quota.cached).map(r=>r.email),['claude1@example.org']);
  assert.equal(rows()[1].quota.issue,'login');
});

test('대시보드를 열면 직전 요청을 제외한 모든 로그인을 확인하고, 열린 동안에는 다른 계정도 매분 다시 읽는다',async t=>{
  for(const agent of ['claude','codex']){
    const logins=[];
    const {gate,options}=fixture(t,{login:async a=>{logins.push(a);return true;}});
    await gate.refresh(agent);
    const ticket=gate.ticket(agent);
    await gate.link(agent);
    const missing=gate.register(agent,'third@example.org');
    const calls=[];
    const restored=new OfficialGate({...options,probe:async(a,o)=>{
      if(o.usage)calls.push(o.expectedEmail);
      return options.probe(a,o);
    }});
    await restored.refresh(agent);
    await restored.pollUsage(agent);
    const rows=()=>restored.view()[agent].accounts;
    assert.equal(rows().length,3);
    assert.equal(rows().find(r=>r.id===missing).quota.usage,null);
    assert.equal(rows().find(r=>r.id===missing).quota.issue,'login');
    const checks=()=>calls.filter(e=>e==='second@example.org').length;
    const start=Math.max(...rows().map(r=>r.quota.at||0));
    assert.equal(checks(),1);
    const open=now=>restored.pollUsage(agent,{opening:true,visible:true,now});
    await open(start+500);
    assert.equal(checks(),1,'방금 받은 값은 다시 요청하지 않는다');
    await Promise.all([open(start+9000),open(start+9000)]);
    assert.equal(checks(),2);
    assert.equal(calls.filter(e=>e==='first@example.org').length,2);
    await restored.pollUsage(agent,{visible:true,now:start+68_000});
    assert.equal(checks(),2);
    await restored.pollUsage(agent,{visible:true,now:start+69_100});
    assert.equal(checks(),3);
    assert.ok(!calls.includes('third@example.org'));
    assert.deepEqual(logins,[agent],'다시 시작하거나 조회할 때 로그인 창을 열지 않는다');
    assert.equal(restored.ticket(agent),ticket);
  }
});

test('자동 확인이 한 계정을 기다릴 때 전체 조회를 눌러도 나머지 계정이 빠지지 않고 중복되지 않는다',async t=>{
  let next=0,release,hold=false;
  const names=new Map(),counts=[];
  const {gate}=fixture(t,{
    login:async(_a,_s,_o,profile)=>{names.set(profile,++next===1?'second':'third');return true;},
    probe:async(_a,o)=>{
      const name=names.get(o.profile)||'first';
      if(hold&&o.usage){
        counts.push(name);
        if(name==='second')await new Promise(r=>release=r);
      }
      return person(name,60);
    }
  });
  await gate.refresh('codex');
  await gate.link('codex');await gate.link('codex');
  const slot=gate.slot('codex');
  // 재시작한 계정 하나만 아직 이번 실행에서 확인하지 못했다.
  slot.profiles.delete(slot.data.accounts[1].id);
  hold=true;
  const automatic=gate.pollProfiles(slot,{visible:true});
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(counts,['second']);
  const all=gate.pollUsage('codex',{force:true});
  await new Promise(r=>setImmediate(r));
  release();
  await Promise.all([automatic,all]);
  assert.deepEqual(counts.sort(),['first','second','third']);
});

test('같은 서비스의 추가 계정은 두 개씩 확인하고, 대기 중에 뺀 계정은 조회하지 않는다',async t=>{
  let active=0,maximum=0;
  const names=new Map(),seen=[],waiting=[];
  const {gate}=fixture(t,{
    login:async(_agent,_signal,_open,id)=>{names.set(id,'user'+names.size);return true;},
    probe:async(_agent,o)=>person(names.get(o.profile)||'first',44)
  });
  await gate.refresh('codex');
  for(let i=0;i<6;i++)await gate.link('codex');
  const slot=gate.slot('codex');
  gate.probe=async(_agent,o)=>{
    const name=names.get(o.profile);
    seen.push(name);
    maximum=Math.max(maximum,++active);
    await new Promise(resolve=>waiting.push(resolve));
    active--;
    if(name==='user0')throw Error('일시적인 오류');
    return person(name,67);
  };
  const checks=Promise.all([gate.pollProfiles(slot,{force:true}),gate.pollProfiles(slot,{force:true})]);
  assert.deepEqual(seen,['user0','user1']);
  gate.forget('codex',slot.data.accounts[3].id);
  while(waiting.length){
    waiting.shift()();
    await new Promise(resolve=>setImmediate(resolve));
  }
  await checks;
  assert.equal(maximum,2);
  assert.deepEqual(seen,['user0','user1','user3','user4','user5']);
  assert.equal(slot.profileChecks.size,0);
  assert.equal(slot.profileQueue.length,0);
  assert.equal(gate.view().codex.accounts[1].quota.issue,'unavailable');
  assert.equal(gate.view().codex.accounts[1].quota.cached,true);
  assert.ok(gate.view().codex.accounts.slice(2).every(r=>r.quota.usage.d7===67));
});

test('클로드 연결 허용이 끝나면 대기 중인 응답과 이전 사용량 모두 표시하지 않는다',async t=>{
  const {gate,options}=fixture(t,{requireClaudeConsent:true});
  await gate.connect('claude',null,{allowClaudeSubscription:true});
  await gate.link('claude',null,{allowClaudeSubscription:true});
  const first=gate.view().claude.accounts[0];
  assert.equal(gate.view().claude.accounts[1].quota.usage.d7,28);
  let finish;
  gate.probe=()=>new Promise(resolve=>finish=resolve);
  const pending=gate.pollProfiles(gate.slot('claude'),{force:true});
  gate.forget('claude',first.id);
  finish(person('second',99));
  await pending;
  for(const g of [gate,new OfficialGate(options)]){
    const s=g.view().claude;
    assert.equal(s.needsConsent,true);
    assert.equal(s.accounts[0].quota.usage,null);
    assert.equal(s.accounts[0].quota.at,null);
  }
});

test('조회 도중 목록에서 뺀 계정은 늦은 답으로 복구되지 않는다',async t=>{
  const {gate,options}=fixture(t);
  await gate.refresh('codex');
  await gate.link('codex');
  const second=gate.view().codex.accounts[1];
  let finish;
  gate.probe=(_a,o)=>o.profile?new Promise(r=>finish=r):person('first',50);
  const check=gate.pollUsage('codex',{force:true});
  await new Promise(r=>setImmediate(r));
  gate.forget('codex',second.id);
  finish(person('second',98));await check;
  assert.equal(gate.slot('codex').history.read(second.id),null);
  assert.equal(new OfficialGate(options).view().codex.accounts.length,1);
});

test('공식 로그인 폴더가 없으면 해당 계정에만 로그인을 안내하고 기본 계정으로 대신 조회하지 않는다',async t=>{
  const {dir}=fixture(t);
  const result=await cli.officialStatus('codex',{env:{IRIS_FACE_STATE:dir},profile:'20000000-0000-4000-8000-000000000002',usage:true});
  assert.equal(result.state,'signedOut');
  assert.equal(result.usage,undefined);
});

test('수동 새로고침 중에도 바로 보낼 수 있고 같은 계정의 응답은 반영한다',async t=>{
  for(const agent of agents){
    let release,verified=false;
    const {gate}=fixture(t,{probe:async(a,o)=>{
      if(!o.usage)return person('first');
      await new Promise(r=>release=r);
      return person('first',22);
    }});
    await gate.refresh(agent);
    const ticket=gate.ticket(agent);
    const checking=gate.refresh(agent,{usage:true});
    const verifying=gate.verify(agent).then(key=>{verified=key===ticket;});
    await new Promise(r=>setImmediate(r));
    const quick=verified;
    release();
    await Promise.all([checking,verifying]);
    assert.equal(quick,true);
    assert.equal(gate.view()[agent].usage.d7,22);
  }
});

test('자동 확인과 대화 전송이 겹쳐도 같은 로그인의 사용량은 버리지 않는다',async t=>{
  const a='claude';
  let release;
  const {gate}=fixture(t,{probe:async(_,o)=>{
    if(!o.usage)return person('first');
    await new Promise(r=>release=r);
    return person('first',22);
  }});
  await gate.refresh(a);
  const usage=gate.pollUsage(a);
  await gate.verify(a);
  await gate.verify(a);
  release();
  await usage;
  assert.equal(gate.view()[a].usage?.d7,22);
});

test('로그인 확인 도중 이전 조회가 먼저 도착해도 다른 계정의 결과는 표시하지 않는다',async t=>{
  const a='codex';
  let release,finishVerify,slow=false;
  const {gate}=fixture(t,{probe:async(_,o)=>{
    if(!slow)return person('first');
    if(o.usage){await new Promise(r=>release=r);return person('first',10);}
    await new Promise(r=>finishVerify=r);
    return person('other');
  }});
  await gate.refresh(a);
  slow=true;
  const quota=gate.pollUsage(a);
  const verify=gate.verify(a);
  release();
  await new Promise(r=>setImmediate(r));
  assert.equal(gate.view()[a].usage,null);
  finishVerify();
  await assert.rejects(verify,e=>e.gateReason==='mismatch');
  await quota;
  assert.equal(gate.view()[a].state,'mismatch');
  assert.equal(gate.view()[a].accounts[0].quota.usage,null);
});

test('새로 등록한 계정을 지워도 진행 중인 대화의 로그인 확인은 유지한다',async t=>{
  const a='claude';
  const {gate}=fixture(t);
  await gate.refresh(a);
  const other=gate.register(a,'second@example.org');
  const ticket=gate.ticket(a);
  const check=gate.verify(a);
  gate.forget(a,other);
  assert.equal(await check,ticket);
});

test('답변이 조회 도중 끝나도 다음 확인을 놓치지 않고 여러 완료 신호를 한 번으로 합친다',async t=>{
  for(const agent of agents){
    let count=0,release;
    const {gate}=fixture(t,{probe:async(a,o)=>{
      if(!o.usage)return person('first');
      if(++count===1)await new Promise(r=>release=r);
      return person('first',100-count);
    }});
    await gate.refresh(agent);
    const first=gate.pollUsage(agent);
    gate.noteActivity(agent,{done:true});
    gate.noteActivity(agent,{done:true});
    release();
    await first;
    const at=gate.view()[agent].usageAt;
    await gate.pollUsage(agent,{now:at+4000});
    assert.equal(gate.view()[agent].usage.d7,98);
    await gate.pollUsage(agent,{now:at+5000});
    assert.equal(count,2);
  }
});

test('안티그래비티를 쓰는 중에도 주소를 등록한다. 선택, 로그인, 대화 전송 권한은 유지한다',async t=>{
  let logins=0;
  const {gate,options}=fixture(t,{busy:()=>true,login:async()=>{logins++;return true;}});
  const a='antigravity';
  await gate.refresh(a);
  const before=gate.ticket(a);
  const original=gate.view()[a].selected;
  gate.register(a,' Second@example.org ');
  assert.equal(gate.view()[a].accounts.length,2);
  assert.equal(gate.view()[a].accounts[1].email,'second@example.org');
  assert.equal(gate.view()[a].accounts[1].quota.usage,null);
  assert.equal(gate.view()[a].selected,original);
  assert.equal(gate.ticket(a),before);
  assert.equal(logins,0);
  assert.throws(()=>gate.connect(a,gate.view()[a].accounts[1].id),e=>e.gateReason==='busy');
  assert.throws(()=>gate.register(a,'SECOND@example.org'),e=>e.gateReason==='duplicate');
  assert.throws(()=>gate.register(a,'<invalid>'),e=>e.gateReason==='address');
  const restored=new OfficialGate(options);
  await restored.refresh(a);
  assert.equal(restored.ticket(a),before);
  assert.equal(restored.view()[a].accounts.length,2);
});

test('새 계정을 공식 프로그램에 별도로 연결하는 동안 기존 대화와 계정 선택은 변하지 않는다',async t=>{
  for(const agent of ['claude','codex']){
    let done,profile;
    const {gate,options,calls}=fixture(t,{busy:()=>true,login:(_a,_s,_o,p)=>{
      profile=p; return new Promise(r=>done=r);
    }});
    await gate.refresh(agent);
    await gate.pollUsage(agent);
    const before=gate.ticket(agent);
    const job=gate.link(agent);
    assert.ok(profile && !profile.includes('@'));
    assert.ok(gate.view()[agent].linking);
    assert.equal(gate.view()[agent].pending,false);
    assert.equal(await gate.verify(agent),before);
    done(true);await job;
    const s=gate.view()[agent];
    assert.equal(s.accounts.length,2);
    assert.equal(s.usage.d7,64);
    assert.equal(s.accounts[1].quota.usage.d7,28);
    assert.equal(s.accounts[1].quota.linked,true);
    assert.equal(gate.ticket(agent),before);
    assert.ok(!JSON.stringify(s).includes(profile));
    const restored=new OfficialGate(options);
    await restored.refresh(agent);
    assert.equal(restored.view()[agent].accounts[1].quota.cached,true);
    calls.length=0;
    await restored.pollUsage(agent);
    assert.deepEqual(calls.filter(c=>c.usage).map(c=>c.expectedEmail).sort(),['first@example.org','second@example.org']);
    assert.equal(restored.view()[agent].accounts[1].quota.cached,false);
    assert.equal(restored.ticket(agent),before);
  }
});

test('이미 사용 중인 계정을 또 추가해도 연결한 로그인과 진행 중인 대화는 그대로다',async t=>{
  for(const agent of ['claude','codex']){
    const {gate,options}=fixture(t);
    await gate.refresh(agent);
    await gate.link(agent);
    const [a,b]=gate.view()[agent].accounts;
    await gate.switchAccount(agent,b.id,{from:a.id});
    const profile=gate.profile(agent),ticket=gate.ticket(agent);
    gate.busy=()=>true;
    await gate.link(agent);
    assert.equal(gate.view()[agent].linkProblem,'existing');
    assert.equal(gate.view()[agent].accounts.length,2);
    assert.equal(gate.profile(agent),profile);
    assert.equal(await gate.verify(agent),ticket);
    assert.equal(new OfficialGate(options).profile(agent),profile);
  }
});

test('전환할 때 저장된 공식 로그인을 재사용하고 재시작 뒤에도 원래 계정으로 돌아간다',async t=>{
  for(const agent of ['claude','codex']){
    const logins=[];
    const {gate,calls,options}=fixture(t,{login:async(...args)=>{ logins.push(args[3]);return true; }});
    await gate.refresh(agent,{usage:true});
    await gate.link(agent);
    const [a,b]=gate.view()[agent].accounts;
    assert.ok(b.quota.switchable);
    const before=gate.ticket(agent);
    calls.length=0;
    await gate.switchAccount(agent,b.id,{from:a.id});
    assert.notEqual(gate.ticket(agent),before);
    assert.equal(gate.profile(agent),logins[0]);
    assert.equal(calls[0].profile,logins[0]);
    assert.equal(calls[0].usage,false);
    assert.equal(gate.view()[agent].selected,b.id);
    assert.equal(gate.view()[agent].accounts[0].quota.switchable,true);
    await gate.pollUsage(agent,{force:true});
    const restored=new OfficialGate(options);
    await restored.verify(agent);
    assert.equal(restored.profile(agent),logins[0]);
    if(agent==='codex'){
      const {toolReady}=await import('../daemon/official-tool.mjs');
      fs.writeFileSync(path.join(options.dir,'iris-gate-mode.json'),'{"version":1,"mode":"official"}');
      assert.deepEqual(await toolReady(options),{ok:true,reason:'ok'});
      assert.equal(calls.at(-1).profile,logins[0]);
    }
    await restored.pollUsage(agent,{force:true});
    assert.deepEqual(restored.view()[agent].accounts.map(r=>r.quota.usage.d7),[64,28]);
    await restored.switchAccount(agent,a.id,{from:b.id});
    await restored.verify(agent);
    assert.equal(restored.profile(agent),undefined);
    assert.equal(restored.view()[agent].actual,a.email);
    assert.equal(logins.length,1);
    assert.ok(!JSON.stringify(restored.view()).includes(logins[0]));
  }
});

test('이전 저장 형식의 기본 로그인과 별도 로그인을 구별하고 한도 잠금을 계정마다 보존한다',async t=>{
  const {gate,options,dir}=fixture(t);
  await gate.refresh('codex');
  await gate.link('codex');
  const file=path.join(dir,'gate-codex.json');
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  delete data.primary;
  data.accounts[0].usageProfile=crypto.randomUUID();
  fs.writeFileSync(file,JSON.stringify(data));
  const again=new OfficialGate(options);
  await again.refresh('codex');
  const [a,b]=again.view().codex.accounts;
  again.report('codex',again.ticket('codex'),'limit');
  await again.switchAccount('codex',b.id,{from:a.id});
  assert.equal(again.view().codex.state,'ok');
  const restored=new OfficialGate(options);
  await restored.refresh('codex');
  await restored.switchAccount('codex',a.id,{from:b.id});
  assert.equal(restored.view().codex.actual,a.email);
  assert.equal(restored.view().codex.state,'limit');
  assert.throws(()=>restored.ticket('codex'),e=>e.gateReason==='limit');
});

test('전환 실패, 중복 클릭, 다른 창의 오래된 선택, 작업 중 전환은 기존 대화를 그대로 둔다',async t=>{
  let busy=false;
  const {gate}=fixture(t,{busy:()=>busy});
  await gate.refresh('codex',{usage:true});
  await gate.link('codex');
  const [a,b]=gate.view().codex.accounts;
  const first=gate.ticket('codex');
  gate.login=()=>assert.fail('전환으로 로그인을 시작하지 않는다');
  const change=(from=a.id)=>gate.switchAccount('codex',b.id,{from});
  busy=true;
  await assert.rejects(change(),e=>e.gateReason==='busy');
  busy=false;
  await assert.rejects(change(null),e=>e.gateReason==='changed');
  let finish;
  gate.probe=()=>new Promise(r=>finish=r);
  const pending=change();
  await assert.rejects(change(),e=>e.gateReason==='pending');
  finish(person('unrelated',20));
  await assert.rejects(pending,e=>e.gateReason==='mismatch');
  assert.equal(gate.view().codex.accounts[1].quota.issue,'login');
  assert.equal(gate.view().codex.usage.d7,64);
  assert.equal(gate.ticket('codex'),first);
  gate.probe=async()=>({state:'signedOut'});
  await assert.rejects(change(),e=>e.gateReason==='signedOut');
  assert.equal(gate.ticket('codex'),first);
});

test('목록에서 현재 계정을 빼도 나머지 로그인은 지우지 않고 사용자가 선택할 때까지 기다린다',async t=>{
  const consent={allowClaudeSubscription:true};
  const {gate,options}=fixture(t,{requireClaudeConsent:true});
  await gate.connect('claude',null,consent);
  await gate.link('claude',null,consent);
  const [a,b]=gate.view().claude.accounts;
  gate.forget('claude',a.id);
  assert.equal(gate.view().claude.actual,null);
  const next=new OfficialGate(options);
  await next.refresh('claude');
  assert.equal(next.view().claude.selected,null);
  await assert.rejects(next.switchAccount('claude',b.id,{from:null}),e=>e.gateReason==='unselected');
  await next.switchAccount('claude',b.id,{from:null,...consent});
  assert.equal(next.view().claude.selected,b.id);
  assert.deepEqual(next.view().claude.accounts.map(r=>r.email),[b.email]);
});

test('예전 클로드 계정이 저장돼 있어도 연결 허용 전에는 조회하지 않고 선택 시에만 같은 로그인을 확인한다',async t=>{
  for(const index of [0,1]){
    const {gate,options,calls}=fixture(t);
    await gate.refresh('claude');
    await gate.link('claude');
    const next=new OfficialGate({...options,requireClaudeConsent:true,
      login:async()=>assert.fail('기존 로그인을 사용한다')});
    calls.length=0;
    await next.refresh('claude');
    const s=next.view().claude,target=s.accounts[index];
    assert.equal(s.selected,null);
    assert.equal(s.needsConsent,true);
    assert.equal(target.quota.switchable,true);
    await assert.rejects(next.switchAccount('claude',target.id,{from:null}),e=>e.gateReason==='unselected');
    assert.equal(calls.length,0);
    await next.switchAccount('claude',target.id,{from:null,allowClaudeSubscription:true});
    assert.equal(next.view().claude.selected,target.id);
    assert.equal(next.view().claude.actual,target.email);
    assert.equal(next.view().claude.needsConsent,undefined);
  }
});

test('공식 로그인은 분리하고 같은 PC의 대화와 설정만 이어 쓴다. 다른 곳을 가리키는 연결은 거절한다',async t=>{
  const {conversationEnv}=await import('../daemon/official-profile.mjs');
  for(const [agent,key,records,settings] of [['claude','CLAUDE_CONFIG_DIR','projects','settings.json'],['codex','CODEX_HOME','sessions','config.toml']]){
    const {dir}=fixture(t);
    const base=path.join(dir,'original');
    const env={IRIS_FACE_STATE:dir,[key]:base,OPENAI_API_KEY:'fixture',CLAUDE_CODE_OAUTH_TOKEN:'fixture'};
    fs.mkdirSync(path.join(base,records),{recursive:true});
    fs.writeFileSync(path.join(base,settings),'example');
    fs.writeFileSync(path.join(base,records,'first.jsonl'),'one');
    fs.writeFileSync(path.join(base,'private.example'),'not shared');
    const id=crypto.randomUUID();
    const other=cli.profileEnv(agent,env,id,{create:true})[key];
    fs.writeFileSync(path.join(other,'private.example'),'two');
    const selected=conversationEnv(agent,env,id);
    assert.equal(selected[key],other);
    assert.equal(selected.OPENAI_API_KEY,undefined);
    assert.equal(selected.CLAUDE_CODE_OAUTH_TOKEN,undefined);
    assert.equal(fs.readFileSync(path.join(other,'private.example'),'utf8'),'two');
    assert.equal(fs.readFileSync(path.join(other,records,'first.jsonl'),'utf8'),'one');
    assert.equal(fs.readFileSync(path.join(other,settings),'utf8'),'example');
    if(agent==='codex')assert.equal(selected.CODEX_SQLITE_HOME,base);
    fs.writeFileSync(path.join(other,records,'second.jsonl'),'two');
    assert.equal(fs.readFileSync(path.join(base,records,'second.jsonl'),'utf8'),'two');
    assert.equal(conversationEnv(agent,env,id)[key],other);
    assert.equal(env[key],base);
    const bad=crypto.randomUUID(),wrong=cli.profileEnv(agent,env,bad,{create:true})[key];
    fs.symlinkSync(other,path.join(wrong,records),process.platform==='win32'?'junction':'dir');
    assert.throws(()=>conversationEnv(agent,env,bad));
  }
});

test('대화 프로그램을 열 때 조회에 사용한 계정의 로그인을 전달한다',async t=>{
  const {SessionManager}=await import('../daemon/sessions.mjs');
  const {normalize,buildCommand}=await import('../daemon/agents.mjs');
  const {conversationEnv}=await import('../daemon/official-profile.mjs');
  for(const agent of ['claude','codex']){
    const {dir,gate}=fixture(t);
    const key=agent==='claude'?'CLAUDE_CONFIG_DIR':'CODEX_HOME';
    const main=path.join(dir,agent);
    fs.mkdirSync(main);
    const env={IRIS_FACE_STATE:dir,[key]:main};
    const sm=new SessionManager(dir,{official:{gate,
      forAccount:(agent,base)=>conversationEnv(agent,{...base,...env},gate.profile(agent))}});
    sm.openPty=(_cmd,agent,opts)=>opts.env[key];
    const launch=()=>sm.spawn(buildCommand(normalize({agent}),dir),dir,100,30,'test');
    await gate.refresh(agent);
    assert.equal(launch(),main);
    await gate.link(agent);
    const [a,b]=gate.view()[agent].accounts;
    await gate.switchAccount(agent,b.id,{from:a.id});
    const other=cli.profileEnv(agent,env,gate.profile(agent),{create:true});
    assert.equal(launch(),other[key]);
    await gate.switchAccount(agent,a.id,{from:b.id});
    assert.equal(launch(),main);
  }
});

test('이전 버전의 기본 로그인이 풀려도 같은 주소의 별도 로그인이 남아 있으면 그 로그인만 복구한다',async t=>{
  for(const same of [true,false]){
    const {dir,gate,options}=fixture(t);
    await gate.refresh('codex');
    const file=path.join(dir,'gate-codex.json');
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    delete data.primary;
    const profile=crypto.randomUUID();
    data.accounts[0].usageProfile=profile;
    fs.writeFileSync(file,JSON.stringify(data));
    const restored=new OfficialGate({...options,
      probe:async(a,o)=>o.profile===profile?person(same?'first':'someone',36):{state:'signedOut'},
      login:async()=>assert.fail('다시 로그인하지 않는다')});
    await restored.refresh('codex',{usage:true});
    assert.equal(restored.view().codex.accounts.length,1);
    assert.equal(restored.view().codex.selected,data.selected);
    if(same){
      assert.equal(restored.view().codex.state,'ok');
      assert.equal(restored.profile('codex'),profile);
      assert.equal(restored.view().codex.usage.d7,36);
      assert.equal(new OfficialGate(options).profile('codex'),profile);
    }else{
      assert.equal(restored.view().codex.state,'signedOut');
      assert.throws(()=>restored.ticket('codex'));
    }
  }
});

test('계정을 전환하면 모델 목록도 선택한 공식 프로그램의 폴더를 읽는다',async t=>{
  const {ModelCatalog}=await import('../daemon/models.mjs');
  const {AGENTS}=await import('../daemon/agents.mjs');
  const {dir}=fixture(t),calls=[];
  const folder=path.join(dir,'second');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder,'models_cache.json'),JSON.stringify({models:[{slug:'gpt-test',visibility:'list'}]}));
  const catalog=new ModelCatalog({AGENTS:structuredClone(AGENTS),codexHome:env=>env.CODEX_HOME,
    cacheFile:path.join(dir,'scan.json'),env:agent=>{calls.push(agent);return {CODEX_HOME:folder};},
    resolve:()=>null,ask:()=>null,askCodex:()=>null});
  catalog.syncAccounts({claude:{state:'ok',selected:'b'},codex:{state:'ok',selected:'b'}});
  assert.ok(calls.includes('claude') && calls.includes('codex'));
  assert.equal(catalog.AGENTS.codex.models[0].id,'gpt-test');
});

test('별도 계정의 로그인이 실제로 만료돼도 다시 로그인하는 동안 기본 로그인을 덮지 않는다',async t=>{
  const profiles=[];
  const {gate}=fixture(t,{login:async(a,s,o,p)=>{profiles.push(p);return true;}});
  await gate.refresh('claude');
  await gate.link('claude');
  const [a,b]=gate.view().claude.accounts;
  await gate.switchAccount('claude',b.id,{from:a.id});
  gate.report('claude',gate.ticket('claude'),'auth');
  await gate.connect('claude',b.id);
  assert.ok(profiles[1]);
  assert.equal(gate.profile('claude'),profiles[1]);
  assert.equal(gate.view().claude.actual,b.email);
  await gate.switchAccount('claude',a.id,{from:b.id});
  assert.equal(gate.view().claude.actual,a.email);
  assert.equal(gate.profile('claude'),undefined);
});

test('재시작과 조회 실패 때 마지막 수치는 구분해 보이고 전송 허용의 근거로 쓰지 않는다',async t=>{
  let fail=false;
  const {gate,options,dir}=fixture(t,{probe:async(a,o)=>person('first',o.usage&&!fail?42:null)});
  await gate.refresh('claude');
  await gate.pollUsage('claude');
  const timestamp=gate.view().claude.usageAt;
  const restored=new OfficialGate(options);
  assert.throws(()=>restored.ticket('claude'));
  await restored.refresh('claude');
  fail=true;await restored.pollUsage('claude');
  const s=restored.view().claude;
  assert.equal(s.usage,null);
  assert.equal(s.accounts[0].quota.usage.d7,42);
  assert.equal(s.accounts[0].quota.at,timestamp);
  assert.equal(s.accounts[0].quota.cached,true);
  for(const f of fs.readdirSync(dir).filter(n=>n.startsWith('gate-quota-')))
    assert.doesNotMatch(fs.readFileSync(path.join(dir,f),'utf8'),/@|password|access_token/);
  restored.forget('claude',s.selected);
  assert.equal(new OfficialGate(options).view().claude.accounts.length,0);
});

test('클로드 공식 안내의 실제 한도만 읽고 활동 분석의 퍼센트나 비용을 섞지 않는다',()=>{
  const ref=new Date(2026,11,31,20,0).getTime();
  const line='Current week (all models): 59% used · day 4 of 7 · resets Jan 2, 1pm (Asia/Seoul)';
  const data=cli.claudeUsage([line,'Current week (Fable): 86% used · resets Jan 2, 1pm (Asia/Seoul)',
    'Current session: 98.5% used · resets 11:30pm (Asia/Seoul)',"What's contributing to your usage?",
    ' 99% Start fresh', 'Last 24h · 300 requests · 25 sessions'].join('\n'),ref);
  assert.equal(data.d7,41);
  assert.equal(data.h5,1.5);
  assert.equal(data.fable,14);
  if(Intl.DateTimeFormat().resolvedOptions().timeZone==='Asia/Seoul'){
    assert.equal(data.reset7,new Date(2027,0,2,13,0).getTime());
    assert.equal(data.reset5,new Date(2026,11,31,23,30).getTime());
  }
  assert.equal(cli.claudeUsage('Current week (Fable): 90% used').d7,null);
  assert.equal(cli.claudeUsage('Current week (all models): 100% used').d7,0);
  assert.equal(cli.claudeUsage('Current week (all models): 0% used').d7,100);
  assert.equal(cli.claudeUsage('Current week (all models): 128% used\n99% Start fresh'),null);
  assert.equal(cli.claudeUsage('Last 7d · 78 requests · 13 sessions'),null);
});

test('연결 시도를 취소하거나 다른 계정이 응답하면 목록과 원래 선택을 유지한다',async t=>{
  const {gate}=fixture(t);
  const a='codex';
  await gate.refresh(a);
  const ticket=gate.ticket(a);
  const job=gate.link(a);
  gate.cancelLink(a);await job;
  assert.equal(gate.view()[a].accounts.length,1);
  gate.register(a,'third@example.org');
  const target=gate.view()[a].accounts[1];
  await gate.link(a,target.id);
  assert.equal(gate.view()[a].accounts[1].quota.usage,null);
  assert.equal(gate.view()[a].accounts[1].quota.linked,false);
  assert.equal(gate.ticket(a),ticket);
  assert.equal(gate.view()[a].linkProblem,'mismatch');
});

test('재시작 직후에는 선택된 계정의 기록을 잠시 표시하고, 로그인 불일치가 확인되면 즉시 숨긴다',async t=>{
  let name='first';
  const {gate,options}=fixture(t,{probe:async(a,o)=>person(name,o.usage?37:null)});
  await gate.refresh('codex');
  await gate.pollUsage('codex');
  const restored=new OfficialGate(options);
  const before=restored.view().codex;
  assert.equal(before.usage,null);
  assert.equal(before.accounts[0].quota.usage?.d7,37);
  assert.equal(before.accounts[0].quota.cached,true);
  assert.throws(()=>restored.ticket('codex'));
  name='other';await restored.refresh('codex');
  assert.equal(restored.view().codex.state,'mismatch');
  assert.equal(restored.view().codex.accounts[0].quota.usage,null);
});

test('공식 프로그램에서 받은 비율, 모델 묶음과 5시간 및 7일 초기화를 따로 검증한다',async()=>{
  const {validUsage,googleUsage}=await import('../daemon/official-usage.mjs');
  const {parseUsage,headline}=await import('../daemon/agents/antigravity.status.mjs');
  const sample=groups=>parseUsage(JSON.stringify({status:'SUCCESS',command:{data:{groups}}}),{strict:true});
  const group=(name,d7,h5)=>({name,buckets:[{window:'weekly',remaining_fraction:d7},{window:'5h',remaining_fraction:h5}]});
  const u=googleUsage(sample([group('Gemini Models',0.91,0.42),group('Gemini 4 Carbon',0.25,0.2),
    group('Claude and GPT',0.55,0)]),headline);
  assert.deepEqual([u.d7,u.h5],[25,20]);
  assert.ok(!Object.keys(u).some(k=>/other/i.test(k)),'Claude · GPT 몫은 읽지 않는다');
  assert.equal(googleUsage(sample([group('Claude and GPT',0.55,0)]),headline),null,'Claude · GPT 몫을 제미나이 값으로 쓰지 않는다');
  assert.equal(googleUsage(sample([group('Gemini Models',-0.1,1.25)]),headline),null);
  const at=Date.now(),hour=3600_000;
  const input={d7:80,h5:55,reset5:at+hour,fable:90,resetFable:at+2*hour};
  assert.equal(validUsage(input,at,at+hour).h5,null);
  assert.equal(validUsage(input,at,at+2*hour).fable,undefined);
  assert.equal(validUsage(input,at,at+3*hour).d7,80);
  assert.equal(validUsage(input,at,at+168*hour),null);
  assert.equal(validUsage({d7:NaN,h5:-1},at,at),null);
  assert.equal(validUsage(input,at+hour,at),null);
});

test('조회 폴더는 공식 로그인 별로 나누고 다른 프로그램, 잘못된 경로, 기본 설정을 거부한다',t=>{
  const {dir}=fixture(t);
  const env={IRIS_FACE_STATE:dir,CODEX_HOME:'original',CLAUDE_CONFIG_DIR:'original',CODEX_SQLITE_HOME:'original',
    OPENAI_API_KEY:'NO',ANTHROPIC_API_KEY:'NO',CLAUDECODE:'NO'};
  const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
  assert.throws(()=>cli.profileEnv('codex',env,a));
  assert.throws(()=>cli.profileEnv('other',env,a,{create:true}));
  // 안티그래비티는 계정 폴더를 홈으로 받고 로그인을 그 폴더의 파일에 둔다(2026-12-14 — daemon/google-home.mjs). 진짜 홈 폴더를 건드리지 않게 임시 홈을 준다.
  const fakeHome=path.join(dir,'home');
  fs.mkdirSync(path.join(fakeHome,'.gemini','antigravity-cli','brain'),{recursive:true});
  const googleBase={...env,USERPROFILE:fakeHome};
  assert.throws(()=>cli.profileEnv('antigravity',googleBase,a),'만든 적 없는 계정 폴더는 거부한다');
  const g=cli.profileEnv('antigravity',googleBase,a,{create:true});
  assert.equal(g.AGY_CLI_FORCE_FILE_TOKEN_STORAGE,'1');
  assert.ok(g.USERPROFILE.endsWith(path.join('GateProfiles','antigravity',a)));
  assert.ok(fs.lstatSync(path.join(g.USERPROFILE,'.gemini','antigravity-cli','brain')).isSymbolicLink(),'로그인하기 전에 대화 폴더를 이어 둔다');
  assert.ok(!('OPENAI_API_KEY' in g) && !('ANTHROPIC_API_KEY' in g));
  assert.equal(cli.profileEnv('antigravity',googleBase,a).USERPROFILE,g.USERPROFILE);
  for(const bad of ['..','',a+'/'+b,'a@example.org'])assert.throws(()=>cli.profileEnv('codex',env,bad,{create:true}));
  const one=cli.profileEnv('codex',env,a,{create:true}),two=cli.profileEnv('codex',env,b,{create:true});
  assert.notEqual(one.CODEX_HOME,two.CODEX_HOME);
  assert.equal(cli.profileEnv('codex',env,a).CODEX_HOME,one.CODEX_HOME);
  const c=cli.profileEnv('claude',env,a,{create:true});
  assert.notEqual(c.CLAUDE_CONFIG_DIR,one.CODEX_HOME);
  for(const key of ['OPENAI_API_KEY','ANTHROPIC_API_KEY','CODEX_SQLITE_HOME','CLAUDECODE'])assert.equal(one[key],undefined);
  assert.equal(env.CODEX_HOME,'original');
  assert.equal(env.CLAUDE_CONFIG_DIR,'original');
});

test('잠금, 구독 동의와 계정 확인을 조회 전용 로그인도 지킨다',async t=>{
  const {gate,calls}=fixture(t,{locked:true,requireClaudeConsent:true});
  assert.throws(()=>gate.register('antigravity','second@example.org'),e=>e.gateReason==='locked');
  assert.throws(()=>gate.link('claude'),e=>e.gateReason==='unselected');
  await gate.pollUsage();
  assert.equal(calls.length,0);
});
