"""表紙画像がない投稿の表紙（カルーセルの1枚目）を作る。GitHub Actions で公開の前に動く。
content/posts/post-NNN.json があって content/posts/covers/NNN.jpg がないものだけ作る。"""
import glob, html, io, json, os
from playwright.sync_api import sync_playwright
from PIL import Image
e = html.escape; TOTAL = 6
HERE = os.path.dirname(os.path.abspath(__file__))
MARK_W = '''<svg width="{s}" height="{s}" viewBox="0 0 110 110" aria-hidden="true">
<rect x="5" y="15" width="26" height="26" rx="4" fill="{c}"/><rect x="5" y="47" width="26" height="26" rx="4" fill="{c}"/>
<rect x="5" y="79" width="26" height="26" rx="4" fill="{c}"/><rect x="37" y="79" width="26" height="26" rx="4" fill="{c}"/>
<rect x="69" y="79" width="26" height="26" rx="4" fill="{c}"/><rect x="69" y="47" width="26" height="26" rx="4" fill="{c}"/>
<rect x="78" y="4" width="26" height="26" rx="4" fill="#FF8A00"/></svg>'''
ARROW = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="{c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>'
CSS = '''
@import url('https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=Zen+Kaku+Gothic+New:wght@500;700;900&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
body{width:1080px;height:1350px;font-family:'Zen Kaku Gothic New','Noto Sans CJK JP',sans-serif}
.s{position:relative;width:1080px;height:1350px;padding:88px 96px;display:flex;flex-direction:column;overflow:hidden}
.dark{background:#2B2B2B;color:#fff}
.en{font-family:'Archivo',sans-serif}
.top{display:flex;justify-content:space-between;align-items:center}
.lab{display:flex;align-items:center;gap:16px;font-family:'Archivo',sans-serif;font-size:26px;font-weight:700;letter-spacing:.24em}
.sq{width:22px;height:22px;border-radius:4px;background:#FF8A00}
.pg{font-family:'Archivo',sans-serif;font-size:24px;font-weight:600;letter-spacing:.1em;opacity:.75}
.mid{flex-grow:1;display:flex;flex-direction:column;justify-content:center;gap:44px}
h2{font-size:80px;font-weight:900;line-height:1.25}
.foot{display:flex;justify-content:space-between;align-items:center;gap:24px}
.brand{display:flex;align-items:center;gap:14px;font-family:'Archivo',sans-serif;font-size:34px;font-weight:800}
.pill{display:inline-flex;align-items:center;height:64px;padding:0 28px;border-radius:32px;background:#FF8A00;color:#2B2B2B;font-size:28px;font-weight:900;align-self:flex-start}
'''
def page_html(d):
    big = MARK_W.format(s=980, c="#333333").replace('fill="#FF8A00"', 'fill="#333333"', 1)
    inner = f'''
    <div style="position:absolute;right:-330px;bottom:-250px">{big}</div>
    <div style="position:relative;display:flex;flex-direction:column;gap:36px">
    <div class="pill">{e(d['field'])}</div>
    <p class="en" style="font-size:{d.get('name_size',150)}px;font-weight:800;line-height:1;color:#FF8A00;word-break:break-word">{e(d['short_name'])}</p>
    <p class="en" style="font-size:30px;font-weight:700;line-height:1.4">{e(d['full_name'])}</p>
    <h2 style="font-size:72px;white-space:pre-line">{e(d['catch'])}</h2>
    </div>'''
    h = f'''<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>{CSS}</style></head><body>
    <div class="s dark"><div class="top"><div class="lab"><div class="sq"></div>STUDENT CHAPTER #{d['number']}</div><div class="pg">01 / {TOTAL:02d}</div></div>
    <div class="mid">{inner}</div><div class="foot"><div class="brand">{MARK_W.format(s=48, c="#FFFFFF")}UNION</div>{ARROW.format(c="#FF8A00")}</div></div></body></html>'''
    return h


todo = []
for p in sorted(glob.glob(os.path.join(HERE, "content", "posts", "post-*.json"))):
    n = os.path.basename(p)[5:8]
    out = os.path.join(HERE, "content", "posts", "covers", f"{n}.jpg")
    d = json.load(open(p, encoding="utf-8"))
    # 表紙に必要な項目がそろっている投稿だけ作る（IEEE の post-000 などは対象外）
    if not os.path.exists(out) and all(d.get(k) for k in ("number", "field", "short_name", "full_name", "catch")):
        todo.append((d, out))
if todo:
    with sync_playwright() as pw:
        b = pw.chromium.launch(); pg = b.new_page(viewport={"width": 1080, "height": 1350})
        for d, out in todo:
            pg.set_content(page_html(d), wait_until="networkidle"); pg.wait_for_timeout(600)
            im = Image.open(io.BytesIO(pg.screenshot())).convert("RGB").resize((540, 675), Image.LANCZOS)
            im.save(out, quality=82); print("表紙を作りました:", out)
        b.close()
else:
    print("表紙：新しく作るものはありません")
