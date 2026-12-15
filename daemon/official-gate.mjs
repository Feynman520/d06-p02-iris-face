// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 사용자 선택과 공식 로그인은 따로 확인한다. 계정이 서로 다르면 보내지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { SERVICES, emailOf, officialStatus, officialLogin, profileId as validId } from './official-cli.mjs';
import { UsageHistory,validUsage } from './official-usage.mjs';

const service = agent => {
  if (!SERVICES.includes(agent)) throw new Error('지원하지 않는 서비스입니다.');
  return agent;
};
const blank = () => ({ selected:null, primary:null, revision:randomUUID(), accounts:[], initial:true, limited:false });
// 기본 로그인은 한 개다. 이전 버전에서는 항상 선택한 계정이 그 자리를 썼다.
// undefined = 기본 로그인, null = 주소만 저장, UUID = 공식 프로그램이 관리하는 별도 로그인.
function loginProfile(data,id) {
  if(!id || id===data.primary)return undefined;
  return data.accounts.find(a=>a.id===id)?.usageProfile || null;
}
function changeSelection(data,id,accounts=data.accounts){
  const current=data.selected===id;
  const next=accounts.find(a=>a.id===id);
  const hold=current?(data.limited?data.limitedWindows||[]:null):next?.hold;
  return {...data,selected:id,revision:randomUUID(),initial:false,limited:!!hold,
    limitedWindows:hold?.length?hold:undefined,
    accounts:accounts.map(a=>{
      if(a.id===id)return {...a,hold:undefined};
      if(a.id===data.selected)return {...a,hold:data.limited?(data.limitedWindows||[]):undefined};
      return a;
    })};
}
const messages={
  pending:'계정 연결을 확인하는 중입니다. 작성한 내용은 그대로 두세요.',
  locked:'안티그래비티는 아직 열리지 않았습니다.',
  unsupported:'구독 계정으로 로그인해 주세요. 별도 사용료가 드는 연결은 사용할 수 없습니다.',
  missing:'공식 프로그램을 찾지 못했습니다. 설치 상태를 확인해 주세요.',
  signedOut:'공식 프로그램에서 다시 로그인해 주세요.',
  mismatch:'로그인한 계정과 선택한 계정이 달라 요청을 멈췄습니다. 계정을 다시 확인해 주세요.',
  unselected:'IRIS Gate에서 사용할 계정을 선택해 주세요.',
  unknown:'공식 프로그램에서 현재 계정을 확인하지 못했습니다.',
  limit:'현재 계정의 사용 한도에 도달했습니다. 한도가 회복될 때까지 기다리거나 다른 계정을 직접 선택해 주세요.',
  usageUnknown:'다 쓴 한도가 다시 채워졌는지 확인하지 못했습니다. 잠금을 유지합니다. 잠시 뒤 다시 확인해 주세요.',
  auth:'로그인이 만료되었습니다. 공식 프로그램에서 다시 로그인해 주세요.',
  damaged:'IRIS Gate의 설정이나 계정 목록을 읽지 못했습니다. 원본을 보존했습니다. 연결 설정을 확인한 뒤 다시 시작해 주세요.',
  save:'계정 선택을 저장하지 못해 요청을 멈췄습니다.',
  changed:'계정이 변경되었습니다. 연결을 다시 확인해 주세요.',
  loginStart:'코덱스에서 로그인 주소를 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  busy:'이 서비스에서 진행 중인 작업을 마친 뒤 계정을 변경해 주세요.',
  address:'추가할 계정의 이메일 주소를 확인해 주세요.',
  duplicate:'이미 목록에 있는 계정입니다.',
  profile:'이 계정은 먼저 한 번 로그인해 주세요.',
  folder:'기존 대화 폴더를 연결할 수 없어 계정을 바꾸지 않았습니다. 대화 기록은 그대로입니다.',
};
export function gateError(code) {
  return Object.assign(new Error(messages[code] || messages.unknown), {code:'IRIS_GATE', gateReason:code});
}
function readSelection(filename) {
  let obj;
  try { obj=JSON.parse(fs.readFileSync(filename,'utf8')); }
  catch(err) { if(err.code==='ENOENT')return blank(); return null; }
  if(obj?.version!==1 || !validId(obj.revision) || !Array.isArray(obj.accounts) || typeof obj.initial!=='boolean' ||
     typeof obj.limited!=='boolean' || obj.accounts.some(a=>!validId(a?.id)|| !emailOf(a.email)) ||
     new Set(obj.accounts.map(a=>a.id)).size!==obj.accounts.length ||
     new Set(obj.accounts.map(a=>emailOf(a.email))).size!==obj.accounts.length ||
     (obj.selected!==null&&!obj.accounts.some(a=>a.id===obj.selected))) return null;
  if(obj.limitedWindows!==undefined && (!Array.isArray(obj.limitedWindows) ||
     obj.limitedWindows.some(w=>w!=='h5' && w!=='d7'))) return null;
  const primary=obj.primary===undefined?obj.selected:obj.primary;
  if(primary!==null && !obj.accounts.some(a=>a.id===primary))return null;
  const profiles=obj.accounts.map(a=>a.usageProfile).filter(validId);
  if(profiles.length!==new Set(profiles).size || obj.accounts.some(a=>a.hold!==undefined &&
    (!Array.isArray(a.hold)||a.hold.some(w=>w!=='h5'&&w!=='d7'))))return null;
  if(obj.selected && obj.selected!==primary && !validId(obj.accounts.find(a=>a.id===obj.selected)?.usageProfile))return null;
  return { revision:obj.revision, primary, selected:obj.selected, limited:obj.limited, initial:obj.initial && !obj.accounts.length,
    ...(obj.limited && obj.limitedWindows?.length?{limitedWindows:[...new Set(obj.limitedWindows)]}:{}),
    ...(obj.subscriptionAllowed===true && obj.selected ? {subscriptionAllowed:true}:{}),
    accounts:obj.accounts.map(a=>({id:a.id,email:emailOf(a.email),
      ...(a.hold?{hold:[...new Set(a.hold)]}:{}),
      ...(validId(a.usageProfile)?{usageProfile:a.usageProfile}:{})})) };
}
export function selectedAccount(dir,agent){
  const data=readSelection(path.join(dir,'gate-'+service(agent)+'.json'));
  const row=data?.accounts.find(a=>a.id===data.selected);
  const profile=row && loginProfile(data,row.id);
  return row?{email:row.email,revision:data.revision,limited:data.limited,...(profile?{profile}:{})}:null;
}
const quotaWindows=['h5','d7'];
const resetKeys={h5:'reset5',d7:'reset7'};
function currentQuota(usage,w) {
  const reset=usage?.[resetKeys[w]];
  return usage?.[w]!=null && (!reset || reset>Date.now());
}

export function identifyFailure(text) {
  const line=String(text||'').replace(/[’‘]/g,"'").replace(/\s+/g,' ').toLowerCase();
  if(/context (?:window|length).{0,36}(?:exceeded|full|limit|too (?:long|large))|prompt is too long|대화가 너무 (?:길|깁)/.test(line))return 'context';
  if(/(?:login|authentication|session|access token) (?:has )?expired|please (?:log in|run \/login|sign in) again|not logged in|로그인이 만료/.test(line))return 'auth';
  if(/(?:you(?:'ve| have)? (?:hit|reached)|exceeded (?:your|the)) (?:your |the )?(?:\d+[- ]hour |weekly |monthly |current )?(?:usage |rate |spending )?(?:limit|quota)|(?:rate limit|usage limit|quota) (?:exceeded|reached|exhausted)|usage_limit_reached|(?:사용량|사용) 한도에 도달/.test(line))return 'limit';
  return null;
}

export class OfficialGate {
  constructor({dir, locked=false, disabledByConfig=false, requireClaudeConsent=false, probe=officialStatus, prepareProfile,
    login=(a,signal,open,profile,google)=>officialLogin(a,signal,process.env,undefined,open,profile,google), changed=()=>{}, busy=()=>false,
    googleProfiles=false}) {
    // 안티그래비티의 로그인을 계정마다 따로 두는가(2026-12-14 사용자 요청 "안티그래비티도 한 번 로그인하면 유지").
    // 참 = 클로드 · 코덱스와 같은 길(계정마다 폴더 — google-home.mjs). 거짓 = 옛 방식(공식 로그인이 하나뿐이라 새 계정을 추가하면 로그인이 그 계정으로 바뀐다).
    // 계정 폴더를 줄 수 없는 곳(윈도우가 아닌 곳)과 옛 방식의 검사는 거짓으로 둔다.
    this.googleProfiles=googleProfiles===true;
    this.requireClaudeConsent=requireClaudeConsent;
    this.prepareProfile=prepareProfile;
    this.probe=probe;this.login=login;this.changed=changed;this.busy=busy;
    this.slots=new Map();
    for(const agent of SERVICES){
      const file=path.join(dir,'gate-'+agent+'.json');
      const disabled=locked && agent==='antigravity';
      const data=disabled?blank():disabledByConfig?null:readSelection(file);
      this.slots.set(agent,{agent,file,data,state:disabled?'locked':!data?'damaged':'unknown',usage:null,
        seq:0,job:null,checked:0,problem:null,actual:null,profiles:new Map(),plans:new Map(),linking:null,
        profileChecks:new Map(),profileQueue:[],
        history:!disabled&&data?new UsageHistory(dir,agent,data.accounts):null});
    }
  }
  /** 공식 로그인이 하나뿐인 서비스인가(옛 방식의 안티그래비티) */
  single(agent){return agent==='antigravity' && !this.googleProfiles;}
  slot(agent) {
    const s=this.slots.get(service(agent));
    if(!s.data || s.state==='locked')throw gateError(s.state);
    return s;
  }
  commit(s, data) {
    const tmp=s.file+'.'+randomUUID()+'.tmp';
    try {
      fs.mkdirSync(path.dirname(s.file),{recursive:true});
      fs.writeFileSync(tmp,JSON.stringify({version:1,...data})+'\n',{encoding:'utf8',flag:'wx',mode:0o600});
      fs.renameSync(tmp,s.file); s.data=data;
    } catch {
      try {fs.unlinkSync(tmp);}catch{}
      s.state='save';s.usage=null;this.changed();throw gateError('save');
    }
  }
  awaitingConsent(s) {
    return this.requireClaudeConsent && s.agent==='claude' && !!s.data && !(s.data.selected && s.data.subscriptionAllowed===true);
  }
  profile(agent){
    const s=this.slot(agent);
    const profile=loginProfile(s.data,s.data.selected);
    if(profile===null)throw gateError('profile');
    return profile;
  }
  // 예전 판에서 기본 로그인 외에 같은 계정의 사용량을 확인하던 로그인도 저장했다.
  // 그 계정에 연결된 폴더만 확인한다. 다른 주소나 확인 실패를 전환 근거로 쓰지 않는다.
  async savedLogin(s,row,options){
    if(!row?.usageProfile || row.id!==s.data.primary || this.single(s.agent) || options.signal?.aborted)return;
    try{
      const result=await this.probe(s.agent,{...options,profile:row.usageProfile,expectedEmail:row.email});
      if(result?.state==='ok' && emailOf(result.email)===row.email)return result;
    }catch{}
  }
  view() {
    return Object.fromEntries([...this.slots].map(([agent,s])=>{
      const state=s.job?'pending':s.state==='ok'&&s.data?.limited?'limit':s.state;
      const needsConsent=this.awaitingConsent(s);
      const confirmed=state==='ok'||state==='limit';
      const starting=state==='unknown' && !s.checked && !needsConsent;
      const usage=confirmed && !needsConsent?validUsage(s.usage,s.usageAt||s.checked):null;
      const accounts=s.data?.accounts.map(a=>{
        const selected=a.id===s.data.selected;
        const linked=!this.single(agent) && loginProfile(s.data,a.id)!==null;
        const entry=linked && !needsConsent?s.profiles.get(a.id):null;
        const current=selected?usage:validUsage(entry?.usage,entry?.at);
        const googleHistory=agent==='antigravity' && (s.job?.addOnly || state==='mismatch');
        const saved=!needsConsent && !current && (!selected || confirmed || starting || googleHistory)?s.history?.read(a.id):null;
        // 주소만 남은 예전 계정도 목록에 유지한다. 로그인과 일시적인 조회 실패는 구분한다.
        const needsLogin=!selected && !linked && !needsConsent && !this.single(agent);
        const quota={usage:current||saved?.usage||null,at:current?(selected?s.usageAt:entry.at):saved?.at||null,
          linked,switchable:linked && (!selected || needsConsent) && entry?.issue!=='login',
          cached:!!saved,issue:selected?null:needsLogin?'login':entry?.issue||null};
        const livePlan=!needsConsent && s.plans.get(a.id);
        const plan=livePlan||(!needsConsent && s.history?.plan(a.id));
        return {id:a.id,email:a.email,...(plan?{plan,planCached:!livePlan}:{}),quota};
      })||[];
      // 목록에서 뺀 마지막 주소는 공식 프로그램에 남아 있어도 다시 선택하라고 표시하지 않는다.
      const hidden=s.job || needsConsent || (state==='unselected' && !accounts.some(a=>a.email===s.actual));
      const job=s.linking||s.job;
      const planOptions=!job?.signal.aborted && job?.plan?.options;
      return [agent,{state,accounts,selected:needsConsent?null:s.data?.selected||null,actual:hidden?null:s.actual,
        ...(planOptions?{planOptions}:{}),
        ...(needsConsent?{needsConsent:true}:{}),...(this.single(agent)?{oneLogin:true}:{}),starting,
        checked:s.checked,problem:s.problem,usage,
        usageAt:usage?s.usageAt||null:null,usageUnavailable:confirmed && !!s.usageFailures,
        linking:!!s.linking,refreshing:!!s.refreshing,linkProblem:s.linkProblem||null,historyError:!!s.history?.failed,
        message:messages[state]||'',pending:!!s.job,switching:!!s.job?.switching,adding:!!s.job?.addOnly}];
    }));
  }
  ticket(agent) {
    const s=this.slot(agent);
    if(s.job)throw gateError('pending');
    if(this.awaitingConsent(s))throw gateError('unselected');
    if(s.state!=='ok')throw gateError(s.state);
    if(!s.data.selected)throw gateError('unselected');
    if(s.data.limited)throw gateError('limit');
    return s.data.revision;
  }
  async refresh(agent, { usage=false }={}) {
    if(agent===undefined){
      await Promise.all([...this.slots.values()].filter(s=>s.state!=='locked' && s.data).map(s=>this.refresh(s.agent,{usage})));
      return this.view();
    }
    const s=this.slot(agent);
    if(s.job)return;
    // 로그인 확인은 사용량을 기다리지 않는다. 조회 쪽만 진행 중인 로그인 확인에 합류한다.
    if(s.check && s.check.seq===s.seq && (!usage || s.check.usage)) return s.check.promise;
    if(usage && s.check?.seq===s.seq) {
      const check=s.check;
      await check.promise;
      if(s.seq!==check.seq || s.job)throw gateError('changed');
    }
    if(usage && s.polling) {
      const poll=s.polling;
      poll.manual=true;
      await poll.promise;
      if (s.seq!==poll.seq) throw gateError('changed');
      return;
    }
    if(usage && s.state==='ok' && s.data.selected && !s.expired && !this.awaitingConsent(s))
      return this.pollCurrent(s,{force:true,manual:true});
    const seq=++s.seq;
    const promise=this.inspect(s,{usage,seq});
    s.check={seq,usage,promise};
    try {await promise;}finally{if(s.check?.seq===seq)s.check=null;}
  }
  pollCodexUsage(options){return this.pollUsage('codex',options);}
  noteActivity(agent,{done=false,now=Date.now()}={}){
    const s=this.slots.get(agent);
    if(!s?.data?.selected || s.job || s.state==='locked')return;
    s.activeUntil=now+20_000;
    if(done)s.afterReply=s.data.revision;
  }
  // 같은 서비스에 열린 대화가 여럿이어도 조회는 한 번이다. 말 보내기는 조회를 기다리지 않는다.
  async pollUsage(agent,options={}){
    if(agent===undefined)return Promise.all(SERVICES.map(a=>this.pollUsage(a,options)));
    const s=this.slots.get(service(agent));
    if(!s.data || s.state==='locked' || this.awaitingConsent(s))return;
    await Promise.all([this.pollCurrent(s,options),this.pollProfiles(s,options)]);
  }
  async pollCurrent(s,{now=Date.now(),eager=false,force=false,visible=false,opening=false,manual=false}={}) {
    if (!s.data.selected || s.job || s.check || s.expired || !['ok','unknown'].includes(s.state)) return;
    if (s.polling) return s.polling.promise;
    const failed=s.usageFailures||0;
    const afterReply=s.afterReply===s.data.revision;
    const active=eager || now<s.activeUntil || (visible && s.agent==='codex');
    const interval=failed?Math.min(300_000,30_000 * 2**Math.min(failed,4)):
      afterReply||opening?3000:active?15_000:s.agent==='codex'||visible?30_000:90_000;
    const elapsed=now-(s.usageAttempt||0);
    const reset=s.usage && quotaWindows.some(w=>s.usage[w]!=null && !currentQuota(s.usage,w));
    if (!force && s.usageAttempt && elapsed>=0 && elapsed<interval && !reset) return;
    const poll={seq:s.seq,manual,revision:s.data.revision};
    s.afterReply=null;
    poll.promise=this.inspect(s,{seq:poll.seq,usage:true,poll});
    s.polling=poll;
    try {
      await poll.promise;
      if(manual && s.seq!==poll.seq)throw gateError('changed');
    } finally {
      if(s.polling===poll)s.polling=null;
      if(afterReply && s.seq!==poll.seq && poll.revision===s.data.revision && !s.job && s.state==='ok')
        s.afterReply=poll.revision;
    }
  }
  // 한 계정의 자동 조회가 느려도 전체 조회가 나머지 계정을 빠뜨리지 않도록 계정별로 합친다.
  async pollProfiles(s,{now=Date.now(),force=false,visible=false,opening=false}={}){
    if(!s.data||s.job||this.single(s.agent)||this.awaitingConsent(s)||s.state==='locked')return;
    const work=[];
    for(const row of s.data.accounts){
      const profile=loginProfile(s.data,row.id);
      if(profile===null||row.id===s.data.selected)continue;
      const key=profile||'primary:'+row.id;
      const running=s.profileChecks.get(key);
      if(running){work.push(running);continue;}
      const last=s.profiles.get(row.id);
      const interval=last?.issue==='login'?300_000:opening&&!last?.issue?3000:visible?60_000:180_000;
      const elapsed=now-(last?.attemptAt??last?.at);
      const expired=last?.usage && quotaWindows.some(w=>last.usage[w]!=null && !currentQuota(last.usage,w));
      if(!force && elapsed>=0 && elapsed<interval && !expired)continue;
      const check=this.readProfile(s,row,now,profile).finally(()=>{
        s.profileChecks.delete(key);
        s.profileQueue.shift()?.();
      });
      s.profileChecks.set(key,check);
      work.push(check);
    }
    await Promise.all(work);
  }
  async readProfile(s,row,now,profile){
    // 서비스마다 추가 계정을 두 개씩만 확인한다. 대화나 로그인 작업은 이 순서를 기다리지 않는다.
    if(s.profileChecks.size>=2)await new Promise(start=>s.profileQueue.push(start));
    const before=s.profiles.get(row.id);
    const current=()=>row.id!==s.data.selected && !this.awaitingConsent(s) && before===s.profiles.get(row.id) &&
      loginProfile(s.data,row.id)===profile && s.data.accounts.some(a=>a.id===row.id && a.email===row.email);
    if(!current())return;
    let result;
    try{result=await this.probe(s.agent,{profile,expectedEmail:row.email,usage:true});}catch{}
    if(current() && result?.state==='signedOut' && row.usageProfile && !profile)
      result=await this.savedLogin(s,row,{usage:true})||result;
    if(!current())return;
    const ok=result?.state==='ok' && emailOf(result.email)===row.email;
    const usage=ok?validUsage(result.usage):null,at=Date.now();
    const login=['signedOut','unsupported'].includes(result?.state) || (result?.state==='ok' && !ok);
    if(ok && result.plan)s.plans.set(row.id,result.plan);
    s.profiles.set(row.id,{usage,at,attemptAt:now,issue:usage?null:login?'login':'unavailable'});
    if(ok)s.history.remember(row.id,usage,at,result.plan);
    this.changed();
  }
  async inspect(s,{seq,usage=false,choose=false,addOnly=false,target=null,expected=null,signal,poll=null,
    profile=choose?undefined:this.profile(s.agent)}) {
    // 이 노트북에서 첫 연결을 허용하기 전에는 공식 로그인 상태도 조회하지 않는다.
    if(this.awaitingConsent(s) && !choose){
      s.actual=null;s.usage=null;s.state='unselected';return;
    }
    let result;
    const options={usage};
    if(profile)options.profile=profile;
    if (usage) {
      const wanted=choose?target:s.data.selected;
      options.expectedEmail=expected || s.data.accounts.find(a=>a.id===wanted)?.email;
      if(s.agent==='antigravity'){
        // 첫 화면은 연결 시와 구독제 확인 주기에만 읽고, 평상시에는 사용량만 확인한다.
        options.readPlan=choose || !s.nextPlanCheck || Date.now()>=s.nextPlanCheck;
      }
    }
    if(signal && !signal.aborted)options.signal=signal;
    // 새 구글 로그인과 이전 계정의 사용량 확인을 겹치지 않게 한다.
    const read=s.agent==='antigravity' && !signal?new AbortController():null;
    if(read){
      (s.googleReads??=new Set()).add(read);
      options.signal=read.signal;
    }
    try {result=await this.probe(s.agent,options);}catch{result=null;}
    finally{if(read)s.googleReads.delete(read);}
    if(result?.state==='signedOut' && !choose && !s.job && !s.expired && !profile &&
       !this.single(s.agent) && s.data.selected && s.data.selected===s.data.primary && s.seq===(poll?.seq??seq)){
      const row=s.data.accounts.find(a=>a.id===s.data.selected);
      const saved=await this.savedLogin(s,row,options);
      if(saved && s.seq===(poll?.seq??seq) && !s.job && !s.expired && row.id===s.data.selected &&
         row.usageProfile===s.data.accounts.find(a=>a.id===row.id)?.usageProfile){
        try{this.prepareProfile?.(s.agent,row.usageProfile);}
        catch{s.state='folder';s.usage=null;this.changed();return;}
        this.commit(s,{...s.data,primary:null,revision:randomUUID()});
        if(poll)poll.revision=s.data.revision;
        result=saved;
      }
    }
    if(poll && s.check && !s.check.usage)await s.check.promise;
    if(s.seq!==(poll?.seq??seq))return;
    if(poll && (s.job || s.expired || !s.data.selected || s.data.revision!==poll.revision))return;
    const email=result?.state==='ok'?emailOf(result.email):null;
    if(choose && profile){
      const intended=s.data.accounts.find(a=>a.id===target);
      if(signal?.aborted || !email || (target && email!==intended?.email) || (expected && email!==expected)){
        s.problem=signal?.aborted?'cancelled':email?'mismatch':'failed';
        // 새 로그인은 기존 계정과 분리되어 있다. 취소 후 같은 요청을 다시 기다리지 않는다.
        return;
      }
      try{this.prepareProfile?.(s.agent,profile);}catch{s.problem='folder';return;}
    }
    if(signal?.aborted){choose=false;target=null;s.problem=signal.reason==='browser'?'browser':'cancelled';}
    if(choose && expected && email!==expected){choose=false;target=null;s.problem='mismatch';}
    // 구글 로그인에서 다른 주소를 요청했지만 기존 주소가 돌아오면 현재 연결은 유지한다.
    if(choose && s.agent==='antigravity' && target && email &&
       s.data.accounts.find(a=>a.id===target)?.email!==email){
      choose=false;target=null;s.problem='mismatch';
    }
    const oldState=s.state,previous=s.actual;
    s.checked=Date.now(); s.actual=email;
    if(!s.job && s.agent==='antigravity' && previous!==email)s.linkProblem=null;
    const oldUsage=s.usage;
    s.usage=null;
    if(usage || !email || previous!==email || choose)s.overview=null;
    if(!email) {
      s.state=['missing','signedOut','unsupported'].includes(result?.state)?result.state:'unknown';
    } else {
      const active=s.data.accounts.find(a=>a.email===email);
      if(choose && addOnly){
        // 구글은 공식 앱과 로그인을 공유한다. 확인한 주소만 추가하고, 대화 계정과 한도 잠금은 보존한다.
        const row=active||{id:randomUUID(),email};
        if(!active)this.commit(s,{...s.data,accounts:[...s.data.accounts,row]});
        s.linkProblem=active?'existing':'added';
        if(row.id===s.data.selected)s.expired=false;
        else{
          s.history.remember(row.id,result.usage,s.checked,result.plan);
          // 방금 구글에서 받은 사용량과 모델별 한도를 같은 계정에만 이어 준다.
          s.profiles.set(row.id,{at:s.checked,usage:validUsage(result.usage),overview:result.overview});
        }
      }else if((choose && (!target || active?.id===target)) || (!this.awaitingConsent(s) && s.data.initial && !s.data.selected && !choose && !target)){
        const id=active?.id||randomUUID();
        let accounts=active?s.data.accounts:[...s.data.accounts,{id,email}];
        if(profile)accounts=accounts.map(a=>a.id===id?{...a,usageProfile:profile}:
          a.usageProfile===profile?{...a,usageProfile:undefined}:a);
        const same=s.data.selected===id;
        if(!same){
          s.profiles.delete(s.data.selected);
          s.profiles.delete(id);
          s.afterReply=null;
        }
        this.commit(s,{...changeSelection(s.data,id,accounts),primary:profile?(id===s.data.primary?null:s.data.primary):id,
          ...(choose && this.requireClaudeConsent && s.agent==='claude'?{subscriptionAllowed:true}:{})});
        s.expired=false;
        if (s.agent==='codex' && active && choose && !target && !expected) s.problem='existing';
      }
      const verified=s.data.accounts.find(a=>a.email===email);
      if(verified && result.plan){
        s.plans.set(verified.id,result.plan);
        if(!usage || !result.usage)s.history.remember(verified.id,null,s.checked,result.plan);
      }
      if(options.readPlan && verified?.id===s.data.selected)
        s.nextPlanCheck=s.checked+(result.plan?6*3600_000:600_000);
      if(!s.data.selected) s.state='unselected';
      else if(s.data.accounts.find(a=>a.id===s.data.selected)?.email!==email || (target && target!==active?.id))s.state='mismatch';
      else if(s.expired)s.state='auth';
      else {
        s.state='ok';
        // 로그인 직후에는 이번 결과를 보여 준다. 이후 사용자가 다시 확인해 계정이 일치할 때만 지난 안내를 지운다.
        if(usage && !signal && (!poll || poll.manual))s.problem=null;
        // 전송 전 같은 로그인을 재확인한 경우에만 진행 중인 조회를 이어 받는다.
        if(!usage && !choose && oldState==='ok' && previous===email && s.polling?.seq===seq-1
          && s.polling.revision===s.data.revision)s.polling.seq=seq;
        s.usage=validUsage(result.usage) || (!usage && !choose && previous===email?oldUsage:null);
        if(s.agent==='antigravity'&&s.usage&&result.overview)s.overview=result.overview;
        // 코덱스의 계정 전체 한도만 적용한다. 안티그래비티의 잔량은 모델 종류마다 다르다.
        if(s.agent==='codex'){
          // 소진된 기간을 기억해야 재시작 후에도 다른 기간의 잔량만 보고 잠금을 풀지 않는다.
          const known=s.data.limitedWindows||[];
          const empty=quotaWindows.filter(w=>s.usage?.[w]===0 && !known.includes(w));
          if(empty.length)this.commit(s,{...s.data,limited:true,limitedWindows:[...known,...empty]});
        }
      }
    }
    if (usage) {
      s.usageAttempt=s.checked;
      s.usageAt=s.usage?s.checked:null;
      s.usageFailures=s.usage?0:Math.min(5,(s.usageFailures||0)+1);
      if(s.usage)s.history.remember(s.data.selected,s.usage,s.checked,s.plans.get(s.data.selected));
    } else if(previous!==email || !email || choose) {
      s.usageAt=null; s.usageAttempt=0; s.usageFailures=0;
    }
    if(s.state!==oldState || previous!==email || usage || choose)this.changed();
  }
  async verify(agent) {
    const s=this.slot(agent);
    if(s.job)throw gateError('pending');
    const old=s.data.revision,initial=s.data.initial;
    const check=this.refresh(agent);
    const seq=s.seq;
    await check;
    const ticket=this.ticket(agent);
    if(s.seq!==seq || (!initial && old!==ticket))throw gateError('changed');
    return ticket;
  }
  // 전환에는 로그인 명령을 쓰지 않는다. 주소 확인을 마친 뒤에만 선택을 한 번에 저장한다.
  async switchAccount(agent,id,{from,expected,allowClaudeSubscription=false}={}){
    const s=this.slot(agent);
    if(s.job || s.linking)throw gateError('pending');
    if(this.busy(agent))throw gateError('busy');
    // 구버전에서 선택만 저장하고 클로드 구독 연결을 아직 허용하지 않은 경우 화면의 선택은 비어 있다.
    const needsConsent=this.awaitingConsent(s),previous=s.data.selected;
    if(from!==(needsConsent?null:previous) || !id || id===from)throw gateError('changed');
    if(needsConsent && !allowClaudeSubscription)throw gateError('unselected');
    const row=s.data.accounts.find(a=>a.id===id);
    const google=this.single(agent);
    let profile=google?undefined:loginProfile(s.data,id);
    if(!row || profile===null)throw gateError('profile');
    if(google && (expected!==row.email || s.actual!==expected || !['unselected','mismatch'].includes(s.state)))
      throw gateError('changed');
    const job=new AbortController(),seq=++s.seq;
    job.switching=true;
    s.job=job;
    for(const read of s.googleReads||[])read.abort();
    s.check=null;s.polling=null;
    this.changed();
    try{
      let result;
      try{result=await this.probe(agent,{profile,expectedEmail:row.email,usage:false,signal:job.signal});}catch{}
      if(result?.state==='signedOut' && row.usageProfile && !profile && !google){
        const saved=await this.savedLogin(s,row,{usage:false,signal:job.signal});
        if(saved){result=saved;profile=row.usageProfile;}
      }
      if(job.signal.aborted || s.seq!==seq || s.data.selected!==previous)throw gateError('changed');
      if(this.busy(agent))throw gateError('busy');
      if(result?.state!=='ok' || emailOf(result.email)!==row.email){
        const reason=result?.state==='ok'?'mismatch':result?.state;
        const login=['signedOut','unsupported','mismatch'].includes(reason);
        s.profiles.set(id,{at:Date.now(),issue:login?'login':'unavailable'});
        throw gateError(login || reason==='missing'?reason:'unknown');
      }
      const now=Date.now(),prior=s.profiles.get(id);
      try{this.prepareProfile?.(agent,profile);}catch{throw gateError('folder');}
      const next=changeSelection(s.data,id);
      if(google)next.primary=id;
      else if(profile && next.primary===id)next.primary=null;
      if(agent==='claude' && this.requireClaudeConsent)next.subscriptionAllowed=true;
      const usage=google && now-prior?.at>90_000?null:validUsage(prior?.usage,prior?.at);
      if(agent==='codex'){
        const empty=quotaWindows.filter(w=>usage?.[w]===0 && currentQuota(usage,w));
        if(empty.length){
          next.limited=true;
          next.limitedWindows=[...new Set([...(next.limitedWindows||[]),...empty])];
        }
      }
      this.commit(s,next);
      if(from && s.state==='ok' && s.usage)s.profiles.set(from,{at:s.usageAt||s.checked,usage:s.usage,issue:null});
      s.profiles.delete(id);
      if(result.plan){
        s.plans.set(id,result.plan);
        s.history.remember(id,null,now,result.plan);
      }
      Object.assign(s,{state:'ok',actual:row.email,checked:now,expired:false,problem:null,linkProblem:null,
        usage,usageAt:usage?prior.at:null,usageAttempt:0,usageFailures:0,afterReply:null,
        overview:google && usage?prior.overview||null:null,nextPlanCheck:0});
    }finally{
      if(s.job===job)s.job=null;
      this.changed();
    }
    // 사용량 확인이 늦어도 새 계정으로 바로 대화할 수 있다.
    this.pollCurrent(s,{force:true}).catch(()=>{});
  }
  // 등록은 선택과 별개의 작업이다. 기존 대화가 확인한 선택 번호를 바꾸지 않는다.
  register(agent,address){
    const s=this.slot(agent);
    if(s.job || s.linking)throw gateError('pending');
    const email=emailOf(typeof address==='string'?address.trim():null);
    if(!email||!email.split('@')[1].includes('.')||/[\s,;"\\]/.test(email))throw gateError('address');
    if(s.data.accounts.some(a=>a.email===email))throw gateError('duplicate');
    const row={id:randomUUID(),email};
    this.commit(s,{...s.data,initial:false,accounts:[...s.data.accounts,row]});
    s.linkProblem=null;
    this.changed();
    return row.id;
  }
  // 요금제 번호를 창에서 직접 받지 않는다. 로그인 시도마다 새 단추를 만들고 해당 시도가 끝나면 버린다.
  googleLogin(s,job){
    if(s.agent!=='antigravity')return;
    return {
      onPlans:(labels,reply)=>{
        if((s.linking||s.job)!==job || job.signal.aborted)return;
        job.plan=labels?{options:labels.map(label=>({id:randomUUID(),label})),reply}:null;
        this.changed();
      },
      onIssue:code=>{job.issue=code;}
    };
  }
  selectPlan(agent,id){
    const s=this.slot(agent),job=s.linking||s.job;
    if(agent!=='antigravity' || !job?.plan || job.signal.aborted)throw gateError('changed');
    const index=job.plan.options.findIndex(option=>option.id===id);
    if(index<0 || !job.plan.reply(index+1))throw gateError('changed');
  }
  link(agent,target=null,{openCodex,allowClaudeSubscription=false}={}){
    const s=this.slot(agent);
    if(s.job||s.linking)throw gateError('pending');
    if(this.single(agent)){
      if(target!==null || !s.data.selected)throw gateError('profile');
      // 별도 로그인 폴더를 지원하지 않으므로 작업 중에는 시작하지 않고, 로그인 중에는 전송을 막는다.
      return this.connect(agent,null,{addOnly:true});
    }
    if(this.awaitingConsent(s) || (this.requireClaudeConsent&&agent==='claude'&&!allowClaudeSubscription))
      throw gateError('unselected');
    const intended=s.data.accounts.find(a=>a.id===target);
    if(target!==null&&!intended)throw gateError('unselected');
    if(intended && intended.id===s.data.selected)throw gateError('changed');
    // 사용자가 로그인할 때마다 새 위치를 쓴다. 다른 주소로 로그인해도 기존 연결은 보존한다.
    const profile=randomUUID(),job=new AbortController();
    s.linking=job;s.linkProblem=null;
    this.changed();
    const execute=async()=>{
      let ok=false;
      try{
        ok=await this.login(agent,job.signal,openCodex,profile,this.googleLogin(s,job));
        if(!ok || job.signal.aborted){s.linkProblem=agent==='antigravity' && !job.signal.aborted?job.issue||'stopped':'failed';return;}
        const result=await this.probe(agent,{profile,usage:true,expectedEmail:intended?.email,signal:job.signal});
        if(job.signal.aborted || s.linking!==job)return;
        const email=result?.state==='ok'?emailOf(result.email):null;
        if(!email){s.linkProblem='failed';return;}
        if(intended && intended.email!==email){s.linkProblem='mismatch';return;}
        const found=s.data.accounts.find(a=>a.email===email);
        if(intended && found?.id!==target){s.linkProblem='mismatch';return;}
        // 추가 창에서 사용 중인 계정을 다시 골라도 같은 대화의 로그인 폴더가 바뀌지 않아야 한다.
        if(found && found.id===s.data.selected && s.state==='ok'){s.linkProblem='existing';return;}
        const row={...found,id:found?.id||randomUUID(),email,usageProfile:profile};
        const accounts=found?s.data.accounts.map(a=>a.id===row.id?row:a):[...s.data.accounts,row];
        this.commit(s,{...s.data,accounts,initial:false,
          primary:row.id===s.data.primary && row.id!==s.data.selected?null:s.data.primary});
        const usage=validUsage(result.usage),at=Date.now();
        if(result.plan)s.plans.set(row.id,result.plan);
        s.profiles.set(row.id,{usage,at,issue:usage?null:'unavailable'});
        s.history.remember(row.id,usage,at,result.plan);
        if(found&&!intended)s.linkProblem='existing';
      }catch{s.linkProblem='failed';}
      finally{
        if(!ok)openCodex?.(null);
        if(s.linking===job){
          if(job.signal.aborted)s.linkProblem=job.signal.reason==='browser'?'browser':'cancelled';
          s.linking=null;
          this.changed();
        }
      }
    };
    return execute();
  }
  cancelLink(agent,reason){this.slot(agent).linking?.abort(reason);}
  async finishGoogleLink(s,ctl,seq,before,reported){
    // 브라우저가 닫혀도 공식 프로그램에 새 로그인이 반영되기까지 시차가 있다.
    // 종료 코드만으로 성공이나 실패를 정하지 않는다. 같은 주소의 재확인은 새 등록이 아니다.
    const {signal}=ctl;
    let expected=null;
    for(const ms of [0,350,850,1700,3000]){
      if(signal.aborted || seq!==s.seq)break;
      try{
        if(ms)await delay(ms,null,{signal});
        const next=await this.probe(s.agent,{usage:false,signal});
        const email=next?.state==='ok' && emailOf(next.email);
        if(email && email!==before && (reported||before)){
          expected=email;
          break;
        }
      }catch{if(signal.aborted)break;}
    }
    if(seq!==s.seq)return;
    // 사용량까지 요청한 경우에도 공식 로그인 주소가 일치해야 등록한다.
    const choose=!!expected && !signal.aborted;
    await this.inspect(s,{seq,choose,addOnly:true,usage:choose,signal,expected});
    if(seq!==s.seq || signal.aborted)return;
    // 로그인 명령이 실패로 끝났고 새 계정도 없으면 "기존 계정으로 연결됐다"가 아니라 "로그인이 끝나지 않았다"고 알린다(2026-12-14 사용자 신고 —
    // 구글이 계정 확인을 요구하며 거절했는데 화면은 「기존 계정으로 연결됐습니다」라고 했다). 오류 분류만 표시한다.
    if(!s.linkProblem)s.linkProblem=!reported?ctl.issue||'stopped':s.actual && s.actual===before?'unchanged':'unverified';
    s.problem=null;
  }
  connect(agent,target=null,{adopt=false,expected=null,allowClaudeSubscription=false,openCodex,addOnly=false}={}) {
    const s=this.slot(agent);
    if(this.awaitingConsent(s) && allowClaudeSubscription!==true)throw gateError('unselected');
    if(s.job||s.linking)throw gateError('pending');
    if(this.busy(agent))throw gateError('busy');
    if(addOnly && (!this.single(agent) || !s.data.selected || target!==null || adopt))throw gateError('profile');
    if(adopt && (!expected || expected!==s.actual || !['unselected','mismatch'].includes(s.state)))throw gateError('changed');
    if(target!==null&&!s.data.accounts.some(a=>a.id===target))throw gateError('unselected');
    // 예전 창에서 전환 버튼을 눌러도 저장한 계정 위에 새 로그인을 쓰지 않는다.
    if(!adopt && !this.single(agent) && target && target!==s.data.selected && loginProfile(s.data,target)!==null)
      return this.switchAccount(agent,target,{from:s.data.selected,allowClaudeSubscription});
    const ctl=new AbortController(),seq=++s.seq;
    ctl.addOnly=addOnly;
    // 다시 로그인하거나 예전 창이 새 연결을 요청해도 다른 계정이 쓰는 위치를 바꾸지 않는다.
    const profile=this.single(agent)?undefined:adopt?this.profile(agent):
      s.data.accounts.length?randomUUID():undefined;
    ctl.switching=adopt;
    let before=null;
    for(const read of s.googleReads||[])read.abort();
    // 아직 선택한 계정이 없다면 로그인 도중 창이 닫혀도 다음 시작에서 조용히 채택하지 않는다.
    if(s.data.initial)this.commit(s,{...s.data,initial:false});
    s.problem=null; s.linkProblem=null; s.job=ctl;this.changed();
    const execute=async()=>{
      let ok=false;
      try {
        const googleTarget=this.single(agent) && !adopt && target && target!==s.data.selected
          ?s.data.accounts.find(a=>a.id===target)?.email:null;
        if(addOnly || googleTarget){
          try{
            const current=await this.probe(agent,{usage:false,signal:ctl.signal});
            if(current?.state==='ok')before=emailOf(current.email);
          }catch{/* 시작 주소를 알 수 없으면 명령이 성공했을 때에만 확인한다. */}
          // 공식 앱에서 이미 바꾼 로그인은 주소만 등록한 행에도 그대로 쓴다.
          const selected=s.data.accounts.find(a=>a.id===s.data.selected)?.email;
          if(before && !ctl.signal.aborted && (addOnly?before!==selected:before===googleTarget)){
            await this.inspect(s,{seq,choose:true,addOnly,target,usage:true,signal:ctl.signal,expected:before});
            if(addOnly && !ctl.signal.aborted && !s.linkProblem)s.linkProblem='unverified';
            return;
          }
        }
        try {ok=adopt || (!ctl.signal.aborted && await this.login(agent,ctl.signal,openCodex,profile,this.googleLogin(s,ctl)));}
        catch{/* 로그인 오류의 원문은 주소나 인증 정보를 포함할 수 있어 전달하지 않는다. */}
        if(!ok && agent==='codex')openCodex?.(null);
        if(seq!==s.seq)return;
        if(addOnly){
          await this.finishGoogleLink(s,ctl,seq,before,ok);
          return;
        }
        const choose=ok && !ctl.signal.aborted;
        s.problem=choose?null:ctl.signal.aborted?'cancelled':ctl.issue||'failed';
        await this.inspect(s,{seq,choose,addOnly,usage:choose,target:choose?target:null,signal:ctl.signal,
          profile:choose?profile:this.profile(agent),expected:adopt?expected:null});
        if(choose && !s.problem && s.state!=='ok')s.problem=s.state;
      } finally {if(s.job===ctl){s.job=null;this.changed();}}
    };
    return execute();
  }
  cancel(agent,reason) { const s=this.slot(agent);if(s.job)s.job.abort(reason); }
  forget(agent,id) {
    const s=this.slot(agent);
    if(s.job||s.linking)throw gateError('pending');
    if(!s.data.accounts.some(a=>a.id===id))throw gateError('unselected');
    const current=id===s.data.selected;
    if(current&&this.busy(agent))throw gateError('busy');
    if(current)++s.seq;
    const data={...s.data,accounts:s.data.accounts.filter(a=>a.id!==id),initial:false,
      primary:s.data.primary===id?null:s.data.primary};
    if(current)Object.assign(data,{selected:null,revision:randomUUID(),limited:false});
    if(current){delete data.subscriptionAllowed;delete data.limitedWindows;}
    this.commit(s,data);
    s.profiles.delete(id);s.plans.delete(id);s.history.forget(id);
    if(this.awaitingConsent(s)){s.profiles.clear();s.plans.clear();}
    if(current){
      s.state='unselected';s.actual=null;s.usage=null;s.usageAt=null;s.overview=null;
      s.expired=false;s.usageAttempt=0;s.usageFailures=0;s.afterReply=null;
    }
    s.problem=null;s.linkProblem=null;this.changed();
  }
  report(agent,ticket,kind){
    const s=this.slot(agent);
    if(s.job||s.data.revision!==ticket||!ticket)return false;
    if(kind==='auth'){s.expired=true;s.state='auth';s.usage=null;}
    else if(kind==='limit') {
      if(s.data.limited)return false;
      this.commit(s,{...s.data,limited:true});
    } else return false;
    this.changed();return true;
  }
  retry(agent,revision) {
    const s=this.slot(agent);
    if(s.job)throw gateError('pending');
    if(revision!==undefined && revision!==s.data.revision)throw gateError('changed');
    if(s.state!=='ok')throw gateError(s.state);
    if(!s.data.limited)return;
    if(s.usage?.d7===0||s.usage?.h5===0)throw gateError('limit');
    if(agent==='codex'){
      const need=s.data.limitedWindows;
      const recovered=w=>currentQuota(s.usage,w) && s.usage[w]>0;
      if(!(need?.length?need.every(recovered):quotaWindows.some(recovered)))throw gateError('usageUnknown');
    }
    const next={...s.data,limited:false};
    delete next.limitedWindows;
    this.commit(s,next);
    this.changed();
  }
}
