// 안티그래비티 공식 로그인 프로그램과의 짧은 대화. 구글 로그인과 저장은 공식 프로그램이 담당한다.
// 로그인 주소나 계정 주소는 전달하지 않는다. 현재 줄과 방금 읽은 요금제 목록만 잠깐 보관한다.
import {stripVTControlCharacters} from 'node:util';

const header=/^Select a plan(?: for [^@\s<>]+@[^@\s<>]+)?:$/i;
const input=/^Enter plan number \(1-([1-9]\d?), or q to cancel\):$/i;
const starter='Antigravity Starter Quota';

export function watchGoogleLogin(child,{onPlans,onIssue}={},stop){
  // 표준 출력과 오류 출력은 서로 다른 순서로 도착한다. 완성되지 않은 글은 통로마다 따로 모은다.
  const partial=new Map();
  let plans=null, closed=false, waiting=null, answered=false, issue='';
  function clear(){
    if(!waiting)return;
    waiting=null;
    onPlans?.(null);
  }
  function fail(code){
    if(closed)return;
    issue=code;
    stop();
  }
  function ask(count){
    const labels=plans;
    plans=null;
    if(answered || waiting)return;
    if(!labels || count!==labels.length)return fail('googlePlan');
    const reply=number=>{
      if(closed || waiting!==reply || !Number.isInteger(number) || number<1 || number>count ||
         !child.stdin.writable || child.killed || child.exitCode!=null)return false;
      answered=true;
      clear();
      try{child.stdin.write(String(number)+'\n');return true;}
      catch{fail('googlePlan');return false;}
    };
    waiting=reply;
    // 번호가 하나여도 다른 상품이라면 사용자가 고른다. 같은 시도에서 두 번 답하지 않는다.
    if(count===1 && labels[0]===starter){
      if(!reply(1))fail('googlePlan');
    }else if(onPlans)onPlans(labels,reply);
    else fail('googlePlan');
  }
  function line(value){
    if(!value || closed)return;
    if(/not eligible for Antigravity|verify your account to continue/i.test(value))issue='googleVerify';
    else if(/(?:failed|unable) to open (?:the |your )?browser/i.test(value))issue='googleBrowser';
    if(header.test(value)){
      plans=[];
      return;
    }
    if(/^Waiting for sign-in to complete\.\.\.$/i.test(value))return;
    const prompt=input.exec(value);
    if(prompt){ask(Number(prompt[1]));return;}
    if(/^Enter plan number\b/i.test(value))return fail('googlePlan');
    if(!plans)return;
    // 설명, 주소, 제어 문자, 긴 식별자나 번호가 섞이면 어떤 항목도 추측해 고르지 않는다.
    const row=/^([1-9]\d?)\.\s+([\p{L}\p{N}][\p{L}\p{M}\p{N} ._+&()/-]{0,95})$/u.exec(value);
    if(!row || Number(row[1])!==plans.length+1 || /[\w-]{32,}|(?:https?|www)\b|(?:token|code_challenge|state)[=_]/i.test(row[2]))plans=null;
    else plans.push(row[2]);
  }
  const clean=s=>stripVTControlCharacters(s).trim();
  function read(chunk){
    if(closed)return;
    const rows=((partial.get(this)||'')+chunk).split(/[\r\n]/);
    const pending=rows.pop();
    partial.delete(this);
    for(const row of rows)line(clean(row));
    if(closed || !pending)return;
    // 번호를 묻는 줄에는 끝에 줄바꿈이 없다. 잘려서 온 글과 색상 표식도 다 모인 뒤에만 처리한다.
    if(pending.length>4096){plans=null;return;}
    const tail=clean(pending);
    if(input.test(tail) || /^Enter plan number\b.*:$/i.test(tail)){
      line(tail);
    }else partial.set(this,pending);
  }
  for(const stream of [child.stdout,child.stderr])stream.setEncoding('utf8').on('data',read);
  child.stdin.on('error',()=>fail('googlePlan'));
  return (code,timeout=false)=>{
    if(closed)return;
    for(const value of partial.values())line(clean(value));
    closed=true;
    for(const stream of [child.stdout,child.stderr])stream.off('data',read);
    clear();
    partial.clear();plans=null;
    if(code!==0 && (issue||timeout))onIssue?.(issue||'googleTimeout');
  };
}
