// 선택 상자의 화면 문구만 바꾼다. 터미널의 입력 키, 명령, 경로, 파일 내용은 번역기에 보내지 않는다.
window.ApprovalKorean = (() => {
  const phrases = new Map();
  function add(ko,...en) {
    for(const s of en)phrases.set(s.toLowerCase(),ko);
  }
  add('명령 실행','Bash command','Shell command','Run command','PowerShell command');
  add('권한 요청','Requesting permission for:','Permission required','Request for approval','Approval required');
  add('이 명령을 실행하려면 허가가 필요합니다.','This command requires approval','This command requires approval.');
  add('파일 읽기','Read file');
  add('파일 편집','Edit file','Edit files');
  add('파일 만들기','Write file','Create file','New file');
  add('이대로 진행할까요?','Do you want to proceed?','Would you like to proceed?','Proceed?','Continue?');
  add('이 명령을 실행할까요?','Would you like to run the following command?','Run this command?','Do you want to run this command?');
  add('다음과 같이 파일을 수정할까요?','Would you like to make the following edits?','Accept this file edit?','Apply proposed changes?');
  add('이 파일에 접근하도록 허용할까요?','Allow access to this file?');
  add('이 파일을 만들도록 허용할까요?','Allow creation of this file?');
  add('이 웹 주소에 연결하도록 허용할까요?','Allow access to this URL?');
  add('이 도구를 사용하도록 허용할까요?','Allow this tool call?','Allow tool call?','Allow calling this tool?');
  add('작업 폴더 밖에 있는 파일입니다.','Reason: outside workspace');
  add('작업 폴더 밖의 파일에 항상 접근 허용','Yes, and always allow non-workspace access');
  add('사용 한도 초기화','Reset quota');
  add('지금 초기화','Reset now');add('초기화하고 다시 시도','Yes, reset & retry');
  add('다음 권한을 허용할까요?','Would you like to grant these permissions?');
  add('열려 있는 터미널에 이 내용을 입력할까요?','Would you like to send input to the existing terminal?');
  add('대상 파일','Destination:');
  add('제안한 파일 수정을 적용합니다.','Description: Apply proposed file edits','Apply proposed file edits');
  add('열려는 폴더','Accessing workspace:');
  add('이 폴더의 파일을 신뢰하나요?','Trust this folder?','Do you trust the contents of this directory?',
    'Do you trust the contents of this folder?','Do you trust the contents of this project?');
  add('계획 확인','Ready to code?','Approve plan','Review plan');
  add('클로드가 제안한 계획','Here is Claude’s plan:','Here is Claude\'s plan:');
  add('클로드가 작성한 계획을 실행할까요?','Claude has written up a plan and is ready to execute. Would you like to proceed?');
  add('응답 확인','Review your answers','Review answers');
  add('배경','Context');add('실행 계획','Plan');
  add('선택한 답을 제출할까요?','Ready to submit your answers?','Submit your answers?','Ready to submit?');
  add('어떤 항목을 선택할까요?','Which option?','Select an option','Choose an option','Which option would you prefer?');
  add('어떻게 진행할까요?','How should we continue?','How would you like to proceed?','How should we proceed?','What should we do?');
  add('어느 경로를 사용할까요?','Which path?');
  add('색상','Color');add('과일','Fruit');add('동작','Action');
  add('어떤 색을 선택할까요?','Which color?','Pick a color?');
  add('어떤 과일을 선택할까요?','Which fruits?');
  add('빨강','Red','The color red');add('파랑','Blue','The color blue');add('초록','Green','The color green');
  add('사과','Apple','Apple fruit');add('배','Pear','Pear fruit');add('자두','Plum','Plum fruit');
  add('예','Yes');add('아니요','No');add('확인','OK','Confirm','Enter');
  add('취소','Cancel','No, cancel','Esc');add('종료','Exit','Quit','No, exit','No, quit');
  add('계속','Continue','Proceed','Yes, proceed','Yes, continue','Resume');
  add('돌아가기','Back','Go back','No, go back');add('다음','Next','Next field');
  add('이전','Previous','Previous field');add('재시도','Retry','Try again');
  add('직접 입력','Type something','Type something.','Type something…','Type something...','Write-in','Write-in...','Custom answer','Type your own answer','Other (type your own answer)');
  add('기타','Other','Other...','Other…');add('이 질문에 관해 대화하기','Chat about this');
  add('답 제출','Submit answers','Submit answer','Submit','Submit all');
  add('선택','Select','Choose');add('모두 선택','Select all');add('선택 해제','Deselect all','Clear selection');
  add('이번 한 번만 허용','Yes, just this once','Allow once','Yes, allow once','Allow for this time only','Allow this time');
  add('이번 한 번만 실행','Yes, run command');add('이번 한 번만 적용','Yes, accept this change');
  add('이번 한 번만 허용','Yes, allow access','Yes, grant permission','Yes, allow tool call','Yes, allow creation');
  add('허용','Allow','Approve','Yes, approve','Accept');
  add('거절','Reject','Decline','Deny','No, deny','No, deny access','No, deny tool call','No, deny permission','No, deny creation');
  add('수정 거절','No, reject this change');add('실행하지 않고 계속','No, continue without running it');
  add('거절하고 계속','Decline and continue');add('관리자 권한 허용','Yes, elevate');
  add('항상 허용','Always allow');add('모두 허용','Allow all');add('항상 거절','Never allow','Always deny');
  add('매번 확인','Ask every time');add('허용하고 다시 묻지 않기',"Yes, and don't ask again");
  add('이 대화에서만 계속 허용',"Yes, and don't ask again for this session",'Allow for this session','Yes, and always allow in this conversation');
  add('이 대화에서 이 명령을 계속 허용',"Yes, and don't ask again for this command in this session");
  add('이 대화에서만 이 권한을 계속 허용','Yes, and allow these permissions for this session');
  add('이 대화에서만 이 주소에 연결 허용','Yes, and allow this host for this conversation');
  add('앞으로도 이 주소에 연결 허용','Yes, and allow this host in the future');
  add('앞으로도 이 주소에 연결 차단','No, and block this host in the future');
  add('이 파일에 대한 수정을 허용하고 다시 묻지 않기',"Yes, and don't ask again for these files");
  add('이 폴더를 신뢰하고 계속','Yes, I trust this folder','Trust folder');
  add('지금부터 종료할 때까지 자동 모드 사용 (파일 수정과 안전한 명령을 자동으로 허용)',
    'Yes, and use Auto mode until you exit (auto-approve edits and safe commands)');
  add('계획을 실행하고 파일 수정 자동 허용','Yes, auto-accept edits','Yes, automatically accept edits');
  add('계획을 실행하되 파일 수정은 매번 확인','Yes, manually approve edits');
  add('클로드에 수정할 내용 설명','Tell Claude what to change');add('계획대로 진행','Implement this plan');
  add('클로드 종료','Exit Claude Code');add('로그인 변경','Change login');
  add('다른 계정으로 시작한 대화입니다.','This session belongs to another account');
  add('자동 실행 설정 검토','Hooks need review');
  add('마지막으로 확인한 뒤 자동 실행 설정이 달라졌습니다.','Some hook definitions changed since you last reviewed them.');
  add('Enter 키를 눌러 자동 실행 설정을 확인하세요.','Press enter to review hooks');
  add('Enter 키를 눌러 계속하세요.','Press enter to continue');
  add('새 버전이 있습니다.','Update available','Update available!');
  add('지금 업데이트','Update now');add('이번에는 건너뛰기','Skip');add('다음 버전까지 건너뛰기','Skip until next version');
  add('기본 제공량 (Antigravity Starter Quota)','Antigravity Starter Quota');

  // 허용 대상은 원래 글자 그대로 둔다. "이번만", "이 대화에서", "설정에 저장"을 구별한다.
  function translate(text) {
    if(!text)return text;
    const value=text.trim();
    const key=value.replace(/[’‘]/g,"'").toLowerCase();
    if(phrases.has(key))return phrases.get(key);
    let m=value.match(/^(.+?)\s+\((y|n|a|s|esc|enter)\)$/i);
    if(m)return translate(m[1])+' ('+m[2]+')';
    m=value.match(/^(.+?)\s+\(recommended\)$/i);
    if(m)return translate(m[1])+' (추천)';
    m=value.match(/^Question (\d+)\s*\/\s*(\d+)(?:\s*\((\d+) unanswered\))?(?::\s*(.+))?$/i);
    if(m)return '질문 '+m[1]+'/'+m[2]+(m[3]?' (미응답 '+m[3]+'개)':'')+(m[4]?'  '+translate(m[4]):'');
    m=value.match(/^Overwrite existing file (.+?)\?\s*[(\[]\s*y\s*\/\s*n\s*[)\]]\s*[:?]?$/i);
    if(m)return '기존 파일 '+m[1]+'을 덮어쓸까요? (y/n)';
    m=value.match(/^(.+\?)\s*[(\[]\s*y\s*\/\s*n\s*[)\]]\s*[:?]?$/i);
    if(m)return translate(m[1])+' (y/n)';
    m=value.match(/^No, and tell (Codex|Claude) what to do differently$/i);
    if(m)return '거절하고 '+(/codex/i.test(m[1])?'코덱스':'클로드')+'에 수정할 내용 설명';
    m=value.match(/^Yes, and don['’]t ask again for commands that start with (.+)$/i);
    if(m)return m[1]+'로 시작하는 명령을 허용하고 다시 묻지 않기';
    m=value.match(/^Yes, and don['’]t ask again for (.+) in this folder$/i);
    if(m)return '이 폴더에서 '+m[1]+' 허용 후 다시 묻지 않기';
    m=value.match(/^Yes, and don['’]t ask again for:?\s+(.+)$/i);
    if(m)return '허용하고 다시 묻지 않기 ('+m[1]+')';
    m=value.match(/^(?:Yes, and always allow|No, and always deny)( in this conversation)? for commands that start with (.+?)(?: \(Persist to (.+)\))?$/i);
    if(m)return (m[1]?'이 대화에서 ':'')+m[2]+'로 시작하는 명령을 항상 '+(/^Yes/i.test(value)?'허용':'거절')+
      (m[3]?' (설정에 저장 · '+m[3]+')':'');
    m=value.match(/^(?:Yes, and always (?:allow|grant)|No, and always deny|Yes, grant)(?: (tool|access to|permission for|for))? (.*?)(?: in this conversation| \(Persist to (.+)\))$/i);
    if(m){
      const target=({'tool':'도구 ','access to':'접근 대상 ','permission for':'권한 대상 '})[m[1]?.toLowerCase()] || '';
      return (m[3]?'':'이 대화에서 ')+target+m[2]+' 항상 '+(/^Yes/i.test(value)?'허용':'거절')+(m[3]?' (설정에 저장 · '+m[3]+')':'');
    }
    m=value.match(/^Yes, and always allow \(Persist to (.+)\)$/i);
    if(m)return '항상 허용 (설정에 저장 · '+m[1]+')';
    m=value.match(/^Yes, use Auto mode until you exit, and tell (.+) what to do next$/i);
    if(m)return '종료할 때까지 자동 모드를 사용하고 '+m[1]+'에 다음 작업 설명';
    m=value.match(/^Do you want to approve network access to (.+)\?$/i);
    if(m)return m[1]+'에 네트워크 연결을 허용할까요?';
    m=value.match(/^>\s*You are in\s+(.+)$/i);
    if(m)return '현재 폴더  '+m[1];
    m=value.match(/^Copy this session to (.+)\?$/i);
    if(m)return '이 대화를 '+m[1]+' 계정으로 복사할까요?';
    m=value.match(/^Copy to (.+) and continue$/i);
    if(m)return m[1]+' 계정으로 복사하고 계속';
    m=value.match(/^(?:Logged in as|Started as)\s+(.+)$/i);
    if(m)return (/^Logged/i.test(value)?'현재 로그인한 계정  ':'대화를 시작한 계정  ')+(m[1]==='another account'?'다른 계정':m[1]);
    m=value.match(/^(Description|Destination|Reason|Command|Path|File|Directory|Details|Tool):\s+(.+)$/i);
    if(m)return ({description:'설명',destination:'대상',reason:'이유',command:'명령',path:'경로',file:'파일',directory:'폴더',details:'상세 내용',tool:'도구'})[m[1].toLowerCase()]+'  '+m[2];
    return text;
  }
  function bodyText(p){
    const body=p.body||'';
    if(!body)return '';
    if(p.dialog==='trust'){
      // 버전별로 줄 길이가 다른 안내문은 문장 단위로 옮긴다. 폴더 위치는 남긴다.
      return body.replace(/^>\s*You are in\s+(.+)$/im,(_,path)=>'현재 폴더  '+path)
        .replace(/Quick safety check: Is this a project you created or one you trust\?[\s\S]*?review what's in this folder first\./i,
          '직접 만든 프로젝트이거나 신뢰할 수 있는 곳에서 받은 프로젝트인가요? 확실하지 않다면 먼저 폴더 내용을 확인하세요.')
        .replace(/Claude Code'll be able to read, edit, and execute files here\./gi,'클로드가 이 폴더에서 파일을 읽고 수정하고 실행할 수 있습니다.')
        .replace(/Do you trust the contents of this directory\? Working with untrusted contents comes with higher risk of prompt\s+injection\. Trusting the directory allows project-local config, hooks, and exec policies to load\./gi,
          '이 폴더의 파일을 신뢰하나요? 신뢰하면 이 폴더의 설정과 자동 실행 규칙을 불러옵니다. 출처를 모르는 파일에는 위험한 지시가 들어 있을 수 있습니다.');
    }
    if(p.dialog==='plan')return body.replace(/^([ \t]*)(Context|Plan)$/gim,(_,space,label)=>space+translate(label));
    if(p.dialog==='review')return body.replace(/^([ \t]*[●•→][ \t]+)(.+)$/gm,(_,bullet,item)=>bullet+translate(item));
    return body.split('\n').map(line=>{
      // 명령 표시 영역에서는 명령을 구성하는 보통 영어 단어(예: echo, exit)도 바뀌면 안 된다.
      if(p.dialog==='permission' && !/^\s*(?:This command requires approval|(?:Description|Destination|Reason|Command|Path|File|Directory|Details|Tool):)/i.test(line))return line;
      return translate(line);
    }).join('\n');
  }
  return p=>{
    const option=o=>{
      if(p.dialog==='trust' && /^Yes, continue$/i.test(o.label))return {...o,label:'이 폴더를 신뢰하고 계속'};
      const joined=o.desc?o.label+' '+o.desc:'';
      if(joined && /^(?:Yes|No), and /i.test(o.label) && translate(joined)!==joined)
        return {...o,label:translate(joined),desc:''};
      const label=translate(o.label),desc=translate(o.desc);
      return {...o,label,desc:label===desc?'':desc};
    };
    return {...p,title:translate(p.title),question:p.kind==='raw'?
      p.question.split('\n').map(line=>translate(line)).join('\n'):translate(p.question),body:bodyText(p),
      tabs:p.tabs?.map(t=>({...t,label:translate(t.label)})),options:p.options.map(option),
      actions:p.actions?.map(option)};
  };
})();
