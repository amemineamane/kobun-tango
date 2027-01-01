/* =====================================================================
 * js/view-quiz.js — 4択クイズ（#/quiz）
 * ---------------------------------------------------------------------
 * SCHEMA.md の例のとおり、誤答（ディストラクタ）は **同じ品詞の別語** から取る。
 * 同じ品詞から 3 つ取れない場合だけ、全体から補う。
 * 出題は単語一覧と同じクエリで絞れる（#/quiz?level=S&pos=敬語）。
 *
 * #/quiz?passage=<id> なら、その文章に出てくる語だけが出題対象になる。
 * このとき誤答の母集団もその文章の語なので「同じ文章の他の語」が並ぶ。
 * 8 語に満たない小さな文章では母集団を 330 語に広げ、同品詞から補う。
 *
 * 出題形式:
 *   'w2m' 語 → 意味（既定）
 *   'm2w' 意味 → 語
 *
 * 問う語義（?sense=）:
 *   'first' 第一義だけ（既定）
 *   'all'   その語のすべての語義から 1 つ（多義語の 2 つ目以降も問う）。
 *           文章を指定したとき（?passage=）は、その文脈の語義を問うので効かない。
 *
 * 出題の順（?order=）:
 *   'smart'  苦手 → 復習の日が来た語 → 未学習 → 覚えた語 の順に選ぶ（既定）。
 *            同じ組の中ではシャッフルする。問題数より語が多いときに効く。
 *   'random' 完全にランダム
 *
 * 選択肢は { word, label } で持つ（label は画面に出す文字列）。
 * 誤答は「正解の語のどれかの語義と同じ字面」にならないものだけを選ぶ
 * （別の語が同じ語義を持つと、誤答のはずの選択肢も正解になってしまうため）。
 *
 * 結果は localStorage に記録する（store.recordAnswer が面倒を見る）。
 * 不正解なら 'weak'。正解なら 'known' だが、苦手の語だけは 2 回続けて
 * 正解するまで 'weak' のまま（4 択のまぐれ当たりで苦手が消えないように）。
 * ===================================================================== */
(function () {
  'use strict';

  var K = window.KOBUN;
  var U = K.util;
  var C = K.components;
  var el = U.el;

  function pickOne(list) { return list[Math.floor(Math.random() * list.length)]; }

  /** その語で問う語義。sense が 'all' なら全語義から 1 つ、そうでなければ第一義 */
  function senseOf(w, sense) {
    if (sense === 'all' && !w.isPassageWord && w.meanings && w.meanings.length > 1) return pickOne(w.meanings);
    return w.primaryMeaning;
  }

  /** 同品詞から誤答を 3 つ選ぶ。戻り値は { word, label } の配列
   *  asked は正解として問う語義（w2m では正解の選択肢、m2w では問題文になる） */
  function pickDistractors(answer, asked, pool, mode, sense) {
    var answerMeanings = new Set((answer.meanings || []).concat([answer.primaryMeaning, asked]));
    var used = new Set(mode === 'm2w' ? [answer.kana] : []);
    var samePos = pool.filter(function (w) {
      return w.pos === answer.pos && w.id !== answer.id;
    });
    var chosen = [];
    function take(list) {
      U.shuffle(list).forEach(function (w) {
        if (chosen.length >= 3) return;
        if (chosen.some(function (c) { return c.word === w; })) return;
        var label;
        if (mode === 'm2w') {
          // 意味 → 語：問う語義を自分も持っている語は、選ばれても正解になるので外す
          if ((w.meanings || [w.primaryMeaning]).indexOf(asked) >= 0) return;
          label = w.kana;
        } else {
          // 語 → 意味：正解の語のどれかの語義と同じ字面は、誤答にできない
          label = senseOf(w, sense);
          if (answerMeanings.has(label)) label = w.primaryMeaning;
          if (answerMeanings.has(label)) return;
        }
        if (used.has(label)) return;              // 見た目が同じ選択肢は除く
        used.add(label);
        chosen.push({ word: w, label: label });
      });
    }
    take(samePos);
    if (chosen.length < 3) take(pool.filter(function (w) { return w.id !== answer.id; }));
    if (chosen.length < 3) take(K.index.words.filter(function (w) { return w.id !== answer.id; }));
    return chosen.slice(0, 3);
  }

  /** 出題する語を count 個選ぶ。order が 'smart' なら
   *  苦手 → 復習の日が来た「覚えた」語 → 未学習 → 覚えた語 の順（組の中はシャッフル） */
  function pickWords(deck, count, order) {
    if (order !== 'smart') return U.shuffle(deck).slice(0, count);
    var groups = [[], [], [], []];
    deck.forEach(function (w) {
      var st = K.store.getStatus(w.id);
      var g = st === 'weak' ? 0 : (st === 'known' ? (K.store.isDue(w.id) ? 1 : 3) : 2);
      groups[g].push(w);
    });
    var picked = [];
    groups.forEach(function (g) { picked = picked.concat(U.shuffle(g)); });
    // 出題の並びまで「苦手が先」だと単調なので、選んだあとで混ぜる
    return U.shuffle(picked.slice(0, count));
  }

  function buildQuestions(deck, count, mode, sense, order) {
    var pool = deck.length >= 8 ? deck : K.index.words; // 誤答の母集団
    return pickWords(deck, count, order).map(function (w) {
      var asked = senseOf(w, sense);
      var distractors = pickDistractors(w, asked, pool, mode, sense);
      var choices = U.shuffle([{ word: w, label: mode === 'm2w' ? w.kana : asked }].concat(distractors));
      return { word: w, asked: asked, choices: choices };
    });
  }

  /* 「詳しい設定」の開閉。値を変えるたびに画面ごと描き直すので、
     ここに持っておかないと 1 つ変えただけで閉じてしまう。 */
  var advancedOpen = false;

  function render(params, query, container) {
    var state = Object.assign({ sort: 'kana' }, query);
    var mode = state.mode === 'm2w' ? 'm2w' : 'w2m';
    var count = Number(state.count) || Number(K.store.getPref('quizCount', 10)) || 10;
    var sense = (state.sense || K.store.getPref('quizSense', 'first')) === 'all' ? 'all' : 'first';
    var order = (state.order || K.store.getPref('quizOrder', 'smart')) === 'random' ? 'random' : 'smart';

    // ?passage= があればその文章の語（文章固有語を含む）が出題対象になる
    var deck = C.applyFilters(C.deckSource(state), state);
    var questions = [];
    var qi = 0;
    var answers = [];   // { word, chosen, correct }
    var locked = false;

    var section = el('section', { class: 'view view-quiz' });
    var filterWrap = el('div');
    var setupWrap = el('div', { class: 'quiz-setup' });
    var stage = el('div', { class: 'quiz-stage' });

    function onChange(patch) {
      Object.assign(state, patch);
      K.router.setQuery(patch);
    }

    function drawFilters() {
      U.clear(filterWrap);
      filterWrap.appendChild(C.filterBar(state, onChange, { showSort: false }));
    }

    /* 「問う語義」「出題の順」は既定のままで困らない設定なので畳む。
       既定と違う値のときは、畳んだ見出しにその値を出して気づけるようにする。 */
    function advancedSettings(senseField, orderField) {
      var chips = [];
      if (sense === 'all' && !state.passage) chips.push('すべての語義から');
      if (order === 'random') chips.push('出題の順：ランダム');
      var box = el('details', { class: 'quiz-advanced' }, [
        el('summary', {}, [
          el('span', { text: '詳しい設定' }),
          chips.length ? el('span', { class: 'filter-chips' }, chips.map(function (t) {
            return el('span', { class: 'filter-chip', text: t });
          })) : null
        ]),
        el('div', { class: 'quiz-advanced-body' }, [senseField, orderField])
      ]);
      box.open = advancedOpen;
      box.addEventListener('toggle', function () { advancedOpen = box.open; });
      return box;
    }

    function drawSetup() {
      U.clear(setupWrap);
      setupWrap.appendChild(el('div', { class: 'quiz-options' }, [
        el('label', { class: 'field' }, [
          el('span', { class: 'field-label', text: '出題形式' }),
          el('select', {
            onChange: function (e) { onChange({ mode: e.target.value }); }
          }, [
            (function () { var o = el('option', { value: 'w2m', text: '語 → 意味' }); if (mode === 'w2m') o.selected = true; return o; })(),
            (function () { var o = el('option', { value: 'm2w', text: '意味 → 語' }); if (mode === 'm2w') o.selected = true; return o; })()
          ])
        ]),
        el('label', { class: 'field' }, [
          el('span', { class: 'field-label', text: '問題数' }),
          el('select', {
            onChange: function (e) {
              K.store.setPref('quizCount', Number(e.target.value));
              onChange({ count: e.target.value });
            }
          }, [5, 10, 20, 30].map(function (n) {
            var o = el('option', { value: n, text: n + ' 問' });
            if (n === count) o.selected = true;
            return o;
          }))
        ]),
        advancedSettings(el('label', { class: 'field' }, [
          el('span', { class: 'field-label', text: '問う語義' }),
          el('select', {
            disabled: !!state.passage,
            onChange: function (e) {
              K.store.setPref('quizSense', e.target.value);
              onChange({ sense: e.target.value });
            }
          }, [['first', '第一義だけ'], ['all', 'すべての語義から']].map(function (o) {
            var opt = el('option', { value: o[0], text: o[1] });
            if (o[0] === sense) opt.selected = true;
            return opt;
          }))
        ]),
        el('label', { class: 'field' }, [
          el('span', { class: 'field-label', text: '出題の順' }),
          el('select', {
            onChange: function (e) {
              K.store.setPref('quizOrder', e.target.value);
              onChange({ order: e.target.value });
            }
          }, [['smart', '苦手・未学習を優先'], ['random', 'ランダム']].map(function (o) {
            var opt = el('option', { value: o[0], text: o[1] });
            if (o[0] === order) opt.selected = true;
            return opt;
          }))
        ])),
        el('p', { class: 'muted small', text: '出題対象：' + deck.length + ' 語（誤答は同じ品詞の語から選びます）' +
          (state.passage ? '。文章を指定したときは、その文脈での語義を問います。' : '') })
      ]));
    }

    function start() {
      questions = buildQuestions(deck, Math.min(count, deck.length), mode, sense, order);
      qi = 0;
      answers = [];
      locked = false;
      drawQuestion();
    }

    function drawStart() {
      U.clear(stage);
      if (deck.length < 4) {
        stage.appendChild(el('div', { class: 'notice' }, [
          el('p', { text: '4択にするには最低 4 語必要です（今の条件では ' + deck.length + ' 語）。フィルタをゆるめてください。' })
        ]));
        return;
      }
      stage.appendChild(el('div', { class: 'card quiz-start' }, [
        el('p', {}, [
          el('b', { text: String(Math.min(count, deck.length)) }), ' 問出題します。'
        ]),
        el('button', { class: 'btn btn-primary btn-lg', type: 'button', text: 'はじめる', onClick: start })
      ]));
    }

    function drawQuestion() {
      U.clear(stage);
      if (qi >= questions.length) { drawResult(); return; }
      var q = questions[qi];
      var w = q.word;

      var promptText = mode === 'm2w' ? q.asked : w.kana;
      var promptSub = mode === 'm2w'
        ? '（' + w.pos + '・' + w.levelLabel + '）'
        : (w.kanji ? '〔' + w.kanji + '〕' : '');

      var choicesWrap = el('div', { class: 'quiz-choices' });
      /* 答え合わせは 3 つの箱に分ける。
         .quiz-feedback … 正誤・語・語義
         .quiz-next     … 「次の問題」（語義の直後。スマホでは画面下に貼り付く）
         .quiz-example  … 用例（該当語を含む 1 文）
         .quiz-next を .quiz-feedback の中に入れてしまうと、position: sticky が
         その短い箱の中に閉じ込められて下タブの裏に入ってしまうので、
         3 つともカードの直下に並べる。 */
      var feedback = el('div', { class: 'quiz-feedback' });
      var nextWrap = el('div', { class: 'quiz-next' });
      var exampleWrap = el('div', { class: 'quiz-example' });
      var card = el('div', { class: 'card quiz-card' });

      q.choices.forEach(function (c, n) {
        var label = c.label;
        var btn = el('button', {
          type: 'button',
          class: 'quiz-choice',
          onClick: function () { choose(c, btn); }
        }, [
          el('span', { class: 'choice-num', text: String(n + 1) }),
          el('span', { class: 'choice-label', text: label })
        ]);
        choicesWrap.appendChild(btn);
      });

      function choose(c, btn) {
        if (locked) return;
        locked = true;
        var correct = c.word.id === w.id;
        K.store.recordAnswer(w.id, correct);
        answers.push({ word: w, chosen: c, correct: correct });

        Array.prototype.forEach.call(choicesWrap.children, function (b, n) {
          b.disabled = true;
          var cw = q.choices[n].word;
          if (cw.id === w.id) b.classList.add('is-correct');
        });
        if (!correct) btn.classList.add('is-wrong');

        U.clear(feedback); U.clear(nextWrap); U.clear(exampleWrap);
        feedback.appendChild(el('p', { class: 'feedback-line ' + (correct ? 'ok' : 'ng'), text: correct ? '正解' : '不正解' }));
        feedback.appendChild(el('div', { class: 'feedback-word' }, [
          el('a', { href: C.wordHref(w), class: 'feedback-kana', text: w.kana }),
          w.kanji ? el('span', { class: 'muted', text: '〔' + w.kanji + '〕' }) : null,
          el('span', { class: 'badge pos', text: w.pos }),
          C.levelBadge(w)
        ]));
        /* 多義語で 2 つ目以降の語義を問うたときは、どの語義だったかを太字で示す */
        var meaningLine = el('p', { class: 'feedback-meaning' });
        w.meanings.forEach(function (m, n) {
          if (n) meaningLine.appendChild(document.createTextNode('／'));
          meaningLine.appendChild(sense === 'all' && w.meanings.length > 1 && m === q.asked
            ? el('b', { text: m }) : document.createTextNode(m));
        });
        feedback.appendChild(meaningLine);
        if (w.isPassageWord) {
          feedback.appendChild(el('p', {
            class: 'muted small',
            text: '本文の形：' + w.surface + '　（「' + w.passageTitle + '」の脚注語）'
          }));
        }
        /* 「次の問題」は語義のすぐ下。用例のあとに置くと、用例が長い語で
           ボタンが画面外まで押し出されて、答え合わせのテンポが落ちる。 */
        var nextBtn = el('button', {
          class: 'btn btn-primary', type: 'button',
          text: qi + 1 >= questions.length ? '結果を見る' : '次の問題 →',
          onClick: function () { qi++; locked = false; drawQuestion(); }
        });
        nextWrap.appendChild(nextBtn);

        /* 用例＝この語を含む 1 文（品詞分解の w が根拠）。段落まるごとだと
           スマホで 3〜4 画面ぶんになるので、文法ページと同じ「該当語を含む
           1 文」に切る。前後と現代語訳は出典の文章ページで読める。 */
        var usage = C.usageFor(w.id, { sentence: true });
        if (usage) {
          exampleWrap.appendChild(usage.line);
          if (usage.translation) {
            exampleWrap.appendChild(el('p', { class: 'example-translation', text: usage.translation }));
          }
          exampleWrap.appendChild(el('p', { class: 'example-head' }, [
            el('a', {
              class: 'example-work',
              href: '#/passage/' + usage.passage.id,
              text: usage.label + 'で読む →'
            })
          ]));
        }
        /* 答え合わせのあとは「選択肢の ○／× → 正誤 → 語義 → 次の問題」が
           一度に見えるように、カードの頭までスクロールする。ボタンに
           focus() させるだけだと、貼り付いたボタンは「すでに見えている」
           扱いになってスクロールが起きず、正誤や語義が帯の裏に隠れる。 */
        nextBtn.focus({ preventScroll: true });
        card.scrollIntoView({ block: 'start' });
      }

      stage.appendChild(el('div', { class: 'quiz-progress' }, [
        el('div', { class: 'progress' }, [
          el('div', { class: 'progress-fill', style: { width: (qi / questions.length * 100) + '%' } })
        ]),
        el('p', { class: 'progress-text muted', text: '第 ' + (qi + 1) + ' 問 / ' + questions.length })
      ]));
      [
        el('p', { class: 'quiz-prompt-label muted', text: mode === 'm2w' ? 'この意味の語は？' : 'この語の意味は？' }),
        el('p', { class: 'quiz-prompt', text: promptText }),
        promptSub ? el('p', { class: 'quiz-prompt-sub muted', text: promptSub }) : null,
        choicesWrap,
        feedback,
        nextWrap,
        exampleWrap
      ].forEach(function (node) { if (node) card.appendChild(node); });
      stage.appendChild(card);
    }

    function drawResult() {
      var correct = answers.filter(function (a) { return a.correct; }).length;
      K.store.pushQuizResult({ total: answers.length, correct: correct, mode: mode, filter: state });

      U.clear(stage);
      var wrongs = answers.filter(function (a) { return !a.correct; });
      var pct = Math.round(correct / (answers.length || 1) * 100);

      // アクセス解析：完走したときだけ 1 件（1 問ごとの正誤は送らない）
      if (K.analytics) {
        K.analytics.event('quiz_complete', Object.assign(K.analytics.deck(state), {
          count: answers.length, correct: correct, score_pct: pct
        }));
      }

      var resultCard = el('div', { class: 'card quiz-result' }, [
        el('h2', { text: '結果' }),
        el('p', { class: 'score' }, [
          el('span', { class: 'big', text: String(correct) }),
          ' / ' + answers.length + ' 問正解',
          el('span', { class: 'score-pct muted', text: '（' + Math.round(correct / (answers.length || 1) * 100) + '%）' })
        ]),
        el('div', { class: 'progress score-bar' }, [
          el('div', {
            class: 'progress-fill',
            style: { width: (correct / (answers.length || 1) * 100) + '%' }
          })
        ]),
        el('p', { class: 'muted', text: '間違えた語は「苦手」として保存しました。苦手の語は、2 回続けて正解すると「覚えた」に戻ります。' }),
        el('div', { class: 'deck-links' }, [
          el('button', { class: 'btn btn-primary', type: 'button', text: 'もう一度', onClick: start }),
          wrongs.length ? el('button', {
            class: 'btn', type: 'button', text: '間違えた語だけ出題',
            onClick: function () {
              deck = wrongs.map(function (a) { return a.word; });
              count = deck.length;
              start();
            }
          }) : null,
          el('a', { class: 'btn btn-ghost', href: '#/words' + U.buildQuery({ status: 'weak' }), text: '苦手な語を一覧で見る' })
        ])
      ]);

      /* 共有。リンク先は「結果画面」ではなく **同じ条件でクイズを始められる URL**
         にする（結果は端末の中にしかないので、開いた人が同じ土俵で挑戦できる形が良い）。
         問題数は実際に解いた数を渡す。 */
      var shareQuery = {};
      ['q', 'level', 'pos', 'row', 'work', 'passage', 'status', 'mode'].forEach(function (k) {
        if (state[k]) shareQuery[k] = state[k];
      });
      if (sense === 'all' && !state.passage) shareQuery.sense = 'all';
      shareQuery.order = 'random';   // 開いた人の学習履歴に左右されない条件にする
      shareQuery.count = answers.length;
      resultCard.appendChild(C.shareButtons({
        label: '結果を共有',
        text: '古文単語クイズ ' + answers.length + ' 問中 ' + correct + ' 問正解（正答率 ' + pct + '%）！【' +
          C.deckLabel(state) + '】',
        url: C.absUrl('#/quiz' + U.buildQuery(shareQuery)),
        contentType: 'quiz', itemId: K.analytics ? K.analytics.deck(state).deck_id : ''
      }));
      var ytLine = C.youtubeLinkLine({ placement: 'quiz' });
      if (ytLine) resultCard.appendChild(ytLine);
      stage.appendChild(resultCard);

      if (wrongs.length) {
        var list = el('div', { class: 'word-list' });
        wrongs.forEach(function (a) { list.appendChild(C.wordRow(a.word)); });
        stage.appendChild(el('div', { class: 'card' }, [
          el('h2', { class: 'card-title', text: '間違えた語（' + wrongs.length + '）' }),
          list
        ]));
      }
    }

    /* 数字キーで回答 */
    function onKey(e) {
      if (!document.body.contains(stage)) { document.removeEventListener('keydown', onKey); return; }
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      var n = Number(e.key);
      if (n >= 1 && n <= 4) {
        var btns = stage.querySelectorAll('.quiz-choice');
        if (btns[n - 1] && !btns[n - 1].disabled) { e.preventDefault(); btns[n - 1].click(); }
      }
    }
    document.addEventListener('keydown', onKey);

    section.appendChild(el('h1', { class: 'view-title', text: 'クイズ（4択）' }));
    section.appendChild(filterWrap);
    section.appendChild(setupWrap);
    section.appendChild(stage);
    container.appendChild(section);

    drawFilters();
    drawSetup();
    drawStart();
  }

  K.views = K.views || {};
  K.views.quiz = { render: render };
})();
