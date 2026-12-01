"""index.json + pages.json → INDEX.md (규정·장·조 전체 색인, PDF 쪽 포함)
usage: python make_index.py <index.json> <pages.json> <out.md>"""
import json, sys

idx = json.load(open(sys.argv[1], encoding="utf-8"))
pg = json.load(open(sys.argv[2], encoding="utf-8"))
L = ["# 규정 조문 색인 (INDEX)", "",
     "> 18개 규정의 장·조 제목 전체 목록. `p.N` = 합본 PDF 쪽 번호. 본문은 `text/<번호>_*.md`에서 `### 제N조(` 로 찾는다.", "",
     "## 규정 목록", "",
     "| 번호 | 규정명 | 소관 | 조문 수 | PDF 시작 | 본문 파일 |", "|---|---|---|---|---|---|"]
for e in idx:
    n = sum(len(c["arts"]) for c in e["chapters"])
    fn = f"{e['no']} {e['title']}.md".replace("·", "").replace(" ", "_")
    L.append(f"| {e['no']} | {e['title']} | {e['dept']} | {n} | p.{pg.get(e['id'], '')} | `text/{fn}` |")
L.append("")
for e in idx:
    L += ["", f"## [{e['no']}] {e['title']}  (p.{pg.get(e['id'], '')})", ""]
    for c in e["chapters"]:
        if c["id"]:
            L.append(f"- **제{c['n']}장 {c['name']}** (p.{pg.get(c['id'], '')})")
        arts = "; ".join(f"{a['n']}조 {a['name']} p.{pg.get(a['id'], '')}" for a in c["arts"])
        if arts:
            L.append(("  - " if c["id"] else "- ") + arts)
    if e.get("addenda"):
        L.append("- 부칙 (규정 끝, 제·개정 연혁)")
open(sys.argv[3], "w", encoding="utf-8").write("\n".join(L) + "\n")
