// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 설치된 코덱스의 정식 대화 기능을 쓴다. 실제 계정과 격리하며, 응답은 이 검사에서만 쓰는 로컬 서버가 보낸다.
import { withCodex,profileEnv } from '../daemon/official-cli.mjs';
import { conversationEnv } from '../daemon/official-profile.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { conversationDigest, inheritedRecords } from '../daemon/official-records.mjs';
import { TranscriptTail } from '../daemon/transcript.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
test('코덱스 사본에서 원본의 글을 한 번씩 표시하고, 이후 원본의 글과 섞지 않는다',async t=>{
const home=fs.mkdtempSync(path.join(os.tmpdir(),'iris-fork-fixture-'));
t.after(async()=>{if(path.dirname(home)===os.tmpdir() && path.basename(home).startsWith('iris-fork-fixture-'))await fs.promises.rm(home,{recursive:true,force:true,maxRetries:12,retryDelay:150});});
const server=http.createServer(async(req,res)=>{
  req.resume();
  if(!req.url.endsWith('/responses')){res.writeHead(404);res.end();return;}
  const item={type:'message',id:'msg_1',role:'assistant',content:[{type:'output_text',text:'시험 전용 답 885',annotations:[]}],status:'completed'};
  res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'close'});
  for (const data of [
    {type:'response.created',response:{id:'resp_1',object:'response',status:'in_progress'}},
    {type:'response.output_item.done',output_index:0,item},
    {type:'response.completed',response:{id:'resp_1',object:'response',status:'completed',output:[item],usage:{input_tokens:2,output_tokens:3,total_tokens:5}}}
  ])res.write('event: '+data.type+'\ndata: '+JSON.stringify(data)+'\n\n');
  res.end();
});
server.listen(0,'127.0.0.1');await once(server,'listening');server.unref();t.after(()=>{server.closeAllConnections();server.close();});
const env={NO_PROXY:'127.0.0.1,localhost',CODEX_HOME:home,USERPROFILE:home,HOME:home,PATH:process.env.PATH,LOCALAPPDATA:process.env.LOCALAPPDATA,SYSTEMROOT:process.env.SYSTEMROOT,TEMP:process.env.TEMP,TMP:process.env.TMP,HTTPS_PROXY:'http://127.0.0.1:9',HTTP_PROXY:'http://127.0.0.1:9',ALL_PROXY:'http://127.0.0.1:9'};
fs.writeFileSync(path.join(home,'config.toml'),'check_for_update_on_startup = false\n[model_providers.fixture]\nname = "Fixture"\nbase_url = "http://127.0.0.1:'+server.address().port+'"\nwire_api = "responses"\n');

let source=await withCodex(env,async rpc=>{
 const {thread}=await rpc('thread/start',{cwd:home,modelProvider:'fixture',ephemeral:false});
 const {turn}=await rpc('turn/start',{threadId:thread.id,input:[{type:'text',text:'시험 전용 질문 73a',text_elements:[]}]});
 for(let round=0;round<60;round++){
   await wait(120);
   const q=await rpc('thread/read',{threadId:thread.id,includeTurns:true});
   const t=q.thread.turns.find(x=>x.id===turn.id);
   if(t?.status==='completed'){break;}
   if(t?.status==='failed'||round===59)throw new Error('시험용 응답 실패 '+t?.status);
 }
 return thread;
});

const original=fs.readFileSync(source.path,'utf8');
// 설치된 코덱스가 실제로 남긴 기록에서 시험 서버가 보낸 마지막 요청의 수치를 복원한다.
const originalTail=new TranscriptTail(source.path,'codex');
originalTail.poll();
assert.deepEqual([originalTail.lastUsage?.in,originalTail.lastUsage?.out,originalTail.lastUsage?.total],[2,3,5]);
// 두 번째 공식 프로그램도 첫 번째 대화를 읽을 수 있고, 돌아왔을 때에도 새 사본을 찾을 수 있다.
const profile=crypto.randomUUID();
const base={...env,IRIS_FACE_STATE:home};
profileEnv('codex',base,profile,{create:true});
const other=conversationEnv('codex',base,profile);
assert.notEqual(other.CODEX_HOME,home);
const {thread}=await withCodex(other,async rpc=>{
  const prior=await rpc('thread/read',{threadId:source.id,includeTurns:true});
  assert.equal(prior.thread.turns.at(-1).status,'completed');
  return rpc('thread/fork',{threadId:source.id,cwd:home,modelProvider:'openai',ephemeral:false,excludeTurns:true});
});

assert.notEqual(source.id,thread.id);assert.equal(thread.modelProvider,'openai');
assert.equal(original,fs.readFileSync(source.path,'utf8'));
const record={agent:'codex',recordPath:thread.path,sessionId:thread.id,originalConversation:{sessionId:source.id}};
await withCodex(env,async rpc=>{
  const digest=await conversationDigest(rpc,source.id);
  assert.equal(await conversationDigest(rpc,thread.id),digest);
});
fs.appendFileSync(source.path,JSON.stringify({type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'사본에 없는 글'}]}})+'\n');
const tail=new TranscriptTail(thread.path,'codex',{inherit:()=>inheritedRecords(home,record)});
const turns=tail.poll().filter(x=>['user','assistant'].includes(x.kind));
assert.deepEqual(turns.map(x=>x.text),['시험 전용 질문 73a','시험 전용 답 885']);
assert.deepEqual(tail.poll(),[]);
assert.throws(()=>inheritedRecords(home,{...record,recordPath:path.join(home,'config.toml')}));
});
