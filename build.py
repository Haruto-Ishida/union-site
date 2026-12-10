#!/usr/bin/env python3
"""UNION サイトをつくるスクリプト

使い方:  python3 build.py
  content/ の中身（団体の一覧・投稿データ・お知らせ・設定）と src/ のひな形から、
  公開用のページを public/ に書き出します。
  `firebase deploy` のときは firebase.json の設定で自動で動きます。

新しい団体を紹介したら:
  1. Discord 用に作った post-00X.json を content/posts/ に入れる
  2. その中の "site" に posted（投稿日）と instagram（投稿のURL）と from（出発地）を書く
  3. カルーセルの1枚目の画像を content/posts/covers/00X.jpg（または .png）として入れる
  4. python3 build.py（または firebase deploy）
  これで、トップの到着案内・お知らせ・SNSの更新・到着案内ページ・地球の航路まで反映されます。
"""
import datetime as dt
import glob
import html
import json
import os
import re
import shutil

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")
CONTENT = os.path.join(ROOT, "content")
OUT = os.path.join(ROOT, "public")

DEST = [35.4844, 139.6218]          # 神奈川大学
BAY = [35.45, 139.65]               # 横浜港
STAGES = {"air": ["準備中", "搭乗中", "出発", "飛行中", "到着"],
          "sea": ["準備中", "乗船中", "出航", "航行中", "到着"]}
WEEKDAYS = "月火水木金土日"

SITE_URL = "https://global-academic-network-union.web.app/"
PAGES = [  # (ファイル名, src/pages の名前, ページ名, 説明)
    ("index.html", "home", None, "KUグローバル学術ネットワーク UNIONは、大学や学部をこえて学び合う学生コミュニティです。勉強会や発表会、チームでの挑戦を重ねながら、国際学会や学生団体の学生支部づくりを推進しています。"),
    ("arrivals.html", "arrivals", "到着案内", "UNIONが紹介する国際学会・学生団体の一覧と、学生支部づくりの進み具合。"),
    ("about.html", "about", "団体紹介・運営紹介", "UNIONが大切にしていることと、運営メンバーの紹介。"),
    ("history.html", "history", "UNIONのあゆみ", "UNIONを始めたきっかけと、これまでの出来事。"),
    ("activities.html", "activities", "活動内容", "UNION Study・Talks・Lab・Builds と、学生支部ができるまでの流れ。"),
    ("reports.html", "reports", "活動報告", "UNIONの活動の記録。"),
    ("faq.html", "faq", "よくある質問", "UNIONへの参加の方法や、よくある質問。"),
    ("faculty.html", "faculty", "教員の方へ", "学生支部の顧問をお願いしたい先生方へ。UNIONが目指すことと、学会ごとの条件。"),
    ("contact.html", "contact", "お問い合わせ", "UNIONへのお問い合わせフォーム。"),
]
HASH_TO_FILE = {"home": "index.html", "arrivals": "arrivals.html", "about": "about.html", "history": "history.html",
                "activities": "activities.html", "reports": "reports.html", "faq": "faq.html",
                "faculty": "faculty.html", "contact": "contact.html"}
TOP_ANCHORS = ("board", "news", "sns", "join", "flow")

esc = html.escape


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def jdate(d):
    return f"{d.month}月{d.day}日（{WEEKDAYS[d.weekday()]}）"


# ---------------------------------------------------------------- データを集める
def collect():
    queue = load(os.path.join(CONTENT, "queue.json"))
    cities = load(os.path.join(CONTENT, "cities.json"))
    site = load(os.path.join(CONTENT, "site.json"))
    news = load(os.path.join(CONTENT, "news.json")).get("items", [])
    gates = queue["gates"]

    posts = {}
    for p in sorted(glob.glob(os.path.join(CONTENT, "posts", "post-*.json"))):
        d = load(p)
        posts[int(d["number"])] = d

    chapters = []
    for q in queue["chapters"]:
        n, gate = q["n"], q["gate"]
        mode = "sea" if gate == 1 else "air"
        post = posts.get(n)
        info = (post or {}).get("site", {})
        c = {"n": n, "name": q["name"], "gate": gate, "gateName": gates[gate - 1], "mode": mode,
             "link": q.get("link"), "linkKind": q.get("link_kind"),
             "stage": info.get("stage", 1 if info.get("posted") else 0),
             "from": info.get("from"), "posted": info.get("posted"), "instagram": info.get("instagram")}
        # 出発地から航路をつくる
        city = cities.get(c["from"] or "")
        if isinstance(city, dict):
            o = [city["lat"], city["lon"]]
            if mode == "air":
                wps = [o, DEST]
            else:
                wps = [o] + city.get("sea", []) + [BAY]
            c["route"] = {"mode": mode, "label": c["from"], "lat": o[0], "lon": o[1], "waypoints": wps}
        if post:
            c["detail"] = {
                "full": post.get("full_name", ""), "about": post.get("about", ""),
                "facts": post.get("facts", []), "activities": post.get("activities", []),
                "highlights": [[h.get("title", ""), h.get("when", ""), h.get("desc", "")] for h in post.get("highlights", [])],
                "requirements": post.get("requirements", []), "source": post.get("source_note", ""),
            }
        chapters.append(c)

    # 紹介日：最後に投稿した日の次の月曜・木曜から、まだ投稿していない団体に順に割り当てる（公開した日には左右されない）
    posted_dates = [dt.date.fromisoformat(c["posted"]) for c in chapters if c["posted"]]
    d = max(posted_dates) if posted_dates else dt.date.today() - dt.timedelta(days=1)
    for c in chapters:
        if c["posted"]:
            c["schedISO"] = c["posted"]
            continue
        if c["stage"] != 0:
            continue
        d += dt.timedelta(days=1)
        while d.weekday() not in (0, 3):  # 月・木
            d += dt.timedelta(days=1)
        c["sched"] = jdate(d)
        c["schedISO"] = d.isoformat()
    today = dt.date.today().isoformat()
    upcoming = [c for c in chapters if c["stage"] == 0 and c.get("schedISO", "") > today][:3]
    return chapters, gates, site, news, upcoming


# ---------------------------------------------------------------- 画像
def asset_ver(name):
    import hashlib
    with open(os.path.join(SRC, name), "rb") as f:
        return hashlib.md5(f.read()).hexdigest()[:8]


def copy_static():
    if os.path.exists(OUT):
        for name in os.listdir(OUT):
            if name.endswith(".html") or name in ("assets", "posts"):
                p = os.path.join(OUT, name)
                shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
    os.makedirs(os.path.join(OUT, "assets"), exist_ok=True)
    shutil.copy(os.path.join(SRC, "site.css"), os.path.join(OUT, "assets", "site.css"))
    shutil.copy(os.path.join(SRC, "site.js"), os.path.join(OUT, "assets", "site.js"))
    shutil.copy(os.path.join(SRC, "globe.js"), os.path.join(OUT, "assets", "globe.js"))


def copy_covers(chapters):
    os.makedirs(os.path.join(OUT, "posts"), exist_ok=True)
    try:
        from PIL import Image
    except ImportError:
        Image = None
    for c in chapters:
        for ext in ("jpg", "jpeg", "png"):
            src = os.path.join(CONTENT, "posts", "covers", f"{c['n']:03d}.{ext}")
            if os.path.exists(src):
                dst = os.path.join(OUT, "posts", f"{c['n']:03d}.jpg")
                if Image:
                    im = Image.open(src).convert("RGB")
                    im.thumbnail((540, 675))
                    im.save(dst, quality=84, optimize=True)
                else:
                    shutil.copy(src, dst)
                c["cover"] = f"posts/{c['n']:03d}.jpg"
                break


# ---------------------------------------------------------------- 部品
def news_html(chapters, extra):
    items = []
    for c in chapters:
        if c["posted"]:
            items.append({"date": c["posted"], "title": f"#{c['n']} {c['name']}を紹介しました", "url": c.get("instagram")})
    items += extra
    items.sort(key=lambda x: x["date"], reverse=True)
    out = []
    for it in items[:5]:
        d = it["date"].replace("-", ".")
        inner = f'<time datetime="{esc(it["date"])}">{d}</time><span>{esc(it["title"])}</span>'
        if it.get("url"):
            out.append(f'      <li><a href="{esc(it["url"])}" target="_blank" rel="noopener">{inner}<span class="sr">（新しいタブで開きます）</span></a></li>')
        else:
            out.append(f'      <li><div class="news-item">{inner}</div></li>')
    return "\n".join(out) or '      <li><div class="news-item"><span>お知らせはまだありません。</span></div></li>'


def sns_html(chapters):
    ps = sorted([c for c in chapters if c.get("cover") and c["posted"]], key=lambda c: c["posted"], reverse=True)
    out = []
    for c in ps:  # 全部の投稿（新しい順）。横にスライドして見る
        d = dt.date.fromisoformat(c["posted"])
        img = f'<img src="{c["cover"]}" width="540" height="675" loading="lazy" alt="#{c["n"]} {esc(c["name"])} の団体紹介（1枚目）">'
        cap = f'<p><b>#{c["n"]} {esc(c["name"])}</b><time datetime="{c["posted"]}">{d.month}月{d.day}日</time></p>'
        if c.get("instagram"):
            out.append(f'      <li><a href="{esc(c["instagram"])}" target="_blank" rel="noopener">{img}{cap}<span class="sr">（Instagramの投稿が新しいタブで開きます）</span></a></li>')
        else:
            out.append(f'      <li><div>{img}{cap}</div></li>')
    return "\n".join(out)


def sched_json(chapters):
    """メニューの「最近の搭乗」「次は」を、見た日に合わせてブラウザで書きかえるための予定表"""
    rows = []
    for c in chapters:
        if not c.get("schedISO"):
            continue
        full = (c.get("detail") or {}).get("full", "")
        paren = re.search(r"（(.+?)）", full)
        rows.append({"n": c["n"], "name": c["name"], "sub": paren.group(1) if paren else "", "date": c["schedISO"]})
    rows.sort(key=lambda r: r["date"])
    return '<script type="application/json" id="sched-data">' + json.dumps(rows, ensure_ascii=False) + "</script>"


def mega_today(chapters, upcoming):
    posted = sorted([c for c in chapters if c["posted"]], key=lambda c: c["posted"])
    lines = []
    if posted:
        c = posted[-1]
        full = (c.get("detail") or {}).get("full", "")
        paren = re.search(r"（(.+?)）", full)
        sub = f"（{paren.group(1)}）" if paren else ""
        lines.append(f'          <p><b>最近の搭乗</b>　UN{c["n"]:03d} {esc(c["name"])}{esc(sub)}</p>')
    if upcoming:
        u = upcoming[0]
        lines.append(f'          <p>次は{u["sched"]}、{esc(u["name"])}です。</p>')
    return "\n".join(lines)


def next_sentence(upcoming):
    if not upcoming:
        return ""
    u = upcoming[0]
    return f"<span id=\"next-sentence\">Discordでは、次は{u['sched']}に{esc(u['name'])}を紹介します。</span>"


def clean(fn):
    """公開アドレスの形（.html なし）。Firebase の cleanUrls で .html つきは転送になるので、最初からこの形でリンクする"""
    return "/" if fn == "index.html" else "/" + fn[:-5]


def fix_links(s, page):
    def rep(m):
        h = m.group(1)
        if h in HASH_TO_FILE:
            return f'href="{clean(HASH_TO_FILE[h])}"'
        if h in TOP_ANCHORS and page != "home":
            return f'href="/#{h}"'
        return m.group(0)
    return re.sub(r'href="#([a-z-]+)"', rep, s)


def set_current(s, filename):
    s = s.replace(' aria-current="page"', "")
    u = clean(filename)
    return s.replace(f'<a href="{u}">', f'<a href="{u}" aria-current="page">')


# ---------------------------------------------------------------- 書き出し
def build():
    chapters, gates, site, news, upcoming = collect()
    copy_static()
    copy_covers(chapters)

    header = read(os.path.join(SRC, "_header.html"))
    footer = read(os.path.join(SRC, "_footer.html"))
    tokens = {
        "N_TOTAL": str(len(chapters)),
        "N_BOARDING": str(sum(1 for c in chapters if c["stage"] >= 1)),
        "NEWS": news_html(chapters, news),
        "SNS_POSTS": sns_html(chapters),
        "NEXT_SENTENCE": next_sentence(upcoming),
        "SNS_INSTAGRAM": esc(site["sns"]["instagram"]),
        "SNS_X": esc(site["sns"]["x"]),
        "SNS_CONNPASS": esc(site["sns"]["connpass"]),
        "TICKER_TEXT": esc(site["ticker"]["text"]),
        "TICKER_URL": esc(site["ticker"]["url"]),
        "MEGA_TODAY": mega_today(chapters, upcoming),
        "SCHED_DATA": sched_json(chapters),
    }
    slim = [{k: c[k] for k in ("n", "name", "gate", "mode", "stage", "from", "sched") if k in c} for c in chapters]
    full = [{k: v for k, v in c.items() if k not in ("posted", "schedISO")} for c in chapters]

    built = []
    for filename, key, title, desc in PAGES:
        body = read(os.path.join(SRC, "pages", f"{key}.html"))
        page_title = "UNION｜世界の学生支部を、学内に。神奈川大学発の学生コミュニティ" if title is None else f"{title}｜UNION"
        data = ""
        if key == "home":
            data = f'<script type="application/json" id="chapters-data">{json.dumps({"gates": gates, "stages": STAGES, "chapters": slim}, ensure_ascii=False)}</script>\n'
        elif key == "arrivals":
            data = f'<script type="application/json" id="chapters-data">{json.dumps({"gates": gates, "stages": STAGES, "chapters": full}, ensure_ascii=False)}</script>\n'
        preload = '<link rel="preload" as="image" href="video/hero-poster-1600.webp" imagesrcset="video/hero-poster-800.webp 800w, video/hero-poster-1600.webp 1600w" imagesizes="100vw" fetchpriority="high">\n' if key == "home" else ""
        ld = ""
        if key == "home":
            # 検索結果のサイト名・団体情報（Google はトップページのこの情報を見てサイト名を決める）
            ld_data = {"@context": "https://schema.org", "@graph": [
                {"@type": "WebSite", "@id": SITE_URL + "#website", "url": SITE_URL,
                 "name": "KU Global Academic Network UNION",
                 "alternateName": ["KUグローバル学術ネットワーク UNION", "UNION 神奈川大学", "UNION"],
                 "inLanguage": "ja"},
                {"@type": "Organization", "@id": SITE_URL + "#org", "url": SITE_URL,
                 "name": "KUグローバル学術ネットワーク UNION",
                 "alternateName": ["UNION", "KU Global Academic Network UNION"],
                 "description": "神奈川大学から始まった、大学や学部をこえて学び合う学生コミュニティ。国際学会や学生団体の学生支部づくりを推進しています。",
                 "logo": SITE_URL + "images/icon-512.png", "email": "ku.union.gan@gmail.com",
                 "sameAs": [site["sns"]["instagram"], site["sns"]["x"], site["sns"]["connpass"]]}]}
            ld = '<script type="application/ld+json">' + json.dumps(ld_data, ensure_ascii=False) + '</script>\n'
        verify = '<meta name="google-site-verification" content="5M3x5-ot0mkTJMs4i9H-Zn_vNhoDmMeuhrAlDJwDZpQ" />\n' if key == "home" else ""
        doc = f"""<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{verify}<title>{esc(page_title)}</title>
<meta name="description" content="{esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="KU Global Academic Network UNION">
<meta property="og:title" content="{esc(page_title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:image" content="https://global-academic-network-union.web.app/video/hero-poster.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="{SITE_URL}{'' if filename == 'index.html' else filename[:-5]}">
<link rel="icon" href="favicon.ico" sizes="48x48">
<link rel="icon" href="images/favicon.svg" type="image/svg+xml">
<link rel="icon" href="images/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="images/apple-touch-icon.png">
{ld}
<script>
/* 標準は暗い表示。メニューで明るい表示を選んだ人だけ明るくする */
(function(){{var t='dark';try{{t=localStorage.getItem('union-theme')||'dark'}}catch(e){{}}document.documentElement.dataset.theme=t}})();
</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=BIZ+UDGothic:wght@400;700&family=BIZ+UDPGothic:wght@400;700&family=Shippori+Mincho+B1:wght@700;800&display=optional" media="print" onload="this.media='all'">
<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=BIZ+UDGothic:wght@400;700&family=BIZ+UDPGothic:wght@400;700&family=Shippori+Mincho+B1:wght@700;800&display=optional"></noscript>
{preload}
<link rel="stylesheet" href="assets/site.css">
</head>
<body data-page="{key}">
{header}
<main id="main" tabindex="-1">
{body}
</main>

{footer}

<div class="toast" id="toast" role="status" aria-live="polite"></div>
{data}<script src="assets/site.js"></script>
</body>
</html>
"""
        for k, v in tokens.items():
            doc = doc.replace("{{" + k + "}}", v)
        doc = fix_links(doc, key)
        # 公開のたびに CSS/JS の URL を変え、スマホに古いファイルが残らないようにする
        doc = re.sub(r'assets/(site\.css|site\.js|globe\.js)"', lambda m: f'assets/{m.group(1)}?v={asset_ver(m.group(1))}"', doc)
        doc = set_current(doc, filename)
        left = re.findall(r"\{\{[A-Z_]+\}\}", doc)
        assert not left, (filename, left)
        built.append((filename, doc))
    # 日本語ページを書き出し、DeepL で英語ページ（public/en/）を作る
    from translate_en import build_en
    build_en(built, OUT, SITE_URL)

    # 検索エンジン向け：ページの一覧（sitemap.xml）と案内（robots.txt）
    today = dt.date.today().isoformat()
    urls = "".join(f"  <url><loc>{SITE_URL}{pre}{'' if fn == 'index.html' else fn[:-5]}</loc><lastmod>{today}</lastmod></url>\n" for pre in ("", "en/") for fn, *_ in PAGES)
    with open(os.path.join(OUT, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + "</urlset>\n")
    with open(os.path.join(OUT, "robots.txt"), "w", encoding="utf-8") as f:
        f.write(f"User-agent: *\nAllow: /\n\nSitemap: {SITE_URL}sitemap.xml\n")
    print(f"ok: {len(PAGES)}ページ、団体 {len(chapters)}、紹介済み {tokens['N_BOARDING']}、次の紹介 {', '.join(u['name'] for u in upcoming)}")


if __name__ == "__main__":
    build()
