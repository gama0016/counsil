/* 장소별 QR 포스터 생성(A4·A5 인쇄) */
(function () {
  var S = window.SITE;
  var esc = GH.esc;
  var locs = S.LOCATIONS || [];

  function urlFor(src) {
    var base = S.BASE_URL.replace(/\/?$/, '/');
    return base + '?src=' + encodeURIComponent(src);
  }

  function qrSvg(text) {
    var qr = qrcode(0, 'M'); // 오류 정정 M: 일부 오염·구김에도 인식
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 8, margin: 4, scalable: true });
  }

  var locEl = document.getElementById('locs');
  locEl.innerHTML = locs.map(function (l, i) {
    return '<input type="checkbox" id="loc' + i + '" value="' + esc(l.src) + '" checked><label for="loc' + i + '">' + esc(l.name) + '</label>';
  }).join('');

  function selected() {
    return locs.filter(function (l, i) { return document.getElementById('loc' + i).checked; });
  }
  function size() { return document.querySelector('input[name="size"]:checked').value; }

  function render() {
    var sz = size();
    document.getElementById('page-size').textContent = '@page { size: ' + sz.toUpperCase() + '; margin: 0; }';
    var label = S.PHASE === 'campaign' ? S.CANDIDATE_NAME : S.TEAM_NAME;
    document.getElementById('posters').innerHTML = selected().map(function (l) {
      var url = urlFor(l.src);
      return '<section class="poster ' + sz + '">' +
        '<div class="top">' +
          '<div class="team"><img src="assets/mark.svg" alt="">' + esc(label) + '</div>' +
          '<h1>익명 소리함</h1>' +
          '<p class="lead">이름·학번 없이, 건의·질문 남기기</p>' +
        '</div>' +
        '<div class="mid">' +
          '<div class="qr">' + qrSvg(url) + '</div>' +
          '<div class="scan">휴대폰 카메라로 스캔</div>' +
          '<div class="url">' + esc(S.BASE_URL.replace(/^https?:\/\//, '').replace(/\/$/, '')) + '</div>' +
        '</div>' +
        '<div class="promises">' +
          '<div><b>24시간</b><span>질문 답변</span></div>' +
          '<div><b>7일</b><span>건의 회신</span></div>' +
          '<div><b>공개</b><span>처리 현황</span></div>' +
        '</div>' +
        '<div class="place"><span>' + esc(S.SLOGAN) + '</span><span>' + esc(l.name) + '</span></div>' +
      '</section>';
    }).join('');
  }

  document.getElementById('dl').onclick = function () {
    selected().forEach(function (l) {
      var blob = new Blob([qrSvg(urlFor(l.src))], { type: 'image/svg+xml' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'QR_' + l.name.replace(/[^\w가-힣]/g, '') + '_' + l.src + '.svg';
      document.body.appendChild(a); a.click(); a.remove();
    });
  };

  document.addEventListener('change', function (e) {
    if (e.target.closest('#locs') || e.target.name === 'size') render();
  });
  render();
})();
