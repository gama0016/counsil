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
    { href: 'about.html', label: '<span class="nav-long">총학생회 </span>소개', title: '총학생회 소개' }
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
            '<img src="assets/logo-128.png" alt="" width="40" height="40">' +
            '<span><b>' + esc(S.ORG_NAME) + '</b><small>' + esc(S.TERM_NAME ? S.TERM_NAME + ' · 학생 소통 홈페이지' : '학생 소통 홈페이지') + '</small></span>' +
          '</a>' +
          '<nav class="nav" aria-label="주 메뉴">' +
            NAV.map(function (n) {
              var on = n.href === page || (page === '' && n.href === 'index.html');
              // label은 코드에 고정된 값(사용자 입력 아님). 좁은 화면에서는 .nav-long을 숨겨 짧게 표시
              return '<a href="' + n.href + '"' + (on ? ' aria-current="page"' : '') +
                (n.title ? ' aria-label="' + n.title + '"' : '') + '>' + n.label + '</a>';
            }).join('') +
          '</nav>' +
        '</div>' +
        // 진행 표시: 긴 페이지(body[data-progress])에서 3색 띠가 읽은 만큼 채워짐
        (document.body.hasAttribute('data-progress') ? '<span class="read-mask" aria-hidden="true"></span>' : '');
      watchScroll(h);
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
            '<a href="admin.html" class="admin-link">' +
              '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
              '관리자 로그인</a>' +
          '</p>' +
        '</div>';
    }
  }

  // 고정 헤더: 스크롤 시 그림자 강조 + 숨는 헤더(내리면 숨고 올리면 나타남) + 진행 표시
  function watchScroll(h) {
    var mask = h.querySelector('.read-mask');
    var ticking = false;
    var lastY = Math.max(window.scrollY || 0, 0);
    function update() {
      ticking = false;
      var y = Math.max(window.scrollY || document.documentElement.scrollTop || 0, 0);
      var dy = y - lastY;
      h.classList.toggle('scrolled', y > 8);
      // 머리말 높이 + 여유를 지난 뒤에만 숨김. 내릴 때 6px, 올릴 때 24px 이상 움직여야 반응
      // (PC 머리말이 얇아질 때 브라우저가 스크롤을 12px 정도 보정하는 것을 '올림'으로 오인하지 않도록).
      // 머리말 안에 키보드 포커스가 있으면 숨기지 않음.
      if (y < h.offsetHeight + 40 || h.contains(document.activeElement)) { h.classList.remove('hide'); lastY = y; }
      else if (dy > 6) { h.classList.add('hide'); lastY = y; }
      else if (dy < -24) { h.classList.remove('hide'); lastY = y; }
      else if (dy > 0 === h.classList.contains('hide')) lastY = y; // 같은 방향 계속 이동 시 기준점 갱신
      if (mask) {
        var max = document.documentElement.scrollHeight - window.innerHeight;
        var p = max > 0 ? Math.min(y / max, 1) : 1;
        mask.style.transform = 'scaleX(' + (1 - p) + ')';
      }
    }
    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    window.addEventListener('resize', update);
    h.addEventListener('focusin', function () { h.classList.remove('hide'); });
    update();
  }

  // 스크롤 등장(넓은 화면·움직임 허용 시만): 화면에 들어올 때 살짝 떠오름
  function reveal(root) {
    if (!window.IntersectionObserver || !window.matchMedia ||
        !window.matchMedia('(min-width: 960px) and (prefers-reduced-motion: no-preference)').matches) return;
    var els = (root || document).querySelectorAll('[data-reveal]:not(.reveal)');
    if (!els.length) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    Array.prototype.forEach.call(els, function (el, i) {
      el.classList.add('reveal');
      el.style.setProperty('--d', (i % 4) * 70 + 'ms');
      io.observe(el);
    });
  }

  function notReadyHtml() {
    return '<div class="notice warn">시스템 연결 준비 중입니다. 잠시 후 다시 접속해 주세요.</div>';
  }

  // ── 움직임(애니메이션) 도우미 ──
  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // 스켈레톤(불러오는 동안 자리 표시 + 시머). kind: 'item'(처리 현황 카드) | 'list'(공지 목록) | 'notice'(공지 카드)
  function skeleton(kind, n) {
    var one = {
      item: '<div class="skel-card"><div class="skel-row"><i class="skel w30"></i><i class="skel pill"></i><i class="skel pill"></i></div>' +
            '<i class="skel w90"></i><i class="skel w60"></i><i class="skel bar"></i></div>',
      notice: '<div class="skel-card"><div class="skel-row"><i class="skel pill"></i><i class="skel w20 end"></i></div><i class="skel w70"></i></div>',
      list: '<div class="skel-line"><i class="skel pill"></i><i class="skel w60"></i><i class="skel w15 end"></i></div>'
    }[kind];
    var body = new Array((n || 3) + 1).join(one);
    if (kind === 'list') body = '<div class="skel-list card">' + body + '</div>';
    return '<div class="skeleton" aria-busy="true"><span class="sr-only">불러오는 중</span>' + body + '</div>';
  }

  // 숫자 롤링: [data-count] 요소를 0부터 목표값까지(접미사 유지, 예: 83%)
  function countUp(root) {
    var els = (root || document).querySelectorAll('[data-count]');
    Array.prototype.forEach.call(els, function (el) {
      var target = Number(el.getAttribute('data-count'));
      var suffix = el.getAttribute('data-suffix') || '';
      if (!isFinite(target) || reducedMotion() || target === 0) { el.textContent = target + suffix; return; }
      var start = null, dur = 700;
      function step(t) {
        if (start === null) start = t;
        var k = Math.min((t - start) / dur, 1);
        var eased = 1 - Math.pow(1 - k, 3);
        el.textContent = Math.round(target * eased) + suffix;
        if (k < 1) requestAnimationFrame(step);
      }
      el.textContent = '0' + suffix;
      requestAnimationFrame(step);
    });
  }

  // 흔들기: 입력 오류 위치를 짧게 좌우로
  function shake(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth; // 다시 재생되도록 강제 리플로
    el.classList.add('shake');
  }

  // 버튼 로딩: 회전 표시 + 문구 변경, 중복 클릭 방지
  function btnLoading(btn, on, label) {
    if (!btn) return;
    if (on) {
      if (!btn.dataset.label) btn.dataset.label = btn.textContent;
      btn.disabled = true;
      btn.classList.add('loading');
      btn.setAttribute('aria-busy', 'true');
      if (label) btn.textContent = label;
    } else {
      btn.disabled = false;
      btn.classList.remove('loading');
      btn.removeAttribute('aria-busy');
      if (btn.dataset.label) { btn.textContent = btn.dataset.label; delete btn.dataset.label; }
    }
  }

  // 토스트: 화면 아래에 잠깐 표시. tone: 'ok' | 'error'
  function toast(msg, tone, ms) {
    var root = document.getElementById('toast-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'toast-root';
      root.setAttribute('role', 'status');
      root.setAttribute('aria-live', 'polite');
      document.body.appendChild(root);
    }
    var t = document.createElement('div');
    t.className = 'toast ' + (tone || 'ok');
    t.innerHTML = '<span class="toast-icon" aria-hidden="true"></span><span>' + esc(msg) + '</span>';
    root.appendChild(t);
    setTimeout(function () {
      t.classList.add('out');
      setTimeout(function () { t.remove(); }, 300);
    }, ms || 2600);
  }

  // 새 글 표시(닷): 게시일이 3일 이내
  function isNew(iso) {
    return !!iso && (Date.now() - new Date(iso).getTime()) < 3 * DAY;
  }

  // 팝업 배너(홈 왼쪽): '24시간 보지 않기' → 이 기기에서 24시간 동안 숨김(배너 id별)
  var BANNER_KEY = 'gh_banner_hide';
  function banner() {
    var b = S.BANNER;
    if (!b || !b.title || document.getElementById('promo')) return;
    try {
      var until = JSON.parse(localStorage.getItem(BANNER_KEY) || '{}')[b.id];
      if (until && Date.now() < until) return;
    } catch (e) { /* 저장소를 못 쓰는 환경: 매번 표시 */ }
    var el = document.createElement('aside');
    el.id = 'promo';
    el.className = 'promo';
    el.setAttribute('aria-label', '알림 배너');
    var ctaHref = b.link && /^(https:\/\/|[a-z0-9_-]+\.html)/i.test(b.link) ? esc(b.link) : '';
    el.innerHTML =
      // 좁은 화면: 아래쪽 한 줄 띠(본문·버튼을 가리지 않도록)
      '<div class="promo-mini">' +
        '<img src="assets/logo-128.png" alt="" width="36" height="36">' +
        (ctaHref ? '<a class="promo-mini-t" href="' + ctaHref + '">' : '<span class="promo-mini-t">') +
          '<b>' + esc(b.title) + '</b><small>' + esc(b.linkText || '자세히 보기') + ' ›</small>' +
        (ctaHref ? '</a>' : '</span>') +
        '<button type="button" class="promo-mini-day" data-act="day">24시간<br>보지 않기</button>' +
        '<button type="button" class="promo-mini-x" data-act="close" aria-label="닫기">✕</button>' +
      '</div>' +
      '<div class="promo-top">' +
        '<img src="assets/logo-128.png" alt="" width="56" height="56">' +
        (b.eyebrow ? '<span class="promo-eyebrow">' + esc(b.eyebrow) + '</span>' : '') +
        '<strong class="promo-title">' + esc(b.title) + '</strong>' +
      '</div>' +
      '<div class="promo-body">' +
        (b.text ? '<p>' + esc(b.text) + '</p>' : '') +
        (ctaHref ? '<a class="btn primary promo-cta" href="' + ctaHref + '">' + esc(b.linkText || '자세히 보기') + '</a>' : '') +
      '</div>' +
      '<div class="promo-foot">' +
        '<button type="button" data-act="day">24시간 보지 않기</button>' +
        '<button type="button" data-act="close">닫기</button>' +
      '</div>';
    function close(day) {
      if (day) {
        try {
          var m = JSON.parse(localStorage.getItem(BANNER_KEY) || '{}');
          m[b.id] = Date.now() + 24 * 60 * 60 * 1000;
          localStorage.setItem(BANNER_KEY, JSON.stringify(m));
        } catch (e) { /* 저장 실패 시 이번만 닫힘 */ }
      }
      el.classList.add('out');
      document.body.classList.remove('has-promo');
      document.removeEventListener('keydown', onKey);
      setTimeout(function () { el.remove(); }, 260);
    }
    function onKey(e) { if (e.key === 'Escape') close(false); }
    el.addEventListener('click', function (e) {
      var act = e.target.getAttribute && e.target.getAttribute('data-act');
      if (act) close(act === 'day');
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(el);
    document.body.classList.add('has-promo');
  }

  // 이 기기에서 접수한 건: 누르면 처리 현황에서 바로 조회(조회 코드는 주소에서 즉시 지움)
  function mineLinks(el) {
    if (!el) return;
    var mine = myList();
    if (!mine.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<span class="small muted">이 기기에서 접수한 건</span>' + mine.map(function (m) {
      return '<a href="board.html?id=' + encodeURIComponent(m.id) + '&amp;code=' + encodeURIComponent(m.code || '') + '">' + esc(m.id) +
        (m.type ? ' <small>' + esc(m.type) + '</small>' : '') + '</a>';
    }).join('');
  }

  window.GH = {
    SRC: SRC, apiReady: apiReady, apiGet: apiGet, apiPost: apiPost,
    fmtDate: fmtDate, fmtDateTime: fmtDateTime, dueLabel: dueLabel, esc: esc,
    myList: myList, addMine: addMine, removeMine: removeMine,
    notReadyHtml: notReadyHtml, orgLabel: orgLabel, isDone: isDone, DONE: DONE,
    STEPS: ['접수', '이관', '처리 중', '답변 완료'],
    skeleton: skeleton, countUp: countUp, reveal: reveal, shake: shake, btnLoading: btnLoading, toast: toast, isNew: isNew, banner: banner, mineLinks: mineLinks
  };

  function start() { renderChrome(); reveal(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
