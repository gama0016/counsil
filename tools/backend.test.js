/* 백엔드(Code.gs) 단위 테스트 — 실행: node --test tools/*.test.js */
process.env.TZ = 'Asia/Seoul';
const test = require('node:test');
const assert = require('node:assert');
const { loadGas } = require('./gas-fake');

const PW = 'test-password-1234'; // 테스트 전용 값(실제 비밀번호는 스크립트 속성에만)

function env() {
  const { ctx, services } = loadGas();
  ctx.setup();
  services._props.ADMIN_PASSWORD = PW;
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  const token = post({ action: 'admin_login', role: '소통부장', password: PW }).token;
  const get = (params) => JSON.parse(ctx.doGet({ parameter: params }).getContent());
  const submit = (over = {}) => post(Object.assign({
    action: 'submit', type: '건의', category: '복지', content: '도서관 앞 우산 대여를 늘려 주세요', contact: '', consent: 'Y', src: 'cafe', elapsed: 5000
  }, over));
  const sheet = () => services._sheets['사이트 대장'];
  return { ctx, services, post, get, submit, sheet, token };
}

test('접수: 접수번호 YYMMDD-01부터 순서대로 발급', () => {
  const e = env();
  const a = e.submit();
  const b = e.submit({ content: '다른 내용입니다 다섯자 이상' });
  assert.ok(a.ok, JSON.stringify(a));
  assert.match(a.id, /^\d{6}-01$/);
  assert.match(b.id, /^\d{6}-02$/);
  assert.match(a.code, /^[BCDFGHJKLMNPQRSTVWXZ]{5}$/);
  assert.strictEqual(e.sheet().rows.length, 3);
});

test('접수: 입력 검증·자동 제출 차단·중복 차단', () => {
  const e = env();
  assert.strictEqual(e.submit({ type: '' }).ok, false);
  assert.strictEqual(e.submit({ category: '없는분류' }).ok, false);
  assert.strictEqual(e.submit({ division: '없는계열' }).ok, false);
  assert.strictEqual(e.submit({ division: '동물보건과' }).ok, false); // 계열 3개만 허용
  assert.strictEqual(e.submit({ content: '짧음' }).ok, false);
  assert.strictEqual(e.submit({ content: 'x'.repeat(2001) }).ok, false);
  assert.strictEqual(e.submit({ hp: 'bot' }).ok, false);
  assert.strictEqual(e.submit({ elapsed: 500 }).ok, false);
  assert.strictEqual(e.submit().ok, true);
  const dup = e.submit();
  assert.strictEqual(dup.ok, false);
  assert.match(dup.error, /같은 내용/);
});

test('접수: 전체 접수량 제한(10분 40건)', () => {
  const e = env();
  for (let i = 0; i < 40; i++) assert.ok(e.submit({ content: '도배 테스트 ' + i }).ok);
  assert.strictEqual(e.submit({ content: '41번째 접수' }).ok, false);
});

test('접수: 수식 주입 방지, 개인정보 자동 표시', () => {
  const e = env();
  e.submit({ content: '=HYPERLINK("http://x")', contact: '010-1234-5678' });
  const row = e.sheet().rows[1];
  const map = e.ctx.headerMap_(e.sheet());
  assert.strictEqual(row[map.content - 1], "'=HYPERLINK(\"http://x\")");
  assert.match(row[map.flags - 1], /전화번호/);
});

test('기한: 건의 12일(이관 3 + 처리 계획 7 + 답변 2), 질문 48시간', () => {
  const { ctx } = env();
  const at = (s) => new Date(s + '+09:00');
  const iso = (d) => new Date(d.getTime() + 9 * 3600000).toISOString().slice(0, 16);
  assert.strictEqual(iso(ctx.computeDue_('건의', at('2027-03-02T15:00:00'))), '2027-03-14T15:00');
  assert.strictEqual(iso(ctx.computeDue_('질문', at('2027-03-05T23:00:00'))), '2027-03-07T23:00');
});

test('접수: 계열(선택) 기록', () => {
  const e = env();
  assert.ok(e.submit({ division: '스마트원예계열' }).ok);
  assert.ok(e.submit({ content: '계열 미선택 건입니다' }).ok);
  const map = e.ctx.headerMap_(e.sheet());
  assert.strictEqual(e.sheet().rows[1][map.division - 1], '스마트원예계열');
  assert.strictEqual(e.sheet().rows[2][map.division - 1], '');
  assert.strictEqual(e.post({ action: 'admin_list', token: e.token }).items[1].division, '스마트원예계열');
});

test('보드: 게시(Y)+요약+공개 동의가 모두 있어야 공개', () => {
  const e = env();
  const a = e.submit();
  const b = e.submit({ content: '공개 미동의 건입니다', consent: 'N' });
  assert.strictEqual(e.get({ action: 'board' }).items.length, 0);

  // 요약 없이 게시 시도 → 거부
  let r = e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { publish: 'Y' } });
  assert.strictEqual(r.ok, false);
  r = e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { publish: 'Y', summary: '우산 대여 확대 요청' } });
  assert.ok(r.ok, JSON.stringify(r));
  // 미동의 건 게시 시도 → 거부
  r = e.post({ action: 'admin_update', token: e.token, id: b.id, fields: { publish: 'Y', summary: '요약' } });
  assert.strictEqual(r.ok, false);

  const board = e.get({ action: 'board' });
  assert.strictEqual(board.items.length, 1);
  assert.strictEqual(board.items[0].summary, '우산 대여 확대 요청');
  assert.strictEqual(board.items[0].content, undefined, '원문 미노출');
  assert.strictEqual(board.items[0].contact, undefined, '연락처 미노출');
  assert.strictEqual(board.stats.total, 2);
});

test('관리자: 부서 지정 시 이관·이관일 기록, 처리 중은 처리계획 회신일, 완료는 답변 필수', () => {
  const e = env();
  const a = e.submit();
  let r = e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { status: '이관' } });
  assert.strictEqual(r.ok, false, '부서 없이 이관 불가');
  r = e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { dept: '복지부' } });
  assert.ok(r.ok, JSON.stringify(r));
  let list = e.post({ action: 'admin_list', token: e.token });
  let item = list.items[0];
  assert.strictEqual(item.status, '이관');
  assert.ok(item.transferredAt);
  assert.ok(item.planDue && item.transferDue);
  assert.strictEqual(item.updatedBy, '소통부장');
  assert.strictEqual(list.dept, '소통부');
  assert.strictEqual(list.options.routing['복지'], '복지부');

  r = e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { status: '처리 중' } });
  assert.ok(r.ok);
  assert.ok(e.post({ action: 'admin_list', token: e.token }).items[0].planAt);

  r = e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { status: '답변 완료' } });
  assert.strictEqual(r.ok, false);
  r = e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { status: '반영 불가' } });
  assert.match(r.error, /사유/);
  r = e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { status: '답변 완료', reply: '우산 20개 추가 구매 예정' } });
  assert.ok(r.ok);
  item = e.post({ action: 'admin_list', token: e.token }).items[0];
  assert.ok(item.repliedAt);
  assert.strictEqual(e.get({ action: 'board' }).stats.onTime, 1);

  // 다시 처리 중으로 되돌리면 답변일 비움
  e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { status: '처리 중' } });
  assert.strictEqual(e.post({ action: 'admin_list', token: e.token }).items[0].repliedAt, '');
});

test('관리자: 질문은 부서 이관 없이 바로 답변 가능', () => {
  const e = env();
  const q = e.submit({ type: '질문', category: '학사', content: '수강 정정 기간이 언제인가요?' });
  const r = e.post({ action: 'admin_update', token: e.token, id: q.id, fields: { status: '답변 완료', reply: '3월 4일~8일입니다.' } });
  assert.ok(r.ok, JSON.stringify(r));
});

test('관리자: 비밀번호 로그인 → 토큰으로만 목록·수정 가능', () => {
  const e = env();
  const a = e.submit();
  // 토큰 없이·틀린 토큰으로는 학생 글 열람·답변 불가
  for (const t of [undefined, '', 'x'.repeat(64), 'a'.repeat(64)]) {
    const r = e.post({ action: 'admin_list', token: t });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.auth, false);
    assert.strictEqual(r.items, undefined);
  }
  const u = e.post({ action: 'admin_update', id: a.id, fields: { status: '답변 완료', reply: '무단 답변' } });
  assert.strictEqual(u.auth, false);
  assert.strictEqual(e.sheet().rows[1][e.sheet().rows[0].indexOf('학생 답변')] || '', '');
  // 예전 방식(key) 요청도 거부
  assert.strictEqual(e.post({ action: 'admin_list', key: PW }).auth, false);

  // 틀린 비밀번호·직책 누락
  assert.strictEqual(e.post({ action: 'admin_login', role: '소통부장', password: 'wrong-password' }).ok, false);
  assert.match(e.post({ action: 'admin_login', role: '', password: PW }).error, /직책/);
  assert.match(e.post({ action: 'admin_login', role: '없는직책', password: PW }).error, /직책/);

  // 정상 로그인: 토큰 발급 + 직책·부서
  const ok = e.post({ action: 'admin_login', role: '복지부장', password: ' ' + PW + ' ' });
  assert.ok(ok.ok, JSON.stringify(ok));
  assert.match(ok.token, /^[0-9a-f]{64}$/);
  assert.strictEqual(ok.name, '복지부장');
  assert.strictEqual(ok.dept, '복지부');
  assert.ok(!JSON.stringify(ok).includes(PW), '응답에 비밀번호 없음');
  const list = e.post({ action: 'admin_list', token: ok.token });
  assert.ok(list.ok);
  assert.strictEqual(list.name, '복지부장');
  assert.strictEqual(e.post({ action: 'admin_me', token: ok.token }).dept, '복지부');
  // 수정자 기록 = 로그인 때 고른 직책
  e.post({ action: 'admin_update', token: ok.token, id: a.id, fields: { status: '답변 완료', reply: '답변입니다' } });
  assert.strictEqual(e.sheet().rows[1][e.sheet().rows[0].indexOf('최종 수정자')], '복지부장');

  // 로그아웃 → 토큰 무효
  assert.ok(e.post({ action: 'admin_logout', token: ok.token }).ok);
  assert.strictEqual(e.post({ action: 'admin_list', token: ok.token }).auth, false);
});

test('관리자: 비밀번호 10회 틀리면 10분 잠금(맞는 비밀번호도), 학생 기능은 정상', () => {
  const e = env();
  let last;
  for (let i = 0; i < 10; i++) last = e.post({ action: 'admin_login', role: '소통부장', password: 'wrong-' + i });
  assert.match(last.error, /0회 더 틀리면/);
  const locked = e.post({ action: 'admin_login', role: '소통부장', password: PW });
  assert.strictEqual(locked.ok, false);
  assert.strictEqual(locked.locked, true);
  assert.ok(e.submit().ok, '잠금 중에도 학생 접수 가능');
  // 이미 로그인한 운영진은 계속 사용 가능
  assert.ok(e.post({ action: 'admin_list', token: e.token }).ok);
  // 10분 뒤 잠금 해제
  e.services._cache.get('adm_fail').exp = Date.now() - 1;
  assert.ok(e.post({ action: 'admin_login', role: '소통부장', password: PW }).ok);
});

test('관리자: 비밀번호 변경 시 기존 로그인 해제, 미설정·짧은 비밀번호는 로그인 불가', () => {
  const e = env();
  assert.ok(e.post({ action: 'admin_list', token: e.token }).ok);
  e.services._props.ADMIN_PASSWORD = 'new-password-5678';
  assert.strictEqual(e.post({ action: 'admin_list', token: e.token }).auth, false);
  assert.strictEqual(e.post({ action: 'admin_login', role: '소통부장', password: PW }).ok, false);
  assert.ok(e.post({ action: 'admin_login', role: '소통부장', password: 'new-password-5678' }).ok);

  e.services._props.ADMIN_PASSWORD = 'short';
  assert.match(e.post({ action: 'admin_login', role: '소통부장', password: 'short' }).error, /설정되지 않았/);
  delete e.services._props.ADMIN_PASSWORD;
  assert.match(e.post({ action: 'admin_login', role: '소통부장', password: '' }).error, /설정되지 않았/);
  assert.throws(() => e.ctx.checkAdminPassword(), /ADMIN_PASSWORD/);
  e.services._props.ADMIN_PASSWORD = 'new-password-5678';
  e.ctx.checkAdminPassword();
  assert.ok(!e.services._logs.join('\n').includes('new-password-5678'), '로그에 비밀번호 없음');
});

test('관리자: 직책 목록 공개(비밀번호 없이), 비밀번호는 응답에 없음', () => {
  const e = env();
  const r = e.get({ action: 'admin_roles' });
  assert.ok(r.ok);
  assert.ok(r.roles.includes('소통부장'));
  assert.ok(!JSON.stringify(r).includes(PW));
});

test('조회: 조회 코드 10회 실패 시 해당 건 잠금', () => {
  const e = env();
  const a = e.submit();
  for (let i = 0; i < 10; i++) e.post({ action: 'lookup', id: a.id, code: 'ZZZZZ' });
  assert.match(e.post({ action: 'lookup', id: a.id, code: a.code }).error, /초과/);
});

test('조회: 비공개 건은 조회 코드 필요, 코드 일치 시 회신 확인', () => {
  const e = env();
  const a = e.submit({ consent: 'N' });
  e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { status: '답변 완료', reply: '답변입니다' } });

  assert.strictEqual(e.get({ action: 'lookup', id: a.id }).ok, false);
  assert.strictEqual(e.post({ action: 'lookup', id: a.id, code: 'ZZZZZ' }).ok, false);
  const ok = e.post({ action: 'lookup', id: a.id, code: a.code.toLowerCase() });
  assert.ok(ok.ok);
  assert.strictEqual(ok.item.reply, '답변입니다');
  assert.strictEqual(ok.item.summary, '');
  assert.strictEqual(e.post({ action: 'lookup', id: '없는번호' }).ok, false);
});

test('연락처 자동 삭제: 답변 후 14일 경과 건만', () => {
  const e = env();
  const a = e.submit({ contact: 'kakao_id' });
  const b = e.submit({ content: '두 번째 건의 내용', contact: 'mail@x.com' });
  e.post({ action: 'admin_update', token: e.token, id: a.id, fields: { status: '답변 완료', reply: '완료' } });
  e.post({ action: 'admin_update', token: e.token, id: b.id, fields: { status: '답변 완료', reply: '완료' } });
  const map = e.ctx.headerMap_(e.sheet());
  e.sheet().rows[1][map.repliedAt - 1] = new Date(Date.now() - 15 * 86400000);
  e.ctx.purgeContacts();
  assert.strictEqual(e.sheet().rows[1][map.contact - 1], '');
  assert.strictEqual(e.sheet().rows[2][map.contact - 1], 'mail@x.com');
});

test('공지: 게시=Y·게시일 지난 글만, 고정 먼저·최신순, https 링크만', () => {
  const e = env();
  const n = e.services._sheets['공지'];
  assert.strictEqual(n.rows.length, 2, '예시 행 1개');
  assert.strictEqual(e.get({ action: 'notices' }).items.length, 0, '예시는 게시=N');
  const map = e.ctx.headerMap_(n, e.ctx.NOTICE_COLUMNS);
  const add = (o) => {
    const row = [];
    for (const k in o) row[map[k] - 1] = o[k];
    n.rows.push(row);
  };
  const day = (d) => new Date(Date.now() + d * 86400000);
  add({ date: day(-3), kind: '공지', title: '오래된 공지', body: '본문', publish: 'Y', pin: 'N' });
  add({ date: day(-1), kind: '행사', title: '새 행사', body: '본문', link: 'https://example.com/a', publish: 'Y', pin: 'N' });
  add({ date: day(-5), kind: '복지', title: '고정 글', body: '본문', link: 'javascript:alert(1)', publish: 'Y', pin: 'Y' });
  add({ date: day(2), kind: '공지', title: '예약 글', body: '본문', publish: 'Y', pin: 'N' });
  add({ date: day(-1), kind: '공지', title: '미게시 글', body: '본문', publish: 'N', pin: 'N' });
  const items = e.get({ action: 'notices' }).items;
  assert.deepStrictEqual(items.map((x) => x.title), ['고정 글', '새 행사', '오래된 공지']);
  assert.strictEqual(items[0].link, '', '위험 링크 제거');
  assert.strictEqual(items[1].link, 'https://example.com/a');
  assert.strictEqual(e.get({ action: 'notices', limit: '1' }).items.length, 1);
});
