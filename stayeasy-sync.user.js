// ==UserScript==
// @name         StayEasy مزامنة رباط كل نص ساعة
// @namespace    stayeasy
// @version      2.0
// @description  يحدّث أسعار المحاكي من رباط كل نص ساعة من 10ص لـ 8م بتوقيت مصر (بأقل سعر لكل نوع)
// @match        https://app.getribat.com/*
// @grant        none
// @noframes
// @updateURL    https://managmentksa-cell.github.io/stayeasy-price-simulator/stayeasy-sync.user.js
// @downloadURL  https://managmentksa-cell.github.io/stayeasy-price-simulator/stayeasy-sync.user.js
// ==/UserScript==
(function () {
  'use strict';
  var STORE = 'https://script.google.com/macros/s/AKfycbwgeEGdvaL4pFF-OMb2vkPce8jeI_6Bagn7o850Z79_sNG-Ann3nwG-C6y-qZvDf39jFg/exec';
  var API = 'https://api.getribat.com/api/pms/properties';
  var END = '2027-12-31';
  var FROM = 10 * 60, TO = 20 * 60;   // بتوقيت القاهرة، وآخر مزامنة 8:00م
  var STEP = 30, RETRY = 5 * 60 * 1000;

  // وحدة المحاكي : [عقار رباط, وحدات رباط]  — لو أكتر من وحدة بيتاخد السعر الأقل
  var MAP = {
    'السلام 1|3 غرف': ['نزل السلام', ['AS101', 'AS102', 'AS103', 'AS104', 'AS105', 'AS106', 'AS107']],
    'السلام 2|3 غرف': ['ضيافة السلام', ['3BDR', '3BDR-6']],
    'السلام 2|غرفتين': ['ضيافة السلام', ['2BDR']],
    'السلام 2|غرفة': ['ضيافة السلام', ['1BDR']],
    'البدراني 1|غرفتين': ['نزل البدراني', ['AB101', 'AB103', 'AB104', 'AB105', 'AB107']],
    'البدراني 1|3 غرف': ['نزل البدراني', ['AB102', 'AB106']],
    'الراجحي|استوديو': ['نزل الراجحي', ['STUDIO (BAR)']],
    'الراجحي|غرفة': ['نزل الراجحي', ['1 BDR (BAR)']],
    'الراجحي|غرفتين': ['نزل الراجحي', ['2BDR (BAR)']],
    'نزل طابا|استوديو': ['نزل طابا', ['Studio']],
    'نزل طابا|غرفة وصالة': ['نزل طابا', ['1BDR+LIVING ROOM']],
    'نزل طابا|غرفتين': ['نزل طابا', ['2BDR']],
    'السحابة|غرفة': ['جلامور', ['1 BDR', '1 BDR Full Kitchen']],
    'السحابة|غرفتين': ['جلامور', ['2BDR (2BATH)', '2 BDR (1BATH)']],
    'ضيافة الجماوات B|استوديو': ['ضيافه الجماوات', ['STUDIO']],
    'ضيافة الجماوات B|غرفتين': ['ضيافه الجماوات', ['2BDR + 2BATH', '2BDR+1BATH']],
    'رؤى الجماوات|غرفة بمطبخ': ['رؤي الجماوات', ['Studio']],
    'رؤى الجماوات|غرفة وصالة': ['رؤي الجماوات', ['1BDR']],
    'أساسيات الجماوات|غرفتين': ['اساسيات الجماوات', ['2BDR']]
  };

  function norm(s) { return String(s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function riyadh(offsetDays) { return new Date(Date.now() + 3 * 36e5 + (offsetDays || 0) * 864e5).toISOString().slice(0, 10); }
  function idx(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5); }
  function three(b) { return [Math.round(b * 0.9), Math.round(b * 0.85), Math.round(b * 0.8)]; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  // رقم النص ساعة الحالية بتوقيت القاهرة، أو null لو برّه المواعيد
  function slot(now) {
    var p = {};
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(now).forEach(function (x) { p[x.type] = x.value; });
    var m = Number(p.hour) * 60 + Number(p.minute);
    var s = Math.floor(m / STEP) * STEP;
    return s >= FROM && s <= TO ? p.year + '-' + p.month + '-' + p.day + ' ' + s : null;
  }

  function getJson(url, opts) {
    return fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'سجّل دخول رباط' : 'خطأ ' + r.status);
      return r.json();
    });
  }

  async function pull() {
    var cred = { credentials: 'include' };
    var list = await getJson(API, cred);
    var props = Array.isArray(list) ? list : (list.properties || list.data || list.items || []);
    var cache = {}, snap = {}, missing = [];
    var range = '?start=' + riyadh(-1) + 'T22:00:00.000Z&end=' + END + 'T22:00:00.000Z';
    for (var key in MAP) {
      var prop = props.find(function (p) { return norm(p.name || p.title) === norm(MAP[key][0]); });
      if (!prop) { missing.push(key); continue; }
      if (!cache[prop.id]) cache[prop.id] = await getJson(API + '/' + prop.id + '/rates' + range, cred);
      var series = MAP[key][1].map(function (name) {
        var type = cache[prop.id].roomTypes.find(function (t) { return norm(t.name) === norm(name); });
        var plan = type && type.ratePlans.find(function (x) { return x.isBase; });
        return plan && plan.days;
      });
      if (series.some(function (s) { return !s; })) { missing.push(key); continue; }
      var dates = Object.keys(series[0]).sort();
      if (!dates.length) { missing.push(key); continue; }
      snap[key] = {
        s: dates[0],
        r: dates.map(function (d) {
          var v = series.map(function (s) { return s[d] && s[d].rate; }).filter(function (x) { return x > 0; });
          return v.length ? Math.min.apply(null, v) : null;
        })
      };
    }
    return { snap: snap, missing: missing };
  }

  // لأي تاريخ من النهارده: لو السعر اتغيّر في رباط يتحدّث في المحاكي، واليوم المتعدّل يدوي يفضل زي ما هو
  function diff(old, snap) {
    var data = {}, changed = 0, today = riyadh(0);
    Object.keys(snap).forEach(function (key) {
      var n = snap[key], o = old.base[key], sy = old.sync[key] || {};
      n.r.forEach(function (v, i) {
        var d = new Date(Date.parse(n.s) + i * 864e5).toISOString().slice(0, 10);
        if (d < today || v == null) return;
        var before = o && o.r[idx(o.s, d)];
        if (sy[d]) {
          if (same(sy[d], three(v))) return;
          if (before == null || !same(sy[d], three(before))) return; // تعديل يدوي
        } else if (before == null || before === v) {
          return; // يوم لسه متزامنش وسعره في رباط ما اتغيّرش
        }
        (data[key] = data[key] || {})[d] = three(v);
        changed++;
      });
    });
    return { data: data, changed: changed };
  }

  function post(action, code, data) {
    return getJson(STORE, {
      method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, code: code, data: data })
    }).then(function (j) {
      if (!j.ok) throw new Error(j.error === 'code' ? 'الرمز غلط' : (j.error || 'الحفظ فشل'));
      return j;
    });
  }

  var badge = document.createElement('button');
  badge.style.cssText = 'position:fixed;left:12px;bottom:56px;z-index:99999;padding:8px 12px;border-radius:999px;border:0;background:#14171f;color:#fff;font:600 12px sans-serif;cursor:pointer;direction:rtl';
  badge.textContent = 'مزامنة المحاكي: كل نص ساعة 10ص–8م';
  document.body.appendChild(badge);
  function show(text, bad) { badge.textContent = text; badge.style.background = bad ? '#b42318' : '#14171f'; }

  var busy = false;
  async function run() {
    if (busy) return;
    busy = true;
    var current = slot(new Date());
    try {
      localStorage.setItem('se_sync_try', Date.now());
      var code = localStorage.getItem('se_sync_code');
      if (!code) {
        code = (window.prompt('رمز أدمن المحاكي (مرة واحدة بس)') || '').trim();
        if (!code) throw new Error('محتاج الرمز');
      }
      show('جاري المزامنة…');
      var rabat = await pull();
      if (!Object.keys(rabat.snap).length) throw new Error('رباط مرجّعش أسعار');
      var old = await getJson(STORE, { redirect: 'follow' });
      if (!old.ok) throw new Error('المحاكي مش بيرد');
      var d = diff(old, rabat.snap);
      if (d.changed) await post('sync', code, d.data);
      await post('base', code, rabat.snap);
      localStorage.setItem('se_sync_code', code);
      if (current) localStorage.setItem('se_sync_slot', current);
      var time = new Date().toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' });
      show('✓ ' + time + ' — اتغيّر ' + d.changed + (rabat.missing.length ? ' — ناقص ' + rabat.missing.length + ' وحدة' : ''), rabat.missing.length > 0);
      badge.title = rabat.missing.join('\n');
    } catch (e) {
      if (e.message === 'الرمز غلط') localStorage.removeItem('se_sync_code');
      show('✗ المزامنة فشلت: ' + e.message, true);
    } finally {
      busy = false;
    }
  }

  function tick() {
    var current = slot(new Date());
    if (!current || localStorage.getItem('se_sync_slot') === current) return;
    // لو فشلت، يعيد المحاولة بعد 5 دقايق (الخانة الجديدة بتبدأ فورًا)
    var last = Number(localStorage.getItem('se_sync_try') || 0);
    if (slot(new Date(last)) === current && Date.now() - last < RETRY) return;
    run();
  }

  badge.onclick = run;
  setInterval(tick, 30 * 1000);
  setTimeout(tick, 5000);
})();
