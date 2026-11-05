#!/usr/bin/env node
/*
 * 전 과정 점검(브라우저 자동 실행): 접수 → 관리자 처리 → 공개 → 조회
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
    await page.goto(base + '?src=cafe');
    await page.waitForSelector('.cta a');
    await snap('1-home');

    // 2) 건의하기 → 작성 → 접수
    await page.click('.cta .primary');
    await page.waitForSelector('#f');
    assert.ok(await page.isChecked('#t-s'), '건의 미리 선택');
    await page.click('label[for="c2"]');
    await page.fill('#content', '원예관 2층 정수기에서 물이 안 나와요. 일주일째입니다.');
    await page.fill('#contact', 'kakao_test');
    await snap('2-submit');
    await page.waitForTimeout(3100); // 3초 미만 제출은 자동 제출로 차단
    await page.click('#send');
    await page.waitForSelector('#done-view:not(.hidden)');
    const id = await page.textContent('#r-id');
    const code = await page.textContent('#r-code');
    assert.match(id, /^\d{6}-01$/);
    await snap('3-done');

    // 시트 기록 확인: 유입 경로 cafe, 이름·IP 열 없음
    const sheet = services._sheets['사이트 대장'];
    const headers = sheet.rows[0];
    const row = sheet.rows[1];
    assert.strictEqual(row[headers.indexOf('유입 경로')], 'cafe');
    assert.ok(!headers.some((h) => /IP|이름|학번/.test(h)));

    // 3) 연속 접수 1분 제한
    await page.goto(base + 'submit.html?type=질문');
    await page.click('label[for="c1"]');
    await page.fill('#content', '중간고사 일정은 언제 나오나요?');
    await page.waitForTimeout(3100);
    await page.click('#send');
    await page.waitForSelector('#err .notice');
    assert.match(await page.textContent('#err'), /1분 간격/);

    // 4) 운영진 화면: 로그인 → 배정·요약·회신·게시
    await page.goto(base + 'admin.html');
    await page.fill('#key', 'wrong');
    await page.click('#login button');
    await page.waitForSelector('#login-err .notice');
    await page.fill('#key', 'local-admin-key-0000000000');
    await page.click('#login button');
    await page.waitForSelector('details.adm');
    await page.click('details.adm summary');
    await page.selectOption('details.adm select[name="assignee"]', '정인서');
    await page.fill('details.adm input[name="forwardTo"]', '학생생활관');
    await page.fill('details.adm textarea[name="summary"]', '원예관 2층 정수기 고장 수리 요청');
    await page.fill('details.adm textarea[name="reply"]', '시설팀에 11.06 전달, 11.10 수리 예정입니다.');
    await page.selectOption('details.adm select[name="status"]', '회신 완료');
    await page.check('details.adm input[name="publish"]');
    await snap('4-admin');
    await page.click('details.adm button[type="submit"]');
    await page.waitForSelector('#flash .notice.ok');
    assert.ok((await page.textContent('#flash')).includes(id + ' 저장됨'));
    assert.strictEqual(row[headers.indexOf('담당')], '정인서');
    assert.strictEqual(row[headers.indexOf('최종 수정자')], '이현호');

    // 5) 공개 보드에 요약·회신 표시, 원문 미표시
    await page.goto(base + 'board.html');
    await page.waitForSelector('#list .item');
    const text = await page.textContent('#list');
    assert.ok(text.includes('원예관 2층 정수기 고장 수리 요청'));
    assert.ok(text.includes('11.10 수리 예정'));
    assert.ok(!text.includes('일주일째'), '원문 비공개');
    assert.ok((await page.textContent('#mine')).includes(id), '이 기기 접수 목록');
    await snap('5-board');

    // 6) 접수번호 + 조회 코드로 조회
    await page.fill('#l-id', id);
    await page.fill('#l-code', code);
    await page.click('#lookup button[type="submit"]');
    await page.waitForSelector('#lookup-result .item');
    assert.ok((await page.textContent('#lookup-result')).includes('회신 완료'));

    // 7) 나머지 화면 오류 없이 열림 + 가로 스크롤 없음
    for (const p of ['pledges.html', 'about.html', 'qr.html', 'index.html']) {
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
    console.log('E2E 통과: 접수 ' + id + ' → 관리자 처리 → 공개 → 조회');
  } catch (e) {
    console.error('E2E 실패:', e.message);
    if (shots) await snap('error');
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
