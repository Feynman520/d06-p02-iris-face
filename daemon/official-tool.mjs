// 별도 도구가 실행되기 직전에 사용자가 선택한 코덱스 계정을 확인한다.
// 읽기만 한다. 계정 이름, 로그인 자료, 공식 프로그램이 출력한 원문은 돌려주지 않는다.
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import { officialStatus } from './official-cli.mjs';
import { gateDirectory,gateMode } from './official-mode.mjs';
import { selectedAccount } from './official-gate.mjs';
import { soulRoot } from './paths.mjs';
export async function toolReady({dir=gateDirectory,probe=officialStatus,env=process.env}={}){
  try{
    if(gateMode(dir)!=='official')return {ok:false,reason:'wrong-mode'};
    const before=selectedAccount(dir,'codex');
    if(!before)return {ok:false,reason:'login-required'};
    if(before.limited)return {ok:false,reason:'limit'};
    const result=await probe('codex',{env:{...env,CODEX_HOME:path.join(soulRoot(),'_agent','codex')},
      profile:before.profile,expectedEmail:before.email});
    const current=selectedAccount(dir,'codex');
    if(current?.limited||current?.revision!==before.revision||current?.profile!==before.profile||
       current?.email!==before.email)return {ok:false,reason:'changed'};
    if(result?.state!=='ok'||result.email!==before.email)return {ok:false,reason:'login-required'};
    return {ok:true,reason:'ok'};
  }catch{return {ok:false,reason:'unavailable'};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const r=await toolReady();
  process.stdout.write(JSON.stringify(r)+'\n');
  process.exitCode=r.ok?0:1;
}
