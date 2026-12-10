// IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
// 계약 v2 시험용 모듈(module.json 은 검사가 경우마다 써 넣는다). 받은 말을 notify 로 되돌려 보여 주고, grants 를 받을 때마다 달력 · 읽기를 한 번씩 청한다.
// module.json 의 "test": { "panel": true } = 화면(127.0.0.1 임의 포트 + 1회용 토큰)을 내놓고, /cmd 로 받은 말을 그대로 본체에 보낸다(화면 검사용).
//                         { "quiet": true } = 첫 grants 때의 시험용 잡음(어긋난 번호 · 배지 · 보기 고르기)을 내지 않는다.
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import readline from 'node:readline';

const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const note = (title) => out({ t: 'notify', title, sub: '', target: 'c2' });
let cfg = {}; try { cfg = JSON.parse(fs.readFileSync('module.json', 'utf8')).test || {}; } catch { /* 없음 */ }
let n = 0; let srv = null;
if (cfg.panel) {
  const token = crypto.randomBytes(8).toString('hex');
  srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.searchParams.get('t') !== token) { res.writeHead(403); return res.end(); }
    if (req.method === 'POST' && u.pathname === '/cmd') {
      let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => { try { out(JSON.parse(body)); res.writeHead(204); } catch { res.writeHead(400); } res.end(); });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><body><p id="view">view=${String(u.searchParams.get('view') || '').replace(/[^a-z0-9-]/g, '')}</p>`);
  });
  srv.listen(0, '127.0.0.1', () => out({ t: 'panel', url: `http://127.0.0.1:${srv.address().port}/?t=${token}` }));
}
readline.createInterface({ input: process.stdin }).on('line', (l) => {
  let m; try { m = JSON.parse(l); } catch { return; }
  if (m.t === 'hello') note('hello ' + m.contract);
  if (m.t === 'grants') {
    n++;
    note('grants ' + n + ' ' + (m.calendar ? 'C' : '-') + (m.reader ? 'R' : '-'));
    out({ t: 'cal', id: 'c' + n, what: 'busy', args: { fromMs: 1, toMs: 2 } });
    out({ t: 'ai', id: 'a' + n, system: 's', prompt: 'p' + n });
    if (n === 1 && !cfg.quiet) {
      out({ t: 'cal', id: 'bad id!', what: 'busy', args: {} });
      out({ t: 'badge', count: 3 }); out({ t: 'badge', count: 2, view: 'agent' }); out({ t: 'badge', count: 9, view: 'nope' });
      out({ t: 'views', show: ['human', 'nope'] });
    }
  }
  if (m.t === 'cal-ret') note('cal ' + m.id + ' ' + (m.ok ? 'ok ' + JSON.stringify(m.value) : 'no ' + m.error));
  if (m.t === 'ai-ret') note('ai ' + m.id + ' ' + (m.ok ? 'ok ' + m.text : 'no ' + m.error));
  if (m.t === 'shutdown') { try { srv?.close(); } catch { /* 닫힘 */ } process.exit(0); }
});
process.stdin.on('end', () => process.exit(0));
