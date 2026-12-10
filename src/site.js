/* =========================================================================
   UNION サイト共通のスクリプト
   どのページでも読み込み、そのページにある部品だけを動かします。
   団体のデータは build.py がページに埋め込んだ #chapters-data から読みます。
   ========================================================================= */
document.documentElement.classList.add('js');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
// 英語ページ（/en/）では英語の文を出す
const EN = document.documentElement.lang === 'en';
const T = (ja, en) => EN ? en : ja;

/* ===== メニューの「最近の搭乗」「次は」：見た日に合わせて書きかえる =====
   予定表（月・木に1団体ずつ）は build.py が埋めこむ。公開し直さなくても日付が進めば表示が進む */
(() => {
  const el = document.getElementById('sched-data');
  if (!el) return;
  let rows; try { rows = JSON.parse(el.textContent); } catch (e) { return; }
  const t = new Date(), today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const W = '日月火水木金土', WE = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ME = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const jd = iso => { const [y, m, d] = iso.split('-').map(Number); const w = new Date(y, m - 1, d).getDay(); return EN ? `${WE[w]}, ${ME[m - 1]} ${d}` : `${m}月${d}日（${W[w]}）`; };
  const esc = x => x.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const past = rows.filter(r => r.date <= today), next = rows.find(r => r.date > today);
  const recent = past[past.length - 1];
  const box = document.querySelector('.mega-today');
  if (box) {
    let h = '';
    if (recent) h += EN ? `<p><b>Latest boarding</b>  UN${String(recent.n).padStart(3, '0')} ${esc(recent.name)}</p>` : `<p><b>最近の搭乗</b>　UN${String(recent.n).padStart(3, '0')} ${esc(recent.name)}${recent.sub ? '（' + esc(recent.sub) + '）' : ''}</p>`;
    if (next) h += EN ? `<p>Next: ${esc(next.name)} on ${jd(next.date)}.</p>` : `<p>次は${jd(next.date)}、${esc(next.name)}です。</p>`;
    if (h) box.innerHTML = h;
  }
  const ns = document.getElementById('next-sentence');
  if (ns && next) ns.textContent = EN ? `On Discord, ${next.name} will be introduced next on ${jd(next.date)}.` : `Discordでは、次は${jd(next.date)}に${next.name}を紹介します。`;
})();

/* ===== 出てくる動き =====
   トップの大見出し：タイプライターのように1文字ずつ
   見出し（h2・各ページの h1）：左から右へフェードイン
   そのほか：スクロールで下からフェードイン
   「視差効果を減らす」設定の人には動かさない */
if (!reduce && 'IntersectionObserver' in window) {
  const root = document.documentElement;
  root.classList.add('rv-on');

  // タイプライター（日本語入力をまねる：ローマ字を打つ → かなになる → 変換して確定）
  // 台本：見出しの中の文字のかたまり（いちばん内側の span）ごとに、[[ローマ字, かな], ...] と変換後の文字
  const SCRIPTS = {
    hero: [
      [[['se','せ'],['ka','か'],['i','い'],['no','の'],['ga','が'],['ku','く'],['se','せ'],['i','い']], '世界の学生'],
      [[['shi','し'],['bu','ぶ'],['wo','を'],[',','、']], '支部を、'],
      [[['ga','が'],['ku','く'],['na','な'],['i','い'],['ni','に'],['.','。']], '学内に。']
    ],
    join: [
      [[['ma','ま'],['zu','ず'],['ha','は']], 'まずは'],
      [[['sa','さ'],['nn','ん'],['ka','か'],['fo','ふぉ'],['-','ー'],['mu','む'],['ka','か'],['ra','ら'],['.','。']], '参加フォームから。']
    ]
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const typewrite = (el, script, caretClass) => {
    const full = el.textContent.trim();
    el.setAttribute('aria-label', full);
    // 文字のかたまり（子要素を持たない要素）。見出しそのものが1かたまりのこともある
    let leaves = [...el.querySelectorAll('span')].filter(x => !x.children.length);
    if (!leaves.length) leaves = [el];
    // 台本と実際の文字が合わないときは動かさない
    const groups = leaves.map(() => []);
    let li = 0, acc = '';
    for (const seg of script) {
      while (li < leaves.length && acc === leaves[li].textContent) { li++; acc = ''; }
      if (li >= leaves.length) return null;
      groups[li].push(seg); acc += seg[1];
    }
    if (groups.some((g, k) => g.map(x => x[1]).join('') !== leaves[k].textContent)) return null;
    // 打ち終わりと同じ大きさは CSS（.tw-typing）で確保している。ここで大きさを測るとページの読み込みが重くなるので測らない
    el.classList.add('tw-typing');
    leaves.forEach(x => { x.setAttribute('aria-hidden', 'true'); x.textContent = ''; });
    const caret = document.createElement('span'); caret.className = 'tw-caret ' + (caretClass || ''); caret.setAttribute('aria-hidden', 'true');
    leaves[0].appendChild(caret);
    const key = () => 32 + Math.random() * 36;
    return async () => {
      for (let k = 0; k < leaves.length; k++) {
        const box = leaves[k];
        for (const [syls, out] of groups[k]) {
          const done = document.createTextNode(''), comp = document.createElement('span');
          comp.className = EN ? 'tw-plain' : 'tw-comp';
          box.append(done, comp, caret);
          let kana = '';
          for (const [roma, kn] of syls) {
            for (let n = 1; n < roma.length; n++) { comp.textContent = kana + roma.slice(0, n); await wait(key()); }
            kana += kn; comp.textContent = kana; await wait(key());
          }
          await wait(170);
          if (out !== kana) { comp.textContent = out; comp.classList.add('tw-conv'); await wait(260); }
          comp.remove(); done.textContent = out; box.append(caret);
          await wait(90);
        }
      }
      setTimeout(() => { caret.classList.add('done'); el.classList.remove('tw-typing'); }, 1400);
    };
  };
  // トップの大見出し：開いてすぐ
  // 英語ページ：かなの変換はせず、1文字ずつ打つ台本をその場で作る
  const plain = el => { let lv = [...el.querySelectorAll('span')].filter(x => !x.children.length); if (!lv.length) lv = [el]; return lv.map(x => [[...x.textContent].map(ch => [ch, ch]), x.textContent]); };
  const h1 = document.querySelector('.hero h1');
  // ページの読み込みが終わってから打ち始める（読み込み中の処理とぶつけない）
  if (h1) { const run = typewrite(h1, EN ? plain(h1) : SCRIPTS.hero); if (run) { const go = () => setTimeout(run, 250); document.readyState === 'complete' ? go() : addEventListener('load', go, { once: true }); } }
  // 「まずは参加フォームから。」：画面に入ったら（カーソルは文字と同じ色）
  const joinH = document.getElementById('join-h');
  if (joinH) {
    const run = typewrite(joinH, EN ? plain(joinH) : SCRIPTS.join, 'tw-caret-ink');
    if (run) { const jio = new IntersectionObserver(es => { if (es[0].isIntersecting) { jio.disconnect(); setTimeout(run, 150); } }, { threshold: .6 }); jio.observe(joinH); }
  }

  // フェードイン
  const main = document.getElementById('main');
  if (main) {
    const L = [...main.querySelectorAll('h2, .page-hd h1')].filter(el => !el.closest('.hero') && el.id !== 'join-h');
    const U = [...main.querySelectorAll('.page-hd .crumb, .page-hd .lead, .sec .wrap > *, .sec-head > *, .block > *, .final-grid > div > *, .arr-grid > *, .page-body > *')]
      .filter(el => !L.includes(el) && el.id !== 'join-h' && !el.querySelector('h1, h2') && !el.closest('.hero'));
    L.forEach(el => el.classList.add('rv', 'rv-l'));
    U.forEach(el => el.classList.add('rv', 'rv-u'));
    const io = new IntersectionObserver(es => {
      let k = 0;
      es.forEach(e => {
        if (!e.isIntersecting) return;
        const el = e.target; io.unobserve(el);
        el.style.transitionDelay = (k++ * 90) + 'ms';
        el.classList.add('is-in');
        // 動き終わったら印を外す（中の固定表示などに影響させない）
        const done = ev => { if (ev.target !== el || ev.propertyName !== 'opacity') return; el.removeEventListener('transitionend', done); el.classList.remove('rv', 'rv-l', 'rv-u', 'is-in'); el.style.transitionDelay = ''; };
        el.addEventListener('transitionend', done);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: .05 });
    [...L, ...U].forEach(el => io.observe(el));
  }
}
const $ = (s, r = document) => r.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const DATA_EL = $('#chapters-data');
const DB = DATA_EL ? JSON.parse(DATA_EL.textContent) : null;
const GATES = DB ? DB.gates : [];
const STAGES = DB ? DB.stages : {};
const CH = DB ? DB.chapters : [];
const no = n => 'UN' + String(n).padStart(3, '0');

/* 状況の印 */
function status(c) {
  if (c.stage > 0) return `<span class="stamp st-${c.stage} ${c.mode}" aria-hidden="true">${STAGES[c.mode][c.stage]}</span><span class="sr">${STAGES[c.mode][c.stage]}</span>`;
  if (c.sched) return `<span class="sched">${esc(c.sched)}</span> ${T(c.mode === 'air' ? '搭乗' : '乗船', 'boarding')}<span class="sr">${T('予定', ' (scheduled)')}</span>`;
  return `<span class="wait">${T('準備中', 'Preparing')}</span>`;
}
const fromCell = c => c.from ? esc(c.from) : `<span aria-hidden="true">—</span><span class="sr">${T('調査中', 'Under research')}</span>`;
const modeLabel = c => c.mode === 'air' ? ['air', T('空路', 'Air')] : ['sea', T('航路', 'Sea')];

/* ===== ヘッダー・メガメニュー ===== */
const hd = $('#hd'), menuBtn = $('#menu-btn'), mega = $('#mega');
function openMenu() {
  document.documentElement.style.setProperty('--hd-h', hd.getBoundingClientRect().height + 'px');
  mega.hidden = false; menuBtn.setAttribute('aria-expanded', 'true'); hd.classList.add('menu-open'); document.body.classList.add('locked');
  mega.querySelector('a').focus();
}
function closeMenu(focusBtn) {
  if (mega.hidden) return;
  mega.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); hd.classList.remove('menu-open'); document.body.classList.remove('locked');
  if (focusBtn) menuBtn.focus();
}
menuBtn.addEventListener('click', () => mega.hidden ? openMenu() : closeMenu(true));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(true); });
document.addEventListener('click', e => { if (!mega.hidden && !hd.contains(e.target)) closeMenu(false); });
mega.addEventListener('click', e => { if (e.target.closest('a')) closeMenu(false); });
const onScroll = () => hd.classList.toggle('is-small', scrollY > 24);
addEventListener('scroll', onScroll, { passive: true }); onScroll();

/* 画面の明るさ（標準は暗い表示） */
const root = document.documentElement;
const themeBtns = document.querySelectorAll('[data-theme-set]');
function syncTheme() { themeBtns.forEach(b => b.setAttribute('aria-checked', b.dataset.themeSet === root.dataset.theme)); }
themeBtns.forEach(b => b.addEventListener('click', () => { root.dataset.theme = b.dataset.themeSet; try { localStorage.setItem('union-theme', root.dataset.theme); } catch (e) {} syncTheme(); }));
syncTheme();

/* 数字のカウントアップ */
function countUp(el) {
  const to = +el.dataset.count;
  if (reduce) { el.textContent = to; return; }
  const t0 = performance.now(), dur = 900;
  (function step(t) { const p = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); })(t0);
}
const tally = $('#tally');
if (tally) {
  tally.querySelectorAll('[data-count]').forEach(el => el.textContent = '0');
  const io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; io.disconnect(); tally.querySelectorAll('[data-count]').forEach(countUp); }), { threshold: .3 });
  io.observe(tally);
}

/* ===== トップ：到着案内の表 ===== */
const fullTable = $('#full');
if (fullTable && DB) {
  const gateSel = $('#gate'), full = fullTable.querySelector('tbody'), moreBtn = $('#more'), countEl = $('#count');
  GATES.forEach((g, i) => gateSel.insertAdjacentHTML('beforeend', `<option value="${i + 1}">${i + 1}　${esc(g)}</option>`));
  let showAll = false, seen = false;
  const row = (c, i) => {
    const m = modeLabel(c);
    return `<tr style="--i:${Math.min(i, 12)};--d:${Math.min(i, 12) * 90}ms" class="${c.stage > 0 ? 'is-arrived' : ''}">
<td class="c-no">${no(c.n)}</td>
<td class="c-mode"><span class="mode"><svg aria-hidden="true"><use href="#${m[0]}"/></svg>${m[1]}</span></td>
<td class="c-name">${esc(c.name)}</td>
<td class="c-from"><span class="lbl" aria-hidden="true">${T('出発地', 'From')}</span>${fromCell(c)}</td>
<td class="c-gate"><span class="lbl" aria-hidden="true">${T('乗り場', 'Gate')}</span>${c.gate} ${esc(GATES[c.gate - 1])}</td>
<td class="c-status">${status(c)}</td></tr>`;
  };
  function render() {
    const mode = document.querySelector('input[name=mode]:checked').value, gate = gateSel.value;
    const list = CH.filter(c => (mode === 'all' || c.mode === mode) && (gate === 'all' || c.gate == +gate));
    const shown = showAll ? list : list.slice(0, 6);
    full.innerHTML = shown.length ? shown.map(row).join('') : `<tr><td colspan="6">${T('この条件の便はありません。種別か乗り場を変えてください。', 'No flights match. Try a different type or gate.')}</td></tr>`;
    if (seen) full.querySelectorAll('tr.is-arrived').forEach(r => { r.style.setProperty('--d', '0ms'); r.classList.add('stamped'); });
    countEl.textContent = EN ? `${list.length} flights${list.length > shown.length ? ` (showing ${shown.length})` : ''}` : `${list.length}便を表示${list.length > shown.length ? `（うち${shown.length}便）` : ''}`;
    const rest = list.length - shown.length, canFold = showAll && list.length > 6;
    moreBtn.hidden = rest <= 0 && !canFold;
    moreBtn.textContent = canFold ? T('最初の6便だけの表示に戻す', 'Show only the first 6') : T(`残りの${rest}便を表示`, `Show ${rest} more`);
    moreBtn.setAttribute('aria-expanded', canFold);
  }
  document.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => { showAll = false; render(); }));
  gateSel.addEventListener('change', () => { showAll = false; render(); });
  moreBtn.addEventListener('click', () => { const folding = showAll; showAll = !showAll; render(); if (folding) $('#board').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); });
  render();
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; io.disconnect(); seen = true; fullTable.classList.add('in');
    setTimeout(() => full.querySelectorAll('tr.is-arrived').forEach(r => r.classList.add('stamped')), reduce ? 0 : 500);
  }), { threshold: .12 });
  io.observe(fullTable);
}

/* ===== トップ：最初の画面の動画（見えている間だけループ再生） ===== */
const heroVideo = $('#hero-video');
if (heroVideo) {
  const v = heroVideo, pb = $('#hero-pause'), hero = v.closest('.hero');
  const saveData = navigator.connection && navigator.connection.saveData;
  if (!reduce && !saveData) {
    // 動画は重いので、ページの表示が終わってから読み込む（それまでは静止画を出しておく）
    const startVideo = () => setTimeout(() => { v.src = innerWidth < 900 ? '/video/hero-720.mp4' : '/video/hero-1080.mp4'; v.preload = 'auto'; update(); }, 600);
    v.loop = true;
    let userPaused = false, onScreen = false;
    const sync = () => { pb.setAttribute('aria-pressed', userPaused); pb.setAttribute('aria-label', userPaused ? T('背景の動画を再生する', 'Play background video') : T('背景の動画を止める', 'Pause background video')); };
    const update = () => {
      if (!v.getAttribute('src')) return;
      const play = !userPaused && onScreen && !document.hidden;
      if (play && v.paused) v.play().then(() => { pb.hidden = false; }).catch(() => {});
      if (!play && !v.paused) v.pause();
    };
    new IntersectionObserver(es => { onScreen = es[0].isIntersecting; update(); }, { threshold: .15 }).observe(hero);
    document.addEventListener('visibilitychange', update);
    pb.addEventListener('click', () => { userPaused = !userPaused; sync(); update(); });
    sync();
    if (document.readyState === 'complete') startVideo(); else addEventListener('load', startVideo, { once: true });
  }
}

/* ===== お問い合わせフォーム（FormSubmit で ku.union.gan@gmail.com に届く） =====
   はじめて送信したとき、Gmailに「Activate Form」というメールが届くので、そのボタンを押すと有効になる。
   有効にしたあとに届くメールの英数字を FORM_TO に入れると、ページにメールアドレスが出なくなる。 */
const FORM_TO = 'ku.union.gan@gmail.com';
const form = $('#form');
if (form) {
  const st = $('#form-status');
  const topic = new URLSearchParams(location.search).get('topic');
  if (topic) { const o = [...form.topic.options].find(o => o.text === topic); if (o) form.topic.value = o.value; }
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const mail = form.email, err = $('#f-mail-err'), btn = form.querySelector('button[type=submit]');
    err.textContent = ''; st.textContent = '';
    if (form._honey && form._honey.value) return;
    const empty = [...form.querySelectorAll('[required]')].find(x => !x.value.trim());
    if (empty) { { const lb = form.querySelector('label[for=' + empty.id + ']').childNodes[0].textContent.trim(); st.textContent = T(`「${lb}」を入力してください。`, `Please fill in "${lb}".`); } empty.focus(); return; }
    if (!mail.checkValidity()) { err.textContent = T('メールアドレスの形を確かめてください（例：name@example.ac.jp）。', 'Please check your email address (e.g. name@example.ac.jp).'); mail.focus(); return; }
    btn.disabled = true; btn.textContent = T('送信しています…', 'Sending…');
    // FormSubmit は、メールは届いているのに返事が返ってこないことがある。15秒で待つのをやめる
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch('https://formsubmit.co/ajax/' + FORM_TO, {
        method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          _subject: `【UNIONサイト】${form.topic.value}（${form.name.value}さん）`, _template: 'table', _captcha: 'false', _replyto: form.email.value,
          お名前: form.name.value, ご所属: form.affiliation.value, メールアドレス: form.email.value, ご用件: form.topic.value, 内容: form.message.value
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || String(data.success) === 'false') throw new Error(data.message || res.status);
      form.reset(); st.textContent = T('送信しました。お返事まで数日いただくことがあります。', 'Sent. It may take a few days for us to reply.');
    } catch (ex) {
      if (ex.name === 'AbortError') { form.reset(); st.textContent = T('送信しました。届くまでに少し時間がかかることがあります。3日たっても返事がない場合は、ku.union.gan@gmail.com に直接メールしてください。', 'Sent. It may take a little while to arrive. If you have not heard back in 3 days, please email ku.union.gan@gmail.com directly.'); return; }
      st.textContent = T('送信できませんでした。時間をおいてもう一度送るか、ku.union.gan@gmail.com に直接メールしてください。', 'Could not send. Please try again later, or email ku.union.gan@gmail.com directly.');
    } finally { clearTimeout(timer); btn.disabled = false; btn.textContent = T('送信する', 'Send'); }
  });
}

/* ===== 到着案内ページ：一覧と地球 ===== */
const acc = $('#acc');
if (acc && DB) {
  let openNo = null;
  const routeOf = c => c.route ? Object.assign({}, c.route, { stage: c.stage }) : null;
  const meter = c => `<ol class="meter" aria-label="${T('いまの進み具合', 'Current progress')}">` + STAGES[c.mode].map((w, i) =>
    `<li class="st-${i} ${c.mode}${i < c.stage ? ' done' : ''}${i === c.stage ? ' now' : ''}"${i === c.stage ? ' aria-current="step"' : ''}>${w}</li>`).join('') + '</ol>';
  function panel(c) {
    const D = c.detail;
    let h = meter(c);
    if (c.link) h += `<p class="official"><a class="textlink" href="${esc(c.link)}" target="_blank" rel="noopener">${EN ? `${esc(c.name)} official site (${esc(c.linkKind)})` : `${esc(c.name)}の公式サイト（${esc(c.linkKind)}）`}</a><span class="sr">${T('（新しいタブで開きます）', ' (opens in a new tab)')}</span></p>`;
    if (!D) return h + `<p>${T('紹介の準備をしています。SNSで紹介したら、ここに詳しい説明が入り、地球に航路が出ます。', 'We are preparing this introduction. Once it is posted on social media, details will appear here and its route will be drawn on the globe.')}</p><p class="src">${T('乗り場', 'Gate')} ${c.gate} ${esc(GATES[c.gate - 1])}</p>`;
    h += `<p class="full">${esc(D.full)}</p><p style="margin-top:10px">${esc(D.about)}</p>`;
    h += '<dl class="facts">' + D.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('') + `<dt>${T('出発地', 'From')}</dt><dd>${esc(c.from || T('調査中', 'Under research'))}</dd><dt>${T('乗り場', 'Gate')}</dt><dd>${c.gate} ${esc(GATES[c.gate - 1])}</dd></dl>`;
    h += `<h4>${T('学生支部でできること', 'What a student chapter can do')}</h4><ul>` + D.activities.map(([t, b]) => `<li><b>${esc(t)}</b><span>${esc(b)}</span></li>`).join('') + '</ul>';
    if (D.highlights.length) h += `<h4>${T(esc(c.name) + 'ならでは', 'Only at ' + esc(c.name))}</h4><ul>` + D.highlights.map(([t, w, b]) => `<li><b>${esc(t)}<span class="when">${esc(w)}</span></b><span>${esc(b)}</span></li>`).join('') + '</ul>';
    h += `<h4>${T('支部をつくるには', 'How to start a chapter')}</h4><ul>` + D.requirements.map(t => `<li><span style="color:var(--ink)">${esc(t)}</span></li>`).join('') + '</ul>';
    if (D.source) h += `<p class="src">${T('出典：', 'Sources: ')}${esc(D.source)}</p>`;
    h += '<div class="acts">' + (c.route ? `<button class="btn btn-sm" type="button" data-show-globe>${T('地球で航路を見る', 'See the route on the globe')}</button>` : '')
      + (c.instagram ? `<a class="btn btn-sm btn-line" href="${esc(c.instagram)}" target="_blank" rel="noopener">${T('Instagramの投稿を見る', 'View the Instagram post')}<span class="sr">${T('（新しいタブで開きます）', ' (opens in a new tab)')}</span></a>` : '') + '</div>';
    return h;
  }
  function renderAcc() {
    const q = $('#q').value.trim().toLowerCase(), mode = $('#a-mode').value, stg = $('#a-stage').value, sort = $('#a-sort').value;
    let list = CH.filter(c => {
      const hay = (c.name + ' ' + (c.detail ? c.detail.full + ' ' + c.detail.about : '') + ' ' + GATES[c.gate - 1]).toLowerCase();
      return (!q || hay.includes(q)) && (mode === 'all' || c.mode === mode) && (stg === 'all' || c.stage == +stg);
    });
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, EN ? 'en' : 'ja'));
    else if (sort === 'stage') list.sort((a, b) => b.stage - a.stage || a.n - b.n);
    $('#a-count').textContent = T(`${list.length}便`, `${list.length} flights`);
    if (!list.length) { acc.innerHTML = `<li class="empty">${T('条件に合う団体はありません。検索の言葉や絞り込みを変えてください。', 'No organizations match. Try different search words or filters.')}</li>`; return; }
    acc.innerHTML = list.map(c => {
      const m = modeLabel(c), open = openNo === c.n;
      return `<li class="acc-item${c.stage > 0 ? ' stamped' : ''}"><h3><button class="acc-btn" type="button" id="b-${c.n}" aria-expanded="${open}" aria-controls="p-${c.n}" data-n="${c.n}">
<span class="c-no">${no(c.n)}</span><span class="mode"><svg aria-hidden="true"><use href="#${m[0]}"/></svg>${m[1]}</span><span class="acc-name">${esc(c.name)}</span><span class="c-status">${status(c)}</span><span class="chev" aria-hidden="true"></span></button></h3>
<div class="acc-panel" id="p-${c.n}" role="region" aria-labelledby="b-${c.n}"${open ? '' : ' hidden'}>${open ? panel(c) : ''}</div></li>`;
    }).join('');
  }
  acc.addEventListener('click', e => {
    if (e.target.closest('[data-show-globe]')) { $('#globe').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); return; }
    const b = e.target.closest('.acc-btn'); if (!b) return;
    const n = +b.dataset.n, opening = b.getAttribute('aria-expanded') !== 'true';
    acc.querySelectorAll('.acc-btn[aria-expanded="true"]').forEach(x => { x.setAttribute('aria-expanded', 'false'); const p = $('#p-' + x.dataset.n); p.hidden = true; p.innerHTML = ''; });
    if (opening) {
      const c = CH.find(x => x.n === n), p = $('#p-' + n);
      p.innerHTML = panel(c); p.hidden = false; b.setAttribute('aria-expanded', 'true'); openNo = n;
      if (window.UnionGlobe) UnionGlobe.focus(routeOf(c));
    } else { openNo = null; if (window.UnionGlobe) UnionGlobe.clear(); }
  });
  ['q', 'a-mode', 'a-stage', 'a-sort'].forEach(id => $('#' + id).addEventListener(id === 'q' ? 'input' : 'change', renderAcc));
  renderAcc();

  /* 地球の部品は、このページでだけ読み込む */
  const loadScript = src => new Promise((ok, ng) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => ng(new Error(src)); document.head.appendChild(s); });
  (async () => {
    const g = $('#globe');
    try {
      await loadScript('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js');
      await Promise.all([loadScript('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js'), loadScript('https://unpkg.com/topojson-client@3/dist/topojson-client.min.js')]);
      await loadScript('/assets/globe.js');
      UnionGlobe.init(g, { routes: CH.filter(c => c.route).map(routeOf) });
      if (openNo !== null) UnionGlobe.focus(routeOf(CH.find(x => x.n === openNo)));
    } catch (e) {
      console.warn(e);
      g.innerHTML = '<p style="padding:24px;color:#cbd5e1;font-size:14px">' + T('地球を表示できませんでした。通信の状態を確かめて、ページを再読み込みしてください。一覧はこのまま使えます。', 'The globe could not be shown. Check your connection and reload the page. The list still works.') + '</p>';
    }
  })();
}

/* ===== トップ：SNSの更新（全部の投稿を横にスライド。矢印ボタンでも送れる） ===== */
(() => {
  const ul = document.getElementById('posts'), nav = document.getElementById('posts-nav');
  if (!ul || !nav) return;
  const prev = document.getElementById('posts-prev'), next = document.getElementById('posts-next');
  const step = () => { const li = ul.querySelector('li'); return li ? li.getBoundingClientRect().width + 16 : 300; };
  const sync = () => {
    const max = ul.scrollWidth - ul.clientWidth;
    nav.hidden = max < 4;
    prev.disabled = ul.scrollLeft < 4;
    next.disabled = ul.scrollLeft > max - 4;
  };
  prev.addEventListener('click', () => ul.scrollBy({ left: -step(), behavior: reduce ? 'auto' : 'smooth' }));
  next.addEventListener('click', () => ul.scrollBy({ left: step(), behavior: reduce ? 'auto' : 'smooth' }));
  ul.addEventListener('scroll', sync, { passive: true });
  addEventListener('resize', sync);
  sync();
})();
