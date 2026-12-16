/*!
 * KittyDark Hub · widgets.js
 * 实时时钟 / IP 天气（Open-Meteo）/ 倒数日 / 每日好运签 / 白噪音 & 轻音乐播放器
 * 依赖：app.js（window.KD.util / KD.toast / KD.openLayer）
 */
(function () {
  'use strict';

  const KD = (window.KD = window.KD || {});
  const DEF = window.APP_DEFAULTS || {};
  if (!KD.util) {
    console.error('[KittyDark] widgets.js 必须在 app.js 之后加载');
    return;
  }
  const { $, $$, esc, pad2, todayStr, daysUntil, parseDate, ls, safeUrl } = KD.util;
  const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

  /* =========================================================================
   * 1. 实时电子时钟
   * ======================================================================= */
  let lastDay = todayStr();

  function greet(h) {
    if (h < 5) return '夜深了，小猫陪你一起熬夜 🌙';
    if (h < 9) return '早安！甜酷的一天开始啦 ☀️';
    if (h < 12) return '上午好，元气满满冲呀 💪';
    if (h < 14) return '午安，记得好好吃饭哦 🍱';
    if (h < 18) return '下午好，来杯草莓拿铁吧 🍓';
    if (h < 22) return '晚上好，霓虹已为你点亮 ✨';
    return '夜色正好，早点休息呀 💤';
  }

  function initClock() {
    const tEl = $('#clockTime');
    const dEl = $('#clockDate');
    const wEl = $('#clockWeek');
    const gEl = $('#clockGreet');
    if (!tEl) return;
    let lastHour = -1;
    const tick = () => {
      const d = new Date();
      tEl.textContent = pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
      if (dEl) dEl.textContent = d.getFullYear() + '年' + pad2(d.getMonth() + 1) + '月' + pad2(d.getDate()) + '日';
      if (wEl) wEl.textContent = WEEK[d.getDay()];
      if (gEl && d.getHours() !== lastHour) {
        lastHour = d.getHours();
        gEl.textContent = greet(lastHour);
      }
      const today = todayStr(d);
      if (today !== lastDay) {
        lastDay = today;
        refreshFortuneStatus();
        renderCountdown();
      }
      setTimeout(tick, 1000 - (Date.now() % 1000) + 8);
    };
    tick();
  }

  /* =========================================================================
   * 2. 智能天气：IP 定位（多源容错）→ Open-Meteo → 失败降级默认城市
   * ======================================================================= */
  const WEATHER_KEY = 'kd_weather_v1';
  const WEATHER_TTL = 30 * 60 * 1000;
  const WCODE = {
    0: ['晴', '☀️', '🌙'], 1: ['晴间多云', '🌤️', '🌙'], 2: ['多云', '⛅', '☁️'], 3: ['阴', '☁️'],
    45: ['雾', '🌫️'], 48: ['雾凇', '🌫️'],
    51: ['小毛毛雨', '🌦️'], 53: ['毛毛雨', '🌦️'], 55: ['大毛毛雨', '🌧️'], 56: ['冻毛毛雨', '🌧️'], 57: ['强冻毛毛雨', '🌧️'],
    61: ['小雨', '🌧️'], 63: ['中雨', '🌧️'], 65: ['大雨', '🌧️'], 66: ['冻雨', '🌧️'], 67: ['强冻雨', '🌧️'],
    71: ['小雪', '🌨️'], 73: ['中雪', '🌨️'], 75: ['大雪', '❄️'], 77: ['雪粒', '🌨️'],
    80: ['阵雨', '🌦️'], 81: ['强阵雨', '🌧️'], 82: ['暴雨', '⛈️'], 85: ['阵雪', '🌨️'], 86: ['强阵雪', '❄️'],
    95: ['雷阵雨', '⛈️'], 96: ['雷暴伴冰雹', '⛈️'], 99: ['强雷暴冰雹', '⛈️']
  };
  let weatherBusy = false;

  function wInfo(code, isDay) {
    const e = WCODE[code] || ['未知', '🌈'];
    return { text: e[0], icon: !isDay && e[2] ? e[2] : e[1] };
  }

  async function fetchJSON(url, ms) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, ms || 5000);
    try {
      const res = await Promise.race([
        fetch(url, ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), (ms || 5000) + 200))
      ]);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  const validLoc = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

  const LOCATORS = [
    async () => {
      const j = await fetchJSON('https://ipwho.is/', 4500);
      if (!j || j.success === false) throw new Error('ipwho fail');
      return { city: j.city || j.region || '', lat: Number(j.latitude), lon: Number(j.longitude) };
    },
    async () => {
      const j = await fetchJSON('https://get.geojs.io/v1/ip/geo.json', 4500);
      return { city: j.city || j.region || '', lat: Number(j.latitude), lon: Number(j.longitude) };
    },
    async () => {
      const j = await fetchJSON('https://ipapi.co/json/', 4500);
      if (j && j.error) throw new Error('ipapi fail');
      return { city: j.city || j.region || '', lat: Number(j.latitude), lon: Number(j.longitude) };
    }
  ];

  async function locate() {
    for (const fn of LOCATORS) {
      try {
        const loc = await fn();
        if (loc && validLoc(loc.lat, loc.lon)) return loc;
      } catch (_) { /* 尝试下一个定位源 */ }
    }
    return null;
  }

  async function forecast(lat, lon) {
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(3) + '&longitude=' + lon.toFixed(3) +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day&timezone=auto';
    const j = await fetchJSON(url, 6000);
    const c = j && j.current;
    if (!c || typeof c.temperature_2m !== 'number') throw new Error('weather data invalid');
    return {
      temp: Math.round(c.temperature_2m),
      feels: typeof c.apparent_temperature === 'number' ? Math.round(c.apparent_temperature) : null,
      hum: typeof c.relative_humidity_2m === 'number' ? Math.round(c.relative_humidity_2m) : null,
      code: c.weather_code,
      isDay: c.is_day === 1
    };
  }

  function renderWeather(d) {
    const box = $('#weatherBody');
    if (!box) return;
    const info = wInfo(d.code, d.isDay);
    const extra = [];
    if (d.feels != null) extra.push('体感 ' + d.feels + '°');
    if (d.hum != null) extra.push('湿度 ' + d.hum + '%');
    box.innerHTML =
      '<div class="weather-main"><span class="weather-icon" aria-hidden="true">' + info.icon + '</span>' +
      '<span class="weather-temp">' + esc(d.temp) + '<sup>°C</sup></span></div>' +
      '<p class="weather-city">📍 ' + esc(d.city || '未知城市') +
      (d.fallback ? '<span class="weather-tag">默认城市</span>' : '') + '</p>' +
      '<p class="weather-desc">' + esc(info.text) + '</p>' +
      '<div class="weather-extra">' + extra.map((t) => '<span>' + esc(t) + '</span>').join('') + '</div>';
  }

  function renderWeatherOffline() {
    const box = $('#weatherBody');
    if (box) box.innerHTML = '<div class="weather-off"><b>😽</b>天气小猫打盹中<br><small>点击卡片再试一次</small></div>';
  }

  function renderWeatherLoading() {
    const box = $('#weatherBody');
    if (box) box.innerHTML = '<div class="w-loading"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>';
  }

  async function loadWeather(force) {
    if (weatherBusy) return;
    const cached = ls.get(WEATHER_KEY, null);
    if (!force && cached && cached.data && Date.now() - cached.ts < WEATHER_TTL) {
      renderWeather(cached.data);
      return;
    }
    weatherBusy = true;
    renderWeatherLoading();
    let data = null;
    try {
      const loc = await locate();
      if (loc) {
        try {
          data = await forecast(loc.lat, loc.lon);
          data.city = loc.city || '你的城市';
          data.fallback = false;
        } catch (_) { data = null; }
      }
      if (!data) {
        const fb = DEF.weatherFallback || { city: '上海', latitude: 31.2304, longitude: 121.4737 };
        try {
          data = await forecast(Number(fb.latitude), Number(fb.longitude));
          data.city = fb.city;
          data.fallback = true;
        } catch (_) { data = null; }
      }
    } finally {
      weatherBusy = false;
    }
    if (data) {
      renderWeather(data);
      ls.set(WEATHER_KEY, { ts: Date.now(), data });
    } else if (cached && cached.data) {
      renderWeather(cached.data);
    } else {
      renderWeatherOffline();
    }
  }

  function initWeather() {
    const card = $('#wWeather');
    if (card) {
      card.addEventListener('click', () => {
        if (weatherBusy) return;
        KD.toast('正在为你刷新天气～', 'info', 1600);
        loadWeather(true);
      });
    }
    loadWeather(false);
  }

  /* =========================================================================
   * 3. 重要倒数日
   * ======================================================================= */
  function renderCountdown() {
    const box = $('#countdownBody');
    if (!box) return;
    const list = (KD.state && KD.state.countdowns ? KD.state.countdowns : [])
      .map((c) => Object.assign({}, c, { days: daysUntil(c.target_date) }))
      .filter((c) => Number.isFinite(c.days) && c.days >= 0)
      .sort((a, b) => (b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0) || a.days - b.days);

    if (!list.length) {
      box.innerHTML = '<div class="cd-empty"><span class="cd-empty-ico">🎀</span><p>暂时没有要等待的日子～</p>' +
        '<small>那就把今天过成值得纪念的一天吧</small></div>';
      return;
    }
    const main = list[0];
    const rest = list.slice(1, 3);
    const d = parseDate(main.target_date);
    const week = d ? WEEK[d.getDay()] : '';
    box.innerHTML =
      '<div class="cd-main">' +
      (main.is_pinned ? '<span class="cd-pin">📌 置顶</span>' : '') +
      '<p class="cd-title" title="' + esc(main.title) + '">' + esc(main.title || '未命名日程') + '</p>' +
      '<div class="cd-days">' +
      (main.days === 0 ? '<b class="cd-today">就是今天！🎉</b>' : '<span>还有</span><b>' + main.days + '</b><span>天</span>') +
      '</div><p class="cd-date">' + esc(main.target_date) + ' · ' + week + '</p></div>' +
      (rest.length
        ? '<ul class="cd-rest">' + rest.map((c) =>
          '<li><span>' + (c.is_pinned ? '📌 ' : '') + esc(c.title || '未命名') + '</span><b>' +
          (c.days === 0 ? '今天' : c.days + ' 天') + '</b></li>').join('') + '</ul>'
        : '');
  }

  /* =========================================================================
   * 4. 今日好运签（按本地日期锁定，每天 1 次）
   * ======================================================================= */
  const FORTUNE_KEY = 'kd_fortune_v1';
  const LOTS = [
    { level: '大吉', title: '霓虹心动签', text: '今天的你自带粉色滤镜，走到哪里都闪闪发光。勇敢说出想说的话，宇宙会温柔回应你。', yi: '穿亮色 · 表白 · 拍照', ji: '自我怀疑', color: '芭比粉', item: '蝴蝶结发夹' },
    { level: '大吉', title: '星光暴击签', text: '好运像流星雨一样砸中你！搁置已久的计划今天推进会格外顺利，记得给自己一个大大的拥抱。', yi: '开新坑 · 做决定', ji: '拖延', color: '星空紫', item: '亮片小包' },
    { level: '大吉', title: '甜酷女王签', text: '气场全开的一天，温柔与锋芒你都拿捏得刚刚好。别人看你的眼神里写满了“好酷好可爱”。', yi: '面试 · 谈判 · 社交', ji: '过度谦虚', color: '午夜黑', item: '银色耳钉' },
    { level: '大吉', title: '锦鲤猫猫签', text: '被幸运小猫选中啦！今天抽奖、抢票、蹲新品都有隐藏加成，喵～', yi: '抽奖 · 抢购', ji: '犹豫不决', color: '樱花粉', item: '猫爪钥匙扣' },
    { level: '中吉', title: '午夜甜酷签', text: '白天低调蓄力，夜晚灵感爆发。适合独处充电，写点东西、画点东西，都会很有感觉。', yi: '夜读 · 创作', ji: '熬太晚', color: '深莓红', item: '香薰蜡烛' },
    { level: '中吉', title: '草莓奶昔签', text: '小确幸接连不断：好喝的饮料、刚好的公交、朋友突然的问候。把今天的甜收藏起来吧。', yi: '约饭 · 下午茶', ji: '暴饮暴食', color: '奶油白', item: '草莓发圈' },
    { level: '中吉', title: '粉钻好运签', text: '你的努力正在悄悄发光，今天会收到一点点肯定。别着急，闪耀只是时间问题。', yi: '学习 · 复盘', ji: '和别人比较', color: '粉钻色', item: '小镜子' },
    { level: '中吉', title: '蝴蝶结封印签', text: '把烦恼打包系上蝴蝶结，丢进今天的垃圾桶。轻装上阵的你，脚步会特别轻快。', yi: '断舍离 · 整理', ji: '翻旧账', color: '黑粉撞色', item: '缎带' },
    { level: '小吉', title: '猫耳耳机签', text: '戴上耳机，世界只剩你喜欢的旋律。今天适合把注意力留给自己，效率会出乎意料地高。', yi: '专注 · 听歌', ji: '分心刷屏', color: '雾霾紫', item: '猫耳耳机' },
    { level: '小吉', title: '软糖护盾签', text: '有点小波折也没关系，你的可爱是最坚固的护盾。深呼吸，一切都会软软地过去。', yi: '慢下来 · 喝水', ji: '钻牛角尖', color: '果冻粉', item: '水果软糖' },
    { level: '小吉', title: '云朵枕头签', text: '身体在提醒你该休息了。早点睡、少熬夜，明天的你会感谢今天的温柔。', yi: '早睡 · 泡澡', ji: '硬撑', color: '云朵白', item: '眼罩' },
    { level: '小吉', title: '晚风散步签', text: '傍晚出门走走吧，晚风会把坏心情吹散，说不定还能偶遇一只可爱的猫。', yi: '散步 · 拍晚霞', ji: '宅一整天', color: '晚霞橘粉', item: '帆布包' },
    { level: '吉', title: '黑色蕾丝签', text: '神秘感是今天的关键词。少说多做，把惊喜留到最后揭晓，会收获满满的掌声。', yi: '低调行事', ji: '剧透自己', color: '蕾丝黑', item: '黑色丝带' },
    { level: '吉', title: '月光便利店签', text: '平凡的一天也藏着小美好，比如便利店里刚好剩下最后一个你爱的布丁。', yi: '犒劳自己', ji: '过度节省', color: '月光银', item: '布丁' },
    { level: '吉', title: '樱花电波签', text: '和某个人的脑电波突然对上了！主动发条消息吧，聊天会意外地投缘。', yi: '联系老友', ji: '已读不回', color: '樱花粉', item: '贴纸' },
    { level: '末吉', title: '慢慢来签', text: '今天节奏可能慢一点，但慢慢来也是一种可爱。允许自己不完美，好运正在排队赶来。', yi: '休整 · 发呆', ji: '焦虑', color: '奶茶色', item: '毛绒挂件' }
  ];

  function getFortune() {
    const r = ls.get(FORTUNE_KEY, null);
    if (r && r.date === todayStr() && Number.isInteger(r.idx) && LOTS[r.idx]) return r;
    return null;
  }

  function refreshFortuneStatus() {
    const st = $('#fortuneStatus');
    const btn = $('#fortuneBtn');
    if (!st || !btn) return;
    const r = getFortune();
    if (r) {
      const lot = LOTS[r.idx];
      st.innerHTML = '今日 · <b>' + esc(lot.level) + '</b> · ' + esc(lot.title);
      btn.textContent = '回顾今日签';
      btn.classList.add('is-ghost');
    } else {
      st.textContent = '每天一次，抽取你的甜酷运势';
      btn.textContent = '摇一摇抽签';
      btn.classList.remove('is-ghost');
    }
  }

  function showFortune(idx, review) {
    const lot = LOTS[idx];
    const card = $('#fortuneCard');
    if (!lot || !card) return;
    card.innerHTML =
      '<p class="fc-date">今日好运签 · ' + esc(todayStr()) + '</p>' +
      '<div class="fc-level">' + esc(lot.level) + '</div>' +
      '<h3 class="fc-title">' + esc(lot.title) + '</h3>' +
      '<p class="fc-text">' + esc(lot.text) + '</p>' +
      '<div class="fc-grid">' +
      '<div class="fc-cell yi"><span>宜</span><b>' + esc(lot.yi) + '</b></div>' +
      '<div class="fc-cell ji"><span>忌</span><b>' + esc(lot.ji) + '</b></div>' +
      '<div class="fc-cell"><span>幸运色</span><b>' + esc(lot.color) + '</b></div>' +
      '<div class="fc-cell"><span>幸运物</span><b>' + esc(lot.item) + '</b></div>' +
      '</div>' +
      '<p class="fc-note' + (review ? ' review' : '') + '">' +
      (review ? '今天已经抽过啦～明天零点自动解锁新签文 🔒' : '签文已封印至今晚 24:00，明天再来抽新的吧 🎀') + '</p>';
    KD.openLayer($('#fortuneModal'));
  }

  function initFortune() {
    const btn = $('#fortuneBtn');
    if (!btn) return;
    refreshFortuneStatus();
    let drawing = false;
    btn.addEventListener('click', () => {
      if (drawing) return;
      const r = getFortune();
      if (r) { showFortune(r.idx, true); return; }
      drawing = true;
      btn.disabled = true;
      const tube = $('#fortuneTube');
      if (tube) {
        tube.classList.remove('shaking');
        void tube.getBoundingClientRect();
        tube.classList.add('shaking');
      }
      setTimeout(() => {
        const idx = Math.floor(Math.random() * LOTS.length);
        ls.set(FORTUNE_KEY, { date: todayStr(), idx });
        drawing = false;
        btn.disabled = false;
        if (tube) tube.classList.remove('shaking');
        refreshFortuneStatus();
        showFortune(idx, false);
        if (KD.fx) {
          const rect = btn.getBoundingClientRect();
          KD.fx.sparkle(rect.left + rect.width / 2, rect.top);
        }
      }, 950);
    });
  }

  /* =========================================================================
   * 5. 白噪音 / 轻音乐播放器（默认静音，绝不自动播放）
   * ======================================================================= */
  const Player = (function () {
    const NOISE_GAIN = 0.55;
    let list = [];
    let idx = 0;
    let loadedIdx = -1;
    let playing = false;
    let loading = false;
    let audio = null;
    let actx = null;
    let master = null;
    let noise = null;
    const bufCache = {};
    let vol = clampVol(ls.get('kd_volume', 0.6));
    let failStreak = 0;
    let watchdog = 0;
    let token = 0;
    let el = {};

    function clampVol(v) {
      v = Number(v);
      return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.6;
    }

    function init() {
      el = {
        root: $('#player'), fab: $('#playerFab'), panel: $('#playerPanel'),
        title: $('#plTitle'), sub: $('#plSub'), play: $('#plPlay'), prev: $('#plPrev'), next: $('#plNext'),
        volume: $('#plVolume'), volVal: $('#plVolVal'), list: $('#plList'), close: $('#plClose')
      };
      if (!el.root || !el.fab || !el.panel) return;
      el.fab.addEventListener('click', () => togglePanel());
      el.close.addEventListener('click', () => togglePanel(false));
      el.play.addEventListener('click', toggle);
      el.prev.addEventListener('click', () => userStart(idx - 1));
      el.next.addEventListener('click', () => userStart(idx + 1));
      paintVolume();
      el.volume.addEventListener('input', () => setVolume(Number(el.volume.value) / 100));
      el.list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-i]');
        if (!b) return;
        const i = Number(b.dataset.i);
        if (i === idx && loadedIdx === idx) toggle();
        else userStart(i);
      });
      document.addEventListener('pointerdown', (e) => {
        if (el.root.classList.contains('open') && !el.root.contains(e.target)) togglePanel(false);
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && el.root.classList.contains('open')) togglePanel(false);
      });
      build([]);
    }

    function togglePanel(force) {
      const open = typeof force === 'boolean' ? force : !el.root.classList.contains('open');
      el.root.classList.toggle('open', open);
      el.fab.setAttribute('aria-expanded', String(open));
      el.panel.setAttribute('aria-hidden', String(!open));
      if (open) el.panel.removeAttribute('inert');
      else el.panel.setAttribute('inert', '');
    }

    /** 合并预置音频 + 数据库 is_active=true 的音频 */
    function build(dbAudios) {
      const presets = (DEF.presetAudios || []).map((p) => Object.assign({ preset: true }, p));
      const custom = (dbAudios || [])
        .map((a) => ({
          id: a.id,
          title: String(a.title || '').trim() || '未命名音频',
          kind: 'url',
          audio_url: safeUrl(a.audio_url),
          preset: false
        }))
        .filter((a) => /^https?:\/\//i.test(a.audio_url));
      const cur = loadedIdx > -1 ? list[loadedIdx] : list[idx];
      list = presets.concat(custom);
      if (cur) {
        const ni = list.findIndex((x) => String(x.id) === String(cur.id) && x.audio_url === cur.audio_url);
        if (ni > -1) {
          if (loadedIdx > -1) loadedIdx = ni;
          idx = ni;
        } else {
          if (loadedIdx > -1) teardown();
          idx = 0;
        }
      }
      if (idx >= list.length) idx = 0;
      renderList();
      renderNow();
    }

    function renderList() {
      if (!el.list) return;
      el.list.innerHTML = list.length
        ? list.map((t, i) => {
          const tag = t.preset ? (t.kind === 'noise' ? '白噪' : '轻音') : '自定义';
          const cls = t.preset ? t.kind : 'custom';
          return '<li><button type="button" class="pl-item" data-i="' + i + '" title="' + esc(t.title) + '">' +
            '<span class="pl-tag pl-tag-' + cls + '">' + tag + '</span>' +
            '<span class="pl-name">' + esc(t.title) + '</span>' +
            '<span class="pl-eq" aria-hidden="true"><i></i><i></i><i></i></span></button></li>';
        }).join('')
        : '<li class="pl-empty">歌单空空的～</li>';
    }

    function renderNow() {
      if (!el.root) return;
      const t = list[idx];
      el.title.textContent = t ? t.title : '暂无音频';
      el.sub.textContent = loading
        ? '加载中，请稍候…'
        : playing
          ? (t && t.kind === 'noise' ? '正在播放 · 本地实时生成的治愈声' : '正在播放 · 轻音乐')
          : '已暂停 · 默认静音，点击播放';
      el.root.classList.toggle('is-playing', playing);
      el.play.classList.toggle('is-playing', playing);
      el.play.setAttribute('aria-label', playing ? '暂停' : '播放');
      $$('.pl-item', el.list).forEach((b) => {
        const i = Number(b.dataset.i);
        b.classList.toggle('active', i === idx);
        b.classList.toggle('playing', i === idx && playing);
      });
    }

    function toggle() {
      if (!list.length) return;
      if (playing) pause();
      else if (loadedIdx === idx) resume();
      else userStart(idx);
    }

    function userStart(i) {
      failStreak = 0;
      start(i);
    }

    function start(i) {
      if (!list.length) return;
      teardown();
      idx = ((i % list.length) + list.length) % list.length;
      loadedIdx = idx;
      const t = list[idx];
      const my = ++token;
      if (t.kind === 'noise') startNoise(t, my);
      else startUrl(t, my);
      renderNow();
    }

    function startUrl(t, my) {
      loading = true;
      playing = false;
      const a = new Audio();
      audio = a;
      a.preload = 'auto';
      a.volume = vol;
      const mine = () => my === token && audio === a;
      a.addEventListener('playing', () => {
        if (!mine()) return;
        clearTimeout(watchdog);
        failStreak = 0;
        loading = false;
        playing = true;
        renderNow();
      });
      a.addEventListener('pause', () => {
        if (!mine()) return;
        playing = false;
        loading = false;
        renderNow();
      });
      a.addEventListener('waiting', () => {
        if (!mine()) return;
        loading = true;
        renderNow();
      });
      a.addEventListener('ended', () => {
        if (!mine()) return;
        start(idx + 1);
      });
      a.addEventListener('error', () => {
        if (!mine()) return;
        fail(t);
      });
      watchdog = setTimeout(() => {
        if (mine() && !playing) fail(t);
      }, 15000);
      a.src = t.audio_url;
      let p;
      try { p = a.play(); } catch (e) { fail(t); return; }
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (!mine()) return;
          if (err && err.name === 'AbortError') return;
          if (err && err.name === 'NotAllowedError') {
            clearTimeout(watchdog);
            loading = false;
            playing = false;
            renderNow();
            KD.toast('浏览器拦截了播放，请再点一次播放键 🎧', 'info');
            return;
          }
          fail(t);
        });
      }
    }

    function makeNoise(ac, type) {
      const sec = 10;
      const len = Math.floor(ac.sampleRate * sec);
      const buf = ac.createBuffer(2, len, ac.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          if (type === 'white') {
            d[i] = w * 0.22;
          } else if (type === 'pink') {
            b0 = 0.99886 * b0 + w * 0.0555179;
            b1 = 0.99332 * b1 + w * 0.0750759;
            b2 = 0.96900 * b2 + w * 0.1538520;
            b3 = 0.86650 * b3 + w * 0.3104856;
            b4 = 0.55000 * b4 + w * 0.5329522;
            b5 = -0.7616 * b5 - w * 0.0168980;
            d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09;
            b6 = w * 0.115926;
          } else {
            last = (last + 0.02 * w) / 1.02;
            d[i] = last * 3.2;
          }
        }
        const fade = Math.floor(ac.sampleRate * 0.03);
        for (let i = 0; i < fade; i++) {
          const k = i / fade;
          d[i] *= k;
          d[len - 1 - i] *= k;
        }
      }
      return buf;
    }

    function startNoise(t, my) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { fail(t); return; }
      try {
        if (!actx) {
          actx = new AC();
          master = actx.createGain();
          master.connect(actx.destination);
        }
        if (actx.state === 'suspended') actx.resume().catch(() => {});
        const buf = bufCache[t.noise] || (bufCache[t.noise] = makeNoise(actx, t.noise));
        const src = actx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const nodes = [src];
        let tail = src;
        let lfo = null;
        if (t.noise === 'waves') {
          const lp = actx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 1100;
          const wg = actx.createGain();
          wg.gain.value = 0.55;
          lfo = actx.createOscillator();
          lfo.frequency.value = 0.09;
          const lg = actx.createGain();
          lg.gain.value = 0.42;
          lfo.connect(lg);
          lg.connect(wg.gain);
          src.connect(lp);
          lp.connect(wg);
          tail = wg;
          nodes.push(lp, wg, lfo, lg);
        } else if (t.noise === 'pink') {
          const lp = actx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 6000;
          src.connect(lp);
          tail = lp;
          nodes.push(lp);
        }
        tail.connect(master);
        const now = actx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(0.0001, now);
        master.gain.linearRampToValueAtTime(vol * NOISE_GAIN, now + 0.9);
        src.start();
        if (lfo) lfo.start();
        if (my !== token) {
          nodes.forEach((n) => { try { n.disconnect(); } catch (_) { /* ignore */ } });
          return;
        }
        noise = { src, lfo, nodes };
        failStreak = 0;
        loading = false;
        playing = true;
      } catch (e) {
        console.warn('[KittyDark] 白噪音生成失败', e);
        fail(t);
      }
    }

    function pause() {
      clearTimeout(watchdog);
      const t = list[loadedIdx];
      if (t && t.kind === 'noise') {
        if (actx) actx.suspend().catch(() => {});
      } else if (audio) {
        audio.pause();
      }
      playing = false;
      loading = false;
      renderNow();
    }

    function resume() {
      const t = list[loadedIdx];
      if (!t) { userStart(idx); return; }
      if (t.kind === 'noise') {
        if (actx && noise) {
          actx.resume().catch(() => {});
          playing = true;
          renderNow();
        } else {
          userStart(idx);
        }
        return;
      }
      if (!audio) { userStart(idx); return; }
      const my = token;
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (my !== token) return;
          if (err && err.name === 'AbortError') return;
          fail(t);
        });
      }
    }

    function teardown() {
      clearTimeout(watchdog);
      if (audio) {
        const a = audio;
        audio = null;
        try {
          a.pause();
          a.removeAttribute('src');
          a.load();
        } catch (_) { /* ignore */ }
      }
      if (noise) {
        try { noise.src.stop(); } catch (_) { /* ignore */ }
        try { if (noise.lfo) noise.lfo.stop(); } catch (_) { /* ignore */ }
        noise.nodes.forEach((n) => { try { n.disconnect(); } catch (_) { /* ignore */ } });
        noise = null;
      }
      if (actx && actx.state === 'suspended') actx.resume().catch(() => {});
      loadedIdx = -1;
      playing = false;
      loading = false;
    }

    /** 外链失效 / 跨域受限：Toast 提示并自动切下一首；整张歌单都失败则停止 */
    function fail(t) {
      teardown();
      failStreak++;
      renderNow();
      const my = token;
      if (failStreak >= list.length) {
        failStreak = 0;
        KD.toast('歌单里的音频暂时都无法播放，小猫先帮你保持安静啦 🤫', 'error', 3800);
        return;
      }
      KD.toast('「' + t.title + '」暂时无法播放（链接失效或跨域受限），已为你切到下一首', 'error', 3400);
      setTimeout(() => {
        if (my === token) start(idx + 1);
      }, 700);
    }

    function paintVolume() {
      if (!el.volume) return;
      const v = Math.round(vol * 100);
      el.volume.value = String(v);
      el.volume.style.setProperty('--val', v + '%');
      el.volVal.textContent = String(v);
    }

    function setVolume(v) {
      vol = clampVol(v);
      paintVolume();
      if (audio) audio.volume = vol;
      if (master && actx) {
        master.gain.cancelScheduledValues(actx.currentTime);
        master.gain.setValueAtTime(Math.max(0.0001, vol * NOISE_GAIN), actx.currentTime);
      }
      ls.set('kd_volume', vol);
    }

    return { init, build, toggle, pause };
  })();

  /* =========================================================================
   * 6. 导出
   * ======================================================================= */
  KD.Widgets = {
    init() {
      initClock();
      initWeather();
      initFortune();
      Player.init();
      renderCountdown();
    },
    onData(state) {
      renderCountdown();
      Player.build((state && state.audios) || []);
    },
    renderCountdown,
    player: Player
  };
})();
