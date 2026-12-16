/*!
 * KittyDark Hub · app.js
 * 前台渲染 / 聚合搜索 / 分类书签 / 访客上报 / Kitty 彩蛋 / 隐藏暗门
 * 加载顺序：supabase-js(CDN) → chart.js(CDN) → config.js → app.js → widgets.js → admin.js
 * 全局命名空间：window.KD
 */
(function () {
  'use strict';

  const KD = (window.KD = window.KD || {});
  const CFG = window.APP_CONFIG || {};
  const DEF = window.APP_DEFAULTS || {};

  /* =========================================================================
   * 1. 通用工具
   * ======================================================================= */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
  /** HTML 转义：所有来自数据库 / 外部接口的文本必须经过它再拼进 innerHTML */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"'`]/g, (c) => ESC_MAP[c]);
  }

  /** 图片等资源地址白名单：仅允许 http(s)、协议相对、data:image 与相对路径 */
  function safeUrl(u, allowData) {
    const s = String(u == null ? '' : u).replace(/[\u0000-\u001F\u007F]+/g, '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (s.indexOf('//') === 0) return 'https:' + s;
    if (allowData && /^data:image\/(png|jpe?g|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/i.test(s)) return s;
    if (/^[a-z][a-z0-9+.\-]*:/i.test(s)) return '';
    return s;
  }

  /** 书签跳转链接：拒绝 javascript: 等危险协议，未写协议时自动补 https:// */
  function normalizeLink(u) {
    const s = String(u == null ? '' : u).replace(/[\u0000-\u0020\u007F]+/g, '');
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (s.indexOf('//') === 0) return 'https:' + s;
    if (/^[a-z][a-z0-9+.\-]*:/i.test(s) && !/^[a-z0-9.\-]+:\d+/i.test(s)) return '';
    return 'https://' + s.replace(/^\/+/, '');
  }

  function hostOf(u) {
    try { return new URL(u).hostname; } catch (_) { return ''; }
  }

  const pad2 = (n) => String(n).padStart(2, '0');

  /** 本地日期 YYYY-MM-DD */
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseDate(str) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(str || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  /** 距今天的天数（按本地自然日），今天为 0，过去为负数 */
  function daysUntil(str) {
    const t = parseDate(str);
    if (!t) return NaN;
    const n = new Date();
    const base = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    return Math.round((t - base) / 86400000);
  }

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const isUuid = (v) => UUID_RE.test(String(v || ''));

  function randomId() {
    try {
      if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    } catch (_) { /* 非安全上下文时降级 */ }
    try {
      const a = new Uint8Array(16);
      crypto.getRandomValues(a);
      a[6] = (a[6] & 0x0f) | 0x40;
      a[8] = (a[8] & 0x3f) | 0x80;
      const h = Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
      return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    } catch (_) {
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
    }
  }

  /** localStorage 安全封装（隐私模式 / 禁用存储时降级为内存） */
  const memStore = {};
  const ls = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(key);
        if (v == null) return fallback;
        return JSON.parse(v);
      } catch (_) {
        return Object.prototype.hasOwnProperty.call(memStore, key) ? memStore[key] : fallback;
      }
    },
    set(key, val) {
      try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) { memStore[key] = val; }
    },
    getRaw(key) {
      try { return localStorage.getItem(key); } catch (_) { return memStore[key] == null ? null : memStore[key]; }
    },
    setRaw(key, val) {
      try { localStorage.setItem(key, val); } catch (_) { memStore[key] = val; }
    },
    remove(key) {
      try { localStorage.removeItem(key); } catch (_) { delete memStore[key]; }
    }
  };

  /** 给任意 Promise / Supabase 查询构造器加超时 */
  function withTimeout(promise, ms) {
    let timer;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms || 8000); })
    ]).finally(() => clearTimeout(timer));
  }

  function sortByOrder(list) {
    return (list || []).slice().sort((a, b) =>
      (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) ||
      String(a.name || a.title || '').localeCompare(String(b.name || b.title || ''), 'zh-CN'));
  }

  const clone = (o) => JSON.parse(JSON.stringify(o == null ? null : o));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  KD.util = {
    $, $$, esc, safeUrl, normalizeLink, hostOf, pad2, todayStr, parseDate, daysUntil,
    isUuid, randomId, ls, withTimeout, sortByOrder, clone, pick, reduceMotion
  };

  /* =========================================================================
   * 2. 统一黑粉蝴蝶结内联 SVG（书签图标兜底）
   * ======================================================================= */
  const BOW_SVG =
    '<svg class="bow-fallback" viewBox="0 0 64 64" aria-hidden="true">' +
    '<path d="M29 33 L20 52 L26 51 L28 57 L33 38Z" fill="#ff3fa4"/>' +
    '<path d="M35 33 L44 52 L38 51 L36 57 L31 38Z" fill="#ff3fa4"/>' +
    '<path d="M30 30C21 12 5 14 7 30C5 46 21 48 30 34Z" fill="#1a0f20" stroke="#ff6ec7" stroke-width="3" stroke-linejoin="round"/>' +
    '<path d="M34 30C43 12 59 14 57 30C59 46 43 48 34 34Z" fill="#1a0f20" stroke="#ff6ec7" stroke-width="3" stroke-linejoin="round"/>' +
    '<path d="M14 30C14 24 19 22 24 27" stroke="#ff9fd2" stroke-width="2.4" fill="none" stroke-linecap="round"/>' +
    '<path d="M50 30C50 24 45 22 40 27" stroke="#ff9fd2" stroke-width="2.4" fill="none" stroke-linecap="round"/>' +
    '<circle cx="32" cy="32" r="6.5" fill="#ff3fa4" stroke="#1a0f20" stroke-width="2"/>' +
    '<circle cx="30" cy="30" r="1.8" fill="#fff"/></svg>';
  KD.BOW_SVG = BOW_SVG;

  /* =========================================================================
   * 3. 黑粉风 Toast
   * ======================================================================= */
  const TOAST_ICON = { success: '🎀', error: '💔', info: '✨' };
  KD.toast = function (msg, type, ms) {
    type = type || 'success';
    ms = ms || 2800;
    const box = $('#toastBox');
    if (!box) return;
    while (box.children.length >= 4) box.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'toast toast-' + type;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = '<span class="toast-icon">' + (TOAST_ICON[type] || '🎀') + '</span><span class="toast-msg">' + esc(msg) + '</span>';
    box.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
    let killed = false;
    const kill = () => {
      if (killed) return;
      killed = true;
      el.classList.remove('show');
      setTimeout(() => el.remove(), 400);
    };
    setTimeout(kill, ms);
    el.addEventListener('click', kill);
  };

  /* =========================================================================
   * 4. 弹层管理（弹窗 / 抽屉）
   * ======================================================================= */
  const layerStack = [];
  KD.openLayer = function (el) {
    if (!el) return;
    clearTimeout(el._closeT);
    el.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-open')));
    if (layerStack.indexOf(el) === -1) layerStack.push(el);
    document.body.classList.add('kd-lock');
    const f = el.querySelector('[data-autofocus]');
    if (f && window.matchMedia('(hover: hover)').matches) setTimeout(() => f.focus({ preventScroll: true }), 160);
  };
  KD.closeLayer = function (el) {
    if (!el || el.hidden) return;
    el.classList.remove('is-open');
    const i = layerStack.indexOf(el);
    if (i > -1) layerStack.splice(i, 1);
    if (!layerStack.length) document.body.classList.remove('kd-lock');
    clearTimeout(el._closeT);
    el._closeT = setTimeout(() => {
      el.hidden = true;
      el.dispatchEvent(new CustomEvent('kd:closed'));
    }, 300);
  };
  KD.isLayerOpen = (el) => !!el && layerStack.indexOf(el) > -1;

  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close]');
    if (!closer) return;
    const layer = closer.closest('.kd-layer');
    if (layer) KD.closeLayer(layer);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && layerStack.length) {
      KD.closeLayer(layerStack[layerStack.length - 1]);
    }
  });

  /* =========================================================================
   * 5. 精致确认框（Promise 版）
   * ======================================================================= */
  KD.confirm = function (message, okText) {
    return new Promise((resolve) => {
      const m = $('#confirmModal');
      const ok = $('#confirmOk');
      const cancel = $('#confirmCancel');
      if (!m || !ok || !cancel) { resolve(window.confirm(message)); return; }
      $('#confirmText').textContent = message;
      ok.textContent = okText || '确定';
      let done = false;
      const cleanup = () => {
        ok.removeEventListener('click', onOk);
        cancel.removeEventListener('click', onCancel);
        m.removeEventListener('kd:closed', onClosed);
      };
      const finish = (v) => {
        if (done) return;
        done = true;
        cleanup();
        KD.closeLayer(m);
        resolve(v);
      };
      const onOk = () => finish(true);
      const onCancel = () => finish(false);
      const onClosed = () => finish(false);
      ok.addEventListener('click', onOk);
      cancel.addEventListener('click', onCancel);
      m.addEventListener('kd:closed', onClosed);
      KD.openLayer(m);
      setTimeout(() => cancel.focus({ preventScroll: true }), 120);
    });
  };

  /* =========================================================================
   * 6. Supabase 客户端
   * ======================================================================= */
  KD.sb = null;
  try {
    if (window.supabase && typeof window.supabase.createClient === 'function' && CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY) {
      KD.sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'kittydark-auth' }
      });
    }
  } catch (e) {
    console.warn('[KittyDark] Supabase 初始化失败，将使用默认数据', e);
    KD.sb = null;
  }

  /* =========================================================================
   * 7. 全局状态 & 数据加载
   * ======================================================================= */
  const CACHE_KEY = 'kd_cache_v1';
  KD.state = {
    settings: Object.assign({}, DEF.settings || {}),
    categories: [],
    bookmarks: [],
    countdowns: [],
    quotes: [],
    audios: [],
    source: 'init', // init | cache | cloud | partial | default
    activeCat: 'all'
  };

  function mergeSettings(row) {
    const base = Object.assign({}, DEF.settings || {});
    if (row && typeof row === 'object') {
      Object.keys(row).forEach((k) => {
        if (row[k] !== null && row[k] !== undefined) base[k] = row[k];
      });
    }
    base.announcement_enabled = base.announcement_enabled === true;
    return base;
  }

  function hydrateCache() {
    const c = ls.get(CACHE_KEY, null);
    if (!c || typeof c !== 'object' || !c.settings) return false;
    const s = KD.state;
    s.settings = mergeSettings(c.settings);
    s.categories = Array.isArray(c.categories) ? c.categories : [];
    s.bookmarks = Array.isArray(c.bookmarks) ? c.bookmarks : [];
    s.countdowns = Array.isArray(c.countdowns) ? c.countdowns : [];
    s.quotes = Array.isArray(c.quotes) ? c.quotes : [];
    s.audios = Array.isArray(c.audios) ? c.audios : [];
    s.source = 'cache';
    return true;
  }

  function applyDefaults() {
    const s = KD.state;
    s.settings = mergeSettings(null);
    s.categories = clone(DEF.categories || []);
    s.bookmarks = clone(DEF.bookmarks || []);
    s.countdowns = [];
    s.quotes = [];
    s.audios = [];
    s.source = 'default';
  }

  /** 拉取全部前台数据；失败的部分保留已有数据（缓存）或回落默认数据 */
  KD.loadData = async function () {
    const s = KD.state;
    if (!KD.sb) {
      if (s.source === 'init') applyDefaults();
      return false;
    }
    const sb = KD.sb;
    const run = (builder) => withTimeout(builder, 9000).then((r) => {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });

    const results = await Promise.allSettled([
      run(sb.from('site_settings').select('*').eq('id', 1).maybeSingle()),
      run(sb.from('categories').select('*').order('sort_order', { ascending: true })),
      run(sb.from('bookmarks').select('*').order('sort_order', { ascending: true })),
      run(sb.from('countdowns').select('*').order('target_date', { ascending: true })),
      run(sb.from('quotes').select('*')),
      run(sb.from('audios').select('*').eq('is_active', true).order('sort_order', { ascending: true }))
    ]);
    const [rs, rc, rb, rcd, rq, ra] = results;
    const ok = (r) => r.status === 'fulfilled';
    const hadData = s.source === 'cache' || s.source === 'cloud' || s.source === 'partial';
    const keep = (key, def) => (hadData ? s[key] : def);

    s.settings = ok(rs) ? mergeSettings(rs.value) : (hadData ? s.settings : mergeSettings(null));
    if (ok(rc) && ok(rb)) {
      s.categories = rc.value || [];
      s.bookmarks = rb.value || [];
    } else {
      s.categories = keep('categories', clone(DEF.categories || []));
      s.bookmarks = keep('bookmarks', clone(DEF.bookmarks || []));
    }
    s.countdowns = ok(rcd) ? (rcd.value || []) : keep('countdowns', []);
    s.quotes = ok(rq) ? (rq.value || []) : keep('quotes', []);
    s.audios = ok(ra) ? (ra.value || []) : keep('audios', []);

    const allOk = results.every(ok);
    const anyOk = results.some(ok);
    s.source = allOk ? 'cloud' : anyOk ? 'partial' : (hadData ? s.source : 'default');

    results.forEach((r, i) => {
      if (!ok(r)) console.warn('[KittyDark] 数据加载失败 #' + i, r.reason && (r.reason.message || r.reason));
    });

    if (allOk) {
      ls.set(CACHE_KEY, {
        settings: s.settings, categories: s.categories, bookmarks: s.bookmarks,
        countdowns: s.countdowns, quotes: s.quotes, audios: s.audios, ts: Date.now()
      });
    }
    return allOk;
  };

  KD.renderAll = function () {
    renderSettings();
    renderCategories();
    renderBookmarks();
    if (KD.Widgets && typeof KD.Widgets.onData === 'function') {
      try { KD.Widgets.onData(KD.state); } catch (e) { console.error('[KittyDark] 小组件刷新失败', e); }
    }
  };

  KD.reloadData = async function () {
    await KD.loadData();
    KD.renderAll();
  };

  /* =========================================================================
   * 8. 站点门面渲染
   * ======================================================================= */
  function renderSettings() {
    const st = KD.state.settings || {};
    const name = String(st.site_name || '').trim() || 'KittyDark Hub';
    const slogan = String(st.slogan || '').trim();

    const nameEl = $('#siteName');
    if (nameEl) nameEl.textContent = name;
    const sloganEl = $('#siteSlogan');
    if (sloganEl) sloganEl.textContent = slogan;
    document.title = name;

    const link = $('#siteFavicon');
    if (link) {
      const fav = safeUrl(st.favicon_url, true);
      const next = fav || link.dataset.default || link.getAttribute('href');
      if (link.getAttribute('href') !== next) link.setAttribute('href', next);
    }

    const img = $('#siteAvatar');
    const box = $('#avatarBox');
    if (img && box) {
      const av = safeUrl(st.avatar_url, true);
      if (av) {
        img.onload = () => box.classList.add('has-img');
        img.onerror = () => box.classList.remove('has-img');
        if (img.getAttribute('src') !== av) {
          box.classList.remove('has-img');
          img.setAttribute('src', av);
        } else if (img.complete && img.naturalWidth > 0) {
          box.classList.add('has-img');
        }
      } else {
        box.classList.remove('has-img');
        img.removeAttribute('src');
      }
    }

    const bar = $('#announceBar');
    if (bar) {
      const text = String(st.announcement || '').trim();
      let dismissed = false;
      try { dismissed = sessionStorage.getItem('kd_announce_closed') === text; } catch (_) { /* ignore */ }
      $('#announceText').textContent = text;
      bar.hidden = !(st.announcement_enabled === true && text.length > 0 && !dismissed);
    }
  }

  function initAnnounce() {
    const x = $('#announceClose');
    if (!x) return;
    x.addEventListener('click', () => {
      const text = String((KD.state.settings || {}).announcement || '').trim();
      try { sessionStorage.setItem('kd_announce_closed', text); } catch (_) { /* ignore */ }
      $('#announceBar').hidden = true;
    });
  }

  /* =========================================================================
   * 9. 分类 & 书签渲染
   * ======================================================================= */
  function catIconHTML(icon) {
    const v = String(icon == null ? '' : icon).trim();
    if (!v) return '';
    if (/^https?:\/\//i.test(v)) {
      return '<img class="cat-ico-img" src="' + esc(v) + '" alt="" referrerpolicy="no-referrer">';
    }
    return '<span class="cat-ico">' + esc(v) + '</span>';
  }
  KD.catIconHTML = catIconHTML;

  /** 书签图标：icon_url → 站点 /favicon.ico → Google Favicon 服务 → 黑粉蝴蝶结 */
  function bookmarkIconHTML(b) {
    const href = normalizeLink(b && b.url);
    const host = hostOf(href);
    const list = [];
    const iu = safeUrl(b && b.icon_url, true);
    if (iu) list.push(iu);
    if (host) {
      list.push('https://' + host + '/favicon.ico');
      list.push('https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&sz=64');
    }
    if (!list.length) return BOW_SVG;
    const first = list.shift();
    return '<img class="bm-icon" src="' + esc(first) + '" data-fb="' + esc(JSON.stringify(list)) +
      '" alt="" referrerpolicy="no-referrer" decoding="async">';
  }
  KD.bookmarkIconHTML = bookmarkIconHTML;

  function groupBookmarks() {
    const cats = sortByOrder(KD.state.categories);
    const groups = new Map(cats.map((c) => [String(c.id), []]));
    const uncat = [];
    sortByOrder(KD.state.bookmarks).forEach((b) => {
      const k = String(b.category_id);
      if (groups.has(k)) groups.get(k).push(b);
      else uncat.push(b);
    });
    return { cats, groups, uncat };
  }

  function renderCategories() {
    const nav = $('#catTabs');
    if (!nav) return;
    const { cats, groups, uncat } = groupBookmarks();
    const total = KD.state.bookmarks.length;
    const tab = (id, icon, name, n) =>
      '<button type="button" class="cat-tab" role="tab" data-cat="' + esc(id) + '">' +
      catIconHTML(icon) + '<span class="cat-name">' + esc(name) + '</span>' +
      '<span class="cat-count">' + n + '</span></button>';
    let html = tab('all', '✨', '全部', total);
    cats.forEach((c) => { html += tab(c.id, c.icon, c.name || '未命名分类', groups.get(String(c.id)).length); });
    if (uncat.length) html += tab('__uncat', '🌙', '未分类', uncat.length);
    nav.innerHTML = html;

    const exists = KD.state.activeCat === 'all' ||
      (KD.state.activeCat === '__uncat' && uncat.length) ||
      cats.some((c) => String(c.id) === String(KD.state.activeCat));
    if (!exists) KD.state.activeCat = 'all';
  }

  function cardHTML(b, i) {
    const href = normalizeLink(b.url);
    const host = hostOf(href);
    const title = String(b.title || '').trim() || host || '未命名站点';
    const desc = String(b.description || '').trim() || host || '';
    const tip = title + (b.description ? '\n' + b.description : '');
    return '<a class="bm-card" style="--i:' + Math.min(i, 14) + '" href="' + esc(href || '#') + '"' +
      (href ? ' target="_blank" rel="noopener noreferrer"' : ' data-invalid="1"') +
      ' data-id="' + esc(b.id) + '" title="' + esc(tip) + '">' +
      '<span class="bm-icon-wrap">' + bookmarkIconHTML(b) + '</span>' +
      '<span class="bm-body"><span class="bm-title">' + esc(title) + '</span>' +
      '<span class="bm-desc">' + esc(desc) + '</span></span>' +
      '<span class="bm-arrow" aria-hidden="true">↗</span></a>';
  }

  function sectionHTML(id, icon, name, list) {
    return '<section class="bm-section" data-cat="' + esc(id) + '">' +
      '<header class="bm-section-head"><h2 class="bm-section-title">' + catIconHTML(icon) +
      '<span>' + esc(name) + '</span></h2><span class="bm-section-count">' + list.length + ' 个站点</span></header>' +
      (list.length
        ? '<div class="bm-grid">' + list.map(cardHTML).join('') + '</div>'
        : '<p class="bm-empty">这个分类还空空的，等待被可爱填满 🎀</p>') +
      '</section>';
  }

  function renderBookmarks() {
    const box = $('#bmContainer');
    if (!box) return;
    const { cats, groups, uncat } = groupBookmarks();
    if (!cats.length && !uncat.length) {
      box.innerHTML = '<div class="bm-empty-all"><b>🎀</b>这里还没有收藏任何站点<br><small>小猫正在努力搬运中，敬请期待～</small></div>';
      return;
    }
    let html = '';
    cats.forEach((c) => { html += sectionHTML(c.id, c.icon, c.name || '未命名分类', groups.get(String(c.id))); });
    if (uncat.length) html += sectionHTML('__uncat', '🌙', '未分类', uncat);
    box.innerHTML = html;
    applyFilter();
    KD.armIcons(box);
  }

  function renderSkeleton() {
    const box = $('#bmContainer');
    const nav = $('#catTabs');
    if (nav) nav.innerHTML = '<span class="cat-tab is-skeleton"></span>'.repeat(5);
    if (!box) return;
    const card = '<div class="bm-card is-skeleton"><span class="skel skel-ico"></span><span class="bm-body">' +
      '<span class="skel skel-line"></span><span class="skel skel-line short"></span></span></div>';
    box.innerHTML = '<section class="bm-section"><div class="bm-section-head"><span class="skel skel-title"></span></div>' +
      '<div class="bm-grid">' + card.repeat(10) + '</div></section>';
  }

  function applyFilter() {
    const cat = String(KD.state.activeCat);
    $$('#bmContainer .bm-section').forEach((sec) => {
      sec.hidden = cat !== 'all' && sec.dataset.cat !== cat;
    });
    $$('#catTabs .cat-tab').forEach((t) => {
      const on = t.dataset.cat === cat;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  function initBookmarkEvents() {
    const nav = $('#catTabs');
    const box = $('#bmContainer');

    nav.addEventListener('click', (e) => {
      const t = e.target.closest('.cat-tab[data-cat]');
      if (!t) return;
      KD.state.activeCat = t.dataset.cat;
      applyFilter();
      try { t.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); } catch (_) { /* ignore */ }
      const sec = $('#bookmarks');
      if (sec) {
        const top = sec.getBoundingClientRect().top + window.scrollY - 8;
        if (window.scrollY > top) window.scrollTo({ top, behavior: 'smooth' });
      }
    });

    const onHit = (e) => {
      const a = e.target.closest('a.bm-card');
      if (!a) return;
      if (a.dataset.invalid === '1') {
        e.preventDefault();
        KD.toast('这个书签的链接好像不太对哦', 'error');
        return;
      }
      const id = a.dataset.id;
      const b = KD.state.bookmarks.find((x) => String(x.id) === String(id));
      if (b) b.click_count = (Number(b.click_count) || 0) + 1;
      if (KD.sb && isUuid(id)) {
        Promise.resolve(KD.sb.rpc('increment_bookmark_click', { target_id: id }))
          .then((r) => { if (r && r.error) console.warn('[KittyDark] 点击计数失败：', r.error.message); })
          .catch(() => { /* 静默 */ });
      }
    };
    box.addEventListener('click', onHit);
    box.addEventListener('auxclick', (e) => { if (e.button === 1) onHit(e); });
  }

  /* =========================================================================
   * 10. 图标容错：onerror 链式降级 + 超时兜底 → 黑粉蝴蝶结，绝不裂图
   * ======================================================================= */
  function iconFail(img) {
    clearTimeout(img._kdT);
    if (!img.isConnected) return;
    let list = [];
    try { list = JSON.parse(img.dataset.fb || '[]'); } catch (_) { list = []; }
    if (list.length) {
      const next = list.shift();
      img.dataset.fb = JSON.stringify(list);
      img.src = next;
      armIcon(img);
    } else {
      const holder = document.createElement('span');
      holder.innerHTML = BOW_SVG;
      img.replaceWith(holder.firstChild);
    }
  }

  function armIcon(img) {
    clearTimeout(img._kdT);
    img._kdT = setTimeout(() => {
      if (!img.isConnected) return;
      if (!img.complete || img.naturalWidth < 2) iconFail(img);
    }, 4500);
  }

  KD.armIcons = function (root) {
    $$('img.bm-icon', root || document).forEach((img) => {
      if (img.complete && img.naturalWidth >= 2) return;
      if (img.complete && img.naturalWidth < 2 && img.getAttribute('src')) { iconFail(img); return; }
      armIcon(img);
    });
  };

  document.addEventListener('error', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLImageElement)) return;
    if (t.classList.contains('bm-icon')) iconFail(t);
    else if (t.classList.contains('cat-ico-img')) t.remove();
  }, true);

  document.addEventListener('load', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLImageElement) || !t.classList.contains('bm-icon')) return;
    if (t.naturalWidth < 2) iconFail(t);
    else clearTimeout(t._kdT);
  }, true);

  /* =========================================================================
   * 11. 多引擎聚合搜索
   * ======================================================================= */
  const ENGINES = {
    baidu: { url: 'https://www.baidu.com/s?wd=', ph: '百度一下，甜酷出发…' },
    google: { url: 'https://www.google.com/search?q=', ph: 'Search the galaxy with Google…' },
    bilibili: { url: 'https://search.bilibili.com/all?keyword=', ph: '今天想在 B 站看点什么？' },
    xhs: { url: 'https://www.xiaohongshu.com/search_result?keyword=', ph: '去小红书种草一下吧～' }
  };
  let engine = 'baidu';

  function setEngine(key, save) {
    if (!ENGINES[key]) key = 'baidu';
    engine = key;
    $$('#engineSwitch .engine').forEach((b) => {
      const on = b.dataset.engine === key;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const input = $('#searchInput');
    if (input) input.placeholder = ENGINES[key].ph;
    if (save) ls.setRaw('kd_engine', key);
  }

  function initSearch() {
    setEngine(ls.getRaw('kd_engine') || 'baidu', false);
    $('#engineSwitch').addEventListener('click', (e) => {
      const b = e.target.closest('.engine[data-engine]');
      if (!b) return;
      setEngine(b.dataset.engine, true);
      $('#searchInput').focus({ preventScroll: true });
    });
    $('#searchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#searchInput');
      const q = input.value.trim();
      const form = e.currentTarget;
      if (!q) {
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
        input.focus();
        return;
      }
      window.open(ENGINES[engine].url + encodeURIComponent(q), '_blank', 'noopener,noreferrer');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag) || document.body.classList.contains('kd-lock')) return;
      e.preventDefault();
      $('#searchInput').focus();
    });
  }

  /* =========================================================================
   * 12. 主题切换（localStorage 记忆）
   * ======================================================================= */
  const currentTheme = () => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');

  function syncThemeUI() {
    const t = currentTheme();
    const label = $('#themeLabel');
    if (label) label.textContent = t === 'dark' ? '奶油日间' : '暗黑甜酷';
    const btn = $('#themeToggle');
    if (btn) btn.setAttribute('aria-label', t === 'dark' ? '切换到奶油日间风' : '切换到暗黑甜酷风');
    const meta = $('#metaTheme');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0f0a14' : '#fff3f7');
  }

  function initTheme() {
    syncThemeUI();
    $('#themeToggle').addEventListener('click', () => {
      const next = currentTheme() === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      ls.setRaw('kd_theme', next);
      syncThemeUI();
      document.dispatchEvent(new CustomEvent('kd:themechange', { detail: next }));
    });
  }

  /* =========================================================================
   * 13. 访客匿名上报（visit_logs）
   * ======================================================================= */
  function getVisitorHash() {
    let h = ls.getRaw('kd_visitor_hash');
    if (!h || h.length < 8) {
      h = 'v_' + randomId().replace(/-/g, '');
      ls.setRaw('kd_visitor_hash', h);
    }
    return h;
  }

  function detectDevice() {
    const ua = navigator.userAgent || '';
    const mobileUA = /Android|iPhone|iPod|iPad|Mobile|HarmonyOS|Windows Phone|webOS|BlackBerry|Opera Mini/i.test(ua) ||
      (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua));
    const narrow = window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
    return mobileUA || narrow ? 'mobile' : 'pc';
  }

  async function reportVisit() {
    if (!KD.sb) return;
    try {
      const r = await withTimeout(KD.sb.from('visit_logs').insert({
        visitor_hash: getVisitorHash(),
        device_type: detectDevice()
      }), 8000);
      if (r && r.error) console.warn('[KittyDark] 访客上报失败：', r.error.message);
    } catch (e) {
      console.warn('[KittyDark] 访客上报超时或失败', e && e.message);
    }
  }
  KD.getVisitorHash = getVisitorHash;
  KD.detectDevice = detectDevice;

  /* =========================================================================
   * 14. 全屏粒子特效（爱心 / 蝴蝶结 / 星星）
   * ======================================================================= */
  KD.fx = (function () {
    let canvas = null;
    let ctx = null;
    let W = 0;
    let H = 0;
    let raf = 0;
    const parts = [];
    const COLORS = ['#ff3fa4', '#ff6ec7', '#ffb3d9', '#ffffff', '#c86bff', '#ff85c0', '#ffd6ec'];
    const TYPES = ['heart', 'heart', 'bow', 'star', 'heart'];

    function init() {
      canvas = $('#fxCanvas');
      if (!canvas) return;
      ctx = canvas.getContext('2d');
      resize();
      window.addEventListener('resize', resize, { passive: true });
    }

    function resize() {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = Math.floor(W * dpr);
      canvas.height = Math.floor(H * dpr);
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function add(p) {
      parts.push(Object.assign({
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.2,
        life: 0,
        type: pick(TYPES),
        color: pick(COLORS)
      }, p));
    }

    function burst(x, y) {
      if (!ctx) return;
      const reduce = reduceMotion();
      const n = reduce ? 16 : 70;
      for (let i = 0; i < n; i++) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.35;
        const speed = 4 + Math.random() * 9;
        add({
          x, y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          g: 0.18 + Math.random() * 0.1,
          drag: 0.985,
          size: 9 + Math.random() * 13,
          max: 90 + Math.random() * 60
        });
      }
      if (!reduce) {
        for (let j = 0; j < 46; j++) {
          add({
            x: Math.random() * W,
            y: -20 - Math.random() * H * 0.4,
            vx: (Math.random() - 0.5) * 1.6,
            vy: 1.8 + Math.random() * 2.6,
            g: 0.025,
            drag: 0.996,
            size: 8 + Math.random() * 12,
            max: 220 + Math.random() * 60
          });
        }
      }
      start();
    }

    function sparkle(x, y) {
      if (!ctx || reduceMotion()) return;
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        add({
          x, y,
          vx: Math.cos(a) * 2.4,
          vy: Math.sin(a) * 2.4,
          g: 0.02,
          drag: 0.94,
          size: 6 + Math.random() * 4,
          max: 34,
          type: 'star',
          color: pick(['#ff6ec7', '#ffb3d9', '#ffffff'])
        });
      }
      start();
    }

    function start() {
      canvas.classList.add('on');
      if (!raf) raf = requestAnimationFrame(loop);
    }

    function drawHeart(c) {
      c.beginPath();
      c.moveTo(0, 7);
      c.bezierCurveTo(-12, -1, -7, -12, 0, -5);
      c.bezierCurveTo(7, -12, 12, -1, 0, 7);
      c.closePath();
      c.fill();
    }

    function drawBow(c, color) {
      c.fillStyle = '#1a0f20';
      c.strokeStyle = color;
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(-4, -8, -12, -8, -11, 0);
      c.bezierCurveTo(-12, 8, -4, 8, 0, 0);
      c.moveTo(0, 0);
      c.bezierCurveTo(4, -8, 12, -8, 11, 0);
      c.bezierCurveTo(12, 8, 4, 8, 0, 0);
      c.fill();
      c.stroke();
      c.fillStyle = color;
      c.beginPath();
      c.arc(0, 0, 2.8, 0, Math.PI * 2);
      c.fill();
    }

    function drawStar(c) {
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 8 : 3.4;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.closePath();
      c.fill();
    }

    function loop() {
      ctx.clearRect(0, 0, W, H);
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life++;
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.g;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        if (p.life >= p.max || p.y > H + 40) { parts.splice(i, 1); continue; }
        const t = p.life / p.max;
        const alpha = t < 0.75 ? 1 : Math.max(0, 1 - (t - 0.75) / 0.25);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        const s = p.size / 20;
        ctx.scale(s, s);
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 6;
        if (p.type === 'heart') drawHeart(ctx);
        else if (p.type === 'bow') drawBow(ctx, p.color === '#ffffff' ? '#ff6ec7' : p.color);
        else drawStar(ctx);
        ctx.restore();
      }
      if (parts.length) {
        raf = requestAnimationFrame(loop);
      } else {
        raf = 0;
        ctx.clearRect(0, 0, W, H);
        canvas.classList.remove('on');
      }
    }

    return { init, burst, sparkle };
  })();

  /* =========================================================================
   * 15. Kitty 互动彩蛋 + 隐藏暗门（3 秒内连点蝴蝶结 5 次）
   * ======================================================================= */
  let bubbleTimer = 0;
  let lastQuote = '';

  function randomQuote() {
    let pool = (KD.state.quotes || []).map((q) => String((q && q.content) || '').trim()).filter(Boolean);
    if (!pool.length) pool = (DEF.quotes || ['你今天也超可爱！🎀']).slice();
    if (pool.length > 1) pool = pool.filter((q) => q !== lastQuote);
    lastQuote = pick(pool);
    return lastQuote;
  }

  function showBubble(text) {
    const b = $('#kittyBubble');
    if (!b) return;
    b.textContent = text;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
    clearTimeout(bubbleTimer);
    const ms = Math.min(6500, Math.max(3000, text.length * 180));
    bubbleTimer = setTimeout(() => b.classList.remove('show'), ms);
  }

  function restartClass(el, cls) {
    el.classList.remove(cls);
    void el.getBoundingClientRect();
    el.classList.add(cls);
  }

  function initKitty() {
    const dock = $('#kittyDock');
    const body = $('#kittyBody');
    const bow = $('#kittyBow');
    if (!dock || !body || !bow) return;

    const pet = () => {
      const r = $('#kittySvg').getBoundingClientRect();
      KD.fx.burst(r.left + r.width / 2, r.top + r.height * 0.35);
      showBubble(randomQuote());
      restartClass(dock, 'boing');
    };
    body.addEventListener('click', pet);
    body.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pet(); }
    });
    dock.addEventListener('animationend', (e) => {
      if (e.animationName === 'boing') dock.classList.remove('boing');
    });

    const taps = [];
    bow.addEventListener('click', (e) => {
      e.stopPropagation();
      const now = Date.now();
      taps.push(now);
      while (taps.length && now - taps[0] > 3000) taps.shift();
      restartClass(bow, 'wiggle');
      KD.fx.sparkle(e.clientX, e.clientY);
      if (taps.length >= 5) {
        taps.length = 0;
        if (KD.Admin && typeof KD.Admin.open === 'function') KD.Admin.open();
      }
    });
    bow.addEventListener('animationend', () => bow.classList.remove('wiggle'));
  }

  /* =========================================================================
   * 16. 启动
   * ======================================================================= */
  async function boot() {
    const fav = $('#siteFavicon');
    if (fav) fav.dataset.default = fav.getAttribute('href');
    const y = $('#yearNow');
    if (y) y.textContent = String(new Date().getFullYear());

    initTheme();
    initAnnounce();
    initSearch();
    initBookmarkEvents();
    KD.fx.init();
    initKitty();

    try {
      if (KD.Widgets && typeof KD.Widgets.init === 'function') KD.Widgets.init();
    } catch (e) {
      console.error('[KittyDark] 小组件初始化失败', e);
    }

    if (hydrateCache()) KD.renderAll();
    else { renderSettings(); renderSkeleton(); }

    try {
      if (KD.Admin && typeof KD.Admin.init === 'function') KD.Admin.init();
    } catch (e) {
      console.error('[KittyDark] 管理模块初始化失败', e);
    }

    await KD.loadData();
    KD.renderAll();

    if (!KD.sb) {
      console.info('[KittyDark] 未连接 Supabase（CDN 未加载或离线），当前展示默认兜底数据');
    } else if (KD.state.source === 'default') {
      KD.toast('云端数据暂时连不上，先为你展示默认内容 🎀', 'info', 3600);
    }

    reportVisit();
  }

  /* defer 脚本执行时 readyState 已是 interactive，但 DOMContentLoaded 尚未触发；
     等它触发即可保证 widgets.js / admin.js 均已注册完毕。load 事件作为兜底。 */
  let booted = false;
  const bootOnce = () => {
    if (booted) return;
    booted = true;
    boot();
  };
  if (document.readyState === 'complete') bootOnce();
  else {
    document.addEventListener('DOMContentLoaded', bootOnce);
    window.addEventListener('load', bootOnce);
  }
})();
