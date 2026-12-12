/**
 * CDA Level 1 冲刺提分系统 v2.0
 * - 官方 8 PART 考纲重构 + 无损迁移 v1 历史数据
 * - FSRS-4.5 遗忘曲线 + 5类错因标签
 * - UWorld 级全真模考（标旗 / 选项划掉排除 / 单题计时 / 考后提分处方）
 * - Obsidian 笔记速查库 + 一键导出 Obsidian Markdown 复盘报告
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'cda_sprint_v2';
  const LEGACY_KEY = 'cda_l1_store';
  const MISTAKE_TAGS = [
    { id: 'concept', label: '概念混淆' },
    { id: 'reading', label: '审题漏关键词' },
    { id: 'formula', label: '口径/公式记错' },
    { id: 'syntax',  label: 'SQL/工具语法' },
    { id: 'careless', label: '粗心/蒙错' }
  ];
  const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

  let PARTS = [];
  let PART_MAP = {};
  let QUESTIONS = [];
  let QBYID = {};
  let CHEAT = null;

  let store = defaultStore();
  let currentTab = 'home';
  let quizSess = null;
  let mockSess = null;
  let mockTimer = null;
  let qTimer = null;
  let syncTimer = null;

  // Wrong bank filter state
  let wrongFilter = { part: 'ALL', tag: 'ALL', status: 'due', sort: 'priority' };
  // Cheatsheet tab state
  let cheatTab = 'traps';
  let cheatSearch = '';
  let cheatPart = 'ALL';

  function defaultStore() {
    const defExam = new Date(Date.now() + 21 * 86400000);
    return {
      ans: {},
      wrong: [],
      days: {},
      seen: [],
      checkins: {},
      mocks: [],
      fsrs: {},
      mistakeTags: {}, // qid -> [tagId, ...]
      examDate: defExam.toISOString().slice(0, 10),
      dailyGoal: 40,
      updatedAt: 0
    };
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function setSyncUI(state, text) {
    const el = document.getElementById('sync-status');
    el.className = 'sync-pill ' + (state || '');
    el.textContent = text;
  }

  function saveStore() {
    store.updatedAt = Date.now();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch (e) {}
    updateNavBadges();
    queueSync();
  }

  function queueSync() {
    setSyncUI('', '● 同步中…');
    clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      try {
        const res = await fetch('/api/progress', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(store)
        });
        if (res.ok) setSyncUI('ok', '● 已云端同步');
        else setSyncUI('err', '● 同步异常');
      } catch (e) {
        setSyncUI('err', '● 离线本地');
      }
    }, 500);
  }

  function migrateStore(raw) {
    const base = defaultStore();
    if (!raw || typeof raw !== 'object') return base;
    const merged = Object.assign(base, raw);
    merged.ans = merged.ans || {};
    merged.wrong = Array.isArray(merged.wrong) ? merged.wrong.filter(id => !!QBYID[id]) : [];
    merged.days = merged.days || {};
    merged.seen = Array.isArray(merged.seen) ? merged.seen : [];
    merged.checkins = merged.checkins || {};
    merged.fsrs = merged.fsrs || {};
    merged.mistakeTags = merged.mistakeTags || {};
    // Clean abandoned 0% legacy mocks
    merged.mocks = (Array.isArray(merged.mocks) ? merged.mocks : []).filter(m => m && (m.ok > 0 || m.acc > 0 || m.valid));

    // Initialize FSRS cards for all legacy wrong questions that don't have one yet
    const now = Date.now();
    let initialized = 0;
    merged.wrong.forEach(qid => {
      if (!merged.fsrs[qid]) {
        merged.fsrs[qid] = FSRS.initFromLegacyWrong(merged.ans[qid], now);
        initialized++;
      }
    });
    if (initialized > 0) {
      merged._migratedFsrs = initialized;
    }
    return merged;
  }

  async function init() {
    try {
      const [qRes, cRes] = await Promise.all([
        fetch('assets/data-questions.json'),
        fetch('assets/data-cheatsheet.json')
      ]);
      const qData = await qRes.json();
      CHEAT = await cRes.json();

      PARTS = qData.parts;
      PARTS.forEach(p => { PART_MAP[p.id] = p; });
      QUESTIONS = qData.questions;
      QUESTIONS.forEach(q => { QBYID[q.id] = q; });

      // Load local + remote progress, pick newest
      let localData = null;
      try {
        localData = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY) || 'null');
      } catch (e) {}

      let remoteData = null;
      try {
        const pRes = await fetch('/api/progress');
        if (pRes.ok) {
          const j = await pRes.json();
          remoteData = j.data;
          setSyncUI('ok', '● 已云端同步');
        }
      } catch (e) {
        setSyncUI('err', '● 离线本地');
      }

      const lTs = (localData && localData.updatedAt) || 0;
      const rTs = (remoteData && remoteData.updatedAt) || 0;
      const chosen = rTs >= lTs ? (remoteData || localData) : (localData || remoteData);
      store = migrateStore(chosen);

      if (store._migratedFsrs) {
        const cnt = store._migratedFsrs;
        delete store._migratedFsrs;
        saveStore();
        toast(`已将 ${cnt} 道历史错题无损导入 FSRS 遗忘曲线队列`);
      } else {
        updateNavBadges();
      }

      document.getElementById('loading-screen').classList.add('hidden');
      go('home');
      bindKeyboard();
    } catch (err) {
      document.getElementById('loading-screen').innerHTML =
        `<div style="color:var(--bad);font-weight:700">加载失败：${esc(err.message)}</div>
         <button class="btn" style="margin-top:12px" onclick="location.reload()">重试</button>`;
    }
  }

  function updateNavBadges() {
    const dueCnt = getDueWrongIds().length;
    const el = document.getElementById('nav-wrong-count');
    if (el) el.textContent = store.wrong.length;
    el.title = `其中 ${dueCnt} 题已到 FSRS 复习时间`;
  }

  function go(tab) {
    if (mockSess && mockSess.running && tab !== 'mock') {
      if (!confirm('全真模考正在进行中，切换页面不会丢进度但计时继续。确定切换吗？')) return;
    }
    currentTab = tab;
    document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
    const target = document.getElementById('view-' + tab);
    if (target) target.classList.remove('hidden');

    document.querySelectorAll('.nav-btn, .mob-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });

    if (tab === 'home') renderHome();
    else if (tab === 'quiz') renderQuiz();
    else if (tab === 'mock') renderMock();
    else if (tab === 'wrong') renderWrong();
    else if (tab === 'cheat') renderCheat();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // ==================== Analytics & Readiness ====================
  function partQs(pid) {
    return QUESTIONS.filter(q => q.p === pid);
  }

  function partStats(pid) {
    const qs = partQs(pid);
    let answered = 0, tries = 0, correct = 0, wrongCnt = 0, dueCnt = 0, graduated = 0, newUnseen = 0;
    const now = Date.now();
    const wrongSet = new Set(store.wrong);
    qs.forEach(q => {
      const st = store.ans[q.id];
      if (st && st.t > 0) {
        answered++;
        tries += st.t;
        correct += st.c || 0;
      } else if (q.isNew) {
        newUnseen++;
      }
      if (wrongSet.has(q.id)) {
        wrongCnt++;
        const card = store.fsrs[q.id];
        if (!card || FSRS.isDue(card, now)) dueCnt++;
      } else if (store.fsrs[q.id] && FSRS.isGraduated(store.fsrs[q.id])) {
        graduated++;
      }
    });
    const rawAcc = tries ? (correct / tries) * 100 : 0;
    // Mastery score blends accuracy with wrong-bank penalty
    const mastery = answered === 0 ? 0 : Math.max(0, Math.min(100, rawAcc * 0.75 + ((answered - wrongCnt) / Math.max(1, answered)) * 25));
    const weight = PART_MAP[pid].weight;
    const gainPotential = Math.max(0, (85 - mastery) * weight / 100);
    return { pid, total: qs.length, answered, tries, correct, acc: Math.round(rawAcc), mastery: Math.round(mastery), wrongCnt, dueCnt, graduated, newUnseen, weight, gainPotential };
  }

  function computeReadiness() {
    const stats = PARTS.map(p => partStats(p.id));
    let weighted = 0;
    stats.forEach(s => { weighted += s.mastery * s.weight / 100; });
    const score = Math.round(weighted);
    let level = '薄弱冲刺期', color = '#ef4444';
    if (score >= 82) { level = '高分稳过区'; color = '#10b981'; }
    else if (score >= 70) { level = '达标冲高区'; color = '#3b82f6'; }
    else if (score >= 58) { level = '及格边缘线'; color = '#f59e0b'; }
    return { score, level, color, stats };
  }

  function getDueWrongIds() {
    const now = Date.now();
    return store.wrong.filter(id => {
      if (!QBYID[id]) return false;
      const c = store.fsrs[id];
      return !c || FSRS.isDue(c, now);
    });
  }

  function priorityScore(qid) {
    const q = QBYID[qid];
    if (!q) return 0;
    const wt = PART_MAP[q.p] ? PART_MAP[q.p].weight : 10;
    const st = store.ans[qid] || { t: 1, c: 0 };
    const errs = Math.max(1, (st.t || 1) - (st.c || 0));
    const card = store.fsrs[qid];
    const overdueBonus = card && FSRS.isDue(card, Date.now()) ? 1.5 : 0.6;
    return wt * (1 + errs * 0.45) * overdueBonus;
  }

  function getStreakDays() {
    let streak = 0;
    const d = new Date();
    for (let i = 0; i < 365; i++) {
      const k = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      if ((store.days[k] || 0) > 0 || store.checkins[k]) streak++;
      else if (i > 0) break;
      d.setDate(d.getDate() - 1);
    }
    return streak;
  }

  // ==================== VIEW 1: 冲刺驾驶舱 ====================
  function renderHome() {
    const el = document.getElementById('view-home');
    const rd = computeReadiness();
    const dueIds = getDueWrongIds();
    const todayN = store.days[todayStr()] || 0;
    const goal = store.dailyGoal || 40;
    const newGapUnseen = QUESTIONS.filter(q => q.isNew && !(store.ans[q.id] && store.ans[q.id].t > 0));
    const topWeak = rd.stats.slice().sort((a, b) => b.gainPotential - a.gainPotential)[0];

    const daysLeft = store.examDate
      ? Math.max(0, Math.ceil((new Date(store.examDate + 'T00:00:00') - new Date()) / 86400000))
      : 21;

    const C = 2 * Math.PI * 66;
    const dashOff = (C * (1 - rd.score / 100)).toFixed(1);

    // Mistake tag stats
    const tagCounts = {};
    MISTAKE_TAGS.forEach(t => { tagCounts[t.id] = 0; });
    Object.values(store.mistakeTags || {}).forEach(arr => {
      (arr || []).forEach(tid => { if (tagCounts[tid] != null) tagCounts[tid]++; });
    });
    const maxTag = Math.max(1, ...Object.values(tagCounts));
    const totalTagged = Object.values(tagCounts).reduce((a, b) => a + b, 0);

    const partCardsHtml = rd.stats.map(s => {
      const p = PART_MAP[s.pid];
      const barCol = s.mastery >= 78 ? 'var(--ok)' : s.mastery >= 60 ? 'var(--warn)' : 'var(--bad)';
      return `
        <div class="part-card" style="--pc:${p.color}" onclick="App.startPartQuiz('${p.id}')">
          <div class="part-head">
            <div class="part-name">${p.code} · ${p.short}</div>
            <span class="part-wt">考纲 ${p.weight}%</span>
          </div>
          <div class="bar"><i style="width:${s.mastery}%;background:${barCol}"></i></div>
          <div class="row between small">
            <span>掌握 <b>${s.mastery}%</b> <span class="mut">(${s.answered}/${s.total}题)</span></span>
            <span class="gain-badge ${s.gainPotential < 1.5 ? 'good' : ''}">
              ${s.gainPotential >= 1.5 ? `提分潜力 +${s.gainPotential.toFixed(1)}分` : '已稳固'}
            </span>
          </div>
          <div class="mut small" style="margin-top:4px">错题 ${s.wrongCnt} · 待复习 ${s.dueCnt} · 原始正确率 ${s.acc}%</div>
        </div>`;
    }).join('');

    const checkedToday = !!store.checkins[todayStr()];

    el.innerHTML = `
      <div class="card hero-banner">
        <div class="hero-grid">
          <div class="gauge-wrap">
            <svg viewBox="0 0 150 150">
              <circle cx="75" cy="75" r="66" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="11"/>
              <circle cx="75" cy="75" r="66" fill="none" stroke="${rd.color}" stroke-width="11"
                stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${dashOff}"/>
            </svg>
            <div class="gauge-center">
              <div class="gauge-score">${rd.score}</div>
              <div class="gauge-label">考场就绪度 / 100</div>
              <span class="tag" style="margin-top:6px;background:rgba(255,255,255,.16);color:#fff">${rd.level}</span>
            </div>
          </div>
          <div>
            <div class="row between">
              <div>
                <div style="font-size:20px;font-weight:900">距离目标考试还有 <span style="color:#fde047">${daysLeft}</span> 天</div>
                <div style="font-size:13px;opacity:.85;margin-top:3px">
                  按官方 8 PART 权重加权测算 · 今日已完成 <b>${todayN} / ${goal}</b> 题 · 连续备考 <b>${getStreakDays()}</b> 天
                </div>
              </div>
              <div class="row">
                <input type="date" value="${esc(store.examDate)}" onchange="App.setExamDate(this.value)" title="设置目标考试日期" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.25)">
                <button class="btn hero-cta sm" onclick="App.doCheckin()">${checkedToday ? '✅ 今日已打卡' : '📌 今日打卡'}</button>
              </div>
            </div>
            <div class="kpi-strip">
              <div class="kpi-box"><div class="v">${dueIds.length}</div><div class="l">FSRS 今日到期错题</div></div>
              <div class="kpi-box"><div class="v">${Object.keys(store.ans).length} / ${QUESTIONS.length}</div><div class="l">题库覆盖进度</div></div>
              <div class="kpi-box"><div class="v">${newGapUnseen.length}</div><div class="l">新增考纲缺口未刷</div></div>
              <div class="kpi-box"><div class="v">${store.mocks.length ? store.mocks[store.mocks.length - 1].acc + '分' : '待模考'}</div><div class="l">最近有效模考</div></div>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>🚀 今日智能冲刺队列（点选即练）</span>
          <span class="mut small">按「考纲权重 × 错次 × 遗忘紧急度」自动排序</span>
        </div>
        <div class="grid-4">
          <div class="part-card" style="--pc:#ef4444" onclick="App.startPresetQuiz('fsrs_due')">
            <div class="part-name">🔥 FSRS 到期错题</div>
            <div class="mut small" style="margin:6px 0">共 ${dueIds.length} 题到期，每次攻坚 25 题，需连续巩固才出狱</div>
            <button class="btn bad sm">立即复习 (25题)</button>
          </div>
          <div class="part-card" style="--pc:#2563eb" onclick="App.startPartQuiz('${topWeak.pid}')">
            <div class="part-name">🎯 头号提分靶点：${PART_MAP[topWeak.pid].short}</div>
            <div class="mut small" style="margin:6px 0">权重 ${topWeak.weight}% · 当前掌握 ${topWeak.mastery}% · 提至 85% 可多拿 +${topWeak.gainPotential.toFixed(1)} 分</div>
            <button class="btn sm">定向补弱 (20题)</button>
          </div>
          <div class="part-card" style="--pc:#7c3aed" onclick="App.startPresetQuiz('gap_new')">
            <div class="part-name">✨ 笔记缺口高频新题</div>
            <div class="mut small" style="margin:6px 0">职业操守/法规/方法论/Power BI/易错38条，剩 ${newGapUnseen.length} 题未刷</div>
            <button class="btn sm" style="background:var(--purple);border-color:var(--purple)">刷高频新题 (20题)</button>
          </div>
          <div class="part-card" style="--pc:#10b981" onclick="App.go('mock')">
            <div class="part-name">📝 官方权重全真模考</div>
            <div class="mut small" style="margin:6px 0">严格按 8 PART 权重组卷，含标旗、排除法与考后提分处方</div>
            <button class="btn ok sm">进入考场</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>📊 官方 8 PART 考纲权重 × 掌握度矩阵</span>
          <span class="mut small">点击任意模块立即进入该 PART 专项刷题</span>
        </div>
        <div class="grid-4">${partCardsHtml}</div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-title">
            <span>🩺 错因诊断分布</span>
            <span class="mut small">已标记 ${totalTagged} 次</span>
          </div>
          ${totalTagged === 0
            ? `<div class="mut">刷题答错后点击错因标签（概念混淆 / 审题漏关键词 / 口径公式 / SQL语法 / 粗心），这里会自动汇总你的主要丢分模式。</div>`
            : MISTAKE_TAGS.map(t => {
                const c = tagCounts[t.id];
                const pct = Math.round((c / maxTag) * 100);
                return `<div style="margin-bottom:8px;cursor:pointer" onclick="App.startMistakeTagQuiz('${t.id}')">
                  <div class="row between small"><span><b>${t.label}</b></span><span class="mut">${c} 次</span></div>
                  <div class="bar"><i style="width:${pct}%;background:var(--bad)"></i></div>
                </div>`;
              }).join('')}
        </div>
        <div class="card">
          <div class="card-title">
            <span>📈 有效模考趋势与操作</span>
            <button class="btn ghost sm" onclick="App.exportObsidianMd()">📥 导出 Obsidian 复盘报告</button>
          </div>
          ${store.mocks.length === 0
            ? `<div class="mut">暂无有效模考记录（历史 0 分放弃记录已自动过滤）。建议每周完成 1–2 次 100 题全真模考检验提分效果。</div>`
            : `<table class="tbl"><thead><tr><th>日期</th><th>得分</th><th>用时</th><th>结论</th></tr></thead><tbody>
                ${store.mocks.slice(-6).reverse().map(m => `<tr>
                  <td>${esc(m.d)}</td>
                  <td><b style="color:${m.acc >= 70 ? 'var(--ok)' : 'var(--bad)'}">${m.acc}分</b> (${m.ok}/${m.n})</td>
                  <td>${m.usedMin ? m.usedMin + '分钟' : '—'}</td>
                  <td>${m.acc >= 80 ? '🎉 稳过' : m.acc >= 70 ? '✅ 达标' : '🔥 需冲刺'}</td>
                </tr>`).join('')}
              </tbody></table>`}
        </div>
      </div>
    `;
  }

  function setExamDate(v) {
    if (!v) return;
    store.examDate = v;
    saveStore();
    renderHome();
  }

  async function doCheckin() {
    const d = todayStr();
    const rec = { date: d, answered: store.days[d] || 0, note: '', ts: Date.now() };
    store.checkins[d] = rec;
    saveStore();
    try {
      await fetch('/api/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rec)
      });
    } catch (e) {}
    toast('✅ 今日打卡成功！');
    renderHome();
  }

  // ==================== VIEW 2: FSRS 智能刷题 ====================
  function renderQuiz() {
    const el = document.getElementById('view-quiz');
    if (quizSess && quizSess.running) {
      renderQuizActive(el);
      return;
    }
    const dueCnt = getDueWrongIds().length;
    const gapCnt = QUESTIONS.filter(q => q.isNew).length;
    const partOpts = PARTS.map(p => `<option value="${p.id}">${p.code} ${p.name}（权重${p.weight}% · ${partQs(p.id).length}题）</option>`).join('');
    const tagOpts = MISTAKE_TAGS.map(t => `<option value="${t.id}">${t.label}</option>`).join('');

    el.innerHTML = `
      <div class="card">
        <div class="card-title"><span>⚡ FSRS 智能刷题组卷</span><span class="mut small">支持右键/✂划掉排除选项 · 键盘 A-D 作答</span></div>
        <div class="grid-2" style="margin-bottom:14px">
          <div>
            <div class="mut small" style="margin-bottom:4px">练习模式</div>
            <select id="qz-mode" style="width:100%" onchange="App.onQuizModeChange(this.value)">
              <option value="fsrs_due">🔥 FSRS 今日到期错题复习（当前 ${dueCnt} 题到期）</option>
              <option value="part">🎯 按官方 8 PART 专项补弱</option>
              <option value="gap_new">✨ 新增 90 道考纲缺口 & 易错专项题（共 ${gapCnt} 题）</option>
              <option value="wrong_all">❌ 错题本按提分权重攻坚（共 ${store.wrong.length} 题）</option>
              <option value="mtag">🩺 按错因标签专项突破</option>
              <option value="random">🎲 全题库智能抽题（未刷优先）</option>
            </select>
          </div>
          <div>
            <div class="mut small" style="margin-bottom:4px">本组题量</div>
            <select id="qz-count" style="width:100%">
              <option value="15">15 题（快速微练）</option>
              <option value="25" selected>25 题（推荐冲刺组）</option>
              <option value="40">40 题（深度攻坚）</option>
              <option value="999">全部</option>
            </select>
          </div>
        </div>
        <div id="qz-part-wrap" class="hidden" style="margin-bottom:14px">
          <div class="mut small" style="margin-bottom:4px">选择官方考纲 PART</div>
          <select id="qz-part" style="width:100%">${partOpts}</select>
        </div>
        <div id="qz-tag-wrap" class="hidden" style="margin-bottom:14px">
          <div class="mut small" style="margin-bottom:4px">选择错因标签</div>
          <select id="qz-tag" style="width:100%">${tagOpts}</select>
        </div>
        <div class="row">
          <button class="btn" onclick="App.startCustomQuiz()">开始刷题</button>
          <button class="btn ghost" onclick="App.go('cheat')">先看考前速查口诀</button>
        </div>
      </div>
    `;
  }

  function onQuizModeChange(mode) {
    const pw = document.getElementById('qz-part-wrap');
    const tw = document.getElementById('qz-tag-wrap');
    if (pw) pw.classList.toggle('hidden', mode !== 'part');
    if (tw) tw.classList.toggle('hidden', mode !== 'mtag');
  }

  function startPresetQuiz(mode, param, count) {
    let ids = [];
    const seenSet = new Set(store.seen || []);
    const n = count || 25;

    if (mode === 'fsrs_due') {
      ids = getDueWrongIds().sort((a, b) => priorityScore(b) - priorityScore(a));
      if (!ids.length) {
        toast('太棒了！今日到期 FSRS 错题已清零，已切换为错题本优先攻坚');
        ids = store.wrong.slice().sort((a, b) => priorityScore(b) - priorityScore(a));
      }
    } else if (mode === 'wrong_all') {
      ids = store.wrong.slice().sort((a, b) => priorityScore(b) - priorityScore(a));
    } else if (mode === 'gap_new') {
      const gap = QUESTIONS.filter(q => q.isNew);
      const unseen = gap.filter(q => !(store.ans[q.id] && store.ans[q.id].t > 0));
      const rest = gap.filter(q => store.ans[q.id] && store.ans[q.id].t > 0);
      ids = shuffle(unseen).concat(shuffle(rest)).map(q => q.id);
    } else if (mode === 'part') {
      const pqs = partQs(param || 'P6');
      // Wrong in this part first, then unseen, then rest
      const wSet = new Set(store.wrong);
      const w = pqs.filter(q => wSet.has(q.id)).sort((a, b) => priorityScore(b.id) - priorityScore(a.id));
      const u = shuffle(pqs.filter(q => !wSet.has(q.id) && !seenSet.has(q.id)));
      const r = shuffle(pqs.filter(q => !wSet.has(q.id) && seenSet.has(q.id)));
      ids = w.concat(u, r).map(q => q.id);
    } else if (mode === 'mtag') {
      ids = Object.keys(store.mistakeTags || {}).filter(qid => QBYID[qid] && (store.mistakeTags[qid] || []).includes(param));
      ids.sort((a, b) => priorityScore(b) - priorityScore(a));
    } else if (mode === 'custom_ids') {
      ids = (param || []).filter(id => !!QBYID[id]);
    } else {
      const u = shuffle(QUESTIONS.filter(q => !seenSet.has(q.id)));
      const r = shuffle(QUESTIONS.filter(q => seenSet.has(q.id)));
      ids = u.concat(r).map(q => q.id);
    }

    ids = ids.slice(0, n);
    if (!ids.length) {
      toast('当前筛选条件下没有题目');
      return;
    }

    quizSess = {
      running: true,
      mode,
      ids,
      i: 0,
      sel: new Set(),
      struck: new Set(),
      judged: false,
      rated: false,
      ok: 0,
      qStartAt: Date.now()
    };
    go('quiz');
  }

  function startCustomQuiz() {
    const mode = document.getElementById('qz-mode').value;
    const count = parseInt(document.getElementById('qz-count').value, 10) || 25;
    const param = mode === 'part' ? document.getElementById('qz-part').value
                : mode === 'mtag' ? document.getElementById('qz-tag').value : null;
    startPresetQuiz(mode, param, count);
  }

  function startPartQuiz(pid) { startPresetQuiz('part', pid, 20); }
  function startMistakeTagQuiz(tid) { startPresetQuiz('mtag', tid, 25); }

  function renderQuizActive(el) {
    const q = QBYID[quizSess.ids[quizSess.i]];
    const part = PART_MAP[q.p];
    const isMulti = q.t === 'multi';
    const card = store.fsrs[q.id];
    const intervals = FSRS.previewIntervals(card, Date.now());
    const qTags = store.mistakeTags[q.id] || [];
    const ansSet = new Set(q.a);
    const isRight = quizSess.judged && q.a.length === quizSess.sel.size && q.a.every(x => quizSess.sel.has(x));

    const optsHtml = q.o.map((opt, idx) => {
      let cls = 'opt-item';
      if (quizSess.struck.has(idx)) cls += ' struck';
      if (!quizSess.judged) {
        if (quizSess.sel.has(idx)) cls += ' sel';
      } else {
        if (ansSet.has(idx)) cls += ' correct';
        else if (quizSess.sel.has(idx)) cls += ' wrong';
      }
      return `
        <div class="${cls}" onclick="App.toggleQuizOpt(${idx})" oncontextmenu="event.preventDefault();App.toggleQuizStrike(${idx})">
          <div class="opt-key">${LETTERS[idx]}</div>
          <div class="opt-txt">${esc(opt)}</div>
          ${!quizSess.judged ? `<button class="opt-strike-btn" title="划掉排除此项（也可右键）" onclick="event.stopPropagation();App.toggleQuizStrike(${idx})">✂</button>` : ''}
        </div>`;
    }).join('');

    let afterHtml = '';
    if (quizSess.judged) {
      afterHtml = `
        <div class="exp-box ${isRight ? 'is-ok' : 'is-bad'}">
          <div class="row between">
            <b style="color:${isRight ? 'var(--ok)' : 'var(--bad)'}">
              ${isRight ? '✅ 回答正确！' : '❌ 回答错误'} · 正确答案：${q.a.map(i => LETTERS[i]).join('')}
            </b>
            <span class="mut small">用时 ${quizSess.lastSec || 0} 秒</span>
          </div>
          <div style="margin-top:8px;font-size:14px">${esc(q.e)}</div>
          ${q.tip ? `<div class="tip-box">${esc(q.tip)}</div>` : ''}
          <div style="margin-top:12px">
            <div class="small mut">🩺 标记错因（可选，便于精准诊断丢分模式）：</div>
            <div class="mtag-row">
              ${MISTAKE_TAGS.map(t => `
                <button class="mtag ${qTags.includes(t.id) ? 'active' : ''}" onclick="App.toggleMistakeTag('${q.id}','${t.id}')">${t.label}</button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="fsrs-bar">
          <div class="row between">
            <b style="font-size:13px">🧠 FSRS 遗忘曲线自评（选择后自动进入下一题）</b>
            <span class="mut small">${card ? `已复习 ${card.reps} 次 · 连续记住 ${card.streak} 次` : '首次进入 FSRS 排期'}</span>
          </div>
          <div class="fsrs-btns">
            <button class="fsrs-btn r1" onclick="App.rateFSRS(1)"><span class="lbl">1 · 忘了</span><span class="ivl">${intervals[1]}后再见</span></button>
            <button class="fsrs-btn r2" onclick="App.rateFSRS(2)"><span class="lbl">2 · 模糊</span><span class="ivl">${intervals[2]}后再见</span></button>
            <button class="fsrs-btn r3" onclick="App.rateFSRS(3)"><span class="lbl">3 · 记住</span><span class="ivl">${intervals[3]}后再见</span></button>
            <button class="fsrs-btn r4" onclick="App.rateFSRS(4)"><span class="lbl">4 · 秒杀</span><span class="ivl">${intervals[4]}后（直接出狱）</span></button>
          </div>
        </div>`;
    }

    el.innerHTML = `
      <div class="card">
        <div class="q-header">
          <div class="row">
            <span class="tag" style="background:${part.color};color:#fff">${part.code} · ${part.short}</span>
            <span class="tag ${isMulti ? 'multi' : ''}">${isMulti ? '多选题' : '单选题'}</span>
            ${q.isNew ? `<span class="tag new">笔记考纲新题</span>` : ''}
            ${q.src ? `<span class="tag">${esc(q.src)}</span>` : ''}
          </div>
          <div class="row">
            <span class="mut small">第 <b>${quizSess.i + 1}</b> / ${quizSess.ids.length} 题</span>
            <button class="btn ghost sm" onclick="App.exitQuiz()">退出本组</button>
          </div>
        </div>

        <div class="q-stem">${esc(q.q)}</div>
        ${q.img ? `<img class="q-img" src="${esc(q.img)}" alt="题目配图">` : ''}
        <div class="opt-list">${optsHtml}</div>

        ${!quizSess.judged ? `
          <div class="row between" style="margin-top:16px">
            <span class="mut small">提示：右键或点击 ✂ 可划掉排除项</span>
            <button class="btn" onclick="App.submitQuizQ()">提交答案 (Enter)</button>
          </div>` : afterHtml}
      </div>
    `;
  }

  function toggleQuizOpt(idx) {
    if (!quizSess || quizSess.judged) return;
    const q = QBYID[quizSess.ids[quizSess.i]];
    if (q.t === 'multi') {
      if (quizSess.sel.has(idx)) quizSess.sel.delete(idx);
      else quizSess.sel.add(idx);
    } else {
      quizSess.sel = new Set([idx]);
    }
    renderQuiz();
  }

  function toggleQuizStrike(idx) {
    if (!quizSess || quizSess.judged) return;
    if (quizSess.struck.has(idx)) quizSess.struck.delete(idx);
    else {
      quizSess.struck.add(idx);
      quizSess.sel.delete(idx);
    }
    renderQuiz();
  }

  function submitQuizQ() {
    if (!quizSess || quizSess.judged) return;
    if (!quizSess.sel.size) { toast('请先选择答案'); return; }
    const q = QBYID[quizSess.ids[quizSess.i]];
    const ok = q.a.length === quizSess.sel.size && q.a.every(i => quizSess.sel.has(i));
    quizSess.judged = true;
    quizSess.lastSec = Math.max(1, Math.round((Date.now() - quizSess.qStartAt) / 1000));
    if (ok) quizSess.ok++;

    const st = store.ans[q.id] || (store.ans[q.id] = { t: 0, c: 0 });
    st.t++;
    if (ok) st.c++;
    if (!ok && !store.wrong.includes(q.id)) store.wrong.push(q.id);
    if (!store.seen.includes(q.id)) store.seen.push(q.id);
    store.days[todayStr()] = (store.days[todayStr()] || 0) + 1;

    saveStore();
    renderQuiz();
  }

  function toggleMistakeTag(qid, tid) {
    const arr = store.mistakeTags[qid] || (store.mistakeTags[qid] = []);
    const idx = arr.indexOf(tid);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(tid);
    saveStore();
    renderQuiz();
  }

  function rateFSRS(rating) {
    if (!quizSess || !quizSess.judged) return;
    const q = QBYID[quizSess.ids[quizSess.i]];
    const nextCard = FSRS.review(store.fsrs[q.id], rating, Date.now());
    store.fsrs[q.id] = nextCard;

    if (rating === 1 || rating === 2) {
      if (!store.wrong.includes(q.id)) store.wrong.push(q.id);
    } else if (rating === 4 || FSRS.isGraduated(nextCard)) {
      const wasInWrong = store.wrong.includes(q.id);
      store.wrong = store.wrong.filter(id => id !== q.id);
      if (wasInWrong) toast('🎉 连续巩固达标，本题已移出错题本！');
    }

    saveStore();
    quizSess.i++;
    quizSess.sel = new Set();
    quizSess.struck = new Set();
    quizSess.judged = false;
    quizSess.qStartAt = Date.now();
    if (quizSess.i >= quizSess.ids.length) finishQuiz();
    else renderQuiz();
  }

  function finishQuiz() {
    const n = quizSess.ids.length;
    const acc = Math.round((quizSess.ok / Math.max(1, n)) * 100);
    quizSess.running = false;
    const el = document.getElementById('view-quiz');
    el.innerHTML = `
      <div class="card center-box">
        <div style="font-size:44px">${acc >= 80 ? '🎉' : acc >= 65 ? '💪' : '🔥'}</div>
        <h2 style="margin:8px 0">本组冲刺完成 · 正确率 ${acc}%</h2>
        <div class="mut">答对 ${quizSess.ok} / ${n} 题 · 已按 FSRS 遗忘曲线更新复习排期</div>
        <div class="row" style="justify-content:center;margin-top:18px">
          <button class="btn" onclick="App.startPresetQuiz('fsrs_due')">继续 FSRS 复习</button>
          <button class="btn ghost" onclick="App.go('home')">返回冲刺驾驶舱</button>
        </div>
      </div>`;
  }

  function exitQuiz() {
    if (quizSess && quizSess.running && !confirm('确定结束当前刷题组？已作答的题目已自动保存。')) return;
    quizSess = null;
    renderQuiz();
  }

  // ==================== VIEW 3: 全真模考（UWorld 级） ====================
  function renderMock() {
    const el = document.getElementById('view-mock');
    if (mockSess && mockSess.running) {
      renderMockActive(el);
      return;
    }
    if (mockSess && mockSess.report) {
      renderMockReport(el, mockSess.report);
      return;
    }

    el.innerHTML = `
      <div class="card">
        <div class="card-title"><span>📝 CDA Level 1 全真模拟考场</span><span class="tag">严格遵循官方 8 PART 考纲权重</span></div>
        <div class="grid-2" style="margin-bottom:16px">
          <div class="part-card" style="--pc:#2563eb" onclick="App.startMock(100, 120)">
            <div class="part-head"><div class="part-name">🎯 标准全真模考（推荐）</div><span class="part-wt">100题 · 120分钟</span></div>
            <div class="mut small" style="margin:8px 0">严格按官方权重组卷：P1(6) + P2(12) + P3(17) + P4(10) + P5(10) + P6(25) + P7(15) + P8(5)。</div>
            <button class="btn sm">进入 100 题全真考场</button>
          </div>
          <div class="part-card" style="--pc:#10b981" onclick="App.startMock(50, 60)">
            <div class="part-head"><div class="part-name">⚡ 工作日半程模考</div><span class="part-wt">50题 · 60分钟</span></div>
            <div class="mut small" style="margin:8px 0">按官方 8 PART 权重等比缩放 50 题，适合碎片化 1 小时高强度模拟与提分诊断。</div>
            <button class="btn ok sm">开始 50 题半程模考</button>
          </div>
        </div>
        <div class="mut small">
          考场特性：① <b>标旗待查 (⚑)</b> 与答题卡筛选；② <b>右键/✂ 选项排除法</b>；③ <b>单题耗时记录</b>；④ <b>放弃模考不污染成绩趋势</b>；⑤ 交卷立即生成 <b>8 PART 提分处方</b> 并可将错题一键导入 FSRS 紧急复习。
        </div>
      </div>

      ${store.mocks.length ? `
        <div class="card">
          <div class="card-title"><span>📜 历史有效模考记录</span></div>
          <table class="tbl">
            <thead><tr><th>日期</th><th>题量</th><th>得分</th><th>用时</th><th>状态</th></tr></thead>
            <tbody>
              ${store.mocks.slice().reverse().map(m => `<tr>
                <td>${esc(m.d)}</td><td>${m.n} 题</td>
                <td><b style="color:${m.acc >= 70 ? 'var(--ok)' : 'var(--bad)'}">${m.acc}分</b> (${m.ok}/${m.n})</td>
                <td>${m.usedMin ? m.usedMin + ' 分钟' : '—'}</td>
                <td>${m.acc >= 80 ? '🎉 稳过线' : m.acc >= 70 ? '✅ 达标' : '🔥 需强化'}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>` : ''}
    `;
  }

  function startMock(totalN, totalMin) {
    const ratio = totalN / 100;
    const seenSet = new Set(store.seen || []);
    let pool = [];
    PARTS.forEach(p => {
      const need = Math.max(1, Math.round(p.weight * ratio));
      const pqs = partQs(p.id);
      const unseen = shuffle(pqs.filter(q => !seenSet.has(q.id)));
      const seen = shuffle(pqs.filter(q => seenSet.has(q.id)));
      pool = pool.concat(unseen.concat(seen).slice(0, need).map(q => q.id));
    });
    // Trim or pad to exact totalN
    if (pool.length > totalN) pool = pool.slice(0, totalN);
    while (pool.length < totalN) {
      const extra = QUESTIONS.find(q => !pool.includes(q.id));
      if (!extra) break;
      pool.push(extra.id);
    }
    pool = shuffle(pool);

    mockSess = {
      running: true,
      totalN,
      totalMin,
      ids: pool,
      i: 0,
      answers: pool.map(() => new Set()),
      struck: pool.map(() => new Set()),
      flagged: new Set(),
      times: pool.map(() => 0),
      sheetFilter: 'all',
      startedAt: Date.now(),
      qEnteredAt: Date.now(),
      deadline: Date.now() + totalMin * 60000
    };
    startMockClock();
    renderMock();
  }

  function startMockClock() {
    clearInterval(mockTimer);
    mockTimer = setInterval(() => {
      if (!mockSess || !mockSess.running) { clearInterval(mockTimer); return; }
      const rem = Math.max(0, mockSess.deadline - Date.now());
      const el = document.getElementById('mock-clock');
      if (el) {
        const m = Math.floor(rem / 60000);
        const s = Math.floor((rem % 60000) / 1000);
        el.textContent = `⏱ ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        el.style.color = rem < 10 * 60000 ? 'var(--bad)' : '';
      }
      if (rem <= 0) submitMock(true);
    }, 1000);
  }

  function flushMockQTime() {
    if (!mockSess || !mockSess.running) return;
    const sec = Math.max(0, Math.round((Date.now() - mockSess.qEnteredAt) / 1000));
    mockSess.times[mockSess.i] = (mockSess.times[mockSess.i] || 0) + sec;
    mockSess.qEnteredAt = Date.now();
  }

  function renderMockActive(el) {
    const idx = mockSess.i;
    const q = QBYID[mockSess.ids[idx]];
    const part = PART_MAP[q.p];
    const sel = mockSess.answers[idx];
    const struck = mockSess.struck[idx];
    const isFlagged = mockSess.flagged.has(idx);
    const doneCount = mockSess.answers.filter(s => s.size > 0).length;

    const rem = Math.max(0, mockSess.deadline - Date.now());
    const mm = String(Math.floor(rem / 60000)).padStart(2, '0');
    const ss = String(Math.floor((rem % 60000) / 1000)).padStart(2, '0');

    const optsHtml = q.o.map((opt, oi) => `
      <div class="opt-item ${sel.has(oi) ? 'sel' : ''} ${struck.has(oi) ? 'struck' : ''}"
           onclick="App.toggleMockOpt(${oi})"
           oncontextmenu="event.preventDefault();App.toggleMockStrike(${oi})">
        <div class="opt-key">${LETTERS[oi]}</div>
        <div class="opt-txt">${esc(opt)}</div>
        <button class="opt-strike-btn" title="划掉排除此项" onclick="event.stopPropagation();App.toggleMockStrike(${oi})">✂</button>
      </div>`).join('');

    const dotsHtml = mockSess.ids.map((_, di) => {
      const done = mockSess.answers[di].size > 0;
      const fl = mockSess.flagged.has(di);
      if (mockSess.sheetFilter === 'todo' && done) return '';
      if (mockSess.sheetFilter === 'flag' && !fl) return '';
      return `<button class="sheet-dot ${done ? 'done' : ''} ${di === idx ? 'cur' : ''} ${fl ? 'flagged' : ''}" onclick="App.mockJump(${di})">${di + 1}</button>`;
    }).join('');

    el.innerHTML = `
      <div class="card">
        <div class="q-header">
          <div class="row">
            <span class="tag" style="background:${part.color};color:#fff">${part.code} · ${part.short}</span>
            <span class="tag ${q.t === 'multi' ? 'multi' : ''}">${q.t === 'multi' ? '多选题' : '单选题'}</span>
            <span class="mut small">已答 <b>${doneCount}</b>/${mockSess.totalN} · 标旗 <b>${mockSess.flagged.size}</b></span>
          </div>
          <div class="row">
            <b id="mock-clock" style="font-size:15px">⏱ ${mm}:${ss}</b>
            <button class="btn ghost sm" onclick="App.toggleMockFlag()">${isFlagged ? '⚑ 已标旗' : '⚐ 标旗待查'}</button>
            <button class="btn ok sm" onclick="App.submitMock(false)">交卷评分</button>
            <button class="btn ghost sm" style="color:var(--bad)" onclick="App.abandonMock()">放弃(不记分)</button>
          </div>
        </div>

        <div class="q-stem"><b>${idx + 1}.</b> ${esc(q.q)}</div>
        ${q.img ? `<img class="q-img" src="${esc(q.img)}" alt="题目配图">` : ''}
        <div class="opt-list">${optsHtml}</div>

        <div class="row between" style="margin-top:16px">
          <button class="btn ghost" ${idx === 0 ? 'disabled' : ''} onclick="App.mockJump(${idx - 1})">← 上一题</button>
          <span class="mut small">快捷键：A-D 选答案 · F 标旗 · ←/→ 切题</span>
          <button class="btn" onclick="${idx === mockSess.totalN - 1 ? 'App.submitMock(false)' : `App.mockJump(${idx + 1})`}">
            ${idx === mockSess.totalN - 1 ? '交卷评分' : '下一题 →'}
          </button>
        </div>
      </div>

      <div class="card">
        <div class="row between">
          <b style="font-size:14px">答题卡</b>
          <div class="row">
            <button class="btn sm ${mockSess.sheetFilter === 'all' ? '' : 'ghost'}" onclick="App.setMockSheetFilter('all')">全部 (${mockSess.totalN})</button>
            <button class="btn sm ${mockSess.sheetFilter === 'todo' ? '' : 'ghost'}" onclick="App.setMockSheetFilter('todo')">未答 (${mockSess.totalN - doneCount})</button>
            <button class="btn sm ${mockSess.sheetFilter === 'flag' ? '' : 'ghost'}" onclick="App.setMockSheetFilter('flag')">标旗 (${mockSess.flagged.size})</button>
          </div>
        </div>
        <div class="sheet-grid">${dotsHtml || '<div class="mut small">当前筛选下无题目</div>'}</div>
      </div>
    `;
  }

  function toggleMockOpt(oi) {
    if (!mockSess || !mockSess.running) return;
    const q = QBYID[mockSess.ids[mockSess.i]];
    const sel = mockSess.answers[mockSess.i];
    if (q.t === 'multi') {
      if (sel.has(oi)) sel.delete(oi);
      else sel.add(oi);
    } else {
      sel.clear();
      sel.add(oi);
    }
    renderMock();
  }

  function toggleMockStrike(oi) {
    if (!mockSess || !mockSess.running) return;
    const st = mockSess.struck[mockSess.i];
    if (st.has(oi)) st.delete(oi);
    else { st.add(oi); mockSess.answers[mockSess.i].delete(oi); }
    renderMock();
  }

  function toggleMockFlag() {
    if (!mockSess || !mockSess.running) return;
    if (mockSess.flagged.has(mockSess.i)) mockSess.flagged.delete(mockSess.i);
    else mockSess.flagged.add(mockSess.i);
    renderMock();
  }

  function mockJump(target) {
    if (!mockSess || !mockSess.running) return;
    if (target < 0 || target >= mockSess.totalN) return;
    flushMockQTime();
    mockSess.i = target;
    renderMock();
  }

  function setMockSheetFilter(f) {
    if (!mockSess) return;
    mockSess.sheetFilter = f;
    renderMock();
  }

  function abandonMock() {
    if (!confirm('确认放弃本次模考？放弃不会污染你的模考成绩趋势，也不会写入答错记录。')) return;
    clearInterval(mockTimer);
    mockSess = null;
    toast('已安全放弃本次模考（未污染趋势数据）');
    renderMock();
  }

  function submitMock(timeout) {
    if (!mockSess || !mockSess.running) return;
    const undone = mockSess.answers.filter(s => s.size === 0).length;
    if (!timeout && undone > 0 && !confirm(`还有 ${undone} 题未作答，确定现在交卷评分吗？`)) return;
    flushMockQTime();
    clearInterval(mockTimer);

    const now = Date.now();
    const usedMin = Math.max(1, Math.round((now - mockSess.startedAt) / 60000));
    let ok = 0;
    const byPart = {};
    PARTS.forEach(p => { byPart[p.id] = { ok: 0, tot: 0, time: 0 }; });
    const wrongIds = [];
    const details = [];

    mockSess.ids.forEach((qid, ix) => {
      const q = QBYID[qid];
      const sel = mockSess.answers[ix];
      const good = q.a.length === sel.size && q.a.every(x => sel.has(x));
      if (good) ok++;
      else wrongIds.push(qid);
      byPart[q.p].tot++;
      byPart[q.p].time += mockSess.times[ix] || 0;
      if (good) byPart[q.p].ok++;
      details.push({ qid, sel: Array.from(sel), good, flagged: mockSess.flagged.has(ix), sec: mockSess.times[ix] || 0 });

      const st = store.ans[qid] || (store.ans[qid] = { t: 0, c: 0 });
      st.t++;
      if (good) st.c++;
      if (!good) {
        if (!store.wrong.includes(qid)) store.wrong.push(qid);
        store.fsrs[qid] = FSRS.review(store.fsrs[qid], 1, now);
      }
      if (!store.seen.includes(qid)) store.seen.push(qid);
    });

    store.days[todayStr()] = (store.days[todayStr()] || 0) + mockSess.totalN;
    const acc = Math.round((ok / mockSess.totalN) * 100);
    store.mocks.push({ d: todayStr(), ok, n: mockSess.totalN, acc, usedMin, valid: true });
    store.mocks = store.mocks.slice(-30);
    saveStore();

    mockSess.running = false;
    mockSess.report = { ok, n: mockSess.totalN, acc, usedMin, byPart, wrongIds, details };
    renderMock();
  }

  function renderMockReport(el, r) {
    const prescriptions = PARTS.map(p => {
      const s = r.byPart[p.id];
      const pct = s.tot ? Math.round((s.ok / s.tot) * 100) : 0;
      const gain = Math.max(0, (80 - pct) * p.weight / 100);
      const avgSec = s.tot ? Math.round(s.time / s.tot) : 0;
      return { p, s, pct, gain, avgSec };
    }).sort((a, b) => b.gain - a.gain);

    el.innerHTML = `
      <div class="card center-box" style="background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#fff;border:none">
        <div style="font-size:48px;font-weight:900;color:${r.acc >= 70 ? '#34d399' : '#fca5a5'}">${r.acc} 分</div>
        <div style="font-size:15px;margin-top:4px">${r.acc >= 80 ? '🎉 稳过线！保持手感和节奏' : r.acc >= 70 ? '✅ 已过及格线，按下方处方再冲 10 分' : '🔥 尚未达稳过线，立即攻坚下方提分处方'}</div>
        <div style="opacity:.82;font-size:13px;margin-top:6px">答对 ${r.ok} / ${r.n} 题 · 用时 ${r.usedMin} 分钟 · 本卷 ${r.wrongIds.length} 道错题已自动导入 FSRS 紧急复习</div>
        <div class="row" style="justify-content:center;margin-top:16px">
          ${r.wrongIds.length ? `<button class="btn hero-cta" onclick="App.reviewMockWrong()">🔥 立即复盘本卷 ${r.wrongIds.length} 道错题</button>` : ''}
          <button class="btn ghost" style="background:rgba(255,255,255,.12);color:#fff;border-color:rgba(255,255,255,.3)" onclick="App.resetMockView()">返回模考大厅</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title"><span>🩺 8 PART 得分诊断与提分处方</span><span class="mut small">按「提到 80% 可多拿分」从高到低排序</span></div>
        <table class="tbl">
          <thead><tr><th>官方考纲 PART</th><th>权重</th><th>本卷得分</th><th>平均耗时</th><th>提分处方</th></tr></thead>
          <tbody>
            ${prescriptions.map(x => `<tr>
              <td><b>${x.p.code} · ${x.p.short}</b></td>
              <td>${x.p.weight}%</td>
              <td><b style="color:${x.pct >= 75 ? 'var(--ok)' : x.pct >= 60 ? 'var(--warn)' : 'var(--bad)'}">${x.pct}%</b> (${x.s.ok}/${x.s.tot})</td>
              <td>${x.avgSec}秒/题</td>
              <td>${x.gain >= 1 ? `<span class="gain-badge">提至 80% 可多拿 +${x.gain.toFixed(1)} 分</span>` : `<span class="gain-badge good">已达标</span>`}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function reviewMockWrong() {
    if (!mockSess || !mockSess.report) return;
    const ids = mockSess.report.wrongIds.slice();
    mockSess = null;
    startPresetQuiz('custom_ids', ids, ids.length);
  }

  function resetMockView() { mockSess = null; renderMock(); }

  // ==================== VIEW 4: 错题攻坚 ====================
  function renderWrong() {
    const el = document.getElementById('view-wrong');
    const now = Date.now();
    const list = store.wrong.filter(id => {
      const q = QBYID[id];
      if (!q) return false;
      if (wrongFilter.part !== 'ALL' && q.p !== wrongFilter.part) return false;
      if (wrongFilter.tag !== 'ALL' && !(store.mistakeTags[id] || []).includes(wrongFilter.tag)) return false;
      const card = store.fsrs[id];
      const st = store.ans[id] || { t: 1, c: 0 };
      const errs = Math.max(1, (st.t || 1) - (st.c || 0));
      if (wrongFilter.status === 'due' && card && !FSRS.isDue(card, now)) return false;
      if (wrongFilter.status === 'high' && errs < 2) return false;
      return true;
    });

    if (wrongFilter.sort === 'priority') list.sort((a, b) => priorityScore(b) - priorityScore(a));
    else if (wrongFilter.sort === 'errors') {
      list.sort((a, b) => ((store.ans[b]?.t || 0) - (store.ans[b]?.c || 0)) - ((store.ans[a]?.t || 0) - (store.ans[a]?.c || 0)));
    } else if (wrongFilter.sort === 'due') {
      list.sort((a, b) => (store.fsrs[a]?.due || 0) - (store.fsrs[b]?.due || 0));
    }

    const dueTotal = getDueWrongIds().length;
    const shown = list.slice(0, 40);

    el.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>🔥 错题攻坚中心（共 ${store.wrong.length} 题 · 今日到期 ${dueTotal} 题）</span>
          <div class="row">
            <button class="btn sm" ${list.length ? '' : 'disabled'} onclick="App.drillFilteredWrong()">⚡ 攻坚当前筛选 (${Math.min(25, list.length)}题)</button>
            <button class="btn ghost sm" onclick="App.exportObsidianMd()">📥 导出 Obsidian Markdown</button>
          </div>
        </div>
        <div class="row" style="margin-bottom:12px">
          <select onchange="App.setWrongFilter('part',this.value)">
            <option value="ALL">全部 8 PART</option>
            ${PARTS.map(p => `<option value="${p.id}" ${wrongFilter.part === p.id ? 'selected' : ''}>${p.code} ${p.short} (${p.weight}%)</option>`).join('')}
          </select>
          <select onchange="App.setWrongFilter('status',this.value)">
            <option value="all" ${wrongFilter.status === 'all' ? 'selected' : ''}>全部错题</option>
            <option value="due" ${wrongFilter.status === 'due' ? 'selected' : ''}>FSRS 已到期</option>
            <option value="high" ${wrongFilter.status === 'high' ? 'selected' : ''}>高危反复错 (错≥2次)</option>
          </select>
          <select onchange="App.setWrongFilter('tag',this.value)">
            <option value="ALL">全部错因</option>
            ${MISTAKE_TAGS.map(t => `<option value="${t.id}" ${wrongFilter.tag === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
          </select>
          <select onchange="App.setWrongFilter('sort',this.value)">
            <option value="priority" ${wrongFilter.sort === 'priority' ? 'selected' : ''}>按提分权重优先</option>
            <option value="errors" ${wrongFilter.sort === 'errors' ? 'selected' : ''}>按历史错次优先</option>
            <option value="due" ${wrongFilter.sort === 'due' ? 'selected' : ''}>按最早到期优先</option>
          </select>
        </div>

        ${shown.length === 0
          ? `<div class="center-box mut">当前筛选条件下没有错题 🎉</div>`
          : shown.map(id => {
              const q = QBYID[id], p = PART_MAP[q.p];
              const st = store.ans[id] || { t: 0, c: 0 };
              const errs = Math.max(1, st.t - st.c);
              const card = store.fsrs[id];
              const dueTxt = !card || FSRS.isDue(card, now) ? '已到期' : FSRS.formatDelta(card.due - now) + '后复习';
              const tags = (store.mistakeTags[id] || []).map(tid => MISTAKE_TAGS.find(x => x.id === tid)?.label).filter(Boolean);
              return `
                <div class="wrong-item">
                  <div class="row between">
                    <div class="row">
                      <span class="tag" style="background:${p.color};color:#fff">${p.code} · ${p.short}</span>
                      <span class="tag" style="background:var(--bad-soft);color:#b91c1c">错 ${errs} 次</span>
                      <span class="tag">${dueTxt}</span>
                      ${tags.map(l => `<span class="tag new">${l}</span>`).join('')}
                    </div>
                    <div class="row">
                      <button class="btn ghost sm" onclick="App.previewWrong('${id}')">查看解析</button>
                      <button class="btn ghost sm" onclick="App.graduateWrong('${id}')">已彻底掌握</button>
                    </div>
                  </div>
                  <div style="margin-top:8px;font-weight:600;font-size:14px">${esc(q.q)}</div>
                  ${q.tip ? `<div class="mut small" style="margin-top:4px;color:#854d0e">${esc(q.tip)}</div>` : ''}
                </div>`;
            }).join('')}
        ${list.length > 40 ? `<div class="mut small center-box" style="padding:12px">已显示优先级最高的 40 / ${list.length} 题，建议直接点击上方「攻坚当前筛选」逐批消化</div>` : ''}
      </div>
    `;
    window._lastFilteredWrong = list;
  }

  function setWrongFilter(k, v) { wrongFilter[k] = v; renderWrong(); }

  function drillFilteredWrong() {
    const list = window._lastFilteredWrong || [];
    if (!list.length) return;
    startPresetQuiz('custom_ids', list.slice(0, 25), 25);
  }

  function graduateWrong(id) {
    store.wrong = store.wrong.filter(x => x !== id);
    if (store.fsrs[id]) { store.fsrs[id].streak = 3; store.fsrs[id].s = Math.max(5, store.fsrs[id].s); }
    saveStore();
    toast('已移出错题本');
    renderWrong();
  }

  function previewWrong(id) {
    const q = QBYID[id];
    if (!q) return;
    const p = PART_MAP[q.p];
    const body = document.getElementById('modal-body');
    body.innerHTML = `
      <div class="row between" style="margin-bottom:10px">
        <span class="tag" style="background:${p.color};color:#fff">${p.code} · ${p.name}</span>
        <button class="btn ghost sm" onclick="App.closeModal()">关闭</button>
      </div>
      <div class="q-stem">${esc(q.q)}</div>
      ${q.img ? `<img class="q-img" src="${esc(q.img)}">` : ''}
      <div class="opt-list">
        ${q.o.map((o, i) => `<div class="opt-item ${q.a.includes(i) ? 'correct' : ''}">
          <div class="opt-key">${LETTERS[i]}</div><div class="opt-txt">${esc(o)}</div></div>`).join('')}
      </div>
      <div class="exp-box is-ok">
        <b>正确答案：${q.a.map(i => LETTERS[i]).join('')}</b>
        <div style="margin-top:6px">${esc(q.e)}</div>
        ${q.tip ? `<div class="tip-box">${esc(q.tip)}</div>` : ''}
      </div>`;
    document.getElementById('modal-root').classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modal-root').classList.add('hidden');
  }

  function exportObsidianMd() {
    const rd = computeReadiness();
    const today = todayStr();
    const topWrong = store.wrong.slice().sort((a, b) => priorityScore(b) - priorityScore(a)).slice(0, 30);
    const lines = [
      '---',
      `title: "CDA Level 1 冲刺错题复盘 (${today})"`,
      `date: ${today}`,
      'tags: [CDA, 错题复盘, 冲刺]',
      '---',
      '',
      `# CDA Level 1 冲刺复盘报告（${today}）`,
      '',
      `- **当前考场就绪度**：**${rd.score} / 100**（${rd.level}）`,
      `- **题库覆盖**：${Object.keys(store.ans).length} / ${QUESTIONS.length} 题 · **未出狱错题**：${store.wrong.length} 题`,
      '',
      '## 1. 官方 8 PART 掌握度与提分潜力',
      '',
      '| PART | 考纲权重 | 掌握度 | 原始正确率 | 错题数 | 提至85%提分潜力 |',
      '| :--- | :---: | :---: | :---: | :---: | :---: |',
      ...rd.stats.map(s => `| ${PART_MAP[s.pid].code} ${PART_MAP[s.pid].short} | ${s.weight}% | ${s.mastery}% | ${s.acc}% | ${s.wrongCnt} | +${s.gainPotential.toFixed(1)}分 |`),
      '',
      `## 2. 高优先级 Top ${topWrong.length} 错题精要`,
      ''
    ];
    topWrong.forEach((id, i) => {
      const q = QBYID[id];
      if (!q) return;
      lines.push(`### ${i + 1}. [${PART_MAP[q.p].code}] ${q.q}`);
      q.o.forEach((o, oi) => lines.push(`- ${LETTERS[oi]}. ${o}`));
      lines.push(`- **答案**：${q.a.map(x => LETTERS[x]).join('')}`);
      lines.push(`- **解析**：${q.e}`);
      if (q.tip) lines.push(`- **笔记口诀**：${q.tip}`);
      lines.push('');
    });

    const md = lines.join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `CDA-L1-冲刺复盘-${today}.md`;
    a.click();
    toast('📥 已下载 Obsidian Markdown 复盘报告');
  }

  // ==================== VIEW 5: 考前速查库 ====================
  function renderCheat() {
    const el = document.getElementById('view-cheat');
    if (!CHEAT) return;
    const kw = cheatSearch.trim().toLowerCase();

    let bodyHtml = '';
    if (cheatTab === 'traps') {
      const items = CHEAT.traps.filter(x =>
        (cheatPart === 'ALL' || x.p === cheatPart) &&
        (!kw || (x.t + x.d + x.n).toLowerCase().includes(kw))
      );
      bodyHtml = `
        <div class="row" style="margin-bottom:12px">
          <input type="text" placeholder="搜索易错关键词（如 WHERE / 波士顿 / 主键 / 偏态）…" value="${esc(cheatSearch)}"
                 oninput="App.setCheatSearch(this.value)" style="flex:1;min-width:220px">
          <select onchange="App.setCheatPart(this.value)">
            <option value="ALL">全部 PART</option>
            ${PARTS.map(p => `<option value="${p.id}" ${cheatPart === p.id ? 'selected' : ''}>${p.code} ${p.short}</option>`).join('')}
          </select>
        </div>
        <div class="grid-2">
          ${items.map(x => `<div class="wrong-item" style="margin:0">
            <div class="row between">
              <b>#${esc(x.n)} ${esc(x.t)}</b>
              <span class="tag" style="background:${PART_MAP[x.p]?.color || '#64748b'};color:#fff">${PART_MAP[x.p]?.code || x.p}</span>
            </div>
            <div class="small" style="margin-top:6px;color:var(--ink2)">${esc(x.d)}</div>
          </div>`).join('')}
        </div>`;
    } else if (cheatTab === 'conflicts') {
      bodyHtml = `
        <div class="mut small" style="margin-bottom:10px">来自你 Obsidian 整合笔记第 9 章：并列保留资料 A（202406 PDF）与资料 B（通关秘籍）的口径差异，考前快速排雷。</div>
        <table class="tbl">
          <thead><tr><th>#</th><th>考点主题</th><th>资料 A（202406 PDF）</th><th>资料 B（通关秘籍）</th><th>冲刺建议</th></tr></thead>
          <tbody>
            ${CHEAT.conflicts.map(c => `<tr>
              <td>${c.id}</td><td><b>${esc(c.topic)}</b></td><td>${esc(c.a)}</td><td>${esc(c.b)}</td><td class="small">${esc(c.note)}</td>
            </tr>`).join('')}
          </tbody>
        </table>`;
    } else if (cheatTab === 'mnemonics') {
      bodyHtml = `<div class="grid-2">
        ${CHEAT.mnemonics.map(m => `<div class="wrong-item" style="margin:0;border-left:4px solid ${PART_MAP[m.p]?.color || '#2563eb'}">
          <div class="row between"><b style="font-size:15px">💡 ${esc(m.k)}</b><span class="tag">${PART_MAP[m.p]?.code || m.p}</span></div>
          <div class="small" style="margin-top:6px;color:var(--ink2)">${esc(m.v)}</div>
        </div>`).join('')}
      </div>`;
    } else if (cheatTab === 'tools') {
      bodyHtml = `<div class="grid-2">
        ${CHEAT.tools.map(t => `<div class="wrong-item" style="margin:0">
          <div class="row between" style="margin-bottom:8px"><b>🛠️ ${esc(t.name)}</b><span class="tag">${PART_MAP[t.p]?.code || t.p}</span></div>
          <ul style="margin:0;padding-left:18px;font-size:13px;color:var(--ink2)">
            ${t.items.map(i => `<li style="margin-bottom:6px">${esc(i)}</li>`).join('')}
          </ul>
        </div>`).join('')}
      </div>`;
    } else {
      bodyHtml = `
        <table class="tbl">
          <thead><tr><th>考纲模块</th><th>官方权重</th><th>核心考点范围</th><th>操作</th></tr></thead>
          <tbody>
            ${PARTS.map(p => `<tr>
              <td><b style="color:${p.color}">${p.code} · ${p.name}</b></td>
              <td><b>${p.weight}%</b></td>
              <td class="small">${esc(p.desc)}</td>
              <td><button class="btn ghost sm" onclick="App.startPartQuiz('${p.id}')">刷本 PART</button></td>
            </tr>`).join('')}
          </tbody>
        </table>`;
    }

    el.innerHTML = `
      <div class="card">
        <div class="card-title">
          <span>📖 考前速查库（直连你的 Obsidian 整合笔记）</span>
          <span class="mut small">${esc(CHEAT.meta.source)}</span>
        </div>
        <div class="subtabs">
          <button class="subtab ${cheatTab === 'traps' ? 'active' : ''}" onclick="App.setCheatTab('traps')">🔥 易错点汇总 (${CHEAT.traps.length})</button>
          <button class="subtab ${cheatTab === 'mnemonics' ? 'active' : ''}" onclick="App.setCheatTab('mnemonics')">🧠 记忆口诀与审题锚点</button>
          <button class="subtab ${cheatTab === 'tools' ? 'active' : ''}" onclick="App.setCheatTab('tools')">🛠️ Excel / BI / SQL 速查</button>
          <button class="subtab ${cheatTab === 'conflicts' ? 'active' : ''}" onclick="App.setCheatTab('conflicts')">⚠️ 口径冲突排雷 (${CHEAT.conflicts.length})</button>
          <button class="subtab ${cheatTab === 'syllabus' ? 'active' : ''}" onclick="App.setCheatTab('syllabus')">📊 官方 8 PART 考纲</button>
        </div>
        ${bodyHtml}
      </div>
    `;
  }

  function setCheatTab(t) { cheatTab = t; renderCheat(); }
  function setCheatSearch(v) { cheatSearch = v; renderCheat(); }
  function setCheatPart(v) { cheatPart = v; renderCheat(); }

  // ==================== Keyboard Shortcuts ====================
  function bindKeyboard() {
    document.addEventListener('keydown', e => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      const k = e.key.toUpperCase();
      if (currentTab === 'quiz' && quizSess && quizSess.running) {
        const q = QBYID[quizSess.ids[quizSess.i]];
        if (!quizSess.judged) {
          const idx = LETTERS.indexOf(k);
          if (idx >= 0 && idx < q.o.length) toggleQuizOpt(idx);
          else if (k === 'ENTER') submitQuizQ();
        } else {
          if (['1', '2', '3', '4'].includes(k)) rateFSRS(parseInt(k, 10));
        }
      } else if (currentTab === 'mock' && mockSess && mockSess.running) {
        const q = QBYID[mockSess.ids[mockSess.i]];
        const idx = LETTERS.indexOf(k);
        if (idx >= 0 && idx < q.o.length) toggleMockOpt(idx);
        else if (k === 'F') toggleMockFlag();
        else if (e.key === 'ArrowLeft') mockJump(mockSess.i - 1);
        else if (e.key === 'ArrowRight') mockJump(mockSess.i + 1);
      }
    });
  }

  window.App = {
    go, setExamDate, doCheckin,
    onQuizModeChange, startPresetQuiz, startCustomQuiz, startPartQuiz, startMistakeTagQuiz,
    toggleQuizOpt, toggleQuizStrike, submitQuizQ, toggleMistakeTag, rateFSRS, exitQuiz,
    startMock, toggleMockOpt, toggleMockStrike, toggleMockFlag, mockJump, setMockSheetFilter, abandonMock, submitMock, reviewMockWrong, resetMockView,
    setWrongFilter, drillFilteredWrong, graduateWrong, previewWrong, closeModal, exportObsidianMd,
    setCheatTab, setCheatSearch, setCheatPart
  };

  document.addEventListener('DOMContentLoaded', init);
})();
