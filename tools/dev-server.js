#!/usr/bin/env node
/*
 * 로컬 미리보기 서버: site/ 정적 파일 + /api(Code.gs를 메모리 시트로 실행)
 * 실행: node tools/dev-server.js [포트]   → http://localhost:8080
 * 관리자 키(로컬 전용): 소통부장 local-admin-key-0000000000 / 복지부장 local-admin-key-1111111111
 */
process.env.TZ = 'Asia/Seoul';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadGas } = require('./gas-fake');

const ROOT = path.join(__dirname, '..', 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

// 미리보기용 공지(메모리 시트에만 존재)
function seedNotices(ctx, services) {
  const sheet = services._sheets['공지'];
  const map = ctx.headerMap_(sheet, ctx.NOTICE_COLUMNS);
  const day = (d) => new Date(Date.now() + d * 86400000);
  const rows = [
    { date: day(-1), kind: '행사', title: '2027 새학기 웰컴 주간 안내', body: '3월 8일~10일, 신입생 환영 행사와 웰컴키트 배부를 진행합니다.\n자세한 일정은 인스타그램을 확인해 주세요.', publish: 'Y', pin: 'N', author: '기획부' },
    { date: day(-4), kind: '공지', title: '총학생회 홈페이지를 열었습니다', body: '공지, 익명 건의·질문, 처리 현황을 이곳에서 확인할 수 있습니다.', publish: 'Y', pin: 'Y', author: '홍보부' },
    { date: day(-2), kind: '제휴', title: '학교 앞 제휴 업체 할인 안내', body: '학생증 제시 시 10% 할인됩니다.', link: 'https://example.com/', publish: 'Y', pin: 'N', author: '복지부' }
  ];
  rows.forEach((o) => {
    const line = [];
    for (const k in o) line[map[k] - 1] = o[k];
    sheet.rows.push(line);
  });
}

function createServer() {
  const { ctx, services } = loadGas();
  ctx.setup();
  services._props.ADMIN_KEYS = JSON.stringify({ '소통부장': 'local-admin-key-0000000000', '복지부장': 'local-admin-key-1111111111' });
  seedNotices(ctx, services);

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
    console.log('http://localhost:' + port + '  (관리자 키 소통부장: local-admin-key-0000000000)');
  });
}

module.exports = { createServer };
