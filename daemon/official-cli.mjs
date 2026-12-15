// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 로그인과 통신은 설치된 공식 프로그램이 맡는다. 로그인 파일, 브라우저 주소, 로그인 결과 원문을 보관하지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { toolsDir as defaultToolsDir } from './paths.mjs';
import { claudeUsage,googleUsage } from './official-usage.mjs';
import {readGooglePlan} from './google-plan.mjs';
import {watchGoogleLogin} from './google-login.mjs';
import {googleProfileEnv,prepareGoogleHome} from './google-home.mjs';
import {directCommand,which,agyPathMac,realHomeMac} from './mac.mjs';
export {claudeUsage};

export const SERVICES = Object.freeze(['claude', 'codex', 'antigravity']);
export const profileId = id => typeof id==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);
// 추가 로그인은 공식 프로그램 전용 폴더로 고정한다. 현재 대화의 설정이나 로그인 파일을 복사하지 않는다.
export function profileEnv(agent,base,id,{create=false}={}){
  if(!profileId(id)||!SERVICES.includes(agent))throw Error('사용량을 확인할 계정을 찾지 못했습니다.');
  // 맥의 앱 자료 자리는 ~/Library/Application Support 다(윈도우의 LOCALAPPDATA 에 해당). 홈 폴더는 HOME 이 바뀐 환경에서도 진짜 자리로 읽는다.
  const root=base.IRIS_FACE_STATE||base.LOCALAPPDATA||
    (process.platform==='darwin'?path.join(realHomeMac(),'Library','Application Support'):path.join(os.homedir(),'.local','share'));
  if(!path.isAbsolute(root))throw Error('계정 폴더를 확인할 수 없습니다.');
  let dir=root;
  for(const part of ['IRIS','GateProfiles',agent,id]){
    dir=path.join(dir,part);
    if(create && !fs.existsSync(dir))fs.mkdirSync(dir,{mode:0o700});
    const stat=fs.lstatSync(dir);
    if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('계정 폴더를 확인할 수 없습니다.');
  }
  // 안티그래비티에는 계정 폴더를 정하는 옵션이 없다. 홈 폴더를 그 계정의 폴더로 주고 로그인을 그 폴더의 파일에 두게 한다(google-home.mjs).
  // 로그인하기 전에 대화 폴더를 진짜 자리로 이어 둔다 — 공식 프로그램이 먼저 자기 폴더를 만들면 계정마다 대화가 갈라진다.
  if(agent==='antigravity'){
    if(create)prepareGoogleHome(dir,base);
    return googleProfileEnv(subscriptionEnv(base),dir);
  }
  const key=agent==='claude'?'CLAUDE_CONFIG_DIR':'CODEX_HOME';
  const env=subscriptionEnv(base);
  for(const k of Object.keys(env))if([key,'CODEX_SQLITE_HOME','CLAUDECODE','CLAUDE_PID'].includes(k.toUpperCase()))delete env[k];
  env[key]=dir;
  return env;
}
export const CODEX_OPTIONS = Object.freeze(['-c', 'model_provider=openai', '-c', 'forced_login_method=chatgpt']);
const names = { claude:'claude', codex:'codex', antigravity:'agy' };
const disallowed = /^(?:ANTHROPIC_(?:BASE_URL|API_KEY|AUTH_TOKEN|CUSTOM_HEADERS|FOUNDRY_.+)|CLAUDE_CODE_(?:OAUTH_(?:TOKEN(?:_FD)?|REFRESH_TOKEN|SCOPES)|USE_(?:BEDROCK|VERTEX|FOUNDRY|MANTLE)|API_KEY_HELPER_TTL_MS)|IRIS_LONGKEY_FILE|TEAMCLAUDE.*|OPENAI_(?:API_KEY|BASE_URL|API_BASE|API_HOST|ORGANIZATION|PROJECT)|CODEX_(?:API_KEY|ACCESS_TOKEN|HOME_OVERRIDE)|CHATGPT_BASE_URL|CLOUD_CODE_URL|GEMINI_API_KEY|GOOGLE_(?:API_KEY|GENAI_USE_VERTEXAI|CLOUD_PROJECT|CLOUD_LOCATION)|ANTIGRAVITY_API_KEY)$/i;
const isProgramFile = (f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } };
export function subscriptionEnv(base, tools=defaultToolsDir()) {
  const clean=Object.fromEntries(Object.entries(base).filter(([key]) => !disallowed.test(key)));
  // 옛 설치기의 명령 전달자는 중계기 주소를 다시 넣는다. 공식 프로그램이 든 폴더를 먼저 사용한다.
  const pk=Object.keys(clean).find(k=>k.toLowerCase()==='path');
  if(pk && process.platform==='win32' && (clean.CLAUDE_CONFIG_DIR || clean.CODEX_HOME)) {
    const folders=['claude','codex'].filter(k=>fs.existsSync(path.join(tools,k,k+'.cmd'))).map(k=>path.join(tools,k));
    if (folders.length) clean[pk]=[...folders,...clean[pk].split(path.delimiter).filter(p=>!folders.includes(p))].join(path.delimiter);
  }
  // 맥도 같다: 명령 전달자(shims)는 설정 폴더를 기본 자리로 다시 적으므로, 계정 폴더를 받은 실행은 공식 프로그램이 든 폴더를 먼저 본다.
  if(pk && process.platform!=='win32' && (clean.CLAUDE_CONFIG_DIR || clean.CODEX_HOME)) {
    const folders=['claude','codex'].filter(k=>isProgramFile(path.join(tools,k,k))).map(k=>path.join(tools,k));
    if (folders.length) clean[pk]=[...folders,...clean[pk].split(path.delimiter).filter(p=>!folders.includes(p))].join(path.delimiter);
  }
  return clean;
}
export function emailOf(input) {
  if (typeof input !== 'string' || input.length > 254 || !/^[^\s@\p{C}<>]+@[^\s@\p{C}<>]+$/u.test(input)) return null;
  return input.toLowerCase();
}
// 공식 프로그램이 알려 준 상품명만 표시한다. 조직 이름, 주소, 한도와 모델로 구독제를 추측하지 않는다.
const plans={
  claude:{free:'Free',pro:'Pro',max:'Max',team:'Team',enterprise:'Enterprise',ultra:'Ultra'},
  codex:{free:'Free',go:'Go',plus:'Plus',pro:'Pro',prolite:'Pro Lite',pro_lite:'Pro Lite',
    team:'Team',business:'Business',enterprise:'Enterprise',edu:'Edu'},
};
function subscriptionPlan(agent,account){
  const raw=agent==='claude'?account.subscriptionType:account.planType;
  const key=typeof raw==='string'?raw.trim().toLowerCase():'';
  if(!Object.hasOwn(plans[agent],key))return;
  if(agent==='claude' && key==='max'){
    const size=typeof account.planTier==='string' && /^max_(5x|20x)$/i.exec(account.planTier);
    if(size)return 'Claude Max '+size[1].toLowerCase();
  }
  return (agent==='claude'?'Claude ':'ChatGPT ')+plans[agent][key];
}
export function parseIdentity(agent, value) {
  let email,plan;
  if (agent === 'claude') {
    if (!value?.loggedIn) return { state:'signedOut' };
    if (value.authMethod !== 'claude.ai' || (value.apiProvider && value.apiProvider !== 'firstParty'))
      return { state:'unsupported' };
    email = value.email;
    plan=subscriptionPlan(agent,value);
  } else if (agent === 'codex') {
    if (!value?.account) return { state:'signedOut' };
    if (value.account.type !== 'chatgpt') return { state:'unsupported' };
    email = value.account.email;
    plan=subscriptionPlan(agent,value.account);
  } else if (agent === 'antigravity') {
    const match = String(value).trim().match(/^Signed in as ([^\s<>]+@[^\s<>]+) \(Google OAuth\)\.?$/i);
    if (!match) return { state:/not signed in|not logged in/i.test(value) ? 'signedOut' : 'unsupported' };
    email = match[1];
  }
  return emailOf(email) ? { state:'ok', email:emailOf(email),...(plan?{plan}:{}) } : { state:'unknown' };
}

export function codexUsage(value) {
  const out = { h5:null, d7:null, reset5:null, reset7:null };
  const limits = value?.rateLimitsByLimitId;
  const q = limits?.codex || value?.rateLimits;
  // 구버전은 limitId를 생략한다. 별도 한도만 보고된 경우 출처가 없는 값은 쓰지 않는다.
  if (!limits?.codex && limits && Object.keys(limits).length && q?.limitId!=='codex') return out;
  if (q?.limitId!=null && q.limitId!=='codex') return out;
  for (const w of [q?.primary,q?.secondary]) {
    if (!w || !Number.isFinite(w.usedPercent) || w.usedPercent<0 || w.usedPercent>100) continue;
    const week = w.windowDurationMins === 10080;
    if (!week && w.windowDurationMins !== 300) continue;
    out[week ? 'd7' : 'h5'] = Math.max(0, Math.min(100,100 - w.usedPercent));
    if (Number.isSafeInteger(w.resetsAt) && w.resetsAt > 0 && w.resetsAt < 1e11) out[week ? 'reset7' : 'reset5'] = w.resetsAt * 1000;
  }
  return out;
}

// Windows의 설치기는 버전별 실행 파일을 고르는 cmd를 둔다. 사용자 입력은 명령줄에 넣지 않는다.
export function program(agent, args, env, tools=defaultToolsDir()) {
  if (!SERVICES.includes(agent)) throw new Error('지원하지 않는 서비스입니다.');
  const name = names[agent];
  if (process.platform !== 'win32') {
    // 설치 패키지가 놓은 공식 프로그램을 먼저 쓴다(명령 전달자를 거치면 계정 폴더가 기본 자리로 바뀐다). 없으면 PATH 에서 찾는다.
    // 안티그래비티는 싣지 않는다 — 사용자가 공식 방법으로 설치한 자리(~/.local/bin/agy)를 먼저 본다.
    if (agent === 'antigravity') return {file:agyPathMac(env)||name,args};
    const bundled = path.join(tools,name,name);
    return {file:isProgramFile(bundled) ? bundled : which(name,env)||name,args};
  }
  const bin = agent === 'antigravity' ? path.join(env.LOCALAPPDATA || path.join(os.homedir(),'AppData','Local'), 'agy','bin','agy.exe') : path.join(tools,name,name+'.cmd');
  if (fs.existsSync(bin)) {
    if (!bin.endsWith('.cmd')) return {file:bin,args};
    if (!args.every(x=>/^[a-z0-9_.:/=-]+$/i.test(x))) throw new Error('지원하지 않는 프로그램 인수입니다.');
    return {file:'cmd.exe',wrapper:bin,args:['/d','/s','/c','"'+['"'+bin+'"',...args].join(' ')+'"'],windowsVerbatimArguments:true};
  }
  // 작업 폴더의 실행 파일을 잘못 고르지 않도록 시스템에서 설치한 위치를 먼저 찾는다.
  const local = agent === 'claude' ? path.join(os.homedir(),'.local','bin','claude.exe') :
    agent === 'codex' ? path.join(env.LOCALAPPDATA || path.join(os.homedir(),'AppData','Local'),'Programs','OpenAI','Codex','bin','codex.exe') : bin;
  if (fs.existsSync(local)) return {file:local,args};
  const search = Object.entries(env).find(([k]) => k.toUpperCase()==='PATH')?.[1] || '';
  const file = search.split(path.delimiter).filter(d=>path.isAbsolute(d)).map(d=>path.join(d,name+'.exe')).find(f=>fs.existsSync(f));
  if (!file) throw Object.assign(new Error('프로그램이 설치되지 않았습니다.'), {code:'ENOENT'});
  return {file,args};
}
// 세션을 여는 명령도 로그인 상태를 확인한 것과 같은 실행 파일을 사용한다.
export function sessionProgram(cmd,agent,env) {
  // 맥: 윈도우 꼴 명령(cmd.exe /c 이름 …)을 가상 터미널에 넘기기 직전에 직접 실행 꼴로 바꾼다(mac.mjs). 윈도우 길은 그대로다.
  if(process.platform!=='win32')return directCommand(cmd,env);
  if(agent==='antigravity')return cmd;
  if(cmd.args[0]!=='/c'||cmd.args[1]!==agent)throw new Error('실행 명령을 확인하지 못했습니다.');
  const args=cmd.args.slice(2);
  const resolved=program(agent,[],env);
  if(resolved.windowsVerbatimArguments) {
    env.NoDefaultCurrentDirectoryInExePath='1';
    // 동봉한 cmd의 폴더는 subscriptionEnv에서 PATH 맨 앞에 배치했다.
    return {...cmd,args:['/d',...cmd.args]};
  }
  return {...cmd,file:resolved.file,args};
}
function launch(agent, args, base, stdio, tools) {
  const env = subscriptionEnv(base,tools);
  const { file, args: argv, windowsVerbatimArguments } = program(agent,args,env,tools);
  return spawn(file,argv,{env,cwd:os.tmpdir(),stdio,windowsHide:true,windowsVerbatimArguments});
}
// 이 함수에서 띄운 자식만 닫는다. 다른 로그인 창과 실행 중인 대화는 건드리지 않는다.
function stopChild(proc) {
  if (!proc?.pid || proc.exitCode != null || proc.signalCode != null) return;
  if (process.platform === 'win32' && /(?:cmd|powershell)\.exe$/i.test(proc.spawnfile)) {
    const kill=spawn('taskkill',['/PID',String(proc.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
    kill.on('error',()=>{ try{proc.kill();}catch{} });
  } else { try { proc.kill(); } catch {} }
}
function run(agent, args, env, { login=false, signal, tools, google }={}) {
  return new Promise((resolve,reject)=>{
    if (signal?.aborted) return reject(new Error('취소했습니다.'));
    // 브라우저는 공식 프로그램이 한 번만 연다. 로그인 전후에 별도 터미널 창을 만들지 않는다.
    const agy=login && agent==='antigravity' && args.length===1 && args[0]==='login';
    const child=launch(agent,args,env,agy?['pipe','pipe','pipe']:login?['pipe','ignore','ignore']:['ignore','pipe','pipe'],tools);
    let out='',done=false,stopping=false,timedOut=false;
    const abort=()=>{if(!done && !stopping){stopping=true;stopChild(child);}};
    const timer=setTimeout(()=>{timedOut=true;abort();},login ? 5*60_000 : args.includes('/usage') ? 22_000 : 12_000);
    signal?.addEventListener('abort',abort,{once:true});
    const endLogin=agy?watchGoogleLogin(child,google,abort):null;
    const finish=(code,err)=>{
      if(done)return; done=true; clearTimeout(timer); signal?.removeEventListener('abort',abort);
      if(stopping)code=-1;
      endLogin?.(code,timedOut);
      if(err) reject(err); else resolve({code,out});
    };
    const read=chunk=>{ if(out.length<262144) out+=chunk; };
    if(!login) {
      child.stdout.setEncoding('utf8').on('data',read);
      child.stderr.setEncoding('utf8').on('data',agent==='antigravity'&&args.includes('--status')?read:()=>{});
    }
    child.once('error',err=>finish(-1,err)); child.once('close',code=>finish(code));
  });
}
export function officialLogin(agent, signal, env=process.env, tools, openCodex,profile,google) {
  if(profile!==undefined)env=profileEnv(agent,env,profile,{create:true});
  if(agent==='codex' && openCodex) {
    // 로그인 주소는 이 요청을 보낸 데스크톱 창에 한 번만 전달한다.
    // 브라우저의 승인 결과와 로그인 정보 저장은 코덱스가 담당한다.
    return withCodex(env,async(rpc,waitForLogin)=>{
      const start=await rpc('account/login/start',{type:'chatgpt'});
      if(start?.type!=='chatgpt'||typeof start.loginId!=='string'||!start.loginId||
         typeof start.authUrl!=='string'||signal?.aborted)return false;
      return waitForLogin(start.loginId,()=>openCodex(start.authUrl));
    },{tools,signal});
  }
  const args=agent==='claude'?['auth','login','--claudeai']:agent==='codex'?[...CODEX_OPTIONS,'login']:['login'];
  // 클로드도 브라우저 실행과 승인 결과 수신을 공식 프로그램에 맡긴다.
  // 화면에 출력되는 수동 인증 주소를 다시 열지 않고 승인이나 취소까지 입력을 열어 둔다.
  return run(agent,args,env,{login:true,signal,tools,google}).then(r=>!signal?.aborted && r.code===0);
}

// 코덱스의 응답 원문이나 오류를 화면과 로그로 보내지 않는다.
export async function withCodex(env, fn, { timeoutMs=15000,tools,signal }={}) {
  if(signal?.aborted)throw new Error('취소했습니다.');
  const child=launch('codex',[...CODEX_OPTIONS,'app-server','--listen','stdio://'],env,['pipe','pipe','ignore'],tools);
  const input=createInterface({input:child.stdout,crlfDelay:Infinity});
  const pending=new Map();
  let seq=0,closed=false,login=null;
  const fail=(err)=>{
    closed=true;
    login?.resolve(false);login=null;
    for(const {reject} of pending.values()) reject(err);
    pending.clear();
  };
  const ended=()=>fail(new Error('코덱스 연결을 확인하지 못했습니다.'));
  child.on('error',fail);child.stdin.on('error',ended);child.once('exit',ended);input.on('error',ended);
  const notify=obj=>child.stdin.write(JSON.stringify(obj)+'\n');
  input.on('line',line=>{
    let msg; try{msg=JSON.parse(line);}catch{return;}
    if(login && msg?.method==='account/login/completed' && msg.params?.loginId===login.id) {
      login.resolve(msg.params.success===true);login=null;return;
    }
    if(!msg || typeof msg!=='object')return;
    if(msg.method || !pending.has(msg.id))return;
    const job=pending.get(msg.id);pending.delete(msg.id);
    if(msg.error)job.reject(new Error('코덱스에서 요청을 완료하지 못했습니다.'));
    else job.resolve(msg.result);
  });
  const rpc=(method,params)=>new Promise((resolve,reject)=>{
    if(closed)return reject(new Error('연결이 끝났습니다.'));
    const id=++seq; pending.set(id,{resolve,reject});notify({id,method,params});
  });
  const cancel=()=>{
    if (login && !closed && child.stdin.writable) {
      notify({id:++seq,method:'account/login/cancel',params:{loginId:login.id}});
    }
    ended();
  };
  let timer=setTimeout(()=>{ended();stopChild(child);},timeoutMs);
  signal?.addEventListener('abort',cancel,{once:true});
  const waitForLogin=(id,show)=>new Promise(resolve=>{
    if(closed || signal?.aborted || login)return resolve(false);
    clearTimeout(timer);
    timer=setTimeout(cancel,5*60_000);
    login={id,resolve};
    show();
  });
  try{
    await rpc('initialize',{clientInfo:{name:'iris_gate',title:'IRIS Gate',version:'1.0.0'},capabilities:{experimentalApi:false}});
    notify({method:'initialized'});
    return await fn(rpc,waitForLogin);
  }finally{
    signal?.removeEventListener('abort',cancel);
    clearTimeout(timer);input.close();child.stdin.end();child.stdout.resume();
    const closeTimer=setTimeout(()=>stopChild(child),1800);closeTimer.unref();
    child.once('close',()=>clearTimeout(closeTimer));
  }
}
// 공식 프로그램의 내장 명령만 호출한다. 문답이 발생한 결과나 진단 문구는 받지 않는다.
async function readClaudeQuota(env,tools,signal){
  const args=['--safe-mode','--strict-mcp-config','--no-session-persistence','-p',
    '--output-format','stream-json','--verbose','--max-turns','1','/usage'];
  const result=await run('claude',args,env,{tools,signal});
  if(result.code!==0)return null;
  for(const line of result.out.split(/\r?\n/)){
    let item;
    try{item=JSON.parse(line);}catch{continue;}
    if(item.type!=='result'||item.subtype!=='success'||item.is_error||item.num_turns!==0 ||
       item.usage?.input_tokens || item.usage?.output_tokens || typeof item.result!=='string')continue;
    return claudeUsage(item.result);
  }
  return null;
}

export async function officialStatus(agent, { env=process.env, usage=false,tools,expectedEmail,profile,signal,readPlan=false }={}) {
  try {
    if(profile!==undefined){
      try{env=profileEnv(agent,env,profile);}
      catch(err){
        // 저장된 로그인 폴더가 없을 때 기본 계정으로 대신 확인하지 않는다.
        return {state:err?.code==='ENOENT'?'signedOut':'unknown'};
      }
    }
    if(agent==='codex') return await withCodex(env,async rpc=>{
      const identity=parseIdentity(agent,await rpc('account/read',{refreshToken:false}));
      if(usage && identity.state==='ok' && (!expectedEmail || identity.email===expectedEmail)) {
        let limits=null;
        try {limits=codexUsage(await rpc('account/rateLimits/read',{}));}catch{}
        // 사용량을 받지 못했더라도 그사이 로그인한 계정이 달라졌는지 확인한다.
        const after=parseIdentity(agent,await rpc('account/read',{refreshToken:false}));
        if(after.state!=='ok' || after.email!==identity.email) return {state:'unknown'};
        if(limits)identity.usage=limits;
      }
      return identity;
    },{tools,signal});
    const readLogin=async()=>{
      const r=await run(agent,agent==='claude'?['auth','status','--json']:['login','--status'],env,{tools,signal});
      if(r.code!==0 && r.code!==1)return {state:'unknown'};
      const login=parseIdentity(agent,agent==='claude'?JSON.parse(r.out):r.out);
      return r.code===0||login.state!=='ok'?login:{state:'unknown'};
    };
    const identity=await readLogin();
    if(usage && identity.state==='ok' && (!expectedEmail || identity.email===expectedEmail)){
      try {
        if(agent==='claude')identity.usage=await readClaudeQuota(env,tools,signal);
        else {
          const {parseUsage,headline}=await import('./agents/antigravity.status.mjs');
          const u=await run(agent,['--print','/usage','--output-format','json'],env,{tools,signal});
          if(u.code===0){
            const detail=parseUsage(u.out,{code:u.code,strict:true});
            identity.usage=googleUsage(detail,headline);
            if(identity.usage)identity.overview=detail;
            if(readPlan && identity.usage){
              const plan=await readGooglePlan(program(agent,[],env,tools).file,subscriptionEnv(env,tools),identity.email,signal);
              if(plan)identity.plan=plan;
            }
          }
        }
      } catch {}
      const after=await readLogin();
      if(after.state!=='ok'||after.email!==identity.email)return {state:'unknown'};
    }
    return identity;
  }catch(err){return {state:err?.code==='ENOENT'?'missing':'unknown'};}
}
