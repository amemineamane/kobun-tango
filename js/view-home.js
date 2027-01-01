/* =====================================================================
 * js/view-home.js — トップ画面（#/）
 * ---------------------------------------------------------------------
 * 「開いてまず何をすればいいか」を 1 画面で示すための入口。
 * 中身はすべて既存のデータ・store から組み立てるだけで、
 * この画面のためのデータは持たない（KOBUN.index と KOBUN.store だけを読む）。
 *
 * 毎日使う人と初めての人では要るものが違うので、先頭だけ出し分ける。
 *   学習履歴がある … 「今日やること」カード（復習の数と主ボタン → 続きから → 進捗）、
 *                     その下に「ほかのおすすめ」2 件を小さく
 *   履歴がない     … アプリの説明と「まずはここから」
 * その下は共通で、
 *   さがす         … 重要度・品詞・教科書の文章・文法・入試への入口を 1 枚に集約
 *                     （作品への入口は「教科書」#/textbook に一本化した）
 *   制作者・ショート動画・共有・末尾のリンク
 *                   … 学習の導線より必ず下に置く
 *
 * おすすめは、未学習が残る文章・作品・重要度/品詞（無ければ五十音行）・文法ドリルから
 * 日付シードの擬似乱数で選ぶ（同じ日は同じおすすめになる）。
 *
 * リンク先は既存のクエリ形式に合わせる（#/words?level=S など）。
 * 新しいルールを増やさないので、フィルタが増えてもここは壊れない。
 * ===================================================================== */
(function () {
  'use strict';

  var K = window.KOBUN;
  var U = K.util;
  var C = K.components;
  var el = U.el;

  /** 覚えた／苦手／未学習の 3 色の帯 */
  function progressBar(sum) {
    function seg(cls, n) {
      if (!n) return null;
      return el('div', {
        class: 'progress-seg ' + cls,
        style: { width: (n / sum.total * 100) + '%' }
      });
    }
    return el('div', { class: 'progress progress-multi' }, [
      seg('is-known', sum.known),
      seg('is-weak', sum.weak)
    ]);
  }

  /** 進捗（帯＋「覚えた／苦手／未学習」の 1 行）。数字はその語の一覧へのリンク */
  function progressBlock(sum) {
    function item(cls, label, n, status) {
      return el('a', { class: 'home-count ' + cls, href: '#/words?status=' + status }, [
        label + ' ', el('b', { text: String(n) })
      ]);
    }
    return el('div', { class: 'home-progress' }, [
      progressBar(sum),
      el('div', { class: 'home-counts' }, [
        item('is-known', '覚えた', sum.known, 'known'),
        item('is-weak', '苦手', sum.weak, 'weak'),
        item('is-new', '未学習', sum.newCount, 'new'),
        el('span', { class: 'muted small', text: '全 ' + sum.total + ' 語' })
      ])
    ]);
  }

  /** 「続きから」。最後に学習したデッキ・最後に読んだ文章。どちらも無ければ null */
  function continueBlock() {
    var deck = K.store.getRecent('deck');
    var passage = K.store.getRecent('passage');
    // 「今日の復習」のデッキは、すぐ上の主ボタンと同じもの（済んでいれば空）なので出さない
    if (deck && /[?&]status=due(&|$)/.test(deck.query || '')) deck = null;
    if (!deck && !passage) return null;
    function row(href, kind, title) {
      return el('a', { class: 'home-row', href: href }, [
        el('span', { class: 'home-row-kind muted', text: kind }),
        el('span', { class: 'home-row-title', text: title })
      ]);
    }
    return el('div', { class: 'home-continue' }, [
      el('h3', { class: 'home-sub', text: '続きから' }),
      deck ? row('#/study' + (deck.query || ''), '学習', deck.label) : null,
      passage ? row('#/passage/' + encodeURIComponent(passage.id), '文章',
        '「' + passage.title + '」' + (passage.workTitle ? passage.workTitle : '')) : null
    ]);
  }

  /* ---------------------------------------------------------------
   * 今日やること（学習履歴がある人のいちばん上）
   * ---------------------------------------------------------------
   * 今日の復習＝苦手の語 ＋ 復習の日が来た「覚えた」語（store.dueSummary）。
   * 「覚えた」にした語は 1 → 3 → 7 → 14 → 30 → 60 日後に戻ってくる。
   * 復習が無い日は、おすすめの 1 件めを「次の一手」として同じ場所に出す。
   * @param nextItem 復習が無いときに出すおすすめ（無ければ null）
   * ------------------------------------------------------------- */
  function todayCard(sum, due, nextItem) {
    var card = el('div', { class: 'card home-today' });
    if (due.total > 0) {
      var detail = [];
      if (due.weak) detail.push('苦手 ' + due.weak + ' 語');
      if (due.review) detail.push('覚えた語の確認 ' + due.review + ' 語');
      card.appendChild(el('h2', { class: 'home-today-title' }, [
        '今日の復習 ', el('span', { class: 'home-today-num', text: String(due.total) }), ' 語'
      ]));
      card.appendChild(el('p', { class: 'home-today-detail muted small', text: detail.join('・') }));
      card.appendChild(el('div', { class: 'home-today-actions' }, [
        el('a', { class: 'btn btn-primary btn-lg', href: '#/study?status=due', text: '今日の復習を始める' }),
        el('a', { class: 'btn', href: '#/quiz?status=due', text: 'クイズで復習' })
      ]));
    } else {
      card.appendChild(el('h2', { class: 'home-today-title', text: '今日の復習は終わりです' }));
      if (nextItem) {
        card.appendChild(el('p', { class: 'home-today-detail muted small', text: '余裕があれば、次はこちら。' }));
        card.appendChild(recoItem(nextItem));
      } else {
        card.appendChild(el('p', { text: '330 語すべてに学習の記録が付きました。クイズで力だめしをしてみてください。' }));
        card.appendChild(el('div', { class: 'deck-links' }, [
          el('a', { class: 'btn btn-primary', href: '#/quiz', text: '330 語からクイズ' }),
          el('a', { class: 'btn', href: '#/textbook', text: '教科書を開く' })
        ]));
      }
    }
    var cont = continueBlock();
    if (cont) card.appendChild(cont);
    card.appendChild(progressBlock(sum));
    return card;
  }

  /* ---------------------------------------------------------------
   * はじめての人（学習履歴なし）
   * 数字を並べても意味がないので、説明と最初の一歩だけを 1 枚で出す。
   * ------------------------------------------------------------- */
  function welcomeCard() {
    var s = K.index.getLevel('S');
    var n = s ? s.count : '';
    return el('div', { class: 'home-hero' }, [
      el('h1', { class: 'home-hero-title', text: '古文単語帳' }),
      el('p', { class: 'home-hero-lead' }, [
        '入試向けの古文単語 ',
        el('b', { text: K.index.words.length + ' 語' }),
        ' と、教科書の定番教材・共通テストの出典 ',
        el('b', { text: K.index.passages.length + ' 編' }),
        ' の文章で学ぶ単語帳です。'
      ]),
      el('div', { class: 'home-first' }, [
        el('h2', { class: 'home-first-title', text: 'まずはここから' }),
        el('p', { class: 'small' }, [
          el('b', { text: 'S 最重要の ' + n + ' 語' }), s ? '（' + s.desc + '）' : '', 'から始めるのがおすすめです。'
        ]),
        el('div', { class: 'home-actions' }, [
          el('a', { class: 'btn btn-primary btn-lg', href: '#/study?level=S', text: 'S ランクの ' + n + ' 語で学習を始める' }),
          el('a', { class: 'btn', href: '#/words?level=S', text: 'まず一覧で眺める' })
        ]),
        el('p', { class: 'muted small', text: '「覚えた／まだ」を押すと、この端末のブラウザに記録されます（サーバーには送りません）。' })
      ]),
      el('div', { class: 'home-actions home-actions-sub' }, [
        el('a', { class: 'btn', href: '#/textbook', text: '教科書の文章を読む' }),
        el('a', { class: 'btn', href: '#/quiz', text: 'クイズ' }),
        K.index.grammar ? el('a', { class: 'btn', href: '#/grammar', text: '文法を調べる' }) : null
      ]),
      // 学習の記録はまだ無くても、文章だけ先に読んだ人はここから戻れる
      continueBlock()
    ]);
  }

  /* ---------------------------------------------------------------
   * おすすめ
   * ---------------------------------------------------------------
   * 未学習が残っている「文章」「作品」「重要度・品詞」と文法ドリル
   * （どれも足りなければ最後の手段として五十音行）から、日付をシードにした
   * 決定的な擬似乱数で選ぶ。同じ日にホームを何度開いても同じおすすめになるが、
   * 日が変われば変わる。
   * 1 件は { lead, links, row } の素のデータで持ち、場所によって 2 通りに描く。
   *   recoItem(item) … 説明文＋ボタン 2 個（「今日やること」の次の一手）
   *   recoRow(item)  … 1 行のリンク（その下の「ほかのおすすめ」）
   * ------------------------------------------------------------- */

  /** 'YYYYMMDD' を数値にしたものをシードにする（今日は同じ、日が変われば変わる） */
  function todaySeed() {
    var d = new Date();
    var s = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
    return s >>> 0;
  }

  /** mulberry32: 依存ライブラリなしの決定的な擬似乱数生成器 */
  function mulberry32(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pickOne(list, rng) {
    if (!list || !list.length) return null;
    return list[Math.floor(rng() * list.length)];
  }

  /** Fisher–Yates。渡した配列は書き換えない */
  function shuffled(list, rng) {
    var arr = list.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  /* --- 候補集め（未学習が 1 語でも残っているものだけ） -------------- */

  /** 文章：その文章のデッキ（330 語＋文章固有語）に未学習が残るもの */
  function passageCandidates() {
    return K.index.passages.map(function (p) {
      var deck = K.index.deckOfPassage(p.id);
      var s = K.store.summaryOf(deck.map(function (c) { return c.id; }));
      return { passage: p, total: s.total, unlearned: s.newCount };
    }).filter(function (c) { return c.total > 0 && c.unlearned > 0; });
  }

  /** 作品：その作品の収録語（passages.vocab ∪ 品詞分解の w ∪ workWords、330 語のみ）に未学習が残るもの */
  function workCandidates() {
    return K.index.works.map(function (w) {
      var list = K.index.wordsByWork.get(w.id) || [];
      var s = K.store.summaryOf(list.map(function (word) { return word.id; }));
      return { work: w, total: s.total, unlearned: s.newCount };
    }).filter(function (c) { return c.total > 0 && c.unlearned > 0; });
  }

  /** 重要度・品詞：未学習が残るものだけ（重要度は S/A/B、品詞は一覧の選択肢と同じ） */
  function levelPosCandidates() {
    var out = [];
    K.index.levels.forEach(function (l) {
      var ids = K.index.words.filter(function (w) { return w.level === l.code; }).map(function (w) { return w.id; });
      var s = K.store.summaryOf(ids);
      if (s.newCount > 0) out.push({ kind: 'level', level: l, total: s.total, unlearned: s.newCount });
    });
    K.index.posList.forEach(function (p) {
      var ids = K.index.words.filter(function (w) { return w.pos === p; }).map(function (w) { return w.id; });
      var s = K.store.summaryOf(ids);
      if (s.newCount > 0) out.push({ kind: 'pos', pos: p, total: s.total, unlearned: s.newCount });
    });
    return out;
  }

  /** 五十音行：最後の手段。他の候補が足りないときだけ埋め合わせに使う */
  function rowCandidates() {
    return K.index.kanaRows.map(function (r) {
      var ids = K.index.words.filter(function (w) { return w.kanaRow === r; }).map(function (w) { return w.id; });
      var s = K.store.summaryOf(ids);
      return { row: r, total: s.total, unlearned: s.newCount };
    }).filter(function (c) { return c.unlearned > 0; });
  }

  /* --- 候補 1 件を描く ------------------------------------------------ */

  function recoItem(item) {
    return el('div', { class: 'reco-item' }, [
      el('p', {}, item.lead),
      el('div', { class: 'deck-links' }, item.links)
    ]);
  }

  function recoRow(item) {
    return el('a', { class: 'home-row', href: item.row.href }, [
      el('span', { class: 'home-row-kind muted', text: item.row.kind }),
      el('span', { class: 'home-row-title', text: item.row.title }),
      item.row.sub ? el('span', { class: 'home-row-sub muted', text: item.row.sub }) : null
    ]);
  }

  /* --- 候補 1 件を組み立てる ------------------------------------------ */

  function reco(row, lead, links) { return { row: row, lead: lead, links: links }; }

  function passageRecoItem(c) {
    var work = K.index.getWork(c.passage.workId);
    return reco(
      { kind: '文章', title: '「' + c.passage.title + '」' + (work ? work.title : ''), sub: '未学習 ' + c.unlearned + ' 語', href: '#/passage/' + encodeURIComponent(c.passage.id) },
      [
        el('b', { text: '「' + c.passage.title + '」' }),
        work ? el('span', { class: 'muted', text: '（' + work.title + '）' }) : '',
        'を読んでみませんか。この文章の単語 ' + c.total + ' 語のうち未学習は ',
        el('b', { text: c.unlearned + ' 語' }), ' です。'
      ],
      [
        el('a', { class: 'btn btn-primary', href: '#/study?passage=' + encodeURIComponent(c.passage.id), text: 'この文章の単語で学習' }),
        el('a', { class: 'btn', href: '#/passage/' + encodeURIComponent(c.passage.id), text: '文章を読む' })
      ]
    );
  }

  function workRecoItem(c) {
    return reco(
      { kind: '作品', title: '「' + c.work.title + '」の単語', sub: '未学習 ' + c.unlearned + ' 語', href: '#/study?work=' + encodeURIComponent(c.work.id) },
      [
        el('b', { text: '「' + c.work.title + '」' }),
        'の単語 ' + c.total + ' 語のうち未学習は ',
        el('b', { text: c.unlearned + ' 語' }), ' です。'
      ],
      [
        el('a', { class: 'btn btn-primary', href: '#/study?work=' + encodeURIComponent(c.work.id), text: 'この作品の単語で学習' }),
        el('a', { class: 'btn', href: '#/work/' + encodeURIComponent(c.work.id), text: '作品ページ' })
      ]
    );
  }

  function levelPosRecoItem(c) {
    if (c.kind === 'level') {
      var l = c.level;
      return reco(
      { kind: '重要度', title: l.code + ' ' + l.label, sub: '未学習 ' + c.unlearned + ' 語', href: '#/study?level=' + l.code + '&status=new' },
        [
          el('b', { text: l.code + ' ' + l.label }),
          'の未学習 ', el('b', { text: c.unlearned + ' 語' }),
          ' はいかがですか（' + l.desc + '）。'
        ],
        [
          el('a', { class: 'btn btn-primary', href: '#/study?level=' + l.code + '&status=new', text: l.code + 'ランクの未学習 ' + c.unlearned + ' 語で学習' }),
          el('a', { class: 'btn', href: '#/words?level=' + l.code + '&status=new', text: '一覧で見る' })
        ]
      );
    }
    return reco(
      { kind: '品詞', title: c.pos, sub: '未学習 ' + c.unlearned + ' 語', href: '#/study?pos=' + encodeURIComponent(c.pos) + '&status=new' },
      [
        el('b', { text: c.pos } ),
        'の未学習 ', el('b', { text: c.unlearned + ' 語' }),
        '（全 ' + c.total + ' 語）はいかがですか。'
      ],
      [
        el('a', { class: 'btn btn-primary', href: '#/study?pos=' + encodeURIComponent(c.pos) + '&status=new', text: c.pos + 'の未学習 ' + c.unlearned + ' 語で学習' }),
        el('a', { class: 'btn', href: '#/words?pos=' + encodeURIComponent(c.pos) + '&status=new', text: '一覧で見る' })
      ]
    );
  }

  function rowRecoItem(c) {
    return reco(
      { kind: '五十音', title: c.row, sub: '未学習 ' + c.unlearned + ' 語', href: '#/study?row=' + encodeURIComponent(c.row) + '&status=new' },
      [
        el('b', { text: c.row }),
        'の未学習 ', el('b', { text: c.unlearned + ' 語' }),
        ' はいかがですか。'
      ],
      [
        el('a', { class: 'btn btn-primary', href: '#/study?row=' + encodeURIComponent(c.row) + '&status=new', text: c.row + 'の未学習 ' + c.unlearned + ' 語で学習' }),
        el('a', { class: 'btn', href: '#/study?status=new', text: '未学習からランダムに' })
      ]
    );
  }

  /* 文法ドリル。単語の進捗とは別の軸なので、
     「まだ一度もやっていない」または「直近の正答率が 80% 未満」のときだけ候補にする。
     文法のデータが読み込まれていない環境では候補にならない（null を返す）。 */
  function grammarRecoItem() {
    if (!K.index.grammar) return null;
    var log = (K.store.getGrammarLog && K.store.getGrammarLog()) || [];
    var recent = log.slice(0, 5);
    var total = 0, correct = 0;
    recent.forEach(function (r) { total += r.total || 0; correct += r.correct || 0; });
    var pct = total ? Math.round(correct / total * 100) : null;
    if (pct != null && pct >= 80) return null;

    var lead = pct == null
      ? ['助動詞や助詞の', el('b', { text: '文法ドリル' }),
         ' はいかがですか。教材の原文から 4 択問題を自動で作ります（1 セット 10 問）。']
      : ['文法ドリルの直近の正答率は ', el('b', { text: pct + '%' }),
         ' です。もう 1 セット解くと、まだ迷う項目が見つかります。'];

    return reco({
      kind: '文法', title: '文法ドリル 10 問',
      sub: pct == null ? '' : '最近の正答率 ' + pct + '%', href: '#/grammar/drill'
    }, lead, [
      el('a', { class: 'btn btn-primary', href: '#/grammar/drill', text: '文法ドリル 10 問' }),
      el('a', { class: 'btn', href: '#/grammar', text: '文法の解説を見る' })
    ]);
  }

  /**
   * 候補の種類（文章／作品／重要度・品詞／文法ドリル）から、日替わりの擬似乱数で
   * 種類ごとに 1 件ずつ選び、種類の順番もシャッフルして need 件返す。
   * 種類が足りないときだけ五十音行で埋める。候補が 1 つも無ければ空配列。
   */
  function pickRecoItems(need) {
    var rng = mulberry32(todaySeed());
    var buckets = [];

    var pc = passageCandidates();
    if (pc.length) buckets.push(passageRecoItem(pickOne(pc, rng)));
    var wc = workCandidates();
    if (wc.length) buckets.push(workRecoItem(pickOne(wc, rng)));
    var lc = levelPosCandidates();
    if (lc.length) buckets.push(levelPosRecoItem(pickOne(lc, rng)));
    var gr = grammarRecoItem();
    if (gr) buckets.push(gr);

    buckets = shuffled(buckets, rng);
    var items = buckets.slice(0, need);

    if (items.length < need) {
      var rc = rowCandidates();
      if (rc.length) items.push(rowRecoItem(pickOne(rc, rng)));
    }
    return items;
  }

  /* ---------------------------------------------------------------
   * さがす（単語・文章・文法・入試への入口）
   * ---------------------------------------------------------------
   * 以前は 5 枚のカードに説明文とタイルを並べていて、スマホでは画面 2 枚ぶんを
   * 占めていた。入口は「どこへ行けるか」が分かれば足りるので、1 枚にまとめて
   * 見出し＋チップだけにし、説明はそれぞれの画面に任せる。
   * ------------------------------------------------------------- */
  function findGroup(title, more, body) {
    return el('div', { class: 'find-group' }, [
      el('div', { class: 'find-head' }, [
        el('h3', { class: 'find-title', text: title }),
        more ? el('a', { class: 'find-more', href: more.href, text: more.text }) : null
      ]),
      body
    ]);
  }

  function findChip(href, label, count) {
    return el('a', { class: 'find-chip', href: href }, [
      el('span', { text: label }),
      count != null ? el('span', { class: 'find-chip-count muted', text: String(count) }) : null
    ]);
  }

  function findCard() {
    var idx = K.index;
    var card = el('div', { class: 'card home-find' }, [
      el('h2', { class: 'card-title', text: 'さがす' })
    ]);
    var wrap = el('div', { class: 'find-groups' });
    card.appendChild(wrap);

    /* 重要度。色だけでは伝わらないので「S 最重要」の形は必ず保つ */
    wrap.appendChild(findGroup('単語を重要度から', { href: '#/words', text: '単語一覧 →' },
      el('div', { class: 'find-levels' }, idx.levels.map(function (l) {
        var s = K.store.summaryOf(idx.words.filter(function (w) { return w.level === l.code; })
          .map(function (w) { return w.id; }));
        return el('a', { class: 'find-level lv-' + l.code, href: '#/words?level=' + l.code, title: l.desc }, [
          el('span', { class: 'badge level level-' + l.code }, [
            el('span', { class: 'level-code', text: l.code }),
            el('span', { class: 'level-name', text: l.label })
          ]),
          el('span', { class: 'find-level-count', text: l.count + ' 語' }),
          el('span', { class: 'find-level-known muted', text: '覚えた ' + s.known })
        ]);
      }))));

    wrap.appendChild(findGroup('単語を品詞から', null,
      el('div', { class: 'find-chips' }, idx.posList.map(function (p) {
        return findChip('#/words?pos=' + encodeURIComponent(p), p,
          idx.words.filter(function (w) { return w.pos === p; }).length);
      }))));

    /* 教科書の文章。学年はそのまま教科書の ?grade= に渡す。
       入試（共通テスト・センター試験の出典）も学年の 1 つとして並ぶ。 */
    wrap.appendChild(findGroup('教科書の文章（' + idx.passages.length + ' 編）',
      { href: '#/textbook', text: '教科書を開く →' },
      el('div', { class: 'find-chips' }, idx.grades.map(function (g) {
        return findChip('#/textbook?grade=' + encodeURIComponent(g), g === idx.EXAM_GRADE ? '入試の出典' : g,
          idx.passages.filter(function (p) { return (p.grade || []).indexOf(g) >= 0; }).length);
      }))));

    /* 古典文法。data/grammar.js が無い環境では出さない */
    if (idx.grammar) {
      // 文法ドリルの最近の正答率（直近 5 セット）。履歴があるときだけ見出しに添える
      var t = 0, ok = 0;
      ((K.store.getGrammarLog && K.store.getGrammarLog()) || []).slice(0, 5).forEach(function (r) {
        t += r.total || 0; ok += r.correct || 0;
      });
      var rate = t ? '（ドリル正答率 ' + Math.round(ok / t * 100) + '%）' : '';
      wrap.appendChild(findGroup('古典文法' + rate, { href: '#/grammar/drill', text: '文法ドリル →' },
        el('div', { class: 'find-chips' }, idx.grammarCategories.map(function (c) {
          return findChip('#/grammar/' + c.key, c.label, c.count);
        }))));
    }
    return card;
  }

  /* ---------------------------------------------------------------
   * 描画
   * ------------------------------------------------------------- */
  function render(params, query, container) {
    var section = el('section', { class: 'view view-home' });
    var sum = K.store.summary(K.index.words.length);

    if (sum.known + sum.weak > 0) {
      var due = K.store.dueSummary();
      // 復習がある日はおすすめ 2 件を下に添えるだけ。無い日は 1 件めを主役に上げる
      var items = pickRecoItems(due.total > 0 ? 2 : 3);
      var next = due.total > 0 ? null : items.shift();
      section.appendChild(el('h1', { class: 'home-title', text: '今日やること' }));
      section.appendChild(todayCard(sum, due, next));
      if (items.length) {
        section.appendChild(el('div', { class: 'home-reco' }, [
          el('h2', { class: 'home-sub', text: 'ほかのおすすめ' })
        ].concat(items.map(recoRow))));
      }
    } else {
      section.appendChild(welcomeCard());
    }

    section.appendChild(findCard());

    // 制作者の YouTube チャンネルへの導線。author.youtube が未設定なら出ない。
    var ytCard = C.youtubeCard({ placement: 'home' });
    if (ytCard) section.appendChild(ytCard);

    // YouTube の動画カード。再生リストが決まらない環境では出ない。
    var videoCard = C.youtubeVideoCard({ placement: 'home' });
    if (videoCard) section.appendChild(videoCard);

    section.appendChild(el('div', { class: 'card home-share' }, [
      el('h2', { class: 'card-title', text: 'このアプリを共有' }),
      C.appShareButtons({ label: '共有' }),
      // 「ホーム画面に追加」（インストールできる環境でだけ出る。それ以外は非表示）
      C.installBlock()
    ]));

    section.appendChild(el('div', { class: 'home-foot' }, [
      el('a', { href: '#/help', text: '使い方' }),
      el('a', { href: '#/help?to=data', text: 'データについて' }),
      el('a', { href: '#/help?to=history', text: '学習履歴について' }),
      el('a', { href: '#/terms', text: '利用規約・プライバシーポリシー' })
    ]));

    // 末尾に制作者（フッター相当の小さな行）
    var author = C.authorLine();
    if (author) {
      author.classList.add('home-author');
      section.appendChild(author);
    }

    container.appendChild(section);
  }

  K.views = K.views || {};
  K.views.home = { render: render };
})();
