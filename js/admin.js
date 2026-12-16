/*!
 * KittyDark Hub · admin.js
 * Supabase Auth 登录 / 访客数据看板（Chart.js）/ 全模块增删改查
 * 依赖：app.js（KD.util / KD.sb / KD.state / KD.toast / KD.confirm / KD.reloadData）
 * 安全：仅使用 Publishable(anon) Key + 管理员真实登录态，所有写操作由 Supabase RLS 兜底校验
 */
(function () {
  'use strict';

  const KD = window.KD;
  if (!KD || !KD.util) {
    console.error('[KittyDark] admin.js 必须在 app.js 之后加载');
    return;
  }
  const { $, $$, esc, safeUrl, normalizeLink, hostOf, withTimeout, sortByOrder, daysUntil, pad2, todayStr } = KD.util;

  const Admin = (KD.Admin = {});
  let session = null;
  let inited = false;
  let currentTab = 'dashboard';
  const charts = { trend: null, device: null };
  let lastStats = null;
  let dashToken = 0;
  let adminAudios = [];
  let audiosLoaded = false;
  let bmFilter = 'all';
  let previewAudio = null;
  let acting = false;

  const drawer = () => $('#vaultDrawer');
  const gate = () => $('#vaultGate');
  const panel = () => $('#vaultPanel');
  const sb = () => KD.sb;

  const TABLES = { category: 'categories', bookmark: 'bookmarks', countdown: 'countdowns', quote: 'quotes', audio: 'audios' };
  const LABELS = { category: '分类', bookmark: '书签', countdown: '倒数日', quote: '语录', audio: '音频' };

  /* =========================================================================
   * 1. 通用辅助
   * ======================================================================= */
  function errText(e) {
    const m = String((e && (e.message || e.error_description || e.details || e.hint)) || e || '未知错误');
    if (/JWT|expired|invalid token|refresh_token/i.test(m)) return '登录已过期，请重新登录';
    if (/row-level security|permission denied|42501|violates row/i.test(m)) return '权限不足（被 RLS 策略拒绝）';
    if (/foreign key|23503/i.test(m)) return '存在关联数据，无法完成操作';
    if (/duplicate key|23505/i.test(m)) return '数据重复，请检查后重试';
    if (/timeout/i.test(m)) return '网络超时，请稍后重试';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return '网络连接失败，请检查网络';
    return m;
  }

  /** 统一执行写操作：超时、错误映射、影响行数校验（防止 RLS 静默拒绝）、Toast 反馈 */
  async function exec(builder, okMsg, expectRows) {
    try {
      const r = await withTimeout(builder, 12000);
      if (r && r.error) throw r.error;
      const data = r ? r.data : null;
      if (expectRows && Array.isArray(data) && data.length === 0) {
        throw new Error('没有任何数据被写入，可能是登录已过期或 RLS 权限不足');
      }
      if (okMsg) KD.toast(okMsg, 'success');
      return { ok: true, data };
    } catch (e) {
      console.warn('[KittyDark] 操作失败', e);
      KD.toast('操作失败：' + errText(e), 'error', 4200);
      return { ok: false, error: e };
    }
  }

  function formVals(f) {
    const o = {};
    Array.from(f.elements).forEach((el) => {
      if (!el.name) return;
      o[el.name] = el.type === 'checkbox' ? el.checked : String(el.value == null ? '' : el.value);
    });
    return o;
  }

  function toInt(v, def) {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : def;
  }

  function nextOrder(list) {
    const max = (list || []).reduce((m, x) => Math.max(m, Number(x.sort_order) || 0), 0);
    return max + 10;
  }

  function setFormBusy(f, busy) {
    const btn = f.querySelector('button[type="submit"]');
    if (!btn) return;
    btn.disabled = busy;
    btn.classList.toggle('is-loading', busy);
  }

  function requireSession() {
    if (!KD.sb) {
      KD.toast('云端连接未就绪', 'error');
      return false;
    }
    if (!session) {
      KD.toast('登录状态已失效，请重新登录', 'error');
      KD.closeLayer(drawer());
      setTimeout(openGate, 320);
      return false;
    }
    return true;
  }

  function field(name, label, type, value, o) {
    o = o || {};
    return '<label class="v-field' + (o.span2 ? ' v-span-2' : '') + '"><span class="v-label">' + esc(label) +
      (o.required ? ' <i>*</i>' : '') + '</span><input name="' + name + '" type="' + type + '" value="' +
      esc(value == null ? '' : value) + '"' + (o.required ? ' required' : '') +
      (o.max ? ' maxlength="' + o.max + '"' : '') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') +
      (o.inputmode ? ' inputmode="' + o.inputmode + '"' : '') + (o.step ? ' step="' + o.step + '"' : '') +
      ' autocomplete="off"></label>';
  }

  function switchField(name, label, checked, span2) {
    return '<label class="v-switch' + (span2 ? ' v-span-2' : '') + '"><input type="checkbox" name="' + name + '"' +
      (checked ? ' checked' : '') + '><span class="v-switch-ui" aria-hidden="true"></span><span class="v-switch-text">' +
      esc(label) + '</span></label>';
  }

  function mini(act, type, id, text, title, disabled, variant) {
    return '<button type="button" class="v-mini' + (variant ? ' v-mini-' + variant : '') + '" data-act="' + act +
      '" data-type="' + type + '" data-id="' + esc(id) + '" title="' + esc(title) + '" aria-label="' + esc(title) + '"' +
      (disabled ? ' disabled' : '') + '>' + text + '</button>';
  }

  function icoHTML(icon, def) {
    const v = String(icon == null ? '' : icon).trim();
    if (!v) return esc(def || '📁');
    if (/^https?:\/\//i.test(v)) return '<img class="v-ico-img v-prev-img" src="' + esc(v) + '" alt="" referrerpolicy="no-referrer">';
    return esc(v);
  }

  function formActions(type, addLabel) {
    return '<div class="v-actions">' +
      '<button type="button" class="v-btn v-btn-ghost" data-act="cancel" data-type="' + type + '" hidden>取消编辑</button>' +
      '<button type="submit" class="v-btn v-btn-primary" data-label-add="' + esc(addLabel) + '">' + esc(addLabel) + '</button></div>';
  }

  /* =========================================================================
   * 2. 鉴权
   * ======================================================================= */
  function updateWho() {
    const who = $('#vaultWho');
    if (who) who.textContent = session && session.user ? '已登录：' + (session.user.email || session.user.id) : '未登录';
  }

  function showGateMsg(text) {
    const msg = $('#vaultLoginMsg');
    if (msg) msg.textContent = text;
    const card = $('#vaultGate .kd-modal-card');
    if (card) {
      card.classList.remove('shake');
      void card.offsetWidth;
      card.classList.add('shake');
    }
  }

  function loginErrText(err) {
    const m = String((err && err.message) || '');
    if (/invalid login credentials/i.test(m)) return '邮箱或密码不正确，请再试一次 💔';
    if (/email not confirmed/i.test(m)) return '该邮箱尚未完成验证';
    if (/rate limit|too many/i.test(m)) return '尝试过于频繁，请稍后再试';
    if (/timeout/i.test(m)) return '网络超时，请检查网络后重试';
    if (/fetch|network/i.test(m)) return '网络连接失败，请检查网络';
    return '登录失败：' + (m || '未知错误');
  }

  function openGate() {
    const msg = $('#vaultLoginMsg');
    if (msg) msg.textContent = '';
    const pw = $('#vaultPassword');
    if (pw) { pw.value = ''; pw.type = 'password'; }
    KD.openLayer(gate());
  }

  async function onLogin(e) {
    e.preventDefault();
    if (!KD.sb) { showGateMsg('云端连接未就绪，请刷新页面后重试'); return; }
    const email = $('#vaultEmail').value.trim();
    const password = $('#vaultPassword').value;
    const btn = $('#vaultLoginBtn');
    $('#vaultLoginMsg').textContent = '';
    if (!email || !password) { showGateMsg('请填写邮箱和密码'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showGateMsg('邮箱格式不正确'); return; }

    btn.disabled = true;
    btn.classList.add('is-loading');
    btn.textContent = '验证中…';
    try {
      const { data, error } = await withTimeout(KD.sb.auth.signInWithPassword({ email, password }), 15000);
      if (error) throw error;
      session = data.session;
      updateWho();
      $('#vaultPassword').value = '';
      KD.closeLayer(gate());
      KD.toast('欢迎回来，站长大人 🎀', 'success');
      setTimeout(openDrawer, 260);
    } catch (err) {
      showGateMsg(loginErrText(err));
    } finally {
      btn.disabled = false;
      btn.classList.remove('is-loading');
      btn.textContent = '登录';
    }
  }

  async function onLogout() {
    if (!KD.sb) return;
    const btn = $('#vaultLogout');
    btn.disabled = true;
    try {
      const { error } = await withTimeout(KD.sb.auth.signOut(), 10000);
      if (error) throw error;
    } catch (e) {
      console.warn('[KittyDark] 退出登录异常（本地登录态仍会清除）', e);
      try { await KD.sb.auth.signOut({ scope: 'local' }); } catch (_) { /* ignore */ }
    } finally {
      btn.disabled = false;
    }
    session = null;
    updateWho();
    KD.closeLayer(drawer());
    KD.toast('已安全退出，期待下次见 🖤', 'success');
  }

  function openDrawer() {
    updateWho();
    KD.openLayer(drawer());
    switchTab(currentTab);
  }

  Admin.init = async function () {
    if (inited) return;
    inited = true;
    bindStatic();
    if (!KD.sb) return;
    try {
      const { data } = await KD.sb.auth.getSession();
      session = (data && data.session) || null;
    } catch (_) {
      session = null;
    }
    updateWho();
    KD.sb.auth.onAuthStateChange((event, s) => {
      session = s || null;
      updateWho();
      if (event === 'SIGNED_OUT' && KD.isLayerOpen(drawer())) KD.closeLayer(drawer());
    });
  };

  /** 暗门入口：已登录直接打开后台，否则弹出登录框 */
  Admin.open = async function () {
    if (!KD.sb) {
      KD.toast('云端连接未就绪，请检查网络后刷新页面', 'error');
      return;
    }
    if (KD.isLayerOpen(drawer()) || KD.isLayerOpen(gate())) return;
    if (!session) {
      try {
        const { data } = await KD.sb.auth.getSession();
        session = (data && data.session) || null;
      } catch (_) { session = null; }
    }
    if (session) openDrawer();
    else openGate();
  };

  /* =========================================================================
   * 3. 事件绑定
   * ======================================================================= */
  function bindStatic() {
    const loginForm = $('#vaultLoginForm');
    if (!loginForm) return;
    loginForm.addEventListener('submit', onLogin);
    $('#vaultPwEye').addEventListener('click', () => {
      const pw = $('#vaultPassword');
      pw.type = pw.type === 'password' ? 'text' : 'password';
      $('#vaultPwEye').setAttribute('aria-label', pw.type === 'password' ? '显示密码' : '隐藏密码');
    });
    $('#vaultLogout').addEventListener('click', onLogout);
    $('#vaultRefresh').addEventListener('click', async () => {
      const btn = $('#vaultRefresh');
      btn.disabled = true;
      btn.classList.add('is-loading');
      try {
        await KD.reloadData();
        if (currentTab === 'audios') await loadAdminAudios();
        renderTab(currentTab);
        KD.toast('数据已刷新 ✨', 'info');
      } finally {
        btn.disabled = false;
        btn.classList.remove('is-loading');
      }
    });
    $('#vaultTabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (b) switchTab(b.dataset.tab);
    });

    const p = panel();
    p.addEventListener('submit', onSubmit);
    p.addEventListener('click', onAction);
    p.addEventListener('change', onChange);
    p.addEventListener('input', onInput);
    p.addEventListener('error', (e) => {
      const t = e.target;
      if (t && t.classList && t.classList.contains('v-prev-img')) t.hidden = true;
    }, true);
    p.addEventListener('load', (e) => {
      const t = e.target;
      if (t && t.classList && t.classList.contains('v-prev-img')) t.hidden = false;
    }, true);

    drawer().addEventListener('kd:closed', () => {
      destroyCharts();
      stopPreview();
      dashToken++;
    });
    document.addEventListener('kd:themechange', () => {
      if (KD.isLayerOpen(drawer()) && currentTab === 'dashboard' && lastStats) paintCharts(lastStats);
    });
  }

  function switchTab(key) {
    currentTab = key;
    $$('#vaultTabs .vault-tab').forEach((b) => {
      const on = b.dataset.tab === key;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) {
        try { b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); } catch (_) { /* ignore */ }
      }
    });
    destroyCharts();
    stopPreview();
    renderTab(key, { fetch: true });
    panel().scrollTop = 0;
  }

  function renderTab(key, opts) {
    opts = opts || {};
    const p = panel();
    destroyCharts();
    switch (key) {
      case 'dashboard':
        p.innerHTML = tplDashboard();
        loadDashboard();
        break;
      case 'settings':
        p.innerHTML = tplSettings();
        break;
      case 'bookmarks':
        p.innerHTML = tplBookmarks();
        postBookmarks();
        KD.armIcons(p);
        break;
      case 'countdowns':
        p.innerHTML = tplCountdowns();
        break;
      case 'quotes':
        p.innerHTML = tplQuotes();
        break;
      case 'audios':
        p.innerHTML = tplAudios();
        if (opts.fetch || !audiosLoaded) {
          loadAdminAudios().then(() => {
            if (currentTab === 'audios') {
              const ul = $('#audioList', p);
              if (ul) ul.innerHTML = audioItems();
              const c = $('#audioCount', p);
              if (c) c.textContent = '共 ' + adminAudios.length + ' 首自定义音频';
            }
          });
        }
        break;
      default:
        p.innerHTML = '';
    }
  }

  async function afterChange(opts) {
    opts = opts || {};
    await KD.reloadData();
    if (opts.audios) await loadAdminAudios();
    renderTab(currentTab);
  }

  /* =========================================================================
   * 4. 数据看板
   * ======================================================================= */
  function tplDashboard() {
    const stat = (id, label, ico, sub) =>
      '<div class="stat-card"><span class="stat-ico" aria-hidden="true">' + ico + '</span><span class="stat-label">' + label +
      '</span><b class="stat-num" id="' + id + '">—</b><small>' + sub + '</small></div>';
    return '<div class="dash">' +
      '<div class="dash-head"><div><h3>📊 访客数据看板</h3><p id="dashUpdated">正在统计数据…</p></div>' +
      '<button type="button" class="v-btn v-btn-ghost v-btn-sm" data-act="refresh-dash">⟳ 重新统计</button></div>' +
      '<div class="stat-grid">' +
      stat('stTotal', '总访问量 PV', '👀', '全部历史访问记录') +
      stat('stToday', '今日新增访问', '🌸', '今日 00:00 起的 PV') +
      stat('stUvToday', '今日独立访客 UV', '🎀', '按 visitor_hash 单日去重') +
      stat('stUv24', '24 小时 UV', '⏱️', '近 24 小时滚动去重') +
      '</div>' +
      '<div class="chart-grid">' +
      '<div class="chart-card"><h4>📈 近 7 天访问趋势</h4><div class="chart-box" id="boxTrend"><canvas id="chTrend"></canvas></div></div>' +
      '<div class="chart-card"><h4>💻 PC 端 vs 📱 手机端</h4><div class="chart-box" id="boxDevice"><canvas id="chDevice"></canvas></div></div>' +
      '</div>' +
      '<div class="chart-card"><h4>🔥 热门书签点击排行 Top 5</h4><ol class="top-list" id="topList"><li class="v-empty">加载中…</li></ol></div>' +
      '</div>';
  }

  async function countOf(builder) {
    const r = await withTimeout(builder, 12000);
    if (r && r.error) throw r.error;
    return (r && r.count) || 0;
  }

  /** 分页拉取（PostgREST 默认单次最多 1000 行） */
  async function fetchLogs(sinceISO) {
    const out = [];
    const size = 1000;
    for (let from = 0; from < 100000; from += size) {
      const r = await withTimeout(
        KD.sb.from('visit_logs').select('visitor_hash,device_type,visited_at')
          .gte('visited_at', sinceISO).order('visited_at', { ascending: true }).range(from, from + size - 1),
        15000
      );
      if (r.error) throw r.error;
      const rows = r.data || [];
      for (let i = 0; i < rows.length; i++) out.push(rows[i]);
      if (rows.length < size) break;
    }
    return out;
  }

  async function fetchStats() {
    const s = KD.sb;
    const now = new Date();
    const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const d7 = new Date(t0);
    d7.setDate(d7.getDate() - 6);
    const h24 = new Date(now.getTime() - 86400000);
    const head = () => s.from('visit_logs').select('id', { count: 'exact', head: true });

    const [total, pc, mobile, today, logs, topRes] = await Promise.all([
      countOf(head()),
      countOf(head().eq('device_type', 'pc')),
      countOf(head().eq('device_type', 'mobile')),
      countOf(head().gte('visited_at', t0.toISOString())),
      fetchLogs(d7.toISOString()),
      withTimeout(s.from('bookmarks').select('id,title,url,click_count').order('click_count', { ascending: false }).limit(5), 12000)
    ]);
    if (topRes.error) throw topRes.error;

    const buckets = [];
    const labels = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(d7);
      d.setDate(d7.getDate() + i);
      labels.push(pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()));
      buckets.push({ key: todayStr(d), pv: 0, set: new Set() });
    }
    const index = new Map(buckets.map((b, i) => [b.key, i]));
    const uvToday = new Set();
    const uv24 = new Set();
    logs.forEach((l) => {
      const d = new Date(l.visited_at);
      if (isNaN(d.getTime())) return;
      const bi = index.get(todayStr(d));
      if (bi != null) {
        buckets[bi].pv++;
        buckets[bi].set.add(l.visitor_hash);
      }
      if (d >= t0) uvToday.add(l.visitor_hash);
      if (d >= h24) uv24.add(l.visitor_hash);
    });

    return {
      total, pc, mobile, today,
      uvToday: uvToday.size,
      uv24: uv24.size,
      labels,
      pv7: buckets.map((b) => b.pv),
      uv7: buckets.map((b) => b.set.size),
      top: topRes.data || [],
      at: new Date()
    };
  }

  async function loadDashboard() {
    const my = ++dashToken;
    const upd = $('#dashUpdated');
    if (upd) upd.textContent = '正在统计数据…';
    try {
      const st = await fetchStats();
      if (my !== dashToken || currentTab !== 'dashboard') return;
      lastStats = st;
      paintStats(st);
    } catch (e) {
      if (my !== dashToken || currentTab !== 'dashboard') return;
      const p = panel();
      const d = $('.dash', p);
      if (d) {
        d.insertAdjacentHTML('afterbegin', '<div class="v-error">看板数据加载失败：' + esc(errText(e)) +
          '<br><small>请确认 visit_logs 已为登录用户开放 SELECT 权限。</small></div>');
      }
      if (upd) upd.textContent = '统计失败';
    }
  }

  function countUp(el, to) {
    if (!el) return;
    const dur = 700;
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString('zh-CN');
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function paintStats(st) {
    countUp($('#stTotal'), st.total);
    countUp($('#stToday'), st.today);
    countUp($('#stUvToday'), st.uvToday);
    countUp($('#stUv24'), st.uv24);
    const upd = $('#dashUpdated');
    if (upd) upd.textContent = '更新于 ' + pad2(st.at.getHours()) + ':' + pad2(st.at.getMinutes()) + ':' + pad2(st.at.getSeconds());

    const ol = $('#topList');
    if (ol) {
      const top = st.top.filter((b) => (Number(b.click_count) || 0) > 0);
      if (!top.length) {
        ol.innerHTML = '<li class="v-empty">还没有书签被点击过～</li>';
      } else {
        const max = Math.max(1, ...top.map((b) => Number(b.click_count) || 0));
        ol.innerHTML = top.map((b, i) => {
          const c = Number(b.click_count) || 0;
          return '<li class="top-item"><span class="top-rank r' + (i + 1) + '">' + (i + 1) + '</span>' +
            '<div class="top-main"><div class="top-line"><b title="' + esc(b.url) + '">' + esc(b.title || hostOf(normalizeLink(b.url)) || '未命名') +
            '</b><span>' + c.toLocaleString('zh-CN') + ' 次</span></div>' +
            '<div class="top-bar"><i style="width:0%" data-w="' + Math.max(4, Math.round((c / max) * 100)) + '"></i></div></div></li>';
        }).join('');
        requestAnimationFrame(() => requestAnimationFrame(() => {
          $$('.top-bar i', ol).forEach((i) => { i.style.width = i.dataset.w + '%'; });
        }));
      }
    }
    paintCharts(st);
  }

  function cssVar(name, fb) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fb;
  }

  function hexA(hex, a) {
    const h = String(hex || '').replace('#', '').trim();
    if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(h)) return hex;
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(full, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function destroyCharts() {
    Object.keys(charts).forEach((k) => {
      if (charts[k]) {
        try { charts[k].destroy(); } catch (_) { /* ignore */ }
        charts[k] = null;
      }
    });
  }

  const glowPlugin = {
    id: 'kdGlow',
    beforeDatasetsDraw(chart) {
      const c = chart.ctx;
      c.save();
      c.shadowColor = cssVar('--pink', '#ff3fa4');
      c.shadowBlur = 14;
    },
    afterDatasetsDraw(chart) {
      chart.ctx.restore();
    }
  };

  const centerPlugin = {
    id: 'kdCenter',
    afterDraw(chart, args, opts) {
      if (!opts || !opts.text) return;
      const area = chart.chartArea;
      if (!area) return;
      const c = chart.ctx;
      const x = (area.left + area.right) / 2;
      const y = (area.top + area.bottom) / 2;
      c.save();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = opts.color || '#fff';
      c.font = '800 22px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      c.fillText(opts.text, x, y - 8);
      c.fillStyle = opts.subColor || '#c9a9c0';
      c.font = '12px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      c.fillText(opts.sub || '', x, y + 14);
      c.restore();
    }
  };

  /** 每次重绘前先 destroy 旧实例，避免画布重叠闪屏 */
  function paintCharts(st) {
    destroyCharts();
    const trendCanvas = $('#chTrend');
    const deviceCanvas = $('#chDevice');
    if (!trendCanvas || !deviceCanvas) return;
    if (!window.Chart) {
      $('#boxTrend').innerHTML = '<div class="chart-fallback">图表库加载失败<br>近 7 天 PV：' + esc(st.pv7.join(' / ')) + '</div>';
      $('#boxDevice').innerHTML = '<div class="chart-fallback">PC ' + st.pc + ' 次 · 手机 ' + st.mobile + ' 次</div>';
      return;
    }
    [trendCanvas, deviceCanvas].forEach((cv) => {
      const old = window.Chart.getChart ? window.Chart.getChart(cv) : null;
      if (old) old.destroy();
    });

    const pink = cssVar('--pink', '#ff3fa4');
    const violet = cssVar('--violet', '#a066ff');
    const text = cssVar('--text-2', '#dcbdd0');
    const textMain = cssVar('--text', '#fbeef6');
    const grid = cssVar('--chart-grid', 'rgba(255,182,217,.08)');
    const base = cssVar('--bg-base', '#0c0810');
    const font = { family: 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif' };
    const tooltip = {
      backgroundColor: 'rgba(20,10,26,.94)',
      borderColor: pink,
      borderWidth: 1,
      titleColor: '#fff',
      bodyColor: '#ffd6ec',
      padding: 10,
      cornerRadius: 10,
      displayColors: true
    };
    const areaGrad = (color, top) => (context) => {
      const chart = context.chart;
      const area = chart.chartArea;
      if (!area) return hexA(color, 0.15);
      const g = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
      g.addColorStop(0, hexA(color, top));
      g.addColorStop(1, hexA(color, 0));
      return g;
    };

    charts.trend = new window.Chart(trendCanvas, {
      type: 'line',
      data: {
        labels: st.labels,
        datasets: [
          {
            label: '访问量 PV',
            data: st.pv7,
            borderColor: pink,
            backgroundColor: areaGrad(pink, 0.38),
            fill: true,
            tension: 0.42,
            borderWidth: 3,
            pointRadius: 4,
            pointHoverRadius: 7,
            pointBackgroundColor: '#fff',
            pointBorderColor: pink,
            pointBorderWidth: 2
          },
          {
            label: '独立访客 UV',
            data: st.uv7,
            borderColor: violet,
            backgroundColor: areaGrad(violet, 0.18),
            fill: true,
            tension: 0.42,
            borderWidth: 2.5,
            borderDash: [6, 4],
            pointRadius: 3,
            pointHoverRadius: 6,
            pointBackgroundColor: violet
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        animation: { duration: 900, easing: 'easeOutQuart' },
        plugins: {
          legend: { labels: { color: text, usePointStyle: true, boxWidth: 8, font } },
          tooltip
        },
        scales: {
          x: { ticks: { color: text, font }, grid: { color: grid } },
          y: { beginAtZero: true, ticks: { color: text, precision: 0, font }, grid: { color: grid } }
        }
      },
      plugins: [glowPlugin]
    });

    const totalDev = st.pc + st.mobile;
    const mobilePct = totalDev ? Math.round((st.mobile / totalDev) * 100) : 0;
    charts.device = new window.Chart(deviceCanvas, {
      type: 'doughnut',
      data: {
        labels: ['PC 端', '手机端'],
        datasets: [{
          data: [st.pc, st.mobile],
          backgroundColor: [pink, violet],
          borderColor: base,
          borderWidth: 3,
          hoverOffset: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '70%',
        animation: { duration: 900, easing: 'easeOutQuart' },
        plugins: {
          legend: { position: 'bottom', labels: { color: text, usePointStyle: true, boxWidth: 8, font } },
          tooltip: Object.assign({}, tooltip, {
            callbacks: {
              label(ctx) {
                const v = Number(ctx.parsed) || 0;
                const pct = totalDev ? Math.round((v / totalDev) * 100) : 0;
                return ' ' + ctx.label + '：' + v.toLocaleString('zh-CN') + ' 次（' + pct + '%）';
              }
            }
          }),
          kdCenter: {
            text: totalDev ? mobilePct + '%' : '暂无数据',
            sub: totalDev ? '手机端占比' : '等待第一位访客',
            color: textMain,
            subColor: text
          }
        }
      },
      plugins: [glowPlugin, centerPlugin]
    });
  }

  /* =========================================================================
   * 5. 站点门面设置
   * ======================================================================= */
  function tplSettings() {
    const s = KD.state.settings || {};
    const av = safeUrl(s.avatar_url, true);
    const fav = safeUrl(s.favicon_url, true);
    return '<section class="v-card"><header class="v-card-head"><h3>🏠 站点门面设置</h3><p>保存后实时同步到前台页面</p></header>' +
      '<form id="fSettings" class="v-form" autocomplete="off" novalidate><div class="v-grid">' +
      field('site_name', '网站名称', 'text', s.site_name, { required: true, max: 60, ph: 'KittyDark Hub' }) +
      field('slogan', '副标题 / Slogan', 'text', s.slogan, { max: 120, ph: '一句甜酷的介绍' }) +
      field('avatar_url', '站长头像链接', 'text', s.avatar_url, { ph: 'https://…/avatar.png', inputmode: 'url' }) +
      field('favicon_url', 'Favicon 图标链接', 'text', s.favicon_url, { ph: 'https://…/favicon.png', inputmode: 'url' }) +
      '<label class="v-field v-span-2"><span class="v-label">公告内容</span><textarea name="announcement" rows="3" maxlength="300" placeholder="写点想对访客说的话～">' +
      esc(s.announcement || '') + '</textarea></label>' +
      switchField('announcement_enabled', '启用顶部公告栏（内容为空时依然不会显示）', s.announcement_enabled === true, true) +
      '</div>' +
      '<div class="v-preview-row">' +
      '<div class="v-preview"><span class="v-preview-label">头像预览</span><span class="v-prev-box"><img id="prevAvatar" class="v-prev-img" alt=""' +
      (av ? ' src="' + esc(av) + '"' : ' hidden') + ' referrerpolicy="no-referrer"></span></div>' +
      '<div class="v-preview"><span class="v-preview-label">Favicon 预览</span><span class="v-prev-box square"><img id="prevFavicon" class="v-prev-img" alt=""' +
      (fav ? ' src="' + esc(fav) + '"' : ' hidden') + ' referrerpolicy="no-referrer"></span></div>' +
      '</div>' +
      '<div class="v-actions"><button type="submit" class="v-btn v-btn-primary">💾 保存门面设置</button></div>' +
      '</form></section>';
  }

  async function saveSettings(f) {
    const v = formVals(f);
    const payload = {
      site_name: v.site_name.trim().slice(0, 60),
      slogan: v.slogan.trim().slice(0, 120),
      avatar_url: v.avatar_url.trim(),
      favicon_url: v.favicon_url.trim(),
      announcement: v.announcement.trim().slice(0, 300),
      announcement_enabled: !!v.announcement_enabled
    };
    if (!payload.site_name) { KD.toast('网站名称不能为空哦', 'error'); return; }
    if (payload.avatar_url && !safeUrl(payload.avatar_url, true)) { KD.toast('头像链接需为 http(s) 地址', 'error'); return; }
    if (payload.favicon_url && !safeUrl(payload.favicon_url, true)) { KD.toast('Favicon 链接需为 http(s) 地址', 'error'); return; }

    let r = await exec(sb().from('site_settings').update(payload).eq('id', 1).select(), null, false);
    if (!r.ok) return;
    if (!r.data || !r.data.length) {
      r = await exec(sb().from('site_settings').insert(Object.assign({ id: 1 }, payload)).select(), null, true);
      if (!r.ok) return;
    }
    KD.toast('门面设置已保存 🎀', 'success');
    await afterChange();
  }

  /* =========================================================================
   * 6. 分类 & 书签管理
   * ======================================================================= */
  function catItem(c, i, n) {
    const count = KD.state.bookmarks.filter((b) => String(b.category_id) === String(c.id)).length;
    return '<li class="v-item"><div class="v-item-main"><span class="v-item-ico">' + icoHTML(c.icon, '📁') + '</span>' +
      '<div class="v-item-text"><b>' + esc(c.name || '未命名分类') + '</b><small>排序 ' + esc(c.sort_order == null ? 0 : c.sort_order) +
      ' · ' + count + ' 个书签</small></div></div><div class="v-item-actions">' +
      mini('up', 'category', c.id, '↑', '上移', i === 0) +
      mini('down', 'category', c.id, '↓', '下移', i === n - 1) +
      mini('edit', 'category', c.id, '✎', '编辑') +
      mini('del', 'category', c.id, '🗑', '删除', false, 'danger') +
      '</div></li>';
  }

  function bmItem(b, i, n, catName) {
    const href = normalizeLink(b.url);
    return '<li class="v-item"><div class="v-item-main"><span class="v-item-ico">' + KD.bookmarkIconHTML(b) + '</span>' +
      '<div class="v-item-text"><b>' + esc(b.title || '未命名书签') + '</b><small>' +
      (catName ? esc(catName) + ' · ' : '') + esc(hostOf(href) || b.url || '无效链接') + ' · 🔥 ' + (Number(b.click_count) || 0) +
      ' · 排序 ' + esc(b.sort_order == null ? 0 : b.sort_order) + '</small></div></div><div class="v-item-actions">' +
      mini('up', 'bookmark', b.id, '↑', '上移', i === 0) +
      mini('down', 'bookmark', b.id, '↓', '下移', i === n - 1) +
      mini('edit', 'bookmark', b.id, '✎', '编辑') +
      mini('del', 'bookmark', b.id, '🗑', '删除', false, 'danger') +
      '</div></li>';
  }

  function bmListHTML() {
    const cats = sortByOrder(KD.state.categories);
    const catMap = new Map(cats.map((c) => [String(c.id), c]));
    const chunks = [];
    const groupsToShow = bmFilter === 'all' ? cats.map((c) => String(c.id)).concat(['__orphan']) : [bmFilter];
    let total = 0;
    groupsToShow.forEach((cid) => {
      const items = sortByOrder(KD.state.bookmarks.filter((b) =>
        cid === '__orphan' ? !catMap.has(String(b.category_id)) : String(b.category_id) === cid));
      const name = cid === '__orphan' ? '未分类' : (catMap.get(cid) ? catMap.get(cid).name : '');
      items.forEach((b, i) => chunks.push(bmItem(b, i, items.length, bmFilter === 'all' ? name : '')));
      total += items.length;
    });
    return { html: chunks.join('') || '<li class="v-empty">这里还没有书签，快在上方添加一个吧 🎀</li>', total };
  }

  function tplBookmarks() {
    const cats = sortByOrder(KD.state.categories);
    if (bmFilter !== 'all' && !cats.some((c) => String(c.id) === bmFilter)) bmFilter = 'all';
    const options = cats.map((c) => '<option value="' + esc(c.id) + '">' + esc((c.icon && !/^https?:/i.test(c.icon) ? c.icon + ' ' : '') + (c.name || '未命名分类')) + '</option>').join('');
    const list = bmListHTML();
    return '<div class="v-split">' +
      '<section class="v-card"><header class="v-card-head"><h3>📁 分类管理</h3><p>共 ' + cats.length + ' 个 · ↑↓ 调整顺序</p></header>' +
      '<form id="fCategory" class="v-form" autocomplete="off" novalidate><input type="hidden" name="id" value="">' +
      '<div class="v-grid v-grid-3">' +
      field('name', '分类名称', 'text', '', { required: true, max: 40, ph: '例如：日常常用' }) +
      field('icon', '图标 Emoji / 图片链接', 'text', '', { max: 300, ph: '🎀' }) +
      field('sort_order', '排序', 'number', '', { ph: '自动', step: '1' }) +
      '</div>' + formActions('category', '➕ 新增分类') + '</form>' +
      '<ul class="v-list" id="catList">' +
      (cats.length ? cats.map((c, i) => catItem(c, i, cats.length)).join('') : '<li class="v-empty">还没有分类，先创建一个吧</li>') +
      '</ul></section>' +
      '<section class="v-card"><header class="v-card-head"><h3>🔖 书签管理</h3><p>图标留空将自动抓取站点 Favicon</p></header>' +
      (cats.length
        ? '<form id="fBookmark" class="v-form" autocomplete="off" novalidate><input type="hidden" name="id" value="">' +
          '<div class="v-grid">' +
          '<label class="v-field"><span class="v-label">所属分类 <i>*</i></span><select name="category_id" required>' + options + '</select></label>' +
          field('title', '书签标题', 'text', '', { required: true, max: 60, ph: '例如：哔哩哔哩' }) +
          field('url', '网址链接', 'text', '', { required: true, ph: 'https://www.bilibili.com', inputmode: 'url', span2: true }) +
          field('description', '简短描述', 'text', '', { max: 120, ph: '一句话介绍这个站点', span2: true }) +
          field('icon_url', '自定义图标链接（可选）', 'text', '', { ph: 'https://…/icon.png', inputmode: 'url' }) +
          field('sort_order', '排序', 'number', '', { ph: '自动', step: '1' }) +
          '</div>' + formActions('bookmark', '➕ 新增书签') + '</form>'
        : '<p class="v-empty">请先在左侧创建至少一个分类，再来添加书签哦</p>') +
      '<div class="v-toolbar"><label class="v-field v-field-inline"><span class="v-label">筛选</span>' +
      '<select id="bmFilter"><option value="all">全部分类</option>' + options + '</select></label>' +
      '<span class="v-count" id="bmCount">' + list.total + ' 个书签</span></div>' +
      '<ul class="v-list" id="bmList">' + list.html + '</ul>' +
      '</section></div>';
  }

  function postBookmarks() {
    const p = panel();
    const filter = $('#bmFilter', p);
    if (filter) filter.value = bmFilter;
    const f = $('#fBookmark', p);
    if (f && bmFilter !== 'all') f.elements.category_id.value = bmFilter;
  }

  function refreshBmList() {
    const p = panel();
    const ul = $('#bmList', p);
    if (!ul) return;
    const list = bmListHTML();
    ul.innerHTML = list.html;
    const c = $('#bmCount', p);
    if (c) c.textContent = list.total + ' 个书签';
    KD.armIcons(ul);
  }

  async function saveCategory(f) {
    const v = formVals(f);
    const name = v.name.trim();
    if (!name) { KD.toast('分类名称不能为空哦', 'error'); return; }
    const payload = {
      name: name.slice(0, 40),
      icon: v.icon.trim().slice(0, 300),
      sort_order: toInt(v.sort_order, v.id ? 0 : nextOrder(KD.state.categories))
    };
    if (v.id && v.sort_order.trim() === '') {
      const old = KD.state.categories.find((c) => String(c.id) === v.id);
      payload.sort_order = old ? Number(old.sort_order) || 0 : 0;
    }
    const r = v.id
      ? await exec(sb().from('categories').update(payload).eq('id', v.id).select(), '分类已更新 🎀', true)
      : await exec(sb().from('categories').insert(payload).select(), '分类已新增 🎀', true);
    if (r.ok) await afterChange();
  }

  async function saveBookmark(f) {
    const v = formVals(f);
    const title = v.title.trim();
    const url = normalizeLink(v.url.trim());
    const iconUrl = v.icon_url.trim();
    if (!v.category_id || !KD.state.categories.some((c) => String(c.id) === v.category_id)) { KD.toast('请选择所属分类', 'error'); return; }
    if (!title) { KD.toast('书签标题不能为空哦', 'error'); return; }
    if (!url || !hostOf(url)) { KD.toast('请填写有效的网址（http/https）', 'error'); return; }
    if (iconUrl && !safeUrl(iconUrl, true)) { KD.toast('图标链接需为 http(s) 地址', 'error'); return; }
    const siblings = KD.state.bookmarks.filter((b) => String(b.category_id) === v.category_id && String(b.id) !== v.id);
    const payload = {
      category_id: v.category_id,
      title: title.slice(0, 60),
      url,
      description: v.description.trim().slice(0, 120),
      icon_url: iconUrl,
      sort_order: toInt(v.sort_order, nextOrder(siblings))
    };
    if (v.id && v.sort_order.trim() === '') {
      const old = KD.state.bookmarks.find((b) => String(b.id) === v.id);
      if (old && String(old.category_id) === v.category_id) payload.sort_order = Number(old.sort_order) || 0;
    }
    const r = v.id
      ? await exec(sb().from('bookmarks').update(payload).eq('id', v.id).select(), '书签已更新 🎀', true)
      : await exec(sb().from('bookmarks').insert(Object.assign({ click_count: 0 }, payload)).select(), '书签已新增 🎀', true);
    if (r.ok) {
      if (bmFilter !== 'all') bmFilter = v.category_id;
      await afterChange();
    }
  }

  /* =========================================================================
   * 7. 倒数日管理
   * ======================================================================= */
  function tplCountdowns() {
    const list = (KD.state.countdowns || []).slice().sort((a, b) => String(a.target_date).localeCompare(String(b.target_date)));
    const items = list.map((c) => {
      const d = daysUntil(c.target_date);
      const status = !Number.isFinite(d) ? '日期无效' : d > 0 ? '还有 ' + d + ' 天' : d === 0 ? '就是今天 🎉' : '已过去 ' + -d + ' 天';
      return '<li class="v-item' + (Number.isFinite(d) && d < 0 ? ' is-past' : '') + '"><div class="v-item-main"><span class="v-item-ico">' +
        (c.is_pinned ? '📌' : '⏳') + '</span><div class="v-item-text"><b>' + esc(c.title || '未命名') +
        (c.is_pinned ? '<span class="v-badge">置顶</span>' : '') + '</b><small>' + esc(c.target_date) + ' · ' + status +
        '</small></div></div><div class="v-item-actions">' +
        '<button type="button" class="v-mini' + (c.is_pinned ? ' is-on' : '') + '" data-act="pin" data-type="countdown" data-id="' + esc(c.id) +
        '" title="' + (c.is_pinned ? '取消置顶' : '置顶') + '" aria-label="' + (c.is_pinned ? '取消置顶' : '置顶') + '">📌</button>' +
        mini('edit', 'countdown', c.id, '✎', '编辑') +
        mini('del', 'countdown', c.id, '🗑', '删除', false, 'danger') +
        '</div></li>';
    }).join('');
    return '<section class="v-card"><header class="v-card-head"><h3>⏳ 倒数日管理</h3><p>前台优先展示置顶或最近的未来日程</p></header>' +
      '<form id="fCountdown" class="v-form" autocomplete="off" novalidate><input type="hidden" name="id" value="">' +
      '<div class="v-grid">' +
      field('title', '日程标题', 'text', '', { required: true, max: 60, ph: '例如：Kitty 生日派对' }) +
      field('target_date', '目标日期', 'date', '', { required: true }) +
      switchField('is_pinned', '置顶显示（优先展示在前台倒数日组件）', false, true) +
      '</div>' + formActions('countdown', '➕ 新增倒数日') + '</form>' +
      '<ul class="v-list">' + (items || '<li class="v-empty">还没有倒数日，添加一个值得期待的日子吧 🎀</li>') + '</ul></section>';
  }

  async function saveCountdown(f) {
    const v = formVals(f);
    const title = v.title.trim();
    if (!title) { KD.toast('日程标题不能为空哦', 'error'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.target_date)) { KD.toast('请选择有效的目标日期', 'error'); return; }
    const payload = { title: title.slice(0, 60), target_date: v.target_date, is_pinned: !!v.is_pinned };
    const r = v.id
      ? await exec(sb().from('countdowns').update(payload).eq('id', v.id).select(), '倒数日已更新 🎀', true)
      : await exec(sb().from('countdowns').insert(payload).select(), '倒数日已新增 🎀', true);
    if (r.ok) await afterChange();
  }

  /* =========================================================================
   * 8. 夸夸语录管理
   * ======================================================================= */
  function tplQuotes() {
    const list = KD.state.quotes || [];
    const items = list.map((q) =>
      '<li class="v-item"><div class="v-item-main"><span class="v-item-ico">💬</span><div class="v-item-text"><p>' +
      esc(q.content) + '</p></div></div><div class="v-item-actions">' +
      mini('del', 'quote', q.id, '🗑', '删除', false, 'danger') + '</div></li>').join('');
    return '<section class="v-card"><header class="v-card-head"><h3>💬 夸夸语录管理</h3><p>共 ' + list.length + ' 条 · 点击 Kitty 身体随机弹出</p></header>' +
      '<form id="fQuote" class="v-form" autocomplete="off" novalidate>' +
      '<label class="v-field"><span class="v-label">新语录 <i>*</i></span><textarea name="content" rows="3" maxlength="200" placeholder="例如：你今天也是闪闪发光的甜酷本酷！🎀" required></textarea></label>' +
      '<div class="v-actions"><button type="submit" class="v-btn v-btn-primary">➕ 新增语录</button></div></form>' +
      (list.length ? '' : '<p class="v-hint">当前数据库语录为空，Kitty 会暂时使用内置默认语录。</p>') +
      '<ul class="v-list">' + (items || '<li class="v-empty">还没有自定义语录～</li>') + '</ul></section>';
  }

  async function saveQuote(f) {
    const content = formVals(f).content.trim();
    if (!content) { KD.toast('语录内容不能为空哦', 'error'); return; }
    const r = await exec(sb().from('quotes').insert({ content: content.slice(0, 200) }).select(), '语录已新增，Kitty 学会新夸夸啦 💗', true);
    if (r.ok) await afterChange();
  }

  /* =========================================================================
   * 9. 音频歌单管理
   * ======================================================================= */
  async function loadAdminAudios() {
    if (!KD.sb) return;
    try {
      const r = await withTimeout(KD.sb.from('audios').select('*').order('sort_order', { ascending: true }), 12000);
      if (r.error) throw r.error;
      adminAudios = r.data || [];
      audiosLoaded = true;
    } catch (e) {
      KD.toast('音频列表加载失败：' + errText(e), 'error');
    }
  }

  function audioItems() {
    const list = sortByOrder(adminAudios);
    if (!list.length) return '<li class="v-empty">' + (audiosLoaded ? '还没有自定义音频，添加一首喜欢的吧 🎧' : '加载中…') + '</li>';
    return list.map((a, i) =>
      '<li class="v-item' + (a.is_active ? '' : ' is-off') + '"><div class="v-item-main"><span class="v-item-ico">🎵</span>' +
      '<div class="v-item-text"><b>' + esc(a.title || '未命名音频') +
      (a.is_active ? '<span class="v-badge">启用</span>' : '<span class="v-badge off">停用</span>') + '</b><small title="' + esc(a.audio_url) + '">' +
      esc(a.audio_url) + ' · 排序 ' + esc(a.sort_order == null ? 0 : a.sort_order) + '</small></div></div><div class="v-item-actions">' +
      mini('preview', 'audio', a.id, '▶', '试听') +
      '<button type="button" class="v-mini' + (a.is_active ? ' is-on' : '') + '" data-act="toggle" data-type="audio" data-id="' + esc(a.id) +
      '" title="' + (a.is_active ? '停用' : '启用') + '" aria-label="' + (a.is_active ? '停用' : '启用') + '">' + (a.is_active ? '✓' : '⏻') + '</button>' +
      mini('up', 'audio', a.id, '↑', '上移', i === 0) +
      mini('down', 'audio', a.id, '↓', '下移', i === list.length - 1) +
      mini('edit', 'audio', a.id, '✎', '编辑') +
      mini('del', 'audio', a.id, '🗑', '删除', false, 'danger') +
      '</div></li>').join('');
  }

  function tplAudios() {
    return '<section class="v-card"><header class="v-card-head"><h3>🎧 音频歌单管理</h3><p id="audioCount">共 ' + adminAudios.length +
      ' 首自定义音频</p></header>' +
      '<form id="fAudio" class="v-form" autocomplete="off" novalidate><input type="hidden" name="id" value="">' +
      '<div class="v-grid">' +
      field('title', '歌名', 'text', '', { required: true, max: 60, ph: '例如：雨夜咖啡馆' }) +
      field('sort_order', '排序', 'number', '', { ph: '自动', step: '1' }) +
      field('audio_url', '音频 URL（mp3 / ogg / m4a 直链）', 'text', '', { required: true, ph: 'https://…/music.mp3', inputmode: 'url', span2: true }) +
      switchField('is_active', '启用（前台播放器歌单中可见）', true, true) +
      '</div>' + formActions('audio', '➕ 新增音频') + '</form>' +
      '<p class="v-hint">提示：前台歌单 = 内置白噪音/轻音乐 + 这里已启用的音频。外链失效或跨域受限时，前台会自动提示并切到下一首。</p>' +
      '<ul class="v-list" id="audioList">' + audioItems() + '</ul></section>';
  }

  async function saveAudio(f) {
    const v = formVals(f);
    const title = v.title.trim();
    const url = safeUrl(v.audio_url.trim());
    if (!title) { KD.toast('歌名不能为空哦', 'error'); return; }
    if (!/^https?:\/\//i.test(url)) { KD.toast('请填写有效的 http(s) 音频链接', 'error'); return; }
    const payload = {
      title: title.slice(0, 60),
      audio_url: url,
      is_active: !!v.is_active,
      sort_order: toInt(v.sort_order, nextOrder(adminAudios))
    };
    if (v.id && v.sort_order.trim() === '') {
      const old = adminAudios.find((a) => String(a.id) === v.id);
      payload.sort_order = old ? Number(old.sort_order) || 0 : 0;
    }
    const r = v.id
      ? await exec(sb().from('audios').update(payload).eq('id', v.id).select(), '音频已更新 🎧', true)
      : await exec(sb().from('audios').insert(payload).select(), '音频已新增 🎧', true);
    if (r.ok) await afterChange({ audios: true });
  }

  function stopPreview() {
    if (previewAudio) {
      const au = previewAudio;
      previewAudio = null;
      try {
        au.pause();
        au.removeAttribute('src');
        au.load();
      } catch (_) { /* ignore */ }
    }
    const p = panel();
    if (p) {
      $$('[data-act="preview"].is-on', p).forEach((b) => {
        b.classList.remove('is-on');
        b.textContent = '▶';
      });
    }
  }

  function previewToggle(id, btn) {
    const a = adminAudios.find((x) => String(x.id) === String(id));
    if (!a) return;
    if (previewAudio && previewAudio._kdId === String(id)) { stopPreview(); return; }
    stopPreview();
    const url = safeUrl(a.audio_url);
    if (!/^https?:\/\//i.test(url)) { KD.toast('音频链接无效', 'error'); return; }
    const au = new Audio();
    au._kdId = String(id);
    au.volume = 0.6;
    previewAudio = au;
    btn.classList.add('is-on');
    btn.textContent = '■';
    const failMsg = () => {
      if (previewAudio !== au) return;
      KD.toast('「' + (a.title || '音频') + '」无法播放：链接失效或跨域受限', 'error', 3600);
      stopPreview();
    };
    au.addEventListener('error', failMsg);
    au.addEventListener('ended', () => { if (previewAudio === au) stopPreview(); });
    au.src = url;
    const p = au.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (previewAudio === au) KD.toast('试听中… 再点一次停止', 'info', 1800);
      }).catch((err) => {
        if (err && err.name === 'AbortError') return;
        failMsg();
      });
    }
  }

  /* =========================================================================
   * 10. 表单 & 操作分发
   * ======================================================================= */
  const FORM_MAP = { category: 'fCategory', bookmark: 'fBookmark', countdown: 'fCountdown', audio: 'fAudio' };

  function listOf(type) {
    if (type === 'category') return KD.state.categories;
    if (type === 'bookmark') return KD.state.bookmarks;
    if (type === 'countdown') return KD.state.countdowns;
    if (type === 'quote') return KD.state.quotes;
    if (type === 'audio') return adminAudios;
    return [];
  }

  function fillForm(type, id) {
    const f = $('#' + FORM_MAP[type], panel());
    const item = listOf(type).find((x) => String(x.id) === String(id));
    if (!f || !item) return;
    Array.from(f.elements).forEach((el) => {
      if (!el.name) return;
      const val = item[el.name];
      if (el.type === 'checkbox') el.checked = !!val;
      else el.value = val == null ? '' : String(val);
    });
    f.classList.add('is-editing');
    const submit = f.querySelector('button[type="submit"]');
    if (submit) submit.textContent = '💾 保存修改';
    const cancel = f.querySelector('[data-act="cancel"]');
    if (cancel) cancel.hidden = false;
    try { f.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) { /* ignore */ }
    const first = f.querySelector('input:not([type="hidden"]), select, textarea');
    if (first && window.matchMedia('(hover: hover)').matches) setTimeout(() => first.focus({ preventScroll: true }), 300);
  }

  function resetForm(type) {
    const f = $('#' + FORM_MAP[type], panel());
    if (!f) return;
    f.reset();
    if (f.elements.id) f.elements.id.value = '';
    f.classList.remove('is-editing');
    const submit = f.querySelector('button[type="submit"]');
    if (submit && submit.dataset.labelAdd) submit.textContent = submit.dataset.labelAdd;
    const cancel = f.querySelector('[data-act="cancel"]');
    if (cancel) cancel.hidden = true;
    if (type === 'bookmark' && bmFilter !== 'all' && f.elements.category_id) f.elements.category_id.value = bmFilter;
  }

  async function onSubmit(e) {
    const f = e.target;
    if (!(f instanceof HTMLFormElement)) return;
    e.preventDefault();
    if (!requireSession()) return;
    if (f.dataset.busy === '1') return;
    f.dataset.busy = '1';
    setFormBusy(f, true);
    try {
      switch (f.id) {
        case 'fSettings': await saveSettings(f); break;
        case 'fCategory': await saveCategory(f); break;
        case 'fBookmark': await saveBookmark(f); break;
        case 'fCountdown': await saveCountdown(f); break;
        case 'fQuote': await saveQuote(f); break;
        case 'fAudio': await saveAudio(f); break;
        default: break;
      }
    } finally {
      f.dataset.busy = '';
      setFormBusy(f, false);
    }
  }

  async function onAction(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.act;
    const type = btn.dataset.type;
    const id = btn.dataset.id;
    if (act === 'refresh-dash') { renderTab('dashboard'); return; }
    if (act === 'cancel') { resetForm(type); return; }
    if (act === 'edit') { fillForm(type, id); return; }
    if (act === 'preview') { previewToggle(id, btn); return; }
    if (!requireSession() || acting) return;
    acting = true;
    try {
      if (act === 'up' || act === 'down') await move(type, id, act === 'up' ? -1 : 1);
      else if (act === 'del') await removeItem(type, id);
      else if (act === 'pin') await togglePin(id);
      else if (act === 'toggle') await toggleAudio(id);
    } finally {
      acting = false;
    }
  }

  function onChange(e) {
    if (e.target && e.target.id === 'bmFilter') {
      bmFilter = e.target.value || 'all';
      refreshBmList();
      const f = $('#fBookmark', panel());
      if (f && bmFilter !== 'all' && !(f.elements.id && f.elements.id.value)) f.elements.category_id.value = bmFilter;
    }
  }

  function onInput(e) {
    const t = e.target;
    if (!t || !t.name || !t.form || t.form.id !== 'fSettings') return;
    if (t.name !== 'avatar_url' && t.name !== 'favicon_url') return;
    const img = $(t.name === 'avatar_url' ? '#prevAvatar' : '#prevFavicon', panel());
    if (!img) return;
    const u = safeUrl(t.value, true);
    if (u) img.setAttribute('src', u);
    else { img.removeAttribute('src'); img.hidden = true; }
  }

  /* =========================================================================
   * 11. 删除 / 排序 / 开关
   * ======================================================================= */
  async function removeItem(type, id) {
    const table = TABLES[type];
    if (!table) return;
    let msg = '确定要删除这个' + LABELS[type] + '吗？删除后无法恢复哦。';
    let childCount = 0;
    if (type === 'category') {
      childCount = KD.state.bookmarks.filter((b) => String(b.category_id) === String(id)).length;
      if (childCount) msg = '该分类下还有 ' + childCount + ' 个书签，将会一并删除，确定继续吗？';
    }
    const ok = await KD.confirm(msg, '确认删除');
    if (!ok) return;
    if (type === 'category' && childCount) {
      const r0 = await exec(sb().from('bookmarks').delete().eq('category_id', id), null, false);
      if (!r0.ok) return;
    }
    if (type === 'audio') stopPreview();
    const r = await exec(sb().from(table).delete().eq('id', id).select(), LABELS[type] + '已删除', true);
    if (r.ok) {
      if (type === 'category' && bmFilter === String(id)) bmFilter = 'all';
      await afterChange({ audios: type === 'audio' });
    } else if (type === 'category' && childCount) {
      await afterChange();
    }
  }

  async function move(type, id, dir) {
    let list;
    if (type === 'category') {
      list = sortByOrder(KD.state.categories);
    } else if (type === 'bookmark') {
      const b = KD.state.bookmarks.find((x) => String(x.id) === String(id));
      if (!b) return;
      list = sortByOrder(KD.state.bookmarks.filter((x) => String(x.category_id) === String(b.category_id)));
    } else if (type === 'audio') {
      list = sortByOrder(adminAudios);
    } else {
      return;
    }
    const i = list.findIndex((x) => String(x.id) === String(id));
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
    const updates = [];
    list.forEach((x, k) => {
      const so = (k + 1) * 10;
      if (Number(x.sort_order) !== so) updates.push({ id: x.id, sort_order: so });
    });
    if (!updates.length) return;
    const table = TABLES[type];
    try {
      const results = await withTimeout(Promise.all(updates.map((u) =>
        Promise.resolve(sb().from(table).update({ sort_order: u.sort_order }).eq('id', u.id).select('id')))), 15000);
      const bad = results.find((r) => r.error || !r.data || !r.data.length);
      if (bad) throw bad.error || new Error('部分排序未写入，可能是权限不足');
      KD.toast('排序已更新 ✨', 'success', 1600);
    } catch (e) {
      KD.toast('排序失败：' + errText(e), 'error', 4000);
    }
    await afterChange({ audios: type === 'audio' });
  }

  async function togglePin(id) {
    const c = KD.state.countdowns.find((x) => String(x.id) === String(id));
    if (!c) return;
    const next = !c.is_pinned;
    const r = await exec(sb().from('countdowns').update({ is_pinned: next }).eq('id', id).select(), next ? '已置顶 📌' : '已取消置顶', true);
    if (r.ok) await afterChange();
  }

  async function toggleAudio(id) {
    const a = adminAudios.find((x) => String(x.id) === String(id));
    if (!a) return;
    const next = !a.is_active;
    const r = await exec(sb().from('audios').update({ is_active: next }).eq('id', id).select(), next ? '已启用，前台歌单可见 🎧' : '已停用', true);
    if (r.ok) await afterChange({ audios: true });
  }
})();
