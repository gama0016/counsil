/*
 * Apps Script 실행 환경 모사(로컬 개발·테스트 전용)
 * - apps-script/Code.gs를 그대로 불러와 메모리 시트로 실행
 * - 실제 배포에는 사용하지 않음
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function chainable(target) {
  // 서식 관련 메서드(setFontWeight 등)는 아무 일도 하지 않고 자신을 반환
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      return () => chainable(t);
    }
  });
}

function makeSheet(name) {
  const rows = []; // 2차원 배열(1행 = 머리글)
  const sheet = {
    name,
    rows,
    getLastRow: () => rows.length,
    getLastColumn: () => rows.reduce((m, r) => Math.max(m, r.length), 0),
    getMaxRows: () => Math.max(rows.length, 1000),
    setFrozenRows() {}, setFrozenColumns() {}, setColumnWidth() {}, setConditionalFormatRules() {},
    getRange(r, c, nr = 1, nc = 1) {
      const range = {
        getValues() {
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = rows[r - 1 + i] || [];
            const line = [];
            for (let j = 0; j < nc; j++) {
              let v = row[c - 1 + j];
              if (v === undefined) v = '';
              if (typeof v === 'string' && v.startsWith("'")) v = v.slice(1); // 시트처럼 ' 접두 숨김
              line.push(v);
            }
            out.push(line);
          }
          return out;
        },
        setValues(vals) {
          vals.forEach((line, i) => {
            const ri = r - 1 + i;
            while (rows.length <= ri) rows.push([]);
            line.forEach((v, j) => { rows[ri][c - 1 + j] = v; });
          });
          return chainable(range);
        },
        setValue(v) { return range.setValues([[v]]); }
      };
      return chainable(range);
    }
  };
  return sheet;
}

function makeServices() {
  const sheets = {};
  const ss = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = makeSheet(n)),
    getUrl: () => 'https://docs.google.com/spreadsheets/d/fake'
  };
  const mails = [];
  const mail = { quota: 100, fail: false };
  const props = {};
  const cache = new Map();
  const logs = [];

  const fmt = (date, tz, pattern) => {
    // Asia/Seoul 고정(UTC+9) 기준 포맷: yy, yyyy, MM, dd, HH
    const s = new Date(date.getTime() + 9 * 3600000);
    const p = (n) => String(n).padStart(2, '0');
    return pattern
      .replace('yyyy', s.getUTCFullYear())
      .replace('yy', String(s.getUTCFullYear()).slice(2))
      .replace('MM', p(s.getUTCMonth() + 1))
      .replace('dd', p(s.getUTCDate()))
      .replace('HH', p(s.getUTCHours()))
      .replace('mm', p(s.getUTCMinutes()));
  };

  return {
    _sheets: sheets, _props: props, _cache: cache, _logs: logs, _mails: mails, _mail: mail,
    MailApp: {
      getRemainingDailyQuota: () => mail.quota,
      sendEmail: (m) => { if (mail.fail) throw new Error('메일 서버 오류'); mail.quota--; mails.push(m); }
    },
    SpreadsheetApp: {
      openById: () => ss,
      getActiveSpreadsheet: () => ss,
      newDataValidation: () => chainable({}),
      newConditionalFormatRule: () => chainable({})
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); }
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => {
          const e = cache.get(k);
          if (!e) return null;
          if (e.exp < Date.now()) { cache.delete(k); return null; }
          return e.v;
        },
        put: (k, v, ttl = 600) => cache.set(k, { v: String(v), exp: Date.now() + ttl * 1000 }),
        remove: (k) => cache.delete(k)
      })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return this.content; } })
    },
    Utilities: {
      formatDate: fmt,
      getUuid: () => require('crypto').randomUUID()
    },
    ScriptApp: {
      getProjectTriggers: () => [],
      deleteTrigger() {},
      newTrigger: () => chainable({})
    },
    Logger: { log: (m) => logs.push(String(m)) },
    console
  };
}

function loadGas() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
  const services = makeServices();
  const ctx = vm.createContext(Object.assign({ Date, JSON, Math, Number, String, Object, Array, RegExp, Error, parseInt, isNaN }, services));
  vm.runInContext(code, ctx, { filename: 'Code.gs' });
  return { ctx, services };
}

module.exports = { loadGas };
