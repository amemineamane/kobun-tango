/* =====================================================================
 * js/view-passages.js — 教科書（#/textbook）と文章詳細（#/passage/:id）
 * ---------------------------------------------------------------------
 * 「教科書に出てくる作品と文章の訳、そしてその文章に出てくる単語」を
 * 1 画面で扱うための画面。データは data/passages.js。
 *
 * #/textbook は **作品ごとにまとまった文章（教材）の一覧**。
 * かつて #/works（作品一覧）と #/passages（文章一覧）に分かれていた入口を
 * 1 本にまとめたもので、旧 URL は router.js が #/textbook に転送する。
 *   作品名をタップ → 作品ページ（#/work/:workId、js/view-works.js）
 *   文章名をタップ → 本文ページ（#/passage/:id、このファイルの下半分）
 * 文章はこれからも増えるので、1 編は 1 行だけの **目次** にしてある
 * （冒頭の抜粋などは本文ページに任せる）。上に検索欄・学年・作品へのジャンプを置く。
 *
 * 文章詳細でできること:
 *   ・原文と現代語訳を段落ごとに対応させて読む（上下／横並び、訳の表示切替）
 *   ・**原文のどの語をタップしても品詞・活用・語義が出る**
 *     （data/tokens/<id>.js → C.passageTokenLine → C.tokenPopup）
 *   ・段落ごとに「品詞分解を表で見る」を開く（C.tokenTableOf）
 *   ・この文章の単語一覧（330 語は詳細へリンク、文章固有語はその場で語義）
 *   ・「この文章の単語で学習／クイズ」→ #/study?passage=<id> / #/quiz?passage=<id>
 *
 * 【原文の描き方は 2 通り】
 *   品詞分解あり（data/tokens/<passageId>.js がある）… C.passageTokenLine。
 *     全語タップ可。vocab のハイライトはトークンの上に重ねる。
 *   品詞分解なし … C.passageLine（vocab の surface を文字列一致で拾う従来の描画）。
 *   かつて別枠にあった「品詞分解つき例文（data/examples.js）」は、原文そのものが
 *   品詞分解になったので廃止した（同じ本文の枠が 2 つあると分かりにくいため）。
 *
 * 表示の設定（訳の表示・レイアウト）は store の prefs に覚えさせる。
 * ===================================================================== */
(function () {
  'use strict';

  var K = window.KOBUN;
  var U = K.util;
  var C = K.components;
  var el = U.el;

  /** その文章のデッキの進捗 { total, known, weak, newCount } */
  function progressOf(passage) {
    var deck = K.index.deckOfPassage(passage.id);
    return K.store.summaryOf(deck.map(function (w) { return w.id; }));
  }

  function gradeBadges(passage) {
    return (passage.grade || []).map(function (g) {
      return el('span', { class: 'badge grade', text: g });
    });
  }

  /** 作者名は目次では短く。「未詳（〜とする説がある）」の括弧は作品ページで読める */
  function shortAuthor(work) {
    return String(work.author || '').replace(/（.*$/, '');
  }

  /** 目次の 1 行。行全体が本文ページへのリンク
   *  @param recentId 最後に読んだ文章の id（その行に「続きから」の印を付ける） */
  function passageRow(p, recentId) {
    var sum = progressOf(p);
    var done = sum.total > 0 && sum.known === sum.total;
    var badges = p.exam ? [C.examBadge(p.exam)] : gradeBadges(p);
    return el('a', { class: 'passage-row', href: '#/passage/' + p.id }, [
      el('span', { class: 'passage-row-main' }, [
        el('span', { class: 'passage-row-title', text: p.title }),
        p.section && p.section !== p.title
          ? el('span', { class: 'passage-row-section muted', text: p.section }) : null
      ].concat(badges).concat([
        p.id === recentId ? el('span', { class: 'badge passage-row-recent', text: '続きから' }) : null
      ])),
      done
        ? el('span', { class: 'badge count count-done', title: 'この文章の単語 ' + sum.total + ' 語をすべて覚えました', text: '単語ずみ' })
        : el('span', { class: 'passage-row-progress', title: 'この文章の単語 ' + sum.total + ' 語のうち、覚えた語 ' + sum.known }, [
          el('span', { class: 'passage-row-num' }, [
            el('span', { class: 'sr-only', text: '覚えた語 ' }),
            sum.known + '/' + sum.total
          ]),
          el('span', { class: 'progress', 'aria-hidden': 'true' }, [
            el('span', { class: 'progress-fill', style: { width: (sum.total ? sum.known / sum.total * 100 : 0) + '%' } })
          ])
        ])
    ]);
  }

  /* --- 教科書の検索 ------------------------------------------------- *
   * 文章の題名・段・作品名・作者名への部分一致。空白で区切ると「どれも含む」。
   * 単語の検索と同じ正規化（U.normalizeKana）を両側に掛けるので、
   * ひらがな／カタカナ・全角／半角・濁点の有無は区別しない。
   * 記号だけの入力は正規化すると空になるので、条件なしと同じに扱う。
   * ---------------------------------------------------------------- */
  function normText(v) {
    // NFKC は半角カナ・全角数字のため（normalizeKana は濁点・カタカナ・記号を見る）
    return U.normalizeKana(String(v || '').normalize('NFKC'));
  }
  function searchTerms(q) {
    return String(q || '').split(/[\s　]+/).map(normText).filter(Boolean);
  }
  function matchText(terms, fields) {
    if (!terms.length) return true;
    var hay = fields.map(normText).join('|').toLowerCase();
    return terms.every(function (t) { return hay.indexOf(t.toLowerCase()) >= 0; });
  }

  /* ---------------------------------------------------------------
   * 教科書（#/textbook）
   * 作品ごとに文章（教材）をまとめて並べる目次。作品は <details> で畳めて、
   * 見出しの「作品ページ →」から作品ページへ、文章の行から本文へ進む。
   * 文章がまだ無い作品（作品タグだけの作品）も、収録語の数を添えて出す。
   *
   * 一覧は 2 つのセクションに分かれる。
   *   1. 教科書の定番教材 … data/works.js の順（＝教科書での定番順）
   *   2. 共通テスト・センター試験の出典作品 … work.exam を持つ作品を
   *      **出題年の新しい順**（K.index.examWorks）に並べる。
   *      本文のある作品は文章の行、本文が未収録の作品は作品ページへの 1 行で出す。
   * 絞り込みは ?q=（検索）と ?grade=（学年）。どちらも URL に持つ。
   * 同じ作品が両方に出ることがある（源氏物語は桐壺＝定番教材、
   * 若菜下＝2025 年共通テストの出典）。文章ごとに置き場所を決めている。
   * ------------------------------------------------------------- */
  function renderTextbook(params, query, container) {
    var state = Object.assign({}, query);
    var EXAM = K.index.EXAM_GRADE;

    var recent = K.store.getRecent('passage');
    var recentPassage = recent ? K.index.getPassage(recent.id) : null;
    var recentWork = recentPassage ? K.index.getWork(recentPassage.workId) : null;
    var recentId = recentPassage ? recentPassage.id : '';

    var listWrap = el('div');
    var toolWrap = el('div', { class: 'textbook-tools' });
    var countEl = el('p', { class: 'result-count', role: 'status' });
    var jumpSelect = null;

    /** 条件を変える。検索の入力中はフォーカスが飛ばないよう、URL を静かに
     *  書き換えてリスト部分だけを差し替える（単語一覧と同じやり方）。 */
    function onSearch(value) {
      state.q = value;
      K.router.replaceQuery({ q: value });
      drawList();
    }

    function drawTools() {
      var input = el('input', {
        type: 'search', id: 'f-tq', value: state.q || '',
        placeholder: '題名・作品名・作者・段（例：若紫、第一段）',
        autocomplete: 'off', enterkeyhint: 'search'
      });
      var timer = null;
      input.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          // 待っているあいだに別の画面へ移っていたら、その画面の URL を汚さない
          if (document.body.contains(input)) onSearch(input.value);
        }, 200);
      });
      toolWrap.appendChild(el('label', { class: 'field field-search', for: 'f-tq' }, [
        el('span', { class: 'field-label', text: '文章をさがす' }),
        input
      ]));

      /* 学年。ホームの「さがす」と同じ形・同じ言い方のチップにする */
      function gradeChip(value, label, count) {
        var on = (state.grade || '') === value;
        return el('button', {
          type: 'button', class: 'find-chip' + (on ? ' is-on' : ''), 'aria-pressed': on ? 'true' : 'false',
          onClick: function () { K.router.setQuery({ grade: value }); }
        }, [el('span', { text: label }), el('span', { class: 'find-chip-count muted', text: String(count) })]);
      }
      toolWrap.appendChild(el('div', { class: 'find-chips', role: 'group', 'aria-label': '学年の目安' },
        [gradeChip('', 'すべて', K.index.passages.length)].concat(K.index.grades.map(function (g) {
          return gradeChip(g, g === EXAM ? '入試の出典' : g,
            K.index.passages.filter(function (p) { return (p.grade || []).indexOf(g) >= 0; }).length);
        }))));

      /* 作品へのジャンプ。選択肢は drawList が「いま出ている作品」で埋める */
      jumpSelect = el('select', {
        id: 'f-jump', 'aria-label': '作品へ移動',
        onChange: function () {
          var target = document.getElementById(jumpSelect.value);
          jumpSelect.value = '';           // 同じ作品をもう一度選べるように戻しておく
          if (!target) return;
          if (target.tagName === 'DETAILS') target.open = true;
          target.scrollIntoView({ block: 'start' });
        }
      });
      toolWrap.appendChild(el('div', { class: 'textbook-jump' }, [jumpSelect]));
    }

    /** groups: [{ label, items: [{ id, title }] }] */
    function drawJump(groups) {
      U.clear(jumpSelect);
      jumpSelect.appendChild(el('option', { value: '', text: '作品へ移動…' }));
      groups.forEach(function (g) {
        if (!g.items.length) return;
        jumpSelect.appendChild(el('optgroup', { label: g.label }, g.items.map(function (it) {
          return el('option', { value: it.id, text: it.title });
        })));
      });
      jumpSelect.disabled = !groups.some(function (g) { return g.items.length; });
    }

    /** いま効いている学年フィルタに合う文章か */
    function matchGrade(p) {
      if (!state.grade) return true;
      return (p.grade || []).indexOf(state.grade) >= 0;
    }

    /** 作品 1 件（畳める見出し＋文章の行、または「文章はまだありません」） */
    function workCard(work, list, opts) {
      var words = K.index.wordsByWork.get(work.id) || [];
      var body = list.length
        ? el('div', { class: 'passage-rows' }, list.map(function (p) { return passageRow(p, recentId); }))
        : el('p', { class: 'textbook-empty muted', text: '文章はまだありません／収録語 ' + words.length + ' 語' });
      return el('details', { class: 'card textbook-work', id: opts.id, open: true }, [
        el('summary', { class: 'textbook-work-head' }, [
          el('span', { class: 'textbook-work-name', text: work.title }),
          el('span', { class: 'textbook-work-meta muted', text: [shortAuthor(work), work.genre].filter(Boolean).join('・') }),
          el('span', { class: 'textbook-work-count muted', text: list.length ? list.length + ' 編' : '' }),
          // summary の中のリンクは、押しても開閉せずリンクとして動く
          el('a', { class: 'textbook-work-go', href: '#/work/' + work.id, 'aria-label': '『' + work.title + '』の作品ページ', text: '作品ページ →' })
        ]),
        body
      ]);
    }

    /** 本文が未収録の出典作品。文章の行と同じ高さの 1 行で、作品ページへ送る */
    function examBriefRow(work, id) {
      return el('a', { class: 'passage-row textbook-brief', id: id, href: '#/work/' + work.id }, [
        el('span', { class: 'passage-row-main' }, [
          el('span', { class: 'passage-row-title', text: work.title })
        ].concat(C.examBadges(K.index.examsOfWork(work.id))).concat([
          el('span', { class: 'textbook-brief-note muted', text: [shortAuthor(work), work.genre].filter(Boolean).join('・') + '　本文は未収録（作品の解説のみ）' })
        ])),
        el('span', { class: 'textbook-brief-go', 'aria-hidden': 'true', text: '→' })
      ]);
    }

    function drawList() {
      U.clear(listWrap);
      U.clear(countEl);
      var terms = searchTerms(state.q);
      var shown = 0;      // 出した文章の数
      var briefs = 0;     // 出した「本文は未収録」の作品の数
      var jumpClassic = [], jumpExam = [];

      function matchPassage(p, work) {
        return matchGrade(p) && matchText(terms, [p.title, p.section, work.title, work.author]);
      }
      function matchWork(work) { return matchText(terms, [work.title, work.author]); }

      /* --- 1. 教科書の定番教材 ------------------------------------
       * 入試の出典として入れた文章（grade が '入試'）は下のセクションに回す。
       * 文章がまだ無い作品は収録語つきで出すが、入試の出典作品はここには出さない
       * （下のセクションに必ず出るので、二重に並べない）。
       * ---------------------------------------------------------- */
      var classicWrap = el('div');
      K.index.works.forEach(function (work) {
        var all = K.index.passagesOfWork(work.id).filter(function (p) { return !K.index.isExamPassage(p); });
        var list = all.filter(function (p) { return matchPassage(p, work); });
        if (!list.length) {
          // 文章がある作品なのに 1 編も合わない＝条件から外れた作品
          if (all.length || state.grade || K.index.examsOfWork(work.id).length || !matchWork(work)) return;
        }
        shown += list.length;
        var id = 'tb-classic-' + work.id;
        jumpClassic.push({ id: id, title: work.title });
        classicWrap.appendChild(workCard(work, list, { id: id }));
      });
      if (classicWrap.childNodes.length) {
        listWrap.appendChild(el('div', { class: 'textbook-section-head' }, [
          el('h2', { class: 'textbook-section-title', text: '教科書の定番教材' }),
          el('p', { class: 'muted small', text: '中学・高校の教科書に繰り返し採られる教材です。学年は目安です。' })
        ]));
        listWrap.appendChild(classicWrap);
      }

      /* --- 2. 共通テスト・センター試験の出典作品 -------------------
       * K.index.examWorks（出題年の新しい順）をそのまま並べる。
       * 学年フィルタで「入試」以外を選んでいるときは、このセクションごと出さない。
       * ---------------------------------------------------------- */
      var examWrap = el('div');
      var showBrief = !state.grade || state.grade === EXAM;
      K.index.examWorks.forEach(function (work) {
        var all = K.index.passagesOfWork(work.id).filter(K.index.isExamPassage);
        var list = all.filter(function (p) { return matchPassage(p, work); });
        var id = 'tb-exam-' + work.id;
        if (list.length) {
          shown += list.length;
          examWrap.appendChild(workCard(work, list, { id: id }));
        } else if (!all.length && showBrief && matchWork(work)) {
          briefs += 1;
          examWrap.appendChild(examBriefRow(work, id));
        } else return;
        jumpExam.push({ id: id, title: work.title });
      });
      if (examWrap.childNodes.length) {
        var withText = K.index.passages.filter(K.index.isExamPassage).length;
        listWrap.appendChild(el('div', { class: 'textbook-section-head is-exam' }, [
          el('h2', { class: 'textbook-section-title', text: '入試の出典作品' }),
          el('p', { class: 'small', text: '共通テスト・センター試験（2016 年度以降）の出典 ' + K.index.examWorks.length + ' 作品を、出題年の新しい順に並べました。本文が読めるのは ' + withText + ' 編です。' }),
          el('details', { class: 'textbook-about small' }, [
            el('summary', { text: 'このセクションについて' }),
            el('p', { text: '共通テストは、教科書に載っていない作品から出題されます。だからこそ、初見の文章を単語と文法だけで読む練習が要ります。' }),
            el('p', { text: '収めたのは原文と、このアプリのために書き下ろした現代語訳だけです（試験の設問・注・リード文は載せていません）。本文が未収録の作品も、作者・時代・ジャンルと出題された場面が作品ページで読めます。' })
          ])
        ]));
        listWrap.appendChild(examWrap);
      }

      drawJump([
        { label: '教科書の定番教材', items: jumpClassic },
        { label: '入試の出典作品', items: jumpExam }
      ]);

      if (!listWrap.childNodes.length) {
        listWrap.appendChild(el('div', { class: 'notice' }, [
          el('p', { text: '条件に合う文章がありません。' }),
          el('p', { class: 'muted', text: '題名・作品名・作者名・段（第一段、若紫 など）でさがせます。漢字の題名は漢字で入れてください。' }),
          el('p', {}, [
            el('button', {
              type: 'button', class: 'btn', text: '条件をクリア',
              onClick: function () { K.router.setQuery({ q: '', grade: '' }); }
            })
          ])
        ]));
      } else if (terms.length) {
        countEl.appendChild(el('span', { class: 'count-main', text: shown + ' 編' }));
        countEl.appendChild(el('span', {
          class: 'count-sub muted',
          text: '「' + String(state.q).trim() + '」に合う文章' + (briefs ? '（ほかに本文が未収録の作品 ' + briefs + ' 件）' : '')
        }));
      }
      countEl.hidden = !countEl.childNodes.length;
    }

    drawTools();
    drawList();
    container.appendChild(el('section', { class: 'view view-textbook' }, [
      el('h1', { class: 'view-title', text: '教科書' }),
      recentPassage ? el('a', { class: 'home-row textbook-continue', href: '#/passage/' + recentPassage.id }, [
        el('span', { class: 'home-row-kind muted', text: '続きから読む' }),
        el('span', { class: 'home-row-title', text: '「' + recentPassage.title + '」' + (recentWork ? recentWork.title : '') })
      ]) : el('p', { class: 'view-lead', text: '文章を選ぶと、原文と現代語訳が読めます。その文章に出てくる単語だけで、学習やクイズもできます。' }),
      toolWrap,
      countEl,
      listWrap
    ]));
  }

  /* ---------------------------------------------------------------
   * 文章詳細
   * ------------------------------------------------------------- */
  function renderDetail(params, query, container) {
    var passage = K.index.getPassage(params.id);
    if (!passage) {
      container.appendChild(el('div', { class: 'notice error' }, [
        el('h2', { text: '文章が見つかりません' }),
        el('p', { text: 'id = ' + params.id + ' の文章はありません。' }),
        el('p', {}, [el('a', { href: '#/textbook', text: '教科書へ' })])
      ]));
      return;
    }

    var work = K.index.getWork(passage.workId);

    // ホームの「続きから」用に、最後に開いた文章を覚えておく
    K.store.setRecent('passage', {
      id: passage.id,
      title: passage.title,
      workTitle: work ? work.title : ''
    });

    // アクセス解析（設定が無ければ no-op）
    if (K.analytics) {
      K.analytics.event('passage_view', {
        passage_id: passage.id, work_id: passage.workId || ''
      });
    }

    var entries = K.index.entriesOfPassage(passage.id);
    var deck = K.index.deckOfPassage(passage.id);

    var showTranslation = K.store.getPref('passageTranslation', true);
    var layout = K.store.getPref('passageLayout', 'stack'); // 'stack' | 'side'

    var section = el('section', { class: 'view view-passage' });

    /* --- パンくず・見出し ------------------------------------------ */
    section.appendChild(el('div', { class: 'crumbs' }, [
      el('a', { href: '#/textbook', text: '← 教科書' }),
      work ? el('span', { class: 'muted', text: '　/　' }) : null,
      work ? el('a', { href: '#/work/' + work.id, text: work.title }) : null
    ]));

    /* 入試の出典から採った文章は、タイトルのそばに出題バッジを出す。
       part / section は works.js 側（同じ年の出題）から借りて説明に添える。
       「この本文がそのまま出題された」とは限らないので（同じ作品の別の場面を
       収めたものがある）、断定はせず、詳しくは passage.note に書いてある。 */
    var pexam = passage.exam || null;
    var workExam = pexam
      ? K.index.examsOfWork(passage.workId).filter(function (e) { return e.year === pexam.year; })[0]
      : null;
    var examInfo = pexam ? Object.assign({}, workExam || {}, pexam) : null;

    section.appendChild(el('header', { class: 'passage-head' }, [
      el('div', { class: 'word-head-badges' },
        (work ? [el('span', { class: 'badge pos', text: work.genre })] : [])
          .concat(gradeBadges(passage))
          .concat(examInfo ? [C.examBadge(examInfo)] : [])),
      el('h1', { class: 'view-title passage-title', text: passage.title }),
      el('p', { class: 'muted', text: (work ? work.title + '　/　' + work.author : '') + (passage.section ? '　/　' + passage.section : '') }),
      examInfo ? el('p', { class: 'passage-exam-note small' }, [
        el('span', {
          text: examInfo.year + ' 年度' + (examInfo.test || '')
            + (examInfo.part && examInfo.part !== '本試験' ? '（' + examInfo.part + '）' : '')
            + 'の出典作品です。'
        }),
        el('a', { href: '#/textbook?grade=' + encodeURIComponent(K.index.EXAM_GRADE), text: 'ほかの出典作品 →' })
      ]) : null
    ]));

    /* --- 本文 ------------------------------------------------------ */
    var bodyWrap = el('div', { class: 'card' });
    var controls = el('div', { class: 'passage-controls' });
    var paras = el('div');

    // 品詞分解（data/tokens/<id>.js）。無ければ null で、従来の描画に落ちる
    var tokenParas = K.index.tokensOf(passage.id);

    function drawBody() {
      U.clear(paras);
      paras.className = 'passage-body layout-' + layout + (showTranslation ? '' : ' no-translation');
      passage.paragraphs.forEach(function (p, i) {
        var toks = tokenParas ? tokenParas[i] : null;
        var orig = el('div', { class: 'passage-orig' }, [
          toks
            ? C.passageTokenLine(entries, toks, { passageId: passage.id })
            : C.passageLine(entries, p.text, passage.id)
        ]);
        // 段落ごとの「品詞分解を表で見る」。原文タップと同じ内容を一覧で読める
        if (toks) {
          orig.appendChild(el('details', { class: 'token-details' }, [
            el('summary', { text: '品詞分解を表で見る' }),
            C.tokenTableOf(toks.map(C.normalizeToken))
          ]));
        }
        paras.appendChild(el('div', { class: 'passage-para' }, [
          orig,
          showTranslation
            ? el('div', { class: 'passage-trans' }, [el('p', { text: p.translation || '' })])
            : null
        ]));
      });
    }

    function drawControls() {
      U.clear(controls);
      controls.appendChild(el('button', {
        type: 'button',
        class: 'btn btn-ghost',
        text: showTranslation ? '訳を隠す' : '訳を表示',
        onClick: function () {
          showTranslation = !showTranslation;
          K.store.setPref('passageTranslation', showTranslation);
          drawControls(); drawBody();
        }
      }));
      // 横並びは 860px 以上でしか組めないので、狭い画面ではこのボタンを
      // CSS（.passage-layout-btn）ごと隠す。押しても何も変わらないボタンを
      // 見せないため（押せるのに効かないほうが分かりにくい）。
      controls.appendChild(el('button', {
        type: 'button',
        class: 'btn btn-ghost passage-layout-btn',
        text: layout === 'side' ? '上下に並べる' : '横に並べる',
        onClick: function () {
          layout = layout === 'side' ? 'stack' : 'side';
          K.store.setPref('passageLayout', layout);
          drawControls(); drawBody();
        }
      }));
    }

    /* 原文の下線は 2 種類あり、説明が無いと区別できないので凡例を出す。
       品詞分解がある文章は「下線の無い語もタップできる」ことを先に言う。 */
    var legend = el('div', { class: 'passage-legend' }, [
      tokenParas ? el('span', { class: 'legend-item' }, [
        el('span', { class: 'legend-sample is-tok', text: 'どの語も' }),
        el('span', { text: 'タップすると品詞・活用・語義が出ます' })
      ]) : null,
      el('span', { class: 'legend-item' }, [
        el('span', { class: 'legend-sample is-word', text: '実線の語' }),
        el('span', { text: '重要 330 語（タップで語義・詳細ページへ）' })
      ]),
      el('span', { class: 'legend-item' }, [
        el('span', { class: 'legend-sample is-extra', text: '点線の語' }),
        el('span', { text: 'この文章だけの語（タップで語義）' })
      ])
    ]);

    bodyWrap.appendChild(el('h2', { class: 'card-title', text: '原文と現代語訳' }));
    bodyWrap.appendChild(controls);
    bodyWrap.appendChild(C.foldOnce('legendClosedPassage', '下線とタップの意味', legend));
    bodyWrap.appendChild(paras);
    if (passage.note) {
      bodyWrap.appendChild(el('p', {
        class: 'example-note' + (/要確認/.test(passage.note) ? ' needs-check' : ''),
        text: passage.note
      }));
    }
    section.appendChild(bodyWrap);
    drawControls();
    drawBody();

    /* --- この文章の単語 -------------------------------------------- */
    var sum = K.store.summaryOf(deck.map(function (w) { return w.id; }));
    var qs = U.buildQuery({ passage: passage.id });

    var listWrap = el('div', { class: 'word-list' });
    entries.forEach(function (e) {
      var w = e.word || e.passageWord;
      if (!w) return;
      var row = C.wordRow(w);
      var head = row.querySelector('.word-row-head');
      head.appendChild(el('span', {
        class: 'badge src ' + (e.word ? 'src-example' : 'src-tag'),
        text: e.word ? '330語' : '文章語',
        title: e.word ? 'data/words.js の 330 語。単語詳細ページがあります' : 'この文章の中だけで覚える語（脚注語）'
      }));
      // 本文での形と、この文脈での語義
      var lines = [];
      if (e.word) {
        lines.push('本文の形：' + e.surface + '　→　この文脈では「' + e.meaning + '」');
      }
      if (e.note) lines.push(e.note);
      lines.forEach(function (t) {
        row.appendChild(el('div', {
          class: 'word-row-note muted' + (/要確認/.test(t) ? ' needs-check' : ''),
          text: t
        }));
      });
      listWrap.appendChild(row);
    });

    section.appendChild(el('div', { class: 'card' }, [
      el('h2', { class: 'card-title' }, [
        'この文章の単語',
        el('span', { class: 'muted small', text: '（' + deck.length + '）' })
      ]),
      el('p', { class: 'result-count' }, [
        el('span', { class: 'count-sub muted', text: '覚えた ' + sum.known + '・苦手 ' + sum.weak + '・未学習 ' + sum.newCount })
      ]),
      el('div', { class: 'deck-links' }, [
        el('a', { class: 'btn btn-primary', href: '#/study' + qs, text: 'この文章の単語で学習' }),
        el('a', { class: 'btn', href: '#/quiz' + qs, text: 'この文章の単語でクイズ' }),
        el('a', { class: 'btn btn-ghost', href: '#/words' + qs, text: '一覧で見る' })
      ]),
      deck.length ? listWrap : el('p', { class: 'muted', text: 'まだ語が登録されていません。data/passages.js の vocab に足してください。' })
    ]));

    /* かつてここに「品詞分解つき例文」の枠があった。
       同じ本文が「原文と現代語訳」と「例文」の 2 か所に出て分かりにくかったので、
       原文そのものを品詞分解から描くようにして枠ごと廃止した。
       品詞分解がまだ無い文章は、原文が従来どおり文字列で描かれるだけで、
       ここに何も足さない（DESIGN.md「品詞分解を足すには」参照）。 */

    /* --- 共有 ------------------------------------------------------ */
    section.appendChild(C.shareButtons({
      label: 'この文章を共有',
      text: (work ? work.title : '') + '『' + passage.title + '』を原文と現代語訳で読む｜古文単語帳',
      url: C.absUrl('#/passage/' + passage.id),
      contentType: 'passage', itemId: passage.id
    }));

    /* --- 前後の文章 ------------------------------------------------ */
    var all = K.index.passages;
    var pos = all.indexOf(passage);
    var prev = pos > 0 ? all[pos - 1] : null;
    var next = pos >= 0 && pos < all.length - 1 ? all[pos + 1] : null;
    section.appendChild(el('nav', { class: 'prev-next' }, [
      prev ? el('a', { class: 'pn pn-prev', href: '#/passage/' + prev.id }, [
        el('span', { class: 'pn-label muted', text: '← 前の文章' }),
        el('span', { class: 'pn-kana', text: prev.title })
      ]) : el('span', { class: 'pn pn-empty' }),
      next ? el('a', { class: 'pn pn-next', href: '#/passage/' + next.id }, [
        el('span', { class: 'pn-label muted', text: '次の文章 →' }),
        el('span', { class: 'pn-kana', text: next.title })
      ]) : el('span', { class: 'pn pn-empty' })
    ]));

    container.appendChild(section);
  }

  K.views = K.views || {};
  K.views.textbook = { render: renderTextbook };
  K.views.passage = { render: renderDetail };
})();
