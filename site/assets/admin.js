/* 관리자 화면: 비밀번호 로그인·목록·이관·상태 변경·답변 작성·공개 설정
 * 비밀번호는 서버(Apps Script)에서만 확인. 브라우저에는 로그인 토큰만 이 탭 동안 보관 */
(function () {
  var esc = GH.esc;
  var TOKEN_STORE = 'gh_admin_token';
  var ROLE_STORE = 'gh_admin_role'; // 마지막으로 고른 직책(비밀 아님, 다음 로그인 때 미리 선택)
  var token = '';
  var me = '';
  var myDept = '';
  var data = null;
  var quick = ''; // 'late' | 'over' | 'soon' | 'flag' | ''
  var HOUR = 3600000;

  var $ = function (id) { return document.getElementById(id); };

  function getToken() { try { return sessionStorage.getItem(TOKEN_STORE) || ''; } catch (e) { return token; } }
  function setToken(t) { token = t; try { t ? sessionStorage.setItem(TOKEN_STORE, t) : sessionStorage.removeItem(TOKEN_STORE); } catch (e) { /* 무시 */ } }
  function getRole() { try { return localStorage.getItem(ROLE_STORE) || ''; } catch (e) { return ''; } }
  function setRole(r) { try { localStorage.setItem(ROLE_STORE, r); } catch (e) { /* 무시 */ } }
  try { sessionStorage.removeItem('gh_admin_key'); } catch (e) { /* 예전 방식 정리 */ }

  function loginError(msg) {
    $('login-err').innerHTML = msg ? '<div class="notice error" role="alert">' + esc(msg) + '</div>' : '';
  }

  function show(view) {
    $('login-view').classList.toggle('hidden', view !== 'login');
    $('main-view').classList.toggle('hidden', view !== 'main');
  }

  function call(action, body) {
    return GH.apiPost(action, Object.assign({ token: token }, body || {}))
      .catch(function () { return { ok: false, error: '네트워크 오류. 인터넷 연결을 확인해 주세요.' }; })
      .then(function (res) {
        if (res && res.auth === false) {
          setToken(''); data = null; quick = '';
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

  function load() {
    if (!data) $('alist').innerHTML = GH.skeleton('item', 3);
    return call('admin_list').then(function (res) {
      if (!res.ok) {
        if (res.auth !== false) $('alist').innerHTML = '<div class="notice error">' + esc(res.error) + '</div>';
        return;
      }
      var first = !data;
      data = res; me = res.name; myDept = res.dept;
      $('who').textContent = me + (myDept ? ' (' + myDept + ')' : '');
      if (first) fillFilters();
      render();
    });
  }

  function fillFilters() {
    var o = data.options;
    $('f-cat').innerHTML = '<option value="">전체 분류</option>' + o.categories.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
    $('f-dept').innerHTML = '<option value="">전체 부서</option>' +
      (myDept ? '<option value="me">내 부서(' + esc(myDept) + ')</option>' : '') +
      '<option value="none">미이관</option>' +
      o.departments.map(function (d) { return '<option>' + esc(d) + '</option>'; }).join('');
  }

  function render() {
    var now = data.now;
    var items = data.items;
    var open = items.filter(function (it) { return !GH.isDone(it.status); });
    var count = function (u) { return open.filter(function (it) { return urgency(it, now) === u; }).length; };
    var isFlag = function (it) { return it.flags && it.publish !== 'Y'; };
    var stats = [
      ['', open.length, '미완료', ''],
      ['new', open.filter(function (it) { return it.status === '접수'; }).length, '새 접수', ''],
      ['late', count('late'), '단계 지연', 'late'],
      ['over', count('over'), '기한 초과', 'over'],
      ['soon', count('soon'), '기한 임박', 'soon'],
      ['flag', items.filter(isFlag).length, '검토 필요', '']
    ];
    $('astats').innerHTML = stats.map(function (s) {
      return '<button type="button" class="stat ' + s[3] + '" data-q="' + s[0] + '" aria-pressed="' + (quick === s[0]) + '"><b>' + s[1] + '</b><span>' + s[2] + '</span></button>';
    }).join('');
    Array.prototype.forEach.call($('astats').querySelectorAll('button'), function (b) {
      b.onclick = function () { quick = b.dataset.q; if (quick) $('f-status').value = quick === 'flag' ? '' : 'open'; render(); };
    });

    var fs = $('f-status').value, fc = $('f-cat').value, fd = $('f-dept').value;
    var list = items.filter(function (it) {
      if (fs === 'open' && GH.isDone(it.status)) return false;
      if (fs && fs !== 'open' && it.status !== fs) return false;
      if (fc && it.category !== fc) return false;
      if (fd === 'me' && it.dept !== myDept) return false;
      if (fd === 'none' && it.dept) return false;
      if (fd && fd !== 'me' && fd !== 'none' && it.dept !== fd) return false;
      if (quick === 'new') return it.status === '접수';
      if (quick === 'late' || quick === 'over' || quick === 'soon') return urgency(it, now) === quick;
      if (quick === 'flag') return isFlag(it);
      return true;
    });
    // 급한 순: 기한 초과 → 단계 지연 → 임박 → 기한 빠른 순
    var rank = { over: 0, late: 1, soon: 2, '': 3 };
    list.sort(function (a, b) {
      var ra = rank[urgency(a, now)], rb = rank[urgency(b, now)];
      if (ra !== rb) return ra - rb;
      return (a.dueAt || '') < (b.dueAt || '') ? -1 : 1;
    });

    $('alist').innerHTML = list.length ? list.map(function (it) { return itemHtml(it, now); }).join('')
      : '<div class="card empty">해당 건 없음</div>';
    Array.prototype.forEach.call($('alist').querySelectorAll('form'), bindForm);
  }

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

  function itemHtml(it, now) {
    var u = urgency(it, now);
    var late = stageLate(it, now);
    var due = GH.dueLabel(it, now);
    var o = data.options;
    var rec = o.routing[it.category];
    var stage = it.type === '건의'
      ? ' · 이관 기한 ' + GH.fmtDate(it.transferDue) + (it.planDue ? ' · 처리 계획 기한 ' + GH.fmtDate(it.planDue) : '')
      : '';
    return '<details class="adm ' + u + '" data-id="' + esc(it.id) + '">' +
      '<summary>' +
        '<div class="item-top">' +
          '<span class="item-id">' + esc(it.id) + '</span>' +
          '<span class="badge type-' + esc(it.type) + '">' + esc(it.type) + '</span>' +
          '<span class="badge">' + esc(it.category) + '</span>' +
          '<span class="badge">' + esc(it.status) + '</span>' +
          (late ? '<span class="badge soon">' + esc(late) + '</span>' : '') +
          (due.text ? '<span class="badge ' + due.tone + '">' + esc(due.text) + '</span>' : '') +
          (it.flags ? '<span class="badge flag">' + esc(it.flags) + '</span>' : '') +
          (it.publish === 'Y' ? '<span class="badge done">게시 중</span>' : '') +
        '</div>' +
        '<div class="preview">' + esc(it.content) + '</div>' +
        '<div class="item-meta">' + GH.fmtDateTime(it.createdAt) + ' · 답변 기한 ' + GH.fmtDateTime(it.dueAt) + stage +
          ' · 부서 ' + esc(it.dept || '미이관') + (it.division ? ' · ' + esc(it.division) : '') +
          ' · 경로 ' + esc(srcLabel(it.src)) + '</div>' +
      '</summary>' +
      '<div class="body">' +
        '<div class="original">' + esc(it.content) + '</div>' +
        '<p class="small">연락처: ' + (it.contact ? '<b>' + esc(it.contact) + '</b>' : '<span class="muted">없음</span>') +
          ' · 공개 동의: <b>' + (it.consent === 'Y' ? '동의' : '미동의') + '</b>' +
          ' · 계열: ' + esc(it.division || '선택 안 함') +
          (it.updatedBy ? ' · 최종 수정 ' + esc(it.updatedBy) + ' ' + GH.fmtDateTime(it.updatedAt) : '') + '</p>' +
        '<form>' +
          '<div class="grid2">' +
            '<div class="field"><label>상태</label><select name="status">' + opts(o.statuses, it.status) + '</select></div>' +
            '<div class="field"><label>이관 부서</label><select name="dept">' + opts(o.departments, it.dept, '미이관') + '</select>' +
              (rec && !it.dept ? '<div class="rec">추천: ' + esc(rec) + ' (' + esc(it.category) + ')</div>' : '') + '</div>' +
            '<div class="field"><label>분류</label><select name="category">' + opts(o.categories, it.category) + '</select></div>' +
            '<div class="field"><label>학교·외부 전달처</label><input type="text" name="forwardTo" maxlength="100" placeholder="학생처·생활관 등" value="' + esc(it.forwardTo) + '"></div>' +
            '<div class="field"><label>이관일</label><input type="date" name="transferredAt" value="' + ymd(it.transferredAt) + '"></div>' +
            '<div class="field"><label>처리계획 회신일</label><input type="date" name="planAt" value="' + ymd(it.planAt) + '"></div>' +
          '</div>' +
          '<div class="field"><label>공개 요약 <span class="muted small">(처리 현황에 표시 · 신원 추정 가능한 내용 제외)</span></label>' +
            '<textarea name="summary" maxlength="300" placeholder="예: 도서관 앞 우산 대여 확대 요청">' + esc(it.summary) + '</textarea></div>' +
          '<div class="field"><label>학생 답변 <span class="muted small">(본인 조회·처리 현황에 표시)</span></label>' +
            '<textarea name="reply" maxlength="2000">' + esc(it.reply) + '</textarea>' +
            '<button type="button" class="linkish" data-tpl="progress">진행 상황 문구</button> · ' +
            '<button type="button" class="linkish" data-tpl="school">학교 요청 문구</button> · ' +
            '<button type="button" class="linkish" data-tpl="reject">반영 불가 사유 문구</button></div>' +
          '<div class="field"><label class="check"><input type="checkbox" name="publish"' + (it.publish === 'Y' ? ' checked' : '') +
            (it.consent !== 'Y' ? ' disabled' : '') + '><span>처리 현황에 게시' + (it.consent !== 'Y' ? ' (건의자 미동의 — 게시 불가)' : '') + '</span></label></div>' +
          (it.contact ? '<div class="field"><label class="check"><input type="checkbox" name="clearContact"><span>연락처 지금 삭제(답변 전달 후 권장)</span></label></div>' : '') +
          '<div class="field"><label>비고 <span class="muted small">(내부용)</span></label><textarea name="note" maxlength="500">' + esc(it.note) + '</textarea></div>' +
          '<div class="save-row"><button class="btn" type="submit">저장</button><span class="save-msg" aria-live="polite"></span></div>' +
        '</form>' +
      '</div>' +
    '</details>';
  }

  function srcLabel(src) {
    var loc = (window.SITE.LOCATIONS || []).filter(function (l) { return l.src === src; })[0];
    return loc ? loc.name : (src === 'direct' ? '직접 접속' : src || '-');
  }

  var TEMPLATES = {
    progress: '○○부에서 검토 중입니다. ○월 ○일까지 처리 계획을 정해 이곳에 다시 알려 드리겠습니다.',
    school: '회장단이 학교(○○팀)에 ○월 ○일 공식 요청했습니다. ○월 ○일까지 답변을 받기로 했으며, 결과가 나오면 이곳에 다시 알려 드리겠습니다.',
    reject: '검토 결과 이번에는 반영이 어렵습니다. 사유: ○○. 대신 ○○ 방법을 함께 찾아보겠습니다.'
  };

  function bindForm(form) {
    var id = form.closest('details').dataset.id;
    Array.prototype.forEach.call(form.querySelectorAll('[data-tpl]'), function (b) {
      b.onclick = function () {
        var ta = form.elements.reply;
        ta.value = (ta.value ? ta.value + '\n' : '') + TEMPLATES[b.dataset.tpl];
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
        load().then(function () {
          var cur = data && data.items.filter(function (x) { return x.id === id; })[0];
          var st = cur ? cur.status : fields.status;
          var hidden = GH.isDone(st) && $('f-status').value === 'open';
          GH.toast(id + ' 저장했어요 · 상태: ' + st + (hidden ? ' (미완료 목록에서 빠짐)' : ''), 'ok', hidden ? 4000 : 2600);
          var d = document.querySelector('details[data-id="' + id + '"]');
          if (d) d.open = true;
        });
      });
    };
  }

  // ── 시작 ──
  $('f-status').onchange = $('f-cat').onchange = $('f-dept').onchange = function () { quick = ''; render(); };
  $('refresh').onclick = load;
  $('logout').onclick = function () {
    if (token) GH.apiPost('admin_logout', { token: token }).catch(function () { /* 무시 */ });
    setToken(''); data = null; quick = '';
    $('alist').innerHTML = '';
    loginError(''); show('login'); loadRoles();
  };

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
