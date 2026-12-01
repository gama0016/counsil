"""학칙 HWP→HTML 결과를 하나의 인쇄용 HTML + 규정별 마크다운 + 조문 색인으로 합친다.

usage: python build.py <html_dir> <out_dir>
"""
import json
import os
import re
import sys
from lxml import etree

HTML_DIR, OUT = sys.argv[1], sys.argv[2]
NS = "http://www.w3.org/1999/xhtml"
X = "{%s}" % NS

PARTS = {
    "2": "제2편 학칙 및 시행세칙",
    "3": "제3편 산학행정(학생)",
    "4": "제4편 학사행정",
    "8": "제8편 기타",
}
# (원본 폴더명, 규정 번호, 규정명, 소관)
DOCS = [
    ("2-1", "2-1", "연암대학교 학칙", "교무처"),
    ("2-2", "2-2", "학사운영규정", "교무처"),
    ("2-3", "2-3", "전공심화과정운영규정", "교무처"),
    ("2.4", "2-4", "차세대농업기술대학원운영규정", "차세대농업기술대학원"),
    ("3-3 연암기사자격검정규정", "3-3", "연암기사자격검정규정", "학생홍보처"),
    ("3-6 장학생선발규정", "3-6", "장학생선발규정", "학생홍보처"),
    ("3-7 학생준칙", "3-7", "학생준칙", "학생홍보처"),
    ("3-10 동아리운영규정", "3-10", "동아리운영규정", "학생홍보처"),
    ("3-11 장애학생지원규정", "3-11", "장애학생지원규정", "학생홍보처"),
    ("3-22 성희롱성폭행예방및처리규정", "3-22", "성희롱·성폭행 예방 및 처리 규정", "학생홍보처"),
    ("3-23 현장실습학기제규정", "3-23", "현장실습학기제규정", "학생홍보처"),
    ("4-9 시간제등록운영규정", "4-9", "시간제등록운영규정", "교무처"),
    ("4-13 계절학기제운영규정", "4-13", "계절학기제 운영규정", "교무처"),
    ("4-14 해외실습학기제운영규칙", "4-14", "해외실습학기제 운영규정", "학생홍보처"),
    ("8-1 학생회 회칙", "8-1", "학생회 회칙", "총학생회"),
    ("8-2 학생회장선거규약", "8-2", "학생회장선거규약", "총학생회"),
    ("8-3 총동문회 회칙", "8-3", "연암대학교 총동문회 회칙", "총동문회"),
    ("8-4 총동문장학회 회칙", "8-4", "연암대학교 총동문장학회 회칙", "총동문회"),
]

RE_CHAP = re.compile(r"^\s*제\s*(\d+)\s*장\s*(.*)$")
RE_ART = re.compile(r"^\s*제\s*(\d+)\s*조?(?:\s*의\s*(\d+))?\s*(?:[\(（]\s*([^)）]{1,40}?)\s*[\)）]|(삭\s*제))")
RE_ADD = re.compile(r"^\s*부\s*칙\s*(.*)$")


def norm(s):
    return re.sub(r"\s+", " ", (s or "").replace("\r", "").replace(" ", " ")).strip()


def text_of(el):
    return norm("".join(el.itertext()))


def own_text(el):
    """하위 표의 글자는 빼고 문단 자신의 글자만."""
    out = [el.text or ""]
    for ch in el:
        if isinstance(ch.tag, str) and ch.tag == X + "table":
            pass
        elif isinstance(ch.tag, str):
            out.append(own_text(ch))
        out.append(ch.tail or "")
    return "".join(out)


def scope_css(css, scope):
    """모든 선택자 앞에 .scope 를 붙이고 글꼴을 나눔 글꼴로 바꾼다."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    out = []
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", css):
        sels, body = m.group(1).strip(), m.group(2)
        if not sels or sels.startswith("@"):
            continue
        new = []
        for s in sels.split(","):
            s = s.strip()
            if not s or s.startswith("."+" ") or s == ".":
                continue
            if s in ("body", "html"):
                continue
            if s.startswith(". "):  # hwp5html 이 이름 없는 스타일에 만드는 잘못된 선택자
                continue
            new.append(f".{scope} {s}")
        if not new:
            continue

        def font(mm):
            v = mm.group(1)
            fam = '"NanumGothic", sans-serif' if re.search(r"돋움|굴림|고딕|Gothic|HY|헤드|견고딕|맑은", v) else '"NanumMyeongjo", serif'
            return f"font-family: {fam};"
        body = re.sub(r"font-family:\s*([^;]+);", font, body)
        out.append(", ".join(new) + " {" + body + "}")
    return "\n".join(out)


def is_empty_p(p):
    return p.tag == X + "p" and not text_of(p) and not p.xpath(".//*[local-name()='img' or local-name()='table']")


def in_table(el):
    return bool(el.xpath("ancestor::*[local-name()='table']"))


def table_md(tbl):
    grid = {}
    r = 0
    for tr in tbl.xpath("./*[local-name()='tr'] | ./*/*[local-name()='tr']"):
        c = 0
        for td in tr.xpath("./*[local-name()='td' or local-name()='th']"):
            while (r, c) in grid:
                c += 1
            t = " / ".join(x for x in (norm("".join(p.itertext())) for p in td.xpath(".//*[local-name()='p']")) if x)
            if not t:
                t = text_of(td)
            t = t.replace("|", "∣")
            rs = int(td.get("rowspan", "1") or 1)
            cs = int(td.get("colspan", "1") or 1)
            for dr in range(rs):
                for dc in range(cs):
                    grid[(r + dr, c + dc)] = t if dc == 0 else ""
            c += cs
        r += 1
    if not grid:
        return ""
    nr = max(k[0] for k in grid) + 1
    w = max(k[1] for k in grid) + 1
    rows = [[grid.get((i, j), "") for j in range(w)] for i in range(nr)]
    rows = [x for x in rows if any(x)]
    if not rows:
        return ""
    if w == 1:
        return "\n".join("> " + x[0] for x in rows)
    lines = ["| " + " | ".join(rows[0]) + " |", "|" + "---|" * w]
    lines += ["| " + " | ".join(x) + " |" for x in rows[1:]]
    return "\n".join(lines)


def block_md(el):
    """본문 블록 하나를 마크다운으로 (표 안 표는 표로)."""
    if el.tag == X + "table":
        return table_md(el)
    return text_of(el)


css_all = []
body_all = []
index = []  # 규정별 장·조 목록
md_files = []

doc_count = 0
for folder, no, title, dept in DOCS:
    doc_count += 1
    scope = f"d{doc_count}"
    path = os.path.join(HTML_DIR, folder, "index.xhtml")
    tree = etree.parse(path, etree.XMLParser(huge_tree=True, recover=True))
    root = tree.getroot()
    head_css = "".join(root.xpath("//*[local-name()='style']/text()"))
    file_css = open(os.path.join(HTML_DIR, folder, "styles.css"), encoding="utf-8").read()
    css_all.append(scope_css(file_css + "\n" + head_css, scope))

    body = root.find(X + "body")
    # 머리말·꼬리말 제거
    for el in body.xpath(".//*[contains(@class,'HeaderArea') or contains(@class,'FooterArea')]"):
        el.getparent().remove(el)
    # 이미지 경로
    for img in body.iter(X + "img"):
        src = img.get("src", "")
        img.set("src", f"img/{scope}/" + os.path.basename(src))

    entry = {"no": no, "title": title, "dept": dept, "part": PARTS[no.split("-")[0]],
             "id": f"r{no}", "chapters": []}
    cur_chap = None
    in_addenda = False
    seen_art = set()
    md = [f"# [{no}] {title}", "", f"- 편: {entry['part']}", f"- 소관: {dept}",
          f"- 원본 파일: {folder}.hwp", ""]

    paras = list(body.iter(X + "p"))
    # 빈 문단 연속 정리 (표 밖만)
    prev_empty = False
    for p in paras:
        if in_table(p):
            continue
        e = is_empty_p(p)
        if e and prev_empty and p.getparent() is not None:
            p.getparent().remove(p)
            continue
        prev_empty = e

    # 표 밖 블록(문단·표)을 문서 순서대로 훑어 장·조·부칙 표시 + 마크다운
    for el in body.iter(X + "p", X + "table"):
        if in_table(el):
            continue
        if el.tag == X + "table":
            t = table_md(el)
            key = re.sub(r"[\s>]", "", t)
            recent = {re.sub(r"[\s#>]", "", x) for x in md[-6:]}
            if t and key not in recent and not any(key and key in r for r in recent):
                md += ["", t, ""]
            continue
        t = norm(own_text(el))
        t_full = text_of(el)
        if not t and RE_CHAP.match(t_full) and len(t_full) < 40:
            t = t_full  # 장 제목이 문단 속 테두리 표에 들어 있는 경우
        if not t:
            continue
        m_ch = RE_CHAP.match(t)
        m_ar = RE_ART.match(t)
        m_ad = RE_ADD.match(t)
        if not in_addenda and m_ch and len(t) < 40:
            n = m_ch.group(1)
            name = norm(m_ch.group(2))
            cur_chap = {"n": n, "name": name, "id": f"{entry['id']}-c{n}", "arts": []}
            entry["chapters"].append(cur_chap)
            el.tag = X + "h3"
            el.set("id", cur_chap["id"])
            el.set("class", (el.get("class", "") + " chap").strip())
            md += ["", f"## 제{n}장 {name}", ""]
        elif not in_addenda and m_ar:
            n = m_ar.group(1) + (f"의{m_ar.group(2)}" if m_ar.group(2) else "")
            if n in seen_art:
                md.append(t)
                continue
            seen_art.add(n)
            aid = f"{entry['id']}-a{n}"
            if cur_chap is None:
                cur_chap = {"n": "", "name": "", "id": "", "arts": []}
                entry["chapters"].append(cur_chap)
            cur_chap["arts"].append({"n": n, "name": norm(m_ar.group(3) or "삭제"), "id": aid})
            el.tag = X + "h4"
            el.set("id", aid)
            el.set("class", (el.get("class", "") + " art").strip())
            md += ["", f"### 제{n}조({norm(m_ar.group(3) or "삭제")})", t[m_ar.end():].strip()]
        elif m_ad and len(t) < 30:
            if not in_addenda:
                in_addenda = True
                el.tag = X + "h3"
                el.set("id", f"{entry['id']}-add")
                el.set("class", (el.get("class", "") + " chap").strip())
                entry["addenda"] = f"{entry['id']}-add"
            md += ["", "## 부칙" + (f" {m_ad.group(1)}" if m_ad.group(1) else ""), ""]
        elif re.match(r"^\s*제\s*\d+\s*절", t) and len(t) < 40:
            md += ["", f"**{t}**", ""]
        else:
            if re.sub(r"\s", "", t) not in {re.sub(r"[\s#>*]", "", x) for x in md[-4:]}:
                md.append(t)

    inner = "".join(etree.tostring(c, encoding="unicode", method="html") for c in body)
    inner = inner.replace("&#13;", "").replace("\r", "")
    inner = re.sub(r'\s+xmlns="[^"]+"', "", inner)
    body_all.append((entry, scope, inner))
    index.append(entry)
    md_text = "\n".join(md)
    md_text = re.sub(r"\n{3,}", "\n\n", md_text)
    md_files.append((no, title, md_text))

# ---------- 인쇄용 HTML ----------
def toc_html():
    h = ['<section class="toc" id="toc"><h1 class="toc-h">목 차</h1>']
    part = None
    for e in index:
        if e["part"] != part:
            part = e["part"]
            h.append(f'<div class="toc-part">{part}</div>')
        h.append(f'<div class="toc-doc"><a href="#{e["id"]}"><span class="no">{e["no"]}</span> {e["title"]}'
                 f' <span class="dept">[{e["dept"]}]</span><span class="pg" data-for="{e["id"]}"></span></a></div>')
        chs = [c for c in e["chapters"] if c["id"]]
        if chs:
            h.append('<div class="toc-chaps">')
            for c in chs:
                h.append(f'<a href="#{c["id"]}">제{c["n"]}장 {c["name"]}<span class="pg" data-for="{c["id"]}"></span></a>')
            h.append("</div>")
    h.append("</section>")
    return "\n".join(h)


def doc_toc(e):
    h = [f'<div class="doc-toc">']
    for c in e["chapters"]:
        if c["id"]:
            h.append(f'<div class="dt-chap">제{c["n"]}장 {c["name"]}</div>')
        h.append('<div class="dt-arts">')
        for a in c["arts"]:
            h.append(f'<a href="#{a["id"]}">제{a["n"]}조 {a["name"]}<span class="pg" data-for="{a["id"]}"></span></a>')
        h.append("</div>")
    h.append("</div>")
    return "\n".join(h)


parts_html = []
part = None
for e, scope, inner in body_all:
    if e["part"] != part:
        part = e["part"]
        pid = "p" + e["no"].split("-")[0]
        parts_html.append(f'<section class="part-div" id="{pid}"><h1>{part}</h1><ul>'
                          + "".join(f'<li>{x["no"]} {x["title"]}</li>' for x in index if x["part"] == part)
                          + "</ul></section>")
    n_art = sum(len(c["arts"]) for c in e["chapters"])
    parts_html.append(
        f'<section class="doc-head" ><h2 id="{e["id"]}">[{e["no"]}] {e["title"]}</h2>'
        f'<div class="meta">{e["part"]} · 소관 {e["dept"]} · 조문 {n_art}개</div>'
        f'{doc_toc(e)}</section>'
        f'<section class="doc {scope}">{inner}</section>')

PRINT_CSS = """
@page { size: A4; margin: 16mm 16mm 16mm 16mm; }
html, body { margin:0; padding:0; background:#fff; }
body { font-family: "NanumMyeongjo", serif; color:#111; }
:where(h1,h2,h3,h4) { font: inherit; margin: 0; }
.cover { height: 260mm; display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; break-after: page; font-family:"NanumSquare","NanumGothic",sans-serif; }
.cover .t1 { font-size: 34pt; font-weight: 800; letter-spacing: 2px; }
.cover .t2 { font-size: 16pt; margin-top: 10mm; color:#444; }
.cover .t3 { font-size: 11pt; margin-top: 40mm; color:#666; line-height:1.8; }
.toc { break-after: page; font-family:"NanumGothic",sans-serif; font-size: 9.5pt; }
.toc-h { font-size: 20pt !important; font-weight: 800 !important; text-align:center; margin-bottom: 6mm !important; font-family:"NanumSquare",sans-serif !important; }
.toc-part { font-weight: 800; font-size: 12pt; margin: 5mm 0 2mm; border-bottom: 1.5px solid #333; padding-bottom: 1mm; }
.toc-doc a { display:flex; font-weight:700; font-size: 10.5pt; margin-top: 2mm; }
.toc a { color:#111; text-decoration:none; }
.toc-chaps { columns: 2; column-gap: 8mm; padding-left: 6mm; color:#333; font-size: 8.8pt; }
.toc-chaps a { display:flex; break-inside: avoid; line-height:1.55; }
.pg { margin-left:auto; padding-left: 3mm; font-variant-numeric: tabular-nums; }
.toc-doc .dept { font-weight:400; color:#666; font-size:9pt; margin-left:2mm; }
.toc-doc .no { display:inline-block; min-width: 11mm; color:#555; }
.part-div { break-before: page; break-after: page; height: 250mm; display:flex; flex-direction:column; justify-content:center; padding-left: 20mm; font-family:"NanumSquare","NanumGothic",sans-serif; }
.part-div h1 { font-size: 28pt !important; font-weight: 800 !important; border-left: 4mm solid #c8102e; padding-left: 6mm; }
.part-div ul { margin-top: 10mm; font-size: 13pt; line-height: 2; list-style: none; padding-left: 10mm; color:#333; }
.doc-head { break-before: page; font-family:"NanumGothic",sans-serif; }
.doc-head h2 { font-size: 18pt !important; font-weight: 800 !important; font-family:"NanumSquare",sans-serif !important; border-bottom: 2px solid #111; padding-bottom: 2mm; }
.doc-head .meta { color:#555; font-size: 9pt; margin: 2mm 0 4mm; }
.doc-toc { font-size: 8.5pt; color:#222; }
.dt-chap { font-weight: 700; margin-top: 2mm; }
.dt-arts { columns: 2; column-gap: 8mm; padding-left: 4mm; }
.dt-arts a { display:flex; color:#222; text-decoration:none; line-height:1.5; break-inside: avoid; }
.doc { break-before: page; }
.doc .Paper { width:auto !important; border:none !important; margin:0 !important; background:none !important; }
.doc .HeaderPageFooter { margin: 0 !important; position: static !important; }
.doc .Page { padding: 0 !important; }
.doc table { max-width: 100%; page-break-inside: auto; }
.doc tr { break-inside: avoid; }
.doc img { max-width: 100%; }
.doc h3.chap { break-after: avoid; }
.doc h4.art { break-after: avoid; }
"""

cover = """<section class="cover"><div class="t1">연암대학교 규정집</div>
<div class="t2">학생자치·학사·장학 관련 규정 18종 합본</div>
<div class="t3">총학생회 운영 참고용 · 원본 HWP 18개 파일 통합<br/>2026. 12. 1. 편집</div></section>"""

html = ("<!doctype html><html lang='ko'><head><meta charset='utf-8'><title>연암대학교 규정집</title>"
        f"<style>{chr(10).join(css_all)}</style><style>{PRINT_CSS}</style></head><body>"
        + cover + toc_html() + "\n".join(parts_html) + "</body></html>")

os.makedirs(OUT, exist_ok=True)
open(os.path.join(OUT, "merged.html"), "w", encoding="utf-8").write(html)
json.dump(index, open(os.path.join(OUT, "index.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
os.makedirs(os.path.join(OUT, "md"), exist_ok=True)
for no, title, text in md_files:
    fn = f"{no} {title}.md".replace("·", "").replace(" ", "_")
    open(os.path.join(OUT, "md", fn), "w", encoding="utf-8").write(text)
print("docs", len(index), "arts", sum(len(c["arts"]) for e in index for c in e["chapters"]))
for e in index:
    print(e["no"], e["title"], "장", len([c for c in e["chapters"] if c["id"]]),
          "조", sum(len(c["arts"]) for c in e["chapters"]), "부칙" if e.get("addenda") else "")
