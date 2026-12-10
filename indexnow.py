"""公開したあとに、全ページの URL を IndexNow（Bing など）へ知らせる。
firebase deploy のあとに自動で動く（firebase.json の postdeploy）。失敗しても公開には影響しない。"""
import json
import urllib.request

from build import PAGES, SITE_URL

KEY = "7116242858cb2c3c556a51860426e544"  # public/7116242858cb2c3c556a51860426e544.txt と同じ文字。変えるときは両方を変える

urls = [SITE_URL + ("" if fn == "index.html" else fn[:-5]) for fn, *_ in PAGES]
body = json.dumps({"host": "global-academic-network-union.web.app", "key": KEY,
                   "keyLocation": f"{SITE_URL}{KEY}.txt", "urlList": urls}).encode("utf-8")
req = urllib.request.Request("https://api.indexnow.org/indexnow", data=body,
                             headers={"Content-Type": "application/json; charset=utf-8"})
try:
    with urllib.request.urlopen(req, timeout=20) as r:
        print(f"IndexNow: {len(urls)}ページを知らせました（{r.status}）")
except Exception as e:
    print(f"IndexNow: 知らせられませんでした（{e}）。公開はできています。")
