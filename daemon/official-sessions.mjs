// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 이전 연결에서 만든 대화의 원본과 번호는 그대로 둔다. 계정을 바꿀 때 진행 중인 요청을 다시 보내지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { threadProvider } from './codexcompat.mjs';
import { withCodex, parseIdentity } from './official-cli.mjs';
import { gateError } from './official-gate.mjs';
import { conversationDigest, inheritedRecords } from './official-records.mjs';

const isId = x => typeof x==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
export async function officialCopy({env,record,email}) {
  if(!isId(record.sessionId) || !email) throw gateError('changed');
  return withCodex(env,async rpc=>{
    const account = parseIdentity('codex',await rpc('account/read',{refreshToken:false}));
    if(account.email!==email || account.state!=='ok')throw gateError('changed');
    const expected=await conversationDigest(rpc,record.sessionId);
    const result=await rpc('thread/fork',{threadId:record.sessionId,modelProvider:'openai',
      cwd:record.cwd,ephemeral:false,excludeTurns:true});
    const thread=result?.thread;
    if(!isId(thread?.id) || thread.id===record.sessionId || (thread.forkedFromId && thread.forkedFromId!==record.sessionId) ||
       (thread.modelProvider && thread.modelProvider!=='openai'))throw new Error('대화 사본을 확인하지 못했습니다.');
    const home=env.CODEX_HOME;
    const file=thread.path || threadProvider(home,thread.id).rollout;
    const filename=file && fs.realpathSync(file);
    const rel=filename && path.relative(fs.realpathSync(path.join(home,'sessions')),filename);
    if (!rel || path.isAbsolute(rel) || rel.startsWith('..') || !path.basename(filename).endsWith(thread.id+'.jsonl') ||
        !fs.statSync(filename).isFile() || !fs.statSync(filename).size)throw new Error('대화 사본을 확인하지 못했습니다.');
    const copy={sessionId:thread.id,recordPath:filename,resumeCmd:'codex resume '+thread.id};
    if(await conversationDigest(rpc,thread.id)!==expected)throw new Error('원본과 사본의 내용이 다릅니다.');
    inheritedRecords(path.dirname(fs.realpathSync(path.join(home,'sessions'))),{...copy,agent:'codex',originalConversation:record});
    return copy;
  },{timeoutMs:45000});
}
export function copyNeeded() {
  return Object.assign(new Error('예전 연결로 만든 코덱스 대화입니다. 원본을 보존한 채 코덱스에서 이 대화의 사본을 만들고, 지금 선택한 계정으로 이 창에서 이어갈까요?'),{code:'GATE_COPY'});
}
export class OfficialSessions {
  constructor({gate,sm,env,provider=threadProvider,copy=officialCopy,onCopy=()=>{}}){
    Object.assign(this,{gate,sm,env,provider,copy,onCopy});
    this.preparing=new Map();
  }
  busy(agent){
    return [...this.preparing.values()].includes(agent) ||
      this.sm.list().some(r=>r.agent===agent && this.sm.live.has(r.id) &&
        (r.status!=='idle'||this.sm.live.get(r.id)?.pendingPrompt || this.sm.live.get(r.id)?.sending || this.sm.hooks.turnOpen?.(r.id)===true));
  }
  async prepare(agent,rec,options={}) {
    const key=rec?.id||Symbol();
    if(this.preparing.has(key))throw gateError('pending');
    this.preparing.set(key,agent);
    try {
      const ticket=await this.gate.verify(agent);
      if(rec && this.sm.get(key)!==rec)throw gateError('changed');
      if(rec?.agent==='codex' && agent==='codex' && rec.sessionId && !rec.officialProvider) {
        const info=this.provider(this.sm.codexHome,rec.sessionId);
        if(info.provider && info.provider!=='openai'){
          if(!options.confirmCopy || options.sourceId!==rec.sessionId || options.revision!==ticket) {
            throw Object.assign(copyNeeded(),{sourceId:rec.sessionId,revision:ticket});
          }
          if(this.sm.live.has(rec.id) || rec.dropHold)throw gateError('busy');
          const old={sessionId:rec.sessionId,recordPath:rec.recordPath,resumeCmd:rec.resumeCmd};
          const email=this.gate.view().codex.actual;
          let fork;
          try{fork=await this.copy({env:{CODEX_HOME:this.sm.codexHome,...this.env()},record:{...old,cwd:rec.cwd},email});}
          catch{ throw new Error('코덱스가 대화 사본을 만들지 못했습니다. 원본은 그대로 있습니다.'); }
          if(this.sm.get(key)!==rec||old.sessionId!==rec.sessionId || this.gate.ticket(agent)!==ticket || this.sm.live.has(key))throw gateError('changed');
          const snapshot={...rec};
          Object.assign(rec,fork,{officialProvider:true,originalConversation:old});
          try{this.sm.save();}catch(e){
            for(const key of Object.keys(rec))if(!Object.hasOwn(snapshot,key))delete rec[key];
            Object.assign(rec,snapshot);throw e;
          }
          this.onCopy(key);this.sm.hooks.onList?.();
        }
      }
      return ticket;
    } finally {this.preparing.delete(key);}
  }
  async send(id,text){
    const rec=this.sm.get(id),st=this.sm.live.get(id);
    if(!rec||!st || st.dropping)throw new Error('대화를 다시 연 뒤 보내 주세요.');
    const ticket=await this.prepare(rec.agent,rec);
    if(this.sm.get(id)!==rec||this.sm.live.get(id)!==st || st.dropping || this.gate.ticket(rec.agent)!==ticket)throw gateError('changed');
    if(st.gateTicket===ticket)return this.sm.send(id,text);
    if(rec.status!=='idle'||st.pendingPrompt||st.sending||this.sm.hooks.turnOpen?.(id)===true)throw gateError('busy');
    if(!rec.sessionId)throw new Error('대화 번호를 확인할 때까지 기다려 주세요. 작성한 글은 그대로입니다.');
    // 사용자가 계정을 바꾸고 다음 요청을 보낸 시점에 같은 카드에서 공식 대화를 다시 연다.
    return this.sm.switchTo(id,{prompt:text});
  }
}
