#!/usr/bin/env node
/*
 * 전 과정 점검(브라우저 자동 실행): 접수 → 관리자 처리 → 본인 조회(공개 보드 없음)
 * 실행: node tools/e2e.js [스크린샷 저장 폴더]
 */
process.env.TZ = 'Asia/Seoul';
const assert = require('assert');
const path = require('path');
const { chromium, devices } = require('playwright');
const { createServer } = require('./dev-server');

(async () => {
  const shots = process.argv[2];
  const { server, services } = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = 'http://localhost:' + server.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const snap = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }); };

  try {
    // 1) QR 유입(?src=cafe) → 첫 화면
    await page.goto(base + '?src=cafeteria');
    await page.waitForSelector('.cta a');
    await page.waitForSelector('#recent-notices .notice-list');
    const homeNotices = await page.textContent('#recent-notices');
    assert.ok(homeNotices.includes('홈페이지를 열었습니다'), '최근 공지 표시');
    assert.ok(homeNotices.indexOf('홈페이지를 열었습니다') < homeNotices.indexOf('웰컴 주간'), '고정 공지 먼저');
    assert.ok((await page.textContent('#site-header')).includes('연암대학교 총학생회'));
    await snap('1-home');

    // 팝업 배너: 표시 → '24시간 보지 않기' → 새로고침해도 안 보임
    await page.waitForSelector('#promo');
    assert.ok((await page.textContent('#promo')).includes('억전 소통사이트 개설'));
    await page.click('#promo [data-act="day"]:visible');
    await page.waitForSelector('#promo', { state: 'detached' });
    await page.reload();
    await page.waitForSelector('.cta a');
    assert.strictEqual(await page.$('#promo'), null, '24시간 보지 않기 후 숨김');

    // 2) 건의하기 → 작성 → 접수
    await page.click('.cta .primary');
    await page.waitForSelector('#f');
    assert.ok(await page.isChecked('#t-s'), '건의 미리 선택');
    // 내용 칸 안내 문구는 유형에 따라 바뀜(건의: 불편 사항 / 질문: 궁금한 점)
    const ph = () => page.getAttribute('#content', 'placeholder');
    assert.match(await ph(), /불편했는지/);
    await page.click('label[for="t-q"]');
    assert.match(await ph(), /궁금한지/);
    assert.doesNotMatch(await ph(), /불편/);
    await page.click('label[for="t-s"]');
    assert.match(await ph(), /불편했는지/);
    await page.click('#send'); // 분류 미선택 → 오류 + 분류 칸 흔들기
    await page.waitForSelector('#cats.shake');
    assert.match(await page.textContent('#err'), /분류를 선택/);
    await page.click('label[for="c1"]'); // 복지
    await page.selectOption('#division', '스마트원예계열');
    await page.fill('#content', '도서관 앞 우산 대여 수량이 부족해요. 비 오는 날마다 다 빌려가고 없습니다.');
    await page.fill('#contact', 'kakao_test');
    await snap('2-submit');
    await page.waitForTimeout(3100); // 3초 미만 제출은 자동 제출로 차단
    await page.click('#send');
    await page.waitForSelector('#done-view:not(.hidden)');
    const id = await page.textContent('#r-id');
    const code = await page.textContent('#r-code');
    assert.ok(await page.isVisible('.check-draw'), '체크 그리기 표시');
    assert.match(id, /^\d{6}-01$/);
    await snap('3-done');

    // 시트 기록 확인: 유입 경로 cafe, 이름·IP 열 없음
    const sheet = services._sheets['사이트 대장'];
    const headers = sheet.rows[0];
    const row = sheet.rows[1];
    assert.strictEqual(row[headers.indexOf('유입 경로')], 'cafeteria');
    assert.strictEqual(row[headers.indexOf('계열(선택)')], '스마트원예계열');
    assert.strictEqual(row[headers.indexOf('분류')], '복지');
    assert.ok(!headers.some((h) => /IP|이름|학번/.test(h)));
    assert.strictEqual(row[headers.indexOf('공개 동의')] || '', '', '공개 동의 미수집');
    assert.strictEqual(await page.locator('#done-view').evaluate((d) => /처리 현황/.test(d.textContent)), false);

    // 3) 연속 접수 1분 제한
    await page.goto(base + 'submit.html?type=질문');
    await page.click('label[for="c5"]');
    await page.fill('#content', '수강 정정 기간은 언제인가요?');
    await page.waitForTimeout(3100);
    await page.click('#send');
    await page.waitForSelector('#err .notice');
    assert.match(await page.textContent('#err'), /1분 간격/);

    // 4) 운영진 화면: 로그인 → 이관(추천 부서 표시) → 답변
    // 하단 '관리자 로그인' 링크 → 로그인 화면
    await page.goto(base + 'index.html');
    await page.click('.site-footer a.admin-link');
    await page.waitForURL(/admin\.html/);
    assert.strictEqual((await page.textContent('#login-view h1')).trim(), '관리자 로그인');
    await page.waitForSelector('#role option[value=""]:has-text("직책 선택")', { state: 'attached' });
    // 로그인 전에는 학생 글이 화면에 없음
    assert.strictEqual(await page.locator('.ib-row').count(), 0);
    // 직책 미선택 → 안내
    await page.fill('#pw', 'local-dev-password');
    await page.click('#login button[type="submit"]');
    assert.match(await page.textContent('#login-err'), /직책/);
    // 틀린 비밀번호 → 거부
    await page.selectOption('#role', '소통부장');
    await page.fill('#pw', 'wrong-password');
    await page.click('#login button[type="submit"]');
    await page.waitForSelector('#login-err .notice');
    assert.match(await page.textContent('#login-err'), /맞지 않습니다/);
    assert.ok(await page.isHidden('#main-view'));
    // 보기 버튼
    await page.click('#pw-toggle');
    assert.strictEqual(await page.getAttribute('#pw', 'type'), 'text');
    await page.fill('#pw', 'local-dev-password');
    await page.click('#login button[type="submit"]');
    await page.waitForSelector('.ib-row');
    // 브라우저에는 비밀번호가 남지 않고 토큰만 보관
    const stored = await page.evaluate(() => JSON.stringify(Object.assign({}, sessionStorage, localStorage)));
    assert.ok(!stored.includes('local-dev-password'), '브라우저 저장소에 비밀번호 없음');
    assert.match(await page.evaluate(() => sessionStorage.getItem('gh_admin_token') || ''), /^[0-9a-f]{64}$/);
    assert.ok((await page.textContent('#who')).includes('소통부장'));

    // 메일함 형식: 새 접수 점 표시, 검색, 폴더 서랍(휴대폰)
    assert.strictEqual(await page.locator('.ib-row.new .ib-dot').count(), 1, '새 접수 표시');
    await page.fill('#ib-q', '없는검색어');
    await page.waitForSelector('#alist .empty');
    await page.fill('#ib-q', '우산');
    await page.waitForSelector('.ib-row');
    await page.click('#ib-menu');
    await page.waitForSelector('#ib-side.open');
    assert.match(await page.textContent('[data-folder="new"] .n'), /^1$/);
    await page.click('[data-folder="new"]');
    assert.ok(!(await page.isVisible('#ib-backdrop')), '폴더 고르면 서랍 닫힘');
    assert.strictEqual((await page.textContent('#ib-menu-name')).trim(), '새 접수');

    // 한 건 열기 → 이관
    await page.click('.ib-row');
    await page.waitForSelector('#r-form');
    assert.ok(page.url().endsWith('#' + id), '상세 주소');
    assert.ok((await page.textContent('#ib-read-view .rec')).includes('복지부'), '분류별 추천 부서');
    await page.selectOption('#r-dept', '복지부');
    await page.click('#r-form button[type="submit"]');
    await page.waitForFunction(() => /상태: 이관/.test((document.querySelector('#toast-root') || {}).textContent || ''));
    assert.strictEqual(row[headers.indexOf('이관 부서')], '복지부');
    assert.ok(row[headers.indexOf('이관일')] instanceof Date, '이관일 자동 기록');
    // 뒤로 가기 = 목록
    await page.goBack();
    await page.waitForSelector('#ib-list-view:not(.hidden)');
    assert.ok(await page.isHidden('#ib-read-view'));

    // 복지부장으로 로그인 → 내 부서 폴더 → 처리 결과 답변
    await page.click('#logout'); // 상단 로그인 정보 옆
    assert.strictEqual(await page.evaluate(() => sessionStorage.getItem('gh_admin_token')), null, '로그아웃 시 토큰 삭제');
    assert.strictEqual(await page.inputValue('#role'), '소통부장', '마지막 직책 기억');
    await page.selectOption('#role', '복지부장');
    await page.fill('#pw', 'local-dev-password');
    await page.click('#login button[type="submit"]');
    await page.waitForSelector('.ib-row');
    assert.ok((await page.textContent('#who')).includes('복지부장'));
    await page.click('#ib-menu');
    assert.match(await page.textContent('[data-folder="dept:me"] .n'), /^1$/, '내 부서 미완료 숫자');
    await page.click('[data-folder="dept:me"]');
    assert.strictEqual(await page.locator('.ib-row').count(), 1, '내 부서 건만');
    await page.click('.ib-row');
    await page.waitForSelector('#r-form');
    assert.strictEqual(await page.locator('#r-sum, #r-form input[name="publish"]').count(), 0, '공개 요약·게시 칸 없음');
    await page.fill('#r-reply', '우산 20개를 추가 구매해 3월 11일부터 대여합니다.');
    await page.click('[data-st="답변 완료"]');
    assert.strictEqual(await page.inputValue('#r-form input[name="status"]'), '답변 완료');
    // 저장 안 하고 목록으로 → 확인 창(취소하면 그대로)
    page.once('dialog', (d) => d.dismiss());
    await page.click('[data-act="back"]');
    assert.ok(await page.isVisible('#r-form'), '저장 안 한 수정이 있으면 머무름');
    const adminOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(adminOverflow <= 0, 'admin.html 가로 넘침 ' + adminOverflow + 'px');
    await snap('4-admin');
    await page.click('#r-form button[type="submit"]');
    await page.waitForFunction(() => /상태: 답변 완료/.test((document.querySelector('#toast-root') || {}).textContent || ''));
    assert.ok((await page.textContent('#toast-root')).includes(id + ' 저장했어요'));
    assert.strictEqual(row[headers.indexOf('최종 수정자')], '복지부장');
    assert.ok(row[headers.indexOf('처리계획 회신일')] === '' || row[headers.indexOf('처리계획 회신일')] === undefined, '처리 중 미경유');

    // 4-2) 공지사항 탭: 새 글 등록(미리보기) → 홈페이지 표시 → 내리기
    assert.strictEqual(await page.textContent('#tab-inbox-n'), '', '새 접수 없으면 탭 숫자 숨김');
    await page.click('#tab-notice');
    await page.waitForSelector('#nt-list .nt-row');
    assert.ok(await page.isHidden('#ib-wrap'), '접수함 숨김');
    assert.strictEqual(await page.locator('#nt-list .nt-row').count(), 4, '시트 예시 글(미게시)까지 표시');
    assert.match(await page.textContent('#nt-filter [data-f="off"]'), /게시 안 함 1/);
    await page.click('#nt-filter [data-f="off"]');
    assert.strictEqual(await page.locator('#nt-list .nt-row').count(), 1);
    await page.click('#nt-filter [data-f=""]');
    await page.click('#nt-new');
    await page.waitForSelector('#nt-form');
    assert.strictEqual(await page.inputValue('#nt-author'), '복지부', '작성 부서 = 로그인 부서');
    await page.selectOption('#nt-kind', '복지');
    await page.fill('#nt-title', '시험 기간 간식 나눔');
    await page.fill('#nt-body', '12월 18일 12시, 학생회관 앞에서 간식을 나눠 드립니다.\n- 학생증 지참');
    await page.fill('#nt-link', 'http://example.com');
    assert.ok((await page.textContent('#nt-pv')).includes('시험 기간 간식 나눔'), '미리보기 반영');
    await page.check('#nt-form input[name="pin"]');
    // 저장 안 하고 접수함 탭 → 확인 창(취소하면 그대로)
    page.once('dialog', (d) => d.dismiss());
    await page.click('#tab-inbox');
    assert.ok(await page.isVisible('#nt-form'), '저장 안 한 공지 유지');
    await page.click('#nt-form button[type="submit"]');
    assert.match(await page.textContent('#nt-form .save-msg'), /https/, 'http 링크 거부');
    await page.fill('#nt-link', 'https://example.com/snack');
    await snap('4b-notice-edit');
    await page.click('#nt-form button[type="submit"]');
    await page.waitForFunction(() => /공지를 등록했어요/.test((document.querySelector('#toast-root') || {}).textContent || ''));
    await page.waitForSelector('#nt-list-view:not(.hidden)');
    assert.strictEqual(await page.locator('#nt-list .nt-row').count(), 5);
    const ntRow = page.locator('#nt-list .nt-row', { hasText: '시험 기간 간식 나눔' });
    assert.match(await ntRow.textContent(), /게시 중/);
    const nSheet = services._sheets['공지'];
    const nh = nSheet.rows[0];
    const nr = nSheet.rows[nSheet.rows.length - 1];
    assert.strictEqual(nr[nh.indexOf('최종 수정자')], '복지부장');
    assert.strictEqual(nr[nh.indexOf('작성 부서')], '복지부');
    await snap('4c-notice-list');

    // 홈페이지 공지 페이지 맨 위(고정)에 표시
    const pub = await ctx.newPage();
    await pub.goto(base + 'notices.html');
    await pub.waitForSelector('#nlist details');
    assert.strictEqual((await pub.locator('#nlist details').first().locator('.notice-title').textContent()).trim().replace(/새 글$/, ''), '시험 기간 간식 나눔');

    // 수정: 게시 끄기 → 홈페이지에서 내려감, 관리자 목록에는 남음
    await ntRow.click();
    await page.waitForSelector('#nt-form');
    assert.strictEqual(await page.inputValue('#nt-title'), '시험 기간 간식 나눔');
    await page.uncheck('#nt-form input[name="publish"]');
    assert.match(await page.textContent('#nt-pv-state'), /게시 안 함/);
    await page.click('#nt-form button[type="submit"]');
    await page.waitForFunction(() => /공지를 저장했어요/.test((document.querySelector('#toast-root') || {}).textContent || ''));
    await page.waitForSelector('#nt-list-view:not(.hidden)');
    assert.match(await page.locator('#nt-list .nt-row', { hasText: '시험 기간 간식 나눔' }).textContent(), /게시 안 함/);
    await pub.reload();
    await pub.waitForSelector('#nlist details');
    assert.ok(!(await pub.textContent('#nlist')).includes('시험 기간 간식 나눔'), '내린 공지 미표시');
    await pub.close();
    // 뒤로 가기·탭 전환
    await page.click('#tab-inbox');
    await page.waitForSelector('#ib-wrap:not(.hidden)');
    assert.ok(await page.isHidden('#nt-view'));

    // 5) 공개 보드 없음: 첫 화면에 처리 현황 목록·숫자 없음, 메뉴는 '내 접수 확인'
    await page.goto(base + 'index.html');
    await page.waitForSelector('#recent-notices .notice-list');
    assert.strictEqual(await page.locator('#recent, #hero-stats, .stats, .stat').count(), 0, '첫 화면 현황 숫자·목록 없음');
    const homeText = await page.textContent('body');
    assert.ok(!homeText.includes('처리 현황'), '첫 화면에 처리 현황 문구 없음');
    assert.ok(!homeText.includes('도서관 앞 우산'), '다른 학생 글 미노출');
    assert.strictEqual((await page.getAttribute('.nav a[href="board.html"]', 'aria-label')), '내 접수 확인');

    await page.goto(base + 'board.html');
    await page.waitForSelector('#lookup');
    assert.strictEqual(await page.locator('#list, #stats, #f-cat, #f-status').count(), 0, '공개 목록·통계·필터 없음');
    assert.ok(!(await page.textContent('main')).includes('도서관 앞 우산'), '목록 미노출');
    assert.ok((await page.textContent('#mine')).includes(id), '이 기기 접수 목록');
    // 조회 코드 없이 조회 불가(입력 필수)
    await page.fill('#l-id', id);
    await page.click('#lookup button[type="submit"]');
    assert.strictEqual(await page.locator('#lookup-result .item').count(), 0, '코드 없이 결과 없음');
    // 백엔드도 코드 없는 조회 거부
    const noCode = await page.evaluate((x) => GH.apiGet('lookup', { id: x }), id);
    assert.strictEqual(noCode.ok, false);
    const board = await page.evaluate(() => GH.apiGet('board'));
    assert.strictEqual(board.ok, false, 'board API 없음');
    await snap('5-lookup');

    // 6) 접수번호 + 조회 코드로 조회
    await page.fill('#l-id', id);
    await page.fill('#l-code', code);
    await page.click('#lookup button[type="submit"]');
    await page.waitForSelector('#lookup-result .item');
    const res = await page.textContent('#lookup-result');
    assert.ok(res.includes('답변 완료'));
    assert.ok(res.includes('3월 11일부터 대여'), '본인에게 답변 표시');
    assert.ok(res.includes('담당 복지부'));
    assert.ok(!res.includes('비 오는 날마다'), '원문 미표시');
    assert.ok(!res.includes('스마트원예계열'), '계열 미표시');
    assert.strictEqual(await page.locator('#lookup-result .steps li.on').count(), 4, '단계 표시 4단계');
    assert.strictEqual(await page.evaluate(() => location.search), '', '주소에 조회 코드 없음');
    await snap('6-lookup-result');

    // 8) 나머지 화면 오류 없이 열림 + 가로 스크롤 없음
    // 7) 공지 페이지: 고정 글 먼저, 해시로 해당 글 펼침, 위험 링크 없음
    await page.goto(base + 'notices.html#n3');
    await page.waitForSelector('#nlist details');
    assert.strictEqual(await page.locator('#nlist details').first().locator('.notice-title').textContent(), '총학생회 홈페이지를 열었습니다');
    assert.ok(await page.locator('#n3').evaluate((d) => d.open), '해시 글 펼침');
    await page.selectOption('#n-kind', '제휴');
    assert.strictEqual(await page.locator('#nlist details').count(), 1);
    await snap('7-notices');

    for (const p of ['about.html', 'qr.html', 'index.html', 'notices.html']) {
      await page.goto(base + p);
      await page.waitForLoadState('networkidle');
      if (p === 'qr.html') assert.ok(await page.locator('.poster svg').count() > 0, 'QR 생성');
      else {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(overflow <= 0, p + ' 가로 넘침 ' + overflow + 'px');
      }
      await snap('6-' + p.replace('.html', ''));
    }

    assert.deepStrictEqual(errors, [], '스크립트 오류 없음');
    console.log('E2E 통과: 접수 ' + id + ' → 관리자 처리 → 본인 조회(공개 보드 없음)');
  } catch (e) {
    console.error('E2E 실패:', e.message);
    if (shots) await snap('error');
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
