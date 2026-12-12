/**
 * FSRS-4.5 Spaced Repetition Engine (Tuned for 2–4 Week Exam Sprint)
 * Ratings: 1 = 忘了 (Again), 2 = 模糊 (Hard), 3 = 记住 (Good), 4 = 秒杀 (Easy)
 */
(function (global) {
  'use strict';

  const DAY_MS = 24 * 60 * 60 * 1000;
  const MIN_MS = 60 * 1000;

  // FSRS-4.5 default weights
  const W = [
    0.4072, 1.1829, 3.1262, 15.4722,
    7.2102, 0.5316, 1.0651, 0.0234,
    1.616,  0.1544, 1.0824, 1.9813,
    0.0953, 0.2975, 2.2042, 0.2407,
    2.9466
  ];

  const REQUEST_RETENTION = 0.90;
  const MAX_INTERVAL_DAYS = 21; // Sprint mode cap: keep cards fresh before exam
  const FACTOR = 19 / 81;
  const DECAY = -0.5;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function initDifficulty(rating) {
    return clamp(W[4] - Math.exp(W[5] * (rating - 1)) + 1, 1, 10);
  }

  function initStability(rating) {
    return Math.max(0.1, W[rating - 1]);
  }

  function retrievability(card, now) {
    if (!card || !card.s || !card.last) return 0;
    const elapsedDays = Math.max(0, (now - card.last) / DAY_MS);
    return Math.pow(1 + FACTOR * (elapsedDays / Math.max(0.1, card.s)), DECAY);
  }

  function nextIntervalDays(s) {
    const ivl = (s / FACTOR) * (Math.pow(REQUEST_RETENTION, 1 / DECAY) - 1);
    return clamp(Math.round(ivl), 1, MAX_INTERVAL_DAYS);
  }

  function nextDifficulty(d, rating) {
    const d0 = initDifficulty(3);
    const nextD = d - W[6] * (rating - 3);
    return clamp(W[7] * d0 + (1 - W[7]) * nextD, 1, 10);
  }

  function nextRecallStability(d, s, r, rating) {
    const hardPenalty = rating === 2 ? W[15] : 1;
    const easyBonus = rating === 4 ? W[16] : 1;
    const gain = Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1) * hardPenalty * easyBonus;
    return Math.max(0.1, s * (1 + gain));
  }

  function nextForgetStability(d, s, r) {
    return Math.max(
      0.1,
      W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14])
    );
  }

  function createCard(now) {
    return {
      s: 0,
      d: 5.5,
      reps: 0,
      lapses: 0,
      streak: 0,
      state: 0, // 0=new, 1=learning, 2=review
      due: now || Date.now(),
      last: 0
    };
  }

  function initFromLegacyWrong(ansStat, now) {
    const t = (ansStat && ansStat.t) || 1;
    const c = (ansStat && ansStat.c) || 0;
    const errRate = Math.max(0.2, 1 - c / Math.max(1, t));
    return {
      s: 0.4,
      d: clamp(5.5 + errRate * 3.5, 5, 9.5),
      reps: t,
      lapses: Math.max(1, t - c),
      streak: 0,
      state: 1,
      due: now || Date.now(),
      last: (now || Date.now()) - DAY_MS
    };
  }

  function review(card, rating, now) {
    const ts = now || Date.now();
    const cur = card ? Object.assign({}, card) : createCard(ts);
    const r = cur.reps === 0 ? 0.5 : retrievability(cur, ts);

    let nextS, nextD, nextDue, nextState, nextStreak = cur.streak || 0, nextLapses = cur.lapses || 0;

    if (cur.reps === 0) {
      nextD = initDifficulty(rating);
      nextS = initStability(rating);
    } else {
      nextD = nextDifficulty(cur.d || 5.5, rating);
      if (rating === 1) {
        nextS = nextForgetStability(nextD, Math.max(0.2, cur.s || 0.4), r);
      } else {
        nextS = nextRecallStability(nextD, Math.max(0.2, cur.s || 0.4), r, rating);
      }
    }

    if (rating === 1) {
      nextState = 1;
      nextStreak = 0;
      nextLapses += 1;
      nextDue = ts + 10 * MIN_MS; // 10分钟后再见
    } else if (rating === 2) {
      nextState = 1;
      nextStreak = 0;
      const days = Math.max(0.5, Math.min(2, nextIntervalDays(nextS) * 0.5));
      nextDue = ts + Math.round(days * DAY_MS);
    } else if (rating === 3) {
      nextState = 2;
      nextStreak += 1;
      const days = Math.max(1, nextIntervalDays(nextS));
      nextDue = ts + days * DAY_MS;
    } else {
      nextState = 2;
      nextStreak += 2;
      const days = Math.max(3, nextIntervalDays(nextS));
      nextDue = ts + days * DAY_MS;
    }

    return {
      s: Number(nextS.toFixed(2)),
      d: Number(nextD.toFixed(2)),
      reps: (cur.reps || 0) + 1,
      lapses: nextLapses,
      streak: nextStreak,
      state: nextState,
      due: nextDue,
      last: ts
    };
  }

  function formatDelta(ms) {
    if (ms < 60 * MIN_MS) return `${Math.max(1, Math.round(ms / MIN_MS))}分钟`;
    if (ms < DAY_MS) return `${Math.round(ms / (60 * MIN_MS))}小时`;
    const days = Math.round(ms / DAY_MS);
    return `${days}天`;
  }

  function previewIntervals(card, now) {
    const ts = now || Date.now();
    const out = {};
    [1, 2, 3, 4].forEach(r => {
      const next = review(card, r, ts);
      out[r] = formatDelta(next.due - ts);
    });
    return out;
  }

  function isDue(card, now) {
    if (!card) return false;
    return (card.due || 0) <= (now || Date.now());
  }

  function isGraduated(card) {
    return !!(card && card.streak >= 2 && card.s >= 2.0);
  }

  global.FSRS = {
    createCard,
    initFromLegacyWrong,
    retrievability,
    review,
    previewIntervals,
    isDue,
    isGraduated,
    formatDelta,
    DAY_MS
  };
})(window);
