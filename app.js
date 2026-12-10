/* 脉迹 Vital Trace — 生理指标记录与分析 */
(function () {
  'use strict';

  var STORE_KEY = 'vitaltrace_records_v1';
  var SETTINGS_KEY = 'vitaltrace_settings_v1';

  var TYPES = {
    bp:      { name: '血压', unit: 'mmHg', color: '#FF5C72', icon: 'bp' },
    hr:      { name: '心率', unit: 'bpm', color: '#00D4FF', icon: 'hr' },
    glucose: { name: '血糖', unit: 'mmol/L', color: '#A082FF', icon: 'glucose' },
    spo2:    { name: '血氧', unit: '%', color: '#2BD4A0', icon: 'spo2' },
    temp:    { name: '体温', unit: '°C', color: '#FFB547', icon: 'temp' },
    weight:  { name: '体重', unit: 'kg', color: '#5B8CFF', icon: 'weight' }
  };

  var ICONS = {
    bp: '<path d="M3 12h3.5l2-5 3.5 10 2.5-7 1.7 2H21"/>',
    hr: '<path d="M20.8 5.6a5.5 5.5 0 00-7.8 0L12 6.6l-1-1a5.5 5.5 0 00-7.8 7.8L12 22l8.8-8.6a5.5 5.5 0 000-7.8z"/>',
    glucose: '<path d="M12 2.5s6 6.8 6 11a6 6 0 01-12 0c0-4.2 6-11 6-11z"/><path d="M9.5 14.5h5"/>',
    spo2: '<circle cx="12" cy="12" r="9"/><path d="M5 13h3l2-4 2.5 7 2-5 1.5 2H19"/>',
    temp: '<path d="M14 14.8V5a2 2 0 10-4 0v9.8a4 4 0 104 0z"/><path d="M12 9v7"/>',
    weight: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 12a3 3 0 016 0M12 12l2-2"/>'
  };

  function iconSvg(type, extraClass) {
    return '<svg class="' + (extraClass || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + ICONS[type] + '</svg>';
  }

  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  var state = {
    records: [],
    settings: { targetSys: 120, targetDia: 80, targetGlucose: 6.1 },
    trendType: 'bp',
    trendDays: 7,
    recordFilter: 'all',
    sheetType: 'bp'
  };

  /* ---------------- storage ---------------- */
  function load() {
    try {
      var r = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
      state.records = Array.isArray(r) ? r : [];
    } catch (e) { state.records = []; }
    try {
      var s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      if (s) state.settings = Object.assign(state.settings, s);
    } catch (e) {}
  }
  function saveRecords() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.records)); }
    catch (e) { toast('存储空间不足，记录未保存'); }
  }
  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  }

  /* ---------------- utils ---------------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function shortDate(ts) {
    var d = new Date(ts);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }
  function timeStr(ts) {
    var d = new Date(ts);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function localInputValue(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function relativeTime(ts) {
    var diff = Date.now() - ts;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 604800000) return Math.floor(diff / 86400000) + ' 天前';
    return shortDate(ts);
  }
  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function sorted() {
    return state.records.slice().sort(function (a, b) { return b.ts - a.ts; });
  }
  function latestOf(type) {
    var found = null;
    state.records.forEach(function (r) {
      if (r.type === type && (!found || r.ts > found.ts)) found = r;
    });
    return found;
  }
  function numericOf(r) {
    if (!r) return null;
    var v = r.values || {};
    switch (r.type) {
      case 'bp': return Number(v.sys);
      case 'hr': return Number(v.bpm);
      case 'glucose': return Number(v.value);
      case 'spo2': return Number(v.value);
      case 'temp': return Number(v.value);
      case 'weight': return Number(v.value);
      default: return null;
    }
  }

  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /* ---------------- evaluation ---------------- */
  function evaluate(r) {
    if (!r) return { label: '暂无记录', level: 'dim' };
    var v = r.values || {};
    var s = state.settings;
    switch (r.type) {
      case 'bp': {
        var sys = Number(v.sys), dia = Number(v.dia);
        if (!sys || !dia) return { label: '数据不全', level: 'dim' };
        if (sys < 90 || dia < 60) return { label: '偏低', level: 'warn', tip: '血压偏低，注意有无头晕乏力，起身时放缓动作。' };
        if (sys >= 140 || dia >= 90) return { label: '偏高', level: 'danger', tip: '血压达到高血压区间，建议安静休息后复测并咨询医生。' };
        if (sys > s.targetSys || dia > s.targetDia) return { label: '正常高值', level: 'warn', tip: '血压处于正常高值，建议控制盐摄入、规律运动并持续监测。' };
        return { label: '正常', level: 'ok', tip: '血压处于理想范围，继续保持规律作息。' };
      }
      case 'hr': {
        var b = Number(v.bpm);
        if (!b) return { label: '数据不全', level: 'dim' };
        if (b < 50) return { label: '过缓', level: 'danger', tip: '心率明显偏慢，如伴随胸闷头晕请及时就医。' };
        if (b < 60) return { label: '偏缓', level: 'warn', tip: '静息心率偏慢，运动员常见；若非长期运动人群请留意。' };
        if (b > 100) return { label: '偏快', level: 'warn', tip: '静息心率偏快，近期注意咖啡因、压力与睡眠。' };
        return { label: '正常', level: 'ok', tip: '静息心率处于正常范围。' };
      }
      case 'glucose': {
        var g = Number(v.value), mode = v.mode || 'fasting';
        var hi = mode === 'fasting' ? Number(s.targetGlucose) : 7.8;
        var low = 3.9;
        if (g < low) return { label: '偏低', level: 'danger', tip: '血糖偏低，及时补充糖分并查找原因。' };
        if (g > hi + (mode === 'fasting' ? 0.9 : 3.3)) return { label: '偏高', level: 'danger', tip: '血糖明显偏高，建议复查并咨询医生。' };
        if (g > hi) return { label: '略高', level: 'warn', tip: '血糖略高于参考值，注意饮食结构并加强监测。' };
        return { label: '正常', level: 'ok', tip: '血糖处于参考范围内。' };
      }
      case 'spo2': {
        var o = Number(v.value);
        if (!o) return { label: '数据不全', level: 'dim' };
        if (o < 93) return { label: '偏低', level: 'danger', tip: '血氧明显偏低，请尽快就医。' };
        if (o < 95) return { label: '略低', level: 'warn', tip: '血氧略低于常见参考值，注意呼吸状况并复测。' };
        return { label: '正常', level: 'ok', tip: '血氧饱和度正常。' };
      }
      case 'temp': {
        var t = Number(v.value);
        if (t < 36) return { label: '偏低', level: 'warn', tip: '体温偏低，注意保暖。' };
        if (t > 37.3) return { label: '发热', level: 'danger', tip: '体温偏高，注意补水休息，持续发热请就医。' };
        return { label: '正常', level: 'ok', tip: '体温正常。' };
      }
      default: return { label: '已记录', level: 'dim' };
    }
  }

  function displayValue(r) {
    var v = r.values || {};
    switch (r.type) {
      case 'bp': return { main: v.sys + '/' + v.dia, unit: 'mmHg', extra: v.pulse ? '脉搏 ' + v.pulse + ' bpm' : '' };
      case 'hr': return { main: String(v.bpm), unit: 'bpm', extra: '' };
      case 'glucose': return { main: Number(v.value).toFixed(1), unit: 'mmol/L', extra: (v.mode || 'fasting') === 'fasting' ? '空腹' : (v.mode === 'postmeal' ? '餐后 2 小时' : '随机') };
      case 'spo2': return { main: String(v.value), unit: '%', extra: '' };
      case 'temp': return { main: Number(v.value).toFixed(1), unit: '°C', extra: '' };
      case 'weight': return { main: Number(v.value).toFixed(1), unit: 'kg', extra: '' };
      default: return { main: '--', unit: '', extra: '' };
    }
  }

  /* ---------------- dashboard ---------------- */
  function sparkline(values, color) {
    if (!values || values.length < 2) return '';
    var v = values.slice(-12);
    var min = Math.min.apply(null, v), max = Math.max.apply(null, v);
    var span = max - min || 1;
    var pts = v.map(function (val, i) {
      var x = 2 + i * (96 / (v.length - 1));
      var y = 23 - ((val - min) / span) * 19;
      return x.toFixed(1) + ',' + y.toFixed(1);
    });
    var last = pts[pts.length - 1].split(',');
    return '<svg viewBox="0 0 100 26" preserveAspectRatio="none">' +
      '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + color + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>' +
      '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="2.4" fill="' + color + '"/></svg>';
  }

  function renderDashboard() {
    var hour = new Date().getHours();
    $('#greetingText').textContent = (hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好') + '，Willy';
    var d = new Date();
    $('#dateBadge').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + ['周日','周一','周二','周三','周四','周五','周六'][d.getDay()];

    var cards = ['bp', 'hr', 'glucose', 'spo2'].map(function (type) {
      var r = latestOf(type);
      var ev = evaluate(r);
      var dv = r ? displayValue(r) : { main: '--', unit: TYPES[type].unit, extra: '' };
      var series = state.records.filter(function (x) { return x.type === type; }).sort(function (a, b) { return a.ts - b.ts; }).map(numericOf).filter(function (n) { return isFinite(n); });
      var colorMap = { bp: 'red', hr: 'cyan', glucose: 'purple', spo2: 'green' };
      return '<button class="vital-card" data-type="' + type + '">' +
        '<div class="vital-top">' +
          '<div class="vital-icon ' + colorMap[type] + '">' + iconSvg(type) + '</div>' +
          '<span class="vital-name">' + TYPES[type].name + '</span>' +
        '</div>' +
        '<div class="vital-value">' + escapeHtml(dv.main) + (r ? '<small>' + dv.unit + '</small>' : '') + '</div>' +
        '<div class="vital-meta"><span class="status-pill status-' + ev.level + '">' + ev.label + '</span>' +
          '<span class="vital-time">' + (r ? relativeTime(r.ts) : '待记录') + '</span></div>' +
        (series.length > 1 ? '<div class="spark">' + sparkline(series, TYPES[type].color) + '</div>' : '') +
      '</button>';
    }).join('');
    $('#vitalsGrid').innerHTML = cards;
    $$('.vital-card', $('#vitalsGrid')).forEach(function (btn) {
      btn.addEventListener('click', function () { openSheet(btn.dataset.type); });
    });

    var core = ['bp', 'hr', 'glucose', 'spo2'].map(latestOf);
    var recorded = core.filter(Boolean).length;
    var score = null;
    if (recorded > 0) {
      score = 100;
      core.forEach(function (r) {
        if (!r) return;
        var ev = evaluate(r);
        if (ev.level === 'danger') score -= 22;
        else if (ev.level === 'warn') score -= 10;
      });
      score = Math.max(30, score);
    }
    var ring = $('#scoreRing');
    var color = score == null ? '#647690' : score >= 85 ? '#2BD4A0' : score >= 65 ? '#FFB547' : '#FF5C72';
    ring.style.background = 'conic-gradient(' + color + ' ' + ((score || 0) * 3.6) + 'deg, rgba(255,255,255,.07) 0deg)';
    $('#scoreValue').textContent = score == null ? '--' : score;
    $('#scoreValue').style.color = color;

    if (score == null) {
      $('#heroTitle').textContent = '从今天开始记录';
      $('#heroDesc').textContent = '录入血压、心率、血糖等数据，系统会实时评估指标状态并给出建议。';
    } else if (score >= 85) {
      $('#heroTitle').textContent = '各项指标保持得不错';
      $('#heroDesc').textContent = '已记录 ' + recorded + ' 项核心指标，多数处于参考范围内，继续保持。';
    } else if (score >= 65) {
      $('#heroTitle').textContent = '有 ' + core.filter(function (r) { return r && evaluate(r).level === 'warn'; }).length + ' 项指标需要留意';
      $('#heroDesc').textContent = '部分指标偏离参考范围，建议调整生活方式并在几天后复测。';
    } else {
      $('#heroTitle').textContent = '建议关注异常指标';
      $('#heroDesc').textContent = '检测到明显偏离参考范围的数据，建议尽快复测，必要时咨询医生。';
    }

    var tips = [];
    core.forEach(function (r) {
      if (!r) return;
      var ev = evaluate(r);
      if (ev.tip && ev.level !== 'ok' && ev.level !== 'dim') tips.push(TYPES[r.type].name + '：' + ev.tip);
    });
    if (!tips.length) tips.push('健康成人建议每周至少 150 分钟中等强度有氧运动。');
    if (!tips.length || tips.length < 2) tips.push('测量血压前静坐 5 分钟，避免咖啡因和剧烈运动。');
    if (tips.length < 3) tips.push('血糖、血压等数据建议固定在每天同一时段测量，更便于对比。');
    $('#tipsList').innerHTML = tips.slice(0, 3).map(function (t) { return '<li>' + escapeHtml(t) + '</li>'; }).join('');
  }

  /* ---------------- trend chart ---------------- */
  function refBand(type) {
    switch (type) {
      case 'bp': return { lo: 60, hi: 120, label: '参考区间 60–120' };
      case 'hr': return { lo: 60, hi: 100, label: '参考区间 60–100' };
      case 'glucose': return { lo: 3.9, hi: 7.8, label: '参考区间 3.9–7.8' };
      case 'spo2': return { lo: 95, hi: 100, label: '参考区间 95–100' };
      default: return { lo: 0, hi: 100, label: '' };
    }
  }

  function renderTrend() {
    var type = state.trendType;
    var days = state.trendDays;
    var cutoff = Date.now() - days * 86400000;
    var data = state.records.filter(function (r) { return r.type === type && r.ts >= cutoff; })
      .sort(function (a, b) { return a.ts - b.ts; });

    $('#chartTitle').textContent = TYPES[type].name + '趋势';
    $('#chartSub').textContent = type === 'bp' ? '收缩压 / 舒张压 (mmHg)' : TYPES[type].name + ' (' + TYPES[type].unit + ')';
    $('#rangeHint').textContent = '近 ' + days + ' 天 · ' + data.length + ' 条记录';
    $('#chartLegend').innerHTML = type === 'bp'
      ? '<span class="legend-item"><i class="legend-dot" style="background:#FF5C72"></i>收缩压</span><span class="legend-item"><i class="legend-dot" style="background:#5B8CFF"></i>舒张压</span>'
      : '<span class="legend-item"><i class="legend-dot" style="background:' + TYPES[type].color + '"></i>' + TYPES[type].name + '</span>';

    var wrap = $('#chartWrap');
    var tooltip = $('#chartTooltip');
    if (!data.length) {
      wrap.innerHTML = '<div class="chart-tooltip" id="chartTooltip"></div><div class="empty-state" style="padding:50px 10px">' + iconSvg(type) + '<p>这段时间还没有数据</p><small>切换时间范围或去添加一条记录</small></div>';
      $('#trendStats').innerHTML = '';
      $('#trendAnalysis').textContent = '暂无足够数据，记录更多指标后这里会给出分析。';
      return;
    }

    var series = [];
    if (type === 'bp') {
      series = [
        { key: 'sys', color: '#FF5C72', values: data.map(function (r) { return Number(r.values.sys); }), name: '收缩压' },
        { key: 'dia', color: '#5B8CFF', values: data.map(function (r) { return Number(r.values.dia); }), name: '舒张压' }
      ];
    } else {
      series = [{ key: 'v', color: TYPES[type].color, values: data.map(numericOf), name: TYPES[type].name }];
    }

    var all = [];
    series.forEach(function (s) { all = all.concat(s.values.filter(function (v) { return isFinite(v); })); });
    var band = refBand(type);
    all.push(band.lo, band.hi);
    var min = Math.min.apply(null, all), max = Math.max.apply(null, all);
    var pad = Math.max(1, (max - min) * 0.12);
    min = type === 'spo2' ? Math.max(80, min - pad) : min - pad;
    max = max + pad;

    var W = 340, H = 190, L = 38, R = 12, T = 14, B = 28;
    var iw = W - L - R, ih = H - T - B;
    function X(i) { return data.length === 1 ? L + iw / 2 : L + i * iw / (data.length - 1); }
    function Y(v) { return T + (max - v) / (max - min || 1) * ih; }

    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">';
    for (var g = 0; g <= 4; g++) {
      var gv = min + (max - min) * (4 - g) / 4;
      var gy = T + ih * g / 4;
      svg += '<line x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" stroke="#22304A" stroke-width="1" stroke-dasharray="3 4"/>';
      svg += '<text x="' + (L - 7) + '" y="' + (gy + 3) + '" fill="#647690" font-size="9" text-anchor="end">' + (Math.round(gv * 10) / 10) + '</text>';
    }
    var by = Y(band.hi), by2 = Y(band.lo);
    if (by2 > by) svg += '<rect x="' + L + '" y="' + by + '" width="' + iw + '" height="' + (by2 - by) + '" fill="rgba(43,212,160,.055)"/>';

    series.forEach(function (s) {
      var pts = s.values.map(function (v, i) { return X(i).toFixed(1) + ',' + Y(v).toFixed(1); });
      if (pts.length === 1) {
        svg += '<circle cx="' + X(0) + '" cy="' + Y(s.values[0]) + '" r="4" fill="' + s.color + '"/>';
      } else {
        svg += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
      }
      s.values.forEach(function (v, i) {
        var label = shortDate(data[i].ts) + ' ' + timeStr(data[i].ts) + ' · ' + s.name + ' ' + v + (type === 'bp' ? ' mmHg' : ' ' + TYPES[type].unit);
        svg += '<circle class="chart-point" data-x="' + X(i) + '" data-y="' + Y(v) + '" data-label="' + escapeHtml(label) + '" cx="' + X(i) + '" cy="' + Y(v) + '" r="3.4" fill="' + s.color + '" stroke="#0F1624" stroke-width="1.5" style="cursor:pointer"/>';
      });
    });

    [0, Math.floor((data.length - 1) / 2), data.length - 1].filter(function (v, i, a) { return a.indexOf(v) === i; }).forEach(function (i) {
      svg += '<text x="' + X(i) + '" y="' + (H - 8) + '" fill="#647690" font-size="9" text-anchor="middle">' + shortDate(data[i].ts) + '</text>';
    });
    svg += '</svg>';

    var existingTooltip = $('#chartTooltip');
    wrap.innerHTML = svg + '<div class="chart-tooltip" id="chartTooltip"></div>';
    var tip = $('#chartTooltip');
    $$('.chart-point', wrap).forEach(function (pt) {
      function show() {
        tip.textContent = pt.dataset.label;
        tip.style.left = (pt.dataset.x / W * wrap.clientWidth) + 'px';
        tip.style.top = (pt.dataset.y / H * wrap.clientHeight) + 'px';
        tip.style.opacity = '1';
      }
      pt.addEventListener('mouseenter', show);
      pt.addEventListener('mouseleave', function () { tip.style.opacity = '0'; });
      pt.addEventListener('click', show);
    });

    var primary = series[0].values.filter(function (v) { return isFinite(v); });
    var avg = primary.reduce(function (a, b) { return a + b; }, 0) / primary.length;
    $('#trendStats').innerHTML =
      '<div class="stat-box"><span>平均' + (type === 'bp' ? '收缩压' : '值') + '</span><strong>' + avg.toFixed(type === 'glucose' ? 1 : 0) + '<small> ' + TYPES[type].unit + '</small></strong></div>' +
      '<div class="stat-box"><span>最高</span><strong>' + Math.max.apply(null, primary) + '<small> ' + TYPES[type].unit + '</small></strong></div>' +
      '<div class="stat-box"><span>最低</span><strong>' + Math.min.apply(null, primary) + '<small> ' + TYPES[type].unit + '</small></strong></div>';

    var analysis;
    if (data.length < 2) {
      analysis = '目前只有一条记录，继续积累数据后即可看出变化趋势。';
    } else {
      var half = Math.floor(primary.length / 2);
      var early = primary.slice(0, half).reduce(function (a, b) { return a + b; }, 0) / half;
      var late = primary.slice(half).reduce(function (a, b) { return a + b; }, 0) / (primary.length - half);
      var diff = late - early;
      var dir = Math.abs(diff) < (type === 'glucose' ? 0.3 : 2) ? '基本平稳' : (diff > 0 ? '呈上升趋势' : '呈下降趋势');
      analysis = '近 ' + days + ' 天' + (type === 'bp' ? '收缩压' : TYPES[type].name) + dir + '，前期平均 ' + early.toFixed(1) + '，近期平均 ' + late.toFixed(1) + ' ' + TYPES[type].unit + '。';
      if (type === 'bp' && diff > 5) analysis += ' 上升较明显，建议关注饮食、睡眠与压力水平。';
      else if (type === 'hr' && diff < -5) analysis += ' 心率下降可能与有氧运动改善有关。';
      else if (type === 'glucose' && diff > 0.5) analysis += ' 血糖有所上升，建议回顾近期饮食与运动情况。';
      else analysis += ' 当前波动处于常见范围内，保持规律监测即可。';
    }
    $('#trendAnalysis').textContent = analysis;
  }

  /* ---------------- records ---------------- */
  function renderRecords() {
    var list = sorted().filter(function (r) { return state.recordFilter === 'all' || r.type === state.recordFilter; });
    if (!list.length) {
      $('#recordList').innerHTML = '<div class="empty-state">' + iconSvg('bp') + '<p>还没有测量记录</p><small>点击右上角 + 添加第一条数据</small></div>';
      return;
    }
    var groups = {}, order = [];
    list.forEach(function (r) {
      var k = dateKey(r.ts);
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(r);
    });
    $('#recordList').innerHTML = order.map(function (k) {
      var label = k === dateKey(Date.now()) ? '今天' : k;
      return '<div><div class="date-group-title">' + label + '</div>' + groups[k].map(function (r) {
        var dv = displayValue(r), ev = evaluate(r);
        var note = r.note ? ' · ' + r.note : '';
        return '<div class="record-item">' +
          '<div class="record-icon" style="background:' + TYPES[r.type].color + '1f;color:' + TYPES[r.type].color + '">' + iconSvg(r.type) + '</div>' +
          '<div class="record-main"><strong>' + escapeHtml(dv.main) + ' <small style="font-size:10px;font-weight:400;color:var(--muted)">' + dv.unit + '</small></strong>' +
          '<span>' + TYPES[r.type].name + ' · ' + timeStr(r.ts) + ' · ' + ev.label + escapeHtml(note) + '</span></div>' +
          '<button class="record-del" data-id="' + r.id + '" aria-label="删除"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>' +
          '</div>';
      }).join('') + '</div>';
    }).join('');
    $$('.record-del').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!confirm('确定删除这条记录吗？')) return;
        state.records = state.records.filter(function (r) { return r.id !== btn.dataset.id; });
        saveRecords();
        renderAll();
        toast('记录已删除');
      });
    });
  }

  /* ---------------- sheet form ---------------- */
  function field(label, name, type, value, unit, extra) {
    return '<div class="field"><label for="f_' + name + '">' + label + '</label>' +
      '<div class="field-unit"><input id="f_' + name + '" name="' + name + '" type="' + (type || 'number') + '" value="' + escapeHtml(value == null ? '' : value) + '"' +
      (type === 'number' ? ' inputmode="decimal" step="any"' : '') + (extra || '') + '>' +
      (unit ? '<span>' + unit + '</span>' : '') + '</div></div>';
  }
  function selectField(label, name, options, value) {
    return '<div class="field"><label for="f_' + name + '">' + label + '</label><select id="f_' + name + '" name="' + name + '">' +
      options.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === value ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
      '</select></div>';
  }

  function renderFields() {
    var t = state.sheetType, html = '';
    if (t === 'bp') {
      html += '<div class="field-row">' + field('收缩压（高压）', 'sys', 'number', '', 'mmHg') + field('舒张压（低压）', 'dia', 'number', '', 'mmHg') + '</div>' + field('脉搏（选填）', 'pulse', 'number', '', 'bpm');
    } else if (t === 'glucose') {
      html += field('血糖值', 'value', 'number', '', 'mmol/L') + selectField('测量状态', 'mode', [['fasting','空腹'],['postmeal','餐后 2 小时'],['random','随机'],['bedtime','睡前']], 'fasting');
    } else if (t === 'hr') {
      html += field('心率', 'bpm', 'number', '', 'bpm');
    } else if (t === 'spo2') {
      html += field('血氧饱和度', 'value', 'number', '', '%');
    } else if (t === 'temp') {
      html += field('体温', 'value', 'number', '', '°C');
    } else if (t === 'weight') {
      html += field('体重', 'value', 'number', '', 'kg');
    }
    html += field('测量时间', 'ts', 'datetime-local', localInputValue(Date.now()), '', ' style="font-size:13px"');
    html += '<div class="field"><label for="f_note">备注（选填）</label><div class="field-unit"><input id="f_note" name="note" type="text" placeholder="如：晨起 / 运动后 / 服药前" maxlength="60"></div>' +
      '<div class="field-note">数据仅保存在当前浏览器的本地存储中。</div></div>';
    $('#sheetFields').innerHTML = html;
  }

  function openSheet(type, preset) {
    state.sheetType = type || 'bp';
    $$('#sheetTypePicker button').forEach(function (b) { b.classList.toggle('active', b.dataset.type === state.sheetType); });
    renderFields();
    if (preset && preset.bpm != null) $('#f_bpm').value = preset.bpm;
    $('#recordSheet').classList.add('show');
    $('#recordBackdrop').classList.add('show');
  }
  function closeSheet() {
    $('#recordSheet').classList.remove('show');
    $('#recordBackdrop').classList.remove('show');
  }

  function saveRecord() {
    var t = state.sheetType;
    var get = function (n) { var el = $('#f_' + n); return el ? el.value.trim() : ''; };
    var num = function (n) { return parseFloat(get(n)); };
    var values = {}, label = '';
    if (t === 'bp') {
      var sys = num('sys'), dia = num('dia');
      if (!(sys > 40 && sys < 300) || !(dia > 20 && dia < 200)) return toast('请输入有效的血压数值');
      if (dia >= sys) return toast('舒张压应低于收缩压');
      values = { sys: sys, dia: dia };
      if (get('pulse')) values.pulse = num('pulse');
      label = sys + '/' + dia + ' mmHg';
    } else if (t === 'glucose') {
      var g = num('value');
      if (!(g >= 1 && g <= 40)) return toast('请输入有效的血糖数值');
      values = { value: g, mode: get('mode') };
      label = g + ' mmol/L';
    } else {
      var config = {
        hr: ['bpm', 20, 250, 'bpm'], spo2: ['value', 50, 100, '%'],
        temp: ['value', 30, 45, '°C'], weight: ['value', 20, 350, 'kg']
      }[t];
      var v = num(config[0]);
      if (!(v >= config[1] && v <= config[2])) return toast('请输入有效的' + TYPES[t].name + '数值');
      values = {}; values[config[0]] = v;
      label = v + ' ' + config[3];
    }
    var ts = new Date(get('ts')).getTime();
    if (!isFinite(ts)) ts = Date.now();
    state.records.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: t, values: values, ts: ts, note: get('note') });
    saveRecords();
    closeSheet();
    renderAll();
    toast('已记录 ' + TYPES[t].name + ' ' + label);
  }

  /* ---------------- camera PPG ---------------- */
  var cam = { stream: null, timer: null, samples: [], bpm: null, lastBpmAt: 0, running: false, torchOn: false };

  function stopCamera(keepResult) {
    if (cam.timer) clearInterval(cam.timer);
    cam.timer = null;
    cam.running = false;
    if (cam.stream) cam.stream.getTracks().forEach(function (t) { t.stop(); });
    cam.stream = null;
    $('#cameraVideo').srcObject = null;
    $('#btnStartCamera').textContent = '开始测量';
    $('#btnStartCamera').disabled = false;
    $('#cameraOverlay').classList.remove('hidden');
    $('#cameraStatus').textContent = cam.bpm && keepResult ? '测量完成' : '准备开始';
    if (cam.bpm && keepResult) {
      $('#bpmValue').textContent = cam.bpm;
      $('#btnSaveBpm').classList.remove('hidden');
    }
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('当前环境不支持摄像头访问，请使用 HTTPS 或本地预览');
      return;
    }
    try {
      cam.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false
      });
    } catch (e) {
      toast('无法访问摄像头：' + (e.name === 'NotAllowedError' ? '权限被拒绝' : '设备不可用'));
      return;
    }
    var video = $('#cameraVideo');
    video.srcObject = cam.stream;
    try { await video.play(); } catch (e) {}

    cam.samples = [];
    cam.bpm = null;
    cam.lastBpmAt = 0;
    cam.running = true;
    $('#bpmValue').textContent = '--';
    $('#btnSaveBpm').classList.add('hidden');
    $('#cameraOverlay').classList.add('hidden');
    $('#waveEmpty').classList.add('hidden');
    $('#btnStartCamera').textContent = '测量中...';
    $('#btnStartCamera').disabled = true;

    var c = document.createElement('canvas');
    c.width = 48; c.height = 48;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    var start = Date.now();

    cam.timer = setInterval(function () {
      if (!cam.running) return;
      try {
        ctx.drawImage(video, 0, 0, 48, 48);
        var d = ctx.getImageData(12, 12, 24, 24).data;
        var sum = 0;
        for (var i = 0; i < d.length; i += 4) sum += d[i + 1] * 0.7 + d[i] * 0.3;
        cam.samples.push({ t: Date.now() - start, v: sum / (d.length / 4) });
        if (cam.samples.length > 400) cam.samples.shift();
      } catch (e) {}

      drawWave();

      var elapsed = (Date.now() - start) / 1000;
      if (elapsed >= 9 && elapsed - cam.lastBpmAt >= 1.5) {
        cam.lastBpmAt = elapsed;
        var bpm = computeBpm(cam.samples);
        if (bpm) {
          cam.bpm = bpm;
          $('#bpmValue').textContent = bpm;
          $('#bpmValue').style.color = bpm < 60 || bpm > 100 ? '#FFB547' : '#00D4FF';
        }
      }
      if (elapsed >= 15) {
        stopCamera(true);
        toast(cam.bpm ? '测量完成：' + cam.bpm + ' BPM' : '未检测到稳定脉搏，请检查手指覆盖摄像头与闪光灯');
      }
    }, 33);
  }

  function computeBpm(samples) {
    if (samples.length < 200) return null;
    var raw = samples.slice(-300).map(function (s) { return s.v; });
    var n = raw.length;
    var mean = raw.reduce(function (a, b) { return a + b; }, 0) / n;
    var sig = raw.map(function (v) { return v - mean; });
    // 滑动平均去趋势
    var w = 15, smooth = [];
    for (var i = 0; i < n; i++) {
      var a = Math.max(0, i - w), b = Math.min(n - 1, i + w), s = 0;
      for (var j = a; j <= b; j++) s += sig[j];
      smooth.push(sig[i] - s / (b - a + 1));
    }
    var fps = 1000 / 33;
    var bestLag = 0, bestVal = -Infinity;
    for (var lag = Math.round(fps * 60 / 180); lag <= Math.round(fps * 60 / 45); lag++) {
      var sum = 0;
      for (var k = 0; k + lag < smooth.length; k++) sum += smooth[k] * smooth[k + lag];
      var val = sum / (smooth.length - lag);
      if (val > bestVal) { bestVal = val; bestLag = lag; }
    }
    if (!bestLag) return null;
    var bpm = Math.round(60 * fps / bestLag);
    if (bpm < 45 || bpm > 180) return null;
    return bpm;
  }

  function drawWave() {
    var canvas = $('#waveCanvas'), ctx = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    var s = cam.samples.slice(-180);
    if (s.length < 3) return;
    var min = Math.min.apply(null, s.map(function (x) { return x.v; }));
    var max = Math.max.apply(null, s.map(function (x) { return x.v; }));
    var span = max - min || 1;
    ctx.beginPath();
    s.forEach(function (p, i) {
      var x = i / (s.length - 1) * W;
      var y = H - 10 - ((p.v - min) / span) * (H - 20);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#00D4FF';
    ctx.lineWidth = 2;
    ctx.shadowBlur = 8;
    ctx.shadowColor = 'rgba(0,212,255,.5)';
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  /* ---------------- navigation & init ---------------- */
  function switchView(view) {
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + view); });
    $$('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.view === view); });
    window.scrollTo(0, 0);
    if (view === 'trend') renderTrend();
    if (view === 'records') renderRecords();
  }

  function renderAll() {
    renderDashboard();
    renderTrend();
    renderRecords();
  }

  function init() {
    load();
    $('#targetSys').value = state.settings.targetSys;
    $('#targetDia').value = state.settings.targetDia;
    $('#targetGlucose').value = state.settings.targetGlucose;
    renderAll();

    $$('.tab').forEach(function (t) { t.addEventListener('click', function () { switchView(t.dataset.view); }); });
    $('#btnQuickAdd').addEventListener('click', function () { openSheet('bp'); });
    $('#btnHeroAdd').addEventListener('click', function () { openSheet('bp'); });
    $('#btnGoTrend').addEventListener('click', function () { switchView('trend'); });
    $('#btnCloseSheet').addEventListener('click', closeSheet);
    $('#btnCancelRecord').addEventListener('click', closeSheet);
    $('#recordBackdrop').addEventListener('click', closeSheet);
    $('#btnSaveRecord').addEventListener('click', saveRecord);

    $$('#sheetTypePicker button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.sheetType = b.dataset.type;
        $$('#sheetTypePicker button').forEach(function (x) { x.classList.toggle('active', x === b); });
        renderFields();
      });
    });

    $$('#trendMetricTabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.trendType = b.dataset.type;
        $$('#trendMetricTabs button').forEach(function (x) { x.classList.toggle('active', x === b); });
        renderTrend();
      });
    });
    $$('#trendRangeTabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.trendDays = Number(b.dataset.days);
        $$('#trendRangeTabs button').forEach(function (x) { x.classList.toggle('active', x === b); });
        renderTrend();
      });
    });
    $$('#recordFilters button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.recordFilter = b.dataset.type;
        $$('#recordFilters button').forEach(function (x) { x.classList.toggle('active', x === b); });
        renderRecords();
      });
    });

    $('#btnSaveSettings').addEventListener('click', function () {
      state.settings.targetSys = Number($('#targetSys').value) || 120;
      state.settings.targetDia = Number($('#targetDia').value) || 80;
      state.settings.targetGlucose = Number($('#targetGlucose').value) || 6.1;
      saveSettings();
      renderAll();
      toast('参考目标已保存');
    });

    $('#btnExport').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), records: state.records, settings: state.settings }, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = 'vitaltrace-' + dateKey(Date.now()) + '.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      toast('数据已导出');
    });
    $('#btnClear').addEventListener('click', function () {
      if (!confirm('将清空全部 ' + state.records.length + ' 条记录，且无法恢复。确定继续吗？')) return;
      if (!confirm('请再次确认：真的要删除所有健康记录吗？')) return;
      state.records = [];
      saveRecords();
      renderAll();
      toast('所有记录已清空');
    });

    // camera
    $('#btnCamera').addEventListener('click', function () {
      $('#cameraModal').classList.add('show');
      cam.bpm = null;
      $('#bpmValue').textContent = '--';
      $('#btnSaveBpm').classList.add('hidden');
    });
    $('#btnCloseCamera').addEventListener('click', function () {
      if (cam.running) stopCamera(false);
      $('#cameraModal').classList.remove('show');
    });
    $('#btnStartCamera').addEventListener('click', startCamera);
    $('#btnSaveBpm').addEventListener('click', function () {
      if (!cam.bpm) return;
      closeSheet();
      openSheet('hr', { bpm: cam.bpm });
      $('#cameraModal').classList.remove('show');
    });
    $('#btnTorch').addEventListener('click', async function () {
      if (!cam.stream) return toast('请先开始测量，再打开闪光灯');
      var track = cam.stream.getVideoTracks()[0];
      if (!track || !track.applyConstraints) return toast('当前设备不支持闪光灯控制');
      try {
        cam.torchOn = !cam.torchOn;
        await track.applyConstraints({ advanced: [{ torch: cam.torchOn }] });
        $('#btnTorch').textContent = cam.torchOn ? '关闭闪光灯' : '打开闪光灯';
      } catch (e) { toast('无法控制闪光灯，可尝试手动开启手电筒'); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
