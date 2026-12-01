# 연암대학교 규정집 (총학생회 참고용)

원본: 대학 규정 HWP 18개 (학칙·학사·학생·장학·학생회·동문회). 2026.12.1 변환.

## 파일

| 파일 | 용도 |
|---|---|
| `연암대학교_규정집_합본.pdf` | 18개 규정 합본 (175쪽). 표지 → 전체 목차(쪽 번호) → 편 간지 → 규정별 조문 목차 → 원문. PDF 책갈피로 편·규정·장·조 이동, 목차 클릭 이동 가능 |
| `TOPICS.md` | **총학생회 업무별 바로가기** (조직·재정·선거·행사·동아리·장학·학생 권익) + 규정 간 차이·공백 |
| `INDEX.md` | 전체 장·조 제목 색인 (536개 조문, 쪽 번호 포함) |
| `text/*.md` | 규정별 전문 (표 포함). 조문은 `### 제N조(제목)` 형식 |
| `_build/` | 다시 만들 때 쓰는 스크립트 |

## 수록 규정

| 편 | 번호 | 규정 |
|---|---|---|
| 제2편 학칙 및 시행세칙 | 2-1 ~ 2-4 | 학칙, 학사운영규정, 전공심화과정운영규정, 차세대농업기술대학원운영규정 |
| 제3편 산학행정(학생) | 3-3, 3-6, 3-7, 3-10, 3-11, 3-22, 3-23 | 연암기사자격검정, 장학생선발, 학생준칙, 동아리운영, 장애학생지원, 성희롱·성폭행 예방 및 처리, 현장실습학기제 |
| 제4편 학사행정 | 4-9, 4-13, 4-14 | 시간제등록, 계절학기제, 해외실습학기제 |
| 제8편 기타 | 8-1 ~ 8-4 | 학생회 회칙, 학생회장선거규약, 총동문회 회칙, 총동문장학회 회칙 |

## 규정이 바뀌었을 때 다시 만들기

```bash
python3 -m venv .venv && .venv/bin/pip install "setuptools<70" wheel && .venv/bin/pip install --no-build-isolation pyhwp six lxml olefile cryptography
```

1. HWP마다 `hwp5html --output html/<파일명> <파일>.hwp`
2. `_build/build.py`의 `DOCS` 목록 수정 후 `python build.py html out` → `out/merged.html`, `out/md/`, `out/index.json`
3. 이미지: `html/<폴더>/bindata/*` → `out/img/d<순번>/`
4. 쪽 번호 2회 렌더: `node render.js out/merged.html pass1.pdf` → `python pages.py pass1.pdf out/merged.html pages.json` → `node render.js out/merged.html final.pdf pages.json`
5. `python make_index.py out/index.json pages.json INDEX.md`, 그다음 `TOPICS.md`의 조문 번호·쪽 번호를 손으로 확인
