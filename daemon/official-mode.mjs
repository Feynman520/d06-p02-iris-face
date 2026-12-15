// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 시험 서버는 자기 상태 폴더의 선택만 따른다. 실행 중에 연결을 바꾸지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { soulRoot } from './paths.mjs';

export const gateDirectory = process.env.IRIS_FACE_STATE || path.join(soulRoot(), '_agent', 'setup');
function selectionFor(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir,'iris-gate-mode.json'),'utf8'); }
  catch(e) {
    if(e.code!=='ENOENT')throw new Error('IRIS Gate의 연결 설정을 읽지 못했습니다.');
    try {
      const receipt=JSON.parse(fs.readFileSync(path.join(dir,'package-receipt.json'),'utf8').replace(/^\uFEFF/,''));
      if (receipt?.env?.gateMode==='official') return {mode:'official'};
      throw new Error('이전 설치 기록입니다. 연결 설정을 확인해 주세요.');
    } catch(err) {
      if(err.code==='ENOENT')return {mode:'official',requireClaudeConsent:true};
      throw new Error('설치 기록에서 IRIS Gate 설정을 확인하지 못했습니다.');
    }
  }
  let selection;
  try {selection=JSON.parse(text.replace(/^\uFEFF/,''));} catch{}
  if(selection?.version===1 && selection.mode==='official' &&
    (selection.requireClaudeConsent===undefined || typeof selection.requireClaudeConsent==='boolean'))return selection;
  throw new Error('IRIS Gate의 연결 설정이 올바르지 않습니다. 기존 계정으로 자동 전환하지 않았습니다.');
}
export function gateMode(dir){return selectionFor(dir).mode;}
function startupSelection(){
  try { return selectionFor(gateDirectory); }
  catch { return {mode:'invalid', requireClaudeConsent:true}; }
}
const startup=startupSelection();
export const officialMode = startup.mode==='official';
export const requireClaudeConsent = startup.requireClaudeConsent===true;
// 안티그래비티의 로그인을 계정마다 따로 두는가(google-home.mjs). 계정 폴더는 윈도우의 홈 폴더 환경 변수로 주므로 윈도우에서만 켠다.
// 설정 파일에 "googleProfiles": false 를 적으면 옛 방식(공식 로그인 하나)으로 돈다 — 옛 방식의 검사와, 문제가 생긴 PC 에서 되돌리는 길.
// 맥에서는 같은 일을 HOME 으로 한다(google-home.mjs HOME_VAR).
export const googleProfiles = (process.platform==='win32' || process.platform==='darwin') && startup.googleProfiles!==false;
