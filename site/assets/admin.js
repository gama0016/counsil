/* 관리자 화면: 비밀번호 로그인 + 메일함 형식 접수함(폴더·목록·상세 처리)
 * 비밀번호는 서버(Apps Script)에서만 확인. 브라우저에는 로그인 토큰만 이 탭 동안 보관 */
(function () {
  var esc = GH.esc;
  var TOKEN_STORE = 'gh_admin_token';
  var ROLE_STORE = 'gh_admin_role'; // 마지막으로 고른 직책(비밀 아님, 다음 로그인 때 미리 선택)
  var PAGE_SIZE = 20;
  var HOUR = 3600000;
  var token = '';
  var me = '';
  var myDept = '';
  var data = null;

  // 접수함 화면 상태
  var view = { folder: 'open', type: '', cat: '', q: '', sort: 'urgent', page: 1 };
  var reading = null;   // { id, order: [id…] } 상세 화면에서 보는 건
  var dirty = false;    // 상세 화면에서 저장 안 한 수정이 있는지
  var listScroll = 0;

  var $ = function (id) { return document.getElementById(id); };

  function getToken() { try { return sessionStorage.getItem(TOKEN_STORE) || ''; } catch (e) { return token; } }
  function setToken(t) { token = t; try { t ? sessionStorage.setItem(TOKEN_STORE, t) : sessionStorage.removeItem(TOKEN_STORE); } catch (e) { /* 무시 */ } }
  function getRole() { try { return localStorage.getItem(ROLE_STORE) || ''; } catch (e) { return ''; } }
  function setRole(r) { try { localStorage.setItem(ROLE_STORE, r); } catch (e) { /* 무시 */ } }
  try { sessionStorage.removeItem('gh_admin_key'); } catch (e) { /* 예전 방식 정리 */ }

  function loginError(msg) {
    $('login-err').innerHTML = msg ? '<div class="notice error" role="alert">' + esc(msg) + '</div>' : '';
  }

  function show(which) {
    $('login-view').classList.toggle('hidden', which !== 'login');
    $('main-view').classList.toggle('hidden', which !== 'main');
    document.title = which === 'main' ? '접수 관리 · 억전 소통' : '관리자 로그인 · 억전 소통';
  }

  function resetInbox() {
    data = null; reading = null; dirty = false;
    view = { folder: 'open', type: '', cat: '', q: '', sort: 'urgent', page: 1 };
    $('ib-q').value = ''; $('ib-sort').value = 'urgent';
    $('alist').innerHTML = ''; $('ib-read-view').innerHTML = '';
    $('ib-read-view').classList.add('hidden'); $('ib-list-view').classList.remove('hidden');
    if (history.state && history.state.ib) history.replaceState(null, '', location.pathname + location.search);
  }

  function call(action, body) {
    return GH.apiPost(action, Object.assign({ token: token }, body || {}))
      .catch(function () { return { ok: false, error: '네트워크 오류. 인터넷 연결을 확인해 주세요.' }; })
      .then(function (res) {
        if (res && res.auth === false) {
          setToken(''); resetInbox();
          show('login'); loginError(res.error); loadRoles(); $('pw').focus();
        }
        return res;
      });
  }

  // ── 기한 상태 ──
  // over: 답변 기한 초과 / late: 단계 지연(접수 3일 넘게 미이관, 이관 7일 넘게 처리 계획 없음)
  // soon: 답변 기한 임박(질문 12시간·건의 48시간 이내) / ''
  function stageLate(it, now) {
    var t = new Date(now);
    if (it.status === '접수' && it.transferDue && new Date(it.transferDue) < t) return '이관 지연';
    if (it.status === '이관' && it.planDue && new Date(it.planDue) < t) return '처리 계획 지연';
    return '';
  }
  function urgency(it, now) {
    if (GH.isDone(it.status) || !it.dueAt) return '';
    var ms = new Date(it.dueAt) - new Date(now);
    if (ms < 0) return 'over';
    if (stageLate(it, now)) return 'late';
    if (ms < (it.type === '질문' ? 12 : 48) * HOUR) return 'soon';
    return '';
  }
  function isOpen(it) { return !GH.isDone(it.status); }
  function isFlag(it) { return !!it.flags && it.publish !== 'Y'; }

  // ── 폴더(왼쪽 목록) ──
  var ICONS = {
    inbox: '<path d="M4 13l2.5-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z M4 13h4.5l1.5 2.5h4l1.5-2.5H20" />',
    star: '<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.3L12 16l-4.9 2.6 1.1-5.3-4-3.7 5.4-.6z" />',
    all: '<path d="M5 6h14M5 12h14M5 18h14" />',
    over: '<circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" />',
    late: '<path d="M12 4l9 16H3z M12 10v4 M12 17h.01" />',
    soon: '<path d="M7 4h10M7 20h10M8 4c0 5 8 5 8 8s-8 3-8 8M16 4c0 5-8 5-8 8" />',
    flag: '<path d="M6 21V4 M6 4h11l-2 4 2 4H6" />',
    step: '<path d="M5 12h12 M13 7l5 5-5 5" />',
    done: '<path d="M5 12.5l4.5 4.5L19 7.5" />',
    no: '<circle cx="12" cy="12" r="8" /><path d="M7 7l10 10" />',
    me: '<circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5" />',
    dept: '<path d="M4 20V8l8-4 8 4v12 M9 20v-5h6v5" />',
    none: '<path d="M4 7h16v12H4z M4 7l2-3h12l2 3 M10 12h4" />'
  };
  function icon(k) {
    return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICONS[k] + '</svg>';
  }

  function folders() {
    var now = data.now;
    var o = data.options;
    var u = function (k) { return function (it) { return urgency(it, now) === k; }; };
    var st = function (s) { return function (it) { return it.status === s; }; };
    var stepIcon = { '이관': 'step', '처리 중': 'step', '답변 완료': 'done', '반영 불가': 'no' };
    var groups = [
      { title: '접수함', items: [
        { key: 'open', name: '미완료', ico: 'inbox', test: isOpen },
        { key: 'new', name: '새 접수', ico: 'star', test: st('접수'), tone: 'alert' },
        { key: 'all', name: '전체', ico: 'all', test: function () { return true; }, quiet: true }
      ] },
      { title: '확인 필요', items: [
        { key: 'over', name: '기한 초과', ico: 'over', test: u('over'), tone: 'alert' },
        { key: 'late', name: '단계 지연', ico: 'late', test: u('late'), tone: 'warn' },
        { key: 'soon', name: '기한 임박', ico: 'soon', test: u('soon'), tone: 'warn' },
        { key: 'flag', name: '검토 필요', ico: 'flag', test: isFlag, tone: 'alert' }
      ] },
      { title: '처리 단계', items: o.statuses.filter(function (s) { return s !== '접수'; }).map(function (s) {
        return { key: 'st:' + s, name: s, ico: stepIcon[s] || 'step', test: st(s), quiet: GH.isDone(s) };
      }) },
      { title: '부서', items: [] }
    ];
    var dept = groups[3].items;
    if (myDept) dept.push({ key: 'dept:me', name: '내 부서 (' + myDept + ')', ico: 'me', test: function (it) { return it.dept === myDept; }, openCount: true });
    dept.push({ key: 'dept:none', name: '미이관 건의', ico: 'none', test: function (it) { return it.type === '건의' && !it.dept && isOpen(it); }, tone: 'warn' });
    o.departments.forEach(function (d) {
      if (d === myDept) return;
      dept.push({ key: 'dept:' + d, name: d, ico: 'dept', test: function (it) { return it.dept === d; }, openCount: true });
    });
    return groups;
  }

  function findFolder(key) {
    var all = folders();
    for (var g = 0; g < all.length; g++) {
      for (var i = 0; i < all[g].items.length; i++) if (all[g].items[i].key === key) return all[g].items[i];
    }
    return all[0].items[0];
  }

  function renderFolders() {
    var items = data.items;
    $('ib-folders').innerHTML = folders().map(function (g) {
      return '<div class="ib-group"><h3>' + esc(g.title) + '</h3>' + g.items.map(function (f) {
        var list = items.filter(f.test);
        // 부서 폴더 숫자 = 미완료 건수(메일함의 '안 읽음' 숫자처럼), 그 외 = 해당 건수
        var n = f.openCount ? list.filter(isOpen).length : list.length;
        var cls = n === 0 ? 'zero' : (f.tone || '');
        if (f.quiet && n) cls = '';
        return '<button type="button" class="ib-folder" data-folder="' + esc(f.key) + '"' + (view.folder === f.key ? ' aria-current="true"' : '') + '>' +
          icon(f.ico) + '<span class="name">' + esc(f.name) + '</span><span class="n ' + cls + '">' + n + '</span></button>';
      }).join('') + '</div>';
    }).join('');
    Array.prototype.forEach.call($('ib-folders').querySelectorAll('.ib-folder'), function (b) {
      b.onclick = function () {
        if (!leaveRead()) return;
        view.folder = b.dataset.folder; view.page = 1;
        closeDrawer();
        renderInbox();
        window.scrollTo(0, 0);
      };
    });
  }

  // ── 목록 ──
  function filtered() {
    var f = findFolder(view.folder);
    var q = view.q.trim().toLowerCase();
    var now = data.now;
    var list = data.items.filter(function (it) {
      if (!f.test(it)) return false;
      if (view.type && it.type !== view.type) return false;
      if (view.cat && it.category !== view.cat) return false;
      if (q) {
        var hay = [it.id, it.content, it.summary, it.reply, it.note, it.dept, it.category, it.forwardTo].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    var rank = { over: 0, late: 1, soon: 2, '': 3 };
    list.sort(function (a, b) {
      if (view.sort === 'new') return a.createdAt < b.createdAt ? 1 : -1;
      if (view.sort === 'old') return a.createdAt < b.createdAt ? -1 : 1;
      // 급한 순: 미완료(기한 초과 → 단계 지연 → 임박 → 기한 빠른 순) → 완료(최근 처리 순)
      var da = GH.isDone(a.status), db = GH.isDone(b.status);
      if (da !== db) return da ? 1 : -1;
      if (da) return (a.updatedAt || '') < (b.updatedAt || '') ? 1 : -1;
      var ra = rank[urgency(a, now)], rb = rank[urgency(b, now)];
      if (ra !== rb) return ra - rb;
      return (a.dueAt || '') < (b.dueAt || '') ? -1 : 1;
    });
    return list;
  }

  function shortDate(iso, now) {
    if (!iso) return '';
    var x = new Date(iso), n = new Date(now);
    var p = function (v) { return v < 10 ? '0' + v : '' + v; };
    if (x.toDateString() === n.toDateString()) return p(x.getHours()) + ':' + p(x.getMinutes());
    if (x.getFullYear() === n.getFullYear()) return p(x.getMonth() + 1) + '.' + p(x.getDate());
    return GH.fmtDate(iso);
  }
  function stClass(s) { return 'st st-' + String(s || '').split(' ')[0]; }
  function oneLine(s, max) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max) + '…' : s;
  }

  function dueCell(it, now) {
    if (GH.isDone(it.status)) {
      return '<span class="small muted">' + (it.repliedAt ? shortDate(it.repliedAt, now) + ' 답변' : '완료') + '</span>';
    }
    var late = stageLate(it, now);
    var due = GH.dueLabel(it, now);
    if (urgency(it, now) === 'late') return '<span class="badge soon">' + esc(late) + '</span>';
    return due.text ? '<span class="badge ' + due.tone + '">' + esc(due.text) + '</span>' : '';
  }

  function rowHtml(it, now) {
    var u = urgency(it, now);
    var done = GH.isDone(it.status);
    var cls = 'ib-row' + (u ? ' u-' + u : '') + (it.status === '접수' ? ' new' : '') + (done ? ' done' : '');
    var dept = it.dept ? esc(it.dept) : (it.type === '건의' && !done ? '미이관' : '-');
    return '<li><button type="button" class="' + cls + '" data-id="' + esc(it.id) + '">' +
      '<span class="c-type"><span class="badge type-' + esc(it.type) + '">' + esc(it.type) + '</span></span>' +
      '<span class="c-cat ib-cat">' + esc(it.category) + '</span>' +
      '<span class="c-subj ib-subj">' +
        (it.status === '접수' ? '<span class="ib-dot" title="새 접수"></span>' : '') +
        '<span class="ib-id">' + esc(it.id) + '</span>' +
        '<span class="t">' + esc(oneLine(it.content, 140)) + '</span>' +
        (isFlag(it) ? '<span class="ib-flag" title="' + esc(it.flags) + '">검토</span>' : '') +
      '</span>' +
      '<span class="c-dept ib-dept' + (!it.dept && it.type === '건의' && !done ? ' none' : '') + '">' + dept + '</span>' +
      '<span class="c-st"><span class="' + stClass(it.status) + '">' + esc(it.status) + '</span></span>' +
      '<span class="c-due">' + dueCell(it, now) + '</span>' +
      '<span class="c-date ib-date">' + shortDate(it.createdAt, now) + '</span>' +
    '</button></li>';
  }

  function renderList() {
    var now = data.now;
    var list = filtered();
    var f = findFolder(view.folder);
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (view.page > pages) view.page = pages;
    var start = (view.page - 1) * PAGE_SIZE;
    var slice = list.slice(start, start + PAGE_SIZE);

    $('ib-folder-name').textContent = f.name;
    $('ib-menu-name').textContent = f.name;
    $('ib-folder-n').textContent = list.length + '건';
    var openN = list.filter(isOpen).length;
    $('ib-count').innerHTML = '<b>' + openN + '</b> 미완료 / ' + list.length + '건';

    $('alist').innerHTML = slice.length ? slice.map(function (it) { return rowHtml(it, now); }).join('')
      : '<li class="empty">' + (view.q || view.type || view.cat ? '조건에 맞는 건이 없습니다.' : '이 폴더에 건이 없습니다.') + '</li>';
    Array.prototype.forEach.call($('alist').querySelectorAll('.ib-row'), function (b) {
      b.onclick = function () { openRead(b.dataset.id, true, list.map(function (x) { return x.id; })); };
    });

    // 페이지 번호(최대 5개)
    if (pages <= 1) { $('ib-pages').innerHTML = ''; return; }
    var from = Math.max(1, Math.min(view.page - 2, pages - 4)), to = Math.min(pages, from + 4);
    var btn = function (p, label, aria, dis) {
      return '<button type="button" data-p="' + p + '"' + (aria ? ' aria-label="' + aria + '"' : '') + (dis ? ' disabled' : '') +
        (p === view.page && !aria ? ' aria-current="page"' : '') + '>' + label + '</button>';
    };
    var h = btn(view.page - 1, '‹', '이전 페이지', view.page === 1);
    for (var p = from; p <= to; p++) h += btn(p, String(p));
    h += btn(view.page + 1, '›', '다음 페이지', view.page === pages);
    $('ib-pages').innerHTML = h;
    Array.prototype.forEach.call($('ib-pages').querySelectorAll('button'), function (b) {
      b.onclick = function () { view.page = Number(b.dataset.p); renderList(); $('ib-list-view').scrollIntoView({ block: 'start' }); };
    });
  }

  function renderInbox() {
    renderFolders();
    renderList();
  }

  function load() {
    if (!data) $('alist').innerHTML = '<li>' + GH.skeleton('list', 6) + '</li>';
    return call('admin_list').then(function (res) {
      if (!res.ok) {
        if (res.auth !== false) $('alist').innerHTML = '<li><div class="notice error">' + esc(res.error) + '</div></li>';
        return;
      }
      var first = !data;
      data = res; me = res.name; myDept = res.dept;
      $('who').textContent = me + (myDept ? ' (' + myDept + ')' : '');
      if (first) {
        $('ib-cat').innerHTML = '<option value="">전체 분류</option>' + res.options.categories.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
      }
      renderInbox();
      if (reading) renderRead();
      if (first) openFromHash();
    });
  }

  // ── 상세(읽기·처리) ──
  function opts(list, cur, blank) {
    return (blank !== undefined ? '<option value="">' + blank + '</option>' : '') + list.map(function (v) {
      return '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>';
    }).join('');
  }
  function ymd(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function srcLabel(src) {
    var loc = (window.SITE.LOCATIONS || []).filter(function (l) { return l.src === src; })[0];
    return loc ? loc.name : (src === 'direct' ? '직접 접속' : src || '-');
  }
  function itemById(id) { return data && data.items.filter(function (x) { return x.id === id; })[0]; }

  function openRead(id, push, order) {
    if (!itemById(id)) return;
    if (reading && reading.id !== id && !leaveRead()) return;
    if (!reading) listScroll = window.scrollY;
    reading = { id: id, order: order || (reading && reading.order) || [id] };
    dirty = false;
    var state = { ib: id };
    if (push) history.pushState(state, '', '#' + encodeURIComponent(id));
    else history.replaceState(state, '', '#' + encodeURIComponent(id));
    $('ib-list-view').classList.add('hidden');
    $('ib-read-view').classList.remove('hidden');
    renderRead();
    window.scrollTo(0, 0);
  }

  function showList(restore) {
    reading = null; dirty = false;
    $('ib-read-view').classList.add('hidden');
    $('ib-read-view').innerHTML = '';
    $('ib-list-view').classList.remove('hidden');
    renderInbox();
    if (restore !== false) window.scrollTo(0, listScroll);
  }

  // 저장 안 한 수정이 있으면 확인
  function leaveRead() {
    if (!reading || !dirty) return true;
    return window.confirm('저장하지 않은 수정 내용이 있습니다. 저장하지 않고 나갈까요?');
  }

  function backToList() {
    if (!leaveRead()) return;
    dirty = false;
    if (history.state && history.state.ib) history.back();
    else showList();
  }

  function openFromHash() {
    var id = decodeURIComponent(location.hash.slice(1));
    if (!id || !itemById(id)) return;
    // 링크로 바로 열었을 때도 '뒤로 가기' = 목록
    history.replaceState(null, '', location.pathname + location.search);
    openRead(id, true, filtered().map(function (x) { return x.id; }));
  }

  window.addEventListener('popstate', function (e) {
    if (!data || $('main-view').classList.contains('hidden')) return;
    var id = e.state && e.state.ib;
    if (reading && dirty && !window.confirm('저장하지 않은 수정 내용이 있습니다. 저장하지 않고 나갈까요?')) {
      history.pushState({ ib: reading.id }, '', '#' + encodeURIComponent(reading.id)); // 그대로 머무름
      return;
    }
    if (id && itemById(id)) {
      dirty = false;
      reading = { id: id, order: (reading && reading.order) || [id] };
      $('ib-list-view').classList.add('hidden');
      $('ib-read-view').classList.remove('hidden');
      renderRead();
    } else if (reading) {
      showList();
    }
  });

  function renderRead() {
    var it = itemById(reading.id);
    if (!it) { showList(); return; }
    var now = data.now;
    var o = data.options;
    var u = urgency(it, now);
    var due = GH.dueLabel(it, now);
    var late = stageLate(it, now);
    var rec = o.routing[it.category];
    var pos = reading.order.indexOf(it.id);
    var total = reading.order.length;

    var meta = [
      ['접수', GH.fmtDateTime(it.createdAt)],
      ['답변 기한', GH.fmtDateTime(it.dueAt) + (due.text && !GH.isDone(it.status) ? ' · ' + due.text : ''), u === 'over' ? 'over' : (u ? 'soon' : '')]
    ];
    if (it.type === '건의') {
      meta.push(['이관 기한', GH.fmtDate(it.transferDue) + (it.transferredAt ? ' · ' + GH.fmtDate(it.transferredAt) + ' 이관' : ''), late === '이관 지연' ? 'soon' : '']);
      if (it.planDue) meta.push(['처리 계획 기한', GH.fmtDate(it.planDue) + (it.planAt ? ' · ' + GH.fmtDate(it.planAt) + ' 회신' : ''), late === '처리 계획 지연' ? 'soon' : '']);
    }
    meta.push(['담당 부서', it.dept || (it.type === '건의' ? '미이관' : '-')]);
    if (it.forwardTo) meta.push(['학교·외부 전달처', it.forwardTo]);
    meta.push(['계열', it.division || '선택 안 함']);
    meta.push(['유입 경로', srcLabel(it.src)]);
    meta.push(['답변 연락처', it.contact || '없음']);
    meta.push(['공개 동의', it.consent === 'Y' ? '동의' : '미동의(게시 불가)']);
    if (it.flags) meta.push(['자동 검토', it.flags, 'over']);
    if (it.updatedBy) meta.push(['최종 수정', it.updatedBy + ' · ' + GH.fmtDateTime(it.updatedAt)]);

    $('ib-read-view').innerHTML =
      '<div class="ib-readbar">' +
        '<button type="button" class="btn small ghost" data-act="back">← 목록</button>' +
        '<button type="button" class="btn small ghost" data-act="prev"' + (pos <= 0 ? ' disabled' : '') + '>이전 건</button>' +
        '<button type="button" class="btn small ghost" data-act="next"' + (pos < 0 || pos >= total - 1 ? ' disabled' : '') + '>다음 건</button>' +
        (pos >= 0 ? '<span class="pos">' + (pos + 1) + ' / ' + total + '</span>' : '') +
      '</div>' +
      '<div class="ib-read">' +
        '<article class="r-info" aria-label="접수 내용">' +
          '<div class="r-head">' +
            '<span class="rid">' + esc(it.id) + '</span>' +
            '<span class="badge type-' + esc(it.type) + '">' + esc(it.type) + '</span>' +
            '<span class="badge">' + esc(it.category) + '</span>' +
            '<span class="' + stClass(it.status) + '">' + esc(it.status) + '</span>' +
            (late ? '<span class="badge soon">' + esc(late) + '</span>' : '') +
            (u === 'over' ? '<span class="badge over">기한 초과</span>' : '') +
            (it.publish === 'Y' ? '<span class="badge done">게시 중</span>' : '') +
          '</div>' +
          '<div class="original">' + esc(it.content) + '</div>' +
          '<dl class="r-meta">' + meta.map(function (m) {
            return '<dt>' + esc(m[0]) + '</dt><dd' + (m[2] ? ' class="' + m[2] + '"' : '') + '>' + esc(m[1]) + '</dd>';
          }).join('') + '</dl>' +
        '</article>' +
        '<section class="r-work" aria-label="처리">' +
          '<h2>처리하기</h2>' +
          '<form id="r-form" novalidate>' +
            '<input type="hidden" name="status" value="' + esc(it.status) + '">' +
            '<div class="field"><label>상태</label><div class="quick-st" role="group" aria-label="상태">' +
              o.statuses.map(function (s) {
                return '<button type="button" data-st="' + esc(s) + '" aria-pressed="' + (s === it.status) + '">' + esc(s) + '</button>';
              }).join('') +
            '</div></div>' +
            '<div class="grid2">' +
              '<div class="field"><label for="r-dept">이관 부서</label><select id="r-dept" name="dept">' + opts(o.departments, it.dept, '미이관') + '</select>' +
                (rec && !it.dept && it.type === '건의' ? '<div class="rec">추천: ' + esc(rec) + ' (' + esc(it.category) + ')</div>' : '') + '</div>' +
              '<div class="field"><label for="r-cat">분류</label><select id="r-cat" name="category">' + opts(o.categories, it.category) + '</select></div>' +
              '<div class="field"><label for="r-tr">이관일</label><input id="r-tr" type="date" name="transferredAt" value="' + ymd(it.transferredAt) + '"></div>' +
              '<div class="field"><label for="r-plan">처리계획 회신일</label><input id="r-plan" type="date" name="planAt" value="' + ymd(it.planAt) + '"></div>' +
            '</div>' +
            '<div class="field"><label for="r-fw">학교·외부 전달처</label><input id="r-fw" type="text" name="forwardTo" maxlength="100" placeholder="학생처·생활관 등" value="' + esc(it.forwardTo) + '"></div>' +
            '<div class="field"><label for="r-reply">학생 답변 <span class="muted small">(본인 조회·처리 현황에 표시)</span></label>' +
              '<textarea id="r-reply" name="reply" maxlength="2000">' + esc(it.reply) + '</textarea>' +
              '<button type="button" class="linkish" data-tpl="progress">진행 상황 문구</button> · ' +
              '<button type="button" class="linkish" data-tpl="school">학교 요청 문구</button> · ' +
              '<button type="button" class="linkish" data-tpl="reject">반영 불가 사유 문구</button></div>' +
            '<div class="field"><label for="r-sum">공개 요약 <span class="muted small">(처리 현황에 표시 · 신원 추정 가능한 내용 제외)</span></label>' +
              '<textarea id="r-sum" name="summary" maxlength="300" placeholder="예: 도서관 앞 우산 대여 확대 요청">' + esc(it.summary) + '</textarea></div>' +
            '<div class="field"><label class="check"><input type="checkbox" name="publish"' + (it.publish === 'Y' ? ' checked' : '') +
              (it.consent !== 'Y' ? ' disabled' : '') + '><span>처리 현황에 게시' + (it.consent !== 'Y' ? ' (건의자 미동의 — 게시 불가)' : '') + '</span></label></div>' +
            (it.contact ? '<div class="field"><label class="check"><input type="checkbox" name="clearContact"><span>연락처 지금 삭제(답변 전달 후 권장)</span></label></div>' : '') +
            '<div class="field"><label for="r-note">비고 <span class="muted small">(내부용)</span></label><textarea id="r-note" name="note" maxlength="500">' + esc(it.note) + '</textarea></div>' +
            '<div class="save-row"><button class="btn" type="submit">저장</button><span class="save-msg" aria-live="polite"></span></div>' +
          '</form>' +
        '</section>' +
      '</div>';

    var bar = $('ib-read-view').querySelector('.ib-readbar');
    bar.querySelector('[data-act="back"]').onclick = backToList;
    bar.querySelector('[data-act="prev"]').onclick = function () { openRead(reading.order[pos - 1], false); };
    bar.querySelector('[data-act="next"]').onclick = function () { openRead(reading.order[pos + 1], false); };
    bindForm($('r-form'), it.id);
  }

  var TEMPLATES = {
    progress: '○○부에서 검토 중입니다. ○월 ○일까지 처리 계획을 정해 이곳에 다시 알려 드리겠습니다.',
    school: '회장단이 학교(○○팀)에 ○월 ○일 공식 요청했습니다. ○월 ○일까지 답변을 받기로 했으며, 결과가 나오면 이곳에 다시 알려 드리겠습니다.',
    reject: '검토 결과 이번에는 반영이 어렵습니다. 사유: ○○. 대신 ○○ 방법을 함께 찾아보겠습니다.'
  };

  function bindForm(form, id) {
    form.oninput = form.onchange = function () { dirty = true; };
    Array.prototype.forEach.call(form.querySelectorAll('[data-st]'), function (b) {
      b.onclick = function () {
        form.elements.status.value = b.dataset.st;
        Array.prototype.forEach.call(form.querySelectorAll('[data-st]'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        dirty = true;
      };
    });
    Array.prototype.forEach.call(form.querySelectorAll('[data-tpl]'), function (b) {
      b.onclick = function () {
        var ta = form.elements.reply;
        ta.value = (ta.value ? ta.value + '\n' : '') + TEMPLATES[b.dataset.tpl];
        dirty = true;
        ta.focus();
      };
    });
    form.onsubmit = function (e) {
      e.preventDefault();
      var el = form.elements;
      var msg = form.querySelector('.save-msg');
      var fields = {
        status: el.status.value,
        dept: el.dept.value,
        category: el.category.value,
        transferredAt: el.transferredAt.value,
        planAt: el.planAt.value,
        forwardTo: el.forwardTo.value,
        summary: el.summary.value,
        reply: el.reply.value,
        note: el.note.value
      };
      if (!el.publish.disabled) fields.publish = el.publish.checked ? 'Y' : 'N';
      if (el.clearContact && el.clearContact.checked) fields.clearContact = true;
      var btn = form.querySelector('button[type="submit"]');
      GH.btnLoading(btn, true, '저장 중…'); msg.textContent = ''; msg.style.color = '';
      call('admin_update', { id: id, fields: fields }).then(function (res) {
        GH.btnLoading(btn, false);
        if (!res.ok) {
          msg.textContent = res.error || '저장 실패'; msg.style.color = 'var(--over)';
          GH.shake(msg);
          return;
        }
        dirty = false;
        load().then(function () {
          var cur = itemById(id);
          var st = cur ? cur.status : fields.status;
          var gone = cur && !findFolder(view.folder).test(cur);
          GH.toast(id + ' 저장했어요 · 상태: ' + st + (gone ? ' (지금 폴더에서 빠짐)' : ''), 'ok', gone ? 4000 : 2600);
        });
      });
    };
  }

  // ── 모바일 폴더 서랍 ──
  function openDrawer() {
    $('ib-side').classList.add('open');
    $('ib-backdrop').hidden = false;
    $('ib-menu').setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    var cur = $('ib-folders').querySelector('[aria-current="true"]') || $('ib-folders').querySelector('button');
    if (cur) cur.focus();
  }
  function closeDrawer() {
    if (!$('ib-side').classList.contains('open')) return;
    $('ib-side').classList.remove('open');
    $('ib-backdrop').hidden = true;
    $('ib-menu').setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
  }
  $('ib-menu').onclick = openDrawer;
  $('ib-close').onclick = closeDrawer;
  $('ib-backdrop').onclick = closeDrawer;
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });

  // ── 목록 도구 ──
  Array.prototype.forEach.call($('ib-types').querySelectorAll('.ib-chip'), function (b) {
    b.onclick = function () {
      view.type = b.dataset.type; view.page = 1;
      Array.prototype.forEach.call($('ib-types').querySelectorAll('.ib-chip'), function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      renderList();
    };
  });
  $('ib-cat').onchange = function () { view.cat = this.value; view.page = 1; renderList(); };
  $('ib-sort').onchange = function () { view.sort = this.value; view.page = 1; renderList(); };
  var qTimer = null;
  $('ib-q').oninput = function () {
    var v = this.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(function () { view.q = v; view.page = 1; if (data) renderList(); }, 150);
  };
  $('refresh').onclick = function () { GH.btnLoading(this, true, '불러오는 중…'); var b = this; load().then(function () { GH.btnLoading(b, false); }); };

  $('logout').onclick = function () {
    if (!leaveRead()) return;
    if (token) GH.apiPost('admin_logout', { token: token }).catch(function () { /* 무시 */ });
    setToken(''); closeDrawer(); resetInbox();
    loginError(''); show('login'); loadRoles();
  };

  // ── 로그인 ──
  $('pw-toggle').onclick = function () {
    var on = $('pw').type === 'password';
    $('pw').type = on ? 'text' : 'password';
    this.textContent = on ? '숨기기' : '보기';
    this.setAttribute('aria-pressed', on ? 'true' : 'false');
  };

  var rolesLoaded = false;
  function loadRoles() {
    if (rolesLoaded) return;
    GH.apiGet('admin_roles').then(function (res) {
      if (!res || !res.ok) throw new Error();
      rolesLoaded = true;
      var saved = getRole();
      $('role').innerHTML = '<option value="">직책 선택</option>' + res.roles.map(function (r) {
        return '<option' + (r === saved ? ' selected' : '') + '>' + esc(r) + '</option>';
      }).join('');
    }).catch(function () {
      $('role').innerHTML = '<option value="">불러오지 못함 · 새로고침해 주세요</option>';
    });
  }

  $('login').onsubmit = function (e) {
    e.preventDefault();
    var role = $('role').value;
    var pw = $('pw').value.trim();
    loginError('');
    if (!role) { loginError('직책을 선택해 주세요.'); GH.shake($('role')); $('role').focus(); return; }
    if (!pw) { loginError('관리자 비밀번호를 입력해 주세요.'); GH.shake($('pw')); $('pw').focus(); return; }
    var btn = $('login').querySelector('button[type="submit"]');
    GH.btnLoading(btn, true, '확인 중…');
    GH.apiPost('admin_login', { role: role, password: pw })
      .catch(function () { return { ok: false, error: '네트워크 오류. 인터넷 연결을 확인해 주세요.' }; })
      .then(function (res) {
        GH.btnLoading(btn, false);
        if (!res.ok || !res.token) {
          loginError(res.error || '로그인하지 못했습니다.');
          GH.shake($('pw')); $('pw').select();
          return;
        }
        setToken(res.token); setRole(role);
        $('pw').value = ''; $('pw').type = 'password';
        $('pw-toggle').textContent = '보기'; $('pw-toggle').setAttribute('aria-pressed', 'false');
        show('main'); load();
      });
  };

  if (!GH.apiReady()) {
    show('login');
    $('role').innerHTML = '<option value="">접수 서버 연결 전</option>';
    $('login').insertAdjacentHTML('beforebegin', GH.notReadyHtml());
    return;
  }
  token = getToken();
  if (token) { show('main'); load(); } else { show('login'); loadRoles(); }
})();
