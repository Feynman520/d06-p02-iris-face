// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 코덱스는 사본에 원본을 복사하는 대신, 이어받은 마지막 줄의 다음 번호를 적을 수 있다.
// 원본에 나중에 쓴 글을 보여 주지 않는다. 대화 기록과 로그인 정보는 새로 저장하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { threadProvider } from './codexcompat.mjs';

const isId = x => typeof x==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const fail = () => { throw new Error('코덱스에서 원본과 대화 사본이 같은지 확인할 수 없습니다.'); };
function safeLog(home,id,file) {
  if(!isId(id)||!home||!file||!path.isAbsolute(file))return fail();
  const real=fs.realpathSync(file);
  const rel=path.relative(fs.realpathSync(home),real);
  if(path.isAbsolute(rel)||!['sessions','archived_sessions'].includes(rel.split(path.sep)[0]) ||
    !path.basename(real).endsWith('-'+id+'.jsonl') || !fs.statSync(real).isFile())return fail();
  return real;
}
function firstRecord(file) {
  const fd=fs.openSync(file,'r');
  try {
    const buf=Buffer.alloc(65536);let text='';
    for(let n=0;n<128;n++) {
      const size=fs.readSync(fd,buf,0,buf.length,null);
      if(!size)break;
      const end=buf.subarray(0,size).indexOf(10);
      text+=buf.toString('latin1',0,end<0?size:end);
      if(end>=0)break;
    }
    const row=JSON.parse(Buffer.from(text,'latin1').toString('utf8'));
    if(row.type!=='session_meta')return fail();
    return row.payload;
  }finally{fs.closeSync(fd);}
}
export function inheritedRecords(home,record) {
  if(!record?.originalConversation?.sessionId || record.agent!=='codex')return '';
  const seen=new Set();
  const read=(id,file,expected)=>{
    if(seen.size>=32||seen.has(id))return fail();
    seen.add(id);
    const meta=firstRecord(safeLog(home,id,file));
    if(meta?.id!==id)return fail();
    const parent=meta.forked_from_id,cut=meta.forked_from_ordinal_exclusive;
    if(cut==null)return ''; // 구판에서는 기록이 사본에 들어 있다.
    if(!Number.isSafeInteger(cut)||cut<0||!isId(parent)||(expected && parent!==expected))return fail();
    if(cut===0)return '';
    const origin=safeLog(home,parent,threadProvider(home,parent).rollout);
    const prior=read(parent,origin);
    const rows=fs.readFileSync(origin,'utf8').split('\n'), kept=[];
    let next=0;
    for(const line of rows){
      if(!line.trim())continue;
      const row=JSON.parse(line);
      const ordinal=row.ordinal??next;
      if(!Number.isSafeInteger(ordinal)||ordinal<next)return fail();
      if(ordinal>=cut)break;
      kept.push(line);next=ordinal+1;
      if(next===cut)break;
    }
    if(next!==cut)return fail();
    return prior+kept.join('\n')+'\n';
  };
  return read(record.sessionId,record.recordPath,record.originalConversation.sessionId);
}
// 중복, 누락, 순서 변경을 검사한다. 대화 원문과 비교 값은 디스크와 로그에 남기지 않는다.
export async function conversationDigest(rpc,id) {
  const {thread}=await rpc('thread/read',{threadId:id,includeTurns:true});
  if(thread?.id!==id || !Array.isArray(thread.turns))return fail();
  const hash=createHash('sha256');let count=0;
  for(const turn of thread.turns) {
    if(turn.status==='inProgress' || !Array.isArray(turn.items))return fail();
    for(const it of turn.items) {
      if(it.type==='userMessage'||it.type==='agentMessage'||it.type==='imageView'||it.type==='fileChange'||it.type==='commandExecution'){
        hash.update(JSON.stringify([it.type,it.content,it.text,it.path,it.changes,it.command,it.aggregatedOutput])+'\n');
        count++;
      }
    }
  }
  if(!count)return fail();
  return hash.digest('hex');
}
