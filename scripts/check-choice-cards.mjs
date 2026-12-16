// 대화의 노란 선택 상자. 실제와 같은 터미널 해석기와 화면 코드를 사용한다.
// 로그인, 브라우저, 실행 중인 대화에는 연결하지 않는다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {SessionManager} from '../daemon/sessions.mjs';
import {parseApproval} from '../daemon/approval.mjs';
import {CHOICE_NOTE,withFaceNote,stripFaceNote} from '../daemon/facenote.mjs';

const source=f=>fs.readFileSync(new URL('../app/'+f,import.meta.url),'utf8');
const html=source('index.html');
function page(written){
  const window={},actions=[],buttons=[];
  const classes=new Set();
  const box={dataset:{},hidden:true,classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},
    set innerHTML(v){
      this.html=v;buttons.length=0;actions.length=0;
      for(const [,key,id] of v.matchAll(/<button[^>]+data-(i|a)="(\d+)"/g))
        (key==='i'?buttons:actions).push({dataset:{[key]:id},classList:{remove(){},toggle(){}}});
    },
    querySelector:s=>s==='.ap-term'?{}:null,
    querySelectorAll:s=>s==='.ap-opt'?buttons:s==='.ap-act[data-a]'?actions:s==='.ap-opt, .ap-act'?[...buttons,...actions]:[]};
  const document={querySelector:s=>s==='#approval'?box:null};
  const ctx=vm.createContext({document,window,clearTimeout,setTimeout:(fn,t)=>setTimeout(fn,t).unref()});
  for(const [,f] of html.matchAll(/src="\/app\/(approval(?:-ko)?\.js)"/g))vm.runInContext(source(f),ctx);
  const ui=window.Approval;
  let current='one';
  ui.init({current:()=>current,send:event=>written.push(event)});
  return {ui,box,buttons,actions,move:()=>{current='two';}};
}
function fixture(t,agent,cols=110){
  const id='one',s={id,agent,status:'busy'},written=[],typed=[];
  const sm=Object.create(SessionManager.prototype);
  Object.assign(sm,{sessions:new Map([[id,s]]),live:new Map(),hooks:{}});
  sm.wire(id,s,{onData(){},onExit(){},write:d=>typed.push(d)},cols,44,'');
  const st=sm.live.get(id),p=page(written);
  t.after(()=>{sm.live.delete(id);clearTimeout(st.timer);st.screen.dispose();});
  async function show(text){
    clearTimeout(st.timer);st.screen.reset();
    await new Promise(done=>st.screen.write(text.replace(/\n/g,'\r\n'),done));
    sm.idleCheck(id);
    p.ui.render(s);
  }
  return {...p,s,sm,show,written,typed};
}
const agy=['Requesting permission for:', '   echo demo', 'Run this command?', '> 1. Yes, run command',
  "  2. Yes, and always allow in this conversation for commands that start with 'echo demo'",
  "  3. Yes, and always allow for commands that start with 'echo demo' (Persist to settings.json)",
  '  4. No, cancel', '  ↑/↓', '  Navigate · tab Amend ·', '  ctrl+g edit/expand command', 'esc to cancel   plan · Gemini'].join('\n');
const trust='Trust this folder?\n> No, exit\n  Yes, I trust this folder\n  ↑/↓ Navigate · enter Confirm\nesc to cancel';
const codex='Would you like to run the following command?\n  $ git status\n› 1. Yes, just this once\n  2. Yes, and don’t ask again for this command in this session\n  3. No, and tell Codex what to do differently (esc)';
const claude='Bash command\n  echo demo\nDo you want to proceed?\n❯ 1. Yes\n  2. Yes, and don’t ask again for: echo *\n  3. No\n Esc to cancel · Tab to amend';
const ask='Question 1/2 (2 unanswered)\nWhich option?\n› 1. Continue (Recommended)\n  2. Go back\n  enter to submit answer · ←/→ to navigate fields · esc to interrupt';
const select='☐ Action\nWhich option?\n❯ 1. Continue\n  2. Cancel\nEnter to submit';
const color='색을 골라 주세요.\n> 1. 빨강\n  2. 파랑\n  ↑/↓ / tab Change Option · enter Submit\n? for shortcuts';
for(const [name,agent,screen,labels,key] of [
  ['안티그래비티가 명령을 묻고 안내가 여러 줄로 꺾인다','antigravity',agy,[/실행/,/이 대화/,/설정/,/취소/],'2'],
  ['안티그래비티가 번호 없이 폴더를 신뢰할지 묻는다','antigravity',trust,[/종료/,/신뢰/],'\x1b[B\r'],
  ['안티그래비티에 평소 상태 줄과 함께 질문이 뜬다','antigravity',color,[/빨강/,/파랑/],'2'],
  ['코덱스가 명령 실행을 묻는다','codex',codex,[/이번/,/이 대화/,/거절|아니|취소/],'2\r'],
  ['코덱스가 여러 질문 중 하나를 묻는다','codex',ask,[/계속.*추천/,/돌아/],'2\r'],
  ['클로드가 실행 여부를 묻는다','claude',claude,[/예|허용/,/다시 묻지|항상 허용/,/아니|거절/],'2'],
  ['클로드가 선택된 답의 제출을 기다린다','claude',select,[/계속/,/취소/],'2']
]){
  test(name,async t=>{
    const f=fixture(t,agent);
    await f.show(screen);
    assert.equal(f.s.status,'attention');assert.equal(f.s.prompt?.kind,'choice');
    assert.equal(f.ui.isOpen(),true);assert.equal(f.buttons.length,labels.length);
    const rows=Array.from(f.box.html.matchAll(/class="ap-label">([^<]+)/g),m=>m[1]);
    labels.forEach((regex,i)=>assert.match(rows[i],regex));
    assert.equal(f.typed.length,0,'화면을 보여 주기만 해서는 터미널에 답하지 않는다');
    f.buttons[1].onclick();f.buttons[1].onclick();
    assert.deepEqual(f.written.map(x=>[x.type,x.id,x.data]),[['input','one',key]]);
    await f.show(agent==='antigravity'?'>\n? for shortcuts':'❯ ');
    assert.equal(f.ui.isOpen(),false);
    assert.equal(f.s.prompt,null);
  });
}

test('대화 본문에 나온 선택지 예시나 번호 목록은 버튼으로 만들지 않는다',async t=>{
  for(const agent of ['antigravity','claude','codex']){
    const f=fixture(t,agent);
    const mark=agent==='antigravity'?'>':agent==='claude'?'❯':'›';
    for(const example of [agy,trust,ask,'1. 할 일\n2. 다른 일']){
      await f.show('Example:\n'+example+'\n─────────\n'+mark+'\n─────────\n? for shortcuts');
      assert.notEqual(f.s.status,'attention',agent);
      assert.equal(f.ui.isOpen(),false);
    }
  }
});
test('영문 안내만 바꾸고 명령어와 경로, 사용자 입력을 보존하며 특수문자를 안전하게 표시한다',async t=>{
  const f=fixture(t,'claude');
  await f.show(claude.replace('echo demo','echo "<a>" && cd C:\\Work').replace('echo *','echo "<a>" *'));
  assert.match(f.box.html,/명령/);assert.doesNotMatch(f.box.html,/Do you want to proceed|Bash command|<a>/);
  assert.match(f.box.html,/echo &quot;&lt;a&gt;&quot; &amp;&amp; cd C:\\Work/);
  assert.match(f.box.html,/echo &quot;&lt;a&gt;&quot; \*/);
  f.move();f.buttons[1].onclick();assert.equal(f.written.length,0);
  const src=fs.readFileSync(new URL('../daemon/server.mjs',import.meta.url),'utf8');
  assert.match(src,/noteExtra:.*CHOICE_NOTE/);
  for(const planner of ['', '플래너 안내']){
    const note=withFaceNote('문서 확인',[CHOICE_NOTE,planner].filter(Boolean).join(' '));
    assert.match(note,/선택지.*한국어/);
    assert.ok(note.includes(planner));
    assert.equal(stripFaceNote(note),'문서 확인');
  }
});
test('여러 항목 체크, 답 검토, 직접 입력, 확인할 수 없는 형식의 원문을 유지한다',async t=>{
  const f=fixture(t,'claude');
  await f.show('☐ 선택\n무엇을 고를까요?\n❯ 1. [ ] 항목 하나\n  2. [✔] 항목 둘\n  3. Type something.\nEnter to select · Tab/Arrow keys to navigate · Esc to cancel');
  assert.equal(f.s.prompt.multi,true);assert.equal(f.s.prompt.options[1].checked,true);
  assert.match(f.box.html,/직접 입력/);assert.match(f.box.html,/선택 완료/);
  f.actions[0].onclick();assert.equal(f.written[0].data,'\t');
  await f.show('Review your answers\nReady to submit your answers?\n❯ 1. Submit answers\n  2. Cancel');
  assert.match(f.box.html,/제출/);assert.match(f.box.html,/취소/);
  await f.show('Unknown prompt with <markup>\nPress enter to continue');
  assert.equal(f.s.prompt.kind,'raw');assert.match(f.box.html,/Unknown prompt with &lt;markup&gt;/);
  assert.match(f.box.html,/ap-free/);
});
test('터미널의 줄 입력형 선택은 번호와 Enter를 함께 전한다. 로그인 주소는 상자에 싣지 않는다',async t=>{
  const f=fixture(t,'antigravity');
  await f.show('https://example.invalid/secret\nSelect a plan for test@example.org:\n  1. Antigravity Starter Quota\n  2. Google AI Pro\nEnter plan number (1-2, or q to cancel): ');
  assert.equal(f.s.status,'attention');assert.match(f.box.html,/요금제/);
  assert.doesNotMatch(f.box.html,/example\.invalid|test@example/);assert.equal(f.typed.length,0);
  f.buttons[1].onclick();assert.equal(f.written[0].data,'2\r');
});
test('한 번에 한 줄씩 들어오는 예, 아니요 질문도 원래의 키로 답한다',async t=>{
  for(const agent of ['claude','codex','antigravity']){
    const f=fixture(t,agent);
    await f.show('Overwrite existing file config.json? (y/n)');
    assert.match(f.box.html,/덮어/);assert.match(f.box.html,/config\.json/);
    assert.match(f.box.html,/아니/);f.buttons[1].onclick();assert.equal(f.written[0].data,agent==='codex'?'n\r':'n');
  }
});
test('줄바꿈된 긴 선택 설명은 선택지를 밀어내지 않는다',()=>{
  const p=parseApproval(agy.replace('in this conversation','in this\n     conversation\n     \n    ').replace('for commands','for\n     commands\n     '));
  assert.equal(p.kind,'choice');assert.equal(p.options.length,4);
  assert.doesNotMatch(p.options.at(-1).desc,/Navigate|Amend|edit\/expand/);
});

test('안티그래비티의 한 줄 단축키와 별도의 입력 줄에서도 정확한 항목을 보낸다',async t=>{
  const f=fixture(t,'antigravity');
  for(const row of ['[y] Accept  [n] Cancel','[y] Accept\n[n] Cancel']){
    await f.show('Accept this file edit?\n'+row+'\nesc to cancel');
    assert.equal(f.s.status,'attention');
    assert.equal(f.buttons.length,2);assert.match(f.box.html,/수정/);
    assert.match(f.box.html,/허용/);assert.match(f.box.html,/취소/);
    f.buttons[1].onclick();assert.equal(f.written.at(-1).data,'n');
    await f.show('>\n? for shortcuts');
  }
});
test('숫자가 없는 안티그래비티 질문과 줄이 좁은 화면에서도 명령의 원문과 허용 범위를 보존한다',async t=>{
  const f=fixture(t,'antigravity',38);
  await f.show('Question 1/1: How should we proceed?\n> Continue\n  Go back\n↑/↓ / tab Change Option · enter Submit\n? for shortcuts');
  assert.equal(f.buttons.length,2);assert.match(f.box.html,/질문 1\/1/);assert.match(f.box.html,/계속/);
  await f.show(agy.replace('echo demo','echo "Esc to cancel"'));
  assert.equal(f.buttons.length,4);
  assert.match(f.box.html,/echo &quot;Esc to cancel&quot;/);assert.match(f.box.html,/이 대화/);
  assert.match(f.box.html,/설정에 저장/);assert.doesNotMatch(f.box.html,/allow in|Persist to|commands that/);
});
test('직전 질문이 남아 있어도 새 대화의 답변이나 작업 중인 화면을 가리지 않는다',async t=>{
  for(const agent of ['antigravity','claude','codex']){
    const f=fixture(t,agent);
    const old=agent==='antigravity'?agy:agent==='claude'?claude:codex;
    await f.show(old);assert.equal(f.ui.isOpen(),true);
    const work=agent==='antigravity'?'⡿  Generating...\nesc to cancel':'Working (3s • esc to interrupt)';
    await f.show(old+'\n'+Array(15).fill('다음 작업 내용을 보고 있습니다.').join('\n')+'\n'+work);
    assert.equal(f.s.status,'busy');assert.equal(f.ui.isOpen(),false);
  }
});
test('사용자가 누른 단추에서 터미널 쓰기까지 서비스별 키 순서를 지킨다',async t=>{
  for(const [agent,screen,expected] of [
    ['claude',claude,['2']],['codex',codex,['2','\r']],['antigravity',agy,['2']],['antigravity',trust,['\x1b[B','\r']]
  ]){
    const f=fixture(t,agent);
    f.ui.init({send:({id,data})=>f.sm.write(id,data)});
    await f.show(screen);
    f.buttons[1].onclick();f.buttons[1].onclick();
    await waitUntil(()=>f.typed.length>=expected.length);
    assert.deepEqual(f.typed,expected);
  }
});
async function waitUntil(check){
  const end=Date.now()+2500;
  while(!check()&&Date.now()<end)await new Promise(r=>setTimeout(r,20));
  assert.ok(check());
}

test('선택 중에는 입력 이력보다 방향키가 먼저 작동하고 다른 입력칸의 키를 가로채지 않는다',async t=>{
  const f=fixture(t,'claude');
  await f.show(claude);
  const e=(key,other={})=>({key,preventDefault(){this.defaultPrevented=true;},...other});
  for(const m of [{shiftKey:true},{ctrlKey:true},{keyCode:229},{isComposing:true},{defaultPrevented:true},{target:{closest:()=>null,tagName:'INPUT'}}]){
    assert.equal(f.ui.handleKey(e('2',m)),false);
  }
  assert.equal(f.written.length,0);
  const up=e('ArrowUp');
  assert.equal(f.ui.handleKey(up),true);assert.ok(up.defaultPrevented);
  assert.deepEqual(f.written.map(item=>item.data),['\x1b[A']);
  const main=source('main.js'),listener=main.slice(main.indexOf("ta.addEventListener('keydown'"));
  assert.ok(listener.indexOf('choiceKey(e)')>=0 && listener.indexOf('choiceKey(e)')<listener.indexOf('History.up()'));
  assert.match(listener,/choiceKey\(e\).*e\.stopPropagation\(\)/);
});
test('대화가 종료되거나 연결이 바뀌면 남아 있던 엔터를 보내지 않는다',async t=>{
  const examples=[];
  for(const mode of ['normal','exit','replace','dropping','account']){
    const f=fixture(t,'codex');
    f.ui.init({send:({id,data})=>f.sm.write(id,data)});
    await f.show(codex);
    f.buttons[1].onclick();
    if(mode==='exit')f.sm.live.delete('one');
    if(mode==='replace')f.sm.live.set('one',{});
    if(mode==='dropping')f.sm.live.get('one').dropping=true;
    if(mode==='account')f.sm.hooks.official={assertLive(){throw Error('changed');}};
    examples.push(f);
  }
  const last=fixture(t,'codex');last.sm.write('one','3\r');
  await waitUntil(()=>last.typed.length===2);
  assert.deepEqual(examples.map(f=>f.typed),[['2','\r'],['2'],['2'],['2'],['2']]);
});

test('파일, 웹 주소, 도구, 폴더 밖의 권한을 한국어로 구별하고 대상과 설정 위치를 유지한다',async t=>{
  const f=fixture(t,'antigravity');
  for(const [question,action,always,ko] of [
    ['Allow creation of this file?','Yes, allow creation','Yes, and always allow non-workspace access',/파일.*만들/],
    ['Allow access to this URL?','Yes, allow access',"Yes, and always allow access to 'https://example.org' in this conversation",/웹 주소/],
    ['Allow calling this tool?','Yes, allow tool call',"No, and always deny tool 'demo' (Persist to settings.json)",/도구/]
  ]){
    await f.show('Requesting permission for:\n  C:\\work\\README.md\nReason: outside workspace\n'+question+'\n> 1. '+action+'\n  2. '+always+'\n  3. No, cancel\n  ↑/↓ Navigate · tab Amend\nesc to cancel');
    assert.equal(f.buttons.length,3);assert.match(f.box.html,ko);
    assert.match(f.box.html,/작업 폴더 밖/);assert.match(f.box.html,/C:\\work\\README\.md/);
    assert.doesNotMatch(f.box.html,/Yes,|No,|Allow (creation|calling|access)|outside workspace|Persist to/);
    if(always.includes('settings'))assert.match(f.box.html,/demo.*거절.*설정에 저장.*settings\.json/);
    if(always.includes('https'))assert.match(f.box.html,/이 대화.*https:\/\/example\.org.*허용/);
  }
});
test('한도 초기화 확인은 숨기거나 대신 답하지 않고 원래 단축키로 고른다',async t=>{
  const f=fixture(t,'antigravity');
  await f.show('Reset quota\n[y] Yes, reset & retry  [n] Cancel\n? for shortcuts');
  assert.equal(f.buttons.length,2);assert.equal(f.typed.length,0);assert.match(f.box.html,/초기화.*다시 시도/);
  f.buttons[1].onclick();assert.equal(f.written[0].data,'n');
});
test('옛 질문을 빼고 지금 묻는 내용과 선택지 설명만 옮긴다',async t=>{
  const f=fixture(t,'codex');
  await f.show('Previous question?\nThat was done.\nWould you like to make the following edits?\n  Description: Apply proposed file edits\n  Destination:\n  C:\\work\\demo.txt\n› 1. Yes, proceed (y)\n  2. Yes, and don’t ask again for these files (a)\n  3. No, and tell Codex what to do differently (esc)');
  assert.doesNotMatch(f.box.html,/Previous question|That was done|Description:|Destination:|don’t|Yes,|No,/);
  assert.match(f.box.html,/C:\\work\\demo\.txt/);assert.match(f.box.html,/수정/);
  await f.show('Previous question?\nAll done.\nContinue? [Y/n]:\n? for shortcuts');
  assert.equal(f.s.prompt.kind,'yn');assert.match(f.box.html,/진행/);
  assert.doesNotMatch(f.box.html,/Previous question|All done|Continue/);
});
test('영어 질문에 번호와 취소 안내만 있어도 상자에서 선택한다',async t=>{
  for(const agent of ['claude','codex','antigravity']){
    const f=fixture(t,agent);
    await f.show('Which option would you prefer?\n❯ 1. Continue (Recommended)\n  2. Go back\nEsc to cancel');
    assert.equal(f.s.status,'attention');assert.equal(f.buttons.length,2);assert.match(f.box.html,/추천/);
  }
});

test('대화 전송 도중 선택 화면으로 바뀌면 대화에 쓸 엔터로 임의 승인하지 않는다',async t=>{
  const fixtures=[];
  for(const [agent,prompt] of [['claude',claude],['codex',ask],['antigravity',agy]]){
    const f=fixture(t,agent);fixtures.push(f);
    f.sm.hooks.official={assertLive(){},failed(){}};
    f.sm.send('one',agent==='antigravity'?'1':'요청을 확인해 주세요.');
    await f.show(prompt);
    f.s.lastOutputAt=Date.now()+1;
    assert.equal(f.ui.isOpen(),true);
  }
  await waitUntil(()=>fixtures.every(f=>f.sm.live.get('one').sending===false || f.typed.length>1));
  for(const f of fixtures)assert.deepEqual(f.typed,['\x1b[200~'+(f.s.agent==='antigravity'?'1':'요청을 확인해 주세요.')+'\x1b[201~']);
});
test('대화에 예, 아니요 질문 자체를 입력하면 평소처럼 보낸다',async t=>{
  const f=fixture(t,'antigravity'),example='Continue? (y/n)';
  f.sm.hooks.official={assertLive(){},failed(){}};
  f.sm.send('one',example);
  await f.show('> '+example+'\n? for shortcuts');
  f.s.lastOutputAt=Date.now()+1;
  await waitUntil(()=>f.typed.length>=2 || !f.sm.live.get('one').sending);
  assert.deepEqual(f.typed,['\x1b[200~'+example+'\x1b[201~','\r']);
});

test('첨부 미리보기, 입력 중인 질문과 들여쓴 글은 번호 없는 선택지가 아니다',async t=>{
  for(const [agent,mark] of [['claude','❯'],['codex','›'],['antigravity','>']]){
    const f=fixture(t,agent);
    for(const text of ['[Image #1]이 그림은 무엇인가요?\n  [첨부 파일]','어떻게 해야 하나요?\n  첫 번째 줄\n  두 번째 줄']){
      await f.show(mark+' '+text+'\n? for shortcuts');
      assert.equal(f.ui.isOpen(),false,agent);
    }
  }
});

test('폴더를 신뢰하기 전에 실제 대상 폴더와 허용 범위를 보여 준다',async t=>{
  const f=fixture(t,'codex');
  await f.show('> You are in C:\\work\\folder\n  Do you trust the contents of this directory? Working with untrusted contents comes with higher risk of prompt\n  injection. Trusting the directory allows project-local config, hooks, and exec policies to load.\n› 1. Yes, continue\n  2. No, quit\nPress enter to continue');
  assert.match(f.box.html,/C:\\work\\folder/);
  assert.match(f.box.html,/폴더를 신뢰하고 계속/);
  assert.doesNotMatch(f.box.html,/You are in|Trusting|untrusted|Yes,|No,/);
});
test('선택한 답의 검토 화면과 한국어 설명을 함께 표시하고 같은 설명을 두 번 적지 않는다',async t=>{
  const f=fixture(t,'claude');
  await f.show('☐ Color\nWhich color?\n❯ 1. Red\n     The color red\n  2. Blue\n     The color blue\nEnter to select');
  assert.match(f.box.html,/어떤 색/);
  assert.equal(f.box.html.match(/빨강/g)?.length,1);
  await f.show('Review your answers\n ● Which color?\n   → Blue\n ● Which fruits?\n   → Apple\nReady to submit your answers?\n❯ 1. Submit answers\n  2. Cancel\nEnter to submit');
  assert.match(f.box.html,/어떤 색/);assert.match(f.box.html,/파랑/);assert.match(f.box.html,/사과/);
  assert.doesNotMatch(f.box.html,/Which |Blue|Apple/);
});

// 2026-12-16 맥미니 실측(코덱스 0.167.0, 사용자 신고 "노란색 확인 필요가 떴는데 선택해도 터미널로 안 넘어감"):
// 코덱스가 답을 마치고 기다리는 화면인데, 답의 마지막 줄이 물음표로 끝나고 입력칸에 흐린 안내 글이 있으면
// 화면의 세 줄(작업 시간 · 안내 글 · 상태 줄)을 선택지로 읽어 확인 카드를 띄웠다. 물음이 없으니 무엇을 눌러도 반응이 없었다.
const DIM='\x1b[2m',NOT_DIM='\x1b[22m';
const codexIdle=hint=>['• 안녕하세요! IRIS 준비됐어요. 오늘은 무엇을 도와드릴까요?','','  Worked for 9s • 5:34 PM','',
  '› '+hint,'','  GPT-6.3-Astra high Fast · ~/IRIS · 파일 경로로 미리보기 제공'].join('\n');
test('코덱스가 물음표로 끝나는 답을 마치고 기다리는 화면은 확인 카드로 만들지 않는다',async t=>{
  for(const hint of ['Ask Codex to do anything','Explain this codebase','Summarize recent commits']){
    const f=fixture(t,'codex');
    await f.show(codexIdle(DIM+hint+NOT_DIM));
    assert.equal(f.s.status,'idle',hint);
    assert.equal(f.s.prompt??null,null,hint);assert.equal(f.ui.isOpen(),false,hint);
  }
});
test('흐린 글씨 정보가 없는 화면에서도 코덱스의 기본 안내 글은 빈 입력칸으로 읽는다',async t=>{
  const f=fixture(t,'codex');
  await f.show(codexIdle('Ask Codex to do anything'));
  assert.notEqual(f.s.status,'attention');
  assert.equal(f.s.prompt??null,null);assert.equal(f.ui.isOpen(),false);
});
test('입력칸의 안내 글을 걸러도 번호 없는 진짜 선택 화면과 사용자가 치던 글은 그대로 읽는다',async t=>{
  // 고르지 않은 줄만 흐리게 그리는 화면도 선택 화면이다(커서가 있는 줄은 흐리지 않다).
  const dimmed='Trust this folder?\n> No, exit\n'+DIM+'  Yes, I trust this folder'+NOT_DIM+'\n  ↑/↓ Navigate · enter Confirm\nesc to cancel';
  for(const screen of [trust,dimmed]){
    const f=fixture(t,'antigravity');
    await f.show(screen);
    assert.equal(f.s.status,'attention');assert.equal(f.buttons.length,2);
  }
  // 커서가 있는 줄까지 흐린 선택 화면이 있더라도(조작 안내가 함께 보이면) 입력칸으로 읽지 않는다.
  const allDim='Trust this folder?\n> '+DIM+'No, exit\n  Yes, I trust this folder'+NOT_DIM+'\n  ↑/↓ Navigate · enter Confirm\nesc to cancel';
  const g=fixture(t,'antigravity');
  await g.show(allDim);
  assert.equal(g.s.status,'attention');assert.equal(g.buttons.length,2);
});

// 2026-12-16 맥미니 실측(안티그래비티 1.5.31~1.5.32, 사용자 신고 "처음 쓸 때 터미널에서 골라야 하는데 대화창에 뜨지도 않음"):
// 홈 폴더마다(= IRIS 의 계정 폴더마다) 한 번, 로그인 뒤 첫 실행 안내 두 화면이 뜬다. 입력 칸이 없어 "준비 전(일하는 중)"으로 읽혀
// 대화 화면에는 아무것도 뜨지 않았고 첫 요청도 보내지 못했다. 둘째 화면은 약관과 자료 사용 동의라서 대신 눌러 주지 않는다.
const agyTheme=['    ▄▀▀▄','   ▀▀▀▀▀▀','Welcome to Antigravity CLI!',
  'Choose your color scheme:        ╭─────────────────────────────────────────────────────────────╮',
  '                                 │ > you: add a greeting function                              │',
  '  > terminal                     │                                                             │',
  "    light                        │   Here's the change:                                        │",
  '    solarized light              │                                                             │',
  '    colorblind-friendly light    │   3     import "fmt"                                        │',
  '    dark                         │   4                                                         │',
  '    solarized dark               │   5  -  func main() {                                       │',
  '    colorblind-friendly dark     │   5  +  func greet(name string) {                           │',
  '    tokyo night                  │   6  +      fmt.Printf("Hello, %s!\\n", name)                │',
  '                                 │   ⚙ tool: write_file main.go                                │',
  '                                 │   ✗ error: compilation failed                               │',
  '                                 │   → link: file:///path/to/main.go                           │',
  '                                 │   · dim: press Enter to continue                            │',
  '                                 ╰─────────────────────────────────────────────────────────────╯',
  '    [Next]','','  ↑/↓ Navigate · enter Confirm','',
  '                                                                               auto · Gemini 4 Hydrogen · high'].join('\n');
const agyTerms=['    ▄▀▀▄','   ▀▀▀▀▀▀','Terms of Service & Data Use',
  'AI coding agents are known to have certain security risks, including autonomous code execution, data',
  'exfiltration, prompt injection and supply chain risks. Ensure that you monitor and verify all actions taken by',
  'the agent.','--------------------------------------------------------------------------------------------------------------',
  '  > [x] Yes, I agree to help improve Antigravity CLI by allowing','      Google to collect and use my Interactions data,',
  '      subject to the Google Antigravity CLI Terms of Service','      and Google Privacy Policy. I understand I can',
  '      choose to opt out later whenever I want via my','      settings.','      Links:',
  '      - Terms of Service: https://antigravity.google/terms','      - Privacy Policy: https://policies.google.com/privacy','',
  '    [Previous]      [Done]','','  ↑/↓ Navigate · enter Toggle','',
  '                                                                               auto · Gemini 4 Hydrogen · high'].join('\n');
test('안티그래비티의 첫 실행 안내는 확인 필요로 알리고, 대신 누르지 않고 터미널에서 답하게 한다',async t=>{
  for(const [screen,step,words] of [[agyTheme,'theme',/색 테마/],[agyTerms,'terms',/약관/]]){
    const f=fixture(t,'antigravity');
    await f.show(screen);
    assert.equal(f.s.status,'attention',step);
    assert.deepEqual([f.s.prompt?.kind,f.s.prompt?.dialog,f.s.prompt?.step],['terminal','setup',step]);
    assert.equal(f.ui.isOpen(),true,step);
    assert.equal(f.buttons.length,0,'키를 보내는 단추를 만들지 않는다');assert.equal(f.actions.length,0);
    assert.match(f.box.html,/첫 실행 안내/);assert.match(f.box.html,words);assert.match(f.box.html,/터미널에서 답하기/);
    assert.doesNotMatch(f.box.html,/ap-free/,'글 입력칸도 붙이지 않는다');
    // 카드에서는 어떤 키도 터미널로 가지 않는다(Esc · Enter · 숫자 · 화살표)
    for(const key of ['\x1b','\r','1','\x1b[B'])assert.equal(f.ui.choose(key,{any:true}),false,step);
    for(const key of ['Enter','Escape','1','y','ArrowDown'])assert.equal(f.ui.handleKey({key,preventDefault(){}}),false,step);
    assert.equal(f.written.length,0,step);assert.equal(f.typed.length,0,'데몬도 스스로 답하지 않는다');
    // 사용자가 터미널에서 마치면 카드가 내려간다
    await f.show('>\n? for shortcuts');
    assert.equal(f.s.status,'idle',step);assert.equal(f.ui.isOpen(),false);assert.equal(f.s.prompt,null);
  }
});
test('대화 글에 첫 실행 안내와 같은 낱말이 나와도 입력 칸이 보이면 확인 필요로 읽지 않는다',async t=>{
  const f=fixture(t,'antigravity');
  await f.show('처음 켜면 이런 화면이 나옵니다.\n    [Next]\n  ↑/↓ Navigate · enter Confirm\n─────────\n>\n─────────\n? for shortcuts');
  assert.equal(f.s.status,'idle');assert.equal(f.ui.isOpen(),false);
  // 일하는 중에 같은 글이 화면 끝에 있어도 일하는 중이다
  await f.show('    [Previous]      [Done]\n  ↑/↓ Navigate · enter Toggle\n⡿  Generating...\nesc to cancel');
  assert.equal(f.s.status,'busy');assert.equal(f.ui.isOpen(),false);
});
