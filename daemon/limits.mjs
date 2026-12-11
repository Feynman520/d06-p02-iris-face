// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 한도 인지 — TeamClaude 대시보드(127.0.0.1:<dashPort>, 기본 3457)의 /api/status 를 읽는다. 프록시·뷰어가 꺼져 있으면 null(판정에서 생략).
// TeamClaude 도구 자체가 없는 PC(공개 배포본)면 네트워크를 건드리지 않고 바로 null — 배터리·서랍은 화면이 features.dashboard 로 숨긴다(2026-09-11 매듭 풀기).
import { dashDir, dashPort } from './paths.mjs';
const URL_ = `http://127.0.0.1:${dashPort()}/api/status`;
const ENABLED = !!dashDir();
let cache = { at: 0, value: null };

/**
 * @param {{ maxAgeMs?: number, skip?: string[] }} o  skip = 판정도 전달도 하지 않을 공급자(안티그래비티 화면 잠금 = ['google'])
 * @returns 대시보드에 닿지 못하면 null(화면은 「대시보드」 글자), 닿으면 judgeLimits 의 결과
 */
export async function readLimits({ maxAgeMs = 30000, skip = [] } = {}) {
  if (!ENABLED) return null;
  if (Date.now() - cache.at < maxAgeMs) return cache.value;
  let value = null;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(URL_, { signal: ctl.signal }); clearTimeout(t);
    if (r.ok) value = judgeLimits(await r.json(), { skip });
  } catch { value = null; }
  cache = { at: Date.now(), value };
  return value;
}
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// ───────── 헤더 배터리의 판정(2026-12-05 사용자 지정 — 클로드 · 코덱스 · 안티그래비티 모두 이 한 곳, 같은 규칙) ─────────
// 배터리 = 남은 **주간(7일) 한도**. 상태는 셋:
//   none    = 연결된 계정이 없다(그 공급자의 계정이 없거나 꺼 둔 계정뿐)          → 화면은 배터리를 그리지 않는다
//   unknown = 계정은 있는데 주간 값을 읽지 못했다(막 켜짐 · 로그인이 끊긴 계정뿐) → 빈 배터리 + 「—」
//   ok      = 값을 읽었다. d7 = 쓴 비율(0 ~ 1) → 남은 % / 주간 한도를 전부 썼으면 d7 = 1 · spent = true → 0%
// 고장의 원형(2026-12-05): 안티그래비티만 따로 "agy 를 실제로 띄워 본 결과"로 그려, 구글 계정이 전부 소진돼 그 확인이 실패하면 0% 가 아니라 배터리가 사라졌다.
//   그 확인(antigravity.status.mjs)은 로그인 판정(에이전트 단추)에만 쓰고, 배터리는 여기서 중계기 대시보드의 값으로만 정한다 — 다시 묶지 않는다.
// 5시간 한도로 잠깐 막힌 것은 소진이 아니다(주간 값을 그대로 보인다).
export const PROVIDERS = ['anthropic', 'codex', 'google'];
const providerOf = (a) => (a?.provider === 'codex' || a?.provider === 'google' ? a.provider : 'anthropic'); // 값 없음 · claude = anthropic(중계기의 기본)
const future = (t, now) => (typeof t === 'number' && Number.isFinite(t) && t > now ? t : null);

/** 구글 계정의 주간 묶음 하나: 기본 모델(가운데 등급 — Carbon · 옛 판은 Argon)의 주간 → 없으면 첫 주간. 묶음이 없으면 null(통합 값으로 물러난다) */
function googleWeekly(q) {
  const bs = (Array.isArray(q?.googleBuckets) ? q.googleBuckets : []).filter((b) => b && typeof b === 'object' && num(b.remaining) !== null && b.window === 'weekly');
  return bs.find((b) => /carbon|argon/i.test(String(b.group || ''))) || bs[0] || null;
}
/** 계정 하나의 주간: { d7: 쓴 비율 | null(모름), reset: 다시 차는 때(ms) | null } */
export function weeklyOf(a) {
  const q = a?.quota || {};
  if (providerOf(a) === 'google') {
    const b = googleWeekly(q);
    if (b) return { d7: 1 - Math.max(0, Math.min(1, b.remaining)), reset: num(b.resetAt) };
  }
  const d7 = num(q.unified7d);
  return { d7: d7 === null ? null : Math.max(0, Math.min(1, d7)), reset: num(q.unified7dReset) };
}
function entry(a, w, extra = {}) {
  const q = a.quota || {};
  const e = { state: 'ok', account: a.name, h5: num(q.unified5h), d7: w.d7, d7Fable: num(q.unified7dFable), d7Sonnet: num(q.unified7dSonnet), d7Reset: w.reset, spent: w.d7 >= 1, ...extra };
  if (providerOf(a) === 'google') { // 설명 풍선용: 그 계정의 묶음들(이름 · 기간 · 남은 비율 · 다시 차는 때 — 이메일 · 열쇠 없음)
    e.buckets = (Array.isArray(q.googleBuckets) ? q.googleBuckets : []).filter((b) => b && typeof b === 'object' && num(b.remaining) !== null)
      .map((b) => ({ group: String(b.group || ''), window: String(b.window || ''), remaining: Math.max(0, Math.min(1, b.remaining)), reset: num(b.resetAt) }));
  }
  return e;
}
/**
 * 공급자 하나의 판정(순수 함수 — 시험이 직접 부른다).
 * @param {object[]} accounts 그 공급자의 계정들(중계기 상태 그대로)  @param {string|null} current 중계기가 지금 쓰는 계정 이름(쓸 수 있는 계정이 없으면 null)
 */
export function judgeProvider(accounts, current, now = Date.now()) {
  const on = (Array.isArray(accounts) ? accounts : []).filter((a) => a && !a.disabled);
  if (!on.length) return { state: 'none' };
  const live = on.filter((a) => a.status !== 'error').map((a) => ({ a, w: weeklyOf(a) })); // 로그인이 끊긴 계정의 값은 믿지 않는다
  if (!live.length) return { state: 'unknown', why: 'login' };
  // 지금 쓰는 계정이 있으면 그 계정의 값. 그 계정의 값을 아직 못 읽었다고 다른 계정의 값을 대신 보이지 않는다(다른 계정의 80% 가 내 것처럼 보인다)
  const cur = current ? live.find((x) => x.a.name === current) : null;
  if (cur) return cur.w.d7 === null ? { state: 'unknown', why: 'unread', account: cur.a.name } : entry(cur.a, cur.w);
  // 지금 쓰는 계정이 없다 = 쓸 수 있는 계정이 없다(주간 소진 · 5시간 한도 · 잠깐 제한). 배터리는 주간만 뜻하므로:
  //   주간이 남은 계정이 있으면 그 가운데 가장 먼저 다시 차는 계정의 값(중계기가 계정을 고르는 차례와 같다) · 전부 다 썼으면 0% · 아직 못 읽은 계정이 섞여 있으면 모름
  const known = live.filter((x) => x.w.d7 !== null);
  const left = known.filter((x) => x.w.d7 < 1);
  const soonest = (list) => list.reduce((best, x) => ((future(x.w.reset, now) ?? Infinity) < (future(best.w.reset, now) ?? Infinity) ? x : best));
  if (left.length) { const x = soonest(left); return entry(x.a, x.w, { blocked: true }); }
  if (!known.length || known.length < live.length) return { state: 'unknown', why: 'unread' };
  const x = soonest(known);
  return entry(x.a, { d7: 1, reset: future(x.w.reset, now) }, { accounts: known.length });
}
/** 중계기 대시보드의 상태 JSON → 화면에 줄 값(순수 함수). skip 에 든 공급자는 키 자체를 싣지 않는다 */
export function judgeLimits(status, { skip = [], now = Date.now() } = {}) {
  const all = Array.isArray(status?.accounts) ? status.accounts : [];
  const cur = status?.currentAccounts || {};
  const out = { v: 2, at: new Date(now).toISOString() };
  for (const p of PROVIDERS) {
    if (skip.includes(p)) continue;
    out[p] = judgeProvider(all.filter((a) => providerOf(a) === p), typeof cur[p] === 'string' ? cur[p] : null, now);
  }
  return out;
}

/**
 * 한도에 따라 조합을 한 단계 내리거나 코덱스로 기울인다. 규칙(조합-규칙표 서두):
 *  - Fable 주간 ≥ 50% → cl-max 금지(cl-deep으로)
 *  - 클로드 주간 ≥ 80% 또는 5시간 ≥ 90% → 한 단계 내리고, 구현류면 코덱스 후보를 앞세운다
 *  - 코덱스 5시간 ≥ 90% → 코덱스 한 단계 내림
 */
export function applyLimits(alias, limits, step) {
  if (!limits) return { alias, notes: [] };
  const notes = []; let a = alias;
  const an = limits.anthropic, cx = limits.codex;
  if (an) {
    if (a === 'cl-max' && an.d7Fable != null && an.d7Fable >= 0.5) { a = 'cl-deep'; notes.push(`Fable 주간 ${pct(an.d7Fable)} → cl-deep`); }
    if ((an.d7 != null && an.d7 >= 0.8) || (an.h5 != null && an.h5 >= 0.9)) { const b = step(a, -1); if (b !== a) { notes.push(`클로드 한도 주간 ${pct(an.d7)}·5시간 ${pct(an.h5)} → ${b}`); a = b; } }
  }
  if (cx && (cx.h5 != null && cx.h5 >= 0.9) && /^c(odex|x-)/.test(a)) { const b = step(a, -1); if (b !== a) { notes.push(`코덱스 5시간 ${pct(cx.h5)} → ${b}`); a = b; } }
  return { alias: a, notes };
}
const pct = (v) => v == null ? '?' : Math.round(v * 100) + '%';
