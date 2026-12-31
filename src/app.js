/*
 * 냉장고지기 app — 화면 그리기와 사용자 동작 처리.
 * 데이터는 이 기기 브라우저의 localStorage 에만 저장됩니다.
 */
(function () {
  'use strict';

  var C = window.FridgeCore;
  var D = window.FridgeData;
  var STORAGE_KEY = 'fridge-keeper/v1';
  var VIEWS = ['fridge', 'plan', 'recipes', 'shopping', 'stats'];

  /* ---------- 저장소 ---------- */

  function storageGet() {
    try { return window.localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
  }
  var COPY_KEY = 'fridge-keeper/copy', BROKEN_KEY = 'fridge-keeper/broken';
  var saveFailed = false; // 저장 공간이 꽉 차 저장하지 못했으면 화면 위에 알려요
  function storageSet(value) {
    var put = function () { try { window.localStorage.setItem(STORAGE_KEY, value); return true; } catch (e) { return false; } };
    var ok = put();
    // 자리가 없으면 사본을 비우고 한 번 더: 지금 내용이 사본보다 중요해요
    if (!ok) { try { window.localStorage.removeItem(COPY_KEY); window.localStorage.removeItem(BROKEN_KEY); } catch (e) { /* 무시 */ } ok = put(); }
    saveFailed = !ok;
    return ok;
  }
  /** 하루에 한 번, 그날 처음 바꾸기 전 모습을 사본으로 남겨요. */
  var copyDay = '';
  function keepCopy() {
    if (copyDay === today) return;
    copyDay = today;
    try {
      var old = JSON.parse(window.localStorage.getItem(COPY_KEY) || 'null');
      if (old && old.day === today) return;
    } catch (e) { /* 깨진 사본은 새로 써요 */ }
    var raw = storageGet(), r = C.readSaved(raw, null);
    if (r.from !== 'saved' || r.state.sample) return;
    try { window.localStorage.setItem(COPY_KEY, JSON.stringify({ day: today, raw: raw })); } catch (e) { /* 자리가 없으면 사본은 건너뛰어요 */ }
  }

  var today = C.toISODate();
  /** 먼 날짜(300일 넘게 남음)에는 해도 붙여요: '2028년 3월 5일 (일)' */
  function formatDate(s) { return C.formatDate(s, today); }

  /** 앱이 없을 때 열리는 공개 웹 주소와 안드로이드 앱 이름. */
  var WEB_URL = 'https://mkkim190-cpu.github.io/fridge-keeper-web/';
  var APP_PKG = 'app.fridgekeeper.android';

  var loadNote = null;
  function loadState() {
    var raw = storageGet(), copy = null;
    try { copy = window.localStorage.getItem(COPY_KEY); } catch (e) { /* 무시 */ }
    var r = C.readSaved(raw, copy);
    if (r.from === 'copy' || r.from === 'lost') {
      loadNote = r;
      try {
        window.localStorage.setItem(BROKEN_KEY, raw); // 깨진 원본도 지우지 않고 남겨 둬요
        window.localStorage.removeItem('fridge-keeper/sync-base'); // 옛 모습으로 서버를 덮어쓰지 않고 합치게
      } catch (e) { /* 무시 */ }
    }
    if (r.state) return r.state;
    return C.normalizeState(D.sampleState(today, C));
  }

  var state = loadState();
  // 별명을 따로 정하지 않았으면 자동으로 하나 지어 둡니다.
  if (!state.settings.nickname) {
    state.settings.nickname = C.autoNickname();
    storageSet(JSON.stringify(state));
  }

  /* ---------- 냉장고 여러 대 ---------- */

  var FRIDGE_KEY = 'fridge-keeper/fridge';

  function currentFridge() {
    var id = null;
    try { id = window.localStorage.getItem(FRIDGE_KEY); } catch (e) { /* 무시 */ }
    if (id === 'all' && state.fridges.length > 1) return 'all';
    for (var i = 0; i < state.fridges.length; i++) if (state.fridges[i].id === id) return id;
    return state.fridges.length > 1 ? 'all' : state.fridges[0].id;
  }
  function setFridge(id) {
    try { window.localStorage.setItem(FRIDGE_KEY, id); } catch (e) { /* 무시 */ }
  }
  function fridgeById(id) {
    for (var i = 0; i < state.fridges.length; i++) if (state.fridges[i].id === id) return state.fridges[i];
    return null;
  }
  /** 지금 고른 냉장고의 재료(전체를 고르면 모든 냉장고). */
  function fridgeItems() {
    var f = currentFridge();
    return f === 'all' ? state.items : state.items.filter(function (it) { return it.fridgeId === f; });
  }
  /** 새로 넣는 재료가 들어갈 냉장고. */
  function targetFridge() {
    var f = currentFridge();
    return f === 'all' ? state.fridges[0].id : f;
  }

  function renderFridgeSwitch() {
    var cur = currentFridge();
    var many = state.fridges.length > 1;
    // 냉장고가 하나면 고를 게 없으니 숨겨요(추가는 설정 → 내 냉장고).
    if (!many) return '';
    var html = '<div class="fridge-switch" role="group" aria-label="냉장고 고르기">';
    if (many) html += '<button class="chip" data-action="pick-fridge" data-value="all" aria-pressed="' + (cur === 'all') + '">전체</button>';
    html += state.fridges.map(function (f) {
      return '<button class="chip" data-action="pick-fridge" data-value="' + esc(f.id) + '" aria-pressed="' + (cur === f.id) + '">🧊 ' + esc(f.name) + '</button>';
    }).join('');
    return html + '</div>';
  }

  var ui = {
    view: viewFromHash(),
    location: 'all',
    category: 'all',
    status: 'all',
    query: '',
    sort: (function () { try { var v = localStorage.getItem('fridge-keeper/sort'); return /^(expiry|expiry-late|recent|oldest|name|category)$/.test(v || '') ? v : 'expiry'; } catch (e) { return 'expiry'; } })(),
    recipeFilter: 'all',
    recipeTaste: null,
    recipeQuery: '',
    recipeFocus: null,
    chef: { wish: '', busy: false, error: '', results: [], ctl: null },
    month: today.slice(0, 7),
    sheet: null
  };

  /* ---------- Claude (claude.ai 화면에서 열었을 때만 쓸 수 있음) ---------- */

  // 캡처 읽기와 AI 셰프는 보는 사람의 Claude 사용량으로 동작합니다. 따로 결제되지 않고, 처음 한 번 허용을 묻습니다.
  var ai = { sample: null, images: false, maxImages: 1, imageTypes: [] };

  function initClaude() {
    try {
      if (!window.claude || typeof window.claude.use !== 'function') return;
      window.claude.use('sample').then(function (s) {
        if (!s) return;
        ai.sample = s;
        render();
        if (ui.sheet) renderSheet();
        if (typeof s.limits === 'function') {
          s.limits().then(function (l) {
            if (l && l.images) {
              ai.images = true;
              ai.maxImages = l.images.maxCount || 1;
              ai.imageTypes = l.images.mediaTypes || [];
            }
            if (ui.sheet) renderSheet();
          }, function () {});
        }
      }, function () {});
    } catch (e) { /* Claude 밖에서는 조용히 넘어갑니다 */ }
  }

  function aiErrorText(e) {
    var code = e && e.code;
    if (code === 'not_granted') return 'Claude 사용을 허용하지 않아서 읽지 못했어요. 글을 복사해 붙여 넣어 주세요.';
    if (code === 'rate_limited') return 'Claude 사용량이 잠시 꽉 찼어요. 조금 뒤에 다시 해 보세요.';
    if (code === 'session_expired') return 'claude.ai 로그인이 풀렸어요. 다시 로그인한 뒤 해 보세요.';
    if (code === 'image_rejected') return '이 이미지는 읽을 수 없어요. JPG나 PNG 캡처로 다시 올려 주세요.';
    if (code === 'invalid_json' || code === 'empty_completion') return '결과를 알아보지 못했어요. 한 번 더 해 보세요.';
    if (code === 'refused') return '이 내용은 처리하지 못했어요. 다른 캡처로 해 보세요.';
    return '잠시 연결이 안 됐어요. 다시 해 보세요.';
  }

  function viewFromHash() {
    var h = String(window.location.hash || '').replace('#', '');
    return VIEWS.indexOf(h) >= 0 ? h : 'fridge';
  }

  var reminderTimer = null;

  function persist() {
    keepCopy();
    state.savedAt = Date.now();
    storageSet(JSON.stringify(state));
    schedulePush();
    // 앱에서는 데이터가 바뀔 때마다 알림 내용을 새로 맞춥니다.
    if (nativeApp) {
      window.clearTimeout(reminderTimer);
      reminderTimer = window.setTimeout(scheduleReminders, 1500);
    }
  }

  /* ---------- 안드로이드 앱(Capacitor) ---------- */

  var nativeApp = (function () {
    try {
      var cap = window.Capacitor;
      return cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() ? cap : null;
    } catch (e) { return null; }
  })();

  function plugin(name) { return nativeApp && nativeApp.Plugins ? nativeApp.Plugins[name] || null : null; }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /** 앞으로 7일 동안 매일 정한 시각에 보낼 알림을 다시 예약합니다. 서버 없이 휴대폰 안에서 동작합니다. */
  function scheduleReminders() {
    var LN = plugin('LocalNotifications');
    if (!LN) return Promise.resolve();
    var cfg = state.settings.notify || {};
    return LN.getPending().then(function (res) {
      var ids = ((res && res.notifications) || []).filter(function (n) { return n.id < TIMER_NOTE_ID || n.id >= TIMER_NOTE_ID + TIMER_MAX; }).map(function (n) { return { id: n.id }; });
      return ids.length ? LN.cancel({ notifications: ids }) : null;
    }).catch(function () { /* 예약된 알림이 없으면 넘어갑니다 */ }).then(function () {
      if (!cfg.enabled) return null;
      var byId = {};
      allRecipes().forEach(function (r) { byId[r.id] = r; });
      var plan = activePlan();
      var now = new Date();
      var list = C.reminderPlan(state.items, plan ? plan.days : [], byId, today, 7, lowStockList().map(function (r) { return r.name; })).map(function (r, i) {
        var p = r.date.split('-').map(Number);
        var at = new Date(p[0], p[1] - 1, p[2], cfg.hour, 0, 0);
        return { id: 1000 + i, title: r.title, body: r.body, schedule: { at: at, allowWhileIdle: true }, smallIcon: 'ic_stat_fridge' };
      }).filter(function (n) { return n.schedule.at > now; });
      return list.length ? LN.schedule({ notifications: list }) : null;
    }).catch(function () { /* 알림 권한이 없으면 조용히 넘어갑니다 */ });
  }

  function setReminders(enabled) {
    var LN = plugin('LocalNotifications');
    if (!LN) return;
    var apply = function (granted) {
      commit(function () { state.settings.notify.enabled = !!granted && enabled; });
      if (ui.sheet) renderSheet();
      if (enabled && !granted) showToast('알림 권한이 꺼져 있어요. 휴대폰 설정 → 앱 → 냉장고지기에서 알림을 허용해 주세요.');
      else if (enabled) showToast('매일 ' + state.settings.notify.hour + '시에 유통기한 알림을 보내요.');
    };
    if (!enabled) { apply(false); return; }
    LN.requestPermissions().then(function (r) { apply(r && r.display === 'granted'); }, function () { apply(false); });
  }

  function initNative() {
    if (!nativeApp) return;
    document.documentElement.classList.add('is-native');
    var App = plugin('App');
    if (App && App.addListener) {
      // 휴대폰 뒤로가기: 열린 창 닫기 → 냉장고 탭으로 → 앱 종료
      App.addListener('backButton', function () {
        if (ui.sheet) { closeSheet(false); return; }
        if (ui.view !== 'fridge') { setView('fridge'); return; }
        App.exitApp();
      });
      App.addListener('appStateChange', function (st) {
        if (st && st.isActive) { checkDay(); scheduleReminders(); window.setTimeout(backFromShop, 400); }
      });
    }
    var LN = plugin('LocalNotifications');
    if (LN && LN.addListener) {
      LN.addListener('localNotificationActionPerformed', function () { setView('fridge'); });
    }
    var Share = plugin('ShareIn');
    if (Share && Share.addListener) Share.addListener('shared', takeShared);
    takeShared();
    scheduleReminders();
  }

  /** 쇼핑 앱에서 "공유 → 냉장고지기"로 보낸 글·캡처를 받아 구매내역 가져오기로 엽니다. */
  function takeShared() {
    var Share = plugin('ShareIn');
    if (!Share || !Share.take) return;
    Share.take().then(function (data) {
      if (!data) return;
      if (data.authCode || data.authError) { finishNativeSignIn(data.authCode, data.authError); return; }
      var text = typeof data.text === 'string' ? data.text.slice(0, 20000) : '';
      var files = (Array.isArray(data.images) ? data.images : []).map(function (img, i) {
        return base64File(img && img.data, (img && img.mime) || 'image/jpeg', 'shared-' + (i + 1) + '.jpg');
      }).filter(Boolean);
      if (!text && !files.length && data.open !== 'import') return;
      openSharedImport(text, files);
    }).catch(function () { /* 받은 내용이 없으면 넘어갑니다 */ });
  }

  function base64File(b64, mime, name) {
    if (typeof b64 !== 'string' || !b64) return null;
    try {
      var bin = window.atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      var blob = new Blob([bytes], { type: mime });
      try { return new File([blob], name, { type: mime }); } catch (e) { blob.name = name; return blob; }
    } catch (e) { return null; }
  }

  /**
   * 글이나 파일을 다른 앱으로 보냅니다. 앱에서는 안드로이드 공유 창, 웹에서는 브라우저 공유,
   * 둘 다 안 되면 복사합니다. 결과: 'sent' | 'copied' | 'failed'
   */
  function shareOut(opts) {
    var Share = plugin('ShareIn');
    if (Share && Share.send) {
      return Share.send({ text: opts.text, title: opts.title || '냉장고지기', filename: opts.filename || null })
        .then(function () { return 'sent'; }, function () { return copyText(opts.text); });
    }
    if (navigator.share && !opts.filename) {
      return navigator.share({ title: opts.title, text: opts.text }).then(function () { return 'sent'; }, function (e) {
        return e && e.name === 'AbortError' ? 'cancelled' : copyText(opts.text);
      });
    }
    return copyText(opts.text);
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return 'copied'; }, function () { return 'failed'; });
      }
    } catch (e) { /* 아래로 */ }
    return Promise.resolve('failed');
  }

  function openSharedImport(text, files) {
    if (ui.sheet && ui.sheet.ctl && ui.sheet.ctl.abort) { try { ui.sheet.ctl.abort(); } catch (e) { /* 무시 */ } }
    ui.sheet = null;
    if (ui.view !== 'fridge') setView('fridge');
    openImport();
    var s = ui.sheet;
    if (!text && !files.length) return;
    s.text = text;
    s.shared = true;
    if (files.length) readImportImages(files);
    else readImportText();
  }

  /** 주소가 #import 또는 #import=<주문목록 글>이면 가져오기 화면을 엽니다(주문목록 책갈피, 앱이 없을 때의 웹). */
  function takeHashImport() {
    var r = C.parseImportHash(window.location.hash);
    if (!r) return false;
    try { window.history.replaceState(null, '', '#fridge'); } catch (e) { /* 무시 */ }
    openSharedImport(r.text.trim(), []);
    return true;
  }

  /** 웹 앱(홈 화면 설치)을 휴대폰 '공유' 메뉴로 열었을 때: 서비스 워커가 담아 둔 글·캡처를 꺼내 바로 읽습니다. */
  function takeWebShare() {
    if (String(window.location.hash) !== '#shared') return false;
    try { window.history.replaceState(null, '', '#fridge'); } catch (e) { /* 무시 */ }
    if (!window.caches) { openSharedImport('', []); return true; }
    caches.open('fridge-share').then(function (cache) {
      return cache.keys().then(function (reqs) {
        return Promise.all(reqs.map(function (r) {
          return cache.match(r).then(function (res) {
            var path = new URL(r.url).pathname;
            if (/\/shared\/text$/.test(path)) return res.text().then(function (t) { return { text: t }; });
            return res.blob().then(function (b) { return { file: new File([b], path.split('/').pop() + '.' + ((b.type.split('/')[1] || 'png').replace('jpeg', 'jpg')), { type: b.type }) }; });
          });
        }));
      });
    }).then(function (parts) {
      caches.delete('fridge-share');
      var text = parts.filter(function (x) { return x.text; }).map(function (x) { return x.text; }).join('\n');
      var files = parts.filter(function (x) { return x.file; }).map(function (x) { return x.file; });
      openSharedImport(text.trim(), files);
    }).catch(function () { openSharedImport('', []); });
    return true;
  }

  function isAndroidWeb() {
    return !nativeApp && /Android/i.test(navigator.userAgent || '');
  }

  /* ---------- 로그인·동기화 (Supabase: 구글·카카오) ---------- */

  // 공개해도 되는 값입니다(브라우저용 anon 키). 데이터는 표의 행 보안 규칙(RLS)으로 본인 것만 읽고 씁니다.
  var WEB_BASE = 'https://mkkim190-cpu.github.io/fridge-keeper-web/';
  var CLOUD = { url: 'https://tmlkaoqfjgbjqswkxwdj.supabase.co', key: 'sb_publishable_hS42QXxBN1zzl1vJFGdUbw_iuyZlFpf' };
  var SYNC_USER_KEY = 'fridge-keeper/sync-user';
  var cloud = { client: null, loading: null, user: null, busy: false, error: '', lastSync: 0, remoteAt: 0, seenAt: null, pushTimer: null, providers: null, household: null, members: [], joinCode: '' };

  /** 카카오·구글 중 준비가 끝난 로그인만 버튼으로 보여 줍니다. */
  var LOGIN_KEY = 'fridge-keeper/login-ways';
  /** 지난번에 확인한 로그인 방법. 설정을 열자마자 버튼이 보이게요(서버 답은 뒤에 와요). */
  function savedProviders() {
    try { var p = JSON.parse(localStorage.getItem(LOGIN_KEY)); return p && (p.kakao || p.google) ? { kakao: !!p.kakao, google: !!p.google } : null; } catch (e) { return null; }
  }
  function loadProviders() {
    // 서버가 답하지 않으면 1분에 한 번만 다시 물어봐요(그릴 때마다 되풀이하지 않게).
    if (!cloudEnabled() || cloud.providers || !window.fetch || Date.now() - (cloud.downAt || 0) < 60000) return;
    cloud.providers = savedProviders() || { asking: true };
    window.fetch(CLOUD.url + '/auth/v1/settings', { headers: { apikey: CLOUD.key } }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); }).then(function (d) {
      var ex = (d && d.external) || {};
      cloud.providers = { kakao: !!ex.kakao, google: !!ex.google };
      try { localStorage.setItem(LOGIN_KEY, JSON.stringify(cloud.providers)); } catch (e) { /* 무시 */ }
      cloud.downAt = 0;
      refreshAccount();
    }).catch(function () { cloud.providers = null; cloud.downAt = Date.now(); refreshAccount(); });
  }

  /** 서버에 닿지 못했을 때 영어 오류('Failed to fetch') 대신 보여 줄 말. 다른 오류면 그대로 */
  function cloudErrorText(e) {
    var m = (e && e.message) || '';
    return /failed to fetch|load failed|networkerror|network request failed/i.test(m) ? '서버에 연결할 수 없어요. 재료는 이 기기에 그대로 있고, 연결되면 다시 맞출 수 있어요.' : m;
  }

  /** 로그인이 안 된 까닭을 무엇을 하면 되는지와 함께 우리말로. 모르는 오류는 물어볼 수 있게 원래 글을 짧게 붙여요. */
  function loginErrorText(raw) {
    var m = String(raw || '').replace(/\+/g, ' ').trim();
    if (/access_denied|cancel|denied/i.test(m)) return '로그인을 취소했어요. 다시 하려면 버튼을 눌러 주세요.';
    if (/fetch|load failed|network|no supabase/i.test(m)) return '로그인 서버에 연결하지 못했어요. 인터넷을 확인하고 다시 해 주세요.';
    if (/email/i.test(m)) return '계정의 이메일을 받지 못했어요. 이메일 제공에 동의하거나 다른 방법으로 로그인해 주세요.';
    if (/verifier|expired|invalid.*(?:code|state|grant)|(?:code|state).*(?:invalid|not found|missing)|not-finished/i.test(m)) return '로그인을 끝내지 못했어요. 처음 누른 브라우저에서 다시 해 주세요.';
    if (/[가-힣]/.test(m)) return m;
    return '로그인하지 못했어요. 잠시 뒤 다시 해 주세요.' + (m ? ' (' + m.slice(0, 80) + ')' : '');
  }
  /** 로그인하고 돌아온 주소에 적힌 오류. '?' 뒤와 '#' 뒤 어느 쪽에 와도 찾아요. */
  function loginErrorIn(search, hash) {
    var a = new URLSearchParams(search || ''), b = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    var get = function (k) { return a.get(k) || b.get(k) || ''; };
    return [get('error'), get('error_code'), get('error_description')].filter(Boolean).join(' ');
  }

  function cloudEnabled() { return !!(CLOUD.url && CLOUD.key); }

  function keyGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function keySet(k, v) { try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch (e) { /* 무시 */ } }

  function hasSavedSession() {
    try {
      for (var i = 0; i < window.localStorage.length; i++) {
        var k = window.localStorage.key(i);
        if (/^sb-.*-auth-token$/.test(k)) return true;
      }
    } catch (e) { /* 무시 */ }
    return false;
  }

  function loadSupabase() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve(window.supabase);
    if (cloud.loading) return cloud.loading;
    cloud.loading = new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js';
      sc.onload = function () { if (window.supabase && window.supabase.createClient) resolve(window.supabase); else reject(new Error('no supabase')); };
      sc.onerror = function () { cloud.loading = null; reject(new Error('load failed')); };
      document.head.appendChild(sc);
    });
    return cloud.loading;
  }

  function ensureClient() {
    if (cloud.client) return Promise.resolve(cloud.client);
    return loadSupabase().then(function (sb) {
      if (cloud.client) return cloud.client;
      cloud.client = sb.createClient(CLOUD.url, CLOUD.key, {
        auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: !nativeApp }
      });
      cloud.client.auth.onAuthStateChange(function (event, session) {
        var before = cloud.user && cloud.user.id;
        cloud.user = session ? session.user : null;
        if (cloud.user && cloud.user.id !== before) {
          window.setTimeout(syncNow, 0);
          if (event === 'SIGNED_IN') showToast(userLabel() + ' 님, 로그인했어요.');
        }
        if (!cloud.user && before) { cloud.lastSync = 0; cloud.remoteAt = 0; }
        refreshAccount();
      });
      return cloud.client;
    });
  }

  /** 예전에 로그인했거나 로그인에서 막 돌아왔을 때만 Supabase를 불러옵니다(처음 여는 사람은 가볍게). */
  function initCloud() {
    if (!cloudEnabled()) return;
    var back = /[?&]code=/.test(window.location.search) || /[?&#]error_description=/.test(window.location.href);
    if (!back && !hasSavedSession()) return;
    var backErr = back ? loginErrorIn(window.location.search, window.location.hash) : '';
    ensureClient().then(function (c) {
      if (back) {
        if (backErr) { cloud.error = loginErrorText(backErr); showToast(cloud.error); refreshAccount(); }
        // 로그인 코드가 주소에 남지 않게 지웁니다(Supabase가 먼저 세션으로 바꾼 뒤).
        window.setTimeout(function () {
          try { window.history.replaceState(null, '', window.location.pathname + (window.location.hash || '#fridge')); } catch (e) { /* 무시 */ }
        }, 1500);
      }
      return c.auth.getSession();
    }).then(function (r) {
      // 로그인 코드는 왔는데 로그인이 안 됐으면(다른 브라우저로 돌아온 경우 등) 조용히 넘어가지 않아요
      if (back && !backErr && !cloud.user && !(r && r.data && r.data.session)) { cloud.error = loginErrorText('not-finished'); showToast(cloud.error); refreshAccount(); }
    }).catch(function () { cloud.error = '로그인 기능을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'; refreshAccount(); });
  }

  function signIn(provider) {
    if (cloud.signing) return;
    cloud.error = '';
    cloud.signing = provider;
    window.fridgeSigning = true; // 로그인 화면으로 가는 중에 새 버전 때문에 새로고침되지 않게(index.html)
    refreshAccount();
    // 로그인 화면에서 그냥 돌아와도 버튼을 다시 누를 수 있게요
    var done = function () { window.fridgeSigning = false; if (cloud.signing) { cloud.signing = ''; refreshAccount(); } };
    window.setTimeout(done, 8000);
    ensureClient().then(function (c) {
      var opts = { redirectTo: nativeApp ? 'fridgekeeper://auth' : window.location.origin + window.location.pathname };
      if (nativeApp) opts.skipBrowserRedirect = true;
      return c.auth.signInWithOAuth({ provider: provider, options: opts });
    }).then(function (r) {
      if (r && r.error) throw r.error;
      if (!nativeApp) return; // 웹은 그대로 로그인 화면으로 넘어갑니다.
      var Share = plugin('ShareIn');
      if (!Share || !Share.openUrl) throw new Error('앱을 업데이트해 주세요.');
      return Share.openUrl({ url: r.data.url });
    }).catch(function (e) {
      cloud.error = loginErrorText(e && e.message);
      cloud.signing = '';
      refreshAccount();
    });
  }

  /** 앱: 브라우저에서 로그인을 마치고 fridgekeeper://auth?code= 로 돌아왔을 때. */
  function finishNativeSignIn(code, err) {
    if (err) { cloud.error = loginErrorText(err); refreshAccount(); showToast(cloud.error); return; }
    ensureClient().then(function (c) { return c.auth.exchangeCodeForSession(code); }).then(function (r) {
      if (r && r.error) throw r.error;
    }).catch(function (e) {
      cloud.error = loginErrorText(e && e.message);
      refreshAccount();
      showToast('로그인을 마치지 못했어요.');
    });
  }

  function signOut() {
    if (!cloud.client) return;
    cloud.client.auth.signOut().then(function () {
      keySet(SYNC_USER_KEY, null);
      keySet(SYNC_BASE_KEY, null);
      keySet(LEFT_KEY, null);
      cloud.user = null;
      refreshAccount();
      showToast('로그아웃했어요. 이 기기의 냉장고는 그대로 남아 있어요.');
    });
  }

  function userLabel() {
    var u = cloud.user;
    if (!u) return '';
    var m = u.user_metadata || {};
    if (state.settings.nickname) return state.settings.nickname;
    return m.full_name || m.name || m.nickname || m.preferred_username || u.email || '회원';
  }

  /** 가족 냉장고에 들어가 있으면 가족 것을, 아니면 내 것을 맞춥니다. */
  function remoteTable() {
    return cloud.household ? { table: 'households', key: 'id', val: cloud.household.id } : { table: 'fridge_state', key: 'user_id', val: cloud.user.id };
  }
  function syncKey() { return cloud.household ? 'h:' + cloud.household.id : cloud.user.id; }
  /** 내가 들어가 있는 가족 냉장고와 식구들을 불러옵니다. */
  function loadHousehold() {
    return cloud.client.from('household_members').select('household_id').eq('user_id', cloud.user.id).maybeSingle().then(function (r) {
      if (r.error) throw r.error;
      if (!r.data) { cloud.household = null; cloud.members = []; return; }
      var hid = r.data.household_id;
      return Promise.all([
        cloud.client.from('households').select('id,invite_code').eq('id', hid).maybeSingle(),
        cloud.client.from('household_members').select('user_id,nickname,joined_at').eq('household_id', hid).order('joined_at')
      ]).then(function (rs) {
        if (rs[0].error) throw rs[0].error;
        cloud.household = rs[0].data ? { id: rs[0].data.id, code: rs[0].data.invite_code } : null;
        cloud.members = (rs[1].data || []).map(function (m) { return { me: m.user_id === cloud.user.id, nick: m.nickname || '식구' }; });
      });
    }).catch(function (e) {
      // 표가 아직 없는 등 가족 기능을 못 쓰면 혼자 쓰던 대로 맞춥니다.
      if (!/does not exist|schema cache/i.test((e && e.message) || '')) throw e;
      cloud.household = null;
    });
  }
  function householdError(e) {
    var m = (e && e.message) || '';
    if (/invalid code/.test(m)) return '초대 코드가 맞지 않아요. 다시 확인해 주세요.';
    if (/already in a household/.test(m)) return '이미 가족 냉장고에 들어가 있어요.';
    if (/login required/.test(m)) return '먼저 로그인해 주세요.';
    return '잠시 뒤 다시 해 주세요. ' + cloudErrorText(e);
  }
  function createHousehold() {
    if (!cloud.user || cloud.busy) return;
    cloud.busy = true; cloud.error = ''; refreshAccount();
    if (!state.savedAt) state.savedAt = Date.now();
    state.trail = C.joinTrail(state.trail, [state.savedAt]); // 나중에 나와도 여기서 이어진 냉장고인 줄 알게
    var start = JSON.parse(JSON.stringify(state));
    cloud.client.rpc('create_household', { start_data: start, start_saved_at: start.savedAt, nick: userLabel() }).then(function (r) {
      if (r.error) throw r.error;
      var row = Array.isArray(r.data) ? r.data[0] : r.data;
      cloud.household = { id: row.id, code: row.invite_code };
      cloud.members = [{ me: true, nick: userLabel() }];
      cloud.remoteAt = start.savedAt;
      keySet(SYNC_USER_KEY, syncKey());
      saveBase(start); // 만들자마자 식구가 지운 재료가 되살아나지 않게
      cloud.lastSync = Date.now();
      showToast('가족 냉장고를 만들었어요. 초대 코드를 알려 주세요!');
    }).catch(function (e) { cloud.error = householdError(e); }).then(function () { cloud.busy = false; refreshAccount(); });
  }
  function joinHousehold(code) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) { cloud.error = '초대 코드는 6글자예요.'; refreshAccount(); return; }
    if (!cloud.user || cloud.busy) return;
    cloud.busy = true; cloud.error = ''; refreshAccount();
    cloud.client.rpc('join_household', { code: code, nick: userLabel() }).then(function (r) {
      if (r.error) throw r.error;
      cloud.joinCode = '';
      rememberJoin('');
      return loadHousehold();
    }).then(function () {
      cloud.busy = false;
      showToast('가족 냉장고에 들어왔어요. 내 냉장고와 합칠게요.');
      return syncNow();
    }).catch(function (e) { cloud.busy = false; cloud.error = householdError(e); refreshAccount(); });
  }
  function leaveHousehold() {
    if (!cloud.user || cloud.busy || !cloud.household) return;
    cloud.busy = true; cloud.error = ''; refreshAccount();
    cloud.client.rpc('leave_household').then(function (r) {
      if (r.error) throw r.error;
      cloud.household = null; cloud.members = [];
      showToast('가족 냉장고에서 나왔어요. 이 기기의 재료는 그대로 있어요.');
      // 들어가기 전의 옛 냉장고와 합치면 이미 먹은 재료가 되살아나요. 표시해 두고 지금 모습을 그대로 내 냉장고로 저장해요(끊기면 다음에).
      if (!state.sample) keySet(LEFT_KEY, cloud.user.id);
      cloud.busy = false;
      return syncNow();
    }).catch(function (e) { cloud.busy = false; cloud.error = householdError(e); refreshAccount(); });
  }
  function inviteText() {
    var code = cloud.household ? cloud.household.code : '';
    return '냉장고지기에서 우리 집 냉장고를 같이 써요! 초대 코드: ' + code + '\n' + WEB_BASE + '#join=' + code;
  }
  function shareInvite() {
    var text = inviteText();
    shareOut({ text: text, title: '냉장고지기 가족 초대' }).then(function (r) {
      if (r === 'copied') showToast('초대 글을 복사했어요. 식구에게 붙여 넣어 보내 주세요.');
      else if (r === 'failed') window.prompt('복사해서 보내 주세요', text);
    });
  }
  // 로그인하러 다녀와도 초대 코드를 잊지 않게 잠깐 적어 둡니다.
  var JOIN_KEY = 'fridge-keeper/join';
  function rememberJoin(code) { try { if (code) window.sessionStorage.setItem(JOIN_KEY, code); else window.sessionStorage.removeItem(JOIN_KEY); } catch (e) { /* 무시 */ } }
  try { cloud.joinCode = window.sessionStorage.getItem(JOIN_KEY) || ''; } catch (e) { /* 무시 */ }
  /** 초대 링크(#join=코드)로 열면 설정에서 코드를 채워 둡니다. */
  function takeJoinHash() {
    var m = /^#join=([A-Za-z0-9]{6})$/.exec(String(window.location.hash));
    if (!m) return false;
    try { window.history.replaceState(null, '', '#fridge'); } catch (e) { /* 무시 */ }
    cloud.joinCode = m[1].toUpperCase();
    rememberJoin(cloud.joinCode);
    openSettings();
    showToast(cloud.user ? '초대 코드를 채워 뒀어요. 들어가기를 눌러 주세요.' : '로그인하면 가족 냉장고에 들어갈 수 있어요.');
    return true;
  }
  function remoteRow() {
    var t = remoteTable();
    return cloud.client.from(t.table).select('data,saved_at').eq(t.key, t.val).maybeSingle().then(function (r) {
      if (r.error) throw r.error;
      cloud.seenAt = r.data ? Number(r.data.saved_at) || 0 : null;
      if (!r.data) return null;
      var st = C.normalizeState(r.data.data || {});
      st.savedAt = Number(r.data.saved_at) || 0;
      return st;
    });
  }

  /** 내가 마지막으로 본 뒤 아무도 안 바꿨을 때만 올려요. 그새 누가 올렸으면 덮지 않고 합쳐서 다시 올려요. force: 내 냉장고를 지금 모습으로 바꿀 때 */
  function pushState(force, tries) {
    var at = state.savedAt || Date.now();
    if (!state.savedAt) { state.savedAt = at; storageSet(JSON.stringify(state)); } // 시각이 없으면 다른 기기가 다 지운 것을 못 알아봐요
    state.trail = C.joinTrail(state.trail, [at]);
    var body = JSON.parse(JSON.stringify(state));
    var row = { data: body, saved_at: at, updated_at: new Date().toISOString() };
    var q;
    noteSent(Object.assign({}, body, { savedAt: row.saved_at }));
    var t = remoteTable(), seen = cloud.seenAt, put = cloud.client.from(t.table);
    if (force && !cloud.household) { row.user_id = cloud.user.id; q = put.upsert(row); }
    else if (seen === null && !cloud.household) { row.user_id = cloud.user.id; q = put.insert(row).select('saved_at'); }
    else { q = put.update(row).eq(t.key, t.val); if (!force && seen !== null) q = q.eq('saved_at', seen); q = q.select('saved_at'); }
    return q.then(function (r) {
      var late = !force && (r.error ? r.error.code === '23505' || /duplicate key/.test(r.error.message || '') : !(r.data || []).length);
      if (!late && r.error) throw r.error;
      return late ? pushLate(row.saved_at, tries || 0) : false;
    }).then(function (done) {
      if (done) return;
      cloud.seenAt = row.saved_at;
      cloud.remoteAt = row.saved_at;
      body.savedAt = row.saved_at; // 올리는 사이 또 바뀌었어도 '맞춘 모습'은 올린 그대로예요
      saveBase(body);
    });
  }

  /** 올리려는 사이 누가 먼저 올렸어요: 받아서 합친 뒤 다시. 실은 내 것이 올라가 있었으면 false. */
  function pushLate(at, tries) {
    if (tries >= 5) return Promise.reject(new Error('자꾸 겹쳐서 올리지 못했어요'));
    return remoteRow().then(function (remote) {
      if (remote && remote.savedAt === at) return false;
      return mergeUp(remote, tries + 1).then(function () { return true; });
    });
  }

  // 마지막으로 서버와 맞춘 모습. 끊긴 동안 두 기기가 다 바뀌었을 때 덮어쓰지 않고 합치는 데 써요.
  var SYNC_BASE_KEY = 'fridge-keeper/sync-base';
  var LEFT_KEY = 'fridge-keeper/left-family'; // 가족 냉장고에서 막 나와, 지금 모습을 내 냉장고로 올려야 하는 사람
  // 올렸는데 답을 못 받고 끊겼을 때, 서버에 있는 것이 내가 올린 것인지 알아보려고 올리기 직전 모습을 둘까지 적어 둬요.
  var SENT_KEY = 'fridge-keeper/sync-sent';
  function sentBases() {
    try { var s = JSON.parse(keyGet(SENT_KEY) || 'null'); return s && s.key === syncKey() && Array.isArray(s.list) ? s.list : []; } catch (e) { return []; }
  }
  function noteSent(st) { keySet(SENT_KEY, JSON.stringify({ key: syncKey(), list: sentBases().concat([C.syncBase(st)]).slice(-2) })); }
  function saveBase(st) { keySet(SENT_KEY, null); /* 서버 모습을 새로 알았으니 옛 '올린 기록'은 필요 없어요 */ keySet(SYNC_BASE_KEY, null); /* 자리가 모자라 못 적어도 옛 기준이 남지 않게 */ keySet(SYNC_BASE_KEY, JSON.stringify({ key: syncKey(), base: C.syncBase(st) })); }
  function loadBase(remote) {
    // 서버의 냉장고가 내가 올린 것이거나, 다른 사람이 그것을 받아 이어 고친 것인지
    var mine = remote && sentBases().filter(function (b) { return b && (b.at === remote.savedAt || (remote.trail || []).indexOf(b.at) >= 0); }).pop();
    if (mine) return mine;
    // 내 냉장고가 가족 냉장고가 됐거나(또는 나왔거나) 해도, 서버 것이 이 기기가 맞춘 모습에서 이어진 것이면 그대로 기준으로 써요.
    // 안 그러면 늦게 켠 두 번째 기기가 이미 먹은 재료를 되살려요.
    var grew = function (at) { return !!(remote && at && (remote.savedAt === at || (remote.trail || []).indexOf(at) >= 0)); };
    try { var b = JSON.parse(keyGet(SYNC_BASE_KEY) || 'null'); return b && b.base && (b.key === syncKey() || grew(b.base.at)) ? b.base : null; } catch (e) { return null; }
  }

  function applyState(next, fresh) {
    // 받아 온 내용이 '되돌리기'로 지워지지 않게, 되돌릴 모습도 받아 온 것에 맞춰요. 처음 불러왔거나 예시였으면 비워요.
    if (fresh || state.sample || next.sample) undoStack = [];
    else undoStack.forEach(function (e) { e.before = JSON.stringify(C.carryUndo(JSON.parse(e.before), state, next)); });
    state = next;
    // 보고 있던 재료를 식구가 다 먹었으면 그 창은 닫아요(고치는 중이면 그대로 두고 저장할 때 물어요)
    if (ui.sheet && ui.sheet.type === 'item' && ui.sheet.id && !ui.sheet.editOpen && !findItem(ui.sheet.id)) closeSheet(true);
    storageSet(JSON.stringify(state));
    softDraw(true, !!ui.sheet && ui.sheet.type !== 'import');
  }

  /** 식구가 바꾼 것을 알려 줘요. 둘이 쓰면 누구인지도, 셋부터는 누군지 알 수 없어 '식구'로. */
  function tellNews(before, after) {
    if (!cloud.household) return;
    var news = C.familyNews(before, after), others = cloud.members.filter(function (m) { return !m.me; });
    if (news) newsToast('💌 ' + (others.length === 1 ? others[0].nick : '식구') + ': ' + news);
  }

  /** 켜 둔 화면: 저장 시각만 가볍게 보고, 다른 기기가 바꿨을 때만 받아 와요. */
  function peekRemote() {
    if (!cloud.user || !cloud.client || cloud.busy || state.sample) return Promise.resolve(false);
    var t = remoteTable();
    return cloud.client.from(t.table).select('saved_at').eq(t.key, t.val).maybeSingle().then(function (r) {
      var at = !r.error && r.data ? Number(r.data.saved_at) || 0 : 0;
      if (!at || at === cloud.remoteAt || cloud.busy) return false;
      return syncNow().then(function () { return true; });
    }).catch(function () { return false; }); // 잠깐 끊긴 것은 다음에 다시 봐요
  }

  /** 서버와 이 기기를 맞춥니다. 로그인 직후, 앱으로 돌아올 때, 버튼을 누를 때. */
  function syncNow() {
    if (!cloud.user || !cloud.client || cloud.busy) return Promise.resolve();
    cloud.busy = true;
    cloud.error = '';
    refreshAccount();
    var uid;
    return loadHousehold().then(function () {
      uid = syncKey();
      if (keyGet(LEFT_KEY) === uid && !state.sample) {
        state.savedAt = Date.now();
        storageSet(JSON.stringify(state));
        return pushState(true).then(function () { keySet(LEFT_KEY, null); return false; });
      }
      keySet(LEFT_KEY, null);
      return remoteRow();
    }).then(function (remote) {
      if (remote === false) return null;
      var base = loadBase(remote), first = keyGet(SYNC_USER_KEY) !== uid && !base;
      // 예시를 보다가 로그인했으면, 직접 넣은 것만 골라 저장된 냉장고와 합쳐요.
      if (state.sample) {
        var own = dropSample();
        if (!C.isBlankState(own)) {
          first = true; base = null;
          if (!remote || C.isBlankState(remote)) { own.savedAt = Date.now(); applyState(own); } else state = own;
        }
      }
      var d = C.syncDecision(state, remote, first, base);
      if (remote) cloud.remoteAt = remote.savedAt;
      if (d === 'pull' || (d === 'none' && remote)) saveBase(remote);
      var mine = state;
      // 비운 냉장고로 가족에 들어가면 가족 것을 그대로 받되, 내 이력은 이어 줘요(내 두 번째 기기가 다 먹은 옛 재료를 되살리지 않게).
      if (d === 'pull' && first && remote && (state.trail || []).some(function (t) { return (remote.trail || []).indexOf(t) < 0 && t !== remote.savedAt; })) {
        remote.trail = C.joinTrail(state.trail, remote.trail);
        remote.savedAt = Date.now();
        applyState(remote, first);
        showToast('저장된 냉장고를 불러왔어요.');
        return pushState();
      }
      if (d === 'pull') { applyState(remote, first); if (first) showToast('저장된 냉장고를 불러왔어요.'); else tellNews(mine, remote); return null; }
      if (d === 'merge') {
        var merged = C.mergeStates(state, remote, base);
        merged.savedAt = Date.now();
        applyState(merged, first); saveBase(remote); // 올리다 끊겨도 먹은 만큼을 두 번 빼지 않게
        if (first) showToast('이 기기와 저장된 냉장고를 합쳤어요.'); else tellNews(mine, merged);
        return pushState();
      }
      if ((d === 'push' || d === 'none') && remote) state.trail = C.joinTrail(state.trail, (remote.trail || []).concat(remote.savedAt)); // 내용이 같거나 비어 있어도 이력은 이어요
      if (d === 'push') return pushState();
      return null;
    }).then(function () {
      keySet(SYNC_USER_KEY, uid);
      cloud.lastSync = Date.now();
    }).catch(function (e) {
      cloud.error = '동기화하지 못했어요. ' + cloudErrorText(e);
    }).then(function () {
      cloud.busy = false;
      refreshAccount();
    });
  }

  /** 바뀐 내용을 잠시 모았다가 올립니다. 그사이 다른 기기가 올렸으면 먼저 합칩니다. */
  function schedulePush() {
    if (!cloud.user || !cloud.client) return;
    window.clearTimeout(cloud.pushTimer);
    if (state.sample) {
      // 예시로 저장된 냉장고를 덮어쓰지 않아요. 예시를 비운 뒤에도 '다 지웠다'고 보지 않게 맞춘 기준을 잊고 새로 합쳐요.
      cloud.remoteAt = -1; keySet(SYNC_BASE_KEY, null); keySet(SYNC_USER_KEY, null);
      return;
    }
    cloud.pushTimer = window.setTimeout(function () {
      if (cloud.busy) { schedulePush(); return; }
      var t = remoteTable();
      cloud.client.from(t.table).select('saved_at').eq(t.key, t.val).maybeSingle().then(function (r) {
        if (r.error) throw r.error;
        if (keyGet(LEFT_KEY)) return syncNow();
        var at = r.data ? Number(r.data.saved_at) || 0 : 0;
        if (at && at !== cloud.remoteAt) return syncNowMerge();
        cloud.seenAt = r.data ? at : null;
        return pushState().then(function () { cloud.lastSync = Date.now(); });
      }).catch(function () { cloud.error = '올리지 못했어요. 인터넷이 연결되면 다시 시도할게요.'; refreshAccount(); });
    }, 1500);
  }

  function syncNowMerge() {
    return remoteRow().then(mergeUp).then(function () { cloud.lastSync = Date.now(); refreshAccount(); });
  }

  /** 받아 온 것과 합쳐서 올려요 */
  function mergeUp(remote, tries) {
    if (!remote) return pushState(false, tries);
    var mine = state, merged = C.mergeStates(state, remote, loadBase(remote));
    merged.savedAt = Date.now();
    applyState(merged); saveBase(remote); tellNews(mine, merged);
    return pushState(false, tries);
  }

  function refreshAccount() {
    if (ui.sheet && ui.sheet.type === 'settings') softDraw(false, true);
  }

  /** 새 휴대폰에서 처음 열었을 때: 쓰던 냉장고를 불러올 길. 로그인했거나 로그인 정보가 남아 있으면 안 보여요. */
  function loginHint(cls) {
    if (!cloudEnabled() || cloud.user || hasSavedSession()) return '';
    return '<button type="button" class="' + cls + '" data-action="open-settings">쓰던 냉장고 불러오기</button>';
  }

  function renderAccount() {
    if (!cloudEnabled()) return '';
    var html = '<div class="account">';
    if (cloud.user) {
      var when = cloud.busy ? '맞추는 중…' : cloud.lastSync ? '방금 전에 맞췄어요' : '아직 맞추지 않았어요';
      if (cloud.lastSync && !cloud.busy) {
        var min = Math.floor((Date.now() - cloud.lastSync) / 60000);
        if (min >= 1) when = min < 60 ? min + '분 전에 맞췄어요' : '한참 전에 맞췄어요';
      }
      var prov = (cloud.user.app_metadata && cloud.user.app_metadata.provider) || '';
      html += '<div class="account-me"><span class="account-badge ' + esc(prov) + '">' + (prov === 'kakao' ? 'K' : prov === 'google' ? 'G' : '✓') + '</span>' +
        '<div><h3>' + esc(userLabel()) + '</h3><p>' + esc(when) + ' · 휴대폰과 웹이 같은 냉장고를 봐요.</p></div></div>' +
        '<div class="row"><button class="btn btn-sm" data-action="sync-now"' + (cloud.busy ? ' disabled' : '') + '>지금 맞추기</button>' +
        '<button class="btn btn-sm" data-action="sign-out">로그아웃</button></div>' + renderFamily();
    } else {
      var pv = cloud.providers || {};
      // 처음 여는 휴대폰: 답이 오면 버튼이 들어올 자리를 미리 잡아 아래 칸이 밀리지 않게요
      if (pv.asking) return '<div class="account" aria-busy="true"><h3>로그인하고 어디서든 같은 냉장고</h3><div class="login-btns"><span class="login-wait"></span><span class="login-wait"></span></div></div>';
      if (!pv.kakao && !pv.google) {
        return cloud.downAt ? '<div class="account"><h3>☁️ 지금은 로그인할 수 없어요' + infoTip('로그인 서버에 연결되지 않아요. 재료는 이 기기에 그대로 있고, 로그인과 기기 맞추기 말고는 모두 쓸 수 있어요. 잠시 뒤 설정을 다시 열어 보세요.', '로그인할 수 없는 까닭') + '</h3></div>' : '';
      }
      var going = cloud.signing, off = going ? ' disabled' : '';
      html += '<h3>로그인하고 어디서든 같은 냉장고' + infoTip('로그인하면 냉장고가 안전하게 저장되고, 휴대폰 앱과 웹에서 똑같이 보여요.') + '</h3>' +
        '<div class="login-btns">' +
        (pv.kakao ? '<button class="btn login-kakao" data-action="sign-in" data-provider="kakao"' + off + '><span class="login-logo" aria-hidden="true">💬</span>' + (going === 'kakao' ? '카카오 여는 중…' : '카카오로 시작하기') + '</button>' : '') +
        (pv.google ? '<button class="btn login-google" data-action="sign-in" data-provider="google"' + off + '><span class="login-logo g" aria-hidden="true">G</span>' + (going === 'google' ? 'Google 여는 중…' : 'Google로 시작하기') + '</button>' : '') + '</div>';
    }
    if (cloud.error) html += '<p class="err" role="alert">' + esc(cloud.error) + '</p>';
    return html + '</div>';
  }

  function renderFamily() {
    var off = cloud.busy ? ' disabled' : '';
    var html = '<div class="family"><h3>👨‍👩‍👧 가족과 함께 쓰기' + infoTip('초대 코드로 들어온 식구끼리 같은 냉장고를 봐요. 누가 재료를 넣거나 꺼내면 다른 식구 휴대폰에도 바로 반영돼요. 나가도 이 기기의 재료는 남아 있어요.', '가족과 함께 쓰기') + '</h3>';
    if (cloud.household) {
      html += '<div class="family-code"><span>초대 코드</span><b>' + esc(cloud.household.code) + '</b>' +
        '<button class="btn btn-sm btn-primary" data-action="family-invite">초대하기</button></div>' +
        '<div class="family-members">' + cloud.members.map(function (m) {
          return '<span class="chip' + (m.me ? ' is-me' : '') + '">' + esc(m.nick) + (m.me ? ' (나)' : '') + '</span>';
        }).join('') + '</div>' +
        '<div class="row">' + armedBtn('family-leave', '가족 냉장고 나가기', '정말 나갈까요?') + '</div>';
    } else {
      html += '<form id="family-join" class="family-join" autocomplete="off">' +
        '<input id="family-code" maxlength="7" placeholder="초대 코드 6글자" aria-label="초대 코드" value="' + esc(cloud.joinCode) + '" autocapitalize="characters" spellcheck="false">' +
        '<button class="btn btn-sm btn-primary"' + off + '>들어가기</button></form>' +
        '<button class="btn btn-sm family-make" data-action="family-create"' + off + '>＋ 새 가족 냉장고 만들기</button>';
    }
    return html + '</div>';
  }

  /* ---------- 유틸 ---------- */

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function $(id) { return document.getElementById(id); }

  /** 설명·안내는 화면에 늘어놓지 않고 ⓘ 단추를 눌렀을 때만 말풍선으로 보여 줍니다. */
  function infoTip(text, label) {
    var t = String(text || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    return '<button type="button" class="info" data-action="tip" data-tip="' + esc(t) + '" aria-label="' + esc((label || '도움말') + ': ' + t) + '" aria-expanded="false">i</button>';
  }

  var tipOpen = null;

  function hideTip() {
    var pop = $('tip-pop');
    if (pop) pop.hidden = true;
    if (tipOpen) tipOpen.setAttribute('aria-expanded', 'false');
    tipOpen = null;
  }

  function showTip(btn) {
    if (tipOpen === btn) { hideTip(); return; }
    hideTip();
    var pop = $('tip-pop');
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'tip-pop';
      pop.className = 'tip-pop';
      pop.setAttribute('role', 'tooltip');
      // '글씨 크게'는 body를 확대해요. 그 안에 두면 위치도 함께 밀려 화면 밖으로 나가서 바깥에 붙여요.
      document.documentElement.appendChild(pop);
    }
    pop.textContent = btn.getAttribute('data-tip');
    pop.hidden = false;
    var r = btn.getBoundingClientRect();
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    var pw = Math.min(280, vw - 24);
    pop.style.width = pw + 'px';
    var left = Math.max(12, Math.min(vw - pw - 12, r.left + r.width / 2 - pw / 2));
    pop.style.left = left + 'px';
    pop.style.setProperty('--arrow', Math.max(14, Math.min(pw - 14, r.left + r.width / 2 - left)) + 'px');
    var below = r.bottom + 8;
    var h = pop.offsetHeight;
    var up = below + h > vh - 8 && r.top - h - 8 > 8;
    pop.classList.toggle('up', up);
    // 위아래 어디에도 다 들어가지 않으면 화면 안으로 밀어 넣어요(화살표는 가리킬 곳이 없어 숨겨요)
    var fits = up || below + h <= vh - 8;
    pop.classList.toggle('no-arrow', !fits);
    pop.style.top = (up ? r.top - h - 8 : fits ? below : Math.max(8, vh - h - 8)) + 'px';
    btn.setAttribute('aria-expanded', 'true');
    tipOpen = btn;
  }

  function findItem(id) {
    for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) return state.items[i];
    return null;
  }

  // 그림이 비어 있으면 이름으로 자주 쓰는 재료를 찾아 그 그림을 써요(예전에 그림 없이 들어간 '우유' 📦 → 🥛).
  function emojiFor(item) {
    if (item.emoji) return item.emoji;
    var p = C.itemPreset(item.name, D.PRESETS, item);
    return (p && p.emoji) || D.categoryEmoji(item.category);
  }

  /** 재료 그림(HTML). 이모지에 없는 우리 재료는 직접 그린 그림, 나머지는 이모지 */
  function foodPic(name, emoji, item) {
    // 남은 음식과 '김치찌개' 같은 요리는 요리 그림 그대로
    var p = (!item || item.source !== C.LEFTOVER) && C.itemPreset(name, D.PRESETS, item);
    var pic = p && !p.dish && Object.prototype.hasOwnProperty.call(D.FOOD_PICS, p.name) ? D.FOOD_PICS[p.name] : '';
    return pic ? '<svg class="food-pic" viewBox="0 0 32 32" aria-hidden="true">' + pic + '</svg>' : esc(emoji);
  }
  function itemPic(it) { return foodPic(it.name, emojiFor(it), it); }

  function soonDays() { return state.settings.soonDays; }

  function itemStatus(item) { return C.freshness(C.daysLeft(item, today), soonDays()); }

  var ICON_PATHS = {
    share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>',
    fridge: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M5 10h14M8.5 5.5v2M8.5 13v3"/>',
    cart: '<path d="M3 4h2.2l2.1 10.2a1.5 1.5 0 0 0 1.5 1.2h8.4a1.5 1.5 0 0 0 1.5-1.1L20.5 8H6.2"/><circle cx="9.5" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>',
    pot: '<path d="M4 10h16v5.5a4.5 4.5 0 0 1-4.5 4.5h-7A4.5 4.5 0 0 1 4 15.5z"/><path d="M2 10h20M9 6.8c0-1.2 1.2-1.6 1.2-2.8M14 6.8c0-1.2 1.2-1.6 1.2-2.8"/>',
    chart: '<path d="M4 4v16h16"/><path d="M8.5 16v-4M12.5 16V8M16.5 16v-6"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    left: '<path d="M14.5 6l-6 6 6 6"/>',
    right: '<path d="M9.5 6l6 6-6 6"/>',
    receipt: '<path d="M6 3h12v18l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3L6 21z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h3M8 17h6"/>',
    snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><path d="M9.5 4L12 6l2.5-2M9.5 20l2.5-2 2.5 2"/>'
  };

  function won(n) { return Math.round(n).toLocaleString('ko-KR') + '원'; }

  /** 기본 레시피와 내가 저장한 레시피 */
  function allRecipes() { return D.RECIPES.concat(state.myRecipes); }

  /** 추천·식단에 쓸 요리: 못 먹는 재료가 든 요리는 뺍니다. */
  var AVOID_SUGGEST = ['땅콩', '새우', '게', '우유', '달걀', '밀가루', '대두', '고등어', '복숭아', '토마토', '오이', '고수', '견과류', '조개'];

  function renderAvoidSetting() {
    var av = state.settings.avoid;
    var sug = AVOID_SUGGEST.filter(function (a) { return av.indexOf(a) < 0; });
    return '<div class="stack avoid"><h3>못 먹는 재료' + infoTip('알레르기가 있거나 싫어하는 재료를 넣으면, 그 재료가 들어간 요리는 레시피 추천·식단 짜기·AI 셰프에서 빠져요. 밀가루는 빵·면·간장, 우유는 버터·치즈처럼 그 재료로 만든 것도 함께 빼요. 냉장고 재료는 그대로 둬요. 가공식품은 제품마다 달라서, 알레르기가 있으면 포장의 표시를 꼭 확인해 주세요. "새우 알레르기 있어"처럼 말해도 돼요.') + '</h3>' +
      (av.length ? '<div class="chips wrap" aria-label="못 먹는 재료">' + av.map(function (a) {
        return '<button type="button" class="chip avoid-chip" data-action="avoid-remove" data-value="' + esc(a) + '" aria-label="' + esc(a) + ' 빼기">🚫 ' + esc(a) + ' <span aria-hidden="true">✕</span></button>';
      }).join('') + '</div>' : '') +
      '<form class="row" id="avoid-form" autocomplete="off"><label class="sr-only" for="avoid-input">못 먹는 재료 추가</label>' +
      '<input class="input" id="avoid-input" maxlength="20" placeholder="예: 땅콩, 오이">' +
      '<button class="btn btn-sm" type="submit">추가</button></form>' +
      (sug.length ? '<div class="chips avoid-sug" role="group" aria-label="자주 고르는 재료">' + sug.map(function (a) {
        return '<button type="button" class="chip" data-action="avoid-add" data-value="' + esc(a) + '">＋ ' + esc(a) + '</button>';
      }).join('') + '</div>' : '') + '</div>';
  }

  function addAvoid(text, quiet) {
    var names = String(text || '').split(/[,，、\s]+/).map(function (x) { return x.trim().slice(0, 20); }).filter(Boolean);
    if (!names.length) return;
    var added = names.filter(function (n) { return state.settings.avoid.indexOf(n) < 0; });
    if (!added.length) { showToast('이미 들어 있어요.'); return; }
    var toast = { msg: '' };
    commit(function () {
      state.settings.avoid = state.settings.avoid.concat(added).slice(0, 30);
      var swapped = swapAvoidedPlanDays(); // 토스트 글은 바꾼 뒤에 정해요(commit이 이 뒤에 읽어요).
      toast.msg = added.join(', ') + C.josa(added[added.length - 1], '이', '가') + ' 든 요리는 추천에서 뺄게요.' + (swapped ? ' 식단 ' + swapped + '끼도 바꿨어요.' : '');
    }, toast);
    if (quiet) return;
    renderSheet();
    focusLater('avoid-input');
  }

  /** 아직 안 먹은 식단 중 못 먹는 재료가 든 요리를 다른 요리로 바꿉니다. 직접 고정한 날은 그대로 둬요. */
  function swapAvoidedPlanDays() {
    var p = state.plan;
    if (!p || !p.days) return 0;
    var n = 0;
    p.days.forEach(function (d, i) {
      if (d.done || d.locked || !d.recipeId || d.date < today) return;
      var r = findRecipe(d.recipeId);
      if (!r || !(isHidden(r.name) || C.recipeAvoided(r, state.settings.avoid, D.SYNONYMS))) return;
      var others = p.days.filter(function (x, j) { return j !== i && x.recipeId; }).map(function (x) { return x.recipeId; });
      d.recipeId = null;
      d.recipeId = refillDay(i, others);
      n += 1;
    });
    return n;
  }

  /** 아직 안 먹은 식단에서 그 요리를 빼고 그 끼니를 비워요. 뺀 끼니 수를 돌려줘요. */
  function dropFromPlan(name, day, meal) {
    var p = activePlan();
    if (!p) return 0;
    var date = day === null || day === undefined ? null : C.addDays(today, day);
    var hit = p.days.filter(function (d) {
      if (d.done || d.date < today || (date && d.date !== date) || (meal && (d.meal || 'dinner') !== meal)) return false;
      var r = d.recipeId && findRecipe(d.recipeId);
      return r ? r.name === name : d.label === name;
    });
    if (!hit.length) return 0;
    closeSheet(true); setView('plan');
    commit(function () { hit.forEach(function (d) { d.recipeId = null; d.label = undefined; d.locked = true; }); },
      { msg: (hit.length === 1 ? C.formatShortDate(hit[0].date) + ' ' + (mealLabel(hit[0]) ? mealLabel(hit[0]) + ' ' : '') : hit.length + '끼 ') + '식단에서 ' + name + C.josa(name, '을', '를') + ' 뺐어요.' });
    return hit.length;
  }

  function eatRecipes() { return C.filterAvoided(allRecipes(), state.settings.avoid, D.SYNONYMS); }
  /** 말로 '두부 빼고'라고 한 재료가 든 요리인지. '고기'는 고기 요리 전체 */
  function hasAny(r, names) {
    return (names || []).some(function (n) { return /^(고기|육류)$/.test(n) ? C.recipeTastes(r).indexOf('meat') >= 0 : C.recipeAvoided(r, [n], D.SYNONYMS); });
  }
  /** 식단용 요리: '두부 빼고 식단 짜 줘' 뒤에는 요리를 바꿔도 두부가 안 나와요(다음에 식단을 새로 짤 때까지). */
  function planRecipes() { return okRecipes().filter(function (r) { return !hasAny(r, ui.planWithout); }); }
  function okRecipes() { return eatRecipes().filter(function (r) { return !isHidden(r.name); }); }
  /** 추천에서 뺀 요리(내 취향이 아닌 요리). 검색하거나 이름을 말하면 그대로 볼 수 있어요. */
  function isHidden(name) { return (state.settings.hides || []).indexOf(name) >= 0; }
  function setHidden(name, on) {
    var toast = { msg: '' };
    commit(function () {
      var h = (state.settings.hides || []).filter(function (x) { return x !== name; });
      if (on) { h.unshift(name); state.settings.favs = (state.settings.favs || []).filter(function (x) { return x !== name; }); }
      state.settings.hides = h.slice(0, 100);
      var swapped = on ? swapAvoidedPlanDays() : 0;
      toast.msg = on ? '🙈 ' + name + C.josa(name, '은', '는') + ' 이제 추천하지 않을게요.' + (swapped ? ' 식단 ' + swapped + '끼도 바꿨어요.' : '') : name + C.josa(name, '을', '를') + ' 다시 추천할게요.';
      if (!on && ui.recipeFilter === 'hide' && !h.length) ui.recipeFilter = 'all';
    }, toast);
  }

  function findRecipe(key) {
    // 레시피는 없고 재료만 아는 요리: 'dish:김밥'
    if (/^dish:/.test(key || '')) {
      var dl = D.DISH_PARTS.filter(function (l) { return l.split('|')[0] === key.slice(5); })[0];
      // 재료만 알던 요리에 만드는 법이 생기면(잡채·멸치볶음…) 예전 기록도 그 요리로 이어 줘요.
      if (!dl) {
        var made = D.RECIPES.filter(function (r) { return r.name === key.slice(5); })[0], food = made ? null : C.menuFood(key.slice(5), D.PRESETS);
        // '두부부침'처럼 레시피가 없어도 이름에 재료가 있으면 그 재료는 챙겨요.
        return made || (food ? { id: key, name: key.slice(5), minutes: 0, ingredients: [food], seasonings: [], steps: [] } : null);
      }
      return { id: key, name: key.slice(5), minutes: 0, ingredients: dl.split('|')[1].split(','), seasonings: [], steps: [] };
    }
    var list = allRecipes().concat(ui.chef.results);
    for (var i = 0; i < list.length; i++) if (list[i].id === key) return list[i];
    return null;
  }

  /** 식단 한 칸의 요리. 직접 적은 메뉴도 재료를 아는 요리면 돌려줘요. 사 먹기로 한 칸(out)은 빼요 */
  function dayRecipe(d) {
    if (!d) return null;
    if (d.recipeId) return findRecipe(d.recipeId);
    if (!d.label || d.out === d.label) return null;
    var own = allRecipes().filter(function (r) { return C.normalize(r.name) === C.normalize(d.label); })[0];
    if (own) return own;
    var dn = C.dishByName(d.label, D.DISH_PARTS);
    return findRecipe('dish:' + (dn || d.label));
  }
  /** 식단을 지금 냉장고로 따라가 본 결과(지난 날은 빼고) */
  function planSim(plan) {
    var extra = [];
    var days = plan.days.map(function (d) {
      if (d.date < today) return { date: d.date, recipeId: null };
      if (d.recipeId || !d.label) return d;
      var r = dayRecipe(d);
      if (!r) return d;
      if (/^dish:/.test(r.id) && !extra.some(function (x) { return x.id === r.id; })) extra.push(r);
      return Object.assign({}, d, { recipeId: r.id });
    });
    return C.simulatePlan(allRecipes().concat(extra), state.items, days, soonDays(), D.SYNONYMS, planUse);
  }
  /** 식단의 요리 하나가 이 재료를 얼마나 쓰나(냉장고 단위, 고른 인분만큼). 모르면 null */
  function planUse(r, ingredient, it, full) {
    return r.steps && r.steps.length ? C.cookNeed(ingredient, C.dishAmount(r, ingredient, servings() / 2, D), it, D.PACK_SIZE, full) : null;
  }

  // 그림문자를 제 칸보다 크게 그리는 기기(아이폰·맥)에서는 뒤 글자와의 틈을 더 넓혀요. 처음 한 번만 재요.
  var airGap = null;
  function airy(html) {
    if (airGap === null) {
      airGap = '\u2002';
      try {
        var sp = document.createElement('span');
        sp.style.cssText = 'position:absolute;visibility:hidden;font-size:14px;letter-spacing:0';
        sp.textContent = '🥬';
        document.body.appendChild(sp);
        var ff = getComputedStyle(sp).fontFamily, cx = document.createElement('canvas').getContext('2d');
        cx.font = '14px ' + ff;
        airGap = C.emojiGap(cx.measureText('🥬').actualBoundingBoxRight, sp.getBoundingClientRect().width, 14);
        sp.remove();
      } catch (e) { /* 못 재면 기본 틈 */ }
    }
    return C.airyEmoji(html, airGap);
  }

  function emptyState() { return C.normalizeState({ settings: state.settings, fridges: state.fridges }); }
  /** 예시만 걷어 내고, 예시를 보면서 직접 넣은 것은 남겨요. */
  function dropSample() { return C.ownFromSample(state, C.normalizeState(D.sampleState(today, C))); }

  function icon(name) {
    return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + ICON_PATHS[name] + '</svg>';
  }

  /* ---------- 상태 변경 + 되돌리기 ---------- */

  /**
   * 상태를 바꾸고 저장한 뒤 다시 그립니다. 토스트를 주면 '되돌리기'를 함께 띄웁니다.
   */
  // 되돌리기는 최근 10번까지 차례로 할 수 있어요.
  var undoStack = [];
  function pushUndo(before, msg) {
    undoStack.push({ before: before, msg: String(msg || '').replace(/^🎙️\s*/, '') });
    if (undoStack.length > 10) undoStack.shift();
  }
  function undoLast(entry) {
    // 토스트의 버튼이 가리키는 일이 맨 위가 아니면(그 뒤에 다른 일을 했으면) 그 일 전으로 돌아가요.
    var e = entry && undoStack.indexOf(entry) >= 0 ? entry : undoStack[undoStack.length - 1];
    if (!e) { showToast('되돌릴 일이 없어요.'); return false; }
    undoStack = undoStack.slice(0, undoStack.indexOf(e));
    var keepVoice = state.voice, trail = C.joinTrail(state.trail, JSON.parse(e.before).trail); state = JSON.parse(e.before); state.voice = keepVoice; if (trail.length) state.trail = trail; persist(); render();
    var more = undoStack.length ? [{ label: '하나 더 되돌리기', run: function () { undoLast(); } }] : [];
    showToast('되돌렸어요' + (e.msg ? ': ' + e.msg.slice(0, 40) : '.'), more);
    return true;
  }

  function commit(mutator, toast) {
    var before = JSON.stringify(state), logs = state.history.length + state.cooked.length;
    var entry = null;
    if (toast) { pushUndo(before, toast.msg); entry = undoStack[undoStack.length - 1]; }
    mutator();
    if (toast && ui.logDay && state.history.length + state.cooked.length > logs) toast.msg += ' 📅 ' + pastWord(ui.logDay) + ' 날짜로 적었어요.';
    if (toast && ui.boughtDay) toast.msg += ' 📅 산 날은 ' + pastWord(ui.boughtDay) + '로 적었어요.';
    ui.boughtDay = null;
    persist();
    render();
    if (toast && ui.voiceBatch) { ui.voiceBatch.push(toast.msg.replace(/^🎙️\s*/, '')); return; }
    var nb = checkBadges();
    if (nb) toast = { msg: (toast ? toast.msg + ' ' : '') + '🏅 새 배지: ' + nb.emoji + ' ' + nb.name + '!', extra: toast && toast.extra };
    if (nb) celebrate(nb.emoji);
    if (toast) speakOut(toast.msg);
    if (toast) {
      var actions = [{ label: '되돌리기', run: function () { undoLast(entry); } }];
      showToast(toast.msg, actions.concat(toast.extra || []));
    }
  }

  /** 지난 날을 부르는 말: 어제·그저께·12월 25일 */
  function pastWord(iso) {
    return iso === C.addDays(today, -1) ? '어제' : iso === C.addDays(today, -2) ? '그저께' : Number(iso.slice(5, 7)) + '월 ' + Number(iso.slice(8)) + '일';
  }

  function historyEntry(item, action) {
    var day = ui.logDay || today; // '어제 우유 버렸어' → 어제 기록
    var price = item.unitPrice ? Math.round(item.unitPrice * Number(item.qty || 0)) : null;
    var e = { id: C.uid(), name: item.name, emoji: emojiFor(item), category: item.category, action: action, at: day, ts: Date.now(), price: price || null };
    // 산 지 며칠 만에 다 먹었는지. 얼려 둔 것과 해 먹고 남은 음식은 평소 먹는 속도가 아니라 빼요.
    if (action === 'consumed' && C.isISODate(item.boughtAt) && item.boughtAt <= day && !item.frozenAt && item.location !== 'freezer' && item.source !== C.LEFTOVER) e.days = C.daysBetween(item.boughtAt, day);
    // 기한 3일 안쪽 재료를 먹었으면 '구한 재료'로 적어 둬요(아낀 돈 셈).
    if (action === 'consumed' && item.expiresAt) {
      var left = C.daysLeft(item, day);
      if (left !== null && left <= 3) e.rescued = true;
    }
    return e;
  }

  /** 일부만 버린 것도 버린 만큼 기록해요('계란 3개 버렸어' → 계란 3개·버린 값은 3개어치). 일부만 먹은 건 지금처럼 적지 않아요. */
  function partWaste(item, use, action) {
    if (action !== 'wasted' || !(use > 0)) return;
    var e = historyEntry(Object.assign({}, item, { qty: use }), 'wasted');
    e.amount = C.formatQty(use, item.unit);
    var part = Math.round(use / Number(item.qty) * 100) / 100;
    if (part > 0 && part < 1) e.part = part; // 버린 비율에는 버린 만큼만 넣어요
    state.history.push(e);
  }

  /** 우유·고기·두부처럼 실온에 두면 안 되는 재료인지 */
  function mustChill(x) {
    var pr = C.itemPreset(x.name, D.PRESETS, x);
    return !!pr && x.location !== 'pantry' && /^(육류|해산물|유제품|달걀·두부|반찬·김치)$/.test(pr.category) && !/계란|달걀/.test(x.name);
  }

  /** 자리를 옮기면 바뀌는 것(자리와 기한) */
  function moveChange(x, to) {
    var ex = x.expiresAt, on = (typeof ui !== 'undefined' && ui.logDay) || today; // '이틀 전에 얼렸어' → 그날 얼린 것으로
    // 기한이 이미 지난 것은 얼려도 기한을 늘리지 않아요(먹기 전에 확인하도록).
    if (to === 'freezer' && ex && ex < on) return { location: to, expiresAt: ex, frozenAt: on, thawTo: ex };
    if (to === 'freezer') { var pz = C.itemPreset(x.name, D.PRESETS, x), fx = C.addDays(on, pz ? C.presetShelfDays(pz, 'freezer') : 30); return { location: to, expiresAt: ex && ex > fx ? ex : fx, frozenAt: on, thawTo: ex || undefined }; }
    // 오늘 얼렸다가 바로 꺼낸 것은 얼린 게 아니니 원래 기한으로 돌려요.
    var undone = x.location === 'freezer' && x.frozenAt === today && !!x.thawTo;
    if (undone) ex = x.thawTo;
    // 얼린 걸 냉장으로 꺼내면(해동) 이틀 안에 먹도록 기한을 당겨요.
    if (!undone && x.location === 'freezer' && to === 'fridge') { var lim = C.addDays(today, 2); if (!ex || ex > lim) ex = lim; }
    // 냉장 보관해야 하는 걸 실온에 두면 오늘 안에 먹도록 기한을 당겨요.
    if (to === 'pantry' && mustChill(x) && (!ex || ex > today)) ex = today;
    return { location: to, expiresAt: ex, frozenAt: undefined, thawTo: undefined }; // 빈 글자로 두면 다른 기기와 맞출 때 고친 것으로 보여요
  }

  function canFreeze(item) {
    if (!item || item.location === 'freezer') return false;
    var p = C.itemPreset(item.name, D.PRESETS, item);
    return !(p && D.NO_FREEZE.indexOf(p.name) >= 0);
  }

  /** '7개예요'·'2팩이에요'·'100g이에요' */
  function isQty(q) { return q + (/[a-zA-Z]$/.test(q) ? '이에요.' : C.josa(q, '이에요.', '예요.')); }

  /** 말한 양만 옮길 때 몇 개를 옮길지: { all } | { use } | { ask } */
  /** 말한 양을 다시 말로: { amount: 2, unit: '개' } → ' 2개' */
  function partSay(p) {
    if (!p) return '';
    var s = p.half ? '반' : p.frac ? p.say : p.amount === 0.5 ? '반 ' + p.unit : p.amount + (p.unit || '개');
    return ' ' + s + (p.keep ? '만 남기고' : '');
  }

  function partOf(item, part) {
    var qty = Number(item.qty) || 0, iu = item.unit === '봉지' ? '봉' : item.unit || '';
    if (!part) return { all: true };
    if (part.half) return { use: Math.round(qty / 2 * 100) / 100 };
    if (part.frac) { var fu = Math.round(qty * (part.keep ? 1 - part.frac : part.frac) * 100) / 100; return { use: /^(g|ml)$/.test(iu) ? Math.round(fu) : fu }; }
    var pu = part.unit === '봉지' ? '봉' : part.unit, n = part.amount, weigh = /^(g|kg|ml|l|L)$/.test(iu);
    if (pu === 'kg' && iu === 'g') { n *= 1000; pu = 'g'; } else if (pu === 'g' && iu === 'kg') { n /= 1000; pu = 'kg'; }
    if (pu !== iu && (weigh || (pu && pu !== '개'))) return { ask: true };
    if (part.keep) return n >= qty ? { ask: true } : { use: Math.round((qty - n) * 100) / 100 }; // '100g만 남기고 얼렸어'
    return n >= qty ? { all: true } : { use: n };
  }

  /** 옮길 재료들을 바꾼 새 목록. moves: [{ x, use(없으면 전부), change }] — 일부만 옮기면 두 줄로 나눠요. */
  function movedItems(moves) {
    var out = [];
    state.items.forEach(function (x) {
      var m = moves.filter(function (k) { return k.x.id === x.id; })[0];
      if (!m) { out.push(x); return; }
      if (!m.use) { out.push(Object.assign({}, x, m.change)); return; }
      out.push(C.applyUse(x, m.use).item);
      out.push(Object.assign({}, x, m.change, { id: C.uid(), qty: m.use }));
    });
    return out;
  }

  /** 말로 옮길 재료와 양을 정해요. 단위가 달라 알 수 없으면 묻고 null. */
  function planMoves(list, cmd, verb) {
    var plan = list.map(function (x) {
      var pn = cmd.parts && Object.keys(cmd.parts).filter(function (n) { return n === x.name || itemsToEdit(n).indexOf(x) >= 0; })[0];
      return { x: x, p: partOf(x, cmd.parts ? (pn ? cmd.parts[pn] : null) : cmd.part) };
    });
    var bad = plan.filter(function (k) { return k.p.ask; })[0];
    if (bad) {
      voiceSay('unknown', esc(bad.x.name) + C.josa(bad.x.name, '은', '는') + ' 지금 ' + isQty(C.formatQty(bad.x.qty, bad.x.unit)) + ' 그 단위로 다시 말해 주세요. 아직 아무것도 옮기지 않았어요. 예: “' + esc(bad.x.name) + ' ' + C.formatQty(/^(g|ml)$/.test(bad.x.unit) ? 100 : 1, bad.x.unit) + ' ' + verb + '”', list.length === 1 ? { buttons: [['voice-try', '반만', bad.x.name + ' 반 ' + verb], ['voice-try', '전부', bad.x.name + ' ' + verb]] } : undefined);
      return null;
    }
    return plan.map(function (k) { return { x: k.x, use: k.p.use || 0 }; });
  }

  function movedNames(moves) {
    return moves.map(function (m) { return m.x.name + (m.use ? ' ' + C.formatQty(m.use, m.x.unit) : ''); }).join(', ');
  }

  /** 얼린 재료를 냉장실로. part를 주면 그만큼만 떼어 옮겨요. */
  function thawItem(id, part) {
    var item = findItem(id);
    if (!item) return;
    var mv = { x: item, use: part && part < Number(item.qty) ? part : 0, change: moveChange(item, 'fridge') }, d = mv.change.expiresAt;
    closeSheet(true);
    commit(function () { state.items = movedItems([mv]); },
      { msg: '❄️ ' + movedNames([mv]) + C.josa(movedNames([mv]), '을', '를') + ' 냉장실로 옮겼어요. ' + (!d ? '' : d < today ? '이미 지난 기한이라 먹기 전에 꼭 확인하세요.' : formatDate(d) + '까지 드세요.') });
  }

  function freezeItem(id, extra, note) {
    var item = findItem(id);
    if (!item) return;
    var to = moveChange(item, 'freezer'), exp = to.expiresAt, past = exp < today;
    var later = !past && (!item.expiresAt || item.expiresAt < exp);
    closeSheet(true);
    commit(function () {
      state.items = state.items.map(function (x) { return x.id === id ? Object.assign({}, x, to) : x; });
    }, { msg: item.name + C.josa(item.name, '을', '를') + ' 냉동실로 옮겼어요.' + (later ? ' 유통기한을 ' + formatDate(exp) + C.josa(formatDate(exp), '으로', '로') + ' 늦췄어요.' : '') + (past ? ' 이미 지난 기한이라 그대로 뒀어요. 먹기 전에 꼭 확인하세요.' : '') + (note || ''), extra: extra });
  }

  // 장볼 이름: '밥'은 그대로 살 수 없으니 '쌀'로 바꿔요(쌀·즉석밥이 있으면 요리에서 이미 '있음'이에요).
  function buyNames(list) {
    var out = [];
    (list || []).forEach(function (x) { var n = x === '밥' ? '쌀' : x; if (out.indexOf(n) < 0) out.push(n); });
    return out;
  }

  function inShoppingList(name) {
    var key = C.canonical(name, D.SYNONYMS), base = C.canonical(shopBase(name) || name, D.SYNONYMS);
    return state.shopping.some(function (s) { if (s.done) return false; var k = C.canonical(s.name, D.SYNONYMS); return k === key || k === base || C.canonical(shopBase(s.name) || s.name, D.SYNONYMS) === base; });
  }
  /** 뜯은 날 적기: 우유·두부처럼 뜯으면 빨리 상하는 건 기한을 당겨요(말·버튼 같이 씀) */
  // 기한 지난 재료를 한 번에 '버림'으로 정리해요(말로 하기·목록 위 칩 같이 써요).
  function sweepExpired(gone, prefix) {
    var gids = gone.map(function (x) { return x.id; });
    commit(function () {
      gone.forEach(function (x) { state.history.push(historyEntry(x, 'wasted')); });
      state.items = state.items.filter(function (x) { return gids.indexOf(x.id) < 0; });
    }, { msg: prefix + '기한 지난 ' + gone.map(function (x) { return x.name; }).join(', ') + C.josa(gone[gone.length - 1].name, '을', '를') + ' 버린 것으로 정리했어요.' });
  }

  function openSweep() {
    var gone = fridgeItems().filter(function (x) { return C.daysLeft(x, today) < 0; })
      .sort(function (a, b) { return C.daysLeft(a, today) - C.daysLeft(b, today); });
    if (!gone.length) { showToast('기한 지난 재료가 없어요.'); return; }
    ui.sheet = { type: 'sweep', ids: gone.map(function (x) { return x.id; }), picks: {}, returnFocus: document.activeElement };
    renderSheet();
  }

  function logEntry(id) { return state.history.filter(function (h) { return h.id === id; })[0]; }

  function renderLogSheet() {
    var s = ui.sheet, h = logEntry(s.id);
    if (!h) return sheetFrame('기록 고치기', '<p>기록이 없어요.</p>', '<span class="spacer"></span><button class="btn btn-primary" data-action="close-sheet">닫기</button>');
    return sheetFrame('기록 고치기', '<div class="log-head"><span class="news-emoji" aria-hidden="true">' + (h.emoji ? foodPic(h.name, h.emoji) : '') + '</span><strong>' + esc(h.name) + '</strong>' + (h.amount ? '<span class="hint">' + esc(h.amount) + '</span>' : '') + '</div>' +
      '<div class="field"><span class="label">어떻게 됐나요' + infoTip('‘아직 있어요’를 고르면 이 기록을 빼고, 냉장고에 다시 넣는 창을 열어요. 기록에는 양이 없어서 양과 기한은 다시 적어야 해요.', '고르는 방법 안내') + '</span><div class="seg sweep-pick log-pick" role="group" aria-label="어떻게 됐나요">' +
      [['consumed', '먹었어요'], ['wasted', '버렸어요'], ['back', '아직 있어요']].map(function (k) {
        return '<button data-action="log-pick" data-value="' + k[0] + '" aria-pressed="' + (s.pick === k[0]) + '">' + k[1] + '</button>';
      }).join('') + '</div></div>' +
      '<div class="field"><label for="log-date">날짜</label><input class="input" type="date" id="log-date" value="' + esc(s.at) + '" max="' + today + '"></div>',
      '<button class="btn btn-ghost btn-danger" data-action="log-del">기록 지우기</button><button class="btn btn-primary" data-action="log-save">저장</button>');
  }

  function renderAteSheet() {
    var s = ui.sheet, rec = allRecipes().filter(function (r) { return r.name === s.name; })[0];
    return sheetFrame(C.dishEmoji(s.name) + ' ' + s.name, '<ul class="news-list ate-list">' + s.rows.map(function (r, i) {
      return '<li class="' + (r.off ? 'is-off' : '') + '"><input class="input ate-date" type="date" data-i="' + i + '" aria-label="해 먹은 날" value="' + esc(r.at) + '" max="' + today + '"' + (r.off ? ' disabled' : '') + '>' +
        '<button class="btn btn-sm' + (r.off ? '' : ' btn-danger') + '" data-action="ate-off" data-i="' + i + '">' + (r.off ? '되살리기' : '빼기') + '</button></li>';
    }).join('') + '</ul>',
      (rec ? '<button class="btn btn-ghost" data-action="voice-recipe" data-value="' + esc(rec.id) + '">만드는 법</button>' : '<button class="btn btn-ghost" data-action="close-sheet">취소</button>') +
      '<button class="btn btn-primary" data-action="ate-save">저장</button>');
  }

  function saveAte() {
    var s = ui.sheet, next = C.fixCooked(state.cooked, s.rows, today), gone = state.cooked.length - next.length;
    var moved = next.some(function (c) { return state.cooked.indexOf(c) < 0; });
    closeSheet(true);
    if (!gone && !moved) { render(); return; }
    commit(function () { state.cooked = next; }, { msg: '✏️ ' + s.name + (moved ? ' 기록을 고쳤어요.' : ' 기록 ' + gone + '개를 뺐어요.') });
  }

  function saveLog(pick) {
    var s = ui.sheet, h = logEntry(s.id);
    if (!h) return closeSheet();
    var next = C.fixLog(h, pick === 'back' ? 'none' : pick, s.at, today), name = h.name;
    var same = next && next.action === h.action && next.at === h.at;
    closeSheet(true);
    if (same) { render(); return; }
    commit(function () {
      state.history = state.history.map(function (x) { return x.id === h.id ? next : x; }).filter(Boolean);
    }, { msg: '✏️ ' + name + ' 기록을 ' + (next ? '고쳤어요.' : '뺐어요.') + (!next && pick === 'consumed' ? ' 일부만 먹은 것은 기록하지 않아요.' : '') });
    if (pick === 'back') openItemSheet(null, { name: name });
  }

  /** 정리 창에 아직 있는 재료와 고른 답(처음엔 '버렸어요') */
  function sweepRows() {
    var s = ui.sheet;
    return s.ids.map(findItem).filter(Boolean).map(function (x) { return { item: x, pick: s.picks[x.id] || 'wasted' }; });
  }

  function sweepLabel() {
    var n = sweepRows().filter(function (r) { return r.pick !== 'keep'; }).length;
    return n ? n + '개 정리하기' : '그대로 두기';
  }

  function renderSweepSheet() {
    var KINDS3 = [['wasted', '버렸어요'], ['consumed', '먹었어요'], ['keep', '있어요']];
    var rows = sweepRows().map(function (r) {
      var x = r.item;
      return '<li class="sweep-item"><span class="news-emoji" aria-hidden="true">' + itemPic(x) + '</span>' +
        '<div class="sweep-name"><strong>' + esc(x.name) + '</strong><span class="hint">' + esc(C.formatQty(x.qty, x.unit)) + ' · <b>' + esc(C.leftText(C.daysLeft(x, today))) + '</b></span></div>' +
        '<div class="seg sweep-pick" role="group" aria-label="' + esc(x.name) + '">' + KINDS3.map(function (k) {
          return '<button data-action="sweep-pick" data-id="' + esc(x.id) + '" data-value="' + k[0] + '" aria-pressed="' + (r.pick === k[0]) + '">' + k[1] + '</button>';
        }).join('') + '</div></li>';
    });
    return sheetFrame('기한 지난 재료 정리', '<p class="datefix-lead">어떻게 됐는지 골라 주세요.' + infoTip('먹은 것과 버린 것을 나눠 적어야 버린 비율이 맞아요. ‘있어요’를 고른 재료는 그대로 둬요.', '고르는 방법 안내') + '</p><ul class="news-list">' + rows.join('') + '</ul>',
      '<button class="btn btn-primary" data-action="sweep-apply">' + sweepLabel() + '</button>');
  }

  function applySweep() {
    var rows = sweepRows(), of = function (k) { return rows.filter(function (r) { return r.pick === k; }).map(function (r) { return r.item; }); };
    var ate = of('consumed'), threw = of('wasted'), gids = ate.concat(threw).map(function (x) { return x.id; });
    closeSheet(true);
    if (!gids.length) return;
    commit(function () {
      ate.forEach(function (x) { state.history.push(historyEntry(x, 'consumed')); });
      threw.forEach(function (x) { state.history.push(historyEntry(x, 'wasted')); });
      state.items = state.items.filter(function (x) { return gids.indexOf(x.id) < 0; });
    }, { msg: '🧹 ' + [ate.length ? '먹은 것 ' + ate.length + '개' : '', threw.length ? '버린 것 ' + threw.length + '개' : ''].filter(Boolean).join(', ') + '로 정리했어요.' });
  }

  // 채소·과일은 '뜯음'이 아니라 '자름'이에요(양파·애호박·수박)
  function openWord(name) { return C.cutDays(name) ? '자름' : '뜯음'; }

  function markOpened(op, on, count, cut) {
    on = on || today;
    // 얼려 둔 건 봉지를 뜯어도 얼어 있어서 기한을 당기지 않아요
    var od = op.location === 'freezer' ? null : cut ? C.cutDays(op.name) : C.openedDays(op.name), oexp = od ? C.addDays(on, od) : null;
    var pull = oexp && (!op.expiresAt || op.expiresAt > oexp);
    // 캔햄·두유처럼 실온에 두던 것도 뜯고 나면 냉장실로
    var chill = od && op.location === 'pantry';
    // 여러 개 중 하나만 뜯었으면 나머지는 새것 그대로 두고 그것만 떼어 적어요
    var part = od ? C.splitOpened(op, count) : null;
    commit(function () {
      var x = state.items.find(function (y) { return y.id === op.id; }); if (!x) return;
      if (part) {
        x.qty = part.rest;
        x = Object.assign({}, x, { id: C.uid(), qty: part.opened, addedAt: Date.now() });
        state.items.push(x);
      }
      x.openedAt = on; if (pull) x.expiresAt = oexp; if (chill) x.location = 'fridge';
    }, { msg: (cut ? '🔪 ' : '🫙 ') + op.name + (part ? ' ' + part.opened + op.unit : '') + (cut ? ' 자른' : ' 뜯은') + ' 날을 ' + (on === today ? '' : formatDate(on) + C.josa(formatDate(on), '으로', '로') + ' ') + '적었어요.' + (pull ? (cut ? ' 자르면 ' : ' 뜯으면 ') + od + '일 안에 먹는 게 좋아서 ' + formatDate(oexp) + '까지로 당겼어요.' : '') + (chill ? ' 자리도 냉장실로 옮겼어요.' : '') + (part ? ' 나머지 ' + part.rest + op.unit + C.josa(op.unit, '은', '는') + ' 그대로예요.' : '') });
  }

  /** 장보기에 있거나 이미 사 둔(산 것) 재료 — 추천에서 빼요. */
  function onShoppingAtAll(name) {
    var key = C.canonical(name, D.SYNONYMS);
    return state.shopping.some(function (s) { return C.canonical(s.name, D.SYNONYMS) === key; });
  }

  /** 하나를 다 먹었어도 같은 재료가 더 있으면 알려 줘요: ' 새 우유가 1팩 더 있어요.' (없으면 '') */
  function moreLeft(item) {
    var same = state.items.filter(function (x) { return x.id !== item.id && x.name === item.name; });
    if (!same.length) return '';
    var one = same.every(function (x) { return x.unit === same[0].unit; });
    var q = one ? C.formatQty(Math.round(same.reduce(function (n, x) { return n + (Number(x.qty) || 0); }, 0) * 100) / 100, same[0].unit) : same.length + '가지';
    return ' 아직 ' + q + C.josa(q, '이', '가') + ' 더 있어요.';
  }
  /** 산 날·얼린 날을 고친 뒤, 그날부터 센 보통 기한으로도 바꿀 수 있게 단추를 붙여요(기한은 저절로 바꾸지 않아요). */
  function expFrom(it, day) {
    var p = it.openedAt ? null : C.itemPreset(it.name, D.PRESETS, it), to = p ? C.addDays(day, C.presetShelfDays(p, it.location, it.name)) : '';
    return !to || to === it.expiresAt ? [] : [{ label: '기한도 ' + C.nearDate(to, today) + '까지로', run: function () { ACTIONS['voice-set-date']({ dataset: { value: it.id + '|' + to } }); } }];
  }
  function addToShoppingAction(name) {
    if (inShoppingList(name)) return [];
    return [{
      label: '장보기에 추가',
      run: function () {
        if (inShoppingList(name)) return;
        state.shopping.unshift({ id: C.uid(), name: name, done: false, addedAt: Date.now() });
        persist();
        render();
        showToast(name + C.josa(name, '을', '를') + ' 장보기 목록에 넣었어요.');
      }
    }];
  }

  // 개수 알림을 정해 둔 재료 중 그 개수 이하로 남았고 장보기에도 없는 것
  function lowStockList() { return C.lowStockList(state.items, state.lowAlerts, D.SYNONYMS, inShoppingList); }

  function renderLowStock() {
    var rows = lowStockList();
    if (!rows.length) return '';
    return '<div class="banner low-stock"><p><span aria-hidden="true">🔔</span> <strong>곧 떨어져요</strong> ' + rows.map(function (r) {
      return esc(r.name) + ' <span class="hint">' + (r.qty > 0 ? esc(C.formatQty(r.qty, r.unit)) : '다 먹음') + '</span>';
    }).join(' · ') + ' ' + infoTip('"계란 3개 남으면 알려줘"처럼 정해 둔 개수 이하로 남은 재료예요. 장보기에 담으면 여기서 사라져요.') + '</p>' +
      '<button class="btn btn-sm" data-action="low-shop-all">장보기에 담기</button></div>';
  }

  /* ---------- 너무 길게 적힌 기한 ---------- */

  // '맞아요'를 누른 재료는 이 기기에서 다시 묻지 않아요.
  var LONG_OK_KEY = 'fridge-keeper/long-ok';
  function longOk() { try { var v = JSON.parse(localStorage.getItem(LONG_OK_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function longRows() { return C.longExpiry(fridgeItems(), D.PRESETS, longOk()); }

  function renderLongExpiry() {
    var rows = longRows();
    if (!rows.length) return '';
    return '<div class="banner low-stock long-exp"><p><span aria-hidden="true">🗓️</span> <strong>기한이 너무 길어요</strong> ' + rows.slice(0, 3).map(function (r) {
      return esc(r.item.name) + ' <span class="hint">' + r.from + '일 → ' + r.days + '일' + '</span>';
    }).join(' · ') + (rows.length > 3 ? ' 외 ' + (rows.length - 3) + '개' : '') + ' ' +
      infoTip('예전에 간장게장을 간장처럼 1년으로 적던 문제가 있었어요. 고치면 산 날부터 다시 세요. 포장에 적힌 날짜라면 그대로 두세요.') + '</p>' +
      '<span class="long-btns"><button class="btn btn-sm" data-action="long-keep">그대로 두기</button><button class="btn btn-sm" data-action="long-fix">고치기</button></span></div>';
  }

  /* ---------- 새로 생긴 기능 ---------- */

  var APP_VERSION = '0.31';
  // 보여 주는 버전은 빌드가 붙인 '?v=0.31.91'에서 읽어요(없으면 APP_VERSION).
  var SHOW_VERSION = (function () {
    try {
      var sc = document.querySelector('script[src*="app.js"]');
      var m = sc && sc.getAttribute('src').match(/[?&]v=([0-9.]+)/);
      return m ? m[1] : APP_VERSION;
    } catch (e) { return APP_VERSION; }
  })();
  var NEWS_KEY = 'fridge-keeper/seen-news';
  // 새 버전마다 맨 위에 더해요. view가 있으면 '가 보기'로 그 화면을 열어요.
  var WHATS_NEW = [
    { emoji: '👩‍🍳', title: '한 단계씩 따라 하기가 커졌어요', text: '만드는 법에서 "한 단계씩 따라 하기"를 누르면 큰 글씨로 보면서 아래 버튼이나 "다음"이라는 말로 넘겨요', view: 'recipes' },
    { emoji: '🍺', title: '자리에 맞는 요리 고르기', text: '"안주 뭐 만들지", "손님상 메뉴", "한 그릇 요리", "재료 두 개로 되는 요리", "10분 요리"처럼 말하면 맞는 요리를 골라 줘요', view: 'fridge' },
    { emoji: '🧩', title: '두 줄로 나뉜 같은 재료를 합쳐요', text: '같은 자리에 기한도 비슷한 재료가 겹치면 냉장고 목록 위에 알려 줘요. "같은 재료 합쳐 줘"라고 말해도 돼요', view: 'fridge' },
    { emoji: '🍟', title: '에어프라이어 요리', text: '파먹기에서 "에어프라이어"를 누르거나 "에어프라이어로 뭐 해 먹지"라고 말하면 닭봉구이·감자튀김·군고구마를 모아 보여 줘요', view: 'recipes' },
    { emoji: '⚡', title: '전자레인지 요리', text: '파먹기에서 "전자레인지"를 누르면 가지찜·치즈감자·배추 고기찜처럼 전자레인지만으로 만드는 요리를 모아 보여 줘요', view: 'recipes' },
    { emoji: '⏩', title: '식단 하루 미루기', text: '갑자기 외식했을 때 식단 아래 "하루 미루기"를 누르거나 "식단 하루 미뤄 줘"라고 말하면 남은 메뉴를 통째로 옮겨요', view: 'plan' },
    { emoji: '🥒', title: '불 없이 만드는 요리', text: '파먹기에서 "불 없이"를 누르거나 "불 쓰기 싫어"라고 말하면 무침·덮밥·스무디만 모아 보여 줘요', view: 'recipes' },
    { emoji: '🍳', title: '재료만 말해도 식단에', text: '"내일 저녁에 두부 넣어 줘"라고 하면 두부 요리를 보여 줘요. 고르면 그 끼니에 들어가요.', action: 'voice-open' },
    { emoji: '🔪', title: '자른 채소·과일도 챙겨요', text: '"수박 잘랐어"라고 말하거나 재료에서 "잘랐어요"를 누르면 기한을 알맞게 당겨요', view: 'fridge' },
    { emoji: '🍽️', title: '식단이 덜 물려요', text: '된장국 다음에 된장찌개처럼 비슷한 요리가 연달아 나오지 않게 짜요', view: 'plan' },
    { emoji: '📅', title: '예전에 적힌 기한도 살펴봐요', text: '농어·대구처럼 7일로 잘못 적힌 재료가 있으면 냉장고 탭에 기한 확인 버튼이 떠요', view: 'fridge' },
    { emoji: '🐟', title: '생선 기한을 짧게 잡아요', text: '대구·농어·전어·안심처럼 처음 보는 재료로 7일이 적히던 것을 알맞은 기한으로 고쳤어요', view: 'fridge' },
    { emoji: '🍣', title: '초밥은 초밥으로', text: '초밥이 김밥으로 들어가던 것을 고치고, 찐빵·브라우니·핫바처럼 21가지를 더했어요', view: 'fridge' },
    { emoji: '🗑️', title: '버리는 법도 물어보세요', text: '“계란 껍질 어떻게 버려”라고 물으면 어디에 버리는지 알려 드려요', action: 'voice-open' },
    { emoji: '🥚', title: '다른 이름으로 불러도 알아들어요', text: '계란으로 적혀 있어도 “달걀 다 먹었어”, 대파도 “파 얼마나 있어”라고 말해 보세요', action: 'voice-open' },
    { emoji: '🧊', title: '있던 재료는 옮기기로 적어요', text: '“우유 냉동실에 넣었어”라고 하면 하나 더 넣지 않고 얼린 것으로 적어요. 새로 샀으면 버튼만 누르세요', action: 'voice-open' },
    { emoji: '🏷️', title: '잘못 들어간 이름을 찾아 드려요', text: '“급하게 우유”처럼 꾸밈말까지 이름이 된 재료가 있으면 냉장고 탭에 이름 정리 버튼이 떠요', view: 'fridge' },
    { emoji: '💬', title: '까닭까지 말해도 알아들어요', text: '“맛없어서 우유 버렸지 뭐야”, “까먹지 말고 딸기 사야 해”처럼 평소 말투로 말해 보세요', action: 'voice-open' },
    { emoji: '🛍️', title: '사 온 말을 편하게 해도 돼요', text: '“싸길래 딸기 두 팩 샀어”, “퇴근길에 마트 들러서 두부 사 왔어”라고 해도 딸기와 두부만 넣어요', action: 'voice-open' },
    { emoji: '📦', title: '자리를 옮긴 말을 알아들어요', text: '이미 있는 사과를 “냉장고에 넣어 뒀어”라고 하면 하나 더 넣지 않고 자리만 옮겨요', action: 'voice-open' },
    { emoji: '🥘', title: '요리에 넣은 재료를 말해 보세요', text: '“카레에 감자 두 개 넣었어”라고 하면 감자만 두 개 줄여요. “반 컵 마셨어”에 한 통의 반이 줄던 것도 고쳤어요', action: 'voice-open' },
    { emoji: '🍳', title: '요리 고르는 말을 더 잘 알아들어요', text: '“장 안 보고 해 먹을 거”, “계란 빼고 두부로 뭐 해 먹지”, “애들이 좋아하는 거 뭐 있어”처럼 말해 보세요', action: 'voice-open' },
    { emoji: '💬', title: '큰 글씨에서도 설명이 잘 보여요', text: '글씨 크게를 켰을 때 ⓘ 설명이 화면 밖으로 나가던 것을 고쳤어요', view: 'fridge' },
    { emoji: '🍙', title: '집밥 요리 20가지가 늘었어요', text: '김밥, 김치전, 찜닭, 계란장, 감바스 만드는 법을 볼 수 있어요', view: 'recipes' },
    { emoji: '🔧', title: '틀린 건 말로 고쳐요', text: '"우유 날짜 틀렸어", "우유 실제로는 하나야"라고 말하면 바로 고칠 수 있어요', action: 'voice-open' },
    { emoji: '🧾', title: '취소한 상품은 냉장고에 안 넣어요', text: '주문내역을 붙여 넣으면 취소·반품한 상품은 빼고, 산 날짜와 값을 더 정확히 읽어요.', view: 'fridge' },
    { emoji: '✍️', title: '적던 글이 지워지지 않아요', text: '식구가 냉장고를 바꿔도 쓰고 있던 글과 커서가 그대로 있어요', view: 'fridge' },
    { emoji: '🗣️', title: '둘러말해도 알아들어요', text: '"내일 손님 와서 갈비찜 할 거야", "계란이 너무 많아", "뭐 사지"라고 편하게 말해 보세요', action: 'voice-open' },
    { emoji: '✏️', title: '잘못 적은 기록 고치기', text: '기록 탭에서 먹은·버린 재료나 해 먹은 요리를 누르세요', view: 'stats' },
    { emoji: '🔌', title: '정전·반려동물도 물어보세요', text: '“정전됐어”, “강아지한테 포도 줘도 돼?”라고 말하면 조심할 점을 알려 줘요.', view: 'fridge' },
    { emoji: '📦', title: '묶음으로 산 개수도 그대로', text: '햇반 12개 묶음을 가져오면 12개로 들어가요. 밀키트는 요리 이름까지 남아요.', view: 'fridge' },
    { emoji: '🧹', title: '기한 지난 재료, 먹은 것과 버린 것을 나눠요', text: '‘한 번에 정리’를 누르면 재료마다 버렸는지 먹었는지 고를 수 있어요', view: 'fridge' },
    { emoji: '🔢', title: '점검하면서 남은 양도 맞춰요', text: '냉장고 점검에서 −, +로 남은 양을 바로 고칠 수 있어요', view: 'fridge' },
    { emoji: '🧳', title: '집을 비울 때 알려 주세요', text: '식단의 ‘집 비우기’를 누르거나 “내일부터 일요일까지 여행 가”라고 하면, 그사이 기한이 끝나는 재료를 알려 줘요', view: 'plan' },
    { emoji: '👀', title: '장 볼 때 고르는 법', text: '장보기에서 "고르는 법"을 누르면 살 것들의 고르는 요령만 모아 보여 줘요. "수박 고르는 법"이라고 말해도 돼요', view: 'shopping' },
    { emoji: '🏠', title: '장보기에서 집에 있는 양이 보여요', text: '적은 재료가 냉장고에 있으면 이름 아래에 남은 양이 나와요. 두 번 사지 않게요.', view: 'shopping' },
    { emoji: '🗑️', title: '자주 버린 재료를 장보기에서 알려 드려요', text: '두 달 동안 두 번 넘게 버린 재료에 표시가 붙어요. 누르면 오래 두는 법이 나와요.', view: 'shopping' },
    { emoji: '⚖️', title: '식단과 장보기가 쓸 만큼만 세요', text: '대파 한 단이면 여러 끼에 나눠 쓰는 걸로 쳐요. 장보기에도 식단에서 쓸 양을 더해서 적어 드려요.', view: 'plan' },
    { emoji: '🍳', title: '요리하면 쓴 만큼만 줄어요', text: '프렌치토스트를 해 먹어도 식빵 한 봉이 다 없어지지 않아요. 레시피 양만큼 골라 두고, “조금 씀”도 고를 수 있어요.', view: 'recipes' },
    { emoji: '🛒', title: '여러 개를 한꺼번에 적어요', text: '장보기에도, 재료 넣기에도 “계란 한 판, 두부”처럼 이어 적거나 메모장 목록을 붙여 넣으면 하나씩 나눠 담아요.', view: 'shopping' },
    { emoji: '✨', title: '이름만 쳐도 기한이 채워져요', text: '재료를 넣을 때 이름만 치면 위치·단위·유통기한을 알아서 채워요. 직접 고른 값은 바꾸지 않아요.' },
    { emoji: '🧾', title: '구매내역 확인이 한눈에', text: '가져온 재료가 한 줄씩 나와요. 틀린 줄만 눌러서 고치면 돼요.' },
    { emoji: '🏷️', title: '지금 값, 비싼 걸까?', text: '장보기에 지난번 값이 보여요. “두부 2500원인데 비싼 거야?”라고 물어도 돼요.', view: 'shopping' },
    { emoji: '💸', title: '지난번에 얼마였지?', text: '“당근 얼마였어”라고 물으면 언제 얼마에 샀는지 알려 줘요. 다 먹은 재료도 돼요.', action: 'voice-open' },
    { emoji: '🍽️', title: '"내일 저녁 외식이야"라고 말해 보세요', text: '식단에 외식으로 적고 그날 재료는 장보기에서 빼요', action: 'voice-open' },
    { emoji: '🫙', title: '하나만 뜯으면 하나만 줄어요', text: '우유 2팩 중 1팩을 뜯었다고 하면 뜯은 것만 기한을 당겨요', action: 'voice-open' },
    { emoji: '🥫', title: '스팸은 이제 실온에 넣어요', text: '스팸·훈제오리·다진마늘의 기한을 저마다 맞게 고쳤어요', view: 'fridge' },
    { emoji: '🏷️', title: '산 이름 그대로 적어요', text: '삼겹살은 삼겹살로, 콜라는 콜라로. 요리 추천도 그대로 이어져요', view: 'fridge' },
    { emoji: '📅', title: '날짜로 식단 말하기', text: "'1월 1일에 떡국 먹자'처럼 날짜나 '새해에', '사흘 뒤에'로 말해도 그날 식단에 넣어요.", action: 'voice-open' },
    { emoji: '📅', title: '오늘 저녁만 식단에 넣기', text: '일주일치를 짜지 않아도, 지금 재료로 만들 요리를 눌러 한 끼만 넣을 수 있어요', view: 'plan' },
    { emoji: '🛒', title: '추천받은 요리, 없는 재료만 담기', text: '"오늘 뭐 먹지"라고 묻고 이어서 "없는 거 담아 줘"라고 말하면 돼요', action: 'voice-open' },
    { emoji: '😋', title: '"두부 먹어야 돼"라고 말해 보세요', text: '"먹자", "버리기 아까워", "쓸 일이 없어"라고 해도 그 재료로 해 먹을 요리를 골라 줘요', action: 'voice-open' },
    { emoji: '🛟', title: '이상한 이름은 넣기 전에 물어봐요', text: '말을 잘못 알아들어도 엉뚱한 재료가 냉장고에 들어가지 않아요', view: 'fridge' },
    { emoji: '🧑‍🍳', title: '요리에 넣어도 되는지 물어보세요', text: '"김치찌개에 두부 넣을까", "뭐 들어가"라고 물으면 레시피와 냉장고를 보고 답해요', action: 'voice-open' },
    { emoji: '☕', title: '"넣었어"를 더 똑똑하게 알아들어요', text: '"커피에 우유 넣었어"는 쓴 걸로 적고, "김치찌개에 두부 넣을까"는 레시피를 보여 줘요', action: 'voice-open' },
    { emoji: '🍲', title: '요리에 더 넣은 재료도 챙겨요', text: '"시금치 넣고 김치찌개 끓였어"라고 하면 쓴 재료 창에 시금치도 나와요', action: 'voice-open' },
    { emoji: '🥣', title: '함께 먹은 재료를 모두 알아들어요', text: '"시리얼 우유에 말아 먹었어", "양파 넣고 계란 볶아 먹었어"처럼 말하면 둘 다 적어요', action: 'voice-open' },
    { emoji: '🤔', title: '되물으면 기록을 찾아 줘요', text: '"우유 먹었다고 했지", "두부 버렸다고 했나"처럼 물으면 적어 둔 기록을 알려 줘요', action: 'voice-open' },
    { emoji: '🎙️', title: '가계부를 말로 고쳐요', text: '지출을 적은 뒤 "아니 3만원이야", "어제 쓴 거야"라고 말해 보세요', view: 'stats' },
    { emoji: '✏️', title: '가계부를 고칠 수 있어요', text: '지출 이름을 누르면 이름·금액·날짜를 고쳐요', view: 'stats' },
    { emoji: '🛒', title: '장 본 돈을 더 편하게 말해요', text: '"장 5만원 봤어", "지난주에 장 5만원 봤어"처럼 말하면 가계부에 적어요', view: 'stats' },
    { emoji: '🧩', title: '"나머지"를 알아들어요', text: '"두부 반 모 쓰고 남은 거 얼렸어", "나머지는 다 버렸어"처럼 말해도 돼요', view: 'fridge' },
    { emoji: '⚖️', title: '일부만 버리면 그만큼만 세요', text: '계란 8개 중 2개를 버리면 버린 비율에 4분의 1만 들어가요', view: 'stats' },
    { emoji: '🍰', title: '남은 양을 읽기 쉽게 보여 줘요', text: '"0.25봉" 대신 "4분의 1봉", "133.33g" 대신 "133g"으로 보여요', view: 'fridge' },
    { emoji: '🍽️', title: '일부만 먹거나 버릴 수 있어요', text: '재료를 누르고 "일부만"을 고르면 양을 정해서 먹음·버림으로 적어요', view: 'fridge' },
    { emoji: '🗑️', title: '일부만 버린 것도 기록해요', text: '"계란 세 개 버렸어"라고 하면 기록 탭에 버린 양이 남고, 산 값을 적어 뒀으면 그만큼 버린 값도 세요', view: 'stats' },
    { emoji: '🥚', title: '"빼고 다"를 알아들어요', text: '"계란 세 개 빼고 다 얼렸어"는 세 개만 두고 옮겨요. "유통기한 지난 거 다 버렸어"라고 하면 지난 재료를 한 번에 치워요', view: 'fridge' },
    { emoji: '🧊', title: '조금만 얼려도 그만큼만 옮겨요', text: '"식빵 두 쪽 얼렸어"가 한 봉지를 통째로 옮기지 않아요. "식빵 네 쪽 샀어"는 4쪽으로 적어요', view: 'fridge' },
    { emoji: '🍽️', title: '남은 양을 편하게 말해요', text: '"식빵 네 쪽 남았어", "우유 두 잔 남았어"를 알아들어요. 얼마나 남았는지 물으면 "네 쪽"이라고만 답해도 돼요', view: 'fridge' },
    { emoji: '🍞', title: '조금 먹은 걸 다 먹은 걸로 적지 않아요', text: '"식빵 두 쪽 먹었어"는 남은 양을 묻고, "간장 한 큰술 썼어"는 그대로 둬요. "계란 한 줄"은 10개로 넣어요', view: 'fridge' },
    { emoji: '🍓', title: '상품 이름을 하나로 알아들어요', text: '"딸기 우유 샀어", "마늘 장아찌 샀어"를 두 재료로 나누지 않아요. 여러 재료를 늘어놓으면 따로 넣어요', view: 'fridge' },
    { emoji: '🍽️', title: '지난 끼니는 빼고 짜요', text: '오후에 식단을 짜면 오늘 아침은 건너뛰고 다음 끼니부터 채워요. 첫 화면도 다가오는 끼니를 보여 줘요', view: 'plan' },
    { emoji: '🫙', title: '안 뜯었다고 바로잡을 수 있어요', text: '"우유 뜯은 거 아니야"라고 하면 뜯은 표시를 지워요. "우유 누가 뜯었어?"는 묻는 말로 알아들어요', view: 'fridge' },
    { emoji: '🗣️', title: '이어 말해도 따로 알아들어요', text: '"우유 뜯고 계란은 버렸어", "계란 먹었는데 우유는 언제까지야"처럼 말해도 다른 재료를 건드리지 않아요', view: 'fridge' },
    { emoji: '🛒', title: '산 것과 버린 것을 따로 들어요', text: '"어제 우유 사고 계란은 버렸어"를 제대로 알아들어요. "지난주에 우유 3000원에 샀어"도 언제쯤인지 물어봐요', view: 'fridge' },
    { emoji: '↩️', title: '되돌리기가 잘 보여요', text: '어두운 화면에서 알림의 되돌리기 글자를 밝게 바꿨어요. 빈 냉장고에서 재료를 고르면 넣기 버튼도 바로 보여요', view: 'fridge' },
    { emoji: '🗓️', title: '언제 샀는지 물어봐요', text: '"지난주에 우유 샀어"라고 하면 언제쯤인지 골라서 기한을 맞춰요. "2주 전에 쌀 샀어"도 알아들어요', view: 'fridge' },
    { emoji: '🫙', title: '뜯은 날도 말한 날짜로', text: '"3일 전에 우유 뜯었어"라고 하면 그날부터 기한을 세요. "지난주에"처럼 모를 때는 며칠인지 물어봐요', view: 'fridge' },
    { emoji: '📆', title: '지난 지출도 날짜대로', text: '"12월 31일에 마트 5000원 썼어", "3일 전에 배달 18000원 썼어"처럼 말하면 그날 가계부에 적어요', view: 'stats' },
    { emoji: '🔎', title: '큰 글씨에서도 반듯하게', text: '휴대폰 글씨를 아주 크게 써도 날짜, 검색 칸, 장보기 이름이 겹치거나 잘리지 않아요', view: 'fridge' },
    { emoji: '🛡️', title: '안전 답을 더 정확하게', text: '익히는 온도, 싹 난 감자, 곰팡이, 다시 얼리기 답을 공식 안내와 견주어 바로잡았어요', view: 'fridge' },
    { emoji: '🤔', title: '먹어도 되는지 물어보세요', text: '"감자 싹 났는데 먹어도 돼", "우유 상했는지 어떻게 알아", "돼지고기 해동 어떻게 해"처럼 물어보면 돼요', view: 'fridge' },
    { emoji: '🥚', title: '삶고 데치는 법도 물어보세요', text: '"계란 삶는 법", "시금치 데치는 법", "고구마 에어프라이어 몇 분". 답 아래 버튼으로 타이머도 바로 켜요', view: 'fridge' },
    { emoji: '🔪', title: '손질법도 물어보세요', text: '"고등어 손질법", "딸기 어떻게 씻어", "닭고기 씻어야 돼". 재료를 눌러 꿀팁을 펼쳐도 보여요', view: 'fridge' },
    { emoji: '🥗', title: '참치 김밥은 한 가지 음식', text: '"참치 김밥 샀어"를 참치와 김밥으로 나누지 않아요. 고추장불고기나 계란후라이를 요리 재료(고추장, 계란)로 세던 것도 고쳤어요', view: 'fridge' },
    { emoji: '🧾', title: '가져온 상품도 제 이름, 제 기한', text: '주문내역의 고추장불고기가 고추장으로, 딸기맛 웨하스가 딸기로 들어가던 것을 고쳤어요. 감자빵, 단팥빵도 이름 그대로 적어요', view: 'fridge' },
    { emoji: '🥔', title: '산 음식은 말한 이름 그대로', text: '"감자빵 샀어"가 감자전으로, "고추장불고기 샀어"가 고추장으로 들어가던 것을 고쳤어요. 기한도 그 음식에 맞춰요', view: 'fridge' },
    { emoji: '🍳', title: '요리 기한을 짧게', text: '계란후라이나 크림파스타에 재료의 긴 기한이 붙던 것을 고쳤어요. 예전에 넣은 요리도 목록 위 "기한을 다시 볼 재료"에서 고칠 수 있어요', view: 'fridge' },
    { emoji: '💡', title: '모든 재료에 보관 꿀팁', text: '재료를 누르면 어디에 두고 며칠쯤 가는지 보여요. 이름만 닮은 다른 재료의 팁이 나오던 것도 고쳤어요', view: 'fridge' },
    { emoji: '🧺', title: '보관법을 말로 물어보세요', text: '"배추 보관법", "감자 냉장고에 넣어도 돼", "딸기 얼려도 돼". 냉장고에 없는 재료도 알려 드려요', view: 'fridge' },
    { emoji: '🌿', title: '덜 흔한 재료도 똑같이', text: '"우엉 싫어", "비트로 뭐 해 먹지", "쥐포 얼려도 돼"처럼 덜 흔한 재료도 흔한 재료처럼 알아들어요', view: 'fridge' },
    { emoji: '🏷️', title: '이상한 이름 한 번에 정리', text: '"두부 식단에"처럼 잘못 들어간 이름이 있으면 냉장고 목록 위에서 알려 드려요. 골라서 고칠 수 있어요', view: 'fridge' },
    { emoji: '🧹', title: '이상한 이름이 덜 생겨요', text: '"두부 식단에 넣어 줘", "배추 야채칸에 넣어 줘"처럼 말해도 재료 이름만 깔끔하게 알아들어요', view: 'fridge' },
    { emoji: '📥', title: '없는 재료는 바로 넣을 수 있어요', text: '"배추 두 개 남았어"라고 했는데 냉장고에 없으면, 개수와 기한까지 넣는 버튼을 보여 드려요', view: 'fridge' },
    { emoji: '🍐', title: '배추를 옮겨도 배는 그대로', text: '이름이 겹치는 다른 재료를 헷갈리지 않아요. 배와 배추, 무와 무화과, 멸치와 멸치액젓', view: 'fridge' },
    { emoji: '👂', title: '비슷한 이름을 헷갈리지 않아요', text: '우엉을 우유로, 들기름을 참기름으로 잘못 적지 않아요. "월남쌈피 있어?"처럼 덜 흔한 재료도 답해 드려요', view: 'fridge' },
    { emoji: '👩‍🍳', title: '새 레시피 12가지', text: '제육덮밥·수육·닭갈비·감자채볶음·콩나물밥처럼 자주 해 먹는 요리에 만드는 법이 생겼어요', view: 'recipes' },
    { emoji: '🍲', title: '적어 둔 메뉴도 재료 챙기기', text: '식단에 감자탕·찜닭을 적으면 없는 재료를 보여 주고 장보기에 함께 담아요', view: 'plan' },
    { emoji: '🔎', title: '파먹기에서 더 많은 요리 찾기', text: '찜닭·감자탕처럼 레시피가 없던 요리도 검색하면 재료와 없는 것을 보여 드려요', view: 'recipes' },
    { emoji: '🍱', title: '도시락과 간단한 한 끼', text: '"내일 도시락 뭐 싸지", "내일 아침은 간단하게"라고 하면 어울리는 요리를 골라 식단에 넣어요', view: 'plan' },
    { emoji: '🍗', title: '아는 요리 91가지 더', text: '"찜닭 재료 사야 돼", "감자탕 만드는 법"처럼 말하면 들어가는 재료를 알려 드려요', view: 'shopping' },
    { emoji: '🌅', title: '새해·명절 음식 챙기기', text: '떡국, 삼계탕, 팥죽처럼 그날 먹는 음식을 며칠 전에 알려 주고 재료도 담아 드려요', view: 'fridge' },
    { emoji: '➕', title: '재료 넣기 버튼이 가운데로', text: '이제 재료 줄의 버림·다 먹음 버튼을 가리지 않아요', view: 'fridge' },
    { emoji: '🎁', title: '올해 돌아보기', text: '많이 해 먹은 요리와 다 먹은 재료, 나는 어떤 냉장고지기였는지 기록 탭에서 보세요', view: 'stats' },
    { emoji: '📅', title: '원하는 끼니만 식단 짜기', text: '"내일 저녁만 짜줘", "주말 식단 짜줘"처럼 말하면 그 끼니만 채워요', view: 'plan' },
    { emoji: '🍊', title: '과일, 뭐 살까요?', text: '장보기에 "과일"이나 "국거리"만 적어도 제철과 자주 산 것을 보고 고를 수 있어요', view: 'shopping' },
    { emoji: '🛒', title: '마트에서 말로 장보기', text: '"대파 담았어"로 체크하고, "이거 다 사면 얼마야"로 예상 금액을 물어보세요', view: 'shopping' },
    { emoji: '🎀', title: '그림과 글자 사이 넉넉하게', text: '아이폰과 맥에서 붙어 보이던 그림문자와 글자를 띄웠어요', view: 'fridge' },
    { emoji: '🔁', title: '식단을 말로 맞바꾸기', text: '"오늘 저녁이랑 내일 저녁 바꿔", "오늘 저녁 메뉴 내일로 미뤄", "토요일은 여행 가"라고 말해 보세요', view: 'plan' },
    { emoji: '🍳', title: '새 요리 19가지', text: '햄치즈 토스트, 콩나물라면, 깍두기볶음밥, 콩국수, 단호박 수프 같은 쉬운 요리를 더했어요', view: 'recipes' },
    { emoji: '🧊', title: '빈 냉장고를 한 번에 채우기', text: '냉장고가 비어 있을 때 집에 있는 재료를 눌러 고르면 한 번에 넣어요', view: 'fridge' },
    { emoji: '🍎', title: '하나만 상했을 때는 하나만', text: '"사과 하나가 썩었어"는 하나만 버리고, "간장 다 써 가"는 장보기에 담아요', view: 'fridge' },
    { emoji: '🧾', title: '구매내역을 더 잘 읽어요', text: '카스, 참이슬, 메로나, 비비고 육개장, 도시락김처럼 상표로 적힌 상품도 알맞은 이름과 기한으로 넣어요', view: 'fridge' },
    { emoji: '⏳', title: '기한 지난 재료를 따로 알려 줘요', text: '요리 재료에서 냉장고에 있지만 기한이 지난 것은 "없음" 대신 "기한 지남"으로 보여요', view: 'recipes' },
    { emoji: '🥚', title: '삶고 쪄 둔 재료도 말로', text: '"계란 3개 삶아 놨어", "고구마 쪄서 냉동실에 넣었어"라고 하면 원래 재료에서 빼고 삶은 계란, 찐 고구마로 넣어요', view: 'fridge' },
    { emoji: '📅', title: '달을 눌러 그달 가계부 보기', text: '월별 가계부에서 달을 누르면 그달 달력이 열려요. "10월 가계부 보여줘"라고 해도 돼요', view: 'stats' },
    { emoji: '🧺', title: '산 것을 한 번에 냉장고로', text: '장보기에서 체크한 재료를 버튼 하나로 모두 넣어요. "산 거 다 냉장고에 넣어줘"라고 해도 돼요', view: 'shopping' },
    { emoji: '🍝', title: '요리 종류로 물어보세요', text: '"파스타 해 먹자", "볶음밥 레시피"라고 하면 재료가 덜 모자란 요리부터 보여 줘요', action: 'voice-open' },
    { emoji: '🍽️', title: '빈 끼니를 장 봐서 채워요', text: '재료가 모자라 비어 있던 끼니를, 조금만 더 사면 되는 요리로 한 번에 채워요', view: 'plan' },
    { emoji: '🗓️', title: '가계부를 달력으로 봐요', text: '많이 쓴 날일수록 진하게 보여요. 날짜를 누르면 그날 쓴 것만 볼 수 있어요', view: 'stats' },
    { emoji: '🍳', title: '해 먹은 말을 더 잘 알아들어요', text: '“고구마 구워 먹었어”, “쏘야 해 먹었어”, “내일 카레 해 먹자”처럼 말해 보세요' , action: 'voice-open' },
    { emoji: '📅', title: '잘못 적힌 기한을 한 번에 고쳐요', text: '앱이 예전에 날수를 잘못 알고 적은 재료가 있으면 냉장고 화면에서 알려 드려요', view: 'fridge' },
    { emoji: '🧊', title: '재료 이름을 더 많이 알아요', text: '참치회·짜파게티·냉동 딸기·깐양파처럼 자주 사는 이름 100여 가지의 보관 기한을 알맞게 적어요', view: 'fridge' },
    { emoji: '🎨', title: '재료 그림이 34가지 더 생겼어요', text: '애호박·깻잎·연근·어묵·순대·떡·미역·당면 같은 재료가 제 모습으로 보여요', view: 'fridge' },
    { emoji: '🍳', title: '요리가 26가지 늘었어요', text: '배추된장국·고구마맛탕·잡채·깻잎찜·볶음우동처럼 흔한 재료로 하는 요리를 더했어요', view: 'recipes' },
    { emoji: '🎨', title: '우리 재료 그림이 생겼어요', text: '두부·김치·대파·콩나물·간장처럼 이모지에 없던 재료를 귀엽게 그려 넣었어요', view: 'fridge' },
    { emoji: '🛒', title: '장 보며 하는 말을 더 알아들어요', text: '"식빵 안 팔더라", "휴지 필요 없어졌어", "두부 부쳐 먹고 반 남았어"처럼 편하게 말해 보세요', action: 'voice-open' },
    { emoji: '🍗', title: '남은 음식을 말로 넣어요', text: '"치킨 남아서 냉장고에 넣었어", "밥 두 공기 남아서 얼렸어"처럼 말하면 기한까지 적어요. "남은 음식 뭐 있어"도 돼요', action: 'voice-open' },
    { emoji: '⏰', title: '타이머를 여러 개 함께 켜요', text: '"밥 타이머 20분", "국 5분 타이머"처럼 5개까지 함께 재요. "밥 타이머 꺼줘"라고 하면 그것만 꺼요', action: 'voice-open' },
    { emoji: '🧺', title: '장 본 걸 한 번에 말해요', text: '"시금치 두 단 콩나물 한 봉지 샀어"는 따로따로, "버섯이랑 상추 샀는데 버섯은 1월 5일까지야"는 버섯만 기한을 적어요', action: 'voice-open' },
    { emoji: '🧊', title: '고기만 골라 한꺼번에 얼려요', text: '"냉장실에 있는 고기 다 얼려 줘"처럼 묶어서 옮겨요. "삼겹살 600그램 사서 반은 얼렸어"는 300g씩 나눠 넣어요', action: 'voice-open' },
    { emoji: '📖', title: '지난 기록을 물어보세요', text: '"우유 언제 샀더라", "이번 달에 우유 몇 번 샀어", "지난달에 뭐 버렸어", "우유 언제 뜯었어"', action: 'voice-open' },
    { emoji: '🤔', title: '"두부 살까?" 물어보세요', text: '집에 있는지, 장보기에 이미 있는지 알려 줘요. "찌개 재료 사야 돼"는 어떤 찌개인지 골라 담아요', action: 'voice-open' },
    { emoji: '⚖️', title: '말한 양 그대로 적어요', text: '"돼지고기 1.5킬로 샀어"는 1.5kg, "새우 스무 마리 샀어"는 20마리로 적고, 얼마나 어디에 넣었는지 알려 줘요', action: 'voice-open' },
    { emoji: '🛒', title: '장보기는 이름만 눌러도 체크', text: '작은 네모 칸을 안 눌러도 돼요. "장보기 두 번째 거 샀어", "두부 빼고 다 얼려 줘"라고 말해도 돼요', view: 'shopping' },
    { emoji: '↩️', title: '잘못 말했으면 다시 말하면 돼요', text: '"두부 먹었어" 다음에 "두부 말고 우유였어", "먹은 거 아니고 버렸어", "두 개 아니고 세 개야"라고 하면 고쳐 적어요', action: 'voice-open' },
    { emoji: '🍲', title: '요리에 쓴 만큼만 줄여요', text: '"두부랑 대파로 찌개 끓였어"는 하나씩, "김치찌개에 두부 빼고 끓였어"는 두부를 남겨 둬요. "고기 없는 요리"도 물어보세요', action: 'voice-open' },
    { emoji: '📅', title: '기한·끼니를 여러 개 한 번에', text: '"우유는 1월 5일까지고 두부는 내일까지야", "내일 아침은 계란찜 점심은 비빔밥"처럼 이어 말해도 각각 적어요', action: 'voice-open' },
    { emoji: '🧹', title: '기한 지난 재료 한 번에 정리', text: '기한 지난 재료가 2개 이상이면 냉장고 목록 위에 정리 칩이 생겨요. "치킨 시켰어"라고 하면 배달로 알아들어요', view: 'fridge' },
    { emoji: '🧒', title: '"안 매운 거 뭐 있어"', text: '안 매운 요리를 골라 줘요(파먹기에 🧒 안 매운 칩도 있어요). "콩나물 안 사도 돼"는 장보기에서 빼고, "어제 쓴 거 취소"는 가계부에서 빼요', action: 'voice-open' },
    { emoji: '🥩', title: '"한 근", "10키로"도 알아들어요', text: '"돼지고기 한 근 샀어"는 600g, "반 근 먹었어"는 300g만 빼요. 영수증의 "햇반 210g*3", "우유 2개 5,980"도 수량을 바로 읽어요', action: 'voice-open' },
    { emoji: '🫙', title: '"우유 뜯었어"라고 말해 보세요', text: '뜯은 날을 적고, 우유·두부·햄처럼 뜯으면 빨리 상하는 건 유통기한을 당겨 줘요. "대파 냉동했어"도 알아들어요', action: 'voice-open' },
    { emoji: '🥚', title: '양을 더 정확하게 알아들어요', text: '"계란 반판"(15개), "두부 2모 반", "감자 하나 반 먹었어", "우유 3분의 2 남았어", "고구마 한 봉지", "계란 2개 옆집 줬어". 처음 보는 재료("마카롱 샀어")도 넣어 줘요', action: 'voice-open' },
    { emoji: '💬', title: '이런 말도 알아들어요', text: '"양파 말고 대파"(장보기 바꿔 담기), "짜장면 시켜 먹었어"(냉장고 그대로), "김치냉장고 보여줘", "전부 보여줘", "조용히 해", "오늘 며칠이야"', action: 'voice-open' },
    { emoji: '🗣️', title: '더 많은 말을 알아들어요', text: '"돼지고기 꺼냈어"(해동), "대파 실온에 뒀어"(옮기기), "두부 내일까지야"(기한), "우유 가격 2500원으로 해줘"(가격), "김치 새로 담갔어", "오늘 장 본 거 정리해줘"', action: 'voice-open' },
    { emoji: '🛒', title: '곧 떨어지는 재료를 모아 보여 줘요', text: '정해 둔 개수 이하로 남은 재료가 냉장고 화면 위에 떠요. 버튼 하나로 장보기에 담고, "곧 떨어지는 거 뭐 있어"라고 물어도 돼요. 앱 매일 알림에도 함께 와요', view: 'fridge' },
    { emoji: '🔔', title: '"계란 3개 남으면 알려줘"', text: '그만큼 남으면 알려 주고 장보기에 담는 버튼을 보여 줘요. 재료를 눌러 \'더 적기\'에서 정해도 되고, 이름 옆 🔔로 보여요', view: 'fridge' },
    { emoji: '🙅', title: '"안 먹었어"·"주문했어"는 그대로 둬요', text: '"계란 아직 안 먹었어", "우유 버릴지 고민이야", "쿠팡에서 양파 시켰어"처럼 말하면 냉장고를 바꾸지 않아요', action: 'voice-open' },
    { emoji: '⏱️', title: '"계란 몇 분 삶아?" 물어보세요', text: '반숙 7분·완숙 10분처럼 알려 주고 버튼 하나로 타이머를 켜요. "계란 7분 삶을게", "삼 분 타이머"도 돼요', action: 'voice-open' },
    { emoji: '📅', title: '식단은 오늘부터 보여요', text: '지난 날은 접어 두었어요. "지난 식단 보기"를 누르면 펼쳐져요. "이번 주 뭐 먹어"라고 물어도 돼요', view: 'plan' },
    { emoji: '🔁', title: '없는 재료는 대신 쓸 걸 알려 줘요', text: '레시피 칸에 "무 → 감자"처럼 보여요. "대파 없으면 뭐로 대신해"라고 물어도 돼요', view: 'recipes' },
    { emoji: '♥', title: '요리 즐겨찾기', text: '요리 카드의 ♡를 누르면 "♥ 즐겨찾기"에 모이고, 말로 추천받을 때 먼저 권해요. "김치찌개 즐겨찾기 해줘"도 돼요', view: 'recipes' },
    { emoji: '🛒', title: '장보기에 양도 적어요', text: '"장보기에 라면 스무 개" → 라면 20개. "라면 샀어"라고 하면 그 양으로 냉장고에 넣고 줄도 지워요', action: 'voice-open' },
    { emoji: '🗂️', title: '냉장고 목록이 깔끔해졌어요', text: '칸 나누기 없이 고른 순서대로 한 줄로 보여요. 정렬은 임박순·여유순·최근 넣은 순·오래 둔 순·이름순·종류별 6가지, 고른 건 기억해요', action: 'voice-open' },
    { emoji: '📅', title: '식단·가계부도 말로', text: '"내일 김치찌개 먹을래", "오늘 저녁 바꿔줘", "식단 3일로", "마트 23500원 지워줘", "두부 반 남았어"', action: 'voice-open' },
    { emoji: '👆', title: '말로 화면 다루기', text: '"냉동실 보여줘", "채소만 보여줘", "이름순으로 정렬", "닫아줘" — 앱에서는 "알림 저녁 8시로"도 돼요', action: 'voice-open' },
    { emoji: '🍜', title: '말이 더 자연스러워졌어요', text: '"오늘 마트에서 양파 샀어"는 양파만, "양파 기억해줘"는 장보기에, "라면 타이머"는 4분, "저녁은 외식"은 그 끼니 비우기', action: 'voice-open' },
    { emoji: '🛡️', title: '물어보면 먼저 확인해요', text: '"두부 버려야 돼?"는 기한을 보고 대답, "다 버릴까?"는 "응·아니"로 확인한 뒤에 해요', action: 'voice-open' },
    { emoji: '🗣️', title: '말로 메뉴 고르기', text: '"감자로 뭐 해먹지" → "다른 거" → "좋아"라고 하면 한 단계씩 같이 만들어요', action: 'voice-open' },
    { emoji: '👩‍🍳', title: '말로 요리하기', text: '"김치찌개 만드는 법 읽어줘" → "다음", "이전", "다시"로 한 단계씩', action: 'voice-open' },
    { emoji: '⏰', title: '요리 타이머', text: '만드는 법의 ⏰ 5분을 누르거나 "타이머 10분"이라고 말해 보세요', action: 'voice-open' },
    { emoji: '🌙', title: '다크 모드·글씨 크게', text: '설정에서 고르거나 "다크 모드 켜줘", "글씨 크게 해줘"라고 말해 보세요', action: 'open-settings' },
    { emoji: '🌶️', title: '맛으로 요리 고르기', text: '파먹기의 매콤·국물·가볍게·달달·고기 칩, "매운 거 먹고 싶어"', view: 'recipes' },
    { emoji: '💬', title: '말로 하기가 더 다정해졌어요', text: '대답 아래 \'이어서\' 칩, "다시 말해줘", "주말 메뉴 뭐야", "식단 재료 장보기에 넣어"', action: 'voice-open' },
    { emoji: '☀️', title: '말로 오늘 브리핑·점검', text: '"굿모닝", "냉장고 점검하자", "기한 지난 거 다 버려", "고기 뭐 있어"', action: 'voice-open' },
    { emoji: '📌', title: '말로 메뉴 정하기', text: '"내일 저녁 김치찌개로 해줘", "10분 안에 만들 수 있는 거", "다 샀어"', action: 'voice-open' },
    { emoji: '🗑️', title: '기한 지난 재료는 버림 버튼', text: '목록에서 바로 정리하고, 잘못 눌렀으면 되돌리기', view: 'fridge' },
    { emoji: '🏅', title: '귀여운 배지 모으기', text: '버리지 않고 먹기, 요리하기, 예산 지키기로 배지가 모여요. 기록 화면에서 보세요', view: 'stats' },
    { emoji: '📅', title: '말로 기한·식단·쓴 돈', text: '"두부 유통기한 내일까지", "내일 식단 뭐야", "이번 달 얼마 썼어"', action: 'voice-open' },
    { emoji: '🎙️', title: '말 한마디로 다 해요', text: '위쪽 🎙️을 누르고 "두부 다 먹었어", "배달 18000원 썼어", "오늘 뭐 먹지"처럼 말해 보세요', action: 'voice-open' },
    { emoji: '🌱', title: '아낀 돈', text: '기한 다 된 재료를 먹으면 가계부에 아낀 돈이 쌓여요', view: 'stats' },
    { emoji: '🐷', title: '이것만 사면 요리가 늘어요', text: '장보기 → 하나만 더 사면 되는 요리를 많이 여는 재료를 이번 주 쓸 돈 안에서', view: 'shopping' },
    { emoji: '🧾', title: '식비 가계부', text: '기록 → 일별·주별·월별 지출, 마트에서 쓴 돈도 바로 적기', view: 'stats' },
    { emoji: '🐷', title: '한 달 식비 예산', text: '남은 돈·하루 쓸 돈을 보고, 식단은 더 살 게 적은 요리부터', view: 'stats' },
    { emoji: '🔔', title: '기한 알림은 종 아이콘에', text: '위쪽 🔔을 누를 때만 펼쳐져서 첫 화면이 가벼워졌어요', view: 'fridge' },
    { emoji: '🍳', title: '이 재료로 만들 요리', text: '재료를 누르면 그 재료가 들어가는 요리 3개', view: 'fridge' },
    { emoji: '🎤', title: '말로 재료 넣기', text: '구매내역 가져오기 → 🎤 "대파 두 단, 두부 한 모, 우유"', action: 'open-import' },
    { emoji: '📅', title: '유통기한 사진으로 읽기', text: '재료 넣기 → 유통기한 옆 📷 사진. 제조일 말고 기한 날짜를 골라요', action: 'add-item' },
    { emoji: '🔎', title: '초성 검색', text: 'ㄷㅍ → 대파, ㄱㅊㅉㄱ → 김치찌개', view: 'fridge' },
    { emoji: '🛒', title: '장보기 마트 코너별', text: '채소 → 정육 → 유제품 순서로 묶어 보고, 보낼 때도 그대로', view: 'shopping' },
    { emoji: '🍱', title: '남은 음식 넣기', text: '‘요리했어요’에서 남은 음식을 냉장 3일·냉동 30일로', view: 'recipes' },
    { emoji: '🧹', title: '냉장고 점검', text: '있어요·먹었어요·버렸어요로 1분 정리', view: 'fridge' },
    { emoji: '🍳', title: '아침·점심 식단', text: '식단에서 끼니를 골라요', view: 'plan' },
    { emoji: '✍️', title: '내 레시피 쓰기', text: '우리 집 요리를 사진과 함께', view: 'recipes' },
    { emoji: '👨‍👩‍👧', title: '가족과 냉장고 함께 쓰기', text: '설정 → 초대 코드로 식구와 같은 냉장고', action: 'open-settings' },
    { emoji: '▥', title: '바코드로 넣기', text: '재료 넣기 → 바코드', action: 'add-item' }
  ];

  // 새 기능을 더하면(목록 길이가 바뀌면) 한 번 더 알려 줘요.
  function newsRev() { return APP_VERSION + '#' + WHATS_NEW.length; }
  // 지난번에 본 뒤로 더해진 것만 새 소식이에요(버전만 오르고 더한 게 없으면 알리지 않아요). 본 적이 없으면 최근 5개.
  function newsUnseen() {
    var m = /#(\d+)$/.exec(keyGet(NEWS_KEY) || '');
    return m ? Math.max(0, WHATS_NEW.length - Number(m[1])) : 5;
  }
  function markNewsSeen() { keySet(NEWS_KEY, newsRev()); }

  function renderNewsBanner() {
    // 처음 쓰는 사람(예시 화면)에게는 보이지 않고 바로 본 것으로 둡니다.
    if (state.sample) { if (newsUnseen()) markNewsSeen(); return ''; }
    if (!newsUnseen()) return '';
    return '<div class="news-banner"><button class="news-open" data-action="news-open"><span aria-hidden="true">✨</span>' +
      '<span><strong>새로 생긴 기능 ' + newsUnseen() + '가지</strong><span class="hint">' + esc(WHATS_NEW.slice(0, Math.min(2, newsUnseen())).map(function (n) { return n.title; }).join(' · ')) + '</span></span></button>' +
      '<button class="icon-btn news-x" data-action="news-dismiss" aria-label="새 기능 알림 닫기">✕</button></div>';
  }

  function renderNewsSheet() {
    var row = function (n, i) {
      var go = n.view || n.action ? '<button class="btn btn-sm" data-action="news-go" data-index="' + i + '">가 보기</button>' : '';
      return '<li><span class="news-emoji" aria-hidden="true">' + esc(n.emoji) + '</span><div><strong>' + esc(n.title) + '</strong><p class="hint">' + esc(n.text) + '</p></div>' + go + '</li>';
    };
    // 최근 것만 펼치고 예전 것은 접어 둬요.
    var top = Math.max(5, ui.newsNew || 0);
    var rows = WHATS_NEW.map(row);
    var body = '<ul class="news-list">' + rows.slice(0, top).join('') + '</ul>' +
      (rows.length > top ? '<details class="voice-help"><summary>예전 소식 ' + (rows.length - top) + '개</summary><ul class="news-list">' + rows.slice(top).join('') + '</ul></details>' : '');
    return sheetFrame('✨ 새로 생긴 기능', body, '<span class="spacer"></span><button class="btn btn-primary" data-action="close-sheet">좋아요</button>');
  }

  /* ---------- 예전에 잘못 적은 기한 고치기 ---------- */

  // 이 기능이 처음 켜진 때. 그 뒤에 넣은 재료는 날수를 제대로 아니까 보지 않아요. '그대로 둘게요'를 누르면 0.
  var DATEFIX_KEY = 'fridge-keeper/datefix';
  // 요리에 재료의 긴 기한이 붙던 것은 나중에 고쳐서 때를 따로 적어요.
  var DATEFIX_DISH_KEY = 'fridge-keeper/datefix-dish';
  // 0.47.75: 나중에 더한 재료(농어·대구…)를 살펴보기 시작한 때
  var DATEFIX_LATE_KEY = 'fridge-keeper/datefix-late';
  function dateFixBefore(key) {
    try {
      var v = localStorage.getItem(key);
      if (v === null) { v = String(Date.now()); localStorage.setItem(key, v); }
      return Number(v) || 0;
    } catch (e) { return 0; }
  }
  function wrongDates() { return C.wrongDates(fridgeItems(), D.PRESETS, dateFixBefore(DATEFIX_KEY), dateFixBefore(DATEFIX_DISH_KEY), { names: D.LATE_FOODS, before: dateFixBefore(DATEFIX_LATE_KEY) }); }

  function openDateFix() {
    ui.sheet = { type: 'datefix', returnFocus: document.activeElement };
    renderSheet();
  }

  function renderDateFixSheet() {
    var day = function (d) { return (C.daysBetween(today, d) > 300 || C.daysBetween(today, d) < -60 ? d.slice(0, 4) + '.' : '') + C.formatShortDate(d).replace(/\(.\)$/, ''); };
    var rows = wrongDates().map(function (w) {
      var it = findItem(w.id), sooner = w.to < w.from;
      return '<li><label class="datefix-row"><input type="checkbox" class="datefix-pick" value="' + esc(w.id) + '" checked>' +
        '<span class="news-emoji" aria-hidden="true">' + itemPic(it) + '</span>' +
        '<span class="datefix-txt"><strong>' + esc(w.name) + '</strong><span class="hint">보통 ' + C.keepText(w.days) + ' 보관</span></span>' +
        '<span class="datefix-to"><s>' + esc(day(w.from)) + '</s><b class="' + (sooner ? 'is-sooner' : '') + '">' + esc(day(w.to)) + '</b></span></label></li>';
    });
    if (!rows.length) return sheetFrame('기한 다시 보기', '<p>다시 볼 재료가 없어요.</p>', '<span class="spacer"></span><button class="btn btn-primary" data-action="close-sheet">닫기</button>');
    return sheetFrame('기한 다시 보기', '<p class="datefix-lead">바꿀 재료만 골라 주세요.' + infoTip('앱이 예전에 보관 날수를 잘못 알고 적은 재료예요. 직접 고친 날짜는 건드리지 않아요. 포장에 적힌 날짜를 알면 그 날짜가 맞아요. 그런 재료는 체크를 풀어 주세요.', '고르는 방법 안내') + '</p><ul class="news-list">' + rows.join('') + '</ul>',
      '<button class="btn btn-ghost" data-action="datefix-keep">그대로 두기</button><button class="btn btn-primary" data-action="datefix-apply">고른 것 고치기</button>');
  }

  function stopDateFix() { try { localStorage.setItem(DATEFIX_KEY, '0'); localStorage.setItem(DATEFIX_DISH_KEY, '0'); localStorage.setItem(DATEFIX_LATE_KEY, '0'); } catch (e) { /* 저장 못 하면 다음에 다시 물어요 */ } }

  /* ---------- 군말이 붙은 이름 고치기 ---------- */

  // 그대로 두기로 한 이름들. 다시 묻지 않아요.
  var NAMEKEEP_KEY = 'fridge-keeper/namekeep';
  function keptNames() { try { var v = JSON.parse(localStorage.getItem(NAMEKEEP_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function keepNames(list) { try { localStorage.setItem(NAMEKEEP_KEY, JSON.stringify(keptNames().concat(list).slice(-100))); } catch (e) { /* 저장 못 하면 다음에 다시 물어요 */ } }
  function wrongNames() {
    var keep = keptNames();
    return C.wrongNames(fridgeItems(), D.PRESETS, D.MORE_FOODS, keep).concat(
      C.wrongNames(state.shopping.filter(function (s) { return !s.done; }), D.PRESETS, D.MORE_FOODS, keep).map(function (w) {
        // 장보기 이름에는 살 양도 적혀 있어요: '오이 3개 장 볼 때' → '오이 3개'
        var q = / (\d+(?:\.\d+)? ?(?:개|모|팩|병|봉지|봉|통|마리|단|장|캔|망|박스|포기|송이|묶음|g|kg|L|ml))(?=나| |$)/.exec(w.from);
        return Object.assign(w, { shop: true, to: w.to + (q ? ' ' + q[1] : '') });
      }));
  }

  function renderNameFixSheet() {
    var rows = wrongNames().map(function (w) {
      var pr = C.findPreset(w.to, D.PRESETS), it = w.shop ? null : findItem(w.id);
      return '<li><label class="datefix-row"><input type="checkbox" class="namefix-pick" value="' + esc(w.id) + '" checked>' +
        '<span class="news-emoji" aria-hidden="true">' + (it ? itemPic(it) : pr && pr.emoji ? foodPic(pr.name, pr.emoji) : '🛒') + '</span>' +
        '<span class="datefix-txt"><strong>' + esc(w.to) + '</strong><span class="hint"><s>' + esc(w.from) + '</s>' + (w.shop ? ' · 장보기' : '') + '</span></span></label></li>';
    });
    if (!rows.length) return sheetFrame('이름 정리', '<p>정리할 이름이 없어요.</p>', '<span class="spacer"></span><button class="btn btn-primary" data-action="close-sheet">닫기</button>');
    return sheetFrame('이름 정리', '<p class="datefix-lead">바꿀 재료만 골라 주세요.' + infoTip('말로 넣을 때 다른 말까지 이름에 들어간 재료예요. 이름만 바꾸고 개수와 기한은 그대로 둬요. 일부러 적은 이름이면 체크를 풀어 주세요. 다시 묻지 않을게요.', '고르는 방법 안내') + '</p><ul class="news-list">' + rows.join('') + '</ul>',
      '<button class="btn btn-ghost" data-action="namefix-keep">그대로 두기</button><button class="btn btn-primary" data-action="namefix-apply">고른 것 고치기</button>');
  }

  /* ---------- 두 줄로 나뉜 같은 재료 합치기 ---------- */

  // 따로 두기로 한 묶음은 다시 묻지 않아요.
  var SAMEKEEP_KEY = 'fridge-keeper/samekeep';
  function lotKey(g) { return g.ids.slice().sort().join('+'); }
  function sameLots() {
    var keep = []; try { keep = JSON.parse(localStorage.getItem(SAMEKEEP_KEY) || '[]'); } catch (e) { /* 못 읽으면 다시 물어요 */ }
    return C.sameLots(fridgeItems()).filter(function (g) { return !Array.isArray(keep) || keep.indexOf(lotKey(g)) < 0; });
  }
  function keepLots(list) {
    var keep = []; try { keep = JSON.parse(localStorage.getItem(SAMEKEEP_KEY) || '[]'); } catch (e) { /* 새로 적어요 */ }
    try { localStorage.setItem(SAMEKEEP_KEY, JSON.stringify((Array.isArray(keep) ? keep : []).concat(list.map(lotKey)).slice(-100))); } catch (e) { /* 저장 못 하면 다음에 다시 물어요 */ }
  }

  function renderSameLotSheet() {
    var rows = sameLots().map(function (g) {
      var qty = function (n) { return C.formatQty(n, g.item.unit); };
      return '<li><label class="datefix-row"><input type="checkbox" class="samelot-pick" value="' + esc(lotKey(g)) + '" checked>' +
        '<span class="news-emoji" aria-hidden="true">' + itemPic(g.item) + '</span>' +
        '<span class="datefix-txt"><strong>' + esc(g.name) + ' ' + esc(qty(g.item.qty)) + '</strong><span class="hint">' + esc(g.qtys.map(qty).join(' + ')) + '</span></span></label></li>';
    });
    if (!rows.length) return sheetFrame('같은 재료 합치기', '<p>두 줄로 나뉜 같은 재료가 없어요.</p>', '<span class="spacer"></span><button class="btn btn-primary" data-action="close-sheet">닫기</button>');
    return sheetFrame('같은 재료 합치기', '<p class="datefix-lead">한 줄로 합칠까요?' + infoTip('이름, 자리, 단위가 같고 기한이 하루 안쪽으로 비슷한 재료예요. 합치면 더 이른 기한으로 적어요. 잘못 두 번 넣은 것이면 체크를 풀고 하나를 지워 주세요. 체크를 푼 재료는 다시 묻지 않을게요.', '같은 재료 합치기') + '</p><ul class="news-list">' + rows.join('') + '</ul>',
      '<button class="btn btn-ghost" data-action="samelot-keep">따로 두기</button><button class="btn btn-primary" data-action="samelot-apply">합치기</button>');
  }

  /* ---------- 냉장고 점검 ---------- */

  function startCheck() {
    var items = C.checkOrder(fridgeItems(), today);
    if (!items.length) { showToast('점검할 재료가 없어요.'); return; }
    ui.sheet = { type: 'check', ids: items.map(function (x) { return x.id; }), i: 0, keep: 0, eat: 0, waste: 0, before: JSON.stringify(state), returnFocus: document.activeElement };
    renderSheet();
  }

  function renderCheckSheet() {
    var s = ui.sheet;
    // 점검하는 사이 다른 기기에서 없어진 재료는 건너뜁니다.
    while (s.i < s.ids.length && !findItem(s.ids[s.i])) s.i++;
    if (s.i >= s.ids.length) {
      var body = '<div class="check-done"><span class="check-big" aria-hidden="true">✨</span><h3>점검 끝!</h3>' +
        '<p>있어요 <b>' + s.keep + '</b> · 다 먹었어요 <b>' + s.eat + '</b> · 버렸어요 <b>' + s.waste + '</b>' + (s.fixed ? ' · 양 맞춤 <b>' + Object.keys(s.fixed).length + '</b>' : '') + '</p>' +
        '<p class="hint">이제 목록이 진짜 냉장고와 똑같아요. 일주일쯤 뒤에 다시 알려 드릴게요.</p></div>';
      return sheetFrame('냉장고 점검', body, '<span class="spacer"></span><button class="btn btn-primary" data-action="check-finish">닫기</button>');
    }
    var it = findItem(s.ids[s.i]);
    var left = C.daysLeft(it, today);
    var loc = (D.LOCATIONS.filter(function (l) { return l.key === it.location; })[0] || {}).label || '';
    var pct = Math.round(s.i / s.ids.length * 100);
    var nowQ = s.qty || Number(it.qty) || 1;
    var body2 = '<div class="check-progress" role="progressbar" aria-valuemin="0" aria-valuemax="' + s.ids.length + '" aria-valuenow="' + s.i + '"><span style="width:' + pct + '%"></span></div>' +
      '<p class="check-count">' + (s.i + 1) + ' / ' + s.ids.length + infoTip('목록에 있는데 실제로는 없는 재료를 정리해요. 기한 지난 것과 오래된 것부터 물어봐요. 남은 양이 다르면 −, +로 맞춘 다음 눌러 주세요.', '냉장고 점검') + '</p>' +
      '<div class="check-card' + (left !== null && left < 0 ? ' is-bad' : '') + (s.qty ? ' is-still' : '') + '"><span class="check-big" aria-hidden="true">' + itemPic(it) + '</span>' +
      '<h3>' + esc(it.name) + '</h3>' +
      '<p class="hint">' + esc([loc, left === null ? '기한 없음' : C.leftText(left)].filter(Boolean).join(' · ')) + '</p>' +
      '<div class="stepper check-qty" role="group" aria-label="' + esc(it.name) + ' 남은 양"><button class="step" data-action="check-qty" data-dir="-1" aria-label="줄이기"' + (C.checkStep(nowQ, it.unit, -1) === null ? ' disabled' : '') + '>−</button>' +
      '<output aria-live="polite"' + (nowQ !== Number(it.qty) ? ' class="is-new"' : '') + '>' + esc(C.formatQty(nowQ, it.unit)) + '</output>' +
      '<button class="step" data-action="check-qty" data-dir="1" aria-label="늘리기">+</button></div>' +
      '<p class="check-q">아직 냉장고에 있나요?</p></div>' +
      '<div class="check-btns">' +
      '<button class="btn btn-primary" data-action="check-answer" data-value="keep">👍 ' + (nowQ !== Number(it.qty) ? '이만큼 있어요' : '있어요') + '</button>' +
      '<button class="btn" data-action="check-answer" data-value="eat">😋 다 먹었어요</button>' +
      '<button class="btn btn-danger" data-action="check-answer" data-value="waste">🗑️ 버렸어요</button></div>';
    return sheetFrame('냉장고 점검', body2, '<button class="btn btn-ghost" data-action="check-finish">그만하기</button><span class="spacer"></span>' +
      (s.i > 0 ? '<button class="btn btn-ghost" data-action="check-back">이전</button>' : ''));
  }

  function answerCheck(value) {
    var s = ui.sheet;
    var it = findItem(s.ids[s.i]);
    if (!it) { s.i++; renderSheet(); return; }
    (s.answers = s.answers || [])[s.i] = value;
    if (value === 'keep') {
      s.keep++;
      // 점검하며 맞춘 양을 적어요
      if (s.qty && s.qty !== Number(it.qty)) {
        var newQ = s.qty;
        s.fixed = s.fixed || {};
        s.fixed[it.id] = true;
        state.items = state.items.map(function (x) { return x.id === it.id ? Object.assign({}, x, { qty: newQ }) : x; });
        persist();
        render();
      }
    } else {
      if (value === 'eat') s.eat++; else s.waste++;
      state.items = state.items.filter(function (x) { return x.id !== it.id; });
      state.history.push(historyEntry(it, value === 'eat' ? 'consumed' : 'wasted'));
      persist();
      render();
    }
    s.i++;
    s.qty = null;
    renderSheet();
  }

  function finishCheck() {
    var s = ui.sheet;
    var asked = s.keep + s.eat + s.waste;
    var before = s.before;
    closeSheet(true);
    if (!asked) return;
    state.settings.lastCheck = today;
    persist();
    render();
    var gone = s.eat + s.waste, fixedN = Object.keys(s.fixed || {}).length;
    showToast(gone || fixedN ? '점검하면서 ' + [gone ? gone + '개를 정리' : '', fixedN ? fixedN + '가지 양을 맞추기' : ''].filter(Boolean).join(', ').replace(/정리, /, '정리하고 ').replace(/맞추기$/, '맞췄어요.').replace(/정리$/, '정리했어요.') : '모두 그대로 있어요. 점검 끝!', gone || fixedN ? [{ label: '되돌리기', run: function () { var keepVoice = state.voice; state = JSON.parse(before); state.voice = keepVoice; persist(); render(); showToast('되돌렸어요.'); } }] : []);
  }

  function finishItem(id, action) {
    var item = findItem(id);
    if (!item) return;
    var more = moreLeft(item);
    closeSheet(true);
    commit(function () {
      state.items = state.items.filter(function (x) { return x.id !== id; });
      state.history.push(historyEntry(item, action));
    }, {
      msg: item.name + C.josa(item.name, '을', '를') + (action === 'wasted' ? ' 버렸어요.' : ' 다 먹었어요.') + more,
      extra: more ? [] : addToShoppingAction(item.name)
    });
  }

  // '계란 3개 남으면 알려줘'로 정해 둔 개수 아래로 처음 내려갔는지(먹기 버튼·말·요리 기록 모두 같은 기준)
  function lowAlertHit(item, newQty) { return C.lowAlertHit(item, newQty, state.lowAlerts, D.SYNONYMS); }

  /** 재료 화면의 '일부만': 고른 양만큼 먹거나 버려요. 버린 건 양까지 기록해요. */
  function usePart(id, action) {
    var item = findItem(id), use = ui.sheet && ui.sheet.part;
    if (!item || !(use > 0) || use >= Number(item.qty)) return;
    var res = C.applyUse(item, use), low = lowAlertHit(item, res.item.qty);
    closeSheet(true);
    commit(function () {
      state.items = state.items.map(function (x) { return x.id === id ? res.item : x; });
      partWaste(item, use, action);
    }, { msg: item.name + ' ' + C.formatQty(use, item.unit) + (action === 'wasted' ? ' 버렸어요. ' : ' 먹었어요. ') + C.formatQty(res.item.qty, item.unit) + ' 남았어요.' + (low ? ' 🔔 정해 둔 ' + C.formatQty(low, item.unit) + ' 이하예요.' : ''),
      extra: low ? addToShoppingAction(item.name) : [] });
  }
  /** 창을 다시 그린 뒤에도 누르던 버튼에 초점을 둬요(없으면 다음 것). */
  function refocus(sel, other) {
    var el = document.querySelector('.sheet ' + sel) || (other && document.querySelector('.sheet ' + other));
    if (el) el.focus({ preventScroll: true });
  }

  function useOne(id) {
    var item = findItem(id);
    if (!item) return;
    if (C.isBulkUnit(item.unit) || Number(item.qty) <= 1) { finishItem(id, 'consumed'); return; }
    var res = C.applyUse(item, 1);
    var lowOne = lowAlertHit(item, res.item.qty);
    commit(function () {
      state.items = state.items.map(function (x) { return x.id === id ? res.item : x; });
    }, { msg: item.name + ' 1' + item.unit + ' 먹었어요. ' + C.formatQty(res.item.qty, item.unit) + ' 남았어요.' + (lowOne ? ' 🔔 정해 둔 ' + C.formatQty(lowOne, item.unit) + ' 이하예요.' : ''), extra: lowOne ? addToShoppingAction(item.name) : [] });
    if (ui.sheet && ui.sheet.type === 'item' && ui.sheet.id === id) {
      ui.sheet.draft.qty = res.item.qty;
      renderSheet();
    }
  }

  /* ---------- 화면: 냉장고 ---------- */


  function renderFridge() {
    var items = fridgeItems();
    var sum = C.summarize(items, today, soonDays());
    var html = renderFridgeSwitch();

    if (state.sample) {
      html += '<div class="banner"><p>지금 보이는 재료와 기록은 <strong>예시</strong>예요. 둘러본 뒤 비우고 내 냉장고를 채워 보세요.</p>' +
        '<button class="btn btn-sm" data-action="clear-sample">예시 비우고 시작</button>' + loginHint('link-btn banner-login') + '</div>';
    }

    // 기한 알림은 위쪽 🔔을 눌렀을 때만 펼쳐요.
    if (ui.alertsOpen) html += renderAlertsPanel(sum, items);
    html += renderNewsBanner();
    html += renderLongExpiry();
    html += renderLowStock();
    html += todaysPick();

    // 처음(재료 없음)에만 큰 카드로, 그 뒤엔 검색줄 옆 작은 버튼으로 둬요.
    if (!items.length) {
      html += '<button class="entry" data-action="open-import">' + icon('receipt') +
        '<span class="entry-txt"><strong>구매내역·영수증 가져오기</strong>' +
        '<span>쇼핑몰 주문목록, 마트 영수증 사진으로 한 번에</span></span>' + icon('right') + '</button>';
    }

    // 비어 있을 땐 고르고 찾을 게 없으니 탭과 검색줄을 숨겨요.
    if (!items.length) return html + festiveChip() + '<div id="fridge-results" class="group">' + renderFridgeResults() + '</div>';

    html += '<div class="seg" role="group" aria-label="보관 위치">' +
      segBtn('all', '전체', sum.total) +
      D.LOCATIONS.map(function (l) { return segBtn(l.key, l.label, sum.byLocation[l.key]); }).join('') +
      '</div>';

    html += '<div class="toolbar">' +
      '<label class="search">' + icon('search') + '<span class="sr-only">재료 검색</span>' +
      '<input id="q" type="search" placeholder="재료 검색" title="첫소리만 써도 돼요 (ㄷㅍ → 대파)" autocomplete="off" value="' + esc(ui.query) + '" data-bind="query"></label>' +
      '<label class="sr-only" for="sort">정렬</label>' +
      '<select id="sort" class="select" data-bind="sort">' +
      opt('expiry', '임박순', ui.sort) + opt('expiry-late', '여유순', ui.sort) + opt('recent', '최근 넣은 순', ui.sort) + opt('oldest', '오래 둔 순', ui.sort) + opt('name', '이름순', ui.sort) + opt('category', '종류별', ui.sort) +
      '</select>' +
      (items.length ? '<button class="btn btn-sm import-mini" data-action="open-import" aria-label="구매내역·영수증 가져오기" title="구매내역·영수증 가져오기"><span aria-hidden="true">🧾</span><span class="mini-txt"> 가져오기</span></button>' : '') + '</div>';
    if (ui.status !== 'all') {
      html += '<div class="filter-on"><button class="chip" data-action="status" data-value="all" aria-pressed="true">' +
        (ui.status === 'expired' ? '기한 지난 것만' : '곧 먹을 것만') + ' 보는 중 ✕</button></div>';
    }

    var inLocation = items.filter(function (it) { return ui.location === 'all' || it.location === ui.location; });
    var cats = D.CATEGORIES.filter(function (c) {
      return c.name === ui.category || inLocation.some(function (it) { return it.category === c.name; });
    });
    // 재료가 적을 땐 종류 칩을 숨겨 화면을 가볍게 둬요.
    if ((cats.length > 1 && inLocation.length >= 12) || ui.category !== 'all') {
      html += '<div class="chips" role="group" aria-label="종류">' +
        '<button class="chip" data-action="category" data-value="all" aria-pressed="' + (ui.category === 'all') + '">전체</button>' +
        cats.map(function (c) {
          return '<button class="chip" data-action="category" data-value="' + esc(c.name) + '" aria-pressed="' + (ui.category === c.name) + '">' + c.emoji + ' ' + esc(c.name) + '</button>';
        }).join('') + '</div>';
    }

    html += '<div id="fridge-results" class="group">' + renderFridgeResults() + '</div>';
    return html;
  }

  /** 🔔 패널: 냉장고 얼굴 인사, 상태 자석(누르면 거르기), 점검 */
  function renderAlertsPanel(sum, items) {
    var attention = sum.today + sum.soon;
    var say = heroSay(sum, items);
    var html = '<section class="alerts-panel" id="alerts-panel" aria-label="기한 알림">' +
      '<button class="icon-btn alerts-x" data-action="alerts-toggle" aria-label="알림 닫기">✕</button>' +
      '<div class="hero"><div class="hero-text"><h2 class="hero-say">' + say.title + '</h2><p class="hero-sub">' + esc(say.sub) + '</p></div>' +
      '<span class="hero-face" aria-hidden="true">' + faceSvg(faceMood(sum, attention)) + '</span></div>' +
      '<div class="stats3" role="group" aria-label="상태로 거르기">' +
      tile('expired', sum.expired, '기한 지남', 'm-bad') +
      tile('attention', attention, '곧 끝나요', 'm-warn') +
      tile('all', sum.total, '전체 재료', 'm-all') +
      '</div>';
    if (items.length) {
      var due = !state.sample && C.checkDue(items, state.settings.lastCheck, today);
      html += '<button class="btn btn-sm check-btn" data-action="check-start">🧹 ' + (due ? '점검할 때예요 · 1분 정리' : '냉장고 점검') + '</button>';
    }
    return html + '</section>';
  }

  function updateBell() {
    var b = $('bell');
    if (!b) return;
    var sum = C.summarize(fridgeItems(), today, soonDays());
    var n = sum.expired + sum.today + sum.soon;
    var badge = $('bell-badge');
    badge.hidden = !n;
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.className = 'bell-badge' + (sum.expired ? ' is-bad' : '');
    b.setAttribute('aria-expanded', String(!!ui.alertsOpen && ui.view === 'fridge'));
    b.setAttribute('aria-label', n ? '기한 알림 ' + n + '개' : '기한 알림');
    b.classList.toggle('is-open', !!ui.alertsOpen && ui.view === 'fridge');
  }

  // 냉장고 얼굴: 기한 지난 재료가 있으면 걱정, 급한 게 있으면 보통, 다 싱싱하면 활짝.
  var MOUTHS = {
    happy: '<path class="mouth fill" d="M25 23q7 9 14 0z"/>',
    ok: '<path class="mouth" d="M27 25q5 5 10 0"/>',
    worry: '<path class="mouth" d="M27 28q5 -5 10 0"/><path class="brow" d="M14 9l8 -3M50 9l-8 -3"/>',
    empty: '<ellipse class="mouth fill" cx="32" cy="27" rx="3.2" ry="3.8"/>'
  };
  function faceSvg(mood) {
    return '<svg viewBox="0 0 64 40"><g class="eyes"><ellipse cx="20" cy="16" rx="4.2" ry="5.2"/><ellipse cx="44" cy="16" rx="4.2" ry="5.2"/></g>' +
      '<circle cx="21.5" cy="14" r="1.4" fill="#fff"/><circle cx="45.5" cy="14" r="1.4" fill="#fff"/>' +
      '<ellipse class="blush" cx="11" cy="25" rx="5.5" ry="3.2"/><ellipse class="blush" cx="53" cy="25" rx="5.5" ry="3.2"/>' +
      (MOUTHS[mood] || MOUTHS.ok) + '</svg>';
  }
  function faceMood(sum, attention) {
    if (!sum.total) return 'empty';
    if (sum.expired) return 'worry';
    return attention ? 'ok' : 'happy';
  }

  /** 첫 화면 인사: 가장 급한 재료를 짚어 줍니다. title은 HTML(이름은 이스케이프), sub는 글자. */
  function heroSay(sum, items) {
    items = items || state.items;
    if (!items.length) return { title: '냉장고가 비었어요', sub: '장 본 재료를 넣으면 먹을 순서를 알려 드려요.' };
    var dated = items.filter(function (it) { return C.daysLeft(it, today) !== null && C.daysLeft(it, today) >= 0; })
      .sort(function (a, b) { return C.daysLeft(a, today) - C.daysLeft(b, today); });
    var first = (sum.today + sum.soon) ? dated[0] : null;
    if (first) {
      return {
        title: '오늘은<br><em>' + esc(first.name) + '</em>부터 먹어요',
        sub: (function (d) {
          var when = d === 0 ? '오늘까지 먹어야 해요' : (d === 1 ? '내일까지 먹어야 해요' : d + '일 안에 먹어야 해요');
          return when + (sum.expired ? '. 기한 지난 재료도 ' + sum.expired + '개 있어요' : '');
        })(C.daysLeft(first, today))
      };
    }
    if (sum.expired) return { title: '기한 지난 재료가<br><em>' + sum.expired + '개</em> 있어요', sub: '아래에서 확인하고 정리해 주세요.' };
    return { title: '모두<br><em>싱싱해요</em>', sub: '급하게 먹을 재료가 없어요.' };
  }

  /* ---------- 새해·명절 음식 ---------- */

  var FESTIVE_KEY = 'fridge-keeper/festive'; // 닫은 카드의 날짜
  function festiveDishes(f) {
    return f.dishes.map(function (n) {
      var r = D.RECIPES.filter(function (x) { return x.name === n; })[0];
      return r || findRecipe('dish:' + n);
    }).filter(function (r) { return r && !isHidden(r.name) && C.filterAvoided([r], state.settings.avoid, D.SYNONYMS).length; });
  }
  function festiveLeft(f) { return f.left === 0 ? '오늘은 ' + f.name + '!' : f.left === 1 ? '내일은 ' + f.name : f.name + '까지 ' + f.left + '일'; }
  // 어제 식단을 먹었는지 안 적으면 쓴 재료가 냉장고에 그대로 남아요. 다음 날 한 번만 살짝 물어봐요.
  var ATE_KEY = 'fridge-keeper/ate-asked', MEAL_ORDER = ['breakfast', 'lunch', 'dinner'];
  function ateAsk() {
    var y = C.addDays(today, -1), seen = '';
    try { seen = localStorage.getItem(ATE_KEY) || ''; } catch (e) { /* 무시 */ }
    var cooked = (state.cooked || []).filter(function (c) { return c.at === y || c.at === today; }).map(function (c) { return c.name; });
    var left = ((state.plan && state.plan.days) || []).filter(function (d) {
      var r = d.date === y && !d.done ? dayRecipe(d) : null;
      return r && cooked.indexOf(r.name) < 0 && planKey(d) > seen;
    }).sort(function (a, b) { return MEAL_ORDER.indexOf(a.meal || 'dinner') - MEAL_ORDER.indexOf(b.meal || 'dinner'); });
    return left[left.length - 1] || null;
  }
  function ateChip() {
    var d = ateAsk(), r = d && dayRecipe(d);
    if (!r) return '';
    var word = '어제 ' + (mealLabel(d) ? mealLabel(d) + ' ' : '') + (d.label || r.name);
    return '<div class="festive ate"><button type="button" class="festive-main" data-action="ate-yes" data-value="' + planKey(d) + '" aria-label="' + esc(word) + ', 해 먹었으면 눌러서 쓴 재료 정리하기"><span aria-hidden="true">' + C.dishEmoji(r.name) + '</span> 어제 ' + esc(d.label || r.name) + '?</button>' +
      '<button type="button" class="festive-x" data-action="ate-no" aria-label="안 먹었어요, 그만 묻기">' + icon('close') + '</button></div>';
  }
  /** 재료 목록을 밀어내지 않게 정리 단추 옆에 한 줄짜리 작은 단추로. slim: 옆에 다른 단추가 있을 때 */
  function festiveChip(slim) {
    var f = C.festiveNext(today)[0];
    if (!f || f.left > f.early) return '';
    try { if (localStorage.getItem(FESTIVE_KEY) === f.date) return ''; } catch (e) { /* 무시 */ }
    var d = festiveDishes(f)[0];
    if (!d) return '';
    return '<div class="festive"><button type="button" class="festive-main" data-action="festive-open" data-value="' + f.key + '" aria-label="' + esc(festiveLeft(f) + ', ' + d.name + ' 어때요?') + '"><span aria-hidden="true">' + f.emoji + '</span> ' + esc(festiveLeft(f)) + (slim ? '' : ' <span class="hint">' + esc(d.name) + ' 어때요?</span>') + '</button>' +
      '<button type="button" class="festive-x" data-action="festive-hide" data-value="' + f.date + '" aria-label="' + esc(f.name) + ' 안내 닫기">' + icon('close') + '</button></div>';
  }
  function openFestive(key) {
    ui.sheet = { type: 'festive', key: key, returnFocus: document.activeElement };
    renderSheet();
  }
  function festiveMiss(r) {
    var m = C.matchRecipes([r], state.items, today, soonDays(), D.SYNONYMS)[0];
    return buyNames(m ? m.missing : r.ingredients);
  }
  function renderFestiveSheet() {
    var f = C.festiveNext(today, ui.sheet.key), dishes = f ? festiveDishes(f) : [];
    var day = f ? C.formatShortDate(f.date) : '';
    var body = '<p class="hint row-tip">' + esc(day) + (f && f.left ? f.left === 1 ? ', 내일이에요' : ', ' + C.daysText(f.left) + ' 남았어요' : ', 오늘이에요') + infoTip('없는 재료를 장보기에 담거나, 그날 식단에 넣을 수 있어요. 양념은 빼고 보여 줘요.', '명절 음식 안내') + '</p><ul class="festive-list">' + dishes.map(function (r) {
      var miss = festiveMiss(r), buy = miss.filter(function (n) { return !inShoppingList(n); });
      var planned = activePlan() && state.plan.days.some(function (d) { return d.date === f.date && (d.recipeId === r.id || d.label === r.name); });
      return '<li><span class="pick-dish" aria-hidden="true">' + C.dishEmoji(r.name) + '</span><div><strong>' + esc(r.name) + '</strong><p class="hint">' + (!miss.length ? '재료가 다 있어요' : esc(miss.join(', ')) + (buy.length ? ' 없어요' : ' 장보기에 있어요')) + '</p>' +
        '<div class="row-wrap">' + (buy.length ? '<button class="btn btn-sm btn-primary" data-action="festive-buy" data-key="' + esc(r.id) + '" aria-label="' + esc(r.name) + ' 재료 ' + buy.length + '개 장보기에 담기">' + buy.length + '개 담기</button>' : '') +
        (planned ? '<span class="hint festive-in">📅 식단에 있어요</span>' : '<button class="btn btn-sm" data-action="festive-plan" data-key="' + esc(r.id) + '" aria-label="' + esc(r.name) + ' 식단에 넣기">식단에 넣기</button>') + '</div></div></li>';
    }).join('') + '</ul>';
    return sheetFrame((f ? f.emoji + ' ' + esc(f.name) + ' 음식' : '명절 음식'), body, '<span class="spacer"></span><button class="btn btn-primary" data-action="close-sheet">닫기</button>');
  }

  /** 기한이 가까운 재료를 가장 많이 쓰는 요리 하나 */
  function todaysPick() {
    var plan = activePlan();
    var left = plan ? plan.days.filter(function (d) { return d.date === today && (d.recipeId || d.label) && !d.done; }) : [];
    // 오후에는 지난 아침 대신 다가오는 끼니를 보여 줘요. 남은 끼니가 없으면 못 적은 끼니를 적을 수 있게 그대로 둬요.
    var gone = C.passedMeals(new Date().getHours());
    var todayPlan = left.filter(function (d) { return gone.indexOf(d.meal || 'dinner') < 0; })[0] || left[0] || null;
    var planned = dayRecipe(todayPlan), pName = planned ? todayPlan.label || planned.name : '';
    if (todayPlan && !planned && todayPlan.label) {
      return '<section class="pick" aria-label="오늘 식단"><span class="pick-dish" aria-hidden="true">' + (C.dishEmoji(todayPlan.label) || '🍽️') + '</span><div class="pick-txt"><span class="pick-label">오늘 ' + (mealLabel(todayPlan) || '식단') + '</span>' +
        '<strong>' + esc(todayPlan.label) + '</strong><span class="hint">직접 적어 둔 메뉴예요</span></div>' +
        '<div class="row-wrap"><button class="btn btn-sm btn-primary" data-action="plan-cook" data-index="' + plan.days.indexOf(todayPlan) + '">먹었어요</button>' +
        '<button class="btn btn-sm" data-action="nav" data-view="plan">식단 보기</button></div></section>';
    }
    if (planned) {
      var pm = C.matchRecipes([planned], state.items, today, soonDays(), D.SYNONYMS)[0], pOld = pm ? pm.missing.filter(staleItem) : [], pLack = pm ? buyNames(pm.missing.filter(function (x) { return !staleItem(x); })) : [];
      return '<section class="pick" aria-label="오늘 식단"><span class="pick-dish" aria-hidden="true">' + C.dishEmoji(pName) + '</span><div class="pick-txt"><span class="pick-label">오늘 ' + (mealLabel(todayPlan) || '식단') + '</span>' +
        '<strong>' + esc(pName) + '</strong><span class="hint">' + (planned.minutes ? planned.minutes + '분, ' : '') + (pLack.length ? '🛒 ' + esc(pLack.join(', ')) + ' 없어요' : '재료 ' + esc(planned.ingredients.join(', '))) + '</span>' +
        (pOld.length ? '<span class="hint pick-old">⚠️ ' + esc(C.missingSay(pOld, staleItem)) + '</span>' : '') + '</div>' +
        '<div class="row-wrap"><button class="btn btn-sm btn-primary" data-action="plan-cook" data-index="' + plan.days.indexOf(todayPlan) + '">요리했어요</button>' +
        '<button class="btn btn-sm" data-action="nav" data-view="plan">식단 보기</button></div></section>';
    }
    var m = C.forMeal(C.matchRecipes(okRecipes(), state.items, today, soonDays(), D.SYNONYMS).filter(function (x) { return x.urgentCount > 0; }), C.mealAsked('', new Date().getHours()))[0];
    if (!m) return '';
    var urgent = m.have.filter(function (h) { return h.urgent; }).map(function (h) {
      return h.item;
    }).sort(function (a, b) { return C.daysLeft(a, today) - C.daysLeft(b, today); }).map(function (it) { return it.name; });
    // 기한이 지난 재료는 아래 줄에서 따로 말하니, 여기서는 정말 없는 것만 이름으로 알려요
    var noneN = buyNames(m.missing.filter(function (x) { return !staleItem(x); }));
    return '<section class="pick" aria-label="오늘의 추천 요리"><span class="pick-dish" aria-hidden="true">' + C.dishEmoji(m.recipe.name) + '</span><div class="pick-txt"><span class="pick-label">오늘 해 먹기 좋은 요리</span>' +
      '<strong>' + esc(m.recipe.name) + '</strong>' +
      '<span class="hint">' + esc(urgent.slice(0, 2).join('·')) + (urgent.length > 2 ? ' 외 ' + (urgent.length - 2) : '') + ' 먼저 쓰기</span>' + (noneN.length ? '<span class="hint">🛒 ' + esc(noneN.slice(0, 2).join(', ')) + (noneN.length > 2 ? ' 외 ' + (noneN.length - 2) + '개' : '') + ' 없어요</span>' : '') +
      (m.missing.some(staleItem) ? '<span class="hint pick-old">⚠️ ' + esc(C.missingSay(m.missing.filter(staleItem), staleItem)) + '</span>' : '') + '</div>' +
      '<button class="btn btn-sm" data-action="show-recipe" data-key="' + esc(m.recipe.id) + '" aria-label="' + esc(m.recipe.name) + ' 레시피 보기">레시피</button></section>';
  }

  function tile(key, n, label, cls) {
    var pressed = ui.status === key || (key === 'all' && ui.status === 'all');
    return '<button class="magnet ' + cls + (n ? ' has-count' : '') + '" data-action="status" data-value="' + key + '" aria-pressed="' + pressed + '">' +
      '<span class="magnet-num">' + n + '</span><span class="magnet-label">' + esc(label) + '</span></button>';
  }

  function segBtn(key, label, count) {
    return '<button data-action="location" data-value="' + key + '" aria-pressed="' + (ui.location === key) + '">' +
      esc(label) + ' <span class="count">' + count + '</span></button>';
  }

  function opt(value, label, current) {
    return '<option value="' + esc(value) + '"' + (value === current ? ' selected' : '') + '>' + esc(label) + '</option>';
  }

  /** 빈 냉장고에서 눌러 고르는, 집마다 흔히 있는 재료 */
  var STARTER = ['계란', '우유', '김치', '두부', '대파', '양파', '감자', '마늘', '돼지고기', '사과', '햄', '참치캔', '라면', '쌀', '고추장', '된장', '간장', '참기름'];
  var STARTER_QTY = { '계란': '10개', '양파': '3개', '감자': '3개', '사과': '3개', '라면': '3봉' };

  function renderFridgeResults() {
    var items = fridgeItems();
    var filtered = C.filterItems(items, { location: ui.location, category: ui.category, query: ui.query, status: ui.status }, today, soonDays());
    var list = C.sortItems(filtered, ui.sort, today);

    if (!items.length) {
      var picked = ui.starter || [];
      return '<div class="empty"><strong>냉장고가 비어 있어요</strong><p class="row-tip"><span>집에 있는 걸 눌러 골라 주세요.</span>' +
        infoTip('흔한 양과 오늘 산 기준의 기한으로 넣어요. 산 지 좀 됐다면 넣은 뒤 재료를 눌러 고쳐 주세요.', '골라 넣기 안내') + '</p>' +
        '<div class="chips wrap empty-chips">' + STARTER.map(function (n) {
          var pr = C.findPreset(n, D.PRESETS);
          return '<button type="button" class="chip" data-action="starter-pick" data-value="' + esc(n) + '" aria-pressed="' + (picked.indexOf(n) >= 0) + '">' + (pr && pr.emoji ? foodPic(pr.name, pr.emoji) + ' ' : '') + esc(n) + '</button>';
        }).join('') + '</div>' +
        (picked.length ? '<button class="btn btn-primary starter-go" data-action="starter-add">' + picked.length + '개 냉장고에 넣기</button>' : '') +
        '<div class="empty-actions"><button class="btn" data-action="add-item">' + icon('plus') + '직접 적기</button>' +
        '<button class="btn" data-action="voice-open">🎤 말로 넣기</button></div>' + loginHint('link-btn empty-login') + '</div>';
    }
    if (!list.length) {
      return '<div class="empty"><strong>조건에 맞는 재료가 없어요</strong><p>검색어나 거르기 조건을 바꿔 보세요.</p>' +
        '<button class="btn" data-action="reset-filters">조건 모두 풀기</button></div>';
    }

    // 상태별로 나누지 않고 고른 정렬대로 한 목록으로 보여 줘요. 기한 상태는 오른쪽 D-day 색으로 보여요.
    // 기한 지난 재료가 2개 이상이면 한 번에 정리하는 칩을 목록 위에 보여 줘요(되돌리기 가능).
    var expiredN = items.filter(function (x) { return C.daysLeft(x, today) < 0; }).length;
    // 정리할 거리가 여럿이어도 목록을 밀어내지 않게 한 줄로 두고, 까닭은 열린 창의 ⓘ에 적어요.
    var chip = function (act, label, cls) { return '<button class="sweep-chip' + (cls || '') + '" data-action="' + act + '">' + label + '</button>'; };
    var wrongN = wrongDates().length, nameN = wrongNames().length, sameN = sameLots().length, tidyN = (expiredN >= 2) + (wrongN > 0) + (nameN > 0) + (sameN > 0);
    // 찾거나 거르는 중에는 명절 안내를 쉬어요
    var feast = ui.query || ui.status !== 'all' || ui.category !== 'all' || ui.location !== 'all' ? '' : ateChip() || festiveChip(tidyN > 0), many = tidyN + (feast ? 1 : 0) > 1;
    var sweep = (expiredN >= 2 ? chip('sweep-expired', '🧹 기한 지난 ' + expiredN + '개' + (many ? ' 정리' : ' 한 번에 정리')) : '') +
      (wrongN ? chip('datefix-open', (many ? '📅 기한 확인 ' : '📅 기한을 다시 볼 재료 ') + wrongN + '개', ' is-date') : '') +
      (nameN ? chip('namefix-open', (many ? '🏷️ 이름 정리 ' : '🏷️ 이름을 정리할 재료 ') + nameN + '개', ' is-date') : '') +
      (sameN ? chip('samelot-open', (many ? '🧩 합치기 ' : '🧩 두 줄로 나뉜 재료 ') + sameN + '개', ' is-date') : '') + feast;
    if (sweep) sweep = '<div class="sweep-row' + (many ? ' is-many' : '') + '">' + sweep + '</div>';
    return sweep + '<ul class="items">' + list.map(itemRow).join('') + '</ul>';
  }

  function itemRow(it) {
    var left = C.daysLeft(it, today);
    var st = C.freshness(left, soonDays());
    // 남은 날은 오른쪽 D-day가 보여 주니, 아래 줄은 짧게: "냉장 1봉" + 메모 꼬리표
    var meta = [(currentFridge() === 'all' && fridgeById(it.fridgeId) ? fridgeById(it.fridgeId).name + ' · ' : '') + (ui.location === 'all' ? D.locationLabel(it.location) + ' ' : '') + C.formatQty(it.qty, it.unit)];
    // 짧은 메모는 이름 옆 꼬리표로, 긴 메모는 아래 줄에
    var tag = it.memo && it.memo.length <= 14 ? it.memo : '';
    if (it.memo) { if (!tag) meta.push(it.memo); }
    // 같은 이름이 여러 개면(우유 3개) 산 날로 서로 구분해요.
    else if (C.isISODate(it.boughtAt) && state.items.some(function (o) { return o !== it && o.name === it.name; })) meta.push(C.formatShortDate(it.boughtAt).replace(/\(.\)$/, '') + ' 산');
    var finishes = C.isBulkUnit(it.unit) || Number(it.qty) <= 1;
    var useLabel = finishes ? '다 먹음' : '−1' + it.unit;
    var useAria = finishes ? it.name + ' 다 먹음' : it.name + ' 1' + it.unit + ' 먹음';
    return '<li class="item st-' + st + ' loc-' + it.location + '">' +
      '<button class="item-main" data-action="open-item" data-id="' + esc(it.id) + '">' +
      '<span class="item-emoji" aria-hidden="true">' + itemPic(it) + '</span>' +
      '<span class="item-body"><span class="item-name">' + esc(it.name) + (function () { var lt = (state.lowAlerts || {})[C.canonical(it.name, D.SYNONYMS)]; return lt ? ' <span class="low-bell" title="' + esc(C.formatQty(lt, it.unit)) + ' 이하로 남으면 알려 드려요">🔔' + esc(String(lt)) + '</span>' : ''; })() + (it.openedAt ? ' <span class="opened-tag" title="' + esc(formatDate(it.openedAt)) + ' ' + openWord(it.name) + '">' + openWord(it.name) + '</span>' : '') + (tag ? ' <span class="memo-tag">' + esc(tag) + '</span>' : '') + '</span><span class="item-meta">' + meta.map(function (m) { return '<span class="mp' + (m.length > 14 ? ' mp-long' : '') + '">' + esc(m) + '</span>'; }).join(' ') + '</span></span>' +
      '<span class="tape" title="' + esc(C.leftText(left)) + '"><span class="sr-only">' + esc(C.leftText(left)) + '</span><span aria-hidden="true">' + esc(C.dday(left)) + '</span></span>' +
      '</button>' +
      // 기한이 지난 재료는 '버림'이 먼저예요(먹었으면 눌러서 열고 '다 먹음').
      (left < 0
        ? '<button class="item-use is-waste" data-action="finish" data-kind="wasted" data-id="' + esc(it.id) + '" aria-label="' + esc(it.name + ' 버림') + '">🗑️ 버림</button>'
        : '<button class="item-use" data-action="use-one" data-id="' + esc(it.id) + '" aria-label="' + esc(useAria) + '">' + esc(useLabel) + '</button>') +
      '</li>';
  }

  /* ---------- 화면: 장보기 ---------- */

  /** 🐷 알뜰 장보기: 하나만 더 사면 되는 요리를 많이 여는 재료(예산을 정했으면 이번 주 쓸 돈 안에서) */
  function renderBestBuys() {
    var b = budgetNow();
    var money = b ? Math.max(0, Math.min(b.left, b.perDay * 7)) : null;
    if (b && !money) return '';
    var buys = C.bestBuys(recipeMatches(), state.purchases, money, 4, onShoppingAtAll, D.SYNONYMS);
    if (!buys.length) return '';
    var sum = buys.reduce(function (a, x) { return a + x.price; }, 0);
    return '<div class="best-buys"><p class="suggest-title row-tip"><span class="t-ic">🐷</span>이것만 사면 요리가 늘어요' +
      infoTip('냉장고 재료에 하나만 더하면 되는 요리를 많이 여는 재료를 값 대비로 골랐어요.' + (b ? ' 이번 주 쓸 돈(' + won(money) + ') 안에서 골라요.' : ' 기록 탭에서 한 달 식비를 정하면 예산 안에서 골라 드려요.') + ' 값은 내가 산 값, 없으면 흔한 값이에요.', '알뜰 장보기 안내') +
      ' <span class="hint">모두 약 ' + won(sum) + '</span></p><div class="chips buy-row">' +
      buys.map(function (x) {
        var pr = C.findPreset(x.name, D.PRESETS);
        return '<button class="buy-chip" data-action="shop-add-name" data-name="' + esc(x.name) + '" title="' + esc(x.dishes.join(', ')) + '"><span class="buy-pic" aria-hidden="true">' + (pr && pr.emoji ? foodPic(pr.name, pr.emoji) : '🛒') + '</span>' +
          '<span class="buy-txt"><strong>＋ ' + esc(x.name) + ' <span class="hint">' + (x.guessed ? '약 ' : '') + shortWon(x.price) + '원</span></strong> <span class="hint">' + esc(x.dishes[0]) + (x.dishes.length > 1 ? ' 외 ' + (x.dishes.length - 1) : '') + '</span></span></button>';
      }).join('') + '</div></div>';
  }

  function renderShopping() {
    var html = '<h1 class="view-title">장보기</h1>';
    html += '<form class="add-row" id="shop-form" autocomplete="off">' +
      '<label class="sr-only" for="shop-input">살 것</label>' +
      '<input class="input" id="shop-input" maxlength="300" placeholder="예: 대파, 두부 2모">' +
      '<button class="btn btn-primary" type="submit">추가</button></form>';

    html += '<div class="shop-tools">' + renderSets() + (pickList(state.shopping.filter(function (x) { return !x.done; })).length ? '<button class="pick-open" data-action="shop-pick-open">👀 고르는 법</button>' : '') + '</div>';
    // 추천(이것만 사면·최근 다 먹은 재료)은 살 것 목록 아래에 둬요. 목록이 먼저 보이게.
    var extras = renderBestBuys();

    var sugg = C.shoppingSuggestions(state.history, state.items, state.shopping, today, 14, D.SYNONYMS);
    if (sugg.length) {
      extras += '<div><p class="suggest-title">최근 다 먹은 재료</p><div class="chips wrap">' +
        sugg.map(function (s) {
          return '<button class="chip" data-action="shop-add-name" data-name="' + esc(s.name) + '">' + icon('plus') + (s.emoji ? foodPic(s.name, s.emoji) + ' ' : '') + esc(s.name) + '</button>';
        }).join('') + '</div></div>';
    }

    var todo = state.shopping.filter(function (s) { return !s.done; });
    var done = state.shopping.filter(function (s) { return s.done; });

    if (!state.shopping.length) {
      html += '<div class="empty"><strong>살 것이 없어요</strong><p>자주 사는 것을 눌러 바로 담아 보세요.</p>' +
        '<div class="chips wrap empty-chips">' + C.oftenBuys(state, COMMON_BUYS, D.PRESETS, D.SYNONYMS, 6).map(function (n) {
          var pr = C.findPreset(n, D.PRESETS);
          return '<button type="button" class="chip" data-action="voice-try" data-value="' + esc(n + ' 장보기에 넣어줘') + '">' + (pr && pr.emoji ? foodPic(pr.name, pr.emoji) + ' ' : '') + esc(n) + '</button>';
        }).join('') + '</div></div>';
      return html + (extras ? '<div class="shop-extras">' + extras + '</div>' : '');
    }

    if (todo.length) {
      var est = todo.reduce(function (a, x) { return a + (lineCost(x) || 0); }, 0);
      var bs = budgetNow();
      if (est) {
        html += '<p class="shop-est"><span class="nowrap">예상 <strong>약 ' + won(est) + '</strong></span>' + (bs ? ' · <span class="nowrap">이번 달 남은 식비 ' + won(bs.left) + '</span>' + (bs.left < est ? ' <span class="bad-txt">모자라요</span>' : '') : '') +
          infoTip('내가 산 값(없으면 흔한 값)으로 짐작했어요. \'두부 3모\'처럼 적은 양만큼 곱하고, 값을 모르는 건 빼고 더했어요. 이름 옆의 값은 지난번에 산 값이에요. 그때 산 양이 다르면 값도 달라요.', '예상 금액 안내') + '</p>';
      }
      html += '<div class="section-head"><h2 class="section-title">살 것 ' + todo.length + '</h2>' +
        (todo.length >= 3 ? '<button class="btn btn-ghost btn-sm" data-action="shop-group" aria-pressed="' + shopGrouped() + '">🛒 코너별</button>' : '') +
        '<button class="btn btn-ghost btn-sm" data-action="shop-share">' + icon('share') + '목록 보내기</button></div>' +
        renderShopTodo(todo);
    }
    // 산 것은 살 것 바로 아래에 둬요. 마트에서 체크하고 바로 냉장고에 넣을 수 있게.
    if (done.length) {
      var canStock = stockPlan(done).items.length;
      html += '<div class="section-head bought-head"><h2 class="section-title row-tip">산 것 ' + done.length + infoTip('냉장고에 넣으면 이 목록에서 빠져요. 모두 넣기는 흔한 양과 보관 기한으로 넣으니, 넣은 뒤 냉장고에서 눌러 고칠 수 있어요. 휴지처럼 음식이 아닌 것은 목록에서만 빠져요.', '산 것 안내') + '</h2>' +
        '<button class="btn btn-ghost btn-sm" data-action="shop-clear-done" aria-label="산 것 목록에서 지우기">지우기</button>' +
        (canStock > 1 ? '<button class="btn btn-sm btn-primary" data-action="shop-stock-all">모두 냉장고에 넣기</button>' : '') + '</div><ul class="shop-list">' + done.map(shopRow).join('') + '</ul>';
    }
    if (extras) html += '<div class="shop-extras">' + extras + '</div>';
    return html;
  }

  /** 산 것을 냉장고 재료로 바꿔 본 결과 */
  /** 급한 순서: 기한이 없는 것은 맨 뒤 */
  function byLeft(a, b) { var x = C.daysLeft(a, today), y = C.daysLeft(b, today); return (x === null ? 1e6 : x) - (y === null ? 1e6 : y); }
  function stockPlan(done) { return C.stockShopping(done, { presets: D.PRESETS, nonFood: D.NON_FOOD, today: today, base: shopBase }); }
  function stockItem(c) { return C.normalizeItem({ name: c.name, emoji: c.emoji, category: c.category, location: c.location, qty: c.qty, unit: c.unit, boughtAt: today, expiresAt: c.expiresAt, memo: '', fridgeId: targetFridge(), addedAt: Date.now() }); }
  /** 코너별로 묶을지: 직접 고르지 않았으면 6개부터 묶어요. 장 보며 체크하는 동안 순서가 바뀌지 않게 산 것까지 세요. */
  function shopGrouped() { return typeof state.settings.shopGroup === 'boolean' ? state.settings.shopGroup : state.shopping.length >= 6; }

  /** 살 것: 마트 코너 순서로 묶어 보여 줘요(끌 수 있음). */
  function renderShopTodo(todo) {
    if (todo.length < 3 || !shopGrouped()) return '<ul class="shop-list">' + todo.map(shopRow).join('') + '</ul>';
    var emo = {};
    D.CATEGORIES.forEach(function (c) { emo[c.name] = c.emoji; });
    return C.groupShopping(todo, D.PRESETS).map(function (g) {
      return '<h3 class="aisle"><span aria-hidden="true">' + esc(emo[g.category] || '📦') + '</span> ' + esc(g.category) + ' <span class="sub">' + g.items.length + '</span></h3>' +
        '<ul class="shop-list">' + g.items.map(shopRow).join('') + '</ul>';
    }).join('');
  }

  var STARTER_SETS = [
    { emoji: '🍳', name: '아침 기본', items: ['달걀', '우유', '식빵', '바나나'] },
    { emoji: '🍲', name: '찌개 재료', items: ['두부', '애호박', '양파', '대파', '감자'] },
    { emoji: '🥗', name: '샐러드', items: ['양상추', '방울토마토', '오이', '닭가슴살'] },
    { emoji: '🍜', name: '라면 친구', items: ['라면', '달걀', '대파', '김치'] }
  ];

  function renderSets() {
    var todo = state.shopping.filter(function (s) { return !s.done; });
    var mine = state.sets || [];
    var chip = function (st, attrs) {
      var left = st.items.filter(function (n) { return !inShoppingList(n); }).length;
      return '<button class="chip set-chip" ' + attrs + ' aria-label="' + esc(st.name + ' 세트 담기: ' + st.items.join(', ')) + '">' +
        '<span aria-hidden="true">' + esc(st.emoji) + '</span>' + esc(st.name) + ' <span class="sub">' + (left || '✓') + '</span></button>';
    };
    // 세트는 접어 두고 필요할 때 펼쳐요.
    var html = '<details class="sets sets-fold"' + (ui.setsOpen ? ' open' : '') + '><summary class="suggest-title"><span class="t-ic">🧺</span>장보기 세트 <span class="hint">' + (mine.length || STARTER_SETS.length) + '</span></summary>' +
      '<p class="hint row-tip sets-tip">누르면 한 번에 담겨요' + infoTip('자주 같이 사는 재료 묶음이에요. 옆 숫자는 아직 장보기 목록에 없는 재료 수예요. ✓는 모두 목록에 있다는 뜻이에요.', '장보기 세트 안내') + '</p><div class="chips wrap">';
    html += mine.map(function (st) {
      return '<span class="set-wrap">' + chip(st, 'data-action="set-use" data-id="' + esc(st.id) + '"') +
        '<button class="set-del" data-action="set-delete" data-id="' + esc(st.id) + '" aria-label="' + esc(st.name) + ' 세트 지우기">✕</button></span>';
    }).join('');
    if (!mine.length) html += STARTER_SETS.map(function (st, i) { return chip(st, 'data-action="set-use-starter" data-index="' + i + '"'); }).join('');
    if (todo.length >= 2 && mine.length < 20) html += '<button class="chip chip-add" data-action="set-save">＋ 지금 목록 저장</button>';
    return html + '</div></details>';
  }

  function useSet(st) {
    var add = st.items.filter(function (n) { return !inShoppingList(n); });
    if (!add.length) { showToast(st.name + ' 재료는 모두 목록에 있어요.'); return; }
    commit(function () {
      add.slice().reverse().forEach(function (n) { state.shopping.unshift({ id: C.uid(), name: n, done: false, addedAt: Date.now() }); });
    }, { msg: st.emoji + ' ' + st.name + ' ' + add.length + '개를 장보기 목록에 담았어요.' });
  }

  /** 마트에서 지금 값과 견줄 수 있게 지난번에 낸 값 */
  function paidTag(s) {
    var l = s.done ? null : C.lastPaid(shopBase(s.name) || s.name, state.purchases, D.SYNONYMS);
    return l ? '<span class="shop-paid"><span class="sr-only">지난번에 산 값 </span>' + (l.name ? esc(l.name) + ' ' : '') + won(l.price) + '</span>' : '';
  }

  /** 살 것 이름 아래 작은 표시: 집에 있는 양(누르면 그 재료), 요즘 자주 버린 재료(누르면 오래 두는 법) */
  function shopTags(s, preset) {
    if (s.done) return '';
    var base = shopBase(s.name) || s.name, home = C.atHome(base, state.items, today, D.SYNONYMS), n = preset ? C.oftenWasted(base, state.history, today, D.SYNONYMS) : 0;
    var html = (home ? '<button class="shop-tag" data-action="open-item" data-id="' + esc(home.id) + '" aria-label="집에 ' + esc((home.name ? home.name + ' ' : '') + home.text) + ' 있어요. 자세히 보기">🏠 ' + esc((home.name ? home.name + ' ' : '') + home.text) + ' 있음</button>' : '') +
      (n ? '<button class="shop-tag is-bad" data-action="keep-tip" data-value="' + esc(preset.name) + '" aria-label="' + esc(base) + ' 요즘 ' + n + '번 버렸어요. 오래 두는 법 보기">🗑️ ' + n + '번 버림</button>' : '');
    return html ? '<span class="shop-tags">' + html + '</span>' : '';
  }

  /** 살 것 가운데 고르는 법을 아는 것. 요령이 같은 재료(상추·깻잎)는 한 줄로 묶어요 */
  function pickList(todo) {
    var out = [];
    todo.forEach(function (s) {
      var n = shopBase(s.name) || s.name, tip = D.pickTip(n);
      if (!tip) return;
      var same = out.filter(function (o) { return o.tip === tip; })[0];
      if (!same) out.push({ names: [n], tip: tip });
      else if (same.names.indexOf(n) < 0) same.names.push(n);
    });
    return out;
  }
  function renderPickSheet() {
    var list = pickList(state.shopping.filter(function (s) { return !s.done; }));
    var body = '<ul class="pick-tips">' + list.map(function (o) {
      return '<li><strong>' + o.names.map(function (n) { var p = C.findPreset(n, D.PRESETS); return (p && p.emoji ? foodPic(p.name, p.emoji) + ' ' : '') + esc(n); }).join(', ') + '</strong><span>' + esc(o.tip) + '</span></li>';
    }).join('') + '</ul>';
    return sheetFrame('👀 고르는 법', '<p class="pick-note">살 것 ' + list.reduce(function (a, o) { return a + o.names.length; }, 0) + '개' + infoTip('지금 장보기 목록에 있는 것만 모았어요. 널리 알려진 요령이라 품종이나 철에 따라 다를 수 있어요.', '고르는 법 안내') + '</p>' + body, '<button class="btn btn-primary" data-action="close-sheet">닫기</button>');
  }

  /** 장보기 한 줄의 예상 값(적은 양만큼) */
  /** 가계부 값을 고칠 때 그날 산 재료의 가격도 함께 고쳐요(commit 안에서 불러요) */
  function applyReprice(list) {
    state.items = state.items.map(function (x) {
      var hit = list.filter(function (v) { return v.id === x.id; })[0];
      return hit ? Object.assign({}, x, { unitPrice: hit.unitPrice }) : x;
    });
  }
  /** 재료 값을 고칠 때 그날 가계부 줄도 함께 고쳐요(commit 안에서 불러요) */
  function applyRow(fix) {
    if (fix) state.purchases = state.purchases.map(function (p) { return p.id === fix.id ? Object.assign({}, p, { price: fix.price }) : p; });
  }
  function lineCost(s) { return C.lineCost(s.name, s.qty, state.purchases, D); }

  function shopRow(s) {
    var preset = C.itemPreset(s.name, D.PRESETS, null, '샀어');
    var em = preset ? '<span class="shop-emoji" aria-hidden="true">' + foodPic(preset.name, preset.emoji) + '</span>' : '';
    return '<li class="shop-item' + (s.done ? ' is-done' : '') + '">' +
      '<button class="check" role="checkbox" aria-checked="' + s.done + '" data-action="shop-toggle" data-id="' + esc(s.id) + '" aria-label="' + esc(s.name) + ' 샀어요">' + (s.done ? icon('check') : '') + '</button>' +
      '<span class="shop-name" data-action="shop-toggle" data-id="' + esc(s.id) + '">' + em + '<span class="shop-text">' + esc(s.name) + (s.qty ? ' <span class="hint">' + esc(C.amountText(s.qty)) + '</span>' : '') + '</span></span>' + shopTags(s, preset) + paidTag(s) +
      (!s.done && broadOf(s) ? '<button class="btn btn-sm broad-go" data-action="broad-open" data-id="' + esc(s.id) + '" aria-label="' + esc(s.name) + ' 무엇을 살지 고르기">고르기</button>' : '') +
      (s.done && !stockPlan([s]).goods.length ? '<button class="btn btn-sm" data-action="shop-stock" data-id="' + esc(s.id) + '" aria-label="' + esc(s.name) + ' 냉장고에 넣기"><span class="wide-only">냉장고에</span>넣기</button>' : '') +
      '<button class="icon-btn" data-action="shop-delete" data-id="' + esc(s.id) + '" aria-label="' + esc(s.name) + ' 지우기">' + icon('close') + '</button>' +
      '</li>';
  }

  /* ---------- 넓은 말('과일'·'국거리')에서 살 것 고르기 ---------- */

  function broadOf(s) { return C.broadKey(shopBase(s.name) || s.name, D) || C.broadKey(s.name, D); }
  function openBroad(key, id) {
    ui.sheet = { type: 'broad', key: key, id: id || '', picked: [], returnFocus: document.activeElement };
    renderSheet();
  }
  function renderBroadSheet() {
    var s = ui.sheet;
    var picks = C.broadPicks(s.key, D, {
      month: Number(today.slice(5, 7)), purchases: state.purchases, synonyms: D.SYNONYMS,
      has: function (n) { return inShoppingList(n) ? 'list' : itemsByName(n).length ? 'home' : ''; }
    });
    var cost = s.picked.reduce(function (a, n) { return a + (C.priceGuess(n, state.purchases, D.SYNONYMS) || 0); }, 0);
    var body = '<p class="hint row-tip">살 것을 눌러 고르세요.' + infoTip('자주 산 것과 제철인 것을 앞에 보여 줘요. 이미 장보기에 있는 것은 빼고, 집에 있는 것은 뒤에 둬요.', '고르기 안내') + '</p>' +
      '<div class="chips wrap broad-chips">' + picks.map(function (p) {
        var pr = C.itemPreset(p.name, D.PRESETS, null, '샀어');
        var tag = p.on === 'home' ? '집에 있음' : p.times >= 2 ? '자주 사요' : p.season ? '제철' : '';
        return '<button type="button" class="chip" data-action="broad-pick" data-value="' + esc(p.name) + '" aria-pressed="' + (s.picked.indexOf(p.name) >= 0) + '">' + (pr && pr.emoji ? foodPic(pr.name, pr.emoji) + ' ' : '') + esc(p.name) + (tag ? ' <span class="sub">' + tag + '</span>' : '') + '</button>';
      }).join('') + '</div>' + (picks.length ? '' : '<p class="hint">고를 것이 모두 장보기에 있어요.</p>');
    return sheetFrame('🛒 ' + esc(s.key) + ', 뭐 살까요?', body, (cost ? '<span class="hint broad-cost">약 ' + won(cost) + '</span>' : '') + '<span class="spacer"></span><button class="btn btn-primary" data-action="broad-add"' + (s.picked.length ? '' : ' disabled') + '>' + (s.picked.length ? s.picked.length + '개 담기' : '담기') + '</button>');
  }

  /* ---------- 화면: 식단 ---------- */

  /** 오늘 이후 날이 남아 있는 식단만 씁니다. */
  function activePlan() {
    var p = state.plan;
    if (!p || !p.days.length) return null;
    return p.days[p.days.length - 1].date >= today ? p : null;
  }

  /** 식단 칸 이름: 저녁은 날짜, 아침·점심은 '날짜|끼니' */
  function planKey(d) { return C.slotKey(d.date, d.meal); }
  function planMealsSetting() { return C.normalizeMeals(state.settings.meals); }
  /** 여러 끼니를 짤 때만 '아침'·'점심'·'저녁' 이름을 붙입니다. */
  function mealLabel(d) {
    return planMealsSetting().length > 1 || (d.meal && d.meal !== 'dinner') ? C.MEAL_LABEL[d.meal || 'dinner'] : '';
  }
  function planDayIndex(key) {
    var p = state.plan;
    if (!p) return -1;
    for (var i = 0; i < p.days.length; i++) if (planKey(p.days[i]) === key) return i;
    return -1;
  }

  /** 다 먹은 날은 이미 냉장고에서 재료를 뺐으니, 다시 계산할 때는 재료를 쓰지 않는 날로 둡니다. */
  function planFixedFor(exceptIndex) {
    var fixed = {};
    state.plan.days.forEach(function (d, i) {
      if (i === exceptIndex || d.date < today) return;
      fixed[planKey(d)] = d.done ? null : d.recipeId;
    });
    return fixed;
  }

  function doneRecipeIds() {
    return state.plan ? state.plan.days.filter(function (d) { return d.done && d.recipeId; }).map(function (d) { return d.recipeId; }) : [];
  }

  /**
   * '두부로 식단 짜 줘': 말한 재료가 든 요리를 먼저 놓을 칸. 한 가지면 두 끼까지(이틀은 띄워서), 여러 가지면 한 끼씩이에요.
   * 두 번째 끼니는 집에 있는 만큼으로 될 때만 넣어요. 반환: [{ slot, recipeId, food }]
   */
  function placeUse(use, pool, planOpts, fixed) {
    var fx = Object.assign({}, fixed), out = [], K = function (n) { return C.canonical(n, D.SYNONYMS); };
    use.forEach(function (food) {
      if (out.some(function (o) { return hasAny(findRecipe(o.recipeId), [food]); })) { out.push({ food: food, also: true }); return; }
      var can = pool.filter(function (r) { return hasAny(r, [food]) && !out.some(function (o) { return o.recipeId === r.id; }); }), first = null;
      if (!can.length) return;
      C.planMeals(planOpts(can, fx)).days.some(function (d) {
        var k = planKey(d);
        if (!d.recipeId || Object.prototype.hasOwnProperty.call(fx, k)) return false;
        if (first) {
          if (C.daysBetween(first, d.date) < 2) return false;
          var days = C.sortPlanDays(out.concat([{ slot: k, date: d.date, meal: d.meal, recipeId: d.recipeId }]).map(function (o) { return { date: o.date, meal: o.meal, recipeId: o.recipeId }; }));
          var sim = C.simulatePlan(allRecipes(), state.items, days, soonDays(), D.SYNONYMS, planUse).days, at = sim[sim.length - 1];
          if ((at.missing || []).concat(at.short || []).some(function (x) { return K(x.name || x) === K(food); })) return true;
        }
        fx[k] = d.recipeId;
        out.push({ slot: k, date: d.date, meal: d.meal, recipeId: d.recipeId, food: food });
        if (first || use.length > 1) return true;
        first = d.date;
        return false;
      });
    });
    return out;
  }

  /** 식단 짜기. keep: 고정했거나 다 먹은 날은 그대로 둡니다. use: 먼저 쓸 재료들(넣은 끼니는 use.placed에 적어요) */
  function generatePlan(keep, taste, use) {
    var n = state.settings.planDays || 7;
    var prev = {};
    var fixed = {};
    var skip = {};
    var done = keep ? doneRecipeIds() : [];
    if (keep && state.plan) {
      state.plan.days.forEach(function (d) {
        if (d.date < today) return;
        var k = planKey(d);
        prev[k] = d;
        if (d.done) fixed[k] = null;
        else if (d.locked) fixed[k] = d.recipeId;
      });
    }
    var meals = planMealsSetting();
    for (var i = 0; i < n; i++) meals.forEach(function (m) { skip[C.slotKey(C.addDays(today, i), m)] = done; });
    // '매운 거 위주로 식단 짜줘': 그 맛 요리가 넉넉하면(4개 이상) 그 안에서 골라요.
    var pool = planRecipes();
    var planOpts = function (pick, fx) { return { recipes: allRecipes(), pickFrom: pick, items: state.items, start: today, days: n, meals: meals, passed: C.passedMeals(new Date().getHours()), soonDays: soonDays(), synonyms: D.SYNONYMS, fixed: fx, skip: skip, costOf: planCostOf(), useOf: planUse }; };
    // 새해·명절이 끼면 그날 음식을 넣고, 다른 날에는 같은 요리를 안 골라요. 맛을 정해 짤 때는 그 맛을 따라요.
    var fest = taste ? [] : C.festivePlan(planOpts(pool, fixed));
    fest.forEach(function (f) {
      fixed[f.slot] = f.recipeId;
      Object.keys(skip).forEach(function (k) { if (k !== f.slot) skip[k] = skip[k].concat([f.recipeId]); });
    });
    if (use && use.length) {
      use.placed = placeUse(use, pool, planOpts, fixed);
      use.placed.forEach(function (u) {
        if (!u.slot) return;
        fixed[u.slot] = u.recipeId;
        Object.keys(skip).forEach(function (k) { if (k !== u.slot) skip[k] = skip[k].concat([u.recipeId]); });
      });
    }
    var tp = taste ? pool.filter(function (r) { return taste === 'quick' ? r.minutes > 0 && r.minutes <= 15 : C.recipeTastes(r).indexOf(taste) >= 0; }) : [];
    var res = C.planMeals(planOpts(tp.length >= 4 ? tp : pool, fixed));
    // 그 맛 요리만으로 다 못 채운 끼니는 다른 요리로 채워요(맛 요리는 그대로 둬요).
    if (tp.length >= 4 && res.days.some(function (d) { return !d.recipeId; })) {
      var fx2 = Object.assign({}, fixed);
      res.days.forEach(function (d) { if (d.recipeId) fx2[planKey(d)] = d.recipeId; });
      res = C.planMeals(planOpts(pool, fx2));
    }
    state.plan = {
      start: today,
      days: res.days.map(function (d) {
        var p = prev[planKey(d)];
        if (p && p.done) return { date: d.date, meal: d.meal, recipeId: p.recipeId, label: p.label, done: true, locked: p.locked, skip: [] };
        if (p && p.locked && p.label && !p.recipeId) return { date: d.date, meal: d.meal, recipeId: null, label: p.label, out: p.out, done: false, locked: true, skip: [] };
        return { date: d.date, meal: d.meal, recipeId: d.recipeId, done: false, locked: !!(p && p.locked), skip: [] };
      })
    };
    // 직접 정해 고정한 끼니는 지금 설정에 없는 끼니·날이어도 그대로 둬요.
    var have = {};
    state.plan.days.forEach(function (d) { have[planKey(d)] = true; });
    var kept = Object.keys(prev).filter(function (k) { return !have[k] && prev[k].locked && !prev[k].done; }).map(function (k) { return prev[k]; });
    if (kept.length) state.plan.days = C.sortPlanDays(state.plan.days.concat(kept));
    return fest;
  }

  /** 한 날짜만 다시 고릅니다. 나머지 날은 그대로 두고 그 날까지 쓴 재료를 빼고 계산합니다. */
  function refillDay(index, avoid) {
    var p = state.plan;
    var day = p.days[index];
    var skip = {};
    var key = planKey(day);
    skip[key] = (day.skip || []).concat(avoid || []).concat(doneRecipeIds());
    // 지금 식단에 있는 끼니 칸을 그대로 따라 계산합니다(설정을 바꿨어도).
    var meals = C.normalizeMeals(p.days.map(function (d) { return d.meal || 'dinner'; }));
    // 오늘 칸이 없는 끼니(짤 때 이미 지난 끼니)는 재료를 차지하지 않게 빼요.
    var gone = meals.filter(function (m) { return planDayIndex(C.slotKey(today, m)) < 0; });
    var res = C.planMeals({
      recipes: allRecipes(), pickFrom: planRecipes(), items: state.items, start: today, passed: gone,
      days: C.daysBetween(today, p.days[p.days.length - 1].date) + 1, meals: meals,
      soonDays: soonDays(), synonyms: D.SYNONYMS, fixed: planFixedFor(index), skip: skip, costOf: planCostOf(), useOf: planUse
    });
    var hit = res.days.filter(function (d) { return planKey(d) === key; })[0];
    return hit ? hit.recipeId : null;
  }

  /** 빈 끼니를 조금만 장 보면 되는 요리로 채워 본 결과. index를 주면 그 칸만, avoid는 뺄 요리 */
  function planGapFill(index, avoid) {
    var one = index !== undefined, bn = budgetNow();
    var days = state.plan.days.map(function (d, i) {
      return i === index ? { date: d.date, meal: d.meal, recipeId: null, skip: (d.skip || []).concat(avoid || []) } : d;
    });
    return C.fillByShopping({
      recipes: allRecipes(), pickFrom: planRecipes(), items: state.items, days: days, today: today, soonDays: soonDays(), synonyms: D.SYNONYMS,
      priceOf: function (n) { var g = C.priceGuess(n, state.purchases, D.SYNONYMS); return g === null ? 3000 : g; },
      listed: inShoppingList, useOf: planUse, money: bn && !one ? Math.max(0, bn.left) : null, only: index
    });
  }
  function buyWords(list) { return list.slice(0, 3).join(', ') + (list.length > 3 ? ' 외 ' + (list.length - 3) + '개' : ''); }

  /** 재료가 모자라 못 채운 끼니. 일부러 비운(고정한) 끼니는 빼요. */
  function isGap(d) { return !!d && !d.recipeId && !d.label && !d.done && !d.locked && d.date >= today; }

  /** 여행·집에 없음처럼 요리하지 않는 날. 이어지면 카드 하나로 묶어요. */
  function isAway(d) { return !!d && !d.recipeId && !d.done && d.date >= today && /^(여행|출장|캠핑|집에 없음|외식)$/.test(d.label || ''); }
  function planAwayCard(from, to) {
    var days = state.plan.days, a = planDowLabel(days[from].date), b = planDowLabel(days[to].date);
    return '<li class="day"><div class="day-date"><span class="dow">' + a.dow + '</span><span class="dnum">' + a.num + '</span></div><div class="day-body">' +
      '<div class="day-title"><strong>' + C.dishEmoji(days[from].label) + ' ' + esc(days[from].label) + '</strong><span class="meta">' + (a.num === b.num ? (to - from + 1) + '끼' : b.num + ' (' + b.dow + ')까지') + '</span>' +
      infoTip('이 끼니들은 요리를 넣지 않고, 장보기에서도 빼요. 계획이 바뀌면 \'집에서 먹어요\'를 눌러 다시 비워 주세요.', '집에 없는 날') + '</div>' +
      '<div class="day-actions"><button class="btn btn-sm" data-action="plan-away-off" data-index="' + from + '" data-to="' + to + '">집에서 먹어요</button></div></div></li>';
  }

  /** 이어진 빈 끼니(2칸부터)는 카드 하나로 접어 보여 줘요. */
  function planGapCard(from, to, withFill) {
    var days = state.plan.days, a = planDowLabel(days[from].date), b = planDowLabel(days[to].date), n = to - from + 1;
    // 바로 위 칸과 같은 날이면 날짜를 또 적지 않아요
    var same = from > 0 && days[from - 1].date === days[from].date && (ui.planShowPast || days[from - 1].date >= today);
    var html = '<li class="day gap-card' + (same ? ' same-day' : '') + '"><div class="day-date"' + (same ? ' aria-hidden="true"' : '') + '><span class="dow">' + a.dow + '</span><span class="dnum">' + a.num + '</span></div><div class="day-body">' +
      '<div class="day-title"><span class="free">빈 끼니 ' + n + '개</span>' + (a.num === b.num ? '' : '<span class="meta">' + b.num + ' (' + b.dow + ')까지</span>') +
      infoTip('지금 냉장고 재료로는 채울 요리가 없는 끼니예요. 외식하거나 남은 음식을 먹는 날로 둬도 돼요. 장 봐서 채우기를 누르면 조금만 더 사면 되는 요리를 골라 넣어요.', '빈 끼니 안내') + '</div>';
    var g = withFill ? planGapFill() : null;
    if (g && g.fills.length) html += '<p class="hint gap-buy">' + (g.buy.length ? '🛒 ' + esc(buyWords(g.buy)) + ' · <span class="nowrap">약 ' + won(g.cost) + '</span>' : '더 살 것 없이 채울 수 있어요') + '</p>';
    return html + '<div class="day-actions">' + (g && g.fills.length ? '<button class="btn btn-sm btn-primary" data-action="plan-gap-fill">' + (g.buy.length ? '장 봐서 채우기' : '채우기') + '</button>' : '') +
      '<button class="btn btn-sm" data-action="plan-gap-open">하나씩 보기</button></div></div></li>';
  }

  function planDowLabel(date) {
    var p = date.split('-').map(Number);
    return { dow: C.weekday(date), num: p[1] + '.' + p[2] };
  }

  // 장보기가 비었을 때 권하는 흔한 재료. 집에 있는 것은 빼고 여섯 개만 보여 줘요.
  var COMMON_BUYS = ['우유', '계란', '두부', '대파', '양파', '라면', '콩나물', '사과', '감자', '바나나', '김치', '돼지고기', '햄', '버섯', '애호박', '식빵'];

  /** 식단이 없을 때: 일주일치를 짜지 않고 오늘 한 끼만 바로 고르는 요리 셋 */
  function onePlanChips() {
    var meals = planMealsSetting(), meal = meals.indexOf('dinner') >= 0 || !meals.length ? 'dinner' : meals[meals.length - 1];
    var top = C.forMeal(C.matchRecipes(okRecipes(), state.items, today, soonDays(), D.SYNONYMS), meal)
      .sort(function (a, b) { return a.missing.length - b.missing.length || b.urgentCount - a.urgentCount; });
    // '애호박전'인데 애호박이 없는 요리는 다른 것이 셋도 안 될 때만
    var able = top.filter(function (m) { return !C.lacksMain(m); });
    top = C.pickVaried(able.length >= 3 ? able : top, 3);
    // 냉장고가 비었으면 흔한 요리로. 고르면 없는 재료를 식단 화면에서 바로 장보기에 담을 수 있어요.
    if (!top.length && !state.items.length) top = C.forMeal(firstDishes(9).map(function (r) { return { recipe: r, have: [], missing: r.ingredients }; }), meal).slice(0, 3);
    if (!top.length) return '';
    return '<p class="empty-eg">오늘 ' + C.MEAL_LABEL[meal] + '만 고르기</p><div class="chips wrap empty-chips">' + top.map(function (m) {
      return '<button class="chip" data-action="plan-one" data-key="' + esc(m.recipe.id) + '" data-value="' + meal + '">' + C.dishEmoji(m.recipe.name) + ' ' + esc(m.recipe.name) + '</button>';
    }).join('') + '</div>';
  }

  /** 그 날들(며칠 뒤인지)의 끼니에 '여행'·'외식'을 적은 식단. 적을 끼니가 없으면 null */
  function awayPlan(days, meal, label) {
    var plan = state.plan, n = 0;
    days.forEach(function (day) {
      var date = C.addDays(today, day), meals = meal ? [meal] : planMealsSetting().slice();
      if (!meal && activePlan()) state.plan.days.forEach(function (d) { if (d.date === date && meals.indexOf(d.meal || 'dinner') < 0) meals.push(d.meal || 'dinner'); });
      meals.forEach(function (m) { var np = day < 0 ? null : C.planPut(plan, today, date, m, { recipeId: null, label: label }); if (np) { plan = np; n++; } });
    });
    return n ? plan : null;
  }

  var AWAY_KINDS = [['여행', '🧳'], ['출장', '💼'], ['외식', '🍽️'], ['집에 없음', '🏠']], AWAY_MAX = 14;
  /** 집 비우기 창에서 고른 날들(며칠 뒤인지). 잘못 골랐으면 [] */
  function awayDays(s) {
    var a = Math.round((Date.parse(s.from) - Date.parse(today)) / 864e5), b = Math.round((Date.parse(s.to) - Date.parse(today)) / 864e5), out = [];
    if (!(a >= 0) || !(b >= a) || b - a >= AWAY_MAX) return out;
    for (var i = a; i <= b; i++) out.push(i);
    return out;
  }
  function renderAwaySheet() {
    var s = ui.sheet, days = awayDays(s), soon = days.length ? C.endsWhileAway(state.items, days[days.length - 1], today) : [];
    var body = '<div class="row2 away-dates"><div class="field"><label for="aw-from">언제부터</label><input class="input" type="date" id="aw-from" value="' + esc(s.from) + '" min="' + today + '"></div>' +
      '<div class="field"><label for="aw-to">언제까지</label><input class="input" type="date" id="aw-to" value="' + esc(s.to) + '" min="' + esc(s.from) + '"></div></div>' +
      '<div class="chips wrap away-kinds" role="group" aria-label="무슨 일로">' + AWAY_KINDS.map(function (k) {
        return '<button type="button" class="chip" data-action="away-kind" data-value="' + k[0] + '" aria-pressed="' + (s.label === k[0]) + '">' + k[1] + ' ' + k[0] + '</button>';
      }).join('') + '</div>' +
      (days.length ? '' : '<p class="hint bad-txt" role="alert">끝나는 날을 다시 골라 주세요. ' + AWAY_MAX + '일까지 고를 수 있어요.</p>');
    if (soon.length) {
      body += '<h3 class="away-soon row-tip">그사이 기한이 끝나요 ' + soon.length + '개' + infoTip('돌아오기 전에 기한이 끝나는 재료예요. 얼리기를 눌러 두면 적기를 누를 때 냉동실로 옮겨 적어요. 실제로도 냉동실에 넣어 주세요.', '기한이 끝나는 재료') + '</h3><div class="chips wrap">' +
        soon.map(function (it) {
          var on = s.freeze.indexOf(it.id) >= 0;
          return '<span class="unused-pill"><span class="unused-name"><span class="shop-emoji" aria-hidden="true">' + itemPic(it) + '</span><span class="unused-text">' + esc(it.name) + '</span> <b>' + esc(C.dday(C.daysLeft(it, today))) + '</b></span>' +
            (canFreeze(it) ? '<button type="button" class="unused-freeze" data-action="away-freeze" data-id="' + esc(it.id) + '" aria-pressed="' + on + '" aria-label="' + esc(it.name) + ' 얼리기">' + (on ? '✅ 얼려요' : '🧊 얼리기') + '</button>' : '') + '</span>';
        }).join('') + '</div>';
    } else if (days.length) body += '<p class="away-ok">👍 그사이 기한이 끝나는 재료가 없어요</p>';
    return sheetFrame('🧳 집 비우기', body, '<span class="spacer"></span><button class="btn btn-primary" data-action="away-save"' + (days.length ? '' : ' disabled') + '>' + (days.length ? days.length + '일 적기' : '적기') + '</button>');
  }
  /** 남은 식단을 통째로 며칠 옮겨요. 옮긴 게 없으면 false */
  function shiftPlan(from, by, meal) {
    var r = C.planShift(activePlan(), today, C.addDays(today, Math.max(0, from || 0)), by, meal || null), n = Math.abs(by);
    if (!r) return false;
    closeSheet(true); setView('plan');
    commit(function () { state.plan = r.plan; }, { msg: (by > 0 ? '⏩ ' : '⏪ ') + (from > 0 ? dayWord(from) + '부터 ' : '') + (meal ? C.MEAL_LABEL[meal] + ' ' : '남은 ') + '메뉴 ' + r.moved + '개를 ' + (n === 1 ? '하루' : n + '일') + (by > 0 ? ' 뒤로 미뤘어요.' : ' 앞으로 당겼어요.') });
    return true;
  }
  function awayBtn() { return '<div class="away-open"><button class="btn btn-sm btn-ghost" data-action="away-open">🧳 집 비우기</button>' + infoTip('여행이나 출장으로 집을 비우는 날을 적어요. 그날은 식단과 장보기에서 빼고, 그사이 기한이 끝나는 재료를 알려 줘요.', '집 비우기 안내') +
    (C.planShift(activePlan(), today, today, 1, null) ? '<button class="btn btn-sm btn-ghost" data-action="plan-shift">⏩ 하루 미루기</button>' + infoTip('갑자기 외식한 날 눌러 보세요. 아직 안 먹은 메뉴를 모두 하루씩 뒤로 옮겨요. 여행처럼 집에 없는 날은 그대로 두고 건너뛰어요.', '하루 미루기 안내') : '') + '</div>'; }

  function renderPlan() {
    var n = state.settings.planDays || 7;
    var plan = activePlan();
    var html = '<h1 class="view-title row-tip">식단' + infoTip('냉장고 재료로 메뉴를 짜요. 기한이 가까운 재료부터 쓰고, 같은 요리는 겹치지 않아요.' + (budget() ? ' 식비 예산을 정해 두어서 더 살 게 적은 요리를 먼저 골라요.' : ''), '식단 안내') + (plan ? '<button class="btn btn-sm title-act" data-action="plan-make">🔄 다시 짜기</button>' : '') + '</h1>';

    var controls = '<div class="plan-controls"><div class="seg" role="group" aria-label="식단 기간">' +
      [3, 5, 7].map(function (k) {
        return '<button data-action="plan-days" data-value="' + k + '" aria-pressed="' + (n === k) + '">' + k + '일</button>';
      }).join('') + '</div>' +
      '<div class="seg meals" role="group" aria-label="식단에 넣을 끼니">' + ['breakfast', 'lunch', 'dinner'].map(function (m) {
        return '<button data-action="plan-meal" data-value="' + m + '" aria-pressed="' + (planMealsSetting().indexOf(m) >= 0) + '">' + C.MEAL_LABEL[m] + '</button>';
      }).join('') + '</div>' + infoTip('식단에 넣을 끼니를 골라요. 아침은 15분, 점심은 25분 안에 되는 요리를 먼저 골라요. 오늘 이미 지난 끼니(아침은 오전 11시, 점심은 오후 3시부터)는 빼고 짜요.', '끼니 고르기') + '</div>';

    if (!plan) {
      // 고르기와 짜기 버튼을 카드 하나에 모아요. 짤 재료가 없으면 고를 것도 없으니 감춰요.
      html += '<div class="empty plan-empty"><strong>아직 식단이 없어요</strong>' +
        (state.items.length ? controls + '<button class="btn btn-primary plan-go" data-action="plan-make">' + n + '일치 식단 짜기</button>' : '<p>냉장고에 재료를 넣으면 그 재료로 식단을 짜 드려요.</p>') +
        startFillBtn() + onePlanChips() + '</div>';
      return html + (state.items.length ? awayBtn() : '');
    }
    // 짠 뒤에는 기간·끼니를 한 줄로 접어, 오늘 식단이 먼저 보이게 해요.
    html += '<button type="button" class="chip plan-sum" data-action="plan-ctl" aria-expanded="' + !!ui.planCtl + '" aria-label="기간과 끼니 바꾸기">' + n + '일 · ' +
      planMealsSetting().map(function (m) { return C.MEAL_LABEL[m]; }).join('·') + ' <span class="plan-arrow" aria-hidden="true"></span></button>' + (ui.planCtl ? controls : '');

    var sim = planSim(plan);
    var shop = C.planShopping(sim.days, D.SYNONYMS, state.items);
    var toBuy = shop.filter(function (x) { return !inShoppingList(x.name); });
    var remaining = Object.keys(plan.days.reduce(function (a, d) { if (d.date >= today) a[d.date] = 1; return a; }, {})).length;
    var unused = C.unusedUrgentItems(state.items, sim.usedItems, today, remaining, soonDays());

    if (shop.length) {
      var shopCost = shop.reduce(function (a, x) { var g = C.lineCost(x.name, shopQty(x.name, x.uses), state.purchases, D); return a + (g === null ? 3000 : g); }, 0);
      var bn = budgetNow();
      html += '<section class="panel plan-shop"><h3>식단에 모자란 재료 ' + shop.length + '개 <span class="hint">약 ' + won(shopCost) + '</span>' +
        infoTip('내가 산 값(없으면 흔한 값)으로 짐작한 금액이에요. 냉장고에 있어도 앞 요리에서 다 쓰거나 그날 전에 기한이 끝나면 \'○○용\'으로 한 번 더 사도록 알려 줘요. 있어도 양이 모자라면 \'3개 더\'처럼 적어요.' + (bn ? ' 예산을 정해 두어서 더 살 게 적은 요리를 먼저 골랐어요.' : ''), '장볼 돈 안내') + '</h3>' +
        (bn ? '<p class="hint">이번 달 남은 식비 ' + (bn.over ? '<strong class="bad-txt">' + won(bn.left) + '</strong>' : won(bn.left)) + '</p>' : '') +
        '<ul class="ings' + (shop.length > 4 ? ' is-row' : '') + '"' + (shop.length > 4 ? ' tabindex="0"' : '') + ' aria-label="모자란 재료">' + shop.map(function (x) {
          var inList = inShoppingList(x.name);
          // 냉장고에 있는데도 모자라면(앞 요리에서 다 쓰거나 그날 전에 기한이 끝나) 어느 요리용인지 알려 줘요.
          // 있지만 양만 모자라면 얼마나 더 필요한지 적어요.
          var more = !inList && !x.none ? C.shopAmount(x.name, x.uses, servings() / 2, D) : '';
          var why = more ? ' · ' + C.amountText(more) + ' 더' : !inList && itemsByName(x.name).length ? ' · ' + x.dishes[x.dishes.length - 1] + '용' : '';
          return '<li class="ing ' + (inList ? 'have' : 'miss') + '" title="' + esc(x.dishes.join(', ')) + '">' + esc(x.name) + (inList ? ' · 목록에 있음' : esc(why)) + '</li>';
        }).join('') + '</ul>' +
        (toBuy.length ? '<div><button class="btn btn-sm" data-action="plan-shop">' + toBuy.length + '개 장보기 목록에 넣기</button></div>' : '<p class="hint">모두 장보기 목록에 있어요.</p>') +
        '</section>';
    }
    if (unused.length) {
      html += '<div class="tip plan-unused"><p class="row-tip"><span><span class="t-ic">⏰</span>식단에 없는 임박 재료</span>' + infoTip('식단에 넣지 못한, 기한이 가까운 재료예요. 먼저 먹거나 냉동실로 옮기면 버리지 않아요.', '임박 재료') + '</p>' +
        '<div class="chips wrap">' + unused.slice(0, 4).map(function (it) {
          var fz = canFreeze(it);
          // 재료와 얼리기 버튼을 한 덩어리로 묶어 줄이 바뀌어도 떨어지지 않게 해요.
          return '<span class="unused-pill"><span class="unused-name"><span class="shop-emoji" aria-hidden="true">' + itemPic(it) + '</span><span class="unused-text">' + esc(it.name) + '</span> <b>' + esc(C.dday(C.daysLeft(it, today))) + '</b></span>' +
            (fz ? '<button class="unused-freeze" data-action="voice-try" data-value="' + esc(it.name + ' 얼려줘') + '" aria-label="' + esc(it.name) + ' 얼리기">🧊 얼리기</button>' : '') + '</span>';
        }).join('') + '</div></div>';
    }

    // 지난 날은 접어 두고 오늘부터 보여 줘요('지난 식단 N개' 누르면 펼쳐요).
    var pastN = plan.days.filter(function (d) { return d.date < today; }).length;
    var showPast = ui.planShowPast || pastN === plan.days.length;
    if (pastN && pastN < plan.days.length) html += '<button class="btn btn-sm btn-ghost past-toggle" data-action="plan-past" aria-expanded="' + (showPast ? 'true' : 'false') + '">' + (showPast ? '지난 식단 접기' : '지난 식단 ' + pastN + '개 보기') + '</button>';
    html += '<ol class="days">';
    var gapDone = false;
    for (var i = 0; i < plan.days.length; i++) {
      var d = plan.days[i], end = i;
      if (!showPast && d.date < today) continue;
      if (!ui.planGapOpen && isGap(d)) while (isGap(plan.days[end + 1])) end++;
      if (end > i) { html += planGapCard(i, end, !gapDone); gapDone = true; i = end; continue; }
      while (isAway(d) && isAway(plan.days[end + 1]) && plan.days[end + 1].label === d.label) end++;
      if (end > i) { html += planAwayCard(i, end); i = end; continue; }
      html += planDayCard(d, i, sim.days[i], i > 0 && plan.days[i - 1].date === d.date);
    }
    html += '</ol>';
    if (ui.planGapOpen && plan.days.some(function (x, k) { return isGap(x) && isGap(plan.days[k + 1]); })) html += '<button class="btn btn-sm btn-ghost ledger-more" data-action="plan-gap-open">빈 끼니 접기</button>';
    return html + awayBtn();
  }

  function planDayKey(d) { return d.date + '/' + (d.meal || 'dinner'); }
  /** 바로 다음에 해 먹을 끼니의 자리(없으면 -1). */
  function planNextIndex() {
    var days = state.plan ? state.plan.days : [];
    for (var k = 0; k < days.length; k++) if (days[k].date >= today && !days[k].done && dayRecipe(days[k])) return k;
    return -1;
  }

  function planDayCard(d, i, s, sameDay) {
    var lab = planDowLabel(d.date), fday = !sameDay && C.festiveOn(d.date);
    var past = d.date < today;
    var isToday = d.date === today;
    var r = dayRecipe(d), known = !!d.recipeId || (!!r && !/^dish:/.test(r.id)), dish = r && d.label ? d.label : r ? r.name : '';
    var meal = mealLabel(d);
    var cls = 'day' + (isToday ? ' is-today' : '') + (past ? ' is-past' : '') + (d.done ? ' is-done' : '') + (sameDay ? ' same-day' : '');
    var html = '<li class="' + cls + '">' +
      '<div class="day-date"' + (sameDay ? ' aria-hidden="true"' : '') + '><span class="dow">' + lab.dow + '</span><span class="dnum">' + lab.num + '</span>' + (isToday && !sameDay ? '<span class="today-tag">오늘</span>' : '') + (fday ? '<span class="fest-tag" title="' + esc(fday.name) + '"><span aria-hidden="true">' + fday.emoji + '</span> ' + esc(fday.short) + '</span>' : '') + '</div>' +
      '<div class="day-body">' + (meal ? '<span class="meal-tag meal-' + esc(d.meal || 'dinner') + '">' + meal + '</span>' : '');
    if (!r && d.label) {
      html += '<div class="day-title"><strong>' + (C.dishEmoji(d.label) || '🍽️') + ' ' + esc(d.label) + '</strong>' + (d.locked && !d.done ? '<span class="pill mine" title="다시 짜도 그대로 둬요">📌 고정</span>' : '') + (d.done ? '<span class="pill ok">먹음</span>' : '') + infoTip((d.out === d.label ? '사 먹기로 한 메뉴예요.' : '레시피에 없는 메뉴를 직접 적어 둔 칸이에요.') + ' 재료 계산에는 넣지 않아요. 채우기를 누르면 요리로 바꿔요.') + '</div>';
      if (!past && !d.done) {
        html += '<div class="day-actions">' + (isToday ? '<button class="btn btn-sm btn-primary" data-action="plan-cook" data-index="' + i + '">먹었어요</button>' : '') +
          (d.out === d.label ? '<button class="btn btn-sm" data-action="plan-out" data-index="' + i + '">🍳 해 먹을래요</button>' : '') +
          '<button class="btn btn-sm" data-action="plan-fill" data-index="' + i + '">채우기</button>' +
          '<button class="btn btn-sm" data-action="plan-pick" data-index="' + i + '">직접 고르기</button></div>';
      } else if (past && !d.done) html += '<div class="day-actions"><button class="btn btn-sm" data-action="plan-cook" data-index="' + i + '">먹었어요</button></div>';
      return html + '</div></li>';
    } else if (!r) {
      html += '<div class="day-title"><span class="free">비어 있어요</span>' + infoTip('외식하거나 남은 음식을 먹는 날로 둬도 돼요.') + '</div>';
      if (!past) {
        html += '<div class="day-actions"><button class="btn btn-sm" data-action="plan-fill" data-index="' + i + '">채우기</button>' +
          '<button class="btn btn-sm" data-action="plan-pick" data-index="' + i + '">직접 고르기</button></div>';
      }
      return html + '</div></li>';
    }
    // 앞으로 먹을 끼니는 한 줄로: 누르면 재료와 버튼이 펼쳐져요. 바로 다음 끼니는 늘 펼쳐 둬요.
    var folds = !d.done && !past && !!s && i !== planNextIndex();
    if (folds) {
      var open = ui.planDayOpen === planDayKey(d) || ui.planMore === i;
      var need = (s.missing || []).concat((s.short || []).map(function (x) { return x.ingredient; })).filter(function (x) { return !inShoppingList(x); });
      html = html.replace('class="' + cls + '"', 'class="' + cls + ' can-fold' + (open ? ' is-open' : '') + '"') +
        '<button class="day-fold" data-action="plan-day-open" data-value="' + esc(planDayKey(d)) + '" aria-expanded="' + open + '"><span class="day-fold-txt"><strong>' + esc(dish) + '</strong>' + (known ? ' <span class="meta">' + r.minutes + '분</span>' : '') + (d.locked ? ' <span title="다시 짜도 그대로 둬요">📌<span class="sr-only">고정</span></span>' : '') +
        (!open && need.length ? '<span class="day-need">🛒 ' + esc(need.slice(0, 2).join(', ')) + (need.length > 2 ? ' 외 ' + (need.length - 2) + '개' : '') + '</span>' : '') + '</span></button>';
      if (!open) return html + '</div></li>';
    } else html += '<div class="day-title"><strong>' + esc(dish) + '</strong>' + (known ? '<span class="meta">' + r.minutes + '분</span>' : '') +
      (d.locked && !d.done ? '<span class="pill mine" title="다시 짜도 그대로 둬요">📌 고정</span>' : '') +
      (d.done ? '<span class="pill ok">해 먹음</span>' : '') + '</div>';
    if (!d.done && !past && s) {
      var haveMap = {};
      s.have.forEach(function (h) { haveMap[h.ingredient] = h; });
      var shortMap = {};
      (s.short || []).forEach(function (x) { shortMap[x.ingredient] = C.amountText(C.shopAmount(x.ingredient, [{ recipe: r, ingredient: x.ingredient, part: x.part }], servings() / 2, D)); });
      // 파먹기 카드처럼: 급한 것·없는 것·모자란 것만 칩으로, 그냥 있는 재료는 한 덩이로
      var plain = [];
      html += '<ul class="ings">' + r.ingredients.map(function (ing) {
        var h = haveMap[ing];
        if (!h && s.missing && s.missing.indexOf(ing) < 0) return '<li class="ing have">' + esc(ing) + ' · 쌀로</li>';
        if (!h) return staleItem(ing) ? staleChip(ing) : '<li class="ing miss">' + esc(ing) + '</li>';
        var left = C.daysLeft(h.item, today);
        if (!h.urgent && !shortMap[ing]) { plain.push(ing); return ''; }
        return '<li class="ing have' + (h.urgent ? ' urgent' : '') + '">' + esc(ing) + (h.urgent ? ' ' + esc(C.dday(left)) : '') + (shortMap[ing] ? ' · ' + esc(shortMap[ing]) + ' 더' : '') + '</li>';
      }).join('') + (plain.length ? '<li class="ing rest" title="있어요"><span aria-hidden="true">✓ </span>' + esc(plain.join('·')) + '<span class="sr-only"> 있어요</span></li>' : '') + '</ul>';
      html += '<div class="day-foot">';
      if (!known) html += '<a class="btn btn-sm btn-ghost" href="https://www.10000recipe.com/recipe/list.html?q=' + encodeURIComponent(dish) + '" target="_blank" rel="noopener" aria-label="만개의레시피에서 보기 (새 창)">만개의레시피 ↗</a>';
      if (r.steps.length) html += '<details><summary>만드는 법</summary><ol>' + r.steps.map(function (x) { return '<li>' + stepWithTimers(x, r.name) + '</li>'; }).join('') + '</ol>' + stepStartBtn(r) + '</details>';
      html += '<div class="day-actions">' +
        (isToday ? '<button class="btn btn-sm btn-primary" data-action="plan-cook" data-index="' + i + '">요리했어요</button>' : '') +
        '<button class="btn btn-sm" data-action="plan-swap" data-index="' + i + '">바꾸기</button>' +
        // 자주 안 쓰는 버튼은 ⋯ 를 눌러야 보여요.
        (ui.planMore === i
          ? '<button class="btn btn-sm" data-action="plan-pick" data-index="' + i + '">직접 고르기</button>' +
            (d.label ? '<button class="btn btn-sm btn-ghost" data-action="plan-out" data-index="' + i + '">🛵 사 먹을래요</button>' : '') +
            '<button class="btn btn-sm btn-ghost" data-action="plan-lock" data-index="' + i + '" aria-pressed="' + d.locked + '">' + (d.locked ? '고정 풀기' : '고정') + '</button>' +
            '<button class="btn btn-sm btn-ghost" data-action="plan-clear" data-index="' + i + '">비우기</button>'
          : '<button class="btn btn-sm btn-ghost plan-more" data-action="plan-more" data-index="' + i + '" aria-label="다른 버튼 더 보기">⋯</button>') +
        '</div></div>';
    } else if (!d.done && past) {
      html += '<div class="day-actions"><button class="btn btn-sm" data-action="plan-cook" data-index="' + i + '">해 먹었어요</button></div>';
    } else if (d.done && !past) {
      html += '<div class="day-actions"><button class="btn btn-sm btn-ghost" data-action="plan-undone" data-index="' + i + '">해 먹음 취소</button></div>';
    }
    return html + '</div></li>';
  }

  /* ---------- 시트: 식단에 넣을 요리 고르기 ---------- */

  function openPlanPick(index) {
    ui.sheet = { type: 'plan-pick', index: index, query: '', returnFocus: document.activeElement };
    renderSheet();
    focusLater('pick-q');
  }

  function planPickList() {
    var s = ui.sheet;
    var day = state.plan.days[s.index];
    var others = state.plan.days.filter(function (d, i) { return i !== s.index && d.recipeId; }).map(function (d) { return d.recipeId; });
    var ranked = C.rankForDay(allRecipes(), state.items, day.date, soonDays(), D.SYNONYMS, others).map(function (x) { return x.match; });
    var rankedIds = ranked.map(function (m) { return m.recipe.id; });
    var rest = allRecipes().filter(function (r) { return rankedIds.indexOf(r.id) < 0 && others.indexOf(r.id) < 0; })
      .map(function (r) { return { recipe: r, have: [], missing: r.ingredients, urgentCount: 0 }; });
    var q = C.normalize(s.query);
    return ranked.concat(rest).filter(function (m) {
      return !q || C.textMatches(m.recipe.name, q) || m.recipe.ingredients.some(function (x) { return C.textMatches(x, q); });
    }).slice(0, 40);
  }

  function renderPlanPickList() {
    var list = planPickList();
    // 검색어 그대로 메뉴로 적기('라면'·'치킨 배달'): 레시피에 없어도 칸에 적어 둬요
    var free = String(ui.sheet.query || '').trim().slice(0, 20);
    var exact = free && list.some(function (m) { return m.recipe.name === free; });
    var freeRow = free && !exact ? '<li><button class="pick-row pick-free" data-action="plan-pick-free">' +
      '<span class="pick-name">✏️ ' + esc(free) + C.josa(free, '으로', '로') + ' 적기</span><span class="hint">레시피 없이 메뉴 이름만</span></button></li>' : '';
    var dishRows = free ? dishMatches(free, list.map(function (m) { return m.recipe.name; })).map(function (m) {
      return '<li><button class="pick-row" data-action="plan-pick-free" data-value="' + esc(m.recipe.name) + '"><span class="pick-name">' + esc(m.recipe.name) + '</span><span class="hint">재료만 알아요</span>' +
        '<span class="match' + (m.missing.length ? '' : ' full') + '">' + m.have.length + '/' + m.recipe.ingredients.length + '</span></button></li>';
    }).join('') : '';
    if (free && dishRows.indexOf('data-value="' + esc(free) + '"') >= 0) freeRow = '';
    if (!list.length) return freeRow || dishRows ? '<ul class="pick-list">' + freeRow + dishRows + '</ul>' : '<p class="hint">맞는 요리가 없어요.</p>';
    return '<ul class="pick-list">' + freeRow + list.map(function (m) {
      var r = m.recipe;
      return '<li><button class="pick-row" data-action="plan-pick-set" data-key="' + esc(r.id) + '">' +
        '<span class="pick-name">' + esc(r.name) + '</span>' +
        '<span class="hint">' + r.minutes + '분' + (m.urgentCount ? ' · 임박 재료 ' + m.urgentCount + '개' : '') + '</span>' +
        '<span class="match' + (m.missing.length ? '' : ' full') + '">' + m.have.length + '/' + r.ingredients.length + '</span>' +
        '</button></li>';
    }).join('') + dishRows + '</ul>';
  }

  function renderPlanPickSheet() {
    var s = ui.sheet;
    var day = state.plan.days[s.index];
    var lab = planDowLabel(day.date);
    var body = '<label class="search">' + icon('search') + '<span class="sr-only">요리 검색</span>' +
      '<input id="pick-q" type="search" placeholder="요리나 재료 이름 검색" autocomplete="off" data-bind="pick-query" value="' + esc(s.query) + '"></label>' +
      '<p class="hint row-tip">추천 순서' + infoTip('있는 재료가 많고 기한이 가까운 재료를 쓰는 요리가 위에 와요. 다른 날에 들어간 요리는 빼고 보여 줘요. 레시피에 없는 메뉴(라면·치킨 배달)는 검색칸에 적고 맨 위 ✏️을 누르세요.') + '</p>' +
      '<div id="pick-results">' + renderPlanPickList() + '</div>';
    return sheetFrame(lab.num + ' (' + lab.dow + ') 요리 고르기', body, '<span class="spacer"></span><button class="btn" data-action="close-sheet">닫기</button>');
  }

  /* ---------- 화면: 레시피 ---------- */

  var RECIPE_FILTERS = [
    { key: 'all', label: '전체' },
    { key: 'fav', label: '♥ 즐겨찾기' },
    { key: 'urgent', label: '임박 재료 쓰는 요리' },
    { key: 'ready', label: '재료가 다 있는 요리' },
    { key: 'quick', label: '15분 이내' },
    { key: 'cheap', label: '💰 알뜰' },
    { key: 'mine', label: '내 레시피' },
    { key: 'hide', label: '🙈 뺀 요리' }
  ];

  function recipeMatches() {
    return C.matchRecipes(okRecipes(), state.items, today, soonDays(), D.SYNONYMS);
  }
  /** 파먹기 화면용: 뺀 요리도 들고 있다가 '뺀 요리'·검색·이름으로 찾았을 때만 보여 줘요. */
  function recipePageMatches() {
    var all = eatRecipes(), ms = C.matchRecipes(all, state.items, today, soonDays(), D.SYNONYMS), seen = {};
    ms.forEach(function (m) { seen[m.recipe.id] = true; });
    // 재료가 하나도 없는 요리도 맨 뒤에 둬요. 이름으로 찾거나 즐겨찾기·내 레시피에서는 보여야 해요(passesRecipeFilter).
    return ms.concat(all.filter(function (r) { return !seen[r.id]; }).map(function (r) { return { recipe: r, have: [], missing: r.ingredients.slice(), urgentCount: 0 }; }));
  }

  var TASTE_WORD = { spicy: '매콤한', mild: '안 매운', soup: '국물', light: '가벼운', sweet: '달달한', meat: '고기', nofire: '불 없이 만드는', micro: '전자레인지로 만드는', air: '에어프라이어로 만드는', bowl: '한 그릇', snack: '안주', party: '상차림', box: '도시락', quick: '금방 되는' };
  var TASTES = [['spicy', '🌶️', '매콤'], ['mild', '🧒', '안 매운'], ['soup', '🍲', '국물'], ['light', '🥗', '가볍게'], ['sweet', '🍯', '달달'], ['meat', '🥩', '고기'], ['bowl', '🍚', '한 그릇'], ['snack', '🍺', '안주'], ['party', '🎉', '상차림'], ['box', '🍱', '도시락'], ['nofire', '🥒', '불 없이'], ['micro', '⚡', '전자레인지'], ['air', '🍟', '에어프라이어']];

  function isFav(name) { return (state.settings.favs || []).indexOf(name) >= 0; }
  function setFav(name, on) {
    commit(function () {
      var f = (state.settings.favs || []).filter(function (x) { return x !== name; });
      if (on) f.unshift(name);
      state.settings.favs = f.slice(0, 100);
    }, { msg: on ? '♥ ' + name + C.josa(name, '을', '를') + ' 즐겨찾기에 넣었어요.' : name + C.josa(name, '을', '를') + ' 즐겨찾기에서 뺐어요.' });
  }

  function passesRecipeFilter(m, key) {
    if (key === 'hide') return isHidden(m.recipe.name);
    if (isHidden(m.recipe.name) && !ui.recipeQuery && m.recipe.id !== ui.recipeFocus) return false;
    if (!m.have.length && key !== 'fav' && key !== 'mine' && !ui.recipeQuery && m.recipe.id !== ui.recipeFocus) return false;
    if (key === 'urgent') return m.urgentCount > 0;
    if (key === 'ready') return !m.missing.length && !shortOf(m.recipe).length;
    if (key === 'quick') return m.recipe.minutes <= 15;
    // 알뜰: 있는 재료로 되거나, 더 살 재료가 3,000원 안팎인 요리
    if (key === 'cheap') return m.have.length > 0 && C.missingCost(m, state.purchases, D.SYNONYMS) <= 3000;
    if (key === 'mine') return !!m.recipe.custom;
    if (key === 'fav') return isFav(m.recipe.name);
    return true;
  }

  function renderRecipes() {
    var html = '<h1 class="view-title row-tip">냉장고 파먹기' + infoTip('지금 있는 재료로 만들 수 있는 요리예요. 기한이 가까운 재료를 쓰는 요리가 위에 와요. 검색은 첫소리만 써도 돼요(예: ㄱㅊㅉㄱ → 김치찌개).', '파먹기 안내') + '</h1>';

    html += renderChef();

    var matches = recipePageMatches();
    html += '<div class="toolbar"><label class="search">' + icon('search') + '<span class="sr-only">요리 검색</span>' +
      '<input id="recipe-q" type="search" placeholder="요리·재료 검색" autocomplete="off" value="' + esc(ui.recipeQuery) + '" data-bind="recipe-query"></label>' +
      '<button class="btn btn-sm write-recipe" data-action="my-recipe-new">✍️ 레시피 쓰기</button></div>';
    // 재료가 없어 보여 줄 요리가 없으면 거르기 칩도 숨겨요.
    if (!state.items.length && ui.recipeFilter === 'all' && !matches.some(function (m) { return m.have.length || m.recipe.custom || isFav(m.recipe.name); })) return html + '<div id="recipe-results">' + renderRecipeResults() + '</div>';
    html += '<div class="chips" role="group" aria-label="레시피 거르기">' + RECIPE_FILTERS.map(function (f) {
      var n = matches.filter(function (m) { return passesRecipeFilter(m, f.key); }).length;
      // 눌러도 볼 것이 없는 칩은 숨겨요(지금 고른 칩은 남겨요)
      if (!n && f.key !== 'all' && ui.recipeFilter !== f.key) return '';
      return '<button class="chip" data-action="recipe-filter" data-value="' + f.key + '" aria-pressed="' + (ui.recipeFilter === f.key) + '">' +
        esc(f.label) + ' <span class="sub">' + n + '</span></button>';
    }).join('') + '</div>';
    html += '<div class="chips taste-chips" role="group" aria-label="맛으로 거르기">' + TASTES.map(function (tz) {
      return '<button class="chip chip-sm" data-action="recipe-taste" data-value="' + tz[0] + '" aria-pressed="' + (ui.recipeTaste === tz[0]) + '">' + tz[1] + ' ' + esc(tz[2]) + '</button>';
    }).join('') + '</div>';

    html += '<div id="recipe-results">' + renderRecipeResults() + '</div>';
    return html;
  }

  /** 재료가 하나도 없을 때 다른 화면에서 냉장고로 가는 버튼 */
  // 냉장고가 비었을 때 먼저 보여 줄 집밥
  var FIRST_DISHES = ['김치찌개', '된장찌개', '계란말이', '제육볶음', '카레라이스', '떡볶이', '불고기', '김치볶음밥'];
  /** 냉장고가 비어도 고를 수 있는 흔한 요리. 새해·명절이 가까우면 그날 음식을 맨 앞에 둬요. */
  function firstDishes(n) {
    var ok = okRecipes(), f = C.festiveNext(today)[0], names = (f && f.left <= f.early ? f.dishes.slice(0, 1) : []).concat(FIRST_DISHES), out = [];
    names.forEach(function (x) { var r = ok.filter(function (y) { return y.name === x; })[0]; if (r && out.indexOf(r) < 0) out.push(r); });
    return out.slice(0, n);
  }
  function firstDishChips() {
    var rs = state.items.length ? [] : firstDishes(8);
    if (!rs.length) return '';
    return '<div class="first-dishes"><p class="empty-eg row-tip">먹고 싶은 요리부터 고르기' + infoTip('요리를 누르면 만드는 법과 필요한 재료가 나와요. 재료는 한 번에 장보기에 담을 수 있어요.', '요리부터 고르기 안내') + '</p><div class="chips wrap empty-chips">' + rs.map(function (r) {
      return '<button class="chip" data-action="first-dish" data-key="' + esc(r.id) + '" aria-pressed="' + (ui.recipeFocus === r.id) + '">' + C.dishEmoji(r.name) + ' ' + esc(r.name) + '</button>';
    }).join('') + '</div></div>';
  }

  function startFillBtn() { return state.items.length ? '' : '<button class="btn btn-primary" data-action="start-fill">' + icon('plus') + '재료 넣으러 가기</button>'; }

  /** 검색한 이름과 맞는, 레시피 없이 재료만 아는 요리 */
  function dishMatches(query, taken) {
    var rs = C.findDishes(query, D.DISH_PARTS).filter(function (n) { return taken.indexOf(n) < 0; }).slice(0, 8).map(function (n) { return findRecipe('dish:' + n); });
    rs = C.filterAvoided(rs, state.settings.avoid, D.SYNONYMS);
    var ms = C.matchRecipes(rs, state.items, today, soonDays(), D.SYNONYMS);
    return rs.map(function (r) { return ms.filter(function (m) { return m.recipe.id === r.id; })[0] || { recipe: r, have: [], missing: r.ingredients.slice(), urgentCount: 0 }; });
  }
  function dishResults(q, list) {
    if (!q || ui.recipeFilter !== 'all' || ui.recipeTaste) return '';
    var ds = dishMatches(q, list.map(function (m) { return m.recipe.name; }));
    if (!ds.length) return '';
    return '<h2 class="dish-only row-tip">재료만 아는 요리' + infoTip('만드는 법은 아직 없지만 들어가는 재료를 알아요. 없는 재료를 장보기에 담거나, 만드는 법은 만개의레시피에서 볼 수 있어요.', '재료만 아는 요리 안내') + '</h2>' +
      '<div class="recipes">' + ds.map(function (m) { return recipeCard(m, {}); }).join('') + '</div>';
  }

  var RECIPE_PAGE = 10;
  function renderRecipeResults() {
    var q = C.normalize(ui.recipeQuery);
    var list = recipePageMatches().filter(function (m) {
      if (!passesRecipeFilter(m, ui.recipeFilter)) return false;
      if (ui.recipeTaste && C.recipeTastes(m.recipe).indexOf(ui.recipeTaste) < 0) return false;
      if (!q) return true;
      return C.textMatches(m.recipe.name, q) || m.recipe.name === C.recipeNick(q) || m.recipe.ingredients.some(function (i) { return C.textMatches(i, q); });
    });
    if (ui.recipeFocus) {
      var fi = -1;
      list.forEach(function (m, i) { if (m.recipe.id === ui.recipeFocus) fi = i; });
      if (fi > 0) list.unshift(list.splice(fi, 1)[0]);
    }
    var more = dishResults(q, list);
    if (!list.length && more) return more;
    if (!list.length) {
      var why = !state.items.length && !q ? '냉장고에 재료를 넣으면 만들 수 있는 요리를 찾아 드려요.'
        : ui.recipeFilter === 'fav' ? '요리 카드의 ♡를 누르면 여기에 모여요.'
        : ui.recipeFilter === 'mine' ? '‘레시피 쓰기’로 우리 집 요리를 적거나, AI 셰프 추천을 저장하면 여기에 모여요.'
          : '검색어나 거르기 조건을 바꿔 보세요.';
      return '<div class="empty"><strong>' + (state.items.length || q ? '맞는 요리가 없어요' : '재료부터 넣어 볼까요?') + '</strong><p>' + why + '</p>' + startFillBtn() + (q ? '' : firstDishChips()) + '</div>';
    }
    // 한꺼번에 다 펼치면 너무 길어요. 10개씩 보여 주고, 거르기나 검색을 바꾸면 처음부터 다시 세요.
    var sig = [ui.recipeFilter, ui.recipeTaste || '', q, ui.recipeFocus || ''].join('|');
    if (ui.recipeSig !== sig) { ui.recipeSig = sig; ui.recipeShown = RECIPE_PAGE; }
    var rest = list.length - ui.recipeShown;
    return '<div class="recipes">' + list.slice(0, ui.recipeShown).map(function (m) { return recipeCard(m, { open: m.recipe.id === ui.recipeFocus }); }).join('') + '</div>' + (q ? '' : firstDishChips()) +
      (rest > 0 ? '<button class="btn recipe-more" data-action="recipe-more">🍳 요리 더 보기 <span class="sub">' + rest + '</span></button>' : '') + more;
  }

  /** opts: { open: 만드는 법 펼침, ai: AI 추천 결과 카드 } */
  /** 요리 재료 중 냉장고에 있지만 기한이 지난 것 */
  function staleItem(ing) { return C.expiredFor(ing, state.items, today, D.SYNONYMS); }
  function staleChip(ing) {
    return '<li class="ing miss stale" title="' + esc(staleItem(ing).name + ' · ' + C.leftText(C.daysLeft(staleItem(ing), today))) + '">' + esc(ing) + ' · 기한 지남</li>';
  }

  /** 있지만 양이 모자란 재료: [{ingredient, part, more: '3개'}] (한 끼를 지금 해 먹는다고 보고) */
  function shortOf(r) {
    return (C.simulatePlan([r], state.items, [{ date: today, recipeId: r.id }], soonDays(), D.SYNONYMS, planUse).days[0].short || []).map(function (x) {
      return { ingredient: x.ingredient, part: x.part, more: C.amountText(C.shopAmount(x.ingredient, [{ recipe: r, ingredient: x.ingredient, part: x.part }], servings() / 2, D)) };
    });
  }
  /** '계란 1개, 돼지고기 100g 더 필요해요.' — 모자란 게 없으면 '' */
  function shortSay(list) { return list.length ? list.map(function (x) { return x.ingredient + ' ' + x.more; }).join(', ') + ' 더 필요해요.' : ''; }
  function recipeCard(m, opts) {
    opts = opts || {};
    var r = m.recipe;
    var total = r.ingredients.length;
    var haveMap = {};
    m.have.forEach(function (h) { haveMap[h.ingredient] = h; });
    var shorts = shortOf(r), moreMap = {};
    shorts.forEach(function (x) { moreMap[x.ingredient] = x.more; });
    // 급하지 않게 그냥 있는 재료는 칩 대신 '✓ 감자·양파' 한 덩이로 모아요. 급한 것과 없는 것이 먼저 보이게.
    var plain = r.ingredients.filter(function (ing) { var h = haveMap[ing]; return h && !h.urgent && !moreMap[ing]; });
    var chips = r.ingredients.map(function (ing) {
      if (plain.indexOf(ing) >= 0) return '';
      var h = haveMap[ing];
      if (!h && m.missing.indexOf(ing) < 0) return '<li class="ing have" title="쌀로 지으면 돼요">' + esc(ing) + ' · 쌀로</li>';
      if (!h) {
        // 냉장고에 있지만 기한이 지난 재료는 '없음'과 다르게 보여 줘요.
        if (staleItem(ing)) return staleChip(ing);
        // 없는 재료라도 대신 쓸 게 냉장고에 있으면 같이 알려 줘요('대파 → 양파').
        var alt = recipeAlt(r, ing);
        return alt ? '<li class="ing miss has-alt" title="없음 · ' + esc(alt) + C.josa(alt, '으로', '로') + ' 대신할 수 있어요">' + esc(ing) + ' <span class="alt">→ ' + esc(alt) + '</span></li>'
          : '<li class="ing miss" title="없음">' + esc(ing) + '</li>';
      }
      var left = C.daysLeft(h.item, today);
      return '<li class="ing have' + (h.urgent ? ' urgent' : '') + '" title="' + esc(h.item.name + ' · ' + C.leftText(left)) + '">' +
        esc(ing) + (h.urgent ? ' ' + esc(C.dday(left)) : '') + (moreMap[ing] ? ' · ' + esc(moreMap[ing]) + ' 더' : '') + '</li>';
    }).join('') + (plain.length ? '<li class="ing rest" title="있어요"><span aria-hidden="true">✓ </span>' + esc(plain.join('·')) + '<span class="sr-only"> 있어요</span></li>' : '');
    var missingToBuy = buyNames(m.missing.concat(shorts.map(function (x) { return x.ingredient; }))).filter(function (x) { return !inShoppingList(x); });
    var key = esc(r.id);
    var buyCost = missingToBuy.length ? '약 ' + shortWon(C.missingCost({ missing: missingToBuy }, state.purchases, D.SYNONYMS)) + '원' : '';
    var actions = '';
    if (opts.ai) {
      actions += '<button class="btn btn-sm btn-primary" data-action="chef-save" data-key="' + key + '">내 레시피에 저장</button>';
    }
    if (m.have.length) actions += '<button class="btn btn-sm" data-action="cook-open" data-key="' + key + '">요리했어요</button>';
    if (missingToBuy.length) actions += '<button class="btn btn-sm" data-action="recipe-shop" data-key="' + key + '" aria-label="' + (shorts.length ? '모자란' : '없는') + ' 재료 ' + missingToBuy.length + '개 장보기에 담기, ' + buyCost + '">🛒 ' + missingToBuy.length + '개 담기</button>';
    var webLink = '<a class="btn btn-sm btn-ghost" href="https://www.10000recipe.com/recipe/list.html?q=' + encodeURIComponent(r.name) + '" target="_blank" rel="noopener" aria-label="만개의레시피에서 보기 (새 창)">만개의레시피 ↗</a>';
    var hasHow = r.steps.length || r.seasonings.length;
    if (!hasHow) actions += webLink;
    if (r.custom && !opts.ai) actions += '<button class="btn btn-sm btn-ghost" data-action="my-recipe-edit" data-key="' + key + '">고치기</button>' +
      '<button class="btn btn-sm btn-ghost btn-danger" data-action="my-recipe-delete" data-key="' + key + '">삭제</button>';
    return '<article class="recipe' + (opts.ai ? ' is-ai' : '') + (r.photo ? ' has-photo' : '') + '" id="recipe-' + key + '">' +
      (r.photo && !opts.ai ? '<img class="recipe-photo" src="' + esc(r.photo) + '" alt="' + esc(r.name) + ' 사진" loading="lazy">' : '') +
      '<div class="recipe-head"><span class="dish" aria-hidden="true">' + C.dishEmoji(r.name) + '</span><h3>' + esc(r.name) + '</h3>' + (r.custom && !opts.ai ? '<span class="pill mine">내 레시피</span>' : '') +
      '<span class="meta">' + (r.minutes || !/^dish:/.test(r.id) ? r.minutes + '분' : '재료 ' + total + '가지') + (buyCost ? '<span class="meta-dot"> · </span><span class="buy-cost" title="없는 재료를 살 때">🛒 ' + buyCost + '</span>' : '') + '</span>' +
      (opts.ai || /^dish:/.test(r.id) ? '' : '<button class="fav-btn" data-action="recipe-fav" data-key="' + esc(r.name) + '" aria-pressed="' + isFav(r.name) + '" aria-label="' + esc(r.name) + (isFav(r.name) ? ' 즐겨찾기 빼기' : ' 즐겨찾기') + '">' + (isFav(r.name) ? '♥' : '♡') + '</button>') +
      '<span class="match' + (m.missing.length || shorts.length ? '' : ' full') + '" title="재료 ' + total + '개 중 ' + m.have.length + '개 있어요">' + (m.missing.length ? C.lackShort(m.missing, staleItem) : shorts.length ? shorts.length + '개 부족' : '다 있어요') + '</span></div>' +
      (r.note ? '<p class="recipe-note">' + esc(r.note) + '</p>' : '') +
      '<ul class="ings" aria-label="재료">' + chips + '</ul>' +
      // 양념은 '만드는 법' 안에 넣어 카드를 짧게 둬요.
      // 접혀 있을 때는 버튼과 한 줄, 펼치면 버튼이 그 아래로 내려가요.
      '<div class="recipe-bar">' + (hasHow ? '<details' + (opts.open ? ' open' : '') + '><summary>만드는 법</summary>' +
        (r.steps.length ? servingsRow() : '') +
        (r.steps.length ? ingAmounts(r) : '') +
        (r.seasonings.length ? '<p class="seasoning">양념: ' + esc(r.seasonings.join(', ')) + '</p>' : '') +
        (r.steps.length ? '<ol>' + r.steps.map(function (s) { return '<li>' + stepWithTimers(C.scaleStepText(s, servings() / 2), r.name) + '</li>'; }).join('') + '</ol>' + stepStartBtn(r) : '') + webLink + (opts.ai || r.custom ? '' : hideBtn(r)) + '</details>' : '') +
      '<div class="recipe-actions">' + actions + '</div></div>' +
      '</article>';
  }

  /* ---------- 내 레시피 직접 쓰기 ---------- */

  function openRecipeEdit(key) {
    var r = key ? findRecipe(key) : null;
    if (key && (!r || !r.custom)) return;
    ui.sheet = {
      type: 'recipe-edit', id: r ? r.id : '', photo: r ? r.photo || '' : '', error: '', returnFocus: document.activeElement,
      f: r ? { name: r.name, minutes: r.minutes, ingredients: r.ingredients.join(', '), seasonings: r.seasonings.join(', '), steps: r.steps.join('\n'), note: r.note }
        : { name: '', minutes: 20, ingredients: '', seasonings: '', steps: '', note: '' }
    };
    renderSheet();
    window.setTimeout(function () { var n = $('rf-name'); if (n && !r) n.focus(); }, 60);
  }

  function readRecipeForm() {
    var s = ui.sheet, f = {};
    ['name', 'minutes', 'ingredients', 'seasonings', 'steps', 'note'].forEach(function (k) { var el = $('rf-' + k); if (el) f[k] = el.value; });
    s.f = f;
    return f;
  }

  function renderRecipeEditSheet() {
    var s = ui.sheet, f = s.f;
    function field(id, label, input, tip) {
      var lab = '<label for="rf-' + id + '">' + label + '</label>';
      return '<div class="field">' + (tip ? '<div class="label-row">' + lab + infoTip(tip, label) + '</div>' : lab) + input + '</div>';
    }
    var photo = '<div class="rf-photo">' + (s.photo
      ? '<img src="' + esc(s.photo) + '" alt="요리 사진"><button type="button" class="btn btn-sm btn-ghost" data-action="recipe-photo-remove">사진 빼기</button>'
      : '<label class="btn btn-sm rf-photo-add">📷 사진 붙이기<input id="rf-photo" type="file" accept="image/*" hidden></label>') + '</div>';
    var body = '<form id="recipe-form" class="sheet-form" novalidate autocomplete="off" style="display:flex;flex-direction:column;gap:14px">' + photo +
      field('name', '요리 이름', '<input class="input" id="rf-name" maxlength="40" placeholder="예: 엄마표 계란말이" value="' + esc(f.name) + '">') +
      field('minutes', '걸리는 시간(분)', '<input class="input" id="rf-minutes" type="number" inputmode="numeric" min="1" max="599" value="' + esc(f.minutes) + '">') +
      field('ingredients', '재료', '<input class="input" id="rf-ingredients" placeholder="계란, 대파, 당근" value="' + esc(f.ingredients) + '">', '쉼표로 나눠 적어요. 냉장고에 있는 재료와 맞춰서 ‘만들 수 있는 요리’에 보여 줘요.') +
      field('seasonings', '양념', '<input class="input" id="rf-seasonings" placeholder="소금, 설탕 (없어도 돼요)" value="' + esc(f.seasonings) + '">') +
      field('steps', '만드는 법', '<textarea class="input" id="rf-steps" rows="5" placeholder="한 줄에 하나씩 적어요">' + esc(f.steps) + '</textarea>') +
      field('note', '메모', '<input class="input" id="rf-note" maxlength="200" placeholder="예: 아이 반찬, 간은 싱겁게" value="' + esc(f.note) + '">') +
      (s.error ? '<p class="err" role="alert">' + esc(s.error) + '</p>' : '') + '</form>';
    return sheetFrame(s.id ? '레시피 고치기' : '내 레시피 쓰기', body,
      '<span class="spacer"></span><button class="btn" data-action="close-sheet">취소</button><button class="btn btn-primary" data-action="recipe-form-save">저장</button>');
  }

  function saveRecipeForm() {
    var s = ui.sheet;
    var f = readRecipeForm();
    f.id = s.id; f.photo = s.photo;
    var res = C.recipeFromForm(f);
    if (res.error) { s.error = res.error; renderSheet(); return; }
    var r = res.recipe;
    closeSheet(true);
    commit(function () {
      var i = state.myRecipes.findIndex(function (x) { return x.id === r.id; });
      if (i >= 0) state.myRecipes[i] = r; else state.myRecipes.push(r);
    }, { msg: r.name + C.josa(r.name, '을', '를') + (s.id ? ' 고쳤어요.' : ' 내 레시피에 저장했어요.') });
    ui.recipeFilter = 'mine';
    ui.recipeFocus = r.id;
    if (ui.view !== 'recipes') setView('recipes'); else render();
  }

  /** 사진을 긴 쪽 480px JPEG로 줄여요(동기화가 가볍도록). */
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var scale = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        var q = 0.75, out = c.toDataURL('image/jpeg', q);
        while (out.length > 110000 && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
        if (C.isRecipePhoto(out)) resolve(out); else reject(new Error('too big'));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  /* ---------- AI 셰프 ---------- */

  function renderChef() {
    if (!ai.sample) return '';
    var c = ui.chef;
    var html = '<section class="panel chef" aria-labelledby="chef-title">' +
      '<div class="chef-head">' + icon('spark') + '<h2 id="chef-title">AI 셰프에게 추천받기</h2>' + infoTip('냉장고 재료를 보고 Claude가 새 요리 3가지를 제안해요. 기한이 가까운 재료를 먼저 써요.') + '</div>' +
      '<form class="add-row" id="chef-form" autocomplete="off"><label class="sr-only" for="chef-wish">원하는 것</label>' +
      '<input class="input" id="chef-wish" data-bind="chef-wish" maxlength="80" placeholder="원하는 것 (예: 매운 거, 15분 안에, 아이 반찬)" value="' + esc(c.wish) + '">' +
      (c.busy ? '<button class="btn" type="button" data-action="chef-stop">그만</button>' : '<button class="btn btn-primary" type="submit">추천받기</button>') +
      '</form>';
    if (c.busy) html += '<p class="hint" role="status">Claude가 레시피를 생각하고 있어요. 30초쯤 걸릴 수 있어요.</p>';
    if (c.error) html += '<p class="err" role="alert">' + esc(c.error) + '</p>';
    if (c.results.length) {
      var ms = C.matchRecipes(C.filterAvoided(c.results, state.settings.avoid, D.SYNONYMS), state.items, today, soonDays(), D.SYNONYMS);
      // 냉장고 재료와 하나도 안 겹치는 추천도 보여 줍니다.
      var shown = c.results.map(function (r) {
        return ms.filter(function (m) { return m.recipe === r; })[0] || { recipe: r, have: [], missing: r.ingredients.slice(), urgentCount: 0 };
      });
      html += '<div class="recipes">' + shown.map(function (m) { return recipeCard(m, { ai: true, open: true }); }).join('') + '</div>';
    }
    return html + '</section>';
  }

  function askChef() {
    var c = ui.chef;
    if (!ai.sample || c.busy) return;
    var usable = C.sortItems(state.items, 'expiry', today).filter(function (it) {
      var l = C.daysLeft(it, today);
      return l === null || l >= 0;
    }).slice(0, 60);
    if (!usable.length) { c.error = '냉장고에 재료가 없어요. 재료를 먼저 넣어 주세요.'; render(); return; }
    var lines = usable.map(function (it) {
      return '- ' + it.name + ' ' + C.formatQty(it.qty, it.unit) + ' (' + C.leftText(C.daysLeft(it, today)) + ')';
    });
    var prompt = [
      '너는 한국 가정식에 밝은 요리사야. 아래는 우리 집 냉장고 재료와 남은 유통기한이야.',
      lines.join('\n'),
      '',
      '요청: ' + (c.wish.trim() || '특별한 요청 없음'),
      (state.settings.avoid.length ? '절대 쓰면 안 되는 재료(알레르기·못 먹음): ' + state.settings.avoid.join(', ') + '. 이 재료와 이것이 든 양념·가공품도 빼.' : ''),
      '',
      '이 재료를 최대한 활용하는 요리 3가지를 추천해. 기한이 가까운 재료를 먼저 쓰고, 냉장고에 없는 재료는 요리마다 2개 이하로 해. 양념(간장, 소금, 설탕, 기름 등)은 있다고 봐.',
      'JSON 배열로만 답해. 각 항목: {"name": 요리 이름, "minutes": 조리 시간(분, 숫자), "ingredients": [재료 이름 — 냉장고에 있는 건 위 목록의 이름 그대로, 양념 제외], "seasonings": [양념 이름], "steps": [짧은 단계 3~5개], "note": 이 요리를 고른 이유 한 문장}',
      '예: [{"name":"두부조림","minutes":20,"ingredients":["두부","대파"],"seasonings":["간장","고춧가루"],"steps":["두부를 부친다.","양념장을 붓고 졸인다."],"note":"오늘까지인 두부를 쓸 수 있어요."}]'
    ].join('\n');
    var ctl = new AbortController();
    c.busy = true; c.error = ''; c.ctl = ctl;
    render();
    ai.sample.json(prompt, { signal: ctl.signal, cache: false }).then(function (data) {
      var arr = Array.isArray(data) ? data : (data && Array.isArray(data.recipes) ? data.recipes : []);
      c.results = arr.map(function (r) {
        var n = C.normalizeRecipe(r);
        if (n) n.id = 'ai-' + C.uid();
        return n;
      }).filter(Boolean).slice(0, 5);
      if (!c.results.length) c.error = '추천을 알아보지 못했어요. 한 번 더 눌러 주세요.';
    }, function (e) {
      if (!e || e.code !== 'cancelled') c.error = aiErrorText(e);
    }).then(function () {
      c.busy = false; c.ctl = null;
      if (ui.view === 'recipes') render();
    });
  }

  /* ---------- 시트: 요리했어요 ---------- */

  function openCookSheet(key, planDate, skip, more, at, leftover, add, used) {
    var rs = [key].concat(more || []).map(findRecipe).filter(Boolean);
    if (!rs.length) return;
    // 두 요리에 함께 쓴 재료는 양을 더해요.
    var uses = [];
    rs.forEach(function (r) {
      cookUses(r, skip).forEach(function (u) {
        var same = uses.filter(function (x) { return x.itemId === u.itemId; })[0], it = findItem(u.itemId);
        if (!same) { uses.push(u); return; }
        if (same.mode === 'none' || u.mode === 'none') return;
        var sum = Math.round((useAmount(same, it) + useAmount(u, it)) * 100) / 100;
        if (sum < Number(it.qty)) { same.mode = 'n'; same.n = sum; } else same.mode = 'all';
      });
    });
    // '시금치 넣고 김치찌개 끓였어': 레시피에 없던 재료도 함께 보여 줘요. 이미 있으면 '안 씀'만 풀어요.
    var noStock = [];
    (add || []).forEach(function (n) {
      if (!itemsByName(n).length) noStock.push(n);
      var it = itemsByName(n)[0], had = it && uses.filter(function (u) { return u.itemId === it.id; })[0];
      if (it && !had) uses.push({ itemId: it.id, mode: useMode(it) }); else if (had && had.mode === 'none') had.mode = useMode(it);
    });
    // '계란 세 개로 계란말이 했어': 말한 양을 골라 둬요. 단위를 바꿀 수 없으면 어림한 양 그대로 둬요.
    (used || []).forEach(function (w) {
      var it = itemsByName(w.name)[0];
      if (!it) { noStock.push(w.name); return; }
      var u = uses.filter(function (x) { return itemsByName(w.name).indexOf(findItem(x.itemId)) >= 0; })[0];
      if (!u) uses.push(u = { itemId: it.id, mode: useMode(it) });
      it = findItem(u.itemId);
      var n = C.fitAmount(it.qty, it.unit, w.qty, w.unit);
      if (n === null || !(n > 0)) { if (u.mode === 'none') u.mode = useMode(it); return; }
      if (n >= Number(it.qty)) u.mode = 'all'; else if (n === 1 && !C.isBulkUnit(it.unit)) u.mode = 'one'; else { u.mode = 'n'; u.n = n; }
    });
    // 지난 날 식단을 '해 먹었어요'로 적으면 그날 기록이에요.
    var pday = String(planDate || '').slice(0, 10);
    if (!at && C.isISODate(pday) && pday < today) at = pday;
    ui.sheet = { type: 'cook', at: at || null, keys: rs.map(function (r) { return r.id; }), names: rs.map(function (r) { return r.name; }), name: rs.map(function (r) { return r.name; }).join(', '), uses: uses, noStock: noStock, planDate: planDate || null, leftover: leftover || 'none', returnFocus: document.activeElement };
    renderSheet();
  }

  /** 양을 모를 때 먼저 골라 둘 것: 무게는 절반, 여러 개면 하나, 하나뿐이면 다 */
  function useMode(it) { return C.isBulkUnit(it.unit) ? 'half' : C.isBigPack(it.unit) ? (canBit(it) ? 'bit' : 'all') : Number(it.qty) > 1 ? 'one' : canBit(it) && (it.category === '소스·양념' || /^(통|병)$/.test(it.unit)) ? 'bit' : 'all'; }
  /** 한 봉·한 통에서 조금(4분의 1)만 쓸 수 있는지 */
  function canBit(it) { return C.isBigPack(it.unit) ? Number(it.qty) > 0.1 : !C.isBulkUnit(it.unit) && Number(it.qty) > 0.5 && Number(it.qty) <= 1; }
  function useAmount(u, it) {
    var q = Number(it.qty);
    return u.mode === 'none' ? 0 : u.mode === 'n' ? u.n : u.mode === 'one' ? 1 : u.mode === 'bit' ? (C.isBigPack(it.unit) ? 0.1 : 0.25) : u.mode === 'half' ? q / 2 : q;
  }

  /** 요리 하나에 쓴 재료와 골라 둘 양 */
  function cookUses(r, skip) {
    var m = C.matchRecipes([r], state.items, today, soonDays(), D.SYNONYMS)[0];
    var seenIds = {};
    return (m ? m.have : []).filter(function (h) {
      if (seenIds[h.item.id]) return false;
      seenIds[h.item.id] = true;
      return true;
    }).map(function (h) {
      var it = h.item;
      var mode = useMode(it);
      // 레시피에 '계란 3개'처럼 양이 있고 단위가 같으면 그만큼(고른 인분 기준) 쓰는 걸 먼저 골라 둬요.
      // 재료만 아는 요리는 양을 몰라서 하나만 골라 둬요.
      var need = r.steps.length ? C.dishAmount(r, h.ingredient, servings() / 2, D) : '';
      var n = C.cookNeed(h.ingredient, need, it, D.PACK_SIZE), q = Number(it.qty);
      // '두부 빼고 끓였어' → 두부는 '안 씀'으로 골라 둬요
      if ((skip || []).some(function (k) { return C.itemMatches(it.name, k, D.SYNONYMS); })) return { itemId: it.id, mode: 'none' };
      // 레시피의 양을 알면 그만큼을 먼저 골라 둬요('식빵 4장'이면 한 봉이 아니라 반 봉).
      if (n) return n >= q ? { itemId: it.id, mode: 'all' } : n === q / 2 ? { itemId: it.id, mode: 'half' } : n === 1 ? { itemId: it.id, mode: 'one' } : n === (C.isBigPack(it.unit) ? 0.1 : 0.25) && canBit(it) ? { itemId: it.id, mode: 'bit' } : { itemId: it.id, mode: 'n', n: n };
      return { itemId: it.id, mode: mode };
    }).concat((m ? m.missing : r.ingredients).map(staleItem).filter(function (it) {
      // 기한이 지난 재료도 썼을 수 있어서 '안 씀'으로 골라 둔 채 보여 줘요.
      if (!it || seenIds[it.id]) return false;
      return (seenIds[it.id] = true);
    }).map(function (it) { return { itemId: it.id, mode: 'none' }; }));
  }

  function renderCookSheet() {
    var s = ui.sheet;
    var rows = s.uses.map(function (u, i) {
      var it = findItem(u.itemId);
      if (!it) return '';
      var bulk = C.isBulkUnit(it.unit);
      var opts = [['none', '안 씀']];
      if (!bulk && Number(it.qty) > 1) opts.push(['one', '1' + it.unit + ' 씀']);
      if (canBit(it)) opts.push(['bit', '조금 씀']);
      if (u.n) opts.push(['n', C.formatQty(u.n, it.unit) + ' 씀']);
      if (bulk || Number(it.qty) > 0.25) opts.push(['half', '절반 씀']);
      opts.push(['all', '다 씀']);
      return '<li class="cook-row"><span class="item-emoji" aria-hidden="true">' + itemPic(it) + '</span>' +
        '<label for="cook-' + i + '" class="cook-name">' + esc(it.name) + ' <span class="hint">' + esc(C.formatQty(it.qty, it.unit)) + (C.daysLeft(it, today) < 0 ? ' · 기한 지남' : '') + '</span></label>' +
        '<select class="input select cook-sel" id="cook-' + i + '" data-cook="' + i + '">' +
        opts.map(function (o) { return opt(o[0], o[1], u.mode); }).join('') + '</select></li>';
    }).join('');
    // 레시피에 없어도 더 넣은 재료를 고르면 위 목록에 붙어요.
    var others = fridgeItems().filter(function (it) { return !s.uses.some(function (u) { return u.itemId === it.id; }); })
      .sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
    var addRow = others.length ? '<select class="input select cook-add" id="cook-add" data-cook-add="1" aria-label="더 넣은 재료 고르기">' +
      '<option value="">＋ 다른 재료도 넣었어요</option>' + others.map(function (it) { return opt(it.id, emojiFor(it) + ' ' + it.name + ' ' + C.formatQty(it.qty, it.unit), ''); }).join('') + '</select>' : '';
    // 언제 해 먹었는지: 말로 다른 날을 골랐으면 그 날도 보여 줘요.
    var days = ['', C.addDays(today, -1), C.addDays(today, -2)];
    if (s.at && days.indexOf(s.at) < 0) days.push(s.at);
    var dayRow = '<div class="seg cook-day" role="group" aria-label="언제 해 먹었는지">' + days.map(function (d) {
      return '<button type="button" data-action="cook-day" data-value="' + d + '" aria-pressed="' + ((s.at || '') === d) + '">' + (d ? pastWord(d) : '오늘') + '</button>';
    }).join('') + '</div>';
    var body = dayRow + '<p class="hint row-tip">쓴 재료 빼기' + infoTip('쓴 만큼 냉장고에서 빼고, 기록 탭에 해 먹은 요리로 남겨요. 양은 레시피와 보통 포장 크기로 어림해 뒀어요. 다르면 골라 주세요.') + '</p>' +
      (rows ? '<ul class="cook-list">' + rows + '</ul>' : '<p class="hint">레시피 재료 중에 냉장고에 있는 게 없어요.</p>') + ((s.noStock || []).length ? '<p class="hint">' + esc(s.noStock.join(', ')) + C.josa(s.noStock[s.noStock.length - 1], '은', '는') + ' 냉장고에 없어서 뺄 게 없어요.</p>' : '') + addRow +
      '<div class="leftover"><p class="hint row-tip">🍱 남은 음식' + infoTip('남은 음식을 냉장고 목록에 넣어 두면 기한이 다가올 때 알려 줘요. 냉장은 3일, 냉동은 30일로 잡아요.', '남은 음식') + '</p>' +
      '<div class="seg" role="group" aria-label="남은 음식">' + [['none', '없어요'], ['fridge', '냉장 3일'], ['freezer', '냉동 30일']].map(function (o) {
        return '<button type="button" data-action="cook-leftover" data-value="' + o[0] + '" aria-pressed="' + (s.leftover === o[0]) + '">' + o[1] + '</button>';
      }).join('') + '</div></div>';
    return sheetFrame(s.name + ' 해 먹었어요', body,
      '<span class="spacer"></span><button class="btn" data-action="close-sheet">취소</button><button class="btn btn-primary" data-action="cook-save">기록하기</button>');
  }

  function saveCook() {
    var s = ui.sheet;
    // 무엇을 얼마나 쓰는지 먼저 정한 뒤 한 번에 반영합니다(토스트 문구에도 씁니다).
    var plan = s.uses.map(function (u) {
      var it = findItem(u.itemId);
      if (!it || u.mode === 'none') return null;
      return { item: it, res: C.applyUse(it, useAmount(u, it)) };
    }).filter(Boolean);
    var finished = plan.filter(function (p) { return p.res.finished; }).length;
    var lowCook = plan.filter(function (p) { return !p.res.finished && lowAlertHit(p.item, p.res.item.qty); });
    closeSheet(true);
    ui.logDay = s.at || null;
    commit(function () {
      plan.forEach(function (p) {
        if (p.res.finished) {
          state.items = state.items.filter(function (x) { return x.id !== p.item.id; });
          state.history.push(historyEntry(p.item, 'consumed'));
        } else {
          state.items = state.items.map(function (x) { return x.id === p.item.id ? p.res.item : x; });
        }
      });
      s.names.forEach(function (n) { state.cooked.push({ id: C.uid(), name: n, at: s.at || today }); });
      if (s.leftover === 'fridge' || s.leftover === 'freezer') {
        state.items.push(C.normalizeItem({
          name: s.name + ' 남은 것', emoji: C.dishEmoji(s.names[0]), category: '반찬·김치', location: s.leftover, qty: 1, unit: '통',
          boughtAt: s.at || today, expiresAt: C.addDays(s.at || today, s.leftover === 'freezer' ? 30 : 3), memo: '해 먹고 남은 음식',
          source: C.LEFTOVER, fridgeId: targetFridge(), addedAt: Date.now()
        }));
      }
      // 식단에 있던 요리라면 그날을 '해 먹음'으로 표시합니다.
      if (state.plan) {
        s.keys.forEach(function (k) {
          var pi = s.planDate ? planDayIndex(s.planDate) : -1;
          if (pi < 0) {
            state.plan.days.forEach(function (d, i) { if (pi < 0 && !d.done && (s.at ? d.date === s.at : d.date >= today) && (d.recipeId === k || (d.label && (dayRecipe(d) || {}).id === k))) pi = i; });
          }
          if (pi >= 0) state.plan.days[pi].done = true;
        });
      }
    }, {
      msg: s.name + C.josa(s.name, '을', '를') + ' 기록했어요.' + (s.leftover !== 'none' ? ' 남은 음식은 ' + (s.leftover === 'freezer' ? '냉동실' : '냉장고') + '에 넣었어요.' : '') +
        (plan.length ? ' 재료 ' + plan.length + '개를 정리했어요' + (finished ? '(다 쓴 것 ' + finished + '개).' : '.') : '') +
        (lowCook.length ? ' 🔔 ' + lowCook.map(function (p) { return p.item.name; }).join(', ') + C.josa(lowCook[lowCook.length - 1].item.name, '이', '가') + ' 정해 둔 개수 이하예요.' : ''),
      extra: lowCook.length === 1 ? addToShoppingAction(lowCook[0].item.name) : []
    });
    ui.logDay = null;
  }

  /* ---------- 화면: 기록 ---------- */

  /* ---------- 식비 가계부 · 한 달 예산 ---------- */

  function budget() { return state.settings.budget || 0; }
  function budgetNow() { return budget() ? C.budgetStatus(state.purchases, budget(), today) : null; }
  function shortWon(n) {
    n = Math.round(n);
    if (Math.abs(n) >= 10000) return (Math.round(n / 1000) / 10).toLocaleString('ko-KR') + '만';
    return n.toLocaleString('ko-KR');
  }
  function mmdd(date) { var p = date.split('-'); return Number(p[1]) + '.' + Number(p[2]); }

  /** 합계 한 줄. 예산을 안 정했으면 옆에 작은 단추만 둬요(설명은 제목의 ⓘ에). */
  function ledgerSum(label, value, tip) {
    return '<div class="ledger-sum"><p class="ledger-total">' + esc(label) + ' <strong>' + won(value) + '</strong>' + (tip || '') + '</p>' +
      (budget() || ui.budgetEdit ? '' : '<button class="chip" data-action="budget-edit">🐷 식비 정하기</button>') + '</div>';
  }

  function renderBudgetCard() {
    var thisMonth = ui.month === today.slice(0, 7);
    if (ui.budgetEdit) {
      return '<form class="panel budget-form" id="budget-form" autocomplete="off"><label for="budget-input"><strong>한 달 식비</strong></label>' +
        '<div class="add-row"><input class="input" id="budget-input" inputmode="numeric" placeholder="예: 400000" value="' + (budget() || '') + '">' +
        '<button class="btn btn-primary" type="submit">정하기</button>' +
        (budget() ? '<button class="btn" type="button" data-action="budget-clear">없애기</button>' : '') + '<button class="icon-btn" type="button" data-action="budget-close" aria-label="닫기">✕</button></div></form>';
    }
    if (!budget()) {
      return '';
    }
    if (!thisMonth) return '';
    var b = budgetNow();
    var bar = Math.min(100, b.pct);
    var msg = b.over ? '예산을 <strong>' + won(-b.left) + '</strong> 넘었어요'
      : '<span class="nowrap">남은 돈 <strong>' + won(b.left) + '</strong></span><span class="budget-day"><span class="nowrap">하루 ' + won(b.perDay) + '씩</span></span>';
    return '<section class="panel budget-card' + (b.over ? ' is-over' : b.tight ? ' is-tight' : '') + '">' +
      '<div class="budget-top"><span class="budget-pig" aria-hidden="true">' + (b.over ? '😵' : b.tight ? '🐷💦' : '🐷') + '</span>' +
      '<div><p class="budget-num"><span class="nowrap">' + won(b.spent) + '</span> <span class="hint nowrap">/ ' + won(b.budget) + '</span></p><p class="hint">' + msg + '</p></div>' +
      '<button class="btn btn-ghost btn-sm" data-action="budget-edit">바꾸기</button></div>' +
      '<div class="budget-bar"><span style="width:' + bar + '%"></span></div>' +
      vsLastLine() +
      (b.tight && !b.over ? '<p class="hint row-tip">지금 속도면 달말에 약 ' + won(b.pace) + '이에요' + infoTip('이번 달 쓴 돈을 지난 날 수로 나눠 달말까지 이어 본 값이에요. 식단을 짜면 냉장고에 있는 재료로 되는 요리를 먼저 골라 돈을 아껴요.') + '</p>' : '') +
      (b.over ? '<p class="hint row-tip">있는 재료 요리부터 골라요' + infoTip('예산을 넘은 달에는 식단을 짤 때 냉장고에 있는 재료로 되는 요리를 먼저 골라요.') + '</p>' : '') +
      '</section>';
  }

  function vsLastLine() {
    var v = C.vsLastMonth(state.purchases, today);
    if (!v || Math.abs(v.diff) < 1000) return '';
    return '<p class="hint budget-vs">' + (v.diff < 0
      ? '👍 지난달 이맘때보다 <strong>' + won(-v.diff) + '</strong> 덜 썼어요'
      : '지난달 이맘때보다 ' + won(v.diff) + ' 더 썼어요') + '</p>';
  }

  var SERVINGS_KEY = 'fridge-keeper/servings';
  // 글씨 크게: 이 기기에서만 기억해요(가족 기기마다 다를 수 있어서).
  var BIG_TEXT_KEY = 'fridge-keeper/big-text';
  function bigTextOn() { try { return localStorage.getItem(BIG_TEXT_KEY) === '1'; } catch (e) { return false; } }
  function setBigText(on) {
    try { if (on) localStorage.setItem(BIG_TEXT_KEY, '1'); else localStorage.removeItem(BIG_TEXT_KEY); } catch (e) { /* 무시 */ }
    document.documentElement.classList.toggle('big-text', !!on);
  }
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('big-text', bigTextOn());
  // 화면 테마: 자동(휴대폰 설정 따라) · 밝게 · 어둡게. 이 기기에만 기억해요.
  var THEME_KEY = 'fridge-keeper/theme';
  function themeNow() { try { var v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; } }
  function applyTheme(v) {
    var root = document.documentElement;
    if (v === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', v);
    [].forEach.call(document.querySelectorAll('meta[name="theme-color"]'), function (m) {
      if (!m.dataset.orig) m.dataset.orig = m.getAttribute('content');
      m.setAttribute('content', v === 'dark' ? '#17171C' : v === 'light' ? '#F2F4F6' : m.dataset.orig);
    });
    syncSystemBars();
  }
  /** 안드로이드 앱: 상태 표시줄 색을 지금 화면(밝게·어둡게)에 맞춰요. */
  function syncSystemBars() {
    var sb = typeof plugin === 'function' ? plugin('SystemBars') : null;
    if (!sb || !sb.set) return;
    var v = themeNow();
    var dark = v === 'dark' || (v === 'auto' && !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches));
    try { sb.set({ dark: dark, color: dark ? '#17171C' : '#F2F4F6' }).catch(function () { /* 옛 앱은 무시 */ }); } catch (e) { /* 무시 */ }
  }
  function setTheme(v) {
    try { if (v === 'auto') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, v); } catch (e) { /* 무시 */ }
    applyTheme(v);
  }
  if (typeof document !== 'undefined') setTimeout(function () {
    // 새로고침해도 돌고 있던 타이머를 이어 가요.
    try {
      var saved = JSON.parse(localStorage.getItem(TIMER_KEY) || 'null');
      // 예전 버전은 타이머 하나만 적어 뒀어요. 자리(slot)는 예약된 알림 번호와 이어져 있어 그대로 살려요.
      [].concat(saved || []).forEach(function (t) { if (t && t.end > Date.now() + 1000) timerStart(t.total, t.label, false, t.end, t.slot || 0); });
      if (saved && !cookTimers.length) localStorage.removeItem(TIMER_KEY);
    } catch (e) { /* 무시 */ }
  }, 0);
  if (typeof document !== 'undefined') {
    applyTheme(themeNow());
    if (window.matchMedia) {
      var darkMq = window.matchMedia('(prefers-color-scheme: dark)');
      if (darkMq.addEventListener) darkMq.addEventListener('change', function () { if (themeNow() === 'auto') syncSystemBars(); });
    }
  }
  function servings() {
    var n = Number(localStorage.getItem(SERVINGS_KEY));
    return n >= 1 && n <= 4 ? n : 2;
  }
  /** 레시피에서 장보기로 넣을 때 붙이는 대략의 양(고른 인분 기준) */
  function shopQty(name, uses) {
    var a = C.shopAmount(name, uses, servings() / 2, D);
    if (a) return '약 ' + a;
    return D.AMOUNT_2[name] ? '약 ' + C.scaleStepText(D.AMOUNT_2[name], servings() / 2) : undefined;
  }
  function ingAmounts(r) {
    var f = servings() / 2;
    var amt = function (i) { return C.dishAmount(r, i, f, D); };
    var rows = r.ingredients.filter(function (i) { return amt(i); }).map(function (i) {
      return '<li><span>' + esc(i) + '</span><span class="hint">약 ' + esc(C.amountText(amt(i))) + '</span></li>';
    });
    return rows.length ? '<ul class="ing-amounts" aria-label="재료 양">' + rows.join('') + '</ul>' : '';
  }
  function servingsRow() {
    var cur = servings();
    return '<div class="servings row-tip" role="group" aria-label="인분">' + [1, 2, 3, 4].map(function (n) {
      return '<button type="button" class="chip" data-action="servings" data-value="' + n + '" aria-pressed="' + (n === cur) + '">' + n + '인분</button>';
    }).join('') + infoTip('기본 레시피는 2인분이에요. 고르면 만드는 법의 양(컵·큰술·개·g)을 맞춰 바꿔 보여 줘요. 이름 아래 🛒 금액은 없는 재료를 한 봉씩 살 때의 어림값이고, 쌀은 밥 한 끼 값만 셈해요.', '인분 안내') + '</div>';
  }

  function renderBadges() {
    var list = C.badges(state, today);
    var got = list.filter(function (b) { return b.got; }).length;
    return '<details class="medals"' + (ui.badgesOpen ? ' open' : '') + '><summary class="section-title row-tip"><span class="t-ic">🏅</span>배지 <span class="hint">' + got + '/' + list.length + '</span>' +
      infoTip('냉장고 재료를 버리지 않고 먹거나, 요리하거나, 예산을 지키면 배지가 모여요. 사는 것과는 상관없어요.', '배지 안내') + '</summary>' +
      '<ul class="medal-grid">' + list.map(function (b) {
        return '<li class="medal' + (b.got ? ' is-got' : '') + '" title="' + esc(b.desc) + '"><span class="medal-emoji" aria-hidden="true">' + (b.got ? b.emoji : '🔒') + '</span>' +
          '<strong>' + esc(b.name) + '</strong><span class="hint">' + (b.got ? '받았어요' : b.n + '/' + b.goal) + '</span></li>';
      }).join('') + '</ul></details>' + nextBadgeLine(list);
  }
  function nextBadgeLine(list) {
    var nb = C.nextBadge(list);
    if (!nb) return '';
    var pct = Math.round(nb.n / nb.goal * 100);
    return '<p class="next-medal"><span aria-hidden="true">' + nb.emoji + '</span> <span><strong>' + esc(nb.name) + '</strong>까지 ' + (nb.goal - nb.n) + '번 남았어요</span>' +
      '<span class="next-bar" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><span style="width:' + pct + '%"></span></span></p>';
  }

  /** 새 배지를 받으면 배지 이모지와 반짝이가 톡톡 튀어 올라요(움직임 줄이기 설정이면 안 함). */
  function celebrate(emoji) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var box = document.createElement('div');
    box.className = 'burst';
    box.setAttribute('aria-hidden', 'true');
    var bits = [emoji, '✨', '💛', '⭐', emoji, '✨', '🎉', '💚', emoji, '⭐'];
    box.innerHTML = bits.map(function (b, i) {
      var ang = (i / bits.length) * Math.PI * 2, dist = 90 + (i % 3) * 30;
      return '<span style="--x:' + Math.round(Math.cos(ang) * dist) + 'px;--y:' + Math.round(Math.sin(ang) * dist - 40) + 'px;--d:' + (i * 30) + 'ms">' + b + '</span>';
    }).join('') + '<b>' + emoji + '</b>';
    document.body.appendChild(box);
    setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 1600);
  }

  var BADGE_KEY = 'fridge-keeper/badges-seen';
  /** 새로 받은 배지가 있으면 한 번만 알려 줘요. */
  function checkBadges() {
    if (state.sample) return null;
    var seen = [];
    try { seen = JSON.parse(localStorage.getItem(BADGE_KEY) || '[]'); } catch (e) { seen = []; }
    var fresh = C.badges(state, today).filter(function (b) { return b.got && seen.indexOf(b.id) < 0; });
    if (!fresh.length) return null;
    try { localStorage.setItem(BADGE_KEY, JSON.stringify(seen.concat(fresh.map(function (b) { return b.id; })))); } catch (e) { /* 무시 */ }
    return fresh[0];
  }

  /** 고른 달의 날짜별 지출을 달력으로. 많이 쓴 날일수록 진해요. 날을 누르면 그날 쓴 것만 아래에 보여요. */
  function renderLedgerCal(rows, picked) {
    var by = {}, max = 1;
    rows.forEach(function (d) { by[d.date] = d.total; if (d.total > max) max = d.total; });
    return '<div class="panel cal"><div class="cal-grid cal-week" aria-hidden="true">' + ['월', '화', '수', '목', '금', '토', '일'].map(function (w) { return '<span>' + w + '</span>'; }).join('') + '</div>' +
      '<div class="cal-grid" role="group" aria-label="날짜별 지출 달력">' + C.monthGrid(ui.month).map(function (d) {
        if (!d) return '<span></span>';
        var n = by[d], lv = n ? Math.max(1, Math.ceil(Math.sqrt(n / max) * 3)) : 0;
        return '<button class="cal-day lv' + lv + (d === today ? ' is-today' : '') + '" data-action="ledger-pick" data-value="' + d + '" aria-pressed="' + (d === picked) + '"' + (d > today ? ' disabled' : '') +
          ' aria-label="' + esc(C.formatDate(d) + (n ? ' ' + won(n) + ' 썼어요' : ' 쓴 돈 없음')) + '"><b>' + Number(d.slice(8)) + '</b><span>' + (n ? shortWon(n) : '') + '</span></button>';
      }).join('') + '</div></div>';
  }

  /** 지출 적기·고치기 칸. row가 있으면 그 지출을 고쳐요. */
  function ledgerForm(row, day) {
    return '<form class="panel ledger-form" id="ledger-form" autocomplete="off">' +
      '<div class="chips ledger-kinds" role="group" aria-label="빠르게 고르기">' +
      [['🛒', '마트 장보기'], ['🍱', '배달'], ['🍽️', '외식'], ['☕', '간식·카페']].map(function (k) {
        return '<button type="button" class="chip" data-action="ledger-kind" data-value="' + esc(k[1]) + '"' + (row ? ' aria-pressed="' + (row.name === k[1]) + '"' : '') + '>' + k[0] + ' ' + esc(k[1]) + '</button>';
      }).join('') + '</div>' +
      '<div class="row2"><div class="field"><label for="lg-name">무엇</label><input class="input" id="lg-name" maxlength="40" placeholder="예: 마트 장보기" value="' + esc(row ? row.name : '') + '"></div>' +
      '<div class="field"><label for="lg-price">얼마</label><input class="input" id="lg-price" inputmode="numeric" placeholder="원" value="' + (row ? row.price : '') + '"></div></div>' +
      '<div class="row2"><div class="field"><label for="lg-date">날짜</label><input class="input" type="date" id="lg-date" value="' + day + '" max="' + today + '"></div>' +
      '<div class="field ledger-btns"><button class="btn" type="button" data-action="ledger-add-close">취소</button><button class="btn btn-primary" type="submit">' + (row ? '저장' : '적기') + '</button></div></div></form>';
  }
  /** 누르면 고칠 수 있는 지출 이름 */
  function ledgerName(r) {
    return '<button class="ledger-name" data-action="ledger-edit" data-id="' + esc(r.id) + '" aria-label="' + esc(r.name) + ' ' + won(r.price) + ' 고치기"><span>' + esc(r.name) + '</span></button>';
  }
  /** 가계부에서 그 지출을 고치는 칸을 열어요. */
  function openLedgerEdit(id) {
    var row = state.purchases.filter(function (p) { return p.id === id; })[0];
    if (!row) return;
    ui.ledgerAdd = false; ui.ledgerEdit = id; ui.ledger = 'day';
    if (ui.view !== 'stats') { ui.month = row.at.slice(0, 7); ui.ledgerDate = row.at; setView('stats'); }
    else render();
    window.setTimeout(function () { var f = $('ledger-form'); if (f) f.scrollIntoView({ block: 'center' }); }, 60);
  }

  function renderLedger() {
    var period = ui.ledger || 'day';
    var html = '<h2 class="section-title row-tip">식비 가계부' + infoTip('재료를 넣을 때 적은 가격, 가져온 구매내역·영수증 금액이 쌓여요. 마트에서 쓴 돈을 바로 적어도 돼요.' + (budget() ? '' : ' 🐷 한 달 식비를 정해 두면 남은 돈 안에서 식단과 장보기를 맞춰 드려요.'), '가계부 안내') + '</h2>';
    html += renderBudgetCard();
    var sv = C.rescuedSavings(state.history, ui.month, state.purchases, D.SYNONYMS);
    if (sv.count) {
      // 글을 한 덩어리(span)로 묶어야 flex 줄에서 낱말마다 칸이 갈라지지 않아요.
      html += '<p class="saved-line row-tip"><span>🌱 기한 다 된 재료 <strong>' + sv.count + '개</strong>를 버리지 않고 먹었어요' +
        (sv.amount ? ' · 약 <strong>' + won(sv.amount) + '</strong> 아낌' : '') + '</span>' +
        infoTip('유통기한이 3일 안쪽으로 남았던 재료를 \'다 먹음\'이나 요리로 쓰면 그 재료 값을 아낀 돈으로 셈해요. 값은 넣을 때 적은 가격, 없으면 내가 산 평균값이나 흔한 값으로 어림해요.', '아낀 돈 안내') + '</p>';
    }
    html += '<div class="ledger-head"><div class="seg" role="group" aria-label="가계부 보기">' +
      [['day', '일별'], ['week', '주별'], ['month', '월별']].map(function (x) {
        return '<button data-action="ledger-period" data-value="' + x[0] + '" aria-pressed="' + (period === x[0]) + '">' + x[1] + '</button>';
      }).join('') + '</div>' +
      '<span class="row-wrap"><button class="btn btn-sm btn-ghost" data-action="ledger-export" aria-label="이달 가계부 표로 내보내기" title="엑셀·구글 시트에서 열 수 있는 표(CSV)로 내보내요">⬇ 표</button>' +
      '<button class="btn btn-sm" data-action="ledger-add-open">＋ 지출 적기</button></span></div>';
    if (ui.ledgerAdd) {
      html += ledgerForm(null, period === 'day' && ui.ledgerDate && ui.ledgerDate.slice(0, 7) === ui.month ? ui.ledgerDate : today);
    }
    var rows = C.spendingBy(state.purchases, period, ui.month);
    if (period === 'month') rows = C.trimMonths(rows);
    if (period === 'week') rows = C.weeksShown(rows, ui.month, today);
    var total = C.spendingBy(state.purchases, 'week', ui.month).reduce(function (a, w) { return a + w.total; }, 0);
    if (period === 'day') {
      var picked = ui.ledgerDate && ui.ledgerDate.slice(0, 7) === ui.month ? ui.ledgerDate : '';
      html += ledgerSum(Number(ui.month.slice(5)) + '월 합계', total) + renderLedgerCal(rows, picked);
      // 새 달 첫날에는 텅 비어 보이니 지난달 합계를 같이 알려 줘요
      var lastYm = C.shiftMonth(ui.month, -1), lastTot = rows.length ? 0 : C.spendingBy(state.purchases, 'week', lastYm).reduce(function (a, w) { return a + w.total; }, 0);
      var lastSum = lastTot ? ' ' + Number(lastYm.slice(5)) + '월에는 ' + won(lastTot) + ' 썼어요.' : '';
      if (!rows.length) return html + '<p class="hint ledger-empty">' + esc(C.formatMonth(ui.month)) + '에 적힌 지출이 없어요.' + lastSum + '</p>';
      // 날을 고르면 그날만, 아니면 최근 3일만 보여 주고 나머지는 펼쳐 봐요.
      var shown = picked ? rows.filter(function (d) { return d.date === picked; }) : ui.ledgerAll ? rows : rows.slice(0, 3);
      if (picked && !shown.length) html += '<p class="hint ledger-empty">' + esc(C.formatDate(picked)) + '에는 쓴 돈이 없어요.</p>';
      html += '<ul class="ledger-days">' + shown.map(function (d) {
        var one = d.rows.length === 1 ? d.rows[0] : null;
        var fix = d.rows.filter(function (r) { return r.id === ui.ledgerEdit; })[0];
        if (one && fix) return '<li class="is-edit">' + ledgerForm(fix, d.date) + '</li>';
        return '<li><div class="ledger-day"><span>' + mmdd(d.date) + ' (' + C.weekday(d.date) + ')' + (one ? ' ' + ledgerName(one) : '') + '</span><strong>' + won(d.total) + '</strong>' +
          (one ? '<button class="icon-btn ledger-del" data-action="ledger-del" data-id="' + esc(one.id) + '" aria-label="' + esc(one.name) + ' 지출 지우기">✕</button>' : '') + '</div>' +
          (one ? '' : '<ul class="ledger-rows">' + d.rows.map(function (r) {
            if (r === fix) return '<li class="is-edit">' + ledgerForm(r, d.date) + '</li>';
            return '<li>' + ledgerName(r) + '<span>' + won(r.price) + '</span><button class="icon-btn ledger-del" data-action="ledger-del" data-id="' + esc(r.id) + '" aria-label="' + esc(r.name) + ' 지출 지우기">✕</button></li>';
          }).join('') + '</ul>') + '</li>';
      }).join('') + '</ul>';
      if (picked) html += '<button class="btn btn-sm btn-ghost ledger-more" data-action="ledger-pick" data-value="' + picked + '">이달 전체 보기</button>';
      else if (rows.length > 3) html += '<button class="btn btn-sm btn-ghost ledger-more" data-action="ledger-all">' + (ui.ledgerAll ? '접기' : '지난 지출 ' + (rows.length - 3) + '일 더 보기') + '</button>';
      return html + renderSpendByCategory();
    }
    var max = Math.max.apply(null, rows.map(function (r) { return r.total; }).concat([period === 'month' && budget() ? budget() : 1]));
    html += ledgerSum(period === 'week' ? Number(ui.month.slice(5)) + '월 합계' : '최근 6달 평균',
      period === 'week' ? total : rows.reduce(function (a, r) { return a + r.total; }, 0) / rows.filter(function (r) { return r.total; }).length || 0,
      period === 'month' ? infoTip('달을 누르면 그달 달력이 열려요.' + (budget() ? ' 예산 ' + won(budget()) + '을 넘은 달은 막대가 빨갛게 보여요.' : ''), '월별 안내') : '');
    html += '<ul class="bars ledger-bars' + (period === 'month' ? ' is-month' : '') + '">' + rows.map(function (r) {
      var label = period === 'week' ? mmdd(r.start) + (r.end > r.start ? '~' + mmdd(r.end) : '') : Number(r.month.slice(5)) + '월';
      var over = period === 'month' && budget() && r.total > budget();
      // 월별은 누르면 그달 달력으로 가요.
      var tag = period === 'month' ? ['<li><button class="bar-row" data-action="ledger-month" data-value="' + r.month + '" aria-label="' + esc(C.formatMonth(r.month)) + ' ' + (r.total ? won(r.total) : '지출 없음') + (over ? ', 예산 넘음' : '') + ', 달력 보기">', '</button></li>'] : ['<li class="bar-row">', '</li>'];
      return tag[0] + '<span class="name">' + label + '</span><span class="bar-track"><span class="bar-fill' + (over ? ' over' : '') + '" style="width:' + Math.round(r.total / max * 100) + '%; display:block"></span></span><span class="n">' + (r.total ? shortWon(r.total) : '–') + '</span>' + tag[1];
    }).join('') + '</ul>';
    return html + (period === 'week' ? renderSpendByCategory() : '');
  }

  /** 가계부 한 줄의 종류(직접 적은 건 배달·외식…, 나머지는 재료 종류) */
  function spendKind(r) {
    if (r.source === '직접') {
      if (/배달/.test(r.name)) return '배달';
      if (/외식|식당/.test(r.name)) return '외식';
      if (/간식|카페|커피/.test(r.name)) return '간식·카페';
      if (/편의점/.test(r.name)) return '편의점';
      if (/마트|장보기|시장|슈퍼/.test(r.name)) return '마트 장보기';
      return '직접 적음';
    }
    var pr = C.matchProduct(r.name, D.PRESETS, D.NON_FOOD);
    return pr ? pr.category : null;
  }

  function renderSpendByCategory() {
    var rows = C.spendingByCategory(state.purchases, ui.month, spendKind);
    if (rows.length < 2) return '';
    // 많으면 다섯 가지만 보여 주고 나머지는 하나로 묶어요
    if (rows.length > 6) rows = rows.slice(0, 5).concat(rows.slice(5).reduce(function (a, r) { return { category: '그 밖에', total: a.total + r.total, share: a.share + r.share }; }, { total: 0, share: 0 }));
    var emo = {};
    D.CATEGORIES.forEach(function (c) { emo[c.name] = c.emoji; });
    return '<div class="panel spend-cats"><h3>어디에 많이 썼나</h3><ul class="bars">' + rows.map(function (r) {
      var extra = { '직접 적음': '🧾', '마트 장보기': '🛒', '배달': '🍱', '편의점': '🏪', '외식': '🍽️', '간식·카페': '☕', '그 밖에': '🧺' }[r.category];
      return '<li class="bar-row"><span class="name">' + esc((emo[r.category] ? emo[r.category] + ' ' : extra ? extra + ' ' : '') + r.category) + '</span>' +
        '<span class="bar-track"><span class="bar-fill" style="width:' + Math.max(4, Math.round(r.share * 100)) + '%; display:block"></span></span>' +
        '<span class="n">' + won(r.total) + '</span></li>';
    }).join('') + '</ul></div>';
  }

  /** 알뜰 식단: 예산을 정했으면 더 살 재료 값이 적은 요리를 먼저 골라요. */
  function planCostOf() {
    if (!budget()) return null;
    return function (m) { return C.missingCost(m, state.purchases, D.SYNONYMS); };
  }

  /** 달이 막 바뀌어 비어 있을 때: 기록이 있는 지난달로 바로 가는 버튼 */
  function prevMonthBtn() {
    var pm = C.shiftMonth(ui.month, -1), on = function (d) { return typeof d === 'string' && d.slice(0, 7) === pm; };
    var has = state.history.some(function (h) { return on(h.at); }) || state.purchases.some(function (p) { return p && on(p.at); });
    return has ? '<button class="btn btn-sm" data-action="month" data-step="-1">' + Number(pm.slice(5)) + '월 기록 보기</button>' : '';
  }

  /* ---------- 한 해 돌아보기 ---------- */

  // 12월에는 올해, 1월에는 작년을 기록 탭 맨 위에 보여 줘요. 다른 달에는 '올해 돌아보기'라고 말하면 열려요.
  function renderYearCard() {
    var mon = Number(today.slice(5, 7)), y = Number(today.slice(0, 4)) - (mon === 1 ? 1 : 0);
    if ((mon !== 12 && mon !== 1) || ui.month !== today.slice(0, 7)) return '';
    var r = C.yearReview(state, y);
    if (!r || r.eaten + r.wasted + r.cooked < 5) return '';
    return '<button type="button" class="panel year-card" data-action="year-open" data-value="' + y + '"><span class="year-emoji" aria-hidden="true">🎁</span><span><strong>' + y + '년 돌아보기</strong><span class="hint">나는 어떤 냉장고지기였을까요?</span></span>' + icon('right') + '</button>';
  }
  function openYear(y) {
    ui.sheet = { type: 'year', year: y, returnFocus: document.activeElement };
    renderSheet();
  }
  function renderYearSheet() {
    var y = ui.sheet.year, r = C.yearReview(state, y), prev = C.yearReview(state, y - 1), next = y < Number(today.slice(0, 4)) && C.yearReview(state, y + 1);
    var go = (prev ? '<button class="btn btn-sm" data-action="year-open" data-value="' + (y - 1) + '">' + (y - 1) + '년</button>' : '') + (next ? '<button class="btn btn-sm" data-action="year-open" data-value="' + (y + 1) + '">' + (y + 1) + '년</button>' : '');
    var foot = go + '<span class="spacer"></span><button class="btn btn-primary" data-action="close-sheet">좋아요</button>';
    if (!r) return sheetFrame('🎁 ' + y + '년 돌아보기', '<div class="empty"><strong>' + y + '년 기록이 없어요</strong></div>', foot);
    var stat = function (cls, num, lbl) { return '<div class="stat ' + cls + '"><span class="num">' + num + '</span><span class="lbl">' + lbl + '</span></div>'; };
    var best = function (title, rows, pic) {
      return rows.length ? '<div class="year-top"><h3>' + title + '</h3><ol>' + rows.map(function (x, i) {
        return '<li>' + (rows[0].count > 1 ? '<span aria-hidden="true">' + ['🥇', '🥈', '🥉'][i] + '</span>' : '') + '<span class="year-pic" aria-hidden="true">' + pic(x) + '</span><strong>' + esc(x.name) + '</strong><span class="hint">' + x.count + '번</span></li>';
      }).join('') + '</ol></div>' : '';
    };
    var body = '<div class="year-hero"><span class="year-big" aria-hidden="true">' + r.title.emoji + '</span><strong>' + esc(r.title.name) + '</strong><span class="hint">' + esc(r.title.why) + '</span></div>' +
      '<div class="year-stats">' + stat('ok', r.cooked + '번', '해 먹은 요리') + stat('ok', r.eaten + '개', '다 먹은 재료') + stat(r.wasted ? 'bad' : 'ok', r.eaten + r.wasted ? Math.round(r.rate * 100) + '%' : '–', '버린 비율') + stat('', r.spent ? won(r.spent) : '–', '쓴 돈') + '</div>' +
      best('많이 해 먹은 요리', r.topCooked, function (x) { return C.dishEmoji(x.name); }) +
      best('많이 다 먹은 재료', r.topEaten, function (x) { return x.emoji ? foodPic(x.name, x.emoji) : '🥄'; }) +
      (r.best ? '<p class="tip">🌟 가장 알뜰했던 달은 <strong>' + r.best.month + '월</strong>이에요. ' + (r.best.rate ? '버린 비율이 ' + Math.round(r.best.rate * 100) + '%였어요.' : '하나도 버리지 않았어요!') + '</p>' : '');
    return sheetFrame('🎁 ' + y + '년 돌아보기', body, foot);
  }

  function renderStats() {
    var thisMonth = today.slice(0, 7);
    // 아직 아무 기록도 없으면 빈 달력과 0만 늘어놓지 않고 카드 하나로 보여 줘요.
    if (!state.history.length && !state.purchases.length && !state.cooked.length && !ui.ledgerAdd && !ui.budgetEdit && !budget()) {
      return '<h1 class="view-title">기록</h1><div class="empty"><strong>아직 기록이 없어요</strong>' +
        '<p>먹은 것, 버린 것, 쓴 돈이 여기에 쌓여요.</p>' + startFillBtn() +
        '<div class="empty-actions"><button class="btn" data-action="ledger-add-open">' + icon('plus') + '지출 적기</button>' +
        '<button class="btn" data-action="budget-edit">🐷 식비 정하기</button></div></div>';
    }
    var st = C.monthlyStats(state.history, ui.month);
    var monthWord = ui.month === thisMonth ? '이달' : Number(String(ui.month).slice(5, 7)) + '월';
    var html = '<div class="month-nav">' +
      '<button class="icon-btn" data-action="month" data-step="-1" aria-label="이전 달">' + icon('left') + '</button>' +
      '<h1 class="view-title" aria-live="polite">' + esc(C.formatMonth(ui.month)) + '</h1>' +
      '<button class="icon-btn" data-action="month" data-step="1" aria-label="다음 달"' + (ui.month >= thisMonth ? ' disabled' : '') + '>' + icon('right') + '</button>' +
      '</div>';

    html += renderYearCard();
    html += renderLedger();
    html += renderBadges();

    var pct = Math.round(st.wasteRate * 100);
    html += '<h2 class="section-title">먹은 것·버린 것' + infoTip('다 먹은 재료는 끝까지 먹은 것만 세고, 버린 재료는 일부만 버린 것도 한 번으로 세요. 버린 비율에는 버린 만큼만 넣어요. 계란 8개 중 2개를 버렸으면 4분의 1만 세요.', '세는 방법') + '</h2>@@TILES@@<div class="stats-tiles">' +
      '<div class="stat ok"><span class="num">' + st.consumed + '</span><span class="lbl">다 먹은 재료</span></div>' +
      '<div class="stat' + (st.wasted ? ' bad' : '') + '"><span class="num">' + st.wasted + '</span><span class="lbl">버린 재료</span></div>' +
      '<div class="stat"><span class="num">' + (st.total ? pct + '%' : '–') + '</span><span class="lbl">버린 비율</span></div>' +
      '@@MORE@@</div>';

    var spent = state.purchases.filter(function (p) { return p.at.slice(0, 7) === ui.month && p.price; })
      .reduce(function (a, p) { return a + p.price; }, 0);
    var wastedValue = st.rows.filter(function (h) { return h.action === 'wasted' && h.price; })
      .reduce(function (a, h) { return a + h.price; }, 0);
    var cookedRows = state.cooked.filter(function (c) { return c.at.slice(0, 7) === ui.month; });
    // 한 카드 안에 두 줄로: 다 먹은·버린·비율 / 버린 값·해 먹은 요리
    var moreTiles = (spent || wastedValue || cookedRows.length) ?
      '<div class="stat' + (wastedValue ? ' bad' : '') + ' wide"><span class="num sm">' + (wastedValue ? won(wastedValue) : '–') + '</span><span class="lbl">버린 재료 값</span></div>' +
      '<div class="stat ok"><span class="num">' + cookedRows.length + '</span><span class="lbl">해 먹은 요리</span></div>' : '';
    // 다 먹음·버림 비율 막대도 같은 카드 맨 아래에 붙여요(따로 카드를 두면 같은 숫자가 두 번 보여요).
    var okPct0 = 100 - pct;
    var ratioBar = st.total ? '<div class="ratio tiles-ratio" role="img" aria-label="다 먹음 ' + st.consumed + '건, 버림 ' + st.wasted + '건">' +
      (okPct0 ? '<span class="seg-ok" style="width:' + okPct0 + '%"></span>' : '') +
      (pct ? '<span class="seg-bad" style="width:' + pct + '%"></span>' : '') + '</div>' : '';
    // 기록이 하나도 없으면 0만 늘어놓지 않고 아래 안내 하나만 보여요
    html = st.total || moreTiles ? html.replace('@@TILES@@', '').replace('@@MORE@@', moreTiles + ratioBar) : html.slice(0, html.indexOf('@@TILES@@'));
    if (cookedRows.length) {
      var cookCount = {};
      cookedRows.forEach(function (c) { cookCount[c.name] = (cookCount[c.name] || 0) + 1; });
      html += '<div class="panel"><h3>' + monthWord + '에 해 먹은 요리' + infoTip('요리를 누르면 날짜를 고치거나, 잘못 적은 기록을 뺄 수 있어요.', '해 먹은 요리 안내') + '</h3><div class="chips wrap">' +
        Object.keys(cookCount).sort(function (a, b) { return cookCount[b] - cookCount[a]; }).map(function (n) {
          return '<button type="button" class="chip" data-action="ate-open" data-value="' + esc(n) + '">' + C.dishEmoji(n) + ' ' + esc(n) + (cookCount[n] > 1 ? ' <span class="sub">' + cookCount[n] + '번</span>' : '') + '</button>';
        }).join('') + '</div></div>';
    }

    if (!st.total) {
      html += '<div class="empty"><strong>' + monthWord + '에는 기록이 없어요</strong><p class="row-tip">재료를 다 먹거나 버리면 여기에 쌓여요' + infoTip('무엇을 자주 버리는지 보고 다음 장보기 양을 줄여 보세요.') + '</p>' + prevMonthBtn() + '</div>';
      return html;
    }


    if (st.topWasted.length) {
      // 누르면 그 재료를 오래 두는 법을 바로 알려 줘요. 거의 1번씩이라 막대 대신 그림 칩으로, 여러 번 버린 것만 숫자를 붙여요.
      html += '<div class="panel"><h3>버린 재료' + infoTip('재료를 누르면 오래 두는 법을 알려 줘요. 숫자가 붙은 건 여러 번 버린 재료예요. 다음 장보기 때 양을 줄이거나 얼려 보세요.', '버린 재료 안내') + '</h3><div class="chips wrap">' +
        st.topWasted.map(function (w) {
          return '<button type="button" class="chip" data-action="keep-tip" data-value="' + esc(w.name) + '" aria-label="' + esc(w.name) + ' ' + w.count + '번 버림. 보관법 보기">' +
            (w.emoji ? foodPic(w.name, w.emoji) + ' ' : '') + esc(w.name) + (w.count > 1 ? ' <span class="waste-n">' + w.count + '번</span>' : '') + '</button>';
        }).join('') + '</div></div>';
    }

    var logCut = !ui.logAll && st.rows.length > 10;
    html += '<div class="panel"><h3>기록 ' + st.rows.length + '건' + infoTip('잘못 적은 기록은 눌러서 고치거나 지울 수 있어요.', '기록 안내') + '</h3><ul class="log">' +
      (logCut ? st.rows.slice(0, 7) : st.rows).map(function (h) {
        var p = h.at.split('-');
        return '<li><button type="button" class="log-row" data-action="log-open" data-id="' + esc(h.id) + '" aria-label="' + esc(h.name + ' ' + (h.action === 'wasted' ? '버림' : '다 먹음')) + '. 기록 고치기"><span class="date">' + Number(p[1]) + '.' + Number(p[2]) + '</span>' +
          '<span class="name">' + (h.emoji ? '<span class="em" aria-hidden="true">' + foodPic(h.name, h.emoji) + '</span>' : '') + esc(h.name) + (h.amount ? ' <span class="sub">' + esc(h.amount) + '</span>' : '') + '</span>' +
          '<span class="pill ' + (h.action === 'wasted' ? 'bad">버림' : 'ok">다 먹음') + '</span></button></li>';
      }).join('') + '</ul>' + (st.rows.length > 10 ? '<button class="btn btn-sm btn-ghost ledger-more" data-action="log-all">' + (logCut ? (st.rows.length - 7) + '건 더 보기' : '접기') + '</button>' : '') + '</div>';
    return html;
  }

  /* ---------- 시트: 재료 넣기/고치기 ---------- */

  function blankDraft() {
    return {
      name: '', emoji: '', category: '기타',
      location: ui.location !== 'all' ? ui.location : 'fridge',
      fridgeId: targetFridge(),
      qty: 1, unit: '개', boughtAt: today, expiresAt: '', memo: '', price: ''
    };
  }

  /**
   * 추천 재료의 보관 정보로 입력값을 채웁니다.
   * 입력한 이름이 더 구체적이면(예: '냉동 삼겹살') 그 이름을 그대로 둡니다.
   */
  function applyPreset(draft, preset) {
    var typed = C.normalize(draft.name);
    var keys = [preset.name].concat(preset.aliases).map(C.normalize);
    var partial = !typed || keys.some(function (k) { return k.indexOf(typed) === 0 && k !== typed; });
    if (partial) draft.name = preset.name;
    draft.emoji = preset.emoji;
    draft.category = preset.category;
    draft.location = /냉동/.test(draft.name) ? 'freezer' : preset.location;
    draft.unit = preset.unit;
    if (preset.dish) draft.source = '남은 음식'; else if (draft.source === '남은 음식') draft.source = '';
    if (C.isBulkUnit(preset.unit) && Number(draft.qty) <= 1) draft.qty = preset.unit === 'g' ? 300 : preset.unit === 'ml' ? 500 : 1;
    return fillExpiryFromPreset(draft, preset);
  }

  /** 냉동은 최소 30일, 그 밖에는 추천 보관일로 유통기한을 채웁니다. */
  function presetDays(preset, location) {
    if (location === 'freezer' && preset.location !== 'freezer') return Math.max(preset.days, 30);
    return preset.days;
  }

  function fillExpiryFromPreset(draft, preset) {
    var days = presetDays(preset, draft.location);
    draft.expiresAt = C.addDays(draft.boughtAt || today, days);
    if (!ui.sheet) return '';
    ui.sheet.preset = preset;
    ui.sheet.autoExpiry = true;
    ui.sheet.autoNote = preset.name + C.josa(preset.name, '은', '는') + ' 보통 ' + D.locationLabel(draft.location) + ' ' + C.keepText(days) + ' 정도 보관해요. 그 기준으로 유통기한을 채웠어요. 포장지에 적힌 날짜가 있으면 그걸로 고쳐 주세요.';
    return '';
  }

  /**
   * 추천을 누르지 않고 이름만 쳐도 위치·단위·유통기한을 채워요(비워 두면 '기한 없음'이 되어 알림이 안 와요).
   * 직접 고른 칸(s.touched)은 건드리지 않고, 화면은 다시 그리지 않아서 치던 글자가 끊기지 않아요.
   */
  function fillByName(s) {
    var d = s.draft, t = s.touched, name = String(d.name || '').trim(), base = s.base;
    if (s.id || !base) return;
    var form = $('item-form'), many = manyNames(s).length > 1;
    if (form) form.classList.toggle('is-many', many);
    if (many) return;
    var p = name ? C.itemPreset(name, D.PRESETS, null, '샀어') : null;
    if (!t.location) d.location = !p ? base.location : /냉동/.test(name) ? 'freezer' : p.location;
    if (!t.unit) d.unit = p ? p.unit : base.unit;
    if (!t.qty && !t.unit) d.qty = p && C.isBulkUnit(p.unit) ? (p.unit === 'g' ? 300 : p.unit === 'ml' ? 500 : 1) : base.qty;
    if (!t.category) d.category = p ? p.category : base.category;
    if (p && p.dish) d.source = '남은 음식'; else if (d.source === '남은 음식') d.source = '';
    if (!t.expiresAt) {
      if (p) fillExpiryFromPreset(d, p);
      else { d.expiresAt = base.expiresAt; s.preset = null; s.autoExpiry = false; }
    }
    [['f-qty', d.qty], ['f-unit', d.unit], ['f-category', d.category], ['f-expires', d.expiresAt]].forEach(function (x) { var el = $(x[0]); if (el) el.value = x[1]; });
    document.querySelectorAll('#item-form [data-action="draft-loc"]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.value === d.location)); });
    showExpHint();
  }

  /** 이름 칸에 '우유, 두부'처럼 여러 개를 적었으면 그 이름들 */
  function manyNames(s) { return s.id || s.shoppingId ? [] : C.shopLines(s.draft.name, D.PRESETS); }
  /** 여러 개를 한 번에 넣을 재료들. 모르는 이름은 기한 없이 넣고, 먹는 것이 아니면 빼요. */
  function manyItems(names) {
    return names.map(function (n, i) {
      var plan = stockPlan([{ id: String(i), name: n }]);
      if (plan.goods.length) return null;
      if (plan.items[0]) return stockItem(plan.items[0]);
      var sp = C.shopParts(n);
      return C.normalizeItem(Object.assign(blankDraft(), { id: C.uid(), name: sp.name || n, qty: sp.qty || 1, unit: sp.unit || '개', price: null, addedAt: Date.now() }));
    }).filter(Boolean);
  }
  function saveManyItems(names) {
    var list = manyItems(names), noDate = list.filter(function (x) { return !x.expiresAt; });
    if (!list.length) { showToast('냉장고에 넣을 재료가 없어요.'); return; }
    closeSheet(true);
    commit(function () { list.forEach(function (x) { state.items.push(x); }); },
      { msg: '🧊 ' + buyWords(list.map(function (x) { return x.name; })) + C.josa(list.length > 3 ? '개' : list[list.length - 1].name, '을', '를') + ' 넣었어요.' + (noDate.length ? ' ' + buyWords(noDate.map(function (x) { return x.name; })) + '의 기한은 재료를 눌러 적어 주세요.' : '') });
  }

  function expHintHtml(s) {
    var h = esc(expiryHint(s.draft.expiresAt));
    return h && s.autoExpiry && s.autoNote ? h + ' · ✨ 보통 기한' + infoTip(s.autoNote, '유통기한') : h;
  }
  function showExpHint() { var el = $('exp-hint'); if (el && ui.sheet && ui.sheet.draft) el.innerHTML = expHintHtml(ui.sheet); }

  function openItemSheet(id, opts) {
    opts = opts || {};
    var draft;
    if (id) {
      var item = findItem(id);
      if (!item) return;
      draft = JSON.parse(JSON.stringify(item));
      draft.price = item.unitPrice ? String(Math.round(item.unitPrice * Number(item.qty))) : '';
      draft.pricePrefill = draft.price;
      var lowNow = (state.lowAlerts || {})[C.canonical(item.name, D.SYNONYMS)];
      draft.lowAt = lowNow ? String(lowNow) : '';
    } else {
      draft = blankDraft();
    }
    ui.sheet = { type: 'item', id: id || null, opened: id ? C.normalizeItem(JSON.parse(JSON.stringify(item))) : null, draft: draft, errors: {}, note: '', preset: null, autoExpiry: false, autoNote: '', touched: { location: !id && ui.location !== 'all' }, base: id ? null : Object.assign({}, draft), editOpen: !!opts.edit, shoppingId: opts.shoppingId || null, returnFocus: document.activeElement };
    if (!id && opts.name) {
      // 장보기 줄 '라면 20개'·'대파 2단' → 이름과 양을 나눠 채워요.
      var qm = C.shopParts(opts.name);
      var baseName = qm.name;
      draft.name = baseName;
      var preset = C.itemPreset(baseName, D.PRESETS, null, '샀어');
      if (preset) ui.sheet.note = applyPreset(draft, preset);
      if (qm.qty !== null) {
        draft.qty = String(qm.qty);
        ui.sheet.touched.qty = ui.sheet.touched.unit = true;
        if (qm.unit && (qm.unit !== '개' || qm.qty >= 10)) draft.unit = qm.unit;
      }
    }
    renderSheet();
    if (!id) focusLater('f-name');
  }

  function focusLater(elId) {
    window.setTimeout(function () {
      var el = $(elId);
      if (el) { el.focus(); if (el.setSelectionRange && el.value) try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { /* date 입력 등 */ } }
    }, 30);
  }

  /** 이 재료가 들어가는 요리 3개(지금 냉장고로 많이 채워지는 순). */
  function itemRecipeChips(item) {
    var top = recipeMatches().filter(function (m) {
      return m.have.some(function (h) { return h.item && h.item.id === item.id; });
    }).slice(0, 3);
    if (!top.length) return '';
    return '<div class="item-recipes"><p class="suggest-title">' + esc(item.name) + (/[가-힣]$/.test(item.name) && (item.name.charCodeAt(item.name.length - 1) - 0xac00) % 28 === 8 ? '로' : C.josa(item.name, '으로', '로')) + ' 만들 요리</p><div class="chips">' +
      top.map(function (m) {
        var miss = m.missing.length ? ' <span class="hint">' + C.lackShort(m.missing, staleItem) + '</span>' : ' <span class="hint">다 있음</span>';
        return '<button class="chip" data-action="item-recipe" data-key="' + esc(m.recipe.id) + '">' + C.dishEmoji(m.recipe.name) + ' ' + esc(m.recipe.name) + miss + '</button>';
      }).join('') + '</div></div>';
  }

  function partPanel(item, part) {
    var ps = part ? C.partSteps(item.qty, item.unit) : null;
    if (!ps) return '';
    return '<div class="part-panel"><div class="stepper part-step">' +
      '<button class="step" data-action="part-step" data-dir="-1" aria-label="줄이기"' + (part <= ps.step ? ' disabled' : '') + '>−</button>' +
      '<output aria-live="polite">' + esc(C.formatQty(part, item.unit)) + '</output>' +
      '<button class="step" data-action="part-step" data-dir="1" aria-label="늘리기"' + (part >= ps.max ? ' disabled' : '') + '>+</button></div>' +
      '<div class="part-do"><button class="btn" data-action="part-do" data-kind="consumed" data-id="' + esc(item.id) + '">😋 먹었어요</button>' +
      '<button class="btn btn-danger" data-action="part-do" data-kind="wasted" data-id="' + esc(item.id) + '">🗑️ 버렸어요</button>' +
      (C.thawable(item) ? '<button class="btn" data-action="thaw" data-part="1" data-id="' + esc(item.id) + '">❄️ 냉장실로</button>' : '') + '</div></div>';
  }

  function renderItemSheet() {
    var s = ui.sheet;
    var d = s.draft;
    var editing = !!s.id;
    var original = editing ? findItem(s.id) : null;
    var html = '';

    // 고칠 때는 고치는 칸만 보여요. 저장하지 않은 채 '버림'을 잘못 누르는 일도 없어요
    if (original && !s.editOpen) {
      var left = C.daysLeft(original, today);
      var st = C.freshness(left, soonDays());
      var finishes = C.isBulkUnit(original.unit) || Number(original.qty) <= 1;
      html += '<div class="status-card st-' + st + ' loc-' + original.location + '">' +
        '<div class="status-top"><span class="item-emoji" aria-hidden="true">' + itemPic(original) + '</span>' +
        '<div class="txt"><div class="sc-name">' + esc(original.name) + '</div>' +
        '<div class="hint">' + esc(D.locationLabel(original.location) + ' · ' + C.formatQty(original.qty, original.unit) + (original.expiresAt ? ' · ' + C.nearDate(original.expiresAt, today) + '까지' : '') + (original.boughtAt ? ' · ' + C.nearDate(original.boughtAt, today) + '\u00a0산' : '') + (original.openedAt ? ' · ' + formatDate(original.openedAt) + ' ' + openWord(original.name) : '') + (original.frozenAt ? ' · ' + C.nearDate(original.frozenAt, today) + '\u00a0얼림' : '')) + '</div></div>' +
        '<span class="tape" title="' + esc(C.leftText(left)) + '">' + esc(C.dday(left)) + '</span></div>' +
        '<div class="status-actions">' +
        (finishes ? '' : '<button class="btn" data-action="use-one" data-id="' + esc(original.id) + '">1' + esc(original.unit) + ' 먹음</button>') +
        '<button class="btn" data-action="finish" data-kind="consumed" data-id="' + esc(original.id) + '">다 먹음</button>' +
        '<button class="btn btn-danger" data-action="finish" data-kind="wasted" data-id="' + esc(original.id) + '">버림</button>' +
        (left >= 0 && canFreeze(original) ? '<span class="act-pair"><button class="btn" data-action="freeze" data-id="' + esc(original.id) + '">' + icon('snow') + '냉동실로</button>' +
          (st === 'today' || st === 'soon' ? infoTip('다 못 먹을 것 같으면 냉동실로 옮겨 기한을 늘려 보세요.') : '') + '</span>' : '') +
        (C.thawable(original) ? '<span class="act-pair"><button class="btn" data-action="thaw" data-id="' + esc(original.id) + '">❄️ 냉장실로</button>' + infoTip('녹일 때 눌러 주세요. 녹인 재료는 금방 상해서 기한을 이틀 안으로 당겨요.' + (C.partSteps(original.qty, original.unit) ? ' 일부만 녹이려면 일부만을 눌러 양을 고르세요.' : ''), '해동 안내') + '</span>' : '') +
        (left >= 0 && !original.openedAt && original.location !== 'freezer' ? '<span class="act-pair"><button class="btn" data-action="mark-opened" data-id="' + esc(original.id) + '">' + (C.cutDays(original.name) ? '🔪 잘랐어요</button>' + infoTip('자른 날을 적어요. 자른 채소·과일은 빨리 상해서 유통기한을 알아서 당겨요. 여러 개면 하나만 떼어 적어요. "' + original.name + ' 잘랐어"라고 말해도 돼요.', '잘랐어요 안내') : '🫙 뜯었어요</button>' + infoTip('뜯은 날을 적어요. 우유·두부·햄처럼 뜯으면 빨리 상하는 재료는 유통기한을 알아서 당겨요. "우유 뜯었어"라고 말해도 돼요.', '뜯었어요 안내')) + '</span>' : '') +
        (C.partSteps(original.qty, original.unit) ? '<button class="btn" data-action="part-open" aria-expanded="' + (s.part ? 'true' : 'false') + '">🍽️ 일부만</button>' : '') +
        '</div>' + partPanel(original, s.part) +
        (original.memo ? '<p class="sc-memo">📝 ' + esc(original.memo) + '</p>' : '') +
        '</div>';
      var tip = D.storageTip(original.name, C);
      // 남은 음식은 재료와 날수가 달라서 보여 주지 않아요.
      var keep = original.source === C.LEFTOVER ? null : C.keepAnswer(original.name, 'how', null, { presets: D.PRESETS, more: D.MORE_FOODS, noFreeze: D.NO_FREEZE });
      var prepT = keep && D.PREP[original.name] ? D.prepTip(original.name) : null;
      if (tip || keep) html += '<details class="keep-tip"><summary><span class="keep-tip-ic" aria-hidden="true">💡</span><strong>보관' + (prepT ? '·손질' : '') + ' 꿀팁</strong></summary>' + (keep ? '<p><b>' + esc(keep.where) + '</b></p>' : '') + (tip ? '<p>' + esc(tip) + '</p>' : '') + (prepT ? '<p><b>손질</b> ' + esc(prepT) + '</p>' : '') + '</details>';
      html += itemRecipeChips(original);
      // 누르는 까닭은 대개 '먹음·버림'이라, 고치는 칸은 버튼을 눌러야 펼쳐요
      return sheetFrame('무엇을 할까요?', html, '<button class="btn foot-main" data-action="item-edit-open">✏️ 이름·수량·기한 고치기</button><span class="spacer"></span><button class="btn btn-ghost foot-close" data-action="close-sheet">닫기</button>');
    }

    if (!editing && !s.shoppingId) {
      html += '<button class="entry entry-sm" data-action="open-import">' + icon('receipt') +
        '<span class="entry-txt"><strong>여러 개 한 번에 넣기</strong><span>구매내역·영수증 가져오기</span></span>' + icon('right') + '</button>';
    }

    var e = s.errors;
    html += '<form id="item-form" novalidate class="sheet-form' + (manyNames(s).length > 1 ? ' is-many' : '') + '" style="display:flex;flex-direction:column;gap:16px">';

    html += '<div class="field"><div class="label-row"><label for="f-name">이름</label>' +
      (!editing && canScan() ? '<button type="button" class="btn btn-sm scan-btn" data-action="scan-barcode">' + '<span aria-hidden="true">▥</span> 바코드</button>' +
        infoTip('상품 바코드를 비추면 상품 이름을 찾아 재료와 유통기한을 채워요. 처음 보는 상품은 이름을 고쳐 넣으면 다음부터 기억해요.', '바코드 안내') : '') + '</div>' +
      '<input class="input' + (e.name ? ' is-invalid' : '') + '" id="f-name" data-field="name" maxlength="' + (editing ? 40 : 300) + '" autocomplete="off" placeholder="예: 우유, 대파, 삼겹살" value="' + esc(d.name) + '"' + (e.name ? ' aria-invalid="true" aria-describedby="err-name"' : '') + '>' +
      (e.name ? '<p class="err" id="err-name">' + esc(e.name) + '</p>' : '') +
      (editing ? '' : '<div id="name-suggest">' + suggestHtml(d.name) + '</div>') +
      '</div>';

    if (s.note) html += '<p class="note" role="status">' + esc(s.note) + '</p>';

    if (state.fridges.length > 1) {
      html += '<div class="field"><span class="label" id="fr-label">냉장고</span><div class="chips wrap" role="group" aria-labelledby="fr-label">' +
        state.fridges.map(function (f) {
          return '<button type="button" class="chip" data-action="draft-fridge" data-value="' + esc(f.id) + '" aria-pressed="' + ((d.fridgeId || state.fridges[0].id) === f.id) + '">🧊 ' + esc(f.name) + '</button>';
        }).join('') + '</div></div>';
    }
    html += '<div class="field"><span class="label" id="loc-label">보관 위치</span><div class="seg" role="group" aria-labelledby="loc-label">' +
      D.LOCATIONS.map(function (l) {
        return '<button type="button" data-action="draft-loc" data-value="' + l.key + '" aria-pressed="' + (d.location === l.key) + '">' + esc(l.label) + '</button>';
      }).join('') + '</div></div>';

    // 꼭 필요한 것(이름·위치·수량·유통기한)만 먼저, 나머지는 '더 적기'에 접어 둬요.
    html += '<div class="row2 row2-qty">' +
      '<div class="field"><label for="f-qty">수량</label><div class="qty">' +
      '<button type="button" class="step" data-action="qty-step" data-dir="-1" aria-label="수량 줄이기">−</button>' +
      '<input class="input' + (e.qty ? ' is-invalid' : '') + '" id="f-qty" type="number" inputmode="decimal" min="0" step="any" data-field="qty" value="' + esc(d.qty) + '">' +
      '<button type="button" class="step" data-action="qty-step" data-dir="1" aria-label="수량 늘리기">+</button>' +
      '<label class="sr-only" for="f-unit">단위</label><select class="input" id="f-unit" data-field="unit">' +
      unitOptions(d.unit) + '</select>' +
      '</div>' + (e.qty ? '<p class="err">' + esc(e.qty) + '</p>' : '') + '</div>' +
      '<div class="field"><div class="label-row"><span class="row-tip"><label for="f-expires">유통기한</label>' + infoTip('비워 두면 기한 없는 재료로 목록 맨 아래에 보여요. 📷 사진으로 포장지 날짜를 찍으면 채워 줘요.', '유통기한') + '</span>' +
      '<label class="btn btn-sm scan-btn exp-photo' + (s.expBusy ? ' is-busy' : '') + '" title="포장지 날짜를 찍어서 채우기">' + (s.expBusy ? '읽는 중…' : '📷 사진') +
      '<input id="expiry-photo" type="file" accept="image/*" capture="environment" hidden' + (s.expBusy ? ' disabled' : '') + '></label></div>' +
      '<input class="input' + (e.expiresAt ? ' is-invalid' : '') + '" type="date" id="f-expires" data-field="expiresAt" value="' + esc(d.expiresAt) + '"></div>' +
      '</div>';


    var quick = [[3, '+3일'], [7, '+1주'], [14, '+2주'], ['1m', '+1달'], ['3m', '+3달'], ['none', '기한 없음']];
    // 기한 없이 적어 둔 재료면 산 날(없으면 오늘)부터 보통 기한을 한 번에 넣는 칩을 먼저 보여 줘요.
    var usualP = editing && !d.expiresAt ? C.itemPreset(d.name, D.PRESETS, d) : null;
    var usualTo = usualP && usualP.days ? C.addDays(C.isISODate(d.boughtAt) ? d.boughtAt : today, usualP.days) : '';
    html += '<div class="field"><div class="chips wrap exp-chips" role="group" aria-label="오늘부터 유통기한 빠르게 정하기">' +
      (usualTo ? '<button type="button" class="chip chip-usual" data-action="exp-quick" data-value="to:' + usualTo + '" aria-label="' + esc(usualP.name) + ' 보통 ' + C.keepText(usualP.days) + ', ' + esc(formatDate(usualTo)) + '까지">✨ 보통 ' + C.keepText(usualP.days) + ' · ' + esc(C.nearDate(usualTo, today)) + '</button>' : '') +
      quick.map(function (q) { return '<button type="button" class="chip" data-action="exp-quick" data-value="' + q[0] + '">' + q[1] + '</button>'; }).join('') +
      '</div><p class="hint row-tip" id="exp-hint">' + expHintHtml(s) + '</p></div>';

    var moreOpen = s.moreOpen !== undefined ? s.moreOpen : !!(editing && (d.price || d.memo || d.lowAt));
    html += '<details class="more-fields"' + (moreOpen ? ' open' : '') + '><summary>더 적기 · 종류, 산 날, 가격, 메모, 알림</summary><div class="more-fields-body">' +
      '<div class="row2">' +
      '<div class="field"><label for="f-category">종류</label><select class="input select" id="f-category" data-field="category">' +
      D.CATEGORIES.map(function (c) { return opt(c.name, c.emoji + ' ' + c.name, d.category); }).join('') + '</select></div>' +
      '<div class="field"><label for="f-bought">산 날</label><input class="input" type="date" id="f-bought" data-field="boughtAt" value="' + esc(d.boughtAt) + '"></div>' +
      (d.location === 'freezer' && editing ? '<div class="field"><label for="f-frozen">얼린 날</label><input class="input" type="date" id="f-frozen" data-field="frozenAt" max="' + today + '" value="' + esc(d.frozenAt || '') + '"></div>' : '') +
      '</div><div id="exp-follow">' + expFollow(s) + '</div>';
    html += '<div class="field"><label for="f-price">산 가격 <span class="hint">(선택 · 지금 수량 전체)</span></label>' +
      '<input class="input" id="f-price" type="number" inputmode="numeric" min="0" step="10" data-field="price" placeholder="예: 5980" value="' + esc(d.price) + '"></div>';

    html += '<div class="field"><div class="label-row"><span class="row-tip"><label for="f-low">🔔 이만큼 남으면 알려 주기</label>' + infoTip('먹어서 이 수 이하로 줄면 알려 주고 장보기에 담는 버튼을 보여 줘요. 비워 두면 알리지 않아요. 말로 "계란 3개 남으면 알려줘"라고 해도 돼요.') + '</span></div>' +
      '<input class="input" id="f-low" type="number" inputmode="decimal" min="0" step="1" data-field="lowAt" placeholder="예: 2 (비워 두면 안 알려요)" value="' + esc(d.lowAt || '') + '"></div>';
    html += '<div class="field"><label for="f-memo">메모</label><textarea class="input" id="f-memo" rows="2" maxlength="200" data-field="memo" placeholder="예: 반 남음, 찌개용">' + esc(d.memo) + '</textarea></div>';
    html += '</div></details>';
    html += '</form>';

    var foot = (editing ? '<button class="btn btn-ghost btn-danger" data-action="delete-item" data-id="' + esc(s.id) + '">기록 없이 삭제</button>' : '') +
      '<span class="spacer"></span>' +
      '<button class="btn" data-action="close-sheet">취소</button>' +
      '<button class="btn btn-primary" type="submit" form="item-form">' + (editing ? '저장' : '넣기') + '</button>';

    return sheetFrame(editing ? '재료 고치기' : '재료 넣기', html, foot);
  }

  function unitOptions(current) {
    var units = D.UNITS.slice();
    if (current && units.indexOf(current) < 0) units.unshift(current);
    return units.map(function (u) { return opt(u, u, current); }).join('');
  }

  /** 고치는 화면에서 산 날·얼린 날을 바꾸면, 그날부터 센 보통 기한으로 맞추는 단추. 저절로 바꾸지는 않아요. */
  function expFollow(s) {
    var d = s.draft, f = s.dayField, day = f && d[f], p;
    if (!s.id || !C.isISODate(day) || day > today || (f === 'boughtAt' && d.location === 'freezer') || (f === 'frozenAt' && d.location !== 'freezer') || d.openedAt) return '';
    p = C.itemPreset(d.name, D.PRESETS, d);
    var days = p ? C.presetShelfDays(p, d.location, d.name) : 0, to = days ? C.addDays(day, days) : '';
    if (!to || to === d.expiresAt) return '';
    return '<span class="row-tip"><button type="button" class="chip chip-usual" data-action="exp-quick" data-value="to:' + to + '">✨ 기한도 ' + esc(C.nearDate(to, today)) + '까지로</button>' +
      infoTip((f === 'frozenAt' ? '얼린 날' : '산 날') + '부터 보통 ' + C.keepText(days) + ' 보관해요. 포장지에 적힌 날짜가 있으면 그 날짜가 더 정확해요.', '기한 맞추기') + '</span>';
  }
  function showExpFollow() { var el = $('exp-follow'); if (el && ui.sheet && ui.sheet.draft) el.innerHTML = expFollow(ui.sheet); }
  function expiryHint(exp) {
    if (!exp) return '';
    if (!C.isISODate(exp)) return '';
    var left = C.daysBetween(today, exp);
    // 'D-3 · … · 3일 남음'은 같은 말을 두 번 하는 셈이라 한 번만 써요
    return formatDate(exp) + ' · ' + C.leftText(left);
  }

  function suggestHtml(name) {
    var list;
    var title;
    var names = ui.sheet && ui.sheet.type === 'item' ? manyNames(ui.sheet) : [];
    if (names.length > 1) {
      var found = manyItems(names);
      return '<p class="suggest-title row-tip" style="margin-top:4px">✨ 한 번에 넣어요' + infoTip('위치·수량·기한은 재료마다 보통 값으로 채워요. 넣은 뒤 재료를 눌러 고칠 수 있어요.', '여러 개 넣기') + '</p><ul class="many-list">' +
        found.map(function (x) {
          return '<li><span aria-hidden="true">' + foodPic(x.name, x.emoji || D.categoryEmoji(x.category), x) + '</span><strong>' + esc(x.name) + '</strong><span class="hint">' + esc(C.formatQty(x.qty, x.unit) + ' · ' + D.locationLabel(x.location) + ' · ' + (x.expiresAt ? C.dday(C.daysBetween(today, x.expiresAt)) : '기한 없음')) + '</span></li>';
        }).join('') + '</ul>' + (found.length < names.length ? '<p class="hint">🧺 먹는 것이 아닌 ' + (names.length - found.length) + '개는 빼고 넣어요.</p>' : '');
    }
    if (!String(name || '').trim()) {
      list = D.POPULAR.map(function (n) { return C.findPreset(n, D.PRESETS); }).filter(Boolean);
      title = '자주 넣는 재료';
    } else {
      list = C.searchPresets(name, D.PRESETS, 6);
      // '계란국'을 적었는데 계란(21일)을 권하지 않게, 음식이면 음식 기한을 먼저 보여 줘요.
      var dish = C.itemPreset(name, D.PRESETS);
      if (dish && (dish.dish || dish.more)) list = [dish].concat(list.filter(function (p) { return [p.name].concat(p.aliases || []).some(function (k) { return C.normalize(k).indexOf(C.normalize(name)) === 0; }); }));
      title = '눌러서 보관 정보 채우기';
    }
    if (!list.length) return '';
    return '<p class="suggest-title" style="margin-top:4px">' + title + '</p><div class="chips wrap' + (String(name || '').trim() ? '' : ' chips-popular') + '">' +
      list.map(function (p) {
        return '<button type="button" class="chip" data-action="pick-preset" data-name="' + esc(p.name) + '"' + (p.dish || p.more ? ' data-dish="1"' : '') + '>' +
          foodPic(p.name, p.emoji) + ' ' + esc(p.name) + ' <span class="sub">' + esc(D.locationLabel(p.location)) + ' ' + C.keepText(p.days) + '</span></button>';
      }).join('') + '</div>';
  }

  /* ---------- 바코드 찍어서 넣기 ---------- */

  function nativeScanner() {
    var p = plugin('ShareIn');
    return nativeApp && p && typeof p.scanBarcode === 'function' ? p : null;
  }

  function canScan() { return !!nativeScanner() || ('BarcodeDetector' in window && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)); }

  var scan = null;

  function stopScan() {
    if (!scan) return;
    scan.stopped = true;
    if (scan.stream) scan.stream.getTracks().forEach(function (t) { t.stop(); });
    if (scan.layer) scan.layer.remove();
    scan = null;
  }

  function startScan() {
    var ns = nativeScanner();
    if (ns) {
      // 앱: 구글 코드 스캐너 화면으로 찍어요(카메라 권한 필요 없음).
      ns.scanBarcode().then(function (r) {
        var code = r && r.code;
        if (!code) return;
        if (C.isBarcode(code)) takeBarcode(code); else showToast('상품 바코드가 아니에요.');
      }, function () { showToast('바코드를 읽지 못했어요. 구글 Play 서비스를 업데이트해 보세요.'); });
      return;
    }
    if (!canScan() || scan) return;
    var detector;
    try { detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] }); } catch (e) {
      try { detector = new window.BarcodeDetector(); } catch (e2) { showToast('이 브라우저는 바코드를 읽지 못해요.'); return; }
    }
    var layer = document.createElement('div');
    layer.className = 'scan-layer';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-label', '바코드 찍기');
    layer.innerHTML = '<video playsinline muted></video><div class="scan-frame" aria-hidden="true"></div>' +
      '<p class="scan-say" role="status">바코드를 네모 안에 비춰 주세요</p>' +
      '<div class="scan-actions"><label class="btn" for="scan-photo">사진에서 읽기</label><input class="sr-only" type="file" id="scan-photo" accept="image/*" capture="environment">' +
      '<button class="btn btn-primary" data-action="scan-cancel">그만</button></div>';
    document.body.appendChild(layer);
    scan = { detector: detector, layer: layer, stopped: false };
    var cur = scan;
    var video = layer.querySelector('video');
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false }).then(function (stream) {
      if (cur.stopped) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      cur.stream = stream;
      video.srcObject = stream;
      return video.play().then(function () {
        var tick = function () {
          if (cur.stopped) return;
          detector.detect(video).then(function (codes) {
            var hit = (codes || []).map(function (c) { return c.rawValue; }).filter(C.isBarcode)[0];
            if (hit) { stopScan(); takeBarcode(hit); return; }
            setTimeout(tick, 200);
          }, function () { setTimeout(tick, 400); });
        };
        tick();
      });
    }).catch(function () {
      var say = layer.querySelector('.scan-say');
      if (say) say.textContent = '카메라를 쓸 수 없어요. "사진에서 읽기"로 바코드 사진을 골라 주세요.';
    });
  }

  function scanPhoto(file) {
    if (!scan) return;
    var cur = scan;
    var say = cur.layer.querySelector('.scan-say');
    createImageBitmap(file).then(function (bmp) { return cur.detector.detect(bmp); }).then(function (codes) {
      var hit = (codes || []).map(function (c) { return c.rawValue; }).filter(C.isBarcode)[0];
      if (hit) { stopScan(); takeBarcode(hit); }
      else if (say) say.textContent = '사진에서 바코드를 찾지 못했어요. 바코드가 크게 나오게 다시 찍어 주세요.';
    }, function () { if (say) say.textContent = '사진을 읽지 못했어요.'; });
  }

  /** 읽은 바코드로 입력칸을 채웁니다: 내가 전에 넣은 이름 → Open Food Facts(무료 공개 상품 정보) 순서로 찾아요. */
  function takeBarcode(code) {
    var s = ui.sheet;
    if (!s || s.type !== 'item') return;
    s.draft.barcode = code;
    var known = (state.barcodes || {})[code];
    var fill = function (name, title, fromMemory) {
      var d = s.draft;
      var preset = C.matchProduct(name, D.PRESETS, D.NON_FOOD) || C.matchProduct(title, D.PRESETS, D.NON_FOOD);
      d.name = fromMemory ? name : (preset ? preset.name : title.slice(0, 40));
      if (preset) applyPreset(d, preset);
      if (title && !d.memo) d.memo = title;
      var q = C.parseQuantity(title || '');
      if (q.size && C.isBulkUnit(d.unit)) {
        var conv = q.size.unit === d.unit ? q.size.value : (q.size.unit === 'L' && d.unit === 'ml' ? q.size.value * 1000 : q.size.unit === 'kg' && d.unit === 'g' ? q.size.value * 1000 : null);
        if (conv) d.qty = conv;
      }
      renderSheet();
      showToast((fromMemory ? '기억해 둔 상품이에요: ' : '찾았어요: ') + (title || name));
    };
    if (known) { fill(known.name, known.title || '', true); return; }
    showToast('상품 정보를 찾고 있어요…');
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 7000);
    fetch('https://world.openfoodfacts.org/api/v2/product/' + code + '.json?fields=product_name,product_name_ko,brands,quantity', ctl ? { signal: ctl.signal } : {})
      .then(function (r) { return r.json(); })
      .then(function (data) {
        clearTimeout(timer);
        if (ui.sheet !== s) return;
        var title = data && data.status === 1 ? C.offTitle(data.product) : '';
        if (title) fill(title, title, false);
        else { showToast('처음 보는 바코드예요. 이름을 적어 넣으면 다음부터 기억해요.'); focusLater('f-name'); }
      }, function () {
        clearTimeout(timer);
        if (ui.sheet !== s) return;
        showToast('상품 정보를 못 가져왔어요. 이름을 적어 넣으면 다음부터 기억해요.');
        focusLater('f-name');
      });
  }

  function saveItemSheet() {
    var s = ui.sheet;
    var names = manyNames(s);
    if (names.length > 1) { saveManyItems(names); return; }
    var d = s.draft;
    d.name = String(d.name || '').trim();
    d.qty = Number(d.qty);
    s.errors = C.validateItem(d);
    if (Object.keys(s.errors).length) {
      renderSheet();
      focusLater(s.errors.name ? 'f-name' : s.errors.qty ? 'f-qty' : 'f-expires');
      return;
    }
    // 이름만 쳐서 넣어도 종류는 이름으로 채워요('더 적기'를 안 열어도).
    if (!s.id && d.category === '기타') {
      var guess = C.itemPreset(d.name, D.PRESETS, d) || C.matchProduct(d.name, D.PRESETS, D.NON_FOOD);
      if (guess) d.category = guess.category;
    }
    if (!d.emoji) {
      var preset = C.itemPreset(d.name, D.PRESETS, d);
      d.emoji = preset && preset.category === d.category ? preset.emoji : '';
    }
    var editing = !!s.id;
    var shoppingId = s.shoppingId;
    var price = Number(d.price);
    var unitPrice = d.unitPrice || null;
    if (!editing || String(d.price || '') !== String(d.pricePrefill || '')) unitPrice = price > 0 ? price / d.qty : null;
    var record = C.normalizeItem(Object.assign({}, d, { id: s.id || C.uid(), addedAt: editing ? d.addedAt : Date.now(), unitPrice: unitPrice }));
    var lowVal = Number(d.lowAt), lowKey = C.canonical(record.name, D.SYNONYMS), lowWas = (state.lowAlerts || {})[lowKey];
    var lowChange = (lowVal > 0 && lowVal < 1000) ? lowVal : null;
    // 이름을 바꾸면 알림도 새 이름으로 옮겨요(옛 이름의 다른 재료가 남아 있으면 그대로 둬요).
    var oldItem = editing ? findItem(s.id) : null;
    if (editing && !oldItem) {
      // 창을 열어 둔 사이 식구가 다 먹었거나 지웠어요. '고쳤어요'라고 하지 않고 물어요.
      closeSheet(true);
      showToast(record.name + C.josa(record.name, '은', '는') + ' 그사이 냉장고에서 빠졌어요.', [{ label: '다시 넣기', run: function () {
        commit(function () { state.items.push(Object.assign({}, record, { id: C.uid(), addedAt: Date.now() })); }, { msg: record.name + C.josa(record.name, '을', '를') + ' 다시 넣었어요.' });
      } }]);
      return;
    }
    if (editing && s.opened) record = C.normalizeItem(C.mergeEdit(record, C.normalizeItem(oldItem), s.opened));
    var oldKey = oldItem ? C.canonical(oldItem.name, D.SYNONYMS) : null;
    var moveOld = oldKey && oldKey !== lowKey && (state.lowAlerts || {})[oldKey] && !state.items.some(function (x) { return x.id !== s.id && C.canonical(x.name, D.SYNONYMS) === oldKey; });
    // 양은 그대로 두고 값만 고쳤을 때만 가계부도 고쳐요
    var rowFix = oldItem && record.unitPrice && Number(oldItem.qty) === Number(record.qty) && String(d.price || '') !== String(d.pricePrefill || '') ? C.repriceRow(state.purchases, oldItem, unitPrice) : null;
    closeSheet(true);
    commit(function () {
      applyRow(rowFix);
      if (editing) state.items = state.items.map(function (x) { return x.id === record.id ? record : x; });
      else state.items.push(record);
      if (!editing && price > 0) state.purchases.push({ id: C.uid(), name: record.name, price: Math.round(price), at: record.boughtAt || today, source: '' });
      if (shoppingId) state.shopping = state.shopping.filter(function (x) { return x.id !== shoppingId; });
      // 재료 고치기에서 정한 '이만큼 남으면 알려 주기'
      if (lowChange) { state.lowAlerts = state.lowAlerts || {}; state.lowAlerts[lowKey] = lowChange; }
      else if (lowWas && String(d.lowAt || '') === '') delete state.lowAlerts[lowKey];
      if (moveOld) delete state.lowAlerts[oldKey];
      if (d.barcode && C.isBarcode(d.barcode)) {
        state.barcodes = state.barcodes || {};
        state.barcodes[d.barcode] = { name: record.name, title: String(d.memo || record.name).slice(0, 80), at: Date.now() };
      }
    }, { msg: editing ? record.name + C.josa(record.name, '을', '를') + ' 고쳤어요.' + (rowFix ? ' 가계부도 ' + won(rowFix.price) + '으로 맞췄어요.' : '') : record.name + C.josa(record.name, '을', '를') + ' ' + D.locationLabel(record.location) + ' 칸에 넣었어요.' });
  }

  /* ---------- 시트: 설정 ---------- */

  function openSettings() {
    loadProviders();
    ui.sheet = { type: 'settings', armed: null, exportText: '', importError: '', returnFocus: document.activeElement };
    renderSheet();
  }

  function renderSettingsSheet() {
    var s = ui.sheet;
    var html = renderAccount();
    html += '<div class="stack profile"><h3>내 별명' + infoTip('비워 두면 자동으로 지어 드려요. 로그인하면 다른 기기에서도 같은 별명이에요.') + '</h3>' +
      '<div class="row"><input class="input" id="my-nickname" maxlength="20" value="' + esc(state.settings.nickname) + '" placeholder="자동으로 지어 드려요" aria-label="내 별명">' +
      '<button class="btn btn-sm" data-action="reroll-nickname" aria-label="별명 새로 짓기">🎲 새로 짓기</button></div></div>';
    html += '<div class="stack fridges"><h3>내 냉장고' + infoTip('김치냉장고, 회사 냉장고처럼 여러 대를 따로 관리할 수 있어요. 별명을 비워 두면 자동으로 붙여요.') + '</h3>' +
      state.fridges.map(function (f) {
        var n = state.items.filter(function (it) { return it.fridgeId === f.id; }).length;
        return '<div class="fridge-row"><span class="fridge-ic" aria-hidden="true">🧊</span>' +
          '<input class="input" data-fridge-name="' + esc(f.id) + '" maxlength="20" value="' + esc(f.name) + '" placeholder="자동으로 지어 드려요" aria-label="냉장고 별명">' +
          '<span class="fridge-n">' + n + '개</span>' +
          '<button class="btn btn-sm" data-action="reroll-fridge-name" data-value="' + esc(f.id) + '" aria-label="냉장고 별명 새로 짓기">🎲</button>' +
          (state.fridges.length > 1 ? '<button class="btn btn-sm" data-action="remove-fridge" data-value="' + esc(f.id) + '" aria-label="' + esc(f.name) + ' 빼기">빼기</button>' : '') +
          '</div>';
      }).join('') +
      (state.fridges.length < 10 ? '<button class="btn btn-sm" data-action="add-fridge">＋ 냉장고 추가</button>' : '') + '</div>';
    html += renderAvoidSetting();
    var nt = state.settings.notify;
    if (nativeApp && plugin('LocalNotifications')) {
      html += '<div class="setting"><div><h3>유통기한 알림' + infoTip('매일 정한 시각에 오늘·내일까지 먹을 재료와 오늘 식단을 알려 줘요.') + '</h3></div>' +
        '<button class="switch" role="switch" aria-checked="' + nt.enabled + '" data-action="notify-toggle" aria-label="유통기한 알림"><span></span></button></div>';
      if (nt.enabled) {
        html += '<div class="setting"><div><h3>알림 시각</h3></div><div class="stepper">' +
          '<button class="step" data-action="notify-hour" data-dir="-1" aria-label="한 시간 앞당기기"' + (nt.hour <= 5 ? ' disabled' : '') + '>−</button>' +
          '<output aria-live="polite">' + pad2(nt.hour) + ':00</output>' +
          '<button class="step" data-action="notify-hour" data-dir="1" aria-label="한 시간 늦추기"' + (nt.hour >= 22 ? ' disabled' : '') + '>+</button></div></div>';
      }
    }
    html += '<div class="setting"><div><h3>화면' + infoTip('자동은 휴대폰의 밝은·어두운 화면 설정을 따라가요. 이 기기에만 적용돼요. 말로 "어둡게 해줘"라고 해도 돼요.') + '</h3></div>' +
      '<div class="chips" role="group" aria-label="화면 테마">' + [['auto', '자동'], ['light', '☀️ 밝게'], ['dark', '🌙 어둡게']].map(function (o) {
        return '<button class="chip chip-sm" data-action="theme-set" data-value="' + o[0] + '" aria-pressed="' + (themeNow() === o[0]) + '">' + o[1] + '</button>';
      }).join('') + '</div></div>';
    html += '<div class="setting"><div><h3>글씨 크게' + infoTip('글씨와 버튼을 조금 크게 보여 줘요. 이 기기에만 적용돼요. 말로 "글씨 크게 해줘"라고 해도 돼요.') + '</h3></div>' +
      '<button class="switch" role="switch" aria-checked="' + bigTextOn() + '" data-action="big-text-toggle" aria-label="글씨 크게"><span></span></button></div>';
    html += '<div class="setting"><div><h3>임박 기준' + infoTip('유통기한이 이 날짜 안으로 남으면 "곧 끝나요"로 표시해요.') + '</h3></div>' +
      '<div class="stepper"><button class="step" data-action="soon-step" data-dir="-1" aria-label="하루 줄이기"' + (soonDays() <= 1 ? ' disabled' : '') + '>−</button>' +
      '<output aria-live="polite">' + soonDays() + '일</output>' +
      '<button class="step" data-action="soon-step" data-dir="1" aria-label="하루 늘리기"' + (soonDays() >= 7 ? ' disabled' : '') + '>+</button></div></div>';

    var lows = Object.keys(state.lowAlerts || {}).sort();
    if (lows.length) {
      html += '<div class="stack"><h3>🔔 개수 알림' + infoTip('정한 개수 이하로 남으면 알려 줘요. 누르면 그 알림을 꺼요. 재료를 눌러 \'더 적기\'에서 바꾸거나 "계란 3개 남으면 알려줘"라고 말해도 돼요.') + '</h3>' +
        '<div class="chips wrap" aria-label="개수 알림">' + lows.map(function (n) {
          var it = itemsByName(n)[0];
          return '<button type="button" class="chip" data-action="low-remove" data-value="' + esc(n) + '" aria-label="' + esc(n) + ' 알림 끄기">' + esc(n) + ' ' + esc(C.formatQty(state.lowAlerts[n], it ? it.unit : '')) + ' 이하 <span aria-hidden="true">✕</span></button>';
        }).join('') + '</div></div>';
    }

    // 자주 안 쓰는 것(책갈피·백업·처음부터)은 '더 보기'에 접어 둬요.
    html += '<details class="more-settings"' + (s && s.moreOpen ? ' open' : '') + '><summary>더 보기 · 음성, 책갈피, 백업, 처음부터</summary>';
    var vd = voiceData();
    var vok = vd.log.filter(function (x) { return x.ok; }).length;
    html += '<section class="setting setting-log"><h3 class="row-tip">🎙️ 말로 하기 기록' + infoTip('알아들은 말과 못 알아들은 말을 이 기기에만 최근 100개까지 남겨요. 복사해서 보내 주면 더 잘 알아듣게 고쳐요.') + '</h3>' +
      '<p class="hint">최근 ' + vd.log.length + '번 중 ' + vok + '번 알아들었어요 · 가르친 말 ' + Object.keys(vd.learned).length + '개</p>' +
      '<div class="row-wrap"><button class="btn btn-sm" data-action="voice-copy-log"' + (vd.log.length ? '' : ' disabled') + '>기록 복사</button>' +
      '<button class="btn btn-sm btn-ghost" data-action="voice-forget"' + (vd.log.length || Object.keys(vd.learned).length ? '' : ' disabled') + '>지우기</button></div></section>';
    html += '<div class="stack"><h3>주문목록에서 바로 열기' + infoTip('쇼핑몰 웹사이트 주문목록에서 이 책갈피를 누르면 화면 글을 가져와 ' +
      (nativeApp ? '이 앱의' : '앱(없으면 웹)의') + ' 구매내역 가져오기를 바로 열어요. 쇼핑 앱에서는 공유 → 냉장고지기를 쓰세요.') + '</h3>' +
      '<div class="row"><button class="btn btn-sm" data-action="copy-bookmarklet">책갈피 주소 복사</button>' +
      '<button class="btn btn-sm" data-action="copy-app-link">바로 열기 링크 복사</button>' +
      (isAndroidWeb() ? '<a class="btn btn-sm" href="' + esc(C.appIntentUrl(APP_PKG, WEB_URL + '#fridge')) + '">휴대폰 앱으로 열기</a>' : '') + '</div>' +
      '<details class="howto"><summary>책갈피 만드는 방법 (크롬)</summary><dl>' +
      '<dt>1. 만들기</dt><dd>크롬에서 아무 페이지나 ☆(북마크)를 누르고 <strong>수정</strong>을 눌러요.</dd>' +
      '<dt>2. 바꾸기</dt><dd>이름은 <strong>냉장고</strong>, 주소(URL)는 복사한 책갈피 주소를 붙여 넣고 저장해요.</dd>' +
      '<dt>3. 쓰기</dt><dd>쿠팡·G마켓 등 웹 주문목록을 연 채로 주소창에 <strong>냉장고</strong>를 입력하고, 아래에 뜨는 책갈피(별 모양)를 눌러요. 글을 길게 눌러 일부만 선택한 뒤 누르면 그 부분만 가져와요.</dd>' +
      '</dl></details></div>';

    html += '<div class="stack"><h3>백업' + infoTip('데이터는 이 기기에만 저장돼요. 다른 기기로 옮기거나 앱·브라우저 데이터를 지우기 전에 백업해 두세요.' + (nativeApp ? ' "파일로 보내기"로 드라이브나 메일, 카톡 나와의 채팅에 보관하면 PC 웹에서도 불러올 수 있어요.' : '') + '') + '</h3>' +
      '<div class="row"><button class="btn btn-sm" data-action="export">백업 내용 만들기</button>' +
      (s.exportText ? '<button class="btn btn-sm" data-action="copy-export">복사</button>' +
        (nativeApp ? '<button class="btn btn-sm" data-action="send-export">파일로 보내기</button>' : (canDownload() ? '<button class="btn btn-sm" data-action="download-export">파일로 저장</button>' : '')) : '') +
      '</div>' +
      (s.exportText ? '<label class="sr-only" for="export-text">백업 내용</label><textarea class="input code" id="export-text" readonly rows="5">' + esc(s.exportText) + '</textarea>' : '') +
      '</div>';

    html += '<div class="stack"><h3>백업 불러오기' + infoTip('지금 데이터가 백업 내용으로 바뀌어요. 바로 뒤에 되돌릴 수 있어요.') + '</h3>' +
      '<label class="sr-only" for="import-text">백업 내용 붙여넣기</label><textarea class="input code" id="import-text" rows="4" placeholder="백업 내용을 붙여 넣으세요"></textarea>' +
      (s.importError ? '<p class="err" role="alert">' + esc(s.importError) + '</p>' : '') +
      '<div class="row"><button class="btn btn-sm" data-action="import-text">붙여 넣은 내용 불러오기</button>' +
      '<label class="btn btn-sm" for="import-file">파일 고르기</label><input class="sr-only" type="file" id="import-file" accept=".json,application/json,text/plain,application/octet-stream"></div>' +
      '</div>';

    html += '<div class="stack"><h3>처음부터</h3><div class="row">' +
      armedBtn('load-sample', '예시 데이터 불러오기', '한 번 더 누르면 지금 데이터가 예시로 바뀌어요') +
      armedBtn('reset-all', '모든 데이터 지우기', cloud.user ? '한 번 더 누르면 다른 기기에서도 지워져요' : '한 번 더 누르면 모두 지워져요') +
      '</div></div>';

    html += '</details>';
    html += '<p class="hint"><button class="link-btn" data-action="news-open">냉장고지기 ' + SHOW_VERSION + '</button> ' + infoTip('보관 기간 추천값은 일반적인 가정 보관 기준의 대략값이에요. 포장지 표시가 우선이에요.', '보관 기간 안내') + ' · <a href="' + WEB_BASE + 'privacy.html" target="_blank" rel="noopener">개인정보처리방침</a> · <a href="' + WEB_BASE + 'terms.html" target="_blank" rel="noopener">이용약관</a></p>';

    return sheetFrame('설정', html, '<span class="spacer"></span><button class="btn btn-primary" data-action="close-sheet">닫기</button>');
  }

  function armedBtn(action, label, armedLabel) {
    var armed = ui.sheet.armed === action;
    return '<button class="btn btn-sm btn-danger' + (armed ? ' is-armed' : '') + '" data-action="' + action + '">' + esc(armed ? armedLabel : label) + '</button>';
  }

  function canDownload() {
    try { return window.self === window.top; } catch (e) { return false; }
  }

  function backupText() {
    return JSON.stringify({
      app: 'fridge-keeper', exportedAt: today, version: 1,
      items: state.items, shopping: state.shopping, history: state.history, purchases: state.purchases,
      cooked: state.cooked, myRecipes: state.myRecipes, imports: state.imports, settings: state.settings, lowAlerts: state.lowAlerts
    }, null, 2);
  }

  function replaceState(next, msg) {
    closeSheet(true);
    commit(function () { state = next; ui.category = 'all'; ui.status = 'all'; ui.query = ''; }, { msg: msg });
  }

  /* ---------- 시트: 쇼핑몰 구매내역 가져오기 ---------- */

  var HOWTO = [
    ['쿠팡', '마이쿠팡 → 주문목록에서 화면을 길게 눌러 전체 선택 → 복사. PC는 Ctrl+A, Ctrl+C.'],
    ['G마켓·옥션', '나의 쇼핑정보 → 주문내역에서 전체 선택 → 복사.'],
    ['11번가', '나의 11번가 → 주문·배송 조회에서 전체 선택 → 복사.'],
    ['토스쇼핑', '토스 앱 → 쇼핑 → 주문내역. 복사가 안 되면 화면을 캡처해 올리세요.'],
    ['그 밖에', '주문 완료 문자나 메일 내용을 붙여 넣어도 돼요.']
  ];

  function openImport() {
    ui.sheet = { type: 'import', step: 'input', source: '', text: '', busy: false, status: '', error: '', result: null, clearSample: state.sample, ctl: null, returnFocus: document.activeElement };
    renderSheet();
    focusLater('import-paste');
  }

  function imageModeText() {
    if (ai.sample && ai.images) return 'Claude가 캡처를 읽어요. 처음 한 번 허용할지 물어봐요.';
    if (nativeOcr()) return '휴대폰 안에서 바로 읽어요. 인터넷이 없어도 되고, 길게 이어 찍은 캡처도 괜찮아요.';
    return '이 기기에서 글자 인식으로 읽어요. 처음엔 인식 데이터를 받느라 조금 걸려요.';
  }

  /** 고른 쇼핑몰의 주문목록을 엽니다. 앱에서는 쇼핑 앱이 있으면 앱으로, 없으면 브라우저로 열립니다. */
  function openShop() {
    var s = ui.sheet;
    if (!s || s.type !== 'import') return;
    var link = D.SHOP_LINKS[s.source];
    if (!link) return;
    s.wentShop = true;
    s.clipBefore = null;
    var Share = plugin('ShareIn');
    if (!nativeApp || !Share || !Share.openUrl) return; // 웹은 링크가 새 탭으로 엽니다.
    var go = function () {
      Share.openUrl({ url: link.url, pkg: link.appOnly ? link.pkg : '' }).catch(function () { showToast('쇼핑몰을 열지 못했어요.'); });
    };
    // 돌아왔을 때 새로 복사한 글인지 알 수 있게 지금 클립보드를 기억해 둡니다.
    if (Share.clipboard) Share.clipboard().then(function (r) { s.clipBefore = (r && r.text) || ''; go(); }, go);
    else go();
  }

  /** 쇼핑몰에 다녀왔을 때: 앱에서는 새로 복사한 주문목록을 바로 읽고, 아니면 다음에 할 일을 알려 줍니다. */
  function backFromShop() {
    var s = ui.sheet;
    if (!s || s.type !== 'import' || !s.wentShop || s.busy || s.step !== 'input') return;
    s.wentShop = false;
    var Share = plugin('ShareIn');
    if (nativeApp && Share && Share.clipboard) {
      Share.clipboard().then(function (r) {
        var t = (r && r.text) || '';
        if (t.trim().length > 20 && t !== s.clipBefore) {
          showToast('복사한 주문목록을 읽을게요.');
          pasteFromClipboard();
        } else {
          s.status = '복사한 글이 없네요. 캡처했다면 "📸 주문 캡처"를 눌러 주세요.';
          renderSheet();
        }
      }, function () { /* 무시 */ });
      return;
    }
    s.status = '복사했다면 "복사한 주문목록 바로 가져오기", 캡처했다면 "📸 주문 캡처"를 눌러 주세요.';
    renderSheet();
  }

  /** 쇼핑몰을 골랐으면 그곳의 복사 방법만, 아니면(또는 적어 둔 게 없으면) 모두 */
  function howtoFor(source) {
    var own = HOWTO.filter(function (h) { return source && h[0].split('·').indexOf(source) >= 0; });
    return own.length ? own : HOWTO;
  }

  function renderImportSheet() {
    var s = ui.sheet;
    if (s.step === 'review') return renderImportReview();
    var html = '<p class="hint row-tip">주문목록·영수증에서 식재료만 골라요' + infoTip('쇼핑몰 주문목록을 복사해 붙여 넣거나, 주문 화면 캡처·마트 영수증 사진을 올리세요. 식재료만 골라 유통기한까지 채워 드리고, 넣기 전에 한 번 확인할 수 있어요.' +
      (nativeApp ? ' 쇼핑 앱 주문내역 글을 복사한 뒤 첫 버튼을 누르거나, 캡처를 갤러리에서 공유 → 냉장고지기로 보내도 바로 읽어요.' : '')) + '</p>';
    html += '<div class="import-main">' +
      '<button class="btn btn-primary paste-btn" data-action="import-clipboard"' + (s.busy ? ' disabled' : '') + '>' + icon('receipt') + '복사한 주문목록 바로 가져오기</button>' +
      '<div class="pair"><label class="btn paste-btn" for="import-images">📸 주문 캡처</label>' +
      '<label class="btn paste-btn" for="import-receipt">🧾 영수증</label>' + infoTip(imageModeText() + ' 영수증은 밝은 곳에서 평평하게 펴고, 상품 줄과 금액이 모두 나오게 찍어 주세요. 길면 나눠 찍어 여러 장 올려도 돼요.', '이미지 읽기 안내') + '</div>' +
      '<input class="sr-only" type="file" id="import-images" accept="image/*" multiple' + (s.busy ? ' disabled' : '') + '>' +
      '<input class="sr-only" type="file" id="import-receipt" accept="image/*" capture="environment"' + (s.busy ? ' disabled' : '') + '>' +
      '<p class="hint" id="import-status" role="status">' + esc(s.status) + '</p></div>';
    html += '<div class="field"><div class="label-row"><label for="import-paste">직접 적거나 붙여넣기</label>' +
      (speechCtor() ? '<button type="button" class="btn btn-sm' + (s.listening ? ' is-listening' : '') + '" data-action="import-voice">' + (s.listening ? '🎙️ 듣는 중… 그만' : '🎤 말로 넣기') + '</button>' +
        infoTip('"대파 두 단, 두부 한 모, 우유" 처럼 말하면 재료별로 나눠 넣어요.', '말로 넣기 안내') : '') + '</div>' +
      '<textarea class="input" id="import-paste" rows="4" data-import-text placeholder="예: 대파 2, 두부, 계란 10구&#10;주문목록을 통째로 붙여 넣어도 돼요">' + esc(s.text) + '</textarea></div>';
    // 거의 안 바꾸는 쇼핑몰 고르기와 복사 방법은 접어 둬요. 고른 쇼핑몰이 있으면 펼쳐요.
    html += '<details class="howto"' + (s.source ? ' open' : '') + '><summary>🛍️ 쇼핑몰 주문목록 열기·복사 방법</summary><div class="src-row"><label for="import-src">쇼핑몰</label><select class="input select" id="import-src">' +
      opt('', '자동으로 알아보기', s.source) + D.SOURCES.map(function (src) { return opt(src, src, s.source); }).join('') + '</select></div>';
    var link = D.SHOP_LINKS[s.source];
    if (link) {
      html += '<div class="shop-go">' +
        (nativeApp
          ? '<button class="btn btn-primary" data-action="open-shop">' + esc(s.source) + ' 주문목록 열기 ↗</button>'
          : '<a class="btn btn-primary" data-action="open-shop" target="_blank" rel="noopener" href="' + esc(C.shopOpenUrl(link, isAndroidWeb())) + '">' + esc(s.source) + ' 주문목록 열기 ↗</a>') +
        infoTip(s.source + ' ' + link.tip + ' 돌아와서 첫 버튼을 누르면 바로 읽어요.', s.source + ' 안내') + '</div>';
    }
    html += '<dl>' +
      howtoFor(s.source).map(function (h) { return '<dt>' + esc(h[0]) + '</dt><dd>' + esc(h[1]) + '</dd>'; }).join('') + '</dl></details>';
    if (s.error) html += '<p class="err" role="alert">' + esc(s.error) + '</p>';
    var foot = '<span class="spacer"></span>' +
      (s.busy ? '<button class="btn" data-action="import-stop">그만</button>' : '<button class="btn" data-action="close-sheet">취소</button>') +
      '<button class="btn btn-primary" data-action="import-read"' + (s.busy ? ' disabled' : '') + '>적은 글 읽기</button>';
    return sheetFrame('구매내역·영수증 가져오기', html, foot);
  }

  function candBrief(c) { return C.formatQty(c.qty, c.unit) + ' ' + D.locationLabel(c.location) + (c.price ? ' · ' + won(c.price) : ''); }

  function renderImportReview() {
    var s = ui.sheet;
    var r = s.result;
    var chosen = r.items.filter(function (c) { return c.selected; }).length;
    var dup = r.items.filter(function (c) { return c.duplicate; }).length;
    var stale = r.items.filter(function (c) { return c.stale && !c.duplicate; }).length;
    var src = s.source || r.source;
    var html = '<p class="import-summary"><strong>식재료 ' + r.items.length + '개</strong>를 찾았어요' + (src ? ' · ' + esc(src) : '') +
      '.' + infoTip('넣지 않을 것은 체크를 끄세요. 이름·수량·기한이 틀리면 그 줄을 눌러 고칠 수 있어요.') + '</p>';
    var offNotes = [];
    if (dup) offNotes.push('이미 가져온 주문 ' + dup + '개는 선택을 꺼 뒀어요.');
    if (stale) offNotes.push('주문한 지 오래돼 기한이 지났을 것 같은 ' + stale + '개도 꺼 뒀어요.');
    if (offNotes.length) html += '<p class="hint row-tip">' + (dup + stale) + '개는 꺼 뒀어요' + infoTip(offNotes.join(' ')) + '</p>';
    if (r.items.length) {
      html += '<ul class="cands">' + r.items.map(function (c, i) {
        var left = C.isISODate(c.expiresAt) ? C.daysBetween(today, c.expiresAt) : null;
        var st = C.freshness(left, soonDays());
        var meta = [c.memo];
        if (c.price) meta.push(won(c.price));
        if (c.boughtAt) meta.push(C.formatShortDate(c.boughtAt) + ' 구매');
        // 평소에는 한 줄만, 누르면 고치는 칸을 펼쳐요. 넣을 수 없는 값(이름·수량 없음)은 처음부터 펼쳐 둬요.
        var open = s.candOpen === i || (c.selected && (!String(c.name || '').trim() || !(Number(c.qty) > 0)));
        var brief = candBrief(c);
        var tags = [c.duplicate ? '<strong>이미 가져옴</strong>' : '', c.pending ? '<span class="cand-pending" title="아직 배송 중이라 오늘 산 것으로 넣어요">🚚 배송 중</span>' : ''].filter(Boolean).join(' · ');
        return '<li class="cand st-' + st + (c.selected ? '' : ' is-off') + (open ? ' is-open' : '') + '">' +
          '<button class="check" role="checkbox" aria-checked="' + c.selected + '" data-action="cand-toggle" data-index="' + i + '" aria-label="' + esc(c.name) + ' 넣기">' + (c.selected ? icon('check') : '') + '</button>' +
          '<div class="cand-body">' +
          '<button class="cand-fold" id="cand-fold-' + i + '" data-action="cand-open" data-index="' + i + '" aria-expanded="' + open + '" aria-label="' + esc(c.name + ' ' + brief + ', ' + C.dday(left)) + ' 고치기">' +
          '<span class="cand-emoji" aria-hidden="true">' + foodPic(c.name, c.emoji || D.categoryEmoji(c.category), c) + '</span>' +
          '<span class="cand-text"><strong>' + esc(c.name || '이름 없음') + '</strong><span class="cand-brief">' + esc(brief) + '</span></span>' +
          '<span class="tape">' + esc(C.dday(left)) + '</span></button>' + (open ? '' : tags ? '<p class="cand-src">' + tags + '</p>' : '') + '</div>' +
          (!open ? '' : '<div class="cand-edit">' +
          '<div class="cand-top">' +
          '<label class="sr-only" for="cand-name-' + i + '">이름</label><input class="input input-sm" id="cand-name-' + i + '" data-cand="name" data-index="' + i + '" maxlength="40" value="' + esc(c.name) + '">' +
          '</div><div class="cand-fields">' +
          '<label class="sr-only" for="cand-qty-' + i + '">수량</label><input class="input input-sm qty-in" type="number" inputmode="decimal" min="0" step="any" id="cand-qty-' + i + '" data-cand="qty" data-index="' + i + '" value="' + esc(c.qty) + '">' +
          '<label class="sr-only" for="cand-unit-' + i + '">단위</label><select class="input input-sm" id="cand-unit-' + i + '" data-cand="unit" data-index="' + i + '">' + unitOptions(c.unit) + '</select>' +
          '<label class="sr-only" for="cand-loc-' + i + '">보관 위치</label><select class="input input-sm" id="cand-loc-' + i + '" data-cand="location" data-index="' + i + '">' +
          D.LOCATIONS.map(function (l) { return opt(l.key, l.label, c.location); }).join('') + '</select>' +
          '<label class="sr-only" for="cand-exp-' + i + '">유통기한</label><input class="input input-sm" type="date" id="cand-exp-' + i + '" data-cand="expiresAt" data-index="' + i + '" value="' + esc(c.expiresAt) + '">' +
          '</div>' +
          '<p class="cand-src">' + esc(meta.join(' · ')) + (tags ? ' · ' + tags : '') + '</p>' +
          '</div>') + '</li>';
      }).join('') + '</ul>';
    } else {
      html += '<div class="empty"><strong>식재료를 찾지 못했어요</strong><p>아래 목록에서 직접 넣거나, 주문목록을 다시 복사해 보세요.</p></div>';
    }
    if (r.unmatched.length) {
      html += '<details class="howto"' + (r.items.length ? '' : ' open') + '><summary>식재료로 못 알아본 상품 ' + r.unmatched.length + '개</summary><ul class="unmatched">' +
        r.unmatched.map(function (t, i) {
          return '<li><span>' + esc(t) + '</span><button class="btn btn-sm" data-action="cand-add" data-index="' + i + '">넣기</button></li>';
        }).join('') + '</ul></details>';
    }
    if (r.skipped) html += '<p class="hint row-tip">' + r.skipped + '개는 뺐어요' + infoTip('생활용품처럼 식재료가 아닌 것과, 취소하거나 반품한 상품은 넣지 않아요.') + '</p>';
    if (state.sample) {
      html += '<label class="inline-check"><input type="checkbox" id="import-clear-sample"' + (s.clearSample ? ' checked' : '') + '> 예시 재료는 비우고 넣기</label>';
    }
    var foot = '<button class="btn btn-ghost" data-action="import-back">다시 읽기</button><span class="spacer"></span>' +
      '<button class="btn btn-primary" data-action="import-commit"' + (chosen ? '' : ' disabled') + '>' + chosen + '개 넣기</button>';
    return sheetFrame('가져올 식재료 확인', html, foot);
  }

  function importSeen() {
    var seen = {};
    state.imports.forEach(function (k) { seen[k] = true; });
    return seen;
  }

  function showImportResult(rows, detectedSource) {
    var s = ui.sheet;
    if (!s || s.type !== 'import') return;
    var source = s.source || detectedSource || '';
    var res = C.buildImportCandidates(rows, { presets: D.PRESETS, nonFood: D.NON_FOOD, today: today, source: source, seen: importSeen(), fuzzy: !!s.fromOcr });
    res.source = source;
    if (!res.items.length && !res.unmatched.length) {
      s.step = 'input';
      s.error = res.skipped ? '냉장고에 넣을 상품이 없었어요. 식재료가 아니거나 취소한 상품뿐이에요.' : (s.fromReceipt ? '영수증에서 상품을 찾지 못했어요. 밝은 곳에서 영수증을 평평하게 펴고, 상품 줄이 잘 보이게 다시 찍어 주세요.' : '상품을 찾지 못했어요. 주문목록 화면 전체를 복사했는지 확인해 주세요.');
      renderSheet();
      return;
    }
    s.result = res;
    s.step = 'review';
    s.candOpen = null;
    s.error = '';
    renderSheet();
    var body = $('sheet-body');
    if (body) body.scrollTop = 0;
  }

  /* ---------- 음성 명령: 마이크 하나로 모든 기능 ---------- */

  var VOICE_EXAMPLES = ['오늘 뭐 먹지', '곧 떨어지는 거 뭐 있어', '우유랑 두부 샀어', '배달 18000원 썼어'];
  var VOICE_HELP = D.VOICE_HELP;
  // 물어보는 예시는 바로 하고, 냉장고·장보기·가계부를 바꾸는 예시(✏️)는 입력 칸에 채워 이름을 바꿔 보낼 수 있게 해요.
  function voiceExample(x, ctx) {
    var safe = (C.splitVoice(x, ctx) || [x]).every(function (p) { return D.VOICE_SAFE.indexOf(C.parseVoiceCommand(p, ctx).intent) >= 0; });
    return '<button class="chip" data-action="' + (safe ? 'voice-try' : 'voice-fill') + '" data-value="' + esc(x) + '"' + (safe ? '' : ' aria-label="' + esc(x) + ' 입력 칸에 채우기"') + '>' + (safe ? '' : '<span class="chip-pen" aria-hidden="true">✏️</span>') + esc(x) + '</button>';
  }
  var VOICE_TEACH = [
    ['add', '📥 재료 넣기'], ['eat', '😋 다 먹음'], ['waste', '🗑️ 버림'], ['freeze', '🧊 얼리기'], ['move', '📦 자리 옮기기'], ['expiry', '📅 기한 바꾸기'],
    ['shop-add', '🛒 장보기 담기'], ['search', '🔎 재료 찾기'], ['spend', '💸 지출 적기'], ['spend-ask', '🐷 쓴 돈 묻기'], ['summary', '📊 요약 듣기'], ['today', '☀️ 오늘 브리핑'], ['list-ask', '📋 목록 듣기'], ['recommend', '🍳 요리 추천'],
    ['plan-make', '📅 식단 짜기'], ['plan-what', '🍽️ 식단 묻기'], ['plan-set', '📌 메뉴 정하기'], ['alerts', '🔔 기한 알림'], ['nav:shopping', '장보기 화면'], ['nav:stats', '가계부 화면']
  ];

  var SPEAK_KEY = 'fridge-keeper/voice-speak';
  /** 읽어 주는 빠르기(말로 '천천히 말해줘'로 바꿔요). 0.8~1.25 */
  function speakRate() {
    var v = 1;
    try { v = Number(localStorage.getItem('fridge-keeper/rate')) || 1; } catch (e) {}
    return Math.min(1.25, Math.max(0.8, v));
  }
  function speakOn() { try { return localStorage.getItem(SPEAK_KEY) !== 'off'; } catch (e) { return true; } }
  /** 마이크로 말했을 때만 대답을 소리로 읽어 줘요(손이 바쁠 때). */
  function speakOut(text) {
    var tts = plugin('TextToSpeech');
    if (!ui.voiceSpeak || !speakOn() || (!tts && (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined'))) return;
    var t = String(text || '').replace(/<[^>]+>/g, ' ').replace(/🎙️|[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, '').replace(/\s+/g, ' ').trim();
    if (!t) return;
    // 안드로이드 앱은 휴대폰 읽어 주기(플러그인)를 써요.
    if (tts) {
      try { Promise.resolve(tts.stop()).catch(function () {}).then(function () { return tts.speak({ text: t.slice(0, 200), lang: 'ko-KR', rate: speakRate() }); }).catch(function () { /* 무시 */ }); } catch (e) { /* 무시 */ }
      return;
    }
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(t.slice(0, 200));
      u.lang = 'ko-KR'; u.rate = 1.05 * speakRate();
      window.speechSynthesis.speak(u);
    } catch (e) { /* 무시 */ }
  }

  // ⏰ 요리 타이머: "타이머 10분", "3분 뒤에 알려줘". 화면 아래에 남은 시간이 떠요.
  var TIMER_NOTE_ID = 7777;
  var TIMER_MAX = 5; // 밥·국·계란처럼 여러 개를 함께 재요
  var cookTimers = [], timerTick = null;
  var TIMER_KEY = 'fridge-keeper/timer';
  function timerSave() {
    try {
      if (cookTimers.length) localStorage.setItem(TIMER_KEY, JSON.stringify(cookTimers.map(function (t) { return { slot: t.slot, end: t.end, total: t.total, label: t.label }; })));
      else localStorage.removeItem(TIMER_KEY);
    } catch (e) { /* 무시 */ }
  }
  /** 만드는 법을 큰 글씨로 한 단계씩 따라 하기(말로 하기 창을 빌려 써요). */
  // 따라 하는 동안 화면이 꺼지지 않게 해요(되는 브라우저·앱에서만).
  var wakeLock = null, wakeWant = false, wakePending = false;
  function stepWake(on) {
    wakeWant = !!on;
    if (!on) {
      if (wakeLock) { try { wakeLock.release(); } catch (e) { /* 무시 */ } }
      wakeLock = null;
      return;
    }
    if (wakeLock || wakePending || !navigator.wakeLock || !navigator.wakeLock.request) return;
    wakePending = true;
    navigator.wakeLock.request('screen').then(function (l) {
      wakePending = false;
      if (!wakeWant) { try { l.release(); } catch (e) { /* 무시 */ } return; }
      wakeLock = l;
      l.addEventListener('release', function () { if (wakeLock === l) wakeLock = null; });
    }).catch(function () { wakePending = false; /* 배터리 절약 모드 등에서는 안 될 수 있어요 */ });
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && ui.cookStep && ui.sheet && ui.sheet.type === 'voice') stepWake(true);
  });
  function hideBtn(r) {
    var h = isHidden(r.name);
    return '<div class="hide-row"><button type="button" class="btn btn-sm btn-ghost" data-action="recipe-hide" data-key="' + esc(r.name) + '">' + (h ? '😋 다시 추천해 줘' : '🙈 추천에서 빼기') + '</button>' +
      infoTip(h ? '다시 추천과 식단에 나와요.' : '추천과 식단에 나오지 않아요. 검색하면 볼 수 있고, 위쪽 ‘🙈 뺀 요리’에서 되돌려요. "김치찌개 추천하지 마"처럼 말해도 돼요.', '추천에서 빼기 안내') + '</div>';
  }
  function stepStartBtn(r) {
    return r.steps.length > 1 ? '<button type="button" class="btn btn-sm step-start" data-action="step-start" data-key="' + esc(r.id) + '">👩‍🍳 한 단계씩 따라 하기</button>' : '';
  }
  /** 만드는 법 글 속 '5분', '30초'를 누르면 바로 타이머가 맞춰지는 버튼으로 바꿔요. */
  function stepWithTimers(text, label) {
    return esc(text).replace(/(\d+)(?:\s*[~-]\s*(\d+))?\s*(분|초)/g, function (all, a, b, unit) {
      var n = Number(b || a);
      var sec = unit === '분' ? n * 60 : n;
      if (!sec || sec > 4 * 3600) return all;
      return '<button type="button" class="step-timer" data-action="timer-step" data-value="' + sec + '" data-label="' + esc(label || '') + '" aria-label="' + all + ' 타이머 맞추기">⏰ ' + all + '</button>';
    });
  }
  function timerText(sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + pad2(m) : m) + ':' + pad2(s);
  }
  function timerWords(sec) {
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
    return [h ? h + '시간' : '', m ? m + '분' : '', s ? s + '초' : ''].filter(Boolean).join(' ') || '0초';
  }
  function timerLeft(t) { return Math.max(0, (t.end - Date.now()) / 1000); }
  function timerName(t) { return (t.label ? t.label + ' ' : '') + timerWords(t.total); }
  function timerPill() {
    var el = document.getElementById('timer-pill');
    if (!cookTimers.length) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'timer-pill';
      el.className = 'timer-stack';
      el.setAttribute('role', 'group');
      el.setAttribute('aria-label', '켜진 타이머');
      document.body.appendChild(el);
    }
    // 버튼을 누르는 중에 갈아 끼우지 않게, 타이머가 늘거나 줄 때만 다시 그리고 평소엔 시간만 바꿔요.
    var key = cookTimers.map(function (t) { return t.slot + ':' + t.end; }).join();
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      el.innerHTML = cookTimers.map(function (t) {
        return '<div class="timer-pill" role="timer"><span aria-hidden="true">⏰</span><b>' + (t.label ? '<span class="timer-label">' + esc(t.label) + '</span> ' : '') + '<span data-slot="' + t.slot + '"></span></b>' +
          '<button type="button" data-action="timer-cancel" data-value="' + t.slot + '" aria-label="' + esc(timerName(t)) + ' 타이머 끄기">✕</button></div>';
      }).join('');
    }
    cookTimers.forEach(function (t) {
      var b = el.querySelector('[data-slot="' + t.slot + '"]'), x = timerText(timerLeft(t));
      if (b && b.textContent !== x) b.textContent = x;
    });
  }
  function timerBeep() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      var ac = new AC();
      [0, 0.35, 0.7].forEach(function (at) {
        var o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(ac.destination);
        g.gain.setValueAtTime(0.0001, ac.currentTime + at);
        g.gain.exponentialRampToValueAtTime(0.3, ac.currentTime + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + at + 0.25);
        o.start(ac.currentTime + at); o.stop(ac.currentTime + at + 0.3);
      });
      setTimeout(function () { try { ac.close(); } catch (e) { /* 무시 */ } }, 1500);
    } catch (e) { /* 소리를 못 내도 괜찮아요 */ }
  }
  /** 켜진 타이머를 목록에서 빼고, 하나도 안 남으면 시계도 멈춰요. */
  function timerDrop(t) {
    cookTimers = cookTimers.filter(function (x) { return x !== t; });
    if (!cookTimers.length) { clearInterval(timerTick); timerTick = null; }
    timerSave();
    timerPill();
  }
  function timerStop(t, silent) {
    if (!t) return;
    var LN = plugin('LocalNotifications');
    if (LN) { try { LN.cancel({ notifications: [{ id: TIMER_NOTE_ID + t.slot }] }).catch(function () {}); } catch (e) { /* 무시 */ } }
    timerDrop(t);
    if (!silent) showToast((t.label ? t.label + ' ' : '') + '타이머를 껐어요.');
  }
  function timerDone(t) {
    timerDrop(t);
    var msg = '⏰ ' + timerName(t) + ' 타이머가 끝났어요!';
    timerBeep();
    try { if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]); } catch (e) { /* 무시 */ }
    showToast(msg);
    if (t.spoken) { var was = ui.voiceSpeak; ui.voiceSpeak = true; speakOut(msg); ui.voiceSpeak = was; }
  }
  /** 말 속에서 가리키는 타이머들: '밥 타이머', '5분 타이머'. 가리키는 게 없으면 빈 목록 */
  function timersNamed(text) {
    var t = String(text || '').replace(/\s+/g, '');
    var by = cookTimers.filter(function (x) { return x.label && t.indexOf(x.label.replace(/\s+/g, '')) >= 0; });
    return by.length ? by : cookTimers.filter(function (x) { return new RegExp('(^|[^0-9])' + timerWords(x.total).replace(/\s+/g, '')).test(t); });
  }
  /** 따라 하기 화면이 떠 있을 때 하는 짧은 말('했어', '3단계', '재료 뭐야'). 알아들었으면 true */
  function stepHear(text) {
    var s = ui.sheet, r = ui.cookStep && s && s.type === 'voice' && s.step && (!s.result || s.result.step) ? findRecipe(ui.cookStep.id) : null;
    var c = r && typeof text === 'string' ? C.stepSay(text, { i: ui.cookStep.i, n: r.steps.length }) : null;
    if (!c) return false;
    s.heard = text; s.shown = ''; s.interim = '';
    ui.voiceIntent = 'step';
    logVoice(text, 'step', true);
    if (c.op === 'finish') { ACTIONS['voice-cook']({ dataset: { value: r.id } }); return true; }
    if (c.op === 'next' || c.op === 'prev' || c.op === 'first' || c.op === 'repeat') { doVoice({ intent: 'step', op: c.op, text: '' }); return true; }
    var n = r.steps.length, i = ui.cookStep.i, t = '', more = {};
    if (c.op === 'goto') {
      if (c.to >= 0 && c.to < n) { ui.cookStep.i = c.to; voiceStep(); return true; }
      t = '이 요리는 ' + n + '단계까지 있어요.';
    } else if (c.op === 'where') t = n + '단계 중 ' + (i + 1) + '단계예요. ' + (i < n - 1 ? (n - 1 - i) + '단계 남았어요.' : '마지막이에요.');
    else if (c.op === 'servings') t = '지금 ' + servings() + '인분으로 보고 있어요.';
    else if (c.op === 'doing') t = '좋아요! 이 단계를 다 했으면 "다음"이라고 해 주세요.';
    else if (c.op === 'ings') { t = stepIngs(r); more.open = true; }
    else {
      var sec = stepSeconds(C.scaleStepText(r.steps[i], servings() / 2));
      if (!sec) t = '이 단계에는 정해진 시간이 없어요. "타이머 5분"처럼 말해 주세요.';
      else t = timerStart(sec, r.name, true) ? timerWords(sec) + ' 타이머를 맞췄어요.' : '타이머는 ' + TIMER_MAX + '개까지 켤 수 있어요.';
    }
    stepNote(t, more);
    return true;
  }
  /** 보던 단계는 그대로 두고 짧은 대답만 위에 보여 줘요. */
  function stepNote(t, more) {
    speakOut(t);
    ui.sheet.result = { kind: 'answer', step: Object.assign({}, ui.sheet.step, { note: more && more.open ? '' : '💬 ' + t, shop: false, open: false }, more || {}) };
    renderSheet();
  }
  function stepSeconds(step) {
    var m = String(step).match(/(\d+)(?:\s*[~-]\s*(\d+))?\s*(분|초)/), sec = m ? Number(m[2] || m[1]) * (m[3] === '분' ? 60 : 1) : 0;
    return sec <= 4 * 3600 ? sec : 0;
  }
  function stepIngs(r) {
    var f = servings() / 2;
    return r.ingredients.map(function (i) { var a = C.dishAmount(r, i, f, D); return i + (a ? ' 약 ' + C.amountText(a) : ''); }).join(', ') + (r.seasonings.length ? '. 양념은 ' + r.seasonings.join(', ') : '') + '.';
  }

  /** 👩‍🍳 말로 요리하기: 만드는 법을 한 단계씩 읽어 줘요. "다음", "이전", "다시". */
  function voiceStep() {
    var r = findRecipe(ui.cookStep.id);
    if (!r || !r.steps.length) { voiceSay('answer', '이 요리는 만드는 법이 없어요.'); ui.cookStep = null; return; }
    var i = ui.cookStep.i, n = r.steps.length;
    stepWake(true);
    var step = C.scaleStepText(r.steps[i], servings() / 2);
    var last = i === n - 1;
    var buttons = [];
    var tm = step.match(/(\d+)(?:\s*[~-]\s*(\d+))?\s*(분|초)/);
    if (tm) {
      var sec = Number(tm[2] || tm[1]) * (tm[3] === '분' ? 60 : 1);
      if (sec > 0 && sec <= 4 * 3600) buttons.push(['voice-step-timer', '⏰ ' + tm[0], sec + '|' + r.name]);
    }
    if (!last) buttons.push(['voice-step', '다음 단계', 'next']);
    else buttons.push(['voice-cook', '🍽️ 요리했어요', r.id]);
    // 처음 단계에서 없는 재료를 먼저 알려 줘요.
    var missNote = '';
    if (i === 0) {
      var mc0 = C.matchRecipes([r], state.items, today, soonDays(), D.SYNONYMS)[0];
      var miss0 = mc0 ? mc0.missing : [];
      if (miss0.length) {
        missNote = C.missingSay(miss0, staleItem);
        var alts0 = miss0.map(function (x) { var al = recipeAlt(r, x); return al ? x + ' 대신 ' + al : ''; }).filter(Boolean);
        if (alts0.length) missNote += ' ' + alts0.join(', ') + C.josa(alts0[alts0.length - 1].split(' ').pop(), '을', '를') + ' 써도 돼요.';
        if (miss0.some(function (x) { return !inShoppingList(x); })) buttons.unshift(['voice-recipe-shop', '🛒 없는 재료 담기', r.id]);
      }
    }
    var head = (i === 0 ? r.name + ', 시작할게요. ' + (missNote ? missNote + ' ' : '') : '') + (i + 1) + '단계. ';
    var tail = last ? ' 마지막 단계예요. 맛있게 드세요!' : '';
    var dots = '<span class="step-dots" aria-hidden="true">' + r.steps.map(function (_, k) { return '<i class="' + (k < i ? 'done' : k === i ? 'now' : '') + '"></i>'; }).join('') + '</span>';
    voiceSay('answer', C.dishEmoji(r.name) + ' <b>' + esc(r.name) + ' ' + (i + 1) + '/' + n + '</b>' + dots + (missNote ? '<p class="hint">🛒 ' + esc(missNote) + '</p>' : '') + '<span class="step-big">' + esc(step) + '</span>' + (last ? '<br>🎉 마지막 단계예요. 맛있게 드세요!' : ''),
      { step: { id: r.id, i: i, text: step, note: missNote ? '🛒 ' + missNote : '', shop: buttons.some(function (b) { return b[0] === 'voice-recipe-shop'; }) }, buttons: buttons, say: head + step + tail, next: last ? ['다 했어', '처음으로'] : i ? ['이전 단계', '단계 다시'] : ['단계 다시'] });
  }
  function timerStart(sec, label, spoken, endAt, slot) {
    // 같은 이름, 같은 시간을 또 누르면 처음부터 다시 재요. 다른 타이머는 그대로 둬요.
    cookTimers.filter(function (x) { return !endAt && x.total === sec && x.label === (label || null); }).forEach(function (x) { timerStop(x, true); });
    var used = cookTimers.map(function (x) { return x.slot; });
    if (slot === undefined || used.indexOf(slot) >= 0) for (slot = 0; used.indexOf(slot) >= 0;) slot++;
    if (slot >= TIMER_MAX) { showToast('타이머는 ' + TIMER_MAX + '개까지 켤 수 있어요. 하나를 끄고 다시 맞춰 주세요.'); return false; }
    var t = { slot: slot, end: endAt || Date.now() + sec * 1000, total: sec, label: label || null, spoken: !!spoken };
    cookTimers = cookTimers.concat([t]).sort(function (a, b) { return a.end - b.end; });
    if (!timerTick) timerTick = setInterval(function () { cookTimers.slice().forEach(function (x) { if (timerLeft(x) <= 0) timerDone(x); }); timerPill(); }, 500);
    timerSave();
    timerPill();
    if (endAt) return true; // 새로고침 뒤 이어 가기: 앱 알림은 이미 예약돼 있어요.
    // 안드로이드 앱: 화면을 꺼도 알림이 오게 예약해 둬요.
    var LN = plugin('LocalNotifications');
    if (LN) {
      try {
        LN.schedule({ notifications: [{ id: TIMER_NOTE_ID + slot, title: '⏰ 타이머 끝', body: (label ? label + ' ' : '') + timerWords(sec) + '이 지났어요.', schedule: { at: new Date(t.end), allowWhileIdle: true }, smallIcon: 'ic_stat_fridge' }] }).catch(function () {});
      } catch (e) { /* 무시 */ }
    }
    return true;
  }

  function voiceData() {
    if (!state.voice) state.voice = { learned: {}, log: [] };
    return state.voice;
  }

  /** 자리 이름표: { fridge: '냉장실', … } */
  function locLabels() {
    return D.LOCATIONS.reduce(function (o, l) { o[l.key] = { '냉장': '냉장실', '냉동': '냉동실' }[l.label] || l.label; return o; }, {});
  }

  /** 장보기 화면에 보이는 순서(코너별로 묶었으면 그 순서)의 이름들 */
  function shownShopNames() {
    var todo = state.shopping.filter(function (s) { return !s.done; });
    if (todo.length >= 3 && shopGrouped()) todo = C.groupShopping(todo, D.PRESETS).reduce(function (a, g) { return a.concat(g.items); }, []);
    return todo.map(function (s) { return s.name; });
  }

  function voiceCtx() {
    return {
      presets: D.PRESETS, nonFood: D.NON_FOOD, more: D.MORE_FOODS, view: ui.view,
      items: state.items.map(function (x) { return { id: x.id, name: x.name, qty: x.qty, unit: x.unit, location: x.location, boughtAt: x.boughtAt }; }),
      recipes: eatRecipes().map(function (r) { return { id: r.id, name: r.name }; }),
      dish: ui.dishTalk && Date.now() - ui.dishTalk.at < 120000 ? ui.dishTalk.id : null, // 방금 이야기한 요리
      allRecipes: allRecipes().map(function (r) { return { id: r.id, name: r.name }; }), // 못 먹는 재료가 든 요리도: '넣지 마세요'라고 답할 때
      hides: state.settings.hides,
      shopping: state.shopping.filter(function (s) { return !s.done; }).map(function (s) { return s.name; }),
      shopOrder: shownShopNames(),
      dishes: D.DISH_PARTS,
      same: D.SAME_NAMES,
      learned: voiceData().learned,
      avoid: state.settings.avoid,
      today: today,
      // 2분 안에 이어 말하면 앞에서 말한 재료로 알아들어요('그거 다 먹었어').
      fridges: state.fridges.map(function (f) { return f.name; }),
      // 방금 '얼마나 남았는지' 물었으면 그 재료 이름(짧게 답해도 알아듣게).
      spent: !!(ui.lastSpend && Date.now() - ui.lastSpend.at < 120000 && state.purchases.some(function (p) { return p.id === ui.lastSpend.id; })),
      askLeft: ui.askLeft && Date.now() - ui.askLeft.at < 120000 ? ui.askLeft.name : '',
      lastNames: ui.voiceLast && Date.now() - ui.voiceLast.at < 120000 ? ui.voiceLast.names : []
    };
  }

  function logVoice(text, intent, ok) {
    var v = voiceData();
    v.log.push({ text: String(text).slice(0, 120), intent: intent, ok: !!ok, ts: Date.now() });
    if (v.log.length > 100) v.log = v.log.slice(-100);
    persist();
  }

  function openVoice() {
    ui.sheet = { type: 'voice', heard: '', interim: '', result: null, listening: false, returnFocus: document.activeElement };
    renderSheet();
    if (speechCtor()) startVoiceListen();
    else focusLater('voice-text');
  }

  function startVoiceListen() {
    var s = ui.sheet;
    if (!s || s.type !== 'voice') return;
    if (s.rec) { try { s.rec.stop(); } catch (e) { /* 무시 */ } return; }
    var Ctor = speechCtor();
    if (!Ctor) { focusLater('voice-text'); return; }
    var rec = new Ctor();
    rec.lang = 'ko-KR';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;
    var finalText = '';
    var alts = [];
    rec.onresult = function (ev) {
      var interim = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var r = ev.results[i];
        if (r.isFinal) {
          finalText += r[0].transcript;
          for (var j = 1; j < r.length; j++) alts.push(r[j].transcript);
        } else interim += r[0].transcript;
      }
      if (ui.sheet !== s) return;
      s.interim = finalText + interim;
      var live = $('voice-live');
      if (live) live.textContent = s.interim;
    };
    rec.onerror = function (ev) {
      if (ui.sheet !== s) return;
      if (ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed')) s.result = { kind: 'error', text: '마이크를 쓸 수 있게 허용해 주세요. 아래 칸에 적어도 돼요.' };
      else if (ev && ev.error === 'no-speech') s.result = { kind: 'error', text: '잘 들리지 않았어요. 🎙️을 눌러 다시 말해 주세요.' };
    };
    rec.onend = function () {
      if (ui.sheet !== s) return;
      s.rec = null; s.listening = false;
      var text = finalText.trim();
      if (text) { ui.voiceSpeak = true; try { runVoice(text, alts); } finally { ui.voiceSpeak = false; } return; }
      renderSheet();
    };
    s.rec = rec; s.listening = true; s.interim = ''; s.result = null;
    renderSheet();
    try { rec.start(); } catch (e) { s.rec = null; s.listening = false; renderSheet(); }
  }

  /** 말한 날(오늘+day)과 끼니의 식단 칸 번호. 끼니를 안 말하면 아직 안 먹은 첫 칸. */
  function voicePlanIndex(day, meal) {
    var plan = day < 0 ? state.plan : activePlan(); // 어제 끝난 식단도 어제 것은 볼 수 있어요
    if (!plan) return -1;
    var date = C.addDays(today, day || 0);
    var idx = -1;
    plan.days.forEach(function (d, i) {
      if (idx >= 0 || d.date !== date || (!d.recipeId && !d.label)) return;
      if (meal && (d.meal || 'dinner') !== meal) return;
      if (!meal && d.done && !(day < 0)) return;
      idx = i;
    });
    return idx;
  }
  /** 이름별로 몇 번인지 세서 많은 순으로. */
  function countNames(list) {
    var n = {}, out = [];
    list.forEach(function (x) { if (!n[x.name]) { n[x.name] = 0; out.push(x.name); } n[x.name] += 1; });
    return out.map(function (k) { return { name: k, n: n[k] }; }).sort(function (a, b) { return b.n - a.n; });
  }
  function nameList(counts, max) {
    return counts.slice(0, max).map(function (c) { return c.name + (c.n > 1 ? ' ' + c.n + '번' : ''); }).join(', ') + (counts.length > max ? ' 외 ' + (counts.length - max) + '개' : '');
  }
  function dayWord(day) {
    var dw = '일월화수목금토'.charAt(new Date(C.addDays(today, day) + 'T00:00:00').getDay()) + '요일';
    if (day >= 14 || day < -6) return formatDate(C.addDays(today, day)); // 먼 날은 날짜로
    if (day >= 7) return '다음 주 ' + dw;
    if (day === -1) return '어제';
    if (day === -2) return '그저께';
    if (day < 0) return '이번 주 ' + dw;
    if (day > 2) return '이번 ' + dw;
    return day === 2 ? '모레' : day === 1 ? '내일' : '오늘';
  }

  /** 이름으로 재료 찾기(같은 이름이 여럿이면 기한이 급한 것 먼저) */
  // 없는 재료 대신 쓸 것 중 냉장고에 있는 첫 번째. 요리 이름에 든 주재료('두부조림'의 두부, '닭볶음탕'의 닭고기)는
  // 대신하지 않고, 그 요리에 이미 들어가는 재료는 권하지 않아요.
  function recipeAlt(r, ing) {
    if (r.name.indexOf(ing) >= 0) return null;
    var head = ing.replace(/고기$/, '');
    if (head !== ing && /^(닭|오리|돼지)$/.test(head) && r.name.indexOf(head) >= 0) return null;
    return (D.SUBSTITUTES[ing] || []).filter(function (n) { return r.ingredients.indexOf(n) < 0 && itemsByName(n).length; })[0] || null;
  }

  function itemsByName(name) {
    var key = C.canonical(name, D.SYNONYMS);
    return state.items.filter(function (x) { return C.canonical(x.name, D.SYNONYMS) === key || C.normalize(x.name) === C.normalize(name); })
      .sort(function (a, b) {
        // 이름을 똑같이 말한 재료가 먼저예요('떡볶이떡'에 떡이 지워지지 않게). 그다음 기한이 가까운 것.
        var ea = C.normalize(a.name) === C.normalize(name) ? 0 : 1, eb = C.normalize(b.name) === C.normalize(name) ? 0 : 1;
        var da = C.daysLeft(a, today), db = C.daysLeft(b, today);
        return ea - eb || (da === null ? 9999 : da) - (db === null ? 9999 : db);
      });
  }

  /** 기한·자리를 고칠 재료: 같은 이름이 여럿이면 2분 안에 말로 산 것을 먼저, 그다음 기한이 가까운 것 */
  function itemsToEdit(name) {
    var ids = ui.voiceAdded && Date.now() - ui.voiceAdded.at < 120000 ? ui.voiceAdded.ids : [];
    var isNew = function (x) { return ids.indexOf(x.id) >= 0; };
    var list = itemsByName(name);
    return list.filter(isNew).concat(list.filter(function (x) { return !isNew(x); }));
  }

  /** 들은 말(그리고 다른 후보들)을 기능으로 실행해요. */
  function runVoice(text, alts) {
    // '두부 말고 우유였어': 10분 안에 말로 한 마지막 일을 되돌리고 고친 말로 다시 해요(그 뒤에 다른 일을 했으면 안 해요).
    var top = undoStack[undoStack.length - 1];
    if (top && top.said && Date.now() - top.saidAt < 600000) {
      var fixed = C.voiceFix(text, top.said, voiceCtx());
      if (fixed !== null) {
        if (!fixed) { doVoice({ intent: 'undo', text: text }); return; }
        undoStack = undoStack.slice(0, -1);
        var keepV = state.voice; state = JSON.parse(top.before); state.voice = keepV; persist(); render();
        if (!runVoiceText(fixed)) showToast('앞에 한 일은 되돌렸어요' + (top.msg ? ': ' + top.msg.slice(0, 40) : '.'));
        return;
      }
    }
    // 바로잡는 말인데 바로잡을 일이 없으면(시간이 지났거나 그 뒤에 다른 일을 했으면) 이유를 알려 줘요.
    if (/\S\s*(말고|아니고|아니라)\s+\S+(였어|이었어|이야|야)(요)?[\s.!~]*$/.test(text) && C.splitVoice(text, voiceCtx()).length === 1 && C.parseVoiceCommand(text, voiceCtx()).intent === 'unknown') {
      voiceSay('answer', '방금 말한 일만 바로잡을 수 있어요. 앞의 일은 먼저 되돌린 뒤 다시 말해 주세요.', undoStack.length ? { buttons: [['voice-try', '↩️ 되돌리기', '취소']] } : undefined);
      return;
    }
    runVoiceText(text, alts);
  }

  /** 말을 실행하고, 무언가 바뀌었으면 바로잡을 수 있게 되돌리기 기록에 말을 적어 둬요(바뀌었으면 true). */
  function runVoiceText(text, alts) {
    var old = undoStack.slice();
    runVoiceParts(text, alts);
    var now = undoStack[undoStack.length - 1];
    if (!now || old.indexOf(now) >= 0) return false; // '취소'로 줄어든 것은 새 일이 아니에요
    now.said = String(text || ''); now.saidAt = Date.now();
    return true;
  }

  function runVoiceParts(text, alts) {
    if (stepHear(text)) return;
    var parts = C.splitVoice(text, voiceCtx());
    ui.askLeft = null;
    if (parts.length > 1) { runVoiceBatch(text, parts); return; }
    // 나눈 뒤 하나만 남으면(겹치는 일을 뺀 경우) 남은 말로 해요.
    if (parts.length === 1 && parts[0] && parts[0] !== String(text || '').trim()) { runVoiceOne(parts[0], null, String(text || '').trim()); return; }
    runVoiceOne(text, alts);
  }

  /** 한 번에 말한 여러 일: 차례로 하고, 알림 하나·되돌리기 하나로 묶어요. */
  function runVoiceBatch(text, parts) {
    var before = JSON.stringify(state);
    var stackAt = undoStack.length;
    ui.voiceBatch = [];
    try {
      // 요리는 쓴 재료를 고르는 창이 열리니 맨 나중에. 요리가 둘이면 한 창에 모아요.
      var ctxB = voiceCtx(), cooks = [], leftNames = [];
      parts.forEach(function (p) {
        var pc = C.parseVoiceCommand(p, ctxB);
        if (pc.intent === 'cook' && pc.recipeId && !pc.read) cooks.push(pc);
        else {
          if (/남았/.test(p)) leftNames = leftNames.concat(pc.names || []); // 남은 양을 말한 재료는 요리 창에서 또 빼지 않아요
          runVoiceOne(p);
        }
      });
      if (cooks.length) {
        var c0 = Object.assign({}, cooks[0]);
        c0.more = cooks.slice(1).reduce(function (a, c) { return a.concat([c.recipeId], c.more || []); }, (c0.more || []).slice()).filter(function (id, i, a) { return id !== c0.recipeId && a.indexOf(id) === i; });
        c0.skip = cooks.reduce(function (a, c) { return a.concat(c.skip || []); }, leftNames);
        cooks.forEach(function (c) { if (c.at) c0.at = c.at; if (c.leftover) c0.leftover = c.leftover; });
        doVoice(c0);
        cooks.forEach(function (c) { logVoice(c.text || text, 'cook', true); });
      }
    } finally {
      var msgs = ui.voiceBatch;
      ui.voiceBatch = null;
      // 한 번에 말한 일은 되돌리기도 한 번에
      undoStack = undoStack.slice(0, stackAt);
      if (msgs.length) pushUndo(before, msgs.join(' '));
      var batchEntry = undoStack[undoStack.length - 1];
      if (msgs.length) {
        speakOut(msgs.join(' '));
        showToast('🎙️ ' + msgs.join(' '), [{ label: '되돌리기', run: function () { undoLast(batchEntry); } }]);
      }
    }
  }

  /** said: 앱이 아는 말로 바꿔 들었을 때, 화면과 기록에 보일 말한 그대로의 말 */
  function runVoiceOne(text, alts, said) {
    var ctx = voiceCtx();
    var cmd = C.parseVoiceCommand(text, ctx);
    if (text && text.intent) text = text.text || ''; // 이미 알아들은 말이면 화면과 기록에는 말한 그대로
    // 첫 후보를 못 알아들으면 다른 후보로 다시 시도
    if (cmd.intent === 'unknown' && alts && alts.length) {
      for (var i = 0; i < alts.length; i++) {
        var c2 = C.parseVoiceCommand(alts[i], ctx);
        if (c2.intent !== 'unknown') { cmd = c2; text = alts[i]; break; }
      }
    }
    var s = ui.sheet && ui.sheet.type === 'voice' ? ui.sheet : null;
    if (s) { s.heard = text; s.shown = said || ''; s.interim = ''; }
    var done;
    ui.logDay = cmd.at || null;
    try { done = doVoice(cmd); } finally { ui.logDay = null; }
    logVoice(said || text, cmd.intent, done !== false);
  }

  var sayCatch = null; // 재료마다 구한 답을 모을 때만 배열
  function voiceSay(kind, html, extra) {
    if (sayCatch) { sayCatch.push({ html: html, say: extra && extra.say || String(html).replace(/<[^>]+>/g, '') }); return; }
    // 여러 일을 한 번에 할 때 짧은 안내는 묶음 알림에 넣어요.
    if (ui.voiceBatch && !extra && kind !== 'help') { ui.voiceBatch.push(String(html).replace(/<[^>]+>/g, '')); return; }
    speakOut(extra && extra.say ? extra.say : kind === 'help' ? '이렇게 말해 보세요' : html);
    if (!ui.sheet || ui.sheet.type !== 'voice') openVoiceQuiet();
    // 따라 하기 중에 맞춘 타이머는 만드는 법을 그대로 두고 알려 줘요
    if (ui.voiceIntent === 'timer' && ui.cookStep && ui.sheet.step && !(extra && extra.buttons)) {
      ui.sheet.result = { kind: kind, step: Object.assign({}, ui.sheet.step, { note: String(html).replace(/<[^>]+>/g, ''), shop: false, open: false }) };
      renderSheet(); return;
    }
    ui.sheet.result = Object.assign({ kind: kind, html: html }, extra || {});
    if (kind === 'answer') ui.lastVoiceAnswer = { html: html, extra: extra || {}, intent: ui.voiceIntent };
    if (kind === 'answer' && !ui.sheet.result.next) ui.sheet.result.next = (VOICE_NEXT[ui.voiceIntent] || []).filter(function (x) { return C.normalize(x) !== C.normalize(String(ui.sheet.heard || '').replace(/에 /g, ' ')); }); // 방금 물은 말은 또 권하지 않아요
    renderSheet();
  }

  function openVoiceQuiet() {
    ui.sheet = { type: 'voice', heard: '', interim: '', result: null, listening: false, returnFocus: document.activeElement };
  }

  // 대답 아래에 '이어서 말해 보기' 칩(누르면 바로 실행). 기능을 몰라도 찾아갈 수 있게요.
  var VOICE_NEXT = D.VOICE_NEXT;

  /** 방금 말한 재료를 기억해 둬요('둘 다 내일까지야'). 한 번에 여러 일을 말했으면 모아서요. */
  function rememberVoice(names) {
    var prev = ui.voiceBatch ? ui.voiceBatch.names || [] : [];
    var all = prev.concat(names.filter(function (n) { return prev.indexOf(n) < 0; }));
    if (ui.voiceBatch) ui.voiceBatch.names = all;
    ui.voiceLast = { names: all.slice(0, 3), at: Date.now() };
  }

  function doVoice(cmd) {
    if (cmd.asked) { // 물어본 말인데 답을 모르면, 아무것도 바꾸지 않았다고 분명히 말해요
      voiceSay('answer', '물어보신 거죠? 답을 찾지 못했어요. 냉장고와 장보기는 그대로예요.' + infoTip('재료 이름을 넣어 "우유 언제 샀어", "어제 뭐 샀어"처럼 물어보면 기록에서 찾아 드려요.', '이렇게 물어보세요'), { say: '답을 찾지 못했어요. 냉장고는 그대로예요.', buttons: [['voice-nav', '기록 보기', 'stats']], next: ['어제 뭐 샀어', '지난주에 뭐 먹었어'] });
      return true;
    }
    if (cmd.recipeId) ui.dishTalk = { id: cmd.recipeId, at: Date.now() }; // '없는 거 담아 줘'가 어느 요리인지
    if (cmd.intent !== 'spend' && cmd.intent !== 'spend-fix') ui.lastSpend = null; // 다른 이야기로 넘어갔어요
    var names = cmd.names || [];
    ui.voiceIntent = cmd.intent;
    if (names.length && /^(search|eat|waste|freeze|move|expiry)$/.test(cmd.intent)) rememberVoice(names);
    switch (cmd.intent) {
      case 'add': {
        // '유난히 초밥 샀어'처럼 다른 말이 섞였으면 재료 이름만 남겨요(안 그러면 비슷한 김밥으로 들어가요)
        cmd = Object.assign({}, cmd, { lines: C.plainLines(cmd.lines, voiceCtx()) });
        // 이상한 이름('커피에'·'회사에 간식')은 바로 넣지 않고 재료만 남기거나 물어봐요
        var odd = C.oddLines(cmd.lines, voiceCtx());
        if (odd) {
          if (!odd.lines.length) { var nf = (odd.not || [])[0]; voiceSay('unknown', nf ? '🧺 ' + esc(nf) + C.josa(nf, '은', '는') + ' 먹는 재료가 아닌 것 같아서 넣지 않았어요.' : '어떤 재료인지 못 알아들었어요. 이름을 같이 말해 주세요.'); return false; }
          cmd = Object.assign({}, cmd, { lines: odd.lines });
          if (odd.ask && !ui.voiceBatch) return doVoice({ intent: 'confirm', cmd: cmd, text: cmd.text });
        }
        // '라면 샀어'인데 장보기에 '라면 20개'가 있으면 그 양으로 넣어요.
        var addLines = cmd.lines.map(function (l) {
          if (/\d/.test(l)) return l;
          var key = C.canonical(String(l).trim(), D.SYNONYMS);
          var sh = state.shopping.filter(function (x) { return !x.done && shopBase(x.name) !== x.name && C.canonical(shopBase(x.name), D.SYNONYMS) === key; })[0];
          return sh ? l + ' ' + (C.shopParts(sh.name).say || sh.name.slice(shopBase(sh.name).length).trim()) : l;
        });
        // '남은 김치찌개'·'남은 치킨' 같은 남은 음식은 재료 이름으로 바꾸지 않고 그대로, 냉장 3일로 넣어요.
        // 직접 만든 음식('카레'·'계란국')도 카레가루나 계란의 긴 기한을 쓰지 않게 같은 길로 가요.
        var cookedDish = {};
        addLines = addLines.map(function (l) { var c = C.cookedLine(l, cmd.text || ''); if (c.dish && !C.ownFood(c.name, D.PRESETS)) cookedDish[c.name] = 1; return c.name; });
        var isLeft = function (l) { return /^남은\s+\S/.test(String(l).trim()) || cookedDish[l]; };
        var leftovers = addLines.filter(isLeft).map(function (l) {
          // '남은 피자 2조각'은 말한 만큼 적어요. 양을 말하지 않으면 한 그릇.
          var lq = /^(.+?)\s+(\d+(?:\.\d+)?)\s*([가-힣a-zA-Z]*)$/.exec(String(l).trim().replace(/\s(\d+)\s*([가-힣]*)\s반$/, ' $1.5$2').replace(/\s반\s*([가-힣]*)$/, ' 0.5$1'));
          var nm = lq ? lq[1] : String(l).trim();
          return { name: nm, emoji: C.dishEmoji(nm.replace(/^남은\s+/, '')) || '🍱', category: '반찬·김치', location: (cmd.location === 'freezer' ? 'freezer' : 'fridge'), qty: (lq && Number(lq[2])) || 1, unit: (lq && lq[3]) || '그릇', source: '남은 음식', expiresAt: C.addDays(today, cmd.location === 'freezer' ? 30 : (cookedDish[l] && (C.itemPreset(nm, D.PRESETS) || {}).days) || 3) };
        });
        addLines = addLines.filter(function (l) { return !isLeft(l); });
        // '회'·'치킨'·'꽃게'처럼 기본 재료에 없는 음식은 이름 그대로, 그 음식의 기한으로 넣어요.
        var foodOf = function (l) { return String(l).trim().replace(/\s*\d+(\.\d+)?\s*[가-힣a-zA-Z]{0,3}\s*(반)?\s*$/, ''); };
        var ownFoods = addLines.filter(function (l) { return C.ownFood(foodOf(l), D.PRESETS); });
        addLines = addLines.filter(function (l) { return ownFoods.indexOf(l) < 0; });
        var parsed = C.parseAnyText(addLines.join('\n'), { presets: D.PRESETS, nonFood: D.NON_FOOD, today: today });
        var res = C.buildImportCandidates(parsed.rows, { presets: D.PRESETS, nonFood: D.NON_FOOD, today: today, source: '', seen: [], fuzzy: false });
        res.items.forEach(function (c) { var sq = C.spokenQty(c.title, c.unit); if (sq) { c.qty = sq.qty; c.unit = sq.unit; } var said = foodOf(c.title || ''); if (C.keepSaid(said, D.PRESETS, D.SYNONYMS)) { c.name = said; if (c.unit === '봉' && /\d\s*개/.test(c.title)) c.unit = '개'; } });
        var list = (addLines.length ? res.items : []).filter(function (c) { return String(c.name || '').trim(); }).concat(leftovers);
        // 재료 목록에 없는 이름('마카롱 샀어'·'고기 500그램')도 버리지 않고 '기타'로 냉장 7일 넣어요. 나중에 눌러서 고칠 수 있어요.
        var unknownLines = (res.unmatched || []).slice();
        // 숫자 없는 한 단어('마카롱')는 붙여넣기 해석기가 줄로 치지 않아서 따로 챙겨요.
        addLines.forEach(function (l) {
          var w = String(l).trim();
          if ((/^[가-힣a-zA-Z]{2,10}$/.test(w) || D.DOUBLE_NAMES[w]) && !res.items.some(function (c) { return w.indexOf(c.name) >= 0 || String(c.name).indexOf(w) >= 0; }) && unknownLines.indexOf(w) < 0 && !C.findPreset(w, D.PRESETS) && !(D.NON_FOOD || []).some(function (nf) { return w.indexOf(nf) >= 0; })) unknownLines.push(w);
        });
        (addLines.length ? unknownLines : []).concat(ownFoods).forEach(function (title) {
          var q = C.parseQuantity(title);
          var nm = String(title).replace(/\s*\d+(\.\d+)?\s*(개|g|그램|kg|ml|L|리터|팩|봉지|봉|병|통|캔|단|모|마리|송이|포기|그릇|줄|판|상자|박스)?\s*(반)?\s*$/i, '').trim();
          if (!nm || nm.length > 12 || /\s/.test(nm) && nm.split(' ').length > 2) return;
          var gq = q.size ? q.size.value : (q.count || 1), gu = q.size ? q.size.unit : '개';
          var mf = C.cutFood(nm, D.PRESETS) || C.moreFood(nm, D.MORE_FOODS);
          if (mf) {
            var mu = /\d\s*([가-힣a-zA-Z]{1,3})\s*$/.exec(title), mz = cmd.location === 'freezer' || (!cmd.location && mf.location === 'freezer');
            list.push({ name: nm, emoji: mf.emoji, category: mf.category, location: cmd.location || mf.location, qty: gq, unit: q.size ? gu : (mu && mu[1]) || mf.unit, expiresAt: C.addDays(today, mz ? C.presetShelfDays(mf, 'freezer') : mf.days) });
            return;
          }
          // '고기'·'생선'처럼 종류만 말하면 가장 빨리 상하는 쪽에 맞춰 짧게 잡아요.
          var gen = D.DOUBLE_NAMES[nm];
          if (gen) { list.push({ name: nm, emoji: gen[0], category: gen[1], location: cmd.location || gen[2], qty: gq, unit: q.size ? gu : ((/\d\s*([가-힣]{1,3})\s*$/.exec(title) || [])[1] || gen[4]), expiresAt: C.addDays(today, cmd.location === 'freezer' ? 30 : gen[3]) }); return; }
          list.push({ name: nm, emoji: C.dishEmoji(nm) || '🍽️', category: '기타', location: cmd.location || 'fridge', qty: gq, unit: gu, expiresAt: C.addDays(today, cmd.location === 'freezer' ? 30 : 7), guessed: true });
        });
        if (!list.length) { voiceSay('unknown', '어떤 재료인지 못 알아들었어요.'); return false; }
        rememberVoice(list.map(function (c) { return c.name; }));
        var freshIds = (ui.voiceBatch && ui.voiceBatch.added) || [];
        if (ui.voiceBatch) ui.voiceBatch.added = freshIds;
        ui.voiceAdded = { ids: freshIds, at: Date.now() };
        var addFridge = targetFridge();
        if (cmd.fridge) state.fridges.forEach(function (f) { if (f.name === cmd.fridge) addFridge = f.id; });
        closeSheet(true);
        var voiceShopRemoved = state.shopping.filter(function (sh) { return !sh.done && list.some(function (c) { var k = C.canonical(c.name, D.SYNONYMS); return k === C.canonical(sh.name, D.SYNONYMS) || k === C.canonical(shopBase(sh.name), D.SYNONYMS); }); }).length;
        commit(function () {
          list.forEach(function (c) {
            var loc = cmd.location || c.location;
            var exp = c.expiresAt;
            if (loc === 'freezer' && c.location !== 'freezer') {
              var pr = c.source !== '남은 음식' && C.itemPreset(c.name, D.PRESETS, null, '샀어');
              exp = C.addDays(today, pr ? C.presetShelfDays(pr, 'freezer', cmd.text) : 30);
            }
            // '두부 어제 샀어' → 산 날은 어제, 기한도 어제부터 세요.
            var bought = cmd.at || /(샀|사\s*왔)/.test(cmd.text || '') && C.pastDate(cmd.text, today) || today;
            if (bought < today) ui.boughtDay = bought;
            if (bought < today && exp) exp = C.addDays(exp, C.daysBetween(today, bought));
            if (cmd.expiresAt) exp = cmd.expiresAt; // '우유 샀어 금요일까지'
            var fresh = C.normalizeItem({
              name: c.name, emoji: c.emoji, category: c.category, location: loc, qty: c.qty, unit: c.unit,
              boughtAt: bought, expiresAt: exp, memo: '', source: c.source === '남은 음식' ? c.source : undefined, fridgeId: addFridge, addedAt: Date.now()
            });
            state.items.push(fresh); freshIds.push(fresh.id);
          });
          state.shopping = state.shopping.filter(function (sh) {
            return sh.done || !list.some(function (c) { var k = C.canonical(c.name, D.SYNONYMS); return k === C.canonical(sh.name, D.SYNONYMS) || k === C.canonical(shopBase(sh.name), D.SYNONYMS); });
          });
        }, { msg: '🎙️ ' + (cmd.fridge ? cmd.fridge + '에 ' : '') + C.addedText(list.map(function (c) { return { name: c.name, qty: c.qty, unit: c.unit, location: cmd.location || c.location }; }), cmd.fridge ? null : locLabels()) + ' 넣었어요.' + (cmd.expiresAt ? ' 기한은 ' + formatDate(cmd.expiresAt) + C.josa(formatDate(cmd.expiresAt), '으로', '로') + ' 했어요.' : '') + (voiceShopRemoved ? ' 장보기 목록에서도 지웠어요.' : '') + (list.some(function (c) { return c.guessed; }) ? (cmd.location === 'freezer' ? ' 처음 보는 재료는 냉동 30일로 적었어요.' : ' 처음 보는 재료는 7일로 적었어요.') : '') });
        return true;
      }
      case 'eat': case 'waste': {
        var picked = [];
        var missing = [];
        names.forEach(function (n) { var f = C.preferSide(itemsByName(n), cmd.text)[0]; if (f && picked.indexOf(f) < 0) picked.push(f); else if (!f) missing.push(n); });
        if (!picked.length) {
          voiceSay('unknown', names.length ? esc(names.join(', ')) + C.josa(names[names.length - 1], '은', '는') + ' 냉장고에 없어요.' : '어떤 재료인지 말해 주세요. 예: "두부 다 먹었어"');
          return false;
        }
        (cmd.absent || []).forEach(function (n) { if (!itemsByName(n).length && missing.indexOf(n) < 0) missing.push(n); });
        var missNote = missing.length ? ' ' + missing.join(', ') + C.josa(missing[missing.length - 1], '은', '는') + ' 냉장고에 없어요.' : '';
        var action = cmd.intent === 'eat' ? 'consumed' : 'wasted';
        // 재료마다 양이 따로 있으면('계란 두 개랑 우유 반 먹었어') 하나씩 줄이고, 양을 안 말한 건 다 쓴 걸로 봐요.
        if (cmd.each && picked.length > 1) {
          var eachKey = function (x) { var k = Object.keys(cmd.each).filter(function (n) { return itemsByName(n).indexOf(x) >= 0; })[0]; return k ? cmd.each[k] : { all: true }; };
          var plan = picked.map(function (x) {
            var e = eachKey(x), q = Number(x.qty) || 0;
            if (e.tiny) return { x: x, keep: true };
            var amt = e.amount;
            var fit = amt ? C.fitAmount(q, x.unit, amt, e.unit) : null;
            // 몇 개인지 모르거나('여러 개') 단위가 달라 얼마인지 모르면('1봉'인데 '5개') 지우지 말고 물어봐요.
            var hf = e.half ? C.halfAmount(q, x.unit, e.halfUnit) : null;
            var ask = (e.vague && q > 1) || (amt && fit === null) || (e.half && hf === null);
            if (amt && fit !== null) amt = fit;
            if (e.little) { if (/^(g|kg|ml|L)$/.test(x.unit || '')) amt = Math.round(q / 4 * 100) / 100; else if (q > 1) amt = 1; else amt = q / 2; }
            if (e.cooked) amt = C.cookedUse(x, e.small);
            var use = e.half ? hf : e.frac ? Math.round(q * e.frac * 100) / 100 : amt || null;
            if (ask) return { x: x, ask: true };
            return { x: x, use: use, gone: e.all || use === null || use >= q };
          });
          var askP = plan.filter(function (pl) { return pl.ask; });
          if (askP.length) {
            voiceSay('answer', '🤔 ' + askP.map(function (pl) { return esc(pl.x.name) + '(지금 ' + esc(C.formatQty(pl.x.qty, pl.x.unit)) + ')'; }).join(', ') + '의 양을 정확히 말해 주세요. 아직 아무것도 빼지 않았어요. 예: "' + plan.map(function (pl) { return esc(pl.x.name) + ' 1' + esc(pl.x.unit || '개'); }).join(', ') + ' ' + (action === 'wasted' ? '버렸어' : '먹었어') + '"', { say: '양을 정확히 말해 주세요. 아직 아무것도 빼지 않았어요.' });
            return true;
          }
          // 한 스푼·한 꼬집만 쓴 재료는 그대로 두고, 나머지만 줄여요.
          var kept = plan.filter(function (pl) { return pl.keep; }).map(function (pl) { return pl.x.name; });
          var keptNote = kept.length ? kept.join(', ') + C.josa(kept[kept.length - 1], '은', '는') + ' 조금 쓴 거라 그대로 둘게요.' : '';
          plan = plan.filter(function (pl) { return !pl.keep; });
          if (!plan.length) { voiceSay('answer', '👌 ' + esc(keptNote), { say: keptNote }); return true; }
          if (keptNote) missNote = ' ' + keptNote + missNote;
          closeSheet(true);
          commit(function () {
            plan.forEach(function (pl) {
              if (pl.gone) { state.items = state.items.filter(function (y) { return y.id !== pl.x.id; }); state.history.push(historyEntry(pl.x, action)); }
              else { var r2 = C.applyUse(pl.x, pl.use); state.items = state.items.map(function (y) { return y.id === pl.x.id ? r2.item : y; }); partWaste(pl.x, pl.use, action); }
            });
          }, { msg: '🎙️ ' + plan.map(function (pl) { return pl.x.name + ' ' + (pl.gone ? '다' : C.formatQty(pl.use, pl.x.unit)); }).join(', ') + (action === 'wasted' ? ' 버렸어요.' : cmd.cooked ? ' 썼어요.' : /마셨|마심/.test(cmd.text || '') ? ' 마셨어요.' : ' 먹었어요.') + missNote });
          return true;
        }
        // '계란 여러 개 먹었어'처럼 몇 개인지 모르면 다 지우지 말고 물어봐요.
        if (cmd.vague && picked.length === 1 && Number(picked[0].qty) > 1) {
          var vq = picked[0];
          voiceSay('answer', '🤔 ' + esc(vq.name) + C.josa(vq.name, '을', '를') + ' 몇 ' + esc(vq.unit || '개') + ' ' + (action === 'wasted' ? '버렸는지' : '먹었는지') + ' 말해 주세요. 지금 ' + esc(C.formatQty(vq.qty, vq.unit)) + ' 있어요. 예: "' + esc(vq.name) + ' 2' + esc(vq.unit || '개') + ' ' + (action === 'wasted' ? '버렸어' : '먹었어') + '"', { say: '몇 ' + (vq.unit || '개') + ' ' + (action === 'wasted' ? '버렸는지' : '먹었는지') + ' 말해 주세요.' });
          return true;
        }
        // '간장 한 큰술 썼어': 아주 조금이라 줄이지 않고 그대로 둬요.
        if (cmd.tiny && picked.length) {
          var ty = picked[0].name;
          voiceSay('answer', '👌 ' + esc(ty) + C.josa(ty, '은', '는') + ' 조금 쓴 거라 그대로 둘게요.', { say: ty + C.josa(ty, '은', '는') + ' 그대로 둘게요.', buttons: [['voice-try', '반 남았어요', ty + ' 반 남았어'], ['voice-try', '다 썼어요', ty + ' 다 썼어']] });
          return true;
        }
        // 일부만 먹었으면 그만큼만 줄여요.
        if ((cmd.amount || cmd.half || cmd.little || cmd.frac) && picked.length === 1) {
          var one = picked[0];
          // '조금 썼어': 여러 개면 하나, 하나뿐이면 반만 줄여요.
          // '돼지고기 조금 먹었어'(400g): 1g만 빼지 않고 얼마나인지 물어요.
          if (cmd.little && /^(g|kg|ml|L)$/.test(one.unit || '')) return doVoice({ intent: 'search', names: names, count: action === 'wasted' ? 'waste' : 'eat', text: cmd.text });
          if (cmd.little) { if (Number(one.qty) > 1) cmd.amount = 1; else cmd.half = true; }
          if (cmd.cooked) cmd.amount = C.cookedUse(one, cmd.small);
          // '만두 5개 먹었어'인데 냉장고엔 '1봉'으로 적혀 있으면 단위가 달라서 몇 봉인지 모르니 다 지우지 말고 물어봐요.
          // '1키로 먹었어'인데 g로 적혀 있으면 1000g, '300그램'인데 kg면 0.3kg
          // 1팩인데 '200ml'·'한 잔'이면 몇 팩인지 알 수 없어요.
          var fitOne = cmd.amount && !cmd.little && !cmd.cooked ? C.fitAmount(one.qty, one.unit, cmd.amount, cmd.amountUnit) : cmd.amount;
          if (fitOne && fitOne !== cmd.amount) { cmd.amount = fitOne; cmd.amountUnit = one.unit; }
          // '치즈 반 장 먹었어'·'두부 반 모 먹었어': 남은 것의 반이 아니라 0.5장만 줄여요.
          var halfOne = !cmd.half ? 1 : cmd.leftHalf ? C.halfAmount(one.qty, one.unit, cmd.leftHalf) : C.halfAmount(one.qty, one.unit, cmd.halfUnit);
          if (halfOne === null) { cmd.amountUnit = cmd.halfUnit || cmd.leftHalf; fitOne = null; }
          if (cmd.half ? halfOne === null : fitOne === null) {
            voiceSay('answer', esc(one.name) + C.josa(one.name, '은', '는') + ' ' + esc(C.formatQty(one.qty, one.unit)) + C.josa(C.formatQty(one.qty, one.unit), '으로', '로') + ' 적혀 있어요. 얼마나 남았는지 알려 주세요. 예: "' + (/^(쪽|조각|장|점|토막|알|톨|잎|뿌리|대)$/.test(cmd.amountUnit || '') ? '네 ' + cmd.amountUnit : /^(ml|L|컵|잔)$/.test(cmd.amountUnit || '') ? '300미리' : /^(g|ml|kg|장|박스|상자|망|포대|단)$/.test(one.unit || '') ? { g: '300그램', ml: '300미리', kg: '2킬로' }[one.unit] || (Number(one.qty) > 2 ? '두 ' : '반 ') + one.unit : '두 개') + '"', { next: [one.name + ' 반 남았어', one.name + ' 다 먹었어', one.name + ' 조금 남았어'] });
            ui.askLeft = { name: one.name, at: Date.now() };
            return true;
          }
          if (cmd.half && cmd.halfUnit && !cmd.leftHalf) { cmd.half = false; cmd.amount = halfOne; cmd.amountUnit = one.unit; }
          if (cmd.leftHalf && Number(one.qty) === 0.5) { voiceSay('answer', '👌 ' + esc(one.name) + C.josa(one.name, '은', '는') + ' 벌써 ' + esc(C.formatQty(one.qty, one.unit)) + C.josa(C.formatQty(one.qty, one.unit), '으로', '로') + ' 적혀 있어요.'); return true; }
          if (cmd.leftHalf && Number(one.qty) > 0.5) { cmd.half = false; cmd.amount = Number(one.qty) - 0.5; cmd.amountUnit = one.unit; }
          var use = cmd.half ? Number(one.qty) / 2 : cmd.frac ? Math.round(Number(one.qty) * cmd.frac * 100) / 100 : cmd.amount;
          if (Number(one.qty) > use) {
            var res = C.applyUse(one, use);
            // '계란 3개 남으면 알려줘'로 정해 둔 개수 아래로 내려가면 알려 주고 장보기 버튼을 보여 줘요.
            var lowTh = lowAlertHit(one, res.item.qty), lowHit = lowTh > 0;
            closeSheet(true);
            commit(function () {
              state.items = state.items.map(function (x) { return x.id === one.id ? res.item : x; });
              partWaste(one, use, action);
            }, { msg: '🎙️ ' + one.name + ' ' + (cmd.half ? '반' : C.formatQty(use, one.unit)) + (action === 'wasted' ? ' 버렸어요. ' : cmd.cooked ? ' 썼어요. ' : cmd.sold ? ' 팔았어요. ' : cmd.gave ? ' 나눠 줬어요. ' : cmd.took ? ' 꺼냈어요. ' : /마셨|마심/.test(cmd.text || '') ? ' 마셨어요. ' : ' 먹었어요. ') + C.formatQty(res.item.qty, one.unit) + ' 남았어요.' + (lowHit ? ' 🔔 정해 둔 ' + C.formatQty(lowTh, one.unit) + ' 이하예요.' : '') + missNote, extra: lowHit ? addToShoppingAction(one.name) : [] });
            return true;
          }
        }
        var pMore = picked.length === 1 ? moreLeft(picked[0]) : '', pQty = pMore ? ' ' + C.formatQty(picked[0].qty, picked[0].unit) : '';
        closeSheet(true);
        commit(function () {
          var ids = picked.map(function (x) { return x.id; });
          state.items = state.items.filter(function (x) { return ids.indexOf(x.id) < 0; });
          picked.forEach(function (x) { state.history.push(historyEntry(x, action)); });
        }, {
          msg: '🎙️ ' + picked.map(function (x) { return x.name; }).join(', ') + pQty + C.josa(pQty || picked[picked.length - 1].name, '을', '를') + (action === 'wasted' ? ' 버렸어요.' : cmd.sold ? ' 팔았어요.' : cmd.gave ? ' 나눠 줬어요.' : (pMore ? ' ' : ' 다 ') + (cmd.took ? '꺼냈어요.' : /마셨|마심/.test(cmd.text || '') ? '마셨어요.' : '먹었어요.')) + pMore + missNote,
          extra: picked.length === 1 && !pMore ? addToShoppingAction(picked[0].name) : []
        });
        return true;
      }
      case 'expiry': {
        // 여러 재료를 한 번에('대파랑 시금치 유통기한 금요일까지'): 이름마다 하나씩 찾아요.
        var its = [];
        names.forEach(function (nm) { var f = itemsToEdit(nm)[0]; if (f && its.indexOf(f) < 0) its.push(f); });
        var it = its[0] || null;
        if (it && cmd.clear) {
          closeSheet(true);
          var cn = its.map(function (x) { return x.name; }).join(', ');
          commit(function () { state.items = state.items.map(function (x) { return its.indexOf(x) >= 0 ? Object.assign({}, x, { expiresAt: '' }) : x; }); }, { msg: '🎙️ ' + cn + ' 유통기한을 지웠어요.' });
          return true;
        }
        if (it && cmd.extendDays && its.length === 1) cmd.date = C.addDays(it.expiresAt && (cmd.extendDays < 0 || it.expiresAt > today) ? it.expiresAt : today, cmd.extendDays);
        var newDate = {};
        its.forEach(function (x) { newDate[x.id] = cmd.extendDays ? C.addDays(x.expiresAt && (cmd.extendDays < 0 || x.expiresAt > today) ? x.expiresAt : today, cmd.extendDays) : cmd.date; });
        if (!it || (!cmd.date && !cmd.extendDays)) { voiceSay('unknown', '어느 재료의 기한을 언제로 할지 말해 주세요. 예: "두부 유통기한 내일까지"'); return false; }
        closeSheet(true);
        var expLabel = its.map(function (x) { return x.name; }).join(', ');
        var expTail = cmd.extendDays && its.length > 1 ? ' ' + Math.abs(cmd.extendDays) + '일씩 ' + (cmd.extendDays < 0 ? '당겼어요.' : '늘렸어요.') : ' ' + formatDate(newDate[it.id]) + C.josa(formatDate(newDate[it.id]), '으로', '로') + ' 바꿨어요.';
        commit(function () {
          state.items = state.items.map(function (x) { return newDate[x.id] ? Object.assign({}, x, { expiresAt: newDate[x.id] }) : x; });
        }, { msg: '🎙️ ' + expLabel + ' 유통기한을' + expTail });
        return true;
      }
      case 'first-ask': {
        // 말한 것 가운데 기한이 가장 가까운 것
        var faRow = names.map(function (n) { return { n: n, x: itemsByName(n).slice().sort(function (a, b) { return (a.expiresAt || '9') < (b.expiresAt || '9') ? -1 : 1; })[0] }; });
        var faNo = faRow.filter(function (r) { return !r.x; }).map(function (r) { return r.n; }), faOn = faRow.filter(function (r) { return r.x && r.x.expiresAt; }).map(function (r) { return r.x; }).sort(function (a, b) { return a.expiresAt < b.expiresAt ? -1 : 1; });
        var faNone = faRow.filter(function (r) { return r.x && !r.x.expiresAt; }).map(function (r) { return r.x.name; });
        if (!faOn.length) { voiceSay('answer', esc(faNone.length ? faNone.join(', ') + C.josa(faNone[faNone.length - 1], '은', '는') + ' 기한이 적혀 있지 않아서 고르기 어려워요.' : names.join(', ') + C.josa(names[names.length - 1], '은', '는') + ' 냉장고에 없어요.')); return true; }
        var faWord = function (x) { var l = C.daysLeft(x, today); return l < 0 ? '기한이 ' + (-l) + '일 지났어요' : l === 0 ? '오늘까지예요' : C.daysText(l) + ' 남았어요'; };
        var faTop = faOn[0], faPast = faTop.expiresAt < today, faTie = faOn.length > 1 && faOn[1].expiresAt === faTop.expiresAt;
        var faSay = (faTie ? '기한이 같아요. ' : faTop.name + C.josa(faTop.name, '이', '가') + ' 먼저예요. ') + faOn.map(function (x) { return x.name + C.josa(x.name, '은', '는') + ' ' + faWord(x) + '.'; }).join(' ') +
          (faPast ? ' 지난 건 냄새와 색을 먼저 확인해 주세요.' : '') + (faNone.length ? ' ' + faNone.join(', ') + C.josa(faNone[faNone.length - 1], '은', '는') + ' 기한이 없어요.' : '') + (faNo.length ? ' ' + faNo.join(', ') + C.josa(faNo[faNo.length - 1], '은', '는') + ' 냉장고에 없어요.' : '');
        voiceSay('answer', '⏰ ' + esc(faSay), { say: faSay, buttons: faPast ? [['voice-try', '🗑️ ' + faTop.name + ' 버렸어요', faTop.name + ' 버렸어']] : [['voice-try', '🍳 ' + faTop.name + ' 요리', faTop.name + C.josa(faTop.name, '으로', '로') + ' 뭐 해 먹지']] });
        return true;
      }
      case 'store-pair': {
        var spOf = function (n) { var p = C.itemPreset(n, D.PRESETS); return p ? { name: n, base: p.name, location: p.location, category: p.category } : null; }, spA = spOf(names[0]), spB = spOf(names[1]);
        if (!spA || !spB) { voiceSay('answer', esc((spA ? names[1] : names[0]) + ' 보관법은 제가 잘 몰라요.')); return true; }
        var sp = D.storePair(spA, spB, C.josa);
        voiceSay('answer', (sp.ok ? '👌 ' : '↔️ ') + esc(sp.say) + infoTip('과일과 채소를 나눠 두는 기준은 미국 대학들의 보관 안내를 따랐어요. 나머지는 흔히 쓰는 보관법이에요.', '같이 두기'), { say: sp.say });
        return true;
      }
      case 'item-ask': {
        // 여러 재료를 함께 물으면 하나씩 다 답해요
        if (names.length > 1 && /^(?:keep|freeze|expired)$/.test(cmd.ask)) {
          var amOld = [], amIce = [], amSay = names.map(function (n) {
            var x = itemsByName(n).slice().sort(function (a2, b2) { return (a2.expiresAt || '9') < (b2.expiresAt || '9') ? -1 : 1; })[0];
            if (!x) return n + C.josa(n, '은', '는') + ' 냉장고에 없어요.';
            var l = C.daysLeft(x, today), h = x.name + C.josa(x.name, '은', '는') + ' ';
            if (cmd.ask === 'freeze') {
              if (x.location === 'freezer') return h + '이미 냉동실에 있어요.';
              if (!canFreeze(x)) return h + '얼리지 않는 게 좋아요.';
              amIce.push(x); return h + '얼려도 돼요.';
            }
            if (l === null) return h + '기한이 적혀 있지 않아요.';
            if (l < 0) { amOld.push(x); return h + '기한이 ' + (-l) + '일 지났어요.'; }
            return h + (l === 0 ? '오늘까지예요.' : C.daysText(l) + ' 남았어요.');
          });
          if (amOld.length) amSay.push('지난 건 냄새와 색을 먼저 확인해 주세요.');
          if (cmd.pair) amSay.push('음식 궁합은 제가 잘 몰라서 기한만 알려 드려요.');
          var amIds = function (a) { return a.map(function (x) { return x.id; }).join(','); }, amNames = function (a) { return a.map(function (x) { return x.name; }).join(', '); };
          voiceSay('answer', '<p class="voice-head">' + amSay.map(esc).join('<br>') + '</p>', {
            say: amSay.join(' '),
            buttons: amOld.length ? [['voice-group', '🗑️ ' + amNames(amOld) + ' 버렸어요', 'wasted:' + amIds(amOld)]] : amIce.length ? [['voice-group', '🧊 ' + amNames(amIce) + ' 얼리기', 'freezer:' + amIds(amIce)]] : []
          });
          return true;
        }
        var ai = names.length ? itemsByName(names[0]).slice().sort(function (a2, b2) { return (a2.expiresAt || '9') < (b2.expiresAt || '9') ? -1 : 1; })[0] : null;
        if (!ai) { voiceSay('unknown', esc(names[0] || '그 재료') + C.josa(names[0] || '재료', '은', '는') + ' 냉장고에 없어요.'); return true; }
        var al = C.daysLeft(ai, today), an = ai.name, aj = C.josa(an, '은', '는');
        var ah, abtn = [];
        if (cmd.ask === 'expired') {
          if (al !== null && al >= 0) ah = an + aj + ' 아직 ' + (al === 0 ? '오늘까지' : C.daysText(al) + ' 남았어요') + (al === 0 ? '예요.' : '.') + ' (' + formatDate(ai.expiresAt) + ')';
          else {
            ah = an + aj + ' ' + (al === null ? '기한이 지났군요.' : '기한이 ' + (-al) + '일 지났어요.') + ' 우유·고기·두부처럼 쉽게 상하는 건 버리는 게 안전하고, 냄새·모양이 괜찮은 건 빨리 드세요.';
            abtn.push(['voice-try', '🗑️ 버렸어요', an + ' 버렸어']);
            abtn.push(['voice-try', '🍽️ 다 먹었어요', an + ' 다 먹었어']);
          }
        } else if (cmd.ask === 'spoiled') {
          ah = an + ' 상한 것 같으면 아깝더라도 버리는 게 안전해요. 곰팡이는 보이는 부분만 떼어 내도 속까지 퍼져 있을 수 있어요.';
          abtn.push(['voice-try', '🗑️ 버렸어요', an + ' 버렸어']);
        } else if (cmd.ask === 'sprout') {
          ah = an === '감자' ? D.kitchenAnswer(an, 'sprout').say : an + aj + ' 싹이 나면 맛과 영양이 줄어요. 무르거나 곰팡이가 없으면 싹을 떼고 빨리 드세요.';
          abtn.push(['voice-try', '🗑️ 버렸어요', an + ' 버렸어']);
        } else if (cmd.ask === 'sour') {
          ah = '잘 익었거나 신 김치는 김치찌개나 김치볶음밥에 넣으면 맛있어요.';
          abtn.push(['voice-try', '🍳 김치 요리 보기', '김치로 뭐 해 먹지']);
        } else if (cmd.ask === 'tired') {
          // '사과랑 두부 시들었어': 둘을 한 번에
          var tw = names.map(function (n) { return itemsByName(n)[0]; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
          if (tw.length > 1) { an = tw.map(function (x) { return x.name; }).join(', '); aj = C.josa(an, '은', '는'); }
          ah = an + aj + ' 곰팡이나 이상한 냄새가 없으면 오늘 먼저 드세요.';
          abtn.push(['voice-try', '🍳 요리 찾기', ai.name + '로 뭐 해 먹지']);
          abtn.push(tw.length > 1 ? ['voice-group', '🗑️ 둘 다 버렸어요', 'wasted:' + tw.map(function (x) { return x.id; }).join(',')] : ['voice-try', '🗑️ 버렸어요', an + ' 버렸어']);
        } else if (cmd.ask === 'where') {
          var pre = D.PRESETS.filter(function (p2) { return C.canonical(p2.name, D.SYNONYMS) === C.canonical(an, D.SYNONYMS); })[0];
          var locKey = pre ? pre.location : ai.location;
          var placeWord = { fridge: '냉장실', freezer: '냉동실', pantry: '서늘한 실온' };
          var locL = placeWord[locKey] || '냉장실', nowL = placeWord[ai.location] || '';
          ah = an + aj + ' ' + locL + '에 두는 게 좋아요.' + (nowL && nowL !== locL ? ' 지금은 ' + nowL + '에 있어요.' : '') + (canFreeze(ai) && locKey === 'fridge' ? ' 오래 두려면 얼려도 돼요.' : '');
          if (nowL && nowL !== locL && locKey === 'freezer') abtn.push(['voice-try', '🧊 냉동실로', an + ' 얼려줘']);
        } else if (cmd.ask === 'freeze') {
          if (ai.location === 'freezer') ah = an + aj + ' 이미 냉동실에 있어요.';
          else if (canFreeze(ai)) { ah = an + aj + ' 얼려 두면 더 오래 먹을 수 있어요.'; abtn.push(['voice-try', '🧊 얼리기', an + ' 얼려줘']); }
          else ah = an + aj + ' 얼리면 맛이나 식감이 변해요. 냉장으로 두고 빨리 먹는 게 좋아요.';
        } else if (al === null) {
          ah = an + aj + ' 기한이 적혀 있지 않아요. 냄새와 색을 보고 판단해 주세요.';
        } else if (al < 0) {
          ah = an + aj + ' 기한이 ' + (-al) + '일 지났어요. 냄새·색·끈적임을 먼저 확인하고, 이상하면 버려 주세요.';
          abtn.push(['voice-try', '🗑️ 버렸어요', an + ' 버렸어']);
        } else if (al <= 1) {
          ah = an + aj + ' ' + (al === 0 ? '오늘' : '내일') + '까지예요. 오늘 먹는 게 좋아요.';
        } else {
          ah = an + aj + ' 아직 ' + C.daysText(al) + ' 남았어요. 괜찮아요.';
        }
        if (cmd.ask === 'keep' && al !== null && al <= 2) abtn.push(['voice-try', '🍳 ' + an + ' 요리', an + ' 요리']);
        if (cmd.ask === 'keep' && al !== null && al >= 0) abtn.push(['voice-try', '😋 다 먹었어요', an + ' 다 먹었어']);
        // '두부 내일까지 괜찮아': 적힌 기한보다 뒤면 그날로 바꾸는 버튼도 드려요
        var until = cmd.ask === 'keep' && al !== null && al >= 0 && C.saidUntil(cmd.text), toU = until && C.parseVoiceCommand(an + ' 기한 ' + until + '까지로 바꿔 줘', voiceCtx());
        if (toU && toU.intent === 'expiry' && toU.date > ai.expiresAt) abtn.unshift(['voice-try', '📅 ' + until + '까지로 바꾸기', an + ' 기한 ' + until + '까지로 바꿔 줘']);
        voiceSay('answer', '<p class="voice-head">' + esc(ah) + '</p>', { buttons: abtn, say: ah });
        return true;
      }
      case 'qty-set': {
        var qi = names.length ? itemsByName(names[0])[0] : null;
        if (!qi) { voiceSay('unknown', '어느 재료인지 못 찾았어요.'); return false; }
        if (cmd.each) {
          var qs = cmd.each.map(function (e) { var ex = itemsByName(e.name)[0]; return { x: ex, qty: e.qty, unit: C.countUnit(ex, e.qty, e.unit, D.PACK_SIZE, cmd.text) }; }).filter(function (e) { return e.x; });
          closeSheet(true);
          commit(function () {
            state.items = state.items.map(function (x) { var e = qs.filter(function (k) { return k.x.id === x.id; })[0]; return e ? Object.assign({}, x, { qty: e.qty, unit: e.unit || x.unit }) : x; });
          }, { msg: '🎙️ ' + qs.map(function (e) { return e.x.name + ' ' + C.formatQty(e.qty, e.unit || e.x.unit); }).join(', ') + ' 남은 걸로 고쳤어요.' });
          return true;
        }
        if (cmd.change) {
          var had = Number(qi.qty) || 0, pt = partOf(Object.assign({}, qi, { qty: 1e9 }), cmd.change);
          if (pt.ask) { voiceSay('unknown', esc(qi.name) + C.josa(qi.name, '은', '는') + ' 지금 ' + isQty(C.formatQty(had, qi.unit)) + ' 그 단위로 다시 말해 주세요. 아직 아무것도 바꾸지 않았어요.'); return false; }
          var by = cmd.change.half ? had / 2 : pt.use, to = Math.round((had + cmd.sign * by) * 100) / 100;
          // 다 빼는 거면 먹었는지 버렸는지 물어봐요.
          if (to <= 0) return doVoice({ intent: 'item-remove', names: [qi.name], text: cmd.text });
          closeSheet(true);
          commit(function () { state.items = state.items.map(function (x) { return x.id === qi.id ? Object.assign({}, x, { qty: to }) : x; }); },
            { msg: '🎙️ ' + qi.name + ' ' + C.formatQty(by, qi.unit) + (cmd.sign < 0 ? ' 뺐어요. ' : ' 더했어요. ') + '이제 ' + C.formatQty(to, qi.unit) + ' 있어요.' });
          return true;
        }
        cmd.unit = C.countUnit(qi, cmd.qty, cmd.unit, D.PACK_SIZE, cmd.text);
        if (cmd.plus) cmd.qty = (Number(qi.qty) || 0) + cmd.plus;
        // 같은 재료가 두 묶음이면 '하나 남았어'는 모두 합친 개수예요
        var lots = itemsByName(names[0]).filter(function (x) { return C.normalize(x.name) === C.normalize(qi.name); });
        var kept = !cmd.plus && /남|빼고/.test(cmd.text || '') ? C.leftOver(lots, cmd.qty, cmd.unit) : null;
        if (kept) {
          var keptQ = C.formatQty(cmd.qty, qi.unit);
          closeSheet(true);
          commit(function () {
            kept.forEach(function (k) {
              var was = lots.filter(function (x) { return x.id === k.id; })[0];
              if (cmd.wasted) partWaste(was, Math.round((Number(was.qty) - k.qty) * 100) / 100, 'wasted');
            });
            state.items = state.items.map(function (x) { var k = kept.filter(function (e) { return e.id === x.id; })[0]; return k ? Object.assign({}, x, { qty: k.qty }) : x; })
              .filter(function (x) { return !kept.some(function (e) { return e.id === x.id && !(e.qty > 0); }); });
          }, { msg: '🎙️ ' + qi.name + C.josa(qi.name, '은', '는') + ' 모두 합쳐 ' + keptQ + ' 남은 걸로 고쳤어요.' });
          return true;
        }
        closeSheet(true);
        commit(function () {
          state.items = state.items.map(function (x) { return x.id === qi.id ? Object.assign({}, x, { qty: cmd.qty, unit: cmd.unit || x.unit }) : x; });
          // '계란 세 개 빼고 다 버렸어': 없어진 만큼 버린 기록을 남겨요(단위가 다르면 얼마인지 몰라서 적지 않아요).
          if (cmd.wasted && (!cmd.unit || cmd.unit === qi.unit)) partWaste(qi, Math.round((Number(qi.qty) - cmd.qty) * 100) / 100, 'wasted');
        }, { msg: cmd.plus ? '🎙️ ' + qi.name + ' ' + cmd.plus + qi.unit + ' 더해서 ' + cmd.qty + qi.unit + C.josa(qi.unit, '이', '가') + ' 됐어요.' : '🎙️ ' + qi.name + C.josa(qi.name, '을', '를') + ' ' + C.formatQty(cmd.qty, cmd.unit || qi.unit) + C.josa(C.formatQty(cmd.qty, cmd.unit || qi.unit), '으로', '로') + ' 고쳤어요.' });
        return true;
      }
      case 'eat-out':
        // 시켜 먹거나 사 먹은 건 냉장고 재료를 쓰지 않았으니 그대로 둬요.
        voiceSay('answer', '😋 ' + (cmd.name ? esc(cmd.name) + ' ' : '') + '맛있게 드셨어요! 냉장고 재료는 그대로 뒀어요. 얼마였는지 말하면 가계부에 적어 드려요 (예: "' + (cmd.name ? esc(cmd.name) + ' ' : '배달 ') + '9000원").');
        return true;
      case 'cook-ask': {
        if (cmd.span) {
          var cs = cmd.span, inS = function (d) { return typeof d === 'string' && d >= cs.from && d <= cs.to; };
          var dishes = countNames((state.cooked || []).filter(function (c) { return inS(c.at); }));
          var outsS = countNames((state.purchases || []).filter(function (p) { return inS(p.at) && /(배달|외식)/.test(p.name); }));
          var ateS = countNames(state.history.filter(function (h) { return h.action === 'consumed' && inS(h.at); }));
          var dishT = nameList(dishes, 5), outT = nameList(outsS, 3), ateT = nameList(ateS, 5);
          var csMsg = cs.label + '에 ' + (dishes.length ? dishT + C.josa(dishT, '을', '를') + ' 해 먹었어요.' : '해 먹은 기록은 없어요.') +
            (outsS.length ? ' 사 먹은 건 ' + outT + C.josa(outT, '이에요', '예요') + '.' : '') +
            (ateS.length ? ' 다 먹은 재료는 ' + ateT + C.josa(ateT, '이에요', '예요') + '.' : '');
          voiceSay('answer', '🍳 ' + esc(csMsg), { buttons: [['voice-nav', '기록 보기', 'stats']], say: csMsg });
          return true;
        }
        // 해 먹은 기록(state.cooked)으로 대답해요.
        var logs = (state.cooked || []).slice().sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
        var monthN = logs.filter(function (c) { return String(c.at).slice(0, 7) === today.slice(0, 7); }).length;
        if (cmd.name) {
          var mine = logs.filter(function (c) { return C.normalize(c.name) === C.normalize(cmd.name); });
          if (!mine.length) { voiceSay('answer', esc(cmd.name) + C.josa(cmd.name, '은', '는') + ' 아직 해 먹은 기록이 없어요.'); return true; }
          var ago = C.daysBetween ? C.daysBetween(mine[0].at, today) : null;
          voiceSay('answer', C.dishEmoji(cmd.name) + ' ' + esc(cmd.name) + C.josa(cmd.name, '은', '는') + ' ' + (ago !== null && ago >= 0 ? (ago === 0 ? '오늘' : ago + '일 전') + '(' + formatDate(mine[0].at).replace(/\s*\(.\)$/, '') + ')' : formatDate(mine[0].at)) + '에 마지막으로 해 먹었어요. 지금까지 ' + mine.length + '번이에요.');
          return true;
        }
        if (cmd.ago) {
          var dayStr = C.addDays(today, -cmd.ago), agoWord = cmd.ago === 1 ? '어제' : '그제';
          var thatDay = logs.filter(function (c) { return c.at === dayStr; }).map(function (c) { return c.name; });
          var outs = (state.purchases || []).filter(function (x) { return x.at === dayStr && /(배달|외식)/.test(x.name); }).map(function (x) { return x.name; });
          var all = thatDay.concat(outs);
          voiceSay('answer', all.length ? '🍳 ' + agoWord + '는 ' + esc(all.join(', ')) + C.josa(all[all.length - 1], '을', '를') + ' 먹었어요.' : agoWord + ' 먹은 기록이 없어요. 요리하면 "김치찌개 해 먹었어"라고 말해 주세요.');
          return true;
        }
        if (!logs.length) { voiceSay('answer', '아직 해 먹은 기록이 없어요. 요리하고 "김치찌개 해 먹었어"라고 말해 주세요.'); return true; }
        var seen = {}, recent = logs.filter(function (c) { if (seen[c.name]) return false; seen[c.name] = 1; return true; }).slice(0, 5);
        voiceSay('answer', '🍳 이번 달에 ' + monthN + '번 해 먹었어요. 최근: ' + recent.map(function (c) { return esc(c.name) + '(' + formatDate(c.at).replace(/\s*\(.\)$/, '') + ')'; }).join(', '));
        return true;
      }
      case 'fav': {
        if (!cmd.name) { voiceSay('unknown', '예: "김치찌개 즐겨찾기 해줘"처럼 말해 주세요.'); return false; }
        if (cmd.on === isFav(cmd.name)) { voiceSay('answer', esc(cmd.name) + C.josa(cmd.name, '은', '는') + (cmd.on ? ' 이미 즐겨찾기에 있어요.' : ' 즐겨찾기에 없어요.')); return true; }
        closeSheet(true);
        setFav(cmd.name, cmd.on);
        return true;
      }
      case 'plan-replace': case 'plan-postpone': {
        // 이름으로 찾은 앞으로의 끼니. 날이나 끼니를 말했으면 그 안에서만 찾아요
        var peN = cmd.intent === 'plan-replace' ? cmd.from : cmd.name, peP = activePlan(), peI = -1;
        if (peP) peP.days.forEach(function (d, i) {
          var rr = findRecipe(d.recipeId), nm = rr ? rr.name : d.label;
          if (peI >= 0 || d.done || d.date < today || !nm || C.normalize(nm) !== C.normalize(peN)) return;
          if (cmd.intent === 'plan-replace' && ((cmd.day !== null && d.date !== C.addDays(today, cmd.day)) || (cmd.meal && (d.meal || 'dinner') !== cmd.meal))) return;
          peI = i;
        });
        if (peI < 0) {
          var peTo = cmd.intent === 'plan-replace' ? dayWord(cmd.day || 0) + ' ' + C.MEAL_LABEL[cmd.meal || 'dinner'] : dayWord(cmd.day) + ' ' + C.MEAL_LABEL[cmd.meal || 'dinner'];
          voiceSay('answer', '식단에 ' + esc(peN) + C.josa(peN, '이', '가') + ' 없어요.', { buttons: [['voice-try', '📅 ' + peTo + '에 ' + cmd.name, peTo + '에 ' + cmd.name + ' 먹자']], say: '식단에 ' + peN + C.josa(peN, '이', '가') + ' 없어요.' });
          return true;
        }
        var peD = peP.days[peI], peDay = C.daysBetween(today, peD.date), peM = peD.meal || 'dinner';
        if (cmd.intent === 'plan-replace') return doVoice({ intent: 'plan-set', recipeId: cmd.recipeId, name: cmd.name, day: peDay, meal: peM, text: cmd.text });
        return doVoice({ intent: 'plan-exchange', from: { day: peDay, meal: peM }, to: { day: cmd.day, meal: cmd.meal || peM }, text: cmd.text });
      }
      case 'plan-drop': {
        var pdN = dropFromPlan(cmd.name, cmd.day, cmd.meal);
        if (!pdN) voiceSay('answer', (cmd.day === null ? '앞으로의' : dayWord(cmd.day)) + ' 식단에 ' + esc(cmd.name) + C.josa(cmd.name, '이', '가') + ' 없어요.');
        return true;
      }
      case 'hide': {
        if (cmd.maybePlan && dropFromPlan(cmd.name, null, null)) return true;
        if (cmd.on === isHidden(cmd.name)) { voiceSay('answer', esc(cmd.name) + C.josa(cmd.name, '은', '는') + ' 이미 추천에서 빠져 있어요.'); return true; }
        closeSheet(true);
        setHidden(cmd.name, cmd.on);
        return true;
      }
      case 'hide-list': {
        var hs = state.settings.hides || [];
        voiceSay('answer', hs.length ? '🙈 추천에서 뺀 요리는 <strong>' + hs.map(esc).join(', ') + '</strong>' + C.josa(hs[hs.length - 1], '이에요', '예요') + '. "' + esc(hs[0]) + ' 다시 추천해 줘"라고 하면 되돌려요.'
          : '추천에서 뺀 요리가 없어요. "김치찌개 추천하지 마"처럼 말해 주세요.');
        return true;
      }
      case 'avoid-ask': {
        var avs = state.settings.avoid;
        voiceSay('answer', avs.length ? '🚫 못 먹는 재료는 <strong>' + avs.map(esc).join(', ') + '</strong>' + C.josa(avs[avs.length - 1], '이에요', '예요') + '. 이 재료가 든 요리는 추천하지 않아요.'
          : '아직 넣어 둔 못 먹는 재료가 없어요. "새우 알레르기 있어"나 "나 오이 못 먹어"라고 말해 주세요.');
        return true;
      }
      case 'avoid': {
        var avHad = cmd.names.filter(function (n) { return state.settings.avoid.indexOf(n) >= 0; });
        if (cmd.on ? avHad.length === cmd.names.length : !avHad.length) {
          voiceSay('answer', esc(cmd.names.join(', ')) + C.josa(cmd.names[cmd.names.length - 1], '은', '는') + (cmd.on ? ' 이미 못 먹는 재료에 있어요.' : ' 못 먹는 재료에 없어요.'));
          return true;
        }
        closeSheet(true);
        if (cmd.on) addAvoid(cmd.names.join(','), true);
        else commit(function () { state.settings.avoid = state.settings.avoid.filter(function (a) { return avHad.indexOf(a) < 0; }); }, { msg: avHad.join(', ') + C.josa(avHad[avHad.length - 1], '이', '가') + ' 든 요리도 다시 추천할게요.' });
        return true;
      }
      case 'fav-list': {
        var favs = state.settings.favs || [];
        if (!favs.length) { voiceSay('answer', '아직 즐겨찾는 요리가 없어요. 요리 카드의 ♡를 누르거나 "김치찌개 즐겨찾기 해줘"라고 말해 보세요.'); return true; }
        closeSheet(true); ui.recipeFilter = 'fav'; ui.recipeFocus = null; ui.recipeQuery = ''; if (ui.view === 'recipes') render(); else setView('recipes');
        showToast('♥ 즐겨찾는 요리 ' + favs.length + '개예요.');
        return true;
      }
      case 'memo-set': {
        var mi = names.length ? itemsByName(names[0])[0] : null;
        // '계란 메모 지워줘' → 메모 비우기, '계란 메모 바꿔줘'처럼 내용이 없으면 어떻게 말할지 알려 줘요.
        var memoClear = /^(지워|지우|삭제|없애|빼)/.test(String(cmd.memo || ''));
        if (mi && /^(바꿔|바꾸|수정|고쳐)/.test(String(cmd.memo || ''))) { voiceSay('answer', esc(mi.name + ' 메모를 뭐라고 바꿀지 같이 말해 주세요. 예: "' + mi.name + ' 메모 국거리용"')); return true; }
        if (mi && memoClear) {
          if (!mi.memo) { voiceSay('answer', esc(mi.name + '에는 메모가 없어요.')); return true; }
          closeSheet(true);
          commit(function () { state.items = state.items.map(function (x) { return x.id === mi.id ? Object.assign({}, x, { memo: '' }) : x; }); }, { msg: '🎙️ ' + mi.name + ' 메모를 지웠어요.' });
          return true;
        }
        if (!mi || !cmd.memo) { voiceSay('unknown', '예: "두부 메모 국거리용"처럼 말해 주세요.'); return false; }
        closeSheet(true);
        commit(function () {
          state.items = state.items.map(function (x) { return x.id === mi.id ? Object.assign({}, x, { memo: cmd.memo }) : x; });
        }, { msg: '🎙️ ' + mi.name + ' 메모: ' + cmd.memo });
        return true;
      }
      case 'item-dup': {
        // 같은 재료가 두 줄이면 나중에 넣은 줄을 빼고, 한 줄이면 개수를 하나 줄여요.
        var dups = itemsByName(names[0] || '');
        if (!dups.length) { voiceSay('unknown', '냉장고에서 찾지 못했어요.'); return false; }
        closeSheet(true);
        if (dups.length > 1) {
          var last = dups.slice().sort(function (a, b) { return state.items.indexOf(b) - state.items.indexOf(a); })[0];
          commit(function () { state.items = state.items.filter(function (x) { return x.id !== last.id; }); }, { msg: '🎙️ 겹친 ' + last.name + ' 한 줄을 뺐어요.' });
        } else {
          var one = dups[0], nq = Math.max(0, (Number(one.qty) || 1) - 1);
          if (!nq) { voiceSay('unknown', one.name + C.josa(one.name, '은', '는') + ' 하나뿐이에요.'); return false; }
          commit(function () { state.items = state.items.map(function (x) { return x.id === one.id ? Object.assign({}, x, { qty: nq }) : x; }); }, { msg: '🎙️ ' + one.name + C.josa(one.name, '을', '를') + ' ' + nq + one.unit + C.josa(one.unit, '으로', '로') + ' 고쳤어요.' });
        }
        return true;
      }
      case 'rename': {
        var ri = names.length ? itemsByName(names[0])[0] : null;
        if (!ri || !cmd.newName) { voiceSay('unknown', '예: "두부 이름 순두부로 바꿔"처럼 말해 주세요.'); return false; }
        closeSheet(true);
        commit(function () {
          state.items = state.items.map(function (x) { return x.id === ri.id ? Object.assign({}, x, { name: cmd.newName }) : x; });
        }, { msg: '🎙️ ' + ri.name + ' 이름을 ' + cmd.newName + C.josa(cmd.newName, '으로', '로') + ' 바꿨어요.' });
        return true;
      }
      case 'move': {
        var mv = names.map(function (n) {
          // 같은 재료가 냉장·냉동에 나뉘어 있으면 옮길 수 있는 쪽을 골라요('해동'은 냉동실 것).
          var all = itemsToEdit(n);
          return all.filter(function (x) { return cmd.thaw ? x.location === 'freezer' : x.location !== cmd.to; })[0] || all[0];
        }).filter(function (x, i, arr) { return x && arr.indexOf(x) === i; });
        if (!mv.length) { var ms = cmd.missing && cmd.missing[0]; voiceSay('unknown', ms ? esc(ms) + C.josa(ms, '은', '는') + ' 냉장고에 없어요. 지금 넣을까요?' : '옮길 재료를 찾지 못했어요.', ms ? { buttons: [['voice-try', '📥 넣기', ms + (cmd.to === 'pantry' ? ' 실온에' : ' 냉장고에') + ' 넣어 줘']], next: [] } : undefined); return false; }
        var toLabel = cmd.to === 'pantry' ? '실온' : '냉장';
        var stay = mv.filter(function (x) { return x.location === cmd.to; });
        mv = mv.filter(function (x) { return x.location !== cmd.to; });
        if (!mv.length) { var sn = stay.map(function (x) { return x.name; }).join(', '); voiceSay('answer', esc(sn) + C.josa(sn, '은', '는') + ' 이미 ' + toLabel + '에 있어요.', stay.length === 1 && !ui.voiceBatch ? { buttons: [['voice-try', '➕ 새로 산 거예요', stay[0].name + ' 샀어']] } : undefined); return true; }
        var mm = planMoves(mv, cmd, toLabel + '으로 옮겼어');
        if (!mm) return false;
        closeSheet(true);
        commit(function () {
          mm.forEach(function (m) {
            m.change = moveChange(m.x, cmd.to);
          });
          state.items = movedItems(mm);
        }, { msg: '🎙️ ' + movedNames(mm) + C.josa(movedNames(mm), '을', '를') + ' ' + toLabel + '으로 옮겼어요.' + (cmd.to === 'pantry' && mv.some(function (x) { return mustChill(x) && (!x.expiresAt || x.expiresAt > today); }) ? ' 실온에서는 금방 상해서 기한을 오늘로 당겼어요.' : '') + (mv.some(function (x) { return x.location === 'freezer' && x.frozenAt === today && x.thawTo; }) ? ' 기한도 얼리기 전으로 돌렸어요.' : mv.some(function (x) { return x.location === 'freezer'; }) && cmd.to === 'fridge' ? ' 해동한 건 이틀 안에 드세요.' : '') });
        return true;
      }
      case 'freeze': {
        // 이미 얼렸다고 하면('두부 얼렸어') 권하지 않는 재료여도 그대로 적어요.
        var fzOk = cmd.done ? function (x) { return x.location !== 'freezer'; } : canFreeze;
        var fz = names.map(function (n) { return itemsToEdit(n).filter(fzOk)[0]; }).filter(function (x, i, arr) { return x && arr.indexOf(x) === i; });
        if (!fz.length) {
          // 냉장고에 있지만 얼리면 안 되는 재료면 이유를 알려 줘요(캔은 터질 수 있어요).
          var nf = names.map(function (n) { return itemsByName(n).filter(function (x) { return x.location !== 'freezer'; })[0]; }).filter(Boolean)[0];
          if (nf) { voiceSay('answer', '🧊 ' + esc(nf.name) + C.josa(nf.name, '은', '는') + ' 얼리지 않는 게 좋아요.' + (/탄산|맥주|콜라|사이다/.test(nf.name) ? ' 캔·병이 얼면 터질 수 있어요.' : ' 녹이면 맛과 식감이 많이 변해요.'), { buttons: [['voice-try', '🧊 이미 얼렸어요', names.map(function (n) { return n + partSay(cmd.parts ? cmd.parts[n] : cmd.part); }).join(', ') + ' 얼렸어']] }); return true; }
          var fzIn = names.map(function (n) { return itemsByName(n)[0]; }).filter(Boolean)[0];
          if (fzIn) { voiceSay('answer', esc(fzIn.name) + C.josa(fzIn.name, '은', '는') + ' 이미 냉동실에 있어요.'); return true; }
          voiceSay('unknown', names.length ? esc(names.join(', ')) + C.josa(names[names.length - 1], '은', '는') + ' 냉장고에 없어요.' : '얼릴 재료를 찾지 못했어요.', names.length === 1 ? { buttons: [['voice-try', '🧊 냉동실에 넣기', names[0] + ' 냉동실에 넣어 줘']], next: [] } : undefined); return false;
        }
        var fm = planMoves(fz, cmd, '얼렸어');
        if (!fm) return false;
        // 여럿을 말했는데 못 옮긴 것이 있으면 왜 그대로인지 함께 말해요
        var fzHave = function (n) { return itemsByName(n); }, fzOut = names.length < 2 ? [] : names.filter(function (n) { return !itemsToEdit(n).filter(fzOk).length; });
        var fzBad = fzOut.filter(function (n) { return fzHave(n).some(function (x) { return x.location !== 'freezer'; }); }), fzGone = fzOut.filter(function (n) { return !fzHave(n).length; });
        var fzNote = (fzBad.length ? ' ' + fzBad.join(', ') + C.josa(fzBad[fzBad.length - 1], '은', '는') + ' 얼리지 않는 게 좋아서 그대로 뒀어요.' : '') + (fzGone.length ? ' ' + fzGone.join(', ') + C.josa(fzGone[fzGone.length - 1], '은', '는') + ' 냉장고에 없어요.' : '');
        if (fm.length === 1 && !fm[0].use) {
          // '우유 냉동실에 넣었어'는 새로 산 것일 수도 있어서, 되돌리고 새로 넣는 버튼을 같이 보여 줘요
          var fzNew = fm[0].x.name;
          freezeItem(fm[0].x.id, cmd.ask ? [{ label: '새로 산 거예요', run: function () { undoLast(undoStack[undoStack.length - 1]); runVoice(fzNew + ' 사서 냉동실에 넣었어'); } }] : null, fzNote);
          return true;
        }
        fm.forEach(function (m) {
          m.change = moveChange(m.x, 'freezer');
        });
        var fNames = movedNames(fm), fRest = fm.filter(function (m) { return m.use; });
        closeSheet(true);
        commit(function () { state.items = movedItems(fm); }, { msg: '🎙️ ' + fNames + C.josa(fNames, '을', '를') + ' 냉동실로 옮겼어요.' + (fRest.length ? ' ' + fRest.map(function (m) { return m.x.name + ' ' + C.formatQty(C.applyUse(m.x, m.use).item.qty, m.x.unit); }).join(', ') + C.josa(fRest[fRest.length - 1].x.unit || '개', '은', '는') + ' 그대로 뒀어요.' : ' 유통기한도 늦췄어요.') + (fm.some(function (m) { return m.change.expiresAt < today; }) ? ' 이미 지난 기한은 그대로예요. 먹기 전에 꼭 확인하세요.' : '') + fzNote });
        return true;
      }
      case 'price-check': {
        // 묻기만 한 말이라 가계부에는 적지 않아요. 샀으면 버튼으로 적어요.
        var pcN = names[0], pcOne = Math.round(cmd.amount / (cmd.count || 1)), pc = C.comparePrice(pcN, pcOne, state.purchases, D.SYNONYMS);
        var pcBtn = [['voice-try', '🧾 이 값에 샀어요', pcN + (cmd.unit ? ' ' + cmd.count + cmd.unit : '') + ' ' + cmd.amount + '원에 샀어']];
        if (!pc) { voiceSay('answer', '💸 ' + esc(pcN) + ' 산 기록이 없어서 아직 견줄 수 없어요.', { buttons: pcBtn, next: [] }); return true; }
        var pcSay = (pc.at ? '지난번(' + formatDate(pc.at).replace(/\s*\(.\)$/, '') + ')에 ' + (pc.name ? pc.name + C.josa(pc.name, '을', '를') + ' ' : '') + won(pc.base) + '에 샀어요. ' : '보통 ' + won(pc.base) + '쯤 해요. ') +
          (cmd.count > 1 ? '지금은 하나에 ' + won(pcOne) + '꼴이라 ' : '지금 값은 ') + (pc.verdict === 'same' ? '비슷해요.' : won(Math.abs(pc.diff)) + ' ' + (pc.diff > 0 ? '비싸요.' : '싸요.'));
        voiceSay('answer', { dear: '🔺 ', cheap: '👍 ', same: '👌 ' }[pc.verdict] + esc(pcSay) + infoTip(pc.at ? '그때 산 양이 다르면 정확히 견줄 수 없어요.' : '산 기록이 없어서 흔한 값으로 견줬어요. 가게와 때에 따라 달라요.'), { say: pcSay, buttons: pcBtn, next: [] });
        return true;
      }
      case 'price-ask': {
        var priced = names.map(function (n) { return { name: n, price: C.priceGuess(n, state.purchases, D.SYNONYMS), paid: C.paidFor(n, state.purchases, D.SYNONYMS) }; });
        var known = priced.filter(function (x) { return x.price; });
        if (!known.length) { voiceSay('answer', '💸 ' + esc(names.join(', ')) + ' 값은 아직 몰라요.' + infoTip('영수증을 찍거나 “' + esc(names[0] || '두부') + ' 3천 원에 샀어”처럼 말하면 기억해 둘게요.'), { say: '아직 값을 몰라요.' }); return true; }
        // 산 적이 있으면 언제 얼마에 샀는지, 없으면 흔한 값
        var ps = known.map(function (x) {
          var l = x.paid[0], is = x.name + C.josa(x.name, '은', '는') + ' ';
          if (!l) return is + '보통 ' + won(x.price) + '쯤 해요.';
          var kind = C.normalize(l.name) !== C.normalize(x.name);
          return is + (kind ? '' : '마지막으로 ') + formatDate(l.at).replace(/\s*\(.\)$/, '') + '에 ' + (kind ? l.name + C.josa(l.name, '을', '를') + ' ' : '') + won(l.price) + '에 샀어요.' + (x.paid.length > 1 ? ' 평균은 ' + won(x.price) + '쯤이에요.' : '');
        }).join(' ');
        var pTip = known.every(function (x) { return x.paid.length; }) ? '' : infoTip('산 기록이 없는 재료는 흔한 값으로 어림했어요. 가게와 때에 따라 달라요.');
        voiceSay('answer', '💸 ' + esc(ps) + pTip, { say: ps, next: ['이번 달 얼마 썼어', '장보기 뭐 있어'] });
        return true;
      }
      case 'search': {
        var rows = [];
        names.forEach(function (n) { itemsByName(n).forEach(function (x) { if (rows.indexOf(x) < 0) rows.push(x); }); });
        // '찌개 남았어'·'먹다 남은 치킨 있어' → '남은 된장찌개'·'남은 치킨'이 있으면 그걸 보여 줘요.
        if (!rows.length && cmd.put && names[0]) rows = fridgeItems().filter(function (x) { return (x.source === C.LEFTOVER || /^남은\s/.test(x.name)) && (/^(국|탕|찌개|전골)$/.test(names[0]) ? x.name.replace(/\s*남은 것$/, '').slice(-names[0].length) : x.name.replace(/^남은\s+|\s*남은 것$/g, '')) === names[0]; });
        if (!rows.length) {
          var nm = names[0] || '';
          if (cmd.gone) { voiceSay('answer', esc(nm) + C.josa(nm, '은', '는') + ' 냉장고에 적혀 있지 않아서 지울 게 없어요.', { next: [] }); return true; }
          if (cmd.put) {
            var putAs = cmd.put.replace(/까지인 거$/, '까지');  // 개수나 기한도 함께 넣는다는 걸 보여 줘요
            var putQ = (cmd.made ? esc(nm) + C.josa(nm, '을', '를') + ' 냉장고에 넣을까요?' : esc(nm) + C.josa(nm, '은', '는') + ' 냉장고에 없어요. ' + (putAs === nm ? '지금' : '“' + esc(putAs) + '”' + C.josa(putAs, '으로', '로')) + ' 넣을까요?');
            voiceSay('answer', '🍱 ' + putQ, { say: putQ, buttons: [['voice-try', '📥 냉장고에 넣기', cmd.put + ' 냉장고에 넣어 줘'], ['voice-try', '🧊 냉동실에 넣기', cmd.put + ' 냉동실에 넣어 줘']], next: [] });
            return true;
          }
          voiceSay('answer', nm ? esc(nm) + C.josa(nm, '은', '는') + ' 냉장고에 없어요.' : '어떤 재료를 찾을까요?', nm ? { buttons: inShoppingList(nm) ? [] : [['voice-shop', '🛒 장보기에 담기', nm]], next: [nm + ' 샀어'] } : null);  // 없는 재료엔 '얼려줘'·'먹었어' 대신 '샀어'만 이어서
          return true;
        }
        // '계란 몇 개 구워 먹었어'·'우유 조금 얼렸어': 얼마나인지 몰라서 지우거나 옮기지 않고 물어요.
        if (cmd.count) {
          var cx = rows[0], cTo = cmd.to === 'pantry' ? '실온으로' : '냉장실로', cVerb = { eat: '먹었어', waste: '버렸어', freeze: '얼렸어', move: cTo + ' 옮겼어' }[cmd.count], cn = names[0];
          var cQ = cx.name + C.josa(cx.name, '을', '를') + ' 얼마나 ' + { eat: '먹었나요', waste: '버렸나요', freeze: '얼렸나요', move: '옮겼나요' }[cmd.count] + '? 지금 ' + C.formatQty(cx.qty, cx.unit) + ' 있어요.';
          var cOpt = !/^(g|kg|ml|L)$/.test(cx.unit) && Number(cx.qty) > 1 ? [1, 2, 3].filter(function (k) { return k < Number(cx.qty); }).map(function (k) { return k + cx.unit; }) : ['반'];
          voiceSay('answer', '🤔 ' + esc(cQ), { say: cQ, next: [], buttons: cOpt.map(function (o) { return ['voice-try', o, cn + ' ' + o + ' ' + cVerb]; }).concat([['voice-try', '전부', cn + (cmd.count === 'move' ? ' ' : ' 다 ') + cVerb]]) });
          return true;
        }
        var say = rows.slice(0, 3).map(function (x) {
          var left = C.daysLeft(x, today);
          return x.name + C.josa(x.name, '은', '는') + ' ' + D.locationLabel(x.location) + '에 ' + C.formatQty(x.qty, x.unit) + ' 있어요' +
            (left === null ? '.' : left < 0 ? ', 기한이 ' + (-left) + '일 지났어요.' : left === 0 ? ', 오늘까지예요.' : ', ' + C.daysText(left) + ' 남았어요.');
        }).join(' ');
        // 한 줄 대답: 몇 개(같은 단위면 합계), 언제까지(가장 빠른 기한)
        var srcT = String(cmd.text || '');
        var nm0 = rows[0].name, head = '';
        var sameUnit = rows.every(function (x) { return x.unit === rows[0].unit; });
        var withDate = rows.filter(function (x) { return x.expiresAt; }).sort(function (a2, b2) { return a2.expiresAt < b2.expiresAt ? -1 : 1; });
        if (/(언제|기한|며칠|몇\s*일|까지)/.test(srcT) && withDate.length) {
          var e0 = withDate[0], l0 = C.daysLeft(e0, today);
          head = (rows.length > 1 ? '제일 빠른 ' + e0.name + C.josa(e0.name, '은', '는') : e0.name + C.josa(e0.name, '은', '는')) + ' ' +
            (l0 < 0 ? formatDate(e0.expiresAt) + '까지였어요. ' + (-l0) + '일 지났어요.' : l0 === 0 ? '오늘까지예요.' : l0 === 1 ? '내일(' + formatDate(e0.expiresAt) + ')까지예요.' : formatDate(e0.expiresAt) + '까지예요. ' + C.daysText(l0) + ' 남았어요.');
        } else if (/(몇|얼마|많이)/.test(srcT) && sameUnit) {
          var tot = rows.reduce(function (sum, x) { return sum + (Number(x.qty) || 0); }, 0);
          head = nm0 + C.josa(nm0, '은', '는') + ' ' + (rows.length > 1 ? '모두 ' : '') + C.formatQty(tot, rows[0].unit) + ' 있어요.';
        } else {
          // 단위가 달라 합칠 수 없으면(1팩·1개) 몇 묶음인지, 기한 지난 게 있으면 같이 알려 줘요.
          var expN = rows.filter(function (x) { var l = C.daysLeft(x, today); return l !== null && l < 0; }).length;
          head = rows.length > 1 ? nm0 + C.josa(nm0, '은', '는') + ' ' + rows.length + '개 있어요.' + (expN ? ' ' + (expN === rows.length ? '모두' : expN + '개는') + ' 기한이 지났어요.' : '') :
            nm0 + C.josa(nm0, '은', '는') + ' ' + C.formatQty(rows[0].qty, rows[0].unit) + ' 있어요.';
        }
        if (head && /(언제|기한|며칠|몇|얼마|많이|까지)/.test(srcT)) say = head;
        // 재료를 여럿 물으면('시금치랑 애호박 있어?') 재료마다 한 마디씩, 없는 건 없다고 말해요.
        var askedNames = names.filter(function (n, i) { return n && names.indexOf(n) === i; });
        if (askedNames.length > 1) {
          var partsS = [], missS = [];
          askedNames.forEach(function (n) {
            var g = itemsByName(n);
            if (!g.length) { missS.push(n); return; }
            var gSame = g.every(function (x) { return x.unit === g[0].unit; });
            var gTot = g.reduce(function (sum, x) { return sum + (Number(x.qty) || 0); }, 0);
            partsS.push(g[0].name + ' ' + (gSame ? C.formatQty(gTot, g[0].unit) : g.length + '개'));
          });
          head = (partsS.length ? partsS.join(', ') + ' 있어요.' : '') + (missS.length ? (partsS.length ? ' ' : '') + missS.join(', ') + C.josa(missS[missS.length - 1], '은', '는') + ' 없어요.' : '');
          say = head;
        }
        // '두부 냉동실에 있어': 자리를 말했으면 맞는지부터 답하고, 다르면 옮겨 적는 버튼을 드려요
        var inPl = askedNames.length === 1 && C.saidPlace(srcT), placeBtn = null;
        if (inPl) {
          var PLN = { freezer: '냉동실', fridge: '냉장실', pantry: '실온' }, atPl = rows.filter(function (x) { return x.location === inPl; });
          if (atPl.length) { rows = atPl; head = '네, ' + nm0 + C.josa(nm0, '은', '는') + ' ' + PLN[inPl] + '에 있어요.'; }
          else {
            var pls = rows.map(function (x) { return PLN[x.location]; }).filter(function (p, i, arr) { return p && arr.indexOf(p) === i; });
            head = nm0 + C.josa(nm0, '은', '는') + ' ' + PLN[inPl] + C.josa(PLN[inPl], '이', '가') + ' 아니라 ' + pls.join('·') + '에 적혀 있어요.';
            if (rows.length === 1) placeBtn = [['voice-try', (inPl === 'freezer' ? '🧊 ' : inPl === 'fridge' ? '❄️ ' : '🧺 ') + PLN[inPl] + '에 있어요', rows[0].name + ' ' + PLN[inPl] + (inPl === 'pantry' ? '으로' : '로') + ' 옮겼어']];
          }
          say = head;
        }
        voiceSay('answer', '<p class="voice-head">' + esc(head) + '</p><ul class="voice-items">' + rows.slice(0, 6).map(function (x) {
          var left = C.daysLeft(x, today);
          return '<li>' + itemPic(x) + ' ' + esc(x.name) + ' <span class="hint">' + esc(D.locationLabel(x.location) + ' · ' + C.formatQty(x.qty, x.unit)) + '</span>' +
            (left !== null ? ' <strong class="' + (left < 0 ? 'bad' : left <= 2 ? 'warn' : '') + '">' + esc(C.dday(left)) + '</strong>' : '') + '</li>';
        }).join('') + '</ul>', placeBtn ? { say: say, buttons: placeBtn, next: [] } : { say: say });
        return true;
      }
      case 'shop-add': {
        // 냉장고에 넣을 때처럼, 이상한 이름은 장보기에도 담지 않아요
        var oddShop = C.goodsLines(names, voiceCtx());
        if (oddShop) {
          if (!oddShop.lines.length) { voiceSay('unknown', '무엇을 살지 못 알아들었어요.'); return false; }
          names = oddShop.lines;
          cmd = Object.assign({}, cmd, { names: names });
        }
        // 이미 있는 줄에 양이 없고 이번에 양을 말했으면('당근 3개') 그 줄에 양만 적어 줘요.
        var fill = names.map(function (n) {
          n = String(n).trim(); var b = shopBase(n);
          if (b === n) return null;
          var line = state.shopping.filter(function (x) { return !x.done && shopBase(x.name) === x.name && C.canonical(x.name, D.SYNONYMS) === C.canonical(b, D.SYNONYMS); })[0];
          return line ? { id: line.id, name: line.name + n.slice(b.length) } : null;
        }).filter(Boolean);
        if (fill.length && fill.length === names.length) {
          closeSheet(true);
          commit(function () { state.shopping = state.shopping.map(function (x) { var f = fill.filter(function (y) { return y.id === x.id; })[0]; return f ? Object.assign({}, x, { name: f.name }) : x; }); },
            { msg: '🎙️ 장보기: ' + fill.map(function (f) { return f.name; }).join(', ') + C.josa(fill[fill.length - 1].name, '으로', '로') + ' 적었어요.' });
          return true;
        }
        var add = names.map(function (n) { return String(n).trim(); }).filter(function (n) { return n && !inShoppingList(n); });
        if (!add.length) { voiceSay('answer', names.length ? esc(names.join(', ')) + C.josa(names[names.length - 1], '은', '는') + ' 이미 장보기 목록에 있어요.' : '무엇을 담을까요? 예: "장보기에 대파 추가"'); return names.length > 0; }
        closeSheet(true);
        // '고추장 없어'인데 냉장고엔 아직 고추장이 남아 있으면: 토스트에 '냉장고 고추장 다 먹음' 버튼
        var leftIn = cmd.low || add.length !== 1 ? [] : state.items.filter(function (it) { return C.canonical(it.name, D.SYNONYMS) === C.canonical(shopBase(add[0]) || add[0], D.SYNONYMS); });
        var leftAct = leftIn.length === 1 ? [{ label: '냉장고 ' + leftIn[0].name + ' 다 먹음', run: function () { finishItem(leftIn[0].id, 'consumed'); } }] : [];
        var bkA = add.length === 1 && broadOf({ name: add[0] });
        if (bkA) leftAct = [{ label: '무엇을 살지 고르기', run: function () { var l = state.shopping.filter(function (x) { return !x.done && x.name === add[0].slice(0, 40); })[0]; setView('shopping'); openBroad(bkA, l ? l.id : ''); } }];
        commit(function () {
          add.slice().reverse().forEach(function (n) { state.shopping.unshift({ id: C.uid(), name: n.slice(0, 40), done: false, addedAt: Date.now() }); });
        }, { extra: leftAct, msg: '🎙️ 장보기에 ' + add.join(', ') + C.josa(add[add.length - 1], '을', '를') + ' 담았어요.' + (cmd.low ? ' 냉장고에는 그대로 둘게요. 다 먹으면 "다 먹었어"라고 말해 주세요.' : '') });
        return true;
      }
      case 'shop-qty': {
        // 장보기 줄은 이름에 양을 함께 적어요('대파 2단'). 양만 바꾸고 이름은 그대로 둬요.
        var sk = C.canonical(names[0] || '', D.SYNONYMS);
        var sq = state.shopping.filter(function (x) { return !x.done && C.canonical(shopBase(x.name), D.SYNONYMS) === sk; })[0];
        if (!sq) { voiceSay('unknown', '장보기 목록에서 찾지 못했어요.'); return false; }
        var base = shopBase(sq.name) || names[0];
        var nn = base + ' ' + cmd.qtyText;
        closeSheet(true); setView('shopping');
        commit(function () { state.shopping = state.shopping.map(function (x) { return x.id === sq.id ? Object.assign({}, x, { name: nn }) : x; }); },
          { msg: '🎙️ 장보기: ' + nn + C.josa(cmd.qtyText, '으로', '로') + ' 고쳤어요.' });
        return true;
      }
      case 'shop-remove': case 'shop-done': {
        var keys = names.map(function (n) { return C.canonical(n, D.SYNONYMS); });
        var hit = state.shopping.filter(function (sh) { return !sh.done && (keys.indexOf(C.canonical(sh.name, D.SYNONYMS)) >= 0 || keys.indexOf(C.canonical(shopBase(sh.name), D.SYNONYMS)) >= 0); });
        if (!hit.length && cmd.intent === 'shop-remove' && names.length) { var nl = names.join(', '); voiceSay('answer', '🛒 ' + esc(nl) + C.josa(nl, '은', '는') + ' 장보기 목록에 없어요.', { say: nl + C.josa(nl, '은', '는') + ' 장보기 목록에 없어요.', next: ['장보기 목록 보여 줘'] }); return true; }
        if (!hit.length) { voiceSay('unknown', '장보기 목록에서 찾지 못했어요.'); return false; }
        closeSheet(true);
        commit(function () {
          var ids = hit.map(function (x) { return x.id; });
          if (cmd.intent === 'shop-remove') state.shopping = state.shopping.filter(function (x) { return ids.indexOf(x.id) < 0; });
          else state.shopping = state.shopping.map(function (x) { return ids.indexOf(x.id) >= 0 ? Object.assign({}, x, { done: true }, cmd.as && hit.length === 1 ? { name: cmd.as } : {}) : x; });
        }, { msg: '🎙️ ' + hit.map(function (x) { return x.name; }).join(', ') + (cmd.intent === 'shop-remove' ? C.josa(hit[hit.length - 1].name, '을', '를') + ' 장보기에서 뺐어요.' : C.josa(hit[hit.length - 1].name, '을', '를') + ' 샀다고 표시했어요.') });
        return true;
      }
      case 'today-ask': {
        var tdD = new Date(today + 'T00:00:00');
        var tdSay = '오늘은 ' + (tdD.getMonth() + 1) + '월 ' + tdD.getDate() + '일 ' + '일월화수목금토'.charAt(tdD.getDay()) + '요일이에요.';
        var tdSoon = state.items.filter(function (it) { return C.daysLeft(it, today) === 0; }).length;
        voiceSay('answer', '📅 ' + tdSay + (tdSoon ? ' 오늘까지인 재료가 ' + tdSoon + '개 있어요.' : ''), { say: tdSay });
        return true;
      }
      case 'shop-swap': {
        var swKey = C.canonical(cmd.from, D.SYNONYMS);
        var swHit = state.shopping.filter(function (sh) { return !sh.done && (C.canonical(sh.name, D.SYNONYMS) === swKey || C.canonical(shopBase(sh.name), D.SYNONYMS) === swKey); })[0];
        if (!swHit) { voiceSay('unknown', '장보기 목록에서 ' + esc(cmd.from) + C.josa(cmd.from, '을', '를') + ' 찾지 못했어요.'); return false; }
        closeSheet(true);
        commit(function () {
          state.shopping = state.shopping.map(function (x) { return x.id === swHit.id ? Object.assign({}, x, { name: cmd.to }) : x; });
        }, { msg: '🛒 ' + swHit.name + ' 대신 ' + cmd.to + C.josa(cmd.to, '을', '를') + ' 담았어요.' });
        return true;
      }
      case 'opened-list': {
        var ol = fridgeItems().filter(function (x) { return x.openedAt; }).sort(function (a, b) { return String(a.openedAt).localeCompare(String(b.openedAt)); });
        if (!ol.length) { voiceSay('answer', '뜯어 둔 재료가 없어요. 뜯으면 "우유 뜯었어"라고 말해 주세요.', { buttons: [['voice-try', '우유 뜯었어', '우유 뜯었어']] }); return true; }
        var olTxt = ol.map(function (x) { var ago = -C.daysLeft({ expiresAt: x.openedAt }, today); return x.name + '(' + (ago <= 0 ? '오늘' : ago + '일 전') + ' ' + openWord(x.name) + ')'; }).join(', ');
        voiceSay('answer', '<p class="voice-head">🫙 뜯어 둔 재료 ' + ol.length + '가지</p><p>' + esc(olTxt) + '</p>', { say: '뜯어 둔 재료는 ' + olTxt + '예요.', buttons: ol.slice(0, 3).map(function (x) { return ['voice-try', '😋 ' + x.name + ' 다 먹음', x.name + ' 다 먹었어']; }) });
        return true;
      }
      case 'same-lots': case 'name-tidy': {
        var tidyN = cmd.intent === 'same-lots' ? sameLots().length : wrongNames().length;
        if (!tidyN) { voiceSay('answer', cmd.intent === 'same-lots' ? '두 줄로 나뉜 같은 재료가 없어요. 자리나 기한이 다르면 따로 둬요.' : '정리할 이름이 없어요. 하나만 바꾸려면 “두부 이름 순두부로 바꿔”처럼 말해 주세요.'); return true; }
        closeSheet(true);
        ACTIONS[cmd.intent === 'same-lots' ? 'samelot-open' : 'namefix-open']();
        return true;
      }
      case 'either-ask': {
        var ehQ = '🛒 ' + esc(names[0]) + C.josa(names[0], '과', '와') + ' ' + esc(names[1]) + ' 중에 무엇을 적을까요?';
        voiceSay('answer', ehQ, {
          buttons: names.concat([names.join('랑 ')]).map(function (n, i) { return ['voice-try', i === 2 ? '둘 다' : n, n + ' 장보기에 넣어 줘']; }),
          say: names[0] + C.josa(names[0], '과', '와') + ' ' + names[1] + ' 중에 무엇을 적을까요?'
        });
        return true;
      }
      case 'move-ask': {
        var maN = names[0], maAll = itemsByName(maN);
        if (!maAll.length) { voiceSay('answer', esc(maN) + C.josa(maN, '은', '는') + ' 냉장고에 없어요.'); return true; }
        var maAt = maAll.length === 1 ? maAll[0].location : '';
        voiceSay('answer', '📦 ' + esc(maN) + C.josa(maN, '을', '를') + ' 어디로 옮길까요?', {
          buttons: [['fridge', '🧊 냉장실', '냉장실로'], ['freezer', '❄️ 냉동실', '냉동실로'], ['pantry', '🧺 실온', '실온으로']]
            .filter(function (x) { return x[0] !== maAt; }).map(function (x) { return ['voice-try', x[1], maN + ' ' + x[2] + ' 옮겨 줘']; }),
          say: maN + C.josa(maN, '을', '를') + ' 어디로 옮길까요?'
        });
        return true;
      }
      case 'not-come': {
        var ncN = names.join(', '), ncM = cmd.later && ncN ? '알겠어요. 아직 넣지 않았어요. ' + ncN + C.josa(ncN, '을', '를') + ' 넣고 나서 말해 주세요.' : ncN ? '알겠어요. ' + ncN + C.josa(ncN, '은', '는') + ' 넣지 않을게요. 오면 말해 주세요.' : '알겠어요. 오면 무엇이 왔는지 말해 주세요.';
        voiceSay('answer', '📦 ' + esc(ncM), { say: ncM, buttons: ncN ? [['voice-try', cmd.later ? '✅ 지금 넣었어요' : '✅ 지금 왔어요', ncN + ' 샀어'], ['voice-try', '🛒 장보기에 담기', ncN + ' 장보기에 넣어줘']] : [] });
        return true;
      }
      case 'frozen-ask': {
        var iceN = names[0], ice = itemsByName(iceN).filter(function (x) { return x.location === 'freezer' && x.frozenAt; }).sort(function (a, b) { return a.frozenAt.localeCompare(b.frozenAt); })[0];
        // 얼린 날을 모르면(냉동실에 바로 넣었거나 예전에 얼린 것) 산 날로 답해요
        if (!ice) return doVoice({ intent: 'record-ask', kind: 'buy', q: 'when', name: iceN, names: [iceN], span: null, text: cmd.text });
        var iceD = C.daysBetween(ice.frozenAt, today), iceM = ice.name + C.josa(ice.name, '은', '는') + ' ' + C.nearDate(ice.frozenAt, today) + '에 얼렸어요. ' + (iceD <= 0 ? '오늘이에요.' : iceD + '일 됐어요.');
        voiceSay('answer', '🧊 ' + esc(iceM), { say: iceM });
        return true;
      }
      case 'opened-ask': {
        var oaN = names[0], oaAll = itemsByName(oaN), oa = oaAll.filter(function (x) { return x.openedAt; }).sort(function (a, b) { return String(b.openedAt).localeCompare(String(a.openedAt)); })[0];
        if (!oaAll.length) { voiceSay('answer', esc(oaN) + C.josa(oaN, '은', '는') + ' 냉장고에 없어요.'); return true; }
        if (!oa) { voiceSay('answer', '📦 ' + esc(oaN) + C.josa(oaN, '은', '는') + ' 뜯은 날을 적지 않았어요.', { buttons: [['voice-try', '✂️ 오늘 뜯었어요', oaN + ' 오늘 뜯었어']], say: oaN + ' 뜯은 날을 적지 않았어요.' }); return true; }
        var oaD = C.daysBetween(oa.openedAt, today), oaM = oaN + C.josa(oaN, '은', '는') + ' ' + formatDate(oa.openedAt) + '에 뜯었어요. ' + (oaD <= 0 ? '오늘이에요.' : oaD + '일 됐어요.');
        voiceSay('answer', '📦 ' + esc(oaM), { say: oaM });
        return true;
      }
      case 'opened': {
        // 뜯는 건 보통 새것: 아직 안 뜯었고 기한이 남은 것 중 기한이 가장 빠른 것
        var opRank = function (x) { return (x.openedAt ? 2 : 0) + (x.expiresAt && x.expiresAt < today ? 1 : 0); };
        var op = itemsByName((cmd.names || [])[0] || '').slice().sort(function (a, b) { return opRank(a) - opRank(b) || String(a.expiresAt || '9').localeCompare(String(b.expiresAt || '9')); })[0];
        if (!op) { voiceSay('unknown', '냉장고에서 찾지 못했어요.'); return false; }
        if (cmd.future) { voiceSay('answer', '📅 ' + esc(cmd.future) + C.josa(cmd.future, '은', '는') + ' 아직 오지 않은 날이에요. 뜯은 날을 다시 말해 주세요.', { say: '뜯은 날을 다시 말해 주세요.' }); return true; }
        if (cmd.vague) {
          voiceSay('answer', '🫙 ' + esc(op.name) + C.josa(op.name, '을', '를') + ' 며칠에 뜯었나요?' + infoTip('뜯은 날부터 기한을 다시 세서 날짜가 필요해요. "' + op.name + ' 12월 25일에 뜯었어"처럼 말해도 돼요.', '뜯은 날 안내'), {
            say: op.name + C.josa(op.name, '을', '를') + ' 며칠에 뜯었나요?',
            buttons: [3, 7, 10].map(function (n) { return ['voice-try', n + '일 전', op.name + ' ' + n + '일 전에 뜯었어']; })
          });
          return true;
        }
        if (cmd.undo) {
          var ou = itemsByName(cmd.names[0]).filter(function (x) { return x.openedAt; })[0];
          if (!ou) { voiceSay('answer', '👌 ' + esc(op.name) + C.josa(op.name, '은', '는') + ' 안 뜯은 걸로 되어 있어요.'); return true; }
          closeSheet(true);
          commit(function () { state.items = state.items.map(function (x) { return x.id === ou.id ? Object.assign({}, x, { openedAt: '' }) : x; }); }, { msg: '🎙️ ' + ou.name + ' 뜯은 날을 지웠어요. 기한은 그대로예요.' });
          return true;
        }
        closeSheet(true);
        markOpened(op, cmd.date, cmd.cut ? cmd.count : C.openedCount(cmd.text, op.qty), !!cmd.cut);
        return true;
      }
      case 'swapped': {
        // 바꿔 온 건 보통 기한이 지났거나 가장 가까운 것
        var sw = itemsByName(names[0] || '')[0];
        if (!sw) { voiceSay('unknown', '냉장고에서 찾지 못했어요.'); return false; }
        var swP = C.itemPreset(sw.name, D.PRESETS, sw), swRows = C.swapLot(sw, cmd.count, swP ? C.presetShelfDays(swP, sw.location, sw.name) : null, today, C.uid());
        var swNew = swRows[swRows.length - 1], swN = swRows.length > 1 ? ' ' + cmd.count + sw.unit : '';
        closeSheet(true);
        commit(function () {
          state.items = state.items.reduce(function (all, x) { return all.concat(x.id === sw.id ? swRows : [x]); }, []);
        }, { msg: '🎙️ ' + sw.name + swN + C.josa(swN || sw.name, '을', '를') + ' 새것으로 바꿨어요.' + (swNew.expiresAt ? ' 기한은 ' + formatDate(swNew.expiresAt) + '쯤이에요.' : ' 기한을 말해 주세요.') });
        return true;
      }
      case 'left-out': {
        // 냉장·냉동 재료는 실온에 두 시간을 넘기면 상하기 쉬워요. 시간을 모르면 기준만 알려 줘요.
        var loN = names[0], loIt = itemsByName(loN)[0], loP = C.itemPreset(loN, D.PRESETS, loIt || undefined);
        if (loP && loP.location === 'pantry' && !(loIt && loIt.openedAt)) { voiceSay('answer', '👌 ' + esc(loN) + C.josa(loN, '은', '는') + ' 실온에 두어도 되는 재료예요. 자른 것이면 냉장고에 넣어 주세요.'); return true; }
        var loMsg = cmd.hours == null ? '두 시간이 넘었으면 먹지 않는 게 좋아요. 그 전이면 바로 냉장고에 넣어 주세요.' : cmd.hours > 2 ? '너무 오래 나와 있었어요. 먹지 않는 게 좋아요.' : '두 시간까지는 괜찮아요. 바로 냉장고에 넣고 빨리 드세요.';
        voiceSay('answer', (cmd.hours > 2 ? '⚠️ ' : '🌡️ ') + esc(loMsg) + infoTip('냉장·냉동 재료를 실온에 둘 때 흔히 쓰는 기준이에요. 한여름처럼 더우면 한 시간만 지나도 위험해요. 냄새가 멀쩡해도 상했을 수 있어요.'), {
          say: loMsg, buttons: loIt ? (cmd.hours == null || cmd.hours > 2 ? [['voice-try', '🗑️ 버렸어요', loIt.name + ' 버렸어']] : []).concat(cmd.hours > 2 ? [] : [['voice-try', '🍳 바로 쓸 요리', loIt.name + C.josa(loIt.name, '으로', '로') + ' 뭐 해 먹지']]) : []
        });
        return true;
      }
      case 'frozen-set': {
        var fs0 = itemsToEdit(names[0]), fs1 = fs0.filter(function (x) { return x.location === 'freezer'; })[0], fsD = formatDate(cmd.date), fsN = names[0];
        if (!fs0.length) { voiceSay('unknown', '냉장고에서 찾지 못했어요.'); return false; }
        // 냉동실에 없으면 옮길지 먼저 물어요
        if (!fs1) { voiceSay('answer', esc(fsN) + C.josa(fsN, '은', '는') + ' 냉동실에 없어요. 그날 얼린 것으로 옮길까요?', { buttons: [['voice-try', '🧊 냉동실로 옮기기', Number(cmd.date.slice(5, 7)) + '월 ' + Number(cmd.date.slice(8)) + '일에 ' + fsN + ' 얼렸어']] }); return true; }
        closeSheet(true);
        commit(function () { state.items = state.items.map(function (x) { return x.id === fs1.id ? Object.assign({}, x, { frozenAt: cmd.date }) : x; }); },
          { msg: '🎙️ ' + fs1.name + ' 얼린 날을 ' + fsD + C.josa(fsD, '으로', '로') + ' 적었어요.', extra: expFrom(fs1, cmd.date) });
        return true;
      }
      case 'bought-set': {
        var bs = names.map(function (n) { return itemsToEdit(n)[0]; }).filter(Boolean);
        if (!bs.length) { voiceSay('unknown', '냉장고에서 찾지 못했어요.'); return false; }
        closeSheet(true);
        commit(function () { state.items = state.items.map(function (x) { return bs.indexOf(x) >= 0 ? Object.assign({}, x, { boughtAt: cmd.date }) : x; }); },
          { msg: '🎙️ ' + bs.map(function (x) { return x.name; }).join(', ') + ' 산 날을 ' + formatDate(cmd.date) + C.josa(formatDate(cmd.date), '으로', '로') + ' 적었어요.', extra: bs.length === 1 && bs[0].location !== 'freezer' ? expFrom(bs[0], cmd.date) : [] });
        return true;
      }
      case 'gone-ask': {
        // 집에 있으면 어디 있는지, 없으면 언제 먹거나 버렸다고 적었는지 알려 줘요
        if (itemsByName(names[0]).length) return doVoice({ intent: 'search', names: names, text: cmd.text });
        var gaKey = C.canonical(names[0], D.SYNONYMS), gaLast = state.history.filter(function (h) { return C.canonical(h.name, D.SYNONYMS) === gaKey && /^(?:consumed|wasted)$/.test(h.action); })
          .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)) || (b.ts || 0) - (a.ts || 0); })[0];
        var gaN = names[0] + C.josa(names[0], '은', '는') + ' ', gaList = inShoppingList(names[0]);
        var gaMsg = gaLast ? gaN + (gaLast.at === today ? '오늘' : gaLast.at === C.addDays(today, -1) ? '어제' : C.nearDate(gaLast.at, today) + '에') + (gaLast.action === 'wasted' ? ' 버렸다고' : ' 다 먹었다고') + ' 적혀 있어요.' : gaN + '냉장고에 없고, 먹거나 버린 기록도 없어요.';
        voiceSay('answer', (gaLast ? (gaLast.action === 'wasted' ? '🗑️ ' : '😋 ') : '🔎 ') + esc(gaMsg) + (gaLast ? infoTip('누가 적었는지는 남지 않아요. 언제 적었는지만 알 수 있어요.') : '') + (gaList ? '<p class="hint">장보기 목록에 있어요.</p>' : ''), {
          say: gaMsg, buttons: (gaList ? [] : [['voice-try', '🛒 장보기에 담기', names[0] + ' 사야 해']]).concat(gaLast ? [['voice-nav', '기록 보기', 'stats']] : [])
        });
        return true;
      }
      case 'date-list': {
        var dlAll = state.items.filter(function (x) { return !x.expiresAt; }), dlN = dlAll.slice(0, 8).map(function (x) { return x.name; }).join(', ') + (dlAll.length > 8 ? ' 외 ' + (dlAll.length - 8) + '개' : '');
        voiceSay('answer', dlAll.length ? '<p class="voice-head">📅 기한 없는 재료 ' + dlAll.length + '개</p><p>' + esc(dlN) + '</p>' : '✓ 재료마다 기한이 다 적혀 있어요.', {
          say: dlAll.length ? '기한 없는 재료는 ' + dlN + '예요.' : '재료마다 기한이 다 적혀 있어요.',
          buttons: dlAll.slice(0, 3).map(function (x) { return ['voice-date-edit', '✏️ ' + x.name, x.id]; })
        });
        return true;
      }
      case 'date-ask': {
        // 바로 바꾸지 않고, 보통 보관하는 날로 짚어 준 뒤 고르게 해요
        var da = itemsToEdit(names[0])[0], daP = da && C.itemPreset(da.name, D.PRESETS, da);
        if (!da) { voiceSay('unknown', '냉장고에서 찾지 못했어요.'); return false; }
        var daN = daP ? C.presetShelfDays(daP, da.location, da.name) : 0, daTo = daN ? C.addDays(cmd.made || da.boughtAt || today, daN) : '';
        var daNow = da.expiresAt ? '지금 기한은 ' + formatDate(da.expiresAt) + '이에요.' : '지금은 기한 없이 적혀 있어요.';
        var daWhy = daTo ? (cmd.made ? '만든 날' : '산 날') + '부터 보통 ' + C.keepText(daN) + ' 보관해요.' : '';
        voiceSay('answer', '<p class="voice-head">📅 ' + esc(da.name) + '</p><p>' + esc(daNow) + '</p>' + (daWhy ? '<p class="hint">' + esc(daWhy) + '</p>' : ''), {
          say: da.name + '. ' + daNow + ' ' + daWhy,
          buttons: (daTo && daTo !== da.expiresAt && (cmd.made || daTo >= today) ? [['voice-set-date', formatDate(daTo) + '까지로', da.id + '|' + daTo]] : []).concat(da.expiresAt && !cmd.made ? [['voice-set-date', '기한 지우기', da.id + '|']] : [], [['voice-date-edit', '✏️ 직접 고르기', da.id]])
        });
        return true;
      }
      case 'item-open': {
        var io = itemsByName((cmd.names || [])[0] || '')[0];
        if (!io) { voiceSay('unknown', '냉장고에서 찾지 못했어요.'); return false; }
        closeSheet(true); openItemSheet(io.id, { edit: !!cmd.edit || /고치|고칠|수정|바꾸|바꿀|편집/.test(cmd.text || '') });
        if (cmd.edit && ui.sheet) { ui.sheet.moreOpen = true; renderSheet(); }
        return true;
      }
      case 'date-bad': voiceSay('unknown', '📅 ' + esc(cmd.said) + '은 달력에 없는 날이에요. 날짜를 다시 말해 주세요. 아직 아무것도 바꾸지 않았어요.'); return false;
      case 'except-ask': {
        var kept = [];
        names.forEach(function (n) { kept = kept.concat(itemsByName(n)); });
        var catOf = function (x) { var cp = C.itemPreset(x.name, D.PRESETS, x); return x.category || (cp && cp.category) || ''; };
        var inGroup = state.items.filter(function (x) { return (!cmd.loc || x.location === cmd.loc) && (!cmd.cat || catOf(x) === cmd.cat); });
        var others = inGroup.filter(function (x) { return kept.indexOf(x) < 0 && (cmd.act === 'freeze' ? (cmd.done ? x.location !== 'freezer' : canFreeze(x)) : cmd.act === 'move' ? x.location !== cmd.to && (cmd.done || cmd.to !== 'pantry' || !mustChill(x)) : true); });
        var kn = names.join(', '), oNames = others.map(function (x) { return x.name; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
        var where = (cmd.loc ? locLabels()[cmd.loc] + ' ' : '') + (cmd.catWord || '');
        if (!inGroup.length) { voiceSay('answer', '냉장고에 적힌 ' + esc(where.trim() || '') + ' 재료가 없어요.'); return true; }
        if (!oNames.length) { voiceSay('answer', esc(where.trim() ? where.trim() + ' 중에 ' : '') + (kn ? esc(kn) + ' 말고 ' : '') + (cmd.act === 'freeze' ? '얼릴' : cmd.act === 'move' ? '옮길' : '다른') + ' 재료가 없어요.'); return true; }
        var ids = ':' + others.map(function (x) { return x.id; }).join(','), cnt = oNames.length + '가지를 ';
        var lead = kn ? kn + C.josa(kn, '은', '는') + ' 그대로 두고 ' + (where ? where.trim() + ' ' : '나머지 ') : where ? where.trim() + ' ' : '';
        var toW = cmd.to === 'pantry' ? '실온' : '냉장';
        var exQ = lead + cnt + (cmd.act === 'freeze' ? (cmd.done ? '얼린 걸로 적을까요?' : '얼릴까요?') : cmd.act === 'move' ? toW + '으로 옮길까요?' : cmd.act === 'both' ? '정리할까요? 어떻게 했는지 골라 주세요.' : (cmd.act === 'waste' ? '버린' : '다 먹은') + ' 걸로 적을까요?');
        var exB = cmd.act === 'freeze' ? [['voice-group', '🧊 네, 얼려요', 'freezer' + ids]] : cmd.act === 'move' ? [['voice-group', '📦 네, 옮겨요', cmd.to + ids]] : [];
        if (/^(eat|both)$/.test(cmd.act)) exB.push(['voice-group', cmd.act === 'both' ? '😋 다 먹었어요' : '😋 네, 먹었어요', 'consumed' + ids]);
        if (/^(waste|both)$/.test(cmd.act)) exB.push(['voice-group', cmd.act === 'both' ? '🗑️ 버렸어요' : '🗑️ 네, 버렸어요', 'wasted' + ids]);
        voiceSay('answer', (cmd.act === 'freeze' ? '🧊 ' : '') + esc(exQ) + '<br><small>' + esc(oNames.join(', ')) + '</small>', { buttons: exB, say: exQ });
        return true;
      }
      case 'item-remove': {
        var ir = itemsByName((cmd.names || [])[0] || '')[0];
        if (!ir) { voiceSay('unknown', '냉장고에서 찾지 못했어요.'); return false; }
        // '사과랑 두부 환불했어': 둘을 한 번에
        var irs = names.length > 1 ? names.map(function (n) { return itemsByName(n)[0]; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }) : [];
        if (irs.length > 1) {
          var irW = irs.map(function (x) { return x.name; }).join(', '), irI = ':' + irs.map(function (x) { return x.id; }).join(',');
          voiceSay('answer', esc(irW) + C.josa(irW, '을', '를') + ' 어떻게 뺄까요?', {
            buttons: [['voice-group', '😋 다 먹음', 'consumed' + irI], ['voice-group', '🗑️ 버림', 'wasted' + irI], ['voice-group', '✕ 그냥 지우기', 'delete' + irI]],
            say: irW + C.josa(irW, '을', '를') + ' 먹었어요, 버렸어요?' });
          return true;
        }
        voiceSay('answer', esc(ir.name) + C.josa(ir.name, '을', '를') + ' 어떻게 뺄까요?', {
          buttons: [['voice-item-do', '😋 다 먹음', 'consumed:' + ir.id], ['voice-item-do', '🗑️ 버림', 'wasted:' + ir.id], ['voice-item-do', '✕ 그냥 지우기', 'delete:' + ir.id]],
          say: ir.name + C.josa(ir.name, '을', '를') + ' 먹었어요, 버렸어요?' });
        return true;
      }
      case 'shop-done-all': {
        // '대파 빼고 다 샀어'면 말한 것만 남겨요.
        var keepN = (cmd.except || []).map(function (n) { return C.normalize(n); });
        var isKept = function (x) { return keepN.some(function (k) { return C.normalize(x.name).indexOf(k) === 0; }); };
        var left = state.shopping.filter(function (x) { return !x.done && !isKept(x); });
        if (!left.length) { voiceSay('answer', '🛒 장보기 목록에 남은 게 없어요.'); return true; }
        closeSheet(true); setView('shopping');
        commit(function () { state.shopping = state.shopping.map(function (x) { return isKept(x) ? x : Object.assign({}, x, { done: true }); }); },
          { msg: '🎙️ 장보기 ' + left.length + '개를 샀어요로 표시했어요' + (keepN.length ? ' (' + cmd.except.join(', ') + C.josa(cmd.except[cmd.except.length - 1], '은', '는') + ' 남겨 뒀어요)' : '') + '.', extra: stockPlan(left).items.length ? [{ label: '냉장고에 넣기', run: function () { ACTIONS['shop-stock-all'](); } }] : [] });
        return true;
      }
      case 'recipe-new': closeSheet(true); setView('recipes'); ACTIONS['my-recipe-new'](); return true;
      case 'shop-share': closeSheet(true); setView('shopping'); ACTIONS['shop-share'](); return true;
      case 'spend-remove': {
        // 가장 최근에 적은 같은 금액 지출을 빼요(되돌리기 가능).
        // 금액이 없으면('어제 쓴 거 취소') 그날(또는 가장 최근) 마지막으로 적은 지출을 빼요.
        var srDay = cmd.daysAgo !== null && cmd.daysAgo !== undefined ? C.addDays(today, -cmd.daysAgo) : null;
        var sr = state.purchases.filter(function (p) { return cmd.amount ? p.price === cmd.amount : (!srDay || String(p.at).slice(0, 10) === srDay); })
          .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); })[0];
        if (!sr) { voiceSay('unknown', cmd.amount ? '가계부에서 ' + won(cmd.amount) + ' 지출을 찾지 못했어요.' : (srDay ? (cmd.daysAgo === 0 ? '오늘' : cmd.daysAgo === 1 ? '어제' : '그저께') + ' 적은 지출이 없어요.' : '가계부에 적은 지출이 없어요.')); return false; }
        closeSheet(true);
        commit(function () { state.purchases = state.purchases.filter(function (p) { return p.id !== sr.id; }); },
          { msg: '🎙️ 가계부에서 ' + C.formatShortDate(sr.at) + ' ' + (sr.name || '지출') + ' ' + won(sr.price) + C.josa(won(sr.price), '을', '를') + ' 뺐어요.' });
        return true;
      }
      case 'spend': {
        if (!cmd.amount) { voiceSay('unknown', '얼마인지 같이 말해 주세요. 예: "배달 18000원 썼어"'); return false; }
        closeSheet(true);
        // '우유 2900원에 샀어': 가계부에 적고, 냉장고에도 같이 넣어요(되돌리기 한 번으로 둘 다 취소).
        var boughtList = [], spendDay = C.addDays(today, -(cmd.daysAgo || 0)), spendId = C.uid();
        if (cmd.foods && cmd.foods.length) {
          var bp = C.parseAnyText(cmd.foods.join('\n'), { presets: D.PRESETS, nonFood: D.NON_FOOD, today: today });
          boughtList = C.buildImportCandidates(bp.rows, { presets: D.PRESETS, nonFood: D.NON_FOOD, today: spendDay, source: '', seen: [], fuzzy: false }).items.filter(function (c) { return String(c.name || '').trim(); });
        }
        ui.lastSpend = { id: spendId, at: Date.now() };
        commit(function () {
          state.purchases.push({ id: spendId, name: cmd.name, price: cmd.amount, at: spendDay, source: '직접' });
          boughtList.forEach(function (c) {
            state.items.push(C.normalizeItem({ name: c.name, emoji: c.emoji, category: c.category, location: c.location, qty: c.qty, unit: c.unit, boughtAt: spendDay, expiresAt: c.expiresAt, memo: '', unitPrice: boughtList.length === 1 ? cmd.amount / (Number(c.qty) || 1) : null, fridgeId: targetFridge(), addedAt: Date.now() }));
          });
          if (boughtList.length) state.shopping = state.shopping.filter(function (sh) { return sh.done || !boughtList.some(function (c) { return C.canonical(c.name, D.SYNONYMS) === C.canonical(sh.name, D.SYNONYMS); }); });
        }, { msg: '🎙️ ' + (cmd.daysAgo === 1 ? '어제 ' : cmd.daysAgo === 2 ? '그저께 ' : cmd.daysAgo ? C.formatShortDate(spendDay) + ' ' : '') + cmd.name + ' ' + won(cmd.amount) + '을 가계부에 적었어요.' + (cmd.guess ? ' 날짜를 몰라서 이날로 적었어요.' : '') + (boughtList.length ? ' 냉장고에도 ' + boughtList.map(function (c) { return c.name + ' ' + C.formatQty(c.qty, c.unit); }).join(', ') + C.josa(boughtList[boughtList.length - 1].unit, '을', '를') + ' 넣었어요.' : '') , extra: cmd.guess ? [{ label: '날짜 고치기', run: function () { openLedgerEdit(spendId); } }] : [] });
        return true;
      }
      case 'budget': {
        if (cmd.off) {
          if (!budget()) { voiceSay('answer', '정해 둔 예산이 없어요.', { next: ['이번 달 얼마 썼어'] }); return true; }
          closeSheet(true);
          commit(function () { delete state.settings.budget; }, { msg: '🎙️ 식비 예산을 없앴어요.' });
          return true;
        }
        if (cmd.by) {
          // '예산 5만원 올려': 지금 예산에서 더하거나 빼요
          if (!budget()) { voiceSay('answer', '아직 정해 둔 예산이 없어요. 한 달 식비를 얼마로 할까요? 예: "식비 40만원으로 해줘"'); return true; }
          var bNew = budget() + cmd.by * cmd.amount;
          if (bNew < 10000) { voiceSay('answer', '지금 예산은 ' + won(budget()) + '이에요. 그만큼 줄이면 남는 예산이 없어서 그대로 뒀어요.'); return true; }
          var bOld = budget();
          closeSheet(true);
          commit(function () { state.settings.budget = bNew; }, { msg: '🎙️ 한 달 식비를 ' + won(bOld) + '에서 ' + won(bNew) + '으로 바꿨어요.' });
          return true;
        }
        if (!(cmd.amount >= 10000)) { voiceSay('unknown', '한 달 식비를 금액으로 말해 주세요. 예: "식비 40만원으로 해줘"'); return false; }
        closeSheet(true);
        commit(function () { state.settings.budget = cmd.amount; }, { msg: '🎙️ 한 달 식비를 ' + won(cmd.amount) + '으로 정했어요.' });
        return true;
      }
      case 'price-set': {
        var psIt = names[0] ? itemsByName(names[0])[0] : null;
        if (!psIt) { voiceSay('unknown', esc((names[0] || '그 재료') + C.josa(names[0] || '재료', '은', '는') + ' 냉장고에 없어요.')); return true; }
        var psQty = Number(psIt.qty) || 1, psUnit = cmd.each ? cmd.amount : cmd.amount / psQty, psRow = C.repriceRow(state.purchases, psIt, psUnit);
        closeSheet(true);
        commit(function () { applyRow(psRow); state.items = state.items.map(function (x) { return x.id === psIt.id ? Object.assign({}, x, { unitPrice: psUnit }) : x; }); },
          { msg: '💰 ' + psIt.name + ' 가격을 ' + won(Math.round(psUnit * psQty)) + (psQty > 1 ? '(' + C.formatQty(1, psIt.unit) + '에 ' + won(Math.round(psUnit)) + ')' : '') + '으로 적었어요.' + (psRow ? ' 가계부도 맞췄어요.' : '') });
        return true;
      }
      case 'low-stock': {
        var lsRows = lowStockList();
        if (!lsRows.length) {
          voiceSay('answer', Object.keys(state.lowAlerts || {}).length ? '정해 둔 개수보다 넉넉해요. 곧 떨어지는 건 없어요.' : '아직 정해 둔 개수 알림이 없어요. "계란 3개 남으면 알려줘"처럼 말하면 곧 떨어질 때 알려 드려요.',
            Object.keys(state.lowAlerts || {}).length ? {} : { buttons: [['voice-try', '계란 3개 남으면 알려줘', '계란 3개 남으면 알려줘']] });
          return true;
        }
        if (cmd.add) { closeSheet(true); ACTIONS['low-shop-all'](); return true; }
        voiceSay('answer', '🔔 ' + lsRows.map(function (r) { return esc(r.name + ' ' + (r.qty > 0 ? C.formatQty(r.qty, r.unit) : '다 먹음')); }).join(', ') + C.josa(lsRows[lsRows.length - 1].name, '이', '가') + ' 곧 떨어져요.',
          { buttons: [['voice-try', '장보기에 담기', '곧 떨어지는 거 장보기에 담아줘']], say: '곧 떨어지는 재료가 ' + lsRows.length + '개 있어요.' });
        return true;
      }
      case 'low-list': {
        var llKeys = Object.keys(state.lowAlerts || {}).sort();
        if (!llKeys.length) { voiceSay('answer', '정해 둔 개수 알림이 없어요. "계란 3개 남으면 알려줘"처럼 말해 보세요.', { buttons: [['voice-try', '계란 3개 남으면 알려줘', '계란 3개 남으면 알려줘']] }); return true; }
        if (cmd.all) {
          closeSheet(true);
          commit(function () { state.lowAlerts = {}; }, { msg: '🔕 개수 알림 ' + llKeys.length + '개를 모두 껐어요.' });
          return true;
        }
        voiceSay('answer', '🔔 ' + llKeys.map(function (n) { var it = itemsByName(n)[0]; return esc(n + ' ' + C.formatQty(state.lowAlerts[n], it ? it.unit : '') + ' 이하'); }).join(', ') + '에 알려 드려요.',
          { say: '개수 알림 ' + llKeys.length + '개가 있어요.' });
        return true;
      }
      case 'low-off': {
        var loKey = names[0] ? C.canonical((itemsByName(names[0])[0] || { name: names[0] }).name, D.SYNONYMS) : null;
        if (!loKey || !(state.lowAlerts || {})[loKey]) { voiceSay('answer', esc((names[0] || '그 재료') + C.josa(names[0] || '재료', '은', '는') + ' 정해 둔 개수 알림이 없어요.')); return true; }
        closeSheet(true);
        commit(function () { delete state.lowAlerts[loKey]; }, { msg: '🔕 ' + names[0] + ' 개수 알림을 껐어요.' });
        return true;
      }
      case 'when': {
        var wn = names[0] || '그 재료', wj = C.josa(wn, '은', '는');
        if (cmd.lowAt && names[0] && itemsByName(names[0]).length) {
          var wItem = itemsByName(names[0])[0], wKey = C.canonical(wItem.name, D.SYNONYMS);
          closeSheet(true);
          commit(function () { state.lowAlerts = state.lowAlerts || {}; state.lowAlerts[wKey] = cmd.lowAt; }, { msg: '🔔 ' + wItem.name + C.josa(wItem.name, '이', '가') + ' ' + C.formatQty(cmd.lowAt, wItem.unit) + ' 이하로 남으면 알려 드릴게요. 지금 ' + C.formatQty(wItem.qty, wItem.unit) + ' 있어요.' });
          return true;
        }
        var wSay = cmd.kind === 'expire'
          ? '알겠어요. ' + wn + wj + ' 기한이 가까워지면 알림과 홈 화면에서 먼저 알려 드려요. 버리는 건 직접 "' + wn + ' 버렸어"라고 말해 주세요.'
          : '알겠어요. ' + wn + ' 다 먹으면 "' + wn + ' 다 먹었어"라고 말해 주세요. 그때 장보기에 담는 버튼이 바로 나와요.';
        voiceSay('answer', '⏳ ' + esc(wSay), { say: wSay, buttons: cmd.kind === 'expire' ? [['voice-try', '📅 ' + wn + ' 언제까지야', wn + ' 언제까지야']] : [['voice-try', '🛒 지금 장보기에 담기', wn + ' 장보기에 넣어줘']] });
        return true;
      }
      case 'incoming': {
        var inSh = state.shopping.filter(function (x) { return !x.done && names.some(function (n) { var k = C.canonical(n, D.SYNONYMS); return k === C.canonical(x.name, D.SYNONYMS) || k === C.canonical(shopBase(x.name), D.SYNONYMS); }); });
        var inN = names.join(', '), inJ = C.josa(names[names.length - 1], '은', '는');
        var inSay = '도착하면 "' + names[0] + ' 왔어"라고 말해 주세요. 그때 냉장고에 넣을게요.';
        if (inSh.length) {
          closeSheet(true);
          commit(function () { inSh.forEach(function (x) { x.done = true; }); }, { msg: '🚚 ' + inN + inJ + ' 오는 중이라 장보기에서 체크했어요. ' + inSay });
          return true;
        }
        voiceSay('answer', '🚚 ' + esc(inN + inJ + ' 아직 안 왔으니 냉장고에는 넣지 않을게요. ' + inSay), { say: inSay });
        return true;
      }
      case 'nonfood': {
        var nfN = names[0] || '그건', nfSay = nfN + C.josa(nfN, '은', '는') + ' 음식이 아니라서 냉장고에 넣지 않았어요.';
        voiceSay('answer', '🙂 ' + esc(nfSay), { say: nfSay, next: [] });
        return true;
      }
      case 'servings-set': {
        // 레시피의 양은 1~4인분까지 맞춰요
        var svN = Math.min(4, Math.max(1, cmd.count)), svS = cmd.count > 4 ? '레시피는 4인분까지 맞출 수 있어요. 4인분으로 보여 드릴게요.' : '이제 레시피를 ' + svN + '인분으로 보여 드릴게요.';
        ACTIONS.servings({ dataset: { value: String(svN) } });
        voiceSay('answer', '🍽️ ' + esc(svS), { say: svS, buttons: [['voice-nav', '레시피 보기', 'recipes']], next: [] });
        return true;
      }
      case 'day-ahead': {
        var ahD = formatDate(cmd.at), ahS = ahD + C.josa(ahD.replace(/\s*\(.\)$/, ''), '은', '는') + ' 아직 오지 않은 날이에요. 언제였나요?';
        voiceSay('answer', '📅 ' + esc(ahS), { say: ahS, next: [], buttons: [['voice-try', '오늘이에요', cmd.plain], ['voice-try', '어제예요', '어제 ' + cmd.plain]] });
        return true;
      }
      case 'buy-when': {
        var bwN = names.join(', ');
        voiceSay('answer', '🗓️ ' + esc(bwN) + ' 언제쯤 ' + (cmd.made ? '담갔나요?' : '샀나요?') + infoTip('산 날부터 기한을 세서 날짜가 필요해요. "3일 전에 우유 샀어"처럼 말해도 돼요. 기억이 안 나면 오늘 산 것으로 넣어요.', '산 날 안내'), {
          say: bwN + ', 언제쯤 ' + (cmd.made ? '담갔나요?' : '샀나요?'),
          buttons: (cmd.picks || []).map(function (p) { return ['voice-try', p[0], p[1]]; }).concat(cmd.plain ? [['voice-try', '오늘로 넣기', cmd.plain]] : [])
        });
        return true;
      }
      case 'forgot-put': {
        var faN = names[0], faSay = faN + C.josa(faN, '은', '는') + ' 아직 냉장고에 없어요. 지금 넣을까요?';
        voiceSay('answer', '🧊 ' + esc(faSay), { say: faSay, buttons: [['voice-try', '냉장고에 넣기', faN + ' 넣어 줘']] });
        return true;
      }
      case 'last-shop': {
        var lsAt = state.purchases.reduce(function (a, p) { return p.at > a && p.at <= today ? p.at : a; }, '');
        if (!lsAt) { voiceSay('answer', '🛒 아직 장 본 기록이 없어요.'); return true; }
        var lsRows = state.purchases.filter(function (p) { return p.at === lsAt; }), lsN = lsRows.map(function (p) { return p.name; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
        var lsSum = lsRows.reduce(function (a, p) { return a + (p.price || 0); }, 0), lsAgo = C.daysBetween(lsAt, today);
        var lsSay = (lsAgo === 0 ? '오늘' : lsAgo === 1 ? '어제' : lsAgo + '일 전(' + formatDate(lsAt) + ')') + '에 장을 봤어요. ' + lsN.slice(0, 4).join(', ') + (lsN.length > 4 ? ' 등 ' + lsN.length + '가지' : '') + '를 샀어요'.replace('를', C.josa(lsN.length > 4 ? '가지' : lsN[lsN.length - 1], '을', '를')) + (lsSum ? '(' + won(lsSum) + ').' : '.');
        // 그날 산 재료를 한 번에 다시 담을 수 있게. 지금 냉장고나 장보기에 있는 것은 빼요.
        var lsHand = lsRows.filter(function (p) { return p.source === '직접'; }).map(function (p) { return p.name; });
        var lsPut = lsN.map(function (n) { return lsHand.indexOf(n) >= 0 && !C.foodPreset(C.spendFood(n), D.PRESETS) ? '' : C.spendFood(n); }).filter(function (n, i, a) { return n && a.indexOf(n) === i && !itemsByName(n).length && !inShoppingList(n); }).slice(0, 8);
        voiceSay('answer', '🛒 ' + esc(lsSay), { say: lsSay, buttons: (lsPut.length ? [['voice-try', lsPut.length > 1 ? '🛒 없는 ' + lsPut.length + '가지 담기' : '🛒 ' + lsPut[0] + ' 담기', lsPut.join(', ') + ' 장보기에 담아 줘']] : []).concat([['voice-nav', '📊 기록 보기', 'stats']]) });
        return true;
      }
      case 'eat-pace': {
        var epN = names[0], ep = C.eatPace(epN, state.history, state.purchases, D.SYNONYMS), epIt = itemsByName(epN).filter(function (x) { return x.location !== 'freezer' && C.isISODate(x.boughtAt); }).sort(function (a, b) { return a.boughtAt < b.boughtAt ? -1 : 1; })[0];
        if (!ep) {
          var epNo = epN + C.josa(epN, '을', '를') + ' 며칠 만에 먹는지는 아직 몰라요. 다 먹었을 때 "' + epN + ' 다 먹었어"라고 말해 주면 다음부터 알려 드려요.';
          voiceSay('answer', '📅 ' + esc(epNo), { say: epNo, buttons: [] });
          return true;
        }
        var epDay = function (n) { return n ? n + '일' : '하루'; };
        var epTo = epIt ? C.addDays(epIt.boughtAt, ep.avg) : '';
        var epSay = epN + C.josa(epN, '은', '는') + (ep.n > 1 ? ' 보통 ' : ' 지난번에 ') + (ep.avg ? epDay(ep.avg) + ' 만에' : '산 날') + (ep.n > 1 ? ' 다 먹어요.' : ' 다 먹었어요.') +
          (ep.n > 1 && ep.max > ep.min ? ' 짧으면 ' + epDay(ep.min) + ', 길면 ' + epDay(ep.max) + ' 걸렸어요.' : '') +
          (epTo >= today && epTo ? ' 지금 있는 것은 ' + formatDate(epTo) + '쯤 다 먹을 것 같아요.' : '') +
          (epTo >= today && epTo && epIt.expiresAt && epIt.expiresAt < epTo ? ' 기한은 ' + formatDate(epIt.expiresAt) + '까지라 조금 서둘러 드세요.' : '');
        voiceSay('answer', '📅 ' + esc(epSay) + infoTip(ep.n > 1 ? '최근에 다 먹은 ' + ep.n + '번을 평균한 날수예요. 얼려 둔 것은 빼고 셈해요.' : '아직 한 번뿐인 기록이에요. 쌓일수록 정확해져요.'), { say: epSay, buttons: [] });
        return true;
      }
      case 'often-ask': {
        var obAll = C.oftenBuys(state, [], D.PRESETS, D.SYNONYMS, 6).filter(function (n) { return !inShoppingList(n); });
        if (!obAll.length) {
          var obNo = '자주 사는 것 중에 지금 떨어진 것은 없어요. 산 것과 먹은 것이 쌓일수록 더 잘 알려 드려요.';
          voiceSay('answer', '🛒 ' + esc(obNo), { say: obNo, buttons: [['voice-nav', '장보기 보기', 'shopping']] });
          return true;
        }
        var obSay = '자주 먹는데 지금 집에 없는 것은 ' + obAll.join(', ') + C.josa(obAll[obAll.length - 1], '이에요', '예요') + (obAll.length > 1 ? '. 무엇을 담을까요?' : '. 담을까요?');
        voiceSay('answer', '🛒 ' + esc(obSay), { say: obSay, buttons: (obAll.length > 1 ? [['voice-try', '모두 담기', obAll.join(', ') + ' 장보기에 담아 줘']] : []).concat(obAll.map(function (n) { return ['voice-try', '＋ ' + n, n + ' 장보기에 담아 줘']; })) });
        return true;
      }
      case 'order-cancel': {
        if (!names.length) { voiceSay('answer', '↩️ 무엇을 취소했어요? "우유 주문 취소했어"처럼 이름을 같이 말하면 장보기에 다시 둘게요.', { say: '무엇을 취소했어요?' }); return true; }
        var ocN = names[0], ocK = C.canonical(ocN, D.SYNONYMS), ocHit = function (x) { return C.canonical(x.name, D.SYNONYMS) === ocK || C.canonical(shopBase(x.name), D.SYNONYMS) === ocK; };
        var ocDone = state.shopping.filter(function (x) { return x.done && ocHit(x); });
        if (ocDone.length) {
          closeSheet(true);
          commit(function () { ocDone.forEach(function (x) { x.done = false; }); }, { msg: '↩️ 주문을 취소했으니 ' + ocN + C.josa(ocN, '을', '를') + ' 장보기에 다시 두었어요.' });
          return true;
        }
        var ocHas = itemsByName(ocN).length > 0;
        var ocSay = ocHas ? '냉장고에 ' + ocN + C.josa(ocN, '이', '가') + ' 있어요. 취소한 것이 이거면 빼 주세요.' : ocN + C.josa(ocN, '은', '는') + ' 냉장고에 없으니 뺄 것이 없어요. 다시 살 거면 담아 둘까요?';
        voiceSay('answer', '🚚 ' + esc(ocSay), { say: ocSay, buttons: [ocHas ? ['voice-try', '냉장고에서 빼기', ocN + ' 환불했어'] : ['voice-try', '🛒 장보기에 담기', ocN + ' 장보기에 담아 줘']] });
        return true;
      }
      case 'log-day': {
        // 그날(또는 마지막) 기록을 보여 주고 고르게 해요. 바로 지우지 않아요.
        var ldAll = state.history.filter(function (h) { return !cmd.kind || h.action === (cmd.kind === 'wasted' ? 'wasted' : cmd.kind === 'ate' ? 'consumed' : ''); }).map(function (h) { return { v: 'h|' + h.id, at: h.at, ts: h.ts || 0, label: (h.action === 'wasted' ? '🗑️ ' : '😋 ') + h.name }; })
          .concat(cmd.kind === 'wasted' ? [] : state.cooked.map(function (c) { return { v: 'c|' + c.id, at: c.at, ts: 0, label: '🍳 ' + c.name }; }))
          .sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : b.ts - a.ts; });
        var ldAt = cmd.at || (ldAll[0] && ldAll[0].at), ldOn = ldAll.filter(function (x) { return x.at === ldAt; }), ldW = { wasted: '버린 ', ate: '먹은 ', cooked: '해 먹은 ' }[cmd.kind] || '';
        if (!ldOn.length) { voiceSay('answer', esc((ldAt ? formatDate(ldAt) + '에 ' : '') + ldW + '기록이 없어요.'), { buttons: [['voice-nav', '📊 기록 보기', 'stats']] }); return true; }
        var ldSay = formatDate(ldAt) + ' ' + ldW + '기록이에요.' + (cmd.look ? '' : ' 어떤 걸 고칠까요?');
        voiceSay('answer', esc(ldSay) + infoTip('누르면 고치는 창이 열려요. 기록만 바뀌고, 냉장고에 있는 양은 그대로예요.', '기록 고치기'), { say: cmd.look ? ldSay + ' ' + ldOn.slice(0, 8).map(function (x) { return x.label.replace(/^\S+ /, ''); }).join(', ') : ldSay, buttons: ldOn.slice(0, 8).map(function (x) { return ['voice-log', x.label, x.v]; }).concat(ldOn.length > 8 ? [['voice-nav', '📊 모두 보기', 'stats']] : []) });
        return true;
      }
      case 'log-fix': {
        var lfN = names[0], lfK = C.canonical(lfN, D.SYNONYMS), lfSame = function (x) { return x.name === lfN || C.canonical(x.name, D.SYNONYMS) === lfK; };
        var lfLast = function (list) { return list.filter(function (x) { return lfSame(x) && (!cmd.at || x.at === cmd.at); }).sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : (b.ts || 0) - (a.ts || 0); })[0]; };
        var lfH = cmd.from === 'cooked' ? null : lfLast(state.history.filter(function (h) { return !cmd.from || h.action === cmd.from; }));
        var lfC = lfH || (cmd.from && cmd.from !== 'cooked') ? null : lfLast(state.cooked);
        if (!lfH && !lfC) {
          var lfW = { wasted: '버린 ', consumed: '다 먹은 ', cooked: '해 먹은 ' }[cmd.from] || '';
          voiceSay('answer', esc((cmd.at ? formatDate(cmd.at) + ' ' : '') + lfN + C.josa(lfN, '을', '를') + ' ' + (lfW ? lfW + '기록이 없어요.' : '먹거나 버린 기록이 없어요.')), { buttons: [['voice-nav', '📊 기록 보기', 'stats']] });
          return true;
        }
        if (lfC || cmd.to === 'open') {
          var lfOn = (lfH || lfC).at;
          if (cmd.to === 'open') {
            closeSheet(true); ui.month = lfOn.slice(0, 7); setView('stats');
            ACTIONS[lfH ? 'log-open' : 'ate-open']({ dataset: { id: lfH ? lfH.id : '', value: lfC ? lfC.name : '' } });
            return true;
          }
          closeSheet(true);
          commit(function () { state.cooked = state.cooked.filter(function (c) { return c.id !== lfC.id; }); }, { msg: '🎙️ ' + formatDate(lfOn) + '에 ' + lfC.name + ' 해 먹은 기록을 뺐어요.' });
          return true;
        }
        var lfNew = C.fixLog(lfH, cmd.to, lfH.at, today);
        closeSheet(true);
        commit(function () { state.history = state.history.map(function (x) { return x.id === lfH.id ? lfNew : x; }).filter(Boolean); },
          { msg: '🎙️ ' + formatDate(lfH.at) + ' ' + lfH.name + ' 기록을 ' + (lfNew ? (cmd.to === 'wasted' ? '버린' : '먹은') + ' 것으로 고쳤어요.' : '뺐어요.') });
        return true;
      }
      case 'power-ask': {
        var pwCold = fridgeItems().filter(function (x) { return x.location === 'fridge' && /^(육류|해산물|유제품|달걀·두부|반찬·김치|간편식)$/.test(x.category || ''); }).map(function (x) { return x.name; });
        pwCold = pwCold.filter(function (n, i) { return pwCold.indexOf(n) === i; });
        var pwFz = fridgeItems().filter(function (x) { return x.location === 'freezer'; }).length;
        var pwSay = (cmd.kind === 'door' ? '얼른 닫으세요. 얼마나 열려 있었는지 모르면, 미지근해진 것은 버리는 게 안전해요.' : '문을 열지 마세요. 냉장실은 4시간쯤 버텨요. 냉동실은 꽉 찼으면 48시간, 반쯤 찼으면 24시간쯤이에요.') +
          ' 4시간 넘게 미지근했던 고기, 생선, 우유, 계란은 버리세요. 맛을 봐서 확인하면 안 돼요.';
        voiceSay('answer', '<p class="voice-head">⚠️ ' + (cmd.kind === 'out' ? '정전' : cmd.kind === 'door' ? '냉장고 문' : '냉장고 고장') + infoTip('미국 식품안전 안내(FoodSafety.gov, CDC)의 기준이에요. 문을 계속 닫아 두었을 때의 시간이라, 자주 열었다면 더 짧아요. 냉동실 재료는 얼음이 남아 있거나 아직 차가우면 다시 얼려도 돼요.', '기준 안내') + '</p><p>' + esc(pwSay) + '</p>' +
          (pwCold.length ? '<p class="hint">먼저 볼 것: ' + esc(pwCold.slice(0, 6).join(', ')) + (pwCold.length > 6 ? ' 외 ' + (pwCold.length - 6) + '개' : '') + (pwFz ? ' · 냉동 ' + pwFz + '개' : '') + '</p>' : ''),
          { say: pwSay, next: ['냉장고 점검하자'] });
        return true;
      }
      case 'kitchen-ask': {
        var kqN = names[0], kq = D.kitchenAnswer(kqN, cmd.kind), kqIt = itemsByName(kqN)[0], kqL = kqIt ? C.daysLeft(kqIt, today) : null;
        // 먹을 수 있다는 답이어도 기한이 지난 게 있으면 함께 알려요.
        var kqSay = kq.say + (!kq.bad && kqL !== null && kqL < 0 && /^(raw|peel|sprout)$/.test(cmd.kind) ? ' 다만 지금 있는 건 기한이 ' + (-kqL) + '일 지났어요.' : '');
        voiceSay('answer', '<p class="voice-head">' + (kq.bad ? '⚠️ ' : '💬 ') + esc(kqN) + infoTip(cmd.kind === 'pet' ? '미국 동물학대방지협회(ASPCA)가 주지 말라고 한 음식을 따랐어요. 적힌 음식이 전부는 아니에요.' : '익히는 온도는 식약처 안내를 따랐고, 나머지는 집에서 흔히 쓰는 기준이에요. 보이지 않는 것은 앱이 알 수 없으니, 의심되면 드시지 마세요.', '먹어도 되는지 안내') + '</p><p>' + esc(kqSay) + '</p>', {
          say: kqN + '. ' + kqSay, next: cmd.kind === 'thaw' || cmd.kind === 'cut' ? [kqN + ' 보관법'] : [],
          buttons: kqIt && /^(mold|odd|sprout|froze)$/.test(cmd.kind) && (kq.bad || cmd.kind === 'froze') ? [['voice-try', '🗑️ 버렸어요', kqN + ' 버렸어']] : []
        });
        return true;
      }
      case 'cook-how': {
        var chN = names[0], ch = D.cookTip(chN, cmd.how);
        if (!ch) { voiceSay('answer', esc(chN) + ' ' + esc(cmd.how) + '는 아직 몰라요.', { next: [chN + '로 뭐 해 먹지'] }); return true; }
        var chT = function (sec) { return sec < 60 ? sec + '초' : sec % 60 ? Math.floor(sec / 60) + '분 ' + (sec % 60) + '초' : sec / 60 + '분'; };
        var chHead = (chN === '쌀' || chN === '밥' ? '' : chN + ' ') + ch.how, chNo = ch.other ? cmd.how + ' 대신 아는 방법이에요. ' : '';
        voiceSay('answer', '<p class="voice-head">🍳 ' + esc(chHead) + infoTip('집에서 흔히 쓰는 시간이에요. 크기와 불 세기에 따라 달라지니 속까지 익었는지 확인해 주세요.', '조리 시간 안내') + '</p><p>' + esc(chNo + ch.text) + '</p>', {
          say: chHead + '. ' + chNo + ch.text, next: [],
          buttons: ch.times.map(function (x) { return ['voice-try', '⏰ ' + (x[0] ? x[0] + ' ' : '') + chT(x[1]), (x[0] || chN) + ' ' + chT(x[1]) + ' 타이머']; })
        });
        return true;
      }
      case 'pick-how': {
        var pkN = names[0], pk = D.pickTip(pkN);
        if (!pk) { voiceSay('answer', esc(pkN) + ' 고르는 법은 아직 몰라요.', { next: [pkN + ' 보관법'] }); return true; }
        voiceSay('answer', '<p class="voice-head">👀 ' + esc(pkN) + ' 고르는 법' + infoTip('널리 알려진 요령이에요. 품종이나 철에 따라 다를 수 있어요.', '고르는 법 안내') + '</p><p>' + esc(pk) + '</p>', { say: pkN + ' 고르는 법이에요. ' + pk, next: [pkN + ' 장보기에 넣어줘', pkN + ' 보관법'] });
        return true;
      }
      case 'wash-how': {
        var whN = names[0], wh = cmd.cut ? D.cutTip(whN) || D.cutTip((C.findPreset(whN, D.PRESETS) || {}).name) : D.prepTip(whN);
        if (cmd.cut && wh) {
          voiceSay('answer', '<p class="voice-head">🔪 ' + esc(whN) + ' 썰기' + infoTip('집에서 흔히 하는 방법이에요. 손가락 끝을 안으로 말아 재료를 잡으면 덜 위험해요.', '써는 법 안내') + '</p><p>' + esc(wh) + '</p>', { say: whN + ' 써는 법이에요. ' + wh, next: D.prepTip(whN) ? [whN + ' 손질법'] : [whN + ' 보관법'] });
          return true;
        }
        if (cmd.cut) { voiceSay('answer', esc(whN) + ' 써는 법은 아직 몰라요.', { next: [whN + ' 보관법'] }); return true; }
        if (!wh) { voiceSay('answer', esc(whN) + ' 손질법은 아직 몰라요.', { next: [whN + ' 보관법'] }); return true; }
        voiceSay('answer', '<p class="voice-head">🔪 ' + esc(whN) + ' 손질' + infoTip('집에서 흔히 하는 방법이에요. 포장에 손질법이나 "바로 조리"라고 적혀 있으면 그대로 따라 주세요.', '손질법 안내') + '</p><p>' + esc(wh) + '</p>', { say: whN + ' 손질법이에요. ' + wh, next: [whN + ' 보관법'] });
        return true;
      }
      case 'tell-other': {
        var toWho = cmd.to ? cmd.to + '한테 ' : '';
        voiceSay('answer', '<p class="voice-head">💌 말을 대신 전하지는 못해요' + infoTip('냉장고에는 아무것도 바꾸지 않았어요. 내가 한 일이면 "우유 버렸어"처럼 말해 주세요. 가족과 냉장고를 같이 쓰면 바뀐 재료가 서로 보여요.', '전하는 말 안내') + '</p>', { say: toWho + '대신 전하지는 못해요. 냉장고는 그대로예요.', next: [] });
        return true;
      }
      case 'trash-how': {
        var trW = String(cmd.what || ''), trF = trW.replace(/^(?:상한|썩은|남은|오래된) /, ''), tr = D.trashAnswer(trW, !!(C.findPreset(trF, D.PRESETS) || itemsByName(trF)[0]));
        var trSay = tr ? tr.say : '버리는 법은 아직 몰라요. 구청 누리집에서 확인해 보세요.';
        voiceSay('answer', '<p class="voice-head">' + (tr ? tr.icon : '📍') + ' ' + esc(trW) + C.josa(trW, '은', '는') + ' ' + esc(trSay) + infoTip('서울시와 정책브리핑 안내를 바탕으로 했어요. 동네마다 조금씩 다를 수 있어요.', '버리는 법 안내') + '</p>', { say: trW + C.josa(trW, '은', '는') + ' ' + trSay, next: [] });
        return true;
      }
      case 'each-ask': {
        sayCatch = [];
        var eaAll;
        try { cmd.cmds.forEach(function (c) { doVoice(c); }); } finally { eaAll = sayCatch; sayCatch = null; }
        ui.voiceIntent = cmd.intent;
        voiceSay('answer', eaAll.map(function (x) { return '<div class="each-ans">' + (/^<p/.test(x.html) ? x.html : '<p class="voice-head">' + x.html + '</p>') + '</div>'; }).join(''), { say: eaAll.map(function (x) { return x.say; }).join(' '), next: [] });
        return true;
      }
      case 'keep-how': {
        var khN = names[0], khIt = itemsByName(khN)[0];
        var kh = C.keepAnswer(khN, cmd.ask, cmd.place, { presets: D.PRESETS, more: D.MORE_FOODS, noFreeze: D.NO_FREEZE, tip: D.storageTip(khN, C) });
        if (!kh) { voiceSay('answer', esc(khN) + ' 보관법은 아직 몰라요.', { next: [] }); return true; }
        var khAt = khIt && khIt.location !== kh.location ? ' 지금은 ' + ({ fridge: '냉장실', freezer: '냉동실', pantry: '실온' }[khIt.location] || '냉장실') + '에 있어요.' : '';
        var khNow = khAt + (khIt && khIt.expiresAt ? ' 지금 있는 건 ' + formatDate(khIt.expiresAt) + '까지예요.' : '');
        voiceSay('answer', '<p class="voice-head">🧺 ' + esc(kh.say + khNow) + infoTip('산 날부터 센 흔한 날수예요. 포장에 적힌 날짜가 있으면 그 날짜가 먼저예요. 뜯거나 썬 뒤에는 더 빨리 드세요.', '보관 날수 안내') + '</p>' + (kh.tip ? '<p class="hint">💡 ' + esc(kh.tip) + '</p>' : ''),
          { say: kh.say + khNow + (kh.tip ? ' ' + kh.tip : ''), next: cmd.place === 'freezer' ? [khN + ' 보관법'] : [khN + ' 얼려도 돼'] });
        return true;
      }
      case 'keep-as-is': {
        var kaN = names.join(', ');
        var kaHas = names.some(function (n) { return itemsByName(n).length; });
        var kaSay = '알겠어요. ' + kaN + C.josa(names[names.length - 1], '은', '는') + (kaHas ? ' 냉장고에 그대로 둘게요.' : names.some(function (n) { return allRecipes().some(function (r) { return C.normalize(r.name) === C.normalize(n); }); }) ? ' 적지 않을게요.' : ' 넣지 않을게요.') + (cmd.wrong ? ' 방금 잘못 바뀐 게 있으면 되돌릴 수 있어요.' : '');
        voiceSay('answer', '👌 ' + esc(kaSay), { say: kaSay, buttons: cmd.wrong ? [['voice-try', '↩️ 방금 한 일 되돌리기', '되돌려줘']] : [] });
        return true;
      }
      case 'shop-keep': {
        var kn = names.join(', ');
        if (!names.some(function (n) { return inShoppingList(n); })) {
          var kNo = kn + C.josa(names[names.length - 1], '은', '는') + ' 장보기에 없어요. 담아 둘까요?';
          voiceSay('answer', '🛒 ' + esc(kNo), { say: kNo, buttons: [['voice-try', '🛒 장보기에 담기', names.join(', ') + ' 장보기에 담아 줘']] });
          return true;
        }
        var kSay2 = kn + C.josa(names[names.length - 1], '은', '는') + ' 장보기에 그대로 둘게요. 다음에 사면 "' + names[0] + ' 샀어"라고 말해 주세요.';
        voiceSay('answer', '🛒 ' + esc(kSay2), { say: kSay2, buttons: [['voice-nav', '장보기 보기', 'shopping']] });
        return true;
      }
      case 'spend-kind': {
        var kMon = today.slice(0, 7), kPrev = C.addDays(kMon + '-01', -1).slice(0, 7), kWs = C.weekStart(today);
        var kYd = C.addDays(today, -1);
        var inP = cmd.period === 'yesterday' ? function (d) { return d === kYd; } : cmd.period === 'day' ? function (d) { return d === today; } : cmd.period === 'lastmonth' ? function (d) { return d.slice(0, 7) === kPrev; } : cmd.period === 'week' ? function (d) { return d >= kWs && d <= today; } :
          cmd.period === 'lastweek' ? function (d) { return d >= C.addDays(kWs, -7) && d < kWs; } : function (d) { return d.slice(0, 7) === kMon; };
        if (cmd.year) inP = function (d) { return d.slice(0, 4) === cmd.year && d <= today; };
        var kRows = state.purchases.filter(function (p) { return p && p.price > 0 && typeof p.at === 'string' && inP(p.at) && spendKind(p) === cmd.kind; });
        var kSum = kRows.reduce(function (a, p) { return a + p.price; }, 0);
        var kLabel = { month: '이번 달', lastmonth: '지난달', week: '이번 주', lastweek: '지난주', yesterday: '어제', day: '오늘', year: cmd.label }[cmd.period];
        var kWord = cmd.kind === '간식·카페' ? '카페·간식' : cmd.kind;
        var kSay = !kRows.length ? kLabel + ' ' + kWord + ' 기록이 없어요.' : kLabel + ' ' + kWord + C.josa(kWord, '은', '는') + ' ' + kRows.length + '번, ' + won(kSum) + ' 썼어요.' + (kRows.length > 1 ? ' 한 번에 평균 ' + won(kSum / kRows.length) + '이에요.' : '');
        voiceSay('answer', (cmd.kind === '배달' ? '🛵 ' : cmd.kind === '외식' ? '🍽️ ' : '☕ ') + esc(kSay), { say: kSay, buttons: [['voice-nav', '가계부 보기', 'stats']] });
        return true;
      }
      case 'spend-fix': {
        // 이름을 말하면 그 이름의 가장 최근 지출, 아니면 방금 적은 지출(없으면 마지막에 직접 적은 지출)
        var fixList = state.purchases.filter(function (p) { return p && p.price > 0; });
        var fixRow = cmd.name
          ? fixList.filter(function (p) { return C.normalize(p.name).indexOf(C.normalize(cmd.name)) >= 0; }).sort(function (x, y) { return x.at < y.at ? -1 : x.at > y.at ? 1 : 0; }).slice(-1)[0]
          : ui.lastSpend && fixList.filter(function (p) { return p.id === ui.lastSpend.id; })[0] || fixList.filter(function (p) { return p.source === '직접'; }).slice(-1)[0];
        if (!fixRow) { voiceSay('answer', cmd.name ? '가계부에 ' + esc(cmd.name) + C.josa(cmd.name, '이', '가') + ' 없어요.' : '고칠 지출이 없어요.'); return true; }
        var fixNew = Object.assign({}, fixRow, cmd.amount ? { price: cmd.amount } : {}, cmd.daysAgo !== null ? { at: C.addDays(today, -cmd.daysAgo) } : {});
        var fixItems = C.repriceItems(state.items, fixRow, fixNew.price, state.purchases);
        closeSheet(true);
        ui.lastSpend = { id: fixRow.id, at: Date.now() };
        commit(function () { applyReprice(fixItems); state.purchases = state.purchases.map(function (p) { return p.id === fixRow.id ? fixNew : p; }); },
          { msg: '🎙️ ' + fixRow.name + ' ' + (cmd.amount ? won(fixRow.price) + '을 ' + won(fixNew.price) + '으로' : '날짜를 ' + C.formatShortDate(fixNew.at) + '로') + ' 고쳤어요.' + (fixItems.length ? ' 냉장고 재료 가격도 맞췄어요.' : '') });
        return true;
      }
      case 'spend-undo': {
        // 가장 나중에 적은 직접 지출(목록 끝에 붙어요)
        var lastP = state.purchases.filter(function (p) { return p && p.source === '직접'; }).slice(-1)[0];
        if (!lastP) { voiceSay('answer', '지울 지출 기록이 없어요.'); return true; }
        closeSheet(true);
        var lastIdx = state.purchases.lastIndexOf(lastP);
        commit(function () { state.purchases = state.purchases.filter(function (p, i) { return i !== lastIdx; }); }, { msg: '🎙️ 지출 "' + lastP.name + ' ' + won(lastP.price) + '"' + C.josa(won(lastP.price), '을', '를') + ' 지웠어요.' });
        return true;
      }
      case 'spend-ask': {
        var rowsP = state.purchases.filter(function (p) { return p && p.price > 0 && typeof p.at === 'string'; });
        var sumF = function (f) { return rowsP.reduce(function (a, p) { return f(p.at) ? a + p.price : a; }, 0); };
        var mon = today.slice(0, 7);
        var prevMon = C.addDays(mon + '-01', -1).slice(0, 7);
        var spent, label;
        if (cmd.period === 'cat') {
          var scYm = cmd.last ? prevMon : mon, scN = cmd.last ? '지난달' : '이번 달', scRow = C.spendingByCategory(state.purchases, scYm, spendKind).filter(function (x) { return x.category === cmd.cat; })[0];
          var scLine = scRow ? scN + ' ' + cmd.cat + '에 ' + won(scRow.total) + ' 썼어요. 식비의 ' + Math.round(scRow.share * 100) + '%예요.' : scN + '엔 ' + cmd.cat + '에 쓴 돈이 안 적혀 있어요.';
          voiceSay('answer', '🐷 ' + esc(scLine), { buttons: [['voice-nav', '가계부 보기', 'stats']], say: scLine });
          return true;
        }
        // 하루·한 달에 보통 얼마: 이번 달이 이레도 안 지났으면 지난달로 셈해요
        if (cmd.period === 'avg-day' || cmd.period === 'avg-month' || cmd.period === 'top-day') {
          var saDays = Number(today.slice(8)), saYm = saDays < 7 && sumF(function (d) { return d.slice(0, 7) === prevMon; }) ? prevMon : mon, saIn = function (d) { return d.slice(0, 7) === saYm && d <= today; };
          var saName = saYm === mon ? '이번 달' : '지난달', saSum = sumF(saIn), saLine;
          if (cmd.period === 'top-day') {
            var saBy = {}; rowsP.forEach(function (p) { if (saIn(p.at)) saBy[p.at] = (saBy[p.at] || 0) + p.price; });
            var saTop = Object.keys(saBy).sort(function (a, b) { return saBy[b] - saBy[a] || (a < b ? 1 : -1); })[0];
            saLine = saTop ? saName + '엔 ' + formatDate(saTop) + '에 제일 많이 썼어요. ' + won(saBy[saTop]) + '이에요.' : saName + '엔 적힌 식비가 없어요.';
          } else if (cmd.period === 'avg-day') {
            var saN = saYm === mon ? saDays : Number(C.addDays(mon + '-01', -1).slice(8));
            saLine = saSum ? saName + '엔 하루에 ' + won(Math.round(saSum / saN)) + '쯤 썼어요. ' + saN + '일 동안 ' + won(saSum) + '이에요.' : saName + '엔 적힌 식비가 없어요.';
          } else {
            // 다 지난 달만, 적힌 것이 있는 최근 석 달
            var saM = {}; rowsP.forEach(function (p) { var k = p.at.slice(0, 7); if (k < mon) saM[k] = (saM[k] || 0) + p.price; });
            var saK = Object.keys(saM).sort().slice(-3), saT = saK.reduce(function (a, k) { return a + saM[k]; }, 0);
            saLine = saK.length > 1 ? '한 달에 ' + won(Math.round(saT / saK.length)) + '쯤 썼어요. 식비를 적은 최근 ' + saK.length + '달을 평균 냈어요.' : saK.length ? Number(saK[0].slice(5)) + '월에 ' + won(saT) + ' 썼어요. 한 달치뿐이라 평균은 아직 몰라요.' : '다 지난 달의 기록이 아직 없어서 평균을 몰라요. 이번 달엔 ' + won(sumF(function (d) { return d.slice(0, 7) === mon; })) + ' 썼어요.';
          }
          voiceSay('answer', '🐷 ' + esc(saLine), { buttons: [['voice-nav', '가계부 보기', 'stats']], say: saLine });
          return true;
        }
        if (cmd.span) { label = cmd.span.label; spent = sumF(function (d) { return d >= cmd.span.from && d <= cmd.span.to; }); }
        else if (cmd.month) { label = cmd.month.label; spent = sumF(function (d) { return d.slice(0, 7) === cmd.month.ym; }); }
        else if (cmd.period === 'day') { label = '오늘'; spent = sumF(function (d) { return d === today; }); }
        else if (cmd.period === 'week') { var ws = C.weekStart(today); label = '이번 주'; spent = sumF(function (d) { return d >= ws && d <= today; }); }
        else if (cmd.period === 'lastweek') { var lws = C.addDays(C.weekStart(today), -7), lwe = C.addDays(C.weekStart(today), -1); label = '지난주'; spent = sumF(function (d) { return d >= lws && d <= lwe; }); }
        else if (cmd.period === 'yesterday') { var yd = C.addDays(today, -1); label = '어제'; spent = sumF(function (d) { return d === yd; }); }
        else if (cmd.period === 'compare') {
          var cNow = sumF(function (d) { return d.slice(0, 7) === mon && d <= today; });
          var dayN = Number(today.slice(8, 10));
          var cPrev = sumF(function (d) { return d.slice(0, 7) === prevMon && Number(d.slice(8, 10)) <= dayN; });
          var cDiff = cNow - cPrev;
          var cLine = !cPrev ? '이번 달 ' + dayN + '일까지 ' + won(cNow) + ' 썼어요. 지난달엔 적힌 식비가 없어서 비교할 수 없어요.' :
            '이번 달 ' + dayN + '일까지 ' + won(cNow) + ', 지난달 같은 때는 ' + won(cPrev) + '이었어요. ' +
            (cDiff > 0 ? won(cDiff) + ' 더 썼어요.' : cDiff < 0 ? won(-cDiff) + ' 덜 썼어요. 잘하고 있어요!' : '똑같아요.');
          voiceSay('answer', (cDiff > 0 ? '📈 ' : '📉 ') + esc(cLine), { buttons: [['voice-nav', '가계부 보기', 'stats']], say: cLine, next: ['어디에 제일 많이 썼어', '식비 얼마 남았어'] });
          return true;
        }
        else if (cmd.period === 'last') { label = '지난달'; spent = sumF(function (d) { return d.slice(0, 7) === prevMon; }); }
        else { label = '이번 달'; spent = sumF(function (d) { return d.slice(0, 7) === mon; }); }
        var line = spent ? label + (cmd.span ? '에 식비로 ' : ' 식비로 ') + won(spent) + ' 썼어요.' : label + '엔 적힌 식비가 없어요.';
        // 달이 막 바뀌어 비어 있으면 지난달 것도 함께 알려 줘요
        var spentPrev = !spent && label === '이번 달' ? sumF(function (d) { return d.slice(0, 7) === prevMon; }) : 0;
        if (spentPrev) line += ' 지난달엔 ' + won(spentPrev) + ' 썼어요.';
        if (cmd.period === 'month' && !cmd.month && !cmd.span && budget()) {
          var bs = budgetNow();
          line += bs.over ? ' 예산을 ' + won(-bs.left) + ' 넘었어요.' : ' 남은 돈은 ' + won(bs.left) + ', 하루 ' + won(bs.perDay) + '씩 쓰면 돼요.';
        } else if (cmd.left && !budget()) line += ' 한 달 식비를 정하면 남은 돈도 알려 드려요.';
        voiceSay('answer', '🐷 ' + esc(line), { buttons: [['voice-nav', '가계부 보기', 'stats']], say: line });
        return true;
      }
      case 'plan-meals': {
        var curM = planMealsSetting();
        var hasM = curM.indexOf(cmd.meal) >= 0;
        var mWord = C.MEAL_LABEL[cmd.meal];
        if (hasM === cmd.on) {
          voiceSay('answer', C.josa(mWord, '은', '는') + ' 이미 식단에 ' + (cmd.on ? '들어 있어요.' : '없어요.'));
          return true;
        }
        if (!cmd.on && curM.length === 1) { voiceSay('answer', '끼니를 하나는 남겨야 해요.'); return true; }
        closeSheet(true); setView('plan');
        ACTIONS['plan-meal']({ dataset: { value: cmd.meal } });
        return true;
      }
      case 'plan-empty': {
        if (!activePlan()) { voiceSay('answer', '지울 식단이 없어요.'); return true; }
        if (cmd.whole) {
          closeSheet(true); setView('plan');
          commit(function () { state.plan = null; }, { msg: '식단을 지웠어요.' });
          return true;
        }
        var ei = voicePlanIndex(cmd.day, cmd.meal);
        if (ei < 0) { voiceSay('answer', dayWord(cmd.day) + ' 식단이 없어요.'); return true; }
        closeSheet(true); setView('plan');
        ACTIONS['plan-clear']({ dataset: { index: String(ei) } });
        return true;
      }
      case 'plan-what': case 'plan-swap': case 'plan-cooked': {
        var pi = voicePlanIndex(cmd.day, cmd.meal);
        if (pi < 0) {
          voiceSay('answer', dayWord(cmd.day) + ' 식단이 아직 없어요.', { buttons: [['voice-plan-make', '📅 식단 짜기', '']].concat(cmd.day ? [] : [['voice-try', '🍳 지금 추천', (cmd.meal ? C.MEAL_LABEL[cmd.meal] + ' ' : '') + '뭐 먹지']]), say: dayWord(cmd.day) + ' 식단이 아직 없어요. 식단 짜줘 라고 말해 보세요.' });
          return true;
        }
        var pd = state.plan.days[pi];
        var pr = findRecipe(pd.recipeId);
        var when = dayWord(cmd.day) + (mealLabel(pd) ? ' ' + mealLabel(pd) : '');
        if (cmd.intent === 'plan-swap') { closeSheet(true); setView('plan'); ACTIONS['plan-swap']({ dataset: { index: String(pi) } }); return true; }
        if (cmd.intent === 'plan-cooked' && !dayRecipe(pd)) { closeSheet(true); commit(function () { state.plan.days[pi] = Object.assign({}, state.plan.days[pi], { done: true }); }, { msg: '🎙️ ' + pd.label + ' 맛있게 드셨어요!' }); return true; }
        if (cmd.intent === 'plan-cooked') { closeSheet(true); ACTIONS['plan-cook']({ dataset: { index: String(pi) } }); return true; }
        var dish = pr ? pr.name : (pd.label || '?');
        var tail = C.josa(when, '은', '는') + ' ';
        var end = C.josa(dish, '이에요', '예요');
        voiceSay('answer', (C.dishEmoji(dish) || '🍽️') + ' ' + esc(when) + tail + '<strong>' + esc(dish) + '</strong>' + end + '.',
          { buttons: (pr ? [['voice-recipe', '레시피 보기', pd.recipeId]] : []).concat([['voice-plan-swap', '다른 걸로', String(pi)]]), say: when + tail + dish + end + '.' });
        return true;
      }
      case 'substitute': {
        if (!cmd.name) { voiceSay('unknown', '예: "대파 없으면 뭐로 대신해"처럼 말해 주세요.'); return false; }
        var subKey = Object.keys(D.SUBSTITUTES).filter(function (k) { return C.canonical(k, D.SYNONYMS) === C.canonical(cmd.name, D.SYNONYMS); })[0];
        var subs = subKey ? D.SUBSTITUTES[subKey] : [];
        if (!subs.length) { voiceSay('answer', esc(cmd.name) + C.josa(cmd.name, '을', '를') + ' 대신할 재료는 아직 몰라요. 빼고 만들어도 되는지 레시피를 확인해 보세요.'); return true; }
        var haveSubs = subs.filter(function (n) { return itemsByName(n).length; });
        var subLine = esc(subs.join(', '));
        voiceSay('answer', '🔁 ' + esc(cmd.name) + ' 대신 <strong>' + subLine + '</strong>' + C.josa(subs[subs.length - 1], '을', '를') + ' 쓸 수 있어요.' +
          (haveSubs.length ? '<p class="hint">냉장고에 ' + esc(haveSubs.join(', ')) + C.josa(haveSubs[haveSubs.length - 1], '이', '가') + ' 있어요.</p>' : '<p class="hint">지금 냉장고에는 없어요.</p>'),
          { say: cmd.name + ' 대신 ' + subs.join(', ') + C.josa(subs[subs.length - 1], '을', '를') + ' 쓸 수 있어요.' + (haveSubs.length ? ' 냉장고에 ' + haveSubs.join(', ') + C.josa(haveSubs[haveSubs.length - 1], '이', '가') + ' 있어요.' : '') });
        return true;
      }
      case 'cook-time': {
        var opts = cmd.options || [];
        if (!opts.length) { voiceSay('unknown', '그건 시간을 아직 몰라요. "5분 타이머"처럼 말해 주세요.'); return false; }
        var mins = function (sec) { return sec % 60 ? Math.floor(sec / 60) + '분 ' + (sec % 60) + '초' : (sec / 60) + '분'; };
        var line = opts.length > 1 ? opts.map(function (o) { return o[0] + ' ' + mins(o[1]); }).join(', ') + '이에요.' : esc(opts[0][0]) + C.josa(opts[0][0], '은', '는') + ' ' + mins(opts[0][1]) + '쯤이에요.';
        voiceSay('answer', '⏱️ ' + (opts.length > 1 ? esc(cmd.label) + C.josa(cmd.label, '은', '는') + ' ' : '') + line + ' 물이 끓은 뒤부터 재요.', {
          buttons: opts.map(function (o) { return ['voice-try', '⏰ ' + (opts.length > 1 ? o[0] + ' ' : '') + mins(o[1]), (opts.length > 1 ? o[0] : cmd.label || o[0]) + ' ' + Math.round(o[1] / 60) + '분 타이머']; }),
          say: (opts.length > 1 ? cmd.label + C.josa(cmd.label, '은', '는') + ' ' : '') + line.replace(/<[^>]+>/g, '')
        });
        return true;
      }
      case 'plan-week': {
        var wp = activePlan();
        var wd = wp ? wp.days.filter(function (d) {
          if (!d.recipeId || d.date < today) return false;
          if (!cmd.weekend) return true;
          var dow = new Date(d.date + 'T00:00:00').getDay();
          return dow === 0 || dow === 6;
        }) : [];
        var wWord = cmd.weekend ? '주말' : '이번 주';
        if (!wd.length) { voiceSay('answer', wWord + ' 식단이 아직 없어요.', { buttons: [['voice-plan-make', '📅 식단 짜기', '']] }); return true; }
        var wl = wd.slice(0, 7).map(function (d) { var r = findRecipe(d.recipeId); return formatDate(d.date).replace(/^\d+월\s*/, '') + (mealLabel(d) ? ' ' + mealLabel(d) : '') + ' ' + (r ? r.name : '?'); });
        voiceSay('answer', '📅 ' + wWord + ' 식단이에요.<ul class="voice-list">' + wl.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>',
          { buttons: [['voice-nav', '식단 보기', 'plan']], say: wWord + ' 식단은 ' + wl.slice(0, 4).join(', ') + (wl.length > 4 ? ' 등이에요.' : '이에요.') });
        return true;
      }
      case 'decline': {
        ui.pendingCmd = null;
        voiceSay('answer', '🧊 알겠어요, 그대로 둘게요.', { say: '알겠어요, 그대로 둘게요.' });
        return true;
      }
      case 'accept': {
        // '좋아', '그걸로 할게': 방금 추천한 요리를 한 단계씩 같이 만들어요.
        if (ui.pendingCmd && ui.lastVoiceAnswer && ui.lastVoiceAnswer.intent === 'confirm') { ACTIONS['voice-confirm'](); return true; }
        var lastRec = ui.lastVoiceAnswer && ui.lastVoiceAnswer.intent === 'recommend' && ui.recSeen && ui.recSeen.length ? ui.recSeen[ui.recSeen.length - 1] : null;
        if (!lastRec) { voiceSay('answer', '좋아요! 무엇을 도와 드릴까요?', { next: ['오늘 뭐 먹지', '오늘 뭐 해야 돼'] }); return true; }
        ui.cookStep = { id: lastRec, i: 0 };
        ui.voiceIntent = 'step';
        voiceStep();
        return true;
      }
      case 'another': {
        // 방금 추천한 것 말고 다음 후보를 같은 조건으로
        if (!ui.recLast) return doVoice({ intent: 'recommend', text: cmd.text });
        return doVoice(Object.assign({}, ui.recLast, { another: true }));
      }
      case 'recommend': {
        if (!cmd.another) { ui.recSeen = []; ui.recLast = Object.assign({}, cmd); }
        var seen = ui.recSeen || [];
        // 오늘 식단이 있으면 그걸 먼저 알려 줘요.
        var tp = voicePlanIndex(0, null);
        var want = cmd.names || [];
        if (tp >= 0 && !cmd.another && !cmd.learned && !want.length && !cmd.maxMinutes && !cmd.taste && !cmd.without && !cmd.ready) return doVoice({ intent: 'plan-what', day: 0, meal: null });
        var recAll = C.matchRecipes(okRecipes(), state.items, today, soonDays(), D.SYNONYMS)
          .filter(function (x) { return x.have.length; })
          .filter(function (x) { return seen.indexOf(x.recipe.id) < 0; })
          .filter(function (x) { return !cmd.maxMinutes || x.recipe.minutes <= cmd.maxMinutes; })
          .filter(function (x) { return !cmd.taste || C.recipeTastes(x.recipe).indexOf(cmd.taste) >= 0; })
          // '장 안 보고 해 먹을 거': 더 살 재료가 없는 요리만
          .filter(function (x) { return !cmd.ready || !x.missing.length && !shortOf(x.recipe).length; })
          // '고기 없는 요리'·'두부 안 들어간 요리'
          .filter(function (x) { return !cmd.without || !hasAny(x.recipe, [].concat(cmd.without)); })
          // '김치로 뭐 해먹지': 말한 재료가 다 들어가는 요리만
          .filter(function (x) { return want.every(function (w) { return x.recipe.ingredients.some(function (i) { return i.indexOf(w) >= 0 || w.indexOf(i) >= 0; }); }); })
          // 즐겨찾는 요리는 재료가 거의 다 있으면(없는 게 1개 이하) 먼저 권해요.
          .sort(function (a, b) {
            var fa = isFav(a.recipe.name) && a.missing.length <= 1 ? 1 : 0, fb = isFav(b.recipe.name) && b.missing.length <= 1 ? 1 : 0;
            return b.urgentCount - a.urgentCount || fb - fa || a.missing.length - b.missing.length;
          });
        // '저녁 뭐 먹지'엔 끼니에 맞는 요리를. 재료나 맛을 말했으면 그걸 먼저 따라요.
        var recMeal = /아침|점심|저녁|아점|브런치|간식/.test(cmd.text || '') || !want.length && !cmd.taste && !cmd.maxMinutes;
        var m = (recMeal ? C.forMeal(recAll, C.mealAsked(cmd.text, new Date().getHours())) : recAll)[0];
        if (cmd.taste) ui.recipeTaste = cmd.taste; // '다른 요리'를 누르면 같은 맛으로 골라 둔 파먹기로 가요
        if (!m && cmd.taste) { voiceSay('answer', '지금 재료로 만들 ' + TASTE_WORD[cmd.taste] + ' 요리를 못 찾았어요.', { buttons: [['voice-nav', '요리 둘러보기', 'recipes']] }); return true; }
        if (!m && cmd.maxMinutes) { voiceSay('answer', cmd.maxMinutes + '분 안에 만들 요리를 못 찾았어요.', { buttons: [['voice-nav', '요리 둘러보기', 'recipes']] }); return true; }
        // 말한 재료가 모두 기한이 지났으면 요리를 못 찾은 게 아니라 기한 때문이라고 말해 줘요
        if (!m && want.length && !cmd.another && want.every(function (w) { return staleItem(w); })) return doVoice({ intent: 'item-ask', ask: 'keep', names: [want[0]], text: cmd.text });
        if (!m && want.length) { voiceSay('answer', esc(want.join(', ')) + C.josa(want[want.length - 1], '이', '가') + ' 다 들어가는 요리를 못 찾았어요.', { buttons: [['voice-nav', '요리 둘러보기', 'recipes']] }); return true; }
        if (!m && cmd.ready && !cmd.another) { voiceSay('answer', '더 사지 않고 만들 요리는 못 찾았어요. 한두 가지만 더 사면 되는 요리를 찾아볼까요?', { buttons: [['voice-nav', '요리 둘러보기', 'recipes']] }); return true; }
        if (!m && cmd.another) { voiceSay('answer', '더 추천할 요리가 없어요. 파먹기에서 둘러볼까요?', { buttons: [['voice-nav', '요리 둘러보기', 'recipes']] }); return true; }
        if (!m) { closeSheet(true); setView('recipes'); return true; }
        ui.recSeen = seen.concat([m.recipe.id]);
        ui.dishTalk = { id: m.recipe.id, at: Date.now() };
        var recShort = shortOf(m.recipe);
        var lackBuy = buyNames(m.missing.concat(recShort.map(function (x) { return x.ingredient; }))).filter(function (x) { return !inShoppingList(x); });
        var urgent = m.have.filter(function (h) { return h.urgent; }).map(function (h) { return h.item.name; });
        // 없는 재료와 기한이 지난 재료를 함께 말해 줘요. 같은 재료로 기한이 남은 게 있으면 지난 건 말하지 않아요.
        var lack = C.missingSay(m.missing, staleItem), oldSay = m.missing.some(staleItem);
        if (recShort.length) lack += (lack ? ' ' : '') + shortSay(recShort);
        if (oldSay) lack += ' 냄새·색을 먼저 확인하고, 이상하면 쓰지 마세요.';
        voiceSay('answer', C.dishEmoji(m.recipe.name) + ' <strong>' + esc(m.recipe.name) + '</strong> 어때요?' +
          (lack ? '<p class="hint">' + (oldSay ? '⚠️ ' : '🛒 ') + esc(lack) + '</p>' : '') +
          '<p class="hint">' + (cmd.maxMinutes ? '⏱️ 금방 돼요. ' : '') + (cmd.taste ? TASTE_WORD[cmd.taste] + ' 요리예요. ' : '') + (cmd.without ? esc([].concat(cmd.without).join(', ')) + C.josa([].concat(cmd.without).slice(-1)[0], '이', '가') + ' 안 들어가요. ' : '') + (cmd.ready ? '더 살 재료가 없어요. ' : '') + (isFav(m.recipe.name) ? '♥ 즐겨찾는 요리예요. ' : '') + (urgent.length ? esc(urgent.join(', ')) + C.josa(urgent[urgent.length - 1], '을', '를') + ' 먼저 써요. ' : '') + '재료 ' + m.have.length + '/' + m.recipe.ingredients.length + ' · ' + m.recipe.minutes + '분</p>',
          { buttons: [['voice-recipe', '레시피 보기', m.recipe.id]].concat(lackBuy.length ? [['voice-recipe-shop', '🛒 ' + lackBuy.length + '개 담기', m.recipe.id]] : [['voice-nav', '다른 요리', 'recipes']]),
            say: m.recipe.name + ' 어때요? ' + (urgent.length ? urgent.join(', ') + C.josa(urgent[urgent.length - 1], '을', '를') + ' 먼저 쓸 수 있어요.' : '') + (lack ? ' ' + lack : '') });
        return true;
      }
      case 'made-ask': {
        // '찌개 끓였어' → 어떤 찌개인지 되묻고, 지금 재료로 만들 만한 것부터 버튼으로 보여 줘요
        var mdMeal = /^(아침|점심|저녁)$/.test(cmd.kind), mdAll = C.matchRecipes(okRecipes(), state.items, today, soonDays(), D.SYNONYMS)
          .sort(function (a, b) { return a.missing.length - b.missing.length || b.urgentCount - a.urgentCount; });
        if (mdMeal) mdAll = C.forMeal(mdAll, C.mealAsked(cmd.kind));
        else if (!/^(요리|음식)$/.test(cmd.kind)) mdAll = mdAll.filter(function (x) { return C.isDishKind(cmd.kind, x.recipe.name) || x.recipe.name.slice(-cmd.kind.length) === cmd.kind; });
        var mdNames = mdAll.map(function (x) { return x.recipe.name; });
        // 오늘 식단에 있는 요리면 그걸 맨 앞에
        var mdPlan = mdMeal ? voicePlanIndex(0, { '아침': 'breakfast', '점심': 'lunch', '저녁': 'dinner' }[cmd.kind]) : -1;
        var mdDish = mdPlan >= 0 && state.plan.days[mdPlan].recipeId && findRecipe(state.plan.days[mdPlan].recipeId);
        if (mdDish) mdNames = [mdDish.name].concat(mdNames.filter(function (n) { return n !== mdDish.name; }));
        mdNames = mdNames.slice(0, 3);
        var mdSay = mdMeal || /^(요리|음식|도시락)$/.test(cmd.kind) ? '맛있었겠어요! 무엇을 만들었어요?' : '어떤 ' + ({ '면': '국수' }[cmd.kind] || cmd.kind) + C.josa({ '면': '국수' }[cmd.kind] || cmd.kind, '이었어요?', '였어요?');
        voiceSay('answer', '🍳 ' + mdSay + '<p class="hint">요리 이름을 말하면 쓴 재료를 빼 드려요.</p>', { buttons: mdNames.map(function (n) { return ['voice-try', C.dishEmoji(n) + ' ' + n, (cmd.when ? cmd.when + ' ' : '') + n + ' 해 먹었어']; }), say: mdSay });
        return true;
      }
      case 'dish-kind': {
        var dkFits = function (r) { return cmd.few ? r.ingredients.length <= cmd.few : cmd.quick ? r.minutes <= cmd.quick && !/라떼|스무디|화채/.test(r.name) : C.isDishKind(cmd.kind, r.name); };
        var dkAll = C.matchRecipes(okRecipes(), state.items, today, soonDays(), D.SYNONYMS).filter(function (x) { return dkFits(x.recipe); })
          .sort(function (a, b) { return a.missing.length - b.missing.length || b.urgentCount - a.urgentCount; });
        // 가진 재료가 하나도 없는 요리는 뒤에 붙여요.
        okRecipes().forEach(function (r) { if (dkFits(r) && !dkAll.some(function (x) { return x.recipe.id === r.id; })) dkAll.push({ recipe: r, have: [], missing: r.ingredients, urgentCount: 0 }); });
        var DK_OWN = { '도시락': ['🍱', '도시락 싸기 좋은 요리'], '안주': ['🍺', '안주로 좋은 요리'], '상차림': ['🎉', '상 차리기 좋은 요리'], '한 그릇': ['🍚', '한 그릇이면 되는 요리'] }[cmd.kind];
        var dkWord = cmd.few ? '재료 ' + cmd.few + '개면 되는 요리' : cmd.quick ? cmd.quick + '분이면 되는 요리' : DK_OWN ? DK_OWN[1] : cmd.kind === '면' ? '면 요리' : cmd.kind, dkOwn = cmd.few || cmd.quick || DK_OWN;
        if (!dkAll.length) { voiceSay('answer', esc(dkWord) + ' 레시피는 아직 없어요.', { buttons: [['voice-nav', '요리 둘러보기', 'recipes']], say: dkWord + ' 레시피는 아직 없어요.' }); return true; }
        var dkTop = dkAll.slice(0, dkOwn ? 6 : 4), dkPlan = cmd.day || cmd.meal ? (cmd.day || '오늘') + ' ' + (cmd.meal || '저녁') : '';
        var dkSay = dkWord + C.josa(dkWord, '은', '는') + ' ' + dkAll.length + '가지 있어요.' + (dkPlan ? ' 고르면 ' + dkPlan + ' 식단에 넣어요.' : '');
        voiceSay('answer', (cmd.few ? '🥕' : cmd.quick ? '⚡' : DK_OWN ? DK_OWN[0] : C.dishEmoji(dkTop[0].recipe.name)) + ' ' + esc(dkSay) + '<ul class="kind-list">' + dkTop.map(function (x) {
          var n = x.recipe.name, go = dkPlan ? ['voice-try', dkPlan + '은 ' + n + C.josa(n, '으로', '로') + ' 해줘'] : ['voice-recipe', x.recipe.id];
          return '<li><button data-action="' + go[0] + '" data-value="' + esc(go[1]) + '"><strong>' + esc(n) + '</strong> <span class="hint">' + (esc(C.lackShort(x.missing, staleItem, true)) || '재료 다 있음') + '</span></button></li>';
        }).join('') + '</ul>', {
          buttons: DK_OWN && dkAll.length > 6 ? [['voice-kind-taste', '파먹기에서 더 보기', { '도시락': 'box', '안주': 'snack', '상차림': 'party', '한 그릇': 'bowl' }[cmd.kind]]] : !dkOwn && dkAll.length > 4 ? [['voice-kind-all', dkAll.length + '가지 모두 보기', dkWord]] : [],
          say: dkSay + ' ' + dkTop.map(function (x) { return x.recipe.name; }).join(', ') + '.'
        });
        return true;
      }
      case 'list-ask': {
        var listLine, listBtn;
        if (cmd.what === 'shopping') {
          var todo = state.shopping.filter(function (x) { return !x.done; }).map(function (x) { return x.name; });
          listLine = todo.length ? '장보기에 ' + todo.length + '개 있어요: ' + todo.slice(0, 8).join(', ') + (todo.length > 8 ? ' 외 ' + (todo.length - 8) + '개' : '') + '.' : '장보기 목록이 비어 있어요.';
          // '고기 코너 왔어' → 그 코너에서 살 것만
          if (cmd.category) {
            var cor = (C.groupShopping(state.shopping.filter(function (x) { return !x.done; }), D.PRESETS).filter(function (g) { return g.category === cmd.category; })[0] || { items: [] }).items.map(function (x) { return x.name; });
            listLine = cmd.category + ' 코너에서 살 건 ' + (cor.length ? cor.length + '개예요: ' + cor.join(', ') + '.' : '없어요.') + (todo.length > cor.length ? ' 다른 코너에 ' + (todo.length - cor.length) + '개 있어요.' : '');
          }
          // '휴지 장보기에 있어?' → 그것부터 대답해요
          if (cmd.item && !/^(오늘|지금|내|우리|뭐|뭐가|혹시)$/.test(cmd.item)) listLine = cmd.item + C.josa(cmd.item, '은', '는') + ' 장보기에 ' + (inShoppingList(cmd.item) ? '있어요.' : '없어요.') + (todo.length ? ' 지금 ' + todo.length + '개 담겨 있어요.' : '');
          listBtn = ['voice-nav', '장보기 보기', 'shopping'];
        } else if (cmd.what === 'badges') {
          var bl = C.badges(state, today), bg = bl.filter(function (b) { return b.got; });
          var nb = C.nextBadge(bl);
          listLine = '배지를 ' + bl.length + '개 중 ' + bg.length + '개 모았어요' + (bg.length ? ': ' + bg.map(function (b) { return b.name; }).join(', ') : '') + '.' + (nb ? ' ' + nb.name + '까지 ' + (nb.goal - nb.n) + '번 남았어요.' : '');
          listBtn = ['voice-nav', '배지 보기', 'stats'];
        } else {
          // '음료'에는 우유도, '간식'에는 과일과 과자도 넣어 답해요
          var grp = cmd.group || (cmd.category === '음료' ? '마실 것' : cmd.category === '간편식' && /간식/.test(cmd.text || '') ? '간식' : '');
          var its = fridgeItems().filter(function (x) { return (!cmd.location || x.location === cmd.location) && (grp ? C.inGroup(grp, x) || !cmd.group && x.category === cmd.category : !cmd.category || x.category === cmd.category) && (!cmd.left || x.source === C.LEFTOVER || /^남은\s/.test(x.name)); }).sort(byLeft);
          var oldNames = its.filter(function (x) { var d = C.daysLeft(x, today); return d !== null && d < 0; }).map(function (x) { return x.name; }).filter(function (n, i, arr) { return arr.indexOf(n) === i; });
          var where = cmd.left ? '남은 음식은' : grp ? (grp === '단백질' ? '단백질이 많은 재료는' : grp + C.josa(grp, '은', '는')) : cmd.category ? cmd.category + C.josa(cmd.category, '은', '는') : cmd.location === 'freezer' ? '냉동실에' : cmd.location === 'pantry' ? '실온에' : cmd.location === 'fridge' ? '냉장실에' : '냉장고에';
          // 같은 재료가 여러 개면 이름은 한 번만
          var nm = its.map(function (x) { return x.name; }).filter(function (n, i, arr) { return arr.indexOf(n) === i; });
          listLine = nm.length ? where + ' ' + nm.length + '가지' + (its.length > nm.length ? '(' + its.length + '개)' : '') + ' 있어요. 급한 것부터 ' + nm.slice(0, 6).join(', ') + (nm.length > 6 ? ' 외 ' + (nm.length - 6) + '가지' : '') + '.' + (oldNames.length ? ' ' + oldNames.slice(0, 3).join(', ') + (oldNames.length > 3 ? ' 외 ' + (oldNames.length - 3) + '가지' : '') + C.josa(oldNames.length > 3 ? '가지' : oldNames[oldNames.length - 1], '은', '는') + ' 기한이 지났으니 먼저 확인하세요.' : '') : where + ' 아무것도 없어요.';
          listBtn = ['voice-nav', '냉장고 보기', 'fridge'];
        }
        voiceSay('answer', esc(listLine), { buttons: [listBtn], say: listLine });
        return true;
      }
      case 'today': {
        var its = fridgeItems();
        var urgentItems = its.filter(function (x) { return C.daysLeft(x, today) <= 1; }).map(function (x) { return x.name; });
        var soonItems = its.filter(function (x) { var d = C.daysLeft(x, today); return d > 1 && d <= soonDays(); }).map(function (x) { return x.name; });
        var parts = [];
        if (urgentItems.length) parts.push('오늘까지 먹을 것: ' + urgentItems.slice(0, 4).join(', ') + (urgentItems.length > 4 ? ' 외 ' + (urgentItems.length - 4) + '개' : ''));
        else if (soonItems.length) parts.push('곧 먹을 것: ' + soonItems.slice(0, 4).join(', '));
        else parts.push('급한 재료는 없어요');
        var pi = voicePlanIndex(0, null);
        if (pi >= 0) { var pr = findRecipe(state.plan.days[pi].recipeId); if (pr) parts.push('오늘 식단은 ' + pr.name); }
        var shopN = state.shopping.filter(function (x) { return !x.done; }).length;
        if (shopN) parts.push('장보기 ' + shopN + '개');
        if (budget()) { var bs = budgetNow(); parts.push(bs.over ? '이번 달 예산을 넘었어요' : '오늘 쓸 돈은 ' + won(bs.perDay)); }
        var line = parts.join('. ') + '.';
        voiceSay('answer', '☀️ ' + esc(line), { buttons: urgentItems.length || soonItems.length ? [['voice-nav', '냉장고 보기', 'fridge']] : [['voice-nav', '요리 보기', 'recipes']], say: line });
        return true;
      }
      case 'spend-top': {
        var tops = C.spendingByCategory(state.purchases, today.slice(0, 7), spendKind);
        if (!tops.length) { voiceSay('answer', '🐷 이번 달엔 적힌 식비가 없어요.'); return true; }
        var t0 = tops[0];
        var topLine = '이번 달엔 ' + t0.category + '에 제일 많이 썼어요. ' + won(t0.total) + ', 식비의 ' + Math.round(t0.share * 100) + '%예요.' +
          (tops[1] ? ' 다음은 ' + tops[1].category + ' ' + won(tops[1].total) + '.' : '');
        voiceSay('answer', '🐷 ' + esc(topLine), { buttons: [['voice-nav', '가계부 보기', 'stats']], say: topLine });
        return true;
      }
      case 'saved-ask': {
        var sv0 = C.rescuedSavings(state.history, today.slice(0, 7), state.purchases, D.SYNONYMS);
        var svLine = sv0.count ? '이번 달 기한이 가까운 재료 ' + sv0.count + '개를 버리지 않고 먹었어요.' + (sv0.amount ? ' 약 ' + won(sv0.amount) + '을 아꼈어요!' : '') :
          '이번 달엔 아직 구한 재료가 없어요. 기한이 가까운 재료를 먼저 먹으면 아낀 돈으로 쌓여요.';
        voiceSay('answer', (sv0.count ? '💚 ' : '🌱 ') + esc(svLine), { buttons: [['voice-nav', '기록 보기', 'stats']], say: svLine, next: ['급한 거로 뭐 해먹지', '이번 달 얼마나 버렸어'] });
        return true;
      }
      case 'buy-check': {
        // 살지 말지 망설일 때: 집에 얼마나 있는지, 기한이 언제인지, 장보기에 이미 있는지 알려 줘요.
        var bcHave = [], bcTxt = names.map(function (n) {
          var hs = itemsByName(n);
          if (!hs.length) return n + C.josa(n, '은', '는') + ' 집에 없어요.';
          bcHave.push(n);
          var first = hs.slice().sort(function (a, b) { return String(a.expiresAt || '9').localeCompare(String(b.expiresAt || '9')); })[0], left = C.daysLeft(first, today);
          return n + C.josa(n, '은', '는') + ' 집에 ' + hs.map(function (h) { return C.formatQty(h.qty, h.unit); }).join(', ') + ' 있어요' + (left === null ? '' : left < 0 ? '(기한이 ' + -left + '일 지났어요)' : left === 0 ? '(기한이 오늘까지예요)' : left <= 7 ? '(기한이 ' + C.daysText(left) + ' 남았어요)' : '') + '.';
        });
        var bcIn = names.filter(inShoppingList), bcAdd = names.filter(function (n) { return bcIn.indexOf(n) < 0; });
        var bcMsg = bcTxt.join(' ') + (bcIn.length ? ' ' + bcIn.join(', ') + C.josa(bcIn[bcIn.length - 1], '은', '는') + ' 장보기에 이미 있어요.' : '') + (bcAdd.length ? (bcHave.length ? ' 그래도 살까요?' : ' 장보기에 담을까요?') : '');
        voiceSay('answer', (cmd.sale ? '🏷️ ' : '🛒 ') + esc(bcMsg), { buttons: bcAdd.length ? [['voice-try', '🛒 장보기에 담기', bcAdd.join(', ') + ' 장보기에 담아 줘']] : [['voice-nav', '장보기 보기', 'shopping']], say: bcMsg });
        return true;
      }
      case 'dish-which': {
        // '찌개 재료 사야 돼' → 지금 있는 재료로 가까운 요리부터 골라요.
        var dwR = C.matchRecipes(eatRecipes().filter(function (r) { return (cmd.dishes || []).indexOf(r.name) >= 0; }), state.items, today, soonDays(), D.SYNONYMS).slice().sort(function (a, b) { return a.missing.length - b.missing.length; }).slice(0, 4);
        var dwQ = '어떤 ' + cmd.kind + ' 재료를 담을까요?';
        voiceSay('answer', C.dishEmoji(cmd.kind) + ' ' + esc(dwQ), { buttons: dwR.map(function (r) { var nm = (r.recipe || r).name; return ['voice-try', C.dishEmoji(nm) + ' ' + nm, nm + ' 재료 장보기에 담아 줘']; }), say: dwQ });
        return true;
      }
      case 'record-ask': {
        var rs = cmd.span, inR = function (d) { return typeof d === 'string' && (!rs || (d >= rs.from && d <= rs.to)); }, rl = rs ? rs.label + (rs.label === '올해' ? ' ' : '에 ') : '';
        var rKey = cmd.name && C.canonical(cmd.name, D.SYNONYMS);
        var rAny = (cmd.name && D.BROAD && D.BROAD[cmd.name] || []).map(function (n) { return C.canonical(n, D.SYNONYMS); });  // '고기'는 돼지고기·소고기까지
        var same = function (n) { var k = C.canonical(C.spendFood(n) || n, D.SYNONYMS); return !rKey || k === rKey || rAny.indexOf(k) >= 0 || String(n).split(/\s+/).some(function (w) { return C.normalize(w) === C.normalize(cmd.name); }); };
        var ledger = state.purchases.filter(function (p) { return p && inR(p.at) && same(p.name); }), recs;
        if (cmd.kind === 'buy') {
          // 가계부와 냉장고에 남은 것. 같은 날 같은 이름은 한 번만 세요.
          var rSeen = {};
          recs = ledger.filter(function (p) { return !/(배달|외식)/.test(p.name); }).concat(state.items.filter(function (it) { return inR(it.boughtAt) && same(it.name); }).map(function (it) { return { name: it.name, at: it.boughtAt }; }))
            .filter(function (x) { var k = x.at + '|' + C.canonical(x.name, D.SYNONYMS); if (rSeen[k]) return false; rSeen[k] = 1; return true; });
        } else if (cmd.kind === 'cook') recs = (state.cooked || []).filter(function (c) { return inR(c.at) && (!cmd.name || C.normalize(c.name) === C.normalize(cmd.name)); });
        else recs = state.history.filter(function (h) { return h.action === (cmd.kind === 'waste' ? 'wasted' : 'consumed') && inR(h.at) && same(h.name); });
        recs = recs.slice().sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
        var rDid = { buy: '샀어요', cook: '해 먹었어요', waste: '버렸어요', eat: '다 먹었어요' }[cmd.kind], rOf = { buy: '산', cook: '해 먹은', waste: '버린', eat: '다 먹은' }[cmd.kind];
        var rNm = cmd.name ? cmd.name + C.josa(cmd.name, '은', '는') + ' ' : '', rMsg;
        var rTip = cmd.kind === 'buy' && !/^(sum|total)$/.test(cmd.q) ? infoTip('냉장고에 남아 있는 재료와 가계부에 값을 적은 것만 세요. 값을 안 적고 다 먹은 재료는 빠질 수 있어요.') : cmd.kind === 'eat' ? infoTip('재료를 끝까지 다 먹었을 때만 기록돼요. 조금씩 먹은 것은 세지 않아요.') : '';
        if (cmd.unsaid) rTip = infoTip('누가·왜·어디서인지는 적어 두지 않아서 언제인지만 알려 드려요.');
        if (/^(sum|total)$/.test(cmd.q)) {
          var rSum = ledger.reduce(function (a, p) { return a + (p.price > 0 ? p.price : 0); }, 0), rN = ledger.filter(function (p) { return p.price > 0; }).length;
          rMsg = cmd.q === 'total' ? (rSum ? rl + '식비로 ' + won(rSum) + ' 썼어요.' : rl + '적힌 식비가 없어요.') : rSum ? rl + cmd.name + '에 ' + won(rSum) + ' 썼어요. ' + rN + '번 샀어요.' : rl + cmd.name + ' 값을 적은 기록이 없어요.';
        } else if (cmd.q === 'did') {
          // '우유 먹었다고 했지': 기록을 찾아 보여 주고, 없으면 지금 있는 것과 함께 물어요. 여기서는 아무것도 적지 않아요.
          var dRow = cmd.kind === 'cook' ? null : itemsByName(cmd.name)[0], dAgo = recs.length ? C.daysBetween(recs[0].at, today) : 0;
          var dDid = { buy: '샀다고', cook: '해 먹었다고', waste: '버렸다고', eat: '다 먹었다고' }[cmd.kind];
          rMsg = recs.length ? '네, ' + rNm + formatDate(recs[0].at).replace(/\s*\(.\)$/, '') + (dAgo === 0 ? '(오늘)' : '(' + dAgo + '일 전)') + '에 ' + dDid + ' 적혀 있어요.' : rNm + dDid + ' 적은 기록이 없어요.';
          if (dRow) rMsg += ' 지금 ' + D.locationLabel(dRow.location) + '에 ' + C.formatQty(dRow.qty, dRow.unit) + ' 있어요.';
          var dBtn = !recs.length && (dRow || cmd.kind === 'buy' || cmd.kind === 'cook') ? [['voice-try', '지금 적기', cmd.name + { buy: ' 샀어', cook: ' 해 먹었어', waste: ' 버렸어', eat: ' 먹었어' }[cmd.kind]]] : [];
          voiceSay('answer', { buy: '🛒 ', cook: '🍳 ', waste: '🗑️ ', eat: '😋 ' }[cmd.kind] + esc(rMsg) + rTip, { buttons: dBtn.concat([['voice-nav', '기록 보기', 'stats']]), say: rMsg, next: [] });
          return true;
        } else if (!recs.length) rMsg = rNm + rl + rOf + ' 기록이 없어요.';
        else if (cmd.q === 'top') {
          var rTop = countNames(recs), rTxt = nameList(rTop, 5);
          rMsg = rl + (rTop[0].n > 1 ? '가장 자주 ' : '') + rOf + ' 건 ' + rTxt + C.josa(rTxt.replace(/ 외 \d+개$/, ''), '이에요', '예요') + '.';
          if (/ 외 \d+개$/.test(rTxt)) rMsg = rl + (rTop[0].n > 1 ? '가장 자주 ' : '') + rOf + ' 건 ' + rTxt + '예요.';
        } else {
          var rAgo = C.daysBetween(recs[0].at, today), rDay = formatDate(recs[0].at).replace(/\s*\(.\)$/, '') + (rAgo === 0 ? '(오늘)' : rAgo > 0 ? '(' + rAgo + '일 전)' : '');
          rMsg = cmd.q === 'when' ? rNm + rl + rDay + '에 ' + (recs.length > 1 ? '마지막으로 ' : '') + rDid + '.' + (recs.length > 1 ? ' 모두 ' + recs.length + '번이에요.' : '') : rNm + rl + recs.length + '번 ' + rDid + '. ' + (recs.length > 1 ? '마지막은 ' : '') + rDay + (recs.length > 1 ? '이에요.' : '에요.');
          if (cmd.q === 'count' && recs.length === 1) rMsg = rNm + rl + '1번 ' + rDid + '. ' + rDay + '이에요.';
        }
        voiceSay('answer', { buy: '🛒 ', cook: '🍳 ', waste: '🗑️ ', eat: '😋 ' }[cmd.kind] + esc(rMsg) + rTip, { buttons: [['voice-nav', '기록 보기', 'stats']], say: rMsg });
        return true;
      }
      case 'bought-ask': {
        if (cmd.span) {
          var bs2 = cmd.span, inB = function (d) { return typeof d === 'string' && d >= bs2.from && d <= bs2.to; };
          // 냉장고에 남은 것 + 가계부에 적힌 것(배달·외식은 빼요). 같은 날 같은 이름은 한 번만 세요.
          var bSeen = {}, bAll = state.items.filter(function (it) { return inB(it.boughtAt); }).map(function (it) { return { name: it.name, at: it.boughtAt }; })
            .concat(state.purchases.filter(function (p) { return inB(p.at) && !/(배달|외식)/.test(p.name); }))
            .filter(function (x) { var k = x.at + '|' + C.normalize(x.name); if (bSeen[k]) return false; bSeen[k] = 1; return true; });
          var bCount = countNames(bAll), bText = nameList(bCount, 8);
          var bMsg2 = bCount.length ? bs2.label + '에 산 건 ' + bText + C.josa(bText, '이에요', '예요') + '.' : bs2.label + '에 산 기록이 없어요.';
          voiceSay('answer', '🛒 ' + esc(bMsg2) + (bCount.length ? infoTip('냉장고에 남아 있는 재료와 가계부에 값을 적은 것만 보여요. 값을 안 적고 다 먹은 재료는 빠질 수 있어요.') : ''), { buttons: [['voice-nav', '가계부 보기', 'stats']], say: bMsg2 });
          return true;
        }
        var bFrom = cmd.period === 'today' ? today : cmd.period === 'yesterday' ? C.addDays(today, -1) : cmd.period === 'twodays' ? C.addDays(today, -2) : C.addDays(today, -6);
        var bTo = cmd.period === 'yesterday' ? bFrom : cmd.period === 'twodays' ? bFrom : today;
        var bWhen = { today: '오늘', yesterday: '어제', twodays: '그제', week: '이번 주에' }[cmd.period] || '이번 주에';
        var bl = state.items.filter(function (it) { return C.isISODate(it.boughtAt) && it.boughtAt >= bFrom && it.boughtAt <= bTo; });
        if (!bl.length) { voiceSay('answer', '🛒 ' + bWhen + ' 산 재료가 냉장고에 없어요.', { say: bWhen + ' 산 재료가 냉장고에 없어요.', next: ['냉장고에 뭐 있어', '장보기 뭐 있어'] }); return true; }
        var bNames = [];
        bl.forEach(function (it) { if (bNames.indexOf(it.name) < 0) bNames.push(it.name); });
        var bShow = bNames.slice(0, 6).join(', ') + (bNames.length > 6 ? ' 외 ' + (bNames.length - 6) + '개' : '');
        var bMsg = bWhen + ' 산 건 ' + bShow + C.josa(bShow, '이에요', '예요') + '.';
        voiceSay('answer', '🛒 ' + esc(bMsg), { buttons: [['voice-nav', '냉장고 보기', 'fridge']], say: bMsg, next: ['곧 상하는 거 뭐야', '이걸로 뭐 해먹지'] });
        return true;
      }
      case 'waste-ask': {
        var wFrom = cmd.period === 'week' ? C.addDays(today, -6) : today.slice(0, 8) + '01';
        var wl = state.history.filter(function (h) { return h.action === 'wasted' && typeof h.at === 'string' && (cmd.year ? h.at.slice(0, 4) === String(cmd.year) && h.at <= today : cmd.month ? h.at.slice(0, 7) === cmd.month.ym : h.at >= wFrom && h.at <= today); });
        var wWhen = cmd.year ? (cmd.year === Number(today.slice(0, 4)) ? '올해' : '작년') : cmd.month ? cmd.month.label : cmd.period === 'week' ? '이번 주' : '이번 달';
        if (!wl.length) { voiceSay('answer', '🌱 ' + wWhen + '에는 버린 재료가 없어요. 잘하고 있어요!', { say: wWhen + '에는 버린 재료가 없어요.' }); return true; }
        var wc = {};
        wl.forEach(function (h) { wc[h.name] = (wc[h.name] || 0) + 1; });
        var top = Object.keys(wc).sort(function (a, b) { return wc[b] - wc[a]; }).slice(0, 3);
        var wMoney = wl.reduce(function (a, h) { return a + (h.price || 0); }, 0);
        var wList = top.map(function (n) { return n + (wc[n] > 1 ? ' ' + wc[n] + '번' : ''); }).join(', ');
        var wMsg = wWhen + ' ' + wl.length + '번 버렸어요. 자주 버린 건 ' + wList + C.josa(wList, '이에요', '예요') + '.' + (wMoney ? ' 약 ' + won(wMoney) + '어치예요.' : '');
        voiceSay('answer', '🗑️ ' + esc(wMsg), { buttons: [['voice-nav', '기록 보기', 'stats']], say: wMsg, next: ['곧 상하는 거 뭐야', '이번 주 어땠어'] });
        return true;
      }
      case 'summary': {
        var from = cmd.period === 'month' ? today.slice(0, 8) + '01' : C.addDays(today, -6);
        var inP = function (d) { return typeof d === 'string' && (cmd.month ? d.slice(0, 7) === cmd.month.ym : d >= from && d <= today); };
        var ate = state.history.filter(function (h) { return h.action === 'consumed' && inP(h.at); }).length;
        var threw = state.history.filter(function (h) { return h.action === 'wasted' && inP(h.at); }).length;
        var cookedN = state.cooked.filter(function (c) { return inP(c.at); }).length;
        var spentN = state.purchases.reduce(function (a, p) { return p && p.price > 0 && inP(p.at) ? a + p.price : a; }, 0);
        var lbl = cmd.month ? cmd.month.label : cmd.period === 'month' ? '이번 달' : '최근 일주일';
        var mood = !ate && !threw ? '🐣' : threw === 0 ? '🌟' : threw <= ate / 4 ? '😊' : '🥲';
        var line = lbl + ' 동안 재료 ' + ate + '개를 먹고 ' + threw + '개를 버렸어요. 요리 ' + cookedN + '번, 식비 ' + won(spentN) + '.' +
          (threw === 0 && ate ? ' 하나도 안 버렸어요, 최고예요!' : threw > ate / 4 ? ' 기한 알림을 자주 보면 덜 버릴 수 있어요.' : '');
        voiceSay('answer', mood + ' ' + esc(line), { buttons: [['voice-nav', '기록 보기', 'stats']], say: line });
        return true;
      }
      case 'confirm': {
        var cc = cmd.cmd || {};
        var cn = (cc.names || cc.lines || (cc.name ? [cc.name] : [])).join(', ');
        var cAmt = cc.amount && cc.amountUnit ? ' ' + C.formatQty(cc.amount, cc.amountUnit) : '';
        var cq = {
          waste: cn + cAmt + ' 버린 걸로 적을까요?', eat: cn + cAmt + ' 먹은 걸로 할까요?', 'item-remove': cn + ' 냉장고에서 뺄까요?', freeze: cn + ' 냉동실로 옮길까요?',
          move: cn + ' 옮길까요?', 'shop-remove': '장보기에서 ' + cn + ' 뺄까요?', 'shop-done': cn + ' 산 걸로 표시할까요?', 'shop-done-all': '장보기를 모두 산 걸로 표시할까요?',
          'shop-clear': '장보기 목록을 비울까요?', 'plan-empty': '식단을 지울까요?', 'plan-clear': '식단을 지울까요?', 'soon-set': '모든 재료의 알림을 기한 ' + cc.days + '일 전부터로 바꿀까요?', cook: cn + ' 요리한 걸로 적을까요?',
          fav: cn + C.josa(cn, '을', '를') + ' 즐겨찾기에 담을까요?', hide: '다음부터 ' + cn + C.josa(cn, '을', '를') + ' 추천에서 뺄까요?',
          undo: '방금 한 걸 되돌릴까요?', add: '냉장고에 ' + cn + ' 넣을까요?', 'shop-add': '장보기에 ' + cn + ' 담을까요?', 'waste-expired': '기한 지난 재료를 모두 버린 걸로 적을까요?',
          timer: '타이머를 끌까요?', 'qty-set': cc.qty != null ? cn + C.josa(cn || '재료', '을', '를') + ' ' + C.formatQty(cc.qty, cc.unit || '') + C.josa(C.formatQty(cc.qty, cc.unit || ''), '으로', '로') + ' 고칠까요?' : cn + ' 개수를 고칠까요?', rename: cc.newName ? cn + ' 이름을 ' + cc.newName + C.josa(cc.newName, '으로', '로') + ' 바꿀까요?' : cn + ' 이름을 바꿀까요?',
          expiry: cc.date ? cn + ' 기한을 ' + formatDate(cc.date) + C.josa(formatDate(cc.date), '으로', '로') + ' 바꿀까요?' : cc.extendDays ? cn + ' 기한을 ' + cc.extendDays + '일 늘릴까요?' : cn + ' 기한을 바꿀까요?',
          spend: (cc.name ? cc.name + ' ' : '') + (cc.amount ? won(cc.amount) + C.josa(won(cc.amount), '을', '를') + ' ' : '') + '가계부에 적을까요?', budget: cc.amount ? '한 달 식비를 ' + won(cc.amount) + C.josa(won(cc.amount), '으로', '로') + ' 정할까요?' : '한 달 식비를 정할까요?',
          'plan-set': (function () { var dw = cc.day === 0 ? '오늘' : cc.day === 1 ? '내일' : cc.day === 2 ? '모레' : ''; var mw = { breakfast: '아침', lunch: '점심', dinner: '저녁' }[cc.meal] || ''; return (dw || mw ? (dw + ' ' + mw).trim() + ' 메뉴를 ' : '식단에 ') + (cn || '그 요리') + (dw || mw ? C.josa(cn || '요리', '으로', '로') + ' 정할까요?' : C.josa(cn || '요리', '을', '를') + ' 넣을까요?'); })()
        }[cc.intent] || '그렇게 할까요?';
        ui.pendingCmd = cc;
        voiceSay('answer', '<p class="voice-head">🤔 ' + esc(cq.replace(/^\s+/, '')) + '</p>', { buttons: [['voice-confirm', '✅ 네, 해 주세요', '']], say: cq });
        return true;
      }
      case 'chat': {
        // '장보기 지워졌어'·'식단 왜 지워졌어' → 지우지 않고, 실수였다면 되돌리는 방법을 알려 줘요.
        if (cmd.kind === 'lost') { voiceSay('answer', '🧊 방금 지운 거라면 "되돌려 줘"라고 말해 주세요. 바로 전으로 돌려 놓을게요.', { say: '방금 지운 거라면 되돌려 줘라고 말해 주세요.', next: ['되돌려 줘'] }); return true; }
        // '장보기 지우는 법'·'어떻게 지워' → 지우지 않고 어떻게 말하면 되는지만 알려 줘요.
        if (cmd.kind === 'which') { voiceSay('answer', '🤔 어떤 재료인지 말해 주세요. 예: "' + esc(cmd.example) + '"', { say: '어떤 재료인지 말해 주세요.' }); return true; }
        if (cmd.kind === 'used') { voiceSay('answer', '🍳 사서 바로 쓴 건 냉장고를 바꾸지 않았어요. 남은 게 있으면 "' + esc(cmd.example) + '"처럼 말해 주세요.', { say: '사서 바로 쓴 건 냉장고를 바꾸지 않았어요. 남은 게 있으면 말해 주세요.' }); return true; }
        if (cmd.kind === 'outside') { voiceSay('answer', '🍽️ 밖에서 먹은 건 냉장고에서 빼지 않았어요. 집 냉장고 걸 먹었다면 "' + esc(cmd.example) + '"라고 말해 주세요.', { say: '밖에서 먹은 건 냉장고에서 빼지 않았어요.' }); return true; }
        if (cmd.kind === 'others' || cmd.kind === 'past') {
          var ohM = (cmd.kind === 'others' ? '다른 집 이야기라' : '예전 이야기라') + ' 우리 냉장고는 그대로 뒀어요.';
          voiceSay('answer', '🏠 ' + ohM + ' 지금 우리 집 일이면 "' + esc(cmd.example) + '"라고 말해 주세요.', { say: ohM });
          return true;
        }
        if (cmd.kind === 'howto') { voiceSay('answer', '🧊 지우고 싶을 때 "' + esc(cmd.example) + '"라고 말하면 돼요. 지금은 아무것도 지우지 않았어요.', { say: cmd.example + '라고 말하면 돼요.' }); return true; }
        if (cmd.kind === 'nevermind') { voiceSay('answer', '🧊 알겠어요, 그대로 둘게요.', { say: '알겠어요, 그대로 둘게요.' }); return true; }
        var GREET = { aside: ['🧊', '냉장고 얘기는 아닌 것 같아서 그대로 뒀어요.', ['오늘 뭐 먹지', '급한 거 뭐 있어']],  newyear: ['🌅', '새해 복 많이 받으세요! 올해도 냉장고는 제가 지킬게요.', ['떡국 만드는 법', '오늘 뭐 먹지']], xmas: ['🎄', '메리 크리스마스! 맛있는 거 드세요.', ['손님 초대 요리 추천해 줘', '오늘 뭐 먹지']], holiday: ['🌕', '즐거운 명절 보내세요! 남은 음식은 제가 챙길게요.', ['남은 음식 뭐 있어', '오늘 뭐 먹지']], home: ['🏠', '잘 다녀오셨어요! 저녁거리 골라 드릴까요?', ['오늘 뭐 먹지', '마트 다녀왔어']], away: ['👋', '잘 다녀오세요! 냉장고는 제가 지킬게요.', ['장보기 목록 보여 줘', '곧 끝나는 거 뭐야']] }[cmd.kind];
        if (GREET) { voiceSay('answer', GREET[0] + ' ' + esc(GREET[1]), { say: GREET[1], next: GREET[2] }); return true; }
        var hi = cmd.kind === 'hello' ? '안녕하세요! 냉장고 지킴이예요. 무엇을 도와 드릴까요?' :
          cmd.kind === 'who' ? '저는 냉장고지기예요. 재료 기한을 챙기고, 있는 재료로 뭘 해 먹을지 같이 골라요.' :
          cmd.kind === 'bye' ? '푹 쉬세요! 내일도 냉장고는 제가 지킬게요.' :
          cmd.kind === 'praise' ? '헤헤, 고마워요! 냉장고는 제가 잘 지킬게요.' :
          cmd.kind === 'bored' ? '그럼 냉장고 털기 놀이 어때요? 곧 끝나는 재료로 만들 요리를 골라 드릴게요.' :
          '천만에요! 언제든 불러 주세요.';
        voiceSay('answer', '🧊 ' + esc(hi), { say: hi, next: cmd.kind === 'bored' ? ['냉장고 털기', '곧 끝나는 거 뭐야'] : ['오늘 뭐 먹지', '오늘 뭐 해야 돼'] });
        return true;
      }
      case 'repeat': {
        var la = ui.lastVoiceAnswer;
        if (!la) { voiceSay('answer', '아직 드린 대답이 없어요. 무엇이든 물어봐 주세요.', { say: '아직 드린 대답이 없어요.' }); return true; }
        ui.voiceIntent = la.intent;
        voiceSay('answer', la.html, la.extra);
        return true;
      }
      case 'step': {
        if (ui.cookStep && cmd.op === 'next' && /다\s*했/.test(cmd.text || '')) {
          var lr = findRecipe(ui.cookStep.id);
          if (lr && ui.cookStep.i >= lr.steps.length - 1) { ACTIONS['voice-cook']({ dataset: { value: lr.id } }); return true; }
        }
        if (cmd.op === 'stop') {
          ui.cookStep = null;
          try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
          voiceSay('answer', '읽기를 멈췄어요. 다시 듣고 싶으면 "만드는 법 읽어줘"라고 해 주세요.', { say: '알겠어요.' });
          return true;
        }
        if (!ui.cookStep) {
          voiceSay('answer', '먼저 "된장찌개 만드는 법 읽어줘"처럼 말해 주세요. 한 단계씩 읽어 드릴게요.');
          return true;
        }
        var sr = findRecipe(ui.cookStep.id);
        var sn = sr ? sr.steps.length : 0;
        if (cmd.op === 'next') ui.cookStep.i = Math.min(sn - 1, ui.cookStep.i + 1);
        else if (cmd.op === 'prev') ui.cookStep.i = Math.max(0, ui.cookStep.i - 1);
        else if (cmd.op === 'first') ui.cookStep.i = 0;
        voiceStep();
        return true;
      }
      case 'timer': {
        var tmNamed = timersNamed(cmd.text), tmAll = /(다|모두|전부|전체|싹)/.test(String(cmd.text || '').replace(/타이머/g, ''));
        if (cmd.op === 'cancel') {
          if (!cookTimers.length) { voiceSay('answer', '켜진 타이머가 없어요.'); return true; }
          if (cookTimers.length > 1 && !tmAll && tmNamed.length !== 1) {
            voiceSay('answer', '⏰ 어떤 타이머를 끌까요?', { say: '어떤 타이머를 끌까요?', next: ['타이머 다 꺼줘'], buttons: cookTimers.map(function (t) { return ['voice-timer-off', timerName(t), String(t.slot)]; }) });
            return true;
          }
          var tmOff = tmNamed.length === 1 && !tmAll ? tmNamed : cookTimers.slice();
          tmOff.forEach(function (t) { timerStop(t, true); });
          var tmMsg = tmOff.length > 1 ? '타이머 ' + tmOff.length + '개를 모두 껐어요.' : (tmOff[0].label ? tmOff[0].label + ' ' : '') + '타이머를 껐어요.';
          voiceSay('answer', '⏰ ' + esc(tmMsg), { say: tmMsg });
          return true;
        }
        if (cmd.op === 'ask') {
          if (!cookTimers.length) { voiceSay('answer', '켜진 타이머가 없어요. "타이머 10분"처럼 말해 보세요.', { say: '몇 분으로 맞출까요? 타이머 10분처럼 말해 보세요.' }); return true; }
          var tmAsk = (tmNamed.length ? tmNamed : cookTimers).map(function (t) { return (t.label ? t.label + ' ' : cookTimers.length > 1 ? timerWords(t.total) + ' 타이머 ' : '') + timerWords(Math.ceil(timerLeft(t))); }).join(', ') + ' 남았어요.';
          voiceSay('answer', '⏰ ' + esc(tmAsk), { say: tmAsk });
          return true;
        }
        var tw = timerWords(cmd.seconds);
        if (!timerStart(cmd.seconds, cmd.label, ui.voiceSpeak)) { voiceSay('answer', '타이머는 ' + TIMER_MAX + '개까지 켤 수 있어요. 하나를 끄고 다시 말해 주세요.'); return false; }
        voiceSay('answer', '⏰ ' + (cmd.label ? esc(cmd.label) + ' ' : '') + tw + ' 타이머를 맞췄어요. 끝나면 알려 드릴게요.', { say: tw + ' 타이머를 맞췄어요.' });
        return true;
      }
      case 'theme': {
        setTheme(cmd.theme);
        var thMsg = cmd.theme === 'dark' ? '🌙 화면을 어둡게 했어요.' : cmd.theme === 'light' ? '☀️ 화면을 밝게 했어요.' : '화면을 휴대폰 설정에 맞췄어요.';
        voiceSay('answer', thMsg, { say: thMsg.replace(/^\S+\s/, '') });
        return true;
      }
      case 'soon-set': {
        if (!cmd.days) { voiceSay('unknown', '며칠로 할까요? 1일부터 7일까지 정할 수 있어요. 예: "임박 기준 3일로"'); return false; }
        state.settings.soonDays = Math.min(7, Math.max(1, cmd.days));
        persist(); render();
        voiceSay('done', '⏰ 이제 유통기한이 ' + state.settings.soonDays + '일 안으로 남으면 "곧 끝나요"로 보여 줘요.');
        return true;
      }
      case 'text-big': case 'text-normal': {
        var big = cmd.intent === 'text-big';
        setBigText(big);
        voiceSay('answer', big ? '🔎 글씨를 크게 했어요. 원래대로 하려면 "글씨 작게 해줘"라고 하세요.' : '글씨를 원래 크기로 했어요.', { say: big ? '글씨를 크게 했어요.' : '글씨를 원래 크기로 했어요.' });
        return true;
      }
      case 'speak-rate': {
        var rv = { slow: 0.8, fast: 1.25, normal: 1 }[cmd.rate] || 1;
        try { localStorage.setItem('fridge-keeper/rate', String(rv)); } catch (e) {}
        voiceSay('answer', { slow: '🐢 천천히 말할게요.', fast: '🐇 조금 빨리 말할게요.', normal: '보통 빠르기로 말할게요.' }[cmd.rate] || '보통 빠르기로 말할게요.');
        return true;
      }
      case 'speak-on': case 'speak-off': {
        var want = cmd.intent === 'speak-on';
        if (speakOn() !== want) ACTIONS['voice-speak-toggle']();
        voiceSay('answer', want ? '🔊 소리로 대답할게요.' : '🔇 소리 대답을 껐어요. 글로만 보여 드려요.', { say: want ? '소리로 대답할게요.' : '' });
        return true;
      }
      case 'plan-pick': {
        // 재료만 말했으면 그 재료가 들어가는 요리를 셋까지 보여 주고, 누른 요리를 그 끼니에 넣어요
        var ppAt = dayWord(cmd.day) + ' ' + C.MEAL_LABEL[cmd.meal], ppNames = cmd.names.join(', ');
        var ppD = C.addDays(today, cmd.day).split('-'), ppDay = Number(ppD[1]) + '월 ' + Number(ppD[2]) + '일';
        if (cmd.day < 0) { voiceSay('answer', esc(ppAt) + '은 이미 지난 날이에요.'); return true; }
        var ppAll = C.matchRecipes(okRecipes(), state.items, today, soonDays(), D.SYNONYMS).filter(function (x) {
          return cmd.names.every(function (w) { return x.recipe.ingredients.some(function (i) { return i.indexOf(w) >= 0 || w.indexOf(i) >= 0; }); });
        }).sort(function (a, b) { return a.missing.length - b.missing.length || b.urgentCount - a.urgentCount; });
        ppAll = C.pickVaried(C.forMeal(ppAll, cmd.meal), 3);
        if (!ppAll.length) { voiceSay('answer', esc(ppNames) + C.josa(ppNames, '이', '가') + ' 들어가는 요리를 못 찾았어요.', { buttons: [['voice-nav', '요리 둘러보기', 'recipes']] }); return true; }
        voiceSay('answer', esc(ppAt) + '에 <strong>' + esc(ppNames) + '</strong> 요리를 넣을게요. 어떤 걸로 할까요?', {
          buttons: ppAll.map(function (x) { return ['voice-try', C.dishEmoji(x.recipe.name) + ' ' + x.recipe.name, ppDay + ' ' + C.MEAL_LABEL[cmd.meal] + '은 ' + x.recipe.name + C.josa(x.recipe.name, '으로', '로') + ' 해 줘']; }),
          say: ppAt + '에 넣을 요리를 골라 주세요. ' + ppAll.map(function (x) { return x.recipe.name; }).join(', ')
        });
        return true;
      }
      case 'plan-set': {
        var plan = activePlan();
        var date = C.addDays(today, cmd.day || 0);
        var idx = -1;
        if (plan) plan.days.forEach(function (d, i) { if (idx < 0 && d.date === date && !d.done && (!cmd.meal || (d.meal || 'dinner') === cmd.meal)) idx = i; });
        // 칸이 없으면(식단을 안 짰거나 그 끼니를 안 넣는 설정이어도) 그 한 끼만 만들어 넣어요.
        var slotMeal = idx >= 0 ? plan.days[idx].meal : cmd.meal;
        var nextPlan = (cmd.day || 0) < 0 ? null : C.planPut(state.plan, today, date, slotMeal, { recipeId: cmd.recipeId, label: cmd.name });
        if (!nextPlan) {
          voiceSay('answer', esc(dayWord(cmd.day) + (cmd.meal ? ' ' + C.MEAL_LABEL[cmd.meal] : '')) + ((cmd.day || 0) < 0 ? '은 이미 지난 날이에요.' : ' 식단은 이미 먹었다고 기록했어요.'));
          return true;
        }
        idx = nextPlan.days.map(planKey).indexOf(C.slotKey(date, slotMeal));
        closeSheet(true);
        commit(function () { state.plan = nextPlan; }, { msg: '🎙️ ' + dayWord(cmd.day) + (cmd.meal ? ' ' + C.MEAL_LABEL[cmd.meal] : mealLabel(nextPlan.days[idx]) ? ' ' + mealLabel(nextPlan.days[idx]) : '') + ' 메뉴를 ' + cmd.name + C.josa(cmd.name, '으로', '로') + ' 정했어요. 📌 고정' });
        return true;
      }
      case 'check': closeSheet(true); setView('fridge'); startCheck(); return true;
      case 'waste-expired': {
        var gone = fridgeItems().filter(function (x) { return C.daysLeft(x, today) < 0; });
        if (!gone.length) { voiceSay('answer', '🌟 기한 지난 재료가 없어요!', { say: '기한 지난 재료가 없어요.' }); return true; }
        closeSheet(true);
        // '정리해 줘'는 버리라는 말이 아닐 수 있어서 재료마다 골라요
        if (/정리/.test(cmd.text || '') && !/버[려렸리]|정리했/.test(cmd.text)) { setView('fridge'); openSweep(); return true; }
        sweepExpired(gone, '🎙️ ');
        return true;
      }
      case 'fridge-switch': {
        if (state.fridges.length < 2) { voiceSay('answer', '냉장고가 하나예요. 설정 › 내 냉장고에서 더 만들 수 있어요.', { buttons: [['voice-settings', '설정 열기', '']] }); return true; }
        var target = cmd.all ? 'all' : null;
        if (!target && cmd.name) state.fridges.forEach(function (f) { if (f.name === cmd.name) target = f.id; });
        if (!target && cmd.order) {
          if (!state.fridges[cmd.order - 1]) { voiceSay('answer', '냉장고가 ' + state.fridges.length + '개예요. ' + state.fridges.map(function (f, i) { return (['첫', '두', '세', '네', '다섯'][i] || (i + 1)) + ' 번째 ' + esc(f.name); }).join(', ') + '예요.'); return true; }
          target = state.fridges[cmd.order - 1].id;
        }
        if (!target) {
          // 이름을 안 말하면 다음 냉장고로 넘겨요.
          var curF = currentFridge();
          var ids = state.fridges.map(function (f) { return f.id; });
          target = ids[(ids.indexOf(curF) + 1) % ids.length] || ids[0];
        }
        closeSheet(true); setView('fridge');
        ACTIONS['pick-fridge']({ dataset: { value: target } });
        return true;
      }
      case 'shop-pick': {
        var bkK = C.broadKey(names[0], D);
        var bkL = state.shopping.filter(function (x) { return !x.done && broadOf(x) === bkK; })[0];
        closeSheet(true); setView('shopping');
        openBroad(bkK, bkL ? bkL.id : '');
        return true;
      }
      case 'shop-cost': {
        var scT = state.shopping.filter(function (x) { return !x.done; }), scD = state.shopping.filter(function (x) { return x.done; });
        if (!scT.length && !scD.length) { voiceSay('answer', '🛒 장보기 목록이 비어 있어요.'); return true; }
        var scSum = function (l) { return l.reduce(function (a, x) { return a + (lineCost(x) || 0); }, 0); };
        var scNo = scT.concat(scD).filter(function (x) { return !lineCost(x); }).length;
        var scB = budgetNow(), scAll = scSum(scT) + scSum(scD);
        var scSay = '목록을 다 사면 약 ' + won(scAll) + '이에요.' + (scD.length && scT.length ? ' 담은 것 ' + won(scSum(scD)) + ', 남은 것 ' + won(scSum(scT)) + '이에요.' : '') + (scNo ? ' 값을 모르는 ' + scNo + '개는 뺐어요.' : '') +
          (scB ? ' 이번 달 남은 식비는 ' + won(scB.left) + '이에요.' : '');
        voiceSay('answer', '🧮 ' + esc(scSay), { say: scSay, buttons: [['voice-nav', '장보기 보기', 'shopping']] });
        return true;
      }
      case 'shop-top': {
        var tpK = C.canonical(shopBase(names[0]) || names[0], D.SYNONYMS);
        closeSheet(true); setView('shopping');
        commit(function () {
          // 이미 담았다고 체크한 것이면 그 줄을 다시 살 것으로 올려요(두 줄이 되지 않게).
          var same = state.shopping.filter(function (x) { return C.canonical(shopBase(x.name) || x.name, D.SYNONYMS) === tpK; });
          var hit = same.filter(function (x) { return !x.done; })[0] || same[0] || { id: C.uid(), name: names[0], done: false, addedAt: Date.now() };
          state.shopping = [Object.assign({}, hit, { done: false })].concat(state.shopping.filter(function (x) { return x !== hit; }));
        }, { msg: '🎙️ 장보기 맨 위에 ' + names[0] + C.josa(names[0], '을', '를') + ' 올렸어요.' });
        return true;
      }
      case 'shop-stock-all': {
        // 체크한 게 없으면 예전처럼 구매내역 가져오기를 열어요.
        if (!stockPlan(state.shopping.filter(function (x) { return x.done; })).items.length) return doVoice({ intent: 'import', text: cmd.text });
        closeSheet(true); setView('shopping'); ACTIONS['shop-stock-all']();
        return true;
      }
      case 'shop-clear-done': {
        var doneN = state.shopping.filter(function (x) { return x.done; }).length;
        if (!doneN) { voiceSay('answer', '🛒 체크한 줄이 없어요. 산 건 "양파 샀어"라고 말하면 냉장고에 넣고 지워 줘요.'); return true; }
        closeSheet(true);
        commit(function () { state.shopping = state.shopping.filter(function (x) { return !x.done; }); }, { msg: '🎙️ 장보기에서 산 것 ' + doneN + '개를 지웠어요.' });
        return true;
      }
      case 'shop-clear': {
        var left = state.shopping.length;
        if (!left) { voiceSay('answer', '장보기 목록이 이미 비어 있어요.'); return true; }
        // '대파 빼고 장보기 다 지워 줘' → 대파는 남겨요. 목록에 없는 이름이면 지우지 않고 알려 줘요.
        if (cmd.except && cmd.except.length) {
          var kk = cmd.except.map(function (n) { return C.canonical(n, D.SYNONYMS); });
          var stayS = state.shopping.filter(function (x) { return kk.indexOf(C.canonical(x.name, D.SYNONYMS)) >= 0 || kk.indexOf(C.canonical(shopBase(x.name), D.SYNONYMS)) >= 0; });
          var en = cmd.except.join(', ');
          if (!stayS.length) { voiceSay('answer', esc(en) + C.josa(en, '은', '는') + ' 장보기 목록에 없어서 아무것도 지우지 않았어요.'); return true; }
          if (stayS.length === left) { voiceSay('answer', '장보기에는 ' + esc(en) + '만 있어요.'); return true; }
          closeSheet(true);
          commit(function () { state.shopping = stayS; }, { msg: '🎙️ 장보기에서 ' + en + '만 남기고 ' + (left - stayS.length) + '개를 지웠어요.' });
          return true;
        }
        closeSheet(true);
        commit(function () { state.shopping = []; }, { msg: '🎙️ 장보기 목록 ' + left + '개를 모두 지웠어요.' });
        return true;
      }
      case 'plan-days':
        closeSheet(true); setView('plan');
        ACTIONS['plan-days']({ dataset: { value: String(cmd.days || 7) } });
        showToast('📅 식단을 ' + (cmd.days || 7) + '일치로 바꿨어요.');
        return true;
      case 'plan-make': closeSheet(true); setView('plan'); ACTIONS['plan-make']({ taste: cmd.taste || null, without: cmd.without || null, use: cmd.use || null, days: cmd.days || null }); return true;
      case 'plan-without': {
        var pwP = activePlan(), pwW = cmd.without.join(', '), pwJ = C.josa(cmd.without[cmd.without.length - 1], '이', '가');
        if (!pwP) { voiceSay('answer', '아직 식단이 없어요.', { buttons: [['voice-plan-make', '📅 식단 짜기', '']] }); return true; }
        var pwHit = pwP.days.filter(function (d) { var r = !d.done && d.date >= today && d.recipeId && findRecipe(d.recipeId); return r && hasAny(r, cmd.without); });
        if (!pwHit.length) { voiceSay('answer', '식단에 ' + esc(pwW) + pwJ + ' 들어간 요리가 없어요.'); return true; }
        ui.planWithout = (ui.planWithout || []).concat(cmd.without);
        closeSheet(true); setView('plan');
        var pwT = { msg: '' };
        commit(function () {
          var empty = 0;
          pwHit.forEach(function (d) { d.recipeId = refillDay(pwP.days.indexOf(d), [d.recipeId]); d.locked = false; if (!d.recipeId) empty++; });
          pwT.msg = '식단에서 ' + pwW + pwJ + ' 들어간 ' + pwHit.length + '끼를 ' + (empty ? (empty === pwHit.length ? '비웠어요.' : '바꿨어요. ' + empty + '끼는 비워 뒀어요.') : '다른 요리로 바꿨어요.');
        }, pwT);
        return true;
      }
      case 'plan-shift': {
        if (!activePlan()) { voiceSay('answer', '아직 식단이 없어요.', { buttons: [['voice-plan-make', '📅 식단 짜기', '']] }); return true; }
        if (!shiftPlan(cmd.from, cmd.by, cmd.meal)) voiceSay('answer', cmd.by < 0 ? '당길 수 있는 빈 끼니가 없어요. 식단은 그대로예요.' : '옮길 메뉴가 없어요. 식단은 그대로예요.', { buttons: [['voice-try', '📅 식단 보기', '식단 보여줘']] });
        return true;
      }
      case 'plan-exchange': {
        if (!activePlan()) { voiceSay('answer', '아직 식단이 없어요.', { buttons: [['voice-plan-make', '📅 식단 짜기', '']] }); return true; }
        var exSlot = function (s, other) {
          var i = s.meal ? -1 : voicePlanIndex(s.day, null);
          return { date: C.addDays(today, s.day), meal: s.meal || (i >= 0 ? state.plan.days[i].meal || 'dinner' : other || 'dinner') };
        };
        var exA = exSlot(cmd.from), exB = exSlot(cmd.to, exA.meal);
        // 끼니를 말하지 않았으면 두 날의 같은 끼니끼리 바꿔요.
        if (!cmd.to.meal) exB.meal = exA.meal;
        var exWord = function (day, x) { return dayWord(day) + ' ' + C.MEAL_LABEL[x.meal]; };
        var exPlan = cmd.from.day < 0 || cmd.to.day < 0 ? null : C.planExchange(state.plan, today, exA, exB);
        if (!exPlan) { voiceSay('answer', '바꿀 메뉴가 없거나 이미 먹은 끼니예요.', { buttons: [['voice-try', '📅 식단 보기', '식단 보여줘']] }); return true; }
        var exEmpty = !state.plan.days.some(function (d) { return d.date === exB.date && (d.meal || 'dinner') === exB.meal && (d.recipeId || d.label); });
        closeSheet(true); setView('plan');
        commit(function () { state.plan = exPlan; }, { msg: exEmpty ? '➡️ ' + exWord(cmd.from.day, exA) + ' 메뉴를 ' + exWord(cmd.to.day, exB) + C.josa(exWord(cmd.to.day, exB), '으로', '로') + ' 옮겼어요.' : '🔁 ' + exWord(cmd.from.day, exA) + C.josa(exWord(cmd.from.day, exA), '과', '와') + ' ' + exWord(cmd.to.day, exB) + ' 메뉴를 바꿨어요.' });
        return true;
      }
      case 'festive': {
        var fvF = C.festiveNext(today, cmd.key);
        if (!fvF) { voiceSay('unknown', '그날은 아직 몰라요.'); return false; }
        if (cmd.when) {
          var fvS = (cmd.key === 'bok' ? '가까운 복날은 ' + fvF.name + ', ' : fvF.name + C.josa(fvF.name, '은', '는') + ' ') + formatDate(fvF.date) + '이에요. ' + (fvF.left ? C.daysText(fvF.left) + ' 남았어요.' : '바로 오늘이에요!');
          voiceSay('answer', fvF.emoji + ' ' + esc(fvS), { say: fvS, buttons: [['festive-open', fvF.dishes[0] + ' 준비하기', fvF.key]] });
          return true;
        }
        closeSheet(true); openFestive(fvF.key);
        return true;
      }
      case 'taste-fix': {
        var tfMsg = D.TASTE_FIX[cmd.taste][cmd.dry ? 1 : 0];
        voiceSay('answer', '👩‍🍳 ' + esc(tfMsg), { say: tfMsg });
        return true;
      }
      case 'beyond': {
        // 앱이 대신 못 하는 부탁: 까닭을 한마디로 말하고, 할 수 있는 일로 이어 줘요
        var bw = names[0] || '', BY = {
          measure: ['🥄', cmd.say, ['계란 몇 분 삶아', '오늘 뭐 먹지']],
          order: ['🛒', '주문은 대신 해 드릴 수 없어요.' + (bw ? ' 장보기에 적어 둘까요?' : ' 살 것은 장보기에 적어 드려요.'), ['장보기 목록 보여 줘', '오늘 뭐 먹지']],
          price: ['💰', '가게마다 값은 알 수 없어요. 적어 둔 값은 알려 드려요.', bw ? [bw + ' 얼마였어', '이번 달 식비 얼마야'] : ['이번 달 식비 얼마야', '장보기 목록 보여 줘']],
          store: ['🏪', '가게 시간과 위치는 알 수 없어요. 가기 전에 살 것을 챙겨 드릴게요.', ['장보기 목록 보여 줘', '뭐 사야 돼']],
          remind: ['⏰', '정한 때에 따로 알려 드리는 건 아직 못 해요. 몇 분 뒤는 타이머로 알려 드려요.', ['10분 타이머 맞춰 줘', '곧 끝나는 거 뭐야']],
          temp: ['🌡️', '냉장고 온도는 볼 수 없어요. 냉장실은 5도 아래, 냉동실은 영하 18도 아래로 맞추면 좋아요.', ['곧 끝나는 거 뭐야', '냉장고 정리 어떻게 해']],
          outside: ['🧊', '그건 제가 못 하는 일이에요. 냉장고와 요리는 맡겨 주세요!', ['오늘 뭐 먹지', '냉장고에 뭐 있어']]
        }[cmd.topic];
        voiceSay('answer', BY[0] + ' ' + esc(BY[1]), { say: BY[1], next: BY[2], buttons: cmd.topic === 'order' && bw && !inShoppingList(bw) ? [['voice-shop', '🛒 장보기에 담기', bw]] : [] });
        return true;
      }
      case 'thaw-later': {
        var tl = cmd.names[0], tlF = state.items.filter(function (x) { return x.location === 'freezer' && C.normalize(x.name) === C.normalize(tl); })[0];
        var tlMsg = '때맞춰 알려 드리는 건 아직 못 해요.' + (tlF ? ' 미리 냉장실로 옮겨 두면 천천히 녹아요.' : '');
        voiceSay('answer', '⏰ ' + esc(tlMsg) + infoTip('몇 분 뒤는 알려 드릴 수 있어요. "10분 뒤에 ' + tl + ' 꺼내라고 알려 줘"처럼 말해 보세요. 긴 알림은 휴대폰 알람을 써 주세요.', '알림 안내'), { say: tlMsg, buttons: tlF ? [['voice-try', '🧊 냉장실로 옮기기', tl + ' 냉장실로 옮겨 줘']] : [] });
        return true;
      }
      case 'year-review': {
        closeSheet(true); setView('stats');
        openYear(Number(today.slice(0, 4)) - (cmd.last ? 1 : 0));
        return true;
      }
      case 'plan-only': {
        var poW = cmd.meals.map(function (x) { return C.MEAL_LABEL[x]; }).join('·'), poT = { msg: '' };
        closeSheet(true); setView('plan');
        commit(function () {
          state.settings.meals = C.normalizeMeals(cmd.meals);
          generatePlan(true);
          var poG = state.plan.days.filter(isGap).length;
          poT.msg = '🎙️ ' + poW + ' 식단만 짰어요.' + (poG ? ' 재료가 모자라 ' + poG + '끼는 비어 있어요.' : '');
        }, poT);
        return true;
      }
      case 'plan-slots': {
        // 말한 날의 끼니만 채워요. 이미 정한 끼니는 그대로 둬요.
        var psMeals = cmd.meal ? [cmd.meal] : planMealsSetting(), psKeys = [], psHave = [];
        cmd.days.forEach(function (day) {
          psMeals.forEach(function (ml) {
            var date = C.addDays(today, day), was = (activePlan() ? state.plan.days : []).filter(function (d) { return d.date === date && (d.meal || 'dinner') === ml; })[0];
            if (was && (was.done || was.recipeId || was.label)) psHave.push(dayWord(day) + ' ' + C.MEAL_LABEL[ml] + ': ' + (was.recipeId ? (findRecipe(was.recipeId) || {}).name || '정한 요리' : was.label || '먹음'));
            else psKeys.push({ date: date, meal: ml, day: day });
          });
        });
        if (!psKeys.length) {
          var psSay = '이미 정해 뒀어요. ' + psHave.join(', ') + '.';
          voiceSay('answer', '📅 ' + esc(psSay), { say: psSay, buttons: [['voice-nav', '식단 보기', 'plan']] });
          return true;
        }
        var psT = { msg: '' };
        closeSheet(true); setView('plan');
        commit(function () {
          var got = [], buy = [], miss = 0;
          psKeys.forEach(function (k) {
            state.plan = C.planPut(state.plan, today, k.date, k.meal, { recipeId: null, label: undefined });
            var at = -1;
            state.plan.days.forEach(function (d, i) { if (d.date === k.date && (d.meal || 'dinner') === k.meal) at = i; });
            var d = state.plan.days[at], id = refillDay(at, []);
            if (!id) { var g = planGapFill(at, []); if (g.fills.length) { id = g.fills[0].recipeId; buy = buy.concat(g.buy); } }
            d.locked = !!id; d.recipeId = id;
            if (id) got.push(dayWord(k.day) + ' ' + C.MEAL_LABEL[k.meal] + ' ' + findRecipe(id).name); else miss++;
          });
          buy = buy.filter(function (x, i) { return buy.indexOf(x) === i; });
          psT.msg = got.length ? '🎙️ ' + got.slice(0, 3).join(', ') + (got.length > 3 ? ' 외 ' + (got.length - 3) + '끼' : '') + C.josa(got.length > 3 ? '끼' : got[got.length - 1], '으로', '로') + ' 정했어요.' + (buy.length ? ' 살 것: ' + buyWords(buy) : '') : '넣을 만한 요리를 찾지 못했어요. 식단에서 직접 골라 주세요.';
          if (got.length && miss) psT.msg += ' ' + miss + '끼는 비어 있어요.';
        }, psT);
        return true;
      }
      case 'meal-skip': {
        // 오늘 식단에 그 끼니가 남아 있으면 요리를 빼서 재료가 줄지 않게 해요.
        var mkL = (activePlan() ? state.plan.days : []).filter(function (d) { return d.date === today && !d.done && (d.recipeId || d.label) && d.label !== cmd.label && (!cmd.meal || (d.meal || 'dinner') === cmd.meal); });
        var mkS = cmd.label === '건너뜀' ? '알겠어요. 다음 끼니는 잘 챙겨 드세요!' : '맛있게 드셨어요!';
        if (!mkL.length) {
          var mkA = mkS + ' 냉장고 재료는 그대로 뒀어요.' + (cmd.label === '건너뜀' ? '' : ' 얼마였는지 말하면 가계부에 적어요.');
          voiceSay('answer', (cmd.label === '건너뜀' ? '🙂 ' : '😋 ') + esc(mkA), { say: mkA });
          return true;
        }
        closeSheet(true);
        commit(function () {
          mkL.forEach(function (d) { state.plan = C.planPut(state.plan, today, d.date, d.meal || 'dinner', { recipeId: null, label: cmd.label }) || state.plan; });
        }, { msg: '🎙️ ' + mkS + ' 오늘 ' + mkL.map(function (d) { return C.MEAL_LABEL[d.meal || 'dinner']; }).join('·') + ' 식단은 \'' + cmd.label + '\'' + C.josa(cmd.label, '으로', '로') + ' 바꾸고 재료는 그대로 뒀어요.' });
        return true;
      }
      case 'plan-away': {
        var awPlan = awayPlan(cmd.days, cmd.meal, cmd.label);
        if (!awPlan) { voiceSay('answer', '이미 지났거나 먹었다고 기록한 끼니예요.'); return true; }
        var awRun = cmd.days.length > 2, awLast = cmd.days[cmd.days.length - 1];
        var awWhen = awRun ? dayWord(cmd.days[0]) + '부터 ' + dayWord(awLast) + '까지' : cmd.days.map(dayWord).join('·');
        // 며칠씩 집을 비우면 그사이 기한이 끝나는 재료를 알려 줘요
        var awSoon = cmd.days.length > 1 && !cmd.meal && cmd.label !== '외식' ? C.endsWhileAway(state.items, awLast, today) : [];
        closeSheet(true); setView('plan');
        commit(function () { state.plan = awPlan; }, { msg: '🧳 ' + awWhen + (cmd.meal ? ' ' + C.MEAL_LABEL[cmd.meal] : '') + ' 식단에 \'' + cmd.label + '\'' + C.josa(cmd.label, '을', '를') + ' 적었어요. 장보기에서도 빠져요.' });
        if (awSoon.length) voiceSay('answer', '🧳 ' + esc(awWhen) + ' 집을 비우는군요. 그사이 기한이 끝나는 재료가 ' + awSoon.length + '개 있어요. 먼저 먹거나 얼려 두세요.<br><strong>' + esc(awSoon.slice(0, 5).map(function (x) { return x.name; }).join(', ')) + (awSoon.length > 5 ? ' 외 ' + (awSoon.length - 5) + '개' : '') + '</strong>',
          { buttons: [['voice-try', '🍳 먼저 먹을 요리 찾기', '임박 재료로 뭐 해 먹지']], say: '그사이 기한이 끝나는 재료가 ' + awSoon.length + '개 있어요. ' + awSoon.slice(0, 3).map(function (x) { return x.name; }).join(', ') });
        return true;
      }
      case 'plan-gap': {
        if (!activePlan()) { voiceSay('answer', '아직 식단이 없어요.', { buttons: [['voice-plan-make', '📅 식단 짜기', '']] }); return true; }
        if (!cmd.meal && cmd.day === undefined) {
          if (!activePlan().days.some(isGap)) { voiceSay('answer', '👍 식단에 빈 끼니가 없어요.', { say: '식단에 빈 끼니가 없어요.' }); return true; }
          closeSheet(true); setView('plan'); ACTIONS['plan-gap-fill'](); return true;
        }
        var gDate = C.addDays(today, cmd.day || 0), gIdx = -1;
        activePlan().days.forEach(function (d, i) { if (gIdx < 0 && d.date === gDate && (!cmd.meal || (d.meal || 'dinner') === cmd.meal) && !d.recipeId && !d.label && !d.done) gIdx = i; });
        if (gIdx < 0) { voiceSay('answer', dayWord(cmd.day) + (cmd.meal ? ' ' + C.MEAL_LABEL[cmd.meal] : '') + '에는 빈 끼니가 없어요.'); return true; }
        closeSheet(true); setView('plan'); ACTIONS['plan-fill']({ dataset: { index: String(gIdx) } });
        return true;
      }
      case 'plan-missed': {
        // 안 먹었다는 말에는 아무것도 바꾸지 않고, 어제 것이면 첫 화면에서도 그만 물어요
        if (cmd.day === -1) { try { localStorage.setItem(ATE_KEY, C.addDays(today, -1) + '~'); } catch (e) { /* 무시 */ } }
        render();
        voiceSay('answer', '👌 먹었다고 적지 않고 재료도 그대로 둘게요.', { buttons: cmd.day < 0 || !activePlan() ? [] : [['voice-try', '⏩ 하루 미루기', '식단 하루 미뤄 줘']] });
        return true;
      }
      case 'plan-prep': {
        var pqWhen = cmd.day == null ? '식단' : dayWord(cmd.day) + (cmd.meal ? ' ' + C.MEAL_LABEL[cmd.meal] : ''), pqPlan = activePlan();
        var pqDays = pqPlan ? planSim(pqPlan).days.filter(function (d, i) {
          var slot = pqPlan.days[i];
          return d.recipe && !slot.done && slot.date >= today && (cmd.day == null || slot.date === C.addDays(today, cmd.day)) && (!cmd.meal || (slot.meal || 'dinner') === cmd.meal);
        }) : [];
        if (!pqDays.length) {
          voiceSay('answer', esc(pqWhen) + (cmd.day == null ? '이' : ' 식단이') + ' 아직 없어요.', { buttons: [['voice-plan-make', '📅 식단 짜기', '']].concat(cmd.day ? [] : [['voice-try', '🍳 지금 추천', (cmd.meal ? C.MEAL_LABEL[cmd.meal] + ' ' : '') + '뭐 먹지']]) });
          return true;
        }
        var pqNeed = C.planShopping(pqDays, D.SYNONYMS, state.items).map(function (x) { return x.name; });
        var pqBuy = pqNeed.filter(function (n) { return !inShoppingList(n); }), pqIce = [];
        // 며칠 뒤에 쓸 고기는 지금 녹이면 상해요. 식단 전체를 물으면 내일 것까지만 알려 줘요
        var pqFar = cmd.day != null && cmd.day > 1;
        pqDays.forEach(function (d) {
          if (cmd.day == null && d.date > C.addDays(today, 1)) return;
          (d.have || []).forEach(function (h) {
            var it = h.item && findItem(h.item.id);
            if (it && C.thawable(it) && pqIce.indexOf(it.name) < 0) pqIce.push(it.name);
          });
        });
        var pqDish = pqDays.map(function (d) { return d.recipe.name; }), pqLines = [];
        if (pqIce.length) pqLines.push('🧊 녹일 것: ' + pqIce.join(', '));
        if (pqNeed.length) pqLines.push('🛒 모자란 것: ' + pqNeed.join(', ') + (pqBuy.length ? '' : ' (장보기에 있어요)'));
        if (!pqLines.length) pqLines.push('✓ 재료가 다 있고 녹일 것도 없어요.');
        var pqHead = pqWhen + (cmd.day == null ? ' ' + pqDish.length + '끼' : ': ' + pqDish.join(', '));
        voiceSay('answer', '<p class="voice-head">📅 ' + esc(pqHead) + '</p>' + pqLines.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join(''), {
          say: pqHead + '. ' + pqLines.join('. ').replace(/[^가-힣0-9a-zA-Z .,:()]/g, '') + '.',
          buttons: (pqIce.length && !pqFar ? [['voice-try', '❄️ 냉장실로 옮기기', pqIce.join(', ') + ' 냉장실로 옮겨 줘']] : []).concat(pqBuy.length ? [['voice-try', '🛒 장보기에 담기', pqBuy.join(', ') + ' 장보기에 담아 줘']] : [])
        });
        return true;
      }
      case 'plan-shop': {
        if (!activePlan()) {
          voiceSay('answer', '아직 식단이 없어요.', { buttons: [['voice-plan-make', '📅 식단 짜기', '']], say: '아직 식단이 없어요. 식단 짜줘 라고 말해 보세요.' });
          return true;
        }
        var before = state.shopping.length;
        ACTIONS['plan-shop']();
        if (state.shopping.length === before) {
          voiceSay('answer', '🛒 식단에 필요한 재료는 이미 다 있거나 장보기 목록에 있어요.', { say: '식단 재료는 이미 다 있어요.' });
          return true;
        }
        closeSheet(true); setView('shopping');
        return true;
      }
      case 'dish-shop': {
        var dn = (cmd.dishes || []).map(function (d) { return d.name; }), dName = dn.join(', ');
        if (cmd.mode === 'unknown') { voiceSay('answer', '🤔 ' + esc(dName) + ' 재료는 아직 몰라요. 살 것을 하나씩 말해 주세요.', { say: dName + ' 재료는 아직 몰라요.', next: ['양파랑 대파 사야 돼'] }); return true; }
        var dAll = [], dMiss = [], dUses = {}, dAvoid = (state.settings.avoid || []).map(function (a) { return C.canonical(a, D.SYNONYMS); });
        (cmd.dishes || []).forEach(function (d) {
          var dr = d.id ? findRecipe(d.id) : { id: '', name: d.name, minutes: 0, seasonings: [], steps: [], ingredients: d.parts.filter(function (p) { return dAvoid.indexOf(C.canonical(p, D.SYNONYMS)) < 0; }) };
          if (!dr) return;
          var dm = C.matchRecipes([dr], state.items, today, soonDays(), D.SYNONYMS)[0];
          dr.ingredients.forEach(function (x) { if (dAll.indexOf(x) < 0) dAll.push(x); });
          (dm ? dm.missing : dr.ingredients).forEach(function (x) {
            if (dMiss.indexOf(x) < 0) dMiss.push(x);
            var bn = x === '밥' ? '쌀' : x;
            if (dr.steps && dr.steps.length) (dUses[bn] = dUses[bn] || []).push({ recipe: dr, ingredient: x });
          });
        });
        var dBuy = buyNames(dMiss).filter(function (x) { return !inShoppingList(x); });
        if (cmd.mode === 'bought') {
          dMiss = dMiss.filter(function (x) { return x !== '밥'; }); // 밥은 사 온 재료가 아니라 지은 거예요
          if (!dMiss.length) { voiceSay('answer', '👌 ' + esc(dName) + ' 재료는 이미 냉장고에 다 있어요.'); return true; }
          var dbQ = dName + ' 재료 중에 냉장고에 없던 ' + dMiss.join(', ') + C.josa(dMiss[dMiss.length - 1], '을', '를') + ' 넣을까요?';
          voiceSay('answer', '🧺 ' + esc(dbQ), { buttons: [['voice-try', '✅ 네, 넣어요', dMiss.join(', ') + ' 샀어']], say: dbQ });
          return true;
        }
        if (cmd.mode === 'can') {
          var dMsg = !dMiss.length ? dName + ' 재료가 다 있어요!' : dName + '에는 ' + dAll.join(', ') + C.josa(dAll[dAll.length - 1], '이', '가') + ' 들어가요. ' + (dMiss.length === dAll.length ? '지금은 하나도 없어요.' : '지금 ' + dMiss.join(', ') + C.josa(dMiss[dMiss.length - 1], '이', '가') + ' 없어요.');
          voiceSay('answer', C.dishEmoji(dn[0]) + ' ' + esc(dMsg), { buttons: (dBuy.length ? [['voice-try', '🛒 ' + dBuy.length + '개 담기', dBuy.join(', ') + ' 장보기에 담아 줘']] : []).concat(cmd.noRecipe ? [['voice-kind-all', '카드로 보기', dn[0]]] : []), say: dMsg });
          return true;
        }
        if (!dBuy.length) { voiceSay('answer', '🛒 ' + esc(dName) + ' 재료는 이미 다 있거나 장보기 목록에 있어요.', { say: dName + ' 재료는 이미 다 있어요.' }); return true; }
        closeSheet(true);
        commit(function () { dBuy.slice().reverse().forEach(function (n) { state.shopping.unshift({ id: C.uid(), name: n, done: false, addedAt: Date.now(), qty: dUses[n] ? shopQty(n, dUses[n]) : undefined }); }); },
          { msg: '🎙️ ' + dName + ' 재료 ' + dBuy.join(', ') + C.josa(dBuy[dBuy.length - 1], '을', '를') + ' 장보기에 담았어요.' });
        return true;
      }
      case 'recipe-mix': {
        // '김치찌개에 두부 넣을까'·'뭐 들어가'·'두부 꼭 넣어야 돼': 레시피와 냉장고를 보고 말로만 답해요
        var xr = findRecipe(cmd.recipeId);
        if (!xr) {
          var nf = cmd.food && itemsByName(cmd.food)[0], nMsg = '아직 ' + cmd.name + ' 레시피는 없어요.' + (nf ? ' ' + cmd.food + C.josa(cmd.food, '은', '는') + ' 냉장고에 ' + C.formatQty(nf.qty, nf.unit) + ' 있어요.' : '');
          voiceSay('answer', '📖 ' + esc(nMsg), { say: nMsg, next: ['오늘 뭐 먹지'] });
          return true;
        }
        var xBtn = [['voice-recipe', '레시피 보기', xr.id]], xMsg, xf = cmd.food;
        // 다른 재료를 물어도, 못 먹는 재료가 든 요리면 꼭 알려 줘요
        var xBad = xr.ingredients.concat(xr.seasonings || []).filter(function (g) { return C.recipeAvoided({ ingredients: [g] }, state.settings.avoid, D.SYNONYMS); });
        var xWarn = xBad.length ? ' 이 요리에는 못 먹는 재료(' + xBad.join(', ') + ')가 들어가요.' : '';
        if (!xf) {
          xMsg = xr.name + '에는 ' + xr.ingredients.join(', ') + C.josa(xr.ingredients[xr.ingredients.length - 1], '이', '가') + ' 들어가요.' + xWarn;
          voiceSay('answer', C.dishEmoji(xr.name) + ' ' + esc(xMsg), { buttons: xBtn, say: xMsg, next: [xr.name + ' 재료 있어'] });
          return true;
        }
        var xIn = xr.ingredients.concat(xr.seasonings || []).some(function (g) { return C.itemMatches(xf, g, D.SYNONYMS); });
        var xNot = C.recipeAvoided({ ingredients: [xf] }, state.settings.avoid, D.SYNONYMS);
        var xIt = itemsByName(xf)[0], xl = xIt ? C.daysLeft(xIt, today) : null, xe = xf + C.josa(xf, '은', '는') + ' ';
        xMsg = xNot ? xe + '못 먹는 재료로 적어 두셨어요. 넣지 마세요.'
          : cmd.skip ? (xIn ? xe + xr.name + ' 레시피에 들어가는 재료예요. 빼면 맛이 조금 달라질 수 있어요.' : xe + xr.name + ' 레시피에 없는 재료라 안 넣어도 돼요.')
            : xIn ? '네, ' + xe + xr.name + ' 레시피에 들어가는 재료예요.' : xe + xr.name + ' 레시피에는 없는 재료예요. 입맛에 맞으면 넣어 보세요.';
        if (!xNot && !(cmd.skip && !xIn)) {
          xMsg += xIt ? ' 냉장고에 ' + C.formatQty(xIt.qty, xIt.unit) + ' 있어요.' + (xl !== null && xl < 0 ? ' 그런데 기한이 ' + (-xl) + '일 지났어요.' : '') : ' 냉장고에는 없어요.';
          if (!xIt && !cmd.skip && !inShoppingList(xf)) xBtn.push(['voice-shop', '🛒 장보기에 담기', xf]);
        }
        if (!xNot) xMsg += xWarn;
        voiceSay('answer', (xNot ? '🚫' : C.dishEmoji(xr.name)) + ' ' + esc(xMsg), { buttons: xBtn, say: xMsg, next: [] });
        return true;
      }
      case 'recipe-shop': case 'recipe-can': {
        var rc = findRecipe(cmd.recipeId);
        if (!rc && !cmd.recipeId) { voiceSay('answer', '🛒 어떤 요리의 재료를 담을까요? 예: "김치찌개 재료 담아 줘"', { say: '어떤 요리의 재료를 담을까요?', next: ['김치찌개 재료 담아 줘', '오늘 뭐 먹지'] }); return true; }
        if (!rc) { voiceSay('unknown', '어떤 요리인지 못 찾았어요.'); return false; }
        var mc = C.matchRecipes([rc], state.items, today, soonDays(), D.SYNONYMS)[0];
        var miss = mc ? mc.missing : rc.ingredients.slice();
        // 있어도 양이 모자란 재료까지 봐요('계란 1개 더 필요해요').
        var rcShort = mc ? shortOf(rc) : [];
        var toBuy = buyNames(miss.concat(rcShort.map(function (x) { return x.ingredient; }))).filter(function (x) { return !inShoppingList(x); });
        if (cmd.intent === 'recipe-shop') {
          if (!toBuy.length) { voiceSay('answer', '🛒 ' + esc(rc.name) + ' 재료는 이미 다 있거나 장보기 목록에 있어요.', { say: rc.name + ' 재료는 이미 다 있어요.' }); return true; }
          closeSheet(true); ACTIONS['recipe-shop']({ dataset: { key: rc.id } }); return true;
        }
        var have = rc.ingredients.length - miss.length;
        var msg = !miss.length && rcShort.length ? rc.name + ' 재료는 다 있는데 양이 조금 모자라요. ' + shortSay(rcShort) : !miss.length ? rc.name + C.josa(rc.name, '은', '는') + ' 지금 재료로 바로 만들 수 있어요!' :
          rc.name + ' 재료 ' + rc.ingredients.length + '개 중 ' + have + '개 있어요. ' + C.missingSay(miss, staleItem) + (rcShort.length ? ' ' + shortSay(rcShort) : '');
        var bt = [['voice-recipe', '레시피 보기', rc.id]];
        if (toBuy.length) bt.push(['voice-recipe-shop', '🛒 ' + toBuy.length + '개 담기', rc.id]);
        voiceSay('answer', C.dishEmoji(rc.name) + ' ' + esc(msg), { buttons: bt, say: msg });
        return true;
      }
      case 'recipe': case 'cook': {
        if (cmd.servings) { try { localStorage.setItem(SERVINGS_KEY, String(cmd.servings)); } catch (e) { /* 무시 */ } }
        if (!cmd.recipeId) { closeSheet(true); setView('recipes'); return true; }
        // '김치찌개 몇 분 걸려' → 시간만 말로 대답
        if (cmd.intent === 'recipe' && /(시간|몇\s*분|걸려|걸리)/.test(cmd.text || '')) {
          var rt = allRecipes().filter(function (r) { return r.id === cmd.recipeId; })[0];
          if (rt) {
            var tl = rt.name + C.josa(rt.name, '은', '는') + ' ' + rt.minutes + '분쯤 걸려요.';
            voiceSay('answer', C.dishEmoji(rt.name) + ' ' + esc(tl), { buttons: [['voice-recipe', '레시피 보기', rt.id]], say: tl, next: VOICE_NEXT['recipe-time'] });
            return true;
          }
        }
        if (cmd.read) { ui.cookStep = { id: cmd.recipeId, i: 0 }; voiceStep(); return true; }
        closeSheet(true);
        if (cmd.intent === 'cook') openCookSheet(cmd.recipeId, undefined, cmd.skip, cmd.more, cmd.at, cmd.leftover, cmd.with, cmd.used);
        else ACTIONS['show-recipe']({ dataset: { key: cmd.recipeId } });
        return true;
      }
      case 'alerts': {
        if (/(잘못|틀[린렸리]|이상)/.test(cmd.text || '')) {
          if (wrongDates().length) { closeSheet(true); setView('fridge'); openDateFix(); return true; }
          voiceSay('answer', '📅 앱이 잘못 적은 기한은 없어요. 날짜를 바꿀 재료가 있으면 이름과 날짜를 말해 주세요.', { say: '앱이 잘못 적은 기한은 없어요.', next: ['두부 기한 1월 3일까지'] });
          return true;
        }
        if (cmd.span) {
          var ds = cmd.span, late = 0;
          var due = fridgeItems().filter(function (x) {
            if (!x.expiresAt) return false;
            if (x.expiresAt < today) { late += 1; return false; }
            return x.expiresAt <= ds.to && (!ds.from || x.expiresAt >= ds.from);
          }).sort(function (a, b) { return a.expiresAt < b.expiresAt ? -1 : a.expiresAt > b.expiresAt ? 1 : 0; });
          var dWord = function (x) { var d = C.daysLeft(x, today); return x.name + '(' + (d === 0 ? '오늘' : d === 1 ? '내일' : C.daysText(d) + ' 남음') + ')'; };
          var dText = due.slice(0, 6).map(dWord).join(', ') + (due.length > 6 ? ' 외 ' + (due.length - 6) + '개' : '');
          var dMsg = (due.length ? ds.label + ' 먹을 건 ' + due.length + '개예요. ' + dText + '.' : ds.label + ' 기한이 끝나는 재료는 없어요.') + (late ? ' 이미 지난 것도 ' + late + '개 있어요.' : '');
          voiceSay('answer', '⏰ ' + esc(dMsg), { buttons: [['voice-nav', '냉장고 보기', 'fridge']], say: dMsg, next: due.length ? ['이걸로 뭐 해먹지'] : ['냉장고에 뭐 있어'] });
          return true;
        }
        closeSheet(true); setView('fridge'); ui.alertsOpen = true; render(); window.scrollTo(0, 0);
        // 화면만 바꾸지 않고 급한 것 세 가지를 말로도 알려 줘요.
        var urg = fridgeItems().slice().sort(function (a, b) { return C.daysLeft(a, today) - C.daysLeft(b, today); }).slice(0, 3);
        if (urg.length) {
          var urgTxt = '제일 급한 건 ' + urg.map(function (x) { var d = C.daysLeft(x, today); return x.name + '(' + (d < 0 ? '기한 지남' : d === 0 ? '오늘까지' : C.daysText(d) + ' 남음') + ')'; }).join(', ') + ' 순이에요.';
          showToast('⏰ ' + urgTxt); speakOut(urgTxt);
        }
        return true;
      }
      case 'settings':
        closeSheet(true);
        // 앱(안드로이드)에서는 '알림 켜줘·꺼줘·8시로'를 바로 바꿔요. 웹은 알림이 없어서 설정을 열어요.
        if ((cmd.notify !== null && cmd.notify !== undefined || cmd.hour) && plugin('LocalNotifications')) {
          if (cmd.hour) { commit(function () { state.settings.notify.hour = cmd.hour; }); }
          setReminders(cmd.notify === false ? false : true);
          if (cmd.notify === false) showToast('🔕 유통기한 알림을 껐어요.');
          else if (cmd.hour) showToast('⏰ 매일 ' + (cmd.hour < 12 ? '오전 ' + cmd.hour : '오후 ' + (cmd.hour === 12 ? 12 : cmd.hour - 12)) + '시에 알려 드릴게요.');
          return true;
        }
        if (cmd.notify !== null && cmd.notify !== undefined || cmd.hour) {
          // 웹(브라우저)에는 매일 알림이 없어요. 말없이 설정만 열지 않고 알려 줘요.
          voiceSay('answer', '⏰ 매일 알림은 휴대폰 앱에서만 받을 수 있어요. 앱에서 같은 말을 하면 바로 바뀌어요.', { buttons: [['voice-settings', '설정 열기', '']] });
          return true;
        }
        openSettings(); return true;
      case 'close':
        closeSheet(true);
        // '뒤로'·'이전 화면'이면 전에 보던 탭으로 돌아가요.
        if (/(뒤로|이전|아까)/.test(cmd.text || '') && ui.prevView && ui.prevView !== ui.view) { setView(ui.prevView); render(); }
        return true;
      case 'sort':
        closeSheet(true);
        ui.sort = cmd.sort || 'expiry';
        setView('fridge'); render();
        try { localStorage.setItem('fridge-keeper/sort', ui.sort); } catch (e) {}
        showToast('🎙️ ' + ({ name: '이름순', recent: '최근 넣은 순', expiry: '임박순', 'expiry-late': '여유순', oldest: '오래 둔 순', category: '종류별' }[ui.sort] || '임박순') + '으로 보여 드려요.');
        return true;
      case 'prep': {
        // 여러 개 있는데 몇 개인지 말하지 않았으면('계란 삶아 놨어') 물어봐요.
        var verb = String(cmd.text).slice(String(cmd.text).search(/(삶아|쪄|데쳐|구워|볶아)(?!.*(삶아|쪄|데쳐|구워|볶아))/));
        var jobs = cmd.list.map(function (p) {
          var raw = itemsByName(p.name).filter(function (x) { return x.source !== C.LEFTOVER; })[0];
          var have = raw ? Number(raw.qty) || 0 : 0, use = !raw ? 0 : p.amount ? C.fitAmount(have, raw.unit, p.amount, p.unit) : have;
          return { p: p, raw: raw, have: have, use: use, ask: !!raw && (use === null || (!p.amount && !cmd.all && (have > 1 || /^(통|병|포기)$/.test(raw.unit || '')) && !/^(g|kg|ml|L)$/.test(raw.unit || ''))) };
        });
        var unsure = jobs.filter(function (j) { return j.ask; });
        if (unsure.length) {
          var u0 = unsure[0], uu = u0.raw.unit || '개', uSay = u0.p.name + C.josa(u0.p.name, '이', '가') + ' ' + C.formatQty(u0.have, uu) + ' 있어요. 얼마나 ' + C.prepDone(u0.p.made) + '요?';
          voiceSay('answer', '🍳 ' + esc(uSay), { say: uSay, buttons: jobs.length > 1 ? [['voice-try', '모두', cmd.list.map(function (p) { return p.name; }).join('랑 ') + ' 다 ' + verb]] :
            (u0.have > 1 ? [1, 2, 3] : ['반 ']).filter(function (n) { return !(n >= u0.have); }).map(function (n) { return ['voice-try', n + uu, u0.p.name + ' ' + n + uu + ' ' + verb]; }).concat([['voice-try', '모두', u0.p.name + ' 다 ' + verb]]) });
          return true;
        }
        var prepped = jobs.map(function (j) {
          var pr = C.itemPreset(j.p.name, D.PRESETS) || {}, gone = j.raw && j.use >= j.have;
          var qty = j.p.amount || (j.raw ? j.use : 1), unit = j.p.amount ? (j.p.unit === '알' ? '개' : j.p.unit === '그램' ? 'g' : j.p.unit) : (j.raw && j.raw.unit) || pr.unit || '개';
          return { j: j, gone: gone, item: C.normalizeItem({ name: j.p.made, emoji: (j.raw && j.raw.emoji) || pr.emoji || '🍱', category: '반찬·김치', location: cmd.location, qty: qty, unit: unit,
            boughtAt: today, expiresAt: C.addDays(today, cmd.location === 'freezer' ? 30 : 3), memo: '', source: C.LEFTOVER, fridgeId: j.raw ? j.raw.fridgeId : targetFridge(), addedAt: Date.now() }) };
        });
        closeSheet(true);
        commit(function () {
          prepped.forEach(function (x) {
            var raw = x.j.raw;
            if (raw && x.gone) state.items = state.items.filter(function (y) { return y.id !== raw.id; });
            else if (raw) { var left = C.applyUse(raw, x.j.use).item; state.items = state.items.map(function (y) { return y.id === raw.id ? left : y; }); }
            state.items.push(x.item);
          });
        }, { msg: '🍳 ' + prepped.map(function (x) { return x.item.name + ' ' + C.formatQty(x.item.qty, x.item.unit); }).join(', ') + C.josa(C.formatQty(prepped[prepped.length - 1].item.qty, prepped[prepped.length - 1].item.unit), '을', '를') + (cmd.location === 'freezer' ? ' 냉동실에 넣었어요. 30일' : ' 냉장실에 넣었어요. 3일') + ' 안에 드세요.' +
          (prepped.some(function (x) { return x.j.raw; }) ? ' 쓴 만큼 원래 재료에서 뺐어요.' : '') });
        return true;
      }
      case 'ledger-view':
        closeSheet(true);
        ui.month = cmd.ym || today.slice(0, 7); ui.ledger = cmd.period; ui.ledgerDate = ''; ui.ledgerAll = false;
        if (ui.view === 'stats') { render(); window.scrollTo(0, 0); } else setView('stats');
        return true;
      case 'nav':
        closeSheet(true);
        if (/(배지|뱃지|메달)/.test(cmd.text || '')) {
          ui.badgesOpen = true; setView('stats');
          setTimeout(function () { var m = document.querySelector('details.medals'); if (m) m.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
        } else {
          if (cmd.view === 'recipes') { ui.recipeTaste = cmd.taste || null; ui.recipeFocus = null; }
          if (cmd.view === 'fridge' && cmd.all) { ui.location = 'all'; ui.category = 'all'; ui.status = 'all'; ui.query = ''; }
          if (cmd.view === 'fridge' && (cmd.location || cmd.category)) {
            ui.location = cmd.location || 'all';
            ui.category = cmd.category || 'all';
            ui.query = '';
          }
          setView(cmd.view);
          if (cmd.view === 'fridge' && (cmd.location || cmd.category || cmd.all)) render();
        }
        return true;
      case 'import': closeSheet(true); openImport(); return true;
      case 'sample-clear': {
        if (!state.sample) { voiceSay('answer', '🧊 지금은 예시가 아니라 내 냉장고예요. 지우지 않을게요.', { say: '지금은 예시가 아니라 내 냉장고예요. 지우지 않을게요.' }); return true; }
        ui.pendingCmd = { intent: 'sample-clear-do' };
        voiceSay('answer', '<p class="voice-head">🤔 예시 재료와 기록을 모두 비우고 시작할까요?</p>', { buttons: [['voice-confirm', '✅ 네, 비워 주세요', '']], say: '예시 재료와 기록을 모두 비우고 시작할까요?' });
        ui.lastVoiceAnswer && (ui.lastVoiceAnswer.intent = 'confirm');
        return true;
      }
      case 'sample-clear-do': if (state.sample) { closeSheet(true); ACTIONS['clear-sample'](); } return true;
      case 'barcode': closeSheet(true); openItemSheet(null); setTimeout(function () { if (ACTIONS['scan-barcode']) ACTIONS['scan-barcode'](); }, 50); return true;
      case 'add-open': closeSheet(true); openItemSheet(null); return true;
      case 'ledger-export': closeSheet(true); setView('stats'); ACTIONS['ledger-export'](); return true;
      case 'undo': {
        if (!undoStack.length) { voiceSay('answer', '되돌릴 일이 없어요.'); return true; }
        // '두부 버렸다고 한 거 취소': 마지막 일이 두부가 아니면 엉뚱한 걸 되돌리지 않고 물어요.
        var lastMsg = undoStack[undoStack.length - 1].msg;
        if (names.length && lastMsg.indexOf(names[0]) < 0) {
          voiceSay('answer', '마지막에 한 일은 ' + esc(names[0]) + C.josa(names[0], '이', '가') + ' 아니에요: “' + esc(lastMsg.split('. ')[0]) + '”', { say: '마지막에 한 일은 ' + names[0] + C.josa(names[0], '이', '가') + ' 아니에요.', buttons: [['voice-try', '↩️ 그래도 되돌리기', '되돌려줘']] });
          return true;
        }
        closeSheet(true);
        undoLast();
        return true;
      }
      case 'help':
        voiceSay('help', '이렇게 말해 보세요');
        return true;
      default:
        // 재료 이름만 말했는데 냉장고에 없으면: 샀는지, 살 건지만 물어봐요.
        var bare = C.bareFood(cmd.text, D.PRESETS);
        if (bare) {
          voiceSay('answer', esc(bare.name) + C.josa(bare.name, '은', '는') + ' 냉장고에 없어요. 어떻게 할까요?', {
            buttons: [['voice-try', '📥 샀어요', bare.text + ' 샀어'], ['voice-try', '🛒 살 거예요', bare.text + ' 사야 돼']], next: [] });
          return true;
        }
        voiceSay('unknown', '무슨 뜻인지 몰랐어요.' + infoTip('어떤 말이었는지 골라 주면 바로 하고, 다음부터 알아들어요. 다르게 말해 봐도 돼요.', '뜻 가르치기'), { teach: true, say: '무슨 뜻인지 몰랐어요.' });
        return false;
    }
  }

  /** 요리하면서 보는 화면: 만드는 법은 크게, 넘기는 버튼은 아래 넓게. 마이크는 작게 두고 '다음'이라고 말해도 넘어가요. */
  function cookPage(st) {
    var s = ui.sheet, r = findRecipe(st.id), n = r.steps.length, last = st.i === n - 1, can = !!speechCtor();
    var dots = '<div class="cook-top"><span class="step-dots" aria-hidden="true">' + r.steps.map(function (_, k) { return '<i class="' + (k < st.i ? 'done' : k === st.i ? 'now' : '') + '"></i>'; }).join('') + '</span><span class="hint">' + (st.i + 1) + ' / ' + n + '단계</span></div>';
    var body = '<div class="cook-page">' + dots +
      (st.note ? '<div class="cook-note' + (/^🛒/.test(st.note) ? ' is-miss' : '') + '"><p>' + esc(st.note) + '</p>' + (st.shop ? '<button class="btn btn-sm" data-action="voice-recipe-shop" data-value="' + esc(st.id) + '">없는 재료 담기</button>' : '') + '</div>' : '') +
      '<p class="cook-text">' + stepWithTimers(st.text, r.name) + '</p>' +
      (r.ingredients.length || r.seasonings.length ? '<details class="cook-ings"' + (st.open ? ' open' : '') + '><summary>재료와 양념</summary>' + ingAmounts(r) + (r.seasonings.length ? '<p class="seasoning">양념: ' + esc(r.seasonings.join(', ')) + '</p>' : '') + '</details>' : '') +
      (last ? '<p class="cook-end">🎉 마지막 단계예요. 맛있게 드세요!</p>' : '') +
      '<div class="cook-talk">' + (can ? '<button type="button" class="btn btn-sm' + (s.listening ? ' is-on' : '') + '" data-action="voice-listen">' + (s.listening ? '🎙️ 그만 듣기' : '🎙️ 말로 넘기기') + '</button>' : '') +
      infoTip((can ? '손에 물이 묻었으면 누르고 "다음", "이전 단계", "단계 다시"처럼 말해요. "했어", "3단계", "재료 뭐야", "몇 단계 남았어", "타이머 켜 줘"도 돼요. 말로 하면 만드는 법도 읽어 줘요. ' : '') + '글 속의 ⏰ 시간을 누르면 타이머가 켜져요. 보는 동안 화면이 꺼지지 않게 해요(되는 휴대폰에서만).', '따라 하기 안내') +
      '<span class="hint" id="voice-live" aria-live="polite">' + (s.listening ? esc(s.interim || '듣고 있어요…') : '') + '</span></div></div>';
    return sheetFrame(C.dishEmoji(r.name) + ' ' + r.name, body, '<button class="btn" id="step-prev" data-action="voice-step" data-value="prev"' + (st.i ? '' : ' disabled') + '>이전</button>' +
      (last ? '<button class="btn btn-primary" id="step-next" data-action="voice-cook" data-value="' + esc(st.id) + '">🍽️ 요리했어요</button>' : '<button class="btn btn-primary" id="step-next" data-action="voice-step" data-value="next">다음 단계</button>'));
  }

  function renderVoiceSheet() {
    var s = ui.sheet;
    var can = !!speechCtor();
    var r = s.result;
    if (r && r.step) s.step = r.step;
    // 듣는 동안이나 아무 말이 없었을 때도 만드는 법을 그대로 보여 줘요
    if (s.step && ui.cookStep && findRecipe(s.step.id) && (r ? r.step : true)) return cookPage(s.step);
    var body = '<div class="voice-wrap">' +
      '<button type="button" class="voice-mic' + (s.listening ? ' is-listening' : '') + '" data-action="voice-listen" aria-label="' + (s.listening ? '그만 듣기' : '말하기') + '"' + (can ? '' : ' disabled') + '>🎙️</button>' +
      '<p class="voice-live" id="voice-live" aria-live="polite">' + esc(s.listening ? (s.interim || '듣고 있어요…') : (s.heard ? '“' + (s.shown || s.heard) + '”' : (can ? '마이크를 누르고 말해 주세요' : '이 브라우저는 말 듣기를 못 해요. 키보드 🎤로 말하거나 적어 주세요'))) + '</p>' +
      '</div>';
    var topic = ui.voiceLast && Date.now() - ui.voiceLast.at < 120000 ? ui.voiceLast.names : null;
    if (topic) body += '<p class="voice-topic row-tip"><span class="pill">💬 ' + esc(topic.join(', ')) + ' 이야기 중</span>' +
      infoTip('2분 안에는 재료 이름 없이 "두 개 먹었어", "그거 얼려줘"처럼 말해도 알아들어요. 잘못 말했으면 "두부 말고 우유였어"라고 하면 고쳐요.', '이어 말하기') + '</p>';
    if (r) {
      body += '<div class="voice-result is-' + esc(r.kind) + '">';
      if (r.kind === 'help') {
        // 주제별로 접어 둬요. 누르면 펼쳐지고, 예시를 누르면 바로 해 봐요.
        var hc = voiceCtx();
        body += '<p class="row-tip"><strong>이렇게 말해 보세요</strong>' + infoTip('예시를 누르면 바로 해 봐요. ✏️가 붙은 예시는 냉장고나 장보기를 바꾸는 말이라, 입력 칸에만 채워 줘요. 재료 이름을 바꿔서 보내 보세요.', '예시 쓰는 법') + '</p>' + VOICE_HELP.map(function (g, gi) {
          return '<details class="voice-help"' + (gi === 0 ? ' open' : '') + '><summary>' + g[0] + '</summary><div class="chips wrap">' + g[1].map(function (x) {
            return voiceExample(x, hc);
          }).join('') + '</div></details>';
        }).join('');
      } else if (r.html) body += '<div>' + r.html + '</div>';
      else if (r.text) body += '<p>' + esc(r.text) + '</p>';
      if (r.buttons) body += '<div class="row-wrap">' + r.buttons.map(function (b) {
        return '<button class="btn btn-sm" data-action="' + b[0] + '" data-value="' + esc(b[2]) + '">' + esc(b[1]) + '</button>';
      }).join('') + '</div>';
      if (s.step && ui.cookStep) body += '<div class="row-wrap"><button class="btn btn-sm btn-primary" data-action="voice-step" data-value="repeat">👩‍🍳 요리로 돌아가기</button></div>';
      if (r.next && r.next.length) body += '<div class="voice-next" role="group" aria-label="이어서 말해 보기"><span class="hint">💬 이어서</span>' + r.next.map(function (x) {
        return '<button class="chip" data-action="voice-try" data-value="' + esc(x) + '">“' + esc(x) + '”</button>';
      }).join('') + '</div>';
      if (r.teach && s.heard) {
        var tPick = C.teachPicks(s.heard, voiceCtx()), tChip = function (t) { return '<button class="chip" data-action="voice-teach" data-value="' + t[0] + '">' + esc(t[1]) + '</button>'; };
        body += '<div class="chips wrap voice-teach" role="group" aria-label="이 말은 무엇이었나요">' +
          tPick.map(function (id) { return tChip(VOICE_TEACH.filter(function (t) { return t[0] === id; })[0]); }).join('') + '</div>' +
          '<details class="voice-help"><summary>다른 뜻이에요</summary><div class="chips wrap">' +
          VOICE_TEACH.filter(function (t) { return tPick.indexOf(t[0]) < 0; }).map(tChip).join('') + '</div></details>';
      }
      body += '</div>';
    } else if (!s.listening && !s.heard) {
      var exCtx = voiceCtx();
      body += '<div class="chips wrap voice-ex">' + VOICE_EXAMPLES.map(function (x) {
        return voiceExample(x, exCtx);
      }).join('') + '</div>';
    }
    body += '<form class="add-row voice-form" id="voice-form" autocomplete="off"><input class="input" id="voice-text" aria-label="말 대신 적기" placeholder="말 대신 적어도 돼요" maxlength="120" enterkeyhint="send">' +
      '<button class="btn btn-primary" type="submit">하기</button></form>';
    var tip = '<p class="hint row-tip voice-tip">무엇이든 말해 보세요' + infoTip('재료 넣기·다 먹음·버림·얼리기, 장보기 담기·빼기, 지출·식비 적기, 요리 추천, 식단 짜기, 화면 이동, 취소까지 말 한마디로 해요. 못 알아들은 말은 뜻을 골라 주면 다음부터 알아들어요. 들은 말은 이 기기에만 남고, 설정 › 더 보기에서 지울 수 있어요.', '말로 하기 안내') + '</p>';
    body = body.replace('</div>', tip + '</div>');
    var spk = window.speechSynthesis || plugin('TextToSpeech') ? '<button class="btn btn-ghost btn-sm" data-action="voice-speak-toggle" aria-pressed="' + speakOn() + '" title="마이크로 말하면 대답을 소리로 읽어 줘요">' + (speakOn() ? '🔊 소리 대답' : '🔇 소리 끔') + '</button>' : '';
    return sheetFrame('🎙️ 말로 하기', body, spk + '<button class="btn btn-ghost btn-sm" data-action="voice-try" data-value="뭐라고 말하면 돼">도움말</button><span class="spacer"></span><button class="btn" data-action="close-sheet">닫기</button>');
  }

  /* ---------- 말로 넣기 ---------- */

  /**
   * 안드로이드 앱 화면은 브라우저 말 듣기가 없어서, 휴대폰의 음성 인식(플러그인)을
   * 브라우저 SpeechRecognition과 같은 모양으로 감싸 써요.
   */
  function nativeSpeechCtor() {
    var P = plugin('SpeechRecognition');
    if (!P || typeof P.start !== 'function') return null;
    return function NativeRec() {
      var self = this;
      var ended = false;
      var finish = function (err) {
        if (ended) return;
        ended = true;
        if (err && self.onerror) self.onerror({ error: err });
        if (self.onend) self.onend();
      };
      this.lang = 'ko-KR';
      this.start = function () {
        var ask = typeof P.requestPermissions === 'function' ? P.requestPermissions() : Promise.resolve(null);
        ask.then(function (perm) {
          if (perm && perm.speechRecognition && perm.speechRecognition !== 'granted') { finish('not-allowed'); return; }
          return P.start({ language: self.lang || 'ko-KR', maxResults: 3, partialResults: false, popup: false }).then(function (r) {
            var m = (r && r.matches) || [];
            if (!m.length) { finish('no-speech'); return; }
            var res = [m.map(function (t) { return { transcript: t }; })];
            res[0].isFinal = true;
            if (self.onresult) self.onresult({ resultIndex: 0, results: res });
            finish();
          });
        }).catch(function (e) {
          finish(/permission|denied/i.test(String(e && e.message)) ? 'not-allowed' : 'no-speech');
        });
      };
      this.stop = function () { try { P.stop().catch(function () { /* 무시 */ }); } catch (e) { /* 무시 */ } };
      this.abort = this.stop;
    };
  }

  function speechCtor() { return window.SpeechRecognition || window.webkitSpeechRecognition || nativeSpeechCtor(); }

  function toggleVoice() {
    var s = ui.sheet;
    if (!s || s.type !== 'import') return;
    if (s.rec) { try { s.rec.stop(); } catch (e) { /* 무시 */ } return; }
    var Ctor = speechCtor();
    if (!Ctor) return;
    var rec = new Ctor();
    rec.lang = 'ko-KR';
    rec.interimResults = false;
    rec.continuous = true;
    var heard = [];
    rec.onresult = function (ev) {
      for (var i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) heard.push(ev.results[i][0].transcript);
    };
    rec.onerror = function (ev) {
      if (ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed')) showToast('마이크를 쓸 수 있게 허용해 주세요.');
      else if (ev && ev.error === 'no-speech') showToast('잘 들리지 않았어요. 다시 눌러 말해 주세요.');
    };
    rec.onend = function () {
      if (ui.sheet !== s) return;
      s.rec = null; s.listening = false;
      var list = C.spokenToList(heard.join(" "), D.PRESETS, D.NON_FOOD);
      if (list) {
        s.text = (s.text ? s.text.replace(/\s+$/, '') + '\n' : '') + list;
        renderSheet();
        readImportText();
      } else renderSheet();
    };
    s.rec = rec; s.listening = true;
    renderSheet();
    try { rec.start(); } catch (e) { s.rec = null; s.listening = false; renderSheet(); }
  }

  function readImportText() {
    var s = ui.sheet;
    var text = s.text.trim();
    if (!text) { s.error = '주문목록을 붙여 넣거나 캡처를 올려 주세요.'; renderSheet(); return; }
    var parsed = C.parseAnyText(text, { presets: D.PRESETS, nonFood: D.NON_FOOD, today: today });
    s.fromReceipt = !!parsed.receipt;
    showImportResult(parsed.rows, parsed.source);
  }

  /** 복사해 둔 주문목록을 한 번에 붙여 넣고 바로 읽습니다. 앱에서는 안드로이드 클립보드를 직접 읽어요. */
  function pasteFromClipboard() {
    var s = ui.sheet;
    if (!s || s.type !== 'import') return;
    var cap = window.Capacitor;
    var plug = cap && cap.Plugins && cap.Plugins.ShareIn;
    var read = plug && typeof plug.clipboard === 'function' ? plug.clipboard().then(function (r) { return (r && r.text) || ''; })
      : (navigator.clipboard && navigator.clipboard.readText ? navigator.clipboard.readText() : Promise.reject(new Error('no clipboard')));
    read.then(function (text) {
      if (ui.sheet !== s) return;
      text = String(text || '').trim();
      if (!text) { s.error = '복사한 글이 없어요. 주문목록 화면에서 글을 길게 눌러 전체 선택 → 복사한 뒤 다시 눌러 주세요.'; renderSheet(); return; }
      s.text = (s.text ? s.text + '\n' : '') + text;
      s.error = '';
      readImportText();
    }, function () {
      if (ui.sheet !== s) return;
      s.error = '클립보드를 읽을 수 없었어요. 아래 칸을 길게 눌러 붙여넣기 해 주세요.';
      renderSheet();
      focusLater('import-paste');
    });
  }

  function setImportStatus(text) {
    if (!ui.sheet || ui.sheet.type !== 'import') return;
    ui.sheet.status = text;
    var el = $('import-status');
    if (el) el.textContent = text;
  }

  function readImportImages(files) {
    var s = ui.sheet;
    var list = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type); });
    if (!list.length) { s.error = '이미지 파일을 골라 주세요.'; renderSheet(); return; }
    s.busy = true;
    s.error = '';
    if (ai.sample && ai.images) readImagesWithClaude(list.slice(0, ai.maxImages));
    else readImagesWithOcr(list.slice(0, 5));
  }

  function readImagesWithClaude(files) {
    var s = ui.sheet;
    var ctl = new AbortController();
    s.ctl = ctl;
    s.status = 'Claude가 캡처 ' + files.length + '장을 읽고 있어요. 30초쯤 걸릴 수 있어요.';
    renderSheet();
    var prompt = [
      '이미지는 한국 온라인 쇼핑몰(쿠팡, G마켓, 옥션, 11번가, 토스쇼핑 등)의 주문 내역 화면 캡처이거나, 마트·편의점 종이 영수증 사진, 또는 온라인 영수증이에요.',
      '화면에 보이는 주문·구매 상품을 모두 찾아 JSON 배열로만 답해 주세요. 광고나 추천 상품, 할인·합계·세금 줄은 빼 주세요. 영수증의 줄임말 상품명(예: 서울우유1L, 깐마늘(봉))도 그대로 적고, 할인은 그 상품 금액에서 빼 주세요.',
      '각 항목: {"title": 상품명 그대로, "count": 주문 수량(숫자, 모르면 1), "price": 결제 금액(원, 숫자, 모르면 null), "date": 주문일 또는 도착일 "YYYY-MM-DD"(모르면 null, 연도가 안 보이면 오늘 ' + today + ' 기준 가장 가까운 과거), "food": 먹는 것이면 true 아니면 false, "ingredient": 냉장고에 넣을 일반 재료 이름(예: 우유, 대파, 돼지고기) 또는 null, "source": 쇼핑몰이나 마트 이름 또는 null}',
      '예: [{"title":"서울우유 나100% 1L","count":2,"price":5980,"date":"2026-12-15","food":true,"ingredient":"우유","source":"쿠팡"}]'
    ].join('\n');
    ai.sample.json(prompt, { images: files, signal: ctl.signal }).then(function (data) {
      if (ui.sheet !== s) return;
      var arr = Array.isArray(data) ? data : (data && Array.isArray(data.items) ? data.items : []);
      var rows = arr.filter(function (r) { return r && typeof r === 'object'; }).map(function (r) {
        return {
          title: String(r.title || '').slice(0, 200),
          count: Number(r.count) || 0,
          price: Number(r.price) > 0 ? Number(r.price) : null,
          date: typeof r.date === 'string' ? r.date : '',
          food: r.food !== false,
          ingredient: typeof r.ingredient === 'string' ? r.ingredient.slice(0, 20) : '',
          source: typeof r.source === 'string' ? r.source.slice(0, 20) : ''
        };
      });
      s.busy = false; s.status = ''; s.ctl = null;
      var detected = rows.map(function (r) { return r.source; }).filter(Boolean)[0] || '';
      showImportResult(rows, C.detectSource(detected) || detected);
    }, function (e) {
      if (ui.sheet !== s) return;
      s.busy = false; s.status = ''; s.ctl = null;
      if (!e || e.code !== 'cancelled') s.error = aiErrorText(e);
      renderSheet();
    });
  }

  var tesseractLoading = null;

  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tesseractLoading) return tesseractLoading;
    tesseractLoading = new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      sc.onload = function () { if (window.Tesseract) resolve(window.Tesseract); else reject(new Error('no Tesseract')); };
      sc.onerror = function () { tesseractLoading = null; reject(new Error('load failed')); };
      document.head.appendChild(sc);
    });
    return tesseractLoading;
  }

  /**
   * 캡처·사진을 글자 인식하기 좋게 다듬습니다.
   * - 작은 글씨는 키우고 흑백으로 바꿉니다. 다크 모드 캡처는 뒤집어요.
   * - 캡처: 명암을 늘려 흐린 회색 글씨를 진하게 합니다.
   * - 영수증 사진: 그늘·구김이 있어도 글자만 남도록 주변 밝기 기준(적응형)으로 흑백을 나눕니다.
   * - 길게 이어 찍은 캡처는 빈 줄에서 여러 조각으로 나눠 글씨가 작아지지 않게 합니다.
   * 반환: 캔버스 조각 배열
   */
  function prepareForOcr(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth;
        var h = img.naturalHeight;
        var scale = w < 900 ? 2 : (w < 1300 ? 1.5 : (w > 2400 ? 2400 / w : 1));
        var maxArea = 40000000; // 조각으로 나누므로 전체는 크게, 조각마다 캔버스 한도 아래로
        if (w * h * scale * scale > maxArea) scale = Math.sqrt(maxArea / (w * h));
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var target = Math.max(2000, cw * 2);
        var src = document.createElement('canvas');
        src.width = cw; src.height = Math.min(ch, 32000);
        var g = src.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, cw, src.height);
        ch = src.height;
        var data;
        try { data = g.getImageData(0, 0, cw, ch); } catch (e) { resolve([src]); return; }
        var px = data.data;
        var n = cw * ch;
        var gray = new Uint8ClampedArray(n);
        var hist = new Uint32Array(256);
        var sum = 0;
        for (var i = 0, j = 0; j < n; i += 4, j++) {
          var y = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000 | 0;
          gray[j] = y; hist[y] += 1; sum += y;
        }
        var photo = C.looksLikePhoto(Array.prototype.slice.call(hist));
        var out = photo ? adaptiveBinarize(gray, cw, ch) : stretchContrast(gray, hist, n, sum / n < 110);
        // 줄마다 어두운 점 수 → 빈 줄에서 자르기
        var ink = new Array(ch);
        for (var r = 0; r < ch; r++) {
          var c = 0;
          for (var x = 0, o = r * cw; x < cw; x += 2) if (out[o + x] < 128) c++;
          ink[r] = c;
        }
        var cuts = C.findCuts(ink, target);
        var parts = [];
        for (var k = 0; k + 1 < cuts.length; k++) {
          var y0 = cuts[k]; var y1 = cuts[k + 1];
          var cv = document.createElement('canvas');
          cv.width = cw; cv.height = y1 - y0;
          var pg = cv.getContext('2d');
          var part = pg.createImageData(cw, y1 - y0);
          var pp = part.data;
          for (var q = 0, t = y0 * cw; q < pp.length; q += 4, t++) { pp[q] = pp[q + 1] = pp[q + 2] = out[t]; pp[q + 3] = 255; }
          pg.putImageData(part, 0, 0);
          parts.push(cv);
        }
        parts.photo = photo;
        resolve(parts);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }

  /** 캡처용: 아래·위 1%를 잘라 명암을 늘리고, 흐린 회색 글씨를 진하게 합니다. */
  function stretchContrast(gray, hist, n, invert) {
    var lo = 0; var hi = 255; var acc = 0;
    for (lo = 0; lo < 255 && (acc += hist[lo]) < n * 0.01; lo++) { /* 아래 1% */ }
    acc = 0;
    for (hi = 255; hi > 0 && (acc += hist[hi]) < n * 0.01; hi--) { /* 위 1% */ }
    var span = Math.max(1, hi - lo);
    var out = new Uint8ClampedArray(n);
    for (var i = 0; i < n; i++) {
      var v = (gray[i] - lo) * 255 / span;
      v = v < 0 ? 0 : (v > 255 ? 255 : v);
      if (invert) v = 255 - v;
      out[i] = v > 200 ? 255 : v * 0.85;
    }
    return out;
  }

  /** 사진용: 주변(글자 몇 개 크기) 평균보다 15% 이상 어두운 점만 글자로 남깁니다(Bradley 방식). */
  function adaptiveBinarize(gray, w, h) {
    var integral = new Float64Array((w + 1) * (h + 1));
    for (var y = 1; y <= h; y++) {
      var row = 0;
      for (var x = 1; x <= w; x++) {
        row += gray[(y - 1) * w + (x - 1)];
        integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + row;
      }
    }
    var half = Math.max(8, Math.round(w / 32));
    var out = new Uint8ClampedArray(w * h);
    for (var yy = 0; yy < h; yy++) {
      var y0 = Math.max(0, yy - half); var y1 = Math.min(h, yy + half + 1);
      for (var xx = 0; xx < w; xx++) {
        var x0 = Math.max(0, xx - half); var x1 = Math.min(w, xx + half + 1);
        var area = (y1 - y0) * (x1 - x0);
        var total = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
        out[yy * w + xx] = gray[yy * w + xx] * area < total * 0.85 ? 0 : 255;
      }
    }
    return out;
  }

  /** 인식 결과에서 믿을 만한 줄만 모읍니다. 그림을 글자로 잘못 읽은 줄은 확신도가 낮습니다. */
  function ocrLines(res) {
    var d = (res && res.data) || {};
    if (Array.isArray(d.lines) && d.lines.length) {
      return d.lines.filter(function (l) {
        var t = String(l.text || '').trim();
        if (!t) return false;
        return l.confidence >= 45 || (l.confidence >= 20 && /[가-힣]{2,}/.test(t));
      }).map(function (l) { return String(l.text).trim(); }).join('\n');
    }
    return d.text || '';
  }

  /** 사진 한 장의 글자를 읽어요. 앱은 휴대폰 글자 인식, 웹은 Tesseract(숫자 위주). */
  function readPhotoText(file) {
    var native = nativeOcr();
    if (native) return fileToBase64(file).then(function (b64) { return native.readText({ data: b64 }); }).then(function (r) { return (r && r.text) || ''; });
    var worker = null;
    return loadTesseract().then(function (T) { return T.createWorker('eng'); }).then(function (w) {
      worker = w;
      // 포장지 날짜는 여기저기 흩어진 짧은 글이라 '드문드문 글(11)'로 읽어요.
      return w.setParameters({ tessedit_pageseg_mode: '11' }).catch(function () {});
    }).then(function () {
      return prepareForOcr(file).catch(function () { return [file]; });
    }).then(function (parts) {
      var texts = [];
      return parts.reduce(function (p, part) {
        return p.then(function () { return worker.recognize(part).then(function (r) { texts.push((r.data && r.data.text) || ''); }); });
      }, Promise.resolve()).then(function () { return texts.join('\n'); });
    }).then(function (text) {
      if (worker) worker.terminate();
      return text;
    }, function (err) {
      if (worker) try { worker.terminate(); } catch (e) { /* 무시 */ }
      throw err;
    });
  }

  /** 포장지 사진에서 유통기한을 찾아 재료 창의 기한 칸을 채워요. */
  function readExpiryPhoto(file) {
    var s = ui.sheet;
    if (!s || s.type !== 'item') return;
    s.expBusy = true;
    renderSheet();
    readPhotoText(file).then(function (text) {
      if (ui.sheet !== s) return;
      s.expBusy = false;
      var iso = C.findExpiryDate(text, today);
      if (iso) {
        s.draft.expiresAt = iso;
        s.autoExpiry = false;
        if (s.touched) s.touched.expiresAt = true;
        if (s.errors) delete s.errors.expiresAt;
        renderSheet();
        showToast('유통기한을 ' + formatDate(iso) + C.josa(formatDate(iso), '으로', '로') + ' 채웠어요. 맞는지 한 번 봐 주세요.');
      } else {
        renderSheet();
        showToast('날짜를 찾지 못했어요. 날짜 부분을 가까이, 밝게 찍어 주세요.');
      }
    }).catch(function () {
      if (ui.sheet !== s) return;
      s.expBusy = false;
      renderSheet();
      showToast('사진을 읽지 못했어요. 인터넷 연결을 확인해 주세요.');
    });
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).replace(/^data:[^,]*,/, '')); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(file);
    });
  }

  function nativeOcr() {
    var cap = window.Capacitor;
    var p = cap && cap.Plugins && cap.Plugins.ShareIn;
    return p && typeof p.readText === 'function' && cap.isNativePlatform && cap.isNativePlatform() ? p : null;
  }

  /** 앱에서는 휴대폰에 든 구글 글자 인식(ML Kit)으로, 웹에서는 무료 글자 인식(Tesseract)으로 캡처를 읽습니다. */
  function readImagesWithOcr(files) {
    var s = ui.sheet;
    var cancelled = false;
    s.ctl = { abort: function () { cancelled = true; } };
    s.status = '글자 인식을 준비하고 있어요.';
    renderSheet();
    var native = nativeOcr();
    var worker = null;
    var run;
    if (native) {
      run = files.reduce(function (p, f, idx) {
        return p.then(function (texts) {
          if (cancelled) return texts;
          setImportStatus('캡처 ' + (idx + 1) + '/' + files.length + '장을 읽고 있어요.');
          return fileToBase64(f).then(function (b64) {
            return native.readText({ data: b64 });
          }).then(function (r) { texts.push((r && r.text) || ''); return texts; });
        });
      }, Promise.resolve([])).then(function (texts) { return texts.join('\n'); });
    } else {
      run = loadTesseract().then(function (T) {
        return T.createWorker('kor+eng', 1, {
          logger: function (m) {
            if (m && m.status === 'recognizing text') setImportStatus('글자를 읽고 있어요 ' + Math.round((m.progress || 0) * 100) + '%');
            else if (m && /load|initializ/.test(m.status || '')) setImportStatus('글자 인식 데이터를 받고 있어요. 처음 한 번만 조금 걸려요.');
          }
        });
      }).then(function (w) {
        worker = w;
        return w.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '4' }).catch(function () {});
      }).then(function () {
        var texts = [];
        return files.reduce(function (p, f) {
          return p.then(function () {
            if (cancelled) return null;
            return prepareForOcr(f).catch(function () { return [f]; }).then(function (parts) {
              // 영수증 사진은 한 덩어리 글(6), 캡처는 크기가 다른 줄 묶음(4)으로 읽는 게 더 잘 맞아요.
              return worker.setParameters({ tessedit_pageseg_mode: parts.photo ? '6' : '4' }).catch(function () {}).then(function () {
                return parts.reduce(function (pp, part, pi) {
                  return pp.then(function () {
                    if (cancelled) return null;
                    if (parts.length > 1) setImportStatus('긴 캡처를 ' + (pi + 1) + '/' + parts.length + ' 조각째 읽고 있어요.');
                    return worker.recognize(part).then(function (res) { texts.push(ocrLines(res)); });
                  });
                }, Promise.resolve());
              });
            });
          });
        }, Promise.resolve()).then(function () { return texts.join('\n'); });
      });
    }
    run.then(function (text) {
      if (worker) worker.terminate();
      if (ui.sheet !== s || cancelled) { if (ui.sheet === s) { s.busy = false; s.status = ''; renderSheet(); } return; }
      s.busy = false; s.status = ''; s.ctl = null;
      s.fromOcr = true;
      s.text = (s.text ? s.text + '\n' : '') + C.cleanOcrText(text).trim();
      readImportText();
    }).catch(function () {
      if (worker) try { worker.terminate(); } catch (e) { /* 무시 */ }
      if (ui.sheet !== s) return;
      s.busy = false; s.status = ''; s.ctl = null;
      s.error = '캡처 글자 인식을 하지 못했어요. 인터넷 연결을 확인하거나, 주문목록 글을 복사해 붙여 넣어 주세요.';
      renderSheet();
    });
  }

  function commitImport() {
    var s = ui.sheet;
    var clearSample = state.sample && s.clearSample;
    var chosen = s.result.items.filter(function (c) { return c.selected && String(c.name || '').trim() && Number(c.qty) > 0; });
    if (!chosen.length) return;
    var removedShopping = 0;
    closeSheet(true);
    commit(function () {
      if (clearSample) state = dropSample();
      chosen.forEach(function (c) {
        var item = C.normalizeItem({
          name: c.name, emoji: c.emoji, category: c.category, location: c.location, qty: c.qty, unit: c.unit,
          boughtAt: c.boughtAt, expiresAt: c.expiresAt, memo: c.memo + (c.source ? ' · ' + c.source : ''),
          unitPrice: c.price ? c.price / Number(c.qty) : null, source: c.source, fridgeId: targetFridge(), addedAt: Date.now()
        });
        state.items.push(item);
        if (c.price) state.purchases.push({ id: C.uid(), name: item.name, price: c.price, at: c.boughtAt, source: c.source });
        state.imports.push(c.key);
      });
      if (state.imports.length > 2000) state.imports = state.imports.slice(-2000);
      var before = state.shopping.length;
      state.shopping = state.shopping.filter(function (sh) {
        return sh.done || !chosen.some(function (c) { return C.canonical(c.name, D.SYNONYMS) === C.canonical(sh.name, D.SYNONYMS); });
      });
      removedShopping = before - state.shopping.length;
      state.sample = clearSample ? false : state.sample;
    }, { msg: '식재료 ' + chosen.length + '개를 냉장고에 넣었어요.' + (removedShopping ? ' 산 것 ' + removedShopping + '개는 장보기 목록에서 지웠어요.' : '') });
  }

  /* ---------- 시트 공통 ---------- */

  function sheetFrame(title, body, foot) {
    return '<div class="sheet-backdrop" data-action="close-sheet"></div>' +
      '<section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">' +
      '<header class="sheet-head"><h2 id="sheet-title">' + esc(title) + '</h2>' +
      '<button class="icon-btn" data-action="close-sheet" aria-label="닫기">' + icon('close') + '</button></header>' +
      '<div class="sheet-body" id="sheet-body">' + body + '</div>' +
      '<footer class="sheet-foot">' + foot + '</footer></section>';
  }

  function renderSheet() {
    var layer = $('sheet-layer');
    if (!ui.sheet) {
      layer.hidden = true;
      layer.innerHTML = '';
      document.body.classList.remove('sheet-open');
      return;
    }
    var body = $('sheet-body');
    var scroll = body ? body.scrollTop : 0;
    var focusId = document.activeElement && layer.contains(document.activeElement) ? document.activeElement.id : null;
    var opening = layer.hidden;
    var t = ui.sheet.type;
    // 같은 창을 다시 그릴 때만(말하기 창은 답이 바뀔 때마다 새로 시작해요)
    var boxesAt = !opening && drawnSheet === ui.sheet && t !== 'voice' ? openedIn(layer) : {};
    drawnSheet = ui.sheet;
    layer.innerHTML = airy(t === 'item' ? renderItemSheet() : t === 'samelot' ? renderSameLotSheet() : t === 'log' ? renderLogSheet() : t === 'ate' ? renderAteSheet() : t === 'broad' ? renderBroadSheet() : t === 'year' ? renderYearSheet() : t === 'pick-tips' ? renderPickSheet() : t === 'away' ? renderAwaySheet() : t === 'festive' ? renderFestiveSheet() : t === 'import' ? renderImportSheet() : t === 'cook' ? renderCookSheet() : t === 'plan-pick' ? renderPlanPickSheet() : t === 'recipe-edit' ? renderRecipeEditSheet() : t === 'check' ? renderCheckSheet() : t === 'sweep' ? renderSweepSheet() : t === 'news' ? renderNewsSheet() : t === 'datefix' ? renderDateFixSheet() : t === 'namefix' ? renderNameFixSheet() : t === 'voice' ? renderVoiceSheet() : renderSettingsSheet());
    if (!opening) layer.querySelector('.sheet').style.animation = 'none';
    layer.hidden = false;
    document.body.classList.add('sheet-open');
    var nb = $('sheet-body');
    reopenIn(layer, boxesAt);
    if (nb) nb.scrollTop = scroll;
    if (focusId && $(focusId)) $(focusId).focus({ preventScroll: true });
    else if (!layer.contains(document.activeElement)) {
      var heading = layer.querySelector('.sheet-head .icon-btn');
      if (heading) heading.focus({ preventScroll: true });
    }
  }

  function closeSheet(silent) {
    stopScan();
    stepWake(false);
    if (!ui.sheet) return;
    if (ui.sheet.rec) try { ui.sheet.rec.abort(); } catch (e) { /* 무시 */ }
    var back = ui.sheet.returnFocus;
    ui.sheet = null;
    renderSheet();
    if (!silent && back && document.body.contains(back)) back.focus({ preventScroll: true });
  }

  /* ---------- 토스트 ---------- */

  var toastTimer = null;
  var toastActions = [];

  /** 식구 소식: '되돌리기' 같은 단추가 떠 있으면 가리지 않고 사라진 뒤에 보여 줘요. */
  var newsTimer = 0;
  function newsToast(msg) {
    window.clearTimeout(newsTimer);
    if (!$('toast').hidden && toastActions.length) newsTimer = window.setTimeout(function () { newsToast(msg); }, 700);
    else showToast(msg);
  }

  function showToast(msg, actions) {
    var el = $('toast');
    toastActions = actions || [];
    el.innerHTML = airy('<span class="msg">' + esc(msg) + '</span>') +
      toastActions.map(function (a, i) { return '<button data-action="toast" data-index="' + i + '">' + esc(a.label) + '</button>'; }).join('');
    el.hidden = false;
    liftFab(el);
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(hideToast, toastActions.length ? 6500 : Math.min(7000, Math.max(3000, String(msg).length * 120)));
  }

  /** 안내가 떠 있는 동안 '재료 넣기' 버튼을 안내 위로 비켜 두어 '되돌리기'와 헷갈려 눌리지 않게 해요. */
  function liftFab(toast) {
    var root = document.documentElement, up = toast && !toast.hidden ? toast.offsetHeight : 0;
    root.style.setProperty('--toast-up', up ? up + 'px' : '0px');
  }

  function hideToast() {
    var el = $('toast');
    el.hidden = true;
    liftFab(null);
    el.innerHTML = '';
    toastActions = [];
  }

  /* ---------- 전체 그리기 ---------- */

  var RENDERERS = { fridge: renderFridge, plan: renderPlan, shopping: renderShopping, recipes: renderRecipes, stats: renderStats };

  var TABS = [
    { view: 'fridge', label: '냉장고', icon: 'fridge' },
    { view: 'plan', label: '식단', icon: 'calendar' },
    { view: 'recipes', label: '파먹기', icon: 'pot' },
    { view: 'shopping', label: '장보기', icon: 'cart' },
    { view: 'stats', label: '기록', icon: 'chart' }
  ];

  function renderTabs() {
    var sum = C.summarize(state.items, today, soonDays());
    var badges = {
      fridge: sum.expired + sum.today + sum.soon,
      shopping: state.shopping.filter(function (s) { return !s.done; }).length
    };
    $('tabbar').innerHTML = '<div class="tabbar-inner">' + TABS.map(function (t) {
      var b = badges[t.view];
      return '<button class="tab" data-action="nav" data-view="' + t.view + '"' + (ui.view === t.view ? ' aria-current="page"' : '') + '>' +
        icon(t.icon) + '<span>' + t.label + '</span>' +
        (b ? '<span class="badge" aria-label="' + (t.view === 'fridge' ? '먼저 먹을 재료 ' : '살 것 ') + b + '개">' + b + '</span>' : '') +
        '</button>';
    }).join('') + '</div>';
  }

  /** 저장이 안 되고 있으면 어느 화면에서든 맨 위에 알려요. */
  function saveBanner() {
    if (!saveFailed) return '';
    return '<div class="banner low-stock" role="alert" id="save-failed"><p><span aria-hidden="true">💾</span> <strong>방금 바꾼 내용을 저장하지 못했어요</strong>' +
      infoTip('이 기기의 저장 공간이 꽉 찼거나 브라우저가 저장을 막고 있어요. 지금 창을 닫으면 바꾼 내용이 사라질 수 있으니 설정에서 백업해 두고, 공간을 비운 뒤 다시 저장을 눌러 주세요.') + '</p>' +
      '<button class="btn btn-sm" data-action="save-again">다시 저장</button></div>';
  }

  /** 옆으로 미는 버튼 줄: 다시 그려도 민 자리를 지키고, 처음 그릴 땐 고른 버튼이 보이게 해요. */
  function chipRows() { return [].slice.call($('view').querySelectorAll('.chips[aria-label]:not(.wrap)')); }
  function keepChipRows(was) {
    chipRows().forEach(function (row) {
      var key = row.getAttribute('aria-label'), on = row.querySelector('[aria-pressed="true"]');
      if (was[key] !== undefined) { row.scrollLeft = was[key]; return; }
      if (!on) return;
      var a = row.getBoundingClientRect(), b = on.getBoundingClientRect();
      if (b.right > a.right || b.left < a.left) row.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
    });
  }
  var drawnView = null, drawnSheet = null;
  function render() {
    var view = $('view');
    var rowsAt = {};
    chipRows().forEach(function (row) { rowsAt[row.getAttribute('aria-label')] = row.scrollLeft; });
    var boxesAt = drawnView === ui.view ? openedIn(view) : {};
    drawnView = ui.view;
    var active = document.activeElement;
    var focusId = active && view.contains(active) ? active.id : null;
    var sel = null;
    if (focusId) { try { sel = [active.selectionStart, active.selectionEnd]; } catch (e) { sel = null; } }

    $('today-label').innerHTML = esc(formatDate(today)) + '<span class="date-today"> · 오늘</span>';
    view.innerHTML = airy(saveBanner() + RENDERERS[ui.view]());
    keepChipRows(rowsAt);
    reopenIn(view, boxesAt);
    $('fab').hidden = ui.view !== 'fridge' || !fridgeItems().length;
    renderTabs();
    updateBell();
    // 화면을 새로 그린 뒤의 길이로 다시 재요(처음 열 때 큰 버튼이 목록을 덮고 남지 않게).
    if (window.requestAnimationFrame) requestAnimationFrame(sizeFab); else sizeFab();

    if (focusId) {
      var el = $(focusId);
      if (el) {
        el.focus({ preventScroll: true });
        if (sel && sel[0] !== null && sel[0] !== undefined) { try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* 무시 */ } }
      }
    }
  }

  /* 식구나 다른 탭이 바꿔서 뒤에서 새로 그릴 때: 적던 글과 커서, 펼쳐 둔 칸을 그대로 옮겨요. */
  var lastTyped = 0, softTimer = null, softWant = { view: false, sheet: false };
  function typedFields() {
    return [].slice.call(document.querySelectorAll('#view input, #view textarea, #sheet-layer input, #sheet-layer textarea')).filter(function (el) {
      return !/^(checkbox|radio|file|button|submit|range|hidden)$/.test(el.type);
    });
  }
  function fieldKey(el) { return el.id || el.tagName + JSON.stringify(el.dataset) + (el.name || ''); }
  function openBoxes() { return [].slice.call(document.querySelectorAll('#view details, #sheet-layer details')); }
  /** 접는 칸의 이름. '만드는 법'은 요리마다 있으니 어느 카드의 것인지도 함께 봐요. */
  function boxKey(d) {
    var h = d.querySelector('summary'), card = d.closest && d.closest('.recipe[id], li.day'), dish = card && !card.id && card.querySelector('strong');
    return d.id || (card ? (card.id || (dish ? dish.textContent : '')) + '/' : '') + (h ? h.textContent.replace(/[0-9]+/g, '') : '');
  }
  /** 다시 그려도 펼쳐 둔 칸은 펼친 채로 둬요 */
  function openedIn(root) {
    var out = {};
    [].forEach.call(root ? root.querySelectorAll('details') : [], function (d) { if (d.open) out[boxKey(d)] = true; });
    return out;
  }
  function reopenIn(root, was) {
    [].forEach.call(root.querySelectorAll('details'), function (d) { if (was[boxKey(d)]) d.open = true; });
  }
  function keepTyped(draw) {
    var typed = {}, open = {}, now = document.activeElement, at = null, key = null;
    typedFields().forEach(function (el) {
      if (el.value !== el.defaultValue) typed[fieldKey(el)] = el.value;
      if (el === now) { key = fieldKey(el); try { at = [el.selectionStart, el.selectionEnd]; } catch (e) { at = null; } }
    });
    openBoxes().forEach(function (d) { open[boxKey(d)] = d.open; });
    draw();
    openBoxes().forEach(function (d) { var k = boxKey(d); if (k in open && d.open !== open[k]) d.open = open[k]; });
    typedFields().forEach(function (el) {
      var k = fieldKey(el);
      if (k in typed && el.value !== typed[k]) el.value = typed[k];
      if (k !== key) return;
      if (document.activeElement !== el) el.focus({ preventScroll: true });
      if (at && at[0] !== null) { try { el.setSelectionRange(at[0], at[1]); } catch (e) { /* 날짜 칸 등은 커서가 없어요 */ } }
    });
  }
  /** 글자를 치는 중이면 손을 멈출 때까지 기다려요(한글이 조합되다 끊기지 않게). */
  function softDraw(view, sheet) {
    softWant.view = softWant.view || view;
    softWant.sheet = softWant.sheet || sheet;
    window.clearTimeout(softTimer);
    if (Date.now() - lastTyped < 3000 && typedFields().indexOf(document.activeElement) >= 0) {
      softTimer = window.setTimeout(function () { softDraw(false, false); }, 1000);
      return;
    }
    var w = softWant;
    softWant = { view: false, sheet: false };
    keepTyped(function () {
      if (w.view) render();
      if (w.sheet && ui.sheet && ui.sheet.type !== 'import') renderSheet();
    });
  }

  function setView(v) {
    if (VIEWS.indexOf(v) < 0) v = 'fridge';
    if (ui.view === v) { window.scrollTo(0, 0); return; }
    ui.prevView = ui.view;
    ui.view = v;
    if (window.location.hash.replace('#', '') !== v) {
      try { window.history.replaceState(null, '', '#' + v); } catch (e) { window.location.hash = v; }
    }
    render();
    window.scrollTo(0, 0);
  }

  /* ---------- 이벤트 ---------- */

  var ACTIONS = {
    'plan-past': function () { ui.planShowPast = !ui.planShowPast; render(); },
    tip: function (el) { showTip(el); },
    nav: function (el) {
      // 읽고 지나갈 안내는 화면을 옮기면 치워요. '되돌리기'가 있는 안내는 남겨 둬요.
      if (!toastActions.length) hideToast();
      setView(el.dataset.view);
    },
    'add-item': function () { openItemSheet(null); },
    'item-edit-open': function () {
      if (!ui.sheet || ui.sheet.type !== 'item') return;
      ui.sheet.editOpen = true;
      renderSheet();
      var body = document.querySelector('.sheet-body');
      if (body) body.scrollTop = 0;
    },
    'open-item': function (el) { openItemSheet(el.dataset.id); },
    'use-one': function (el) { useOne(el.dataset.id); },
    'part-open': function () {
      var it = ui.sheet && findItem(ui.sheet.id), ps = it && C.partSteps(it.qty, it.unit);
      if (!ps) return;
      ui.sheet.part = ui.sheet.part ? null : ps.start;
      renderSheet();
      refocus('[data-action="part-open"]');
    },
    'part-step': function (el) {
      var it = ui.sheet && findItem(ui.sheet.id), ps = it && C.partSteps(it.qty, it.unit);
      if (!ps) return;
      ui.sheet.part = Math.min(ps.max, Math.max(ps.step, Math.round((ui.sheet.part + Number(el.dataset.dir) * ps.step) * 100) / 100));
      renderSheet();
      refocus('[data-action="part-step"][data-dir="' + el.dataset.dir + '"]:not(:disabled)', '[data-action="part-step"]:not(:disabled)');
    },
    'part-do': function (el) { usePart(el.dataset.id, el.dataset.kind); },
    finish: function (el) { finishItem(el.dataset.id, el.dataset.kind); },
    'delete-item': function (el) {
      var item = findItem(el.dataset.id);
      if (!item) return;
      closeSheet(true);
      commit(function () { state.items = state.items.filter(function (x) { return x.id !== item.id; }); },
        { msg: item.name + C.josa(item.name, '을', '를') + ' 삭제했어요. 기록에는 남기지 않았어요.' });
    },
    status: function (el) { ui.status = ui.status === el.dataset.value ? 'all' : el.dataset.value; render(); },
    location: function (el) { ui.location = el.dataset.value; ui.category = 'all'; render(); },
    category: function (el) { ui.category = el.dataset.value; render(); },
    'reset-filters': function () { ui.location = 'all'; ui.category = 'all'; ui.status = 'all'; ui.query = ''; render(); },
    'clear-sample': function () {
      var own = state.sample ? dropSample() : emptyState(), n = own.items.length;
      commit(function () { state = own; },
        { msg: n ? '예시를 비웠어요. 직접 넣은 재료 ' + n + '개는 남겨 뒀어요.' : '예시를 비웠어요. 첫 재료를 넣어 보세요.' });
    },
    'close-sheet': function () { closeSheet(false); },
    'pick-preset': function (el) {
      var p = (el.dataset.dish ? C.foodPreset : C.findPreset)(el.dataset.name, D.PRESETS);
      if (!p || !ui.sheet) return;
      ui.sheet.note = applyPreset(ui.sheet.draft, p);
      ui.sheet.errors = {};
      renderSheet();
      focusLater('f-qty');
    },
    'draft-fridge': function (el) { ui.sheet.draft.fridgeId = el.dataset.value; renderSheet(); },
    'pick-fridge': function (el) { setFridge(el.dataset.value); render(); },
    'add-fridge': function () {
      var f = { id: 'f' + C.uid(), name: C.autoFridgeName(state.fridges), createdAt: Date.now() };
      commit(function () { state.fridges.push(f); }, { msg: '‘' + f.name + '’ 냉장고를 만들었어요. 별명은 설정에서 바꿀 수 있어요.' });
      setFridge(f.id);
      render();
      if (ui.sheet && ui.sheet.type === 'settings') renderSheet();
    },
    'remove-fridge': function (el) {
      var id = el.dataset.value;
      var f = fridgeById(id);
      if (!f || state.fridges.length < 2) return;
      var rest = state.fridges.filter(function (x) { return x.id !== id; });
      var moved = state.items.filter(function (it) { return it.fridgeId === id; }).length;
      commit(function () {
        state.fridges = state.fridges.filter(function (x) { return x.id !== id; });
        state.items.forEach(function (it) { if (it.fridgeId === id) it.fridgeId = rest[0].id; });
      }, { msg: '‘' + f.name + '’ 냉장고를 뺐어요.' + (moved ? ' 재료 ' + moved + '개는 ‘' + rest[0].name + '’로 옮겼어요.' : ''), undo: true });
      if (currentFridge() === id) setFridge(rest[0].id);
      render();
      if (ui.sheet && ui.sheet.type === 'settings') renderSheet();
    },
    'avoid-add': function (el) { addAvoid(el.dataset.value); },
    'long-keep': function () {
      var ids = longRows().map(function (r) { return r.item.id; });
      keySet(LONG_OK_KEY, JSON.stringify(longOk().concat(ids).slice(-200)));
      render(); showToast('👌 기한을 그대로 둘게요.');
    },
    'long-fix': function () {
      var rows = longRows(), to = {};
      if (!rows.length) return;
      rows.forEach(function (r) { to[r.item.id] = r.expiresAt; });
      var past = rows.filter(function (r) { return r.expiresAt < today; }).length;
      commit(function () { state.items = state.items.map(function (x) { return to[x.id] ? Object.assign({}, x, { expiresAt: to[x.id] }) : x; }); },
        { msg: '🗓️ ' + rows.map(function (r) { return r.item.name; }).join(', ') + ' 기한을 고쳤어요.' + (past ? ' 기한이 지난 게 ' + past + '개 있어요. 먹기 전에 살펴봐 주세요.' : '') });
    },
    'low-shop-all': function () {
      var rows = lowStockList();
      if (!rows.length) return;
      commit(function () {
        rows.forEach(function (r) { state.shopping.unshift({ id: C.uid(), name: r.name, done: false, addedAt: Date.now() }); });
      }, { msg: '🛒 ' + rows.map(function (r) { return r.name; }).join(', ') + C.josa(rows[rows.length - 1].name, '을', '를') + ' 장보기에 담았어요.' });
    },
    'low-remove': function (el) {
      var v = el.dataset.value;
      commit(function () { if (state.lowAlerts) delete state.lowAlerts[v]; }, { msg: '🔕 ' + v + ' 개수 알림을 껐어요.' });
      renderSheet();
    },
    'avoid-remove': function (el) {
      var v = el.dataset.value;
      commit(function () { state.settings.avoid = state.settings.avoid.filter(function (a) { return a !== v; }); }, { msg: v + ' 빼기를 풀었어요.' });
      renderSheet();
    },
    'reroll-nickname': function () {
      commit(function () { state.settings.nickname = C.autoNickname(); });
      render();
      renderSheet();
    },
    'reroll-fridge-name': function (el) {
      var f = fridgeById(el.dataset.value);
      if (!f) return;
      var others = state.fridges.filter(function (x) { return x !== f; });
      commit(function () { f.name = C.autoFridgeName(others.concat([{ name: f.name }])); });
      render();
      renderSheet();
    },
    'draft-loc': function (el) {
      var s = ui.sheet;
      s.draft.location = el.dataset.value;
      s.touched.location = true;
      if (s.preset && s.autoExpiry) s.note = fillExpiryFromPreset(s.draft, s.preset);
      // 있던 재료를 냉동으로 옮기면 기한도 냉동 기한으로(말로 옮길 때와 같게). 이 화면에서 날짜를 직접 골랐으면 그대로 둬요.
      var was = s.id && !s.touched.expiresAt ? findItem(s.id) : null;
      if (was) {
        var mvd = was.location === s.draft.location ? was : moveChange(was, s.draft.location);
        s.draft.expiresAt = mvd.expiresAt || '';
        s.draft.frozenAt = mvd.frozenAt; s.draft.thawTo = mvd.thawTo;
      }
      renderSheet();
    },
    'qty-step': function (el) {
      var d = ui.sheet.draft;
      var unit = d.unit;
      var step = unit === 'g' || unit === 'ml' ? 50 : unit === 'kg' || unit === 'L' ? 0.5 : 1;
      var next = Math.round(((Number(d.qty) || 0) + step * Number(el.dataset.dir)) * 100) / 100;
      d.qty = Math.max(next, step);
      ui.sheet.touched.qty = true;
      var input = $('f-qty');
      if (input) input.value = d.qty;
    },
    'exp-quick': function (el) {
      var v = el.dataset.value;
      var d = ui.sheet.draft;
      if (v === 'none') d.expiresAt = '';
      else if (v.indexOf('to:') === 0) d.expiresAt = v.slice(3);
      else if (v === '1m') d.expiresAt = C.addMonths(today, 1);
      else if (v === '3m') d.expiresAt = C.addMonths(today, 3);
      else d.expiresAt = C.addDays(today, Number(v));
      ui.sheet.autoExpiry = false;
      ui.sheet.touched.expiresAt = true;
      var input = $('f-expires');
      if (input) input.value = d.expiresAt;
      showExpHint();
      if (el.closest('#exp-follow')) showToast('기한을 ' + C.nearDate(d.expiresAt, today) + '까지로 바꿨어요. 저장을 눌러 주세요.');
      showExpFollow();
    },
    'open-settings': function () { openSettings(); },
    'voice-open': function () { openVoice(); },
    'voice-listen': function () { startVoiceListen(); },
    'voice-speak-toggle': function () {
      try { localStorage.setItem(SPEAK_KEY, speakOn() ? 'off' : 'on'); } catch (e) { /* 무시 */ }
      if (!speakOn() && window.speechSynthesis) window.speechSynthesis.cancel();
      if (!speakOn() && plugin('TextToSpeech')) try { plugin('TextToSpeech').stop(); } catch (e) { /* 무시 */ }
      renderSheet();
    },
    'voice-try': function (el) { runVoice(el.dataset.value); },
    'voice-fill': function (el) {
      var box = $('voice-text');
      if (!box) return;
      box.value = el.dataset.value;
      box.focus();
      box.scrollIntoView({ block: 'center' });
    },
    'sweep-expired': function () { openSweep(); },
    'sweep-pick': function (el) {
      ui.sheet.picks[el.dataset.id] = el.dataset.value;
      [].forEach.call(el.parentNode.children, function (b) { b.setAttribute('aria-pressed', String(b === el)); });
      document.querySelector('.sheet [data-action="sweep-apply"]').textContent = sweepLabel();
    },
    'sweep-apply': function () { applySweep(); },
    'voice-confirm': function () { var pc = ui.pendingCmd; ui.pendingCmd = null; if (pc) { ui.voiceIntent = pc.intent; doVoice(pc); } },
    'voice-shop': function (el) { closeSheet(true); addShopping(el.dataset.value); },
    'voice-cook': function (el) {
      // 오늘 식단의 그 요리면 식단에도 '해 먹음'으로 표시돼요.
      var plan = activePlan();
      var pd = plan ? plan.days.filter(function (d) { return d.date === today && (dayRecipe(d) || {}).id === el.dataset.value && !d.done; })[0] : null;
      ui.cookStep = null;
      closeSheet(true);
      openCookSheet(el.dataset.value, pd ? planKey(pd) : undefined);
    },
    'step-start': function (el) {
      ui.voiceIntent = 'step';
      ui.cookStep = { id: el.dataset.key, i: 0 };
      voiceStep();
      renderSheet();
    },
    'voice-step': function (el) { doVoice({ intent: 'step', op: el.dataset.value, text: '' }); },
    'voice-step-timer': function (el) {
      var parts = el.dataset.value.split('|');
      if (!timerStart(Number(parts[0]), parts[1] || null, true)) return;
      voiceSay('answer', '⏰ ' + esc(timerWords(Number(parts[0]))) + ' 타이머를 맞췄어요. 끝나면 알려 드릴게요.', { buttons: [['voice-step', '다음 단계', 'next']], say: timerWords(Number(parts[0])) + ' 타이머를 맞췄어요.' });
    },
    'voice-date-edit': function (el) { closeSheet(true); openItemSheet(el.dataset.value, { edit: true }); },
    'voice-set-date': function (el) {
      var v = String(el.dataset.value || '').split('|'), it = findItem(v[0]), to = v[1] || '';
      if (!it) return;
      closeSheet(true);
      commit(function () { state.items = state.items.map(function (x) { return x.id === it.id ? Object.assign({}, x, { expiresAt: to }) : x; }); },
        { msg: '📅 ' + it.name + (to ? ' 기한을 ' + formatDate(to) + C.josa(formatDate(to), '으로', '로') + ' 바꿨어요.' : ' 기한을 지웠어요. 이제 알림이 안 와요.') });
    },
    'voice-recipe': function (el) { closeSheet(true); ACTIONS['show-recipe']({ dataset: { key: el.dataset.value } }); },
    'plan-one': function (el) {
      var r = findRecipe(el.dataset.key), meal = el.dataset.value, next = r && C.planPut(state.plan, today, today, meal, { recipeId: r.id, label: r.name });
      if (!next) return;
      commit(function () { state.plan = next; }, { msg: '📅 오늘 ' + C.MEAL_LABEL[meal] + '에 ' + r.name + C.josa(r.name, '을', '를') + ' 넣었어요.' });
      var cookBtn = document.querySelector('[data-action="plan-cook"]');
      if (cookBtn) cookBtn.focus({ preventScroll: true });
    },
    'voice-recipe-shop': function (el) { closeSheet(true); ACTIONS['recipe-shop']({ dataset: { key: el.dataset.value } }); },
    servings: function (el) {
      try { localStorage.setItem(SERVINGS_KEY, el.dataset.value); } catch (e) { /* 무시 */ }
      var openIds = [].slice.call(document.querySelectorAll('article.recipe details[open]')).map(function (d) { return d.closest('article').id; });
      render();
      openIds.forEach(function (id) { var a = document.getElementById(id); var d = a && a.querySelector('details'); if (d) d.open = true; });
    },
    'voice-kind-taste': function (el) { var v = el.dataset.value; closeSheet(true); ui.recipeFilter = 'all'; ui.recipeQuery = ''; ui.recipeFocus = null; ui.recipeTaste = v; if (ui.view === 'recipes') render(); else setView('recipes'); var on = document.querySelector('.taste-chips [aria-pressed="true"]'); if (on) on.parentNode.scrollLeft = on.offsetLeft - on.parentNode.offsetLeft - 60; },
    'voice-kind-all': function (el) { closeSheet(true); ui.recipeFilter = 'all'; ui.recipeTaste = null; ui.recipeFocus = null; ui.recipeQuery = el.dataset.value.replace(/ 요리$/, ''); if (ui.view === 'recipes') render(); else setView('recipes'); },
    'voice-nav': function (el) { closeSheet(true); setView(el.dataset.value); },
    'voice-item-do': function (el) {
      var p = String(el.dataset.value || '').split(':');
      if (p[0] === 'delete') ACTIONS['delete-item']({ dataset: { id: p[1] } });
      else { closeSheet(true); finishItem(p[1], p[0]); }
    },
    // 한 묶음을 한 번에('두부 빼고 채소 다 버렸어'). 이름이 같은 재료가 다른 자리에 있어도 보여 준 것만 바꿔요.
    'voice-group': function (el) {
      var gp = String(el.dataset.value || '').split(':'), gi = (gp[1] || '').split(',');
      var gs = state.items.filter(function (x) { return gi.indexOf(x.id) >= 0; });
      if (!gs.length) return;
      var gn = gs.map(function (x) { return x.name; }).filter(function (n, i, a) { return a.indexOf(n) === i; }), del = gp[0] === 'delete', gone = del || /^(consumed|wasted)$/.test(gp[0]);
      var gw = gn.slice(0, 3).join(', ') + (gn.length > 3 ? ' 등 ' + gn.length + '가지' : ''), gl = gw + C.josa(gw, '을', '를');
      closeSheet(true);
      commit(function () {
        state.items = gone ? state.items.filter(function (x) { return gs.indexOf(x) < 0; }) : state.items.map(function (x) { return gs.indexOf(x) < 0 ? x : Object.assign({}, x, moveChange(x, gp[0])); });
        if (gone && !del) gs.forEach(function (x) { state.history.push(historyEntry(x, gp[0])); });
      }, { msg: '🎙️ ' + gl + (del ? ' 목록에서 뺐어요.' : gp[0] === 'wasted' ? ' 버렸어요.' : gone ? ' 다 먹었어요.' : ' ' + { freezer: '냉동실로', fridge: '냉장으로', pantry: '실온으로' }[gp[0]] + ' 옮겼어요.') });
    },
    'voice-settings': function () { closeSheet(true); openSettings(); },
    'voice-plan-make': function () { closeSheet(true); setView('plan'); ACTIONS['plan-make'](); },
    'voice-plan-swap': function (el) { closeSheet(true); setView('plan'); ACTIONS['plan-swap']({ dataset: { index: el.dataset.value } }); },
    'voice-teach': function (el) {
      var s = ui.sheet;
      if (!s || !s.heard) return;
      var key = C.voiceLearnKey(s.heard, voiceCtx());
      if (!key) return;
      voiceData().learned[key] = el.dataset.value;
      persist();
      showToast('“' + key + '”의 뜻을 배웠어요.');
      runVoice(s.heard);
    },
    'voice-forget': function () {
      commit(function () { state.voice = { learned: {}, log: [] }; }, { msg: '음성 기록과 가르친 말을 지웠어요.' });
      renderSheet();
    },
    'voice-copy-log': function () {
      var v = voiceData();
      var text = v.log.map(function (x) { return (x.ok ? '✓ ' : '✗ ') + x.text + ' → ' + x.intent; }).join('\n') +
        '\n\n[가르친 말]\n' + Object.keys(v.learned).map(function (k) { return k + ' → ' + v.learned[k]; }).join('\n');
      copyText(text).then(function (r) { showToast(r === 'copied' ? '음성 기록을 복사했어요. 개발자에게 보내 주면 더 잘 알아듣게 고칠게요.' : '복사가 막혀 있어요.'); });
    },
    'plan-day-open': function (el) {
      ui.planDayOpen = el.getAttribute('aria-expanded') === 'true' ? '' : el.dataset.value;
      ui.planMore = undefined;
      render();
      var again = document.querySelector('.day-fold[data-value="' + el.dataset.value + '"]');
      if (again) again.focus({ preventScroll: true });
    },
    'plan-more': function (el) { ui.planMore = Number(el.dataset.index); render(); },
    'budget-edit': function () { ui.budgetEdit = true; render(); focusLater('budget-input'); },
    'budget-close': function () { ui.budgetEdit = false; render(); },
    'budget-clear': function () {
      ui.budgetEdit = false;
      commit(function () { delete state.settings.budget; }, { msg: '식비 예산을 없앴어요.' });
    },
    'ledger-export': function () {
      var csv = C.ledgerCsv(state.purchases, ui.month);
      var name = '냉장고지기-식비-' + ui.month + '.csv';
      if (plugin('ShareIn')) {
        shareOut({ text: csv, title: C.formatMonth(ui.month) + ' 식비', filename: name }).then(function (r) {
          if (r === 'copied') showToast('파일로 못 보내서 표 내용을 복사했어요.');
        });
        return;
      }
      var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showToast('🧾 ' + C.formatMonth(ui.month) + ' 가계부를 표로 내보냈어요.');
    },
    'ledger-month': function (el) { ui.ledgerEdit = ''; ui.month = el.dataset.value; ui.ledger = 'day'; ui.ledgerDate = ''; ui.ledgerAll = false; render(); },
    'ledger-edit': function (el) { openLedgerEdit(el.dataset.id); },
    'ledger-pick': function (el) { ui.ledgerEdit = ''; ui.ledgerDate = ui.ledgerDate === el.dataset.value ? '' : el.dataset.value; render(); },
    'voice-log': function (el) {
      var v = String(el.dataset.value).split('|'), id = v.slice(1).join('|');
      var x = (v[0] === 'h' ? state.history : state.cooked).filter(function (y) { return y.id === id; })[0];
      if (!x) { showToast('이미 지운 기록이에요.'); return; }
      closeSheet(true); ui.month = x.at.slice(0, 7); setView('stats');
      ACTIONS[v[0] === 'h' ? 'log-open' : 'ate-open']({ dataset: { id: id, value: x.name } });
    },
    'log-open': function (el) {
      var h = logEntry(el.dataset.id);
      if (!h) return;
      ui.sheet = { type: 'log', id: h.id, pick: h.action, at: h.at, returnFocus: el };
      renderSheet();
    },
    'ate-open': function (el) {
      var n = el.dataset.value;
      ui.sheet = { type: 'ate', name: n, returnFocus: el, rows: state.cooked.filter(function (c) { return c.name === n && c.at.slice(0, 7) === ui.month; }).sort(function (a, b) { return a.at < b.at ? 1 : -1; }).map(function (c) { return { id: c.id, at: c.at, off: false }; }) };
      renderSheet();
    },
    'ate-off': function (el) { var row = ui.sheet.rows[Number(el.dataset.i)]; row.off = !row.off; renderSheet(); refocus('[data-action="ate-off"][data-i="' + el.dataset.i + '"]'); },
    'ate-save': function () { saveAte(); },
    'log-pick': function (el) {
      ui.sheet.pick = el.dataset.value;
      [].forEach.call(el.parentNode.children, function (b) { b.setAttribute('aria-pressed', String(b === el)); });
    },
    'log-save': function () { saveLog(ui.sheet.pick); },
    'log-del': function () { saveLog('none'); },
    'log-all': function () { ui.logAll = !ui.logAll; render(); },
    'plan-shift': function () { shiftPlan(0, 1, null); },
    'away-open': function (el) { ui.sheet = { type: 'away', from: C.addDays(today, 1), to: C.addDays(today, 2), label: '여행', freeze: [], returnFocus: el }; renderSheet(); },
    'away-kind': function (el) { ui.sheet.label = el.dataset.value; renderSheet(); },
    'away-freeze': function (el) {
      var id = el.dataset.id, at = ui.sheet.freeze.indexOf(id);
      if (at >= 0) ui.sheet.freeze.splice(at, 1); else ui.sheet.freeze.push(id);
      renderSheet();
    },
    'away-save': function () {
      var s = ui.sheet, days = awayDays(s), next = days.length && awayPlan(days, null, s.label);
      if (!next) { showToast('이미 먹었다고 적은 끼니예요. 다른 날을 골라 주세요.'); return; }
      // 날짜를 바꿔 목록에서 빠진 재료는 얼리지 않아요
      var fz = C.endsWhileAway(state.items, days[days.length - 1], today).filter(function (x) { return s.freeze.indexOf(x.id) >= 0; }).map(function (x) { return { x: x, use: 0, change: moveChange(x, 'freezer') }; });
      closeSheet(true); setView('plan');
      commit(function () { state.plan = next; if (fz.length) state.items = movedItems(fz); }, { msg: '🧳 ' + days.length + '일을 \'' + s.label + '\'' + C.josa(s.label, '으로', '로') + ' 적었어요.' + (fz.length ? ' ' + movedNames(fz) + C.josa(fz[fz.length - 1].x.name, '은', '는') + ' 냉동실로 옮겼어요.' : '') });
    },
    'shop-pick-open': function (el) { ui.sheet = { type: 'pick-tips', returnFocus: el }; renderSheet(); },
    'keep-tip': function (el) { openVoiceQuiet(); renderSheet(); runVoice(el.dataset.value + ' 보관법'); },
    'ledger-all': function () { ui.ledgerAll = !ui.ledgerAll; render(); },
    'ledger-period': function (el) { ui.ledgerEdit = ''; ui.ledger = el.dataset.value; render(); },
    'ledger-add-open': function () { ui.ledgerEdit = ''; ui.ledgerAdd = true; render(); focusLater('lg-name'); },
    'ledger-kind': function (el) {
      var inp = $('lg-name');
      if (inp) inp.value = el.dataset.value;
      [].forEach.call(document.querySelectorAll('[data-action="ledger-kind"]'), function (b) { b.setAttribute('aria-pressed', String(b === el)); });
      focusLater('lg-price');
    },
    'ledger-add-close': function () { ui.ledgerAdd = false; ui.ledgerEdit = ''; render(); },
    'ledger-del': function (el) {
      var r = state.purchases.filter(function (p) { return p.id === el.dataset.id; })[0];
      if (!r) return;
      commit(function () { state.purchases = state.purchases.filter(function (p) { return p.id !== r.id; }); }, { msg: r.name + ' ' + won(r.price) + ' 지출을 지웠어요.' });
    },
    'alerts-toggle': function () {
      if (ui.view !== 'fridge') { ui.alertsOpen = true; setView('fridge'); return; }
      ui.alertsOpen = !ui.alertsOpen;
      render();
      if (ui.alertsOpen) window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    'soon-step': function (el) {
      var next = Math.min(7, Math.max(1, soonDays() + Number(el.dataset.dir)));
      state.settings.soonDays = next;
      persist();
      render();
      renderSheet();
    },
    export: function () { ui.sheet.exportText = backupText(); renderSheet(); },
    'copy-export': function () {
      var text = ui.sheet.exportText;
      var fallback = function () {
        var ta = $('export-text');
        if (ta) { ta.focus(); ta.select(); }
        showToast('복사가 막혀 있어요. 선택된 내용을 직접 복사해 주세요.');
      };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { showToast('백업 내용을 복사했어요.'); }, fallback);
        } else fallback();
      } catch (e) { fallback(); }
    },
    'copy-app-link': function () {
      copyText(C.appLinkUrl(WEB_URL)).then(function (r) {
        showToast(r === 'copied' ? '링크를 복사했어요. 카톡·메모에 두고 누르면 앱(없으면 웹)이 바로 열려요.' : '복사가 막혀 있어요.');
      });
    },
    'copy-bookmarklet': function () {
      copyText(C.orderBookmarklet(WEB_URL, APP_PKG)).then(function (r) {
        showToast(r === 'copied' ? '책갈피 주소를 복사했어요. 크롬 북마크 주소에 붙여 넣으세요.' : '복사가 막혀 있어요.');
      });
    },
    'send-export': function () {
      shareOut({ text: ui.sheet.exportText, title: '냉장고지기 백업', filename: 'fridge-keeper-' + today + '.json' }).then(function (r) {
        if (r === 'copied') showToast('파일로 못 보내서 백업 내용을 복사했어요.');
        else if (r === 'failed') showToast('보내기가 막혀 있어요. 복사 버튼을 써 주세요.');
      });
    },
    'download-export': function () {
      var blob = new Blob([ui.sheet.exportText], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'fridge-keeper-' + today + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    },
    'import-text': function () {
      var text = ($('import-text') || {}).value || '';
      if (!text.trim()) { ui.sheet.importError = '붙여 넣은 내용이 없어요.'; renderSheet(); return; }
      try {
        var next = C.parseBackup(text);
        replaceState(next, '백업을 불러왔어요. 재료 ' + next.items.length + '개.');
      } catch (err) {
        ui.sheet.importError = err.message;
        renderSheet();
      }
    },
    'load-sample': function () {
      if (ui.sheet.armed !== 'load-sample') { ui.sheet.armed = 'load-sample'; renderSheet(); return; }
      replaceState(C.normalizeState(D.sampleState(today, C)), '예시 데이터를 불러왔어요.');
    },
    'reset-all': function () {
      if (ui.sheet.armed !== 'reset-all') { ui.sheet.armed = 'reset-all'; renderSheet(); return; }
      replaceState(C.normalizeState({}), '모든 데이터를 지웠어요.');
      // 다 지우기로 했으면 사본도 남기지 않아요
      try { window.localStorage.removeItem(COPY_KEY); window.localStorage.removeItem(BROKEN_KEY); } catch (e) { /* 무시 */ }
    },
    'shop-add-name': function (el) { addShopping(el.dataset.name); },
    'scan-barcode': function () { startScan(); },
    'scan-cancel': function () { stopScan(); },
    'set-use': function (el) {
      var st = (state.sets || []).filter(function (x) { return x.id === el.dataset.id; })[0];
      if (st) useSet(st);
    },
    'set-use-starter': function (el) { var st = STARTER_SETS[+el.dataset.index]; if (st) useSet(st); },
    'set-save': function () {
      var names = state.shopping.filter(function (s) { return !s.done; }).map(function (s) { return s.name; });
      var st = C.normalizeSets([{ items: names }])[0];
      if (!st) return;
      commit(function () { state.sets = (state.sets || []).concat([st]); }, { msg: '🧺 ' + st.name + ' 세트로 저장했어요. 다음엔 한 번에 담아요.' });
    },
    'set-delete': function (el) {
      var id = el.dataset.id;
      var st = (state.sets || []).filter(function (x) { return x.id === id; })[0];
      commit(function () { state.sets = state.sets.filter(function (x) { return x.id !== id; }); }, { msg: (st ? st.name + ' ' : '') + '세트를 지웠어요.' });
    },
    'shop-toggle': function (el) {
      var id = el.dataset.id;
      commit(function () { state.shopping = state.shopping.map(function (s) { return s.id === id ? Object.assign({}, s, { done: !s.done }) : s; }); });
    },
    'shop-delete': function (el) {
      var id = el.dataset.id;
      var item = state.shopping.filter(function (s) { return s.id === id; })[0];
      if (!item) return;
      commit(function () { state.shopping = state.shopping.filter(function (s) { return s.id !== id; }); },
        { msg: item.name + C.josa(item.name, '을', '를') + ' 목록에서 지웠어요.' });
    },
    'shop-stock': function (el) {
      var s = state.shopping.filter(function (x) { return x.id === el.dataset.id; })[0];
      if (!s) return;
      // 아는 재료면 바로 넣고, 모르는 이름일 때만 입력 화면을 열어요. 다르면 '고치기'로 바로 고쳐요.
      var got = stockPlan([s]).items[0];
      if (!got) { openItemSheet(null, { name: s.name, shoppingId: s.id }); return; }
      var it = stockItem(got);
      commit(function () {
        state.items.push(it);
        state.shopping = state.shopping.filter(function (x) { return x.id !== s.id; });
      }, { msg: '🧊 ' + it.name + ' ' + C.formatQty(it.qty, it.unit) + C.josa(C.formatQty(it.qty, it.unit), '을', '를') + ' ' + ({ fridge: '냉장실', freezer: '냉동실', pantry: '실온' }[it.location] || '냉장고') + (it.expiresAt ? '에 넣었어요. ' + C.formatShortDate(it.expiresAt) + '까지예요.' : '에 넣었어요.'),
        extra: [{ label: '고치기', run: function () { openItemSheet(it.id, { edit: true }); } }] });
    },
    'festive-open': function (el) { openFestive(el.dataset.value); },
    'ate-yes': function (el) {
      var pi = planDayIndex(el.dataset.value), d = pi >= 0 && state.plan.days[pi], r = d && dayRecipe(d);
      if (r) openCookSheet(r.id, planKey(d), undefined, undefined, d.date);
    },
    'ate-no': function () {
      // 그날 것은 끼니마다 또 묻지 않아요
      try { localStorage.setItem(ATE_KEY, C.addDays(today, -1) + '~'); } catch (e) { /* 무시 */ }
      render();
    },
    'festive-hide': function (el) {
      try { localStorage.setItem(FESTIVE_KEY, el.dataset.value); } catch (e) { /* 무시 */ }
      render();
    },
    'festive-buy': function (el) {
      var r = findRecipe(el.dataset.key), buy = r ? festiveMiss(r).filter(function (n) { return !inShoppingList(n); }) : [];
      if (!buy.length) return;
      commit(function () { buy.slice().reverse().forEach(function (n) { state.shopping.unshift({ id: C.uid(), name: n, done: false, addedAt: Date.now() }); }); },
        { msg: '🛒 장보기에 ' + buy.join(', ') + C.josa(buy[buy.length - 1], '을', '를') + ' 담았어요.' });
      renderSheet();
    },
    'festive-plan': function (el) {
      var f = C.festiveNext(today, ui.sheet.key), r = findRecipe(el.dataset.key);
      if (!f || !r) return;
      // 그날 빈 끼니부터 채우고, 다 찼으면 마지막 끼니를 바꿔요.
      var on = activePlan() ? state.plan.days : [], used = function (m) { return on.filter(function (d) { return d.date === f.date && (d.meal || 'dinner') === m && (d.recipeId || d.label || d.done); })[0]; };
      var ms = planMealsSetting(), meal = ms.filter(function (m) { return !used(m); })[0] || ms[ms.length - 1], was = used(meal);
      var np = C.planPut(state.plan, today, f.date, meal, /^dish:/.test(r.id) ? { recipeId: null, label: r.name } : { recipeId: r.id });
      if (!np) { showToast('이미 먹었다고 기록한 끼니예요.'); return; }
      commit(function () { state.plan = np; }, { msg: '📅 ' + C.formatShortDate(f.date) + ' ' + C.MEAL_LABEL[meal] + (was ? ' 메뉴를 ' + r.name + C.josa(r.name, '으로', '로') + ' 바꿨어요.' : '에 ' + r.name + C.josa(r.name, '을', '를') + ' 넣었어요.') });
      renderSheet();
    },
    'year-open': function (el) { openYear(Number(el.dataset.value)); },
    'broad-open': function (el) {
      var s = state.shopping.filter(function (x) { return x.id === el.dataset.id; })[0], k = s && broadOf(s);
      if (k) openBroad(k, s.id);
    },
    'broad-pick': function (el) {
      var n = el.dataset.value, p = ui.sheet.picked;
      ui.sheet.picked = p.indexOf(n) >= 0 ? p.filter(function (x) { return x !== n; }) : p.concat([n]);
      renderSheet();
    },
    'broad-add': function () {
      var s = ui.sheet, picked = s.picked.slice();
      if (!picked.length) return;
      var line = state.shopping.filter(function (x) { return x.id === s.id; })[0];
      // '고기 두 근'에서 하나만 고르면 적어 둔 양을 그대로 옮겨요.
      var tail = line && picked.length === 1 ? line.name.slice((shopBase(line.name) || line.name).length) : '';
      var fresh = picked.map(function (n) { return { id: C.uid(), name: n + tail, done: false, addedAt: Date.now() }; });
      closeSheet(true);
      commit(function () {
        var at = line ? state.shopping.indexOf(line) : 0;
        state.shopping = state.shopping.slice(0, at).concat(fresh, state.shopping.slice(line ? at + 1 : at));
      }, { msg: '🛒 장보기에 ' + picked.join(', ') + C.josa(picked[picked.length - 1], '을', '를') + ' 담았어요.' });
      if (ui.view !== 'shopping') setView('shopping');
    },
    'start-fill': function () { setView('fridge'); },
    'starter-pick': function (el) {
      var n = el.dataset.value, on = (ui.starter || []).indexOf(n) >= 0;
      ui.starter = on ? ui.starter.filter(function (x) { return x !== n; }) : (ui.starter || []).concat([n]);
      render();
    },
    'starter-add': function () {
      var plan = stockPlan((ui.starter || []).map(function (n) { return { id: n, name: n, qty: STARTER_QTY[n] || '' }; }));
      if (!plan.items.length) return;
      ui.starter = [];
      commit(function () {
        plan.items.forEach(function (c) { state.items.push(stockItem(c)); });
      }, { msg: '🧊 재료 ' + plan.items.length + '개를 냉장고에 넣었어요. 기한이 다르면 재료를 눌러 고쳐 주세요.' });
    },
    'shop-stock-all': function () {
      var plan = stockPlan(state.shopping.filter(function (s) { return s.done; }));
      if (!plan.items.length) { showToast('냉장고에 넣을 재료가 없어요.'); return false; }
      var gone = plan.goods.concat(plan.items.map(function (c) { return c.shopId; }));
      commit(function () {
        plan.items.forEach(function (c) {
          state.items.push(stockItem(c));
        });
        state.shopping = state.shopping.filter(function (s) { return gone.indexOf(s.id) < 0; });
      }, { msg: '🧊 ' + buyWords(plan.items.map(function (c) { return c.name; })) + C.josa(plan.items.length > 3 ? '개' : plan.items[plan.items.length - 1].name, '을', '를') + ' 냉장고에 넣었어요.' + (plan.unknown.length ? ' ' + buyWords(plan.unknown) + C.josa(plan.unknown.length > 3 ? '개' : plan.unknown[plan.unknown.length - 1], '은', '는') + ' 몰라서 남겨 뒀어요.' : '') });
      return true;
    },
    'shop-share': function () {
      var text = C.shoppingText(state.shopping, today, D.PRESETS, shopGrouped());
      if (!text) return;
      shareOut({ text: text, title: '장보기 목록' }).then(function (r) {
        if (r === 'copied') showToast('장보기 목록을 복사했어요. 메신저에 붙여 넣으세요.');
        else if (r === 'failed') showToast('보내기가 막혀 있어요.');
      });
    },
    'shop-clear-done': function () {
      var n = state.shopping.filter(function (s) { return s.done; }).length;
      commit(function () { state.shopping = state.shopping.filter(function (s) { return !s.done; }); }, { msg: '산 것 ' + n + '개를 지웠어요.' });
    },
    'recipe-taste': function (el) { ui.recipeTaste = ui.recipeTaste === el.dataset.value ? null : el.dataset.value; ui.recipeFocus = null; render(); },
    'recipe-fav': function (el) { var n = el.dataset.key; setFav(n, !isFav(n)); },
    'recipe-hide': function (el) { var n = el.dataset.key; setHidden(n, !isHidden(n)); },
    'recipe-filter': function (el) { ui.recipeFilter = el.dataset.value; ui.recipeFocus = null; render(); },
    'recipe-shop': function (el) {
      var r = findRecipe(el.dataset.key);
      if (!r) return;
      var m = C.matchRecipes([r], state.items, today, soonDays(), D.SYNONYMS)[0];
      var part = {};
      shortOf(r).forEach(function (x) { part[x.ingredient] = x.part; });
      var names = buyNames((m ? m.missing : r.ingredients).concat(m ? Object.keys(part) : [])).filter(function (x) { return !inShoppingList(x); });
      if (!names.length) return;
      commit(function () {
        names.forEach(function (n, i) {
          var ing = n === '쌀' && r.ingredients.indexOf('쌀') < 0 ? '밥' : n;
          state.shopping.unshift({ id: C.uid(), name: n, done: false, addedAt: Date.now() + i, qty: shopQty(n, [{ recipe: r, ingredient: ing, part: part[ing] }]) });
        });
      }, { msg: r.name + ' 재료 ' + names.join(', ') + C.josa(names[names.length - 1], '을', '를') + ' 장보기 목록에 넣었어요.' });
    },
    'recipe-more': function () {
      var from = ui.recipeShown || RECIPE_PAGE;
      ui.recipeShown = from + RECIPE_PAGE;
      var box = $('recipe-results'), boxesAt = openedIn(box);
      box.innerHTML = airy(renderRecipeResults());
      reopenIn(box, boxesAt);
      // 새로 나온 첫 요리로 초점을 옮겨 이어서 볼 수 있게(화면은 움직이지 않아요)
      var next = box.querySelectorAll('.recipe')[from];
      if (next) { next.setAttribute('tabindex', '-1'); next.focus({ preventScroll: true }); }
    },
    'show-recipe': function (el) {
      ui.recipeFocus = el.dataset.key;
      ui.recipeFilter = 'all';
      ui.recipeQuery = '';
      if (ui.view === 'recipes') { render(); window.scrollTo(0, 0); } else setView('recipes'); // 같은 화면이면 setView가 다시 그리지 않아요
    },
    // 빈 냉장고의 '요리부터 고르기': 같은 요리를 다시 누르면 접어요
    'first-dish': function (el) {
      var key = el.dataset.key;
      ACTIONS['show-recipe']({ dataset: { key: ui.recipeFocus === key ? '' : key } });
      var c = document.querySelector('.first-dishes [data-key="' + key + '"]');
      if (c) c.focus({ preventScroll: true });
    },
    'item-recipe': function (el) {
      closeSheet(true);
      ACTIONS['show-recipe'](el);
    },
    'cook-open': function (el) { openCookSheet(el.dataset.key); },
    'timer-cancel': function (el) { timerStop(cookTimers.filter(function (t) { return String(t.slot) === el.dataset.value; })[0], false); },
    'voice-timer-off': function (el) {
      var t = cookTimers.filter(function (x) { return String(x.slot) === el.dataset.value; })[0];
      if (!t) { voiceSay('answer', '그 타이머는 벌써 끝났어요.'); return; }
      timerStop(t, true);
      voiceSay('answer', '⏰ ' + esc(timerName(t)) + ' 타이머를 껐어요.', { say: '타이머를 껐어요.' });
    },
    'timer-step': function (el) {
      var sec = Number(el.dataset.value);
      if (!timerStart(sec, el.dataset.label || null, false)) return;
      showToast('⏰ ' + (el.dataset.label ? el.dataset.label + ' ' : '') + timerWords(sec) + ' 타이머를 맞췄어요.');
    },
    'theme-set': function (el) { setTheme(el.dataset.value); renderSheet(); },
    'big-text-toggle': function () { setBigText(!bigTextOn()); renderSheet(); showToast(bigTextOn() ? '글씨를 크게 했어요.' : '글씨를 원래 크기로 했어요.'); },
    'notify-toggle': function () { setReminders(!state.settings.notify.enabled); },
    'notify-hour': function (el) {
      var h = Math.min(22, Math.max(5, state.settings.notify.hour + Number(el.dataset.dir)));
      state.settings.notify.hour = h;
      persist();
      renderSheet();
    },
    'plan-ctl': function () { ui.planCtl = !ui.planCtl; render(); refocus('[data-action="plan-ctl"]'); },
    'plan-days': function (el) {
      var n = Number(el.dataset.value);
      var had = !!activePlan();
      commit(function () {
        state.settings.planDays = n;
        if (had) generatePlan(true);
      });
    },
    'plan-meal': function (el) {
      var m = el.dataset.value;
      var cur = planMealsSetting();
      var next = cur.indexOf(m) >= 0 ? cur.filter(function (x) { return x !== m; }) : cur.concat([m]);
      if (!next.length) { showToast('끼니를 하나는 골라 주세요.'); return; }
      var had = !!activePlan();
      commit(function () {
        state.settings.meals = C.normalizeMeals(next);
        if (had) generatePlan(true);
      }, { msg: C.normalizeMeals(next).map(function (x) { return C.MEAL_LABEL[x]; }).join('·') + (had ? ' 식단으로 다시 짰어요.' : ' 식단을 짤게요.') });
    },
    'plan-make': function (el) {
      var had = !!activePlan();
      var taste = el && el.taste ? el.taste : null;
      var TW = TASTE_WORD;
      ui.planWithout = (el && el.without) || [];
      var wo = ui.planWithout.length ? ui.planWithout.join(', ') + C.josa(ui.planWithout[ui.planWithout.length - 1], '을', '를') + ' 빼고 ' : '';
      var pm = { msg: '' }, use = el && el.use && el.use.length ? el.use.slice() : null;
      commit(function () {
        if (el && el.days) state.settings.planDays = el.days;
        var fest = generatePlan(true, taste, use);
        if (use) {
          // 말한 재료가 든 끼니를 완성된 식단에서 세요(고정한 날에 이미 들어 있어도 셈에 넣어요)
          var cntU = use.map(function (n) { return state.plan.days.filter(function (d) { var r = d.date >= today && !d.done && dayRecipe(d); return r && hasAny(r, [n]); }).length; });
          var non = use.filter(function (n, i) { return !cntU[i]; }), put = use.map(function (n, i) { return cntU[i] ? n + ' 든 요리 ' + cntU[i] + '끼' : ''; }).filter(Boolean);
          wo = (put.length ? put.join(', ') + '를 넣었어요. ' : '') + (non.length ? non.join(', ') + C.josa(non[non.length - 1], '은', '는') + ' 넣을 만한 끼니를 못 찾았어요. ' : '');
        }
        var gaps = state.plan.days.filter(isGap).length, all = state.plan.days.filter(function (d) { return d.date >= today; }).length;
        pm.msg = wo + (taste ? TW[taste] + ' 요리 위주로 ' : '') + (had ? '식단을 다시 짰어요. 고정한 날과 해 먹은 날은 그대로 뒀어요.' : gaps ? '있는 재료로 ' + (all - gaps) + '끼를 짰어요.' : (state.settings.planDays || 7) + '일치 식단을 짰어요.') +
          (gaps ? ' ' + gaps + '끼는 재료가 모자라요.' : '') + fest.slice(0, 1).map(function (f) { return ' ' + f.emoji + ' ' + f.name + '엔 ' + f.dish + '!'; }).join('');
      }, pm);
    },
    'plan-swap': function (el) {
      var i = Number(el.dataset.index);
      var d = state.plan.days[i];
      var cur = d.recipeId;
      var next = refillDay(i, cur ? [cur] : []);
      var buy = [];
      if (!next) {
        var g = planGapFill(i, cur ? [cur] : []);
        if (!g.fills.length) { showToast('더 바꿀 만한 요리가 없어요. 직접 골라 보세요.'); return; }
        next = g.fills[0].recipeId;
        buy = g.buy;
      }
      var r = findRecipe(next);
      commit(function () {
        if (cur && d.skip.indexOf(cur) < 0) d.skip.push(cur);
        d.recipeId = next;
      }, { msg: C.formatShortDate(d.date) + ' ' + (mealLabel(d) ? mealLabel(d) + ' ' : '') + '메뉴를 ' + (r ? r.name : '다른 요리') + C.josa(r ? r.name : '리', '으로', '로') + ' 바꿨어요.' + (buy.length ? ' 살 것: ' + buyWords(buy) : '') });
    },
    'plan-fill': function (el) {
      var i = Number(el.dataset.index);
      var next = refillDay(i, []);
      var buy = [];
      if (!next) {
        var g = planGapFill(i);
        if (!g.fills.length) { showToast('채울 만한 요리가 없어요. 직접 골라 보세요.'); return; }
        next = g.fills[0].recipeId;
        buy = g.buy;
      }
      var fr = findRecipe(next), fd = state.plan.days[i];
      commit(function () { var d = state.plan.days[i]; d.recipeId = next; d.label = undefined; d.locked = false; },
        { msg: C.formatShortDate(fd.date) + ' ' + (mealLabel(fd) ? mealLabel(fd) + '을 ' : '끼니를 ') + fr.name + C.josa(fr.name, '으로', '로') + ' 채웠어요.' + (buy.length ? ' 살 것: ' + buyWords(buy) : '') });
    },
    'plan-away-off': function (el) {
      var a = Number(el.dataset.index), b = Number(el.dataset.to);
      commit(function () { for (var i = a; i <= b; i++) { state.plan.days[i].label = undefined; state.plan.days[i].locked = false; } }, { msg: '🏠 ' + (b - a + 1) + '끼를 다시 비워 뒀어요. 채우기를 누르면 메뉴를 골라요.' });
    },
    'plan-gap-open': function () { ui.planGapOpen = !ui.planGapOpen; render(); },
    'plan-gap-fill': function () {
      var g = planGapFill();
      if (!g.fills.length) { showToast(g.left ? '채울 만한 요리가 없어요. 직접 골라 보세요.' : '빈 끼니가 없어요.'); return false; }
      commit(function () {
        g.fills.forEach(function (f) { var d = state.plan.days[f.index]; d.recipeId = f.recipeId; d.locked = false; });
      }, { msg: '빈 끼니 ' + g.fills.length + '개를 채웠어요.' + (g.left ? ' ' + g.left + '개는 ' + (budget() ? '예산 때문에 ' : '') + '비워 뒀어요.' : '') + (g.buy.length ? ' 더 살 재료는 ' + g.buy.length + '개예요.' : '') });
      return true;
    },
    'plan-pick': function (el) { openPlanPick(Number(el.dataset.index)); },
    'plan-pick-set': function (el) {
      var i = ui.sheet.index;
      var key = el.dataset.key;
      closeSheet(true);
      commit(function () {
        var d = state.plan.days[i];
        d.recipeId = key;
        d.label = undefined;
        d.locked = true;
        d.skip = [];
      }, { msg: '골라 둔 요리는 다시 짜도 그대로 둬요.' });
    },
    'plan-pick-free': function (el) {
      var i = ui.sheet.index;
      var name = String((el && el.dataset.value) || ui.sheet.query || '').trim().slice(0, 20);
      if (!name) return;
      closeSheet(true);
      commit(function () {
        var d = state.plan.days[i];
        d.recipeId = null;
        d.label = name;
        d.locked = true;
        d.skip = [];
      }, { msg: (C.dishEmoji(name) || '🍽️') + ' ' + name + C.josa(name, '으로', '로') + ' 적어 뒀어요. 다시 짜도 그대로 둬요.' });
    },
    'plan-lock': function (el) {
      var d = state.plan.days[Number(el.dataset.index)];
      commit(function () { d.locked = !d.locked; });
    },
    // 적어 둔 메뉴를 사 먹기로 하면 재료 계산에서 빼요. 메뉴를 바꾸면 저절로 풀리게 이름을 적어 둬요.
    'plan-out': function (el) {
      var d = state.plan.days[Number(el.dataset.index)], on = d.out !== d.label;
      commit(function () { d.out = on ? d.label : undefined; }, { msg: on ? '🛵 ' + d.label + C.josa(d.label, '은', '는') + ' 사 먹는 걸로 할게요. 재료는 안 세요.' : '🍳 ' + d.label + ' 재료를 챙길게요.' });
    },
    'plan-clear': function (el) {
      var d = state.plan.days[Number(el.dataset.index)];
      commit(function () { d.recipeId = null; d.label = undefined; d.locked = true; }, { msg: C.formatShortDate(d.date) + ' ' + (mealLabel(d) ? mealLabel(d) + ' ' : '') + '메뉴를 비웠어요.' });
    },
    'plan-undone': function (el) {
      var d = state.plan.days[Number(el.dataset.index)];
      commit(function () { d.done = false; });
    },
    'plan-cook': function (el) {
      var d = state.plan && state.plan.days[Number(el.dataset.index)];
      var dr = dayRecipe(d);
      if (dr) openCookSheet(dr.id, planKey(d));
      // 직접 적은 메뉴('치킨')는 재료를 쓰지 않으니 먹었다고만 표시해요
      else if (d && d.label && !d.done) commit(function () { d.done = true; }, { msg: (C.dishEmoji(d.label) || '🍽️') + ' ' + d.label + ' 맛있게 드셨어요!' });
    },
    'plan-shop': function () {
      var plan = activePlan();
      if (!plan) return;
      var sim = planSim(plan);
      var need = C.planShopping(sim.days, D.SYNONYMS, state.items).filter(function (x) { return !inShoppingList(x.name); });
      if (!need.length) return;
      commit(function () {
        need.forEach(function (x, i) { state.shopping.unshift({ id: C.uid(), name: x.name, done: false, addedAt: Date.now() + i, qty: shopQty(x.name, x.uses) }); });
      }, { msg: '식단 재료 ' + need.length + '개를 장보기 목록에 넣었어요.' });
    },
    'cook-save': function () { saveCook(); },
    'shop-group': function () {
      var on = shopGrouped();
      commit(function () { state.settings.shopGroup = !on; }, { msg: !on ? '마트 코너별로 묶어 볼게요.' : '넣은 순서대로 볼게요.' });
    },
    'cook-day': function (el) { ui.sheet.at = el.dataset.value || null; renderSheet(); },
    'cook-leftover': function (el) { ui.sheet.leftover = el.dataset.value; renderSheet(); },
    'chef-stop': function () { if (ui.chef.ctl) ui.chef.ctl.abort(); },
    'chef-save': function (el) {
      var r = findRecipe(el.dataset.key);
      if (!r) return;
      var saved = Object.assign({}, r, { id: 'my-' + C.uid(), custom: true });
      ui.chef.results = ui.chef.results.filter(function (x) { return x !== r; });
      commit(function () { state.myRecipes.push(saved); }, { msg: r.name + C.josa(r.name, '을', '를') + ' 내 레시피에 저장했어요.' });
    },
    'check-start': function () { startCheck(); },
    'samelot-open': function () { ui.sheet = { type: 'samelot', returnFocus: document.activeElement }; renderSheet(); },
    'samelot-keep': function () { keepLots(sameLots()); closeSheet(); render(); showToast('따로 뒀어요.'); },
    'samelot-apply': function () {
      var on = [].slice.call(document.querySelectorAll('.samelot-pick:checked')).map(function (x) { return x.value; });
      var all = sameLots(), fix = all.filter(function (g) { return on.indexOf(lotKey(g)) >= 0; });
      if (!fix.length) { showToast('합칠 재료를 골라 주세요.'); return; }
      keepLots(all.filter(function (g) { return fix.indexOf(g) < 0; }));
      closeSheet(true);
      commit(function () {
        fix.forEach(function (g) {
          state.items = state.items.filter(function (x) { return x.id === g.ids[0] || g.ids.indexOf(x.id) < 0; }).map(function (x) { return x.id === g.ids[0] ? Object.assign({}, x, g.item) : x; });
        });
      }, { msg: '🧩 ' + fix[0].name + (fix.length > 1 ? ' 등 ' + fix.length + '가지' : '') + C.josa(fix.length > 1 ? '가지' : fix[0].name, '을', '를') + ' 한 줄로 합쳤어요.' });
    },
    'namefix-open': function () { ui.sheet = { type: 'namefix', returnFocus: document.activeElement }; renderSheet(); },
    'namefix-keep': function () { keepNames(wrongNames().map(function (w) { return w.from; })); closeSheet(); render(); showToast('이름은 그대로 뒀어요.'); },
    'namefix-apply': function () {
      var ids = [].slice.call(document.querySelectorAll('.namefix-pick:checked')).map(function (x) { return x.value; });
      var all = wrongNames(), fix = all.filter(function (w) { return ids.indexOf(w.id) >= 0; });
      if (!fix.length) { showToast('고칠 재료를 골라 주세요.'); return; }
      keepNames(all.filter(function (w) { return fix.indexOf(w) < 0; }).map(function (w) { return w.from; }));
      closeSheet(true);
      commit(function () {
        fix.forEach(function (w) {
          if (!w.shop) { state.items = state.items.map(function (x) { return x.id === w.id ? Object.assign({}, x, { name: w.to }) : x; }); return; }
          // 장보기에 같은 이름이 이미 있으면 두 줄이 되지 않게 이 줄은 빼요.
          var dup = state.shopping.some(function (s) { return s.id !== w.id && !s.done && s.name === w.to; });
          state.shopping = dup ? state.shopping.filter(function (s) { return s.id !== w.id; }) : state.shopping.map(function (s) { return s.id === w.id ? Object.assign({}, s, { name: w.to }) : s; });
        });
      }, { msg: '🏷️ ' + fix[0].to + (fix.length > 1 ? ' 등 ' + fix.length + '개' : '') + ' 이름을 정리했어요.' });
    },
    'datefix-open': function () { openDateFix(); },
    'datefix-keep': function () { stopDateFix(); closeSheet(); render(); showToast('기한은 그대로 뒀어요.'); },
    'datefix-apply': function () {
      var ids = [].slice.call(document.querySelectorAll('.datefix-pick:checked')).map(function (x) { return x.value; });
      var all = wrongDates(), fix = all.filter(function (w) { return ids.indexOf(w.id) >= 0; });
      if (!fix.length) { showToast('고칠 재료를 골라 주세요.'); return; }
      // 체크를 푼 재료는 그대로 두기로 한 거니 다시 묻지 않아요. 모두 고쳤으면 되돌렸을 때 다시 볼 수 있게 둬요.
      if (fix.length < all.length) stopDateFix();
      closeSheet(true);
      commit(function () {
        fix.forEach(function (w) { var x = findItem(w.id); if (x) x.expiresAt = w.to; });
      }, { msg: '📅 ' + fix[0].name + (fix.length > 1 ? ' 등 ' + fix.length + '개' : '') + '의 기한을 고쳤어요.' });
    },
    'news-open': function () {
      ui.newsNew = newsUnseen();
      markNewsSeen();
      ui.sheet = { type: 'news', returnFocus: document.activeElement };
      render();
      renderSheet();
    },
    'news-dismiss': function () { markNewsSeen(); render(); },
    'news-go': function (el) {
      var n = WHATS_NEW[Number(el.dataset.index)];
      closeSheet(true);
      if (n.view) setView(n.view);
      if (n.action && ACTIONS[n.action]) ACTIONS[n.action](el);
    },
    'check-answer': function (el) { answerCheck(el.dataset.value); },
    'check-finish': function () { finishCheck(); },
    'check-back': function () {
      // 바로 앞 재료가 '있어요'였을 때만 되돌려 다시 물어요(먹음·버림은 끝에 되돌리기로).
      var s = ui.sheet;
      var prev = s.answers && s.answers[s.i - 1];
      if (prev !== 'keep') { showToast('먹었어요·버렸어요는 점검을 마친 뒤 되돌릴 수 있어요.'); return; }
      s.keep--; s.i--; s.qty = null; renderSheet();
    },
    'check-qty': function (el) {
      var s = ui.sheet, it = s && s.ids && findItem(s.ids[s.i]);
      if (!it) return;
      var to = C.checkStep(s.qty || Number(it.qty) || 1, it.unit, Number(el.dataset.dir));
      if (to === null) return;
      s.qty = to;
      renderSheet();
      refocus('[data-action="check-qty"][data-dir="' + el.dataset.dir + '"]:not(:disabled)', '[data-action="check-qty"]:not(:disabled)');
    },
    'my-recipe-new': function () { openRecipeEdit(''); },
    'my-recipe-edit': function (el) { openRecipeEdit(el.dataset.key); },
    'recipe-form-save': function () { saveRecipeForm(); },
    'recipe-photo-remove': function () { readRecipeForm(); ui.sheet.photo = ''; renderSheet(); },
    'my-recipe-delete': function (el) {
      var r = findRecipe(el.dataset.key);
      if (!r || !r.custom) return;
      commit(function () { state.myRecipes = state.myRecipes.filter(function (x) { return x.id !== r.id; }); },
        { msg: r.name + C.josa(r.name, '을', '를') + ' 내 레시피에서 지웠어요.' });
    },
    freeze: function (el) { freezeItem(el.dataset.id); },
    thaw: function (el) { thawItem(el.dataset.id, el.dataset.part && ui.sheet ? Number(ui.sheet.part) : 0); },
    'mark-opened': function (el) { var it = findItem(el.dataset.id); if (!it) return; closeSheet(true); markOpened(it, null, 1, !!C.cutDays(it.name)); },
    'open-import': function () { openImport(); },
    'open-shop': function () { openShop(); },
    'sign-in': function (el) { signIn(el.dataset.provider); },
    'sign-out': function () { signOut(); },
    'sync-now': function () { syncNow(); },
    'save-again': function () { persist(); render(); showToast(saveFailed ? '아직 저장하지 못했어요. 설정에서 백업해 두세요.' : '저장했어요.'); },
    'family-create': function () { createHousehold(); },
    'family-invite': function () { shareInvite(); },
    'family-leave': function () {
      if (ui.sheet.armed !== 'family-leave') { ui.sheet.armed = 'family-leave'; renderSheet(); return; }
      ui.sheet.armed = null;
      leaveHousehold();
    },
    'import-read': function () { readImportText(); },
    'import-voice': function () { toggleVoice(); },
    'import-clipboard': function () { pasteFromClipboard(); },
    'import-stop': function () {
      var s = ui.sheet;
      if (s && s.ctl) s.ctl.abort();
      if (s) { s.busy = false; s.status = ''; renderSheet(); }
    },
    'import-back': function () { ui.sheet.step = 'input'; ui.sheet.error = ''; renderSheet(); focusLater('import-paste'); },
    'import-commit': function () { commitImport(); },
    'cand-toggle': function (el) {
      var c = ui.sheet.result.items[Number(el.dataset.index)];
      if (!c) return;
      c.selected = !c.selected;
      renderSheet();
    },
    'cand-open': function (el) {
      var i = Number(el.dataset.index), s = ui.sheet;
      s.candOpen = s.candOpen === i ? null : i;
      renderSheet();
      focusLater('cand-fold-' + i);
    },
    'cand-add': function (el) {
      var r = ui.sheet.result;
      var i = Number(el.dataset.index);
      var title = r.unmatched[i];
      if (!title) return;
      var name = C.cleanTitle(title).replace(/\s*\d.*$/, '').slice(0, 20) || C.cleanTitle(title).slice(0, 20);
      r.items.push({
        key: C.normalize(C.cleanTitle(title)) + '|' + today, title: title, name: name, emoji: '', category: '기타', location: 'fridge',
        qty: 1, unit: '개', boughtAt: today, expiresAt: C.addDays(today, 7), price: null, source: ui.sheet.source || r.source || '',
        memo: C.cleanTitle(title), duplicate: false, stale: false, selected: true
      });
      r.unmatched.splice(i, 1);
      ui.sheet.candOpen = r.items.length - 1;
      renderSheet();
      focusLater('cand-name-' + (r.items.length - 1));
    },
    month: function (el) {
      var next = C.shiftMonth(ui.month, Number(el.dataset.step));
      if (next > today.slice(0, 7)) return;
      ui.month = next;
      render();
    },
    toast: function (el) {
      var a = toastActions[Number(el.dataset.index)];
      hideToast();
      if (a) a.run();
    }
  };

  // 장보기 줄 이름에서 양을 뗀 재료 이름('계란 한 판' → '계란')
  function shopBase(name) {
    var n = String(name || ''), sp = C.shopParts(n);
    if (sp.qty !== null && n.indexOf(sp.name) === 0) return sp.name;
    return n.replace(/\s*[\d.]+\s*\S*$/, '').replace(/\s+(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*\S+$/, '').trim() || n;
  }

  function addShopping(name) {
    name = String(name || '').trim().slice(0, 40);
    if (!name) return;
    if (inShoppingList(name)) { showToast(name + C.josa(name, '은', '는') + ' 이미 목록에 있어요.'); return; }
    commit(function () { state.shopping.unshift({ id: C.uid(), name: name, done: false, addedAt: Date.now() }); });
  }

  /** 적거나 붙여 넣은 글을 나눠서 담아요. 여러 개면 무엇을 담았는지 알려 줘요. */
  function addShopText(text) {
    var names = C.shopLines(text, D.PRESETS);
    if (names.length < 2) { addShopping(names[0] || text); return; }
    var fresh = [];
    names.forEach(function (n) { if (!inShoppingList(n)) fresh.push(n); });
    if (!fresh.length) { showToast('모두 이미 목록에 있어요.'); return; }
    var had = names.length - fresh.length;
    commit(function () { fresh.slice().reverse().forEach(function (n) { state.shopping.unshift({ id: C.uid(), name: n, done: false, addedAt: Date.now() }); }); },
      { msg: '🛒 ' + buyWords(fresh) + C.josa(fresh.length > 3 ? '개' : fresh[fresh.length - 1], '을', '를') + ' 담았어요.' + (had ? ' ' + had + '개는 이미 있어요.' : '') });
  }

  // 여러 줄을 붙여 넣으면 한 줄로 뭉치기 전에 나눠 담아요.
  document.addEventListener('paste', function (e) {
    if (!/^(shop-input|f-name)$/.test(e.target.id) || !e.clipboardData) return;
    var text = e.clipboardData.getData('text');
    if (!/\n\s*\S/.test(text.trim()) || e.target.value.trim()) return;
    if (e.target.id === 'f-name' && (!ui.sheet || ui.sheet.id || ui.sheet.shoppingId)) return;
    e.preventDefault();
    if (e.target.id === 'f-name') {
      e.target.value = C.shopLines(text, D.PRESETS).join(', ');
      e.target.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    addShopText(text);
  });

  document.addEventListener('click', function (e) {
    if (tipOpen && !e.target.closest('.info')) hideTip();
    var el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    var fn = ACTIONS[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    fn(el, e);
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    lastTyped = Date.now();
    if (t.dataset.bind === 'query') {
      ui.query = t.value;
      var box = $('fridge-results');
      if (box) box.innerHTML = airy(renderFridgeResults());
      return;
    }
    if (t.dataset.bind === 'recipe-query') {
      ui.recipeQuery = t.value;
      ui.recipeFocus = null;
      var rb = $('recipe-results');
      if (rb) rb.innerHTML = airy(renderRecipeResults());
      return;
    }
    if (t.dataset.bind === 'chef-wish') { ui.chef.wish = t.value; return; }
    if (t.dataset.bind === 'pick-query' && ui.sheet && ui.sheet.type === 'plan-pick') {
      ui.sheet.query = t.value;
      var pr = $('pick-results');
      if (pr) pr.innerHTML = airy(renderPlanPickList());
      return;
    }
    if (t.hasAttribute('data-import-text') && ui.sheet && ui.sheet.type === 'import') { ui.sheet.text = t.value; return; }
    if (t.dataset.cand && ui.sheet && ui.sheet.result) {
      var c = ui.sheet.result.items[Number(t.dataset.index)];
      if (!c) return;
      var f2 = t.dataset.cand;
      if (f2 === 'expiresAt') c.dateSet = true;
      // 냉동으로 바꾸면 기한도 냉동 기한으로, 되돌리면 원래 기한으로. 직접 고른 날짜는 건드리지 않아요.
      if (f2 === 'location' && t.value !== c.location && !c.dateSet) {
        c.first = c.first || { location: c.location, expiresAt: c.expiresAt };
        var fp = C.itemPreset(c.name, D.PRESETS), from = C.isISODate(c.boughtAt) ? c.boughtAt : today;
        c.expiresAt = t.value === 'freezer' && c.first.location !== 'freezer' ? C.addDays(from, fp ? C.presetShelfDays(fp, 'freezer') : 30) : c.first.expiresAt;
        var dateBox = $('cand-exp-' + t.dataset.index);
        if (dateBox) dateBox.value = c.expiresAt;
      }
      c[f2] = f2 === 'qty' ? Number(t.value) : t.value;
      var fold = $('cand-fold-' + t.dataset.index);
      if (fold) {
        fold.querySelector('.tape').textContent = C.dday(C.isISODate(c.expiresAt) ? C.daysBetween(today, c.expiresAt) : null);
        fold.querySelector('strong').textContent = c.name || '이름 없음';
        fold.querySelector('.cand-brief').textContent = candBrief(c);
      }
      if (f2 === 'name') {
        var p = C.findPreset(t.value, D.PRESETS);
        if (p) { c.emoji = p.emoji; c.category = p.category; } else { c.emoji = ''; }
      }
      return;
    }
    if (t.dataset.field && ui.sheet && ui.sheet.type === 'item') {
      var d = ui.sheet.draft;
      var f = t.dataset.field;
      d[f] = t.value;
      if (f === 'name') {
        d.emoji = '';
        if (!ui.sheet.id && d.source === '남은 음식') d.source = '';
        if (ui.sheet.errors.name) { ui.sheet.errors.name = ''; t.classList.remove('is-invalid'); }
        var sug = $('name-suggest');
        if (sug) sug.innerHTML = airy(suggestHtml(t.value));
        fillByName(ui.sheet);
      } else ui.sheet.touched[f] = true;
      if (f === 'category') d.emoji = '';
      if (f === 'expiresAt') { ui.sheet.autoExpiry = false; showExpHint(); }
      if (f === 'boughtAt' || f === 'frozenAt') ui.sheet.dayField = f;
      if (f === 'boughtAt' || f === 'frozenAt' || f === 'expiresAt') showExpFollow();
      if (f === 'boughtAt' && ui.sheet.autoExpiry && ui.sheet.preset && C.isISODate(t.value)) { fillExpiryFromPreset(d, ui.sheet.preset); $('f-expires').value = d.expiresAt; showExpHint(); }
    }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset.bind === 'sort') { ui.sort = t.value; try { localStorage.setItem('fridge-keeper/sort', ui.sort); } catch (e) {} render(); return; }
    if (t.classList.contains('ate-date') && ui.sheet && ui.sheet.type === 'ate') { ui.sheet.rows[Number(t.dataset.i)].at = t.value; return; }
    if (t.id === 'log-date' && ui.sheet && ui.sheet.type === 'log') { ui.sheet.at = t.value; return; }
    if ((t.id === 'aw-from' || t.id === 'aw-to') && ui.sheet && ui.sheet.type === 'away') {
      ui.sheet[t.id === 'aw-from' ? 'from' : 'to'] = t.value;
      if (t.id === 'aw-from' && ui.sheet.to < t.value) ui.sheet.to = t.value;
      renderSheet(); var again = $(t.id); if (again) again.focus();
      return;
    }
    if (t.id === 'expiry-photo' && t.files && t.files[0]) { readExpiryPhoto(t.files[0]); return; }
    if (t.id === 'rf-photo' && t.files && t.files[0]) {
      readRecipeForm();
      shrinkPhoto(t.files[0]).then(function (d) {
        if (!ui.sheet || ui.sheet.type !== 'recipe-edit') return;
        ui.sheet.photo = d; ui.sheet.error = ''; renderSheet();
      }, function () { if (ui.sheet) { ui.sheet.error = '사진을 읽지 못했어요. 다른 사진으로 해 주세요.'; renderSheet(); } });
      return;
    }
    if (t.id === 'my-nickname') {
      var nick = t.value.trim().slice(0, 20) || C.autoNickname();
      commit(function () { state.settings.nickname = nick; }, { msg: '별명을 ‘' + nick + '’(으)로 정했어요.' });
      render(); renderSheet();
      return;
    }
    if (t.dataset.fridgeName) {
      var fr = fridgeById(t.dataset.fridgeName);
      if (!fr) return;
      var others = state.fridges.filter(function (x) { return x !== fr; });
      var nm = t.value.trim().slice(0, 20) || C.autoFridgeName(others);
      commit(function () { fr.name = nm; }, { msg: '냉장고 별명을 ‘' + nm + '’(으)로 정했어요.' });
      render(); renderSheet();
      return;
    }
    if (t.id === 'import-src' && ui.sheet && ui.sheet.type === 'import') { ui.sheet.source = t.value; renderSheet(); refocus('#import-src'); return; }
    if (t.dataset.cookAdd && ui.sheet && ui.sheet.type === 'cook') {
      var more = findItem(t.value);
      if (more) { ui.sheet.uses.push({ itemId: more.id, mode: useMode(more) }); renderSheet(); var last = $('cook-' + (ui.sheet.uses.length - 1)); if (last) last.focus(); }
      return;
    }
    if (t.dataset.cook !== undefined && ui.sheet && ui.sheet.type === 'cook') {
      var u = ui.sheet.uses[Number(t.dataset.cook)];
      if (u) u.mode = t.value;
      return;
    }
    if (t.id === 'import-clear-sample' && ui.sheet) { ui.sheet.clearSample = t.checked; return; }
    if (t.id === 'scan-photo' && t.files && t.files[0]) { scanPhoto(t.files[0]); return; }
    if ((t.id === 'import-images' || t.id === 'import-receipt') && t.files && t.files.length && ui.sheet) { readImportImages(t.files); return; }
    if (t.id === 'import-file' && t.files && t.files[0]) {
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var next = C.parseBackup(String(reader.result));
          replaceState(next, '백업 파일을 불러왔어요. 재료 ' + next.items.length + '개.');
        } catch (err) {
          ui.sheet.importError = err.message;
          renderSheet();
        }
      };
      reader.onerror = function () { ui.sheet.importError = '파일을 읽지 못했어요. 다른 파일을 골라 주세요.'; renderSheet(); };
      reader.readAsText(t.files[0]);
    }
  });

  // 설정 '더 보기'를 펼친 채로 두기(백업 버튼 등으로 창을 다시 그려도)
  document.addEventListener('toggle', function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('more-settings') && ui.sheet && ui.sheet.type === 'settings') ui.sheet.moreOpen = t.open;
    if (t && t.classList && t.classList.contains('more-fields') && ui.sheet && ui.sheet.type === 'item') ui.sheet.moreOpen = t.open;
    if (t && t.classList && t.classList.contains('sets-fold')) ui.setsOpen = t.open;
    if (t && t.classList && t.classList.contains('medals')) ui.badgesOpen = t.open;
  }, true);

  document.addEventListener('submit', function (e) {
    e.preventDefault();
    if (e.target.id === 'item-form') saveItemSheet();
    if (e.target.id === 'voice-form') {
      var vt = $('voice-text');
      var said = vt ? vt.value.trim() : '';
      if (said) runVoice(said);
      return;
    }
    if (e.target.id === 'chef-form') askChef();
    if (e.target.id === 'recipe-form') { saveRecipeForm(); return; }
    if (e.target.id === 'budget-form') {
      e.preventDefault();
      var bv = Math.round(Number(String(($('budget-input') || {}).value || '').replace(/[^\d]/g, '')));
      if (!(bv >= 10000 && bv <= 100000000)) { showToast('1만 원 넘는 금액으로 적어 주세요.'); return; }
      ui.budgetEdit = false;
      commit(function () { state.settings.budget = bv; }, { msg: '🐷 한 달 식비를 ' + won(bv) + '으로 정했어요.' });
      return;
    }
    if (e.target.id === 'ledger-form') {
      e.preventDefault();
      var ln = String(($('lg-name') || {}).value || '').trim() || '장보기';
      var lp = Math.round(Number(String(($('lg-price') || {}).value || '').replace(/[^\d]/g, '')));
      var ld = ($('lg-date') || {}).value;
      if (!(lp > 0)) { showToast('금액을 적어 주세요.'); focusLater('lg-price'); return; }
      if (!C.isISODate(ld) || ld > today) ld = today;
      var le = ui.ledgerEdit && state.purchases.filter(function (p) { return p.id === ui.ledgerEdit; })[0];
      ui.ledgerAdd = false; ui.ledgerEdit = '';
      ui.month = ld.slice(0, 7);
      if (le) {
        if (le.name === ln && le.price === lp && le.at === ld) { render(); return; }
        if (le.at !== ld) ui.ledgerDate = ld; // 옮긴 날을 바로 보여 줘요
        var leItems = C.repriceItems(state.items, le, lp, state.purchases);
        commit(function () {
          applyReprice(leItems);
          state.purchases = state.purchases.map(function (p) { return p.id === le.id ? Object.assign({}, p, { name: ln.slice(0, 40), price: lp, at: ld }) : p; });
        }, { msg: '🧾 ' + (le.at !== ld ? C.formatShortDate(ld) + ' ' : '') + ln + ' ' + won(lp) + '으로 고쳤어요.' + (leItems.length ? ' 냉장고 재료 가격도 맞췄어요.' : '') });
        return;
      }
      commit(function () { state.purchases.push({ id: C.uid(), name: ln.slice(0, 40), price: lp, at: ld, source: '직접' }); }, { msg: '🧾 ' + ln + ' ' + won(lp) + '을 적었어요.' });
      return;
    }
    if (e.target.id === 'family-join') { var fc = $('family-code'); joinHousehold(fc && fc.value); return; }
    if (e.target.id === 'avoid-form') { var ai0 = $('avoid-input'); addAvoid(ai0 && ai0.value); return; }
    if (e.target.id === 'shop-form') {
      var input = $('shop-input');
      var name = input.value;
      addShopText(name);
      var again = $('shop-input');
      if (again) { again.value = ''; again.focus(); }
    }
  });

  function atPageEnd() { return (window.scrollY || 0) + window.innerHeight >= document.documentElement.scrollHeight - 40; }
  /** top~bottom 높이에 걸친 글자 줄들의 자리(화면 좌표) */
  function textBoxes(root, top, bottom) {
    var walk = document.createTreeWalker(root, 4 /* 글자만 */), range = document.createRange(), out = [], n;
    while ((n = walk.nextNode())) {
      if (!n.nodeValue.trim() || !n.parentElement) continue;
      var p = n.parentElement.getBoundingClientRect();
      if (p.top > window.innerHeight) break;
      if (!p.width || p.bottom < top || p.top > bottom) continue;
      range.selectNodeContents(n);
      Array.prototype.push.apply(out, Array.prototype.slice.call(range.getClientRects()));
    }
    return out;
  }
  /** 넣기 버튼: 재료가 몇 개 없을 때(처음 쓰는 분)와 맨 끝에서만 글자까지 보여 주고, 평소엔 동그랗게 줄여 재료 줄을 덜 가려요. */
  function sizeFab() {
    var el = $('fab'), y = window.scrollY || 0;
    el.classList.toggle('fab-mini', state.items.length > 5 && !atPageEnd());
    // 맨 위 첫 화면에서 '기한 지난 4개 정리' 같은 버튼을 가리면 오른쪽으로 비켜서요. 목록을 볼 땐 늘 가운데예요.
    if (y >= 120 || el.hidden) { el.classList.remove('fab-side'); return; }
    if (y > 8) return;
    var w = el.classList.contains('fab-mini') ? 48 : el.offsetWidth, wide = document.documentElement.clientWidth, col = $('view').getBoundingClientRect();
    var boxes = Array.prototype.map.call($('view').querySelectorAll('button, a, input, select, label'), function (n) { return n.getBoundingClientRect(); })
      .filter(function (r) { return r.width && r.bottom > 0 && r.top < window.innerHeight; });
    // '글씨 크게'는 화면을 통째로 키우니, 버튼 자리도 같은 배율로 재요
    var zoom = el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight : 1;
    var fabTop = el.offsetTop * zoom, fabEnd = (el.offsetTop + el.offsetHeight) * zoom;
    w *= zoom;
    var spot = C.fabSpot({ width: w, top: fabTop, bottom: fabEnd, centerLeft: (wide - w) / 2, sideLeft: Math.min(col.right, wide) - 16 * zoom - w }, boxes, textBoxes($('view'), fabTop, fabEnd));
    el.classList.toggle('fab-side', spot === 'side');
  }

  window.addEventListener('scroll', function () { if (tipOpen) hideTip(); }, true);
  (function () {
    var lastY = window.scrollY || 0, fabEl = document.getElementById('fab');
    window.addEventListener('scroll', function () {
      if (!fabEl) return;
      var y = window.scrollY || 0;
      // 목록을 내려 볼 땐 '다 먹음' 버튼을 덮지 않게 비켜 있고, 올리면 작게, 맨 끝에선 크게 보여요.
      var end = atPageEnd(), top = y < 120;
      sizeFab();
      if (top || end || y < lastY - 4) fabEl.classList.remove('fab-away');
      else if (y > lastY + 4) fabEl.classList.add('fab-away');
      lastY = y;
    }, { passive: true });
  })();
  window.addEventListener('resize', function () { if (tipOpen) hideTip(); sizeFab(); });
  window.addEventListener('load', sizeFab);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && scan) { e.preventDefault(); stopScan(); return; }
    if (e.key === 'Escape' && tipOpen) { e.preventDefault(); hideTip(); return; }
    if (e.key === 'Escape' && ui.sheet) { e.preventDefault(); closeSheet(false); return; }
    if (e.key === 'Tab' && ui.sheet) {
      // 시트 안에서만 포커스가 돌도록
      var nodes = $('sheet-layer').querySelectorAll('button:not([disabled]), input, select, textarea, label[for], [tabindex]:not([tabindex="-1"])');
      var list = Array.prototype.filter.call(nodes, function (n) { return n.offsetParent !== null && !n.classList.contains('sr-only'); });
      if (!list.length) return;
      var first = list[0];
      var last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  window.addEventListener('hashchange', function () { if (!takeWebShare() && !takeJoinHash() && !takeHashImport()) setView(viewFromHash()); });

  // 자정이 지나면 D-day를 새로 계산합니다.
  function checkDay() {
    var t = C.toISODate();
    if (t !== today) {
      // 이번 달을 보고 있었으면 기록 탭도 새 달로 넘어가요(지난달을 골라 보던 중이면 그대로).
      if (ui.month === today.slice(0, 7)) ui.month = t.slice(0, 7);
      today = t;
      render();
      if (ui.sheet) renderSheet();
    }
  }
  window.setInterval(checkDay, 60000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    // 잠들어 있던 탭은 다른 탭이 바꾼 소식을 놓칠 수 있어서 저장된 것을 다시 봐요
    var raw = storageGet(), saved = C.readSaved(raw, null);
    if (!saveFailed && saved.from === 'saved' && (saved.state.savedAt || 0) > (state.savedAt || 0)) takeOtherTab(raw);
    checkDay(); backFromShop(); syncNow();
  });
  // 맞추다 실패했으면 1분마다 다시 해 봐요.
  window.setInterval(function () { if (cloud.error && !document.hidden) syncNow(); }, 60000);
  // 함께 쓰는 냉장고는 15초마다, 혼자 쓰면 1분마다 저장 시각만 봐요
  var peekTick = 0;
  window.setInterval(function () { peekTick++; if (!document.hidden && (cloud.household || peekTick % 4 === 0)) peekRemote(); }, 15000);
  window.addEventListener('online', function () { syncNow(); });

  // 다른 탭에서 바꾼 내용 반영
  function takeOtherTab(raw) {
    var r = C.readSaved(raw, null);
    if (r.from !== 'saved') return;
    state = r.state;
    undoStack = [];
    softDraw(true, false);
  }
  window.addEventListener('storage', function (e) { if (e.key === STORAGE_KEY) takeOtherTab(e.newValue); });

  render();
  if (loadNote) {
    showToast(loadNote.from === 'copy' ? '저장된 내용이 깨져서 ' + (loadNote.day ? formatDate(loadNote.day) + ' ' : '') + '사본으로 되돌렸어요. 그 뒤에 바꾼 것만 확인해 주세요.'
      : '저장된 내용이 깨져서 읽지 못했어요. 로그인하거나 설정에서 백업을 불러오면 되돌릴 수 있어요.');
  }
  // 브라우저가 자리가 모자랄 때 냉장고를 지우지 않게 부탁해요(파이어폭스는 묻는 창이 떠서 빼요).
  if (!state.sample && navigator.storage && navigator.storage.persist && !/firefox/i.test(navigator.userAgent)) navigator.storage.persist().catch(function () { /* 무시 */ });
  initClaude();
  initNative();
  initCloud();
  if (!takeWebShare() && !takeJoinHash()) takeHashImport();
})();
