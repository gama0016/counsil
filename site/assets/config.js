/*
 * 사이트 설정 — 운영 중 바꾸는 값은 이 파일에만 모아 둠
 * 수정 후 저장소에 커밋하면 1~2분 뒤 사이트 반영
 */
window.SITE = {
  // Apps Script 웹 앱 URL(배포 후 받은 https://script.google.com/macros/s/…/exec)
  // 비워 두면 접수·현황 기능이 '준비 중'으로 표시
  API_URL: '',

  // 사이트 공개 주소(QR 생성 기준). 끝에 / 포함
  BASE_URL: 'https://gama0016.github.io/counsil/',

  // 'campaign' = 유세 기간(후보 표기) / 'office' = 당선 후(총과대단 표기)
  PHASE: 'campaign',

  TEAM_NAME: "스마트원예계열 총과대단 '개화'",
  CANDIDATE_NAME: "스마트원예계열 총과대단 후보 '개화'",
  SLOGAN: '너의 목소리로, 우리의 개화로.',

  // 인스타그램 계정(확정 후 입력, 예: 'gaehwa_2027'). 비워 두면 링크 미표시
  INSTAGRAM: '',

  // 장소별 QR — src 값은 영문 소문자·숫자만(접수 시 '유입 경로'로 기록, 개인 식별 정보 아님)
  LOCATIONS: [
    { src: 'cafe',    name: '연암카페' },
    { src: 'hort',    name: '원예관' },
    { src: 'dorm',    name: '기숙사' },
    { src: 'cafeteria', name: '학생식당·매점' },
    { src: 'insta',   name: '인스타그램' },
    { src: 'everytime', name: '에브리타임' }
  ]
};
