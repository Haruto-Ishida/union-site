# UNION サイト

## フォルダの中身

| 場所 | 中身 | ふだん触るか |
|---|---|---|
| `content/posts/` | 団体紹介の投稿データ（`post-00X.json`）とカルーセル1枚目の画像（`covers/`） | **毎回** |
| `content/site.json` | お知らせの帯の文とリンク、SNS、参加フォームのURL | ときどき |
| `content/news.json` | 団体紹介以外のお知らせ（説明会など） | ときどき |
| `content/queue.json` | 紹介する団体の一覧（並び順・乗り場・公式サイト） | 団体を足すとき |
| `content/cities.json` | 出発地（本部の都市）の位置と、航路の通り道 | 新しい都市のとき |
| `src/` | ページのひな形・見た目（CSS）・動き（JS）・地球 | 見た目を変えるとき |
| `public/` | 公開用。`build.py` が作るので**直接さわらない**（`images/` `video/` `data/` だけは手で置く） | — |
| `build.py` | `content/` と `src/` から `public/` を作る | — |

## 新しい団体を紹介したとき

1. Discord 用に作った `post-00X.json` を `content/posts/` に入れる
2. ファイルの最後に、次の `"site"` を足す（前の投稿をまねる）
   ```json
   "site": {
     "posted": "2026-11-23",
     "instagram": "https://www.instagram.com/p/xxxxxxxx/",
     "from": "ジュネーブ"
   }
   ```
   - `from` の都市が `content/cities.json` になければ、緯度・経度を足す
3. カルーセルの1枚目（`01.png`）を `content/posts/covers/00X.png` として入れる
4. `python3 build.py`（または `firebase deploy`）

これで、トップの到着案内・数字・お知らせ・SNSの更新・メニューの「最近の搭乗」・到着案内ページの説明・地球の航路が、まとめて変わります。次の紹介日（月・木）も自動で進みます。

## 団体の進み具合が変わったとき

その団体の `post-00X.json` の `"site"` に `"stage"` を書く。

| stage | 学会（空路） | 学生団体（航路） |
|---|---|---|
| 0 | 準備中 | 準備中 |
| 1 | 搭乗中 | 乗船中（`posted` があれば自動でこれ） |
| 2 | 出発 | 出航 |
| 3 | 飛行中 | 航行中 |
| 4 | 到着（学生支部ができた） | 到着 |

## 公開（Firebase）

```
npm install -g firebase-tools
firebase login
firebase use --add        # プロジェクトを選ぶ（.firebaserc に入る）
firebase deploy --only hosting
```
`firebase deploy` の前に `build.py` が自動で動きます（`firebase.json` の predeploy）。
URL は `/about` `/arrivals` のように `.html` なしで開けます（cleanUrls）。

## お問い合わせフォーム

公開後に1回送信すると、ku.union.gan@gmail.com に「Activate Form」というメールが届きます。中のボタンを押すと受け付けが始まります。
