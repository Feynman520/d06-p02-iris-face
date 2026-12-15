// 코덱스가 만든 로그인 주소는 사용자가 누른 창에서 한 번만 연다.
// 화면 코드, 대화 목록, 오류 메시지에는 주소와 인증 정보를 전달하지 않는다.
'use strict';

function loginAddress(raw) {
  try {
    if (typeof raw!=='string' || raw.length>16384 || /[\s\\]/.test(raw))return null;
    const url=new URL(raw);
    if (url.protocol!=='https:' || url.port || url.username || url.password || url.hash ||
        !['auth.openai.com','chatgpt.com'].includes(url.hostname))return null;
    const callbacks=url.searchParams.getAll('redirect_uri');
    if (callbacks.length!==1)return null;
    const callback=new URL(callbacks[0]);
    if (callback.protocol!=='http:' || !['localhost','127.0.0.1','[::1]'].includes(callback.hostname) ||
        !callback.port || callback.pathname!=='/auth/callback' || callback.username || callback.password ||
        callback.search || callback.hash)return null;
    return url.href;
  } catch { return null; }
}

async function connectCodex(base,id,openExternal,operation='connect') {
  const first=operation==='first';
  const sameAccountOnly=operation==='reauth';
  if(!['connect','link','first','reauth'].includes(operation) || (first && id!==null) ||
     (sameAccountOnly && !id))return {status:403,data:{}};
  const linking=operation==='link';
  const origin=new URL(base).origin;
  const send=(op,params)=>fetch(origin+'/api/gate/'+op,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{origin,'Content-Type':'application/json','X-IRIS-Gate':'1','X-IRIS-Codex-Window':'1'},
    body:JSON.stringify({agent:'codex',...params})
  });
  try {
    const response=await send(linking?'link':'connect',{id,consent:true,...(first?{firstAccount:true}:{}),
      ...(sameAccountOnly?{sameAccountOnly:true}:{})});
    const reply=await response.json();
    if(!response.ok) {
      if(response.status===409 && reply?.gateReason)return {status:409,data:{gateReason:reply.gateReason,error:reply.error}};
      return {status:response.status,data:{}};
    }
    // 창만 먼저 업데이트해 이전 서버가 직접 브라우저를 띄운 경우이다.
    if(reply?.codex && !reply.gate)return {status:200,data:reply};
    const address=loginAddress(reply?.url);
    try {
      if(!address || !reply?.gate?.codex?.[linking?'linking':'pending'] || !reply?.attempt)throw Error();
      await openExternal(address);
      return {status:200,data:reply.gate};
    } catch {
      // 늦은 오류가 다른 창에서 새로 시작한 시도를 취소하지 않도록 이번 번호를 함께 보낸다.
      if(reply?.attempt)await send(linking?'cancel-link':'cancel',{attempt:reply.attempt}).then(r=>r.body?.cancel()).catch(()=>{});
      return {status:409,data:{gateReason:'browser',error:'브라우저를 열지 못했습니다. 기본 브라우저 설정을 확인해 주세요.'}};
    }
  } catch {
    return {status:503,data:{}};
  }
}

// 실제 최상위 창에서 온 요청만 받는다. 주소를 준비하는 동안 창이 바뀐 경우에도 열지 않는다.
function codexWindowHandler(base,currentWindow,openExternal) {
  return async (event,id,operation='connect')=>{
    const win=currentWindow();
    const trusted=()=>win && win===currentWindow() && !win.isDestroyed() &&
      event.sender===win.webContents && event.senderFrame===win.webContents.mainFrame &&
      event.senderFrame?.url===base;
    if(!trusted() || (id!==null && (typeof id!=='string'||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id))))
      return {status:403,data:{}};
    return connectCodex(base,id,address=>{
      if(!trusted())throw Error('창이 닫혔습니다.');
      return openExternal(address);
    },operation);
  };
}

module.exports={codexWindowHandler,connectCodex,loginAddress};
