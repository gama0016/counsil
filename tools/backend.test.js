/* 백엔드(Code.gs) 단위 테스트 — 실행: node --test tools/ */
process.env.TZ = 'Asia/Seoul';
const test = require('node:test');
const assert = require('node:assert');
const { loadGas } = require('./gas-fake');

const KEY = 'test-admin-key-0000000000';

function env() {
  const { ctx, services } = loadGas();
  ctx.setup();
  services._props.ADMIN_KEYS = JSON.stringify({ '이현호': KEY });
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  const get = (params) => JSON.parse(ctx.doGet({ parameter: params }).getContent());
  const submit = (over = {}) => post(Object.assign({
    action: 'submit', type: '건의', category: '시설', content: '원예관 2층 정수기가 고장났어요', contact: '', consent: 'Y', src: 'cafe', elapsed: 5000
  }, over));
  const sheet = () => services._sheets['사이트 대장'];
  return { ctx, services, post, get, submit, sheet };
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

test('기한: 건의 7일, 질문은 응답 시간(평일 9~22시) 시작부터 24시간', () => {
  const { ctx } = env();
  const at = (s) => new Date(s + '+09:00');
  const iso = (d) => new Date(d.getTime() + 9 * 3600000).toISOString().slice(0, 16);
  assert.strictEqual(iso(ctx.computeDue_('건의', at('2026-11-06T15:00:00'))), '2026-11-13T15:00');
  assert.strictEqual(iso(ctx.computeDue_('질문', at('2026-11-04T10:00:00'))), '2026-11-05T10:00'); // 수 → 목
  assert.strictEqual(iso(ctx.computeDue_('질문', at('2026-11-04T07:00:00'))), '2026-11-05T09:00'); // 이른 아침 → 9시 기준
  assert.strictEqual(iso(ctx.computeDue_('질문', at('2026-11-06T23:00:00'))), '2026-11-10T09:00'); // 금 밤 → 월 9시 + 24h
  assert.strictEqual(iso(ctx.computeDue_('질문', at('2026-11-07T12:00:00'))), '2026-11-10T09:00'); // 토 → 월 9시 + 24h
});

test('보드: 게시(Y)+요약+공개 동의가 모두 있어야 공개', () => {
  const e = env();
  const a = e.submit();
  const b = e.submit({ content: '공개 미동의 건입니다', consent: 'N' });
  assert.strictEqual(e.get({ action: 'board' }).items.length, 0);

  // 요약 없이 게시 시도 → 거부
  let r = e.post({ action: 'admin_update', key: KEY, id: a.id, fields: { publish: 'Y' } });
  assert.strictEqual(r.ok, false);
  r = e.post({ action: 'admin_update', key: KEY, id: a.id, fields: { publish: 'Y', summary: '원예관 정수기 수리 요청' } });
  assert.ok(r.ok, JSON.stringify(r));
  // 미동의 건 게시 시도 → 거부
  r = e.post({ action: 'admin_update', key: KEY, id: b.id, fields: { publish: 'Y', summary: '요약' } });
  assert.strictEqual(r.ok, false);

  const board = e.get({ action: 'board' });
  assert.strictEqual(board.items.length, 1);
  assert.strictEqual(board.items[0].summary, '원예관 정수기 수리 요청');
  assert.strictEqual(board.items[0].content, undefined, '원문 미노출');
  assert.strictEqual(board.items[0].contact, undefined, '연락처 미노출');
  assert.strictEqual(board.stats.total, 2);
});

test('관리자: 담당 지정 시 배정, 회신 완료는 회신 내용 필수·회신일 기록', () => {
  const e = env();
  const a = e.submit();
  let r = e.post({ action: 'admin_update', key: KEY, id: a.id, fields: { assignee: '정인서' } });
  assert.ok(r.ok);
  let item = e.post({ action: 'admin_list', key: KEY }).items[0];
  assert.strictEqual(item.status, '배정');
  assert.strictEqual(item.updatedBy, '이현호');

  r = e.post({ action: 'admin_update', key: KEY, id: a.id, fields: { status: '회신 완료' } });
  assert.strictEqual(r.ok, false);
  r = e.post({ action: 'admin_update', key: KEY, id: a.id, fields: { status: '회신 완료', reply: '생활관에 전달, 11.10 수리 완료' } });
  assert.ok(r.ok);
  item = e.post({ action: 'admin_list', key: KEY }).items[0];
  assert.ok(item.repliedAt);
  assert.strictEqual(e.get({ action: 'board' }).stats.onTime, 1);
});

test('관리자: 잘못된 키 거부(반복 실패 후에도 정상 키는 접속 가능)', () => {
  const e = env();
  const bad = e.post({ action: 'admin_list', key: 'wrong-key-wrong-key-123' });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.auth, false);
  for (let i = 0; i < 20; i++) e.post({ action: 'admin_login', key: 'wrong-key-wrong-key-123' });
  assert.strictEqual(e.post({ action: 'admin_login', key: KEY }).name, '이현호');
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
  e.post({ action: 'admin_update', key: KEY, id: a.id, fields: { status: '회신 완료', reply: '답변입니다' } });

  assert.strictEqual(e.get({ action: 'lookup', id: a.id }).ok, false);
  assert.strictEqual(e.post({ action: 'lookup', id: a.id, code: 'ZZZZZ' }).ok, false);
  const ok = e.post({ action: 'lookup', id: a.id, code: a.code.toLowerCase() });
  assert.ok(ok.ok);
  assert.strictEqual(ok.item.reply, '답변입니다');
  assert.strictEqual(ok.item.summary, '');
  assert.strictEqual(e.post({ action: 'lookup', id: '없는번호' }).ok, false);
});

test('연락처 자동 삭제: 회신 후 14일 경과 건만', () => {
  const e = env();
  const a = e.submit({ contact: 'kakao_id' });
  const b = e.submit({ content: '두 번째 건의 내용', contact: 'mail@x.com' });
  e.post({ action: 'admin_update', key: KEY, id: a.id, fields: { status: '회신 완료', reply: '완료' } });
  e.post({ action: 'admin_update', key: KEY, id: b.id, fields: { status: '회신 완료', reply: '완료' } });
  const map = e.ctx.headerMap_(e.sheet());
  e.sheet().rows[1][map.repliedAt - 1] = new Date(Date.now() - 15 * 86400000);
  e.ctx.purgeContacts();
  assert.strictEqual(e.sheet().rows[1][map.contact - 1], '');
  assert.strictEqual(e.sheet().rows[2][map.contact - 1], 'mail@x.com');
});
