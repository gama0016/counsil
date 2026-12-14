/* 공지(구글 시트 '공지' 탭 → notices API). 홈 최근 공지 + 공지 페이지 */
(function () {
  var esc = GH.esc;

  // 본문: 글자 그대로 표시(HTML 불가), 줄바꿈 유지
  function itemHtml(n, open) {
    return '<details class="notice-item" id="' + esc(n.id) + '"' + (open ? ' open' : '') + '>' +
      '<summary>' +
        '<span class="notice-top">' +
          (n.pin ? '<span class="badge pin">고정</span>' : '') +
          '<span class="badge kind-' + esc(n.kind) + '">' + esc(n.kind) + '</span>' +
          '<span class="notice-date">' + GH.fmtDate(n.date) + '</span>' +
        '</span>' +
        '<span class="notice-title">' + esc(n.title) + newDot(n) + '</span>' +
      '</summary>' +
      '<div class="notice-body">' + esc(n.body) +
        (n.link ? '<p><a class="btn small ghost" href="' + esc(n.link) + '" target="_blank" rel="noopener noreferrer">관련 링크 열기</a></p>' : '') +
      '</div>' +
    '</details>';
  }

  function newDot(n) {
    return GH.isNew(n.date) ? '<span class="new-dot" aria-hidden="true"></span><span class="sr-only">새 글</span>' : '';
  }

  function load(limit) {
    if (!GH.apiReady()) return Promise.resolve(null);
    return GH.apiGet('notices', limit ? { limit: limit } : {}).catch(function () { return { ok: false }; });
  }

  // 홈: 최근 n개(제목만, 누르면 공지 페이지 해당 글로 이동)
  function renderRecent(el, n) {
    if (!GH.apiReady()) { el.innerHTML = GH.notReadyHtml(); return; }
    el.innerHTML = GH.skeleton('list', n);
    load(n).then(function (res) {
      if (!res || !res.ok) { el.innerHTML = '<div class="notice error">공지를 불러오지 못했습니다.</div>'; return; }
      el.innerHTML = res.items.length
        ? '<ul class="notice-list card">' + res.items.map(function (x) {
            return '<li><a href="notices.html#' + esc(x.id) + '">' +
              (x.pin ? '<span class="badge pin">고정</span>' : '') +
              '<span class="badge kind-' + esc(x.kind) + '">' + esc(x.kind) + '</span>' +
              '<span class="t">' + esc(x.title) + '</span>' + newDot(x) +
              '<span class="d">' + GH.fmtDate(x.date) + '</span></a></li>';
          }).join('') + '</ul>'
        : '<div class="card empty">등록된 공지가 없습니다.</div>';
    });
  }

  function initPage() {
    var listEl = document.getElementById('nlist');
    var filterEl = document.getElementById('n-kind');
    var data = [];
    function render() {
      var k = filterEl.value;
      var hash = decodeURIComponent(location.hash.slice(1));
      var items = data.filter(function (x) { return !k || x.kind === k; });
      listEl.innerHTML = items.length
        ? items.map(function (x) { return itemHtml(x, x.id === hash); }).join('')
        : '<div class="card empty">해당 공지가 없습니다.</div>';
      if (hash) {
        var t = document.getElementById(hash);
        if (t) t.scrollIntoView({ block: 'start' });
      }
    }
    filterEl.addEventListener('change', render);
    if (!GH.apiReady()) { listEl.innerHTML = GH.notReadyHtml(); return; }
    listEl.innerHTML = GH.skeleton('notice', 4);
    load().then(function (res) {
      if (!res || !res.ok) { listEl.innerHTML = '<div class="notice error">공지를 불러오지 못했습니다. 새로고침해 주세요.</div>'; return; }
      data = res.items;
      render();
    });
  }

  // itemHtml: 관리자 화면 미리보기에서도 같은 모양으로 사용
  window.GHNotices = { renderRecent: renderRecent, initPage: initPage, itemHtml: itemHtml };
})();
