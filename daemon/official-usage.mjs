// 한도는 남은 비율(0~100)과 초기화 시각(밀리초)으로만 보관한다.
// 로그인 정보, 명령 결과의 원문, 대화, 주소는 여기에 보관하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const percent=n=>Number.isFinite(n)&&n>=0&&n<=100?n:null;
const timestamp=n=>Number.isSafeInteger(n)&&n>0&&n<1e14?n:null;
const HOUR=3600_000;
const windows=[['h5','reset5',5],['d7','reset7',168],['fable','resetFable',168]];

export function validUsage(input,at=Date.now(),now=Date.now()){
  if(!input||!timestamp(at)||at>now+60_000)return null;
  const result={h5:null,d7:null,reset5:null,reset7:null};
  let any=false;
  for(const [key,time,hours] of windows){
    const n=percent(input[key]),reset=timestamp(input[time]);
    if(n===null || (reset && reset<=now) || now-at>=hours*HOUR)continue;
    result[key]=n;
    result[time]=reset;
    any=true;
  }
  return any?result:null;
}

// 보고된 시간대가 PC와 다르거나 날짜를 확정하지 못하면 초기화 시각은 비워 둔다.
function resetTime(line,now,weekly){
  const part=line.match(/\bresets?\s+(?:at\s+)?([^·\n]+)/i)?.[1]?.trim();
  if(!part)return null;
  const m=part.match(/^(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?:\s+\(([^)]+)\))?$/i);
  if(!m || +m[3]<1 || +m[3]>12 || +(m[4]||0)>59 || (weekly&&!m[1]))return null;
  if(m[6] && m[6]!==Intl.DateTimeFormat().resolvedOptions().timeZone)return null;
  const d=new Date(now);
  if(m[1]){
    const month='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(m[1].toLowerCase());
    const year=d.getFullYear()+(d.getMonth()===11&&month===0?1:0);
    d.setFullYear(year,month,+m[2]);
    if(d.getMonth()!==month||d.getDate()!==+m[2])return null;
  }
  d.setHours(+m[3]%12+(m[5].toLowerCase()==='pm'?12:0),+(m[4]||0),0,0);
  if(!m[1]&&+d<now-60_000)d.setDate(d.getDate()+1);
  return +d>now+(weekly?8:1)*24*HOUR?null:+d;
}

// /usage의 활동 분석에도 퍼센트가 있다. 구독의 기간별 한도 행만 채택한다.
export function claudeUsage(text,now=Date.now()){
  const data={};
  for(const line of String(text||'').split(/\r?\n/)){
    const m=line.trim().match(/^Current (session|week(?:\s+\((all models|Fable)\))?)\s*:\s*(\d+(?:\.\d+)?)\s*%\s+(used|left|remaining)\b/i);
    if(!m || percent(Number(m[3]))===null)continue;
    const session=m[1].toLowerCase()==='session',fable=m[2]?.toLowerCase()==='fable';
    const key=session?'h5':fable?'fable':'d7';
    data[key]=m[4].toLowerCase()==='used'?100-Number(m[3]):Number(m[3]);
    data[session?'reset5':fable?'resetFable':'reset7']=resetTime(line,now,!session);
  }
  return validUsage(data,now,now);
}

// 유료 계정에는 Claude · GPT 몫도 함께 오지만 쓰지 않는다(2026-12-15 사용자 지정) — Gemini 몫만 읽는다.
export function googleUsage(overview,headline){
  if(overview?.state!=='ok'||!Array.isArray(overview.groups))return null;
  const groups=overview.groups;
  const main=headline(overview)?.group;
  const other=groups.find(g=>/claude.*gpt|gpt.*claude/i.test(g.name));
  const primary=groups.find(g=>g!==other && g.name===main) || groups.find(g=>/^gemini\b/i.test(g.name));
  const data={};
  for(const b of primary?.buckets||[]){
    if(!['weekly','5h'].includes(b.window)||!Number.isFinite(b.remaining)||b.remaining<0||b.remaining>1)continue;
    const weekly=b.window==='weekly';
    data[weekly?'d7':'h5']=100*b.remaining;
    data[weekly?'reset7':'reset5']=Date.parse(b.reset)||null;
  }
  return validUsage(data);
}

// 사용량과 함께 저장할 수 있는 표시 이름만 고른다. 임의의 문자열을 저장하거나 복원하지 않는다.
const products={
  claude:/^Claude (?:Free|Pro|Max(?: (?:5|20)x)?|Team|Enterprise|Ultra)$/,
  codex:/^ChatGPT (?:Free|Go|Plus|Pro(?: Lite)?|Team|Business|Enterprise|Edu)$/,
  antigravity:/^Google AI (?:Pro|Ultra|Plus|Free)$/,
};
const planLabel=(agent,name)=>typeof name==='string' && products[agent]?.test(name)?name:undefined;

// 계정 선택 파일과 나누어 저장한다. 이 파일은 대화 전송이나 한도 잠금의 판단에 쓰지 않는다.
export class UsageHistory {
  constructor(dir,agent,accounts){
    this.agent=agent;
    this.file=path.join(dir,'gate-quota-'+agent+'.json');
    this.entries=new Map();
    this.updatedAt=0;
    try{
      const data=JSON.parse(fs.readFileSync(this.file,'utf8'));
      if(data?.version!==1||data.agent!==agent)return;
      for(const {id} of accounts){
        const entry=data.accounts?.[id];
        if(!timestamp(entry?.at))continue;
        const usage=validUsage(entry.usage,entry.at);
        const plan=planLabel(agent,entry.plan);
        if(usage||plan)this.entries.set(id,{at:entry.at,usage,plan});
      }
    }catch{/* 이력이 없어도 공식 프로그램에서 새로 확인한다. */}
  }
  remember(id,usage,at,label){
    const clean=validUsage(usage,at);
    if(!id)return;
    const previous=this.entries.get(id);
    const plan=planLabel(this.agent,label)||previous?.plan;
    if(!clean){
      // 로그인만 확인했을 때에는 이전 사용량의 측정 시각을 갱신하지 않는다.
      if(!plan || previous?.plan===plan)return;
      this.entries.set(id,{at:previous?.at||at,usage:previous?.usage||null,plan});
      return this.save();
    }
    this.entries.set(id,{at,usage:clean,plan});
    if(previous&&plan===previous.plan&&at-this.updatedAt<60_000 && JSON.stringify(previous.usage)===JSON.stringify(clean))return;
    this.save();
  }
  forget(id){if(this.entries.delete(id))this.save();}
  plan(id){return this.entries.get(id)?.plan;}
  read(id){
    const saved=this.entries.get(id);
    const usage=saved&&validUsage(saved.usage,saved.at);
    return usage?{usage,at:saved.at}:null;
  }
  save(){
    const tmp=this.file+'.'+randomUUID()+'.tmp';
    try{
      const agent=this.agent;
      const accounts=Object.fromEntries(this.entries);
      fs.mkdirSync(path.dirname(this.file),{recursive:true});
      fs.writeFileSync(tmp,JSON.stringify({version:1,agent,accounts})+'\n',{encoding:'utf8',flag:'wx',mode:0o600});
      fs.renameSync(tmp,this.file);
      this.updatedAt=Date.now();
      this.failed=false;
    }catch{
      this.failed=true;
      try{fs.unlinkSync(tmp);}catch{}
    }
  }
}
