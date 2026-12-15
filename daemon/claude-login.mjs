// 클로드가 만든 로그인 주소를 한 번만 전용 창으로 보낸다. 주소와 명령 출력은 저장하거나 화면으로 보내지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {stripVTControlCharacters} from 'node:util';
import {spawn} from 'node:child_process';
import {pythonExe,toolsDir} from './paths.mjs';

const helper=fileURLToPath(new URL('./claude-login.py',import.meta.url));
const browserError=()=>Object.assign(new Error('클로드 로그인 전용 창을 열지 못했습니다.'),{code:'IRIS_PRIVATE_BROWSER'});

export function claudeAddress(text){
  // 끝까지 받은 줄에서만 주소를 찾는다. 주소 뒤의 줄바꿈이 다음 조각에 담기는 경우도 있다.
  for(const line of stripVTControlCharacters(text).split(/[\r\n]/).slice(0,-1)){
    const raw=line.match(/(?:^|\s)(https:\/\/claude\.ai\/oauth\/authorize\?[^\s<>"']+)$/)?.[1];
    if(!raw || raw.length>8192)continue;
    try{
      const u=new URL(raw), params=u.searchParams;
      if(u.origin!=='https://claude.ai'||u.pathname!=='/oauth/authorize'||u.hash||u.username||u.password)continue;
      // 설치된 공식 프로그램은 개별 매개변수 대신 짧은 요청 식별자 하나를 쓰기도 한다.
      if(/^https:\/\/claude\.ai\/oauth\/authorize\?[A-Za-z0-9_-]{45}$/.test(raw))return raw;
      if(['state','code_challenge','redirect_uri','response_type'].some(k=>params.getAll(k).length!==1||!params.get(k)))continue;
      if(params.get('response_type')!=='code'||params.get('code_challenge_method')!=='S256')continue;
      const redirect=params.get('redirect_uri');
      if(!/^http:\/\/(?:localhost|127\.0\.0\.1):[1-9]\d{0,4}\/callback$/.test(redirect) || !new URL(redirect).port)continue;
      return raw;
    }catch{}
  }
  return null;
}

export function privateBrowser(env,exists=fs.existsSync){
  const roots=[env.ProgramFiles,env.ProgramW6432,env['ProgramFiles(x86)'],env.LOCALAPPDATA]
    .filter(root=>root && path.isAbsolute(root));
  for(const [rel,flag] of [['Google/Chrome/Application/chrome.exe','--incognito'],['Microsoft/Edge/Application/msedge.exe','--inprivate']]){
    for(const root of new Set(roots)){
      const file=path.join(root,rel);
      if(exists(file))return {file,args:[flag,'--new-window']};
    }
  }
  return null;
}

function openWindow(url,env){
  const browser=privateBrowser(env);
  if(!browser || env.IRIS_FACE_STATE)throw browserError();
  return new Promise((resolve,reject)=>{
    const child=spawn(browser.file,[...browser.args,url],{env,cwd:os.tmpdir(),stdio:'ignore',detached:true,shell:false});
    child.once('error',()=>reject(browserError()));
    child.once('spawn',()=>{child.unref();resolve();});
  });
}

export async function loginInPrivate(cmd,env,{signal,open=url=>openWindow(url,env),timeout=300000,openingTimeout=20000}={}){
  if(signal?.aborted)return false;
  const bundled=path.join(toolsDir(),'python','python.exe');
  const py=fs.existsSync(bundled)?bundled:pythonExe();
  if(!py || !fs.existsSync(helper))throw browserError();
  const child=spawn(py,['-I','-B','-S',helper,cmd.wrapper||cmd.file],
    {cwd:os.tmpdir(),env,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let opening,failed=false,stopped=false;
  const stop=()=>{
    stopped=true;
    if(child.pid && child.exitCode===null && child.signalCode===null)child.kill();
  };
  const timer=setTimeout(stop,timeout);
  const waiting=setTimeout(()=>{failed=true;stop();},openingTimeout);
  signal?.addEventListener('abort',stop,{once:true});
  for(const pipe of [child.stdout,child.stderr]){
    let buf='';
    pipe.setEncoding('utf8').on('data',part=>{
      if(opening||stopped)return;
      buf=(buf+part).slice(-16384);
      const url=claudeAddress(buf);
      if(!url)return;
      clearTimeout(waiting);
      buf='';
      opening=Promise.resolve().then(()=>{if(!stopped)return open(url);}).catch(()=>{failed=true;stop();});
    });
  }
  try{
    const code=await new Promise(resolve=>{
      child.once('error',()=>resolve(125));
      child.once('close',resolve);
    });
    await opening;
    if(signal?.aborted)return false;
    if(failed || code===125 || (!opening && (code!==0 || !env.IRIS_FACE_STATE)))throw browserError();
    return !stopped && code===0;
  }finally{
    clearTimeout(timer);
    clearTimeout(waiting);
    signal?.removeEventListener('abort',stop);
  }
}
