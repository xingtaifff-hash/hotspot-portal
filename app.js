/* 看山热点站 — static SPA (hash routing, no dependencies) */
'use strict';
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  // ------------------------------------------------------------------ utils
  const cache = new Map();
  async function getJSON(path) {
    if (cache.has(path)) return cache.get(path);
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) throw new Error('加载失败 (' + res.status + '): ' + path);
    const j = await res.json();
    cache.set(path, j);
    return j;
  }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  const isNum = (v) => v !== null && v !== undefined && v !== '' && !isNaN(Number(v));
  const num = (v) => (isNum(v) ? Number(v) : null);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function decFor(p) {
    const a = Math.abs(p == null ? 0 : p);
    return a >= 100 ? 2 : a >= 10 ? 3 : a >= 1 ? 4 : a >= 0.01 ? 5 : 6;
  }
  function fmtNum(v, dec) {
    const n = num(v);
    if (n === null) return '—';
    return n.toLocaleString('en-US', { minimumFractionDigits: dec == null ? 2 : dec, maximumFractionDigits: dec == null ? 2 : dec });
  }
  function fmtPrice(v) {
    const n = num(v);
    if (n === null) return '—';
    return fmtNum(n, decFor(n));
  }
  function fmtPct(v, dec) {
    const n = num(v);
    if (n === null) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(dec == null ? 2 : dec) + '%';
  }
  function fmtHeat(h) {
    const n = num(h);
    if (n === null || n <= 0) return '';
    if (n >= 1e8) return (n / 1e8).toFixed(1) + '亿';
    if (n >= 1e4) return (n / 1e4).toFixed(1) + '万';
    return String(Math.round(n));
  }
  function fmtCompact(v) {
    const n = num(v);
    if (n === null) return '—';
    const a = Math.abs(n);
    if (a >= 1e12) return (n / 1e12).toFixed(2) + '万亿';
    if (a >= 1e8) return (n / 1e8).toFixed(2) + '亿';
    if (a >= 1e4) return (n / 1e4).toFixed(1) + '万';
    return fmtNum(n, a >= 100 ? 0 : 2);
  }
  function clsUp(v) {
    const n = num(v);
    return n === null || n === 0 ? 'flat' : n > 0 ? 'up' : 'down';
  }
  function adviceCls(a) {
    a = String(a || '');
    if (/买/.test(a)) return 'buy';
    if (/卖/.test(a)) return 'sell';
    if (/持有/.test(a)) return 'hold';
    return 'watch';
  }
  function parseNums(s) {
    const m = String(s == null ? '' : s).replace(/,/g, '').match(/\d+(?:\.\d+)?/g);
    return m ? m.map(Number) : [];
  }
  function planDist(s, price) {
    const nums = parseNums(s);
    const p = num(price);
    if (!nums.length || !p) return '';
    const mid = nums.length >= 2 ? (nums[0] + nums[1]) / 2 : nums[0];
    const d = (mid / p - 1) * 100;
    return '较现价 ' + (d >= 0 ? '+' : '') + d.toFixed(1) + '%';
  }
  function distText(level, price) {
    const l = num(level), p = num(price);
    if (l === null || !p) return '';
    const d = (l / p - 1) * 100;
    return '较现价 ' + (d >= 0 ? '+' : '') + d.toFixed(1) + '%';
  }
  function splitPoints(txt) {
    return String(txt || '').split(/\n+/).map((s) => s.replace(/^\s*\d+\s*[\.、)）]\s*/, '').trim()).filter(Boolean);
  }

  const CN_KEYS = new Set(['weibo', 'baidu', 'zhihu', 'toutiao', 'douyin', 'bilibili', 'xiaohongshu', 'v2ex',
    'weibo_rising', 'baidu_rising', 'douyin_rising', 'toutiao_rising', 'jin10', 'jin10_headline',
    'rss:36氪', 'rss:IT之家', 'rss:少数派']);
  function isCN(e) {
    return CN_KEYS.has(String(e.source || '')) || /微博|百度|知乎|头条|抖音|B站|小红书|36氪|IT之家|少数派|金十|V2EX/.test(String(e.source_label || ''));
  }

  const state = { live: {}, hs: { tab: 'clusters', filter: 'all', source: null, q: '', limit: 60 }, liveTimer: null };

  // build-time OKX snapshot (volatile, kept in its own file); browser live refresh overrides it
  async function loadLive() {
    try {
      const l = await getJSON('data/live.json');
      Object.keys(l.coins || {}).forEach((sym) => {
        const cur = state.live[sym];
        if (!cur || cur.src !== 'live') state.live[sym] = Object.assign({}, l.coins[sym], { src: 'snapshot' });
      });
    } catch (e) { /* optional */ }
  }

  // ------------------------------------------------------------------ router
  function parseRoute() {
    const raw = location.hash.replace(/^#\/?/, '');
    const parts = raw.split('?');
    const seg = parts[0].split('/').filter(Boolean).map(decodeURIComponent);
    return { seg, view: seg[0] || 'home', q: new URLSearchParams(parts[1] || '') };
  }

  async function render() {
    const r = parseRoute();
    const app = $('#app');
    if (state.liveTimer) { clearInterval(state.liveTimer); state.liveTimer = null; }
    const navKey = ({ home: 'home', daily: 'daily', hotspots: 'hotspots', crypto: 'crypto' })[r.view] || 'home';
    $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === navKey));
    window.scrollTo(0, 0);
    app.innerHTML = '<div class="loading" role="status">加载中…</div>';
    try {
      if (r.view === 'daily' && r.seg[1]) await viewDailyDetail(app, r.seg[1]);
      else if (r.view === 'daily') await viewDailyList(app);
      else if (r.view === 'hotspots') await viewHotspots(app, r);
      else if (r.view === 'crypto') await viewCrypto(app, r);
      else await viewHome(app);
    } catch (e) {
      console.error(e);
      app.innerHTML = '<div class="card" style="margin:40px 0"><h2>页面加载失败</h2><p class="muted">' + esc(e && e.message ? e.message : e) + '</p><p style="margin-top:12px"><a class="btn" href="#/">回到首页</a></p></div>';
    }
  }

  async function loadTopMeta() {
    try {
      const ov = await getJSON('data/overview.json');
      $('#topMeta').innerHTML = '<span class="live-dot"></span>数据更新于 ' + esc(ov.built_at);
    } catch (e) { /* ignore */ }
  }

  // ------------------------------------------------------------------ shared blocks
  function issueCard(it) {
    const slot = it.slot === 'pm' ? '晚报' : '早报';
    const cover = it.cover ? '<img loading="lazy" width="106" height="142" src="' + esc(it.cover) + '" alt="">' : '<div class="cover-ph">山</div>';
    return '<a class="issue-card" href="#/daily/' + esc(it.key) + '">' +
      '<div class="issue-cover">' + cover + '<span class="slot-tag ' + (it.slot === 'pm' ? 'pm' : 'am') + '">' + slot + '</span></div>' +
      '<div class="issue-body">' +
      '<div class="issue-meta">' + esc(it.date_cn) + ' ' + esc(it.weekday) + '　数据截至 ' + esc(it.time) + '</div>' +
      '<h3>' + esc(it.title) + '</h3>' +
      '<p>' + esc(it.lead || it.subtitle || '') + '</p>' +
      '<div class="issue-foot"><span>共振 ' + (it.resonance_count || 0) + ' 条</span>' + (it.has_video ? '<span>含视频</span>' : '') + '<span class="go">阅读全文</span></div>' +
      '</div></a>';
  }

  function coinRow(c) {
    const lv = state.live[c.symbol] || {};
    const price = isNum(lv.price) ? lv.price : c.price;
    const chg = isNum(lv.chg24h_pct) ? lv.chg24h_pct : c.chg24h_pct;
    return '<a class="coin-row" href="#/crypto/' + esc(c.symbol) + '">' +
      '<span class="coin-ico">' + esc(c.icon || c.symbol[0]) + '</span>' +
      '<span class="coin-name">' + esc(c.symbol) + '<small>' + esc(c.zh || '') + '</small></span>' +
      '<span class="coin-px">' + fmtPrice(price) + '</span>' +
      '<span class="coin-chg ' + clsUp(chg) + '">' + fmtPct(chg) + '</span>' +
      '<span class="adv ' + adviceCls(c.advice) + '">' + esc(c.advice || '—') + '</span>' +
      '</a>';
  }

  function marketTiles(ov) {
    const m = ov.macro || {};
    const der = ov.deribit || {};
    const perp = der.perp || {};
    const opt = der.options || {};
    const fh = der.funding_history_7d || {};
    const t = [];
    const add = (k, v, s, cls) => t.push('<div class="tile"><div class="k">' + k + '</div><div class="v ' + (cls || '') + '">' + v + '</div><div class="s">' + (s || '') + '</div></div>');
    if (isNum(m.vix && m.vix.close)) add('VIX 恐慌指数', fmtNum(m.vix.close, 2), '日 ' + fmtPct(m.vix.chg_1d_pct), clsUp(m.vix.chg_1d_pct));
    if (isNum(m.vvix && m.vvix.close)) add('VVIX', fmtNum(m.vvix.close, 2), '日 ' + fmtPct(m.vvix.chg_1d_pct), clsUp(m.vvix.chg_1d_pct));
    if (isNum(m.spx && m.spx.close)) add('SPX 标普500', fmtNum(m.spx.close, 2), '日 ' + fmtPct(m.spx.chg_1d_pct), clsUp(m.spx.chg_1d_pct));
    if (isNum(m.treasury && m.treasury.yield_10y_pct)) add('美债 10Y', fmtNum(m.treasury.yield_10y_pct, 2) + '%', '10Y-2Y 利差 ' + fmtNum(m.treasury.spread_10y_2y_pct, 2));
    if (isNum(m.eurusd && m.eurusd.close)) add('EURUSD', fmtNum(m.eurusd.close, 4), '日 ' + fmtPct(m.eurusd.chg_1d_pct), clsUp(m.eurusd.chg_1d_pct));
    if (isNum(perp.funding_8h_annualized_pct)) add('Deribit 永续资金费率', fmtPct(perp.funding_8h_annualized_pct, 1), '年化 · 当期 ' + fmtNum(perp.current_funding_pct, 4) + '%');
    if (opt.total && isNum(opt.total.put_call_oi_ratio)) add('BTC 期权 Put/Call', fmtNum(opt.total.put_call_oi_ratio, 3), '25d Skew ' + fmtNum(opt.skew_25d_weighted_7_45d, 2) + ' vol');
    if (opt.major_expiry && isNum(opt.major_expiry.max_pain_strike)) add('主力期权最大痛点', fmtPrice(opt.major_expiry.max_pain_strike), esc(opt.major_expiry.expiry || '') + ' 到期');
    return t.join('');
  }

  function openbbSection(ob) {
    if (!ob) return '';
    const m = ob.macro || {};
    const dr = ob.deribit || {};
    const perp = dr.perp || {};
    const fh = dr.funding_history_7d || {};
    const opt = dr.options || {};
    const cftc = ob.cftc || {};
    const btc = cftc.bitcoin || {}, gold = cftc.gold || {}, wti = cftc.wti || {};

    const row = (k, v) => '<div class="k">' + k + '</div><div class="v">' + v + '</div>';
    const chgSpan = (v) => ' <span class="' + clsUp(v) + '">' + fmtPct(v) + '</span>';

    const macroRows = [
      row('VIX', fmtNum(m.vix && m.vix.close, 2) + chgSpan(m.vix && m.vix.chg_1d_pct)),
      row('VVIX', fmtNum(m.vvix && m.vvix.close, 2) + chgSpan(m.vvix && m.vvix.chg_1d_pct)),
      row('SPX 标普500', fmtNum(m.spx && m.spx.close, 2) + chgSpan(m.spx && m.spx.chg_1d_pct)),
      row('美债 10Y', fmtNum(m.treasury && m.treasury.yield_10y_pct, 2) + '% <span class="muted small">10Y-2Y ' + fmtNum(m.treasury && m.treasury.spread_10y_2y_pct, 2) + '</span>'),
      row('美债 3M / 2Y / 30Y', fmtNum(m.treasury && m.treasury.yield_3m_pct, 2) + ' / ' + fmtNum(m.treasury && m.treasury.yield_2y_pct, 2) + ' / ' + fmtNum(m.treasury && m.treasury.yield_30y_pct, 2) + '%'),
      row('EURUSD', fmtNum(m.eurusd && m.eurusd.close, 4) + chgSpan(m.eurusd && m.eurusd.chg_1d_pct)),
    ].join('');

    const perpRows = [
      row('BTC 永续 标记价', fmtPrice(perp.mark_price) + chgSpan(perp.change_percent)),
      row('当期资金费率', fmtNum(perp.current_funding_pct, 4) + '%'),
      row('8h 费率 · 年化', fmtNum(perp.funding_8h_pct, 4) + '% · ' + fmtNum(perp.funding_8h_annualized_pct, 1) + '%'),
      row('7日 8h 均值 · 正值占比', fmtNum(fh.avg_8h_pct, 4) + '% · ' + fmtNum(fh.positive_share_pct, 0) + '%'),
      row('永续 OI', fmtCompact(perp.open_interest_usd) + ' USD'),
      row('期权 OI · Put/Call', fmtCompact(opt.total && opt.total.total_open_interest_usd) + ' USD · ' + fmtNum(opt.total && opt.total.put_call_oi_ratio, 3)),
      row('25d Skew (7-45d)', fmtNum(opt.skew_25d_weighted_7_45d, 2) + ' vol pts'),
      row('近月 Call / Put 墙', fmtPrice(opt.near_term_call_wall && opt.near_term_call_wall.strike) + ' / ' + fmtPrice(opt.near_term_put_wall && opt.near_term_put_wall.strike)),
      row('主力到期 最大痛点', esc(opt.major_expiry && opt.major_expiry.expiry || '—') + ' (' + (opt.major_expiry && opt.major_expiry.dte != null ? opt.major_expiry.dte : '—') + '天) · ' + fmtPrice(opt.major_expiry && opt.major_expiry.max_pain_strike)),
    ].join('');

    const term = opt.term_structure || [];
    let termHtml = '';
    if (term.length) {
      const maxIv = Math.max.apply(null, term.map((x) => num(x.atm_iv_pct) || 0).concat([1]));
      termHtml = '<div class="term-row">' + term.map((x) => {
        const iv = num(x.atm_iv_pct) || 0;
        const h = Math.round((iv / maxIv) * 38) + 8;
        return '<div class="term-bar" title="' + esc(x.bucket) + ' · 期权 OI ' + fmtCompact(x.open_interest_contracts) + ' 张"><b>' + fmtNum(iv, 1) + '</b><i style="height:' + h + 'px"></i><span>' + esc(x.bucket) + '</span></div>';
      }).join('') + '</div><div class="muted small">期限结构 · 各到期日区间 ATM IV（%）</div>';
    }

    const cftcRows = [
      row('BTC 非商业净多', fmtNum(btc.non_commercial_net, 0) + ' 张'),
      row('净占 OI · 周变化', fmtNum(btc.non_commercial_net_pct_oi, 2) + '% · ' + fmtNum(btc.non_commercial_net_change, 0) + ' 张'),
      row('BTC 总持仓 OI', fmtNum(btc.open_interest_all, 0) + ' 张'),
      row('黄金 非商业净多', fmtNum(gold.non_commercial_net, 0) + ' 张（周 ' + fmtNum(gold.non_commercial_net_change, 0) + '）'),
      row('WTI 原油 非商业净多', fmtNum(wti.non_commercial_net, 0) + ' 张（周 ' + fmtNum(wti.non_commercial_net_change, 0) + '）'),
      row('报告周', esc(btc.report_week || '—')),
    ].join('');

    return '<section class="board ob-board">' +
      '<div class="sec-head"><h2>市场环境</h2><span class="muted small">OpenBB 跨市场数据 · ' + esc(ob.generated_at || '') + '</span></div>' +
      '<div class="mkt-grid">' +
      '<div class="mkt-card"><h3>宏观温度 <span>CBOE · 美联储 · ECB</span></h3><div class="mkt-kv">' + macroRows + '</div></div>' +
      '<div class="mkt-card"><h3>Deribit BTC 永续与期权 <span>资金费率 · 期权持仓</span></h3><div class="mkt-kv">' + perpRows + '</div>' + termHtml + '</div>' +
      '<div class="mkt-card"><h3>CFTC 持仓 <span>COT 非商业净头寸</span></h3><div class="mkt-kv">' + cftcRows + '</div></div>' +
      '</div></section>';
  }

  // ------------------------------------------------------------------ home
  async function viewHome(app) {
    const [ov] = await Promise.all([getJSON('data/overview.json'), loadLive()]);
    const issues = ov.latest_issues || [];
    const hs = ov.hotspot || {};
    const top = hs.top || [];
    const coins = (ov.crypto && ov.crypto.coins) || [];
    const first = issues[0];

    const statTiles = [
      { k: '跨源共振', v: (hs.resonance_count || 0) + ' 条', s: '飙升话题 ' + (hs.rising_count || 0) + ' 条' },
      { k: '全网快照', v: (hs.ok_sources || 0) + '/' + (hs.total_sources || 0), s: '源正常 · ' + (hs.time || '—') },
      { k: '已归档日报', v: (ov.daily_count != null ? ov.daily_count : issues.length) + ' 期', s: first ? '最新：' + first.date_cn + ' ' + (first.slot === 'pm' ? '晚报' : '早报') : '—' },
      { k: '加密覆盖', v: coins.length + ' 币', s: '报告 ' + ((ov.crypto && ov.crypto.report_date) || '—') },
    ].map((x) => '<div class="stat"><div class="k">' + x.k + '</div><div class="v">' + esc(x.v) + '</div><div class="s">' + esc(x.s) + '</div></div>').join('');

    const topHtml = top.map((c, i) => '<li><span class="rl-n">' + (i + 1) + '</span><div style="flex:1;min-width:0">' +
      '<div class="rl-t">' + esc(c.title) + (c.is_new ? '<span class="bdg new">新</span>' : '') + (c.jumped ? '<span class="bdg hot">飙升</span>' : '') + '</div>' +
      '<div class="rl-s">' + (c.sources || []).slice(0, 5).map((s) => '<span class="chip">' + esc(s) + '</span>').join('') + '<span class="chip ghost">' + c.source_count + ' 源</span></div>' +
      '</div></li>').join('');

    const firstSlot = first ? (first.slot === 'pm' ? '晚报' : '早报') : '';
    const frontHtml = first
      ? '<section class="front"><div class="front-main">' +
        '<div class="dateline"><span class="slot-tag ' + (first.slot === 'pm' ? 'pm' : 'am') + '">' + firstSlot + '</span>' +
        '<span>' + esc(first.date_cn) + ' ' + esc(first.weekday) + '</span><span>数据截至 ' + esc(first.time) + '</span><span>跨源共振 ' + (first.resonance_count || 0) + ' 条</span></div>' +
        '<h1 class="lead-h">' + esc(first.title) + '</h1>' +
        (first.subtitle ? '<p class="lead-deck">' + esc(first.subtitle) + '</p>' : '') +
        (first.lead ? '<p class="lead-body">' + esc(first.lead) + '</p>' : '') +
        '<div class="lead-actions"><a class="btn primary" href="#/daily/' + esc(first.key) + '">读今日' + firstSlot + '</a>' +
        '<a class="txt-link" href="#/hotspots">实时热榜</a><a class="txt-link" href="#/crypto">加密看板</a></div></div>' +
        (first.cover ? '<a class="front-cover" href="#/daily/' + esc(first.key) + '"><img width="236" height="420" fetchpriority="high" src="' + esc(first.cover) + '" alt="' + esc(first.date_cn) + firstSlot + '封面"><span class="cap">' + esc(first.date_cn) + ' ' + firstSlot + ' · 封面</span></a>' : '') +
        '</section>'
      : '<section class="front"><div class="front-main">' +
        '<div class="dateline"><span>' + esc(ov.today.date_cn) + ' ' + esc(ov.today.weekday) + '</span><span>数据构建于 ' + esc(ov.built_at) + '</span></div>' +
        '<h1 class="lead-h">今日热点与加密市场</h1>' +
        '<p class="lead-deck">早晚两期热点日报、全网跨源共振榜单，以及 ' + coins.length + ' 币的 AI 决策看板。</p>' +
        '<div class="lead-actions"><a class="txt-link" href="#/hotspots">实时热榜</a><a class="txt-link" href="#/crypto">加密看板</a></div></div></section>';

    app.innerHTML =
      frontHtml +
      '<section class="stats-row">' + statTiles + '</section>' +
      '<section class="sec"><div class="sec-head"><h2>今日日报</h2><a href="#/daily" class="more">全部日报</a></div>' +
      (issues.length ? '<div class="issue-grid">' + issues.slice(0, 2).map(issueCard).join('') + '</div>' : '<div class="card empty">还没有日报</div>') + '</section>' +
      '<div class="two-col">' +
      '<section><div class="sec-head"><h2>跨源共振 TOP ' + top.length + '</h2><a href="#/hotspots" class="more">完整榜单</a></div>' +
      (top.length ? '<ol class="rank-list">' + topHtml + '</ol>' : '<div class="card empty">本轮暂无跨源共振</div>') + '</section>' +
      '<section class="board"><div class="board-head"><h2 class="board-title">加密速览</h2><a href="#/crypto" class="more">加密看板</a></div>' +
      (coins.length ? coins.map(coinRow).join('') : '<div class="empty">暂无加密数据</div>') + '</section>' +
      '</div>' +
      '<section class="sec"><div class="sec-head"><h2>市场温度</h2><span class="muted small">OpenBB 宏观 · Deribit 衍生品</span></div>' +
      '<div class="tile-grid">' + marketTiles(ov) + '</div></section>';
  }

  // ------------------------------------------------------------------ daily
  async function viewDailyList(app) {
    const idx = await getJSON('data/daily/index.json');
    const issues = idx.issues || [];
    const groups = [];
    issues.forEach((it) => {
      let g = groups.find((x) => x.day === it.day);
      if (!g) { g = { day: it.day, date_cn: it.date_cn, weekday: it.weekday, items: [] }; groups.push(g); }
      g.items.push(it);
    });
    app.innerHTML =
      '<section class="page-head"><h1>热点日报</h1><p>每天早晚两期：早报盘点全网热点，晚报只讲早报之后的新增与飙升。</p></section>' +
      (groups.length ? '<div class="day-groups">' + groups.map((g) =>
        '<div class="day-group"><div class="day-label"><b>' + esc(g.date_cn || g.day) + '</b><span>' + esc(g.weekday || '') + '</span></div>' +
        '<div class="day-items">' + g.items.map(issueCard).join('') + '</div></div>').join('') + '</div>'
        : '<div class="card empty" style="margin:24px 0">还没有日报</div>');
  }

  function sceneHtml(sc) {
    const typeName = ({ cover: '封面', topic: '话题', board: '榜单', outro: '结尾' })[sc.type] || sc.type || '';
    return '<div class="scene"><div class="scene-head"><span class="scene-n">' + String(sc.n || 0).padStart(2, '0') + '</span>' +
      '<span class="scene-type">' + esc(typeName) + '</span><b>' + esc(sc.title) + '</b>' +
      (sc.dur ? '<span class="muted small">' + sc.dur + 's</span>' : '') + '</div>' +
      (sc.subtitle ? '<div class="scene-sub">' + esc(sc.subtitle) + '</div>' : '') +
      (sc.points ? '<div class="scene-pts">' + esc(sc.points) + '</div>' : '') +
      (sc.narration ? '<p class="scene-nar">' + esc(sc.narration) + '</p>' : '') + '</div>';
  }

  async function viewDailyDetail(app, key) {
    const idx = await getJSON('data/daily/index.json');
    const issues = idx.issues || [];
    const pos = issues.findIndex((x) => x.key === key);
    if (pos < 0) { app.innerHTML = '<div class="empty" style="padding:80px 0">没有找到这期日报<br><br><a class="btn" href="#/daily">返回日报列表</a></div>'; return; }
    const it = await getJSON('data/daily/' + encodeURIComponent(key) + '.json');
    const art = it.article || {};
    const slot = it.slot === 'pm' ? '晚报' : '早报';
    const newer = pos > 0 ? issues[pos - 1] : null;
    const older = pos < issues.length - 1 ? issues[pos + 1] : null;

    const secHtml = (art.sections || []).map((s, i) =>
      '<section class="art-sec"><h2>' + esc(s.heading) + '</h2>' +
      (s.paragraph ? '<p>' + esc(s.paragraph) + '</p>' : '') +
      ((s.points || []).length ? '<ul class="pts">' + s.points.map((p) => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') +
      '</section>').join('');

    const media = it.video
      ? '<video controls playsinline preload="metadata"' + (it.cover ? ' poster="' + esc(it.cover) + '"' : '') + '><source src="' + esc(it.video) + '" type="video/mp4"></video><div class="media-cap">本期视频 · ' + (it.script && it.script.scenes ? it.script.scenes.length : '') + ' 个场景</div>'
      : (it.cover ? '<img src="' + esc(it.cover) + '" alt="封面"><div class="media-cap">本期封面（视频未收录）</div>' : '<div class="media-cap">本期无视频</div>');

    const resHtml = (it.resonance || []).length
      ? '<section class="card res-card"><h2>本期跨源共振话题 <span class="muted small" style="font-weight:400;font-family:var(--sans)">' + it.resonance.length + ' 条</span></h2>' +
        it.resonance.map((c, i) => '<div class="src-item"><span class="r">' + (i + 1) + '</span><div style="flex:1;min-width:0"><div class="t">' + esc(c.title) + '</div>' +
          '<div class="chips" style="margin-top:5px">' + (c.sources || []).map((s) => '<span class="chip">' + esc(s) + '</span>').join('') + '<span class="chip ghost">' + c.source_count + ' 源</span></div></div>' +
          '<span class="h">' + (c.score != null ? esc(c.score) : '') + '</span></div>').join('') + '</section>'
      : '';

    const scenes = (it.script && it.script.scenes) || [];
    const scriptCard = scenes.length
      ? '<section class="card res-card"><details class="acc plain"><summary>口播稿 · ' + scenes.length + ' 个场景</summary><div class="acc-body">' + scenes.map(sceneHtml).join('') + '</div></details></section>'
      : '';

    app.innerHTML =
      '<div class="crumbs"><a href="#/daily">热点日报</a></div>' +
      '<header class="art-head">' +
      '<div class="kicker"><span class="slot-tag ' + (it.slot === 'pm' ? 'pm' : 'am') + '">' + slot + '</span>' +
      '<span>' + esc(it.date_cn) + ' ' + esc(it.weekday) + '</span><span>数据截至 ' + esc(it.time) + '</span><span>跨源共振 ' + (it.resonance_count || 0) + ' 条</span></div>' +
      '<h1>' + esc(art.title || it.title) + '</h1>' +
      (art.subtitle ? '<p class="art-sub">' + esc(art.subtitle) + '</p>' : '') +
      (art.lead ? '<div class="lead">' + esc(art.lead) + '</div>' : '') +
      '</header>' +
      '<div class="art-grid">' +
      '<article class="art-body">' + secHtml +
      (art.tags ? '<div class="art-tags">' + esc(art.tags) + '</div>' : '') +
      (art.footer ? '<div class="art-foot">' + esc(art.footer) + '</div>' : '') + '</article>' +
      '<aside class="art-side">' +
      '<div class="card media-card">' + media + '</div>' +
      '<div class="card side-card"><h2>本期数据</h2><div class="mini-stats">' +
      '<div><span>快照时间</span><b>' + esc(it.time || '—') + '</b></div>' +
      '<div><span>源正常</span><b>' + (it.ok_sources != null ? it.ok_sources : '—') + '/' + (it.total_sources != null ? it.total_sources : '—') + '</b></div>' +
      '<div><span>跨源共振</span><b>' + (it.resonance_count || 0) + ' 条</b></div>' +
      '<div><span>飙升话题</span><b>' + (it.rising_count || 0) + ' 条</b></div>' +
      '</div></div>' +
      '</aside></div>' +
      resHtml + scriptCard +
      '<nav class="pager">' +
      (older ? '<a href="#/daily/' + esc(older.key) + '">上一期<b>' + esc(older.title) + '</b></a>' : '<span></span>') +
      (newer ? '<a class="next" href="#/daily/' + esc(newer.key) + '">下一期<b>' + esc(newer.title) + '</b></a>' : '') +
      '</nav>';
  }

  // ------------------------------------------------------------------ hotspots
  function clusterCard(c, i) {
    const srcChips = (c.sources || []).map((s) => '<span class="chip">' + esc(s) + '</span>').join('');
    const members = (c.members || []).map((m) => {
      const u = safeUrl(m.url);
      const t = '<span class="m-title">' + esc(m.title) + '</span>';
      return (u ? '<a class="member" href="' + esc(u) + '" target="_blank" rel="noopener">' : '<span class="member">') +
        '<span class="m-src">' + esc(m.source_label || '') + '</span>' + t +
        (m.rank ? '<span class="m-rank">#' + esc(m.rank) + '</span>' : '') + (u ? '</a>' : '</span>');
    }).join('');
    return '<article class="rc">' +
      '<div class="rc-rank">' + (i + 1) + '</div>' +
      '<div class="rc-main"><h3>' + esc(c.title) + (c.is_new ? '<span class="bdg new">新</span>' : '') + (c.jumped ? '<span class="bdg hot">飙升</span>' : '') + '</h3>' +
      '<div class="chips">' + srcChips + '<span class="chip ghost">' + c.source_count + ' 源共振</span></div>' +
      (members ? '<div class="members">' + members + '</div>' : '') + '</div>' +
      '<div class="rc-score" title="共振热度分"><b>' + Number(c.score || 0).toFixed(2) + '</b><span>热度</span></div>' +
      '</article>';
  }

  function riseRow(r, i) {
    const u = safeUrl(r.url);
    const title = u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(r.title) + '</a>' : esc(r.title);
    const tags = '<span class="chip">' + esc(r.source_label || '') + '</span>' +
      (r.source_count >= 2 ? '<span class="chip hot">' + r.source_count + ' 源</span>' : '') +
      (r.extra && r.extra !== r.source_label ? '<span class="chip ghost">' + esc(r.extra) + '</span>' : '');
    return '<div class="rise-row"><span class="rise-rank">' + (i + 1) + '</span><div class="rise-main">' + title +
      '<div class="chips" style="margin-top:4px">' + tags + '</div></div>' +
      '<span class="rise-heat">' + fmtHeat(r.heat) + '</span></div>';
  }

  function srcItem(it, i) {
    const u = safeUrl(it.url);
    const title = u ? '<a class="t" href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(it.title) + '</a>' : '<span class="t">' + esc(it.title) + '</span>';
    return '<div class="src-item"><span class="r">' + (it.rank != null ? esc(it.rank) : (i + 1)) + '</span>' + title +
      (it.extra ? '<span class="x">' + esc(it.extra) + '</span>' : '') +
      '<span class="h">' + fmtHeat(it.heat) + '</span></div>';
  }

  let HS_SNAP = null;

  function renderHsBody() {
    const body = $('#hsBody');
    if (!body || !HS_SNAP) return;
    const snap = HS_SNAP;
    const hs = state.hs;
    const q = hs.q.trim().toLowerCase();
    if (hs.tab === 'clusters') {
      let list = (snap.clusters || []).slice();
      if (hs.filter === 'new') list = list.filter((c) => c.is_new);
      else if (hs.filter === 'up') list = list.filter((c) => c.jumped);
      else if (hs.filter === 'cn') list = list.filter((c) => (c.sources_detail || []).some(isCN));
      else if (hs.filter === 'os') list = list.filter((c) => (c.sources_detail || []).some((e) => !isCN(e)));
      if (q) list = list.filter((c) => String(c.title || '').toLowerCase().indexOf(q) >= 0 ||
        (c.members || []).some((m) => String(m.title || '').toLowerCase().indexOf(q) >= 0 || String(m.source_label || '').toLowerCase().indexOf(q) >= 0));
      if (!list.length) { body.innerHTML = '<div class="empty">没有匹配的共振话题</div>'; return; }
      const shown = list.slice(0, hs.limit);
      body.innerHTML = shown.map(clusterCard).join('') +
        (list.length > shown.length ? '<button class="load-more" id="hsMore">显示更多（还有 ' + (list.length - shown.length) + ' 条）</button>' : '');
      const more = $('#hsMore');
      if (more) more.addEventListener('click', () => { hs.limit += 60; renderHsBody(); });
    } else if (hs.tab === 'rising') {
      let list = snap.rising || [];
      if (q) list = list.filter((r) => String(r.title || '').toLowerCase().indexOf(q) >= 0 || String(r.source_label || '').toLowerCase().indexOf(q) >= 0);
      body.innerHTML = list.length ? list.map(riseRow).join('') : '<div class="empty">没有匹配的飙升话题</div>';
    } else {
      const stMap = {};
      (snap.status || []).forEach((s) => { stMap[s.source] = s; });
      const boards = snap.boards || [];
      // 只把有数据的源放进筛选条；本次没抓到数据的源（多为抓取失败）在下方用一行灰字列出
      const liveBoards = boards.filter((b) => b.list && b.list.length);
      const deadBoards = boards.filter((b) => !(b.list && b.list.length));
      if (!hs.source || !liveBoards.some((b) => b.source === hs.source)) {
        const f = liveBoards[0] || boards[0];
        hs.source = f ? f.source : null;
      }
      const sel = boards.find((b) => b.source === hs.source);
      const chips = liveBoards.map((b) => {
        const st = stMap[b.source] || { ok: true };
        return '<button class="src-chip ' + (b.source === hs.source ? 'on' : '') + (st.ok ? '' : ' bad') + '" data-src="' + esc(b.source) + '" title="' + esc(st.error || '') + '">' + esc(b.label) + '<span>' + b.count + '</span></button>';
      }).join('');
      const deadNote = deadBoards.length
        ? '<div class="src-dead">本次无数据的源（' + deadBoards.length + '）：' + deadBoards.map((b) => esc(b.label)).join('、') + '</div>'
        : '';
      let items = sel ? sel.list.slice() : [];
      if (q) items = items.filter((it) => String(it.title || '').toLowerCase().indexOf(q) >= 0);
      body.innerHTML = (chips ? '<div class="src-grid" id="srcGrid">' + chips + '</div>' : '') + deadNote +
        '<div class="card" style="padding:4px 18px">' + (items.length ? items.map(srcItem).join('') : '<div class="empty">该来源暂无数据</div>') + '</div>';
      $$('#srcGrid .src-chip').forEach((btn) => btn.addEventListener('click', () => {
        location.hash = '#/hotspots?tab=sources&src=' + encodeURIComponent(btn.dataset.src);
      }));
    }
  }

  async function viewHotspots(app, r) {
    const snap = await getJSON('data/hotspots.json');
    HS_SNAP = snap;
    const tab = ['clusters', 'rising', 'sources'].indexOf(r.q.get('tab')) >= 0 ? r.q.get('tab') : 'clusters';
    const filter = ['all', 'new', 'up', 'cn', 'os'].indexOf(r.q.get('filter')) >= 0 ? r.q.get('filter') : 'all';
    state.hs = { tab, filter, source: r.q.get('src') || null, q: '', limit: 60 };
    const clusters = snap.clusters || [], rising = snap.rising || [], boards = snap.boards || [];
    const liveBoards = boards.filter((b) => b.list && b.list.length);
    const filters = [['all', '全部'], ['new', '新上榜'], ['up', '飙升'], ['cn', '国内平台'], ['os', '海外平台']];
    app.innerHTML =
      '<section class="page-head"><h1>实时热榜</h1><p>全网快照 ' + esc(snap.time || '—') + ' · ' + snap.ok_sources + '/' + snap.total_sources + ' 个源正常 · 跨源共振 ' + clusters.length + ' 条 · 飙升 ' + rising.length + ' 条</p></section>' +
      '<div class="tabs" id="hsTabs">' +
      '<button data-tab="clusters" class="' + (tab === 'clusters' ? 'on' : '') + '">跨源共振 <span>' + clusters.length + '</span></button>' +
      '<button data-tab="rising" class="' + (tab === 'rising' ? 'on' : '') + '">飙升榜 <span>' + rising.length + '</span></button>' +
      '<button data-tab="sources" class="' + (tab === 'sources' ? 'on' : '') + '">分源热榜 <span>' + liveBoards.length + '</span></button>' +
      '</div>' +
      '<div class="toolbar"><input id="hsSearch" name="q" type="search" placeholder="搜索话题 / 来源…" autocomplete="off" spellcheck="false" aria-label="搜索话题或来源">' +
      (tab === 'clusters' ? '<div class="fchips" id="hsFilters">' + filters.map((f) => '<button class="fchip ' + (filter === f[0] ? 'on' : '') + '" data-filter="' + f[0] + '">' + f[1] + '</button>').join('') + '</div>' : '') +
      '</div><div id="hsBody"></div>';

    $$('#hsTabs button').forEach((b) => b.addEventListener('click', () => { location.hash = '#/hotspots?tab=' + b.dataset.tab; }));
    const search = $('#hsSearch');
    search.addEventListener('input', () => { state.hs.q = search.value; state.hs.limit = 60; renderHsBody(); });
    const fl = $('#hsFilters');
    if (fl) $$('.fchip', fl).forEach((b) => b.addEventListener('click', () => {
      location.hash = '#/hotspots?tab=clusters&filter=' + b.dataset.filter;
    }));
    renderHsBody();
  }

  // ------------------------------------------------------------------ crypto
  async function refreshLive(sym) {
    if (!/^[A-Z0-9]+$/.test(sym)) return;
    try {
      const ok = (r) => (r.ok ? r.json() : Promise.reject(new Error('http ' + r.status)));
      const [tj, fj, oj] = await Promise.all([
        fetch('https://www.okx.com/api/v5/market/ticker?instId=' + sym + '-USDT', { cache: 'no-store' }).then(ok),
        fetch('https://www.okx.com/api/v5/public/funding-rate?instId=' + sym + '-USDT-SWAP', { cache: 'no-store' }).then(ok).catch(() => null),
        fetch('https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=' + sym + '-USDT-SWAP', { cache: 'no-store' }).then(ok).catch(() => null),
      ]);
      if (!tj || String(tj.code) !== '0' || !tj.data || !tj.data[0]) return;
      const t = tj.data[0];
      const price = num(t.last), open24 = num(t.open24h);
      if (price === null) return;
      const chg = open24 ? (price / open24 - 1) * 100 : null;
      const prev = state.live[sym] || {};
      const patch = {
        price: price, chg24h_pct: chg,
        high24h: num(t.high24h), low24h: num(t.low24h), vol24h_base: num(t.vol24h),
        fetched_at: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        src: 'live',
      };
      if (fj && String(fj.code) === '0' && fj.data && fj.data[0]) {
        const fr = num(fj.data[0].fundingRate);
        if (fr !== null) { patch.funding_rate_pct = fr * 100; patch.funding_annual_pct = fr * 3 * 365 * 100; }
        const ft = num(fj.data[0].fundingTime);
        if (ft) {
          const d = new Date(ft);
          patch.next_funding = String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        }
      }
      if (oj && String(oj.code) === '0' && oj.data && oj.data[0]) {
        const oiCcy = num(oj.data[0].oiCcy);
        if (oiCcy !== null) patch.oi_usd_yi = (oiCcy * price) / 1e8;
      }
      state.live[sym] = Object.assign({}, prev, patch);
      applyLiveToDom(sym);
    } catch (e) { /* blocked / offline: keep baked snapshot */ }
  }

  function applyLiveToDom(sym) {
    const o = state.live[sym];
    if (!o) return;
    const pe = $('#livePrice');
    if (!pe || pe.dataset.sym !== sym) return;
    pe.textContent = fmtPrice(o.price);
    const set = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
    const ce = $('#liveChg');
    if (ce) { ce.textContent = fmtPct(o.chg24h_pct); ce.className = 'chg ' + clsUp(o.chg24h_pct); }
    const fe = $('#liveFunding');
    if (fe && isNum(o.funding_annual_pct)) fe.textContent = fmtPct(o.funding_annual_pct);
    set('#liveHigh', fmtPrice(o.high24h));
    set('#liveLow', fmtPrice(o.low24h));
    set('#liveVol', isNum(o.vol24h_base) ? fmtCompact(o.vol24h_base) + ' ' + sym : '—');
    set('#liveOI', isNum(o.oi_usd_yi) ? fmtNum(o.oi_usd_yi, 2) + ' 亿$' : '—');
    if (o.next_funding) set('#liveNext', o.next_funding);
    const te = $('#liveTag');
    if (te) te.textContent = '实时 · ' + (o.fetched_at || '');
    $$('[data-tab-px="' + sym + '"]').forEach((el) => { el.textContent = fmtPrice(o.price); });
    $$('[data-tab-chg="' + sym + '"]').forEach((el) => { el.textContent = fmtPct(o.chg24h_pct); el.className = clsUp(o.chg24h_pct); });
  }

  function planTile(k, v, cls, price) {
    const d = planDist(v, price);
    return '<div class="plan ' + cls + '"><div class="k">' + k + '</div><div class="v">' + esc(v || '—') + '</div><div class="d">' + esc(d || '') + '</div></div>';
  }

  function cryptoHTML(idx, c, rec, isHistory) {
    const p = rec.payload || {};
    const dash = p.dashboard || {};
    const cc = dash.core_conclusion || {};
    const intel = dash.intelligence || {};
    const dp = dash.data_perspective || {};
    const bp = dash.battle_plan || {};
    const ts = dp.trend_status || {};
    const pp = dp.price_position || {};
    const va = dp.volume_analysis || {};
    const sniper = bp.sniper_points || {};
    const strat = bp.position_strategy || {};
    const live = isHistory ? null : (state.live[c.symbol] || null);
    const price = live && isNum(live.price) ? num(live.price) : num(pp.current_price);
    const chg = live ? num(live.chg24h_pct) : null;
    const score = num(p.sentiment_score);
    const liveTag = live ? ('快照价 · ' + esc(live.fetched_at || rec.date)) : ('报告价 · ' + esc(rec.date));

    const coinTabs = '<div class="coin-tabs">' + idx.coins.map((x) => {
      const lp = x.latest && x.latest.payload ? x.latest.payload : {};
      const lv = state.live[x.symbol] || {};
      const px = isNum(lv.price) ? num(lv.price) : num(lp.dashboard && lp.dashboard.data_perspective && lp.dashboard.data_perspective.price_position && lp.dashboard.data_perspective.price_position.current_price);
      const ch = isNum(lv.chg24h_pct) ? num(lv.chg24h_pct) : null;
      return '<a class="coin-tab ' + (x.symbol === c.symbol ? 'on' : '') + '" href="#/crypto/' + esc(x.symbol) + '">' +
        '<span class="ct-ico">' + esc(x.icon) + '</span>' +
        '<span class="ct-main"><b>' + esc(x.symbol) + '</b><small>' + esc(x.zh) + '</small></span>' +
        '<span class="ct-px"><b data-tab-px="' + esc(x.symbol) + '">' + fmtPrice(px) + '</b><small data-tab-chg="' + esc(x.symbol) + '" class="' + clsUp(ch) + '">' + fmtPct(ch) + '</small></span></a>';
    }).join('') + '</div>';

    const dateSel = '<select id="dateSel" title="切换报告日期" aria-label="切换报告日期">' + (c.dates || []).map((d) => {
      const label = d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + (d === c.latest.date ? ' · 最新' : '');
      return '<option value="' + esc(d) + '"' + (d === rec.date ? ' selected' : '') + '>' + label + '</option>';
    }).join('') + '</select>';

    const priceHero =
      '<section class="bp price-hero">' +
      '<div><div class="ph-coin"><span class="ct-ico">' + esc(c.icon) + '</span><div><b>' + esc(c.zh) + ' · ' + esc(c.symbol) + '</b><span>' + esc(c.inst) + ' · OKX 现货 / 永续</span></div></div>' +
      '<div class="ph-price"><span id="livePrice" data-sym="' + esc(c.symbol) + '">' + fmtPrice(price) + '</span><small>USDT</small></div>' +
      '<div class="ph-chg"><span id="liveChg" class="chg ' + clsUp(chg) + '">' + fmtPct(chg) + '</span><span class="muted">24h</span><span class="src-tag" id="liveTag">' + liveTag + '</span></div></div>' +
      '<div class="ph-stats">' +
      '<div class="pstat"><div class="k">24h 最高</div><div class="v" id="liveHigh">' + fmtPrice(live && live.high24h) + '</div></div>' +
      '<div class="pstat"><div class="k">24h 最低</div><div class="v" id="liveLow">' + fmtPrice(live && live.low24h) + '</div></div>' +
      '<div class="pstat"><div class="k">24h 成交量</div><div class="v" id="liveVol">' + (live && isNum(live.vol24h_base) ? fmtCompact(live.vol24h_base) + ' ' + esc(c.symbol) : '—') + '</div></div>' +
      '<div class="pstat"><div class="k">资金费率 · 年化</div><div class="v" id="liveFunding">' + (live && isNum(live.funding_annual_pct) ? fmtPct(live.funding_annual_pct) : '—') + '</div></div>' +
      '<div class="pstat"><div class="k">持仓量 OI</div><div class="v" id="liveOI">' + (live && isNum(live.oi_usd_yi) ? fmtNum(live.oi_usd_yi, 2) + ' 亿$' : '—') + '</div></div>' +
      '<div class="pstat"><div class="k">下次结算</div><div class="v" id="liveNext">' + esc((live && live.next_funding) || '—') + '</div></div>' +
      '</div></section>';

    const decision =
      '<section class="bp">' +
      '<div class="dec-head"><div class="dec-tags">' +
      '<span class="advice ' + adviceCls(p.operation_advice) + '">' + esc(p.operation_advice || '—') + '</span>' +
      '<span class="pill">' + esc(p.trend_prediction || '—') + '</span>' +
      '<span class="pill">置信度 ' + esc(p.confidence_level || '—') + '</span></div>' +
      '<span class="muted small">决策 ' + esc(p.decision_type || '—') + ' / ' + esc(p.action || '—') + '</span></div>' +
      (score !== null ? '<div class="score-row"><span>情绪评分</span><div class="score-bar"><i style="width:' + clamp(score, 0, 100) + '%"></i></div><b>' + score + '</b><span>/ 100</span></div>' : '') +
      '<blockquote class="one-sentence">' + esc(cc.one_sentence || p.analysis_summary || '—') + '</blockquote>' +
      '<div class="pos-grid">' +
      '<div class="pos"><span>空仓者</span><p>' + esc((cc.position_advice && cc.position_advice.no_position) || '—') + '</p></div>' +
      '<div class="pos"><span>持仓者</span><p>' + esc((cc.position_advice && cc.position_advice.has_position) || '—') + '</p></div>' +
      '</div>' +
      '<div class="muted small">时效性：' + esc(cc.time_sensitivity || '—') + ' · 以上为 LLM 基于公开数据的分析，不构成投资建议</div>' +
      '</section>';

    const checklist = bp.action_checklist || [];
    const battle =
      '<section class="bp"><h2>作战计划</h2>' +
      '<div class="plan-grid">' + planTile('理想买入', sniper.ideal_buy, 'buy', price) + planTile('次选买入', sniper.secondary_buy, 'buy', price) +
      planTile('止损', sniper.stop_loss, 'stop', price) + planTile('止盈', sniper.take_profit, 'tp', price) + '</div>' +
      '<div class="kv">' +
      '<div class="row"><span>建议仓位</span><p><b>' + esc(strat.suggested_position || '—') + '</b></p></div>' +
      '<div class="row"><span>入场计划</span><p>' + esc(strat.entry_plan || '—') + '</p></div>' +
      '<div class="row"><span>风控</span><p>' + esc(strat.risk_control || '—') + '</p></div>' +
      '</div>' +
      (checklist.length ? '<div class="acc-list" style="margin-top:12px"><details class="acc"><summary>操作检查清单（' + checklist.length + ' 项）</summary><div class="acc-body">' + checklist.map((x) => '<p>' + esc(x) + '</p>').join('') + '</div></details></div>' : '') +
      '</section>';

    const dpCard =
      '<section class="bp"><h2>数据透视</h2>' +
      '<div class="dp-grid">' +
      '<div class="dp-item"><div class="k">趋势强度</div><b>' + (isNum(ts.trend_score) ? esc(ts.trend_score) : '—') + '</b><small>/100</small><p>' + (ts.is_bullish === true ? '多头排列' : ts.is_bullish === false ? '非多头排列' : '') + '</p></div>' +
      '<div class="dp-item"><div class="k">量比</div><b>' + (isNum(va.volume_ratio) ? fmtNum(va.volume_ratio, 2) : '—') + '</b><p>' + esc(va.volume_meaning || '') + '</p></div>' +
      '<div class="dp-item"><div class="k">支撑位</div><b>' + fmtPrice(pp.support_level) + '</b><p>' + esc(distText(pp.support_level, price)) + '</p></div>' +
      '<div class="dp-item"><div class="k">压力位</div><b>' + fmtPrice(pp.resistance_level) + '</b><p>' + esc(distText(pp.resistance_level, price)) + '</p></div>' +
      '</div>' +
      (ts.ma_alignment ? '<p class="ma-line"><b>均线排列：</b>' + esc(ts.ma_alignment) + '</p>' : '') +
      (pp.bias_status ? '<p class="ma-line"><b>乖离状态：</b>' + esc(pp.bias_status) + '</p>' : '') +
      (va.volume_status ? '<p class="ma-line"><b>量能：</b>' + esc(va.volume_status) + '</p>' : '') +
      '</section>';

    const deep = [
      ['趋势分析', p.trend_analysis], ['短期展望', p.short_term_outlook], ['中期展望', p.medium_term_outlook],
      ['技术面', p.technical_analysis], ['均线系统', p.ma_analysis], ['量能分析', p.volume_analysis],
      ['K 线形态', p.pattern_analysis], ['市场情绪', p.market_sentiment], ['风险提示', p.risk_warning], ['买入理由', p.buy_reason],
    ].filter((x) => x[1]);
    const deepCard = deep.length
      ? '<section class="bp"><h2>深度分析</h2><div class="acc-list">' + deep.map((x, i) =>
        '<details class="acc"' + (i === 0 ? ' open' : '') + '><summary>' + esc(x[0]) + '</summary><div class="acc-body"><p>' + esc(x[1]) + '</p></div></details>').join('') + '</div></section>'
      : '';

    const kps = splitPoints(p.key_points);
    const risks = intel.risk_alerts || [];
    const goods = intel.positive_catalysts || [];
    const rightCol =
      (kps.length ? '<section class="bp"><h2>关键要点</h2><ul class="kp-list">' + kps.map((s, i) => '<li><span class="n">' + (i + 1) + '</span><span>' + esc(s) + '</span></li>').join('') + '</ul></section>' : '') +
      (risks.length ? '<section class="bp"><h2>风险警报</h2><ul class="kp-list risk">' + risks.map((s, i) => '<li><span class="n">!</span><span>' + esc(s) + '</span></li>').join('') + '</ul></section>' : '') +
      (goods.length ? '<section class="bp"><h2>利好催化</h2><ul class="kp-list good">' + goods.map((s, i) => '<li><span class="n">+</span><span>' + esc(s) + '</span></li>').join('') + '</ul></section>' : '') +
      (intel.sentiment_summary ? '<section class="bp"><h2>舆情摘要</h2><p class="ma-line">' + esc(intel.sentiment_summary) + '</p>' +
        (intel.earnings_outlook ? '<p class="ma-line" style="margin-top:10px"><b>基本面 / 宏观参考：</b>' + esc(intel.earnings_outlook) + '</p>' : '') + '</section>' : '') +
      (rec.md ? '<section class="bp"><details class="acc plain"><summary>LLM 报告原文（Markdown）</summary><div class="acc-body"><pre class="md-raw">' + esc(rec.md) + '</pre></div></details></section>' : '');

    return '<section class="page-head"><div class="crypto-head">' +
      '<div><h1>加密看板</h1><p>BTC / ETH / SOL 等 ' + idx.coins.length + ' 币的 AI 决策报告 · OKX 实时行情 · OpenBB 跨市场数据</p></div>' +
      '<div class="report-meta"><span>报告 ' + esc(rec.date) + ' · 生成于 ' + esc(rec.mtime) + '</span>' + dateSel + '</div>' +
      '</div></section>' +
      '<div class="board crypto-board">' + coinTabs +
      '<div class="crypto-grid">' +
      '<div class="col">' + priceHero + decision + battle + dpCard + deepCard + '</div>' +
      '<div class="col">' + rightCol + '</div>' +
      '</div></div>' + openbbSection(idx.openbb);
  }

  async function viewCrypto(app, r) {
    const [idx] = await Promise.all([getJSON('data/crypto/index.json'), loadLive()]);
    const coins = idx.coins || [];
    if (!coins.length) { app.innerHTML = '<div class="empty">暂无加密看板数据</div>'; return; }
    let sym = String(r.seg[1] || '').toUpperCase();
    if (!sym) { try { sym = (localStorage.getItem('portal_coin') || 'BTC').toUpperCase(); } catch (e) { sym = 'BTC'; } }
    if (!coins.some((c) => c.symbol === sym)) sym = coins[0].symbol;
    const c = coins.find((x) => x.symbol === sym);
    let date = r.seg[2] || null;
    if (date && !/^\d{8}$/.test(date)) date = null;
    let rec = c.latest;
    let isHistory = false;
    if (date && date !== c.latest.date) {
      try { rec = await getJSON('data/crypto/reports/' + sym + '_' + date + '.json'); isHistory = true; }
      catch (e) { rec = c.latest; date = null; isHistory = false; }
    }
    try { localStorage.setItem('portal_coin', sym); } catch (e) { /* ignore */ }

    app.innerHTML = cryptoHTML(idx, c, rec, isHistory);

    const sel = $('#dateSel');
    if (sel) sel.addEventListener('change', () => {
      location.hash = sel.value === c.latest.date ? '#/crypto/' + sym : '#/crypto/' + sym + '/' + sel.value;
    });

    if (!isHistory) {
      refreshLive(sym);
      state.liveTimer = setInterval(() => refreshLive(sym), 20000);
    }
  }

  // ------------------------------------------------------------------ boot
  window.addEventListener('hashchange', render);
  const skip = $('#skipLink');
  if (skip) skip.addEventListener('click', (e) => {
    e.preventDefault();
    const m = $('#app');
    if (m) { m.setAttribute('tabindex', '-1'); m.focus(); }
  });
  loadTopMeta();
  render();
})();
