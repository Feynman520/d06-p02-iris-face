// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
/* 확인 카드 파서(구현계획 v2.43 → v2.50, 2026-09-13): 노란불(확인 필요)일 때 터미널 화면 아래쪽 글자에서
   "대화상자 종류 + 제목·본문 + 질문 + 선택지 + 누를 키"를 뽑는다. 대화 화면은 이 결과로 카드를 그리고,
   버튼은 터미널 보기와 같은 웹소켓 `input`으로 키를 보낸다(새 통로 없음). 순수 함수(파일·프로세스 접촉 0).

   실측한 화면(2026-09-13, 클로드코드 2.1.269 · 코덱스 0.154.0 — 검사 = scripts/check-approval.mjs, npm run verify:approval):
   - 번호 선택지: `❯ 1. Yes` … (Bash 승인 · 계획 승인 · AskUserQuestion · 답 검토 · 코덱스 승인 `› 1. Yes, proceed (y)`)
     → 키 = 그 숫자(실측: 숫자 한 글자로 고르고 확정까지 됨). 선택지 아래 들여쓴 설명 줄(`     The color red`)은 desc 로 붙인다.
   - 다중 선택(AskUserQuestion multiSelect): `1. [ ] Apple` / `2. [✔] Pear` → 숫자 = 토글, Tab = 다음(마지막이면 답 검토 화면).
   - 번호 없는 선택지(폴더 신뢰 물음 `❯ No, exit` / `  Yes, I trust this folder`): 숫자 키가 없으므로
     키 = 화살표(↓/↑ × 거리) + Enter 를 한 번에 보낸다(실측 OK). 기본 선택이 "No, exit"라 Enter 만 보내면 세션이 꺼진다.
   - `(y/n)` 한 줄 물음 → y·n. 그 밖(모르는 형식) → raw: 원문 + Enter/Esc + 글 입력칸(화면이 붙인다).
   세 프로그램에서 공통으로 나타나는 선택 화면은 hasChoicePrompt로 먼저 확인한다. */

const ESC = '\x1b', ENTER = '\r', TAB = '\t', UP = '\x1b[A', DOWN = '\x1b[B';
const MARK = '(?:❯|›|»|▶|▌|▸|❱|>)';
const NUMBERED_RE = new RegExp(`^(\\s*)(${MARK})?\\s*(\\d{1,2})[.)]\\s+(?:\\[([ x✔✓●])\\]\\s+)?(\\S.*?)\\s*$`);
const LETTERED_RE = new RegExp(`^(\\s*)(${MARK})?\\s*(\\S.*?)\\s*\\((y|n|a|s|esc|enter)\\)\\s*$`, 'i');
const MARKED_RE = new RegExp(`^(\\s*)(${MARK})\\s+(\\S.*?)\\s*$`);
const YN_RE = /[(\[]\s*y\s*\/\s*n\s*[)\]]\s*[:?]?\s*$/i;
const EMPTY_INPUT = new RegExp('^\\s*'+MARK+'\\s*$');
// 입력 칸의 안내 글은 빈 입력 칸과 같다(2026-12-16 맥미니 실측, 코덱스 0.167.0). 보통은 화면을 읽는 쪽(sessions.mjs inputHint)이 흐린 글씨인 안내 글을 지워서 준다.
// 흐린 글씨 정보가 오지 않는 화면(옛 콘솔)에서도 걸러지도록, 실측한 기본 안내 글 하나만 여기에 적는다(짐작으로 더 넣지 않는다).
const HINT_INPUT = new RegExp('^\\s*'+MARK+'\\s+Ask Codex to do anything\\s*$');
const PLAN_NUMBER = /^Enter plan number \(1-([1-9]\d?), or q to cancel\):$/i;
const NAVIGATION = /^(?:[↑↓←→/ ]+(?:\s*(?:\/\s*tab\s+)?(?:navigate|change option|to navigate|select|to select|to change|to move)\b|$)|(?:navigate|tab amend|ctrl\+g edit\/expand command)\b|(?:press )?enter (?:to )?(?:submit|select|confirm|continue|choose|accept|apply|approve|proceed|send|answer)\b|space (?:to )?(?:select|toggle)\b|tab (?:to )?(?:switch|change|navigate|next)\b|press a number to choose\b)/i;
const HOTKEY_RE = /^\s*\[(y|n|a|s|esc|enter)\]\s+(\S.*)$/i;
const BORDER_ONLY_RE = /^[\s╭╮╰╯┌┐└┘├┤│┃|]*$/;
const DIVIDER_RE = /^[\s╭╮╰╯┌┐└┘├┤─━═╌▔▁]{8,}.*$/; // 상자 위·아래 모서리 줄(╭──╮)도 경계   // 가로줄(대화상자 위·아래 경계). 오른쪽에 작업 이름이 붙기도 한다(`──── create-hello-file ─`)
const STATUS_LINE_RE = /^\s*(?:⏵⏵|⏸ manual mode|bypass permissions|shift\+tab to cycle|← for agents|esc to interrupt|ctrl\+c to interrupt|Enter to confirm|Esc to cancel|Enter to select|Tab to next|Tab to amend|Tab\/Arrow keys|↑\/↓ to navigate|Press enter to continue|ctrl\+g to edit|shift\+tab to approve|Security guide|\? for shortcuts)/i;
const TABS_RE = /(?:^|\s)[☐☒]\s+\S/;                     // AskUserQuestion 머리줄: `←  ☐ Color  ☒ Fruit  ✔ Submit  →`
const TAB_ITEM_RE = /([☐☒])\s+([^☐☒✔←→]+?)(?=\s{2,}|\s*$)/g;
const QUESTION_MAX_LINES = 18, QUESTION_MAX_CHARS = 1600, MAX_DESC = 12;

/** 끝에 실제 입력 칸이 보이면 본문의 질문 예시를 무시한다.
 *  "esc to cancel"이나 "? for shortcuts"가 남아 있어도 선택 목록과 조작 안내가 함께 있으면 질문이다. */
function menuLines(text) {
  return String(text ?? '').split('\n').map(cleanLine).filter(l => l !== null).flatMap(l =>
    typeof l === 'string' && HOTKEY_RE.test(l) ? l.split(/\s+(?:[·|]\s+)?(?=\[(?:y|n|a|s|esc|enter)\]\s+)/i) : [l]);
}
const footer = l => STATUS_LINE_RE.test(l) || NAVIGATION.test(l.trim());
export function hasChoicePrompt(text, draft = '') {
  const lines = menuLines(text).filter(l => typeof l === 'string');
  const last = lines.at(-1)?.trim() || '';
  if (!last || lines.slice(-4).some(l => EMPTY_INPUT.test(l) || HINT_INPUT.test(l))) return false;
  if (draft) {
    // 입력 칸에 사용자가 방금 붙인 글이 그대로 보이는 경우만 제외한다. ‘1’은 ‘1. 허용’과 다르다.
    const end = lines.findLastIndex(l => !footer(l));
    const at = lines.slice(0,end+1).findLastIndex(l => MARKED_RE.test(l));
    if (at >= 0) {
      const visible = [lines[at].match(MARKED_RE)[3], ...lines.slice(at+1,end+1)].join(' ');
      if (visible.trim().replace(/\s+/g,' ') === draft.trim().replace(/\s+/g,' ')) return false;
    }
  }
  if (PLAN_NUMBER.test(last) || YN_RE.test(last)) return true;
  const nav = lines.slice(-7).some(l => NAVIGATION.test(l.trim()));
  const body = lines.filter(l => !footer(l));
  if (YN_RE.test(body.at(-1)?.trim() || '')) return true;
  // 질문 제목이 화면 위에 남아 있더라도 맨 아래에 선택할 항목이 없으면 이미 지나간 질문이다.
  const end = body.findLastIndex(l => parseOption(l));
  if (end === body.length - 1 && end > 0 && HOTKEY_RE.test(body[end]) && HOTKEY_RE.test(body[end - 1])) return true;
  const isTitle = l => !MARKED_RE.test(l) && /^(?:Question \d+\s*\/\s*\d+|Requesting permission for:|(?:Do you |Would you like to |Can I |Allow |Trust |Run |Accept |Approve ).+\?|(?:←\s*)?[☐☒]\s+)|[?？]$/i.test(l.trim());
  const title = body.some(isTitle);
  if (!nav && !title) return false;
  if (end >= 0 && end >= body.length - 3) {
    const options = body.map(parseOption).filter(Boolean);
    if (options.length >= 2 && (nav || options.some(o => o.selected) || options.every(o => o.style === 'lettered'))) return true;
  }
  const marked = collectMarked(body);
  // 맨 앞에 커서가 있는 여러 줄짜리 대화 입력은 선택지가 아니다. 안내나 별개의 질문 줄이 필요하다.
  return !!marked && marked.top + marked.block.length === body.length &&
    (nav || (marked.top > 0 && isTitle(body[marked.top - 1]))) &&
    !marked.block.some(o => /^\[(?:Image #\d+|첨부 파일)\]/i.test(o.label));
}

/** 상자 좌우 세로줄을 걷어낸 한 줄. 상자만 있는 줄·빈 줄은 null, 가로줄은 {divider:true}. */
function cleanLine(raw) {
  const s = String(raw ?? '').replace(/\t/g, ' ').replace(/^\s*[│┃|]\s?/, '').replace(/\s?[│┃|]\s*$/, '').replace(/\s+$/, '');
  if (!s.trim() || BORDER_ONLY_RE.test(s)) return null;
  if (DIVIDER_RE.test(s)) return { divider: true };
  return s;
}
const keyFor = (tag) => { const t = tag.toLowerCase(); return t === 'esc' ? ESC : t === 'enter' ? ENTER : t; };

/** 한 줄이 선택지면 그 구조를, 아니면 null. numbered=숫자 키 · lettered=괄호 글자 키 · marked=번호 없이 ❯ 표시만 */
function parseOption(l) {
  let m = l.match(NUMBERED_RE);
  if (m) return { indent: m[1].length, selected: !!m[2], key: m[3], hotkey: m[3], label: m[5], checked: m[4] == null ? null : m[4] !== ' ', style: 'numbered' };
  m = l.match(LETTERED_RE);
  if (m) return { indent: m[1].length, selected: !!m[2], key: keyFor(m[4]), hotkey: m[4].toLowerCase(), label: `${m[3]} (${m[4]})`, checked: null, style: 'lettered' };
  m = l.match(HOTKEY_RE);
  if (m) return { indent: 0, selected: false, key: keyFor(m[1]), hotkey: m[1].toLowerCase(), label: m[2], checked: null, style: 'lettered' };
  return null;
}

/** 맨 아래에서 위로 올라가며 선택지 블록(설명 줄 포함)을 모은다. 돌려주는 top = 블록 첫 줄의 index(없으면 -1). */
function collectBlock(body) {
  let end = body.length - 1;
  const block = []; let pending = []; let top = -1;
  for (let i = end; i >= 0; i--) {
    const l = body[i];
    if (typeof l !== 'string') { // 가로줄: 블록 안(바로 위 줄도 선택지 — AskUserQuestion "Chat about this" 위)이면 건너뛰고, 아니면 블록 끝
      if (!block.length) continue;
      let j = i - 1, hop = 0; while (j >= 0 && hop < 3 && typeof body[j] === 'string' && !parseOption(body[j])) { j--; hop++; }
      if (j >= 0 && typeof body[j] === 'string' && parseOption(body[j])) continue; // 가로줄 위 1~3줄 안에 선택지가 있으면 같은 대화상자
      break;
    }
    const o = parseOption(l);
    if (o) { o.desc = pending.reverse().map(s => s.trim()).join(' '); pending = []; block.unshift(o); top = i; continue; }
    if (block.length === 0) { // 첫(맨 아래) 선택지보다 아래의 글: 짧은 꼬리 한 줄만 설명으로 허용(`     Submit`). 빈 프롬프트(❯)·문장이면 대화상자가 아니다
      if (pending.length >= 1 || new RegExp(`^\\s*${MARK}\\s*$`).test(l) || /[.?!。]$/.test(l.trim())) return { block: [], top: -1 };
      pending.push(l); continue;
    }
    if (pending.length >= MAX_DESC || /[?:]$/.test(l.trim())) break;
    pending.push(l);
  }
  return { block, top };
}

/** 번호 없는 ❯ 선택지(폴더 신뢰 물음): ❯ 줄 하나 + 같은 글자 열에서 시작하는 이웃 줄들. */
function collectMarked(body) {
  for (let i = body.length - 1; i >= Math.max(0, body.length - 8); i--) {
    const l = body[i]; if (typeof l !== 'string') continue;
    const m = l.match(MARKED_RE); if (!m || parseOption(l)) continue;
    const col = l.indexOf(m[3]);
    const ok = (s) => typeof s === 'string' && !parseOption(s) && s.length - s.trimStart().length === col && s.trim().length < 100 && !/[?:]$/.test(s.trim()) && !TABS_RE.test(s);
    let a = i, b = i;
    while (a - 1 >= 0 && ok(body[a - 1])) a--;
    while (b + 1 < body.length && ok(body[b + 1])) b++;
    const lines = body.slice(a, b + 1);
    if (lines.length < 2) continue;
    const sel = i - a;
    const options = lines.map((s, j) => ({ key: (j > sel ? DOWN.repeat(j - sel) : UP.repeat(sel - j)) + ENTER, hotkey: '', label: s.trim().replace(new RegExp(`^${MARK}\\s+`), ''), selected: j === sel, checked: null, desc: '' }));
    return { block: options, top: a };
  }
  return null;
}

/** 선택지 블록 위의 질문 영역: 가장 가까운 가로줄까지(계획 승인은 계획 본문까지 위로 더). 머리줄(☐ 탭)이 있으면 그 아래부터. */
function questionRegion(body, top) {
  const floor = Math.max(0, top - QUESTION_MAX_LINES);
  let start = -1;
  for (let i = top - 1; i >= floor; i--) if (typeof body[i] !== 'string') { start = i + 1; break; }
  if (start < 0) { // 가로줄이 없는 대화상자(코덱스)는 가장 가까운 질문과 그 질문의 제목부터 읽는다.
    start = floor;
    let question = false;
    for (let i = top - 1; i >= floor; i--) {
      if (typeof body[i] !== 'string') break;
      const line=body[i].trim();
      if (/^(?:Bash command|Requesting permission for:|Accessing workspace:|Reset quota|Review your answers|Question \d+\s*\/\s*\d+.*|(?:←\s*)?[☐☒]\s+.+)$/i.test(line)) {
        start=i; break;
      }
      if (question && /^>\s*You are in\s+\S/i.test(line) && /trust the contents/i.test(body[start])) { start=i; break; }
      if (parseOption(line)) break;
      if (question && /^(?:Ready to submit|Submit your answers)/i.test(body[start].trim()) && /^[●•→]/.test(line)) continue;
      if (/[?？](\s|$)/.test(line)) {
        if (question) break;
        question=true; start=i;
      }
    }
  }
  let lines = body.slice(start, top).filter(l => typeof l === 'string');
  const text = lines.join('\n');
  // 계획 승인: 가로줄 위에 "Here is Claude's plan:" 이 있으면 그 계획 본문까지 포함한다(사용자가 읽고 승인하는 대상)
  if (/Would you like to proceed\?/.test(text)) {
    for (let i = start - 1; i >= Math.max(0, start - 30); i--) {
      const l = body[i]; if (typeof l === 'string' && /Here is Claude's plan|Ready to code\?/.test(l)) { lines = body.slice(i, top).filter(x => typeof x === 'string'); break; }
    }
  }
  return lines;
}

function classify(regionText, options, tabs) {
  if (/Review your answers|Ready to submit/i.test(regionText)) return 'review';
  if (tabs || /^Question \d+\s*\/\s*\d+/im.test(regionText.trim())) return 'ask';
  if (/trust/i.test(regionText) && /folder|directory|files|project/i.test(regionText)) return 'trust';
  if (/Here is Claude's plan|written up a plan|Ready to code/i.test(regionText)) return 'plan';
  if (/Bash command|Edit file|Write file|Create file|Read file|Do you want to proceed|Would you like to (?:run|make|allow|grant)|requires approval|Apply proposed|Requesting permission for:|Run this command\?|Accept this file edit\?|Allow (?:access to|creation of|calling this)/i.test(regionText)) return 'permission';
  if (/Update available/i.test(regionText)) return 'update';
  return 'generic';
}

function parseTabs(line) {
  const tabs = []; let m; TAB_ITEM_RE.lastIndex = 0;
  while ((m = TAB_ITEM_RE.exec(line))) tabs.push({ label: m[2].trim(), done: m[1] === '☒' });
  return tabs.length ? tabs : null;
}

/** @returns {{kind:'choice'|'yn'|'raw', dialog:string, title:string, body:string, question:string, tabs:null|{label,done}[], multi:boolean,
 *            options:{key:string,hotkey:string,label:string,desc:string,selected:boolean,checked:boolean|null}[], actions:{key:string,hotkey:string,label:string}[]}} */
export function parseApproval(text) {
  const all = menuLines(text);
  const plan = typeof all.at(-1)==='string' && PLAN_NUMBER.exec(all.at(-1).trim());
  if (plan) {
    // 대화용 터미널이 직접 묻는 경우에도 로그인 주소나 계정 주소가 선택 상자에 섞이지 않게 한다.
    const count=Number(plan[1]), rows=all.slice(-count-1,-1);
    const options=rows.map((line,i)=>{
      const row=typeof line==='string' && parseOption(line);
      if(!row || row.key!==String(i+1) || /@|https?:|[?&]|\bstate=/i.test(row.label))return null;
      return {key:row.key+ENTER,hotkey:row.key,label:row.label,desc:'',selected:false,checked:null};
    });
    const cancel={key:'q'+ENTER,hotkey:'q',label:'취소'};
    return {kind:'choice',dialog:'generic',title:'안티그래비티',body:'',question:'사용할 요금제를 선택해 주세요.',
      tabs:null,multi:false,options:options.length===count && options.every(Boolean)?options:[],actions:[cancel],cancelKey:cancel.key};
  }
  const body = all.filter(l => typeof l !== 'string' || !footer(l));
  let { block, top } = collectBlock(body);
  const numberedOk = block.length >= 2 && block.every(o => o.style === 'numbered') && block.every((o, k) => Number(o.key) === k + 1);
  const letteredOk = block.length >= 2 && block.every(o => o.style === 'lettered') && new Set(block.map(o => o.key)).size === block.length;
  let marked = null;
  if (!numberedOk && !letteredOk) { marked = collectMarked(body); if (marked) ({ block, top } = marked); }
  if (numberedOk || letteredOk || marked) {
    const region = questionRegion(body, top);
    const tabLine = region.find(l => TABS_RE.test(l));
    const tabs = tabLine ? parseTabs(tabLine) : null;
    const lines = tabLine ? region.slice(region.indexOf(tabLine) + 1) : region;
    const options = block.map(({ key, hotkey, label, desc, selected, checked }) => ({ key, hotkey: hotkey || '', label, desc: desc || '', selected: !!selected, checked }));
    if (!letteredOk && !options.some(o => o.selected)) options[0].selected = true;
    const multi = options.some(o => o.checked !== null);
    const dialog = classify(lines.join('\n'), options, tabs);
    // 질문 = 영역의 마지막 물음표 줄(있으면). 그 위는 본문(명령·설명·계획), 첫 줄이 짧은 이름표면 제목.
    let qi = -1; for (let i = lines.length - 1; i >= 0; i--) if (/\?$/.test(lines[i].trim())) { qi = i; break; }
    if (qi < 0 && dialog === 'ask' && lines.length) qi = 0;
    const question = qi >= 0 ? lines[qi].trim() : '';
    let rest = qi >= 0 ? [...lines.slice(0, qi), ...lines.slice(qi + 1)] : lines; // 물음 줄 아래의 보충(Description·Destination)도 본문에 남긴다
    let title = '';
    const t0 = (rest[0] || '').trim();
    // 폴더를 확인할 수 있게 경로를 제목에 둔다. 본문은 신뢰 여부를 묻는 문장으로 시작한다.
    if (dialog === 'trust' && /^>\s*You are in\s+\S/i.test(t0)) { title = t0; rest = rest.slice(1); }
    else if (qi !== 0 && t0 && t0.length <= 40 && !/[.?!]$/.test(t0) && !/:./.test(t0) && (rest.length > 1 || dialog === 'permission')) { title = t0; rest = rest.slice(1); } // 제목은 물음보다 위에 있는 짧은 이름표(`Bash command`)
    const actions = [];
    if (multi) actions.push({ key: TAB, hotkey: 'Tab', label: '선택 완료 →' });
    return { kind: 'choice', dialog, title, body: trimText(rest), question, tabs, multi, options, actions };
  }
  const strings = body.filter(l => typeof l === 'string');
  const yn = strings.at(-1);
  if (yn && YN_RE.test(yn)) return { kind: 'yn', dialog: 'generic', title: '', body: '', question: trimText(questionRegion(body, body.length)), tabs: null, multi: false, options: [{ key: 'y', hotkey: 'y', label: 'Yes (y)', desc: '', selected: true, checked: null }, { key: 'n', hotkey: 'n', label: 'No (n)', desc: '', selected: false, checked: null }], actions: [] };
  const raw = all.filter(l => typeof l === 'string');
  return { kind: 'raw', dialog: 'generic', title: '', body: '', question: trimText(raw.slice(-12)), tabs: null, multi: false, options: [{ key: ENTER, hotkey: 'Enter', label: 'Enter', desc: '', selected: true, checked: null }, { key: ESC, hotkey: 'Esc', label: 'Esc', desc: '', selected: false, checked: null }], actions: [] };
}

function trimText(arr) {
  const q = arr.map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return q.length > QUESTION_MAX_CHARS ? '…' + q.slice(-QUESTION_MAX_CHARS) : q;
}
