// 계정, 대화, 프로그램을 실제로 열지 않고 공식 로그인용 대시보드를 검사한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { TranscriptTail } from '../daemon/transcript.mjs';
import { recordAdapterFor } from '../daemon/agents/records.mjs';

const source = name => readFileSync(new URL('../app/' + name, import.meta.url), 'utf8');
const index = source('index.html'), main = source('main.js');
const js = source('official-gate.js'), css = source('official-gate.css');
const has = (text, re, note) => assert.ok(re.test(text), note);

test('Ctrl+D로 열던 대화 너비의 서랍과 예전 테마 다섯 가지를 유지한다', () => {
  const drawer = index.slice(index.indexOf('id="dash"'), index.indexOf('id="settings"'));
  assert.ok(drawer.includes('id="gate-dashboard"'), '공식 Gate도 기존 대시보드 서랍 안에 있어야 합니다.');
  for (const name of ['panel', 'graphite', 'forest', 'light', 'term']) {
    assert.ok(drawer.includes('value="' + name + '"'), name);
  }
  for (const label of ['지금 처리 중', '최근 요청', '입력', '출력', '캐시 읽기', '캐시 생성']) {
    assert.ok(drawer.includes(label), label);
  }
  has(css, /minmax\(0,\s*1\.45fr\)\s+minmax\(460px,\s*1fr\)/, '두 열의 폭');
  has(css, /@container[^{]*1100px/, '작은 서랍에서 한 열로 전환');
  assert.ok(!/\.ig-layer|\.ig-card|580px/.test(css), '별도의 좁은 계정 창이 없어야 합니다.');
  has(main, /openDrawer\('gate'/, '기존 열기·닫기 동작을 공유한다.');
  assert.ok(!/345[67]|\/api\/(action|dash|status)\b/.test(js), '예전 계정 중계기를 다시 가동하지 않습니다.');
});

// 화면이 쓰는 최소 기능만 제공한다. 실제 HTML에 없는 id를 참조하면 검사가 실패한다.
function fixture(data, connection = {ok:true}) {
  const events = new Map(), calls = [], dialogs = [], store = new Map(), ids = new Map();
  let now = Date.now(), nextTick;
  class Clock extends Date { static now() { return now; } }
  for (const [, id] of index.matchAll(/\bid="([^"]+)"/g)) {
    const flags = new Set();
    ids.set(id, {
      id, hidden: true, style: {}, dataset: {}, textContent: '', innerHTML: '',
      focus() {}, setAttribute() {}, querySelector() { return null; }, querySelectorAll() { return []; },
      contains() { return false; }, scrollIntoView() {},
      addEventListener(type, fn) { events.set(id + ':' + type, fn); },
      classList: {
        toggle(name, value) { if (value) flags.add(name); else flags.delete(name); },
        add(name) { flags.add(name); }, remove(name) { flags.delete(name); }, contains(name) { return flags.has(name); }
      }
    });
  }
  const get = id => ids.get(id);
  const document = { getElementById: get, hidden: false, addEventListener(type, fn) { events.set(type,fn); }, querySelector: () => null };
  const window = { addEventListener() {}, dispatchEvent() {}, location: {port: '1234'} };
  const localStorage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) };
  let consent = false;
  const fetch = async (url, options) => {
    calls.push({url, body: options.body && JSON.parse(options.body)});
    if (connection.hold) await new Promise(resolve=>{connection.release=resolve;});
    if (!connection.ok) throw Error('offline');
    if (connection.error && options.body) {
      connection.change?.(data);
      return {ok:false,status:409,json:async()=>({error:connection.error,gateReason:connection.reason||'busy'})};
    }
    return {ok: true, json: async () => structuredClone(data)};
  };
  vm.runInNewContext(source('icons.js'), {window});
  vm.runInNewContext(js, {
    document, window, localStorage, fetch, Event, location: window.location,
    Dialog: {
      confirm: async (message,opts) => {
        dialogs.push({message,...opts});
        return Array.isArray(consent) ? consent.shift() : consent;
      },
      alert: async (message,opts) => { dialogs.push({message,...opts}); }
    }, Date: Clock,
    setTimeout(fn) { nextTick = fn; return 1; }, clearTimeout() { nextTick = null; }
  });
  const gate = window.IrisGate;
  gate.configure({officialGate:true,accountUsage:true}, {uptime: 70});
  const click = async (action, agent, id='') => {
    const b = {dataset:{action,agent,id}};
    events.get('gate-dashboard:click')({target:{closest:()=>b}});
    await setImmediate();
  };
  const advance = async ms => { now += ms; nextTick?.(); await setImmediate(); };
  return {gate, get, calls, dialogs, events, store, click, advance, window, document, allow(choice=true) { consent = choice; }};
}

const accounts = () => ({
  claude: {state:'unselected', accounts:[], needsConsent:true},
  codex: {state:'ok', selected:'a', checked:Date.now(), usage:{d7:70, h5:40},
    accounts:[{id:'a', email:'first@example.org'}, {id:'b', email:'second@example.org'}]},
  antigravity: {state:'locked', accounts:[]}
});

test('조회 단추는 전체에 하나만 두고 계정 오른쪽에는 상태와 계정 관리 동작을 표시한다',async()=>{
  const data=accounts();
  data.codex.accounts.push({id:'c',email:'third@example.org',quota:{linked:true,usage:{d7:51},at:Date.now()}});
  const {gate,get,calls,click,window}=fixture(data);
  gate.open();await setImmediate();
  const rows=get('ig-rows').innerHTML, tools=get('ig-tools').innerHTML;
  assert.doesNotMatch(rows,/data-action="(?:refresh|link)"|조회 연결|조회 다시 연결|전환 후에도 조회/);
  assert.equal((tools.match(/data-action="refresh"/g)||[]).length,1);
  assert.match(tools,/전체 한도 조회/);
  assert.equal(get('dash-reload').hidden,true,'서랍 공용 새로고침과 중복되지 않는다');
  const ops=rows.split('<div class="ops">').slice(1).map(part=>part.split('</div>')[0]);
  assert.equal(ops.length,3);
  for(const [i,icon] of ['check','key','swap'].entries()){
    assert.ok(ops[i].includes(window.Icons.svg(icon,16)),icon);
    assert.ok(ops[i].includes(window.Icons.svg('close',16)));
    assert.match(ops[i],/aria-label="[^"]*목록에서 빼기"/);
  }
  assert.doesNotMatch(ops[0],/data-action="(?:connect|login)"/);
  assert.match(ops[0],/사용 중/);
  assert.match(ops[1],/data-action="login"[^>]+data-id="b"/);
  assert.match(ops[2],/data-action="switch"[^>]+data-id="c"/);
  await click('refresh','');
  const posts=calls.filter(c=>c.body);
  assert.equal(posts.length,1);
  assert.equal(posts[0].url,'/api/gate/refresh');
  assert.deepEqual(posts[0].body,{background:true});
  gate.close();
  assert.equal(get('dash-reload').hidden,false,'다른 기능의 새로고침은 다시 보인다');
});

// 2026-12-14 사용자 지정: 방금 확인한 값의 "사용량 확인 HH:MM:SS"는 화면에 적지 않는다 · 지금 쓰는 계정에는 노란 왕관을 단다.
test('방금 확인한 사용량에는 시각을 적지 않고, 사용 중인 계정에만 왕관을 단다',async()=>{
  const data=accounts();
  const at=Date.now()-10000;
  data.codex.usageAt=at;
  data.codex.accounts[0].quota={linked:true,usage:{d7:70,h5:40},at};
  data.codex.accounts.push({id:'c',email:'third@example.org',quota:{linked:true,usage:{d7:51},at}});
  const {gate,get,window}=fixture(data);
  gate.open();await setImmediate();
  const html=get('ig-rows').innerHTML;
  const rows=html.split('<div class="row').slice(1);
  const row=mail=>rows.find(r=>r.includes(mail));
  assert.doesNotMatch(html,/사용량 확인 \d/,'방금 확인한 값에는 확인 시각을 적지 않는다');
  assert.doesNotMatch(html,/class="usage-time[^"]*">사용량 확인 (?!실패|중)/);
  assert.doesNotMatch(row('first@example.org'),/사용량 확인 중/,'값을 방금 읽은 계정을 「확인 중」으로 보이지 않는다');
  assert.doesNotMatch(row('third@example.org'),/사용량 확인 중/);
  const crown=window.Icons.svg('crown',16);
  assert.ok(crown.includes('<path'),'왕관 아이콘이 아이콘 목록에 있다');
  assert.notEqual(crown,window.Icons.svg('plug',16),'왕관은 모르는 이름의 대신 그림(plug)이 아니다');
  assert.equal(html.split('class="crown"').length-1,1,'왕관은 하나뿐이다');
  assert.ok(row('first@example.org').includes('class="crown"') && row('first@example.org').includes(crown),'사용 중인 계정에 왕관');
  assert.ok(row('first@example.org').indexOf('class="crown"')<row('first@example.org').indexOf('class="name"'),'왕관은 이름 앞에 온다');
  assert.ok(!row('second@example.org').includes('crown') && !row('third@example.org').includes('crown'),'다른 계정에는 왕관이 없다');
  assert.match(css,/#gate-dashboard \.who \.crown\s*\{[^}]*color:\s*#f2b90f/,'왕관은 노란색이다');
  assert.doesNotMatch(html,/👑|♛|♚/,'이모지 · 글자 왕관을 쓰지 않는다');
  gate.close();
});

test('지난 값에도 확인 시각을 적지 않고 막대만 흐리게 하며, 확인 중인 계정에는 왕관을 달지 않는다',async()=>{
  const data=accounts();
  data.codex.accounts[1].quota={usage:{d7:17,h5:68},at:Date.now()-3600000,cached:true,linked:true};
  data.codex.pending=true;
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const html=get('ig-rows').innerHTML;
  // 2026-12-14 사용자 지정: 계정 줄의 「마지막 확인 HH:MM:SS」 삭제 — 지난 값은 흐린 막대로만 구별하고 시각은 막대의 말풍선에 남는다
  assert.doesNotMatch(html,/마지막 확인|usage-time warn/,'계정 줄에 확인 시각을 적지 않는다');
  assert.match(html,/class="gauges cached"/,'지난 값은 흐린 막대로 구별한다');
  assert.match(html,/title="[^"]*\d{2}:\d{2}:\d{2} 확인/,'확인한 시각은 막대의 말풍선에 남는다');
  assert.ok(!html.includes('class="crown"'),'로그인을 확인하는 중에는 왕관을 달지 않는다');
  gate.close();
});

test('선택하지 않은 계정은 마지막 확인 시각과 필요한 로그인 안내를 함께 표시한다',async()=>{
  const data=accounts();
  const at=Date.now()-10000;
  data.codex.accounts[1].quota={usage:{d7:17,h5:68},at,cached:true,linked:false};
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const rows=get('ig-rows').innerHTML;
  assert.match(rows,/사용한 비율/);
  assert.match(rows,/<b>30%<\/b>/);
  assert.match(rows,/<b>83%<\/b>/);
  assert.match(rows,/<b>32%<\/b>/);
  assert.doesNotMatch(rows,/마지막 확인/);
  assert.match(rows,/class="gauges cached"/);
  assert.match(rows,/로그인 필요/);
  assert.match(rows,/data-action="login"/);
  assert.doesNotMatch(rows,/data-action="link"/);
  assert.doesNotMatch(rows,/<b>70%<\/b>/);
  gate.close();
});

// 실제로 그려진 위쪽 단추를 찾아 누른다. 확인창에는 아무 답도 주지 않는다.
function addButton(get,agent) {
  const button=get('ig-tools').innerHTML.match(new RegExp('<button [^>]*data-agent="'+agent+'"[^>]*>[^<]*계정 추가하기</button>'))?.[0];
  assert.ok(button,agent);
  assert.doesNotMatch(button,/ disabled/);
  return button.match(/data-action="([^"]+)"/)[1];
}
for(const agent of ['claude','codex','antigravity'])for(const extra of [false,true]){
  test(agent+' '+(extra?'추가':'첫')+' 계정은 확인이나 이메일 입력 없이 공식 로그인을 한 번만 시작한다',async()=>{
    const data=accounts();
    data[agent]=extra?{state:'ok',selected:'x',accounts:[{id:'x',email:'first@example.org'}]}:
      {state:'unselected',accounts:[],needsConsent:agent==='claude'};
    const connection={ok:true};
    const {gate,get,calls,click,dialogs}=fixture(data,connection);
    let openings=0;
    gate.configure({officialGate:true,accountUsage:true},{openingBrowser:()=>openings++});
    gate.open();await setImmediate();
    const action=addButton(get,agent);
    assert.equal(calls.filter(c=>c.body).length,0);
    connection.hold=true;
    try{
      const first=click(action,agent);
      assert.equal(calls.filter(c=>c.body).length,1,'누르는 즉시 로그인 요청을 보낸다');
      await first;
      await click(action,agent);
      const sent=calls.filter(c=>c.body);
      assert.equal(sent.length,1);
      assert.equal(sent[0].url,extra?'/api/gate/link':'/api/gate/connect');
      assert.deepEqual(sent[0].body,{agent,id:null,consent:true,...(!extra?{firstAccount:true}:{}),
        ...(agent==='claude'?{allowClaudeSubscription:true}:{})});
      assert.equal(dialogs.length,0);
      assert.equal(openings,1,'브라우저가 열릴 때 아이리스가 다시 앞으로 나오지 않는다');
    }finally{connection.hold=false;connection.release?.();gate.close();}
  });
}

test('구글에서 이미 로그인한 계정은 한 번 눌러 재확인하고 선택한다',async()=>{
  const data=accounts();
  data.antigravity={state:'mismatch',selected:'x',actual:'next@example.org',
    accounts:[{id:'x',email:'old@example.org'},{id:'y',email:'next@example.org'}]};
  const {gate,get,calls,dialogs,click,allow}=fixture(data);
  gate.open();await setImmediate();
  const rows=get('ig-rows').innerHTML;
  // 2026-12-14 사용자 지정: 구글 계정 줄에 「구글 로그인 완료 · 필요」 글을 적지 않는다 — 단추(화살표 = 이 계정 사용, 열쇠 = 로그인)로 구별한다
  assert.doesNotMatch(rows,/구글 로그인 완료|구글 로그인 필요/);
  assert.match(rows,/data-action="adopt" data-agent="antigravity" data-id="y"/);
  assert.match(rows,/data-action="connect" data-agent="antigravity" data-id="x"/);
  await click('adopt','antigravity','y');
  assert.equal(dialogs.length,0);
  assert.equal(calls.at(-1).url,'/api/gate/adopt');
  assert.equal(calls.at(-1).body.expected,'next@example.org');
  gate.close();
});

test('저장한 계정은 전환 한 번으로 선택하고 브라우저나 확인창을 열지 않는다',async()=>{
  for(const agent of ['claude','codex']){
    const data=accounts();
    data[agent]=data.codex;
    data[agent].accounts[1].quota={linked:true,switchable:true};
    const {gate,get,calls,click,window,dialogs}=fixture(data);
    window.irisHost={connectCodex:()=>assert.fail('다시 로그인하지 않음')};
    gate.open();await setImmediate();
    assert.ok(get('ig-rows').innerHTML.includes('data-action="switch" data-agent="'+agent+'" data-id="b"'));
    await click('switch',agent,'b');
    assert.equal(dialogs.length,0);
    assert.equal(calls.at(-1).url,'/api/gate/switch');
    assert.equal(calls.at(-1).body.from,'a');
    assert.equal(calls.at(-1).body.id,'b');
    gate.close();
  }
});

test('이전 버전의 계정 관리 프로그램이 실행 중이면 저장한 계정을 덮는 로그인 요청을 보내지 않는다',async()=>{
  const data=accounts();
  data.codex.accounts[1].quota={linked:true};
  const {gate,get,click,window,calls,dialogs,allow}=fixture(data);
  allow();window.irisHost={connectCodex:()=>assert.fail('기존 프로그램에는 로그인 요청을 보내지 않는다')};
  gate.open();await setImmediate();
  assert.match(get('ig-rows').innerHTML,/data-action="switch" data-agent="codex" data-id="b"/);
  await click('switch','codex','b');
  assert.match(get('ig-info').textContent,/다시 열어/);
  await click('connect','codex','b');
  assert.equal(calls.filter(c=>c.body).length,0);
  assert.equal(dialogs.length,0);
  gate.close();
});

test('선택한 계정을 뺀 뒤 클로드 연결 허용을 안내하고 남은 로그인만 사용한다',async()=>{
  const data=accounts();
  data.claude={state:'unselected',selected:null,needsConsent:true,message:'계정을 선택해 주세요.',
    accounts:[{id:'x',email:'kept@example.org',quota:{linked:true,switchable:true}}]};
  const {gate,get,click,calls,dialogs}=fixture(data);
  gate.open();await setImmediate();
  assert.match(get('ig-rows').innerHTML,/이 계정 사용.*허용합니다/);
  await click('switch','claude','x');
  assert.equal(dialogs.length,0);
  assert.deepEqual(calls.at(-1),{url:'/api/gate/switch',body:{
    agent:'claude',id:'x',consent:true,from:null,allowClaudeSubscription:true}});
  gate.close();
});

test('열쇠 한 번으로 해당 계정만 로그인한다. 대화 계정은 바꾸지 않는다',async()=>{
  const data=accounts();
  data.claude={state:'ok',selected:'x',accounts:[{id:'x',email:'main@example.org'},{id:'y',email:'other@example.org'}]};
  const {gate,get,calls,click,window,dialogs}=fixture(data);
  let attempts=0;
  window.irisHost={connectCodex(){throw Error('전환 금지');},linkCodex:async id=>{
    attempts++;assert.equal(id,'b');return {status:200,data};
  }};
  gate.open();await setImmediate();
  assert.match(get('ig-tools').innerHTML,/data-action="link" data-agent="codex"/);
  await click('login','codex','b');
  assert.equal(attempts,1);
  await click('login','claude','y');
  assert.equal(dialogs.length,0);
  assert.equal(calls.at(-1).url,'/api/gate/link');
  assert.equal(calls.at(-1).body.allowClaudeSubscription,true);
  assert.equal(calls.at(-1).body.id,'y');
  gate.close();
});

test('열쇠를 연달아 눌러도 로그인은 한 번이다. 연결 후에는 화살표로 바로 전환한다',async()=>{
  const data=accounts(),connection={ok:true};
  const {gate,dialogs,calls,click,allow}=fixture(data,connection);
  gate.open();await setImmediate();
  connection.hold=true;
  await click('login','codex','b');await click('login','codex','b');
  assert.equal(dialogs.length,0);
  assert.deepEqual(calls.filter(x=>x.body),[{url:'/api/gate/link',body:{agent:'codex',id:'b',consent:true}}]);
  connection.hold=false; connection.release(); await setImmediate();
  data.codex.accounts[1].quota={linked:true,switchable:true,usage:{d7:30}};
  gate.onChange();await setImmediate();
  assert.equal(calls.filter(x=>x.body).length,1);
  await click('switch','codex','b');
  assert.equal(dialogs.length,0);
  assert.equal(calls.at(-1).url,'/api/gate/switch');
  assert.equal(calls.at(-1).body.id,'b');
  gate.close();
});

test('사용 중이던 계정의 재로그인 열쇠도 질문 없이 해당 계정만 연결한다',async()=>{
  for(const agent of ['claude','codex','antigravity']){
    const data=accounts();
    data[agent]={state:'auth',selected:'x',accounts:[{id:'x',email:'old@example.org'}]};
    const {gate,dialogs,calls,click,get}=fixture(data);
    gate.open();await setImmediate();
    const key=get('ig-rows').innerHTML.match(new RegExp('<button [^>]*data-agent="'+agent+'" data-id="x"[^>]*class="sign-in"[^>]*>'))?.[0];
    assert.ok(key);
    await click(key.match(/data-action="([^"]+)"/)[1],agent,'x');
    assert.equal(dialogs.length,0);
    assert.equal(calls.filter(x=>x.body).length,1);
    assert.equal(calls.at(-1).url,'/api/gate/connect');
    assert.equal(calls.at(-1).body.id,'x');
    assert.equal(calls.at(-1).body.sameAccountOnly,true);
    gate.close();
  }
});

test('다른 창에서 로그인을 마쳤거나 일시적인 조회 실패만 있으면 열쇠로 다시 로그인을 시작하지 않는다',async()=>{
  const data=accounts(),{gate,get,calls,dialogs,click,allow}=fixture(data);
  gate.open();await setImmediate();
  allow();
  for(const issue of [null,'unavailable']){
    data.codex.accounts[1].quota={linked:true,issue};
    gate.onChange();await setImmediate();
    assert.doesNotMatch(get('ig-rows').innerHTML,/data-action="login"/);
    await click('login','codex','b');
  }
  assert.equal(dialogs.length,0);
  assert.equal(calls.filter(x=>x.body).length,0);
  gate.close();
});

test('사용할 수 없는 단추나 오래된 추가 요청으로는 로그인 또는 계정 변경을 시작하지 않는다',async()=>{
  const data=accounts(),{gate,dialogs,calls,click,get}=fixture(data);
  gate.open();await setImmediate();
  assert.doesNotMatch(get('ig-tools').innerHTML,/data-agent="antigravity"/);
  await click('connect','antigravity');
  await click('link','antigravity');
  await click('connect','codex');
  await click('link','claude');
  await click('link','codex','b');
  await click('register','codex');
  for(const state of [{pending:true},{linking:true},{state:'damaged'}]){
    data.codex={...accounts().codex,...state};
    gate.onChange();await setImmediate();
    assert.match(get('ig-tools').innerHTML,/data-agent="codex"[^>]* disabled/);
    await click('link','codex');
  }
  assert.equal(calls.filter(x=>x.body).length,0);
  assert.equal(dialogs.length,0);
  gate.close();
});

test('대시보드에는 연결 상태를 표시하고 포트 번호를 넣지 않는다', async () => {
  const {gate,get}=fixture(accounts());
  gate.open(); await setImmediate();
  assert.equal(get('ig-live').textContent,'연결됨');
  assert.equal(get('ig-port'),undefined);
  assert.doesNotMatch(js,/location\??\.port/);
  assert.match(get('ig-tools').innerHTML,/＋ Codex 계정 추가하기/);
  gate.close();
});

test('변경, 재로그인, 목록에서 빼기와 한도 안내의 제목과 네모 목록을 구분한다', async () => {
  const data=accounts(), {gate,click,dialogs,calls}=fixture(data);
  gate.open(); await setImmediate();
  await click('connect','codex','b');
  assert.match(dialogs.at(-1).html,/다음 요청부터/);
  assert.match(dialogs.at(-1).html,/이전.*첨부/);
  assert.equal(dialogs.at(-1).okLabel,'이 계정 사용');
  assert.match(dialogs.at(-1).title,/second@example\.org/);
  await click('connect','codex','a');
  assert.equal(dialogs.at(-1).okLabel,'다시 로그인');
  await click('forget','codex','b');
  assert.match(dialogs.at(-1).html,/대화 기록/);
  for(const kind of ['limit','auth','context'])await gate.onIssue({kind,agent:'codex'});
  assert.equal(dialogs.length,6);
  for(const d of dialogs){
    assert.match(d.html,/<ul class="ig-points">/);
    assert.ok((d.html.match(/<li>/g)||[]).length>=2);
    assert.doesNotMatch(d.html,/<br|로그인하기/);
  }
  assert.match(css,/\.ig-points\s*\{[^}]*list-style(?:-type)?:\s*square/);
  assert.ok(calls.every(c=>!c.body));
  gate.close();
});

test('최근 요청은 실제 토큰 수를 생략하지 않고 미확인과 0을 다르게 그린다', async()=>{
  const {gate,get}=fixture(accounts());
  gate.open(); await setImmediate();
  gate.usage({in:1234567,out:0,cacheRead:1721,cacheCreation:-1});
  assert.deepEqual(['input','output','read','create'].map(k=>get('ig-'+k).textContent),
    ['1,234,567','0','1,721','—']);
  gate.close();
});

test('코덱스의 누적 합계를 최근 요청으로 표시하지 않고, 입력과 출력이 빠진 경우도 0으로 채우지 않는다',async()=>{
  const {gate,get}=fixture(accounts());
  gate.open();await setImmediate();
  const tail=new TranscriptTail('','codex');
  const show=info=>{
    recordAdapterFor('codex').parseRecord(tail,{type:'event_msg',payload:{type:'token_count',info}});
    gate.usage(tail.lastUsage);
    return ['input','output','read','create'].map(key=>get('ig-'+key).textContent);
  };
  const total_token_usage={input_tokens:900001,output_tokens:9988,total_tokens:909989};
  assert.deepEqual(show({last_token_usage:{input_tokens:200,output_tokens:0},total_token_usage}),['200','0','—','—']);
  assert.deepEqual(show({model_context_window:128000,total_token_usage}),['—','—','—','—']);
  assert.equal(tail.window,128000);
  assert.deepEqual(show({last_token_usage:{output_tokens:42}}),['—','42','—','—']);
  assert.deepEqual(show({last_token_usage:{input_tokens:0,output_tokens:-1}}),['0','—','—','—']);
  assert.deepEqual(show({last_token_usage:{input_tokens:6005,cached_input_tokens:4000}}),['6,005','—','4,000','—']);
  gate.close();
});

test('코덱스 단추를 한 번 누르면 데스크톱 창에서 공식 브라우저만 한 번 연다',async()=>{
  let bridge;
  const messages=[];
  vm.runInNewContext(source('electron/preload.cjs'),{require:()=>({
    contextBridge:{exposeInMainWorld(name,api){if(name==='irisHost')bridge=api;}},
    ipcRenderer:{invoke:(...args)=>messages.push(args)}
  })});
  bridge.connectCodex(null);bridge.linkCodex(null);bridge.connectCodex('existing');bridge.connectCodex('current',true);
  assert.deepEqual(messages,[['iris:connect-codex',null,'first'],['iris:connect-codex',null,'link'],
    ['iris:connect-codex','existing','connect'],['iris:connect-codex','current','reauth']]);
  for(const extra of [false,true]){
    const data=accounts();
    if(!extra)data.codex={state:'unselected',accounts:[]};
    const {gate,calls,window,dialogs,click,get}=fixture(data);
    const opens=[];
    gate.configure({officialGate:true,accountUsage:true},{openingBrowser:()=>opens.push('focus')});
    const start=(op,id)=>{
      opens.push([op,id]);
      const busy=extra?{linking:true}:{pending:true,state:'pending'};
      return {status:200,data:{...data,codex:{...data.codex,...busy}}};
    };
    window.irisHost={connectCodex:id=>start('connect',id),linkCodex:id=>start('link',id)};
    gate.open();await setImmediate();
    const action=addButton(get,'codex');
    await click(action,'codex');
    await click(action,'codex');
    assert.deepEqual(opens,['focus',[extra?'link':'connect',null]]);
    assert.equal(dialogs.length,0);
    assert.ok(get('ig-rows').innerHTML.includes('data-action="'+(extra?'cancel-link':'cancel')+'"'));
    assert.ok(calls.every(c=>!c.body));
    gate.close();
  }
});

test('코덱스 브라우저가 열린 직후에는 아이리스가 앞창을 되찾지 않고 다음 클릭은 원래대로 작동한다',async()=>{
  const source=main.slice(main.indexOf('  let refocusAt ='),main.lastIndexOf('})();'));
  const handoff=main.match(/openingBrowser:\s*([^,\n]+)/)?.[1];
  assert.ok(handoff);
  const timers=new Map();
  let click,called=0,id=0;
  const focus=vm.runInNewContext(source+'\n('+handoff+')',{
    document:{hasFocus:()=>false,addEventListener:(name,fn)=>{if(name==='pointerdown')click=fn;}},
    window:{irisHost:{refocus:async()=>{called++;}}},
    setTimeout:fn=>{timers.set(++id,fn);return id;}, clearTimeout:k=>timers.delete(k)
  });
  click();focus();
  for(const fn of [...timers.values()])fn();
  assert.equal(called,0);
  click();
  for(const fn of [...timers.values()])fn();
  assert.equal(called,1);
});

test('클로드 계정 추가와 재로그인 오류는 공식 로그인 안내를 한 번만 표시한다',async()=>{
  const data=accounts(),{gate,get}=fixture(data);
  data.claude.problem='browser';
  gate.open();await setImmediate();
  const count=()=>get('ig-rows').innerHTML.match(/기본 브라우저 설정/g)?.length;
  assert.equal(count(),1);
  delete data.claude.problem;
  data.claude.linkProblem='browser';
  gate.onChange();await setImmediate();
  assert.equal(count(),1);
  gate.close();
});

test('코덱스 연결 화면이 열리지 않으면 한 번만 시도하고 오류를 알려 준다',async()=>{
  const data=accounts(), {gate,calls,window,dialogs,click,get}=fixture(data);
  data.codex={state:'unselected',accounts:[]};
  let attempts=0;
  window.irisHost={connectCodex:async()=>{attempts++;return {
    status:409,data:{gateReason:'browser',error:'브라우저를 열지 못했습니다.'}
  };}};
  gate.open();await setImmediate();
  await click(addButton(get,'codex'),'codex');
  assert.equal(dialogs.length,0);
  assert.equal(attempts,1);
  assert.ok(calls.every(c=>!c.body));
  assert.match(get('ig-info').textContent,/브라우저를 열지 못했습니다/);
  assert.equal(get('ig-live').textContent,'연결됨');
  data.codex.problem='browser';
  gate.onChange();await setImmediate();
  const allNotices=()=>get('ig-info').textContent+get('ig-rows').innerHTML;
  assert.equal((allNotices().match(/브라우저를 열지 못했습니다/g)||[]).length,1);
  gate.close();gate.open();await setImmediate();
  assert.match(allNotices(),/브라우저를 열지 못했습니다/);
  assert.doesNotMatch(allNotices(),/취소했습니다/);
  gate.close();
});

test('공식 로그인 창이 열리지 않았다는 안내는 한 번만 보여 주고 다시 시도할 수 있다',async()=>{
  const data=accounts(),{gate,window,click,allow,get}=fixture(data);
  data.codex.accounts[1].quota={linked:true,issue:'login'};
  window.irisHost={linkCodex:async()=>({status:409,data:{gateReason:'browser',error:'브라우저를 열지 못했습니다.'}})};
  gate.open();await setImmediate();
  assert.match(get('ig-rows').innerHTML,/다시 로그인/);
  allow();await click('login','codex','b');
  assert.match(get('ig-info').textContent,/브라우저를 열지 못했습니다/);
  data.codex.linkProblem='browser';
  gate.onChange();await setImmediate();
  assert.equal(get('ig-info').textContent,'');
  assert.match(get('ig-rows').innerHTML,/브라우저를 열지 못했습니다/);
  gate.close();
});

test('한도 조회 실패는 로그인 만료와 구별한다. 지난 값이 있어도 두 상태를 구분할 수 있다',async()=>{
  const data=accounts(),{gate,get}=fixture(data);
  const quota={linked:true,issue:'unavailable',cached:true,at:Date.now(),usage:{d7:23}};
  data.codex.accounts[1].quota=quota;
  gate.open();await setImmediate();
  const rows=()=>get('ig-rows').innerHTML;
  assert.match(rows(),/class="gauges cached"/);
  assert.match(rows(),/사용량 확인 실패/);
  assert.doesNotMatch(rows(),/data-action="login"/);
  quota.issue='login';
  gate.onChange();await setImmediate();
  assert.match(rows(),/class="gauges cached"/);
  assert.doesNotMatch(rows(),/마지막 확인/);
  assert.match(rows(),/다시 로그인/);
  assert.match(rows(),/data-action="login"/);
  gate.close();
});

test('대시보드를 열고 닫거나 연결이 돌아오면 화면 상태를 전달하고 다시 읽는다',async()=>{
  const {gate,calls,document,events}=fixture(accounts());
  const flags=[];
  gate.configure({officialGate:true},{visible:flag=>flags.push(flag)});
  gate.open();await setImmediate();
  document.hidden=true;events.get('visibilitychange')();await setImmediate();
  document.hidden=false;events.get('visibilitychange')();await setImmediate();
  gate.onReconnect();await setImmediate();
  gate.close();
  assert.deepEqual(flags,[true,false,true,true,false],'새로 연결된 창에도 현재 보이는 상태를 보낸다');
  assert.equal(calls.length,3);
  assert.ok(calls.every(c=>!c.body));
});

test('사용량을 받은 시각과 로그인 확인 시각은 서로 달라도 된다', async()=>{
  const data=accounts();
  data.codex.checked=new Date(2026,1,1,19,41,42).getTime();
  data.codex.usageAt=new Date(2026,1,1,17,21,23).getTime();
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const rows=()=>get('ig-rows').innerHTML;
  assert.match(rows(),/17:21:23/);
  assert.doesNotMatch(rows(),/19:41:42/);
  data.codex.usage=null;data.codex.usageAt=null;data.codex.usageUnavailable=true;
  gate.onChange();await setImmediate();
  assert.match(rows(),/사용량 확인 실패/);
  assert.doesNotMatch(rows(),/17:21:23|<b>30%/);
  gate.close();
});

test('이전 로그인 실패와 현재 일치하는 계정을 구별하고 확인 후에는 안내를 지운다', async () => {
  const data=accounts();
  data.codex.problem='failed';
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const rows=()=>get('ig-rows').innerHTML;
  has(rows(),/직전 로그인 시도.*선택한 계정과 일치/,'직전 시도와 현재 상태를 함께 알린다');
  data.codex.state='mismatch';gate.onChange();await setImmediate();
  assert.ok(!rows().includes('선택한 계정과 일치'));
  has(rows(),/로그인을 끝내지 못했습니다/,'실제로 다른 계정이면 확인하라고 알린다');
  data.codex.state='ok';data.codex.problem=null;gate.onChange();await setImmediate();
  assert.ok(!rows().includes('직전 로그인 시도'));
  assert.ok(!rows().includes('로그인을 끝내지 못했습니다'));
  // 잘 끝난 일은 글로 알리지 않는다(2026-12-14 사용자 지정 "이런 문구들은 아예 다 안 뜨게")
  data.codex.problem='existing';gate.onChange();await setImmediate();
  const codexPart=()=>rows().split('data-group="codex"').at(-1).split('data-group="antigravity"')[0];
  assert.doesNotMatch(rows(),/이미 목록에 있는 계정/);
  assert.doesNotMatch(codexPart(),/class="row note/);
  assert.doesNotMatch(rows(),/직전 로그인 시도/);
  data.codex.problem='cancelled';gate.onChange();await setImmediate();
  assert.doesNotMatch(rows(),/취소했습니다/);
  assert.doesNotMatch(codexPart(),/class="row note/);
  data.codex.problem=null;
  for(const kind of ['existing','cancelled','unchanged','added']){
    data.codex.linkProblem=kind;gate.onChange();await setImmediate();
    assert.doesNotMatch(codexPart(),/class="row note/,kind+': 안내 글 없음');
  }
});

test('계정 이름 바로 아래에 개별 구독제를 표시한다. 모르는 계정에는 추정값을 쓰지 않는다',async()=>{
  const data=accounts();
  data.claude={state:'ok',selected:'one',accounts:[{id:'one',email:'one@example.org',plan:'Claude Max 20x'}]};
  data.codex.accounts[0].plan='ChatGPT Pro';
  data.codex.accounts[1].plan='ChatGPT Plus';
  data.antigravity={state:'ok',selected:'g',accounts:[{id:'g',email:'google@example.org'}]};
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const rows=()=>get('ig-rows').innerHTML.split('<div class="who">').slice(1).map(x=>x.split('</div>')[0]);
  const labels=rows().map(row=>row.match(/<\/b><span[^>]*>([^<]+)<\/span>/)?.[1]);
  assert.deepEqual(labels,['Claude Max 20x','ChatGPT Pro','ChatGPT Plus','구독제 미확인']);
  data.codex.accounts[0].plan='<img src=x>';
  gate.onChange();await setImmediate();
  assert.doesNotMatch(rows()[1],/<img/);
  gate.close();
});

test('모든 서비스와 모델의 막대는 쓴 만큼 채우고 색은 헤더와 같은 잔량에서 바뀐다',async()=>{
  const data=accounts();
  for(const agent of ['claude','codex','antigravity']){
    data[agent]={state:'ok',selected:agent,accounts:[{id:agent,email:agent+'@example.org'}]};
  }
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  for(const [n,color] of [[100,'ok'],[40.5,'ok'],[40.4,'warn'],[40,'warn'],[15.5,'warn'],[15,'bad'],[0.2,'bad'],[0,'bad']]){
    for(const s of Object.values(data))s.usage={d7:n,h5:n,fable:n};
    gate.onChange();await setImmediate();
    const rows=get('ig-rows').innerHTML;
    const colors=Array.from(rows.matchAll(/class="fill ([a-z0-9]+)"/g),m=>m[1]);
    assert.deepEqual(colors,Array(7).fill(color),String(n));
    const widths=Array.from(rows.matchAll(/style="width:([\d.]+)%"/g),m=>Number(m[1]));
    assert.deepEqual(widths,Array(7).fill(100-n));
    if(n===0)assert.match(rows,/class="gauge bad"[^>]*>.*<b>100%<\/b>/);
  }
  for(const color of ['ok','warn','bad'])assert.ok(css.includes('.fill.'+color));
  assert.doesNotMatch(css,/\.fill\.[hc][57f]\b/);
  gate.close();
});

// 2026-12-15 사용자 지정: 추가한 순서라서 gh01 이 맨 아래에 있었다 · 유료 계정의 Claude · GPT 몫은 보여 주지 않는다.
test('계정은 이름순으로 나열하고 안티그래비티에는 제미나이 사용량만 보인다',async()=>{
  const data=accounts();
  const mails=['sejun@example.org','gh10@example.org','gh03@example.org','gh01@example.org'];
  data.antigravity={state:'ok',selected:'gh03@example.org',usage:{d7:50,h5:60,other7:70,other5:80},
    accounts:mails.map(email=>({id:email,email,quota:{linked:true,switchable:true}}))};
  data.codex.accounts.reverse();
  const before=structuredClone(data);
  const {gate,get,calls}=fixture(data);
  gate.open();await setImmediate();
  const html=get('ig-rows').innerHTML,google=html.slice(html.indexOf('data-group="antigravity"'));
  const names=part=>Array.from(part.matchAll(/<b title="([^"]+)">/g),m=>m[1]);
  const sorted=['gh01@example.org','gh03@example.org','gh10@example.org','sejun@example.org'];
  assert.deepEqual(names(google),sorted);
  assert.deepEqual(names(html).slice(0,2),['first@example.org','second@example.org']);
  assert.match(google,/Gemini 7일/);
  assert.match(google,/Gemini 5시간/);
  assert.doesNotMatch(google,/Claude|GPT/);
  // 설정의 「계정」도 같은 순서와 같은 상태를 쓰고, 읽기만 한다.
  const groups=await gate.registered();
  const rows=groups.find(g=>g.agent==='antigravity').accounts;
  assert.deepEqual(Array.from(rows,a=>a.email),sorted);
  assert.deepEqual(Array.from(rows).filter(a=>a.inUse).map(a=>a.email),['gh03@example.org']);
  assert.equal(groups.find(g=>g.agent==='codex').accounts[1].status,'로그인 필요');
  assert.equal(calls.filter(c=>c.body).length,0);
  assert.deepEqual(data,before,'저장된 순서는 바꾸지 않는다');
  gate.close();
});

test('구글 계정을 추가하는 중에는 기존 계정에 확인 표시를 붙이지 않는다',async()=>{
  const data=accounts();
  data.antigravity={state:'pending',pending:true,adding:true,selected:'g',
    accounts:[{id:'g',email:'old@example.org',quota:{cached:true,usage:{d7:79},at:Date.now()}}]};
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const section=()=>get('ig-rows').innerHTML.split('data-group="antigravity"').at(-1);
  assert.match(section(),/계정 추가 중/);
  assert.doesNotMatch(section(),/마지막 확인/);
  assert.match(section(),/class="gauges cached"/);
  assert.match(section(),/21%/);
  assert.doesNotMatch(section(),/mk last checking|직전 로그인 시도/);
  assert.match(section(),/data-action="cancel"/);
  // 로그인은 됐는데 같은 계정으로 돌아온 경우: 바뀐 것이 없으므로 글로 알리지 않는다(2026-12-14 사용자 지정)
  Object.assign(data.antigravity,{state:'ok',pending:false,adding:false,linkProblem:'unchanged'});
  gate.onChange();await setImmediate();
  assert.doesNotMatch(section(),/class="row note|기존 계정으로 연결|이메일로 추가/);
  assert.doesNotMatch(section(),/직전 로그인 시도|선택한 계정과 일치/);
  // 로그인이 실패로 끝났을 때는 "기존 계정으로 연결됐다"고 하지 않고, 계정 확인을 요구받았을 때 할 일을 알린다(2026-12-14)
  data.antigravity.linkProblem='stopped';
  gate.onChange();await setImmediate();
  assert.match(section(),/로그인이 끝나지 않아 계정을 추가하지 못했습니다/);
  assert.doesNotMatch(section(),/로그인 창에|Verify your account|터미널 창/);
  assert.match(section(),/기존 계정은 그대로/);
  assert.doesNotMatch(section(),/기존 계정으로 연결됐습니다/);
  data.antigravity.linkProblem='googleVerify';
  gate.onChange();await setImmediate();
  assert.match(section(),/구글.*계정 확인/);
  gate.close();
});

test('첫 로그인과 추가 로그인 모두 요금제를 대시보드에서 고르고 지난 선택은 보내지 않는다',async()=>{
  for(const linking of [false,true]){
    const data=accounts();
    data.antigravity={state:linking?'ok':'pending',accounts:[],linking,pending:!linking,
      planOptions:[{id:'a1',label:'Antigravity Starter Quota'},{id:'b2',label:'Google AI Pro'}]};
    const {gate,get,calls,click}=fixture(data);
    gate.open();await setImmediate();
    const section=()=>get('ig-rows').innerHTML.split('data-group="antigravity"').at(-1);
    assert.match(section(),/요금제.*선택/);
    assert.match(section(),/기본 제공량/);
    assert.match(section(),/data-action="select-plan"[^>]*data-id="b2".*Google AI Pro/);
    assert.ok(section().includes('data-action="'+(linking?'cancel-link':'cancel')+'"'));
    assert.doesNotMatch(section(),/터미널|안티그래비티 창|그 창에서/);
    await click('select-plan','antigravity','outdated');
    await click('select-plan','codex','a1');
    await click('select-plan','antigravity','b2');
    const writes=()=>calls.filter(c=>c.body);
    assert.deepEqual(writes(),[{url:'/api/gate/select-plan',body:{agent:'antigravity',id:'b2',consent:true}}]);
    delete data.antigravity.planOptions;
    gate.onChange();await setImmediate();
    await click('select-plan','antigravity','b2');
    assert.equal(writes().length,1);
    assert.doesNotMatch(section(),/data-action="select-plan"/);
    gate.close();
  }
});

test('「이메일로 추가」 단추와 입력 칸은 없다 — 구글 계정은 공식 로그인으로만 추가한다',async()=>{
  // 2026-12-14 사용자 지정 "이메일로 추가 버튼도 삭제". 주소만 목록에 적는 길을 화면에 다시 만들지 않는다.
  const data=accounts();
  data.antigravity={state:'ok',selected:'g',actual:'old@example.org',accounts:[{id:'g',email:'old@example.org'}]};
  const {gate,get,calls,dialogs,click}=fixture(data);
  gate.open();await setImmediate();
  assert.doesNotMatch(get('ig-rows').innerHTML,/다른 계정을 추가하면|대화에 쓸 계정은 직접 선택합니다|로그아웃 후 다시/);
  await click('retry-google','antigravity');
  assert.equal(dialogs.length,0);
  assert.equal(calls.filter(c=>c.body).length,0);
  for(const kind of [null,'unchanged','unverified','failed','stopped']){
    data.antigravity.linkProblem=kind;
    gate.onChange();await setImmediate();
    assert.doesNotMatch(get('ig-rows').innerHTML,/google-address|이메일로 추가|retry-google|로그아웃/,String(kind));
  }
  // 옛 화면이 보내던 동작 이름을 받아도 아무것도 하지 않는다
  await click('google-address','antigravity');
  await click('register','antigravity');
  assert.equal(calls.filter(c=>c.body).length,0);
  assert.equal(dialogs.length,0);
  const page=readFileSync(new URL('../app/index.html',import.meta.url),'utf8');
  const source=readFileSync(new URL('../app/official-gate.js',import.meta.url),'utf8');
  assert.doesNotMatch(page,/ig-google-/,'입력 칸이 화면에 없다');
  assert.doesNotMatch(source,/google-form|google-email|\/api\/gate\/register|'register'/,'화면 코드가 주소 등록을 부르지 않는다');
  gate.close();
});

test('다른 구글 계정을 선택했는데 기존 로그인으로 돌아온 경우에만 공식 앱과 조회 순서를 안내한다',async()=>{
  const data=accounts();
  data.antigravity={state:'ok',selected:'g',actual:'old@example.org',problem:'mismatch',
    accounts:[{id:'g',email:'old@example.org'},{id:'b',email:'other@example.org'}]};
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const section=()=>get('ig-rows').innerHTML.split('data-group="antigravity"').at(-1);
  assert.match(section(),/안티그래비티 앱에서.*전체 한도 조회/);
  assert.doesNotMatch(section(),/다른 계정을 추가하면|로그아웃/);
  data.antigravity.problem=null;
  gate.onChange();await setImmediate();
  assert.doesNotMatch(section(),/안티그래비티 앱에서/);
  gate.close();
});

test('계정을 추가한 직후에는 안내 글도 경고도 띄우지 않고, 새 계정의 줄에 「이 계정 사용」 단추만 둔다',async()=>{
  const data=accounts();
  data.antigravity={state:'mismatch',linkProblem:'added',actual:'new@example.org',selected:'x',
    accounts:[{id:'x',email:'old@example.org'},{id:'y',email:'new@example.org'}]};
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const section=get('ig-rows').innerHTML.split('data-group="antigravity"').at(-1);
  // 2026-12-14 사용자 지정: "계정을 추가했습니다. … ‘이 계정 사용’을 눌러 주세요" 같은 글은 아예 띄우지 않는다
  assert.doesNotMatch(section,/추가했습니다|class="row note/);
  assert.doesNotMatch(section,/요청을 멈췄습니다|직전 로그인 시도|로그인 실패|로그인하지 못/);
  assert.doesNotMatch(section,/구글 로그인 완료|구글 로그인 필요/,'계정 줄에 로그인 상태를 글로 적지 않는다');
  assert.equal((section.match(/data-action="adopt"/g)||[]).length,1,'「이 계정 사용」 단추는 새 계정의 줄에 하나');
  assert.match(section,/data-action="adopt"[^>]*title="new@example\.org · 이 계정 사용"|title="new@example\.org · 이 계정 사용"[^>]*data-action="adopt"/);
  gate.close();
});

test('안티그래비티도 계정마다 로그인을 따로 두면 클로드 · 코덱스와 같은 단추를 낸다 — 저장된 계정은 전환, 주소만 있는 계정은 로그인',async()=>{
  // 2026-12-14 사용자 요청 "안티그래비티도 한 번 로그인하면 유지". 데몬이 oneLogin 을 주지 않으면 계정마다 폴더를 쓰는 방식이다.
  const data=accounts();
  data.antigravity={state:'ok',selected:'g',actual:'old@example.org',accounts:[
    {id:'g',email:'old@example.org',quota:{linked:true}},
    {id:'s',email:'saved@example.org',quota:{linked:true,switchable:true,usage:{d7:60},at:Date.now()}},
    {id:'n',email:'needs@example.org',quota:{linked:false,issue:'login'}}]};
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const section=()=>get('ig-rows').innerHTML.split('data-group="antigravity"').at(-1);
  assert.match(section(),/data-action="switch" data-agent="antigravity" data-id="s"/,'저장된 로그인 = 화살표로 전환');
  assert.match(section(),/data-action="login" data-agent="antigravity" data-id="n"/,'주소만 있는 계정 = 열쇠로 로그인');
  assert.doesNotMatch(section(),/data-action="connect" data-agent="antigravity"|data-action="adopt"/);
  assert.doesNotMatch(section(),/구글 로그인 완료|구글 로그인 필요|이메일로 추가/);
  // 공식 프로그램에 이미 그 계정으로 로그인되어 있으면 다시 로그인시키지 않고 「이 계정 사용」을 먼저 낸다
  Object.assign(data.antigravity,{state:'mismatch',actual:'needs@example.org'});
  gate.onChange();await setImmediate();
  assert.match(section(),/data-action="adopt" data-agent="antigravity" data-id="n"/);
  assert.doesNotMatch(section(),/data-action="login" data-agent="antigravity" data-id="n"/);
  // 옛 방식(공식 로그인 하나)에서는 다른 계정 줄이 구글 로그인 단추다
  Object.assign(data.antigravity,{state:'ok',actual:'old@example.org',oneLogin:true});
  gate.onChange();await setImmediate();
  assert.match(section(),/data-action="connect" data-agent="antigravity" data-id="s"/);
  assert.doesNotMatch(section(),/data-action="switch" data-agent="antigravity"|data-action="login" data-agent="antigravity"/);
  gate.close();
});

test('계정별 사용률과 도움말에서 0, 100, 미확인, 초기화를 구분한다', async () => {
  const data = accounts(), {gate, get} = fixture(data);
  gate.open();
  await setImmediate();
  const rows = () => get('ig-rows').innerHTML;
  has(rows(), /CLAUDE[\s\S]*CODEX[\s\S]*ANTIGRAVITY/, '서비스별 계정 목록');
  has(rows(), /class="selected"/, '확인된 계정의 체크 표시');
  assert.equal((rows().match(/계정 \d+개 · 사용한 비율/g) || []).length, 2);
  assert.equal((rows().match(/<b>30%<\/b>/g) || []).length, 1);
  assert.match(rows(),/title="7일 한도의 30% 사용/);
  assert.match(rows(),/style="width:30%"/);
  assert.ok(rows().includes('gauge none'), '다른 계정의 사용량은 미확인');
  assert.ok(!get('ig-tools').innerHTML.includes('data-agent="antigravity"'));
  for (const [d7, expected] of [[0,'100%'],[100,'0%'],[0.01,'99% 초과'],[99.75,'1% 미만'],[null,'—'],[-1,'—'],[101,'—']]) {
    data.codex.usage.d7 = d7;
    gate.onChange();
    await setImmediate();
    assert.equal(rows().match(/7일<\/span><b>([^<]+)<\/b>/)?.[1],expected,'잔량 ' + d7);
  }
  data.codex.usage = {d7:12, reset7:Date.now()-1000};
  gate.onChange(); await setImmediate();
  assert.doesNotMatch(rows(),/12%|88%/,'회복 시각이 지난 값은 쓰지 않는다.');
  gate.close();
});

test('배터리의 잔량과 계정별 사용률은 반올림 경계에서도 서로 맞는다',async()=>{
  const data=accounts();
  for(const [agent,selected,weekly] of [['claude',1,[12,6.5,30]],['codex',2,[74,34,56.5]],['antigravity',0,[0.4]]]){
    data[agent]={state:'ok',selected:agent+selected,accounts:weekly.map((d7,i)=>({
      id:agent+i,email:agent+i+'@example.org',quota:{usage:{d7},linked:true,at:Date.now()}
    }))};
  }
  const {gate,get}=fixture(data);
  gate.open();await setImmediate();
  const rows=get('ig-rows').innerHTML.split('<div class="row').filter(r=>r.includes('class="who"'));
  const pct=row=>row.match(/7일<\/span><b>([^<]+)<\/b>/)?.[1];
  assert.deepEqual(rows.map(pct),['88%','93%','70%','26%','66%','43%','99% 초과']);
  const settings=source('settings.js');
  const part=settings.slice(settings.indexOf('  const left ='),settings.indexOf('  // ---- 패널'));
  const draw=vm.runInNewContext(part+'\nbatteryOf',{window:{IrisGate:gate},health:{features:{officialGate:true}},esc:s=>s});
  const batteries=Object.values(data).map(s=>{
    const v=s.accounts.find(r=>r.id===s.selected).quota.usage.d7;
    return draw('test','chosen',{v:2,chosen:{state:'ok',d7:1-v/100}}).match(/batt-pct">([^<]+)/)[1];
  });
  assert.deepEqual(batteries,['7%','57%','1% 미만']);
  gate.close();
});

test('머리의 주간 잔량은 0과 1% 미만을 구별하고 초기화 시각이 지난 수치를 숨긴다',()=>{
  const settings=source('settings.js');
  const part=settings.slice(settings.indexOf('  const left ='),settings.indexOf('  // ---- 패널'));
  const draw=vm.runInNewContext(part+'\nbatteryOf',{window:fixture(accounts()).window,health:{features:{officialGate:true}},esc:s=>s});
  const weekly=(d7,d7Reset)=>draw('Codex','codex',{v:2,codex:{state:'ok',d7,d7Reset}});
  assert.match(weekly(1),/batt-pct">0%/);
  assert.match(weekly(0.997),/batt-pct">1% 미만/);
  assert.match(weekly(0.003),/batt-pct">99% 초과/);
  assert.match(weekly(0.2,Date.now()-50),/batt-pct">—/);
  assert.match(weekly(0.2,Date.now()+60000),/batt-pct">80%/);
  assert.match(weekly(0),/batt-pct">100%/);
});

test('코덱스 헤더에 지난 응답이 뒤늦게 와도 최신 수치를 유지하고 오류 응답의 수치는 버린다',async()=>{
  const settings=source('settings.js');
  const part=settings.slice(settings.indexOf('  const left ='),settings.indexOf('  // ---- 패널'));
  const requests=[],header={};
  const load=vm.runInNewContext(part+'\nloadLimits',{
    window:fixture(accounts()).window,health:{features:{officialGate:true}},esc:s=>s,$:()=>header,
    fetch:(url,opts)=>new Promise(resolve=>requests.push({url,opts,resolve}))
  });
  const reply=(n,ok,d7)=>requests[n].resolve({ok,json:async()=>({v:2,codex:{state:'ok',d7}})});
  const slow=load(),next=load();
  assert.equal(requests[1].url,'/api/limits');
  assert.equal(requests[1].opts.cache,'no-store');
  reply(1,true,0.21);await next;
  reply(0,true,0.12);await slow;
  assert.match(header.innerHTML,/79%/);
  assert.doesNotMatch(header.innerHTML,/88%/);
  const broken=load();reply(2,false,0.50);await broken;
  assert.doesNotMatch(header.innerHTML,/50%|79%/);
  const fresh=load();reply(3,true,0.41);await fresh;
  assert.match(header.innerHTML,/59%/);
});

test('코덱스의 5시간 한도를 다 쓰면 주간 한도와 따로 표시한다', async () => {
  const data=accounts(),{gate,get}=fixture(data);
  Object.assign(data.codex,{state:'limit',usage:{h5:0,d7:69}});
  gate.open(); await setImmediate();
  const row=get('ig-rows').innerHTML;
  assert.match(row,/5시간<\/span><b>100%/);
  assert.match(row,/7일<\/span><b>31%/);
  assert.equal((row.match(/한도 도달/g)||[]).length,1);
  gate.close();
});

test('새로고침 요청은 확인이 끝날 때까지 기다리지 않고 다른 계정의 추가 단추를 유지한다',async()=>{
  const data=accounts();
  const {gate,get,calls}=fixture(data);
  gate.open();await setImmediate();
  data.codex.refreshing=true;
  await gate.refresh();
  assert.equal(calls.at(-1).body.background,true);
  assert.match(get('ig-rows').innerHTML,/사용한 비율.*확인 중/);
  assert.match(get('ig-tools').innerHTML,/data-action="link" data-agent="codex"[^>]*>＋ Codex 계정 추가하기/);
  assert.doesNotMatch(get('ig-tools').innerHTML,/data-action="link" data-agent="codex"[^>]* disabled/);
  gate.close();
});

test('새로고침 중에는 다른 조작을 잠그고 응답이 오면 원래 버튼 상태를 복구한다', async () => {
  const connection={ok:true}, {gate,get,calls,click}=fixture(accounts(),connection);
  gate.open();await setImmediate();
  connection.hold=true;
  const request=gate.refresh();await setImmediate();
  assert.equal(get('dash-reload').disabled,true);
  const before=calls.length;
  await click('refresh','');
  assert.equal(calls.length,before);
  connection.hold=false;connection.release();await request;
  assert.equal(get('dash-reload').disabled,false);
  gate.close();
});

test('처음 계정 목록을 못 읽어도 전체 조회 하나는 남고 직접 누르면 새 한도를 요청한다',async()=>{
  const connection={ok:false}, {gate,get,calls,click}=fixture(accounts(),connection);
  gate.open();await setImmediate();
  assert.equal(get('ig-live').textContent,'연결 끊김');
  assert.equal(get('dash-reload').hidden,true);
  assert.equal((get('ig-tools').innerHTML.match(/data-action="refresh"/g)||[]).length,1);
  connection.ok=true;
  await click('refresh','');
  assert.equal(calls.filter(c=>c.body).length,1);
  assert.equal(calls.at(-1).url,'/api/gate/refresh');
  assert.deepEqual(calls.at(-1).body,{background:true});
  assert.equal(get('ig-live').textContent,'연결됨');
  assert.equal((get('ig-tools').innerHTML.match(/data-action="refresh"/g)||[]).length,1);
  gate.close();
});

test('누른 순간 연결이 끊기면 조작을 반복하지 않고 상태만 확인해 복구한다', async () => {
  const connection={ok:true}, {gate,get,calls,click,advance,allow}=fixture(accounts(),connection);
  gate.open();await setImmediate();
  connection.ok=false;
  await click('refresh','');
  assert.equal(get('ig-live').textContent,'연결 끊김');
  assert.ok(get('gate-dashboard').classList.contains('stale'));
  assert.doesNotMatch(get('ig-info').textContent,/offline|fetch/i);
  const n=calls.length;allow();await click('forget','codex','a');
  assert.equal(calls.length,n,'오래된 목록을 그대로 조작할 수 없다.');
  connection.ok=true;await advance(5000);
  assert.equal(get('ig-live').textContent,'연결됨');
  assert.equal(calls.length,n+1);
  assert.equal(calls.at(-1).body,undefined);
  gate.close();
});

test('서버에서 작업 중이라고 거절한 경우에는 연결 끊김으로 바꾸지 않는다',async()=>{
  const connection={ok:true,error:'작업 중입니다.'}, {gate,get,click}=fixture(accounts(),connection);
  gate.open();await setImmediate();await click('refresh','');
  assert.equal(get('ig-live').textContent,'연결됨');
  assert.equal(get('ig-info').textContent,connection.error);
  gate.close();
});

test('계정 선택과 제거는 확인 뒤에만 실행하고, 취소·한도·계정 불일치 안내를 보존한다', async () => {
  const data = accounts(), {gate, get, click, allow, calls} = fixture(data);
  gate.open(); await setImmediate();
  await click('connect','codex','b');
  await click('forget','codex','b');
  assert.ok(calls.every(c=>!c.body), '취소하면 요청을 전송하지 않는다.');
  allow();
  await click('connect','codex','b');
  assert.equal(calls.at(-1).body.id,'b');
  assert.equal(calls.at(-1).body.allowClaudeSubscription,undefined);
  await click(addButton(get,'claude'),'claude');
  assert.equal(calls.at(-1).body.allowClaudeSubscription,true);
  const rows = () => get('ig-rows').innerHTML;
  for (const [state, action] of [['pending','cancel'],['limit','retry'],['mismatch','adopt']]) {
    Object.assign(data.codex,{state, pending:state==='pending', actual:'second@example.org'});
    gate.onChange(); await setImmediate();
    assert.ok(rows().includes('data-action="'+action+'"'),action);
    if(state!=='limit')assert.ok(!rows().includes('class="selected"'));
  }
  await click('adopt','codex');
  assert.equal(calls.at(-1).body.expected,'second@example.org');
  data.codex.message='<img src=x>';
  gate.onChange(); await setImmediate();
  assert.ok(!rows().includes('<img'));
  gate.close();
  const count=calls.length;
  gate.onChange(); await setImmediate();
  assert.equal(calls.length,count);
});

test('계속하기를 누른 사이 로그인이 바뀌면 낡은 한도 표시를 계정 불일치 안내로 교체한다', async()=>{
  const connection={ok:true,reason:'mismatch',error:'계정이 바뀌었습니다.',change(data){
    Object.assign(data.codex,{state:'mismatch',actual:'second@example.org',usage:null});
  }};
  const data=accounts();data.codex.state='limit';
  const {gate,get,click,calls}=fixture(data,connection);
  gate.open();await setImmediate();await click('retry','codex');
  assert.match(get('ig-rows').innerHTML,/data-action="adopt"/);
  assert.doesNotMatch(get('ig-rows').innerHTML,/data-action="retry"/);
  assert.equal(calls.filter(x=>x.body).length,1);
  assert.equal(get('ig-info').textContent,connection.error);
  gate.close();
});

test('한도 확인을 거절한 뒤 늦게 온 상태 알림은 사유를 지우지 않고 새 동작과 계정 변경은 지운다',async()=>{
  const data=accounts(), connection={ok:true,reason:'usageUnknown',error:'아직 회복을 확인하지 못했습니다.'};
  data.codex.state='limit';
  const {gate,get,click,calls}=fixture(data,connection);
  gate.open(); await setImmediate();
  await click('retry','codex');
  gate.onChange();gate.onChange();await setImmediate();
  assert.equal(get('ig-info').textContent,connection.error);
  assert.equal(calls.filter(x=>x.body).length,1);
  const reason=connection.error;
  connection.error=null;await click('refresh','');
  assert.equal(get('ig-info').textContent,'');
  connection.error=reason;await click('retry','codex');
  assert.equal(get('ig-info').textContent,reason);
  data.codex.selected='b';gate.onChange();await setImmediate();
  assert.equal(get('ig-info').textContent,'');
  await click('retry','codex');gate.close();gate.open();await setImmediate();
  assert.equal(get('ig-info').textContent,'');
  gate.close();
});

test('세 서비스의 기록에서 실제로 받은 캐시 수치만 표시하고 입력에 중복 합산하지 않는다',async()=>{
  const {gate,get}=fixture(accounts());gate.open();await setImmediate();
  const show=(agent,record)=>{
    const t=new TranscriptTail('',agent);
    recordAdapterFor(agent).parseRecord(t,record);
    gate.usage(t.lastUsage);
    return ['input','output','read','create'].map(key=>get('ig-'+key).textContent);
  };
  assert.deepEqual(show('codex',{type:'event_msg',payload:{type:'token_count',info:{last_token_usage:{
    input_tokens:120,output_tokens:3,cached_input_tokens:75,total_tokens:123}}}}),['120','3','75','—']);
  assert.deepEqual(show('claude',{type:'assistant',message:{content:[],usage:{
    input_tokens:10,output_tokens:8,cache_read_input_tokens:21,cache_creation_input_tokens:0}}}),['31','8','21','0']);
  assert.deepEqual(show('antigravity',{type:'PLANNER_RESPONSE',source:'MODEL',input_tokens:30,
    output_tokens:1,cache_read_tokens:8}),['38','1','8','—']);
  assert.deepEqual(show('codex',{type:'event_msg',payload:{type:'token_count',info:{last_token_usage:{
    input_tokens:90,output_tokens:0,cached_input_tokens:-30}}}}),['90','0','—','—']);
  gate.close();
});

test('작업 중 표시와 최근 요청은 대화 상태를 따르고, 본문과 작업 경로를 드러내지 않는다', async () => {
  const {gate, get} = fixture(accounts());
  const row={id:'one',agent:'codex',model:'test-model',effort:'high',status:'busy',cwd:'SECRET-PATH',title:'SECRET-TITLE'};
  gate.observe([row]);
  gate.open(); await setImmediate();
  assert.ok(get('ig-act').innerHTML.includes('test-model'));
  gate.observe([{...row,status:'idle'}]);
  assert.ok(!get('ig-recent').innerHTML.includes('test-model'), '처음 켜질 때의 대기는 요청으로 세지 않는다.');
  gate.observe([row]);
  gate.observe([{...row,status:'delegated'}], {id:'one',done:true});
  assert.ok(get('ig-act').innerHTML.includes('test-model'), '보조 작업이 남아 있다.');
  gate.observe([{...row,status:'idle'}]);
  assert.ok(get('ig-recent').innerHTML.includes('test-model'));
  assert.ok(!get('ig-act').innerHTML.includes('test-model'));
  assert.ok(!get('ig-recent').innerHTML.includes('SECRET'));
  assert.ok(get('ig-recent').innerHTML.includes('first'));
  gate.usage({in:1720,out:0});
  assert.equal(get('ig-input').textContent,'1,720');
  assert.equal(get('ig-output').textContent,'0');
  assert.equal(get('ig-read').textContent,'—');
  gate.usage(null);
  assert.equal(get('ig-input').textContent,'—');
  gate.close();
});

test('테마 선택은 이 화면에만 적용하고 로그인이나 사용량 요청을 보내지 않는다', async () => {
  const {gate, store, calls, events, get} = fixture(accounts());
  store.set('tc-theme','forest');
  gate.open(); await setImmediate();
  const panel = get('gate-dashboard');
  assert.equal(panel.dataset.theme,'forest');
  for (const value of ['graphite','term','light','forest','panel','unexpected']) {
    events.get('ig-theme:change')({target:{value}});
    const expected = value==='unexpected' ? 'panel' : value;
    assert.equal(panel.dataset.theme,expected);
    assert.equal(store.get('tc-theme'),expected);
  }
  assert.deepEqual(calls.map(c=>c.url),['/api/gate']);
  gate.close();
});

test('최근 요청은 최대 25건이며 계정이 바뀐 뒤에는 이전 계정으로 기록하지 않는다', async () => {
  const data=accounts(), {gate, get} = fixture(data);
  gate.open(); await setImmediate();
  const row={id:'test',agent:'codex',status:'busy'};
  const complete = model => {
    gate.observe([{...row,model}]);
    gate.observe([{...row,status:'idle'}], {id:'test',done:true});
  };
  for(let n=0;n<26;n++)complete('model-'+n);
  const recent=()=>get('ig-recent').innerHTML;
  assert.equal((recent().match(/<tr>/g)||[]).length,25);
  assert.ok(!recent().includes('model-0'));
  assert.ok(recent().includes('model-25'));
  gate.close();
  data.codex.selected='b';
  gate.onChange();
  complete('after-change');
  gate.open(); await setImmediate();
  assert.ok(!recent().split('</tr>')[0].includes('first'));
  gate.close();
});

test('연결이 돌아오면 계정 상태만 다시 읽고, 닫혀 있는 동안에는 읽지 않는다', async () => {
  const connection = {ok:false};
  const {gate, get, calls, advance} = fixture(accounts(),connection);
  gate.open(); await setImmediate();
  assert.equal(get('ig-live').textContent,'연결 끊김');
  connection.ok = true;
  await advance(1000);
  assert.equal(calls.length,1);
  await advance(5000);
  assert.equal(get('ig-live').textContent,'연결됨');
  assert.deepEqual(calls.map(c=>c.url),['/api/gate','/api/gate']);
  assert.ok(calls.every(c=>!c.body));
  connection.ok = false;
  gate.onChange(); await setImmediate();
  gate.close();
  const n = calls.length;
  await advance(6000);
  assert.equal(calls.length,n);
  connection.ok = true;
  gate.open(); await setImmediate();
  assert.equal(calls.length,n+1, '다시 열면 한 번만 요청한다.');
  gate.close();
});
