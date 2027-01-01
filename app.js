/* 若来 · 交互 + 模板驱动渲染
 *
 * 数据来源（全部走 <script> 全局变量，file:// 直接可用）：
 *   data/schema.js  window.ROLLUP_SCHEMA  团包模板（字段 / 枚举 / 中文名）
 *   data/groups.js  window.ROLLUP_GROUPS  团包记录（groupRecord 结构）
 *   data/trips.js   window.ROLLUP_TRIPS   团包邮件（可自动转成占位 groupRecord）
 *
 * 渲染原则：只读模板字段，字段缺失就显示「待解析」空态，不再写死示例文案。
 */
(function () {
  'use strict';

  const SCHEMA = window.ROLLUP_SCHEMA || {};
  const STATUS = SCHEMA.statusChoices || [];
  const KINDS = SCHEMA.attachmentKinds || {};
  const SOURCES = SCHEMA.sourceLabels || {};
  const PACKAGE_FIELDS = SCHEMA.packageFields || [];

  const SUPABASE_URL = 'https://yyhhhtfoxazwurdatrrq.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_BqphysntD1a3PJb1rUz6LA_MhT32d0z';
  let localityOptions = [];
  let placeOptions = [];
  let placeOptionsLoaded = false;

  async function rest(table, query) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` }
    });
    if (!res.ok) throw new Error(`${table}: ${res.status}`);
    return res.json();
  }

  async function loadPlaceOptions() {
    if (placeOptionsLoaded) return;
    const [localities, places] = await Promise.all([
      rest('localities', 'select=locality_id,name,name_zh&order=name'),
      rest('places', 'select=place_id,name,name_zh,is_supplier&order=name')
    ]);
    localityOptions = localities || [];
    placeOptions = places || [];
    placeOptionsLoaded = true;
  }

  function ensureDatalists() {
    let host = $('datalists');
    if (host) return host;
    host = document.createElement('div');
    host.id = 'datalists';
    host.hidden = true;
    const localities = document.createElement('datalist');
    localities.id = 'datalist-locality';
    const attractions = document.createElement('datalist');
    attractions.id = 'datalist-attraction';
    const suppliers = document.createElement('datalist');
    suppliers.id = 'datalist-supplier';
    host.append(localities, attractions, suppliers);
    $('editorDays').before(host);
    return host;
  }

  function placeLabel(x) {
    return x.name_zh || x.name;
  }

  async function refreshPlaceDatalists() {
    ensureDatalists();
    const localities = $('datalist-locality');
    const attractions = $('datalist-attraction');
    const suppliers = $('datalist-supplier');
    localities.textContent = '';
    attractions.textContent = '';
    suppliers.textContent = '';
    try {
      await loadPlaceOptions();
    } catch (e) {
      return;
    }
    localityOptions.forEach(function (x) {
      const o = document.createElement('option');
      o.value = placeLabel(x);
      o.label = placeLabel(x);
      localities.append(o);
    });
    placeOptions.filter(function (x) {
      return Array.isArray(x.types) && x.types.indexOf('tourist_attraction') >= 0;
    }).forEach(function (x) {
      const o = document.createElement('option');
      o.value = placeLabel(x);
      o.label = placeLabel(x);
      attractions.append(o);
    });
    placeOptions.filter(function (x) {
      return Boolean(x.is_supplier);
    }).forEach(function (x) {
      const o = document.createElement('option');
      o.value = placeLabel(x);
      o.label = placeLabel(x);
      suppliers.append(o);
    });
  }

  const STORE_GROUP = 'rollup.currentGroup';
  const STORE_LOCAL_GROUPS = 'rollup.localGroups';

  const storedGroups = (window.ROLLUP_GROUPS && Array.isArray(window.ROLLUP_GROUPS.groups))
    ? window.ROLLUP_GROUPS.groups.slice() : [];
  const mailTrips = (window.ROLLUP_TRIPS && Array.isArray(window.ROLLUP_TRIPS.trips))
    ? window.ROLLUP_TRIPS.trips : [];
  const localGroups = readLocalGroups();

  /* ---------- 团包邮件 → 占位 groupRecord（除 meta / attachments 外全空） ---------- */
  function fromMailTrip(trip) {
    return {
      schemaVersion: (SCHEMA.version || 2),
      meta: {
        groupId: trip.code,
        status: 'lead',
        source: 'email',
        receivedTime: trip.mailDate || '',
        latestUpdate: '',
        mailCount: Number(trip.mailCount) || 0
      },
      data: { dayPlans: [], guestsDetail: [], invoiceItems: [], operations: {}, _mailSubject: trip.subject || '' },
      attachments: (trip.attachments || []).map(function (f) {
        return { name: f.name, size: f.size, kind: kindOf(f.name) };
      }),
      _mail: true
    };
  }

  function buildAllGroups() {
    const map = new Map();
    storedGroups.forEach(function (group) { map.set(groupKeyOf(group), group); });
    localGroups.forEach(function (group) { map.set(groupKeyOf(group), group); });
    mailTrips
      .filter(function (trip) { return !map.has(trip.code); })
      .forEach(function (trip) { map.set(trip.code, fromMailTrip(trip)); });
    return Array.from(map.values());
  }

  let allGroups = buildAllGroups();

  function rebuildAllGroups() {
    allGroups = buildAllGroups();
  }

  function commitLocalGroups(next) {
    localGroups.length = 0;
    localGroups.push.apply(localGroups, next);
    try {
      localStorage.setItem(STORE_LOCAL_GROUPS, JSON.stringify(localGroups));
    } catch (error) {
      throw error;
    }
    rebuildAllGroups();
  }

  const state = { groupId: initialGroupId(), dayIndex: 0, browsing: false };
  const editorState = { group: null, originalKey: '', isNew: false, detailsOpen: true, daysDetailsOpen: true, codeTouched: false };

  /* ---------- 小工具 ---------- */
  function $(id) { return document.getElementById(id); }
  function groupKeyOf(group) { return group && group.meta ? String(group.meta.groupId || '') : ''; }
  function readStored(key) { try { return localStorage.getItem(key) || ''; } catch (e) { return ''; } }
  function writeStored(key, val) { try { localStorage.setItem(key, val); } catch (e) { /* 隐私模式忽略 */ } }
  function readLocalGroups() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_LOCAL_GROUPS) || '[]');
      return Array.isArray(saved) ? saved.filter(function (group) {
        return group && group.meta && group.data && group.meta.groupId;
      }) : [];
    } catch (e) {
      return [];
    }
  }

  function currentGroup() {
    return allGroups.find(function (g) { return groupKeyOf(g) === state.groupId; }) || null;
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function todayISO() {
    const now = new Date();
    return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  }

  function todayCompact() { return todayISO().replace(/-/g, ''); }

  function parseISODate(v) {
    const s = String(v || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /^(\d{4})(\d{2})(\d{2})/.exec(s);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    return '';
  }

  function tripRange(group) {
    const days = daysOf(group)
      .map(function (day) { return { day: day, date: parseISODate(day.date) }; })
      .filter(function (x) { return Boolean(x.date); });
    if (!days.length) return null;
    days.sort(function (a, b) { return a.date.localeCompare(b.date); });
    return { start: days[0].date, end: days[days.length - 1].date };
  }

  function isCancelledGroup(group) {
    return (group.meta || {}).status === 'cancelled';
  }

  function getCurrentTrip() {
    const today = todayISO();
    const active = allGroups.filter(function (g) {
      if (isCancelledGroup(g)) return false;
      const range = tripRange(g);
      return Boolean(range) && range.start <= today && range.end >= today;
    });
    if (active.length) {
      return active.sort(function (a, b) {
        return tripRange(b).start.localeCompare(tripRange(a).start);
      })[0];
    }
    const future = allGroups.filter(function (g) {
      if (isCancelledGroup(g)) return false;
      const range = tripRange(g);
      return Boolean(range) && range.start > today;
    }).sort(function (a, b) {
      return tripRange(a).start.localeCompare(tripRange(b).start);
    });
    return future[0] || null;
  }

  function firstDayOf(group) {
    const days = daysOf(group).slice().sort(function (a, b) {
      return parseISODate(a.date).localeCompare(parseISODate(b.date));
    });
    return days[0] || null;
  }

  function defaultCodeForDay(day) {
    const date = parseISODate(day && day.date);
    return 'PTA' + (date || todayISO()).replace(/-/g, '');
  }

  function initialGroupId() {
    const current = getCurrentTrip();
    if (current) return groupKeyOf(current);
    const stored = readStored(STORE_GROUP);
    return allGroups.some(function (g) { return groupKeyOf(g) === stored; }) ? stored : '';
  }

  /* 附件类型：优先用数据里的 kind，缺失时按文件名猜 */
  function kindOf(name) {
    const s = String(name || '');
    if (/itinerary|行程/i.test(s)) return 'itinerary';
    if (/voucher|凭/i.test(s)) return 'voucher';
    if (/welcome|接机牌|举牌/i.test(s)) return 'welcome';
    if (/分房|rooming|roomlist/i.test(s)) return 'rooming';
    if (/报销|invoice|发票/i.test(s)) return 'invoice';
    if (/意见|feedback/i.test(s)) return 'feedback';
    if (/ticket|门票|确认|confirmation/i.test(s)) return 'ticket';
    return 'other';
  }

  function statusOf(key) {
    const hit = STATUS.find(function (s) { return s.key === key; });
    return hit || { key: key || '', label: key ? String(key) : '未标注', tone: 'gray' };
  }

  /* yyyyMMdd → { md:'06.15', long:'2024 年 6 月 15 日', iso:'2024-06-15' } */
  function parseDay(v) {
    const s = String(v || '').replace(/\D/g, '');
    if (s.length < 8) return null;
    const y = s.slice(0, 4), m = s.slice(4, 6), d = s.slice(6, 8);
    return { md: m + '.' + d, long: y + ' 年 ' + Number(m) + ' 月 ' + Number(d) + ' 日', iso: y + '-' + m + '-' + d };
  }

  /* HHMM → '07:30'，非 4 位数字一律显示「待定」 */
  function parseTime(v) {
    const s = String(v || '').replace(/\D/g, '');
    return s.length === 4 ? s.slice(0, 2) + ':' + s.slice(2) : '';
  }

  function parseISO(v) {
    const s = String(v || '');
    return s.length >= 16 ? s.slice(0, 10) + ' ' + s.slice(11, 16) : (s || '');
  }

  function money(n) {
    const v = Number(n) || 0;
    return '¥' + v.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  }

  function maskDoc(v) {
    const s = String(v || '');
    if (s.length <= 4) return s || '—';
    return s.slice(0, 2) + new Array(Math.max(1, s.length - 4)).join('*') + s.slice(-2);
  }

  function maskPhone(v) {
    const s = String(v || '');
    return s.length >= 7 ? s.slice(0, 3) + '****' + s.slice(-4) : (s || '—');
  }

  function formatSize(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }

  function extTone(name) {
    const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    const ext = m ? m[1].toLowerCase() : '';
    if (ext === 'pdf') return { ext: ext, tone: 'pdf' };
    if (ext === 'doc' || ext === 'docx') return { ext: ext, tone: 'doc' };
    if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return { ext: ext, tone: 'xls' };
    if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'gif' || ext === 'webp') return { ext: ext, tone: 'img' };
    return { ext: ext, tone: '' };
  }

  /* 空态：告诉使用者缺的是模板里的哪个字段 */
  function emptyBox(field, hint) {
    const box = document.createElement('div');
    box.className = 'empty';
    const code = document.createElement('code');
    code.textContent = field;
    box.append(code, document.createTextNode(hint ? ' ' + hint : ' 为空，待解析'));
    return box;
  }

  /* ---------- 内联图标（createElementNS 构造，不写 innerHTML） ---------- */
  const ICONS = {
    coach: { p: ['M3 16V9.5a2 2 0 0 1 2-2h9l3 3.5h2a2 2 0 0 1 2 2V16', 'M3 16h18'], c: [[7.5, 16.5, 1.6], [16.5, 16.5, 1.6]] },
    hotel: { p: ['M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'], c: [] },
    meal: { p: ['M6 3v8a3 3 0 0 0 6 0V3', 'M6 6h6', 'M9 11v10', 'M17 3c-1.5 1.5-2 3-2 5s.5 3 2 3 2-1 2-3-.5-3.5-2-5z', 'M17 14v7'], c: [] },
    ticket: { p: ['M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1a2 2 0 0 0 0 4v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a2 2 0 0 0 0-4z'], c: [] },
    guide: { p: ['M12 3l2.6 5.6 6.1.8-4.5 4.2 1.2 6L12 16.6 6.6 19.6l1.2-6L3.3 9.4l6.1-.8z'], c: [] },
    plane: { p: ['M3 12l18-6.5-6.6 16.5-3.2-7.2z'], c: [[10.4, 15.2, 1.1]] },
    check: { p: ['M4 12l5 5L20 6'], c: [] }
  };

  function icon(name) {
    const spec = ICONS[name] || ICONS.ticket;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    spec.p.forEach(function (d) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    });
    spec.c.forEach(function (c) {
      const circle = document.createElementNS(NS, 'circle');
      circle.setAttribute('cx', c[0]);
      circle.setAttribute('cy', c[1]);
      circle.setAttribute('r', c[2]);
      svg.append(circle);
    });
    return svg;
  }

  /* ---------- 标题：模板里没有「团名」字段，取 邮件主题（去掉团号） → 团号 ---------- */
  function groupTitle(group) {
    const data = group.data || {};
    const code = groupKeyOf(group);
    const subject = String(data._mailSubject || '')
      .replace(/^(?:(?:fwd?|re|转发|回复)\s*[:：]\s*)+/i, '').trim();
    if (subject) return code ? (subject.split(code).join('').trim() || subject) : subject;
    return code || '未命名团';
  }

  /* ---------- 行程概览横幅 ---------- */
  function renderBanner(group, days, dayIdx) {
    const meta = group.meta || {};
    const data = group.data || {};
    const assign = data.assignments || {};
    const st = statusOf(meta.status);
    const pax = (Number(data.adults) || 0) + (Number(data.children) || 0) + (Number(data.infant) || 0);
    const first = days.length ? parseDay(days[0].date) : null;
    const last = days.length ? parseDay(days[days.length - 1].date) : null;
    const cur = (days.length && days[dayIdx]) ? parseDay(days[dayIdx].date) : null;

    $('tripCode').textContent = meta.groupId || '—';
    $('tripStatus').textContent = st.label;
    $('tripStatus').className = 'pill ' + st.tone;

    $('tripDate').textContent = (first && last) ? (first.md + ' – ' + last.md) : '行程待解析';
    $('tripPeople').textContent = pax ? pax + ' 位游客' : '人数待解析';
    $('tripGuide').textContent = data.guestTourLeader
      ? '领队 ' + data.guestTourLeader
      : (assign.guide ? '导游 ' + assign.guide : '导游待安排');
    $('tripPlate').textContent = assign.coach || '车辆待安排';

    $('tripProgressText').textContent = days.length
      ? '第 ' + (dayIdx + 1) + ' 天 / 共 ' + days.length + ' 天'
      : '行程待解析';
    $('tripProgressBar').style.width = days.length
      ? Math.round((dayIdx + 1) / days.length * 100) + '%'
      : '0%';

    $('pageSub').textContent = cur
      ? groupTitle(group) + ' · 第 ' + (dayIdx + 1) + ' 天 · ' + cur.long
      : groupTitle(group) + ' · 行程待解析 · 附件 ' + ((group.attachments || []).length) + ' 个';
  }

  /* ---------- 团包记录卡（模板字段 + 附件） ---------- */
  /* path 取不到就依次试 alt 里的备用路径（如组团社：travelAgency → companyName → assignments.travelAgency） */
  function fieldValue(group, path, alt) {
    const paths = [path].concat(Array.isArray(alt) ? alt : []);
    for (let i = 0; i < paths.length; i++) {
      const val = paths[i].split('.').reduce(function (acc, key) {
        return (acc && acc[key] !== undefined && acc[key] !== null) ? acc[key] : '';
      }, group);
      if (val !== '' && val !== null && val !== undefined) return val;
    }
    return '';
  }

  function renderPackage(group) {
    const meta = group.meta || {};
    const files = Array.isArray(group.attachments) ? group.attachments : [];
    const st = statusOf(meta.status);
    const parts = [meta.groupId || '—', st.label, '附件 ' + files.length + ' 个'];
    if (meta.mailCount) parts.push('邮件 ' + meta.mailCount + ' 封');
    $('pkgSub').textContent = parts.join(' · ');

    const host = $('pkgMeta');
    host.textContent = '';
    PACKAGE_FIELDS.forEach(function (f) {
      const raw = fieldValue(group, f.key, f.alt);
      let text = raw;
      if (f.map && SOURCES) text = SOURCES[String(raw)] || raw;
      if (f.type === 'datetime') text = parseISO(raw);
      if (!text) text = '—';

      const cell = document.createElement('div');
      cell.className = 'pkg-field';
      const label = document.createElement('span');
      label.textContent = f.label;
      const value = document.createElement('b');
      value.textContent = String(text);
      cell.append(label, value);
      host.append(cell);
    });

    const list = $('pkgFileList');
    list.textContent = '';
    if (!files.length) {
      const li = document.createElement('li');
      li.append(emptyBox('attachments[]', '为空，团包里没有附件记录'));
      list.append(li);
    }
    files.forEach(function (file) {
      const ext = extTone(file.name);
      const item = document.createElement('li');
      item.className = 'file-item';

      const badge = document.createElement('span');
      badge.className = 'file-ext' + (ext.tone ? ' ' + ext.tone : '');
      badge.textContent = (ext.ext || 'file').toUpperCase().slice(0, 4);

      const body = document.createElement('span');
      body.className = 'file-body';
      const name = document.createElement('b');
      name.textContent = file.name || '未命名附件';
      name.title = file.name || '';
      const sub = document.createElement('small');
      sub.textContent = (KINDS[file.kind || 'other'] || '其他附件') + ' · ' + formatSize(file.size);
      body.append(name, sub);

      item.append(badge, body);
      list.append(item);
    });

    $('pkgNote').textContent = '字段来自 data/schema.js 的 groupRecord 模板（v'
      + (SCHEMA.version || 2) + '）；附件只登记文件名与大小，本体不入库。';
  }

  /* ---------- KPI（数值全部由模板字段算出） ---------- */
  function badgeTone(tone) {
    if (tone === 'green') return 'up';
    if (tone === 'red') return 'down';
    if (tone === 'amber') return 'amber';
    return '';
  }

  function kpiCard(label, badgeText, badgeClass, value, unit, footText) {
    const card = document.createElement('div');
    card.className = 'kpi';

    const head = document.createElement('div');
    head.className = 'kpi-head';
    const title = document.createElement('span');
    title.textContent = label;
    head.append(title);
    if (badgeText && badgeClass) {
      const badge = document.createElement('span');
      badge.className = 'badge ' + badgeClass;
      badge.textContent = badgeText;
      head.append(badge);
    }

    const valueEl = document.createElement('div');
    valueEl.className = 'kpi-value';
    valueEl.append(document.createTextNode(String(value)));
    if (unit) {
      const small = document.createElement('small');
      small.textContent = unit;
      valueEl.append(small);
    }

    const foot = document.createElement('div');
    foot.className = 'kpi-foot';
    foot.textContent = footText || '';

    card.append(head, valueEl, foot);
    return card;
  }

  function renderKpi(group, days, dayIdx) {
    const data = group.data || {};
    const day = days[dayIdx];
    const texts = detailTexts(day);
    const mk = marks(day);
    const doneCount = mk.filter(function (m) { return m === 'done'; }).length;
    const pax = (Number(data.adults) || 0) + (Number(data.children) || 0) + (Number(data.infant) || 0);
    const first = days[0] ? parseDay(days[0].date) : null;
    const last = days[days.length - 1] ? parseDay(days[days.length - 1].date) : null;

    const host = $('kpiGrid');
    host.textContent = '';

    const st = statusOf((group.meta || {}).status);
    host.append(kpiCard(
      '在团人数', st.label, badgeTone(st.tone), pax, '人',
      '成人 ' + (Number(data.adults) || 0) + ' · 儿童 ' + (Number(data.children) || 0) + ' · 婴儿 ' + (Number(data.infant) || 0)
    ));

    const daySt = day ? statusOf(day.status) : null;
    host.append(kpiCard(
      '今日行程节点', daySt && daySt.key ? daySt.label : '未安排', daySt && daySt.key ? badgeTone(daySt.tone) : 'amber',
      texts.length, '项',
      texts.length ? ('已完成 ' + doneCount + ' 项 · 剩余 ' + (texts.length - doneCount) + ' 项') : 'dayPlans[].dayPlanDetailTexts[] 为空'
    ));

    host.append(kpiCard(
      '行程天数', days.length ? '已安排' : '待补', '', days.length, '天',
      first && last ? first.md + ' – ' + last.md : 'dayPlans[] 为空'
    ));

    host.append(kpiCard(
      '当天进度', texts.length ? doneCount + ' / ' + texts.length : '—', texts.length ? 'up' : '',
      texts.length ? doneCount : 0, ' / ' + texts.length,
      texts.length ? '已完成节点' : '今日节点待解析'
    ));
  }

  /* ---------- 行程节点（dayPlans） ---------- */
  function detailTexts(day) {
    if (!day) return [];
    if (Array.isArray(day.dayPlanDetailTexts)) return day.dayPlanDetailTexts;
    if (Array.isArray(day.details)) return day.details; /* 旧版 rollup 的字段名，兼容 */
    return [];
  }

  /* 节点状态：day.status='completed' 全部已完成；否则用 currentTime 定位「进行中」 */
  function marks(day) {
    const texts = detailTexts(day);
    const cur = String(day && day.currentTime || '').replace(/\D/g, '');
    const allDone = String(day && day.status || '') === 'completed';
    let nowIdx = -1;
    if (!allDone && cur) {
      nowIdx = texts.findIndex(function (t) {
        const tt = String(t.time || '').replace(/\D/g, '');
        return tt.length === 4 && tt > cur;
      });
    }
    return texts.map(function (t, i) {
      if (allDone) return 'done';
      if (nowIdx === -1) return '';
      if (i < nowIdx) return 'done';
      if (i === nowIdx) return 'now';
      return '';
    });
  }

  function addChipRow(host, field, label, values, tone) {
    const arr = Array.isArray(values) ? values.filter(Boolean) : [];
    if (!arr.length) return;
    const row = document.createElement('div');
    row.className = 'chip-row';
    row.title = field + '[]';
    const title = document.createElement('span');
    title.className = 'chip-label';
    title.textContent = label;
    row.append(title);
    arr.forEach(function (v) {
      const chip = document.createElement('span');
      chip.className = 'chip' + (tone ? ' ' + tone : '');
      chip.textContent = String(v);
      row.append(chip);
    });
    host.append(row);
  }

  function renderDay(group, days, dayIdx) {
    const tabs = $('dayTabs');
    tabs.textContent = '';
    tabs.hidden = !days.length;

    days.forEach(function (day, i) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-tab' + (i === dayIdx ? ' is-active' : '');
      btn.dataset.dayIndex = String(i);
      const b = document.createElement('b');
      b.textContent = 'D' + (day.index || i + 1);
      const s = document.createElement('span');
      const d = parseDay(day.date);
      s.textContent = d ? d.md : '日期待定';
      btn.append(b, s);
      tabs.append(btn);
    });

    const day = days[dayIdx];
    const d = day ? parseDay(day.date) : null;
    $('dayIndexPill').textContent = day ? '第 ' + (day.index || dayIdx + 1) + ' 天' : '行程待解析';
    $('daySub').textContent = day
      ? (d ? d.long : '日期待定') + (Array.isArray(day.places) && day.places.length ? ' · ' + day.places.join(' → ') : '')
      : 'dayPlans[] 为空，团包行程还没解析';

    const chips = $('dayMeta');
    chips.textContent = '';
    if (day) {
      addChipRow(chips, 'places', '地点', day.places, 'accent');
      addChipRow(chips, 'sites', '景点', day.sites, 'cyan');
      addChipRow(chips, 'connectedCarrier', '航班', day.connectedCarrier, 'amber');
    }

    const tl = $('dayTimeline');
    tl.textContent = '';
    const texts = detailTexts(day);
    if (!texts.length) {
      tl.append(emptyBox('dayPlans[].dayPlanDetailTexts[]', '为空，这一天还没有行程节点'));
    }

    const mk = marks(day);
    texts.forEach(function (item, i) {
      /* 旧版数据把标题和细节写在同一段文本里（用「；」分隔），这里拆成标题 + 说明 */
      const parts = String(item.text || '').split(/[；;]/);
      const title = parts.shift() || '（无标题）';
      const desc = parts.join('；');
      const state = mk[i];

      const row = document.createElement('div');
      row.className = 'tl-item' + (state ? ' ' + state : '');

      const time = document.createElement('div');
      time.className = 'tl-time';
      time.textContent = parseTime(item.time) || '待定';

      const rail = document.createElement('div');
      rail.className = 'tl-rail';
      const dot = document.createElement('span');
      dot.className = 'tl-dot';
      rail.append(dot);

      const body = document.createElement('div');
      body.className = 'tl-body';
      const head = document.createElement('div');
      head.className = 'tl-title';
      head.append(document.createTextNode(title));

      const pill = document.createElement('span');
      pill.className = 'pill ' + (state === 'done' ? 'green' : state === 'now' ? 'blue' : 'gray');
      pill.textContent = state === 'done' ? '已完成' : state === 'now' ? '进行中' : '待开始';
      head.append(pill);
      body.append(head);

      if (desc) {
        const sub = document.createElement('div');
        sub.className = 'tl-desc';
        sub.textContent = desc;
        body.append(sub);
      }

      row.append(time, rail, body);
      tl.append(row);
    });

    $('dayNote').textContent = (day && day.note) ? 'dayPlans[].note：' + day.note : '';
  }

  /* ---------- 资源安排：当天 supplierList → 车辆 / 住宿 / 餐饮 / 景点 · 导游 ---------- */
  function resKind(name) {
    const s = String(name || '');
    if (/COACH|BUS|CAR|VAN|RENTAL|接机|送机|车队|大巴|用车|车/i.test(s)) return { icon: 'coach', tone: '', label: '车辆' };
    if (/HOTEL|HTL|MOTEL|LODGE|RESORT|HOSTEL|HOLIDAY|宾馆|酒店|客栈|民宿/i.test(s)) return { icon: 'hotel', tone: 'green', label: '住宿' };
    if (/RESTAURANT|CAFE|BAR|BBQ|KITCHEN|GRILL|餐厅|餐|咖啡/i.test(s)) return { icon: 'meal', tone: 'amber', label: '餐饮' };
    if (/GUIDE|导游|领队/i.test(s)) return { icon: 'guide', tone: '', label: '导游' };
    if (/FLIGHT|航班|AIR|航空/i.test(s)) return { icon: 'plane', tone: 'cyan', label: '航班' };
    return { icon: 'ticket', tone: 'cyan', label: '景点 / 门票' };
  }

  function resRow(name, kind, sub, right) {
    const row = document.createElement('div');
    row.className = 'res';

    const ic = document.createElement('div');
    ic.className = 'res-icon' + (kind.tone ? ' ' + kind.tone : '');
    ic.append(icon(kind.icon));

    const body = document.createElement('div');
    body.className = 'res-body';
    const b = document.createElement('b');
    b.textContent = String(name || '未命名');
    b.title = String(name || '');
    const small = document.createElement('small');
    small.textContent = sub || kind.label;
    body.append(b, small);

    const r = document.createElement('div');
    r.className = 'res-right';
    r.textContent = right || kind.label;

    row.append(ic, body, r);
    return row;
  }

  function renderResources(group, day) {
    const data = group.data || {};
    const assign = data.assignments || {};
    const suppliers = (day && Array.isArray(day.supplierList)) ? day.supplierList.filter(Boolean) : [];
    const host = $('resList');
    host.textContent = '';

    $('resSub').textContent = suppliers.length
      ? 'supplierList[] · ' + suppliers.length + ' 项'
      : 'assignments 兜底（当天没有 supplierList）';

    if (suppliers.length) {
      suppliers.forEach(function (name) {
        host.append(resRow(name, resKind(name), 'supplierList[]', ''));
      });
      return;
    }

    if (assign.coach || assign.driver) {
      host.append(resRow(assign.coach || '车辆待定', { icon: 'coach', tone: '', label: '车辆' },
        'assignments.coach' + (assign.driver ? ' · 司机 ' + assign.driver : ''), ''));
    }
    if (assign.guide) {
      host.append(resRow(assign.guide, { icon: 'guide', tone: '', label: '导游' }, 'assignments.guide', ''));
    }
    if (!host.childNodes.length) {
      host.append(emptyBox('dayPlans[].supplierList[]', '为空，当天没有资源安排'));
    }
  }

  /* ---------- 团队名单（data.guestsDetail[] + data.rooms[]） ---------- */
  function roomOfGuest(group, guest) {
    const rooms = Array.isArray((group.data || {}).rooms) ? group.data.rooms : [];
    const id = String(guest.id || '');
    const name = String(guest.name || guest.chineseName || '');
    const hit = rooms.find(function (r) {
      const gs = Array.isArray(r.guests) ? r.guests.map(String) : [];
      return (id && gs.indexOf(id) >= 0) || (name && gs.indexOf(name) >= 0);
    });
    return hit ? String(hit.name || hit.type || '') : '';
  }

  function renderGuests(group) {
    const data = group.data || {};
    const guests = Array.isArray(data.guestsDetail) ? data.guestsDetail : [];
    const rooms = Array.isArray(data.rooms) ? data.rooms : [];
    const tbody = $('guestBody');
    tbody.textContent = '';

    $('guestSub').textContent = guests.length
      ? 'guestsDetail[] · 共 ' + guests.length + ' 人 · rooms[] ' + rooms.length + ' 间'
      : 'guestsDetail[] 为空，名单还没解析';

    if (!guests.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.append(emptyBox('data.guestsDetail[]', '为空，团包里没有游客明细'));
      tr.append(td);
      tbody.append(tr);
      return;
    }

    guests.forEach(function (g) {
      const nameText = String(g.chineseName || g.name || ((g.lastName || '') + (g.firstName || '')) || '未命名');
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      const person = document.createElement('div');
      person.className = 'person';
      const mini = document.createElement('span');
      mini.className = 'mini';
      mini.textContent = nameText.slice(0, 1);
      const info = document.createElement('div');
      info.className = 'info';
      const b = document.createElement('b');
      b.textContent = nameText;
      const small = document.createElement('small');
      const bits = [];
      if (g.gender) bits.push(String(g.gender));
      if (Number(g.age)) bits.push(g.age + ' 岁');
      const bd = parseDay(g.birthDate);
      if (bd) bits.push(bd.md);
      small.textContent = bits.join(' · ') || 'guestsDetail[]';
      info.append(b, small);
      person.append(mini, info);
      tdName.append(person);

      const tdDoc = document.createElement('td');
      tdDoc.className = 'mono';
      tdDoc.textContent = maskDoc(g.passportNumber);

      const tdPhone = document.createElement('td');
      tdPhone.className = 'mono';
      tdPhone.textContent = maskPhone(g.phone);

      const tdRoom = document.createElement('td');
      const room = roomOfGuest(group, g);
      if (room) {
        const span = document.createElement('span');
        span.className = 'room';
        span.textContent = room;
        tdRoom.append(span);
      } else {
        tdRoom.textContent = '—';
      }

      const tdState = document.createElement('td');
      const pill = document.createElement('span');
      pill.className = 'pill ' + (g.joinTime ? 'green' : 'gray');
      pill.textContent = g.joinTime ? '已加入' : '待确认';
      tdState.append(pill);

      tr.append(tdName, tdDoc, tdPhone, tdRoom, tdState);
      tbody.append(tr);
    });
  }

  /* ---------- 费用概览（data.invoiceItems[] 按 code 汇总） ---------- */
  function feeRow(label, num, color, hint, isTotal) {
    const row = document.createElement('div');
    row.className = 'fee' + (isTotal ? ' total' : '');
    if (hint) row.title = hint;
    const l = document.createElement('span');
    l.className = 'label';
    const dot = document.createElement('i');
    dot.style.background = color;
    l.append(dot, document.createTextNode(label));
    const n = document.createElement('span');
    n.className = 'num';
    n.textContent = num;
    row.append(l, n);
    return row;
  }

  function renderFees(group) {
    const data = group.data || {};
    const items = Array.isArray(data.invoiceItems) ? data.invoiceItems : [];
    const host = $('feeList');
    host.textContent = '';

    $('feeSub').textContent = items.length
      ? 'invoiceItems[] · ' + items.length + ' 条'
      : 'invoiceItems[] 为空，费用还没解析';

    const map = new Map();
    items.forEach(function (it) {
      const key = String(it.code || '其他');
      const cur = map.get(key) || { code: key, name: it.name || key, amount: 0, count: 0 };
      cur.amount += Number(it.amount) || 0;
      cur.count += 1;
      map.set(key, cur);
    });

    const colors = ['var(--red)', 'var(--amber)', 'var(--accent)', 'var(--cyan)', 'var(--green)'];
    let total = 0;
    let i = 0;
    map.forEach(function (g) {
      total += g.amount;
      host.append(feeRow(
        g.name + (g.count > 1 ? ' 等 ' + g.count + ' 条' : ''),
        money(g.amount), colors[i % colors.length], 'invoiceItems[].code = ' + g.code
      ));
      i += 1;
    });

    if (map.size) host.append(feeRow('合计（invoiceItems）', money(total), 'var(--red)', '', true));
    if (!host.childNodes.length) host.append(emptyBox('data.invoiceItems[]', '为空，费用还没解析'));
  }

  function renderGuide(group) {
    const a = (group && group.data && group.data.assignments) ? group.data.assignments : {};
    const host = $('guideBody');
    const sub = $('guideSub');
    host.textContent = '';
    const rows = [];
    if (a.guide || group.data.guestTourLeader) rows.push(['导游', a.guide || group.data.guestTourLeader || '未安排']);
    if (a.driver) rows.push(['司机', a.driver]);
    if (a.coach) rows.push(['车辆', a.coach]);
    if (a.leader) rows.push(['领队', a.leader]);
    if (a.travelAgency) rows.push(['组团社', a.travelAgency]);
    if (a.segmentName) rows.push(['派团段', a.segmentName]);
    if (a.start && (a.start.date || a.start.location)) rows.push(['开始', [a.start.date, a.start.location].filter(Boolean).join(' / ')]);
    if (a.end && (a.end.date || a.end.location)) rows.push(['结束', [a.end.date, a.end.location].filter(Boolean).join(' / ')]);
    if (a.chargeRule && (a.chargeRule.serviceFee || a.chargeRule.tip)) rows.push(['费用规则', [a.chargeRule.serviceFee, a.chargeRule.tip].filter(Boolean).join(' · ')]);
    if (a.notes && Array.isArray(a.notes) && a.notes.length) rows.push(['备注', a.notes.join('；')]);
    if (a.status) rows.push(['派团状态', a.status]);
    sub.textContent = a.segmentName ? (a.segmentName + ' · ' + (a.status || '未派团')) : '派团与导游车辆安排';
    if (!rows.length) {
      host.append(emptyBox('data.assignments', '暂无导游 / 派团安排'));
      return;
    }
    rows.forEach(function (row) {
      const el = document.createElement('div');
      el.className = 'kv-row';
      const k = document.createElement('span');
      k.textContent = row[0];
      const v = document.createElement('span');
      v.textContent = row[1];
      el.append(k, v);
      host.append(el);
    });
  }

  /* ---------- Gmail API：浏览器内只读 OAuth，不经过本机桥 ---------- */
  const GMAIL_CLIENT_ID = (window.ROLLUP_GMAIL_CONFIG || {}).clientId || '';
  const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
  const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1';
  let googleIdentityPromise = null;
  const mail = { accessToken: '', tokenClient: null, messages: [], selected: null, attachments: [], matchedCount: 0 };

  const mailEls = {
    sub: $('mailSub'), hint: $('mailHint'), list: $('mailList'), detail: $('mailDetail'),
    query: $('mailQuery'), after: $('mailAfter'), before: $('mailBefore'), max: $('mailMax'),
    searchBtn: $('mailSearchBtn'), connectBtn: $('gmailConnectBtn'), disconnectBtn: $('gmailDisconnectBtn')
  };

  function mailHint(text, tone) {
    if (!mailEls.hint) return;
    mailEls.hint.textContent = text || '';
    mailEls.hint.className = 'mail-hint' + (tone ? ' is-' + tone : '');
  }

  function renderGmailStatus() {
    if (!mailEls.sub) return;
    const connected = Boolean(mail.accessToken);
    mailEls.sub.textContent = connected ? 'Gmail 已连接 · 只读权限' : '尚未连接 Gmail';
    mailEls.connectBtn.hidden = connected;
    mailEls.disconnectBtn.hidden = !connected;
    mailEls.searchBtn.disabled = !connected;
    if (connected) {
      mailHint('已授权只读访问。邮件与附件信息直接从 Gmail API 获取；授权只保存在当前页面内存。', 'ok');
    } else if (!GMAIL_CLIENT_ID) {
      mailHint('还未配置 Google OAuth 客户端 ID。授权设置完成后即可搜索 Gmail。', 'err');
    } else {
      mailHint('点击“授权并连接 Gmail”，在 Google 页面确认只读授权。', '');
    }
  }

  function loadGoogleIdentityServices() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
    if (googleIdentityPromise) return googleIdentityPromise;
    googleIdentityPromise = new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = function () {
        googleIdentityPromise = null;
        reject(new Error('无法加载 Google 授权组件，请检查网络后重试'));
      };
      document.head.append(script);
    });
    return googleIdentityPromise;
  }

  function authorizeGmail() {
    if (!GMAIL_CLIENT_ID) return Promise.reject(new Error('缺少 OAuth 客户端 ID；先完成 Google Cloud 配置步骤'));
    return loadGoogleIdentityServices().then(function () {
      return new Promise(function (resolve, reject) {
        mail.tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: GMAIL_CLIENT_ID,
          scope: GMAIL_SCOPE,
          callback: function (response) {
            if (response.error) {
              reject(new Error(response.error_description || response.error));
              return;
            }
            if (!response.access_token) {
              reject(new Error('Google 没有返回访问令牌'));
              return;
            }
            mail.accessToken = response.access_token;
            resolve();
          },
          error_callback: function (error) {
            reject(new Error(error.message || 'Google OAuth 授权失败'));
          }
        });
        mail.tokenClient.requestAccessToken({ prompt: 'consent' });
      });
    });
  }

  function gmailApi(path, params) {
    const query = new URLSearchParams(params || {});
    const url = GMAIL_API + path + (query.toString() ? '?' + query.toString() : '');
    return fetch(url, { headers: { Authorization: 'Bearer ' + mail.accessToken } }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) {
          if (res.status === 401) {
            mail.accessToken = '';
            renderGmailStatus();
          }
          const message = body.error && body.error.message;
          throw new Error(message || ('Gmail API 请求失败（HTTP ' + res.status + '）'));
        }
        return body;
      });
    });
  }

  function gmailHeader(headers, name) {
    const hit = (headers || []).find(function (header) {
      return String(header.name || '').toLowerCase() === name.toLowerCase();
    });
    return hit ? decodeMimeHeader(hit.value || '') : '';
  }

  function decodeMimeHeader(value) {
    return String(value || '').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, function (match, charset, encoding, data) {
      try {
        let bytes;
        if (encoding.toLowerCase() === 'b') {
          const binary = atob(data);
          bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        } else {
          const binary = data.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, function (_, hex) {
            return String.fromCharCode(parseInt(hex, 16));
          });
          bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        }
        return new TextDecoder(charset).decode(bytes);
      } catch (e) {
        return match;
      }
    });
  }

  function attachmentCount(part) {
    if (!part) return 0;
    const own = part.filename ? 1 : 0;
    return own + (part.parts || []).reduce(function (sum, child) { return sum + attachmentCount(child); }, 0);
  }

  function collectAttachments(part, out) {
    if (!part) return out;
    if (part.filename) {
      const body = part.body || {};
      out.push({
        name: part.filename,
        size: Number(body.size) || 0,
        contentType: part.mimeType || '',
        kind: kindOf(part.filename)
      });
    }
    (part.parts || []).forEach(function (child) { collectAttachments(child, out); });
    return out;
  }

  function decodeGmailBody(data) {
    if (!data) return '';
    const base64 = data.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function collectBodies(part, out) {
    if (!part) return;
    if (part.body && part.body.data) {
      const text = decodeGmailBody(part.body.data);
      if (part.mimeType === 'text/plain') out.plain.push(text);
      else if (part.mimeType === 'text/html') out.html.push(text);
    }
    (part.parts || []).forEach(function (child) { collectBodies(child, out); });
  }

  function gmailMessageText(payload) {
    const bodies = { plain: [], html: [] };
    collectBodies(payload, bodies);
    if (bodies.plain.length) return bodies.plain.join('\n');
    if (bodies.html.length) {
      return new DOMParser().parseFromString(bodies.html.join('\n'), 'text/html').body.textContent || '';
    }
    return '';
  }

  function gmailDate(value) {
    if (!value) return '';
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
  }

  function disconnectGmail() {
    const token = mail.accessToken;
    mail.accessToken = '';
    mail.messages = [];
    mail.selected = null;
    mail.attachments = [];
    mail.list.textContent = '';
    mail.list.hidden = true;
    mail.detail.textContent = '';
    mail.detail.hidden = true;
    if (token && window.google && window.google.accounts && window.google.accounts.oauth2) {
      window.google.accounts.oauth2.revoke(token, function () {});
    }
    renderGmailStatus();
  }

  function connectGmail() {
    if (!mailEls.connectBtn || mailEls.connectBtn.disabled) return;
    mailEls.connectBtn.disabled = true;
    mailHint('正在打开 Google 授权…');
    authorizeGmail().then(function () {
      renderGmailStatus();
      return mailSearch();
    }).catch(function (err) {
      mailHint(err.message, 'err');
    }).then(function () {
      mailEls.connectBtn.disabled = false;
    });
  }

  function mailCode(m) {
    const text = String((m && m.subject) || '');
    const patterns = [
      /\b\d{6,8}[A-Z]{2,4}\d{2,4}\b/i,
      /\b[A-Z]{2,6}\d{3,}(?:-[A-Z0-9]+){1,2}\b/i,
      /\b[A-Z]{3,6}\d{3,}(?:-[A-Z0-9]+)+\b/i
    ];
    for (let i = 0; i < patterns.length; i++) {
      const match = text.match(patterns[i]);
      if (match) return match[0];
    }
    return '';
  }

  function renderMailList() {
    const list = mailEls.list;
    list.textContent = '';
    if (!mail.messages.length) { list.hidden = true; return; }
    list.hidden = false;
    mail.messages.forEach(function (m) {
      const li = document.createElement('li');
      li.className = 'mail-item' + (mail.selected && mail.selected.messageId === m.messageId ? ' is-active' : '');
      li.dataset.messageId = m.messageId;

      const line = document.createElement('div');
      line.className = 'line';
      const code = document.createElement('span');
      code.className = 'code';
      code.textContent = mailCode(m) || '—';
      const subject = document.createElement('span');
      subject.className = 'subject';
      subject.textContent = m.subject || '(无主题)';
      subject.title = m.subject || '';
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = (m.attachmentsCount || 0) + ' 个附件';
      line.append(code, subject, tag);

      const sub = document.createElement('small');
      sub.textContent = (m.date || '—') + ' · ' + (m.from || '—');
      sub.title = sub.textContent;

      li.append(line, sub);
      list.append(li);
    });
  }

  function mailSearch() {
    const btn = mailEls.searchBtn;
    if (!btn || btn.disabled || !mail.accessToken) return Promise.resolve();
    btn.disabled = true;
    btn.textContent = '搜索中…';
    mailHint('正在通过 Gmail API 搜索邮件…');
    let query = mailEls.query.value.trim();
    const after = mailEls.after.value.trim();
    const before = mailEls.before.value.trim();
    if (after) query += (query ? ' ' : '') + 'after:' + after;
    if (before) query += (query ? ' ' : '') + 'before:' + before;
    const maxResults = Math.min(60, Math.max(1, Number(mailEls.max.value) || 60));

    return gmailApi('/users/me/messages', {
      q: query,
      maxResults: String(maxResults)
    }).then(function (res) {
      const ids = res.messages || [];
      const previews = ids.slice(0, 12);
      return Promise.all(previews.map(function (item) {
        return gmailApi('/users/me/messages/' + encodeURIComponent(item.id), { format: 'full' })
          .then(function (message) {
            const headers = message.payload ? message.payload.headers : [];
            return {
              messageId: message.id,
              threadId: message.threadId || '',
              subject: gmailHeader(headers, 'Subject'),
              from: gmailHeader(headers, 'From'),
              date: gmailDate(gmailHeader(headers, 'Date')),
              attachmentsCount: attachmentCount(message.payload)
            };
          });
      })).then(function (messages) {
        mail.messages = messages;
        mail.matchedCount = res.resultSizeEstimate || ids.length;
      });
    }).then(function () {
      mail.selected = null;
      mail.attachments = [];
      renderMailList();
      mailEls.detail.hidden = true;
      mailHint('匹配约 ' + (mail.matchedCount || 0) + ' 封，显示前 ' + mail.messages.length + ' 封；点一封查看正文与附件');
    }).catch(function (err) {
      mailHint(err.message, 'err');
    }).then(function () {
      btn.disabled = false;
      btn.textContent = '搜索邮件';
      btn.disabled = !mail.accessToken;
    });
  }

  /* 选中一封：直接从 Gmail API 读取 MIME 正文与附件元数据。 */
  function mailSelect(messageId) {
    mailHint('正在从 Gmail 读取邮件…');
    gmailApi('/users/me/messages/' + encodeURIComponent(messageId), { format: 'full' }).then(function (message) {
      const headers = message.payload ? message.payload.headers : [];
      const text = gmailMessageText(message.payload);
      mail.selected = {
        messageId: message.id,
        threadId: message.threadId || '',
        subject: gmailHeader(headers, 'Subject'),
        from: gmailHeader(headers, 'From'),
        to: gmailHeader(headers, 'To'),
        cc: gmailHeader(headers, 'Cc'),
        date: gmailDate(gmailHeader(headers, 'Date')),
        text: text,
        textPreview: text.slice(0, 1500)
      };
      mail.attachments = collectAttachments(message.payload, []);
      renderMailList();
      renderMailDetail();
      mailHint('已读取正文与 ' + mail.attachments.length + ' 个附件的基本信息。', 'ok');
    }).catch(function (err) {
      mailHint(err.message, 'err');
    });
  }

  function mailField(label, value) {
    const cell = document.createElement('div');
    cell.className = 'pkg-field';
    const span = document.createElement('span');
    span.textContent = label;
    const b = document.createElement('b');
    b.textContent = String(value || '—');
    b.title = b.textContent;
    cell.append(span, b);
    return cell;
  }

  function mailFileList() {
    const list = document.createElement('ul');
    list.className = 'file-list';
    if (!mail.attachments.length) {
      const li = document.createElement('li');
      li.append(emptyBox('attachments[]', '这封邮件没有可登记的附件'));
      list.append(li);
      return list;
    }
    mail.attachments.forEach(function (file) {
      const ext = extTone(file.name);
      const item = document.createElement('li');
      item.className = 'file-item';
      const badge = document.createElement('span');
      badge.className = 'file-ext' + (ext.tone ? ' ' + ext.tone : '');
      badge.textContent = (ext.ext || 'file').toUpperCase().slice(0, 4);
      const body = document.createElement('span');
      body.className = 'file-body';
      const name = document.createElement('b');
      name.textContent = file.name || '未命名附件';
      name.title = file.name || '';
      const sub = document.createElement('small');
      sub.textContent = (KINDS[file.kind] || '其他附件') + ' · ' + formatSize(file.size);
      body.append(name, sub);
      item.append(badge, body);
      list.append(item);
    });
    return list;
  }

  function renderMailDetail() {
    const host = mailEls.detail;
    const sel = mail.selected;
    host.textContent = '';
    if (!sel) { host.hidden = true; return; }
    host.hidden = false;

    const meta = document.createElement('div');
    meta.className = 'pkg-meta';
    meta.append(
      mailField('邮件主题', sel.subject),
      mailField('发件人', sel.from),
      mailField('收件时间', sel.date),
      mailField('附件 / 正文字数', mail.attachments.length + ' 个 · ' + String((sel.text || '').length) + ' 字')
    );
    host.append(meta);

    const caption = document.createElement('p');
    caption.className = 'pkg-note';
    caption.textContent = '邮件正文预览（显示前 1500 字）：';
    host.append(caption);

    const preview = document.createElement('div');
    preview.className = 'mail-preview';
    preview.textContent = sel.textPreview || String(sel.text || '').slice(0, 1500) || '（正文为空）';
    host.append(preview);

    host.append(mailFileList());
    const note = document.createElement('p');
    note.className = 'pkg-note';
    note.textContent = '当前已移除本机桥与 DeepSeek 调用；邮件只读检索可用，AI 解析和附件下载暂未接入。';
    host.append(note);
  }

  if (mailEls.searchBtn) {
    mailEls.searchBtn.addEventListener('click', mailSearch);
    mailEls.connectBtn.addEventListener('click', connectGmail);
    mailEls.disconnectBtn.addEventListener('click', disconnectGmail);
    mailEls.list.addEventListener('click', function (e) {
      const item = e.target.closest('.mail-item');
      if (item && item.dataset.messageId) mailSelect(item.dataset.messageId);
    });
    [mailEls.query, mailEls.after, mailEls.before, mailEls.max].forEach(function (input) {
      if (!input) return;
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') mailSearch(); });
    });
    renderGmailStatus();
  }

  function daysOf(group) {
    return Array.isArray((group.data || {}).dayPlans) ? group.data.dayPlans : [];
  }

  function pickDayIndex(group) {
    const days = daysOf(group);
    const onGoing = days.findIndex(function (d) { return String(d.status || '') === 'onGoing'; });
    if (onGoing >= 0) return onGoing;
    const now = new Date();
    const iso = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
      + '-' + String(now.getDate()).padStart(2, '0');
    const today = days.findIndex(function (d) {
      const p = parseDay(d.date);
      return p && p.iso === iso;
    });
    return today >= 0 ? today : 0;
  }

  function renderGroup(group) {
    const days = daysOf(group);
    if (state.dayIndex >= days.length) state.dayIndex = 0;
    $('editTripBtn').disabled = false;
    renderBanner(group, days, state.dayIndex);
    renderPackage(group);
    renderKpi(group, days, state.dayIndex);
    renderDay(group, days, state.dayIndex);
    renderResources(group, days[state.dayIndex]);
    renderGuests(group);
    renderFees(group);
    renderGuide(group);
  }

  function cloneRecord(record) {
    return JSON.parse(JSON.stringify(record));
  }

  function newBlankGroup() {
    return {
      schemaVersion: SCHEMA.version || 2,
      meta: {
        groupId: '',
        status: 'lead',
        source: 'manual',
        receivedTime: '',
        latestUpdate: '',
        sourceRecordData: {}
      },
      data: {
        travelAgency: '',
        guestTourLeader: '',
        adults: 0,
        children: 0,
        infant: 0,
        note: '',
        dayPlans: [{
          index: 1,
          date: todayISO(),
          destination: '',
          places: [],
          sites: [],
          supplierList: [],
          connectedCarrier: [],
          dayPlanDetailTexts: [],
          status: '',
          note: ''
        }],
        flights: [],
        assignments: {},
        guestsDetail: [],
        rooms: [],
        invoiceItems: [],
        payments: { received: 0, remaining: 0 },
        operations: {}
      },
      attachments: []
    };
  }

  function listField(value) {
    return Array.isArray(value) ? value.join(', ') : '';
  }

  function editorField(label, name, value, options) {
    const config = options || {};
    const wrapper = document.createElement('label');
    wrapper.className = 'mail-field' + (config.wide ? ' editor-wide' : '');
    const caption = document.createElement('span');
    caption.textContent = label;
    const input = document.createElement('input');
    input.type = config.type || 'text';
    input.name = name;
    input.value = value || '';
    if (config.maxLength) input.maxLength = config.maxLength;
    if (config.min !== undefined) input.min = String(config.min);
    if (config.step) input.step = config.step;
    if (config.list) input.setAttribute('list', config.list);
    wrapper.append(caption, input);
    return wrapper;
  }

  function renderEditorDays(group) {
    const host = $('editorDays');
    host.textContent = '';
    const days = daysOf(group);
    days.forEach(function (day, dayIndex) {
      const card = document.createElement('section');
      card.className = 'editor-day';
      card.dataset.dayIndex = String(dayIndex);

      const head = document.createElement('div');
      head.className = 'editor-day-head';
      const title = document.createElement('b');
      title.textContent = '第 ' + (dayIndex + 1) + ' 天';

      const dateWrap = document.createElement('div');
      dateWrap.className = 'editor-day-date';
      const date = document.createElement('input');
      date.type = 'date';
      date.value = parseISODate(day.date) || '';
      date.dataset.dayField = 'date';
      date.setAttribute('aria-label', '第 ' + (dayIndex + 1) + ' 天日期');
      dateWrap.append(date);

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'editor-day-toggle';
      const more = document.createElement('div');
      more.className = 'editor-day-more';
      more.hidden = !editorState.daysDetailsOpen;
      toggle.textContent = more.hidden ? '更多信息' : '收起更多';
      toggle.addEventListener('click', function () {
        more.hidden = !more.hidden;
        toggle.textContent = more.hidden ? '更多信息' : '收起更多';
      });
      head.append(title, dateWrap, toggle);

      const removeDay = document.createElement('button');
      removeDay.type = 'button';
      removeDay.className = 'btn';
      removeDay.dataset.editorAction = 'remove-day';
      removeDay.dataset.dayIndex = String(dayIndex);
      removeDay.textContent = '删除这一天';
      head.append(removeDay);
      card.append(head);

      const fields = document.createElement('div');
      fields.className = 'editor-day-fields';
      fields.append(
        editorField('住宿城市', 'destination', day.destination || '', { list: 'datalist-locality' }),
        editorField('游玩城市（逗号分隔）', 'places', listField(day.places), { list: 'datalist-attraction', wide: true }),
        editorField('景点（逗号分隔）', 'sites', listField(day.sites), { list: 'datalist-attraction', wide: true }),
        editorField('供应商（酒店/车辆/餐厅，逗号分隔）', 'suppliers', listField(day.supplierList), { list: 'datalist-supplier', wide: true }),
        editorField('中转航班（逗号分隔）', 'carriers', listField(day.connectedCarrier), { wide: true })
      );
      refreshPlaceDatalists();
      fields.querySelectorAll('input').forEach(function (input) {
        input.dataset.dayField = input.name;
      });
      more.append(fields);
      card.append(more);

      const nodes = document.createElement('div');
      nodes.className = 'editor-nodes';
      detailTexts(day).forEach(function (item, nodeIndex) {
        nodes.append(renderEditorNode(item, dayIndex, nodeIndex));
      });

      const dayActions = document.createElement('div');
      dayActions.className = 'editor-day-actions';
      const addNode = document.createElement('button');
      addNode.type = 'button';
      addNode.className = 'btn';
      addNode.dataset.editorAction = 'add-node';
      addNode.dataset.dayIndex = String(dayIndex);
      addNode.textContent = '添加行程节点';
      dayActions.append(addNode);

      card.append(nodes, dayActions);
      host.append(card);
    });
  }

  function renderEditorNode(item, dayIndex, nodeIndex) {
    const row = document.createElement('div');
    row.className = 'editor-node';
    row.dataset.dayIndex = String(dayIndex);
    row.dataset.nodeIndex = String(nodeIndex);
    const time = document.createElement('input');
    time.type = 'time';
    time.dataset.nodeField = 'time';
    time.value = parseTime(item.time);
    time.setAttribute('aria-label', '节点时间');
    const text = document.createElement('input');
    text.type = 'text';
    text.dataset.nodeField = 'text';
    text.maxLength = 500;
    text.value = item.text || '';
    text.placeholder = '活动、交通或备注';
    text.setAttribute('aria-label', '行程节点内容');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'editor-node-remove';
    remove.dataset.editorAction = 'remove-node';
    remove.dataset.dayIndex = String(dayIndex);
    remove.dataset.nodeIndex = String(nodeIndex);
    remove.textContent = '删除';
    row.append(time, text, remove);
    return row;
  }

  function showEditor(group, isNew) {
    setView('itinerary');
    editorState.group = cloneRecord(group);
    editorState.originalKey = isNew ? '' : groupKeyOf(group);
    editorState.isNew = Boolean(isNew);
    editorState.detailsOpen = !isNew;
    editorState.daysDetailsOpen = !isNew;
    editorState.codeTouched = Boolean((group.meta || {}).groupId);

    const form = $('itineraryForm');
    const codeInput = form.elements.groupId;
    codeInput.value = (group.meta || {}).groupId || '';
    codeInput.readOnly = !isNew;
    $('editorTitle').textContent = isNew ? '新建行程' : '编辑行程 · ' + (groupKeyOf(group) || '未命名团');
    $('codeHint').textContent = isNew
      ? '未填团号时，自动使用 PTA + 第一天日期'
      : '编辑时保留原团号；如需修改请新建行程。';
    $('editorAdvanced').hidden = !editorState.detailsOpen;
    $('expandEditorBtn').textContent = editorState.detailsOpen ? '收起更多信息' : '展开更多信息';

    $('editorCard').hidden = false;
    $('editorStatus').hidden = true;
    clearEditorError();
    renderEditorDays(group);

    const editorCard = $('editorCard');
    if (editorCard && editorCard.scrollIntoView) {
      editorCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (isNew) {
      const firstDate = $('editorDays').querySelector('.editor-day[data-day-index="0"] .editor-day-date input');
      if (firstDate) {
        firstDate.focus();
        if (firstDate.select) firstDate.select();
      }
    }
  }

  function clearEditorError() {
    const prior = $('editorError');
    if (prior) prior.remove();
  }

  function showEditorError(message) {
    clearEditorError();
    const error = document.createElement('p');
    error.id = 'editorError';
    error.className = 'editor-error';
    error.textContent = message;
    $('editorDays').before(error);
  }

  function splitList(value) {
    return String(value || '').split(/[,，]/).map(function (item) { return item.trim(); }).filter(Boolean);
  }

  function readEditorRecord() {
    const form = $('itineraryForm');
    const record = editorState.group;
    const data = record.data || (record.data = {});
    record.meta = record.meta || {};
    record.meta.groupId = form.elements.groupId.value.trim();
    data.travelAgency = form.elements.travelAgency.value.trim();
    data.guestTourLeader = form.elements.guestTourLeader.value.trim();
    data.adults = Number(form.elements.adults.value) || 0;
    data.children = Number(form.elements.children.value) || 0;
    data.infant = Number(form.elements.infant.value) || 0;
    data.dayPlans = Array.from($('editorDays').querySelectorAll('.editor-day')).map(function (card, index) {
      const prior = (daysOf(record)[index] || {});
      const fields = {};
      card.querySelectorAll('[data-day-field]').forEach(function (input) {
        fields[input.dataset.dayField] = input.value;
      });
      const nodes = Array.from(card.querySelectorAll('.editor-node')).map(function (row) {
        const time = row.querySelector('[data-node-field="time"]').value.replace(/\D/g, '');
        const text = row.querySelector('[data-node-field="text"]').value.trim();
        return { time: time, text: text };
      }).filter(function (item) { return item.time || item.text; });
      return Object.assign({}, prior, {
        index: index + 1,
        date: fields.date ? fields.date.replace(/-/g, '') : '',
        destination: fields.destination.trim(),
        places: splitList(fields.places),
        sites: splitList(fields.sites),
        supplierList: splitList(fields.suppliers),
        connectedCarrier: splitList(fields.carriers),
        dayPlanDetailTexts: nodes
      });
    });
    const days = data.dayPlans;
    if (editorState.isNew && !String(record.meta.groupId || '').trim()) {
      record.meta.groupId = days.length ? defaultCodeForDay(days[0]) : defaultCodeForDay({ date: todayISO() });
      form.elements.groupId.value = record.meta.groupId;
    }
    return record;
  }

  function addBlankDay() {
    const record = readEditorRecord();
    record.data.dayPlans.push({
      index: record.data.dayPlans.length + 1,
      date: '',
      destination: '',
      places: [],
      sites: [],
      supplierList: [],
      connectedCarrier: [],
      dayPlanDetailTexts: [],
      status: '',
      note: ''
    });
    editorState.group = record;
    renderEditorDays(record);
  }

  function handleEditorAction(event) {
    const button = event.target.closest('[data-editor-action]');
    if (!button) return;
    const record = readEditorRecord();
    const dayIndex = Number(button.dataset.dayIndex);
    const days = record.data.dayPlans;
    if (button.dataset.editorAction === 'add-node' && days[dayIndex]) {
      days[dayIndex].dayPlanDetailTexts.push({ time: '', text: '' });
    } else if (button.dataset.editorAction === 'remove-node' && days[dayIndex]) {
      days[dayIndex].dayPlanDetailTexts.splice(Number(button.dataset.nodeIndex), 1);
    } else if (button.dataset.editorAction === 'remove-day') {
      days.splice(dayIndex, 1);
      days.forEach(function (day, index) { day.index = index + 1; });
    }
    editorState.group = record;
    renderEditorDays(record);
  }

  function saveEditor(event) {
    event.preventDefault();
    clearEditorError();
    const record = readEditorRecord();
    const days = (record.data && record.data.dayPlans) || [];
    if (!days.length) {
      showEditorError('至少保留一天行程。');
      return;
    }
    const invalidIndex = days.findIndex(function (day) { return !parseISODate(day.date); });
    if (invalidIndex >= 0) {
      showEditorError('请填写第 ' + (invalidIndex + 1) + ' 天的日期。');
      const input = $('editorDays').querySelector('.editor-day[data-day-index="' + invalidIndex + '"] .editor-day-date input');
      if (input) input.focus();
      return;
    }
    const key = groupKeyOf(record);
    if (!key) {
      showEditorError('请填写团号后再保存。');
      $('itineraryForm').elements.groupId.focus();
      return;
    }
    if (!editorState.isNew && key !== editorState.originalKey) {
      showEditorError('编辑行程不能修改团号，请新建行程后再操作。');
      return;
    }
    const duplicate = allGroups.find(function (group) {
      return groupKeyOf(group) === key && groupKeyOf(group) !== editorState.originalKey;
    });
    if (duplicate) {
      showEditorError('这个团号已存在，请检查团号，避免覆盖另一条行程。');
      $('itineraryForm').elements.groupId.focus();
      return;
    }

    record.meta.status = record.meta.status || 'lead';
    record.meta.source = record.meta.source || 'manual';
    record.meta.latestUpdate = new Date().toISOString();

    const nextLocal = localGroups.filter(function (group) {
      return groupKeyOf(group) !== editorState.originalKey && groupKeyOf(group) !== key;
    }).concat([record]);
    try {
      commitLocalGroups(nextLocal);
    } catch (error) {
      showEditorError('保存失败：浏览器本地存储不可用或空间不足。请先复制行程内容，避免关闭页面后丢失。');
      return;
    }

    $('editorCard').hidden = true;
    $('editorStatus').hidden = false;
    $('editorStatus').className = 'mail-hint is-ok';
    $('editorStatus').textContent = '行程已保存在此浏览器。当前仅本机可见，尚未同步 Supabase。';
    editorState.group = null;
    selectGroup(key);
  }

  function entryOf(group) {
    const meta = group.meta || {};
    const st = statusOf(meta.status);
    const days = daysOf(group);
    const files = group.attachments || [];
    return {
      key: groupKeyOf(group),
      code: meta.groupId || '—',
      tag: group._mail ? ('邮件 · ' + files.length + ' 个附件')
        : ((group._ai ? 'AI 解析 · ' : '') + days.length + ' 天 · ' + files.length + ' 个附件'),
      sub: group._mail ? '团包邮件 · 邮件主题：' + (groupTitle(group) || '—') : (groupTitle(group) + ' · ' + st.label),
      text: (groupKeyOf(group) + ' ' + groupTitle(group) + ' ' + String((group.data || {})._mailSubject || '')).toLowerCase()
    };
  }

  function treeSectionOf(group, currentKey) {
    if (isCancelledGroup(group)) return 'history';
    if (groupKeyOf(group) === currentKey) return 'current';
    const range = tripRange(group);
    if (!range) return 'unscheduled';
    const today = todayISO();
    if (range.start > today) return 'future';
    return 'history';
  }

  function renderTreeCurrent(current) {
    const host = $('treeCurrent');
    host.textContent = '';
    const kicker = document.createElement('div');
    kicker.className = 'tree-kicker';
    kicker.textContent = '当下团';
    const code = document.createElement('div');
    code.className = 'tree-current-code';
    code.textContent = current ? groupKeyOf(current) : '—';
    const title = document.createElement('div');
    title.className = 'tree-current-meta';
    title.textContent = current ? groupTitle(current) : '暂无当下团';
    const meta = document.createElement('div');
    meta.className = 'tree-current-meta';
    meta.textContent = current
      ? (function () {
          const range = tripRange(current);
          const pax = (Number((current.data || {}).adults) || 0) + (Number((current.data || {}).children) || 0) + (Number((current.data || {}).infant) || 0);
          return (range ? range.start.slice(5).replace('-', '.') + ' – ' + range.end.slice(5).replace('-', '.') : '日期待解析')
            + ' · ' + (pax || 0) + ' 人 · ' + statusOf((current.meta || {}).status).label;
        })()
      : '导入已有团包，或新建一个行程。';
    host.append(kicker, code, title, meta);

    if (current && state.browsing && state.groupId !== groupKeyOf(current)) {
      const actions = document.createElement('div');
      actions.className = 'tree-current-actions';
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'btn';
      back.textContent = '返回当下团';
      back.addEventListener('click', backToCurrent);
      actions.append(back);
      host.append(actions);
    }
  }

  function renderTreeGroup(group, currentKey) {
    const row = document.createElement('div');
    row.className = 'tree-trip-row';
    const key = groupKeyOf(group);
    const days = daysOf(group);
    let children = null;

    if (days.length) {
      const caret = document.createElement('button');
      caret.type = 'button';
      caret.className = 'tree-caret';
      caret.textContent = '›';
      caret.setAttribute('aria-expanded', 'false');
      caret.setAttribute('aria-label', '展开或收起天数');
      caret.addEventListener('click', function (event) {
        event.stopPropagation();
        if (!children) return;
        const hidden = children.hidden;
        children.hidden = !hidden;
        caret.textContent = hidden ? '⌄' : '›';
        caret.setAttribute('aria-expanded', hidden ? 'true' : 'false');
      });
      row.append(caret);
    }

    const trip = document.createElement('button');
    trip.type = 'button';
    trip.className = 'tree-trip' + (key === currentKey ? ' is-current' : '');
    const top = document.createElement('div');
    top.className = 'tree-trip-top';
    const code = document.createElement('span');
    code.className = 'tree-trip-code';
    code.textContent = key || '—';
    const title = document.createElement('span');
    title.className = 'tree-trip-title';
    title.textContent = groupTitle(group);
    top.append(code, title);

    const meta = document.createElement('div');
    meta.className = 'tree-trip-meta';
    const range = tripRange(group);
    const pax = (Number((group.data || {}).adults) || 0) + (Number((group.data || {}).children) || 0) + (Number((group.data || {}).infant) || 0);
    const parts = [];
    if (range) parts.push(range.start.slice(5).replace('-', '.') + ' – ' + range.end.slice(5).replace('-', '.'));
    else parts.push('日期待解析');
    parts.push(statusOf((group.meta || {}).status).label);
    if (pax) parts.push(pax + ' 人');
    meta.textContent = parts.join(' · ');

    trip.append(top, meta);
    trip.addEventListener('click', function () { selectTreeGroup(key, null); });
    row.append(trip);

    if (days.length) {
      children = document.createElement('div');
      children.className = 'tree-children';
      children.hidden = key !== currentKey;
      days.forEach(function (day, dayIndex) {
        const dayButton = document.createElement('button');
        dayButton.type = 'button';
        dayButton.className = 'tree-day';
        const date = parseISODate(day.date);
        const place = (day.places || []).join(' / ') || day.destination || '待安排';
        dayButton.textContent = (dayIndex + 1) + ' · ' + (date ? date.slice(5).replace('-', '.') : '待定') + ' · ' + place;
        dayButton.addEventListener('click', function (event) {
          event.stopPropagation();
          selectTreeGroup(key, dayIndex);
        });
        children.append(dayButton);
      });
      row.append(children);
    }

    return row;
  }

  function renderTree() {
    const current = getCurrentTrip();
    const currentKey = current ? groupKeyOf(current) : '';
    renderTreeCurrent(current);

    const nodes = $('treeNodes');
    nodes.textContent = '';
    const sections = [
      { key: 'current', label: '当下团' },
      { key: 'future', label: '未来' },
      { key: 'history', label: '历史' },
      { key: 'unscheduled', label: '待安排' }
    ];
    const buckets = {};
    sections.forEach(function (section) { buckets[section.key] = []; });
    allGroups.forEach(function (group) {
      const key = treeSectionOf(group, currentKey);
      if (buckets[key]) buckets[key].push(group);
    });

    sections.forEach(function (section) {
      const list = buckets[section.key];
      if (!list.length) return;
      const wrap = document.createElement('div');
      wrap.className = 'tree-section';
      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'tree-group-head';
      head.setAttribute('aria-expanded', 'true');
      head.append(document.createTextNode(section.label + ' · ' + list.length));
      const listHost = document.createElement('div');
      listHost.className = 'tree-nodes';
      list.forEach(function (group) { listHost.append(renderTreeGroup(group, currentKey)); });
      wrap.append(head, listHost);
      head.addEventListener('click', function () {
        const hidden = listHost.hidden;
        listHost.hidden = !hidden;
        head.setAttribute('aria-expanded', hidden ? 'true' : 'false');
      });
      nodes.append(wrap);
    });

    if (!nodes.childNodes.length) {
      const empty = document.createElement('p');
      empty.className = 'tree-empty';
      empty.textContent = '还没有行程，点击“新建团”或“导入团包”。';
      nodes.append(empty);
    }

    $('treeSub').textContent = current ? '当前 / 未来 / 历史 / 待安排' : '未来 / 历史 / 待安排';
  }

  function openTree() {
    renderTree();
    const scrim = $('treeScrim');
    if (scrim) scrim.hidden = false;
    document.body.classList.add('tree-open');
    const close = $('treeCloseBtn');
    if (close) close.focus();
  }

  function closeTree() {
    const scrim = $('treeScrim');
    if (scrim) scrim.hidden = true;
    document.body.classList.remove('tree-open');
    const button = $('structureBtn');
    if (button) button.focus();
  }

  function updateHeader() {
    const current = getCurrentTrip();
    const currentKey = current ? groupKeyOf(current) : '';
    const codeEl = $('headerCurrentCode');
    if (codeEl) codeEl.textContent = currentKey || '—';
    const back = $('backCurrentBtn');
    if (back) back.hidden = !(state.groupId && state.groupId !== currentKey);
  }

  function selectGroup(key, dayIndex) {
    const hit = allGroups.find(function (group) { return groupKeyOf(group) === key; });
    if (!hit) return;
    const days = daysOf(hit);
    state.groupId = key;
    state.dayIndex = Number.isInteger(dayIndex) && dayIndex >= 0 && dayIndex < days.length
      ? dayIndex
      : pickDayIndex(hit);
    state.browsing = key !== groupKeyOf(getCurrentTrip());
    writeStored(STORE_GROUP, key);
    renderGroup(hit);
    updateHeader();
  }

  function selectTreeGroup(key, dayIndex) {
    selectGroup(key, dayIndex);
    setView('overview');
    closeTree();
  }

  function backToCurrent() {
    const current = getCurrentTrip();
    if (!current) {
      openImportModal();
      return;
    }
    selectGroup(groupKeyOf(current));
    setView('overview');
    closeTree();
  }

  /* ---------- 导入 / 事件绑定 ---------- */
  function normalizeImportedGroup(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const meta = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
    const code = String(meta.groupId || '').trim();
    if (!code) return null;
    const data = raw.data && typeof raw.data === 'object' ? raw.data : {};
    return {
      schemaVersion: raw.schemaVersion || (SCHEMA.version || 2),
      meta: Object.assign({}, meta, { groupId: code }),
      data: Object.assign({}, data, { dayPlans: Array.isArray(data.dayPlans) ? data.dayPlans : [] }),
      attachments: Array.isArray(raw.attachments) ? raw.attachments : []
    };
  }

  function extractGroupsFromParsed(parsed) {
    let list = null;
    if (Array.isArray(parsed)) list = parsed;
    else if (parsed && Array.isArray(parsed.groups)) list = parsed.groups;
    else if (parsed && parsed.meta) list = [parsed];
    return (list || []).map(normalizeImportedGroup).filter(Boolean);
  }

  function showImportStatus(message, ok) {
    const status = $('importStatus');
    if (!status) return;
    status.hidden = false;
    status.textContent = message;
    status.className = 'mail-hint ' + (ok ? 'is-ok' : 'is-err');
  }

  function openImportModal() {
    const modal = $('importModal');
    if (!modal) return;
    const status = $('importStatus');
    if (status) {
      status.hidden = true;
      status.textContent = '';
      status.className = 'mail-hint';
    }
    modal.hidden = false;
    const pick = $('importPickBtn');
    if (pick) pick.focus();
  }

  function closeImportModal() {
    const modal = $('importModal');
    if (modal) modal.hidden = true;
    const button = $('importHeaderBtn');
    if (button) button.focus();
  }

  function importFilesFromFileList(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    let nextLocal = localGroups.slice();
    const known = new Set(allGroups.map(groupKeyOf));
    const importedKeys = new Set();
    let added = 0;
    let updated = 0;
    const errors = [];
    let pending = files.length;
    let finished = false;

    function finish() {
      if (finished) return;
      finished = true;
      if (!added && !updated) {
        showImportStatus(errors.length
          ? '导入失败：' + errors.join('；')
          : '没有可导入的团包。请选择包含团号的 JSON 文件。', false);
        return;
      }
      try {
        commitLocalGroups(nextLocal);
      } catch (error) {
        showImportStatus('保存失败：' + (error && error.message ? error.message : '本地存储不可用'), false);
        return;
      }

      const current = getCurrentTrip();
      let target = current;
      if (!target) {
        target = nextLocal.find(function (group) { return importedKeys.has(groupKeyOf(group)); }) || nextLocal[0] || null;
      }
      if (target) {
        state.groupId = groupKeyOf(target);
        state.dayIndex = pickDayIndex(target);
        state.browsing = state.groupId !== groupKeyOf(getCurrentTrip());
        writeStored(STORE_GROUP, state.groupId);
        renderGroup(target);
        updateHeader();
        updateOverviewVisibility();
        renderTree();
      }

      const parts = [];
      if (added) parts.push('新建 ' + added);
      if (updated) parts.push('更新 ' + updated);
      let message = '已导入：' + parts.join('、') + '。';
      if (errors.length) message += ' 失败：' + errors.join('；');
      showImportStatus(message, !errors.length);
    }

    files.forEach(function (file) {
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const parsed = JSON.parse(String(reader.result || ''));
          const incoming = extractGroupsFromParsed(parsed);
          if (!incoming.length) return;
          incoming.forEach(function (group) {
            const key = groupKeyOf(group);
            if (known.has(key)) {
              nextLocal = nextLocal.filter(function (existing) {
                return groupKeyOf(existing) !== key;
              });
              nextLocal.push(group);
              updated += 1;
            } else {
              nextLocal.push(group);
              added += 1;
            }
            known.add(key);
            importedKeys.add(key);
          });
        } catch (error) {
          errors.push((file.name || '文件') + ': ' + (error && error.message ? error.message : '无效的 JSON'));
        } finally {
          pending -= 1;
          if (pending === 0) finish();
        }
      };
      reader.onerror = function () {
        errors.push((file.name || '文件') + ' 读取失败');
        pending -= 1;
        if (pending === 0) finish();
      };
      reader.readAsText(file);
    });
  }

  const root = document.documentElement;
  const themeBtn = $('themeToggle');
  $('newTripBtn').addEventListener('click', function () {
    showEditor(newBlankGroup(), true);
  });
  $('editTripBtn').addEventListener('click', function () {
    const group = currentGroup();
    if (group) showEditor(group, false);
  });
  $('itineraryForm').addEventListener('submit', saveEditor);
  $('addDayBtn').addEventListener('click', addBlankDay);
  $('editorDays').addEventListener('click', handleEditorAction);
  $('cancelEditorBtn').addEventListener('click', function () {
    $('editorCard').hidden = true;
    $('editorStatus').hidden = true;
    editorState.group = null;
    clearEditorError();
    updateOverviewVisibility();
  });
  $('expandEditorBtn').addEventListener('click', function () {
    editorState.detailsOpen = !editorState.detailsOpen;
    $('editorAdvanced').hidden = !editorState.detailsOpen;
    $('expandEditorBtn').textContent = editorState.detailsOpen ? '收起更多信息' : '展开更多信息';
  });
  const codeInput = $('itineraryForm').elements.groupId;
  if (codeInput) {
    codeInput.addEventListener('input', function () {
      editorState.codeTouched = Boolean(codeInput.value.trim());
    });
  }
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    });
  }

  document.querySelectorAll('#mainnav .nav-link').forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      setView(link.dataset.view || 'overview');
    });
  });

  const emptyNewBtn = $('emptyNewBtn');
  if (emptyNewBtn) emptyNewBtn.addEventListener('click', function () {
    showEditor(newBlankGroup(), true);
  });
  const emptyImportBtn = $('emptyImportBtn');
  if (emptyImportBtn) emptyImportBtn.addEventListener('click', openImportModal);

  $('dayTabs').addEventListener('click', function (e) {
    const btn = e.target.closest('.day-tab');
    if (!btn) return;
    state.dayIndex = Number(btn.dataset.dayIndex) || 0;
    const group = currentGroup();
    if (group) renderGroup(group);
  });

  const structureBtn = $('structureBtn');
  if (structureBtn) structureBtn.addEventListener('click', openTree);
  const treeCloseBtn = $('treeCloseBtn');
  if (treeCloseBtn) treeCloseBtn.addEventListener('click', closeTree);
  const treeScrim = $('treeScrim');
  if (treeScrim) treeScrim.addEventListener('click', closeTree);
  const treeNewBtn = $('treeNewBtn');
  if (treeNewBtn) treeNewBtn.addEventListener('click', function () {
    closeTree();
    showEditor(newBlankGroup(), true);
  });
  const treeImportBtn = $('treeImportBtn');
  if (treeImportBtn) treeImportBtn.addEventListener('click', function () {
    closeTree();
    openImportModal();
  });
  const backCurrentBtn = $('backCurrentBtn');
  if (backCurrentBtn) backCurrentBtn.addEventListener('click', backToCurrent);
  const importHeaderBtn = $('importHeaderBtn');
  if (importHeaderBtn) importHeaderBtn.addEventListener('click', openImportModal);

  const importPickBtn = $('importPickBtn');
  if (importPickBtn) importPickBtn.addEventListener('click', function () {
    const input = $('importFileModal');
    if (input) input.click();
  });
  const importBackBtn = $('importBackBtn');
  if (importBackBtn) importBackBtn.addEventListener('click', closeImportModal);
  const importCloseBtn = $('importCloseBtn');
  if (importCloseBtn) importCloseBtn.addEventListener('click', closeImportModal);
  const importFileModal = $('importFileModal');
  if (importFileModal) {
    importFileModal.addEventListener('change', function (e) {
      importFilesFromFileList(e.target.files);
      e.target.value = '';
    });
  }
  const importModal = $('importModal');
  if (importModal) {
    importModal.addEventListener('click', function (e) {
      if (e.target === importModal) closeImportModal();
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    const scrim = $('treeScrim');
    if (scrim && scrim.hidden === false) {
      closeTree();
      return;
    }
    const modal = $('importModal');
    if (modal && modal.hidden === false) closeImportModal();
  });

  function setView(name) {
    const view = name || 'overview';
    document.querySelectorAll('#mainnav .nav-link').forEach(function (link) {
      link.classList.toggle('is-active', link.dataset.view === view);
    });
    document.querySelectorAll('.view').forEach(function (el) {
      el.classList.toggle('view-active', el.dataset.view === view);
    });
    const titles = {
      overview: '当下团',
      itinerary: '行程',
      team: '团队',
      guide: '导游',
      resources: '资源',
      finance: '财务',
      reports: '报表',
      data: '资料'
    };
    const titleEl = $('pageTitle');
    if (titleEl) titleEl.textContent = titles[view] || '当下团';
    const subEl = $('pageSub');
    if (subEl && view !== 'overview') subEl.textContent = titles[view] || '';
  }

  function updateOverviewVisibility() {
    const current = getCurrentTrip();
    const has = Boolean(current || state.browsing);
    const overviewContent = $('overviewContent');
    const emptyState = $('emptyState');
    if (overviewContent) overviewContent.hidden = !has;
    if (emptyState) emptyState.hidden = has;
    const editBtn = $('editTripBtn');
    if (editBtn) editBtn.disabled = !(current || state.browsing);
    setView('overview');
  }

  /* ---------- 初始化 ---------- */
  /* 版本号：页头徽章 + 标签标题，用来确认线上是否已刷新（值来自 data/schema.js） */
  const APP_VERSION = window.ROLLUP_VERSION || '';
  if (APP_VERSION) {
    const badge = $('appVersion');
    if (badge) {
      badge.textContent = 'v' + APP_VERSION;
      badge.title = '前端版本 v' + APP_VERSION;
    }
    document.title = 'Rollup · 若来 · 把行程卷起来，出发 · v' + APP_VERSION;
  }

  const currentTrip = getCurrentTrip();
  if (currentTrip) {
    state.groupId = groupKeyOf(currentTrip);
    state.browsing = false;
    selectGroup(state.groupId);
  } else {
    state.groupId = '';
    state.browsing = false;
  }
  renderTree();
  updateHeader();
  updateOverviewVisibility();
})();