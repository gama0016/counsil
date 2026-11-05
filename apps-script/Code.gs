/**
 * 스마트원예계열 총과대단 '개화' 소통 사이트 — Apps Script 백엔드
 *
 * - 저장소: 구글 시트 '사이트 대장' 탭(1건 1행)
 * - 공개 API: 접수(submit), 현황 보드(board), 접수번호 조회(lookup)
 * - 관리자 API: 로그인·목록·수정(관리자 키 필요)
 * - 개인정보: 이름·학번·IP·기기 정보 미수집(Apps Script는 IP를 전달받지 않음)
 *
 * 최초 1회: setup() 실행 → createAdminKeys() 실행 → 웹 앱 배포
 * 자세한 순서: README.md '배포' 항목
 */

// ─────────────────────────────────────────────
// 설정
// ─────────────────────────────────────────────
var CONFIG = {
  SHEET_NAME: '사이트 대장',
  TZ: 'Asia/Seoul',
  TEAM: ['유인선', '정인서', '김도현', '이현호', '전민철'],
  TYPES: ['건의', '질문'],
  CATEGORIES: ['학사', '시설', '기숙사', '행사', '학과비', '기타'],
  STATUSES: ['접수', '배정', '전달', '회신 완료'],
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
  CONTACT_RETENTION_DAYS: 14,   // 회신 완료 후 연락처 자동 삭제
  SUGGESTION_DAYS: 7,           // 건의 회신 기한
  QUESTION_HOURS: 24,           // 질문 답변 기한(응답 시간 시작 기준)
  SERVICE_START_HOUR: 9,        // 응답 시간: 평일 9시~22시
  SERVICE_END_HOUR: 22,
  BOARD_LIMIT: 200
};

// 시트 열 정의(순서 = 시트 열 순서). 읽기는 머리글 이름 기준이라 열 순서가 바뀌어도 동작.
var COLUMNS = [
  { key: 'id',          header: '접수번호',            text: true,  width: 90 },
  { key: 'createdAt',   header: '접수일시',            date: true,  width: 130 },
  { key: 'type',        header: '유형',                             width: 50 },
  { key: 'category',    header: '분류',                             width: 60 },
  { key: 'src',         header: '유입 경로',           text: true,  width: 80 },
  { key: 'content',     header: '내용(원문·비공개)',   text: true,  width: 320 },
  { key: 'contact',     header: '연락처(선택·비공개)', text: true,  width: 130 },
  { key: 'consent',     header: '공개 동의',                        width: 70 },
  { key: 'status',      header: '상태',                             width: 80 },
  { key: 'assignee',    header: '담당',                             width: 70 },
  { key: 'forwardTo',   header: '전달처',              text: true,  width: 100 },
  { key: 'forwardedAt', header: '전달일',              date: true,  width: 90 },
  { key: 'dueAt',       header: '회신 기한',           date: true,  width: 130 },
  { key: 'summary',     header: '공개 요약',           text: true,  width: 240 },
  { key: 'reply',       header: '회신 내용',           text: true,  width: 280 },
  { key: 'repliedAt',   header: '회신일',              date: true,  width: 130 },
  { key: 'publish',     header: '게시(Y/N)',                        width: 70 },
  { key: 'flags',       header: '자동 검토 표시',      text: true,  width: 140 },
  { key: 'note',        header: '비고(내부)',          text: true,  width: 160 },
  { key: 'code',        header: '조회 코드',           text: true,  width: 80 },
  { key: 'updatedBy',   header: '최종 수정자',                      width: 80 },
  { key: 'updatedAt',   header: '최종 수정일시',       date: true,  width: 130 }
];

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
      case 'lookup':       return json_(apiLookup_(p));
      case 'submit':       return json_(apiSubmit_(p));
      case 'admin_login':  return json_(withAdmin_(p, function (name) { return { ok: true, name: name }; }));
      case 'admin_list':   return json_(withAdmin_(p, function (name) { return apiAdminList_(name); }));
      case 'admin_update': return json_(withAdmin_(p, function (name) { return apiAdminUpdate_(name, p); }));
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
  var content = cleanText_(p.content, CONFIG.CONTENT_MAX + 1);
  var contact = cleanText_(p.contact, CONFIG.CONTACT_MAX + 1).replace(/\n/g, ' ');
  var consent = p.consent === true || p.consent === 'Y' ? 'Y' : 'N';
  var src = String(p.src || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20) || 'direct';

  if (CONFIG.TYPES.indexOf(type) < 0) return { ok: false, error: '유형을 선택해 주세요.' };
  if (CONFIG.CATEGORIES.indexOf(category) < 0) return { ok: false, error: '분류를 선택해 주세요.' };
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

    return { ok: true, id: id, code: code, type: type, dueAt: iso_(row.dueAt) };
  } finally {
    lock.releaseLock();
  }
}

function apiBoard_() {
  var rows = readRows_(getSheet_());
  var now = Date.now();
  var stats = { total: rows.length, replied: 0, open: 0, overdue: 0, onTime: 0 };
  var items = [];

  rows.forEach(function (r) {
    var done = r.status === '회신 완료';
    var due = r.dueAt instanceof Date ? r.dueAt.getTime() : 0;
    if (done) {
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
  if (!/^\d{6}-\d{2,3}$/.test(id)) return { ok: false, error: '접수번호 형식: 261106-01' };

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
      // 조회 코드 일치: 본인 확인 → 게시 여부와 관계없이 상태·회신 확인 가능(원문·연락처는 미반환)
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
    summary: String(r.summary || ''),
    reply: String(r.reply || ''),
    createdAt: iso_(r.createdAt),
    dueAt: iso_(r.dueAt),
    forwardedAt: iso_(r.forwardedAt),
    repliedAt: iso_(r.repliedAt)
  };
}

// ─────────────────────────────────────────────
// 관리자 API
// ─────────────────────────────────────────────
// 관리자 키: 32자 무작위(추측 불가) → 실패 횟수 잠금 미적용(잠금 시 외부인이 운영진 접속을 막을 수 있음)
function withAdmin_(p, fn) {
  var name = adminName_(String(p.key || ''));
  if (!name) return { ok: false, error: '관리자 키 불일치', auth: false };
  return fn(name);
}

function adminName_(key) {
  if (!key || key.length < 16) return '';
  var raw = PropertiesService.getScriptProperties().getProperty('ADMIN_KEYS');
  if (!raw) return '';
  var map;
  try { map = JSON.parse(raw); } catch (e) { return ''; }
  for (var name in map) if (map.hasOwnProperty(name) && map[name] === key) return name;
  return '';
}

function apiAdminList_(name) {
  var rows = readRows_(getSheet_());
  var items = rows.map(function (r) {
    return {
      id: r.id, createdAt: iso_(r.createdAt), type: r.type, category: r.category, src: r.src,
      content: String(r.content || ''), contact: String(r.contact || ''), consent: r.consent,
      status: r.status, assignee: r.assignee, forwardTo: String(r.forwardTo || ''),
      forwardedAt: iso_(r.forwardedAt), dueAt: iso_(r.dueAt), summary: String(r.summary || ''),
      reply: String(r.reply || ''), repliedAt: iso_(r.repliedAt), publish: r.publish,
      flags: String(r.flags || ''), note: String(r.note || ''),
      updatedBy: r.updatedBy, updatedAt: iso_(r.updatedAt)
    };
  });
  items.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  return {
    ok: true, name: name, items: items, now: iso_(new Date()),
    options: { team: CONFIG.TEAM, statuses: CONFIG.STATUSES, categories: CONFIG.CATEGORIES, types: CONFIG.TYPES }
  };
}

function apiAdminUpdate_(name, p) {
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

    if (f.status !== undefined) {
      if (CONFIG.STATUSES.indexOf(f.status) < 0) return { ok: false, error: '상태 값 오류' };
      next.status = f.status;
    }
    if (f.assignee !== undefined) {
      if (f.assignee !== '' && CONFIG.TEAM.indexOf(f.assignee) < 0) return { ok: false, error: '담당 값 오류' };
      next.assignee = f.assignee;
      if (f.assignee && (next.status || cur.status) === '접수') next.status = '배정';
    }
    if (f.category !== undefined) {
      if (CONFIG.CATEGORIES.indexOf(f.category) < 0) return { ok: false, error: '분류 값 오류' };
      next.category = f.category;
    }
    if (f.forwardTo !== undefined) next.forwardTo = cleanText_(f.forwardTo, 100);
    if (f.forwardedAt !== undefined) {
      if (f.forwardedAt === '') next.forwardedAt = '';
      else {
        var d = parseYmd_(f.forwardedAt);
        if (!d) return { ok: false, error: '전달일 형식 오류(YYYY-MM-DD)' };
        next.forwardedAt = d;
      }
    }
    if (f.summary !== undefined) {
      next.summary = cleanText_(f.summary, CONFIG.SUMMARY_MAX + 1);
      if (next.summary.length > CONFIG.SUMMARY_MAX) return { ok: false, error: '요약은 ' + CONFIG.SUMMARY_MAX + '자 이하' };
    }
    if (f.reply !== undefined) {
      next.reply = cleanText_(f.reply, CONFIG.REPLY_MAX + 1);
      if (next.reply.length > CONFIG.REPLY_MAX) return { ok: false, error: '회신은 ' + CONFIG.REPLY_MAX + '자 이하' };
    }
    if (f.note !== undefined) next.note = cleanText_(f.note, 500);
    if (f.publish !== undefined) next.publish = f.publish === 'Y' ? 'Y' : 'N';
    if (f.clearContact === true) next.contact = '';

    var merged = {};
    for (var k in cur) merged[k] = cur[k];
    for (var k2 in next) merged[k2] = next[k2];

    // 규칙 검사
    if (merged.status === '회신 완료' && !String(merged.reply || '').trim()) {
      return { ok: false, error: '회신 완료 전 회신 내용 작성 필요' };
    }
    if (merged.publish === 'Y') {
      if (merged.consent !== 'Y') return { ok: false, error: '건의자가 공개에 동의하지 않은 건. 게시 불가' };
      if (!String(merged.summary || '').trim()) return { ok: false, error: '게시 전 공개 요약 작성 필요' };
    }
    if (merged.status === '전달' && !merged.forwardedAt && next.forwardedAt === undefined) {
      next.forwardedAt = startOfDay_(new Date());
    }
    if (merged.status === '회신 완료' && !(cur.repliedAt instanceof Date)) next.repliedAt = new Date();
    if (merged.status !== '회신 완료' && cur.status === '회신 완료') next.repliedAt = '';

    next.updatedBy = name;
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
function getSheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('스프레드시트 미지정: 스크립트 속성 SHEET_ID 설정 필요');
  var sheet = ss.getSheetByName(CONFIG.SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_NAME);
    sheet.getRange(1, 1, 1, COLUMNS.length).setValues([COLUMNS.map(function (c) { return c.header; })]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function headerMap_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var byHeader = {};
  headers.forEach(function (h, i) { byHeader[String(h).trim()] = i + 1; });
  var map = {};
  COLUMNS.forEach(function (c) { if (byHeader[c.header]) map[c.key] = byHeader[c.header]; });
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
// 질문: 응답 시간(평일 9~22시) 시작 시점부터 24시간 / 건의: 접수일시 + 7일
function computeDue_(type, created) {
  if (type === '건의') return new Date(created.getTime() + CONFIG.SUGGESTION_DAYS * 86400000);
  var start = nextServiceTime_(created);
  return new Date(start.getTime() + CONFIG.QUESTION_HOURS * 3600000);
}

function nextServiceTime_(d) {
  var t = new Date(d.getTime());
  for (var i = 0; i < 8; i++) {
    var k = seoul_(t);
    var weekday = k.day >= 1 && k.day <= 5;
    if (weekday && k.hour >= CONFIG.SERVICE_START_HOUR && k.hour < CONFIG.SERVICE_END_HOUR) return t;
    if (weekday && k.hour < CONFIG.SERVICE_START_HOUR) return atHour_(t, CONFIG.SERVICE_START_HOUR);
    t = atHour_(new Date(t.getTime() + 86400000), CONFIG.SERVICE_START_HOUR);
    var nd = seoul_(t).day;
    if (nd >= 1 && nd <= 5) return t;
  }
  return t;
}

// 서울 기준 요일(0=일 … 6=토)·시각. 서울은 서머타임 없음(UTC+9 고정)
function seoul_(d) {
  var s = new Date(d.getTime() + 9 * 3600000);
  return { day: s.getUTCDay(), hour: s.getUTCHours() };
}

// 같은 날짜(서울 기준)의 지정 시각
function atHour_(d, hour) {
  var ymd = Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd');
  var hh = hour < 10 ? '0' + hour : String(hour);
  return new Date(ymd + 'T' + hh + ':00:00+09:00');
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
/** 최초 1회 실행: 대장 탭 생성·서식, 연락처 자동 삭제 트리거 등록 */
function setup() {
  var sheet = getSheet_();
  var headers = COLUMNS.map(function (c) { return c.header; });
  sheet.getRange(1, 1, 1, headers.length).setValues([headers])
    .setFontWeight('bold').setBackground('#1E3A2F').setFontColor('#FFFFFF');
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(1);

  var maxRows = Math.max(sheet.getMaxRows(), 1000);
  COLUMNS.forEach(function (c, i) {
    var col = i + 1;
    sheet.setColumnWidth(col, c.width || 100);
    var rng = sheet.getRange(2, col, maxRows - 1, 1);
    if (c.text) rng.setNumberFormat('@');
    if (c.date) rng.setNumberFormat(c.key === 'forwardedAt' ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm');
  });

  var colOf = {};
  COLUMNS.forEach(function (c, i) { colOf[c.key] = i + 1; });
  var dv = function (list) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(); };
  sheet.getRange(2, colOf.type, maxRows - 1, 1).setDataValidation(dv(CONFIG.TYPES));
  sheet.getRange(2, colOf.category, maxRows - 1, 1).setDataValidation(dv(CONFIG.CATEGORIES));
  sheet.getRange(2, colOf.status, maxRows - 1, 1).setDataValidation(dv(CONFIG.STATUSES));
  sheet.getRange(2, colOf.assignee, maxRows - 1, 1).setDataValidation(dv(CONFIG.TEAM));
  sheet.getRange(2, colOf.publish, maxRows - 1, 1).setDataValidation(dv(['Y', 'N']));
  sheet.getRange(2, colOf.consent, maxRows - 1, 1).setDataValidation(dv(['Y', 'N']));
  sheet.getRange(2, colOf.content, maxRows - 1, 1).setWrap(true);

  // 기한 초과(빨강)·24시간 이내 임박(노랑) 강조
  var A = function (key) { return columnLetter_(colOf[key]); };
  var whole = sheet.getRange(2, 1, maxRows - 1, headers.length);
  var overdue = '=AND($' + A('id') + '2<>"",$' + A('status') + '2<>"회신 완료",$' + A('dueAt') + '2<NOW())';
  var soon = '=AND($' + A('id') + '2<>"",$' + A('status') + '2<>"회신 완료",$' + A('dueAt') + '2-NOW()<1)';
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(overdue).setBackground('#F8D7D3').setRanges([whole]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(soon).setBackground('#FCEFCF').setRanges([whole]).build()
  ]);

  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'purgeContacts') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('purgeContacts').timeBased().everyDays(1).atHour(4).create();
  Logger.log('설정 완료: "' + CONFIG.SHEET_NAME + '" 탭, 연락처 자동 삭제 트리거(매일 4시)');
}

/** 관리자 키 발급(5인). 실행 후 '실행 로그'의 키를 각자에게 개별 전달. 재실행 시 기존 키 전부 무효 */
function createAdminKeys() {
  var map = {};
  CONFIG.TEAM.forEach(function (name) {
    map[name] = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 32);
  });
  PropertiesService.getScriptProperties().setProperty('ADMIN_KEYS', JSON.stringify(map));
  for (var name in map) Logger.log(name + ' : ' + map[name]);
  Logger.log('키는 카톡 1:1 등 개별 전달. 단톡·드라이브·저장소에 저장 금지');
}

/** 한 사람 키만 재발급(분실·유출 시). 편집기에서 name 값 수정 후 실행 */
function resetAdminKey() {
  var name = '이현호'; // ← 재발급 대상
  var props = PropertiesService.getScriptProperties();
  var map = JSON.parse(props.getProperty('ADMIN_KEYS') || '{}');
  map[name] = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 32);
  props.setProperty('ADMIN_KEYS', JSON.stringify(map));
  Logger.log(name + ' : ' + map[name]);
}

/** 매일 자동 실행: 회신 완료 후 14일 지난 건의 연락처 삭제 */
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
