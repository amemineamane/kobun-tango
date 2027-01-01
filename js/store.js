/* =====================================================================
 * js/store.js — 学習履歴ストア（localStorage）
 * ---------------------------------------------------------------------
 * 【保存キー】
 *   kobun.v1.progress … { "<学習キー>": { status, seen, correct, wrong, updatedAt } }
 *   kobun.v1.prefs    … 画面の設定（フィルタの記憶など）
 *   kobun.v1.quizlog  … クイズの結果履歴（最新 50 件）
 *   kobun.v1.grammar  … 文法ドリルの結果履歴（最新 50 件）
 *                       { at, total, correct, kind, cat, entry }
 *                       単語の学習履歴（progress）とは別にしてある。文法ドリルは
 *                       「語」ではなく「文法項目」を答えるので、progress の
 *                       キー（wordId / p:…）に載せられない。
 *   kobun.v1.recent   … 最後に開いた場所（ホームの「続きから」）
 *                       { passage: {...}, deck: {...} }
 *
 * 【学習キー】2 種類ある。どちらも文字列として保存する。
 *   "39"                    … data/words.js の **id**（330 語）。
 *   "p:<passageId>:<index>" … data/passages.js の文章固有語
 *                             （330 語に無く、その文章の中だけで覚える語）。
 *
 * 【重要】330 語のキーは必ず id を使う。
 *   SCHEMA.md にあるとおり kana は重複しうる（ながむ／ゐる）ので、
 *   kana をキーにすると別語の履歴が混ざる。
 *   文章固有語は id を持たないので、作品・文章をまたいで衝突しない
 *   "p:" 接頭辞つきのキーにしてある（数値キーとも混ざらない）。
 *   summary() は「330 語の進捗」を出すので、数値キーだけを数える。
 *
 * 【status】
 *   'new'   未学習（既定。エントリ自体が無い場合もこれ）
 *   'weak'  苦手（「まだ」を押した／クイズで間違えた）
 *   'known' 覚えた
 *
 * 【復習のタイミング（間隔反復）】
 *   progress の各エントリに、次の 3 つを足してある（どれも無くてよい＝
 *   以前の版で保存した履歴もそのまま読める。だから "v1" のまま）。
 *     streak   … 連続で正解した回数（間違えたら 0）
 *     interval … 次の復習までの日数（INTERVALS の段。覚えた語だけが持つ）
 *     dueAt    … 次に復習する日（その日の 0 時のミリ秒）
 *   ・クイズの正解 … 未学習の語は 1 回で「覚えた」になるが、翌日に復習が来る。
 *                    苦手の語は **2 回続けて** 正解して初めて「覚えた」に戻る
 *                    （4 択のまぐれ当たり 1 回で苦手が消えないようにする）。
 *   ・フラッシュカードの「覚えた」… 答えを見たうえでの自己申告なので 1 回で「覚えた」。
 *   ・復習の日が来た語に正解すると、間隔が 1 → 3 → 7 → 14 → 30 → 60 日と延びる。
 *     期限より前に正解しても間隔は延ばさない（同じ日に何度解いても 1 段だけ）。
 *   ・間違えたら「苦手」に戻り、間隔は最初からやり直す。
 *   ・以前の版で「覚えた」にした語（dueAt が無い）は、最後に触った日の
 *     LEGACY_DAYS 日後を復習の日とみなす（dueOf）。
 *   「今日の復習」＝ 苦手の語 ＋ 復習の日が来た「覚えた」語（isDue）。
 *   保存形式を壊す変更をするときは "v1" を "v2" に上げ、v1 からの移行を書く。
 * ===================================================================== */
(function () {
  'use strict';

  var PREFIX = 'kobun.v1.';
  var K_PROGRESS = PREFIX + 'progress';
  var K_PREFS = PREFIX + 'prefs';
  var K_QUIZLOG = PREFIX + 'quizlog';
  var K_GRAMMAR = PREFIX + 'grammar';
  var K_RECENT = PREFIX + 'recent';

  var available = (function () {
    try {
      var t = PREFIX + 'test';
      localStorage.setItem(t, '1');
      localStorage.removeItem(t);
      return true;
    } catch (e) { return false; }
  })();

  var DAY = 24 * 60 * 60 * 1000;
  var INTERVALS = [1, 3, 7, 14, 30, 60];   // 復習の間隔（日）。正解するたびに 1 段進む
  var LEGACY_DAYS = 3;                     // dueAt を持たない昔の「覚えた」語の扱い

  /** その日の 0 時（端末の時刻）。復習の期限は「日」で数える */
  function startOfDay(t) {
    var d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /** days 日後の 0 時。DST のある地域でもずれないよう日付で足す */
  function dayAfter(t, days) {
    var d = new Date(startOfDay(t));
    d.setDate(d.getDate() + days);
    return d.getTime();
  }

  /** 「覚えた」語の次の復習日。覚えた語でなければ 0 */
  function dueOf(e) {
    if (!e || e.status !== 'known') return 0;
    if (e.dueAt) return e.dueAt;
    return dayAfter(e.updatedAt || 0, LEGACY_DAYS);
  }

  /** 覚えた語にする／覚えた語の復習に正解した、のどちらでも呼ぶ。
   *  初めてなら 1 日後。復習の日が来ていれば間隔を 1 段延ばす。
   *  期限より前なら何も変えない。 */
  function scheduleKnown(e, now, wasKnown) {
    if (!wasKnown || !e.interval) {
      e.interval = INTERVALS[0];
      e.dueAt = dayAfter(now, e.interval);
      return;
    }
    var due = e.dueAt || dayAfter(e.updatedAt || 0, LEGACY_DAYS);
    if (now < due) { e.dueAt = due; return; }
    var n = INTERVALS.indexOf(e.interval);
    e.interval = INTERVALS[Math.min(n + 1, INTERVALS.length - 1)] || INTERVALS[0];
    e.dueAt = dayAfter(now, e.interval);
  }

  function unschedule(e) {
    delete e.interval;
    delete e.dueAt;
  }

  function isProgressMap(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  var memory = {}; // localStorage が使えない環境（プライベートモード等）の代替

  function readRaw(key, fallback) {
    if (!available) return memory[key] !== undefined ? memory[key] : fallback;
    try {
      var s = localStorage.getItem(key);
      return s == null ? fallback : JSON.parse(s);
    } catch (e) { return fallback; }
  }

  function writeRaw(key, value) {
    if (!available) { memory[key] = value; return; }
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch (e) { memory[key] = value; }
  }

  var progress = readRaw(K_PROGRESS, {});
  if (!isProgressMap(progress)) progress = {};
  var prefs = readRaw(K_PREFS, {});
  if (!isProgressMap(prefs)) prefs = {};

  var Store = {
    available: available,

    STATUSES: ['new', 'weak', 'known'],
    STATUS_LABEL: { 'new': '未学習', 'weak': '苦手', 'known': '覚えた' },

    /** 学習状態を返す（未登録なら 'new'） */
    getStatus: function (id) {
      var e = progress[String(id)];
      return (e && e.status) || 'new';
    },

    getEntry: function (id) {
      return progress[String(id)] || null;
    },

    /** 学習状態を手で設定する（単語詳細の切り替えボタン）。
     *  回答回数は変えない。'known' にすると 1 日後に復習が来る。 */
    setStatus: function (id, status) {
      var k = String(id);
      var now = Date.now();
      if (status === 'new') {
        if (progress[k]) {
          // 回答回数は残しておきたいので status だけ戻す
          progress[k].status = 'new';
          progress[k].streak = 0;
          unschedule(progress[k]);
          progress[k].updatedAt = now;
        }
      } else {
        var e = progress[k] || { seen: 0, correct: 0, wrong: 0 };
        var wasKnown = e.status === 'known';
        e.status = status;
        if (status === 'known') {
          if (!wasKnown) scheduleKnown(e, now, false);
        } else {
          e.streak = 0;
          unschedule(e);
        }
        e.updatedAt = now;
        progress[k] = e;
      }
      writeRaw(K_PROGRESS, progress);
      document.dispatchEvent(new CustomEvent('kobun:progress', { detail: { id: String(id) } }));
    },

    /** クイズ／フラッシュカードの回答を記録する。
     *  opts.self = true … フラッシュカードの自己申告（答えを見て「覚えた」）。
     *                     苦手の語でも 1 回で「覚えた」に戻す。
     *  クイズ（self なし）では、苦手の語は 2 回続けて正解するまで苦手のまま。 */
    recordAnswer: function (id, correct, opts) {
      var k = String(id);
      var self = !!(opts && opts.self);
      var now = Date.now();
      var e = progress[k] || { status: 'new', seen: 0, correct: 0, wrong: 0 };
      var before = e.status || 'new';
      e.seen = (e.seen || 0) + 1;
      if (correct) {
        e.correct = (e.correct || 0) + 1;
        e.streak = (e.streak || 0) + 1;
        if (before === 'known') {
          scheduleKnown(e, now, true);
        } else if (self || before !== 'weak' || e.streak >= 2) {
          e.status = 'known';
          scheduleKnown(e, now, false);
        }
      } else {
        e.wrong = (e.wrong || 0) + 1;
        e.streak = 0;
        e.status = 'weak';
        unschedule(e);
      }
      e.updatedAt = now;
      progress[k] = e;
      writeRaw(K_PROGRESS, progress);
      document.dispatchEvent(new CustomEvent('kobun:progress', { detail: { id: String(id) } }));
    },

    /** 330 語全体の集計 { total, known, weak, newCount }
     *  文章固有語（"p:" で始まるキー）は数えない。 */
    summary: function (totalWords) {
      var known = 0, weak = 0;
      Object.keys(progress).forEach(function (k) {
        if (!/^\d+$/.test(k)) return;
        var s = progress[k].status;
        if (s === 'known') known++;
        else if (s === 'weak') weak++;
      });
      return { total: totalWords, known: known, weak: weak, newCount: totalWords - known - weak };
    },

    /** いま復習すべき語か。苦手の語と、復習の日が来た「覚えた」語が当たる。 */
    isDue: function (id) {
      var e = progress[String(id)];
      if (!e) return false;
      if (e.status === 'weak') return true;
      if (e.status !== 'known') return false;
      return dueOf(e) <= Date.now();
    },

    /** 330 語のうち「今日の復習」の数 { total, weak, review }
     *  review は復習の日が来た「覚えた」語。文章固有語は数えない。 */
    dueSummary: function () {
      var weak = 0, review = 0, now = Date.now();
      Object.keys(progress).forEach(function (k) {
        if (!/^\d+$/.test(k)) return;
        var e = progress[k];
        if (e.status === 'weak') weak++;
        else if (e.status === 'known' && dueOf(e) <= now) review++;
      });
      return { total: weak + review, weak: weak, review: review };
    },

    /** 次の復習日（ミリ秒）。覚えた語でなければ 0。単語詳細の表示用 */
    getDueAt: function (id) {
      return dueOf(progress[String(id)]);
    },

    /** 任意のキー集合（文章・作品のデッキなど）の集計。
     *  ids には数値 id と "p:..." 文字列キーを混ぜてよい。 */
    summaryOf: function (ids) {
      var known = 0, weak = 0;
      (ids || []).forEach(function (id) {
        var s = Store.getStatus(id);
        if (s === 'known') known++;
        else if (s === 'weak') weak++;
      });
      var total = (ids || []).length;
      return { total: total, known: known, weak: weak, newCount: total - known - weak };
    },

    /** 全消去 */
    resetProgress: function () {
      progress = {};
      writeRaw(K_PROGRESS, progress);
      document.dispatchEvent(new CustomEvent('kobun:progress', { detail: { id: null } }));
    },

    /* --- 最後に開いた場所（ホームの「続きから」） -------------------
     * kind は 'passage'（最後に読んだ文章）／'deck'（最後に学習したデッキ）。
     * 中身は呼ぶ側が決める素の値だけ（store は data/*.js を知らない）。
     *   passage: { id, title, workTitle }
     *   deck:    { query, label, count }   query は "?level=S" のような文字列
     * ------------------------------------------------------------- */
    getRecent: function (kind) {
      var r = readRaw(K_RECENT, {});
      return (r && r[kind]) || null;
    },

    setRecent: function (kind, data) {
      var r = readRaw(K_RECENT, {}) || {};
      r[kind] = Object.assign({ at: Date.now() }, data || {});
      writeRaw(K_RECENT, r);
    },

    clearRecent: function () { writeRaw(K_RECENT, {}); },

    /** 学習履歴をすべて消す（進捗・クイズ履歴・文法ドリル履歴・「続きから」）。
     *  画面の表示設定（prefs）は履歴ではないので残す。 */
    resetAll: function () {
      Store.resetProgress();
      writeRaw(K_QUIZLOG, []);
      writeRaw(K_GRAMMAR, []);
      Store.clearRecent();
    },

    /** バックアップ用（使い方ページの「書き出す」）。
     *  app は「このアプリのファイルか」を読み込み時に見分けるための印。 */
    exportJSON: function () {
      return JSON.stringify({
        app: 'kobun-tango', version: 1, exportedAt: Date.now(),
        progress: progress,
        quizlog: readRaw(K_QUIZLOG, []),
        grammar: readRaw(K_GRAMMAR, []),
        recent: readRaw(K_RECENT, {})
      }, null, 2);
    },

    /** exportJSON の文字列を読み込み、いまの履歴を **置き換える**。
     *  形のおかしいエントリは捨てる（壊れたファイルで履歴が読めなくならないように）。
     *  戻り値 { ok: true, count } か { ok: false, error }。失敗時は何も変えない。 */
    importJSON: function (text) {
      var data;
      try { data = JSON.parse(text); }
      catch (e) { return { ok: false, error: 'JSON として読めませんでした。' }; }
      if (!isProgressMap(data) || !isProgressMap(data.progress)) {
        return { ok: false, error: 'このアプリで書き出した学習履歴のファイルではないようです。' };
      }
      if (data.app && data.app !== 'kobun-tango') {
        return { ok: false, error: 'このアプリで書き出した学習履歴のファイルではないようです。' };
      }
      if (Number(data.version) > 1) {
        return { ok: false, error: '新しい版のアプリで書き出したファイルです。アプリを更新してから読み込んでください。' };
      }
      function num(v) { return (typeof v === 'number' && isFinite(v) && v >= 0) ? v : 0; }
      var next = {}, count = 0;
      Object.keys(data.progress).forEach(function (k) {
        if (!/^(\d+|p:.+)$/.test(k)) return;
        var src = data.progress[k];
        if (!isProgressMap(src)) return;
        if (Store.STATUSES.indexOf(src.status) < 0) return;
        var e = {
          status: src.status,
          seen: num(src.seen), correct: num(src.correct), wrong: num(src.wrong),
          updatedAt: num(src.updatedAt)
        };
        if (num(src.streak)) e.streak = num(src.streak);
        if (src.status === 'known' && INTERVALS.indexOf(src.interval) >= 0 && num(src.dueAt)) {
          e.interval = src.interval;
          e.dueAt = src.dueAt;
        }
        next[k] = e;
        count++;
      });
      progress = next;
      writeRaw(K_PROGRESS, progress);
      writeRaw(K_QUIZLOG, Array.isArray(data.quizlog) ? data.quizlog.slice(0, 50) : []);
      writeRaw(K_GRAMMAR, Array.isArray(data.grammar) ? data.grammar.slice(0, 50) : []);
      writeRaw(K_RECENT, isProgressMap(data.recent) ? data.recent : {});
      document.dispatchEvent(new CustomEvent('kobun:progress', { detail: { id: null } }));
      return { ok: true, count: count };
    },

    /* --- 画面設定 --------------------------------------------------- */
    getPref: function (key, fallback) {
      return prefs[key] === undefined ? fallback : prefs[key];
    },
    setPref: function (key, value) {
      prefs[key] = value;
      writeRaw(K_PREFS, prefs);
    },

    /* --- クイズ履歴 ------------------------------------------------- */
    pushQuizResult: function (result) {
      var log = readRaw(K_QUIZLOG, []);
      log.unshift(Object.assign({ at: Date.now() }, result));
      writeRaw(K_QUIZLOG, log.slice(0, 50));
    },
    getQuizLog: function () { return readRaw(K_QUIZLOG, []); },

    /* --- 文法ドリルの履歴 ------------------------------------------ *
     * クイズ履歴と同じ形（最新 50 件・先頭が最新）。
     * 文法の一覧（#/grammar）が「最近の正答率」をここから出す。
     * ------------------------------------------------------------- */
    pushGrammarResult: function (result) {
      var log = readRaw(K_GRAMMAR, []);
      log.unshift(Object.assign({ at: Date.now() }, result));
      writeRaw(K_GRAMMAR, log.slice(0, 50));
    },
    getGrammarLog: function () { return readRaw(K_GRAMMAR, []); }
  };

  window.KOBUN = window.KOBUN || {};
  window.KOBUN.store = Store;
})();
