"""PDF 안의 내부 링크(목차)에서 앵커 id → 쪽 번호 표를 만든다.
usage: python pages.py <pdf> <merged.html> <out.json>
Chromium 은 링크 순서를 문서 순서대로 넣으므로, HTML 의 href 순서와 PDF 링크 순서를 짝짓는다."""
import json, re, sys
from pypdf import PdfReader

pdf, html, out = sys.argv[1:]
r = PdfReader(pdf)
page_index = {p.indirect_reference.idnum: i for i, p in enumerate(r.pages)}
named = r.named_destinations


def dest_page(d):
    if isinstance(d, str) or hasattr(d, "startswith"):
        nd = named.get(str(d))
        return None if nd is None else r.get_destination_page_number(nd)
    try:
        return page_index.get(d[0].idnum)
    except Exception:
        return None


targets = []
for p in r.pages:
    for a in p.get("/Annots") or []:
        a = a.get_object()
        if a.get("/Subtype") != "/Link":
            continue
        d = a.get("/Dest")
        if d is None and a.get("/A") is not None:
            d = a["/A"].get("/D")
        if d is None:
            continue
        targets.append(dest_page(d))

hrefs = re.findall(r'href="#([^"]+)"', open(html, encoding="utf-8").read())
print("links in pdf", len(targets), "hrefs", len(hrefs))
m = {}
if len(targets) == len(hrefs):
    for h, t in zip(hrefs, targets):
        if t is not None:
            m[h] = t + 1
else:
    # 이름 있는 대상(id 그대로)을 쓰는 경우
    for k in named:
        m[str(k)] = r.get_destination_page_number(named[k]) + 1
json.dump(m, open(out, "w"), ensure_ascii=False)
print("mapped", len(m), "pages", len(r.pages))
