/* 공통 기능: API 호출, 유입 경로 유지, 머리말·꼬리말, 날짜 표시 */
(function () {
  var S = window.SITE || {};

  // ── 유입 경로(?src=) 유지: 첫 방문 페이지의 값을 탭이 닫힐 때까지 보관 ──
  function readSrc() {
    var q = new URLSearchParams(location.search).get('src');
    var clean = (q || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20);
    try {
      if (clean) sessionStorage.setItem('gh_src', clean);
      return clean || sessionStorage.getItem('gh_src') || 'direct';
    } catch (e) {
      return clean || 'direct';
    }
  }
  var SRC = readSrc();

  // ── API ──
  function apiReady() { return !!S.API_URL; }

  function apiGet(action, params) {
    var u = new URL(S.API_URL, location.href);
    u.searchParams.set('action', action);
    Object.keys(params || {}).forEach(function (k) { u.searchParams.set(k, params[k]); });
    return fetch(u.toString(), { method: 'GET' }).then(parse);
  }

  // Content-Type을 text/plain으로 두어 CORS 사전 요청 없이 Apps Script 호출
  function apiPost(action, body) {
    var payload = Object.assign({ action: action }, body || {});
    return fetch(S.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    }).then(parse);
  }

  function parse(res) {
    return res.text().then(function (t) {
      try { return JSON.parse(t); } catch (e) { return { ok: false, error: '서버 응답 오류' }; }
    });
  }

  // ── 날짜 ──
  var DAY = 86400000;
  function d(iso) { return iso ? new Date(iso) : null; }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDate(iso) {
    var x = d(iso); if (!x) return '';
    return x.getFullYear() % 100 + '.' + pad(x.getMonth() + 1) + '.' + pad(x.getDate());
  }
  function fmtDateTime(iso) {
    var x = d(iso); if (!x) return '';
    return fmtDate(iso) + ' ' + pad(x.getHours()) + ':' + pad(x.getMinutes());
  }
  var DONE = ['답변 완료', '반영 불가'];
  function isDone(status) { return DONE.indexOf(status) >= 0; }

  // 남은 기한 표시. 건의: D-n(날짜 기준) / 질문: n시간
  function dueLabel(item, nowIso) {
    if (isDone(item.status)) return { text: item.status, tone: 'done' };
    var due = d(item.dueAt); if (!due) return { text: '', tone: '' };
    var now = nowIso ? new Date(nowIso) : new Date();
    var ms = due - now;
    if (item.type === '질문') {
      if (ms < 0) return { text: '답변 지연', tone: 'over' };
      var h = Math.ceil(ms / 3600000);
      return { text: h + '시간 내 답변', tone: h <= 12 ? 'soon' : 'ok' };
    }
    var a = new Date(due.getFullYear(), due.getMonth(), due.getDate());
    var b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var days = Math.round((a - b) / DAY);
    if (ms < 0) return { text: '답변 지연', tone: 'over' };
    if (days === 0) return { text: 'D-day', tone: 'soon' };
    return { text: 'D-' + days, tone: days <= 1 ? 'soon' : 'ok' };
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ── 내 접수 목록(이 기기 브라우저에만 저장) ──
  function myList() {
    try { return JSON.parse(localStorage.getItem('gh_mine') || '[]'); } catch (e) { return []; }
  }
  function addMine(entry) {
    try {
      var list = myList().filter(function (x) { return x.id !== entry.id; });
      list.unshift(entry);
      localStorage.setItem('gh_mine', JSON.stringify(list.slice(0, 20)));
    } catch (e) { /* 저장 불가 환경: 무시 */ }
  }
  function removeMine(id) {
    try {
      localStorage.setItem('gh_mine', JSON.stringify(myList().filter(function (x) { return x.id !== id; })));
    } catch (e) { /* 무시 */ }
  }

  // ── 머리말·꼬리말 ──
  var NAV = [
    { href: 'index.html', label: '홈' },
    { href: 'notices.html', label: '공지' },
    { href: 'submit.html', label: '건의·질문' },
    { href: 'board.html', label: '처리 현황' },
    { href: 'about.html', label: '총학생회 소개' }
  ];

  function orgLabel() { return S.ORG_NAME + (S.TERM_NAME ? ' · ' + S.TERM_NAME : ''); }

  function renderChrome() {
    var page = (location.pathname.split('/').pop() || 'index.html');
    var h = document.getElementById('site-header');
    if (h) {
      h.className = 'site-header';
      h.innerHTML =
        '<div class="wrap header-row">' +
          '<a class="brand" href="index.html" aria-label="홈으로">' +
            '<img src="assets/mark.svg" alt="" width="32" height="32">' +
            '<span><b>' + esc(S.ORG_NAME) + '</b><small>' + esc(S.TERM_NAME || '학생 소통 홈페이지') + '</small></span>' +
          '</a>' +
        '</div>' +
        '<nav class="wrap nav" aria-label="주 메뉴">' +
          NAV.map(function (n) {
            var on = n.href === page || (page === '' && n.href === 'index.html');
            return '<a href="' + n.href + '"' + (on ? ' aria-current="page"' : '') + '>' + n.label + '</a>';
          }).join('') +
        '</nav>';
    }
    var f = document.getElementById('site-footer');
    if (f) {
      f.className = 'site-footer';
      f.innerHTML =
        '<div class="wrap">' +
          '<p class="slogan">' + esc(orgLabel()) + '</p>' +
          (S.SLOGAN ? '<p>' + esc(S.SLOGAN) + '</p>' : '') +
          '<p class="muted">이름·학번·IP를 수집하지 않습니다. 질문은 48시간 안에, 건의는 12일 안에 답변합니다.</p>' +
          '<p class="links">' +
            '<a href="about.html#process">처리 절차</a>' +
            '<a href="about.html#rules">이용 규칙</a>' +
            '<a href="about.html#privacy">개인정보 안내</a>' +
            (S.INSTAGRAM ? '<a href="https://instagram.com/' + encodeURIComponent(S.INSTAGRAM) + '" rel="noopener">인스타그램</a>' : '') +
            (S.EMAIL ? '<a href="mailto:' + esc(S.EMAIL) + '">' + esc(S.EMAIL) + '</a>' : '') +
            '<a href="admin.html" class="muted">운영진</a>' +
          '</p>' +
        '</div>';
    }
  }

  function notReadyHtml() {
    return '<div class="notice warn">시스템 연결 준비 중입니다. 잠시 후 다시 접속해 주세요.</div>';
  }

  window.GH = {
    SRC: SRC, apiReady: apiReady, apiGet: apiGet, apiPost: apiPost,
    fmtDate: fmtDate, fmtDateTime: fmtDateTime, dueLabel: dueLabel, esc: esc,
    myList: myList, addMine: addMine, removeMine: removeMine,
    notReadyHtml: notReadyHtml, orgLabel: orgLabel, isDone: isDone, DONE: DONE,
    STEPS: ['접수', '이관', '처리 중', '답변 완료']
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderChrome);
  else renderChrome();
})();
