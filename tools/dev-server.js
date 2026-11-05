#!/usr/bin/env node
/*
 * 로컬 미리보기 서버: site/ 정적 파일 + /api(Code.gs를 메모리 시트로 실행)
 * 실행: node tools/dev-server.js [포트]   → http://localhost:8080
 * 관리자 키(로컬 전용): local-admin-key-0000000000
 */
process.env.TZ = 'Asia/Seoul';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadGas } = require('./gas-fake');

const ROOT = path.join(__dirname, '..', 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

function createServer() {
  const { ctx, services } = loadGas();
  ctx.setup();
  services._props.ADMIN_KEYS = JSON.stringify({ '이현호': 'local-admin-key-0000000000', '정인서': 'local-admin-key-1111111111' });

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname === '/api') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const out = req.method === 'POST'
          ? ctx.doPost({ postData: { contents: body } })
          : ctx.doGet({ parameter: Object.fromEntries(u.searchParams) });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(out.getContent());
      });
      return;
    }
    let p = decodeURIComponent(u.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
    let data = fs.readFileSync(file);
    if (p === '/assets/config.js') {
      data = Buffer.from(data.toString().replace(/API_URL:\s*'[^']*'/, "API_URL: '/api'").replace(/BASE_URL:\s*'[^']*'/, "BASE_URL: 'http://localhost:" + server.address().port + "/'"));
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
  return { server, ctx, services };
}

if (require.main === module) {
  const port = Number(process.argv[2] || 8080);
  const { server } = createServer();
  server.listen(port, () => {
    console.log('http://localhost:' + port + '  (관리자 키: local-admin-key-0000000000)');
  });
}

module.exports = { createServer };
