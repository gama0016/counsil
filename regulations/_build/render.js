// usage: node render.js <merged.html> <out.pdf> [pages.json]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const [src, out, pagesJson] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + path.resolve(src), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  if (pagesJson) {
    const map = JSON.parse(fs.readFileSync(pagesJson, 'utf8'));
    await page.evaluate((m) => {
      document.querySelectorAll('.pg[data-for]').forEach((el) => {
        const v = m[el.dataset.for];
        el.textContent = v ? String(v) : '';
      });
    }, map);
  } else {
    // 1차: 자리 폭을 맞추기 위해 임시 숫자
    await page.evaluate(() => document.querySelectorAll('.pg[data-for]').forEach((el) => (el.textContent = '000')));
  }
  await page.pdf({
    path: out,
    format: 'A4',
    printBackground: true,
    outline: true,
    tagged: true,
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate:
      '<div style="width:100%;font-size:8px;color:#666;text-align:center;font-family:NanumGothic,sans-serif;">- <span class="pageNumber"></span> -</div>',
    margin: { top: '16mm', bottom: '18mm', left: '16mm', right: '16mm' },
  });
  await browser.close();
})();
