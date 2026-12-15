// 폴더 선택 창의 실제 코드에 시험용 폴더 목록을 준다. 실행 중인 창이나 최근 사용 기록은 건드리지 않는다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const folder = (rel, type, lifecycle = 'active') => ({
  rel, type, lifecycle, path: 'root\\' + rel, name: rel.split('\\').pop(),
  codes: rel.split('\\').map(s => s.slice(0, 3)),
});
const role = folder('R01-Example', 'role');
const domain = folder(role.rel + '\\D01-Study', 'domain');
const old = folder(domain.rel + '\\_archive\\2000-01-01\\P01-Old', 'project', 'archived');
const current = folder(domain.rel + '\\P01-Current', 'project');
const sleeping = folder(domain.rel + '\\P02-Sleeping', 'project', 'dormant');
const data = {
  root: folder('', 'root'), folders: [role, domain, old, current, sleeping],
  recent: [old.path, current.path],
};

const elements = new Map();
function element(selector) {
  if (!elements.has(selector)) elements.set(selector, {
    classList: { add() {}, remove() {} }, focus() {}, scrollIntoView() {},
    addEventListener(name, handler) { this[name] = handler; },
  });
  return elements.get(selector);
}
const window = {};
runInNewContext(readFileSync(new URL('../app/folders.js', import.meta.url), 'utf8'), {
  window, document: { querySelector: element, addEventListener() {} },
  CSS: { escape: s => s }, fetch: async () => ({ json: async () => structuredClone(data) }),
});
const picked = [];
window.FolderPicker.init({ onPick: f => picked.push(f.rel) });
await window.FolderPicker.show(current.rel);
const list = element('#fp-list'), recent = element('#fp-recent'), search = element('#fp-search');
assert.ok(!list.innerHTML.includes(old.name), '보관된 프로젝트가 최상위 목록에 나타남');
assert.ok(list.innerHTML.includes(current.name) && list.innerHTML.includes(sleeping.name));
assert.ok(!recent.innerHTML.includes(old.name) && recent.innerHTML.includes(current.name));
for (const query of ['P01', old.name]) {
  search.value = query;
  search.input({ target: search });
  assert.ok(!list.innerHTML.includes(old.name), '검색에서 보관된 프로젝트가 나타남');
  assert.equal(list.innerHTML.includes(current.name), query === 'P01');
}
// 화면을 갱신하기 전의 최근 사용 단추에서 늦게 도착한 선택도 무시한다.
for (const f of [old, current]) recent.click({ target: { closest: () => ({ dataset: { rel: f.rel } }) } });
assert.deepEqual(picked, [current.rel]);
console.log('PASS 폴더 선택에서 보관 프로젝트 제외, 같은 번호의 현행 프로젝트와 휴면 프로젝트 유지');
