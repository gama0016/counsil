/**
 * 연암대학교 총학생회 홈페이지 — Apps Script 백엔드
 *
 * - 저장소: 구글 시트 '사이트 대장' 탭(건의·질문 1건 1행), '공지' 탭(홍보부가 직접 작성)
 * - 공개 API: 접수(submit), 접수번호 조회(lookup, 조회 코드 필수·본인만), 공지(notices)
 * - 처리 현황 공개 보드 없음: 접수 건·통계는 학생에게 공개하지 않음(본인 조회만)
 * - 관리자 API: 로그인·접수 목록·수정, 공지 목록·작성·수정(관리자 비밀번호로 로그인한 사람만)
 * - 처리 기준: 총학생회 운영 시스템 총괄 매뉴얼·소통부 업무 매뉴얼
 *     질문 48시간 안 답변 / 건의 접수 +3일 담당 부서 이관 → 이관 +7일 처리 계획 → 회신 +2일 학생 답변
 * - 개인정보: 이름·학번·IP·기기 정보 미수집(Apps Script는 IP를 전달받지 않음)
 *
 * 최초 1회: setup() 실행 → 스크립트 속성 ADMIN_PASSWORD 저장 → checkAdminPassword() 실행 → 웹 앱 배포
 * 관리자 비밀번호는 코드·저장소·사이트에 적지 않음(Apps Script '프로젝트 설정 → 스크립트 속성'에만 저장)
 * 자세한 순서: README.md '배포' 항목
 */

// ─────────────────────────────────────────────
// 설정
// ─────────────────────────────────────────────
var CONFIG = {
  SHEET_NAME: '사이트 대장',
  NOTICE_SHEET_NAME: '공지',
  TZ: 'Asia/Seoul',

  // 담당(이관) 부서 — 총괄 매뉴얼 1장 조직
  DEPARTMENTS: ['회장단', '운영부', '기획부', '총무부', '홍보부', '소통부', '대외협력부', '복지부'],

  // 관리자 로그인 때 고르는 직책 → '최종 수정자' 기록·'내 부서' 필터 기준(비밀번호는 모두 같은 공용 1개)
  ADMINS: [
    { name: '회장',       dept: '회장단' },
    { name: '부회장',     dept: '회장단' },
    { name: '운영부장',   dept: '운영부' },
    { name: '기획부장',   dept: '기획부' },
    { name: '총무부장',   dept: '총무부' },
    { name: '홍보부장',   dept: '홍보부' },
    { name: '소통부장',   dept: '소통부' },
    { name: '대외협력부장', dept: '대외협력부' },
    { name: '복지부장',   dept: '복지부' }
  ],

  TYPES: ['건의', '질문'],
  // 분류 — 건의사항 대장 기준(복지/제휴/행사/시설/학사/기타)
  CATEGORIES: ['복지', '제휴', '행사', '시설', '학사', '기타'],
  // 분류별 기본 이관 부서(소통부 매뉴얼 4장). 운영진 화면에 '추천'으로만 표시
  ROUTING: { '복지': '복지부', '제휴': '대외협력부', '행사': '기획부', '시설': '회장단', '학사': '회장단', '기타': '운영부' },
  // 계열(선택 입력). 비워 두면 선택 안 함
  DIVISIONS: ['스마트원예계열', '스마트축산계열', '동물보호계열'],

  STATUSES: ['접수', '이관', '처리 중', '답변 완료', '반영 불가'],
  DONE: ['답변 완료', '반영 불가'],

  CONTENT_MIN: 5,
  CONTENT_MAX: 2000,
  CONTACT_MAX: 100,
  REPLY_MAX: 2000,
  MIN_FILL_MS: 3000,            // 화면 표시 후 3초 이내 제출 = 자동 제출로 판단
  GLOBAL_LIMIT: 40,             // 전체 접수 10분당 최대 40건(도배 방지)
  GLOBAL_WINDOW_S: 600,
  DUP_WINDOW_S: 1800,           // 같은 내용 30분 내 재접수 차단
  LOOKUP_FAIL_LIMIT: 10,        // 접수번호별 조회 코드 10회 실패 시 10분 잠금
  LOOKUP_FAIL_WINDOW_S: 600,
  CONTACT_RETENTION_DAYS: 14,   // 답변 후 연락처 자동 삭제
  QUESTION_HOURS: 48,           // 질문: 48시간 안 답변(소통부 매뉴얼 '48시간 원칙')
  TRANSFER_DAYS: 3,             // 건의: 접수 +3일 안 담당 부서 이관
  PLAN_DAYS: 7,                 // 건의: 이관 +7일 안 처리 계획 회신
  ANSWER_DAYS: 2,               // 건의: 회신 +2일 안 학생 답변
  SUGGESTION_DAYS: 12,          // 건의 답변 기한 = 3 + 7 + 2
  NOTICE_LIMIT: 50,
  NOTICE_TITLE_MAX: 120,
  NOTICE_BODY_MAX: 5000,
  ADMIN_PW_MIN: 8,              // 관리자 비밀번호 최소 길이(짧으면 로그인 막음)
  ADMIN_SESSION_S: 21600        // 로그인 유지 6시간(마지막 사용 기준, Apps Script 캐시 최대값)
};

// 시트 열 정의(순서 = 시트 열 순서). 읽기는 머리글 이름 기준이라 열 순서가 바뀌어도 동작.
// setup()은 이 순서로 서식·검증을 걸기 때문에 쓰지 않는 열도 지우지 않음
var COLUMNS = [
  { key: 'id',            header: '접수번호',            text: true,  width: 90 },
  { key: 'createdAt',     header: '접수일시',            date: true,  width: 130 },
  { key: 'type',          header: '유형',                             width: 50 },
  { key: 'category',      header: '분류',                             width: 60 },
  { key: 'division',      header: '계열(선택)',                       width: 110 },
  { key: 'src',           header: '유입 경로',           text: true,  width: 80 },
  { key: 'content',       header: '내용(원문·비공개)',   text: true,  width: 320 },
  { key: 'contact',       header: '연락처(선택·비공개)', text: true,  width: 130 },
  { key: 'consent',       header: '공개 동의',                        width: 70 }, // 사용 안 함(현황 보드 삭제). 기존 시트 열 위치 유지용
  { key: 'status',        header: '상태',                             width: 80 },
  { key: 'dept',          header: '이관 부서',                        width: 90 },
  { key: 'transferredAt', header: '이관일',              day: true,   width: 90 },
  { key: 'planAt',        header: '처리계획 회신일',     day: true,   width: 110 },
  { key: 'forwardTo',     header: '학교·외부 전달처',    text: true,  width: 110 },
  { key: 'dueAt',         header: '답변 기한',           date: true,  width: 130 },
  { key: 'summary',       header: '공개 요약',           text: true,  width: 240 }, // 사용 안 함(현황 보드 삭제). 기존 시트 열 위치 유지용
  { key: 'reply',         header: '학생 답변',           text: true,  width: 280 },
  { key: 'repliedAt',     header: '답변일',              date: true,  width: 130 },
  { key: 'publish',       header: '게시(Y/N)',                        width: 70 }, // 사용 안 함(현황 보드 삭제). 기존 시트 열 위치 유지용
  { key: 'flags',         header: '자동 검토 표시',      text: true,  width: 140 },
  { key: 'note',          header: '비고(내부)',          text: true,  width: 160 },
  { key: 'code',          header: '조회 코드',           text: true,  width: 80 },
  { key: 'updatedBy',     header: '최종 수정자',                      width: 90 },
  { key: 'updatedAt',     header: '최종 수정일시',       date: true,  width: 130 }
];

// 공지 탭(관리자 화면 '공지사항' 또는 시트에서 직접 작성). 게시=Y + 게시일이 지난 글만 홈페이지에 표시
// 글 주소(notices.html#n5)가 시트 행 번호 기준이라 행 삭제·정렬 대신 게시(Y/N) = N으로 내림
var NOTICE_COLUMNS = [
  { key: 'date',    header: '게시일',         day: true,  width: 100 },
  { key: 'kind',    header: '구분',                       width: 80 },
  { key: 'title',   header: '제목',           text: true, width: 260 },
  { key: 'body',    header: '내용',           text: true, width: 420 },
  { key: 'link',    header: '링크(선택)',     text: true, width: 200 },
  { key: 'publish', header: '게시(Y/N)',                  width: 70 },
  { key: 'pin',     header: '상단 고정(Y/N)',             width: 90 },
  { key: 'author',  header: '작성 부서',                  width: 90 },
  // 관리자 화면에서 저장할 때 자동 기록(예전 시트에는 첫 저장 때 오른쪽 끝에 열 추가)
  { key: 'updatedBy', header: '최종 수정자',              width: 90 },
  { key: 'updatedAt', header: '최종 수정일시', date: true, width: 130 }
];
var NOTICE_KINDS = ['공지', '행사', '복지', '제휴', '결과 보고'];

// ─────────────────────────────────────────────
// 진입점
// ─────────────────────────────────────────────
function doGet(e) {
  var p = (e && e.parameter) || {};
  return handle_(p.action || 'ping', p);
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: '요청 형식 오류' });
  }
  return handle_(body.action || '', body);
}

function handle_(action, p) {
  try {
    switch (action) {
      case 'ping':         return json_({ ok: true, now: iso_(new Date()) });
      case 'notices':      return json_(apiNotices_(p));
      case 'lookup':       return json_(apiLookup_(p));
      case 'submit':       return json_(apiSubmit_(p));
      case 'admin_roles':  return json_({ ok: true, roles: CONFIG.ADMINS.map(function (a) { return a.name; }) });
      case 'admin_login':  return json_(apiAdminLogin_(p));
      case 'admin_logout': return json_(apiAdminLogout_(p));
      case 'admin_me':     return json_(withAdmin_(p, function (a) { return { ok: true, name: a.name, dept: a.dept }; }));
      case 'admin_list':   return json_(withAdmin_(p, function (a) { return apiAdminList_(a); }));
      case 'admin_update': return json_(withAdmin_(p, function (a) { return apiAdminUpdate_(a, p); }));
      case 'admin_notices':     return json_(withAdmin_(p, function () { return apiAdminNotices_(); }));
      case 'admin_notice_save': return json_(withAdmin_(p, function (a) { return apiAdminNoticeSave_(a, p); }));
      default:             return json_({ ok: false, error: '알 수 없는 요청' });
    }
  } catch (err) {
    console.error(err && err.stack || err);
    return json_({ ok: false, error: '일시적 오류. 잠시 후 다시 시도해 주세요.' });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ─────────────────────────────────────────────
// 공개 API
// ─────────────────────────────────────────────
function apiSubmit_(p) {
  // 1) 자동 제출 차단: 숨김 필드(hp)가 채워졌거나, 화면 표시 후 너무 빨리 제출
  if (p.hp) return { ok: false, error: '접수할 수 없는 요청' };
  var elapsed = Number(p.elapsed || 0);
  if (!(elapsed >= CONFIG.MIN_FILL_MS)) return { ok: false, error: '조금 천천히 작성 후 다시 제출해 주세요.' };

  // 2) 입력 검증
  var type = String(p.type || '');
  var category = String(p.category || '');
  var division = String(p.division || '');
  var content = cleanText_(p.content, CONFIG.CONTENT_MAX + 1);
  var contact = cleanText_(p.contact, CONFIG.CONTACT_MAX + 1).replace(/\n/g, ' ');
  var src = String(p.src || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20) || 'direct';

  if (CONFIG.TYPES.indexOf(type) < 0) return { ok: false, error: '유형을 선택해 주세요.' };
  if (CONFIG.CATEGORIES.indexOf(category) < 0) return { ok: false, error: '분류를 선택해 주세요.' };
  if (division && CONFIG.DIVISIONS.indexOf(division) < 0) return { ok: false, error: '계열 값을 다시 선택해 주세요.' };
  if (content.length < CONFIG.CONTENT_MIN) return { ok: false, error: '내용을 ' + CONFIG.CONTENT_MIN + '자 이상 적어 주세요.' };
  if (content.length > CONFIG.CONTENT_MAX) return { ok: false, error: '내용은 ' + CONFIG.CONTENT_MAX + '자 이하로 적어 주세요.' };
  if (contact.length > CONFIG.CONTACT_MAX) return { ok: false, error: '연락처는 ' + CONFIG.CONTACT_MAX + '자 이하로 적어 주세요.' };

  // 3) 도배 방지: 전체 접수량 제한 + 같은 내용 재접수 차단
  var cache = CacheService.getScriptCache();
  var dupKey = 'dup:' + hash_(type + '|' + content);
  if (cache.get(dupKey)) return { ok: false, error: '같은 내용이 이미 접수됨. 내 접수 확인에서 접수번호로 처리 상태를 확인해 주세요.' };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var bucket = 'rate:' + Math.floor(Date.now() / 1000 / CONFIG.GLOBAL_WINDOW_S);
    var count = Number(cache.get(bucket) || 0);
    if (count >= CONFIG.GLOBAL_LIMIT) return { ok: false, error: '접수가 몰리고 있음. 10분 후 다시 시도해 주세요.' };
    cache.put(bucket, String(count + 1), CONFIG.GLOBAL_WINDOW_S + 60);

    var sheet = getSheet_();
    var now = new Date();
    var id = nextId_(sheet, now);
    var code = randomCode_(5);
    var row = {
      id: id,
      createdAt: now,
      type: type,
      category: category,
      division: division,
      src: src,
      content: content,
      contact: contact,
      status: '접수',
      dueAt: computeDue_(type, now),
      publish: 'N',
      flags: detectFlags_(content + ' ' + contact).join(', '),
      code: code,
      updatedBy: '자동',
      updatedAt: now
    };
    appendRow_(sheet, row);
    cache.put(dupKey, '1', CONFIG.DUP_WINDOW_S);

    return { ok: true, id: id, code: code, type: type, dueAt: iso_(row.dueAt) };
  } finally {
    lock.releaseLock();
  }
}

function isDone_(status) { return CONFIG.DONE.indexOf(status) >= 0; }

function apiLookup_(p) {
  var id = String(p.id || '').trim();
  var code = String(p.code || '').trim().toUpperCase();
  if (!/^\d{6}-\d{2,3}$/.test(id)) return { ok: false, error: '접수번호 형식: 270302-01' };

  var cache = CacheService.getScriptCache();
  var failKey = 'lookupfail:' + id;
  var fails = Number(cache.get(failKey) || 0);

  var rows = readRows_(getSheet_());
  var r = null;
  for (var i = 0; i < rows.length; i++) if (rows[i].id === id) { r = rows[i]; break; }
  if (!r) return { ok: false, error: '해당 접수번호 없음' };

  // 조회 코드 필수: 본인만 상태·답변 확인(원문·연락처는 미반환)
  if (!code) return { ok: false, error: '접수 시 받은 조회 코드를 함께 입력해 주세요.' };
  if (fails >= CONFIG.LOOKUP_FAIL_LIMIT) return { ok: false, error: '조회 시도 초과. 10분 후 다시 시도해 주세요.' };
  if (code !== String(r.code)) {
    cache.put(failKey, String(fails + 1), CONFIG.LOOKUP_FAIL_WINDOW_S);
    return { ok: false, error: '조회 코드 불일치' };
  }
  return { ok: true, item: ownerView_(r) };
}

function ownerView_(r) {
  return {
    id: r.id,
    type: r.type,
    category: r.category,
    status: r.status,
    dept: String(r.dept || ''),
    reply: String(r.reply || ''),
    createdAt: iso_(r.createdAt),
    dueAt: iso_(r.dueAt),
    transferredAt: iso_(r.transferredAt),
    repliedAt: iso_(r.repliedAt)
  };
}

// 공지: 게시=Y, 제목 있음, 게시일이 오늘 이전(예약 게시 가능). 고정 글 먼저, 최신순
function apiNotices_(p) {
  var sheet = getNoticeSheet_();
  var last = sheet.getLastRow();
  if (last < 2) return { ok: true, items: [] };
  var map = headerMap_(sheet, NOTICE_COLUMNS);
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var now = Date.now();
  var items = [];
  values.forEach(function (v, i) {
    var r = rowToObj_(v, map);
    var title = String(r.title || '').trim();
    if (String(r.publish).toUpperCase() !== 'Y' || !title) return;
    var date = r.date instanceof Date ? r.date : null;
    if (date && date.getTime() > now) return;
    var link = String(r.link || '').trim();
    items.push({
      id: 'n' + (i + 2),
      date: iso_(date),
      kind: NOTICE_KINDS.indexOf(String(r.kind)) >= 0 ? String(r.kind) : '공지',
      title: title.slice(0, 120),
      body: String(r.body || '').slice(0, 5000),
      link: /^https:\/\/[^\s"'<>]+$/.test(link) ? link : '',
      pin: String(r.pin).toUpperCase() === 'Y'
    });
  });
  items.sort(function (a, b) {
    if (a.pin !== b.pin) return a.pin ? -1 : 1;
    return a.date < b.date ? 1 : -1;
  });
  var limit = Math.min(Number(p && p.limit) || CONFIG.NOTICE_LIMIT, CONFIG.NOTICE_LIMIT);
  return { ok: true, items: items.slice(0, limit) };
}

// ─────────────────────────────────────────────
// 관리자 API
// ─────────────────────────────────────────────
// 관리자 인증
// - 공용 비밀번호 1개: 스크립트 속성 ADMIN_PASSWORD(서버에서만 비교 → 사이트 JS·저장소에 비밀번호 없음)
// - 로그인 성공 → 64자 무작위 세션 토큰 발급(서버 캐시 6시간, 사용할 때마다 연장). 브라우저는 토큰만 보관
// - 틀린 횟수로 잠그지 않음(남이 일부러 틀려 운영진 로그인을 막는 것 방지) → 비밀번호를 길게 정할 것
// - 비밀번호를 바꾸면 기존 로그인 전부 즉시 해제
function adminPassword_() {
  return String(PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD') || '').trim();
}

function digest_(s) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function sameText_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function apiAdminLogin_(p) {
  var stored = adminPassword_();
  if (stored.length < CONFIG.ADMIN_PW_MIN) {
    return { ok: false, error: '관리자 비밀번호가 아직 설정되지 않았습니다. 소통부에 문의해 주세요.' };
  }
  var role = CONFIG.ADMINS.filter(function (a) { return a.name === String(p.role || ''); })[0];
  if (!role) return { ok: false, error: '직책을 선택해 주세요.' };

  var input = String(p.password || '').trim();
  if (!input || input.length > 200 || !sameText_(digest_(input), digest_(stored))) {
    return { ok: false, error: '비밀번호가 맞지 않습니다.' };
  }

  var cache = CacheService.getScriptCache();
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase();
  var session = { name: role.name, dept: role.dept, pv: digest_(stored).slice(0, 16) };
  cache.put('adm_s:' + token, JSON.stringify(session), CONFIG.ADMIN_SESSION_S);
  return { ok: true, token: token, name: role.name, dept: role.dept };
}

function apiAdminLogout_(p) {
  var token = String(p.token || '');
  if (/^[0-9a-f]{64}$/.test(token)) CacheService.getScriptCache().remove('adm_s:' + token);
  return { ok: true };
}

function withAdmin_(p, fn) {
  var admin = sessionOf_(String(p.token || ''));
  if (!admin) return { ok: false, auth: false, error: '로그인 시간이 지났습니다. 다시 로그인해 주세요.' };
  return fn(admin);
}

function sessionOf_(token) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  var cache = CacheService.getScriptCache();
  var raw = cache.get('adm_s:' + token);
  if (!raw) return null;
  var s;
  try { s = JSON.parse(raw); } catch (e) { return null; }
  var stored = adminPassword_();
  if (!stored || s.pv !== digest_(stored).slice(0, 16)) { // 비밀번호가 바뀌면 기존 로그인 무효
    cache.remove('adm_s:' + token);
    return null;
  }
  cache.put('adm_s:' + token, raw, CONFIG.ADMIN_SESSION_S); // 사용할 때마다 6시간 연장
  return { name: s.name, dept: s.dept };
}

function apiAdminList_(admin) {
  var rows = readRows_(getSheet_());
  var items = rows.map(function (r) {
    var created = r.createdAt instanceof Date ? r.createdAt.getTime() : 0;
    var transferred = r.transferredAt instanceof Date ? r.transferredAt.getTime() : 0;
    return {
      id: r.id, createdAt: iso_(r.createdAt), type: r.type, category: r.category,
      division: String(r.division || ''), src: r.src,
      content: String(r.content || ''), contact: String(r.contact || ''),
      status: r.status, dept: String(r.dept || ''),
      transferredAt: iso_(r.transferredAt), planAt: iso_(r.planAt),
      forwardTo: String(r.forwardTo || ''),
      dueAt: iso_(r.dueAt),
      reply: String(r.reply || ''), repliedAt: iso_(r.repliedAt),
      flags: String(r.flags || ''), note: String(r.note || ''),
      updatedBy: r.updatedBy, updatedAt: iso_(r.updatedAt),
      // 단계별 기한(계산값): 이관 = 접수 +3일, 처리 계획 회신 = 이관 +7일
      transferDue: r.type === '건의' && created ? iso_(new Date(created + CONFIG.TRANSFER_DAYS * 86400000)) : '',
      planDue: r.type === '건의' && transferred ? iso_(new Date(transferred + CONFIG.PLAN_DAYS * 86400000)) : ''
    };
  });
  items.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  return {
    ok: true, name: admin.name, dept: admin.dept, items: items, now: iso_(new Date()),
    options: {
      departments: CONFIG.DEPARTMENTS, statuses: CONFIG.STATUSES, done: CONFIG.DONE,
      categories: CONFIG.CATEGORIES, types: CONFIG.TYPES, routing: CONFIG.ROUTING
    }
  };
}

function apiAdminUpdate_(admin, p) {
  var id = String(p.id || '');
  var f = p.fields || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = getSheet_();
    var map = headerMap_(sheet);
    var rowIndex = findRowIndex_(sheet, map, id);
    if (rowIndex < 0) return { ok: false, error: '해당 접수번호 없음' };

    var cur = rowToObj_(sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getValues()[0], map);
    var next = {};
    var today = startOfDay_(new Date());

    if (f.status !== undefined) {
      if (CONFIG.STATUSES.indexOf(f.status) < 0) return { ok: false, error: '상태 값 오류' };
      next.status = f.status;
    }
    if (f.dept !== undefined) {
      if (f.dept !== '' && CONFIG.DEPARTMENTS.indexOf(f.dept) < 0) return { ok: false, error: '이관 부서 값 오류' };
      next.dept = f.dept;
      // 접수 상태에서 부서 지정 = 이관
      if (f.dept && (next.status || cur.status) === '접수') next.status = '이관';
    }
    if (f.category !== undefined) {
      if (CONFIG.CATEGORIES.indexOf(f.category) < 0) return { ok: false, error: '분류 값 오류' };
      next.category = f.category;
    }
    var dates = { transferredAt: '이관일', planAt: '처리계획 회신일' };
    for (var dk in dates) {
      if (f[dk] === undefined) continue;
      if (f[dk] === '') { next[dk] = ''; continue; }
      var d = parseYmd_(f[dk]);
      if (!d) return { ok: false, error: dates[dk] + ' 형식 오류(YYYY-MM-DD)' };
      next[dk] = d;
    }
    if (f.forwardTo !== undefined) next.forwardTo = cleanText_(f.forwardTo, 100);
    if (f.reply !== undefined) {
      next.reply = cleanText_(f.reply, CONFIG.REPLY_MAX + 1);
      if (next.reply.length > CONFIG.REPLY_MAX) return { ok: false, error: '답변은 ' + CONFIG.REPLY_MAX + '자 이하' };
    }
    if (f.note !== undefined) next.note = cleanText_(f.note, 500);
    if (f.clearContact === true) next.contact = '';

    var merged = {};
    for (var k in cur) merged[k] = cur[k];
    for (var k2 in next) merged[k2] = next[k2];

    // 규칙 검사
    if ((merged.status === '이관' || merged.status === '처리 중') && !merged.dept) {
      return { ok: false, error: '이관 부서 지정 필요' };
    }
    if (isDone_(merged.status) && !String(merged.reply || '').trim()) {
      return { ok: false, error: merged.status === '반영 불가' ? '반영 불가도 사유를 학생 답변에 작성 필요' : '답변 완료 전 학생 답변 작성 필요' };
    }
    // 날짜 자동 기록(직접 입력한 값이 있으면 그 값 유지)
    if (merged.dept && merged.status !== '접수' && !(merged.transferredAt instanceof Date)) next.transferredAt = today;
    if (merged.status === '처리 중' && !(merged.planAt instanceof Date)) next.planAt = today;
    if (isDone_(merged.status) && !(cur.repliedAt instanceof Date)) next.repliedAt = new Date();
    if (!isDone_(merged.status) && isDone_(cur.status)) next.repliedAt = '';

    next.updatedBy = admin.name;
    next.updatedAt = new Date();

    for (var key in next) {
      var col = map[key];
      if (!col) continue;
      sheet.getRange(rowIndex, col).setValue(cellValue_(next[key]));
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// ─────────────────────────────────────────────
// 관리자 API — 공지
// ─────────────────────────────────────────────
// 글 번호 = 'n' + 시트 행 번호(공개 화면 notices.html#n5와 같은 값)
// ver = 불러올 때의 내용 지문. 저장 때 시트 내용이 그 사이 바뀌었으면(다른 운영진·시트 직접 수정) 덮어쓰지 않음
function noticeVer_(r) {
  return hash_(JSON.stringify(NOTICE_COLUMNS.map(function (c) {
    var v = r[c.key];
    if (v instanceof Date) return v.getTime();
    return v === undefined || v === null ? '' : String(v);
  })));
}

function noticeAdminView_(r, row) {
  return {
    id: 'n' + row,
    date: iso_(r.date),
    kind: String(r.kind || ''),
    title: String(r.title || ''),
    body: String(r.body || ''),
    link: String(r.link || ''),
    publish: String(r.publish).toUpperCase() === 'Y' ? 'Y' : 'N',
    pin: String(r.pin).toUpperCase() === 'Y' ? 'Y' : 'N',
    author: String(r.author || ''),
    updatedBy: String(r.updatedBy || ''),
    updatedAt: iso_(r.updatedAt),
    ver: noticeVer_(r)
  };
}

// 게시 안 한 글·예약 글까지 모두(빈 줄 제외)
function apiAdminNotices_() {
  var sheet = getNoticeSheet_();
  var map = headerMap_(sheet, NOTICE_COLUMNS);
  var last = sheet.getLastRow();
  var items = [];
  if (last >= 2) {
    sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues().forEach(function (v, i) {
      var r = rowToObj_(v, map);
      if (!String(r.title || '').trim() && !String(r.body || '').trim()) return;
      items.push(noticeAdminView_(r, i + 2));
    });
  }
  return {
    ok: true, items: items, now: iso_(new Date()),
    options: { kinds: NOTICE_KINDS, departments: CONFIG.DEPARTMENTS }
  };
}

// 새 글(id 없음) 또는 수정(id + ver). 행 삭제 없음 — 내릴 때는 publish = 'N'
function apiAdminNoticeSave_(admin, p) {
  var f = p.fields || {};
  var title = cleanText_(f.title, CONFIG.NOTICE_TITLE_MAX + 1).replace(/\s*\n\s*/g, ' ');
  var body = cleanText_(f.body, CONFIG.NOTICE_BODY_MAX + 1);
  var link = cleanText_(f.link, 501);
  var kind = String(f.kind || '');
  var author = String(f.author || '') || admin.dept;
  var date = parseYmd_(f.date);

  if (!title) return { ok: false, error: '제목을 입력해 주세요.' };
  if (title.length > CONFIG.NOTICE_TITLE_MAX) return { ok: false, error: '제목은 ' + CONFIG.NOTICE_TITLE_MAX + '자 이하로 적어 주세요.' };
  if (body.length > CONFIG.NOTICE_BODY_MAX) return { ok: false, error: '내용은 ' + CONFIG.NOTICE_BODY_MAX + '자 이하로 적어 주세요.' };
  if (NOTICE_KINDS.indexOf(kind) < 0) return { ok: false, error: '구분을 선택해 주세요.' };
  if (CONFIG.DEPARTMENTS.indexOf(author) < 0) return { ok: false, error: '작성 부서 값 오류' };
  if (!date) return { ok: false, error: '게시일 형식 오류(YYYY-MM-DD)' };
  if (link && !/^https:\/\/[^\s"'<>]+$/.test(link)) return { ok: false, error: '링크는 https://로 시작하는 주소만 넣을 수 있습니다.' };

  var next = {
    date: date, kind: kind, title: title, body: body, link: link,
    publish: f.publish === 'Y' ? 'Y' : 'N', pin: f.pin === 'Y' ? 'Y' : 'N', author: author,
    updatedBy: admin.name, updatedAt: new Date()
  };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = getNoticeSheet_();
    ensureHeaders_(sheet, NOTICE_COLUMNS);
    var map = headerMap_(sheet, NOTICE_COLUMNS);
    var width = sheet.getLastColumn();
    var key;

    if (p.id) {
      var m = /^n(\d+)$/.exec(String(p.id));
      var row = m ? Number(m[1]) : 0;
      if (row < 2 || row > sheet.getLastRow()) return { ok: false, error: '해당 공지를 찾지 못했습니다. 새로고침해 주세요.' };
      var cur = rowToObj_(sheet.getRange(row, 1, 1, width).getValues()[0], map);
      if (noticeVer_(cur) !== String(p.ver || '')) {
        return { ok: false, conflict: true, error: '그 사이 다른 곳에서 이 공지가 수정됐습니다. 새로고침 후 다시 수정해 주세요.' };
      }
      // 바뀐 칸만 기록(시트에 따로 넣은 수식·열은 건드리지 않음)
      for (key in next) if (map[key]) sheet.getRange(row, map[key]).setValue(cellValue_(next[key]));
      return { ok: true, id: 'n' + row };
    }

    var line = [];
    for (var i = 0; i < width; i++) line.push('');
    for (key in next) if (map[key]) line[map[key] - 1] = cellValue_(next[key]);
    var newRow = sheet.getLastRow() + 1;
    sheet.getRange(newRow, 1, 1, width).setValues([line]);
    return { ok: true, id: 'n' + newRow };
  } finally {
    lock.releaseLock();
  }
}

// ─────────────────────────────────────────────
// 시트 입출력
// ─────────────────────────────────────────────
function spreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('스프레드시트 미지정: 스크립트 속성 SHEET_ID 설정 필요');
  return ss;
}

function sheetOf_(name, cols) {
  var ss = spreadsheet_();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, 1, cols.length).setValues([cols.map(function (c) { return c.header; })]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// 예전에 만든 시트에 없는 머리글을 오른쪽 끝에 추가(기존 열 위치·내용은 그대로)
function ensureHeaders_(sheet, cols) {
  var lastCol = sheet.getLastColumn();
  var have = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
  var missing = cols.filter(function (c) { return have.indexOf(c.header) < 0; }).map(function (c) { return c.header; });
  if (missing.length) sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
}

function getSheet_() { return sheetOf_(CONFIG.SHEET_NAME, COLUMNS); }
function getNoticeSheet_() { return sheetOf_(CONFIG.NOTICE_SHEET_NAME, NOTICE_COLUMNS); }

function headerMap_(sheet, cols) {
  cols = cols || COLUMNS;
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var byHeader = {};
  headers.forEach(function (h, i) { byHeader[String(h).trim()] = i + 1; });
  var map = {};
  cols.forEach(function (c) { if (byHeader[c.header]) map[c.key] = byHeader[c.header]; });
  return map;
}

function rowToObj_(values, map) {
  var o = {};
  for (var k in map) o[k] = values[map[k] - 1];
  if (o.id !== undefined) o.id = String(o.id);
  return o;
}

function readRows_(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var map = headerMap_(sheet);
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  return values
    .map(function (v) { return rowToObj_(v, map); })
    .filter(function (r) { return r.id && r.id !== 'undefined'; });
}

function findRowIndex_(sheet, map, id) {
  var last = sheet.getLastRow();
  if (last < 2 || !map.id) return -1;
  var ids = sheet.getRange(2, map.id, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return -1;
}

function appendRow_(sheet, obj) {
  var map = headerMap_(sheet);
  var width = sheet.getLastColumn();
  var row = [];
  for (var i = 0; i < width; i++) row.push('');
  for (var k in obj) if (map[k]) row[map[k] - 1] = cellValue_(obj[k]);
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, width).setValues([row]);
}

// 수식 주입 방지: =, +, -, @ 로 시작하는 문자열은 앞에 ' 추가(시트에서 글자로 저장)
function cellValue_(v) {
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

function nextId_(sheet, now) {
  var prefix = Utilities.formatDate(now, CONFIG.TZ, 'yyMMdd') + '-';
  var map = headerMap_(sheet);
  var last = sheet.getLastRow();
  var max = 0;
  if (last >= 2 && map.id) {
    var ids = sheet.getRange(2, map.id, last - 1, 1).getValues();
    ids.forEach(function (r) {
      var s = String(r[0]);
      if (s.indexOf(prefix) === 0) max = Math.max(max, Number(s.slice(prefix.length)) || 0);
    });
  }
  var n = max + 1;
  return prefix + (n < 10 ? '0' + n : String(n));
}

// ─────────────────────────────────────────────
// 계산·검증 도우미
// ─────────────────────────────────────────────
// 질문: 접수 +48시간 / 건의: 접수 +12일(이관 3일 + 처리 계획 7일 + 학생 답변 2일)
function computeDue_(type, created) {
  if (type === '건의') return new Date(created.getTime() + CONFIG.SUGGESTION_DAYS * 86400000);
  return new Date(created.getTime() + CONFIG.QUESTION_HOURS * 3600000);
}

function startOfDay_(d) {
  return new Date(Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd') + 'T00:00:00+09:00');
}

function parseYmd_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return null;
  var d = new Date(s + 'T00:00:00+09:00');
  return isNaN(d.getTime()) ? null : d;
}

function iso_(v) {
  return v instanceof Date && !isNaN(v.getTime()) ? v.toISOString() : '';
}

function cleanText_(v, max) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}

// 개인정보·비방 의심 표시(자동 차단 아님 — 관리자 검토용)
function detectFlags_(text) {
  var flags = [];
  var t = String(text);
  if (/01[016789][\s.\-]?\d{3,4}[\s.\-]?\d{4}/.test(t)) flags.push('전화번호 의심');
  if (/(^|\D)(19|20)\d{6,8}(\D|$)/.test(t) || /학번\s*[:은는]?\s*\d{2,}/.test(t)) flags.push('학번 의심');
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t)) flags.push('이메일 포함');
  if (/(씨발|시발|ㅅㅂ|ㅆㅂ|병신|ㅂㅅ|개새|좆|존나|ㅈㄴ|미친놈|미친년|닥쳐|꺼져|지랄|썅)/.test(t)) flags.push('욕설 의심');
  if ((t.match(/https?:\/\//g) || []).length >= 2) flags.push('링크 다수');
  return flags;
}

function hash_(s) {
  var h = 5381;
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// 자음만 사용 → 숫자·TRUE/FALSE 등으로 시트가 자동 변환하는 문제 방지
function randomCode_(len) {
  var alphabet = 'BCDFGHJKLMNPQRSTVWXZ';
  var hex = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var out = '';
  for (var i = 0; i < len; i++) out += alphabet.charAt(parseInt(hex.substr(i * 2, 2), 16) % alphabet.length);
  return out;
}

// ─────────────────────────────────────────────
// 최초 설정·유지 관리(스크립트 편집기에서 직접 실행)
// ─────────────────────────────────────────────
/** 최초 1회 실행: 대장·공지 탭 생성·서식, 연락처 자동 삭제 트리거 등록. 재실행해도 데이터 유지 */
function setup() {
  var dv = function (list) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(); };

  // ── 사이트 대장 ──
  var sheet = getSheet_();
  formatSheet_(sheet, COLUMNS);
  var maxRows = Math.max(sheet.getMaxRows(), 1000);
  var colOf = {};
  COLUMNS.forEach(function (c, i) { colOf[c.key] = i + 1; });
  var colRange = function (key) { return sheet.getRange(2, colOf[key], maxRows - 1, 1); };
  colRange('type').setDataValidation(dv(CONFIG.TYPES));
  colRange('category').setDataValidation(dv(CONFIG.CATEGORIES));
  colRange('division').setDataValidation(dv(CONFIG.DIVISIONS));
  colRange('status').setDataValidation(dv(CONFIG.STATUSES));
  colRange('dept').setDataValidation(dv(CONFIG.DEPARTMENTS));
  colRange('publish').setDataValidation(dv(['Y', 'N']));
  colRange('consent').setDataValidation(dv(['Y', 'N']));
  colRange('content').setWrap(true);

  // 답변 기한 초과(빨강) · 이관 지연: 건의 접수 3일 경과 미이관(주황) · 기한 24시간 이내(노랑)
  var A = function (key) { return '$' + columnLetter_(colOf[key]) + '2'; };
  var open = A('status') + '<>"답변 완료",' + A('status') + '<>"반영 불가"';
  var whole = sheet.getRange(2, 1, maxRows - 1, COLUMNS.length);
  var overdue = '=AND(' + A('id') + '<>"",' + open + ',' + A('dueAt') + '<NOW())';
  var lateTransfer = '=AND(' + A('id') + '<>"",' + A('type') + '="건의",' + A('status') + '="접수",' + A('createdAt') + '+' + CONFIG.TRANSFER_DAYS + '<NOW())';
  var soon = '=AND(' + A('id') + '<>"",' + open + ',' + A('dueAt') + '-NOW()<1)';
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(overdue).setBackground('#F8D7D3').setRanges([whole]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(lateTransfer).setBackground('#FBE0C8').setRanges([whole]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(soon).setBackground('#FCEFCF').setRanges([whole]).build()
  ]);

  // ── 공지 ──
  var notice = getNoticeSheet_();
  formatSheet_(notice, NOTICE_COLUMNS);
  var nMax = Math.max(notice.getMaxRows(), 500);
  var nCol = {};
  NOTICE_COLUMNS.forEach(function (c, i) { nCol[c.key] = i + 1; });
  notice.getRange(2, nCol.kind, nMax - 1, 1).setDataValidation(dv(NOTICE_KINDS));
  notice.getRange(2, nCol.publish, nMax - 1, 1).setDataValidation(dv(['Y', 'N']));
  notice.getRange(2, nCol.pin, nMax - 1, 1).setDataValidation(dv(['Y', 'N']));
  notice.getRange(2, nCol.author, nMax - 1, 1).setDataValidation(dv(CONFIG.DEPARTMENTS));
  notice.getRange(2, nCol.body, nMax - 1, 1).setWrap(true);
  if (notice.getLastRow() < 2) {
    var ex = {};
    ex[nCol.date] = startOfDay_(new Date()); ex[nCol.kind] = '공지';
    ex[nCol.title] = '(예시) 총학생회 홈페이지를 열었습니다';
    ex[nCol.body] = '이 줄은 작성 예시입니다. 게시(Y/N)를 Y로 바꾸면 홈페이지에 표시됩니다.';
    ex[nCol.publish] = 'N'; ex[nCol.pin] = 'N'; ex[nCol.author] = '홍보부';
    var line = [];
    for (var i = 1; i <= NOTICE_COLUMNS.length; i++) line.push(ex[i] === undefined ? '' : ex[i]);
    notice.getRange(2, 1, 1, line.length).setValues([line]);
  }

  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'purgeContacts') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('purgeContacts').timeBased().everyDays(1).atHour(4).create();
  Logger.log('설정 완료: "' + CONFIG.SHEET_NAME + '"·"' + CONFIG.NOTICE_SHEET_NAME + '" 탭, 연락처 자동 삭제 트리거(매일 4시)');
}

function formatSheet_(sheet, cols) {
  var headers = cols.map(function (c) { return c.header; });
  sheet.getRange(1, 1, 1, headers.length).setValues([headers])
    .setFontWeight('bold').setBackground('#A50034').setFontColor('#FFFFFF');
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(1);
  var maxRows = Math.max(sheet.getMaxRows(), 500);
  cols.forEach(function (c, i) {
    sheet.setColumnWidth(i + 1, c.width || 100);
    var rng = sheet.getRange(2, i + 1, maxRows - 1, 1);
    if (c.text) rng.setNumberFormat('@');
    if (c.date) rng.setNumberFormat('yyyy-mm-dd hh:mm');
    if (c.day) rng.setNumberFormat('yyyy-mm-dd');
  });
}

/** 관리자 비밀번호 설정 확인(값은 로그에 남기지 않음). 스크립트 속성 ADMIN_PASSWORD 저장 후 실행 */
function checkAdminPassword() {
  var pw = adminPassword_();
  if (!pw) throw new Error('스크립트 속성 ADMIN_PASSWORD가 없습니다. 프로젝트 설정(톱니바퀴) → 스크립트 속성에서 추가');
  if (pw.length < CONFIG.ADMIN_PW_MIN) throw new Error('관리자 비밀번호가 너무 짧습니다(' + CONFIG.ADMIN_PW_MIN + '자 이상)');
  Logger.log('관리자 비밀번호 설정됨(' + pw.length + '자). 비밀번호는 운영진에게 1:1로만 전달, 단톡·드라이브·저장소에 저장 금지');
}

/** 매일 자동 실행: 답변 후 14일 지난 건의 연락처 삭제 */
function purgeContacts() {
  var sheet = getSheet_();
  var map = headerMap_(sheet);
  var last = sheet.getLastRow();
  if (last < 2 || !map.contact || !map.repliedAt) return;
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var limit = Date.now() - CONFIG.CONTACT_RETENTION_DAYS * 86400000;
  var cleared = 0;
  values.forEach(function (v, i) {
    var replied = v[map.repliedAt - 1];
    if (v[map.contact - 1] && replied instanceof Date && replied.getTime() < limit) {
      sheet.getRange(i + 2, map.contact).setValue('');
      cleared++;
    }
  });
  Logger.log('연락처 삭제: ' + cleared + '건');
}

function columnLetter_(n) {
  var s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
