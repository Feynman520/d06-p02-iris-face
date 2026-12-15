// 로그인 주소와 로그인 결과는 시험용 프로그램에서만 만든다. 실제 브라우저와 계정은 사용하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {subscriptionEnv,program,officialLogin} from '../daemon/official-cli.mjs';

const modulePath='../daemon/claude-login.mjs';
const callback='http://localhost:39573/callback';
const example='https://claude.ai/oauth/authorize?code=true&client_id=sample&response_type=code&redirect_uri='+
  encodeURIComponent(callback)+'&code_challenge=sample-challenge&code_challenge_method=S256&state=sample-state';
const onWindows={skip:process.platform!=='win32'};

test('클로드 공식 로그인 주소만 한 번 받아 시크릿 창으로 보낸다',async()=>{
  const {claudeAddress}=await import(modulePath);
  const compact='https://claude.ai/oauth/authorize?'+'a_-'.repeat(15);
  assert.equal(claudeAddress('If the browser does not open, visit:\n'+compact+'\nPaste code here if prompted > '),compact);
  for(const bad of [compact.slice(0,-1),compact+'a',compact+'&state=other',compact+'#',compact.replace('claude.ai','example.org')])
    assert.equal(claudeAddress(bad+'\n'),null);
  assert.equal(claudeAddress('Open this address:\n\x1b[36m'+example+'\x1b[0m\n'),example);
  assert.equal(claudeAddress(example.slice(0,-1)),null);
  for(const bad of [example.replace('https:','http:'),example.replace('claude.ai','claude.ai.example.org'),
    example.replace('claude.ai','user@claude.ai'),example.replace('claude.ai','claude.ai:4430'),
    example.replace('authorize','other'),example.replace('localhost','example.org'),
    example.replace('39573','70111'),example.replace('callback','wrong'),example.replace('state=','omit='),
    example+'&state=extra',example+'&redirect_uri=other',example+'#data',example.replace('code_challenge=','missing=')])
    assert.equal(claudeAddress(bad+'\n'),null);
});

test('크롬은 시크릿 창, 엣지는 InPrivate 창을 열고 일반 창으로 대신 열지 않는다',onWindows,async()=>{
  const {privateBrowser}=await import(modulePath);
  const env={ProgramFiles:'C:\\Programs','ProgramFiles(x86)':'C:\\Programs (x86)',LOCALAPPDATA:'C:\\Local'};
  const chrome=privateBrowser(env,file=>file.endsWith('chrome.exe')||file.endsWith('msedge.exe'));
  assert.match(chrome.file,/Google\\Chrome\\Application\\chrome.exe$/i);
  assert.ok(chrome.args.includes('--incognito'));
  const edge=privateBrowser(env,file=>file.endsWith('msedge.exe'));
  assert.ok(edge.args.includes('--inprivate'));
  assert.equal(privateBrowser(env,()=>false),null);
});

test('구독 로그인에는 환경 변수에 남은 자동 인증 정보를 전달하지 않는다',()=>{
  assert.deepEqual(subscriptionEnv({CLAUDE_CODE_OAUTH_REFRESH_TOKEN:'unused',CLAUDE_CODE_OAUTH_SCOPES:'unused'}),{});
});

function fake(t,mode='success'){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'iris-claude-window-'));
  const bin=path.join(dir,'claude');
  fs.mkdirSync(bin);
  t.after(()=>{
    assert.equal(path.dirname(dir),os.tmpdir());
    assert.match(path.basename(dir),/^iris-claude-window-[\w-]+$/);
    assert.equal(fs.realpathSync(dir),path.join(fs.realpathSync(os.tmpdir()),path.basename(dir)));
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:80});
  });
  fs.writeFileSync(path.join(bin,'claude.cmd'),'@echo off\r\n"'+process.execPath+'" "%~dp0sample.cjs" %*\r\n');
  fs.writeFileSync(path.join(bin,'sample.cjs'),"("+sample.toString()+")()");
  const env=subscriptionEnv({...process.env,IRIS_FACE_STATE:dir,IRIS_ROOT:dir,
    CLAUDE_CONFIG_DIR:dir,IRIS_TEST_MODE:mode,IRIS_TEST_LINK:example},dir);
  return {dir,env,cmd:program('claude',['auth','login','--claudeai'],env,dir)};
}
function sample(){
  const fs=require('node:fs'),path=require('node:path');
  if(process.argv.slice(2).join(' ')!=='auth login --claudeai')process.exit(13);
  const mode=process.env.IRIS_TEST_MODE;
  if(mode.startsWith('native')){
    // 공식 로그인 도중 보이는 수동 인증 주소는 사용하지 않는다. 시험용 프로그램이 자동 응답을 받는다.
    const http=require('node:http');
    const dest=path.join(process.env.CLAUDE_CONFIG_DIR,'callback.ok');
    const server=http.createServer((req,res)=>{
      if(req.url!=='/callback'){res.writeHead(404);res.end();return;}
      fs.writeFileSync(dest,'ok');
      res.end('ok');server.close();
    });
    server.listen(0,'127.0.0.1',()=>{
      fs.writeFileSync(path.join(process.env.IRIS_ROOT,'pid'),String(process.pid));
      console.log('Open in browser: '+process.env.IRIS_TEST_LINK);
      if(mode==='native-cancel')return;
      if(mode==='native-error')process.exit(2);
      const child=require('node:child_process').spawn(process.execPath,['-e',
        'require("node:http").get("http://127.0.0.1:'+server.address().port+'/callback",res=>res.resume())'],
        {windowsHide:true,stdio:'ignore'});
      child.once('error',()=>process.exit(14));
      child.once('exit',code=>{if(code!==0)process.exit(15);});
    });
    setTimeout(()=>process.exit(16),4000).unref();
    return;
  }
  const other=require('node:child_process').spawnSync(process.execPath,['-e','process.exit(0)'],{windowsHide:true});
  if(other.status===0)process.exit(14);
  const link=process.env.IRIS_TEST_LINK;
  fs.writeFileSync(path.join(process.env.IRIS_ROOT,'pid'),String(process.pid));
  if(mode==='noop')return;
  if(mode==='invalid'){
    process.stdout.write('https://example.org/unexpected\n');
    setTimeout(()=>fs.writeFileSync(path.join(process.env.IRIS_ROOT,'waited-too-long'),'1'),2700);
    return;
  }
  process.stdout.write('Open in browser: '+link.slice(0,-4));
  setTimeout(()=>{
    process.stdout.write(link.slice(-4)+'\n'+link+'\n');
    if(mode!=='success')setInterval(()=>{},1500);
  },35);
}

test('클로드는 공식 프로그램이 직접 인증 결과를 받고 수동 코드나 복사한 주소 없이 완료한다',onWindows,async t=>{
  const {env,dir}=fake(t,'native');
  const profile=crypto.randomUUID();
  const ok=await officialLogin('claude',new AbortController().signal,env,dir,undefined,profile);
  assert.equal(ok,true);
  assert.equal(fs.existsSync(path.join(dir,'callback.ok')),false);
  assert.equal(fs.readFileSync(path.join(dir,'IRIS','GateProfiles','claude',profile,'callback.ok'),'utf8'),'ok');
});

test('공식 로그인 실패와 취소에는 수동 주소를 돌려주지 않고 이번 로그인만 닫는다',onWindows,async t=>{
  for(const mode of ['native-error','native-cancel']){
    const {env,dir}=fake(t,mode);
    const ctl=new AbortController();
    const start=officialLogin('claude',ctl.signal,env,dir);
    if(mode==='native-cancel'){
      const end=Date.now()+3000;
      while(!fs.existsSync(path.join(dir,'pid')) && Date.now()<end)await delay(30);
      assert.ok(fs.existsSync(path.join(dir,'pid')));
      ctl.abort();
    }
    assert.equal(await start,false);
    assert.equal(fs.existsSync(path.join(dir,'callback.ok')),false);
  }
});

test('공식 명령이 일반 창을 따로 열 수 없고, 나뉘거나 반복된 주소도 한 번만 연다',onWindows,async t=>{
  const {loginInPrivate}=await import(modulePath);
  const {cmd,env}=fake(t);
  const addresses=[];
  const result=await loginInPrivate(cmd,env,{open:async url=>addresses.push(url),timeout:4000});
  assert.equal(result,true);
  assert.deepEqual(addresses,[example]);
});

test('사용할 수 없는 주소는 일반 창으로 열거나 전체 로그인 시간까지 기다리지 않는다',onWindows,async t=>{
  const {loginInPrivate}=await import(modulePath);
  const {cmd,env,dir}=fake(t,'invalid');
  let opens=0;
  await assert.rejects(loginInPrivate(cmd,env,{open:async()=>opens++,openingTimeout:1100,timeout:4200}),
    e=>e.code==='IRIS_PRIVATE_BROWSER');
  assert.equal(opens,0);
  assert.ok(!fs.existsSync(path.join(dir,'waited-too-long')));
});

test('취소와 브라우저 실패는 방금 시작한 로그인만 닫고 주소를 노출하지 않는다',onWindows,async t=>{
  const {loginInPrivate}=await import(modulePath);
  for(const mode of ['cancel','fail']){
    const {cmd,env,dir}=fake(t,mode);
    const ctl=new AbortController();
    let opened=0;
    const run=loginInPrivate(cmd,env,{timeout:4000,signal:ctl.signal,open:async()=>{
      opened++;
      if(mode==='fail')throw Error(example);
      ctl.abort();
    }});
    if(mode==='cancel')assert.equal(await run,false);
    else await assert.rejects(run,e=>e.code==='IRIS_PRIVATE_BROWSER' && !e.message.includes('https:'));
    assert.equal(opened,1);
    const pid=Number(fs.readFileSync(path.join(dir,'pid'),'utf8'));
    assert.ok(pid>0);
    const stop=Date.now()+2000;
    const alive=()=>{try{process.kill(pid,0);return true;}catch{return false;}};
    while(alive()&&Date.now()<stop)await delay(30);
    assert.equal(alive(),false);
  }
});
