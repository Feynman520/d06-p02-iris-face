// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import { OfficialGate, gateError, identifyFailure } from './official-gate.mjs';
import { officialLogin, officialStatus, profileEnv, SERVICES } from './official-cli.mjs';
import { OfficialSessions } from './official-sessions.mjs';
import { conversationEnv } from './official-profile.mjs';
import { childEnv as helperEnv } from './titler.mjs';
import { gateDirectory, officialMode, requireClaudeConsent, googleProfiles } from './official-mode.mjs';
import { makeGateAuto } from './gate-auto.mjs'; // gate-auto

export function makeGate({locked,env,sm,broadcast,onCopy,busy=()=>false,onChange}) {
  let sessions;
  const helpers=new Map();
  const gate = new OfficialGate({
    dir:gateDirectory,locked,requireClaudeConsent,googleProfiles,disabledByConfig:!officialMode || (Boolean(process.env.IRIS_FACE_STATE) && !existsSync(join(gateDirectory,'iris-gate-mode.json'))),
    busy:a=>!!helpers.get(a)||busy(a)||sessions.busy(a),
    prepareProfile:(a,profile)=>conversationEnv(a,env(),profile),
    probe:(a,opts)=>officialStatus(a,{...opts,env:env()}),
    // 로그인 시도는 걸린 시간과 끝난 모양만 적는다(주소 · 계정 · 오류 원문은 적지 않는다) — "계정 추가가 안 된다"는 신고에서 어느 단계에서 멈췄는지 보려는 것(2026-12-14).
    login:async(a,signal,openCodex,profile,google)=>{
      const at=Date.now(),note=how=>sm?.hooks?.onLog?.(`gate ${a} login ${how} (${Math.round((Date.now()-at)/1000)}s)`);
      try{
        const ok=await officialLogin(a,signal,env(),undefined,openCodex,profile,google);
        note(signal?.aborted?'cancelled':ok?'finished ok':'finished without success');
        return ok;
      }catch(e){note(signal?.aborted?'cancelled':'did not finish');throw e;}
    },
    changed:()=>{broadcast({type:'gate'});onChange?.(gate.view());},
  });
  const forAccount=(agent,base=env())=>conversationEnv(agent,base,gate.profile(agent));
  // 모델 목록은 시작할 때 로그인 확인보다 먼저 읽을 수 있다. 대화와 설정은 이때 연결하지 않는다.
  const forModels=agent=>{
    const base=env(),profile=gate.profile(agent);
    return profile===undefined?base:profileEnv(agent,base,profile);
  };
  sessions = new OfficialSessions({gate,sm,env:()=>forAccount('codex',{...env(),CODEX_HOME:sm.codexHome}),onCopy});
  const auto=makeGateAuto({gate,sessions,sm,broadcast,helpers,busy,dir:gateDirectory}); // gate-auto
  return { gate, sessions, forAccount, forModels,
    // 사용자가 대시보드에서 고른 계정의 주소(없으면 null). 대화가 뜬 뒤 공식 프로그램이 "다른 계정의 대화"라고 물을 때 그 화면의 주소와 견준다(sessions.mjs answerAccountCopy).
    selectedEmail(agent){
      if(!SERVICES.includes(agent))return null;
      const s=gate.slot(agent);
      return s?.data?.accounts?.find(a=>a.id===s.data.selected)?.email||null;
    },
    async run(agent,fn) {
      helpers.set(agent,(helpers.get(agent)||0)+1);
      try {
        await gate.verify(agent);
        return await fn(forAccount(agent,helperEnv()));
      } finally {helpers.set(agent,helpers.get(agent)-1);}
    },
    async action(op, body, {desktop=false}={}) {
      const agent=body?.agent;
      if(op==='auto')return auto.action(body,{desktop}); // gate-auto
      if (op==='refresh'){
        if(agent!==undefined&&!SERVICES.includes(agent))throw gateError('unknown');
        const targets=agent===undefined?[...gate.slots.values()].filter(s=>s.data && s.state!=='locked'):[gate.slot(agent)];
        // 선택한 계정과 나머지 계정 모두 같은 요청에 포함한다. 사용자가 로그인 중인 계정은 건드리지 않는다.
        const background=body.background===true;
        const work=targets.map(s=>{
          if(s.refreshing)return s.refreshing;
          const checks=[gate.pollProfiles(s,{force:true}),gate.refresh(s.agent,{usage:true})];
          if(!background)return Promise.all(checks);
          // 화면에 즉시 응답한다. 중복 클릭과 다른 창은 이미 시작한 조회 결과를 함께 받는다.
          s.refreshing=Promise.allSettled(checks).finally(()=>{s.refreshing=null;gate.changed();});
          return s.refreshing;
        });
        if(background)gate.changed();
        else await Promise.all(work);
        return gate.view();
      }
      if (!SERVICES.includes(agent)) throw gateError('unknown');
      if(op==='select-plan'){
        if(desktop || body.consent!==true || agent!=='antigravity')throw gateError('changed');
        gate.selectPlan(agent,body.id);
      }else if(op==='switch'){
        if(desktop || body.consent!==true || body.email!==undefined)throw gateError('changed');
        await gate.switchAccount(agent,body.id,{from:body.from,expected:body.expected,allowClaudeSubscription:body.allowClaudeSubscription===true});
      }else if(op==='register'){
        if(body.consent!==true)throw gateError('changed');
        gate.register(agent,body.email);
      }else if (op==='connect' || op==='adopt' || op==='link') {
        if (body.consent!==true || body.email!==undefined)throw gateError('changed');
        if(op==='adopt' && gate.single(agent)){
          const s=gate.slot(agent),row=s.data.accounts.find(a=>a.email===body.expected);
          if(row){
            if(body.id!=null && row.id!==body.id)throw gateError('changed');
            await gate.switchAccount(agent,row.id,{from:body.from===undefined?s.data.selected:body.from,expected:body.expected});
            return gate.view();
          }
        }
        // 다른 창에서 먼저 계정을 골랐다면 첫 로그인 요청을 계정 전환으로 처리하지 않는다.
        if(body.firstAccount===true){
          const s=gate.slot(agent);
          if(op!=='connect' || body.id!=null || (s.data.selected && !gate.awaitingConsent(s)))throw gateError('changed');
        }
        // 열쇠에 대한 동의는 방금 확인한 그 계정의 재로그인에만 유효하다.
        if(body.sameAccountOnly===true){
          const s=gate.slot(agent);
          if(op!=='connect'||!body.id||body.id!==s.data.selected||gate.awaitingConsent(s)||
             !['auth','signedOut','unsupported','mismatch'].includes(s.state))throw gateError('changed');
        }
        const linking=op==='link';
        const start=openCodex=>linking?
          gate.link(agent,body.id??null,{openCodex,allowClaudeSubscription:body.allowClaudeSubscription===true}):
          gate.connect(agent,body.id??null,{openCodex,adopt:op==='adopt',expected:body.expected,
            allowClaudeSubscription:body.allowClaudeSubscription===true});
        if(desktop && op!=='adopt' && agent==='codex') {
          // 주소가 준비될 때까지만 기다린다. 계정 목록이나 상태 알림에는 주소를 넣지 않는다.
          let openCodex;
          const opening=new Promise(resolve=>{openCodex=resolve;});
          const work=start(openCodex);
          const slot=gate.slot(agent);
          const job=linking?slot.linking:slot.job;
          if(!job)throw gateError('loginStart');
          job.attempt=randomUUID();
          work.then(()=>openCodex(null),()=>openCodex(null));
          const url=await opening;
          if(job.signal.aborted)throw gateError('changed');
          if(!url)throw gateError('loginStart');
          if(job!==(linking?slot.linking:slot.job))throw gateError('changed');
          return {gate:gate.view(),url,attempt:job.attempt};
        }
        // 끝난 모양을 한 줄 적는다(added · existing · unchanged · unverified · failed 같은 분류만 — 주소 없음)
        const done=()=>{const s=gate.slot(agent);sm?.hooks?.onLog?.(`gate ${agent} ${op} result: ${s.linkProblem||s.problem||s.state}`);};
        start().then(done,done);
      } else if(op==='cancel-link'){
        if(desktop && (!body.attempt || body.attempt!==gate.slot(agent).linking?.attempt))throw gateError('changed');
        gate.cancelLink(agent,desktop && agent==='codex'?'browser':undefined);
      }
      else if (op==='cancel') {
        if (desktop && (!body.attempt || body.attempt!==gate.slot(agent).job?.attempt)) throw gateError('changed');
        gate.cancel(agent,desktop && agent==='codex'?'browser':undefined);
      }
      else if (op==='forget')gate.forget(agent,body.id);
      else if (op==='retry') {
        const revision=gate.slot(agent).data.revision;
        await gate.refresh(agent,{usage:true});
        gate.retry(agent,revision);
      }
      else throw gateError('unknown');
      return gate.view();
    },
    limits(){
      const out={v:2};
      for(const [agent,s] of Object.entries(gate.view())){
        if(s.state==='locked')continue;
        const row=s.accounts.find(a=>a.id===s.selected);
        const key=agent==='antigravity'?'google':agent==='claude'?'anthropic':'codex';
        const used = n => n==null?null:1-n/100;
        // 목록의 마지막 확인값은 계정이 바뀌는 동안 현재 잔량으로 표시하지 않는다.
        const q=s.state==='ok' || s.state==='limit' || s.starting?row?.quota:null;
        out[key]={state:!row?'none':q?.usage?.d7==null?'unknown':'ok',blocked:s.state==='limit',
          usageAt:q?.at||null,usageUnavailable:s.usageUnavailable,cached:!!q?.cached,
          d7:used(q?.usage?.d7), h5:used(q?.usage?.h5), d7Reset:q?.usage?.reset7, h5Reset:q?.usage?.reset5};
      }
      return out;
    },
    assertLive(rec,live) {
      if(gate.ticket(rec.agent)!==live.gateTicket)throw gateError('changed');
    },
    failed(rec,live,lines){
      if(!live.worked || !live.gateTicket)return;
      // 오류 줄로 표시된 안내만 받는다. 사용자가 붙여 넣은 본문이나 평범한 대답은 쓰지 않는다.
      const error=lines.slice(-10).reverse().map(s=>s.trim()).find(s=>/^(?:error[: ]|■|⚠|⎿\s*(?:api error|you(?:’|')?ve hit)|you(?:’|')?ve hit (?:your )?(?:usage |weekly )?limit|usage_limit_reached)/i.test(s));
      const kind=error && identifyFailure(error);
      if(!kind){live.gateLastFailure=null;return;}
      if(error===live.gateLastFailure)return;
      live.gateLastFailure=error;
      if(kind!=='context')gate.report(rec.agent,live.gateTicket,kind);
      if(kind==='limit'&&auto.limit(rec.agent,rec.id,live.gateTicket))return; // gate-auto
      broadcast({type:'gateIssue',agent:rec.agent,kind,id:rec.id});
    },
  };
}
