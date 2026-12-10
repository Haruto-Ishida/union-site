"""英語ページを作る（build.py から呼ばれる）

日本語のページを、DeepL API で英語に訳して public/en/ に書き出す。
・API キーは、このフォルダの .deepl_key（または環境変数 DEEPL_KEY）から読む。公開はされない。
・一度訳した文は content/translations.json に覚えておき、文が変わったところだけ DeepL に送る（無料枠の節約）。
・よく出てくる言葉は GLOSSARY の訳を使う。訳を直したいときは GLOSSARY か FIX に足す。
・DeepL につながらないときは英語ページを作り直さずに終わる（日本語ページの公開には影響しない）。
"""
import hashlib
import html
import json
import os
import re
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE_PATH = os.path.join(HERE, "content", "translations.json")
API = "https://api-free.deepl.com/v2/translate"

# よく出てくる言葉の訳（長い言葉から先に置きかえる）
GLOSSARY = {
    "KUグローバル学術ネットワーク UNION": "KU Global Academic Network UNION",
    "KUグローバル学術ネットワーク": "KU Global Academic Network",
    "UNION 国際ターミナル": "UNION International Terminal",
    "神奈川大学": "Kanagawa University",
    "六角橋": "Rokkakubashi",
    "横浜": "Yokohama",
    "到着案内": "Arrivals",
    "搭乗中": "Boarding",
    "乗船中": "Boarding",
    "飛行中": "In flight",
    "航行中": "At sea",
    "準備中": "Preparing",
    "出発": "Departed",
    "出航": "Set sail",
    "到着": "Arrived",
    "空路": "Air route",
    "航路": "Sea route",
    "乗り場": "Gate",
    "石田 遥都": "Haruto Ishida",
    "学生支部": "student chapter",
    "工学部 経営工学科": "Department of Management Science & Engineering, Faculty of Engineering",
    "経営工学科": "Department of Management Science & Engineering",
    "お知らせ": "News",
}
# DeepL の訳のあとで直す（訳文 → 直した訳）
FIX = {
    "Boarding・Boarding": "Boarding",
    '<span class="who">Teacher</span>': '<span class="who">Faculty</span>',
    "<small>, Representative; Kanagawa University, Department of Management Science &amp; Engineering, Faculty of Engineering, 1st-year student</small>":
        "<small>Representative / 1st-year student, Department of Management Science &amp; Engineering, Faculty of Engineering, Kanagawa University</small>",
}
# 大事な文は、DeepL を使わずにこの訳を使う（日本語のHTML → 英語のHTML）
OVERRIDES = {
    '<span><span class="ib">世界の学生</span><span class="ib">支部を、</span></span><span>学内に。</span>':
        '<span><span class="ib">Global student</span><span class="ib">chapters,</span></span><span>on campus.</span>',
    'UNIONは、大学や学部をこえて学び合う学生コミュニティです。勉強会や発表会、チームでの挑戦を重ねながら、国際学会や学生団体の学生支部づくりを推進しています。神奈川大学から始まり、ほかの大学の学生も参加できます。':
        'UNION is a student community where students learn together across universities and departments. Through study sessions, presentations and team projects, we lead the effort to start student chapters of international academic societies and student organizations. UNION began at Kanagawa University, and students from other universities are welcome to join.',
    'まずは参加フォームから。': 'Start with the sign-up form.',
}

PAGE_SLUGS = ("about", "arrivals", "history", "activities", "reports", "faq", "faculty", "contact")
JA = re.compile(r"[぀-ヿ㐀-鿿！-｠　-〿]")
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
BLOCK = {"div", "section", "article", "header", "footer", "nav", "main", "aside", "ul", "ol", "li", "p",
         "h1", "h2", "h3", "h4", "h5", "h6", "table", "thead", "tbody", "tr", "td", "th", "dl", "dt", "dd",
         "form", "fieldset", "legend", "figure", "figcaption", "blockquote", "details", "summary", "label",
         "button", "select", "option", "textarea", "video", "picture", "time"}
SKIP = {"script", "style", "svg", "noscript", "template"}
TOKEN = re.compile(r"<!--.*?-->|<(script|style|svg|noscript)\b.*?</\1\s*>|<[^>]+>|[^<]+", re.S | re.I)


# ---------------------------------------------------------------- DeepL
class Translator:
    def __init__(self, key):
        self.key = key
        self.cache = {}
        if os.path.exists(CACHE_PATH):
            with open(CACHE_PATH, encoding="utf-8") as f:
                self.cache = json.load(f)
        self.sent = 0

    def _hid(self, s):
        # 用語の訳（GLOSSARY）を当てたあとの文で覚える。用語を変えると、その言葉を含む文だけ訳し直す
        return hashlib.md5(self._prep(s).encode("utf-8")).hexdigest()

    def _prep(self, s):
        for ja, en in sorted(GLOSSARY.items(), key=lambda x: -len(x[0])):
            s = s.replace(ja, f"<keep>{en}</keep>")
        return s

    def _post(self, s):
        s = s.replace("<keep>", "").replace("</keep>", "")
        for a, b in FIX.items():
            s = s.replace(a, b)
        return s

    def html_many(self, items):
        """HTML の断片をまとめて訳す（覚えている訳はそのまま使う）"""
        todo = [s for s in dict.fromkeys(items) if s not in OVERRIDES and self._hid(s) not in self.cache]
        for i in range(0, len(todo), 40):
            batch = todo[i:i + 40]
            data = [("source_lang", "JA"), ("target_lang", "EN-US"), ("tag_handling", "html"),
                    ("ignore_tags", "keep")] + [("text", self._prep(s)) for s in batch]
            req = urllib.request.Request(API, data=urllib.parse.urlencode(data).encode("utf-8"),
                                         headers={"Authorization": f"DeepL-Auth-Key {self.key}"})
            with urllib.request.urlopen(req, timeout=60) as r:
                out = json.loads(r.read().decode("utf-8"))["translations"]
            for s, t in zip(batch, out):
                self.cache[self._hid(s)] = t["text"]
                self.sent += len(s)
            self.save()
        return {s: OVERRIDES[s] if s in OVERRIDES else self._post(self.cache[self._hid(s)]) for s in items}

    def text_many(self, items):
        """ただの文字列を訳す"""
        m = self.html_many([html.escape(s, quote=False) for s in items])
        return {s: html.unescape(m[html.escape(s, quote=False)]) for s in items}

    def save(self):
        with open(CACHE_PATH, "w", encoding="utf-8") as f:
            json.dump(self.cache, f, ensure_ascii=False, indent=0)


# ---------------------------------------------------------------- 本文を訳す単位に分ける
def _tag(tok):
    m = re.match(r"<\s*(/?)\s*([a-zA-Z0-9-]+)", tok)
    return (m.group(2).lower(), m.group(1) == "/") if m else (None, False)


def units_of(body):
    """body の HTML を、訳すかたまり（ブロックを含まない、日本語のある連続部分）に分ける。
    戻り値：トークンの列と、訳すかたまりの (開始, 終了) の一覧"""
    toks = [m.group(0) for m in TOKEN.finditer(body)]
    # 木をつくる
    root = {"tag": "#root", "kids": [], "s": -1, "e": len(toks)}
    stack = [root]
    for i, t in enumerate(toks):
        if t.startswith("<!--"):
            continue
        if t.startswith("<"):
            name, close = _tag(t)
            if name is None:
                continue
            if name in SKIP:
                stack[-1]["kids"].append({"tag": name, "kids": [], "s": i, "e": i, "opaque": True})
                continue
            if close:
                for k in range(len(stack) - 1, 0, -1):
                    if stack[k]["tag"] == name:
                        for n in stack[k:]:
                            n["e"] = i
                        del stack[k:]
                        break
                continue
            node = {"tag": name, "kids": [], "s": i, "e": i}
            stack[-1]["kids"].append(node)
            if name not in VOID and not t.endswith("/>"):
                stack.append(node)
        else:
            stack[-1]["kids"].append({"tag": "#text", "s": i, "e": i, "kids": []})

    def info(n):
        if n.get("opaque"):
            n["ja"], n["blk"] = False, True
            return
        if n["tag"] == "#text":
            n["ja"], n["blk"] = bool(JA.search(toks[n["s"]])), False
            return
        for k in n["kids"]:
            info(k)
        n["ja"] = any(k["ja"] for k in n["kids"])
        n["blk"] = any(k["blk"] or k["tag"] in BLOCK for k in n["kids"])

    info(root)
    units = []

    def walk(n):
        if not n["ja"]:
            return
        if not n["blk"] and n["tag"] != "#root":
            units.append((n["s"] + 1, n["e"]))  # 中身だけ
            return
        run = []

        def flush():
            if run and any(k["ja"] for k in run):
                units.append((run[0]["s"], run[-1]["e"] + 1))
            run.clear()

        for k in n["kids"]:
            inline = not k.get("opaque") and k["tag"] not in BLOCK and not k["blk"]
            if inline:
                run.append(k)
            else:
                flush()
                if k["tag"] in BLOCK and not k["blk"] and k["ja"] and k["tag"] not in VOID:
                    units.append((k["s"] + 1, k["e"]))
                else:
                    walk(k)
        flush()

    walk(root)
    return toks, sorted(units)


# ---------------------------------------------------------------- ページ全体
ATTR = re.compile(r'\b(alt|aria-label|title|placeholder|data-label)="([^"]*)"')
META = re.compile(r'(<meta (?:name="description"|property="og:(?:title|description|site_name)") content=")([^"]*)(")')
JSON_SCRIPT = re.compile(r'(<script type="application/json" id="[^"]+">)(.*?)(</script>)', re.S)
JDATE = re.compile(r"(\d{1,2})月(\d{1,2})日（(.)）")
WDAY = {"月": "Mon", "火": "Tue", "水": "Wed", "木": "Thu", "金": "Fri", "土": "Sat", "日": "Sun"}
MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def en_date(s):
    return JDATE.sub(lambda m: f"{WDAY.get(m.group(3), '')}, {MON[int(m.group(1)) - 1]} {int(m.group(2))}", s)


def ja_url(filename):
    return "/" if filename == "index.html" else "/" + filename[:-5]


def translate_page(doc, tr):
    doc = re.sub(r"<!--(?!LANG_SWITCH).*?-->", "", doc, flags=re.S)
    doc = en_date(doc)
    # 1. 本文
    b0 = doc.index("<body")
    b0 = doc.index(">", b0) + 1
    b1 = doc.rindex("</body>")
    body = doc[b0:b1]
    toks, units = units_of(body)
    pieces = ["".join(toks[s:e]) for s, e in units]
    tmap = tr.html_many(pieces)
    out, pos = [], 0
    for (s, e), p in zip(units, pieces):
        out.append("".join(toks[pos:s]))
        out.append(tmap[p])
        pos = e
    out.append("".join(toks[pos:]))
    body = "".join(out)
    doc = doc[:b0] + body + doc[b1:]
    # 2. 属性・タイトル・説明文
    strs = set()
    for m in ATTR.finditer(doc):
        if JA.search(m.group(2)):
            strs.add(html.unescape(m.group(2)))
    for m in META.finditer(doc):
        if JA.search(m.group(2)):
            strs.add(html.unescape(m.group(2)))
    tm = re.search(r"<title>(.*?)</title>", doc)
    if tm and JA.search(tm.group(1)):
        strs.add(html.unescape(tm.group(1)))
    # 3. ページに埋めこんだデータ（JSON）
    datas = []
    for m in JSON_SCRIPT.finditer(doc):
        d = json.loads(m.group(2))
        datas.append(d)

        def collect(x):
            if isinstance(x, str):
                if JA.search(x):
                    strs.add(en_date(x))
            elif isinstance(x, list):
                for v in x:
                    collect(v)
            elif isinstance(x, dict):
                for v in x.values():
                    collect(v)
        collect(d)
    smap = tr.text_many(sorted(strs))
    doc = ATTR.sub(lambda m: f'{m.group(1)}="{html.escape(smap.get(html.unescape(m.group(2)), html.unescape(m.group(2))))}"', doc)
    doc = META.sub(lambda m: m.group(1) + html.escape(smap.get(html.unescape(m.group(2)), html.unescape(m.group(2)))) + m.group(3), doc)
    if tm:
        t = html.unescape(tm.group(1))
        doc = doc.replace(tm.group(0), f"<title>{html.escape(smap.get(t, t))}</title>", 1)

    def tj(x):
        if isinstance(x, str):
            x2 = en_date(x)
            x2 = smap.get(x2, x2)
            if re.match(r"^(posts|images|video)/", x2):
                x2 = "/" + x2
            return x2
        if isinstance(x, list):
            return [tj(v) for v in x]
        if isinstance(x, dict):
            return {k: tj(v) for k, v in x.items()}
        return x
    it = iter(datas)
    doc = JSON_SCRIPT.sub(lambda m: m.group(1) + json.dumps(tj(next(it)), ensure_ascii=False).replace("</", "<\\/") + m.group(3), doc)
    return doc


def localize(doc, filename, site_url, lang):
    """言語の切りかえリンク・hreflang・リンク先の書きかえ"""
    path = "" if filename == "index.html" else filename[:-5]
    ja_href, en_href = "/" + path, "/en/" + path
    alt = (f'<link rel="alternate" hreflang="ja" href="{site_url}{path}">\n'
           f'<link rel="alternate" hreflang="en" href="{site_url}en/{path}">\n'
           f'<link rel="alternate" hreflang="x-default" href="{site_url}{path}">\n')
    doc = doc.replace('<link rel="icon"', alt + '<link rel="icon"', 1)
    if lang == "ja":
        sw = f'<a href="{en_href}" hreflang="en" lang="en">English</a>'
        return doc.replace("<!--LANG_SWITCH-->", sw)
    doc = doc.replace('<html lang="ja">', '<html lang="en">', 1)
    doc = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{site_url}en/{path}">', doc)
    # サイト内のページへのリンク → 英語ページへ
    doc = re.sub(r'href="/(?!en/|assets/|images/|video/|posts/|data/|favicon)((?:%s)?(?:[?#][^"]*)?)"' % "|".join(PAGE_SLUGS),
                 lambda m: f'href="/en/{m.group(1)}"', doc)
    # 画像やCSSは、一つ上のフォルダにあるので / から書く
    doc = re.sub(r'((?:src|href|poster)=")(?=(?:assets|images|video|posts|data)/|favicon\.ico)', r"\1/", doc)
    doc = re.sub(r'((?:srcset|imagesrcset)=")([^"]*)"',
                 lambda m: m.group(1) + re.sub(r"(^|,\s*)(?=(?:images|video|posts)/)", r"\1/", m.group(2)) + '"', doc)
    # 日本語ページへの切りかえリンクは、リンクの書きかえのあとに入れる
    sw = f'<a href="{ja_href}" hreflang="ja" lang="ja">日本語</a>'
    return doc.replace("<!--LANG_SWITCH-->", sw)


def build_en(pages, out_dir, site_url):
    """pages: [(filename, 日本語のHTML)]。日本語ページの言語リンクも書きこむ"""
    key = os.environ.get("DEEPL_KEY", "")
    kp = os.path.join(HERE, ".deepl_key")
    if not key and os.path.exists(kp):
        key = open(kp, encoding="utf-8").read().strip()
    for fn, doc in pages:
        with open(os.path.join(out_dir, fn), "w", encoding="utf-8") as f:
            f.write(localize(doc, fn, site_url, "ja"))
    if not key:
        print("英語ページ：DeepL の API キーがないので作りませんでした（.deepl_key を置くと作ります）")
        return
    tr = Translator(key)
    os.makedirs(os.path.join(out_dir, "en"), exist_ok=True)
    try:
        for fn, doc in pages:
            en = localize(translate_page(doc, tr), fn, site_url, "en")
            with open(os.path.join(out_dir, "en", fn), "w", encoding="utf-8") as f:
                f.write(en)
    except Exception as e:  # 通信の失敗など。日本語ページはもう書き出してある
        print(f"英語ページ：作れませんでした（{e}）。日本語ページはそのまま公開できます")
        return
    print(f"英語ページ：{len(pages)}ページ（今回 DeepL に送った文字数 {tr.sent}）")
