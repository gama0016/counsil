/* 처리 현황 보드·접수번호 조회 */
(function () {
  var esc = GH.esc;
  var S = window.SITE || {};

  // 반영 불가 = 마지막 단계(답변)까지 진행, 이름만 '반영 불가'로 표시
  function stepsHtml(status) {
    var steps = GH.STEPS.slice();
    if (status === '반영 불가') steps[steps.length - 1] = '반영 불가';
    var idx = steps.indexOf(status);
    return '<ol class="steps" aria-label="처리 단계: ' + esc(status) + '">' +
      steps.map(function (s, i) { return '<li style="--i:' + i + '"' + (i <= idx ? ' class="on"' : '') + '>' + s + '</li>'; }).join('') +
      '</ol>';
  }

  function itemHtml(it, now) {
    var due = GH.dueLabel(it, now);
    var summary = it.summary
      ? '<p class="item-summary">' + esc(it.summary) + '</p>'
      : '<p class="item-summary muted">비공개 건(본인 조회)</p>';
    var reply = it.reply
      ? '<div class="item-reply"><b>총학생회 답변' + (it.repliedAt ? ' · ' + GH.fmtDate(it.repliedAt) : '') + '</b>' + esc(it.reply) + '</div>'
      : '';
    var meta = '접수 ' + GH.fmtDate(it.createdAt) +
      (it.dept ? ' · 담당 ' + esc(it.dept) : '') +
      (it.transferredAt ? ' · 이관 ' + GH.fmtDate(it.transferredAt) : '') +
      (!GH.isDone(it.status) && it.dueAt ? ' · 답변 기한 ' + (it.type === '질문' ? GH.fmtDateTime(it.dueAt) : GH.fmtDate(it.dueAt)) : '');
    return '<article class="item">' +
      '<div class="item-top">' +
        '<span class="item-id">' + esc(it.id) + '</span>' +
        '<span class="badge type-' + esc(it.type) + '">' + esc(it.type) + '</span>' +
        '<span class="badge">' + esc(it.category) + '</span>' +
        (due.text ? '<span class="badge ' + due.tone + '">' + esc(due.text) + '</span>' : '') +
      '</div>' +
      summary + stepsHtml(it.status) + reply +
      '<div class="item-meta">' + meta + '</div>' +
    '</article>';
  }

  // 한 페이지에서 여러 곳이 같은 현황을 쓰므로 요청 1회로 공유
  var boardReq = null;
  function loadBoard() {
    if (!GH.apiReady()) return Promise.resolve(null);
    if (!boardReq) boardReq = GH.apiGet('board').catch(function () { return { ok: false, error: '네트워크 오류' }; });
    return boardReq;
  }

  // 숫자 카드: 값 + 막대(기한 내 답변 비율)
  function rateHtml(s) {
    var rate = s.replied ? Math.round(s.onTime / s.replied * 100) : null;
    return '<div class="stat stat-rate"><b' + (rate === null ? '>–' : ' data-count="' + rate + '" data-suffix="%">' + rate + '%') + '</b>' +
      '<span>기한 내 답변</span>' +
      '<i class="stat-bar" aria-hidden="true"><i style="--p:' + (rate || 0) + '%"></i></i></div>';
  }

  // 홈 첫 화면 오른쪽(넓은 화면) 처리 현황 카드
  // 접수가 적을 때(통계가 의미 없을 때) 숫자 대신 보여 줄 약속
  function promiseHtml() {
    return '<ul class="hc-promise">' +
      '<li><b>48시간</b><span>질문 답변</span></li>' +
      '<li><b>12일</b><span>건의 답변</span></li>' +
      '<li><b>익명</b><span>이름·학번 없이</span></li>' +
    '</ul>';
  }

  function renderHeroStats(el) {
    if (!el) return;
    if (!GH.apiReady()) {
      el.innerHTML = '<div class="hc-ready">접수가 시작되면 이곳에 처리 현황이 표시됩니다.</div>';
      return;
    }
    el.innerHTML = '<div class="hc-stats">' + new Array(4).join('<div class="stat"><i class="skel w60"></i><i class="skel w90"></i></div>') + '</div>';
    loadBoard().then(function (res) {
      if (!res || !res.ok) { el.innerHTML = '<div class="hc-ready">현황을 불러오지 못했습니다.</div>'; return; }
      var s = res.stats;
      if (s.total < (S.STATS_MIN || 5)) {
        var t = document.getElementById('hc-title');
        if (t) t.textContent = '답변 약속';
        el.innerHTML = promiseHtml();
        return;
      }
      el.innerHTML = '<div class="hc-stats">' +
        '<div class="stat"><b data-count="' + s.total + '">' + s.total + '</b><span>전체 접수</span></div>' +
        '<div class="stat"><b data-count="' + s.replied + '">' + s.replied + '</b><span>답변 완료</span></div>' +
        '<div class="stat"><b data-count="' + s.open + '">' + s.open + '</b><span>처리 중</span></div>' +
        '</div>' + rateHtml(s);
      GH.countUp(el);
    });
  }

  function renderRecent(el, n) {
    if (!GH.apiReady()) { el.innerHTML = GH.notReadyHtml(); return; }
    el.innerHTML = GH.skeleton('item', 2);
    loadBoard().then(function (res) {
      if (!res || !res.ok) { el.innerHTML = '<div class="notice error">현황을 불러오지 못했습니다.</div>'; return; }
      var s = res.stats;
      var statsHtml = s.total < (S.STATS_MIN || 5) ? '' : '<div class="stats">' +
        '<div class="stat"><b data-count="' + s.total + '">' + s.total + '</b><span>전체 접수</span></div>' +
        '<div class="stat"><b data-count="' + s.replied + '">' + s.replied + '</b><span>답변 완료</span></div>' +
        '<div class="stat"><b data-count="' + s.open + '">' + s.open + '</b><span>처리 중</span></div>' +
      '</div>';
      var list = res.items.slice(0, n);
      el.innerHTML = statsHtml + (list.length
        ? list.map(function (it) { return itemHtml(it, res.now); }).join('')
        : '<div class="card empty">아직 공개된 건이 없습니다.<br>첫 번째 목소리를 남겨 주세요.</div>');
      GH.countUp(el);
    });
  }

  function initBoard() {
    var listEl = document.getElementById('list');
    var statsEl = document.getElementById('stats');
    var resultEl = document.getElementById('lookup-result');
    var form = document.getElementById('lookup');
    var idIn = document.getElementById('l-id');
    var codeIn = document.getElementById('l-code');
    var fCat = document.getElementById('f-cat');
    var fStatus = document.getElementById('f-status');
    var data = null;
    fCat.innerHTML = '<option value="">전체 분류</option>' + (window.SITE.CATEGORIES || []).map(function (c) {
      return '<option>' + esc(c.name) + '</option>';
    }).join('');

    function renderList() {
      if (!data) return;
      var items = data.items.filter(function (it) {
        return (!fCat.value || it.category === fCat.value) &&
               (!fStatus.value || (fStatus.value === 'open' ? !GH.isDone(it.status) : fStatus.value === 'done' ? GH.isDone(it.status) : it.status === fStatus.value));
      });
      listEl.innerHTML = items.length
        ? items.map(function (it) { return itemHtml(it, data.now); }).join('')
        : '<div class="card empty">조건에 맞는 공개 건이 없습니다.</div>';
    }

    function renderMine() {
      var el = document.getElementById('mine');
      var mine = GH.myList();
      if (!mine.length) { el.innerHTML = ''; return; }
      el.innerHTML = '<span class="small muted">이 기기에서 접수한 건:</span>' + mine.map(function (m) {
        return '<button type="button" data-id="' + esc(m.id) + '" data-code="' + esc(m.code) + '">' + esc(m.id) + '</button>';
      }).join('');
      Array.prototype.forEach.call(el.querySelectorAll('button'), function (b) {
        b.addEventListener('click', function () {
          idIn.value = b.dataset.id; codeIn.value = b.dataset.code; lookup();
        });
      });
    }

    function lookup() {
      var id = idIn.value.trim();
      var code = codeIn.value.trim().toUpperCase();
      if (!id) return;
      var btn = form.querySelector('button[type="submit"]');
      GH.btnLoading(btn, true, '조회 중…');
      resultEl.innerHTML = GH.skeleton('item', 1);
      var req = code ? GH.apiPost('lookup', { id: id, code: code }) : GH.apiGet('lookup', { id: id });
      req.catch(function () { return { ok: false, error: '네트워크 오류' }; }).then(function (res) {
        GH.btnLoading(btn, false);
        resultEl.innerHTML = res.ok
          ? itemHtml(res.item)
          : '<div class="notice error">' + esc(res.error || '조회 실패') + '</div>';
        if (!res.ok) GH.shake(resultEl.firstChild);
        resultEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }

    form.addEventListener('submit', function (e) { e.preventDefault(); lookup(); });
    fCat.addEventListener('change', renderList);
    fStatus.addEventListener('change', renderList);
    renderMine();

    if (!GH.apiReady()) { listEl.innerHTML = GH.notReadyHtml(); return; }
    listEl.innerHTML = GH.skeleton('item', 3);

    var q = new URLSearchParams(location.search);
    if (q.get('id')) {
      idIn.value = q.get('id'); codeIn.value = q.get('code') || '';
      // 주소창에 조회 코드가 남지 않도록 정리
      history.replaceState(null, '', location.pathname);
      lookup();
    }

    loadBoard().then(function (res) {
      if (!res || !res.ok) { listEl.innerHTML = '<div class="notice error">현황을 불러오지 못했습니다. 새로고침해 주세요.</div>'; return; }
      data = res;
      var s = res.stats;
      statsEl.innerHTML =
        '<div class="stat"><b data-count="' + s.total + '">' + s.total + '</b><span>전체 접수</span></div>' +
        '<div class="stat"><b data-count="' + s.replied + '">' + s.replied + '</b><span>답변 완료</span></div>' +
        rateHtml(s);
      GH.countUp(statsEl);
      renderList();
    });
  }

  window.GHBoard = { renderRecent: renderRecent, renderHeroStats: renderHeroStats, initBoard: initBoard, itemHtml: itemHtml };
})();
