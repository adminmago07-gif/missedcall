/* MissCall SMS - PWA */
(function () {
  'use strict';

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var S = {
    token: localStorage.getItem('mc_token') || '',
    user: JSON.parse(localStorage.getItem('mc_user') || 'null'),
    view: 'call', status: '', q: '', device: '', date: '',
    offset: 0, items: [], total: 0,
    newCount: { call: null, sms: null },
    devices: [], usersCache: null, sheetSet: true
  };

  /* ---------- API ---------- */
  function api(action, data) {
    var body = Object.assign({ action: action, token: S.token }, data || {});
    return fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); })
      .catch(function () { throw new Error('Internet ya server se connect nahi ho paya'); })
      .then(function (res) {
        if (!res.ok) {
          var msg = res.error || 'Kuch galat hua';
          if (msg.indexOf('LOGIN:') === 0) { logout(msg.slice(6).trim()); throw new Error(msg.slice(6).trim()); }
          throw new Error(msg);
        }
        return res;
      });
  }

  function toast(msg, ms) {
    var t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.add('hidden'); }, ms || 2500);
  }

  /* ---------- Login ---------- */
  var pin = '';
  function drawDots() {
    $$('#pinDots i').forEach(function (d, i) {
      d.classList.toggle('on', i < pin.length);
      d.classList.toggle('opt', i >= 4 && i >= pin.length);
    });
  }
  $('#pinpad').addEventListener('click', function (e) {
    var k = e.target.getAttribute('data-k'); if (!k) return;
    $('#loginErr').textContent = '';
    if (k === 'del') pin = pin.slice(0, -1);
    else if (k === 'ok') return doLogin();
    else if (pin.length < 6) pin += k;
    drawDots();
    if (pin.length === 6) doLogin();
  });
  document.addEventListener('keydown', function (e) {
    if ($('#login').classList.contains('hidden')) return;
    if (/^\d$/.test(e.key) && pin.length < 6) { pin += e.key; drawDots(); if (pin.length === 6) doLogin(); }
    else if (e.key === 'Backspace') { pin = pin.slice(0, -1); drawDots(); }
    else if (e.key === 'Enter') doLogin();
  });

  function doLogin() {
    if (pin.length < 4) { $('#loginErr').textContent = 'PIN kam se kam 4 digit'; return; }
    $('#loginErr').textContent = 'Check ho raha hai…';
    var p = pin; pin = ''; drawDots();
    api('login', { pin: p }).then(function (r) {
      S.token = r.token; S.user = r.user; S.sheetSet = r.settings.sheetSet;
      localStorage.setItem('mc_token', S.token); localStorage.setItem('mc_user', JSON.stringify(S.user));
      $('#loginErr').textContent = '';
      showMain();
    }).catch(function (e) { $('#loginErr').textContent = e.message; });
  }

  function logout(msg) {
    S.token = ''; S.user = null;
    localStorage.removeItem('mc_token'); localStorage.removeItem('mc_user');
    $('#main').classList.add('hidden'); $('#login').classList.remove('hidden');
    $('#loginErr').textContent = msg || '';
    pin = ''; drawDots();
  }
  $('#logoutBtn').addEventListener('click', function () { if (confirm('Logout karein?')) logout(); });

  /* ---------- Main ---------- */
  function isAdmin() { return S.user && S.user.role === 'admin'; }

  function showMain() {
    $('#login').classList.add('hidden'); $('#main').classList.remove('hidden');
    $('#whoami').textContent = S.user.name + (isAdmin() && S.user.name !== 'Admin' ? ' · Admin' : '');
    $$('#nav .admin').forEach(function (b) { b.classList.toggle('hidden', !isAdmin()); });
    showBanner();
    loadDeviceFilter();
    go(S.view === 'call' || S.view === 'sms' ? S.view : 'call');
    refreshBadges();
  }

  function showBanner() {
    var b = $('#banner'), html = '';
    if (isAdmin() && !S.sheetSet) html = 'Pehle <b>Settings</b> mein Google Sheet ka link daalein. <button class="btn small navy" data-go="settings">Settings</button>';
    else if (S.user.defaultPin) html = 'Aapka PIN abhi <b>1234</b> hai. Ise badal lein. <button class="btn small navy" data-go="users">Badlo</button>';
    b.innerHTML = html; b.classList.toggle('hidden', !html);
  }
  $('#banner').addEventListener('click', function (e) { var g = e.target.getAttribute('data-go'); if (g) go(g); });

  $('#nav').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (b) go(b.getAttribute('data-v'));
  });

  function go(v) {
    S.view = v;
    $$('#nav button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === v); });
    $$('.view').forEach(function (el) { el.classList.add('hidden'); });
    if (v === 'call' || v === 'sms') {
      $('#view-list').classList.remove('hidden');
      $('#q').placeholder = v === 'call' ? 'Number ya naam dhoondho…' : 'Number, naam ya message dhoondho…';
      loadList(true);
    } else {
      $('#view-' + v).classList.remove('hidden');
      if (v === 'phones') loadPhones();
      if (v === 'users') loadUsers();
      if (v === 'settings') loadSettings();
    }
    window.scrollTo(0, 0);
  }

  /* ---------- List (Missed calls / SMS) ---------- */
  var qTimer;
  $('#q').addEventListener('input', function () {
    clearTimeout(qTimer); qTimer = setTimeout(function () { S.q = $('#q').value; loadList(true); }, 400);
  });
  $('#statusChips').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    $$('#statusChips button').forEach(function (x) { x.classList.toggle('on', x === b); });
    S.status = b.getAttribute('data-s'); loadList(true);
  });
  $('#deviceFilter').addEventListener('change', function () { S.device = this.value; loadList(true); });
  $('#dateFilter').addEventListener('change', function () { S.date = this.value; loadList(true); });
  $('#refreshBtn').addEventListener('click', function () { loadList(true); refreshBadges(); });
  $('#moreBtn').addEventListener('click', function () { loadList(false); });

  function loadDeviceFilter() {
    api('devicesLite').then(function (r) {
      S.devices = r.devices;
      $('#deviceFilter').innerHTML = '<option value="">Sab phone</option>' +
        r.devices.map(function (d) { return '<option value="' + esc(d.id) + '">' + esc(d.name) + '</option>'; }).join('');
      $('#deviceFilter').value = S.device;
    }).catch(function () {});
  }

  var listSeq = 0;
  function loadList(reset, silent) {
    if (reset) S.offset = 0;
    var seq = ++listSeq, type = S.view;
    if (!silent) {
      $('#listMeta').innerHTML = '<span class="spin">⟳</span> Load ho raha hai…';
      if (reset) $('#items').innerHTML = '';
    }
    return api('list', { type: type, q: S.q, status: S.status, device: S.device, from: S.date, to: S.date, offset: S.offset, limit: 50 })
      .then(function (r) {
        if (seq !== listSeq || type !== S.view) return;
        S.items = reset ? r.items : S.items.concat(r.items);
        S.total = r.total; S.offset = S.items.length;
        setBadge(type, r.newCount);
        renderList();
      })
      .catch(function (e) { if (seq === listSeq) $('#listMeta').textContent = e.message; });
  }

  function renderList() {
    var type = S.view;
    $('#listMeta').textContent = S.total + ' entry' + (S.items.length < S.total ? ' (' + S.items.length + ' dikh rahi hain)' : '');
    $('#moreBtn').classList.toggle('hidden', S.items.length >= S.total);
    if (!S.items.length) {
      $('#items').innerHTML = '<div class="empty">' + (type === 'call' ? 'Koi missed call nahi mili' : 'Koi SMS nahi mila') + '</div>';
      return;
    }
    $('#items').innerHTML = S.items.map(function (r, i) { return card(type, r, i); }).join('');
  }

  function card(type, r, i) {
    var num = type === 'call' ? r['Number'] : r['From'];
    var st = r['Status'] || 'Naya';
    var dial = /^\+?\d{6,15}$/.test(num);
    var acts = '';
    if (dial) {
      acts += '<a class="call" href="tel:' + esc(num) + '">📞 Call</a>';
      acts += '<a class="wa" target="_blank" rel="noopener" href="https://wa.me/' + waNum(num) + '">WhatsApp</a>';
      if (type === 'sms') acts += '<a href="sms:' + esc(num) + '">💬 Reply</a>';
    }
    acts += st === 'Naya'
      ? '<button data-act="done" data-i="' + i + '">✓ Ho gaya</button>'
      : '<button data-act="undo" data-i="' + i + '">↺ Naya karo</button>';
    acts += '<button data-act="note" data-i="' + i + '">✎ Note</button>';
    if (type === 'sms') acts += '<button data-act="copy" data-i="' + i + '">⧉ Copy</button>';

    return '<div class="card ' + (st !== 'Naya' ? 'done' : '') + '">' +
      '<div class="head"><div><div class="num">' + esc(num || '(Number nahi)') + '</div>' +
      (r['Name'] ? '<div class="name">' + esc(r['Name']) + '</div>' : '') + '</div>' +
      '<span class="st ' + esc(st.split(' ')[0]) + '">' + esc(st) + '</span></div>' +
      (type === 'sms' ? '<div class="msg">' + esc(r['Message']) + '</div>' : '') +
      '<div class="sub">🕒 ' + esc(niceTime(r['Received At'])) + ' · 📱 ' + esc(r['Device']) + (r['SIM'] ? ' · SIM ' + esc(r['SIM']) : '') + '</div>' +
      (r['Note'] ? '<div class="note">' + esc(r['Note']) + (r['Updated By'] ? ' <span class="sub">— ' + esc(r['Updated By']) + '</span>' : '') + '</div>' : '') +
      '<div class="acts">' + acts + '</div></div>';
  }

  function waNum(n) {
    var d = String(n).replace(/\D/g, '');
    if (d.length === 10) d = '91' + d;
    else if (d.length === 11 && d[0] === '0') d = '91' + d.slice(1);
    return d;
  }

  function niceTime(t) {
    if (!t) return '';
    var d = new Date(String(t).replace(' ', 'T') + '+05:30');
    if (isNaN(d)) return t;
    var diff = (Date.now() - d.getTime()) / 1000;
    var hm = t.slice(11, 16);
    if (diff < 60) return 'abhi ' + hm;
    if (diff < 3600) return Math.floor(diff / 60) + ' min pehle · ' + hm;
    var today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    if (t.slice(0, 10) === today) return 'Aaj ' + hm;
    var y = new Date(Date.now() + 5.5 * 3600e3 - 86400e3).toISOString().slice(0, 10);
    if (t.slice(0, 10) === y) return 'Kal ' + hm;
    return t.slice(8, 10) + '-' + t.slice(5, 7) + '-' + t.slice(0, 4) + ' ' + hm;
  }

  $('#items').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-act]'); if (!b) return;
    var r = S.items[Number(b.getAttribute('data-i'))]; if (!r) return;
    var act = b.getAttribute('data-act');
    if (act === 'copy') {
      copy(r['Message']); return;
    }
    if (act === 'note') {
      openModal('Note', '<textarea id="noteText" maxlength="1000" placeholder="Jaise: call kiya, kal dobara karna hai">' + esc(r['Note']) + '</textarea>' +
        '<label>Status<select id="noteStatus"><option>Naya</option><option>Ho gaya</option><option>Ignore</option></select></label>' +
        '<button class="btn" id="noteSave" style="width:100%">Save karo</button>');
      $('#noteStatus').value = r['Status'] || 'Naya';
      $('#noteSave').onclick = function () {
        update(r, { note: $('#noteText').value, status: $('#noteStatus').value }); closeModal();
      };
      return;
    }
    update(r, { status: act === 'done' ? 'Ho gaya' : 'Naya' });
  });

  function update(r, data) {
    var type = S.view;
    var old = { s: r['Status'], n: r['Note'] };
    if (data.status !== undefined) r['Status'] = data.status;
    if (data.note !== undefined) r['Note'] = data.note;
    r['Updated By'] = S.user.name;
    renderList();
    api('update', Object.assign({ type: type, id: r['ID'] }, data)).then(function () {
      toast('Save ho gaya'); refreshBadges();
    }).catch(function (e) {
      r['Status'] = old.s; r['Note'] = old.n; renderList(); toast(e.message, 4000);
    });
  }

  function setBadge(type, n) {
    var prev = S.newCount[type];
    S.newCount[type] = n;
    var el = $('#badge-' + type);
    el.textContent = n > 99 ? '99+' : n; el.classList.toggle('hidden', !n);
    if (prev !== null && n > prev) {
      toast((n - prev) + (type === 'call' ? ' nayi missed call' : ' naya SMS'), 3500);
      if (navigator.vibrate) navigator.vibrate(200);
    }
  }

  function refreshBadges() {
    ['call', 'sms'].forEach(function (t) {
      if (t === S.view) return; // current view list se update hota hai
      api('list', { type: t, limit: 1 }).then(function (r) { setBadge(t, r.newCount); }).catch(function () {});
    });
  }

  // Har 30 second mein naya data
  setInterval(function () {
    if (!S.token || document.visibilityState !== 'visible' || $('#main').classList.contains('hidden')) return;
    if ((S.view === 'call' || S.view === 'sms') && S.items.length <= 50 && $('#modal').classList.contains('hidden')) loadList(true, true);
    refreshBadges();
  }, 30000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.token && (S.view === 'call' || S.view === 'sms')) { loadList(true, true); refreshBadges(); }
  });

  /* ---------- Phones (admin) ---------- */
  $('#addPhone').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('#phoneName').value.trim(); if (!name) return toast('Phone ka naam daalein');
    api('saveDevice', { device: { name: name } }).then(function (r) {
      $('#phoneName').value = ''; toast('Phone jud gaya'); loadPhones(); loadDeviceFilter(); showGuide(r.device);
    }).catch(function (e) { toast(e.message, 4000); });
  });

  var phoneList = [];
  function loadPhones() {
    $('#phones').innerHTML = '<div class="empty"><span class="spin">⟳</span></div>';
    api('listDevices').then(function (r) {
      phoneList = r.devices;
      if (!r.devices.length) { $('#phones').innerHTML = '<div class="empty">Abhi koi phone nahi juda. Upar naam likh kar "Jodo" dabayein.</div>'; return; }
      $('#phones').innerHTML = r.devices.map(function (d, i) {
        return '<div class="card"><div class="head"><div><div class="num">📱 ' + esc(d.name) + '</div>' +
          '<div class="name">ID ' + esc(d.id) + '</div></div>' +
          '<span class="st ' + (d.active ? 'Ho' : 'Ignore') + '">' + (d.active ? 'Chalu' : 'Band') + '</span></div>' +
          '<div class="kv"><b>Aakhri data</b><span>' + esc(d.lastSeen ? niceTime(d.lastSeen) : 'Abhi tak nahi aaya') + '</span>' +
          '<b>Kul entries</b><span>' + (d.count || 0) + '</span></div>' +
          '<div class="acts">' +
          '<button data-p="guide" data-i="' + i + '">📋 Setup</button>' +
          '<button data-p="test" data-i="' + i + '">🧪 Test bhejo</button>' +
          '<button data-p="edit" data-i="' + i + '">✎ Edit</button>' +
          '</div></div>';
      }).join('');
    }).catch(function (e) { $('#phones').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }

  $('#phones').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-p]'); if (!b) return;
    var d = phoneList[Number(b.getAttribute('data-i'))]; var p = b.getAttribute('data-p');
    if (p === 'guide') showGuide(d);
    if (p === 'test') testHook(d, 'call');
    if (p === 'edit') editPhone(d);
  });

  function testHook(d, t) {
    var url = API_URL + '?key=' + encodeURIComponent(d.key) + '&t=' + t +
      (t === 'call' ? '&num=9999999999&name=TEST' : '&num=TEST-SMS&name=TEST&msg=' + encodeURIComponent('Ye test SMS hai'));
    toast('Test bhej rahe hain…');
    fetch(url).then(function (r) { return r.json(); }).then(function (r) {
      if (r.ok) { toast('Test entry Sheet mein chali gayi ✓', 3500); loadPhones(); refreshBadges(); }
      else toast(r.error, 4000);
    }).catch(function () { toast('Server se connect nahi hua', 4000); });
  }

  function editPhone(d) {
    openModal('Phone: ' + d.name,
      '<label>Naam<input id="pName" maxlength="40" value="' + esc(d.name) + '"></label>' +
      '<label class="check"><input type="checkbox" id="pActive"' + (d.active ? ' checked' : '') + '> Chalu (band karne par is phone ka data aana ruk jaayega)</label>' +
      '<label class="check"><input type="checkbox" id="pNewKey"> Nayi key banao (purani key kaam karna band kar degi, MacroDroid mein nayi key daalni hogi)</label>' +
      '<button class="btn" id="pSave" style="width:100%">Save karo</button>');
    $('#pSave').onclick = function () {
      api('saveDevice', { device: { id: d.id, name: $('#pName').value, active: $('#pActive').checked, newKey: $('#pNewKey').checked } })
        .then(function (r) { closeModal(); toast('Save ho gaya'); loadPhones(); loadDeviceFilter(); })
        .catch(function (e) { toast(e.message, 4000); });
    };
  }

  function copyRow(label, val) {
    return '<div class="sub">' + esc(label) + '</div><div class="copyrow"><span class="code">' + esc(val) +
      '</span><button class="btn small grey" data-copy="' + esc(val) + '">Copy</button></div>';
  }

  function showGuide(d) {
    var html =
      '<p class="hint">Ye setup us phone par karna hai jisme SIM lagi hai (<b>' + esc(d.name) + '</b>). Missed call aur SMS padhne ki permission <b>MacroDroid</b> app maangegi. Browser ya website ye permission nahi le sakti.</p>' +
      '<h3>1. MacroDroid install karo</h3>' +
      '<ol class="steps"><li>Play Store se <b>MacroDroid</b> (free) install karo aur kholo.</li>' +
      '<li>Wo jo bhi permission maange (<b>Phone, Call logs, SMS, Contacts, Notifications</b>) sab par <b>Allow</b> dabao.</li></ol>' +
      '<h3>2. Ye values copy karke rakho</h3>' +
      copyRow('URL', API_URL) + copyRow('key', d.key) +
      '<h3>3. Macro 1: Missed call → Sheet</h3>' +
      '<ol class="steps">' +
      '<li><b>+ Add Macro</b> → naam "Missed Call Sheet".</li>' +
      '<li><b>Trigger</b> → Call/SMS → <b>Call Missed</b> → Any Number → OK.</li>' +
      '<li><b>Action</b> → Web Interactions → <b>HTTP Request</b>.</li>' +
      '<li>Method: <b>GET</b>. URL: upar wala URL paste karo.</li>' +
      '<li><b>Query parameters</b> mein ye 4 jodo (URL encode ON rakho):' +
      '<div class="kv"><b>key</b><code>' + esc(d.key) + '</code><b>t</b><code>call</code><b>num</b><code>[call_number]</code><b>name</b><code>[call_name]</code></div>' +
      '<span class="hint">[call_number] aur [call_name] ko type mat karo. Value box ke paas wale <b>…/Magic Text</b> button se "Call number" aur "Call name" chuno.</span></li>' +
      '<li>Save (✓) dabao.</li></ol>' +
      '<h3>4. Macro 2: SMS → Sheet</h3>' +
      '<ol class="steps">' +
      '<li><b>+ Add Macro</b> → naam "SMS Sheet".</li>' +
      '<li><b>Trigger</b> → Call/SMS → <b>SMS Received</b> → Any Number, Any Content.</li>' +
      '<li><b>Action</b> → HTTP Request → GET → wahi URL.</li>' +
      '<li>Query parameters:' +
      '<div class="kv"><b>key</b><code>' + esc(d.key) + '</code><b>t</b><code>sms</code><b>num</b><code>[sms_number]</code><b>name</b><code>[sms_name]</code><b>msg</b><code>[sms_message]</code></div>' +
      '<span class="hint">Ye bhi Magic Text button se chuno: "SMS number", "SMS contact name", "SMS message".</span></li>' +
      '<li>Save dabao.</li></ol>' +
      '<p class="hint">Agar <b>SMS Received</b> trigger permission ki wajah se na chale, to trigger <b>Notification Received</b> (apni Messages app) rakho, aur num = [not_title], msg = [notification] (Magic Text se chuno).</p>' +
      '<h3>5. Phone ko band hone se bachao (zaroori)</h3>' +
      '<ol class="steps">' +
      '<li>Phone Settings → Apps → MacroDroid → <b>Battery → Unrestricted / No restriction</b>.</li>' +
      '<li>Xiaomi / Redmi / Oppo / Vivo / Realme mein <b>Autostart ON</b> karo aur Recent apps mein MacroDroid ko 🔒 lock karo.</li>' +
      '<li>Agar permission "Restricted setting" bol kar grey ho: App info → ⋮ → <b>Allow restricted settings</b>.</li></ol>' +
      '<h3>6. Check karo</h3>' +
      '<ol class="steps"><li>Doosre phone se is number par call karke kaat do, aur ek SMS bhejo.</li>' +
      '<li>10–20 second mein ye entry "Missed" aur "SMS" tab mein dikhni chahiye.</li></ol>' +
      '<div class="acts" style="display:flex;gap:6px"><button class="btn small navy" id="gTestCall">🧪 Test call entry</button><button class="btn small navy" id="gTestSms">🧪 Test SMS entry</button></div>';
    openModal('Setup: ' + d.name, html);
    $('#gTestCall').onclick = function () { testHook(d, 'call'); };
    $('#gTestSms').onclick = function () { testHook(d, 'sms'); };
  }

  /* ---------- Users (admin) ---------- */
  function loadUsers() {
    $('#users').innerHTML = '<div class="empty"><span class="spin">⟳</span></div>';
    api('listUsers').then(function (r) {
      S.usersCache = r;
      $('#users').innerHTML = r.users.map(function (u, i) {
        var devNames = u.seeAll ? 'Saare phone' : (u.devices.map(function (id) {
          var d = r.devices.filter(function (x) { return x.id === id; })[0]; return d ? d.name : id;
        }).join(', ') || 'Koi phone nahi');
        return '<div class="card"><div class="head"><div><div class="num">' + esc(u.name) + '</div>' +
          '<div class="name">' + (u.role === 'admin' ? 'Admin' : 'User') + ' · ' + esc(devNames) + (u.defaultPin ? ' · ⚠️ PIN 1234' : '') + '</div></div>' +
          '<span class="st ' + (u.active ? 'Ho' : 'Ignore') + '">' + (u.active ? 'Chalu' : 'Band') + '</span></div>' +
          '<div class="acts"><button data-u="' + i + '">✎ Edit / PIN badlo</button></div></div>';
      }).join('');
    }).catch(function (e) { $('#users').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }
  $('#users').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-u]'); if (b) editUser(S.usersCache.users[Number(b.getAttribute('data-u'))]);
  });
  $('#newUserBtn').addEventListener('click', function () {
    if (!S.usersCache) return;
    editUser({ name: '', role: 'user', active: true, seeAll: false, devices: [] });
  });

  function editUser(u) {
    var devs = (S.usersCache && S.usersCache.devices) || [];
    openModal(u.id ? 'Edit: ' + u.name : 'Naya user',
      '<label>Naam<input id="uName" maxlength="60" value="' + esc(u.name) + '"></label>' +
      '<label>' + (u.id ? 'Naya PIN (khaali chhodo to purana rahega)' : 'PIN (4–6 digit, har user ka alag)') +
      '<input id="uPin" inputmode="numeric" maxlength="6" pattern="\\d*" autocomplete="off"></label>' +
      '<label>Role<select id="uRole"><option value="user">User</option><option value="admin">Admin</option></select></label>' +
      '<label class="check"><input type="checkbox" id="uActive"' + (u.active ? ' checked' : '') + '> Chalu (band karne par turant logout)</label>' +
      '<div id="uPerm"><label class="check"><input type="checkbox" id="uSeeAll"' + (u.seeAll ? ' checked' : '') + '> Saare phones ka data dekh sake</label>' +
      '<div id="uDevs"><div class="sub">Sirf in phones ka data dikhega:</div>' +
      (devs.length ? devs.map(function (d) {
        return '<label class="check"><input type="checkbox" class="uDev" value="' + esc(d.id) + '"' + (u.devices.indexOf(d.id) >= 0 ? ' checked' : '') + '> ' + esc(d.name) + '</label>';
      }).join('') : '<p class="hint">Pehle Phones tab mein phone jodo.</p>') + '</div></div>' +
      '<button class="btn" id="uSave" style="width:100%">Save karo</button>');
    $('#uRole').value = u.role;
    function sync() {
      var adm = $('#uRole').value === 'admin';
      $('#uPerm').classList.toggle('hidden', adm);
      $('#uDevs').classList.toggle('hidden', $('#uSeeAll').checked);
    }
    $('#uRole').onchange = sync; $('#uSeeAll').onchange = sync; sync();
    $('#uSave').onclick = function () {
      var data = {
        id: u.id, name: $('#uName').value, pin: $('#uPin').value.trim(), role: $('#uRole').value,
        active: $('#uActive').checked, seeAll: $('#uSeeAll').checked,
        devices: $$('.uDev').filter(function (c) { return c.checked; }).map(function (c) { return c.value; })
      };
      if (data.pin && !/^\d{4,6}$/.test(data.pin)) return toast('PIN 4 se 6 digit ka hona chahiye');
      api('saveUser', { user: data }).then(function (r) {
        closeModal(); toast('Save ho gaya'); loadUsers();
        if (r.user.id === S.user.id) {
          S.user = r.user; localStorage.setItem('mc_user', JSON.stringify(S.user));
          if (data.pin) logout('PIN badal gaya. Naye PIN se login karein.'); else showBanner();
        }
      }).catch(function (e) { toast(e.message, 4000); });
    };
  }

  /* ---------- Settings (admin) ---------- */
  function loadSettings() {
    api('getSettings').then(function (r) { $('#sheetUrl').value = r.settings.sheetUrl; }).catch(function (e) { toast(e.message); });
  }
  $('#saveSettings').addEventListener('click', function () {
    var b = this; b.disabled = true; b.textContent = 'Check ho raha hai…';
    api('saveSettings', { settings: { sheetUrl: $('#sheetUrl').value } }).then(function (r) {
      S.sheetSet = true; showBanner(); toast('Sheet "' + r.name + '" jud gayi ✓', 3500);
    }).catch(function (e) { toast(e.message, 5000); })
      .then(function () { b.disabled = false; b.textContent = 'Save karo'; });
  });

  /* ---------- Modal / copy ---------- */
  function openModal(title, html) {
    $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html; $('#modal').classList.remove('hidden');
  }
  function closeModal() { $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; }
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', function (e) {
    if (e.target === this) closeModal();
    var c = e.target.getAttribute && e.target.getAttribute('data-copy'); if (c !== null && c !== undefined) copy(c);
  });
  function copy(text) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast('Copy ho gaya'); })
      .catch(function () {
        var t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
        try { document.execCommand('copy'); toast('Copy ho gaya'); } catch (e) { toast('Copy nahi hua'); }
        t.remove();
      });
  }

  /* ---------- Install (PWA) ---------- */
  var deferred = null;
  var ua = navigator.userAgent || '';
  var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  var isIOS = /iphone|ipad|ipod/i.test(ua);
  var inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)/i.test(ua);
  function showInstall(show) { $$('.installBtn').forEach(function (b) { b.classList.toggle('hidden', !show); }); }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; showInstall(true); });
  window.addEventListener('appinstalled', function () { showInstall(false); toast('App install ho gayi ✓'); });
  if (!standalone && (isIOS || inApp)) showInstall(true);
  $$('.installBtn').forEach(function (b) {
    b.addEventListener('click', function () {
      if (deferred) { deferred.prompt(); deferred.userChoice.then(function () { deferred = null; }); return; }
      if (inApp) return openModal('Install', '<p>Ye link kisi app (jaise WhatsApp) ke andar khula hai. Upar ⋮ dabakar <b>"Chrome mein kholo"</b> (iPhone par <b>Safari</b>) chuno, phir install karo.</p>');
      if (isIOS) return openModal('iPhone par install', '<ol class="steps"><li>Safari mein neeche <b>Share</b> (⬆️) dabao.</li><li><b>Add to Home Screen</b> chuno.</li><li><b>Add</b> dabao.</li></ol>');
      openModal('Install', '<p>Chrome mein upar ⋮ menu dabao aur <b>"Install app" / "Add to Home screen"</b> chuno.</p>');
    });
  });

  /* ---------- Start ---------- */
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  drawDots();
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(API_URL) || API_URL.indexOf('APNA_') >= 0) {
    $('#login').classList.remove('hidden');
    $('#loginErr').textContent = 'config.js mein API_URL (Apps Script ka /exec link) daalein';
  } else if (S.token && S.user) {
    showMain();
    api('me').then(function (r) {
      S.user = r.user; S.sheetSet = r.settings.sheetSet; localStorage.setItem('mc_user', JSON.stringify(S.user));
      $('#whoami').textContent = S.user.name + (isAdmin() && S.user.name !== 'Admin' ? ' · Admin' : '');
      $$('#nav .admin').forEach(function (b) { b.classList.toggle('hidden', !isAdmin()); });
      showBanner();
    }).catch(function () {});
  } else {
    $('#login').classList.remove('hidden');
  }
})();
