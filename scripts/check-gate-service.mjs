// IRIS-Face · MIT
// 노트북의 설정, 로그인, 대화에 접근하지 않고 창과 계정 선택의 연결을 검사한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import WebSocket from 'ws';
import { setTimeout as wait } from 'node:timers/promises';

const root=fileURLToPath(new URL('../',import.meta.url));
async function availablePort(){
  const reservation=net.createServer();
  reservation.listen(0,'127.0.0.1');
  await once(reservation,'listening');
  const port=reservation.address().port;
  await new Promise(resolve=>reservation.close(resolve));
  assert.ok(port>3458);
  return port;
}
async function until(fn,timeout=20000){
  const limit=Date.now()+timeout;
  do {
    const result=await fn();
    if(result)return result;
    await wait(80);
  }while(Date.now()<limit);
  assert.fail('시험용 창에서 응답이 오지 않았습니다.');
}

function sampleTool(){
  const fs=require('node:fs'), path=require('node:path');
  const [service,...args]=process.argv.slice(2);
  const file=name=>path.join(process.env.IRIS_ROOT,name);
  if(process.env.ANTHROPIC_BASE_URL||process.env.CLAUDE_CODE_OAUTH_TOKEN||process.env.OPENAI_API_KEY)process.exit(11);
  const profile=service==='codex'?process.env.CODEX_HOME:process.env.CLAUDE_CONFIG_DIR;
  const base=path.join(process.env.IRIS_FACE_STATE,'IRIS','GateProfiles',service);
  const separate=profile && path.dirname(profile)===base;
  const account=separate?path.join(profile,'fixture.current'):file(service+'.current');
  const email=fs.existsSync(account)?fs.readFileSync(account,'utf8'):'first@example.org';
  const send=body=>console.log(JSON.stringify(body));
  if(args.includes('login')){
    fs.appendFileSync(file('logins.txt'),service+'\n');
    if(fs.existsSync(file('cancel-test'))){setTimeout(()=>process.exit(1),25000);return;}
    fs.writeFileSync(account,'second@example.org');
    return;
  }
  if(service==='claude' && args.includes('status')){
    fs.appendFileSync(file('checked.txt'),'check\n');
    send({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',email,extra:'PRIVATE_FIXTURE_FIELD'});
  }else if(service==='claude' && args.includes('/usage')){
    if(!args.includes('--safe-mode') || !args.includes('--no-session-persistence'))process.exit(14);
    fs.appendFileSync(file('claude-reads.txt'),'usage\n');
    send({type:'result',subtype:'success',num_turns:0,usage:{input_tokens:0,output_tokens:0},
      result:'Current week (all models): '+(separate?89:59)+'% used\nCurrent week (Fable): 86% used\nPRIVATE_FIXTURE_FIELD'});
  }else if(service==='codex' && args.includes('app-server')){
    if(!args.includes('forced_login_method=chatgpt')||!args.includes('model_provider=openai'))process.exit(12);
    const reader=require('node:readline').createInterface({input:process.stdin});
    reader.on('line',line=>{
      const m=JSON.parse(line);
      if(!m.id)return;
      if(m.method==='account/login/start'){
        if(m.params.type!=='chatgpt')process.exit(13);
        if(fs.existsSync(file('no-address')))return send({id:m.id,error:{code:1,message:'PRIVATE_FIXTURE_FIELD'}});
        fs.appendFileSync(file('logins.txt'),'window\n');
        const loginId='iris-codex-fixture';
        const authUrl='https://auth.openai.com/oauth/authorize?redirect_uri='+encodeURIComponent('http://localhost:1455/auth/callback')+'&state=PRIVATE_FIXTURE_FIELD';
        send({id:m.id,result:{type:'chatgpt',loginId,authUrl}});
        send({method:'account/login/completed',params:{loginId:'unrelated',success:false}});
        if(fs.existsSync(file('exit-instead')))return process.exit(4);
        const until=setInterval(()=>{
          if(!fs.existsSync(file('approve')))return;
          clearInterval(until);
          fs.writeFileSync(account,'second@example.org');
          send({method:'account/login/completed',params:{loginId,success:true,error:null}});
        },40);
        reader.once('close',()=>clearInterval(until));
        return;
      }
      if(m.method==='account/login/cancel'){
        fs.appendFileSync(file('cancelled.txt'),m.params.loginId+'\n');
        return send({id:m.id,result:{status:'canceled'}});
      }
      if(m.method==='account/read'){
        const current=fs.existsSync(account)?fs.readFileSync(account,'utf8'):email;
        return send({id:m.id,result:{account:{type:'chatgpt',email:current}}});
      }
      if(m.method==='account/rateLimits/read'){
        fs.appendFileSync(file('codex-reads.txt'),'usage\n');
        if(fs.existsSync(file('change-on-usage')))fs.writeFileSync(account,'other@example.org');
        if(fs.existsSync(file('unavailable')))return send({id:m.id,error:{code:1,message:'PRIVATE_FIXTURE_FIELD'}});
        const data=JSON.parse(fs.readFileSync(file('quota.json'),'utf8'));
        if(separate)data.secondary.usedPercent=82;
        if(fs.existsSync(file('hold-usage'))){
          fs.writeFileSync(file('reading'),'yes');
          const wait=setInterval(()=>{
            if(!fs.existsSync(file('release-usage')))return;
            clearInterval(wait);
            send({id:m.id,result:{rateLimits:data}});
          },30);
          reader.once('close',()=>clearInterval(wait));
          return;
        }
        return send({id:m.id,result:{rateLimits:data}});
      }
      send({id:m.id,result:{}});
    });
  }
}

async function withTestWindow(t,run,prepare) {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'iris-gate-service-'));
  t.after(async()=>{
    assert.equal(path.dirname(tmp),os.tmpdir());
    assert.match(path.basename(tmp),/^iris-gate-service-[a-z0-9]+$/i);
    assert.equal(fs.realpathSync(tmp),path.join(fs.realpathSync(os.tmpdir()),path.basename(tmp)));
    await fs.promises.rm(tmp,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  });
  const port=await availablePort(), base='http://127.0.0.1:'+port;
  const soul=path.join(tmp,'soul'),state=path.join(tmp,'state'),home=path.join(tmp,'home');
  const activeDir=name=>path.join(soul,'_agent',name);
  for(const dir of [soul,state,home,activeDir('codex'),activeDir('claude'),path.join(tmp,'modules')])
    fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(state,'iris-gate-mode.json'),JSON.stringify({version:1,mode:'official',requireClaudeConsent:true}));
  for(const agent of ['claude','codex']){
    const dir=path.join(activeDir('shared'),'tools',agent);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'sample.cjs'),'('+sampleTool.toString()+')()');
    fs.writeFileSync(path.join(dir,agent+'.cmd'),'@echo off\r\n"'+process.execPath+'" "%~dp0sample.cjs" '+agent+' %*\r\n','utf8');
  }
  const quota=(h5,d7)=>fs.writeFileSync(path.join(soul,'quota.json'),JSON.stringify({
    primary:{windowDurationMins:300,usedPercent:h5},secondary:{windowDurationMins:10080,usedPercent:d7}}));
  quota(75,30);
  prepare?.({soul,state});
  const env={...process.env,IRIS_ROOT:soul,IRIS_FACE_STATE:state,IRIS_FACE_MODULES:path.join(tmp,'modules'),
    IRIS_FACE_PORT:String(port),HOME:home,USERPROFILE:home,LOCALAPPDATA:home,APPDATA:home,CLAUDE_CONFIG_DIR:activeDir('claude'),
    CODEX_HOME:activeDir('codex'),IRIS_FACE_AUTO_RESUME:'0',IRIS_FACE_UPDATE_CHECK:'0',IRIS_FACE_HUB_URL:'',
    IRIS_FACE_FEEDBACK_URL:'',ANTHROPIC_BASE_URL:'http://127.0.0.1:1',OPENAI_API_KEY:'PRIVATE_FIXTURE_FIELD'};
  const api=(op='',body,origin=base)=>fetch(base+'/api/gate'+op,{method:body?'POST':'GET',
    headers:{origin,'X-IRIS-Gate':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,
    signal:AbortSignal.timeout(20000)});
  const stateOf=async()=>(await api()).json();
  const disk=agent=>JSON.parse(fs.readFileSync(path.join(state,'gate-'+agent+'.json'),'utf8'));
  const codex={agent:'codex'};
  // 같은 시험 폴더로 두 번째 창을 시작하면 계정과 잔량이 실제로 복원되는지 확인할 수 있다.
  for(const check of [run].flat()){
    const child=spawn(process.execPath,['daemon/server.mjs'],{env,cwd:root,windowsHide:true,stdio:'ignore'});
    const exit=once(child,'exit');
    try{
      await until(async()=>{
        assert.equal(child.exitCode,null);
        try{const res=await fetch(base+'/api/health',{signal:AbortSignal.timeout(1200)});return (await res.json()).pid===child.pid;}
        catch{return false;}
      });
      const first=await until(async()=>{const d=await stateOf();return d.codex.state==='ok'&&d;});
      await check({base,first,api,stateOf,disk,codex,quota,soul,state});
    }finally{
      if(child.exitCode===null && child.pid)child.kill();
      await exit;
    }
  }
}

test('시작할 때 모델 목록을 읽으면서 로그인이 일치하지 않는 계정에 대화나 설정을 연결하지 않는다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({stateOf,state,disk})=>{
    await until(async()=> (await stateOf()).claude.state==='mismatch');
    const profile=disk('claude').accounts[0].usageProfile;
    const dir=path.join(state,'IRIS','GateProfiles','claude',profile);
    assert.equal(fs.existsSync(path.join(dir,'projects')),false);
    assert.equal(fs.existsSync(path.join(dir,'settings.json')),false);
  },({soul,state})=>{
    const id='20000000-0000-4000-8000-000000000001';
    const profile='30000000-0000-4000-8000-000000000001';
    const dir=path.join(state,'IRIS','GateProfiles','claude',profile);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'fixture.current'),'other@example.org');
    fs.writeFileSync(path.join(soul,'_agent','claude','settings.json'),'{}');
    fs.writeFileSync(path.join(state,'gate-claude.json'),JSON.stringify({version:1,revision:id,selected:id,primary:null,
      subscriptionAllowed:true,initial:false,limited:false,
      accounts:[{id,email:'first@example.org',usageProfile:profile}]}));
  }));

test('계정을 추가한 뒤 시험용 창을 다시 켜면 로그인 없이 자동 확인하고 전체 조회 한 번으로 모두 갱신한다',
  {skip:process.platform!=='win32'},async t=>{
    const agents=['claude','codex'];
    const snapshot={},loginLog=soul=>fs.readFileSync(path.join(soul,'logins.txt'),'utf8');
    let logins;
    const fresh=async stateOf=>until(async()=>{
      const d=await stateOf();
      return agents.every(a=>!d[a].linking && !d[a].refreshing && d[a].accounts.length===3 &&
        d[a].accounts.slice(0,2).every(r=>r.quota.usage && !r.quota.cached)) && d;
    });
    await withTestWindow(t,[
      async({base,api,disk,stateOf,soul,quota})=>{
        const {connectCodex}=await import('../app/electron/codex-window.cjs');
        await until(async()=>{const d=await stateOf();return agents.every(a=>d[a].usageAt);});
        const approve=()=>fs.writeFileSync(path.join(soul,'approve'),'ok');
        assert.equal((await connectCodex(base,null,approve,'link')).status,200);
        assert.equal((await api('/link',{agent:'claude',consent:true,allowClaudeSubscription:true})).status,200);
        await until(async()=>{const d=await stateOf();return agents.every(a=>!d[a].linking && d[a].accounts.length===2);});
        for(const agent of agents){
          assert.equal((await api('/register',{agent,consent:true,email:'old@example.org'})).status,200);
          snapshot[agent]=disk(agent);
        }
        const first=await fresh(stateOf);
        assert.equal(first.codex.usage.d7,70);
        logins=loginLog(soul);
        assert.equal(logins.trim().split('\n').length,2);
        quota(17,36);
      },
      async({api,disk,stateOf,soul,quota})=>{
        const restored=await fresh(stateOf);
        const reads=a=>fs.readFileSync(path.join(soul,a+'-reads.txt'),'utf8').trim().split('\n').length;
        const before=agents.map(reads);
        assert.deepEqual(restored.claude.accounts.map(r=>r.quota.usage?.d7),[41,11,undefined]);
        assert.deepEqual(restored.codex.accounts.map(r=>r.quota.usage?.d7),[64,18,undefined]);
        quota(12,22);
        const response=await api('/refresh',{background:true});
        assert.equal(response.status,200);
        const pending=await response.json();
        assert.ok(agents.every(a=>pending[a].refreshing));
        const updated=await fresh(stateOf);
        assert.deepEqual(updated.codex.accounts.map(r=>r.quota.usage?.d7),[78,18,undefined]);
        assert.deepEqual(agents.map(reads),before.map(n=>n+2));
        for(const a of agents){
          assert.equal(updated[a].accounts[2].quota.issue,'login');
          assert.equal(updated[a].actual,'first@example.org');
          assert.deepEqual(disk(a),snapshot[a]);
        }
        assert.equal(loginLog(soul),logins);
        assert.doesNotMatch(JSON.stringify(updated),/usageProfile|PRIVATE_FIXTURE_FIELD|authUrl|loginId/);
        for(const agent of agents){
          const [a,b]=updated[agent].accounts;
          const select={agent,id:b.id,from:a.id,consent:true};
          assert.equal((await api('/switch',{...select,consent:false})).status,409);
          assert.equal((await api('/switch',select)).status,200);
          assert.equal((await api('/switch',select)).status,409);
          assert.equal(disk(agent).selected,b.id);
          assert.equal((await stateOf())[agent].actual,b.email);
        }
        assert.equal(loginLog(soul),logins);
      },
      async({api,stateOf,soul,state})=>{
        const restored=await fresh(stateOf);
        for(const agent of agents){
          const [a,b]=restored[agent].accounts;
          assert.equal(restored[agent].actual,b.email);
          assert.equal(restored[agent].selected,b.id);
          const folder=agent==='claude'?'projects':'sessions';
          const linked=path.join(state,'IRIS','GateProfiles',agent,snapshot[agent].accounts[1].usageProfile,folder);
          assert.equal(fs.realpathSync(linked),fs.realpathSync(path.join(soul,'_agent',agent,folder)));
          assert.equal((await api('/switch',{agent,id:a.id,from:b.id,consent:true})).status,200);
          assert.equal((await stateOf())[agent].actual,a.email);
        }
        assert.equal(loginLog(soul),logins);
      }
    ],({state})=>{
      const id='30000000-0000-4000-8000-000000000003';
      fs.writeFileSync(path.join(state,'gate-claude.json'),JSON.stringify({version:1,revision:id,selected:id,
        subscriptionAllowed:true,initial:false,limited:false,accounts:[{id,email:'first@example.org'}]}));
    });
  });

test('사용량만 새로고침하는 동안 계정 등록과 현재 선택은 서로 영향을 주지 않는다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({stateOf,api,disk,soul,quota})=>{
    await until(async()=>(await stateOf()).codex.usage?.d7===70);
    const before=disk('codex');
    quota(31,15);
    fs.writeFileSync(path.join(soul,'hold-usage'),'yes');
    const request=api('/refresh',{agent:'codex',background:true}).then(r=>r.json());
    try{
      await until(()=>fs.existsSync(path.join(soul,'reading')));
      const first=await Promise.race([request,wait(1500).then(()=>null)]);
      assert.equal(first?.codex.refreshing,true);
      assert.equal(first.codex.usage.d7,70);
      const entry=await api('/register',{agent:'codex',email:'new@example.org',consent:true});
      assert.equal(entry.status,200);
      assert.equal(disk('codex').revision,before.revision);
      assert.equal((await stateOf()).codex.accounts.length,2);
    }finally{
      fs.writeFileSync(path.join(soul,'release-usage'),'ok');
      await request;
    }
    const current=await until(async()=>{const s=(await stateOf()).codex;return !s.refreshing && s.usage?.d7===85 && s;});
    assert.equal(current.selected,before.selected);
    assert.equal(current.accounts[1].quota.usage,null);
  }));

test('공식 로그인으로 시작할 때 클로드도 클릭 없이 헤더와 대시보드에 같은 주간 잔여량을 보낸다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({base,stateOf,soul})=>{
    const initial=await until(async()=>{const s=(await stateOf()).claude;return s.usageAt && s;},6000);
    const header=await (await fetch(base+'/api/limits')).json();
    assert.equal(initial.usage.d7,41);
    assert.equal(initial.usage.fable,14);
    assert.equal(initial.accounts[0].quota.usage.d7,41);
    assert.equal(Math.round((1-header.anthropic.d7)*100),41);
    assert.equal(header.anthropic.usageAt,initial.usageAt);
    assert.doesNotMatch(JSON.stringify(initial),/PRIVATE_FIXTURE_FIELD/);
    assert.equal(fs.readFileSync(path.join(soul,'claude-reads.txt'),'utf8').trim(),'usage');
  },({state})=>{
    const id='11111111-2222-4333-8444-555555555555';
    fs.writeFileSync(path.join(state,'gate-claude.json'),JSON.stringify({version:1,revision:id,selected:id,
      initial:false,limited:false,subscriptionAllowed:true,accounts:[{id,email:'first@example.org'}]}));
  }));

test('코덱스 사용량은 창을 처음 열 때와 사용 중에 자동으로 갱신되고 두 창이 한 번만 조회한다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({base,stateOf,quota,soul})=>{
    const initial=await until(async()=>{const d=await stateOf();return d.codex.usageAt && d.codex;});
    const reads=()=>fs.readFileSync(path.join(soul,'codex-reads.txt'),'utf8').trim().split('\n').length;
    assert.equal(initial.usage.h5,25);
    assert.equal(initial.usage.d7,70);
    const header=await (await fetch(base+'/api/limits')).json();
    assert.equal(header.codex.usageAt,initial.usageAt);
    assert.ok(Math.abs(header.codex.d7-0.3)<1e-6);
    assert.equal(reads(),1);
    const sockets=[];
    let changes=0;
    try{
      for(let n=0;n<2;n++) {
        const ws=new WebSocket(base.replace('http:','ws:')+'/ws');
        sockets.push(ws);
        ws.on('message',msg=>{if(JSON.parse(msg).type==='gate')changes++;});
        await once(ws,'open');
        ws.send(JSON.stringify({type:'gateVisible',visible:true}));
      }
      quota(81,36);
      const updated=await until(async()=>{
        if (changes<2) return;
        const view=await stateOf();
        return view.codex.usage?.d7===64 && view.codex;
      },36000);
      assert.equal(updated.usage.h5,19);
      assert.equal(updated.selected,initial.selected);
      assert.ok(updated.usageAt>initial.usageAt);
      assert.equal(reads(),2);
      const next=await (await fetch(base+'/api/limits')).json();
      assert.ok(Math.abs(next.codex.d7-0.36)<1e-6);
      assert.equal(fs.existsSync(path.join(soul,'logins.txt')),false);
    }finally{ for(const ws of sockets)ws.terminate(); }
  }));

test('코덱스 사용량 조회 도중 로그인이 바뀌면 성공과 실패 양쪽에서 수치를 지우고 선택을 유지한다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({base,stateOf,api,codex,quota,soul})=>{
    const original=await until(async()=>{const d=await stateOf();return d.codex.usageAt && d.codex;});
    const refresh=async()=>(await (await api('/refresh',codex)).json()).codex;
    const reads=()=>fs.readFileSync(path.join(soul,'codex-reads.txt'),'utf8').trim().split('\n').length;
    quota(100,100);
    fs.writeFileSync(path.join(soul,'change-on-usage'),'yes');
    for(const fail of [false,true]){
      fs.writeFileSync(path.join(soul,'codex.current'),'first@example.org');
      if(fail)fs.writeFileSync(path.join(soul,'unavailable'),'yes');
      const changed=await refresh();
      assert.equal(changed.state,'unknown');
      assert.equal(changed.selected,original.selected);
      assert.equal(changed.usage,null);
      assert.equal(changed.usageAt,null);
      const header=await (await fetch(base+'/api/limits')).json();
      assert.equal(header.codex.d7,null);
      assert.equal(header.codex.blocked,false);
      const count=reads();
      assert.equal((await refresh()).state,'mismatch');
      assert.equal(reads(),count);
    }
  }));

test('코덱스 답변 뒤에 도착한 토큰 수만으로도 창에 새 값을 보내고 예전 대화의 한도는 무시한다',
  {skip:process.platform!=='win32'},async t=>{
    const entry=last=>JSON.stringify({type:'event_msg',payload:{type:'token_count',
      info:{last_token_usage:last,total_token_usage:{input_tokens:5000000},model_context_window:100000},
      rate_limits:{limit_id:'codex',secondary:{used_percent:100,window_minutes:10080}}
    }})+'\n';
    await withTestWindow(t,async({base,stateOf,soul})=>{
      await until(async()=>(await stateOf()).codex.usageAt);
      const startup=await (await fetch(base+'/api/sessions/s7/transcript')).json();
      assert.equal(startup.meta.usage.in,100);
      assert.equal(startup.meta.usage.out,2);
      const ws=new WebSocket(base.replace('http:','ws:')+'/ws');
      let ready=false;
      const updates=[];
      ws.on('message',raw=>{
        const msg=JSON.parse(raw);
        if(msg.id!=='s7')return;
        if(msg.type==='replay')ready=true;
        if(msg.type==='transcript')updates.push(msg);
      });
      try{
        await once(ws,'open');
        ws.send(JSON.stringify({type:'attach',id:'s7'}));
        await until(()=>ready);
        const file=path.join(soul,'test.jsonl');
        fs.appendFileSync(file,entry({input_tokens:12345,output_tokens:3,cached_input_tokens:9000,total_tokens:12348}));
        const fresh=await until(()=>updates.find(m=>m.meta.usage?.in===12345));
        assert.deepEqual(fresh.items,[]);
        assert.deepEqual(fresh.meta.usage,{in:12345,out:3,cacheRead:9000,total:12348});
        fs.appendFileSync(file,entry(null));
        await until(()=>updates.some(m=>m.meta.usage===null));
        const {codex}=await stateOf();
        assert.equal(codex.usage.d7,70);
        assert.equal(codex.state,'ok');
      } finally {ws.terminate();}
    },({soul,state})=>{
      const recordPath=path.join(soul,'test.jsonl');
      fs.writeFileSync(recordPath,entry({input_tokens:100,output_tokens:2,total_tokens:102}));
      fs.writeFileSync(path.join(state,'sessions.json'),JSON.stringify([
        {id:'s7',cwd:soul,agent:'codex',title:'시험용',status:'dead',recordPath}
      ]));
    });
  });

test('코덱스 승인 주소는 공식 사이트에서 이 PC로 돌아오는 주소만 허용한다',async()=>{
  const {loginAddress}=await import('../app/electron/codex-window.cjs');
  const prefix='https://auth.openai.com/oauth/authorize?redirect_uri=';
  const callback='http://localhost:1455/auth/callback';
  const url=prefix+encodeURIComponent(callback);
  assert.equal(loginAddress(url),url);
  for(const raw of [undefined,'',url.replace('https:','http:'),url.replace('auth.openai.com','auth.openai.com.example.org'),
      url.replace('auth.openai.com','x@auth.openai.com'),url.replace('auth.openai.com','auth.openai.com:8443'),
      url+'#details',url+'&redirect_uri='+encodeURIComponent(callback),prefix,
      ...['http://example.org:1455/auth/callback','http://localhost/auth/callback','http://localhost:1455/other',
        callback+'?a=b','http://user@localhost:1455/auth/callback'].map(target=>prefix+encodeURIComponent(target))]){
    assert.equal(loginAddress(raw),null);
  }
});

test('다른 코덱스와 클로드 계정의 한도를 각각 조회해도 기본 계정과 선택은 그대로다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({base,api,stateOf,disk,soul,state})=>{
    const {codexWindowHandler}=await import('../app/electron/codex-window.cjs');
    const headers=await (await fetch(base+'/api/health')).json();
    assert.equal(headers.features.accountUsage,true);
    await until(async()=>{const d=await stateOf();return d.codex.usage?.d7===70 && d.claude.usage?.d7===41;},10000);
    const before={codex:disk('codex'),claude:disk('claude')};
    const add=async(agent,email='second@example.org')=>api('/register',{agent,consent:true,email});
    assert.equal((await api('/register',{agent:'codex',email:'invalid'})).status,409);
    assert.equal((await add('codex')).status,200);
    assert.equal((await add('codex')).status,409);
    assert.equal((await add('codex','bad@example.org>')).status,409);
    const id=disk('codex').accounts[1].id;
    const frame={url:base+'/'},contents={mainFrame:frame},win={webContents:contents,isDestroyed:()=>false};
    const event={sender:contents,senderFrame:frame},opened=[];
    const handler=codexWindowHandler(base+'/',()=>win,async url=>opened.push(new URL(url).origin));
    assert.equal((await handler(event,id,'forget')).status,403);
    // 사용자에게 전환을 묻지 않는 열쇠가 다른 창의 계정 선택을 덮어쓰면 안 된다.
    assert.equal((await handler(event,id,'reauth')).status,409);
    assert.equal((await handler(event,before.codex.selected,'reauth')).status,409);
    assert.equal((await api('/connect',{agent:'claude',consent:true,id:before.claude.selected,sameAccountOnly:true})).status,409);
    assert.equal((await api('/link',{agent:'codex',consent:true,id:before.codex.selected})).status,409);
    assert.deepEqual(opened,[]);
    const start=await handler(event,id,'link');
    assert.equal(start.status,200);
    assert.equal(start.data.codex.linking,true);
    assert.equal(start.data.codex.pending,false);
    assert.deepEqual(opened,['https://auth.openai.com']);
    assert.equal((await handler(event,id,'link')).status,409);
    assert.doesNotMatch(JSON.stringify(start),/PRIVATE_FIXTURE_FIELD|authUrl|loginId/);
    assert.equal((await api('/link',{agent:'claude',consent:true})).status,409);
    assert.equal((await api('/link',{agent:'claude',consent:true,allowClaudeSubscription:true})).status,200);
    fs.writeFileSync(path.join(soul,'approve'),'ok');
    const d=await until(async()=>{const s=await stateOf();return !s.claude.linking&&!s.codex.linking&&s;},10000);
    for(const [a,active,other] of [['codex',70,18],['claude',41,11]]){
      const current=disk(a),list=d[a].accounts;
      assert.equal(current.revision,before[a].revision);
      assert.equal(current.selected,before[a].selected);
      assert.equal(d[a].actual,'first@example.org');
      assert.equal(d[a].usage.d7,active);
      assert.equal(list.length,2);
      assert.deepEqual(list.map(x=>x.quota.usage.d7),[active,other]);
      assert.equal(list[1].quota.linked,true);
      assert.equal(list[1].email,'second@example.org');
      assert.equal(fs.existsSync(path.join(soul,a+'.current')),false);
      assert.doesNotMatch(JSON.stringify(d),/usageProfile|PRIVATE_FIXTURE_FIELD|authUrl|loginId/);
      const history=fs.readFileSync(path.join(state,'gate-quota-'+a+'.json'),'utf8');
      assert.doesNotMatch(history,/@|PRIVATE_FIXTURE_FIELD|loginId/);
      assert.equal(Object.keys(JSON.parse(history).accounts).length,2);
    }
    const row=d.codex.accounts[1];
    const profile=disk('codex').accounts[1].usageProfile;
    fs.writeFileSync(path.join(state,'IRIS','GateProfiles','codex',profile,'fixture.current'),'third@example.org');
    assert.equal((await api('/refresh',{agent:'codex'})).status,200);
    const stale=await until(async()=>{const a=(await stateOf()).codex.accounts[1];return a.quota.issue && a;});
    assert.equal(stale.quota.cached,true);
    assert.equal(stale.quota.usage.d7,18);
    assert.equal(stale.quota.at,row.quota.at);
    assert.equal((await api('/forget',{agent:'codex',id:row.id})).status,200);
    const history=JSON.parse(fs.readFileSync(path.join(state,'gate-quota-codex.json'),'utf8'));
    assert.equal(Object.keys(history.accounts).length,1);
    assert.equal(disk('codex').revision,before.codex.revision);
  },({state})=>{
    const id='20000000-0000-4000-8000-000000000002';
    fs.writeFileSync(path.join(state,'gate-claude.json'),JSON.stringify({version:1,revision:id,selected:id,
      subscriptionAllowed:true,initial:false,limited:false,accounts:[{id,email:'first@example.org'}]}));
  }));

test('코덱스의 기본 로그인 변경은 공식 창을 한 번 열고, 승인과 계정 확인 뒤에만 목록을 바꾼다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({base,stateOf,disk,api,soul,state})=>{
    const {codexWindowHandler}=await import('../app/electron/codex-window.cjs');
    const before=disk('codex').selected;
    const page=await fetch(base+'/api/gate/connect',{method:'POST',
      headers:{origin:base,'X-IRIS-Gate':'1','X-IRIS-Codex-Window':'1','Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
      body:JSON.stringify({agent:'codex',consent:true})});
    assert.equal(page.status,403);
    assert.equal(fs.existsSync(path.join(soul,'logins.txt')),false);
    const opened=[],frame={url:base+'/'},contents={mainFrame:frame};
    const win={webContents:contents,isDestroyed:()=>false};
    const handler=codexWindowHandler(base+'/',()=>win,async url=>{opened.push(new URL(url).origin);});
    const event={sender:contents,senderFrame:frame};
    assert.equal((await handler({...event,senderFrame:{url:base+'/'}},null)).status,403);
    assert.equal((await handler({...event,sender:{}},null)).status,403);
    assert.equal((await handler(event,'-'.repeat(36))).status,403);
    frame.url='https://example.org/';
    assert.equal((await handler(event,null)).status,403);
    frame.url=base+'/';
    assert.equal(fs.existsSync(path.join(soul,'logins.txt')),false);
    // 빈 목록을 보고 있던 창에서 누른 첫 로그인은 먼저 선택된 계정을 덮지 않는다.
    const stale=await handler(event,null,'first');
    assert.equal(stale.status,409);
    assert.equal(stale.data.gateReason,'changed');
    assert.equal(opened.length,0);
    assert.equal(disk('codex').selected,before);
    const start=()=>handler(event,null);
    const response=await start();
    assert.equal(response.status,200);
    assert.ok(response.data.codex.pending);
    assert.deepEqual(opened,['https://auth.openai.com']);
    assert.doesNotMatch(JSON.stringify(response),/PRIVATE_FIXTURE_FIELD|authUrl|loginId|oauth\/authorize/);
    assert.equal(disk('codex').selected,before);
    assert.equal((await start()).status,409);
    assert.equal(opened.length,1);
    assert.doesNotMatch(JSON.stringify(await stateOf()),/PRIVATE_FIXTURE_FIELD|authUrl|loginId/);
    fs.writeFileSync(path.join(soul,'approve'),'ok');
    const after=await until(async()=>{const {codex}=await stateOf();return !codex.pending&&codex;});
    assert.equal(after.state,'ok');
    assert.equal(after.accounts.length,2);
    assert.equal(after.accounts.find(a=>a.id===after.selected)?.email,'second@example.org');
    assert.equal(after.usage.d7,18);
    assert.equal(after.accounts.find(a=>a.id===before).quota.usage.d7,70);
    assert.equal(fs.existsSync(path.join(soul,'codex.current')),false);
    assert.equal(disk('codex').selected,after.selected);
    assert.equal(fs.readFileSync(path.join(soul,'logins.txt'),'utf8'),'window\n');
    assert.equal((await start()).status,200);
    const repeated=await until(async()=>{const {codex}=await stateOf();return !codex.pending&&codex;});
    assert.equal(repeated.accounts.length,2);
    assert.equal(repeated.selected,after.selected);
    assert.equal(repeated.problem,'existing');
    for(const name of fs.readdirSync(state).filter(x=>/^gate-|daemon\.log/.test(x)))
      assert.doesNotMatch(fs.readFileSync(path.join(state,name),'utf8'),/PRIVATE_FIXTURE_FIELD|authUrl|loginId/);
  }));

test('조회 연결 창이 열리지 않거나 지난 취소 신호가 와도 현재 선택과 새 연결을 보호한다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({base,stateOf,disk,soul})=>{
    const {connectCodex}=await import('../app/electron/codex-window.cjs');
    const before=disk('codex');
    const failed=await connectCodex(base,null,async()=>{throw Error('PRIVATE_FIXTURE_FIELD');},'link');
    assert.equal(failed.data.gateReason,'browser');
    await until(async()=>!(await stateOf()).codex.linking);
    assert.equal((await stateOf()).codex.linkProblem,'browser');
    assert.deepEqual(disk('codex'),before);
    const desktop=(op,p={})=>fetch(base+'/api/gate/'+op,{
      method:'POST',headers:{origin:base,'Content-Type':'application/json','X-IRIS-Gate':'1','X-IRIS-Codex-Window':'1'},
      body:JSON.stringify({agent:'codex',consent:true,...p}),signal:AbortSignal.timeout(16000)
    });
    const begin=async()=>{
      const response=await desktop('link');
      assert.equal(response.status,200);
      const {attempt}=await response.json();
      assert.ok(attempt);
      return attempt;
    };
    const previous=await begin();
    assert.equal((await desktop('cancel-link',{attempt:previous})).status,200);
    await until(async()=>!(await stateOf()).codex.linking);
    const current=await begin();
    assert.notEqual(previous,current);
    assert.equal((await desktop('cancel-link',{attempt:previous})).status,409);
    assert.equal((await stateOf()).codex.linking,true);
    fs.writeFileSync(path.join(soul,'approve'),'ok');
    await until(async()=>!(await stateOf()).codex.linking);
    const after=disk('codex');
    assert.equal(after.accounts.length,2);
    assert.equal(after.selected,before.selected);
    assert.equal(after.revision,before.revision);
    assert.equal((await stateOf()).codex.accounts[1].quota.usage.d7,18);
  }));

test('코덱스 브라우저 열기 실패, 취소와 프로그램 중단은 기존 선택을 보존한다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({base,stateOf,disk,api,soul})=>{
    const {connectCodex}=await import('../app/electron/codex-window.cjs');
    const before=disk('codex').selected;
    const failed=await connectCodex(base,null,async()=>{throw Error('PRIVATE_FIXTURE_FIELD');});
    assert.equal(failed.status,409);
    assert.equal(failed.data.gateReason,'browser');
    assert.doesNotMatch(JSON.stringify(failed),/PRIVATE_FIXTURE_FIELD/);
    await until(async()=>!(await stateOf()).codex.pending);
    assert.equal((await stateOf()).codex.problem,'browser');
    assert.equal(fs.readFileSync(path.join(soul,'cancelled.txt'),'utf8'),'iris-codex-fixture\n');
    assert.equal(disk('codex').selected,before);
    const ok=await connectCodex(base,null,async()=>{});
    assert.equal(ok.status,200);
    assert.equal((await api('/cancel',{agent:'codex'})).status,200);
    await until(async()=>!(await stateOf()).codex.pending);
    assert.equal((await stateOf()).codex.problem,'cancelled');
    assert.equal(disk('codex').selected,before);
    fs.writeFileSync(path.join(soul,'exit-instead'),'yes');
    await connectCodex(base,null,async()=>{});
    await until(async()=>!(await stateOf()).codex.pending);
    assert.equal((await stateOf()).codex.problem,'failed');
    assert.equal(disk('codex').selected,before);
    assert.equal(disk('codex').accounts.length,1);
    fs.writeFileSync(path.join(soul,'no-address'),'yes');
    const refused=await connectCodex(base,null,async()=>assert.fail('주소를 못 받으면 브라우저를 열지 않는다'));
    assert.equal(refused.data.gateReason,'loginStart');
    assert.doesNotMatch(JSON.stringify(refused),/PRIVATE_FIXTURE_FIELD/);
    await until(async()=>!(await stateOf()).codex.pending);
    assert.equal(disk('codex').selected,before);
  }));

test('시험용 아이리스에서 직접 선택, 사용량 재확인, 취소, 저장과 이전 기능 폐지를 검증한다',
  {skip:process.platform!=='win32'},t=>withTestWindow(t,async({base,first,api,stateOf,disk,codex,quota,soul,state})=>{
    assert.equal(first.antigravity.state,'locked');
    assert.equal(first.claude.needsConsent,true);
    assert.equal(first.claude.actual,null);
    assert.equal((await api('/connect',{agent:'claude',consent:true},'https://example.org')).status,403);
    assert.equal((await api('/connect',{agent:'claude',consent:true})).status,409);
    assert.equal((await api('/refresh',{})).status,200);
    assert.equal(fs.existsSync(path.join(soul,'checked.txt')),false);
    assert.equal((await api('/connect',{agent:'claude',consent:true,firstAccount:true,allowClaudeSubscription:true})).status,200);
    await until(async()=> (await stateOf()).claude.state==='ok');
    assert.equal(disk('claude').subscriptionAllowed,true);
    assert.equal(disk('claude').accounts[0].email,'second@example.org');
    assert.equal((await api('/connect',{agent:'antigravity',consent:true})).status,409);
    const current=disk('codex').selected;
    quota(100,30);
    const low=await (await api('/refresh',codex)).json();
    assert.equal(low.codex.state,'limit');
    assert.equal(low.codex.usage.h5,0);
    assert.equal(low.codex.usage.d7,70);
    assert.equal(disk('codex').limited,true);
    const limits=await (await fetch(base+'/api/limits')).json();
    assert.equal(limits.codex.blocked,true);
    assert.ok(Math.abs(limits.codex.d7-0.3)<1e-6);
    quota(null,30);
    const denied=await api('/retry',codex);
    assert.equal(denied.status,409);
    assert.equal((await denied.json()).gateReason,'usageUnknown');
    assert.equal(disk('codex').limited,true);
    assert.equal(disk('codex').selected,current);
    quota(5,30);
    assert.equal((await api('/retry',codex)).status,200);
    assert.equal(disk('codex').limited,false);
    assert.equal(disk('codex').selected,current);
    fs.writeFileSync(path.join(soul,'cancel-test'),'hold');
    assert.equal((await api('/connect',{...codex,consent:true})).status,200);
    await until(()=>fs.readFileSync(path.join(soul,'logins.txt'),'utf8').includes('codex'));
    assert.equal((await api('/cancel',codex)).status,200);
    await until(async()=>{
      const {codex:status}=await stateOf();
      return !status.pending && status.problem==='cancelled' && status.state==='ok';
    });
    assert.equal(disk('codex').selected,current);
    fs.writeFileSync(path.join(soul,'codex.current'),'second@example.org');
    const mismatch=await (await api('/refresh',codex)).json();
    assert.equal(mismatch.codex.state,'mismatch');
    assert.equal(disk('codex').selected,current);
    assert.equal((await api('/adopt',{...codex,consent:true,expected:'wrong@example.org'})).status,409);
    assert.equal((await api('/adopt',{...codex,consent:true,expected:'second@example.org'})).status,200);
    await until(async()=> (await stateOf()).codex.state==='ok');
    assert.notEqual(disk('codex').selected,current);
    assert.equal((await api('/forget',{...codex,id:current})).status,200);
    assert.equal(disk('codex').accounts.length,1);
    assert.equal(fs.readFileSync(path.join(soul,'codex.current'),'utf8'),'second@example.org');
    assert.equal((await fetch(base+'/api/auth/renew',{method:'POST',headers:{origin:base}})).status,404);
    for(const name of ['official-gate.js','official-gate.css']){
      const r=await fetch(base+'/app/'+name);
      assert.equal(r.status,200);
      assert.deepEqual(Buffer.from(await r.arrayBuffer()),fs.readFileSync(path.join(root,'app',name)));
    }
    for(const name of fs.readdirSync(state).filter(x=>/^gate-|daemon\.log/.test(x)))
      assert.doesNotMatch(fs.readFileSync(path.join(state,name),'utf8'),/PRIVATE_FIXTURE_FIELD/);
  }));

// 시험 전용 실행 파일로 보내는 명령만 받아 온라인 로그인 없이 계정 전환을 재현한다.
function fakeAgy(){
  const fs=require('node:fs'), path=require('node:path');
  const cp=require('node:child_process'), tool=process.env.IRIS_AGY_EXE;
  const realSpawn=cp.spawn;
  if(!tool.startsWith(process.env.LOCALAPPDATA+path.sep)||fs.readFileSync(tool,'utf8')!=='fixture')throw Error('시험 위치 확인');
  cp.spawn=function(exe,args,opts){
    if(exe!==tool)return realSpawn.call(this,exe,args,opts);
    return realSpawn.call(this,process.execPath,[path.join(process.env.IRIS_ROOT,'agy.cjs'),...args],opts);
  };
  require('node:module').syncBuiltinESMExports();
}
function sampleAgy(){
  const fs=require('node:fs'),path=require('node:path'),args=process.argv.slice(2);
  const current=path.join(process.env.IRIS_ROOT,'agy.active');
  const name=fs.readFileSync(current,'utf8');
  if(args[0]==='login' && args[1]==='--status'){
    if(name==='none'){console.error('Not signed in.');process.exitCode=1;return;}
    console.log('Signed in as '+name+'@example.org (Google OAuth)');
    if(fs.existsSync(current+'.pending')){
      fs.writeFileSync(current,'second');
      fs.unlinkSync(current+'.pending');
    }
  }
  else if(args[0]==='login' && args.length===1){
    fs.appendFileSync(path.join(process.env.IRIS_ROOT,'agy-logins.txt'),'login\n');
    if(name==='first'){
      // 브라우저 승인 직후 명령은 실패를 보고하고 첫 확인에는 옛 주소가 보인다.
      fs.writeFileSync(current+'.pending','1');
      process.exitCode=1;
      return;
    }
    fs.writeFileSync(current,name==='none'?'third':'second');
  }
  else if(args[0]==='logout' && args.length===1){
    fs.appendFileSync(path.join(process.env.IRIS_ROOT,'agy-logins.txt'),'logout\n');
    fs.writeFileSync(current,'none');
  }
  else if(args[0]==='models')console.log('gemini-'+name+'\tExample');
  else if(args.includes('/usage'))console.log(JSON.stringify({status:'SUCCESS',command:{data:{groups:[{
    name:'Carbon',buckets:[{window:'weekly',remaining_fraction:name==='first' ? 0.9 : 0.2}]}]}}}));
  else process.exit(10);
}
test('시험용 창에서 공식 계정을 바꾸면 안티그래비티의 모델 목록과 사용량도 바뀐다',
  {skip:process.platform!=='win32'},async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'iris-profile-'));
  t.after(async()=>{
    assert.equal(path.dirname(tmp),os.tmpdir());
    assert.match(path.basename(tmp),/^iris-profile-[a-z0-9]+$/i);
    assert.equal(fs.realpathSync(tmp),path.join(fs.realpathSync(os.tmpdir()),path.basename(tmp)));
    await fs.promises.rm(tmp,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  });
  const port=await availablePort(), base='http://127.0.0.1:'+port;
  const soul=path.join(tmp,'soul'),state=path.join(tmp,'state'),home=path.join(tmp,'home');
  const claude=path.join(soul,'_agent','claude'),codex=path.join(soul,'_agent','codex');
  const bin=path.join(home,'agy','bin'), tool=path.join(bin,'agy.exe');
  for(const dir of [soul,state,bin,claude,codex,path.join(tmp,'modules')])fs.mkdirSync(dir,{recursive:true});
  // 이 시험은 공식 로그인이 하나뿐인 옛 방식을 본다(윈도우가 아닌 곳의 방식 — 설정 파일로 고른다). 계정마다 폴더를 쓰는 방식은 아래 시험이 본다.
  fs.writeFileSync(path.join(state,'iris-gate-mode.json'),JSON.stringify({version:1,mode:'official',requireClaudeConsent:true,googleProfiles:false}));
  fs.writeFileSync(path.join(state,'iris-keys.json'),JSON.stringify({antigravity:'open'}));
  // 다른 서비스가 실제 실행 파일을 찾지 못하도록 시험용 전달 파일을 둔다.
  for(const name of ['claude','codex']){
    const dir=path.join(soul,'_agent','shared','tools',name);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,name+'.cmd'),'@exit /b 1\r\n');
  }
  fs.writeFileSync(tool,'fixture');
  fs.writeFileSync(path.join(soul,'agy.active'),'first');
  fs.writeFileSync(path.join(soul,'agy.cjs'),'('+sampleAgy.toString()+')()');
  const init=path.join(soul,'mock.cjs');
  fs.writeFileSync(init,'('+fakeAgy.toString()+')()');
  const env={...process.env,IRIS_ROOT:soul,IRIS_FACE_STATE:state,IRIS_FACE_MODULES:path.join(tmp,'modules'),
    IRIS_FACE_PORT:String(port),HOME:home,USERPROFILE:home,LOCALAPPDATA:home,APPDATA:home,CLAUDE_CONFIG_DIR:claude,
    CODEX_HOME:codex,IRIS_FACE_AUTO_RESUME:'0',IRIS_FACE_UPDATE_CHECK:'0',IRIS_FACE_HUB_URL:'',IRIS_FACE_FEEDBACK_URL:'',
    IRIS_AGY_EXE:tool,IRIS_AGY_STATUS_FILE:path.join(tmp,'status.json'),IRIS_GEMINI_DIR:path.join(home,'.gemini'),
    TMP:home,TEMP:home,PATH:path.dirname(process.execPath)+path.delimiter+path.join(process.env.SystemRoot,'System32')};
  const child=spawn(process.execPath,['--require',init,'daemon/server.mjs'],{env,cwd:root,windowsHide:true,stdio:'ignore'});
  const exit=once(child,'exit');
  const request=(url,body)=>fetch(base+url,{method:body?'POST':'GET',headers:{origin:base,'X-IRIS-Gate':'1','Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)});
  try{
    await until(async()=>{
      assert.equal(child.exitCode,null);
      try{return (await (await request('/api/health')).json()).pid===child.pid;}catch{return false;}
    });
    const selected=async name=>until(async()=>{
      const view=(await (await request('/api/gate')).json()).antigravity;
      const models=(await (await request('/api/agents')).json()).antigravity?.models||[];
      return view.state==='ok'&&view.actual===name+'@example.org'&&models.some(m=>!m.disabled && m.id==='gemini-'+name)&&view.selected;
    });
    const first=await selected('first');
    const ready=await until(async()=>{const data=await (await request('/api/gate')).json();return data.antigravity.usage?.d7===90&&data.antigravity;},6000);
    assert.equal(ready.accounts[0].quota.usage.d7,90);
    assert.equal(Math.round((1-(await (await request('/api/limits')).json()).google.d7)*100),90);
    const register={agent:'antigravity',email:'legacy@example.org',consent:true};
    assert.equal((await request('/api/gate/register',register)).status,200);
    assert.equal((await request('/api/gate/link',register)).status,409);
    const registered=(await (await request('/api/gate')).json()).antigravity;
    assert.equal(registered.accounts.length,2);
    assert.equal(registered.selected,first);
    assert.equal(registered.accounts[1].quota.usage,null);
    assert.equal(fs.readFileSync(path.join(soul,'agy.active'),'utf8'),'first');
    assert.equal((await request('/api/gate/forget',{agent:'antigravity',id:registered.accounts[1].id})).status,200);
    // 새 단추는 주소를 보내지 않는다. 공식 로그인에서 확인한 계정만 목록에 들어간다.
    const add={agent:'antigravity',id:null,consent:true};
    assert.equal((await request('/api/gate/connect',{...add,firstAccount:true})).status,409);
    assert.equal((await request('/api/gate/link',{...add,consent:false})).status,409);
    const adding=await request('/api/gate/link',add);
    assert.equal(adding.status,200);
    assert.equal((await adding.json()).antigravity.adding,true);
    const added=await until(async()=>{
      const s=(await (await request('/api/gate')).json()).antigravity;
      return !s.pending && s.state==='mismatch' && s;
    });
    assert.equal(added.accounts.length,2);
    assert.equal(added.problem,null);
    assert.equal(added.linkProblem,'added');
    assert.equal(added.selected,first);
    assert.equal(added.accounts[1].email,'second@example.org');
    assert.equal(added.accounts[1].quota.usage.d7,20);
    assert.equal(added.accounts[0].quota.usage.d7,90);
    assert.equal(added.accounts[0].quota.cached,true);
    assert.equal((await (await request('/api/limits')).json()).google.d7,null);
    assert.equal((await request('/api/gate/adopt',{...add,id:added.accounts[1].id,expected:added.actual})).status,200);
    const second=await selected('second');
    assert.equal(fs.readFileSync(path.join(soul,'agy-logins.txt'),'utf8'),'login\n');
    assert.notEqual(first,second);
    const switched=(await (await request('/api/gate')).json()).antigravity;
    assert.equal(switched.accounts.length,2);
    assert.equal(switched.accounts[0].quota.usage.d7,90);
    assert.equal(switched.accounts[0].quota.cached,true);
    assert.equal(switched.accounts[1].quota.usage.d7,20);
    const status=await (await request('/api/antigravity/status')).json();
    assert.equal(status.groups[0].buckets[0].remaining,0.2);
    const list=fs.readFileSync(path.join(state,'agy-models.json'),'utf8');
    assert.doesNotMatch(list,/@example\.org|gemini-first/);
    assert.equal(JSON.parse(list).account,second);
    // 이미 목록에 있는 계정을 지정해 다시 로그인하는 기존 경로도 유지한다.
    assert.equal((await request('/api/gate/connect',{agent:'antigravity',id:second,consent:true})).status,200);
    assert.equal(await selected('second'),second);
    assert.equal(fs.readFileSync(path.join(soul,'agy-logins.txt'),'utf8'),'login\nlogin\n');
    const retry={...add,expected:'second@example.org',confirmSignOut:true};
    assert.equal((await request('/api/gate/retry-google',retry)).status,409);
    assert.equal((await request('/api/gate/link',add)).status,200);
    await until(async()=>{
      const s=(await (await request('/api/gate')).json()).antigravity;
      return !s.pending && s.linkProblem==='unchanged' && !s.problem;
    });
    for(const bad of [{confirmSignOut:false},{agent:'codex'},{expected:'first@example.org'},{consent:false}])
      assert.equal((await request('/api/gate/retry-google',{...retry,...bad})).status,409);
    assert.equal(fs.readFileSync(path.join(soul,'agy-logins.txt'),'utf8'),'login\nlogin\nlogin\n');
    // 예전 창이 재시도 신호를 보내도 공식 프로그램을 로그아웃시키지 않는다.
    assert.equal((await request('/api/gate/retry-google',retry)).status,409);
    fs.writeFileSync(path.join(soul,'agy.active'),'third');
    assert.equal((await request('/api/gate/link',add)).status,200);
    const recovered=await until(async()=>{
      const s=(await (await request('/api/gate')).json()).antigravity;
      return !s.pending && s.linkProblem==='added' && s;
    });
    assert.equal(recovered.selected,second);
    assert.equal(recovered.actual,'third@example.org');
    assert.equal(recovered.accounts.length,3);
    assert.equal(recovered.state,'mismatch');
    assert.equal(fs.readFileSync(path.join(soul,'agy-logins.txt'),'utf8'),'login\nlogin\nlogin\n');
    assert.equal((await request('/api/gate/forget',{agent:'antigravity',id:second})).status,200);
    assert.equal((await (await request('/api/antigravity/status')).json()).state,'unknown');
  }finally{
    if(child.exitCode===null && child.pid)child.kill();
    await exit;
  }
});

// 계정마다 로그인이 따로인 가짜 공식 프로그램(2026-12-14 "안티그래비티도 한 번 로그인하면 유지").
// 진짜처럼 군다: 로그인을 파일에 두라는 값이 있으면 홈 폴더(USERPROFILE) 아래에서 로그인을 찾고, 없으면 기본 로그인을 쓴다.
function profileAgy(){
  const fs=require('node:fs'),path=require('node:path'),args=process.argv.slice(2);
  const root=process.env.IRIS_ROOT;
  const own=process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE==='1';
  const store=own?path.join(process.env.USERPROFILE,'.gemini','antigravity-cli','auth.json'):path.join(root,'agy.default');
  const read=()=>{try{return fs.readFileSync(store,'utf8');}catch{return '';}};
  fs.appendFileSync(path.join(root,'agy-calls.txt'),(own?'own':'default')+' '+args.join(' ')+'\n');
  const name=read();
  if(args[0]==='login' && args[1]==='--status'){
    if(!name){console.error("Error: not signed in; run 'agy.exe login' to sign in");process.exitCode=1;return;}
    console.log('Signed in as '+name+'@example.org (Google OAuth).');
  }
  else if(args[0]==='login' && args.length===1){
    let next='';try{next=fs.readFileSync(path.join(root,'agy.next'),'utf8');}catch{}
    if(!next){process.exitCode=1;return;}   // 구글이 거절한 경우
    const save=()=>{fs.mkdirSync(path.dirname(store),{recursive:true});fs.writeFileSync(store,next);};
    if(next==='verify'){
      console.error('Your current account is not eligible for Antigravity. Verify your account to continue.');
      process.exitCode=1;return;
    }
    const multiple=next==='third';
    process.stderr.write('https://example.invalid/?state=PRIVATE_FIXTURE_FIELD\nSelect a plan for new@example.org:\n  1. Antigravity Starter Quota\n');
    if(multiple)process.stderr.write('  2. Google AI Pro\n');
    process.stderr.write('Enter plan number (1-'+(multiple?2:1)+', or q to cancel): ');
    const timeout=setTimeout(()=>process.exit(9),8000);
    let data='';
    process.stdin.setEncoding('utf8').on('data',piece=>{
      data+=piece;
      if(!data.includes('\n'))return;
      clearTimeout(timeout);
      if(data!==(multiple?'2\n':'1\n'))process.exit(8);
      save();
      process.exit(0);
    });
  }
  else if(args[0]==='models'){if(!name){process.exitCode=1;return;}console.log('gemini-'+name+'\tExample');}
  else if(args.includes('/usage')){
    if(!name){process.exitCode=1;return;}
    console.log(JSON.stringify({status:'SUCCESS',command:{data:{groups:[{
      name:'Carbon',buckets:[{window:'weekly',remaining_fraction:name==='first' ? 0.9 : 0.2}]}]}}}));
  }
  else process.exit(10);
}
test('시험용 창에서 안티그래비티 계정을 추가해도 기존 로그인이 그대로이고, 전환하면 그 계정의 폴더로 모델 목록과 사용량을 읽는다',
  {skip:process.platform!=='win32'},async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'iris-gprofile-'));
  t.after(async()=>{
    assert.equal(path.dirname(tmp),os.tmpdir());
    assert.match(path.basename(tmp),/^iris-gprofile-[a-z0-9]+$/i);
    await fs.promises.rm(tmp,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  });
  const port=await availablePort(), base='http://127.0.0.1:'+port;
  const soul=path.join(tmp,'soul'),state=path.join(tmp,'state'),home=path.join(tmp,'home');
  const claude=path.join(soul,'_agent','claude'),codex=path.join(soul,'_agent','codex');
  const bin=path.join(home,'agy','bin'), tool=path.join(bin,'agy.exe');
  const gemini=path.join(home,'.gemini');
  for(const dir of [soul,state,bin,claude,codex,path.join(tmp,'modules'),path.join(gemini,'antigravity-cli','brain','talk1')])fs.mkdirSync(dir,{recursive:true});
  // 설정 파일에 따로 적지 않으면 윈도우에서는 계정마다 폴더를 쓴다
  fs.writeFileSync(path.join(state,'iris-gate-mode.json'),JSON.stringify({version:1,mode:'official',requireClaudeConsent:true}));
  fs.writeFileSync(path.join(state,'iris-keys.json'),JSON.stringify({antigravity:'open'}));
  for(const name of ['claude','codex']){
    const dir=path.join(soul,'_agent','shared','tools',name);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,name+'.cmd'),'@exit /b 1\r\n');
  }
  fs.writeFileSync(tool,'fixture');
  fs.writeFileSync(path.join(soul,'agy.default'),'first');
  fs.writeFileSync(path.join(soul,'agy.cjs'),'('+profileAgy.toString()+')()');
  const init=path.join(soul,'mock.cjs');
  fs.writeFileSync(init,'('+fakeAgy.toString()+')()');
  const env={...process.env,IRIS_ROOT:soul,IRIS_FACE_STATE:state,IRIS_FACE_MODULES:path.join(tmp,'modules'),
    IRIS_FACE_PORT:String(port),HOME:home,USERPROFILE:home,LOCALAPPDATA:home,APPDATA:home,CLAUDE_CONFIG_DIR:claude,
    CODEX_HOME:codex,IRIS_FACE_AUTO_RESUME:'0',IRIS_FACE_UPDATE_CHECK:'0',IRIS_FACE_HUB_URL:'',IRIS_FACE_FEEDBACK_URL:'',
    IRIS_AGY_EXE:tool,IRIS_AGY_STATUS_FILE:path.join(tmp,'status.json'),IRIS_GEMINI_DIR:gemini,
    TMP:home,TEMP:home,PATH:path.dirname(process.execPath)+path.delimiter+path.join(process.env.SystemRoot,'System32')};
  const child=spawn(process.execPath,['--require',init,'daemon/server.mjs'],{env,cwd:root,windowsHide:true,stdio:'ignore'});
  const exit=once(child,'exit');
  const request=(url,body)=>fetch(base+url,{method:body?'POST':'GET',headers:{origin:base,'X-IRIS-Gate':'1','Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)});
  const gate=async()=>(await (await request('/api/gate')).json()).antigravity;
  const models=async()=>((await (await request('/api/agents')).json()).antigravity?.models||[]).filter(m=>!m.disabled).map(m=>m.id);
  try{
    await until(async()=>{
      assert.equal(child.exitCode,null);
      try{return (await (await request('/api/health')).json()).pid===child.pid;}catch{return false;}
    });
    const start=await until(async()=>{const s=await gate();return s.state==='ok' && s.actual==='first@example.org' && s.selected && s;});
    const first=start.selected;
    assert.equal(start.oneLogin,undefined,'계정마다 폴더를 쓰는 방식이다');
    await until(async()=>(await models()).includes('gemini-first'));
    // ── 추가: 새 계정 폴더에서 로그인한다. 기본 로그인과 대화 계정은 그대로다.
    fs.writeFileSync(path.join(soul,'agy.next'),'second');
    assert.equal((await request('/api/gate/link',{agent:'antigravity',id:null,consent:true})).status,200);
    const added=await until(async()=>{const s=await gate();return !s.linking && !s.pending && s.accounts.length===2 && s;});
    assert.equal(added.selected,first);
    assert.equal(added.state,'ok');
    assert.equal(added.actual,'first@example.org','기존 로그인이 풀리지 않았다');
    assert.equal(added.linkProblem,null);
    const second=added.accounts.find(a=>a.id!==first);
    assert.equal(second.email,'second@example.org');
    assert.equal(second.quota.linked,true);
    assert.equal(second.quota.usage.d7,20);
    assert.equal(fs.readFileSync(path.join(soul,'agy.default'),'utf8'),'first','기본 로그인을 건드리지 않았다');
    const profiles=path.join(state,'IRIS','GateProfiles','antigravity');
    const folders=fs.readdirSync(profiles);
    assert.equal(folders.length,1);
    const cli=path.join(profiles,folders[0],'.gemini','antigravity-cli');
    assert.equal(fs.readFileSync(path.join(cli,'auth.json'),'utf8'),'second','로그인은 그 계정의 폴더에 있다');
    assert.ok(fs.lstatSync(path.join(cli,'brain')).isSymbolicLink(),'대화 기록은 진짜 자리로 이어져 있다');
    assert.ok(fs.existsSync(path.join(cli,'brain','talk1')));
    assert.deepEqual(await models(),['gemini-first'],'추가만으로 모델 목록이 바뀌지 않는다');
    // ── 전환: 다시 로그인하지 않고 그 계정의 폴더로 읽는다
    const loginsBefore=fs.readFileSync(path.join(soul,'agy-calls.txt'),'utf8').split('\n').filter(l=>/ login$/.test(l)).length;
    assert.equal((await request('/api/gate/switch',{agent:'antigravity',id:second.id,from:first,consent:true})).status,200);
    const switched=await until(async()=>{const s=await gate();return s.state==='ok' && s.selected===second.id && s.actual==='second@example.org' && s.usage?.d7===20 && s;});
    await until(async()=>(await models()).includes('gemini-second'));
    assert.deepEqual(await models(),['gemini-second']);
    assert.equal(Math.round((1-(await (await request('/api/limits')).json()).google.d7)*100),20);
    assert.equal(switched.accounts.find(a=>a.id===first).quota.linked,true);
    // ── 되돌아가도 처음 계정의 로그인이 살아 있다
    assert.equal((await request('/api/gate/switch',{agent:'antigravity',id:first,from:second.id,consent:true})).status,200);
    await until(async()=>{const s=await gate();return s.state==='ok' && s.selected===first && s.actual==='first@example.org';});
    await until(async()=>(await models()).includes('gemini-first'));
    const calls=fs.readFileSync(path.join(soul,'agy-calls.txt'),'utf8').split('\n');
    assert.equal(calls.filter(l=>/ login$/.test(l)).length,loginsBefore,'전환에는 로그인 명령을 쓰지 않았다');
    assert.ok(calls.some(l=>l==='own models') && calls.some(l=>l==='default models'),'모델 목록을 고른 계정의 폴더로 읽었다');
    // 실패와 추가 계정 확인을 구별한다.
    fs.rmSync(path.join(soul,'agy.next'));
    assert.equal((await request('/api/gate/link',{agent:'antigravity',id:null,consent:true})).status,200);
    const refused=await until(async()=>{const s=await gate();return !s.linking && s.linkProblem && s;});
    assert.equal(refused.linkProblem,'stopped');
    assert.equal(refused.accounts.length,2);
    assert.equal(refused.selected,first);
    assert.equal(refused.state,'ok');
    const link=()=>request('/api/gate/link',{agent:'antigravity',id:null,consent:true});
    const choose=(id,consent=true)=>request('/api/gate/select-plan',{agent:'antigravity',id,consent});
    fs.writeFileSync(path.join(soul,'agy.next'),'verify');
    assert.equal((await link()).status,200);
    await until(async()=>{const s=await gate();return !s.linking && s.linkProblem==='googleVerify';});
    fs.writeFileSync(path.join(soul,'agy.next'),'third');
    assert.equal((await link()).status,200);
    const getMenu=()=>until(async()=>{const s=await gate();return s.linking && s.planOptions;});
    const menu=await getMenu();
    assert.deepEqual(menu.map(o=>o.label),['Antigravity Starter Quota','Google AI Pro']);
    assert.doesNotMatch(JSON.stringify(await gate()),/PRIVATE_FIXTURE_FIELD|new@example|example\.invalid/);
    assert.equal((await choose(menu[1].id,false)).status,409);
    assert.equal((await choose('2\n')).status,409);
    assert.equal((await request('/api/gate/cancel-link',{agent:'antigravity'})).status,200);
    await until(async()=>!(await gate()).linking);
    assert.equal((await link()).status,200);
    const fresh=await getMenu();
    assert.equal((await choose(menu[1].id)).status,409,'취소한 창의 단추는 무효');
    assert.equal((await choose(fresh[1].id)).status,200);
    assert.equal((await choose(fresh[1].id)).status,409,'같은 답을 다시 보내지 않는다');
    const done=await until(async()=>{const s=await gate();return !s.linking && s.accounts.length===3 && s;});
    assert.equal(done.selected,first);
    assert.equal(done.planOptions,undefined);
    for(const name of fs.readdirSync(state).filter(n=>/^gate-|daemon\.log/.test(n)))
      assert.doesNotMatch(fs.readFileSync(path.join(state,name),'utf8'),/PRIVATE_FIXTURE_FIELD|new@example|example\.invalid/);
  }finally{
    if(child.exitCode===null && child.pid)child.kill();
    await exit;
  }
});
