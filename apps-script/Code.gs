/**
 * 연암대학교 총학생회 홈페이지 — Apps Script 백엔드
 *
 * - 저장소: 구글 시트 '사이트 대장' 탭(건의·질문 1건 1행), '공지' 탭(홍보부가 직접 작성)
 * - 공개 API: 접수(submit), 처리 현황(board), 접수번호 조회(lookup), 공지(notices)
 * - 관리자 API: 로그인·목록·수정(직책별 관리자 키 필요)
 * - 처리 기준: 총학생회 운영 시스템 총괄 매뉴얼·소통부 업무 매뉴얼
 *     질문 48시간 안 답변 / 건의 접수 +3일 담당 부서 이관 → 이관 +7일 처리 계획 → 회신 +2일 학생 답변
 * - 개인정보: 이름·학번·IP·기기 정보 미수집(Apps Script는 IP를 전달받지 않음)
 *
 * 최초 1회: setup() 실행 → createAdminKeys() 실행 → (선택) 스크립트 속성 NOTIFY_EMAIL 저장 후 testNotify() 실행 → 웹 앱 배포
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

  // 관리자 키 발급 단위 = 직책(사람이 바뀌어도 직책 키만 재발급). dept = '내 부서' 필터 기준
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
  SUMMARY_MAX: 300,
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
  BOARD_LIMIT: 200,
  NOTICE_LIMIT: 50,
  SITE_URL: 'https://gama0016.github.io/counsil/'
  // 새 접수 알림 메일 주소는 코드(공개 저장소)에 적지 않음 →
  // Apps Script '프로젝트 설정 → 스크립트 속성'에 NOTIFY_EMAIL로 저장(여러 개는 쉼표로 구분)
};

// 시트 열 정의(순서 = 시트 열 순서). 읽기는 머리글 이름 기준이라 열 순서가 바뀌어도 동작.
var COLUMNS = [
  { key: 'id',            header: '접수번호',            text: true,  width: 90 },
  { key: 'createdAt',     header: '접수일시',            date: true,  width: 130 },
  { key: 'type',          header: '유형',                             width: 50 },
  { key: 'category',      header: '분류',                             width: 60 },
  { key: 'division',      header: '계열(선택)',                       width: 110 },
  { key: 'src',           header: '유입 경로',           text: true,  width: 80 },
  { key: 'content',       header: '내용(원문·비공개)',   text: true,  width: 320 },
  { key: 'contact',       header: '연락처(선택·비공개)', text: true,  width: 130 },
  { key: 'consent',       header: '공개 동의',                        width: 70 },
  { key: 'status',        header: '상태',                             width: 80 },
  { key: 'dept',          header: '이관 부서',                        width: 90 },
  { key: 'transferredAt', header: '이관일',              day: true,   width: 90 },
  { key: 'planAt',        header: '처리계획 회신일',     day: true,   width: 110 },
  { key: 'forwardTo',     header: '학교·외부 전달처',    text: true,  width: 110 },
  { key: 'dueAt',         header: '답변 기한',           date: true,  width: 130 },
  { key: 'summary',       header: '공개 요약',           text: true,  width: 240 },
  { key: 'reply',         header: '학생 답변',           text: true,  width: 280 },
  { key: 'repliedAt',     header: '답변일',              date: true,  width: 130 },
  { key: 'publish',       header: '게시(Y/N)',                        width: 70 },
  { key: 'flags',         header: '자동 검토 표시',      text: true,  width: 140 },
  { key: 'note',          header: '비고(내부)',          text: true,  width: 160 },
  { key: 'code',          header: '조회 코드',           text: true,  width: 80 },
  { key: 'updatedBy',     header: '최종 수정자',                      width: 90 },
  { key: 'updatedAt',     header: '최종 수정일시',       date: true,  width: 130 }
];

// 공지 탭(홍보부가 시트에서 직접 작성). 게시=Y + 게시일이 지난 글만 홈페이지에 표시
var NOTICE_COLUMNS = [
  { key: 'date',    header: '게시일',         day: true,  width: 100 },
  { key: 'kind',    header: '구분',                       width: 80 },
  { key: 'title',   header: '제목',           text: true, width: 260 },
  { key: 'body',    header: '내용',           text: true, width: 420 },
  { key: 'link',    header: '링크(선택)',     text: true, width: 200 },
  { key: 'publish', header: '게시(Y/N)',                  width: 70 },
  { key: 'pin',     header: '상단 고정(Y/N)',             width: 90 },
  { key: 'author',  header: '작성 부서',                  width: 90 }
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
      case 'board':        return json_(apiBoard_());
      case 'notices':      return json_(apiNotices_(p));
      case 'lookup':       return json_(apiLookup_(p));
      case 'submit':       return json_(apiSubmit_(p));
      case 'admin_login':  return json_(withAdmin_(p, function (a) { return { ok: true, name: a.name, dept: a.dept }; }));
      case 'admin_list':   return json_(withAdmin_(p, function (a) { return apiAdminList_(a); }));
      case 'admin_update': return json_(withAdmin_(p, function (a) { return apiAdminUpdate_(a, p); }));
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
  var consent = p.consent === true || p.consent === 'Y' ? 'Y' : 'N';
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
  if (cache.get(dupKey)) return { ok: false, error: '같은 내용이 이미 접수됨. 접수번호로 처리 현황을 확인해 주세요.' };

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
      consent: consent,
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
  } finally {
    lock.releaseLock();
  }
  notifyNew_(row); // 잠금 밖에서 발송(다른 접수를 기다리게 하지 않음)
  return { ok: true, id: id, code: code, type: type, dueAt: iso_(row.dueAt) };
}

// ─────────────────────────────────────────────
// 새 접수 알림 메일
// ─────────────────────────────────────────────
// 받는 주소: 스크립트 속성 NOTIFY_EMAIL(없으면 발송 안 함)
// 메일에 넣는 것: 접수번호·유형·분류·계열·기한·내용 원문 / 넣지 않는 것: 연락처(시트에서만 확인, 14일 후 자동 삭제)
function notifyTo_() {
  var raw = PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL') || '';
  return raw.split(',').map(function (x) { return x.trim(); })
    .filter(function (x) { return /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(x); })
    .slice(0, 5).join(',');
}

function notifyNew_(row) {
  var to = notifyTo_();
  if (!to) return false;
  try {
    if (MailApp.getRemainingDailyQuota() < 1) { console.warn('알림 메일 일일 한도 초과: ' + row.id); return false; }
    var when = function (d) { return Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd HH:mm'); };
    var rec = CONFIG.ROUTING[row.category];
    var lines = [
      '새 ' + row.type + '이(가) 접수되었습니다.',
      '',
      '접수번호: ' + row.id,
      '유형·분류: ' + row.type + ' · ' + row.category + (rec ? ' (추천 담당: ' + rec + ')' : ''),
      '계열: ' + (row.division || '선택 안 함'),
      '접수 일시: ' + when(row.createdAt),
      '답변 기한: ' + when(row.dueAt) + (row.type === '질문' ? ' (질문 ' + CONFIG.QUESTION_HOURS + '시간)' : ' (건의 ' + CONFIG.SUGGESTION_DAYS + '일, 이관은 ' + CONFIG.TRANSFER_DAYS + '일 안)'),
      '공개 동의: ' + (row.consent === 'Y' ? '예' : '아니요'),
      '답변 연락처: ' + (row.contact ? '남김(시트에서 확인)' : '없음'),
      '유입 경로: ' + row.src
    ];
    if (row.flags) lines.push('자동 검토 표시: ' + row.flags + ' → 게시 전 확인');
    lines.push('', '── 내용 ──', row.content, '──────────', '',
      '처리하기: ' + CONFIG.SITE_URL + 'admin.html',
      '접수 대장: ' + SpreadsheetApp.getActiveSpreadsheet().getUrl(),
      '',
      '※ 운영진 전용 메일입니다. 학생 원문이 담겨 있으니 전달·캡처 공유를 하지 마세요.');
    MailApp.sendEmail({
      to: to,
      subject: '[억전 소통] 새 ' + row.type + ' ' + row.id + ' · ' + row.category + (row.flags ? ' · 검토 필요' : ''),
      body: lines.join('\n'),
      name: '억전 소통 홈페이지'
    });
    return true;
  } catch (e) {
    console.error('알림 메일 발송 실패(' + row.id + '): ' + e); // 접수는 이미 저장됨
    return false;
  }
}

// 알림 메일 시험 발송(스크립트 속성 NOTIFY_EMAIL 저장 후 실행 — 메일 발송 권한도 이때 허용)
function testNotify() {
  var to = notifyTo_();
  if (!to) throw new Error('스크립트 속성 NOTIFY_EMAIL이 비어 있거나 형식이 틀림');
  var now = new Date();
  var ok = notifyNew_({
    id: '시험-00', type: '건의', category: '복지', division: '', createdAt: now,
    dueAt: computeDue_('건의', now), consent: 'Y', contact: '', src: 'test', flags: '',
    content: '알림 메일 시험 발송입니다. 이 메일이 보이면 설정 완료.'
  });
  Logger.log(ok ? '시험 메일 발송: ' + to : '발송 실패 — 실행 로그 확인');
}

function isDone_(status) { return CONFIG.DONE.indexOf(status) >= 0; }

function apiBoard_() {
  var rows = readRows_(getSheet_());
  var now = Date.now();
  var stats = { total: rows.length, replied: 0, open: 0, overdue: 0, onTime: 0 };
  var items = [];

  rows.forEach(function (r) {
    var due = r.dueAt instanceof Date ? r.dueAt.getTime() : 0;
    if (isDone_(r.status)) {
      stats.replied++;
      var repliedAt = r.repliedAt instanceof Date ? r.repliedAt.getTime() : 0;
      if (due && repliedAt && repliedAt <= due) stats.onTime++;
    } else {
      stats.open++;
      if (due && due < now) stats.overdue++;
    }
    if (isPublic_(r)) items.push(publicView_(r));
  });

  items.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  return { ok: true, stats: stats, items: items.slice(0, CONFIG.BOARD_LIMIT), now: iso_(new Date()) };
}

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

  if (code) {
    if (fails >= CONFIG.LOOKUP_FAIL_LIMIT) return { ok: false, error: '조회 시도 초과. 10분 후 다시 시도해 주세요.' };
    if (code === String(r.code)) {
      // 조회 코드 일치: 본인 확인 → 게시 여부와 관계없이 상태·답변 확인 가능(원문·연락처는 미반환)
      var v = publicView_(r);
      v.owner = true;
      v.summary = isPublic_(r) ? v.summary : '';
      v.reply = r.reply ? String(r.reply) : '';
      return { ok: true, item: v };
    }
    cache.put(failKey, String(fails + 1), CONFIG.LOOKUP_FAIL_WINDOW_S);
    return { ok: false, error: '조회 코드 불일치' };
  }

  if (isPublic_(r)) return { ok: true, item: publicView_(r) };
  return { ok: false, error: '비공개 건. 접수 시 받은 조회 코드를 함께 입력해 주세요.' };
}

function isPublic_(r) {
  return r.publish === 'Y' && r.consent === 'Y' && String(r.summary || '').trim() !== '';
}

function publicView_(r) {
  return {
    id: r.id,
    type: r.type,
    category: r.category,
    status: r.status,
    dept: String(r.dept || ''),
    summary: String(r.summary || ''),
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
// 관리자 키: 직책별 32자 무작위(추측 불가) → 실패 횟수 잠금 미적용(잠금 시 외부인이 운영진 접속을 막을 수 있음)
function withAdmin_(p, fn) {
  var admin = adminOf_(String(p.key || ''));
  if (!admin) return { ok: false, error: '관리자 키 불일치', auth: false };
  return fn(admin);
}

function adminOf_(key) {
  if (!key || key.length < 16) return null;
  var raw = PropertiesService.getScriptProperties().getProperty('ADMIN_KEYS');
  if (!raw) return null;
  var map;
  try { map = JSON.parse(raw); } catch (e) { return null; }
  for (var name in map) {
    if (map.hasOwnProperty(name) && map[name] === key) {
      var def = CONFIG.ADMINS.filter(function (a) { return a.name === name; })[0];
      return { name: name, dept: def ? def.dept : '' };
    }
  }
  return null;
}

function apiAdminList_(admin) {
  var rows = readRows_(getSheet_());
  var items = rows.map(function (r) {
    var created = r.createdAt instanceof Date ? r.createdAt.getTime() : 0;
    var transferred = r.transferredAt instanceof Date ? r.transferredAt.getTime() : 0;
    return {
      id: r.id, createdAt: iso_(r.createdAt), type: r.type, category: r.category,
      division: String(r.division || ''), src: r.src,
      content: String(r.content || ''), contact: String(r.contact || ''), consent: r.consent,
      status: r.status, dept: String(r.dept || ''),
      transferredAt: iso_(r.transferredAt), planAt: iso_(r.planAt),
      forwardTo: String(r.forwardTo || ''),
      dueAt: iso_(r.dueAt), summary: String(r.summary || ''),
      reply: String(r.reply || ''), repliedAt: iso_(r.repliedAt), publish: r.publish,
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
    if (f.summary !== undefined) {
      next.summary = cleanText_(f.summary, CONFIG.SUMMARY_MAX + 1);
      if (next.summary.length > CONFIG.SUMMARY_MAX) return { ok: false, error: '요약은 ' + CONFIG.SUMMARY_MAX + '자 이하' };
    }
    if (f.reply !== undefined) {
      next.reply = cleanText_(f.reply, CONFIG.REPLY_MAX + 1);
      if (next.reply.length > CONFIG.REPLY_MAX) return { ok: false, error: '답변은 ' + CONFIG.REPLY_MAX + '자 이하' };
    }
    if (f.note !== undefined) next.note = cleanText_(f.note, 500);
    if (f.publish !== undefined) next.publish = f.publish === 'Y' ? 'Y' : 'N';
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
    if (merged.publish === 'Y') {
      if (merged.consent !== 'Y') return { ok: false, error: '건의자가 공개에 동의하지 않은 건. 게시 불가' };
      if (!String(merged.summary || '').trim()) return { ok: false, error: '게시 전 공개 요약 작성 필요' };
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

/** 관리자 키 발급(CONFIG.ADMINS 직책별). 실행 후 '실행 로그'의 키를 각자에게 개별 전달. 재실행 시 기존 키 전부 무효 */
function createAdminKeys() {
  var map = {};
  CONFIG.ADMINS.forEach(function (a) {
    map[a.name] = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 32);
  });
  PropertiesService.getScriptProperties().setProperty('ADMIN_KEYS', JSON.stringify(map));
  for (var name in map) Logger.log(name + ' : ' + map[name]);
  Logger.log('키는 1:1 메신저로 개별 전달. 단톡·드라이브·저장소에 저장 금지');
}

/** 한 직책 키만 재발급(분실·유출·담당자 교체 시). 편집기에서 name 값 수정 후 실행 */
function resetAdminKey() {
  var name = '소통부장'; // ← 재발급 대상 직책(CONFIG.ADMINS의 name)
  if (!CONFIG.ADMINS.some(function (a) { return a.name === name; })) throw new Error('CONFIG.ADMINS에 없는 직책: ' + name);
  var props = PropertiesService.getScriptProperties();
  var map = JSON.parse(props.getProperty('ADMIN_KEYS') || '{}');
  map[name] = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 32);
  props.setProperty('ADMIN_KEYS', JSON.stringify(map));
  Logger.log(name + ' : ' + map[name]);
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
