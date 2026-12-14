/*
 * 사이트 설정 — 운영 중 바꾸는 값은 이 파일에만 모아 둠
 * 수정 후 저장소 main에 반영하면 1~2분 뒤 사이트 반영
 * ※ CATEGORIES·DIVISIONS를 바꾸면 apps-script/Code.gs의 CONFIG도 같이 수정(서버 검증 기준)
 */
window.SITE = {
  // Apps Script 웹 앱 URL(배포 후 받은 https://script.google.com/macros/s/…/exec)
  // 비워 두면 접수·현황·공지 기능이 '준비 중'으로 표시
  API_URL: 'https://script.google.com/macros/s/AKfycbz3nnMLLkOjNo-me4FMdh8MmuIDayDjwmLjQW0Em2hybXAwWku98gQmjQkhOJSBN5fiiQ/exec',

  // 사이트 공개 주소(QR 생성 기준). 끝에 / 포함
  BASE_URL: 'https://gama0016.github.io/counsil/',

  ORG_NAME: '연암대학교 총학생회',
  // 총학생회 명칭(憶傳). 기수가 정해지면 예: '제○대 억전'. 비워 두면 표시 안 함
  TERM_NAME: '억전',
  // 한 줄 소개(꼬리말·첫 화면). 비워 두면 기본 문구
  SLOGAN: '',

  // 홈 화면 왼쪽 팝업 배너. 비워 두면(null) 미표시.
  // id를 바꾸면 '24시간 보지 않기'를 눌렀던 학생에게도 새 배너가 다시 보임
  BANNER: {
    id: 'open-2026',
    eyebrow: '새 소식',
    title: '억전 소통사이트 개설',
    text: '이제 이름·학번 없이 건의·질문을 남길 수 있습니다. 질문은 48시간, 건의는 12일 안에 답변합니다.',
    linkText: '건의·질문 남기기',
    link: 'submit.html'
  },

  // 첫 화면 처리 현황 숫자를 보여 줄 최소 접수 건수. 이보다 적으면 숫자 대신 약속(48시간·12일·익명) 표시
  STATS_MIN: 5,

  // 공식 인스타그램 계정(예: 'yonam_council'). 비워 두면 링크 미표시
  INSTAGRAM: '',
  // 공식 문의 메일(공용 계정). 비워 두면 미표시. 개인 메일·전화번호 입력 금지
  EMAIL: '',

  // 건의 분류 — 건의사항 대장 기준. hint = 접수 화면 안내
  CATEGORIES: [
    { name: '복지', hint: '물품 대여·휴게 공간·간식' },
    { name: '제휴', hint: '할인·제휴 업체 요청' },
    { name: '행사', hint: '축제·행사 요청' },
    { name: '시설', hint: '강의실·편의시설·기숙사' },
    { name: '학사', hint: '수업·시험·학사 일정' },
    { name: '기타', hint: '그 밖의 모든 것' }
  ],

  // 계열(선택 입력) — 확인 필요: 2027학년도 학과 편제 기준으로 수정
  DIVISIONS: ['스마트원예계열', '스마트축산계열', '동물보호계열'],

  // 장소별 QR — src 값은 영문 소문자·숫자만(접수 시 '유입 경로'로 기록, 개인 식별 정보 아님)
  LOCATIONS: [
    { src: 'office',    name: '총학생회실' },
    { src: 'cafeteria', name: '학생식당·매점' },
    { src: 'cafe',      name: '연암카페' },
    { src: 'dorm',      name: '기숙사' },
    { src: 'library',   name: '도서관' },
    { src: 'insta',     name: '인스타그램' },
    { src: 'everytime', name: '에브리타임' }
  ]
};
