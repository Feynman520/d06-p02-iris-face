// IRIS 안에서 같은 대화를 다시 열 때만 쓰는 설정이다. 공식 프로그램의 로그인은 계정마다 따로 둔다.
import fs from 'node:fs';
import path from 'node:path';
import { profileEnv } from './official-cli.mjs';
import { soulRoot } from './paths.mjs';
import { prepareGoogleHome, HOME_VAR } from './google-home.mjs';

// 로그인 파일이나 상위 폴더 전체를 공유하지 않는다. 이 PC의 대화와 사용자가 설정한 도구만 이어 쓴다.
const common={
  claude:{key:'CLAUDE_CONFIG_DIR',history:['projects'],dirs:['scripts','skills','plugins','output-styles','tools'],
    files:['CLAUDE.md','settings.json']},
  codex:{key:'CODEX_HOME',history:['sessions','archived_sessions'],dirs:['skills','plugins','generated_images','rules'],
    files:['AGENTS.md','config.toml','hooks.json']},
};
function entry(file){
  try{return fs.lstatSync(file);}catch(err){if(err.code!=='ENOENT')throw err;}
}
function shareDir(root,dir,name,required){
  const source=path.join(root,name),target=path.join(dir,name);
  if(required && !entry(source))fs.mkdirSync(source,{recursive:true,mode:0o700});
  if(!entry(source)?.isDirectory()){
    if(required)throw Error('대화 폴더를 확인하지 못했습니다.');
    return;
  }
  const existing=entry(target);
  if(!existing){
    fs.symlinkSync(source,target,process.platform==='win32'?'junction':'dir');
  }else if(!required && existing.isDirectory() && !existing.isSymbolicLink()){
    // 공식 프로그램이 이미 만든 도구 폴더에는 덮어쓰지 않는다.
    return;
  }
  if(fs.realpathSync(target)!==fs.realpathSync(source))
    throw Error('기존 대화나 도구 폴더의 위치가 다릅니다. 원본을 보존했습니다.');
}
export function conversationEnv(agent,base,profile){
  if(profile===undefined)return base;
  if(agent==='antigravity'){
    // 계정 폴더를 홈으로 준다. 대화 기록 · 지침 · 훅과 진짜 홈 폴더의 맨 위를 이어 붙인 것을 띄울 때마다 다시 맞춘다(google-home.mjs).
    const env=profileEnv(agent,base,profile);
    try{prepareGoogleHome(env[HOME_VAR],base);}
    catch{throw Error('기존 대화나 도구 폴더의 위치가 다릅니다. 원본을 보존했습니다.');}
    return env;
  }
  const env=profileEnv(agent,base,profile);
  const spec=common[agent],dir=env[spec.key];
  const root=base[spec.key]||path.join(soulRoot(),'_agent',agent);
  if(!path.isAbsolute(root) || !fs.statSync(root).isDirectory() ||
     fs.realpathSync(root)===fs.realpathSync(dir))throw Error('기본 폴더를 확인하지 못했습니다.');
  for(const name of spec.history)shareDir(root,dir,name,true);
  for(const name of spec.dirs)shareDir(root,dir,name,false);
  for(const name of spec.files){
    const source=path.join(root,name),target=path.join(dir,name);
    if(!entry(source)?.isFile())continue;
    const existing=entry(target);
    if(existing){
      if(!existing.isFile() || existing.isSymbolicLink())throw Error('설정 파일의 위치를 확인하지 못했습니다.');
      continue;
    }
    // 같은 디스크에서는 설정을 고칠 때 다른 계정에도 반영되도록 같은 파일을 가리킨다.
    try{fs.linkSync(source,target);}catch(err){
      if(err.code!=='EXDEV')throw err;
      fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);
    }
  }
  if(agent==='codex')env.CODEX_SQLITE_HOME=base.CODEX_SQLITE_HOME||root;
  return env;
}
