/* 건의·질문 접수 화면 */
(function () {
  var f = document.getElementById('f');
  var err = document.getElementById('err');
  var send = document.getElementById('send');
  var content = document.getElementById('content');
  var count = document.getElementById('count');
  var shownAt = Date.now();
  var COOLDOWN_MS = 60000;
  var S = window.SITE;

  // 분류·계열 선택지: config.js 기준
  var cats = S.CATEGORIES || [];
  document.getElementById('cats').innerHTML = cats.map(function (c, i) {
    return '<input type="radio" name="category" id="c' + (i + 1) + '" value="' + GH.esc(c.name) + '">' +
      '<label for="c' + (i + 1) + '">' + GH.esc(c.name) + '</label>';
  }).join('');
  // 내용 칸 안내 문구: 고른 유형(건의/질문)에 맞게 바꿈
  var HINTS = {
    '건의': '언제, 어디서, 무엇이 불편했는지 적어 주시면 담당 부서에 더 정확하게 전달할 수 있습니다.',
    '질문': '무엇이 궁금한지 적어 주세요. 관련 일정·장소·대상을 함께 적어 주시면 더 정확하게 답변할 수 있습니다.'
  };
  function setHint() {
    var t = (f.querySelector('input[name="type"]:checked') || {}).value;
    content.placeholder = HINTS[t] || '먼저 위에서 건의인지 질문인지 골라 주세요.';
  }
  f.addEventListener('change', function (e) {
    if (e.target.name === 'type') setHint();
    if (e.target.name !== 'category') return;
    var c = cats.filter(function (x) { return x.name === e.target.value; })[0];
    document.getElementById('cat-hint').textContent = c && c.hint ? c.name + ': ' + c.hint : '';
  });
  var div = document.getElementById('division');
  div.insertAdjacentHTML('beforeend', (S.DIVISIONS || []).map(function (d) {
    return '<option>' + GH.esc(d) + '</option>';
  }).join(''));

  // 주소의 ?type=건의|질문 으로 유형 미리 선택
  var qType = new URLSearchParams(location.search).get('type');
  if (qType === '질문') document.getElementById('t-q').checked = true;
  else if (qType === '건의') document.getElementById('t-s').checked = true;
  setHint();

  if (!GH.apiReady()) {
    document.getElementById('not-ready').innerHTML = GH.notReadyHtml();
    send.disabled = true;
  }

  content.addEventListener('input', function () { count.textContent = content.value.length; });

  // 오류: 안내 문구 표시 + 해당 입력 칸 흔들기
  function showError(msg, target) {
    err.innerHTML = '<div class="notice error">' + GH.esc(msg) + '</div>';
    GH.shake(target || err.firstChild);
    (target || err).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function lastSent() {
    try { return Number(localStorage.getItem('gh_last') || 0); } catch (e) { return 0; }
  }

  f.addEventListener('submit', function (e) {
    e.preventDefault();
    err.innerHTML = '';
    var type = (f.querySelector('input[name="type"]:checked') || {}).value;
    var category = (f.querySelector('input[name="category"]:checked') || {}).value;
    var text = content.value.trim();
    if (!type) return showError('건의인지 질문인지 선택해 주세요.', f.querySelector('.chips.big'));
    if (!category) return showError('분류를 선택해 주세요.', document.getElementById('cats'));
    if (text.length < 5) return showError('내용을 5자 이상 적어 주세요.', content);

    var wait = COOLDOWN_MS - (Date.now() - lastSent());
    if (wait > 0) return showError('연속 접수는 1분 간격으로 가능합니다. ' + Math.ceil(wait / 1000) + '초 후 다시 보내 주세요.');

    GH.btnLoading(send, true, '보내는 중…');
    GH.apiPost('submit', {
      type: type,
      category: category,
      division: div.value,
      content: text,
      contact: document.getElementById('contact').value.trim(),
      consent: document.getElementById('consent').checked ? 'Y' : 'N',
      src: GH.SRC,
      hp: document.getElementById('website').value,
      elapsed: Date.now() - shownAt
    }).catch(function () {
      return { ok: false, error: '네트워크 오류. 인터넷 연결을 확인 후 다시 보내 주세요.' };
    }).then(function (res) {
      GH.btnLoading(send, false);
      if (!res.ok) return showError(res.error || '접수 실패. 잠시 후 다시 시도해 주세요.');
      try { localStorage.setItem('gh_last', String(Date.now())); } catch (e2) { /* 무시 */ }
      GH.addMine({ id: res.id, code: res.code, type: res.type, at: new Date().toISOString() });
      showDone(res);
    });
  });

  function showDone(res) {
    document.getElementById('form-view').classList.add('hidden');
    document.getElementById('done-view').classList.remove('hidden');
    document.getElementById('r-id').textContent = res.id;
    document.getElementById('r-code').textContent = res.code;
    document.getElementById('r-due').textContent = res.type === '질문'
      ? '답변 기한: ' + GH.fmtDateTime(res.dueAt) + '까지'
      : '답변 기한: ' + GH.fmtDate(res.dueAt) + '까지 (결과 또는 진행 상황)';
    document.getElementById('go-lookup').href =
      'board.html?id=' + encodeURIComponent(res.id) + '&code=' + encodeURIComponent(res.code);
    var copyBtn = document.getElementById('copy');
    copyBtn.onclick = function () {
      var t = S.ORG_NAME + ' 접수번호 ' + res.id + ' / 조회 코드 ' + res.code;
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject())
        .then(function () { GH.toast('접수번호와 조회 코드를 복사했어요'); })
        .catch(function () { GH.toast('복사할 수 없어요. 화면을 캡처해 주세요', 'error', 3500); });
    };
    window.scrollTo(0, 0);
    document.getElementById('done-h').focus();
  }
})();
