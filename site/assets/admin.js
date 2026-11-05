/* 운영진 화면: 로그인·목록·상태 변경·회신 작성·공개 설정 */
(function () {
  var esc = GH.esc;
  var KEY_STORE = 'gh_admin_key';
  var key = '';
  var me = '';
  var data = null;
  var quick = ''; // 'over' | 'soon' | 'flag' | ''

  var $ = function (id) { return document.getElementById(id); };

  function getKey() { try { return sessionStorage.getItem(KEY_STORE) || ''; } catch (e) { return key; } }
  function setKey(k) { key = k; try { k ? sessionStorage.setItem(KEY_STORE, k) : sessionStorage.removeItem(KEY_STORE); } catch (e) { /* 무시 */ } }

  function show(view) {
    $('login-view').classList.toggle('hidden', view !== 'login');
    $('main-view').classList.toggle('hidden', view !== 'main');
  }

  function call(action, body) {
    return GH.apiPost(action, Object.assign({ key: key }, body || {}))
      .catch(function () { return { ok: false, error: '네트워크 오류' }; })
      .then(function (res) {
        if (res && res.auth === false) { setKey(''); show('login'); }
        return res;
      });
  }

  // ── 기한 상태: over(초과) / soon(질문 6시간·건의 24시간 이내) / '' ──
  function urgency(it, now) {
    if (it.status === '회신 완료' || !it.dueAt) return '';
    var ms = new Date(it.dueAt) - new Date(now);
    if (ms < 0) return 'over';
    if (ms < (it.type === '질문' ? 6 : 24) * 3600000) return 'soon';
    return '';
  }

  function load() {
    $('alist').innerHTML = '<div class="empty">불러오는 중…</div>';
    return call('admin_list').then(function (res) {
      if (!res.ok) {
        if (res.auth !== false) $('alist').innerHTML = '<div class="notice error">' + esc(res.error) + '</div>';
        return;
      }
      data = res; me = res.name;
      $('who').textContent = me + ' 님';
      render();
    });
  }

  function render() {
    var now = data.now;
    var items = data.items;
    var open = items.filter(function (it) { return it.status !== '회신 완료'; });
    var counts = {
      open: open.length,
      over: open.filter(function (it) { return urgency(it, now) === 'over'; }).length,
      soon: open.filter(function (it) { return urgency(it, now) === 'soon'; }).length,
      flag: items.filter(function (it) { return it.flags && it.publish !== 'Y'; }).length
    };
    $('astats').innerHTML = [
      ['', counts.open, '미완료', ''],
      ['over', counts.over, '기한 초과', 'over'],
      ['soon', counts.soon, '기한 임박', 'soon'],
      ['flag', counts.flag, '검토 필요', '']
    ].map(function (s) {
      return '<button type="button" class="stat ' + s[3] + '" data-q="' + s[0] + '" aria-pressed="' + (quick === s[0]) + '"><b>' + s[1] + '</b><span>' + s[2] + '</span></button>';
    }).join('');
    Array.prototype.forEach.call($('astats').querySelectorAll('button'), function (b) {
      b.onclick = function () { quick = b.dataset.q; if (quick) $('f-status').value = quick === 'flag' ? '' : 'open'; render(); };
    });

    var fs = $('f-status').value, fc = $('f-cat').value, fw = $('f-who').value;
    var list = items.filter(function (it) {
      if (fs === 'open' && it.status === '회신 완료') return false;
      if (fs && fs !== 'open' && it.status !== fs) return false;
      if (fc && it.category !== fc) return false;
      if (fw === 'me' && it.assignee !== me) return false;
      if (fw === 'none' && it.assignee) return false;
      if (quick === 'over' || quick === 'soon') return urgency(it, now) === quick;
      if (quick === 'flag') return it.flags && it.publish !== 'Y';
      return true;
    });
    // 급한 순: 초과 → 임박 → 기한 빠른 순
    var rank = { over: 0, soon: 1, '': 2 };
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
    var due = GH.dueLabel(it, now);
    var o = data.options;
    var srcName = srcLabel(it.src);
    return '<details class="adm ' + u + '" data-id="' + esc(it.id) + '">' +
      '<summary>' +
        '<div class="item-top">' +
          '<span class="item-id">' + esc(it.id) + '</span>' +
          '<span class="badge type-' + esc(it.type) + '">' + esc(it.type) + '</span>' +
          '<span class="badge">' + esc(it.category) + '</span>' +
          '<span class="badge">' + esc(it.status) + '</span>' +
          (due.text ? '<span class="badge ' + due.tone + '">' + esc(due.text) + '</span>' : '') +
          (it.flags ? '<span class="badge flag">' + esc(it.flags) + '</span>' : '') +
          (it.publish === 'Y' ? '<span class="badge done">게시 중</span>' : '') +
        '</div>' +
        '<div class="preview">' + esc(it.content) + '</div>' +
        '<div class="item-meta">' + GH.fmtDateTime(it.createdAt) + ' · 기한 ' + GH.fmtDateTime(it.dueAt) +
          ' · 담당 ' + esc(it.assignee || '미배정') + ' · 경로 ' + esc(srcName) + '</div>' +
      '</summary>' +
      '<div class="body">' +
        '<div class="original">' + esc(it.content) + '</div>' +
        '<p class="small">연락처: ' + (it.contact ? '<b>' + esc(it.contact) + '</b>' : '<span class="muted">없음</span>') +
          ' · 공개 동의: <b>' + (it.consent === 'Y' ? '동의' : '미동의') + '</b>' +
          (it.updatedBy ? ' · 최종 수정 ' + esc(it.updatedBy) + ' ' + GH.fmtDateTime(it.updatedAt) : '') + '</p>' +
        '<form>' +
          '<div class="grid2">' +
            '<div class="field"><label>상태</label><select name="status">' + opts(o.statuses, it.status) + '</select></div>' +
            '<div class="field"><label>담당</label><select name="assignee">' + opts(o.team, it.assignee, '미배정') + '</select></div>' +
            '<div class="field"><label>분류</label><select name="category">' + opts(o.categories, it.category) + '</select></div>' +
            '<div class="field"><label>전달일</label><input type="date" name="forwardedAt" value="' + ymd(it.forwardedAt) + '"></div>' +
          '</div>' +
          '<div class="field"><label>전달처</label><input type="text" name="forwardTo" maxlength="100" placeholder="조교·교수님·학생처·생활관 등" value="' + esc(it.forwardTo) + '"></div>' +
          '<div class="field"><label>공개 요약 <span class="muted small">(보드에 표시 · 신원 추정 가능한 내용 제외)</span></label>' +
            '<textarea name="summary" maxlength="300" placeholder="예: 원예관 2층 정수기 고장 수리 요청">' + esc(it.summary) + '</textarea></div>' +
          '<div class="field"><label>회신 내용 <span class="muted small">(본인 조회·보드에 표시)</span></label>' +
            '<textarea name="reply" maxlength="2000">' + esc(it.reply) + '</textarea>' +
            '<button type="button" class="linkish" data-tpl="progress">진행 상황 문구 넣기</button> · ' +
            '<button type="button" class="linkish" data-tpl="reject">불가 사유 문구 넣기</button></div>' +
          '<div class="field"><label class="check"><input type="checkbox" name="publish"' + (it.publish === 'Y' ? ' checked' : '') +
            (it.consent !== 'Y' ? ' disabled' : '') + '><span>처리 현황 보드에 게시' + (it.consent !== 'Y' ? ' (건의자 미동의 — 게시 불가)' : '') + '</span></label></div>' +
          (it.contact ? '<div class="field"><label class="check"><input type="checkbox" name="clearContact"><span>연락처 지금 삭제(회신 완료 후 권장)</span></label></div>' : '') +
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
    progress: '○○(전달처)에 ○월 ○일 전달했습니다. ○월 ○일까지 답변을 받기로 했으며, 결과가 나오면 이곳에 다시 알려 드리겠습니다.',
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
        assignee: el.assignee.value,
        category: el.category.value,
        forwardedAt: el.forwardedAt.value,
        forwardTo: el.forwardTo.value,
        summary: el.summary.value,
        reply: el.reply.value,
        note: el.note.value
      };
      if (!el.publish.disabled) fields.publish = el.publish.checked ? 'Y' : 'N';
      if (el.clearContact && el.clearContact.checked) fields.clearContact = true;
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true; msg.textContent = '저장 중…'; msg.style.color = '';
      call('admin_update', { id: id, fields: fields }).then(function (res) {
        btn.disabled = false;
        if (!res.ok) { msg.textContent = res.error || '저장 실패'; msg.style.color = 'var(--over)'; return; }
        msg.textContent = '저장됨';
        var st = fields.status;
        $('flash').innerHTML = '<div class="notice ok">' + esc(id) + ' 저장됨 · 상태: ' + esc(st) +
          (st === '회신 완료' && $('f-status').value === 'open' ? ' (미완료 목록에서 빠짐 — 상태 필터 \'전체\'에서 확인)' : '') + '</div>';
        load().then(function () {
          var d = document.querySelector('details[data-id="' + id + '"]');
          if (d) d.open = true;
        });
      });
    };
  }

  // ── 시작 ──
  $('f-status').onchange = $('f-cat').onchange = $('f-who').onchange = function () { quick = ''; render(); };
  $('refresh').onclick = load;
  $('logout').onclick = function () { setKey(''); data = null; show('login'); };
  $('login').onsubmit = function (e) {
    e.preventDefault();
    key = $('key').value.trim();
    $('login-err').innerHTML = '';
    call('admin_login').then(function (res) {
      if (!res.ok) { $('login-err').innerHTML = '<div class="notice error">' + esc(res.error) + '</div>'; show('login'); return; }
      setKey(key); $('key').value = '';
      show('main'); load();
    });
  };

  if (!GH.apiReady()) {
    show('login');
    $('login').insertAdjacentHTML('beforebegin', GH.notReadyHtml());
    return;
  }
  key = getKey();
  if (key) { show('main'); load(); } else show('login');
})();
