// 안티그래비티의 첫 화면에서 현재 계정에 표시된 공식 상품명만 읽는다.
// 키 입력, 대화 전송, 작업 폴더 신뢰 승인, 로그인 파일 접근을 하지 않는다.
import {createRequire} from 'node:module';
import {stripVTControlCharacters} from 'node:util';
import {soulRoot} from './paths.mjs';

export function googlePlan(text,email){
  const clean=stripVTControlCharacters(text);
  if(!email || !clean.toLowerCase().split(/\s+/).includes(email.toLowerCase()))return null;
  const label=clean.match(/\((Google AI (?:Pro|Ultra|Plus|Free)|Free)\)/)?.[1];
  return label==='Free'?'Google AI Free':label||null;
}

export function readGooglePlan(file,env,email,signal){
  if((process.platform!=='win32'&&process.platform!=='darwin')||env.IRIS_FACE_STATE||!email||signal?.aborted)return null;
  return new Promise(resolve=>{
    let term,buf='',closed=false;
    function finish(plan=null){
      if(closed)return;
      closed=true;
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      buf='';
      try{term?.kill();}catch{}
      resolve(plan);
    }
    const abort=()=>finish();
    const timer=setTimeout(abort,9000);
    signal?.addEventListener('abort',abort,{once:true});
    try{
      const pty=createRequire(import.meta.url)('node-pty');
      term=pty.spawn(file,['--mode','plan'],{cwd:soulRoot(),env,cols:148,rows:34});
      term.onExit(()=>{term=null;finish();});
      term.onData(chunk=>{
        if(closed)return;
        buf=(buf+chunk).slice(-32768);
        const plan=googlePlan(buf,email);
        if(plan || /Do you trust/i.test(buf))finish(plan);
      });
    }catch{finish();}
  });
}
