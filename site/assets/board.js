/* 내 접수 확인: 접수번호 + 조회 코드로 본인 건만 조회(공개 목록·통계 없음) */
(function () {
  var esc = GH.esc;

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
    var reply = it.reply
      ? '<div class="item-reply"><b>총학생회 답변' + (it.repliedAt ? ' · ' + GH.fmtDate(it.repliedAt) : '') + '</b>' + esc(it.reply) + '</div>'
      : '<p class="hint">아직 답변 전입니다. 답변이 등록되면 이곳에 표시됩니다.</p>';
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
      stepsHtml(it.status) + reply +
      '<div class="item-meta">' + meta + '</div>' +
    '</article>';
  }

  function initBoard() {
    var resultEl = document.getElementById('lookup-result');
    var form = document.getElementById('lookup');
    var idIn = document.getElementById('l-id');
    var codeIn = document.getElementById('l-code');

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
      if (!id || !code) return;
      if (!GH.apiReady()) { resultEl.innerHTML = GH.notReadyHtml(); return; }
      var btn = form.querySelector('button[type="submit"]');
      GH.btnLoading(btn, true, '조회 중…');
      resultEl.innerHTML = GH.skeleton('item', 1);
      // 조회 코드는 주소·서버 기록에 남지 않도록 POST로만 전송
      GH.apiPost('lookup', { id: id, code: code }).catch(function () { return { ok: false, error: '네트워크 오류' }; }).then(function (res) {
        GH.btnLoading(btn, false);
        resultEl.innerHTML = res.ok
          ? itemHtml(res.item)
          : '<div class="notice error">' + esc(res.error || '조회 실패') + '</div>';
        if (!res.ok) GH.shake(resultEl.firstChild);
        resultEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }

    form.addEventListener('submit', function (e) { e.preventDefault(); lookup(); });
    renderMine();

    var q = new URLSearchParams(location.search);
    if (q.get('id')) {
      idIn.value = q.get('id'); codeIn.value = q.get('code') || '';
      // 주소창에 조회 코드가 남지 않도록 정리
      history.replaceState(null, '', location.pathname);
      if (codeIn.value) lookup(); else codeIn.focus();
    }
  }

  window.GHBoard = { initBoard: initBoard, itemHtml: itemHtml };
})();
