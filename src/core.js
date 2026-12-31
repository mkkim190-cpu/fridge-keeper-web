/*
 * 냉장고지기 core — DOM 없이 동작하는 순수 로직.
 * 브라우저에서는 window.FridgeCore, Node(테스트)에서는 require('./core.js') 로 사용합니다.
 * 날짜는 모두 로컬 기준 'YYYY-MM-DD' 문자열로 다룹니다 (시간대/서머타임 영향 없음).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FridgeCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DAY_MS = 86400000;
  var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
  var LOCATIONS = ['fridge', 'freezer', 'pantry'];
  var BULK_UNITS = ['g', 'kg', 'ml', 'L'];

  /* ---------- 날짜 ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function toISODate(date) {
    var d = date || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function isISODate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }

  function dayNumber(s) {
    var p = s.split('-').map(Number);
    return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / DAY_MS);
  }

  function fromDayNumber(n) {
    var d = new Date(n * DAY_MS);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  function addDays(s, n) { return fromDayNumber(dayNumber(s) + n); }

  function addMonths(s, n) {
    var p = s.split('-').map(Number);
    var y = p[0];
    var m = p[1] - 1 + n;
    y += Math.floor(m / 12);
    m = ((m % 12) + 12) % 12;
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return y + '-' + pad(m + 1) + '-' + pad(Math.min(p[2], last));
  }

  function daysBetween(from, to) { return dayNumber(to) - dayNumber(from); }

  function weekday(s) { return WEEKDAYS[(((dayNumber(s) + 4) % 7) + 7) % 7]; }

  /** '12월 20일 (토)' */
  function formatDate(s, today) {
    if (!isISODate(s)) return '';
    var p = s.split('-').map(Number);
    return (today && s > addDays(today, 300) ? p[0] + '년 ' : '') + p[1] + '월 ' + p[2] + '일 (' + weekday(s) + ')';
  }

  /** 목록용 짧은 표기: '12.20(일)' */
  function formatShortDate(s) {
    if (!isISODate(s)) return '';
    var p = s.split('-').map(Number);
    return p[1] + '.' + p[2] + '(' + weekday(s) + ')';
  }

  function monthKey(s) { return s.slice(0, 7); }

  function shiftMonth(key, n) { return addMonths(key + '-01', n).slice(0, 7); }

  function formatMonth(key) {
    var p = key.split('-').map(Number);
    return p[0] + '년 ' + p[1] + '월';
  }

  /* ---------- 신선도 ---------- */

  function daysLeft(item, today) {
    if (!item || !isISODate(item.expiresAt)) return null;
    return daysBetween(today, item.expiresAt);
  }

  /** 'expired' | 'today' | 'soon' | 'ok' | 'none' */
  function freshness(left, soonDays) {
    if (left === null || left === undefined) return 'none';
    if (left < 0) return 'expired';
    if (left === 0) return 'today';
    if (left <= soonDays) return 'soon';
    return 'ok';
  }

  /** 남은 날을 읽기 쉽게: 두 달까지는 '44일', 넘으면 '약 5개월', '약 1년 2개월' */
  function daysText(n) {
    if (!(n > 60)) return n + '일';
    var m = Math.round(n / 30.44), y = Math.floor(m / 12);
    if (m >= 24) return '약 ' + Math.round(n / 365) + '년';
    return '약 ' + (y ? y + '년' + (m % 12 ? ' ' + (m % 12) + '개월' : '') : m + '개월');
  }

  /** 보통 보관하는 기간: 90일은 '3개월', 365일은 '1년'. 딱 떨어지지 않으면 daysText처럼 '약'을 붙여요. */
  function keepText(n) {
    if (n === 1000) return '3년쯤';
    if (n >= 365 && n % 365 === 0) return n / 365 + '년';
    return n >= 60 && n < 360 && n % 30 === 0 ? n / 30 + '개월' : daysText(n);
  }

  /** '12.30', 한 해 가까이 떨어진 날은 '2027.10.31'처럼 해를 붙여요 */
  function nearDate(date, today) {
    if (!isISODate(date)) return '';
    return (Math.abs(daysBetween(today, date)) > 300 ? date.slice(0, 4) + '.' : '') + formatShortDate(date).replace(/\(.\)$/, '');
  }

  /** 라벨테이프에 찍는 짧은 표기: D-3, D-DAY, 2일 지남('D+2'는 낯선 말이라 풀어 써요) */
  function dday(left) {
    if (left === null || left === undefined) return '기한 없음';
    if (left === 0) return 'D-DAY';
    return left > 60 ? daysText(left) : left > 0 ? 'D-' + left : (-left) + '일 지남';
  }

  /** 문장으로 풀어 쓴 표기: 3일 남음, 오늘까지, 2일 지남 */
  function leftText(left) {
    if (left === null || left === undefined) return '유통기한 없음';
    if (left === 0) return '오늘까지';
    return left > 0 ? daysText(left) + ' 남음' : (-left) + '일 지남';
  }

  /* ---------- 이름 매칭 ---------- */

  function normalize(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }

  // 초성 검색: 'ㄷㅍ' → 대파, 'ㄱㅊㅉㄱ' → 김치찌개
  var CHOSUNG = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  function chosung(s) {
    return String(s || '').replace(/[가-힣]/g, function (ch) { return CHOSUNG[Math.floor((ch.charCodeAt(0) - 0xac00) / 588)]; });
  }
  /** 검색어(q, normalize한 것)가 글에 들어 있는지. 초성만 쓴 검색어면 초성끼리 비교합니다. */
  function textMatches(text, q) {
    if (!q) return true;
    var t = normalize(text);
    if (t.indexOf(q) >= 0) return true;
    return /[ㄱ-ㅎ]/.test(q) && /^[ㄱ-ㅎa-z0-9]+$/.test(q) && chosung(t).indexOf(q) >= 0;
  }

  /** 다른 이름으로 부른 레시피의 제 이름('보쌈' → '수육'). 없으면 '' */
  function recipeNick(name) {
    var k = normalize(name), hit = '';
    if (k) [DISH_ALT, DISH_NICK].forEach(function (t) { Object.keys(t).forEach(function (n) { if (normalize(n) === k) hit = t[n]; }); });
    return hit;
  }
  /** 이름이 딱 맞는 재료만 아는 요리의 대표 이름('뼈해장국' → '감자탕'). 없으면 null */
  function dishByName(name, table) {
    var k = normalize(name), hit = null;
    if (k) (table || []).forEach(function (l) {
      var c = l.split('|');
      if (!hit && [c[0]].concat(c[2] ? c[2].split(',') : []).some(function (n) { return normalize(n) === k; })) hit = c[0];
    });
    return hit || recipeNick(name) || null;
  }
  /** 레시피가 없는 메뉴 이름에서 재료 찾기: '두부부침' → '두부', '새우 튀김' → '새우'. 재료+조리법이 아니면 null */
  function menuFood(name, presets) {
    var m = /^(.+?)\s*(?:구이|부침|전|볶음|튀김|찜|조림|무침|스테이크)$/.exec(String(name || '').trim());
    if (!m) return null;
    var k = normalize(m[1]), more = (presets || []).more || [];
    if (!k) return null;
    var p = (presets || []).filter(function (x) { return presetKeys(x).indexOf(k) >= 0; })[0];
    return p ? p.name : moreFood(k, more, true) ? m[1].trim() : null;
  }
  /** 재료만 아는 요리(DISH_PARTS)를 이름·다른 이름·첫소리로 찾아요. 딱 맞는 것, 앞이 같은 것 순서 */
  function findDishes(q, table) {
    var k = normalize(q);
    if (!k) return [];
    return (table || []).map(function (l, i) {
      var c = l.split('|'), names = [c[0]].concat(c[2] ? c[2].split(',') : []);
      var hit = names.filter(function (n) { return textMatches(n, k); });
      if (!hit.length) return null;
      var rank = hit.some(function (n) { return normalize(n) === k; }) ? 0 : hit.some(function (n) { return normalize(n).indexOf(k) === 0; }) ? 1 : 2;
      return { name: c[0], rank: rank, i: i };
    }).filter(Boolean).sort(function (a, b) { return a.rank - b.rank || a.i - b.i; }).map(function (x) { return x.name; });
  }

  /** 동의어 사전으로 대표 이름을 찾습니다. '냉동삼겹살' → '돼지고기' */
  // 재료가 많으면 같은 이름을 수만 번 다시 맞춰 보게 돼서(300개에 식단 짜기 2초), 한 번 맞춘 결과를 기억해 둬요.
  // 동의어 표마다 따로 두고, 너무 쌓이면 비워요. 동의어 표는 처음 만든 뒤 바뀌지 않아요.
  var nameCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function remembered(synonyms, kind, key, make) {
    if (!nameCache || !synonyms) return make();
    var c = nameCache.get(synonyms);
    if (!c) { c = { canon: new Map(), match: new Map() }; nameCache.set(synonyms, c); }
    var m = c[kind];
    if (m.has(key)) return m.get(key);
    if (m.size > 20000) m.clear();
    var v = make();
    m.set(key, v);
    return v;
  }

  function canonical(name, synonyms) {
    if (!synonyms) return normalize(name);
    return remembered(synonyms, 'canon', String(name || ''), function () { return findCanonical(name, synonyms); });
  }
  var MEAT_FIRST = /^(소고기|쇠고기|한우|돼지고기|돼지|한돈|닭고기|닭)(?:국거리|꽃?등심|안심|채끝살?|부채살|살치살|갈비살?|양지|양지머리|아롱사태|사태|우둔살?|홍두깨살?|우삼겹|치맛살|토시살|안창살|목심|목살|앞다리살?|뒷다리살?|다리살|가슴살|날개|불고기감|다짐육|찜갈비|등갈비|갈매기살|항정살|가브리살)$/;
  function findCanonical(name, synonyms) {
    var n = normalize(name);
    if (Object.prototype.hasOwnProperty.call(synonyms, n)) return synonyms[n];
    // '돼지고기 안심'은 안심(소고기)이 아니라 돼지고기예요. 앞에 말한 고기를 따라요.
    var kind = MEAT_FIRST.exec(n);
    if (kind) return /돼지|한돈/.test(kind[1]) ? '돼지고기' : /닭/.test(kind[1]) ? '닭고기' : '소고기';
    if (n === '피자치즈') return '치즈';
    var best = null, other = OTHER_FOOD.exec(n), tail = other && other[1].length < n.length ? other[1] : '';
    Object.keys(synonyms).forEach(function (key) {
      // '삼겹살김밥'은 돼지고기가 아니라 김밥이에요.
      if (tail && key.indexOf(tail) < 0 && String(synonyms[key]).indexOf(tail) < 0) return;
      if (key.length >= 2 && n.indexOf(key) >= 0 && (!best || key.length > best.length)) best = key;
    });
    return best ? synonyms[best] : n;
  }

  /** 냉장고 재료 이름이 레시피 재료에 해당하는지 */
  // 맛우유·차·주스처럼 종류가 여러 가지인 재료는 말한 이름('바나나우유', '유자차')을 그대로 써요.
  var KEEP_ALIAS = { '맛우유': true, '차': true, '주스': true, '과자': true, '잼': true, '소스': true, '드레싱': true };
  // 대표 이름으로 바꾸면 무엇을 샀는지 알 수 없는 것들: 삼겹살(돼지고기)·콜라(탄산음료)·순두부(두부)는 산 이름 그대로 적어요.
  // 기한·자리·단위는 대표 재료 것을 쓰고, 요리와는 동의어로 이어져요.
  var KINDS = {};
  ('알배추 청양고추 풋고추 꽈리고추 방울토마토 대추방울토마토 로메인 샤인머스캣 삼겹살 목살 앞다리살 차돌박이 닭가슴살 닭다리 리챔 런천미트 굴비 모시조개 ' +
    '김밥김 파래김 국물멸치 순두부 연두부 도토리묵 청포묵 감자전분 옥수수전분 올리브유 카놀라유 포도씨유 물엿 튀김가루 스파게티 떡볶이떡 가래떡 꿀떡 인절미 송편 백설기 절편 시루떡 찰떡 ' +
    '소면 중면 그래놀라 콜라 사이다 원두 커피믹스 레드와인 화이트와인 왕교자 김치만두 고기만두 새우만두 물만두 군만두 감자만두 아몬드 호두 치즈버거 새우버거 삼각김밥 꼬마김밥').split(' ').forEach(function (n) { KINDS[n] = true; });
  // 기한이 달라서 따로 둔 재료도 넓은 이름으로 부를 수 있어요: 스팸만 있을 때 '햄 먹었어'
  var KIND_MORE = { '햄': ['스팸', '리챔', '런천미트'], '오리고기': ['훈제오리'], '마늘': ['다진마늘'] };
  function kindIn(preset, title) {
    var t = normalize(title), best = '';
    (preset.aliases || []).forEach(function (al) { if (KINDS[al] && al.length > best.length && t.indexOf(normalize(al)) >= 0) best = al; });
    return best;
  }
  // 뒤에 '케이크·튀김·잼'이 붙을 때 이름에 남길 앞말
  var KIN_FRONT = /(?:딸기|초코|치즈|고구마|당근|망고|블루베리|생크림|쌀|떡|녹차|티라미수|오징어|새우|고추|김말이|야채|채소|굴|깻잎|단호박|사과|포도|복숭아|귤|오렌지|토마토|자몽|무화과|살구|명란|창난|낙지|오이|마늘|양파|고추|진미채|멸치|콩자반|메추리알|연근|우엉|어묵|시금치|콩나물)$/;
  // 밀키트 이름 앞에 붙는 회사·꾸밈말
  var KIT_BRAND = /^(?:프레시지|마이셰프|쿡킷|심플리쿡|곰곰|피코크|요리하다|잇츠온|푸드어셈블|테이스티나인|탐사|홈스토랑|블랙라벨|홈플러스|시그니처|노브랜드|풀무원|비비고|오뚜기|이마트|코스트코|컬리|마켓컬리|백종원|이연복|더미식|캠핑|간편|간편식|간편한|냉장|냉동|신선|당일|즉석|조리|식품|맛있는|프리미엄|대용량|특가|행사|정품|국내산|손질)$/;
  /** '프레시지 낙지볶음 밀키트 2인분' → '낙지볶음 밀키트'. 무슨 요리인지 없으면 '밀키트', 밀키트가 아니면 '' */
  function kitName(title) {
    var t = String(title || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/(\S)밀키트/g, '$1 밀키트').split(/[,/|]/)[0].replace(/\s+/g, ' ').trim();
    var m = /^(.*?)\s*밀키트(?=\s|$)\s*(.*)$/.exec(t);
    if (!m) return '';
    var words = function (x) { return x.split(' ').filter(function (w) { return /^[가-힣]{2,12}$/.test(w) && !KIT_BRAND.test(w) && !/^(?:[일이삼사]?인분|세트|묶음|개입)$/.test(w); }); };
    if (!m[1] && /용기|보관|정리|가방|도구|그릇/.test(m[2])) return '';
    var w = words(m[1]);
    if (!w.length) w = words(m[2]);
    var name = w.slice(-2).join(' ');
    if (name.length > 12) name = w[w.length - 1];
    return (name ? name + ' ' : '') + '밀키트';
  }
  function keptName(preset, title) {
    // 반찬·절임·즉석 요리는 말한 이름 그대로 적어요: '오이소박이', '감자탕'
    if (/^(반찬|장아찌|젓갈|밀키트|케이크|주스|잼|김치|튀김)$/.test(preset.name) || /말랭이/.test(title)) {
      var hws = headWord(title).split(' '), hw = hws.pop(), pre = hws.pop() || '';
      // '딸기 케이크'·'오징어 튀김'은 케이크·튀김만 적으면 무엇인지 알 수 없어요
      if (hw === preset.name && /^[가-힣]{2,5}$/.test(pre) && !/^(?:수제|국산|국내산|냉동|냉장|모둠|모듬|생일|미니|종합|대용량)$/.test(pre) && KIN_FRONT.test(pre)) return pre + (/^(?:주스|잼)$/.test(hw) ? '' : ' ') + hw;
      if (hw.length >= 2 && hw.length <= 8 && headPreset(hw, [preset])) return hw;
    }
    if (!KEEP_ALIAS[preset.name]) return kindIn(preset, title) || preset.name;
    var t = normalize(title), best = '';
    (preset.aliases || []).forEach(function (al) { if (normalize(al).length > best.length && t.indexOf(normalize(al)) >= 0) best = al; });
    return best && best.length <= 8 ? best : preset.name;
  }

  function itemMatches(itemName, ingredient, synonyms) {
    return remembered(synonyms, 'match', String(itemName || '') + '\n' + String(ingredient || ''), function () { return checkMatch(itemName, ingredient, synonyms); });
  }
  var OTHER_FOOD = /(게장|장조림|젓갈|액젓|젓|육수|김밥|초밥|볶음밥|라이스|덮밥|우동|파스타|라면|국수|갈비|갈비찜|샐러드|육포|마요|소시지|고추|김치|만두|만두국|만두피|떡국|무국|국|탕|찌개|식초|기름|빵|러스크|버거|샌드위치|수프|스프|콘|줄기|튀각|순|바|우유|브리즈|크림|차|주|즙|청|채|튀김|돈까스|겉절이|땅콩|볼)$/;
  var READY_FOOD = /[가-힣](?:불고기|라떼|스무디|믹스|국밥|밀키트)$|^두부면$|^(?:조미|버터구이|마른|구운)오징어$/;
  function checkMatch(itemName, ingredient, synonyms) {
    var a = canonical(itemName, synonyms);
    var b = canonical(ingredient, synonyms);
    if (!a || !b) return false;
    // '맛우유'(바나나우유)는 이름에 '우유'가 들어 있어도 요리용 우유가 아니에요.
    if (b === '우유' && /맛우유|초콜릿우유|바나나우유|딸기우유|초코우유|커피우유/.test(a)) return false;
    // '고추장불고기'는 고추장이, '계란후라이'는 계란이, '두부면'은 두부가 아니에요. 다 된 음식이라 요리 재료로 세지 않아요.
    var said = normalize(itemName), want = normalize(ingredient);
    if (said !== want && (HOME_DISH.test(said) || HOME_DISH_OR_BUY.test(said))) return false;
    if (said !== want && READY_FOOD.test(said) && !READY_FOOD.test(want) && !(synonyms && Object.prototype.hasOwnProperty.call(synonyms, said))) return false;
    // 떡볶이·닭갈비에 넣는 떡은 가래떡이지 인절미나 송편이 아니에요
    if (b === '떡' && /^(?:꿀떡|인절미|송편|백설기|절편|시루떡|찰떡)$/.test(said) && said !== want) return false;
    if (/.요거트$/.test(said) && b !== '요거트' && said !== want) return false;
    // '고추장'은 고추가, '삼겹살김밥'은 돼지고기가 아니에요: 끝말이 다른 음식인데 요리 재료에는 그 말이 없으면 달라요.
    if (b === '고추' && /고추장$/.test(a)) return false;
    var rn = normalize(itemName), other = OTHER_FOOD.exec(rn);
    if (other && rn.length > other[1].length && !(synonyms && Object.prototype.hasOwnProperty.call(synonyms, rn)) && normalize(ingredient).indexOf(other[1]) < 0 && b.indexOf(other[1]) < 0) return false;
    if (/^(멸치|콩|비빔|잔치|막|들깨|동치미)국수$/.test(rn) && b !== rn) return false;
    // '감자칩'·'딸기잼'·'김치만두'·'땅콩버터'도 요리에 쓸 감자·딸기·김치·버터가 아니에요.
    if (a !== b && b.length >= 2 && a.indexOf(b) >= 0 && (COMPOUND_TAIL.test(a.slice(a.indexOf(b) + b.length)) || DISH_TAIL.test(a.slice(a.indexOf(b) + b.length)) || (a === '땅콩버터' && b === '버터') || (a === '오이지' && b === '오이') || (a === '두부김치' && b === '김치'))) return false;
    return a === b || (b.length >= 2 && a.indexOf(b) >= 0);
  }

  function presetKeys(p) { return [p.name].concat(p.aliases || []).map(normalize); }

  function tokens(s) {
    return String(s || '').toLowerCase().split(/[^0-9a-z\uac00-\ud7a3]+/).filter(Boolean);
  }

  /**
   * 이름 안에서 가장 길게 겹치는 기본 재료를 찾습니다.
   * 두 글자 이상 키는 포함 여부로, 한 글자 키('무', '파', '김')는 낱말이 똑같을 때만 맞춥니다.
   * 그래서 '파우치'가 '대파'로, '무료배송'이 '무'로 잡히지 않습니다.
   */
  // 상품명은 끝말이 진짜 이름이에요: '김치 만두'는 만두, '감자칩'은 과자, '마늘 빵'은 빵.
  var HEAD_NAMES = [
    [/밀키트$/, '밀키트'],
    [/(만두|교자|딤섬)$/, '냉동만두'], [/(식빵|바게트|빵|크루아상|머핀|카스테라|소보로)$/, '식빵'], [/주스$/, '주스'], [/김밥$/, '김밥'],
    [/(깡|칩|과자|스낵|쿠키|크래커|젤리|양파링|팝콘|비스킷|웨하스)$/, '과자'], [/볶음밥$/, '냉동볶음밥'], [/떡볶이$/, '떡볶이'], [/피자$/, '냉동피자'],
    [/(땅콩|피넛)버터$/, '땅콩버터'], [/(전분|전분가루)$/, '전분'], [/잼$/, '잼'], [/드레싱$/, '드레싱'], [/소스$/, '소스'], [/아이스크림$/, '아이스크림'],
    // 김치 종류는 맛도 기한도 달라 이름 그대로: '파김치'·'열무김치'. '배추김치'·'신김치'는 그냥 김치.
    // 원재료보다 훨씬 빨리 상하는 음식: '간장게장'을 간장(1년)으로, '참치마요'를 통조림으로 보지 않게
    [/^(?!.*(김밥|주먹밥|샌드위치)).*참치마요$/, '반찬'], [/(게장|새우장|연어장|계란장|달걀장|겉절이)$/, '반찬'], [/(샐러드|콥샐러드)$/, '샐러드'], [/초밥$/, '김밥'], [/(초콜릿|초코|딸기|바나나|커피|메론)우유$/, '맛우유'],
    [/(육수|사골국물|콩국물|콩국|카레라이스|카레우동|덮밥|수프|(멸치|콩|비빔|잔치|막|들깨|동치미)국수|(만두|떡|떡만두|무|소고기무|북엇|황태|콩나물|계란|시금치|어묵|김치)국|우동국물)$/, '밀키트'],
    [/(조개|어리굴|갈치속|꼴뚜기|낙지|멸치|갈치|황석어)젓$/, '젓갈'], [/고추기름$/, '참기름'], [/.라면$/, '라면'],
    [/두부김치$/, '반찬'], [/(파|쪽파|총각|열무|갓|물|나박|백|깻잎|부추|오이|고들빼기|알타리)김치$/, '김치'], [/(묵은지|동치미)$/, '김치'],
    [/(튀김|치즈스틱|치즈볼|핫도그)$/, '튀김'], [/무말랭이$/, '반찬'], [/말랭이$/, '과자'], [/(맛탕|닭강정)$/, '반찬'], [/(꿀|찹쌀|인절미|시루|절|송편|백설기|가래|무지개|호박|쑥)떡$/, '떡'],
    [/(김치|파|호박|부추|감자|해물|배추|녹두|동태|육)전$/, '반찬'], [/(닭갈비|떡갈비|(호박|전복|야채|소고기|팥|잣|흰|단팥|닭)죽)$/, '밀키트'],
    // 반찬·즉석 요리·절임은 원재료와 보관 기간이 달라요. ('콩나물'·'참나물'은 채소라 '나물'은 정해진 것만)
    [/(장아찌|오이지|단무지|피클)$/, '장아찌'], [/(젓갈|새우젓|멸치젓|명란젓|오징어젓|낙지젓|창난젓)$/, '젓갈'],
    [/(조림|무침|볶음|말이|찜|소박이|생채|라페|자반|부각|오징어채|진미채|(시금치|고사리|도라지)나물)$/, '반찬'],
    [/(찌개|전골|(미역|된장|콩나물|북어|배추|시래기|소고기|순대|선지)국|(감자|갈비|삼계|어묵|알|매운|해물|추어|닭볶음|도가니)탕)$/, '밀키트'],
    [/(즙|에이드)$/, '주스'], [/(딸기|레몬|귤|자몽|생강|매실|오미자|유자|사과|자두|청귤)청$/, '잼'], [/(케이크|(애플|사과|호두|에그|치킨|단호박)파이|푸딩|타르트|티라미수)$/, '케이크']
  ];
  /** 꼬리표([비비고])와 뒤의 양·포장 말(1봉, 350g, 대용량)을 뗀 상품 이름 */
  function headWord(name) {
    return String(name || '').replace(/\[[^\]]*\]/g, ' ').split(/[,(\d]/)[0].replace(/\s+(대용량|소용량|세트|묶음|한|두|세|네|x)?\s*$/i, '').replace(/\s+/g, ' ').trim();
  }
  function headPreset(name, presets) {
    var h = normalize(headWord(name));
    var hit = HEAD_NAMES.filter(function (x) { return x[0].test(h); })[0];
    return hit ? presets.filter(function (p) { return p.name === hit[1]; })[0] || null : null;
  }

  function bestPresetMatch(name, presets) {
    var n = normalize(name);
    if (!n) return null;
    var toks = tokens(name);
    var best = null;
    var bestLen = 0;
    var exact = null;
    presets.forEach(function (p) {
      presetKeys(p).forEach(function (k) {
        if (!k) return;
        if (k === n) { exact = exact || p; return; }
        var hit = k.length >= 2 ? n.indexOf(k) >= 0 : toks.indexOf(k) >= 0;
        if (hit && k.length > bestLen) { best = p; bestLen = k.length; }
      });
    });
    return exact || headPreset(name, presets) || best;
  }

  /** 입력한 이름에 가장 잘 맞는 기본 재료 정보(보관 기간 등)를 찾습니다. */
  function findPreset(name, presets) { return bestPresetMatch(name, presets); }

  /** 쇼핑몰 상품명에서 식재료를 찾습니다. 생활용품 낱말이 있으면 식재료가 아닌 것으로 봅니다. */
  function matchProduct(title, presets, nonFood) {
    var n = normalize(title);
    if (!n) return null;
    if (nonFood && nonFood.some(function (w) { return n.indexOf(normalize(w)) >= 0; })) return null;
    // 편의점 상품 앞 분류 표시: '도)'는 도시락, '샌)'은 샌드위치, '김)'·'삼)'은 김밥, '컵)'은 라면
    var pre = String(title).trim().match(/^(도|샌|김|삼|컵|면)\)/);
    var hint = pre && { '도': '도시락', '샌': '샌드위치', '김': '김밥', '삼': '김밥', '컵': '라면', '면': '라면' }[pre[1]];
    if (hint) { var hp = presets.filter(function (p) { return p.name === hint; })[0]; if (hp) return hp; }
    return bestPresetMatch(title, presets);
  }

  // 예전엔 다른 재료로 읽던 이름과 그때 적던 날수(지금은 기본 재료의 다른 이름이라 계산으로는 알 수 없는 것)
  var OLD_DAYS = { '찐빵': 4, '군고구마': 21, '고추가루': 14, '국수호박': 365, '땅콩잼': 90 };

  /**
   * 앱이 예전에 날수를 잘못 알고 적은 기한 찾기: 산 날부터 기한까지가 '그때 적던 날수'와 똑같은 재료만 골라요.
   * 직접 고친 날짜는 날수가 달라서 걸리지 않아요. before(밀리초) 뒤에 넣은 재료, 얼린 것, 뜯은 것, 남은 음식은 빼요.
   */
  function wrongDates(items, presets, before, beforeDish, late) {
    // late: 나중에 더한 재료 이름과 그때. 그 전에 넣은 것은 처음 보는 재료(7일)로 적혔어요.
    var limit = function (it) { return late && late.names.indexOf(String(it.name).trim()) >= 0 ? late.before : before; };
    return (items || []).filter(function (it) {
      return it && isISODate(it.expiresAt) && it.location !== 'freezer' && !it.openedAt && it.source !== LEFTOVER && Number(it.addedAt) < (homeDish(it.name) ? beforeDish || 0 : limit(it));
    }).map(function (it) {
      var p = itemPreset(it.name, presets, it);
      if (!p || (p.dish && !homeDish(it.name))) return null;
      var from = isISODate(it.boughtAt) ? it.boughtAt : toISODate(new Date(Number(it.addedAt)));
      var span = daysBetween(from, it.expiresAt), base = findPreset(it.name, presets), olds = [];
      if (p.dish && base && base.days > p.days) olds.push(base.days);
      if (p.more) { olds.push(7); if (base) olds.push(base.days); }
      if (OLD_DAYS[normalize(it.name)]) olds.push(OLD_DAYS[normalize(it.name)]);
      if (span === p.days || olds.indexOf(span) < 0) return null;
      return { id: it.id, name: it.name, from: it.expiresAt, to: addDays(from, p.days), days: p.days, was: span };
    }).filter(Boolean);
  }

  /**
   * 예전에 말의 군더더기까지 이름으로 들어간 재료 찾기: '두부 식단에'·'배추 로 바꿔'·'두부 맞아' → 앞의 재료 이름만.
   * 아는 재료 이름 뒤에 정해 둔 군말이 '전부'일 때만 골라요('우유 저지방'·'두부 부침용'은 그대로). keep은 그대로 두기로 한 이름이에요.
   */
  var JUNK_TAIL = new RegExp('^(?:\\d+(?:\\.\\d+)? ?(?:개|모|봉|봉지|팩|병|통|마리|단|포기|장|캔)? ?)?(?:' +
    '(?:식단|메뉴|아침|점심|저녁)에|표시|스티커|가격|레시피|그냥|빨리|얼른|먼저|일단|여기에?|거기에?|저기에?|이거|그거|엄청|한가득|잘못|언제|어디서|빌려줬어|나눠|없으면 뭐|맛없어|' +
    '(?:맨 )?(?:위|아래|밑|안) ?(?:쪽|칸)에|(?:야채|채소|과일|신선|육류|고기) ?칸에|문 ?쪽에|서랍에|(?:통|밀폐 ?용기|비닐|지퍼백|봉지|그릇|반찬통|용기|락앤락)에|' +
    '(?:작은|큰|새)(?: 거| 것)?|(?:이)?인데|맞아|아니야|뿐이야|더해|로|(?:개수|수량) ?(?:로 ?)?(?:바꿔|고쳐)?|(?:개수|수량)? ?\\d* ?(?:개|봉지|팩)?(?:로|으로) ?(?:바꿔|고쳐|수정해|변경해)' +
    ')(?: ?\\d+ ?(?:개|모|봉|봉지|팩))?$');
  // 앞이나 뒤에 붙어 들어간 꾸밈말: '급하게 우유'·'우유 챙겨'·'까먹지 말고 딸기'·'맛 우유'(맛없어서 …)
  var JUNK_WORD = '(?:급하게|급히|서둘러|넉넉히|왕창|잔뜩|간만에|오랜만에|싸게|싸길래|싸서|세일(?:해서|하길래|하면)|할인해서|행사해서|남아서|떨어져서|배고파서|간식으로|야식으로|꼭|반드시|일단|이따가?|나중에|다음에|퇴근길에|출근길에|오는 ?길에|집에 ?(?:갈|올) ?때|마트 ?가면|(?:까먹지|잊지) ?말고|' +
    '(?:쿠팡|컬리|마켓컬리|네이버|온라인|인터넷|배달|택배)(?:으로|로|에서)|(?:시장|마트) ?가서|(?:엄마|아빠|남편|아내|동생|친구|언니|누나|오빠|형)(?:한테|에게)|서|맛)';
  var JUNK_HEAD = new RegExp('^(?:' + JUNK_WORD + ' )+$'), JUNK_END = new RegExp('^(?: ' + JUNK_WORD + '|(?: (?:챙겨|갖다|동네|듯|되는데|봐|있는지 ?봐|사|풀었어|왔더라|왔지|구매했음|득템했어|쟁여|(?:가져|챙겨|얻어) ?왔(?:어|다)|버렸(?:네|어)|버리고 ?말았어|폐기했어|끝냈어|없앴어|해치웠어)))+$');
  /**
   * 말로 넣은 이름에 재료 말고 다른 말이 섞였는지 짐작해요: '유난히 우유' → '우유'. 넣기 전에 이름을 다듬을 때 써요.
   * 원산지·손질·맛처럼 이름에 흔히 붙는 말은 그대로 둬요.
   */
  var NAME_WORD = /^(?:(?:외)?할머니|엄마|시골|집|국산|국내산|수입|외국산|유기농|무농약|친환경|냉동|냉장|생|생물|훈제|손질|저지방|무지방|무가당|무염|저염|햇|못난이|미니|꼬마|왕|그릭|플레인|서울|매일|남양|연세|빙그레|풀무원|오뚜기|비비고|매운|순한|달콤한|짭짤한|큰|작은|흰|하얀|검은|빨간|노란|초록|파란|남은|먹다|삶은|구운|찐|볶은|썬|채|다진|말린|데친|절인|익은|신|묵은|두꺼운|얇은|통|반|한돈|한우|프리미엄|옛날|수제|직접|[가-힣]+(?:용|산|맛|표|식|형|농장|마트|네)|제주|해남|강원도?|전라도|경상도|충청도|안동|영광|포항|성주|이천|횡성|의성|남해)$/;
  function nameHint(name, ctx) {
    var ws = String(name || '').trim().split(/\s+/);
    if (ws.length < 2 || ws.length > 5 || !ctx || WHOLE_CUT.test(ws.join(' ')) || knownFood(name, ctx) && !(ctx.items || []).some(function (i) { return normalize(i.name) === normalize(name); })) return '';
    var foods = ws.filter(function (w) { return knownFood(w, Object.assign({}, ctx, { items: [] })); });
    if (foods.length !== 1 || ws[0] !== foods[0] && ws[ws.length - 1] !== foods[0]) return '';
    return ws.every(function (w) { return w === foods[0] || /^\d/.test(w) || NAME_WORD.test(w); }) ? '' : foods[0];
  }

  /** 넣을 줄마다 재료 이름과 양만 남겨요: '유난히 초밥 2개' → '초밥 2개' */
  function plainLines(lines, ctx) {
    return (lines || []).map(function (l) {
      var m = /^(.*?)((?: \d+(?:\.\d+)? ?[가-힣a-zA-Z]{0,4}(?: 반)?| 반(?:의 ?반)?(?: ?(?:개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|덩이|판|줄|근|컵|박스|상자|망|대|알|장|쪽|kg|포대|묶음|조각))?)?)$/.exec(String(l).trim()), to = m && nameHint(m[1], ctx);
      return to ? to + m[2] : l;
    });
  }

  /**
   * 두 줄로 나뉜 같은 재료: 이름·냉장고·자리·단위가 같고 기한이 하루 안쪽으로 비슷한 것끼리 묶어요.
   * 뜯은 것과 안 뜯은 것, 메모가 다른 것, 기한이 다른 것은 일부러 나눈 것이라 두고, 예시와 진짜도 섞지 않아요.
   * → [{ ids, name, qtys, item(합친 모습) }]
   */
  function sameLots(items) {
    var groups = [];
    (items || []).forEach(function (it) {
      var fit = function (g) {
        var a = g[0], near = function (b) { return (!it.expiresAt && !b.expiresAt) || (it.expiresAt && b.expiresAt && Math.abs(daysBetween(it.expiresAt, b.expiresAt)) <= 1); };
        return normalize(a.name) === normalize(it.name) && a.unit === it.unit && a.location === it.location && (a.fridgeId || '') === (it.fridgeId || '') &&
          (a.openedAt || '') === (it.openedAt || '') && (a.source || '') === (it.source || '') && /^sample-/.test(a.id) === /^sample-/.test(it.id) &&
          g.every(function (b) { return near(b) && (!b.memo || !it.memo || b.memo === it.memo); });
      };
      var g = groups.filter(fit)[0];
      if (g) g.push(it); else groups.push([it]);
    });
    return groups.filter(function (g) { return g.length > 1; }).map(function (g) {
      // 두 기기에서 따로 합쳐도 같은 줄이 남게 늘 앞선 id를 남겨요
      g = g.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; });
      var step = {}; g.forEach(function (x) { step[x.id] = x.qty; });
      var steps = g.reduce(function (all, x) { return x.id === g[0].id ? (x.from || []) : all; }, []);
      var sum = g.reduce(function (n, x) { return n + (Number(x.qty) || 0); }, 0), first = function (k) { return g.map(function (x) { return x[k]; }).filter(Boolean).sort()[0] || ''; };
      var priced = g.every(function (x) { return Number(x.unitPrice) > 0; });
      return { ids: g.map(function (x) { return x.id; }), name: g[0].name, qtys: g.map(function (x) { return x.qty; }), item: Object.assign({}, g[0], {
        from: steps.concat([step]).slice(-5), qty: Math.round(sum * 100) / 100, expiresAt: first('expiresAt'), boughtAt: first('boughtAt'), memo: first('memo'),
        unitPrice: priced ? Math.round(g.reduce(function (n, x) { return n + x.unitPrice * x.qty; }, 0) / sum * 100) / 100 : (g.filter(function (x) { return Number(x.unitPrice) > 0; })[0] || {}).unitPrice || null
      }) };
    });
  }

  /** '같은 재료 합쳐 줘'·'이름 정리해 줘' → 정리 창을 열어요. 아니면 null */
  function tidyAsk(text) {
    var t = String(text).trim().replace(/[.!~]+$/, '');
    if (/^(?:(?:냉장고에 )?(?:같은|똑같은|겹치는|겹친|중복된?|두 ?줄로 ?(?:된|나온)|두 ?번 ?들어간) ?(?:재료|거|것|이름)?(?:들)?(?:을|를|은|는)?|중복) ?(?:좀 |다 )?(?:합쳐|합치기|정리해|하나로 ?(?:해|합쳐|만들어))(?: ?(?:줘|주세요|줄래))?$/.test(t)) return { intent: 'same-lots', names: [], text: text };
    if (/^(?:(?:이상한|재료) )?이름(?:들)?(?:을|를)? ?(?:좀 |다 )?(?:정리|다듬기|정돈)(?:해)?(?: ?(?:줘|주세요|줄래))?$/.test(t)) return { intent: 'name-tidy', names: [], text: text };
    return null;
  }

  function wrongNames(list, presets, more, keep) {
    var known = function (w) { return (presets || []).some(function (p) { return p.name === w || (p.aliases || []).indexOf(w) >= 0; }) || !!(more && moreFood(w, more, true)); };
    return (list || []).map(function (it) {
      var name = String(it && it.name || '').trim().replace(/\s+/g, ' ');
      if (!name || (keep || []).indexOf(name) >= 0 || known(name)) return null;
      var m = /^(\S+) (.+)$/.exec(name);
      // 장보기에 남던 말: '오이 딱'·'오이 5개나 겠어'·'오이 3개 장 볼 때'
      if (m && known(m[1]) && /^(?:딱(?: \d+ ?[가-힣]{1,2})?|\d+ ?[가-힣]{1,2}나(?: 겠어| 장 볼 때)?|\d+ ?[가-힣]{1,2} (?:겠어|장 볼 때)|하나씩(?: 겠어)?|겠어|장 볼 때|\d+ ?[가-힣]{1,2} ?(?:등록해|생겼어|집어|주문한))$/.test(m[2])) return { id: it.id, from: name, to: m[1] };
      if (m && known(m[1]) && JUNK_TAIL.test(m[2])) return { id: it.id, from: name, to: m[1] };
      // 낱말마다 재료인지 보고, 앞뒤가 모두 꾸밈말일 때만 골라요
      var ws = name.split(' '), hit = null;
      if (ws.length > 1) ws.forEach(function (w, i) {
        if (hit || !known(w)) return;
        var before = ws.slice(0, i).join(' '), after = ws.slice(i + 1).join(' ');
        if ((!before || JUNK_HEAD.test(before + ' ')) && (!after || JUNK_END.test(' ' + after))) hit = w;
      });
      return hit ? { id: it.id, from: name, to: hit } : null;
    }).filter(Boolean);
  }

  /** 보관 위치에 맞는 보관 일수. 냉동은 최소 30일로 봅니다. '냉동 딸기'처럼 얼려 파는 과일·채소는 180일(집에서 얼린 건 30일). */
  function presetShelfDays(preset, location, title) {
    if (location === 'freezer' && title && /^(과일|채소)$/.test(preset.category) && /냉동\s*(?!실[에로 ]|고[에로 ]|에|했|해|시[켰키]|칸|보관)[가-힣]/.test(title)) return Math.max(preset.days, 180);
    if (location === 'freezer' && preset.location !== 'freezer') return Math.max(preset.days, 30);
    return preset.days;
  }

  /** 입력 중인 이름으로 추천 목록을 만듭니다. 앞글자가 같은 것이 먼저 옵니다. */
  function searchPresets(query, presets, limit) {
    var q = normalize(query);
    if (!q) return [];
    var scored = [];
    presets.forEach(function (p) {
      var best = -1;
      presetKeys(p).forEach(function (k) {
        if (k === q) best = 3;
        else if (k.indexOf(q) === 0) best = Math.max(best, 2);
        else if (k.indexOf(q) > 0) best = Math.max(best, 1);
        else if (q.indexOf(k) >= 0 && k.length >= 2) best = Math.max(best, 0);
      });
      if (best >= 0) scored.push({ p: p, s: best });
    });
    scored.sort(function (a, b) { return b.s - a.s || a.p.name.length - b.p.name.length; });
    return scored.slice(0, limit || 6).map(function (x) { return x.p; });
  }

  /* ---------- 목록 ---------- */

  function filterItems(items, opts, today, soonDays) {
    opts = opts || {};
    var q = normalize(opts.query);
    return items.filter(function (it) {
      if (opts.location && opts.location !== 'all' && it.location !== opts.location) return false;
      if (opts.category && opts.category !== 'all' && it.category !== opts.category) return false;
      if (q && !textMatches(it.name, q) && !textMatches(it.memo, q)) return false;
      if (opts.status && opts.status !== 'all') {
        var f = freshness(daysLeft(it, today), soonDays);
        if (opts.status === 'expired' && f !== 'expired') return false;
        if (opts.status === 'attention' && f !== 'today' && f !== 'soon') return false;
      }
      return true;
    });
  }

  function byName(a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); }

  /** mode: 'expiry'(임박순) | 'recent'(최근 넣은 순) | 'name'(이름순) */
  function sortItems(items, mode, today) {
    var list = items.slice();
    if (mode === 'name') return list.sort(byName);
    if (mode === 'recent') return list.sort(function (a, b) { return (b.addedAt || 0) - (a.addedAt || 0) || byName(a, b); });
    // 오래 둔 순: 산 날(없으면 넣은 때)이 이른 것부터
    if (mode === 'oldest') return list.sort(function (a, b) {
      var ka = a.boughtAt || (a.addedAt ? new Date(a.addedAt).toISOString().slice(0, 10) : '9999');
      var kb = b.boughtAt || (b.addedAt ? new Date(b.addedAt).toISOString().slice(0, 10) : '9999');
      return ka < kb ? -1 : ka > kb ? 1 : byName(a, b);
    });
    // 여유순: 기한이 많이 남은 것부터, 기한 없는 것은 맨 뒤
    if (mode === 'expiry-late') return list.sort(function (a, b) {
      var la = daysLeft(a, today), lb = daysLeft(b, today);
      if (la === null && lb === null) return byName(a, b);
      if (la === null) return 1;
      if (lb === null) return -1;
      return lb - la || byName(a, b);
    });
    // 종류별: 종류 이름순으로 모으고, 같은 종류 안에서는 임박순
    if (mode === 'category') return sortItems(list, 'expiry', today).sort(function (a, b) {
      return String(a.category || '기타').localeCompare(String(b.category || '기타'), 'ko');
    });
    return list.sort(function (a, b) {
      var la = daysLeft(a, today);
      var lb = daysLeft(b, today);
      if (la === null && lb === null) return byName(a, b);
      if (la === null) return 1;
      if (lb === null) return -1;
      return la - lb || byName(a, b);
    });
  }

  function summarize(items, today, soonDays) {
    var s = { total: items.length, expired: 0, today: 0, soon: 0, ok: 0, none: 0, byLocation: { fridge: 0, freezer: 0, pantry: 0 } };
    items.forEach(function (it) {
      s[freshness(daysLeft(it, today), soonDays)] += 1;
      if (s.byLocation[it.location] !== undefined) s.byLocation[it.location] += 1;
    });
    return s;
  }

  function isBulkUnit(unit) { return BULK_UNITS.indexOf(unit) >= 0; }
  /** 박스·망·포대처럼 요리 한 번에 다 쓰지 않는 큰 묶음 */
  function isBigPack(unit) { return /^(박스|상자|망|포대|자루)$/.test(unit || ''); }

  function round2(n) { return Math.round(n * 100) / 100; }

  /** 한 단위 사용. 다 쓰면 finished:true */
  // '계란 3개 남으면 알려줘'로 정한 개수(alerts: { 재료 이름: 개수 }) 아래로 이번에 처음 내려갔으면 그 개수, 아니면 0.
  function lowAlertHit(item, newQty, alerts, synonyms) {
    if (!item || !alerts) return 0;
    var th = Number(alerts[canonical(item.name, synonyms)]);
    return th > 0 && Number(newQty) <= th && Number(item.qty) > th ? th : 0;
  }

  // 개수 알림 이하로 남은 재료(같은 재료는 합쳐서 셈). skip(name)이 true면 뺍니다(예: 이미 장보기에 있음).
  function lowStockList(items, alerts, synonyms, skip) {
    alerts = alerts || {};
    return Object.keys(alerts).map(function (k) {
      var its = (items || []).filter(function (x) { return canonical(x.name, synonyms) === k; });
      var qty = its.reduce(function (a, x) { return a + (Number(x.qty) || 0); }, 0);
      return { name: k, qty: qty, th: Number(alerts[k]), unit: its[0] ? its[0].unit : '' };
    }).filter(function (r) { return r.th > 0 && r.qty <= r.th && !(skip && skip(r.name)); });
  }

  function applyUse(item, amount) {
    var qty = round2((Number(item.qty) || 0) - amount);
    if (qty <= 0) return { item: null, finished: true };
    var next = {};
    Object.keys(item).forEach(function (k) { next[k] = item[k]; });
    next.qty = qty;
    return { item: next, finished: false };
  }

  /**
   * 요리 하나에 넣는 재료 양(고른 인분만큼). 만드는 법에 적힌 양 → 요리별 양 → 흔한 양 순서로 찾아요. 모르면 ''.
   * '0.5개'는 1인분이라고 1개로 올리지 않고 반 개로 둬요.
   */
  function dishAmount(recipe, ingredient, factor, data) {
    var a = stepAmount(recipe.steps, ingredient) || ((data.AMOUNT_DISH || {})[recipe.name] || {})[ingredient] || data.AMOUNT_2[ingredient] || '';
    var m = /^(\d*\.5)(개|모|팩|통)$/.exec(a);
    if (m) return Math.max(0.5, Math.round(Number(m[1]) * (factor || 1) * 2) / 2) + m[2];
    return scaleStepText(a, factor || 1);
  }

  /** 양을 읽기 쉽게: '약 0.25통' → '약 ¼통', '0.5컵' → '반 컵'. 보여 줄 때만 써요. */
  function amountText(text) {
    return String(text || '').replace(/(^|\s)0\.5\s*(?=컵|큰술|작은술|개|모|팩|통)/, '$1반 ').replace(/(^|\s)0\.25(?=\s*[가-힣])/, '$1¼').replace(/(^|\s)0\.75(?=\s*[가-힣])/, '$1¾');
  }

  /**
   * 장보기에 적을 양: 이 재료가 모자란 요리들이 쓰는 양을 더해요. uses: [{recipe, ingredient}]
   * 반 개·반 모씩은 팔지 않으니 개·모·팩은 올림해요. 단위가 섞여 더할 수 없거나 모르면 ''.
   */
  function shopAmount(name, uses, factor, data) {
    var sum = 0, unit = null;
    for (var i = 0; i < (uses || []).length; i++) {
      // 밥은 쌀로 사요
      var a = uses[i].ingredient === '밥' && name === '쌀' ? scaleStepText(data.AMOUNT_2['쌀'] || '', factor) : dishAmount(uses[i].recipe, uses[i].ingredient, factor, data);
      var m = /^(\d+(?:\.\d+)?)\s*(\S+)$/.exec(a);
      if (!m || (unit && unit !== m[2])) return '';
      unit = m[2]; sum += Number(m[1]) * (uses[i].part || 1);
    }
    if (!unit) return '';
    return (/^(개|모|팩)$/.test(unit) ? Math.ceil(sum - 0.01) : /^(g|ml)$/.test(unit) ? Math.ceil(sum / 10 - 0.01) * 10 : round2(sum)) + unit;
  }

  /**
   * 레시피의 양('4장'·'400ml')을 냉장고에 적힌 단위로 바꿔요. 식빵 1봉에서 '4장' → 0.5봉, 삼겹살 1kg에서 '200g' → 0.2.
   * 묶음(봉·팩·단…)은 어림값이라 4분의 1씩 맞춰요. 모르면 null.
   */
  function cookNeed(ingredient, need, item, packs, full) {
    var m = /^(\d+(?:\.\d+)?)\s*(\S+)$/.exec(String(need || '').trim()), unit = item.unit, qty = Number(item.qty) || 0;
    if (!m || !(qty > 0)) return null;
    var n = Number(m[1]), same = function (u) { return u === '봉지' ? '봉' : u; }, v = { g: 1, kg: 1000, ml: 1, L: 1000, '컵': 200 }, w = { g: 'g', kg: 'g', ml: 'v', L: 'v', '컵': 'v' };
    var out = null, pk = (packs || {})[ingredient];
    if (same(m[2]) === same(unit)) out = Math.round(n * 100) / 100;
    else if (w[m[2]] && w[m[2]] === w[unit]) out = Math.round(n * v[m[2]] / v[unit] * 100) / 100;
    else if (ingredient === '쌀' && m[2] === '컵' && w[unit] === 'g') out = Math.round(n * 160 / v[unit] * 100) / 100;
    else if (pk && (pk.unit === m[2] || (pk.unit === 'ml' && m[2] === '컵')) && /^(봉|봉지|팩|단|통|병|포기|송이|망|묶음|개)$/.test(unit)) out = Math.max(0.25, Math.round((pk.unit === m[2] ? n : n * 200) / pk.n * 4) / 4);
    // 큰 묶음은 어림으로 조금만: 한 망은 8개, 한 박스는 30개, 쌀 한 포대는 10kg쯤
    else if (isBigPack(unit) && (m[2] === '개' || ingredient === '쌀' && m[2] === '컵')) out = Math.max(0.1, Math.round((m[2] === '컵' ? n * 0.16 / 10 : n / (unit === '망' ? 8 : 30)) * 10) / 10);
    if (out === null || !(out > 0)) return null;
    return full ? out : Math.min(out, qty); // full: 냉장고에 있는 것보다 많아도 필요한 양 그대로
  }

  /**
   * '일부만' 고를 때의 눈금: 여러 개면 하나씩, 하나뿐이면 4분의 1씩, 무게·부피는 알맞은 눈금으로.
   * 반환: { step, start, max } — 나눌 게 없으면(4분의 1만 남음 등) null
   */
  function partSteps(qty, unit) {
    var q = round2(Number(qty) || 0), step, start;
    if (/^(g|ml)$/.test(unit)) { step = q >= 500 ? 100 : q >= 100 ? 50 : 10; start = Math.max(step, Math.round(q / 2 / step) * step); }
    else if (/^(kg|L)$/.test(unit)) { step = 0.1; start = Math.max(0.1, Math.round(q * 5) / 10); }
    else if (q <= 1) { step = 0.25; start = q > 0.5 ? 0.5 : 0.25; }
    else if (q < 2) { step = 0.5; start = 0.5; }
    else { step = 1; start = 1; }
    var n = Math.ceil(round2(q / step)) - 1;
    if (!(q > 0) || n < 1) return null;
    var max = round2(n * step);
    return { step: step, start: Math.min(round2(start), max), max: max };
  }

  /** 점검하며 개수를 맞출 때의 다음 값: 낱개는 1씩(1 아래는 반), 무게·부피는 알맞은 눈금으로. 더 줄일 수 없으면 null */
  function checkStep(qty, unit, dir) {
    var q = round2(Number(qty) || 0), to;
    if (/^(g|ml|그램|cc)$/.test(unit)) {
      var st = q > 500 || (q === 500 && dir > 0) ? 100 : q > 100 || (q === 100 && dir > 0) ? 50 : 10;
      to = dir > 0 ? Math.floor(q / st + 1e-9) * st + st : Math.ceil(q / st - 1e-9) * st - st;
    } else if (/^(kg|l|L)$/.test(unit)) to = q + dir * 0.1;
    else if (dir > 0) to = q < 1 ? 1 : Math.floor(q) + 1;
    else to = q > 1 ? Math.ceil(q) - 1 : q > 0.5 ? 0.5 : 0;
    to = round2(to);
    return to > 0 ? to : null;
  }

  function formatQty(qty, unit) {
    var n = round2(Number(qty) || 0);
    // '0.5봉'보다 '반 봉'이 읽기 쉬워요. g·ml 같은 무게·부피는 숫자 그대로.
    if (unit && !/^(g|kg|ml|l|L|그램|cc)$/.test(unit) && Math.round(n * 2) === n * 2 && n % 1 !== 0) {
      return n < 1 ? '반 ' + unit : Math.floor(n) + unit + ' 반';
    }
    // '0.25봉' → '4분의 1봉', '0.67팩' → '3분의 2팩', 아주 조금 남으면 '조금'
    if (unit && n > 0 && n < 1 && !/^(g|kg|ml|l|L|그램|cc)$/.test(unit)) {
      var part = { 0.25: '4분의 1', 0.75: '4분의 3', 0.33: '3분의 1', 0.34: '3분의 1', 0.66: '3분의 2', 0.67: '3분의 2' }[n];
      if (part) return part + unit;
      if (n < 0.2) return '조금';
    }
    // '133.33g' → '133g'
    if (n >= 10 && /^(g|ml)$/.test(unit || '')) n = Math.round(n);
    // '1500g'보다 '1.5kg'이 읽기 쉬워요. 딱 떨어지지 않는 양(1234g)은 그대로 둬요.
    if (n >= 1000 && n % 10 === 0 && /^(g|ml)$/.test(unit || '')) return round2(n / 1000) + (unit === 'g' ? 'kg' : 'L');
    return n + (unit || '');
  }

  /**
   * 넣은 재료를 알려 주는 말: '돼지고기 1.5kg을 냉장실에', '우유 2팩, 두부 1모를 냉장실에'
   * 넷까지는 양도 같이 말하고, 자리가 모두 같을 때만 자리를 붙여요. locs는 { fridge: '냉장실' } 같은 이름표
   */
  function addedText(list, locs) {
    var words = list.map(function (c) { return list.length > 4 || !(c.qty > 0) ? c.name : c.name + ' ' + formatQty(c.qty, c.unit); });
    var loc = list[0].location, same = locs && list.every(function (c) { return c.location === loc; });
    return words.join(', ') + josa(words[words.length - 1], '을', '를') + (same && locs[loc] ? ' ' + locs[loc] + '에' : '');
  }

  /* ---------- 레시피 ---------- */

  /**
   * 냉장고 재료로 만들 수 있는 요리를 찾습니다.
   * 유통기한이 지난 재료는 제외하고, 기한이 가까운 재료를 쓰는 요리를 위로 올립니다.
   */
  var LEFTOVER = '남은 음식';
  /** 요리에서 '없는 재료'로 셈했지만 실은 냉장고에 있고 기한이 지난 재료(가장 늦게 지난 것). 없으면 null */
  function expiredFor(ingredient, items, today, synonyms) {
    return (items || []).filter(function (it) { var l = daysLeft(it, today); return it.source !== LEFTOVER && l !== null && l < 0 && itemMatches(it.name, ingredient, synonyms); })
      .sort(function (a, b) { return daysLeft(b, today) - daysLeft(a, today); })[0] || null;
  }
  /** '바지락이 없고, 두부는 기한이 지났어요.' */
  function missingSay(missing, isExpired) {
    var old = missing.filter(isExpired), none = missing.filter(function (x) { return !isExpired(x); });
    var last = function (l, a, b) { return l.join(', ') + josa(l[l.length - 1], a, b); };
    if (!old.length) return none.length ? last(none, '이', '가') + ' 없어요.' : '';
    return (none.length ? last(none, '이', '가') + ' 없고, ' : '') + last(old, '은', '는') + ' 기한이 지났어요.';
  }
  /** 요리 옆에 짧게 적는 말. 기한이 지난 것은 없는 것과 나눠요. names면 이름으로('당근 없음 · 두부 기한 지남'), 아니면 수로('1개 없음 · 1개 지남'). 다 있으면 '' */
  function lackShort(missing, isExpired, names) {
    var old = missing.filter(isExpired), none = missing.filter(function (x) { return !isExpired(x); });
    var say = function (l) { return names ? l.slice(0, 3).join(', ') + (l.length > 3 ? ' 외 ' + (l.length - 3) + '개' : '') : l.length + '개'; };
    return (none.length ? [say(none) + ' 없음'] : []).concat(old.length ? [say(old) + (none.length && !names ? ' 지남' : ' 기한 지남')] : []).join(' · ');
  }
  function matchRecipes(recipes, items, today, soonDays, synonyms) {
    // 남은 음식(해 먹고 남긴 찌개 등)은 다른 요리의 재료로 치지 않습니다.
    var usable = items.filter(function (it) { var l = daysLeft(it, today); return it.source !== LEFTOVER && (l === null || l >= 0); });
    var out = [];
    // 쌀이 있으면 밥은 지어 먹으면 되니 '없는 재료'로 치지 않아요(쌀을 빼지도 않아요).
    var hasRice = usable.some(function (it) { return itemMatches(it.name, '쌀', synonyms); });
    recipes.forEach(function (r, index) {
      var have = [];
      var missing = [];
      var staple = 0;
      r.ingredients.forEach(function (ing) {
        var found = null;
        usable.forEach(function (it) {
          if (!itemMatches(it.name, ing, synonyms)) return;
          if (!found || (daysLeft(it, today) !== null && (daysLeft(found, today) === null || daysLeft(it, today) < daysLeft(found, today)))) found = it;
        });
        if (found) {
          var f = freshness(daysLeft(found, today), soonDays);
          have.push({ ingredient: ing, item: found, urgent: f === 'today' || f === 'soon' });
        } else if (ing === '밥' && hasRice) staple++;
        else missing.push(ing);
      });
      if (!have.length) return;
      var urgentCount = have.filter(function (h) { return h.urgent; }).length;
      var ratio = (have.length + staple) / r.ingredients.length;
      out.push({ recipe: r, index: index, have: have, missing: missing, urgentCount: urgentCount, ratio: ratio, score: urgentCount * 2 + ratio });
    });
    out.sort(function (a, b) { return b.score - a.score || a.missing.length - b.missing.length || a.recipe.name.localeCompare(b.recipe.name, 'ko'); });
    return out;
  }

  /* ---------- 일주일 식단 ---------- */

  /**
   * 식단을 짜는 동안 쓰는 재료 사본. 요리에 쓸 때마다 줄여서
   * 월요일에 쓴 두부를 수요일에 또 쓰는 식의 계산을 막습니다.
   */
  function clonePool(items) {
    return items.map(function (it) {
      var c = {};
      Object.keys(it).forEach(function (k) { c[k] = it[k]; });
      c.planUses = 0;
      return c;
    });
  }

  /** 요리 한 번에 쓰는 양: 낱개는 1개, g·ml처럼 무게로 잰 재료는 두 번 쓰면 끝난 것으로 봅니다. */
  /** useOf(요리, 재료 이름, 냉장고 재료)로 쓰는 양을 알면 그만큼, 모르면 한 단위씩 빼요.
   *  한 봉으로 모자라면 같은 재료의 다른 봉도 써요(when: 날짜와 비슷한말). 그래도 모자란 재료를 돌려줘요: [{ingredient, part(모자란 비율)}] */
  function consumePool(pool, have, recipe, useOf, when) {
    var seen = {}, short = [];
    have.forEach(function (h) {
      var id = h.item.id;
      if (seen[id]) return;
      seen[id] = true;
      for (var i = 0; i < pool.length; i++) {
        var p = pool[i];
        if (p.id !== id) continue;
        var full = useOf && recipe ? useOf(recipe, h.ingredient, p, true) : null;
        if (full > 0) {
          var rest = 1, take = function (x, want) {
            var n = Math.min(want * rest, Number(x.qty));
            rest -= n / want;
            x.qty = round2(Number(x.qty) - n);
            if (x.qty <= 0) pool.splice(pool.indexOf(x), 1);
          };
          take(p, full);
          pool.slice().forEach(function (x) {
            if (rest < 0.01 || !when || x === p || x.source === LEFTOVER || !itemMatches(x.name, h.ingredient, when.synonyms)) return;
            var l = daysLeft(x, when.date);
            if (l !== null && l < 0) return;
            var w = useOf(recipe, h.ingredient, x, true);
            if (w > 0) take(x, w); else rest = 0; // 양을 견줄 수 없으면 있는 걸로 쳐요
          });
          // 어림값이라 조금 모자란 건 넘어가고, 셋에 하나쯤은 모자랄 때만 알려요.
          if (rest > 0.3) short.push({ ingredient: h.ingredient, part: rest });
          return;
        }
        p.planUses += 1;
        var done = isBulkUnit(p.unit) ? p.planUses >= 2 : Number(p.qty) <= 1;
        if (isBigPack(p.unit)) return;
        if (done) pool.splice(i, 1);
        else if (!isBulkUnit(p.unit)) p.qty = round2(Number(p.qty) - 1);
        return;
      }
    });
    return short;
  }

  /** 그날 기준으로 기한이 가까운 재료를 많이 쓰고, 모자란 재료가 적을수록 높은 점수 */
  function planScore(m, date) {
    var s = 0;
    m.have.forEach(function (h) {
      var l = daysLeft(h.item, date);
      s += 1 + (l === null ? 0 : Math.max(0, 7 - l) * 0.6);
    });
    return s - m.missing.length * 1.2;
  }

  /** 그날 해 먹기 좋은 순서로 요리를 줄 세웁니다. exclude: 뺄 레시피 id */
  function rankForDay(recipes, pool, date, soonDays, synonyms, exclude, costOf, alike) {
    var ex = exclude || [];
    return matchRecipes(recipes.filter(function (r) { return ex.indexOf(r.id) < 0; }), pool, date, soonDays, synonyms)
      // 알뜰 모드(costOf): 더 사야 할 재료 값 2,000원마다 1점씩(최대 4점) 뒤로 보내 있는 재료로 되는 요리를 앞에 둬요.
      // score(그날 해 먹을 만한지)는 그대로 두고, 줄 세울 때만 값(최대 4점)을 깎아요. 그래서 빈 끼니가 생기지 않아요.
      .map(function (m) { var sc = planScore(m, date); return { match: m, score: sc, rank: sc - (costOf ? Math.min(4, costOf(m) / 2000) : 0) - (alike ? alike(m) : 0) }; })
      .sort(function (a, b) {
        return (b.score > 0) - (a.score > 0) || b.rank - a.rank || a.match.missing.length - b.match.missing.length || a.match.recipe.name.localeCompare(b.match.recipe.name, 'ko');
      });
  }

  /**
   * 식단표를 짭니다.
   * opts: { recipes, items, start, days, soonDays, synonyms,
   *         fixed: {날짜: 레시피 id 또는 null(비운 날)}, skip: {날짜: [뺄 레시피 id]} }
   * 반환: { days: [{date, recipeId}], unusedUrgent: [식단에 못 들어간 임박 재료] }
   */
  // 못 먹는 재료 묶음: 이름은 달라도 그 재료로 만든 것(밀가루 → 빵·면, 대두 → 두부·간장). 알레르기를 생각해 넉넉히 잡아요.
  var FISH = '생선|고등어|연어|참치|어묵|멸치|명란|갈치|조기|동태|명태|대구|가자미|장어|황태|북어|액젓';
  var SHELLFISH = '조개|바지락|홍합|굴|전복|가리비|꼬막|모시조개|재첩|굴소스';
  var CRUSTACEAN = '새우|꽃게|대게|홍게|게살|맛살|크래미|랍스터|가재';
  var NUTS = '견과|땅콩|아몬드|호두|잣|캐슈|피스타치오|피칸|마카다미아|헤이즐넛';
  var PORK = '돼지|삼겹|목살|앞다리|뒷다리|족발|햄|소시지|베이컨|만두|스팸';
  var AVOID_GROUPS = [
    [['밀가루', '밀', '글루텐'], '밀가루|부침가루|튀김가루|빵|파스타|스파게티|라면|국수|소면|우동|쫄면|냉면|수제비|만두|또띠아|어묵|카레가루|간장|된장|고추장|쌈장|굴소스|돈까스|시리얼|과자'],
    [['대두', '콩'], '콩|두부|두유|유부|된장|간장|고추장|쌈장|청국장|굴소스|낫토'],
    [['우유', '유제품', '유당'], '우유|버터|치즈|요거트|요구르트|크림|연유|분유|아이스크림'],
    [['계란', '달걀', '난류'], '계란|달걀|메추리알|마요'],
    [['게'], '꽃게|대게|홍게|게살|맛살|크래미'],
    [['갑각류'], CRUSTACEAN],
    [['조개', '조개류'], SHELLFISH],
    [['굴'], '굴소스'],
    [['생선', '생선류'], FISH],
    [['해산물', '해물', '어패류'], [FISH, SHELLFISH, CRUSTACEAN, '오징어|낙지|문어|주꾸미|명란'].join('|')],
    [['견과류', '견과'], NUTS],
    [['돼지고기', '돼지'], PORK],
    [['소고기', '쇠고기'], '소고기|쇠고기|한우|차돌|사골|갈비'],
    [['고기', '육류'], ['고기|닭|오리|한우|차돌|사골|갈비', PORK].join('|')],
    [['참깨', '깨'], '깨|참기름']
  ];
  // 한 글자 이름이 다른 재료 속에 들어 있는 경우: '파'는 양파가 아니고 '배'는 양배추가 아니에요.
  var AVOID_NOT = { '파': /양파|파스타|파프리카|파인애플|파슬리/, '김': /김치/, '배': /배추/, '감': /감자/, '게': /스파게티/, '무': /무화과|나무/, '밀': /밀크/ };

  function avoidGroup(na) {
    for (var i = 0; i < AVOID_GROUPS.length; i++) if (AVOID_GROUPS[i][0].indexOf(na) >= 0) return AVOID_GROUPS[i][1].split('|');
    return [];
  }

  /** 못 먹는 재료(알레르기·싫어하는 것)가 들어간 요리인지. 양념 이름도 봅니다. */
  function recipeAvoided(recipe, avoid, synonyms) {
    if (!recipe || !avoid || !avoid.length) return false;
    var names = (recipe.ingredients || []).concat(recipe.seasonings || []);
    return avoid.some(function (a) {
      var na = normalize(a);
      if (!na) return false;
      var group = avoidGroup(na), not = AVOID_NOT[na];
      return names.some(function (ing) {
        var ni = normalize(ing);
        if (group.some(function (g) { return ni.indexOf(g) >= 0; })) return true;
        if (not && not.test(ni)) return false;
        return itemMatches(ing, a, synonyms) || itemMatches(a, ing, synonyms) || ni.indexOf(na) >= 0;
      });
    });
  }

  function filterAvoided(recipes, avoid, synonyms) {
    if (!avoid || !avoid.length) return recipes;
    return recipes.filter(function (r) { return !recipeAvoided(r, avoid, synonyms); });
  }

  /**
   * 냉장고 점검 순서: 기한 지난 것 → 기한 가까운 것 → 기한 없는 것 중 오래 넣어 둔 것.
   * 실제 냉장고와 목록이 어긋나기 쉬운 것부터 물어봅니다.
   */
  function checkOrder(items, today) {
    return items.slice().sort(function (a, b) {
      var la = daysLeft(a, today), lb = daysLeft(b, today);
      var ka = la === null ? 9999 : la, kb = lb === null ? 9999 : lb;
      return ka - kb || (Number(a.addedAt) || 0) - (Number(b.addedAt) || 0) || a.name.localeCompare(b.name, 'ko');
    });
  }

  /** 마지막 점검(없으면 가장 오래 넣은 재료) 뒤로 7일이 지났고 재료가 5개 이상이면 점검할 때. */
  /**
   * 금방 상하는 음식인데 원재료의 긴 기한이 적힌 것(0.45.27 전에 넣은 간장게장 = 간장 365일).
   * 산 날부터 기한까지가 기본 재료의 긴 기한과 똑같을 때만 골라요. 직접 적은 날짜는 이렇게 딱 맞기 어려워요.
   */
  function longExpiry(items, presets, okIds) {
    var long = {};
    (presets || []).forEach(function (p) { if (p.days >= 90) long[p.days] = true; });
    return (items || []).filter(function (x) {
      if (x.location !== 'fridge' || !isISODate(x.expiresAt) || !isISODate(x.boughtAt) || (okIds || []).indexOf(x.id) >= 0) return false;
      if (!long[daysBetween(x.boughtAt, x.expiresAt)]) return false;
      var p = findPreset(x.name, presets);
      return !!p && p.days <= 10;
    }).map(function (x) { var d = findPreset(x.name, presets).days;
      return { item: x, from: daysBetween(x.boughtAt, x.expiresAt), days: d, expiresAt: addDays(x.boughtAt, d) };
    });
  }

  function checkDue(items, lastCheck, today) {
    if (!items || items.length < 5) return false;
    var since = isISODate(lastCheck) ? lastCheck : null;
    if (!since) {
      var oldest = Math.min.apply(null, items.map(function (it) { return Number(it.addedAt) || Date.now(); }));
      var d = new Date(oldest);
      since = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    return daysBetween(since, today) >= 7;
  }

  /**
   * 포장지 사진 글에서 유통기한(소비기한) 날짜를 찾습니다.
   * '2026.12.25', '26.12.25', '20261225', '12.25까지', '2026년 12월 25일' 등을 읽고,
   * 제조일보다 '유통·소비기한·까지·EXP' 가까이 있는 날짜를, 없으면 가장 늦은 날짜를 고릅니다.
   */
  function findExpiryDate(text, today) {
    // 숫자 옆 O는 0으로, 숫자 사이 쉼표·점·콜론은 점으로(옛 사파리도 읽게 뒤보기 정규식은 안 써요).
    var t = String(text || '').replace(/[oO](?=\d)/g, '0').replace(/(\d)[oO]/g, '$10').replace(/(\d)\s*[,·:]\s*(?=\d)/g, '$1.');
    var ty = Number(String(today).slice(0, 4));
    var lo = addDays(today, -60), hi = addDays(today, 365 * 3);
    var found = [];
    function push(y, m, d, idx, len) {
      if (y < 100) y += 2000;
      m = Number(m); d = Number(d);
      if (m < 1 || m > 12 || d < 1 || d > 31) return;
      var iso = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      if (!isISODate(iso) || iso < lo || iso > hi) return;
      var near = t.slice(Math.max(0, idx - 14), idx + len + 6);
      var score = 0;
      if (/유통|소비|기한|까지|exp|best|bb|use\s*by/i.test(near)) score += 3;
      if (/제조|생산|포장일|mfg|prod/i.test(near)) score -= 3;
      found.push({ iso: iso, score: score, idx: idx });
    }
    var m, re;
    re = /(20\d{2}|\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/g;
    while ((m = re.exec(t))) push(Number(m[1]), m[2], m[3], m.index, m[0].length);
    re = /(^|\D)(20\d{2})(\d{2})(\d{2})(?!\d)/g;
    while ((m = re.exec(t))) push(Number(m[2]), m[3], m[4], m.index + m[1].length, m[0].length - m[1].length);
    // 연도 없이 '12.25까지', '12월 25일까지'
    re = /(^|[^\d.])(\d{1,2})\s*[.월/]\s*(\d{1,2})\s*일?\s*까지/g;
    while ((m = re.exec(t))) {
      var y = ty;
      var cand = y + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0');
      if (isISODate(cand) && cand < addDays(today, -30)) y += 1;
      push(y, m[2], m[3], m.index + m[1].length, m[0].length - m[1].length);
    }
    if (!found.length) return null;
    found.sort(function (a, b) { return b.score - a.score || (a.iso < b.iso ? 1 : a.iso > b.iso ? -1 : 0); });
    return found[0].iso;
  }

  /* ---------- 식비 가계부 ---------- */

  function monthOf(date) { return String(date).slice(0, 7); }
  function lastDayOfMonth(month) {
    var p = month.split('-').map(Number);
    return month + '-' + pad(new Date(Date.UTC(p[0], p[1], 0)).getUTCDate());
  }
  /** 그 주 월요일 */
  function weekStart(date) {
    var p = date.split('-').map(Number);
    var dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
    return addDays(date, -((dow + 6) % 7));
  }
  /**
   * 지난달 같은 날까지 쓴 돈과 견줘요. 지난달 기록이 없으면 null.
   * {now, before, diff}  diff>0 이면 더 씀
   */
  function vsLastMonth(purchases, today) {
    var p = today.split('-').map(Number);
    var prev = p[1] === 1 ? (p[0] - 1) + '-12' : p[0] + '-' + pad(p[1] - 1);
    var prevEnd = lastDayOfMonth(prev);
    var cut = prev + '-' + pad(p[2]);
    if (cut > prevEnd) cut = prevEnd;
    var rows = spendRows(purchases);
    var had = rows.some(function (r) { return r.at.slice(0, 7) === prev; });
    if (!had) return null;
    var sum = function (from, to) { return rows.reduce(function (a, r) { return r.at >= from && r.at <= to ? a + r.price : a; }, 0); };
    var now = sum(today.slice(0, 7) + '-01', today);
    var before = sum(prev + '-01', cut);
    return { now: now, before: before, diff: now - before };
  }

  /**
   * 그림문자는 제 칸보다 크게 그려져 뒤 글자와 붙어 보여요. 화면에 그릴 HTML에서 그림문자 뒤 빈칸만 조금 넓은 칸으로 바꿔요.
   * 태그 안(속성 값)과 입력칸 글은 그대로 둬요.
   */
  var EMOJI_GAP = /(\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*) (?=\S)/gu;
  /** drawn: 그림문자가 실제로 그려지는 폭, box: 글자 줄에서 차지하는 폭(px), size: 글자 크기. 칸 밖으로 많이 나가면(애플 기기) 틈을 더 줘요. */
  function emojiGap(drawn, box, size) { return drawn > 0 && box > 0 && size > 0 && (drawn - box) / size > 0.2 ? '\u2002\u2005' : '\u2002'; }
  function airyEmoji(html, gap) {
    return String(html).replace(/<textarea[\s\S]*?<\/textarea>|>[^<]+/gi, function (part) { return part[0] === '<' ? part : part.replace(EMOJI_GAP, '$1' + (gap || '\u2002')); });
  }

  /** 달력 칸(월요일 시작, 주별 보기와 같게): 앞뒤 빈 칸은 '' */
  function monthGrid(month) {
    var first = month + '-01', last = lastDayOfMonth(month), out = [];
    for (var d = weekStart(first); d <= last || out.length % 7; d = addDays(d, 1)) out.push(d >= first && d <= last ? d : '');
    return out;
  }

  function spendRows(purchases) { return (purchases || []).filter(function (p) { return p && p.price > 0 && isISODate(p.at); }); }

  /**
   * 가계부 묶음. period: 'day' | 'week' | 'month'.
   * day: 그 달의 날짜별(최근 날 먼저) {date, total, rows}
   * week: 그 달에 걸친 주(월~일)별 {start, end, total}
   * month: 그 달까지 최근 6달 {month, total}
   */
  /** 주별 줄에 적을 날짜: 그달 것만 더하니 날짜도 그달 안으로(12.28~1.3 → 1.1~1.3). 아직 안 온 주는 빼요. */
  function weeksShown(weeks, month, today) {
    var first = month + '-01', last = lastDayOfMonth(month);
    return weeks.filter(function (w) { return w.total || w.start <= today; }).map(function (w) {
      return { start: w.start < first ? first : w.start, end: w.end > last ? last : w.end, total: w.total };
    });
  }

  function spendingBy(purchases, period, month) {
    var rows = spendRows(purchases);
    if (period === 'month') {
      var out = [];
      var p = month.split('-').map(Number);
      for (var i = 5; i >= 0; i--) {
        var d = new Date(Date.UTC(p[0], p[1] - 1 - i, 1));
        var m = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1);
        out.push({ month: m, total: rows.filter(function (r) { return monthOf(r.at) === m; }).reduce(function (a, r) { return a + r.price; }, 0) });
      }
      return out;
    }
    var inMonth = rows.filter(function (r) { return monthOf(r.at) === month; });
    if (period === 'week') {
      var first = month + '-01';
      var last = lastDayOfMonth(month);
      var weeks = [];
      for (var ws = weekStart(first); ws <= last; ws = addDays(ws, 7)) {
        var we = addDays(ws, 6);
        weeks.push({ start: ws, end: we, total: inMonth.filter(function (r) { return r.at >= ws && r.at <= we; }).reduce(function (a, r) { return a + r.price; }, 0) });
      }
      return weeks;
    }
    var byDay = {};
    inMonth.forEach(function (r) { (byDay[r.at] = byDay[r.at] || []).push(r); });
    return Object.keys(byDay).sort().reverse().map(function (date) {
      return { date: date, total: byDay[date].reduce(function (a, r) { return a + r.price; }, 0), rows: byDay[date] };
    });
  }

  /** 그 달 지출을 종류별로 묶어요. catOf(이름) → 종류 이름(모르면 null → '기타'). 큰 순서. */
  function spendingByCategory(purchases, month, catOf) {
    var by = {};
    spendRows(purchases).filter(function (r) { return monthOf(r.at) === month; }).forEach(function (r) {
      var c = (catOf && catOf(r)) || '기타';
      by[c] = (by[c] || 0) + r.price;
    });
    var total = Object.keys(by).reduce(function (a, k) { return a + by[k]; }, 0);
    return Object.keys(by).map(function (k) { return { category: k, total: by[k], share: total ? by[k] / total : 0 }; })
      .sort(function (a, b) { return b.total - a.total || a.category.localeCompare(b.category, 'ko'); });
  }

  /** 그 달 가계부를 표(CSV)로: 날짜,무엇,금액,어디서. 엑셀이 한글을 읽게 맨 앞에 BOM을 붙여요. */
  function ledgerCsv(purchases, month) {
    // 엑셀이 '=', '+', '-', '@'로 시작하는 글을 수식으로 실행하지 않게 앞에 '를 붙여요(숫자는 그대로).
    function cell(v) {
      v = String(v === null || v === undefined ? '' : v);
      if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
      return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    var rows = spendRows(purchases).filter(function (r) { return monthOf(r.at) === month; })
      .sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    var total = rows.reduce(function (a, r) { return a + r.price; }, 0);
    // 엑셀은 줄바꿈을 \r\n으로 읽는 게 가장 안전해요.
    var lines = ['날짜,무엇,금액,어디서'].concat(rows.map(function (r) { return [cell(r.at), cell(r.name), String(Number(r.price) || 0), cell(r.source || '')].join(','); }));
    lines.push(',합계,' + total + ',');
    return '\ufeff' + lines.join('\r\n') + '\r\n';
  }

  /** 한 달 식비 예산 상태: 쓴 돈, 남은 돈, 남은 날(오늘 포함), 하루에 쓸 수 있는 돈 */
  function budgetStatus(purchases, budget, today) {
    var month = monthOf(today);
    var spent = spendRows(purchases).filter(function (r) { return monthOf(r.at) === month; }).reduce(function (a, r) { return a + r.price; }, 0);
    var daysLeft = daysBetween(today, lastDayOfMonth(month)) + 1;
    var dayOfMonth = Number(today.slice(8, 10));
    var daysInMonth = Number(lastDayOfMonth(month).slice(8, 10));
    var left = budget - spent;
    // 지금 쓰는 속도로 가면 달말에 얼마일지
    var pace = dayOfMonth ? Math.round(spent / dayOfMonth * daysInMonth) : spent;
    return {
      budget: budget, spent: spent, left: left, daysLeft: daysLeft,
      perDay: left > 0 ? Math.floor(left / daysLeft / 100) * 100 : 0,
      pct: budget ? Math.min(999, Math.round(spent / budget * 100)) : 0,
      over: left < 0, pace: pace, tight: left <= 0 || pace > budget
    };
  }

  // 흔한 재료의 대략적인 값(원). 내 구매 기록이 있으면 그 평균을 먼저 써요.
  var PRICE_GUESS = {
    '대파': 2500, '양파': 1500, '감자': 1500, '당근': 1200, '애호박': 1500, '오이': 1000, '배추': 4000, '무': 2000, '양배추': 3000,
    '시금치': 2500, '콩나물': 1200, '숙주': 1500, '버섯': 2500, '팽이버섯': 1000, '표고버섯': 3500, '마늘': 3000, '고추': 1500,
    '파프리카': 1500, '브로콜리': 2500, '상추': 2500, '깻잎': 1500, '토마토': 4000, '두부': 1800, '계란': 6000, '우유': 3000,
    '치즈': 4000, '요거트': 3000, '버터': 5000, '돼지고기': 9000, '소고기': 15000, '닭고기': 8000, '베이컨': 5000, '햄': 4000,
    '소시지': 4000, '참치캔': 2500, '어묵': 3000, '김치': 8000, '만두': 7000, '떡': 3000, '라면': 4500, '국수': 3000,
    '밥': 1500, '쌀': 30000, '식빵': 3500, '고등어': 5000, '새우': 9000, '오징어': 7000, '사과': 5000, '바나나': 4000,
    '귤': 6000, '레몬': 1500, '김': 3000, '미역': 3000, '스팸': 5000, '맛살': 2500, '부침가루': 3000, '카레가루': 3000,
    '깍두기': 5000, '두유': 4000, '오트밀': 6000, '견과': 8000, '키위': 6000, '망고': 8000, '수박': 18000, '가지': 2000, '옥수수': 2000, '고구마': 5000, '단호박': 4000,
    '청경채': 2000, '부추': 2500, '쪽파': 3500, '미나리': 3000, '생강': 2500, '샐러드': 3500, '연근': 4000, '마늘쫑': 3500, '생크림': 5000,
    '딸기': 9000, '블루베리': 7000, '포도': 9000, '아보카도': 3000, '배': 8000, '복숭아': 10000, '참외': 9000, '체리': 10000, '오렌지': 7000, '자몽': 6000, '멜론': 9000,
    '오리고기': 13000, '훈제오리': 12000, '연어': 13000, '갈치': 10000, '조기': 10000, '굴': 7000, '바지락': 5000, '홍합': 5000, '낙지': 13000, '쭈꾸미': 11000, '명란': 9000, '멸치': 7000, '다시마': 4000,
    '유부': 3000, '묵': 3000, '돈까스': 8000, '우동': 4000, '냉면': 6000, '당면': 4000, '파스타면': 3000, '떡국떡': 4500, '또띠아': 4000, '밀가루': 2500, '시리얼': 6000,
    '고추장': 8000, '된장': 6000, '간장': 5000, '쌈장': 4000, '굴소스': 5000, '케첩': 3500, '마요네즈': 4500, '참기름': 8000, '들기름': 9000, '식용유': 5000, '올리브유': 10000, '고춧가루': 12000, '설탕': 3000, '소금': 2500, '후추': 4000, '식초': 2500, '꿀': 12000
  };
  // 한 글자 이름은 딱 그 이름일 때만('굴비'·'배즙'에 붙지 않게)
  var PRICE_EXACT = /^(?:배|굴|묵|꿀)$/;

  /** 재료 하나 값 짐작: 내 구매 평균 → 흔한 값 → null */
  function priceGuess(name, purchases, synonyms) {
    var n = normalize(name), key;
    var mine = paidFor(name, purchases, synonyms).slice(0, 6);
    if (mine.length) return Math.round(mine.reduce(function (a, r) { return a + r.price; }, 0) / mine.length / 100) * 100;
    if (PRICE_GUESS[name]) return PRICE_GUESS[name];
    key = Object.keys(PRICE_GUESS).filter(function (k) { return !PRICE_EXACT.test(k) && n.indexOf(normalize(k)) >= 0; }).sort(function (a, b) { return b.length - a.length; })[0];
    if (!key && synonyms) key = canonical(name, synonyms);  // 삼겹살은 돼지고기 값으로 어림해요
    return PRICE_GUESS[key] || null;
  }

  /** 가계부 이름에서 재료 하나: '삼겹살 장보기' → '삼겹살'. 여러 가지를 묶어 적은 줄('두부·계란 장보기')은 하나 값을 알 수 없어서 '' */
  function spendFood(name) {
    var t = String(name || '').replace(/ 장보기$/, '').trim();
    return /[·,]| 등$/.test(t) ? '' : t;
  }

  /**
   * 장보기 줄에 적을 지난번 값 {price, name}. 이름이 다른 종류면 name에 무엇이었는지('돼지고기' → '삼겹살').
   * 거꾸로 '순두부'에 두부 값을 보여 주지는 않아요. 다른 물건이라 견줄 수 없어요.
   */
  function lastPaid(name, purchases, synonyms) {
    var r = paidFor(name, purchases, synonyms)[0];
    if (!r) return null;
    if (normalize(r.name) === normalize(name)) return { price: r.price, name: '', at: r.at };
    return canonical(name, synonyms) === normalize(name) ? { price: r.price, name: r.name, at: r.at } : null;
  }

  /**
   * 지금 값을 지난번 값(없으면 흔한 값)과 견줘요. 1할 안쪽이면 비슷한 거예요.
   * {base, at, name, diff, verdict: 'dear'|'cheap'|'same'} 견줄 값이 없으면 null
   */
  function comparePrice(name, price, purchases, synonyms) {
    var l = lastPaid(name, purchases, synonyms), base = l ? l.price : priceGuess(name, [], synonyms);
    if (!base || !(price > 0)) return null;
    var diff = Math.round(price - base);
    return { base: base, at: l ? l.at : null, name: l ? l.name : '', diff: diff, verdict: Math.abs(diff) <= base * 0.1 ? 'same' : diff > 0 ? 'dear' : 'cheap' };
  }

  /** 이 재료를 산 기록, 최근 것부터. 같은 이름이 없으면 같은 종류(돼지고기 → 삼겹살)를 봐요. */
  /**
   * '두부 3모'는 한 모를 세 번 사는 값이에요. 적은 양이 보통 한 번 사는 것의 몇 배인지(적어도 1).
   * 고기처럼 무게로 재는 건 비율대로, 봉·팩·개는 올림해요. 한 번에 얼마나 사는지 모르면 1.
   */
  function buyTimes(name, qty, unit, data) {
    var key = canonical(name, data.SYNONYMS), pick = function (t) { return (t || {})[name] || (t || {})[key]; };
    var w = { g: [1, 'g'], '그램': [1, 'g'], kg: [1000, 'g'], ml: [1, 'ml'], L: [1000, 'ml'], l: [1000, 'ml'], '리터': [1000, 'ml'] }[unit];
    var set = pick(data.BUY_SET), pk = pick(data.PACK_SIZE), n = Number(qty);
    if (!(n > 0)) return 1;
    if (w) return pk && pk.unit === w[1] && !set ? Math.max(1, w[1] === 'g' ? round2(n * w[0] / pk.n) : Math.ceil(n * w[0] / pk.n - 0.01)) : 1;
    if (set && /^(개|알|구|봉|봉지|마리|송이|)$/.test(unit)) return Math.max(1, Math.ceil(n / set - 0.01));
    if (pk && pk.unit === unit) return Math.max(1, Math.ceil(n / pk.n - 0.01));
    return /^(개|모|팩|봉|봉지|통|단|병|캔|상자|박스|망|포기|송이|마리|묶음|세트|)$/.test(unit) ? Math.max(1, Math.ceil(n - 0.01)) : 1;
  }
  /** 장보기 한 줄을 사는 데 들 돈. 양은 이름('두부 3모')이나 qty('약 200g')에서 읽어요. 값을 모르면 null */
  function lineCost(name, qty, purchases, data) {
    var p = shopParts(name);
    if (p.qty === null && qty) p = Object.assign(shopParts('것 ' + String(qty).replace(/^약\s*/, '')), { name: p.name });
    var one = priceGuess(p.name, purchases, data.SYNONYMS);
    return one ? Math.round(one * (p.qty === null ? 1 : buyTimes(p.name, p.qty, p.unit, data)) / 100) * 100 : null;
  }
  /**
   * 냉장고 재료와 가계부 줄이 같은 구매인지. 이름과 산 날이 같고, 값을 낱개 값으로 나눈 양이 말이 될 때만 맞아요.
   * (남은 양보다 적거나 2.3개처럼 어중간하면 값을 따로 고친 재료라 건드리지 않아요)
   */
  function samePurchase(item, row) {
    if (!item || !row || !(item.unitPrice > 0) || !(row.price > 0) || !item.boughtAt || item.boughtAt !== row.at || normalize(item.name) !== normalize(row.name)) return false;
    var had = row.price / item.unitPrice, near = Math.max(0.02, had * 0.005);
    return had >= item.qty - near && Math.abs(had - Math.round(had * 2) / 2) <= near;
  }
  /** 가계부 값을 고치면 그때 산 재료의 낱개 값도 같은 비율로 고쳐요. → 고칠 재료 id와 새 낱개 값 */
  function repriceItems(items, row, price, purchases) {
    if (!row || !(price > 0) || price === row.price) return [];
    var hit = (items || []).filter(function (it) { return samePurchase(it, row); });
    // 같은 날 같은 값에 두 번 샀으면 하나만 고쳐요
    var twins = (purchases || []).filter(function (p) { return p.id !== row.id && p.at === row.at && p.price === row.price && normalize(p.name) === normalize(row.name); });
    return (twins.length ? hit.slice(0, 1) : hit).map(function (it) { return { id: it.id, unitPrice: it.unitPrice * price / row.price }; });
  }
  /** 재료의 낱개 값을 고치면 그때 적힌 가계부 줄의 값도 고쳐요. → { id, price } 또는 null */
  function repriceRow(purchases, item, unitPrice) {
    if (!item || !(unitPrice > 0)) return null;
    var row = (purchases || []).filter(function (p) { return samePurchase(item, p); })[0];
    var price = row ? Math.round(row.price * unitPrice / item.unitPrice) : 0;
    return row && price > 0 && price !== row.price ? { id: row.id, price: price } : null;
  }

  function paidFor(name, purchases, synonyms) {
    var n = normalize(name), k = synonyms ? canonical(name, synonyms) : n, hit = [], kin = [];
    (purchases || []).forEach(function (r, i) {
      if (!r || !(r.price > 0) || !isISODate(r.at)) return;
      var f = spendFood(r.name), one = { name: f, price: r.price, at: r.at, i: i };
      if (!f) return;
      if (normalize(f) === n) hit.push(one);
      else if (synonyms && !hit.length && canonical(f, synonyms) === k) kin.push(one);
    });
    if (!hit.length) hit = kin;
    return hit.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : b.i - a.i; });
  }

  /** '과일'·'국거리'처럼 넓은 말이면 그 묶음 이름을 돌려줘요(아니면 null) */
  function broadKey(name, data) {
    var n = String(name || '').replace(/\s+/g, ' ').trim();
    var k = (data.BROAD_ALIAS || {})[n] || n;
    return Object.prototype.hasOwnProperty.call(data.BROAD || {}, k) ? k : null;
  }

  /**
   * 넓은 말로 적은 줄에서 고를 것: 자주 산 것 → 제철 → 나머지 순서.
   * opts: { month(1~12), purchases, has(이름) → 'list'(장보기에 있음)·'home'(집에 있음)·'' }
   */
  function broadPicks(key, data, opts) {
    var o = opts || {}, bought = {};
    spendRows(o.purchases || []).forEach(function (r) { var n = normalize(r.name); bought[n] = (bought[n] || 0) + 1; });
    return ((data.BROAD || {})[key] || []).map(function (n, i) {
      var times = bought[normalize(n)] || 0, on = o.has ? o.has(n) : '';
      return { name: n, i: i, times: times, season: ((data.IN_SEASON || {})[n] || []).indexOf(o.month) >= 0, off: !!(data.IN_SEASON || {})[n], on: on || '', price: priceGuess(n, o.purchases || [], o.synonyms) };
    }).filter(function (x) { return x.on !== 'list'; }).sort(function (a, b) {
      return (a.on === 'home') - (b.on === 'home') || (b.times >= 2) - (a.times >= 2) || b.season - a.season || a.off - b.off || a.i - b.i;
    });
  }

  /** 요리에 더 사야 할 재료 값(모르는 재료는 3,000원으로 봐요). 쌀은 한 포대를 오래 먹어서 밥 한 끼 값으로 셈해요 */
  function missingCost(match, purchases, synonyms) {
    return (match.missing || []).reduce(function (a, name) { var g = /^(?:쌀|밥|현미|잡곡)$/.test(String(name).trim()) ? PRICE_GUESS['밥'] : priceGuess(name, purchases, synonyms); return a + (g === null ? 3000 : g); }, 0);
  }

  /**
   * 예산 안에서 살 재료 추천: 하나만 더 사면(또는 둘) 되는 요리를 많이 여는 재료를 값 대비로 고릅니다.
   * matches: matchRecipes 결과, have: 이미 장보기 목록에 있는지 확인하는 함수(이름) → true면 뺌
   * 반환: [{name, price, dishes:[요리 이름]}] (최대 limit개, 합계가 money를 넘지 않게)
   */
  function bestBuys(matches, purchases, money, limit, skip, synonyms) {
    var gain = {};
    matches.forEach(function (m) {
      if (!m.missing.length || m.missing.length > 2 || !m.have.length) return;
      m.missing.forEach(function (name) {
        if (skip && skip(name)) return;
        var g = gain[name] || (gain[name] = { name: name, score: 0, dishes: [] });
        g.score += m.missing.length === 1 ? 1 : 0.4;
        if (g.dishes.length < 3 && m.missing.length === 1) g.dishes.push(m.recipe.name);
      });
    });
    var list = Object.keys(gain).map(function (k) {
      var g = gain[k];
      var price = priceGuess(g.name, purchases, synonyms);
      g.price = price === null ? 3000 : price;
      g.guessed = price === null;
      g.value = g.score / Math.max(500, g.price);
      return g;
    }).filter(function (g) { return g.dishes.length; })
      .sort(function (a, b) { return b.value - a.value || b.score - a.score || a.name.localeCompare(b.name, 'ko'); });
    var out = [];
    var sum = 0;
    for (var i = 0; i < list.length && out.length < (limit || 5); i++) {
      if (money !== null && money !== undefined && sum + list[i].price > money) continue;
      out.push(list[i]);
      sum += list[i].price;
    }
    return out;
  }

  /** 마트를 도는 순서(입구 채소 → 정육 → 냉장 → 냉동 → 기타)대로 장보기 목록을 묶습니다. */
  var AISLE_ORDER = ['채소', '과일', '육류', '해산물', '달걀·두부', '유제품', '반찬·김치', '곡물·빵·면', '소스·양념', '간편식', '냉동식품', '간식', '음료', '기타'];
  function groupShopping(list, presets) {
    var groups = {};
    list.forEach(function (x) {
      var p = findPreset(x.name, presets);
      var cat = p && AISLE_ORDER.indexOf(p.category) >= 0 ? p.category : '기타';
      (groups[cat] = groups[cat] || []).push(x);
    });
    return AISLE_ORDER.filter(function (c) { return groups[c]; }).map(function (c) { return { category: c, items: groups[c] }; });
  }

  /** 끼니: 아침·점심·저녁. 저녁은 예전 식단과 맞도록 날짜만으로 구분합니다. */
  var MEALS = ['breakfast', 'lunch', 'dinner'];
  var MEAL_LABEL = { breakfast: '아침', lunch: '점심', dinner: '저녁' };
  // 아침·점심은 빨리 만드는 요리를 고릅니다(없으면 아무 요리나).
  var MEAL_MAX_MINUTES = { breakfast: 15, lunch: 25 };
  function slotKey(date, meal) { return !meal || meal === 'dinner' ? date : date + '|' + meal; }
  function normalizeMeals(list) {
    var out = MEALS.filter(function (m) { return Array.isArray(list) && list.indexOf(m) >= 0; });
    return out.length ? out : ['dinner'];
  }

  // 간식으로 먹는 요리는 점심·저녁 자리에 넣지 않아요(가벼운 것은 아침엔 괜찮아요).
  function fitsMeal(recipe, meal) {
    var n = recipe.name || '';
    if (/화채|맛탕|감자튀김/.test(n)) return false;
    if (meal === 'dinner' && /토스트|샌드위치|오트밀/.test(n)) return false;
    return meal === 'breakfast' || !/스무디|라떼|요거트|쉐이크|러스크|군고구마|푸딩/.test(n);
  }
  function isSnack(recipe) { return /화채|맛탕|감자튀김|러스크|군고구마|푸딩|스무디|라떼|요거트|쉐이크|토스트|샌드위치|떡볶이|콘치즈|단호박찜|옥수수전/.test(recipe.name || ''); }

  /** '저녁 뭐 먹지'에서 끼니. 말하지 않았으면 지금 시각으로(3시부터 저녁, 11시부터 점심). 반환: 'breakfast'|'lunch'|'dinner'|'snack' */
  function mealAsked(text, hour) {
    var t = String(text || '');
    return /간식|주전부리|입이 ?심심/.test(t) ? 'snack' : /아침|아점|브런치/.test(t) ? 'breakfast' : /점심/.test(t) ? 'lunch' : /저녁/.test(t) ? 'dinner' :
      hour >= 15 || hour < 4 ? 'dinner' : hour >= 11 ? 'lunch' : 'breakfast';
  }
  /** 끼니에 맞는 요리만. 하나도 없으면 원래 목록 그대로 */
  function forMeal(matches, meal) {
    var ok = matches.filter(function (m) { return meal === 'snack' ? isSnack(m.recipe) : fitsMeal(m.recipe, meal); });
    return ok.length ? ok : matches;
  }

  /** 그 시각에 이미 지난 끼니: 아침은 11시, 점심은 15시부터. 저녁은 늦게도 먹으니 지나지 않아요. */
  function passedMeals(hour) {
    return hour >= 15 ? ['breakfast', 'lunch'] : hour >= 11 ? ['breakfast'] : [];
  }

  // 연달아 먹으면 물리는 비슷한 요리: 이름에 든 주재료와 요리 종류
  var DISH_MAIN = /된장|청국장|김치|감자|고구마|계란|달걀|두부|콩나물|버섯|참치|어묵|닭|돼지|제육|삼겹|소고기|불고기|오징어|새우|고등어|미역|카레|짜장|호박|가지|시금치|만두|떡/g;
  var DISH_FORM = [[/볶음밥|덮밥|비빔밥|주먹밥|김밥|리조또/, '밥'], [/찌개|전골|국$|탕$|국밥|짬뽕/, '국물'], [/국수|면$|파스타|스파게티|우동|칼국수|수제비/, '면'], [/부침|동그랑땡|[가-힣]전$/, '전'], [/죽$|스프|수프/, '죽'], [/토스트|샌드위치/, '빵']];
  /** 두 요리가 얼마나 비슷한지: 주재료가 같으면 2, 종류가 같으면 1 (둘 다면 3) */
  function dishAlike(a, b) {
    var tags = function (n) {
      n = String(n || '').replace(/\s/g, '');
      var form = DISH_FORM.filter(function (f) { return f[0].test(n); })[0];
      return { main: (n.match(DISH_MAIN) || []).map(function (w) { return { '달걀': '계란', '청국장': '된장', '제육': '돼지', '삼겹': '돼지', '불고기': '소고기' }[w] || w; }), form: form ? form[1] : '' };
    };
    var x = tags(a), y = tags(b);
    return (x.main.some(function (w) { return y.main.indexOf(w) >= 0; }) ? 2 : 0) + (x.form && x.form === y.form ? 1 : 0);
  }
  /** 앞에 있을수록 좋은 요리 목록에서 n개를 고르되, 찌개만 셋처럼 비슷한 것끼리 몰리지 않게 해요. 첫째는 그대로예요. 살 것이 더 많은 요리는 많이 밀려요. */
  function pickVaried(matches, n) {
    var out = [], rest = (matches || []).slice();
    while (out.length < n && rest.length) {
      var best = 0, low = Infinity;
      rest.forEach(function (m, i) {
        var c = out.reduce(function (s, o) { return s + dishAlike(m.recipe.name, o.recipe.name); }, 0) + (m.missing || []).length * 2 + i * 0.1;
        if (!out.length ? i === 0 : c < low) { low = c; best = i; }
      });
      out.push(rest.splice(best, 1)[0]);
    }
    return out;
  }
  /** 이름에 든 재료가 집에 없는 요리('애호박전'인데 애호박이 없음). 한 끼만 고를 때 되도록 권하지 않아요. */
  function lacksMain(m) {
    // '만둣국'의 만두, '순댓국'의 순대: 사이시옷을 떼고 견줘요
    var plain = function (x) { return normalize(x).replace(/[가-힣]/g, function (c) { var k = c.charCodeAt(0); return (k - 0xAC00) % 28 === 19 ? String.fromCharCode(k - 19) : c; }); };
    var dish = plain(m.recipe.name);
    return (m.missing || []).some(function (n) { var k = plain(n).slice(-2); return (k.length > 1 || k === '떡') && dish.indexOf(k) >= 0; }); // 냉동만두 → 만두, 애호박 → 호박
  }
  /** 가까운 끼니와 비슷할수록 큰 값. near: [{ name, sameDay }] */
  function alikeCost(name, near) {
    return near.reduce(function (s, p) { return s + dishAlike(name, p.name) * (p.sameDay ? 1.2 : 0.7); }, 0);
  }

  function planMeals(opts) {
    var pool = clonePool(opts.items);
    var used = [];
    var usedItems = {};
    var fixed = opts.fixed || {};
    var skip = opts.skip || {};
    var byId = {};
    opts.recipes.forEach(function (r) { byId[r.id] = r; });
    var out = [];
    var meals = normalizeMeals(opts.meals);
    var all = opts.pickFrom || opts.recipes, names = [];
    for (var d = 0; d < opts.days; d++) {
      var date = addDays(opts.start, d);
      for (var mi = 0; mi < meals.length; mi++) {
        var meal = meals[mi];
        var from = all.filter(function (r) { return fitsMeal(r, meal); });
        var key = slotKey(date, meal);
        // 오늘 이미 지난 끼니는 칸을 만들지 않아요(먹었거나 고정한 끼니는 그대로).
        if (d === 0 && (opts.passed || []).indexOf(meal) >= 0 && !Object.prototype.hasOwnProperty.call(fixed, key)) continue;
        var rid = null;
        var match = null;
        // 바로 앞 두 끼니와 비슷한 요리는 뒤로 미뤄요. 줄 세울 때만 깎아서 빈 끼니가 생기지는 않아요.
        var near = names.slice(-2).filter(function (x) { return x.name; }).map(function (x) { return { name: x.name, sameDay: x.date === date }; });
        // 앞 끼니에서 거의 다 쓴 재료가 또 드는 요리도 뒤로(감자전 다음 날 감자를 사서 감자볶음을 하지 않게)
        var lack = function (m) { return opts.useOf && m.have.length ? consumePool(clonePool(pool), m.have, m.recipe, opts.useOf, { date: date, synonyms: opts.synonyms }).length : 0; };
        var alike = function (m) { return alikeCost(m.recipe.name, near) + lack(m) * 2; };
        if (Object.prototype.hasOwnProperty.call(fixed, key)) {
          rid = fixed[key] && byId[fixed[key]] ? fixed[key] : null;
          if (rid) match = matchRecipes([byId[rid]], pool, date, opts.soonDays, opts.synonyms)[0] || null;
        } else {
          var ex = used.concat(skip[key] || []);
          var cap = MEAL_MAX_MINUTES[meal];
          var best = null;
          if (cap) best = rankForDay(from.filter(function (r) { return r.minutes <= cap; }), pool, date, opts.soonDays, opts.synonyms, ex, opts.costOf, alike)[0];
          if (!best || best.score <= 0) best = rankForDay(from, pool, date, opts.soonDays, opts.synonyms, ex, opts.costOf, alike)[0];
          if (best && best.score > 0) { rid = best.match.recipe.id; match = best.match; }
        }
        if (rid) used.push(rid);
        if (match) {
          match.have.forEach(function (h) { usedItems[h.item.id] = true; });
          consumePool(pool, match.have, match.recipe, opts.useOf, { date: date, synonyms: opts.synonyms });
        }
        out.push({ date: date, meal: meal, recipeId: rid });
        names.push({ date: date, name: rid ? byId[rid].name : '' });
      }
    }
    return { days: out, unusedUrgent: unusedUrgentItems(opts.items, usedItems, opts.start, opts.days, opts.soonDays) };
  }

  /**
   * 지금 재료로 못 채운 끼니를, 조금만 더 사면 되는 요리로 채워요. 한 번 산 재료는 다른 끼니에도 써요.
   * opts: { recipes, pickFrom, items, days(식단 칸), today, soonDays, synonyms, priceOf(이름), listed(이름)=장보기에 이미 있나,
   *         money=쓸 수 있는 돈(없으면 null), only=그 칸 하나만 }
   * 반환: { fills: [{index, recipeId}], buy: [새로 살 재료], cost, left: 못 채운 칸 수 }
   */
  function fillByShopping(opts) {
    var byId = {}, pool = clonePool(opts.items), used = [], buy = [], cost = 0, spent = 0, fills = [], left = 0, bought = {};
    opts.recipes.forEach(function (r) { byId[r.id] = r; });
    var key = function (n) { var k = canonical(n, opts.synonyms); return k === '밥' ? '쌀' : k; };
    var rice = opts.items.some(function (it) { return !(Number(it.qty) <= 0) && (key(it.name) === '쌀' || /즉석밥|햇반/.test(it.name)); });
    if (rice) bought['쌀'] = true;
    opts.days.forEach(function (d) { if (d.recipeId) used.push(d.recipeId); });
    // 이미 정한 끼니가 쓸 재료부터 빼 두고, 그 끼니 때문에 살 재료는 같이 써요.
    opts.days.forEach(function (d) {
      var r = d.recipeId && byId[d.recipeId];
      if (!r || d.done || d.date < opts.today) return;
      var m = matchRecipes([r], pool, d.date, opts.soonDays, opts.synonyms)[0];
      (m ? m.missing : r.ingredients).forEach(function (n) {
        if (!bought[key(n)] && !opts.listed(n)) spent += opts.priceOf(n);
        bought[key(n)] = true;
      });
      if (m) consumePool(pool, m.have, r, opts.useOf, { date: d.date, synonyms: opts.synonyms });
    });
    opts.days.forEach(function (d, i) {
      if (d.recipeId || d.label || d.done || d.date < opts.today || (d.locked && opts.only !== i)) return; // 일부러 비운 끼니는 그대로
      if (opts.only !== undefined && opts.only !== i) return;
      var cap = MEAL_MAX_MINUTES[d.meal], best = null;
      // 앞뒤 끼니(이번에 채운 것까지)와 비슷한 요리는 뒤로
      var near = [i - 2, i - 1, i + 1].map(function (k) {
        var o = opts.days[k], f = fills.filter(function (x) { return x.index === k; })[0], r = o && byId[f ? f.recipeId : o.recipeId];
        return r ? { name: r.name, sameDay: o.date === d.date } : null;
      }).filter(Boolean);
      matchRecipes(opts.pickFrom.filter(function (r) { return fitsMeal(r, d.meal || 'dinner') && used.indexOf(r.id) < 0 && (d.skip || []).indexOf(r.id) < 0; }), pool, d.date, opts.soonDays, opts.synonyms).forEach(function (m) {
        var fresh = m.missing.filter(function (n) { return !bought[key(n)] && !opts.listed(n); });
        var price = fresh.reduce(function (a, n) { return a + opts.priceOf(n); }, 0);
        if (opts.money !== null && opts.money !== undefined && price > 0 && spent + cost + price > opts.money) return;
        // 아침·점심은 빨리 되는 요리를 먼저, 그다음은 돈이 덜 들고 있는 재료를 많이 쓰는 요리
        var rank = price + (cap && m.recipe.minutes > cap ? 100000 : 0) - m.have.length * 300 - m.urgentCount * 1000 + alikeCost(m.recipe.name, near) * 700;
        if (!best || rank < best.rank) best = { m: m, fresh: fresh, price: price, rank: rank };
      });
      if (!best) { left++; return; }
      used.push(best.m.recipe.id);
      best.fresh.forEach(function (n) { if (!bought[key(n)]) buy.push(key(n) === '쌀' ? '쌀' : n); bought[key(n)] = true; });
      cost += best.price;
      consumePool(pool, best.m.have, best.m.recipe, opts.useOf, { date: d.date, synonyms: opts.synonyms });
      fills.push({ index: i, recipeId: best.m.recipe.id });
    });
    return { fills: fills, buy: buy, cost: cost, left: left };
  }

  /** 식단 기간 안에 기한이 끝나는데 어느 요리에도 안 쓰이는 재료 */
  function unusedUrgentItems(items, usedItems, start, days, soonDays) {
    var last = addDays(start, days - 1);
    return items.filter(function (it) {
      if (usedItems[it.id] || !isISODate(it.expiresAt)) return false;
      return it.expiresAt >= start && it.expiresAt <= last && daysBetween(start, it.expiresAt) <= soonDays;
    }).sort(function (a, b) { return a.expiresAt < b.expiresAt ? -1 : a.expiresAt > b.expiresAt ? 1 : 0; });
  }

  /**
   * 지금 냉장고로 식단을 따라가 봅니다. 날마다 쓸 재료와 모자란 재료를 계산합니다.
   * days: [{date, recipeId, done}] — 이미 해 먹은 날은 건너뜁니다.
   * 반환: { days: [{date, recipe, have, missing, urgentCount}], usedItems: {재료 id: true} }
   */
  function simulatePlan(recipes, items, days, soonDays, synonyms, useOf) {
    var pool = clonePool(items);
    var usedItems = {};
    var byId = {};
    recipes.forEach(function (r) { byId[r.id] = r; });
    var out = days.map(function (day) {
      var r = day.recipeId ? byId[day.recipeId] : null;
      if (!r || day.done) return { date: day.date, recipe: r || null, have: [], missing: [], urgentCount: 0 };
      var m = matchRecipes([r], pool, day.date, soonDays, synonyms)[0] || { have: [], missing: r.ingredients.slice(), urgentCount: 0 };
      m.have.forEach(function (h) { usedItems[h.item.id] = true; });
      var short = consumePool(pool, m.have, r, useOf, { date: day.date, synonyms: synonyms });
      return { date: day.date, recipe: r, have: m.have, missing: m.missing, short: short, urgentCount: m.urgentCount };
    });
    return { days: out, usedItems: usedItems };
  }

  /** 식단에서 모자란 재료를 모읍니다. [{name, dishes: [요리 이름]}] */
  /** 만드는 법에 '계란 3개'처럼 양이 적혀 있으면 그 양(2인분 기준)을 돌려줘요. 없으면 null. */
  function stepAmount(steps, ingredient) {
    var esc = String(ingredient).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var re = new RegExp('(^|[^가-힣])' + esc + '\\s*(\\d+(?:\\.\\d+)?|반|한|두|세|네)\\s*(개|g|kg|ml|컵|큰술|작은술|대|모|줌|장|쪽|봉지|팩|마리|공기|그릇|알|뿌리)');
    for (var i = 0; i < (steps || []).length; i++) {
      var m = String(steps[i]).match(re);
      if (m) return ({ '반': '0.5', '한': '1', '두': '2', '세': '3', '네': '4' }[m[2]] || m[2]) + m[3];
    }
    return null;
  }

  function planShopping(simulatedDays, synonyms, items) {
    var map = {};
    var order = [];
    // 쌀이 있으면 밥은 지어 먹으면 되니 장볼 거리에서 빼요(냉장고 수량은 건드리지 않아요).
    var hasRice = (items || []).some(function (it) { var c = canonical(it.name, synonyms); return (c === '쌀' || c === '즉석밥' || /즉석밥|햇반/.test(it.name)) && !(Number(it.qty) <= 0); });
    simulatedDays.forEach(function (d) {
      if (!d.recipe) return;
      // 아예 없는 재료, 그리고 있지만 양이 모자란 재료(part: 모자란 비율)
      d.missing.map(function (n) { return { ingredient: n, part: 1 }; }).concat(d.short || []).forEach(function (w) {
        var ing = w.ingredient, key = canonical(ing, synonyms), said = ing;
        if (hasRice && key === '밥') return;
        // 쌀도 없으면 '밥' 대신 사야 할 '쌀'로 보여 줘요.
        if (key === '밥') { key = '쌀'; ing = '쌀'; }
        if (!map[key]) { map[key] = { name: ing, dishes: [], uses: [] }; order.push(key); }
        map[key].uses.push({ recipe: d.recipe, ingredient: said, part: w.part });
        if (w.part === 1) map[key].none = true;
        if (map[key].dishes.indexOf(d.recipe.name) < 0) map[key].dishes.push(d.recipe.name);
      });
    });
    return order.map(function (k) { return map[k]; });
  }

  /**
   * 날마다 보낼 알림 내용. 그날 기준 오늘·내일까지인 재료와 그날 식단을 알려 줍니다.
   * 반환: [{date, title, body}] — 알릴 게 없는 날은 빠집니다.
   */
  function reminderPlan(items, planDays, recipesById, start, days, lowNames) {
    // lowNames: 개수 알림 이하로 남은 재료 — 앞의 이틀(오늘 시각이 지났을 때 내일) 알림에 덧붙여요.
    var lowTxt = (lowNames || []).length ? '🛒 곧 떨어져요: ' + lowNames.slice(0, 3).join(', ') + (lowNames.length > 3 ? ' 외 ' + (lowNames.length - 3) + '개' : '') : '';
    var out = [];
    for (var d = 0; d < days; d++) {
      var date = addDays(start, d);
      var due = items.filter(function (it) { var l = daysLeft(it, date); return l !== null && l >= 0 && l <= 1; })
        .sort(function (a, b) { return a.expiresAt < b.expiresAt ? -1 : a.expiresAt > b.expiresAt ? 1 : 0; });
      var day = (planDays || []).filter(function (x) { return x.date === date && x.recipeId && !x.done; })[0];
      var dish = day && recipesById[day.recipeId] ? recipesById[day.recipeId].name : '';
      var low = d < 2 ? lowTxt : '';
      if (!due.length && !dish && !low) continue;
      if (!due.length && !dish) { out.push({ date: date, title: '곧 떨어지는 재료 ' + lowNames.length + '개', body: low.replace('🛒 곧 떨어져요: ', '') + ' · 장보기에 담아 두세요' }); continue; }
      var names = due.slice(0, 4).map(function (it) { return it.name; }).join(', ') + (due.length > 4 ? ' 외 ' + (due.length - 4) + '개' : '');
      out.push({
        date: date,
        title: due.length ? '오늘·내일까지 먹을 재료 ' + due.length + '개' : '오늘 저녁: ' + dish,
        body: due.length ? names + (dish ? ' · 오늘 식단: ' + dish : '') : '식단대로 해 먹으면 재료를 알뜰하게 쓸 수 있어요.'
      });
      if (low) out[out.length - 1].body += ' · ' + low;
    }
    return out;
  }

  /* ---------- 기록 ---------- */

  /**
   * 한 해 돌아보기. data: { history, cooked, purchases }
   * 반환: { year, eaten, wasted, rate(버린 비율), cooked, topCooked[], topEaten[], spent, best:{month, rate}|null, months, title:{emoji, name, why} } 기록이 없으면 null
   */
  function yearReview(data, year) {
    var y = String(year), inY = function (d) { return typeof d === 'string' && d.slice(0, 4) === y; };
    var hist = (data.history || []).filter(function (h) { return inY(h.at); });
    var cooked = (data.cooked || []).filter(function (c) { return inY(c.at); });
    var buys = spendRows(data.purchases).filter(function (p) { return inY(p.at); });
    if (!hist.length && !cooked.length && !buys.length) return null;
    var top = function (rows) {
      var by = {};
      rows.forEach(function (r) { var k = 'n:' + r.name; by[k] = by[k] || { name: r.name, emoji: r.emoji || '', count: 0 }; by[k].count++; });
      return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name, 'ko'); }).slice(0, 3);
    };
    var eatenRows = hist.filter(function (h) { return h.action === 'consumed'; }), wasted = hist.filter(function (h) { return h.action === 'wasted'; }).length;
    var months = {}, best = null;
    hist.forEach(function (h) { var k = h.at.slice(5, 7), o = months[k] = months[k] || { n: 0, bad: 0 }; o.n++; var w = wasteWeight(h); o.bad += w; o.all = (o.all || 0) + (h.action === 'wasted' ? w : 1); });
    // 기록이 5건은 있는 달이 둘 이상일 때만 '가장 알뜰했던 달'을 뽑아요.
    var ok = Object.keys(months).filter(function (k) { return months[k].n >= 5; }).sort();
    if (ok.length >= 2) ok.forEach(function (k) { var r = months[k].bad / months[k].all; if (!best || r < best.rate) best = { month: Number(k), rate: r }; });
    var total = eatenRows.length + wasted, lost = hist.reduce(function (a, h) { return a + wasteWeight(h); }, 0), rate = total ? lost / (eatenRows.length + lost) : 0;
    var title = total >= 10 && !wasted ? { emoji: '👑', name: '버림 없는 냉장고 왕', why: '하나도 버리지 않았어요' }
      : cooked.length >= 100 ? { emoji: '👩‍🍳', name: '우리 집 셰프', why: '요리를 ' + cooked.length + '번이나 했어요' }
      : total >= 10 && rate <= 0.1 ? { emoji: '🌱', name: '알뜰 냉장고지기', why: '열에 아홉은 다 먹었어요' }
      : cooked.length >= 20 ? { emoji: '🍳', name: '집밥 단골', why: '집밥을 자주 해 먹었어요' }
      : total >= 10 && rate <= 0.25 ? { emoji: '😋', name: '야무진 먹보', why: '산 것을 거의 다 먹었어요' }
      : { emoji: '🐣', name: '새싹 냉장고지기', why: '기록을 시작한 것만으로도 잘했어요' };
    return { year: Number(year), eaten: eatenRows.length, wasted: wasted, rate: rate, cooked: cooked.length, topCooked: top(cooked), topEaten: top(eatenRows), spent: buys.reduce(function (a, p) { return a + p.price; }, 0), best: best, months: Object.keys(months).length, title: title };
  }

  /** 버린 비율에 넣을 몫: 통째로 버리면 1, 계란 8개 중 2개면 0.25. 몫을 적지 않던 예전 기록은 1. */
  function wasteWeight(h) {
    return h.action !== 'wasted' ? 0 : h.part > 0 && h.part < 1 ? h.part : 1;
  }

  /**
   * 장보기에 적은 재료가 집에 얼마나 있나. 기한이 지난 것과 남은 음식은 빼요. 없으면 null
   * 반환: { id: 기한이 가장 가까운 재료, text: '8개' | '400g·1팩', name: 이름이 다르면 그 이름 }
   */
  function atHome(name, items, today, synonyms) {
    var key = canonical(name, synonyms), sums = {}, order = [];
    if (!key) return null;
    var hits = (items || []).filter(function (it) {
      var l = daysLeft(it, today);
      return it.source !== LEFTOVER && Number(it.qty) > 0 && (l === null || l >= 0) && (canonical(it.name, synonyms) === key || normalize(it.name) === normalize(name));
    }).sort(function (a, b) { return (a.expiresAt || '9') < (b.expiresAt || '9') ? -1 : 1; });
    if (!hits.length) return null;
    // 똑같은 이름이 있으면 그것만, 없으면 가장 급한 것과 같은 이름만 세요(삼겹살을 적었는데 앞다리살만 있으면 이름도 알려 줘요).
    var same = function (n) { return hits.filter(function (it) { return normalize(it.name) === normalize(n); }); }, exact = same(name);
    var other = exact.length ? '' : hits[0].name;
    hits = exact.length ? exact : same(other);
    hits.forEach(function (it) { var u = it.unit || '개'; if (!(u in sums)) { sums[u] = 0; order.push(u); } sums[u] += Number(it.qty); });
    return { id: hits[0].id, text: order.map(function (u) { return formatQty(round2(sums[u]), u); }).join('·'), name: other };
  }

  /** 요즘(60일) 자주 버린 재료면 버린 번수, 아니면 0. 두 번 넘게 버렸고 다 먹은 적이 더 많지 않을 때만 */
  function oftenWasted(name, history, today, synonyms) {
    var key = canonical(name, synonyms), from = addDays(today, -60), bad = 0, ok = 0;
    if (!key) return 0;
    (history || []).forEach(function (h) {
      if (!h || typeof h.at !== 'string' || h.at.slice(0, 10) < from || h.at.slice(0, 10) > today || canonical(h.name || '', synonyms) !== key) return;
      if (h.action === 'wasted') bad++;
      else if (h.action === 'consumed') ok++;
    });
    return bad >= 2 && bad >= ok ? bad : 0;
  }

  /**
   * 잘못 적은 먹은·버린 기록 고치기. 기록을 빼야 하면 null.
   * 일부만 먹은 것은 원래 적지 않으니(양이 적힌 건 '버림'뿐), 일부 버린 기록을 '먹었어요'로 바꾸면 빼요.
   */
  function fixLog(entry, action, at, today) {
    if (!entry || action === 'none') return null;
    var out = Object.assign({}, entry);
    if (isISODate(at) && at <= today) out.at = at;
    if (typeof out.days === 'number' && out.at !== entry.at) { out.days += daysBetween(entry.at, out.at); if (out.days < 0) delete out.days; }
    if (action === entry.action) return out;
    if (action === 'consumed' && entry.amount) return null;
    out.action = action;
    if (action === 'wasted') { delete out.rescued; delete out.days; }
    return out;
  }

  /** 해 먹은 기록 고치기: rows = [{id, at, off}]. off면 빼고, 날짜는 오늘까지만 바꿔요. */
  function fixCooked(list, rows, today) {
    return (list || []).map(function (c) {
      var r = (rows || []).filter(function (x) { return x.id === c.id; })[0];
      if (!r) return c;
      if (r.off) return null;
      return isISODate(r.at) && r.at <= today && r.at !== c.at ? Object.assign({}, c, { at: r.at }) : c;
    }).filter(Boolean);
  }

  function monthlyStats(history, key) {
    var rows = history.filter(function (h) { return typeof h.at === 'string' && h.at.slice(0, 7) === key; });
    var consumed = rows.filter(function (h) { return h.action === 'consumed'; }).length;
    var wasted = rows.filter(function (h) { return h.action === 'wasted'; }).length;
    var counts = {};
    rows.forEach(function (h) {
      if (h.action !== 'wasted') return;
      counts[h.name] = counts[h.name] || { name: h.name, emoji: h.emoji || '', count: 0 };
      counts[h.name].count += 1;
    });
    var topWasted = Object.keys(counts).map(function (k) { return counts[k]; })
      .sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name, 'ko'); })
      .slice(0, 5);
    var total = consumed + wasted, lost = rows.reduce(function (a, h) { return a + wasteWeight(h); }, 0);
    return {
      rows: rows.slice().sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : (b.ts || 0) - (a.ts || 0); }),
      consumed: consumed,
      wasted: wasted,
      total: total,
      wasteRate: total ? lost / (consumed + lost) : 0,
      topWasted: topWasted
    };
  }

  /**
   * 그 달에 기한이 가까운(rescued) 재료를 버리지 않고 먹어서 아낀 돈.
   * 값은 기록된 값 → 내가 산 평균값 → 흔한 값 순서. 값을 모르면 셈에서 빼요.
   */
  function rescuedSavings(history, month, purchases, synonyms) {
    var amount = 0, count = 0;
    (history || []).forEach(function (h) {
      if (!h || h.action !== 'consumed' || !h.rescued || typeof h.at !== 'string' || h.at.slice(0, 7) !== month) return;
      count += 1;
      var v = h.price > 0 ? h.price : priceGuess(h.name, purchases, synonyms);
      if (v > 0) amount += v;
    });
    return { amount: Math.round(amount), count: count };
  }

  /* ---------- 음성 명령 ---------- */

  var SINO = { '영': 0, '공': 0, '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 };
  var SINO_UNIT = { '십': 10, '백': 100, '천': 1000 };

  /**
   * 말로 한 금액을 숫자로: '2만 3천원' → 23000, '만 오천 원' → 15000, '18,000원' → 18000.
   * 금액이 없으면 null.
   */
  function parseWon(text) {
    // '만들어', '만큼', '말이 만들' 같은 낱말의 '만'은 금액이 아니에요.
    var t = String(text || '').replace(/,/g, '').replace(/만(?=(들|드|든|큼|나|날|족|약|두|져|지|점|화|둥))/g, ' ');
    var m = t.match(/([0-9.]+|[영공일이삼사오육칠팔구십백천만]+)(?:[\s0-9.영공일이삼사오육칠팔구십백천만]*)(원|만|천)/);
    if (!m) return null;
    var start = t.indexOf(m[0]);
    var seg = t.slice(start).match(/^[\s0-9.영공일이삼사오육칠팔구십백천만]+/);
    if (!seg) return null;
    var s = seg[0].replace(/\s+/g, '');
    // '이천' 같은 말 앞의 '이'가 아닌 낱말('이거')을 피하려고, 숫자 낱말만 있는 묶음만 받아요.
    var total = 0, section = 0, num = null, seen = false;
    var i = 0;
    while (i < s.length) {
      var ch = s[i];
      if (/[0-9.]/.test(ch)) {
        var d = s.slice(i).match(/^[0-9.]+/)[0];
        num = parseFloat(d); i += d.length; seen = true; continue;
      }
      if (Object.prototype.hasOwnProperty.call(SINO, ch)) { num = SINO[ch]; seen = true; i++; continue; }
      if (SINO_UNIT[ch]) { section += (num === null ? 1 : num) * SINO_UNIT[ch]; num = null; seen = true; i++; continue; }
      if (ch === '만') { total += (section + (num === null ? (section ? 0 : 1) : num)) * 10000; section = 0; num = null; seen = true; i++; continue; }
      i++;
    }
    var v = Math.round(total + section + (num || 0));
    return seen && v > 0 ? v : null;
  }

  /** 말한 달: '11월에'·'지난달'·'지지난달'·'작년 3월' → { ym: '2026-11', label: '11월' }. 달 이야기가 아니면 null. */
  function voiceMonth(text, today) {
    var t = String(text || ''), y = Number(today.slice(0, 4)), mo = Number(today.slice(5, 7));
    var back = /(지지난|저저번|지저번)\s*달/.test(t) ? 2 : /(지난|저번)\s*달/.test(t) ? 1 : 0;
    if (back) { mo -= back; if (mo < 1) { mo += 12; y -= 1; } return { ym: y + '-' + pad(mo), label: back === 2 ? '지지난달' : '지난달' }; }
    var m = /(?:((?:20)?[0-9]{2})\s*년\s*|(작년|지난\s*해|올해)\s*)?(?:^|[^0-9])([0-9]{1,2})\s*월(?!\s*[0-9]+\s*일)/.exec(t);
    if (!m || Number(m[3]) < 1 || Number(m[3]) > 12) return null;
    var n = Number(m[3]), ty = m[1] ? 2000 + Number(m[1].slice(-2)) : m[2] && m[2] !== '올해' ? y - 1 : !m[2] && n > mo ? y - 1 : y;
    if (ty === y && n === mo) return null; // 이번 달은 예산까지 알려 주는 원래 답으로
    return { ym: ty + '-' + pad(n), label: (ty === y ? '' : ty === y - 1 ? '작년 ' : ty + '년 ') + n + '월' };
  }

  /**
   * 기간을 콕 집어 묻는 말: '지난달에 뭐 샀어'·'11월에 산 거'·'지난주에 뭐 해 먹었어'·'3일 안에 먹을 거 뭐야'.
   * → { intent, span: { from, to, label } }, 아니면 null. (어제·그제처럼 이미 아는 말은 원래 길로)
   */
  var ASK_TAIL = '\\s*(?:들)?\\s*(?:은|는|이|가|만|을|좀)?\\s*(?:다\\s*)?(?:(?:뭐|뭔|무엇|있|알려|보여|말해|몇|목록).*)?[?？.!~]*$';
  var PAST_RE = /^(내가\s*|우리\s*)?((?:이번|요번|지난|저번)\s*주|(?:이번|요번|지난|저번|지지난|저저번)\s*달|[0-9]{1,2}\s*일\s*전|(?:작년\s*|올해\s*|(?:20)?[0-9]{2}\s*년\s*)?[0-9]{1,2}\s*월(?!\s*[0-9]))\s*(?:에|에는|엔|에\s*내가)?\s+(.+)$/;
  var DUE_RE = new RegExp('^((?:[0-9]{1,2}\\s*일|하루|이틀|사흘|나흘|닷새|열흘|보름|(?:일|이|한|두|[12])\\s*주일?|한\\s*달)\\s*(?:안에?|이내에?|내에|내로)|(?:이번|다음)\\s*주\\s*(?:안에?|까지|중에?|에)|(?:이번\\s*|다음\\s*)?주말\\s*까지|(?:이번\\s*주\\s*|다음\\s*주\\s*)?[월화수목금토일]\\s*요일\\s*까지|(?:오늘|내일|모레|글피)\\s*까지|[0-9]{1,2}\\s*월\\s*[0-9]{1,2}\\s*일\\s*까지|(?:오늘|내일|모레)(?=\\s*(?:유통|기한|상|끝)))\\s*' +
    '(?:다\\s*|꼭\\s*|빨리\\s*)?(?:(?:유통\\s*)?기한\\s*(?:이|은)?\\s*)?(?:먹을|먹어야\\s*(?:할|하는|될|되는|돼는)|써야\\s*(?:할|하는|될|되는)|해치워야\\s*(?:할|하는|될|되는)|상하는|상할|끝나는|지나는|인)\\s*(?:거|것|게|재료)' + ASK_TAIL);
  function periodAsk(t, today) {
    var m = DUE_RE.exec(t), w, from, to;
    if (m) {
      w = m[1].replace(/\s+/g, ' ');
      var next = /다음/.test(w), sunday = addDays(weekStart(today), 6);
      if (/주(\s*(안|까지|중|에)|$)/.test(w) && /^(이번|다음)/.test(w)) { to = addDays(sunday, next ? 7 : 0); if (next && /에$/.test(w) && !/안에/.test(w)) from = addDays(sunday, 1); }
      else if (/^(하루|이틀|사흘|나흘|닷새|열흘|보름)/.test(w)) to = addDays(today, KO_DAYS[/^[가-힣]+/.exec(w)[0]]);
      else if (/^[0-9]+\s*일/.test(w)) to = addDays(today, parseInt(w, 10));
      else if (/^(일|이|한|두|[12])\s*주/.test(w)) to = addDays(today, /^(이|두|2)/.test(w) ? 14 : 7);
      else if (/^한\s*달/.test(w)) to = addMonths(today, 1);
      else to = parseSpokenDate(w, today);
      if (!to) return null;
      if (/^(오늘|내일|모레)$/.test(w)) from = to;
      return { intent: 'alerts', span: { from: from || null, to: to, label: w } };
    }
    m = PAST_RE.exec(t);
    if (!m) return null;
    var rest = m[3];
    var bought = /^(뭐|뭘|무엇을?)\s*(샀|사\s*왔)/.test(rest) || new RegExp('^(?:산|사\\s*온|장\\s*본)\\s*(?:거|것|재료)' + ASK_TAIL).test(rest);
    var ate = !bought && (/^(뭐|뭘|무엇을?)\s*(해\s*|만들어\s*)?(먹었|만들었|요리했)/.test(rest) || new RegExp('^(?:다\\s*|해\\s*)?먹은\\s*(?:거|것|재료|요리|음식)' + ASK_TAIL).test(rest));
    if (!bought && !ate) return null;
    w = m[2].replace(/\s+/g, ' ');
    var vm = voiceMonth(w, today), ws = weekStart(today);
    if (/일 ?전/.test(w)) { from = to = addDays(today, -parseInt(w, 10)); w = parseInt(w, 10) + '일 전'; }
    else if (/주$/.test(w)) { var last = /(지난|저번)/.test(w); from = last ? addDays(ws, -7) : ws; to = last ? addDays(ws, -1) : today; w = last ? '지난주' : '이번 주'; }
    else if (vm) { from = vm.ym + '-01'; to = lastDayOfMonth(vm.ym); w = vm.label; }
    else { from = today.slice(0, 8) + '01'; to = today; w = '이번 달'; }
    return { intent: bought ? 'bought-ask' : 'cook-ask', span: { from: from, to: to, label: w } };
  }

  /** 한글로 받아 적은 날짜를 숫자로: '일월 오일' → '1월 5일', '이천이십칠년' → '2027년', '이십일까지' → '20일까지'. */
  var HAN_DIGIT = { '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 };
  function hanNumber(w) { // 1~99
    var m = /^([이삼사오육칠팔구]?)(십)?([일이삼사오육칠팔구]?)$/.exec(w);
    if (!m || (!m[2] && m[1] && m[3])) return HAN_DIGIT[w] || 0;
    return m[2] ? (HAN_DIGIT[m[1]] || 1) * 10 + (HAN_DIGIT[m[3]] || 0) : HAN_DIGIT[w] || 0;
  }
  var HAN_MONTH = '(십\\s?[일이]|[일이삼사오육유칠팔구시십])\\s?월', HAN_DAY = '((?:[이삼]?\\s?십\\s?)?[일이삼사오육칠팔구]|[이삼]?\\s?십)\\s?일';
  var HAN_YEAR_RE = /(^|\s)이천\s?((?:[이삼]\s?)?십\s?[일이삼사오육칠팔구]?)\s?년/g;
  var HAN_MD_RE = new RegExp('(^|\\s)(?:' + HAN_MONTH + '|([0-9]{1,2})\\s?월)\\s*' + HAN_DAY + '(?![가-힣]*요일)', 'g');
  var HAN_M_RE = new RegExp('(^|\\s)' + HAN_MONTH + '(?=\\s*(?:말|초|중순|에|엔|식비|지출|어땠|요약|결산|보다|[0-9]{1,2}\\s*일))', 'g');
  var HAN_D_RE = new RegExp('(^|\\s)' + HAN_DAY + '(?=\\s*(?:뒤|후|남|까지|안에|정도|이?야|로|아침|점심|저녁|$))', 'g');
  function hangulDates(text) {
    var t = String(text || '');
    if (!/[일월년]/.test(t)) return t;
    var bare = function (w) { return hanNumber(w.replace(/\s/g, '')); };
    var month = function (w) { w = w.replace(/\s/g, ''); return w === '유' ? 6 : w === '시' ? 10 : hanNumber(w); };
    t = t.replace(HAN_YEAR_RE, function (m, a, y) { return a + (2000 + bare(y)) + '년'; })
      .replace(HAN_MD_RE, function (m, a, mo, moNum, d) {
        var dn = bare(d), mn = moNum ? Number(moNum) : month(mo);
        return dn < 1 || dn > 31 || mn < 1 || mn > 12 ? m : a + mn + '월 ' + dn + '일';
      })
      .replace(HAN_M_RE, function (m, a, mo) { return a + month(mo) + '월'; });
    var due = t.search(/기한|기간/);
    return t.replace(HAN_D_RE, function (m, a, d, at) {
      var rest = t.slice(at + m.length), dn = bare(d);
      // '오일'은 기름일 수도 있어서, 기한 이야기이거나 '오일 뒤'일 때만 날짜로 봐요
      var after = /^\s*(뒤|후)/.test(rest), told = due >= 0 && due < at;
      if (dn < 1 || dn > 31 || (dn === 5 && !after && !told) || (!told && /^\s*(이?야|로|정도|$)/.test(rest))) return m;
      return a + dn + '일';
    });
  }

  /**
   * 말로 한 날짜: '오늘', '내일', '모레', '글피', '3일 뒤', '사흘', '일주일', '12월 25일', '25일까지'.
   * 날짜가 없으면 null. (돌려주는 값은 YYYY-MM-DD)
   */
  var KO_DAYS = { '하루': 1, '이틀': 2, '사흘': 3, '나흘': 4, '닷새': 5, '엿새': 6, '이레': 7, '열흘': 10, '보름': 15 };
  /** 해를 말하지 않은 날짜의 해: 두 달 넘게 지났으면 내년, 새해 첫 달에 말한 '12월 30일'은 지난해(새로 샀거나 오래 두는 것은 올해 12월) */
  function nearYear(d, today, text) {
    var y = Number(d.slice(0, 4)), prev = (y - 1) + d.slice(4);
    if (d < addDays(today, -60)) return (y + 1) + d.slice(4);
    if (d > addDays(today, 300) && prev >= addDays(today, -31) && isISODate(prev) &&
      !/샀|사 ?왔|넣|캔|통조림|참치|햄|라면|고추장|된장|간장|쌈장|소금|설탕|식초|기름|꿀|잼|소스|케첩|마요|가루|냉동|만두|과자|커피|차(?=\s)/.test(text)) return prev;
    return d;
  }

  function parseSpokenDate(text, today) {
    var t = String(text || '');
    if (/오늘/.test(t)) return today;
    if (/내일/.test(t)) return addDays(today, 1);
    if (/모레/.test(t)) return addDays(today, 2);
    if (/글피/.test(t)) return addDays(today, 3);
    var m = t.match(/([0-9]{1,2})\s*월\s*([0-9]{1,2})\s*일/);
    if (m) {
      var y = Number(today.slice(0, 4));
      var d = y + '-' + pad(Number(m[1])) + '-' + pad(Number(m[2]));
      if (!isISODate(d)) return null;
      return nearYear(d, today, t);
    }
    m = t.match(/([0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(일|주|달)\s*(뒤|후|남|더|정도|있|가(?=\s|$)|간대|간다)/) || t.match(/(?:기한|기간)\s*(?:은|는|이)?\s*([0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(일|주|달)(?!\s*(까지|로|으로|에))/);
    if (m) {
      var n = /^[0-9]/.test(m[1]) ? Number(m[1]) : KO_NUM[m[1]];
      return m[2] === '달' ? addMonths(today, n) : addDays(today, m[2] === '일' ? n : n * 7);
    }
    m = t.match(/(일주일|하루|이틀|사흘|나흘|닷새|엿새|이레|열흘|보름|한\s*달)/);
    if (m && /(뒤|후|남|더|정도|까지|있|\s가(\s|$)|간대|간다|기한|기간)/.test(t)) return /한\s*달/.test(m[1]) ? addMonths(today, 1) : addDays(today, m[1] === '일주일' ? 7 : KO_DAYS[m[1]]);
    // '금요일까지'·'이번 주 토요일'·'다음 주 월요일': 주는 월요일부터 세요
    m = t.match(/(이번\s*주|다음\s*주|담\s*주)?\s*(월|화|수|목|금|토|일)\s*요일/);
    if (m) {
      var wi = '월화수목금토일'.indexOf(m[2]);
      var td = new Date(today + 'T00:00:00Z').getUTCDay(); // 0=일
      var monday = addDays(today, -((td + 6) % 7));
      var wd = addDays(monday, wi + (m[1] && /(다음|담)/.test(m[1]) ? 7 : 0));
      if (!m[1] && wd < today) wd = addDays(wd, 7);
      return wd;
    }
    // '이번 주까지'·'다음 주 안에' → 그 주 일요일
    m = t.match(/(이번|다음|담)\s*주\s*(까지|안|내|중)/);
    if (m) { var tdx = new Date(today + 'T00:00:00Z').getUTCDay(); return addDays(today, (7 - tdx) % 7 + (/(다음|담)/.test(m[1]) ? 7 : 0)); }
    // '12.30'·'12/30' → 12월 30일
    m = t.match(/(^|[^0-9])([0-9]{1,2})\s*[./]\s*([0-9]{1,2})(?![0-9])/);
    if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) {
      var y2 = Number(today.slice(0, 4));
      var d2 = y2 + '-' + pad(Number(m[2])) + '-' + pad(Number(m[3]));
      if (!isISODate(d2)) return null;
      return nearYear(d2, today, t);
    }
    // '다음 달 10일'
    m = t.match(/(다음|담)\s*달\s*([0-9]{1,2})\s*일/);
    if (m) { var nm2 = addDays(lastDayOfMonth(today.slice(0, 7)), 1); var c2 = nm2.slice(0, 8) + pad(Number(m[2])); return isISODate(c2) ? c2 : null; }
    // '주말'·'이번 주말'(토요일), '다음 주말'
    if (/주말/.test(t)) { var tdw = new Date(today + 'T00:00:00Z').getUTCDay(); var sat = addDays(today, tdw === 0 ? -1 : 6 - tdw); if (sat < today) sat = today; return /(다음|담)\s*주말/.test(t) ? addDays(sat, 7) : sat; }
    // '연말', '이달 말'·'월말'
    if (/연말/.test(t)) return today.slice(0, 4) + '-12-31';
    // '1월 말'·'1월 중순'·'다음 달 말'
    m = t.match(/([0-9]{1,2})\s*월\s*(말|중순|초)(?![가-힣]*요일)/) || t.match(/(다음|담)\s*달\s*(말|중순|초)/);
    if (m) {
      var mm = /^[0-9]/.test(m[1]) ? Number(m[1]) : 0, first;
      if (mm > 12) return null;
      if (mm) { first = today.slice(0, 5) + pad(mm) + '-01'; if (first < today.slice(0, 7) + '-01') first = (Number(today.slice(0, 4)) + 1) + first.slice(4); }
      else first = addDays(lastDayOfMonth(today.slice(0, 7)), 1);
      return m[2] === '말' ? lastDayOfMonth(first.slice(0, 7)) : first.slice(0, 8) + (m[2] === '초' ? '05' : '15');
    }
    if (/(이달|이번\s*달|월)\s*말/.test(t)) return lastDayOfMonth(today.slice(0, 7));
    // '크리스마스', '새해'·'신정'
    if (/크리스마스|성탄절/.test(t)) { var xm = today.slice(0, 4) + '-12-25'; return xm < today ? (Number(today.slice(0, 4)) + 1) + '-12-25' : xm; }
    m = t.match(/(설날|구정|추석|한가위)(?=\s*(까지|이야|이에요|예요|로|으로|$))/);
    if (m) { var lunar = (/설날|구정/.test(m[1]) ? SEOLLAL : CHUSEOK).filter(function (d) { return d >= today; })[0]; if (lunar) return lunar; }
    if (/새해|신정/.test(t)) return today.slice(5) === '01-01' ? today : (Number(today.slice(0, 4)) + 1) + '-01-01';
    m = t.match(/([0-9]{1,2})\s*일\s*(까지|로|으로)/);
    if (m) {
      var dd = Number(m[1]);
      var cand = today.slice(0, 8) + pad(dd);
      if (!isISODate(cand)) return null;
      if (cand < today) { var nm = addDays(lastDayOfMonth(today.slice(0, 7)), 1); cand = nm.slice(0, 8) + pad(dd); }
      return isISODate(cand) ? cand : null;
    }
    return null;
  }

  /**
   * 인분 조절: 만드는 법 글의 양(물 2컵, 된장 1큰술, 계란 3개)을 factor배로 바꿔요.
   * 시간(분)·불 세기·순서는 그대로 둬요.
   */
  var SCALE_UNIT = '(컵|큰술|작은술|숟가락|스푼|개|g|kg|ml|L|장|줌|쪽|모|봉지|팩|줄|알|덩이|공기|대|마리|캔|통|포기|인분|T|t)';
  function fmtAmount(n) {
    var r = n < 1 ? Math.round(n * 4) / 4 : Math.round(n * 2) / 2;
    if (r <= 0) r = 0.25;
    return String(r);
  }
  function scaleStepText(text, factor) {
    if (!factor || factor === 1) return String(text || '');
    var re = new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + SCALE_UNIT + '(?![a-zA-Z])', 'g');
    var out = String(text || '').replace(re, function (all, num, unit) {
      var n = Number(num) * factor;
      if (unit === 'g' || unit === 'ml') return String(Math.round(n / 10) * 10 || Math.round(n)) + unit;
      if (/^(개|장|알|봉지|팩|줄|쪽|덩이|공기|대|마리|캔|포기|인분)$/.test(unit)) return Math.max(1, Math.ceil(n - 0.01)) + unit;
      return fmtAmount(n) + unit;
    });
    // '고추장 2, 간장 1, 설탕 1큰술'처럼 단위가 뒤에 한 번만 붙은 양념 목록
    out = out.replace(/([가-힣]+)\s(\d+(?:\.\d+)?)(?=,\s*[가-힣]+\s\d)/g, function (all, name, num) { return name + ' ' + fmtAmount(Number(num) * factor); });
    return out;
  }

  // 늘 쓰는 말은 재료 이름으로 고쳐 듣지 않아요('있어' → 연어, '없이' → 오이, '모두' → 만두, '말고' → 망고).
  var PLAIN_WORD = /^(?:(?:있|없|먹|넣|읽|열|얻|묻|왔|갔|샀|했|됐|썼|봤|남|담|이)(?:어|고|지|기|이|나|는|던|을)(?:도|요|서|야)?|(?:말|사|치|붙이|쓰|가|하|되|두|보|주|적|잡|떼)(?:고|지|기|자|면|는)|와야|만든|만드는|만들|만들고|조금|조금만|개수|글자|모두|전부|일부|국산|고쳐|고칠|양이|정리|한두|열두|서너|가장|아이|자리|자기|가족|비었나|실수|실수로|생선|마는|오일|포대|표기|명령|이동|대표|상대|계산|신선한|신선도|불고기|김가루|꽃가루|사이트|쿠쿠|[소양등떡꽃왕쪽생]갈비|야채.|수[요유율]|수육은)$/;
  // 냉장고에 있는 다른 재료와 한 글자만 다른 진짜 먹을거리·물건. '우엉'을 우유로, '들기름'을 참기름으로 고쳐 듣지 않아요.
  var REAL_WORD = {};
  ('겨자 참나물 취나물 돌나물 건나물 비름나물 세발나물 방풍나물 샐러리 셀러리 사골 양고기 말고기 오리고기 염소고기 미원 연유 두유 다시다 참치회 참치액 꽁치캔 골뱅이캔 우엉 김장 기장 전복 들기름 콩기름 고추기름 사탕 소간 고수 ' +
    '빵가루 쌀가루 콩가루 찹쌀가루 수수 냉동감자 냉동만두 냉동피자 케이퍼 케이블 케이스 서대 칼국수 쌀국수 콩국수 메밀국수 막국수 배즙 생강 생수 탄산수 식혜 조청 물엿 매실 매실청 유자청 레몬청 ' +
    '소라 문어 대구 민어 병어 전어 장어 홍어 상어 북어 황태 명태 동태 생태 코다리 꼬막 가리비 홍시 곶감 단감 자두 앵두 살구 호두 녹두 대두 매생이 톳 근대 아욱 냉이 달래 두릅 쑥갓 비트 케일 바질 유과 약과 강정 젤리 쿠키 스콘 머핀')
    .split(' ').forEach(function (w) { REAL_WORD[w] = 1; });
  // '만드는 요리'의 '만드'는 만두가 아니에요
  REAL_WORD['만드'] = REAL_WORD['만들'] = 1;
  /** 이름과 한 글자만 다른 낱말을 찾아 바로잡아요. 돌려주는 값: {names, text} */
  function fuzzyNames(text, names, known) {
    var t = text, found = [];
    var toks = [];
    // '닭고기'처럼 이미 있는 재료 이름은 한 글자 다른 '불고기'로 고쳐 듣지 않아요.
    var knownSet = {}; (known || []).forEach(function (k) { knownSet[k] = 1; });
    // '고추가'처럼 조사를 떼면 아는 이름('고추')이 되는 낱말은 '고추장'으로 고쳐 듣지 않아요.
    t.split(/\s+/).forEach(function (w) { var st = w.replace(/(은|는|이|가|을|를|도|만|좀|랑|이랑|하고|으로|로)$/, ''); if (st !== w && knownSet[st]) knownSet[w] = 1; toks.push(w); if (st !== w) toks.push(st); });
    toks.forEach(function (w) {
      if (w.length < 2 || found.length >= 3 || knownSet[w] || REAL_WORD[w] || REAL_WORD[w.replace(/(은|는|이|가|을|를|도|만|랑|이랑|하고)$/, '')] || PLAIN_WORD.test(w)) return;
      // '감자탕'을 '감자전'으로, '배추전'을 '부추전'으로 고쳐 듣지 않아요.
      if (w.length >= 3 && (known || []).some(function (k) { return k.length >= 2 && w.indexOf(k) === 0 && (DISH_TAIL.test(w.slice(k.length)) || /^(?:빵|떡|면|버거|칩|즙|콘|캔|라떼)$/.test(w.slice(k.length))); })) return;
      (names || []).forEach(function (n) {
        if (found.indexOf(n) >= 0 || n.length !== w.length || n === w) return;
        var diff = 0, at = -1;
        for (var k = 0; k < n.length; k++) if (n[k] !== w[k]) { diff++; at = k; }
        if (diff !== 1) return;
        // 두 글자 이름은 틀린 글자의 첫소리가 같을 때만(우유↔우동 같은 엉뚱한 짝 막기)
        if (n.length === 2 && choseong(n[at]) !== choseong(w[at])) return;
        found.push(n);
        t = t.replace(w, n);
      });
    });
    return { names: found, text: t };
  }
  function choseong(ch) {
    var c = String(ch || '').charCodeAt(0) - 0xAC00;
    return c >= 0 && c < 11172 ? Math.floor(c / 588) : -1;
  }

  /**
   * 몇 개를 뜯었는지에 따라 나눠요: 스팸 2캔 중 1캔을 뜯으면 뜯은 1캔과 새것 1캔.
   * 하나뿐이거나 g·마리처럼 포장을 세는 단위가 아니면 null(통째로 뜯은 것으로).
   */
  function splitOpened(item, count) {
    var q = Number(item && item.qty), n = Math.max(1, Math.floor(Number(count) || 1));
    if (!item || item.openedAt || !(q > n) || q !== Math.floor(q)) return null;
    if (!/^(?:캔|팩|병|봉|봉지|모|통|박스|개)$/.test(item.unit || '') || (item.unit === '개' && item.category === '해산물')) return null;
    return { opened: n, rest: q - n };
  }
  /** '두 캔 뜯었어' → 2, '다 뜯었어' → 전부(qty), 개수가 없으면 1 */
  function openedCount(text, qty) {
    var t = String(text || ''), m = /(\d+|한|두|세|네|다섯|여섯|하나|둘|셋|넷) ?(?:캔|팩|병|봉지|봉|모|통|박스|개)?(?:을|를)? ?(?:뜯|열|땄|따|개봉|깠)/.exec(t);
    if (/(?:다|모두|전부) ?(?:뜯|열|땄|개봉|깠)/.test(t)) return qty;
    return m ? (/^\d/.test(m[1]) ? Number(m[1]) : KO_NUM[m[1]] || { '하나': 1, '둘': 2, '셋': 3, '넷': 4 }[m[1]] || 1) : 1;
  }
  /** 뜯고 나면 며칠 안에 먹는 게 좋은지(대략). 모르면 null — 기한을 바꾸지 않아요. */
  function openedDays(name) {
    var n = normalize(name);
    // 이름에 '굴'·'새우'·'치즈'가 들어 있어도 그 재료가 아니에요: 굴비, 새우만두, 새우젓, 치즈케이크
    if (/굴비|굴소스|만두$|교자$|깡$|칩$|과자$|젓$|젓갈$|튀김$|스틱$|볼$|구이오징어$|땅콩버터|피넛버터/.test(n)) return null;
    if (/버거$|김밥$|이유식/.test(n)) return 1;
    if (/케이크$/.test(n)) return 2;
    if (/훈제오리|오리훈제|리챔|런천미트|스팸|통조림|캔|동원참치|^참치$|^홀토마토$|^스위트콘$|^옥수수콘$|^콘옥수수$/.test(n)) return 2;
    if (/^(?:토마토|파스타|로제|크림)소스$/.test(n)) return 4;
    if (/우유|두유|산양유|오트밀크|코코넛밀크|생크림|휘핑|주스|요거트|요구르트|야쿠르트|요플레|떠먹는|어묵|오뎅/.test(n)) return 3;
    if (/두부|콩나물|숙주|회$|횟감|연어|조개|굴|새우/.test(n)) return 2;
    if (/햄|소시지|소세지|비엔나|베이컨|맛살|크래미|게살|슬라이스치즈|닭가슴살/.test(n)) return 4;
    // 물기 많은 생치즈는 단단한 치즈보다 훨씬 빨리 상해요
    if (/모짜렐라|리코타|부라타/.test(n)) return 5;
    if (/치즈|버터/.test(n)) return 14;
    return null;
  }

  // 통째로 두다가 잘라 쓰는 채소·과일: 자르고 나서 싸서 냉장하면 며칠 안에 먹는 게 좋은지(대략)
  var CUT_DAYS = { '아보카도': 1, '복숭아': 1, '사과': 2, '배': 2, '토마토': 2, '가지': 2, '감자': 2, '고구마': 2, '연근': 2, '애호박': 3, '오이': 3, '브로콜리': 3, '양상추': 3, '수박': 3, '멜론': 3, '참외': 3, '망고': 3, '키위': 3, '오렌지': 3, '자몽': 3, '파인애플': 3, '파프리카': 4, '단호박': 4, '양파': 5, '당근': 5, '무': 5, '양배추': 5, '배추': 5, '레몬': 5 };
  /** 잘라 쓰는 재료면 자른 뒤 두는 날수, 아니면 null(그런 재료는 '뜯었어요') */
  function cutDays(name) {
    var n = normalize(name).replace(/^(?:적|햇|청|백|홍|자색|미니|유기농|제주)(?=양파|양배추|감자|고구마|당근|오이|파프리카|단호박|무$)/, '').replace(/^주키니$/, '애호박').replace(/^알배추$/, '배추');
    return Object.prototype.hasOwnProperty.call(CUT_DAYS, n) ? CUT_DAYS[n] : null;
  }
  /** '수박 잘랐어'·'애호박 반 잘라 놨어' → 자른 날 적기. 갖고 있는, 잘라 쓰는 재료일 때만. */
  function cutSay(text, ctx) {
    var t = String(text || '').trim().replace(/[.!~\s]+$/, '');
    var m = /^(?:(?:오늘|방금|아까) )?(\S+?)(?:을|를|은|는)? (?:(?:(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(?:개|통|포기)|하나|반|반만|반으로|조금)(?:을|를|만)? )?(?:잘랐|갈랐|잘라 ?(?:놨|놓았|뒀|두었))(?:어|어요|다|음|습니다)$/.exec(t);
    var it = m && cutDays(m[1]) && (ctx.items || []).filter(function (x) { return normalize(x.name || x) === normalize(m[1]); })[0];
    return it ? { intent: 'opened', cut: true, count: m[2] ? Number(m[2]) || KO_NUM[m[2]] || 1 : 1, names: [it.name || it], text: text } : null;
  }

  /** 문장에 나온 이름들(긴 것 먼저, 겹치지 않게) */
  // '감자칩'의 감자, '딸기잼'의 딸기, '감자전분'의 감자전은 그 재료(요리)를 말한 게 아니에요.
  // 반찬·가공식품·요리도 같아요('사과즙'·'오이소박이'·'계란찜'). '찌개용'·'국거리'처럼 쓰임새를 말한 건 그 재료예요.
  var COMPOUND_TAIL = /^(만두|칩|깡|과자|쿠키|잼|주스|소스|전분|드레싱|식빵|빵|젤리|아이스크림)/;
  var DISH_TAIL = /^(장아찌|말랭이|소박이|장조림|조림|무침|볶음|튀김|찜|찌개|전골|탕(?!수)|국(?!물|산|내|거리)|죽(?!순)|즙|청(?!소|경|양)|샐러드|스파게티|파스타|케이크|파이|푸딩|스틱|맛탕|젓갈|젓(?!가락)|말이|생채|라페|나물|자반|부각|버거|갈비|국수|떡|콘|마요|쫑|된장국|된장찌개|채(?!소|썰|반)|전(?!부|체|에|날|혀))(?!용|거리)/;
  var DISH_LONG = /^(?!랑|이랑|하고|와|과|이|가|을|를|은|는|도|다|전부|한|두|세|네|반)[가-힣]{1,4}(국|탕|찌개|볶음|찜|조림|무침|전골|덮밥)$/;
  // 한 글자 재료('무'·'김'·'배')는 낱말 가운데에서 듣지 않아요: '오이무침'의 무, '새우튀김'의 김, '떡갈비'의 떡.
  var ONE_BEFORE = /(^|흰|남은|찬|햇|생|새|저|현미|잡곡)$/, ONE_AFTER = /^($|[^가-힣]|이|가|을|를|은|는|도|만|랑|하고|와|과|의|로|부터|까지|에|요|다|전부|모두|좀|한|두|세|네|반|하나|둘|셋|몇|얼마|언제|어디|있|없|샀|먹|썼|써|버|사|넣|얼|남|상|꺼|빼|더|또|거의|조금)/;
  /** '김치만두'·'두부 두 모'처럼 재료 이름(과 양)만 말했으면 { name, text }, 아니면 null. */
  function bareFood(text, presets) {
    var t = joinCompound(String(text || '').trim().replace(/[.!?~]+$/, '').replace(/\s+/g, ' '));
    var m = t.match(/^(.*?)(\s*(?:\d+(?:\.\d+)?|한|두|세|네|다섯|여섯|반)\s*(?:개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|판|망|박스|kg|g|근|줄))?$/);
    var known = function (nm) {
      if (!/^[가-힣]{1,8}$/.test(nm)) return false;
      var k = normalize(nm);
      return (presets || []).some(function (p) { return presetKeys(p).indexOf(k) >= 0; }) || !!headPreset(nm, presets || []);
    };
    // '두부요'·'귤이요'의 말끝은 떼고, '오이'의 '이'는 떼지 않아요.
    var nm = [m[1], m[1].replace(/요$/, ''), m[1].replace(/이요$/, '')].filter(known)[0];
    return nm ? { name: nm, text: nm + (m[2] || '') } : null;
  }

  /** '감자'라고 했는데 냉장고에 '감자칩'만 있으면 그건 감자가 아니에요. */
  function tailOnly(itemName, word) {
    var n = normalize(itemName), w = normalize(word), at = n.indexOf(w);
    return at >= 0 && at + w.length < n.length && COMPOUND_TAIL.test(n.slice(at + w.length));
  }
  // 띄어 말한 상품 이름은 붙여요: '김치 만두' → '김치만두', '사과 주스' → '사과주스'(재료 두 개로 듣지 않게)
  function joinCompound(t) {
    return String(t || '').replace(/(^|\s)(김치|고기|새우|감자|부추|갈비)\s+만두/g, '$1$2만두')
      .replace(/(^|\s)([가-힣]*(?:볶음|볶이|찌개|탕|전골|나베|스테이크|파스타|리조또|짬뽕|짜장면|불고기|갈비|갈비찜|찜닭|닭갈비|잡채|카레|감바스|쌀국수|훠궈|샤브샤브|돈까스|덮밥|수제비|칼국수|순대국))\s+밀키트/g, '$1$2밀키트')
      .replace(/(^|\s)(사과|오렌지|포도|토마토|당근|자몽|감귤|레몬)\s+주스/g, '$1$2주스')
      .replace(/(^|\s)(토마토|크림|로제|파스타|스파게티|스테이크|칠리|핫|돈까스)\s+소스/g, '$1$2소스')
      .replace(/(^|\s)(딸기|블루베리|사과|포도|무화과|복숭아)\s+잼/g, '$1$2잼')
      .replace(/(^|\s)(감자|옥수수)\s+전분/g, '$1$2전분').replace(/(^|\s)(참깨|오리엔탈|발사믹|샐러드)\s+드레싱/g, '$1$2드레싱')
      .replace(/(^|\s)(땅콩|피넛)\s+버터/g, '$1$2버터').replace(/(^|\s)(감자|고구마)\s+칩/g, '$1$2칩');
  }

  /** 양을 말하지 않고 요리했을 때 쓴 양: 보통 하나, g·ml이나 하나뿐인 통·병(김치·고추장)은 절반 */
  function cookedUse(item, small) {
    var q = Number(item.qty) || 0;
    if (isBigPack(item.unit)) return Math.min(0.1, q);
    return isBulkUnit(item.unit) || (q <= 1 && (small ? /^(통|병|팩|봉지?|단|갑)$/ : /^(통|병)$/).test(item.unit || '')) ? q / 2 : 1;
  }

  /** 말할 때 쓸 만한 이름들: '돼지고기 앞다리살' → 그대로, '앞다리살', '돼지고기' / '유기농 계란' → '계란' */
  function spokenForms(name) {
    var ws = String(name).split(/\s+/);
    return ws.length < 2 ? [String(name)] : [String(name), ws[ws.length - 1]].concat(/고기$/.test(ws[0]) ? [ws[0]] : []);
  }

  /** 먹었다·버렸다는 말에서 이름 앞뒤를 보고, 재료가 아니라 그걸로 만든 반찬·상품이면 true ('사과즙'·'오이소박이'·'새우튀김'의 김). */
  function insideOther(k, before, after, attached, started) {
    // '파김치'를 먹었다고 '김치'를 지우지 않아요('배추김치'·'신김치'는 그 김치예요).
    if (k === '김치' && !started && /(파|총각|열무|갓|물|나박|백|깻잎|부추|오이|고들빼기|알타리|두부)$/.test(before)) return true;
    if (attached && (DISH_TAIL.test(after) || /^김치/.test(after) || (k === '오이' && /^지(?!금|난|요)/.test(after)))) return true;
    if (k.length !== 1) return false;
    return (!started && !ONE_BEFORE.test(before)) || (attached && !ONE_AFTER.test(after));
  }

  function mentionedNames(text, names, strict, others) {
    var n = normalize(text);
    // 띄어 쓴 자리: '새우 유통기한'의 '우 유'를 '우유'로 듣지 않게(낱말 가운데서 시작해 띄어쓰기를 넘는 건 빼요)
    var wordStart = [], gapBefore = [];
    String(text || '').toLowerCase().split('').reduce(function (st, ch) {
      if (/\s/.test(ch)) { st.gap = true; return st; }
      wordStart.push(st.gap || !wordStart.length); gapBefore.push(st.gap); st.gap = false; return st;
    }, { gap: true });
    var crossesMid = function (at, len) {
      if (wordStart[at]) return false;
      for (var q = at + 1; q < at + len; q++) if (gapBefore[q]) return true;
      return false;
    };
    var used = [];
    var out = [];
    // '소고기미역국'의 소고기: 이름이 든 낱말의 나머지가 요리 이름으로 끝나면
    var dishWord = function (at, len) {
      var e = at + len; while (e < n.length && !gapBefore[e]) e++;
      return e > at + len && DISH_LONG.test(n.slice(at + len, e));
    };
    // '고추장'·'생강차'처럼 다른 재료 이름이 먼저 자리를 차지하면 그 안의 '고추'·'생강'은 듣지 않아요.
    (strict && others || []).forEach(function (o) {
      var ok = normalize(o), oa = n.indexOf(ok);
      if (ok.length < 2 || oa < 0 || !wordStart[oa]) return;
      if (names.some(function (m) { var mk = normalize(m); return mk.length > 0 && mk.length < ok.length && ok.indexOf(mk) >= 0; })) used.push([oa, oa + ok.length]);
    });
    names.filter(Boolean).map(String).sort(function (a, b) { return normalize(b).length - normalize(a).length; }).forEach(function (name) {
      var k = normalize(name);
      if (!k) return;
      var at = n.indexOf(k);
      while (at >= 0) {
        var clash = used.some(function (r) { return at < r[1] && at + k.length > r[0]; }) || (!/\s/.test(name) && crossesMid(at, k.length)) ||
          (!gapBefore[at + k.length] && COMPOUND_TAIL.test(n.slice(at + k.length))) || (/전$/.test(k) && n[at + k.length] === '분') ||
          (k === '버터' && /(땅콩|피넛)$/.test(n.slice(0, at))) ||
          (strict && (insideOther(k, n.slice(0, at), n.slice(at + k.length), at + k.length < n.length && !gapBefore[at + k.length], wordStart[at]) || dishWord(at, k.length)));
        if (!clash) { used.push([at, at + k.length]); if (out.indexOf(name) < 0) out.push(name); break; }
        at = n.indexOf(k, at + 1);
      }
    });
    return out;
  }

  var VOICE_FILLER = /(^|\s)(냉장고지기야|냉장고지기|헤이|저기요|저기|있잖아|음+|어+|아+)(?=\s|$)/g;
  // 명령 말(동사)들. 재료 이름을 뽑을 때 지워요.
  var VOICE_VERBS = /(샀고|사\s*왔고|넣었고|샀는데|베란다에|찬장에|선반에|냉동고에|뒀어|놔\s*뒀어|놨어|냉장고에|냉장고|냉장실에|냉장실|냉장|상온|끓여|구워|볶아|삶아|데워|부쳐|냉동실에|냉동실로|냉동실|냉동|실온에|실온|장보기\s*목록에서|장보기\s*목록에|장보기에서|장보기에|장보기|쇼핑\s*목록에|목록에서|목록에|살\s*거에|살\s*것에|넣어\s*줘|넣어\s*주세요|넣어|넣었어|넣었다|넣을게|넣기|추가해\s*줘|추가해|추가|담아\s*줘|담아|사\s*왔는데|사왔는데|샀는데|사\s*왔어|사왔어|샀습니다|샀어용|샀네|샀어요|샀어|샀다|들어왔어|채워\s*줘|사야\s*돼|사\s*와야\s*(해|돼|겠다|지)|사\s*와야|사야\s*해|사야\s*겠다|사야겠다|사야\s*지|사야|사\s*와|빼\s*줘|빼|지워\s*줘|지워|다\s*먹었어|다\s*먹음|먹었어|먹었다|다\s*썼어|썼어|버렸어|버림|버려\s*줘|상했어|썩었어|얼려\s*줘|얼려|얼렸어|다\s*떨어\S*|떨어\S*|없어서|없어|있어|있나|남았어|찾아\s*줘|좀|주세요|줘|요$)/g;

  /** 재료 이름만 남기기 */
  // 재료 이름에 섞여 들어오던 말: 때·곳('오늘', '마트에서'), 꾸밈('많이', '거의', '새로'), 끝말('줄래', '있음', '선물 받았어').
  var VOICE_NOISE = /(^|\s)(오늘|어제|그제|그저께|방금|아까|지금|이번에|새로|또|좀|많이|거의|조금|깜빡하고|안|엄마가|아빠가|남편이|아내가|친구가|\S+에서|산|사\s*온|사온|받은|선물|선물로|줄래|줄래요|주라|있음|받았어|받았다|받았어요|줬어|줬다|왔어|왔다|왔어요|하고|얼린\s*거|얼린\s*것|남은\s*거|가야지|가야겠다|사러|사다|이미|벌써|있었나|있었던가|있던가|떨어졌나|남았나|있을까|사자|올게|와야|와야지|야|돼|할|될|메모해\s*줘|메모해|메모|기억해\s*줘|기억해|적어\s*줘|적어|사|내일|모레|다음에|나중에|먹을|못|만들어|사오라고|사\s*오라고|사는\s*거|잊지\s*마|필요해|필요할|필요하다|가면|마트|없네|없어|없다|같아|것\s*같아|거\s*같아)(?=\s|$)/g;
  // 요리 이름만 말해도 맞춰 주는 타이머('라면 타이머', '계란 반숙 시간 재줘').
  var FOOD_TIMERS = [
    [/컵\s*라면/, 180, '컵라면'], [/라면/, 240, '라면'], [/반숙/, 420, '반숙 계란'], [/(완숙|계란\s*삶|달걀\s*삶|삶은\s*계란)/, 600, '삶은 계란'],
    [/(파스타|스파게티)/, 540, '파스타'], [/(소면|국수)/, 240, '국수'], [/만두/, 420, '만두'], [/(고구마|옥수수)/, 1800, '찐 고구마·옥수수'], [/감자\s*(삶|찌)/, 1500, '삶은 감자'], [/(밥\s*뜸|뜸\s*들)/, 600, '밥 뜸']
  ];
  var FOOD_TIMER_RE = /(라면|반숙|완숙|계란\s*삶|달걀\s*삶|삶은\s*계란|파스타|스파게티|소면|국수|만두|고구마|옥수수|감자\s*(삶|찌)|밥\s*뜸|뜸\s*들)/;
  // '고추가 없어'의 '추가'는 '넣어 줘'가 아니에요: 다른 글자에 붙은 '추가'는 지우지 않아요
  function voiceVerbGap(m) {
    var str = arguments[arguments.length - 1], at = arguments[arguments.length - 2];
    if (/^추가/.test(m) && at > 0 && /[가-힣]/.test(str.charAt(at - 1))) return m;
    return ' ';
  }

  function voiceItemsText(text) {
    var s = String(text || '').replace(VOICE_FILLER, '$1').replace(VOICE_VERBS, voiceVerbGap).replace(/[.,!?~]/g, ' ').replace(/\s+/g, ' ').trim();
    s = s.replace(/(^|\s)반만(?=\s|$)/g, '$1').replace(/(하나|둘|셋)만(?=\s|$)/g, '$1').replace(/(^|\s)하나(?=\s|$)/g, '$1 1개').replace(/([가-힣]{2,})(를|을)(?=\s|$)/g, '$1');
    for (var k = 0; k < 3; k++) s = s.replace(VOICE_NOISE, '$1');
    return s.replace(/\s+/g, ' ').trim();
  }

  /** 가르친 말을 찾을 때 쓰는 열쇠: 이름·숫자·꾸밈말을 뺀 나머지 */
  function voiceKey(text, names) {
    var t = String(text || '').replace(VOICE_FILLER, '$1');
    (names || []).slice().sort(function (a, b) { return b.length - a.length; }).forEach(function (nm) {
      if (nm) t = t.split(nm).join(' ');
    });
    return t.replace(/[0-9.,]+\s*(원|개|모|단|봉지|팩|병|캔|kg|g)?/g, ' ').replace(/[.,!?~]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  var VIEW_WORDS = [
    ['shopping', /(장보기|장\s*볼|쇼핑\s*목록|살\s*거|살\s*것)/],
    ['stats', /(가계부|식비|지출|기록|통계|배지|뱃지|메달)/],
    ['plan', /(식단|일주일\s*메뉴|주간\s*메뉴)/],
    ['recipes', /(파먹기|레시피|요리\s*목록|요리\s*추천)/],
    ['fridge', /(냉장고|재료\s*목록|내\s*재료|홈|처음\s*화면)/]
  ];

  var KIND_WORDS = [['배달', /배달|시켜|시켰|치킨|피자|배민|요기요|쿠팡이츠/], ['편의점', /편의점/], ['외식', /외식|식당|점심|저녁\s*밥|아침\s*밥|김밥|분식|국밥|백반|회식/], ['간식·카페', /카페|커피|간식/], ['간식·카페', /빵집/], ['온라인 장보기', /쿠팡|컬리|ssg|쓱/i], ['마트 장보기', /마트|장\s*봤|장\s*본|장\s*보(는데|느라|고|러)|장\s*볼\s*때|장보기|시장|슈퍼|코스트코|트레이더스|홈플러스|정육점/]];

  /** 요리 맛 분류(말로 '매운 거', '국물', '가벼운 거', '달달한 거', '고기 요리' 고를 때) */
  // 조리법을 하나씩 읽고 고른, 불도 전자레인지도 쓰지 않는 요리
  var NO_FIRE = /^(?:과일 요거트볼|키위 요거트볼|연어덮밥|무생채|유부초밥|바나나 스무디|딸기 스무디|망고 스무디|상추겉절이|도토리묵무침|오이무침|고추 된장무침|사과 양배추샐러드|수박화채)$/;
  function recipeTastes(r) {
    var all = (r.ingredients || []).concat(r.seasonings || []).join(' ');
    var name = r.name || '';
    var t = [];
    if (/(고춧가루|고추장|청양|고추)/.test(all) || /(떡볶이|제육|닭볶음탕|부대찌개|김치찌개|오징어볶음|비빔(?:국수|면|냉면)|순두부|육개장|짬뽕)/.test(name)) t.push('spicy');
    if (/(국|찌개|탕|전골|국밥)$/.test(name) && !/맛탕$/.test(name) || /(잔치국수|칼국수|물냉면|만둣국|떡국)/.test(name)) t.push('soup');
    if (/(샐러드|나물|무침|찜|쌈|요거트|두부|스무디)/.test(name)) t.push('light');
    if (/(토스트|요거트|스무디|바나나|과일|단호박|호떡|팬케이크|맛탕|러스크|군고구마)/.test(name)) t.push('sweet');
    if (/(돼지고기|소고기|닭고기|닭|삼겹살|베이컨|오리|불고기|햄|소시지)/.test(all + ' ' + name)) t.push('meat');
    if (t.indexOf('spicy') < 0) t.push('mild');
    if (NO_FIRE.test(name)) t.push('nofire');
    // 전자레인지만 쓰는 요리(가스불·찜기·오븐이 나오면 빼요). 내가 적은 레시피도 똑같이 봐요.
    var how = (r.steps || []).join(' ');
    if (/(?:전자)?레인지/.test(how) && !/(?:가스 ?|인덕션)레인지|인덕션|끓|볶|굽|구워|구운|부치|부쳐|튀기|튀겨|삶|데치|데쳐|데우|찜기|냄비|팬에|팬을|오븐|토스터|에어프라이어|[약중센]한? ?불/.test(how)) t.push('micro');
    // 에어프라이어만 쓰는 요리(팬이나 냄비, 전자레인지가 같이 나오면 빼요)
    if (/에어 ?프라이어/.test(how) && !/레인지|인덕션|끓|볶|부치|부쳐|삶|데치|데쳐|찜기|냄비|팬에|팬을|오븐|토스터|[약중센]한? ?불/.test(how)) t.push('air');
    [['bowl', '한 그릇'], ['snack', '안주'], ['party', '상차림'], ['box', '도시락']].forEach(function (k) { if (isDishKind(k[1], name)) t.push(k[0]); });
    return t;
  }

  /** 말 속의 날을 오늘부터 며칠 뒤인지로: 모레 2, 내일 1, 주말·토요일은 다가오는 토요일, 일요일은 다가오는 일요일 */
  var MEAL_DATE = '[0-9]{1,2}\\s*일\\s*(?:뒤|후|날)?\\s*(?:에|의|은)?\\s*(?:아침|점심|저녁)';
  var MEAL_DATE_RE = new RegExp(MEAL_DATE);
  function voiceDay(t, today) {
    // '1월 2일 저녁은'·'30일 저녁은'·'3일 뒤 저녁은'
    var md = today && new RegExp('(?:([0-9]{1,2})\\s*월\\s*)?' + MEAL_DATE).exec(t);
    if (md) {
      if (!md[1] && /일\s*(뒤|후)/.test(md[0])) return Number(/[0-9]+/.exec(md[0])[0]);
      var on = parseSpokenDate(md[1] ? md[0] : /[0-9]+/.exec(md[0])[0] + '일까지', today);
      if (on) return Math.round((Date.parse(on) - Date.parse(today)) / 864e5);
    }
    if (/글피/.test(t)) return 3;
    if (/모레/.test(t)) return 2;
    if (/내일/.test(t)) return 1;
    var wm = t.match(/(월|화|수|목|금|토|일)\s*요일/);
    var want = wm ? '일월화수목금토'.indexOf(wm[1]) : /주말/.test(t) ? 6 : -1;
    if (want < 0 || !today) return 0;
    var wd = new Date(today + 'T00:00:00').getDay();
    // '다음 주 수요일'·'이번 주 월요일': 월요일부터 한 주로 세요(지난 요일이면 음수, 다음 주면 7 이상)
    if (wm && /(다음|담)\s*주/.test(t)) return ((want + 6) % 7) - ((wd + 6) % 7) + 7;
    if (wm && /이번\s*주/.test(t)) return ((want + 6) % 7) - ((wd + 6) % 7);
    return (want - wd + 7) % 7;
  }

  /**
   * 말 한마디를 앱 기능으로 바꿔요.
   * ctx: { presets, nonFood, items:[{id,name}], recipes:[{id,name}], shopping:[name], learned:{key:intent} }
   * 돌려주는 값: { intent, ...인자 }  intent 가 'unknown' 이면 못 알아들은 것.
   */
  /** '두부 1모만 얼렸어'·'계란 3개 실온으로' → 옮길 양({amount, unit} 또는 {half}). 양을 말하지 않았으면 null(전부). */
  function voicePart(t) {
    var N = { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4, '넷': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
    var U = '(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|알|덩이|덩어리|조각|줄|판|쪽|토막|장|뿌리|가닥|대|톨|점|꼬치|인분|잎|컵|잔|ml|kg|g|키로|그램)';
    var TAIL = '\\s*(?:만|씩|만큼|정도|쯤)?(?:은|는|을|를)?(?=\\s|$)';
    // '반 근' → 300g, '한 근 반' → 900g, '삼분의 일' → 1/3
    t = String(t).replace(/(^|\s)(?:([0-9]+|한|두|세|네|다섯)\s*근(\s*반)?|반\s*근)(?![가-힣]*[가-힣]{3})/, function (m, s, n, b) { return s + (n ? (Number(n) || N[n]) * 600 + (b ? 300 : 0) : 300) + 'g'; });
    var fr = /(?:^|\s)(이|삼|사|오|[2-5])\s*분의\s*(일|이|삼|[1-3])(?=\s|만|은|는|을|를|$)/.exec(t), FR = { '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5 };
    if (fr) return { frac: (Number(fr[2]) || FR[fr[2]]) / (Number(fr[1]) || FR[fr[1]]), say: fr[0].trim() };
    var q = voiceAmountText(t);
    var h = q.match(new RegExp('(?:^|\\s)(?:반|절반)(?:\\s*' + U + ')?' + TAIL));
    if (h) return h[1] ? { amount: 0.5, unit: h[1] } : { half: true };
    var m = q.match(new RegExp('(?:^|\\s)(\\d+(?:\\.\\d+)?|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\\s*' + U + TAIL));
    if (m) return { amount: /^\d/.test(m[1]) ? parseFloat(m[1]) : N[m[1]], unit: m[2] === '키로' ? 'kg' : m[2] === '그램' ? 'g' : m[2] };
    var w = q.match(new RegExp('(?:^|\\s)(하나|둘|셋|넷)' + TAIL));
    return w ? { amount: N[w[1]], unit: '' } : null;
  }

  /** '계란 5개랑 감자 2개 남았어' → [{ name, qty, unit }] (양을 말한 재료만, '3개씩'은 모두에게). */
  function remainOf(names, t) {
    var list = names.map(function (n) { return { name: n, at: t.indexOf(n) }; }).filter(function (x) { return x.at >= 0; }).sort(function (a, b) { return a.at - b.at; });
    var each = /씩/.test(t), last = null;
    list.forEach(function (x, i) {
      var seg = t.slice(x.at + x.name.length, i + 1 < list.length ? list[i + 1].at : t.length).trim().replace(/(이랑|랑|하고|와|과|,)$/, '');
      x.part = voicePart(' ' + seg);
      if (i === list.length - 1) last = x.part;
    });
    return list.map(function (x) { var p = x.part || (each ? last : null); return p && p.amount ? { name: x.name, qty: p.amount, unit: p.unit } : null; }).filter(Boolean);
  }

  /** '계란이랑 감자 하나씩'·'양파, 당근 각각 3개' → 마지막에만 붙은 양을 모든 재료에 붙여요. */
  function shareEachAmount(lines, raw) {
    if (!/(씩|각각)(\s|$)/.test(raw)) return lines;
    var W = { '하나': 1, '둘': 2, '셋': 3, '넷': 4 };
    var last = String(lines[lines.length - 1] || '');
    var m = last.match(/^(.+?)\s+(?:각각\s*)?(하나|둘|셋|넷|반|\d+(?:\.\d+)?\s*[가-힣a-zA-Z]{1,2}?)\s*씩?$/);
    if (!m) return lines;
    var amt = W[m[2]] ? W[m[2]] + '개' : m[2] === '반' ? '' : m[2].replace(/\s+/g, '');
    return lines.map(function (l, i) {
      if (i === lines.length - 1) return m[1].replace(/\s*각각$/, '') + (amt ? ' ' + amt : '');
      return amt && !/\d|(^|\s)(하나|둘|셋|넷|반)(\s|$)/.test(l) ? String(l).trim() + ' ' + amt : l;
    });
  }

  function voiceAmountText(t) {
    return String(t).replace(/^(.*\s)?\S+\s*(개|모|봉지|봉|팩|병|알|줄|판|장)?\s*중에?\s+(?=\S+\s*(개|모|봉지|봉|팩|병|알|줄|판|장|\s))/, '$1').replace(/(\d+)\s*\/\s*(\d+)/, '$2분의 $1').replace(/(하나|둘|셋|넷)(만|씩|정도|쯤)(?=\s|$)/, '$1');
  }

  var WITHOUT_RE = /^(\S+?)(?:이|가|은|는)?\s*(?:없는|안\s*들어간|안\s*들어가는|없이|빼고|뺀)\s*(?:(?:하는|만드는|되는|할\s*수\s*있는)\s*)?(?:요리|메뉴|반찬|음식|거|추천|뭐\s*(?:해\s*)?먹|뭐\s*만들)(?!\s*(?:샀|사야|먹었|버렸|넣))/;
  /** '김치찌개에 두부 빼고 끓였어'·'김치찌개 만들었는데 두부는 안 넣었어' → { recipe, skip: ['두부'] }. 아니면 null */
  function cookSkip(t, ctx) {
    if (!ctx || !/(빼고|없이|안\s*넣)/.test(t) || /[?？]|(할까|하자|해\s*줘|할래|알려|추천)/.test(t)) return null;
    var rs = (ctx.recipes || []).map(function (q) { return q.name; }).filter(function (n) { return t.indexOf(n) >= 0; }).sort(function (a, b) { return b.length - a.length; });
    if (!rs.length || !/(먹었|끓였|만들었|했|넣었|볶았|구웠|부쳤)(어|다|음|는데|고|네)/.test(t)) return null;
    var names = [];
    (ctx.items || []).forEach(function (i) { names.push(i.name); });
    (ctx.presets || []).forEach(function (p) { names.push(p.name); names = names.concat(p.aliases || []); });
    var rest = t.split(rs[0]).join(' ');
    var m = /(?:^|\s)((?:\S+(?:이랑|랑|하고|와|과|,)\s*)*\S+?)(?:은|는|을|를|만)?\s*(?:빼고|없이|안\s*넣)/.exec(rest.replace(/(만들었는데|끓였는데|했는데|먹었는데|볶았는데)/, ' ').replace(/^\s*(에|에서|을|를)\s/, ' '));
    var skip = m ? mentionedNames(m[1], names) : [];
    return skip.length ? { recipe: rs[0], skip: skip } : null;
  }

  /**
   * 유통기한 말의 날짜를 또렷하게 바꿔요. 없는 날짜면 명령(date-bad)을 돌려줘요.
   * '유통기한 5일이야' → 5일까지(5일 뒤가 아니에요), '다다음 주 월요일'·'두 달 남았어' → 그 날짜, '어제까지였어' → 어제 날짜
   */
  function dateSay(text, ctx) {
    var t = String(text || ''), td = ctx.today;
    if (!ctx.presets || !td || t.length > 60 || !/(기한|까지)/.test(t)) return text;
    var full = function (iso) { return Number(iso.slice(0, 4)) + '년 ' + Number(iso.slice(5, 7)) + '월 ' + Number(iso.slice(8)) + '일'; };
    var KO = Object.assign({}, KO_NUM, { '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6 }), num = function (x) { return Number(x) || KO[x]; };
    // '2028.3.5'·'28-03-05' → 2028년 3월 5일
    t = t.replace(/(^|[^0-9.])((?:20)?[2-4]\d)\s?([.\/-])\s?(\d{1,2})\s?\3\s?(\d{1,2})\.?(?![0-9])(야)?/, function (m, b, y, sep, mo, da, ya) { return b + (y.length === 2 ? '20' + y : y) + '년 ' + Number(mo) + '월 ' + Number(da) + '일' + (ya ? '이야' : ''); });
    // 2월 30일·13월 5일: 비슷한 날로 지어내지 않고 다시 물어요
    var bad = /(?:^|[^0-9])(?:(\d{4}|\d{2})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(t);
    if (bad) {
      var y = bad[1] ? Number(bad[1].length === 2 ? '20' + bad[1] : bad[1]) : 2028, mo = Number(bad[2]), da = Number(bad[3]); // 해를 안 말하면 윤년 기준
      if (mo < 1 || mo > 12 || da < 1 || da > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return { intent: 'date-bad', said: (bad[1] ? bad[1] + '년 ' : '') + mo + '월 ' + da + '일', text: text };
    }
    var s = t.replace(/다다음\s*주\s*(월|화|수|목|금|토|일)\s*요일/g, function (m, w) {
      var dw = new Date(td + 'T00:00:00Z').getUTCDay();
      return full(addDays(td, -((dw + 6) % 7) + 14 + '월화수목금토일'.indexOf(w)));
    }).replace(/(그저께|그제|어제)\s*까지\s*(?:였|이었)/, function (m, w) { return full(addDays(td, w === '어제' ? -1 : -2)) + '이었'; })
      .replace(/까지인데\s+(?=(?:.+\s)?(?:샀|사\s*왔|넣))/, '까지 ');
    // '유통기한 5일이야' → 5일까지야
    s = s.replace(/(기한\s*(?:은|이)?\s*)(\d{1,2})\s*일\s*(?:이야|이에요|예요|이네|이래|이래요|입니다|임)(?=[\s.!~]*$)/, '$1$2일까지야');
    // '2주·두 달·백일·반년 남았어'
    s = s.replace(/(기한\s*(?:은|이)?\s*)(?:약\s*|한\s+(?=\d))?(?:(\d+|한|두|세|네|다섯|여섯|일|이|삼|사|오|육)\s*(주일|주|달|개월|년)|(백\s*일)|(반\s*년))\s*(?:정도\s*|쯤\s*)?(?:남았|남음|남아|있어|뒤|후)\S*(?=[\s.!~]*$)/, function (m, h, n, u, hund, half) {
      var k = n && num(n), d = hund ? addDays(td, 100) : half ? addMonths(td, 6) : /주/.test(u) ? addDays(td, k * 7) : addMonths(td, u === '년' ? k * 12 : k);
      return h + full(d) + '까지야';
    });
    return s === String(text || '') ? text : s;
  }

  /**
   * 하지 않은 일을 한 일로 듣지 않게. 명령이나 바꾼 문장을 돌려주고, 상관없으면 받은 그대로 돌려줘요.
   * '두부 먹었을지도 몰라' → 맞는지 묻기(confirm) / '두부 다 먹은 줄 알았어'·'버렸으면 어떡하지'·'먹을 필요 없어' → 그대로 두기 / '있는 줄 알았는데 없어' → 없어
   */
  function notYetSay(text, ctx) {
    if (!ctx.presets) return text;
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m, names;
    if (t.length > 50 || /[?？]$/.test(t)) return text;
    var foods = function (s) { return foodList(String(s).replace(/ (?:다|벌써|이미|또)$/, '').replace(/ (?:(?:[0-9]+(?:\.[0-9]+)?|한|두|세|네|다섯|여섯|반) ?(?:개|알|모|팩|봉지|봉|병|캔|장|단|마리|통|조각|줄|g|그램|kg)(?: ?반)?|하나|둘|셋|넷|반)$/, '').replace(/(?:을|를|은|는|이|가)$/, function (x, i, all) { return foodPreset(all, ctx.presets) ? x : ''; }).trim(), ctx); };
    if ((m = /^(.+?) ?(?:이|가)? 있는 줄 (?:알았는데|알고 있었는데) (?:없어|없네|없더라|없었어)(?:요)?$/.exec(t)) && foods(m[1])) return m[1] + ' 없어';
    if ((m = /^(.+?) ?(?:이|가)? 없는 줄 알고 (?:또 |더 )?샀어(?:요)?$/.exec(t)) && foods(m[1])) return m[1] + ' 샀어';
    if ((m = /^(.+?) (?:괜히|쓸데없이) (?:또 )?샀(어|어요|네|다)$/.exec(t)) && foods(m[1])) return m[1] + ' 샀어';
    var P = '(먹었|마셨|버렸|얼렸|썼|샀)', keep = function (n) { return { intent: 'keep-as-is', names: n, text: text }; };
    if ((m = new RegExp('^(.+?) ' + P + '(?:으면 (?:어떡|어쩌|어떻게 ?하)\\S*|다면 (?:말해|알려|얘기해) ?(?:줘|줄래)|다고 (?:치자|치고|치면)|는 줄 알았(?:어|네|는데)\\S*|다는 (?:게|건|거) (?:거짓말|농담|장난|아니)\\S*|다고 (?:한|말한) 적 (?:없|은 없)\\S*)(?: .*)?$').exec(t)) && (names = foods(m[1]))) return keep(names);
    if ((m = /^(.+?) (?:먹은|마신|버린|얼린|쓴|산) 줄 (?:알았(?:어|네|다|는데 (?:있|남|아니|안 |그대로).*)|알았어요)$/.exec(t)) && (names = foods(m[1]))) return keep(names);
    // 장보기에 있으면 '살 필요 없어'는 장보기에서 빼는 말이라 그대로 둬요.
    if ((m = /^(.+?) (먹을|마실|버릴|얼릴|쓸|살) 필요(?:가|는|까지는)? 없(?:어|어요|다|겠다|겠어|네)$/.exec(t)) && (names = foods(m[1]))) {
      if (m[2] === '살' && names.some(function (n) { return (ctx.shopping || []).some(function (s) { return canonical(shopParts(s).name, ctx.synonyms) === canonical(n, ctx.synonyms); }); })) return text;
      return keep(names);
    }
    // '두부 빼고 샀어'는 두부를 안 샀다는 말이에요. 냉장고에서 빼지 않아요.
    if ((m = /^(.+?) (?:빼고|빼놓고|말고|제외하고) (?:샀|사 ?왔)(?:어|어요|다|음)$/.exec(t)) && !/ (?:다|전부|모두)$/.test(m[1]) && (names = foods(m[1]))) {
      return names.every(function (n) { return (ctx.shopping || []).some(function (q) { return canonical(shopParts(q).name, ctx.synonyms) === canonical(n, ctx.synonyms); }); }) ? names.join('랑 ') + ' 빼고 다 샀어' : keep(names);
    }
    if ((m = /^((?:설날|구정|추석|명절|생일|크리스마스|주말|저녁|점심|아침|내일|모레)(?:에|날)?) (?:먹을|쓸|구울|마실) (.+ (?:샀|사 ?왔)(?:어|어요|다|음))$/.exec(t))) return m[2];
    if ((m = /^(.+?) (?:유통 ?기한|소비 ?기한|기한)(?:은|이)? (설날|구정|추석|한가위|크리스마스|신정|연말)(?:까지)?(?:이야|야|이에요|예요)$/.exec(t)) && foods(m[1])) return m[1] + ' ' + m[2] + '까지야';
    // 사지 않아도 된다는 말
    if ((m = /^(.+?) 안 사도 (?:돼|되겠다|되겠어|되겠네|될 ?것 ?같아|될 ?거 ?같아|될 ?듯|될 ?듯해)(?:요)?$/.exec(t)) && (names = foods(m[1]))) {
      return names.some(function (n) { return (ctx.shopping || []).some(function (s) { return canonical(shopParts(s).name, ctx.synonyms) === canonical(n, ctx.synonyms); }); }) ? names.join(' ') + ' 안 사도 돼' : keep(names);
    }
    // 추측은 맞는지 물어요
    var DONE = { '먹은': '먹었', '마신': '마셨', '버린': '버렸', '얼린': '얼렸', '쓴': '썼', '산': '샀' }, guess = null;
    if ((m = new RegExp('^(.+?) ' + P + '(?:을지도 (?:몰라|모르겠)\\S*|을 ?텐데|을 ?거야|을걸|을 ?거예요|겠지|을 수도 있\\S*|나 ?봐|나 ?봐요)$').exec(t))) guess = [m[1], m[2]];
    else if ((m = /^(.+?) (먹은|마신|버린|얼린|쓴|산) (?:것|거|듯) ?(?:같아|같은데|같네|해|한데)(?:요)?$/.exec(t))) guess = [m[1], DONE[m[2]]];
    if (guess && !/누가|(안|못)$/.test(guess[0]) && foods(guess[0])) {
      var g = parseVoiceCommand(guess[0] + ' ' + guess[1] + '어', ctx);
      if (g && /^(eat|waste|freeze|add)$/.test(g.intent)) return { intent: 'confirm', cmd: g, text: text };
    }
    return text;
  }

  // 재료 이름에 붙여 말하기 쉬운 말의 앞부분
  var GLUED = /^(?:(?:다|또|더|안|못|반)(?=$|먹|마셨|마신|버[렸린]|샀|얼[렸린]|썼|태웠|쏟았|끓였|남[았은겨겼]|떨어)|먹|마[셨신]|마시|버[렸린릴리]|샀|사야|사 ?[와왔]|살 ?(?:필요|까|게|래)|얼[렸린려릴리]|썼|넣|떨어졌|떨어지|남[았은겨겼]|끓[였여]|태웠|쏟았|뜯었|옮겼|옮겨|담[았아]|빼고|빼 ?줘|없[어는었네다]|있[어는었네다]|상했|상한|쉬었|썩었|깨졌|깨트|깨뜨|시들|물러|꺼[내냈]|녹[여였이]|해동|구[웠워]|볶[았아]|삶[았아]|데[쳤쳐]|무[쳤쳐]|부[쳤쳐]|했|해 ?먹|만들[었어]|필요|괜히|말고 ?|아니[고라]|대신|줬|받[았은]|왔|보내|썰[었어]|씻[었어]|깎[았아]|다듬|손질|양념해|언제|어디|몇|얼마|유통|거의|조금)/;

  function foodWords(ctx) {
    var set = {}, put = function (w) { w = String(w || '').trim(); if (w.length >= 2 && !/\s/.test(w)) set[w] = 1; };
    (ctx.presets || []).forEach(function (p) { put(p.name); (p.aliases || []).forEach(put); });
    ((ctx.presets || []).more || []).forEach(function (r) { var c = r.split('|'); put(c[0]); (c[6] || '').split(' ').forEach(put); });
    (ctx.recipes || []).forEach(function (r) { put(r.name); });
    (ctx.nonFood || []).forEach(put);
    return set;
  }
  var foodWordsOf = null, foodWordsSet = null;

  /**
   * 마이크가 붙여 적은 띄어쓰기를 고르게: '두부 다먹은줄 알았어' → '두부 다 먹은 줄 알았어', '우유샀어' → '우유 샀어', '두부랑우유' → '두부랑 우유'
   * 재료 이름과 그 뒤에 오는 말을 아는 때만 띄워요('감자볶음'·'김치만두'는 그대로).
   */
  function spaceFix(text, ctx) {
    if (!ctx.presets || typeof text !== 'string' || text.length > 80 || /\n/.test(text)) return text;
    if (foodWordsOf !== ctx.presets) { foodWordsOf = ctx.presets; foodWordsSet = foodWords(ctx); }
    var known = function (w) { return foodWordsSet[w] === 1 || w.length > 1 && THINGS.test(w) || (ctx.items || []).some(function (it) { return it.name === w; }); };
    // '두부2 우유1'처럼 이름과 숫자만 적은 목록은 그대로 두고, 말로 끝나는 문장만 숫자를 띄워요.
    var talk = /(?:어|요|다|줘|아|지|까|네|래|음|해|와|돼|라|자|야|취소)[\s.!?~]*$/.test(text) && / |[가-힣][0-9]+[가-힣]{2,}/.test(text) || /[0-9]개? ?(?:가 )?아니/.test(text);
    var words = text.split(' '), CNT = /^(?:개|팩|모|병|봉|단|통|마리|판|캔|알|줄|상자|박스|망|포기|송이|근|장|쪽|조각|컵|그릇|인분)/;
    var out = words.map(function (w, at) {
      var after1 = words[at + 1] || '';
      var tail = (/[\s.!?~,]+$/.exec(w) || [''])[0], b = w.slice(0, w.length - tail.length), m;
      if (b.length < 3 || known(b)) return w;
      // '마트에서우유'·'두부랑우유'
      if ((m = /^(.*?(?:에서|이랑|랑|하고|으로|택배로|선물로|길에|지나가다|엄마가|아빠가|할머니가|이모가|시어머니가|먹을|오늘|내일|어제|올 ?때))([가-힣]{2,})$/.exec(b)) && !known(m[1])) {
        var rest = m[2].replace(/(?:이랑|랑|하고|을|를|은|는|이|가|도)$/, '');
        if (known(m[2]) || known(rest)) return m[1] + ' ' + m[2] + tail;
      }
      for (var i = b.length - 1; i >= 2; i--) {
        if (!known(b.slice(0, i))) continue;
        var r = b.slice(i), j = (/^(?:이랑|랑|하고|을|를|은|는|이|가|도)(?=.)/.exec(r) || [''])[0], after = r.slice(j.length);
        if (talk && /^[0-9]+(?:\.[0-9]+)?[가-힣a-zA-Z]/.test(r)) return b.slice(0, i) + ' ' + r + tail;
        if (GLUED.test(r)) return b.slice(0, i) + ' ' + r + tail;
        // '우유팩 버렸어'·'김치국물 버렸어': 재료를 버린 게 아니에요. '계란두 개'·'볶음밥해 먹었어'·'두부산 거'
        if (/^(?:껍질|껍데기|국물|물|팩|봉지|뿌리|씨)$/.test(r) && /^(?:다 ?)?(?:버렸|버려|버리|갈아|갈았|따라)/.test(after1) || /^(?:껍질|껍데기|국물|물|팩)(?:버렸|버려|갈아|갈았|따라)/.test(r)) return b.slice(0, i) + ' ' + r + tail;
        if (/^(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|반)$/.test(r) && CNT.test(after1) || /^(?:하나|둘|셋)(?:만|는|를)?$/.test(r) && after1) return b.slice(0, i) + ' ' + r + tail;
        if (/^(?:해|싸)$/.test(r) && /^(?:먹|줬|갔)/.test(after1) || r === '산' && /^(?:거|것)/.test(after1) || /^(?:살|먹을|쓸)$/.test(r) && /^필요/.test(after1) || r === '어제') return b.slice(0, i) + ' ' + r + tail;
        if (j && GLUED.test(after)) return b.slice(0, i) + j + ' ' + after + tail;
        break;
      }
      return w;
    }).join(' ');
    var DO = '(?:먹[었은을고다]|마[셨신실]|마시고|버[렸린릴]|버리고|얼[렸린릴]|얼리고|샀|썼|쓴|태웠|쏟았|끓였|떨어졌|남았|비웠)';
    return out
      .replace(new RegExp('((?:[0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(?:개|팩|모|병|봉지|봉|단|통|마리|판|캔|알|줄))(?=' + DO + '|썩었|상했|깨졌)', 'g'), '$1 ')
      .replace(new RegExp('(^| )(다|또|더|새로|괜히|거의|안|못)(?=' + DO + ')', 'g'), '$1$2 ')
      .replace(/(먹은|마신|버린|얼린|쓴|산|있는|없는|한)줄(?= ?(?:알|모르))/g, '$1 줄').replace(/ 줄(?=알|모르)/g, ' 줄 ').replace(/(알았는데|알고)(?=있|없|안|또|샀)/g, '$1 ')
      .replace(/(먹을|마실|버릴|얼릴|쓸|살)필요/g, '$1 필요').replace(/필요(?=없)/g, '필요 ')
      .replace(/(먹은|마신|버린|얼린|쓴|산|상한|쉰|한|담은|넣은|뺀)(것|거|듯)(?=$| |같|을|를|은|취소|지워)/g, '$1 $2').replace(/ (것|거)(?=같|취소|지워)/g, ' $1 ')
      .replace(/을수도/g, '을 수도').replace(/수도(?=있)/g, '수도 ').replace(/지도(?=몰라|모르)/g, '지도 ')
      .replace(/(빼고|빼놓고)(?=[가-힣])/g, '$1 ').replace(/말고(?=[가-힣])(?!기)/g, '말고 ').replace(/(아니고|아니라)(?=[가-힣0-9])/g, '$1 ').replace(/대신(?=[가-힣])(?!에)/g, '대신 ')
      .replace(/(냉장고|냉장실|냉동실|냉동고|장보기|오븐|도시락|전자레인지)에(?=넣|담|있|옮)/g, '$1에 ')
      .replace(/(오는|퇴근하는|지나는)길에/g, '$1 길에').replace(/(샀는데|사서|샀고|먹고|마시고|버리고|남겨서|상해서|먹어서|마셔서|떨어져서)(?=[가-힣])(?!서|요)/g, '$1 ')
      .replace(/(^| )(껍질|껍데기|국물|물|팩)(?=버렸|버려|갈아|갈았)/g, '$1$2 ')
      .replace(/(^| )(하나|[0-9]+ ?개|(?:한|두|세|네|다섯|열) 개)(?=더(?: |$)|빼|줄여|추가|사야|사 )/g, '$1$2 ').replace(/ 중에(?=[0-9가-힣])/g, ' 중에 ')
      .replace(/((?:었|았|렸|했|셨|썼|샀)다고)(?=한|했)/g, '$1 ').replace(/(으니까|니까)(?=지워|빼)/g, '$1 ')
      .replace(/^(옷|책|집|꽃|약|차|폰)(?=샀|사야)/, '$1 ').replace(/^(비|눈|문자|전화|편지|카톡|택배)(?=왔)/, '$1 ')
      .replace(new RegExp('(^| )(하나|둘|반|나머지|[0-9]+ ?[a-zA-Z가-힣]{1,2}|(?:한|두|세|네|다섯) ?(?:개|팩|모|병|봉지|통|마리))(은|는|만|도|를|을)?(?=' + DO + '|먹고|상했|상한|썩었|깨졌|사서)', 'g'), '$1$2$3 ')
      .replace(/사서(?=[0-9])/g, '사서 ').replace(/(마셨고|먹었고|버렸고|샀고|있고|없고|넣고)(?=[가-힣]{2,})(?!서|요)/g, '$1 ').replace(/([가-힣]{2,}[은는])(?=있고|없고|냉동|냉장)/g, '$1 ')
      .replace(/ 먹다남은/g, ' 먹다 남은').replace(/^먹다남은/, '먹다 남은').replace(/ {2,}/g, ' ');
  }

  /**
   * 한 재료에 여러 일을 말하면 재료 이름을 채워 나눠요. 상관없으면 받은 그대로
   * '우유 두 개 샀는데 하나는 마셨어' → '우유 두 개 샀고 우유 하나 마셨어' / '돼지고기 반은 먹고 반은 얼렸어' → '돼지고기 반 먹고 나머지는 얼렸어'
   */
  function multiSay(text, ctx) {
    if (!ctx.presets) return text;
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (t.length > 60 || /[?？]$/.test(t)) return text;
    var food = function (w) { return foodPreset(w, ctx.presets) ? w : (w = w.replace(/(?:을|를|은|는|이|가)$/, '')) && foodPreset(w, ctx.presets) ? w : null; };
    var stock = function (w) { return (ctx.items || []).some(function (it) { return canonical(it.name, ctx.synonyms) === canonical(w, ctx.synonyms); }); };
    var N = '((?:[0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(?:개|알|모|팩|봉지|봉|병|캔|장|단|마리|통|판|줄)|하나|둘|셋|넷)', E = '(?:어|어요|다|음)$', f;
    if ((m = /^(\S+) (?:절)?반(?:은|만)? (먹|마시|버리|쓰|얼리)고 (?:나머지 |남은 )?(?:절)?반은 (.*?)(먹었|마셨|버렸|썼|얼렸|얼려 ?놨|얼려 ?뒀)(어|어요|다|음)$/.exec(t)) && (f = food(m[1]))) return f + ' 반 ' + m[2] + '고 나머지는 ' + m[3] + m[4] + m[5];
    if ((m = new RegExp('^(\\S+) ' + N + ' (?:샀는데|사 ?왔는데|사서|샀더니) (?:그중에 |그 ?중 )?' + N + '(?:은|는|가|이)? (?:벌써 |바로 )?(먹었|마셨|버렸|썩었|상했|깨졌|깨트렸|깨뜨렸)' + E).exec(t)) && (f = food(m[1])) ) {
      // 전부터 있던 것 말고 산 것에서 빼고, 남은 만큼만 넣어요.
      var KN = { '하나': 1, '둘': 2, '셋': 3, '넷': 4, '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
      var cnt = function (w) { var x = /^([0-9]+|하나|둘|셋|넷|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(.*)$/.exec(w); return { n: KN[x[1]] || Number(x[1]), u: x[2] || '개' }; };
      var bought = cnt(m[2]), used = cnt(m[3]);
      if (bought.n > used.n && (used.u === bought.u || used.u === '개')) return f + ' ' + (bought.n - used.n) + bought.u + ' 샀어';
    }
    if ((m = new RegExp('^(\\S+) (?:(다) )?(버리고|버려서|먹고|마시고|먹어서|마셔서|떨어져서|상해서 버리고) (?:새로 |다시 |또 )*' + N + ' (?:새로 |더 )?(?:샀|사 ?왔)' + E).exec(t)) && (f = food(m[1]))) return (stock(f) ? f + (/버/.test(m[3]) ? ' 버리고 ' : ' 다 먹고 ') : '') + f + ' ' + m[4] + ' 샀어';
    if ((m = /^(\S+) 다 (?:떨어져서|먹어서|마셔서) (?:새로 |또 |다시 )?(?:샀|사 ?왔)(?:어|어요|다|음)$/.exec(t)) && (f = food(m[1]))) return (stock(f) ? f + ' 다 먹고 ' : '') + f + ' 샀어';
    if ((m = /^(\S+) 사고 (\S+) (안|못) 샀(?:어|어요|다|음)$/.exec(t)) && food(m[1]) && food(m[2])) return food(m[1]) + ' 샀고 ' + m[2] + ' ' + m[3] + ' 샀어';
    if ((m = /^(\S+) (?:있고|있는데|있으니까?|있어서) (\S+?)(?:만|이|가|은|는)? (?:없(?:어|어요|네|다)|사면 (?:돼|되겠다|되겠어)|사야 ?(?:돼|해|겠다))$/.exec(t)) && food(m[1]) && food(m[2])) return food(m[2]) + ' 사야 돼';
    if ((m = new RegExp('^(\\S+) (?:삶아서|구워서|쪄서|까서|부쳐서|데쳐서|깎아서) ' + N + '(?:은|는)? (먹|버리)고 (?:' + N + '|나머지|남은 (?:거|것))(?:은|는)? (?:다시 )?(?:냉장고|냉장실)에 (?:넣었|넣어 ?놨|넣어 ?뒀)' + E).exec(t)) && (f = food(m[1]))) return f + ' ' + m[2] + ' ' + (m[3] === '먹' ? '먹었어' : '버렸어');
    if ((m = /^(\S+) (?:조금 )?(먹|마시)고 남은 (?:거|것|건)(?:은|는)? (?:다시 )?(?:냉장고|냉장실)에 (?:다시 )?(?:넣었|넣어 ?놨|넣어 ?뒀)(?:어|어요|다|음)$/.exec(t)) && (f = food(m[1])) && stock(f)) return f + ' 조금 ' + (m[2] === '먹' ? '먹었어' : '마셨어');
    if ((m = /^(\S+)(은|는) (냉장|냉동)(?:고|실)?(?:에|으로|로)?(?: 넣고)? (\S+)(은|는) (냉장|냉동)(?:고|실)?(?:에|으로|로)?(?: (?:넣어 ?줘|넣었어|넣어))?$/.exec(t)) && food(m[1]) && food(m[4]) && m[3] !== m[6]) return food(m[1]) + ' ' + m[3] + '실에 넣고 ' + food(m[4]) + ' ' + m[6] + '실에 넣었어';
    return text;
  }

  /**
   * 고쳐 말하기: '두부 버렸다고 한 거 취소' → 되돌리기 / '두부 아니고 순두부야' → 이름 바꾸기 / '대파를 쪽파로 바꿔 줘' → 장보기에 있으면 바꿔 담기
   */
  function fixSay(text, ctx) {
    if (!ctx.presets) return text;
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (t.length > 50 || /[?？]$/.test(t)) return text;
    var food = function (w) { return foodPreset(w, ctx.presets) ? w : (w = w.replace(/(?:을|를|은|는|이|가)$/, '')) && foodPreset(w, ctx.presets) ? w : null; };
    var key = function (w) { return canonical(w, ctx.synonyms); };
    var stock = function (w) { return (ctx.items || []).some(function (it) { return key(it.name) === key(w); }); };
    var shop = function (w) { return (ctx.shopping || []).some(function (s) { return key(shopParts(s).name) === key(w); }); };
    var N = '(?:[0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|하나|둘|셋|넷) ?(?:개|알|모|팩|봉지|봉|병|캔|장|단|마리|통|판|줄|g|kg)?';
    if (/^(?:방금|아까|좀 ?전에|마지막에|마지막으로) (?:넣은|담은|말한|한|추가한|지운|뺀) ?(?:거|것|걸)(?:를|은)? (?:취소|지워|빼|되돌려)(?:해)?(?: ?줘)?(?:요)?$/.test(t)) return { intent: 'undo', text: text };
    if ((m = /^(?:(?:방금|아까|좀 ?전에) )?(\S+) (?:(?:다 )?(?:먹은|마신|버린|산|얼린|넣은|담은|뺀|지운|쓴)|\S*(?:었|았|렸|샀|썼|셨)다고 (?:한|말한)) ?(?:거|것|걸)(?:를|은)? (?:취소|되돌려)(?:해)?(?: ?줘)?(?:요)?$/.exec(t)) && food(m[1])) return { intent: 'undo', names: [food(m[1])], text: text };
    if ((m = new RegExp('^(\\S+) ' + N + ' ?(?:이|가)? ?(?:아니고|아니라|말고) (' + N + ')(?:야|이야|예요|이에요)?$').exec(t)) && food(m[1]) && stock(food(m[1]))) return food(m[1]) + ' ' + m[2].replace(/^(하나|둘|셋|넷|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)(?= ?)/, function (w) { return { '하나': 1, '둘': 2, '셋': 3, '넷': 4, '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 }[w]; }).replace(/^(\d+) /, '$1').replace(/^(\d+)$/, '$1개') + '로 고쳐 줘';
    if ((m = new RegExp('^(\\S+) ' + N + ' ?(?:아니고|아니라|말고) (' + N + ') (사야 ?(?:돼|해|겠다|겠어)|담아 ?줘)$').exec(t)) && food(m[1])) return shop(food(m[1])) ? '장보기 ' + food(m[1]) + ' ' + m[2] + '로 바꿔 줘' : food(m[1]) + ' ' + m[2] + ' ' + m[3];
    if ((m = /^장보기(?:에| ?목록에) (\S+) (?:있어|있나|있지|있니)$/.exec(t)) && food(m[1])) return t + '?';
    if ((m = /^(\S+) (?:이제 )?필요 ?없어졌(?:어|어요|네|다)$/.exec(t)) && food(m[1])) return food(m[1]) + ' 살 필요 없어';
    // 이름 바꾸기·바꿔 담기
    var a = null, b = null, buy = /^장보기/.test(t), say = false;
    if ((m = /^(?:장보기(?:에서|에| ?목록에서)? )?(\S+?)(?:을|를) (\S+?)(?:으로|로) (?:바꿔|고쳐|변경해)(?: ?줘)?(?:요)?$/.exec(t))) { a = m[1]; b = m[2]; }
    else if ((m = /^(\S+?) (?:대신에?|말고) (\S+?)(?:을|를)? (?:사야 ?(?:돼|해|겠다|겠어)|살래|살게|담아 ?줘)$/.exec(t))) { a = m[1]; b = m[2]; buy = true; }
    else if ((m = /^(\S+?)(?:이|가)? ?(?:아니고|아니라|말고) (\S+?)(?:이야|야|이에요|예요)$/.exec(t))) { a = m[1]; b = m[2]; say = true; }
    if (a && food(a) && food(b) && normalize(food(a)) !== normalize(food(b))) {
      a = food(a); b = food(b);
      // 두부·순두부처럼 같은 재료로 묶인 이름은 글자 그대로 비교해요
      var twin = key(a) === key(b), has = function (list, w) { return list.some(function (x) { return normalize(x) === normalize(w); }); };
      if (twin) {
        shop = function (w) { return has((ctx.shopping || []).map(function (x) { return shopParts(x).name; }), w); };
        stock = function (w) { return has((ctx.items || []).map(function (x) { return x.name; }), w); };
      }
      if (shop(a) && !shop(b) && (buy || !stock(a))) return { intent: 'shop-swap', from: a, to: b, text: text };
      if (buy && !say && !shop(a)) return /사야|살|담아/.test(t) ? b + ' 사야 돼' : text;
      if (!buy && stock(a) && !stock(b)) return { intent: 'rename', names: [a], newName: b, text: text };
    }
    return text;
  }

  // 물건 이름을 더: 생활용품·문구·화장품·살림. 먹거나 마시는 것(분유·이유식·차)은 넣지 않아요
  var THING_MORE = new RegExp('^(?:' + [
    '쿠폰|열쇠|포인트|테이프|박스테이프|풀|딱풀|멀티탭|트리트먼트|츄르|레고|수건|랩|교통카드|달력|다이어리|렌즈|매니큐어',
    '머리끈|머리핀|머리띠|살충제|벌레약|바퀴벌레약|모기약|연고|손난로|수도꼭지|드라이버|망치|나사|페인트|디퓨저|향초|캔들',
    '이쑤시개|화장솜|손톱깎이|빗|드라이기|고데기|빨래집게|옷걸이|빨래바구니|휴지통|쓰레기통|빗자루|걸레|물걸레|돌돌이',
    '워셔액|엔진오일|부동액|텐트|축구공|농구공|덤벨|요가매트|스킨|에센스|쿠션|파운데이션|마스카라|폼클렌징|클렌징폼',
    '클렌징오일|염색약|손소독제|체온계|목도리|장갑|속옷|팬티|잠옷|스타킹|벨트|넥타이|정장|자켓|재킷|니트|청바지|후드티',
    '맨투맨|셔츠|귀걸이|팔찌|거울|러그|카펫|매트리스|책장|서랍장|프린터|프린터잉크|복사지|지우개|형광펜|포스트잇|편지지',
    '우표|보조배터리|스피커|공유기|만화책|소설책|색연필|크레파스|스케치북|기차표|콘서트표'
  ].join('|') + ')$');
  // 말로 자주 나오지만 냉장고에 넣지 않는 물건
  var THINGS = /^(?:옷|티셔츠|바지|치마|원피스|코트|패딩|점퍼|신발|운동화|구두|슬리퍼|가방|지갑|모자|목걸이|반지|시계|안경|우산|책|문제집|공책|볼펜|연필|핸드폰|휴대폰|폰|스마트폰|아이폰|갤럭시폰|노트북|컴퓨터|태블릿|아이패드|이어폰|에어팟|헤드폰|키보드|마우스|모니터|텔레비전|티비|카메라|게임기|게임|자전거|자동차|오토바이|집|땅|주식|코인|복권|로또|꽃|화분|꽃다발|약|감기약|두통약|소화제|밴드|파스|침대|이불|베개|의자|책상|소파|커튼|냉장고|세탁기|청소기|에어컨|선풍기|가습기|전자레인지|에어프라이어|오븐|화장품|립스틱|선크림|향수|비누|표|티켓|기차표|비행기표|그릇|컵|냄비|프라이팬|후라이팬|칼|도마)$/;

  /**
   * 재료의 일부나 상태를 말한 것을 버리거나 먹은 일로 듣지 않게. 명령이나 바꾼 문장, 상관없으면 받은 그대로
   * '양파 껍질 버렸어'·'두부 물 갈아 줬어'·'시금치 다듬어 놨어' → 그대로 두기 / '감자 싹 났어'·'김치 시어졌어' → 어떻게 할지 알려 주기
   */
  function stateSay(text, ctx) {
    if (!ctx.presets) return text;
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (t.length > 50 || /[?？]$/.test(t)) return text;
    var food = function (w) { return foodPreset(w, ctx.presets) ? w : (w = w.replace(/(?:을|를|은|는|이|가)$/, '')) && foodPreset(w, ctx.presets) ? w : null; };
    var stock = function (w) { var k = canonical(w, ctx.synonyms), n = normalize(w); return (ctx.items || []).filter(function (it) { return canonical(it.name, ctx.synonyms) === k || normalize(it.name).indexOf(n) === 0; })[0]; };
    var keep = function (w) { return { intent: 'keep-as-is', names: [w], text: text }; }, end = '(?:어|어요|다|네|네요|음|습니다)$';
    if ((m = /^(?:(?:집에|집으로) )?(?:오는 길에|오다가|오는데|들르는 길에|지나가다가?|지나는 길에) (.+(?:샀|사 ?왔|사 ?와|사다 ?줘|사야|사 ?줘).*)$/.exec(t))) return m[1];
    if ((m = new RegExp('^(\\S+) (?:껍질|껍데기|물|국물|씨|꼭지|뿌리|심|봉지|팩|병|통|뚜껑|용기|포장지?|비닐)(?:을|를|은|는|만)? (?:다 |좀 )?(?:버렸|갈았|갈아 ?줬|갈아 ?놨|따라 ?버렸|벗겼|벗겨 ?놨|벗겨 ?버렸|뗐|떼어 ?버렸|제거했)' + end).exec(t)) && food(m[1])) return keep(food(m[1]));
    if ((m = new RegExp('^(\\S+) (?:(?:물|소금물|찬물)에 )?(?:다 |좀 |미리 )?(?:담가|다듬어|썰어|다져|씻어|깎아|손질해|옮겨 ?담아|양념해|양념에 재워|재워|까|갈아)(?:서)? ?(?:놨|놓았|뒀|두었)' + end).exec(t) || new RegExp('^(\\S+) (?:옮겨 ?담았|손질했|다듬었|씻었|양념했)' + end).exec(t)) && food(m[1]) && stock(food(m[1]))) return keep(food(m[1]));
    if ((m = /^(\S+(?: [0-9]+\S*)?) (?:썰어서?|다져서?|씻어서|다듬어서|손질해서|나눠서|데쳐서|갈아서|까서) ?(?:다 )?(얼렸|얼려 ?(?:놨|뒀)|냉동했)(어|어요|다|음)$/.exec(t)) && food(m[1].split(' ')[0])) return m[1] + ' ' + m[2] + m[3];
    if ((m = new RegExp('^(\\S+) (?:상한|쉰|맛이? 간|이상한) (?:것|거|듯) ?(?:같아서|해서) (?:그냥 |다 )?버렸' + end).exec(t)) && food(m[1])) return food(m[1]) + ' 버렸어';
    if ((m = /^(\S+) (?:쉰|맛이? 간) (?:것|거) ?(?:같아|같은데|같네)(?:요)?$/.exec(t)) && food(m[1])) return { intent: 'item-ask', names: [(stock(food(m[1])) || (ctx.items || []).filter(function (it) { return normalize(it.name) === '남은' + normalize(food(m[1])); })[0] || { name: food(m[1]) }).name], ask: 'spoiled', text: text };
    // 음식이 아닌 물건은 재료로 넣지 않아요. 생활용품을 다 썼다고 하면 장보기에 담아요.
    var home = function (w) { return (ctx.nonFood || []).indexOf(w) >= 0; };
    if ((m = new RegExp('^(\\S+?)(?:을|를|도)? (?:새로 |또 |하나 |한 개 )?(?:샀|사 ?왔|왔|도착했|받았|선물 ?받았)' + end).exec(t)) && (THINGS.test(m[1]) || THING_MORE.test(m[1]) || home(m[1])) && !stock(m[1]) && !food(m[1])) {
      // 장보기에 적어 둔 휴지를 샀으면 샀다고 표시해요.
      var listed = (ctx.shopping || []).some(function (q) { return normalize(shopParts(q).name) === normalize(m[1]); });
      return { intent: listed ? 'shop-done' : 'nonfood', names: [m[1]], text: text };
    }
    if ((m = new RegExp('^(\\S+?)(?:을|를|도)? (?:다|거의 다) (?:썼|쓴 ?것 ?같)' + end).exec(t)) && home(m[1]) && !stock(m[1])) return m[1] + ' 떨어졌어';
    if (/^(?:가방|주머니|지갑|서랍|옷장|신발장|세탁기|건조기|차|트렁크|화분|꽃|나무|어항)에 .+(?:넣|줬|뒀|놨|놓)\S*$/.test(t) || /^(?:고양이|강아지|멍멍이|냥이|개|새|물고기|햄스터)(?:한테|에게)? (?:밥|간식|사료|물)(?:을|를)? (?:줬|먹였|챙겨 ?줬)\S*$/.test(t)) return { intent: 'unknown', text: text };
    if (/^(?:비|눈|문자|전화|연락|답장|메일|편지|카톡|소식|월급|손님)(?:가|이)? (?:많이 |또 )?왔(?:어|어요|다|음)$/.test(t)) return { intent: 'unknown', text: text };
    // '오븐에 피자 넣었어'는 냉장고에 넣은 게 아니라 데우거나 굽는 거예요.
    if ((m = new RegExp('^(?:전자레인지|전자렌지|오븐|에어프라이어|에프|토스터|토스터기|밥솥|냄비|프라이팬|후라이팬|찜기)에 (?:(\\S+?)(?:을|를)? )?(?:넣었|넣어 ?놨|돌렸|구웠|데웠|올렸)' + end).exec(t))) {
      var hot = m[1] && food(m[1]), hs = hot && (stock(hot) || stock('냉동' + hot));
      if (!hot) return { intent: 'unknown', text: text };
      return hs ? { intent: 'eat', names: [hs.name], amount: 1, cooked: true, small: true, text: text } : { intent: 'search', names: [hot], gone: true, text: text };
    }
    // 다녀왔다는 말: 장 보러 갔으면 산 것을 묻고, 다른 곳이면 재료로 넣지 않아요.
    var CAME = '(?:다녀 ?왔|갔다 ?왔|갔다가 ?왔)(?:어|어요|다|음|습니다)$';
    if (/^(?:택배|배달|장바구니|주문한 ?(?:거|것)|시킨 ?(?:거|것))(?:가|이)? 왔(?:어|어요|다|음)$/.test(t) || new RegExp('^(?:마트|시장|슈퍼|편의점|이마트|홈플러스|롯데마트|코스트코|트레이더스|하나로마트|장보러|장 ?보러)(?:에|을|를)? ?' + CAME).test(t)) return '장 보고 왔어';
    if ((m = new RegExp('^(\\S+)(?:을|를)? 사러 ' + CAME).exec(t)) && food(m[1])) { var went = parseVoiceCommand(food(m[1]) + ' 샀어', ctx); return went && went.intent === 'add' ? { intent: 'confirm', cmd: went, text: text } : text; }
    if (new RegExp('^\\S+(?: \\S+)? ' + CAME).test(t) || /^\S+(?: \S+)?고 왔(?:어|어요|다|음)$/.test(t) && !/장 ?보고/.test(t) && !/(사|챙기|가지|받|담|들)고 왔/.test(t) || /^(?:집에|집|회사에?|학교에?|엄마|아빠|남편|아내|와이프|언니|누나|오빠|형|동생|친구|손님|아이|애들|아들|딸|할머니|할아버지|시어머니|장모님)(?:가|이|들)? 왔(?:어|어요|다|음)$/.test(t)) return { intent: 'unknown', text: text };
    if ((m = /^(.+) 사 ?(?:줘|주라|줄래|다오)(?:요)?$/.exec(t)) && food(m[1].split(' ')[0])) return m[1] + ' 사야 돼';
    // 싹·시듦·익음
    if ((m = new RegExp('^(\\S+) (?:다 |좀 |너무 |벌써 |조금 )*(?:(싹)이? ?났|(시들|시들해졌|물러졌|물렁해졌|물컹해졌|물렀|무르|까매졌|멍들|말랐|쭈글쭈글해졌)었?|(익|시어졌|시었|셔졌)었?)' + end).exec(t) || /^(\S+) (?:다 |좀 |너무 |벌써 )*()()(셔|시어|익었어)(?:요)?$/.exec(t)) && food(m[1])) return { intent: 'item-ask', names: [/[가-힣]{2,}[이가]$/.test(m[1]) && food(m[1].slice(0, -1)) || food(m[1])], ask: m[2] ? 'sprout' : m[4] && food(m[1]) === '김치' ? 'sour' : 'tired', text: text };
    if ((m = /^(?:제일|가장) 오래된 (\S+) (버렸|버림).*$/.exec(t)) && food(m[1])) return food(m[1]) + ' 버렸어';
    if ((m = /^(\S+) (?:조금|요만큼|쪼끔|찔끔)밖에 (?:안 남았|없)(?:어|어요|네|다)$/.exec(t)) && food(m[1])) return food(m[1]) + ' 얼마 안 남았어';
    if ((m = /^(\S+?) ?(?:통|병|팩)?(?:이|가)? (?:텅 |다 )?비었(?:어|어요|네|다)$/.exec(t)) && food(m[1])) return food(m[1]) + ' 떨어졌어';
    if ((m = /^(\S+) (반|절반|조금) 남겨서 (?:냉장고|냉장실)에 (?:넣|다시 넣)었(?:어|어요|다)$/.exec(t)) && food(m[1]) && stock(food(m[1]))) return food(m[1]) + ' 반 남았어';
    return text;
  }

  // 음력 명절(양력 날짜)
  var SEOLLAL = ['2026-02-17', '2027-02-07', '2028-01-27', '2029-02-13', '2030-02-03', '2031-01-23', '2032-02-11', '2033-01-31', '2034-02-19', '2035-02-08'];
  var CHUSEOK = ['2026-09-25', '2027-09-15', '2028-10-03', '2029-09-22', '2030-09-12', '2031-10-01', '2032-09-19', '2033-09-08', '2034-09-27', '2035-09-16'];

  /** 명절·절기와 그날 먹는 음식. 그 해의 날짜로 돌려줘요(날짜순) */
  function festiveYear(year) {
    var y = String(year), day = 86400000, iso = function (t) { return new Date(t).toISOString().slice(0, 10); };
    var out = [], put = function (key, name, emoji, date, dishes, early) { if (date) out.push({ key: key, name: name, emoji: emoji, date: date, dishes: dishes, early: early }); };
    var of = function (list) { return list.filter(function (d) { return d.slice(0, 4) === y; })[0]; };
    var sl = of(SEOLLAL), cs = of(CHUSEOK);
    put('newyear', '새해 첫날', '🌅', y + '-01-01', ['떡국', '만둣국'], 4);
    put('seollal', '설날', '🧧', sl, ['떡국', '잡채', '동그랑땡', '갈비찜'], 5);
    // 정월대보름은 설날부터 보름째 날이에요.
    put('fullmoon', '정월대보름', '🌕', sl && iso(Date.parse(sl) + 14 * day), ['시금치나물', '콩나물무침', '무생채'], 3);
    // 복날: 하지 뒤 세 번째·네 번째 경일, 입추 뒤 첫 경일(경일은 열흘마다 와요)
    var gyeong = function (t) { return (((t - Date.UTC(2024, 6, 15)) / day) % 10 + 10) % 10 === 0; };
    var next = function (t) { while (!gyeong(t)) t += day; return t; };
    var first = next(Date.UTC(Number(year), 5, 21)) + 20 * day, bok = ['삼계탕', '닭볶음탕', '수박화채'];
    put('bok1', '초복', '🐔', iso(first), bok, 2);
    put('bok2', '중복', '🐔', iso(first + 10 * day), bok, 2);
    put('bok3', '말복', '🐔', iso(next(Date.UTC(Number(year), 7, 7))), bok, 2);
    put('chuseok', '추석', '🌾', cs, ['잡채', '애호박전', '동그랑땡', '갈비찜'], 5);
    // 동지: 2028년부터는 4로 나눈 나머지가 0·1인 해에 21일
    put('dongji', '동지', '🌙', y + '-12-' + (Number(year) >= 2028 && Number(year) % 4 < 2 ? '21' : '22'), ['팥죽'], 3);
    put('xmas', '크리스마스', '🎄', y + '-12-25', ['스테이크', '크림파스타', '밀푀유나베'], 3);
    return out.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }
  /** 오늘부터 다가오는 날들. key를 주면 그날 하나만('bok'은 세 복날 중 가까운 것) */
  function festiveNext(today, key) {
    var y = Number(today.slice(0, 4));
    var list = festiveYear(y).concat(festiveYear(y + 1)).filter(function (f) { return f.date >= today && (!key || f.key === key || (key === 'bok' && /^bok/.test(f.key))); })
      .map(function (f) { return Object.assign({ left: daysBetween(today, f.date) }, f); });
    return key ? list[0] || null : list;
  }
  var FESTIVE_SHORT = { newyear: '새해', fullmoon: '대보름', xmas: '성탄절' };
  /** 그 날짜가 명절·절기면 { …, short } 아니면 null */
  function festiveOn(date) {
    if (!isISODate(date)) return null;
    var f = festiveYear(Number(date.slice(0, 4))).filter(function (x) { return x.date === date; })[0];
    return f ? Object.assign({ short: FESTIVE_SHORT[f.key] || f.name }, f) : null;
  }
  /**
   * 식단 기간에 든 명절에 그날 음식 하나씩: 살 재료가 둘을 넘지 않는 것 가운데 적게 사도 되는 것부터.
   * 새해·설날·추석은 첫 끼, 나머지는 마지막 끼니. 정해 둔 끼니(fixed)와 지난 끼니는 건드리지 않아요.
   * opts: planMeals와 같아요. 반환: [{ slot, date, name, emoji, recipeId, dish }]
   */
  function festivePlan(opts) {
    var meals = normalizeMeals(opts.meals), pool = opts.pickFrom || opts.recipes, out = [], fixed = opts.fixed || {};
    for (var d = 0; d < opts.days; d++) {
      var date = addDays(opts.start, d), f = festiveOn(date);
      if (!f) continue;
      var on = meals.map(function (m) { return fixed[slotKey(date, m)]; });
      var dishes = pool.filter(function (r) { return f.dishes.indexOf(r.name) >= 0; });
      if (dishes.some(function (r) { return on.indexOf(r.id) >= 0; })) continue; // 벌써 정해 뒀어요
      var free = meals.filter(function (m) { return !Object.prototype.hasOwnProperty.call(fixed, slotKey(date, m)) && !(d === 0 && (opts.passed || []).indexOf(m) >= 0); });
      if (!free.length) continue;
      var meal = /^(?:newyear|seollal|chuseok)$/.test(f.key) ? free[0] : free[free.length - 1], slot = slotKey(date, meal);
      var best = matchRecipes(dishes, opts.items, date, opts.soonDays, opts.synonyms).filter(function (m) { return m.missing.length <= 2 && ((opts.skip || {})[slot] || []).indexOf(m.recipe.id) < 0; })
        .sort(function (a, b) { return a.missing.length - b.missing.length || f.dishes.indexOf(a.recipe.name) - f.dishes.indexOf(b.recipe.name); })[0];
      if (best) out.push({ slot: slot, date: date, name: f.name, emoji: f.emoji, recipeId: best.recipe.id, dish: best.recipe.name });
    }
    return out;
  }
  var FESTIVE_WORD = { '새해 첫날': 'newyear', '새해': 'newyear', '신정': 'newyear', '설날': 'seollal', '설': 'seollal', '구정': 'seollal', '정월대보름': 'fullmoon', '정월 대보름': 'fullmoon', '대보름': 'fullmoon', '초복': 'bok1', '중복': 'bok2', '말복': 'bok3', '복날': 'bok', '추석': 'chuseok', '한가위': 'chuseok', '동지': 'dongji', '크리스마스': 'xmas', '성탄절': 'xmas' };
  /** '설날에 뭐 해 먹지'·'추석 음식 재료 사야 돼'·'복날 언제야' */
  function festiveSay(text, ctx) {
    var raw = String(text || '').replace(/\s+/g, ' ').trim(), t = raw.replace(/[.!~?？]+$/, ''), m;
    if (!isISODate(ctx.today) || t.length > 40) return null;
    m = /^(새해 첫날|새해|신정|설날|설|구정|정월 ?대보름|대보름|초복|중복|말복|복날|추석|한가위|동지|크리스마스|성탄절)(?:에|에는|엔|은|이|날|날에)? ?(.+)$/.exec(t);
    var key = m && FESTIVE_WORD[m[1]];
    if (!key) return null;
    var when = /^(?:은 |이 )?(?:언제(?:야|지|예요|더라|니)?|며칠(?:이야|이지|남았어| 남았어)?|몇 ?일(?:이야| ?남았어)|얼마나 남았어|몇 월 며칠이야)$/.test(m[2]);
    if (when || /^(?:뭐|뭘) ?(?:해 ?)?(?:먹(?:지|을까|어|어야 ?(?:돼|해)|는 ?날이야)|하지|할까|만들지|만들까)$|^(?:음식|요리)(?:은|는|으로|을)? ?(?:뭐(?: ?(?:해|하지|할까|있어|야|먹어|해 ?먹지|만들지))?|추천(?:해 ?줘)?|준비(?:하자|해야 ?(?:돼|해))?|알려 ?줘|재료 ?(?:사야 ?(?:돼|해)|담아 ?줘|뭐 ?사야 ?(?:돼|해)|알려 ?줘))$|^(?:준비|상차림)(?:하자|해야 ?(?:돼|해)| 도와줘)?$/.test(m[2])) return { intent: 'festive', key: key, when: when, text: raw };
    return null;
  }

  /**
   * '한 단계씩 따라 하기' 화면에서만 쓰는 짧은 말. at: {i: 지금 단계(0부터), n: 단계 수}. 상관없는 말이면 null
   * '했어'·'넘어가' → 다음, '뒤로' → 이전, '3단계' → 그 단계, '두부 넣었어' → 냄비에 넣은 말이라 냉장고는 그대로
   */
  function stepSay(text, at) {
    var raw = String(text || '').trim(), m;
    var t = raw.replace(/[\s.,!~?？]+/g, '').replace(/^(?:자|이제|그럼|음)(?=.{2})/, '').replace(/(어|야|돼|해|줘|지|네|게|가|뭐)요$/, '$1').replace(/예요$|이에요$/, '이야').replace(/이?요$/, '');
    if (!t || t.length > 20) return null;
    var show = '(?:로|으로|은|는|를|을)?(?:다시)?(?:가|가자|가줘|돌아가|돌아가줘|넘어가|넘어가줘|넘겨줘|뭐야|뭐|뭐해|뭐하지|뭐해야돼|뭐하면돼|어떻게해|보여줘|알려줘|읽어줘|말해줘|들려줘)?$';
    var is = function (p) { return new RegExp('^(?:' + p + ')' + show).test(t); };
    var asked = /[?？]\s*$/.test(raw), last = at.i >= at.n - 1;
    if (/^(?:요리)?(?:다)?(?:만들었|완성했|완성됐|완성)(?:어|다)?$|^요리(?:다)?(?:했|끝났|끝냈)(?:어|다)$|^요리끝$/.test(t)) return asked ? null : { op: 'finish' };
    if (/^다?(?:했|됐|끝났|끝냈|넣었|섞었|볶았|끓였|익었|구웠|썰었|부었|풀었|담았|삶았|데쳤|씻었)(?:어|다|음|습니다)$/.test(t)) return asked ? { op: 'repeat' } : { op: last ? 'finish' : 'next' };
    if (is('그?다음(?:단계|거|건|순서|에|엔|에는)?') || /^(?:넘어가|넘겨)(?:자|줘|도돼)?$|^(?:이제)?(?:뭐해|뭐하지|뭐해야돼|뭐하면돼|어떻게해)$|^계속(?:해|해줘)?$|^(?:오케이|응|네|어|그래|좋아|알았어|알겠어)$/.test(t)) return { op: 'next' };
    if (is('뒤|이전(?:단계|거)?|전단계|전에거|앞단계|앞에거|앞|바로전|아까거')) return { op: 'prev' };
    if (is('맨?처음|첫단계|첫번째단계|첫번째') || /^처음부터(?:다시)?$/.test(t)) return { op: 'first' };
    if (is('맨?마지막(?:단계)?')) return { op: 'goto', to: at.n - 1 };
    if (is('다시|한번더|다시한번|지금단계|이번단계') || /^뭐라고(?:했지|했어|그랬어|하지)?$|^(?:못들었어|안들려|안들렸어)$/.test(t)) return { op: 'repeat' };
    if (/^(?:총|지금|모두|전부)?몇단계(?:야|이야|지|남았어|남았지|더남았어|까지있어|까지야|더해야돼|더있어)?$/.test(t)) return { op: 'where' };
    var nums = ['한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
    if ((m = /^(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)(?:단계|번째단계|번단계|번째)(.*)$/.exec(t)) && new RegExp('^' + show).test(m[2])) return { op: 'goto', to: (Number(m[1]) || nums.indexOf(m[1]) + 1) - 1 };
    if (/^(?:재료|양념)(?:는|은|가|이|를|을)?(?:다시)?(?:(?:뭐|얼마나|몇).{0,10}|알려줘|보여줘|읽어줘|말해줘)?$/.test(t) && !/없|떨어|사야|살|있/.test(t)) return { op: 'ings' };
    if (/^(?:지금)?몇인분(?:이야|이지|인데|야)?$/.test(t)) return { op: 'servings' };
    if (/^타이머(?:좀)?(?:켜|맞춰|시작|시작해|해|눌러)?(?:줘)?$|^시간(?:좀)?(?:재|맞춰|켜)(?:줘)?$/.test(t)) return { op: 'timer' };
    if (/(?:넣었|섞었|볶았|끓였|익었|구웠|썰었|부었|풀었|담았|삶았|데쳤|씻었)(?:어|다)$/.test(t) && !asked && !/냉장|냉동|실온|김치냉장고|장바구니|장보기|목록|안넣|못/.test(t)) return { op: 'doing' };
    return null;
  }

  /**
   * 요리에 쓴 재료를 새로 넣거나 전부 지우지 않게. 상관없는 말이면 null
   * '양파 하나 넣고 볶음밥 했어'·'계란말이 계란 3개로 했어' → 쓴 만큼 빼기 / '라면에 계란 넣어 먹었어'·'라면 끓였어' → 한 번 쓸 만큼만 / '식당에서 된장찌개 먹었어' → 외식
   */
  function cookSay(text, ctx) {
    if (!ctx.presets) return null;
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (t.length > 50 || /[?？]|(안|못) /.test(t)) return null;
    var isDish = function (w) { var n = normalize(w); return (ctx.recipes || []).some(function (q) { return normalize(q.name) === n; }) || COOKED.test(n) || COOKED_IF_HOME.test(n) || /(볶음밥|비빔밥|김밥|덮밥|카레|샐러드|샌드위치|토스트|스파게티|파스타|라면|국수|우동|떡볶이|부침개|전|찜|말이|프라이)$/.test(n); };
    var stock = function (w) { var k = canonical(w, ctx.synonyms), n = normalize(w); return (ctx.items || []).filter(function (it) { return canonical(it.name, ctx.synonyms) === k || normalize(it.name).indexOf(n) === 0; })[0]; };
    var done = '(?:했|해 ?먹었|만들었|만들어 ?먹었|끓였|끓여 ?먹었|볶았|볶아 ?먹었|부쳤|부쳐 ?먹었|구웠|구워 ?먹었)(?:어|어요|다|음|습니다)$';
    // 밖에서 먹은 요리는 냉장고 재료를 쓰지 않았어요
    if ((m = /^(?:(?:오늘|어제|점심에|저녁에|아침에) )?(?:밖|식당|분식집|맛집|가게|휴게소|구내식당|급식실|카페|포장마차|친구네|친구 ?집|시댁|친정|본가)에서 (\S+(?: \S+)?) 먹(?:었|고 왔)(?:어|어요|다|음|습니다)$/.exec(t)) || (m = /^(\S+(?: \S+)?) (?:밖|식당|분식집|휴게소)에서 먹(?:었|고 왔)(?:어|어요|다|음|습니다)$/.exec(t))) {
      var out = m[1].replace(/(?:을|를)$/, '');
      return isDish(out) && !stock(out) ? { intent: 'eat-out', name: out, text: text } : null;
    }
    // '된장찌개랑 계란말이 했어' → 두 요리를 함께 기록
    if ((m = new RegExp('^(.+?)(?:을|를|도)? ' + done).exec(t))) {
      var parts = m[1].split(/(?:이랑|랑|하고|과|와|,| (?:끓이|만들|볶|굽|부치|하)고) */), recs = parts.map(function (w) { var n = normalize(w.replace(/(?:을|를|도)$/, '')); return (ctx.recipes || []).filter(function (q) { return normalize(q.name) === n; })[0]; });
      if (parts.length > 1 && parts.length < 5 && recs.every(function (q, i) { return q && recs.indexOf(q) === i && !stock(q.name); })) return { intent: 'cook', recipeId: recs[0].id, name: recs[0].name, more: recs.slice(1).map(function (q) { return q.id; }), read: false, text: text };
    }
    // '시금치 데쳤어'·'식빵 태웠어'·'커피 쏟았어': 있으면 한 번 쓸 만큼만, 없으면 없다고 말해요
    if ((m = /^(\S+?)(?:을|를)? (?:다 )?(데쳤|쪘|구웠|삶았|튀겼|태웠|태워 ?먹었|쏟았|엎질렀|엎었|흘렸)(?:어|어요|다|네|음|습니다)$/.exec(t)) && foodPreset(m[1], ctx.presets) && !isDish(m[1])) {
      var lost = /^(태|쏟|엎|흘)/.test(m[2]), st = stock(m[1]);
      if (!st) return { intent: 'search', names: [m[1]], gone: true, text: text };
      if (lost) return / 다 /.test(t) ? { intent: 'waste', names: [st.name], text: text } : { intent: 'waste', names: [st.name], amount: 1, cooked: true, small: true, text: text };
    }
    var AMT = '(?:[0-9]+(?:\\.[0-9]+)?|한|두|세|네|다섯|여섯|반) ?(?:개|알|모|팩|봉지|봉|병|캔|장|단|마리|통|조각|줄|g|그램|kg)(?: ?반)?|하나|둘|셋|넷|반';
    var use = new RegExp('^(.+ (?:' + AMT + ')) ?(?:으로|로|넣고|넣어서|넣어|써서|가지고) (\\S+(?: \\S+)?) ' + done).exec(t), pre = null;
    if (!use && (pre = new RegExp('^(\\S+) (.+ (?:' + AMT + ')) ?(?:으로|로|넣고|넣어서|넣어|써서|가지고) ' + done).exec(t))) use = [pre[0], pre[2], pre[1]];
    if (use && isDish(use[2].replace(/(?:을|를)$/, '')) && (foodPreset(use[1].split(' ')[0].replace(/(?:을|를)$/, ''), ctx.presets) || stock(use[1].split(' ')[0]))) {
      var r = parseVoiceCommand(use[1] + ' 썼어', ctx);
      if (r && /^(eat|search)$/.test(r.intent)) { r.text = text; return r; }
    }
    // 양을 말하지 않으면 한 번 쓸 만큼만
    var one = (m = /^(\S+)에 (?:다가? )?(\S+?)(?:을|를|도)? (?:넣어|얹어|올려|곁들여|타|발라|뿌려|찍어|싸|말아|비벼)서? ?(?:먹었|마셨|끓였)(?:어|어요|다|음|습니다)$/.exec(t)) && !/(냉장|냉동|실온|통|장|함)/.test(m[1]) ? m[2] : (m = /^(라면|국수|소면|우동|파스타|스파게티|만두|냉동만두|떡국떡|칼국수)(?:을|를)? (?:하나 )?(?:끓였|삶았)(?:어|어요|다|음|습니다)$/.exec(t)) ? m[1] : null;
    // 라면도 냉장고에 있으면 라면과 계란을 하나씩
    if (one && m && m[2] === one && stock(one) && stock(m[1]) && stock(m[1]) !== stock(one)) {
      var ea = {}, a1 = stock(m[1]).name, b1 = stock(one).name;
      ea[a1] = { cooked: true, small: true }; ea[b1] = { cooked: true, small: true };
      return { intent: 'eat', names: [a1, b1], each: ea, cooked: true, text: text };
    }
    // 한 글자 이름('김')이 다른 재료('김치')에 걸리면 그 재료를 먹은 게 아니에요. 냉장고에 없는 재료는 없다고 알려 줘요.
    var oneP = one && m[2] ? foodPreset(one, ctx.presets) : null;
    if (oneP && normalize(oneP.name) === normalize(one) && stock(one) && normalize(stock(one).name) !== normalize(one) && !itemMatches(stock(one).name, one, ctx.synonyms || {})) return { intent: 'search', names: [oneP.name], gone: true, text: text };
    if (one && !m[2] && !stock(one)) return { intent: 'search', names: [one], gone: true, text: text };
    if (one && stock(one)) return { intent: 'eat', names: [stock(one).name], amount: 1, cooked: true, small: true, text: text };
    if ((m = /^(우유|두유|요거트|요구르트)에 (\S+) (?:타|넣어|말아|부어)서? ?먹었(?:어|어요|다|음)$/.exec(t)) && stock(m[1])) return { intent: 'eat', names: [stock(m[1]).name], amount: 1, cooked: true, small: true, text: text };
    return null;
  }

  /** 해까지 말한 날짜('2028년 3월 5일까지'): 해를 떼고 알아들은 뒤 말한 해를 그대로 적어요. 아니면 null */
  function yearSay(text, ctx) {
    var t = String(text || ''), re = /((?:20)?\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/g, all = t.match(re);
    if (!ctx.presets || !ctx.today || !all || all.length !== 1 || !/(기한|까지)/.test(t)) return null;
    var m = re.exec(t), iso = (m[1].length === 2 ? '20' + m[1] : m[1]) + '-' + pad(Number(m[2])) + '-' + pad(Number(m[3]));
    if (!isISODate(iso)) return null;
    var r = parseVoiceCommand(t.replace(m[0], Number(m[2]) + '월 ' + (Number(m[2]) === 2 && Number(m[3]) === 29 ? 28 : Number(m[3])) + '일'), ctx);
    if (!r || !(r.date || r.expiresAt)) return null;
    if (r.date) r.date = iso; else r.expiresAt = iso;
    r.text = text;
    return r;
  }

  /** 말한 요리 이름 → { id, name } (레시피) 또는 { name, parts } (재료 목록만 아는 요리). 모르면 null */
  function dishFind(w, ctx) {
    var k = normalize(w), rs = ctx.recipes || [], r;
    if (k.length < 2) return null;
    var nk = normalize(recipeNick(w));
    r = rs.filter(function (q) { return normalize(q.name) === k; })[0] || rs.filter(function (q) { return normalize(q.name) === nk; })[0];
    if (!r) {
      var row = (ctx.dishes || []).map(function (l) { return l.split('|'); }).filter(function (c) { return [c[0]].concat((c[2] || '').split(',')).some(function (n) { return n && normalize(n) === k; }); })[0];
      if (row) return { name: row[0], parts: row[1].split(',') };
      var near = rs.filter(function (q) { return normalize(q.name).indexOf(k) === 0; });
      if (near.length === 1) r = near[0];
    }
    return r ? { id: r.id, name: r.name } : null;
  }

  /**
   * 지난 날에 해 먹거나 버린 말: '어제 잡채 했어'·'토요일에 카레 해 먹었어'·'크리스마스에 스테이크 해 먹었어' → 그 말의 명령에 at(날짜)을 붙여요.
   * 두 달보다 오래됐거나 날짜를 모르면 null (원래대로 들어요).
   */
  function pastSay(text, ctx) {
    var pl = pastLead(text, ctx);
    if (!pl || splitVoice(pl.rest, ctx).length !== 1) return null;
    var r = parseVoiceCommand(pl.rest, ctx);
    if (r && r.intent === 'search' && r.made) return Object.assign(r, { text: text }); // '엊그제 카레 만들었어' → 이름은 카레
    // '어제 우유 뜯었어' → 뜯은 날도 어제로(오늘로 적으면 뜯은 뒤 기한이 늘어나요)
    if (r && r.intent === 'opened' && !r.date && !r.undo && (r.names || []).length) return Object.assign(r, { date: pl.at, text: text });
    if (!r || !(/^(?:cook|eat|waste|add)$/.test(r.intent) || (r.intent === 'freeze' && r.done)) || !(r.recipeId || (r.names || r.lines || []).length)) return null;
    return Object.assign(r, { at: pl.at, text: text });
  }

  var GROUP_CAT = { '채소': '채소', '야채': '채소', '과일': '과일', '고기': '육류', '육류': '육류', '해산물': '해산물', '생선': '해산물', '유제품': '유제품', '반찬': '반찬·김치', '음료': '음료', '음료수': '음료', '간식': '간식' };
  /**
   * '두부 빼고 채소 다 버렸어'·'냉장실에 있는 거 다 얼려 줘'처럼 한 묶음을 말한 것 → 어떤 것들인지 보여 주고 물어보는 명령. 상관없으면 null
   */
  function groupSay(t, ctx) {
    if (!ctx.presets || t.length > 60 || /[?？\d]|장보기|쇼핑|살 ?거/.test(t)) return null;
    t = t.replace(/^((?:.+ )?(?:냉장고|냉장실|냉동실|냉동고|팬트리))(?:을|를)? (비웠|비워|치웠|치워|정리했|정리해)/, '$1 다 $2'); // '냉장실 비웠어'
    var m = /^(?:(.+?)(?:만|은|는)? ?(?:빼고|말고|남기고|제외하고)(?:는)? )?(?:(냉장실|냉동실|냉동고|실온|팬트리|냉장고)(?:에|에서)? ?(?:있는|있던|들어 ?있는)? ?)?(?:(채소|야채|과일|고기|육류|해산물|생선|유제품|반찬|음료수?|간식)(?:은|는|을|를|들)?|거|것|재료|음식)? ?(?:(?:나머지(?:는|를)? ?)?(?:다|전부|모두|싹)(?: 다)?) (.+)$/.exec(t);
    if (!m || !(m[1] || m[2] || m[3])) return null;
    var v = m[4], act, to = null, mv = /^(?:(냉동실|냉동고|냉장실|실온|팬트리)(?:에|로|으로) ?(?:옮겨|옮겼|넣어|넣었|보내|보냈|둬|뒀)|(얼려|얼렸))(?: ?(?:줘|주세요|둬|놔)|어|어요|다|음)*$/.exec(v);
    if (mv) { act = mv[2] || /냉동/.test(mv[1]) ? 'freeze' : 'move'; to = act === 'move' ? (mv[1] === '냉장실' ? 'fridge' : 'pantry') : null; }
    else if (/^(?:먹었|해치웠|마셨|썼)(?:어|어요|다|음)$/.test(v)) act = 'eat';
    else if (/^(?:버렸|상했|썩었)(?:어|어요|다|음)$/.test(v)) act = 'waste';
    else if (/^(?:지워|비워|치워|정리해|비웠|치웠|정리했)(?: ?(?:줘|주세요)|어|어요|다)*$/.test(v)) act = 'both';
    else return null;
    var keep = m[1] ? foodList(m[1].trim(), ctx) : [], loc = { '냉장실': 'fridge', '냉동실': 'freezer', '냉동고': 'freezer', '실온': 'pantry', '팬트리': 'pantry' }[m[2]] || null, cat = m[3] ? GROUP_CAT[m[3]] : null;
    if (!keep || (m[1] && !keep.length)) return null;
    // 묶음 이름만 말했으면('고기 다 먹었어') 그 이름의 재료가 있을 때는 그 재료 이야기예요. '냉장고 다 비웠어'는 따로 들어요.
    if (!m[1] && !loc && !(m[2] === '냉장고' && !cat && /^비웠/.test(v)) && (!cat || m[3] === '고기' || (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(m[3]); }))) return null;
    // '두부 빼고 다 먹었어'처럼 묶음이 없는 말은 원래 규칙이 들어요.
    if (!loc && !cat && act !== 'move' && !(m[2] === '냉장고' && !m[1] && /^비웠/.test(v))) return null;
    return { intent: 'except-ask', names: keep, act: act, to: to, loc: loc, cat: cat, catWord: m[3] || '', done: /얼렸|옮겼|넣었|보냈|뒀/.test(v), text: t };
  }

  var LEFT_AMT = '(?:[0-9]+(?:\\.[0-9]+)?|한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열|반)(?: ?(?:개|알|모|팩|봉지|봉|병|캔|장|단|마리|통|조각|줄|송이|포기|판|토막|덩이|인분|g|그램|kg|키로|킬로|ml|L|리터))?(?: 반)?';
  /**
   * 남은 양을 말한 것 → 재료마다 'OO 두 개 남았어'로 나눈 말들. 상관없으면 null
   * '감자 두 개랑 양파 하나 남았어' → 둘 다 / '계란 다섯 개 남았는데 두 개 먹었어' → 5개로 맞춘 뒤 2개 먹기 / '감자 이제 두 개야'·'감자 2개 남음'
   */
  function leftSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx.presets || t.length > 60 || /[?？]/.test(t)) return null;
    var food = function (w) { return !/ /.test(w) && ((ctx.items || []).some(function (it) { return normalize(it.name) === normalize(w); }) || !!foodList(w, ctx)); };
    var END = '(?:남았(?:어|어요|다|네|음|습니다)|남음|남아 ?있(?:어|어요|음))$', NAME = '(\\S+?)(?:은|는|이|가|도)?';
    // 먹고 난 뒤에 남은 양
    if ((m = new RegExp('^' + NAME + '(?:을|를)? (?:(?:' + LEFT_AMT + ') )?(?:먹고|쓰고|마시고|먹었는데|썼는데|마셨는데) (?:이제 |지금 )?(' + LEFT_AMT + ')(?:만|밖에 안)? ' + END).exec(t)) && food(m[1])) return [m[1] + ' ' + m[2] + ' 남았어'];
    if ((m = new RegExp('^' + NAME + ' (' + LEFT_AMT + ') 남(?:았는데|아서|았었는데) (?:(?:오늘|방금|아까|거기서) )?(' + LEFT_AMT + ') ?(?:를|을)? ?((?:먹었|썼|마셨|버렸)(?:어|어요|다|음|습니다))$').exec(t)) && food(m[1])) return [m[1] + ' ' + m[2] + ' 남았어', m[1] + ' ' + m[3] + ' ' + m[4]];
    if ((m = new RegExp('^' + NAME + ' (?:이제|지금은?) (' + LEFT_AMT + ')(?: ?(?:야|이야|예요|이에요|뿐이야|뿐이에요|뿐)|(?:밖에|만) (?:없어|없어요|있어|있어요|남았어|안 남았어))$').exec(t)) && food(m[1])) return [m[1] + ' ' + m[2] + ' 남았어'];
    var DID = '((?:먹었|썼|마셨|버렸|상했|썩었|깨졌|얼렸)(?:어|어요|다|음|습니다))$';
    // '감자 다섯 개에서 두 개 먹었어' → 두 개만 먹었어요
    if ((m = new RegExp('^' + NAME + ' (?:' + LEFT_AMT + ') ?(?:에서|중에서?|중) (' + LEFT_AMT + ')(?:만|를|을|가|이)? ' + DID).exec(t)) && food(m[1])) return [m[1] + ' ' + m[2] + ' ' + m[3]];
    // '우유 두 팩 사고 하나 먹었어'·'계란 한 판 사서 두 개 먹었어' → 산 것을 넣고 먹은 만큼 빼요
    if ((m = new RegExp('^' + NAME + ' (' + LEFT_AMT + ') (?:사고|사서|사 ?와서|샀는데|사 ?왔는데) (?:벌써 |바로 |거기서 |그중에 )?(' + LEFT_AMT + ')(?:만|를|을|는|은)? ((?:먹었|썼|마셨)(?:어|어요|다|음|습니다))$').exec(t)) && food(m[1])) return [m[1] + ' ' + m[2] + ' 샀어', m[1] + ' ' + m[3] + ' ' + m[4]];
    // '감자랑 양파 두 개씩 있어' → 집에 있는 것이면 각각 그 개수로
    if (/씩 있(?:어|어요|음)$/.test(t) && (m = new RegExp('^(.+?) ' + LEFT_AMT + '씩 있(?:어|어요|음)$').exec(t))) {
      var each = foodList(m[1], ctx);
      return each && each.length > 1 && each.every(function (n) { return (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(n); }); }) ? [t.replace(/ 있(?:어|어요|음)$/, ' 남았어')] : null;
    }
    // 집에 있는 재료 여럿을 '있어'로 말하면 그 개수로 맞춰요
    if (/ 있(?:어|어요|음)$/.test(t) && !/남아 ?있/.test(t)) {
      var t2 = t.replace(/(?:만)? 있(?:어|어요|음)$/, ' 남았어'), l2 = amtList(t2.replace(/ 남았어$/, ''), food);
      return l2 && l2.length > 1 && l2.every(function (x) { return (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(x[0]); }); }) ? l2.map(function (x) { return x.join(' ') + ' 남았어'; }) : null;
    }
    // 여러 재료
    if (!new RegExp('^(.+) (?:' + LEFT_AMT + ')(?:만|씩)? ' + END).test(t) || /씩 /.test(t)) return null;
    var out = amtList(t.replace(new RegExp('(?:만)? ' + END), ''), food);
    return out && (out.length > 1 || /남음$|남아 ?있/.test(t)) ? out.map(function (x) { return x.join(' ') + ' 남았어'; }) : null;
  }

  /** '감자 두 개랑 양파는 하나' → [['감자','두 개'], ['양파','하나']]. 모두 '재료 양' 꼴이 아니면 null */
  function amtList(body, food) {
    var out = [], m, one = new RegExp('^(\\S+?)(?:은|는|이|가|도|을|를)? (' + LEFT_AMT + ')(?:만)?(?: ?(?:이랑|랑|하고|과|와|이고)| (?:남고|남았고|있고))?,?(?: 그리고)?(?: |$)');
    while (body) {
      if (!(m = one.exec(body)) || !food(m[1])) return null;
      out.push([m[1], m[2].trim()]); body = body.slice(m[0].length);
    }
    return out.length ? out : null;
  }

  /** '감자 2개 양파 1개 얼렸어' → 쉼표를 넣어 재료마다 양을 지켜요 */
  function freezeList(text, ctx) {
    var m = /^(.+?) ((?:다 )?(?:얼렸|얼려|냉동실(?:에|로) ?(?:넣|옮)).*)$/.exec(String(text || '').replace(/\s+/g, ' ').trim());
    if (!m || !ctx.presets || m[1].length > 50) return text;
    var l = amtList(m[1], function (w) { return !!foodList(w, ctx); });
    return l && l.length > 1 ? l.map(function (x) { return x[0] + ' ' + x[1].replace(/^하나$/, '1개'); }).join(', ') + ' ' + m[2] : text;
  }

  var COOK_AND = { '끓이고': '끓였어', '만들고': '만들었어', '볶고': '볶았어', '부치고': '부쳤어', '비비고': '비볐어', '싸고': '쌌어' };
  /** '된장찌개 끓이고 우유 버렸어' → ['된장찌개 끓였어', '우유 버렸어']. 아니면 null */
  function cookThen(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim(), m = /^(.+?) (끓이고|만들고|볶고|부치고|비비고|싸고)(?: 나서)?,? (?!싶|있|말|나서)(.+)$/.exec(t) || /^(.+?) ((?:끓였|만들었|볶았|부쳤|비볐|했|(?:해|끓여|만들어|볶아|부쳐|싸) ?먹었)는데) (?=.*남[았음])(.+)$/.exec(t);
    if (!m || !ctx.recipes || !ctx.presets || t.length > 60 || /[?？]/.test(t)) return null;
    var first = m[1] + ' ' + (/카레$/.test(m[1]) ? '해 먹었어' : COOK_AND[m[2]] || m[2].replace(/는데$/, '어')), whole = parseVoiceCommand(t, ctx);
    if (whole.intent === 'cook' && whole.more || parseVoiceCommand(first, ctx).intent !== 'cook') return null;
    var rest = splitVoice(m[3].replace(/^남은 (?=\S+ (?:다 )?(?:버|먹|얼|썼))/, ''), ctx);
    return rest.every(function (p) { return !/^(?:unknown|nav|recipe|recommend|help)$/.test(p.intent || parseVoiceCommand(p, ctx).intent); }) ? [first].concat(rest) : null;
  }

  /** '된장찌개 끓이고 남은 건 냉장고에 넣었어'·'카레 해 먹고 남은 거 얼렸어' → 요리 기록에 남은 음식까지 골라 둬요. 아니면 null */
  function cookLeft(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    var m = /^(.+?) (끓이고|만들고|볶고|부치고|비비고|싸고|(?:해|끓여|만들어|볶아|부쳐|싸) ?먹고)(?: 나서)? 남은 ?(?:거|건|것|걸|거는|것은|것을|음식|음식은)(?:은|는)? (?:다 )?(?:(냉장고|냉장실|냉동실|냉동고)에 )?(?:다 )?(넣었|넣어 ?(?:놨|뒀|두었)|보관했|얼렸|얼려 ?(?:놨|뒀))(?:어|어요|다|음|습니다)[.!~]*$/.exec(t);
    if (!m || !ctx.recipes || !ctx.presets || !m[3] && !/얼/.test(m[4])) return null;
    var r = parseVoiceCommand(m[1] + ' ' + (COOK_AND[m[2]] || m[2].replace(/먹고$/, '먹었어')), ctx);
    return r && r.intent === 'cook' && r.recipeId ? Object.assign(r, { leftover: /냉동/.test(m[3] || '') || /얼/.test(m[4]) ? 'freezer' : 'fridge', text: text }) : null;
  }

  /** '어제 두부 먹고 우유 버렸어' → 나눈 말마다 '어제'를 붙여요. 뒤에 '오늘'처럼 다른 날을 말하면 거기부터는 안 붙여요. */
  function pastParts(text, ctx) {
    var pl = pastLead(text, ctx), own = false;
    if (!pl) return null;
    var parts = splitVoice(pl.rest, ctx);
    if (parts.length < 2) return null;
    return parts.map(function (p) {
      if (typeof p !== 'string' || own || (own = /^(?:오늘|방금|아까|지금|내일)(?: |$)/.test(p) || !!pastLead(p, ctx))) return p;
      return pastSay(pl.lead + p, ctx) ? pl.lead + p : p;
    });
  }

  /** 앞에 지난 날이 붙은 지난 일: { at: 날짜, lead: '어제 ', rest: 나머지 말 }. 아니면 null */
  function pastLead(text, ctx) {
    var td = ctx.today, t = String(text || '').replace(/\s+/g, ' ').trim(), m, at = null;
    if (!td || !ctx.presets || t.length > 60 || /[?？]|[0-9일이삼사오육칠팔구십백천만] ?원/.test(t)) return null; // 돈 쓴 말은 가계부가 날짜를 따로 들어요
    m = /^((?:지난 ?주|저번 ?주|지난|저번) )?(엊그저께|엊그제|그저께|그제|어저께|어젯밤|엊저녁|간밤|어제|(?:\d{1,2}|이틀|사흘|나흘|일주일|한 주) ?(?:일 )?전|\d{1,2}월 ?\d{1,2}일|(?:월|화|수|목|금|토|일)요일|크리스마스 ?이브|크리스마스|성탄절|\d{1,3}일 ?전)(?:날)?(?:에|에는|엔)? (.+)$/.exec(t);
    if (!m || /^(?:산|사 ?온|만든|만들어 ?둔|먹던|먹다|남은|남긴|넣은|넣어 ?둔|받은|끓인|해 ?둔|해 ?놓은|장 ?본|요리한|한|거|것|까지)(?: |$)/.test(m[3])) return null;
    // 받침이 ㅆ인 지난 말(먹었·샀·끓였)로 끝날 때만
    var end = /([가-힣])(?:어|어요|다|음|네|네요|지|습니다)?[.!~]*$/.exec(t);
    if (!end || !/ㅆ/.test(end[1].normalize('NFD').replace(/\u11BB/, 'ㅆ')) || /[겠있]/.test(end[1])) return null;
    var w = m[2], dw;
    if (/^(.)요일$/.test(w)) {
      dw = ('월화수목금토일'.indexOf(w[0]) - (new Date(td + 'T00:00:00Z').getUTCDay() + 6) % 7);
      at = addDays(td, /주/.test(m[1] || '') ? dw - 7 : dw >= 0 ? dw - 7 : dw);
    } else if (m[1]) return null;
    else if (/^(?:크리스마스|성탄절)/.test(w)) at = pastDate(/이브/.test(w) ? '12월 24일' : '12월 25일', td);
    else if (/^(?:엊저녁|간밤|어)/.test(w) && !/^엊그/.test(w)) at = addDays(td, -1);
    else at = pastDate(w, td);
    if (!at || at >= td || at < addDays(td, -PAST_MAX)) return null;
    return { at: at, lead: t.slice(0, t.length - m[3].length), rest: m[3] };
  }

  /** 요리 하나로 해 먹기보다 재료나 반찬으로 두고 먹는 것 */
  var KEPT_DISH = /^(삼겹살|깍두기|김장|오이소박이|장조림|멸치볶음|오이무침|진미채볶음|(?:총각|열무|파)김치|동치미|(?:간장|양념)게장|계란장|메추리알장조림|\S+장아찌|고사리나물|도라지무침|숙주나물무침)$/;

  /**
   * 레시피에 없는 요리를 해 먹은 말: '김밥 싸 먹었어'·'햄 빼고 김밥 만들었어'·'김밥이랑 떡볶이 해 먹었어' → 쓴 재료를 고르는 창(cook).
   * '감자 쪄 먹었어'처럼 요리 이름이 아니면 '감자 먹었어'로 바꿔요.
   */
  function ateDishSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m, skip = [];
    if (!ctx.recipes || !ctx.presets || t.length > 50 || /[?？]|(?:^| )(?:안|못) /.test(t)) return text;
    t = t.replace(/^(?:(?:오늘|방금|아까|저녁에?|점심에?|아침에?|저녁으로|점심으로|아침으로|집에서) )+/, '');
    m = /^(.+?)(?:을|를|도)? (했|쌌|만들었|끓였|볶았|부쳤|비볐|(?:해|만들어|싸|끓여|볶아|부쳐|비벼|말아|쪄|삶아|튀겨|데쳐|구워) ?먹었)(?:어|어요|다|음|습니다)$/.exec(t);
    if (!m) return text;
    var body = m[1], stock = function (w) { return (ctx.items || []).some(function (it) { return normalize(it.name).indexOf(normalize(w)) === 0; }); }, sk;
    if ((sk = /^(\S+)(?:에|에서|은|는) (.+?)(?:은|는|을|를|만)? (?:빼고|없이|안 넣고)$/.exec(body)) && dishFind(sk[1], ctx)) { skip = foodList(sk[2], ctx); body = sk[1]; }
    else if ((sk = /^(.+?)(?:은|는|을|를|만)? (?:빼고|없이|안 넣고) (\S.*)$/.exec(body))) { skip = foodList(sk[1], ctx); body = sk[2]; }
    if (!skip) return text;
    var words = dishFind(body, ctx) ? [body] : body.split(/(?:이랑|랑|하고|와|과|,) */).filter(Boolean), ds = words.map(function (w) { return dishFind(w, ctx) || dishFind(w + '이', ctx); });
    if (words.length < 5 && ds.every(function (d, i) { return d && !stock(words[i]) && !stock(d.name) && !KEPT_DISH.test(d.name); }) && ds.some(function (d, i) { return d.parts || /먹었/.test(m[2]) && normalize(d.name) !== normalize(words[i]); })) {
      var ids = ds.map(function (d) { return d.id || 'dish:' + d.name; });
      if (ids.some(function (x, i) { return ids.indexOf(x) !== i; })) return text;
      var out = { intent: 'cook', recipeId: ids[0], name: ds[0].name, read: false, text: text };
      if (ids.length > 1) out.more = ids.slice(1);
      if (skip.length) out.skip = skip;
      return out;
    }
    if (words.length === 1 && !skip.length && !/ /.test(words[0]) && (foodList(words[0], ctx) || COOKED.test(normalize(words[0])) || /..(?:찌개|전골|찜|탕|국|조림|볶음|무침|구이|튀김|국수|파스타|덮밥|비빔밥|볶음밥|리조또|스튜|카레)$/.test(words[0])) && !(ds[0] && ds[0].id) && /^(해|쪄|싸|비벼|말아|튀겨|데쳐) ?먹었$/.test(m[2])) return words[0] + ' 먹었어';
    return text;
  }

  /**
   * 요리 재료를 장보기에 담거나 있는지 묻는 말. 레시피에 없는 요리(김밥·잡채)는 ctx.dishes의 재료 목록을 쓰고, 두 요리는 합쳐요.
   * '김밥 만들 재료 담아 줘' → dish-shop / '된장찌개 만들려면 뭐가 필요해' → recipe-can / '김밥 재료 샀어' → 없던 재료를 넣을지 묻기
   */
  function mealSay(text, ctx) {
    var raw = String(text || ''), t = raw.replace(/\s+/g, ' ').trim().replace(/[.!~?？]+$/, '').replace(/^(?:(?:오늘|내일|모레|이번 주|이번|주말에?|저녁에?|점심에?|아침에?|이따가?|저녁으로) )+/, ''), m, mode;
    if (!ctx.recipes || !ctx.presets) return text;
    if ((m = /^(\S+?)(?:을|를|은|는)? (?:샀는지|샀나|사 ?뒀는지|사 ?놨는지|언제 또 사야|언제 사야)(?: |$)/.exec(t)) && foodList(m[1], ctx)) return { intent: 'search', names: foodList(m[1], ctx), text: raw };
    if (/^식단 재료(?:들)?(?:를|도)?(?: 좀| 다)?(?: 장보기에)?(?: 다)? (?:담아|넣어|추가해|사야)/.test(t)) return { intent: 'plan-shop', text: raw };
    // 쉼표로 나눠 말한 아는 재료들은 붙이지 않고 하나씩 담아요: '소고기, 고사리 장보기에 담아 줘'
    if ((m = /^([^,]+(?:, ?[^,]+)+?)(?:을|를)? (?:장보기에 |장바구니에 )(?:다 )?(?:담아|넣어|추가해)(?: ?줘)?$/.exec(t))) {
      var parts = m[1].split(/, ?/).map(function (w) { return w.trim(); });
      if (parts.every(function (w) { return !/[\s\d]/.test(w) && (findPreset(w, ctx.presets) || moreFood(w, ctx.presets.more)); })) return { intent: 'shop-add', names: parts, text: raw };
    }
    var DO = '(?:(?:만들|끓일|할|해 ?먹을|만들어 ?먹을|볶을|무칠|비빌|싸 ?먹을|구울|구워 ?먹을|해 ?먹게|만들게) )?', PUT = '(?:담아|넣어|추가해|적어|사야|사 ?줘|사자|살래)';
    if ((m = new RegExp('^(.+?) ' + DO + '(?:부족한 |필요한 |없는 |레시피 )?재료(?:들)?(?:를|도|만|부터)?(?: 좀| 다)?(?: 장보기에| 장바구니에| 목록에)?(?: 다)? ' + PUT).exec(t))) mode = 'shop';
    else if ((m = new RegExp('^(.+?)(?:에| 할 ?때| 만들 ?때| 하는 ?데| 만드는 ?데) (?:필요한|들어가는) (?:거|것|재료)(?:들)?(?:을|를|도)?(?: 좀| 다)?(?: 장보기에)? ' + PUT).exec(t))) mode = 'shop';
    else if ((m = /^(.+?)(?:을|를)? (?:하려면|만들려면|끓이려면|해 ?먹으려면|싸려면|할 ?건데|만들 ?건데|해 ?먹을 ?건데|하려는데|만들려는데) (?:뭐가?|뭘|무슨 재료가?|어떤 재료가?|재료가?) ?(?:더 |또 )?(?:필요|사야|있어야|부족|없|사면)/.exec(t))) mode = 'can';
    else if ((m = /^(.+?) 재료(?:가|는)? (?:다 )?(?:뭐가? ?(?:없|부족|모자)|있(?:어|나|지|을까)|충분)/.exec(t)) || (m = /^(.+?)(?:을|를)? (?:만들|해 ?먹을|끓일|할) 수 있(?:어|나|을까|지)/.exec(t))) mode = 'can';
    else if ((m = /^(.+?) 재료(?:들)?(?:를|은|는)? (?:다 |전부 |모두 )?(?:샀|사 ?왔)(?:어|다|음|어요)$/.exec(t))) mode = 'bought';
    else if ((m = /^(.+?) 재료(?:가|는)? (?:뭐|뭘|뭐가) ?(?:야|지|들어가|필요|사야)/.exec(t))) mode = 'what';
    if (!m) return text;
    var dishOf = function (w) { return dishFind(w, ctx); };
    var one = dishOf(m[1]), words = one ? [m[1]] : m[1].split(/(?:이랑|랑|하고|와|과|,) +/), dishes = one ? [one] : words.map(function (w) { return dishOf(w) || dishOf(w + '이'); });
    if (dishes.some(function (d) { return !d; })) {
      // 모르는 요리는 '아귀찜 재료'를 살 것 이름으로 적지 않고 모른다고 알려요.
      if (words.length === 1 && mode === 'shop' && !/ /.test(m[1]) && /..(?:찌개|전골|찜|조림|볶음|무침|구이|튀김|국수|파스타|스파게티|덮밥|비빔밥|볶음밥|리조또|스튜|카레|탕)$/.test(m[1])) return { intent: 'dish-shop', mode: 'unknown', dishes: [{ name: m[1] }], text: raw };
      return text;
    }
    if (dishes.length === 1 && dishes[0].id) {
      if (mode === 'what') return text;
      if (mode !== 'bought') return { intent: mode === 'shop' ? 'recipe-shop' : 'recipe-can', recipeId: dishes[0].id, name: dishes[0].name, text: raw };
    }
    return { intent: 'dish-shop', mode: mode === 'what' ? 'can' : mode, dishes: dishes, text: raw };
  }

  /**
   * 순서로 가리킨 말: '장보기 맨 위 거 지워 줘'·'장보기 두 번째 거 샀어' → 화면에 보이는 그 순서의 이름으로 바꿔요.
   * '방금 넣은 거 얼려 줘' → 2분 안에 말한 재료, '두부 얼릴게' → 얼려 줘, '사과 먹을게' → 먹은 걸로 할지 묻기
   */
  function orderSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx.presets || /[?？]/.test(t)) return text;
    if ((m = /^(?:장보기|쇼핑 ?목록|살 ?거)(?: ?목록)?(?:에서|에|의)? (?:(맨|제일|가장) ?(위|아래|밑|처음|끝|마지막)(?:에)?(?: ?있는)?|(첫|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?번째|([0-9]{1,2}) ?번(?:째)?|(마지막)(에 (?:넣은|담은|적은))?)(?: ?(?:거|것|꺼|줄))?(?:은|는|을|를)? (?:좀 )?(지워|지웠|빼|뺐|없애|삭제해|샀|사 ?왔|담았|체크)/.exec(t))) {
      var shown = ctx.shopOrder || ctx.shopping || [], added = ctx.shopping || [], n = m[3] ? ['첫', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'].indexOf(m[3]) : m[4] ? Number(m[4]) - 1 : m[2] && /위|처음/.test(m[2]) ? 0 : shown.length - 1;
      var hit = m[6] ? added[0] : shown[n]; // 새로 담은 건 목록 맨 앞에 들어가요
      return { intent: /^(샀|사|담았|체크)/.test(m[7]) ? 'shop-done' : 'shop-remove', names: hit ? [hit] : [], text: text };
    }
    if ((m = /^(?:방금|아까|지금) (?:넣은|산|담은|말한) (?:거|것|재료)(?:들)?(?:은|는|을|를)? ((?:(?:다|전부|모두) )?(?:얼려|얼렸|냉동실|냉장실|실온|팬트리).*)$/.exec(t)) && (ctx.lastNames || []).length) return ctx.lastNames.join(', ') + ' ' + m[1];
    if ((m = /^(\S+?)(?:은|는|을|를)? (?:지금 |이제 )?(얼릴|먹을|마실)(?:게|게요|께)$/.exec(t))) {
      var f = foodList(m[1], ctx), have = f && f.length === 1 && (ctx.items || []).some(function (it) { return canonical(it.name, ctx.synonyms) === canonical(f[0], ctx.synonyms); });
      if (have) return m[2] === '얼릴' ? f[0] + ' 얼려 줘' : { intent: 'confirm', cmd: { intent: 'eat', names: f, text: f[0] + ' 먹었어' }, text: text };
    }
    return text;
  }

  /**
   * '빼고·말고·남기고'가 든 말을 거꾸로 듣지 않게. 바로 할 일(명령)이나 바꾼 문장을 돌려주고, 상관없는 말이면 받은 그대로 돌려줘요.
   * '두부 빼고 전부 지워 줘' → 묻기 / '대파 빼고 장보기 다 지워 줘' → 대파만 남기기 / '두부는 그대로 두고 계란 먹었어' → 계란만
   */
  function exceptSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), grp = groupSay(t, ctx);
    if (grp) return grp;
    if (!ctx.presets || /[?？]/.test(t) || !/(빼고|말고|남기고|제외하고|외에|두고|밖에)/.test(t)) return text;
    var foods = function (s) { return foodList(String(s).replace(/(?:만|은|는|을|를)$/, '').trim(), ctx); }, m;
    // '두부 빼고 다 얼렸어'·'두부 빼고 전부 냉동실로 옮겨 줘' → 나머지를 얼릴지 물어봐요
    if ((m = /^(.+?) ?(?:빼고|말고|제외하고|남기고)(?:는)? (?:나머지(?:는|를)? )?(?:다|전부|모두|싹|나머지(?:는|를)?) (?:다 )?(얼렸|얼려|냉동실로|냉동고로|냉장실로|실온으로|팬트리로)(.*)$/.exec(t)) && foods(m[1])) {
      return /^(냉장|실온|팬트리)/.test(m[2]) ? { intent: 'unknown', text: text } : { intent: 'except-ask', names: foods(m[1]), act: 'freeze', done: /얼렸|옮겼|넣었/.test(m[2] + m[3]), text: text };
    }
    // '계란 두 개밖에 안 먹었어' → 두 개만 먹었어
    if ((m = /^(.+ (?:[0-9]+|한|두|세|네|다섯|여섯) ?(?:개|알|모|팩|봉지|봉|병|캔|조각|장|마리|g|그램)|.+ (?:하나|둘|셋|넷))밖에 안 (먹었|마셨|썼|버렸|샀)(어|어요|다|음)$/.exec(t))) return m[1] + '만 ' + m[2] + m[3];
    // '두부 하나 빼고 다 먹었어' → 하나 남았어요
    if ((m = /^(.+) (하나|둘|셋|넷)만? ?(?:빼고|제외하고|남기고) (?:(?:다|전부|모두|싹) )?((?:먹|썼|버렸|마셨).+)$/.exec(t)) && foods(m[1])) {
      var one = (ctx.items || []).filter(function (it) { return canonical(it.name, ctx.synonyms) === canonical(foods(m[1])[0], ctx.synonyms); })[0];
      return m[1] + ' ' + { '하나': 1, '둘': 2, '셋': 3, '넷': 4 }[m[2]] + (one && one.unit && !/^(k?g|m?l)$/i.test(one.unit) ? one.unit : '개') + ' 남기고 다 ' + m[3];
    }
    // 장보기는 재료가 아닌 것(휴지)도 남길 수 있어요. '다'가 없어도 '비워 줘'면 같은 말이에요.
    if ((m = /^(?:(?:장보기|쇼핑 ?목록|살 ?거)(?: ?목록)?(?:에서|에|은|는)? )?(.+?)(?:만|은|는)? ?(?:빼고|말고|남기고|제외하고)(?:는)? (?:(?:장보기|쇼핑 ?목록|살 ?거)(?: ?목록)?(?:에서|은|는|을)? )?(?:(?:나머지(?:는)?|다|전부|모두|싹) )*(?:지워|비워|없애|삭제해).*$/.exec(t)) && /장보기|쇼핑 ?목록|살 ?거/.test(t) && !/\d/.test(m[1])) {
      var left = foods(m[1]) || m[1].split(/(?:이랑|랑|하고|,|과|와) /).map(function (x) { return x.trim(); }).filter(Boolean);
      if (left.length && left.every(function (x) { return !/ /.test(x) || foods(x); })) return { intent: 'shop-clear', except: left, text: text };
    }
    m = /^(?:(장보기|쇼핑 ?목록|살 ?거)(?: ?목록)?(?:에서|에|은|는)? )?(.+?) ?(?:빼고|말고|남기고|남겨 ?두고|제외하고|외에)(?:는|도)? (?:(장보기|쇼핑 ?목록|살 ?거)(?: ?목록)?(?:에서|은|는|을)? )?(?:나머지(?:는|를)? )?(?:다|전부|모두|싹|나머지(?:는|를)?)(?: 다| 전부)? ?(.+)$/.exec(t);
    var keep = m && !/\d|(?:^| )(?:한|두|세|네|하나|둘|셋|넷|반)(?: |$)/.test(m[2]) && foods(m[2]);
    if (keep && keep.length) {
      if ((m[1] || m[3]) && /^(지워|지우|비워|없애|삭제)/.test(m[4])) return { intent: 'shop-clear', except: keep, text: text };
      if (/^샀(어|어요|다|음)$/.test(m[4])) return { intent: 'shop-done-all', except: keep, text: text };
      if (/^(지워|지우|비워|없애|삭제|치워|정리해)/.test(m[4])) return { intent: 'except-ask', names: keep, act: 'both', text: text };
      if (/ ?외에/.test(t) && /^(먹었|썼|버렸|해치웠)/.test(m[4])) return { intent: 'except-ask', names: keep, act: /^버렸/.test(m[4]) ? 'waste' : 'eat', text: text };
      return text;
    }
    // '두부는 그대로 두고 계란 먹었어'·'두부 말고 우유 냉동실로 옮겨 줘' → 뒤엣것만
    if ((m = /^(.+?)(?:은|는)? (?:그대로 |놔 ?|냅 ?|그냥 )(?:두고|놔두고) (.+)$/.exec(t)) && foods(m[1]) && !/^(다|전부|모두|나머지)/.test(m[2])) return m[2];
    if ((m = /^(.+?)(?:은|는)? 말고 (.+(?:얼려|얼렸|옮겨|옮겼).*)$/.exec(t)) && foods(m[1]) && !/^(다|전부|모두|나머지)/.test(m[2])) return m[2];
    // '김치 빼고 볶음밥 해 먹었어' → 냉장고에서 김치를 빼라는 말이 아니에요
    if ((m = /^(.+?)(?:은|는|만)? 빼고 (\S+(?: \S+)?? (?:(?:해|만들어|끓여|볶아|비벼) ?(?:먹었|마셨)|만들어|만들자|해 ?줘).*)$/.exec(t)) && foods(m[1]) && !/식단|추천|요리|메뉴|레시피|반찬|저녁|점심|아침|거(?: |$)/.test(m[2]) && !cookSkip(t, ctx) && !WITHOUT_RE.test(t)) return { intent: 'unknown', text: text };
    return text;
  }

  /**
   * 누가 누구에게 줬는지: '옆집에서 사과 줬어' → 받은 것, '옆집에 사과 줬어'·'계란 2개 나눠 줬어'(냉장고에 있을 때) → 준 것.
   * 계란을 떨어뜨렸다는 말은 깨졌다는 말로 봐요.
   */
  function giveSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!ctx.presets || /[?？]|[0-9만천백]\s*원/.test(t)) return text;
    var egg = /^((?:계란|달걀|메추리알)(?:을|를)?(?: \S+){0,2}) (?:바닥에 )?(?:떨어뜨렸|떨어트렸|떨궜)(?:어|네|다|음|어요)?[.!~]*$/.exec(t);
    if (egg) return egg[1] + ' 깨졌어';
    var m = /^(.+?) (?:(?:보내|나눠|갖다|가져다|싸) ?)?(?:줬|주셨|주었|드렸)(?:어|네|다|음|어요|습니다)?[.!~]*$/.exec(t);
    if (!m) return text;
    var from = /^(\S+?)에서 (.+)$/.exec(m[1]);
    if (from && !/(냉장고|냉장실|냉동실|냉동고|팬트리|실온|통|봉지)$/.test(from[1]) && !foodPreset(from[1], ctx.presets) && !/(한테|에게|께)(?= |$)/.test(m[1]) && !/드렸/.test(t)) return from[2] + ' 받았어';
    var to = /^(옆집|앞집|윗집|아랫집|시댁|친정|처가|본가|큰집|이웃집|회사|경비실|어린이집|유치원|학교)에(?:다가?)? (.+)$/.exec(m[1]);
    if (to) return '이웃한테 ' + to[2] + ' 줬어';
    if (/ 나눠 ?(?:줬|주었|드렸)/.test(t) && !/(한테|에게|께|께서|이|가) /.test(m[1])) {
      var foods = foodList(m[1].replace(/ ?(?:[0-9]+|한|두|세|네|다섯|여섯|반|몇) ?(?:개|알|팩|봉지|봉|모|단|통|병|마리|송이|포기|조각)(?= |$|이랑|랑|하고)/g, ''), ctx);
      if (foods && foods.length && foods.every(function (f) { return (ctx.items || []).some(function (it) { return canonical(it.name, ctx.synonyms) === canonical(f, ctx.synonyms); }); })) return m[1] + ' 줬어';
    }
    return text;
  }

  /** '친구한테 귤 줬어'인데 귤이 냉장고에 없으면 '친구한테 귤'로 넣지 않고 없다고 알려요. */
  function giveAbsent(text, ctx) {
    var m = ctx.presets && /^\S+(?:한테|에게|께) (.+?) (?:(?:보내|나눠|갖다|가져다|싸) ?)?(?:줬|주었|드렸)(?:어|네|다|음|어요)?[\s.!~]*$/.exec(String(text || '').replace(/\s+/g, ' ').trim());
    if (!m || /[0-9만천백]\s*원/.test(m[1])) return null;
    var name = m[1].replace(/ ?(?:[0-9]+|한|두|세|네|다섯|반|몇) ?(?:개|알|팩|봉지|봉|모|단|통|병|마리|송이|포기|조각)$/, '').replace(/(?:을|를)$/, ''), p = foodPreset(name, ctx.presets), n = normalize(name);
    if (!p || (ctx.items || []).some(function (it) { var k = normalize(it.name); return k.indexOf(n) >= 0 || n.indexOf(k) >= 0 || canonical(it.name, ctx.synonyms) === canonical(name, ctx.synonyms); })) return null;
    return { intent: 'search', names: [name], gone: true, text: text };
  }

  /**
   * 냉장고에 없는 재료의 개수·기한·자리를 고치려 하면: 다른 재료를 바꾸거나 '배추 3개로 바꿔'를 새로 넣지 않고, 없다고 말하고 넣을지 물어요.
   * 장보기에 있는 재료('우유 두 개로 바꿔 줘')는 장보기를 고치는 말이라 그대로 둬요.
   */
  function absentSay(text, ctx) {
    if (!ctx.presets || !(ctx.items || []).length) return null;
    var t = String(text || '').trim().replace(/[.!~?\s]+$/, ''), m = /^(\S+) (.+)$/.exec(t);
    if (!m) return null;
    var NUM = '(?:\\d+(?:\\.\\d+)?|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|하나|둘|셋|넷)(?: ?(?:개|모|봉지|봉|팩|병|통|마리|단|포기|장|캔|박스|상자|줄|판|kg|g|ml|l|리터|그램|킬로))?';
    var END = '(?: ?(?:줘|주세요|줄래))?(?:요)?', rest = m[2], k, put = '', gone = false, mv = null;
    var FIX = '(?:바꿔|고쳐|수정해|변경해)';
    if ((k = new RegExp('^(' + NUM + ')(?:가|이)? ?(?:남았어|남았어요|있어|있어요|남았음)$').exec(rest)) || (k = new RegExp('^(?:개수|수량|양)?(?:을|를)? ?(' + NUM + ')(?:으로|로) ?' + FIX + END + '$').exec(rest))) put = ' ' + k[1];
    else if ((k = /^(?:유통 ?|소비 ?)?기한(?:은|이|을)? ?(.+?)(?:까지)?(?:야|이야|이에요|예요|(?:으로|로) ?(?:바꿔|고쳐|수정해|변경해)(?: ?(?:줘|주세요))?(?:요)?)$/.exec(rest)) && !/언제|며칠|얼마|몇/.test(k[1])) put = '@' + k[1].replace(/까지$/, '');
    else if (new RegExp('^(?:유통 ?|소비 ?)?기한(?:을|은)? ?(?:\\S+ ?)?(?:' + FIX + '|늘려|미뤄|당겨|줄여)' + END + '$').test(rest) || new RegExp('^이름(?:을|은)? .+(?:으로|로) ?' + FIX + END + '$').test(rest) || /^메모(?:는|를|에)? .+$/.test(rest)) put = '';
    else if (/^(?:뜯었|개봉했|땄|열었)(?:어|어요|음)$/.test(rest)) put = ' ';
    else if ((mv = /^(냉동실|냉동고|냉장실|냉장고|실온|상온|팬트리)(?:으로|로|에) ?옮(겼어|겼어요|겨 ?줘|겨 ?주세요|겨)$/.exec(rest))) put = '';
    else if (new RegExp('^(?:지워|삭제해)' + END + '$').test(rest)) gone = true;
    else return null;
    var known = function (w) { return !!REAL_WORD[w] || ctx.presets.some(function (p) { return p.name === w || (p.aliases || []).indexOf(w) >= 0; }) || !!(ctx.more && moreFood(w, ctx.more, true)); };
    var w = known(m[1]) ? m[1] : m[1].replace(/(?:은|는|이|가|을|를)$/, '');
    if (!known(w)) return null;
    var key = canonical(w, ctx.synonyms), has = function (x) { var n = typeof x === 'string' ? x : x.name; return canonical(n, ctx.synonyms) === key || itemMatches(n, w, ctx.synonyms) || itemMatches(w, n, ctx.synonyms); };
    if ((ctx.shopping || []).some(has)) return null;
    if (ownsFood(w, ctx)) return null;
    var out = { intent: 'search', names: [w], text: text };
    if (mv) return /^냉동/.test(mv[1]) ? { intent: 'freeze', names: [w], done: /^겼/.test(mv[2]), text: text } : { intent: 'move', names: [], missing: [w], to: /^냉장/.test(mv[1]) ? 'fridge' : 'pantry', thaw: false, text: text };
    if (gone) out.gone = true;
    else if (put.charAt(0) === '@') {
      var add = parseVoiceTidy(w + ' ' + put.slice(1) + '까지인 거 냉장고에 넣어 줘', ctx);
      out.put = add && add.intent === 'add' && add.expiresAt ? w + ' ' + put.slice(1) + '까지인 거' : w;
    } else if (put) out.put = (w + put.replace(/^ (한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)(?= |$|개|모|봉|팩|병|통|마리|단|포기|장|캔|박스|상자|줄|판)/, function (x, n) { return ' ' + { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4, '넷': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 }[n]; }).replace(/(\d) (?=\S)/, '$1')).trim();
    return out;
  }

  /**
   * 재료 이름 뒤에 붙은 군말이 이름으로 들어가지 않게 풀어 들어요: '두부 식단에 넣어 줘'·'두부 통에 넣어 줘'·'두부 두 개 맞아'·'우엉 어디서 샀어'.
   * 바꿔 말한 문장이나 명령을 돌려주고, 상관없는 말이면 null이에요.
   */
  function tailSay(text, ctx) {
    if (!ctx.presets) return null;
    var t = String(text || '').trim().replace(/[.!~?\s]+$/, ''), m = /^(\S+) (.+)$/.exec(t);
    if (!m) return null;
    var known = function (w) { return !!REAL_WORD[w] || ctx.presets.some(function (p) { return p.name === w || (p.aliases || []).indexOf(w) >= 0; }) || !!(ctx.more && moreFood(w, ctx.more, true)); };
    var w = known(m[1]) ? m[1] : m[1].replace(/(?:은|는|이|가|을|를)$/, '');
    if (!known(w)) return null;
    var q = m[2], k, find = { intent: 'search', names: [w], text: text };
    var PUT = '(넣어 ?(?:줘|주세요|놨어|놨어요|뒀어|뒀어요)|넣었어|넣었어요|샀어|샀어요|사 ?왔어|사 ?왔어요)';
    var QTY = '((?:\\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?[가-힣a-zA-Z]{1,3}|하나|둘|셋|넷)';
    // 끼니나 식단에 넣어 달라는 말은 그 재료로 만들 요리를 찾는 말이에요.
    if (/^(?:(?:오늘|내일|모레) )?(?:식단|메뉴|아침|점심|저녁)(?:에|에다)? ?(?:넣어|추가해) ?(?:줘|주세요)$/.test(q)) return { intent: 'recommend', names: [w], text: text };
    if (/^레시피(?:를|도)? ?넣어 ?(?:줘|주세요)$/.test(q)) return [w + ' 레시피 추가해 줘'];
    if (/^요리(?:를|도)? ?(?:추가해|넣어) ?(?:줘|주세요)$/.test(q)) return { intent: 'recommend', names: [w], text: text };
    if (/^(?:없으면|없는데|떨어지면) (?:뭐|뭘|무엇을)(?:로)? ?(?:넣어|넣지|써|쓰지|대신해)(?:요)?$/.test(q)) return [w + ' 대신 뭐 넣어'];
    if (/^(?:표시|스티커)(?:를|도)? ?(?:넣어|해|붙여) ?(?:줘|주세요)$|^(?:가격|값)(?:을|도)? ?넣어 ?(?:줘|주세요)$|^(?:맛없어|맛없네|맛 없어|맛이 없어)(?:요)?$/.test(q)) return find;
    if (new RegExp('^' + QTY + ' ?(?:아니야|아니에요|아닌데)$').test(q)) return find;
    if ((k = new RegExp('^' + QTY + ' ?(?:인데|맞아|맞아요|이야|이에요|뿐이야|뿐이에요|밖에 없어|밖에 안 남았어)$').exec(q))) return [w + ' ' + k[1] + ' 남았어'];
    if ((k = new RegExp('^' + QTY + ' ?(?:더해|보태) ?(?:줘|주세요)$').exec(q))) return [w + ' ' + k[1] + ' 추가해 줘'];
    if (/^잘못 (?:샀|사 ?왔)(?:어|어요|다)$/.test(q)) return { intent: 'shop-keep', names: [w], text: text };
    if (/^언제 (?:샀|사 ?왔)(?:어|어요|지|더라)$/.test(q)) return { intent: 'record-ask', kind: 'buy', q: 'when', name: w, names: [w], span: null, text: text };
    if (/^어디(?:서|에서) (?:샀|사 ?왔)(?:어|어요|지|더라)$/.test(q)) return find;
    // 준 것은 없으면 새로 넣지 않고 없다고만 해요('나눠 줬어'는 누가 나눠 준 것일 수도 있어서 그대로 둬요).
    if (/^(?:빌려|갖다) ?줬(?:어|어요|다)$/.test(q)) return ownsFood(w, ctx) ? [w + ' 나눠 줬어'] : { intent: 'search', names: [w], gone: true, text: text };
    // 그릇에 옮겨 담은 건 산 게 아니에요.
    var BOX = '(?:통|밀폐 ?용기|비닐|지퍼백|봉지|그릇|반찬통|용기|락앤락|병)에';
    if (new RegExp('^(?:나눠|덜어|옮겨) ?담(?:았어|았어요|아 ?놨어|아 ?뒀어)$|^' + BOX + ' (?:넣어 ?(?:놨어|뒀어)|넣었어|담았어|옮겼어|담아 ?놨어)(?:요)?$').test(q)) return ownsFood(w, ctx) ? { intent: 'keep-as-is', names: [w], text: text } : { intent: 'search', names: [w], put: w, text: text };
    var MID = '(?:그냥|빨리|얼른|먼저|일단|여기에?|거기에?|저기에?|이거|그거|엄청|한가득|가득|(?:맨 )?(?:위|아래|밑|안) ?(?:쪽|칸)에|(?:야채|채소|과일|신선|육류|고기) ?칸에|문 ?쪽에|문에|서랍에|' + BOX + '|(?:작은|큰|새|좋은|싼|비싼) ?(?:거|것|걸)(?:로)?)';
    if ((k = new RegExp('^((?:' + MID + ' )+)(?:' + QTY + ' )?' + PUT + '$').exec(q))) {
      return [w + (k[2] ? ' ' + k[2] : '') + (/칸에|쪽에|문에|서랍에/.test(k[1]) ? ' 냉장고에' : '') + ' ' + k[3]];
    }
    if ((k = new RegExp('^(유기농|국산|수입산|냉동|무농약) (?:' + QTY + ' )?' + PUT + '$').exec(q))) return [k[1] + ' ' + w + (k[2] ? ' ' + k[2] : '') + ' ' + k[3]];
    return null;
  }

  /**
   * '배추 보관법'·'감자 냉장고에 넣어도 돼'·'배추 얼려도 돼'·'배추 며칠 가': 냉장고에 없어도 어디에, 며칠쯤, 얼려도 되는지 답해요.
   * 냉장고에 있는 재료의 '얼려도 돼'·'실온에 둬도 돼'·'며칠 가'는 그 재료의 기한과 자리를 보고 답하는 원래 규칙을 써요.
   */
  /** '12월 31일에 마트 5000원 썼어'·'지난주 토요일에 …원'·'3일 전에 …원' → { text(날짜를 뺀 말), daysAgo }. 어제·그저께는 원래 규칙이 알아들어요. */
  function spendWhen(text, today) {
    var t = String(text || '');
    if (!today || !/[0-9일이삼사오육칠팔구십백천만]\s*원/.test(t) || !/(?:썼|샀|사\s*왔|냈|시켰|먹었|나왔|들었|결제했|주문했|긁었|나갔)/.test(t)) return null;
    var guess = false;
    var m = /(^|\s)(?:(작년|지난해|올해)\s*)?([0-9]{1,2})\s*월\s*([0-9]{1,2})\s*일(?:날)?(?:에|엔)?(?=\s)/.exec(t), d = null, y = Number(today.slice(0, 4));
    if (m) {
      d = (/작년|지난해/.test(m[2] || '') ? y - 1 : y) + '-' + pad(Number(m[3])) + '-' + pad(Number(m[4]));
      if (isISODate(d) && d > today && !m[2]) d = (y - 1) + d.slice(4);
    } else if ((m = /(^|\s)([0-9]{1,2})\s*일(?:날)?(?:에|엔)(?=\s)/.exec(t))) {
      d = today.slice(0, 8) + pad(Number(m[2]));
      if (!isISODate(d) || d > today) d = addDays(today.slice(0, 8) + '01', -1).slice(0, 8) + pad(Number(m[2]));
    } else if ((m = /(^|\s)(하루|이틀|사흘|나흘|닷새|엿새|이레|열흘|일주일|[0-9]{1,2}\s*일)\s*전(?:에)?(?=\s)/.exec(t))) {
      var ago = /^[0-9]/.test(m[2]) ? parseInt(m[2], 10) : { '하루': 1, '이틀': 2, '사흘': 3, '나흘': 4, '닷새': 5, '엿새': 6, '이레': 7, '일주일': 7, '열흘': 10 }[m[2]];
      d = addDays(today, -ago);
    } else if ((m = /(^|\s)(?:(지난|저번)\s*(주)?\s*|(이번)\s*주\s*)?([월화수목금토일])\s*요일(?:날)?(?:에|엔)?(?=\s)/.exec(t))) {
      var dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7, wi = '월화수목금토일'.indexOf(m[5]);
      d = addDays(today, wi - dow - (m[3] ? 7 : 0));
      if (!m[3] && (d > today || (m[2] && d === today))) d = addDays(d, -7);
    } else if ((m = /(^|\s)(지난|저번|이번)?\s*주말(?:에|엔)?(?=\s)/.exec(t))) {
      // 가장 가까운 토요일. 주말에 '지난 주말'이라고 하면 한 주 앞이에요.
      var sat = (new Date(today + 'T00:00:00Z').getUTCDay() + 1) % 7;
      d = addDays(today, -sat - (/지난|저번/.test(m[2] || '') && sat < 2 ? 7 : 0));
    } else if ((m = /(^|\s)(지난|저번)\s*(주|달)(?:에|엔)?(?=\s)/.exec(t))) {
      // 날을 말하지 않았으니 일주일 전·지난달 마지막 날로 적고, 그렇게 적었다고 알려 줘요.
      d = m[3] === '주' ? addDays(today, -7) : addDays(today.slice(0, 8) + '01', -1);
      guess = true;
    }
    if (!d || !isISODate(d) || d > today) return null;
    return { text: (t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(), daysAgo: daysBetween(d, today), guess: guess };
  }

  /**
   * 적은 지출을 고치는 말: '방금 적은 거 어제로 바꿔 줘'·'가계부 우유 3000원으로 고쳐 줘' → { intent: 'spend-fix', name, amount, daysAgo }.
   * '아니 3만원이야'·'어제 쓴 거야' 같은 짧은 말은 방금 지출을 적었을 때(ctx.spent)만 그 지출 이야기로 들어요.
   */
  function spendFix(text, ctx) {
    if (!ctx || !ctx.today) return null;
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[.!~]+$/, '').trim(), m;
    if (/[?？]/.test(t)) return null;
    var FIX = ' ?(?:으로|로) (?:다시 )?(?:바꿔|고쳐|수정해|변경해|옮겨|바꾸자|고치자)(?: ?(?:줘|주세요|줄래))?$';
    var what = null, name = null, bare = false;
    if ((m = new RegExp('^(?:(?:방금|아까|마지막(?:에)?|제일 나중에) )?(?:그 )?(?:(?:적은|쓴|말한|넣은) )?(?:가계부|지출|(?:쓴 )?돈|금액)(?:에서|에|의)? ?(?:적은 )?(?:거|것)?(?: ?(?:날짜|금액))?(?:을|를|은|는)? (.+?)' + FIX).exec(t))) what = m[1];
    else if (ctx.spent && (m = new RegExp('^(?:아니 )?(?:(?:방금|아까|그) ?)?(?:(?:적은|쓴|말한) )?(?:그거|이거|거|것|날짜|금액)?(?: ?(?:날짜|금액))?(?:을|를|은|는)? ?(.+?)' + FIX).exec(t))) what = m[1];
    else if (ctx.spent && (m = /^(?:아니야?,? |아니다,? )?(?:(?:그거|이거|방금 거|그건|이건)(?:는|은)? )?(?:\S+(?: \S+)? (?:아니고|말고) )?(.+?) ?(?:이야|야|이에요|예요|이었어|였어|에 쓴 ?(?:거|돈)(?:야|예요|였어)|(?:에 )?산 ?거(?:야|예요)|쓴 ?(?:거|돈)(?:야|예요|였어)|인데)$/.exec(t))) what = m[1];
    if (!what) return null;
    bare = !/(?:가계부|지출|돈|금액)/.test(t); // 가계부 이야기라고 말하지 않았으면 이름이 붙은 말은 재료 이야기예요
    // '우유 3000원'·'마트 장보기 20일': 앞에 붙은 이름
    var when = null, won = null, rest = what;
    var MON = /(?:^| )((?:[0-9][0-9,.]*|[일이삼사오육칠팔구십백천만]+)[0-9일이삼사오육칠팔구십백천만,. ]*원)$/.exec(what);
    if (MON) { won = parseWon(MON[1]); rest = what.slice(0, MON.index).trim(); }
    else {
      m = /(?:^| )((?:(?:지난|저번|이번) ?주 ?)?[월화수목금토일]요일(?:날)?|(?:[0-9]{1,2} ?월 ?)?[0-9]{1,2} ?일(?:날)?|(?:하루|이틀|사흘|나흘|닷새|일주일|[0-9]{1,2} ?일) ?전(?:에)?|오늘|어제|그저께|그제|엊그제|(?:지난 ?)?주말)$/.exec(what);
      if (!m) return null;
      rest = what.slice(0, m.index).trim();
      var w = m[1].replace(/에$/, '');
      if (/^(오늘|어제|그저께|그제|엊그제)$/.test(w)) when = { '오늘': 0, '어제': 1 }[w] === undefined ? 2 : { '오늘': 0, '어제': 1 }[w];
      else { var sw = spendWhen(w + '에 1원 썼어', ctx.today); if (!sw) return null; when = sw.daysAgo; }
    }
    if (won === null && when === null) return null;
    rest = rest.replace(/^(?:적은 |쓴 )?(?:거|것)(?:을|를)?$/, '').replace(/(?:을|를|은|는|도)$/, '').replace(/ ?(?:날짜|금액|값)$/, '').trim();
    if (rest) { if (bare || rest.length > 14) return null; name = rest; }
    return { intent: 'spend-fix', name: name, amount: won, daysAgo: when, text: text };
  }

  /** '장 5만원 봤어'·'장 5만원어치 봤어' → '장 봤는데 5만원 나왔어' */
  function marketSay(text) {
    return String(text || '').replace(/(^|\s)장(?:을|은)? ?((?:총 |한 |거의 )?[0-9일이삼사오육칠팔구십백천만][0-9일이삼사오육칠팔구십백천만,. ]*원)(?: ?(?:어치|정도|쯤|이나|넘게))? ?(?:봤|보고 ?왔)(?:어|어요|다|음|습니다)(?=[\s.!~]*$)/, '$1장 봤는데 $2 나왔어');
  }

  /** 재료 뒤에 붙은 주방 질문의 종류. 기한만 보고 답하거나 냉장고를 바꾸면 안 되는 말들이에요. 아니면 '' */
  function kitchenKind(q) {
    var ok = /(?:먹어도|먹여도|줘도|괜찮|먹을 ?수|먹으면 ?(?:안|돼|되)|먹어 ?되)/.test(q) && !/먹었|줬/.test(q);
    if (/(?:강아지|고양이|멍멍이|댕댕이|반려)/.test(q) && ok) return 'pet';
    if (/(?:아기|애기|아이|애들|돌 ?(?:전|지난)|개월|임산부|임신|환자|당뇨|알레르기|수유)/.test(q) && ok) return 'who';
    if (/^상(?:했는지|한지|한 ?(?:건지|거)|했나)(?:는|은|을)? ?(?:어떻게|뭘로|뭐로|좀|봐|확인|모르|알)|^신선한지 ?(?:어떻게|좀|봐|확인|모르)/.test(q)) return 'spoil';
    if (/^상한 ?(?:것|거) ?(?:같아|같아요|같은데(?:요| ?괜찮아| ?어떡해)?)$/.test(q)) return 'odd';
    if (/싹 ?(?:이|은|도)? ?(?:조금 |좀 |많이 )?(?:났|난|나)|(?:초록|녹)색(?:으로|이)? ?(?:변|됐|된)|파래졌|푸르스름/.test(q) && ok) return 'sprout';
    if (/곰팡이/.test(q) && ok) return 'mold';
    if (/(?:냄새|색|색깔|미끈|끈적|물컹|물러|무른|쉰|거품|갈변|진물)/.test(q) && ok) return 'odd';
    if (/^(?:그냥 )?(?:생으로|날로|날것으로|생것으로|안 ?익히고|익히지 ?않고|덜 ?익은 ?거)/.test(q) && ok) return 'raw';
    if (/^껍질(?:째|채|도|까지|은)?/.test(q) && ok) return 'peel';
    if (/^(?:다시|또|녹은 ?거 다시|해동한 ?거(?: 다시)?) ?(?:얼려|냉동해)도/.test(q)) return 'refreeze';
    if (/^(?:해동|녹이)(?:하는|는)? ?(?:법|방법)|^어떻게 ?(?:해동|녹)|^해동(?:은|을)? ?(?:어떻게|얼마나|몇)/.test(q)) return 'thaw';
    if (/^(?:냉동(?:된|한)? ?거|언 ?거|얼린 ?거|언 ?채로|얼린 ?채로) ?(?:바로|그대로|그냥)? ?(?:구워|볶아|끓여|튀겨|쪄|조리해|넣어)도/.test(q)) return 'frozen';
    if (/^(?:전자레인지|렌지)(?:에|로)? ?(?:돌려도|데워도|몇|얼마나|어떻게|넣어도)/.test(q)) return 'micro';
    if (/^통째로 ?(?:넣어|보관해|둬|놔|냉장해) ?(?:도|야) ?(?:돼|돼요|되나|될까|해|하나)/.test(q)) return 'whole';
    if (/^(?:요즘|지금|보통) ?얼마 ?(?:야|예요|해|지|나 ?해|쯤 ?해)?$/.test(q)) return 'price';
    if (/^(?:썰어서?|잘라서?|다져서?|껍질 ?(?:까서?|벗겨서?|깎아서?)) ?(?:넣어|보관해|둬|놔|냉장해) ?(?:도|야) ?(?:돼|돼요|되나|될까|해|하나)/.test(q)) return 'cut';
    if (/^(?:한|1) ?(?:개|알|모|포기|통|단|봉|마리)(?:에|가|는)? ?몇 ?(?:그램|g|kg|키로)|^몇 ?그램|^칼로리|^(?:얼마나|몇 ?(?:개|스푼|숟가락)|먼저|언제|나중에) ?넣(?:어|어요|어야 ?(?:돼|돼요|해|하나)|으면 ?돼|지)$|^(?:하루에|매일)/.test(q) && !/먹었|넣었/.test(q)) return 'other';
    return '';
  }

  /** '감자 싹 났는데 먹어도 돼'·'감자 상했는지 어떻게 알아'·'돼지고기 해동 어떻게 해' */
  function kitchenQuiz(text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var t = String(text || '').trim().replace(/[.!~?\s]+$/, ''), m = /^(\S+) (.+)$/.exec(t), kind = m && kitchenKind(m[2]);
    if (!kind) return null;
    var w = [m[1], m[1].replace(/(?:은|는|이|가|을|를|도)$/, '')].filter(function (x) {
      return ctx.presets.some(function (p) { return p.name === x || (p.aliases || []).indexOf(x) >= 0; }) || (ctx.more && moreFood(x, ctx.more, true)) || (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(x); });
    })[0];
    if (w && kind === 'price') return { intent: 'price-ask', names: [w], text: text };
    return w ? { intent: 'kitchen-ask', names: [w], kind: kind, text: text } : null;
  }

  /** '삶는 법'·'어떻게 데쳐'·'몇 분 구워'·'에어프라이어 몇 분' → 조리 방법 이름. 아니면 '' */
  function cookWay(q) {
    var NAME = { '삶': '삶기', '데': '데치기', '찌': '찌기', '쪄': '찌기', '굽': '굽기', '구': '굽기', '짓': '밥 짓기', '지': '밥 짓기' }, END = '(?:요|야 ?돼|야 ?돼요|야 ?해|야 ?되나|지|면 ?돼)?$', m;
    if (/^(?:에어 ?프라이어|에프)(?:에|로|에서)? ?(?:(?:몇 ?분|몇 ?도(?:에|로)?(?: ?몇 ?분)?|얼마나|어떻게) ?(?:돌려|구워|해|돌리면)?(?:야)? ?(?:돼|돼요|해)?|굽는 ?(?:법|방법|시간))$/.test(q)) return '에어프라이어';
    m = /^(삶|데치|찌|굽|짓)는 ?(?:법|방법)(?:은|을|이)?(?: ?(?:좀 )?(?:알려 ?줘|알려 ?주세요|뭐야|뭐예요|궁금해|가르쳐 ?줘))?$/.exec(q) ||
      new RegExp('^어떻게 ?(삶아|데쳐|쪄|구워|지어)' + END).exec(q) || new RegExp('^(?:몇 ?분(?:이나|동안)?|얼마나|얼마 ?동안) ?(데쳐|구워)' + END).exec(q) || /^(데치|굽)는 ?시간(?:은)?$/.exec(q);
    return m ? NAME[m[1].charAt(0)] : '';
  }

  function keepSay(text, ctx) {
    if (!ctx.presets) return null;
    var t = String(text || '').trim().replace(/[.!~?\s]+$/, ''), m = /^(\S+) (.+)$/.exec(t), q, ask = null, place = null, k;
    if (!m) return null;
    q = m[2];
    var TELL = '(?: ?(?:좀 )?(?:알려 ?줘|알려 ?주세요|뭐야|뭐예요|있어|궁금해|가르쳐 ?줘))?';
    if (new RegExp('^(?:오래 )?(?:보관 ?(?:하는 ?)?(?:법|방법|요령|팁)|보관 ?기간|보관하는 ?법)(?:은|이|을|를)?' + TELL + '$').test(q) ||
      /^(?:오래 )?(?:보관|저장)(?:은|을|을 )? ?(?:어떻게|어디(?:에|다|에다)?) ?(?:해|하지|해요|하나|할까|해야 ?돼|하면 ?돼|하는 ?게 ?좋아)$/.test(q) || /^(?:어떻게|어디(?:에|다|에다)?) ?(?:보관|저장)(?:해|하지|해요|하나|할까|해야 ?돼|해야 ?해|하면 ?돼|하는 ?게 ?좋아)$/.test(q)) ask = 'how';
    else if (/^(?:며칠|얼마나|몇 ?일)(?:이나|동안|쯤|정도)? ?(?:가|가요|가나|갈까|보관 ?(?:돼|가능해|할 수 있어))$/.test(q)) ask = 'days';
    else if ((k = /^(냉장고|냉장실|냉동실|냉동고|실온|상온|베란다|밖)에 ?(?:넣어|둬|놔|보관해)(?:도|야) ?(?:돼|돼요|되나|될까|되지|괜찮아|해|하나)$/.exec(q))) { ask = 'place'; place = /^냉장/.test(k[1]) ? 'fridge' : /^냉동/.test(k[1]) ? 'freezer' : 'pantry'; }
    else if (/^넣어도 ?(?:돼|돼요|되나|될까|되지|괜찮아)$/.test(q)) { ask = 'place'; place = 'fridge'; }
    else if (/^(?:얼려|냉동해) ?도 ?(?:돼|돼요|되나|될까|되지|괜찮아)$/.test(q)) { ask = 'place'; place = 'freezer'; }
    else if (new RegExp('^(?:껍질 ?)?(?:손질|세척|다듬기)(?: ?(?:하는 ?)?(?:법|방법|요령|팁))?(?:은|을|이)?' + TELL + '$').test(q) ||
      new RegExp('^(?:껍질 ?)?(?:씻는|까는|깎는|벗기는|다듬는) ?(?:법|방법)(?:은|을|이)?' + TELL + '$').test(q) ||
      /^(?:껍질(?:은|을)? ?)?(?:어떻게|뭘로) ?(?:손질 ?해|세척 ?해|씻어|씻지|까|깎아|벗겨|다듬어)(?:요|야 ?돼|야 ?해|야 ?되나|지|면 ?돼)?$/.test(q) ||
      /^(?:손질|세척)(?:은|을)? ?(?:어떻게|뭘로) ?(?:해|해요|하지|하나|해야 ?돼|하면 ?돼)$/.test(q) ||
      /^씻어(?:야 ?(?:돼|돼요|되나|하나|해)|서 ?(?:넣어|보관해)야 ?(?:돼|돼요|되나|하나|해)|도 ?(?:돼|돼요|되나|될까))$/.test(q)) ask = 'wash';
    else if ((k = cookWay(q))) ask = 'cook';
    else return null;
    var known = function (w) { return ctx.presets.some(function (p) { return p.name === w || (p.aliases || []).indexOf(w) >= 0; }) || !!(ctx.more && moreFood(w, ctx.more, true)); };
    var w = known(m[1]) ? m[1] : m[1].replace(/(?:은|는|이|가|을|를|도)$/, '');
    var mine = (ctx.items || []).filter(function (it) { return normalize(it.name) === normalize(w); })[0];
    if (!known(w) && !mine) return null;
    if (ask === 'cook') {
      // 레시피가 있는 요리('수육 삶는 법')는 레시피로, 이미 시간을 아는 말('계란 몇 분 삶아')은 예전 답 그대로
      if ((ctx.recipes || []).some(function (r) { return normalize(r.name) === normalize(w); })) return null;
      return { intent: 'cook-how', names: [w], how: k, text: text };
    }
    if (ask === 'wash') return { intent: 'wash-how', names: [w], text: text };
    if (ownsFood(w, ctx) && ask !== 'how' && !(ask === 'place' && place === 'fridge')) return null;
    return { intent: 'keep-how', names: [w], ask: ask, place: place, text: text };
  }

  /** 날수를 말로: 14 → '2주쯤', 180 → '6달쯤', 365 → '1년쯤' */
  function aboutDays(n) {
    if (n >= 330) return n >= 1000 ? '2년 넘게' : Math.round(n / 365) + '년쯤';
    if (n >= 60) return ['두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열', '열한'][Math.round(n / 30) - 2] + ' 달쯤';
    if (n === 30) return '한 달쯤';
    if (n <= 2) return n === 1 ? '하루쯤' : '이틀쯤';
    if (n >= 14 && n % 7 === 0) return n / 7 + '주쯤';
    return n + '일쯤';
  }

  /** '토마토파스타'·'계란후라이'처럼 재료 이름 뒤에 다른 말이 바로 붙은 음식인지('두부 부침용'·'콩나물 300g'은 재료) */
  function gluedDish(name, p) {
    var raw = String(name || '').trim();
    if ([p.name].concat(p.aliases || []).indexOf(raw) >= 0) return false;
    return [p.name].concat(p.aliases || []).some(function (k) { var i = raw.indexOf(k); return i >= 0 && /^[가-힣]/.test(raw.slice(i + k.length)); }) &&
      ![p.name].concat(p.aliases || []).some(function (k) { return k.length >= 2 && raw.replace(/\s.*$/, '').slice(-k.length) === k; });
  }

  /** 보관법 답. o = { presets, more, noFreeze, tip } → { say, tip } 또는 모르는 재료면 null */
  function keepAnswer(name, ask, place, o) {
    var p = o.presets.filter(function (x) { return x.name === name || (x.aliases || []).indexOf(name) >= 0; })[0] || (o.more && moreFood(name, o.more, true)) || foodPreset(name, o.presets);
    if (!p || p.dish || (!p.more && gluedDish(name, p))) return null;
    var LOC = { fridge: '냉장실', freezer: '냉동실', pantry: '서늘한 실온' }, about = aboutDays(p.days), J = josa(name, '은', '는');
    // 날로 먹는 회나 바로 먹는 음식은 집에서 얼렸다 먹으라고 하지 않아요.
    var no = (o.noFreeze || []).indexOf(p.name) >= 0 || p.category === '간편식' || p.row === '회' || p.row === '육회', base = LOC[p.location] + '에서 ' + about + ' 가요.', s;
    var bread = /빵|베이글|떡|밥|생지/.test(p.name);
    if (ask === 'place' && place === 'freezer') {
      if (p.location === 'freezer') s = name + J + ' 냉동실에 두는 재료예요. ' + about + ' 가요.';
      else if (no) s = name + J + ' 얼리면 맛이나 식감이 변해요. ' + base;
      else if (p.location === 'pantry' && !bread && p.category !== '과일') s = name + J + ' 얼리지 않아도 돼요. ' + base;
      else if (/음료/.test(p.category)) s = name + J + ' 얼리지 않는 게 좋아요. ' + base;
      else s = name + J + ' 얼려도 돼요. 얼리면 ' + aboutDays(Math.max(p.days, 30)) + ' 가요.' + (p.category === '채소' || p.category === '과일' ? ' 녹이면 물러지니 익히거나 갈아 드세요.' : '');
    } else if (ask === 'place') {
      s = place === p.location ? '네, ' + name + J + ' ' + base : name + J + ' ' + LOC[p.location] + '에 두는 게 좋아요. ' + about + ' 가요.' + (place === 'fridge' && p.location === 'freezer' && p.category === '해산물' ? ' 하루 이틀 안에 먹을 거면 냉장실도 괜찮아요.' : '');
    } else if (ask === 'opened') {
      var od = openedDays(name);
      s = od ? name + J + ' 뜯거나 자르면 냉장실에서 ' + aboutDays(od) + ' 가요.' : name + J + ' 뜯은 뒤에 얼마나 가는지는 아직 몰라요. 안 뜯으면 ' + base;
    } else if (ask === 'days') s = name + J + ' ' + base;
    else s = name + J + ' ' + LOC[p.location] + '에 두세요. ' + about + ' 가요.';
    return { say: s, where: LOC[p.location] + '에서 ' + about + ' 가요', location: p.location, tip: ask === 'place' && place === 'freezer' ? null : o.tip || null, freeze: p.location !== 'freezer' && !no };
  }

  /** 냉장고에 있는지: '건새우'를 말하면 새우를 꺼내 주듯, 같은 것으로 듣는 재료까지 봐요. */
  function ownsFood(w, ctx) {
    var as = parseVoiceTidy(w + ' 버렸어', ctx), own = (as && as.names || []).map(normalize), key = canonical(w, ctx.synonyms);
    return (ctx.items || []).some(function (it) { return own.indexOf(normalize(it.name)) >= 0 || canonical(it.name, ctx.synonyms) === key; });
  }

  /**
   * 말 속에 덜 흔한 재료(우엉·비트·쥐포)가 있으면 그때만 기본 재료 목록에 끼워 넣어, '우엉 싫어'·'우엉 넣은 요리'도 흔한 재료처럼 알아들어요.
   * 같은 재료는 만들어 둔 목록을 다시 써요.
   */
  var RARE = { from: null, lists: {} };
  function withRare(text, ctx) {
    if (!ctx || !ctx.more || !ctx.presets || ctx.rare) return ctx;
    var found = [];
    String(text || '').replace(/[?.!~,]/g, ' ').split(/\s+/).forEach(function (w) {
      var bare = [w, w.replace(/(?:으로|로|이랑|랑|하고|은|는|이|가|을|를|도|만|과|와|의)$/, '')].filter(function (x) { return x.length >= 2 && moreFood(x, ctx.more, true) && !ctx.presets.some(function (p) { return p.name === x || (p.aliases || []).indexOf(x) >= 0; }); })[0];
      if (!bare || found.indexOf(bare) >= 0) return;
      // 냉장고의 치즈를 '모짜렐라치즈'라고 부르면 그 치즈를 말한 거예요. 다른 재료로 끼워 넣지 않아요.
      if (!(ctx.items || []).some(function (it) { return normalize(it.name) === normalize(bare); }) && ownsFood(bare, Object.assign({}, ctx, { rare: true }))) return;
      found.push(bare);
    });
    if (!found.length) return ctx;
    if (RARE.from !== ctx.presets) RARE = { from: ctx.presets, lists: {} };
    var key = found.join('|');
    if (!RARE.lists[key]) {
      var list = ctx.presets.concat(found.map(function (w) { return Object.assign(moreFood(w, ctx.more, true), { name: w, more: false }); }));
      if (ctx.presets.more) list.more = ctx.presets.more;
      if (Object.keys(RARE.lists).length > 60) RARE.lists = {};
      RARE.lists[key] = list;
    }
    return Object.assign({}, ctx, { presets: RARE.lists[key], rare: true });
  }

  // 띄어 말해도 한 음식인 짝: '참치 김밥'은 참치와 김밥이 아니에요.
  var ONE_DISH = (function () {
    var egg = '계란|달걀', pairs = [
      ['닭가슴살|연어|두부|감자|' + egg + '|콘|옥수수|참치|과일|새우|단호박|고구마|리코타|토마토|야채|채소|양배추', '샐러드'],
      ['참치|소고기|김치|치즈|돈까스|새우|' + egg + '|멸치|야채|제육', '김밥'],
      ['햄 치즈|햄치즈|햄|' + egg + '|참치|치즈|닭가슴살|베이컨|딸기|에그', '샌드위치'],
      ['김치|새우|' + egg + '|햄|소고기|낙지|불고기|참치|닭가슴살|베이컨|야채', '볶음밥'],
      ['마늘|감자|옥수수|고구마|버터', '빵'], ['마늘', '바게트'], ['연어|새우|유부|참치|광어|' + egg, '초밥'],
      ['토마토|크림|명란|새우|해산물|버섯|바질', '파스타|스파게티'], ['새우|치즈|불고기|치킨', '버거'],
      ['오징어|새우|고구마|야채', '튀김'], ['연어|참치|소고기|불고기|오징어|제육', '덮밥']
    ];
    return pairs.map(function (p) { return new RegExp('(^|랑 |하고 |, ?|에서 |^오늘 |^어제 |^방금 |^아까 )(' + p[0] + ') (' + p[1] + ')(?=\\s|$|,|이랑 |랑 |하고 |을 |를 |도 )', 'g'); });
  })();
  /** 이름이 될 수 있게 짝을 붙여요: '햄 치즈 샌드위치' → '햄치즈샌드위치' */
  function joinDish(text) {
    var t = String(text || '');
    ONE_DISH.forEach(function (re) { t = t.replace(re, function (m, a, b, c) { return a + b.replace(/ /g, '') + c; }); });
    return t;
  }
  /** 말로 넣을 때만 붙여요. '참치 김밥 먹었어'는 둘 다 냉장고에 있을 수 있어 예전 규칙대로 둬요. */
  function joinBuy(text) { return /(?:샀|사 ?왔|넣)[가-힣]*(?: ?줘| ?주세요)?[\s.!~]*$/.test(String(text || '')) ? joinDish(text) : text; }

  /** '부대찌개 밀키트 끓여 먹었어' → '밀키트 먹었어'로 듣고 그 재료를 가리켜요. 요리 재료를 빼는 '해 먹었어'가 되지 않게 */
  function kitAte(text, ctx) {
    var t = String(text || '').trim(), m = /^(?:(?:오늘|어제|아침에|점심에|저녁에|방금) )?(.*\S ?밀키트)(?:를|을|로|는|은)?((?: (?:하나|둘|한 ?\S+|두 ?\S+|[0-9]+ ?\S+|다|반))?) (?:(?:끓여|데워|해|볶아|구워|만들어|조리해)(?:서)? ?)?(?:먹었|해치웠)(?:어|어요|다|음|지)[.!~]*$/.exec(t);
    if (!m || !ctx || !ctx.items) return null;
    var hit = ctx.items.filter(function (x) { return normalize(x.name) === normalize(m[1]); })[0];
    if (!hit) return null;
    var out = parseVoiceCommand('밀키트' + m[2] + ' 먹었어', Object.assign({}, ctx, { items: [Object.assign({}, hit, { name: '밀키트' })] }));
    if (!out || out.intent !== 'eat') return null;
    return Object.assign(out, { names: [hit.name], text: text });
  }

  // 정육점·생선 코너 말: 고기 종류와 부위를 띄어 말해도 한 재료예요.
  var BEEF_CUT = '국거리|등심|꽃등심|안심|채끝살?|부채살|살치살|갈비살|양지머리|양지|아롱사태|사태|우둔살?|홍두깨살?|우삼겹|치맛살|토시살|안창살|제비추리|목심|불고기감|다짐육|사골|육회|찜갈비|갈비|스테이크';
  var PORK_CUT = '앞다리살?|뒷다리살?|오겹살|등심|안심|등갈비|찜갈비|갈비|갈매기살|항정살|가브리살|사태|불고기감|다짐육|국거리';
  var CUT_OF = '(?:소고기|쇠고기|한우) (?:' + BEEF_CUT + ')|(?:돼지고기|한돈) (?:' + PORK_CUT + ')|(?:닭고기|닭) 다짐육|(?:연어|광어|참치|도미|방어|오징어|한치) 횟감';
  var CUT_PAIR = new RegExp('(^|[\\s,])(' + CUT_OF + ')(?: (?:[가-힣]{1,4}용))?(?=$|[\\s,]|(?:이랑|랑|하고|와|과|을|를|은|는|이|가|도)(?:$|\\s))', 'g');
  var CUT_GLUED = new RegExp('^(소고기|쇠고기|한우|돼지고기|한돈|닭고기|닭|연어|광어|참치|도미|방어|오징어|한치)(' + BEEF_CUT + '|' + PORK_CUT + '|횟감)(?= |$)');
  var WHOLE_CUT = new RegExp('^(?:(?:소고기|쇠고기|한우) (?:' + BEEF_CUT + ')|(?:돼지고기|한돈) (?:' + PORK_CUT + ')|(?:닭고기|닭) 다짐육)$');
  var BARE_CUT = new RegExp('^(?:' + CUT_OF + ')(?: (?:\\d+(?:\\.\\d+)?|반|한|두|세|네|다섯|여섯) ?(?:g|kg|그램|킬로|팩|근|개|봉지|봉|마리)?)?$', 'i');
  /**
   * '소고기 국거리 한 팩 샀어'가 소고기와 국거리 두 가지로 들어가지 않게 묶어요.
   * 사는 말이 아니면 집에 있는 이름(소고기 국거리·국거리·소고기)으로 바꿔 듣고, 없으면 그대로 둬요.
   */
  function cutPair(text, ctx) {
    var t = text.replace(/\s+/g, ' '), buy = /샀|사 ?왔|사야|사 ?줘|살 ?거|주문|담아|적어|장보기|배달|왔어|왔다|받았|넣었|넣어|추가/.test(t);
    // 이름(과 양)만 말한 것: '돼지고기 앞다리살 600g'은 넣는 말이라 부위를 빼면 안 돼요.
    var bare = BARE_CUT.test(t.trim());
    // '새우 튀김용 샀어'의 튀김, '생선 토막 샀어'의 토막은 다른 재료가 아니에요.
    if (buy) t = t.replace(/(고기|한우|한돈|새우|오징어|생선|동태|닭|등심|안심) (?:튀김|돈까스|돈가스|스테이크|탕수육)용(?= |$)/g, '$1').replace(/(^|\s)생선 (?:토막|필렛|순살)(?= |$)/g, '$1생선');
    var has = function (n) { return ((ctx && ctx.items) || []).some(function (it) { return normalize(it.name) === normalize(n); }); };
    t = t.replace(CUT_PAIR, function (all, pre, pair) {
      var w = pair.split(' ');
      if (buy || (bare && t.trim() !== pair)) return pre + w.join('');
      if (has(pair)) return all;
      if (bare && !has(w[0]) && !has(w[1])) return pre + w.join('') + ' 샀어'; // 이름만: 집에 없으면 넣는 말
      return has(w[1]) ? pre + w[1] : has(w[0]) ? pre + w[0] : all;
    });
    return t === text.replace(/\s+/g, ' ') ? null : t;
  }
  function cutSpace(list) { return Array.isArray(list) ? list.map(function (n) { return typeof n === 'string' ? n.replace(CUT_GLUED, '$1 $2') : n; }) : list; }

  function parseVoiceCommand(text, ctx) {
    var cp = typeof text === 'string' ? cutPair(text, ctx) : null;
    if (cp) {
      var cpr = parseVoiceCommand(cp, ctx);
      if (cpr) { cpr.text = text; ['lines', 'names'].forEach(function (k) { if (cpr[k]) cpr[k] = cutSpace(cpr[k]); }); }
      return cpr;
    }
    var ka = typeof text === 'string' && /밀키트/.test(text) ? kitAte(text, ctx) : null;
    if (ka) return ka;
    var glued = joinBuy(text);
    if (glued !== text) { var one = parseVoiceCommand(glued, ctx); if (one) one.text = text; return one; }
    var kit = kitchenQuiz(text, ctx);
    if (kit) return kit;
    var sf = typeof text === 'string' ? spendFix(text, ctx) : null;
    if (sf) return sf;
    var td = typeof text === 'string' ? toldSay(text, ctx) : null;
    if (td && td.intent) return td;
    if (td) { var tdr = parseVoiceCommand(td, ctx); if (tdr) tdr.text = text; return tdr; }
    var mk = marketSay(text);
    if (typeof text === 'string' && mk !== text) { var mkr = parseVoiceCommand(mk, ctx); if (mkr) mkr.text = text; return mkr; }
    var sw = ctx && spendWhen(text, ctx.today), swr = sw && parseVoiceCommand(sw.text, ctx);
    if (swr && swr.intent === 'spend' && !swr.daysAgo) return Object.assign(swr, { daysAgo: sw.daysAgo, text: text }, sw.guess ? { guess: true, foods: null } : {});
    ctx = withRare(text, ctx);
    var kpt = keepSay(text, ctx || {});
    if (kpt) return kpt;
    var abs = absentSay(text, ctx || {});
    if (abs) return abs;
    var tal = tailSay(text, ctx || {});
    if (tal && tal.intent) return tal;
    if (tal && tal[0] !== text) { var tar = parseVoiceCommand(tal[0], ctx); if (tar) tar.text = text; return tar; }
    var hom = leftoverSay(text, ctx || {}) || tripSay(text, ctx || {}) || dishSay(text, ctx || {}) || homeSay(text, ctx || {});
    if (hom) { if (hom.intent) return hom; var hmr = parseVoiceCommand(hom[0], ctx); if (hmr) hmr.text = text; return hmr; }
    var opn = openSay(text, ctx || {});
    if (opn && opn.intent) return opn;
    var gap = gapSay(text, ctx || {});
    if (gap !== text) { var gpr = parseVoiceCommand(gap, ctx); if (gpr) gpr.text = text; return gpr; }
    var rec = recordAsk(text, ctx || {});
    if (rec) return rec;
    var shp = shopSay(text, ctx || {});
    if (shp && shp.intent) return shp;
    if (shp !== text) { var shr = parseVoiceCommand(shp, ctx); if (shr) shr.text = text; return shr; }
    text = freezeList(measureSay(spaceFix(text, ctx || {})), ctx || {});
    var past = pastSay(text, ctx || {}) || cookLeft(text, ctx || {});
    if (past) return past;
    var ny = fixSay(text, ctx || {});
    if (ny === text) ny = orderSay(text, ctx || {});
    if (ny === text) ny = mealSay(text, ctx || {});
    if (ny === text) ny = ateDishSay(text, ctx || {});
    if (ny === text) ny = stateSay(text, ctx || {});
    if (ny === text) ny = notYetSay(text, ctx || {});
    if (ny && ny.intent) return ny;
    if (ny !== text) { var nr = parseVoiceCommand(ny, ctx); if (nr) nr.text = text; return nr; }
    var ds = dateSay(text, ctx || {});
    if (ds && ds.intent) return ds;
    if (ds !== text) { var dr = parseVoiceCommand(ds, ctx); if (dr) dr.text = text; return dr; }
    var yr = yearSay(text, ctx || {});
    if (yr) return yr;
    var ck = cookSay(text, ctx || {});
    if (ck) return ck;
    var exc = exceptSay(text, ctx || {});
    if (exc && exc.intent) return exc;
    if (exc !== text) { var er = parseVoiceCommand(exc, ctx); if (er) er.text = text; return er; }
    var given = giveSay(text, ctx || {});
    if (given !== text) { var gr = parseVoiceCommand(given, ctx); if (gr) gr.text = text; return gr; }
    var absentGift = giveAbsent(text, ctx || {});
    if (absentGift) return absentGift;
    var pretend = pretendAsk(text, ctx || {});
    if (pretend) return pretend;
    var left = leftAsk(text, ctx || {});
    if (left) return left;
    var bad = spoilAsk(text, ctx || {});
    if (bad && bad.intent) return bad;
    if (!bad && /\s엎질렀(어|네|다|음|어요)?[\s.!~]*$/.test(String(text || ''))) bad = String(text).replace(/엎질렀/, '엎었');
    var tidy = tidyBuy(plainSay(bad || buyCount(text), ctx || {}), ctx || {}), r = parseVoiceTidy(tidy, ctx);
    if (r && tidy !== text && r.text === tidy) r.text = text;
    // '두부 3일 전에 샀어'의 '3일'은 양이 아니라 산 날이에요.
    if (r && r.intent === 'add' && r.lines && new RegExp(SPAN + '\\s*전').test(tidy)) r.lines = r.lines.map(function (l) { return typeof l === 'string' ? l.replace(new RegExp('\\s+' + SPAN + '(?:\\s*전에?)?$'), '') : l; });
    return movePart(splitLines(absentAsk(sameFood(keepAmount(r, bad || text, ctx || {}), tidy, ctx || {}), text, ctx || {}), ctx || {}), text, ctx || {});
  }

  /**
   * 넣는 말의 무게와 옛 단위를 셈하기 쉬운 말로: '1.5킬로' → 1500g, '1킬로 500그램' → 1500g, '1.8리터' → 1800ml,
   * '김 한 톳' → 100장, '오징어 한 축'·'북어 한 쾌' → 20마리, '조개 한 바가지' → 조개(얼마인지 모르니 이름만)
   */
  function measureSay(text) {
    var t = String(text || '');
    if (!/(샀|사\s*왔|받았|넣|주문했|시켰|추가|왔어|들어왔)/.test(t) || /(사야|살까|장보기|원에|기한)/.test(t)) return text;
    var N = '([0-9]+|한|두|세|네|다섯|열)', n = function (x) { return Number(x) || KO_NUM[x]; }, KG = '(?:kg|KG|Kg|킬로그램|킬로|키로그램|키로)', G = '(?:g|그램|그람)', L = '(?:리터|L|l|ℓ)', END = '(?![가-힣a-zA-Z])';
    var S = { '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 }, big = function (x) { return String(Math.round(Number(x) * 1000)); };
    return t.replace(new RegExp('(^| )([일이삼사오육칠팔구])\\s*점\\s*([일이삼사오육칠팔구])(?=\\s*(?:' + KG + '|' + L + '))', 'g'), function (m, s, a, b) { return s + S[a] + '.' + S[b]; })
      .replace(new RegExp('([0-9]+|한|두|세|네|다섯)\\s*' + KG + '\\s*([0-9]{2,3})\\s*' + G + END, 'g'), function (m, a, b) { return n(a) * 1000 + Number(b) + 'g'; })
      .replace(new RegExp('([0-9]+|한|두|세|네|다섯)\\s*' + KG + '\\s*반' + END, 'g'), function (m, a) { return n(a) * 1000 + 500 + 'g'; })
      .replace(new RegExp('([0-9]+\\.[0-9]+)\\s*' + KG + END, 'g'), function (m, a) { return big(a) + 'g'; })
      .replace(new RegExp('([0-9]+\\.[0-9]+)\\s*' + L + END, 'g'), function (m, a) { return big(a) + 'ml'; })
      .replace(new RegExp('(^| )(\\S*김)\\s+(반|' + N.slice(1) + '\\s*톳(\\s*반)?(?=\\s|$)'), function (m, s, f, x, h) { return s + f + ' ' + ((x === '반' ? 0.5 : n(x)) * 100 + (h ? 50 : 0)) + '장'; })
      .replace(new RegExp('((?:오징어|북어|황태|명태|코다리)\\S*)\\s+' + N + '\\s*(?:축|쾌|태)(?=\\s|$)'), function (m, f, x) { return f + ' ' + n(x) * 20 + '마리'; })
      .replace(new RegExp('((?:굴비|조기|부세|청어|과메기|비웃)\\S*)\\s+' + N + '\\s*두름(?=\\s|$)'), function (m, f, x) { return f + ' ' + n(x) * 20 + '마리'; })
      .replace(new RegExp('([가-힣]{2,})\\s+' + N + '\\s*(?:바가지|움큼|웅큼|주먹|소쿠리|무더기)(?=\\s|$)', 'g'), '$1');
  }

  /**
   * 말로 넣은 재료의 양: 재료의 기본 단위(김치는 '통')로 뭉개지 않고 말한 그대로 적어요.
   * '김치 5kg' → 5kg, '새우 20마리' → 20마리, '깻잎 5묶음' → 5묶음. 말한 양이 없으면 null
   */
  function spokenQty(line, unit) {
    var t = String(line || '').trim(), m;
    if ((m = /\s반의\s*반\s*([가-힣]{1,3})?$/.exec(t))) return { qty: 0.25, unit: m[1] || unit };
    // '감자 1박스 반'·'양파 반 망'·'쌀 반 kg'·'계란 1판 반'(45개)
    if ((m = /\s(?:(\d+)\s*(박스|상자|망|대|알|장|줄|쪽|캔|판|kg|포대|묶음|조각|봉지|봉|팩|병|통|단|송이|포기)\s*반|반\s*(박스|상자|망|대|알|장|줄|쪽|캔|판|kg|포대|묶음|조각|봉지|봉|팩|병|통|단|송이|포기))$/i.exec(t))) {
      var hu = m[2] || m[3], hq = (Number(m[1]) || 0) + 0.5;
      return hu === '판' && /^(?:계란|달걀|유정란|메추리알)/.test(t) ? { qty: hq * 30, unit: '개' } : { qty: hq, unit: hu === '봉지' ? '봉' : hu.toLowerCase() };
    }
    // '바나나 3개'는 세 송이가 아니라 낱개예요. 만두·소시지는 네 개부터 낱개로 봐요('만두 2개'는 두 봉지일 수 있어요)
    if ((m = /^(\S+)\s(\d+)\s*개(\s*반)?$/.exec(t)) && !/^(?:개|알)$/.test(unit) && (/^(?:바나나|딸기|방울토마토|깐마늘|마늘|밤|대추)$/.test(m[1]) || Number(m[2]) >= 4 && /(?:만두|교자|소시지|비엔나|핫도그|너겟|새우|동그랑땡|떡갈비|완자|어묵|게맛살|맛살)$/.test(m[1]))) return { qty: Number(m[2]) + (m[3] ? 0.5 : 0), unit: '개' };
    if (/^바나나 반 ?개$/.test(t)) return { qty: 0.5, unit: '개' };
    if ((m = /\s(\d+(?:\.\d+)?)\s*(kg|g)$/i.exec(t))) return /^(g|kg)$/.test(unit) ? null : { qty: Number(m[1]), unit: m[2].toLowerCase() };
    if ((m = /\s(\d+\.\d+)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|덩이)$/.exec(t))) return { qty: Number(m[1]), unit: m[2] === '봉지' ? '봉' : m[2] };
    if ((m = /\s(\d+)\s*포$/.exec(t)) && Number(m[1]) >= 5 && !isBulkUnit(unit)) return { qty: Number(m[1]), unit: '포' };
    if ((m = /\s(\d+)\s*(마리|묶음|장|줄|조각|쪽|토막|뿌리|대|알|톨|점|덩이|덩어리|꼬치|인분|되|말|자루|바구니|짝|팩|봉|병|캔|통|모|단|송이|포기|망|상자|박스)$/.exec(t)) && Number(m[1]) > 0) return { qty: Number(m[1]), unit: m[2] };
    return null;
  }

  /** 샀다는 말의 수량 셈: '한 근 반' → 900g, '고등어 한 손' → 2마리, '마늘 한 접' → 100개, '2+1' → 3개, '두어 개' → 2개, '4개입' → 4개 */
  function buyCount(text) {
    var t = String(text || '');
    if (!/(샀|사\s*왔|사왔|받았|넣었|넣어|주문했|시켰)/.test(t)) return text;
    var N = '([0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)', n = function (x) { return Number(x) || KO_NUM[x]; };
    return t.replace(new RegExp(N + '\\s*근\\s*반(?=\\s|$)', 'g'), function (m, x) { return n(x) * 600 + 300 + 'g'; })
      .replace(new RegExp('((?:고등어|조기|굴비|자반|갈치)\\S*)\\s+' + N + '\\s*손(\\s*반)?(?=\\s|$)', 'g'), function (m, f, x, h) { return f + ' ' + (n(x) * 2 + (h ? 1 : 0)) + '마리'; })
      .replace(new RegExp('((?:마늘|곶감|오이|감)\\S*)\\s+(반|' + N.slice(1, -1) + ')\\s*접(\\s*반)?(?=\\s|$)', 'g'), function (m, f, x, h) { return f + ' ' + ((x === '반' ? 50 : n(x) * 100) + (h ? 50 : 0)) + (/^마늘/.test(f) ? '통' : '개'); })
      .replace(/(\s)(원|투)\s*플러스\s*원/g, function (m, s, a) { return s + (a === '원' ? '1' : '2') + '+1'; })
      .replace(/(\s)([1-9])\s*(?:\+|플러스|더하기)\s*([1-3])(?:\s*(?:행사로|행사|으로|로))?(?=\s|$)/g, function (m, s, a, b) { return s + (Number(a) + Number(b)) + '개'; })
      .replace(/(\s)두어\s*(개|봉지|봉|팩|병|캔|모|단|통|마리|송이|포기)(?=\s|$|이랑|랑|하고)/g, '$12$2')
      .replace(/([가-힣])\s+([0-9]+)\s*(?:개입|구)(?=\s+(?:샀|사\s*왔|사왔|받았|넣))/g, '$1 $2개');
  }

  /**
   * 장보기 줄을 이름과 양으로: '삼겹살 한 근 반' → 삼겹살·900g, '수박 반 통' → 수박·0.5통, '계란 1판' → 계란·30개.
   * say는 말로 넣을 때 쓰는 양('반 통'). 양이 없으면 qty는 null
   */
  function shopParts(line) {
    var raw = String(line || '').trim(), none = { name: raw, qty: null, unit: '', say: '' };
    var t = buyCount(raw + ' 샀어').replace(/ 샀어$/, '').replace(/\s(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?=[가-힣]{1,3}(?:\s*반)?$)/, function (m, x) { return ' ' + KO_NUM[x]; });
    var m = /^(.*\S)\s+(?:(\d+(?:\.\d+)?)|반(?=\s*(?:[가-힣]|kg)))\s*([가-힣a-zA-Z]{0,3}?)(\s*반)?$/.exec(t);
    if (!m || (!m[2] && !m[3])) return none;
    var qty = (m[2] ? Number(m[2]) : 0.5) + (m[4] ? 0.5 : 0), unit = m[3], name = m[1];
    // '생수 2리터 6병' → 생수·6병, '라면 5개입 2봉지' → 라면·10봉지
    var pack = /^(.*\S)\s+(\d+)\s*(?:개입|입|구)$/.exec(name), size = /^(.*\S)\s+\d+(?:\.\d+)?\s*(?:ml|l|리터|g|kg)$/i.exec(name);
    if (pack) { name = pack[1]; qty *= Number(pack[2]); } else if (size) name = size[1];
    if (unit === '판' && /^(계란|달걀|메추리알|유정란|특란|대란)/.test(name)) { qty *= 30; unit = '개'; }
    return { name: name, qty: qty, unit: unit, say: qty === 0.5 ? '반 ' + unit : qty % 1 === 0.5 && unit && !/^(k?g|m?l|리터)$/i.test(unit) ? Math.floor(qty) + unit + ' 반' : qty + unit };
  }

  /** 남은 양을 냉장고에 적힌 단위로: '한 개 반' → 1.5, '반' → 지금의 반, '삼분의 일' → 지금의 1/3. 모르면 null */
  function leftAmount(q, item) {
    var KO = { '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5 }, U = '(개|알|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|장|쪽|조각|줄|박스|상자|망|포대|g|그램|kg|ml|L|리터|잔|컵)';
    var qty = Number(item.qty) || 0, m, n = function (x) { return Number(x) || KO_NUM[x] || KO[x] || 0; }, r2 = function (x) { return Math.round(x * 100) / 100; };
    if (/^(반|절반)$/.test(q)) return { qty: r2(qty / 2), unit: null };
    if (q === '반쪽') q = '반 개';
    if ((m = new RegExp('^반 ?' + U + '$').exec(q))) return fitAmount(9e9, item.unit, 0.5, m[1]) === 0.5 ? { qty: 0.5, unit: null } : null;
    if ((m = /^([0-9]+|삼|사|오) ?분의 ?([0-9]+|일|이|삼|사)$/.exec(q))) return n(m[2]) > 0 && n(m[2]) < n(m[1]) ? { qty: r2(qty * n(m[2]) / n(m[1])), unit: null } : null;
    if ((m = new RegExp('^(두어|[0-9.]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?' + U + '( 반)?$').exec(q))) {
      var v = (m[1] === '두어' ? 2 : n(m[1])) + (m[3] ? 0.5 : 0), f = fitAmount(9e9, item.unit, v, m[2]);
      if (f !== null) return { qty: f, unit: !item.unit || item.unit === m[2] ? m[2] : null };
      return /^(g|그램|kg|ml|L|리터)$/.test(m[2]) ? { qty: v, unit: { '그램': 'g', '리터': 'L' }[m[2]] || m[2] } : null;
    }
    return (m = /^(하나|둘|셋|넷)$/.exec(q)) ? { qty: { '하나': 1, '둘': 2, '셋': 3, '넷': 4 }[m[1]], unit: null } : null;
  }

  /**
   * 남은 양을 말한 것: '양파 한 개 반 남았어'·'계란 2개랑 우유 반 남았어'·'우유 반밖에 없어'
   * 먹은 양으로 거꾸로 빼지 않게, 남은 양으로 바로 고쳐요. 늘 잘 알아듣던 말('계란 3개 남았어')은 그대로 둬요.
   */
  function leftAsk(text, ctx) {
    var raw = String(text || ''), t = raw.replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, '').replace(VOICE_FILLER, '$1').replace(/(\d|한|두|세|네|다섯) ?(?:킬로|키로)(?![가-힣])/g, '$1kg').trim();
    var e = /^(.+?)(?:(밖에) (?:안 ?남았|없|안 ?남아 ?있)|(?:만|정도|쯤)? (?:남았|남아 ?있))(?:어|어요|네|네요|다|음|습니다|는데)$/.exec(t), items = ctx.items || [];
    if (!e || !items.length) return null;
    var rest = e[1], got = [], AMT = /^((?:두어|[0-9.]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(?:개|알|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|장|쪽|조각|줄|박스|상자|망|포대|그램|g|kg|ml|L|리터|잔|컵)(?: 반(?=$|이랑|하고|,|과| ))?|(?:[0-9]+|삼|사|오) ?분의 ?(?:[0-9]+|일|이|삼|사)|반쪽|반 ?(?:개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|장|줄|박스|상자|망|포대)|절반|반|하나|둘|셋|넷)(?:이랑|랑|하고|와|과|,)? ?/;
    while (rest) {
      var w = /^(\S+?)(?:이|가|은|는)? /.exec(rest), it = null, cut = 0;
      items.slice().sort(function (a, b) { return b.name.length - a.name.length; }).some(function (x) { if (rest.indexOf(x.name) === 0) { var p = /^(?:이|가|은|는)? /.exec(rest.slice(x.name.length)); if (p) { it = x; cut = x.name.length + p[0].length; return true; } } return false; });
      if (!it && w) { var c = canonical(w[1], ctx.synonyms); it = items.filter(function (x) { return canonical(x.name, ctx.synonyms) === c; })[0]; cut = w[0].length;
        // '돼지고기'라고만 말해도 '돼지고기 앞다리살'이 하나뿐이면 그거예요.
        if (!it) { var near = items.filter(function (x) { return x.name.indexOf(w[1] + ' ') === 0; }); if (near.length === 1) it = near[0]; }
      }
      if (!it) return null;
      rest = rest.slice(cut);
      var a = AMT.exec(rest);
      if (!a) return null;
      var v = leftAmount(a[1], it);
      if (!v || !(v.qty > 0)) return null;
      // '두부 반 모'·'우유 반 병'은 아래 말 해석기가 알아들어요. '대파 반 단'·'맥주 반 캔'은 여기서 고쳐요.
      got.push({ name: it.name, qty: v.qty, unit: v.unit, said: a[1], half: /^반 ?(?!개|모|봉|팩|통|병|쪽)[가-힣]/.test(a[1]) });
      rest = rest.slice(a[0].length).trim();
    }
    if (!got.length) return null;
    // 하나만 말한 것 중 원래 잘 알아듣는 말은 그대로 둬요.
    if (got.length === 1 && !/ 반$|^두어|^반쪽|(?:박스|상자|망|포대)$|[삼사오] ?분의|잔$|컵$/.test(got[0].said) && !(e[2] && /^(반|절반)/.test(got[0].said)) && !got[0].half && !(/kg$/.test(got[0].said) && /킬로|키로/.test(raw))) return null;
    return { intent: 'qty-set', names: got.map(function (g) { return g.name; }), each: got.map(function (g) { return { name: g.name, qty: g.qty, unit: g.unit }; }), text: raw };
  }

  /**
   * 양을 말했는데 전부 지우거나 얼리지 않게: '김치 한 접시 버렸어'·'계란 반 구워 먹었어'·'우유 삼분의 일 썼어'
   * 양을 놓친 채 전부 없애려 할 때만, 사이에 낀 말을 걷어 낸 쉬운 문장으로 다시 읽어요.
   */
  function keepAmount(r, text, ctx) {
    if (!r || !/^(eat|waste|freeze)$/.test(r.intent) || !r.names || r.names.length !== 1 || r.each || r.amount || r.half || r.little || r.tiny || r.frac || r.part) return r;
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, '').replace(VOICE_FILLER, '$1').trim();
    var m = /^(.+?) ((?:거의 다|대부분|(?:한|두|세|네) ?(?:줌|접시|그릇|숟갈|숟가락|스푼|꼬집|입|모금|잔|컵|근|국자)|[0-9]+ ?(?:ml|g|그램|미리)|몇 ?(?:개|알|장|쪽|조각|마리|봉지?|팩|병)?|두어 ?(?:개|알|장|쪽|조각|마리|봉지?|팩|병)|(?:[0-9]+|삼|사|오) ?분의 ?(?:[0-9]+|일|이|삼|사)|반쪽|반|절반|조금)(?:을|를|은|만|만큼|정도|쯤)?) (.+)$/.exec(t);
    if (!m || /(남기|남겨|빼고|말고)/.test(t) || !foodList(m[1], ctx) || !(ctx.items || []).some(function (it) { return it.name === r.names[0]; })) return r;
    var q = m[2].replace(/(을|를|은|만|만큼|정도|쯤)$/, ''), food = m[1], KO = { '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5 };
    if (/^몇/.test(q)) return { intent: 'search', names: r.names, count: r.intent, text: r.text }; // 몇 개인지 모르니 지우지 않고 물어요.
    if (r.intent === 'freeze' && !/^(반|절반)$/.test(q)) return { intent: 'search', names: r.names, count: 'freeze', text: r.text };
    if (/^두어/.test(q)) q = q.replace(/^두어 ?/, '2');
    else if (q === '반쪽') q = '반 개';
    else if (/분의/.test(q)) q = q.replace(/(삼|사|오) ?분의/, function (x, n) { return KO[n] + '분의'; }).replace(/분의 ?(일|이|삼|사)$/, function (x, n) { return '분의 ' + KO[n]; });
    else if (/^(거의 다|대부분)$/.test(q)) q = '4분의 3';
    else if (/(줌|접시|그릇|숟갈|숟가락|스푼|꼬집|입|국자)$/.test(q)) q = '조금';
    var again = parseVoiceTidy(food + ' ' + q + (r.intent === 'waste' ? ' 버렸어' : r.intent === 'freeze' ? ' 얼렸어' : ' 먹었어'), ctx);
    if (!again || again.intent !== r.intent || (again.names || []).join() !== r.names.join() || !(again.amount || again.half || again.little || again.frac || again.part)) return r;
    again.text = r.text;
    if (r.gave) again.gave = true;
    return again;
  }

  /**
   * 일부만 얼리거나 옮길 때의 양.
   * '100g만 남기고 얼렸어' → part.keep, '돼지고기 200g이랑 대파 얼렸어' → parts(재료마다), '일부 얼렸어' → 얼마나인지 묻기(count)
   */
  function movePart(r, text, ctx) {
    if (!r || !/^(freeze|move)$/.test(r.intent) || !r.names || !r.names.length) return r;
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    // '두부 빼고 다 얼렸어'는 두부를 얼리라는 말이 아니에요. 무엇을 옮겼는지 몰라서 아무것도 안 옮겨요.
    if (/ ?(?:빼고|말고|제외하고)(?:는)? (?:(?:다|전부|모두|나머지|나머지는|싹) )+(?:냉|실온|얼|옮)/.test(t)) return { intent: 'unknown', text: r.text };
    if (r.names.length === 1) {
      if (r.part) { if (/(남기고|남겨 ?(?:두고|놓고|놔두고)|놔두고|놓아두고)/.test(t)) r.part = Object.assign({}, r.part, { keep: true }); return r; }
      if (/ (일부|조금|좀 ?덜어|몇 ?(?:개|알|장|쪽|조각|마리|봉지?|팩))(?:만|은|는|를)? /.test(t) && (ctx.items || []).some(function (it) { return it.name === r.names[0]; })) return { intent: 'search', names: r.names, count: r.intent, to: r.to, text: r.text };
      return r;
    }
    if (/씩|각각|(남기고|빼고|말고)/.test(t)) return r;
    var parts = {}, any = false, lost = false;
    t.split(/(?:이랑|랑|하고|과|와|,|그리고)(?= )/).forEach(function (seg) {
      seg = seg.trim();
      var part = voicePart(' ' + seg.replace(/(?:냉장|냉동|실온|김치)(?:실|고)?(?:에|로|으로).*$/, '').replace(/ ?(?:얼렸|얼려|옮겼|옮겨|넣|꺼냈|꺼내).*$/, ''));
      if (!part) return;
      var word = seg.split(' ')[0].replace(/(?:은|는|을|를)$/, ''), key = canonical(word, ctx.synonyms);
      var name = r.names.filter(function (n) { return n === word || n.indexOf(word + ' ') === 0 || canonical(n, ctx.synonyms) === key; })[0];
      if (name) { parts[name] = part; any = true; } else lost = true;
    });
    if (any && !lost) { r.parts = parts; delete r.part; }
    return r;
  }

  /**
   * '된장찌개 상했어'·'미역국 쉬었어'·'우유 맛이 갔어'·'우유 엎질렀어'
   * 요리 이름이면 그 음식을 바로 가리키고(요리하자는 말로 듣지 않게), 재료면 늘 알아듣는 말로 바꾼 문장을 돌려줘요.
   */
  function spoilAsk(text, ctx) {
    if (!ctx.presets) return null;
    var raw = String(text || ''), t = raw.replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, '').replace(VOICE_FILLER, '$1').trim();
    var m = /^(\S+(?: \S+)??) (?:(?:다|좀|벌써|또|완전히?) )?(?:(상했|쉬었|쉬어 ?버렸|엎었|엎질렀|쏟았|태웠|탔)(?:어|네|다|음|어요|습니다|나 ?봐|나 ?봐요)|((?:맛이 ?(?:좀 )?(?:갔|이상)|쉰 ?내 ?나|냄새 ?(?:가 ?)?(?:나|이상)|미끌미끌|미끌거|끈적|진득|(?:상|쉬)?[한쉰] ?(?:것|거) ?같)\S*))$/.exec(t);
    if (!m) return null;
    var name = m[1].replace(/(?:에서|에|이|가|은|는|도|을|를)$/, function (x, i, all) { return foodPreset(all, ctx.presets) ? x : ''; }), n = normalize(name);
    var item = (ctx.items || []).filter(function (it) { var k = normalize(it.name); return k === n || k === '남은' + n; })[0];
    var plain = n.replace(/^남은/, '');
    if (/(김치|깍두기|동치미|요거트|식초)$/.test(n)) return null; // 신 김치는 상한 게 아니에요.
    var dish = COOKED.test(plain) || COOKED_IF_HOME.test(plain) || (ctx.recipes || []).some(function (q) { return normalize(q.name) === plain; });
    // '냉동볶음밥'처럼 재료 표에 있는 이름은 재료와 같은 길로 가요.
    if (dish && (ctx.presets || []).some(function (x) { return presetKeys(x).indexOf(plain) >= 0; })) dish = false;
    if (item && (dish || /^남은/.test(item.name))) return m[2] ? { intent: 'waste', names: [item.name], text: raw } : { intent: 'item-ask', names: [item.name], ask: 'spoiled', text: raw };
    if (dish) return { intent: 'search', names: [name], gone: true, text: raw };
    if (/^(태웠|탔)$/.test(m[2] || '')) return null;
    // '나 좀 쉬었어'는 음식 이야기가 아니에요.
    if (/^쉬/.test(m[2] || '') && !item && !foodList(name, ctx) && !foodPreset(name, ctx.presets)) return { intent: 'unknown', text: raw };
    if (!item && !foodList(name, ctx)) return null;
    if (m[2]) return /^(쉬|엎질)/.test(m[2]) ? name + (/^쉬/.test(m[2]) ? ' 상했어' : ' 엎었어') : null;
    return /^(맛이 ?(좀 )?갔|쉰|미끌|끈적|진득)/.test(m[3]) && !/같/.test(m[3]) ? name + ' 냄새가 이상해' : null;
  }

  /**
   * 냉장고에 없는 음식을 말했을 때.
   * '전복 두 마리 얼렸어' → 냉동실에 넣기 / '치킨 남았어'·'참치마요 만들었어' → 냉장고에 넣을지 버튼으로 묻기(put)
   */
  function absentAsk(r, text, ctx) {
    if (!r || !/^(unknown|search)$/.test(r.intent) || !ctx.presets) return r;
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/남(았|겼)(어|어요|나|나요)\?$/, '남$1어').replace(/[.!~]+$/, '').replace(VOICE_FILLER, '$1').trim();
    var m = /^(\S+(?: \S+)?? ?)((?: ?(?:[0-9]+|한|두|세|네|다섯|반) ?(?:개|마리|토막|조각|팩|봉지|봉|통|그릇|접시|인분|모|단|판)?)?)(?: ?(?:좀|조금|많이|다))? (얼렸|얼려 ?(?:놨|뒀|놓았|두었)|냉동했|냉동해 ?(?:놨|뒀)|남았|남겼|만들었|끓였)(?:어|어요|다|음|습니다|는데|네)$/.exec(t);
    if (!m) return r;
    var name = m[1].trim().replace(/(?:을|를|은|는|이|가|도)$/, function (x, i, all) { return foodPreset(all, ctx.presets) ? x : ''; });
    if (/로 /.test(name)) return r; // '두부로 찌개 끓였어'
    var n = normalize(name), ice = /^(얼|냉동)/.test(m[3]);
    if (n.length < 2 || /^(생수|얼음)$/.test(n) || (ctx.items || []).some(function (it) { return normalize(it.name).indexOf(n) >= 0 || canonical(it.name, ctx.synonyms) === canonical(name, ctx.synonyms); })) return r;
    var own = ownFood(name, ctx.presets), p = own || findPreset(name, ctx.presets);
    var dish = COOKED.test(n) || COOKED_IF_HOME.test(n) || COOKED_IF_MADE.test(n) || (ctx.recipes || []).some(function (q) { return normalize(q.name) === n; }) || /마요$|라이스$/.test(n);
    if (!p && !dish) return r;
    // '라면 끓였어'는 먹었다는 말에 가까워요. 두고 먹는 국·찌개·반찬만 물어요.
    if (/^(만들|끓)/.test(m[3]) && !COOKED.test(n) && !COOKED_IF_HOME.test(n) && !/마요$/.test(n)) return r;
    // 이름 일부만 아는 음식이면('핸드폰 케이크'…) 그대로 둬요.
    if (!own && !dish && !presetKeys(p).some(function (k) { return n.slice(-k.length) === k; })) return r;
    var q = m[2].trim().replace(/^(한|두|세|네|다섯) ?/, function (x, w) { return KO_NUM[w]; }).replace(/ /g, '').replace(/토막|조각|접시|판/, '개').replace(/^반.*/, '');
    if (ice) return { intent: 'add', lines: [name + (q ? ' ' + q : '')], location: 'freezer', text: r.text };
    return { intent: 'search', names: [name], put: dish && /남/.test(m[3]) ? '남은 ' + name : name + (q ? ' ' + q : ''), made: !/남/.test(m[3]), text: r.text };
  }

  /** '꽃게 2마리 두부' → '꽃게 2마리', '두부' / '회 한 접시' → '회 1팩' */
  function splitLines(r, ctx) {
    if (!r || r.intent !== 'add' || !r.lines || !(ctx.presets || []).more) return r;
    var out = [];
    r.lines.forEach(function (l) {
      if (typeof l !== 'string') { out.push(l); return; }
      var rest = l.trim(), m;
      while ((m = /^(\S+(?:\s\S+)?\s\d+(?:\.\d+)?(?:개|마리|팩|봉지|봉|병|통|캔|단|모|송이|포기|g|kg))\s+([가-힣]\S*)(.*)$/.exec(rest)) && (ownFood(m[2], ctx.presets) || foodList(m[2], ctx))) { out.push(m[1]); rest = m[2] + m[3]; }
      m = /^(.+?)\s+(한|두|세|네)\s*(접시|상자|박스|그릇|세트)$/.exec(rest);
      var own = m && ownFood(m[1], ctx.presets);
      out.push(own ? m[1] + ' ' + KO_NUM[m[2]] + own.unit : rest);
    });
    r.lines = out;
    return r;
  }

  // 뒤에 붙으면 다른 음식이 되는 말: 고추+장, 새우+젓, 감자+전 (청양고추·딸기우유처럼 앞에 붙는 건 같은 재료로 봐요)
  var OTHER_TAIL = '(?:고추장|간장|된장|쌈장|장아찌|게장|장조림|장|젓갈|젓|전|국수|국|탕|찌개|전골|볶음밥|볶음|볶이|나물|가루|순|쫑|고추|케이크|말이|잼|조림|무침|구이|튀김|김치|칩|소스|즙|주스|빵|밥|죽|기름|잎|줄기|피클|청|차|샐러드|수프|스프|파이|버거|지)';
  /** '고추 버렸어'에 고추장을 지우지 않게: 말한 이름과 고른 재료가 다른 음식이면 말한 이름으로 되돌려요. */
  function sameFood(r, text, ctx) {
    if (!r || !/^(eat|waste|remove|freeze|move|expiry|qty-set|opened|memo-set|price-set|rename|bought-set)$/.test(r.intent) || !r.names || !r.names.length) return r;
    var t = ' ' + String(text || '').replace(/\s+/g, ' ') + ' ', items = ctx.items || [];
    var alike = function (a, b) { return canonical(a, ctx.synonyms) === canonical(b, ctx.synonyms); };
    // 한 낱말로 말했는지('마늘종'에서 '마늘'만 떼지 않게)
    var whole = function (x) { return new RegExp(' ' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:을|를|이|가|은|는|도|만|랑|이랑|하고|와|과)?[ ,]').test(t); };
    r.names = r.names.map(function (n) {
      if (typeof n !== 'string' || !items.some(function (x) { return x.name === n; })) return n;
      // 이름을 통째로 말한 재료가 냉장고에 있으면 그게 먼저예요: '떡볶이떡' → 떡이 아니라 떡볶이떡
      var full = items.filter(function (x) { return x.name.length > n.length && x.name.indexOf(n) >= 0 && t.indexOf(' ' + x.name) >= 0; }).sort(function (a, b) { return b.name.length - a.name.length; })[0];
      if (full && r.names.indexOf(full.name) < 0 && t.split(full.name).join('').indexOf(n) < 0) return full.name;
      if (n === '땅콩버터' && t.indexOf('땅콩') < 0 && t.indexOf(' 버터') >= 0) return '버터';
      if (t.indexOf(n) < 0) {
        // 말한 이름이 더 짧아요: '고추' → 고추장
        var m = new RegExp('^(.+?)' + OTHER_TAIL + '$').exec(n), said = m && m[1];
        for (var k = n.length - 1; said && k >= said.length; k--) if (whole(n.slice(0, k))) { said = n.slice(0, k); break; }
        return said && new RegExp('^' + OTHER_TAIL + '$').test(n.slice(said.length)) && whole(said) && !alike(said, n) ? said : n;
      }
      // 말한 이름이 더 길어요: '간장게장' → 간장
      var e = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), rest = t.replace(new RegExp(' ' + e + '(?=' + OTHER_TAIL + '(?:을|를|이|가|은|는|도|만|랑)? )', 'g'), '');
      if (rest.indexOf(n) >= 0) return n;
      var l = new RegExp(' (' + e + OTHER_TAIL + ')(?:을|를|이|가|은|는|도|만|랑)? ').exec(t);
      return l && !alike(l[1], n) ? l[1] : n;
    });
    return r;
  }

  /**
   * 뜯은 날 이야기: '우유 언제 뜯었어'·'우유 뜯은 지 얼마나 됐어' → 알려 주기 / '우유 20일에 뜯었어'·'지난주 토요일에' → 그날로
   * '우유랑 두부 어제 뜯었어'·'우유는 어제 두부는 오늘 뜯었어' → 재료마다 한 문장(배열). 상관없으면 null
   */
  function openSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[?？.!~]+$/, ''), m, l;
    if (!ctx.presets || !ctx.today || t.length > 60 || !/(뜯|개봉|땄)/.test(t)) return null;
    var DID = '(뜯었|개봉했|땄)(?:어|어요|다|음|지|더라|나|죠|는지)?(?: (?:알려|말해) ?줘)?$';
    if ((m = new RegExp('^(.+?)(?:은|는|을|를|이|가)? (?:언제 ' + DID + '|(?:뜯은|개봉한|딴) ?지 (?:얼마나? ?(?:됐|지났)|며칠 ?(?:째|됐|지났)|얼마나? ?된).*$|(?:뜯은|개봉한) ?(?:날|날짜)(?:이|은)?(?: ?(?:언제|알려).*)?$)').exec(t)) && (l = foodList(m[1], ctx)) && l.length === 1) return { intent: 'opened-ask', names: l, text: String(text).trim() };
    if (/[?？]\s*$/.test(String(text))) return null;
    var DAY = '(오늘|방금|어제|그저께|그제|(?:(?:지난|이번|저번) ?주 )?[월화수목금토일]요일(?:에)?|[0-9]{1,2}일(?:에|날)|(?:[0-9]{1,2}월 ?)[0-9]{1,2}일(?:에|날)?)';
    var day = function (w) {
      var k, ws = weekStart(ctx.today), d;
      if ((k = /^(지난|저번|이번)? ?(?:주 )?([월화수목금토일])요일/.exec(w))) {
        d = addDays(ws, '월화수목금토일'.indexOf(k[2]) - (/지난|저번/.test(k[1] || '') ? 7 : 0));
        return d > ctx.today && !k[1] ? addDays(d, -7) : d;
      }
      if ((k = /^([0-9]{1,2})일/.exec(w))) {
        var ym = ctx.today.slice(0, 7); d = ym + '-' + pad(Number(k[1]));
        if (!isISODate(d) || d > ctx.today) { ym = addDays(ym + '-01', -1).slice(0, 7); d = ym + '-' + pad(Number(k[1])); }
        return isISODate(d) ? d : null;
      }
      return pastDate(w, ctx.today);
    };
    var END = '(?:뜯었|개봉했|땄)(?:어|어요|다|음)$';
    if ((m = new RegExp('^(.+?)(?:은|는|을|를)? ' + DAY + ' ' + END).exec(t)) && (l = foodList(m[1], ctx))) {
      var d1 = day(m[2]);
      if (l.length > 1) return l.map(function (n) { return n + ' ' + m[2] + ' 뜯었어'; });
      if (!d1 || d1 > ctx.today) return { intent: 'opened', names: l, future: m[2].replace(/에$/, ''), text: String(text).trim() };
      return { intent: 'opened', names: l, date: d1, text: String(text).trim() };
    }
    // 재료마다 다른 날
    var body = t.replace(new RegExp(' ' + END), ''), out = [], re = new RegExp('^(\\S+?)(?:은|는)? ' + DAY + '(?: 뜯고| 뜯었고)?,?(?: |$)');
    if (body === t) return null;
    while (body) { if (!(m = re.exec(body)) || !(l = foodList(m[1], ctx)) || l.length !== 1) { out = []; break; } out.push(l[0] + ' ' + m[2] + ' 뜯었어'); body = body.slice(m[0].length); }
    if (out.length > 1) return out;
    if ((m = new RegExp('^(.+?)(?:을|를|은|는)? (?:다 )?' + END).exec(t)) && !/ 안$/.test(m[1]) && (l = foodList(m[1], ctx)) && l.length > 1) return l.map(function (n) { return n + ' 뜯었어'; });
    return null;
  }

  /**
   * 재료마다 자리가 다른 말 → 재료마다 한 문장씩. 상관없으면 null
   * '우유는 냉장실 고기는 냉동실에 넣었어' · '두부는 냉장실로 양파는 실온으로 옮겨 줘' · '양파 두 개는 냉장실 세 개는 실온에 넣었어'
   * '상추랑 삼겹살 샀는데 삼겹살은 냉동실에 넣었어' · '삼겹살 600g 사서 반은 얼렸어' · '대파 썰어서 냉동실에 넣었어'
   */
  function placeSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m, k;
    if (!ctx.presets || t.length > 90 || /[?？]/.test(t) || !/(냉장|냉동|실온|팬트리|얼렸|얼려)/.test(t)) return null;
    var GEN = /^(고기|생선|과일|채소|야채|간식|반찬)$/, names = function (w) { return GEN.test(w) ? [w] : foodList(w, ctx); }, have = function (n) { return (ctx.items || []).some(function (it) { return canonical(it.name, ctx.synonyms) === canonical(n, ctx.synonyms); }); };
    var LOC = '(냉장실|냉장고|냉동실|냉동고|실온|팬트리)', DO = '((?:넣|옮기|옮겨|옮겼|뒀|둬|보관)\\S*(?: ?(?:줘|주세요))?|얼렸어|얼려 ?줘)$';
    // 재료마다 자리
    if ((m = new RegExp(' ' + LOC + '(?:에다?|로|으로) ' + DO).exec(t)) && !/ (?:샀|사서)/.test(t)) {
      var v = m[2], body = t.slice(0, t.length - v.length).trim(), re = new RegExp('^(.+?)(?:은|는) ' + LOC + '(?:에다?|로|으로)?(?: (?:넣고|두고|옮기고|넣었고|뒀고))?,?(?: |$)'), out = [], last = '';
      while (body) {
        if (!(k = re.exec(body))) { out = []; break; }
        var w = k[1], am = new RegExp('^(?:(.+?) )?(' + LEFT_AMT + ')$').exec(w), who = am ? am[1] || last : w;
        if (!who || !names(who)) { out = []; break; }
        last = who; out.push(who + (am ? ' ' + am[2].trim() : '') + ' ' + k[2] + (/옮/.test(v) ? (k[2] === '실온' ? '으로' : '로') : '에') + ' ' + v); body = body.slice(k[0].length);
      }
      if (out.length > 1) return out;
    }
    var TO = '(?:' + LOC + '(?:에다?|로) (?:넣었|옮겼|뒀)(?:어|어요|다|음)|(얼렸)(?:어|어요|다|음))$';
    // 산 것 가운데 하나만 다른 자리
    if ((m = new RegExp('^(.+?) (?:샀는데|샀고|사서|사 ?와서|사 ?왔는데) (.+?)(?:은|는|만) ' + TO).exec(t))) {
      var add = parseVoiceCommand(m[1] + ' 샀어', ctx), loc = m[4] ? '냉동실' : m[3];
      if (add && add.intent === 'add' && (add.lines || []).length) {
        if (m[2] === '반' && add.lines.length === 1) {
          var q = /^(.+) ([0-9]+)([가-힣a-zA-Z]+)$/.exec(add.lines[0]);
          // 양을 안 말했으면 한 팩을 반씩
          var hp = foodPreset(add.lines[0], ctx.presets), hu = hp && !/^(g|kg|ml|L)$/.test(hp.unit) ? hp.unit : '팩', hn = q ? q[1] : /\d/.test(add.lines[0]) ? null : add.lines[0];
          if (!hn) return null;
          var hf = q ? Number(q[2]) / 2 : 0.5, un = q ? q[3] : hu, hv = hf % 1 === 0 ? hf + un : hf < 1 ? '반 ' + un : Math.floor(hf) + un + ' 반';
          // 새우처럼 원래 냉동실에 넣는 재료도 나머지 반은 냉장실이에요
          return [hn + ' ' + hv + (/냉동/.test(loc) && hp && hp.location === 'freezer' ? ' 냉장실에 넣었어' : ' 샀어'), hn + ' ' + hv + ' ' + loc + '에 넣었어'];
        }
        var some = names(m[2]);
        if (some && add.lines.length > 1 && some.every(function (n) { return add.lines.some(function (x) { return x.split(' ')[0] === n; }); })) return add.lines.map(function (x) { return x + (some.indexOf(x.split(' ')[0]) >= 0 ? ' ' + loc + '에 넣었어' : ' 샀어'); });
      }
    }
    // 손질해서 넣은 것
    if ((m = new RegExp('^(.+?)(?:을|를)? (?:썰어서?|다져서?|손질해서?|씻어서?|소분해서?|나눠서?|잘라서?|갈아서?|데쳐서?) ' + TO).exec(t)) && names(m[1])) {
      var fz = m[3] || /냉동/.test(m[2] || '');
      return names(m[1]).every(have) ? [m[1] + (fz ? ' 얼렸어' : ' ' + m[2] + (m[2] === '실온' ? '으로' : '로') + ' 옮겼어')] : [m[1] + ' ' + (m[2] || '냉동실') + '에 넣었어'];
    }
    return null;
  }

  var LEFT_DISH = /^(?:밥|국|탕|죽|찌개|전골|반찬|안주|음식|김밥|주먹밥|피자|치킨|통닭|족발|보쌈|떡볶이|순대|초밥|햄버거|탕수육|짜장면|짬뽕|배달 ?음식)$/;
  /**
   * 먹고 남은 음식과 '뭐 끓이지'. 상관없으면 null
   * '치킨 남아서 냉장고에 넣었어'·'먹던 피자 넣어 놨어' → 남은 음식으로 넣기 / '찌개 남았어'·'먹다 남은 치킨 있어' → 있으면 보여 주고 없으면 넣을지 묻기
   */
  function leftoverSay(text, ctx) {
    var raw = String(text || ''), t = raw.replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, '').replace(/^(?:(?:오늘|어제|아까|방금|아침에|점심에|저녁에) )+/, ''), m;
    if (!ctx.presets || ctx.noHome || t.length > 50) return null;
    var HAVE = '(?:있어|있지|있나|있니|있더라)(?:요)?\\??$';
    if (new RegExp('^(?:냉장고에 )?(?:먹다 ?)?남은 (?:음식|반찬)(?:들)?(?:은|이)? ?(?:(?:뭐|뭐가|어떤 ?거) ?)?(?:' + HAVE + '|(?:보여|알려) ?(?:줘|주세요)$)').test(t)) return { intent: 'list-ask', what: 'fridge', item: null, category: null, location: null, left: true, text: raw };
    if (new RegExp('^(?:우리 )?(?:애들|아이들?|아기) ?간식(?:은|으로|이|거리)? ?(?:(?:뭐|뭐가) ?)?(?:' + HAVE + '|(?:주지|줄까|해 ?주지)\\??$)').test(t)) return ['간식 뭐 있어'];
    if (new RegExp('^(?:국|찌개|탕|전골)(?:은|는|을|를)? (?:뭐|무슨 ?거) ?(?:끓이지|끓일까|해 ?먹지|하지|할까)\\??$|^(?:국|찌개)거리(?:는|로)? ?(?:(?:뭐|뭐가) ?)?' + HAVE).test(t)) return ['국물 요리 뭐 해 먹지'];
    var Q = '(?: ((?:[0-9]+|한|하나|두|둘|세|네|다섯|반) ?(?:개|조각|공기|그릇|접시|인분|줄|마리|팩|통|봉지|판)?(?: 반)?))?(?: (?:많이|조금|좀|꽤|잔뜩))?';
    var IN = '(?:다시 )?(?:(냉장고|냉장실|냉동고|냉동실)에? )?(?:다시 )?(넣었|넣어 ?놨|넣어 ?뒀|얼렸|얼려 ?놨|얼려 ?뒀|냉동했|보관했)(?:어|어요|다|음)$';
    var stock = function (w) { var n = normalize(w).replace(/^남은/, ''); return (ctx.items || []).some(function (it) { return normalize(it.name).replace(/^남은/, '') === n; }); };
    var bare = function (w) { return foodPreset(w, ctx.presets) || isDish(w) ? w : w.replace(/(?:을|를|은|는|이|가|도)$/, ''); };
    var isDish = function (w) { var n = normalize(w); return LEFT_DISH.test(w) || COOKED.test(n) || COOKED_IF_HOME.test(n) || (ctx.recipes || []).some(function (q) { return normalize(q.name) === n; }); };
    // 넣었다고 한 말
    if ((m = new RegExp('^(?:남은 )?(\\S+(?: \\S+)??)' + Q + ' (?:남아서|남겨서|남은 ?(?:거|것|걸|건)(?:은|는|을)?),? ' + IN).exec(t)) || (m = new RegExp('^(?:먹던|먹다 ?남은|먹다 ?만) (\\S+?)' + Q + ' ' + IN).exec(t))) {
      var w = bare(m[1]), ice = /^냉동|^얼/.test((m[3] || '') + m[4]) || /^얼|^냉동/.test(m[4]), put = (m[2] ? ' ' + m[2] : '') + ' ' + (ice ? '냉동실' : '냉장고') + '에 넣었어';
      if (/(?:고|서|다가?)$/.test(w)) return null; // '끓이고 남은 건 넣었어'는 요리까지 한 말이에요
      if (isDish(w)) return ['남은 ' + w + put];
      // 재료는 이미 적혀 있으면 또 넣지 않고 보여 줘요.
      if (ice || !foodPreset(w, ctx.presets)) return null;
      return [stock(w) ? w + ' 있어' : w + put];
    }
    // 남았다고만 한 말
    if ((m = new RegExp('^(?:먹던|먹다 ?남은|남은) (\\S+?)' + Q + '(?:이|가|은|는)? ' + HAVE).exec(t)) || (m = new RegExp('^(\\S+?)' + Q + ' (?:남았|남겼)(?:어|어요|다|음|네|는데)$').exec(t))) {
      var d = bare(m[1]);
      if (!isDish(d) || (m[2] && stock(d))) return null;
      return { intent: 'search', names: [d], put: '남은 ' + d + (m[2] ? ' ' + m[2] : ''), made: false, text: raw };
    }
    return null;
  }

  // 줄여 부르거나 앞말을 빼고 부르는 요리 이름
  // 사 먹을 때 많이 쓰는 이름이라 기록은 말한 그대로 두고, 레시피를 찾을 때만 써요
  var DISH_ALT = { '보쌈': '수육', '규동': '불고기덮밥', '소고기덮밥': '불고기덮밥' };
  // 사 온 음식 이름이기도 해서, 만드는 법을 물을 때만 이어 주는 것
  var HOW_ALT = { '김밥': '야채김밥', '샌드위치': '햄치즈 샌드위치', '주먹밥': '참치주먹밥', '미역국': '소고기미역국', '스파게티': '토마토파스타', '토마토스파게티': '토마토파스타' };
  var DISH_NICK = { '계란밥': '간장계란밥', '안동찜닭': '찜닭', '간장찜닭': '찜닭', '돼지고기김치찜': '김치찜', '마약계란': '계란장', '돌솥비빔밥': '나물비빔밥', '토마토스파게티': '토마토파스타', '감바스알아히요': '감바스', '채소죽': '야채죽', '돼지두루치기': '두루치기', '김치두루치기': '두루치기', '애호박볶음': '호박볶음', '감자볶음': '감자채볶음', '쏘야': '소시지 야채볶음', '소세지야채볶음': '소시지 야채볶음', '묵무침': '도토리묵무침', '맛탕': '고구마맛탕', '배추국': '배추된장국', '우동볶음': '볶음우동', '떡볶기': '떡볶이', '계란프라이': '계란후라이', '달걀후라이': '계란후라이', '달걀프라이': '계란후라이' };
  // '숙주 볶아 먹었어'의 볶아 → 숙주볶음
  var VERB_DISH = { '볶아': ['볶음'], '쪄': ['찜'], '조려': ['조림'], '무쳐': ['무침', '나물'], '구워': ['구이'], '부쳐': ['전'], '끓여': ['국', '탕', '찌개'] };

  /** 해 먹었다는 말 → 늘 잘 알아듣는 말로 바꿔요. '묵무침 해 먹었어'의 '해', '고구마 구워 먹었어'(맛탕 아님). 상관없으면 null */
  /** 요리 종류: '파스타 해 먹자'·'볶음밥 레시피'는 재료가 아니라 그 종류의 요리를 찾는 말 */
  var DISH_KINDS = {
    '파스타': /파스타$|스파게티$/, '볶음밥': /볶음밥$/, '비빔밥': /비빔밥$/, '덮밥': /덮밥$/, '찌개': /찌개$/, '국': /(?:국|국밥)$/, '탕': /(?:[^맛음]탕|볶음탕)$/, '전': /전$/,
    '볶음': /(?:볶음|볶이)$/, '조림': /조림$/, '무침': /무침$/, '찜': /찜$/, '구이': /구이$/, '샐러드': /샐러드$/, '국수': /(?:국수|냉면)$/, '면': /(?:국수|면|우동|파스타|스파게티|짜장)$/
  };
  // 싸 가기 좋은 요리(국물 없고 식어도 괜찮은 것)
  var LUNCHBOX = /김밥|유부초밥|주먹밥|볶음밥$|계란말이$|샌드위치|토스트$|소시지야채볶음|멸치볶음|어묵볶음|제육볶음|불고기$|감자조림|두부조림|연근조림|애호박전/;
  // 이름을 하나씩 보고 고른 묶음: 안주, 상 차리기(손님상·생일상), 한 그릇으로 끝나는 요리(설거지도 적어요)
  var MOOD_DISHES = {
    '안주': /^(?:계란말이|명란계란말이|해물파전|부추전|김치전|감자전|배추전|옥수수전|깻잎참치전|어묵탕|홍합탕|감바스|콘치즈|치즈감자|감자튀김|닭봉구이|통삼겹구이|소시지야채볶음|숙주베이컨볶음|오징어볶음|낙지볶음|쭈꾸미볶음|두루치기|버섯버터찜|도토리묵무침|훈제오리부추무침|수육|떡볶이|또띠아피자|부대찌개)$/,
    '상차림': /^(?:잡채|불고기|소고기미역국|찜닭|닭갈비|닭볶음탕|수육|해물파전|갈치조림|스테이크|감바스|봉골레파스타|통삼겹구이|훈제오리부추무침|배추고기찜|김치찜|닭가슴살샐러드|도토리묵무침|애호박전|깻잎참치전)$/,
    '한 그릇': /(?:덮밥|비빔밥|볶음밥|라이스|파스타|국수|냉면|라면|우동|수제비|떡국|만둣국|죽|콩나물밥|계란밥|까르보나라|알리오올리오)$/
  };
  function isDishKind(kind, name) { if (MOOD_DISHES[kind]) return MOOD_DISHES[kind].test(String(name || '').replace(/\s+/g, '')); if (kind === '도시락') return LUNCHBOX.test(String(name || '').replace(/\s+/g, '')); return !!DISH_KINDS[kind] && DISH_KINDS[kind].test(String(name || '').replace(/\s+/g, '')); }
  function kindSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~?？]+$/, '');
    if (ctx.noHome || !ctx.presets || t.length > 40) return null;
    var m = new RegExp('^(?:(오늘|내일|모레|글피)(?:은|에|엔)? )?(?:(아침|점심|저녁)(?:은|에|엔|으로|에는)? )?(' + Object.keys(DISH_KINDS).join('|') + ')(?: ?(요리|종류))?(?:을|를|은|는|나|이나|로|으로)? ?(.*)$').exec(t);
    if (!m) return null;
    var tail = m[5], WANT = '(?:자|까|을까|을래|을래요|을까요|고 ?싶어|고 ?싶다|고 ?싶은데|어야지|어야겠다|을 ?거야)';
    var cook = new RegExp('^(?:하나 |좀 )?(?:(?:해|끓여|만들어|부쳐|볶아|비벼|말아|쪄|졸여|무쳐|구워) ?먹' + WANT + '|(?:끓이|부치|만들|볶|비비|말|졸이|무치)(?:자|ㄹ까|까|고 ?싶어|고 ?싶다)|(?:끓일까|부칠까|만들까|볶을까|비빌까|할까|하자|해 ?볼까|해 ?보자)(?:요)?)$').test(tail);
    var ask = /^(?:레시피|만드는 ?법|추천|(?:뭐 ?뭐|뭐|어떤 ?거|무슨 ?요리) ?(?:있어|있나|있지|할 ?수 ?있어|돼|되나)|보여|알려|찾아|골라)(?:.{0,10})$/.test(tail) || (!!m[4] && !tail);
    // 냉장고에 그 이름의 음식(파는 김치전 등)이 있으면 '전 보여줘'는 원래 뜻대로 둬요.
    if (!cook && !(ask && !(ctx.items || []).some(function (it) { return normalize(it.name) === m[3]; }))) return null;
    return { intent: 'dish-kind', kind: m[3], day: m[1] || null, meal: m[2] || null, text: String(text) };
  }

  function dishSay(text, ctx) {
    var kind = kindSay(text, ctx);
    if (kind) return kind;
    // '직접 해 먹었어'만으로는 무엇인지 몰라요('직접 해'라는 재료로 적지 않아요).
    if (/^(?:직접|혼자|같이|집에서|내가)(?: 직접)? (?:해|만들어|차려) ?먹었(?:어|어요|다|음|지)$/.test(String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''))) return { intent: 'unknown', text: String(text) };
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx.presets || !ctx.recipes || ctx.noHome || t.length > 40 || /[?？]/.test(t)) return null;
    var ATE = '(?:먹었|먹음|먹었음|먹었네|먹었지|먹었다|먹었어|먹었어요|먹었습니다)$';
    var own = function (w) { return (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(w); }); };
    var dish = function (w) {
      var k = normalize(w), hit = '';
      ctx.recipes.forEach(function (r) { if (normalize(r.name) === k) hit = r.name; });
      (ctx.dishes || []).forEach(function (l) { var c = l.split('|'); if (!hit && [c[0]].concat((c[2] || '').split(',')).some(function (n) { return n && normalize(n) === k; })) hit = c[0]; });
      return hit;
    };
    // '쏘야 만들었어'·'묵무침 레시피 알려 줘'
    m = /^((?:(?:오늘|어제|그저께|내일|모레|아침|점심|저녁)(?:에|은|으로)? )*)(\S+?)(을|를|은|는|으로|로)?( .+)$/.exec(t);
    if (m && DISH_NICK[normalize(m[2])] && !own(m[2]) && /(만들|했|먹|끓|볶|레시피|재료|어떻게|해 ?줘|할래|하자)/.test(m[4])) return [m[1] + DISH_NICK[normalize(m[2])] + m[4]];
    var DAY = '((?:(?:오늘|어제|그저께|아침|점심|저녁)(?:에|으로)? )*)';
    // '고구마 구워 먹었어': 같은 이름의 요리가 있을 때만 그 요리, 아니면 재료를 먹은 것
    m = new RegExp('^' + DAY + '(\\S+?)(?:을|를)? (볶아|쪄|조려|무쳐|구워|부쳐|끓여|삶아|데쳐|갈아|튀겨|비벼|지져|깎아) ?(?:서 )?' + ATE).exec(t);
    if (m && !dish(m[2]) && (own(m[2]) || (foodList(m[2], ctx) || []).length === 1 || foodPreset(m[2], ctx.presets) && !foodPreset(m[2], ctx.presets).dish)) {
      var named = (VERB_DISH[m[3]] || []).map(function (e) { return dish(m[2] + e); }).filter(Boolean)[0];
      return [m[1] + (named ? named + ' 만들었어' : m[2] + ' 먹었어')];
    }
    // '골뱅이 무침 해 먹었어'·'두부김치 해 먹었어'
    m = new RegExp('^' + DAY + '(\\S+(?: \\S+)?)(?:을|를)? 해 ?' + ATE).exec(t);
    if (m && !dish(m[2].replace(/(?:을|를)$/, ''))) {
      var w = m[2].replace(/(?:을|를)$/, ''), two = w.split(' ');
      if (!/(?:이랑|랑|하고|에|에서|서|로|으로|고|개|좀|다)$/.test(two[0]) && !/^(?:다|이거|그거|저거|혼자|같이|직접|또|안|못|맨날|자주|처음|방금|아까|뭐|좀)$/.test(two[0]) || two.length === 1 && !/^(?:다|이거|그거|저거|혼자|같이|직접|또|안|못|맨날|자주|처음|방금|아까|뭐|좀)$/.test(w)) {
        if (two.length === 2 && COOK_WORD.test(two[1]) && dish(two[1]) && foodPreset(two[0], ctx.presets)) return [m[1] + dish(two[1]) + ' 만들었어'];
        if (two.length === 1 && !own(w) && !ctx.recipes.some(function (r) { return normalize(r.name).indexOf(normalize(w)) === 0; })) return [m[1] + w + ' 먹었어'];
      }
    }
    // '김치 넣고 볶음밥 했어': 김치를 새로 넣은 게 아니에요.
    m = /^(\S+?)(?:을|를)? 넣고 (\S+?)(?:을|를)? (?:했|해 ?먹었|만들었|만들어 ?먹었)(?:어|어요|다|음|지|네)$/.exec(t);
    if (m && foodPreset(m[1], ctx.presets) && dish(m[2])) return [(dish(m[1] + m[2]) || dish(m[2])) + ' 만들었어'];
    // '고기 재워 놨어'·'고기 볶고 양파 썰었어': 손질만 한 말이라 냉장고는 그대로 둬요.
    m = /^(고기|생선|닭)(?:을|를)? (?:양념에 )?(?:재워|밑간해|양념해|해동해) ?(?:놨|뒀|놓았|두었)(?:어|어요|다|음|지)$/.exec(t);
    if (m) return { intent: 'keep-as-is', names: [m[1]], text: String(text) };
    var PREP = '(볶|썰|다지|다듬|씻|데치|까|손질하|재우|헹구|갈)', PREPED = '(?:볶았|썰었|다졌|다듬었|씻었|데쳤|깠|손질했|재웠|헹궜|갈았)';
    m = new RegExp('^(\\S+?)(?:을|를|은|는)? ' + PREP + '고,? (\\S+?)(?:을|를|은|는|도)? ' + PREPED + '(?:어|어요|다|음|지)$').exec(t);
    var ingr = function (w) { return /^(고기|생선|채소|야채)$/.test(w) || own(w) || !!foodPreset(w, ctx.presets); };
    if (m && ingr(m[1]) && ingr(m[3])) return { intent: 'keep-as-is', names: [m[1], m[3]], text: String(text) };
    // '맥주 한잔 했어'
    m = /^(\S+?)(?:을|를|도)? (한|두|세) ?잔 ?(?:했|하고 ?왔|걸쳤|때렸)(?:어|어요|다|음|지|네)$/.exec(t);
    if (m && (own(m[1]) || foodPreset(m[1], ctx.presets))) return [m[1] + ' ' + m[2] + ' 잔 마셨어'];
    // '기름은 사야 돼': 처음 듣는 이름이어도 조사째 담지 않아요.
    m = /^(\S{2,8})(?:은|는) (?:꼭 |좀 )?(사야 ?(?:돼|해|겠다|지|함|된다|한다|돼요|해요)|사 ?와야 ?(?:돼|해))$/.exec(t);
    if (m && !/^(?:이거|그거|저거|이것|그것|오늘|내일|이번에|다음에|우리|나|저)$/.test(m[1]) && !foodPreset(m[1] + '은', ctx.presets) && !foodPreset(m[1] + '는', ctx.presets)) return [m[1] + ' ' + m[2]];
    // '내일 카레 해 먹자' → 그날 저녁 식단, 날이 없으면 레시피
    m = /^(?:(오늘|내일|모레|글피|[월화수목금토일]요일)(?:은|에|엔)? )?(?:(아침|점심|저녁)(?:은|에|엔|으로)? )?(\S+(?: \S+)?) 해 ?먹(?:자|을래|을래요|을 ?거야|을게|어야지|어야겠다|고 ?싶어|고 ?싶다)$/.exec(t);
    var want = m && dish(m[3].replace(/(?:을|를)$/, ''));
    if (!want && m) { var pre = ctx.recipes.filter(function (r) { return normalize(m[3]).length >= 2 && normalize(r.name).indexOf(normalize(m[3])) === 0; }); if (pre.length === 1 && !ctx.presets.some(function (p) { return p.name === m[3]; })) want = pre[0].name; }
    // '두부 해 먹자' → 두부로 할 수 있는 요리 추천
    var raw = m && !want && m[3].replace(/(?:을|를|로|으로)$/, '');
    if (raw && !/ /.test(raw) && foodPreset(raw, ctx.presets) && !foodPreset(raw, ctx.presets).dish) return { intent: 'recommend', names: [raw], text: String(text) };
    if (want) return [m[1] || m[2] ? (m[1] || '오늘') + ' ' + (m[2] || '저녁') + '은 ' + want + josa(want, '으로', '로') + ' 해줘' : want + ' 레시피 보여줘'];
    return null;
  }
  var COOK_WORD = /(?:볶음|무침|조림|찜|구이|국|탕|찌개|전|볶음밥|비빔밥|파스타)$/;

  /** 장 보면서·요리하면서 하는 말 → 늘 잘 알아듣는 말로 바꿔요. 상관없으면 null */
  function tripSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx.presets || ctx.noHome || t.length > 50 || /[?？]/.test(t)) return null;
    var P = '(?:은|는|이|가|을|를|도)?', E = '(?:어|어요|다|음|네|네요|더라|더라고|더라고요|던데|대|대요)$';
    var shop = (ctx.shopping || []).map(function (x) { return normalize(x && x.name ? x.name : x); });
    // 재료 이름이거나 장보기에 적힌 것만
    var known = function (w) { return shop.indexOf(normalize(w)) >= 0 || !!foodList(w, ctx) || !!foodPreset(w, ctx.presets) || (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(w); }); };
    var go = function (re, tail) { return (m = new RegExp(re).exec(t)) && known(m[1]) ? [m[1] + tail] : null; };
    return go('^(\\S+?)' + P + ' (?:마트에 |거기 )?(?:안 ?팔|다 ?나갔)(?:아|아요)?(?:' + E + '|$)', ' 못 샀어') ||
      go('^(\\S+?)' + P + ' (?:다음에|나중에|다음 ?번에|다음 ?주에) (?:사자|살게|살래|살게요|사야지|사야겠다|사지 ?뭐)$', ' 못 샀어') ||
      go('^(\\S+?)' + P + ' (?:이제 |더 )?필요 ?없(?:어졌)?' + E, ' 안 사도 돼') ||
      go('^(\\S+?)' + P + ' 얼마 ?(?:안|못) ?남았' + E, ' 거의 없어') ||
      go('^(\\S+?)' + P + ' (?:집에 )?있는데 (?:또|더) (?:샀|사 ?왔|사버렸)' + E, ' 샀어') ||
      go('^(\\S+?)' + P + ' (?:새로|새 ?거|새 ?걸로|하나 새로) (?:뜯었|땄|열었|개봉했)' + E, ' 뜯었어') ||
      // 처음 듣는 이름이어도 '기름은'처럼 조사째 담지 않아요.
      ((m = /^(?!나머지)(\S{2,8})(?:은|는) (?:다음에|나중에) (?:사자|살게|살래|사야지|사야겠다)$/.exec(t)) ? [m[1] + ' 사야 돼'] : null) ||
      go('^(\\S+?)' + P + ' (?:유통 ?|소비 ?)?기한' + P + ' 얼마 ?(?:안|못) ?남았' + E, ' 언제까지야') ||
      ((m = /^(\S+?)(?:을|를|은|는)? (?:부쳐 ?|구워 ?|좀 |조금 )?(먹고|쓰고) (?:절)?반 ?남(?:은|아서) ?(?:거|것|건|걸)?(?:은|는)? (?:다시 )?(?:냉동실에 )?(?:얼렸|얼려 ?놨|얼려 ?뒀|냉동했)(?:어|어요|다|음)$/.exec(t)) && known(m[1]) ? [m[1] + ' 반 ' + m[2] + ' 반은 얼렸어'] : null) ||
      // '두부 부쳐 먹고 반 남았어': 다 먹었다고 지우지 않고 남은 양으로 맞춰요.
      ((m = new RegExp('^(\\S+?)' + P + ' (?:(?:부쳐|구워|볶아|끓여|삶아|쪄|깎아|잘라|데쳐|튀겨|갈아|비벼|좀|조금|해) ?)?(?:먹고|마시고|쓰고) (?:나니까? |나서 )?(' + LEFT_AMT + ')(?:만|이|가)? ?남(?:았|아 ?있)' + E).exec(t)) && known(m[1]) ? [m[1] + ' ' + m[2] + ' 남았어'] : null) ||
      (/^(?:냉장고|냉동실|냉장실) ?(?:정리|점검) ?(?:좀 )?(?:하자|할래|할까|해야겠다|해야지)$/.test(t) ? ['냉장고 점검'] : null) ||
      (/^(?:까먹고|잊고|깜빡하고) ?있(?:던|는) (?:거|것|재료) ?(?:뭐|뭐가)? ?(?:있어|있지|있나|없어|없나)$/.test(t) ? ['오래된 거 뭐 있어'] : null);
  }

  /**
   * 몇 달·몇 년짜리 기한과 직접 만든 음식. 명령, 바꿔 쓴 문장(배열), 상관없으면 null
   * '고추장 유통기한 1년이야' · '김치 6개월 남았어' · '김치 기한 두 달 늘려줘' / '장조림 만들었어' → 넣을까요? · '밥 해서 얼렸어' → 냉동실에 · '김장했어' → 김치 담갔어
   */
  /** '월별 가계부 보여줘', '10월 가계부 보여줘' → 가계부를 그 보기·그 달로 열어요. */
  function ledgerSay(text, today) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, '');
    if (!/^.{0,14}(?:가계부|식비|지출)(?:를|을)? ?(?:달력 ?)?(?:으로 ?)?(?:보여 ?(?:줘|주세요|줄래)|볼래|보자|열어 ?(?:줘|주세요)?)$/.test(t)) return null;
    var p = /월별|달별/.test(t) ? 'month' : /주별|주간/.test(t) ? 'week' : /일별|날짜별|달력/.test(t) ? 'day' : '';
    var m = isISODate(today) ? voiceMonth(t, today) : null;
    if (!p && !m) return null;
    return { intent: 'ledger-view', period: p || 'day', ym: m && m.ym <= String(today).slice(0, 7) ? m.ym : '', label: m ? m.label : '', text: String(text) };
  }

  /** 월별 가계부 줄: 기록이 시작되기 전의 빈 앞달은 빼요(고른 달은 늘 남겨요). */
  function trimMonths(rows) {
    var i = 0;
    while (i < rows.length - 1 && !rows[i].total) i++;
    return rows.slice(i);
  }

  /**
   * '계란 3개 삶아 놨어'·'고구마 쪄서 냉동실에 넣었어' → 원래 재료를 빼고 '삶은 계란'·'찐 고구마'로 넣어요.
   * { intent: 'prep', list: [{ name, made, amount, unit }], all: '다' 했다는 말, location } 또는 null
   */
  var PREP_VERB = { '삶': '삶은', '쪄': '찐', '데쳐': '데친', '구워': '구운', '볶': '볶은' };
  function prepSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, '');
    if (!ctx.presets || t.length > 50) return null;
    var DONE = '(?:어|어요|다|음|네|지|습니다)?';
    var m = new RegExp('^(?:방금 |아까 |오늘 |어제 )?(.+?) ?((?:삶|볶)(?=아)|쪄|데쳐|구워)아? ?(?:(?:놨|놓았|뒀|두었)' + DONE + '|놔 ?뒀' + DONE + '|서 ?(?:(냉장고|냉장실|냉동실|냉동고)(?:에|에다)? ?)?(?:넣었|넣어 ?(?:놨|뒀)|보관했|얼렸|얼려 ?(?:놨|뒀))' + DONE + ')$').exec(t);
    if (!m) return null;
    var all = / (?:다|전부|모두)$/.test(m[1]), list = [], bad = false, U = '(개|알|봉지|봉|팩|단|줌|g|그램|kg|모|통|줄기|송이|마리|쪽|장|병|포기|판|망|박스)';
    m[1].replace(/ (?:다|전부|모두)$/, '').split(/(?:이랑|랑|하고|와|과)(?= |$) ?|, ?/).filter(Boolean).forEach(function (w) {
      var q = new RegExp('^(.+?) ?([0-9]+(?:\\.[0-9]+)?|반|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?' + U + '(?:를|을)?$').exec(w);
      var n = foodList((q ? q[1] : w).trim(), ctx);
      if (!n || n.length !== 1 || /^(고기|육류|생선|해산물|콩)$|(볶이|볶음|구이|찜|튀김|무침|조림)$/.test(n[0])) { bad = true; return; }
      list.push({ name: n[0], made: PREP_VERB[m[2]] + ' ' + n[0], amount: q ? (q[2] === '반' ? 0.5 : Number(q[2]) || KO_NUM[q[2]]) : null, unit: q ? q[3] : '' });
    });
    if (bad || !list.length) return null;
    return { intent: 'prep', list: list, all: all, location: /냉동|얼[렸려]/.test(t.slice(m[1].length)) ? 'freezer' : 'fridge', text: String(text) };
  }

  /**
   * 부엌에서 흔히 하는 말을 이미 아는 말로 바꿔요. 바꿔 쓴 문장(배열), 명령, 상관없으면 null
   * '사과 하나가 썩었어' → 하나만 · '간장 다 써 가' → 거의 떨어졌어 · '딸기 씻어 놨어' → 그대로 두기
   */
  function dailySay(text, ctx) {
    var raw = String(text || '').replace(/\s+/g, ' ').trim(), t = raw.replace(/[.!~?？]+$/, ''), m, f;
    if (!ctx.presets || t.length > 50) return null;
    var food = function (w) { var l = foodList(w, ctx); return l && l.length === 1 ? l[0] : null; };
    var owned = function (n) { return (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(n) || itemMatches(it.name, n, ctx.synonyms || {}); }); };
    var END = '(?:어|어요|다|네|네요|음|지)?';
    if ((m = new RegExp('^(\\S+) (하나|둘|셋|넷|(?:[0-9]+|한|두|세|네|다섯) ?(?:개|알|모|팩|봉|병|통|마리))(?:가|이|는|은) (?:벌써 |좀 |다 )?((?:썩었|상했|깨졌)' + END + ')$').exec(t)) && food(m[1])) return [m[1] + ' ' + m[2] + ' ' + m[3]];
    if ((m = /^(\S+) (?:이제 |벌써 )?(?:거의 )?(?:다 )?(?:써|먹어|떨어져) ?가(?:요|네|네요|는데|고 있어)?$/.exec(t)) && (f = food(m[1]))) return [f + ' 거의 다 떨어졌어'];
    if ((m = new RegExp('^(\\S+)에 (싹|곰팡이)(?:이|가)? ((?:났|폈|피었|생겼)' + END + ')$').exec(t)) && (f = food(m[1]))) return [f + ' ' + m[2] + ' ' + m[3]];
    // '김치냉장고'라는 냉장고를 따로 만들어 두지 않았으면 그냥 냉장고예요('김치'를 재료로 읽지 않게).
    if (/김치냉장고/.test(t) && !/냉장고/.test(t.replace(/김치냉장고/, '')) && !(ctx.fridges || []).some(function (n) { return /김치 ?냉장고/.test(n); })) return [raw.replace(/김치냉장고/, '냉장고')];
    var WHO = '(?:우리 ?)?(?:아이|애기|애|아들|딸|남편|아내|와이프|신랑|엄마|아빠|동생|언니|오빠|누나|형|친구|할머니|할아버지)(?:들|가족)?';
    if ((m = new RegExp('^(\\S+) ' + WHO + '(?:이|가) ((?:다 )?(?:먹었|마셨)' + END + ')$').exec(t)) && (f = food(m[1]))) return [f + ' ' + m[2]];
    if (!/(냉동|얼려|얼렸|넣)/.test(t) && (m = /^(\S+) (?:다 |미리 )?(?:씻어|헹궈|손질해|다듬어|썰어)(?:서 .{1,14}?)? ?(?:놨|놓았|뒀|두었|놔 ?뒀|담았)(?:어|어요|다|네|음)$/.exec(t)) && (f = food(m[1]))) return owned(f) ? { intent: 'keep-as-is', names: [f], text: raw } : [f + ' 있어?'];
    if ((m = /^(\S+) (?:이제 |더 |그만 |당분간 )?사지 ?(?:마|말자|말아|마라|않을래)(?: ?(?:줘|요))?$/.exec(t)) && (f = food(m[1]))) return [f + ' 안 사도 돼'];
    if ((m = /^(\S+) (?:(?:세일|할인)\S*|싸(?:던데|네)|싸게 \S+) (?:좀 |더 )?(?:살까|사 ?둘까|사야 ?(?:하나|할까|되나))$/.exec(t)) && (f = food(m[1]))) return [f + ' 있어?'];
    if (/^(?:오늘 |지금 |이따 )?장 ?(?:을 )?(?:봐야|보러 ?가야) ?(?:하나|할까|되나|돼|해|하니|될까)$/.test(t)) return ['마트 가는데 뭐 필요해'];
    if ((m = /^(\S+?)(?:을|를)? (?:시켰|주문했|시켜 ?먹었)는데 (?:(?:절반|반|조금|좀|많이) ?|(\S+ ?(?:조각|개|봉|통|마리)) ?)?(?:이|가)? ?남았(?:어|어요|네|다|음)$/.exec(t))) return [m[1] + (m[2] ? ' ' + m[2] : '') + ' 남았어'];
    if ((m = /^(\S+)(?:은|는) (?:베란다|찬장|선반|다용도실|팬트리|실온)에 (?:있|뒀|놔 ?뒀|놨|두었)(?:어|어요|다)$/.exec(t)) && !/[?？]$/.test(raw) && (f = food(m[1])) && owned(f)) return [f + ' 실온으로 옮겨줘'];
    if ((m = /^(?:(오늘|내일|모레) )?(아침|점심|저녁)(?:은|에|엔|에는)? (?:그냥 )?(?:배달 ?)?(?:시켜 ?먹을|시킬)(?:래|게|거야|까|까 ?봐)(?:요)?$/.exec(t))) return [(m[1] || '오늘') + ' ' + m[2] + ' 배달'];
    var KIND = { '고기': '육류', '육류': '육류', '채소': '채소', '야채': '채소', '과일': '과일', '생선': '해산물', '해산물': '해산물', '유제품': '유제품', '음료': '음료', '음료수': '음료', '간식': '간식' };
    if ((m = /^(냉장고|냉장실|냉동실|냉동고)에 (\S+?)(?:은|는)? (?:뭐|뭐가|무슨 거|어떤 게) ?(?:있어|있지|있나|있니|남았어|있어요)$/.exec(t)) && KIND[m[2]]) return { intent: 'list-ask', what: 'fridge', item: null, category: KIND[m[2]], location: /냉동/.test(m[1]) ? 'freezer' : m[1] === '냉장실' ? 'fridge' : null, text: raw };
    return null;
  }

  /** '산 거 다 냉장고에 넣어줘' → 장보기에서 체크한 것을 한 번에, '장 봐 왔어' → 재료 넣기 창('장 보고 왔어'와 같게) */
  function stockSay(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, '');
    if (/^(?:방금 |오늘 |지금 )?장 ?(?:다 )?봐 ?(?:왔|옴)(?:어|어요|다|음|지)?$/.test(t)) return { intent: 'add-open', text: String(text) };
    if (/^(?:장보기(?:에서|에)? )?(?:(?:산|체크한|장 ?본|장 ?봐 ?온|사 ?온) ?(?:거|것|건|걸|재료)(?:들)?|장바구니)(?:은|는|을|를|도)?(?: (?:다|전부|모두|한 ?번에|싹))*(?: 냉장고(?:에|로|에다))?(?: (?:다|전부|모두|한 ?번에|싹))* ?(?:넣어|옮겨|정리해|채워)(?: ?(?:줘|주세요|줄래|둬|놔))?$/.test(t)) return { intent: 'shop-stock-all', text: String(text) };
    return null;
  }

  /** '빈 끼니 채워줘', '장 봐서 식단 채워줘' */
  var FILL_WORD = '(?:채워|메꿔|메워|채우|메꾸)';
  function planGapSay(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~?？]+$/, '');
    var ok = new RegExp('^(?:(?:장 ?봐서|장보고|조금 ?사서) )?(?:(?:식단|메뉴)(?:표)?(?:에|의|에서)? ?)?(?:(?:비어 ?있는|비어있는|빈|남은|못 ?채운) ?(?:끼니|칸|날|데|곳|자리|식단|메뉴)(?:들)?|식단|끼니)(?:을|를|도|은|는)? (?:(?:다|전부|모두|마저|좀|나머지|알아서) )*' + FILL_WORD + '(?: ?(?:줘|주세요|줄래|봐|넣어 ?줘|기|자))?$').test(t);
    return ok ? { intent: 'plan-gap', text: String(text) } : null;
  }

  /** '목요일 저녁 채워줘'의 '채워줘'는 메뉴 이름이 아니라 그 끼니를 채워 달라는 말 */
  function gapSet(cmd) {
    // '맥주 한 잔 마셨어': 냉장고에 맥주가 없을 때도 이름은 '맥주'
    if (cmd && cmd.intent === 'eat' && cmd.amount && cmd.names) cmd.names = cmd.names.map(function (n) { return String(n).replace(/ (?:한|두|세|네|[0-9]+) ?(?:잔|캔|병|컵|개|봉|팩)$/, ''); });
    if (!cmd || cmd.intent !== 'plan-set' || !new RegExp('^(?:(?:좀|마저|식단) )*' + FILL_WORD + ' ?(?:줘|주세요|줄래|봐)?$').test(cmd.name || '')) return cmd;
    return { intent: 'plan-gap', day: cmd.day, meal: cmd.meal, text: cmd.text };
  }

  /**
   * 여러 날 집에서 안 먹는 말: '이번 주 여행 가'·'내일부터 일요일까지 집 비워'·'이번 주 저녁은 밖에서 먹어'·'내일부터 3일 동안 출장이야'
   * → { intent: 'plan-away', days, meal, label, span }. 아니면 null (묻는 말과 하루짜리는 여기서 보지 않아요)
   */
  function awaySpan(text, today) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, '');
    if (t.length > 50 || /[?？]$/.test(t) || !isISODate(today)) return null;
    var D1 = '(?:오늘|내일|모레|글피|(?:(?:이번|다음) ?주 )?[월화수목금토일]요일|(?:[0-9]{1,2}월 ?)?[0-9]{1,2}일)';
    var m = new RegExp('^(?:(이번|다음) ?주(?: ?(내내|계속|동안))?|(' + D1 + ')부터 (?:(' + D1 + ')까지|([0-9]{1,2}|이틀|사흘|나흘|일주일) ?(?:일|박)? ?(?:동안|간)?)|(' + D1 + ')(?:이랑|랑|하고|과|와) (' + D1 + '))(?:은|는|에|에는|엔)? ?(?:매일 )?(아침|점심|저녁)?(?:은|는|에|에는|엔)? ?' +
      '(?:(?:계속|매일|다|전부|쭉) )?(?:(외식|회식|여행|출장|캠핑)(?:이|을|를)? ?(?:이?야|이?에요|있어|있어요|가|가요|간다|갈 ?거야|갈 ?거예요|할 ?거야|갔다 ?와|다녀와|다녀올 ?거야)|(집(?:에|을)? ?(?:아무도 ?)?(?:없어|없어요|없을 ?거야|비워|비워요|비울 ?거야|안 ?있어))|(?:나가서|밖에서) ?(?:먹을 ?(?:거야|래|게)|먹기로 ?했어|먹어|먹어요))$').exec(t);
    if (!m) return null;
    var wd = (new Date(today + 'T00:00:00').getDay() + 6) % 7, days = [], a, b, i;
    var at = function (w) { return voiceDay(/^[0-9]/.test(w) ? w + ' 저녁' : w, today); };
    if (m[1]) { a = m[1] === '이번' ? 0 : 7 - wd; b = (m[1] === '이번' ? 6 : 13) - wd; }
    else if (m[6]) { a = at(m[6]); b = at(m[7]); if (b < a && /^[월화수목금토일]/.test(m[7])) b += 7; if (a === b) return null; days = [a, b]; }
    else {
      a = at(m[3]);
      if (m[4]) { b = at(m[4]); if (b < a && /^[월화수목금토일]/.test(m[4])) b += 7; }
      else b = a + ({ '이틀': 2, '사흘': 3, '나흘': 4, '일주일': 7 }[m[5]] || Number(m[5])) - (/[0-9] ?박/.test(t) ? 0 : 1);
    }
    if (!days.length) for (i = a; i <= b && days.length < 15; i++) days.push(i);
    if (!days.length || days.length > 14 || days[0] < 0 || days[days.length - 1] > 31) return null;
    return { intent: 'plan-away', days: days, meal: m[8] ? { '아침': 'breakfast', '점심': 'lunch', '저녁': 'dinner' }[m[8]] : null,
      label: m[9] || (m[10] ? '집에 없음' : '외식'), span: days.length > 1, text: text };
  }

  /** 집을 비우기 전에 기한이 끝나는 재료(급한 것부터). 냉동·기한 없는 것은 빼요. last: 며칠 뒤까지 비우는지 */
  function endsWhileAway(items, last, today) {
    return (items || []).filter(function (it) { var n = daysLeft(it, today); return it.location !== 'freezer' && n !== null && n >= 0 && n <= last; })
      .sort(function (a, b) { return daysLeft(a, today) - daysLeft(b, today); });
  }

  /** 식단의 두 끼니를 맞바꾸거나('오늘 저녁이랑 내일 저녁 바꿔'), 미루거나, 집에 없는 날을 적어요. */
  function slotSay(text, ctx) {
    var raw = String(text || '').replace(/\s+/g, ' ').trim(), t = raw.replace(/[.!~?？]+$/, ''), m, today = ctx.today;
    if (t.length > 50) return null;
    if (/^(?:식단(?:에|표에)? ?)?(?:빈|비어 ?있는|안 ?정한) ?(?:끼니|칸|날|데)(?:가|이)? ?(?:몇 ?(?:개|끼) ?|얼마나 ?)?(?:있어|있나|있니|남았어)$|^식단(?:이|에)? ?몇 ?끼(?:가|나)? ?(?:비었어|비어 ?있어|남았어)$/.test(t)) return ['식단 보여줘'];
    if ((m = /^(3|5|7|삼|오|칠) ?일(?:치|간)?(?: ?식단)?(?:만|만큼)? ?(?:식단 )?(?:짜|만들어) ?(?:줘|주세요|줄래|봐)?$/.exec(t))) return ['식단 ' + ({ '삼': 3, '오': 5, '칠': 7 }[m[1]] || m[1]) + '일로 짜줘'];
    if ((m = /^(국|찌개|탕|찜|볶음|전|나물)(?:을|를)? (?:끓이|끓일|하|할|만들|만드|볶|볶을|부치|부칠|무치|무칠)(?:려고 ?(?:하는데)?|려는데|까 ?하는데|까 ?싶은데| ?건데| ?거야| ?만한 ?(?:거|것|게)| ?수 ?있는 ?(?:거|것|게))(?: (?:뭐|뭘|무슨 ?거|어떤 ?거)(?:가|를)?)?(?: ?(?:넣지|넣을까|넣어|하지|할까|해|좋아|좋을까|있어|있을까|있나|있지|끓이지|끓일까))?$/.exec(t))) return [m[1] + ' 추천해줘'];
    if ((m = /^((?:(?:오늘|내일|모레) )?(?:아침|점심|저녁)?)(?: ?메뉴)? ?뭐 ?(?:먹|하|해 ?먹)기로 ?(?:했지|했더라|했어|했었지|했나)$/.exec(t)) && m[1].trim()) return [m[1].trim() + ' 메뉴 뭐야'];
    if (!isISODate(today)) return null;
    var shift = shiftSay(raw, today);
    if (shift) return shift;
    var away = awaySpan(raw, today);
    if (away) return away;
    var DAY = '(?:오늘|내일|모레|글피|(?:(?:이번|다음) ?주 )?(?:[월화수목금토일]요일|주말)|[0-9]{1,2}일)', MEAL = '(?:아침|점심|저녁)';
    var slot = function (s) {
      var d = new RegExp(DAY).exec(s), k = new RegExp(MEAL).exec(s);
      return { day: d ? voiceDay(/^[0-9]/.test(d[0]) ? d[0] + ' 저녁' : d[0], today) : null, meal: k ? { '아침': 'breakfast', '점심': 'lunch', '저녁': 'dinner' }[k[0]] : null };
    };
    var SLOT = '(' + DAY + '(?:의)? ?' + MEAL + '|' + DAY + '|' + MEAL + ')(?: ?(?:메뉴|식단|요리))?', DO = '(?: ?(?:줘|주세요|줄래|주라|둬))?$', a, b;
    if ((m = new RegExp('^' + SLOT + '(?:이랑|랑|하고|와|과) ' + SLOT + '(?:을|를)? ?(?:서로 )?(?:순서 ?(?:를)? ?)?(?:바꿔|맞바꿔|교환해)' + DO).exec(t))) {
      a = slot(m[1]); b = slot(m[2]);
    } else if ((m = new RegExp('^' + SLOT + '(?:을|를|은|는)? ' + SLOT + '(?:으로|로) ?(?:미뤄|미루자|미룰래|옮겨|당겨)' + DO).exec(t))) {
      a = slot(m[1]); b = slot(m[2]);
      if (b.day === null) b.day = a.day;
    }
    if (a) {
      if (a.day === null) a.day = b.day === null || /저녁|점심|아침/.test(m[1]) ? 0 : b.day;
      if (b.day === null) b.day = a.day;
      if (!b.meal) b.meal = a.meal; else if (!a.meal) a.meal = b.meal;
      return a.day === b.day && a.meal === b.meal ? null : { intent: 'plan-exchange', from: a, to: b, text: raw };
    }
    if ((m = new RegExp('^(' + DAY + ')?(?:에|은|는|에는|엔)? ?(' + MEAL + ')?(?:에|은|는|에는|엔)? ?(?:(회식|모임|약속|여행|출장|캠핑)(?:이|을|를)? ?(?:이?야|이?에요|있어|있어요|있음|가|가요|갈 ?거야|잡혔어|있네)|(집에 ?(?:아무도 ?)?(?:없어|없어요|없을 ?거야|안 ?있어))|(?:나가서|밖에서) ?(?:먹을 ?(?:거야|래|게|듯)|먹기로 ?했어|먹어))$').exec(t)) && (m[1] || m[2])) {
      if (m[1] && m[2] && m[3] === '약속') return null; // '내일 저녁 약속 있어'는 그 끼니만 비워요
      var s = slot((m[1] || '') + ' ' + (m[2] || '')), days = [s.day || 0];
      if (/주말/.test(m[1] || '')) {
        var wd = new Date(today + 'T00:00:00').getDay();
        var sat = wd === 0 ? -1 : 6 - wd;
        if (/다음/.test(m[1])) sat += 7;
        days = [sat, sat + 1].filter(function (d) { return d >= 0; });
      }
      return { intent: 'plan-away', days: days, meal: s.meal, label: m[3] && m[3] !== '약속' && m[3] !== '모임' ? m[3] : m[4] ? '집에 없음' : '외식', text: raw };
    }
    return null;
  }

  /** 마트에서 장 보며 하는 말: 담았다·없대·적어 둬·코너 왔어·다 사면 얼마야 */
  function martSay(text, ctx) {
    var raw = String(text || '').replace(/\s+/g, ' ').trim(), t = raw.replace(/[.!~?？]+$/, ''), m, f;
    if (!ctx.presets || t.length > 50) return null;
    var shop = ctx.shopping || [], home = ctx.nonFood || [];
    var bare = function (n) { return normalize(String(n).replace(/ (?:[0-9.]+|한|두|세|네) ?\S*$/, '')); };
    var onList = function (w) { var c = canonical(w, ctx.synonyms || {}); return shop.filter(function (n) { return bare(n) === normalize(w) || normalize(n) === normalize(w) || canonical(bare(n), ctx.synonyms || {}) === c; })[0] || null; };
    // 재료나 생활용품 이름만 있을 때만(모르는 말이 섞이면 null)
    var things = function (s) {
      var l = foodList(s, ctx);
      if (l && l.length) return l;
      var ws = String(s).split(/\s*,\s*|\s+/).map(function (w) { return w.replace(/(?:이랑|랑|하고|와|과|은|는|을|를|도)$/, ''); }).filter(Boolean);
      return ws.length && ws.every(function (w) { return home.indexOf(w) >= 0 || onList(w) || foodList(w, ctx); }) ? ws : null;
    };
    if (/^(?:이거|이것|목록|장보기|살 ?거|여기 ?있는 ?거)?(?:에 ?있는 ?거)?(?:를|을)? ?(?:다|전부|모두) (?:사면|하면|합치면|담으면) ?(?:얼마|몇 ?원)\S{0,4}$/.test(t) || /^(?:장보기|장 ?보는 ?거|살 ?거) ?(?:총|다 ?해서|전부|모두|예상)? ?(?:얼마|금액|비용)(?:야|지|나와|나올까|쯤|정도|일까|예요|들까|들어)?(?: ?(?:돼|될까|나와|들어|야))?$/.test(t)) return { intent: 'shop-cost', text: raw };
    // '과일 뭐 사지' → 고를 것을 보여 줘요('뭐 사야 돼'는 적어 둔 목록을 묻는 말이라 그대로 둬요).
    if ((m = /^(과일|채소|야채|고기|생선|해산물|국거리|찌개거리|반찬거리|찬거리|간식|간식거리|음료|음료수|술|빵|양념|조미료|유제품)(?:은|는|을|를)? (?:뭐|뭘|무엇을|어떤 ?거) ?(?:사지|살까|사면 ?(?:좋을까|좋아|좋지|돼|될까)|사는 ?게 ?좋(?:아|을까))(?:요)?$/.exec(t) || /^(과일|채소|야채|고기|생선|해산물|국거리|찌개거리|반찬거리|찬거리|간식|간식거리|음료|음료수|술|빵|양념|조미료|유제품)(?:을|를)? (?:골라 ?(?:줘|주세요)|고를래|고르자)$/.exec(t))) return { intent: 'shop-pick', names: [m[1]], text: raw };
    if (/^(?:지금까지 |지금 |여태 )?(?:얼마나|몇 ?개|뭐|뭐뭐)(?:나)? ?(?:담았|샀)(?:지|더라|나|니)$|^(?:지금까지 |지금 |여태 )(?:얼마나|몇 ?개나?|뭐) ?담았어$/.test(t)) return ['장보기 뭐 남았어'];
    if (/^(?:나머지|남은 ?거|못 ?산 ?거|못 ?산 ?것|못 ?산 ?건|남은 ?건)(?:은|는)? ?(?:다음에|나중에|내일|다음 ?번에)(?: ?(?:사자|살게|살래|사야지|사야겠다|사지 ?뭐|사))?$|^(?:나머지|남은 ?거|못 ?산 ?거)(?:은|는)? (?:사자|살게|살래)$/.test(t)) return ['장보기 뭐 남았어'];
    if ((m = /^(\S+) ((?:[0-9]+|[일이삼사오육칠팔구십백천만]+)(?:천|만)? ?원(?:어치)?)(에|에다)? 담았(어|어요|다|음)$/.exec(t)) && things(m[1])) return [m[1] + ' ' + m[2] + (m[3] ? '에' : '') + ' 샀' + m[4]];
    if ((m = /^((?:[0-9]+|[일이삼사오육칠팔구십백천만]+)(?:천|만)? ?원어치) (\S+?)(?:을|를)? 샀(어|어요|다|음)$/.exec(t)) && things(m[2])) return [m[2] + ' ' + m[1] + ' 샀' + m[3]];
    if (/^(?:장바구니에 |카트에 |이제 )?다 담았(?:어|어요|다|음)$/.test(t) && shop.length) return ['장 다 봤어'];
    if (/^(?:이제 |방금 )?계산(?:은|도)? ?(?:다 )?(?:했|끝났|마쳤|끝냈)(?:어|어요|다|음)$/.test(t)) return { intent: 'shop-stock-all', text: raw };
    if ((m = /^(?:지금 |이제 )?(채소|야채|과일|고기|정육|생선|수산|유제품|음료|냉동|과자|간식)(?: ?식품)? ?(?:코너|매장)(?:에|야|이야)?(?: ?(?:왔|도착했|있)(?:어|어요|는데))?(?: ?(?:뭐|뭘) ?(?:사야 ?(?:돼|해|하지|하나|되지)|사|살까|사지))?$/.exec(t))) {
      var CAT = { '채소': '채소', '야채': '채소', '과일': '과일', '고기': '육류', '정육': '육류', '생선': '해산물', '수산': '해산물', '유제품': '유제품', '음료': '음료', '냉동': '냉동식품', '과자': '간식', '간식': '간식' };
      return { intent: 'list-ask', what: 'shopping', item: null, category: CAT[m[1]], location: null, text: raw };
    }
    if ((m = /^(.+?)(?:은|는|을|를|도)? (?:(?:카트|장바구니|바구니)에 )?(?:담았|집었|골랐|챙겼)(?:어|어요|다|음)$/.exec(t)) && (f = things(m[1])) && f.every(onList)) return { intent: 'shop-done', names: f.map(function (w) { return w; }), text: raw };
    if ((m = /^(.+?)(?:은|는|이|가)? (?:다 |벌써 )?(?:없대|없다네|없다던데|팔렸대|팔렸어|나갔대|안 ?들어왔대|안 ?판대|안 ?팔아|안 ?파네|안 ?팔던데)(?:요)?$/.exec(t)) && (f = things(m[1]))) return { intent: 'shop-keep', names: f, text: raw };
    if ((m = /^(\S+)(?:을|를|도)?(?: ((?:[0-9]+|한|두|세|네|다섯) ?(?:개|판|모|팩|봉지|봉|단|통|병|캔|마리|근|박스)))? (?:좀 )?(?:적어|메모해|써) ?(?:줘|주세요|줄래|놔|둬|놔줘|둬줘)$/.exec(t)) && (f = things(m[1])) && f.length === 1) return [f[0] + (m[2] ? ' ' + m[2] : '') + ' 사야 돼'];
    if ((m = /^(?:내일 |이따 |이따가 )?(.+?) (?:사는 ?거|사야 ?하는 ?거|사는 ?걸) (?:잊지|까먹지|잊어버리지) (?:말라고|않게|안게)(?: ?(?:해|말해|알려|적어))?(?: ?(?:줘|주세요))?$/.exec(t)) && (f = things(m[1]))) return [f.join('랑 ') + ' 사야 돼'];
    if ((m = /^(?:\S+(?:이|가) )?(.+?) (?:사|사다|사 ?와|사 ?가지고 ?와) ?달래(?:요)?$/.exec(t)) && (f = things(m[1]))) return [f.join('랑 ') + ' 사야 돼'];
    if ((m = /^(\S+?)(?:을|를|부터)? (?:먼저|제일 먼저|우선) (?:사야 ?(?:돼|해|겠다|지)|사자|살래|살게)$/.exec(t) || /^장보기(?:에서)? (?:맨|제일) ?위(?:로|에) (\S+?)(?:을|를)? (?:올려|옮겨|놔)(?: ?줘)?$/.exec(t) || /^(\S+?)(?:을|를)? 장보기(?:에서)? (?:맨|제일) ?위(?:로|에) (?:올려|옮겨|놔)(?: ?줘)?$/.exec(t)) && (f = things(m[1])) && f.length === 1) return { intent: 'shop-top', names: [onList(f[0]) || f[0]], text: raw };
    if ((m = /^(\S+) (저지방|무지방|무가당|무항생제|유기농|국산|수입산|한우|냉동|냉장|큰 ?거|작은 ?거|대용량|소포장)(?:으로|로) (사야 ?(?:돼|해|겠다)|사자|사 ?줘)$/.exec(t)) && (f = things(m[1])) && f.length === 1) return [m[2].replace(/ ?거$/, '') + ' ' + f[0] + ' 사야 돼'];
    return null;
  }

  /** '식단 하루씩 미뤄 줘'·'내일부터 저녁 식단 이틀 뒤로 밀어 줘'·'식단 하루 당겨 줘' */
  function shiftSay(raw, today) {
    var t = raw.replace(/[.!~?？]+$/, '').replace(/^(?:오늘 |어제 )?\S{1,8}(?: \S{1,8})?(?:해서|어서|아서|워서|라서|했으니까?|었으니까?|았으니까?) (?=.*식단)/, '');
    var m = /^(?:(오늘|내일|모레|[월화수목금토일]요일)부터 ?(?:는 )?)?(?:(?:남은|이번 ?주|전체) )?(아침|점심|저녁)? ?식단(?:표)?(?:을|를|은)? ?(?:(?:전부|전체|다|모두|통째로|싹) )?(?:(하루|이틀|사흘|나흘|[1-4] ?일)(?:씩|만|치)?|(내일)(?:로|부터))(?: ?(?:뒤로|뒤에|늦게|앞으로|더))? ?(미뤄|미루자|미룰래|밀어|밀자|늦춰|늦추자|옮겨|당겨|당기자|땡겨)(?: ?(?:줘|주세요|줄래|둬))?$/.exec(t);
    if (!m) return null;
    var by = m[4] ? 1 : { '하루': 1, '이틀': 2, '사흘': 3, '나흘': 4 }[m[3]] || parseInt(m[3], 10);
    if (/^(?:당|땡)/.test(m[5]) || /앞으로/.test(t)) by = -by;
    return { intent: 'plan-shift', from: m[1] ? voiceDay(m[1], today) : 0, by: by, meal: m[2] ? { '아침': 'breakfast', '점심': 'lunch', '저녁': 'dinner' }[m[2]] : null, text: raw };
  }

  /**
   * from 날짜부터 남은 식단을 by일만큼 통째로 옮겨요. 이미 먹은 끼니와 집에 없는 날('여행'·'외식')은 날짜에 매인 일이라 제자리에 두고 건너뛰어요.
   * 당길 때는 빈 끼니만큼만 당겨요. 바뀌는 게 없으면 null, 있으면 { plan, moved }
   */
  function planShift(plan, today, from, by, meal) {
    if (!plan || !plan.days || !by) return null;
    var start = from < today ? today : from, moved = 0, out = [], byMeal = {};
    var tied = function (d) { return d.done || (!d.recipeId && /^(?:여행|출장|외식|집에 없음|회식|캠핑)$/.test(d.label || '')); };
    plan.days.forEach(function (d) {
      var k = d.meal || 'dinner';
      if (d.date < start || (meal && k !== meal) || tied(d)) out.push(d);
      else (byMeal[k] = byMeal[k] || []).push(d);
    });
    var stay = {};
    out.forEach(function (d) { stay[slotKey(d.date, d.meal)] = true; });
    Object.keys(byMeal).forEach(function (k) {
      var last = '', used = {}, rows = sortPlanDays(byMeal[k]);
      rows.forEach(function (d) {
        if (!d.recipeId && !d.label) return;
        var to = addDays(d.date, by);
        if (to < start) to = start;
        if (last && to <= last) to = addDays(last, 1);
        while (stay[slotKey(to, k)]) to = addDays(to, 1);
        last = to; used[to] = true;
        if (to !== d.date) moved++;
        out.push(Object.assign({}, d, { date: to }));
      });
      // 옮기고 비게 된 칸은 빈 끼니로 남겨요
      rows.forEach(function (d) { if (!used[d.date]) out.push({ date: d.date, meal: k, recipeId: null, done: false, locked: false, skip: [] }); });
    });
    return moved && out.length <= 42 ? { plan: { start: plan.start, days: sortPlanDays(out) }, moved: moved } : null;
  }

  /** 식단 두 칸의 메뉴를 맞바꿔요. 없는 칸은 새로 만들고, 둘 다 비었거나 이미 먹은 끼니면 null */
  function planExchange(plan, today, a, b) {
    var at = function (p, s) { var hit = null; (p && p.days || []).forEach(function (d) { if (slotKey(d.date, d.meal) === slotKey(s.date, s.meal)) hit = d; }); return hit; };
    var x = at(plan, a), y = at(plan, b);
    if (!plan || (x && x.done) || (y && y.done) || !((x && (x.recipeId || x.label)) || (y && (y.recipeId || y.label)))) return null;
    var none = { recipeId: null, label: undefined };
    return planPut(planPut(plan, today, a.date, a.meal, y || none), today, b.date, b.meal, x || none);
  }

  /** 부엌에서 흔히 하는 말: 저녁만 짜줘·내일 저녁만 짜줘·굶었어·밖에서 먹었어·찜닭 만드는 법·커피 내렸어 */
  // 부엌에서 쓰는 어림 단위
  var MEASURES = [
    [/^종이컵$/, '종이컵', '종이컵 가득이면 약 180ml예요. 요리할 때 한 컵(200ml)보다 조금 적어요.'],
    [/^(?:계량)?컵$/, '컵', '한 컵은 200ml예요. 종이컵으로는 가득 한 컵보다 조금 많아요.'],
    [/^(?:큰 ?술|테이블 ?스푼|스푼|숟가락|숟갈|밥 ?숟가락|T)$/, '큰술', '한 큰술은 15ml예요. 밥숟가락으로는 수북하게 한 숟갈쯤이에요.'],
    [/^(?:작은 ?술|티 ?스푼|t)$/, '작은술', '한 작은술은 5ml예요. 세 번이면 한 큰술이에요.'],
    [/^(?:소주 ?잔|소주 ?컵)$/, '소주잔', '소주잔 한 잔은 약 50ml예요. 네 잔이면 한 컵이에요.'],
    [/^근$/, '근', '한 근은 고기는 600g, 채소와 과일은 보통 400g이에요.'],
    [/^(?:cc|씨씨|시시)$/i, 'cc', '1cc는 1ml와 같아요.'],
    [/^되$/, '되', '한 되는 약 1.8L예요. 쌀 한 되는 약 1.6kg이에요.']
  ];
  /** 앱이 대신 못 하는 부탁과 단위 묻기: 모른다고만 하지 않고 할 수 있는 일로 이어 줘요. */
  function beyondSay(t, text, ctx) {
    var m, past = function (topic, name) { return { intent: 'beyond', topic: topic, names: name ? [name] : [], text: text }; };
    var food = function (w) { w = String(w || '').trim(); return w && !/ /.test(w) && foodPreset(w, ctx.presets) ? w : ''; };
    if ((m = /^(?:한 ?|1 ?)?([가-힣]+(?: ?[가-힣]+)?|cc|T|t)(?:이|은|는|가)? ?(?:대략 )?(?:몇|얼마나?) ?(?:ml|미리|밀리(?:리터)?|cc|그램|g|리터)?(?:야|이야|예요|이에요|지|인지|정도야|쯤이야|돼|들어가)$/.exec(t))) {
      var un = MEASURES.filter(function (x) { return x[0].test(m[1]) || x[0].test(m[1].replace(/[이은는가]$/, '')); })[0];
      if (un) return { intent: 'beyond', topic: 'measure', names: [], say: un[2], text: text };
    }
    if ((m = /^(\S+?)(?:은|는|을|를)? 몇 ?(?:큰 ?술|작은 ?술|스푼|숟가락|숟갈|꼬집)(?: ?(?:넣어|넣지|넣을까|넣어야 ?돼|필요해))?$/.exec(t)) && food(m[1])) return { intent: 'kitchen-ask', names: [m[1]], kind: 'other', text: text };
    // '10분 뒤에 고기 꺼내라고 알려 줘': 할 일을 이름표로 붙인 타이머
    if ((m = /^(.+?(?:분|초|시간)(?: ?반)?) ?(?:뒤|후|있다가)(?:에)? (?!.*(?:한테|에게))(.{1,20}?)(?:으?라고|자고) ?(?:알려|말해|얘기해) ?(?:줘|주세요|줄래)$/.exec(t))) {
      var tm = parseVoiceCommand(m[1] + ' 뒤에 알려 줘', ctx);
      if (tm && tm.intent === 'timer') return Object.assign({}, tm, { label: m[2] + '기', text: text });
    }
    var STORE = '(?:쿠팡|마켓 ?컬리|컬리|배민|배달의 ?민족|요기요|네이버|이마트|홈플러스|오아시스)(?: ?앱)?(?:에서|으로|로|에)?';
    if (new RegExp('^' + STORE + ' ?(?:열어|켜|들어가) ?줘$').test(t)) return past('order');
    if ((m = /^(.*?) ?(주문해|시켜|배달해|결제해) ?(?:줘|주세요|줄래)$/.exec(t))) {
      var rest = m[1].replace(new RegExp('(?:^| )' + STORE + '(?= |$)'), ' ').replace(/(?:^| )(?:배달|주문|이거|그거|장바구니)(?:을|를|로|으로)?(?= |$)/, ' ').trim(), nm = food(rest) || food(rest.replace(/[을를]$/, ''));
      if (nm ? m[2] !== '주문해' || rest !== m[1].trim() : !rest) return past('order', nm);
    }
    if (/(?:어디가|어디서|어느 ?마트가) ?(?:제일 |가장 |더 )?(?:싸|저렴)|최저가|(?:제일|가장) ?싼 ?(?:데|곳|마트)|(?:세일|할인)하는 ?(?:데|곳|마트)/.test(t)) return past('price', food(t.split(' ')[0].replace(/[은는이가]$/, '')) || food(t.split(' ')[0]));
    if (/^(?:(?:오늘|내일|근처|가까운|이번 ?주말|일요일)(?:에)? )*(?:마트|이마트|시장|홈플러스|롯데마트|코스트코|하나로마트|편의점|다이소)(?:는|은|가|이)? ?(?:(?:오늘|내일|일요일|이번 ?주말)(?:은|는|도|에)? )?(?:몇 ?시(?:까지|에) ?(?:해|열어|여|닫아|끝나)|쉬어|쉬나|쉬는 ?날(?:이야|인가|이지)?|문 ?(?:열어|열었어|닫아|닫았어)|휴무(?:야|일이야)?|어디 ?(?:있어|야)|알려 ?줘|찾아 ?줘)$/.test(t)) return past('store');
    if (!/한테|에게|(?:분|초|시간) ?(?:뒤|후|있다가)/.test(t) && (/(?:라고|자고) ?(?:알려|말해|얘기해) ?(?:줘|주세요|줄래)$/.test(t) && !/녹이|해동/.test(t) || /(?:^| )깨워 ?(?:줘|주세요)$|^알람(?:을)? ?(?:좀 )?(?:맞춰|울려|해|설정해|켜) ?줘$|^(?:내일|모레|이따가?|나중에)(?: ?(?:아침|점심|저녁)에?| ?\d+시에)? 알려 ?줘$/.test(t))) return past('remind');
    if (/^(?:냉장고|냉장실|냉동실)(?:의)? ?온도(?:가|는|를)? ?(?:몇 ?도(?:야|지|로 ?해|로 ?맞춰|가 ?좋아)?|어때|얼마야|올려 ?줘|내려 ?줘|낮춰 ?줘|높여 ?줘|맞춰 ?줘|알려 ?줘)$/.test(t)) return past('temp');
    if (/^(?:(?:오늘|내일|지금|주말|이번 ?주)(?:에)? )?(?:날씨|기온|미세 ?먼지)(?:는|가)?(?: ?(?:어때|알려 ?줘|좋아|추워|더워))?$|^(?:오늘|내일) (?:비|눈) ?(?:와|오나|온대|올까)$|^(?:\S{1,6} )?(?:노래|음악|라디오|유튜브|티비|TV|영화|넷플릭스)(?:를|을)? ?(?:좀 )?(?:틀어|켜|재생해|꺼|열어) ?줘$|^(?:오늘 )?뉴스 ?(?:알려 ?줘|틀어 ?줘|뭐 ?있어)$|^(?:(?:거실|방|부엌|주방) )?(?:불|전등|에어컨|보일러|선풍기)(?:을|를)? ?(?:켜|꺼) ?줘$|^(?:\S+(?:한테|에게) )?(?:전화|문자)(?:를)? ?(?:해|보내|걸어) ?줘$|^인터넷에서 ?찾아 ?줘$/.test(t)) return past('outside');
    return null;
  }

  /** '딸기 싹'·'딸기 1개 더'처럼 아는 재료 뒤에 꾸밈말이 남으면 떼요. 그 이름 그대로 적어 둔 재료가 있으면 두어요. */
  var NAME_TAIL = /^(?:싹|반쯤|절|살짝|마지막(?: ?거| ?것)?|다|다 먹었대|꺼내|더|이제|또|한 ?(?:입|숟갈|숟가락|모금)|버릴 ?거야|버려야|음식물 ?쓰레기로|깨져서|\d+\S{1,3}(?: ?(?:꺼내|더|째|남기고|빼고))?)$/;
  function trimNames(r, ctx) {
    var c = r && r.intent === 'confirm' ? r.cmd : r;
    if (!c || !/^(?:eat|waste|shop-add)$/.test(c.intent) || !Array.isArray(c.names) || !ctx || !ctx.presets) return r;
    var clean = c.names.map(function (n) {
      var at = String(n).indexOf(' ');
      if (at < 0 || (c.intent === 'shop-add' && /\d/.test(n)) || (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(n); })) return n;
      var head = n.slice(0, at), tail = n.slice(at + 1).trim();
      return NAME_TAIL.test(tail) && ctx.presets.some(function (p) { return presetKeys(p).indexOf(normalize(head)) >= 0; }) ? head : n;
    });
    if (clean.join() === c.names.join()) return r;
    var next = Object.assign({}, c, { names: clean });
    return c === r ? next : Object.assign({}, r, { cmd: next });
  }

  /**
   * 재료 하나를 두고 묻는 말. 묻기만 했는데 먹음·지우기·넣기로 듣거나 쓴 돈을 답하지 않게, 아는 말로 바꿔 다시 들어요.
   * 값이 글이면 그 말로 바꾸고, 객체면 그대로 답해요.
   */
  var FOOD_ASKS = [
    [/^(?:얼마|몇 ?원|얼마나) ?(?:줬어|주고 ?샀어|줬지|줬더라|들었어)$/, ' 얼마에 샀어'],
    [/^(?:(?:원래|보통|요즘) ?)?(?:가격|값)(?:은|이)? ?(?:알려 ?줘|얼마야|어때|뭐야)$|^(?:원래|보통|요즘) ?얼마(?:야|지|였지|정도야)$/, ' 얼마야'],
    [/^(?:상했을까|상했나|상한 ?걸까|버려야 ?(?:되나|할까|하나|될까)|버릴까)$/, ' 먹어도 돼'],
    [/^(?:언제) ?(?:산|사 ?온) ?(?:거야|거지|건지|거더라)$/, ' 언제 샀어'],
    [/^(?:넣은|넣어 ?둔|냉장고에 ?넣은) ?지 ?(?:얼마나?|며칠|몇 ?일|몇 ?달|오래) ?(?:됐어|됐지|됐나|됐더라|지났어)$/, ' 언제 샀어'],
    [/^(?:(?:얼린|얼려 ?둔|냉동한) ?지 ?(?:얼마나?|며칠|몇 ?일|몇 ?달|오래) ?(?:됐어|됐지|됐나|됐더라|지났어)|언제 ?(?:얼렸어|얼렸지|얼렸더라|얼렸나|냉동했어|얼린 ?(?:거야|거지|건지)))$/, { intent: 'frozen-ask' }],
    [/^(?:얼마큼|얼만큼|얼마만큼|얼마 ?정도) ?(?:있어|있지|있나|남았어|남았지|남았나)$/, ' 얼마나 남았어'],
    [/^(?:충분해|충분할까|모자라|모자랄까|모자라나|부족해|부족할까|없나)$/, ' 얼마나 남았어', true],
    [/^(?:신선해|신선할까|싱싱해|싱싱할까|괜찮아|괜찮을까|아직 ?괜찮아|상태 ?어때|아직 ?먹을 ?만해)$/, ' 먹어도 돼', true],
    [/^(?:언제) ?(?:다 )?(?:먹었어|마셨어|먹었지|먹었더라|먹었나)$/, { intent: 'record-ask', kind: 'eat', q: 'when' }],
    [/^(?:한 ?달에|일주일에|한 ?주에|보통) ?(?:얼마나|몇 ?번|몇 ?개)(?:나)? ?(?:자주 ?)?(?:먹어|마셔|먹지|먹나)$/, { intent: 'record-ask', kind: 'eat', q: 'count' }],
    [/^(?:자주 ?(?:먹어|마셔|먹나))$/, { intent: 'record-ask', kind: 'eat', q: 'count' }, true],
    [/^(?:냉장|냉동|실온)(?:이야|인가|인지|이|보관)? ?(?:냉동|냉장|실온|상온)(?:이야|인가|인지|보관)?$/, ' 보관법'],
    [/^(?:녹이는 ?데|해동하는 ?데|해동) ?(?:얼마나|몇 ?시간|오래) ?(?:걸려|걸리지|걸리나)$/, ' 해동 어떻게 해'],
    [/^(?:(?:없는데|없을 ?때|없으면) ?)?(?:대신(?:에)? ?(?:뭐|뭘|무엇을?) ?(?:넣어|넣지|넣을까|써|쓰지|넣으면 ?돼|쓰면 ?돼)|뭐로 ?(?:바꿔|바꾸지|바꿀까|대신하지))$/, ' 없으면 뭐로 대신해'],
    [/^(?:어떻게 ?(?:먹어|먹지|먹을까|먹으면 ?(?:돼|맛있어|좋아))|뭐에 ?(?:써|쓰지|넣어|넣지|넣을까)|어디에? ?(?:써|쓰지|넣어 ?먹어|넣어 ?먹지))$/, '로 뭐 해 먹지'],
    [/^(?:꼭 ?)?익혀 ?(?:먹어)?야 ?(?:돼|하나|되나|해|할까)$/, ' 날로 먹어도 돼'],
    [/^제철(?:은|이)? ?(?:언제야|언제|언제지|몇 ?월이야|이야|인가|맞아|알려 ?줘)?$/, { intent: 'kitchen-ask', kind: 'season' }],
    [/^(?:많이 ?먹으면 ?(?:안 ?좋아|안 ?돼|어떻게 ?돼|탈 ?나)|몸에 ?좋아|건강에 ?좋아|영양소(?:가|는)? ?뭐야|영양 ?성분(?: ?알려 ?줘)?|(?:단백질|칼슘|비타민|나트륨|당|지방) ?(?:이 ?)?(?:많아|얼마야|있어|들어 ?있어)|무슨 ?맛이야|어떤 ?맛이야|영어로 ?(?:뭐야|뭐라고 ?해)|냄새(?:는|를)? ?(?:어떻게 ?(?:없애|빼|잡아)(?:지)?|없애는 ?(?:법|방법)|제거(?: ?방법)?)|비린내(?:는|를)? ?(?:어떻게 ?(?:없애|빼|잡아)(?:지)?|없애는 ?(?:법|방법)))$/, { intent: 'kitchen-ask', kind: 'other' }]
  ];
  function foodAsk(text, ctx) {
    if (typeof text !== 'string' || !ctx || !ctx.presets) return null;
    var raw = text.replace(/\s+/g, ' ').trim(), t = raw.replace(/[.!~?？ ]+$/, ''), asked = /[?？][.!~ ]*$/.test(raw), at = t.indexOf(' ');
    if (at < 0 || t.length > 40) return null;
    var known = function (w) { return ctx.presets.some(function (x) { return x.name === w || (x.aliases || []).indexOf(w) >= 0; }) || !!(ctx.more && moreFood(w, ctx.more, true)) || (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(w); }); };
    for (var i = at; i > 0; i = t.indexOf(' ', i + 1)) {
      var head = t.slice(0, i), tail = t.slice(i + 1), w = known(head) ? head : head.replace(/(?:은|는|이|가|을|를|도)$/, '');
      if (!known(w)) continue;
      for (var j = 0; j < FOOD_ASKS.length; j++) {
        var row = FOOD_ASKS[j];
        // '두부 부족해'처럼 물음표가 있어야만 묻는 말인 것도 있어요
        if (!row[0].test(tail) || (row[2] && !asked && !/(?:까|나)$/.test(tail))) continue;
        if (typeof row[1] !== 'string') return Object.assign({ name: w, names: [w], span: null }, row[1], { text: text });
        var say = w + (row[1] === '로 뭐 해 먹지' ? josa(w, '으로', '로') + ' 뭐 해 먹지' : row[1]), k = shelfSay(say, ctx) || askSafe(parseVoiceCommand(say, ctx), say);
        if (k && k.intent !== 'unknown') { k.text = text; return k; }
      }
    }
    return null;
  }

  /** 냉장고에 있거나 재료 목록에 있는 이름이면 그 이름, 아니면 null (비슷한 이름은 치지 않아요) */
  function plainFood(w, ctx) {
    w = String(w || '').replace(/ (?:다|또|좀|많이|자주|매일|엄청|진짜|정말|거의|벌써)(?= |$)/g, '').trim();
    var n = [w, w.replace(/(?:은|는|이|가|을|를|도)$/, '')].filter(function (x) {
      var k = normalize(x);
      return k && ((ctx.items || []).some(function (i) { return normalize(i.name) === k; }) || ctx.presets.some(function (p) { return presetKeys(p).indexOf(k) >= 0; }) || !!(ctx.more && moreFood(x, ctx.more, true)));
    });
    return n[0] || null;
  }

  /** '두부랑 우유 먹어도 돼'의 앞쪽 재료 이름들. 재료가 아닌 말이 나오면 멈춰요. */
  function foodsAhead(text, ctx) {
    var out = [];
    String(text || '').trim().split(/[ ,]+/).every(function (w) {
      var hit = [w, w.replace(/(?:이랑|랑|하고|와|과)$/, ''), w.replace(/(?:이랑|랑|하고|와|과|은|는|이|가|을|를|도)$/, '')].map(function (x) { return plainFood(x, ctx); }).filter(Boolean)[0];
      if (hit && out.indexOf(hit) < 0) out.push(hit);
      return !!hit;
    });
    return out;
  }

  /** 한 재료를 말한 문장 알아듣기 */
  function hearFood(text, ctx) {
    return giveWords(text, ctx) || tidyPlace(text, ctx) || shelfSay(text, ctx) || foodAsk(text, ctx) || recipeWords(text, ctx) || orBeyond(trimNames(leekSay(askSafe(parseVoiceCommand(text, ctx), text), text, ctx), ctx), text, ctx);
  }

  // 재료마다 따로 답해도 되는 질문(아무것도 바꾸지 않아요)
  var EACH_ASK = /^(?:keep-how|record-ask|kitchen-ask|wash-how|opened-ask|price-ask|item-ask)$/;

  /** 여러 재료를 함께 물으면(먹어도 돼·버려야 돼·얼려도 돼·지났어) 모두 답하게 이름을 다 담아요. */
  function askAll(r, text, ctx) {
    if (!ctx || !ctx.presets || /같이|함께/.test(text)) return r;
    if (r.intent === 'item-ask' && /^(?:keep|freeze|expired)$/.test(r.ask) && (r.names || []).length === 1) {
      var all = foodsAhead(text, ctx);
      if (all.length > 1 && all.indexOf(r.names[0]) >= 0) return Object.assign({}, r, { names: all });
    } else if (r.intent === 'unknown' && /(?:기한(?:이|은|도)? ?)?지났(?:어|네|다|어요|네요)[.!]?$/.test(text)) {
      var old = foodsAhead(text, ctx);
      if (old.length && /^(?:(?:유통 ?|소비 ?)?기한(?:이|은|도)? ?)?(?:다 |둘 ?다 |벌써 )?지났\S*$/.test(String(text).trim().split(/[ ,]+/).slice(old.length).join(' '))) return { intent: 'item-ask', names: old, ask: 'expired', text: text };
    }
    // '두부랑 우유 어떻게 보관해': 하나씩 물은 것처럼 알아듣고 모아요
    if (!/^(?:search|unknown|spend-ask|add|item-ask|price-ask|recommend)$/.test(r.intent) || r.intent === 'item-ask' && r.names.length > 1) return r;
    var each = foodsAhead(text, ctx);
    if (each.length < 2 || each.length > 5) return r;
    var words = String(text).trim().split(/[ ,]+/).slice(each.length).join(' ');
    if (!words) return r;
    var cmds = each.map(function (n) { var p = splitVoice(n + ' ' + words, ctx); return p.length !== 1 ? null : p[0] && p[0].intent ? p[0] : hearFood(p[0], ctx); });
    if (!cmds.every(function (c, i) { return c && EACH_ASK.test(c.intent) && c.intent === cmds[0].intent && (c.names || []).length === 1 && c.names[0] === each[i]; })) return r;
    if (cmds[0].intent === r.intent && (r.names || []).length === each.length) return r;
    return { intent: 'each-ask', names: each, cmds: cmds, text: text };
  }

  /** 남의 집 일('언니네는 두부 다 먹었대')·옛날 일('작년에 두부 많이 먹었어')·하지 않은 일은 우리 냉장고를 바꾸지 않아요. 글자나 뜻을 돌려주고, 아니면 null. */
  function notHere(t, text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var m, exact = function (w) { return plainFood(w, ctx); };
    var HOUSE = '(?:(?:우리 ?)?(?:언니|누나|오빠|형|동생|친구|이모|고모|삼촌|엄마|할머니|아들|딸|이웃|장모님|시어머니)(?:네|네 ?집| ?집| ?댁)|옆집|앞집|윗집|아랫집|이웃집|친정|시댁|본가|처가)';
    var f;
    if ((m = new RegExp('^' + HOUSE + '(?:에)?(?:서|서는| 갔다가| 가서| 놀러 ?가서) (.+?)(?:을|를)? ?(먹었어|먹고 ?왔어|마셨어|마시고 ?왔어)$').exec(t)) && (f = exact(m[1]))) return { intent: 'chat', kind: 'outside', example: f + ' ' + (/^마/.test(m[2]) ? '마셨어' : '먹었어'), text: text };
    if ((m = new RegExp('^' + HOUSE + '(?:에)?서 (.+?)(?:을|를)? ?(?:가져 ?왔어|들고 ?왔어|챙겨 ?왔어)$').exec(t)) && (f = exact(m[1]))) return f + ' 받아 왔어';
    if ((m = new RegExp('^' + HOUSE + '(?:에)?(?:은|는|에는|엔|도|이|가)? (.+?)(?:이|가|을|를|은|는|도)? ?(?:먹었|마셨|버렸|상했|쉬었|썩었|떨어졌|없|얼렸|샀|썼|뜯었)(?:대|대요|어|다|다더라|다던데|다네|더라)$').exec(t)) && (f = exact(m[1]))) return { intent: 'chat', kind: 'others', example: f + ' 먹었어', text: text };
    if ((m = /^(?:작년|재작년|지난해|옛날|예전|어릴 ?때|어렸을 ?때|몇 ?년 ?전|결혼 ?전|학생 ?때)(?:에|에는|엔|에도|는|도)? (.+?)(?:을|를)? ?(먹었|마셨|샀|사 ?먹었|버렸|얼렸)(?:어|지|는데|었어|다)$/.exec(t)) && (f = exact(m[1]))) return { intent: 'chat', kind: 'past', example: f + ' ' + m[2] + '어', text: text };
    if ((m = /^(?:옆집|앞집|윗집|아랫집|이웃집) ?(?:언니|누나|오빠|형|아주머니|아줌마|아저씨|할머니|할아버지|이모|분|사람|엄마)(?:이|가|께서) (.+?)(?:을|를)? ?(?:줬어|주셨어|나눠 ?줬어|나눠 ?주셨어|갖다 ?줬어|갖다 ?주셨어)$/.exec(t)) && (f = exact(m[1]))) return f + ' 받아 왔어';
    // 해야 하는데·이따 할게: 아직 한 일이 아니에요
    var LATER = '(?:이따가?|좀 ?이따가?|나중에|조금 ?있다가?|내일|모레|주말에)';
    if ((m = new RegExp('^(?:' + LATER + ' )?(.+?)(?:을|를|은|는|이|가)? ?(?:버려야 ?(?:하는데|되는데|했는데|돼|해|겠다|겠네|지|할 ?듯|될 ?듯|할 ?것 ?같아|될 ?것 ?같아)|버릴 ?때(?:가)? ?(?:됐어|됐네|됐다|된 ?것 ?같아))$').exec(t)) && (f = m[1].split(/(?:이랑|랑|하고|,) ?/).map(exact)).every(Boolean)) return { intent: 'item-ask', names: f, ask: 'keep', text: text };
    if ((m = new RegExp('^(?:' + LATER + ' )?(.+?)(?:을|를|은|는)? ?(?:버릴게|버릴 ?거야|버려)$').exec(t)) && (f = exact(m[1])) && !ownsFood(f, ctx)) return { intent: 'item-ask', names: [f], ask: 'keep', text: text };
    if ((m = /^(.+?)(?:을|를|은|는)? ?(?:먹었어야지|버렸어야지|먹었어야 ?했어|버렸어야 ?했어)$/.exec(t)) && (f = exact(m[1]))) return { intent: 'keep-as-is', names: [f], wrong: false, text: text };
    if ((m = new RegExp('^' + LATER + ' (.+?)(?:을|를)? ?다 ?(?:먹을게|먹을 ?거야|마실게)$').exec(t)) && (f = exact(m[1])) && !ownsFood(f, ctx)) return { intent: 'item-ask', names: [f], ask: 'keep', text: text };
    if ((m = new RegExp('^' + LATER + ' (.+?)(?:을|를)? ?(?:(?:냉장고|냉장실|냉동실|팬트리)에 ?)?(?:넣을게|넣을 ?거야|넣어 ?둘게|넣어 ?놓을게)$').exec(t))) {
      var fs = m[1].split(/(?:이랑|랑|하고|,) ?/).map(exact);
      if (fs.every(Boolean)) return { intent: 'not-come', later: true, names: fs, text: text };
    }
    if ((m = /^(.+?) 안 ?버리고 ?(?:그냥 |다 )?(먹었어|마셨어)$/.exec(t))) return m[1] + ' ' + m[2];
    if ((m = /^(.+?) (?:오면|도착하면|배달 ?오면) ?(?:냉장고에 )?(?:넣어 ?줘|넣어 ?놔|넣을게|말할게|말해 ?줄게|적어 ?줘)$/.exec(t)) && (f = exact(m[1]))) return { intent: 'not-come', names: [f], text: text };
    if ((m = /^(?:이따|이따가|좀 ?이따|좀 ?이따가|나중에|조금 ?있다가) (.+ (?:살게|사 ?올게|살 ?거야|사야지|사야겠다))$/.exec(t))) return m[1];
    if ((m = /^(.+?)(?:이|가)? ?있었는데 ?(?:없어졌어|사라졌어|없네|안 ?보여)$/.exec(t)) && (f = exact(m[1]))) return f + ' 어디 갔지';
    if ((m = /^(.+?) 먹을 ?사람(?:이|은|도)? ?(?:없어|없네|아무도 ?없어)$/.exec(t)) && (f = exact(m[1]))) return ownsFood(f, ctx) ? { intent: 'keep-as-is', names: [f], wrong: false, text: text } : { intent: 'unknown', text: text };
    if ((m = /^(.+?)(?:은|는)? ?(?:안 ?사려고|안 ?살래|그만 ?사|그만 ?살래|그만 ?사자)$/.exec(t)) && (f = exact(m[1]))) return f + ' 안 살 거야';
    return null;
  }

  /**
   * 주고받는 말: '두부 안 왔어'는 넣지 않고, '딸기 나눔했어'·'팔았어'·'동생 싸 줬어'는 나간 것, '빌려 왔어'는 들어온 것이에요.
   */
  var WHO = '(?:옆집|옆|이웃|앞집|윗집|아랫집|동생|언니|누나|오빠|형|엄마|아빠|어머니|아버지|어머님|아버님|할머니|할아버지|이모|고모|삼촌|친구|부모님|시댁|친정|시어머니|장모님|딸|아들|애들?|아이들?|남편|아내|와이프|회사|조카|선생님|동료|경비실|경비 ?아저씨)(?:들)?(?:네)?(?:한테|에게|에|께)?';
  function giveWords(text, ctx) {
    if (typeof text !== 'string' || !ctx || !ctx.presets || text.length > 40 || /[?？]/.test(text)) return null;
    var t = text.replace(/\s+/g, ' ').replace(/[.!~ ]+$/, '').trim(), m;
    // 양을 뺀 재료 이름. 모르는 말이면 null
    var food = function (head) {
      var h = head.replace(/^(?:주문한|시킨|산|택배로 시킨) /, '').replace(/(?:은|는|이|가|을|를|만)$/, ''), w = ownsFood(h, ctx) || foodPreset(h, ctx.presets) || (ctx.more && moreFood(h, ctx.more, true)) ? h : null;
      return w && !/^(?:배달|택배|주문|다|전부|이거|그거)$/.test(w) ? w : null;
    };
    var NO = '(?:아직(?:도)? )?(?:(?:배송|배달|도착|입고)(?:이|가)? ?(?:안|못) ?(?:왔어|됐어|했어)|(?:안|못) ?(?:왔어|오네|온대|온다|왔네|받았어|가져왔어|들어왔어|도착했어)|(?:누락됐어|빠져 ?있어|빠져서 ?왔어|빠뜨리고 ?왔어))';
    if ((m = new RegExp('^(.+?) ' + NO + '$').exec(t))) {
      var no = food(m[1]);
      if (no || /^(?:배달|택배|주문한 ?(?:거|것)|시킨 ?(?:거|것))(?:이|가|은|는)?$/.test(m[1])) return { intent: 'not-come', names: no ? [no] : [], text: text };
      return { intent: 'unknown', text: text }; // '엄마 안 왔어': 재료로 넣지 않아요
    }
    if (/^(?:시킨|주문한) ?(?:거|것)(?:은|는|이|가)? ?(?:다|전부|모두) ?(?:왔어|도착했어|받았어)$/.test(t)) return hearAs('마트 다녀왔어');
    if ((m = /^(.+?) (?:나|저|우리)(?:한테|에게|네)? ?(?:나눠 ?|갖다 ?|싸 ?)?줬어$/.exec(t)) && food(m[1])) return hearAs(m[1] + ' 받아 왔어');
    // 집에 없는 '귤 나눠 줬어'는 받았는지 줬는지 몰라서 먼저 물어요
    var one1 = (m = /^(.+?) 나눠 ?줬어$/.exec(t)) && food(m[1].replace(/ .*$/, ''));
    if (one1 && !ownsFood(one1, ctx)) { var got = hearAs(m[1] + ' 받아 왔어'); return got && got.intent === 'add' ? { intent: 'confirm', cmd: got, text: text } : got; }
    if ((m = new RegExp('^(.+?) (?:' + WHO + ' ?(?:나눠 ?|싸 ?|갖다 ?|선물해 ?)?(?:줬어|드렸어)|싸 ?줬어|나눠 ?줬어|(?:' + WHO + ' ?)?(?:나눔했어|나눔 ?했어|기부했어|선물했어)|(?:(?:당근|당근마켓|중고)(?:에|에서|으로)? ?)?(팔았어))$').exec(t)) && food(m[1].replace(/ .*$/, ''))) {
      var g = hearAs(m[1] + ' 친구한테 줬어');
      if (!g) return null;
      if (g.intent === 'eat') { g.gave = true; if (m[2]) g.sold = true; return g; }
      return g.intent === 'search' ? Object.assign(g, { gone: true }) : null;
    }
    if ((m = /^(.+?) 빼고 ?(?:다|전부|모두) ?(?:왔어|도착했어|받았어)$/.exec(t))) return hearAs(m[1] + ' 빼고 다 샀어');
    if ((m = /^(.+?) (?:빌려|꿔|꾸어) ?왔어$/.exec(t)) && food(m[1])) return hearAs(m[1] + ' 받아 왔어');
    if ((m = /^(.+?) 바꿔 ?줬어$/.exec(t)) && food(m[1]) && !ownsFood(food(m[1]), ctx)) return hearAs(m[1] + ' 받아 왔어');
    if ((m = /^(.+?) (?:우리 )?(?:강아지|고양이|개|새)(?:가|이) ?(?:다 )?먹었어$/.exec(t)) && food(m[1].replace(/ .*$/, ''))) return hearAs(m[1] + ' 먹었어');
    // 냉장고에 없는 재료가 깨졌거나 두고 왔으면 지울 게 없다고 알려 줘요
    if ((m = /^(\S+) (?:깨졌어|터졌어|두고 ?왔어|놓고 ?왔어|곰팡이(?:가)? ?(?:폈어|피었어|생겼어))$/.exec(t)) && food(m[1]) && !ownsFood(food(m[1]), ctx)) return { intent: 'search', names: [food(m[1])], gone: true, text: text };
    return null;
    function hearAs(say) {
      var one = splitVoice(say, ctx)[0], k = one && one.intent ? one : askSafe(parseVoiceCommand(typeof one === 'string' ? one : say, ctx), say);
      if (!k || k.intent === 'unknown') return null;
      k.text = text;
      return k;
    }
  }

  /** 자리와 기한을 고치는 말을 이미 아는 말로 바꿔 들어요: '두부 냉동실 갔어'·'냉동실 아니고 냉장실이야'·'도로 넣었어'·'일주일 더 늘려 줘' */
  function tidyPlace(text, ctx) {
    if (typeof text !== 'string' || !ctx || !ctx.presets || text.length > 40 || /[?？]/.test(text)) return null;
    var t = text.replace(/\s+/g, ' ').replace(/[.!~ ]+$/, '').trim(), m;
    var P = '(냉장실|냉장고|냉동실|냉동고|실온|상온|찬장|팬트리|김치냉장고)';
    var hear = function (head, say, fresh) {
      var w = head.replace(/(?:은|는|이|가|을|를)$/, ''), name = ownsFood(head, ctx) ? head : ownsFood(w, ctx) ? w : null;
      if (!name && fresh && foodPreset(w, ctx.presets)) { name = w; say = fresh; } // 집에 없던 재료면 새로 넣어요
      if (!name || /^(?:다|전부|모두|이거|그거)$/.test(name)) return null;
      var one = splitVoice(name + ' ' + say, ctx)[0], k = one && one.intent ? one : askSafe(parseVoiceCommand(typeof one === 'string' ? one : name + ' ' + say, ctx), name + ' ' + say);
      if (!k || k.intent === 'unknown') return null;
      k.text = text;
      return k;
    };
    var way = function (w) { return w + (/[가-힣]/.test(w) && (w.charCodeAt(w.length - 1) - 0xAC00) % 28 % 8 ? '으로' : '로'); };
    if ((m = new RegExp('^(.+?) ' + P + '(?:에|이|가)? ?(?:아니고|아니라|말고) ' + P + '(?:에|로|으로)?(?: ?(?:이야|야|이에요|예요|있어|뒀어|넣었어))?$').exec(t))) return hear(m[1], way(m[3]) + ' 옮겨 줘');
    if ((m = new RegExp('^(.+?) ' + P + '(?:으로|로)? ?(?:갔어|들어갔어|보냈어|보내 ?줘|보낼게|직행)$').exec(t))) return hear(m[1], way(m[2]) + ' 옮겼어', m[2] + '에 넣었어');
    if ((m = new RegExp('^(.+?) (?:찬장|팬트리)(?:으로|로)$').exec(t))) return hear(m[1], '실온으로 옮겨 줘');
    if ((m = /^(.+?) (?:다시|도로) (장보기.*)$/.exec(t))) return hear(m[1], m[2]);
    // 꺼냈다가 도로 넣은 것은 새로 산 것이 아니에요
    if ((m = new RegExp('^(.+?) (?:(?:다시|도로) )?(?:' + P + '에 )?(?:(?:다시|도로) )?(?:넣었어|넣어 ?놨어|넣어 ?뒀어|넣어 ?놓았어)$').exec(t)) && /(?:^| )(?:다시|도로) /.test(t)) {
      // 자리를 말하지 않으면 원래 있던 자리예요
      var was = (ctx.items || []).filter(function (i) { return canonical(i.name, ctx.synonyms) === canonical(m[1], ctx.synonyms); })[0];
      var spot = m[2] || { freezer: '냉동실', pantry: '실온' }[was && was.location] || '냉장실';
      return hear(m[1], way(spot) + ' 옮겼어', spot + '에 넣었어');
    }
    if ((m = /^(.+?)(?: (?:유통기한|소비기한|기한))?(?:을|를)? (\d+ ?일|하루|이틀|사흘|나흘|일주일|열흘|보름|\d+ ?주|한 ?달) ?(더 )?(?:늘려|늘려 ?줘|늘릴래|연장|연장해|연장해 ?줘|미뤄|미뤄 ?줘)$/.exec(t))) return hear(m[1], '기한 ' + m[2] + ' 늘려 줘');
    if ((m = /^(.+?) (?:위치|보관 ?장소)(?:를|을)? ?(?:바꿔|바꿔 ?줘|바꿀래|옮겨 ?줘|변경|변경해 ?줘)$/.exec(t))) return hear(m[1], '자리 바꿔 줘');
    if ((m = /^(.+?) (?:(?:유통기한|소비기한|기한|날짜)(?:을|를)? ?다시 ?(?:정해 ?줘|정할래|적을래|적어 ?줘|넣을래|입력할래|쓸래)|(?:제조일|만든 ?날)(?:이|은|자)? .+)$/.exec(t))) return hear(m[1], '기한 고칠래');
    return null;
  }

  /** 요리 하나를 두고 하는 말('계란말이 너무 짜'·'떡볶이 맛있었어'·'파스타 어떻게 만들어')과 가계부·예산을 지우는 말. */
  function recipeWords(text, ctx) {
    if (typeof text !== 'string' || !ctx || !ctx.presets) return null;
    var raw = text.replace(/\s+/g, ' ').trim(), t = raw.replace(/[.!~?？ ]+$/, ''), asked = /[?？][.!~ ]*$/.test(raw), m;
    if (t.length > 40) return null;
    var hear = function (say) { var one = splitVoice(say, ctx)[0], k = one && one.intent ? one : askSafe(parseVoiceCommand(typeof one === 'string' ? one : say, ctx), say); if (!k || k.intent === 'unknown') return null; k.text = text; return k; };
    // '가계부에서 어제 거 지워 줘'는 마지막에 적은 것이 아니라 그날 쓴 것이에요
    if ((m = /^(?:가계부(?:에서|에)? ?)?(오늘|어제|그저께|그제) ?(?:가계부|지출|쓴 ?돈|(?:적은|쓴) ?(?:거|것))?(?: ?(?:거|것))?(?:를|을)? ?(?:지워|지워 ?줘|빼|빼 ?줘|삭제해?|삭제해 ?줘|취소해?|취소해 ?줘)$/.exec(t)) && /가계부|지출|쓴/.test(t)) return hear(m[1] + ' 쓴 거 취소');
    if (/^(?:이번 ?달|이달)(?:에|은)? ?(?:식비|돈|생활비)?(?:를|을)? ?(?:너무 |좀 )?(?:많이|적게) ?(?:썼어|썼나|쓴 ?거야|쓴 ?편이야)$/.test(t) && (asked || /나$|거야$|편이야$/.test(t))) return hear('지난달이랑 비교해 줘');
    if (/^(?:식비 ?)?예산(?:은|을)? ?(?:없애|없애 ?줘|지워|지워 ?줘|삭제해?|삭제해 ?줘|취소해?|취소해 ?줘|안 ?쓸래|안 ?정할래|꺼|꺼 ?줘|필요 ?없어)$/.test(t)) return { intent: 'budget', off: true, amount: null, text: text };
    var at = t.indexOf(' '), all = ctx.allRecipes || ctx.recipes || [];
    var dish = function (w) { return all.filter(function (r) { return normalize(r.name) === normalize(w); })[0]; };
    for (var i = at; i > 0; i = t.indexOf(' ', i + 1)) {
      var head = t.slice(0, i), tail = t.slice(i + 1), d = dish(head) || dish(head.replace(/(?:은|는|이|가|을|를|도)$/, ''));
      if (d) {
        if (/^(?:진짜 |정말 |너무 |완전 |아주 )*(?:맛있었어|맛있더라|맛있었다|최고였어|괜찮았어|잘 ?됐어|성공했어|성공)$/.test(tail) && !asked) return { intent: 'confirm', cmd: { intent: 'fav', name: d.name, on: true, text: text }, text: text };
        if (/^(?:진짜 |정말 |너무 |완전 |좀 )*(?:별로였어|별로더라|맛없었어|맛없더라)$/.test(tail) && !asked) return { intent: 'confirm', cmd: { intent: 'hide', name: d.name, on: true, text: text }, text: text };
        // '이'로 끝나는 요리('떡볶이')는 토씨로 잘못 떼여서 간을 맞추는 말로 못 들었어요
        if (/^(?:너무 |좀 |많이 )*(?:짜|짜다|짜네|싱거워|싱겁다|싱겁네|매워|맵다|맵네|달아|달다|다네|시어|시다)$/.test(tail) && !asked) return hear((/(?:국|찌개|탕|전골|스프|수프|카레|라이스)$/.test(d.name) ? '국이 ' : '계란찜 ') + tail);
        if (/^(?:재료비(?:는|가)? ?)?(?:얼마(?:나)? ?(?:들어|드나|들지|들까|해|야|정도 ?들어)|재료비 ?(?:얼마야)?|비싸|비싼가)$/.test(tail)) return hear(d.name);
        if ((m = /^((?:오늘|내일|모레|글피|주말|(?:이번 ?주 |다음 ?주 )?[월화수목금토일]요일)(?: ?(?:아침|점심|저녁))?)(?:에|은)? ?(?:할 ?거야|할게|할래|해야지|하자|만들 ?거야|만들게|만들래|만들자)$/.exec(tail))) return hear(m[1] + '에 ' + d.name + ' 할 거야');
      } else if (i === at && /^(?:어떻게 ?(?:만들어|만들지|해|하지|해 ?먹어)|만드는 ?(?:법|방법)(?: ?알려 ?줘)?|해 ?줘|만들어 ?줘|땡겨|당긴다|당겨|또 ?해 ?먹자|(?:할|만들) ?수 ?있어|재료 ?(?:있어|뭐야|뭐 ?필요해)|뭐 ?(?:필요해|들어가)|몇 ?분 ?걸려|어려워|쉬워)$/.test(tail)) {
        // '파스타'·'찌개'처럼 여러 요리를 묶어 부르는 말
        var k = hear(head + ' 레시피');
        if (k && k.intent === 'dish-kind') return k;
      }
    }
    return null;
  }

  /** '두부 얼마나 가'·'밥 얼리면 며칠 가'·'우유 뜯으면 얼마나 가': 쓴 돈이 아니라 두고 먹을 수 있는 날을 묻는 말이에요. */
  function shelfSay(text, ctx) {
    if (typeof text !== 'string' || !ctx || !ctx.presets) return null;
    var t = text.replace(/\s+/g, ' ').trim().replace(/[.!~?？ ]+$/, '');
    var m = /^(\S+?(?: \S+?)??)(?:은|는|이|가|을|를|도)? (?:(얼리면|얼려 ?두면|얼려서|냉동하면|냉동실에(?:서| ?두면| ?넣으면| ?넣어 ?두면)?|냉동(?:은|으로)?)|(뜯으면|뜯고 ?나면|뜯은 ?뒤에?|개봉하면|개봉 ?후에?|따면|자르면|썰면)|(냉장고에(?:서| ?두면| ?넣으면)?|냉장하면|냉장실에서?|실온에(?:서| ?두면)?))? ?(?:얼마나?|며칠|몇 ?일|몇 ?달|(언제까지))(?:이나|동안|쯤|정도)? ?(?:오래 ?)?(가|가요|가나|갈까|버텨|(?:보관|저장) ?(?:돼|해|가능해|할 ?수 ?있어|해도 ?돼)|두고 ?먹어(?:도 ?돼)?|둬도 ?돼|놔둬도 ?돼|(먹을 ?수 ?있어|먹어도 ?돼|먹어))$/.exec(t);
    var p = !m && /^(\S+(?: \S+)?) 냉동 ?(?:보관)? ?(?:기간|기한)$/.exec(t), frozen = !!(p || (m && m[2])), opened = !!(m && m[3]);
    // '두부 언제까지 먹어'는 집에 있는 두부의 기한을 묻는 말이에요
    if ((!m && !p) || (m && (m[5] || m[7]) && !frozen && !opened)) return null;
    var w = (m || p)[1].trim(), isKnown = function (w) { return ctx.presets.some(function (x) { return x.name === w || (x.aliases || []).indexOf(w) >= 0; }) || !!(ctx.more && moreFood(w, ctx.more, true)) || (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(w); }); };
    // '포도'의 '도'처럼 이름 끝이 토씨와 같은 글자면 도로 붙여 봐요
    if (!isKnown(w)) w = [w.replace(/ /g, ''), t.split(' ').slice(0, 2).join(' '), t.split(' ')[0]].filter(isKnown)[0];
    // 집에 있는 재료의 '계란 며칠 가'는 그 재료의 기한을 보여 줘요
    if (w && !frozen && !opened && /(?:며칠|몇 ?일)[^ ]* ?(?:오래 ?)?가\S*$/.test(t) && ownsFood(w, ctx)) return null;
    return w ? { intent: 'keep-how', names: [w], ask: opened ? 'opened' : frozen ? 'place' : 'days', place: frozen ? 'freezer' : null, text: text } : null;
  }

  /** '파 얼마나 있어'·'파 썰었어': 한 글자라 못 알아들으면 대파로 바꿔 다시 들어요. */
  function leekSay(r, text, ctx) {
    if (typeof text !== 'string' || !r || !/^(?:unknown|spend-ask|search)$/.test(r.intent) || !/^파(?:랑|하고|는|가|를|도)? (?!김치|전|절이|채|국|기름|무침|나물|스타)/.test(text)) return r;
    if (r.intent === 'search' && !/^파(?:랑|하고) /.test(text)) return r;
    var k = askSafe(parseVoiceCommand('대' + text, ctx), text);
    if (!k || k.intent === 'unknown') return r;
    k.text = text;
    return k;
  }

  /** 먼저 평소처럼 알아듣고, 모르거나 화면만 여는 말일 때만 못 하는 부탁인지 봐요. */
  function orBeyond(r, text, ctx) {
    if (typeof text !== 'string' || !r || !/^(?:unknown|nav|today|settings|search)$/.test(r.intent) || r.hour != null) return r;
    var t = text.replace(/\s+/g, ' ').trim().replace(/[.!~?？]+$/, '');
    return t.length > 40 ? r : beyondSay(t, text, ctx || {}) || r;
  }

  function kitchenSay(text, ctx) {
    var raw = String(text || '').replace(/\s+/g, ' ').trim(), t = raw.replace(/[.!~?？]+$/, ''), m, today = ctx.today;
    if (t.length > 40) return null;
    if ((m = /^(올해|올 ?한 ?해|한 ?해|이번 ?해|작년|지난 ?해|연말)(?:를|을|은|의)? ?(?:돌아 ?보기|돌아 ?보자|돌아 ?봐(?: ?줘)?|돌아볼래|결산|정리)(?:해 ?줘|해줘|하자| 해 ?줘| 보여 ?줘|을 보여 ?줘)?$/.exec(t))) return { intent: 'year-review', last: /작년|지난/.test(m[1]) || !/올해|이번/.test(m[1]) && /-01-/.test(String(ctx && ctx.today || '')), text: raw }; // 1월의 '한 해 돌아보기'는 막 끝난 작년이에요
    // '작년 식비 얼마야'를 이번 달 식비로 답하지 않게요
    var yT = t.replace(/^(20\d\d) ?년(?:도)?/, function (all, n) { var d = Number(String(today || '').slice(0, 4)) - Number(n); return d === 0 ? '올해' : d === 1 ? '작년' : d === 2 ? '재작년' : all; });
    if (today && (m = /^(올해|올 ?한 ?해|이번 ?해|작년|지난 ?해|재작년)(?:에|의|에는|엔)? ?(?:총 ?)?(식비|장 ?본 ?(?:돈|값)|장보기 ?(?:값|비용|돈)?|지출|총 ?지출|생활비|쓴 ?돈|가계부|외식비?|배달비?|배달 ?음식|카페|커피값|간식비?)(?:은|는|이|가|을|를|로|으로|에)? ?(?:(?:총|다 ?해서|모두|전부) ?)?(?:얼마(?:나|야|였어|였지|지|예요|쯤)?(?: ?(?:썼|했|들었|나왔|돼|됐)(?:어|지|나)?)?|보여 ?줘|알려 ?줘|합계(?:야)?)$/.exec(yT))) {
      var yB = Number(today.slice(0, 4)) - (/재/.test(m[1]) ? 2 : /작년|지난/.test(m[1]) ? 1 : 0), yL = /재/.test(m[1]) ? '재작년' : /작년|지난/.test(m[1]) ? '작년' : '올해';
      var yK = /외식/.test(m[2]) ? '외식' : /배달/.test(m[2]) ? '배달' : /카페|커피|간식/.test(m[2]) ? '간식·카페' : '';
      if (yK) return { intent: 'spend-kind', kind: yK, period: 'year', year: String(yB), label: yL, count: false, text: raw };
      return { intent: 'record-ask', kind: 'buy', q: 'total', name: null, names: [], span: { from: yB + '-01-01', to: yL === '올해' ? today : yB + '-12-31', label: yL, wide: true }, text: raw };
    }
    // '작년 이맘때 뭐 먹었어': 앞뒤로 일주일을 봐요
    if (today && (m = /^작년 ?(?:이맘때|이 ?때|요맘때|오늘|이 ?무렵)(?:쯤)?(?:에|엔|에는)? ?(?:뭐|뭘|무엇을)(?:를)? ?(해 ?먹었|먹었|요리했|샀)(?:어|지|더라|나)$/.exec(t))) {
      var yD = (Number(today.slice(0, 4)) - 1) + (today.slice(4) === '-02-29' ? '-02-28' : today.slice(4));
      return { intent: m[1] === '샀' ? 'bought-ask' : 'cook-ask', span: { from: addDays(yD, -7), to: addDays(yD, 7), label: '작년 이맘때' }, text: raw };
    }
    if ((m = /^(올해|올 ?한 ?해|이번 ?해|작년|지난 ?해)(?: 한 ?해)?(?:은|는|에|를|을)? ?(?:어땠어|어땠지|어땠나|한 ?해 ?보여 ?줘)$/.exec(yT)) || (m = /^(작년)(?:이랑|하고|과|보다)? (?:비교해 ?줘|비교|비교해서 ?보여 ?줘|얼마나 ?달라졌어|얼마나 ?늘었어|얼마나 ?줄었어)$/.exec(t))) return { intent: 'year-review', last: /이랑|하고|과|보다|비교/.test(t) ? /-01-/.test(String(today || '')) : /작년|지난/.test(m[1]), text: raw };
    if (/^(?:작년|지난 ?해) (?:기록|결과)(?:을|를|은)? ?(?:보여 ?(?:줘|주세요|줄래)|볼래|보자|보기|어때)?$/.test(t)) return { intent: 'year-review', last: true, text: raw };
    if ((m = /^(올해|작년)(?:에)? (?:몇 ?번(?:이나)?|얼마나|(?:뭐|뭘|무슨 요리|어떤 요리)(?:를)?(?: 제일| 가장)?(?: 많이| 자주)?) (?:요리|해 ?먹)\S*$/.exec(t))) return { intent: 'year-review', last: m[1] === '작년', text: raw };
    // '월남쌈피 있어?'·'우엉 얼마나 남았어': 냉장고에 없는, 덜 흔한 재료를 물어도 없다고 답해요(돈 이야기로 새지 않게)
    if (ctx.more && (m = /^(\S+?)(?:은|는|이|가)? ?(?:지금 |아직 |냉장고에 )?(?:있어|있나|있니|있어요|있나요|남았어|남았나|있지|(?:어디(?:에)? ?|어딨)(?:있어|있지|뒀지|어|지)|(?:얼마나|몇 ?\S{1,2}) ?(?:남았어|남았지|있어|있지)|(?:유통 ?|소비 ?)?기한(?:은|이)? ?(?:언제야|언제까지야|언제지|며칠 ?남았어)|언제까지야)$/.exec(t))) {
      // '냉이 있어'의 '이'는 조사가 아니라 이름이에요
      if (!REAL_WORD[m[1]] && !moreFood(m[1], ctx.more, true) && t.indexOf(m[1] + '이') === 0) m[1] += '이';
      var aw = normalize(m[1]);
      if ((REAL_WORD[m[1]] || moreFood(m[1], ctx.more, true)) && !(ctx.recipes || []).some(function (r) { return normalize(r.name) === aw; }) &&
        !(ctx.items || []).some(function (it) { var n = normalize(it.name); return n.indexOf(aw) >= 0 || aw.indexOf(n) >= 0; })) return { intent: 'search', names: [m[1]], text: raw };
    }
    var MK = { '아침': 'breakfast', '점심': 'lunch', '저녁': 'dinner' }, MAKE = '(?:짜|만들어) ?(?:줘|주세요|줄래|봐|줘봐)$';
    if (new RegExp('^(?:하루 ?)?(?:세 ?끼|삼시 ?세 ?끼)(?:를|을)? ?(?:다|전부|모두)? ?(?:식단 ?)?' + MAKE).test(t)) return { intent: 'plan-only', meals: ['breakfast', 'lunch', 'dinner'], text: raw };
    if ((m = new RegExp('^((?:아침|점심|저녁)(?:(?:이랑|하고|랑|이하고|과|와|,)? ?(?:아침|점심|저녁)){0,2}) ?(?:식단|메뉴|끼니)?만 ?(?:식단 ?)?' + MAKE).exec(t))) {
      return { intent: 'plan-only', meals: normalizeMeals(m[1].match(/아침|점심|저녁/g).map(function (w) { return MK[w]; })), text: raw };
    }
    if (isISODate(today)) {
      var DAY = '(?:오늘|내일|모레|글피|(?:이번 ?|다음 ?)?주말|(?:(?:이번|다음) ?주 ?)?[월화수목금토일]요일)';
      if ((m = new RegExp('^(' + DAY + ')(?:의|은|는)? ?(아침|점심|저녁)?(?:은|는)? ?(?:하루)? ?(?:식단|메뉴|끼니)?(?:을|를)?(만)? ?(?:식단 ?|메뉴 ?)?' + MAKE).exec(t)) && (m[2] || m[3] || /주말/.test(m[1]))) {
        var days;
        if (/주말/.test(m[1])) {
          var wd = new Date(today + 'T00:00:00').getDay(), sat = (wd === 0 ? -1 : 6 - wd) + (/다음/.test(m[1]) ? 7 : 0);
          days = [sat, sat + 1].filter(function (d) { return d >= 0; });
        } else days = [voiceDay(m[1], today)];
        if (days.every(function (d) { return typeof d === 'number' && d >= 0; })) return { intent: 'plan-slots', days: days, meal: m[2] ? MK[m[2]] : null, text: raw };
      }
      if ((m = /^(?:오늘 ?)?(?:은|는)? ?(아침|점심|저녁)?(?:은|는|을|도)? ?(?:그냥 )?(굶었|안 ?먹었|못 ?먹었|건너 ?뛰었|걸렀|(?:밖에서|나가서|식당에서|회사에서|급식(?:으로)?) ?(?:사 ?)?먹었|(?:시켜|배달 ?시켜) ?먹었)(?:어|어요|다|음)$/.exec(t)) && (m[1] || /^오늘/.test(t))) {
        return { intent: 'meal-skip', meal: m[1] ? MK[m[1]] : null, label: /시켜/.test(m[2]) ? '배달' : /밖|나가|식당|회사|급식/.test(m[2]) ? '외식' : '건너뜀', text: raw };
      }
    }
    var dishNamed = function (w) { return !!w && (!!dishFind(w, ctx) || !!(ctx.presets && foodPreset(w, ctx.presets))); };
    // '내일 점심 도시락 싸야 돼'·'도시락 뭐 싸지': 싸 가기 좋은 요리를 보여 줘요
    if ((m = /^(?:(오늘|내일|모레|글피)(?:은|는|의|에)? ?)?(?:(아침|점심|저녁)(?:은|는|에|으로|용)? ?)?도시락(?:은|는|을|으로|에)? ?(?:(?:뭐|뭘|무엇을) ?(?:싸|쌀|하|할|만들|넣)\S*|싸야 ?(?:돼|해|하는데|되는데|겠다|지)|(?:쌀|싸 ?갈) ?거야|싸 ?(?:가자|갈래|줘(?:야 ?(?:돼|해))?)|(?:반찬|메뉴|요리)?(?:은|을|으로)? ?(?:추천(?:해 ?(?:줘|줄래))?|뭐 ?(?:있어|하지|할까|좋아|가 ?좋아)))$/.exec(t)) &&
      !(/요리/.test(t) && (ctx.items || []).some(function (it) { return normalize(it.name) === '도시락'; }))) { // 사 둔 도시락이 있으면 그걸 쓰는 요리를 묻는 말
      return { intent: 'dish-kind', kind: '도시락', day: m[1] || null, meal: m[2] || (m[1] ? '점심' : null), text: raw };
    }
    // '내일 아침은 간단하게': '간단하게'라는 메뉴가 아니라 금방 되는 요리를 고르고 싶은 말
    if ((m = /^(?:(오늘|내일|모레|글피)(?:은|는)? ?)?(아침|점심|저녁)(?:은|는|엔|에는)? ?(?:좀 |그냥 )?(?:간단하게|간단히|간편하게|가볍게|대충|빨리|후다닥)(?:만)?(?: ?(?:먹자|먹을래|먹을까|먹고 ?싶(?:어|다)|먹어야지|먹을 ?거야|해 ?먹자|해 ?먹을래|하자|할래|때우자|때울래))?$/.exec(t))) {
      return { intent: 'dish-kind', kind: '간단한 요리', quick: 10, day: m[1] || '오늘', meal: m[2], text: raw };
    }
    // '내일 저녁은 간단하게 라면' → 메뉴는 라면
    if ((m = /^((?:(?:오늘|내일|모레|글피)(?:은|는)? ?)?(?:아침|점심|저녁)(?:은|는|엔|에는)?) ?(?:좀 |그냥 )?(?:간단하게|간단히|간편하게|가볍게|대충) (\S+(?: \S+)?)$/.exec(t)) && dishNamed(m[2].replace(/(?:으로|로|이나|나)?(?: (?:먹자|먹을래|하자|할래|때우자|해 ?줘))?$/, ''))) return [m[1] + ' ' + m[2].replace(/(?:으로|로|이나|나)?(?: (?:먹자|먹을래|하자|할래|때우자|해 ?줘))?$/, '')];
    if ((m = /^(올해|작년|이번 ?달|지난 ?달|이번 ?주|지난 ?주)(?:에|엔|에는)? (?:뭐|뭘|무엇을|어떤 ?거)(?:를)? (?:제일 |가장 )?많이 먹었(?:어|지|나|어요)$/.exec(t))) return [m[1] + ' 제일 많이 먹은 거 뭐야'];
    // '감자탕 먹고 싶다': 레시피가 없어도 아는 요리면 재료를 알려 줘요
    if (ctx.dishes && (m = /^(?:오늘 ?|갑자기 ?|나 ?)?(\S+)(?:이|가|을|를)? ?(?:먹고 ?싶(?:다|어|어요|네|은데)|땡긴다|땡겨|땡기네|당긴다|당기네)$/.exec(t)) && !/^고기/.test(m[1])) {
      var crave = dishFind(m[1], ctx) || dishFind(m[1].replace(/[이가을를]$/, ''), ctx);
      if (crave && !crave.id && crave.parts && crave.parts.length) return { intent: 'dish-shop', mode: 'can', noRecipe: true, dishes: [{ name: crave.name, parts: crave.parts }], text: raw };
    }
    if (ctx.dishes && (m = /^(\S{2,}(?:탕|국|찌개|찜|볶음|전골|구이|죽|조림|무침|튀김|국수|파스타|밥|강정))(?:은|는|을|를)? (?:레시피|만드는 ?(?:법|방법)|조리법|어떻게 ?(?:만들어|끓여))(?: ?알려 ?줘)?$/.exec(t)) &&
      !DISH_KINDS[m[1]] && !dishFind(m[1], ctx) && !(ctx.recipes || []).some(function (r) { return normalize(r.name).indexOf(normalize(m[1])) >= 0 || normalize(m[1]).indexOf(normalize(r.name)) >= 0; })) {
      return { intent: 'dish-shop', mode: 'unknown', dishes: [{ name: m[1], parts: [] }], text: raw };
    }
    // 레시피가 없는 요리도 들어가는 재료는 알려 줘요
    if (ctx.dishes && (m = /^(\S+)(?:은|는|을|를)? (?:레시피|만드는 ?(?:법|방법)|조리법|어떻게 ?(?:만들어|해|해 ?먹어|끓여)|재료(?:가|는)? ?(?:뭐야|뭐지|알려 ?줘)|(?:에 )?뭐 ?(?:들어가|넣어|필요해))(?: ?(?:알려|보여) ?줘)?(?:요)?$/.exec(t))) {
      var dish = dishFind(m[1].replace(/에$/, ''), ctx);
      if (dish && dish.id && recipeNick(m[1].replace(/에$/, '')) === dish.name) return [dish.name + ' 레시피'];
      if (dish && !dish.id && dish.parts && dish.parts.length) return { intent: 'dish-shop', mode: 'can', noRecipe: true, dishes: [{ name: dish.name, parts: dish.parts }], text: raw };
    }
    if ((m = /^(커피|차|녹차|홍차)(?:를|을)?(?: (한|두|세|네) ?잔)? ?(?:내렸|탔|우렸|타 ?마셨|내려 ?마셨|끓여 ?마셨)(어|어요|다|음)$/.exec(t))) return [m[1] + (m[2] ? ' ' + m[2] + ' 잔' : '') + ' 마셨' + m[3]];
    if ((m = /^(\S+?)(?:을|를)? ?깎았(어|어요|다|음)$/.exec(t)) && ctx.presets && foodPreset(m[1], ctx.presets)) return [m[1] + ' 깎아 먹었' + m[2]];
    if (/^(?:이거|이것|그거)(?:는|은)? ?(?:언제|며칠)까지 ?(?:먹어야 ?(?:돼|해|하지|되지)|먹을 ?수 ?있어|먹으면 ?돼)$/.test(t) && !(ctx.lastNames || []).length) return ['급한 거 뭐 있어'];
    // '빵에 잼 발라 먹었어': 둘 다 아는 재료인데 냉장고에 없으면 앞의 것만 적어요
    if ((m = /^(\S+)에 (\S+?)(?:을|를)? (?:발라|찍어|뿌려|얹어|올려) ?먹었(어|어요|다|음)$/.exec(t)) && ctx.presets && foodPreset(m[1], ctx.presets) && foodPreset(m[2], ctx.presets)) {
      var own = function (w) { return (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(w); }); };
      if (!own(m[1]) && !own(m[2])) return [m[1] + ' 먹었' + m[3]];
    }
    return null;
  }

  function homeSay(text, ctx) {
    var fest = !ctx.noHome && festiveSay(text, ctx);
    if (fest) return fest;
    var kitchen = !ctx.noHome && kitchenSay(text, ctx);
    if (kitchen) return kitchen;
    var slots = !ctx.noHome && slotSay(text, ctx);
    if (slots) return slots;
    var mart = !ctx.noHome && martSay(text, ctx);
    if (mart) return mart;
    if (!ctx.noHome && planGapSay(text)) return planGapSay(text);
    if (!ctx.noHome && stockSay(text)) return stockSay(text);
    var led = !ctx.noHome && ledgerSay(text, ctx.today);
    if (led) return led;
    var daily = !ctx.noHome && dailySay(text, ctx);
    if (daily) return daily;
    var prep = !ctx.noHome && prepSay(text, ctx);
    if (prep) return prep;
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m, l;
    if (!ctx.presets || !ctx.today || ctx.noHome || t.length > 60 || /[?？]/.test(t)) return null;
    if ((m = /^장보기에(?=[가-힣])(\S+) (있어|있나|있니)$/.exec(t)) && foodList(m[1], ctx)) return { intent: 'list-ask', what: 'shopping', item: foodList(m[1], ctx)[0], category: null, location: null, text: String(text).trim() };
    var LONG = '(반 ?년|(?:[0-9]{1,2}|한|두|세|네|다섯|여섯|열) ?(?:년|개월|달))(?: ?정도)?';
    var months = function (w) { if (/^반/.test(w)) return 6; var k = /^([0-9]+|[가-힣]+?) ?(년|개월|달)$/.exec(w), n = Number(k[1]) || KO_NUM[k[1]]; return n * (k[2] === '년' ? 12 : 1); };
    var DUE = '(?: (?:유통 ?|소비 ?)?기한(?:은|이|을)?)', n;
    if (((m = new RegExp('^(.+?)(?:은|는|이|가)?' + DUE + ' ' + LONG + ' ?(?:이야|야|이에요|예요|임|남았어|남았어요|남음|(?:으로|로)(?: (?:해|바꿔|적어|고쳐|맞춰))?(?: ?(?:줘|주세요))?)?$').exec(t)) ||
      (m = new RegExp('^(.+?)(?:은|는|이|가)? ' + LONG + ' ?(?:남았어|남았어요|남음)$').exec(t))) && (l = foodList(m[1], ctx)) && (n = months(m[2]))) return { intent: 'expiry', names: l, date: addMonths(ctx.today, n), text: String(text).trim() };
    if ((m = new RegExp('^(.+?)(?:은|는|을|를)?' + DUE + '? ' + LONG + '(?:만)?(?: 더)? ?(?:늘려|연장해|연장|미뤄)(?: ?(?:줘|주세요))?$').exec(t)) && (l = foodList(m[1], ctx)) && (n = months(m[2]))) return { intent: 'expiry', names: l, extendDays: n % 12 === 0 ? n / 12 * 365 : n * 30, text: String(text).trim() };
    // 김장
    if ((m = new RegExp('^(?:오늘 |어제 )?김장 ?(?:다 )?(?:했어|했어요|했다|함|끝났어|끝냈어|담갔어|해서)(?:,? (?:김치 )?(' + LEFT_AMT + ')(?: ?(?:담갔어|나왔어|넣었어|했어))?)?$').exec(t)) && !/해서$/.test(t)) return ['김치 ' + (m[1] ? m[1].trim() + ' ' : '') + '담갔어'];
    // 직접 만든 음식(이미 알아듣는 말은 그대로 둬요)
    var old = function () { return parseVoiceCommand(text, Object.assign({}, ctx, { noHome: true })) || {}; };
    var QT = '(?: (' + LEFT_AMT + '))?', DISH = /(?:볶음|조림|무침|나물|찜|국|탕|찌개|밥|김치|깍두기|소박이|겉절이|장아찌|샐러드|반찬|죽|잼|청|수육|잡채|피클|동그랑땡|부침개|주먹밥|카레|짜장|육수|부침|튀김)$/;
    var dish = function (w) { w = w.replace(/^(?:오늘|어제|아까|방금|아침에|저녁에|점심에) /, ''); return /^\S{1,8}$/.test(w) && DISH.test(w) && !/^(?:외식|배달|안|못)/.test(w) ? w : null; }, d;
    if ((m = new RegExp('^(.+?)(?:을|를|은|는)?' + QT + ' (?:만들어서?|만들었어|해서|했어|지어서?|끓여서?|부쳐서?|볶아서?|무쳐서?|담가서?|졸여서?),? (?:(냉장고|냉장실|냉동실|냉동고)에 ?(넣었어|넣었어요|넣어 ?놨어|넣어 ?뒀어|뒀어)|(얼렸어|얼렸어요|얼려 ?놨어|얼려 ?뒀어|소분했어))$').exec(t)) && (d = dish(m[1]))) {
      var od = old();
      if (od.intent === 'add' && !(od.lines || []).some(function (x) { return / (?:만들|해서|했|지어|끓|부쳐|볶아|무쳐|담가|졸여)/.test(x); })) return null;
      return [d + (m[2] ? ' ' + m[2].trim() : '') + ' ' + (m[3] || '냉동실') + '에 넣었어'];
    }
    if ((m = new RegExp('^(.+?)(?:을|를|은|는)?' + QT + ' (?:새로 |많이 |잔뜩 |다 )?(?:만들었|했|지었|끓였|부쳤|무쳤|졸였|(?:만들어|해|지어|끓여|부쳐|무쳐|볶아|졸여) ?(?:놨|뒀|놓았|두었))(?:어|어요|다|음)$').exec(t)) && (d = dish(m[1])) && old().intent === 'unknown') return { intent: 'search', names: [d], put: d + (m[2] ? ' ' + m[2].trim() : ''), made: true, text: String(text).trim() };
    return null;
  }

  var DUE_DAY = '(?:(?:(?:20)?[0-9]{2}년 ?)?[0-9]{1,2}월 ?(?:[0-9]{1,2}일|말|초|중순)|[0-9]{1,2}/[0-9]{1,2}|[0-9]{1,2}일|오늘|내일 ?모레|내일|모레|글피|(?:(?:이번|다음) ?주 ?)?[월화수목금토일]요일|(?:이번|다음) ?주말|다음 ?달)';
  var DUE_LEN = '(?:하루|이틀|사흘|나흘|닷새|열흘|보름|일주일|[0-9]{1,2}일|(?:한|두|[1-4]) ?(?:주일?|달))';
  /**
   * 재료마다 다른 기한을 이어 말한 것 → 재료마다 한 문장씩. 상관없으면 null
   * '두부 1월 3일이고 우유는 5일이야' · '우유는 이틀 두부는 하루 늘려 줘' · '우유 3일 남고 두부 하루 남았어' · '우유랑 두부 샀는데 우유는 1월 5일까지야'
   */
  function dueSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx.presets || t.length > 90 || /[?？]/.test(t) || !/[0-9일이틀흘루름달주레늘말피]|어제|그제/.test(t)) return null;
    var food = function (w) { var l = foodList(w, ctx); return l && l.length === 1; }, NM = '(\\S+?)(?:은|는|이|가)?(?: (?:유통 ?|소비 ?)?기한(?:은|는|이|을)?)?';
    // body를 '재료 기간' 꼴로 끝까지 자르기. 하나라도 어긋나면 null
    var cut = function (body, unit, tail) {
      var re = new RegExp('^' + NM + ' (' + unit + ')' + tail + '(?:,? ?그리고)?,?(?: |$)'), out = [], k;
      while (body) { if (!(k = re.exec(body)) || !food(k[1])) return null; out.push([k[1], k[2]]); body = body.slice(k[0].length); }
      return out.length ? out : null;
    };
    var month = function (l) { var mo = null; return l.map(function (p) { var k = /([0-9]{1,2}월)/.exec(p[1]); if (k) mo = k[1]; else if (mo && /^[0-9]{1,2}일$/.test(p[1])) return [p[0], mo + ' ' + p[1]]; return p; }); };
    var DT = '(?:까지)?(?:이고|이며|고|이야|야|이에요|예요|임|로)?', l;
    // 산 것 + 그중 하나의 기한
    if ((m = /^(.+?) (샀는데|사 ?왔는데|샀고|사 ?왔고) (.+)$/.exec(t)) && (l = cut(m[3], DUE_DAY, DT)) && /까지|기한|월 ?[0-9]/.test(m[3])) {
      var add = parseVoiceCommand(m[1] + ' 샀어', ctx);
      l = month(l);
      if (add && add.intent === 'add' && (add.lines || []).length > 1 && l.every(function (p) { return add.lines.some(function (x) { return x.split(' ')[0] === p[0]; }); })) {
        return add.lines.map(function (x) { var d = l.filter(function (p) { return x.split(' ')[0] === p[0]; })[0]; return x + (d ? ' ' + d[1] + '까지' : '') + ' 샀어'; });
      }
    }
    // '우유 1월 5일까지고 두 팩 샀어'
    if ((m = new RegExp('^' + NM + ' (' + DUE_DAY + ')까지(?:이고|고|인데) (' + LEFT_AMT + ') ((?:샀|사 ?왔|넣었)(?:어|어요|다|음))$').exec(t)) && food(m[1])) return [m[1] + ' ' + m[3] + ' ' + m[2] + '까지 ' + m[4]];
    if (/(샀|왔|넣|먹|버|사야|담)/.test(t)) return null;
    if ((m = /^(.+?)(?:만큼|씩)? ?((?:늘려|연장해|미뤄|당겨|줄여)(?: ?(?:줘|주세요))?|늘었어|미뤘어)$/.exec(t)) && (l = cut(m[1], DUE_LEN, '(?:은|만)?(?:이고|고)?(?: (?:늘리고|미루고|연장하고|당기고|줄이고))?')) && l.length > 1 && !/당기|줄이|늘리|미루|연장하/.test(m[1])) return l.map(function (p) { return p[0] + ' 기한 ' + p[1] + ' ' + m[2]; });
    if (/남(?:았어|았어요|았다|음|았음)$/.test(t) && (l = cut(t, DUE_LEN, ' ?남(?:고|았고|았는데|았어|았어요|았다|음|았음)')) && l.length > 1) return l.map(function (p) { return p[0] + ' 기한 ' + p[1] + ' 남았어'; });
    if ((l = cut(t, DUE_DAY, DT)) && l.length > 1) return month(l).map(function (p) { return p[0] + ' ' + p[1] + '까지야'; });
    if ((m = new RegExp('^' + NM + ' (' + DUE_DAY + '|어제|그저께|그제)까지(?:였어|였는데|이었어|였네|였음)$').exec(t)) && food(m[1])) {
      var bk = m[2] === '어제' ? 1 : /^그/.test(m[2]) ? 2 : 0, bd = bk && ctx.today ? addDays(ctx.today, -bk).split('-').map(Number) : null;
      return [m[1] + ' 기한 ' + (bd ? bd[0] + '년 ' + bd[1] + '월 ' + bd[2] + '일' : m[2]) + '까지야'];
    }
    return null;
  }

  /**
   * 사이말 없이 이어 말한 재료와 시장 단위를 고쳐요. 상관없으면 받은 그대로.
   * '고기 상추 사야 돼' → '고기, 상추 …' ('고기 만두'·'과일 주스'처럼 한 이름일 수 있는 건 그대로) / '쌀 한 말' → 1말, '마늘 한 접 사야 돼' → 100통
   */
  function gapSay(text, ctx) {
    var t = String(text || ''), VERB = /(샀|사야|사 ?와|사자|사 ?왔|살 ?거야|받았|장보기에|주문했|먹었|버렸|썼|얼렸|얼려|남았|있어)/;
    // '우유 0.5팩 샀어' → '반 팩', '두부 1.5모 샀어' → '1모 반' (점이 떨어져 5팩이 되지 않게)
    if (/(샀|사 ?왔|받았|넣|주문했|사야|장보기에)/.test(t)) t = text = t.replace(/(^|\s)([0-9]+)\.5\s*(개|팩|봉지|봉|병|캔|통|단|모|송이|마리|포기|판|망|박스|상자|줄|묶음|자루)(?![가-힣])/g, function (m, a, x, u) { return a + (x === '0' ? '반 ' + u : x + u + ' 반'); });
    if (!ctx.presets || t.length > 80 || !VERB.test(t)) return text;
    t = t.replace(/\s(\S+)\s*됫병(?=\s|$|을|를)/g, ' $1 병');
    var N = '([0-9]+|한|두|세|네|다섯|반)', n = function (x) { return x === '반' ? 0.5 : Number(x) || KO_NUM[x]; }, E = '(?=\\s|$|이랑|랑|하고|,|을|를|만)';
    var out = t.replace(new RegExp('((?:고등어|조기|굴비|자반|갈치)\\S*)\\s+' + N + '\\s*손(\\s*반)?' + E, 'g'), function (m, f, x, h) { return f + ' ' + (n(x) * 2 + (h ? 1 : 0)) + '마리'; })
      .replace(new RegExp('((?:마늘|곶감|오이|감)(?:은|는|을|를)?)\\s+' + N + '\\s*접(\\s*반)?' + E, 'g'), function (m, f, x, h) { return f + ' ' + (n(x) * 100 + (h ? 50 : 0)) + (/^마늘/.test(f) ? '통' : '개'); })
      .replace(new RegExp('(^|\\s)(김)\\s+' + N + '\\s*톳(\\s*반)?' + E, 'g'), function (m, s, f, x, h) { return s + f + ' ' + (n(x) * 100 + (h ? 50 : 0)) + '장'; })
      .replace(new RegExp('((?:오징어|북어|황태|명태|코다리)\\S*)\\s+' + N + '\\s*(?:축|쾌|태)' + E, 'g'), function (m, f, x) { return f + ' ' + n(x) * 20 + '마리'; })
      .replace(new RegExp('((?:쌀|찹쌀|현미|보리|콩|팥|깨|참깨|들깨|떡|가래떡|떡국떡|고춧가루|메주|잡곡|도토리)(?:은|는|을|를)?)\\s+([0-9]+|한|두|세|네|다섯)\\s*(말|되)' + E, 'g'), function (m, f, x, u) { return f + ' ' + n(x) + u; })
      .replace(/([가-힣]+)\s+([0-9]+|한|두|세|네|다섯)\s*(자루|바구니|짝)(?=\s|$|이랑|랑|하고|,|을|를|만)/g, function (m, f, x, u) { return foodList(f, ctx) ? f + ' ' + n(x) + u : m; });
    if (!/(샀|사야|사 ?와|사자|사 ?왔|살 ?거야|장보기에|주문했)/.test(out)) return out;
    var GEN = /^(고기|과일|채소|야채|생선|간식|반찬|음료수|빵)$/, plain = function (w) {
      var l = foodList(w, ctx), pr = l && l.length === 1 && l[0] === w ? foodPreset(w, ctx.presets) : null;
      return pr && /^(채소|과일|유제품|달걀·두부|소스·양념|해산물|육류)$/.test(pr.category) ? pr.category : null;
    }, home = function (w) { return (ctx.nonFood || []).indexOf(w) >= 0; }, ws = out.split(' ');
    for (var i = 0; i < ws.length - 1; i++) {
      var a = ws[i], b = ws[i + 1], ab = foodList(a + b, ctx);
      if (ab && ab.length === 1 && ab[0] === a + b) continue;
      if ((GEN.test(a) && (plain(b) || home(b))) || (home(a) && (plain(b) || GEN.test(b))) || (GEN.test(b) && plain(a) && plain(a) !== '육류' && plain(a) !== '해산물')) ws[i] = a + ',';
    }
    return ws.join(' ');
  }

  /**
   * 장보기 말: '고기랑 상추 사야 돼' → 두 줄로 / '두부 살까'·'귤 세일하더라' → 집에 있는지 알려 주고 묻기 / '찌개 재료 사야 돼' → 어떤 찌개인지 묻기.
   * 상관없는 말이면 받은 그대로 돌려줘요.
   */
  function shopSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[?？.!~]+$/, ''), m, f;
    if (!ctx.presets || t.length > 80) return text;
    var ask = /[?？]\s*$/.test(String(text));
    if ((m = /^(.+?)(?:을|를|은|는|도|이|가)? (?:(?:오늘 |지금 |마트에서 |하나 )*(?:좀 |더 |또 )?)(?:살까(?: 봐요?| 말까)?(?:요)?|사야 ?(?:하나|할까|되나|되려나)(?:요)?|사도 ?(?:돼|될까|되나|괜찮을까)(?:요)?|살지 말지|사지 말까|((?:세일|할인|특가)(?:이야|이래|하더라|한대|하네|중이야|중이래|해|한다)?|싸더라|싸게 팔더라|싸네))$/.exec(t)) && !/^(?:뭐|뭘|무엇)/.test(t) && (f = foodList(m[1], ctx)) && f.length <= 5) return { intent: 'buy-check', names: f, sale: !!m[2], text: String(text).trim() };
    if (ask) return text;
    if ((m = /^(.+?)(?:을|를|은|는)? (?:이제 )?그만 (?:사|사자|살래|사야지|사야겠다|살게)$/.exec(t)) && foodList(m[1], ctx)) return m[1] + ' 안 사도 돼';
    if ((m = /^(찌개|국|탕|찜|볶음|볶음밥|덮밥|조림|전|전골|파스타|국수) ?재료(?:를|들)? ?(?:좀 )?(?:사야 ?.+|살 ?거야|장보기에 ?.+|사자)$/.exec(t))) {
      var ds = (ctx.recipes || []).filter(function (r) { return r.name.slice(-m[1].length) === m[1]; }).map(function (r) { return r.name; });
      if (ds.length) return { intent: 'dish-which', kind: m[1], dishes: ds, text: String(text).trim() };
    }
    var END = '((?:좀 |다 |꼭 )?(?:사야 ?(?:돼|돼요|해|해요|겠다|겠어|겠네|지|함|됨|된다|한다)|사 ?와|사 ?와야 ?(?:돼|해)|사자|살 ?거야|사 ?줘|(?:장보기|쇼핑 ?목록)(?: ?목록)?(?:에|에다|에서) (?:담아|추가|넣어|적어|올려|빼|지워).*))$';
    m = new RegExp('^(?:((?:이따가?|나중에|퇴근길에|퇴근하고|이번 주말에|주말에|내일|모레|오늘|마트에서|마트 가서) )*)(.+?) ' + END).exec(t);
    if (!m || /빼고|말고|대신|재료|씩|떨어|없|먹|요리|\d+ ?원/.test(m[2])) return text;
    var toks = m[2].split(' '), parts = [''], lead = !!m[1] && /^(?:이따|나중에|퇴근)/.test(m[1]);
    toks.forEach(function (w, i) {
      var c = i < toks.length - 1 ? /^(.+?)(,|(?:이랑|랑|하고)(?:요)?,?|와|과)$/.exec(w) : null;
      if (c && c[2] === '과' && c[1].length < 2) c = null; // 사과·약과
      // '오이랑'·'떡볶이랑'은 이름이 '이'로 끝나요. 이름이 맞거나 받침이 없으면 '이'는 이름의 일부예요.
      if (c && /^이랑/.test(c[2])) {
        var nm = c[1] + '이', nl = foodList(nm, ctx), cd = c[1].charCodeAt(c[1].length - 1) - 0xAC00;
        if ((nl && nl[0] === nm) || (cd >= 0 && cd < 11172 && cd % 28 === 0)) c[1] = nm;
      }
      parts[parts.length - 1] = (parts[parts.length - 1] + ' ' + (c ? c[1] : w)).trim();
      if (c && !/^그리고$/.test(toks[i + 1])) parts.push('');
    });
    parts = parts.map(function (p) { return p.replace(/^그리고 /, ''); }).filter(Boolean);
    if (parts.length < 2) return lead ? m[2] + ' ' + m[3] : text;
    var names = [], intent = null, ok = parts.length <= 12 && parts.every(function (p) {
      var c = parseVoiceCommand(p + ' ' + m[3], ctx);
      if (!c || !/^shop-(add|remove)$/.test(c.intent) || c.low || !(c.names || []).length || (intent && c.intent !== intent)) return false;
      intent = c.intent; c.names.forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); });
      return true;
    });
    return ok ? { intent: intent, names: names, text: String(text).trim() } : text;
  }

  /**
   * 되묻는 말은 기록하지 않고 답해요: '우유 먹었다고 했지'·'두부 버렸다고 적혀 있어'.
   * 하려다 만 말도 바로잡아요: '우유 먹으려다 말았어'·'먹지 않았어' → '안 먹었어'.
   * 명령 하나, 바꾼 말, 아니면 null
   */
  function toldSay(text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var t = text.replace(/\s+/g, ' ').trim().replace(/[?？.!~]+$/, ''), m;
    if (t.length > 50) return null;
    var who = /(?:^| )(?:엄마|아빠|언니|누나|오빠|형|동생|남편|아내|와이프|할머니|할아버지|아들|딸|친구|애들?|아이들?)(?:가|이|는|은|도)? /;
    if ((m = /^(.+?)(?:다|라)고 (?:내가 )?(?:이미 |벌써 |아까 )?(?:말 ?|얘기 ?|이야기 ?)?(?:했(?:어|었)?|적었|적어 ?(?:놨|뒀|놓았|두었)|적혀 ?있|기록 ?(?:했|돼 ?있|되어 ?있))(?:어|지|나|니|던가|었나|었지|는데)?(?:요)?$/.exec(t))) {
      if (who.test(t)) return null;  // '엄마가 먹었다고 했어'는 전해 들은 일이에요
      var b = m[1].replace(/^(?:내가|제가|우리가?|나) /, ''), v;
      if ((v = /^(.+?)(?:을|를|은|는|도)? (?:사야 ?(?:된|한)|사야겠|사기로 했)$/.exec(b)) && foodList(v[1], ctx)) return v[1] + ' 장보기에 있어?';
      if ((v = /^(.+?)(?:을|를|은|는|이|가)? (?:있|없)$/.exec(b)) && foodList(v[1], ctx)) return v[1] + ' 있어';
      if ((v = /^(.+?)(?:을|를|은|는)? (?:아까 |오늘 |어제 |그제 |이미 |벌써 )?(?:다 |전부 |조금 |좀 |반만 |[0-9]+ ?\S{1,2} |(?:한|두|세|네|반) ?(?:개|팩|병|봉|봉지|통|모|컵|잔|캔|줄|장|알|판|쪽|조각|마리|단|송이|그릇) )?(해 ?먹었|만들었|끓였|먹었|마셨|버렸|샀|사 ?왔|얼렸|녹였|해동했|뜯었|땄|열었|넣었|옮겼|상했)$/.exec(b))) {
        var l = foodList(v[1], ctx), k = /^(?:먹|마)/.test(v[2]) ? 'eat' : /^버/.test(v[2]) ? 'waste' : /^(?:샀|사)/.test(v[2]) ? 'buy' : null;
        var d = (/^(?:해|만|끓)/.test(v[2]) || (k === 'eat' && !(l && l.length))) && ctx.dishes ? dishFind(v[1], ctx) : null;
        if (d) return { intent: 'record-ask', kind: 'cook', q: 'did', name: d.name, names: [d.name], span: null, text: text };
        if (l && l.length === 1 && k) return { intent: 'record-ask', kind: k, q: 'did', name: l[0], names: [l[0]], span: null, text: text };
        if (l && l.length) return { intent: 'search', names: l, text: text };
      }
      return null;
    }
    if ((m = /^(.+?) (먹|마시|버리|얼리|사)(?:으)?려다(?:가)? (?:말았|안 ?(?:먹|마시|버리|얼리|사)\S*|그만뒀|관뒀)(?:어|어요|지)?(?:요)?$/.exec(t)) || (m = /^(.+?) (먹)을 ?뻔 ?했(?:어|어요|네|지)$/.exec(t)) || (m = /^(.+?) (먹|마시|버리|얼리|사)지 ?않았(?:어|어요|지)$/.exec(t)))
      return m[1] + ' 안 ' + { 먹: '먹었어', 마시: '마셨어', 버리: '버렸어', 얼리: '얼렸어', 사: '샀어' }[m[2]];
    if ((m = /^(.+?) (버리|먹으|얼리)면 (?:절대 )?안 ?(?:돼|되|된다|됩니다)(?:요)?$/.exec(t))) return m[1] + ' ' + m[2].replace('먹으', '먹') + '지 마';
    if ((m = /^(.+?)(?:을|를|은|는)? 샀(?:었)?(?:지|죠)(?:요)?$/.exec(t)) && foodList(m[1], ctx)) return m[1] + ' 샀나';
    return null;
  }

  /**
   * 기록을 묻는 말: '지난달에 두부 몇 번 샀어'·'김치찌개 언제 해 먹었어'·'두부에 얼마 썼어'·'올해 얼마 썼어'. 아니면 null
   */
  function recordAsk(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[?？.!~]+$/, '').replace(/^(?:내가|우리가?|나) /, ''), m, span = null;
    if (!ctx.presets || !ctx.today || t.length > 50) return null;
    var P = '((?:작년|올해|(?:20)?[0-9]{2}년) ?[0-9]{1,2}월|[0-9]{1,2}월|(?:지지난|저저번|지난|저번|이번|요번) ?달|(?:지난|저번|이번|요번) ?주|올해|재?작년|지난해)(?:에는|에|엔|은|는|동안)?';
    // 기간은 맨 앞이나 재료 바로 뒤에 와요: '지난달에 두부 …'·'두부 지난달에 …'
    if ((m = new RegExp('^(?:(\\S+?)(?:을|를|은|는)? )?' + P + ' (.+)$').exec(t))) {
      span = recordSpan(m[2], ctx.today);
      if (!span) return null;
      t = (m[1] ? m[1] + ' ' : '') + m[3];
    }
    var end = '(?:어|어요|지|지요|죠|더라|나|나요|니|는지|던가)?(?: (?:알려|말해|보여) ?(?:줘|주세요))?$', out = function (kind, q, name) { return { intent: 'record-ask', kind: kind, q: q, name: name || null, names: name ? [name] : [], span: span, text: String(text).trim() }; };
    var food = function (w) { var l = foodList(w, ctx); return l && l.length === 1 ? l[0] : null; }, dish = function (w) { var d = ctx.dishes ? dishFind(w, ctx) : null; return d && d.name; }, n;
    // 몇 번·언제: 요리 / 산 것 / 먹은 것 / 버린 것
    if ((m = new RegExp('^(.+?)(?:을|를|은|는|이|가)? (?:지금까지 |여태 |총 |다 합쳐서? )?(몇 ?번(?:이나|쯤|정도)?|언제|마지막으로 언제|언제 마지막으로|얼마나 자주)(?: 마지막으로)? (해 ?먹었|만들어 ?먹었|만들었|끓였|끓여 ?먹었|볶아 ?먹었|먹었|샀|사 ?왔|버렸)' + end).exec(t))) {
      var q = /언제/.test(m[2]) ? 'when' : 'count';
      if (/^(샀|사)/.test(m[3])) return (n = food(m[1])) ? out('buy', q, n) : null;
      if (m[3] === '버렸') return (n = food(m[1])) ? out('waste', q, n) : null;
      n = dish(m[1]); if (n) return out('cook', q, n);
      // 아직 남은 재료를 '언제 먹었지' 하면 다 먹은 기록이 없으니 그 재료를 보여 줘요
      return m[3] === '먹었' && (n = food(m[1])) && !(q === 'when' && (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(n); })) ? out('eat', q, n) : null;
    }
    if ((m = /^(.+?)(?:을|를|은|는)? (?:얼마나 )?자주 (?:사|사나|사니|샀어|샀나|사는 편이야|사는지)(?:요)?(?: 알려 ?줘)?$/.exec(t)) && (n = food(m[1]))) return out('buy', 'count', n);
    // '두부 2500원인데 비싼 거야': 산 게 아니라 견줘 달라는 말이에요
    var DEAR = '(?:너무 |좀 |많이 |원래 )?(?:비싸|비싼|싸|싼|저렴|괜찮|어때|어떤|적당|살까|사도|살 ?만|사는 게)[가-힣 ]{0,10}';;
    if ((m = new RegExp('^(\\S+?)(?:이|가|은|는)? (?:(한|두|세|네|[0-9]+) ?(개|모|팩|봉지|봉|병|캔|통|판|단|포기|근|마리|송이|박스|상자|묶음)(?:에|가)? )?((?:[0-9,.]+ ?[천만]?|[일이삼사오육칠팔구십백천만 ]+)[0-9 천백]*원)(?:이면|에 사면|인데|이던데|이라는데|이라던데|이라고 하는데|이래|짜리(?:인데|면)?|은|에)? ?(?:이거 |그거 |이건 |그건 )?' + DEAR + '$').exec(t)) && !/(?:샀|사 ?왔|샀는데|썼|결제)/.test(t) && (n = food(m[1]) || dish(m[1]))) {
      var won1 = parseWon(m[4]);
      if (won1 > 0) return { intent: 'price-check', names: [n], amount: won1, count: m[2] ? Number(m[2]) || KO_NUM[m[2]] || 1 : 1, unit: m[3] || '', text: String(text).trim() };
    }
    if ((m = /^(\S+?)(?:이|가|은|는)? (?:(?:값|가격)이? )?(?:요즘 |원래 |너무 |많이 )*(?:비싸|비싼|싸|싼|올랐|내렸|비싸졌|싸졌)(?:어|지|나|니|네|다|가|던데|던가|더라| ?편이야| ?거야)?(?:요)?$/.exec(t)) && !/(?:김밥|도시락|쌈)/.test(m[1]) && !/ 싸더라/.test(t) && (n = food(m[1]))) return { intent: 'price-ask', names: [n], text: String(text).trim() };
    // '두부 왜 버렸어'·'우유 누가 마셨어'는 버렸다·마셨다는 말이 아니라 묻는 말. 누가·왜는 적지 않으니 언제인지 답해요.
    if ((m = /^(\S+?)(?:은|는|이|가|을|를)? (?:누가|왜|누구랑|누구를?|누구한테) (?:또 |다 |벌써 |그렇게 많이 |이렇게 많이 )?(먹었|마셨|버렸|샀|사 ?왔|줬)(?:어|지|나|니|냐|을까|는지)?(?:요)?$/.exec(t) || /^(?:누가|왜) (\S+?)(?:은|는|이|가|을|를)? (?:또 |다 |벌써 )?(먹었|마셨|버렸|샀|사 ?왔|줬)(?:어|지|나|니|냐|을까|는지)?(?:요)?$/.exec(t))) {
      var wn = food(m[1]) || dish(m[1]);
      // '두부 누가 먹었어'인데 두부가 아직 있으면 그 재료를, '누가 샀어'는 장보기와 냉장고를 보여 줘요(아래에서)
      if (wn && !(/누가/.test(t) && (/^(?:샀|사)/.test(m[2]) || (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(wn); })))) { var wr = out(/^버/.test(m[2]) ? 'waste' : /^(?:샀|사)/.test(m[2]) ? 'buy' : 'eat', 'when', wn); wr.unsaid = true; return wr; }
    }
    // 앱이 답할 수 없는 물음: 장보기나 기록에 엉뚱하게 넣지 않아요
    if (/^\S+(?:을|를)? 먹으면 (?:살 ?찔까|살 ?찌나|살 ?쪄|건강해지나|배탈 ?날까|배 ?아플까)(?:요)?$/.test(t)) return { intent: 'unknown', text: String(text).trim() };
    if ((m = /^(\S+?)(?:을|를)? 만들려면 (?:뭐|뭘|무엇을|뭐를) (?:더 )?사야 (?:해|돼|되나|하나|할까)(?:요)?$/.exec(t)) && !dish(m[1]) && !(ctx.recipes || []).some(function (r) { return normalize(r.name) === normalize(m[1]); })) return { intent: 'unknown', text: String(text).trim() };
    // 재료 하나 값: 다 먹고 냉장고에 없어도 물을 수 있어요
    if ((m = /^(?:(?:지난번|저번|전)에 |마지막(?:에|으로) |보통 |요즘 )?(\S+?)(?:은|는|이|가|을|를)?(?: (?:값|가격)(?:은|는|이)?)? (?:지난번에 |저번에 |전에 |마지막에 |보통 |요즘 )?(?:얼마(?:였어?|였지|였더라|였나|였죠|야|예요|에요|지|더라| ?하지| ?해|나 ?해|나 ?하지| ?정도 ?(?:해|하지|야))|(?:얼마(?:에|(?:를|나)? ?주고)|몇 ?원(?:에|주고)) (?:샀|사 ?왔|산 ?거)(?:어|지|더라|나|야|니)?)(?:요)?$/.exec(t)) && (n = food(m[1]) || (m[1].length > 2 && food(m[1].replace(/값$/, ''))))) return { intent: 'price-ask', names: [n], text: String(text).trim() };
    if ((m = /^(\S+?)(?:은|는)? (?:총 |다 합쳐서? )?얼마 (?:썼|들었)(?:어|지|나|더라|니)?(?:요)?$/.exec(t)) && (n = food(m[1]))) return out('buy', 'sum', n);
    // '우유 얼마나 마셨어'는 돈이 아니라 먹은 것
    if ((m = /^(\S+?)(?:을|를|은|는)? 얼마나 (?:많이 )?(?:먹|마셨|썼)(?:었)?(?:어|지|나|더라|니)?(?:요)?$/.exec(t)) && (n = food(m[1]))) return out('eat', 'count', n);
    // 한 재료에 쓴 돈
    if ((m = new RegExp('^(.+?)(?: ?(?:에|값으로|값에|사는 ?데|사는데)) (?:돈 |총 )?(?:얼마나?|몇 원) (?:썼|들었|쓴 ?거야|썼는지)' + end).exec(t)) && (n = food(m[1]))) return out('buy', 'sum', n);
    // 제일 많이·자주
    if ((m = new RegExp('^(?:뭐|뭘|무엇을|무슨 (?:재료|요리)(?:를)?)(?:를)? ?(?:제일|가장) (?:많이|자주) (해 ?먹었|만들었|샀|버렸|먹었)' + end).exec(t)) || (m = /^(?:제일|가장) (?:많이|자주) (해 ?먹은|만든|산|버린|먹은) (?:거|것|건|게|재료|요리|음식|반찬)(?:은|는|이|가)?(?: ?(?:뭐|무엇|뭔지|알려|말해|보여).*)?$/.exec(t))) return out(/^(샀|산)/.test(m[1]) ? 'buy' : /^버/.test(m[1]) ? 'waste' : /^먹/.test(m[1]) ? 'eat' : 'cook', 'top');
    // 기간이 '올해·작년·지난주'면 따로 세요(달은 원래 답이 있어요).
    if (span && span.wide && new RegExp('^(?:(?:식비|돈|총|식비로|장보는 ?데) ?)*얼마나? 썼' + end).test(t)) return out('buy', 'total');
    if (span && (span.wide || span.week) && new RegExp('^(?:(?:뭐|뭘|무엇을|얼마나|몇 번) ?버렸' + end.slice(0, -1) + '|버린 (?:거|것|재료)(?: ?(?:뭐|얼마|알려|보여).*)?)$').test(t)) return out('waste', 'top');
    if (span && span.wide && new RegExp('^(?:뭐|뭘|무엇을) ?(?:(샀)|해 ?먹었|만들었)' + end).test(t)) return out(/샀/.test(t) ? 'buy' : 'cook', 'top');
    return null;
  }

  /** '지난달'·'11월'·'지난주'·'올해' → { from, to, label, wide(한 해), week } */
  function recordSpan(w, today) {
    var y = Number(today.slice(0, 4)), ws = weekStart(today), last = /지난|저번/.test(w);
    if (/주$/.test(w)) return last ? { from: addDays(ws, -7), to: addDays(ws, -1), label: '지난주', week: true } : { from: ws, to: today, label: '이번 주' };
    if (w === '올해') return { from: y + '-01-01', to: today, label: '올해', wide: true };
    if (w === '재작년') return { from: y - 2 + '-01-01', to: y - 2 + '-12-31', label: '재작년', wide: true };
    if (/^(작년|지난해)$/.test(w)) return { from: y - 1 + '-01-01', to: y - 1 + '-12-31', label: '작년', wide: true };
    var vm = voiceMonth(w, today);
    if (vm) return { from: vm.ym + '-01', to: lastDayOfMonth(vm.ym), label: vm.label };
    return { from: today.slice(0, 8) + '01', to: today, label: '이번 달' };
  }

  /** '두부 먹었다고 치자' → 정말 먹은 게 아니에요. */
  function pretendAsk(text, ctx) {
    var m = /^(.+?)\s+(?:다\s*)?(?:먹|마시|마셨|버렸|버리|샀|사)\S*다고\s*(?:치자|치고|치면|해\s*보자|생각해)(?:요)?[\s.!~]*$/.exec(String(text || '').trim());
    var names = m && foodList(m[1], ctx);
    return names ? { intent: 'keep-as-is', names: names, text: String(text).trim() } : null;
  }

  /**
   * 전해 듣거나 적어 달라는 말을 바로 하는 말로: '두부 샀다고 적어 줘' → '두부 샀어', '엄마가 두부 샀대' → '두부 샀어'
   * 안 바꾸면 '두부 한다고'라는 재료가 생겨요.
   */
  function plainSay(text, ctx) {
    var t = String(text || '');
    if (t.length > 60 || /\n|[?？]\s*$/.test(t)) return text;
    var s = t.replace(/[\s.!~]+$/, '').replace(/\s+/g, ' ');
    // '두부 샀대'만으로는 누가 샀는지 몰라서, 가족이 샀다고 할 때만 넣어요.
    var who = '(?:(?:엄마|아빠|남편|아내|와이프|언니|누나|오빠|형|동생|할머니|할아버지|딸|아들|룸메|룸메이트)(?:가|이|는|은)\\s+)';
    var m = new RegExp('^' + who + '(.+?(?:샀|사 ?왔|사 ?놨))대(?:요)?$').exec(s);
    if (m) return m[1] + '어';
    if ((m = /^(.+?)\s*사야 ?(?:하는|되는|할|될) ?(?:거|것|걸) (?:좀 )?(?:적어|메모해|기록해|써) ?(?:줘|둬|놔|놓아)?(?:요)?$/.exec(s))) return m[1] + ' 사야 해';
    m = /^(.+)고 (?:좀 )?(적어|기록해|메모해|입력해|저장해|써|해) ?(?:줘|둬|놔|놓아|주세요)?(?:요)?$/.exec(s);
    if (!m) return text;
    var b = m[1], food = leadFood(b, ctx);
    if (/사야 ?(?:한|된)다$|(?:^|\s)사 ?(?:오)?라$|(?:^|\s)살 ?거라$/.test(b)) return b.replace(/\s*(?:사야 ?(?:한|된)다|사 ?(?:오)?라|살 ?거라)$/, '') + ' 사야 해';
    // '냉동실에 있다고 적어 줘'는 자리를 바꿔 달라는 말이에요.
    var at = food && /^(냉동|냉장|실온)(?:실|고)?에 (?:있|넣었|뒀)다$/.exec(food.rest);
    if (at) return food.names.join(', ') + ' ' + at[1] + (at[1] === '실온' ? '으로' : '실로') + ' 옮겨 줘';
    if (/(?:싫어|좋아|못 ?|안 ?)(?:먹는|한)다$/.test(b)) return b.replace(/먹는다$/, '먹어').replace(/한다$/, '해');
    // 냉장고에 있는 재료만 고쳐요.
    if (food && !(ctx.items || []).some(function (x) { return x.name.indexOf(food.names[0]) >= 0; })) food = null;
    var end = b.charCodeAt(b.length - 2) - 0xAC00;
    if (/다$/.test(b) && end >= 0 && end < 11172 && (end % 28 === 20 || /없다$/.test(b))) return b.slice(0, -1) + '어'; // 받침 ㅆ: 샀다→샀어
    if (/까지(?:이)?라$/.test(b)) return b.replace(/(?:이)?라$/, '') + '야';
    if (food && /^(?:(?:유통|소비)?기한(?:이|은)? )?(?:[0-9]{1,2}월 ?[0-9]{1,2}일|내일|모레|오늘)(?:이)?라$/.test(food.rest)) return b.replace(/^(\S.*?) (?=[0-9]{1,2}월|내일|모레|오늘)/, function (x) { return /기한/.test(x) ? x : x + '기한 '; }).replace(/(?:이)?라$/, '') + '이야';
    if (food && /^(?:[0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(?:개|모|팩|봉지?|병|통|캔|단|마리|송이|포기|그램|g|kg|ml)(?:이)?라$/.test(food.rest)) return b.replace(/(?:이)?라$/, '') + ' 있어';
    if (food && /말라$/.test(food.rest)) return food.names[0] + ' 메모 ' + food.rest.replace(/말라$/, '말기');
    return text;
  }

  /**
   * 사거나 사야 한다는 말에 붙는 군말('꼭'·'싸길래'·'인터넷으로'·'드디어')을 떼고 말끝을 고르게 해요.
   * 안 떼면 '두부 꼭'이나 '두부 싸길래'라는 재료가 생겨요.
   */
  function tidyBuy(text, ctx) {
    var t = String(text || ''), s0 = t.replace(/\s+/g, ' ').trim();
    if (!s0 || /[?？]\s*$/.test(s0) || s0.length > 60 || /\n/.test(t) || /(^|\s)(뭐|뭘|무엇|무슨|얼마|언제|어디|누가|몇|왜|어떤|아무)/.test(s0)) return text;
    var s = s0, END = '(?=[\\s.!~]*$)';
    // 말끝
    s = s.replace(new RegExp('(?:사|사다|쟁여|채워)\\s*(?:놨|놓았|뒀|두었)(?:어|다|음|어요|습니다)' + END), '샀어')
      .replace(new RegExp('\\s(?:배송이?|택배로|택배가?|배달이?|배달로)\\s*(?:왔|도착했)(?:어|다|음|네|어요)' + END), ' 샀어')
      .replace(new RegExp('\\s받아\\s*왔(?:어|다|음|어요)' + END), ' 샀어')
      .replace(new RegExp('\\s(?:주문해야|시켜야|구해야|사다\\s*놔야|사\\s*놓아야)\\s*(?:해|돼|겠다|겠어|하는데|되는데|지)(?:요)?' + END), ' 사야 해')
      .replace(new RegExp('\\s(?:좀\\s*)?사\\s*(?:오래|오라고\\s*(?:해\\s*줘|했어|하네|하셨어|전해\\s*줘))(?:요)?' + END), ' 사야 해')
      .replace(new RegExp('\\s(?:까먹지|잊지|잊어버리지|깜빡하지)\\s*(?:말고|않고)\\s*(?:꼭\\s*)?사(?:\\s*와|자)?(?:\\s*줘)?' + END), ' 사야 해')
      .replace(new RegExp('\\s사서\\s*(?:가야|와야|들어가야)\\s*(?:해|돼)(?:요)?' + END), ' 사야 해')
      .replace(new RegExp('\\s(?:살|장볼|장\\s*볼)?\\s*목록에\\s*(?:올려|적어|써)\\s*(?:줘|놔|둬)(?:요)?' + END), ' 장보기에 넣어 줘')
      .replace(new RegExp('(\\s)샀는데\\s+(?:너무\\s*|좀\\s*|진짜\\s*|엄청\\s*)?(?:비싸|비쌌|싸|쌌|맛있|맛없|싱싱|좋|크|작|괜찮)\\S*(?:\\s*(?:보여|보이더라|보이네|같아))?' + END), '$1샀어');
    var buy = /(샀|사\s*왔|구매했|주문했|시켰)(어|다|음|네|어요|습니다|지)[\s.!~]*$/.test(s), need = /(사야|사\s*와야|필요)\s*\S*(\s*\S+)?[\s.!~]*$|사\s*와(\s*줘)?[\s.!~]*$|사다\s*줘[\s.!~]*$/.test(s);
    if (!buy && !need) return s === s0 ? text : s;
    var known = {};
    (ctx.presets || []).forEach(function (p) { presetKeys(p).forEach(function (k) { known[k] = 1; }); });
    (ctx.items || []).forEach(function (it) { known[normalize(it.name)] = 1; });
    var V = '(?=\\s*(?:\\S+\\s+){0,2}(?:샀|사\\s*왔|구매했|주문했|시켰|사야|사\\s*와|사다|필요))';
    s = s.replace(/^(?:드디어|결국|마침내|그냥|일단|이번에|아 맞다|맞다|참)\s+(?=\S+\s+\S)/, '')
      .replace(/^(?:이따가?\s*)?(?:집에\s*)?(?:올|갈|들어올)\s*때\s+(?=\S+\s+\S)/, '')
      .replace(new RegExp('\\s(?:너무\\s*|엄청\\s*)?(?:싸길래|싸서|비싸도|비싸게|비싸지만|비싼데|맛있어\\s*보여서|맛있어\\s*보이길래|좋아\\s*보여서|싱싱하길래|싱싱해서|먹고\\s*싶어서|생각나서)' + V), '')
      .replace(new RegExp('\\s(?:인터넷|온라인|유기농|국산|수입산|떨이|덤|행사|대용량|소포장|낱개|묶음|냉장)으?로' + V), '')
      .replace(new RegExp('\\s(?:제일\\s*|가장\\s*|좀\\s*|더\\s*)?(?:싼|비싼|큰|작은|좋은|싱싱한|신선한|맛있는|새)\\s*(?:걸로|거로|것으로|놈으로|거|것|걸|놈)' + V), '')
      .replace(new RegExp('\\s(?:꼭|반드시|무조건|진짜|빨리|얼른|넉넉히|넉넉하게|잔뜩|많이많이|(?:잊지|까먹지|깜빡하지)\\s*(?:말고|않고)|(?:세일|할인|행사)하면|(?:집에\\s*)?없으니까|없어서|떨어져서|다\\s*먹어서|급하게|급해서)' + V), '')
      .replace(new RegExp('(?:이랑|랑|하고|와|과)\\s*(?:다른|이것저것|여러\\s*가지)\\s*(?:거|것|걸|재료)?(?:도|들)?' + V), '')
      // '마카롱도 샀어' → 마카롱(포도처럼 '도'로 끝나는 이름은 그대로)
      .replace(/(^|\s)([가-힣]{2,9})도(?=\s+(?:샀|사\s*왔|사야|필요))/, function (m, a, n) { return known[normalize(n + '도')] || known[normalize(n)] || /포$/.test(n) ? m : a + n; });
    return s === s0 ? text : s;
  }

  function parseVoiceTidy(text, ctx) { return avoidAsk(text, ctx || {}) || hideAsk(text, ctx || {}) || madeAsk(text, ctx || {}) || withoutAsk(text, ctx || {}) || purposeAsk(text, ctx || {}) || gentleAsk(text, ctx || {}) || fixAsk(text, ctx || {}) || dropVague(overlapName(notSame(wholeDish(gapSet(keepDa(parseVoiceRaw(text, ctx), text, ctx || {})), text, ctx || {}), text), text, ctx || {}), ctx || {}); }

  // 직접 만들었거나 먹다 남은 음식이라는 말('엄마가 라면 줬어'는 제품일 수 있어 빼요)
  var MADE = /(만들|끓[여였인]|볶[아은]|부[쳐친]|구[워운]|무[쳐친]|조[려린]|재[워운]|쪄|삶아|남[은아았긴겨]|먹다|해\s*(놨|놓|뒀|둔))/;
  // 이름만으로 조리한 음식인 것
  var COOKED = /([가-힣](찌개|전골|구이|비빔밥|덮밥|국밥)|^(잡채|비빔밥|불고기|치킨|만둣국|북엇국|갈비탕)$|(미역|계란|달걀|된장|북엇|북어|만둣|콩나물|무|시래기|배추|소고기|뭇|육개장|김치|어묵|황태|감자|아욱|근대|쑥|냉이|오징어)국$|(비빔|잔치|콩|김치말이)국수$|^(치킨|닭|소|돼지|제육|오리|바싹|언양|콩나물|고추장|간장|버섯|오징어|한우|뚝배기)불고기$)/;
  // 재료나 파는 제품 이름이기도 해서, 샀다고 하면 제품으로 보는 것
  var COOKED_IF_HOME = /(카레|볶음밥|떡국)$/;
  // 만들었거나 남았다고 할 때만 조리한 음식으로 보는 것
  var COOKED_IF_MADE = /(돈까스|튀김|떡볶이|만두|국수|파스타|스파게티|샐러드|피자|짜장|짜장면|짬뽕|우동|라면|수프|스튜|밥|갈비)$/;

  // 이름에 재료가 들어 있어서 재료의 긴 기한('계란후라이'에 계란 3주)이 붙던 요리와, 기한을 모르던 요리. 이름이 똑같을 때만 봐요.
  var HOME_DISH = new RegExp('^(?:' +
    '(?:계란|달걀)(?:후라이|프라이|말이밥|밥)|간장(?:계란|달걀)밥|(?:참치|오트밀(?:계란|달걀)?|계란|달걀|참치야채)죽|' +
    '(?:토마토|크림|명란|명란크림|봉골레|오일|로제|해산물|새우|버섯|바질|바질페스토|미트|미트볼|베이컨|투움바|차돌|불고기|참치|김치|고추장|냉)(?:파스타|스파게티)|' +
    '알리오올리오|까르보나라|리조또|버섯리조또|라자냐|오므라이스|두루치기|(?:돼지|김치|오징어)두루치기|(?:무|곤드레|콩나물|굴|가지|버섯|시래기)밥|꽃게탕|홍합탕|닭도리탕|닭한마리|(?:돼지고기|김치)?짜글이|' +
    '가츠동|규동|오야코동|퀘사디아|부리또|밀푀유나베|팔보채|팟타이|나시고렝|멘보샤|오코노미야키|에그인헬|월남쌈|마파두부|가지나물|콘치즈|양배추쌈|' +
    '(?:굴|밥|깻잎|고추|게맛살|맛살|참치|옥수수|햄|두부|동태|대구|새우|육)전|(?:과일|키위|딸기|바나나|블루베리)?요거트볼|(?:미역)?오이냉국|미역냉국|(?:고구마|녹차|딸기|초코|말차)라떼|수박화채|과일화채|' +
    '(?:딸기|바나나|망고|블루베리|키위|과일|요거트)스무디)$');
  // 같은 이름의 제품도 많아서, 샀다고 하면 제품으로 보는 것
  var HOME_DISH_OR_BUY = /^(?:유부초밥|유부우동|볶음우동|라면볶이|라볶이|콩나물라면|(?:닭|해물|들깨|김치|바지락|장)칼국수|또띠아피자|하이라이스)$/;
  // 3일도 긴 것
  var SOON_DISH = /(?:초밥|스무디|화채|라떼)$/;
  function homeDish(name) { return HOME_DISH.test(normalize(name)); }
  /** 사 왔다고 해도 재료 이름으로 줄이지 않을 음식('유부초밥'을 유부로 적지 않게) */
  function soldDish(name) { return HOME_DISH_OR_BUY.test(normalize(name)); }
  // 재료 이름 뒤에 붙으면 다른 물건이 되는 말. '감자빵'은 식빵이 아니라 감자빵, '피자치즈'는 피자치즈로 적어요.
  var OWN_NAME = /(?:빵|머핀|버거|김밥|초밥|샌드위치|샐러드|만두|볶음밥|떡|떡볶이|과자|칩|케이크|쿠키|아이스크림|초콜릿|요거트|국수|면|사리|소스|치즈|줄기)$/;
  // 여러 음식을 묶어 부르는 이름
  var KIN_NAME = /^(?:반찬|잼|주스|과자|차|케이크|튀김|젓갈|맛우유|밀키트|소스|장아찌)$/;
  /** 말한 이름 그대로 적을지: 표에 있는 이름·별칭('연두부'·'배추김치')이면 예전처럼 대표 이름으로 적어요. */
  function keepSaid(name, presets, synonyms) {
    var n = String(name || '').trim();
    if (soldDish(n)) return true;
    // '오이소박이'를 '반찬'으로, '딸기잼'을 '잼'으로 뭉뚱그리면 나중에 무엇인지 알 수 없어요. 기한은 묶음 이름의 것을 그대로 써요.
    var kin = /^[가-힣]{2,10}$/.test(n) && findPreset(n, presets);
    if (kin && kin.name !== n && KIN_NAME.test(kin.name)) return true;
    if (!/^[가-힣]{3,10}$/.test(n) || !OWN_NAME.test(n) || (synonyms || {})[n]) return false;
    return !(presets || []).some(function (p) { return p.name === n || (p.aliases || []).indexOf(n) >= 0; });
  }

  /** 넣을 음식 줄에서 '만들어서'·'남아서' 같은 말을 떼고, 조리한 음식(dish)인지 알려 줘요. 조리한 음식은 재료의 긴 기한을 쓰면 안 돼요. */
  function cookedLine(line, text) {
    var name = String(line || '').trim().replace(/\s+(?:(?:좀|많이|조금|잔뜩)\s+)?(?:만들어서|만들어|끓여서|끓여|볶아서|부쳐서|구워서|무쳐서|조려서|재워서|쪄서|삶아서|해서|남아서|남은\s*(?:거|것|걸)|먹다\s*남은\s*(?:거|것|걸)|서)(?:\s+(?:반은|반만|반|절반은|나머지는|나머지))?$/, '').trim();
    if (!name || /^3분 ?(?:카레|짜장)/.test(name)) return { name: name || String(line || '').trim(), dish: false }; // 봉지에 든 레토르트
    var n = normalize(name.replace(/\s+\d+(\.\d+)?\s*\S*$/, '')), t = String(text || '');
    var bought = /(샀|사\s*왔|사\s*옴|구매|주문|장\s*봤|배송|택배)/.test(t), made = MADE.test(t);
    var dish = !/(가루|소스|믹스|재료|용)$/.test(n) && (/^(?:삶은|찐|데친) /.test(name) || COOKED.test(n) || HOME_DISH.test(n) || ((COOKED_IF_HOME.test(n) || HOME_DISH_OR_BUY.test(n)) && (made || !bought)) || (COOKED_IF_MADE.test(n) && made && !bought));
    return { name: name, dish: dish };
  }

  /** '두부랑 우유' → ['두부','우유']. 하나라도 재료 이름이 아니면 null */
  function foodList(text, ctx) {
    var known = {};
    (ctx.presets || []).forEach(function (p) { [p.name].concat(p.aliases || []).forEach(function (k) { known[normalize(k)] = 1; }); });
    (ctx.items || []).forEach(function (it) { known[normalize(it.name)] = 1; });
    ['고기', '육류', '생선', '해산물', '밀가루', '유제품', '견과류', '콩'].forEach(function (k) { known[k] = 1; });
    var out = [], ok = true;
    String(text || '').trim().split(/\s*,\s*|\s+/).filter(Boolean).forEach(function (w) {
      if (/^(하고|랑|이랑|와|과|그리고)$/.test(w)) return;
      if (known[normalize(w)]) { out.push(w); return; }
      // '두부랑우유' → 두부, 우유 / '두부랑' → 두부
      // '사과랑'은 '사+과+랑'이 아니라 '사과+랑'이에요
      var full = /^(사과|모과)(?:이랑|랑|하고|와)(.*)$/.exec(w);
      var m = full || /^(.+?)(?:이랑|랑|하고|와|과)(.*)$/.exec(w), one = w.replace(/(은|는|이|가|을|를|도)$/, '');
      if (m && known[normalize(m[1])] && (!m[2] || known[normalize(m[2])])) { out.push(m[1]); if (m[2]) out.push(m[2]); return; }
      if (known[normalize(one)]) { out.push(one); return; }
      ok = false;
    });
    return ok && out.length ? out.filter(function (n, i) { return out.indexOf(n) === i; }) : null;
  }

  /** '두부 빼고 식단 짜 줘'·'오늘 저녁 두부 빼고 추천해 줘'·'식단에서 두부 빼 줘'. 냉장고의 두부를 지우라는 말이 아니에요. */
  function withoutAsk(text, ctx) {
    var raw = String(text || '').trim();
    var t = raw.replace(/\s+/g, ' ').replace(/[\s.!~?,]+$/, '').replace(VOICE_FILLER, '$1').trim();
    var WHEN = '(?:(?:오늘|내일|이번|다음|한|일)\\s*(?:주일|주간|주)?|일주일|\\d+일치?|(?:아침|점심|저녁)(?:은|으로|에)?|식단|메뉴)\\s+';
    var from = /^(?:이번\s*주\s*|다음\s*주\s*)?(?:식단|메뉴)\s*(?:에서|에)\s+(.+?)\s*(?:들어간\s*(?:거|것|요리|메뉴)(?:는|은|를|을)?\s*)?(?:좀\s*)?(?:다\s*)?(?:빼|없애|지워|제외해)\s*(?:줘|주세요|라|요)?$/.exec(t);
    if (from) { var fn = foodList(from[1], ctx); return fn ? { intent: 'plan-without', without: fn, text: raw } : null; }
    var m = new RegExp('^(?:' + WHEN + ')*(.+?)\\s*(?:빼고|뺀\\s*걸로|없이|말고|제외하고|안\\s*들어(?:간|가는)\\s*(?:걸로|거로|것으로|요리로|메뉴로|요리만|걸로만))\\s+(.+)$').exec(t);
    if (!m) return null;
    var names = foodList(m[1], ctx);
    if (!names) return null;
    var rest = m[2];
    // '두부 빼고 다 사야 해': 무엇을 사야 하는지 알 수 없어요. 냉장고에서 두부를 빼면 안 돼요.
    if (/^(?:다|전부|모두|나머지(?:는|만)?(?:\s*다)?)\s*(?:사야|사\s*와야|담아|장보기)/.test(rest)) return { intent: 'chat', kind: 'which', example: '계란이랑 우유 사야 해', text: raw };
    if (/(식단|메뉴)/.test(rest) && /(짜|만들|세워|추천)/.test(rest) || (/식단/.test(t) && /^(다시\s*)?(좀\s*)?(짜|만들|세워)/.test(rest))) {
      var taste = /매운|매콤|얼큰/.test(rest) && !/안\s*매운/.test(rest) ? 'spicy' : null;
      return { intent: 'plan-make', without: names, taste: taste, text: raw };
    }
    if (/^(?:다른\s*(?:거|것|걸|요리|메뉴)(?:로)?\s*)?(?:좀\s*)?(?:(?:요리|메뉴|반찬|저녁|점심|아침)(?:를|을)?\s*)?(?:좀\s*)?추천/.test(rest)) return { intent: 'recommend', names: [], without: names.length === 1 ? names[0] : names, text: raw };
    return null;
  }

  /** '김치찌개에 넣을 거 사야 해' → 그 요리의 없는 재료 담기, '찌개에 넣을 두부 사야 해' → 두부 담기 */
  function purposeAsk(text, ctx) {
    var raw = String(text || '').trim();
    var t = raw.replace(/\s+/g, ' ').replace(/[\s.!~,]+$/, '').replace(VOICE_FILLER, '$1').trim();
    var m = /^([가-힣]{1,10}?)(?:에|에다|을|를)?\s*(?:들어갈|넣을|끓일|만들|부칠|볶을|구울|해\s*먹을|먹을|마실|쓸)\s+(.+)$/.exec(t);
    if (!m || !/(사야|사\s*둬야|사\s*놔야|살\s*거|장보기|장바구니|담아)/.test(m[2])) return null;
    var dish = normalize(m[1]), rs = (ctx.recipes || []);
    var rec = rs.filter(function (q) { return normalize(q.name) === dish; })[0];
    if (!rec && dish.length >= 2) { var near = rs.filter(function (q) { return normalize(q.name).indexOf(dish) === 0; }); if (near.length === 1) rec = near[0]; }
    if (/^(?:거|것|걸|재료)(?:들)?(?:을|를|은|는|도)?\s*(?:좀\s*|다\s*)?(?:뭐\s*)?(?:사야|사\s*둬야|사\s*놔야|살\s*거|장보기|장바구니|담아)/.test(m[2])) {
      if (!rec) return null;
      return { intent: /뭐\s*사야|\?$/.test(m[2]) ? 'recipe-can' : 'recipe-shop', recipeId: rec.id, name: rec.name, text: raw };
    }
    if (!rec && !/(국|탕|찌개|전골|찜|조림|볶음|무침|구이|전|샐러드|파스타|카레|김밥|볶음밥|비빔밥|반찬|도시락|안주|간식|이유식|라면|국수|떡볶이)$/.test(dish) &&
      !/^(오늘|내일|모레|주말|이번주|다음주|아침|점심|저녁|밤|애들?|아이들?|아기|아이가|애가|아기가|남편|아내|신랑|엄마|아빠|손님|강아지|내가|나)(에|이|가)?$/.test(dish)) return null;
    var again = parseVoiceRaw(m[2], ctx);
    return again && again.intent === 'shop-add' ? Object.assign(again, { text: raw }) : null;
  }

  /** '두부랑 우유 기한 내일까지' → { names: ['두부','우유'], rest: '기한 내일까지' } */
  function leadFood(t, ctx) {
    var w = t.split(' ');
    for (var i = Math.min(w.length - 1, 4); i >= 1; i--) { var n = foodList(w.slice(0, i).join(' '), ctx); if (n) return { names: n, rest: w.slice(i).join(' ') }; }
    return null;
  }

  var SPAN = '([0-9]+\\s*일|하루|이틀|사흘|나흘|닷새|엿새|열흘|보름|일주일|[0-9]+\\s*주일?|(?:한|두|세)\\s*주일?|한\\s*달)';
  function spanDays(x) {
    x = String(x || '').replace(/\s+/g, '');
    if (KO_DAYS[x]) return KO_DAYS[x];
    if (x === '일주일') return 7;
    if (x === '한달') return 30;
    var m = /^([0-9]+|한|두|세)(일|주)/.exec(x);
    return m ? (Number(m[1]) || KO_NUM[m[1]]) * (m[2] === '주' ? 7 : 1) : 0;
  }
  /** 지난 날을 말한 것 → 날짜: 오늘·어제·그저께·3일 전·일주일 전·12월 25일. 열한 달보다 오래됐거나(아직 안 온 날을 말한 것일 수 있어요) 모르면 null */
  var PAST_MAX = 330;
  function pastDate(text, today) {
    var t = String(text || ''), m;
    if (/그저께|그제|엊그제/.test(t)) return addDays(today, -2);
    if (/어제/.test(t)) return addDays(today, -1);
    if ((m = new RegExp(SPAN + '\\s*전').exec(t))) return addDays(today, -spanDays(m[1]));
    if ((m = /([0-9]{1,2})\s*월\s*([0-9]{1,2})\s*일/.exec(t))) {
      var y = Number(today.slice(0, 4)), md = '-' + pad(Number(m[1])) + '-' + pad(Number(m[2])), d = y + md;
      if (isISODate(d) && d > today) d = (y - 1) + md;
      return isISODate(d) && d >= addDays(today, -PAST_MAX) ? d : null;
    }
    return /오늘|방금|아까/.test(t) ? today : null;
  }

  /** 기한·수량·자리·뜯은 날을 고치는 말 가운데 다르게 들리기 쉬운 것 */
  function fixAsk(text, ctx) {
    var raw = String(text || '').trim();
    var t = raw.replace(/\s+/g, ' ').replace(/[\s.!~,]+$/, '').replace(VOICE_FILLER, '$1').trim();
    if (!ctx.today || !t || /[?？]$/.test(t)) return null;
    var lead = leadFood(t, ctx);
    if (!lead) return null;
    var names = lead.names, rest = lead.rest, today = ctx.today, m;
    var out = function (intent, extra) { return Object.assign({ intent: intent, names: names, text: raw }, extra || {}); };
    var say = function (x) { return Object.assign(parseVoiceRaw(names.join(', ') + ' ' + x, ctx), { text: raw }); };
    var EXP = '(?:(?:유통|소비)?\\s*기한(?:이|은)?\\s*)';
    // '기한 이틀 지났어'는 이틀 전이에요(이틀 뒤가 아니에요).
    if ((m = new RegExp('^' + EXP + '?' + SPAN + '(?:이나|정도|쯤)?\\s*(?:지났|넘었|지남|넘음)(?:어|다|네|음|어요)?$').exec(rest))) return out('expiry', { date: addDays(today, -spanDays(m[1])) });
    // '말일까지'·'내년 1월까지'·'다음 달 말까지' → 그달 마지막 날
    if ((m = new RegExp('^' + EXP + '?(이번\\s*달|다음\\s*달|내년|올해)?\\s*(?:([0-9]{1,2})\\s*월)?\\s*(말일|말)?\\s*까지(?:야|이야|래|이래|예요|로\\s*(?:해|바꿔|고쳐).*)?$').exec(rest)) && (m[2] || m[3] || /달/.test(m[1] || ''))) {
      var ty = Number(today.slice(0, 4)), tm = Number(today.slice(5, 7)), mo = m[2] ? Number(m[2]) : /내년|올해/.test(m[1] || '') ? 12 : tm + (/다음/.test(m[1] || '') ? 1 : 0), yy = ty + (/내년/.test(m[1] || '') ? 1 : 0);
      if (mo > 12) { mo -= 12; yy++; }
      if (m[2] && !m[1] && mo < tm) yy++;
      if (mo >= 1) return out('expiry', { date: addDays(addMonths(yy + '-' + pad(mo) + '-01', 1), -1) });
    }
    if (/^[0-9]{1,2}\s*월\s*[0-9]{1,2}\s*일(?:로|으로)\s*(?:바꿔|고쳐|수정|해)/.test(rest)) { var cd = parseSpokenDate(rest, today); if (cd) return out('expiry', { date: cd }); }
    if ((m = new RegExp('^' + EXP + '(?:20)?([0-9]{2})?([0-9]{2})([0-9]{2})(?:이야|야|까지)?$').exec(rest))) {
      var nd = (m[1] ? '20' + m[1] : today.slice(0, 4)) + '-' + m[2] + '-' + m[3];
      if (isISODate(nd) && !m[1] && nd < addDays(today, -60)) nd = (Number(today.slice(0, 4)) + 1) + nd.slice(4);
      if (isISODate(nd)) return out('expiry', { date: nd });
    }
    // 수량(냉장고에 있는 재료만)
    var has = names.some(function (n) { return (ctx.items || []).some(function (x) { return x.name === n || x.name.indexOf(n) >= 0; }); });
    var CNT = '((?:[0-9]+(?:\\.[0-9]+)?|하나|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\\s*(?:개|모|팩|봉지?|병|통|캔|단|마리|송이|포기|그램|g|kg|ml)?)';
    if (has && (m = new RegExp('^(?:이제\\s*)?' + CNT + '\\s*밖에\\s*(?:없|안\\s*남)').exec(rest))) return say(m[1].replace(/^(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)(?=\s*\S)/, function (n) { return KO_NUM[n]; }) + ' 남았어');
    if (has && (m = new RegExp('^' + CNT + '(?:가|이)?\\s*(?:아니고|아니라|말고)\\s*' + CNT + '\\s*(?:야|이야|있어|남았어|예요|이에요)$').exec(rest))) return say(m[2].replace(/^(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)(?=\s*\S)/, function (n) { return KO_NUM[n]; }) + ' 남았어');
    var it = (ctx.items || []).filter(function (x) { return x.name === names[0]; })[0];
    if (names.length === 1 && (m = /^(반|한|두|세)\s*(판|근)\s*(?:있어|남았어|있다|남았다|남음)$/.exec(rest))) {
      var q = { '반': 0.5, '한': 1, '두': 2, '세': 3 }[m[1]];
      if (m[2] === '판' && /계란|달걀/.test(names[0])) return say(q * 30 + '개 남았어');
      if (m[2] === '근' && it && it.unit === 'g') return say(q * (/고기|삼겹|목살|갈비|등심|안심|사태/.test(names[0]) ? 600 : 400) + '그램 남았어');
    }
    // 자리
    if ((m = /^(냉동|냉장|실온)(?:실|고)?(?:으로|로)$/.exec(rest)) || (m = /^(?:냉동|냉장|실온)(?:실|고)?(?:이|가)?\s*(?:말고|아니고|아니라)\s*(냉동|냉장|실온)(?:실|고)?(?:에|으로|로)?\s*(?:있어|있는데|뒀어|넣었어|옮겨\s*줘?)?$/.exec(rest))) return say(m[1] + (m[1] === '실온' ? '으로' : '실로') + ' 옮겨 줘');
    if (/^냉장(?:고|실)(?:로|으로)\s*(?:내려|내렸|꺼내)/.test(rest)) return say('냉장실로 옮겨 줘');
    if (/^김치\s*냉장고(?:로|에|으로)\s*옮/.test(rest) && !(ctx.fridges || []).some(function (f) { return /김치/.test(f); })) return say('냉장실로 옮겨 줘');
    // 뜯은 날·산 날
    // '우유 개봉일 12월 25일'·'우유 12월 25일에 개봉'
    if ((m = /^(?:개봉일|개봉 ?날짜|뜯은 ?날)(?:은|이)? (\S.*?)(?:이야|야|이에요|예요)?$/.exec(rest) || /^(\S.*?)(?:에)? 개봉$/.exec(rest))) {
      var obd = /^오늘/.test(m[1]) ? today : pastDate(m[1], today);
      if (obd && obd <= today) return out('opened', { date: obd });
    }
    if ((m = /^(?:\S+\s+)?(?:언제|며칠에|몇 ?일에)?\s*(?:어제|그저께|오늘|벌써|이미)?\s*(?:뜯었|땄|개봉했)(?:나|던가|더라|니|을까)$/.exec(rest))) return out('opened-ask');
    if (/^(?:아직\s*)?안\s*(?:뜯었|열었|땄)(?:어|다|음|어요|는데)$/.test(rest)) return out('opened', { undo: true });
    if ((m = new RegExp('^(?:뜯은|개봉한|연)\\s*지\\s*' + SPAN + '(?:이나|정도|쯤)?\\s*(?:됐|지났|되었|넘었)').exec(rest))) return out('opened', { date: addDays(today, -spanDays(m[1])) });
    if (/^\S.*\s(?:뜯었|개봉했|열었|땄)(?:어|다|음|어요)$/.test(rest)) { var od = pastDate(rest, today); if (od && od < today) return out('opened', { date: od }); }
    if ((m = new RegExp('^산\\s*지\\s*' + SPAN + '(?:이나|정도|쯤)?\\s*(?:됐|지났|되었|넘었)').exec(rest))) return out('bought-set', { date: addDays(today, -spanDays(m[1])) });
    if (/^(?:산|구입|구매)\s*(?:날짜?|날|일)(?:가|이|은|는)?\s+\S/.test(rest) || /\S\s*(?:에\s*)?산\s*(?:거|것|건데|거야|거예요|겁니다|거임)(?:야|예요|이야)?$/.test(rest)) { var bd = pastDate(rest, today); if (bd) return out('bought-set', { date: bd }); }
    // '찌개용이라고 적어 줘'
    if (names.length === 1 && (m = /^(.{1,40}?)(?:이라고|라고)\s*(?:적어|메모해|메모|써)\s*(?:줘|둬|놔)?(?:요)?$/.exec(rest)) && !/(사|사야\s*(?:된|한)?다?|사오|사\s*오)(?:라|다|자)?$/.test(m[1])) return out('memo-set', { memo: m[1].replace(/^메모(?:에|는)?\s*/, '') });
    return null;
  }

  /** 먹거나 버렸다는 뜻이 아닌데 그렇게 들리는 말('두부 까먹었어'·'두부 덜 먹었어'·'다 먹었는지 확인해 줘'). 냉장고를 바꾸지 않아요. */
  function gentleAsk(text, ctx) {
    var raw = String(text || '').trim();
    var t = raw.replace(/\s+/g, ' ').replace(/[\s.!~,]+$/, '').replace(VOICE_FILLER, '$1').trim();
    var out = function (intent, names, extra) { return Object.assign({ intent: intent, names: names, text: raw }, extra || {}); };
    var OUTSIDE = '(?:급식|시식\\s*코너|시식|마트|친구(?:네)?(?:\\s*집)?|시댁|친정|이모네|고모네|할머니\\s*댁|식당|가게)';
    var o1 = new RegExp('^' + OUTSIDE + '(?:에서|에|으로)\\s+(.+?)\\s+(?:먹었|마셨|나왔|먹고\\s*왔)(?:어|다|음|어요)$').exec(t);
    var o2 = new RegExp('^(.+?)\\s+' + OUTSIDE + '에서\\s+(?:먹었|마셨|먹고\\s*왔)(?:어|다|음|어요)$').exec(t);
    var on = (o1 || o2) && foodList((o1 || o2)[1], ctx);
    if (on) return { intent: 'chat', kind: 'outside', text: raw, example: on[0] + ' 먹었어' };
    // 재료 이름과 나머지 말로 나눠요.
    var lead = leadFood(t, ctx);
    if (!lead) return null;
    var names = lead.names, rest = lead.rest;
    if (/^(?:사는\s*(?:거|걸|것)(?:을)?\s*)?(?:또\s*)?(?:까먹었|빼\s*먹었|깜빡했|잊어버렸|잊었)(?:어|다|네|음|어요)$/.test(rest)) return out(/^사는/.test(rest) ? 'shop-add' : 'search', names);
    if (/^먹는\s*(?:거|걸|것)(?:을)?\s*(?:까먹었|깜빡했|잊어버렸|잊었)/.test(rest)) return out('keep-as-is', names);
    if (/^(?:덜|별로\s*안)\s*(?:먹었|마셨|썼)(?:어|다|네|음|어요)$/.test(rest)) return out('keep-as-is', names);
    if (/^(?:다\s*)?(?:먹|마시|쓰|버리)(?:은|신|ㄴ|린)?\s*(?:적|일)(?:이|은)?\s*없(?:어|다|는데|어요)$/.test(rest) || /^(?:다\s*)?(?:먹은|마신|쓴|버린|(?:먹었|마셨|썼|버렸)다고\s*(?:한|말한))\s*(?:적|일)(?:이|은)?\s*없(?:어|다|는데|어요)$/.test(rest)) return out('keep-as-is', names, { wrong: true });
    if (/(?:먹었|마셨|썼|버렸)(?:는지\s*(?:좀\s*)?(?:확인|봐|알려|기억)|나\s*(?:좀\s*)?(?:확인|알려|기억))/.test(rest) || /^(?:먹었던|마셨던|버렸던)\s*(?:(?:거|것)\s*)?(?:기록|보여|알려|언제)/.test(rest)) return out('search', names);
    if (/^다\s*(?:먹|마시|쓰)으?려면\s/.test(rest)) return out('item-ask', names);
    if (/^있으면\s*(?:빼고|말고)/.test(rest) || /^(?:하나|한\s*\S+)만\s*있으면\s*(?:돼|되는데|충분)/.test(rest) || /^(?:\S+에\s*)?두고\s*왔/.test(rest)) return out('search', names);
    if (/^안\s*사\s*왔(?:어|다|네|음|어요)$/.test(rest)) return out('shop-keep', names);
    if (/^다\s*(?:먹|마시|쓰)기\s*전에\s*(?:사야|사\s*둬야|사\s*놔야)/.test(rest)) return out('shop-add', names);
    var as = /^(?:다\s*)?(먹|마시|쓰|버리|버)(?:은|신|ㄴ|린)?\s*(?:걸로|것으로|거로)\s*(?:해|처리해|기록해|바꿔)/.exec(rest) || /^(?:다\s*)?(먹은|마신|쓴|버린)\s*(?:걸로|것으로|거로)\s*(?:해|처리해|기록해|바꿔)/.exec(rest);
    if (as) return parseVoiceRaw(names.join(', ') + ' ' + ({ '먹': '먹었어', '마': '마셨어', '쓰': '썼어', '쓴': '썼어', '버': '버렸어' }[as[1].charAt(0)] || '먹었어'), ctx);
    // '빼 놨어'는 냉장고에서 꺼내 둔 거예요(지운 게 아니에요).
    if (/^빼\s*(?:놨|놓았|뒀|두었)(?:어|다|음|어요)$/.test(rest)) return parseVoiceRaw(names.join(', ') + ' 꺼내 놨어', ctx);
    return null;
  }

  /** 보관 기한을 찾을 때 쓰는 재료 정보. 조리한 음식이면 재료(계란·카레가루)가 아니라 음식 기한(냉장 3일)을 줘요. */
  /**
   * 기본 재료에 없는 음식의 기한·종류·그림(data.js MORE_FOODS). 이름은 말한 그대로 써요.
   * exact면 이름이 똑같을 때만, 아니면 끝말로도 찾아요: '간장치킨' → 치킨
   */
  function moreFood(name, more, exact) {
    var h = headWord(name), n = normalize(h), best = null, len = 0;
    if (!n) return null;
    more.forEach(function (row) {
      var c = row.split('|');
      [c[0]].concat(c[6] ? c[6].split(' ') : []).forEach(function (k) {
        k = normalize(k);
        if (k === n) { best = c; len = 99; }
        else if (!exact && k.length >= 2 && k.length > len && n.slice(-k.length) === k) { best = c; len = k.length; }
      });
    });
    return best ? { name: h, aliases: [], emoji: best[1], category: best[2], location: best[3], days: Number(best[4]), unit: best[5], more: true, row: best[0] } : null;
  }

  /** '소고기 안심'·'돼지고기 앞다리살'처럼 고기와 부위를 함께 적은 이름: 고기의 그림과 기한을 쓰고 이름은 그대로 둬요 */
  function cutFood(name, presets) {
    var said = String(name || '').trim().replace(/\s+/g, ' ');
    if (!WHOLE_CUT.test(said)) return null;
    var meat = findPreset(said.split(' ')[0], presets);
    return meat ? { name: said, aliases: [], emoji: meat.emoji, category: meat.category, location: meat.location, days: meat.days, unit: '팩', more: true } : null;
  }

  /** 기본 재료보다 이 표가 더 맞는 이름: 똑같은 이름이거나, '간장치킨'(간장이 아니라 치킨)처럼 끝말이 여기 있을 때 */
  function ownFood(name, presets) {
    var more = (presets || []).more;
    if (!more) return null;
    var exact = moreFood(name, more, true);
    if (exact) return exact;
    var cut = cutFood(name, presets);
    if (cut) return cut;
    var p = findPreset(name, presets), n = normalize(headWord(name));
    if (p && !headPreset(name, presets) && !presetKeys(p).some(function (k) { return n.slice(-k.length) === k; })) return moreFood(name, more);
    return null;
  }

  function foodPreset(name, presets, item, text) {
    var left = (item && item.source === LEFTOVER) || /^남은\s+\S|\s남은\s*(것|거)$/.test(String(name || '').trim());
    var more = !left && (presets || []).more;
    var own = more && ownFood(name, presets);
    if (own) return own;
    if (!left && !cookedLine(name, text).dish) return findPreset(name, presets) || (more ? moreFood(name, more) : null);
    return { name: String(name).trim(), aliases: [], emoji: dishEmoji(name), category: '반찬·김치', location: 'fridge', days: SOON_DISH.test(normalize(name)) ? 1 : 3, unit: '그릇', dish: true };
  }

  /**
   * 이미 재료로 적힌(또는 적는 칸에 쓴) 이름의 기본 정보. '대구'·'안심'처럼 다른 뜻도 있는 이름까지 봐요.
   * 말을 알아들을 때는 foodPreset을 써요(여기 이름을 재료로 들으면 안 돼요).
   */
  function itemPreset(name, presets, item, text) {
    var p = foodPreset(name, presets, item, text), key = String(name || '').trim(), d = !p && presets && presets.double && Object.prototype.hasOwnProperty.call(presets.double, key) ? presets.double[key] : null;
    return p || (d ? { name: key, aliases: [], emoji: d[0], category: d[1], location: d[2], days: d[3], unit: d[4], more: true, double: true } : null);
  }

  /**
   * 동그란 넣기 버튼이 설 자리. 가운데가 누르는 것(boxes)을 가리고 오른쪽이 비었으면 'side', 아니면 'center'.
   * 둘 다 가리면 덜 가리는 쪽, 누르는 것을 안 가리면 글자(texts)를 훨씬 덜 덮는 쪽에 서요.
   * fab: { width, top, bottom, centerLeft, sideLeft } (모두 화면 좌표)
   */
  function fabSpot(fab, boxes, texts) {
    var hits = function (left) {
      return (boxes || []).some(function (b) { return b.right > left - 4 && b.left < left + fab.width + 4 && b.bottom > fab.top - 4 && b.top < fab.bottom + 4; });
    };
    // 버튼과 겹치는 넓이. part면 그 누르는 것의 몇 할이 가려지는지(작은 버튼일수록 크게 쳐요)
    var over = function (left, list, part) {
      return (list || []).reduce(function (sum, b) {
        return sum + (part ? 1 / Math.max(1, (b.right - b.left) * (b.bottom - b.top)) : 1) * Math.max(0, Math.min(b.right, left + fab.width) - Math.max(b.left, left)) * Math.max(0, Math.min(b.bottom, fab.bottom) - Math.max(b.top, fab.top));
      }, 0);
    };
    var c = hits(fab.centerLeft), s = hits(fab.sideLeft);
    if (c !== s) return c ? 'side' : 'center';
    if (c) {
      var gap = over(fab.centerLeft, boxes, true) - over(fab.sideLeft, boxes, true);
      if (Math.abs(gap) > 0.1) return gap > 0 ? 'side' : 'center';
    }
    return over(fab.sideLeft, texts) < over(fab.centerLeft, texts) * 0.6 ? 'side' : 'center';
  }

  /** '미역국 끓여 놨어'·'잡채 얼렸어' → 그 음식을 냉장고(얼렸으면 냉동실)에 넣기. 냉장고에 이미 있는 이름이면 null(원래 뜻대로). */
  function madeAsk(text, ctx) {
    var raw = String(text || '').trim();
    var t = raw.replace(/\s+/g, ' ').replace(/[\s.!~,]+$/, '').replace(VOICE_FILLER, '$1').trim();
    var m = /^([가-힣]{2,10}?)(?:을|를|은|는|도)?\s+(?:(?:좀|많이|잔뜩|미리)\s+)?(?:(?:만들어|끓여|볶아|부쳐|구워|무쳐|조려|재워|쪄|해)(서)?\s*(?:(얼려|냉동해)\s*)?(?:놨|놓았|뒀|두었)|(?:(?:만들어|끓여|볶아|부쳐|구워|해)서\s+)?(얼렸|냉동했))(?:어|다|음|어요|습니다)$/.exec(t);
    if (!m) return null;
    var n = normalize(m[1]), p = findPreset(m[1], ctx.presets || []);
    if ((ctx.items || []).some(function (it) { var k = normalize(it.name); return k === n || k.indexOf(n) >= 0; })) return null;
    var side = p && /^(반찬|밀키트)$/.test(p.name);
    if (!side && !COOKED.test(n) && !COOKED_IF_HOME.test(n) && !(ctx.recipes || []).some(function (q) { return normalize(q.name) === n; })) return null;
    return { intent: 'add', lines: [m[1]], location: m[3] || m[4] ? 'freezer' : 'fridge', text: raw };
  }

  // 이름은 겹치지만 다른 재료: 말한 이름 → 냉장고에 있어도 그걸로 듣지 않을 이름들
  var NOT_SAME = {};
  ('고추냉이:고추,냉이|초고추장:고추,고추장|건고추:고추|마른고추:고추|베트남고추:고추|고추:건고추,고추냉이,초고추장|수수:옥수수,옥수수수염차|옥수수:옥수수수염차|옥수수수염차:옥수수|' +
    '아보카도오일:아보카도|배추:양배추|상추:양상추|버섯리조또:버섯|산딸기:딸기|포도:건포도|건포도:포도|천도복숭아:복숭아|건망고:망고|망고:건망고|건자두:자두|자두:건자두|' +
    '햄버그스테이크:햄|함박스테이크:햄|돼지고기짜글이:돼지고기|소고기야채죽:소고기|바지락칼국수:바지락,국수|멸치액젓:멸치|까나리액젓:액젓|피시소스:소스|고등어캔:고등어|연어캔:연어|연어알:연어|연어:연어알|' +
    '아몬드우유:우유|귀리우유:우유|아몬드:아몬드우유|간장계란밥:간장,계란|마파두부:두부|땅콩:땅콩버터|깨소금:소금|굴:굴소스|칼국수:국수|칼국수면:국수|쌀국수면:국수|쌀국수:국수|메밀국수:국수|닭칼국수:국수|' +
    '시리얼바:시리얼|오트밀크:오트밀|치킨:치킨너겟,냉동치킨|치킨스톡:치킨|팬케이크:케이크|핫케이크:케이크|핫케이크가루:케이크|참치김밥:참치캔|수육:탕수육|탕수육:수육|곱창김:곱창|' +
    '냉이:고추냉이|미더덕:더덕|꼬시래기:시래기|코코넛오일:코코넛|코코넛밀크:코코넛|짜장면사리:짜장면|비빔냉면:냉면|콩비지:콩|된장찌개:된장|김치찌개:김치|감자샐러드:감자,샐러드|딸기우유:딸기|바나나우유:바나나')
    .split('|').forEach(function (row) { var c = row.split(':'); NOT_SAME[c[0]] = c[1].split(','); });
  /** '멸치액젓 버렸어'에 멸치가, '땅콩 먹었어'에 땅콩버터가 지워지지 않게 말한 이름으로 되돌려요. */
  function notSame(r, text) {
    if (!r || !/^(?:eat|waste|search|freeze|move|expiry|qty-set|item-remove|opened|memo-set|extend)$/.test(r.intent) || !(r.names || []).length) return r;
    var words = String(text).split(/[\s,]+/).map(function (w) { var b = w.replace(/[?.!~]+$/, ''); return NOT_SAME[b] ? b : b.replace(/(?:은|는|이|가|을|를|도|만|랑|이랑|하고|와|과)$/, ''); });
    var names = r.names.map(function (n) {
      var k = normalize(n);
      if (words.indexOf(k) >= 0) return n;
      var hit = words.filter(function (w) { return Object.prototype.hasOwnProperty.call(NOT_SAME, w) && NOT_SAME[w].indexOf(k) >= 0; })[0];
      return hit || n;
    }).filter(function (n, i, all) { return all.indexOf(n) === i; });
    return names.join() === r.names.join() ? r : Object.assign({}, r, { names: names });
  }

  /**
   * '배추 냉동실로 옮겼어'에 배가, '무화과 두 개 남았어'에 무가 바뀌지 않게: 말한 낱말이 이름만 겹치는 다른 음식이면 그 이름으로 되돌려요.
   * 같은 음식인지('깐양파'와 양파)는 '○○ 버렸어'라고 했을 때와 똑같이 정해요.
   */
  function overlapName(r, text, ctx) {
    if (!r || /^(?:eat|waste|cook|add|shop-add|recommend|chat|spend|plan-set)$/.test(r.intent) || !(r.names || []).length || !ctx.presets || !(ctx.items || []).length) return r;
    var words = String(text).split(/[\s,]+/).map(function (w) { return w.replace(/[?.!~]+$/, ''); });
    var bare = words.map(function (w) { return w.replace(/(?:은|는|이|가|을|를|도|만|랑|이랑|하고|와|과)$/, ''); });
    var isFood = function (w) {
      return !!NOT_SAME[w] || !!REAL_WORD[w] || ctx.presets.some(function (p) { return p.name === w || (p.aliases || []).indexOf(w) >= 0; }) ||
        !!(ctx.more && moreFood(w, ctx.more, true)) || !!dishByName(w, ctx.dishes) || (ctx.recipes || []).some(function (q) { return normalize(q.name) === w; });
    };
    var names = r.names.map(function (n) {
      var k = normalize(n);
      if (!k || words.indexOf(k) >= 0 || bare.indexOf(k) >= 0 || !ctx.items.some(function (it) { return normalize(it.name) === k; })) return n;
      var w = words.concat(bare).filter(function (x) { return x.length > k.length && x.indexOf(k) >= 0 && isFood(x); }).sort(function (a, b) { return b.length - a.length; })[0];
      if (!w || w.indexOf(k) < 0) return n;
      var as = parseVoiceTidy(w + ' 버렸어', ctx);
      return (as && as.names || []).indexOf(n) >= 0 ? n : w;
    }).filter(function (n, i, all) { return all.indexOf(n) === i; });
    return names.join() === r.names.join() ? r : Object.assign({}, r, { names: names });
  }

  /** '다시다 떨어졌어'·'베이킹소다 다 떨어졌어'의 끝 글자 '다'를 '다 떨어졌어'의 '다'로 떼지 않아요. */
  function keepDa(r, text, ctx) {
    if (!r || !(r.names || []).length || !ctx.presets) return r;
    var names = r.names.map(function (n) {
      if (n === '다시마' && /(^|\s)다시다/.test(text) && !/다시마/.test(text)) return '다시다';
      var full = n + '다';
      return new RegExp('(^|\\s)' + full.replace(/[^가-힣a-zA-Z0-9 ]/g, '.') + '(?=[이가을를은는도]?(\\s|$))').test(text) && !foodPreset(n, ctx.presets) && foodPreset(full, ctx.presets) ? full : n;
    });
    return names.join() === r.names.join() ? r : Object.assign({}, r, { names: names });
  }

  /** '김치찌개 냉동실에 넣어 줘'를 김치로 알아들었으면, 요리 이름을 통째로 한 음식으로 보고 다시 들어요. */
  function wholeDish(r, text, ctx) {
    if (!r || !(r.names || []).length) return r;
    var raw = String(text || ''), items = (ctx.items || []).map(function (it) { return it.name; });
    var dish = '', inner = [];
    raw.split(/\s+/).forEach(function (w) {
      if (dish) return;
      var forms = [w, w.replace(/(에서|에다|이랑|랑|하고|은|는|을|를|이|가|도|에|로|으로)[.!?~]*$/, ''), w.replace(/[.!?~]+$/, '')];
      forms.forEach(function (f) {
        if (dish || !/^[가-힣]{3,10}$/.test(f)) return;
        if (items.some(function (n) { return normalize(n) === f || normalize(n).indexOf(f) >= 0; }) || (ctx.presets || []).some(function (p) { return presetKeys(p).indexOf(f) >= 0; })) return;
        var hit = items.concat(r.names).filter(function (n) { return n.length >= 2 && f.indexOf(n) >= 0; });
        if (!hit.length) return;
        var isRecipe = (ctx.recipes || []).some(function (q) { return normalize(q.name) === f; });
        if (isRecipe || hit.some(function (n) { return f.indexOf(n) === 0 && (DISH_TAIL.test(f.slice(n.length)) && RegExp.lastMatch === f.slice(n.length) || f.slice(n.length) === '김치'); })) { dish = f; inner = hit; }
      });
    });
    if (!dish || r.names.indexOf(dish) >= 0) return r;
    var rest = raw.replace(dish, ' ');
    // 요리 이름 밖에서 따로 말한 재료('두부 넣고 김치찌개 끓였어'의 두부)가 있으면 그대로 둬요. 'X에서 두부 빼 줘'만 예외예요.
    var out = r.names.filter(function (n) { return rest.indexOf(n) >= 0; });
    var fromDish = new RegExp(dish + '\\s*에서').test(raw) && /(빼|지워|없애)/.test(rest);
    if (out.length && !fromDish) { return r.names.length === out.length ? r : Object.assign({}, r, { names: out }); }
    if (!r.names.some(function (n) { return inner.indexOf(n) >= 0; })) return r;
    var rec = (ctx.recipes || []).filter(function (q) { return normalize(q.name) === dish; })[0];
    if (fromDish || /재료\s*(좀\s*)?(빼|지워)/.test(rest)) return rec ? { intent: 'recipe', recipeId: rec.id, name: rec.name, text: raw } : { intent: 'unknown', text: raw };
    if (/^\s*(좀\s*)?(지워|삭제|없애)/.test(rest)) return { intent: 'plan-drop', name: rec ? rec.name : dish, day: null, meal: null, text: raw };
    // '감자탕 시켰어'는 '짜장면 시켰어'처럼 배달·외식이에요. 나머지는 처음 듣는 음식 이름처럼 들어요.
    var HOLD = /시켰|시켜\s*먹/.test(rest) ? '짜장면' : '가나다밥상';
    var again = parseVoiceRaw(raw.replace(dish, HOLD), Object.assign({}, ctx, { presets: (ctx.presets || []).concat(HOLD === '짜장면' ? [] : [{ name: HOLD, aliases: [] }]), recipes: [], lastNames: [],
      items: (ctx.items || []).filter(function (it) { return HOLD.indexOf(normalize(it.name)) < 0 || rest.indexOf(it.name) >= 0; }) }));  // 자리만 맡은 '밥상' 때문에 밥이 불려 나오지 않게
    // 냉장고에 없는 음식을 옮기거나 고치라는 말이면, 없다고 알려 줘요.
    if (!rest.trim() || (/^(move|freeze|expiry|qty-set|item-edit)$/.test(again.intent) && !(again.names || []).length)) return { intent: 'search', names: [dish], text: raw };
    return JSON.parse(JSON.stringify(again).split(HOLD).join(dish));
  }

  /** '김치찌개 추천하지 마'·'카레 별로야' → 그 요리를 추천에서 빼고, '김치찌개 다시 추천해 줘' → 되돌리기 */
  function hideAsk(text, ctx) {
    var raw = String(text || '').trim();
    var t = raw.replace(/\s+/g, ' ').replace(/[\s.!~,]+$/, '').replace(VOICE_FILLER, '$1').trim();
    if (!t || t.length > 40 || /\?$/.test(t)) return null;
    if (/^(?:추천에서\s*|추천\s*)?(?:숨긴|뺀|안\s*좋아하는|싫어하는)\s*(?:요리|메뉴)(?:들)?(?:이|가|은|는)?\s*(?:뭐야|뭐지|뭐|뭐\s*있어|보여\s*줘|알려\s*줘|목록|있어)?(?:요)?$/.test(t)) return { intent: 'hide-list', text: raw };
    var hides = ctx.hides || [], items = ctx.items || [];
    var find = function (n) {
      n = String(n || '').replace(/^(?:이제|앞으로|나|난|나는|저는|우리)\s+/, '').replace(/\s*(?:레시피|요리|메뉴)$/, '').trim();
      var tries = [n, n.replace(/(은|는|을|를|이|가|도)$/, '')];
      for (var i = 0; i < tries.length; i++) {
        var k = normalize(tries[i]);
        if (k.length < 2) continue;
        var same = (ctx.recipes || []).filter(function (r) { return normalize(r.name) === k; });
        // '카레' → 카레라이스: 그렇게 시작하는 요리가 하나뿐일 때만
        if (!same.length) { same = (ctx.recipes || []).filter(function (r) { return normalize(r.name).indexOf(k) === 0; }); if (same.length !== 1) same = []; }
        if (same.length) return same[0].name;
      }
      return '';
    };
    var exact = function (body) {
      var nm = find(body), said = normalize(String(body).replace(/^(?:이제|나|난|나는|저는)\s+/, ''));
      return nm && (said === normalize(nm) || said.replace(/(은|는|을|를|이|가|도)$/, '') === normalize(nm)) ? nm : '';
    };
    // '내일 김치찌개 빼 줘'·'식단에서 카레라이스 지워 줘'·'내일 김치찌개 안 먹을래' → 냉장고의 김치가 아니라 식단에서 빼요.
    var WHEN = '((?:오늘|내일|모레|글피|(?:이번\\s*주|다음\\s*주)?\\s*[월화수목금토일]요일|(?:[0-9]{1,2}\\s*월\\s*)?[0-9]{1,2}\\s*일)?(?:에|은|엔)?\\s*(?:아침|점심|저녁)?(?:에|은|엔|으로|메뉴)?)';
    var OFF = '(?:좀\\s*)?(?:빼|지워|삭제|취소|없애|안\\s*(?:먹을래|먹을\\s*거야|할래|할\\s*거야|먹기로\\s*했어))(?:\\s*해)?(?:\\s*줘)?(?:요)?$';
    var pd = new RegExp('^' + WHEN + '\\s*(식단에서\\s+)?(.+?)\\s*((?:을|를|은|는)?\\s*식단에서\\s*)?' + OFF).exec(t);
    if (pd) {
      var when = pd[1].trim(), inPlan = !!(pd[2] || pd[4]), pn = exact(pd[3]);
      if (pn && (when || inPlan || /(취소|안\s*(먹|할))/.test(t))) return { intent: 'plan-drop', name: pn, day: when && /(오늘|내일|모레|글피|요일|일)/.test(when) ? voiceDay(when, ctx.today) : null, meal: /아침/.test(when) ? 'breakfast' : /점심/.test(when) ? 'lunch' : /저녁/.test(when) ? 'dinner' : null, text: raw };
    }
    // '오늘 김치찌개 안 먹었어'는 해 먹은 기록이 아니에요.
    var no = new RegExp('^' + WHEN + '\\s*(.+?)\\s*(?:아직\\s*)?(?:안|못)\\s*(?:해\\s*)?(?:먹었어|먹었다|했어|만들었어|끓였어)(?:요)?$').exec(t);
    if (no && exact(no[2])) return { intent: 'chat', kind: 'nevermind', text: raw };
    var REST = '\\s*(?:이제\\s*|앞으로\\s*|앞으론\\s*|좀\\s*|더\\s*)*';
    var m = new RegExp('^(.+?)' + REST + '(?:추천\\s*(?:은|을)?\\s*(?:하지\\s*마|하지\\s*말아|안\\s*해도\\s*(?:돼|되)|해\\s*주지\\s*마)|추천에서\\s*(?:좀\\s*)?(?:빼|지워|없애)|그만\\s*추천(?:해)?|추천\\s*그만(?:해)?|보여\\s*주지\\s*마|보이지\\s*않게\\s*해|안\\s*보이게\\s*해|안\\s*나오게\\s*해|숨겨)(?:\\s*줘)?(?:요)?$').exec(t);
    var name;
    if (m) {
      // '두부 요리 추천하지 마'·'오이 들어간 요리 추천하지 마' → 못 먹는 재료로
      var ing = /^(\S+?)(?:이|가)?\s*(?:들어간|든|들어가는|넣은)?\s*(?:요리|음식|메뉴)(?:는|은|들은)?$/.exec(m[1]);
      name = find(m[1]);
      if (ing && !exact(m[1])) {
        var full = m[1].split(' ')[0], known = function (n) { return (ctx.presets || []).some(function (p) { return presetKeys(p).indexOf(normalize(n)) >= 0; }); };
        var pick = known(full) ? full : known(ing[1]) ? ing[1] : '';
        if (pick) return { intent: 'avoid', names: [pick], on: true, text: raw };
      }
      return name ? { intent: 'hide', name: name, on: true, text: raw } : null;
    }
    if ((m = /^(.+?)\s*(?:이제\s*|진짜\s*|너무\s*|정말\s*|좀\s*)*(?:싫어|싫어해|안\s*좋아해|별로야|별로예요|별로\s*안\s*좋아해|질렸어|지겨워|물려|빼\s*줘)(?:요)?$/.exec(t)) && !items.some(function (it) { return m[1].indexOf(it.name) === 0 && normalize(it.name) === normalize(find(m[1])); })) {
      // 이름을 통째로 말했을 때만('카레 빼 줘'는 카레가루일 수 있어요)
      name = exact(m[1]);
      // '빼 줘'는 식단에 있으면 식단에서 빼라는 말일 수 있어서 표시해 둬요.
      return name ? { intent: 'hide', name: name, on: true, maybePlan: /빼\s*줘(?:요)?$/.test(t), text: raw } : null;
    }
    if ((m = /^(.+?)\s*(?:이제\s*)?(?:다시\s*(?:추천해|추천|보여|나오게\s*해|좋아졌어)|추천해도\s*(?:돼|되))(?:\s*줘)?(?:요)?$/.exec(t)) ||
        (m = /^(?:숨긴|뺀)\s*(?:요리|메뉴)에서\s+(.+?)\s*(?:빼|지워|꺼내)(?:\s*줘)?(?:요)?$/.exec(t))) {
      name = find(m[1]);
      return name && hides.indexOf(name) >= 0 ? { intent: 'hide', name: name, on: false, text: raw } : null;
    }
    return null;
  }

  var AVOID_WHO = /^(?:(?:이제|앞으로|사실|참|아|나|난|저|전|내가|제가|우리|애|애들|아이|아이들|아기|딸|아들|큰애|둘째|첫째|막내|남편|아내|와이프|아빠|엄마|할머니|할아버지|동생|언니|누나|오빠|형|가족|친구)(?:은|는|이|가|도|들은|한테|에게)?\s+)+/;
  /** '새우 알레르기 있어'·'나 오이 못 먹어'·'못 먹는 재료에 땅콩 넣어 줘' → 못 먹는 재료에 넣고 빼기 */
  function avoidAsk(text, ctx) {
    var raw = String(text || '').trim();
    var t = raw.replace(/\s+/g, ' ').replace(/[\s.!~,]+$/, '').replace(VOICE_FILLER, '$1').trim();
    if (!t || t.length > 40) return null;
    var LIST = '못\\s*먹는\\s*(?:재료|음식|거|것)(?:들)?|알레르기|알러지';
    if (new RegExp('^(?:내|내가|우리|우리\\s*집|우리\\s*가족|나)?\\s*(?:' + LIST + ')\\s*(?:재료|목록|리스트)?(?:이|가|은|는)?\\s*(?:뭐|뭐야|뭐지|뭐뭐\\s*있어|뭐\\s*있어|뭐였지|뭐\\s*넣었어|알려\\s*줘|보여\\s*줘|말해\\s*줘|목록|있어)?(?:요)?\\??$').test(t)) return { intent: 'avoid-ask', text: raw };
    if (/\?$/.test(t)) return null;
    var on = true, sure = true, m, body;
    if ((m = new RegExp('^(?:' + LIST + ')\\s*(?:재료|목록|리스트)?(?:에|로|으로)\\s+(?:서\\s*)?(.+?)(?:을|를|도)?\\s*(?:좀\\s*)?(?:넣어|추가|등록|적어|저장|기억)(?:\\s*해)?(?:\\s*(?:줘|둬|놔))?(?:요)?$').exec(t))) body = m[1];
    else if ((m = new RegExp('^(.+?)(?:을|를|도|은|는)?\\s+(?:' + LIST + ')\\s*(?:재료|목록|리스트)?(?:에|로|으로)\\s*(?:좀\\s*)?(?:넣어|추가|등록|적어|저장|기억)(?:\\s*해)?(?:\\s*(?:줘|둬|놔))?(?:요)?$').exec(t))) body = m[1];
    else if ((m = new RegExp('^(?:' + LIST + ')\\s*(?:재료|목록|리스트)?에서\\s+(.+?)(?:을|를|도|은|는)?\\s*(?:좀\\s*)?(?:빼|지워|삭제|없애|제거)(?:\\s*해)?(?:\\s*줘)?(?:요)?$').exec(t)) ||
             (m = new RegExp('^(.+?)(?:을|를|도|은|는)?\\s+(?:' + LIST + ')\\s*(?:재료|목록|리스트)?에서\\s*(?:좀\\s*)?(?:빼|지워|삭제|없애|제거)(?:\\s*해)?(?:\\s*줘)?(?:요)?$').exec(t))) { body = m[1]; on = false; }
    else if ((m = /^(.+?)(?:에|한테)?\s*(?:알레르기|알러지)(?:가|는|도)?\s*(?:이제\s*)?(없어|없어졌어|없대|나았어|사라졌어)(?:요)?$/.exec(t))) { body = m[1]; on = false; }
    else if ((m = /^(.+?)(?:에|한테)?\s*(?:알레르기|알러지)(?:가|도)?\s*(?:좀\s*)?(?:있어|있어요|있습니다|있다|있대|있거든|있는데|심해|야|예요|이야|생겼어|생겼어요)?$/.exec(t))) body = m[1];
    else if ((m = /^(.+?)\s*(?:잘\s*|아예\s*|전혀\s*)?(?:못|안)\s*(?:먹어|먹어요|먹는다|먹습니다|먹거든|먹거든요)$/.exec(t)) ||
             (m = /^(.+?)\s*(?:진짜\s*|너무\s*|정말\s*|별로\s*)?(?:싫어|싫어요|싫어해|싫어해요|싫어하거든|안\s*좋아해|안\s*좋아해요)$/.exec(t))) { body = m[1]; sure = false; }
    else if ((m = /^(.+?)\s*(?:이제|다시)?\s*(?:먹을\s*수\s*있어|먹을\s*수\s*있게\s*됐어|잘\s*먹어|먹어도\s*돼)(?:요)?$/.exec(t)) && /(이제|다시)/.test(t)) { body = m[1].replace(/(^|\s)(이제|다시)(?=\s|$)/g, ' ').trim(); on = false; sure = false; }
    else return null;
    body = (body + ' ').replace(AVOID_WHO, '').trim();
    var had = ctx.avoid || [];
    var knows = function (n) {
      var k = normalize(n);
      return !!k && (had.indexOf(n) >= 0 || AVOID_GROUPS.some(function (g) { return g[0].indexOf(k) >= 0 || g[1].split('|').indexOf(k) >= 0; }) || (ctx.presets || []).some(function (p) { return presetKeys(p).indexOf(k) >= 0; }) ||
        (ctx.items || []).some(function (it) { return normalize(it.name) === k; }) || /^(복숭아|고수|메밀|아황산류|랍스터|내장|곱창|선지|닭발|파|마늘|생강|깻잎|버섯|가지|당근|피망)$/.test(k));
    };
    var names = body.split(/\s*[,，、]\s*|\s+(?:그리고|하고|랑|이랑|및)\s+|(?:랑|하고|와|과)\s+/).map(function (n) {
      n = n.trim();
      if (knows(n)) return n;
      var bare = n.replace(/(은|는|을|를|이|가|도)$/, ''); // '계란이랑'의 '이'도 여기서 떼요
      return knows(bare) ? bare : n;
    }).filter(Boolean);
    if (!names.length || names.length > 8) return null;
    // 알레르기라고 분명히 말하면 모르는 이름도 받고, '못 먹어'·'싫어'는 아는 재료일 때만 받아요.
    var ok = names.every(function (n) { return knows(n) || (sure && /^[가-힣a-zA-Z]{1,8}$/.test(n) && !/(꽃가루|먼지|진드기|고양이|강아지|개털|동물|햇빛|금속|약물|비염|무슨|어떤|음식|^약$|^뭐$|^나$|^거$|^것$|^이거$|^그거$)/.test(n)); });
    if (!ok) return null;
    // 풀 때는 정말 넣어 둔 재료일 때만('이제 우유 먹어도 돼'는 기한을 묻는 말일 수 있어요)
    if (!on && !sure && !names.every(function (n) { return had.indexOf(n) >= 0; })) return null;
    return { intent: 'avoid', names: names.filter(function (n, i) { return names.indexOf(n) === i; }), on: on, text: raw };
  }

  // 이름 앞에 딸려 온 '내가'·'지난주에'·'마트에서', 그리고 이름이 될 수 없는 말('이거'·'맛있는 거'·'할인하는')
  var NAME_LEAD_RE = /^(?:(?:내|제|우리|엄마|아빠|남편|아내|와이프|언니|오빠|누나|형|동생|할머니|할아버지|시어머니|장모님|친구|이모|고모|삼촌)(?:가|이|께서)|(?:지지난|지난|저번|이번|요번)\s*(?:주|달)에?|(?:지난|저번|이번)?\s*주말에|(?:아침|점심|저녁|밤|낮|새벽)에|[0-9]{1,2}\s*월에|[0-9]{1,2}\s*일\s*전에|그때|(?:마트|시장|편의점|슈퍼|백화점|코스트코|이마트|홈플러스|롯데마트|쿠팡|컬리|마켓컬리)에서)(?:\s+|$)/;
  var VAGUE_NAME_RE = /^(?:(?:다른|딴|이런|그런|저런)?\s*(?:거|것|걸)(?:들)?|뭐|뭘|뭔가|무엇|무언가|이거|그거|저거|이것|그것|저것|아무\s*것도|아무거나|이것\s*저것|여러\s*가지|다|전부|모두|많이|(?:조|쪼)금만?|또|더|다른|딴|몇\s*개|(?:맛있는|필요한|싼|비싼|좋은|새로운|신선한|간단한|유명한|\S{1,4}하는|\S{1,3}하던)(?:\s*(?:거|것|걸)(?:들)?)?|\S+\s+(?:거|것|걸)(?:들)?)$/;
  /** 넣기·담기·먹기·버리기에서 이름이 아닌 말을 걸러요. 하나도 안 남으면 어떤 재료인지 되물어요. */
  function dropVague(r, ctx) {
    var key = r && (r.intent === 'add' ? 'lines' : /^(shop-add|waste|eat)$/.test(r.intent) ? 'names' : '');
    if (!key || !Array.isArray(r[key]) || !r[key].length) return r;
    var known = function (n) { return (ctx.items || []).some(function (it) { return it.name === n; }) || (ctx.shopping || []).indexOf(n) >= 0 || (ctx.presets || []).some(function (p) { return normalize(p.name) === normalize(n) || (p.aliases || []).some(function (al) { return normalize(al) === normalize(n); }); }); };
    var changed = false;
    var kept = r[key].map(function (name) {
      var n = String(name).trim(), was = n;
      if (known(n)) return name;
      while (NAME_LEAD_RE.test(n)) n = n.replace(NAME_LEAD_RE, '').trim();
      // '김치찌개 상해서 버렸어' → 이름은 '김치찌개'
      if (key === 'names') n = n.replace(/\s+(?:다\s+|너무\s+|좀\s+)?(?:상해서|쉬어서|쉬어\s*버려서|시어서|썩어서|굳어서|맛없어서|맛이\s*없어서|남아서|오래돼서|오래\s*돼서|곰팡이\s*(?:펴서|피어서|나서|생겨서)|냄새\s*나서|타서)$/, '').trim() || n;
      if (n !== was) changed = true;
      var bare = n.replace(/\s+\d+(\.\d+)?\s*\S*$/, '');
      if (!n || (!known(bare) && (VAGUE_NAME_RE.test(bare) || (key === 'lines' && /^(간식|먹을|반찬|찬)\s*거리$/.test(bare))))) { changed = true; return ''; }
      return n === was ? name : n;
    }).filter(Boolean);
    if (!changed) return r;
    if (!kept.length) return { intent: 'chat', kind: 'which', text: r.text, example: { add: '두부 샀어', 'shop-add': '두부 장보기에 담아 줘', waste: '두부 버렸어', eat: '두부 먹었어' }[r.intent] };
    var out = Object.assign({}, r); out[key] = kept; return out;
  }

  function parseVoiceRaw(text, ctx) {
    ctx = ctx || {};
    var raw = joinCompound(hangulDates(String(text || '').trim()));
    var t = raw.replace(VOICE_FILLER, '$1').replace(/\s+/g, ' ').trim()
      // 자주 틀리는 맞춤법: 찌게→찌개, 복음→볶음
      .replace(/찌게/g, '찌개').replace(/복음/g, '볶음')
      .replace(/(삶아|구워|끓여|부쳐|볶아|튀겨|쪄|데쳐|데워|갈아)서\s+(다\s*)?(먹었|마셨)/, '$1 $2$3') // '삶아서 먹었어' → '삶아 먹었어'
      .replace(/\s(갈아|썰어|다져)\s*넣었(어|다|음|네)(요)?(\s*[.!~]*)$/, ' 썼어$4') // '감자 2개 갈아 넣었어' → 요리에 쓴 것
      // 어림수 '서너 개'·'한두 팩'은 큰 쪽(4개·2팩)으로, '10개쯤'·'열 개 정도'의 쯤·정도는 떼요.
      .replace(/(^|\s)(한두|두세|서너|너댓|네다섯|대여섯)\s*(?=(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|공기|컵|잔|알|덩이|판|줄|조각|장|박스|망))/g, function (m, sp, w) { return sp + { '한두': '두', '두세': '세', '서너': '네', '너댓': '다섯', '네다섯': '다섯', '대여섯': '여섯' }[w] + ' '; })
      .replace(/(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|공기|컵|잔|알|덩이|판|줄|조각|장|박스|망)\s*(쯤|정도|가량|남짓)(?=\s|$)/g, '$1$2')
      // 높임 말끝을 반말로 맞춰요: '샀습니다'→'샀어', '없어요'→'없어', '할게요'→'할게'
      .replace(/([가-힣])습니다(\s*[.!~]*)$/, function (m, ch, tail) { return ((ch.charCodeAt(0) - 0xac00) % 28) === 20 ? ch + '어' + tail : m; })
      .replace(/([가-힣])(죠|지요)(\s*[.!~?？]*)$/, '$1지$3')
      .replace(/(샀|왔|먹었|버렸|넣었|썼|얼렸|담았|꺼냈|마셨|상했|다\s*먹었)(다|음)(\s*[.!~]*)$/, '$1어$3') // '대파 샀다' → '대파 샀어'
      .replace(/(\s)(얼림|삼|사\s*옴|상함|꺼냄|넣음|씀|먹음|버림|마심)(\s*[.!~]*)$/, function (m0, sp, w, tail) { return sp + ({ '얼림': '얼렸어', '삼': '샀어', '상함': '상했어', '꺼냄': '꺼냈어', '넣음': '넣었어', '씀': '썼어', '먹음': '먹었어', '버림': '버렸어', '마심': '마셨어' }[w] || '사 왔어') + tail; }) // 메모 말투 '대파 얼림'·'두부 삼'
      .replace(/(\s)(사야|사\s*와야|사다\s*놔야)\s*(함|됨)(\s*[.!~]*)$/, '$1$2 해$4').replace(/(\s)(살\s*것|사기)(\s*[.!~]*)$/, '$1사야 해$3') // 메모 말투 '대파 사야 함'·'우유 살 것'
      .replace(/^(\S+(?:\s\S+)?)\s+(다\s*)?(바닥\s*났|없어졌|다\s*떨어졌|끝났|동났|똑\s*떨어졌|남은\s*(?:게|거|것)\s*없|먹고\s*없|하나도\s*안\s*남았|떨어짐|없음)(어|음|다|네)?(\s*[.!~]*)$/, function (m0, nm, da, v, e, tail) { return /(타이머|알람|요리|식단|장보기|레시피)/.test(nm) ? m0 : nm + ' 떨어졌어' + tail; }) // '대파 바닥났어'·'우유 다 없어졌어' → '떨어졌어'
      .replace(/(\s)하나도\s+(없어|없음|없네|안\s*남았)/, '$1$2')
      // '양파 장바구니에 담아 줘·넣어 줘'(부탁) → 장보기에 담기
      .replace(/\s*(장바구니|카트)\s*에\s*(담아|넣어)\s*(줘|주세요|줄래|놔|둬)(\s*[.!~]*)$/, ' 장보기에 담아 줘$4')
      // '우유 사려고'·'살까 해'·'사고 싶어'·'사 둘게'·'내일 살게'·'주문할게' → 살 거니까 장보기에 담기
      .replace(/\s(사려고(\s*해)?|살까\s*해|사고\s*싶어|사\s*둘게|사\s*놓을게|살게|사\s*오면\s*돼|사\s*올래|주문할게|주문해야지|주문하려고)(요)?(\s*[.!~]*)$/, ' 사야 돼$4')
      // '우유 배송 중이야'·'오고 있어' → 주문해서 오는 중
      .replace(/\s(배송\s*중(이야|이에요|이래|이래요)?|배달\s*오는\s*중(이야)?|오고\s*있어(요)?|택배로\s*오는\s*중(이야)?)(\s*[.!~]*)$/, ' 주문했어$6')
      // '사과 얻었어' → 받았어(냉장고에 넣기)
      
        // 어디서·언제 샀는지는 이름에 붙지 않게 떼요: '퇴근길에 두부 샀어'·'마트 갔다가'·'장 보면서'·'동네 마트에서'·'온라인으로'
        .replace(/^(장\s*(봐\s*왔어|봤어|보고\s*왔어))\s+(.+)$/, '$3 샀어')
        // 왜·어떤 걸 샀는지도 떼요: '아이 간식으로'·'선물용'·'카레 하려고'·'손님 와서'·'큰'·'싱싱한'(찌개용·국거리·유기농은 그대로)
        .replace(/(^|\s)((아이|애들|우리\s*애|남편|아내|명절|생일|설|추석|크리스마스)\s*)?(간식|선물|반찬|안주|야식|후식|디저트)(으로|로|용으로)\s+(?!.*(뭐|무엇|뭘))(?=.*(샀|사\s*왔|받았)(어|다|음|요)?\s*[.!~]*$|.*(사야|사\s*와야|사\s*둬야|사러)(\s*\S+)?\s*[.!~]*$|.*(장보기|장바구니|살\s*거)(에|에다)?\s*(넣어|담아|추가))/g, '$1')
        .replace(/(^|\s)(선물|파티|손님|간식|김장|도시락|캠핑|제사|명절)용\s+(?!.*(뭐|무엇|뭘))(?=.*(샀|사\s*왔|받았)(어|다|음|요)?\s*[.!~]*$|.*(사야|사\s*와야|사\s*둬야|사러)(\s*\S+)?\s*[.!~]*$|.*(장보기|장바구니|살\s*거)(에|에다)?\s*(넣어|담아|추가))/g, '$1')
        .replace(/(^|\s)(\S+\s+)?(\S*(하|먹|싸|만들|끓이|굽|볶|넣)(으)?려고|손님\s*(오셔서|와서|온다고|오시니까|오니까|오셔|와)|\S*하려면|\S*할\s*거라서|(\S+\s+)?(때문에|하려고))\s+(?!.*(뭐|무엇|뭘))(?=.*(샀|사\s*왔)(어|다|음|요)?\s*[.!~]*$|.*(사야|사\s*와야|사\s*둬야|사러)(\s*\S+)?\s*[.!~]*$|.*(장보기|장바구니|살\s*거)(에|에다)?\s*(넣어|담아|추가))/g, '$1')
        .replace(/(^|\s)(제일\s*)?(큰|작은|싼|비싼|신선한|싱싱한|맛있는|예쁜|좋은|괜찮은|새|커다란|조그만)\s+(?!(거|것|걸)\s)(?!.*(뭐|무엇|뭘))(?=\S+\s.*(샀|사\s*왔|받았)(어|다|음|요)?\s*[.!~]*$|.*(사야|사\s*와야|사\s*둬야|사러)(\s*\S+)?\s*[.!~]*$|.*(장보기|장바구니|살\s*거)(에|에다)?\s*(넣어|담아|추가))/g, '$1')
        // 언제·얼마에 샀는지도 떼요: '어제 저녁에 연근 샀어'·'주말에'·'싸게'·'세일해서'·'1+1으로'·'반값에'
        .replace(/(^|\s)(아침|점심|저녁|밤|새벽|오전|오후|낮|주말|지난\s*주|이번\s*주|지난\s*달|이번\s*달|며칠\s*전|전)(에|때|때에)?\s+(?!(먹을|마실|뭐)\s)(?=.*(샀|사\s*왔|받았|왔어|먹었|마셨|버렸|얼렸|다\s*썼)(어|다|음|요)?\s*[.!~]*$|.*(사야|사\s*와야|사\s*둬야|사러)(\s*\S+)?\s*[.!~]*$|.*(장보기|장바구니|살\s*거)(에|에다)?\s*(넣어|담아|추가))/g, '$1')
        .replace(/(^|\s)(싸게|저렴하게|세일해서|세일하길래|할인해서|할인하길래|특가로|반값에|반값이라|1\s*\+\s*1(으로|이라|이어서|이길래)?|원\s*플러스\s*원(으로|이라)?)\s*(?!.*(뭐|무엇|뭘))(?=.*(샀|사\s*왔)(어|다|음|요)?\s*[.!~]*$|.*(사야|사\s*와야|사\s*둬야|사러)(\s*\S+)?\s*[.!~]*$|.*(장보기|장바구니|살\s*거)(에|에다)?\s*(넣어|담아|추가))/g, '$1')
        .replace(/^(퇴근|출근|하교|하원|오는|가는|집에\s*오는|돌아오는|들어오는)\s*길에\s+(?=.*(샀|사\s*왔|왔어|시켰|사야|사\s*와야|사러))(?!.*뭐)/, '')
        .replace(/^장\s*(보면서|보다가|보러\s*가서|봐서|보고)\s+(?=.*(샀|사\s*왔|왔어|시켰|사야|사\s*와야|사러))(?!.*뭐)/, '')
        .replace(/^((이따|내일|나중에|오늘|퇴근하고)\s+)?\S*(마트|시장|슈퍼|편의점|코스트코|트레이더스|백화점|정육점|빵집|가게)\s*(갔다가|가서|들러서|들렀다가|들렀는데|갔는데)\s+(?=.*(샀|사\s*왔|왔어|시켰|사야|사\s*와야|사러))(?!.*뭐)/, '')
        .replace(/^동네\s+(?=\S*(마트|시장|슈퍼|편의점|정육점|빵집|가게))/, '')
        .replace(/^(온라인|인터넷|마켓\s*컬리|컬리|쿠팡|배민|b\s*마트|오아시스|ssg|쓱|이마트\s*몰|네이버)\s*(으로|로|에서)\s+(?=.*(샀|사\s*왔|왔|시켰|주문))(?!(주문한|산|시킨|사\s*온)\s*(거|것))/i, '')
        // '두부 사러 가야 돼' → '두부 사야 돼'
        .replace(/\s사러\s*(가야|갔다\s*와야|나가야)\s*(돼|해|겠다|겠어|지)(요)?(\s*[.!~]*)$/, ' 사야 돼$4')
        .replace(/\s얻었(어|음|다)(요)?(\s*[.!~]*)$/, ' 받았어$3')
        // '엄마가 김치 보내 줬어'·'갖다 줬어'·'싸 주셨어'·'사다 줬어'·'얻어 왔어'·'캐 왔어' → 받았어요(냉장고에 넣기).
        .replace(/\s(보내|나눠|갖다|가져다|싸|사다|얻어|캐|따|주워)\s*(줬|주셨|주었|줌|왔|와)(어|어요|다|음|요)?(\s*[.!~]*)$/, function (m, v, g, e, p, off, str) { return /(한테|에게|께)\s*$/.test(str.slice(0, off)) || /(한테|에게|께)\s/.test(str) && !/(가|이|께서)\s/.test(str) ? m : ' 받았어' + (p || ''); })
        .replace(/\s(주셨|줬|주었)(어|어요|다|음|요)?(\s*[.!~]*)$/, function (m, v, e, p, off, str) { return /^(엄마|아빠|어머니|아버지|시어머니|시아버지|장모님|장인어른|할머니|할아버지|이모|고모|삼촌|친구|이웃|옆집|동생|언니|오빠|누나|형|남편|아내|와이프|선배|후배|동료|사장님|회사)(가|이|께서|님이|님께서)\s/.test(str) ? ' 받았어' + (p || '') : m; })
        // 준 사람·'선물로'는 이름에 붙지 않게 떼요: '친구한테 귤 받았어' → '귤 받았어'
        .replace(/^(엄마|아빠|어머니|아버지|시어머니|시아버지|장모님|장인어른|할머니|할아버지|이모|고모|삼촌|친구|이웃|옆집|동생|언니|오빠|누나|형|남편|아내|와이프|선배|후배|동료|사장님|회사)(가|이|께서|님이|님께서|한테서|한테|에게서|에게|께|님께|에서)\s+(?=.*(받았어|사\s*왔|왔어))/, '')
        .replace(/(^|\s)(명절|생일|설|추석|크리스마스)?\s*선물로\s+(?=.*받았어)/, '$1')
        // '사과 2개 꺼내 갔어'·'회사에 가져갔어'·'도시락 쌌어'·'챙겼어' → 냉장고에서 꺼낸 거예요(꺼냈어요).
        .replace(/\s((회사|학교|직장|밖|도시락)(에|으로)?\s*)?(가져\s*갔|꺼내\s*갔|챙겨\s*갔|챙겼)(어|다|음)(요)?(\s*[.!~]*)$/, ' 꺼내 먹었어$7')
        .replace(/\s도시락(에|으로|용으로)?\s*(쌌|싸\s*갔|넣었)(어|다|음)(요)?(\s*[.!~]*)$/, ' 꺼내 먹었어$5')

        // '우유 다 먹어 가'·'다 써 가' → '거의 다 먹었어'와 같아요(장보기에 담기).
        .replace(/\s다\s*(먹어|써|마셔)\s*가(요|네)?(\s*[.!~]*)$/, ' 거의 다 먹었어$3')
        // '양파 살걸'·'사 둘걸'·'있었으면 좋겠다'·'사 왔으면 좋겠어'·'넣어 둘걸' → 장보기에 담을지 먼저 물어봐요.
        .replace(/\s(살걸|사\s*둘걸|사\s*놓을걸|사\s*올걸|있었으면\s*좋겠(다|어)|있으면\s*좋겠(다|어)|샀으면\s*좋겠(다|어)|샀으면\s*좋았을\s*텐데|사\s*왔으면\s*좋겠(다|어)|사면\s*좋겠(다|어)|넣어\s*둘걸|넣어\s*놓을걸|넣었어야\s*(했|하)는데)(요)?(\s*[.!~]*)$/, ' 사야 하나')
      // '우유 떨어져 가(요)' → '우유 곧 떨어져'(이름에 '가'가 붙지 않게)
      .replace(/\s떨어져\s*가(요|네)?(\s*[.!~?？]*)$/, ' 곧 떨어져$2') // '대파 하나도 없어' → '대파 없어'
      .replace(/(\s)다\s*해\s*먹었(어|음|다)(\s*[.!~]*)$/, '$1다 먹었어$3') // '브로콜리 다 해 먹었어'
      .replace(/(^|\s)(실수로|모르고)\s+(?=\S)/, '$1') // '실수로 우유 버렸어' → '우유 버렸어'
      .replace(/(\s)(합니다|해야\s*합니다)(\s*[.!~]*)$/, '$1해$3').replace(/(\s)됩니다(\s*[.!~]*)$/, '$1돼$2').replace(/(\s)(주십시오|주시기\s*바랍니다|주시겠어요)(\s*[.!~?？]*)$/, '$1줘$3') // 격식 말투 '사야 합니다'·'넣어 주십시오' // '아직 있죠?'·'있지요?' → '있지?'
      .replace(/(어|아|해|와|줘|돼|워|게|봐|져|려)요(\s*[.!~?]*)$/, '$1$2');
    // '열두 개', '삼십 개', '스무 개' → '12개'처럼 숫자로 바꿔 두면 모든 명령이 같은 수를 읽어요.
    t = t.replace(BIG_NUM_UNIT, function (m, pre, n) { var v = bigKoNum(n); return v ? pre + v : m; });
    // 타이머: '삼 분'·'십오 분'·'이십 초' → '3분'·'15분'·'20초'
    t = t.replace(/(^|\s)([일이삼사오육칠팔구]|[이삼사오육칠팔구]?십[일이삼사오육칠팔구]?)\s*(?=(분|초)(\s|$|짜리|뒤|후|만|동안|타이머|알람|으로|로|이면|맞춰|해|있다))/g, function (m, pre, n) {
      var SINO1 = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9, 십: 10 };
      var v = n.length === 1 ? SINO1[n] : bigKoNum(n);
      return v ? pre + v : m;
    });
    var servM = String(raw || '').match(/([1-4]|한|두|세|네)\s*인분/);
    var serv = servM ? (/^[1-4]$/.test(servM[1]) ? Number(servM[1]) : { '한': 1, '두': 2, '세': 3, '네': 4 }[servM[1]]) : 0;
    var out = function (intent, extra) {
      var o = Object.assign({ intent: intent, text: raw }, extra || {});
      if (serv && /^(recipe|cook|recommend|plan-what)$/.test(intent)) o.servings = serv;
      // '10분 안에', '간단한 거', '빨리' → 짧게 만드는 요리만
      if (intent === 'recommend') {
        var wo = WITHOUT_RE.exec(String(raw || '').replace(/^(오늘|내일|저녁|점심|아침)\s+/, ''));
        // '오이'의 '이'는 조사가 아니라 이름이에요: 붙인 이름이 아는 재료면 그대로 둬요.
        if (wo) {
          var woFull = /^\S+/.exec(wo[0])[0], woKnown = function (n) { return (ctx.presets || []).some(function (p) { return presetKeys(p).indexOf(normalize(n)) >= 0; }) || (ctx.items || []).some(function (it) { return it.name === n; }); };
          o.without = woKnown(woFull) ? woFull : wo[1]; o.names = [];
        }
        var mm = String(raw || '').match(/([0-9]+)\s*분\s*(안|이내|만에|내|짜리)/);
        if (mm) o.maxMinutes = Number(mm[1]);
        else if (/(간단|쉬운|혼밥|야식|출출|빨리|빠르게|금방|후딱|대충)/.test(String(raw || '')) && !/(빨리|얼른|먼저|곧)\s*(먹어야|써야|해치워야|먹어\s*치워야|처리해야)/.test(String(raw || ''))) o.maxMinutes = 15;
      }
      if (intent === 'recommend' || intent === 'plan-make' || (intent === 'nav' && o.view === 'recipes')) {
        var tw = String(raw || '');
        var taste = /에어프라이어로/.test(tw) ? 'air' : /전자레인지로/.test(tw) ? 'micro' : /불 없이/.test(tw) ? 'nofire' : /(안\s*매운|안\s*맵|맵지\s*않|순한|애들|아이들?\s*(먹|이랑|도)|어린이)/.test(tw) ? 'mild' : /(매운|매콤|칼칼|얼큰)/.test(tw) ? 'spicy' : /(국물|뜨끈|따뜻한|시원한\s*국)/.test(tw) ? 'soup' :
          /(가벼운|가볍게|다이어트|담백|건강|살\s*안\s*찌)/.test(tw) ? 'light' : /(달달|달콤|단\s*거|디저트)/.test(tw) ? 'sweet' :
          /(고기\s*(요리|반찬|먹|땡|당)|고기가)/.test(tw) ? 'meat' : null;
        if (taste) o.taste = taste;
        if (taste === 'nofire' && o.without === '불') delete o.without;
      }
      return o;
    };
    if (!t) return out('unknown');
    var itemNames = (ctx.items || []).map(function (x) { return x.name; });
    var recipeNames = (ctx.recipes || []).map(function (x) { return x.name; });
    // 장보기 줄에 양까지 적혀 있으면('계란 한 판', '대파 2단') 이름만으로도 찾아요.
    var shopNames = (ctx.shopping || []).map(function (n) {
      return String(n).replace(/\s*[\d.]+\s*\S*$/, '').replace(/\s+(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*\S+$/, '').trim() || String(n);
    });
    // '김치냉장고 보여줘' → 그 냉장고로, '김치냉장고에 두부 넣어줘' → 두부를 그 냉장고에. 냉장고 이름이 재료 이름(김치)보다 먼저예요.
    var fridgeHit = null;
    if (ctx.fridges && ctx.fridges.length > 1) {
      fridgeHit = ctx.fridges.filter(function (f) { return f && String(f).length >= 2 && t.indexOf(f) >= 0; })
        .sort(function (a, b) { return b.length - a.length; })[0] || null;
      if (fridgeHit) {
        var fRest = t.split(fridgeHit).join(' ').replace(/^\s*(에서|에|으로|로|은|는|을|를|이|가)(?=\s|$)/, '').replace(/\s+/g, ' ').trim();
        if (/^((으로|로)\s*)?(보여\s*줘|보여|봐|볼래|열어\s*줘?|바꿔\s*줘?|가\s*줘|가자|보자|화면|뭐\s*있어\??)?\s*[.!?]?$/.test(fRest)) {
          return { intent: 'fridge-switch', text: raw, name: fridgeHit, order: null, all: false };
        }
        if (/(넣어|넣을|넣었|담아|뒀어|보관)/.test(fRest)) t = fRest; else fridgeHit = null;
      }
    }
    var presetNames = [];
    (ctx.presets || []).forEach(function (p) { presetNames.push(p.name); });
    // 지우거나 옮기는 말은 엄하게 들어요: 반찬·상품 이름 속의 재료를 지우지 않게.
    var strictT = /(먹었|먹음|마셨|마심|버렸|버려|버림|상했|썩었|썼|얼렸|얼려)/.test(t);
    var otherNames = !strictT ? null : (ctx.presets || []).reduce(function (acc, p) {
      return acc.concat([p.name].concat(p.aliases || []).filter(function (a) { return !itemNames.some(function (m) { return a !== m && a.indexOf(m) >= 0 && ((p.aliases || []).concat(p.name)).indexOf(m) >= 0; }) && itemNames.indexOf(a) < 0; }));
    }, []);
    var inItems = mentionedNames(t, itemNames, strictT, otherNames);
    // '콜라 마셨어'인데 냉장고엔 '탄산음료'로 들어 있으면 같은 재료로 봐요(다른 이름 → 기본 이름).
    if (!inItems.length && ctx.presets && /(마셨|마심|먹었|먹음|다\s*먹|있어|있나|있니|남았|버렸|버려|상했|얼려\s*(줘|주|둬|놔)|얼려$|냉동실로|해동|녹여)/.test(t)) {
      voiceItemsText(t).split(' ').forEach(function (w) {
        if (w.length < 2) return;
        var pr = ctx.presets.filter(function (p) { return (p.aliases || []).some(function (al) { return normalize(al) === normalize(w); }); })[0];
        if (!pr) return;
        itemNames.forEach(function (nm) { if (nm === pr.name && inItems.indexOf(nm) < 0) inItems.push(nm); });
      });
    }
    // '고기 얼려줘'처럼 이름 일부만 말해도 냉장고 재료를 찾아요.
    // '돼지고기랑 김치로 찌개 끓였어'인데 냉장고엔 '돼지고기 앞다리살'·'유기농 계란'으로 적혀 있으면 그 재료예요.
    itemNames.forEach(function (n) {
      if (inItems.indexOf(n) >= 0) return;
      var hit = spokenForms(n).slice(1).some(function (w) {
        return /^[가-힣]{2,}$/.test(w) && itemNames.indexOf(w) < 0 && !inItems.some(function (m) { return m.indexOf(w) >= 0; }) &&
          new RegExp('(^|\\s)' + w + '(은|는|이|가|을|를|도|랑|이랑|하고|와|과|로|으로)?(?=\\s|$)').test(t);
      });
      if (hit) inItems.push(n);
    });
    // '우유랑 두부 샀어' 다음의 '둘 다 내일까지야': 방금 말한 재료들이에요. 수가 안 맞으면 짐작하지 않고 되물어요.
    var both = !inItems.length && /^(둘|셋)\s*다\s+(?=\S)/.exec(t);
    var allTill = !inItems.length && !both && /^(전부|모두|다)\s*(다\s+)?(?=\S.*까지)/.exec(t);
    if (both || allTill) {
      var lastAll = (ctx.lastNames || []).filter(function (n) { return itemNames.indexOf(n) >= 0; });
      if (both ? lastAll.length === (both[1] === '둘' ? 2 : 3) : lastAll.length > 1) inItems = lastAll.slice();
      var bRest = t.slice((both || allTill)[0].length);
      if (inItems.length) t = inItems.join('랑 ') + ' ' + bRest;
      else if (both && /(까지|먹었|마셨|버렸|버려|상했|썼|얼려|냉동|냉장|옮겨|넣어)/.test(bRest)) return { intent: 'chat', kind: 'which', text: raw, example: '우유랑 두부 ' + bRest };
    }
    // '우유 두부 둘 다 먹었어'의 '둘'은 두부 2개가 아니라 두 재료 모두예요.
    if (inItems.length > 1) t = t.replace(/\s(둘|셋|넷)\s*(다|모두)\s/, ' 다 ');
    if (!inItems.length) {
      var words = voiceItemsText(t).split(' ').filter(function (w) { return w.length >= 2; });
      inItems = itemNames.filter(function (n) { return words.some(function (w) { return n.indexOf(w) >= 0 && !tailOnly(n, w); }); }).slice(0, 3);
    }
    // '귤 얼려줘'처럼 한 글자 재료는, 냉장고 이름에 낱말로 들어 있을 때만('유기농 귤') 찾아요('귤' ≠ '귤잼'은 아님).
    if (!inItems.length) {
      var ones = voiceItemsText(t).split(' ').map(function (w) { return w.replace(/(을|를|은|는|이|가|도|만)$/, function (j, x, i, all) { return all.length > 1 ? '' : j; }); })
        .filter(function (w) { return w.length === 1 && presetNames.indexOf(w) >= 0; });
      if (ones.length) inItems = itemNames.filter(function (n) { return String(n).split(/\s+/).some(function (x) { return ones.indexOf(x) >= 0; }); }).slice(0, 3);
    }
    // 말 듣기가 한 글자 잘못 들은 경우: '계랑' → 계란, '돼지고가' → 돼지고기 (냉장고에 있는 재료만)
    if (!inItems.length) {
      var fz = fuzzyNames(t, itemNames, (ctx.presets || []).reduce(function (acc, p) { return acc.concat([p.name], p.aliases || []); }, []).concat((ctx.recipes || []).map(function (r) { return r.name; })));
      inItems = fz.names; t = fz.text;
    }
    // 앞에서 말한 재료를 이어서: '계란 있어?' 다음에 '그거 다 먹었어', '두 개 먹었어'
    var usedLast = false;
    if (!inItems.length && ctx.lastNames && ctx.lastNames.length) {
      var rest = voiceItemsText(t).replace(/(그거|그것|그건|걔|이거|이것|저거|그|것)/g, '').replace(/([0-9]+|한|두|세|네|다섯|반)\s*(개|모|팩|병|봉지|마리|알|쪽)?/g, '').trim();
      if (!rest || /^(그거|그것|그건|걔|이거|이것|저거)/.test(t.trim())) {
        inItems = ctx.lastNames.filter(function (n) { return itemNames.indexOf(n) >= 0; }).slice(0, 3);
        usedLast = inItems.length > 0;
      }
    }
    // 다른 이름('콜라'·'햇반'·'바나나우유')도 재료 이름으로 알아들어요. 말한 이름 그대로 써요.
    var presetWords = [];
    (ctx.presets || []).forEach(function (p) { presetWords.push(p.name); (p.aliases || []).forEach(function (al) { if (String(al).length >= 2) presetWords.push(al); }); });
    var inPresets = mentionedNames(t, presetWords);
    // '냉동만두'·'냉장떡'처럼 이름에 든 냉동·냉장은 둘 곳으로 듣지 않아요
    var tLoc = inItems.concat(inPresets).filter(function (n) { return /(냉동|냉장)/.test(n); }).sort(function (x, y) { return y.length - x.length; }).reduce(function (s2, n) { return s2.split(n).join('□'); }, t);
    var hasCount = /([0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|공기|컵|알|덩이|판|줄|kg|킬로|g|그램)/.test(t);
    var inRecipes = mentionedNames(t, recipeNames);
    if (!inRecipes.length) {
      // '감자로 뭐 해먹지'의 '감자로'를 '감자전'으로 고쳐 듣지 않게: 말한 재료 이름으로 시작하는 요리는 오타 맞추기에서 빼요.
      var said = inItems.concat(inPresets);
      var fr = fuzzyNames(t, recipeNames.filter(function (n) { return !said.some(function (m) { return (m.length >= 2 || new RegExp('(^|\\s)' + m + '(와|과|랑|이랑|하고|,|\\s)').test(t)) && n.indexOf(m) === 0 && t.indexOf(n) < 0; }); }), (ctx.presets || []).reduce(function (acc, p) { return acc.concat([p.name], p.aliases || []); }, []));
      if (fr.names.length) { inRecipes = fr.names; t = fr.text; }
    }
    var inShop = mentionedNames(t, shopNames);
    if (!inShop.length) { var fs = fuzzyNames(t, shopNames); if (fs.names.length) { inShop = fs.names; t = fs.text; } }
    var amount = parseWon(t);
    // '원' 없이 '2만', '삼천'만 말하면, 그 뒤가 끝이거나 '썼어·들었어·짜리' 같을 때만 금액이에요('이천 쌀', '오만둥이'는 아님).
    // '송이만 썼어'의 '이만'은 돈이 아니에요: 수는 낱말 처음부터여야 해요.
    var hasWon = /원/.test(t) || (/(^|\s)[0-9영공일이삼사오육칠팔구십백천만]+\s*(만|천)\s*(썼|들|나갔|결제|냈|줬|짜리|어치|정도|$)/.test(t) && amount >= 1000);

    // '계란 10개 사서 삶았어': 산 걸 바로 쓴 거라 원래 있던 계란은 줄이지 않아요. '10개 사서 3개 먹었어'는 남은 7개만 넣어요.
    var known = inItems.length ? inItems : inPresets;
    var bu = !hasWon && !/[?？]|장보기|냉장고에|냉동실에/.test(t) && t.match(/^(.*\S)\s+(사서|사\s*와서|사다가|사\s*가지고)\s+(.*(먹었|마셨|썼|삶았|구웠|끓였|부쳤|볶았|튀겼|쪘|무쳤|데쳤|깨졌|깨뜨렸|버렸|쏟았)(어|다|음|네)?\s*[.!~]*)$/);
    var buName = bu && (known[0] || bu[1].replace(/\s*([0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*\S{1,2}$/, '').trim());
    if (bu && buName && buName.split(' ').length <= 2) {
      var CNT = /([0-9]+|하나|한|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|알|줄|판|장|조각)/;
      var bn = bu[1].match(CNT), un = bu[3].match(CNT);
      var num = function (m) { return /^[0-9]/.test(m[1]) ? Number(m[1]) : KO_NUM[m[1]]; };
      if (bn && un && bn[2] === un[2] && num(bn) > num(un)) return { intent: 'add', text: raw, lines: [buName + ' ' + (num(bn) - num(un)) + bn[2]], location: null };
      return { intent: 'chat', kind: 'used', text: raw, example: buName + ' 2개 샀어' };
    }
    // '계란 3개 삶아 줘'·'삶아 둘게'는 부탁·계획이라 넣지도 빼지도 않아요. '삶아 놨어'도 있던 재료면 새로 산 게 아니에요.
    var COOKED = '(삶아|구워|끓여|부쳐|볶아|튀겨|쪄|무쳐|데쳐|데워|졸여|조려|썰어|다듬어|갈아)';
    if (known.length && !inRecipes.length && !/(분|초|시간)(\s|만|동안|간|정도)/.test(t) && (new RegExp(COOKED + '\\s*(줘|주세요|줄래|둘게|놓을게|줄게|먹을게)(요)?\\s*[.!~]*$').test(t) ||
      (inItems.length && new RegExp(COOKED + '\\s*(놨|뒀|놓았|두었)(어|다|음|네)?(요)?\\s*[.!~]*$').test(t)))) return { intent: 'search', text: raw, names: known.slice() };
    // '양파도', '감자가'처럼 뒤에 붙은 조사는 아는 재료 이름일 때만 떼요('포도'는 그대로).
    var knownName = function (n) { return (ctx.presets || []).some(function (p) { return p.name === n; }) || (ctx.items || []).some(function (x) { return x.name === n; }); };
    var dropJosa = function (line) {
      return String(line).replace(/^(\S+?)(도|가|이|는|은|랑|이랑)(?=\s|$)/, function (m, base) { return knownName(base) ? base : m; });
    };
    var namesFor = function () {
      var list = voiceItemsText(t);
      var lines = list ? spokenToList(list, ctx.presets || [], ctx.nonFood || []) : null;
      var out = lines ? lines.split('\n').filter(Boolean).map(dropJosa) : list ? list.split(' ').filter(function (w) { return w.length >= 1 && !/^[0-9]+$/.test(w); }) : [];
      // '세제 휴지'처럼 낱말마다 생활용품 이름이면 하나씩
      out = out.reduce(function (acc, l) { var w = l.split(' '); return acc.concat(w.length > 1 && w.every(function (z) { return (ctx.nonFood || []).indexOf(z) >= 0; }) ? w : [l]); }, []);
      // 말에 그대로 나온 재료 이름이 깎였으면('또띠아'→'띠아', '냉동만두가'→'만두가') 낱말마다 원래 이름으로 돌려놔요
      return out.map(function (line) {
        return line.split(' ').map(function (l) {
          if (!/[가-힣]/.test(l)) return l;
          var stem = l.replace(/(이|가|을|를|은|는|도|만)$/, '');
          var full = inPresets.filter(function (n) { return n !== l && t.indexOf(n) >= 0 && (n === stem || (l.length >= 2 && n.length > l.length && n.slice(-l.length) === l) || (stem.length >= 2 && n.length > stem.length && n.slice(-stem.length) === stem)); })
            .sort(function (x, y) { return y.length - x.length; })[0];
          return full || l;
        }).join(' ');
      });
    };

    // 0) 내가 가르친 말
    var key = voiceKey(t, inItems.concat(inRecipes, inShop, mentionedNames(t, presetNames)));
    var learned = ctx.learned || {};
    var lk = Object.keys(learned).filter(function (k) { return k && (k === key || (k.length >= 2 && key.indexOf(k) >= 0)); })
      .sort(function (a, b) { return b.length - a.length; })[0];
    if (lk) {
      var li = learned[lk];
      return buildIntent(li, true);
    }
    var asked = ctx.today ? periodAsk(t, ctx.today) : null;
    if (asked) return Object.assign({ text: raw }, asked);
    return guardIntent(buildIntent(detect(), false));

    // 바꾸는 말이라도 '~지 마'면 아무것도 안 하고, '~할까?', '~해야 돼?'처럼 물으면 먼저 물어봐요.
    function guardIntent(r) {
      if (!r || r.intent === 'chat' || r.intent === 'help') return r;
      if (!/잊지\s*(마|말아)/.test(t) && /(지|하지|치우지)\s*(마|말아|말고)(요|세요|줘|라)?\s*[.!~]*$/.test(t) || /(안\s*해도|않아도)\s*(돼|되)(요)?\s*[.!~]*$/.test(t)) {
        return { intent: 'chat', kind: 'nevermind', text: raw };
      }
      // 기한·개수: '우유 기한 내일까지 맞아' → 지금 기한 알려 주기, '내일까지일걸'·'인 것 같아'·'3개 남았을걸' → 먼저 물어보기('내일까지래'는 적힌 대로 바꿔요)
      if (r.intent === 'expiry' || r.intent === 'qty-set' || r.intent === 'rename') {
        if (/맞(아|지|나|니|죠)\s*[?？]?\s*$/.test(t)) return { intent: 'search', text: raw, names: r.names || [] };
        if (/(일걸|을걸|ㄹ걸|(것|거)\s*같아|나\s*봐)\s*[.!~]*$/.test(t)) return { intent: 'confirm', text: raw, cmd: r };
      }
      // 가계부: '배달 만 원 썼나'·'쓴 것 같아'·'안 썼어'·'치킨 2만원이래' 같은 말은 바로 적지 않아요.
      if (r.intent === 'spend' || r.intent === 'budget') {
        if (/뻔\s*(했|하다)|(^|\s)안\s*썼|쓴\s*(거|게)\s*아니|(쓰|하)면\s*안\s*(돼|되)|쓰지\s*(마|말)/.test(t)) return { intent: 'chat', kind: 'nevermind', text: raw };
        if (r.intent === 'spend' && /(누가|누구|언제)\s*(다\s*)?(썼|샀|시켰)/.test(t)) return { intent: 'spend-ask', text: raw, period: 'month', left: false };
        if (r.intent === 'budget' && /(넘었|남았|쓰나|썼나|얼마나)/.test(t)) return { intent: 'spend-ask', text: raw, period: 'month', left: /남았/.test(t) };
        if (/(나|니|냐|까|까요|던가|더라)\s*[?？]?\s*$|[?？]\s*$|(써도|해도|사도)\s*(돼|되|될까)|(이면|면)\s*(될까|돼|되나|괜찮|비싸|싸)|(나\s*봐|(것|거)\s*같아|을걸)\s*[.!~]*$|(이래|래|대|래요|대요)\s*[.!~]*$|(할|쓸|시킬)\s*거야|시키면/.test(t)) return { intent: 'confirm', text: raw, cmd: r };
      }
      // 식단: '내일 저녁 김치찌개 할까'·'넣었나'·'싫어'·'누가 넣었어'·'비었나'처럼 묻거나 아니라는 말이면 식단을 바꾸지 않아요.
      var planWhat = function () {
        var pm = t.match(/^(.*?(아침|점심|저녁|야식|간식))/);
        var w = pm ? parseVoiceCommand(pm[1] + ' 뭐야', ctx) : null;
        return w && w.intent === 'plan-what' ? Object.assign({}, w, { text: raw }) : { intent: 'plan-week', text: raw };
      };
      // '김치찌개 말고 된장찌개로 해 줘' → 뒤에 말한 요리로
      if (r.intent === 'plan-set' && /\S+\s*(은|는)?\s*말고\s+\S+/.test(t) && !/말고\s*[.!~]*$/.test(t)) {
        var sw = parseVoiceCommand(raw.replace(/\S+\s*(은|는)?\s*말고\s+/, ''), ctx);
        if (sw && sw.intent === 'plan-set' && sw.recipeId) return Object.assign({}, sw, { text: raw });
      }
      if (/^(plan-set|plan-free|plan-swap|cook|recommend|search)$/.test(r.intent) && /(아침|점심|저녁|야식|간식)/.test(t) && (r.intent !== 'search' || (ctx.recipes || []).some(function (rc) { return t.indexOf(rc.name) >= 0; }))) {
        if (/(누가|누구)\s*(넣|정했|바꿨)|(비었|비어\s*있)(나|니|어)?\s*[?？]?\s*$|뭐였(지|더라|어)?\s*[?？]?\s*$|(넣었|정했|했)(나|던가|니)\s*[?？]?\s*$|정했던가/.test(t)) return planWhat();
        if (r.intent !== 'recommend') {
          if (/뻔\s*(했|하다)|(싫어|싫다|싫은데|별로야|별로|말고)\s*[.!~]*$/.test(t)) return { intent: 'chat', kind: 'nevermind', text: raw };
          if (/(나\s*봐|던\s*(것|거)\s*같|(것|거)\s*같아|을걸)\s*[.!~]*$/.test(t)) return { intent: 'confirm', text: raw, cmd: r };
          if (/(까|까요|나|니|냐)\s*[?？]?\s*$|[?？]\s*$|(해도|넣어도|먹어도)\s*(돼|되|될까|되나)/.test(t)) return { intent: 'confirm', text: raw, cmd: r };
        }
      }
      var bigClear = /^(shop-clear|shop-done-all|plan-clear|plan-empty|waste-expired)$/.test(r.intent) || (r.intent === 'timer' && r.op === 'cancel');
      if (bigClear) {
        // '장보기 지워졌어'·'식단 왜 지워졌어'·'사라졌어' → 시키는 말이 아니에요.
        // 타이머가 '꺼졌어'면 지금 남은 타이머가 있는지 알려 주고, 목록·식단이면 되돌리는 방법을 알려 줘요.
        if (r.intent === 'timer' && /(꺼졌|사라졌|없어졌|지워졌)/.test(t)) return { intent: 'timer', text: raw, op: 'ask' };
        if (/(지워졌|없어졌|사라졌|날아갔|비워졌|꺼졌)/.test(t)) return { intent: 'chat', kind: 'lost', text: raw };
        // '지우면 안 돼' → 그대로 두기
        if (/(지우|비우|끄|없애)면\s*안\s*(돼|되)/.test(t)) return { intent: 'chat', kind: 'nevermind', text: raw };
        // '지우는 법'·'어떻게 지워'·'지우면 어떻게 돼' → 방법만 알려 주기
        if (/(지우|비우|끄|없애)는\s*(법|방법)|어떻게\s*(다\s*)?(지워|비워|꺼|없애|지우)|(지우|비우)면\s*어떻게/.test(t)) {
          var ex = { 'shop-clear': '장보기 다 지워 줘', 'shop-done-all': '장보기 다 샀어', 'plan-clear': '식단 다 지워 줘', 'plan-empty': '식단 다 지워 줘', 'waste-expired': '기한 지난 거 다 버려 줘', 'timer': '타이머 꺼 줘' }[r.intent];
          return { intent: 'chat', kind: 'howto', example: ex, text: raw };
        }
        // '지울 수 있어'·'정리해야 되는데' → 먼저 물어보기
        if (/(지울|비울|끌|없앨)\s*수\s*(있|없)|(정리|지워|비워)\s*(해)?야\s*(되|하)는데|(정리|지워|비워)\s*(해)?야\s*(겠|지)/.test(t)) return { intent: 'confirm', text: raw, cmd: r };
      }
      var change = /^(shop-clear|shop-remove|shop-done-all|shop-done|waste|waste-expired|eat|item-remove|freeze|move|plan-empty|plan-clear|cook|undo|add|shop-add|qty-set|rename|expiry)$/.test(r.intent) || (r.intent === 'timer' && r.op === 'cancel');
      if (!change) return r;
      var strongQ = /\?\s*$/.test(raw) || /까(요)?\s*$/.test(t) || /(었|았|했|였|됐|는|었는|했는)(나|니|냐)(요)?\s*$/.test(t);
      var weakQ = /(야|도)\s*(돼|되|될까|되나|하나|할까)(요)?\s*$/.test(t);
      // '썼나'·'샀니'처럼 받침 ㅆ으로 끝난 말 + 나/니/냐도 묻는 말이에요.
      var qm2 = t.match(/([가-힣])(나|니|냐)(요)?\s*$/);
      if (qm2 && (qm2[1].charCodeAt(0) - 0xAC00) % 28 === 20) strongQ = true;
      if (r.intent === 'add') {
        // '양파 누가 샀어' → 묻는 말이에요, 냉장고에 넣지 않아요.
        if (/(누가|누구)\s*(샀|사\s*왔|넣었)/.test(t)) return { intent: 'search', text: raw, names: (r.lines || []).map(function (l) { return typeof l === 'string' ? l.replace(/\s*(누가|누구|안\s*담았).*$/, '') : l.name; }).filter(Boolean) };
        // '두부 국에 넣을 거야' → 요리할 계획이에요, 냉장고에 새로 넣지 않아요.
        if (/(국|찌개|탕|볶음|샐러드|요리|반찬|김밥|라면|전|무침|조림)에\s*(넣을|쓸)\s*(거|예정|게|래)/.test(t)) return { intent: 'search', text: raw, names: (r.lines || []).map(function (l) { return typeof l === 'string' ? l.replace(/\s*\S*(국|찌개|탕|볶음|샐러드|요리|반찬|김밥|라면|전|무침|조림)에\s.*$/, '') : l.name; }).filter(Boolean) };
        // '두부 동생 줬어'(냉장고에 없는 재료) → '두부 동생'을 새로 넣지 않아요.
        if (/(한테|에게|께)\s*(나눠\s*)?(줬|주었|드렸)|\s(동생|친구|이웃|옆집|아이|애들|조카)\s+(나눠\s*)?(줬|주었|드렸)|선물했/.test(t) && !/(이|가|께서)\s/.test(t) && !/보내/.test(t)) return { intent: 'search', text: raw, names: (r.lines || []).map(function (l) { return typeof l === 'string' ? l.split(/\s+/)[0] : l.name; }).filter(Boolean) };
        // '양파 샀어야 했는데' → 못 샀다는 아쉬움이에요 → 장보기에 담을지 먼저 물어봐요.
        if (/(샀|사\s*왔|사\s*놨|사\s*뒀)어야\s*(했|하)(는데|던|지|어)?/.test(t)) { var rn = (r.lines || []).map(function (l) { return typeof l === 'string' ? l.replace(/\s*((샀|사\s*왔|사\s*놨|사\s*뒀)어야|(했|하)(는데|던|지|어)?$).*$/, '') : l.name; }).filter(Boolean); return { intent: 'confirm', text: raw, cmd: { intent: 'shop-add', text: raw, names: rn } }; }
        // '양파 안 담았어' → 장보기에 빠뜨렸다는 말일 수 있어요 → 장보기에 담을지 먼저 물어봐요.
        if (/(^|\s)안\s*담았/.test(t)) { var an = (r.lines || []).map(function (l) { return typeof l === 'string' ? l.replace(/\s*(누가|누구|안\s*담았).*$/, '') : l.name; }).filter(Boolean); return { intent: 'confirm', text: raw, cmd: { intent: 'shop-add', text: raw, names: an } }; }
      }
      // '양파 사야 하나'·'사야 되나' → 담을지 먼저 물어봐요('사야 돼'는 바로 담아요).
      if (r.intent === 'shop-add' && /(야|어)\s*(하나|되나|할까|될까)(요)?\s*$/.test(t)) return { intent: 'confirm', text: raw, cmd: r };
      if (/^(eat|waste|freeze|move)$/.test(r.intent)) {
        // '식당에서 두부 먹었어'·'회사에서'·'친구 집에서'·'꿈에서' → 집 냉장고 걸 먹은 게 아니에요.
        if (r.intent === 'eat' && /(식당|회사|학교|밖|친구\s*(네|집)|친구네|편의점|카페|꿈|급식|구내식당|뷔페|본가|시댁|처가|할머니\s*(댁|집))\s*(에서|에)\s/.test(t)) { var on = (r.names || [])[0]; return { intent: 'chat', kind: 'outside', text: raw, example: (on || '두부') + ' 먹었어' }; }
        // '두부 먹었어야 했는데'·'버릴걸'·'다 먹었으면 좋겠다' → 아쉬움·바람이에요, 바꾸지 말고 지금 있는 걸 알려 줘요.
        if (/(었|았|렸|썼|셨)어야\s*(했|하)|(버릴|먹을|얼릴|쓸)걸\s*[.!~]*$|(었|았|렸)으면\s*좋겠|(었|았|렸|썼|셨)(으면|다면)\s*[.!~?？]*$|(을|릴|일|쓸|먹을|버릴|얼릴)\s*예정/.test(t)) return { intent: 'search', text: raw, names: r.names || [] };
        // '두부 버릴 뻔했어' → 버리지 않았어요, 그대로 둬요.
        if (/뻔\s*(했|하다|함)/.test(t)) return { intent: 'chat', kind: 'nevermind', text: raw };
        // '두부 안 상했어'·'안 얼렸어'·'다 먹진 않았어' → 바꾸지 말고 지금 있는 걸 알려 줘요.
        if (/(^|\s)안\s*(얼렸|상했|옮겼|버렸|먹었|썼|마셨)|(먹|버리|쓰|얼리|마시)(진|지는)\s*않|(먹|버리|쓰|얼리|마시)지\s*않았/.test(t)) return { intent: 'search', text: raw, names: r.names || [] };
      }
      if (/^(freeze|move)$/.test(r.intent)) {
        // '두부 어떻게 얼려' → 얼리는 법 알려 주기, '얼려 놓을걸'(아쉬워하는 말) → 그대로
        if (/어떻게\s*(얼려|얼리|보관|둬|해동)/.test(t)) return { intent: 'item-ask', ask: 'freeze', text: raw, names: r.names || [] };
        if (/(놓을걸|둘걸|놔둘걸|할걸)\s*[.!~]*$/.test(t)) return { intent: 'search', text: raw, names: r.names || [] };
      }
      // '이거 샀어'·'먹을 거 샀어'·'작은 거 샀어'·'그거 사야 돼' → '이거'·'거'라는 재료를 만들지 말고 어떤 재료인지 물어봐요.
      if (r.intent === 'add' || r.intent === 'shop-add') {
        var PH = /^((아침|점심|저녁|밤|내일|오늘|이따|주말)(에|때)?\s+)?((먹을|마실|쓸)\s*)?(이거|그거|저거|이것|그것|저것|요거|거|것|걸|뭐|뭘|무언가|뭔가|작은|큰|마실|먹을|이것저것|여러\s*개|몇\s*개|좀|다|전부)$/;
        var key = r.intent === 'add' ? 'lines' : 'names';
        var arr = (r[key] || []).map(function (l) { return typeof l === 'string' ? l : (l && l.name) || ''; });
        if (arr.length && arr.some(function (n) { return PH.test(n.trim()); })) {
          var keep = (r[key] || []).filter(function (l, i) { return !PH.test(arr[i].trim()); });
          if (!keep.length) return { intent: 'chat', kind: 'which', text: raw, example: r.intent === 'add' ? '두부 샀어' : '두부 장보기에 담아 줘' };
          var o = {}; o[key] = keep; r = Object.assign({}, r, o);
        }
      }
      // '냉장고에 있는 거 다 버려' → 이름이 '있는 거 다 버려'가 되지 않게: 어떤 재료인지 물어보기
      if (/^(eat|waste|freeze|move)$/.test(r.intent) && (r.names || []).some(function (n) { return /(있는|남은)\s*(거|것)/.test(n); })) {
        r = Object.assign({}, r, { names: (r.names || []).filter(function (n) { return !/(있는|남은)\s*(거|것)/.test(n); }) });
      }
      if (/^(eat|waste|freeze|move)$/.test(r.intent)) {
        // '두부 언제 먹었지'·'누가 먹었어'·'먹었는지 모르겠어' → 지우지 말고 지금 있는 걸 알려 줘요.
        if (/(언제|누가|누구|어디서)\s*(다\s*)?(먹|썼|쓰|마셨|버렸|얼렸|옮겼|넣었)|(먹었|썼|마셨|버렸|얼렸|옮겼)는지\s*(모르|기억|헷갈)/.test(t)) return { intent: 'search', text: raw, names: r.names || [] };
        // '먹었나 봐'·'먹었던 것 같아'·'먹었을걸' → 확실하지 않으니 먼저 물어봐요.
        if (/(나\s*봐|던\s*(것|거)\s*같|(은|을|ㄴ)?\s*(것|거)\s*같아|을걸|았을걸|었을걸|을\s*거야)\s*[.!~]*$/.test(t)) return { intent: 'confirm', text: raw, cmd: r };
      }
      // '콩나물 안 사도 돼'는 묻는 말이 아니라 빼라는 말이에요.
      if (r.intent === 'shop-remove' && /안\s*사도\s*(돼|되)/.test(t) && !strongQ) return r;
      if (strongQ || (weakQ && !/^(add|shop-add)$/.test(r.intent))) return { intent: 'confirm', text: raw, cmd: r };
      return r;
    }

    function detect() {
      if (inRecipes.length && cookSkip(t, ctx)) return 'cook';
      if (inRecipes.length && /(만들|해\s*먹을|끓일|할)\s*수\s*있/.test(t) && !/(으로|로)\s/.test(t)) return 'recipe-can';
      // '고기 없는 요리'·'두부 안 들어간 요리 추천' → 그 재료를 뺀 추천
      if (!inRecipes.length && WITHOUT_RE.test(t) && (/^(고기|육류)/.test(t) || inPresets.concat(inItems).some(function (n) { return t.indexOf(n) === 0; }))) return 'recommend';
      // 마트에서 '대파 장바구니에 담았어' → 장보기에서 체크('대파 장바구니에'라는 재료로 넣던 것)
      // '양파 잘못 담았어'(장보기에 있는 것) → 장보기에서 빼기
      if (inShop.length && !inItems.length && /잘못\s*(담았|넣었|담음|넣음)/.test(t) && !/[?？]/.test(t)) return 'shop-remove';
      // '이번 주에 계란 몇 개 먹었어'·'몇 개 썼어'는 묻는 말이에요 → 지우지 말고 지금 몇 개 있는지 알려 줘요.
      if (inItems.length && /몇\s*(개|번|봉지?|모|팩|병|알|캔|그램|g)?\s*(이나|나|를|씩)?\s*(먹었|썼|마셨|사용했)/.test(t)) return 'search';
      // '계란 1개 남기고 다 먹었어' → 그만큼 남은 걸로 바꾸기
      if (inItems.length === 1 && /(\d+|한|두|세|네|하나|둘|셋|넷)\s*(개|모|봉지?|팩|병|알|캔|g|그램)?\s*(만\s*)?(남기고|빼고)\s*(다|전부|나머지)?\s*(먹었|썼|마셨|버렸)/.test(t)) return 'qty-set';
      var elsewhere = /(장보기|장바구니|카트|쇼핑|레시피|식단|가계부|예산|타이머|[0-9만천]\s*원)/.test(t), exp0 = /(기한|유통|소비\s*기한|날짜|\d\s*일)/.test(t);
      // '계란 2개 빼 줘'·'수량 하나 줄여 줘'·'하나 늘려 줘' → 그만큼만 빼거나 더하기
      if (inItems.length === 1 && !elsewhere && !exp0 && !/잘못/.test(t) && voicePart(t) && /(빼|줄여|줄이|늘려|늘리|올려)\s*(줘|주세요|줄래|봐|기)?\s*[.!~]*$/.test(t)) return 'qty-adj';
      // '계란 5개랑 감자 2개 남았어'·'3개씩 남았어' → 재료마다
      if (inItems.length && !elsewhere && !exp0 && /(남았어|남음|남았다|남았네|남아\s*있어)\s*[.!~]*$/.test(t) && !/(얼마|몇|먹|썼|버렸)/.test(t) && inItems.length > 1 && remainOf(inItems, t).length > 1) return 'qty-each';
      // '두부 기한 없애 줘'
      if (inItems.length && /기한\s*(을|은|좀)?\s*(없애|지워|삭제|빼)\s*(줘|주세요|줄래)?\s*[.!~]*$/.test(t)) return 'expiry';
      if (!inItems.length && !inShop.length && /^(아까|방금)\s*(그거|그것|그건|한\s*말|말한\s*거)\s*(좀\s*)?(취소|되돌려|되돌리|물러|없던)/.test(t)) return 'undo';
      if (inShop.length && /(장바구니|카트)\s*에\s*(담았|넣었|담음|넣음)/.test(t) && !/[?？]/.test(t)) return 'shop-done';
      // '대파 샀는데 모레까지야'·'양파 사 왔어 유통기한 3일' → 넣기(기한 말을 묻는 말로 듣던 것)
      if ((inPresets.length || inItems.length) && /(샀|사\s*왔|사왔|사\s*옴)/.test(t) && /(까지|기한|(일주일|하루|이틀|사흘|열흘|보름|한\s*달|[0-9]+\s*일)\s*(정도\s*)?(가(\s|$)|간대|간다))/.test(t) && !/[?？]|(언제|몇|얼마|뭐|어디|버렸|먹었|썼|장보기|레시피)/.test(t)) return 'add';
      // '대파 냉동으로 바꿔줘'·'두부 냉장실로 바꿔' → 보관 장소 바꾸기(새 재료 '대파 으로 바꿔'로 넣던 것)
      if (inItems.length && /(냉동|냉장|실온|상온)(실|고)?\s*(으로|로)\s*(바꿔|바꿨|바꾸|바꿀|돌려|변경)/.test(tLoc)) return /냉동/.test(tLoc) ? 'freeze' : 'move';
      // '대파 아직 있지?'·'두부 남아 있던가' → 찾기(묻는 말인데 끝말을 못 알아듣던 것)
      if ((inItems.length || inPresets.length) && /(있지|있던가|있었나|있었지|남아\s*있지|남았지|있을걸|있을\s*거야)\s*[?？]?\s*$/.test(t) && !/(샀|사\s*왔|넣|먹었|버렸|얼려|해\s*먹|만들)/.test(t)) return 'search';
      // '대파 써야 하는데 뭐 만들까'·'감자 활용 레시피'·'고구마 들어가는 요리 알려줘' → 그 재료로 만들 요리(타이머·화면 옮기기로 새지 않게)
      if ((inItems.length || inPresets.length) && !inRecipes.length && ((/(써야|먹어야|해치워야)\s*(하는데|해|돼|되는데|겠는데)/.test(t) && /(뭐|만들|해\s*먹|요리|추천)/.test(t)) || /(활용|이용한|들어간|들어가는|넣은|넣는)\s*(레시피|요리|메뉴|음식|반찬)/.test(t)) && !/(얼마|몇|언제|기한|장보기|샀|버렸|타이머)/.test(t)) return 'recommend-with';
      // '대파 냉동실에서 꺼내 둬'·'우유 냉장고에서 꺼내 놔' → 자리 옮기기('꺼내'를 새 재료 이름으로 넣지 않게)
      if (inItems.length && /(냉동실?|냉동고|냉장실?|냉장고|실온|베란다|찬장)\s*에서\s*(꺼내|꺼냈)/.test(t) && !/(샀|사\s*왔|먹|버렸|버려|[?？])/.test(t)) return 'move';
      // '대파 다 써버렸어'의 '버렸'은 버리기가 아니에요. '대파 찌개에 넣었어'·'브로콜리 요리에 썼어'는 넣기가 아니라 썼다는 말(냉장고에 있을 때)
      if (inItems.length && /(써|먹어|마셔|해\s*먹어)\s*버렸/.test(t) && !/[?？]|(곰팡|상해|썩|쉬어)/.test(t)) return 'eat';
      if (inItems.length && /(찌개|국|볶음밥|볶음|요리|반찬|라면|카레|찜|샐러드|김밥|비빔밥|탕|전골|파스타|국수|떡볶이|부침개|밥)\s*에(\s|$)/.test(t) && /(넣었|넣어\s*(먹었|버렸)|썼|써\s*버렸|넣어\s*썼)/.test(t) && !/(샀|사\s*왔|냉장고|냉동실|냉장실|실온|[?？])/.test(t)) return 'eat';
      // '장보기로 가'·'식단 탭 열어줘' → 화면 옮기기('장보기로'를 살 재료로 잘못 넣지 않게)
      if (/^(냉장고|식단|파먹기|레시피|장보기|기록|가계부|통계)\s*(탭|화면)?\s*(으로|로)?\s*(가|가줘|가자|가기|이동|이동해|이동해줘|넘어가|열어|열어줘|보여줘|켜줘)\s*[.!]?$/.test(t)) { var vw = VIEW_WORDS.filter(function (v) { return v[1].test(t); })[0]; if (vw) return 'nav:' + vw[0]; }
      // '쇼핑 목록 보고 싶어'·'장보기 어디 있어'·'장보기 켜 줘'·'살 거 목록' → 화면 열기(목록에 '볼래'·'어디'가 담기던 것)
      if (/^(냉장고|식단표?|파먹기|레시피|장\s*보기|쇼핑|살\s*거|기록|가계부|통계)\s*(목록|리스트)?\s*(탭|화면|페이지)?\s*(으로|로|에)?\s*(가|가\s*줘|가자|가기|이동|이동해|이동해\s*줘|넘어가|넘어가\s*줘|열어|열어\s*(줘|주세요)|보여\s*(줘|주세요)|좀\s*보여\s*줘|켜|켜\s*줘|볼래|보고\s*싶어|어디\s*(있어|야)|봐\s*봐|띄워\s*줘)?\s*[.!?？]*$/.test(t) && !/^(쇼핑|살\s*거)\s*$/.test(t)) { var vw2 = VIEW_WORDS.filter(function (v) { return v[1].test(t); })[0]; if (vw2) return 'nav:' + vw2[0]; }
      // '임박 기준 5일로'·'곧 끝나요 3일로 해줘' → 임박 기준 바꾸기
      if (/(임박\s*기준|곧\s*끝나요\s*기준|임박\s*날짜|임박\s*며칠)/.test(t) && /([1-7]|하루|이틀|사흘|나흘|닷새|엿새|이레)\s*일?\s*(로|으로|전)?/.test(t)) return 'soon-set';
      // '내일 식단 빼줘'·'오늘 저녁 메뉴 빼'처럼 식단을 빼 달라고 하면 그 끼니를 비워요(재료 장보기 빼기와 헷갈리지 않게 '식단·메뉴'가 있을 때만).
      if (/(식단|메뉴)\s*(은|는|을|를)?\s*(빼|빼줘|빼\s*줘|빼\s*주세요)/.test(t) && !/[?？]/.test(t)) return 'plan-empty';
      // '내일 아침 없어'·'토요일 점심은 패스': 그 끼니를 비워요(장보기에 '아침'이 들어가지 않게)
      if (/^(오늘|내일|모레|글피|(이번\s*주|다음\s*주|담\s*주)?\s*[월화수목금토일]\s*요일)\s*(아침|점심|저녁)\s*(은|는)?\s*(없어|없음|없어요|패스|생략|안\s*해|안\s*할래)\s*[.!]?$/.test(t)) return 'plan-empty';
      // '지난달 식비'·'이번 주 지출'처럼 기간 + 식비만 말하면 얼마 썼는지 알려 줘요(화면만 옮기지 않고).
      if (/^(지난\s*달|저번\s*달|이번\s*달|이번\s*주|지난\s*주|어제|오늘)\s*(식비|지출|장보기\s*비용|쓴\s*돈)\s*(은|는)?\s*[?？]?$/.test(t)) return 'spend-ask';
      // '두부 냉장고에서 꺼냈어'인데 목록에 두부가 없으면 새로 넣지 않고 없다고 알려 줘요.
      if (!inItems.length && inPresets.length && /(꺼냈|꺼내\s*(놨|뒀))/.test(t) && !/(먹|넣|샀|사\s*왔|마셨|[?？])/.test(t)) return 'move';
      // '떡볶이 시켰어'처럼 요리 이름(재료 이름이기도 한)만 말하고 시켰으면 배달로 봐요.
      if (inRecipes.length && !inItems.length && !(parseWon(t) > 0) && /^[가-힣]{2,8}\s*(을|를)?\s*(시켰어|시켰다|시켰지|주문했어)\s*[.!~]*$/.test(t) && t.indexOf(inRecipes[0]) === 0) return 'eat-out';
      if (inRecipes.length && !inItems.length && amount && hasWon && /(시켰|시켜\s*먹|배달)/.test(t) && t.indexOf(inRecipes[0]) === 0 && !/(지워|삭제|취소|빼)/.test(t)) return 'spend';
      // '어제 쓴 거 취소'·'오늘 쓴 거 지워줘' → 금액 없이 그날 마지막 지출 빼기('방금'은 spend-undo)
      if (!amount && /(어제|그제|그저께|오늘)/.test(t) && /(쓴\s*(거|것|돈)|지출|가계부에?\s*적은\s*(거|것))/.test(t) && /(지워|삭제|빼\s*줘|취소|잘못)/.test(t) && !/(장보기|냉장고)/.test(t)) return 'spend-remove';
      // '콩나물 안 사도 돼'·'양파 필요 없어' → 장보기에서 빼기('이미 있어'는 묻는 말일 수도 있어 찾기로 둬요)
      if (inShop.length && !/[?？]|(사야\s*돼|살까|있나|있어\?)/.test(t) && (/(안\s*사도\s*(돼|되|된다)|안\s*살래|안\s*사기로|사지\s*말자|필요\s*없어|필요\s*없다)/.test(t))) return 'shop-remove';
      // '안 매운 거 뭐 있어'·'애들 먹을 거 추천' → 안 매운 요리 추천
      if (!inItems.length && /(안\s*매운|맵지\s*않은|순한|애들\s*(먹을|먹기|이랑)|아이\s*(먹을|반찬))\s*(거|것|요리|음식|반찬|메뉴)?/.test(t) && !/(샀|넣|버렸|먹었|식단|짜\s*줘|일주일)/.test(t)) return 'recommend';
      // '뜯은 거 뭐 있어'·'개봉한 재료' → 뜯어 둔 재료 목록
      if (/(뜯은|뜯어\s*둔|개봉한|개봉된|따\s*놓은|딴)\s*(거|것|게|재료|건)/.test(t) && !/(먹었|버렸|다\s*썼)/.test(t)) return 'opened-list';
      // '우유 뜯었어'·'김치 개봉했어'·'참치캔 땄어' → 뜯은 날 적고, 빨리 상하는 건 기한 당기기
      if (inItems.length && /(뜯었|개봉했|개봉함|땄어|땄다|뚜껑\s*(열었|땄))/.test(t) && !/[?？]|(뜯을까|해도|돼\s*$)/.test(t)) return 'opened';
      // 냉장고에 없는 재료를 '두부 냉동실로 옮겨줘'·'얼려줘'라고 하면 '두부 옮겨'를 새로 넣지 않고 없다고 알려 줘요.
      if (!inItems.length && inPresets.length && !/(샀|사서|사\s*왔|사다|새로|추가|[?？]|까\s*$|돼\s*$|장보기|목록)/.test(t)) {
        if (/(냉동실?|냉동고)\s*(으로|로|에)?\s*(옮겨|옮겼|옮길|옮기)/.test(t) || /얼려\s*(줘|주세요|줄래|라)?(요)?[\s.!]*$/.test(t)) return 'freeze';
        if (/(냉장실?|냉장고|실온|상온|베란다)\s*(으로|로|에)?\s*(옮겨|옮겼|옮길|옮기)/.test(t)) return 'move';
      }
      // '대파 냉동했어'·'고기 냉동시켰어'(주문 아님) → 있는 건 냉동실로 옮기고, 없는 건 냉동실에 넣기
      if (/(냉동\s*(했|시켰|해\s*뒀|해\s*놨)|얼렸|얼려\s*(뒀|놨))/.test(t) && !/[?？]|(할까|해도|었나|었던가|나\s*$|던가\s*$)/.test(t)) { if (inItems.length) return 'freeze'; if (inPresets.length || /^[가-힣a-zA-Z]{2,10}\s+냉동/.test(t)) return 'add'; }
      // '우유 2500원이었어'·'계란 한 판에 6900원 줬어' → 냉장고에 있는 재료면 그 값으로 적기(가계부가 아니라 가격)
      if (inItems.length === 1 && hasWon && /원\s*(이었어|였어|이더라|하더라|이야|짜리였어)/.test(t) && !/(썼|나갔|결제|장\s*봤|가계부)/.test(t)) return 'price-set';
      // '계란 얼마 남았어'(돈 아님) → 몇 개 남았는지, '계란 상온에 둬도 돼' → 보관법, '우유 몇 번 샀어' → 산 기록
      if (inItems.length && /얼마\s*남았/.test(t) && !/원/.test(t)) return 'search';
      if ((inItems.length || inPresets.length) && /(상온|실온|밖|냉장고|냉장실|베란다)에\s*(둬도|놔도|두어도|보관해도)/.test(t)) return 'item-ask';
      if ((inItems.length || inPresets.length) && /몇\s*번\s*(샀|사)/.test(t)) return 'price-ask';
      // '제일 급한 거 뭐야'·'제일 오래된 거'·'뭐부터 먹어야 해' → 기한 급한 순
      if (/^(마트|시장|장)\s*(에서|가서|볼\s*때)?\s*살\s*(거|것|게)\s*(뭐야?|뭐\s*있어|알려\s*줘)?\s*\??$/.test(t)) return 'list-ask:shopping';
      // '요거트 샀어 유통기한 다음 주 월요일'·'두부 넣어 기한 토요일': 기한을 같이 말하며 넣기
      if (/(샀어|샀다|샀음|사\s*왔|넣어|넣었|넣을게)/.test(t) && /(유통\s*기한|소비\s*기한|기한|까지)/.test(t) && ctx.today && parseSpokenDate(t, ctx.today) && !/[?？]|(언제|바꿔|고쳐|며칠)/.test(t)) return 'add';
      // '급한 거 뭐야'·'이번 주에 끝나는 거'·'얼마 안 남은 재료'·'상하기 전에 먹을 거' → 기한 알림
      if (!inItems.length && !/(원|돈|예산|식비|지출|타이머|분\s|초\s)/.test(t) && (/^(급한|위험한)\s*(거|것|게|재료)/.test(t) || /^먼저\s*먹을\s*(거|것|게|재료)/.test(t) || /^끝나\s*가는\s*(거|것|재료)/.test(t) || /^상하기\s*전에\s*(먹을|먹어야|써야)/.test(t) || /^얼마\s*안\s*남은\s*(재료|음식|거|것)/.test(t) || /^(오늘|내일|모레|이번\s*주|이틀|사흘|나흘|[0-9]+\s*일)\s*(안에|내에|에|중에|안)?\s*(끝나는|끝날|만료되는|상하는|지나는)\s*(거|것|게|재료)/.test(t))) return 'alerts';
      if (!inItems.length && (/^(제일|가장)\s*(오래된|오래\s*된|급한|빨리\s*먹어야\s*할)\s*(거|것|게|재료)/.test(t) || /뭐부터\s*(먹어야|먹을까|먹지|해치워|써야)/.test(t))) return 'alerts';
      // '우유 3분의 2 남았어'·'두부 반의 반 남았어' → 그만큼 남기고 줄이기
      if (inItems.length && /((\d+|두|세|네)\s*분의\s*(\d+|일|이|한|하나)|반의\s*반)\s*(만|정도|쯤)?\s*(남았|남음|먹었|썼|마셨|버렸)/.test(t) && !/[?？]/.test(t)) return /버렸/.test(t) ? 'waste' : 'eat';
      // '아침 8시에 알려줘'·'매일 저녁 7시에 알려줘' → 매일 알림 시각 바꾸기
      if (!inItems.length && /^(매일\s*)?(아침|저녁|오전|오후|밤)?\s*\d{1,2}\s*시(에|마다|쯤)?\s*(알려\s*줘|알려|알림|깨워)/.test(t) && !/(분|초)\s*(뒤|후)/.test(t)) return 'settings';
      // '사과 엄마 줬어'·'두부 이웃한테 나눠 줬어' → 냉장고에서 빼기(먹은 것처럼, 버린 건 아님)
      if (inItems.length && /(줬어|줬다|주었어|드렸어|나눠\s*줬|선물했)/.test(t) && !/[?？]|(줄까|줘야|줘도)/.test(t) && !hasWon) return 'eat';
      // '몇 개 있어'·'다 해서 몇 개야' → 냉장고 재료 수
      // '냉장고 비었어?'·'냉장고 텅 비었나': 화면만 열지 말고 뭐가 있는지 대답해요
      if (!inItems.length && /^(냉장고|냉동실|냉장실)\s*(는|가|이)?\s*(텅\s*)?(비었|비어\s*있|비었나|비었니|비었어|텅텅)/.test(t)) return 'list-ask:fridge';
      if (!inItems.length && !inShop.length && /^(냉장고\s*)?(다\s*해서|전부|모두|총|다)?\s*몇\s*개\s*(있어|야|남았어|있지|있나|들었어)\s*\??$/.test(t)) return 'list-ask:fridge';
      // '오늘 며칠이야'·'무슨 요일이야'·'오늘 날짜' → 오늘 날짜(기한을 셀 때 편해요)
      if (/^(오늘\s*)?(며칠|몇\s*일|날짜|무슨\s*요일|몇\s*월\s*며칠)(이야|이지|야|이에요|예요|인가|지)?\s*\??$/.test(t)) return 'today-ask';
      // 장보기에 있는 '양파 말고 대파' → 양파 빼고 대파 넣기
      if (inShop.length && /^\S+\s*(말고|대신에?|빼고)\s+\S+(\s*(로|으로)?\s*(바꿔\s*줘?|해\s*줘|사|살래|넣어\s*줘?))?\s*[.!]?$/.test(t) && !/[?？]/.test(t)) {
        var swM = t.match(/^(\S+)\s*(말고|대신에?|빼고)\s+(\S+?)(으로|로)?(\s|$)/);
        if (swM && inShop.indexOf(swM[1]) >= 0 && inShop.indexOf(swM[3]) < 0 && !/^(뭐|다|전부|모두|나머지)$/.test(swM[3])) return 'shop-swap';
      }
      // '조용히 해'·'음소거'·'시끄러워' → 소리 대답 끄기
      if (/^(좀\s*)?(조용히(\s*(해|해\s*줘|좀))?|음소거(\s*해\s*줘?)?|시끄러워|말\s*(하지\s*마|그만))\s*[.!]?$/.test(t)) return 'speak-off';
      // '전부 보여줘'·'다 보여줘'·'재료 다 보여줘'·'전체 보기' → 걸러 둔 것 풀고 냉장고 전체
      if (!inItems.length && /^(재료\s*)?(전부|다|전체|모두|모든\s*재료)\s*(다\s*)?(보여\s*줘|보여|봐|보기|볼래)\s*[.!]?$/.test(t)) return 'nav:fridge-all';
      // '짜장면 시켜 먹었어', '저녁 배달 시켰어', '점심 사 먹었어'(금액 없음, 냉장고 재료 아님) → 냉장고는 그대로, 가계부 안내
      if (!inItems.length && !(parseWon(t) > 0) && (/(시켜\s*먹었|사\s*먹었|배달\s*(시켰|시켜\s*먹었|먹었)|외식\s*했|먹고\s*왔)/.test(t) || /^[가-힣]{2,6}\s*(을|를)?\s*(시켰어|시켰다|시켰지|주문했어)\s*[.!~]*$/.test(t) && !inPresets.length && !/(장보기|쿠팡|컬리|마켓|택배)/.test(t))) return 'eat-out';
      // '김치찌개 했어', '김치찌개 2인분 했어' → 요리 기록
      if (inRecipes.length && !(inItems.length && /\S(으로|로)\s/.test(t)) && /(했어|했다|했음|해\s*먹었어)\s*[.!]?$/.test(t) && !/[?？]|(상했|변했|못\s*했|안\s*했|할까|할래|하자|해줘)/.test(t)) return 'cook';
      // '우유 가격 2500원으로 해줘', '두부 값 1500원이야' → 그 재료 가격 적기
      if (inItems.length && /(가격|값)/.test(t) && parseWon(t) > 0 && !/(얼마|몇\s*원|[?？])/.test(t)) return 'price-set';
      // 이미 있는 재료를 다른 곳에 뒀다고 하면 옮기기: '대파 실온에 뒀어', '돼지고기 (냉동실에서) 꺼냈어'
      if (inItems.length && !/[?？]|(까|나|니)\s*$/.test(t)) {
        if (/(냉동실?|냉동고)에\s*(뒀|두었|놔\s*뒀|놨|놓았)/.test(t)) return 'freeze';
        // '김치 한 포기 꺼냈어'·'만두 10개 꺼냈어'(양을 말함, 어디로 옮겼는지는 말 안 함) → 그만큼 꺼내 썼어요
        if (/꺼냈/.test(t) && !/(냉동실?에서|실온|밖에|상온|베란다|냉장실?로|냉장고로|해동)/.test(t) && /(\d+(\.\d+)?|한|두|세|네|다섯|반)\s*(개|모|포기|봉지|봉|팩|줄|알|장|통|병|컵|그릇|마리|쪽|덩이|조각|송이|토막)/.test(t)) return 'eat';
        if (/(실온|밖|상온|베란다|냉장실?|냉장고)에\s*(뒀|두었|놔\s*뒀|놨|놓았)/.test(t) || /꺼냈|꺼내\s*(놨|뒀|놓았)/.test(t)) return 'move';
      }
      // 냉장고에 없는 재료를 'OO에 뒀어'라고 하면 그 자리에 넣기: '만두 냉동실에 뒀어', '감자 베란다에 뒀어'
      if (!inItems.length && (inPresets.length || /^\S+\s+\S+에\s*(뒀|놔\s*뒀|놨)/.test(t)) && /(냉동실?|냉동고|실온|상온|베란다|냉장실?|냉장고|찬장|선반)에\s*(뒀|두었|놔\s*뒀|놨|놓았)/.test(t) && !/[?？]|(까|나|니)\s*$/.test(t)) return 'add';
      // '오늘 장 본 거 정리해줘', '산 거 한꺼번에 넣어줘'(재료 이름 없이) → 구매내역·영수증 가져오기
      if (!inItems.length && !inPresets.length && /(장\s*본|산|사\s*온|주문한)\s*(거|것|것들|물건)/.test(t) && /(정리|넣|등록|기록|한꺼번에|한\s*번에|채워)/.test(t)) return 'import';
      // '우유 유통기한 지났어' → 그 재료 이야기(버릴지 알려 줘요)
      if (inItems.length && /(유통\s*기한|기한|날짜)\s*(이|은|도)?\s*(지났|넘었|지난\s*거\s*같)/.test(t)) return 'item-ask';
      // '두부 내일까지야', '우유 모레까지래'처럼 기한만 말하면 기한 바꾸기
      // '계란 오늘까지야?'·'우유 내일까지인가'처럼 묻는 말이면 기한을 바꾸지 않고 알려 줘요.
      if (inItems.length && /(오늘|내일|모레|글피|이번\s*주|다음\s*주|\d+\s*일)\s*까지(야|인가|일까|이야|예요|에요|인지|맞아|맞지|였나|였어)?\s*(요)?\s*[?？]?$/.test(t) && (/[?？]/.test(t) || /(인가|일까|맞아|맞지|였나|인지)\s*(요)?$/.test(t))) return 'search';
      if (inItems.length && /(오늘|내일|모레|글피|이번\s*주|다음\s*주|\d+\s*일|\d+\s*월\s*\d+\s*일)\s*까지(야|래|예요|이야|에요|라고|임)?\s*[.!]?$/.test(t) && !/[?？]|(언제|몇)/.test(t)) return 'expiry';
      // '김치 새로 담갔어', '깍두기 담궜어' → 넣기
      if (/(담갔|담궜|담았)(어|다|음|네)?\s*[.!]?$/.test(t) && !/장보기|목록/.test(t)) return 'add';
      // '곧 떨어지는 거 뭐 있어', '떨어져 가는 거 장보기에 담아줘'(이름 없이) / '계란 곧 떨어져'(이름 있으면 장보기)
      var lowWord = /(곧|거의|슬슬)\s*(떨어지|떨어져|바닥|다\s*떨어)|떨어져\s*가(는|요|네|\s*$|$)|떨어질\s*것|바닥\s*나는/;
      if (lowWord.test(t) && !inItems.length && !inPresets.length) return 'low-stock';
      var lowAsk = /[?？]|(까|나|니|지|냐|어\?)\s*$/.test(t);
      if (lowWord.test(t) && (inItems.length || inPresets.length) && lowAsk) return 'search';
      if (lowWord.test(t) && (inItems.length || inPresets.length)) return 'shop-add';
      // '개수 알림 뭐 있어', '남으면 알려 주는 거 보여줘', '개수 알림 다 꺼줘'(재료 이름 없이)
      if (!inItems.length && /개수\s*알림|남으면\s*알려\s*주는/.test(t)) return 'low-list';
      // '계란 표시 없애줘'·'계란 기록 지워줘'·'우유 기한 지워줘' → 재료 자체를 지우지 않고 그 재료를 보여 줘요(무엇을 바꿀지 거기서 골라요)
      if (inItems.length && /(표시|기록|사진|가격|기한|날짜|이모지|그림)/.test(t) && /(지워|지우|없애|삭제|빼)/.test(t) && !/(메모|알림)/.test(t)) return 'search';
      // '계란 알림 꺼줘'·'계란 알림 없애줘'·'계란 남으면 알려주는 거 취소' → 그 재료의 개수 알림만 끄기(재료는 지우지 않아요)
      if (inItems.length && /(알림|알려\s*주는|알려\s*달라)/.test(t) && /(꺼|끄|없애|지워|취소|그만|빼|해제)/.test(t)) return 'low-off';
      if (inItems.length && /(버렸으면|먹었으면|얼렸으면|넣었으면)\s*(알려|말해)/.test(t)) return 'search';
      // '우유 다 먹으면 장보기에 넣어줘'·'계란 떨어지면 알려줘'·'우유 기한 지나면 버려줘' → 나중 조건이니 지금은 바꾸지 않아요
      if ((inItems.length || inPresets.length) && /(먹으면|마시면|떨어지면|다\s*쓰면|남으면|지나면|상하면|끝나면|없으면\s*(알려|장보기|담아|사))/.test(t) && !/(뭐로\s*대신|대신|대용)/.test(t)) return 'when';
      // '동생이 우유 사 온대'·'쿠팡에서 계란 시켰어'·'우유 주문했어'·'내일 우유 배송 와' → 아직 안 왔으니 넣지 않고, 장보기에 있으면 체크만
      if ((inPresets.length || inItems.length || inShop.length) && /(사\s*온대|사\s*오신대|사\s*올\s*거|보내\s*준대|보내\s*주신대|보내\s*줄\s*거|시켰어|주문했|배송\s*(와|올|온대|예정)|올\s*거야|온대)/.test(t) && !/(왔어|도착|받았)/.test(t)) return 'incoming';
      // '우유 버릴지 고민이야'·'이따 우유 버릴게'·'두부 내일 얼릴래' → 아직 안 한 일이니 바꾸지 않고 상태만 알려 줘요
      if (inItems.length && !inRecipes.length && (/(버릴지|먹을지|얼릴지|마실지|고민)/.test(t) || (/(이따|나중에|내일|모레|주말에|저녁에)/.test(t) && /(버릴|먹을|얼릴|마실|버려야|먹어야)/.test(t)))) return 'item-ask';
      // '우유 넣었나'·'계란 버렸던가'·'두부 얼렸었나'·'버섯 샀나' → 묻는 말이니 바꾸지 않고 찾아서 보여 줘요
      if ((inItems.length || inShop.length || inPresets.length) && (/(었나|았나|였나|했나|렸나|셨나|샀나|넣었나|던가|었었나)\s*\??\s*$/.test(t) || /(넣었|샀|버렸|먹었|얼렸)어\s*\?\s*$/.test(t)) && !/(상했|쉬었|괜찮|변했)/.test(t)) return (inItems.length || inPresets.length) ? 'search' : 'list-ask';
      // '두부 냉동해도 돼'·'우유 마셔도 되나' → 해도 되는지 묻는 말
      if ((inItems.length || inPresets.length) && /(도\s*(돼|되나|될까|되지|괜찮))/.test(t) && /(냉동|얼려|얼리|마셔|먹어|써도|드셔)/.test(t)) return 'item-ask';
      // '계란 아직 안 먹었어'·'우유 안 버렸어'·'계란 먹은 거 아니야' → 아무것도 바꾸지 않아요(전에는 반대로 먹은·버린 걸로 지웠어요)
      if ((inItems.length || inPresets.length) && /(^|\s)(안|못)\s*넣었/.test(t) && !/(\?|까|왜|깜빡|까먹|잊)/.test(t)) return 'keep-as-is';
      if (inItems.length && (/(^|\s)(안|못)\s*(먹었|마셨|썼|버렸|얼렸|녹였|옮겼|꺼냈)/.test(t) || /(먹은|마신|쓴|버린|얼린)\s*(거|게|것)\s*(아니|아냐)/.test(t))) return /(\?|까|왜|어떡|어떻게|지\s*$)/.test(t) ? 'search' : 'keep-as-is';
      // '버섯 안 사도 돼'·'버섯 필요 없어' → 장보기에서 빼기
      if (inShop.length && /(안\s*사도\s*(돼|되)|안\s*살래|필요\s*없어|사지\s*마|사지\s*말자)/.test(t)) return 'shop-remove';
      // '버섯 못 샀어'·'양파 아직 안 샀어' → 장보기에 그대로 두기(냉장고에 넣지 않아요)
      if ((inShop.length || inPresets.length || inItems.length) && /(못\s*샀|안\s*샀|못\s*사\s*왔|품절|없더라|없었어)/.test(t) && !/(냉장고|넣)/.test(t) && !/(^|[^안못]\s)\S+만\s*샀/.test(t)) return 'shop-keep';
      // '장보기 순서 바꿔'·'장보기 정렬' → 장보기 화면 열기(항목 이름으로 넣지 않게)
      if (/장\s*보기|장보기/.test(t) && /(순서|정렬)/.test(t)) return 'nav';
      // '계란 두 개 삶았어'·'라면 끓였어'·'계란 프라이 했어'·'계란 3개로 계란말이 했어' → 냉장고에 있는 재료로 요리했으니 그만큼 먹은 걸로
      if (inItems.length && !(inRecipes.length && !/(으로|로)\s/.test(t)) && /(삶았|끓였|구웠|부쳤|볶았|쪘어|데쳤|프라이\s*(했|해\s*먹)|(으로|로)\s*\S+\s*(했어|만들었|해\s*먹었))/.test(t) && !/(몇|얼마나|\?|할까|해줘|타이머)/.test(t) && !/(샀|사\s*왔|넣어|넣었)/.test(t)) return 'eat';
      // '외식 몇 번 했어'·'배달 얼마 썼어'·'이번 달 배달 몇 번' → 그 종류만 세기
      if (/(배달|외식|카페|커피|편의점)/.test(t) && /(몇\s*번|얼마|횟수)/.test(t) && !/\d/.test(t) && !/(시켜|주문해|먹을까|할까)/.test(t)) return 'spend-kind';
      // '지출 취소'·'방금 적은 지출 지워' → 마지막 지출 지우기
      if (/(지출|가계부|쓴\s*돈)/.test(t) && /(취소|지워|삭제|빼|잘못)/.test(t) && !/(전부|다\s*지워|모두)/.test(t)) return 'spend-undo';
      // '식빵에 곰팡이 폈어'·'두부 냄새 이상해'·'우유 맛이 이상해' → 상한 것 같다는 말: 버릴지 물어봐요
      if (inItems.length && /(곰팡|냄새|맛이|상해서|쉬어서|쉬었)/.test(t) && /(버렸|버렸어|버림)\s*$/.test(t)) return 'waste';
      if (inItems.length && /(곰팡이|곰팡|시들|시었|쉬었|냄새\s*(가\s*)?(이상|나|고약|시큼)|맛이?\s*(이상|시큼|써)|끈적|물러|색이?\s*(변|이상))/.test(t) && !/(버렸|버릴게|버려\s*줘|버리자)/.test(t)) return 'item-ask';
      // '계란 몇 분 삶아'·'라면 몇 분 끓여' → 알맞은 시간 알려 주기(타이머 버튼 같이)
      if (/(몇\s*분|몇\s*초|얼마나|얼마\s*동안)\s*(삶|끓|익|돌려|돌리|쪄|찌|데워|데우)/.test(t) && FOOD_TIMER_RE.test(t.replace(/(몇\s*분|몇\s*초|얼마나|얼마\s*동안)\s*/, ''))) return 'cook-time';
      // '장보기 정리해줘'·'산 거 지워줘'·'체크한 거 지워' → 장보기에서 산 것(체크한 줄)만 지우기
      if ((/(장보기|쇼핑\s*목록)\s*(좀\s*)?정리/.test(t)) || /(다\s*)?(산\s*거|산\s*것|체크한\s*(거|것)|체크된\s*(거|것)|표시한\s*(거|것))\s*(만\s*)?(다\s*)?(지워|지울|지우|삭제|없애|정리)/.test(t)) return 'shop-clear-done';
      // '냉장고 정리해줘'·'냉장고 청소할래'·'정리 시작' → 냉장고 점검(하나씩 물어보며 정리)
      if ((/냉장고\s*(좀\s*)?(정리|청소|비우|비워)/.test(t) || /^(정리|청소)\s*(시작|하자|할래|해\s*줘)/.test(t)) && !/(했어|했다|끝났|다\s*했)/.test(t)) return 'check';
      // '계란 어디에 보관해'·'대파 보관 어떻게 해' → 보관 장소 알려 주기
      // '계란 몇 개 먹었지'는 묻는 말이라 먹었다고 빼지 않고 남은 양을 알려 줘요(찾기)
      if (inItems.length === 1 && /몇\s*(개|봉|병|팩|단|모|통|알|장)?\s*(먹었|썼|마셨)(지|나|더라|어\s*\?)/.test(t)) return 'search';
      if (inItems.length === 1 && /\?$|(야|돼|해|어|지|나|둬|놔|까|요)\s*\??$/.test(t) && !/(바꿔|늘려|줄여|고쳐|로\s*해|으로\s*해|먹었|썼|버렸|샀)/.test(t)) {
        if (/(어디(에|다|서)?\s*(보관|넣|둬|두|놔)|보관\s*(어떻게|방법|법))/.test(t)) return 'item-ask';
      }
      // '대파 없으면 뭐로 대신해'·'버터 대신 뭐 써' → 대신 쓸 재료
      if (/(대신|대체|대용)/.test(t) && (/(뭐|무엇|뭘|있어|알려|써|쓸|돼|되|넣)/.test(t) || /(대신|대체|대용)\s*\??$/.test(t)) && !/(바꿔\s*줘|으로\s*바꿔)/.test(t)) return 'substitute';
      // '이번 주 뭐 먹어'·'이번 주 식단 뭐야'·'주말 메뉴 뭐야' → 식단 여러 날 알려 주기
      if (!inRecipes.length && /(이번\s*주|일주일|주말)/.test(t) && !/[월화수목금토일]\s*요일/.test(t) && /(뭐|무엇|뭘|메뉴|식단)/.test(t) && /(먹어|먹지|먹나|먹을|뭐야|알려|있어|추천|메뉴|식단)/.test(t) && !/(짜|만들|비워|지워|장보기|얼마|썼|버린|버렸|해\s*먹었|먹었|보여|열어|바꿔|으로|일치|화면)/.test(t)) return 'plan-week';
      // '어제 뭐 먹었지'·'지난주에 뭐 해 먹었더라' → 해 먹은 기록
      if (/(어제|그제|그저께|지난\s*주에?|저번\s*주에?|이번\s*주에?|이번\s*달에?)\s*(뭐|무엇|뭘)\s*(해\s*)?(먹었|만들었)/.test(t)) return 'cook-ask';
      // '계란 빨리 먹어야 해'·'두부 처리해야 돼'·'우유 어떻게 쓰지' → 그 재료로 만들 요리 추천
      if ((inItems.length || inPresets.length) && !amount && (/(빨리|얼른|먼저|곧)\s*(먹어야|써야|해치워야|먹어\s*치워야|처리해야)/.test(t) || /(처리해야|해치워야|먹어\s*치워야|써\s*버려야|소진해야)/.test(t) || /(어떻게|뭘로|뭐로)\s*(써|쓰지|먹지|먹을까|해\s*먹)/.test(t) || /(먼저|빨리)\s*(먹을래|먹자|쓸래|쓰자|먹을게|쓸게)/.test(t)) && !/(버려|버릴|버렸)/.test(t)) return 'recommend-with';
      // '두 번째 냉장고로'·'첫 번째 냉장고 보여줘' → 그 순서의 냉장고로
      if (/(첫|두|세|네|다섯|[1-5])\s*(번째|번)\s*냉장고/.test(t)) return 'fridge-switch';
      // '말 천천히 해줘'·'좀 빨리 말해줘' → 읽어 주는 빠르기
      if (/(말|목소리|읽는\s*거|읽어\s*주는\s*거|대답)/.test(t) && /(천천히|느리게|빨리|빠르게|보통\s*(빠르기|속도)|원래\s*(속도|빠르기))/.test(t) && !inItems.length && !inRecipes.length) return 'speak-rate';
      // '이번 달 버린 거 얼마야' → 버린 재료 묻기(지출이 아니에요)
      if (/(버렸|버린)/.test(t) && /(얼마|몇|뭐|무엇|제일|많이|자주)/.test(t) && !/원/.test(t)) return 'waste-ask';
      // '이번 달 버린 거 보여줘'·'이번 주에 버린 거' → 버린 재료 묻기
      if (/버린\s*(거|것|재료|음식)/.test(t) && (/(보여|알려|목록|기록|말해)/.test(t) || /버린\s*(거|것|재료|음식)\s*[?？]?$/.test(t)) && !/원/.test(t)) return 'waste-ask';
      // '오늘 산 거 2만원' → 장보기 지출
      if (amount && /(산|사\s*온|장\s*본)\s*(거|것|재료)/.test(t) && !inRecipes.length) return 'spend';
      // '오늘 산 거 보여줘'·'새로 넣은 거' → 최근에 넣은 순으로 보여 주기
      // '어제 산 거 뭐야'·'이번 주에 산 거': 그 기간에 산 재료를 말로 알려 줘요('보여줘'는 목록 정렬)
      if (!inItems.length && /(오늘|어제|그제|최근에?|새로|방금|이번\s*주에?|일주일\s*(동안|사이)?에?)\s*(산|넣은|사\s*온)\s*(거|것|재료|것들)/.test(t) && !/(얼마|원|돈|지출|보여|순)/.test(t)) return 'bought-ask';
      if (!inItems.length && /(오늘|어제|최근에?|새로|방금)\s*(산|넣은|사\s*온)\s*(거|것|재료|것들)/.test(t) && !/(얼마|원|돈|지출)/.test(t)) return 'sort';
      // '계란 거의 다 먹었어' → 다 버리지 않고 장보기에만 넣어요.
      if (inItems.length && /(거의\s*다\s*(먹|마셨|썼|떨어)|(조금|쪼금|얼마\s*안|거의\s*안|한\s*(?:잔|컵|접시|줌|모금|숟갈|숟가락|스푼|그릇)|몇\s*(개|알|봉|병)?\s*안|별로\s*안)\s*남았(어|다|네|음)?\s*$|거의\s*(없어|없네|없다|떨어졌))/.test(t)) return 'shop-add';
      // '김치찌개 언제 해 먹었지'·'최근에 해 먹은 요리' → 해 먹은 기록 묻기(요리한 걸로 적지 않아요)
      if (/(해\s*먹|만들어\s*먹|요리|끓여\s*먹|만들)/.test(t) && !/(몇\s*번|얼마)/.test(t) && ((inRecipes.length && /(언제|마지막|지난번)/.test(t)) || /(최근에?|요즘|지난번에?)\s*(뭐\s*)?(해\s*먹|만들|요리)/.test(t) || (inRecipes.length && /(었지|었나|었더라|었니)\s*\??$/.test(t)))) return 'cook-ask';
      // '계란 깨졌어'·'계란 두 개 깨졌어' → 그만큼 버리기
      if (inItems.length && /(깨졌|깨뜨렸|깨트렸|깨져\s*버렸)/.test(t) && !/(\?|나$|까$)/.test(t)) return 'waste';
      // 장보기에 있는 재료 수량 바꾸기: '대파 두 단으로 바꿔줘', '장보기 계란 두 판으로 고쳐'
      if (inShop.length && (!inItems.length || /장보기/.test(t)) && new RegExp('(\\d+(?:\\.\\d+)?|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\\s*(개|모|병|팩|봉지|봉|통|단|마리|포기|송이|캔|공기|컵|덩이|조각|g|그램|kg|키로|ml|장|알|줄|망|판|포기|묶음)\\s*(으로|로)\\s*(바꿔|고쳐|해\\s*줘|수정|[.!]?$)').test(t)) return 'shop-qty';
      // '계란 빼고 다 버렸어'·'계란만 남기고 다 먹었어' → 말한 것을 지우지 않고, 나머지를 적을지 물어봐요.
      if (inItems.length && /(빼고|남기고|말고|제외하고)\s*(다|전부|모두|싹|나머지\S*)\s*(다\s*)?(먹었|버렸|버림|썼|상했|해치웠)/.test(t) && !/[?？]|(\d+|한|두|세|네|하나|둘|셋|넷|반)\s*(개|모|봉지?|팩|병|알|캔|g|그램)?\s*(만\s*)?(남기고|빼고)/.test(t)) return 'except-ask';
      // '대파 빼고 다 샀어' → 대파만 남기고 모두 샀어요
      if (inShop.length && /빼고\s*(다|전부|모두|나머지)\s*(샀|사\s*왔|봤)/.test(t)) return 'shop-done-all';
      // '즐겨찾기에 추가해줘'처럼 요리 이름 없이 즐겨찾기만 말하면 재료로 넣지 않아요.
      if (/즐겨\s*찾/.test(t) && !inRecipes.length) return /(보여|목록|뭐|있어|모아|열어)/.test(t) ? 'fav-list' : 'unknown';
      if (/즐겨\s*찾/.test(t) && inRecipes.length && !/(보여|알려|레시피\s*알려)/.test(t)) return 'fav';
      // '된장찌개 좋아해'·'김치찌개 찜해줘'·'카레 최고야': 즐겨찾기(♥)에 넣어요
      if (inRecipes.length === 1 && /(좋아해|좋아함|좋아하거든|최애|최고야|최고예요|찜\s*해|찜\s*할래|찜\s*(취소|빼)|하트\s*(눌러|해|빼|취소))/.test(t) && !/[?？]|(뭐|어때|좋아해\?)/.test(t) && t.length <= 20) return 'fav';
      // '두부 반 남았어'·'우유 반병 남았어' → 반 먹은 걸로, '양파 하나 남았어' → 1개로.
      if (inItems.length && /(^|\s)(반|절반)\s*(개|모|병|팩|통|봉지)?\s*(만|정도|쯤)?\s*남(았|음|아)/.test(t) && !/(얼마|\?|나$)/.test(t)) return 'eat';
      // '우유 하나 더 있어'·'계란 두 개 더 있더라' → 있는 개수에 더하기(묻는 말은 빼고)
      if (inItems.length && /(하나|한\s*개|둘|두\s*개|셋|세\s*개|\d+\s*(개|팩|병|봉|봉지|통|캔|모|단))\s*더\s*(있|남아\s*있|나왔|찾았)/.test(t) && !/[?？]|(있나|있니|있어요\?|있을까)/.test(t)) return 'qty-add';
      if (inItems.length && /(^|\s)(하나|둘|셋|넷|한\s*개)\s*(만|밖에)?\s*남(았|음|아)/.test(t) && !/(얼마|\?|나$)/.test(t)) return 'qty-set';
      // '우유 메모 저지방'·'두부 메모해줘 국거리용' → 그 재료 메모, '우유 두 번 넣었어' → 하나 빼기
      if (inItems.length && /메모/.test(t) && !/(장보기|사야|사와|살\s*거)/.test(t) && t.replace(/.*메모\s*(해\s*줘|해|로|는|:)?\s*/, '').trim().length) return 'memo-set';
      if (inItems.length && /(두\s*번|중복|겹쳐|또)\s*(넣었|들어갔|추가|적었)/.test(t)) return 'item-dup';
      if (inItems.length && /(유통\s*기한|기한|날짜)\s*(을|를)?\s*(바꿔|고쳐|수정|바꾸)/.test(t) && !/\d/.test(t)) return 'item-open';
      // 재료 하나 다루기: '우유 정보 보여줘'(창 열기), '우유 잘못 넣었어'(지우기), '우유 냉장실로'(옮기기), '우유 개수 3개'.
      if (inItems.length && /(수정|정보|자세히|편집|고칠래|열어\s*(줘|봐)?$|보여\s*줘$)/.test(t) && !/(바꿔|으로|로\s|\d|먹|버렸|샀|넣어|얼려|장보기|만드는|레시피)/.test(t) && t.length < 16) return 'item-open';
      if (inItems.length && /잘못\s*(넣었|넣음|들어갔|추가)/.test(t)) return 'item-remove';
      // '사과 실온에 둬'·'감자 베란다에 놔줘' → 이미 있는 재료면 옮기기
      if (inItems.length && /(실온|상온|밖|베란다|냉장실)에\s*(둬|둬줘|놔|놔줘|놔둬|보관해|보관해줘)\s*[.!]?$/.test(t) && !/(샀|사서|사\s*왔|추가|새로)/.test(t)) return 'move';
      if (inItems.length && /(실온|상온|냉장실)\s*(으로|로)(\s*(옮겨|가|둬|넣어).*)?$/.test(t) && !/(샀|사서|사\s*왔|추가)/.test(t)) return 'move';
      if (inItems.length && /(개수|수량)\s*\S*\s*(\d+(\.\d+)?|한|두|세|네|다섯)\s*(개|모|병|팩|봉지|봉|통|단|마리|포기|송이|캔|공기|컵|덩이|조각|장|알|줄)?/.test(t) && !/(먹|썼|버렸|샀)/.test(t)) return 'qty-set';
      // 화면 다루기: '닫아줘', '냉동실 보여줘', '채소만 보여줘', '이름순으로 정렬'.
      if (/^(창\s*|화면\s*|이거\s*)?(닫아|닫기|닫을래|뒤로\s*(가|가기|가줘))/.test(t) && t.length < 12) return 'close';
      // '뒤로'·'이전 화면'·'그만'·'됐어' → 닫고 전에 보던 화면으로
      if (/^(뒤로|이전\s*화면(으로)?|아까\s*화면(으로)?|그만|됐어|됐다|괜찮아)\s*[.!]?$/.test(t)) return 'close';
      if (/^(냉동실|냉장실|실온|냉동|냉장)\s*(칸|재료|에\s*있는\s*(거|것))?\s*(만)?\s*(보여|열어|볼래|보자)/.test(t)) return 'nav:fridge';
      if (/^(채소|야채|과일|고기|육류|해산물|생선|유제품|반찬|음료|간식|소스|양념)\s*(만|들|재료|종류)?\s*(만)?\s*(보여|볼래|골라|보자)/.test(t)) return 'nav:fridge';
      if (/(이름\s*순|가나다\s*순|최근\s*에?\s*(넣은|산)\s*순|임박\s*(한)?\s*(순|순서)|기한\s*(가까운|임박한)?\s*(순|순서)|여유\s*(있는)?\s*순|오래\s*(둔|된)\s*순|종류\s*(별|순))/.test(t) && /(정렬|으로|로|보여|순서|바꿔)/.test(t) && !inItems.length) return 'sort';
      // '방금 거 되돌려 줘'·'잘못 넣었어'·'없던 일로 해 줘'·'물러 줘' → 되돌리기('잘못'이 재료로 담기던 것)
      if (!inItems.length && !inShop.length && /^(아\s*)?((방금|아까|마지막)\s*(쓴|넣은|한|산|적은|말한)?\s*(거|것|꺼)\s*(좀\s*)?(취소|되돌려|되돌리|무르|물러|없던)|잘못\s*(말했|넣었|했|눌렀|들었|알아들었)|실수(했|였)|없던\s*(일|걸)\s*로|뒤로\s*돌려|다시\s*원래대로|물러\s*(줘|주세요)|무르기)/.test(t)) return 'undo';
      if (/^(취소|되돌려|되돌리기|방금\s*(쓴|넣은|한|산|적은)?\s*(거|것|꺼)\s*(취소|지워|없던\s*걸로)|마지막\s*(지출|거)\s*(지워|취소)|실행\s*취소|아니야\s*취소|원래대로)/.test(t)) return 'undo';
      // '처음부터 다시'·'처음부터 읽어줘': 요리 단계를 처음으로(앱 초기화가 아니에요)
      if (/^처음\s*부터\s*(다시|읽어\s*줘|알려\s*줘|해\s*줘)?\s*(해\s*줘|읽어\s*줘)?$/.test(t)) return 'step';
      if (/^(그\s*)?(다음|이전|앞|처음|첫)\s*(단계|순서|거)?\s*(은|는|으로|로)?\s*(뭐야|뭐|알려\s*줘|읽어\s*줘|줘|가자|갈래|해\s*줘)?$/.test(t) || /(단계|순서)\s*(다시|한\s*번\s*더)/.test(t) || /^다\s*했어$/.test(t) || /^처음부터\s*(다시)?\s*(읽어|알려|말해)/.test(t) || /^(그만|이제\s*그만)\s*(읽어|말해|읽기)/.test(t) || /^(읽기|읽는\s*거)\s*(그만|멈춰|꺼)/.test(t)) return 'step';
      if (t.length <= 12 && /^(아니|아뇨|아니요|아니야|아냐|안\s*해|됐어|싫어|그냥\s*(둬|놔\s*둬|놔)|괜찮아|안\s*할래)(요)?(\s*(고마워|됐어|괜찮아))?[\s!.~,]*$/.test(t)) return 'decline';
      if (/^(해\s*줘|해\s*주세요|해\s*주라|그렇게\s*해(\s*줘)?)(요)?[\s!.~]*$/.test(t)) return 'accept';
      if ((/^(좋아|좋네|좋다|그걸로|그거로|그거\s*(해\s*먹|할래|하자|먹을래)|오케이)/.test(t) || /^(콜|그래|응|네|예|ㅇㅋ)(요)?([\s!.~,]|$)/.test(t)) && t.length <= 16 && !inItems.length && !inRecipes.length) return 'accept';
      if (/^(다른\s*(거|걸|건|요리|메뉴)|딴\s*(거|걸)|그거\s*말고|그건\s*말고|별로|또\s*뭐|그\s*다음\s*추천)/.test(t) && !inItems.length && !inRecipes.length && !/(식단|장보기|냉장고)/.test(t)) return 'another';
      if (/^(장보기|쇼핑\s*목록|살\s*거)\s*(목록)?\s*(을|를)?\s*(다|전부|모두|싹)?\s*(지워|지울|지우|삭제|비워|비울|없애)/.test(t)) return 'shop-clear';
      if (/(카메라|사진)\s*(으로|로)?\s*(추가|넣|찍|등록|담)/.test(t) || /^(사진|카메라)\s*(찍을래|찍기|켜)/.test(t)) return 'import';
      if (/^(예시|샘플|보기\s*데이터)\s*(재료|데이터)?\s*(는|을|를)?\s*(다\s*)?(지워|비워|없애|삭제|치워)/.test(t)) return 'sample-clear';
      // 이미 있는 재료를 '냉동실에 넣어'라고 하면(새로 샀다는 말 없이) 냉동실로 옮겨요.
      if (inItems.length && /(냉동실에|냉동실로|냉동)\s*(넣어|넣을|둬|보관)/.test(t) && !/(샀|사\s*왔|사서|새로|(^|\s)더(\s|$)|추가|[0-9]|(한|두|세|하나)\s*(개|모|팩|봉|병|통)?\s*더)/.test(t) && !/(^|\s)(한|두|세|네)\s*(개|모|팩|봉|병|통)/.test(t)) return 'freeze';
      // '두부 버려야 돼?', '우유 상했나?', '계란 얼려도 돼?' 는 물어보는 말이라 바로 버리거나 얼리지 않고 대답만 해요.
      if (inItems.length && !/(버리지|먹지|지우지|빼지|얼리지)\s*마/.test(t) && (/(상한\s*것\s*같|상한\s*듯|냄새\s*(나|가\s*나|이\s*이상)|곰팡이|오래\s*(됐나|된\s*거\s*같|된\s*듯)|버려야|버릴까|버려도|상했나|상했을까|상한\s*거\s*(야|아니|같)|언제\s*버려|먹어도\s*(돼|되|될)|먹을\s*수\s*있|괜찮(아|을까|나)|얼려도|얼릴\s*수|얼려야|빼야\s*(돼|되|하)|다\s*먹었나|먹을까)/.test(t))) return 'item-ask';
      // '라면 4분'·'만두 7분만'처럼 요리 이름 + 시간만 말하면 타이머
      if (FOOD_TIMER_RE.test(t) && /^\S+(\s\S+)?\s*(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*분(\s*\d+\s*초)?\s*(만|동안)?\s*$/.test(t)) return 'timer';
      // '오늘 장 볼 거 알려줘'
      if (/장\s*(볼|봐야\s*할)\s*(거|것)/.test(t) && !inShop.length) return 'list-ask:shopping';
      // '계란 7분 삶을래'·'만두 5분 돌릴게' → 그 시간 타이머
      if (/\d+\s*(분|초)\s*(만|동안|정도)?\s*(삶|끓|익|데우|데울|데워|돌려|돌릴|구워|구울|찔|쪄|볶|튀겨|불려|재워)/.test(t) && !/(몇|얼마나|걸려|했어|었어|았어)/.test(t)) return 'timer';
      if (FOOD_TIMER_RE.test(t) && /(시간\s*재|재\s*줘|타이머|알려\s*줘|맞춰)/.test(t) && !/(몇\s*분|얼마나)\s*(걸려|삶아|끓여)/.test(t) && !/(기한|유통|소비|언제까지|남았|몇\s*개|레시피|요리법|만드는\s*(법|방법))/.test(t)) return 'timer';
      // '15분 알람 맞춰 줘'·'10분 알림' → 타이머(시간이 붙은 알람은 타이머예요)
      if (/(\d+|한|두|세|십|이십|삼십)\s*(분|초|시간)\s*(짜리)?\s*(알람|알림)\s*(맞춰|해|설정|켜|좀|$)/.test(t) && !/(유통|기한|장보기)/.test(t)) return 'timer';
      // '몇 분 남았어'·'남은 시간 알려 줘'(재료 이름 없이) → 타이머 남은 시간
      if (!inItems.length && !inPresets.length && !inRecipes.length && /^(몇\s*(분|초)\s*(이나|정도)?\s*남|남은\s*시간\s*(알려|얼마|몇|좀|$))/.test(t)) return 'timer';
      if (/타이머/.test(t) || (/(분|초|시간|반)\s*(뒤|후|있다가)\s*(에)?\s*(알려|알람|불러|깨워|말해)/.test(t)) || /(분|초)\s*(만)?\s*재\s*(줘|어)/.test(t)) return 'timer';
      // '계란으로 할 수 있는 거'·'냉장고 털기'·'간단한 거' → 요리 추천
      if ((inItems.length || inPresets.length) && /(으로|로)\s*(할|만들|해\s*먹을)\s*수\s*있/.test(t)) return 'recommend-with';
      if (/(냉장고\s*(털기|파먹기|비우기|정리\s*요리)|있는\s*(걸로|거로|재료로))/.test(t) && !inRecipes.length && !/(보여|열어)/.test(t)) return 'recommend';
      if (/^(간단한|간단히|쉬운|빨리\s*되는)\s*(거|것|요리|메뉴)?\s*(없어|있어|줘|추천)?\s*\??$/.test(t)) return 'recommend';
      // '야식 추천'·'혼밥 메뉴'·'다이어트 중이야'·'출출해' → 요리 추천
      if (!inItems.length && /^(야식|혼밥|출출|입이\s*심심|다이어트\s*(중|하는\s*중|해))/.test(t) && !/(샀|넣|먹었|버렸|가계부|원)/.test(t)) return 'recommend';
      if (/(뭐\s*(라고|라구)?\s*말|무슨\s*말|할\s*수\s*있|도움말|사용법|어떻게\s*써|어떻게\s*말|명령어|^도와\s*줘|^헬프|^(말\s*)?예시\s*(보여|알려|좀))/.test(t) && !inRecipes.length) return 'help';
      if (/(이번\s*주|요번\s*주|일주일|한\s*주|이번\s*달|한\s*달|(지난|저번|지지난|저저번)\s*달|[0-9]\s*월)/.test(t) && !/[0-9]\s*월\s*[0-9]/.test(t) && /(어땠|어때|요약|정리|성적|결산)/.test(t)) return 'summary';
      if (/(버렸|버린)/.test(t) && /(얼마나|몇|뭐|무엇|제일|많이|자주)/.test(t)) return 'waste-ask';
      if (/(절약|아낀|아꼈|세이브|구한\s*재료)/.test(t)) return 'saved-ask';
      if (/(몇\s*번|얼마나|몇\s*끼)/.test(t) && /(요리했|해\s*먹었|만들어\s*먹었|집밥)/.test(t)) return 'summary';
      if (/(지난\s*달|저번\s*달)/.test(t) && /(비교|대비|보다|차이)/.test(t)) return 'spend-ask';
      if (/(알림|알람)/.test(t) && /(꺼|끄|켜|시간|설정|바꿔|며칠\s*전|일\s*전|\d{1,2}\s*시)/.test(t) && !/(분|초)\s*(뒤|후)/.test(t)) return 'settings';
      if (/냉장고/.test(t) && /(만들|추가|새로|하나\s*더|이름)/.test(t) && !inItems.length && !inPresets.length) return 'settings';
      if (/(백업|로그아웃|내\s*정보)/.test(t)) return 'settings';
      if (/(제일|가장)\s*(비싼|비쌌)/.test(t)) return 'spend-top';
      if (/^(오늘|어제|이번\s*주|이번\s*달)\s*(쓴|나간)\s*(돈|거|금액)/.test(t)) return 'spend-ask';
      if (/(마트|시장|장|편의점)\s*(가서|가면|갈\s*건데|가는데|왔는데|왔어|가는\s*길)/.test(t) && /(뭐|뭘|무엇|살\s*거)/.test(t)) return 'list-ask:shopping';
      if (/(제일|가장|많이)\s*(많이\s*)?(쓴|나간|썼)/.test(t) || /(어디에|어디서|뭐에)\s*(제일|가장|많이)?\s*(썼|쓰|나갔)/.test(t)) return 'spend-top';
      if ((inItems.length || inShop.length) && /(얼마(였|야|예요|지|더라|에\s*샀|주고|해)|값|가격)/.test(t) && !/(썼|남았|남은|식비|예산|원\s*(어치)?\s*(샀|썼))/.test(t)) return 'price-ask';
      if (/(오늘|어제)\s*(뭐|뭘|무엇)\s*(샀|사)/.test(t)) return 'spend-ask';
      if (/(오늘|하루)/.test(t) && /(뭐\s*해야|할\s*일|브리핑|알려\s*줘|챙길|챙겨|어때)/.test(t) && !/(먹|메뉴|식단|썼|얼마|지출)/.test(t)) return 'today';
      if (/^(브리핑|오늘\s*브리핑|굿모닝|좋은\s*아침)/.test(t)) return 'today';
      // 돈 묻기: '이번 달 얼마 썼어', '식비 얼마 남았어', '오늘 지출'
      // '우유 얼마나 남았지', '우유 유통기한 알려줘', '계란 있었나', '계란 다 떨어졌나?': 그 재료를 찾아 보여 줘요.
      if ((inItems.length || inPresets.length) && !hasWon && !/(원|돈|예산|식비|지출)/.test(t) && /(얼마나\s*(남|있)|유통\s*기한|기한|있었나|있었던가|있던가|떨어졌나|다\s*먹었나|남았나|있을까)/.test(t) && !/(바꿔|고쳐|수정|정해|설정|으로|로\s*해|늘려|줄여)/.test(t) && !/(버려야|먹어도|얼려도|괜찮|상했|버렸|버림|버려|지났|지나서|넘었|[0-9]+\s*일|까지|모레|글피|다음\s*주|연장|늘려|미뤄|당겨|며칠|일주일|한\s*달|(하루|이틀|사흘|나흘|닷새|엿새|이레|열흘|보름)\s*(정도\s*)?남(았어|았네|았다|음))/.test(t) && !/(오늘|내일|모레|글피|[월화수목금토일]\s*요일|다음\s*달|주말|연말|(이달|월)\s*말|크리스마스|새해|신정|뒤|후|[0-9]\s*[./]\s*[0-9]{1,2})\s*(이야|야|이래|래|예요|이에요|임)?\s*[.!]?$/.test(t)) return 'search';
      // '대파 장보기에 있어?': 장보기 목록을 보여 줘요.
      if (/(장보기|쇼핑\s*목록)\s*(에|에도)?\s*(있어|있나|있니|들어\s*있|담겨\s*있|넣었나|넣었던가)/.test(t) && !/(넣어|담아|추가)\s*(줘|주세요)/.test(t)) return 'list-ask:shopping';
      if (!amount && /(얼마|몇\s*원|금액|지출|식비|예산|가계부)/.test(t) && /(썼|씀|나갔|남았|남은|얼마|지출|알려|어때)/.test(t) && !/(정해|바꿔|설정|열어|보여|화면|내보내|엑셀|표|기한|유통|상하|상할|시간|걸려|걸리)/.test(t)) return 'spend-ask';
      if ((/예산/.test(t) || /(^|[^외배달])식비/.test(t) && !/(외식|배달)\s*비/.test(t)) && amount >= 10000 && (/(정해|해\s*줘|로\s*해|으로|바꿔|설정|맞춰)/.test(t) || !/(썼|씀|결제|지출|냈|나갔)/.test(t))) return 'budget';
      // '마트 23500원 지워줘'·'커피 4500원 잘못 적었어' → 가계부에서 빼기
      if (amount && hasWon && /(지워|삭제|빼\s*줘|빼|취소|잘못\s*(적|썼|넣))/.test(t) && !/(장보기|냉장고)/.test(t)) return 'spend-remove';
      if (amount && hasWon && /(썼|씀|결제|지출|냈|나갔|들었|샀|시켜|시켰|먹었)/.test(t)) return 'spend';
      if (amount && hasWon && /(배달|외식|카페|커피|간식|마트|장\s*봤|장\s*본|편의점|시켜|치킨|피자|점심|식당|김밥|분식|국밥|백반|회식|쿠팡|컬리|이마트|홈플러스|롯데마트|코스트코|트레이더스|ssg|배민|요기요|쿠팡이츠|시장|빵집|정육점)/.test(t)) return 'spend';
      if (amount && hasWon && inPresets.length && !/(예산|얼마|남았|남은|넣어|추가|장보기에)/.test(t)) return 'spend';
      if (/^(다시|한\s*번\s*더)\s*(말해|얘기해|알려)|^뭐라고(요|\?)?$|^(잘\s*)?못\s*들었/.test(t)) return 'repeat';
      if (inItems.length && /이름/.test(t) && /(으로|로)\s*(바꿔|고쳐|수정|해\s*줘|변경)/.test(t)) return 'rename';
      // '우유 2개야'·'계란 10개예요': 지금 개수를 바로잡아요
      if (inItems.length === 1 && /^\S+\s*(\d+(\.\d+)?|한|두|세|네|다섯)\s*(개|모|병|팩|봉지|봉|통|단|마리|포기|송이|캔|공기|컵|덩이|조각|장|알|줄)\s*(야|이야|예요|이에요|임|있어|있음)\s*[.!]?$/.test(t)) return 'qty-set';
      if (inItems.length && /(\d+(\.\d+)?|한|두|세|네|다섯)\s*(개|모|병|팩|봉지|봉|통|단|마리|포기|송이|캔|공기|컵|덩이|조각|g|그램|kg|ml|장|알|줄)/.test(t) && (/(남았|남음|남아\s*있|이제\s*\S*\s*있)/.test(t) || /(으로|로)\s*(바꿔|고쳐|수정|해\s*줘|변경|맞춰)/.test(t)) && !/(먹|썼|버렸|샀)/.test(t)) return 'qty-set';
      if (/^(오래된|오래\s*된|묵은)\s*(거|것|재료)/.test(t)) return 'alerts';
      if (inRecipes.length && /(재료\s*(는|가|가\s*)?\s*(뭐|뭔|알려|말해|목록)|뭐\s*들어가|들어가는\s*(거|재료))/.test(t) && !/(장보기|담아|넣어\s*줘)/.test(t)) return 'recipe';
      if (!inRecipes.length && (inItems.length || inPresets.length) && /^\S+\s*(요리|반찬|레시피)$/.test(t)) return 'recommend-with';
      if (/(어제|그제|지난\s*번|최근|요즘)\s*(뭐|뭘)\s*(해\s*)?(먹었|만들었|요리했)/.test(t)) return 'nav:stats';
      if (/(다이어트|살\s*빼는|건강한)\s*(메뉴|요리|식단|반찬|거)/.test(t)) return 'recommend';
      // '저녁 메뉴 정해 줘'·'메뉴 골라 줘' → 추천
      if (/^((오늘|내일)\s*)?(아침|점심|저녁|야식|간식)?\s*(메뉴|요리|반찬)\s*(좀\s*)?(정해|골라|뽑아|찍어)\s*(줘|주세요|봐|줄래)?\s*[.!?？]*$/.test(t)) return 'recommend';
      if (/장보기\s*(목록)?\s*(만들어|짜\s*줘|채워)/.test(t)) return 'plan-shop';
      if (!inItems.length && /(버려야|먹어야|치워야)\s*(할|하는|될|돼|되는)\s*(거|것|게|재료)/.test(t)) return 'alerts';
      if (/^(잘\s*자|굿\s*나잇|좋은\s*밤|잘\s*있어|바이|빠이)/.test(t) && t.length <= 10) return 'chat';
      if (/^(심심|지루|따분|할\s*(거|게|일)\s*없)/.test(t) && !/(샀|넣|버렸|원)/.test(t) && t.length <= 12) return 'chat';
      if (/^(잘했어|잘\s*했네|잘했다|최고야?|최고다|똑똑하네|대단해|좋아\s*좋아|짱이야?|굿\s*잡)/.test(t) && t.length <= 10) return 'chat';
      if (/^(고마워|고맙|감사|땡큐|수고)|^(안녕|하이(?!볼|라)|헬로|반가워)|^(넌|너는|너)\s*(누구|뭐야|이름)/.test(t) && t.length <= 14) return 'chat';
      if (/(다크\s*모드|라이트\s*모드|어두운\s*(화면|모드)|밝은\s*(화면|모드)|야간\s*모드|화면\s*(어둡게|밝게)|^어둡게|^밝게|(검은|까만|블랙|하얀|흰|화이트)\s*(화면|모드|테마|색)|테마|^눈\s*(이\s*)?(부셔|부시|아파))/.test(t)) return 'theme';
      if (/(글씨|글자|폰트|화면)/.test(t) && /(크게|키워|확대|잘\s*안\s*보|작게|줄여|원래|보통)/.test(t)) return /(작게|줄여|원래|보통)/.test(t) ? 'text-normal' : 'text-big';
      if (/(소리|목소리|음성\s*대답|읽어\s*주는\s*거)/.test(t) && /(꺼|끄|켜|켜줘|내줘|해줘|그만)/.test(t)) return /(꺼|끄|그만)/.test(t) ? 'speak-off' : 'speak-on';
      if (inRecipes.length && !/(유통|소비)?\s*기한/.test(t) && (/(식단에|식단으로)/.test(t) || /(내일|모레|글피|오늘|주말|요일|아침에|점심에|저녁에|아침으로|점심으로|저녁으로)/.test(t)) && /(넣|해\s*줘|로\s*해|으로\s*해|바꿔|정해|할래)/.test(t)) return 'plan-set';
      if (/^(고기|육류|채소|야채|과일|해산물|생선|유제품|반찬|음료|간식|냉동식품)\s*(는|은|좀|류)?\s*(뭐\s*있|뭐\s*남|있어|있나|있니|남았)/.test(t)) return 'list-ask:fridge';
      if (inRecipes.length && /재료/.test(t) && /(장보기|사야|담아|넣어|주문)/.test(t)) return 'recipe-shop';
      if (inRecipes.length && /(하려면|만들려면|해\s*먹으려면|끓이려면)/.test(t) && /(뭐|뭘|무엇|무슨)\s*(사야|필요|있어야|더)/.test(t)) return 'recipe-can';
      if (inRecipes.length && /(할\s*수\s*있|만들\s*수\s*있|해\s*먹을\s*수|재료\s*(있|돼|되|다\s*있|충분)|뭐\s*(필요|없|모자|더\s*사))/.test(t)) return 'recipe-can';
      if (/뭐\s*(사야|살|사\s*와|사\s*올)/.test(t) && !inItems.length && !inShop.length) return 'list-ask:shopping';
      if (!inRecipes.length && (inItems.length || inPresets.length) && /(요리|반찬|음식|메뉴)/.test(t) && /(알려|뭐|추천|있어|있나|들어간|넣은|넣는|쓰는|활용)/.test(t) && !/(얼마|몇|언제|기한|장보기)/.test(t)) return 'recommend-with';
      if (!inRecipes.length && /(먹고\s*싶|땡겨|땡긴다|당긴다|반찬\s*뭐|뭐\s*하지|뭐\s*해\s*줄까)/.test(t)) return 'recommend';
      // 목록 읽어 주기: '장보기 뭐 있어', '살 거 뭐야', '냉장고에 뭐 있어', '배지 몇 개야'
      // '뭐 남았어'·'냉동실 목록'·'냉장실에 뭐 들었어' → 냉장고 목록 읽기
      if (!inItems.length && !inShop.length && !inRecipes.length && (/^뭐\s*(남았|남아\s*있|있더라)/.test(t) || /^(냉동실|냉장실|실온|상온|냉장고)\s*(재료\s*)?(목록|리스트)\s*(좀\s*)?(보여|알려|읽어|말해)?/.test(t) || /^(냉동실|냉장실|실온|상온)\s*(에|엔|에는)?\s*뭐\s*(들었|들어\s*있)/.test(t))) return 'list-ask:fridge';
      if (/(뭐\s*있|뭐야|뭐\s*남|무엇|읽어|말해\s*줘|알려\s*줘|몇\s*개)/.test(t) && !inItems.length && !inShop.length) {
        if (/(장보기|살\s*거|살\s*것|쇼핑)/.test(t)) return 'list-ask:shopping';
        if (/(배지|뱃지|메달)/.test(t)) return 'list-ask:badges';
        if (/(냉장고|냉동실|냉장실|실온|재료)/.test(t) && !/(상하|기한|임박)/.test(t)) return 'list-ask:fridge';
        if (/^(고기|육류|채소|야채|과일|해산물|생선|유제품|반찬|음료|간식|냉동식품)/.test(t) && !inRecipes.length) return 'list-ask:fridge';
      }
      if (/(보내\s*줘|공유|보내)/.test(t) && /(장보기|목록|살\s*거)/.test(t)) return 'shop-share';
      if (/(표|엑셀|csv|내보내)/i.test(t) && (/(가계부|식비|지출)/.test(t) || /(엑셀|csv)/i.test(t))) return 'ledger-export';
      if (/(영수증|주문\s*(목록|내역)|구매\s*내역|캡처|캡쳐)/.test(t)) return 'import';
      if (/(쿠팡|지마켓|g\s*마켓|11번가|십일번가|옥션|컬리|토스|네이버|이마트|ssg|배민|오아시스)/i.test(t) && /(주문|가져|샀|구매|불러)/.test(t) && !((typeof inItems !== 'undefined' && inItems.length) || (typeof inPresets !== 'undefined' && inPresets.length))) return 'import';
      if (/(점검)/.test(t) && !/(언제)/.test(t)) return 'check';
      if (/(기한|유통기한)\s*(지난|넘은|지나버린)/.test(t) && /(다|전부|모두|싹)?\s*(버려|버릴|치워|정리|지워)/.test(t)) return 'waste-expired';
      // '상한 거 정리해줘'·'썩은 거 버려줘'처럼 재료 이름 없이 상한 것만 말해도 기한 지난 걸 정리해요.
      if (!inItems.length && /^(상한|썩은|지난|기한\s*넘은)\s*(거|것|게|재료|음식)/.test(t) && /(버려|치워|정리|지워)/.test(t) && !/[?？]/.test(t)) return 'waste-expired';
      if (!inItems.length && /^(상한|썩은|상할\s*것\s*같은)\s*(거|것|게|재료|음식)\s*(있|뭐|알려|보여)/.test(t)) return 'alerts';
      // '오늘까지인 거 뭐야'·'내일까지인 거 있어?' → 임박 알림
      if (!inItems.length && /(오늘|내일|모레)\s*까지(인|야|라|짜리)?\s*(거|것|게|재료)/.test(t)) return 'alerts';
      if (!(inItems.length && /(옮겨|옮기|넣|담)/.test(t)) && (/(냉장고)/.test(t) && /(바꿔|바꾸|다른|전환|골라|고를)/.test(t) || ctx.fridges && ctx.fridges.length > 1 && /(전체|모든)\s*냉장고/.test(t) || ctx.fridges && mentionedNames(t, ctx.fridges).length && /(바꿔|봐|보여|열어|로)/.test(t))) return 'fridge-switch';
      if (/(가족|초대|로그인|동기화|계정|공유\s*코드)/.test(t)) return 'settings';
      if (/(바코드)/.test(t)) return 'barcode';
      if (/(장보기|쇼핑\s*목록|살\s*거|살\s*것)/.test(t) && /(다|전부|모두|싹)\s*(지워|삭제|비워|없애)|비워/.test(t)) return 'shop-clear';
      if (/(장보기|쇼핑\s*목록|살\s*거|살\s*것)/.test(t) && /(빼|지워|삭제|없애)/.test(t)) return 'shop-remove';
      // '대파 목록에서 지워줘'·'리스트에서 빼': 장보기에 있는 재료면 장보기에서 빼기
      if (inShop.length && /(목록|리스트)\s*에서/.test(t) && /(빼|지워|삭제|없애)/.test(t)) return 'shop-remove';
      // 장보기에 없고 냉장고에 있는 재료면 '대파 목록에서 지워' → 냉장고에서 지우기
      if (!inShop.length && inItems.length && /^[^?？]*(목록|리스트)\s*에서\s*(빼|지워|삭제|없애)/.test(t) && !/(장보기|쇼핑|살\s*거|레시피|식단)/.test(t)) return 'item-remove';
      // '양파 빼줘': 냉장고에만 있으면 먹었는지·버렸는지 물어봐요(장보기에만 있으면 장보기에서 빼요).
      if (/(빼\s*줘|빼|지워|삭제|없애)/.test(t) && !/(장보기|쇼핑|목록)/.test(t)) {
        if (inItems.length) return 'item-remove';
        if (inShop.length) return 'shop-remove';
      }
      if (/(체크|장보기|목록|살\s*거)/.test(t) && /(샀|체크|했|사\s*왔)/.test(t) && !/(담아|추가|넣어|사야|살\s*게|[?？])/.test(t) && inShop.length) return 'shop-done';
      if (/^(다|전부|모두|장\s*다|장보기\s*다)\s*(샀|봤|사\s*왔)/.test(t) || /^장\s*(다\s*)?봤/.test(t) || /^(장보기|쇼핑)\s*(다|끝)\s*(했|냈|났|봤)/.test(t)) return 'shop-done-all';
      if (/(레시피|요리법)\s*(추가|쓰기|쓸래|적을래|적기|만들기|새로)/.test(t) || /(새\s*레시피|레시피\s*쓸)/.test(t)) return 'recipe-new';
      if (inRecipes.length && /(시간|몇\s*분|오래\s*걸|얼마나\s*걸|걸려)/.test(t)) return 'recipe';
      if (/(식단|메뉴)/.test(t) && /(장보기|장\s*볼|살\s*거|사야|필요한|모자란)/.test(t) && !/(보여|열어|화면)/.test(t)) return 'plan-shop';
      // '아침도 식단에 넣어줘', '점심은 빼줘': 식단에 짤 끼니를 켜고 꺼요.
      if (/(아침|점심|저녁)\s*(도|은|는|을|를)?\s*(식단|끼니)?\s*(에|에서)?\s*(넣어|추가|포함|짜|빼|제외|없애)/.test(t) && !inItems.length && !inPresets.length) return 'plan-meals';
      if (/(식단|메뉴)/.test(t) && /(지워|비워|없애|삭제|취소)/.test(t)) return 'plan-empty';
      if (/(아침|점심|저녁)/.test(t) && /(외식|건너뛸|건너\s*뛸|건너뛰|스킵|안\s*먹어|안\s*먹을|굶을|약속\s*있|배달\s*시켜\s*먹을)/.test(t) && !inRecipes.length) return 'plan-empty';
      if (/(아침|점심|저녁)/.test(t) && /(다른\s*(거|걸|메뉴|요리)|딴\s*거)/.test(t) && /(바꿔|해\s*줘|줘|먹)/.test(t)) return 'plan-swap';
      // '식단 3일로'·'5일치로 짜줘'·'일주일 식단으로' → 식단 길이 바꾸기
      if (/(식단|메뉴)/.test(t) && /(^|\s|식단\s*)(3|5|7|삼|오|칠)\s*일\s*(치)?|사흘|닷새|일주일/.test(t) && /(로|으로|일\s*치|바꿔)/.test(t) && !inRecipes.length) return 'plan-days';
      // '오늘 저녁 바꿔줘'·'오늘 저녁 다른 걸로' → 그 끼니만 다른 요리로, '내일은 비워줘' → 그날 식단 비우기
      if (!inRecipes.length && !inItems.length && /(오늘|내일|모레|글피|요일)?\s*(아침|점심|저녁)\s*(은|는|도)?\s*(바꿔|바꾸|다른\s*(거|걸)\s*(로|으로)?|딴\s*거)/.test(t)) return 'plan-swap';
      if (!inItems.length && !inShop.length && /(오늘|내일|모레|글피|요일)\s*(아침|점심|저녁)?\s*(은|는)?\s*(비워|비우|비울)/.test(t)) return 'plan-empty';
      // '내일 김치찌개 먹을래'·'월요일 저녁은 불고기' → 식단에 넣기
      // '토요일 점심은 라면'·'오늘 저녁 치킨 시켜 먹을래': 레시피에 없는 메뉴도 식단 칸에 적어요(끼니를 꼭 말해야 해요)
      if (!inRecipes.length && /^(오늘|내일|모레|글피|((이번|다음|담)\s*주\s*)?[월화수목금토일]\s*요일|([0-9]{1,2}\s*월\s*)?[0-9]{1,2}\s*일(\s*(뒤|후|날))?)\s*(아침|점심|저녁)\s*(은|는|에|엔)?\s*([가-힣a-zA-Z]{1,8}(\s*(배달|외식))?)\s*(으로|로)?\s*(먹을래|먹을게|먹자|먹을\s*거야|할래|할게|하자|해\s*줘|정해\s*줘|시켜\s*먹을래|시켜\s*먹자|시킬래|시켜\s*줘)?\s*[.!]?$/.test(t) &&
          !/(뭐|뭘|먹었|샀|버렸|원$|없|있|어때|추천|짜\s*줘|비워|빼)/.test(t)) return 'plan-free';
      if (inRecipes.length && (/(내일|모레|글피|요일|오늘\s*(아침|점심|저녁))/.test(t) || MEAL_DATE_RE.test(t)) && (/(먹을래|먹자|먹을게|먹을\s*거야|할게|하자)/.test(t) || /(은|는)\s*\S+$/.test(t) || (/(아침|점심|저녁)/.test(t) && /(찌개|국|탕|볶음|밥|면|구이|조림|말이|무침|전|찜|\S)(으로|로)?\s*$/.test(t))) && !/(먹었|해\s*먹었|만들었|어때|있어|뭐야|레시피|어떻게|만드는\s*법)/.test(t)) return 'plan-set';

      if ((inItems.length || inPresets.length) && /(없어|없나|없니)\s*\?\s*$/.test(raw)) return 'search';
      // '저녁 메뉴 없어'·'먹을 게 없어'·'메뉴 고민돼': 장보기가 아니라 요리 추천
      if (/^(오늘\s*)?(아침|점심|저녁)?\s*(메뉴|먹을\s*(게|거|것|만한\s*(게|거)))\s*(가|이)?\s*(없어|없네|없다|없음|생각\s*안\s*나|고민)/.test(t) || /^(오늘\s*)?(아침|점심|저녁)?\s*메뉴\s*(고민|정하기\s*힘들)/.test(t)) return 'recommend';
      // '두부 사와서 넣었어'·'사다가 냉장고에 넣어 놨어'는 장보기가 아니라 넣기
      if (/(사\s*와서|사다가|사서)\s+(\S+\s+)?(넣었|넣어\s*(놨|뒀|놓았)|채웠|정리했)/.test(t) && !/[?？]/.test(t)) return 'add';
      // '대파 없어'는 냉장고에 남아 있어도 '대파 다 떨어졌어'처럼 장보기에 담아요('대파 없어?'는 위에서 찾기)
      if ((inItems.length || inPresets.length || /\S/.test(voiceItemsText(t))) && /(없어|없네|없다)\s*[.!~]*$/.test(t) && !/(뭐|무슨|재료|요리|냉장고|기한|돈(?![까가카])|예산)/.test(t)) return 'shop-add';
      if (/(장보기|쇼핑\s*목록|살\s*거|살\s*것|사야|사\s*와|떨어졌|다\s*떨어|떨어질|떨어져\s*가|없어서|담아|사러|사다\s*(줘|주)|사자|사\s*올게|사\s*오라|메모|기억해|잊지\s*마|필요해|필요할|마트\s*가면)/.test(t) && !/(보여|열어|가\s*줘|화면)/.test(t)) {
        if (voiceItemsText(t).replace(/(목록|보여|열어)/g, '').trim()) return 'shop-add';
      }
      if (/(식단|메뉴)/.test(t) && /(바꿔|다른\s*(거|걸|메뉴|요리)|딴\s*거)/.test(t) && !/(전부|다시\s*짜|새로\s*짜)/.test(t)) return 'plan-swap';
      if (/(내일|모레|글피|주말|[월화수목금토일]요일)/.test(t) && /(식단|메뉴|뭐\s*(해\s*)?먹|뭘\s*먹)/.test(t) && !inRecipes.length) return 'plan-what';
      if (/(내일|모레|글피|주말|[월화수목금토일]요일|[0-9]\s*일)\s*(아침|점심|저녁)\s*(은|는)?\s*(뭐야|뭐예요|뭐지|뭐니|뭐더라)/.test(t)) return 'plan-what';
      if (/(오늘|이번)\s*(아침|점심|저녁)?\s*(식단|메뉴)/.test(t) && /(뭐|알려|어때|보여)/.test(t)) return 'plan-what';
      if (/^오늘\s*(아침|점심|저녁)\s*(은|는)?\s*(뭐야|뭐예요|뭐지|뭐니|뭐더라)/.test(t)) return 'plan-what';
      if (!inRecipes.length && /(간단한|간단히|쉬운|혼밥|혼자\s*먹을)\s*(거|것|요리|메뉴|반찬)?/.test(t) && /(뭐|있|추천|메뉴|알려)/.test(t)) return 'recommend';
      if (!inRecipes.length && /(요리했|해\s*먹었|만들어\s*먹었|식단\s*(대로|먹었)|다\s*해\s*먹)/.test(t) && /(오늘|식단|저녁|점심|아침|요리)/.test(t)) return 'plan-cooked';
      if ((/(식단)/.test(t) && /(짜|만들|세워|다시|새로|추천)/.test(t)) || (/(메뉴|끼니)/.test(t) && /(일주일|주간|며칠)/.test(t) && /(짜|만들|세워)/.test(t))) return 'plan-make';
      if ((inItems.length || inPresets.length) && /(으로|로|랑|하고|넣고)/.test(t) && /(뭐|만들|해\s*먹|요리|레시피|할\s*수)/.test(t) && !inRecipes.length) return 'recommend-with';
      if (/[0-9]+\s*분\s*(안|이내|만에)/.test(t) && /(만들|해\s*먹|요리|먹을|거)/.test(t) || /(뭐\s*(해\s*)?먹|뭘\s*먹|뭐\s*만들|메뉴\s*추천|요리\s*추천|추천\s*해|배고파|저녁\s*뭐|점심\s*뭐|아침\s*뭐|할\s*만한|먹을\s*만한|파먹기\s*할|뭐\s*할까)/.test(t)) return 'recommend';
      if (inRecipes.length && /(해\s*먹었|만들어\s*먹었|요리했|해\s*먹음|만들었|끓였|끓여\s*먹었|볶아\s*먹었|구워\s*먹었)/.test(t)) return 'cook';
      // '김치찌개 시켜 먹었어'·'사 먹었어'는 냉장고 재료를 쓰지 않았으니 아무것도 빼지 않아요(금액이 있으면 위에서 가계부로 가요).
      if (inRecipes.length && /(시켜\s*먹|사\s*먹|배달|외식)/.test(t) && !amount) return 'eat-out';
      // '김치찌개 먹었어'처럼 요리 이름을 먹었다고 하면 그 요리를 한 걸로 봐요(재료 '김치'만 빼지 않게).
      // 단, 냉장고에 그 이름이 든 재료가 있으면('떡국떡'·사 온 '떡볶이'·남은 '김치찌개') 그 재료를 먹은 거예요.
      // 감자튀김·군고구마는 사 먹는 일이 많아서 '해 먹었어'라고 할 때만 요리한 거예요
      if (inRecipes.length && /먹었/.test(t) && !/^(?:감자튀김|군고구마)$/.test(inRecipes[0]) && !/(시켜|사\s*먹|배달|외식|사\s*와)/.test(t) && !inItems.some(function (n) { var last = String(n).split(/\s+/).pop(); return n.indexOf(inRecipes[0]) >= 0 && (t.indexOf(n) >= 0 || (last.indexOf(inRecipes[0]) >= 0 && t.indexOf(last) >= 0)); })) return 'cook';
      if (inRecipes.length && /(레시피|만드는\s*법|어떻게\s*만들|만들래|해\s*먹을래|보여|알려)/.test(t)) return 'recipe';
      if (inItems.length && /(유통기한|기한|소비기한)/.test(t) && /(늘려|연장|미뤄|더\s*(줘|해))/.test(t)) return 'expiry';
      if (inItems.length && /(유통기한|기한|소비기한|까지)/.test(t) && ctx.today && parseSpokenDate(t, ctx.today) && !/(언제|몇\s*일|며칠)/.test(t)) return 'expiry';
      if (/(버렸|버림|버려|버릴|상했|썩었|못\s*먹게|쉬었)/.test(t)) return 'waste';
      if (inItems.length && /(쏟았|쏟아\s*버|엎었|떨어뜨려서)/.test(t)) return 'waste';
      if (inItems.length && (/(해동|녹여|녹이자|녹일래)/.test(t) || (/(옮겨|옮겼|옮기|꺼내|꺼냈|넣어\s*둬|둘게|보관)/.test(t) && /(실온|밖|상온|냉장)/.test(tLoc) && !/냉동/.test(tLoc)))) return 'move';
      if (/(얼려|얼렸|냉동실로|냉동\s*보관|냉동해|냉동했|냉동시켰)/.test(t) && inItems.length) return 'freeze';
      if (/(다\s*먹|먹었|먹음|마셨|마심|다\s*썼|다\s*씀|해치웠|비웠|먹어\s*치웠|소진)/.test(t) || (!hasWon && inItems.length && /(썼어|썼다|썼네|씀)/.test(t))) return 'eat';
      if (inItems.length && /(반만|절반만?)\s*남/.test(t)) return 'eat';
      if (inItems.length && /(으로|로)\s*\S*\s*(끓였|만들었|해\s*먹었|볶았|구웠|부쳤|무쳤)/.test(t)) return 'eat';
      if (/(있어|있나|있니|남았|얼마나|몇\s*개|찾아|어디|언제|며칠)/.test(t) && !/(뭐\s*있)/.test(t) && (inItems.length || inPresets.length)) return 'search';
      if (/^(고기|육류|채소|야채|과일|해산물|생선|유제품|반찬|음료|간식|냉동식품)\s*(는|은|좀)?\s*(있어|있나|있니|남았)/.test(t)) return 'list-ask:fridge';
      if (/(기한|유통기한|상할|임박|알림|뭐\s*상해|곧\s*상|먹어야\s*(되|돼|할|하는|하)\S*\s*(거|것|게))/.test(t)) return 'alerts';
      if (/(설정)/.test(t)) return 'settings';
      if (/(넣어|넣었|넣을|추가|샀어|사왔|사\s*왔|들어왔|채워|받았|도착|줬어|줬다|왔어|왔다)/.test(t) && !/(사러|사다)/.test(t)) return 'add';
      if (/(재료\s*넣기|재료\s*추가)/.test(t)) return 'add-open';
      // 동사 없이 '냉장고에 사과 다섯 개', '고등어 두 마리 냉동'
      // '계란 4개 썼어'·'2개 깨졌어'는 냉장고에 없어도 산 게 아니에요. 넣지 말고 먹은·버린 걸로 보고 '없어요'라고 답해요.
      // '계란 3개 삶았어'·'감자 3개 볶았어'·'우유 1팩 엎었어'도 산 게 아니라 쓴 거예요.
      if (inPresets.length && hasCount && /(썼|써\s*버렸|깨졌|깨뜨렸|깨트렸|상했|쏟았|엎었|흘렸|떨어뜨렸|잃어버렸|삶았|구웠|끓였|부쳤|볶았|데웠|프라이\s*했|깎았|썰었|다듬었|절였|쪘|튀겼|무쳤|데쳤|졸였|으깼|갈았|팔았)(어|다|음|네)?\s*[.!~]*$/.test(t) && !/[?？]/.test(t) && !/(사\s*와서|사다가|사서|샀|사\s*왔|받아서|받았)/.test(t)) return /(깨졌|깨뜨렸|깨트렸|상했|쏟았|엎었|흘렸|떨어뜨렸|잃어버렸)/.test(t) ? 'waste' : 'eat';
      // '냉동만두 좋아해'·'두부 두 개 이상해'처럼 서술하는 말로 끝나면 넣으라는 말이 아니에요.
      var lastW = t.replace(/[?.!~\s]+$/, '').replace(/(보여|알려|말해) (?:줘|주세요)$/, '$1줘').split(/\s+/).pop();
      var talk = /^(?:좋아해|좋아|좋네|이상해|이상하네|제철이야|제철이지|어때|괜찮아|보여|보여 ?줘|알려 ?줘|말해 ?줘|어떻게|해|돼|되나|맞지|궁금해|비싸|비싸네|싸|싸네|많아|많네|적어|무거워|커|작아|예뻐|귀여워|질려|질렸어|별로야|최고야|그래|이야|거야|건가|인가|일까|할까|줄까|거는|어울려|어울리는 ?거|거|게)(?:요)?$/.test(lastW) && !inPresets.concat(inItems).some(function (n) { return normalize(n).indexOf(normalize(lastW)) >= 0; });
      if (!talk && inPresets.length && (hasCount || /(냉장고에|냉장실|냉동|실온)/.test(t))) return 'add';
      if (/[0-9]+\s*(g|그램|kg|키로|ml|개|봉지|팩|병|마리|모|단)/.test(t) && /(냉장고에|냉장실에|냉동실에|냉동|실온에)\s*$/.test(t)) return 'add';
      if (/(매운|매콤|칼칼|얼큰|국물|뜨끈|가벼운|담백|다이어트|달달|달콤|고기)\s*\S*\s*(요리|메뉴|레시피)/.test(t) && /(보여|목록|찾아|골라|모아|있어)/.test(t)) return 'nav:recipes';
      for (var i = 0; i < VIEW_WORDS.length; i++) if (VIEW_WORDS[i][1].test(t)) return 'nav:' + VIEW_WORDS[i][0];
      // 이름만 말하면: 냉장고에 있으면 찾아 주고, 재료 이름이면 넣기
      if (inItems.length && !key) return 'search';
      if (inRecipes.length) return 'recipe';
      // '양파 감자 당근'처럼 재료 이름만 두 개 넘게 늘어놓으면 넣기 창을 채워서 열어요.
      if (inPresets.length >= 2 && t.split(/[\s,]+/).filter(Boolean).every(function (w) { return inPresets.some(function (n) { return normalize(w).indexOf(normalize(n)) === 0; }); })) return 'add';
      return 'unknown';
    }

    function buildIntent(intent, fromLearned) {
      var extra = fromLearned ? { learned: true } : {};
      if (fridgeHit && intent === 'add') extra.fridge = fridgeHit;
      if (intent && intent.indexOf('nav:') === 0) {
        var navExtra = { view: intent.slice(4) };
        if (navExtra.view === 'fridge-all') { navExtra.view = 'fridge'; navExtra.all = true; }
        if (navExtra.view === 'fridge') {
          var lm = t.match(/^(냉동실|냉장실|실온|냉동(?!고)|냉장(?!고))/);
          if (lm) navExtra.location = /냉동/.test(lm[1]) ? 'freezer' : /실온/.test(lm[1]) ? 'pantry' : 'fridge';
          var cm2 = t.match(/^(채소|야채|과일|고기|육류|해산물|생선|유제품|반찬|음료|간식|소스|양념)/);
          if (cm2) navExtra.category = { 야채: '채소', 고기: '육류', 생선: '해산물', 반찬: '반찬·김치', 간식: '간편식', 소스: '소스·양념', 양념: '소스·양념' }[cm2[1]] || cm2[1];
        }
        return out('nav', Object.assign(extra, navExtra));
      }
      if (intent === 'settings' && /(알림|알람|\d\s*시(에|마다|쯤)?\s*알려)/.test(t)) {
        var hm = t.match(/(\d{1,2})\s*시/);
        return out('settings', Object.assign(extra, {
          notify: /(꺼|끄|끌|그만|없애)/.test(t) ? false : /(켜|켤|받을|보내)/.test(t) ? true : null,
          hour: hm ? Math.min(22, Math.max(5, Number(hm[1]) + (/(오후|저녁|밤)/.test(t) && Number(hm[1]) < 12 ? 12 : 0))) : null
        }));
      }
      if (intent === 'sort') return out('sort', Object.assign(extra, { sort: /(이름|가나다)/.test(t) ? 'name' : /(최근|오늘|어제|새로|방금)/.test(t) ? 'recent' : /여유/.test(t) ? 'expiry-late' : /오래/.test(t) ? 'oldest' : /종류/.test(t) ? 'category' : 'expiry' }));
      if (intent === 'close') return out('close', extra);
    if (intent === 'today-ask') return out('today-ask', extra);
    if (intent === 'except-ask') return out('except-ask', Object.assign(extra, { names: inItems, act: /(버렸|버림|상했)/.test(t) ? 'waste' : 'eat' }));
    if (intent === 'shop-swap') { var swM2 = t.match(/^(\S+)\s*(말고|대신에?|빼고)\s+(\S+?)(으로|로)?(\s|$)/); return out('shop-swap', Object.assign(extra, { from: swM2[1], to: swM2[3] })); }
    if (intent === 'price-set') return out('price-set', Object.assign(extra, { names: inItems.slice(0, 1), amount: parseWon(t), each: /(개당|하나에|한\s*개에|하나당)/.test(t) }));
    if (intent === 'low-stock') return out('low-stock', Object.assign(extra, { add: /(담아|넣어|추가|장보기에)/.test(t) }));
    if (intent === 'low-list') return out('low-list', Object.assign(extra, { all: /(꺼|없애|지워|삭제|취소|그만|해제)/.test(t) }));
      if (intent === 'low-off') return out('low-off', Object.assign(extra, { names: inItems.slice(0, 1) }));
      if (intent === 'when') { var lowM = t.match(/(\d+(?:\.\d+)?)\s*(개|알|봉|병|팩|모|통|장|캔|줄|송이|단)?\s*(이하로\s*|밖에\s*)?남으면/); return out('when', Object.assign(extra, { names: (inItems.length ? inItems : inPresets).slice(0, 1), kind: /(지나면|상하면)/.test(t) ? 'expire' : 'empty', lowAt: lowM ? Number(lowM[1]) : null })); }
      if (intent === 'incoming') return out('incoming', Object.assign(extra, { names: (inShop.length ? inShop : inPresets.length ? inPresets : inItems).filter(function (n) { return t.replace(/택배/g, '').indexOf(n) >= 0; }) }));
      if (intent === 'keep-as-is') return out('keep-as-is', Object.assign(extra, { names: (inItems.length ? inItems : inPresets).slice(), wrong: /(아니|아냐|잘못)/.test(t) }));
      if (intent === 'nav' && /(순서|정렬)/.test(t) && /장\s*보기/.test(t)) return out('nav', Object.assign(extra, { view: 'shopping' }));
      if (intent === 'shop-keep') return out('shop-keep', Object.assign(extra, { names: (inShop.length ? inShop : inPresets.length ? inPresets : inItems).slice() }));
      if (intent === 'spend-undo') return out('spend-undo', extra);
      if (intent === 'spend-kind') return out('spend-kind', Object.assign(extra, {
        kind: /배달/.test(t) ? '배달' : /외식/.test(t) ? '외식' : /(카페|커피)/.test(t) ? '간식·카페' : '편의점',
        period: /어제/.test(t) ? 'yesterday' : /오늘/.test(t) ? 'day' : /지난\s*달|저번\s*달/.test(t) ? 'lastmonth' : /(이번\s*주|일주일)/.test(t) ? 'week' : /지난\s*주/.test(t) ? 'lastweek' : 'month',
        count: /(몇\s*번|횟수)/.test(t)
      }));
      if (intent === 'cook-time') {
        var tt = t.replace(/(몇\s*분|몇\s*초|얼마나|얼마\s*동안)\s*/, '');
        var egg = /(계란|달걀)/.test(tt) && !/(반숙|완숙)/.test(tt);
        var hit = null;
        for (var ci = 0; ci < FOOD_TIMERS.length; ci++) { if (FOOD_TIMERS[ci][0].test(tt)) { hit = FOOD_TIMERS[ci]; break; } }
        return out('cook-time', Object.assign(extra, { options: egg ? [['반숙', 420], ['완숙', 600]] : hit ? [[hit[2], hit[1]]] : [], label: egg ? '계란' : hit ? hit[2] : null }));
      }
      if (intent === 'shop-clear-done') return out('shop-clear-done', extra);
      if (intent === 'substitute') { var sw = t.match(/^\s*(\S+?)(?:이|가|은|는|을|를)?\s*(?:없으면|없는데|없을\s*때|대신|대체|대용)/); return out('substitute', Object.assign(extra, { name: (inItems[0] || inPresets[0] || (sw ? sw[1] : '') || '').replace(/(이|가|은|는|을|를)$/, '') || null, recipe: inRecipes[0] || null })); }
      if (intent === 'plan-week') return out('plan-week', Object.assign(extra, { weekend: /주말/.test(t) }));
      if (intent === 'speak-rate') return out('speak-rate', Object.assign(extra, { rate: /(천천히|느리게)/.test(t) ? 'slow' : /(빨리|빠르게)/.test(t) ? 'fast' : 'normal' }));
      if (intent === 'fav') return out('fav', Object.assign(extra, { name: inRecipes[0], on: !/(빼|취소|지워|삭제|해제|그만)/.test(t) }));
      if (intent === 'fav-list') return out('fav-list', extra);
      if (intent === 'cook-ask') return out('cook-ask', Object.assign(extra, { name: inRecipes[0] || null, ago: /(그제|그저께)/.test(t) ? 2 : /어제/.test(t) ? 1 : null }));
      if (intent === 'eat-out') { var eoW = (t.match(/^(\S+?)\s*(을|를)?\s*(시켜|시켰|주문|사\s*먹|배달|외식|먹고)/) || [])[1]; return out('eat-out', Object.assign(extra, { name: inRecipes[0] || (eoW && !/^(저녁|점심|아침|오늘|어제|밖에서|밖|야식)$/.test(eoW) ? eoW : null) })); }
      if (intent === 'shop-qty') {
        var KNQ = { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
        var qm = t.match(new RegExp('(\\d+(?:\\.\\d+)?|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\\s*(개|모|병|팩|봉지|봉|통|단|마리|포기|송이|캔|공기|컵|덩이|조각|g|그램|kg|키로|ml|장|알|줄|망|판|포기|묶음)'));
        var unitQ = qm[2] === '키로' ? 'kg' : qm[2] === '그램' ? 'g' : qm[2];
        return out('shop-qty', Object.assign(extra, { names: inShop.slice(0, 1), qtyText: (KNQ[qm[1]] || qm[1]) + unitQ }));
      }
      if (intent === 'memo-set') return out('memo-set', Object.assign(extra, { names: inItems.slice(0, 1), memo: t.replace(/.*메모\s*(해\s*줘|해|로|는|:)?\s*/, '').replace(/\s*(이라고|라고)?\s*(적어\s*줘|써\s*줘|해\s*줘|해\s*둬)?$/, '').trim() }));
      if (intent === 'item-dup') return out('item-dup', Object.assign(extra, { names: inItems.slice(0, 1) }));
      if (intent === 'spend-remove') return out('spend-remove', Object.assign(extra, { amount: amount, daysAgo: amount ? null : /그저께|그제/.test(t) ? 2 : /어제/.test(t) ? 1 : /오늘/.test(t) ? 0 : null }));
      if (intent === 'plan-days') return out('plan-days', Object.assign(extra, { days: /(3|삼)\s*일|사흘/.test(t) ? 3 : /(5|오)\s*일|닷새/.test(t) ? 5 : 7 }));
      if (intent === 'item-open') return out('item-open', Object.assign(extra, { names: inItems.slice(0, 1) }));
      // '지난주에 우유 뜯었어'는 며칠인지 몰라서 오늘로 적지 않고 날을 다시 물어요.
      if (intent === 'opened') return out('opened', Object.assign(extra, { names: inItems.slice(0, 1) }, /(지난 ?주|저번 ?주|지난 ?달|저번 ?달|며칠 ?전|얼마 ?전|한참 ?전|예전)/.test(t) ? { vague: true } : {}));
      if (intent === 'opened-list') return out('opened-list', extra);
      if (intent && intent.indexOf('list-ask:') === 0) return out('list-ask', Object.assign(extra, { what: intent.slice(9), item: intent === 'list-ask:shopping' ? (/^(\S{1,12}?)(?:은|는|이|가|도)?\s+(?:장보기|쇼핑\s*목록)/.exec(t) || [])[1] || null : null, category: (function () { var cm = t.match(/^(고기|육류|채소|야채|과일|해산물|생선|유제품|반찬|음료|간식|냉동식품)/); return cm ? ({ 고기: '육류', 야채: '채소', 생선: '해산물', 반찬: '반찬·김치', 간식: '간편식' }[cm[1]] || cm[1]) : null; })(), location: /냉동/.test(t) ? 'freezer' : /실온/.test(t) ? 'pantry' : /냉장실/.test(t) ? 'fridge' : null }));
      switch (intent) {
        case 'add':
          var loc = /(냉동|얼린|얼려|얼렸)/.test(tLoc) ? 'freezer' : /(실온|베란다|상온|찬장|선반)/.test(tLoc) ? 'pantry' : /냉장/.test(tLoc) ? 'fridge' : null;
          if (!loc && /냉동/.test(t)) loc = 'freezer';
          var lines = namesFor().map(function (l) { return l.replace(/\s+(사서|사\s*와서|사다가|와서|서)$/, '').replace(/\s(하나|한\s*개)\s*더$/, ' 1개').replace(/\s더$/, '').replace(/\s+(다|전부|모두|새로|또|다시)$/, '').replace(/^(얼린|얼려\s*둔)\s+/, '').replace(/\s+(얼린\s*거|얼린\s*것)$/, '').trim(); }).filter(Boolean);
          // 말에 기한이 있으면('금요일까지'·'유통기한 1월 3일') 이름에서 빼고 기한으로 써요
          var addExp = /(까지|기한|(일주일|하루|이틀|사흘|나흘|닷새|열흘|보름|한\s*달|[0-9]+\s*일)\s*(정도\s*)?(가(\s|$)|간대|간다))/.test(t) && ctx.today ? parseSpokenDate(t, ctx.today) : null;
          if (addExp) {
            extra.expiresAt = addExp;
            lines = lines.map(function (l) { return String(l).replace(/\s*((유통\s*기한|소비\s*기한|기한)\s*(은|는|이|:)?)?\s*((이번|다음|담)\s*주\s*)?([월화수목금토일]\s*요일|오늘|내일|모레|글피|(이번\s*|다음\s*|담\s*)?주말|연말|(이달|이번\s*달|월)\s*말|크리스마스|성탄절|새해|신정|(다음|담)\s*달\s*\d{1,2}\s*일|\d{1,2}\s*[./ ]\s*\d{1,2}(?=\s*(까지|$))|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\s*일(?=\s*까지)|(\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(일|주|달)\s*(뒤|후)|일주일|이틀|사흘|나흘|열흘|보름|한\s*달|(이번|다음|담)\s*주(?=\s*(까지|안|내|중))|(\d+|한|두|세|네|다섯|일곱|열)\s*(일|주|달)(?=\s*(정도|가|간대|간다)?\s*$))(\s*(뒤|후))?\s*(까지|안에|내에|중에)?(야|이야)?/g, ' ').replace(/\s+(래|이래|래요|이래요|래서|야|이야|이래|정도|쯤)?\s*(정도\s*)?(가|간대|간다|가요|먹어야(\s*(해|돼|함|될\s*듯))?|먹어야\s*하는데|써야(\s*(해|돼))?)?\s*$/, '').replace(/\s*(유통\s*기한|소비\s*기한|기한)\s*$/, '').replace(/\s+((둘|셋|넷)\s*다|모두|전부|다)\s*$/, '').replace(/\s+/g, ' ').trim().replace(/\s+(사서|사\s*와서|사다가|와서)$/, ''); }).filter(Boolean);
          }
          if (!lines.length) return out('add-open', extra);
          // '양파 한 망'·'귤 두 박스' → 숫자로, '10키로' → 10kg, 고기 '한 근' → 600g('반 근' 300g)
          var KNL = { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
          lines = lines.map(function (l) {
            return String(l)
              .replace(/(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(망|박스|상자|근|봉지|묶음|포대)(?=\s|$)/g, function (m0, k, u) { return KNL[k] + u; })
              .replace(/(\d+(?:\.\d+)?)\s*(키로|킬로)(그램)?(?=\s|$)/g, '$1kg')
              .replace(/(^|\s)반\s*근(?=\s|$)/, '$1300g')
              .replace(/(\d+(?:\.\d+)?)\s*근(?=\s|$)/, function (m0, n) { return Math.round(Number(n) * 600) + 'g'; })
              .replace(/(\d+)\s*상자(?=\s|$)/, '$1박스');
          });
          // '양파랑 마카롱 샀어'처럼 모르는 이름이 끼면 한 줄로 붙는데, 말에 '랑·하고·,'가 있으면 거기서 나눠요.
          lines = [].concat.apply([], lines.map(function (l) {
            var ws = String(l).trim().split(/\s+/), outL = [], cur = [];
            ws.forEach(function (w, i) {
              cur.push(w);
              var esc2 = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              if (i < ws.length - 1 && new RegExp(esc2 + '(이랑|랑|하고|와|과)?\\s*,|' + esc2 + '(이랑|랑|하고)(\\s|$)').test(raw)) { outL.push(cur.join(' ')); cur = []; }
            });
            if (cur.length) outL.push(cur.join(' '));
            return outL;
          }));
          // '계란 2판' → '계란 60개'(한 판 = 30개)
          // '택배로 사과 왔어'·'계란 도착했어'·'엄마가 김치 보내줬어' → 재료 이름만
          lines = lines.map(function (l) { return String(l).replace(/^(택배로|택배\s*로|\S+에서)\s+/, '').replace(/\s+(도착했어|도착함|보내\s*줬어|보내\s*주셨어|왔어|배송\s*왔어|담갔어|담궜어|담았어|담갔다|담궜다)$/, '').replace(/\s+(거|것)$/, '').trim(); });
          // '양파 넣지 말고 대파만 넣어줘'·'우유 말고 두유 샀어' → 빼라고 한 건 넣지 않고 '대파만'은 '대파'로
          var negNames = [];
          t.replace(/(\S+?)(?:은|는|이|가)?\s+(?:(?:안|못)\s*(?:샀|사\s*왔|넣)|(?:넣지\s*)?말고|빼고)/g, function (m0, nm) { negNames.push(nm); return m0; });
          lines = lines.filter(function (l) { var b = String(l).trim(); return !/(말고|넣지\s*말고|안\s*샀어?|못\s*샀어?)$/.test(b) && negNames.indexOf(b.split(/\s+/)[0]) < 0; }).map(function (l) { return l.replace(/^(\S+)만(\s|$)/, '$1$2').trim(); });
          // '남은 김치찌개 넣어둘게' → '남은 김치찌개'(둘게·뒀어 같은 말은 빼고, '먹다 남은'은 '남은'으로)
          lines = lines.map(function (l) { return l.replace(/\s+(냉동\s*)?(해|했어|시켰어|해\s*뒀어|해\s*놨어)$/, ''); });
          lines = lines.map(function (l) { return l.replace(/\s+(둘게|둬|뒀어|놔둘게|놔|넣어둘게|넣어\s*둘게)$/, '').replace(/^먹다\s+남은\s+/, '남은 '); });
          var eggByPan = (ctx.items || []).some(function (x) { return /(계란|달걀)/.test(x.name) && x.unit === '판'; });
          if (!eggByPan) lines = lines.map(function (l) { var em = l.match(/^((?:계란|달걀)\S*)\s*([0-9]+(?:\.[0-9]+)?)\s*판$/); return em ? em[1] + ' ' + (parseFloat(em[2]) * 30) + '개' : l; });
          // '대파 사서 실온에 둘게' → 장소를 뺀 뒤 남은 '사서'도 이름에서 빼요
          lines = lines.map(function (l) { return String(l).replace(/\s+(장바구니|카트)\s*에$/, '').replace(/\s+(사서|사\s*와서|사다가|사\s*가지고)$/, ''); }).filter(Boolean);
          // '사과 한 봉지에 5개' → 5개, '계란 10개짜리'·'우유 2개 묶음' → 그 개수
          lines = shareEachAmount(lines, raw).map(function (l) { return l.replace(/\s\d+\s*(봉지|봉|망|팩|박스|묶음)에\s*(\d+\s*(개|알|장|마리))$/, ' $2').replace(/\s(\d+\s*(개|알|장|마리|구))\s*(짜리|들이|묶음)$/, ' $1').replace(/^((?:계란|달걀)\S*\s\d+)\s*구$/, '$1개'); });
          return out('add', Object.assign(extra, { lines: lines, location: loc }));
        case 'eat': case 'waste': case 'freeze': case 'search':
          var names = inItems.length ? inItems : (intent === 'search' && inPresets.length) ? inPresets.slice() : namesFor();
          if (intent === 'freeze' && !inItems.length) return out('freeze', Object.assign(extra, { names: inPresets.slice() }));
          // '얼렸어'·'냉동실로 옮겼어': 이미 한 일이라 말리지 않고 적어요.
          if (intent === 'freeze' && /(얼렸|냉동\s*(했|시켰)|옮겼|얼려\s*(뒀|놨|놓았|두었))/.test(t)) extra.done = true;
          if (intent === 'freeze' && inItems.length) { var partF = voicePart(t); if (partF) extra.part = partF; }
          // '시금치랑 버터 있어?': 냉장고에 없는 재료(버터)도 같이 물어본 거예요 → 없다고 말할 수 있게 넣어 둬요(말한 순서대로)
          if (intent === 'search' && inItems.length && inPresets.length) {
            var sameAs = function (pn, n) {
              if (n.indexOf(pn) >= 0 || pn.indexOf(n) >= 0) return true;
              return (ctx.presets || []).some(function (p) { var all = [p.name].concat(p.aliases || []); return all.indexOf(pn) >= 0 && all.some(function (k) { return k === n || n.indexOf(k) >= 0; }); });
            };
            var extraP = inPresets.filter(function (pn) { return !inItems.some(function (n) { return sameAs(pn, n); }); });
            if (extraP.length) names = inItems.concat(extraP).sort(function (x, y) { return t.indexOf(x) - t.indexOf(y); });
          }
          // 모르는 재료를 물으면 묻는 말끝('언제까지야'·'어디 있어'·'얼마나 남았어')을 이름에서 떼요
          if (intent === 'search' && !inItems.length && !inPresets.length) {
            names = names.map(function (n) { return String(n).replace(/\s*(유통\s*기한|소비\s*기한|기한)?\s*(언제\s*까지\S*|언제\S*|어디\S*|얼마나|몇\s*\S+)(\s+\S+)*$/, '').replace(/\s*(있어|있나|있니|있었나|남았어|있지)\S*$/, '').trim(); }).filter(Boolean);
          }
          // '이거 버려'처럼 가리키는 말만 있으면 이름이 없는 것으로 봐요.
          names = names.filter(function (n) { return !/^(이거|그거|저거|이것|그것|저것|얘|걔)(\s|$)/.test(n); });
          // '다 버려'·'전부 다 먹었어'처럼 재료 이름 없이 '다·전부'만 있으면 이름이 없는 것으로 봐요(무엇인지 되물어요).
          names = names.filter(function (n) { return !/^(다|전부|모두|싹|몽땅)(\s|$)/.test(n); });
          // '김치찌개에 대파 넣었어': 요리 이름 속 '김치'는 쓴 재료가 아니에요(다른 재료가 따로 있을 때만 빼요)
          if (names.length > 1) {
            var standalone = names.filter(function (n0) { return (itemNames.indexOf(n0) >= 0 ? spokenForms(n0) : [n0]).some(function (n) { var e = String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return new RegExp(e + '(은|는|이|가|을|를|도|만|랑|이랑|하고|와|과|좀|로|으로)?(?![가-힣])').test(t); }); });
            if (standalone.length) names = standalone;
          }
          // 냉장고에 없는 재료면 이름에 붙은 수·말끝('요거트 1개', '콜라 1캔 마셨어')을 떼요.
          if (!inItems.length && (intent === 'eat' || intent === 'waste')) {
            names = names.map(function (n) {
              return String(n).replace(/\s*(다\s*)?(넣고\s*)?(마셨어요?|마셨다|먹었어요?|먹었다|버렸어요?|버렸다|썼어요?|깨졌어요?|깨뜨렸어요?|깨트렸어요?|쏟았어요?|엎었어요?|흘렸어요?|떨어뜨렸어요?|잃어버렸어요?|잃어|삶았어|구웠어|끓였어|부쳤어|볶았어|데웠어|프라이\s*했어|깎았어|썰었어|다듬었어|절였어|쪘어|튀겼어|무쳤어|데쳤어|졸였어|으깼어|갈았어|팔았어)$/, '')
                .replace(/\s*([0-9]+(\.[0-9]+)?|반)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|공기|덩이|조각|알|컵|잔|판)?$/, '').trim();
            }).filter(Boolean);
          }
          if (!names.length && intent !== 'search') return out(intent, Object.assign(extra, { names: [] }));
          // '계란 두 개 먹었어', '우유 반 마셨어' → 그만큼만 줄여요.
          if (intent === 'eat' || intent === 'waste') {
            if (intent === 'eat' && /(줬어|줬다|주었어|드렸어|나눠\s*줬|선물했)/.test(t)) extra.gave = true;
            if (intent === 'eat' && /꺼냈|꺼내\s*먹었/.test(t)) extra.took = true;
            // '사과 다섯 개 중에 두 개 먹었어'는 뒤의 두 개만, '1/2 먹었어'는 '2분의 1'로 봐요. '하나만'의 '만'은 떼요.
            // '만두 5개랑 계란 1개 먹었어'인데 만두가 냉장고에 없으면, 만두의 5개를 계란에 쓰지 않게 계란 뒤의 양만 봐요.
            var tOwn = t;
            if (names.length === 1 && !/씩/.test(t)) {
              var ownAt = t.indexOf(names[0]);
              var others = inPresets.filter(function (n) { return n !== names[0] && names[0].indexOf(n) < 0 && n.indexOf(names[0]) < 0; }).map(function (n) { return t.indexOf(n); }).filter(function (at) { return at >= 0; });
              if (ownAt >= 0 && others.length) {
                var nextAt = others.filter(function (at) { return at > ownAt; }).sort(function (x, y) { return x - y; })[0];
                tOwn = nextAt === undefined ? t.slice(ownAt) : t.slice(ownAt, nextAt).trim().replace(/(이랑|랑|하고|와|과|,)$/, '') + ' ' + t.trim().split(' ').pop();
              }
            }
            var tq = voiceAmountText(tOwn);
            // 고기 '한 근'(600g)·'반 근'(300g), '2키로'(kg)
            var geunM = tq.match(/(^|\s)([0-9]+(?:\.[0-9]+)?|한|두|세|네|반)\s*근(\s|$)/), kgM = tq.match(/([0-9]+(?:\.[0-9]+)?)\s*(키로|킬로|kg)/i);
            // '간장 한 큰술'·'우유 한 모금': 아주 조금이라 줄이지 않아요. '마늘 두 쪽'·'식빵 두 조각': 단위를 살려 두고 셀 수 없으면 물어요(통째로 지우지 않게).
            var END = '(?=\\s|$|만|정도|쯤|씩|을|를|은|는)', QN = '(?:^|\\s)([0-9]+(?:\\.[0-9]+)?|한두|두세|서너|너댓|네다섯|대여섯|하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱|여덟|아홉|열|몇|반)\\s*';
            var tinyM = new RegExp(QN + '(큰 ?술|작은 ?술|테이블 ?스푼|티 ?스푼|스푼|숟갈|숟가락|꼬집|방울|젓가락|입|모금|종지)' + END).exec(tq);
            var odd = tinyM || geunM || kgM ? null : new RegExp(QN + '(쪽|토막|뿌리|가닥|대|덩어리|톨|점|포|꼬치|움큼|주먹|손|묶음|인분|끼|번|회|세트|되|말|파인트|주전자|잎|리터|L|킬로|키로|cc)' + END).exec(tq);
            var cm = geunM || kgM || tinyM || odd ? null : tq.match(/([0-9]+(?:\.[0-9]+)?|한두|두세|서너|너댓|네다섯|대여섯|하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱|여덟|아홉|열)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|공기|컵|잔|알|덩이|판|줄|조각|장|박스|망|g|그램|ml)/);
            // '두부 반 모'·'반 개'·'반 봉지' → 한 개의 반(0.5)이에요. 단위 없이 '반 먹었어'는 남은 것의 반.
            // '두부 반 모 남았어' → 0.5모만 남게(나머지를 먹은 것)
            var leftU = tq.match(/(^|\s)반\s*(개|모|봉지|봉|팩|병|캔|통|단|포기|송이|마리|덩이|조각|알|줄|장|박스|상자|망|포대)\s*(만|이|가)?\s*(남았|남음|남겨|남아)/);
            if (leftU) extra.leftHalf = leftU[2];
            var halfU = geunM || kgM || cm || tinyM || odd || /남았|남음|남겨/.test(tq) ? null : tq.match(/(^|\s)반\s*(개|모|봉지|봉|팩|병|캔|통|단|포기|송이|마리|덩이|조각|알|줄|장|박스|상자|망|포대)(\s|$)/);
            if (halfU) { extra.half = true; extra.halfUnit = halfU[2]; }
            else
            if (tinyM) { if (!/남았|남음|남겨|남아/.test(tq)) extra.tiny = true; }
            else if (odd) {
              if (!/남았|남음|남겨|남아/.test(tq)) {
                extra.amount = /^[0-9]/.test(odd[1]) ? parseFloat(odd[1]) : odd[1] === '반' ? 0.5 : ({ '한두': 2, '두세': 3, '서너': 4, '너댓': 5, '네다섯': 5, '대여섯': 6, '몇': 3 }[odd[1]] || KO_NUM[odd[1]]);
                extra.amountUnit = /^(킬로|키로)$/.test(odd[2]) ? 'kg' : odd[2] === '리터' ? 'L' : odd[2] === 'cc' ? 'ml' : odd[2];
              }
            }
            else if (geunM) { extra.amount = geunM[2] === '반' ? 300 : (/^[0-9]/.test(geunM[2]) ? parseFloat(geunM[2]) : KO_NUM[geunM[2]]) * 600; extra.amountUnit = 'g'; }
            else if (kgM) { extra.amount = parseFloat(kgM[1]); extra.amountUnit = 'kg'; }
            else if (cm) { extra.amount = /^[0-9]/.test(cm[1]) ? parseFloat(cm[1]) : ({ '한두': 2, '두세': 3, '서너': 4, '너댓': 5, '네다섯': 5, '대여섯': 6 }[cm[1]] || KO_NUM[cm[1]]); extra.amountUnit = cm[2] === '잔' ? '컵' : cm[2]; if (extra.amount && new RegExp(cm[0] + '\\s*반(\\s|$)').test(tq)) extra.amount += 0.5; }
            // '하나 반'·'두 개 반' → 1.5·2.5, '3분의 1 썼어'·'반의 반 남았어' → 비율(남았다고 하면 나머지를 쓴 것)
            else if (/(^|\s)(하나|둘|셋|넷)\s*반(\s|$)/.test(tq)) extra.amount = KO_NUM[tq.match(/(^|\s)(하나|둘|셋|넷)\s*반/)[2]] + 0.5;
            else if (/(\d+|두|세|네)\s*분의\s*(\d+|일|이|한|하나)/.test(tq) || /반의\s*반/.test(tq)) {
              var frM = tq.match(/(\d+|두|세|네)\s*분의\s*(\d+|일|이|한|하나)/);
              var frV = frM ? ({ '일': 1, '한': 1, '하나': 1, '이': 2 }[frM[2]] || Number(frM[2])) / ({ '두': 2, '세': 3, '네': 4 }[frM[1]] || Number(frM[1])) : 0.25;
              if (frV > 0 && frV < 1) extra.frac = /남았|남음|남겨/.test(tq) ? Math.round((1 - frV) * 100) / 100 : Math.round(frV * 100) / 100;
            }
            else if (/(^|\s)반\s*판/.test(tq)) extra.amount = 0.5;
            else if (/(반\s*(개|모|병|팩|통|단|포기|봉지|봉|통|캔|송이|마리|공기|컵|덩이|조각|알|판|줄)?\s*(만|정도|쯤|가량)?\s*(먹|마셨|마심|썼|버렸|넣었|사용|쏟|엎|흘렸)|절반|반만\s*남|(^|\s)반\s*(개|모|병|팩|통|봉지|단|포기|송이|마리)?\s*(정도|쯤)?\s*남)/.test(tq)) extra.half = true;
            else if (/(^|\s)(하나|둘|셋|넷)(\s|$)/.test(tq)) extra.amount = KO_NUM[tq.match(/(^|\s)(하나|둘|셋|넷)(\s|$)/)[2]];
            else if (/(조금|약간|살짝|일부|좀\s*썼)/.test(tq)) extra.little = true;
            else if (/(여러|몇|많이)\s*(개|모|봉지|봉|팩|병|알|줄|장|마리|송이|조각)/.test(tq) && !/[?？]|몇\s*개\s*(남|있)/.test(tq)) extra.vague = true;
            // '계란 깨졌어'처럼 수를 말하지 않고 깨졌다고 하면 하나만 버린 걸로 봐요.
            // '계란 다 깨졌어'·'전부 깨졌어'는 모두 버린 거예요.
            else if (intent === 'waste' && /(깨졌|깨뜨렸|깨트렸|깨져)/.test(t) && !/(^|\s)(다|전부|모두|몽땅|싹)\s*(깨|박살)/.test(t)) extra.amount = 1;
            // 계란 '한 판'·'반 판'은 개수로 바꿔요(한 판 = 30개). 냉장고에 '판'으로 적어 둔 계란이면 그대로 둬요.
            if (extra.amount && /판/.test(t) && /(계란|달걀)/.test(t)) {
              var eggItem = (ctx.items || []).filter(function (x) { return /(계란|달걀)/.test(x.name); })[0];
              if (!eggItem || eggItem.unit !== '판') extra.amount = extra.amount * 30;
            }
          }
          // '계란 7분 삶았어'·'라면 끓였어'처럼 수를 말하지 않고 요리했다고 하면 하나만 쓴 걸로 봐요(다 먹은 걸로 지우지 않게).
          if (intent === 'eat' && names.length === 1 && !extra.amount && !extra.half && !extra.little && /(삶았|끓였|구웠|부쳤|볶았|쪘어|데쳤|프라이)/.test(t) && !/(다\s|전부|모두)/.test(t)) { extra.amount = 1; extra.cooked = true; }
          // '두부랑 대파로 찌개 끓였어'·'김치로 볶음밥 해 먹었어': 요리에 쓴 만큼만 줄여요(통째로 지우지 않게).
          var cooked = intent === 'eat' && !/(^|\s)(다|전부|모두|몽땅|싹)(\s|$)/.test(t) && !/(남은|남았던)\s/.test(t) &&
            (/(로|으로|넣고|넣어서?)\s+\S.*(했|해\s*먹었|만들었|만들어\s*먹었|끓였|끓여\s*먹었|볶았|볶아\s*먹었|구웠|부쳤|부쳐\s*먹었|무쳤|무쳐\s*먹었|쪘)/.test(t) || (names.length > 1 && /(끓였|끓여\s*먹었|볶았|볶아\s*먹었|부쳤|부쳐\s*먹었|무쳤|무쳐\s*먹었|만들었|만들어\s*먹었)/.test(t)));
          if (cooked && names.length === 1 && (!extra.amount || extra.amount === 1 && !extra.amountUnit) && !extra.half && !extra.little && !extra.frac && !extra.vague) { extra.amount = 1; extra.cooked = true; }
          // '만두 5개랑 계란 1개 먹었어'인데 만두가 냉장고에 없으면 '만두는 없어요'라고 알려 주게 적어 둬요.
          if ((intent === 'eat' || intent === 'waste') && names.length && /(이랑|랑|하고|와|과|,)\s/.test(t)) {
            var gone = inPresets.filter(function (n) {
              return !names.concat(inItems).some(function (m) { return m.indexOf(n) >= 0 || n.indexOf(m) >= 0; }) &&
                !inPresets.some(function (m) { return m !== n && m.indexOf(n) >= 0; }) &&
                !(cooked && new RegExp(n + '(을|를)?\\s*(했|해\\s*먹|만들|끓|볶|부쳤|부쳐)').test(t)) &&
                new RegExp('(^|\\s|,)' + n + '(이랑|랑|하고|와|과|,|\\s|을|를|도|로|으로)').test(t);
            });
            // '냉동만두'가 있는데 '만두'라고 했으면 없는 게 아니라 그 재료예요.
            var alike = gone.filter(function (n) { return (ctx.items || []).some(function (x) { var nm = String(x.name || ''); return nm.length > n.length && nm.slice(-n.length) === n; }); });
            names = names.concat(alike);
            gone = gone.filter(function (n) { return alike.indexOf(n) < 0; });
            if (gone.length) extra.absent = gone;
          }
          // 여러 재료에 양이 따로 붙었으면('계란 두 개랑 우유 반 먹었어') 재료마다 양을 적어 둬요(다 지우지 않게).
          if ((intent === 'eat' || intent === 'waste') && names.length > 1) {
            var KNE = { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4, '넷': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
            var posE = names.concat(extra.absent || []).map(function (n) { var w = spokenForms(n).filter(function (f) { return t.indexOf(f) >= 0; })[0] || String(n).split(' ').pop(); var at = t.indexOf(n); if (at < 0) at = t.indexOf(w); return { n: n, w: at === t.indexOf(n) ? n : w, at: at }; }).filter(function (p) { return p.at >= 0; }).sort(function (a2, b2) { return a2.at - b2.at; });
            var eachE = {};
            posE.forEach(function (p, i) {
              var seg = voiceAmountText(t.slice(p.at + p.w.length, i + 1 < posE.length ? posE[i + 1].at : t.length)).replace(/^\s*(이랑|랑|하고|와|과)(?=\s)/, '');
              var hE = seg.match(/^\s*(?:이|가|을|를|은|는|도)?\s*(?:반|절반)\s*(개|모|병|팩|봉지|봉|단|통|컵|공기|포기|송이|마리|조각|알|줄|장|박스|상자|망|포대)?(?=\s|$|,|만|쯤|정도|씩|이랑|랑|하고|와|과)/);
              if (hE) { eachE[p.n] = hE[1] ? { half: true, halfUnit: hE[1] } : { half: true }; return; }
              var fE = seg.match(/^\s*(\d+|두|세|네)\s*분의\s*(\d+|일|이|한|하나)/);
              if (fE) { var fv = ({ '일': 1, '한': 1, '하나': 1, '이': 2 }[fE[2]] || Number(fE[2])) / ({ '두': 2, '세': 3, '네': 4 }[fE[1]] || Number(fE[1])); if (fv > 0 && fv < 1) { eachE[p.n] = { frac: Math.round(fv * 100) / 100 }; return; } }
              // '간장 한 스푼이랑 마늘 두 쪽 썼어': 양념 조금은 그대로 두고, 쪽·토막은 단위를 살려 둬요(통째로 지우지 않게).
              if (/^\s*(?:[0-9]+|반|한|두|세|네|다섯)\s*(?:큰 ?술|작은 ?술|테이블 ?스푼|티 ?스푼|스푼|숟갈|숟가락|꼬집|방울|젓가락|입|모금|종지)/.test(seg)) { eachE[p.n] = { tiny: true }; return; }
              var oE = /^\s*([0-9]+(?:\.[0-9]+)?|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(쪽|토막|뿌리|가닥|대|덩어리|톨|점|포|꼬치|움큼|주먹|손|묶음|인분|세트|잎)(?=\s|$|,|랑|이랑|하고|와|과|만|씩|정도|쯤|을|를)/.exec(seg);
              if (oE) { eachE[p.n] = { amount: KNE[oE[1]] || Number(oE[1]), unit: oE[2] }; return; }
              if (/^\s*(조금|약간|살짝|일부|(?:한|두|세|네)\s*(?:줌|접시|그릇|국자))/.test(seg)) { eachE[p.n] = { little: true }; return; }
              if (/^\s*반쪽/.test(seg)) { eachE[p.n] = { half: true, halfUnit: '개' }; return; }
              var dE = /^\s*두어\s*(개|알|장|쪽|모|봉지|봉|팩|병|마리|송이|조각)/.exec(seg);
              if (dE) { eachE[p.n] = { amount: 2, unit: dE[1] }; return; }
              if (/^\s*(대부분|거의\s*다)/.test(seg)) { eachE[p.n] = { frac: 0.75 }; return; }
              var vE = /^\s*(\d+(?:\.\d+)?)\s*(ml|미리|리터|L)(?=\s|$|,|랑|이랑|하고|와|과|만|씩|정도|쯤|을|를|은|는)/i.exec(seg);
              if (vE) { eachE[p.n] = { amount: Number(vE[1]), unit: /^(ml|미리)$/i.test(vE[2]) ? 'ml' : 'L' }; return; }
              if (/^\s*(여러|몇)\s*(개|모|봉지|봉|팩|병|알|줄|장|마리|송이|조각)/.test(seg)) { eachE[p.n] = { vague: true }; return; }
              var mE = seg.match(/^\s*(이|가|을|를|은|는|도)?\s*([0-9]+(?:\.[0-9]+)?|한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|공기|덩이|조각|알|컵|잔|판|줄|장|g|kg|그램)?(?=\s|$|,|랑|이랑|하고|와|과|만|씩|도|은|는|을|를|이|가)/);
              if (mE) { eachE[p.n] = { amount: KNE[mE[2]] || Number(mE[2]), unit: mE[3] || null }; return; }
              eachE[p.n] = cooked ? { cooked: true } : { all: true };
            });
            // '계란이랑 감자 하나씩'·'조금 썼어'·'여러 개': 끝에 한 번만 말한 양은 앞의 재료에도 똑같이 적용해요.
            var lastE = posE.length ? eachE[posE[posE.length - 1].n] : null;
            if (lastE && !lastE.all && (lastE.little || lastE.tiny || lastE.vague || /(하나|둘|셋|넷|반|조금|[0-9한두세네섯곱덟홉열]\s*\S{1,2})씩/.test(t))) posE.forEach(function (p) { if (eachE[p.n].all) eachE[p.n] = lastE; });
            (extra.absent || []).forEach(function (n) { delete eachE[n]; });
            if (Object.keys(eachE).some(function (k) { return !eachE[k].all; })) { extra.each = eachE; if (cooked) extra.cooked = true; }
          }
          return out(intent, Object.assign(extra, { names: names }));
        case 'plan-meals':
          return out('plan-meals', Object.assign(extra, {
            meal: /아침/.test(t) ? 'breakfast' : /점심/.test(t) ? 'lunch' : 'dinner',
            on: !/(빼|제외|없애)/.test(t)
          }));
        case 'plan-empty': {
          var whole = !/(오늘|내일|모레|글피|주말|요일|아침|점심|저녁)/.test(t);
          return out('plan-empty', Object.assign(extra, {
            whole: whole,
            day: whole ? null : voiceDay(t, ctx.today),
            meal: /아침/.test(t) ? 'breakfast' : /점심/.test(t) ? 'lunch' : /저녁/.test(t) ? 'dinner' : null
          }));
        }
        case 'plan-swap': case 'plan-what': case 'plan-cooked':
          return out(intent, Object.assign(extra, {
            // '어제 식단대로 해 먹었어'는 어제 식단이에요
            day: intent !== 'plan-swap' && /그저께|그제|엊그제/.test(t) ? -2 : intent !== 'plan-swap' && /어제|어젯밤|엊저녁/.test(t) ? -1 : voiceDay(t, ctx.today),
            meal: /아침/.test(t) ? 'breakfast' : /점심/.test(t) ? 'lunch' : /저녁/.test(t) ? 'dinner' : null
          }));
        case 'spend-ask':
          if (/(비교|대비|보다|차이)/.test(t) && /(지난\s*달|저번\s*달)/.test(t)) return out('spend-ask', Object.assign(extra, { period: 'compare', left: false }));
          return out('spend-ask', Object.assign(extra, { period: /어제/.test(t) ? 'yesterday' : /지난\s*주/.test(t) ? 'lastweek' : /오늘/.test(t) ? 'day' : /(이번\s*주|일주일)/.test(t) ? 'week' : /(지난|저번)\s*달/.test(t) && !/(지지난|저저번)/.test(t) ? 'last' : 'month', month: ctx.today ? voiceMonth(t, ctx.today) : null, left: /(남았|남은|쓸\s*수\s*있|써도\s*(돼|되))/.test(t) }));
        case 'move':
          // '두부 냉장고에서 꺼냈어'는 냉장고 밖(실온)으로, '고기 냉동실에서 꺼냈어'는 냉장실로 녹이기예요.
          var fromFridge = /냉장(고|실)?\s*에서\s*(꺼내|꺼냈|뺐)/.test(t) && !/해동/.test(t);
          var partM = voicePart(t); if (partM && inItems.length) extra.part = partM;
          return out('move', Object.assign(extra, { names: inItems, missing: inItems.length ? [] : inPresets.slice(), to: fromFridge || /(실온|밖|상온|베란다)/.test(t) && !/(해동|녹여)/.test(t) ? 'pantry' : 'fridge', thaw: !fromFridge && /해동|녹여|녹이|꺼냈|꺼내/.test(t) }));
        case 'recommend-with':
          return out('recommend', Object.assign(extra, { names: inItems.concat(inPresets.filter(function (n) { return inItems.indexOf(n) < 0; })) }));
        case 'item-remove':
          return out('item-remove', Object.assign(extra, { names: inItems }));
        case 'spend-top':
          return out(intent, extra);
        case 'shop-done-all': if (intent === 'shop-done-all' && inShop.length) return out('shop-done-all', Object.assign(extra, { except: inShop.slice() }));
        // falls through
        case 'recipe-new':
          return out(intent, extra);
        case 'fridge-switch':
          var fn = ctx.fridges ? mentionedNames(t, ctx.fridges) : [];
          var om = t.match(/(첫|두|세|네|다섯|[1-5])\s*(번째|번)\s*냉장고/);
          var order = om ? ({ 첫: 1, 두: 2, 세: 3, 네: 4, 다섯: 5 }[om[1]] || Number(om[1])) : null;
          return out('fridge-switch', Object.assign(extra, { order: order, name: fn[0] || null, all: /(전체|모든|모두|다)\s*(냉장고\s*)?(다\s*)?(보여|봐)/.test(t) }));
        case 'check': case 'waste-expired':
          return out(intent, extra);
        case 'today':
          return out('today', extra);
        case 'summary':
          return out('summary', Object.assign(extra, { period: /(달|[0-9]\s*월)/.test(t) ? 'month' : 'week', month: ctx.today ? voiceMonth(t, ctx.today) : null }));
        case 'shop-clear':
          return out('shop-clear', extra);
        case 'price-ask':
          return out('price-ask', Object.assign(extra, { names: (inItems.length ? inItems : inShop).slice(0, 3) }));
        case 'waste-ask':
          extra = Object.assign(extra, { period: /(이번\s*주|일주일|한\s*주)/.test(t) ? 'week' : 'month', month: ctx.today ? voiceMonth(t, ctx.today) : null });
          // '올해 뭐 많이 버렸어'·'작년에 버린 거 얼마야'
          if (!extra.month && ctx.today && /올해|올\s*한\s*해|작년|지난해/.test(t)) extra.year = Number(ctx.today.slice(0, 4)) - (/작년|지난해/.test(t) ? 1 : 0);
          return out('waste-ask', extra);
        case 'bought-ask':
          return out('bought-ask', Object.assign(extra, { period: /오늘/.test(t) ? 'today' : /어제/.test(t) ? 'yesterday' : /그제/.test(t) ? 'twodays' : 'week' }));
        case 'saved-ask':
          return out('saved-ask', extra);
        case 'timer': {
          if (/(꺼(?!내)|끄|끌|취소|그만|멈춰|중지|없애|지워|됐어|필요\s*없|끝\s*$|끝내)/.test(t)) return out('timer', Object.assign(extra, { op: 'cancel' }));
          if (/(남았|남은|얼마|몇\s*분)/.test(t) && !/\d+\s*(분|초)/.test(t)) return out('timer', Object.assign(extra, { op: 'ask' }));
          var KN = { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10, '십오': 15, '이십': 20, '삼십': 30, '사십': 40, '십': 10 };
          var num = function (u) {
            var m = t.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + u));
            if (m) return Number(m[1]);
            var w = t.match(new RegExp('(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|십오|이십|삼십|사십|십)\\s*' + u));
            return w ? KN[w[1]] : 0;
          };
          var secs = num('시간') * 3600 + num('분') * 60 + num('초') + (/(분|시간)\s*반/.test(t) ? (/시간\s*반/.test(t) ? 1800 : 30) : 0);
          if (!secs && /반\s*시간/.test(t)) secs = 1800;
          var foodLabel = null;
          for (var fi = 0; fi < FOOD_TIMERS.length; fi++) { if (FOOD_TIMERS[fi][0].test(t)) { if (!secs) secs = FOOD_TIMERS[fi][1]; foodLabel = FOOD_TIMERS[fi][2]; break; } }
          return out('timer', Object.assign(extra, { op: secs > 0 ? 'set' : 'ask', seconds: Math.min(secs, 4 * 3600), label: inRecipes[0] || foodLabel || (/^(밥|국|찌개|탕|면|국수|고기|빵|떡|만두|파스타|물|육수|오븐|찜기)(?:은|는)?\s/.exec(t) || [])[1] || ((/(삶|끓|익|데우|데울|데워|돌려|돌릴|구워|구울|찔|쪄|볶|튀겨|불려|재워)/.test(t) && (inItems[0] || inPresets[0])) || null) }));
        }
        case 'theme':
          return out('theme', Object.assign(extra, { theme: /(자동|원래|(휴대폰|폰|시스템)\s*(설정)?\s*(대로|따라|에\s*맞춰))/.test(t) ? 'auto' : /((다크|야간|블랙)\s*모드|어둡|어두운|검은|까만|블랙|눈\s*(이\s*)?(부셔|부시|아파))/.test(t) && !/(꺼|끄|그만)/.test(t) ? 'dark' : 'light' }));
        case 'soon-set': {
          var sdM = t.match(/([1-7])\s*일/), sdW = { '하루': 1, '이틀': 2, '사흘': 3, '나흘': 4, '닷새': 5, '엿새': 6, '이레': 7 };
          var sdK = Object.keys(sdW).filter(function (w) { return t.indexOf(w) >= 0; })[0];
          return out('soon-set', Object.assign(extra, { days: sdM ? Number(sdM[1]) : sdK ? sdW[sdK] : null }));
        }
        case 'speak-on': case 'speak-off': case 'repeat': case 'text-big': case 'text-normal':
          return out(intent, extra);
        case 'chat':
          return out('chat', Object.assign(extra, { kind: /^(심심|지루|따분|할\s*(거|게|일)\s*없)/.test(t) ? 'bored' : /^(안녕|하이(?!볼|라)|헬로|반가워)/.test(t) ? 'hello' : /^(넌|너)/.test(t) ? 'who' : /^(잘했|잘\s*했|최고|똑똑|대단|좋아|짱|굿\s*잡)/.test(t) ? 'praise' : /^(잘|굿|좋은|바이|빠이)/.test(t) ? 'bye' : 'thanks' }));
        case 'rename': {
          var nn = (t.match(/이름\s*(을|를)?\s*(.+?)\s*(으로|로)\s*(바꿔|고쳐|수정|해|변경)/) || [])[2] || '';
          return out('rename', Object.assign(extra, { names: inItems.slice(0, 1), newName: nn.replace(/["'“”]/g, '').trim().slice(0, 30) }));
        }
        case 'item-ask':
          return out('item-ask', Object.assign(extra, { names: (inItems.length ? inItems : inPresets).slice(0, 1), ask: /(얼려|얼릴|냉동해도|냉동할까)/.test(t) ? 'freeze' : /(기한|날짜)\s*(이|은|도)?\s*(지났|넘었|지난)/.test(t) ? 'expired' : /(곰팡|냄새\s*(가\s*)?(이상|나|고약|시큼)|맛이?\s*(이상|시큼|써)|끈적|물러|색이?\s*(변|이상))/.test(t) ? 'spoiled' : /(어디|보관|(상온|실온|밖|냉장고|냉장실|베란다)에\s*(둬도|놔도|두어도))/.test(t) ? 'where' : /(몇\s*(개|봉|병|팩|단|모|통|알|장)?\s*(남았|있|먹었|썼|마셨)|얼마나\s*있|얼마\s*남았)/.test(t) ? 'qty' : /(언제까지|기한\s*(이\s*)?언제|며칠|얼마나\s*남았)/.test(t) ? 'until' : 'keep' }));
        case 'qty-adj':
          return out('qty-set', Object.assign(extra, { names: inItems.slice(0, 1), change: voicePart(t), sign: /(늘려|늘리|올려)/.test(t) ? 1 : -1 }));
        case 'qty-each':
          var rem = remainOf(inItems, t);
          return out('qty-set', Object.assign(extra, { names: rem.map(function (x) { return x.name; }), each: rem }));
        case 'qty-set': {
          var KQ = { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4, '넷': 4, '다섯': 5 };
          // '두부'·'한우'처럼 이름에 든 '두'·'한'은 숫자가 아니에요
          var qm = t.match(/(\d+(?:\.\d+)?|(?:^|\s)(?:한|두|세|네|다섯))\s*(개|모|병|팩|봉지|봉|통|단|마리|포기|송이|캔|공기|컵|덩이|조각|g|그램|kg|ml|장|알|줄)/);
          if (!qm) {
            var qn = t.match(/(\d+(?:\.\d+)?|(?:^|\s)(?:하나|둘|셋|넷|한|두|세|네|다섯))(?=만|밖|은|는|이|도|쯤|정도|남|\s|$)/);
            if (!qn) return out('unknown', extra);
            qm = [qn[0], qn[1], null];
          }
          return out('qty-set', Object.assign(extra, { names: inItems.slice(0, 1), qty: KQ[qm[1].trim()] || Number(qm[1]), unit: qm[2] === '그램' ? 'g' : qm[2] }));
        }
        case 'qty-add': {
          var pm = t.match(/(\d+)\s*(개|팩|병|봉|봉지|통|캔|모|단)?\s*더/);
          var pw = { '하나': 1, '한': 1, '둘': 2, '두': 2, '셋': 3, '세': 3 };
          var pk = (t.match(/(하나|한|둘|두|셋|세)\s*(개)?\s*더/) || [])[1];
          return out('qty-set', Object.assign(extra, { names: inItems.slice(0, 1), plus: pm ? Number(pm[1]) : pw[pk] || 1, unit: null }));
        }
        case 'plan-free': {
          var fm = t.match(/(아침|점심|저녁)\s*(은|는|에|엔)?\s*([가-힣a-zA-Z]{1,8}(\s*(배달|외식))?)\s*(으로|로)?(\s|$|[.!])/);
          var fname = fm ? fm[3].replace(/(으로|로)$/, '') : '';
          if (!fname) return out('unknown', extra);
          return out('plan-set', Object.assign(extra, { recipeId: null, name: fname, day: voiceDay(t, ctx.today), meal: /아침/.test(t) ? 'breakfast' : /점심/.test(t) ? 'lunch' : 'dinner' }));
        }
        case 'plan-set':
          return out('plan-set', Object.assign(extra, { recipeId: (ctx.recipes || []).filter(function (r) { return r.name === inRecipes[0]; })[0].id, name: inRecipes[0],
            day: voiceDay(t, ctx.today), meal: /아침/.test(t) ? 'breakfast' : /점심/.test(t) ? 'lunch' : /저녁/.test(t) ? 'dinner' : null }));
        case 'expiry':
          if (/기한\s*(을|은|좀)?\s*(없애|지워|삭제|빼)/.test(t)) return out('expiry', Object.assign(extra, { names: inItems.slice(), clear: true }));
          if (/(줄여|앞당겨|당겨)/.test(t) && /(하루|이틀|사흘|나흘|일주일|\d+\s*일(?!\s*(로|까지)))/.test(t)) {
            var cut = /이틀/.test(t) ? 2 : /사흘/.test(t) ? 3 : /나흘/.test(t) ? 4 : /하루/.test(t) ? 1 : /일주일/.test(t) ? 7 : Number(t.match(/(\d+)\s*일/)[1]);
            return out('expiry', Object.assign(extra, { names: inItems.slice().sort(function (x, y) { return t.indexOf(x) - t.indexOf(y); }), extendDays: -cut }));
          }
          if (/(늘려|연장|미뤄|더\s*(줘|해))/.test(t)) {
            var ext = /이틀/.test(t) ? 2 : /사흘/.test(t) ? 3 : /하루/.test(t) ? 1 : /일주일/.test(t) ? 7 : Number((t.match(/(\d+)\s*일/) || [])[1]) || 1;
            return out('expiry', Object.assign(extra, { names: inItems.slice().sort(function (x, y) { return t.indexOf(x) - t.indexOf(y); }), extendDays: ext }));
          }
          // '대파랑 시금치 유통기한 금요일까지' → 둘 다 바꿔요(말한 순서대로)
          var expNames = inItems.slice().sort(function (x, y) { return t.indexOf(x) - t.indexOf(y); });
          return out('expiry', Object.assign(extra, { names: expNames, date: parseSpokenDate(t, ctx.today) }));
        case 'shop-add':
          if (!inItems.length && inPresets.length && /(곧|거의|슬슬)\s*떨어|떨어져\s*가/.test(t)) return out('shop-add', Object.assign(extra, { names: inPresets.slice(), low: true }));
          if (inItems.length && /(곧\s*떨어|슬슬\s*떨어|거의\s*다\s*(먹|마셨|썼|떨어)|(조금|쪼금|얼마\s*안|거의\s*안|한\s*(?:잔|컵|접시|줌|모금|숟갈|숟가락|스푼|그릇)|몇\s*(개|알|봉|병)?\s*안|별로\s*안)\s*남았(어|다|네|음)?\s*$|거의\s*(없어|없네|없다|떨어졌))/.test(t)) return out('shop-add', Object.assign(extra, { names: inItems.slice(), low: true }));
          // '주말에 양파 살 거야'처럼 말 전체가 이름이 되면 알아들은 재료 이름만 써요
          if (inPresets.length && /(살\s*거|살래|사야지|사야겠|사야\s*(돼|해))/.test(t) && namesFor().some(function (l) { return /\s(살|사야)/.test(l); })) return out('shop-add', Object.assign(extra, { names: inPresets.slice() }));
          return out('shop-add', Object.assign(extra, { names: shareEachAmount(namesFor(), raw).map(function (l) { return l.replace(/(\d+(?:\.\d+)?)\s*(키로|킬로)(그램)?/, '$1kg').replace(/(\d+(?:\.\d+)?)\s*그램/, '$1g').replace(/\s+(하나|한\s*개|두\s*개|좀|조금)?\s*더$/, '').replace(/\s+1\s*개$/, '').replace(/\s+([0-9.]+)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|알|판|줄|공기|컵|덩이|조각|kg|g)?\s*(만|정도|쯤|넣어|담아|추가)?\S*$/, function (m, n, u) { return u ? ' ' + n + u : ''; }); }).filter(Boolean).map(function (l) { return shopSaid(l, raw); }) }));
        case 'shop-remove': case 'shop-done':
          return out(intent, Object.assign(extra, { names: inShop.length ? inShop : namesFor() }));
        case 'spend':
          var kind = KIND_WORDS.filter(function (k) { return k[1].test(t); })[0];
          // '김치찌개 사 먹었어 9000원'·'짜장면 시켜 먹었어 8000원' → 재료 장보기가 아니라 외식·배달로 적어요.
          if (!kind && inRecipes.length && /(사\s*먹|시켜|배달|외식|먹고\s*왔)/.test(t)) {
            return out('spend', Object.assign(extra, { amount: amount, name: inRecipes[0] + (/(시켜|배달)/.test(t) ? ' 배달' : ' 외식'), foods: null, daysAgo: /그저께|그제/.test(t) ? 2 : /어제/.test(t) ? 1 : 0 }));
          }
          // '짜장면 배달 9000원'·'점심 김밥 4000원' → 무엇을 먹었는지 이름에 남겨요('짜장면 배달', '김밥 외식').
          if (kind && (kind[0] === '배달' || kind[0] === '외식')) {
            var dish = inRecipes[0] || t.split(/\s+/).filter(function (w) {
              // '나왔어'·'썼나'·'시켰대' 같은 말(동사)은 음식 이름이 아니에요.
              return /^[가-힣]{2,6}$/.test(w) && !/^(배달|외식)(으)?로$/.test(w) && !/(었|았|했|였|썼|왔|났|켰|샀|갔|겠)(어|다|나|네|지|음|대|래|던가|더라|을걸)?$/.test(w) && !/^(오늘|어제|그제|그저께|아침|점심|저녁|저녁밥|아침밥|밤|야식|배달|외식|시켜|시켜서|시켰어|시켰다|주문했어|식당|회식|배민|요기요|쿠팡이츠|먹었어|먹었다|먹었음|썼어|사\s*먹었어|먹고|우리|가족|친구랑|혼자|같이)$/.test(w) && !/(원|에서|으로|했어|었어|먹|썼)$/.test(w);
            })[0];
            if (dish && dish !== kind[0]) return out('spend', Object.assign(extra, { amount: amount, name: dish.indexOf(kind[0]) === 0 ? dish : dish + ' ' + kind[0], foods: null, daysAgo: /그저께|그제/.test(t) ? 2 : /어제/.test(t) ? 1 : 0 }));
          }
          var foodsAll = inItems.concat(inPresets).filter(function (n, i, arr) { return arr.indexOf(n) === i && !arr.some(function (m) { return m !== n && m.indexOf(n) >= 0 && t.split(n).length <= t.split(m).length; }); });
          // 말한 이름이 그대로 있으면 그것만: '돼지고기'에 '돼지고기 앞다리살'까지 넣지 않고, 그냥 '고기'를 돼지고기로 바꾸지 않아요.
          foodsAll = foodsAll.filter(function (n) {
            if (t.indexOf(n) >= 0) return true;
            return !(/고기/.test(n) && /(^|\s)고기/.test(t)) && !foodsAll.some(function (m) { return m !== n && t.indexOf(m) >= 0 && (n.indexOf(m) >= 0 || m.indexOf(n) >= 0); });
          }).sort(function (a, b) { return t.indexOf(a) - t.indexOf(b); });
          var foods = foodsAll.slice(0, 2);
          // '1500원씩 두 모' → 3000원
          var perM = foodsAll.length === 1 && amount ? t.match(/원\s*씩\s+(.+)$/) : null, perN = perM && voicePart(' ' + perM[1]);
          if (perN && perN.amount > 1) amount = amount * perN.amount; else perN = null;
          var spendName = null, bought = /(샀|사\s*왔|사왔|구매)/.test(t);
          // '고기 3만 2천원어치 샀어'처럼 목록에 없는 이름도 가계부에 남겨요.
          if (!kind && !foods.length && (bought || /(^|\s)(고기|생선|과일|나물|채소|야채|버섯)\s/.test(t))) {
            var before = t.match(/^(.*?)\s*(?:[0-9][0-9,.]*|[일이삼사오육칠팔구십백천만]+)\s*(?:[0-9만천백]|\s)*원/);
            var nmS = before ? before[1].replace(/(^|\s)(오늘|어제|그저께|그제|아까|방금|\S*에서)(?=\s|$)/g, ' ').replace(/\s(\d+(\.\d+)?|한|두|세|네|다섯)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|근|망|박스|kg|g|키로|그램)$/, '').replace(/\s+/g, ' ').trim() : '';
            if (/^[가-힣a-zA-Z]{2,8}( [가-힣a-zA-Z]{2,8})?$/.test(nmS) && !/(산\s*거|한\s*거|것|거|총|전부|다|합쳐서|모두|했어|장)$/.test(nmS)) spendName = nmS;
          }
          // '사과 5개 만 원에 샀어' → 냉장고에도 5개로 넣게 양을 붙여 둬요.
          var foodPos = foodsAll.map(function (n) { return { n: n, at: t.indexOf(n) }; }).sort(function (a, b) { return a.at - b.at; });
          var foodLines = foodPos.map(function (f, i) {
            var pq = perN || (f.at < 0 ? null : voicePart(' ' + t.slice(f.at + f.n.length, i + 1 < foodPos.length ? foodPos[i + 1].at : t.length).trim().replace(/(개|모|단|봉지|봉|팩|병|캔|통|마리|판|kg|g)에(?=\s)/, '$1').replace(/(이랑|랑|하고|와|과|,)$/, '')
              .replace(/(\d+(?:\.\d+)?|한|두|세|네|반)\s*근(?=\s|$)/, function (m0, k) { return ({ '반': 0.5, '한': 1, '두': 2, '세': 3, '네': 4 }[k] || Number(k)) * 600 + 'g'; })));
            if (!pq || !pq.amount) return f.n;
            if (pq.unit === '판' && /(계란|달걀)/.test(f.n)) return f.n + ' ' + pq.amount * 30 + '개';
            return f.n + ' ' + pq.amount + (pq.unit || '개');
          });
          return out('spend', Object.assign(extra, { amount: amount, name: kind ? kind[0] : foods.length ? foods.join('·') + (foodsAll.length > 2 ? ' 등' : '') + ' 장보기' : /(산|사\s*온|장\s*본)\s*(거|것|재료)|장\s*(보는|봐|보기|봤|본)/.test(t) ? '마트 장보기' : spendName ? spendName + ' 장보기' : '지출', foods: (!kind || /장보기/.test(kind[0])) && foodsAll.length && bought && !/(어제|그저께|그제|지난)/.test(t) ? foodLines : null, daysAgo: /그저께|그제/.test(t) ? 2 : /어제/.test(t) ? 1 : 0 }));
        case 'budget':
          return out('budget', Object.assign(extra, { amount: amount }));
        case 'recipe-shop': case 'recipe-can':
          var rr = (ctx.recipes || []).filter(function (x) { return x.name === inRecipes[0]; })[0];
          return out(intent, Object.assign(extra, { recipeId: rr ? rr.id : null, name: inRecipes[0] }));
        case 'recipe': case 'cook':
          var ckS = intent === 'cook' ? cookSkip(t, ctx) : null;
          if (ckS) { extra.skip = ckS.skip; inRecipes = [ckS.recipe]; }
          var r = (ctx.recipes || []).filter(function (x) { return x.name === inRecipes[0]; })[0];
          return out(intent, Object.assign(extra, { recipeId: r ? r.id : null, name: inRecipes[0] || '',
            read: intent === 'recipe' && /(읽어|하나씩|차례로|단계별|순서대로|요리\s*시작|시작하자|시작할게|같이\s*하자)/.test(t) }));
        case 'step':
          return out('step', Object.assign(extra, { op: /(그만|멈춰|꺼)/.test(t) ? 'stop' : /(이전|앞|전\s*단계|뒤로)/.test(t) ? 'prev' : /(처음|첫)/.test(t) ? 'first' : /(다시|뭐라고|한\s*번\s*더)/.test(t) ? 'repeat' : 'next' }));
        default:
          return out(intent || 'unknown', extra);
      }
    }
  }

  /** 음성: 가르친 말(최대 200개)과 최근 기록(최대 100개) */
  function normalizeVoice(raw) {
    var v = { learned: {}, log: [] };
    if (!raw || typeof raw !== 'object') return v;
    var INTENTS = /^(beyond|eat-pace|often-ask|servings-set|day-ahead|first-ask|store-pair|log-day|left-out|frozen-set|gone-ask|date-ask|date-list|plan-prep|plan-missed|each-ask|not-come|frozen-ask|swapped|same-lots|name-tidy|plan-shift|taste-fix|plan-pick|thaw-later|trash-how|tell-other|forgot-put|last-shop|order-cancel|log-fix|power-ask|price-check|move-ask|either-ask|plan-replace|plan-postpone|made-ask|recipe-mix|spend-fix|pick-how|dish-kind|festive|year-review|plan-only|plan-slots|meal-skip|shop-pick|shop-cost|shop-top|plan-exchange|plan-away|prep|ledger-view|shop-stock-all|add|opened-list|opened|today-ask|shop-swap|price-set|low-stock|low-list|low-off|when|incoming|keep-as-is|keep-how|wash-how|cook-how|kitchen-ask|buy-when|shop-keep|spend-kind|spend-undo|cook-time|shop-clear-done|substitute|plan-week|speak-rate|fav|fav-list|cook-ask|eat-out|shop-qty|memo-set|item-dup|spend-remove|plan-days|close|sort|item-open|item-ask|decline|sample-clear|spend-top|accept|another|step|rename|qty-set|timer|theme|plan-meals|plan-empty|text-big|text-normal|waste-ask|saved-ask|plan-shop|recipe-shop|recipe-can|price-ask|chat|repeat|item-remove|shop-done-all|recipe-new|fridge-switch|check|waste-expired|speak-on|speak-off|plan-set|today|list-ask|summary|shop-clear|move|spend-ask|expiry|plan-swap|plan-what|plan-cooked|eat|waste|freeze|search|shop-add|shop-remove|shop-done|shop-share|spend|budget|recommend|plan-make|recipe|cook|alerts|settings|undo|help|import|barcode|ledger-export|add-open|nav:(fridge|plan|recipes|shopping|stats))$/;
    Object.keys(raw.learned || {}).slice(0, 200).forEach(function (k) {
      var it = raw.learned[k];
      if (typeof k === 'string' && k.length <= 40 && typeof it === 'string' && INTENTS.test(it)) v.learned[k] = it;
    });
    if (Array.isArray(raw.log)) v.log = raw.log.filter(function (x) { return x && typeof x.text === 'string'; }).slice(-100).map(function (x) {
      return { text: x.text.slice(0, 120), intent: str(x.intent, 30), ok: !!x.ok, ts: Number(x.ts) || 0 };
    });
    return v;
  }

  /**
   * '두부 다 먹었고 대파 장보기에 넣어줘'처럼 한 번에 말한 여러 일을 나눠요.
   * 나눈 조각이 모두 알아들을 수 있는 말일 때만 나누고, 아니면 통째로 하나.
   */
  var CLAUSE_END = { '샀고': '샀어', '썼고': '썼어', '넣고': '넣어', '담고': '담아', '빼고': '빼', '얼리고': '얼려', '지우고': '지워', '버리고': '버려', '먹고': '먹었어', '마시고': '마셨어' };
  // '우유 다 먹어서 장보기에 넣어줘', '대파 샀으니까 냉장고에 넣어줘': 앞은 끝난 말로 바꿔 나눠요.
  var CLAUSE_SO = { '먹어서': '먹었어', '먹었으니까': '먹었어', '써서': '썼어', '썼으니까': '썼어', '마셔서': '마셨어', '마셨으니까': '마셨어', '떨어져서': '떨어졌어', '떨어졌으니까': '떨어졌어', '샀으니까': '샀어', '사왔으니까': '샀어', '사\u0020왔으니까': '샀어' };
  /**
   * 섞어 말한 문장을 나누기 전에 정리해요. 말하지 않은 재료까지 지우지 않게.
   * '우유 말고 두부 먹었어' → '두부 먹었어', '우유 먹었어 아니 두부 먹었어' → '두부 먹었어',
   * '두부는 먹었는데 우유는 상했어' → 두 문장, '우유 먹었는데 오이는 아직 있어' → '우유 먹었어'
   */
  function untangle(t, ctx) {
    if (!ctx) return t;
    t = t.replace(/^장보기\s*(?:목록)?\s*에\s*(\S+?)(?:도|이|가|은|는)?\s+(?:있어|있나|있니|들어\s*있어|있었나)(?:요)?\s*[?？]\s*$/, function (m0, w) { return /^(뭐|뭐뭐|무엇|몇|얼마나)$/.test(w) ? m0 : w + ' 장보기에 있어?'; });
    if (/[?？]/.test(t)) return t;
    var shop = ctx.shopping || [], mine = (ctx.items || []).map(function (i) { return i.name; }), s;
    // '양파 사지 마'·'양파는 집에 있어' → 장보기에 있던 거면 장보기에서 빼요
    s = /^(\S+?)(?:은|는|이|가)?\s+(?:사지\s*마|안\s*사도\s*돼|(?:집에|이미|벌써)\s*(?:많이\s*)?있어)(?:요|라|세요)?[\s.!~]*$/.exec(t);
    if (s && mentionedNames(s[1], shop).length && (/사지|안/.test(t) || !mentionedNames(s[1], mine).length)) return s[1] + ' 안 사도 돼';
    // '귤 사는 거 까먹지 마'·'귤 사라고 알려줘' → 귤 사야 돼
    s = /^(.+?)\s+(?:(?:사는|살)\s*(?:거|것)\s*(?:까먹지|잊지|잊어버리지)\s*(?:마|말아)\S*(?:\s*줘)?|사라고\s*(?:알려|말해|얘기해|해)\s*줘)[\s.!~]*$/.exec(t);
    if (s) return s[1] + ' 사야 돼';
    // '양파 대신 쪽파 샀어' → 쪽파를 샀고, 장보기의 양파는 이제 안 사도 돼요
    s = /^(\S+)\s+대신(?:에)?\s+(.+(?:샀|사\s*왔|사왔)\S*)$/.exec(t);
    if (s) return s[2] + (mentionedNames(s[1], shop).length || shop.some(function (n) { return n.indexOf(s[1] + ' ') === 0; }) ? '\n' + s[1] + ' 안 사도 돼' : '');
    // '김치찌개 끓일 거 사야 돼' → 김치찌개 재료 장보기에 넣기
    s = /^(\S+)\s+(?:끓일|만들|해\s*먹을|할)\s*(?:거|것|재료)\s*(?:좀\s*)?(?:사야|살래|사자)\S*(\s*(돼|되|해|겠|하)\S*)?[\s.!~]*$/.exec(t);
    if (s && (ctx.recipes || []).some(function (q) { return normalize(q.name).indexOf(normalize(s[1])) >= 0; })) return s[1] + ' 재료 장보기에 넣어줘';
    // '세제랑 휴지 사야 돼': 생활용품 이름 뒤의 '랑'·'하고'도 나눠요
    if (/(사야|샀|장보기|사\s*와|살\s*거)/.test(t)) t = t.replace(/(\S+?)(이랑|랑|하고|와|과)\s+(?=\S)/g, function (m0, w) { return (ctx.nonFood || []).indexOf(w) >= 0 ? w + ', ' : m0; });
    t = t.replace(/사야\s*(겠|될|할)(어|다|네|지|듯|것\s*같아|거\s*같아)(요)?/, '사야 돼')
      .replace(/\s+(큰|작은|싼|좋은|새)\s*(걸로|거로|것으로)\s+(?=(사야|사자|살래|사\s*와))/, ' ')
      .replace(/^(\S+?)(은|는|이|가)?\s+(하나|한\s*(개|모|팩|병|봉지?|통|캔))\s*밖에\s*(안\s*남았|없)(어|다|네)(요)?/, function (m0, a, b, c, u) { return a + ' ' + (u ? '한 ' + u : '하나') + ' 남았어'; });
    var names = (ctx.items || []).map(function (i) { return i.name; });
    (ctx.presets || []).forEach(function (p) { names.push(p.name); names = names.concat(p.aliases || []); });
    var has = function (x) { return mentionedNames(x, names).length > 0; };
    var DID = /(먹었|마셨|버렸|상했|썩었|얼렸|썼|해치웠|샀|사\s*왔|사왔|넣었)(어|다|음|네|지|거든|어요|습니다)?(요)?[\s.!~]*$/;
    var m = /^(?:아니\s+|아니야\s+)?(.+?)(?:이|가)?\s*(?:말고|아니고|아니라|아니었고)[,]?\s+(.+)$/.exec(t);
    if (m && DID.test(m[2]) && has(m[1]) && has(m[2]) && !DID.test(m[1]) && !/(지|거|것|게)$/.test(m[1])) t = m[2];
    m = /^(.+?(?:었|았|렸|셨|했|썼)(?:어|다|음)(?:요)?)[,.]?\s+(?:아니|아니다|아니야|아니아니|아\s*아니)[,.]?\s+(.+)$/.exec(t);
    if (m && DID.test(m[2]) && has(m[1]) && has(m[2]) && !/^\S+도\s/.test(m[2])) t = m[2];
    t = t.replace(/^((?:오늘|어제|방금|아까)\s+)?(?:장\s*(?:을\s*)?(?:봤는데|봐\s*왔는데|보고\s*왔는데)|마트\s*(?:에\s*)?(?:갔는데|다녀왔는데))[,]?\s+(?=.*(샀|사\s*왔))/, '$1');
    m = /^(.*?(?:먹|마시|마셨|버리|버렸|상했|썼|끓였|얼렸|샀)(?:었)?)는데[,]?\s+(.+)$/.exec(t);
    if (m && /(었|셨|렸|했|썼|였|샀)$/.test(m[1]) && has(m[1]) && has(m[2])) {
      if (/(아직|그대로|멀쩡|괜찮|남아\s*있)\S*(\s*(있|남았|남아)\S*)?[\s.!~]*$/.test(m[2]) && !DID.test(m[2])) t = m[1] + '어';
      else if (DID.test(m[2]) && !/^(맛|배|근데|왜)/.test(m[2])) t = m[1] + '어 그리고 ' + m[2];
    }
    return t.replace(/(끓였|구웠|볶았|줬|받았)고\s+(?=\S)/g, function (m0, v) { return v + '어 그리고 '; })
      .replace(/(버리고|먹고|먹어서|써서|쓰고)\s+(새\s*거|새\s*것|새\s*걸로|새로)\s+(?=(사야|사자|살래|사\s*줘))/, '$1 ')
      .replace(/(\S+)\s+(사고|사야\s*(?:되고|하고|돼고))\s+(?=.*(사야|사자|살\s*거))/g, '$1, ')
      .replace(/\s+(해동해서|해동시켜서|녹여서)\s+(?=.*(먹었|썼))/, ' ')
      .replace(/\s*(?:다\s*)?(먹었으면|썼으면|떨어졌으면)\s+(?=(장보기|사야))/, ' ');
  }

  var FIX_VERB = { '먹은': '먹었어', '마신': '마셨어', '버린': '버렸어', '상한': '상했어', '얼린': '얼렸어', '산': '샀어', '쓴': '썼어' };
  var FIX_NUM = { '하나': 1, '한': 1, '둘': 2, '두': 2, '셋': 3, '세': 3, '넷': 4, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
  /**
   * 방금 말한 일(last)을 바로잡는 말이면 고친 문장을 돌려줘요. 바로잡는 말이 아니면 null, 그냥 취소면 ''.
   * '두부 먹었어' 다음에 '두부 말고 우유였어' → '우유 먹었어', '먹은 거 아니고 버린 거야' → '두부 버렸어', '두 개 아니고 세 개야'
   */
  function voiceFix(text, last, ctx) {
    var t = String(text || '').replace(/[.!~,]+/g, ' ').replace(/\s+/g, ' ').trim();
    var l = String(last || '').replace(/[.!~]+\s*$/, '').trim();
    if (!t || !l || /[?？]/.test(t)) return null;
    var names = [];
    ((ctx && ctx.items) || []).forEach(function (i) { names.push(i.name); });
    ((ctx && ctx.presets) || []).forEach(function (p) { names.push(p.name); names = names.concat(p.aliases || []); });
    var known = function (w) { return mentionedNames(w, names).length > 0; };
    var VERB = /(먹었|마셨|버렸|상했|얼렸|썼|샀|넣었)(어|다|음)?(요)?$/;
    var lv = VERB.exec(l);
    // 앞말 속 낱말 하나를 바꿔 끼우기(낱말 처음에서만). 받침이 달라지면 조사도 맞춰요.
    var swap = function (a, b) {
      var at = (' ' + l).indexOf(' ' + a);
      if (!a || at < 0) return null;
      var tail = l.slice(at + a.length), j = /^(을|를|은|는|이|가)(?=\s|$)/.exec(tail);
      if (j) { var pr = { '을': ['을', '를'], '를': ['을', '를'], '은': ['은', '는'], '는': ['은', '는'], '이': ['이', '가'], '가': ['이', '가'] }[j[1]]; tail = josa(b, pr[0], pr[1]) + tail.slice(1); }
      return l.slice(0, at) + b + tail;
    };
    // '두부 먹은 거 취소하고 우유 먹은 걸로 해줘' / '두부 먹은 거 취소'
    var m = /^(?:(.+?)\s+)?(먹은|마신|버린|상한|얼린|산|쓴)\s*(?:거|것|건)\s*(?:는|은)?\s*(?:취소|되돌려|없던\s*걸로)\S*(?:\s*(?:해\s*줘|줘|하고))?(?:\s+(.+?)\s+(먹은|마신|버린|상한|얼린|산|쓴)\s*(?:걸로|거로|것으로|거야)(?:\s*(?:해\s*줘|바꿔\s*줘|해|부탁해))?)?(?:요)?$/.exec(t);
    if (m) {
      if (m[1] && l.indexOf(m[1].replace(/(을|를|은|는)$/, '')) < 0) return null;
      return m[3] ? m[3] + ' ' + FIX_VERB[m[4]] : '';
    }
    // '먹은 거 아니고 버렸어'·'먹은 게 아니라 버린 거야' → 재료는 그대로, 한 일만 바꿔요
    m = /^(?:아니\s+)?(?:(\S+)\s+)?(먹은|마신|버린|상한|얼린|산|쓴)\s*(?:거|게|것|것이)\s*(?:아니고|아니라|말고)\s+(?:(먹은|마신|버린|상한|얼린|산|쓴)\s*(?:거|것)(?:야|예요|에요|임|였어)?|((?:먹었|마셨|버렸|상했|얼렸|샀|썼)(?:어|다|음)?(?:요)?))$/.exec(t);
    if (m) return lv && (!m[1] || l.indexOf(m[1].replace(/(을|를|은|는)$/, '')) >= 0) ? l.slice(0, lv.index) + (m[3] ? FIX_VERB[m[3]] : m[4]) : null;
    var a, b;
    m = /^(?:(?:아니|아니야|잘못\s*말했어)\s+)?(.+?)(?:이|가)?\s*(?:말고|아니고|아니라)\s+(.+)$/.exec(t);
    if (m) { a = m[1]; b = m[2]; } else {
      // '아니 우유'·'잘못 말했어 우유야': 앞말에 재료가 하나일 때만
      m = /^(?:아니|아니야|아니\s*아니|잘못\s*말했어|잘못\s*말했네)\s+(\S+)$/.exec(t);
      var had = m ? mentionedNames(l, names) : [];
      if (!m || had.length !== 1 || l.indexOf(had[0]) < 0) return null;
      a = had[0]; b = m[1];
    }
    // 끝에 같은 동사를 또 말했으면 떼고 봐요('두부 말고 우유 먹었어'). 다른 동사면 새로 하는 말이에요.
    var bv = VERB.exec(b);
    if (bv) { if (!lv || lv[1] !== bv[1] || bv.index < 2) return null; b = b.slice(0, bv.index).trim(); }
    else b = b.replace(/(이었어|였어|이에요|예요|이야|야|임|요)$/, '').trim();
    if (!b || b.split(' ').length > 3 || /(줘|까|자|래)$/.test(b)) return null;
    b = b.replace(/(을|를)$/, '');
    var NUM = /^(\d+(?:\.\d+)?|하나|둘|셋|넷|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(개|모|팩|병|봉지|봉|통|캔|단|마리|알|장|g|그램|kg|키로)?$/;
    var na = NUM.exec(a), nb = NUM.exec(b);
    if (na || nb) {
      if (!na || !nb) return null;
      var val = function (x) { return FIX_NUM[x[1]] || Number(x[1]); };
      var unit = nb[2] || na[2] || '개', put = val(nb) + unit, hit = null;
      l.replace(/(^|\s)(\d+(?:\.\d+)?|하나|둘|셋|넷|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(개|모|팩|병|봉지|봉|통|캔|단|마리|알|장|g|그램|kg|키로)?(?=\s|$)/g, function (m0, sp, n, u, at) { if (!hit && val([0, n]) === val(na)) hit = [at + sp.length, m0.length - sp.length, u]; return m0; });
      if (hit) return l.slice(0, hit[0]) + val(nb) + (nb[2] || hit[2] || unit) + l.slice(hit[0] + hit[1]);
      // 수를 말하지 않았던 일이면 동사 앞에 넣어요: '두부 샀어' → '두부 2모 샀어'
      return lv && !/\d/.test(l) ? l.slice(0, lv.index).replace(/(^|\s)다\s*$/, '$1').trim() + ' ' + put + ' ' + l.slice(lv.index) : null;
    }
    if (/까지$/.test(b) && !/까지$/.test(a)) b = b.replace(/까지$/, '');
    if (known(a) !== known(b)) return null;
    return swap(a, b);
  }

  /** '우유는 1월 5일까지고 두부는 내일까지야': 재료마다 기한이 다르면 하나씩 나눠요. 아니면 null. */
  function splitExpiries(t, ctx) {
    if (!ctx || !ctx.today || /[?？]|(언제|며칠|알려|보여|뭐|먹을|먹자|해\s*먹|식단|요리|알림)/.test(t)) return null;
    var names = (ctx.items || []).map(function (i) { return i.name; });
    (ctx.presets || []).forEach(function (p) { names.push(p.name); names = names.concat(p.aliases || []); });
    var DATE = '(?:(?:20)?\\d{2}\\s*년\\s*)?\\d{1,2}\\s*월\\s*(?:\\d{1,2}\\s*일|말|중순|초)|\\d{1,2}\\s*일(?=\\s*까지)|오늘|내일|모레|글피|(?:(?:이번|다음|담)\\s*주\\s*)?[월화수목금토일]요일|(?:이번|다음|담)\\s*(?:주말|주|달\\s*말)|(?:이달|월)\\s*말|일주일|열흘|보름|한\\s*달';
    var re = new RegExp('(' + DATE + ')\\s*(까지)?(?:이고|고|이며|며|이랑|이야|야|이에요|예요|인데|,)*(?=\\s|$)', 'g');
    var segs = [], at = 0, m;
    while ((m = re.exec(t))) { segs.push({ head: t.slice(at, m.index).trim(), date: m[1], till: !!m[2] }); at = re.lastIndex; }
    if (segs.length < 2) return null;
    var tail = t.slice(at).trim(), buyTail = /^(인\s*(거|걸|것)\s*)?(로\s*)?(샀어|샀다|사\s*왔어|사왔어|넣어\s*줘|넣어|넣었어|추가해\s*줘|추가)(요)?[.!~]*$/.test(tail);
    if (tail && !buyTail && !/^((이|로|으로)?\s*(야|이야|에요|예요|바꿔\s*줘|바꿔|해\s*줘|맞춰\s*줘|고쳐\s*줘))[.!~]*$/.test(tail)) return null;
    // '우유 두 팩이랑 두부 샀는데 우유는 …' 앞에서 산 것과 양
    var bought = /^(.*?)\s*(샀는데|샀고|샀어|사\s*왔는데|사왔는데|사\s*왔어|넣었는데|넣을\s*건데)[,.]?\s+(?=\S)/.exec(segs[0].head), first = '';
    if (bought) { first = bought[1]; segs[0].head = segs[0].head.slice(bought[0].length); }
    if (!segs.every(function (g, i) {
      g.head = g.head.replace(/^(그리고|또)\s+/, '').replace(/\s*(의\s*)?(유통\s*기한|소비\s*기한|기한)\s*(은|는|이|을)?\s*$/, function () { g.key = true; return ''; }).trim();
      g.names = mentionedNames(g.head, names);
      return g.names.length && !/(먹|버리|얼려|버렸|얼렸|옮)/.test(g.head);
    })) return null;
    if (!segs.some(function (g) { return g.till || g.key; })) return null;
    var buy = !!bought || buyTail;
    var out = segs.map(function (g) {
      var head = g.names.indexOf(g.head) >= 0 ? g.head : g.head.replace(/(은|는|이|가)$/, ''); // '오이'의 '이'는 떼지 않아요
      if (bought) {
        var am = new RegExp(g.names[0] + '\\s*((?:\\d+(?:\\.\\d+)?|한|두|세|네|다섯|여섯|열)\\s*(?:개|모|봉지|봉|팩|병|캔|통|마리|단|포기|송이|판|망|g|kg|L|ml))').exec(first);
        if (am && g.names.length === 1) head = g.names[0] + ' ' + am[1];
      }
      return head + ' 유통기한 ' + g.date + '까지' + (buy ? ' 샀어' : '');
    });
    if (bought) {
      // 산 것 중 기한을 따로 말하지 않은 재료
      var told = segs.reduce(function (a, g) { return a.concat(g.names); }, []);
      var rest = first.split(/\s*(?:,|이랑\s|랑\s|하고\s|와\s|과\s|그리고\s)\s*/).filter(function (w) { var x = mentionedNames(w, names); return x.length && !x.some(function (n) { return told.indexOf(n) >= 0; }); });
      if (rest.length) out.unshift(rest.join(', ') + ' 샀어');
    }
    return out.every(function (x) { var z = parseVoiceCommand(x, ctx); return z.intent === (/샀어$/.test(x) ? 'add' : 'expiry'); }) ? out : null;
  }

  /** 지난 일의 '2주 전'·'한 달 전'·'지난 주말'을 날짜로 셀 수 있는 말로('14일 전'·'12월 26일'). 묻는 말은 그대로 둬요. */
  function plainAgo(text, today) {
    var t = String(text || '');
    if (!today || !/[가-힣]/.test(t) || /뭐|뭘|얼마|언제|몇|[?？]/.test(t) || !/(?:샀|왔|먹었|버렸|뜯었|얼렸|만들었|썼|했|넣었|땄)(?:어|어요|다|음|네)?[.!~]*$|산 .+ 넣어/.test(t)) return t;
    var N = { '한': 1, '두': 2, '세': 3, '네': 4 }, num = function (n) { return N[n] || Number(n); };
    t = t.replace(/(^|\s)([1-8]|한|두|세|네) ?주(?:일)? 전/, function (a, s, n) { return s + num(n) * 7 + '일 전'; })
      .replace(/(^|\s)(1|한) ?달 전/, function (a, s) { return s + '30일 전'; });
    var dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7;
    return t.replace(/(^|\s)(?:(지난|저번) ?(?:주 ?)?)?주말에(?=\s)/, function (a, s, last) {
      if (!last && dow >= 5) return a;
      var d = addDays(today, 5 - dow - 7);
      return s + Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일에';
    });
  }

  var VAGUE_DAY = '(지난 ?주|저번 ?주|지난 ?달|저번 ?달|며칠 ?전|몇 ?일 ?전|얼마 ?전|저번|요전|(?:지난 ?|작년 ?|올해 ?)?[0-9]{1,2}월(?! ?[0-9]))(?:에)?';

  /** '우유랑 두부 사고 계란은 버렸어' → '… 샀고 …': 이미 한 일일 때만요('사고 싶어'·'사고 두부도 사야 돼'는 그대로). */
  function boughtAnd(text) {
    var t = String(text || '');
    if (!/(?:샀|왔|먹었|버렸|뜯었|얼렸|만들었|썼|했|넣었)(?:어|어요|다|음)?[.!~]*$/.test(t)) return t;
    return t.replace(/([가-힣0-9]) (?:사고|사 ?오고)(?:서|는)?,? (?!싶|나서|있|말|팔)/g, '$1 샀고 ');
  }

  /** 산 날이 흐려 기한을 셀 수 없는 말('지난주에 우유 샀어'·'며칠 전에 산 우유 넣어 줘'·'시금치 지난주에 산 거야') → 언제쯤인지 물어요. */
  function buyWhen(text, ctx) {
    if (!ctx || !ctx.presets || !ctx.today) return null;
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[.!~]+$/, '').trim(), m, w, tail, food = '', plain = '', made = false;
    if ((m = new RegExp('^' + VAGUE_DAY + ' (산 .+ 넣어(?: ?줘| ?줘요| ?주세요)?|산 .+ 넣었어요?)$').exec(t))) { w = m[1]; tail = m[2]; plain = tail.slice(2); }
    else if ((m = new RegExp('^(.+?)(?:은|는)? ' + VAGUE_DAY + ' (산 ?(?:거|것|건)(?:야|예요|이야|이에요|임)?)$').exec(t))) { w = m[2]; tail = m[1] + ' ' + m[3]; food = m[1]; }
    else if ((m = new RegExp('^' + VAGUE_DAY + ' (.+ 샀고 .+)$').exec(t))) { w = m[1]; tail = plain = m[2]; }
    else if ((m = new RegExp('^(?:(.+) )?' + VAGUE_DAY + ' (?:(.+) )?(샀어요?|샀다|샀음|사 ?왔어요?|담갔어요?)$').exec(t)) && (m[1] ? !m[3] : m[3])) { w = m[2]; tail = plain = (m[1] || m[3]) + ' 샀어'; made = /^담/.test(m[4]); }
    if (!w || /뭐|언제|몇|얼마(?! ?전)/.test(tail)) return null;
    w = w.replace(/\s/g, '');
    var names;
    if (food) {
      var set = parseVoiceCommand(food + ' 3일 전에 산 거야', ctx);
      if (set.intent !== 'bought-set') return null;
      names = set.names;
    } else {
      var cmds = splitVoice(plain, ctx).map(function (x) { return x.intent ? x : parseVoiceCommand(x, ctx); });
      if (!cmds.length || cmds.length > 1 && !/샀고/.test(plain)) return null;
      var got = function (c) { return c.intent === 'add' ? c.lines || [] : c.intent === 'spend' ? c.foods || [] : []; };
      if (!got(cmds[0]).length) return null;
      names = cmds.reduce(function (a, c) { return a.concat(got(c)); }, []);
    }
    var dow = (new Date(ctx.today + 'T00:00:00Z').getUTCDay() + 6) % 7, picks;
    var day = function (d) { return Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일에'; };
    if (/주$/.test(w)) picks = [['초', 0], ['중반', 3], ['끝', 5]].map(function (p) { return ['지난주 ' + p[0], day(addDays(ctx.today, p[1] - dow - 7))]; });
    else if (/\d월$/.test(w)) {
      w = w.replace(/^\D+/, '');
      // '3월에 쌀 샀어' → 가장 가까운 지난 3월
      var vm = Number(w.slice(0, -1)), vy = Number(ctx.today.slice(0, 4)) - (vm > Number(ctx.today.slice(5, 7)) ? 1 : 0);
      if (vm < 1 || vm > 12) return null;
      picks = [['초', '05'], ['중순', '15'], ['말', '25']].filter(function (p) { return vy + '-' + pad(vm) + '-' + p[1] < ctx.today; }).map(function (p) { return [vm + '월 ' + p[0], vm + '월 ' + Number(p[1]) + '일에']; });
      if (!picks.length) return null;
    }
    else if (/달$/.test(w)) { var pm = addDays(ctx.today.slice(0, 8) + '01', -1).slice(0, 8); picks = [['초', '05'], ['중순', '15'], ['말', '25']].map(function (p) { return ['지난달 ' + p[0], day(pm + p[1])]; }); }
    else picks = [3, 5, 10].map(function (n) { return [n + '일 전', n + '일 전에']; });
    if (made) { tail = tail.replace(/샀어$/, '담갔어'); plain = ''; }
    return { intent: 'buy-when', names: names, made: made || undefined, picks: picks.map(function (p) { return [p[0], food ? food + ' ' + p[1] + ' ' + tail.slice(food.length + 1) : p[1] + ' ' + tail]; }), plain: plain, text: String(text).trim() };
  }

  /** '어제 산 우유 넣어 줘' → 산 날을 어제로 적어 넣기. */
  function boughtPut(text, ctx) {
    var m = ctx && ctx.today && /^(.{2,12}?) 산 (.+ 넣(?:어(?: ?줘| ?줘요| ?주세요)?|었어요?))[.!~]*$/.exec(String(text || '').trim());
    var at = m && pastDate(m[1] + ' 샀어', ctx.today);
    if (!at || at >= ctx.today || pastDate(m[2], ctx.today)) return null;
    var r = splitVoice(m[2], ctx);
    if (r.length !== 1) return null;
    r = r[0].intent ? r[0] : parseVoiceCommand(r[0], ctx);
    return r.intent === 'add' && (r.lines || []).length ? Object.assign({}, r, { at: at, text: String(text).trim() }) : null;
  }

  /**
   * 한 재료에서 얼마를 빼고 한 일: '계란 세 개 빼고 다 버렸어' → 세 개 남음, '식빵 네 쪽 빼고 다 얼렸어' → 네 쪽만 두고 얼리기.
   * '계란 빼고 다 있어'는 계란을 냉장고에서 빼라는 말이 아니고, '유통기한 지난 거 다 버렸어'는 지난 재료를 모두 버린 말이에요.
   */
  function keepSome(text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[.!~]+$/, '').trim(), m;
    if (/[?？]/.test(t)) return null;
    if (/^(?:(?:유통 ?기한|소비 ?기한|기한|날짜)(?:이|가)? ?(?:지난|넘은|지나버린)|상한|썩은|지난) ?(?:거|것|재료|음식)(?:들)?(?:은|는|을|를)? ?(?:(?:다|전부|모두|싹) )?(?:버렸|치웠|정리했|갖다 ?버렸|내다 ?버렸)(?:어|어요|다|음)$/.test(t)) return { intent: 'waste-expired', text: t };
    if (/^\S+(?:이랑 \S+|랑 \S+|하고 \S+)*(?:만)? ?(?:빼고|말고|제외하고)(?:는)? (?:다|전부|모두) (?:있어|있어요|있음|남았어|남아 있어)$/.test(t)) return { intent: 'unknown', text: t };
    m = /^(\S+(?: \S+)??)(?:은|는|이|가|을|를)? (반|(?:[0-9]+(?:\.[0-9]+)?|한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)(?: ?(?:개|알|모|팩|봉지|봉|병|캔|장|단|마리|통|조각|줄|송이|포기|판|토막|덩이|인분|쪽|뿌리|대|점|g|그램|kg|ml))?)(?:만|은|는)? ?(?:빼고|말고|제외하고|남기고|남겨 ?두고|놔두고)(?:는)? (?:(?:나머지(?:는|를)?|다|전부|모두|싹|몽땅) )+(.+)$/.exec(t);
    if (!m) return null;
    var it = (ctx.items || []).filter(function (x) { return x.name === m[1] || x.name === m[1].replace(/(은|는|이|가|을|를)$/, ''); })[0];
    if (!it) return null;
    var part = voicePart(' ' + m[2]);
    if (!part) return null;
    if (/^(?:얼렸|얼려|냉동했|냉동실(?:에|로|으로)? ?(?:넣|옮|보냈|뒀))/.test(m[3])) return { intent: 'freeze', done: /렸|했|었|겼|냈|뒀/.test(m[3]), part: part.half ? part : Object.assign({}, part, { keep: true }), names: [it.name], text: t };
    if (!/^(?:먹었|먹음|마셨|썼|버렸|삶았|구웠|볶았|쪘|해치웠|나눠 ?줬|줬)/.test(m[3])) return null;
    if (part.half) return { intent: /^버렸/.test(m[3]) ? 'waste' : 'eat', half: true, names: [it.name], text: t };
    return { intent: 'qty-set', names: [it.name], qty: part.amount, unit: part.unit || null, wasted: /^버렸/.test(m[3]) || undefined, text: t };
  }

  /**
   * '나머지'·'남은 거'가 가리키는 재료를 붙여요: '두부 반 모 쓰고 남은 거 얼렸어' → ['두부 반 모 썼어', '두부 다 얼렸어'].
   * '나머지는 다 버렸어'처럼 앞말이 없으면 방금 말한 재료 하나로 알아들어요. 모르면 어느 재료인지 물어봐요.
   */
  function restOf(text, ctx) {
    if (!ctx || !ctx.items) return null;
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[.!~]+$/, '').trim(), m;
    var REST = '(?:나머지|남은 ?거|남은 ?것|남은 ?건|남은 ?걸)(?:은|는|을|를)? (?:(?:그냥|다|전부|모두|싹|몽땅) )*';
    var ACT = '((?:먹었|마셨|썼|버렸|얼렸|냉동했|냉동실(?:에|로|으로)? ?(?:넣었|옮겼|보냈)|얼려 ?(?:놨|뒀|놓았|두었|줘)|냉동실(?:에|로|으로)? ?(?:넣어|옮겨|보내) ?줘?)(?:어|어요|다|음|지|습니다)?(?:요)?)';
    var act = function (a) { return /^(?:얼|냉동)/.test(a) ? (/(줘|넣어|옮겨|보내)요?$/.test(a) ? '얼려 줘' : '얼렸어') : /^버/.test(a) ? '버렸어' : /^마/.test(a) ? '마셨어' : /^썼/.test(a) ? '썼어' : '먹었어'; };
    var name = function (n) {
      n = [n, n.replace(/(은|는|이|가|을|를)$/, '')];
      for (var i = 0; i < 2; i++) if (ctx.items.some(function (x) { return x.name === n[i]; })) return n[i];
      return null;
    };
    if ((m = new RegExp('^' + REST + ACT + '$').exec(t))) {
      var last = (ctx.lastNames || []).map(name).filter(Boolean);
      if (last.length === 1) return [last[0] + ' 다 ' + act(m[1])];
      return [{ intent: 'chat', kind: 'which', example: (last[0] || (ctx.items[0] || {}).name || '두부') + ' ' + act(m[1]), text: t }];
    }
    m = new RegExp('^(\\S+(?: \\S+)??) (?:(반|절반|조금|[0-9]+(?:\\.[0-9]+)? ?[a-zA-Z가-힣]{1,3}|(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|반) ?[가-힣]{1,2}|하나|둘|셋|넷)(?:만|은|는|을|를)? )?' +
      '(?:(?:상해서|썩어서|구워|볶아|삶아|쪄|데쳐|부쳐|끓여|요리에|찌개에|국에|반찬에) ?)?(먹|마시|쓰|버리|얼리)고(?:는|서)? ' + REST + ACT + '$').exec(t);
    var it = m && name(m[1]);
    if (!it) {
      // 냉장고에 없던 재료면 남아서 얼린 것만 넣어요('식빵 두 쪽 먹고 나머지는 얼렸어' → 식빵을 냉동실에)
      var nm = m && /^얼/.test(act(m[4])) ? m[1].replace(/(은|는|을|를)$/, '') : '';
      return nm && (ctx.presets || []).some(function (p) { return p.name === nm; }) ? [nm + ' ' + act(m[4])] : null;
    }
    var first = { '먹': '먹었어', '마시': '마셨어', '쓰': '썼어', '버리': '버렸어', '얼리': '얼렸어' }[m[3]];
    return (m[2] ? [it + ' ' + m[2] + ' ' + first] : []).concat(it + ' 다 ' + act(m[4]));
  }

  /** 남은 양을 세는 말로: '식빵 네 쪽 남았어'·'네 쪽 남았어'(방금 말한 재료) → { intent: 'qty-set', names: ['식빵'], qty: 4, unit: '쪽' } */
  function leftQty(text, ctx) {
    if (!ctx || !ctx.items || !ctx.items.length) return null;
    var t = String(text || '').replace(/[.!~]+$/, '').trim();
    var m = /^(?:(\S+(?: \S+)??)(?:은|는|이|가)? )??(?:(?:이제|지금|아직|한|1) ?(?:봉지|봉|팩|통|단)?에? )?([0-9]+(?:\.[0-9]+)?|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(쪽|토막|뿌리|가닥|대|덩어리|톨|점|포|꼬치|인분|잎|장|조각|개|알|잔|컵)(?:만|정도|쯤|밖에)? ?(?:남았어|남았어요|남았다|남았네|남았음|남음|남아 있어|남아 있어요|안 남았어|안 남았어요|없어|없어요)?$/.exec(t);
    if (!m || !/(남|밖에 ?없|이제 )/.test(t) || (/없어/.test(t) && !/밖에/.test(t))) return null;
    var said = m[1] ? m[1].replace(/(은|는|이|가)$/, '') : '', has = function (n) { return ctx.items.filter(function (x) { return x.name === n; })[0]; };
    var it = said ? has(m[1]) || has(said) : (ctx.lastNames || []).length === 1 ? has(ctx.lastNames[0]) : null;
    if (!it && said) {
      var like = ctx.items.filter(function (x) { return String(x.name).split(' ').indexOf(said) >= 0; });
      if (like.length === 1) it = like[0];
    }
    if (!it && said) {
      // '돼지고기 계란 두 개 남았어': 양은 바로 앞 재료(계란)의 것이에요.
      var ws = said.split(' ');
      if (ws.length === 2 && has(ws[0]) && has(ws[1])) it = has(ws[1]);
    }
    if (!it) return null;
    var n = parseFloat(m[2]) || KO_NUM[m[2]], u = m[3];
    if (/^(잔|컵)$/.test(u)) {
      // '우유 한 컵 남았어'는 거의 다 먹은 것으로 봐요(장보기에 적기). 두 컵부터는 ml로 적어요.
      if (n < 2) return null;
      n *= 200; u = 'ml';
      if (it.unit === 'L') { n = n / 1000; u = 'L'; }
    }
    return n > 0 ? { intent: 'qty-set', names: [it.name], qty: n, unit: u, text: t } : null;
  }

  /** 하지 않은 일·모르는 일: '누가 뜯었어'·'뜯었어야 했는데'·'못 얼렸어'를 한 일로 적지 않아요. */
  function notDone(text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[.!~?？]+$/, '').trim();
    var OPEN = '(?:뜯|땄|개봉했|따|개봉하)', m, as = '';
    if ((m = new RegExp('^(.+?)(?:은|는|이|가)? (?:아직 )?(?:안 (?:뜯은|딴|개봉한) ?(?:거|것|상태)(?:야|예요|이야|이에요|임)?|(?:뜯은|딴|개봉한) ?(?:거|게|것) ?아니(?:야|에요|예요|거든)?|' + OPEN + '지 ?(?:않았|못했)(?:어|어요|다)|못 (?:뜯었|땄|개봉했)(?:어|어요|다)|새 ?거(?:야|예요)|새것(?:이야|이에요))$').exec(t))) as = '안 뜯었어';
    else if ((m = /^(.+?)(?:은|는|을|를)? (?:누가 (?:뜯었|땄|개봉했)(?:어|어요|지|지요|대|을까|나)|(?:뜯었|땄|개봉했)는지 ?(?:모르겠|몰라|기억).*)$/.exec(t))) as = '언제 뜯었어';
    else if ((m = /^(.+?)(?:은|는|을|를)? 못 (?:얼렸)(?:어|어요|다)$/.exec(t))) as = '안 얼렸어';
    else if ((m = /^(.+?)(?:은|는|을|를)? (?:다 |미리 |빨리 |먼저 )?(?:뜯었|땄|개봉했|마셨|썼|얼렸|버렸|먹었)(?:으면 ?(?:좋겠|좋았|했)|어야 ?(?:했|됐|하는)).*$/.exec(t))) as = '있어?';
    // '먹었어야 했는데 버렸어' → 정말 한 일은 뒷말이에요.
    var but = as === '있어?' && /^(.+?)(?:은|는|을|를)? [^ ]+었어야 ?(?:했|됐|하)는데,? (.+)$/.exec(t);
    if (but) as = but[2];
    if (!as || !/^[^ ]+(?: [^ ]+)?$/.test(m[1])) return null;
    var r = parseVoiceCommand(m[1] + ' ' + as, ctx);
    return (but ? r.intent !== 'unknown' : /^(?:opened|opened-ask|search)$/.test(r.intent)) && (r.names || []).length ? Object.assign({}, r, { text: String(text).trim() }) : null;
  }

  /** 양을 말하는 여러 방식을 하나로: '200미리' → '200ml', '계란 한 줄' → '계란 10개', '계란 둘 샀어' → '계란 두 개 샀어'. */
  function qtySay(text, ctx) {
    var t = String(text || '').replace(/(\d) ?(?:미리리터|밀리리터|미리|밀리|씨씨|cc)(?![가-힣]*일)(?=[^가-힣]|$|만|정도|쯤|를|짜리)/g, '$1ml').replace(/(\d) ?그람/g, '$1그램');
    if (!ctx || !ctx.presets) return t;
    var N = { '한': 1, '두': 2, '세': 3, '네': 4, '1': 1, '2': 2, '3': 3, '4': 4 };
    if (!(ctx.items || []).some(function (x) { return /(계란|달걀)/.test(x.name) && x.unit === '줄'; })) {
      t = t.replace(/(계란|달걀|유정란|메추리알)(은|는|을|를)? (한|두|세|네|[1-4]) ?줄(?=\s|$|이랑|랑|하고|만)/g, function (a, f, j, n) { return f + (j || '') + ' ' + N[n] * 10 + '개'; });
    }
    // '식빵 두 쪽 냉동실에 넣었어' → '식빵 2쪽': 한 봉지로 적히지 않게.
    if (/(샀|사 ?왔|넣었|넣어|받았|얻었)/.test(t)) t = t.replace(/ (한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(쪽|토막|뿌리|대|알|톨|점|덩이|덩어리|꼬치|인분|조각|장)(?=\s|$|이랑|랑|하고|만|씩)/g, function (a, n, u) { return ' ' + KO_NUM[n] + u; });
    var F = { '둘': '두', '셋': '세', '넷': '네', '다섯': '다섯', '여섯': '여섯', '일곱': '일곱', '여덟': '여덟', '아홉': '아홉', '열': '열' };
    return t.replace(/(^|\s)([가-힣]+) (둘|셋|넷|다섯|여섯|일곱|여덟|아홉|열)(이랑|랑|하고)?(?= (?:샀|사 ?왔|사야|사 ?줘|넣어|넣었|추가|담아|주문)|이랑|랑|하고)/g, function (a, s, f, n, j) {
      return foodPreset(f, ctx.presets) ? s + f + ' ' + F[n] + ' 개' + (j || '') : a;
    });
  }

  // 혼자서는 재료 이름이 아닌 말: 언제나 앞말에 붙여요('마늘 장아찌').
  var TAIL_ALWAYS = /^(?:말랭이|자반|볶음|조림|무침|장아찌|겉절이|무국|미역국|젓갈|차)$/;
  // 혼자서도 재료인 말: 두 낱말만 말했을 때, 흔한 상품 이름이면 붙여요('딸기 우유'). 여럿을 늘어놓으면 따로예요('딸기 우유 두부').
  var FRUIT = '딸기|바나나|블루베리|복숭아|포도|사과|망고|멜론|키위|체리|레몬|유자|오렌지';
  var TAIL_PAIR = {
    '돈까스': '치즈|고구마|생선|등심|안심|고기', '돈가스': '치즈|고구마|생선|등심|안심|고기', '우유': '딸기|초코|바나나|커피|멜론|흑임자', '요거트': FRUIT, '요구르트': FRUIT,
    '쿠키': '버터|초코|아몬드|땅콩|계란', '과자': '두부|쌀|계란|새우|감자|고구마|양파|옥수수|김', '케이크': FRUIT + '|치즈|고구마|초코|당근|크림|쌀|녹차', '아이스크림': FRUIT + '|녹차|초코|우유|커피|옥수수|팥',
    '소시지': '닭가슴살|치즈|마늘|김치', '햄': '마늘|닭가슴살', '참치': '고추|야채|김치', '스테이크': '연어|소고기|돼지고기|두부|닭가슴살|참치', '피클': '오이|무|고추|양파', '김치': '오이|파|갓|배추|열무|총각|부추|깻잎|고구마줄기',
    '국수': '쌀|메밀|도토리|잔치', '떡': '쌀|꿀|콩|쑥|치즈', '녹차': '현미', '식빵': '버터|옥수수|밤|통밀|쌀', '소스': '굴|칠리|토마토|크림|마늘|간장|고추장|참깨', '호떡': '꿀|씨앗|치즈'
  };

  /** '치즈 돈까스 샀어' → '치즈돈까스 샀어'. 먹었다·버렸다는 그 이름의 재료가 냉장고에 있을 때만요. */
  function gluePair(text, ctx) {
    if (!ctx || !ctx.presets) return text;
    var w = String(text || '').trim().split(/\s+/), J = /(?:이랑|랑|하고|은|는|이|가|을|를|도)$/;
    var buy = /(?:샀|사 ?왔|사야|사 ?줘|사 ?와|담아|넣어|넣었|추가|적어|살 거|주문|시켰)[가-힣 ]*[.!~]*$/.test(text);
    var known = function (x) { return !!foodPreset(x, ctx.presets) || (ctx.items || []).some(function (it) { return it.name === x; }); };
    for (var i = 1; i < w.length; i++) {
      var head = w[i], a = w[i - 1], bare = head;
      if (!TAIL_ALWAYS.test(bare) && !TAIL_PAIR[bare]) bare = head.replace(J, '');
      var always = TAIL_ALWAYS.test(bare) && /^[가-힣]{1,6}$/.test(a) && known(a), pair = TAIL_PAIR[bare] && new RegExp('^(?:' + TAIL_PAIR[bare] + ')$').test(a);
      if (!always && !pair) continue;
      if (!buy && !(ctx.items || []).some(function (it) { return String(it.name).replace(/\s/g, '') === a + bare; })) continue;
      // 다른 재료를 같이 늘어놓은 말이면 둘로 두어요.
      if (!always && w.some(function (x, k) { return k !== i && k !== i - 1 && known(x.replace(J, '')); }) && !J.test(w[i - 2] || '') && !(head !== bare)) continue;
      w.splice(i - 1, 2, a + head); i--;
    }
    var out = w.join(' ');
    return out.replace(/\s/g, '') === String(text).replace(/\s/g, '') ? out : text;
  }

  var CLAUSE_ENDS = [
    [/(?:냉동실에 넣고|냉동실에 넣었고|냉동실에 넣었는데)/, '얼렸어'],
    [/(?:사서 넣고|사 ?오고|샀고|샀는데|사 ?왔고|사 ?왔는데)/, '샀어'], [/(?:넣고|넣었고|넣었는데)/, '넣었어'],
    [/(?:다 먹고|다 먹었고|다 먹었는데)/, '다 먹었어'], [/(?:먹고|먹었고|먹었는데)/, '먹었어'],
    [/(?:버리고|버렸고|버렸는데)/, '버렸어'], [/(?:얼리고|얼렸고|얼렸는데)/, '얼렸어'],
    [/(?:뜯고|뜯었고|뜯었는데)/, '뜯었어'], [/(?:개봉하고|개봉했고|개봉했는데)/, '개봉했어'],
    [/사야 ?(?:하고|되고|하는데|되는데)/, '사야 돼']
  ];
  var CLAUSE_DO = ['add', 'eat', 'waste', 'freeze', 'opened', 'shop-add'];

  /**
   * 요리 이야기를 하던 중의 '없는 거 담아 줘'·'재료 다 있어' → 그 요리의 없는 재료를 담거나 알려 줘요.
   * ctx.dish: 방금 이야기한 요리 id(2분). 어떤 요리인지 모르면 recipeId 없이 돌려줘서 물어봐요. 명령 하나나 null
   */
  function lackSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!?~]+$/, '');
    if (!ctx || !ctx.presets) return null;
    var dish = ctx.dish || null;
    var m = /^(?:그럼 |그러면 |그 요리 |거기 )?(?:(없는|모자란|모자라는|부족한|빠진|필요한|나머지) )?(거|것|것만|걸|재료|재료들|재료만|재료를|거를)(?: 다| 모두| 전부)?(?: 장보기(?:에| 목록에)?)?(?: 좀)? ?(?:담아|넣어|추가해|적어|올려|사야겠다|사야겠어|사야 돼|사야지|살래)(?: ?(?:줘|주세요|줄래|놔|둬))?(?:요)?$/.exec(t);
    if (m && (m[1] || /재료/.test(m[2]))) {
      if (!dish && !/재료/.test(m[2])) return null;
      return [{ intent: 'recipe-shop', recipeId: dish, text: t }];
    }
    if (dish && /^(?:그럼 |그러면 )?(?:(?:없는|모자란|부족한|빠진) ?(?:거|게|건|것|재료)(?:는|가|이)? ?(?:뭐|뭔|있|무엇).*|뭐(?:가)? ?(?:없어|없지|없는데|부족해|모자라|빠졌어)|재료(?:는|가)? ?(?:다 ?)?(?:있어|있나|있지|돼)|뭐(?:만)? ?(?:더 ?)?사(?:면|야) ?(?:돼|되|해)|뭐 ?사야 ?(?:돼|해|하지))(?:요)?$/.test(t)) return [{ intent: 'recipe-can', recipeId: dish, text: t }];
    return null;
  }

  /**
   * 요리 이름이 든 말을 '요리했다'로 넘겨짚지 않게 해요: '불고기 안 샀어'·'떡볶이 상했어'·'김치찌개 주문했어'·'떡볶이 시켜 먹자'.
   * 재료는 '두부 쓸까'·'감자 먹을까'·'두부 오래됐어'·'만두 요리 알려 줘'를 추천이나 상태 묻기로 이어요. 바꾼 말·명령이나 null
   */
  function dishTalk(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~?？]+$/, '').replace(/(어|해|돼|자|까|줘|야|지)요$/, '$1'), m;
    if (!ctx || t.length > 40) return null;
    var same = function (list, n) { return (list || []).filter(function (x) { return normalize(x.name) === normalize(n); })[0]; };
    var dish = function (n) { return same(ctx.allRecipes || ctx.recipes, n); }, own = function (n) { return same(ctx.items, n); };
    var food = function (n) { return !dish(n) && (own(n) || [].concat(ctx.presets || [], (ctx.more || []).map(function (x) { return Array.isArray(x) ? { name: x[0] } : typeof x === 'string' ? { name: x.split('|')[0] } : x; })).some(function (x) { return normalize(x.name) === normalize(n) || (x.aliases || []).some(function (y) { return normalize(y) === normalize(n); }); })); };

    // 무엇인지 말하지 않은 '오늘 저녁 시켜 먹자'는 '배달'로
    if ((m = /^(오늘|내일|모레)?(?:은|에)? ?(아침|점심|저녁)?(?:은|에|엔)? ?(?:그냥 )?(?:배달 ?)?시켜 ?먹(?:자|을래|을 거야)$/.exec(t))) return [(m[1] || '오늘') + ' ' + (m[2] || '저녁') + '은 배달'];
    if ((m = /^((?:오늘|내일|모레)? ?(?:아침|점심|저녁)?(?:은|에|엔)? ?)(\S+?)(?:을|를|이나|나)? (?:시켜|배달시켜|배달 시켜) ?먹(?:자|을까|을래|을 거야|고 싶어)$/.exec(t)) && !/^(?:뭐|뭘|뭐라도|뭔가|음식|배달|그냥|은|에|엔|(?:오늘|내일|모레|아침|점심|저녁|밤|야식)(?:은|에|엔)?)$/.test(m[2])) {
      // 묻는 말은 식단에 넣지 않고, 아는 요리면 레시피를 보여 줘요
      if (/(?:까|싶어)$/.test(t)) return dish(m[2]) ? [m[2] + ' 먹자'] : null;
      var on = m[1].trim();
      return [(on ? (/^(?:아침|점심|저녁)/.test(on) ? '오늘 ' : '') + on.replace(/(?:은|에|엔)$/, '') + (/아침|점심|저녁/.test(on) ? '' : ' 저녁') : '오늘 저녁') + '은 ' + m[2]];
    }
    if ((m = /^냉장고에 (\S+?)(?:이|가|은|는)? (?:있어|있나|있지|남았어|있니)$/.exec(t)) && dish(m[1])) return [{ intent: 'search', names: [m[1]], text: text }];
    if (!(m = /^(\S+?)(?:이|가|은|는|을|를|도)? (.+)$/.exec(t))) return null;
    // '떡볶이'·'오이'의 '이'는 조사가 아니에요
    var whole = /^\S+/.exec(t)[0], n = dish(whole) || food(whole) ? whole : m[1], say = m[2];
    if (dish(n)) {
      if (/^(?:안|못) ?(?:샀어|사 ?왔어|샀네)$|^깜빡하고 안 샀어$/.test(say)) return [{ intent: 'shop-keep', names: [n], text: text }];
      if (/^(?:이제 )?필요 ?없(?:어|어졌어|네)$/.test(say)) return [{ intent: 'keep-as-is', names: [n], text: text }];
      if (/^(?:다 )?(?:상했(?:어|네)|쉬었(?:어|네)|쉰 ?것 ?같아|상한 ?것 ?같아|썩었어|곰팡이 ?(?:폈어|피었어|났어))$/.test(say)) return [/것 ?같아$/.test(say) && own(n) ? { intent: 'kitchen-ask', names: [n], text: text } : { intent: own(n) ? 'waste' : 'search', names: [n], text: text }];
      if (/^(?:배달 ?)?주문했어$/.test(say)) return [n + ' 시켰어'];
      if (/^(?:유통기한|소비기한|기한)(?:이|은)? ?(?:언제(?:야|까지야|지)?|며칠 ?남았어)$|^얼마나 남았어$/.test(say)) return [{ intent: 'search', names: [n], text: text }];
      return null;
    }
    if (!food(n)) return null;
    if (/^(?:으로 |로 )?요리(?:를|법)? ?(?:좀 )?알려 ?(?:줘|주세요)$/.test(say)) return [{ intent: 'recommend', names: [n], text: text }];
    if (/^(?:있으면|있는지|있나|남았는지) ?(?:좀 )?(?:알려|말해|봐) ?(?:줘|주세요)$/.test(say)) return [{ intent: 'search', names: [n], text: text }];
    if (/^(?:쓸까|써 ?볼까|써 ?버릴까|하나 (?:먹자|쓰자)|아까워|아깝다|아깝네)$/.test(say) || (/^(?:해 ?)?먹을까$/.test(say) && !own(n))) return [{ intent: 'recommend', names: [n], text: text }];
    if (/^(?:좀 |너무 |꽤 |엄청 )?오래(?:됐|되었|된 ?것 ?같)(?:어|네|는데|아)$/.test(say)) return [own(n) ? n + ' 먹어도 돼' : { intent: 'search', names: [n], text: text }];
    return null;
  }

  /**
   * '내일 카레 먹자'·'이번 주 금요일에 라면 끓여 먹자' → 그날 저녁 식단 말. 아는 요리면 null(원래 길로), 요리 이야기가 아니면 undefined.
   */
  function dishPlan(t, ctx) {
    var m = /^((?:오늘|내일|모레|글피|(?:(?:이번|다음) 주 )?[월화수목금토일]요일)?(?:에|은)? ?(?:아침|점심|저녁)?(?:에|은)? ?)(\S+?)(?:을|를)? (?:(?:해|끓여|시켜|만들어) ?)?먹(?:자|을래|을 거야|을 거예요|어야지|을까 해)(?:요)?$/.exec(t);
    if (!m) return undefined;
    var name = normalize(m[2]), known = (ctx.allRecipes || ctx.recipes || []).map(function (x) { return normalize(x.name); }), day = m[1].trim();
    if (known.indexOf(name) >= 0) return null;
    if (!day || name === '밥' || !/(카레|라면|만두|김밥|밥|샐러드|떡볶이|국|찌개|탕|찜|면|국수|피자|치킨|돈까스|죽|파스타|스파게티|샌드위치|토스트|버거)$/.test(name)) return undefined;
    // '카레'는 앱에 있는 '카레라이스'로 이어요
    var dish = known.indexOf(name + '라이스') >= 0 ? name + '라이스' : m[2], meal = /아침|점심|저녁/.test(day);
    return [(/^(?:아침|점심|저녁)/.test(day) ? '오늘 ' : '') + (meal ? day : day.replace(/(?:에|은)$/, '') + ' 저녁에') + ' ' + dish + ' 먹자'];
  }

  /**
   * 날짜나 명절로 말한 식단: '1월 1일에 떡국 먹자'·'새해에 떡국 먹을 거야'·'사흘 뒤에 뭐 먹지' → 요일로 바꿔 줘요('금요일에 떡국 먹자').
   * 두 주보다 먼 날과 이미 한 일은 그대로 둬요. 바꾼 말이나 null
   */
  function dateMeal(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~?？]+$/, '');
    if (!ctx || !isISODate(ctx.today) || t.length > 40) return null;
    var m = /^((?:\d{1,2}월 ?)?\d{1,2}일(?: ?(?:뒤|후))?|(?:이틀|사흘|나흘|닷새|엿새|일주일) ?(?:뒤|후)|새해 첫날|새해|신정|설날|정월 ?대보름|동지|크리스마스|추석|초복|중복|말복|(?:이번 )?주말)(?:에는|에|은|는|날)? (.+)$/.exec(t);
    if (!m || !/(?:먹(?:자|을 ?거야|을 ?거예요|을래|어야지|지|을까|을까 해|고 싶어)|(?:끓일|만들|할) ?(?:거야|게|래)|끓이자|만들자|하자|식단.*(?:넣어|적어|해|바꿔) ?(?:줘|주세요)|식단(?:에|은)? ?(?:뭐야|뭐 있어|알려 ?줘))(?:요)?$|^(?:(?:아침|점심|저녁)(?:은|에|엔)? )?(\S+)$/.test(m[2])) return null;
    var only = /^(?:(?:아침|점심|저녁)(?:은|에|엔)? )?(\S+)$/.exec(m[2]);
    // '1월 1일은 떡국'처럼 요리 이름만 있을 때는 아는 요리일 때만
    if (only && !(ctx.allRecipes || ctx.recipes || []).some(function (x) { return normalize(x.name) === normalize(only[1]); })) return null;
    var DAYS = { '이틀': 2, '사흘': 3, '나흘': 4, '닷새': 5, '엿새': 6, '일주일': 7 }, k = /^(이틀|사흘|나흘|닷새|엿새|일주일)/.exec(m[1]), n;
    if (k) n = DAYS[k[1]];
    else if (/^\d+일 ?(?:뒤|후)$/.test(m[1])) n = Number(/\d+/.exec(m[1])[0]);
    else if (/주말$/.test(m[1])) n = (6 - new Date(ctx.today + 'T00:00:00').getDay() + 7) % 7;
    else if (/\d/.test(m[1])) {
      var p = /^(?:(\d+)월 ?)?(\d+)일$/.exec(m[1]), y = Number(ctx.today.slice(0, 4)), mo = Number(p[1] || ctx.today.slice(5, 7));
      var at = function (yy, mm) { var iso = new Date(Date.UTC(yy, mm - 1, Number(p[2]))).toISOString().slice(0, 10); return Number(iso.slice(8)) === Number(p[2]) ? daysBetween(ctx.today, iso) : NaN; };
      n = at(y, mo);
      if (n < 0) n = p[1] ? at(y + 1, mo) : at(y, mo + 1);
    } else {
      var f = FESTIVE_WORD[m[1]] || FESTIVE_WORD[m[1].replace(' ', '')], fn = f && festiveNext(ctx.today, f);
      n = fn ? fn.left : NaN;
      if (/^뭐 |음식/.test(m[2])) return null; // '설날에 뭐 먹지'는 명절 음식을 보여 줘요
    }
    if (!(n >= 0 && n < 14)) return null;
    var wd = (new Date(ctx.today + 'T00:00:00').getDay() + 6) % 7, say = n < 3 ? ['오늘', '내일', '모레'][n] :
      ['이번 주', '다음 주'][Math.floor((wd + n) / 7)] && ['이번 주', '다음 주'][Math.floor((wd + n) / 7)] + ' ' + '월화수목금토일'.charAt((wd + n) % 7) + '요일';
    if (!say) return null;
    say += (/^(?:식단|아침|점심|저녁)/.test(m[2]) ? ' ' : only ? '은 ' : '에 ') + m[2];
    return dishPlan(say, ctx) || [say];
  }

  /**
   * 요리했다는 말: '전 부쳤어'·'찌개 끓였어'·'저녁 했어'는 어떤 요리인지 되묻고,
   * '상추 무쳤어'는 그 재료를 쓴 걸로, '밥 비볐어'는 비빔밥으로 알아들어요. 바꾼 말들이나 명령, 또는 null
   */
  function madeSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx || !ctx.presets || t.length > 30) return null;
    var w = /^((?:어제|그제|오늘|아까|방금|아침에|점심에|저녁에|오늘 (?:아침|점심|저녁)에) )?(.+)$/.exec(t), when = w[1] || '', r = w[2];
    if (/^밥(?:을)? ?비(?:볐|벼 ?먹었)(?:어|어요|다|지)$/.test(r)) return [when + '비빔밥 해 먹었어'];
    if ((m = /^(\S+?)(?:을|를)? 볶고 밥(?:을)? ?비(?:볐|벼 ?먹었)(?:어|어요|다)$/.exec(r)) && foodList(m[1], ctx)) return [when + m[1] + ' 볶았어', when + '비빔밥 해 먹었어'];
    if ((m = /^(\S+?)(?:을|를)? ?무쳤(?:어|어요|다)$/.exec(r)) && foodList(m[1], ctx)) return [when + m[1] + ' 볶았어'];
    if ((m = /^(\S+?)(?:을|를)? (?:썰었|썰어 ?(?:놨|뒀)|손질했|손질해 ?(?:놨|뒀))(?:어|어요|다)$/.exec(r)) && foodList(m[1], ctx)) return [m[1] + ' 다듬었어'];
    if ((m = /^(전|부침개|국|찌개|볶음|조림|찜|저녁|점심|아침|저녁밥|점심밥|아침밥|도시락|요리|음식|면|국수)(?:을|를)? ?(?:부쳤|끓였|만들었|만들어 ?먹었|했|해 ?먹었|볶았|조렸|쪘|쌌|차렸|삶았)(?:어|어요|다|지)$/.exec(r)))
      return [{ intent: 'made-ask', kind: m[1].replace(/밥$/, '').replace(/^부침개$/, '전').replace(/^국수$/, '면'), when: when.trim(), text: t }];
    return null;
  }

  /**
   * '두부 싸면 사자'·'김치 담그게 배추 사야 돼'·'두부 말고 순두부 사자'에서 살 것만 남겨요.
   * 떼어 낼 말이 없으면 null. 바꾼 말('배추 사야 돼')이나 명령을 돌려줘요
   */
  function buySay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx || !ctx.presets || t.length > 50) return null;
    if (!(m = /^(.+?) (?:꼭 |좀 |미리 |또 )*(?:사야 ?(?:돼|해|지|겠다|겠어|하는데|되는데)|사자|사 ?(?:두자|놓자|놔야 ?(?:돼|해|지|겠다)|둬야 ?(?:돼|해|지|겠다))|주문해야 ?(?:돼|해|지|겠다)|주문하자|주문해 ?(?:줘|주세요)|시켜야 ?(?:돼|해|지|겠다))(?:요)?$/.exec(t))) return null;
    var h = m[1], h0 = h, order = /주문해 ?(?:줘|주세요)(?:요)?$/.test(t);
    var pet = /^(?:우리 )?((?:강아지|고양이|반려견|반려묘) (?:사료|간식|모래|패드|배변 ?패드|껌|장난감))$/.exec(h);
    if (pet) return [{ intent: 'shop-add', names: [pet[1]], text: t }];
    h = h.replace(/^(?:\S+ ){0,2}\S*(?:싸|담그|담구|끓이|만들|만들어 먹|해 ?먹|볶|굽|구워 먹|부치|무치|먹이|비비|말아 먹)게 (?=\S)/, '');
    // 장보기에 적힌 것을 바꾸는 말('대파 말고 쪽파 사야 돼')과 양을 고치는 말('대파 하나 말고 두 개')은 다른 규칙이 맡아요
    var alt = /^(.+?) 말고 (\S.*)$/.exec(h);
    if (alt) {
      if (!foodList(alt[2], ctx) || (ctx.shopping || []).some(function (x) { return normalize(x).indexOf(normalize(alt[1])) === 0; })) return null;
      h = alt[2];
    }
    h = h.replace(/^(\S+?)(?:을|를)? (?:사는 김에|살 때) (\S+?)(?:도|까지)?$/, function (a, x, y) { return x + '랑 ' + y; });
    h = h.replace(/^(\S+) 아니면 (\S+)$/, '$1랑 $2');
    for (var k = 0; k < 3; k++) h = h.replace(/(\S)(?: (?:싸면|싸게|저렴하면|있으면|보이면|괜찮으면|할인하면|세일하면|다시|넉넉히|넉넉하게|조금만|조금|많이|듬뿍|미리|더|또|꼭|좀|지금|얼른|빨리|바로|없으니까|없으니|없어서|없는데|없네|모자라서|부족해서|(?:다 |거의 다 |거의 )?(?:떨어져서|떨어졌으니까|떨어져 가서|먹어서|먹었으니까|써서|썼으니까)))$/, '$1');
    if (h !== h0) h = h.replace(/^(\S+[^\s])(?:이|가|은|는)$/, function (a, x) { return foodList(x, ctx) ? x : a; });
    if (order) { if (!foodList(h, ctx)) return null; } else if (h === h0 && !/사 ?(?:두자|놓자)(?:요)?$/.test(t)) return null;
    return [h + ' 사야 돼'];
  }

  /**
   * 아직 하지 않은 일: '두부 먹어야 돼'·'먹자'·'쓸 일이 없어'·'버리기 아까워' → 두부로 해 먹을 요리를 추천해요.
   * '버릴 뻔'·'먹었으면 치워'·'다 먹기 전에 알려 줘'를 먹거나 버린 걸로 적지 않아요. 바꾼 말들이나 null
   */
  function wishSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx || !ctx.presets || t.length > 40) return null;
    // '떡국 먹자'·'내일 카레 먹자'는 재료가 아니라 요리 이야기예요. 날을 말했으면 식단에 넣어요.
    var dm = dishPlan(t, ctx);
    if (dm !== undefined) return dm;
    t = t.replace(/^(?:(?:나|우리|이제|오늘|내일|이따|이따가|아침|점심|저녁|오늘 저녁|내일 아침)(?:에|은|는)? )(?=\S+ .*(?:먹|쓰|써|해치))/, '');
    if (!(m = /^(\S+?(?:이랑|랑|하고) \S+|\S+) (.+)$/.exec(t))) return null;
    var l = foodList(m[1], ctx), w = m[1].replace(/(?:을|를|은|는|도)$/, ''), r = m[2];
    if (!l || !l.length) return null;
    if (foodList(m[1].replace(/(?:을|를|은|는|도)$/, ''), ctx) === null) w = m[1];
    var WHEN = '(?:얼른 |빨리 |어서 |좀 |다 |이제 |오늘 |오늘 안에 |오늘까지 |이번 주에 |이번 주 안에 )*';
    if (new RegExp('^' + WHEN + '(?:먹어|써|쓰|해치워|처리해)야 ?(?:돼|해|지|겠다|겠어|겠네|되는데|하는데|할 텐데)(?:요)?$').test(r) ||
        new RegExp('^' + WHEN + '(?:먹자|먹을래|먹을 거야|먹을 거예요|먹으려고|쓰자|쓸 거야|써 버리자|먹어 버리자|먹어 치우자|해치우자)(?:요|해|해요)?$').test(r) ||
        /^(?:버리기(?:는|엔)? ?(?:아까워|아깝다|아까운데|싫어|싫다)|쓸 ?(?:일|데|곳)(?:이|가)? ?없(?:어|네|다)|어떻게 (?:쓰지|먹지|처리하지|해치우지)|쓸 데 없나)(?:요)?$/.test(r)) return [l.length > 1 ? l.join('랑 ') + '로 뭐 해 먹지' : w + ' 빨리 먹어야겠다'];
    if (/^(?:다 )?(?:버릴|먹을|쏟을|엎을) ?뻔(?: ?했(?:어|어요|네|지))?$/.test(r)) return [w + ' 안 버렸어'];
    if (/^(?:다 )?(?:먹었|썼|버렸)으면 (?:치워|지워|빼)(?: ?줘)?$/.test(r) || /^(?:먹었|썼|버렸)으면 (?:해|좋겠어|좋겠다|하는데)$/.test(r)) return [w + ' 있어?'];
    if (/^다 ?(?:먹기|쓰기|떨어지기) 전에 (?:알려|말해|얘기해) ?(?:줘|주세요)$/.test(r)) return [w + ' 다 먹으면 알려 줘'];
    if (/^(?:맛이? ?없어서 |맛없어 |질려서 )?(?:못 ?먹겠(?:어|다|네)|안 ?먹겠어)(?:요)?$/.test(r) || /^맛(?:이)? ?(?:이상해|갔어|간 것 같아)$/.test(r) || /^(?:좀 )?(?:이상해|이상한데|수상해)$/.test(r)) return [w + ' 버려야 하나'];
    if (/^(?:어디로 )?사라졌(?:어|네|다)$/.test(r)) return [w + ' 없어졌어'];
    return null;
  }

  /** 먹는 것이 아닌 생활 낱말. 아는 음식 이름이면 먼저 음식으로 봐요. */
  var LIFE_WORD = /^(?:옷|책|편지|칭찬|선물|생일|생일선물|상|상장|벌|이메일|메일|문자|전화|연락|손님|친구|사람|아이|애기|아기|택배|소포|우편물|쓰레기|쓰레기 ?봉투|종량제|봉투|상자|박스|약|감기약|두통약|소화제|안약|연고|처방전|꽃|꽃다발|화분|신발|가방|모자|우산|안경|시계|핸드폰|휴대폰|노트북|컴퓨터|충전기|청소기|세탁기|전자레인지|에어프라이어|가구|의자|책상|이불|베개|수건|비누|화장품|영화|티켓|표|돈|용돈|월급|카드|현금|전기세|수도세|가스비|관리비|월세|세금|보험료|택시|버스|지하철|비|눈|바람|소식|숙제|시험|학교|회사|병원|약국|은행|미용실|답장|초대장|청첩장|영수증)$/;

  /**
   * 넣기 전 안전장치: 말뜻을 잘못 알아들어 '커피에'·'두부 되는데' 같은 이름이 재료로 들어가지 않게 해요.
   * '문 쪽에 우유'·'두부 썰어서' → 재료 이름만 남겨요(ask: false). '회사에 간식'처럼 뜻이 불확실하면 묻게 해요(ask: true).
   * 반환: { lines, ask } 또는 이상한 이름이 없으면 null
   */
  var LEFT_WORD = /^(?:나머지|남은 ?(?:거|건|것|걸|게)|그거|이거|저거|반|절반|(?:나머지 )?(?:하나|둘|셋|넷|[0-9]+ ?(?:개|팩|병|모|봉|봉지|장|마리|단|통|캔)))(?:은|는|을|를|만|도)?(?: 또| 더)?$/;
  function oddLines(lines, ctx) {
    var ask = false, hit = false, knows = function (w) {
      w = String(w).replace(/[0-9.]+ ?\S*$/, '').trim();
      return !!w && (!!foodList(w, ctx) || !!REAL_WORD[w] || !!((ctx.presets || []).more && moreFood(w, ctx.presets.more, true)) || !!(ctx.more && moreFood(w, ctx.more, true)));
    };
    // 말없이 떼어도 되는 말: 넣은 자리, 때, 산 곳, 손질한 방법
    var FINE = /(?:칸|쪽|층|서랍|문|선반|박스|상자|통|실|냉장고|안|옆|위|아래|뒤|앞|아침|점심|저녁|밤|새벽|낮|주말|오전|오후|전|때|날|[월일주])에$|에서$|[가-힣](?:어서|아서|해서|와서|려서|워서|파서|라서|나서)$|^와서$/;
    var ODD = /[가-힣](?:에|에서|에게|한테|는데|은데|려고|지만|으면|을까|습니다|었어|았어|했어|왔어|났어|졌어|겼어|렸어|어요|아요|네요|거든|잖아|라고|다고|냐고|자고|어서|아서|해서|와서|려서|워서|파서|라서|나서)$|^와서$/;
    var not = [], drop = function (w) { hit = true; if (w && not.indexOf(w) < 0) not.push(w); return ''; };
    // '강아지 간식 샀어'는 '강아지'·'간식'으로 나뉘어 와요
    if ((lines || []).some(function (l) { return /^(?:우리 )?(?:강아지|고양이|멍멍이|댕댕이|야옹이)(?: |$)/.test(String(l).trim()); })) return { lines: [], ask: false, not: [String(lines[0]).trim().split(' ')[0] + ' 것'] };
    var out = (lines || []).map(function (l) {
      var ws = String(l).trim().split(/\s+/), at = -1;
      if (knows(l)) return l;
      var core = String(l).trim().replace(/ ?(?:[0-9.]+|한|두|세|네|다섯|여러) ?(?:개|권|명|켤레|벌|롤|장|대|통|병|봉지|봉|팩|박스|상자|묶음|송이|다발|망|포대|kg)?(?: ?반)?$| 반 ?(?:개|장|대|통|병|봉지|봉|팩|박스|상자|묶음|송이|다발|망|포대|kg)$/, '').trim(), tail = core.split(' ').pop();
      // '나머지는'·'남은 건'·'하나는'은 앞에서 말한 재료를 가리키는 말이지 이름이 아니에요
      if (LEFT_WORD.test(String(l).trim())) return drop('');
      // 이름 없이 수만 있거나 꾸밈말뿐인 말
      if (!core || /^(?:빨리|제대로|얼른|천천히|꼭|많이|조금|좀|그대로|대충|잘|또|다시|같이|함께|따로|미리|먼저|나중에|방금|이미|뭐|뭔가|이것저것|아무거나|세트|선물 ?세트)$/.test(core)) return drop('');
      // 먹는 것이 아닌 것
      if (!knows(core) && !knows(tail) && (LIFE_WORD.test(tail) || THING_MORE.test(tail) || KITCHEN_WARE.test(tail) || LIFE_WORD.test(core.split(' ')[0]) || (ctx.nonFood || []).indexOf(tail) >= 0 || / (?:권|명|켤레|벌)$|(?:권|명|켤레|벌)$/.test(String(l).trim()) && /(?:\d|한|두|세|네) ?(?:권|명|켤레|벌)$/.test(String(l).trim()))) return drop(LIFE_WORD.test(core.split(' ')[0]) && !LIFE_WORD.test(tail) ? core.split(' ')[0] : tail);
      // '엄마표 잡채'·'할머니 식혜'·'옆집 떡' → 누가 준 건지는 떼고 재료만
      var who = /^(?:(?:우리 )?(?:친정|시댁|외|친)?(?:엄마|어머니|할머니|할머님|시어머니|장모님|이모|고모|언니|누나|처가|친정|시댁|옆집|앞집|이웃집|친구)(?:표|네|가 (?:준|해 ?준|만든|보내 ?준))?|수제|홈메이드) (.+)$/.exec(String(l).trim());
      if (who && (knows(who[1]) || cookedLine(who[1], '만들었어').dish || /^[가-힣]+(?:찜|탕|국|찌개|전골|볶음|무침|조림|구이|나물|김치|장아찌|반찬|죽|밥|떡|전)$/.test(who[1]))) { hit = true; return who[1]; }
      ws.forEach(function (w, i) { if ((ODD.test(w) && !knows(w)) || (ws.length === 1 && /^(?:그냥|뭔가|이미|아까|방금|다시|도로|또)$/.test(w))) at = i; });
      if (at < 0) return l;
      hit = true;
      if (!ws.every(function (w) { return !ODD.test(w) || knows(w) || FINE.test(w); })) ask = true;
      var after = ws.slice(at + 1).join(' '), before = ws.slice(0, at).filter(function (w) { return !ODD.test(w) || knows(w); }).join(' ');
      return after || (knows(before) ? before : '');
    }).filter(Boolean);
    return hit ? { lines: out, ask: ask, not: not } : null;
  }

  /**
   * 냉장고에 넣은 게 아닌 '넣다': '커피에 우유 넣었어'(마심)·'도시락에 계란 넣었어'(씀)·'김치찌개에 두부 넣을까'(물음)·'통에 김치 넣었어'(담음)
   * → 바꾼 말들이나 명령. 아니면 null
   */
  function putSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[?？.!~]+$/, ''), m;
    if (!ctx || !ctx.presets || t.length > 40 || !/넣|풀었|담았|들어가|빼도|없/.test(t)) return null;
    if (ctx.allRecipes) ctx = Object.assign({}, ctx, { recipes: ctx.allRecipes, allRecipes: null });
    var has = function (w) { return (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(w) || (ctx.synonyms && canonical(it.name, ctx.synonyms) === canonical(w, ctx.synonyms)); }); };
    var dish = function (w) { return !has(w) && ctx.dishes && dishFind(w, ctx) || /^(?:찌개|국|탕|라면|카레|볶음밥|비빔밥|떡볶이|샐러드|파스타)$/.test(w); };
    var DONE = '(?:어|어요|다|음|습니다)$';
    // '냉장고에 두부 없어'·'두부 냉장고에 없네' → '두부 없어' (새로 넣지 않아요). 물으면 있는지 찾아요
    if ((m = /^(?:냉장고|냉장실|냉동실|냉동고|집|실온)에(?:는)? (\S+?)(?:은|는|이|가|도)? (?:하나도 |이제 |더 ?이상 |다 떨어지고 )?없(어|네|다|음|는데|지|나|니|어요|네요|나요)$/.exec(t) || /^(\S+?)(?:은|는|이|가|도)? (?:냉장고|냉장실|냉동실|냉동고|집|실온)에(?:는)? (?:하나도 |이제 |더 ?이상 )?없(어|네|다|음|는데|지|나|니|어요|네요|나요)$/.exec(t)) && foodList(m[1], ctx)) return [m[1] + (/\?\s*$/.test(String(text)) || /^(?:지|나|니|나요)$/.test(m[2]) ? ' 있어?' : ' 없어')];
    // 요리에 넣을지 묻는 말 → 레시피에 있는지, 냉장고에 있는지 답해요
    var mix = function (d, f, skip) {
      var dn = ctx.dishes && dishFind(d, ctx), q = parseVoiceCommand((dn ? dn.name : d) + ' 레시피', ctx), l = f ? foodList(f, ctx) : [];
      if (!q || q.intent !== 'recipe' || !q.recipeId) q = { recipeId: null, name: d };
      return l && l.length < 2 ? [{ intent: 'recipe-mix', recipeId: q.recipeId, name: q.name, food: l[0] || null, names: l, skip: !!skip, text: String(text).trim() }] : null;
    }, mx = null;
    if ((m = /^(\S+?)에(?:는|다가?)? (\S+?)(?:이|가|을|를)? (?:없으면|대신에?) (?:뭐|뭘) (?:넣|써|쓰)\S*(?: ?\S+)?$/.exec(t)) && dish(m[1]) && foodList(m[2], ctx)) return [m[2] + ' 대신 뭐 넣어'];
    if ((m = /^(\S+?)에(?:는|다가?)? (?:뭐|뭘|무엇을?|뭐뭐|어떤 재료|무슨 재료)(?:를|가)? (?:넣|들어가)(?:어|지|나|니|는지|야 ?(?:돼|해)|어야 ?(?:돼|해|하나|되나))?(?:요)?$/.exec(t)) && dish(m[1])) mx = mix(m[1]);
    else if ((m = /^(\S+?)에(?:는|다가?)? (.+?)(?:을|를|은|는|도|이|가)? (?:꼭 (?:넣어야|있어야|들어가야) ?\S+|(?:안|못) 넣어도 ?\S+|빼도 ?\S+|없어도 ?\S+|안 ?넣으면 ?\S+|없으면(?: \S+)?)$/.exec(t)) && dish(m[1]) && foodList(m[2], ctx)) mx = mix(m[1], m[2], true);
    else if ((m = /^(\S+?)에(?:는|다가?)? (.+?)(?:을|를|도|이|가)? (?:넣(?:을까(?:요)?|어도 ?(?:돼|되나|될까)(?:요)?|으면 (?:맛있을까|맛있어|어때|안 ?돼)(?:요)?|어(?: ?볼까)?(?:요)?|지|나(?:요)?|어야 ?(?:돼|해|하나|되나)(?:요)?)|들어가(?:요|나|나요|지|니)?)$/.exec(t)) && dish(m[1]) && foodList(m[2], ctx)) mx = mix(m[1], m[2]);
    if (mx) return mx;
    if ((m = new RegExp('^(\\S+?)에(?:는|다가?)? (.+?)(?:은|는|을|를)? 안 ?넣었' + DONE).exec(t)) && dish(m[1]) && foodList(m[2], ctx)) return [m[2] + ' 빼고 ' + m[1] + ' 해 먹었어'];
    // '두부 넣어야 되는데' → 넣을지 물어요
    if ((m = /^(.+?)(?:을|를|도)? 넣어야 ?(?:돼|해|하는데|되는데|겠다|겠어|지)(?:요)?$/.exec(t)) && foodList(m[1], ctx)) return [m[1] + ' 넣을까'];
    if ((m = new RegExp('^(\\S+?)(?:을|를)? (\\S+?)에(?:다가?)? (?:다 )?풀었' + DONE).exec(t)) && has(m[1]) && dish(m[2])) return [m[2] + '에 ' + m[1] + ' 넣었어'];
    var CUP = /^(?:커피|아메리카노|홍차|차|녹차|코코아|핫초코|물|탄산수|스무디|주스|도시락|김밥|샌드위치|토스트|이유식|죽)$/, BOX = /^(?:반찬|밀폐|플라스틱|유리)?(?:통|용기|그릇|비닐|비닐봉지|지퍼백|봉지|락앤락)$/;
    if ((m = new RegExp('^(\\S+?)에(?:다가?)? (\\S+?)(?:을|를|도)?((?: (?:[0-9]+|한|두|세|네|반|조금|좀) ?\\S{0,2})?) (?:넣|담)(?:었|았)' + DONE).exec(t)) && (foodList(m[2], ctx) || dishFind(m[2], ctx))) {
      if (CUP.test(m[1]) && has(m[2])) return [m[3] ? m[2] + m[3] + ' 먹었어' : smallEat([m[2]], ctx, t)];
      if (BOX.test(m[1])) return [has(m[2]) ? { intent: 'keep-as-is', names: [m[2]], text: t } : m[2] + m[3] + ' 넣었어'];
    }
    return null;
  }

  /** 양을 말하지 않고 쓴 재료: 전부가 아니라 한 번 쓸 만큼만 빼는 명령 */
  function smallEat(list, ctx, text) {
    var each = {}, ns = list.map(function (w) { return (ctx.items || []).filter(function (it) { return normalize(it.name) === normalize(w) || (ctx.synonyms && canonical(it.name, ctx.synonyms) === canonical(w, ctx.synonyms)); })[0].name; });
    if (ns.length === 1) return { intent: 'eat', names: ns, amount: 1, cooked: true, small: true, text: text };
    ns.forEach(function (n) { each[n] = { cooked: true, small: true }; });
    return { intent: 'eat', names: ns, each: each, cooked: true, text: text };
  }

  /**
   * 요리에 더 넣은 재료: '시금치 넣고 김치찌개 끓였어'·'김치찌개에 두부 넣고 끓여 먹었어'·'김치찌개 끓일 때 두부 넣었어'
   * → 그 요리 기록에 with: ['시금치']를 붙여요. 넣은 재료를 냉장고에 새로 넣지 않아요. 아니면 null
   */
  function cookWith(t, ctx) {
    if (!ctx.dishes && !ctx.recipes) return null;
    var pre = '^((?:어제|그제|그저께|엊그제|오늘|방금|아까) )?(?:(?:아침|점심|저녁|야식)(?:에|으로)? )?', E = '(?:어|어요|다|음|습니다)$', m, a, d;
    var MADE = '(?:(?:끓여|만들어|해|볶아|부쳐|비벼|구워|쪄|조려|무쳐) ?먹었|끓였|만들었|했|볶았|부쳤|비볐|조렸|무쳤)';
    if ((m = new RegExp(pre + '(.+?)(?:을|를|도)? (?:조금 |좀 |많이 |듬뿍 |더 )?넣(?:고|어서) (\\S+?)(?:을|를)? ' + MADE + E).exec(t)) && !/에(?: |$)/.test(m[2])) { a = m[2]; d = m[3]; }
    else if ((m = new RegExp(pre + '(\\S+?)에 (?:다가? )?(.+?)(?:을|를|도)? (?:조금 |좀 |많이 |듬뿍 |더 )?넣(?:고|어서?) ' + MADE.replace('(?:끓여', '(?:(?:끓여').replace(' ?먹었|', ' ?)?먹었|') + E).exec(t))) { d = m[2]; a = m[3]; }
    else if ((m = new RegExp(pre + '(\\S+?)(?:을|를)? (?:끓일|만들|할|볶을|부칠|해 ?먹을) ?때 (.+?)(?:을|를|도)? (?:조금 |좀 |많이 |듬뿍 |더 )?넣었' + E).exec(t))) { d = m[2]; a = m[3]; }
    else return null;
    if ((ctx.items || []).some(function (it) { return normalize(it.name) === normalize(d); })) return null;
    var add = foodList(a, ctx);
    if (!add || !add.length) return null;
    var made = function (n) { var r = parseVoiceCommand((m[1] || '') + n + ' 해 먹었어', ctx); return r && r.intent === 'cook' && r.recipeId ? r : null; };
    // '김치 넣고 볶음밥' → 김치볶음밥
    var own = add.length === 1 && (ctx.recipes || []).some(function (q) { return normalize(q.name) === normalize(add[0] + d); }) ? made(add[0] + d) : null;
    var r = own || made(d);
    if (!r) return null;
    r.text = t;
    if (!own) r.with = add;
    return r;
  }

  /**
   * 함께 먹은 말: '양파 넣고 계란 볶아 먹었어'·'시리얼 우유에 말아 먹었어'·'식빵 두 쪽에 치즈 한 장 올려 먹었어'
   * → 둘 다 먹은 걸로 바꾼 말들. 아니면 null ('넣고'를 냉장고에 넣었다는 말로 듣지 않게 먼저 봐요)
   */
  function mixEat(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m, a, b;
    // '두부 넣고 김치찌개 끓여 줘'·'끓이자'·'어떻게 끓여': 부탁이나 물음이라 두부를 넣지 않고 요리만 봐요
    if (ctx && ctx.presets && t.length <= 50 && (m = /^(\S+(?: \S+)?)(?:을|를|도)? 넣고 (\S+?)(?:을|를)? (레시피(?: (?:알려|보여) ?(?:줘|주세요))?|(?:끓이|만드|만들|볶|부치)는 ?(?:법|방법)(?: ?알려 ?줘)?|(?:어떻게 |맛있게 )?(?:끓여|만들어|해|볶아|부쳐|비벼|끓이|만들|볶|부치)(?: ?먹)?(?: ?(?:줘|주세요|요|자|까|래|는 ?법|는 ?방법|고 ?싶어|고 ?싶다|을까|을래))?\??)$/.exec(t.replace(/끓일(?=까|래)/, '끓이').replace(/만들(?=까|래)/, '만들'))) && foodList(m[1], ctx) && !foodList(m[2], ctx) && (ctx.dishes ? dishFind(m[2], ctx) : null)) return [m[2] + ' ' + m[3]];
    if (!ctx || !ctx.presets || t.length > 50 || !/었(?:어|어요|다|음|습니다)$|했(?:어|어요|다|음|습니다)$|[볶부쳤였]았?(?:어|어요|다|음|습니다)$/.test(t)) return null;
    var cw = cookWith(t, ctx);
    if (cw) return [cw];
    if (!/먹었(?:어|어요|다|음|습니다)$/.test(t)) return null;
    t = t.replace(/^(?:(?:어제|그제|그저께|엊그제|오늘|방금|아까) )?(?:(?:아침|점심|저녁|간식|야식)(?:에|으로|로)? )?/, '');
    var V = '(?:볶아|부쳐|구워|끓여|삶아|비벼|말아|타|싸|찍어|얹어|올려|발라|뿌려|곁들여|넣어|섞어|쪄|데쳐|무쳐|갈아|지져|튀겨|버무려)서? ?';
    var end = '먹었(?:어|어요|다|음|습니다)$', N = '(?: ((?:[0-9]+|한|두|세|네|다섯|반) ?(?:개|쪽|장|조각|줌|컵|공기|알|팩|봉|봉지|모|숟갈|스푼|줄|병|캔|통)))?';
    var stock = function (w) { return (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(w) || (ctx.synonyms && canonical(it.name, ctx.synonyms) === canonical(w, ctx.synonyms)); }); };
    var one = function (w) { var l = foodList(w, ctx); return l && l.length ? l : null; };
    // 양을 말하지 않은 재료는 전부가 아니라 한 번 쓸 만큼만 빼요
    var small = function (list) { return smallEat(list, ctx, String(text).trim()); };
    if ((m = new RegExp('^(\\S+?)(?:을|를|도)? 넣고 (\\S+?)(?:을|를)?' + N + ' ' + V + end).exec(t)) && m[3] && one(m[1]) && one(m[2]) && stock(m[2])) return (stock(m[1]) ? [small([m[1]])] : []).concat(m[2] + ' ' + m[3] + ' 먹었어');
    // 양을 말했으면 따로따로 적어요
    if ((m = new RegExp('^(\\S+)' + N + '에 (?:다가? )?(\\S+?)(?:을|를)?' + N + ' ' + V + end).exec(t)) && (m[2] || m[4]) && one(m[1]) && one(m[3]) && stock(m[1]) && stock(m[3]))
      return [m[2] ? m[1] + ' ' + m[2] + ' 먹었어' : small([m[1]]), m[4] ? m[3] + ' ' + m[4] + ' 먹었어' : small([m[3]])];
    if ((m = new RegExp('^(.+?)(?:을|를|도)? (?:조금 |좀 )?넣고 (\\S+?)(?:을|를)? ' + V + end).exec(t)) && !/에$/.test(m[1]) && !/에 /.test(m[1])) { a = m[2]; b = m[1]; }
    else if ((m = new RegExp('^(\\S+?)에 (?:다가? )?(.+?)(?:을|를|도)? (?:조금 |좀 )?(?:넣고|올리고|얹고|뿌리고) ' + V + end).exec(t))) { a = m[1]; b = m[2]; }
    else if ((m = new RegExp('^(\\S+?)(?:을|를|은|는)? (\\S+?)에(?:다가?)? ' + V + end).exec(t))) { a = m[2]; b = m[1]; }
    else if ((m = new RegExp('^(\\S+?)에 (?:다가? )?(\\S+?)(?:이랑|랑|하고)? (?:같이 |함께 )?(?:' + V + ')?' + end).exec(t))) { a = m[1]; b = m[2]; }
    else return null;
    var la = one(a), lb = one(b);
    if (!la || !lb || la.length > 1) return null;
    var has = la.concat(lb).filter(stock);
    return has.length ? [small(has)] : null;
  }

  /**
   * 기록 직전의 안전장치: 안 한 일('두부 아직 안 뜯었어'·'김치찌개 만들려다가 안 만들었어'), 앞으로 할 일('나중에 넣을게'),
   * 모르는 일('감자 꺼냈는지 모르겠어')을 한 일로 적으려 하면 막아요. 막을 때는 대신할 명령을, 아니면 null을 돌려줘요.
   */
  var DID = '(?:다 |해 |시켜 |끓여 |구워 |볶아 )?(?:먹었|마셨|샀|사 왔|사왔|버렸|얼렸|넣었|만들었|썼|뜯었|열었|개봉했|꺼냈|옮겼|끓였|시켰|주문했|구웠|볶았|삶았|부쳤|무쳤|녹였|했)';
  var DO = '(?:다 |해 |시켜 |끓여 |구워 |볶아 )?(?:먹|마시|사|사 오|버리|얼리|넣|만들|쓰|뜯|열|개봉하|꺼내|옮기|끓이|시키|주문하|굽|볶|삶|부치|무치|녹이|하)';
  var WILL = '(?:다 |해 |시켜 |끓여 |구워 |볶아 )?(?:먹을|마실|살|사 올|버릴|얼릴|넣을|만들|쓸|뜯을|열|개봉할|꺼낼|옮길|끓일|시킬|주문할|구울|볶을|삶을|부칠|무칠|녹일|할)';
  var DOING = '(?:다 |해 )?(?:먹는|마시는|사는|사 오는|버리는|얼리는|넣는|만드는|쓰는|뜯는|여는|꺼내는|옮기는|끓이는|시키는|주문하는|굽는|볶는|삶는|하는)';
  var NOT_DONE = new RegExp('^(.+?) (?:' + [
    '(?:아직 )?(?:안|못) ' + DID + '(?:어|네|지|는데)',
    DO + '지 ?(?:않았|못했|못 했|않았는)(?:어|네|는데)',
    DO + '으?려(?:다가?|고 ?하다가?) ?(?:말았|안 ?' + DID + '|못 ?' + DID + '|깜빡했)어',
    DO + '으?려고 (?:했는데|했다가|했었는데)(?: (?:그만 |그냥 |결국 )?(?:깜빡했어|잊었어|잊어버렸어|까먹었어|말았어|귀찮았어|뒀어|(?:안|못) ' + DID + '어))?',
    DOING + ' ?(?:거|걸|것을) ?(?:깜빡했|잊었|까먹었|잊어버렸)어',
    WILL + ' 뻔(?:했어|했네)?',
    WILL + '까 봐',
    DID + '어야 (?:했는데|했어|하는데|했나)',
    DID + '으면 (?:좋겠다|좋겠어|좋았을 ?텐데)',
    '(?:' + DID + '는|(?:다 )?(?:먹은|마신|산|버린|얼린|넣은|만든|쓴|뜯은|꺼낸|옮긴|끓인|시킨|한|해 먹은|상한|떨어진)) ?줄 (?:알았어|알았네|알았는데|알고 있었어)',
    '안 ' + WILL + '(?:래| ?거야|게)',
    '(?:나중에|이따가?|내일|모레|다음에|주말에) (?:버릴|얼릴|넣을|뜯을|꺼낼|옮길|녹일)(?:게|래| ?거야| ?예정이야)',
    '(?:버릴|얼릴|넣을|뜯을|꺼낼|옮길|녹일) (?:예정이야|생각이야|계획이야)'
  ].join('|') + ')$');
  var NOT_SURE = new RegExp('^(.+?) (?:' + [
    DID + '는지 ?(?:안 ' + DID + '는지 ?)?(?:잘 )?(?:모르겠어|모르겠네|모르겠다|기억이? ?안 ?나|기억 ?안 ?나|가물가물해|헷갈려)',
    DID + '으면 ?(?:좀 )?알려 ?(?:줘|주세요)',
    '(?:누가|벌써|다|이미) ' + DID + '(?:어|나|지)\\?',
    DID + '다고 했나'
  ].join('|') + ')$');
  var WRITES = /^(?:add|eat|cook|waste|freeze|move|opened|incoming|eat-out|shop-add|expiry|qty-set|item-remove|spend|thaw)$/;
  function heldBack(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim(), ask = /[?？]\s*$/.test(t);
    t = t.replace(/[.!~?？\s]+$/, '').replace(/(어|해|줘|네|게|래|야|나|지|데)요$/, '$1') + (ask ? '?' : '');
    if (!ctx || ctx.noGuard || t.length > 45) return null;
    var no = NOT_DONE.exec(t.replace(/\?$/, '')), odd = NOT_SURE.exec(t) || (no ? null : NOT_SURE.exec(t.replace(/\?$/, '')));
    var m = no && !ask ? no : odd;
    if (!m) return null;
    var names = m[1].replace(/^(?:아 |참 |나 |내가 |(?:오늘|어제|그저께|아까|지난주에|마트에서) (?:산|사 온|받은|만든|먹다 남은) |오늘 |어제 |아까 |아침에 |점심에 |저녁에 |냉장고에 있는 )+/, '').replace(/ (?:아직|오늘|어제|아까|결국|그냥|또|하나도|전부|다)$/, '')
      .split(/(?:이랑|랑|하고|,) ?| (?:그리고) /).map(function (n) { return n.trim().replace(/(\S)(?:은|는|을|를|도|이|가)$/, function (all, a) { return knownFood(n.trim(), ctx) ? all : a; }).trim(); }).filter(Boolean);
    // '비비고 만두'·'어제 산 두부'·'마라샹궈'처럼 목록에 없는 이름도 짧은 이름이면 막아요. 다른 일이 섞인 말은 원래 길로.
    if (!names.length || !names.every(function (n) { return knownFood(n, ctx) || (n.split(' ').length <= 3 && !/밖에|빼고|남기고|말고|(?:었|았|했|렸|갔|왔|됐)|(?:는데|려고|려다|려다가|하고|먹고|사고|버리고|넣고|아서|어서|해서|니까|면서)(?: |$)/.test(n)); })) return null;
    // 원래 길로 들어 보고, 무언가를 적으려 할 때만 막아요.
    var quiet = Object.assign({}, ctx, { noGuard: true });
    var writes = splitVoice(text, quiet).some(function (x) { var r = x && x.intent ? x : parseVoiceCommand(x, quiet); return WRITES.test(r.intent) && !r.undo; }); // '안 뜯었어'는 뜯은 표시를 되돌리는 말
    if (!writes) return null;
    var body = t.slice(m[1].length);
    // 사려다 못 산 것은 장보기 이야기예요('사는 거 깜빡했어'는 담아요).
    if (/(?:사는|사 오는) ?(?:거|걸|것을)/.test(body)) return names.some(function (n) { return dishNamed(n, ctx); }) ? [{ intent: 'shop-keep', names: names, text: text }] : null;
    if (m === no) return [{ intent: /사려|샀어야|못 ?(?:샀|사)|사지 ?못/.test(body) ? 'shop-keep' : 'keep-as-is', names: names, text: text }];
    if (/뜯었|열었|개봉했/.test(body)) return [{ intent: 'opened-ask', names: names.slice(0, 1), text: text }];
    return [{ intent: 'search', names: names, text: text }];
  }
  /**
   * 하려던 일·착각·까닭을 떼고 실제로 한 말만 남겨요.
   * '김치찌개 하려다가 된장찌개 했어' → '된장찌개 했어', '두부가 없어서 계란 샀어' → '계란 샀어',
   * '계란 다 먹은 줄 알았는데 두 개 남았어' → '계란 두 개 남았어', '두부 상한 줄 알고 버렸어' → '두부 버렸어'
   */
  function realPart(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim(), m;
    if (t.length > 60) return text;
    var END = '(?:었|았|했|렸|샀|꼈|왔|켰|썼|냈|겼)(?:어|어요|다|네|음)?[.!~]*$', done = new RegExp(END);
    if ((m = /^(\S+(?: \S+)?) (?:다 |벌써 )?(?:없는|있는|먹은|산|버린|상한|떨어진|남은|얼린|넣은|쓴|지난|안 산|안 먹은) 줄 (?:알고|알았는데|알았더니|몰랐는데|모르고) (?!(?:아직 |그대로 |또 )?있)(.+)$/.exec(t))) return m[1].replace(/(\S{2,})(?:이|가|은|는|을|를)$/, '$1') + ' ' + m[2];
    // '감자 비싸서 두 개만 샀어' → '감자 두 개만 샀어'
    if ((m = /^(\S+?)(?:이|가|은|는)? (?:너무 )?(?:비싸서|싸서|없어서|떨어져서) ((?:한|두|세|네|\d+) ?[가-힣]+(?:만|씩)? (?:더 )?(?:샀|담았|시켰)\S*)$/.exec(t))) return m[1] + ' ' + m[2].replace(/(\S)만 /, '$1 ');
    // 앞에 말한 것 대신 다른 것을 했을 때만. 뒤에 이름이 없으면('두부 버리려다가 먹었어') 그대로 둬요.
    if ((m = /^(\S+(?: \S+)?) (?:해 ?먹으려|시켜 ?먹으려|만들려|끓이려|하려|사려|먹으려|시키려|넣으려|쓰려)(?:다가?|고 ?(?:했는데|했다가|하다가)) (.+)$/.exec(t)) ||
        (m = /^(\S+?)(?:이|가|은|는)? (?:없어서|안 팔아서|다 팔려서|품절이라|품절이라서|비싸서|너무 비싸서) (?:대신 )?(.+)$/.exec(t))) {
      var rest = m[2].replace(/^(?:그냥|결국|대신|못 사고|안 사고) /, '');
      if (done.test(rest) && /^\S+(?: \S+)* (?:\S+ )?(?:해 ?|끓여 ?|시켜 ?|사 ?)?\S+$/.test(rest) && !/^(?:안|못|다|또|더|그만|그냥|결국|많이|조금|하나|한|두|세|네|\d+)(?: |개)/.test(rest) && !/(?:^| )(?:안|못) \S+$/.test(rest)) return rest;
    }
    return text;
  }
  function dishNamed(n, ctx) { return (ctx.allRecipes || ctx.recipes || []).some(function (x) { return normalize(x.name) === normalize(n); }); }
  /** 냉장고에 있거나, 앱이 아는 재료·요리 이름인지 */
  function knownFood(n, ctx) {
    var k = normalize(n);
    if (!k) return false;
    if (dishNamed(n, ctx) || (ctx.items || []).some(function (x) { return normalize(x.name) === k; })) return true;
    return [].concat(ctx.presets || [], (ctx.more || []).map(function (x) { return typeof x === 'string' ? { name: x.split('|')[0], aliases: (x.split('|')[6] || '').split(' ') } : x; }))
      .some(function (x) { return normalize(x.name) === k || (x.aliases || []).some(function (y) { return y && normalize(y) === k; }); });
  }

  /** '우유 뜯고 계란은 버렸어' → ['우유 뜯었어', '계란은 버렸어']. 앞뒤가 저마다 재료 있는 한 가지 일일 때만 나눠요. */
  function clauseSay(text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var t = String(text || '').replace(/\s+/g, ' ').trim(), best = null;
    CLAUSE_ENDS.forEach(function (e) {
      var m = new RegExp('^(.*[가-힣0-9]) ' + e[0].source + ',? ((?:그리고 )?[^ ]+.* .+)$').exec(t);
      // 긴 말이 겹치면('다 먹고'와 '먹고') 먼저 적힌 쪽을 써요. 여러 번 나오면 맨 뒤에서 나누고 앞은 다시 나눠요.
      if (m && (!best || m[2].length < best[3] || m[2].length === best[3] && m[1].length < best[0].length)) best = [m[1], e[1], m[2].replace(/^그리고 /, ''), m[2].length];
    });
    if (!best || /(?:^| )안 |못 |(?:아직|그대로|많이|조금) (?:있|남)/.test(best[2])) return null;
    var left = best[0] + ' ' + best[1], right = best[2];
    // 묻는 말은 '먹었는데 우유는 언제까지야'처럼 '…는데' 뒤에서만 따로 들어요('우유 넣고 카레 만들었어'는 요리 이야기).
    var but = /는데,?$/.test(t.slice(0, t.length - best[3]).trim());
    var asks = !but ? [] : ['search', 'item-ask', 'expiry-ask', 'price-ask', 'kitchen-ask', 'keep-how', 'cook-how', 'wash-how', 'recommend'];
    var names = function (part, ask) {
      var cs = splitVoice(part, ctx).map(function (x) { return x.intent ? x : parseVoiceCommand(x, ctx); });
      return cs.length && cs.every(function (c) { return (CLAUSE_DO.indexOf(c.intent) >= 0 || ask && asks.indexOf(c.intent) >= 0) && (c.lines || c.names || []).length; })
        ? cs.reduce(function (a, c) { return a.concat(c.lines || c.names); }, []) : null;
    };
    // 뒷말에 재료가 따로 있어야 해요('우유 샀는데 버렸어'는 한 재료 이야기).
    if (!/(?:은|는|도|이랑|랑|하고|을|를)(?: |$)/.test(right) && !names(right, true)) return null;
    var l = names(left), r = l && names(right, true);
    if (!r || r.some(function (n) { return l.indexOf(n) >= 0 || /^(?:반|절반|나머지|남은|하나|둘|셋|넷|다섯|여섯|몇 ?개|일부|조금)(?:은|는|만|도|을|를|$)|^\d/.test(n); })) return null; // '반 먹고 반은 버렸어'
    // '어제 우유 뜯고 계란은 버렸어' → 뒤의 일도 어제예요.
    var day = /^(어제|그저께|그제|엊그제|\d+일 전에|(?:지난주 )?[월화수목금토일]요일에|\d+월 \d+일에) /.exec(left);
    var rs = splitVoice(right, ctx);
    if (day && !/^오늘 /.test(right) && ctx.today && !pastDate(right, ctx.today)) rs = rs.map(function (x) { return x.intent || parseVoiceCommand(x, ctx).intent === 'shop-add' ? x : day[1] + ' ' + x; });
    return splitVoice(left, ctx).concat(rs);
  }

  /**
   * 앱이 이미 아는 말로 바꿔 들어요.
   * '양파 넣는 걸 깜빡하고 김치찌개 끓였어' → '양파 빼고 김치찌개 끓였어', '두부 튀겼어' → '두부 구웠어'(해 먹은 말),
   * '만두 녹였어' → '만두 해동했어', '저녁 해 줘' → '저녁 추천해 줘'
   */
  function plainWords(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx || t.length > 45) return text;
    var FORGOT = '(?:깜빡|깜박|까먹|잊|잊어버리|잊어먹)', bare = function (n) { var x = n.replace(/(\S)(?:은|는|을|를|도|이|가)$/, '$1'); return knownFood(n, ctx) ? n : knownFood(x, ctx) ? x : ''; }, n;
    if ((m = new RegExp('^(\\S+)(?: (?:넣는|넣을|넣기로 한) (?:걸|거|것을|것))? ' + FORGOT + '(?:하)?고 (?:(?:안|못) 넣고 |그냥 )?(\\S.*)$').exec(t)) && dishNamed(m[2].split(' ')[0].replace(/(\S{2,})(?:을|를)$/, '$1'), ctx) && (n = bare(m[1]))) return n + ' 빼고 ' + m[2];
    if ((m = new RegExp('^(\\S+ (?:끓였|만들었|볶았|구웠|부쳤|했))는데 (\\S+)(?: 넣는 (?:걸|거|것을))? (?:깜빡했|깜박했|까먹었|잊었|잊어버렸|못 넣었)(?:어|네|다)$').exec(t)) && dishNamed(m[1].split(' ')[0], ctx) && (n = bare(m[2]))) return m[1] + '는데 ' + n + josa(n, '은', '는') + ' 안 넣었어';
    // '우유 깜빡하고 안 넣었어' → '우유 안 넣었어'
    if ((m = new RegExp('^(\\S+) ' + FORGOT + '(?:하)?고 ((?:안|못) \\S+)$').exec(t)) && bare(m[1])) return m[1] + ' ' + m[2];
    if ((m = /^(\S+)( \S+ (?:개|모|봉|봉지|팩|마리|장|알))? (튀겼|녹였)(?:어|네|다)$/.exec(t)) && (n = bare(m[1]))) {
      // 버터·치즈를 녹인 건 요리하는 말이에요
      if (m[3] === '튀겼') return n + (m[2] || '') + ' 구웠어';
      if (!/버터|치즈|초콜릿|초코|설탕|얼음|젤라틴/.test(n)) return n + (m[2] || '') + ' 해동했어';
    }
    if ((m = /^(?:오늘 )?(아침|점심|저녁|밥)(?:을|를)? (?:좀 )?(?:해|차려|만들어) ?줘$/.exec(t))) return m[1] + ' 추천해 줘';
    return text;
  }
  /**
   * 냉장고에는 '삼겹살'로 적혀 있는데 '돼지고기 200그램 먹었어'라고 하면 '삼겹살 200그램 먹었어'로 들어요.
   * 새로 산 말은 그대로 두고, '돼지고기'라고 적힌 것이 따로 있으면 그것이 먼저예요.
   */
  function kindWords(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim(), m;
    if (!ctx || !ctx.presets || t.length > 40 || !(m = /^([가-힣]+?)(은|는|을|를|이|가|도)? (.+)$/.exec(t))) return text;
    if (!/(?:먹었|마셨|썼|버렸|얼렸|녹였|꺼냈|뜯었|옮겼|옮겨|해동했|해동해|얼려|상했|남았|남음|(?:개|g|그램|kg|킬로|모|봉|봉지|팩|병|캔|장|알|일|까지)(?:이야|야|예요|이에요))(?:어|어요|네|다)?(?: ?(?:줘|뒀어|놨어))?[.!~]*$/.test(t) || /샀|사 ?왔|사야|장보기/.test(t)) return text;
    var has = function (w) { return (ctx.items || []).some(function (x) { return normalize(x.name) === normalize(w); }); };
    var hit = null, word = '', tail = m[2] || '';
    [m[1] + tail, m[1]].forEach(function (w, i) {
      if (hit || (i && !tail)) return;
      hit = ctx.presets.filter(function (p) { return p.name === w || (!KINDS[w] && (p.aliases || []).indexOf(w) >= 0); })[0] || null;
      if (hit) { word = w; if (!i) tail = ''; }
    });
    if (!hit || has(word) || has(hit.name)) return text;
    var kinds = (ctx.items || []).map(function (x) { return x.name; }).filter(function (n, i, arr) { return ((KINDS[n] && hit.aliases.indexOf(n) >= 0) || (KIND_MORE[hit.name] || []).indexOf(n) >= 0) && arr.indexOf(n) === i; });
    // 삼겹살과 목살이 함께 있으면 앱이 기한이 가까운 것을 고르게 두되, 새로 만들어 버리는 말만 첫 번째 것으로 이어요
    if (!kinds.length || (kinds.length > 1 && !/얼렸|얼려|\d|(?:한|두|세|네|반) ?(?:개|모|봉|팩|병|캔|장|알|근)/.test(m[3]))) return text;
    var PAIR = { '은': '는', '는': '은', '을': '를', '를': '을', '이': '가', '가': '이' }, k = kinds[0];
    if (PAIR[tail]) tail = /^[은을이]$/.test(tail) ? josa(k, tail, PAIR[tail]) : josa(k, PAIR[tail], tail);
    return k + tail + ' ' + m[3];
  }
  /**
   * 짜 둔 식단을 고치는 말. 아니면 null
   * '저녁 떡국으로 바꿔 줘' → 오늘 저녁, '내일 저녁 빼 줘' → 그 한 끼만 비우기,
   * '떡국 말고 김치찌개로 바꿔 줘' → plan-replace, '떡국 내일로 미뤄 줘' → plan-postpone
   */
  function planEdit(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx || t.length > 40) return null;
    var DAY = '(?:오늘|내일|모레|글피|(?:(?:이번|다음) 주 )?[월화수목금토일]요일)', MEAL = '(?:아침|점심|저녁)';
    var TO = '(?:으로|로) (?:바꿔|변경해|고쳐|해|바꿀래|바꾸자|하자|할래|할게|할까 봐)(?: ?(?:줘|주세요|줄래))?$';
    var dish = function (w) { return /^(?:아침|점심|저녁|오늘|내일|모레|배달|외식)$|(?:걸|거|것)$/.test(w) ? null : dishFind(w, ctx) || (/(?:볶음밥|비빔밥|덮밥|카레|찌개|전골|찜|탕|국수|파스타|스파게티|피자|치킨|돈까스)$/.test(w) ? { name: w } : null); };
    // 식단에서 찾을 요리는 이름이 똑같을 때만. '두부'가 '두부조림'으로 이어지면 재료를 고치는 말을 가로채요
    var whole = function (w) { var f = dishFind(w, ctx), n = f && f.id ? normalize(f.name) : ''; return n && (n === normalize(w) || n === normalize(recipeNick(w)) || n === normalize(w) + '라이스') ? f.name : ''; };
    var put = function (when, w) { var c = splitVoice(when + '에 ' + w + ' 먹자', ctx)[0]; if (typeof c === 'string') c = parseVoiceCommand(c, ctx); return c.intent === 'plan-set' ? c : null; }, c;
    if ((m = new RegExp('^(?:(' + DAY + ')(?:은|에)? ?)?(' + MEAL + ')(?:은|을)? ?(?:(?:메뉴|식단)(?:은|을)? ?)?(배달|외식)' + TO).exec(t))) return splitVoice((m[1] || '오늘') + ' ' + m[2] + (m[3] === '배달' ? ' 시켜 먹자' : ' 외식하자'), ctx);
    if ((m = new RegExp('^(' + DAY + ')(?:은|에)? ?(' + MEAL + ')(?:은|을|만)? 빼 ?(?:줘|주세요|줄래)$').exec(t))) return [m[1] + ' ' + m[2] + ' 비워 줘'];
    if ((m = new RegExp('^(?:(' + DAY + ')(?:은|에)? ?)?(?:(' + MEAL + ')(?:은|을|에)? ?)?(?:(?:메뉴|식단)(?:은|을|에서)? ?)?(\\S+?)(?: 말고|을|를| 대신) (\\S+?)' + TO).exec(t)) && whole(m[3]) && dish(m[4])) {
      c = put((m[1] || '오늘') + ' ' + (m[2] || '저녁'), m[4]);
      return c ? [{ intent: 'plan-replace', from: whole(m[3]), recipeId: c.recipeId, name: c.name, day: m[1] ? c.day : null, meal: m[2] ? c.meal : null, text: text }] : null;
    }
    if ((m = new RegExp('^(?:(' + DAY + ')(?:은|에)? ?)?(' + MEAL + ')(?:은|을|에)? ?(?:(?:메뉴|식단)(?:은|을)? ?)?(\\S+?)' + TO).exec(t)) && dish(m[3])) return (c = put((m[1] || '오늘') + ' ' + m[2], m[3])) ? [c] : null;
    if ((m = new RegExp('^(\\S+?)(?:은|는|을|를)? (' + DAY + ')(?:로|으로)? ?(?:(' + MEAL + ')(?:으로|로)? ?)?(?:미뤄|미룰래|미루자|옮겨|옮길래|옮기자)(?: ?(?:줘|주세요|줄래))?$').exec(t)) && whole(m[1])) {
      c = put(m[2] + ' ' + (m[3] || '저녁'), m[1]);
      return c ? [{ intent: 'plan-postpone', name: whole(m[1]), day: c.day, meal: m[3] ? c.meal : null, text: text }] : null;
    }
    return null;
  }
  /** 어디 있는 것인지 말했으면 그쪽 것을 먼저: '냉동실에 있는 만두 먹었어'. 말한 자리에 없으면 순서 그대로 */
  function preferSide(list, text) {
    var t = String(text || ''), side = /냉동실(?:에|에서)? |(?:^|\s)(?:얼린|언|냉동된) |얼려 ?(?:둔|놓은)/.test(t) ? 'freezer' : /냉장실(?:에|에서)? /.test(t) ? 'fridge' : /(?:실온|상온)(?:에|에서)? |밖에 (?:둔|있는) /.test(t) ? 'pantry' : '';
    if (!side || list.length < 2) return list;
    return list.filter(function (x) { return x.location === side; }).concat(list.filter(function (x) { return x.location !== side; }));
  }
  /**
   * 못 알아들은 말에 먼저 보여 줄 뜻 네 개. 말에 든 낱말로 고르고, 모자라면 재료가 냉장고에 있는지로 채워요.
   * 묻는 말이면 기록을 바꾸는 뜻을 앞세우지 않아요.
   */
  function teachPicks(text, ctx) {
    var t = String(text || ''), out = [], add = function () { for (var i = 0; i < arguments.length; i++) if (out.indexOf(arguments[i]) < 0) out.push(arguments[i]); };
    var asks = /[?？]\s*$|(?:까|나|니|냐|가|지|돼|되)(?:요)?[\s.!~]*$/.test(t) && !/(?:했|었|았|졌|샀|썼|렸|셨)지[\s.!~]*$/.test(t);
    if (/원|돈|값|비싸|비싼|싸게|결제|영수증|카드/.test(t)) add.apply(null, asks ? ['spend-ask', 'spend'] : ['spend', 'spend-ask']);
    if (/식단|메뉴|아침|점심|저녁|도시락/.test(t)) add('plan-what', 'plan-set', 'recommend');
    if (/요리|해 ?먹|레시피|만들/.test(t)) add('recommend', 'plan-what');
    if (/장보|마트|시장|사야|사자|살 ?거|떨어/.test(t)) add('shop-add', 'nav:shopping');
    if (!asks) {
      if (/얼[리려렸]|냉동/.test(t)) add('freeze');
      if (/옮|꺼내|꺼냈|칸|자리/.test(t)) add('move');
      if (/까지|기한|날짜/.test(t)) add('expiry');
      if (/버[리려렸]|상했|썩|곰팡|쉬었|쉰/.test(t)) add('waste');
      if (/먹|마[시셨]|썼|비웠/.test(t)) add('eat');
      if (/샀|사 ?왔|받|넣|생겼|들어왔/.test(t)) add('add');
    }
    var has = (ctx && ctx.items || []).some(function (it) { return it.name.length > 1 && t.indexOf(it.name) >= 0; });
    if (asks) add('search', 'recommend', 'list-ask', 'today');
    else if (has) add('eat', 'waste', 'search', 'expiry');
    else add('add', 'shop-add', 'eat', 'recommend');
    return out.slice(0, 4);
  }

  /** 뜻은 그대로 두고 헷갈리는 꾸밈말만 떼요. 묻는 말은 건드리지 않아요. */
  function tidySay(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim(), m;
    if (!t || t.length > 50) return text;
    var asked = /[?？]$/.test(t);
    if (asked && !/뜯었(?:어|지|니)\?$/.test(t)) t = t.replace(/[?？]+$/, '');
    else if (/[?？]/.test(t.slice(0, -1))) return text;
    var bare = t;
    // '밥 얼려 둔 거 먹었어'는 얼린 게 아니라 냉동실 밥을 먹은 것
    var KEPT = '(?:얼려|냉동해|냉동시켜) ?(?:둔|놓은|뒀던|놨던|두었던)', DID = '(?=(?:\\S+ ){0,3}(?:(?:데워|녹여|구워|볶아|끓여|꺼내|해동해)(?:서)? ?)?(?:먹|마셨|마시|썼|쓰|언제|얼마|몇|며칠|있|남았|유통기한|기한))';
    t = t.replace(new RegExp('^(\\S+) ' + KEPT + ' (?:거|것|걸)(?:를|을)? ' + DID), '냉동실에 있는 $1 ').replace(new RegExp('^' + KEPT + ' (?!거|것|걸)' + DID), '냉동실에 있는 ');
    // '유통기한 지난 두부 먹었어'·'두부 유통기한 지났는데 먹었어' → 먹은 것
    t = t.replace(/^(?:유통기한|소비기한|기한|날짜)(?:이|가)? (?:지난|넘은) (?!거|것|걸)(\S+) ((?:먹|마셨|썼)\S*)$/, '$1 $2')
      .replace(/^(\S+) (?:유통기한|소비기한|기한|날짜)(?:이|가)? (?:지났|넘었)는데(?: 그냥)? ((?:먹었|마셨|썼)(?:어|어요|다|지))([.!~]*)$/, '$1 $2$3');
    // '엄마한테 계란 사 오라고 했어' → 계란 (누구에게 시켰는지는 장보기 이름이 아니에요)
    if ((m = /^\S+(?:한테|에게|보고|더러) (\S.*?) (?:좀 )?(?:사 ?오라고|사 ?와 ?달라고|사 ?다 ?달라고|사 ?달라고) (?:해|했어|했어요|할래|할게|부탁했어|말해 줘|전해 줘|문자해 줘)([.!~]*)$/.exec(t))) return m[1] + ' 사 오라고 했어' + m[2];
    t = t.replace(/ (?:공짜로|덤으로|서비스로|무료로|거저) (?=(?:받|얻|샀|주|줬))/, ' ')
      .replace(/(1 ?\+ ?1|2 ?\+ ?1|원 ?플러스 ?원|투 ?플러스 ?원)(?:이라서|이라|이길래|이어서|여서)? ?(?:행사|할인|세일)?(?:라서|이라서|해서|하길래|하기에|로|으로|이라|라|이길래)? (?=(?:\S+ ){0,2}(?:샀|사 ?왔|담았|구매))/, '$1 ')
      // 몇 개인지 따로 말했으면 그 수가 맞아요: '1+1이라 두 개 샀어'
      .replace(/ (?:1 ?\+ ?1|2 ?\+ ?1|원 ?플러스 ?원|투 ?플러스 ?원) (?=(?:\d+|한|두|세|네|다섯|여섯) ?(?:개|모|팩|봉|봉지|병|캔|통|판)(?:를|을)? (?:샀|사 ?왔))/, ' ');
    // '삼겹살 반 먹고 반 얼렸어'의 두 번째 '반'은 남은 것 전부예요
    t = t.replace(/^(\S+) (?:반|절반|반쪽)(?:은|만)? (먹고|마시고|쓰고) (?:나머지 )?(?:반|절반|반쪽)(?:은)? (\S.*)$/, '$1 반 $2 나머지 $3');
    // 묻는 말을 앱이 아는 말로: 답은 같아요
    t = t.replace(/^누가 (?:내 |우리 )?(\S+?)(?:을|를|은|는)? ((?:또 |다 |벌써 )?(?:먹었|마셨|버렸|샀|사 ?왔|뜯었|썼)\S*)$/, '$1 누가 $2')
      .replace(/^(\S+?)(?:은|는|을|를)? 왜 (?:아직 |여태 )?안 ?(?:먹었|먹고|마셨|썼)\S*(?: 있어)?$/, '$1 있어')
      .replace(/^(\S+) \S*(?:원|천|만) ?(?:보다 싸면|이하면|밑이면|안 ?넘으면) (?:사|사자|살래|사야지|사 와|사 줘)$/, '$1 사야 해')
      .replace(/^(\S+) (?:그냥 )?버리는 (?:게|편이) (?:나을까|낫겠지|좋을까|낫나|나으려나)(?:요)?$/, '$1 버려야 할까')
      .replace(/^(\S+) (?:얼리는 (?:게|편이) (?:나을까|좋을까|낫나|좋나)|(?:얼리|냉동하)면 (?:맛없어질까|맛없어지나|맛없나|안 ?되나|안 ?될까|안 ?돼)|(?:냉동실로|냉동실에) 옮(?:길까|겨야 할까|겨야 하나))(?:요)?$/, '$1 얼려도 돼')
      .replace(/^(\S+) (?:사|넣어|냉장고에 넣어) ?(?:놓으면|두면) (?:오래|며칠|얼마나) 가(?:요)?$/, '$1 보관법')
      .replace(/^(\S+) 사면 (?:오래|며칠|얼마나) 가(?:요)?$/, '$1 보관법')
      .replace(/^(\S+) (?:남으면|남기면|남은 거|남은 건) 어떻게 (?:해|하지|할까|둬|보관해)(?:요)?$/, '$1 보관법')
      .replace(/^(\S+) (?:1 ?\+ ?1|원 ?플러스 ?원)(?:이면|하면| 하면|인데)? (?:살까|사도 돼|사야 하나)(?:요)?$/, '$1 살까')
      .replace(/^(\S+) 있으면 안 ?사도 (?:돼|되지|되나|될까)(?:요)?$/, '$1 있어')
      .replace(/^(\S+) 뜯었(?:어|지|니)\?$/, '$1 뜯었나')
      // '두부 꺼내도 돼'·'우유 뜯어도 될까' → 아직 먹어도 되는지
      .replace(/^((?:이 |그 )?\S+?)(?:은|는|을|를)? (?:지금 |이제 )?(?:꺼내도|뜯어도|따도|해 먹어도) (돼|돼요|되나|되나요|될까|될까요|괜찮아|괜찮을까|되겠지)$/, '$1 먹어도 $2');
    t = t.replace(/(^| )노랑 (?=파프리카|호박|고추|피망|양파)/g, '$1노란 '); // '파랑 양파'·'대파랑 양파'는 색이 아니라 파와 양파예요
    // '오이소박이랑'은 '오이소박'이 아니라 '오이소박이'
    t = t.replace(/([가-힣]*(?:소박|볶|말랭|계란말|달걀말|[어미치선장]구))이랑 /g, '$1이하고 ');
    // 돈 이야기: 실제로 낸 금액만 남겨요
    var W = '((?:[\\d,.]+|[일이삼사오육칠팔구십백천만]+)(?: ?[\\d,일이삼사오육칠팔구십백천만]+)*원)';
    if (/원/.test(t)) {
      t = t.replace(new RegExp('^(?:다 ?해서|합쳐서|합해서|전부|총|모두 ?해서|합계|한|대충|대략|약) ?' + W + '(?: ?(?:정도|쯤))? ?(?:나왔어|나왔다|나왔네|썼어|쓴 것 같아|쓴 거 같아|들었어|결제했어|이야)(?:요)?$'), '$1 썼어')
        .replace(new RegExp('^영수증(?:을)? ?(?:보니까|보니|에|에는) ?(?:총 )?' + W + ' ?(?:이야|이네|이더라|나왔어|찍혔어|이래)(?:요)?$'), '$1 썼어')
        // '원래 4000원인데 3000원에 샀어'·'2000원이 아니라 3000원이었어'
        .replace(new RegExp('(^| )(?:원래|정가) ?' + W + '(?:인데|짜리인데|짜리를|하는데|하는 걸|이었는데) ?(?=\\S.*원)'), '$1')
        .replace(new RegExp('^(\\S+?)(?:은|는|이|가)? ' + W + '(?:이|은)? ?(?:아니라|아니고|말고) ' + W + '(이었어|이야|이었다|이에요|이었어요)$'), '$1 $3$4')
        .replace(new RegExp('^' + W + '(?:이|은)? ?(?:아니라|아니고|말고) ' + W + ' (썼어|들었어|나왔어|결제했어)$'), '$2 $3')
        .replace(new RegExp('^(\\S+?)(?:을|를)? ' + W + '(?:에|에다|주고)? 사 ?먹었(?:어|어요|다|지)$'), '$1 외식 $2 썼어');
      // '두부 2000원 우유 3000원 해서 5000원 썼어'의 합계를 한 번 더 적지 않아요
      var SUM = new RegExp('^(.+원.*원) ?(?:이렇게 )?(?:해서|합쳐서|합해서|다 ?해서|총) ?(?:총 |다 ?해서 )?' + W + ' ?(?:썼어|나왔어|들었어|냈어|결제했어)(?:요)?$').exec(t);
      if (SUM) t = SUM[1];
    }
    // 장보고 정리할 때 하는 말을 앱이 아는 말로
    t = t.replace(/^(\S+?)(?:이|가|은|는)? (오늘|내일|모레|글피|[월화수목금토일]요일에?|이따가?|저녁에|아침에) (?:도착해|도착한대|도착할 ?거야|도착 ?예정이야|와|온다|올 ?거야|온다고 했어)(?:요)?$/, '$1 $2 온대')
      .replace(/^(?:\S+에서 |오늘 |아까 )+(\S+?)(?:을|를)? (?:땄|캤|뽑았|수확했)(어|어요|다|지)$/, '$1 따 왔$2')
      .replace(/^(\S+?)(?:은|는|을|를|이|가)? (?:유통기한|소비기한|기한)(?:이)? ?(?:임박해서|임박이라|얼마 안 남아서|짧아서)(?: (?:싸게|할인해서|세일해서|반값에))? (샀|사 ?왔)/, '$1 $2')
      .replace(/^(\S+?)(?:을|를|은|는)? (?:샀는데|사서|사 ?와서) (?:바로|그 ?자리에서|오자마자|집에 오자마자) (?=\S+$)/, '$1 ')
      .replace(/^(\S+?)(이랑|랑|하고|과|와) (\S+?)(?:을|를)? (샀|사 ?왔)는데 \3(?:은|는) (\S+ ?(?:개|모|팩|봉|봉지|병|캔|통|판|단|kg|g))(?:야|예요|이에요|이야|였어)?$/, '$1$2 $3 $5 $4어')
      .replace(/^(\S+?)(?:을|를|은|는)? 냉장고에서 뺐(어|어요|다|지)$/, '$1 냉장고에서 꺼냈$2')
      .replace(/^(\S+?)(?:을|를|은|는)? (?:냉장고 )?(?:문짝|문 ?쪽|문 칸|야채 ?칸|채소 ?칸|신선 ?칸|과일 ?칸|윗칸|아랫칸|맨 ?위 ?칸|맨 ?아래 ?칸|서랍)에(?:다가?)? (넣었|뒀|놨|두었|놓았)(어|어요|다|지)$/, '$1 냉장실에 넣었$3')
      .replace(/^장보기만 (?:하면|보면) (?:돼|된다|되겠다|끝)(?:요)?$/, '장보기 보여 줘')
      .replace(/^살 ?(?:거|것) (?:다|전부|모두) (?:샀|사 ?왔)(어|어요|다|지)$/, '장보기 다 샀어')
      .replace(/^(\S+?)(?:을|를)? (?:사 ?오는|사는) (?:거|것) (?:잊지 ?마|까먹지 ?마|잊지 ?말자|까먹지 ?말자|잊지 ?말아 ?줘|잊으면 안 ?돼)(?:요)?$/, '$1 사야 해')
      .replace(/^(\S+(?: \S+){0,3}?)만 (?:사면|사 ?오면) (?:돼|된다|되겠다|될 ?것 ?같아)(?:요)?$/, '$1 사야 해')
      .replace(/^(\S+?)(?:을|를|은|는)? (?:어디(?:에|다|다가)?) (?:두지|둘까|두면 돼|둬야 해|둬야 돼|넣지|넣을까|넣어야 해|넣어야 돼|보관해|보관하지|보관할까)(?:요)?$/, '$1 보관법')
      .replace(/^(\S+?)(?:이|가|은|는)? 맛이 (?:이상해|이상하네|이상한데|갔어|갔네|간 것 같아|좀 이상해)(?:요)?$/, '$1 냄새 나');
    // '고기 비싸서 안 샀어'의 '비싸서'는 이름이 아니에요
    t = t.replace(/^(\S+?)(?:이|가|은|는)? (?:너무 |좀 |많이 )?(?:비싸서|비싸길래|비싸가지고) (?=(?:그냥 )?(?:안|못) ?샀)/, '$1 ');
    // 도로 돌려준 건 먹은 것도 버린 것도 아니에요
    t = t.replace(/^(\S+?)(?:을|를|은|는)? (?:반품|환불|취소)(?:했|받았|시켰)(?:어|어요|다|지)[.!~]*$/, '$1 지워 줘')
      .replace(/ 먹다가? (?:남겼|말았|남았)(?:어|어요|다|지)[.!~]*$/, ' 조금 먹었어');
    return t === bare ? text : asked ? t.replace(/\?$/, '') + '?' : t;
  }

  /**
   * 엉뚱하게 적히던 말. 아니면 null
   * '양파 넣고 계란 먹었어'(양파를 새로 넣지 않게), '두부나 콩나물 사야 해'(둘 중 무엇인지 묻기), '내일 저녁 외식이야'(식단에 외식)
   */
  /**
   * 있던 재료를 어떻게 했다는 말인데 양까지 붙으면 새로 산 것으로 듣던 것: '감자 두 개 썰어 뒀어'·'계란 두 개 깼어'·'두부 반 모 태웠어'.
   * 손질·상태를 말한 것은 양을 떼고, 없어진 것은 말한 만큼 빼는 말로 바꿔요. 아니면 null
   */
  function doneSay(t, ctx) {
    var N = '(?:[0-9.]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|반|몇) ?(?:개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|장|쪽|조각|줄|g|그램|kg|ml|L|리터|잔|컵|공기|그릇|근|토막|알)(?: 반)?';
    var m, at = null;
    // 이름을 길게 잡으면 양까지 먹으니, 양이 있으면 그 앞까지만 이름이에요
    var q = new RegExp('^(.+?) (' + N + ')(?:을|를|이|가|은|는)?((?:으로|로)? .+)$').exec(t);
    if (q && knownFood(q[1], ctx)) at = { food: q[1], amt: ' ' + q[2], did: q[3].trim() };
    else if ((m = /^(\S+?)(?:을|를|이|가|은|는)? (.+)$/.exec(t)) && (knownFood(m[1], ctx) || (m = /^(\S+) (.+)$/.exec(t)) && knownFood(m[1], ctx))) at = { food: m[1], amt: '', did: m[2] };
    if (!at) return null;
    var P = '(?:어|았어|었어|어요|다|음|네|네요|습니다)?$', is = function (re) { return new RegExp('^(?:다 |미리 |좀 )?(?:' + re + ')' + P).test(at.did); };
    if (is('다졌|썰었|(?:껍질(?:을)? ?)깠|(?:껍질(?:을)? ?)벗겼|양념했|양념해 ?(?:뒀|놨|놓았)|재웠|재워 ?(?:뒀|놨|놓았)|씻었|손질했|절였|(?:썰어서|잘라서|다져서) ?(?:통|봉지|지퍼백|그릇)에 ?(?:담았|넣었|담아 ?(?:뒀|놨)|넣어 ?(?:뒀|놨))|(?:썰어|다져|씻어|깎아|손질해|절여|삶아|데쳐) ?(?:뒀|놨|놓았)')) return [at.food + ' 손질했어'];
    if (/^(?:집에 |그냥 |아직 )?굴러 ?다(?:녀|니네|닌다|녀요)$/.test(at.did)) return [at.food + '로 뭐 해 먹지'];
    if (is('맛봤|맛 봤|맛만 봤')) return [at.food + ' 손질했어'];
    // '우유 먹으려고 샀어'는 산 거예요
    var why = /^(?:\S+ )?\S*(?:먹|쓰|끓이|굽|구우|볶|만들|하)(?:으)?려고 ?(샀|사 ?왔)(?:어|어요|다|음|습니다)?$/.exec(at.did);
    if (why) return [at.food + at.amt + ' 샀어'];
    if (!at.amt) return null;
    // 마음·버릇·질문은 넣은 것도 뺀 것도 아니에요. 양을 떼면 이미 알아듣는 말이에요
    if (/^(?:이따가? ?|나중에 ?|지금 ?)?(?:(?:먹을|마실|쓸|구워 ?먹을|삶아 ?먹을)게|먹어|마셔|써|삶아|끓여|구워|볶아)(?:요)?$/.test(at.did)) return [{ intent: 'confirm', cmd: Object.assign(parseVoiceCommand(at.food + at.amt + ' 먹었어', ctx), { text: at.food + at.amt + ' 먹었어' }), text: t }];
    var V = '(?:먹|쓰|써|버리|버려|끓이|끓여|삶|삶아|굽|구워|볶|볶아|마시|마셔)';
    if (new RegExp('^(?:(?:\\S+(?:가|이|는|은)|잘|안|못|더|덜|다|좀|자주|맨날|매일|꼭|얼른|빨리|좋아해서|구워|삶아|끓여|볶아) )*' + V + '(?:' +
      '야지|야겠(?:다|어)|야 ?(?:하는데|되는데|돼|해|하나|할까)|어야 ?(?:하는데|되는데|돼|해|하나|할까)|어야지|어야겠(?:다|어)|자|지 ?말자|지 ?말(?:래|라고 했어|라고 해)|진? ?않았어|는 ?중(?:이야)?|나|기 ?(?:싫어|싫다|귀찮아|아까워|아깝다)|기 전에 .+|' +
      '을 ?(?:예정이야|예정|사람)|려고(?: 했어)?|으려고(?: 했어)?|는 ?(?:법|방법)|은 ?지 .+|은 ?적 .+|고 (?:남겼어|체했어)|어도 .+|겠어|어|방 봤어)(?:요)?$').test(at.did) ||
      /^(?:\S+(?:가|이) 남겼어|드실래|드세요|드시겠어요|없어졌으면 .+|덜 먹었어)(?:요)?$/.test(at.did)) return [at.food + ' ' + at.did];
    if (is('태웠|태워 ?먹었|태워 ?버렸')) return [at.food + at.amt + ' 버렸어'];
    // 집에 없는 재료면 새로 넣지 않고, 없다고 답하는 쪽으로 보내요
    var has = (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(at.food) || canonical(it.name, ctx.synonyms) === canonical(at.food, ctx.synonyms); });
    if (/^(?:으로|로)?\s?(?:저녁|점심|아침|끼니)(?:을|를)? 때웠(?:어|어요|다)$/.test(at.did)) return [at.food + at.amt + ' 먹었어'];
    if (is('남겼')) return [at.food + at.amt + ' 남았어'];
    if (is('깼|깨뜨려 ?넣었|풀었|조렸')) return [at.food + at.amt + ' 썼어'];
    if (/^(?:으로|로) ?(?:반찬|간식|안주|국|찌개|요리) ?(?:했|만들었|해 ?먹었)(?:어|어요|다)$/.test(at.did)) return [at.food + at.amt + ' 썼어'];
    if (is('녹였' + (has ? '' : '|해동했'))) return [at.food + (has ? at.amt : '') + ' 해동했어'];
    if (/^(?:(?:옆집|이웃|친구|엄마|어머니|부모님|할머니|언니|누나|동생|이모|강아지|고양이)(?:에게|한테|네|께)? ?)?(?:빌려 ?줬|나눠 ?줬|줬|드렸|갖다 ?드렸|갖다 ?줬)(?:어|어요|다|습니다)$/.test(at.did)) return [at.food + at.amt + (has && !/(?:잔|컵|공기|그릇|g|그램|ml|L|리터|근)$/.test(at.amt) ? ' 나눠 줬어' : ' 먹었어')];
    if (/^(?:싫어해?|냄새 ?나|냄새가 나|말랐어|시들었어|시들해|맛없어|맛있었어|상한 것 ?같아|(?:반품|환불)(?:했|받았)어|얼었어|얼어 ?버렸어|밖에 ?(?:뒀|놨)어)(?:요)?$/.test(at.did)) return [at.food + ' ' + at.did];
    return null;
  }

  /**
   * 산 다음에 한 일까지 이어 말한 것 → 남은 만큼만 넣어요. 첫 번째 양을 버리거나 먹은 양으로 듣지 않게요.
   * '계란 한 판 샀는데 두 개 깨졌어' → '계란 28개 샀어'. 아니면 null
   */
  function boughtThen(t, ctx) {
    var BUY = '(?:샀|사 ?왔|사 ?놨|받았|얻었|왔|주문했|시켰)(?:는데|고|지만)|사서|사 ?와서|받아서|얻어서';
    var m = new RegExp('^((?:오늘|방금|아까|어제|그저께|마트에서|시장에서|쿠팡에서|엄마가|친구가) )?(\\S+(?: \\S+){1,3}?) (?:' + BUY + ') ?(?:그 ?중에? |벌써 |오는 길에 )?(하나|둘|셋|넷|반|(?:\\d+|한|두|세|네|다섯|여섯) ?(?:개|장|봉지|봉|팩|병|캔|모|g|그램|그람|마리|송이|알|쪽|조각|줄|컵)|\\d+)(?:은|는|이|가|을|를)? (.+)$').exec(t);
    var p = m && shopParts(m[2].replace(/(?:을|를|이|가)$/, ''));
    if (!p || !(p.qty > 0) || !p.unit || !knownFood(p.name, ctx)) return null;
    var word = { '하나': 1, '둘': 2, '셋': 3, '넷': 4 }[m[3]], part = word ? { qty: word, unit: p.unit } : m[3] === '반' ? { qty: p.qty / 2, unit: p.unit } : shopParts(p.name + ' ' + m[3]);
    var same = function (u) { return /^(?:그램|그람)$/.test(u) ? 'g' : u; };
    if (!(part.qty > 0) || part.qty > p.qty || same(part.unit || p.unit) !== same(p.unit)) return null;
    var how = m[4], rest = null, f = /^(.+?)(?:고|어서|아서) (?:나머지|남은 ?(?:거|것|건)|반)(?:은|는)? (.+)$/.exec(how);
    if (f) { how = f[1] + '었어'; rest = f[2]; }
    var FRZ = /^(?:다 )?(?:(?:썰어서|소분해서|나눠서|씻어서|손질해서) )?(?:얼렸|얼려 ?(?:놨|뒀)|냉동했|냉동실에 ?(?:넣었|뒀|넣어 ?(?:놨|뒀)))(?:어|어요|다|음)?$/;
    var act = function (h) {
      h = h.replace(/(?:어|아)?(?:요|네|네요)$/, function (x) { return /^(?:네|네요)$/.test(x) ? '어' : x.replace('요', ''); });
      if (/(?:안|못|덜) |지 않/.test(h)) return '';
      if (/(?:깨졌|깼|깨져|썩었|썩어|상했|상해|곰팡이|터졌|버렸|물렀)/.test(h)) return '버렸어';
      if (/(?:줬|드렸|나눴)(?:어|다)?$/.test(h)) return '나눠 줬어';
      if (/^(?:\S+ ){0,3}(?:먹|마시|마셨|썼|해치웠|먹어 ?치웠)(?:었)?(?:어|다)?$/.test(h) && /(?:먹|마시|마셨|썼|해치웠)/.test(h)) return '먹었어';
      if (/^(?:다 )?(?:삶았|구웠|볶았|끓였|부쳤|튀겼|쪘|요리했)(?:어|다)?$/.test(h)) return '먹었어';
      return FRZ.test(h) ? '얼렸어' : '';
    };
    var a = act(how), b = rest ? act(rest) : '', amt = function (q) { return p.name + ' ' + formatQty(q, p.unit); }, lead = m[1] || '', left = p.qty - part.qty;
    // 남겨 두었거나 앞으로 먹을 것이면 산 것만 적어요
    if (!a && !rest && /^(?:안|못|아직 안) ?(?:먹|마시|마셨|썼|뜯)\S*$|^(?:먹을|쓸|버릴|줄|얼릴) (?:거야|거예요|예정이야)$|^(?:내일|나중에|이따) .*(?:자|게|래|거야)$/.test(how)) return [lead + amt(p.qty) + ' 샀어'];
    if (!a || (rest && b !== '얼렸어')) return null;
    if (a === '얼렸어') return rest || !(left > 0) ? null : [lead + amt(left) + ' 샀어', lead + amt(part.qty) + ' 냉동실에 넣었어'];
    // 전부터 있던 것 말고 산 것에서 빼고, 남은 만큼만 넣어요
    if (rest) return left > 0 ? [lead + amt(left) + ' 냉동실에 넣었어'] : null;
    return left > 0 ? [lead + amt(left) + ' 샀어'] : null;
  }

  /**
   * 같은 재료가 여러 묶음일 때 '두부 하나 남았어' → 모두 합쳐 그만큼만 남겨요. 먼저 먹을 것부터 없어진 걸로 봐요.
   * lots는 먼저 먹을 순서. 돌려주는 값은 [{ id, qty }](0이면 없어진 묶음), 단위나 자리가 달라 합칠 수 없으면 null
   */
  /**
   * '우유 두 개 있네'의 '개'는 팩·모·병을 세는 말이기도 해요. 그때는 적어 둔 단위를 그대로 써요.
   * 계란·만두처럼 한 묶음에 여러 개가 든 재료(packs)나, 적어 둔 묶음 수보다 많이 '남았다'고 한 것은 낱개로 봐요.
   */
  function countUnit(item, qty, unit, packs, text) {
    var iu = (item && item.unit) || '';
    if (unit !== '개' || !/^(?:모|팩|병|봉지?|통|갑|캔|단|포기|송이|마리|박스|망)$/.test(iu)) return unit;
    if (Object.keys(packs || {}).some(function (k) { return packs[k].unit === '개' && normalize(item.name).slice(-normalize(k).length) === normalize(k); })) return unit;
    var liquid = Object.keys(packs || {}).some(function (k) { return packs[k].unit === 'ml' && normalize(item.name).slice(-normalize(k).length) === normalize(k); });
    if (!liquid && /남/.test(text || '') && /^(?:팩|봉지?|통|박스|망)$/.test(iu) && Number(qty) > Number(item.qty)) return unit;
    return iu;
  }

  function leftOver(lots, qty, unit) {
    if (!lots || lots.length < 2 || !(qty > 0)) return null;
    // '두부 두 개 남았어'의 '개'는 모·팩·병을 세는 말이기도 해요
    var u = !unit || (unit === '개' && /^(?:모|팩|병|봉지?|통|캔|단|포기|송이|마리|알|장)$/.test(lots[0].unit)) ? lots[0].unit : unit;
    if (lots.some(function (x) { return x.unit !== u || x.location !== lots[0].location || !(Number(x.qty) > 0); })) return null;
    var need = qty, out = lots.slice().reverse().map(function (x) {
      var keep = Math.min(Number(x.qty), need);
      need = Math.round((need - keep) * 100) / 100;
      return { id: x.id, qty: keep };
    });
    // 적어 둔 것보다 많이 남았다고 하면 가장 나중 묶음에 더해요
    out[0].qty = Math.round((out[0].qty + need) * 100) / 100;
    return out.reverse();
  }

  /**
   * '우유 있고 두부는 버려 줘'처럼 앞 재료는 상태만 말하고 뒤 재료에 할 일을 말한 것 → 나눠요. 뒤의 일이 앞 재료에 묻지 않게요.
   * 앞 재료에 할 일이 없으면 뒷말만 돌려줘요. 아니면 null
   */
  function twoFoods(t, food) {
    // '우유 냉동실에 넣어 주고 두부는 버려 줘'·'우유 꺼내 놓고 두부는 뜯었어'
    var g = /^((\S+?)(?:이|가|은|는|을|를)? (?:\S+ ){0,3}?(?:넣어|버려|얼려|옮겨|담아|빼|지워|꺼내|뜯어)) ?(주고|놓고|두고|놨고|뒀고|놨는데|뒀는데) (?:그리고 )?((\S+?)(?:은|는|이|가|을|를)? .+)$/.exec(t);
    if (g && food(g[2]) && food(g[5]) && g[2] !== g[5]) return [g[1] + (g[3] === '주고' ? ' 줘' : ' 놨어'), g[4]];
    var m = /^(\S+?)(?:이|가|은|는|을|를)?((?: (?:하나|둘|셋|[0-9]+|한|두|세|네|다섯|반)(?: ?(?:개|모|팩|병|봉지|장|알|캔|통|판|단))?)?) ((?:아직 |많이 |조금 |다 |벌써 )?(?:있고|있는데|남았고|남았는데|없고|없는데|떨어졌고|떨어졌는데|사고|사야 ?(?:되고|하고|되는데|하는데)|(?:샀|사 ?왔|얼렸|뜯었|버렸|먹었|마셨|썼)(?:고|는데)|얼리고|안 ?\S+었(?:고|는데)|상한 것 ?(?:같고|같은데))|(?:\S+(?:한테|에게)? )?(?:주고|줬고|드리고|드렸고)|(?:(?:유통|소비)?기한(?:은|이)? )?\S+까지(?:고|이고|인데)) (?:그리고 )?(\S+?)(은|는|이|가|을|를|도)? (.+)$/.exec(t);
    if (!m || !food(m[1]) || !food(m[4]) || m[1] === m[4]) return null;
    var a = m[1], n = m[2], how = m[3], rest = m[4] + (m[5] || '') + ' ' + m[6], b = m[6];
    // 둘을 함께 묻거나 함께 사려는 말은 그대로 들어요
    if (m[5] === '도' || /[?？]$/.test(t) || /(?:있|남았|없)(?:고|는데)$/.test(how) && /^(?:있어|있나|있지|없어|없네|없다|있고|없고)/.test(b)) return null;
    if (/안 ?\S+었(?:고|는데)$/.test(how)) return [rest];
    if (/상한/.test(how)) return [a + ' 상한 것 같아', rest];
    if (/사야/.test(how)) return /사야|장보기에 |담아|떨어졌/.test(b) ? null : [a + n + ' 사야 돼', rest];
    if (/얼리고$|(?:샀|왔|얼렸|뜯었|버렸|먹었|마셨|썼)(?:고|는데)$/.test(how)) return [a + n + ' ' + how.replace(/얼리고$/, '얼렸고').replace(/(?:고|는데)$/, '어')].concat(/^(?:아직 |그대로 |더 )+(?:있어|남아 ?있어|남았어)$/.test(b) ? [] : [rest]);
    if (/사고$/.test(how)) return /사야|사자|살래|살 거|사 ?줘|사 ?와|장보기|담아|떨어졌|샀|사 ?왔/.test(b) ? null : [a + n + ' 샀어', rest];
    if (/(?:있고|있는데|남았고|남았는데)$/.test(how)) return n && /남/.test(how) ? null : [rest];
    if (/없(?:고|는데)$/.test(how)) return /사야|장보기|떨어졌|담아/.test(b) ? null : [rest];
    if (/떨어졌/.test(how)) return /떨어졌|사야|장보기|담아/.test(b) ? null : [a + ' 떨어졌어', rest];
    if (/까지/.test(how)) return [a + ' ' + how.replace(/까지(?:고|이고|인데)$/, '까지야'), rest];
    if (/(?:주고|줬고|드리고|드렸고)$/.test(how)) return /^(?:사 |넣어 |담아 |빼 |버려 |얼려 |옮겨 |지워 )/.test(how) ? null : [a + n + ' ' + how.replace(/(?:주고|줬고)$/, '줬어').replace(/(?:드리고|드렸고)$/, '드렸어'), rest];
    return null;
  }

  /**
   * 한 문장에 두 가지 일이나 조건이 섞인 말 → 이미 알아듣는 말로 나눠요. 아니면 null
   * '만두 냉동실로 옮기고 우유는 버려 줘'(만두까지 버리지 않게) · '내일 저녁은 카레로 하고 모레는 김치찌개로 해 줘'
   */
  function twoSay(t, ctx) {
    var m, food = function (w) { return w && knownFood(w, ctx) ? w : ''; };
    var foods = function (w) { return w.split(/(?:이랑|랑|하고|과|와|,) */).filter(Boolean).every(food); };
    if ((m = /^(.+?)(?:을|를|은|는)? (냉동실|냉동고|냉장실|냉장고|실온|상온|김치냉장고)(?:으로|로) (?:옮기고|옮겨 ?(?:놓고|두고|주고|줘|주세요)) (?:그리고 )?(\S+ .+)$/.exec(t)) && (foods(m[1]) || food(shopParts(m[1]).name) || food(m[1].replace(/ (?:하나|둘|셋|넷|다섯|반|다|전부)$/, '')) || /^(?:고기|채소|야채|과일|생선|반찬|나머지|남은 거)(?: 다)?$/.test(m[1]))) return [m[1] + ' ' + m[2] + '로 옮겨 줘', m[3]];
    var cut = twoFoods(t, food);
    if (cut) return cut;
    // 식단 두 끼니
    var DAY = '(?:오늘|내일|모레|글피|(?:(?:이번|다음) ?주 )?[월화수목금토일]요일)', MEAL = '(?:아침|점심|저녁)';
    if ((m = new RegExp('^(' + DAY + '(?: ' + MEAL + ')?|' + MEAL + ')(?:은|는|에는|에|엔)? (\\S+(?: \\S+)??) (' + DAY + '(?: ' + MEAL + ')?|' + MEAL + ')(?:은|는|에는|엔|에)? (\\S+(?: \\S+)??)(?: (?:해 ?줘|해|하자|먹자|먹을래|할래|부탁해|넣어 ?줘|정해 ?줘))?$').exec(t.replace(/(으로|로) (?:하고|먹고|해 ?먹고|정하고)(?= )/, '$1'))) && !/[?？]$/.test(t)) {
      var dish = function (w) { return w.replace(/(?:으로|로|이랑|랑|하고|이고|고)$/, ''); }, k = new RegExp(MEAL + '$').exec(m[1]), d2 = new RegExp('^' + DAY).exec(m[3]), d1 = new RegExp('^' + DAY).exec(m[1]);
      var one = m[1] + '은 ' + dish(m[2]) + '로 해 줘', two = (d2 || !d1 ? '' : d1[0] + ' ') + m[3] + (k && d2 && !new RegExp(MEAL + '$').test(m[3]) ? ' ' + k[0] : '') + '은 ' + dish(m[4]) + '로 해 줘';
      if ([one, two].every(function (x) { return parseVoiceCommand(x, ctx).intent === 'plan-set'; })) return [one, two];
    }
    if ((m = /^장보기(?:에서| 목록에서) (.+?)(?:을|를|은|는)? (?:빼고|지우고) (?:대신 |그 ?대신 )?(.+?)(?:을|를)? (?:넣어|담아|추가해) ?(?:줘|주세요)?$/.exec(t)) && foods(m[1])) return ['장보기에서 ' + m[1] + ' 빼 줘', '장보기에 ' + m[2] + ' 넣어 줘'];
    if ((m = /^(\S+?) (?:말고|대신|대신에) (\S+?)(?:으로|로) (?:샀|사 ?왔)(?:어|어요|다)$/.exec(t)) && food(m[2])) return [m[2] + ' 샀어'];
    if ((m = /^(.+?)(?:을|를)? 넣(?:고|어서) (?:할|만들|해 ?먹을) ?수 ?있는 ?(?:요리|거|것|음식|메뉴)(?:가|는)?(?: ?(?:뭐|뭐가|어떤 ?거) ?(?:있어|있을까|있지|야)| 추천해 ?줘| 알려 ?줘| 있어)?$/.exec(t)) && foods(m[1])) return [m[1] + '로 뭐 해 먹지'];
    if ((m = /^(.+?)만 (?:가지고|갖고|있으면|으로|로)? ?(?:할|만들|해 ?먹을) ?수 ?있는 ?(?:요리|거|것|음식|메뉴)(?:가|는)?(?: ?(?:뭐|뭐가) ?(?:있어|있을까|있지|야)| 추천해 ?줘| 알려 ?줘| 있어)?$/.exec(t)) && foods(m[1])) return [m[1] + '로 뭐 해 먹지'];
    if ((m = /^(?:(?:오늘|내일|이따|아침에|점심에|저녁에|저녁|점심|아침|주말에) ?)*(\S+?)(?:을|를)? (?:먹을|구워 ?먹을|해 ?먹을|할) ?(?:건데|거라|거라서|거니까|거거든) (\S+?)(?:이|가|은|는)? ?(?:있어|있나|있지|있었나|남았어|남았나)$/.exec(t.replace(/[?？]$/, ''))) && food(m[2])) return [m[2] + ' 있어?'];
    // 마트에 가면 살 것
    if (/^(?:(?:오늘|내일|이따|이번 주에|주말에) )?(?:(?:마트|시장|장)(?:에)? ?(?:가면|가서|갈 때|보러 가면|볼 때) )?(?:뭐 |꼭 )?(?:사야 ?(?:할|될|하는|되는)|살) ?(?:거|것|게|것들|거를)(?:를|을)? ?(?:좀 )?(?:알려|말해|읽어|보여) ?(?:줘|주세요|줄래)$/.test(t)) return ['장보기 목록 읽어 줘'];
    if ((m = /^(?:(?:오늘|내일|이따) )?(?:(?:마트|시장)에서 )?(?:살|사야 ?(?:할|될)) ?(?:거|것|게)(?:는|은)? (.+)$/.exec(t)) && !/(?:뭐|뭘|있|없|알려|말해|몇|다|줘|야|지|까)$/.test(t) && food(shopParts(m[1].split(/[ ,]/)[0]).name)) return ['장보기에 ' + m[1] + ' 넣어 줘'];
    // 받은 것·생긴 것
    if ((m = /^(?:\S+(?:해서|아서|어서) )?(.+?)(?:이|가)? (?:생겼|들어왔)(?:어|어요|다|네)$/.exec(t)) && food(shopParts(m[1]).name)) return [m[1] + ' 받았어'];
    if ((m = /^(?:\S+(?:이|가|께서|에서) )(.+?)(?:을|를)? (?:보내셨|보내 ?주셨|보내줬|보내 ?왔|보냈|갖다 ?(?:주셨|줬)|가져다 ?(?:주셨|줬)|챙겨 ?(?:주셨|줬))(?:어|어요|다|네)$/.exec(t)) && food(shopParts(m[1]).name)) return [m[1] + ' 받았어'];
    // '라면 두 개 끓여서 계란 하나 넣었어'는 먹은 거예요
    if ((m = /^(라면|짜파게티|비빔면|너구리|칼국수|국수|떡볶이|만두)((?: \S+){0,2}?) 끓(?:여서|이고|이면서) (\S+)(?:을|를)?((?: \S+){0,2}?)(?:을|를)? ?넣었(?:어|어요|다)$/.exec(t)) && food(m[3])) return [m[1] + m[2] + '랑 ' + m[3] + m[4] + ' 먹었어'];
    if ((m = /^(\S+?)(?:이|가)? (\d+|한|두|세|네|다섯) ?(개|팩|모|병|봉지|장|알)? ?이하(?:로 ?(?:남으면|되면|떨어지면)|면|가 ?되면) ?(?:좀 )?(?:알려|말해) ?(?:줘|주세요)$/.exec(t)) && food(m[1])) return [m[1] + ' ' + ({ '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5 }[m[2]] || m[2]) + (m[3] || '개') + ' 남으면 알려 줘'];
    if ((m = /^(십|십오|이십|삼십) ?분 (.+)$/.exec(t)) && /요리|메뉴|거|것|뭐/.test(m[2])) return [{ '십': 10, '십오': 15, '이십': 20, '삼십': 30 }[m[1]] + '분 ' + m[2]];
    // 기한 며칠 전 알림은 모든 재료에 함께 쓰는 '임박 기준'이라 바꾸기 전에 물어봐요
    if ((m = /^(?:(\S+?) )?(?:유통|소비)?기한 ?(\d+|하루|이틀|사흘|일주일) ?(?:일)? ?전(?:에|부터)? ?(?:좀 |미리 )?(?:알려|말해) ?(?:줘|주세요)$/.exec(t)) && (!m[1] || food(m[1]))) {
      var dn = { '하루': 1, '이틀': 2, '사흘': 3, '일주일': 7 }[m[2]] || Number(m[2]);
      if (dn >= 1 && dn <= 14) return [{ intent: 'confirm', cmd: Object.assign(parseVoiceCommand('임박 기준 ' + dn + '일로 해 줘', ctx), { text: '임박 기준 ' + dn + '일로 해 줘' }), text: t }];
    }
    return null;
  }

  /** 혼잣말처럼 하는 일상 말 → 이미 알아듣는 말로. '입맛 없어'(장보기에 담지 않게), '두부 거의 상했어'(바로 버리지 않게). 아니면 null */
  function everydaySay(t, ctx) {
    var m, food = function (w) { return w && knownFood(w, ctx) ? w : ''; };
    var CNT = '(?:하나|둘|셋|넷|(?:\\d+|한|두|세|네|다섯|여섯) ?(?:개|장|봉지|봉|팩|병|캔|모|마리|송이|알|쪽|조각|줄))';
    // '감자 세 개 중에 하나 썩어서 버렸어'
    if ((m = new RegExp('^(\\S+?) \\S+ ?(?:개|장|봉지|봉|팩|병|캔|모|마리|송이|알|쪽|조각|줄|판) ?(?:중에?|중에서) (' + CNT + ')(?:은|는|이|가|을|를)? (?:썩어서 |상해서 |곰팡이 ?(?:나서|펴서) |깨져서 )?(버렸|먹었|썼|깨졌|썩었|상했)(?:어|어요|다|음)$').exec(t)) && food(m[1]))
      return [m[1] + ' ' + m[2].replace(/^하나$/, '1개').replace(/^둘$/, '2개').replace(/^셋$/, '3개').replace(/^넷$/, '4개') + (/먹|썼/.test(m[3]) ? ' 먹었어' : ' 버렸어')];
    // '두부 유통기한 1월 5일로 바꾸고 하나 먹었어'
    if ((m = new RegExp('^((\\S+?)(?:은|는|이|가)? (?:유통|소비)?기한(?:을|은)? .+?(?:로|으로)) ?(?:바꾸고|고치고|하고) (' + CNT + '|다|조금|반)(?:은|는)? (먹었|버렸|썼|마셨)(?:어|어요|다)$').exec(t)) && food(m[2])) return [m[1] + ' 바꿔 줘', m[2] + ' ' + m[3] + ' ' + m[4] + '어'];
    // '우유 반 팩 남았는데 상한 것 같아'
    if ((m = /^(\S+?)(?:이|가|은|는)? (?:.+ )?남았는데 (?:좀 |이제 )?(상한 것 ?같아|냄새 ?이상해|냄새 ?나|먹어도 ?돼)(?:요)?$/.exec(t)) && food(m[1])) return [m[1] + ' ' + (/먹어도/.test(m[2]) ? '먹어도 돼' : '상한 것 같아')];
    // '김치찌개 끓였는데 반 남았어'는 요리한 이야기예요(남은 양은 기록 창에서 골라요)
    if ((m = /^(.+ (?:끓였|만들었|볶았|부쳤|구웠|했))는데 (?:반(?: ?정도)?|조금|많이|좀) ?남았(?:어|어요|다|네)$/.exec(t)) && ctx.recipes) {
      var made = splitVoice(m[1] + '어', ctx).map(function (x) { return x.intent ? x : parseVoiceCommand(x, ctx); });
      if (made.length === 1 && made[0].intent === 'cook') return [m[1] + '어'];
    }
    if ((m = /^(\S+?)(?:을|를|은|는)? (?:씻어|썰어|삶아|데쳐|손질해|다듬어) ?(?:놨|뒀|놓았)(?:으니까|으니|는데) ?(?:오늘 |얼른 |빨리 )?(?:먹자|먹어야지|먹어야 ?(?:돼|해)|해 ?먹자|뭐 해 ?먹지)$/.exec(t)) && food(m[1])) return [m[1] + '로 뭐 해 먹지'];
    if ((m = /^(\S+?)(?:을|를)? (?:사 ?오라고 했는데|사야 ?(?:됐|했)는데|산다는 게|사려고 했는데) ?(?:까먹었|깜빡했|잊어버렸|잊었|못 샀)(?:어|어요|다|네)$/.exec(t)) && food(m[1])) return [m[1] + ' 사야 돼'];
    if ((m = /^(\S+?)(?:을|를)? 냉동실에서 (?:꺼내서|꺼내) 냉장실(?:로|에) ?(?:옮겼|넣었|뒀|넣어 ?(?:놨|뒀))(?:어|어요|다)$/.exec(t)) && food(m[1])) return [m[1] + ' 냉장실로 옮겼어'];
    if ((m = /^(?:오늘 )?(?:아침|점심|저녁)(?:은|에|에는)? ((\S+?)에 (\S+?)(?:을|를)? (?:넣어|넣어서|풀어|풀어서|올려|올려서|넣고) 먹었(?:어|어요|다))$/.exec(t)) && food(m[2]) && food(m[3])) return [m[1]];
    // 상태를 말한 것
    if ((m = /^(\S+?)(?:을|를|은|는|이|가)? (?:벌써 |이미 |방금 )?(?:뜯어|개봉해|따) ?(?:놨|뒀|놓았|두었)(?:어|어요|다|음)$/.exec(t)) && food(m[1])) return [m[1] + ' 뜯었어'];
    if ((m = /^(\S+?)(?:이|가|은|는|을|를)? (?:바닥에 )?떨어(?:뜨렸|트렸)(?:어|어요|다|네)$/.exec(t)) && food(m[1]) && !/^(?:계란|달걀)$/.test(m[1])) return [{ intent: 'confirm', cmd: { intent: 'waste', amount: 1, names: [m[1]], text: m[1] + ' 1개 버렸어' }, text: t }];
    if ((m = /^(\S+?)(?:이|가|은|는)? (?:다 |좀 |너무 )?(?:딱딱해졌|눅눅해졌|눅눅해|굳었|말라 ?비틀어졌|상태(?:가)? ?(?:안 ?좋|별로야|이상해))(?:아|어|어요|다|네)?(?:요)?$/.exec(t)) && food(m[1])) return [m[1] + ' 말랐어'];
    if ((m = /^(\S+?)(?:이|가|은|는)? (?:산 ?지 ?)?(?:며칠|몇 ?일|얼마나) ?(?:됐|되었|지났)(?:어|지|더라|나)(?:요)?$/.exec(t)) && food(m[1])) return [m[1] + ' 언제 샀지'];
    if ((m = /^(\S+?)(?:이|가)? (?:없는 줄 알았는데|아직|아직도|여기) ?(?:하나 )?있(?:네|었네|었어|구나|네요)$/.exec(t)) && food(m[1])) return [m[1] + ' 있어?'];
    if ((m = /^(\S+?)(?:을|를|은|는)? (?:좀 )?(?:꺼내|꺼내 ?놔) ?(?:줘|줄래|주세요)$/.exec(t)) && food(m[1])) return [m[1] + ' 어디 있어?'];
    if ((m = /^(?:(?:우리 )?(?:아이|아기|애|애들|아이들|남편|아내|엄마|아빠|가족|식구들|나)(?:이|가|는|은|도|들이|들은)? )?(\S+?)(?:을|를|은|는|이|가)? ?(?:정말 |진짜 |제일 |너무 |아주 |엄청 )?(?:좋아해|좋아하는데|좋아한다|좋아|잘 ?먹어|잘 ?먹는데)(?:요)?$/.exec(t)) && food(m[1])) return [m[1] + '로 뭐 해 먹지'];
    if ((m = /^(\S+?)(?:은|는|이|가)? (?:한 ?(?:개|모|팩|봉지)에 )?([0-9][0-9,]*(?:천|만)?|[일이삼사오육칠팔구]?천|[일이삼사오육칠팔구]?만) ?원(?:이야|이에요|이었네|이네|짜리야)$/.exec(t)) && food(m[1])) return [m[1] + ' ' + m[2] + '원이었어'];
    if (/^(?:요즘 |오늘 )?(?:입맛|밥맛)(?:이|도)? ?(?:없어|없네|없다|없는데|떨어졌어)(?:요)?$/.test(t)) return ['매콤한 거 추천해 줘'];
    if (/^(?:오늘 |너무 )?(?:요리|밥|밥상|저녁|아침|점심)? ?(?:하기|차리기|해 ?먹기)?(?:도)? ?(?:너무 |다 )?귀찮(?:아|네|다|은데)(?:요)?$/.test(t) && /하기|차리기|먹기/.test(t) ||
      /^(?:시간(?:이|도)? ?없(?:어|는데|어서)|바쁜데|바빠서)(?:요)? ?(?:빨리|금방|간단히|얼른)?(?: ?(?:되는|할 수 있는|해 ?먹을|먹을) (?:거|것|요리|만한 거)|(?: 해 ?먹을)? 뭐 먹지)?$/.test(t)) return ['간단한 거 추천해 줘'];
    if (/^(?:나 |아이가 |아이 )?(?:감기(?:에)? ?걸렸|몸살(?:이)? ?났|속(?:이)? ?(?:안 ?좋|쓰리|쓰|더부룩하|불편하)|해장(?:하고 ?싶|해야 ?(?:돼|해|겠)|할래))(?:아|어|려|해|다|네)?(?:요)?$/.test(t)) return [/해장/.test(t) ? '국물 있는 거 추천해 줘' : '안 매운 거 추천해 줘'];
    if (/^(?:술 ?|맥주 ?|소주 ?|와인 ?)?안주(?:로|는|거리)? ?(?:뭐|뭘)(?:가)? ?(?:있어|있지|하지|좋아|좋을까|만들지)(?:요)?$/.test(t)) return ['안주 추천해 줘'];
    if (/^(?:(?:오늘|내일|모레|이따|(?:(?:이번|다음) ?주 )?[월화수목금토일]요일)(?:은|는|에)? ?)?(?:(?:아침|점심|저녁)(?:에)? ?)?(?:손님|친구|친구들|부모님|시댁|친정)(?:이|가)? ?(?:\S+ ?명(?:이)? ?)?(?:와|온대|와요|오셔|오신대|올 거야|오기로 했어)$/.test(t)) return ['손님 오는데 뭐 하지'];
    if (/^(?:오늘|방금|아까) ?장(?:을)? ?(?:봤|보고 ?왔)(?:어|어요|다|음)$/.test(t)) return ['장 봤어'];
    if ((m = /^(\S+?)(?:이|가|은|는)? (?:거의|살짝|조금|약간|반쯤) ?(?:다 )?(?:상했|썩었|쉬었|맛이 갔)(?:어|어요|다|네|네요)$/.exec(t)) && food(m[1])) return [m[1] + ' 상한 것 같아'];
    if ((m = /^(\S+?)(?:이|가|은|는)? (?:곧 |거의 )?(?:상하|썩|쉬|시들)(?:기 직전(?:이야|이에요|인데)?|기 전(?:이야|인데)|려고 ?(?:해|하네|한다|해요))$/.exec(t)) && food(m[1])) return [m[1] + '로 뭐 해 먹지'];
    // '감자 고르는 법'·'수박 어떻게 골라'
    var q = t.replace(/^(?:장 볼 때 |마트에서 )?(?:좋은|맛있는|싱싱한|신선한|잘 익은|달콤한|단) /, '').replace(/ (?:좀 )?(?:알려 ?줘|알려 ?주세요|뭐야|있어|궁금해|가르쳐 ?줘)(?:요)?$/, '');
    if ((m = /^(\S+?)(?:은|는|을|를)? (?:(?:신선한|싱싱한|좋은|맛있는|잘 익은) (?:거|것)(?:을|를)? )?(?:잘 )?(?:고르는 ?(?:법|방법|요령|팁|기준)|(?:어떻게|뭘|뭐|무엇을) ?(?:보고 )?(?:골라|고르지|고르면 ?돼|골라야 ?(?:돼|해|하나))|고를 ?때 (?:뭐|뭘|무엇을) (?:봐|보면 ?돼|봐야 ?(?:돼|해)|보지)|어떤 (?:게|거|것이) (?:좋아|맛있어|싱싱해|신선해|좋은 거야))(?:요)?$/.exec(q)) && food(m[1])) return [{ intent: 'pick-how', names: [m[1]], text: t }];
    // 싫거나 질린 재료는 빼고 권해요
    if ((m = /^(\S+?)(?:이|가|은|는|을|를|도)? ?(?:이제 |너무 |좀 |맨날 먹어서 )?(?:먹기 ?(?:싫(?:어|다|은데|네)|지겨(?:워|운데))|질(?:렸(?:어|다|는데|네)|려)|지겨(?:워|운데|웠어)|물렸어|안 ?땡겨|안 ?당겨)(?:요)?$/.exec(t)) && food(m[1]) ||
      (m = /^(\S+?) (?:말고|빼고) (?:다른|딴) ?(?:거|것|요리|메뉴)(?: (?:없어|없나|뭐 있어|추천해 ?줘|먹고 ?싶어|먹자|해 ?먹자))?$/.exec(t)) && food(m[1]) ||
      (m = /^(\S+?)(?:이|가)? (?:들어간|든) (?:거|것|요리|음식)(?:은|는)? ?(?:빼고|말고|없이) ?(?:뭐 (?:먹지|해 ?먹지|있어|먹을까)|추천해 ?줘|추천|알려 ?줘)$/.exec(t)) && food(m[1])) return [m[1] + ' 빼고 추천해 줘'];
    // '삼겹살 구워 먹자' → 오늘, '내일 삼겹살 먹자' → 구워 먹는 고기
    if ((m = /^(\S+?)(?:을|를|이나|나)? (구워|부쳐|볶아|튀겨|쪄|조려|무쳐) ?먹자$/.exec(t)) && food(m[1])) return ['오늘 ' + t];
    if ((m = /^((?:오늘|내일|모레|글피|(?:(?:이번|다음) 주 )?[월화수목금토일]요일)(?:은|는|에|엔)?(?: (?:아침|점심|저녁)(?:은|는|에|엔|으로)?)?) (삼겹살|오겹살|목살|항정살|돼지갈비|소갈비|갈비)(?:을|를|이나|나)? ?먹자$/.exec(t))) return [m[1] + ' ' + m[2] + ' 구워 먹자'];
    if ((m = /^(?:(오늘|내일) ?)?(?:(?:아침|점심|저녁)(?:은|는|에|으로)? ?)?(치킨|피자|족발|보쌈|짜장면|짬뽕|중국집|햄버거|배달)(?:이나|을|를)? ?(?:시켜|주문해) ?먹을까(?:요)?$/.exec(t))) {
      var ask = m[2] === '배달' || m[2] === '중국집' ? (m[1] || '오늘') + ' 저녁은 배달 시켜 먹자' : (m[1] || '오늘') + ' ' + m[2] + ' 시켜 먹자';
      var got = splitVoice(ask, ctx).map(function (x) { return x.intent ? x : parseVoiceCommand(x, ctx); })[0];
      if (got && /^plan-/.test(got.intent)) return [{ intent: 'confirm', cmd: Object.assign(got, { text: ask }), text: t }];
    }
    return null;
  }

  /**
   * 쓴 양까지 말한 요리: '계란 세 개로 계란말이 했어'·'두부 반 모랑 감자 한 개 넣고 된장찌개 끓였어'
   * → 요리 기록 창(cook)에 말한 양을 골라 둬요(used). 양을 하나도 안 말했거나 모르는 재료·요리면 null
   */
  function cookedWith(t, ctx) {
    // '계란말이 계란 3개로 했어'는 요리를 먼저 말한 거예요
    var f = /^(\S+?)(?:은|는|에)? (.+ .+?)(으로|로| 넣고| 넣어서) (했|만들었|끓였|볶았|부쳤)(어|어요|다|음|습니다)?$/.exec(t);
    if (f && dishFind(f[1], ctx) && !ctx.presets.some(function (x) { return presetKeys(x).indexOf(normalize(f[1])) >= 0; })) t = f[2] + f[3] + ' ' + f[1] + ' ' + f[4] + (f[5] || '어');
    t = t.replace(/(^| )(하나|둘|셋|넷)(?=(?:이랑|랑|하고|와|과|로|으로|를|을)?(?: |$))/g, function (a, b, c) { return b + { '하나': 1, '둘': 2, '셋': 3, '넷': 4 }[c] + '개'; });
    var m = /^(.+?)(?:(?:을|를)? ?(?:넣고|넣어서|깨서|깨 넣고|풀어서|썰어서|썰어 넣고|다져서|갈아서|써서|가지고)|으로|로) (\S+(?: \S+)?) ?(?:했|만들었|끓였|볶았|부쳤|쪘|구웠|조렸|무쳤|비볐|말았|쌌|튀겼|삶았|(?:해|만들어|끓여|볶아|부쳐|싸|쪄|구워|조려|무쳐|비벼|말아|튀겨) ?먹었)(?:어|어요|다|음|습니다|지)?$/.exec(t);
    var dish = m && (dishFind(m[2].replace(/(?:을|를|도)$/, ''), ctx) || dishFind(m[2], ctx)), used = [], add = [];
    if (!dish) return null;
    var ok = m[1].split(/(?:이랑|랑|하고|그리고|와|과|,) +|, */).filter(Boolean).every(function (w) {
      var p = shopParts(w.trim());
      if (!knownFood(p.name, ctx)) return false;
      if (p.qty > 0 && p.unit) used.push({ name: p.name, qty: p.qty, unit: p.unit }); else if (p.qty === null) add.push(p.name); else return false;
      return true;
    });
    if (!ok || !used.length) return null;
    var out = { intent: 'cook', recipeId: dish.id || 'dish:' + dish.name, name: dish.name, read: false, used: used, text: t };
    if (add.length) out.with = add;
    return out;
  }

  function mixSay(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx || !ctx.presets || t.length > 40 || /[?？]/.test(t)) return null;
    var known = function (w) { return knownFood(w, ctx); }, ago = pastLead(t, ctx), cooked = ctx.recipes && cookedWith((ago ? ago.rest : t).replace(/^(?:(?:오늘|방금|아까|저녁에?|점심에?|아침에?|집에서) )+/, ''), ctx);
    var did = doneSay(t, ctx);
    var both = twoSay(t, ctx);
    if (both) return both[0].intent ? both : both.reduce(function (a, x) { return a.concat(splitVoice(x, ctx)); }, []);
    var then = boughtThen(t, ctx);
    if (then) return then.reduce(function (a, x) { return a.concat(splitVoice(x, ctx)); }, []);
    var day = everydaySay(t, ctx);
    if (day) return day[0].intent ? day : day.reduce(function (a, x) { return a.concat(splitVoice(x, ctx)); }, []);
    if (did && did[0].intent) return did;
    if (did && did[0] !== t) return splitVoice(did[0], ctx);
    if (cooked) return [ago ? Object.assign(cooked, { at: ago.at }) : cooked];
    // '두부 넣고 우유 먹었어'는 두부를 우유에 넣은 게 아니라 따로 한 일이에요
    var drinkish = function (w) { var p = findPreset(w, ctx.presets) || (ctx.more && moreFood(w, ctx.more, true)); return !!p && /음료|유제품|과일/.test(p.category || ''); };
    if ((m = /^(?:(오늘|내일|모레|글피|(?:(?:이번|다음) 주 )?[월화수목금토일]요일)(?:은|는|에)? ?)?(?:(아침|점심|저녁)(?:은|는|에|엔)? ?)?외식(?:이야|이에요|이다|할 거야|할 거예요|할게|할래|하자|하기로 했어|하기로 했어요|(?:으로) (?:바꿔|변경해|해)(?: ?(?:줘|주세요))?)$/.exec(t)) && (m[1] || m[2]))
      return [[m[1], m[2]].filter(Boolean).join(' ') + '은 밖에서 먹을 거야'];
    // '내일은 삼겹살 구워 먹자' → 내일 저녁 식단에 '삼겹살구이'
    if ((m = /^(오늘|내일|모레|글피|(?:(?:이번|다음) 주 )?[월화수목금토일]요일)(?:은|는|에|엔)? ?(?:(아침|점심|저녁)(?:은|는|에|엔|으로)? ?)?(\S+?)(?:을|를|이나|나)? (구워|부쳐|볶아|튀겨|쪄|조려|무쳐)(?:서)? ?(먹자|먹을래|먹을래요|먹을 거야|먹을 거예요|먹을게|먹을게요|먹어야지|먹어야겠다|먹기로 했어)$/.exec(t)) && known(m[3])) {
      var how = { '구워': '구이', '부쳐': '전', '볶아': '볶음', '튀겨': '튀김', '쪄': '찜', '조려': '조림', '무쳐': '무침' }[m[4]];
      if (m[3] === '두부' && how === '전') how = '부침';
      var menu = m[3] + how, own = (ctx.recipes || []).filter(function (q) { return normalize(q.name) === normalize(menu); })[0];
      return [{ intent: 'plan-set', recipeId: own ? own.id : null, name: menu, day: voiceDay(t, ctx.today), meal: m[2] === '아침' ? 'breakfast' : m[2] === '점심' ? 'lunch' : 'dinner', text: text }];
    }
    var isDish = function (w) { return (ctx.recipes || []).some(function (q) { return normalize(q.name) === normalize(w); }); };
    var DISH_END = /(?:찌개|전골|국|탕|찜|볶음|볶이|밥|죽|면|국수|전|말이|조림|무침|구이|샐러드|샌드위치|토스트|수프|스프|카레|파스타|김밥|오믈렛)$/;
    // '김치찌개 남은 거 다 먹었어'·'어제 끓인 김치찌개 먹었어'는 새로 요리한 게 아니라 남은 음식을 먹은 것
    var PAST = '(?:(?:어제|그제|그저께|아까|아침에|점심에|저녁에|어제저녁에|지난번에) )?(?:남은|남긴|먹던|먹다 남은|만든|끓인|한|해 ?둔|해 ?놓은|만들어 ?둔|만들어 ?놓은|끓여 ?둔|끓여 ?놓은)',
      ENDS = ' (?:(다|전부|싹|반|절반) )?(?:데워(?:서)? ?)?(?:(먹|비웠|해치웠)|버렸)(?:었)?(?:어|어요|다|지)$';
    if ((m = new RegExp('^' + PAST + ' (\\S+?)(?:을|를|은|는)?' + ENDS).exec(t)) || (m = new RegExp('^(\\S+?) (?:남은|남긴|먹던) (?:거|것|걸)(?:를|을|은|는)?' + ENDS).exec(t))) {
      if (isDish(m[1])) {
        var kept = (ctx.items || []).filter(function (it) { return normalize(it.name).indexOf(normalize(m[1])) >= 0; }).sort(function (x, y) { return /^남은/.test(y.name) - /^남은/.test(x.name); })[0];
        var left = { intent: m[3] ? 'eat' : 'waste', names: [kept ? kept.name : '남은 ' + m[1]], text: text };
        if (/반/.test(m[2] || '')) left.half = true;
        return [left];
      }
    }
    // '볶음밥에 계란 넣었어': 얼마나인지 말하지 않았으니 한 번 요리할 만큼만 줄여요
    if ((m = /^(\S+)에 (\S+(?:(?:이?랑|하고|과|와) \S+)*?)(?:을|를|도)? 넣었(?:어|어요|다|지)$/.exec(t)) && !/(?:냉장고|냉동실|냉장실|칸|통|봉지|상자|박스)$/.test(m[1]) && (DISH_END.test(m[1]) || isDish(m[1]))) {
      var put = m[2].split(/(?:이?랑|하고|과|와) /);
      if (put.every(known)) {
        if (put.length === 1) return [{ intent: 'eat', names: put, amount: 1, cooked: true, small: true, text: text }];
        var each = {};
        put.forEach(function (w) { each[w] = { cooked: true, small: true }; });
        return [{ intent: 'eat', names: put, each: each, cooked: true, text: text }];
      }
    }
    // '우유로 치즈 만들었어'의 치즈는 만든 것이지 쓴 것이 아니에요
    if ((m = /^(\S.*?)(으로|로) (\S+?)(?:을|를)? (만들었(?:어|어요|다|지))$/.exec(t)) && known(m[3]) && !isDish(m[3]) && m[1].split(/(?:이?랑|하고|과|와) /).every(known))
      return splitVoice(m[1] + m[2] + ' 가나다 ' + m[4], ctx);
    // 앱에 없는 요리의 재료를 물으면 레시피를 물은 것과 같아요
    if ((m = /^(\S+?)(?:을|를)? (?:만들려면|하려면|끓이려면) (?:뭐|뭘|무엇을) (?:사야|사야지|사면) ?(?:해|돼|하지|되지|하나|되나)?(?:요)?$/.exec(t) || /^(\S+?)에(?:는)? (?:뭐|뭘|뭐가) (?:들어가|넣어|들어가지|넣지)(?:요)?$/.exec(t) || /^(\S+) 재료(?:는|가)?(?: 뭐야| 뭐지| 뭐 필요해| 알려 ?줘)?$/.exec(t)) && m[1].length > 2 && DISH_END.test(m[1]) && !isDish(m[1]) && !(ctx.items || []).some(function (it) { return normalize(it.name) === normalize(m[1]); }))
      return splitVoice(m[1] + ' 레시피', ctx) || [m[1] + ' 레시피'];
    // '예산 5만원 올려'는 5만원으로 정하는 게 아니라 5만원만큼 늘리는 말
    if ((m = /^(?:(?:이번 ?달|한 ?달) )?(?:식비 ?예산|식비|예산|생활비)(?:을|를)? ?(.+?원)(?:만|만큼|어치)? ?(?:더 ?)?(올려|늘려|높여|줄여|깎아|낮춰|내려)(?: ?(?:줘|주세요|줄래))?$/.exec(t)) && parseWon(m[1]))
      return [{ intent: 'budget', amount: parseWon(m[1]), by: /올려|늘려|높여/.test(m[2]) ? 1 : -1, text: text }];
    // 환불·할인·받은 돈은 재료도 지출도 아니에요
    if (/(?:환불|할인|깎아|적립|캐시백)(?:을|를)? ?(?:받았|해 ?줬|줬|됐|했)(?:어|어요|다|지)$/.test(t) && !/(?:샀|사 ?왔|썼)/.test(t) && !/^[\d일이삼사오육칠팔구십백천만,. ]+원 환불/.test(t) && !known(t.split(' ')[0].replace(/(?:을|를|은|는)$/, ''))) return [{ intent: 'unknown', text: text }];
    if (/^(?:\S+(?:이|가|한테|에게|께서) )?(?:용돈|월급|돈|상금|보너스|[\d일이삼사오육칠팔구십백천만,. ]+원)(?:을|를|이)? ?(?:(?:보내 ?)?(?:줬|주셨)|받았|들어왔|보냈|입금됐|입금했)(?:어|어요|다|지)$/.test(t)) return [{ intent: 'unknown', text: text }];
    // '두부는 샀고 계란은 못 샀어'는 두 가지 일이에요
    if ((m = /^(\S+?)(?:은|는|을|를)? (?:샀고|샀는데|사고) (\S+?)(?:은|는|을|를)? (?:못|안) ?샀(?:어|어요|다|지)$/.exec(t)) && known(m[1]) && known(m[2]))
      return [m[1] + ' 샀어', m[2] + ' 못 샀어'];
    // '두부 두 모 샀는데 하나는 엄마 줬어'·'삼겹살 두 팩 사서 하나는 냉동실에 넣었어'
    var N = { '하나': 1, '한': 1, '둘': 2, '두': 2, '셋': 3, '세': 3, '넷': 4, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 }, num = function (w) { return N[w] || Number(w) || 0; };
    if ((m = /^(\S+?)(?:을|를)? (\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(개|모|팩|봉|봉지|병|캔|통|단|판) (?:샀는데|사서|사 ?와서|사 ?왔는데) (\d+|하나|둘|셋|넷|한|두|세|네|다섯) ?(?:개|모|팩|봉|봉지|병|캔|통|단|판)?(?:은|는|만)? (?:(\S+ )?(?:줬|드렸|나눠 ?줬)|(?:냉동실에 (?:넣었|뒀)|얼렸|얼려 ?(?:놨|뒀)))(?:어|어요|다|지)$/.exec(t)) && known(m[1]) && num(m[2]) > num(m[4]) && num(m[4])) {
      var rest = m[1] + ' ' + (num(m[2]) - num(m[4])) + m[3], bought = [{ intent: 'add', lines: [rest], location: null, text: text }];
      if (/냉동실에|얼렸|얼려/.test(t)) bought.push({ intent: 'add', lines: [m[1] + ' ' + num(m[4]) + m[3]], location: 'freezer', text: text });
      return bought;
    }
    // 장바구니에 담은 건 아직 냉장고에 없어요
    if ((m = /^(?:장바구니|장보기 ?목록|장보기|카트)에(?:다가?)? ((?:\S+ )+)(?:넣었|담았|적었)(?:어|어요|다|지)$/.exec(t)) && known(m[1].trim().split(' ')[0].replace(/(?:을|를|이?랑)$/, ''))) return splitVoice(m[1] + '장보기에 담아 줘', ctx) || [m[1] + '장보기에 담아 줘'];
    // '김치통에 두부 넣었어'의 그릇은 재료가 아니에요
    if ((m = /^(?:\S*통|봉지|지퍼백|상자|바구니|그릇|접시)에 ((?:\S+ )+)(?:넣었|담았)(어|어요|다|지)$/.exec(t)) && known(m[1].trim().split(' ')[0].replace(/(?:을|를)$/, '')) && t !== '통에 ' + m[1] + '넣었' + m[2])
      return splitVoice('통에 ' + m[1] + '넣었' + m[2], ctx) || ['통에 ' + m[1] + '넣었' + m[2]];
    if ((m = /^(\S+?)(?:을|를|은|는)? (?:녹이는|해동하는) ?중(?:이야|이에요)?$/.exec(t)) && known(m[1])) return [m[1] + ' 해동 중'];
    if ((m = /^냉장고에 (\S+) 넣고 (\S+ .+)$/.exec(t)) && known(m[1])) return splitVoice('냉장고에 ' + m[1] + ' 넣었어', ctx).concat(splitVoice(m[2], ctx));
    var AMT = '(?: (?:\\d+|한|두|세|네|반) ?(?:개|모|장|팩|봉|봉지|컵|줌|큰술|숟가락|쪽|알|g|그램))?';
    if ((m = new RegExp('^(\\S+?)(?:을|를|도)?(' + AMT + ') 넣고 (?:비벼|볶아|말아|끓여|구워|부쳐|지져|섞어)(?:서)? ?(먹었|마셨)(어|어요|다|지)$').exec(t)) && known(m[1]))
      return m[2] ? splitVoice(m[1] + m[2] + ' ' + m[3] + m[4], ctx) : [{ intent: 'eat', names: [m[1]], amount: 1, cooked: true, small: true, text: text }];
    if ((m = new RegExp('^(\\S+?)(?:을|를|도)?(' + AMT + ') 넣고 (\\S+?)(?:을|를)? (?:(?:끓여|비벼|볶아|해|만들어) ?)?(먹|마셨|끓였|비볐|볶았|했|만들었)(?:었)?(?:어|어요|다|지)$').exec(t)) && known(m[1]) && known(m[3]) && !drinkish(m[3]) &&
        !(ctx.recipes || []).some(function (q) { return normalize(q.name) === normalize(m[3]); }))
      return splitVoice(m[3] + '에 ' + m[1] + m[2] + ' 넣어 ' + (m[4] === '마셨' ? '마셨어' : '먹었어'), ctx);
    // '라면이나 사야겠다'의 '이나'는 이름이 아니에요
    if ((m = /^(\S+?)(?:이나|나) ((?:좀 |하나 )?(?:사야|사자|살까|살래|사 ?와야|사 ?줘).*)$/.exec(t)) && known(m[1]) && !known(t.split(' ')[0])) return splitVoice(m[1] + ' ' + m[2], ctx);
    if ((m = /^(\S+?)(이나|나|이든|든|이든지|든지| 아니면| 또는| 혹은) (\S+?)(?:이든지|든지|이든|든)?(?:을|를|이|가)? (?:하나 |둘 중 하나 |중에 하나 )?(사야 ?(?:해|돼|해요|돼요|겠다|겠어|지)|사자|살까|살래|사 ?와야 ?(?:해|돼)|필요해|(?:장보기에 )?(?:넣어|담아|추가해|적어) ?줘|사 ?줘)$/.exec(t)) &&
        known(m[1]) && known(m[3]) && !known(m[1] + m[2]) && normalize(m[1]) !== normalize(m[3]))
      return [{ intent: 'either-ask', names: [m[1], m[3]], text: text }];
    return null;
  }
  /** 어디로 옮길지 말하지 않았어요: '두부 옮겨 줘'·'두부 옮겼어'·'만두 자리 바꿔 줘' */
  function moveAsk(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, ''), m;
    if (!ctx || !(m = /^(\S+(?: \S+)?) (?:자리(?:를)? ?(?:좀 )?(?:바꿔|옮겨)|(?:좀 |다른 데로 |다른 곳으로 |딴 데로 )?옮겨|옮길래|옮기고 싶어|옮겼|(?:자리(?:를)? ?)바꿨)(?: ?줘|어|네|다)?$/.exec(t))) return null;
    var n = m[1], x = n.replace(/(\S)(?:은|는|을|를|도)$/, '$1');
    n = knownFood(n, ctx) ? n : knownFood(x, ctx) ? x : '';
    return n ? { intent: 'move-ask', names: [n], text: text } : null;
  }

  /** '지난 주말'·'크리스마스'·'이번 달 초'·'12월 20일부터 25일까지'·'최근 일주일'·'그저께'·'24일' → { from, to, label }. 모르면 null */
  function whenSpan(word, ctx) {
    var w = String(word || '').replace(/\s+/g, ' ').trim(), td = ctx.today, ws = weekStart(td), m, a, b;
    var one = function (x) { var c = pastDaySay(x + '에 뭐 샀어', ctx); return c && c.span && c.span.from === c.span.to ? c.span : null; };
    var tag = function (d) { return Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일'; };
    if (/^(?:지난 ?|저번 ?|이번 ?)?주말$/.test(w)) {
      // 토·일요일에 '주말'은 지금 주말이에요
      a = addDays(ws, 5); if (/지난|저번/.test(w) || a > td) a = addDays(a, -7);
      b = addDays(a, 1); return { from: a, to: b > td ? td : b, label: /지난|저번/.test(w) || a < ws ? '지난 주말(' + tag(a) + '~' + Number(b.slice(8)) + '일)' : '이번 주말' };
    }
    if (/^(?:크리스마스|성탄절)(?: ?이브)?$/.test(w)) { a = td.slice(0, 4) + (/이브/.test(w) ? '-12-24' : '-12-25'); if (a > td) a = (Number(td.slice(0, 4)) - 1) + a.slice(4); return { from: a, to: a, label: w }; }
    if ((m = /^(이번 ?달|지난 ?달|저번 ?달|(?:작년 )?[0-9]{1,2}월) ?(초|중순|말)(?:쯤)?$/.exec(w))) {
      var ym = /이번/.test(m[1]) ? td.slice(0, 7) : (voiceMonth(m[1], td) || { ym: td.slice(0, 7) }).ym;
      a = ym + (m[2] === '초' ? '-01' : m[2] === '중순' ? '-11' : '-21'); b = m[2] === '초' ? ym + '-10' : m[2] === '중순' ? ym + '-20' : lastDayOfMonth(ym);
      return a > td ? null : { from: a, to: b > td ? td : b, label: tag(a) + '~' + Number((b > td ? td : b).slice(8)) + '일' };
    }
    if ((m = /^(?:최근|요) ?(일주일|[0-9]{1,3} ?일|(?:[0-9]{1,2}|한|두|세) ?주(?:일)?|보름|열흘|한 ?달)(?: ?(?:동안|간))?$/.exec(w) || /^(일주일|[0-9]{1,3} ?일|(?:[0-9]{1,2}|두|세) ?주(?:일)?|보름|열흘) ?(?:동안|간)$/.exec(w))) {
      var n = spanDays(m[1]); if (!(n > 0)) return null;
      return { from: addDays(td, 1 - n), to: td, label: '최근 ' + m[1].replace(/ /g, '') };
    }
    if ((m = /^(.+?)(?:부터|에서|~) ?(.+?)(?:까지)?$/.exec(w))) {
      a = one(m[1]); b = /^(?:오늘|지금)$/.test(m[2]) ? { from: td } : one(m[2]);
      if (!a) return null;
      // '12월 20일부터 25일까지': 뒤의 날은 앞의 날 다음에 오는 날이에요
      if (/^[0-9]{1,2}일$/.test(m[2]) && /월/.test(m[1])) { var same = a.from.slice(0, 8) + pad(parseInt(m[2], 10)); b = isISODate(same) ? { from: same } : null; }
      return b && b.from >= a.from && b.from <= td ? { from: a.from, to: b.from, label: tag(a.from) + '~' + tag(b.from) } : null;
    }
    if ((m = /^([0-9]{1,3})일 ?전$|^(이틀|사흘|나흘|열흘|일주일) ?전$/.exec(w))) { a = addDays(td, -(m[1] ? Number(m[1]) : spanDays(m[2]))); return { from: a, to: a, label: tag(a) }; }
    return one(w);
  }
  /** 어느 날·며칠 동안을 콕 집어 묻는 말: '12월 24일에 얼마 썼어'·'지난 주말에 뭐 샀어'·'하루에 얼마 써'·'언제 제일 많이 썼어'. 아니면 null */
  function spanAsk(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[?？.!~ ]+$/, '').trim().replace(/^(?:내가|나|우리) /, ''), m, sp;
    if (!ctx || !ctx.today || t.length > 40) return null;
    var PAID = '(?:(?:돈|식비|장보기에|총|모두|다 ?해서) ?)?(?:을 |를 |로 )?얼마(?:나|를)? ?(?:썼|쓴|나갔|들었|샀)(?:어|지|더라|나|니|거야|어요|는지 알려 ?줘)?$';
    if ((m = new RegExp('^(하루|한 ?달|매달)(?:에|에는)?(?: ?평균(?:적으로)?)? (?:(?:돈|식비)(?:을|를|로)? )?(?:평균 )?얼마(?:나|를)? ?(?:써|쓰지|쓰나|쓰는지 알려 ?줘|쓰고 있어|쓰더라|들어|나가)(?:요)?$').exec(t))) return { intent: 'spend-ask', period: /하루/.test(m[1]) ? 'avg-day' : 'avg-month', left: false, text: text };
    if (/^(?:이번 ?달(?:에)? )?(?:언제|무슨 ?날|며칠에) (?:돈(?:을)? |식비(?:를)? )?(?:제일|가장) (?:많이|크게) ?(?:썼어|썼지|썼더라|쓴 ?거야|썼나)(?:요)?$/.test(t)) return { intent: 'spend-ask', period: 'top-day', left: false, text: text };
    if ((m = new RegExp('^(.+?)(?:에는|엔|에)? ' + PAID).exec(t))) {
      if (/^(?:오늘|어제|이번 ?주|지난 ?주|저번 ?주)$/.test(m[1])) return null;
      // '지난달 과일에 얼마 썼어' → 그 종류만 세요. 그 이름의 재료가 있으면('고기') 그래도 종류로 물은 거예요
      var kd = /^(?:(이번 ?달|지난 ?달|저번 ?달)(?:에)? )?(채소|야채|과일|고기|육류|해산물|생선|유제품|반찬|음료수?|간식|양념|소스|냉동식품|간편식)(?:값|사는 ?데|사 ?먹는 ?데)?$/.exec(m[1]);
      if (kd) return { intent: 'spend-ask', period: 'cat', cat: { '양념': '소스·양념', '소스': '소스·양념', '냉동식품': '냉동식품', '간편식': '간편식' }[kd[2]] || GROUP_CAT[kd[2]], last: /지난|저번/.test(kd[1] || ''), left: false, text: text };
      sp = whenSpan(m[1], ctx);
      return sp ? { intent: 'spend-ask', period: 'span', span: sp, left: false, text: text } : null;
    }
    if ((m = /^(.+?)(?:에는|엔|에)? (?:뭐|뭘|무엇을) ?(샀|사 ?왔|먹었|해 ?먹었)(?:어|지|더라|나|니)(?:요)?$/.exec(t)) && /주말|크리스마스|성탄절|[달월] ?(?:초|중순|말)|최근|동안|부터/.test(m[1])) {
      sp = whenSpan(m[1], ctx);
      return sp ? { intent: /먹/.test(m[2]) ? 'cook-ask' : 'bought-ask', span: sp, text: text } : null;
    }
    return null;
  }

  /** 집에서 흔히 하는 말 가운데 이미 아는 말로 바꾸면 되는 것. 바꾼 말이나 명령, 아니면 null */
  function homeTalk(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[?？.!~ ]+$/, '').trim(), m;
    if (!ctx || !ctx.presets || t.length > 40) return null;
    // '두부 반만 쓰고 나머지는 물에 담가 뒀어' → 반만 썼어요. 남은 것은 그대로예요
    if ((m = /^(\S+?)(?:을|를|은|는)? (반|반만|절반|절반만|하나만|(?:한|두|세|네) ?(?:개|장|봉지|팩|모|쪽|대|알|마리|줄)만?) (쓰고|먹고|마시고) (?:반은|반 ?남은 ?(?:건|거|것은)|나머지는?|남은 ?(?:건|거|것은|거는)) (?:\S+ ){0,3}(?:뒀|놨|놓았|넣었|두었|담갔|덮었|남겼|보관했)(?:어|어요|다|음)$/.exec(t)) && !/냉동|얼려|얼렸/.test(t) && ownsFood(m[1], ctx)) return m[1] + ' ' + m[2] + ' ' + { '쓰고': '썼어', '먹고': '먹었어', '마시고': '마셨어' }[m[3]];
    if ((m = /^(고기|과일|채소|야채|반찬|간식|음료수?) ?(?:종류|거리)?(?:은|는|이|가)? ?(?:뭐|뭐가|뭐뭐|어떤 ?(?:거|게)) ?(?:있지|있나|있더라|있니|있어|있어요|있나요)$/.exec(t) || /^(간식|반찬) ?거리(?:는|가)? ?있(?:어|나|니|어요|나요)$/.exec(t))) return /^음료/.test(m[1]) ? '마실 거 뭐 있어' === t ? null : '마실 거 뭐 있어' : t === m[1] + ' 있어' ? null : m[1] + ' 있어';
    if (/^(?:도시락 ?반찬|도시락)(?:은|으로|으로는)? ?(?:뭐|뭘) ?(?:싸지|싸|쌀까|싸 ?줄까|싸 ?주지|하지|할까|해 ?주지|해 ?줄까|싸야 ?(?:돼|하지|하나))(?:요)?$/.test(t)) return '도시락 추천해 줘';
    if (/^(?:안 느끼한|느끼하지 않은|느끼한) (?:거|것|걸)(?: 말고)?(?:로)?(?: ?(?:추천해 ?줘|없어|먹고 ?싶어|먹을래))?$/.test(t) && !/^느끼한 (?:거|것|걸)(?! 말고)/.test(t)) return '담백한 거 추천해 줘';
    if (/^(?:그 |이 )?(?:목록|리스트) (?:다 |전부 |모두 |싹 )?(?:지워|비워|삭제해) ?(?:줘|주세요|줄래)$/.test(t)) return '장보기 목록 다 지워 줘';
    // '2인분으로 해 줘'·'우리 집은 네 명이야'
    m = /^(?:이거 |레시피 |요리 |그거 )?([1-9]|10|일|이|삼|사|한|두|세|네|다섯) ?인분(?:(?:으로|로)(?: ?(?:해|보여|바꿔|맞춰|알려) ?(?:줘|주세요|줄래))?| (?:보여|맞춰) ?(?:줘|주세요))$/.exec(t) ||
      /^(?:우리 ?(?:집|가족)(?:은|는)? |식구(?:는|가)? )([1-9]|한|두|세|네|다섯) ?(?:명|식구)(?:이야|이에요|야|예요)?$/.exec(t);
    if (m) return { intent: 'servings-set', count: Number(m[1]) || { '일': 1, '이': 2, '삼': 3, '사': 4, '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5 }[m[1]], text: text };
    return null;
  }

  /** '지난달 20일' → '11월 20일', '지난 3월' → '3월'. 달을 빼놓고 '20일'만 들으면 이번 달로 적어요. 바꿀 것이 없으면 null */
  function monthWord(text, ctx) {
    var was = String(text || ''), t = was;
    if (!ctx || !ctx.today || t.length > 60 || /(?:부터 .*까지)/.test(t) === false && /까지|기한/.test(t)) return null;
    var now = Number(ctx.today.slice(5, 7)), mon = function (back) { return ((now - 1 - back + 12) % 12 + 1) + '월 '; };
    t = t.replace(/(^| )(?:지난|저번) (\d{1,2}월)/g, '$1$2')
      .replace(/(^| )작년 (\d{1,2})월(에)?(?=.*(?:샀|사 ?왔|담갔))(?!.*(?:뭐|언제|몇))/, function (all, sp, n) { return Number(n) > now ? all.replace('작년 ', '') : /월 ?\d/.test(was) ? all : sp + '작년에'; })
      .replace(/(^| )(?:지난 ?달|저번 ?달) (\d{1,2})일/g, function (all, sp, d) { return sp + mon(1) + d + '일'; })
      .replace(/(^| )(?:이번 ?달|이달) (\d{1,2})일/g, function (all, sp, d) { return sp + mon(0) + d + '일'; });
    return t === was ? null : t;
  }
  /** '2026년에 얼마 썼어' → '올해에 …'나 '작년에 …'. '2026년 12월'처럼 달까지 말한 것은 그대로 둬요. */
  function yearWord(text, ctx) {
    var y = ctx && ctx.today ? Number(ctx.today.slice(0, 4)) : 0;
    return !y ? text : String(text || '').replace(/(^| )(20\d\d) ?년(?:도)?(?! ?\d)/, function (all, sp, n) { return Number(n) === y ? sp + '올해' : Number(n) === y - 1 ? sp + '작년' : all; });
  }
  /** '우유 어제 샀어'·'두부 12월 30일에 먹었어'처럼 날짜를 뒤에 말하면 앞으로 옮겨요. 날짜를 놓치고 오늘 일로 적지 않게요. */
  function dateFirst(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().replace(/[.!~]+$/, '');
    if (!ctx || !ctx.today || !/[가-힣](?:어|어요|다|음|네|네요|지|습니다)?$/.test(t)) return text;
    var DID = '(?:샀|사 ?왔|먹었|마셨|버렸|받았|얻었|받아 ?왔|얻어 ?왔|줬|얼렸|끓였|만들었|구웠|볶았|삶았|쪘|튀겼|썼|넣었|옮겼|깨졌|쏟았|담갔|했)(?:어|어요|다|음|네|네요|습니다)?$';
    if (!new RegExp(DID).test(t) || /[?？]|[0-9일이삼사오육칠팔구십백천만] ?원/.test(t)) return text;
    var was = t;
    // '열흘 전'·'2주 전'은 며칠 전으로, '25일에'는 가장 가까운 지난 25일로, '어제저녁'은 띄어서
    t = t.replace(/(^| )(\d{1,2}|두|세|석|네|넉|다섯|여섯) ?(?:달|개월) ?전/, function (all, sp, n) { var k = Number(n) || { '두': 2, '세': 3, '석': 3, '네': 4, '넉': 4, '다섯': 5, '여섯': 6 }[n]; return k * 30 <= PAST_MAX ? sp + k * 30 + '일 전' : all; })
      .replace(/(^| )(닷새|엿새|열흘|보름|한 ?달|(?:\d+|한|두|세) ?주일?) ?전/, function (all, sp, w) { return sp + spanDays(w) + '일 전'; })
      .replace(/(^| )어제(저녁|아침|점심|밤)/, '$1어제 $2')
      .replace(/(^|[^월] |^)(\d{1,2})일(?:날)?에 /, function (all, pre, d) {
        var day = Number(d), back = Number(ctx.today.slice(8)) <= day ? 1 : 0, first = new Date(Number(ctx.today.slice(0, 4)), Number(ctx.today.slice(5, 7)) - 1 - back, 1);
        var at = first.getFullYear() + '-' + pad(first.getMonth() + 1) + '-' + pad(day);
        return isISODate(at) && Number(ctx.today.slice(8)) !== day ? pre + Number(at.slice(5, 7)) + '월 ' + day + '일에 ' : all;
      });
    var same = t !== was && pastLead(t, ctx) ? t : text;
    var m = /^(\S.*?) ((?:지난 ?주 |저번 ?주 )?(?:어제|어저께|어젯밤|엊저녁|간밤|그저께|그제|엊그제|엊그저께|크리스마스 ?이브|크리스마스|성탄절|\d{1,2}월 ?\d{1,2}일|(?:\d{1,3}일?|이틀|사흘|나흘|일주일) ?전|[월화수목금토일]요일))(?:에)? (.+)$/.exec(t);
    if (!m || pastLead(t, ctx)) return same;
    // 일이 둘이거나('두부 먹었고 어제 우유 샀어') 묻는 말, 안 한 일, '어제 산 우유'는 그대로 들어요
    var two = function (x) { return /ㅆ/.test((x.replace(new RegExp(DID), '') || '').normalize('NFD').replace(/\u11BB/g, 'ㅆ')) || /(?:는데|지만|다가|니까|려고|면서)(?: |$)/.test(x) || x.split(' ').some(function (w) { return /.고$/.test(w) && !/(?:망고|표고|당고)$/.test(w); }); };
    if (two(m[1]) || two(m[3]) || /(?:^| )(?:안|못|누가|누구|언제|왜|뭐|뭘|몇|얼마|얼마나|어디|어디서|어떻게)(?: |$)/.test(m[1] + ' ' + m[3])) return same;
    if (/^(?:산|사 ?온|만든|만들어 ?둔|먹던|먹다|남은|남긴|넣은|넣어 ?둔|받은|끓인|해 ?둔|해 ?놓은|장 ?본|요리한|한|거|것|까지)(?: |$)/.test(m[3])) return same;
    var turned = m[2] + (/^(?:어제|어저께|어젯밤|엊저녁|간밤|그저께|그제|엊그제|엊그저께)$/.test(m[2]) ? ' ' : '에 ') + m[3].replace(new RegExp('^(.*?)(' + DID.slice(0, -1) + ')$'), function (all, mid, end) { return (/^(?:아침|점심|저녁|밤|새벽|오전|오후)에? /.exec(mid) || [''])[0] + m[1] + ' ' + mid.replace(/^(?:아침|점심|저녁|밤|새벽|오전|오후)에? /, '') + end; });
    // '사과 어제 엄마가 줬어'는 받은 것이에요. 준 사람을 앞에 둬야 준 것과 헷갈리지 않아요
    turned = turned.replace(/^((?:지난 ?주 |저번 ?주 )?\S+(?: 전에| \d{1,2}일에| 이브에)?) (\S.*?) (\S+(?:가|이|께서|에서|네서)) (줬\S*)$/, '$1 $3 $2 $4');
    return pastLead(turned, ctx) ? turned : same;
  }

  /**
   * 안전에 관한 말: 정전·냉장고 고장, 반려동물에게 줘도 되는지, 저절로 언 재료. 기록은 바꾸지 않고 답만 해요.
   * '두부가 얼어 버렸어'의 '버렸어'는 버린 게 아니라서 꼭 먼저 봐요.
   */
  function careSay(text, ctx) {
    var t = String(text || '').trim().replace(/[.!~?\s]+$/, ''), m;
    if (!t || t.length > 40 || !ctx || !ctx.presets) return null;
    if (/^(?:(?:집|우리 ?집|방금|어제|아까|새벽에|밤에|밤새|지금|갑자기) ?)*(?:정전|단전)(?:이|이요)?(?: ?(?:됐|되었|났|나|돼|이야|이에|인데|이었|중|왔|될|되면|나면).*)?$/.test(t)) return { intent: 'power-ask', kind: 'out', text: text };
    if (/^(?:(?:집|우리 ?집|방금|어제|아까|밤새|지금|갑자기) ?)*(?:냉장고|냉동실|냉동고|냉장실)(?:가|이|는|도)? ?(?:또 |완전 |갑자기 )?(?:고장 ?(?:났|나|이)|안 ?(?:시원|차가|켜|돌아)|꺼졌|꺼져|멈췄|전원이? ?(?:나갔|꺼)).*$/.test(t)) return { intent: 'power-ask', kind: 'broken', text: text };
    if (/^(?:(?:어제|아까|밤새|방금|또) ?)*(?:냉장고|냉동실|냉동고|냉장실) ?문(?:을|이)? ?(?:(?:밤새|계속|또|안|열어) ?)*(?:열어 ?(?:놨|놓았|뒀|두었|놓고)|열려 ?있|안 ?닫|덜 ?닫|열린 ?채).*$/.test(t)) return { intent: 'power-ask', kind: 'door', text: text };
    var food = function (w) {
      return [w, w.replace(/(?:은|는|이|가|을|를|도)$/, '')].filter(function (x) {
        return x && (ctx.presets.some(function (p) { return p.name === x || (p.aliases || []).indexOf(x) >= 0; }) || (ctx.more && moreFood(x, ctx.more, true)) || (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(x); }));
      })[0];
    };
    var PET = '(?:우리 ?(?:집 ?)?)?(강아지|멍멍이|댕댕이|고양이|냥이|야옹이|반려견|반려묘|반려동물|햄스터|토끼|개(?=한테|에게|는|가))(?:들)?(?:한테도?|에게도?|는|은|가|이|도)?';
    var MAY = '(?:좀 |조금 )?(?:줘도|주어도|먹여도|먹어도|주면|먹이면|먹으면) ?(?:안 ?)?(?:돼|되나|될까|되지|되는지|되니|괜찮아|괜찮나|괜찮을까|괜찮지)(?:요)?';
    var pf = (m = new RegExp('^' + PET + ' (\\S+) ' + MAY + '$').exec(t)) ? [m[1], m[2]] : (m = new RegExp('^(\\S+) ' + PET + ' ' + MAY + '$').exec(t)) ? [m[2], m[1]] : null;
    if (pf) return { intent: 'kitchen-ask', names: [food(pf[1]) || pf[1].replace(/(?:은|는|을|를|도)$/, '')], kind: 'pet', text: text };
    if ((m = new RegExp('^(?:우리 )?(?:아기|애기|아이|애|돌 ?전 ?아기|임산부)(?:한테|에게) (\\S+) ' + MAY + '$').exec(t)) && food(m[1])) return { intent: 'kitchen-ask', names: [food(m[1])], kind: 'who', text: text };
    // 얼려 둔 것이 저절로 녹았을 때: 다시 얼려도 되는지 알려 줘요
    if ((m = /^(\S+) (?:다 |좀 |살짝 |조금 |벌써 )*녹(?:아 ?버렸|았)(?:어|어요|네|네요|는데|음|다)?(?: (?:어떡해|어떡하지|어떻게 ?해|괜찮아|어쩌지|다시 ?얼려도 ?돼)(?:요)?)?$/.exec(t)) && food(m[1])) return { intent: 'kitchen-ask', names: [food(m[1])], kind: 'refreeze', text: text };
    if ((m = /^(?:냉장고에(?:서)? )?(\S+) (?:다 |좀 |꽁꽁 |살짝 |또 |조금 )*얼(?:어 ?버렸|어 ?있|었)(?:어|어요|네|네요|는데|음|다)?(?: (?:어떡해|어떡하지|어떻게 ?해|괜찮아|먹어도 ?돼|어쩌지)(?:요)?)?$/.exec(t)) && food(m[1])) {
      var f = food(m[1]), it = (ctx.items || []).filter(function (x) { return normalize(x.name) === normalize(f); })[0];
      if (!it || it.location !== 'freezer') return { intent: 'kitchen-ask', names: [f], kind: 'froze', text: text };
    }
    return null;
  }

  /** '우유 삼천원 두부 이천원 주고 샀어'·'어제 마트에서 … 썼어' → 재료마다 값을 따로 */
  function eachPaid(text) {
    var P = '(?:\\d[\\d,]*|[일이삼사오육칠팔구]?[천백만](?: ?[일이삼사오육칠팔구]?[천백])?|\\d+[천만](?: ?\\d*[천백])?) ?원';
    var m = !/ 해서 /.test(String(text)) && new RegExp('^((?:오늘|어제|그저께|아까) )?(?:\\S+에서 )?((?:[가-힣]+ ' + P + '(?:이랑|하고|,)? ?){2,6})(?:을 |를 )?(?:주고 ?샀|주고 ?사 ?왔|썼|들었|나왔)(?:어|어요|다|음)$').exec(String(text || '').trim().replace(/[.!~\s]+$/, ''));
    return m && !/합쳐|합해|모두|전부|총/.test(text) ? (m[1] || '') + m[2].trim() + '에 샀어' : text;
  }

  // '사 버렸어'·'뜯어 버렸어'의 '버렸어'는 버린 게 아니라 '그렇게 해 버렸다'는 말이에요.
  // '쏟아·엎어·흘려·깨져·상해 버렸어'는 정말 못 먹게 된 것이라 넣지 않아요.
  var AUX_VERB = new RegExp('(^|\\s)((?:나눠 |빌려 |사 )?(?:사|사와|와|시켜|주문해|넣어|만들어|깜빡해|깜박해|까먹어|잊어|썰어|잘라|다져|갈아|뜯어|따|까|열어|섞어|데워|굳어|굳어져|딱딱해져|불어|불려|식어|남겨|숨겨|꺼내|옮겨|얼려|녹여|녹아|말라|쉬어|시어|익어|익혀|' +
    '떨어져|시들어|시들해져|물러|물러져|눅눅해져|퍼져|볶아|구워|끓여|삶아|데쳐|쪄|부쳐|튀겨|무쳐|씻어|절여|재워|담가|줘|팔아|먹어|마셔|해치워|써|비워)) ?버렸(?=어|다|네|는데|지|습니다|음|고|거든|더라|던)', 'g');
  function endedUp(text) {
    return String(text).replace(/(^|\s)(?:다 )?떨어져 ?버렸/g, '$1다 떨어졌').replace(/(^|\s)물러 ?버렸/g, '$1물러졌').replace(AUX_VERB, function (m0, b, v) {
      // 마지막 글자에 ㅆ 받침을 붙이면 지난 일이 돼요: 사 → 샀, 뜯어 → 뜯었, 해 → 했
      return b + v.slice(0, -1) + String.fromCharCode(v.charCodeAt(v.length - 1) + 20);
    }).replace(/(\S) (?:버렸|먹었|지웠|뺐)다고 (?:했는데|적었는데|했지만|했는데도) (?:아직 |사실 |보니까? )*(?:있어|있네|있었어|남아 ?있어|남았어)(요)?/, '$1 아직 있어');
  }

  /** 산 이야기를 앱이 아는 말로: 아직 안 온 것을 넣지 않고, '너무'·'적' 같은 말을 이름에 붙이지 않게 */
  function buyTalk(text) {
    text = String(text).replace(/이유식 큐브/g, '이유식큐브').replace(/(조각|컵) 과일/g, '$1과일');
    var t = text.trim(), m;
    if ((m = /^(.*\S) (?:(?:주문|구매|결제)(?:은|는)? ?했는데|시켰는데|샀는데|주문한 ?(?:게|거|것이)|시킨 ?(?:게|거|것이)) (?:아직(?:도)? )?(?:안 ?왔|안 ?오네|안 ?와|못 ?받았|배송 ?중|오는 ?중|배달 ?중)(?:어|어요|네|네요|요|이야|이에요|음)?[.!~]*$/.exec(t))) return m[1] + ' 내일 와';
    if ((m = /^(.*\S) (?:산|사 ?본|먹은|먹어 ?본|넣은) 적(?:이|은|도)? ?(?:없|있)(?:어|어요|는데|네|나|음|지)\??$/.exec(t))) return m[1].replace(/(?:은|는|을|를)$/, '') + ' 있나?';
    text = String(text).replace(/(\S) (?:샀는데|샀다가|사서) (?:바로 |다시 |도로 )?(환불|반품)/, '$1 $2')
      .replace(/((?:\d+|한|두|세|네|다섯|여섯|열) ?(?:개|병|팩|모|봉|봉지|통|판|단|마리|캔|줄|포기|묶음|박스))(?:이나|나)(?= (?:샀|사 ?왔|먹었|마셨|버렸|있|남))/g, '$1');
    return text.replace(/(\S) (?:너무|엄청|진짜|되게|왕창|잔뜩|괜히) (?:많이 |잔뜩 |왕창 )?(샀|사 ?왔)(?=어|네|다|는데|나 ?봐)/, '$1 $2')
      .replace(/(\S) ((?:또 |많이 )?)샀네(?:요)?([.!~]*)$/, '$1 $2샀어$3').replace(/(\S) (?:더 |좀 더 )(?:사 ?올걸|살걸)(?: ?그랬(?:어|네|나))?([.!~]*)$/, '$1 사야 돼$2').replace(/(\S) 사고 ?싶(?:다|네|은데|당)([.!~]*)$/, '$1 사고 싶어$2');
  }

  /**
   * 깜빡했거나 그만둔 이야기: '우유 넣는 거 깜빡했어' → 넣을지 묻기(이미 있으면 확인), '우유 살 뻔했어' → 안 샀어요,
   * '우유 주문 취소했어'·'마지막으로 언제 장 봤지'는 바로 답해요. 바꿀 말이 없으면 그대로 돌려줘요.
   */
  /**
   * 둘러말한 평소 말을 이미 아는 말로 바꿔요. 바꿀 것이 없으면 그대로예요.
   * '내일 손님 와서 갈비찜 할 거야' → 내일 저녁 갈비찜, '마늘 다져서 냉동실에 넣어 놨어' → 마늘, '계란이 너무 많아' → 계란으로 뭐 해 먹지
   */
  /**
   * 사 온 말에서 재료가 아닌 꾸밈말을 걷어 내요: '급하게 우유 샀어' → '우유 샀어', '두 개 우유 샀어' → '우유 두 개 샀어',
   * '우유 챙겨 왔어' → '우유 받았어'. 냉장고에서 꺼내 온 말은 건드리지 않아요.
   */
  function buyPlain(text, ctx) {
    var t = String(text || '').trim().replace(/[.!~\s]+$/, ''), end = '(?:어|다|음|지|네|더라|던데|어요|습니다|거든|잖아)$', cnt;
    t = t.replace(/(샀|왔|받았)지 ?뭐(?:야|예요)?$/, '$1어');
    // '밤 샀어'의 밤은 때가 아니라 먹는 밤이에요
    if (/^밤(?:을)? (?:(?:[0-9]+|한|두|세) ?(?:봉지|봉|kg|키로|개|되) )?(?:샀|사 ?왔|받았|주문했)(?:어|다|어요)$/.test(t)) return { intent: 'add', lines: [('밤 ' + ((/ ((?:[0-9]+|한|두|세) ?(?:봉지|봉|kg|키로|개|되)) /.exec(t) || [])[1] || '')).trim()], location: null, text: text };
    // '우유 새로 샀는데 두 개야' → '우유 두 개 샀어'
    if (ctx && (cnt = /^(\S+)(?:을|를)? (?:(?:새로|또|방금|오늘) )?(?:샀는데|사 ?왔는데) ((?:[0-9]+|한|두|세|네|다섯|여섯|열) ?(?:개|팩|병|봉지|봉|통|박스|단|모|캔|판|근|송이|마리))(?:야|이야|예요|이에요|임|더라)$/.exec(t)) && knownFood(cnt[1], ctx)) return cnt[1] + ' ' + cnt[2] + ' 샀어';
    if (!ctx || !new RegExp('(?:샀|사 ?왔|사다 ?(?:놨|줬|뒀)|사 ?(?:놨|뒀|줬)|받았|얻었|얻어 ?왔|떠 ?왔|주문했|시켰|가져 ?왔|챙겨 ?왔|업어 ?왔|들고 ?왔|보내 ?줬|보내 ?주셨|구매했|구입했|득템했|질렀|건졌|쟁여 ?(?:놨|뒀)|쟁였)' + end).test(t) || /냉장고에서|냉장실에서|냉동실에서|냉동고에서|베란다에서|안 (?:샀|사 ?왔)|못 (?:샀|사 ?왔)/.test(t)) return text;
    var SHOP = '(?:마트|시장|슈퍼|편의점|백화점|가게|정육점|과일 ?가게|반찬 ?가게|빵집|떡집|생선 ?가게|로컬 ?푸드|농장|농협|하나로마트|이마트|홈플러스|롯데마트|코스트코|트레이더스|다이소)';
    var out = ' ' + t + ' ', was;
    do {
      was = out;
      out = out
        .replace(new RegExp(' (?:동네|집|회사|우리 ?동네|아파트|역|학교|단골) ?(?:앞|근처|옆|뒤)?(?:에)? ?(?:있는 )?' + SHOP + ' ?(?:에서|가서|들러서|갔다가) '), ' ')
        .replace(new RegExp(' ' + SHOP + ' ?(?:에 ?)?(?:가서|들러서|갔다가|들렀다가|다녀오면서|간 ?김에) '), ' ')
        .replace(/ (?:(?:외)?할머니|(?:외)?할아버지|엄마|어머니|부모님|이모|고모|삼촌|언니|누나|오빠|형|동생|친구|시어머니|장모님) ?(?:댁|네 ?집|집|네)에서 /, ' ')
        .replace(/ (?:집|회사|역|아파트|학교|동네|길|은행|병원|카페|시청|공원) ?(?:앞|근처|옆|뒤|거리)?에서 /, ' ')
        .replace(/ (?:온라인|인터넷|쿠팡|로켓 ?배송|로켓 ?프레시|마켓 ?컬리|컬리|네이버|배민|비마트|B마트|당근 ?마켓|홈쇼핑|공동 ?구매|공구|앱|배달|택배|새벽 ?배송)(?:으로|로|에서) /, ' ')
        .replace(/ (?:급하게|급히|서둘러|넉넉히|넉넉하게|왕창|잔뜩|간만에|오랜만에|충동적으로|덜컥|겨우|간신히|싸게|비싸게|저렴하게|싸길래|싸서|싸다고 ?해서|세일(?:해서|하길래|한다고 ?해서|이라)|할인(?:해서|하길래|이라)|행사(?:해서|하길래|라)|맛있어 ?보여서|먹고 ?싶어서|떨어져서|퇴근길에|출근길에|퇴근하고|퇴근하면서|오는 ?길에|가는 ?길에|지나가다가?|산책하다가?|운동 ?갔다가|방금 ?전에|조금 ?전에|좀 ?전에) (?=\S+ )/, ' ')
        .replace(/ 두어 ?(?=(?:개|팩|병|봉지|봉|통|박스|단|모|캔|근|송이|마리) )/, ' 두 ');
      // 바로 뒤가 재료 이름일 때만: '행사 상품 우유', '지난번 그 우유', '유통기한 짧은 우유', '손님 오신다고 소고기'
      out = out.replace(/^ ((?:마감 ?|타임 ?|초|깜짝 ?|반값 ?)?(?:행사|할인|특가|세일|떨이|땡처리|반값)(?: ?(?:상품|제품|하는|중인))?|(?:지난번|저번)(?:에)?(?: ?(?:그|산|샀던|먹은|먹던))?|(?:(?:유통 ?|소비 ?)?기한(?:이)? )?(?:짧은|긴|넉넉한|얼마 안 남은)|유명한|(?:늘|맨날|항상|원래) ?(?:먹던|사던|마시던)|(?:똑)?같은|새로 나온|\S+(?:한테|에게)|(?:\S+ ){0,3}?\S+(?:려고|다고|라고|나서|길래)) (\S+?)(을|를|이랑|랑|하고)?(?= )/, function (all, junk, food) {
        return knownFood(food, ctx) && !junk.split(' ').some(function (w) { return knownFood(w, ctx) || knownFood(w.replace(/(?:을|를|이|가|은|는|도)$/, ''), ctx); }) ? all.replace(junk + ' ', '') : all;
      });
      out = out.replace(/^( \S+) (?:(?:늘 )?(?:먹던|사던|마시던) ?(?:거|걸로|걸)|(?:똑)?같은 ?(?:거|걸로|걸)|깜짝(?: 할인해서)?) (?=\S)/, '$1 ')
        .replace(/^ (?:(?:마감|타임|깜짝|반짝) ?(?:세일|할인)|떨이|땡처리|초?특가) (?=\S+ )/, ' ');
    } while (out !== was);
    out = out.trim();
    out = out.replace(/ (?:챙겨 ?왔|가져 ?왔|업어 ?왔|들고 ?왔|얻어 ?왔|얻었|떠 ?왔)(?:어|다|음|네|더라|던데|어요|습니다|거든|잖아)$/, ' 받았어')
      .replace(/ (?:사 ?왔|구매했|구입했|득템했|질렀|건졌|쟁여 ?(?:놨|뒀)|쟁였|사 ?(?:놨|뒀)|샀)(?:다|음|네|더라|던데|습니다|거든|잖아)$/, ' 샀어').replace(/ (?:구매했|구입했|득템했|질렀|건졌|쟁여 ?(?:놨|뒀)|쟁였)(?:어|어요|지)$/, ' 샀어').replace(/ 사 ?(놨|뒀)지$/, ' 샀어').replace(/ 사 ?왔지$/, ' 샀지');
    var q = /^((?:[0-9]+|한|두|세|네|다섯|여섯|열|한두|두어|서너) ?(?:개|팩|병|봉지|봉|통|박스|상자|망|단|모|캔|판|근|송이|마리|kg|키로)|하나 더|하나|둘|셋) (\S+) (\S.*)$/.exec(out);
    if (q && knownFood(q[2], ctx) && /^(?:샀|사 ?왔|사다|사 ?놨|사 ?뒀|받았|주문했|시켰|보내)/.test(q[3])) out = q[2] + ' ' + q[1] + ' ' + q[3];
    return out;
  }

  /**
   * 먹은·버린·사야 할 말에서 까닭과 때를 걷어 내요: '맛없어서 우유 버렸지 뭐야' → '우유 버렸어'.
   * 걷어 낸 뒤 '재료 (양) 말끝' 모양이 딱 맞을 때만 바꾸고, 아니면 들은 그대로 둬요.
   */
  function usePlain(text, ctx) {
    var t = String(text || '').trim().replace(/[.!~\s]+$/, '');
    if (!ctx || !ctx.presets || t.length > 60) return text;
    var END = '(?:어|다|음|네|더라|던데|어요|습니다|거든|지 ?뭐야|지 ?뭐|잖아)', kinds = [
      ['얼렸어', '(?:(?:꽁꽁 )?얼렸' + END + '|(?:꽁꽁 )?얼려 ?(?:놨|뒀|두었|놓았|버렸)' + END + '|냉동(?:했|시켰|해 ?뒀|해 ?놨|시켜 ?뒀)' + END + '|냉동실에 (?:넣었|넣어 ?(?:뒀|놨|버렸))' + END + ')'],
      ['뜯었어', '(?:(?:뜯|열)었' + END + '|(?:뜯어|따|열어|개봉해) ?(?:놨|뒀|버렸)' + END + '|개봉했' + END + '|땄' + END + ')'],
      ['있어?', '(?:있|남았|남아 ?있)는지 ?(?:좀 )?(?:봐|확인해|알려|찾아봐|찾아|체크해) ?(?:줘|주세요|줄래)'],
      ['남았어', '(?:남았(?:어|나|니)|남겨 ?(?:놨|뒀|두었)' + END + ')'],
      ['먹어도 돼', '먹어도 ?(?:안전해|안전할까|안전한가|문제 ?없어|문제 ?없을까|탈 ?안 ?나|탈 ?없을까)'],
      ['먹었어', '(?:먹었' + END + '|먹어 ?(?:버렸|치웠)' + END + '|먹음|해치웠' + END + '|끝냈' + END + '|비웠' + END + ')'],
      ['썼어', '(?:썼' + END + '|써 ?버렸' + END + ')'],
      ['버렸어', '(?:(?:갖다 ?|내다 ?|그냥 )?버렸' + END + '|버리고 말았' + END + '|버림|폐기했' + END + '|폐기함|처분했' + END + '|버리게 ?됐' + END + ')'],
      ['빼 줘', '없앴' + END],
      ['사야 해', '(?:(?:사|사 ?와|사 ?가|구매해|주문해|장만해)야 ?(?:해|해요|돼|돼요|되는데|하는데|겠다|겠어|겠네|지|할 ?듯(?:해)?|할 ?것 ?같아|할 ?텐데|함|됨)|살 ?거야|살 ?거예요|살래|사 ?올게|사 ?올 ?거야|필요해|필요하네|필요할 ?듯|사라고 ?(?:해|해 ?줘|말해 ?줘|전해 ?줘))']];
    var hit = null; kinds.forEach(function (k) { if (!hit && new RegExp('(?:^| )' + k[1] + '$').test(t)) hit = k; });
    if (!hit) return text;
    var WHO = '(?:우리 )?(?:엄마|아빠|어머니|아버지|남편|아내|와이프|신랑|아이|애|애들|아이들|아기|딸|아들|동생|언니|누나|오빠|형|할머니|할아버지|친구|친구들|가족|시어머니|장모님|룸메이트|룸메)';
    var NOW = '(?:지금|혹시|아직(?:도)?|요즘|집에|우리(?: ?집에)?|냉장고에(?: ?있는)?|이|이거|저|그)', day = '';
    if (hit[0] === '뜯었어' && (day = (/(?:^| )(어제|그제|그저께|엊그제|[월화수목금토일]요일에) /.exec(t) || [])[1] || '')) t = t.replace(day + ' ', '');
    var KEEP = '(?:(?:많이 |너무 )?남아서|오래 ?(?:두려고|두고 ?먹으려고|먹으려고)|상할까 ?봐(?:서)?|안 ?먹어서|못 ?먹어서|다 ?못 ?먹어서|안 ?먹을 ?것 ?같아서|나중에 ?먹으려고)';
    // '냉동실에 넣었어'만으로는 새로 산 것일 수 있어서 그대로 두고, 까닭이 있으면('남아서') 있던 것을 얼린 거예요
    if (/냉동실에 \S+(?: ?\S+)?$/.test(t) && hit[0] === '얼렸어' && !new RegExp('(?:^| )' + KEEP + ' ').test(t)) return text.replace(/(^|\s)(?:급하게|급히|일단|우선) (?=\S)/, '$1');
    var WHY = hit[0] === '있어?' || hit[0] === '남았어' || hit[0] === '먹어도 돼' ? NOW
      : hit[0] === '얼렸어' ? '(?:' + KEEP + '|오늘|아까|방금|급하게|급히|일단|우선|그냥)'
      : hit[0] === '뜯었어' ? '(?:오늘|아까|방금|아침에|점심에|저녁에|밤에|요리하다가?|벌써|이미|실수로|모르고|깜빡하고|이거|급하게|결국|먹으려고)'
      : hit[0] === '사야 해' ? '(?:내일|모레|글피|주말에|(?:이번 ?주 |다음 ?주 )?[월화수목금토일]요일(?:에|날)?|이따가?|나중에|다음에|담에|급하게|급히|빨리|얼른|꼭|반드시|퇴근길에|출근길에|퇴근하고|집에 ?(?:갈|가는|올|오는) ?(?:때|길에)|오는 ?길에|가는 ?길에|(?:마트|시장|슈퍼|편의점|장 ?보러) ?가(?:면|서|는 ?김에)|장 ?볼 ?때|(?:까먹지|잊지|잊어버리지) ?말고|세일하면|싸면|(?:다 ?)?떨어져서|없어서|모자라서|부족해서|' + WHO + '(?:한테|에게|더러|보고))'
      : hit[0] === '버렸어' ? '(?:아깝게|아깝지만|결국|어쩔 ?수 ?없이|그냥|(?:다 ?)?상해서|(?:다 ?)?썩어서|곰팡이(?:가|도)? ?(?:펴|피어|슬어|생겨|나)서|(?:유통 ?|소비 ?)?기한(?:이|을)? ?(?:지나|넘어|넘겨|지나 ?버려)서|(?:이상한 ?)?냄새(?:가)? ?나서|맛(?:이)? ?(?:없|이상해|변해|갔)(?:어)?서|깜빡(?:해서|하고)|까먹(?:어서|고)|냉장고 ?(?:청소하다가?|정리하다가?)|(?:청소|정리)하다가?|물러서|물러져서|시들어서|말라서|쉬어서|오래(?:돼|되어)서|색(?:이)? ?변해서|못 ?먹(?:어서|고)|안 ?먹(?:어서|고)|먹다가?)'
        : '(?:급하게|맛있게|배고파서|배가 ?고파서|출출해서|심심해서|입이 ?심심해서|아까워서|야식으로|간식으로|안주로|후식으로|디저트로|아침(?:에|으로|밥으로)|점심(?:에|으로)|저녁(?:에|으로)|밤에|새벽에|운동(?:하고|하고 ?나서)|자기 ?전에|출근(?:하면서|하기 ?전에)|퇴근하고|깜빡하고|결국|몰래|혼자(?:서)?|다 ?같이|같이|함께|둘이(?:서)?|셋이(?:서)?)';
    var out = ' ' + t + ' ', was, cut = new RegExp(' (?:' + WHY + '|' + WHO + (/^(?:사야 해|뜯었어|얼렸어)$/.test(hit[0]) ? '(?:가|이)' : '(?:가|이|랑|이랑|하고)') + ') (?=\\S)');
    do { was = out; out = out.replace(cut, ' '); } while (out !== was);
    out = out.trim();
    var NUM = '(?:[0-9]+|한|두|세|네|다섯|여섯|열|반) ?(?:개|팩|병|봉지|봉|통|박스|망|단|모|캔|판|근|송이|마리|알|장|쪽|조각|컵|잔|줄|kg|g|ml)|하나|둘|셋|넷|반|조금|좀|더|하나 ?더|다|싹|전부|몽땅|모두|통째로|마저|(?:거의 )?남은 ?거(?: ?다)?';
    var m = new RegExp('^(\\S+(?:(?:이랑|랑|하고|과|와) \\S+)?) (?:(' + NUM + ') )?' + hit[1] + '$').exec(out), q, f;
    if (!m && (m = new RegExp('^(' + NUM + ') (\\S+) ' + hit[1] + '$').exec(out))) m = [m[0], m[2], m[1]];
    if (!m) return text;
    f = m[1].split(/(?:이랑|랑|하고|과|와) /).map(function (n) { var x = n.replace(/(\S)(?:을|를|은|는|도)$/, '$1'); return knownFood(n, ctx) ? n : knownFood(x, ctx) ? x : ''; });
    if (f.some(function (n) { return !n; })) return text;
    q = m[2] || '';
    if (/남겨/.test(t) && !/[0-9]|한|두|세|네|다섯|반 ?개|하나|둘|셋/.test(q)) return text; // 양이 없는 '우유 남겨 뒀어'는 그대로
    // '김치찌개 남은 거 다 먹었어'는 남은 음식 이야기예요. '남은'을 지우면 새로 요리한 것이 돼요.
    if (/남은/.test(q) && f.some(function (n) { return (ctx.allRecipes || ctx.recipes || []).some(function (r) { return normalize(r.name) === normalize(n); }) || (foodPreset(n, ctx.presets) || {}).dish; })) return text;
    if (/^(?:싹|전부|몽땅|모두|통째로|마저|(?:거의 )?남은)/.test(q)) q = '다';
    if (hit[0] === '있어?' || hit[0] === '먹어도 돼') q = '';
    // '계란 3개 남았나'는 묻는 말이라 개수를 고치면 안 돼요
    if (hit[0] === '남았어' && /남았(?:나|니)$/.test(t)) return f.join('랑 ') + ' 있어?';
    return (day ? day + ' ' : '') + f.join('랑 ') + (q ? ' ' + q : '') + ' ' + hit[0];
  }

  /** 버리는 법을 묻는 말('계란 껍질 어떻게 버려'). 버렸다는 말이 아니라 재료를 지우면 안 돼요. */
  function trashSay(text) {
    var t = String(text || '').trim().replace(/[.!?~\s]+$/, ''), W = '((?:\\S+ ){0,2}\\S+?)(?:은|는|을|를)?';
    var m = new RegExp('^' + W + ' (?:어떻게|어디에?(?:다가?)?|뭘로|뭐로|무슨 ?통에) ?(?:버려|버리지|버리나|버리니|버리죠|버리면 ?(?:돼|되지|되나)|버려야 ?(?:해|돼|하지|되지|하나|되나|할까))(?:요)?$').exec(t) ||
      new RegExp('^' + W + ' (?:버리는 ?(?:법|방법|곳)|분리 ?수거|분리 ?배출)(?: ?(?:방법|법))?(?: ?(?:좀 )?(?:알려 ?(?:줘|주세요)|뭐야|어떻게 ?해))?$').exec(t) ||
      new RegExp('^' + W + ' (?:음식물|일반|재활용) ?(?:쓰레기|통)?(?:이야|야|인가|일까|이지|에 ?버려|로 ?버려)(?:요)?$').exec(t);
    return m && !/^(?:전부|모두|다)$/.test(m[1]) ? { intent: 'trash-how', names: [], what: m[1], text: text } : null;
  }

  /**
   * 남에게 전해 달라는 말('남편한테 우유 버렸다고 전해 줘')과 버린 곳을 묻는 말. 우유를 넣거나 지우면 안 돼요.
   * 사 오라는 부탁은 여기서 보지 않아요(장보기에 적어요).
   */
  function tellSay(text) {
    var t = String(text || '').trim().replace(/[.!?~\s]+$/, ''), m;
    if ((m = /^(\S+) (?:어디에?(?:다가?)?|어떻게|누가) ?버렸(?:어|지|더라|나|니|어요|죠)$/.exec(t))) return m[1].replace(/(\S)(?:은|는|을|를)$/, '$1') + ' 언제 버렸어';
    // '남편한테 우유 사야 한다고 말해 줘'·'우유 떨어졌다고 전해 줘'는 장보기에 적어 둘 말이에요
    if ((m = /^(?:\S+(?:한테|에게|께|보고) )?(\S+?)(?:을|를|이|가|은|는)? (?:다 )?(?:사야 ?(?:한|된)|떨어졌)다고 (?:좀 )?(?:전해|말해|얘기해|이야기해|알려|톡해|카톡해|문자해)(?: ?(?:줘|주세요|줄래))?$/.exec(t))) return m[1] + ' 사야 해';
    var ORDER = /(?:오|가|사|하|먹|버리|넣|꺼내|빼)?라고 /, SAY = '(?:전해|말해|얘기해|이야기해|알려|톡해|카톡해|문자해)(?: ?(?:줘|주세요|줄래|둬))?|(?:전했|말했|얘기했|이야기했|알려 ?줬)(?:어|다|어요)';
    m = new RegExp('^(?:(\\S+?)(?:한테|에게|께|보고) )?(.+(?:다|자|냐)고) (?:좀 )?(?:' + SAY + (/^\S+(?:한테|에게|께|보고) /.test(t) ? '|해(?: ?(?:줘|주세요|줄래))?|했(?:어|다|어요)' : '') + ')$').exec(t);
    if (!m || ORDER.test(t) || (!m[1] && !/ (?:전해|톡해|카톡해|문자해)/.test(t))) return null;
    return { intent: 'tell-other', names: [], to: m[1] || null, text: text };
  }

  /** 앞날의 끼니나 식단에 요리를 넣어 달라는 말('내일 저녁에 카레 넣어 줘'). 냉장고에 넣는 게 아니라 식단에 적어요. */
  /** '내일 저녁에 두부 넣어 줘': 요리가 아니라 재료면 그 끼니에 넣을 요리를 고르게 해요. 두부를 냉장고에 새로 넣지 않아요. */
  function planPickSay(text, ctx) {
    var t = String(text || '').trim().replace(/[.!~\s]+$/, '');
    var m = /^(오늘|내일|모레|글피|(?:이번 ?주 |다음 ?주 |담 ?주 )?[월화수목금토일]요일|주말|(?:[0-9]{1,2}월 ?)?[0-9]{1,2}일)(?:날)?(?:에)? ?(아침|점심|저녁)(?:에|은|는|으로|엔|에는)? (\S+(?: \S+)??) (?:(?:요리|반찬)(?:를|을|로)? ?)?(?:(?:넣어|적어|올려|추가해|해|먹게 ?해|써) ?(?:줘|주세요|줄래)|(?:해 ?)?(?:먹을래|먹을 ?거야|먹을게|먹을 ?거예요|먹고 ?싶어|쓸 ?거야|쓸래|쓸게))$/.exec(t);
    if (!m) return null;
    var names = m[3].split(/(?:이랑|랑|하고|과|와) /).map(function (w) {
      var hit = null;
      [w, w.replace(/(\S)(?:을|를|도)$/, '$1'), w.replace(/(\S)(?:으로|로)$/, '$1')].forEach(function (x) {
        var p = !hit && foodPreset(x, ctx.presets);
        // '잡채'·'스테이크'처럼 요리 이름이기도 하면 그 요리예요
        if (p && (ctx.allRecipes || ctx.recipes || []).some(function (r) { return normalize(r.name) === normalize(x); })) p = null;
        if (p && !p.dish && /^(?:채소|육류|해산물|달걀·두부|반찬·김치)$/.test(p.category) && presetKeys(p).indexOf(normalize(x)) >= 0) hit = x;
      });
      return hit;
    });
    return names.every(Boolean) ? { intent: 'plan-pick', names: names, day: voiceDay(m[1] + ' ' + m[2] + '은', ctx.today), meal: { '아침': 'breakfast', '점심': 'lunch', '저녁': 'dinner' }[m[2]], text: text } : null;
  }

  /** '12월 28일에 장본 거 보여 줘'·'월요일에 뭐 샀어'·'28일에 뭐 먹었어': 지난 하루에 산(먹은) 것을 묻는 말. '월요일에 뭐'를 냉장고에 넣지 않아요. */
  function pastDaySay(text, ctx) {
    var today = ctx && ctx.today, t = String(text || '').trim().replace(/[.!?~\s]+$/, '');
    if (!today) return null;
    // '이번 주말에 여행 가': 다가오는 토·일요일 식단을 비워요
    var trip = /^(?:우리 )?(이번 ?주말|주말|다음 ?주말)(?:에|엔|에는)? (?:동안 )?(여행|집에 없|집 ?비|놀러|본가|시골|캠핑|고향)(?:을|에|이)? ?(?:가|갈 ?거야|가요|간다|갈게|갈래|어|어요|을 ?거야|워|울 ?거야|워요)$/.exec(t);
    if (trip) {
      var sat = voiceDay('토요일', today) + (/다음/.test(trip[1]) ? 7 : 0);
      return { intent: 'plan-away', days: [sat, sat + 1], meal: null, label: /집/.test(trip[2]) ? '집에 없음' : '여행', span: true, text: text };
    }
    // '찌개가 너무 짜'·'국이 싱거워': 간을 맞추는 법을 알려 줘요
    var tf = /^(?:(?!너무 |좀 |조금 |많이 )(\S+?)(?:이|가|은|는)? )?(?:간이 )?(?:너무 |좀 |조금 |많이 )?(짜|짜다|짜요|짠데|싱거워|싱겁다|싱거운데|밍밍해|매워|맵다|매운데|달아|달다|단데|느끼해|느끼하다|느끼한데)(?:면|졌어)?(?: ?(?:어떡해|어떡하지|어떻게 ?해|어쩌지|어떻게 ?하지))?$/.exec(t);
    if (tf && (!tf[1] || (ctx.allRecipes || ctx.recipes || []).some(function (r) { return normalize(r.name) === normalize(tf[1]); }) || /(?:국|찌개|탕|볶음|조림|찜|무침|반찬|간|음식|요리|카레|김치)$/.test(tf[1]))) return { intent: 'taste-fix', taste: /^짜|^짠/.test(tf[2]) ? 'salty' : /^싱|^밍/.test(tf[2]) ? 'bland' : /^매|^맵/.test(tf[2]) ? 'hot' : /^달|^단/.test(tf[2]) ? 'sweet' : 'greasy', dry: /(?:볶음|조림|찜|무침|반찬)$/.test(tf[1] || ''), text: text };
    // '내일 만두 꺼내 두라고 알려 줘': 몇 분 뒤가 아니면 타이머로 맞추지 않아요
    var later = /^(?:내일|모레|이따가?|나중에|오늘)(?: ?(?:아침|점심|저녁|밤|오전|오후))?(?:에)? (\S+?)(?:을|를)? (?:꺼내|녹이|해동하)(?:라고|야 ?(?:해|돼|한다)| ?(?:두|놓|놔두)(?:라고|야 ?(?:해|돼)))(?: ?(?:알려|말해|해) ?(?:줘|주세요|줄래))?$/.exec(t);
    if (later && foodPreset(later[1], ctx.presets)) return { intent: 'thaw-later', names: [later[1]], text: text };
    // 냉장고에 적지 않은 '소금 거의 다 썼어'도 다 쓴 게 아니라 얼마 안 남은 거예요
    var few = /^(\S+?)(?:을|를|도|이|가)? 거의 다 (?:썼|먹었|마셨)(?:어|네|다|어요)$/.exec(t);
    if (few && foodPreset(few[1], ctx.presets) && !ownsFood(few[1], ctx)) return { intent: 'shop-add', names: [few[1]], text: text };
    // '작년에 뭐 먹었어': 요리를 추천하지 않고 그해 기록으로 답해요
    var yr = /^(?:내가 |우리 )?(올해|재?작년|지난 ?해)(?:에|엔|에는)? (?:뭐|뭘|무엇을|무얼) ?(해 ?)?먹었(?:어|지|더라|나|니|어요)$/.exec(t);
    if (yr && (!yr[2] || yr[1] === '재작년')) return { intent: 'cook-ask', span: recordSpan(yr[1].replace(/\s/g, ''), today), text: text };
    if (/^(?:마지막으로|마지막에|최근에?|저번에|지난번에) ?(?:장 ?)(?:을 )?(?:본|봤던) ?(?:거|것|재료)(?:들)?(?: ?(?:뭐야|뭐지|뭐였지|뭐였어|보여 ?(?:줘|주세요)|알려 ?(?:줘|주세요)))?$/.test(t)) return { intent: 'last-shop', text: text };
    var m = /^(?:내가 |우리 )?(오늘|어제|그저께|그제|엊그제|(?:(?:이번|지난|저번) ?주 ?)?[월화수목금토일]요일|(?:작년 ?)?(?:[0-9]{1,2}월 ?)?[0-9]{1,2}일)(?:날)?(?:에|엔|에는)? (.+)$/.exec(t);
    if (!m) return null;
    var w = m[1], END = '(?: ?(?:이|은|을|좀))?(?: ?(?:뭐야|뭐지|뭐였지|뭐였어|뭐였더라|뭐 ?있어|뭐 ?있었지|보여 ?(?:줘|주세요|줄래)|알려 ?(?:줘|주세요|줄래)|말해 ?줘))?$', DID = '(?:어|지|더라|나|니|어요|는지 알려 ?줘|는지 보여 ?줘)$';
    var bought = new RegExp('^(?:뭐|뭘|무엇을|무얼|어떤 거) ?(?:샀|사 ?왔|장 ?봤)' + DID).test(m[2]) || new RegExp('^장(?:을)? ?(?:뭐|뭘) ?봤' + DID).test(m[2]) ||
      new RegExp('^(?:산|샀던|사 ?온|장(?:을)? ?(?:본|봤던|봐 ?온)) ?(?:거|것|재료|물건)(?:들)?' + END).test(m[2]);
    var ate = !bought && !/^(?:오늘|어제|그저께|그제|엊그제)$/.test(w) && new RegExp('^(?:뭐|뭘|무엇을|무얼) ?(?:해 ?)?먹었' + DID).test(m[2]);
    // '오늘 산 거 보여 줘'는 최근에 넣은 순서로 보여 주고, '어제 산 거 뭐야'는 전부터 따로 답해요
    if (!bought && !ate || /^(?:오늘|어제)$/.test(w) && /^산 ?(?:거|것)/.test(m[2]) && !(w === '어제' && /보여/.test(m[2]))) return null;
    var at, day = /([월화수목금토일])요일/.exec(w), dt = /(?:([0-9]{1,2})월 ?)?([0-9]{1,2})일/.exec(w);
    if (day) {
      var k = '월화수목금토일'.indexOf(day[1]), ws = weekStart(today);
      at = addDays(ws, k + (/지난|저번/.test(w) ? -7 : 0));
      if (!/주/.test(w) && at >= today) at = addDays(at, -7);
    } else if (dt) {
      // 가장 가까운 지난 날짜로: 1월에 '12월 28일'이면 작년이에요
      var y = Number(today.slice(0, 4)), mo = Number(dt[1] || today.slice(5, 7)), two = function (n) { return (n < 10 ? '0' : '') + n; };
      at = y + '-' + two(mo) + '-' + two(Number(dt[2]));
      if (at > today || /작년/.test(w) && at.slice(0, 4) === today.slice(0, 4)) {
        if (dt[1] || /작년/.test(w)) at = (y - 1) + at.slice(4);
        else at = (mo === 1 ? (y - 1) + '-12-' : y + '-' + two(mo - 1) + '-') + two(Number(dt[2]));
      }
      // '31일'인데 지난달에 31일이 없으면 그 날짜가 있던 달까지 거슬러 가요
      for (var back = 0; !dt[1] && back < 3 && !isISODate(at) && Number(dt[2]) >= 1 && Number(dt[2]) <= 31; back++) {
        var pm = Number(at.slice(5, 7)) - 1;
        at = (pm < 1 ? (Number(at.slice(0, 4)) - 1) + '-12-' : at.slice(0, 5) + two(pm) + '-') + two(Number(dt[2]));
      }
      if (!isISODate(at)) return null;
    } else at = addDays(today, w === '오늘' ? 0 : w === '어제' ? -1 : -2);
    return { intent: bought ? 'bought-ask' : 'cook-ask', span: { from: at, to: at, label: /^(?:오늘|어제|그저께|그제|엊그제)$/.test(w) ? w : Number(at.slice(5, 7)) + '월 ' + Number(at.slice(8)) + '일(' + weekday(at) + ')' }, text: text };
  }

  function planInSay(text, ctx) {
    var t = String(text || '').trim().replace(/[.!~\s]+$/, ''), PUT = '(?:넣어|적어|올려|추가해|추가|써|잡아)(?: ?(?:줘|주세요|줄래|둬|놔))?';
    var DAY = '(오늘|내일|모레|글피|(?:이번 ?주 |다음 ?주 |담 ?주 )?[월화수목금토일]요일|주말|(?:[0-9]{1,2}월 ?)?[0-9]{1,2}일)', MEAL = '(아침|점심|저녁)';
    var m = new RegExp('^(?:' + DAY + '(?:날)?(?:에)? ?)?(?:' + MEAL + '(?:에|으로)? ?)?(?:(식단|메뉴|식단표)에(?:다가?)? )?(\\S+(?: \\S+)?) ' + PUT + '$').exec(t);
    var n = m && new RegExp('^(?:' + DAY + '(?:날)?(?:에)? ?)?(?:' + MEAL + '(?:에|으로)? ?)?(\\S+(?: \\S+)?) (식단|식단표)에(?:다가?)? ' + PUT + '$').exec(t);
    var day, meal, what, inPlan;
    if (m && m[1] && /^(?:약속|모임|외식|회식|예약)$/.test(m[4])) return m[1] + (m[2] ? ' ' + m[2] : '') + ' ' + (/외식|회식/.test(m[4]) ? m[4] : '모임') + ' 있어';
    if (n) { day = n[1]; meal = n[2]; what = n[3]; inPlan = true; } else if (m) { day = m[1]; meal = m[2]; what = m[4]; inPlan = !!m[3]; } else return null;
    // 오늘 산 카레를 넣는 말일 수 있어서, 끼니도 식단도 없는 '오늘 카레 넣어 줘'는 보지 않아요
    if (!inPlan && (!day || (day === '오늘' && !meal))) return null;
    if (/^(?:먹을|해 ?먹을|쓸|마실) /.test(what)) return null;
    if (/(?:장보기|목록|리스트|냉장고|냉장실|냉동실|냉동고|팬트리|실온)(?:에|에다|에다가)? /.test(what + ' ')) return null;
    var names = what.split(/(?:이랑|랑|하고|과|와) /).map(function (w) {
      var x = w.trim().replace(/(\S)(?:을|를|도)$/, '$1'), f = dishFind(x, ctx), p = f ? null : foodPreset(x, ctx.presets);
      // '두부'가 이름 앞이 같은 요리(두부김치)로 되지 않게
      if (f && f.id && !(foodPreset(x, ctx.presets) || {}).dish && /^(?:채소|과일|육류|해산물|유제품|달걀·두부|반찬·김치)$/.test((foodPreset(x, ctx.presets) || {}).category) && normalize(f.name) !== normalize(x) && normalize(f.name) !== normalize(recipeNick(x))) { f = null; p = foodPreset(x, ctx.presets); }
      if (f) return { id: f.id, name: f.name, said: x };
      return (p && (p.dish || ((meal || inPlan) && /^(?:간편식|냉동식품)$/.test(p.category)))) || /^(?:치킨|피자|족발|보쌈|회|초밥|햄버거|라면|국수|우동|냉면|칼국수|짜장면|파스타|토스트|샌드위치|떡국)$/.test(x) ? { id: null, name: x, said: x } : null;
    });
    // 요리가 아니라 재료면('식단에 두부 넣어 줘') 그 재료로 만들 요리를 골라 줘요
    if (names.some(function (x) { return !x; })) return m && m[3] && !day && !meal && knownFood(what, ctx) ? what + ' 식단에 넣어 줘' : null;
    return { intent: 'plan-set', recipeId: names.length === 1 ? names[0].id || null : null, name: names.map(function (x) { return names.length > 1 ? x.said : x.name; }).reduce(function (a, b) { return a + josa(a, '이랑', '랑') + ' ' + b; }), day: day ? voiceDay(day + ' ' + (meal || '저녁') + '은', ctx.today) : 0, meal: meal ? { '아침': 'breakfast', '점심': 'lunch', '저녁': 'dinner' }[meal] : null, text: text };
  }

  function roundSay(text, ctx) {
    text = buyPlain(text, ctx);
    if (text && text.intent) return text;
    // '냉장고에서 우유 가져왔어'는 새로 생긴 게 아니라 꺼낸 거예요
    text = String(text || '').replace(/^(냉장고|냉장실|냉동실|냉동고)에서 (\S.*?) ?(?:가져|갖고|들고|챙겨) ?왔(?:어|다|어요)[.!~\s]*$/, '$1에서 $2 꺼냈어');
    text = String(text || '').replace(/([가-힣]) 통조림/g, '$1통조림');
    // '우유 반 컵 마셨어': 한 통의 반이 아니라 반 컵(100ml)이에요
    text = text.replace(/(^|\s)반 ?(?:컵|잔)(?:만|을|를|정도|쯤)? (?=(?:더 )?(?:마셨|마심|마셔|먹었|먹음|썼|버렸|넣었|부었|쏟았|따랐|따라 ?마셨|남겼다가 버렸))/, '$1100ml ');
    var t = text.trim().replace(/[.!?~\s]+$/, ''), m;
    if (!t || t.length > 50 || !ctx || !ctx.presets) return text;
    var dish = function (n) {
      return (ctx.allRecipes || ctx.recipes || []).some(function (r) { return normalize(r.name) === normalize(n); }) || (ctx.dishes || []).some(function (d) { var c = String(d).split('|'); return c[0] === n || (c[2] || '').split(',').indexOf(n) >= 0; });
    };
    var nameOf = function (w) { var x = w.replace(/(?:은|는|을|를|이|가)$/, ''); return knownFood(w, ctx) ? w : knownFood(x, ctx) ? x : null; };
    // 냉장고에 있는 재료의 적힌 내용이 틀렸다는 말 → 고치는 창을 열어요
    var own = function (w) { var x = w.replace(/(?:은|는|이|가)$/, ''), hit = null; (ctx.items || []).forEach(function (i) { var n = normalize(i.name || i); if (n === normalize(w) || n === normalize(x)) hit = i.name || i; }); return hit; };
    var FIX = '(?:날짜|(?:유통 ?|소비 ?)?기한|개수|갯수|수량|양|값|가격|이름|자리|위치|정보|보관 ?장소)', o;
    if ((m = new RegExp('^(\\S+(?: \\S+)?) ' + FIX + '(?:이|가|을|를|은|는)? ?(?:(?:잘못|틀리게|이상하게) ?(?:적었|적혔|적혀 ?있|썼|넣었|됐|되었|되어 ?있|돼 ?있|나와|나왔|입력했)|틀렸|틀려|틀린 ?(?:것|거) ?같아|안 ?맞아|이상해|달라)(?:어|다|네|네요|어요|는데|요)?$').exec(t)) && (o = own(m[1]))) return o + ' 정보 고칠래';
    if ((m = /^(\S+(?: \S+)?) (?:이름|정보) ?(?:을|를)? ?(?:바꿔|고쳐|수정해)(?: ?(?:줘|주세요|줄래|야겠다|야 ?돼))?$/.exec(t) || /^(\S+(?: \S+)?) (?:고쳐|수정해) ?(?:줘|주세요|줄래|야겠다|야 ?돼)$/.exec(t)) && (o = own(m[1]))) return o + ' 정보 고칠래';
    if ((m = /^(\S+(?: \S+)?) (?:이미 |벌써 )?(?:없는데|다 먹었는데|버렸는데) (?:아직(?:도)? |계속 |왜 )?(?:있다고|남았다고|있는 ?걸로|남은 ?걸로|있다고도) ?(?:나와|나오네|나오지|나온다|떠|뜨네|돼 ?있어|되어 ?있어|해)(?:요)?$/.exec(t)) && (o = own(m[1]))) return o + ' 정보 보여 줘';
    if ((m = /^(\S+?)(?:이|가)? 왜 (?:이렇게 |벌써 )?(?:\S+ ?\S{1,2}(?:야|이야|이에요|예요|지|이지|나 ?있어|나 ?있지|밖에 ?없어)|많아|많지|많네|적어|적지)$/.exec(t)) && knownFood(m[1], ctx)) return m[1] + ' 있어?';
    if ((m = /^(\S+?)(?:이|가) 왜 (?:없어|없지|없네|안 ?보여|안 ?보이지)$/.exec(t)) && knownFood(m[1], ctx)) return m[1] + ' 있어?';
    if ((m = /^(\S+(?: \S+)?) (?:실제로는?|실은|사실은?|진짜는|세어 ?보니까?) (\S+?(?: \S{1,3}?)?)(?:야|이야|이에요|예요|이네|네|더라|이더라)$/.exec(t)) && (o = own(m[1])) && /^(?:\d+|하나|둘|셋|넷|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)/.test(m[2])) return o + ' 지금 ' + m[2] + '야';
    if ((m = /^(\S+(?: \S+)?) (?:어제|오늘|그제|그저께|엊그제|\S+요일(?:에|날)?)(?:에)? (?:산 ?(?:거|게|것)(?:이|가)? ?)?(?:말고|아니고|아니라|아닌데|아니야) (어제|오늘|그제|그저께|\S+요일)(?:에|날)? ?(?:산 ?거(?:야|예요|였어)?|샀어|샀어요)$/.exec(t)) && (o = own(m[1]))) return o + ' ' + m[2] + ' 산 거야';
    if ((m = /^(\S+)(?: 만들기)? (?:(?:하는|끓이는|싸는|부치는|볶는|무치는|조리는|만드는) ?(?:법|방법)|레시피|조리법)(?: ?(?:좀 )?(?:알려|가르쳐|보여) ?(?:줘|주세요))?$/.exec(t))) { if (m[1] === '밥') return '밥 짓는 법'; if (HOW_ALT[m[1]]) return HOW_ALT[m[1]] + ' 만드는 법'; if (!/레시피|조리법/.test(t) && dish(m[1])) return m[1] + ' 만드는 법'; }
    if ((m = /^내일(?:은)? 뭐 ?(?:할 ?거야|할까|하지)$/.exec(t))) return '내일 뭐 해 먹지';
    // 요리를 고르는 말. '계란 빼고 두부로 뭐 해 먹지'의 '빼고'는 냉장고에서 빼라는 말이 아니에요.
    var EAT = '(?:(?:뭐|무엇을?|뭘) ?(?:해 ?|만들어 ?)?(?:먹지|먹을까|먹을까요|먹어|만들지|만들까|하지|할까)|(?:만들 ?수 ?있는|할 ?수 ?있는|해 ?먹을|되는|만들) ?(?:요리|음식|거|것|메뉴|반찬)(?:(?:는|가|이)? ?(?:뭐|추천|알려|있어|있을까).*)?)$', no, yes;
    if ((m = new RegExp('^(.+?) ?(?:말고|빼고|없이|제외하고) (?:(?:다른 ?(?:거|것|걸|재료)(?:로|으로)?|나머지(?:로)?) |(.+?)(?:으로|로|이랑|랑|하고) )' + EAT).exec(t)) && (no = foodList(m[1], ctx)) && (!m[2] || (yes = foodList(m[2], ctx)))) return { intent: 'recommend', names: m[2] ? yes : [], without: no.length === 1 ? no[0] : no, text: text };
    if ((m = new RegExp('^(.+?)(?:으로|로) (.+?) ?(?:말고|빼고|없이|제외하고) ' + EAT).exec(t)) && (yes = foodList(m[1], ctx)) && (no = foodList(m[2], ctx))) return { intent: 'recommend', names: yes, without: no.length === 1 ? no[0] : no, text: text };
    if (/^(?:냉장고에 |집에 |지금 )?있는 ?(?:걸|거|것|재료)(?:으)?로만 (?:해 ?먹을|만들|할|되는|해 ?먹|뭐|요리)/.test(t) || /^(?:장|마트|시장|더) ?(?:을 |에 )?(?:안 ?(?:보고|가고|사고)|보지 ?않고|가지 ?않고) (?:바로 |그냥 |지금 )?(?:해 ?먹을|만들|할|되는|뭐)/.test(t)) return { intent: 'recommend', names: [], ready: true, text: text };
    if (/^(?:채식|비건|베지테리언) ?(?:요리|음식|메뉴|반찬|식단)?(?:으로|로)? ?(?:(?:좀 )?(?:추천|알려|뭐 ?있|보여).*)?$/.test(t) && !/식단/.test(t)) return { intent: 'recommend', names: [], without: ['고기', '해산물'], text: text };
    var PICK = '(?:(?:은|는|이|가|로|으로)? ?(?:(?:좀 |하나 )?(?:추천|골라|알려|보여)(?: ?해)?(?: ?(?:줘|주세요|줄래))?|뭐 ?(?:있어|있지|있을까|하지|해 ?먹지|먹지|먹을까|해 ?줄까|해 ?주지)))?$';
    if (new RegExp('^(?:우리 )?(?:애|애들|아이|아이들|아기|유아|어린이)(?:이|가|들이)? (?:(?:잘 |다 )?(?:좋아하는|좋아할|먹을 ?수 ?있는|먹기 ?좋은|먹는|먹을) ?(?:거|것|만한 ?거|요리|음식|반찬|메뉴)?|반찬|요리)' + PICK).test(t) || new RegExp('^(?:매운|맵|매콤한|얼큰한) ?(?:거|것|건|요리|음식)? ?(?:말고|빼고)(?: ?(?:다른 ?(?:거|요리)|딴 ?거))?' + PICK).test(t)) return '안 매운 요리 추천해 줘';
    if (new RegExp('^(?:해장|속 ?풀)(?:할|하기 ?좋은|에 ?좋은|용|이|국|요리)? ?(?:거|것|만한 ?거|요리|음식|메뉴)?' + PICK).test(t) && !/^해장국/.test(t)) return '국물 요리 추천해 줘';
    if (new RegExp('^(?:다이어트(?:용|에 ?좋은|할 ?때)?|살 ?안 ?찌는|칼로리 ?낮은|저칼로리) ?(?:먹을 ?)?(?:거|것|요리|음식|메뉴|식)?' + PICK).test(t)) return '가벼운 요리 추천해 줘';
    if ((m = new RegExp('^(?:(아침|점심|저녁)(?:에|으로)? )?(?:간단히|간단하게|가볍게|빨리|후딱|금방|대충) (?:먹을|해 ?먹을|만들|때울) ?(?:거|것|만한 ?거|요리|음식)?' + PICK).exec(t))) return '간단한 ' + (m[1] ? m[1] + ' ' : '') + '요리 추천해 줘';
    if (/^(?:좀 ?더 |더 |조금 ?더 )(?:쉬운|간단한|빠른) ?(?:거|것|걸로|요리)(?:는)?(?: ?(?:없어|없나|추천|알려|골라).*)?$/.test(t)) return '간단한 요리 추천해 줘';
    if (/^(?:그냥 )?(?:아무 ?거나|뭐든|알아서) (?:하나 |좀 )?(?:골라|추천해|정해)(?: ?(?:줘|주세요|줄래|봐))?$/.test(t)) return '오늘 뭐 해 먹지';
    if (/^(?:채식|비건) ?(?:으로 )?식단/.test(t)) return '고기랑 해산물 빼고 ' + t.replace(/^(?:채식|비건) ?(?:으로 )?/, '');
    if ((m = /^(?:우리 )?(?:애|애들|아이|아이들|아기|딸|아들|남편|아내|엄마|아빠)(?:이|가)? (?:먹을|마실|줄) (\S.* ?(?:샀어|사 ?왔어|사야 ?(?:해|돼|겠다)))$/.exec(t))) return m[1];
    if ((m = /^(\S+?)(?:은|는|이|가)? (?:얼마나|몇 ?개) ?(?:필요해|필요하지|있어야 ?(?:돼|해))$/.exec(t)) && knownFood(m[1], ctx) && !dish(m[1])) return m[1] + ' 있어?';
    // '우유 냉동실에 넣었어': 냉장고에 있던 우유면 하나 더 넣지 않고 얼린 것으로 적어요. 새로 산 것이면 버튼으로 바꿔요(ask).
    if ((o = /^(?:(?:어제|오늘|아까|방금|그냥) )?(?:남은 )?(\S+?(?:(?:이랑|랑|하고|과|와) \S+?)*)(?:은|는|을|를|도)? (?:다시 )?(?:냉동실|냉동고|냉동칸)에(?:다)? ?(?:다시 )?(?:넣었|넣어 ?(?:놨|뒀|놓았|두었|버렸))(?:어|어요|다|지|음)$/.exec(t))) {
      var fzPut = o[1].split(/(?:이랑|랑|하고|과|와) /), chilled = function (n) { var k = own(n); return k && (ctx.items || []).some(function (i) { return i.name === k && i.location && i.location !== 'freezer'; }); };
      var toBuy = function (n) { return (ctx.shopping || []).some(function (s) { return normalize(shopParts(s).name) === normalize(n); }); };
      if (fzPut.every(function (n) { return chilled(n) && !toBuy(own(n)); })) return { intent: 'freeze', done: true, ask: true, names: fzPut.map(own), text: text };
    }
    // '사과 냉장고에 넣어 뒀어': 이미 있는 사과면 자리를 옮긴 거예요. 장보기 목록에 있으면 새로 산 것으로 봐요.
    if ((m = /^(?:아까 |방금 |어제 |오늘 |남은 |있던 )?(\S+(?: \S+){0,3}?) (?:다시 |그냥 |다 )?(냉장고|냉장실|김치 ?냉장고)(?:에|에다|에다가|로)? (?:다시 |그냥 |다 )?(?:넣어|집어넣어|보관해) ?(?:뒀|놨|두었|놓았)(?:어|다|어요|지|음)$/.exec(t))) {
      var put = m[1].replace(/(\S)(?:은|는|을|를|도)$/, function (all, c) { return own(m[1]) && normalize(own(m[1])) === normalize(m[1]) ? all : c; }).split(/(?:이랑|랑|하고|과|와) |, ?/), inList = function (n) { return (ctx.shopping || []).some(function (s) { return normalize(shopParts(s).name) === normalize(n); }); };
      if (put.every(function (n) { return own(n) && !inList(n); })) return { intent: 'move', names: put.map(own), missing: [], to: 'fridge', thaw: false, text: text };
    }
    // '어제 장 보고 왔어'의 '장 보고'는 재료가 아니에요
    if ((m = /^(?:어제|그제|그저께|엊그제|지난 ?주(?:에|말에)?|주말에|오늘|아까|방금|\S요일에) ((?:장|마트|시장) ?(?:을 |에 )?(?:보고|봐|갔다|다녀) ?(?:왔어|왔다|왔어요|옴)|장 ?봤(?:어|다|어요))$/.exec(t)) && !(/^(?:오늘|아까|방금)/.test(t) && /봤/.test(t))) return '장 보고 왔어';
    // 요리에 넣는 말: '카레에 감자 두 개 넣었어'의 '카레에'는 재료가 아니에요
    var POT = '(?:카레|라면|국|찌개|탕|전골|볶음|조림|찜|밥|국수|우동|떡볶이|파스타|스파게티|샐러드|스프|수프|죽|김밥|덮밥|커피|라떼|시리얼|빵|반죽|요리|음식)$', NUM = '(?: ((?:[0-9]+|한|두|세|네|다섯|여섯|반|조금|약간|하나|둘|셋|넷)(?: ?(?:개|모|컵|쪽|장|줌|스푼|숟갈|통|봉지|봉|캔|단|알|톨|토막|마리|g|그램|ml))?))?';
    var pot = function (w) { return dish(w) || new RegExp(POT).test(w); };
    if ((m = new RegExp('^(?:오늘 |어제 |아까 |방금 )?(\\S+?)(?:에|에다|에다가) (\\S+?)(?:을|를|도)?' + NUM + ' (?:더 )?(?:넣었어|넣었다|넣었어요|풀었어|풀어 ?넣었어|부었어|부어 ?넣었어|섞었어|올렸어|뿌렸어|곁들였어)$').exec(t)) && pot(m[1]) && knownFood(m[2], ctx)) return m[3] ? m[2] + ' ' + m[3] + ' 썼어' : '찌개에 ' + m[2] + ' 넣었어';
    if ((m = new RegExp('^(\\S+?)(?:에|에다|에다가) (\\S+?)(?:을|를|도)?' + NUM + ' (?:더 )?(?:넣어(?: ?(?:줘|주세요|야지|야겠다|볼까|볼래))?|넣자|넣을래|넣을 ?(?:거야|게|게요))$').exec(t)) && pot(m[1]) && knownFood(m[2], ctx)) return dish(m[1]) ? m[1] + '에 ' + m[2] + ' 넣어도 돼' : m[2] + '로 뭐 해 먹지';
    if ((m = new RegExp('^(\\S+?)' + NUM + ' (?:부었어|풀었어)$').exec(t)) && knownFood(m[1], ctx)) return m[1] + (m[2] ? ' ' + m[2] : ' 조금') + ' 썼어';
    if ((m = /^(\S+?)(?:을|를)? 넣고 (\S+?)(?:을|를)? ?(?:끓이자|끓일까|끓일래|해 ?먹자|해 ?먹을까|해 ?먹을래|만들자|만들까|만들래|하자|할까|할래)$/.exec(t)) && !dish(m[2]) && pot(m[2]) && knownFood(m[1], ctx)) return m[1] + '로 뭐 해 먹지';
    if ((m = /^(?:(\S+?)(?:에|에다) (?:넣을|쓸|넣어 ?먹을)|(\S+?)(?:용|용으로)|(\S+) (?:만들|끓일|할|해 ?먹을)|(국거리)(?:용|로)?) (\S.* ?(?:샀어|샀다|샀어요|사 ?왔어|사 ?왔어요))$/.exec(t)) && (m[4] || (m[1] && pot(m[1])) || (m[3] && pot(m[3])) || (m[2] && (pot(m[2]) || /^(?:국|찌개|탕|구이|볶음|조림|불고기|수육|샐러드|이유식|아침|점심|저녁|도시락|간식|안주|반찬)$/.test(m[2])))) && knownFood(m[5].replace(/ .*$/, '').replace(/(?:을|를|이랑|랑|하고)$/, ''), ctx)) return m[5];
    // 요리 하나를 두고 묻는 말
    if ((m = /^(.+?) (?:([0-9]+|한|두|세|네|다섯|여섯) ?인분 )?재료(?:는|가)? ?(?:얼마나|얼만큼|얼마큼|몇 ?개나) ?(?:필요해|필요하지|있어야 ?(?:돼|해)|들어|들어가|넣어|넣어야 ?(?:돼|해))$/.exec(t)) && dish(m[1])) return m[1] + (m[2] ? ' ' + m[2] + '인분' : '') + ' 재료 알려 줘';
    if ((m = /^(\S+?)(?:에|에는)? (\S+?)(?:은|는|을|를)? (?:얼마나|얼만큼|얼마큼|몇 ?(?:스푼|숟갈|숟가락|큰술|컵|개|그램)) ?(?:넣어|넣지|넣어야 ?(?:돼|해)|들어가|들어가지|필요해)$/.exec(t)) && dish(m[1]) && !/^재료/.test(m[2])) return m[1] + ' 재료 알려 줘';
    if ((m = /^(둘|셋|넷|다섯|여섯|두 ?명|세 ?명|네 ?명|다섯 ?명|여섯 ?명|[2-9] ?명)(?:이|이서|서)? ?(?:먹을|먹게) (\S+?)(?:을|를)? ?(?:하려고 ?(?:해|하는데)|할 ?거야|할래|만들 ?거야|만들래|해 ?먹을래|만드는 ?법|레시피)?$/.exec(t)) && dish(m[2])) return m[2] + ' ' + ({ 둘: 2, 셋: 3, 넷: 4, 다: 5, 여: 6, 두: 2, 세: 3, 네: 4 }[m[1].charAt(0)] || m[1].charAt(0)) + '인분 만드는 법';
    if ((m = /^(\S+)(?:을|를)? ?(?:해 ?|만들어 ?)?먹은 ?지 ?(?:꽤 |좀 |너무 |한참 )?(?:오래 ?(?:됐|되었)\S*|얼마나 ?(?:됐|되었)\S*|한참 ?(?:됐|되었)\S*)$/.exec(t)) && dish(m[1])) return m[1] + ' 언제 해 먹었지';
    if ((m = /^(\S+) 재료(?: ?중에)?(?:에서)? ?(?:없는|부족한|모자란|빠진) ?(?:거|것|건|재료)(?:만|를|을)? ?(?:다 )?(?:장보기에 |목록에 )?(담아|사야|추가해|적어)(.*)$/.exec(t)) && dish(m[1])) return m[1] + ' 재료 담아 줘';
    if (/^(?:방금|아까|지금) ?(?:거|건|것|말한 ?거) ?잘못 ?(?:말했|넣었|눌렀|했)(?:어|네|다|어요)$/.test(t)) return '방금 거 취소';
    var set = function (day, meal, n) { return day + ' ' + (meal || '저녁') + ' ' + n + josa(n, '으로', '로') + ' 해 줘'; };
    var DAY = '(내일|모레|글피|(?:이번 ?주 |다음 ?주 )?[월화수목금토일]요일)', MEAL = '(?:(아침|점심|저녁)(?:에는|에|은|으로)? )?', GUEST = '(?:\\S+ (?:와서|오셔서|오니까|온다고 해서|오는데) )?';
    if ((m = new RegExp('^' + GUEST + DAY + '(?:에는|에|은)? ' + GUEST + MEAL + '(\\S+(?: \\S+)?) (?:할|해 ?먹을|끓일|끓여 ?먹을|만들|만들어 ?먹을|구울|볶을) ?(?:거야|거예요|거다|건데|예정이야|생각이야|계획이야)$').exec(t)) && dish(m[3])) return set(m[1], m[2], m[3]);
    if ((m = /^(오늘|내일|모레|글피) (아침|점심|저녁)(?:은|는)? (\S+?)(?:이야|야|이에요|예요|입니다|이다)$/.exec(t)) && (dish(m[3]) || nameOf(m[3]) || /(?:카레|면|국|밥|탕|찌개|전골|볶음|구이|찜)$/.test(m[3]))) return set(m[1], m[2], m[3]);
    if (!ctx.dish && (/^(?:.*(?:마트|시장|장(?:을)? ?보러)\S* (?:.* )?)?(?:뭐|뭘|무엇을) ?(?:사지|살까|사면 ?(?:되지|돼|되나)|사야 ?(?:하지|되지|돼|되나))$/.test(t) || /^(?:지금 )?(?:마트|시장)(?:에)? ?(?:가는 ?(?:중|길)|가고 ?있)(?:이야|이에요|어|어요)$/.test(t))) return '장볼 거 알려 줘';
    if ((m = /^(?:저번에|지난번에|전에|요전에) 산 (\S+(?: \S+)?) 언제 ?(?:샀지|샀어|샀더라|산 거지|산 거야)$/.exec(t))) return m[1] + ' 언제 샀지';
    if ((m = /^(\S+(?: \S+)??) ?(?:해동해야|녹여야) ?(?:겠다|겠어|겠네|지|하는데|돼)$/.exec(t)) && (m = nameOf(m[1]))) return m + ' 해동하는 법';
    if ((m = /^(\S+(?: \S+)??) (?:너무 ?많(?:아|네|다|은데)|(?:너무 )?많이 ?남(?:았어|았네|았다|았는데))(?: (?:어떡하지|어쩌지|어떻게 하지|어떡해|뭐 하지))?$/.exec(t)) && (m = nameOf(m[1]))) return m + josa(m, '으로', '로') + ' 뭐 해 먹지';
    if (/(?:먹을|해 ?먹을|할) ?(?:건데|거라|거니까) (?:간단한|간단하게 먹을|쉬운) ?(?:거|것|걸로)$/.test(t)) return '간단한 거 뭐 있어';
    if (/^(?:이거|이 ?앱|앱) (?:어떻게|어떡해) ?(?:쓰는|사용하는|하는) ?(?:거야|건가요|거예요|거지|거더라|건데)$/.test(t)) return '뭐라고 말하면 돼';
    var PUT = '(?:(?:다시 )?(?:통|냉장고|냉장실|밀폐 ?용기|용기|그릇|봉지)에 ?)?(?:다시 )?(?:넣었|넣어 ?(?:놨|뒀|놓았|두었)|뒀|놨)', DONE = '(?:어|어요|다|지|음)$';
    // 남긴 것·나눠 준 것은 새로 산 게 아니에요
    if ((m = new RegExp('^(\\S+(?: \\S+)??) 반 ?(모|개|통|팩|봉지|병|포기)?(?:은|만)? (?:남겼|남겨 ?(?:놨|뒀|놓았|두었)|남겨서 ' + PUT + ')' + DONE).exec(t)) && nameOf(m[1])) return nameOf(m[1]) + ' 반 ' + (m[2] ? m[2] + ' ' : '') + '남았어';
    if ((m = new RegExp('^(\\S+(?: \\S+)??) (?:먹다가?|쓰다가?|마시다가?) 남은 ?(?:거|것|걸)(?:를|을)? ' + PUT + DONE).exec(t)) && nameOf(m[1])) return '먹다 남은 ' + nameOf(m[1]) + ' 넣어 놨어';
    if ((m = new RegExp('^(\\S+)((?: (?:반|[0-9]+ ?\\S+|(?:한|두|세|네|다섯|여섯) ?\\S+))?)( \\S+(?:에|에게|한테|이랑|랑|하고))? (나눠 ?줬|나눠 ?드렸|나눴)' + DONE).exec(t)) && nameOf(m[1]) && !/(?:이랑|랑|하고)$/.test(m[1])) {
      if (/반/.test(m[2])) return nameOf(m[1]) + m[2] + ' 줬어';
      if (m[3] || m[4] === '나눴') return nameOf(m[1]) + m[2] + ' 나눠 줬어';
    }
    if ((m = new RegExp('^(\\S+?)(?:이랑|랑|하고|와|과) ?(\\S+?)(?:을|를)?(?: \\S+(?:에|에게|한테))? (?:나눠 ?줬|나눠 ?드렸)' + DONE).exec(t)) && nameOf(m[1]) && nameOf(m[2])) return { intent: 'eat', gave: true, names: [nameOf(m[1]), nameOf(m[2])], text: text };
    if ((m = /^(\S+(?: \S+)??) (?:베란다|다용도실|창고|팬트리|찬장|싱크대|선반|뒷베란다)(?:으)?로 (옮겼|옮겨 ?(?:놨|뒀)|옮겨)(어|어요|다)?(?: 줘)?$/.exec(t)) && nameOf(m[1])) return nameOf(m[1]) + ' 실온으로 옮겼어';
    if ((m = /^(\S+(?: \S+)??) (?:유통 ?기한|소비 ?기한|기한|날짜)(?:이|가|은|는)? (어제|그저께|[0-9]+월 [0-9]+일)(?:까지)?(?:야|이야|이에요|예요|였어|이었어|였네|이네|네)$/.exec(t)) && nameOf(m[1])) {
      var past = m[2] === '어제' ? -1 : m[2] === '그저께' ? -2 : 0, iso = past ? addDays(ctx.today, past) : '';
      return nameOf(m[1]) + ' 기한 ' + (iso ? Number(iso.slice(5, 7)) + '월 ' + Number(iso.slice(8)) + '일' : m[2]) + '로 바꿔';
    }
    if ((m = /^(\S+) (?:한|두|큰) ?(?:냄비|솥|들통|통|대접) (?:가득 )?(끓였|만들었|했)(어|어요|다|지)$/.exec(t)) && (dish(m[1]) || nameOf(m[1]))) return m[1] + ' ' + m[2] + m[3];
    if ((m = new RegExp('^(\\S+) (?:냉동실에 )?(?:소분|손질)해서 (?:냉동했|얼렸|(?:냉동실에 )?넣었|넣어 ?(?:놨|뒀))' + DONE).exec(t)) && /냉동|얼렸/.test(t) && (nameOf(m[1]) || /^(?:소|돼지|닭)?고기$|^생선$|^해물$/.test(m[1]))) return (nameOf(m[1]) || m[1]) + ' 냉동했어';
    if ((m = new RegExp('^(\\S+) (부쳐|지져|튀겨)서 ' + PUT + DONE).exec(t)) && nameOf(m[1])) return nameOf(m[1]) + ' ' + m[2] + ' 놨어';
    // 손질한 말은 이름이 아니에요: '양배추 채 썰어서 넣어 놨어' → 양배추
    var PREP = '(?:(?:채|잘게|깨끗이|깨끗하게|송송|얇게) )?(?:썰어서|다져서|씻어서|다듬어서|손질해서|잘라서|깎아서|까서|소분해서|데쳐서|갈아서)', BOX = '(?: (?:통|밀폐 ?용기|용기|그릇|지퍼백|봉지|락앤락)에(?: 담아(?:서)?)?)?';
    if ((m = new RegExp('^(\\S+(?: \\S+)??) ' + PREP + BOX + '( (?:냉장고|냉장실|냉동실|김치냉장고)에)? ?((?:다 )?(?:넣었|넣어 ?(?:놨|뒀|놓았|두었))(?:어|어요|다|지|음))$').exec(t)) && nameOf(m[1])) {
      var got = nameOf(m[1]), owned = (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(got); });
      // 이미 냉장고에 있는 재료를 손질한 것이면 하나 더 넣지 않아요
      if (owned && /냉장|김치/.test(m[2] || '')) return text; // 자리를 말했으면 옮긴 것으로 봐요
      if (owned) return got + (/냉동실/.test(m[2] || '') ? ' 얼렸어' : ' 손질했어');
      return got + (m[2] || ' 냉장고에') + ' ' + m[3];
    }
    if ((m = /^(\S+) (?:소분|손질)해서 (냉동했(?:어|어요|다|지))$/.exec(t)) && nameOf(m[1])) return nameOf(m[1]) + ' ' + m[2];
    return text;
  }

  function lapseSay(text, ctx) {
    var t = String(text || '').trim().replace(/[.!~\s]+$/, ''), m;
    if (!t || t.length > 40 || !ctx || !ctx.presets) return text;
    if (/^(?:내가 |우리 )?(?:(?:마지막으로|최근에|요즘) )?(?:언제 (?:마지막으로 )?장(?:을)? ?(?:봤|보)(?:지|더라|어|어요|나|니|었지)|장(?:을)? ?(?:본|봤던) ?(?:게|거|날|날이|건) ?(?:이|은)? ?언제(?:야|지|였지|였더라|예요|더라)?|장(?:을)? 언제 봤(?:지|더라|어|어요|나))\??$/.test(t)) return { intent: 'last-shop', text: text };
    var nameOf = function (w) { var x = w.replace(/(?:은|는|을|를|이|가)$/, ''); return knownFood(w, ctx) ? w : knownFood(x, ctx) ? x : null; };
    var has = function (n) { return (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(n); }); };
    var N = '^(\\S+(?: \\S+)??) ', END = '(?:어|네|다|지|어요|네요|음)$', n;
    if ((m = new RegExp(N + '(?:(?:주문|배송|배달|예약|결제|구매)(?:한 ?(?:거|것|걸))?(?:을|를|이|가)? ?취소 ?(?:했|됐|되었)|시킨 ?(?:거|것|걸)(?:를|을)? ?취소 ?(?:했|됐))' + END).exec(t)) && (n = nameOf(m[1]))) return { intent: 'order-cancel', names: [n], text: text };
    var LOST = '(?:깜빡 ?(?:했|잊었)|까먹었|잊어 ?버렸|잊었|깜박 ?했)' + END;
    if ((m = new RegExp(N + '(?:앱에 |냉장고에 )?(?:넣는|적는|등록하는|추가하는|기록하는) ?(?:거|것|걸|것을)(?:를|을)? ?' + LOST).exec(t)) && (n = nameOf(m[1]))) return has(n) ? n + ' 있나?' : { intent: 'forgot-put', names: [n], text: text };
    if ((m = new RegExp(N + '(?:사 ?오는|사는) ?(?:거|것|걸|것을)(?:를|을)? ?' + LOST).exec(t)) && (n = nameOf(m[1]))) return n + ' 사야 돼';
    if ((m = new RegExp(N + '살 ?뻔 ?했' + END).exec(t)) && (n = nameOf(m[1]))) return n + ' 안 샀어';
    if ((m = new RegExp(N + '(?:넣으려다|넣으려다가|넣을까 하다가?|꺼내려다가?) ?(?:말았|안 ?넣었|안 ?꺼냈|그만뒀|관뒀)' + END).exec(t)) && (n = nameOf(m[1]))) return n + ' 있나?';
    if ((m = new RegExp(N + '(?:집에서 |내가 )?직접 (?:만들었|만들어 ?(?:놨|뒀|왔)|담갔|담궜)' + END).exec(t)) && (n = nameOf(m[1])) &&
      !(ctx.allRecipes || ctx.recipes || []).some(function (x) { return normalize(x.name) === normalize(n); })) return n + ' 넣어 줘';
    return text;
  }

  /**
   * 먹은·버린 기록을 고치는 말: '우유 버린 게 아니라 먹은 거야', '우유 버린 기록 지워 줘', '김치찌개 해 먹은 거 취소해 줘'.
   * 지금 냉장고에 있는 재료를 버리거나 먹은 것으로 들으면 안 돼요.
   */
  function logSay(text, ctx) {
    var t = String(text || '').trim().replace(/[.!~?\s]+$/, ''), m, at = null;
    if (!t || t.length > 45 || !ctx || !ctx.presets || !/기록|아니|다고|(?:걸|거|것으)로|날짜|취소|안 ?해 ?먹/.test(t)) return null;
    if ((m = /^(오늘|방금|아까|어제|그저께|그제) (.+)$/.exec(t))) { at = ctx.today ? addDays(ctx.today, { '어제': -1, '그저께': -2, '그제': -2 }[m[1]] || 0) : null; t = m[2]; }
    var known = function (w) {
      return [w, w.replace(/(?:은|는|이|가|을|를)$/, ''), w.replace(/ /g, '')].filter(function (x) {
        return x && (ctx.presets.some(function (p) { return p.name === x || (p.aliases || []).indexOf(x) >= 0; }) || (ctx.more && moreFood(x, ctx.more, true)) ||
          (ctx.items || []).concat(ctx.allRecipes || ctx.recipes || []).some(function (it) { return normalize(it.name) === normalize(x); }));
      })[0];
    };
    var act = function (w) { return /버/.test(w || '') ? 'wasted' : /먹|마/.test(w || '') ? 'consumed' : null; };
    var out = function (name, from, to) { var n = known(name); return n ? { intent: 'log-fix', names: [n], from: from, to: to, at: at, text: text } : null; };
    var N = '^(\\S+(?: \\S+)??) ', DID = '(버린|버렸|먹은|먹었|마신|마셨)', POL = '(?: ?(?:줘|줘요|주세요|줄래|봐|요))?$', PUT = '(?:바꿔|고쳐|수정해|정정해|변경해)';
    if ((m = new RegExp(N + '(?:다 )?' + DID + ' ?(?:게|거|것이|건|걸|것은) ?(?:아니라|아니고|아니야|아니에요|아냐) ?(?:사실 |그냥 )?(?:다 )?' + DID + '(?: ?거야| ?거예요| ?거였어| ?건데|어|어요|음)?$').exec(t)) && act(m[2]) !== act(m[3])) return out(m[1], act(m[2]), act(m[3]));
    if ((m = new RegExp(N + '(?:다 )?(버렸|먹었|마셨)다고 (?:했는데|적었는데|했지만|말했는데) ?(?:사실은? |그냥 )?(?:다 )?' + DID + '(?: ?거야| ?거예요| ?거였어|어|어요|음)?$').exec(t)) && act(m[2]) !== act(m[3])) return out(m[1], act(m[2]), act(m[3]));
    if ((m = new RegExp(N + '(?:(?:다 )?' + DID + ' ?(?:거|것|걸|기록)(?:를|을)? )?(?:다 )?(버린|버림|먹은|먹음|마신) ?(?:걸로|거로|것으로|으로) ?' + PUT + POL).exec(t))) return out(m[1], act(m[3]) === 'wasted' ? 'consumed' : 'wasted', act(m[3]));
    if ((m = new RegExp(N + '(?:해 ?먹은|만들어 ?먹은|요리한|만든) ?(?:기록|거|것|걸)(?:를|을|은)? ?(?:좀 )?(?:지워|삭제해|빼|취소해|없애)' + POL).exec(t))) return out(m[1], 'cooked', 'none');
    if ((m = new RegExp(N + '(?:(?:다 )?(버린|버림|먹은|먹음|마신) )?기록(?:을|은|를)? ?(?:좀 )?(?:지워|삭제해|빼|취소해|없애)' + POL).exec(t))) return out(m[1], act(m[2]), 'none');
    if ((m = new RegExp(N + '(?:(?:다 )?(버린|버림|먹은|먹음|마신) )?(?:기록|날짜)(?:을|은|를)? ?(?:좀 )?' + PUT + POL).exec(t)) && (m[2] || /기록/.test(t))) return out(m[1], act(m[2]), 'open');
    return null;
  }

  /**
   * 재료 둘을 함께 말한 것: 하나일 때 알아듣는 말이면 둘일 때도 되게 해요. '사과랑 감자 데웠어' → 둘 다 먹었는지 한 번에 묻기
   * '얼마 없어'는 돈이 아니라 재료가 조금 남았다는 말. 시킬 말의 목록이거나 null.
   */
  function pairSay(text, ctx) {
    if (!ctx || !ctx.presets || text.length > 40 || /[?？]/.test(text)) return null;
    var t = text.trim().replace(/[.!~]+$/, '').replace(/요$/, '').replace(/\s+/g, ' '), m;
    var kin = /^(\S+?)(이|가|은|는|도)? (?:이제 |거의 )?얼마 ?없어$/.exec(t) || /^(\S+(?:이랑|랑|하고) \S+?)(이|가|은|는|도)? (?:이제 |거의 )?얼마 ?없어$/.exec(t);
    if (kin && kin[1].split(/(?:이랑|랑|하고) /).every(function (x) { return ownsFood(x, ctx); })) return [kin[1] + ' 얼마 안 남았어'];
    if (!(m = /^(\S+?)(?:이랑|랑|하고) (\S+?)(?:을|를|은|는|이|가|도)? (?:둘 ?다 |모두 )?(\S.*)$/.exec(t))) return null;
    var a = m[1], b = m[2], v = m[3];
    var KNOWN = /^(?:다 )?(?:시들었어|시들해졌어|시들시들해|말랐어|물렀어|물러졌어|물렁해졌어|물컹해졌어|쭈글쭈글해졌어|(?:환불|반품)(?:했어|받았어|해 ?버렸어)|데웠어|데워 ?(?:놨|뒀)어|태웠어|태워 ?먹었어|떨어뜨렸어|떨어트렸어|썰었어|썰어 ?(?:놨|뒀)어|다졌어|다져 ?(?:놨|뒀)어|씻었어|씻어 ?(?:놨|뒀)어|숨겨 ?(?:놨|뒀)어|깎았어|녹였어|해동했어|뜯었어|열었어|하나씩 남았어|곰팡이 ?(?:폈어|났어|피었어|슬었어))$/;
    if (!KNOWN.test(v)) return null;
    // '두부를'처럼 토씨가 떨어지지 않은 이름('오이'의 '이')은 원래 낱말로
    var word = t.slice(t.indexOf(' ') + 1).split(' ')[0];
    if (ownsFood(word, ctx) && (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(word); })) b = word;
    if (!ownsFood(a, ctx) || !ownsFood(b, ctx)) return null;
    var ask = function (intent, one) { var c = { intent: intent, names: [a, b], text: text }; if (one) { c.amount = 1; } return [{ intent: 'confirm', cmd: c, text: text }]; };
    if (/시들|말랐|물[렀러렁컹]|쭈글/.test(v)) return [{ intent: 'item-ask', names: [a, b], ask: 'tired', text: text }];
    if (/환불|반품/.test(v)) return [{ intent: 'item-remove', names: [a, b], text: text }];
    if (/데/.test(v)) return ask('eat');
    if (/떨어/.test(v)) return ask('waste', true);
    if (/곰팡이/.test(v)) return ask('waste');
    if (/썰|다[졌져]|씻|숨겨/.test(v)) return [{ intent: 'keep-as-is', names: [a, b], text: text }];
    v = v.replace(/^하나씩/, '하나').replace(/^다 /, '');
    return [a + ' ' + v, b + ' ' + v];
  }

  /**
   * 먹거나 버리고 '남은 것'을 말하면 다 없애지 않아요: '두부 반 모 먹고 남은 건 냉동실에 넣었어' → 반 모 먹었어 + 냉동했어.
   * 집에 있는 재료일 때만. 늘 쓰는 말의 목록이거나 null.
   */
  function restSay(text, ctx) {
    if (!ctx || !ctx.presets || typeof text !== 'string' || text.length > 45 || /[?？]/.test(text)) return null;
    var t = text.trim().replace(/[.!~]+$/, '').replace(/요$/, '').replace(/\s+/g, ' '), m, w, k;
    var DID = '((?:(?:다|좀|조금|반쯤|몇 ?개|일부만?|상한 ?(?:데|데만|것만|거만|부분만?)|썰어|구워|볶아|삶아|끓여|부쳐|무쳐|찌개에|국에|요리에) ?)*(?:먹고|먹다가?|쓰고|쓰다가?|마시고|마시다가?|넣고|요리하고|버리고))';
    // '감자랑 우유 바꿔 왔어' → 하나씩
    if ((m = /^(\S+?)(?:이랑|랑|하고) (\S+?)(?:을|를)? ((?:.* )?(?:바꿔 ?왔|교환했|교환해 ?왔)어)$/.exec(t)) && ownsFood(m[1], ctx) && ownsFood(m[2], ctx)) return [m[1] + ' ' + m[3], m[2] + ' ' + m[3]];
    // '먹고 남은 두부 냉장고에 넣었어' → '두부 먹고 남은 건 …'
    if ((m = new RegExp('^(?:(\\S+) )?(' + DID.slice(1, -1) + '|끓이고|만들고|하고) 남은 (\\S+?)(?:은|는|을|를)? (.+)$').exec(t)) && !/^(?:것?|거|건|게)$/.test(m[3]) && ownsFood(m[3], ctx) && !(m[1] && ownsFood(m[1], ctx))) t = m[3] + ' 먹고 남은 건 ' + m[4];
    else if (m && !m[1] && !/^(?:것?|거|건|게)$/.test(m[3]) && !ownsFood(m[3], ctx) && /(?:넣었어|넣어 ?(?:놨어|뒀어)|담아 ?(?:놨어|뒀어)|얼렸어)$/.test(m[4])) return ['남은 ' + m[3] + ' ' + m[4]];
    m = new RegExp('^(\\S+)(?: ((?:[0-9.]+|한|두|세|네|다섯|여섯|반) ?(?:개|팩|모|병|봉지|봉|캔|통|장|줄|단|마리|알|판|쪽|조각|컵|잔)))? ' + DID + ' (.+)$').exec(t);
    if (!m) return null;
    w = ownsFood(m[1], ctx) ? m[1] : m[1].replace(/(?:은|는|을|를)$/, '');
    if (!ownsFood(w, ctx)) return null;
    var did = /버리고$/.test(m[3]) ? '버렸어' : '먹었어', amt = m[2] ? m[2] + ' ' : '조금 ', tail = m[4];
    if (/^(?:남은 ?(?:건|거|것|것은|게)|나머지(?:는|가)?) (?:하나도 |아무것도 )?없(?:어|네)$/.test(tail)) return [w + ' 다 ' + did];
    // 몇 개 남았는지 말했으면 그만큼으로
    if ((k = /^(?:(?:남은 ?(?:건|거|게|것은|양은)|나머지는?) )?((?:딱 )?(?:하나|둘|셋|넷|반|(?:[0-9.]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|반) ?(?:개|팩|모|병|봉지|봉|캔|통|장|줄|단|마리|알|판|쪽|조각))) ?(?:야|이야|남았어|남아 ?있어|있어|남겨 ?(?:놨어|뒀어))$/.exec(tail))) return [w + ' ' + k[1].replace(/^딱 /, '') + ' 남았어'];
    if (/^(?:조금|좀|약간|쪼금|거의 안) (?:남았어|남아 ?있어)$/.test(tail)) return [w + ' 조금 남았어'];
    if (/^(?:(?:조금|좀|약간|반쯤) )?(?:남았어|남겼어|남겨 ?(?:놨어|뒀어)|남아 ?있어)$/.test(tail)) return [w + ' ' + amt + did];
    if ((k = /^(?:남은 ?(?:건|거|것|것은|걸|게)|나머지(?:는|를)?) (?:(?:다시|도로|잘|바로|다) )?(.+)$/.exec(tail))) {
      var v = k[1], ice = /^(?:냉동실에 ?(?:다시 )?(?:넣었어|넣어 ?(?:놨어|뒀어)|보관했어|있어)|(?:얼렸어|얼려 ?(?:놨어|뒀어))|냉동(?:했어|해 ?(?:놨어|뒀어)))$/.test(v);
      if (/^있어$/.test(v)) return null; // '우유 먹고 남은 거 있어'는 묻는 말
      if (ice) return m[2] ? [w + ' ' + amt + did, w + ' 냉동했어'] : [w + ' 냉동했어']; // 얼마나 썼는지 모르면 줄이지 않아요
      if (/^(?:(?:냉장고에|냉장실에|통에|그릇에|지퍼백에|랩에|김치통에|밀폐 ?용기에|접시에) ?)?(?:다시 |잘 )?(?:넣었어|넣어 ?(?:놨어|뒀어)|담았어|담아 ?(?:놨어|뒀어)|보관했어|보관해 ?(?:놨어|뒀어)|싸 ?(?:놨어|뒀어)|뒀어|놔뒀어|있어)$/.test(v)) return [w + ' ' + amt + did];
    }
    return null;
  }

  /**
   * '우유 상해서 바꿔 왔어'·'사과 두 개 교환했어': 같은 것을 새것으로 바꿔 온 말. 양은 그대로고 기한만 새로 잡아요.
   * '두유 돌려줬어'는 집에 없는 재료라면 새로 산 게 아니라 돌려준 것이에요. 상관없는 말이면 null
   */
  function swapSay(w, rest, own, isFood, text) {
    if (/^(?:가게에|마트에|도로 |다시 )?돌려 ?줬어$/.test(rest) && isFood(w) && !own()) return w + ' 환불했어';
    var m = /^(?:(?:상해서|썩어서|상했길래|상한 (?:거|것|게) ?(?:라|라서|있어서)|기한(?:이)? ?지나서|기한 지난 거라|깨져서|터져서|불량이라|불량이라서|곰팡이 ?(?:펴서|나서|피어서)|(?:마트|가게|시장|편의점|매장)(?:에서|에|에 가서|가서)|오늘|방금|아까) )*((?:[0-9.]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(?:개|팩|모|병|봉지|봉|캔|통|단|송이|마리|근|포기|망|판|알|장|갑|묶음|박스)|하나|둘|셋|넷)?(?:만|를|을)? ?(?:(?:상해서|썩어서|깨져서|(?:마트|가게|매장)에서) )?(?:(?:새|다른|같은|멀쩡한|싱싱한) ?(?:걸로|거로|것으로|걸|거) )?(?:바꿔 ?왔어|바꿨어|바꿔 ?(?:받았어|갖고 ?왔어|가지고 ?왔어)|바꿔 ?줬어|교환했어|교환해 ?왔어|교환 ?받았어|교환해 ?줬어)$/.exec(rest);
    if (!m || !own()) return null;
    if (/줬어$/.test(rest) && !/(?:마트|가게|시장|편의점|매장)에서/.test(rest)) return null; // 누구에게 준 것인지 모르는 말
    var k = m[1] && /^([0-9.]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|하나|둘|셋|넷)/.exec(m[1]);
    return { intent: 'swapped', names: [w], count: k ? Number(k[1]) || KO_NUM[k[1]] || { '하나': 1, '둘': 2, '셋': 3, '넷': 4 }[k[1]] || null : null, text: text };
  }
  /** 바꿔 온 만큼 새것으로: 전부면 그 줄의 기한만, 일부면 나머지는 두고 새 줄 하나. days가 null이면 기한을 비워요. */
  function swapLot(item, count, days, today, id) {
    var fresh = { expiresAt: days === null ? '' : addDays(today, days), openedAt: '', boughtAt: today }, qty = Number(item.qty) || 0;
    if (!count || count >= qty) return [Object.assign({}, item, fresh)];
    var one = Object.assign({}, item, fresh, { id: id, qty: count });
    delete one.from;
    return [Object.assign({}, item, { qty: Math.round((qty - count) * 100) / 100 }), one];
  }

  /**
   * 집에서 흔히 쓰는데 못 알아듣던 말: 나눠 주기, 데우기, 깨뜨리기, 까기, 손님상, 써는 법.
   * → 늘 쓰는 말(글자)이나 할 일({ intent }), 아니면 null. 집에 있는 재료일 때만 고쳐요(써는 법은 빼고).
   */
  // 부엌에서 자주 사지만 먹지 않는 것(국자를 감자로, 닭장을 닭죽으로 알아듣지 않게)
  var KITCHEN_WARE = /(?:^|\s)(?:국자|뒤집개|주걱|집게|행주|앞치마|쟁반|양초|케이크 초|생일 ?초|담배|라이터|성냥|보온병|물병|생수통|물통|반찬 ?용기|밥그릇|국그릇|커피 ?잔|머그 ?잔|유리 ?잔|과도|닭장|(?:냄비 )?받침대?|영화표|상품권|기프티콘|트리|(?:사과|배|감|귤|레몬|복숭아|매실|대추|블루베리|올리브|커피) ?나무)$/;
  /** 산 것이 물건이나 선물인지('국자'·'커피 머신'·'엄마 선물'). 재료를 같이 말한 것('사과랑 국자')은 아니에요 */
  function wareName(w, ctx) {
    if (!w || w.length > 16 || /[,]|(?:이랑|랑|하고|와|과) /.test(w) || ctx.presets.some(function (p) { return presetKeys(p).indexOf(normalize(w)) >= 0; }) || (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(w); }) || moreFood(w, ctx.presets.more || [], true)) return false;
    var first = w.split(' ')[0], foodFirst = first !== w && (!!foodPreset(first, ctx.presets) || /^(?:과일|고기|한우|한돈|음식|간식|먹거리|건어물|떡|빵)$/.test(first));
    if (/(?:^|\s|[가-힣]날|생일)선물$/.test(w)) return !foodFirst && first !== w;
    return isGoods(w, ctx.presets) || (KITCHEN_WARE.test(w) && (!foodFirst || / (?:나무|잔|초|받침대?)$/.test(w)));
  }

  // 분류 하나로는 답이 안 되는 묶음: 우유는 유제품이지만 마실 것이기도 해요
  var FOOD_GROUPS = {
    '마실 것': function (n, c) { return c === '음료' || /(?:우유|두유|요구르트|야쿠르트|주스|즙|스무디|식혜|수정과|라떼|요거트 ?드링크)$/.test(n); },
    '간식': function (n, c) { return c === '간식' || c === '과일' || /아이스크림|요거트|젤리|떡$|빵$|호떡|핫도그|아이스홍시|구운계란|고구마$/.test(n) && !/떡국떡|떡볶이떡|식빵|냉동밥/.test(n); },
    '빵': function (n) { return /빵$|베이글|바게트|크루아상|머핀|케이크|카스테라|또띠아|스콘|도넛/.test(n); },
    '바로 먹을 것': function (n, c) { return c === '간식' || c === '과일' || c === '반찬·김치' || /우유|두유|요거트|요구르트|치즈$|빵$|베이글|시리얼|콘푸로스트|방울토마토|오이$|샐러드|구운계란|훈제란|훈제연어|게맛살|김밥$|샌드위치|아이스크림|주스|김$/.test(n) && !/버터|크림치즈|찐빵|군만두/.test(n) || /^남은 /.test(n); },
    '단백질': function (n, c) { return c === '육류' || c === '달걀·두부' || c === '해산물' && !/^(?:미역|다시마|김|구운김|매생이|도시락김|파래김)$/.test(n) || /치즈|두유|콩$|그릭|단백질|닭가슴살/.test(n) && !/고추$/.test(n); }
  };
  function inGroup(group, item) { return !!FOOD_GROUPS[group] && !/^(?:레몬|라임|매실|묵|도토리묵|곤약|사골)$/.test(String(item.name || '').trim()) && FOOD_GROUPS[group](String(item.name || '').trim(), item.category); }

  /** 살 수는 있어도 냉장고에 넣지 않는 것: '건전지 2개'·'꽃'·'국자'·'추석 선물' */
  function isThing(n, ctx) {
    var w = String(n).trim().replace(/ ?(?:[0-9.]+|한|두|세|네|다섯) ?(?:개|장|통|병|봉지|봉|팩|박스|상자|묶음|롤|켤레|권|송이|다발)?$/, '').trim();
    return !!w && (THINGS.test(w) || THING_MORE.test(w) || KITCHEN_WARE.test(w) || (ctx.nonFood || []).indexOf(w) >= 0 || wareName(w, ctx));
  }

  /** 장보기에 담을 이름 거르기: 건전지·휴지·국자처럼 살 수 있는 물건은 음식이 아니어도 담아요. 고칠 게 없으면 null */
  function goodsLines(names, ctx) {
    var not = [], ask = false, hit = false, out = [];
    (names || []).forEach(function (n) {
      if (isThing(n, ctx)) { out.push(n); return; }
      var o = oddLines([n], ctx);
      if (!o) { out.push(n); return; }
      hit = true; ask = ask || o.ask; not = not.concat(o.not); out = out.concat(o.lines);
    });
    return hit ? { lines: out, ask: ask, not: not } : null;
  }

  // 냉장고와 상관없는 일상 말: '세일 끝났어'의 '세일'처럼 재료로도 장보기로도 담지 않아요
  var ASIDE = /^(?:감기|몸살|지진|태풍|장마|기사님|손님|봄|여름|가을|겨울|졸음|잠|생리|힘|의욕|기운|체력|생각|정신|관심|문제|상관|재미|의미|자신|자신감|눈치|인기|사람|아무|아무도|지갑|핸드폰|휴대폰|폰|리모컨|열쇠|차 ?키|안경|데이터|와이파이|인터넷|자리|일|성적|점수|주가|온도|기온|체온|혈압|혈당|살|세일|할인|행사|학교|학원|회사|수업|시험|드라마|영화|방송|방학|휴가|연휴|회의|경기|월드컵|올림픽|공연|스트레스|쿠폰|포인트|주문|검진|진료|상담|돈|현금|용돈|월급|보너스|빨래|옷|동전|상|벌|칭찬|연락|소식|전화|문자|편지|메일)$/;
  function asideSay(t, ctx) {
    var m, own = function (w) { return ownsFood(w, ctx) || (ctx.shopping || []).some(function (q) { return normalize(shopParts(q).name) === normalize(w); }); };
    if ((m = /^(.+?)(?:이|가|은|는|을|를|도)? ?(?:왔|없|끝났|떨어졌|넣었|받았|들어왔)(?:어|어요|네|네요|다|음)$/.exec(t)) && (ASIDE.test(m[1]) || ASIDE.test(m[1] + '이')) && !own(m[1])) return true;
    if ((m = /^(?:(?:우리 )?(?:애|애기|아기|아이|애들|강아지|고양이|멍멍이|개|화분|꽃|나무|식물)(?:들)?(?:한테|에게|에|이)? ?)?(밥|물|사료|비료|용돈) ?줬(?:어|어요|다)$/.exec(t)) && !own(m[1])) return true;
    if ((m = /^(?:우리 )?(?:강아지|고양이|멍멍이)(?:한테|에게)? ?(간식|껌|츄르)(?:을|를)? ?줬(?:어|어요|다)$/.exec(t))) return true;
    if (/^(?:나이|겁|마음|맘|욕|더위|충격)(?:을|를)? ?(?:많이 |잔뜩 )?먹었(?:어|어요|다|네)$/.test(t)) return true;
    return /^(?:주차장|저금통|세탁기|건조기|식기 ?세척기|가방|지갑|통장|옷장|신발장|자판기)에 .+ 넣었(?:어|어요|다)$|^(?:차에 )?(?:기름|휘발유|경유) ?넣(?:어야|으러)|^차에 ?(?:기름|휘발유|경유) /.test(t);
  }

  /** 얼려 둔 것 가운데 녹여서 쓰는 재료. 만두·아이스크림처럼 언 채로 쓰는 것은 아니에요. */
  function thawable(item) {
    return !!item && item.location === 'freezer' && !/^(?:냉동식품|음료|간편식|간식)$/.test(item.category || '') && !/^냉동|아이스|얼음|빙수|만두/.test(item.name || '');
  }

  /** '두부 냉동실에 있어'에서 말한 자리. 그냥 '냉장고에'는 어디든 될 수 있어서 자리로 보지 않아요. */
  function saidPlace(text) {
    var m = /(?:^| )(냉동실|냉동고|냉동칸|냉동|냉장실|냉장칸|냉장|실온|상온|찬장)에 ?(?:는 ?)?(?:있|들어 ?있|보관)/.exec(String(text || ''));
    return !m ? null : /^냉동/.test(m[1]) ? 'freezer' : /^냉장/.test(m[1]) ? 'fridge' : 'pantry';
  }
  /** '두부 내일까지 괜찮아'처럼 알려 주는 말의 날. '괜찮을까'·'먹어도 돼'는 묻는 말이라 없어요. */
  function saidUntil(text) {
    var m = /(?:^| )((?:\d+월 ?)?\d+일|(?:이번|다음) ?(?:주말|주)|내일|모레|글피|[월화수목금토일]요일)까지(?:는|도)? ?(?:괜찮아|괜찮아요|괜찮대|괜찮다|먹을 ?수 ?있대|먹어도 ?된대)$/.exec(String(text || '').trim());
    return m ? m[1] : null;
  }

  /**
   * '세제 당장 필요해'·'두부 부족할 것 같아'·'딸기 품절이래'처럼 살 것을 두고 하는 말.
   * 앞말이 모두 아는 재료나 물건일 때만 알아들어, '당장'·'별로' 같은 꾸밈말이 이름에 붙어 담기지 않아요.
   */
  var WANT_TAILS = [
    ['shop-add', /^(.+?)(?:이|가|은|는|을|를|도)? ?(?:(?:지금|당장|빨리|급하게|꼭|좀|더|많이|조금|이제|벌써|아마|곧) )*(?:(?:별로|거의|얼마|이제|이젠) ?(?:없어|없네|없다|없는데|안 ?남았어|안 ?남았네)|없는데|모자라|모자라네|모자랄 ?것 ?같아|모자라겠다|부족해|부족하네|부족한데|부족하다|부족하겠다|부족할 ?것 ?같아|필요해|필요하대|필요하다|필요한데|필요하네|필요하겠다|급해|급하다|부탁해|부탁|있어야 ?(?:돼|해|겠다|겠어|할 ?것 ?같아)|사는 ?(?:거|것|걸) ?(?:까먹었|깜빡했|깜박했|잊었|잊어버렸)(?:어|네|다))$/],
    ['shop-add', /^(.+?)(?:을|를|도)? ?(?:(?:이따|이따가|내일|모레|주말에|이번 ?주말에|저녁에|퇴근길에|가서|미리|꼭|좀|빨리) )*(?:사러 ?(?:갈게|가야지|가야 ?(?:돼|해|겠다)|가자|갈 ?거야)|사자|사 ?(?:둬|두자|놔|놓자|둬야 ?(?:돼|해|겠다|지)|놔야 ?(?:돼|해|겠다|지)))$/],
    ['shop-add', /^(.+?)(?:을|를|도)? ?(?:(?:장보기|쇼핑|장볼|살 ?거|구매) ?)?(?:리스트|목록)에(?:다|다가)? ?(?:추가|추가해|추가해 ?줘|넣어|넣어 ?줘|올려|올려 ?줘|적어|적어 ?줘)$/],
    ['shop-keep', /^(.+?)(?:은|는|이|가|을|를|도)? ?(?:다 )?(?:안 ?팔더라|없더라|품절(?:이래|이야|이네|이더라|됐어|됐대|이었어)|다 ?나갔더라|비싸서 ?(?:안 ?샀어|못 ?샀어|관뒀어)|(?:다음에|다음 ?주에|나중에) ?(?:사자|살래|살게|사지 ?뭐|사야겠다)|살 ?뻔(?:했어|했네|했다))$/]
  ];
  function wantSay(t, text, ctx) {
    var on = function (x) { return (ctx.shopping || []).some(function (q) { return normalize(shopParts(q).name) === normalize(x); }); };
    // 느슨하게 찾으면 '두부 유통기한'도 두부가 되니 이름이 똑같을 때만 집에 있는 재료로 봐요
    var own = function (x) { var key = canonical(x, ctx.synonyms); return (ctx.items || []).some(function (it) { return normalize(it.name) === normalize(x) || (!/ /.test(x) && canonical(it.name, ctx.synonyms) === key); }); };
    var goods = function (x) { return !!wareName(x, ctx) || (ctx.nonFood || []).indexOf(x) >= 0; };
    var known = function (x) { return on(x) || goods(x) || ctx.presets.some(function (p) { return p.name === x || (p.aliases || []).indexOf(x) >= 0; }) || own(x); };
    var split = function (w) {
      w = w.replace(/^(?:(?:오늘|내일|모레|이따가?|지금|당장|이번 ?주말에|주말에|저녁에|퇴근길에|가는 ?길에|빨리|미리) )+/, '');
      w = w.replace(/^.+? (?:말고|대신에?|아니고|아니라) (?=.)/, '');
      if (/ (?:빼고|없이|김에|싸면|비싸면) /.test(w)) return null;
      if (known(w)) return [w];
      var list = w.split(/ ?, ?|(?:이랑|랑|하고|와|과) | /).filter(Boolean);
      return list.length && list.length < 7 && list.every(known) ? list : null;
    };
    for (var i = 0; i < WANT_TAILS.length; i++) {
      var m = WANT_TAILS[i][1].exec(t), list = m && split(m[1].trim());
      if (!list) continue;
      // 집에 있는 재료의 '두부 있어야 돼'는 있는지 찾아 보여 줘요
      if (/있어야/.test(t) && list.some(own)) return null;
      return { intent: WANT_TAILS[i][0], names: list, text: text };
    }
    var cut = /^(.+?)(?:은|는|을|를|도)? ?(?:(?:좀|집에|아직|아직도|많이) )*(?:충분해|충분히 ?있어|충분하네|많아|많네|많더라|(?:아직|많이) ?있(?:어|네|더라)|빼|빼 ?줘|지워|지워 ?줘|삭제|삭제해|삭제해 ?줘|취소|취소해|취소해 ?줘)$/.exec(t), off = cut && split(cut[1].trim());
    return off && off.every(function (x) { return on(x) && !own(x); }) ? { intent: 'shop-remove', names: off, text: text } : null;
  }

  /**
   * 가게에서 장 보며 하는 말. 바구니에 담은 것이지 냉장고에 넣은 것이 아니에요. 상관없는 말이면 null
   * '두부 카트에 넣었어' → 산 것으로 표시, '우유는 패스' → 그대로 두기, '총 3만원 나왔어' → 지출
   */
  function cartSay(t, text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var m, f, asked = /[?？]\s*$/.test(String(text || ''));
    var plain = function (w) { return canonical(String(w).replace(/\s*\d.*$/, ''), ctx.synonyms); };
    var listed = function (w) {
      var k = plain(w);
      return (ctx.shopping || []).filter(function (n) { return plain(n) === k; })[0] || null;
    };
    var CART = '(?:카트|장바구니|바구니)(?:에|에다|에다가)?';
    if (!asked && (m = new RegExp('^(.+?)(?:을|를|은|는|도)? ' + CART + ' ?(?:넣었|담았|챙겼|집어 ?넣었)(?:어|다|음|습니다)$').exec(t))) {
      f = m[1].split(/(?:이랑|랑|하고|과|와|,) */).map(listed);
      if (f.every(Boolean)) return { intent: 'shop-done', names: f, text: text };
    }
    if (!asked && (m = /^(.+?)(?:을|를|은|는|도)? ?(?:찾았|샀다고 ?(?:표시|체크)해 ?(?:줘|줄래))(?:어|다|음|습니다)?$/.exec(t)) && (f = listed(m[1]))) return { intent: 'shop-done', names: [f], text: text };
    if (!asked && (m = /^(\S+?)(?:을|를)? (\d+|한|두|세|네|다섯|여섯|열) ?(개|모|봉지|봉|팩|병|통|캔|단|묶음|판|마리|근|박스|망|송이|포기) ?(?:담았|골랐|집었|챙겼)(?:어|다|음|습니다)$/.exec(t)) && (f = listed(m[1]))) {
      var n = Number(m[2]) || { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '열': 10 }[m[2]];
      return { intent: 'shop-done', names: [f], as: m[1] + ' ' + n + m[3], text: text };
    }
    if ((m = /^(.+?)(?:은|는)? ?(?:패스|패스할게|패스할래|건너뛸게|건너뛰자)$/.exec(t)) && (f = listed(m[1]))) return { intent: 'shop-keep', names: [f], text: text };
    if (!asked && (m = /^(\S+) 말고 (\S+?)(?:을|를|으로|로)? ?(?:담았|골랐|집었|샀|사 ?왔)(?:어|다|음|습니다)$/.exec(t)) && listed(m[1]) && plainFood(m[2], ctx)) return m[1] + ' 대신 ' + m[2] + ' 샀어';
    if (/^(?:아직 )?(?:안|못) ?산 ?(?:거|것|게) ?(?:뭐|뭐야|뭐 ?있어|뭐지|있어|남았어|알려 ?줘)$|^뭐(?:를)? ?(?:안|못) ?샀(?:어|지|더라)$|^(?:장보기|살 ?거) ?(?:뭐 ?)?남았어$/.test(t) || (ctx.view === 'shopping' && /^(?:이제 )?(?:뭐|뭐가|몇 ?개) ?(?:더 )?남았(?:어|지)$/.test(t)))
      return { intent: 'list-ask', what: 'shopping', item: null, category: null, location: null, text: text };
    if (ctx.view === 'shopping' && /^(?:총|전부|다|모두|다 ?해서|다 ?합치면|합쳐서|다 ?사면)? ?(?:얼마|얼마나)(?:야|지|나와|나올까|들까|들어|쯤 ?해|일까|쯤이야)?$/.test(t.replace(/ (?=나|들|쯤)/g, ''))) return { intent: 'shop-cost', text: text };
    if ((m = /^(.+?)(?:은|는|이|가)? ?(?:원 ?플러스 ?원|투 ?플러스 ?원|[12] ?\+ ?1)(?: ?행사)?(?:이야|이래|래|야|이네|하네|한대|하더라)?$/.exec(t)) && (f = plainFood(m[1], ctx))) return { intent: 'buy-check', names: [f], sale: true, text: text };
    // 금액이 '나왔어'는 쓴 돈이에요
    if (!asked && (m = /^(?:(.+?)(?:이|가|은|는|에서|에)? )?((?:[\d,.]+|[일이삼사오육칠팔구십백천만]+)(?: ?[일이삼사오육칠팔구십백천만\d,]+)* ?원) ?나왔(?:어|네|다|음|습니다)$/.exec(t))) {
      var who = (m[1] || '').replace(/ /g, '');
      return /^(?:장보기|마트|장|계산|총|다해서|전부|합계|영수증|모두|합쳐서)?$/.test(who) ? (ctx.view === 'shopping' || /^(?:장보기|마트|장)$/.test(who) ? '마트 ' + m[2] : m[2] + ' 썼어') : m[1].replace(/ ?값$/, '') + ' ' + m[2] + ' 썼어';
    }
    if ((m = /^(\S+?)(?:을|를|은|는)? (?:다시|도로) ?(담아|넣어|올려|적어) ?(?:줘|줄래|둬)$/.exec(t)) && (f = plainFood(m[1], ctx)) && m[2] !== '넣어') return { intent: 'shop-add', names: [f], text: text };
    return null;
  }

  /** 사고파는 물건도 먹는 것도 아닌 생활 낱말 */
  var DAILY_WORD = /^(?:.+(?:값|요금|세금)|전기세|수도세|가스비|난방비|통신비|관리비|월세|전세|보험|보험료|적금|통장|대출|이자|벌금|과태료|적립금|환급금|엄마|아빠|언니|누나|오빠|형|동생|할머니|할아버지|이모|고모|삼촌|남편|아내|와이프|신랑|아들|딸|조카|아이들|애들|이웃|사장님|선생님|기사님|청소|설거지|분리수거|주차|가스불|운동|공부|산책|샤워|목욕|머리|열|기침|두통|치과|병원|약국|은행|미용실|생일|결혼식|약속|이사|버스|지하철|택시|기차|비행기|엘리베이터|쓰레기|음식물 ?쓰레기|숙제|아기|애기|아이|친구|바람|비|눈|세금|강아지|고양이|감기|회의|빨래)$/;
  /**
   * '청소 끝났어'·'월세 나왔어'처럼 냉장고와 상관없는 말은 재료로도 장보기로도 담지 않아요.
   * '두부 나왔네'(가게에 나옴)는 산 것이 아니라서 집에 있는지만 알려 줘요. 상관없는 말이면 null
   */
  function lifeSay(t, text, ctx) {
    if (!ctx || !ctx.presets || /[?？]\s*$/.test(String(text || ''))) return null;
    var end = '(?:어|네|다|음|습니다)$', aside = { intent: 'chat', kind: 'aside', text: text };
    var m = new RegExp('^(.+?)(?:이|가|은|는|을|를|도)? ?(?:(?:벌써|방금|드디어|이제|다|또|새로|막|거의|\\d+ ?개|두 ?개) ?)*(왔|나왔|도착했|샀|받았|넣었|끝났|끝냈|들어왔|떨어졌|줬|생겼|바꿨|버렸|잃어버렸|꺼냈|썼)' + end).exec(t);
    if (!m) return null;
    var w = m[1], mine = (ctx.items || []).some(function (x) { return normalize(x.name) === normalize(w); }) || (ctx.shopping || []).some(function (n) { return normalize(shopParts(n).name) === normalize(w); });
    var daily = function (x) { return DAILY_WORD.test(x); };
    if (!mine && (daily(w) || daily(w + '이') || daily(w + '가'))) return aside;
    // 살 수 있는 물건('배터리 떨어졌어')과 선물·택배는 하던 대로
    if (!mine && /^(?:나왔|도착했|들어왔|끝났|생겼|줬|꺼냈)$/.test(m[2]) && ASIDE.test(w)) return aside;
    if (m[2] !== '나왔') return null;
    if (/^(?:배|차|밥|음식|커피|도시락|주문한 ?거|시킨 ?거|메뉴|요리)$/.test(w)) return aside;
    var f = plainFood(w, ctx);
    return f ? { intent: 'buy-check', names: [f], sale: false, text: text } : null;
  }

  /**
   * 식단을 두고 하는 말. '식단대로 안 먹었어'(먹은 게 아니에요) · '내일 뭐 녹여 놔야 돼' · '식단 재료 뭐 부족해' · '매운 거 빼고 짜 줘'
   * 글이 돌아오면 그 말로 바꿔 들어요.
   */
  function planTalk(t, text, ctx) {
    var WHEN = '(?:오늘|내일|모레|어제|그저께|그제|이따가?|이번 ?주|[월화수목금토일]요일|\\d{1,2}월 ?\\d{1,2}일)', MEAL = '(?:아침|점심|저녁)';
    var day = function () {
      var md = ctx && ctx.today && /(\d{1,2})월 ?(\d{1,2})일/.exec(t), y = md && Number(ctx.today.slice(0, 4)), at = md && y + '-' + pad(Number(md[1])) + '-' + pad(Number(md[2]));
      if (md) return !isISODate(at) ? 0 : daysBetween(ctx.today, at < ctx.today ? y + 1 + at.slice(4) : at);
      return /그저께|그제/.test(t) ? -2 : /어제/.test(t) ? -1 : voiceDay(t, ctx && ctx.today);
    };
    var meal = /아침/.test(t) ? 'breakfast' : /점심/.test(t) ? 'lunch' : /저녁/.test(t) ? 'dinner' : null;
    if (new RegExp('^(?:(?:' + WHEN + '|' + MEAL + ')(?:은|는|에|에는)? ?)*식단(?:대로|은|을)? ?(?:하나도 |전혀 )?(?:안|못) ?(?:해 ?)?(?:먹었|했|지켰|해 ?먹었)(?:어|네|다|음|습니다|거든|지)(?:요)?$').test(t)) {
      return { intent: 'plan-missed', day: day(), meal: meal, text: text };
    }
    var plan = /식단/.test(t), when = new RegExp(WHEN).test(t);
    var ready = /^(.*?)(?:미리 ?)?(?:뭐|뭘|무엇을?|뭐를|무슨 ?재료) ?(?:를 ?)?(?:미리 ?)?(?:준비해 ?(?:야|놔야|둬야)|준비하면|꺼내|녹여|녹이|해동)[^ ]*(?: ?(?:놔야|놔|둬야|둬|놓아야|하지|할까|돼|되|되지|하나|해))*(?:요|지|나|니)?$/.exec(t) ||
      /^(.*?)미리 ?(?:준비|해동)?(?:해|할|하|꺼내|꺼낼|녹일|녹여)[^ ]* ?(?:거|것|게)? ?(?:있어|있나|있니|뭐야|있을까)(?:요)?$/.exec(t) || /^(.*?)준비할 ?(?:거|것|게) ?(?:있어|있나|있니|뭐야|있을까)(?:요)?$/.exec(t);
    var left = new RegExp('^(?:' + WHEN + '|' + MEAL + '|식단|메뉴|요리|거|미리|에|은|는|에는|이|때|먹을|할|려면| )*$');
    if (ready && (plan || when || meal || /미리/.test(t)) && left.test(ready[1])) {
      return { intent: 'plan-prep', day: /이번 ?주/.test(t) || (plan && !when && !meal) ? null : !when && !meal ? 1 : day(), meal: meal, text: text };
    }
    // '식단 재료 뭐 부족해'·'오늘 저녁 재료 다 있어'
    var need = /^(.*?) ?재료(?:는|가|들)? ?(?:뭐가?|다|전부|어떤 ?게)? ?(?:부족해|부족하지|모자라|모자라지|없어|없지|필요해|필요하지|있어|있나|있지|있을까|뭐야|충분해)(?:요)?$/.exec(t);
    if (need && (plan || (when && meal)) && need[1] && left.test(need[1].replace(/에 ?(?:필요한|부족한|모자란|없는)|(?:필요한|부족한|모자란|없는)/, ''))) {
      return { intent: 'plan-prep', day: /이번 ?주/.test(t) || (!when && !meal) ? null : day(), meal: meal, text: text };
    }
    // '두부로 식단 짜 줘'·'두부 넣어서 3일 식단 짜 줘': 그 재료가 든 요리를 먼저 넣어요
    var useM = /^(?:(?:이번 ?주|다음 ?주|일주일)(?:은|는)? ?)?(.+?)(?:으로|로|(?:을|를)? ?(?:넣어서?|넣고|써서|쓰는|이용해서?|활용해서?|들어간|들어가는|먼저 쓰는|위주로|중심으로|있는데)) ?(?:이번 ?주 ?|일주일 ?)?(?:(\d)일(?:치)? ?)?(?:식단|메뉴)(?:을|를|표)? ?(?:좀 |다시 |새로 )*(?:짜|만들어|세워) ?(?:줘|주세요|줄래|봐|봐 ?줘)$/.exec(t);
    var useN = useM && foodList(useM[1].replace(/ (?:먼저|위주|중심)$/, ''), ctx || {});
    if (useN) {
      if (useN.length === 1 && useN[0] === '고기') return { intent: 'plan-make', taste: 'meat', text: text };
      return { intent: 'plan-make', use: useN.slice(0, 4), days: useM[2] && Number(useM[2]) > 0 ? Number(useM[2]) : null, text: text };
    }
    // '매운 거 빼고 짜 줘'는 매운 요리를 고르라는 말이 아니에요
    var make = /^(.+?) ?(위주로|빼고|말고|없이|걸로|거로|것으로|요리로|만) ?(?:이번 ?주 ?)?(?:식단|메뉴)?(?:을|를)? ?(?:좀 |다시 |새로 )*(?:짜|만들어|세워) ?(?:줘|주세요|줄래|봐|봐 ?줘)$/.exec(t);
    if (make) {
      var w = make[1].replace(/^(?:(?:이번 ?주|다음 ?주|일주일|식단|메뉴)(?:은|는|을|를)? ?)+/, ''), off = /빼고|말고|없이/.test(make[2]);
      var hot = /^(?:매운|매콤한|얼큰한|칼칼한) ?(?:거|것|요리|음식|맛)?(?:는|은)?$/.test(w);
      if (hot && off) return { intent: 'plan-make', taste: 'mild', text: text };
      if (!off && /^고기(?: ?(?:요리|반찬))?$/.test(w) && make[2] !== '만') return { intent: 'plan-make', taste: 'meat', text: text };
      if (!off && /^(?:간단한|간단히 되는|간단하게 되는|쉬운|금방 되는|빨리 되는|빠른|후딱 되는|간편한) ?(?:거|것|요리|메뉴)?$/.test(w)) return { intent: 'plan-make', taste: 'quick', text: text };
    }
    return null;
  }

  /** '두부 밤새 밖에 뒀어'·'우유 꺼내 놓고 깜빡했어'·'두부 실온에 두 시간 뒀는데 괜찮아' → 먹어도 되는지. { hours: 시간(모르면 null) } */
  function leftOutSay(t, text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var P = '(?:밖|바깥|실온|상온|식탁(?: ?위)?|싱크대|조리대|차(?: ?안)?|상 ?위)(?:에|에다|에다가)?', T = '(?:밤새(?:도록)?|하룻밤|어젯밤부터|아침부터|하루 ?종일|온종일|반나절|(?:\\d+|한|두|세|네|다섯|여섯|몇) ?시간|\\d+ ?분)(?:이나|쯤|정도)?(?: ?동안)?(?: ?넘게)?';
    var m = new RegExp('^(?:(' + T + ') )?(?:' + P + ' )?(\\S+?)(?:을|를|은|는|이|가)? (.*(?:뒀|놔뒀|놔두|두고|놨|놓|있었|깜빡|까먹).*)$').exec(t);
    if (!m) return null;
    var all = t, time = new RegExp(T).exec(all), place = new RegExp('(?:^| )' + P + ' ').test(all), took = /꺼내 ?(?:놔|놓|두|뒀|놨)/.test(all), forgot = /깜빡|까먹|잊어|잤/.test(all), ask = /먹어도|괜찮|상했|버려야|버릴까|어떡|어떻게|되나|돼\??$/.test(all);
    var putIn = /냉장고에 ?(?:다시 )?(?:안 ?넣|못 ?넣|넣는 ?(?:거|걸|것을?)) ?(?:깜빡|까먹|잊)/.test(all);
    if (!(putIn || ((place || took) && (time || forgot || ask))) || /냉동/.test(all)) return null;
    var it = (ctx.items || []).filter(function (x) { return normalize(x.name) === normalize(m[2]); })[0], w = it ? it.name : plainFood(m[2], ctx);
    if (!w) return null;
    var h = null, k = time && /(\d+|한|두|세|네|다섯|여섯|몇) ?(시간|분)/.exec(time[0]);
    if (k) h = k[1] === '몇' ? null : (Number(k[1]) || KO_NUM[k[1]]) / (k[2] === '분' ? 60 : 1);
    else if (time || /잤/.test(all)) h = 8;
    return { intent: 'left-out', names: [w], hours: h, text: text };
  }
  /** 양이나 뜻을 잘못 듣기 쉬운 말. '우유 먹었는데 아직 많아'(다 먹은 게 아니에요) · '계란 너무 많이 샀어'(또 산 게 아니에요) · '두부 구워 먹으면 맛있어'(잡담) */
  function softTalk(t, text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var own = function (w) { return (ctx.items || []).filter(function (x) { return normalize(x.name) === normalize(w); })[0] || null; }, m, it;
    m = /^(\S.*?)(?:은|는|을|를)? (?:먹었|마셨|썼)는데 ?(?:아직|아직도|그래도|꽤|좀|더|많이| )*(?:많아|많네|많이 남았어|남았어|남았네|남아 ?있어|있어)$/.exec(t);
    if (m && (it = own(m[1]))) return it.name + ' 조금 먹었어';
    m = /^(\S.*?)(?:은|는|을|를)? (?:너무|괜히|쓸데없이) ?(?:많이 )?샀(?:어|네|나 ?봐|다)$/.exec(t);
    // 어제오늘 산 것으로 이미 적혀 있을 때만요. 아니면 새로 사 온 것일 수 있어요
    if (m && (it = own(m[1])) && ctx.today && isISODate(it.boughtAt) && it.boughtAt >= addDays(ctx.today, -1)) return it.name + josa(it.name, '으로', '로') + ' 뭐 해 먹지';
    m = /^(\S.*?)(?:은|는|을|를)? (?:(?:갈아|구워|삶아|쪄|볶아|데쳐|튀겨|얼려|말려|끓여|그냥|생으로|같이) ?)?먹으면 (?:더 |진짜 |정말 |참 |엄청 )?(?:맛있|맛나|좋|건강|속|배|살|든든|힘)\S*(?: \S+)?$/.exec(t);
    if (m && (own(m[1]) || plainFood(m[1], ctx)) && !/[?？]/.test(String(text)) && !/(?:까|나|지|니|돼|될까)$/.test(t)) return { intent: 'chat', kind: 'aside', text: text };
    m = /^(\S.*?)(?:은|는|을|를|이|가)? (?:(?:상하기|썩기|시들기|물러지기|기한 ?지나기) ?전에 (?:다 |빨리 |얼른 )?먹어야 ?(?:돼|되는데|하는데|해|지|겠다)|버리면 (?:너무 )?(?:아까워|아깝지|아까운데))$/.exec(t);
    if (m && (it = own(m[1]))) return it.name + josa(it.name, '으로', '로') + ' 뭐 해 먹지';
    m = /^(\S.*?)(?:은|는|을|를|이|가)? (?:(?:곧 |금방 )?(?:상할|썩을|시들) ?(?:거|것) ?같아|먹으려고 했는데 ?(?:깜빡했어|까먹었어|못 먹었어)|먹는 ?거 ?(?:깜빡했어|까먹었어))$/.exec(t);
    if (m && (it = own(m[1]))) return it.name + ' 아직 괜찮아';
    return null;
  }

  /**
   * 들은 말·시킨 일을 옮긴 말. '딸기 사 오라고 했는데 안 사 왔어'(사야 해요) · '딸기 주문했는데 취소했어'(오지 않아요)
   * · '딸기 배송 온대'('배'가 아니에요) · '우유 먹으면 안 된대'(다 먹으면 사 달라는 말이 아니에요) · '딸기 맛 우유'(한 이름)
   */
  function heardSay(t, text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var m;
    m = /^(\S.*?)(?:을|를|은|는)? ?(?:주문|배달|예약) ?(?:했는데|했다가|시켰는데|시켰다가|한 ?거)(?: (?:다시|바로|방금|그냥|아까))* ?취소(?:했어|했네|됐어|됐대|했대|됐다|했다)$/.exec(t);
    if (m) return m[1] + ' 주문 취소했어';
    m = /^(\S.*?)(?:이|가|은|는)? (?:배송|택배|배달)(?:이|로|은)? (온대|온다|올 ?거야|오는 ?중이야|오고 ?있어|오는 ?중)$/.exec(t);
    if (m) return m[1] + ' ' + (/중|있어/.test(m[2]) ? '배송 중이야' : '온대');
    m = /^(?:(?:엄마|아빠|남편|아내|와이프|신랑|언니|오빠|누나|형|동생|아들|딸|친구)(?:한테|에게|보고|더러)? )?(\S.*?)(?:을|를|은|는)? 사 ?오라(?:고|니까) ?(?:했는데|했더니|말했는데|시켰는데)(?: .*)?(?:안 ?사 ?왔|안 ?샀|못 ?샀|못 ?사 ?왔|깜빡|까먹|잊어|잊었|없|품절|그냥 ?왔)\S*$/.exec(t);
    if (m) return m[1] + ' 사야 돼';
    m = /^(\S.*?)(?:을|를|은|는)? 사 ?오라(?:고|니까) ?(?:했는데|했더니|말했는데|시켰는데|했고) ?(?:진짜 |정말 |바로 )?사 ?왔(?:어|대|네|다)$/.exec(t);
    if (m) return m[1] + ' 사 왔어';
    m = /^(\S.*?)(?:은|는|을|를)? (?:먹으면|마시면) ?안 ?(?:된대|된다고 ?(?:해|하던데|했어)|된다던데|된다네)$/.exec(t);
    if (m) return m[1] + ' 먹으면 안 돼';
    m = /^(\S.*?)(?:은|는|을|를)? 안 ?사도 ?(?:된대|된다고 ?(?:해|했어)|된다네)$/.exec(t);
    if (m) return m[1] + ' 안 사도 돼';
    m = /^(\S.*?)(?:은|는|을|를)? 안 ?넣어도 ?(?:돼|된대|되지|될 ?것 ?같아)$/.exec(t);
    if (m && plainFood(m[1], ctx)) return { intent: 'chat', kind: 'nevermind', text: text };
    m = /^(\S.*?)(?:은|는|을|를|이|가)? (다 )?(먹었|마셨|버렸|썼)대$/.exec(t);
    if (m) return m[1] + ' ' + (m[2] || '') + m[3] + '어';
    m = /(^| )(딸기|바나나|초코|초콜릿|커피|메론|멜론|바닐라|포도|복숭아|녹차|매운|순한|치즈|김치|불고기) ?맛 (?=(?:우유|요거트|요구르트|아이스크림|두유|라면|과자|빵|젤리|사탕|푸딩|만두|소시지|단백질))/.exec(t);
    if (m) return t.replace(m[0], m[1] + m[2] + (/^(?:매운|순한)$/.test(m[2]) ? '맛 ' : '맛'));
    return null;
  }

  /** 지난 날을 말한 것 → 날짜. '20일'만 말하면 가장 가까운 지난 20일 */
  function saidPast(w, today) {
    var at = pastDate(w, today), d = /^(\d{1,2})일$/.exec(w);
    if (at || !d) return at;
    at = today.slice(0, 8) + pad(Number(d[1]));
    if (at <= today) return isISODate(at) ? at : null;
    var y = Number(today.slice(0, 4)), mo = Number(today.slice(5, 7)) - 1;
    at = (mo ? y : y - 1) + '-' + pad(mo || 12) + '-' + pad(Number(d[1]));
    return isISODate(at) ? at : null;
  }
  /** 재료 여럿을 함께 묻는 말: '두부랑 우유 같이 먹어도 돼' · '우유랑 계란 중에 뭐 먼저 먹어야 돼' · '감자랑 양파 같이 둬도 돼' */
  function duoAsk(t, text, ctx) {
    t = t.replace(/[?？.!~ ]+$/, '');
    if (!ctx || !ctx.presets || !/(?:이랑|랑|하고|와|과|,) ?\S/.test(t)) return null;
    var m = /^(.+?)(?:을|를|은|는)? ?(?:같이|함께) (먹|마시|둬도|두면|놔도|놔둬도|보관해도|보관하면|넣어도|넣어 ?둬도|두어도)(.*)$/.exec(t), n;
    if (m && /^(?:먹|마시)/.test(m[2]) && /^(?:어도|면|셔도) ?(?:돼|되나|되니|될까|괜찮아|괜찮나|괜찮을까|안 ?돼|안 ?되나|안 ?좋아|좋아)(?:요)?$/.test(m[3]) && (n = foodList(m[1], ctx)) && n.length > 1) return { intent: 'item-ask', names: n, ask: 'keep', pair: true, text: text };
    if (m && !/^(?:먹|마시)/.test(m[2]) && /^ ?(?:돼|되나|되니|될까|괜찮아|괜찮나|괜찮을까|안 ?돼|안 ?되나|상해|빨리 ?상해|안 ?좋아)(?:요)?$/.test(m[3]) && (n = foodList(m[1], ctx)) && n.length === 2) return { intent: 'store-pair', names: n, text: text };
    m = /^(.+?)(?: ?(?:중에서?|중|가운데))? (?:뭐|뭘|무엇을?|뭐를|뭐가|어떤 ?(?:거|걸|게)|어느 ?(?:거|걸|게))(?:부터| ?먼저| ?더)* ?(?:먹어야 ?(?:돼|해|하지|되지|될까)|먹을까|먹지|써야 ?(?:돼|해|하지|되지|될까)|쓸까|급해|급하지|상해|빨리 ?상해)(?:요)?$/.exec(t);
    if (m && /부터|먼저|더|급|상해/.test(t) && (n = foodList(m[1], ctx)) && n.length > 1) return { intent: 'first-ask', names: n, text: text };
    return null;
  }

  /** 잘못 적은 것을 바로잡는 말. '어제 먹은 거 취소해 줘'(그날 기록에서 골라요) · '두부 중복이야' · '두부가 아니라 계란이야' */
  function fixTalk(t, text, ctx) {
    if (!ctx || !ctx.today) return null;
    var DAY = '(?:(오늘|어제|그저께|그제|엊그제|(?:\\d+|이틀|사흘|나흘|일주일) ?일? ?전|\\d{1,2}월 ?\\d{1,2}일|\\d{1,2}일)(?:에|의)? ?)', END = ' ?(?:좀 |다시 )?(?:취소|지워|지울|빼|뺄|삭제|없애|고쳐|고칠|수정|바꿔|바꿀|되돌려|되돌릴)(?:해|할래|할게|래|게)?(?: ?(?:줘|주세요|줄래|야 ?돼|야 ?해))?$';
    var m = new RegExp('^' + DAY + '(?:(먹은|마신|버린|해 ?먹은|요리한|적은|적어 ?둔|기록한) ?)?(?:거|것|걸|기록)(?:은|는|을|를|만)?' + END).exec(t);
    if (m) {
      var at = saidPast(m[1], ctx.today), w = m[2] || '';
      if (at) return { intent: 'log-day', at: at, kind: /버린/.test(w) ? 'wasted' : /해 ?먹|요리/.test(w) ? 'cooked' : /먹|마신|쓴/.test(w) ? 'ate' : null, text: text };
    }
    if (new RegExp('^(?:마지막|최근|제일 ?최근|맨 ?마지막)(?:에)? ?(?:먹은 ?(?:거|것)|버린 ?(?:거|것)|기록)(?:은|는|을|를)?' + END).test(t)) {
      return { intent: 'log-day', at: null, kind: /버린/.test(t) ? 'wasted' : /먹은/.test(t) ? 'ate' : null, text: text };
    }
    m = new RegExp('^' + DAY + '(\\S+?)(?:을|를|은|는)? (먹은|마신|쓴|버린) ?(?:거|것|걸)(?:은|는|을|를)?' + END).exec(t);
    var mAt = m && saidPast(m[1], ctx.today), mN = m && plainFood(m[2], ctx);
    if (mAt && mN) return { intent: 'log-fix', names: [mN], from: m[3] === '버린' ? 'wasted' : 'consumed', to: /고쳐|고칠|수정|바꿔|바꿀/.test(t) ? 'open' : 'none', at: mAt, text: text };
    m = new RegExp('^' + DAY + '(먹은|버린) ?(?:거|것|게)(?:은|는|이|가|을|를)? ?(?:뭐야|뭐지|뭐였지|뭐였더라|보여 ?줘|알려 ?줘|볼래)$').exec(t);
    if (m && saidPast(m[1], ctx.today)) return { intent: 'log-day', at: saidPast(m[1], ctx.today), kind: m[2] === '버린' ? 'wasted' : 'ate', look: true, text: text };
    var own = function (x) { return (ctx.items || []).filter(function (i) { return normalize(i.name) === normalize(x); })[0]; };
    if ((m = /^(\S.*?)(?:은|는|이|가)? (?:중복(?:이야|이에요|됐어|됐네|돼|이네|으로 들어갔어)|(?:똑같은|같은) ?(?:게|거) ?(?:두 ?개|또) ?(?:있어|들어갔어|들어 ?있어))$/.exec(t)) && own(m[1])) return m[1] + ' 두 번 들어갔어';
    if ((m = /^(\S+?)(?:이|가) 아니라 (\S+?)(?:이야|야|이에요|예요|인데|이었어|였어)$/.exec(t)) && own(m[1])) return m[1] + ' 아니고 ' + m[2] + josa(m[2], '이야', '야');
    if ((m = /^(\S.*?)(?:은|는|을|를)? 안 ?(먹었|마셨|버렸)는데 ?(?:먹었|마셨|버렸)다고 ?(?:했어|말했어|적었어|눌렀어|돼 ?있어|되어 ?있어|나와|적혀 ?있어)$/.exec(t))) return m[1] + ' ' + { '먹었': '먹은', '마셨': '마신', '버렸': '버린' }[m[2]] + ' 거 아니야';
    if ((m = /^(\S.*?)(?:은|는|을|를)? (?:지웠는데|지운 ?(?:거|것)|뺐는데|삭제했는데) ?(?:다시 )?(?:되돌려|되살려|살려|복구해)(?: ?(?:줘|주세요|줄래))?$/.exec(t))) return m[1] + ' 지운 거 취소';
    if (/^(?:(?:아까|방금) ?)?(?:지운|뺀|삭제한) ?(?:거|것)(?:을|를)? ?(?:다시 )?(?:되돌려|되살려|살려|복구해)(?: ?(?:줘|주세요|줄래))?$/.test(t) || /^(?:아 ?|앗 ?)?(?:실수야|실수했어|실수였어|잘못했네)$/.test(t)) return '방금 거 취소';
    // '두부 냉장실에 있는 거 아니야': 어디로 옮길지 모르니 재료를 넣지 말고 고치는 화면을 열어요
    if ((m = /^(\S.*?)(?:은|는|이|가)? (?:냉장실|냉동실|냉장고|실온|팬트리)에 ?(?:있는 ?(?:거|것|게)|있지) ?(?:아니야|아닌데|아니에요|않아|않은데)$/.exec(t)) && own(m[1])) return { intent: 'item-open', names: [own(m[1]).name], edit: true, text: text };
    return null;
  }
  /** 적힌 산 날·얼린 날·뜯은 날을 고치는 말. '두부 얼린 날 어제야'·'두부 25일에 산 거야'·'두부 산 날 틀렸어' */
  function dayFix(t, text, ctx) {
    if (!ctx || !ctx.today) return null;
    var owned = function (w) { return (ctx.items || []).filter(function (x) { return normalize(x.name) === normalize(w); })[0] || null; };
    var W = '(산|구입한|구매한|얼린|냉동한|뜯은|개봉한)', DAY = '((?:오늘|어제|그저께|그제|엊그제|(?:\\d+|이틀|사흘|나흘|일주일|열흘) ?(?:일)? ?전|\\d{1,2}월 ?\\d{1,2}일|\\d{1,2}일))';
    var m = new RegExp('^(.+?)(?:은|는|이|가)? ' + W + ' ?(?:날짜|날)(?:이|가|은|는|을|를)? ?(?:틀렸|잘못|아니|이상|바꿔|바꿀|고쳐|고칠|수정|다시)[^]*$').exec(t), it = m && owned(m[1]);
    if (it) return { intent: 'item-open', names: [it.name], edit: true, text: text };
    m = new RegExp('^(.+?)(?:은|는|이|가)? ' + W + ' ?(?:날짜|날)(?:이|가|은|는|을|를)? ?' + DAY + '(?:이야|야|이에요|예요|이었어|였어|로 ?(?:바꿔|고쳐|해|적어)(?: ?줘)?)?(?:요)?$').exec(t);
    var r = m && { name: m[1], what: m[2], day: m[3] };
    if (!m && (m = new RegExp('^(.+?)(?:은|는|이|가)? ' + DAY + '(?:에|날)? ?' + W + ' ?(?:거|것)(?:야|예요|이야|임|였어)?(?:요)?$').exec(t))) r = { name: m[1], what: m[3], day: m[2] };
    it = r && owned(r.name);
    var at = it && saidPast(r.day, ctx.today);
    if (!at) return null;
    return /^(?:얼린|냉동한)$/.test(r.what) ? { intent: 'frozen-set', names: [it.name], date: at, text: text } : { intent: /^(?:뜯은|개봉한)$/.test(r.what) ? 'opened' : 'bought-set', names: [it.name], date: at, text: text };
  }

  /**
   * 기한을 모르거나 제조일만 아는 말. '두부 기한 없어'·'두부 유통기한 안 적혀 있어'·'두부 제조일 12월 20일이야'·'기한 없는 거 뭐야'
   * 어느 것도 바로 바꾸지 않고, 고를 수 있게 답해요.
   */
  function dateTalk(t, text, ctx) {
    if (!ctx || !ctx.today) return null;
    var DAY = '(?:(?:유통|소비|사용) ?)?(?:기한|날짜)', end = '(?:요|요\\?)?$', owned = function (w) {
      return (ctx.items || []).filter(function (x) { return normalize(x.name) === normalize(w); })[0] || null;
    };
    if (new RegExp('^' + DAY + '(?:이|을|를|은)? ?(?:없는|안 ?적은|안 ?적힌|안 ?적혀 ?있는|안 ?넣은|모르는|비어 ?있는|빠진) ?(?:거|것|게|재료|음식|식품)(?:들)?(?:은|는|이|가|만|도)? ?(?:뭐|뭐가|뭐뭐|어떤 ?거|보여|알려|있|말해|몇|찾아)[^]*$').test(t)) {
      return { intent: 'date-list', text: text };
    }
    var m = new RegExp('^(.+?)(?:은|는|이|가|의|에)? ?' + DAY + '(?:이|가|은|는|을|를)? ?(?:없어|없네|없는데|없던데|없는 ?거야|없는 ?거네|몰라|모르겠어|모르겠네|모르는데|모름|안 ?(?:적혀 ?있|써 ?있|쓰여 ?있|보여|보이|나와 ?있|적혔|찍혀 ?있)(?:어|네|는데|던데)?)' + end).exec(t);
    var it = m && owned(m[1]);
    if (it) return { intent: 'date-ask', names: [it.name], made: null, text: text };
    m = /^(.+?)(?:은|는|이|가)? ?(?:아직 ?)?(?:멀쩡|싱싱|말짱)(?:해|하네|한데|하던데|합니다)(?:요)?$/.exec(t);
    if (m && owned(m[1])) return owned(m[1]).name + ' 아직 괜찮아';
    m = /^(.+?)(?:은|는|이|가|의)? ?(?:제조 ?(?:일자|일|날짜)|만든 ?(?:날짜|날)|생산일)(?:이|가|은|는|을|를)? ?(.+?)(?:이야|야|이에요|예요|이래|래|임|로 ?돼 ?있어|로 ?적혀 ?있어|라고 ?적혀 ?있어)?(?:요)?$/.exec(t) ||
      /^(.+?)(?:은|는|이|가)? ((?:오늘|어제|그저께|그제|(?:\d+|이틀|사흘|나흘|일주일) ?(?:일)? ?전|\d{1,2}월 ?\d{1,2}일|\d{1,2}일))(?:에|날)? ?(?:만든|만들어진|제조한|제조된|생산된) ?(?:거|것)(?:야|예요|이야|래|네)?$/.exec(t);
    it = m && owned(m[1]);
    if (!it) return null;
    var made = saidPast(m[2], ctx.today);
    return made ? { intent: 'date-ask', names: [it.name], made: made, text: text } : null;
  }

  /**
   * '두부 왜 없어'·'두부 어디 갔지'(언제 먹거나 버렸는지) · '우유 일주일 전에 샀어'(산 날을 앞으로) · '두부 버릴 거야'(아직 안 버렸어요) · '내일 고기 녹여 놔야 돼'
   */
  function goneTalk(t, text, ctx) {
    if (!ctx || !ctx.presets) return null;
    var item = function (w) {
      var it = (ctx.items || []).filter(function (x) { return normalize(x.name) === normalize(w); })[0];
      return it ? it.name : plainFood(w, ctx);
    };
    var past = /^(\S.*?)(?:은|는|을|를)? (이틀|사흘|나흘|닷새|엿새|열흘|보름|일주일|(?:\d+|한|두|세) ?주일?|한 ?달) ?전(?:에|쯤에?)? ((?:다 )?(?:샀|사 ?왔|먹었|마셨|버렸|얼렸|뜯었)(?:어|어요|다|음|습니다)?)$/.exec(t);
    if (past && item(past[1])) return spanDays(past[2]) + '일 전에 ' + item(past[1]) + ' ' + past[3];
    var lead = /^(닷새|엿새|열흘|보름) ?전에 (.+)$/.exec(t);
    if (lead) return spanDays(lead[1]) + '일 전에 ' + lead[2];
    var will = /^(\S.*?)(?:은|는|을|를)? (버릴|얼릴) ?(?:거야|거예요|거임|예정이야|생각이야|거거든|까 ?해|까 ?봐)$/.exec(t);
    if (will && item(will[1])) return item(will[1]) + (will[2] === '버릴' ? ' 버려야겠다' : ' 얼려야겠다');
    var thaw = /^(?:내일|이따가?|모레|오늘 ?(?:밤|저녁)|자기 ?전에)(?:에|은|는)? (\S+?)(?:을|를)? (?:녹여|해동해|꺼내)(?: ?(?:놔|놓아|둬|두어))?야 ?(?:돼|되|해|하는데|되는데|겠다|지)(?:요)?$/.exec(t);
    var ice = thaw && (item(thaw[1]) || (/^(?:고기|생선|국|밥|떡|빵)$/.test(thaw[1]) ? thaw[1] : null));
    if (ice) return { intent: 'thaw-later', names: [ice], text: text };
    var gone = /^(\S+?)(?:은|는|이|가|을|를)? (?:분명히? ?있었는데|(?:분명히? )?있었는데 ?(?:없어졌|없|왜|어디).*|(?:도대체 |다 )*(?:왜 ?없(?:어|지|네|는 ?거야|어졌어|어졌지)|어디(?:로)? ?갔[^ ]*|언제 ?없어졌[^ ]*))[?？]?$/.exec(t);
    return gone && item(gone[1]) ? { intent: 'gone-ask', names: [item(gone[1])], text: text } : null;
  }

  /** '우유 1월 5일에 샀어'인데 1월 5일이 아직 안 온 날이면 오늘 일로 적지 않고 되물어요. */
  function dayAhead(t, text, ctx) {
    var m = ctx.today && /(^| )(\d{1,2})월 ?(\d{1,2})일(?:날)?에 /.exec(t), y;
    if (!m || t.length > 40 || /까지|언제|뭐|몇|(?:^| )(?:안|못) /.test(t) || !/(?:샀|사 ?왔|먹었|마셨|버렸|받았|얻었|얼렸|만들었|담갔|담았|썼)(?:어|어요|다|음|네|네요|습니다)?$/.test(t)) return null;
    var md = '-' + pad(Number(m[2])) + '-' + pad(Number(m[3])); y = Number(ctx.today.slice(0, 4));
    var on = [y + md, (y + 1) + md].filter(function (d) { return isISODate(d) && d > ctx.today; })[0];
    if (!on || on > addDays(ctx.today, 34)) return null;
    var plain = t.replace(m[0], m[1]).trim();
    // 요리는 확인하는 창이 먼저 떠요
    if (parseVoiceCommand(plain, ctx).intent === 'cook') return null;
    return { intent: 'day-ahead', at: on, plain: plain, text: text };
  }

  function roomSay(t, text, ctx) {
    var other = dayAhead(t, text, ctx) || planTalk(t, text, ctx) || dateTalk(t, text, ctx) || dayFix(t, text, ctx) || fixTalk(t, text, ctx) || leftOutSay(t, text, ctx) || softTalk(t, text, ctx) || heardSay(t, text, ctx) || goneTalk(t, text, ctx) || cartSay(t, text, ctx) || lifeSay(t, text, ctx) || notHere(t, text, ctx);
    if (other) return other;
    if (/ 여러 ?(?:개|봉지|봉|팩|병|통|캔|묶음) (?:샀|사 ?왔|받았|얻었)/.test(t)) return t.replace(/ 여러 ?(?:개|봉지|봉|팩|병|통|캔|묶음)(?= )/, '');
    var late = /^(.+?) (?:아직 )?(?:도착|배송|배달) ?(?:안|못) ?(?:했어|됐어)$/.exec(t);
    if (late) return late[1] + ' 안 왔어';
    // '옆집에 나눠 줬어'의 '옆집에'가 군말로 빠지면 받은 것인지 몰라져요
    var gave = /^(.+?) (?:옆집|앞집|윗집|아랫집|이웃집?|친구|동생|회사|친정|시댁)(?:네)?(?:에|한테|에게)? ?나눠 ?줬어$/.exec(t);
    if (gave) return gave[1] + ' 친구한테 줬어';
    var dish = /^(.+ 재료)(?:가|는|도|를)? ?(?:좀 )?(?:필요해|필요하대|부족해|모자라)$/.exec(t);
    if (dish) return dish[1] + ' 사야 돼';
    // '두부 먹었는데 맛없었어'는 먹은 이야기예요
    var ate = /^(.+? (?:먹었|마셨))는데 ?(?:너무 |좀 |진짜 |별로 |아주 |완전 |되게 |정말 )*(?:맛(?:이 ?)?(?:없|있|괜찮)|별로|짰|짜|싱거|달았|매웠|맛나|괜찮았|좋았)\S*$/.exec(t);
    if (ate) return ate[1] + '어';
    // 아직 끝나지 않은 일은 맞는지 먼저 물어요
    var doing = /^(.+?)(?:을|를)? ?(먹는 ?중(?:이야|이에요)?|마시는 ?중(?:이야|이에요)?|버리려고(?: ?해)?)$/.exec(t);
    if (doing && ownsFood(doing[1], ctx)) { var k = parseVoiceCommand(doing[1] + (/^버/.test(doing[2]) ? ' 버렸어' : ' 먹었어'), ctx); if (k && /^(?:eat|waste)$/.test(k.intent)) return { intent: 'confirm', cmd: k, text: text }; }
    var want = wantSay(t, text, ctx);
    if (want) return want;
    var bought = /^(?:(?:오늘|어제|방금|아까|마트에서|다이소에서|쿠팡에서) )*(.+?)(?:을|를|도)? (?:(?:새로|또|하나|한 ?개|두 ?개) )?(샀|사 ?왔|사 ?뒀|받았|도착했|사야|사 ?와야)(?:어|다|네|음|지| ?돼| ?해| ?겠다)?$/.exec(t);
    if (bought && wareName(bought[1], ctx)) return { intent: /사야|와야/.test(bought[2]) ? 'shop-add' : (ctx.shopping || []).some(function (q) { return normalize(shopParts(q).name) === normalize(bought[1]); }) ? 'shop-done' : 'nonfood', names: [bought[1]], text: text };
    var onList = function (x) { return (ctx.shopping || []).some(function (q) { return normalize(shopParts(q).name) === normalize(x); }); };
    var m, w, k, foodWord = function (x) { return ctx.presets.some(function (p) { return p.name === x || (p.aliases || []).indexOf(x) >= 0; }) || ownsFood(x, ctx); };
    // 조리 도구로 찾기. 오븐 요리는 에어프라이어 요리와 거의 같아요
    if ((m = /^(오븐|에어프라이어|에프|전자레인지|레인지)(?:으로|로|에)? ?(?:(?:만들|할|해 ?먹을|돌릴) ?수 ?있는 ?(?:거|것|게|요리|음식)|돌리는 ?(?:거|요리)|요리|메뉴)(?: ?(?:뭐 ?있어|뭐야|알려 ?줘|추천(?:해 ?줘)?|보여 ?줘|있어))?$/.exec(t))) return { intent: 'recommend', names: [], taste: /레인지/.test(m[1]) ? 'micro' : 'air', text: text };
    // 어떤 자리에 낼지, 얼마나 간단한지로 고르기
    var MORE = '(?:은|는|을|를)? ?(?:뭐 ?(?:있어|있지|하지|할까|만들지|만들까|차리지|차릴까|해 ?먹지|좋아|가 ?좋아)|뭐야|알려 ?줘|추천(?:해 ?줘)?|보여 ?줘|골라 ?줘|있어)?$', DISH = '(?:요리|메뉴|음식|거|것|레시피)', NUM = { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4, '오': 5, '십': 10, '십오': 15, '이십': 20, '삼십': 30 };
    var moodAsk = function (head, need) { return new RegExp('^(?:오늘(?:은|의)? )?(?:' + head + ')' + (need ? '' : '(?: ?' + DISH + ')?') + MORE).exec(t); };
    var mood = moodAsk('(?:(?:술|맥주|소주|와인|막걸리) ?)?안주(?:거리)?(?:로)?') && !(ctx.items || []).some(function (it) { return /안주/.test(it.name); }) ? '안주' :
      moodAsk('(?:손님|집들이|생일|잔치)(?: ?(?:초대|접대))? ?(?:상(?:에|차림)?)? ?' + DISH, true) || moodAsk('(?:손님|생일|집들이|잔칫) ?상(?:차림)?', true) ? '상차림' :
      moodAsk('(?:한 ?그릇|일품) ?' + DISH, true) || moodAsk('설거지 ?(?:거리)?(?:가|이)? ?(?:적은|적게 ?(?:나오는|나는)|별로 ?없는|안 ?나오는) ?' + DISH, true) ? '한 그릇' :
      moodAsk('도시락 ?(?:메뉴|반찬)', true) ? '도시락' : null;
    if (mood) return { intent: 'dish-kind', kind: mood, day: null, meal: null, text: text };
    if ((m = moodAsk('재료(?:가|를|는)? ?(?:(?:적게|조금|별로 ?안|많이 ?안) ?(?:드는|들어가는|필요한|쓰는)|적은|얼마 ?안 ?(?:드는|들어가는)|(\\d+|한|두|세|네|하나|둘|셋) ?(?:개|가지)?(?:만|로|으로|면|만으로)? ?(?:있으면 ?)?(?:되는|만드는|드는|들어가는|쓰는|필요한|할 ?수 ?있는)) ?' + DISH, true)))
      return { intent: 'dish-kind', kind: '재료 적은 요리', few: m[1] ? NUM[m[1]] || Number(m[1]) : 2, day: null, meal: null, text: text };
    if ((m = moodAsk('(\\d{1,2}|오|십|십오|이십|삼십) ?분(?:이면|에|만에|안에| ?컷)? ?(?:(?:되는|만드는|끝나는|할 ?수 ?있는) ?)?' + DISH, true)) && (NUM[m[1]] || Number(m[1])) >= 5)
      return { intent: 'dish-kind', kind: '간단한 요리', quick: NUM[m[1]] || Number(m[1]), day: null, meal: null, text: text };
    // 물음표 없이 짧게 묻는 말
    if (/^(?:오늘 |지금 |제일 |가장 |빨리 |얼른 )*(?:먼저 )?(?:먹을|먹어야 ?(?:할|하는|될|되는)|먹어 ?치(?:울|워야 ?(?:할|하는))|해치울) ?(?:거|것|음식|재료)(?: ?(?:뭐야|뭐 ?있어|알려 ?줘|보여 ?줘))?$/.test(t) && /먼저|빨리|얼른|제일|가장|치울|치워|해치/.test(t)) return '빨리 먹어야 하는 거 뭐 있어';
    var HAVE = '(?:은|는)? ?(?:(?:뭐 ?뭐|뭐|어떤 ?거) ?)?(?:있어|있나|있지|남았어|보여 ?줘|알려 ?줘)$', IN = '^(?:(?:지금|냉장고에|집에|우리 ?집에|애들|아이) )*', group = null;
    if (new RegExp(IN + '(?:시원한 )?(?:마실|마시는) ?(?:거|것|게)(?:' + HAVE + '|$)').test(t) || /^(?:아 |너무 )?(?:목말라|목 ?마르다|목이 ?말라)$/.test(t)) group = '마실 것';
    else if (new RegExp(IN + '(?:바로|그냥|안 ?익히고|조리 ?없이|요리 ?안 ?하고) ?먹을 ?(?:수 ?있는 ?)?(?:거|것|게|음식)(?:' + HAVE + '|$)').test(t) || /^안 ?(?:익혀도|데워도|조리해도) ?되는 ?(?:거|것|음식)(?: ?(?:뭐 ?)?있어)?$/.test(t)) group = '바로 먹을 것';
    else if (new RegExp(IN + '단백질(?: ?(?:많은|있는) ?(?:거|것|음식|재료)|이| ?음식| ?재료)?' + HAVE).test(t)) group = '단백질';
    else if (new RegExp(IN + '빵 ?(?:종류)?(?:은|는)? ?(?:뭐 ?뭐|뭐|어떤 ?거)? ?(?:있어|있나|있지)$').test(t)) group = '빵';
    if (group && !(ctx.items || []).some(function (it) { return normalize(it.name) === normalize(t.split(' ')[0]) && group !== '빵'; })) return { intent: 'list-ask', what: 'fridge', item: null, category: null, location: null, group: group, text: text };
    if (new RegExp(IN + '(?:소스|양념|조미료|장)(?:류)?(?:은|는)? ?(?:뭐 ?뭐|뭐|어떤 ?거) ?(?:있어|있나|있지)$').test(t)) return { intent: 'list-ask', what: 'fridge', item: null, category: '소스·양념', location: null, text: text };
    if (/^(?:돈|식비|생활비)(?:을|를)? ?(?:아끼|줄이)(?:려면|는 ?법|는 ?방법)(?: ?(?:어떻게 ?해|알려 ?줘))?$/.test(t)) return '식비 줄이는 법';
    // '바나나 안 필요해'·'세제 필요 없어'·'(장보기에 있는) 바나나는 됐어': 담지 않고 빼요
    if ((m = /^(.+?)(?:은|는|이|가|도)? ?(?:이제 ?|이젠 ?|더 ?|더는 ?)?(?:안 ?필요해|필요 ?없(?:어|어졌어|대|네|겠다|을 ?것 ?같아))(?:요)?$/.exec(t)) && !/^(?:이제|이젠|더|더는|그거|이거|그건|이건)$/.test(m[1]) && !ASIDE.test(m[1]) && !/ \S*(?:먹|버릴|살|쓸|얼릴|넣|담|씻|살려)\S*$/.test(m[1]) && (foodWord(m[1]) || wareName(m[1], ctx) || (ctx.nonFood || []).indexOf(m[1]) >= 0 || onList(m[1]))) return onList(m[1]) || ownsFood(m[1], ctx) ? m[1] + ' 안 사도 돼' : { intent: 'shop-remove', names: [m[1]], text: text };
    if ((m = /^(.+?)(?:은|는|이|가|도)? ?(?:(?:집에 ?)?있더라|집에 ?있었어|됐어)(?:요)?$/.exec(t)) && onList(m[1])) return m[1] + ' 안 사도 돼';
    if (/^(?:이제 ?)?(?:쓸 ?일이? ?없어|필요 ?없어)(?:요)?$/.test(t)) return { intent: 'chat', kind: 'which', example: '두부 쓸 일이 없어', text: text };
    if (asideSay(t, ctx)) return { intent: 'chat', kind: 'aside', text: text };
    // '휴지가 없어': 조사까지 이름으로 담지 않게
    if ((m = /^(물|.+?)(?:이|가) (없어|떨어졌어)(?:요)?$/.exec(t)) && !foodWord(m[1] + '이') && !foodWord(m[1] + '가') && (m[1] === '물' || (ctx.nonFood || []).indexOf(m[1]) >= 0 || wareName(m[1], ctx))) return m[1] + ' ' + m[2];
    // 인사: 재료 이름으로 담지 않고('나 왔어' → '나') 인사로 답해요
    var greet = /^새해 ?(?:복 ?)?(?:많이 ?)?(?:받아|받으세|받으셔|받으십시오|축하해)(?:요)?$|^(?:해피|헤피) ?뉴 ?이어$|^근하신년$/.test(t) ? 'newyear' : /^메리 ?크리스마스$|^즐거운 ?(?:크리스마스|성탄절)/.test(t) ? 'xmas' :
      /^(?:즐거운|행복한|풍성한) ?(?:설날|설|추석|한가위|명절)(?: ?(?:보내|되)(?:세요|요|렴)?)?$|^(?:설날|추석|명절) ?잘 ?(?:보내|쇠)(?:세요|요)?$/.test(t) ? 'holiday' :
      /^(?:나 ?|저 ?|이제 ?|지금 ?)?(?:(?:학교 ?|회사 ?|잘 ?)?다녀 ?왔(?:어|습니다)|집에 ?왔(?:어|습니다)|집에 ?도착했어|퇴근했(?:어|습니다))(?:요)?$|^(?:나|저) ?왔(?:어|습니다)(?:요)?$/.test(t) ? 'home' :
      /^(?:나 ?|저 ?)?(?:다녀 ?올게|다녀 ?오겠습니다|나갔다 ?올게|출근할게|갔다 ?올게)(?:요)?$/.test(t) ? 'away' : null;
    if (greet) return { intent: 'chat', kind: greet, text: text };
    // '집에 왔어 우유 샀어': 인사는 떼고 뒷말만 들어요
    if ((m = /^(?:(?:나 ?|이제 ?|지금 ?)?(?:다녀 ?왔어|집에 ?왔어|퇴근했어)|나 ?왔어)(?:요)? (.+)$/.exec(t))) return m[1];
    if (/^오늘 ?(?:저녁에? ?|점심에? ?|아침에? ?)?먹을 ?(?:거|것|게|음식)(?: ?(?:뭐 ?)?(?:있어|있지|있나|없어|없나))?$/.test(t)) return '오늘 뭐 먹지';
    if (/^국 ?끓일 ?(?:거|것|재료)(?: ?(?:뭐 ?)?있어)?$/.test(t)) return '국 뭐 끓이지';
    if (/^(?:남은 |식은 )?(?:찬밥|식은 ?밥|남은 ?밥) (?:처리|활용|요리)(?:법|하기|하려면|해야 ?(?:돼|해))?$/.test(t)) return '밥으로 뭐 해 먹지';
    if (/^(?:냉장고|냉장실|냉동실)(?:가|이)? (?:너무 |거의 )?(?:꽉|가득) ?(?:찼어|찼네|차 ?있어|찬 ?것 ?같아)$/.test(t)) return '빨리 먹어야 하는 거 뭐 있어';
    if (/^주문 ?(?:한 ?거 ?)?취소(?:했어|됐어|했네|함)?$/.test(t)) return { intent: 'order-cancel', names: [], text: text };
    // '러스크 만드는 법' → 그 말로 끝나는 요리가 딱 하나면 그 요리로
    if ((m = /^(\S{2,}) (?:만드는|하는) ?(?:법|방법)(?: ?(?:알려 ?줘|뭐야|보여 ?줘))?$/.exec(t)) && !foodWord(m[1])) {
      var all = ctx.allRecipes || [], end = all.filter(function (r) { return r.name.slice(-m[1].length - 1) === ' ' + m[1]; });
      if (end.length === 1 && !all.some(function (r) { return normalize(r.name) === normalize(m[1]); })) return end[0].name + ' 만드는 법';
    }
    // 마트에 갈 때와 막 도착했을 때는 살 것 목록을 보여 줘요('마트 다녀왔어'는 재료 넣기)
    if (/^(?:(?:이제 |지금 |나 )?(?:장 ?보러|마트(?:에)?|시장(?:에)?) (?:가자|가야지|가야겠다|갈게|간다|갈 ?거야|가려고)|(?:지금 |나 )?마트(?:에)? ?(?:왔어|도착(?:했어)?|이야|야))$/.test(t)) return { intent: 'nav', view: 'shopping', text: text };
    if (/^(?:지금 |나 )?(?:마트|시장|장 ?보러)(?:에)? 가는 ?(?:중(?:이야)?|길(?:이야)?)$/.test(t)) return '뭐 사지'; // 가는 길에는 살 것을 읽어 줘요
    if (/^(?:제일|가장) (?:빨리|금방) (?:되는|만드는|할 ?수 ?있는) ?(?:요리|거|것|메뉴)(?: ?(?:뭐야|뭐 ?있어|추천(?:해 ?줘)?))?$/.test(t)) return '빨리 되는 요리';
    // 요리 이름을 줄여 말한 것('카레'→'카레라이스')과 먹어 본 소감
    if ((m = /^(\S{2,}?)(?:은|는|이|가)? ((?:몇 ?분|얼마나) ?걸려|\d+ ?인분|만드는 ?(?:법|방법)|레시피|어떻게 ?(?:만들어|해)|(?:.*했는데 |먹었는데 |해 ?먹었는데 )?(?:맛있었어|맛있더라|최고였어|별로였어|별로더라|맛없었어)|다시는? 안 ?(?:해|해 ?먹어|먹어|할래))$/.exec(t))) {
      var dish = (ctx.allRecipes || []).filter(function (r) { return normalize(r.name) === normalize(m[1]); })[0], short = !dish && !(ctx.items || []).some(function (it) { return normalize(it.name) === normalize(m[1]); }) &&
        (ctx.allRecipes || []).filter(function (r) { return r.name.indexOf(m[1]) === 0 && /^(?:라이스|덮밥|밥)$/.test(r.name.slice(m[1].length)); })[0];
      dish = dish || short;
      if (dish && /맛있|최고/.test(m[2])) return { intent: 'confirm', cmd: { intent: 'fav', name: dish.name, on: true }, text: text };
      if (dish && /별로|맛없|다시/.test(m[2])) return { intent: 'confirm', cmd: { intent: 'hide', name: dish.name, on: true }, text: text };
      if (short) return short.name + ' ' + (/걸려/.test(m[2]) ? '몇 분 걸려' : /인분/.test(m[2]) ? m[2] : '만드는 법');
    }
    if (!(m = /^(\S+) (.+)$/.exec(t))) return null;
    w = foodWord(m[1]) ? m[1] : m[1].replace(/(?:은|는|이|가|을|를)$/, '');
    if (!foodWord(w)) return null;
    // 싸 주거나 갖다준 것은 쓴 거예요(냉장고에 더하지 않게). '할머니가 보냈어'·'옆집에서 갖다 줬어'는 받은 것이라 그대로 둬요
    var AMT = '((?:(?:[0-9.]+|한|두|세|네|다섯|여섯|하나|둘|셋|반) ?(?:개|알|팩|봉지|봉|모|병|통|단|장|마리|그램|g|킬로|kg)?|다|전부) )?', gone;
    if ((gone = new RegExp('^' + AMT + '(?:\\S+(?: \\S+)? ?(?:에|로|때|한테|께|에게) )?(?:도시락 )?싸 ?(?:줬어|보냈어|갔어|드렸어)$').exec(m[2])) && !/에서 /.test(m[2])) return w + ' ' + (gone[1] || '') + '도시락에 넣었어';
    if ((gone = new RegExp('^' + AMT + '(\\S+?)(?:네 ?집에|집에|네에|에게|한테|께|에) (?:갖다 ?|가져다 ?|택배로 ?)?(?:줬어|드렸어|보냈어|보내 ?(?:줬어|드렸어)|부쳤어)$').exec(m[2])) && !/^(?:냉장고|냉동실|냉장실|김치냉장고|실온|베란다|통|봉지|집|우리)$/.test(gone[2])) return w + ' ' + (gone[1] || '') + gone[2] + ' 줬어';
    if (/^(?:다시 |도로 )?(?:냉장고|냉동실|냉장실|김치냉장고)에 (?:다시 |도로 )?넣어 ?줬어$/.test(m[2])) return w + ' ' + m[2].replace(/넣어 ?줬어$/, '넣었어');
    // 접시에 담거나 상에 올린 것만으로는 얼마나 먹었는지 몰라요
    if (/^(?:(?:예쁜 |큰 )?(?:접시|그릇|쟁반)에 (?:예쁘게 )?(?:담았어|담아 ?(?:놨어|뒀어|냈어))|(?:제사상|차례상|밥상|식탁|상)에 (?:올렸어|올려 ?(?:놨어|뒀어)))$/.test(m[2]) && ownsFood(w, ctx)) return { intent: 'keep-as-is', names: [w], text: text };
    if (/^하나만 (?:남겨|남기고 ?빼) ?줘$/.test(m[2]) && ownsFood(w, ctx)) return w + ' 하나만 남았어';
    if (/^(?:[0-9.]+|한|두|세|네|다섯|여섯|반) ?[가-힣]{1,2}(?:이|가)?(?:나|이나)? 있네$/.test(m[2])) return w + ' ' + m[2].replace(/이?나 있네$/, ' 있네').replace(/있네$/, '있어');
    if (!ownsFood(w, ctx)) return null;
    if (/^(?:(?:좀|꽤|아직) )?(?:많아|많네|많이 남았어|남아 ?돌아|남아 ?도네|넘쳐|처치 ?곤란(?:이야)?)$/.test(m[2])) return w + ' 너무 많아';
    if ((k = /^((?:오늘|내일|모레|이따|나중에|주말에)(?: ?(?:아침|점심|저녁)에?)? )?쓸 ?(?:거야|거예|거임|예정이야)$/.exec(m[2]))) return w + ' ' + (k[1] || '') + '먹을 거야';
    if (/^(?:집에 ?|냉장고에 ?)?(?:있더라|있더라고|있네|있던데)$/.test(m[2])) return w + ' 집에 있어';
    if (/^(?:다 )?(?:갈았어|갈아 ?(?:놨|뒀)어)$/.test(m[2])) return { intent: 'keep-as-is', names: [w], text: text };
    if (/^(?:(?:화분|마당|텃밭|밭|베란다|흙)에(?:다가?)? )?(?:심었어|심어 ?(?:놨|뒀)어)$/.test(m[2])) return { intent: 'item-remove', names: [w], text: text };
    return null;
  }

  /** 하려다 만 일·가정한 말·꿈 이야기를 '안 했다'로 바꿔요('두부 버릴걸 그랬어' → '두부 안 버렸어'). 없으면 null */
  function undoneTalk(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[?？.!~ ]+$/, '').replace(/요$/, '').trim(), m;
    if (!ctx || !ctx.presets || t.length > 40) return null;
    if ((m = /^(.+?)(?:은|는|을|를)? 몇 ?(?:개|모|팩|봉지|덩이|마리|장) ?(?:녹였|해동했)(?:어|지|나|더라)$/.exec(t)) && foodList(m[1], ctx)) return m[1] + ' 언제 녹였어';
    if ((m = /^(?:누구 |혹시 )?(.+?)(?:은|는|을|를)? (?:누구 )?버릴 ?사람(?: ?있어| ?없어| ?없나| ?있나)?$/.exec(t)) && foodList(m[1], ctx)) return m[1] + ' 버릴까';
    // '친구가 두부 버렸대': 우리 집 것인지 친구네 것인지 몰라서 먼저 물어봐요
    if ((m = /^(?:내 |제 )?(?:친구|동료|선배|후배|직장 ?동료|회사 ?사람)(?:가|이|네가|네는)? (.+?)(?:은|는|을|를|이|가)? (?:다 )?(먹었|버렸|얼렸|썼|뜯었)대$/.exec(t)) && foodList(m[1], ctx)) {
      var told = parseVoiceCommand(m[1] + ' ' + m[2] + '어', ctx);
      return told && /^(?:eat|waste|freeze|opened)$/.test(told.intent) ? { intent: 'confirm', cmd: told, text: text } : m[1] + ' 있어?';
    }
    if ((m = /^(.+?)(?:은|는|을|를|이|가)? 버릴 ?줄 ?(?:은 )?몰랐(?:어|네|는데)$/.exec(t)) && foodList(m[1], ctx)) return m[1] + ' 버릴까';
    // [한 말, 할 말(ㄹ), 한 것(ㄴ), 바꿀 말]
    var V = [['먹었', '먹을', '먹은', '안 먹었어'], ['버렸', '버릴', '버린', '안 버렸어'], ['샀', '살', '산', '안 샀어'], ['썼', '쓸', '쓴', '안 썼어'], ['얼렸', '얼릴', '얼린', '안 얼렸어'], ['뜯었', '뜯을', '뜯은', '안 뜯었어']];
    if (/뜯은 ?거 ?아니야$|산 ?적(?:이|은)? ?없/.test(t)) return null; // 뜯은 표시를 지우는 말로 이미 알아들어요
    for (var i = 0; i < V.length; i++) {
      var p = V[i][0], l = V[i][1], n = V[i][2];
      m = new RegExp('^(?:꿈에서 |꿈에 )(?:내가 )?(.+?)(?:은|는|을|를|이|가)? (?:다 )?' + p + '(?:어|다|는데.*)$').exec(t) ||
        new RegExp('^(?:만약에?|만일에?|혹시) (?:내가 )?(.+?)(?:은|는|을|를|이|가)? (?:다 )?' + p + '(?:으면|다면|다고 ?하면|더라면)(?: .*)?$').exec(t) ||
        new RegExp('^(.+?)(?:은|는|을|를|이|가)? (?:다 )?(?:' + p + '(?:다 ?치고|다고 ?(?:했는데|한 ?거|그랬는데) ?(?:아니야|아니었어|아냐|거짓말이야|안 ?했(?:어|대))|으면 (?:큰일 ?날|어쩔|아까울|후회할) ?뻔(?:했어)?)' +
          '|' + l + ' ?(?:거였어|거였는데|예정이었어|생각이었어|(?:걸|껄) ?그랬(?:어|나|네)|(?:시간|틈|새|겨를)(?:이|가|도)? ?없었어|필요 ?(?:가|는|도)? ?없었어)' +
          '|' + n + ' ?(?:적(?:이|은)? ?없(?:어|는데)|(?:거|것|게) ?아니었어))$').exec(t);
      // 잘못 적은 기록을 바로잡는 말은 '안 했다'보다 이쪽이 맞아요
      if (m && i < 2 && /다고 ?(?:했|한|그)/.test(t) && !/^(?:만약|만일|혹시|꿈)/.test(t) && foodList(m[1], ctx)) return m[1] + ' ' + n + ' 거 아니야';
      if (m && foodList(m[1], ctx)) return m[1] + ' ' + V[i][3];
    }
    if ((m = /^(.+?)(?:은|는|을|를)? 뜯을 ?필요 ?(?:가|는|도)? ?없어$/.exec(t)) && foodList(m[1], ctx)) return m[1] + ' 안 뜯었어';
    return null;
  }

  /** 요리 이름을 넣어 물어본 말: '된장찌개 언제 먹었어'·'된장찌개 몇 번 먹었어'는 요리한 일이 아니라 기록을 묻는 말이에요 */
  function dishAskTalk(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[?？.!~ ]+$/, '').replace(/요$/, '').trim(), m;
    if (!ctx || !ctx.presets || t.length > 40) return null;
    var DAY = '((?:오늘|내일|모레|글피|(?:이번 ?주 |다음 ?주 )?[월화수목금토일]요일|(?:\\d{1,2}월 ?)?\\d{1,2}일|주말)(?:에|은|는)? ?(?:(?:아침|점심|저녁)(?:에|은|는|으로)? ?)?)';
    var real = function (x) { return dishNamed(x, ctx) ? (ctx.allRecipes || ctx.recipes).filter(function (r) { return normalize(r.name) === normalize(x); })[0].name : null; }, d;
    var ATE = '(?:(?:해|만들어|끓여) ?)?(?:먹었|했|만들었|끓였)';
    var WHEN = '(?:(?:마지막으로|저번에|지난번에|최근에|요즘|그동안|지금까지|보통|대체|도대체|우리|내가) )*';
    if ((m = new RegExp('^' + WHEN + '(.+?)(?:은|는|을|를)? ' + WHEN + '(?:(언제|며칠 ?전에|얼마 ?전에) ' + WHEN + ATE + '(?:어|지|더라|나|을까|던가)|(몇 ?번|얼마나 ?자주|자주|얼마나 ?많이) ' + WHEN + '(?:' + ATE + '(?:어|지|더라|나|을까)|(?:해 ?)?먹(?:어|나|지|는 ?편이야))|(?:얼마 ?만에) (?:해 ?)?먹(?:는 ?(?:거야|거지|건가)|었어|었지)|(?:해 ?)?(?:먹은|만든|끓인) ?지 (?:얼마나 ?|며칠 ?|오래 ?)?(?:됐|된)(?:어|지|나|거야| ?거야|더라)|(?:최근에|어제|요즘|이번 ?주에|이번 ?달에|그저께) ' + ATE + '(?:나|던가|었나|을까))$').exec(t)) && (d = real(m[1])) &&
      !(ctx.items || []).some(function (it) { return normalize(it.name) === normalize(d); })) return { intent: 'record-ask', kind: 'cook', q: /몇 ?번|자주|많이/.test(t) ? 'count' : 'when', name: d, names: [d], span: null, text: text };
    if ((m = /^(.+?)(?:은|는|을|를)? 누가 (?:제일 |가장 )?(?:좋아(?:해|하지|하더라|했지)|싫어(?:해|하지)|만들었(?:어|지)|했(?:어|지)|끓였(?:어|지))$/.exec(t)) && (d = real(m[1]))) return { intent: 'recipe', recipeId: (ctx.allRecipes || ctx.recipes).filter(function (r) { return r.name === d; })[0].id, name: d, read: false, text: text };
    // '5일 저녁에 된장찌개 먹기로 했어'·'토요일에 손님 오니까 잔치국수 할 거야': 앞으로 할 일
    if ((m = new RegExp('^' + DAY + '(?:(?:손님|친구|부모님|엄마|아이|애들|시댁|언니|동생) ?(?:이|가|들이)? ?(?:오니까|와서|오셔서|오시니까|온다고 ?해서) )?(.+?)(?:을|를)? (?:(?:해|만들어) ?)?(?:먹기로|하기로|만들기로|끓이기로|먹으려고|하려고|할 ?거야|해야 ?돼|해야지)(?: ?했어| ?했지| ?했는데| ?해)?$').exec(t)) && (d = real(m[2])) && /기로|려고|오니까|와서|오셔서|오시니까|해서/.test(t)) return m[1].trim() + ' ' + d + ' 해 먹을 거야';
    if ((m = new RegExp('^' + DAY + '(.+?) ?말고 (?:다른 ?(?:거|것|요리|메뉴))(?:로| ?먹자| ?먹을래| ?해 ?줘| ?추천해 ?줘)?$').exec(t)) && (d = real(m[2]))) return (/주말/.test(m[1]) ? '토요일' : m[1].replace(/에 ?$/, '').trim()) + (/아침|점심|저녁/.test(m[1]) ? '' : ' 저녁') + ' 다른 거로 바꿔 줘';
    // '오늘 저녁은 치킨이었어': 이미 먹은 일
    if ((m = /^((?:오늘|어제|그저께) (?:아침|점심|저녁))(?:은|는|에|에는)? (\S.*?)(?:이었|였)어$/.exec(t)) && !/^(?:뭐|무엇|뭘|별로|그냥|최고|엉망|꽝|굿|맛)/.test(m[2])) return /치킨|피자|햄버거|버거|족발|보쌈|짜장면|짬뽕|탕수육|초밥|마라탕|배달|외식/.test(m[2]) && !real(m[2]) && !(ctx.items || []).some(function (it) { return normalize(it.name) === normalize(m[2]); }) ? m[2] + ' 시켜 먹었어' : m[1] + '에 ' + m[2] + ' 먹었어';
    if ((m = /^(.+?)(?:은|는|의)? 칼로리(?:가|는)? ?(?:얼마(?:야|지|나 ?돼|예|나)|몇(?:이야)?|높아|높나|어떻게 ?돼|많아)$/.exec(t)) && real(m[1])) return m[1] + ' 칼로리';
    return null;
  }

  /** 물어본 말인데 물음표가 없으면 한 일로 적히던 것. 이미 답할 줄 아는 물음으로 바꿔요. 없으면 null */
  function wonderTalk(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[?？.!~ ]+$/, '').replace(/요$/, '').trim(), m;
    if (!ctx || !ctx.presets || t.length > 40 || !(m = /^(?:(?:내가|나|엄마가|아빠가|남편이|아내가|누가|우리가) )?(.+?)(?:은|는|을|를|이|가)? ((?:다 |벌써 |이미 |언제 |언제까지 |왜 |얼마나 |어떻게 |어제 |오늘 |미리 )*)(버|녹|해동|사야|먹으면|썼|쓴|얼렸|뜯었)(.*)$/.exec(t))) return null;
    var x = m[1], how = m[2], v = m[3], r = m[4], MAY = '(?:괜찮(?:나|아|을까)|되나|될까|돼|되려나|안 ?되나|안 ?될까|상관 ?없(?:나|어|을까))$', MUST = '(?:돼|해|되나|하나|될까|할까|되지|하지|하는 ?거 ?(?:아니야|아닌가|아냐|맞아|맞나))$';
    var may = new RegExp('^ ?' + MAY), must = new RegExp('^ ?' + MUST);
    if (!foodList(x, ctx)) return null;
    if (v === '버' && (/^릴 ?(?:때 ?(?:가 ?)?(?:됐|된 ?거)(?:나|지|어|을까| ?같아| ?아니야)|만 ?(?:해|한가|하지|할까)|수 ?있(?:어|나|을까)|필요 ?(?:가 ?)?있(?:어|나|을까)|까 ?말까|지 ?말지(?: .*)?)$/.test(r) || /^려도/.test(r) && may.test(r.slice(2)) || /^려야/.test(r) && must.test(r.slice(2)))) return foodList(x, ctx).length > 1 ? { intent: 'item-ask', ask: 'keep', names: foodList(x, ctx), text: text } : x + ' 버릴까';
    if (v === '녹' || v === '해동') {
      var tail = v === '녹' ? r.replace(/^(?:여|일)/, function (c) { return c === '여' ? '해' : '할'; }) : r;
      if (/^해도/.test(tail) && may.test(tail.slice(2)) || /^해야/.test(tail) && must.test(tail.slice(2)) || /^할 ?(?:때 ?(?:됐|된)(?:나|지|어)|까 ?말까|지 ?말지(?: .*)?|수 ?있(?:어|나|을까)|필요 ?(?:가 ?)?있(?:어|나|을까))$/.test(tail) || /언제|어떻게/.test(how) && /^(?:해|할까|하지|하면 ?돼)$/.test(tail)) return { intent: 'kitchen-ask', names: foodList(x, ctx).slice(0, 1), kind: 'thaw', text: text };
    }
    if (v === '사야' && (/언제까지/.test(how) && must.test(r) || /^ ?(?:하는|되는) ?거 ?(?:아니야|아닌가|아냐|맞나)$/.test(r))) return x + ' 사야 되나';
    if (v === '먹으면' && /^ ?(?:큰일 ?나|탈 ?나|배탈 ?나|어떻게 ?돼|아깝지|죽어|위험해|위험하지|안 ?되나|안 ?되겠지)$/.test(r)) return x + ' 먹어도 돼';
    if (v === '썼' && /왜/.test(how) && /^(?:어|지|대)$/.test(r)) return x + ' 왜 먹었어';
    if (v === '썼' && /^(?:나|던가|을까)$/.test(r)) return x + ' 다 먹었나';
    if (v === '얼렸' && /얼마나/.test(how) && /^(?:어|지|나)$/.test(r)) return x + ' 언제 얼렸어';
    if (v === '뜯었' && (/얼마나/.test(how) && /^(?:어|지|나)$/.test(r) || r === '나' && t !== x + ' 뜯었나')) return x + ' 뜯었나';
    return null;
  }

  /** 장 볼 때 하는 말. 문자열이면 다시 읽을 말, 객체면 그대로 할 일이에요. 바꿀 것이 없으면 null */
  function cartTalk(text, ctx) {
    var t = String(text || '').replace(/\s+/g, ' ').replace(/[?？.!~ ]+$/, '').replace(/요$/, '').trim(), m;
    if (!ctx || !ctx.presets || t.length > 50) return null;
    // '마트에서 두부랑 우유 사고 8천원 냈어'·'계란 한 판에 7천원 줬어' → 산 것과 값을 같이 적어요
    var WON = '((?:[0-9][0-9,]*|[0-9]*[일이삼사오육칠팔구십백]*[만천백](?: ?[0-9일이삼사오육칠팔구십백]+[천백])?)(?:만|천)? ?원)';
    if ((m = new RegExp('^((?:\\S*(?:마트|시장|가게|슈퍼|편의점)에서 )?)(.+?)(?:을|를)? ?(?:사고|사서|샀고) (?:총 |다 ?해서 )?' + WON + ' ?(?:냈어|썼어|줬어|나왔어|결제했어|들었어)$').exec(t)) && foodList(m[2], ctx)) return m[1] + m[2] + ' ' + m[3] + '에 샀어';
    if ((m = new RegExp('^((?:\\S*(?:마트|시장|가게|슈퍼|편의점)에서 )?)(\\S+(?: (?:[0-9]+|한|두|세|네|다섯) ?(?:개|판|팩|봉지|모|단|통|병|마리|근|박스|망))?)에 ' + WON + ' ?(?:줬어|냈어|주고 ?샀어)$').exec(t)) && foodList(m[2].split(' ')[0], ctx)) return m[1] + m[2] + ' ' + m[3] + '에 샀어';
    // '근데 두부 사야 돼'·'5일에 우유 필요해'·'나 간장 떨어졌어': 앞말은 살 것 이름이 아니에요
    var NEED = '((?:꼭 |빨리 |좀 |얼른 )?(?:사야|사 ?와야|사다 ?줘|사 ?와|사자|살래|필요|떨어졌|떨어져|다 떨어|없어|담아|추가해|적어|주문해야|시켜야).*)$';
    var known = function (w) { return !!foodList(w, ctx) || (ctx.nonFood || []).indexOf(w) >= 0; };
    if ((m = /^(?:근데 |아 ?맞다 |나 )?(.+?)(?:을|를|은|는)? (?:사야|살) ?(?:돼|해|하나|되나|까) ?(?:말아|말까|말아야 ?(?:돼|하나))$/.exec(t)) && known(m[1])) return m[1] + ' 사야 되나';
    var LEAD = /^(?:근데|그런데|그리고|그럼|아 ?맞다|맞다|아 ?참|아|나|나는|난|배고파|큰일 ?났다|큰일이다|꼭|빨리|얼른|이따가?|나중에|퇴근 ?길에|퇴근하고|퇴근하면서|(?:집에 )?(?:오는|가는) ?길에|(?:집에 )?오면서|세일할 ?때|세일하면|(?:엄마|아빠|남편|아내|언니|누나|오빠|형|동생|여보|자기)(?:한테|야)|(?:이번 ?주 |다음 ?주 )?[월화수목금토일]요일에|(?:\d{1,2}월 ?)?\d{1,2}일에) (.+)$/;
    if (new RegExp(' ' + NEED).test(t)) {
      var led = t, one = null;
      while ((one = LEAD.exec(led)) && new RegExp('^\\S.* ' + NEED).test(one[1])) led = one[1];
      if (led !== t && !/^(?:꼭|빨리|얼른|좀) /.test(led)) return led;
    }
    if ((m = /^(.+?)(?:이|가|은|는)? 없어서 ?못 ?(?:했어|만들었어|해 ?먹었어|끓였어|넣었어)$/.exec(t)) && known(m[1])) return m[1] + ' 없어';
    if ((m = /^(.+?)(?:을|를|은|는)? (?:시킬|주문할|살) ?(?:거야|게|래|건데)$/.exec(t)) && known(m[1]) && !(ctx.allRecipes || ctx.recipes || []).some(function (r) { return normalize(r.name) === normalize(m[1]); }) && !/치킨|피자|햄버거|족발|보쌈|짜장|짬뽕|탕수육|초밥|회$/.test(m[1])) return m[1] + ' 사야 돼';
    // '세제 주문했어': 먹는 것이 아니니 배달 음식이 아니에요
    if ((m = /^(\S+?)(?:을|를|은|는)? (?:다 ?|방금 ?|또 ?)?(?:시켰|주문했)(?:어|다|지)$/.exec(t)) && (ctx.nonFood || []).indexOf(m[1]) >= 0) return m[1] + ' 샀어';
    if ((m = /^(.+?)(?:을|를|은|는)? (?:(?:외|친)?할머니|할아버지|이모|고모|삼촌|외삼촌|친구|시댁|친정|처가|부모님|장모님|시어머니)(?:가|이|께서|에서)? ?(?:보내|챙겨|싸) ?(?:줬어|주셨어|왔어)$/.exec(t))) return m[1] + ' 받았어';
    // '세제 사야 하는데'·'우유 사야 되는데 깜빡했어'
    if ((m = /^(.+?) 사야 ?(?:하|되|돼)(?:는데|거든|던데)(?:요)?(?: (?:자꾸 |또 |맨날 |계속 )?(?:깜빡|까먹|잊)\S*)?$/.exec(t))) return m[1] + ' 사야 돼';
    if ((m = /^(\S+) (?:아무거나|아무 ?거|뭐든|적당히|대충)(?: ?좀)? (?:사야 ?(?:돼|해|겠다|지)|담아 ?줘|사다 ?줘)$/.exec(t))) return m[1] + ' 사야 돼';
    // '우유 샀으니까 지워 줘': 산 것이지 버린 것이 아니에요
    if ((m = /^(\S+?)(?:은|는|이|가|을|를)? (?:샀으니까?|샀으니깐|사 ?왔으니까?|샀어) (?:목록에서 |장보기에서 )?(?:지워|빼|삭제해) ?(?:줘|주세요|도 ?돼)$/.exec(t)) && foodList(m[1], ctx)) return m[1] + ' 샀어';
    if (/^(?:내가 |우리가 )?(?:자주|늘|항상|맨날|매번|주로|보통) (?:사는|사던|산|사 ?먹는) ?(?:거|것|재료|것들|거들)(?:들)?(?:는|은|를|을)?(?: ?(?:좀 |다 |전부 )?(?:뭐야|뭐지|뭐더라|뭐 ?있어|보여 ?줘|알려 ?줘|추천해 ?줘|담아 ?줘|넣어 ?줘|추가해 ?줘))?$/.test(t)) return { intent: 'often-ask', text: text };
    if (/^(?:마지막으로|마지막에|저번에|지난번에|저번|지난번)(?: ?(?:장 ?본|산|샀던|사 ?온|담은))? ?(?:거|것|재료)?(?:들)?(?:이랑|랑|하고|처럼|대로|은|는|을|를)? ?(?:그대로 |똑같이 |또 |다시 |다 |전부 )+(?:좀 )?(?:담아|넣어|추가해|사) ?(?:줘|주세요|야 ?돼)$/.test(t) ||
      /^(?:마지막으로|마지막에|저번에|지난번에|저번|지난번) (?:(?:장 ?본|산|샀던|사 ?온) ?(?:거|것|재료)(?:들)?(?:는|은)? ?(?:뭐야|뭐지|뭐였지|뭐였어|보여 ?줘|알려 ?줘|담아 ?줘)|뭐 ?(?:샀(?:어|지|더라)|사 ?왔(?:어|지|더라)))$/.test(t)) return { intent: 'last-shop', text: text };
    if (/^(?:장보기|장 ?보는 ?데|이거|목록|살 ?거)(?: ?목록)?(?:은|는|이|에)? ?(?:총|다|다 ?해서|전부|모두) ?(?:얼마|몇 ?원)\S{0,2}(?: ?(?:들까|들어|나올까|나와|될까|돼))?$/.test(t) || /^장 ?보는 ?데 얼마(?:나)? (?:들까|들어|드나|들지)$/.test(t)) return { intent: 'shop-cost', text: text };
    if ((m = /^(\S+?)(?:은|는|이|가)? (?:보통 |요즘 )?얼마쯤 ?(?:해|하지|하나|할까|돼|될까)$/.exec(t)) && foodList(m[1], ctx)) return m[1] + ' 얼마야';
    if ((m = /^마지막으로 (\S+?)(?:을|를)? 언제 ?(샀|사 ?왔|먹었)(?:어|지|더라)$/.exec(t) || /^마지막으로 (산|먹은) (\S+?)(?:은|는|이|가)? 언제(?:야|지|였지|였어|더라|였더라)$/.exec(t))) {
      var lastW = /^(?:산|먹은)$/.test(m[1]) ? m[2] : m[1];
      if (foodList(lastW, ctx)) return lastW + ' 언제 ' + (/^먹/.test(lastW === m[2] ? m[1] : m[2]) ? '먹었어' : '샀어');
    }
    // '우유 보통 며칠 만에 다 먹어'·'우유 다 먹는 데 며칠 걸려': 먹었다는 말이 아니라 물어본 말이에요
    var HOWMANY = '(?:며칠|몇 ?일|얼마(?:나)?)', AMT = '(?: (?:한|1) ?(?:통|판|팩|개|봉지|단|모|병|박스|포대))?(?:은|는|을|를|이|가)?';
    if (((m = new RegExp('^(\\S+?)(?:은|는|을|를|이|가)?' + AMT + ' (?:보통 |대충 |평소에 |우리 ?집은? )?(?:' + HOWMANY + ' ?(?:만에|이면|면|동안) (?:다 )?먹(?:어|지|나|었어|었지|더라|을까)|(?:다 )?먹는 ?데(?:에)? (?:보통 |대충 )?' + HOWMANY + ' ?(?:정도 )?(?:걸려|걸리지|걸리나|걸릴까|걸렸어|들어)|얼마나 빨리 (?:다 )?먹(?:어|지|나))$').exec(t)) ||
      (m = new RegExp('^(\\S+?) (?:한|1) ?(?:통|판|팩|봉지|단|모|병|박스|포대)(?:은|는|을|를|이|가)? (?:보통 |대충 )?' + HOWMANY + ' (?:먹어|먹지|먹나)$').exec(t))) && foodList(m[1], ctx)) return { intent: 'eat-pace', names: foodList(m[1], ctx).slice(0, 1), text: text };
    if ((m = /^(\S+?)(?:은|는|이|가)? (?:보통 )?(?:며칠|몇 ?일|얼마) ?만에 (?:상해|상하지|상하나|쉬어|썩어)$/.exec(t)) && foodList(m[1], ctx)) return m[1] + ' 얼마나 가';
    if (/^(?:(?:이번 ?주|다음 ?주|이번) )?(?:주말|토요일|일요일|월요일|화요일|수요일|목요일|금요일|모레|이따가?|저녁에|퇴근하고)(?:에)? (?:장 ?보러|마트|장 ?보러 ?마트) ?(?:에 ?)?(?:갈 ?(?:거야|건데|게|래|까)|가야 ?(?:지|돼|해|겠다)|가려고)$/.test(t) || /^(?:살 ?거 |장보기에 )?(?:뭐 )?(?:빠뜨린|빠트린|빼먹은|빠진) ?(?:거|것|건) ?(?:없나|없어|없지|있나|있어)$/.test(t)) return '뭐 사야 돼';
    return null;
  }

  function plainHome(text, ctx) {
    var t = String(text).trim().replace(/[.!~]+$/, '').replace(/요$/, ''), m, w;
    var moon = monthWord(text, ctx);
    if (moon) return moon;
    var hmt = homeTalk(text, ctx);
    if (hmt) return hmt;
    var crt = cartTalk(text, ctx);
    if (crt && crt !== text) return crt;
    var und = undoneTalk(text, ctx);
    if (und && und !== text) return und;
    var wnd = wonderTalk(text, ctx);
    if (wnd && wnd !== text) return wnd;
    var dat = dishAskTalk(text, ctx);
    if (dat && dat !== text) return dat;
    var spa = spanAsk(text, ctx);
    if (spa) return spa;
    var duo = t.length <= 40 && duoAsk(t, text, ctx);
    if (duo) return duo;
    if (!ctx || !ctx.presets || /[?？]/.test(text) || t.length > 40) return null;
    var daily = roomSay(t, text, ctx);
    if (daily) return daily;
    if ((m = /^(\S+?)(?:은|는|을|를)? ?(?:어떻게 ?(?:썰어|썰지|썰면 ?돼|썰어야 ?(?:돼|해)|자르지|잘라야 ?(?:돼|해))|(?:써는|자르는|채 ?써는|썰기) ?(?:법|방법)?(?:은|이|을)?(?: ?(?:좀 )?(?:알려 ?줘|뭐야|가르쳐 ?줘))?)$/.exec(t)) && !/(?:안|못)$/.test(m[1]) &&
      ctx.presets.some(function (p) { return [m[1], t.split(' ')[0]].some(function (x) { return p.name === x || (p.aliases || []).indexOf(x) >= 0; }); })) {
      var whole = t.split(' ')[0];
      return { intent: 'wash-how', cut: true, names: [ctx.presets.some(function (p) { return p.name === whole || (p.aliases || []).indexOf(whole) >= 0; }) ? whole : m[1]], text: text };
    }
    t = t.replace(/^(손님(?:들)?(?:이|들이)? ?(?:와서|오셔서|왔길래)|손님상에|손님(?:들)?(?:한테|께)) (\S+) /, '$2 $1 ');
    m = /^(\S+?)(?:은|는|을|를|이|가)? (.+)$/.exec(t);
    if (!m || /(?:랑|하고)$/.test(m[1])) return null; // 재료를 둘 이상 말한 것은 원래대로
    var isFood = function (x) { return ctx.presets.some(function (p) { return p.name === x || (p.aliases || []).indexOf(x) >= 0; }) || ownsFood(x, ctx); };
    w = isFood(t.split(' ')[0]) ? t.split(' ')[0] : m[1]; // '오이'의 '이'를 떼지 않게
    var rest = m[2], AMT = '((?:하나|둘|셋|반|다|전부|[0-9.]+ ?[가-힣]{1,2}|(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|몇|반) ?[가-힣]{1,2}) )?', k, own = function () { return ownsFood(w, ctx); };
    var ask = function (intent, amount, unit) { var c = { intent: intent, names: [w], text: text }; if (amount) { c.amount = amount; c.amountUnit = unit; } return { intent: 'confirm', cmd: c, text: text }; };
    var lot = function () { return (ctx.items || []).filter(function (it) { return normalize(it.name) === normalize(w); })[0]; };
    // '사과 이웃 나눠 줬어' → '사과 이웃한테 나눠 줬어' ('이웃이 나눠 줬어'는 받은 것)
    if ((k = new RegExp('^' + AMT + '([가-힣]+(?: [가-힣]+)?) ((?:나눠|갈라|갖다|가져다) ?(?:줬어|드렸어|주고 왔어|드리고 왔어))$').exec(rest)) &&
      !/(?:이|가|께서|에서|한테|에게|께|에|도|만|랑|하고|나|저|우리|개|씩|반|좀|다|조금|전부|많이)$/.test(k[2]) &&
      !k[2].split(' ').some(function (x) { return ownsFood(x, ctx) || ctx.presets.some(function (p) { return p.name === x || (p.aliases || []).indexOf(x) >= 0; }); }) && own()) return w + ' ' + (k[1] || '') + k[2] + '한테 ' + k[3];
    if (/^(?:나|저|우리)(?:한테|에게)? (?:나눠|갖다|가져다) ?줬어$/.test(rest)) return w + ' 받았어';
    if ((k = new RegExp('^' + AMT + '(?:손님 ?(?:이|들이)? ?(?:와서|오셔서|왔길래) ?|손님(?:상에|한테|께|들한테)? ?)' + AMT + '(?:냈어|내놨어|내놓았어|대접했어)$').exec(rest)) && own()) return w + ' ' + (k[1] || k[2] || '다 ') + '먹었어';
    if (/^(?:다 )?(?:데웠어|데워 ?(?:버렸어|놨어|뒀어)|(?:전자)?레인지에 ?(?:돌렸어|데웠어))$/.test(rest) && own()) return ask('eat');
    if (/^요리(?:를)? ?(?:다 )?(?:끝냈어|끝났어|했어|다 했어|완성했어)$/.test(rest) && own()) return ask('eat');
    if ((k = new RegExp('^' + AMT + '(?:깨뜨렸어|깨트렸어|깨먹었어|깨졌어|금 ?갔어)$').exec(rest)) && own()) {
      if (k[1] && !/^몇/.test(k[1])) return /깨졌어$/.test(rest) ? null : w + ' ' + k[1] + '깨졌어';
      return /^(개|판|구|알|병|통)$/.test((lot() || {}).unit || '') ? ask('waste', 1, lot().unit === '판' || lot().unit === '구' ? '개' : lot().unit) : ask('waste');
    }
    if (/^(?:방금 |오늘 |어제 )?(?:깠어|까 ?놨어|까 ?뒀어)$/.test(rest) && /^(팩|병|캔|봉|봉지|통|갑|박스)$/.test((lot() || {}).unit || '') && !/^(?:채소|과일)$/.test(lot().category || '')) return w + ' ' + rest.replace(/까 ?놨어|까 ?뒀어|깠어/, '뜯었어');
    if ((k = /^(?:유통 ?기한|소비 ?기한|기한|날짜)(?:을|를|은)? ?((?:다음|다다음|이번) ?주|다음 ?달)(?:로|까지로) ?(?:바꿔|고쳐|해|늘려|미뤄|수정해)(?: ?(?:줘|주세요|놔))?$/.exec(rest)) && own()) return w + ' 유통기한 ' + k[1] + '까지야';
    var sw = swapSay(w, rest, own, isFood, text);
    if (sw) return sw;
    var did = notBought(t, w, rest, own, isFood, ask, text, ctx);
    return did;
  }

  var AMOUNT_SAID = '(?:하나|둘|셋|넷|(?:[0-9.]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|반) ?(?:개|팩|모|병|봉지|봉|캔|통|장|줄|단|송이|마리|근|킬로|키로|그램|g|kg|알|판|포기|쪽|조각|컵|숟갈|스푼|박스|상자|묶음|망|구)(?: 반)?)';
  var countGuard = false;
  /** 산 것이 아닌 말('사과 두 개 밥에 비볐어'·'사과 두 개 봤어')에 재료가 늘지 않게: 먹은 말, 못 쓰게 된 말, 그대로인 말로 나눠요 */
  function notBought(t, w, rest, own, isFood, ask, text, ctx) {
    var k = new RegExp('^(?:(' + AMOUNT_SAID + ') )?(.+)$').exec(rest), n = k[1] ? k[1] + ' ' : '', v = k[2], am;
    if (/^(?:장바구니|카트)에 (?:담았어|넣었어|담아 ?놨어|넣어 ?놨어)$/.test(v)) return w + ' ' + n + '장보기에 넣어 줘';
    if (/^(?:수확했어|캤어|캐 ?왔어|따 ?왔어)$/.test(v)) return w + ' ' + n + '받았어';
    if (/^계산했어$/.test(v)) return w + ' ' + n + '샀어';
    if (!(w === '밥' && /^비볐어$/.test(v)) && /^(?:\S+에 )?(?:비볐어|섞었어|얹었어|곁들였어|올려 ?먹었어|발랐어|부었어|따랐어)$|^(?:이유식|입|도시락|샐러드|카레|죽|스무디|주스|반죽|찌개|국|라면|밥|전|볶음밥|요리)에 (?:다 )?넣었어$|^(?:싸 ?(?:갔어|줬어)|싸 ?가지고 ?갔어)$|^(?:반찬|안주|간식|이유식|도시락|아침|점심|저녁)(?:으로|로)? ?했어$|^(?:간식으로 |먹이로 )?(?:강아지|고양이)(?:한테|에게)? ?줬어$|^(?:간식|먹이)(?:으)?로 줬어$|^(?:아기|애|애들|아이|아이들|남편|아내|강아지|고양이)(?:한테|에게)? ?먹였어$/.test(v) && !/^(?:통|병|그릇|냉장고|냉장실|냉동실|냉동고|접시)에 /.test(v) && isFood(w)) return w + ' ' + n + '먹었어';
    if (k[1] && /^샐러드(?:로)? ?했어$/.test(v) && isFood(w)) return w + ' ' + n + '먹었어';
    if (/^(?:다 )?(?:밟았어|터졌어|샜어|눌어붙었어|망쳤어|망했어|실패했어|(?:마트에|밖에|차에|버스에|지하철에)? ?(?:두고|놓고) 왔어)$/.test(v) && own()) {
      am = k[1] && parseVoiceCommand(w + ' ' + k[1] + ' 버렸어', ctx);
      return am && am.amount ? ask('waste', am.amount, am.amountUnit) : ask('waste');
    }
    if (/^(?:물에 |찬물에 |소금물에 )?(?:헹궜어|담갔어|담가 ?(?:놨어|뒀어)|불렸어|불려 ?(?:놨어|뒀어)|간했어|소금 ?뿌렸어|말렸어|말려 ?(?:놨어|뒀어)|식혔어|식혀 ?(?:놨어|뒀어)|덜어 ?(?:놨어|뒀어)|내놨어|정리했어|비닐에 ?쌌어|랩 ?씌웠어|뚜껑 ?닫았어|흔들었어|포장했어|숨겨 ?놨어)$|^(?:통|병|그릇|지퍼백)에 ?(?:담았어|나눠 ?담았어)$|^나눠 ?담았어$|^양념에 ?재워 ?(?:놨어|뒀어)$/.test(v) && own()) return { intent: 'keep-as-is', names: [w], text: text };
    // 그 밖에: 개수를 빼고 말했을 때 못 알아듣는 말이면, 개수가 붙었다고 넣지 않아요
    if (!k[1] || countGuard || !/^(?:다 |못 |안 |잘 |방금 |오늘 |어제 )?(?:봤어|찾았어|확인했어|검색했어|찍었어|적었어|구경했어|비교했어|골랐어|짰어|비렸어|싱거웠어|식었어|녹았어|굳었어|물렀어|불었어|모자랐어|부족했어|바닥났어|냄새 ?났어|심었어|키웠어|맡겼어|처리했어|소분했어|치웠어|덜었어|올렸어|내놨어|뿌렸어|주문해 ?놨어|바꿨어|정리했어|흔들었어|탔어|헹궜어|말렸어|식혔어|포장했어)$/.test(v)) return null;
    countGuard = true;
    try {
      var read = function (x) { return splitVoice(x, ctx).map(function (p) { return p.intent ? p : parseVoiceCommand(p, ctx); }); };
      var full = read(t);
      if (full.length !== 1 || full[0].intent !== 'add') return null;
      var bare = read(w + ' ' + v);
      return bare.length === 1 && bare[0].intent !== 'add' ? Object.assign({}, bare[0], { text: text }) : null;
    } finally { countGuard = false; }
  }

  // 말을 고쳐 쓰는 규칙끼리 서로 되돌리면 끝없이 돌 수 있어요. 너무 깊어지면 들은 말 그대로 돌려줘요.
  var splitDepth = 0;
  function splitVoice(text, ctx) {
    if (splitDepth >= 15) return [text];
    splitDepth += 1;
    try {
      var tidy = typeof text === 'string' && tidyAsk(text);
      if (tidy) return [tidy];
      if (typeof text === 'string') { var two = pairSay(text, ctx); if (two) return two.reduce(function (all, x) { return all.concat(x.intent ? [x] : splitVoice(x, ctx)); }, []); }
      if (typeof text === 'string') { var rest = restSay(text, ctx); if (rest) return rest.reduce(function (all, x) { return all.concat(splitVoice(x, ctx)); }, []); }
      if (typeof text === 'string') { var home = plainHome(text, ctx); if (home && home.intent) return [home]; if (home) return splitVoice(home, ctx); }
      var said = typeof text === 'string' ? (bothSay(text, ctx) || selfFix(whenSay(text, ctx), ctx)) : text;
      if (said && said.many) return said.many.reduce(function (out, x) { return out.concat(splitVoice(x, ctx)); }, []);
      // '우유 환불하고 두유 샀어': 돌려준 것과 새로 산 것을 따로
      var back = typeof said === 'string' && /^(\S+?)(?:을|를|은|는)? (?:환불|반품)(?:했어 그리고|하고|했고|해서) (.+)$/.exec(said);
      // '사과 두 개 없어졌어': 누가 먹었는지 모르니 그만큼 뺄지 물어봐요
      var gone = typeof said === 'string' && /^(.*(?:하나|둘|셋|넷|(?:한|두|세|네|다섯|여섯|두세|한두|서너|[0-9]+) ?(?:개|병|팩|봉지|봉|모|통|캔|마리|장|줄|단|송이)|반 ?개|반쪽)\S*(?: \S+){0,2}) (?:없어졌|사라졌)(?:어|어요|네|네요|다|음)$/.exec(said);
      var took = gone && splitVoice(gone[1] + ' 먹었어', ctx).map(function (x) { return x.intent ? x : parseVoiceCommand(x, ctx); });
      if (took && took.length === 1 && took[0].intent === 'eat' && (took[0].amount || took[0].half) && (took[0].names || []).length === 1) return [{ intent: 'confirm', cmd: took[0], text: text }];
      if (back) return splitVoice(back[2], ctx).concat(splitVoice(back[1] + ' 환불했어', ctx)); // 어떻게 뺄지 묻는 말이 마지막에 남게
      var parts = splitVoiceIn(typeof said === 'string' ? askPlain(dishAsk(shopOnly(said, ctx), ctx)) : said, ctx);
      return splitDepth === 1 && Array.isArray(parts) ? parts.map(function (p) { return p && p.intent ? askSafe(p, text) : p; }) : parts;
    } finally { splitDepth -= 1; }
  }
  /** 묻는 말을 늘 쓰는 말로: '뭐 사 왔지' → '이번 주에 뭐 샀어', '우유 먹었는지 알려 줘' → '우유 먹었나' */
  /** 부엌에서 하는 긴 말을 앱이 아는 짧은 말로. '우유 두 개인 줄 알았는데 하나야' → '우유 하나 남았어' */
  function kitchenPlain(text) {
    var t = text.trim().replace(/[.!~\s]+$/, ''), m, YO = '(?:어|네|어요|네요|음|지)', END = YO + '$';
    var NUM = '(?:하나|둘|셋|넷|다섯|여섯|(?:한|두|세|네|[0-9]+) ?(?:개|병|팩|봉지|봉|모|통|캔|알|마리|묶음|단))';
    if ((m = new RegExp('^(\\S+?)(?:이|가|은|는)? ' + NUM + '(?:인|가 ?있는|이 ?있는| ?있는| ?남은) ?줄 ?알았는데 (' + NUM + ')(?:뿐)?(?:이야|야|이네|네|이에요|예요|밖에 ?(?:없|안 ?남았)' + YO + '|(?: ?남았| ?있)' + YO + ')$').exec(t))) return m[1] + ' ' + m[2] + ' 남았어';
    if ((m = new RegExp('^(\\S+(?: \\S+){0,2}) 먹고 (?:나머지는? |남은 ?거 ?|다시 |도로 )*(?:냉장고에 |냉장실에 )?넣어 ?(?:뒀|놨|놓았|두었)' + END).exec(t))) return m[1] + ' 먹었어';
    if ((m = new RegExp('^(\\S+(?: (?:' + NUM + '|\\S+ 개))?) (?:까서|깎아서|썰어서|잘라서) (?:찬물에 |물에 |통에 )(?:담가|담아|넣어) ?(?:놨|뒀|놓았|두었)' + END).exec(t))) return m[1] + ' 잘랐어';
    if ((m = new RegExp('^(\\S+?)(?:은|는)? (?:반|절반)은 (?:얼리|얼려 ?두|냉동하)고 (?:반|절반|나머지)(?:은|는)? (?:\\S+ )?먹었' + END).exec(t))) return m[1] + ' 반은 먹고 반은 얼렸어';
    if ((m = new RegExp('^(\\S+?)(?:을|를|은|는)? (' + NUM + ')만? ?(?:남기고|남겨 ?(?:두고|놓고)) (?:나머지(?:는|를)? ?)?(?:다|전부|모두|싹) ?(?:먹었|마셨|썼)' + END).exec(t))) return m[1] + ' ' + m[2] + ' 남았어';
    if ((m = new RegExp('^(\\S+) 남은 ?(?:거|것) (?:다|전부|싹|모두) (?:튀겼|부쳤|볶았|데쳤|쪘|지졌|비볐)' + END).exec(t))) return m[1] + ' 다 먹었어';
    if ((m = new RegExp('^(\\S+?)(?:으로|로) (라떼|라테|주스|스무디|쉐이크|셰이크|에이드|코코아|밀크티|볶음밥|비빔밥)(?:를|을)? (?:만들어|해|타|갈아) ?(?:마셨|먹었)' + END).exec(t)) ||
      (m = new RegExp('^(\\S+) 갈아서 (주스|스무디|쉐이크|셰이크)(?:를|을)? (?:만들었|해 ?먹었|해 ?마셨|마셨|먹었)' + END).exec(t))) return m[1] + josa(m[1], '으로', '로') + ' ' + m[2] + ' 만들었어';
    if ((m = new RegExp('^(\\S+) (?:부쳐서|구워서|볶아서|쪄서|삶아서|튀겨서|썰어서)? ?(?:애들 |아이 |남편 |아내 )?도시락(?:을)? ?(?:싸 ?줬|쌌|싸 ?갔|싸 ?보냈)' + END).exec(t)) && !/에|로$/.test(m[1].slice(-1))) return m[1] + ' 먹었어';
    if ((m = new RegExp('^(?:우리 ?)?(?:집 ?)?(?:고양이|야옹이|냥이|멍멍이|댕댕이)(?:가|이) (\\S+(?: \\S+)? (?:먹었|먹어 ?버렸|먹어 ?치웠)' + YO + ')$').exec(t))) return m[1];
    if (/ (?:송송|총총|잘게|곱게|굵게|어슷|깍둑|듬성듬성|채) ?썰어서? /.test(t)) t = text = t.replace(/ (?:송송|총총|잘게|곱게|굵게|어슷|깍둑|듬성듬성|채) ?(썰어서? )/, ' $1');
    if ((m = new RegExp('^(\\S*(?:김치|깍두기|동치미))(?:가|이|는|은)? (?:다 |너무 |완전 |푹 |벌써 )?쉬(?:었|어 ?버렸)' + END).exec(t))) return m[1] + ' 익었어';
    if (/^(?:냉장고|냉동실|냉동고|냉장실|김치냉장고)(?:에|가|이)? ?(?:넣을 ?)?(?:(?:자리|공간)(?:가|이)? ?(?:없|부족|모자)\S*|(?:꽉|가득|다) ?찼\S*)$/.test(t)) return '냉장고 꽉 찼어';
    if ((m = /^(?:새벽 ?배송|택배|배송|로켓 ?배송|주문한 ?(?:거|것))(?:이|가)? ?(?:왔는데|도착했는데|받았는데) (.+?)(?:이야|야|이네|이에요|예요)$/.exec(t))) return m[1] + ' 샀어';
    if ((m = new RegExp('^(\\S+)(?:을|를)? (베란다|다용도실|실온|밖)(?:에|에다) ?(?:내놨|내놓았|내 ?놨|내다 ?놨)' + END).exec(t))) return m[1] + ' ' + m[2] + '에 뒀어';
    if (/^(?:상한|썩은|기한 ?지난|유통기한 ?지난) ?(?:거|것|재료) ?(?:없나|있나|없는지|있는지)(?:요)?(?: ?(?:좀 )?(?:봐|확인해|알려|찾아) ?(?:줘|주세요|줄래))?$/.test(t)) return '기한 지난 거 뭐 있어';
    return text;
  }
  /** 장보기·식단·설정에서 하는 긴 말을 짧은 말로. '우유는 집에 있으니까 빼 줘'는 냉장고가 아니라 장보기에서 빼요. */
  function marketPlain(text) {
    var t = text.trim().replace(/[.!?~\s]+$/, ''), m, PLEASE = ' ?(?:줘|주세요|줄래)$';
    if ((m = new RegExp('^(\\S+?)(?:은|는|이|가)? (?:집에|냉장고에)?(?: ?(?:이미|아직|많이|또))* ?(?:있으니까?|있어서|남았으니까?|남아서|있으니깐) (?:장보기에서 )?빼' + PLEASE).exec(t))) return '장보기에서 ' + m[1] + ' 빼 줘';
    if ((m = new RegExp('^(장보기|장볼 ?거)(?:에서|에)? (\\S+) (.+?)(?:로|으로) (?:늘려|줄여|올려|내려)' + PLEASE).exec(t))) return '장보기 ' + m[2] + ' ' + m[3] + '로 바꿔 줘';
    if ((m = /^장보기(?:에)? (\S+?)(?:이|가|는|은)? (?:급해|급하다|급함|먼저|꼭)$/.exec(t))) return m[1] + ' 사야 해';
    if ((m = /^(\S+?)(?:도|을|를|이랑)? (?:같이|함께|덤으로) (사야 ?(?:겠다|겠어|돼|해|지)|사자)$/.exec(t))) return m[1] + ' 사야 해';
    if ((m = new RegExp('^(?:생각난|말 ?나온|하는|가는) ?김에 (.+?(?:적어|담아|넣어|추가해|사))' + PLEASE).exec(t))) return m[1] + ' 줘';
    if ((m = new RegExp('^(?:남편|아내|와이프|신랑|엄마|아빠|언니|누나|오빠|형|동생|아들|딸|여보|자기)(?:한테|에게|보고|더러) (\\S+(?: \\S+){0,2}?)(?:을|를)? 사 ?오라고 ?(?:좀 )?(?:해|말해|얘기해|전해)' + PLEASE).exec(t))) return m[1] + ' 사야 해';
    if (/^(?:오늘 |이따 |지금 |내일 )?(?:장 ?보러|마트|시장)(?:에)? ?(?:가는데|갈 ?건데|가려는데|갈 ?거야) ?뭐(?:가)? ?(?:필요해|사야 ?(?:돼|해|하지)|살까|사지|사 ?와야 ?(?:돼|해))$/.test(t)) return '뭐 사야 돼';
    if ((m = /^(\S+?)(?:을|를)? ?대신 (\S+?)(?:을|를)? 사(?:기로 ?했어|야겠다|야겠어|려고|자)$/.exec(t))) return '장보기에서 ' + m[1] + ' 말고 ' + m[2] + josa(m[2], '으로', '로') + ' 바꿔 줘';
    if ((m = new RegExp('^(?:이번 ?주 )?식단에 (생선|고기|채소|야채|해산물|국물|국|매운 ?거)(?:을|를)? ?(?:요리 ?)?(?:좀 |더 )?(?:넣어|추가해)' + PLEASE).exec(t)) || (m = new RegExp('^(생선|고기|채소|야채|해산물)(?:을|를)? 식단에 (?:좀 )?(?:넣어|추가해)' + PLEASE).exec(t))) return m[1] + ' 요리 추천해 줘';
    if ((m = /^(\S+) ([0-9]+|한|두|세|네|다섯|여섯) ?인분(?:으로)? ?(?:하면|하려면|만들면|만들려면|끓이면)(?: .{1,20})? (?:얼마나|얼마큼|얼만큼|몇 ?\S{1,2}) ?(?:넣어|필요해|들어가|써)(?:야 ?(?:돼|해))?$/.exec(t))) return m[1] + ' ' + m[2] + '인분 재료 알려 줘';
    if ((m = /^(이번 ?달에? |지난 ?달에? )?(배달|외식)(?:을|은)? (얼마나|몇 ?번|자주) ?(?:시켜 ?먹었|시켰|했|먹었)(?:어|지|더라|나|니)$/.exec(t))) return /몇|자주/.test(m[3]) ? (/지난/.test(m[1] || '') ? '지난달에 ' : '이번 달에 ') + m[2] + ' 몇 번이야' : (m[1] || '이번 달 ').replace(/에 $/, ' ') + m[2] + '비 얼마야';
    if (/^(?:버릴|버려야 ?(?:할|될|하는|되는)) ?(?:거|것|재료)(?:들)?(?:을|를|만|이|가)? ?(?:(?:좀 )?(?:알려|보여|찾아|말해) ?(?:줘|주세요|줄래)|뭐 ?(?:있어|있지|야)|있어|있나)$/.test(t)) return '기한 지난 거 뭐 있어';
    if ((m = /^(오늘|내일|모레) (아침|점심|저녁)(?:은|는|이)? ?(?:뭐로|뭘로|뭐가) ?(?:돼 ?있어|되어 ?있어|정했어|정해졌어|짰어)$/.exec(t))) return m[1] + ' ' + m[2] + ' 뭐야';
    if (/^(?:소리|말|목소리|음성)(?:로|으로)? ?(?:는 ?)?(?:대답|말|답)하지 ?마(?:세요)?$/.test(t)) return '소리 꺼 줘';
    if (/^(?:방금|아까|지금)? ?(?:뭐라고|뭐라) ?(?:했어|그랬어|했지|한 ?거야)$/.test(t)) return '다시 말해 줘';
    if ((m = /^(\S+?)(?:이|가|은|는)? ?없는데 (?:어떡해|어떡하지|어떻게 ?해|어쩌지|어떻게 ?하지|뭐 ?넣지|뭘 ?넣지|다른 ?거 ?없나)$/.exec(t))) return m[1] + ' 대신 뭐 넣어';
    if (/^(?:애들|아이들?|애기|아기) ?(?:반찬|먹을 ?거|입맛|메뉴) ?(?:위주로|에 ?맞춰|으로|로) ?(?:식단 ?)?(?:좀 )?짜 ?(?:줘|주세요|줄래)$/.test(t)) return '안 매운 걸로 식단 짜 줘';
    if (/^(?:손님상|잔칫상|집들이|손님)(?:에|한테|때)?(?: ?음식)? ?(?:은 |는 )?(?:뭐|뭘) ?(?:내지|낼까|내면 ?좋아|내놓지|대접하지|대접할까|차리지|차릴까)$/.test(t)) return '손님 오는데 뭐 하지';
    if ((m = /^(?:야채|채소|과일|고기|반찬)(?=(?:들)? ?(?:상태|형편)(?:는|가)? ?(?:어때|어떤지|괜찮아))/.exec(t))) return m[0].replace('야채', '채소') + ' 뭐 남았어';
    return text;
  }
  /** 장보기에 적어 둔 걸 '우유는 한 개만'이라고 고쳐 말하면, 산 게 아니라 살 개수를 바꾼 거예요 */
  function shopOnly(text, ctx) {
    var m = /^(\S+?)(?:은|는|을|를)? ((?:하나|둘|셋|넷|다섯|여섯|(?:[0-9]+|한|두|세|네|다섯|여섯) ?(?:개|팩|봉지|봉|병|통|단|모|판|캔|마리|포기|송이|묶음)))만(?: ?(?:사|사자|사면 ?돼|살래|살게|할게|하자|으로 ?(?:해|바꿔) ?줘|요))?$/.exec(text.trim().replace(/[.!~\s]+$/, ''));
    if (!m) return text;
    var on = ((ctx || {}).shopping || []).some(function (n) { return normalize(String(n).split(' ')[0]) === normalize(m[1]) || normalize(n) === normalize(m[1]); });
    return on ? '장보기 ' + m[1] + ' ' + m[2].replace(/^하나$/, '한 개').replace(/^둘$/, '두 개').replace(/^셋$/, '세 개').replace(/^넷$/, '네 개').replace(/^(다섯|여섯)$/, '$1 개') + '로 바꿔 줘' : text;
  }
  /** 한 재료에 한 두 가지 일: '두부 하나 먹었는데 나머지는 얼렸어' → ['두부 하나 먹었어', '두부 얼렸어']. 아니면 null */
  function bothSay(text, ctx) {
    var t = String(text).trim().replace(/[.!~]+$/, '').replace(/ +/g, ' ');
    var CNT = '(?:하나|둘|셋|넷|다섯|(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|[0-9]+) ?(?:개|병|팩|봉지|봉|모|통|캔|알|마리|장|줄|단|송이|묶음))';
    var m = new RegExp('^((?:오늘|어제|그저께|아까|방금) )?(\\S+(?: \\S+)??)(?: (' + CNT + '|반|절반)(?:씩|만|은|는|을|를)?)? ((?:(?!' + CNT + ')\\S+(?:에|에서|한테|가|이|이랑|랑|하고) )?)(친구 |엄마 |이웃 |옆집 )?(먹|마시|마셨|먹었|버리|버렸|얼리|얼렸|쓰|썼|주|줬)(?:고|고서|는데|고요|는데요)? (?:(나머지|남은 ?(?:거|것|건|걸)|남은|반|절반)(?:은|는|를)? ?)?(' + CNT + ')?(?:은|는|만|을|를)? ?((?:(?!' + CNT + ')\\S+ )??)(다 |전부 )?(먹었|마셨|버렸|상했|썩었|샀|사 ?왔|얼렸|냉동했|얼려 ?놨|얼려 ?뒀|썼|줬|남겼|남았|남겨 ?놨|남겨 ?뒀|(?:냉장고|냉장실)에 (?:다시 |도로 )?(?:넣었|넣어 ?놨|넣어 ?뒀|있)|(?:냉동실|냉동고)에 (?:넣었|넣어 ?놨|넣어 ?뒀))(어|어요|다|음|네|네요)$').exec(t);
    if (!m || !/(?:고|고서|고요|는데|는데요) (?:나머지|남은|반|절반|하나|둘|셋|넷|다섯|한|두|세|네|여섯|일곱|여덟|아홉|열|[0-9])/.test(t)) return null;
    var food = foodPreset(m[2], ctx.presets) ? m[2] : (food = m[2].replace(/(?:을|를|은|는|이|가)$/, '')) && foodPreset(food, ctx.presets) ? food : '';
    if (!food || (!m[7] && !m[8])) return null;
    var V1 = { '먹': '먹었어', '먹었': '먹었어', '마시': '마셨어', '마셨': '마셨어', '버리': '버렸어', '버렸': '버렸어', '얼리': '얼렸어', '얼렸': '얼렸어', '쓰': '썼어', '썼': '썼어', '주': '줬어', '줬': '줬어' }[m[6]];
    if (V1 === '줬어' && !m[5] && !/한테|엄마|아빠|친구/.test(m[4])) return null;
    var day = m[1] || '', q1 = m[3] || '', rest = !m[8], v2 = m[11];
    var keep = /^(?:남겼|남겨|냉장)/.test(v2) || (rest && v2 === '남았');
    if (/^(?:샀|사 ?왔)/.test(v2)) return q1 && m[8] && !m[7] ? { many: [day + food + ' ' + q1 + ' ' + m[4] + (m[5] || '') + V1, day + food + ' ' + m[8] + ' 샀어'] } : null;
    // 얼마나인지 말 안 했으면('두부 먹고 남은 건 …') 원래 듣던 대로, 다만 남겨 뒀다면 조금 먹은 거예요
    if (!q1 && rest && /^(?:반|절반)$/.test(m[7])) q1 = '반'; // '두부 부쳐 먹고 반 남았어'
    if (!q1) {
      if (rest && keep) return /^(?:버렸어|얼렸어)$/.test(V1) ? null : { many: [day + food + ' 조금 ' + (V1 === '줬어' ? '먹었어' : V1)] };
      if (!rest || v2 === '줬') return null;
      var plain = day + food + ' ' + { '버렸어': '버리고', '얼렸어': '얼리고' }[V1] + ' 남은 건 ';
      if (!/^(?:버렸어|얼렸어)$/.test(V1)) plain = day + food + ' 먹고 남은 건 ';
      plain += /^(?:얼렸|냉동|얼려)/.test(v2) ? '얼렸어' : /^(?:상했|썩었|버렸)/.test(v2) ? '버렸어' : v2 + '어';
      return plain === t ? null : { many: [plain] };
    }
    var first = day + food + ' ' + q1 + ' ' + m[4] + (m[5] || '') + V1;
    if (keep) return { many: [first] };
    var act = /^(?:얼렸|냉동|얼려)/.test(v2) ? '얼렸어' : /^(?:상했|썩었)/.test(v2) ? v2 + '어' : v2 + '어', why = m[9] || '';
    if (act === '줬어' && !why) return null;
    if (rest && V1 === '얼렸어' && act !== '얼렸어') {
      // 먼저 얼리면 그다음 말이 얼린 것까지 건드려요: 얼리지 않은 것부터
      var own = (ctx.items || []).filter(function (it) { return canonical(it.name, ctx.synonyms) === canonical(food, ctx.synonyms); });
      var NUMS = { '하나': 1, '둘': 2, '셋': 3, '넷': 4, '다섯': 5, '한': 1, '두': 2, '세': 3, '네': 4, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };
      if (/반$/.test(q1)) return { many: [day + food + ' 반 ' + why + act, food + ' 얼렸어'] };
      var c = /^([0-9]+|\S+?) ?(개|병|팩|봉지|봉|모|통|캔|알|마리|장|줄|단|송이|묶음)?$/.exec(q1), n1 = c && (NUMS[c[1]] || Number(c[1])), left = own.length === 1 ? Number(own[0].qty) - n1 : 0;
      if (own.length === 1 && left > 0 && left === Math.floor(left) && (!c[2] || c[2] === '개' || c[2] === own[0].unit) && !/^(?:g|kg|ml|L)$/.test(own[0].unit || '')) return { many: [day + food + ' ' + left + (own[0].unit || '개') + ' ' + why + act, food + ' ' + q1 + ' 얼렸어'] };
    }
    return { many: [first, (act === '얼렸어' ? '' : day) + food + ' ' + (m[8] ? m[8] + ' ' : '') + why + act] };
  }
  /** 기한과 옮기는 말을 앱이 아는 말로: '두부 날짜 모레로 고쳐 줘' → '두부 모레까지야', '두부 냉동고에 옮겼어' → '두부 냉동실로 옮겼어' */
  function whenSay(text, ctx) {
    var t = String(text).trim().replace(/[.!~]+$/, ''), m;
    if (/\?/.test(t) || !/기한|날짜|끝나|까지|냉동고|냉동칸|베란다|녹이는 ?중|해동 ?중|나 /.test(t)) return text;
    var food = function (w) { return foodPreset(w, ctx.presets) ? w : (w = w.replace(/(?:을|를|은|는|이|가)$/, '')) && foodPreset(w, ctx.presets) ? w : ''; };
    var DAY = '((?:이번 ?달|다음 ?달|내년|올해|이번 ?주|다음 ?주)? ?(?:오늘|내일|모레|글피|연말|말일|말|(?:[0-9]+월 ?)?[0-9]+일|[0-9]+월 ?(?:말|초)|(?:월|화|수|목|금|토|일)요일|(?:[0-9]+일|[0-9]+주|일주일|이틀|사흘|나흘|닷새|열흘|한 ?달|보름) ?(?:뒤|후)))';
    var DUE = '(?:유통 ?기한|소비 ?기한|기한|날짜)', FOOD = '^(\\S+(?: \\S+)??) ';
    if ((m = new RegExp(FOOD + DUE + '(?:은|는|이|가|을|를)? ' + DAY + '(?:까지)?(?:으로|로) (?:좀 )?(?:바꿔|고쳐|수정해|변경해|맞춰|해)(?: ?(?:줘|주세요|놔))?$').exec(t)) && food(m[1])) return food(m[1]) + ' 유통기한 ' + m[2].trim() + '까지야';
    if ((m = new RegExp(FOOD + DUE + '(?:은|는|이|가)? ' + DAY + '(?:까지 남았어|까지 남았네|(?:까지)?(?:이야|야|이에요|예요)?)$').exec(t)) && food(m[1])) return food(m[1]) + ' 유통기한 ' + m[2].trim() + '까지야';
    if ((m = new RegExp(FOOD + DAY + '에 (?:끝나|끝난대|끝난다|만료돼|만료야)(?:요)?$').exec(t)) && food(m[1])) return food(m[1]) + ' 유통기한 ' + m[2].trim() + '까지야';
    if ((m = /^(\S+(?: \S+)?) (내일|모레|글피)까지(?:는)? (먹어야|써야) ?(돼|해|돼요|해요|한대|된대)$/.exec(t)) && food(m[1]) && ctx.today) {
      var d = addDays(ctx.today, { '내일': 1, '모레': 2, '글피': 3 }[m[2]]).split('-').map(Number);
      return food(m[1]) + ' ' + d[1] + '월 ' + d[2] + '일까지 먹어야 돼';
    }
    var was = t;
    t = t.replace(/냉동(?:고|칸)(?:에|으로|로)(?: 다)? (옮겼|옮겨|보냈)/, '냉동실로 $1');
    var N = '(?: (나머지|반|하나|둘|셋|[^ ]+ ?(?:개|모|팩|병|봉지|봉|마리|단|장|캔|통|송이)))?';
    if ((m = new RegExp('^(\\S+)' + N + ' 베란다(?:에|로) (?:옮겼|내놨|내놓았|꺼내 ?놨)(?:어|어요|음)$').exec(t)) && food(m[1])) return food(m[1]) + (m[2] ? ' ' + m[2] : '') + ' 실온에 꺼내 놨어';
    if ((m = new RegExp('^(\\S+)' + N + ' (?:녹이는|해동) ?중(?:이야|이에요|이다)?$').exec(t)) && food(m[1])) return food(m[1]) + (m[2] ? ' ' + m[2] : '') + ' 해동했어';
    // '두부나 콩나물 필요하네': 둘 중 하나를 사겠다는 말
    if ((m = /^(\S+?)(?:이)?나 (\S+) (?:하나 |둘 중 하나 )?필요(?:해|하네|하겠다|할 ?듯)(?:요)?$/.exec(t)) && food(m[1]) && food(m[2])) return m[1] + '나 ' + food(m[2]) + ' 사야 해';
    return t === was ? text : t;
  }
  /** '(어제) 사과 두 개랑 두부 한 모 샀어' → { day, list: [{ name, qty }], say }. 재료가 둘 이상 이어질 때만 */
  function foodRun(t, food, QTY) {
    var m = /^((?:오늘|어제|그저께|아까|방금) )?(.+)$/.exec(t), rest = m[2], list = [], q;
    var one = new RegExp('^(\\S+)(?: 딱)?(?: (' + QTY + ')(?: ?쯤| ?정도|이?나|씩)?)?(이랑|랑|하고|을|를|은|는|만)?(,?) (그리고 |또 |하고 |랑 )?(.+)$');
    if (/밀키트/.test(t)) return null;
    while ((q = one.exec(rest)) && food(q[1]) && !/^(?:하나|둘|셋|넷|다섯|여섯)$|(?:에|에서|로|한테|에게)$/.test(q[1]) && (q[1] === '바나나' || !/나$/.test(q[1]))) {
      // 양도 이음말도 없이 붙으면 '돼지고기 앞다리살'처럼 한 이름일 수 있어요
      list.push({ name: food(q[1]), qty: q[2] || '', loose: !q[2] && !q[3] && !q[4] && !q[5] && !(food(q[1]) !== q[1] || (/(?:랑|하고)$/.test(q[1]) && food(q[1].replace(/(?:이랑|랑|하고)$/, '')))) }); rest = q[6];
    }
    if (list.length) list[list.length - 1].loose = false;
    return list.length > 1 ? { day: m[1] || '', list: list, say: rest } : null;
  }
  /**
   * 말하다가 스스로 고치거나 뜸 들이는 말버릇을 정리해요.
   * '우유 아니 두유 샀어' → '두유 샀어', '그 뭐더라 두부 샀어' → '두부 샀어', '사과 하나는 먹었어' → '사과 하나 먹었어'
   */
  function selfFix(text, ctx) {
    var t = String(text || '').replace(/[,.…~]+(?=\s)/g, '').replace(/\s+/g, ' ').trim(), c = ctx || {}, m;
    var DO = /(?:샀|사 ?왔|사야|담아|넣었|넣어|먹었|마셨|버렸|썼|얼렸|왔|받았|추가|바꿨|교환했|쌌|줬|드렸|상했|썩었|남았|가져갔|먹음|마심|버림|사 ?와|사 ?줘|사다 ?줘|필요|생겼|얼려|냉동|안 사도|사다 ?놨|사 ?뒀|사 ?놨|쟁여|시켜야|주문해야|사러|등록해|적어|보냈|사는 거|사고 ?싶)/;
    if (!DO.test(t)) return text;
    var bare = function (w) { return w.replace(/(?:이랑|랑|하고|을|를|은|는|와|과)$/, ''); };
    // 알아본 재료 이름: '사과'의 '과'는 떼지 않게 말한 그대로를 먼저 봐요
    var food = function (w) {
      return [w, bare(w)].filter(function (x) { return x && (foodPreset(x, c.presets) || (c.items || []).concat((c.shopping || []).map(function (n) { return { name: n }; })).some(function (i) { return normalize(i.name) === normalize(x); })); })[0] || '';
    };
    var was = t;
    // 뜸 들이는 말: 뒤에 재료가 바로 이어질 때만 지워요
    var HUM = /(^|\s)(?:(?:그거|그|저|저거|에|아)? ?(?:뭐더라|뭐였더라|뭐지|뭐였지|뭐라 ?그러지|뭐라 ?하지|뭐라고 ?하지|있잖아)|에 또|아 참|그러니까|그니까|잠깐만?) (\S+)/;
    for (var i = 0; i < 3 && (m = HUM.exec(t)) && food(m[2]); i++) t = (t.slice(0, m.index) + ' ' + m[2] + t.slice(m.index + m[0].length)).trim();
    if ((m = /^(?:아니다|아니야|아니) (\S+)( .+)$/.exec(t)) && food(m[1])) t = m[1] + m[2];
    // 고쳐 말하기: 뒤에 말한 것만 남겨요
    var NO = '(?:아 )?(?:아니다|아니야|아니)(?: 아니)?', CNT = '(?:하나|둘|셋|넷|다섯|여섯|(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|[0-9]+) ?(?:개|병|팩|봉지|봉|모|통|캔|알|마리|묶음|단|망|박스|판|근|장|송이|포기|줄|컵))';
    t = t.replace(new RegExp(' ' + CNT + ' ' + NO + ' (' + CNT + ')(?= )'), ' $1')
      .replace(new RegExp('(^| )(?:냉장실|냉동실|냉동고|냉장고|실온|팬트리|김치냉장고)(?:에)? ' + NO + ' (?=(?:냉장실|냉동실|냉동고|냉장고|실온|팬트리|김치냉장고))'), '$1')
      .replace(new RegExp('(^| )(?:오늘|어제|그저께|그제|내일|모레|글피|[월화수목금토일]요일)(?:에)? ' + NO + ' (?=(?:오늘|어제|그저께|그제|내일|모레|글피|[월화수목금토일]요일))'), '$1')
      .replace(new RegExp('(말고|아니고) ' + NO + ' '), '$1 ');
    if ((m = new RegExp('^(.+?) ((?:사야 ?(?:돼|해)|샀어|사 ?왔어|먹었어|마셨어|버렸어|썼어|얼렸어|넣었어)요?) ' + NO + ' (?:(.+) )?((?:사야 ?(?:돼|해)|샀어|사 ?왔어|먹었어|마셨어|버렸어|썼어|얼렸어|넣었어)요?)$').exec(t))) {
      // '우유 버렸어 아니 먹었어'는 한 일만, '우유 샀어 아니 두유 샀어'는 재료를 고친 말
      if (!m[3]) t = m[1] + ' ' + m[4];
      else if (!/ /.test(m[1]) && !/도$/.test(m[3].split(' ')[0]) && food(m[1]) && food(m[3].split(' ')[0])) t = m[3] + ' ' + m[4];
    }
    if ((m = new RegExp('^(?:(.+) )?(\\S+?)(?: ' + CNT + ')? ' + NO + ' (\\S+)( .+)$').exec(t)) && food(m[2]) && food(m[3]) && food(m[2]) !== food(m[3])) t = (m[1] ? m[1] + ' ' : '') + m[3] + m[4];
    // '사과 하나는 먹었어'의 하나. '하나는 먹고 하나는 버렸어'처럼 나눠 말한 건 따로 알아들어요
    var BIG = { '둘': 2, '셋': 3, '넷': 4, '다섯': 5, '여섯': 6 }, SMALL = { '하나': 1, '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6 };
    if ((m = /^(?:(.+) )?(둘|셋|넷|다섯|여섯)이(?:서)? (\S+) (?:(하나)|(한|두|세|네|다섯|여섯|[1-9]) ?(개|병|팩|봉지|봉|모|통|캔|마리|장|컵|줄))씩 (.+)$/.exec(t)) && food(m[3])) {
      // '셋이서 사과 하나씩 먹었어'는 모두 세 개
      t = (m[1] ? m[1] + ' ' : '') + m[3] + ' ' + BIG[m[2]] * (m[4] ? 1 : SMALL[m[5]] || Number(m[5])) + (m[6] || '개') + ' ' + m[7];
    }
    // '사과 하나를 먹고 하나를 버렸어'는 '하나는 … 하나는 …'과 같은 말, 한 번만 나오면 토씨와 '딱'·'씩'을 떼요
    var SOLO = '(하나|둘|셋|넷|다섯|여섯)';
    t = t.replace(/ 딱 (?=(?:하나|둘|셋|넷))/, ' ').replace(/^(\S+) 반쪽(?:을|를|은|만)? /, function (a, w) { return food(w) ? w + ' 반 개 ' : a; });
    if ((t.match(new RegExp(' ' + SOLO + '(?:을|를|은|는) ', 'g')) || []).length > 1) t = t.replace(new RegExp(' ' + SOLO + '(?:을|를)(?= )', 'g'), function (a, w) { return ' ' + w + (w === '하나' ? '는' : '은'); });
    else if ((m = new RegExp('^(.* )?(\\S+?)(?: 딱)? ' + SOLO + '(?:씩)?(?:을|를|은|는|만|만을|만은)? (\\S.*)$').exec(t)) && food(m[2]) && !/나머지|(?:^| )(?:하나|둘|셋|넷|다섯|여섯)(?:은|는)? /.test(m[4])) {
      t = (m[1] || '') + food(m[2]) + ' ' + m[3] + ' ' + m[4];
    }
    // 사고 받고 담는 말: '오이 다섯 개나 엄마한테 받았어' → '오이 다섯 개 받았어', '세 개쯤 오이 사 줘' → '오이 세 개 사 줘'
    var QTY = '(?:(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|[0-9]+) ?(?:개|병|팩|봉지|봉|모|통|캔|알|마리|묶음|단|망|박스|판|근|장|송이|포기|줄)|하나|둘|셋|넷|다섯|여섯)';
    // '엄마가 줬어'는 받은 것, '엄마 줬어'는 준 것
    var WHO = '(?:엄마|아빠|이모|고모|삼촌|할머니|할아버지|시어머니|시아버지|장모님|장인어른|어머니|아버지|언니|누나|오빠|형|동생|친구|이웃|옆집|윗집|아랫집|친정|시댁|처가|회사|남편|아내|와이프|지인|선배|후배)', PAST = '(?:어|어요|네|음|다)$';
    var GIVE = new RegExp('^' + WHO + '(?:(?:가|이|께서|네서|네에서|에서|한테|한테서|에게|에게서)? (?:보내 ?줬|보내 ?주셨|보냈|보내셨|받았|받아 ?왔|얻었|얻어 ?왔)|(?:가|이|께서|네서|네에서|에서) (?:줬|주셨|주고 ?갔|나눠 ?줬|나눠 ?주셨))' + PAST);
    t = t.replace(new RegExp('^(\\S+ .*)? ' + WHO + '(?:한테|한테서|에게|에게서|네서|네에서) (받았|얻었|얻어 ?왔)'), function (a, x, v) { return x && food(x.split(' ')[0]) ? x + ' ' + v : a; });
    var NOBUY = '안 사도 돼';
    /** 재료 뒤의 말을 앱이 늘 아는 말로. [말, 날] */
    var plainSay = function (say, day, qty) {
      if (/^(?:(?:주문한|시킨) ?거 (?:왔|도착했)|(?:담아|집어|주워|챙겨|얻어|들고) ?왔|생겼)(?:어|어요|네|음|다)$/.test(say)) say = '샀어';
      else if (GIVE.test(say)) say = '받았어';
      else if (/^(?:(?:목록에|냉장고에) )?등록(?:해|해 ?줘|해 ?주세요)$/.test(say)) say = '냉장고에 넣어 줘';
      else if (/^적어 ?(?:줘|주세요|놔)$/.test(say)) { say = '장보기에 넣어 줘'; day = ''; }
      else if (/^(?:이제 |더 ?|별로 )?필요 ?없(?:어|어요|네|네요|겠다|을 ?듯)$/.test(say)) say = NOBUY;
      else if (/^필요(?:하네|하네요|하다|하겠다|하겠네|할 ?듯)$/.test(say)) { say = '사야 돼'; day = ''; }
      else if (/^(?:다음에|담에|장 ?볼 ?때|마트 ?갈 ?때|이따가?|나중에)?(?: ?꼭)? ?(?:사 ?와야겠(?:어|다|네)|사야 ?(?:돼|해|겠다|겠어|지)|사는 ?거 ?(?:잊지|까먹지) ?(?:마|말고|말자|말라고 ?해))$/.test(say) && (qty || day)) { say = '사야 돼'; day = ''; }
      else if (/^(?:사 ?줘|사다 ?줘|사 ?와)$/.test(say)) day = '';
      return [say, day];
    };
    if ((m = new RegExp('^((?:오늘|어제|그저께|아까|방금) )?(?:딱 )?(' + QTY + ')(?: ?쯤| ?정도|나|씩)? (\\S+)( .+)$').exec(t)) && food(m[3]) && !new RegExp(' ' + QTY).test(m[4])) t = (m[1] || '') + food(m[3]) + ' ' + m[2] + m[4];
    if ((m = new RegExp('^((?:오늘|어제|그저께|아까|방금) )?(\\S+)(?: 딱)?(?: (' + QTY + ')(?: ?쯤| ?정도|이?나|씩)?(?:을|를|은|는|만)?)? (.+)$').exec(t)) && food(m[2]) && !new RegExp('(?:^| )' + QTY).test(m[4])) {
      var got = plainSay(m[4], m[1] || '', m[3]), say = got[0], day = got[1];
      if (say === NOBUY && m[4] !== NOBUY) return food(m[2]) + ' ' + NOBUY;
      if (say !== m[4] || day !== (m[1] || '') || m[3]) t = day + (say === m[4] && !m[3] ? m[2] : food(m[2])) + (m[3] ? ' ' + m[3] : '') + ' ' + say;
    }
    // 재료 두 가지 이상: '사과 두 개랑 두부 한 모 집어 왔어' → '사과 두 개, 두부 한 모 샀어'
    var many = foodRun(t, food, QTY);
    if (many) {
      var ms = plainSay(many.say, many.day, true), list = many.list.map(function (x) { return x.name + (x.qty ? ' ' + x.qty : ''); }), ONE = { '하나': '1개', '둘': '2개', '셋': '3개', '넷': '4개' };
      var line = many.list.map(function (x, i) { return x.name + (x.qty ? ' ' + (ONE[x.qty] || x.qty) : '') + (i === many.list.length - 1 ? '' : x.loose ? ' ' : ', '); }).join('');
      var mine = function (w) { return (ctx.items || []).some(function (it) { return it.name === w; }); };
      // '… 샀어 삼겹살은 얼렸어': 산 것과 그다음 말을 나눠요
      var after = /^((?:마트에서 |시장에서 |새로 )?(?:샀어|샀고|사 ?왔어|사 ?왔고|받았어|받았고)),? (?:그리고 )?(\S+ .+)$/.exec(many.say);
      if (after && food(after[2].split(' ')[0])) return { many: [many.day + line + ' ' + after[1].replace(/고$/, '어'), after[2]] };
      if (ms[0] === NOBUY) return many.list.map(function (x, i) { return x.name + (i === many.list.length - 1 ? '' : x.loose ? ' ' : ', '); }).join('') + ' 장보기에서 빼 줘';
      // 얼린 양이 서로 다르면 하나씩 따로
      if (/^(?:얼렸|얼려|냉동했|냉동해|냉동실(?:로|에) ?옮)/.test(ms[0]) && many.list.some(function (x) { return x.qty; }) && many.list.every(function (x, i) { return !x.loose || (mine(x.name) && many.list[i + 1] && mine(many.list[i + 1].name)); })) return { many: list.map(function (x) { return x + ' ' + ms[0]; }) };
      if (ms[0] !== many.say || (many.list.some(function (x) { return /^(?:하나|둘|셋|넷)$/.test(x.qty); }) && !many.list.some(function (x) { return x.loose; }))) return ms[1] + line + ' ' + ms[0];
    }
    // 바꿔 온 것: 같은 것이면 그대로 두고, 다른 것으로 바꿨으면 하나를 빼고 하나를 넣어요
    if ((m = /^(\S+?)(?:을|를)? (?:(?:새 ?(?:걸|거|것)|다른 ?(?:걸|거|것))(?:로|으로) )?(?:바꿔 ?왔|바꿨|교환해 ?왔|교환했|교환받았)(?:어|어요|다|음)$/.exec(t)) && food(m[1])) return m[1] + ((c.items || []).some(function (i) { return normalize(i.name) === normalize(m[1]); }) ? ' 그대로 있어' : ' 샀어');
    if ((m = /^(\S+?)(?:을|를)? (\S+?)(?:으로|로) (?:바꿔 ?왔|교환해 ?왔|교환했)(?:어|어요|다|음)$/.exec(t)) && food(m[1]) && food(m[2])) return m[1] + ' 환불했어 그리고 ' + m[2] + ' 샀어';
    return t === was ? text : t;
  }
  /** '떡국 뭐 넣어'·'된장찌개 뭐뭐 넣어': 넣은 게 아니라 무엇이 들어가는지 묻는 말이에요 */
  function dishAsk(text, ctx) {
    var t = String(text || '').replace(/(^|\s)(?:뭐 ?뭐|무엇 ?무엇|무엇|뭣)(?=\s|$|야|가|를|을)/g, '$1뭐').replace(/(^|\s)뭘(?=\s)/g, '$1뭐');
    // '감자 에어프라이어 요리'는 감자가 들어가는 에어프라이어 요리
    var fry = /^(\S+?)(?:으로|로)? (?:에어 ?프라이어|에어 ?후라이어|에프)(?:로|용)? ?(?:(?:되는|만드는|할 ?수 ?있는|해 ?먹을) ?)?(?:요리|음식|메뉴|반찬|레시피|간식)(?:.{0,12})$/.exec(t);
    if (fry && foodPreset(fry[1], (ctx || {}).presets)) return '에어프라이어로 만드는 ' + fry[1] + ' 요리 추천해 줘';
    if (!/(?:^|\s)(?:뭐|뭘|무엇|뭣)/.test(text)) return text;
    // '오늘 뭐 사야 돼'는 쓴 돈이 아니라 장보기 목록을 묻는 말
    if (/^(?:오늘|이따|이따가|지금|내일|이번 ?주|주말에|퇴근길에)(?:은|는|에)? ?뭐 ?(?:사야|사 ?와야|사 ?가야) ?(?:돼|해|하지|되지|하나|되나)(?:요)?[?.!~\s]*$/.test(t)) return '뭐 사야 돼';
    var m = /^(.+?)(?:에|에는|엔)? (?:(?:만들려면|하려면|끓이려면|만들 때|할 때|끓일 때) )?(?:재료 )?뭐(?:를)? ?(넣어|넣지|넣나|넣니|넣죠|넣는데|넣는 ?거야|넣어야 ?(?:돼|해|하지|되지)|넣으면 ?(?:돼|맛있어|좋아)|넣고 ?(?:끓여|만들어|해)|들어가|들어가지|들어가나|들어가야 ?(?:돼|해)|필요해|필요하지|있어야 ?(?:돼|해)|사야 ?(?:돼|해)|야|지)(?:요)?$/.exec(t.trim().replace(/[?.!~\s]+$/, ''));
    if (!m || /^(?:야|지)$/.test(m[2]) && !/재료 ?뭐|들어가는 ?(?:거|것) ?뭐/.test(t)) return m ? text : t;
    var name = m[1].replace(/에 ?들어가는 ?(?:거|것)$/, ''), key = normalize(name), c = ctx || {};
    if ((c.allRecipes || c.recipes || []).some(function (x) { return normalize(x.name) === key; })) return /^사야|^필요|^있어야/.test(m[2]) ? name + ' 하려면 뭐 있어야 해' : / /.test(name) ? name + ' 재료 뭐야' : name + '에 뭐 들어가';
    return c.dishes && dishFind(name, c) ? name + ' 하려면 뭐 있어야 해' : t;
  }
  function askPlain(text) {
    text = marketPlain(kitchenPlain(text));
    var t = text.trim().replace(/[.!?~\s]+$/, ''), m;
    // '작년에 산 고추장 버렸어'의 재료는 '작년에 고추장'이 아니라 고추장이에요
    if ((m = /^(?:내가 |우리 )?(올해|재?작년|지난 ?해)(?:에)? (?:산|샀던|사 ?온|넣은|넣어 ?둔|얼린|얼려 ?둔|만든|담근) (.+)$/.exec(t))) {
      if (/^(?:거|것)(?:들)?(?:은|이)? ?(?:뭐야|뭐지|뭐였지|뭐 ?있어|보여 ?줘|알려 ?줘)$/.test(m[2])) return m[1] + '에 뭐 샀어';
      if (!/^(?:거|것|재료|물건)(?:들)?(?:\s|은|을|이|$)/.test(m[2])) return m[2];
    }
    // '에어프라이어로 되는 요리'·'에프에 돌려 먹을 거'·'감자로 에어프라이어 요리'
    if ((m = /^(?:(\S+?)(?:으로|로)? )?(?:에어 ?프라이어|에어 ?후라이어|에프)(?:에|로|용)?(?:만)? ?(?:간단히 |그냥 )?(?:(?:되는|만드는|만들|할 ?수 ?있는|하는|해 ?먹을|해 ?먹는|돌려 ?먹을|구워 ?먹을|돌리면 ?되는|돌리는|돌릴|구울) ?)?(?:요리|거|것|음식|메뉴|반찬|레시피|간식)(?:.{0,12})$/.exec(t)) ||
      (m = /^(?:(\S+?)(?:으로|로)? )?(?:에어 ?프라이어|에어 ?후라이어|에프)(?:에|로)(?:만)? ?뭐 ?(?:해 ?먹지|만들지|해 ?먹을까|만들까|돌려 ?먹지|구워 ?먹지|돌리지|굽지|만들 ?수 ?있어|할 ?수 ?있어)$/.exec(t))) {
      if (!m[1] || /^(?:오늘|저녁|점심|아침|간식|야식|지금|냉장고|집에서|간단|추천)/.test(m[1])) return '에어프라이어로 만드는 요리 추천해 줘';
    }
    // '전자레인지로 되는 요리'·'렌지에 돌려 먹을 거'
    if (/^(?:전자 ?레인지|전자 ?렌지|렌지|레인지)(?:에|로|용)?(?:만)? ?(?:간단히 |그냥 )?(?:(?:되는|만드는|만들|할 ?수 ?있는|하는|해 ?먹을|해 ?먹는|돌려 ?먹을|돌리면 ?되는|돌리는|돌릴) ?)?(?:요리|거|것|음식|메뉴|반찬|레시피|간식)(?:.{0,12})$/.test(t) ||
      /^(?:전자 ?레인지|전자 ?렌지|렌지|레인지)(?:에|로)(?:만)? ?뭐 ?(?:해 ?먹지|만들지|해 ?먹을까|만들까|돌려 ?먹지|돌리지|만들 ?수 ?있어|할 ?수 ?있어)$/.test(t)) return '전자레인지로 만드는 요리 추천해 줘';
    // '더워서 불 쓰기 싫어'·'불 안 쓰고 되는 요리' → 불 없이 만드는 요리
    if (/^(?:(?:너무 )?더워서 |오늘은? |덥고 )?(?:가스 ?|가스레인지 ?)?불(?:을)? ?(?:없이|안 ?(?:쓰고|켜고|쓰는|켜는)|(?:쓰지|켜지) ?않(?:고|는))(?: (?:되는|만드는|만들|할 ?수 ?있는|하는|해 ?먹을|해 ?먹는))? ?(?:요리|거|것|음식|메뉴|반찬)(?:.{0,12})$/.test(t) ||
      /^(?:(?:너무 )?더워서 |오늘은? )?(?:가스 ?)?불(?:을)? ?(?:쓰기|켜기) (?:싫어|싫다|귀찮아)$/.test(t)) return '불 없이 만드는 요리 추천해 줘';
    if ((m = /^이번 ?주(?:에)? ((?:식단|메뉴|식단표)에(?:다가?)? .+)$/.exec(t))) t = text = m[1];
    var ASK = '(?:어|지|더라|나|니|어요|는지 ?(?:좀 )?(?:봐|알려|보여|말해) ?(?:줘|주세요|줄래))';
    if (new RegExp('^(?:장보기|장볼 ?거|살 ?거)(?: ?목록| ?리스트)?(?:에|에다)? (?:뭐|뭘|무엇을) ?(?:넣었|적었|담았|적어 ?놨|담아 ?놨|넣어 ?놨)' + ASK + '$').test(t)) return '장보기 뭐 있어';
    m = new RegExp('^(?:(오늘|아까|방금|어제|그저께|그제|이번 ?주에?|지난 ?주에?|(?:지난 ?주 ?)?[월화수목금토일]요일에?|(?:[0-9]{1,2}월 ?)?[0-9]{1,2}일에?|[0-9]{1,2}월에|이번 ?달에?|지난 ?달에?) )?(?:(?:내가|우리|엄마가|아빠가|남편이|아내가|냉장고에|마트에서|시장에서) )*(?:뭐|뭘|무엇을|무얼|무슨 ?거|어떤 ?거) ?(샀|사 ?왔|사 ?놨|사다 ?놨|넣었|넣어 ?놨|채웠)' + ASK + '$').exec(t);
    // '뭐 샀어'만은 무엇을 샀는지 되묻는 답이 따로 있어요
    if (m && !(!m[1] && /^뭐 ?샀/.test(t))) return (/^(?:아까|방금)$/.test(m[1] || '') ? '오늘' : m[1] || '이번 주에') + ' 뭐 샀어';
    m = /^(\S.*?)(?:을|를|은|는)? (?:다 )?(먹었|샀|버렸|넣었|얼렸|뜯었)(?:던가|었던가|었나|는지 ?(?:좀 )?(?:봐|알려|말해|확인해) ?(?:줘|주세요|줄래)|는지 ?알아)$/.exec(t);
    if (m && !ASK_WORD.test(m[1])) return m[1] + ' ' + m[2] + '나';
    return text;
  }
  // 재료 이름에 이런 낱말이 있으면 물어본 말이에요. '누가'·'뭐'라는 재료를 넣거나 먹은 것으로 적지 않아요.
  var ASK_WORD = /(?:^|\s)(?:뭐|뭘|무엇을?|무얼|무슨|어떤|언제|누가|누구|왜|어디|어디서|어디에|얼마|얼마나|얼마에|몇)(?=\s|$)|(?:먹었|샀|버렸|넣었|얼렸|왔)(?:는지|던가|나|지|니)(?=\s|$)/;
  // '우유 왜 버렸어'·'두부 언제 뜯었어': 묻는 낱말이 끝의 동사 바로 앞에 있으면 물어본 말이에요
  var ASK_VERB = /(?:^|\s)(?:뭐|뭘|왜|언제|누가|어디서|어디에|무슨 ?거|어떤 ?거|몇 ?(?:개|번|병|봉|팩|모|통)) ?(?:다 |또 )?(?:샀|사 ?왔|먹었|버렸|얼렸|넣었|뜯었|뒀|열었)(?:어|어요|지|나|니|더라|는지.*)$/;
  var ASK_CHANGES = /^(?:add|eat|waste|freeze|move|opened|shop-add|shop-remove|shop-done|shop-swap|qty-set|remove|spend)$/;
  function askSafe(cmd, text) {
    if (!cmd || typeof cmd !== 'object') return cmd;
    var c = cmd.intent === 'confirm' && cmd.cmd ? cmd.cmd : cmd;
    // '누가 먹었어'에 '누가는 냉장고에 없어요'라고 답하지 않아요
    if (/^(?:search|record-ask|item-ask)$/.test(c.intent) && [].concat(c.names || []).some(function (n) { return /^(?:뭐|뭘|무엇|언제|누가|누구|왜|어디|어디서|얼마나?|몇|몇 (?:개|번)|(?:어제|아까|엄마가|우리) (?:누가|왜|언제))$/.test(String(n).trim()); })) return { intent: 'unknown', asked: true, text: c.text || text };
    if (!ASK_CHANGES.test(c.intent)) return cmd;
    var said = [].concat(c.names || [], c.lines || [], c.name || [], c.to && c.intent === 'shop-swap' ? c.to : []);
    var whole = String(c.text || text || '').trim().replace(/[.!?~\s]+$/, '');
    return said.some(function (n) { return ASK_WORD.test(String(n)); }) || ASK_VERB.test(whole) ? { intent: 'unknown', asked: true, text: c.text || text } : cmd;
  }
  /**
   * 냉장고에 적힌 이름과 다르게 부른 재료를 적힌 이름으로 바꿔 들어요: 계란이 있을 때 '달걀 지워 줘' → '계란 지워 줘'.
   * 말한 이름이 그대로 있으면(또는 그 이름의 요리면) 바꾸지 않고, 새로 산 말과 요리 묻는 말은 들은 그대로 둬요.
   */
  function sameSay(text, ctx) {
    var items = ctx && ctx.items || [];
    if (!ctx || !ctx.same || !items.length || !text || /샀|사 ?왔|사 ?옴|사다 ?(?:놨|뒀|줬)|구매|주문|배송|시켰|받았|선물|얻었|얻어|[0-9천만] ?원|싫어|못 ?먹|안 ?먹|알레르기|알러지|레시피|만드는|끓이는|넣은|들어간|이름/.test(text)) return text;
    var has = function (n) { return items.some(function (it) { return normalize(it.name) === normalize(n); }); };
    ctx.same.forEach(function (row) {
      var g = row.split(','), mine = g.filter(has);
      if (mine.length !== 1) return;
      g.forEach(function (n) {
        // 한 글자 이름은 다른 말에 섞이기 쉬워서('물 마셨어', '파 볶음') 말 맨 앞이나 '랑' 뒤에서만 봐요
        if (n === mine[0] || dishNamed(n, ctx) || n.length > 1 && items.some(function (it) { return normalize(it.name).indexOf(normalize(n)) >= 0 && normalize(it.name) !== normalize(mine[0]); })) return;
        text = text.replace(new RegExp('(^|\\s)' + n + '(을|를|이|가|은|는|도|만|랑|이랑|하고|과|와|로|으로|의)?(?=\\s|$|[?!.,~])', 'g'), function (all, sp, jo, at, whole) {
          var before = whole.slice(0, at).trim().split(/\s+/).pop(), after = whole.slice(at + all.length).trim().split(/[\s?!.,~]+/)[0];
          if (n.length < 2 && before && !/(?:랑|하고|과|와|,)$/.test(before)) return all;
          if (before && knownFood(before, ctx) || !jo && after && (knownFood(after, ctx) || knownFood(n + after, ctx) || knownFood(after.replace(/(?:을|를|이|가|은|는|도|만|랑|이랑|하고)$/, ''), ctx)) || /^(?:데|곳|요리|전|국|찌개|볶음|무침|조림|말이|찜|탕|가루)$/.test(after)) return all;
          var w = mine[0];
          return sp + w + (!jo ? '' : /^(?:을|를)$/.test(jo) ? josa(w, '을', '를') : /^(?:이|가)$/.test(jo) ? josa(w, '이', '가') : /^(?:은|는)$/.test(jo) ? josa(w, '은', '는') : /^(?:랑|이랑)$/.test(jo) ? josa(w, '이랑', '랑') : /^(?:과|와)$/.test(jo) ? josa(w, '과', '와') : /^(?:로|으로)$/.test(jo) ? josa(w, '으로', '로') : jo);
        });
      });
    });
    return text;
  }
  function splitVoiceIn(text, ctx) {
    if (typeof text === 'string') {
      text = sameSay(text, ctx);
      var bin = trashSay(text);
      if (bin) return [bin];
      var cut = ctx && cutSay(text, ctx);
      if (cut) return [cut];
      var dayAsk = ctx && pastDaySay(text, ctx);
      if (dayAsk) return [dayAsk];
      var told = tellSay(text);
      if (told && told.intent) return [told];
      if (told) text = told;
      // '장보기에서 우유 말고 두유로 바꿔 줘' = '장보기에서 우유를 두유로 바꿔 줘'
      text = String(text || '').replace(/^((?:장보기|장볼 ?거|살 ?거|쇼핑)(?: ?목록| ?리스트)?(?:에서|에)?) (\S+) (?:말고|대신에?|빼고) (\S+(?:으로|로)) (바꿔|바꾸)/, function (_, at, a, b, v) { return at + ' ' + a + josa(a, '을', '를') + ' ' + b + ' ' + v; });
      var inPlan = ctx && ctx.presets && (planPickSay(text, ctx) || planInSay(text, ctx));
      if (inPlan && inPlan.intent) return [inPlan];
      if (inPlan) text = inPlan;
      text = usePlain(text, ctx);
      // '맛없어서 우유 안 먹어'의 '맛'은 떨어진 재료가 아니에요
      text = text.replace(/(^|\s)맛(?:이)? ?없어서 (?=\S)/, '$1');
      var fixing = logSay(text, ctx);
      if (fixing) return [fixing];
      var care = careSay(text, ctx);
      if (care) return [care];
      var round = roundSay(text, ctx);
      if (round && round.intent) return [round];
      var lapse = lapseSay(round, ctx);
      if (lapse && lapse.intent) return [lapse];
      text = buyTalk(endedUp(eachPaid(lapse)));
    }
    text = kindWords(plainWords(realPart(tidySay(dateFirst(yearWord(text, ctx), ctx))), ctx), ctx);
    // '두부 사는 걸 깜빡하고 우유 샀어': 두부는 장보기로, 우유는 산 것으로
    var fg = /^(\S+(?: \S+)?) (?:사는|살) (?:걸|거|것을|것) (?:깜빡하|깜박하|까먹|잊|잊어버리)고 (?:그냥 )?(\S+ .+)$/.exec(String(text || '').trim());
    if (fg && ctx) return splitVoice(fg[1] + ' 사는 걸 깜빡했어', ctx).concat(splitVoice(fg[2], ctx));
    var odd = mixSay(text, ctx);
    if (odd) return odd;
    var edit = planEdit(text, ctx);
    if (edit) return edit;
    var where = moveAsk(text, ctx);
    if (where) return [where];
    var held = heldBack(text, ctx);
    if (held) return held;
    text = joinBuy(text);
    if (kitchenQuiz(text, ctx)) return [String(text).trim()];
    text = qtySay(text, ctx);
    text = gluePair(String(text).replace(/([가-힣]) (?:만들어서|해서) (?=넣어|넣었|냉장|냉동)/, '$1 '), ctx); // '멸치볶음 만들어서 넣어 줘'
    var said = String(text).trim();
    // '얼마나 남았는지 알려 주세요'에 '네 쪽'·'반'·'300미리'라고만 답해도 알아들어요.
    var ans = ctx && ctx.askLeft && /^(?:이제 |한 )?((?:(?:반|절반)(?: ?(?:봉지|봉|팩|통|병|모|단|개|박스|상자|망|포대|장|송이|포기|캔))?|조금|(?:[0-9]+(?:\.[0-9]+)?|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(?:쪽|토막|뿌리|가닥|대|덩어리|톨|점|포|꼬치|인분|잎|장|조각|개|알|잔|컵|ml|kg|킬로|키로|g|그램|봉지|봉|팩|통|모|단|박스|상자|망|포대|송이|포기|캔|병|마리)))(?: ?(?:정도|쯤|만))?(?: ?(?:요|이요|이야|이에요|예요))?[.!]*$/.exec(said);
    if (ans) text = said = ctx.askLeft + ' ' + ans[1] + ' 남았어';
    var ro = restOf(text, ctx) || dishTalk(text, ctx) || dateMeal(text, ctx) || madeSay(text, ctx) || lackSay(text, ctx) || buySay(text, ctx) || wishSay(text, ctx) || putSay(text, ctx) || mixEat(text, ctx);
    if (ro) return ro;
    var ks = keepSome(text, ctx);
    if (ks) return [ks];
    var lq = leftQty(text, ctx);
    if (lq) return [lq];
    var nd = notDone(text, ctx);
    if (nd) return [nd];
    text = boughtAnd(text);
    var bw = buyWhen(text, ctx) || boughtPut(plainAgo(text, ctx && ctx.today), ctx);
    if (bw) { bw.text = said; return [bw]; }
    text = plainAgo(text, ctx && ctx.today);
    var cl = clauseSay(text, ctx);
    if (cl) return cl;
    ctx = withRare(text, ctx);
    var hom = leftoverSay(text, ctx || {}) || tripSay(text, ctx || {}) || dishSay(text, ctx || {}) || homeSay(text, ctx || {});
    if (hom) return hom.intent ? [String(text).trim()] : hom;
    text = gapSay(text, ctx || {});
    var due = dueSay(text, ctx || {}) || placeSay(text, ctx || {});
    if (due) return due;
    var opn = openSay(text, ctx || {});
    if (opn) return opn.intent ? [String(text).trim()] : opn;
    if (pretendAsk(text, ctx || {}) || recordAsk(text, ctx || {})) return [String(text).trim()];
    var shp = shopSay(text, ctx || {});
    if (shp && shp.intent) return [String(text).trim()];
    text = shp;
    text = multiSay(measureSay(spaceFix(text, ctx || {})), ctx || {});
    if (pastSay(text, ctx || {}) || cookLeft(text, ctx || {})) return [String(text).trim()];
    var pp = pastParts(text, ctx || {});
    if (pp) return pp;
    var ctn = cookThen(text, ctx || {});
    if (ctn) return ctn;
    var lft = leftSay(text, ctx || {});
    if (lft) return lft;
    var ny = fixSay(text, ctx || {});
    if (ny === text) ny = stateSay(text, ctx || {});
    if (ny === text) ny = notYetSay(text, ctx || {});
    if (ny && ny.intent) return [String(text).trim()];
    text = ny;
    var ds = dateSay(text, ctx || {});
    if (ds && ds.intent) return [String(text).trim()];
    text = ds;
    if (cookSay(text, ctx || {})) return [String(text).trim()];
    var exc = exceptSay(text, ctx || {});
    if (exc && exc.intent) return [String(text).trim()];
    text = giveSay(exc, ctx || {});
    if (giveAbsent(text, ctx || {})) return [String(text).trim()];
    var t = plainSay(hangulDates(String(text || '').trim()), ctx || {});
    if (avoidAsk(t, ctx || {}) || hideAsk(t, ctx || {}) || withoutAsk(t, ctx || {}) || purposeAsk(t, ctx || {}) || gentleAsk(t, ctx || {}) || fixAsk(t, ctx || {})) return [t];
    // '두부 다 먹었는데 또 샀어' → 먹고, 새로 넣기
    var again = /^(.+?)\s+(?:다\s*)?(먹었|마셨|썼|버렸)(?:는데|고|어서|지만)\s+(?:또|다시|새로)\s*(?:하나\s*)?(?:샀|사\s*왔)(?:어|다|음|어요|습니다)?[\s.!~]*$/.exec(t);
    if (again && foodList(again[1], ctx || {})) return [again[1] + ' 다 ' + again[2] + '어', again[1] + ' 샀어'];
    t = tidyBuy(t, ctx || {});
    // '두부 사야 해 그리고 우유도' → 뒤에 이름만 있으면 앞말과 같은 뜻이에요.
    var more = /^(\S.*?)\s*(샀어|사\s*왔어|사야\s*(?:해|돼)|버렸어|먹었어|담아\s*줘|넣어\s*줘)(?:요)?[,.]?\s+(?:그리고|또|아\s*그리고|아\s*맞다|참)\s+(.+?)(?:도|이랑|랑)?(?:요)?[\s.!~]*$/.exec(t);
    if (more && foodList(more[3].replace(/도(?=\s|$)/g, ''), ctx || {})) return splitVoice(more[1] + ' ' + more[2], ctx).concat(splitVoice(foodList(more[3].replace(/도(?=\s|$)/g, ''), ctx || {}).join(', ') + (/장보기|장바구니/.test(more[1]) ? ' 장보기에 ' : ' ') + more[2], ctx));
    // '바나나 두 개 샀는데 하나는 얼렸어' → 하나는 냉장, 하나는 냉동
    var half = /^(\S+)\s+(두|세|네|다섯|[2-5])\s*(개|봉지?|팩|모|통|병|마리|단)\s*샀는데\s+(?:하나는|한\s*\S+는|나머지\s*하나는)\s+(?:얼렸|냉동했|냉동실에\s*넣었)(?:어|다|음|어요)[\s.!~]*$/.exec(t);
    if (half) { var hn = { '두': 2, '세': 3, '네': 4, '다섯': 5 }[half[2]] || Number(half[2]); return [half[1] + ' ' + (hn - 1) + half[3] + ' 샀어', half[1] + ' 1' + half[3] + ' 냉동실에 넣어 줘']; }
    t = untangle(t, ctx);
    if (/\n/.test(t)) return t.split('\n');
    // '1월 말까지'·'2027년 1월 5일'·'…까지인 거 샀어' → '1월 31일까지 샀어'처럼 날짜만 남겨 이름에 섞이지 않게
    if (ctx && ctx.today && /(까지|기한)/.test(t)) {
      t = t.replace(/(?:20)?\d{2}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\s*월\s*(?:말|중순|초)(?=\s*(?:까지|인|로|으로|이|야|에|$))/g, function (m) {
        var y = /년/.test(m), md = m.replace(/^.*년\s*/, ''), d = parseSpokenDate(md, ctx.today);
        return !d || (y && d.slice(2, 4) !== /(\d{2})\s*년/.exec(m)[1]) ? m : Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일';
      }).replace(/(까지|\d\s*일)\s*(인|짜리)\s*(거|걸|것|걸로)\s+(?=(샀|사\s*왔|사왔|넣|추가))/, function (m, a) { return (/까지/.test(a) ? a : a + '까지') + ' '; })
        .replace(/(까지|기한\s*(?:이|은)?\s*(?:[0-9]{1,2}\s*월\s*)?[0-9]{1,2}\s*일)\s*(?:인|짜리)\s+(?=\S.*(?:샀|사\s*왔|사왔|넣|추가))/, function (m, a) { return (/까지/.test(a) ? '' : a.replace(/^기한\s*(이|은)?\s*/, '')) + '까지 '; }); // '1월 5일까지인 우유 샀어'
    }
    if (cookSkip(t, ctx) || WITHOUT_RE.test(t)) return [t];
    // '내일 아침은 계란찜 점심은 비빔밥' → 끼니마다 하나씩
    var meals = /^(\S*(?:오늘|내일|모레|글피|요일)(?:은|엔|에)?)\s+((?:아침|점심|저녁)\S*\s+.+)$/.exec(t);
    if (meals && ctx && (ctx.recipes || []).length) {
      var mp = meals[2].replace(/(\S)[,]?\s+(?=(아침|점심|저녁)(은|는|에|엔|에는|으로)?\s)/g, '$1\n').split('\n');
      if (mp.length > 1 && mp.some(function (x) { return ctx.recipes.some(function (q) { return x.indexOf(q.name) >= 0; }); }) && mp.every(function (x) { return /^(아침|점심|저녁)\S*\s+\S/.test(x) && !/(뭐|먹었|샀|추천|있어|버렸)/.test(x); })) {
        var tailM = /(로|으로)?\s*(해\s*줘|넣어\s*줘|먹을래|먹을\s*거야|할래)[\s.!~]*$/.exec(mp[mp.length - 1]);
        return mp.map(function (x) { return meals[1].replace(/(은|엔|에)$/, '') + ' ' + x.replace(/[이하]?고$/, '') + (tailM && x !== mp[mp.length - 1] ? '로 해줘' : ''); });
      }
    }
    var exps = splitExpiries(t, ctx);
    if (exps) return exps;
    // '우유 1팩은 얼리고 1팩은(나머지는) 먹었어' → 뒷말에도 재료 이름을 붙여요.
    var amtRe = '(?:\\d+|한|두|세|네|다섯)\\s*(?:개|모|봉지|봉|팩|병|캔|통|마리|알|덩이|조각|줄)|하나|둘|셋|반';
    t = t.replace(new RegExp('^(\\S+)\\s+(' + amtRe + ')(?:은|는)?\\s+(\\S+고)\\s+(' + amtRe + '|나머지)(은|는)?\\s+(?=\\S+$)'), function (m, nm, a1, v, a2) { return nm + ' ' + a1 + ' ' + v + ' ' + nm + ' ' + (a2 === '나머지' ? '다' : a2) + ' '; });
    // 'X 빼고 다 샀어'는 '빼고'가 '이것 말고'라는 뜻이라 나누지 않아요.
    if (/빼고\s*(다|전부|모두|나머지)/.test(t)) return [t];
    // '두부 1모 넣고 끓였어'는 넣기가 아니라 요리에 쓴 거라 나누지 않아요.
    if (/넣고\s+(\S+\s+)?(끓였|볶았|구웠|부쳤|쪘|무쳤|비볐|말았|만들었|해\s*먹었|조렸|졸였|삶았|튀겼)/.test(t)) return [t];
    // '우유 5천원이랑 계란 7천원 샀어' → 값이 여러 개면 하나씩 나눠 적어요.
    if (!/(예산|식비|한도|합쳐|총|할인|깎|원\s*에서|중에|남았|거슬러)/.test(t)) {
      var WON = /((?:[0-9][0-9,.]*|[일이삼사오육칠팔구십백천만]+)(?:\s*(?:[0-9]+|[만천백]))*\s*원)(어치|짜리|에|이고|이랑|하고|,|어치랑|어치하고)*\s+(그리고\s+)?/g;
      var cuts = t.replace(WON, '$1\n').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      var verbS = /^(샀어|샀다|썼어|사\s*왔어|사왔어)(요)?[.!~]*$/.test(cuts[cuts.length - 1] || '') ? cuts.pop() : '';
      if (cuts.length > 1 && cuts.every(function (x) { return /원$/.test(x) && !/^([0-9]|[일이삼사오육칠팔구십백천만]+\s*원)/.test(x) && !/고\s/.test(x); })) {
        var dayS = (cuts[0].match(/^(오늘|어제|그저께|그제)\s/) || [''])[0];
        var bills = cuts.map(function (x, i) { return (i && dayS ? dayS : '') + x + (verbS ? ' ' + verbS : ''); });
        if (bills.every(function (x) { var z = parseVoiceCommand(x, ctx); return z.intent === 'spend' && z.amount; })) return bills;
      }
    }
    var marked = t
      .replace(/(\S*?)(었고|았고|했고|렸고|웠고|셨고)(\s+|,\s*)(그리고\s+)?/g, function (m, a, b) { return a + b.slice(0, -1) + '\n'; })
      .replace(/(\S+고)(\s+|,\s*)(?!(싶|있|말|나서|보니))(그리고\s+)?/g, function (m, w) { return CLAUSE_END[w] ? CLAUSE_END[w] + '\n' : m; })
      .replace(/\s*(그리고\s*나서|그\s*다음에|그다음에|다음에|그리고\s*또)\s+/g, '\n')
      .replace(/(어|요|줘|다|해|봐)[.,!]?\s+그리고\s+/g, '$1\n')
      .replace(/[.。]\s+/g, '\n')
      .replace(/(먹어서|먹었으니까|써서|썼으니까|마셔서|마셨으니까|떨어져서|떨어졌으니까|샀으니까|사\s*왔으니까)(\s+|,\s*)/g, function (m, w) { return (CLAUSE_SO[w.replace(/\s+/g, '')] || w) + '\n'; });
    var parts = marked.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    if (parts.length < 2) return [t];
    // 뒤 조각에 재료 이름이 없으면 앞 조각의 이름을 이어 붙여요('두부 버리고 장보기에 추가해' → '두부 장보기에 추가해').
    var parsed = [];
    for (var pi = 0; pi < parts.length; pi++) {
      var r = parseVoiceCommand(parts[pi], ctx);
      var nm = (r.names && r.names.length ? r.names : r.lines && r.lines.length ? r.lines : null);
      if (pi > 0 && !nm && !r.name && !r.amount && parsed[pi - 1] && parsed[pi - 1].nm) {
        var withName = parsed[pi - 1].nm.join(' ') + ' ' + parts[pi];
        var r2 = parseVoiceCommand(withName, ctx);
        if (/^(shop-add|add|eat|waste|freeze|move|item-remove|shop-remove)$/.test(r2.intent)) { parts[pi] = withName; r = r2; nm = parsed[pi - 1].nm; }
      }
      parsed.push({ r: r, nm: nm ? nm.map(function (x) { return String(x).replace(/\s+(다|도|좀)$/, ''); }) : null });
    }
    var ok = parsed.every(function (x) { return x.r.intent !== 'unknown' && x.r.intent !== 'nav'; });
    if (!ok) return [t];
    // 같은 일을 두 번 하지 않게: 같은 종류(넣기·담기)가 이어지면 뒤의 자세한 말만 남겨요.
    var keep = parts.filter(function (p, i) {
      var nx = parsed[i + 1];
      return !(nx && nx.r.intent === parsed[i].r.intent && /^(add|shop-add)$/.test(nx.r.intent) && nx.nm && parsed[i].nm &&
        parsed[i].nm.every(function (n) { return nx.nm.some(function (m) { return canonical(m) === canonical(n); }); }));
    }).filter(function (p) {
      // '대파 샀으니까 장보기에서 지워줘': 넣으면 장보기에서 저절로 빠지니까 뒤의 지우기는 빼요.
      var i = parts.indexOf(p), pv = parsed[i - 1];
      return !(pv && pv.r.intent === 'add' && /^(shop-remove|shop-done)$/.test(parsed[i].r.intent) && pv.nm && parsed[i].nm &&
        parsed[i].nm.every(function (n) { return pv.nm.some(function (m) { return canonical(m) === canonical(n); }); }));
    });
    return keep.length > 1 ? keep : [keep[0] || t];
  }

  /** 못 알아들은 말을 '가르치기'할 때 저장할 열쇠 */
  function voiceLearnKey(text, ctx) {
    ctx = ctx || {};
    var names = []
      .concat((ctx.items || []).map(function (x) { return x.name; }))
      .concat((ctx.recipes || []).map(function (x) { return x.name; }))
      .concat(ctx.shopping || [])
      .concat((ctx.presets || []).map(function (p) { return p.name; }));
    return voiceKey(String(text || '').trim(), mentionedNames(text, names));
  }

  /**
   * 🏅 배지: 구매와 상관없이 앱을 잘 쓰면 모여요.
   * 돌려주는 값: [{id, emoji, name, desc, got, n, goal}]
   */
  function badges(st, today) {
    st = st || {};
    var hist = st.history || [];
    var consumed = hist.filter(function (h) { return h.action === 'consumed'; });
    var rescued = consumed.filter(function (h) { return h.rescued; }).length;
    var cooked = (st.cooked || []).length;
    var weekAgo = addDays(today, -6);
    var week = hist.filter(function (h) { return h.at >= weekAgo && h.at <= today; });
    var weekEat = week.filter(function (h) { return h.action === 'consumed'; }).length;
    var weekWaste = week.filter(function (h) { return h.action === 'wasted'; }).length;
    var voiceOk = ((st.voice || {}).log || []).filter(function (x) { return x.ok; }).length;
    var b = st.settings && st.settings.budget;
    var prev = addDays(today.slice(0, 7) + '-01', -1).slice(0, 7);
    var prevSpent = (st.purchases || []).reduce(function (a, p) { return p && p.price > 0 && typeof p.at === 'string' && p.at.slice(0, 7) === prev ? a + p.price : a; }, 0);
    var mk = function (id, emoji, name, desc, n, goal) { return { id: id, emoji: emoji, name: name, desc: desc, n: Math.min(n, goal), goal: goal, got: n >= goal }; };
    return [
      mk('rescue1', '🌱', '첫 구조', '기한 3일 안쪽 재료를 버리지 않고 먹기', rescued, 1),
      mk('rescue10', '🦸', '구조 대장', '기한 다 된 재료 10번 구하기', rescued, 10),
      mk('cook1', '🍳', '첫 요리', '냉장고 재료로 요리하고 \'요리했어요\' 누르기', cooked, 1),
      mk('cook10', '👩‍🍳', '파먹기 요리왕', '냉장고 재료로 10번 요리하기', cooked, 10),
      mk('eat30', '😋', '알뜰 먹보', '재료 30번 다 먹기', consumed.length, 30),
      mk('cleanweek', '✨', '버린 것 없는 한 주', '최근 7일 동안 3번 넘게 먹고 하나도 안 버리기', weekWaste ? 0 : weekEat, 3),
      mk('budget', '🐷', '예산 지킴이', '한 달 식비를 정하고 지난달을 예산 안에서 끝내기', b && prevSpent > 0 && prevSpent <= b ? 1 : 0, 1),
      mk('check', '🔍', '냉장고 점검', '냉장고 점검 한 번 끝내기', st.settings && st.settings.lastCheck ? 1 : 0, 1),
      mk('voice10', '🎙️', '말로 척척', '말로 하기 10번 성공', voiceOk, 10),
      mk('import1', '🧾', '영수증 박사', '구매내역이나 영수증으로 재료 한 번에 넣기', (st.imports || []).length, 1),
      mk('plan1', '📅', '식단 계획러', '일주일 식단 짜기', st.plan && st.plan.days && st.plan.days.length ? 1 : 0, 1),
      mk('myrecipe1', '📝', '나만의 레시피', '내 레시피 하나 적어 두기', (st.myRecipes || []).length, 1)
    ];
  }

  /** 받을락 말락 한 배지(남은 비율이 가장 작은 것). 없으면 null */
  function nextBadge(list) {
    var left = (list || []).filter(function (b) { return !b.got && b.goal > 1 && b.n > 0; });
    left.sort(function (a, b) { return (a.goal - a.n) / a.goal - (b.goal - b.n) / b.goal; });
    return left[0] || null;
  }

  /** 최근 다 먹었는데 냉장고에도, 장보기 목록에도 없는 재료 */
  function shoppingSuggestions(history, items, shopping, today, windowDays, synonyms) {
    var since = addDays(today, -(windowDays || 14));
    var seen = {};
    var out = [];
    var has = function (list, name) {
      return list.some(function (x) { return canonical(x.name, synonyms) === canonical(name, synonyms); });
    };
    history.slice().sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; }).forEach(function (h) {
      if (h.action !== 'consumed' || !isISODate(h.at) || h.at < since) return;
      var key = canonical(h.name, synonyms);
      if (seen[key]) return;
      seen[key] = true;
      if (has(items, h.name)) return;
      if (has(shopping, h.name)) return; // 산 걸로 체크하고 아직 냉장고에 안 넣은 것도 또 권하지 않아요
      out.push({ name: h.name, emoji: h.emoji || '' });
    });
    return out.slice(0, 8);
  }

  /**
   * 사서 다 먹기까지 걸린 날. 기록에 적힌 날수를 먼저 쓰고, 예전 기록은 먹기 전 마지막으로 산 날로 셈해요(두 달 넘으면 다른 것으로 봐요).
   * {n, avg, min, max} 또는 null. 최근 8번까지만 봐요.
   */
  function eatPace(name, history, purchases, synonyms) {
    var k = canonical(name, synonyms), used = {}, got = [];
    var buys = (purchases || []).filter(function (p) { return p && isISODate(p.at) && canonical(spendFood(p.name) || '', synonyms) === k; });
    (history || []).filter(function (h) { return h && h.action === 'consumed' && isISODate(h.at) && canonical(h.name, synonyms) === k; })
      .sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; }).forEach(function (h) {
        if (typeof h.days === 'number') { if (h.days >= 0) got.push(h.days); return; }
        var b = buys.filter(function (p) { return p.at <= h.at && !used[p.at]; }).sort(function (x, y) { return x.at < y.at ? 1 : -1; })[0];
        var d = b ? daysBetween(b.at, h.at) : -1;
        if (d >= 0 && d <= 60) { used[b.at] = 1; got.push(d); }
      });
    got = got.slice(0, 8);
    if (!got.length) return null;
    return { n: got.length, avg: Math.round(got.reduce(function (a, d) { return a + d; }, 0) / got.length), min: Math.min.apply(null, got), max: Math.max.apply(null, got) };
  }

  /**
   * 장보기가 비었을 때 눌러 담을 재료. 다른 날 두 번 이상 샀거나 먹은 것이 먼저이고, 모자라면 흔한 재료(common)로 채워요.
   * 집에 있는 것과 못 먹는 것은 권하지 않아요.
   */
  function oftenBuys(st, common, presets, synonyms, n) {
    var days = {}, key = function (x) { return canonical(x, synonyms); };
    (st.purchases || []).filter(function (p) { return p && p.source !== '직접'; }).concat(st.history || []).forEach(function (r) {
      var nm = r && normalize(r.name), p = nm && r.action !== 'wasted' && presets.filter(function (x) { return presetKeys(x).indexOf(nm) >= 0; })[0];
      if (p && isISODate(r.at)) (days[p.name] = days[p.name] || {})[r.at] = 1;
    });
    var count = function (x) { return Object.keys(days[x]).length; };
    var mine = Object.keys(days).filter(function (x) { return count(x) > 1; }).sort(function (a, b) { return count(b) - count(a); });
    var seen = (st.items || []).map(function (i) { return key(i.name); }), avoid = (st.settings || {}).avoid || [];
    return mine.concat(common).filter(function (x) {
      if (seen.indexOf(key(x)) >= 0 || (avoid.length && recipeAvoided({ name: x, ingredients: [x] }, avoid, synonyms))) return false;
      seen.push(key(x));
      return true;
    }).slice(0, n);
  }

  /* ---------- 쇼핑몰 구매내역 가져오기 ---------- */

  // 이름이 직접 보이는 쇼핑몰을 먼저 보고, 없으면 배송 서비스 이름으로 짐작합니다.
  var SOURCE_NAMES = [
    ['쿠팡', /쿠팡|coupang/i],
    ['G마켓', /g\s*마켓|지마켓|gmarket/i],
    ['옥션', /옥션|auction/i],
    ['11번가', /11번가|11st/i],
    ['토스쇼핑', /토스\s*쇼핑|toss/i],
    ['컬리', /컬리|kurly/i],
    ['네이버쇼핑', /네이버|스마트스토어|naver/i],
    ['SSG', /ssg|쓱배송|이마트/i],
    ['배민', /b마트|배민/i],
    ['오아시스', /오아시스/i],
    ['홈플러스', /홈플러스/i]
  ];
  var SOURCE_HINTS = [
    ['쿠팡', /로켓\s*(배송|프레시|와우)/],
    ['G마켓', /스마일\s*배송|스마일\s*클럽/]
  ];

  function detectSource(text) {
    var t = String(text || '');
    var i;
    for (i = 0; i < SOURCE_NAMES.length; i++) if (SOURCE_NAMES[i][1].test(t)) return SOURCE_NAMES[i][0];
    for (i = 0; i < SOURCE_HINTS.length; i++) if (SOURCE_HINTS[i][1].test(t)) return SOURCE_HINTS[i][0];
    return '';
  }

  var FULL_DATE = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/;
  var SHORT_DATE = /(?:^|[^\d.])(\d{1,2})\s*[./월]\s*(\d{1,2})\s*일?(?!\s*(?:kg|g|ml|l|리터|개|입|구|%|\d))/i;
  var DATE_WORDS = /주문|도착|배송|결제|구매|출고|수령/g;

  /**
   * 한 줄에서 주문일·도착일을 찾습니다. 상품명 속 숫자(1.5L 등)를 날짜로 오해하지 않도록
   * 날짜를 빼고 남은 글자가 몇 자 안 되는 '날짜 줄'에서만 짧은 날짜(12/16)를 읽습니다.
   * 연도가 없으면 오늘 기준 가장 가까운 과거로 봅니다.
   */
  function parseDateIn(line, today) {
    // '주문일자 2026.12.27 (주문번호 …)', '12월 29일 (화) 오후 7:12' → 번호와 시각은 떼고 봐요
    line = line.replace(/[([]?\s*주문\s*번호.*$/, ' ').replace(/(?:오전|오후|AM|PM)?\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/i, ' ').trim();
    var m = line.match(FULL_DATE);
    var y;
    var mo;
    var d;
    if (m) {
      y = +m[1]; mo = +m[2]; d = +m[3];
    } else {
      m = line.match(SHORT_DATE);
      if (!m) return null;
      var rest = line.replace(m[0], '').replace(DATE_WORDS, '').replace(/\([월화수목금토일]\)|예정|완료|일자|일시|[\s:·|,()\-]/g, '');
      if (rest.length > 4) return null;
      if (!new RegExp(DATE_WORDS.source).test(line) && !/\([월화수목금토일]\)/.test(line) && rest.length > 0) return null;
      mo = +m[1]; d = +m[2];
      y = +today.slice(0, 4);
      var guess = y + '-' + pad(mo) + '-' + pad(d);
      if (isISODate(guess) && guess > today) {
        if (daysBetween(today, guess) <= 14) return today; // 곧 올 도착 예정일
        y -= 1;
      }
    }
    if (m && FULL_DATE.test(line)) {
      // 날짜가 들어간 상품명(예: '2026 햅쌀')은 날짜 줄이 아닙니다.
      var restFull = line.replace(m[0], '').replace(DATE_WORDS, '').replace(/\([월화수목금토일]\)|예정|완료|일자|일시|주문번호.*$|[\s:·|,()\-.]/g, '');
      if (restFull.length > 6) return null;
    }
    var s = y + '-' + pad(mo) + '-' + pad(d);
    if (!isISODate(s)) return null;
    if (s > today) return daysBetween(today, s) <= 14 ? today : null;
    return s;
  }

  // 주문 상태 줄: 아직 안 온 것 / 받은 것
  var IN_TRANSIT = /^(배송\s*중|배송\s*준비\s*중|상품\s*준비\s*중|결제\s*완료|주문\s*완료|주문\s*접수|출고\s*완료|발송\s*완료|배송\s*시작)$/;
  var ARRIVED = /^(배송\s*완료|구매\s*확정(\s*완료)?|수령\s*완료)$/;
  // 취소·반품이 끝난 상품은 냉장고에 넣지 않아요('취소'·'반품' 한 낱말은 단추라서 안 봐요)
  var CALLED_OFF = /^(?:(?:주문|결제|배송|구매|전체|부분)\s?)?(?:취소|반품|환불)\s?(?:완료|됨|되었습니다|처리\s?완료)(?:$|[\s·(,])/;
  var COMING = /^(?:[^가-힣]*)?(?:내일|모레|글피)?\s*(?:\([월화수목금토일]\))?\s*(?:새벽|오전|오후)?\s*(?:까지\s*)?도착\s*(?:예정|보장)$/;
  var NOISE = /^(배송\s*완료|배송\s*중|배송\s*준비\s*중|결제\s*완료|구매\s*확정(\s*완료)?|주문\s*완료|주문\s*접수|상품\s*준비\s*중|출고\s*완료|장바구니(\s*담기)?|재구매|다시\s*구매|리뷰\s*(작성|쓰기)(하기)?|배송\s*조회|교환|반품|취소|교환\s*[,·/]?\s*반품(\s*신청)?|주문\s*상세(\s*보기)?|주문\s*상세보기|판매자.*|문의(하기)?|.*문의하기|더\s*보기|전체|주문\s*내역|주문\s*목록|로켓\s*(배송|프레시|와우)|무료\s*배송|스마일\s*배송|새벽\s*도착|도착\s*보장|오늘\s*도착|내일\s*도착|선물하기|공유하기|쿠폰.*|적립.*|할인.*|.*주문\s*번호.*|배송비.*|총\s*결제.*|결제\s*금액.*|상품\s*금액.*|최종\s*결제.*|받는\s*(분|사람).*|배송지.*|연락처.*|주소.*|결제\s*수단.*|카드.*결제.*|구매\s*내역|상품\s*명|상품\s*정보|주문\s*상품|배송\s*정보|홈|검색|마이(?!셰프).*|my.*)$/i;
  var PRICE_PAIR = /^(?:[가-힣]{0,4}\s*:?\s*)?[\d,]{3,10}\s*원\s*(?:→|->|>|\/|\s)\s*(?:[가-힣]{0,4}\s*:?\s*)?([\d,]{3,10})\s*원(?:\s*[·|/,]?\s*(\d{1,3})\s*개)?$/;
  var PRICE_ONLY = /^(?:판매가|결제|가격|금액)?\s*:?\s*([\d,]{1,10})\s*원(?:\s*[·|/,]?\s*(\d{1,3})\s*개)?$/;
  var COUNT_PRICE = /^(?:수량\s*:?\s*)?(\d{1,3})\s*개\s*[/|·,]?\s*([\d,]{1,10})\s*원$/;
  var COUNT_ONLY = /^(?:수량\s*:?\s*)?(\d{1,3})\s*개$|^수량\s*:?\s*(\d{1,3})/;
  // 상품이 아닌 안내 줄: '쓱배송', '배달팁 0원', '주문금액 37,260원'
  var SHOP_NOTE = /^(?:\S{1,8}\s)?(?:쓱\s?배송|새벽\s?배송|샛별\s?배송|당일\s?배송|배달\s?완료|픽업\s?완료)$|^(?:배달\s?팁|주문\s?금액|즉시\s?할인|총\s?(?:주문\s?)?금액|포장\s?비|봉투\s?값|최소\s?주문\s?금액)(?:\s|:|$)/;
  var SELLER = /^[가-힣A-Za-z]{2,10}\s?(?:마을|농장|농원|과수원|상회|상점|스토어|마켓|유통|수산|축산|농산|청과|식품|푸드|푸드몰|팜)$/i;
  var OPTION = /^(?:옵션|선택|상품\s*옵션|옵션\s*정보)\s*[:：]?\s*(.+)$/;

  function toNumber(s) { return Number(String(s).replace(/[^\d.]/g, '')) || 0; }

  function looksLikeProduct(line) {
    if (/^(?:톳|쑥|잣)\s+\d/.test(line)) return true;
    return line.length >= 4 && /[가-힣]{2,}/.test(line) && (/\d/.test(line) || /[\[\]()]/.test(line) || line.length >= 8);
  }

  /**
   * 옵션 줄('옵션 : 2입 / 1개')에서 주문 개수를 떼어 내고, 상품명에 이미 있는 말은 다시 붙이지 않습니다.
   */
  function addOption(cur, text) {
    var parts = String(text).split(/\s*[/|]\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
    var rest = [];
    parts.forEach(function (p) {
      var c = p.match(/^(?:수량\s*:?\s*)?(\d{1,3})\s*개$/);
      if (c) { cur.count = +c[1]; return; }
      if (normalize(cur.title).indexOf(normalize(p)) >= 0) return;
      rest.push(p);
    });
    if (rest.length) cur.title += ' ' + rest.join(' ');
  }

  /** 상품명 속 수량 정보: 주문 수량, 묶음(x2), 낱개(30구, 10입), 무게·용량, 가격 */
  function parseQuantity(title) {
    var t = String(title || '');
    var r = { count: 0, packs: 1, pieces: 0, size: null, price: null };
    var m;
    // 영수증 줄 끝 금액('… 2개 5,980')은 떼고 봐요. 그래야 '2개'가 수량으로 읽혀요.
    var tailPrice = null;
    // '고등어 한손 400g' → 2마리
    t = t.replace(/((?:고등어|조기|굴비|자반|갈치)\S*\s+)(한|두|세|네|\d{1,2})\s?손(?=\s|$|\()/, function (m0, f, x) { return f + ({ '한': 1, '두': 2, '세': 3, '네': 4 }[x] || Number(x)) * 2 + '마리'; });
    t = t.replace(/(?:한|1)\s?입(?=\s|$)(?!\s*\d+\s*개입)/, ' ').replace(/(?:^|\s)(?:한|두|세|네|다섯|여섯|일곱|\d+)\s?가지(?=\s+[가-힣])/, ' '); // '한입 고구마'의 한입은 크기예요
    t = t.replace(/3분\s?(?=카레|짜장|쇠고기)/, ''); // '3분카레 2개'의 3은 개수가 아니에요
    t = t.replace(/\s+(\d{1,3}(?:,\d{3})+)\s*원?\s*$/, function (m0, n) { tailPrice = toNumber(n); return ''; });
    // 쉼표 없는 값('2모 3000원')과 말로 쓴 값('5개 만원', '만 2천원')도 떼고 봐요. 값이 가운데 있어도('3000원 2모') 같아요.
    t = t.replace(/\s+(\d{3,7}|(?:\d{1,3}(?:,\d{3})+))\s*원(어치|에)?(?=\s|$)/, function (m0, n) { if (!tailPrice) tailPrice = toNumber(n); return ''; })
      .replace(/\s+((?:\d{1,3}\s*[만천]|[일이삼사오육칠팔구]?[만천])(?:\s*(?:\d{1,4}|[일이삼사오육칠팔구]?)\s*[천백]?)?)\s*원(어치|에)?\s*$/, function (m0, w) { var won = parseWon(w + '원'); if (won && !tailPrice) tailPrice = won; return won ? '' : m0; });
    if ((m = t.match(/[,·]\s*(\d{1,3})\s*개\s*$/))) r.count = +m[1];
    // '두부 300g 2개'처럼 용량 뒤에 띄어 쓴 개수도 주문 수량입니다.
    else if ((m = t.match(/(?:\d\s*(?:kg|g|ml|l|리터|구|개입|입|팩|봉|병|장|매|포)|[)\]])\s+(\d{1,3})\s*(?:개|봉지|봉|팩|모|단|병|캔|통|마리)\s*$/i))) r.count = +m[1];
    // '양배추 1/2통' → 0.5
    else if (/(?:^|\s)1\/2\s*(?:통|개|모|단|포기|마리)\s*$/.test(t)) r.count = 0.5;
    // '양파 2개', '대파 2단', '두부 1모'처럼 숫자가 개수 하나뿐이면 그게 수량입니다.
    else if ((m = t.match(/^[^\d]*[가-힣a-z)]\s+(\d{1,3})\s*(개|단|모|봉지|봉|팩|병|캔|통|마리|송이|포기|공기|컵|알|덩이|판|줄|망|박스|포대)\s*$/i))) { r.count = +m[1]; r.countUnit = m[2]; }
    // '두부 2모 반' → 2.5
    else if ((m = t.match(/^[^\d]*[가-힣a-z)]\s+(\d{1,3})\s*(?:개|단|모|봉지|봉|팩|병|캔|통|마리|송이|포기|알|덩이|줄)\s*반\s*$/i))) r.count = +m[1] + 0.5;
    // '두부 반 모'·'수박 반 통' → 0.5
    else if ((m = t.match(/^[^\d]*[가-힣a-z)]\s+반\s*(?:개|단|모|봉지|봉|팩|병|통|마리|송이|포기|덩이)\s*$/i))) r.count = 0.5;
    // 계란 '한 판'·'2판'·'반판' → 30개씩(판은 거의 계란이에요)
    if (!/(피자|김|두부|떡)/.test(t) && (m = t.match(/(?:^|\s)(\d{1,2}|반)\s*판\s*$/))) { r.count = 1; r.pieces = m[1] === '반' ? 15 : 30 * Number(m[1]); }
    if ((m = t.match(/수량\s*:?\s*(\d{1,3})/))) r.count = +m[1];
    if ((m = t.match(/(?:^|[\s\d)\]]|\d\s*(?:g|kg|ml|l))[x×*]\s*(\d{1,3})(?![\d.]|\s*(?:g|kg|ml|l|cm|mm)\b)/i))) r.packs = +m[1];
    if ((m = t.match(/(\d{1,3})\s*(?:개입|구|입|미)(?![가-힣])/))) r.pieces = +m[1];
    // '대란 30구 2판' → 60개
    if ((m = /(\d{2})\s*구\s+(\d{1,2})\s*판\s*$/.exec(t))) { r.count = Number(m[2]); r.pieces = Number(m[1]); }
    // 옛 단위와 낱개 단위: '고등어 2손' → 4마리, '굴비 1두름' → 20마리, '마늘 1접' → 100통, '석류즙 30포' → 30포, '사과 5kg 18과' → 18개
    if ((m = /(?:^|\s)(\d{1,3})\s*(손|두름|축|쾌|접|톳|포|과|미|장|매)(?=\s*(?:$|[,()x×*]|내외|\d{1,2}\s*(?:개|박스)\s*$))/.exec(t)) && !/\d\s*(?:봉|팩|개입)/.test(t)) {
      var OLD = { '손': [2, '마리'], '두름': [20, '마리'], '축': [20, '마리'], '쾌': [20, '마리'], '접': [100, /마늘/.test(t) ? '통' : '개'], '톳': [100, '장'], '포': [1, '포'], '과': [1, '개'], '미': [1, '마리'], '장': [1, '장'], '매': [1, '장'] }[m[2]];
      var many = Number(m[1]), fits = m[2] === '포' ? many >= 5 : m[2] === '톳' ? /김/.test(t) : /장|매/.test(m[2]) ? /김|치즈|또띠아|라이스페이퍼|만두피|깻잎/.test(t) : true;
      if (fits) { r.pieces = many * OLD[0]; r.unit = OLD[1]; }
    }
    // '전복 5마리 500g', '오징어 2마리 (600g)' → 무게가 뒤에 와도 마리 수를 읽어요
    if (!r.pieces && (m = /(?:^|[\s(\[])(\d{1,2})\s*마리(?=\s*[()\[,/]?\s*(?:총\s*|약\s*)?\d+(?:\.\d+)?\s*(?:kg|g)(?![a-z]))/i.exec(t)) && !/\d\s*개입/.test(t)) { r.pieces = Number(m[1]); r.unit = '마리'; }
    // '콩나물 300g 1+1'·'(2+1)' → 덤까지. 산 개수를 따로 적었으면 그 수가 맞아요
    if (r.packs === 1 && !(r.count > 1) && (m = /(?:^|[\s(\[])([12])\s?\+\s?1(?=$|[\s)\],]|행사|증정|기획)/.exec(t))) r.packs = Number(m[1]) + 1;
    // 'x 2개입'은 묶음 수가 아니라 낱개 수입니다.
    if (r.pieces && /[x×*]\s*\d{1,3}\s*(?:개입|구|입)(?![가-힣])/i.test(t)) r.packs = 1;
    if ((m = t.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|l|리터)(?![a-z])/i))) {
      var u = m[2].toLowerCase();
      r.size = { value: Number(m[1]), unit: u === 'l' || u === '리터' ? 'L' : u };
    }
    if ((m = t.match(/([\d,]{3,10})\s*원/))) r.price = toNumber(m[1]);
    if (r.price === null && tailPrice) r.price = tailPrice;
    return r;
  }

  function convertUnit(value, from, to) {
    if (from === to) return value;
    if (from === 'kg' && to === 'g') return value * 1000;
    if (from === 'g' && to === 'kg') return value / 1000;
    if (from === 'L' && to === 'ml') return value * 1000;
    if (from === 'ml' && to === 'L') return value / 1000;
    return null;
  }

  /** 메모에 남길 상품명: 앞쪽 [광고] 꼬리표와 끝의 ', 2개'를 뗍니다. */
  function cleanTitle(title) {
    return String(title || '')
      .replace(/^(\s*(\[[^\]]*\]|\([^)]*\)|로켓\s*(배송|프레시)|무료\s*배송)\s*)+/, '')
      .replace(/[,·]\s*\d{1,3}\s*개\s*$/, '')
      .replace(/(\d\s*(?:kg|g|ml|l|리터|구|입|팩|봉|병)|[)\]])\s+\d{1,3}\s*개\s*$/i, '$1')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  }

  /* ---------- 이미지 글자 인식 준비(순수 계산) ---------- */

  /**
   * 길게 이어 찍은 캡처를 나눌 높이들. 목표 높이 근처에서 글자가 가장 적은(빈) 줄을 골라
   * 글자가 반으로 잘리지 않게 합니다. ink[y] = y줄의 어두운 점 수.
   */
  function findCuts(ink, target, slack) {
    var h = ink.length;
    var cuts = [0];
    var w = Math.max(1, Math.round(slack || target * 0.15));
    while (h - cuts[cuts.length - 1] > target * 1.25) {
      var aim = cuts[cuts.length - 1] + target;
      var best = aim;
      var bestInk = Infinity;
      for (var y = Math.max(cuts[cuts.length - 1] + 1, aim - w); y <= Math.min(h - 1, aim + w); y++) {
        var v = ink[y] * 1000 + Math.abs(y - aim); // 가장 비어 있고, 같으면 목표에 가까운 줄
        if (v < bestInk) { bestInk = v; best = y; }
      }
      cuts.push(best);
    }
    cuts.push(h);
    return cuts;
  }

  /**
   * 사진인지 캡처인지 짐작합니다. 캡처는 바탕이 한 가지 색이라 가장 흔한 밝기 몇 칸에 점이 몰려 있고,
   * 종이 영수증 사진은 그늘·주름 때문에 밝기가 넓게 퍼집니다. hist = 밝기 256칸 막대.
   */
  function looksLikePhoto(hist) {
    var n = 0;
    var top = 0;
    for (var i = 0; i < hist.length; i++) {
      n += hist[i];
      var s = hist[i] + (hist[i - 1] || 0) + (hist[i + 1] || 0);
      if (s > top) top = s;
    }
    return n > 0 && top / n < 0.25;
  }

  /* ---------- 캡처 글자 인식(OCR) 정리 ---------- */

  // 한 줄 안에서 OCR이 자주 틀리는 글자를 바로잡습니다.
  function fixOcrLine(line) {
    var s = String(line || '')
      .replace(/^[\s|ㅣ•·\-—_=~*#@©®°'"`.,:;!»«<>]+/, '')
      .replace(/[\s|ㅣ_=~*#@©®°'"`»«<>]+$/, '');
    // '서 울 우 유' → '서울우유': 한 글자씩 떨어진 한글을 붙입니다.
    var toks = s.split(' ');
    var out = [];
    toks.forEach(function (t) {
      var prev = out.length ? out[out.length - 1] : null;
      if (prev !== null && /^[가-힣]$/.test(t) && /^[가-힣]+$/.test(prev) && (prev.length === 1 || out.joinNext)) {
        out[out.length - 1] = prev + t;
        out.joinNext = true;
      } else {
        out.joinNext = /^[가-힣]$/.test(t);
        out.push(t);
      }
    });
    s = out.join(' ');
    // 숫자 사이·옆의 O/o → 0, l/I/| → 1
    for (var i = 0; i < 2; i++) s = s.replace(/(\d)[Oo](?=[\d,.Oo]|\s*(?:g|kg|ml|원|개)(?![a-z]))/gi, '$10');
    s = s.replace(/(\d)[lI|](?=\d)/g, '$11').replace(/(^|[\s(x×*])[lI|](?=\d)/g, '$11');
    // 단위: 'g'를 '8'이나 '9'로 읽는 일이 잦아요('300g' → '3008').
    s = s.replace(/(^|[\s(\[])(\d*[1-9]0{1,2})[89](?=$|[\s)\],·x×*])(?!\s*(?:년|원|개|명))/g, '$1$2g')
      .replace(/(\d)\s*[kK][qg9](?![a-z])/g, '$1kg')
      // '1.5kg'의 점이 빠지거나 쉼표·빈칸으로 읽힌 경우: '1 5kg', '1,5kg' → '1.5kg'
      .replace(/(^|\s)(\d)[\s,](5)\s*(kg|g|l|L)(?![a-z])/g, '$1$2.$3$4')
      // 점도 빠지고 'kg'까지 '8'로 읽힌 경우: '158' → '1.5kg' (값·개수가 아닐 때만)
      .replace(/(^|\s)([1-9])5[89](?=$|\s)(?!\s*(?:원|개|명|년|일|번))/g, '$1$2.5kg')
      .replace(/(\d)\s*m[lI1|](?![a-z])/g, '$1ml')
      .replace(/(\d)[I|](?![\w가-힣])/g, '$1L')
      .replace(/(\d)\s*(?:7H|7ㅐ|7\|1|기H|게)(?![가-힣])/g, '$1개')
      .replace(/(\d)\s*[X×]\s*(?=\d)/g, '$1 x')
      .replace(/(^|\s)[X×]\s*(?=\d)/g, '$1x');
    // 값: '5 ,980' → '5,980', '5.980원' → '5,980원', '5,980윈' → '5,980원'
    s = s.replace(/(\d{1,3})\s*,\s+(\d{3})(?!\d|\s*(?:kg|g|ml|l)(?![a-z]))/gi, '$1,$2').replace(/(\d{1,3})\s+,(\d{3})(?!\d|\s*(?:kg|g|ml|l)(?![a-z]))/gi, '$1,$2');
    s = s.replace(/(\d{1,3})\.(\d{3})(?=\s*(?:원|윈|뭔|웬|월)(?![가-힣]))/g, '$1,$2')
      .replace(/(\d{1,3}(?:,\d{3})+|\d{4,})\s*(?:윈|뭔|웬|월)(?![가-힣])/g, '$1원');
    return s.replace(/\s+/g, ' ').trim();
  }

  // 글자다운 글자(한글·영문·숫자)가 너무 적은 줄은 그림을 잘못 읽은 것으로 봅니다.
  function isOcrGarbage(line) {
    var compact = line.replace(/\s/g, '');
    if (compact.length < 2) return true;
    var good = (compact.match(/[가-힣a-z0-9]/gi) || []).length;
    return good / compact.length < 0.6;
  }

  var WRAP_START = /^(?:\d+(?:\.\d+)?\s*(?:kg|g|ml|l|리터|개입|입|구|팩|봉|매|장)(?![가-힣a-z])|[x×]\s*\d|[)\]])/i;

  /**
   * 캡처에서 읽은 글을 주문목록 글처럼 다듬습니다.
   * 잘못 읽은 글자를 고치고, 쓰레기 줄을 빼고, 두 줄로 넘어간 상품명을 한 줄로 붙입니다.
   */
  function cleanOcrText(text) {
    var lines = [];
    String(text || '').split(/\r?\n/).forEach(function (raw) {
      var line = fixOcrLine(raw);
      if (!line || isOcrGarbage(line)) return;
      var prev = lines.length ? lines[lines.length - 1] : null;
      var open = prev ? (prev.split('(').length - prev.split(')').length) + (prev.split('[').length - prev.split(']').length) : 0;
      var dangling = prev && /[,+&/·]$/.test(prev) && /^[가-힣a-z0-9]/i.test(line) && !/원$/.test(line);
      if (prev && /[가-힣]/.test(prev) && !/원$/.test(prev) && (open > 0 || dangling || WRAP_START.test(line))) {
        lines[lines.length - 1] = prev + ' ' + line;
      } else {
        lines.push(line);
      }
    });
    return lines.join('\n');
  }

  // 한 글자만 잘못 읽은 재료 이름(세 글자 이상)을 찾아 줍니다. 예: '돼지고가' → 돼지고기
  function fuzzyPresetMatch(title, presets) {
    var words = String(title || '').match(/[가-힣]+/g) || [];
    var best = null;
    var bestLen = 0;
    presets.forEach(function (p) {
      presetKeys(p).forEach(function (k) {
        if (k.length < 3 || k.length <= bestLen || !/^[가-힣]+$/.test(k)) return;
        var hit = words.some(function (w) {
          for (var i = 0; i + k.length <= w.length; i++) {
            var diff = 0;
            for (var j = 0; j < k.length && diff < 2; j++) if (w.charAt(i + j) !== k.charAt(j)) diff += 1;
            if (diff <= 1) return true;
          }
          return false;
        });
        if (hit) { best = p; bestLen = k.length; }
      });
    });
    return best;
  }

  /**
   * 주문목록 화면에서 복사한 글을 상품 줄 단위로 나눕니다.
   * 날짜 줄은 아래 상품들의 날짜가 되고, 가격·수량·옵션 줄은 바로 위 상품에 붙습니다.
   */
  /** '오이 3개 2000원 상추 1봉 1500원'·'두부 2모 + 우유 1팩'처럼 [이름 양 값]이 되풀이되는 줄만 나눠요. 하나라도 어긋나면 null. */
  function splitNameAmounts(line, presets, nonFood) {
    var UNIT = '(?:개입|개|구|입|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|알|판|망|박스|kg|g|ml|L|l)';
    var amtW = new RegExp('^(?:\\d+(?:\\.\\d+)?|한|두|세|네)' + UNIT + '$'), wonW = /^(?:\d{1,3}(?:,\d{3})+|\d{3,7}|\d*[만천]+(?:\d*[천백])?)원(?:어치|에)?$/;
    var words = line.replace(/\s*[,，、]\s+|\s+[+&\/]\s+/g, ' ').replace(/(^|\s)(\d+(?:\.\d+)?|한|두|세|네)\s+(?=(?:개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|알|판|망|박스|kg|g)(?:\s|$))/g, '$1$2').trim().split(/\s+/);
    var isName = function (w) {
      if (!/^[가-힣]+$/.test(w)) return false;
      var pr = matchProduct(w, presets, nonFood);
      return !!pr && (normalize(w) === normalize(pr.name) || (pr.aliases || []).some(function (a) { return normalize(a) === normalize(w); }));
    };
    var segs = [], cur = null;
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (cur && (amtW.test(w) || wonW.test(w))) { cur.push(w); continue; }
      if (cur && cur.length === 1 || !isName(w)) return null;
      cur = [w]; segs.push(cur);
    }
    if (segs.length < 2 || cur.length === 1) return null;
    return segs.map(function (x) { return x.join(' '); });
  }

  /**
   * 손으로 친 목록 한 줄을 재료별로 나눕니다.
   * '대파 2, 두부, 우유 1L' → 쉼표로, '대파 두부 우유' → 낱말마다 재료 이름일 때만 띄어쓰기로.
   * 가격(15,900원)이 든 줄이나 상품명('국산콩 두부 300g')은 그대로 둡니다.
   */
  function splitTypedList(line, presets, nonFood) {
    line = joinCompound(line);
    var strict = splitNameAmounts(line, presets, nonFood);
    if (strict) return strict;
    if (/원|₩/.test(line) || /\d,\d{3}/.test(line)) return [line];
    var parts;
    if (/[,，、]/.test(line)) {
      parts = line.split(/\s*[,，、]\s*/).filter(Boolean);
      // 쿠팡 상품명('대파, 1kg, 1개')처럼 조각이 재료가 아니면 나누지 않아요.
      var ok = parts.length >= 2 && parts.every(function (p) { return p.length <= 20 && matchProduct(p, presets, nonFood); });
      if (!ok) return [line];
      var out = [];
      parts.forEach(function (p) {
        // '대파 2'처럼 끝의 맨숫자는 개수로 봐요.
        var m = p.match(/^(.*\D)\s+(\d{1,2})$/);
        if (m) out.push(m[1], m[2] + '개'); else out.push(p);
      });
      return out;
    }
    var words = line.split(' ');
    if (words.length < 2 || words.length > 12) return [line];
    // '떡볶이 밀키트'·'딸기 케이크'는 두 가지가 아니라 하나예요
    if (words.length === 2 && (words[1] === '밀키트' || (/^(?:케이크|튀김|젓갈|장아찌|반찬|주스|잼)$/.test(words[1]) && KIN_FRONT.test(words[0])))) return [line];
    var allNames = words.every(function (w) {
      var pr = matchProduct(w, presets, nonFood);
      return pr && (normalize(w) === normalize(pr.name) || (pr.aliases || []).some(function (a) { return normalize(a) === normalize(w); }));
    });
    return allNames ? words : [line];
  }

  var BIG_NUM_UNIT = /(^|\s)((?:[이삼사오육칠팔구])?십(?:[일이삼사오육칠팔구])?|열\s*(?:한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉)?|스무|스물\s*(?:한|두|세|네|다섯)?|서른|마흔|쉰)\s*(?=(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|포(?![가-힣])|구(?!\s*[분초])|알|덩이|판|줄|장|조각))/g;

  /** '삼십'·'열두'·'스무' 같은 큰 수 말 → 숫자(없으면 0) */
  function bigKoNum(w) {
    w = String(w || '').replace(/\s+/g, '');
    var SINO = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
    var m = w.match(/^([이삼사오육칠팔구])?십([일이삼사오육칠팔구])?$/);
    if (m) return (m[1] ? SINO[m[1]] : 1) * 10 + (m[2] ? SINO[m[2]] : 0);
    var TENS = { 열: 10, 스무: 20, 스물: 20, 서른: 30, 마흔: 40, 쉰: 50 };
    var k = w.match(/^(열|스무|스물|서른|마흔|쉰)(.*)$/);
    if (k) { var rest = k[2] ? KO_NUM[k[2]] : 0; return k[2] && !rest ? 0 : TENS[k[1]] + (rest || 0); }
    return 0;
  }

  var KO_NUM = { '한': 1, '하나': 1, '두': 2, '둘': 2, '세': 3, '셋': 3, '네': 4, '넷': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10 };

  /**
   * 말로 한 재료 목록을 한 줄에 하나씩 나눕니다.
   * '대파 두 단 두부 한 모 그리고 우유' → '대파 2단\n두부 1모\n우유'
   */
  function spokenToList(text, presets, nonFood) {
    var t = String(text || '')
      // '사과', '오이와' 처럼 '와·과'로 끝나는 재료 이름은 지키고, 이음말만 지워요.
      .replace(/(\S+?)(와|과)(?=\s|$)/g, function (m, w) { return (presets || []).some(function (p) { return [p.name].concat(p.aliases || []).some(function (k) { return normalize(k) === normalize(m); }); }) ? m : w; })
      // '오이랑'·'떡볶이랑'의 '이'는 이름이에요. '또'는 따로 말할 때만 이음말('또띠아'는 지켜요)
      .replace(/(\S+?)(이랑|랑)(?=\s|$)/g, function (m, w, j) { var isName = function (k) { return (presets || []).some(function (p) { return [p.name].concat(p.aliases || []).some(function (x) { return normalize(x) === normalize(k); }); }); }; return j === '이랑' && isName(w + '이') ? w + '이 ' : w + ' '; })
      .replace(/그리고|하고/g, ' ').replace(/(^|\s)또(?=\s|$)/g, ' ')
      // '삼십 개', '열두 개', '스무 개' → 숫자로
      .replace(/(?:^|\s)((?:[이삼사오육칠팔구])?십(?:[일이삼사오육칠팔구])?|열\s*(?:한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉)|스무|스물\s*(?:한|두|세|네|다섯)?|서른|마흔|쉰)\s*(?=(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|구|알|덩이|판|줄))/g, function (m, n) { var v = bigKoNum(n); return v ? ' ' + v : m; })
      .replace(/(한|하나|두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열)\s*(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|공기|컵|조각|구|알|덩이|판|줄|kg|킬로|그램)(?!레)/g, function (_, n, u) {
        return KO_NUM[n] + (u === '킬로' ? 'kg' : u === '그램' ? 'g' : u);
      })
      .replace(/(\d)\s*킬로(그램)?/g, '$1kg').replace(/(\d)\s*그램/g, '$1g')
      .replace(/(\d)\s+(개|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|공기|컵|조각|구|알|덩이|판|줄|kg|g)(?![가-힣])/g, '$1$2')
      .replace(/[.,!?。]/g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (!t) return '';
    var segs = [];
    var cur = [];
    var curFood = null;
    t.split(' ').forEach(function (w) {
      var food = matchProduct(w, presets, nonFood);
      // 새 재료 이름이 나오면 줄을 바꿔요. '돼지고기 앞다리살'처럼 같은 재료를 꾸미는 말은 이어 붙여요.
      if (food && curFood && food.name !== curFood.name) { segs.push(cur.join(' ')); cur = []; curFood = null; }
      cur.push(w);
      if (food && !curFood) curFood = food;
    });
    if (cur.length) segs.push(cur.join(' '));
    return segs.join('\n');
  }

  function parsePurchaseText(text, opts) {
    var today = opts.today;
    var lines = [];
    // 표에서 붙여 넣은 줄('콩나물[탭]2[탭]2,600')은 숫자 칸을 개수와 값으로 읽어요
    text = String(text || '').split('\n').map(function (l) {
      var c = l.split('\t').map(function (x) { return x.trim(); }).filter(Boolean);
      if (c.length < 2 || !/[가-힣]/.test(c[0]) || !c.slice(1).every(function (x) { return /^[\d,]+$/.test(x); })) return l;
      var n = c.slice(1).map(toNumber), qty = n.filter(function (x) { return x > 0 && x < 100; })[0], won = n.filter(function (x) { return x >= 100; });
      return [c[0], won.length ? Math.max.apply(null, won) + '원' : '', qty ? qty + '개' : ''].filter(Boolean).join('\n');
    }).join('\n');
    text.split(/\r?\n|\t/).forEach(function (l) {
      // 앱 "공유"로 받은 글에는 상품 링크와 "G마켓 - " 같은 머리말이 붙어 옵니다.
      l = l.replace(/(https?:\/\/|www\.)\S+/gi, ' ')
        .replace(/^\s*(쿠팡|G마켓|지마켓|옥션|11번가|토스쇼핑|토스)\s*[-:|]\s+/i, '')
        .replace(/\s+/g, ' ').trim();
      if (l) lines.push.apply(lines, /⏳/.test(l) ? [l] : splitTypedList(l, opts.presets, opts.nonFood));
    });
    var rows = [];
    var date = null;
    var cur = null;
    var pending = false; // 아직 안 온 주문(배송 중·준비 중) 아래 상품들
    var off = false, trail = null; // 취소한 주문 아래 상품들 / 상태가 상품보다 뒤에 적히는 가게인지
    lines.forEach(function (raw) {
      var line = raw.slice(0, 200);
      var m;
      var till = /\s*⏳(\d{4}-\d{2}-\d{2})$/.exec(line);
      if (till) {
        line = line.slice(0, till.index);
        if (line) rows.push(cur = { title: line, count: 0, price: null, date: date, expiresAt: till[1] });
        else if (cur) cur.expiresAt = till[1];
        return;
      }
      if (CALLED_OFF.test(line)) {
        if (trail === null) trail = rows.length > 0;
        if (trail) { if (cur) cur.cancelled = true; } else off = true;
        pending = false; return;
      }
      var d = parseDateIn(line, today);
      if (d) { if (trail === null && /완료|도착/.test(line)) trail = rows.length > 0; date = d; pending = off = false; return; }
      if (trail === null && (IN_TRANSIT.test(line) || ARRIVED.test(line))) trail = rows.length > 0;
      if (IN_TRANSIT.test(line) || ARRIVED.test(line)) off = false;
      if (COMING.test(line) && /내일|모레|글피/.test(line)) { pending = true; off = false; return; }
      if (IN_TRANSIT.test(line)) { pending = true; return; }
      if (ARRIVED.test(line)) { pending = false; return; }
      if (NOISE.test(line) || SHOP_NOTE.test(line)) return;
      if ((m = line.match(PRICE_PAIR))) {
        // 지운 정가 옆의 실제 결제가(뒤쪽 값)를 씁니다.
        if (cur) { cur.price = toNumber(m[1]); if (m[2]) cur.count = +m[2]; }
        return;
      }
      if ((m = line.match(PRICE_ONLY))) {
        if (cur) {
          if (cur.price === null) cur.price = toNumber(m[1]);
          if (m[2]) cur.count = +m[2];
        }
        return;
      }
      if ((m = line.match(COUNT_PRICE))) {
        if (cur) { cur.count = +m[1]; if (cur.price === null) cur.price = toNumber(m[2]); }
        return;
      }
      if ((m = line.match(COUNT_ONLY))) { if (cur) cur.count = +(m[1] || m[2]); return; }
      if ((m = line.match(OPTION))) { if (cur) addOption(cur, m[1]); return; }
      // 한 글자 줄은 버리되 '쌀'·'배'·'무'·'김'·'귤'처럼 재료 이름이면 살려요.
      if (!/[가-힣a-z]/i.test(line) || line.length < 2 && !(opts.presets && opts.presets.some(function (p) { return p.name === line; }))) return;
      // 값까지 읽은 상품 아래의 '사과마을'·'제주농장'은 판 가게 이름이에요
      if (cur && cur.price !== null && SELLER.test(line)) return;
      if (matchProduct(line, opts.presets, opts.nonFood) || looksLikeProduct(line)) {
        cur = { title: line, count: 0, price: null, date: date };
        if (pending) cur.pending = true;
        if (off) cur.cancelled = true;
        rows.push(cur);
      }
    });
    // 날짜가 상품보다 뒤에 한 번만 나오면(주문 상세 화면) 그날 산 것이에요
    if (date && rows.length && rows.every(function (r) { return !r.date; })) rows.forEach(function (r) { r.date = date; });
    return { rows: rows, source: detectSource(text) };
  }

  /* ---------- 영수증 읽기(마트·편의점 종이 영수증, 온라인 영수증) ---------- */

  // 마트·편의점 이름. 더 긴 이름을 먼저 봅니다(이마트24 → 이마트).
  var STORE_NAMES = [
    ['이마트24', /이마트\s*24|emart\s*24/i],
    ['트레이더스', /트레이더스|traders/i],
    ['노브랜드', /노\s*브랜드|no\s*brand/i],
    ['이마트', /이마트|e-?mart/i],
    ['홈플러스', /홈플러스|homeplus/i],
    ['롯데마트', /롯데\s*마트|lotte\s*mart/i],
    ['롯데슈퍼', /롯데\s*슈퍼/],
    ['하나로마트', /하나로\s*마트|농협|하나로/],
    ['코스트코', /코스트코|costco/i],
    ['GS더프레시', /gs\s*더\s*프레시|gs\s*the\s*fresh|gs\s*수퍼/i],
    ['GS25', /gs\s*25/i],
    ['CU', /(^|[^a-z])cu([^a-z]|$)|씨유|bgf/i],
    ['세븐일레븐', /세븐\s*일레븐|7-?eleven/i],
    ['이마트에브리데이', /에브리데이/],
    ['킴스클럽', /킴스\s*클럽/],
    ['메가마트', /메가\s*마트/],
    ['다이소', /다이소|daiso/i]
  ];

  function detectStore(text) {
    var head = String(text || '').split(/\r?\n/).slice(0, 12).join('\n');
    var all = String(text || '');
    var i;
    for (i = 0; i < STORE_NAMES.length; i++) if (STORE_NAMES[i][1].test(head)) return STORE_NAMES[i][0];
    for (i = 0; i < STORE_NAMES.length; i++) if (STORE_NAMES[i][1].test(all)) return STORE_NAMES[i][0];
    return '';
  }

  var RECEIPT_WORDS = /합\s*계|부\s*가\s*세|과\s*세\s*(물품)?|면\s*세\s*(물품)?|영\s*수\s*증|받을\s*금액|거스름|카드\s*승인|승인\s*번호|사업자|POS|계산원|판매\s*금액|결제\s*금액|총\s*구매\s*액|단\s*가|품\s*목/gi;

  /** 영수증인지 짐작합니다: 영수증에만 나오는 낱말이 둘 이상이면 영수증으로 봅니다. */
  function isReceiptText(text) {
    var hits = {};
    (String(text || '').match(RECEIPT_WORDS) || []).forEach(function (w) { hits[w.replace(/\s/g, '').slice(0, 3)] = true; });
    // 짧은 편의점 영수증은 '합계' 하나뿐일 때가 많아요. 첫머리에 가게 이름이 있으면 낱말 하나로도 영수증으로 봐요.
    var head = String(text || '').split(/\r?\n/).slice(0, 4).join('\n');
    var store = STORE_NAMES.some(function (st) { return st[1].test(head); });
    return Object.keys(hits).length >= 2 || store && Object.keys(hits).length >= 1;
  }

  // 상품 줄이 끝나는 곳(합계·세금·결제 안내).
  var RECEIPT_FOOT = /^(?:\*+\s*)?(?:\(\s*(?:면세|과세)\s*\)\s*)?(물품\s*가액|합\s*계|소\s*계|총\s*(구매|결제|판매)?\s*(액|금액|합계|수량|품목)|과\s*세|면\s*세|부\s*가\s*세|받을\s*금액|받은\s*금액|결제\s*(금액|대상|합계)|판매\s*(금액|합계)|카드\s*(승인|결제|번호|종류)|거스름|현\s*금(\s*영수증)?|포인트|에누리\s*합계|할인\s*합계|품목\s*수|주문\s*금액\s*합계|상품\s*합계|최종\s*결제)/;
  // 상품이 아닌 머리말·안내 줄.
  var RECEIPT_SKIP = /사업자|대표|tel|전화|주소|영\s*수\s*증|재\s*발\s*행|pos|계산원|캐셔|교환|환불|반품|감사합니다|고객|매장|점\s*$|^\[|^상\s*품\s*명|단\s*가|수\s*량|금\s*액|코\s*드|바\s*코\s*드|^no\.?$|회원|멤버십|적립|쿠폰\s*번호|주문\s*번호|배송\s*(지|비)|받는\s*(분|사람)|연락처|요청\s*사항|www|http|\.com|\.kr/i;
  var DISCOUNT = /할인|행사|에누리|쿠폰|즉시|L\.?POINT|신세계\s*포인트|멤버십\s*할인|프로모션|1\+1|2\+1/i;
  var AMOUNT_TOKEN = /^-?\d{1,3}(?:,\d{3})+-?$|^-?\d{3,7}-?$/;
  var QTY_TOKEN = /^\d{1,3}(?:\.\d{1,3})?$/;

  function amountOf(tok) {
    var neg = /-/.test(tok);
    var n = toNumber(tok.replace(/-/g, ''));
    return neg ? -n : n;
  }

  /** 줄 끝에 이어 붙은 숫자 칸(단가·수량·금액)을 떼어 냅니다. */
  function splitReceiptColumns(line) {
    var toks = line.replace(/(\d)\s*원(?=\s|$)/g, '$1').split(' ');
    var nums = [];
    while (toks.length) {
      var t = toks[toks.length - 1];
      if (AMOUNT_TOKEN.test(t) || (QTY_TOKEN.test(t) && nums.length < 3)) { nums.unshift(t); toks.pop(); }
      else break;
    }
    return { name: toks.join(' ').trim(), nums: nums };
  }

  /** 떼어 낸 숫자 칸을 수량·금액으로 읽습니다. 단가×수량=금액이 맞는 쪽을 먼저 믿어요. */
  function readReceiptNumbers(nums) {
    var r = { count: 0, price: null, weight: null };
    if (!nums.length) return r;
    var vals = nums.map(amountOf);
    var isQty = function (s) { return QTY_TOKEN.test(s) && Number(s) > 0 && Number(s) < 1000 && !/,/.test(s); };
    var last = vals[vals.length - 1];
    if (nums.length >= 3) {
      var a = vals[vals.length - 3];
      var q = nums[nums.length - 2];
      var a2 = vals[vals.length - 2];
      var q2 = nums[nums.length - 3];
      if (isQty(q) && Math.abs(a * Number(q) - last) <= Math.max(10, last * 0.02)) { r.price = last; setQty(r, q); }
      else if (isQty(q2) && Math.abs(a2 * Number(q2) - last) <= Math.max(10, last * 0.02)) { r.price = last; setQty(r, q2); }
      else if (isQty(q)) { r.price = last; setQty(r, q); }
      else r.price = last;
    } else if (nums.length === 2) {
      if (isQty(nums[0])) { r.price = last; setQty(r, nums[0]); }
      else if (isQty(nums[1]) && vals[0] >= 100) { r.price = Math.round(vals[0] * Number(nums[1])); setQty(r, nums[1]); }
      else if (vals[0] > 0 && last > 0 && last % vals[0] === 0 && last / vals[0] < 100) { r.price = last; r.count = last / vals[0]; }
      else r.price = last;
    } else if (Math.abs(last) >= 100) {
      r.price = last;
    } else if (isQty(nums[0])) {
      setQty(r, nums[0]);
    }
    return r;
  }

  function setQty(r, s) {
    if (/\./.test(s)) r.weight = Number(s); // 0.532 같은 무게(kg) 상품
    else r.count = Number(s);
  }

  function cleanReceiptName(name) {
    return String(name || '')
      .replace(/^\d{1,3}\s*[.)]?\s+/, '')          // 줄 번호 001
      .replace(/^0\d{1,2}(?=[*#]?[가-힣A-Za-z])/, '')  // 글자에 붙어 읽힌 줄 번호 001서울우유
      .replace(/^[*#@+]+\s*/, '')                  // 면세·행사 표시
      .replace(/^[A-Z]\s+(?=[가-힣])/, '')         // 'P 대파' 같은 한 글자 표시
      .replace(/(^|\s)\d{8,14}(?=\s|$)/g, ' ')     // 바코드
      .replace(/\s+/g, ' ')
      .trim();
  }

  function receiptDate(lines, today) {
    var found = null;
    lines.some(function (line) {
      var m = line.match(FULL_DATE);
      var y; var mo; var d;
      if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
      else {
        m = line.match(/(?:^|[^\d])(\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})(?!\d)/);
        if (!m || !/\d{1,2}\s*:\s*\d{2}|일시|날짜|거래|판매|결제|주문/.test(line)) return false;
        y = 2000 + +m[1]; mo = +m[2]; d = +m[3];
      }
      var s = y + '-' + pad(mo) + '-' + pad(d);
      if (!isISODate(s) || s > today || daysBetween(s, today) > 400) return false;
      found = s;
      return true;
    });
    return found;
  }

  /**
   * 영수증 글을 상품 줄로 나눕니다.
   * - 한 줄형: '001 서울우유 1L  2,980  2  5,960'
   * - 두 줄형: '서울우유 1L' 다음 줄에 '8801115114154  2,980  2  5,960'
   * - 할인 줄('행사할인 -500')은 바로 위 상품 값에서 빼고, 합계 아래 줄은 읽지 않습니다.
   */
  function parseReceiptText(text, opts) {
    var today = opts.today;
    var lines = String(text || '').split(/\r?\n/).map(function (l) {
      return l.replace(/\t/g, ' ')
        .replace(/(\d)\s*,\s*(\d{3})(?!\d)/g, '$1,$2')
        .replace(/\s+/g, ' ').trim();
    }).filter(Boolean);
    var date = receiptDate(lines, today);
    var rows = [];
    var cur = null;       // 값이 아직 안 붙은 상품(두 줄형)
    var last = null;      // 마지막 상품(할인 붙일 곳)
    var started = false;
    var ended = false;
    lines.forEach(function (raw) {
      if (ended) return;
      var line = raw.slice(0, 160);
      if (RECEIPT_FOOT.test(line.replace(/^\d{1,3}\s+/, ''))) { if (started) ended = true; cur = null; return; }
      var cols = splitReceiptColumns(line);
      // '2 음)코카콜라 4,000'처럼 맨 앞 한두 자리 숫자 뒤에 편의점 분류 표시가 오면 줄 번호가 아니라 수량이에요.
      var leadQty = /^[1-9]\d?\s+[가-힣A-Za-z]{1,3}\)/.test(cols.name) ? Number(cols.name.match(/^\d+/)[0]) : 0;
      var name = cleanReceiptName(cols.name);
      // '(1+1) 증정'·'2+1 행사'처럼 값 없는 덤 줄: 위 상품 수를 덤만큼 늘려요(1+1 → 2배, 2+1 → 1.5배).
      var bonus = name.match(/^\(?\s*([1-9])\s*\+\s*([1-9])\s*\)?\s*(증정|행사|덤|사은품)?\s*(상품)?$/);
      if (bonus && !cols.nums.length) {
        if (last && last.count) last.count = Math.round(last.count * (Number(bonus[1]) + Number(bonus[2])) / Number(bonus[1]));
        return;
      }
      if (DISCOUNT.test(name) && cols.nums.length) {
        var off = amountOf(cols.nums[cols.nums.length - 1]);
        if (last && last.price !== null) last.price = Math.max(0, last.price - Math.abs(off));
        return;
      }
      if (!/[가-힣a-z]{2,}/i.test(name.replace(/\d+(?:\.\d+)?\s*(?:kg|g|ml|l)\b/gi, ''))) {
        // 숫자만 있는 줄: 바로 위 상품 이름의 값입니다.
        if (cur && cols.nums.length) {
          var vals0 = readReceiptNumbers(cols.nums);
          if (vals0.price !== null) cur.price = vals0.price;
          if (vals0.count) cur.count = vals0.count;
          if (vals0.weight) cur.title += ' ' + vals0.weight + 'kg';
          cur = null;
        }
        return;
      }
      var isStoreLine = STORE_NAMES.some(function (st) { return st[1].test(name); }) && !cols.nums.length;
      if (RECEIPT_SKIP.test(name) || NOISE.test(name) || isStoreLine || /\d{1,2}\s*:\s*\d{2}/.test(line) || FULL_DATE.test(line) || parseDateIn(line, today)) { cur = null; return; }
      if (name.length < 2) return;
      var v = readReceiptNumbers(cols.nums);
      var row = { title: name + (v.weight ? ' ' + v.weight + 'kg' : ''), count: v.count || leadQty, price: v.price !== null && v.price > 0 ? v.price : null, date: date };
      rows.push(row);
      started = true;
      last = row;
      // '맛있는우유GT 900'처럼 이름 끝 숫자 하나(쉼표 없음)는 용량일 수 있어요. 다음 줄이 숫자만이면 그 값으로 바꿔요.
      cur = !cols.nums.length || cols.nums.length === 1 && /^\d{2,4}$/.test(String(cols.nums[0]).trim()) ? row : null;
    });
    return { rows: rows, source: detectStore(text) || detectSource(text), date: date, receipt: true };
  }

  /** 영수증이면 영수증으로, 아니면 주문목록으로 읽습니다. 영수증 읽기가 비면 주문목록 읽기로 한 번 더 봅니다. */
  /**
   * 메모·메신저에서 붙여 넣은 줄의 기호를 정리해요: '두부/2모/3000원'·'1. 두부 (2모)'·'두부2 우유1'·'두부·우유·계란'.
   * 줄 전체가 재료 이름·양·값일 때만 바꾸고, 하나라도 모르는 말이 있으면(상품명 등) 그대로 둬요.
   */
  function tidyLine(line, presets, nonFood, strict) {
    var asIs = strict ? null : line;
    var U = '(?:개입|개|구|입|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|알|판|망|박스|줄|장|근|kg|g|ml|L|l)';
    if (!line || line.length > 120 || !/[가-힣]/.test(line) || /\d\s*\/\s*\d/.test(line)) return asIs;
    var s = line.replace(/^\s*(?:\[[^\]]{1,12}\]\s*)?\[?(?:오전|오후)\s*\d{1,2}:\d{2}\]?\s*/, '')
      .replace(/^\s*(?:\[\s*[xXvV]?\s*\]|\(?\d{1,2}[.)](?=\s|[가-힣])|[①-⑳]|[-–•·*▪◦●○☐☑☒□■✔✓✅]\uFE0F?)\s*/, '');
    var who = /^([가-힣]{2,5})\s*:\s*(?=\S+\s*\S)/.exec(s);
    if (who && /^(엄마|아빠|남편|아내|여보|자기|언니|오빠|누나|형|동생|할머니|할아버지|채소|야채|과일|고기|유제품|냉장|냉동|실온|장보기|살\s*것)$/.test(who[1])) s = s.slice(who[0].length);
    s = s.replace(/[\s!.~^ㅎㅋㅠㅜ]+$/, '').replace(/\s*(좀\s*)?(사\s*와|사다\s*줘|부탁해?)(줘|요)?$/, '')
      .replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/[₩￦]\s*(\d+)(?!\d*\s*원)/g, ' $1원 ')
      .replace(/(\d|한|두|세|네)\s*[xX×*]\s*(?=\d)/g, '$1 ').replace(/([가-힣)])\s*[xX×*]\s*(?=\d)/g, '$1 ')
      .replace(new RegExp('(' + U + ')(?:이랑|랑|하고|과|와)\\s', 'g'), '$1 ')
      .replace(/→|->|[\/|\t·ㆍ+,，、:=@()&]/g, ' ; ').replace(/([가-힣])\s*[-–]\s*(?=\d)/g, '$1 ')
      .replace(/([가-힣])(?=\d)/g, '$1 ')
      .replace(new RegExp('(\\d)(?!' + U + '|[만천백]|원|\\d|\\.|\\s|$)', 'g'), '$1 ')
      .replace(new RegExp('(\\d|(?:^|\\s)(?:한|두|세|네|다섯|열))\\s+(?=' + U + '(?:\\s|$))', 'g'), '$1').trim();
    var amt = new RegExp('^(?:\\d+(?:\\.\\d+)?|한|두|세|네|다섯|열)' + U + '$'), won = /^(?:\d{3,7}|\d*[만천](?:\d*[천백])?)원$/;
    var segs = [], cur = null, sep = false, words = s.split(/\s+/).filter(Boolean);
    for (var i = 0; i < words.length; i++) {
      var w = words[i], pr;
      if (w === ';') { sep = true; continue; }
      if (cur && won.test(w)) { if (cur.won) return asIs; cur.won = w; continue; }
      if (cur && amt.test(w)) { if (cur.amt.length >= 2) return asIs; cur.amt.push(w.replace(/^(한|두|세|네|다섯|열)/, function (k) { return { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '열': 10 }[k]; })); continue; }
      if (cur && /^\d+$/.test(w)) {
        if (+w >= 1000 && !cur.won) { cur.won = w + '원'; continue; }
        if (+w < 1 || +w >= 100 || cur.bare) return asIs;
        cur.bare = true;
        cur.amt.push(w + (cur.amt.length ? '개' : /^(g|kg|ml|L)$/.test(cur.unit) ? '팩' : cur.unit)); continue;
      }
      // '우유 식빵 400g'은 상품 하나일 수 있어요. 구분 기호도 양도 없이 이름이 이어지면 그대로 둬요.
      if (!/^[가-힣]+$/.test(w) || (cur && !cur.amt.length && !cur.won && !sep)) return asIs;
      sep = false;
      pr = matchProduct(w, presets, nonFood);
      if (!pr || !(normalize(w) === normalize(pr.name) || (pr.aliases || []).some(function (a) { return normalize(a) === normalize(w); }) || keptName(pr, w) === w)) return asIs;
      cur = { name: w, amt: [], unit: pr.unit || '개' }; segs.push(cur);
    }
    if (!segs.length) return asIs;
    return segs.map(function (x) { return [x.name].concat(x.amt, x.won || []).join(' '); }).join('\n');
  }

  var EXP_DATE = '(?:(?:20)?\\d{2}\\s*[.\\-/년]\\s*\\d{1,2}\\s*[.\\-/월]\\s*\\d{1,2}\\s*(?:일|\\.(?!\\d))?|\\d{1,2}\\s*월\\s*\\d{1,2}\\s*일|\\d{1,2}[./]\\d{1,2})(?:\\s*\\([월화수목금토일]\\))?';
  var EXP_WORD = '(?:오늘|내일|모레|글피|(?:(?:이번|다음|담)\\s*주\\s*)?[월화수목금토일]요일|(?:이번|다음|담)\\s*주|일주일|열흘|보름|한\\s*달)';
  var EXP_KEY = new RegExp('[(\\[]?\\s*(?:유통\\s*기한|소비\\s*기한|기한)\\s*(?:은|는|이)?\\s*[:~]?\\s*(' + EXP_DATE + '|' + EXP_WORD + ')\\s*(?:까지)?\\s*[)\\]]?');
  var EXP_TILL = new RegExp('[(\\[]?\\s*(?:~\\s*(' + EXP_DATE + ')\\s*(?:까지)?|(?:^|\\s)(' + EXP_DATE + '|' + EXP_WORD + ')\\s*까지)\\s*[)\\]]?\\s*$');
  function expiryDate(text, today) {
    var m = /^(?:20)?(\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/.exec(text);
    if (m) { var d = '20' + m[1] + '-' + pad(Number(m[2])) + '-' + pad(Number(m[3])); return isISODate(d) ? d : null; }
    return parseSpokenDate(text + '까지', today);
  }
  /**
   * '우유 1팩 1/5까지'·'두부 (유통기한 27.1.5)'처럼 줄에 함께 적은 기한을 떼어 '⏳날짜'로 붙여요.
   * '12/31까지 특가'·'내일까지 도착' 같은 안내는 나머지가 재료 이름이 아니라 건드리지 않아요.
   */
  function markExpiry(line, opts) {
    if (!opts.today || !line || line.length > 120) return null;
    var key = EXP_KEY.exec(line), m = key || EXP_TILL.exec(line.replace(/[\s!.]+$/, ''));
    if (!m) return null;
    var d = expiryDate(m[1] || m[2], opts.today);
    if (!d) return null;
    var rest = line.replace(m[0], ' ').replace(/\s+/g, ' ').replace(/[\s,·\/|-]+$/, '').trim();
    if (!rest) return key ? '⏳' + d : null;
    var tidy = tidyLine(rest, opts.presets, opts.nonFood, true);
    if (tidy === null && key && !/(이후|이상|이내|남은|제품|상품|발송)/.test(rest) && matchProduct(rest, opts.presets, opts.nonFood)) tidy = rest;
    return tidy === null ? null : tidy + ' ⏳' + d;
  }

  /** '오늘 마트에서 우유 2개랑 두부 한 모 샀음' 같은 문장은 말로 한 것처럼 읽어 재료마다 한 줄로 나눠요. */
  function sentenceLines(line, opts) {
    var l = String(line).trim();
    var exact = function (w) { return opts.presets.some(function (p) { return normalize(p.name) === normalize(w) || (p.aliases || []).some(function (al) { return normalize(al) === normalize(w); }); }); };
    var bare = function (w) { return w.replace(/(\s*\d+(\.\d+)?|\s+(한|두|세|네|다섯))\s*[가-힣a-zA-Z]{1,3}$/, ''); };
    // '우유랑 두부랑 콩나물'·'오늘 장봤다 우유 두부'·'우유 두부 콩나물': 모두 아는 재료일 때만 나눠요('김치 만두'는 그대로)
    var led = /^.{0,12}장\s*(봤|봄)\S*\s*:?\s+/.exec(l), rest = led ? l.slice(led[0].length) : l;
    var bits = rest.split(/(?:이랑|랑|하고)\s+|\s*,\s*|\s+그리고\s+/).filter(Boolean);
    if (bits.length < 2) { bits = rest.split(/\s+/); if (bits.length < (led ? 1 : 3)) bits = []; }
    if (bits.length && (bits.length > 1 || led) && l.length <= 200 && bits.every(function (b) { return exact(bare(b)); })) return bits;
    if (led && bits.some(function (b) { return exact(bare(b)); })) return bits.map(function (b) { return exact(bare(b)) || /\d/.test(b) ? b : b + ' 1개'; });
    if (l.length > 200 || !/[가-힣]\s*(샀|사\s*왔|사옴|구매했|구입했|장\s*봤|장\s*봐\s*왔)[가-힣]*\s*[.!~ㅎㅋ]*$/.test(l) || /[\t|]/.test(l)) return null;
    var said = l.replace(/[.!~ㅎㅋ\s]+$/, '').replace(/(샀|사\s*왔|사옴|구매했|구입했|장\s*봤|장\s*봐\s*왔)[가-힣]*$/, '샀어').replace(/,\s*/g, '랑 ').replace(/\s그리고\s/g, '랑 ').replace(/\s(\S+)어치(?=\s)/g, ' ');
    var ctx = { presets: opts.presets, nonFood: opts.nonFood, items: [], recipes: [], shopping: [], today: opts.today }, out = [];
    said.replace(/\s*샀어$/, '').split(/(?:이랑|랑|하고)\s+/).filter(Boolean).forEach(function (bit) {
      splitVoice(bit + ' 샀어', ctx).forEach(function (part) {
        var c = parseVoiceCommand(part, ctx);
        if (c && c.intent === 'add') out = out.concat(c.lines || []);
      });
    });
    // 모르는 이름은 개수를 붙여 한 줄로 세워야 '못 알아본 것'에 보여요
    out = out.map(function (n) { return exact(bare(n)) || /\d/.test(n) || matchProduct(n, opts.presets, opts.nonFood) ? n : n + ' 1개'; });
    return out.length > 1 ? out : null;
  }

  function parseAnyText(text, opts) {
    if (isReceiptText(text)) {
      var r = parseReceiptText(text, opts);
      if (r.rows.length) return r;
    }
    if (opts && opts.presets) text = String(text || '').split('\n').reduce(function (a, l) { l = joinDish(l); return a.concat(sentenceLines(l, opts) || [l]); }, []).map(function (l) { return markExpiry(l, opts) || tidyLine(l, opts.presets, opts.nonFood); }).join('\n');
    return parsePurchaseText(text, opts);
  }

  function isNonFood(title, nonFood) {
    var n = normalize(title);
    return !!nonFood && nonFood.some(function (w) { return n.indexOf(normalize(w)) >= 0; });
  }

  /**
   * 상품 줄(글에서 읽었거나 Claude가 이미지에서 읽은 것)을 냉장고에 넣을 후보로 바꿉니다.
   * opts: { presets, nonFood, today, source, seen: {키: true} }
   * 반환: { items: 후보[], unmatched: 식재료로 못 알아본 상품명[], skipped: 생활용품 등 뺀 개수 }
   */
  // 음식 이름이 붙어도 음식이 아닌 물건: '감자칼', '우유 거품기', '딸기 인형'
  var GOODS = /(칼|필러|커터기?|찜기|다지기|착즙기|거품기|절단기|재배기|제조기|구이기|탈수기|세척기|그라인더|그레이터|강판|절구|나이프|스쿱|스푼|집게|불판|오프너|따개|짜개|까기|깎이|걸이|거치대|디스펜서|포트|머신|메이커|기계|냉장고|필터|팬|틀|트레이|도시락통|김치통|반찬통|쌀통|보관통|양념통|설탕통|소금통|용기|종지|비닐|비누|인형|쿠션|키링|스티커|우산|코트|잠옷|이불|커튼|립밤|향초|디퓨저|수딩젤|액자|미끼|채비|낚싯대)$/;
  /** 상품명이 물건 이름인지: 물건 이름 뒤에 음식이 또 나오면 음식이에요('스푼 커피'·'기계 국수'). */
  function isGoods(title, presets) {
    var w = String(title || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').split(/[\s,/]+/).filter(Boolean);
    if (/^낚시/.test(w[0] || '') || /(^|\s)김밥\s?말이(\s|$)|씻는\s볼(\s|$)|(^|\s)(설탕|소금|쌀|김치|반찬|양념)\s통(\s|$)/.test(title)) return true;
    for (var i = w.length - 1; i >= 0; i--) {
      if (GOODS.test(w[i])) return !matchProduct(w.slice(i + 1).join(' '), presets) && !productFood(w.slice(i + 1).join(' '), presets);
    }
    return false;
  }

  /**
   * 말한 양을 냉장고에 적힌 단위로 바꿔요. 바꿀 수 없으면 null(지우지 말고 물어봐요).
   * 600g에서 '0.2kg' → 200 / 1L에서 '한 잔' → 0.2 / 1팩에서 '200ml'·'한 잔' → null
   */
  /** '반'만큼 먹은 양: 단위가 없으면 남은 것의 반, '치즈 반 장'처럼 단위를 말하면 0.5장. 얼마인지 모르면 null */
  function halfAmount(qty, unit, halfUnit) {
    qty = Number(qty) || 0;
    if (!halfUnit) return qty / 2;
    var f = fitAmount(9e9, unit, 0.5, halfUnit);
    return f === null ? null : Math.min(f, qty);
  }
  function fitAmount(qty, unit, amount, amountUnit) {
    var fix = function (u) { u = String(u || '').trim(); return u === '봉지' ? '봉' : u === '그램' ? 'g' : /^(키로|킬로)$/.test(u) ? 'kg' : u === '리터' || u === 'l' ? 'L' : u; };
    var a = fix(amountUnit), x = fix(unit), G = { g: 1, kg: 1000 }, V = { ml: 1, L: 1000, '잔': 200, '컵': 200 };
    var BIG = /^(박스|상자|망|포대)$/;
    // '돼지고기 하나 먹었어'인데 600g, '감자 하나'인데 0.5박스: 얼마인지 알 수 없어요
    if (!a && (/^(g|ml)$/.test(x) && amount < 10 || BIG.test(x) || /^(단|송이|판)$/.test(x) && Number(qty) <= amount)) return null;
    if (!a || !x || a === x) return amount;
    // 낱개로 적힌 걸 묶음으로('김 50장'에서 한 봉지, '감자 10개'에서 한 박스), 묶음으로 적힌 걸 낱개로('양파 2망'에서 한 개) 말하면 물어봐요
    if (/^(장|쪽|조각|알|톨)$/.test(x) && /^(봉|팩|통|병|캔|박스|상자|망|포대|묶음|단)$/.test(a) || BIG.test(a) && !BIG.test(x) || BIG.test(x) && !BIG.test(a)) return null;
    var T = G[a] && G[x] ? G : V[a] && V[x] ? V : null;
    if (T) return Math.round(amount * T[a] / T[x] * 100) / 100;
    if (G[a] || V[a] || G[x] || V[x]) return null;
    // 접시·인분·번은 몇 개인지 알 수 없고, 쪽·조각·장은 봉지나 통으로 적힌 재료에서 셀 수 없어요.
    if (/^(접시|그릇|국자|움큼|주먹|인분|끼|번|회|되|말|파인트|주전자)$/.test(a)) return null;
    if (/^(쪽|조각|장|점|토막|알|톨|가닥|잎|뿌리|대|꼬치)$/.test(a) && /^(봉|팩|통|병|캔|박스|상자|망|판|줄|단|모|세트|묶음|포기|송이|덩이|포)$/.test(x)) return null;
    return Number(qty) > amount ? amount : null;
  }

  // 상품명에서 음식 이름 뒤에 붙는 말: '삼치 순살', '문어 다리', '크로플 생지'
  var PRODUCT_TAIL = /^(순살|손질|다리|앞다리|몸통|세트|양념|생물|냉동|냉장|구이용|찜용|국거리|슬라이스|모둠|혼합|특대|특|대|중|소|국산|국내산|수입산|유기농|무농약|햇|반마리|한마리|팩|봉|박스|선물세트|대용량|소용량|실속|못난이|가정용)$/;
  /**
   * 영수증·주문내역의 상품명에서 기본 재료에 없는 음식 찾기: '제주 천혜향 2kg' → 천혜향, '노르웨이 생연어회 300g' → 연어회
   * 이름이 상품명의 끝에 있을 때만 봐요('올리브 비누'·'문어 인형'·'치킨무'에 걸리지 않게).
   */
  function productWords(title) {
    var w = String(title || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\d[\d.,]*\s*(?:kg|g|ml|l|개입|개|입|구|마리|팩|봉지|봉|병|통|캔|단|모|줄|미|매|장|인분|호|cm|롤|박스|세트)?(?=\s|$|[,xX*])/gi, ' ').split(/[\s,/]+/).filter(Boolean);
    while (w.length > 1 && (PRODUCT_TAIL.test(w[w.length - 1]) || !/[가-힣]/.test(w[w.length - 1]))) w.pop();
    return w;
  }

  /**
   * 상품 이름에 든 재료가 아니라 끝말이 가리키는 음식을 찾아요: '고추장불고기'에 고추장(180일), '콩나물국밥'에 콩나물이 붙지 않게.
   * 정해 둔 것만 보고, 나머지는 null(예전 규칙대로).
   */
  function titleFood(title, presets) {
    var last = productWords(title).pop() || '', n = normalize(last), as = function (o) { return Object.assign({ name: last, aliases: [] }, o); };
    if (!n) return null;
    var known = presets.some(function (p) { return presetKeys(p).indexOf(n) >= 0; }), row = !known && presets.more && moreFood(last, presets.more, true);
    if (row) return /^(설렁탕|죽|등심|항정살)$/.test(row.row) ? null : row;
    if (known) return null;
    if (/불고기$/.test(n)) return as({ emoji: '🥩', category: '육류', location: 'fridge', days: 3, unit: '팩' });
    if (/[가-힣]라떼$/.test(n)) return as({ emoji: '🥤', category: '음료', location: 'fridge', days: 10, unit: '개' });
    if (HOME_DISH.test(n) || /[가-힣]국밥$/.test(n)) return as({ emoji: dishEmoji(last), category: '간편식', location: 'fridge', days: SOON_DISH.test(n) ? 1 : 3, unit: '팩' });
    var p = /(?:홀|[가-힣])캔(?=\s|$|\d)|통조림/.test(title) && bestPresetMatch(title, presets);
    if (p && /^(채소|과일)$/.test(p.category)) return { name: p.name + '캔', aliases: [], emoji: '🥫', category: '소스·양념', location: 'pantry', days: 700, unit: '캔' };
    return null;
  }

  /** 맞출 때만 떼는 말: '딸기맛 웨하스'의 딸기맛, '서울우유 스트링치즈'의 서울우유. 떼고 나서 아는 음식이 없으면 그대로 둬요. */
  function plainTitle(title, presets) {
    title = title.replace(/(^|\s)(?:한|두|세|네|다섯|여섯|일곱|여덟|\d+)\s?가지(?=\s+[가-힣])/, '$1').trim(); // '세 가지 나물'의 가지는 채소가 아니에요
    var t = title.replace(/^(?:\[[^\]]*\]\s*)?(?:서울|매일|남양|연세|건국|부산|파스퇴르)우유\s+(?=[가-힣])/, '').replace(/[가-힣]+맛\s+(?=[가-힣])/g, '');
    return t !== title && (bestPresetMatch(t, presets) || productFood(t, presets)) ? t : title;
  }

  /** 가져온 상품을 끝말 그대로 적을지: 앞말이 아는 재료일 때만('감자빵'은 그대로, 상표가 붙은 '곰곰식빵'은 식빵) */
  function keepTitle(title, presets) {
    var last = productWords(title).pop() || '', m = keepSaid(last, presets) && OWN_NAME.exec(last), head = m && last.slice(0, m.index);
    if (!m) return null;
    if (/^(?:햄치즈|피자|단팥|팥|밤|크림|슈크림|스트링|메론|연유|모카|소시지|콩|메밀|찹쌀|꿀|호두|아몬드|불고기|치킨|튀김|볶음|유부|또띠아|닭|해물|들깨|쌀)$/.test(head)) return last;
    // '도시락김밥'의 도시락은 재료가 아니라 파는 모양이에요.
    return head !== '도시락' && presets.some(function (p) { return presetKeys(p).indexOf(normalize(head)) >= 0; }) ? last : null;
  }

  function productFood(title, presets) {
    var more = (presets || []).more;
    if (!more) return null;
    var w = productWords(title);
    var last = normalize(w[w.length - 1] || ''), best = null, len = 0;
    more.forEach(function (row) {
      var c = row.split('|');
      if (/^(설렁탕|죽)$/.test(c[0])) return; // 파는 국·탕·죽은 실온에 오래 두는 게 많아서 직접 고르게 둬요.
      [c[0]].concat(c[6] ? c[6].split(' ') : []).forEach(function (k) {
        var n = normalize(k);
        if (n.length > len && (last === n || (n.length >= 2 && last.slice(-n.length) === n))) { len = n.length; best = moreFood(k, more, true); }
      });
    });
    if (!best) return null;
    // 기본 재료도 끝말이 맞으면 기본 재료가 먼저예요('모짜렐라 치즈' → 치즈). 단, 더 길게 맞은 쪽이 이겨요('고구마줄기').
    var p = bestPresetMatch(title, presets), pl = 0;
    if (p) presetKeys(p).forEach(function (k) { if (last.slice(-k.length) === k) pl = Math.max(pl, k.length); });
    if (p && headPreset(w.join(' '), presets) === p) pl = 99;
    // '한우 등심 300g'은 부위 이름이라 소고기로, 산 무게 그대로 넣어요.
    if (p && p.category === '육류' && best.category === '육류' && /^(등심|항정살)$/.test(best.row)) return null;
    return pl >= len ? null : best;
  }

  /**
   * 장보기에서 산 것(체크한 줄)을 냉장고 재료로 바꿔요.
   * opts: { presets, nonFood, today, base(이름)=양을 뺀 이름 }
   * 반환: { items: [{shopId, name, emoji, category, location, qty, unit, expiresAt}], goods: [음식이 아닌 줄 id], unknown: [모르는 이름] }
   */
  /** 장보기 줄의 양을 말한 그대로: '두부 1모'인데 '한 모 반'이라고 했으면 '두부 1모 반', '감자 두 박스' → '감자 2박스' */
  function shopSaid(line, text) {
    var N = '([0-9]+(?:\\.[0-9]+)?|하나|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)', num = function (x) { return Number(x) || KO_NUM[x] || (x === '하나' ? 1 : 0); };
    var m = new RegExp('^(.*\\S) ' + N + ' ?(박스|상자|망|대|포대|장|줄|쪽|묶음|자루)( 반)?$').exec(line);
    if (m && num(m[2])) line = m[1] + ' ' + num(m[2]) + m[3] + (m[4] || '');
    if (/ 반$/.test(line)) return line;
    var name = line.replace(/ \d+(?:\.\d+)?[가-힣a-z]*$/i, ''), at = String(text || '').indexOf(name);
    if (at < 0) return line;
    var a = new RegExp('^(?:을|를|은|는|도)? ?' + N + ' ?(개|알|모|단|봉지|봉|팩|병|캔|통|마리|송이|포기|판|박스|상자|망|대|포대|장|줄|쪽|묶음)( ?반)?(?=\\s|$|이랑|랑|하고|,|씩|만|을|를)').exec(text.slice(at + name.length));
    if (!a || !num(a[1])) return line;
    if (a[3]) return name + ' ' + num(a[1]) + a[2] + ' 반';
    return line === name && /^(?:대|장|줄|쪽|묶음)$/.test(a[2]) ? name + ' ' + num(a[1]) + a[2] : line;
  }

  /** 묶어 세는 옛말을 낱개로: '돼지고기 한 근 반' → 900g, '고등어 두 손' → 4마리, '마늘 한 접' → 100통, '김 한 톳' → 100장 */
  function oldCount(title) {
    return title.replace(/^(.*\S) ([0-9]+|반|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열) ?(근|손|접|톳)( ?반)?$/, function (all, f, x, u, h) {
      if (u === '손' && !/(?:고등어|조기|굴비|자반|갈치)/.test(f) || u === '톳' && !/김$/.test(f)) return all;
      var n = (x === '반' ? 0.5 : Number(x) || KO_NUM[x]) + (h ? 0.5 : 0);
      return f + ' ' + (u === '근' ? n * 600 + 'g' : u === '손' ? n * 2 + '마리' : u === '톳' ? n * 100 + '장' : n * 100 + (/마늘/.test(f) ? '통' : '개'));
    });
  }

  function stockShopping(list, opts) {
    var out = { items: [], goods: [], unknown: [] };
    (list || []).forEach(function (s) {
      var title = shopSaid(String(s.name || '') + (s.qty && !/\d/.test(s.name) ? ' ' + s.qty : ''), '');
      title = oldCount(title);
      if (isThing(s.name, { presets: opts.presets, nonFood: opts.nonFood, items: [] })) { out.goods.push(s.id); return; }
      var r = buildImportCandidates([{ title: title }], { presets: opts.presets, nonFood: opts.nonFood, today: opts.today, source: '', seen: [], fuzzy: false }), c = r.items[0];
      if (r.skipped) { out.goods.push(s.id); return; }
      if (!c) { out.unknown.push(s.name); return; }
      // 적어 둔 이름('삼겹살')을 그대로 써요. 길게 적은 상품명이면 알아들은 이름으로 줄여요.
      var base = String(opts.base ? opts.base(s.name) : s.name).trim();
      // '감자 2박스'·'당근 반 봉지'는 적힌 단위 그대로 넣어요(1개가 되지 않게)
      var sq = spokenQty(title, c.unit);
      if (sq) { c.qty = sq.qty; c.unit = sq.unit; }
      out.items.push({ shopId: s.id, name: base && base.length <= 8 && !/\d/.test(base) ? base : c.name, emoji: c.emoji, category: c.category, location: c.location, qty: c.qty, unit: c.unit, expiresAt: c.expiresAt });
    });
    return out;
  }

  /** 상품명을 상표·상품 이름표에서 찾아요. { skip: true } | 재료 정보(brand: 적을 이름) | null */
  function brandFood(title, presets) {
    var row = ((presets || []).goods || []).filter(function (g) { return g[0].test(title); })[0];
    if (!row) return null;
    if (!row[1]) return { skip: true };
    var m = row[0].exec(title), base = foodPreset(row[2], presets), out = {};
    if (!base) return null;
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    Object.keys(row[3] || {}).forEach(function (k) { out[k] = row[3][k]; });
    out.brand = row[1].replace(/\$(\d)/g, function (m0, i) { return m[Number(i)] || ''; });
    return out;
  }

  function buildImportCandidates(rows, opts) {
    var today = opts.today;
    var seen = opts.seen || {};
    var inList = {};
    var items = [];
    var unmatched = [];
    var skipped = 0;
    (rows || []).forEach(function (row) {
      var title = String((row && row.title) || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!title) return;
      // '양념 돼지갈비 1kg 18,900원': 뒤에 붙은 값은 이름이 아니에요. 값은 따로 챙겨 둬요.
      var paid = /^(.*[가-힣a-zA-Z].*?)\s+(\d{1,3}(?:,\d{3})+|\d{3,7})\s*원$/.exec(title);
      if (paid) {
        title = paid[1].trim();
        if (!(Number(row.price) > 0)) row = Object.assign({}, row, { price: Number(paid[2].replace(/,/g, '')) });
      }
      var kit = kitName(title), kitBase = kit && opts.presets.filter(function (p) { return p.name === '밀키트'; })[0];
      if (row.cancelled) { skipped += 1; return; }
      if (row.food === false || (!kitBase && (isNonFood(title, opts.nonFood) || isGoods(title, opts.presets)))) { skipped += 1; return; }
      // 밀키트는 속재료(오징어·파스타면)의 긴 기한이 아니라 밀키트 기한으로, 이름은 무슨 요리인지 알게
      var brand = kitBase ? Object.assign({}, kitBase, { brand: kit }) : brandFood(title, opts.presets);
      if (brand && brand.skip) { skipped += 1; return; }
      var plain = brand ? title : plainTitle(title, opts.presets).replace(/자반 볶음/, '자반볶음').replace(/^((?:.* )?)(?:닭볶음탕용|닭도리탕용|백숙용|삼계탕용)(?! *(?:닭|생닭))/, '$1닭고기').replace(/(^| )(?:생닭|손질 ?닭|통닭 ?생닭)(?= |$)/, '$1닭고기');
      var preset = brand || titleFood(plain, opts.presets) || productFood(plain, opts.presets) || matchProduct(plain, opts.presets, opts.nonFood) ||
        (row.ingredient ? matchProduct(String(row.ingredient), opts.presets, opts.nonFood) : null) ||
        (opts.fuzzy ? fuzzyPresetMatch(title, opts.presets) : null);
      // '한우 사골곰탕'은 한우가 아니에요. 파는 국은 실온용·냉장용이 섞여서 직접 고르게 둬요.
      if (!brand && preset && preset.category === '육류' && /[가-힣]?(?:곰탕|설렁탕|육개장|갈비탕|미역국|해장국)$/.test(productWords(plain).pop() || '')) preset = null;
      if (!preset) {
        if (unmatched.indexOf(title) < 0) unmatched.push(title);
        return;
      }
      var q = parseQuantity(title);
      var count = Number(row.count) > 0 ? Math.round(Number(row.count)) : (q.count || 1);
      // 쿠팡 '두부, 300g, 2개' + '3,980원 · 1개': 이름 속 개수는 묶음 수라서 산 수량과 곱해요(같은 수면 같은 말을 두 번 적은 것).
      var bundle = /,\s*(\d{1,2})\s*(?:개|팩|봉|병|통)\s*$/.exec(title);
      // '햇반 210g 12개'처럼 쉼표 없이 적힌 묶음도, 주문 수량이 1개일 땐 이름 속 개수로 봐요.
      if (bundle && Number(row.count) > 0 && Number(bundle[1]) > 1 && Number(bundle[1]) !== count) count *= Number(bundle[1]);
      else if (!bundle && Number(row.count) === 1 && q.count > 1) count = q.count;
      // 아직 배송 중인 상품은 곧 받을 테니 오늘 산 것으로 봐요(주문일이 오래돼도 지난 재료로 꺼지지 않게).
      var date = !row.pending && isISODate(row.date) && row.date <= today ? row.date : today;
      var location = /냉동/.test(title) ? 'freezer' : preset.location;
      var unit = preset.unit;
      var qty;
      if (isBulkUnit(preset.unit)) {
        var conv = q.size ? convertUnit(q.size.value, q.size.unit, preset.unit) : null;
        if (conv !== null) qty = conv * q.packs * count;
        else { qty = q.packs * count * Math.max(q.pieces, 1); unit = preset.name === '쌀' ? '포대' : '팩'; }
      } else if ((preset.category === '채소' || preset.category === '과일') && q.size && !q.pieces && (q.size.unit === 'kg' || q.size.unit === 'g')) {
        qty = q.size.value * q.packs * count;
        unit = q.size.unit;
      } else {
        qty = count * q.packs * (q.pieces || 1);
        // '감자 1봉지'·'양파 1망'처럼 낱개(개) 재료를 묶음으로 말하면 그 단위 그대로 적어요.
        if (unit === '개' && q.countUnit && /^(봉지|봉|팩|망|박스|통|병|캔)$/.test(q.countUnit) && !q.pieces) unit = q.countUnit === '봉' ? '봉지' : q.countUnit;
        // '시금치 한 단'·'마늘 한 통'처럼 묶음 단위를 말하면 재료 기본 단위(봉) 대신 말한 단위로 적어요.
        else if (q.countUnit && !q.pieces && unit !== q.countUnit && /^(단|통|포기|송이|묶음|망|박스)$/.test(q.countUnit)) unit = q.countUnit;
      }
      if (q.unit && !isBulkUnit(preset.unit)) unit = q.unit;
      // '칠성사이다 1.5L'처럼 1리터가 넘는 음료는 캔이 아니라 병이에요.
      if (unit === '캔' && /(^|[^\d.])(1(\.\d+)?|[2-9](\.\d+)?)\s*(L|리터)(?![a-z])/i.test(title)) unit = '병';
      if (unit === '캔' && /\d\s*병\s*$/.test(title)) unit = '병';
      // '감자빵 3개'는 감자빵 3개로
      var own = !brand && keepTitle(plain, opts.presets), lastWord = productWords(plain).pop() || '';
      if (!own && !brand && KIN_NAME.test(preset.name) && keepSaid(lastWord, opts.presets) && !/^(?:삶은|볶음|무침|조림|튀김)$/.test(lastWord)) own = lastWord;
      if (own && unit === '봉' && /\d\s*개/.test(title)) unit = '개';
      var key = normalize(cleanTitle(title)) + '|' + date;
      if (inList[key]) return;
      inList[key] = true;
      var price = row.price !== undefined && row.price !== null && Number(row.price) > 0 ? Math.round(Number(row.price)) : q.price;
      var expiresAt = isISODate(row.expiresAt) ? row.expiresAt : addDays(date, presetShelfDays(preset, location, title));
      var duplicate = !!seen[key];
      var stale = expiresAt < today;
      items.push({
        key: key,
        title: title,
        name: preset.brand || own || keptName(preset, title),
        emoji: preset.emoji,
        category: preset.category,
        location: location,
        qty: round2(qty),
        unit: unit,
        boughtAt: date,
        expiresAt: expiresAt,
        price: price > 0 ? price : null,
        source: String(row.source || opts.source || '').slice(0, 20),
        memo: cleanTitle(title),
        duplicate: duplicate,
        stale: stale,
        pending: !!row.pending,
        selected: !duplicate && !stale
      });
    });
    return { items: items, unmatched: unmatched.slice(0, 40), skipped: skipped };
  }

  /* ---------- 데이터 검증 ---------- */

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function validateItem(d) {
    var errors = {};
    if (!d || !String(d.name || '').trim()) errors.name = '이름을 적어 주세요.';
    else if (String(d.name).trim().length > 40) errors.name = '이름은 40자까지 쓸 수 있어요.';
    var q = Number(d && d.qty);
    if (!(q > 0)) errors.qty = '수량은 0보다 커야 해요.';
    if (d && d.expiresAt && !isISODate(d.expiresAt)) errors.expiresAt = '날짜 형식이 올바르지 않아요.';
    if (d && d.boughtAt && !isISODate(d.boughtAt)) errors.boughtAt = '날짜 형식이 올바르지 않아요.';
    return errors;
  }

  function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }

  /**
   * 넣은 시각(숫자). 날짜 글자로 적혀 있으면 그 날짜를, 없으면 산 날을 써요.
   * 읽을 때마다 '지금'으로 채우면 같은 재료가 고친 재료로 보여서, 지워도 다른 기기에서 되살아날 수 있어요.
   */
  function addedTime(v, bought) {
    return Number(v) || (typeof v === 'string' && Date.parse(v)) || (isISODate(bought) && Date.parse(bought)) || Date.now();
  }

  function normalizeItem(it) {
    if (!it || typeof it.name !== 'string' || !it.name.trim()) return null;
    var qty = Number(it.qty);
    var out = {
      id: typeof it.id === 'string' && it.id ? it.id : uid(),
      name: it.name.trim().slice(0, 40),
      emoji: str(it.emoji, 8),
      category: str(it.category, 20) || '기타',
      location: LOCATIONS.indexOf(it.location) >= 0 ? it.location : 'fridge',
      qty: qty > 0 ? round2(qty) : 1,
      unit: str(it.unit, 8) || '개',
      boughtAt: isISODate(it.boughtAt) ? it.boughtAt : '',
      expiresAt: isISODate(it.expiresAt) ? it.expiresAt : '',
      memo: str(it.memo, 200),
      unitPrice: Number(it.unitPrice) > 0 ? round2(Number(it.unitPrice)) : null,
      source: str(it.source, 20),
      fridgeId: str(it.fridgeId, 40) || 'main',
      addedAt: addedTime(it.addedAt, it.boughtAt)
    };
    if (isISODate(it.openedAt)) out.openedAt = it.openedAt; // 뜯은 날
    // 얼린 날과 얼리기 전 기한: 냉동실에 있는 동안만
    if (out.location === 'freezer' && isISODate(it.frozenAt)) {
      out.frozenAt = it.frozenAt;
      if (isISODate(it.thawTo)) out.thawTo = it.thawTo;
    }
    // 두 줄을 합친 재료만: 합칠 때의 양(다른 기기와 맞출 때 써요)
    var from = lotSteps(it.from, out.id);
    if (from.length) out.from = from;
    return out;
  }

  /* ---------- 별명 ---------- */

  var NICK_ADJ = ['부지런한', '알뜰한', '싱싱한', '든든한', '상큼한', '포근한', '반짝이는', '꼼꼼한', '배부른', '느긋한', '용감한', '다정한', '야무진', '달콤한', '고소한', '씩씩한'];
  var NICK_NOUN = ['당근', '감자', '두부', '브로콜리', '토마토', '고구마', '양파', '애호박', '버섯', '시금치', '딸기', '복숭아', '계란', '만두', '김밥', '호떡'];
  var FRIDGE_NAMES = ['시원한 펭귄', '든든한 곰돌이', '꽁꽁 눈사람', '포근한 이글루', '반짝 얼음성', '알뜰한 다람쥐', '싱싱 텃밭', '하얀 북극곰', '푸른 빙하', '꼬마 김치통'];

  function hashText(t) {
    var h = 0;
    t = String(t || '');
    for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
    return h;
  }

  /** 별명을 직접 안 정하면 붙는 이름. seed가 같으면 늘 같은 별명(예: '부지런한 당근'). */
  function autoNickname(seed) {
    var h = seed === undefined ? Math.floor(Math.random() * 1e9) : hashText(seed);
    return NICK_ADJ[h % NICK_ADJ.length] + ' ' + NICK_NOUN[Math.floor(h / NICK_ADJ.length) % NICK_NOUN.length];
  }

  /** 새 냉장고에 자동으로 붙는 별명. 이미 쓰는 이름은 건너뜁니다. */
  function autoFridgeName(fridges) {
    var used = {};
    (fridges || []).forEach(function (f) { used[f.name] = 1; });
    for (var i = 0; i < FRIDGE_NAMES.length; i++) if (!used[FRIDGE_NAMES[i]]) return FRIDGE_NAMES[i];
    return '냉장고 ' + ((fridges || []).length + 1);
  }

  function normalizeFridges(list) {
    var out = [];
    var seen = {};
    (Array.isArray(list) ? list : []).forEach(function (f) {
      if (!f || typeof f !== 'object') return;
      var id = str(f.id, 40);
      if (!id || seen[id]) return;
      seen[id] = 1;
      out.push({ id: id, name: str(f.name, 20) || autoFridgeName(out), createdAt: Number(f.createdAt) || 0 });
    });
    if (!out.length) out.push({ id: 'main', name: '우리집 냉장고', createdAt: 0 });
    return out.slice(0, 10);
  }

  function strList(v, max, len) {
    return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string' && x.trim(); }).map(function (x) { return x.trim().slice(0, len); }).slice(0, max) : [];
  }

  /** 레시피 형식 검사. Claude가 만든 레시피나 백업도 이 모양으로 맞춥니다. */
  function normalizeRecipe(r) {
    if (!r || typeof r.name !== 'string' || !r.name.trim()) return null;
    var ingredients = strList(r.ingredients, 12, 20);
    if (!ingredients.length) return null;
    var minutes = Math.round(Number(r.minutes));
    return {
      id: str(r.id, 40) || uid(),
      name: r.name.trim().slice(0, 40),
      minutes: minutes > 0 && minutes < 600 ? minutes : 20,
      ingredients: ingredients,
      seasonings: strList(r.seasonings, 12, 20),
      steps: strList(r.steps, 10, 200),
      note: str(r.note, 200),
      photo: isRecipePhoto(r.photo) ? r.photo : '',
      custom: true
    };
  }

  /** 내 레시피 사진: 작게 줄인 JPEG/WebP data URL만(동기화 크기를 지키려고 약 90KB까지). */
  function isRecipePhoto(p) {
    return typeof p === 'string' && p.length <= 120000 && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+\/=]+$/.test(p);
  }

  /** 쉼표·줄바꿈·가운뎃점으로 나눈 짧은 목록. */
  function splitList(text, max, len) {
    var seen = {};
    return String(text || '').split(/[,\n·、/]+/).map(function (x) { return x.trim().slice(0, len); }).filter(function (x) {
      var k = x.toLowerCase();
      if (!x || seen[k]) return false;
      seen[k] = true;
      return true;
    }).slice(0, max);
  }

  /**
   * 직접 쓴 레시피 칸을 레시피로 바꿉니다. 만드는 법은 한 줄에 하나(앞 번호는 지움).
   * 잘못되면 { error }를 돌려줍니다.
   */
  function recipeFromForm(f) {
    f = f || {};
    var name = String(f.name || '').trim();
    if (!name) return { error: '요리 이름을 적어 주세요.' };
    var ingredients = splitList(f.ingredients, 12, 20);
    if (!ingredients.length) return { error: '재료를 하나 이상 적어 주세요. 쉼표로 나눠요.' };
    var steps = String(f.steps || '').split(/\n+/).map(function (x) {
      return x.replace(/^\s*(\d+\s*[.)]|[-•*])\s*/, '').trim();
    }).filter(Boolean).slice(0, 10);
    var r = normalizeRecipe({
      id: f.id || 'my-' + uid(), name: name, minutes: Number(f.minutes) || 20, ingredients: ingredients,
      seasonings: splitList(f.seasonings, 12, 20), steps: steps, note: String(f.note || '').trim(), photo: f.photo
    });
    return { recipe: r };
  }

  /** 식단: { start, days: [{date, recipeId, done, locked, skip: []}] } */
  /** 식단에 한 끼를 직접 넣어요. 그 칸이 없으면(식단을 안 짰어도) 만들어요. 이미 먹은 칸은 건드리지 않고 null. */
  function planPut(plan, today, date, meal, entry) {
    var old = plan && plan.days ? plan.days : [];
    var live = old.length && old[old.length - 1].date >= today;
    var days = live ? old.slice() : [];
    var m = MEALS.indexOf(meal) >= 0 ? meal : 'dinner';
    var key = slotKey(date, m), at = -1;
    days.forEach(function (d, i) { if (slotKey(d.date, d.meal) === key) at = i; });
    if (at >= 0 && days[at].done) return null;
    var put = Object.assign({}, at >= 0 ? days[at] : { date: date, meal: m, done: false, skip: [] },
      { recipeId: entry.recipeId || null, label: entry.recipeId ? undefined : entry.label, locked: true });
    if (at >= 0) days[at] = put; else days.push(put);
    return { start: live ? plan.start : today, days: sortPlanDays(days) };
  }
  function sortPlanDays(days) {
    return days.slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : MEALS.indexOf(a.meal || 'dinner') - MEALS.indexOf(b.meal || 'dinner');
    });
  }

  function normalizePlan(p) {
    if (!p || !Array.isArray(p.days) || !isISODate(p.start)) return null;
    var seen = {};
    var days = p.days.filter(function (d) {
      if (!d || !isISODate(d.date)) return false;
      var k = slotKey(d.date, MEALS.indexOf(d.meal) >= 0 ? d.meal : 'dinner');
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    }).slice(0, 42).map(function (d) {
      return {
        date: d.date,
        meal: MEALS.indexOf(d.meal) >= 0 ? d.meal : 'dinner',
        recipeId: typeof d.recipeId === 'string' && d.recipeId ? d.recipeId.slice(0, 60) : null,
        done: !!d.done,
        locked: !!d.locked,
        skip: strList(d.skip, 60, 60),
        // 레시피에 없는 메뉴('라면'·'치킨 배달')를 직접 정한 칸
        label: !(typeof d.recipeId === 'string' && d.recipeId) && typeof d.label === 'string' && d.label.trim() ? d.label.trim().slice(0, 20) : undefined
      };
    });
    return days.length ? { start: p.start, days: days } : null;
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('데이터 형식이 올바르지 않아요.');
    var s = { version: 1, items: [], shopping: [], history: [], purchases: [], cooked: [], myRecipes: [], imports: [], plan: null, settings: { soonDays: 3, planDays: 7, notify: { enabled: false, hour: 9 } }, sample: !!raw.sample };
    if (Array.isArray(raw.items)) s.items = raw.items.map(normalizeItem).filter(Boolean);
    if (Array.isArray(raw.shopping)) {
      s.shopping = raw.shopping.filter(function (x) { return x && typeof x.name === 'string' && x.name.trim(); }).map(function (x) {
        return { id: typeof x.id === 'string' && x.id ? x.id : uid(), name: x.name.trim().slice(0, 40), done: !!x.done, addedAt: addedTime(x.addedAt), qty: typeof x.qty === 'string' && x.qty.trim() ? x.qty.trim().slice(0, 20) : undefined };
      });
    }
    if (Array.isArray(raw.history)) {
      s.history = raw.history.filter(function (h) {
        return h && typeof h.name === 'string' && (h.action === 'consumed' || h.action === 'wasted') && isISODate(h.at);
      }).map(function (h) {
        return { id: typeof h.id === 'string' && h.id ? h.id : uid(), name: h.name.slice(0, 40), emoji: str(h.emoji, 8), category: str(h.category, 20), action: h.action, amount: str(h.amount, 12) || undefined, part: h.action === 'wasted' && Number(h.part) > 0 && Number(h.part) < 1 ? Number(h.part) : undefined, at: h.at, ts: Number(h.ts) || 0, price: Number(h.price) > 0 ? Math.round(Number(h.price)) : null, rescued: h.rescued === true || undefined, days: h.action === 'consumed' && typeof h.days === 'number' && h.days >= 0 && h.days < 2000 ? Math.round(h.days) : undefined };
      });
    }
    if (Array.isArray(raw.purchases)) {
      s.purchases = raw.purchases.filter(function (x) { return x && typeof x.name === 'string' && isISODate(x.at); }).map(function (x) {
        return { id: str(x.id, 40) || uid(), name: x.name.slice(0, 40), price: Number(x.price) > 0 ? Math.round(Number(x.price)) : null, at: x.at, source: str(x.source, 20) };
      }).slice(-2000);
    }
    if (Array.isArray(raw.cooked)) {
      s.cooked = raw.cooked.filter(function (x) { return x && typeof x.name === 'string' && isISODate(x.at); }).map(function (x) {
        return { id: str(x.id, 40) || uid(), name: x.name.slice(0, 40), at: x.at };
      }).slice(-1000);
    }
    if (Array.isArray(raw.myRecipes)) s.myRecipes = raw.myRecipes.map(normalizeRecipe).filter(Boolean).slice(0, 200);
    if (Array.isArray(raw.imports)) s.imports = raw.imports.filter(function (k) { return typeof k === 'string'; }).map(function (k) { return k.slice(0, 240); }).slice(-2000);
    var sd = raw.settings && Number(raw.settings.soonDays);
    if (sd >= 1 && sd <= 14) s.settings.soonDays = Math.round(sd);
    var pd = raw.settings && Number(raw.settings.planDays);
    if (pd === 3 || pd === 5 || pd === 7) s.settings.planDays = pd;
    s.settings.meals = normalizeMeals(raw.settings && raw.settings.meals);
    if (raw.settings && isISODate(raw.settings.lastCheck)) s.settings.lastCheck = raw.settings.lastCheck;
    if (raw.settings && typeof raw.settings.shopGroup === 'boolean') s.settings.shopGroup = raw.settings.shopGroup;
    if (raw.settings && Number(raw.settings.budget) >= 10000 && Number(raw.settings.budget) <= 100000000) s.settings.budget = Math.round(Number(raw.settings.budget));
    var nt = raw.settings && raw.settings.notify;
    var hr = nt ? Math.round(Number(nt.hour)) : 9;
    s.settings.notify = { enabled: !!(nt && nt.enabled), hour: hr >= 5 && hr <= 22 ? hr : 9 };
    s.plan = normalizePlan(raw.plan);
    s.fridges = normalizeFridges(raw.fridges);
    s.sets = normalizeSets(raw.sets);
    s.barcodes = normalizeBarcodes(raw.barcodes);
    s.voice = normalizeVoice(raw.voice);
    var fids = {};
    s.fridges.forEach(function (f) { fids[f.id] = 1; });
    s.items.forEach(function (it) { if (!fids[it.fridgeId]) it.fridgeId = s.fridges[0].id; });
    s.settings.nickname = raw.settings ? str(raw.settings.nickname, 20) : '';
    var av = raw.settings && Array.isArray(raw.settings.avoid) ? raw.settings.avoid : [];
    s.settings.avoid = av.filter(function (a) { return typeof a === 'string' && a.trim(); })
      .map(function (a) { return a.trim().slice(0, 20); })
      .filter(function (a, i, arr) { return arr.indexOf(a) === i; }).slice(0, 30);
    // 즐겨찾는 요리 이름(설정과 함께 기기 사이에 맞춰져요)
    var fv = raw.settings && Array.isArray(raw.settings.favs) ? raw.settings.favs : [];
    s.settings.favs = fv.filter(function (a) { return typeof a === 'string' && a.trim(); })
      .map(function (a) { return a.trim().slice(0, 40); })
      .filter(function (a, i, arr) { return arr.indexOf(a) === i; }).slice(0, 100);
    // 추천에서 뺀 요리 이름
    var hv = raw.settings && Array.isArray(raw.settings.hides) ? raw.settings.hides : [];
    s.settings.hides = hv.filter(function (a) { return typeof a === 'string' && a.trim(); })
      .map(function (a) { return a.trim().slice(0, 40); })
      .filter(function (a, i, arr) { return arr.indexOf(a) === i; }).slice(0, 100);
    s.savedAt = Number(raw.savedAt) > 0 ? Math.round(Number(raw.savedAt)) : 0;
    // 이 냉장고가 이어받은 저장 시각들(최근 40번): 올린 것이 서버에 닿았는지 나중에 알아봐요
    var trail = joinTrail(raw.trail);
    if (trail.length) s.trail = trail;
    // '계란 3개 남으면 알려줘'로 정한 재료별 알림 개수 { 재료 이름: 개수 }
    s.lowAlerts = {};
    if (raw.lowAlerts && typeof raw.lowAlerts === 'object') Object.keys(raw.lowAlerts).slice(0, 200).forEach(function (k) { var v = Number(raw.lowAlerts[k]); if (k && v > 0 && v < 1000) s.lowAlerts[String(k).slice(0, 40)] = v; });
    return s;
  }

  /** 열쇠 순서가 달라도 같은 값이면 같은 짧은 글자(서버가 열쇠 순서를 바꿔 돌려줘요). */
  function stableHash(v) {
    var str = (function f(x) {
      if (Array.isArray(x)) return '[' + x.map(function (y) { return f(y === undefined ? null : y); }).join(',') + ']';
      if (x && typeof x === 'object') return '{' + Object.keys(x).filter(function (k) { return x[k] !== undefined; }).sort().map(function (k) { return JSON.stringify(k) + ':' + f(x[k]); }).join(',') + '}';
      return JSON.stringify(x === undefined ? null : x);
    })(v);
    var h1 = 5381, h2 = 52711;
    for (var i = 0; i < str.length; i++) { var ch = str.charCodeAt(i); h1 = (h1 * 33) ^ ch; h2 = (h2 * 31) ^ ch; }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }

  /** 마지막으로 서버와 맞춘 모습(이름표만). 다음에 무엇이 어느 쪽에서 바뀌었는지 가려요. */
  function syncBase(st) {
    var n = normalizeState(JSON.parse(JSON.stringify(st)));
    var base = { at: Number(st.savedAt) || 0, lists: {}, rest: {}, rows: {} };
    // 재료와 장보기는 한 줄 안에서도 칸마다 견주게 그대로 적어 둬요
    ['items', 'shopping'].forEach(function (key) { base.rows[key] = {}; (n[key] || []).forEach(function (x) { if (x && x.id) base.rows[key][x.id] = x; }); });
    MERGE_LISTS.concat('fridges').forEach(function (key) {
      base.lists[key] = {};
      (n[key] || []).forEach(function (x) { if (x && x.id) base.lists[key][x.id] = stableHash(x); });
    });
    Object.keys(n).forEach(function (key) { if (!base.lists[key] && MERGE_OWN.indexOf(key) < 0) base.rest[key] = stableHash(n[key]); });
    base.plan = n.plan; // 식단은 끼니마다 견줘요
    // 설정은 칸마다, 이름 목록(못 먹는 재료·즐겨찾기·뺀 요리)은 이름마다 견줘요.
    base.names = {};
    MERGE_NAMES.forEach(function (key) { base.names[key] = (n.settings[key] || []).slice(); });
    base.set = {};
    Object.keys(n.settings).forEach(function (key) { if (MERGE_NAMES.indexOf(key) < 0) base.set[key] = stableHash(n.settings[key]); });
    base.low = Object.assign({}, n.lowAlerts);
    return base;
  }
  // 따로 합치거나 합칠 필요가 없는 칸
  var MERGE_OWN = ['imports', 'barcodes', 'voice', 'sample', 'savedAt', 'version', 'settings', 'lowAlerts', 'trail', 'plan'];
  var MERGE_NAMES = ['avoid', 'favs', 'hides'];

  /** 이름 목록: 어느 쪽에서든 넣은 것은 남기고, 맞춘 뒤 한쪽에서 뺀 것만 빼요. 기준이 없으면 모두 남겨요(알레르기가 사라지지 않게). */
  function mergeNames(newer, older, was) {
    newer = newer || []; older = older || []; was = was || [];
    return newer.concat(older).filter(function (x, i, arr) {
      return arr.indexOf(x) === i && !(was.indexOf(x) >= 0 && (newer.indexOf(x) < 0 || older.indexOf(x) < 0));
    });
  }
  /** 칸이 여럿인 것(설정·개수 알림): 최근 쪽이 안 바꾼 칸은 다른 쪽 값을 써요. same(값, 열쇠)는 맞춘 뒤 안 바뀌었는지. */
  function mergeFields(newer, older, had, same) {
    newer = newer || {}; older = older || {};
    var out = Object.assign({}, newer);
    Object.keys(newer).concat(Object.keys(older)).forEach(function (k) {
      if (had && (k in had) ? same(newer[k], k) : newer[k] === undefined) {
        if (older[k] === undefined) delete out[k]; else out[k] = older[k];
      }
    });
    return out;
  }

  // 함께 바뀌는 칸: 이름을 바꾸면 그림과 종류도, 단위를 바꾸면 값도 그쪽을 따라요
  var ROW_SETS = [['name', 'emoji', 'category'], ['unit', 'unitPrice'], ['location', 'frozenAt', 'thawTo']];
  /**
   * 두 기기가 같은 줄을 다르게 고쳤을 때: 칸마다 바꾼 쪽을 쓰고, 둘 다 바꾼 칸은 최근 것을 써요.
   * 둘 다 양이 줄었으면 각자 먹은 만큼 모두 빼요. 남은 게 없으면 null
   */
  function mergeRow(newer, older, was, sum) {
    var same = function (a, b) { return stableHash(a) === stableHash(b); }, out = {};
    var keys = Object.keys(Object.assign({}, was, older, newer));
    keys.forEach(function (k) {
      var set = ROW_SETS.filter(function (g) { return g.indexOf(k) >= 0; })[0] || [k];
      var kept = set.every(function (f) { return same(newer[f], was[f]); });
      var v = kept ? older[k] : newer[k];
      if (v !== undefined) out[k] = v;
    });
    var n = Number(newer.qty), o = Number(older.qty), w = Number(was.qty);
    if (newer.unit !== older.unit) out.qty = newer.unit !== was.unit ? newer.qty : older.qty;
    else if (newer.unit === was.unit && typeof was.qty === 'number' && ((n < w && o < w) || (sum && n !== w && o !== w))) {
      out.qty = Math.round((n + o - w) * 100) / 100;
      if (!(out.qty > 0)) return null;
    }
    return out;
  }
  /** 고치는 창을 열어 둔 사이 그 재료가 바뀌었을 때: 내가 고친 칸만 바꾸고 나머지는 지금 모습(now)을 지켜요. 양을 고쳤으면 적은 그대로 */
  function mergeEdit(edited, now, opened) {
    var row = mergeRow(edited, now, opened) || Object.assign({}, now);
    row.qty = Number(edited.qty) !== Number(opened.qty) || edited.unit !== opened.unit ? edited.qty : now.qty;
    return row;
  }
  /** 다른 기기에서 다 먹은 재료를 이쪽에서는 조금 덜어 먹기만 했는지 */
  function onlyUsed(x, was) {
    return !!was && Number(x.qty) < Number(was.qty) && stableHash(Object.assign({}, x, { qty: was.qty })) === stableHash(was);
  }

  /** 한쪽에서만 바뀐 것은 그쪽을, 한쪽에서 지운 것은 지우고(다른 쪽이 고쳤으면 남겨요), 둘 다 바뀐 것은 최근 것을 써요. */
  function mergeList(newer, older, was, rows, sum) {
    var byId = function (list) { var m = {}; (list || []).forEach(function (x) { if (x && x.id && !m[x.id]) m[x.id] = x; }); return m; };
    var n = byId(newer), o = byId(older), out = [];
    Object.keys(n).concat(Object.keys(o).filter(function (id) { return !n[id]; })).forEach(function (id) {
      var h = was && was[id];
      var row = rows && rows[id], hn = n[id] && stableHash(n[id]), ho = o[id] && stableHash(o[id]);
      if (n[id] && o[id]) {
        // 양쪽이 똑같이 하나씩 먹은 것도 각자 먹은 것으로 봐요
        var m = row && h && hn !== h && ho !== h && !(hn === ho && !(n[id].qty < row.qty)) ? mergeRow(n[id], o[id], row, sum) : h && hn === h ? o[id] : n[id];
        if (m) out.push(m);
      } else if (!h || ((hn || ho) !== h && !onlyUsed(n[id] || o[id], row))) out.push(n[id] || o[id]);
    });
    return out;
  }

  var MERGE_LISTS = ['items', 'shopping', 'history', 'purchases', 'cooked', 'myRecipes', 'sets'];

  /**
   * 두 기기의 냉장고를 합칩니다(처음 로그인할 때). 같은 id는 더 최근에 저장한 쪽을 씁니다.
   * 설정·식단도 최근 쪽을 따릅니다.
   */
  /** 장보기 세트: 자주 같이 사는 재료 묶음. 최대 20개, 세트마다 재료 30개까지. */
  function normalizeSets(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function (x) {
      if (!x || typeof x !== 'object') return null;
      var items = (Array.isArray(x.items) ? x.items : []).filter(function (n) { return typeof n === 'string' && n.trim(); })
        .map(function (n) { return n.trim().slice(0, 40); })
        .filter(function (n, i, arr) { return arr.indexOf(n) === i; }).slice(0, 30);
      if (!items.length) return null;
      return { id: str(x.id, 40) || uid(), name: str(x.name, 20).trim() || setAutoName(items), emoji: str(x.emoji, 4) || '🧺', items: items };
    }).filter(Boolean).slice(0, 20);
  }

  function setAutoName(items) {
    return items.length <= 2 ? items.join('·') : items.slice(0, 2).join('·') + ' 외 ' + (items.length - 2);
  }

  /** 상품 바코드(EAN-13·EAN-8·UPC-A)인지 검사 숫자까지 확인합니다. */
  function isBarcode(code) {
    var c = String(code || '');
    if (!/^(\d{8}|\d{12}|\d{13})$/.test(c)) return false;
    if (c.length === 12) c = '0' + c;
    var sum = 0;
    for (var i = c.length - 2, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += Number(c.charAt(i)) * w;
    return (10 - (sum % 10)) % 10 === Number(c.charAt(c.length - 1));
  }

  /** 기억해 둔 바코드 → 재료 이름(사용자가 고친 이름이 다음부터 바로 쓰입니다). 최근 500개까지. */
  function normalizeBarcodes(map) {
    var out = {};
    if (!map || typeof map !== 'object' || Array.isArray(map)) return out;
    Object.keys(map).filter(isBarcode).sort(function (a, b) { return (Number(map[b] && map[b].at) || 0) - (Number(map[a] && map[a].at) || 0); })
      .slice(0, 500).forEach(function (k) {
        var v = map[k];
        if (!v || typeof v.name !== 'string' || !v.name.trim()) return;
        out[k] = { name: v.name.trim().slice(0, 40), title: str(v.title, 80), at: Number(v.at) || 0 };
      });
    return out;
  }

  /** Open Food Facts 상품 정보로 상품명을 만듭니다(한국어 이름 먼저). */
  function offTitle(product) {
    if (!product) return '';
    var name = String(product.product_name_ko || product.product_name || '').trim();
    if (!name) return '';
    var brand = String(product.brands || '').split(',')[0].trim();
    var qty = String(product.quantity || '').trim();
    // 한글 상표만 앞에 붙여요(영문 상표 'Seoul Milk'는 재료 이름 찾기에 방해만 돼요).
    var t = (brand && /[가-힣]/.test(brand) && name.indexOf(brand) < 0 ? brand + ' ' : '') + name;
    if (qty && t.indexOf(qty) < 0) t += ' ' + qty;
    return t.replace(/\s+/g, ' ').slice(0, 80);
  }

  /** 합친 재료의 기록: [{ 재료 id: 합칠 때의 양 }]. 모양이 이상한 것은 버려요 */
  function lotSteps(raw, id) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(-5).filter(function (s) { return s && typeof s === 'object' && !Array.isArray(s) && Number(s[id]) > 0; }).map(function (s) {
      var o = {}; Object.keys(s).slice(0, 20).forEach(function (k) { if (Number(s[k]) > 0) o[k.slice(0, 40)] = Number(s[k]); }); return o;
    }).filter(function (s) { return Object.keys(s).length > 1; });
  }

  /**
   * 한 기기에서 두 줄을 합치는 동안 다른 기기에서 그 재료를 먹거나 똑같이 합쳤을 때.
   * 합칠 때의 양과 견줘 다른 기기에서 줄어든 만큼을 합친 줄에서 빼고, 합쳐진 줄은 없애요. 두 목록을 고쳐 돌려줘요.
   */
  function foldLots(one, two, was) {
    var lists = [(one || []).slice(), (two || []).slice()], seen = {};
    [0, 1].forEach(function (side) {
      lists[side].forEach(function (x) {
        var steps = seen[x.id] ? [] : lotSteps(x.from, x.id); if (!steps.length) return;
        var other = lists[1 - side], get = function (id) { return other.filter(function (y) { return y.id === id; })[0]; };
        var known = function (id) { return was ? !!was[id] : !!get(id); };
        // 다른 기기가 아직 모르는 첫 합치기부터
        var at = -1; steps.forEach(function (s, i) { if (at < 0 && Object.keys(s).every(known)) at = i; });
        if (at < 0) return;
        seen[x.id] = true;
        var parts = {}; steps.slice(at).forEach(function (s, i) { Object.keys(s).forEach(function (id) { if (!i || id !== x.id) parts[id] = s[id]; }); });
        var ids = Object.keys(parts), whole = ids.reduce(function (n, id) { return n + parts[id]; }, 0);
        // 여기서 새로 넣어 합친 줄은 다른 기기가 모르니 그대로 있는 걸로 봐요
        var there = ids.reduce(function (n, id) { var y = get(id); return n + (y ? Number(y.qty) || 0 : known(id) ? 0 : parts[id]); }, 0);
        var qty = Math.round((Number(x.qty) + there - whole) * 100) / 100;
        var gone = function (y) { return ids.indexOf(y.id) < 0; }, done = qty > 0 ? [Object.assign({}, x, { qty: qty })] : [];
        lists[0] = lists[0].filter(gone).concat(done); lists[1] = lists[1].filter(gone).concat(done);
      });
    });
    return lists.concat(seen);
  }

  /**
   * 식단을 끼니마다 합쳐요: 한쪽만 바꾼 끼니는 바꾼 쪽, 둘 다 바꿨으면 해 먹었다고 적은 쪽, 아니면 최근 것.
   * was: 마지막으로 맞춘 식단(없으면 null), known: 맞춘 적이 있는지
   */
  function mergePlan(newer, older, was, known) {
    if (!known && (!newer || !older)) return newer || older || null;
    var by = function (p) { var m = {}; ((p && p.days) || []).forEach(function (d) { m[slotKey(d.date, d.meal)] = d; }); return m; };
    var n = by(newer), o = by(older), w = by(was), days = [];
    var same = function (a, b) { return stableHash(a || null) === stableHash(b || null); };
    var menu = function (d) { return [d.recipeId || null, d.label || null, d.skip || []]; };
    Object.keys(Object.assign({}, o, n)).forEach(function (k) {
      var a = n[k], b = o[k], c = w[k];
      if (same(a, c)) { if (b) days.push(b); return; }
      if (same(b, c) || !b) { if (a) days.push(a); return; }
      if (!a) { days.push(b); return; } // 한쪽이 비웠어도 다른 쪽이 고친 끼니는 남겨요
      if (!c) { days.push(b.done && !a.done ? b : a); return; }
      if (!same(menu(a), menu(b)) && !!a.done !== !!b.done && a.done + b.done > c.done) { days.push(a.done ? a : b); return; }
      var pick = same(menu(a), menu(c)) ? b : a;
      days.push(Object.assign({}, pick, { done: !!a.done === !!c.done ? !!b.done : !!a.done, locked: !!a.locked === !!c.locked ? !!b.locked : !!a.locked }));
    });
    if (!days.length) return null;
    days.sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : MEALS.indexOf(x.meal) - MEALS.indexOf(y.meal); });
    days = days.slice(-42);
    var start = (newer && (!was || !older || newer.start !== was.start) ? newer : older || newer).start;
    return { start: start > days[0].date ? days[0].date : start, days: days };
  }

  /** 맞추기 전에 두 기기에서 따로 적은 같은 살 것('우유'와 '우유')은 한 줄로. 하나만 샀거나 원래 두 줄이던 것은 그대로 둬요. */
  function foldShopping(list, newer, older, was) {
    var ids = function (l) { var m = {}; (l || []).forEach(function (x) { m[x.id] = 1; }); return m; };
    var n = ids(newer), o = ids(older), gone = [];
    var only = function (x, a, b) { return a[x.id] && !b[x.id] && !(was && was[x.id]); };
    var out = list.map(function (x) {
      if (!only(x, n, o)) return x;
      var y = list.filter(function (z) { return only(z, o, n) && gone.indexOf(z) < 0 && normalize(z.name) === normalize(x.name) && !!z.done === !!x.done; })[0];
      if (!y) return x;
      gone.push(y);
      return Object.assign({}, y, x, { id: x.id < y.id ? x.id : y.id, qty: x.qty || y.qty });
    });
    return out.filter(function (x) { return gone.indexOf(x) < 0; });
  }

  /**
   * 받아 온 냉장고에서 식구가 바꾼 것을 한 줄로('장보기에 두부를 적었어요'). 알릴 게 없으면 ''.
   * 양이나 기한만 고친 것처럼 작은 일은 말하지 않아요.
   */
  function familyNews(before, after) {
    var has = function (list) { var m = {}; (list || []).forEach(function (x) { m[x.id] = x; }); return m; };
    var fresh = function (key) { var m = has(before[key]); return (after[key] || []).filter(function (x) { return !m[x.id]; }); };
    var names = function (list) { return list.map(function (x) { return x.name; }).filter(function (n, i, arr) { return arr.indexOf(n) === i; }); };
    var say = function (list, head, tail) {
      if (!list.length) return '';
      var some = list.slice(0, 2).join(', ') + (list.length > 2 ? ' 외 ' + (list.length - 2) + '가지' : '');
      return head + some + josa(some, '을', '를') + ' ' + tail;
    };
    var wasShop = has(before.shopping), nowShop = has(after.shopping), nowItem = has(after.items), log = fresh('history');
    var put = names(fresh('items'));
    var got = names((after.shopping || []).filter(function (x) { return x.done && wasShop[x.id] && !wasShop[x.id].done; }))
      .concat(put.filter(function (n) { return (before.shopping || []).some(function (x) { return x.name === n && !nowShop[x.id]; }); }));
    got = got.filter(function (n, i) { return got.indexOf(n) === i; });
    var gone = names((before.items || []).filter(function (x) { return !nowItem[x.id]; }));
    var did = function (act) { return names(log.filter(function (h) { return h.action === act && gone.indexOf(h.name) >= 0; })); };
    var parts = [
      say(names(fresh('shopping').filter(function (x) { return !x.done; })), '장보기에 ', '적었어요'),
      say(got, '', '샀어요'),
      say(put.filter(function (n) { return got.indexOf(n) < 0 && gone.indexOf(n) < 0; }), '냉장고에 ', '넣었어요'),
      say(did('consumed'), '', '다 먹었어요'),
      say(did('wasted'), '', '버렸어요')
    ].filter(Boolean);
    return parts.length ? parts.slice(0, 2).join('. ') + (parts.length > 2 ? '. 다른 것도 바뀌었어요' : '') + '.' : '';
  }

  /** 저장 시각 목록을 겹치지 않게 이어 최근 40개만 */
  function joinTrail(a, b) {
    return (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : []).map(Number).filter(function (n, i, arr) { return n > 0 && arr.indexOf(n) === i; })
      .sort(function (x, y) { return x - y; }).slice(-400);
  }

  function mergeStates(a, b, base) {
    var at = function (x) { return Number(x.savedAt) || 0; };
    var bNewer = at(b) > at(a);
    // 예시는 내 냉장고가 아니에요. 섞지 않고 진짜 쪽만 남겨요(둘 다 예시면 최근 것).
    if (a.sample || b.sample) {
      var keep = a.sample && b.sample ? (bNewer ? b : a) : a.sample ? b : a;
      return Object.assign(normalizeState(JSON.parse(JSON.stringify(keep))), { savedAt: Math.max(at(a), at(b)) });
    }
    if (base) { a = Object.assign(normalizeState(JSON.parse(JSON.stringify(a))), { savedAt: at(a) }); b = Object.assign(normalizeState(JSON.parse(JSON.stringify(b))), { savedAt: at(b) }); }
    var newer = bNewer ? b : a;
    var older = bNewer ? a : b;
    var out = JSON.parse(JSON.stringify(newer));
    var lists = (base && base.lists) || {};
    var rows = (base && base.rows) || {}, lots = foldLots(newer.items, older.items, lists.items);
    // 합치며 이미 양을 맞춘 줄은 다시 빼지 않아요
    if (rows.items && lots[2]) rows = Object.assign({}, rows, { items: Object.keys(rows.items).reduce(function (all, id) { if (!lots[2][id]) all[id] = rows.items[id]; return all; }, {}) });
    MERGE_LISTS.forEach(function (key) { out[key] = JSON.parse(JSON.stringify(key === 'items' ? mergeList(lots[0], lots[1], lists.items, rows.items, base && base.sum) : mergeList(newer[key], older[key], lists[key], rows[key]))); });
    out.shopping = foldShopping(out.shopping, newer.shopping, older.shopping, lists.shopping);
    if (!base || base.plan !== undefined) out.plan = mergePlan(newer.plan, older.plan, base && base.plan, !!base);
    else if (base.rest && stableHash(newer.plan) === base.rest.plan) out.plan = older.plan || null; // 예전 판이 남긴 기준
    out.fridges = mergeList(newer.fridges, older.fridges, lists.fridges);
    // 설정·식단처럼 통째로 쓰는 칸: 최근 쪽에서 안 바꿨고 다른 쪽만 바꿨으면 바꾼 쪽을 써요.
    Object.keys((base && base.rest) || {}).forEach(function (key) {
      if (MERGE_OWN.indexOf(key) >= 0) return;
      if (stableHash(newer[key]) === base.rest[key]) out[key] = JSON.parse(JSON.stringify(older[key] === undefined ? null : older[key]));
    });
    // 통째로 고르면 한 기기에서 넣은 알레르기가 다른 기기의 설정 하나 때문에 사라져요. 그래서 칸마다 합쳐요.
    var ns = newer.settings || {}, os = older.settings || {}, setWas = base && base.set;
    var restWas = base && !setWas && base.rest && base.rest.settings; // 예전 판이 남긴 기준
    var useOld = restWas && stableHash(ns) === restWas;
    out.settings = useOld ? Object.assign({}, os) : mergeFields(ns, os, setWas, function (v, k) { return stableHash(v) === setWas[k]; });
    MERGE_NAMES.forEach(function (key) { out.settings[key] = mergeNames(ns[key], os[key], base && base.names && base.names[key]); });
    out.settings.favs = out.settings.favs.filter(function (x) { return out.settings.hides.indexOf(x) < 0; });
    var lowWas = base && base.low;
    out.lowAlerts = mergeFields(newer.lowAlerts, older.lowAlerts, lowWas, function (v, k) { return v === lowWas[k]; });
    out = JSON.parse(JSON.stringify(out));
    out.trail = joinTrail(a.trail, b.trail);
    var imp = {};
    out.imports = (newer.imports || []).concat(older.imports || []).filter(function (k) { return imp[k] ? false : (imp[k] = 1); });
    out.barcodes = Object.assign({}, older.barcodes || {}, newer.barcodes || {});
    out.voice = normalizeVoice({ learned: Object.assign({}, (older.voice || {}).learned, (newer.voice || {}).learned), log: (newer.voice || {}).log || (older.voice || {}).log });
    out.sample = false;
    out.savedAt = Math.max(Number(a.savedAt) || 0, Number(b.savedAt) || 0);
    return normalizeState(out);
  }

  /**
   * 되돌릴 모습(before)을 받아 온 냉장고(next)에 맞게 고쳐요: 식구가 바꾼 것은 두고 내가 한 일(before → mine)만 되돌려요.
   */
  function carryUndo(before, mine, next) {
    var copy = function (x, at) { return Object.assign(JSON.parse(JSON.stringify(x)), { savedAt: at }); };
    var base = syncBase(mine), out;
    base.sum = true; // 내가 2개 먹고 식구가 3개 먹었으면, 되돌릴 때 내 2개만 더해요
    out = mergeStates(copy(next, 2), copy(before, 1), base);
    // 되돌린 주문은 다시 가져올 수 있게 '가져온 주문'에서도 빼요
    var had = before.imports || [], mineOnly = (mine.imports || []).filter(function (k) { return had.indexOf(k) < 0; });
    out.imports = out.imports.filter(function (k) { return mineOnly.indexOf(k) < 0; });
    return out;
  }

  /**
   * 예시(sample)를 보면서 직접 넣은 것만 남긴 냉장고. 예시 줄은 id가 'sample-'로 시작해요.
   * 예시를 먹거나 나누거나 담아서 생긴 줄은 새 id를 받으니, 그 이름의 예시 줄이 처음 그대로 있을 때만 내 것으로 봐요.
   */
  function ownFromSample(st, sample) {
    var out = normalizeState(JSON.parse(JSON.stringify(st)));
    var mine = function (x) { return !/^sample-/.test(x.id); };
    var now = {}, touched = {};
    ['items', 'shopping'].forEach(function (key) { (st[key] || []).forEach(function (x) { now[x.id] = x; }); });
    ['items', 'shopping'].forEach(function (key) {
      ((sample || {})[key] || []).forEach(function (x) {
        var n = now[x.id];
        if (!n || n.name !== x.name || n.qty !== x.qty || !!n.done !== !!x.done) touched[x.name] = 1;
      });
    });
    ['items', 'shopping', 'purchases'].forEach(function (key) {
      out[key] = out[key].filter(function (x) { return mine(x) && !touched[x.name]; });
    });
    out.history = []; out.cooked = []; out.plan = null; // 예시로 먹고 짜 본 것은 내 기록이 아니에요
    out.sample = false;
    out.savedAt = 0; // 저장된 냉장고의 설정이 앞서요
    return out;
  }

  function isBlankState(st) {
    if (!st || st.sample) return true;
    // 재료가 없어도 가계부·해 먹은 요리·식단·예산이 있으면 빈 냉장고가 아니에요(비었다고 보면 덮어써서 사라져요).
    var set = st.settings || {}, has = function (list) { return !!(list && list.length); };
    return !MERGE_LISTS.some(function (key) { return has(st[key]); }) && !MERGE_NAMES.some(function (key) { return has(set[key]); }) &&
      !st.plan && !(set.budget > 0) && !((st.fridges || []).length > 1);
  }

  /**
   * 로그인한 뒤 이 기기(local)와 서버(remote) 중 무엇을 따를지 정합니다.
   * 'push' 서버로 올리기, 'pull' 서버 것 받기, 'merge' 합치기, 'none' 그대로.
   */
  function syncDecision(local, remote, firstOnDevice, base) {
    if (!remote) return isBlankState(local) ? 'none' : 'push';
    var l = Number(local.savedAt) || 0;
    var r = Number(remote.savedAt) || 0;
    // 맞춘 적이 있으면 빈 냉장고는 '일부러 다 지운 것'이에요. 그때는 아래에서 기준과 견줘요(안 그러면 지운 게 되살아나요).
    var known = base && !firstOnDevice && l && !local.sample && !remote.sample;
    if (!known && isBlankState(local)) return 'pull';
    if (!known && isBlankState(remote)) return 'push';
    if (firstOnDevice) return 'merge';
    if (l === r) return 'none';
    // 마지막으로 맞춘 때(base)와 견줘요. 양쪽 다 바뀌었거나 기준이 없으면 덮어쓰지 않고 합쳐요(기기 시계가 달라도 괜찮게 같은지만 봐요).
    if (base && r === base.at) return 'push';
    if (base && l === base.at) return 'pull';
    return 'merge';
  }

  /**
   * 저장된 글을 읽어요. 깨졌으면 하루에 한 번 남긴 사본({ day, raw })으로, 그것도 안 되면 null.
   * from: 'saved' 그대로, 'copy' 사본으로 되돌림, 'lost' 깨졌는데 사본도 없음, 'new' 처음
   */
  function readSaved(raw, copyRaw) {
    if (!raw) return { state: null, from: 'new' };
    var read = function (txt) { try { var o = JSON.parse(txt); return o && Array.isArray(o.items) ? normalizeState(o) : null; } catch (e) { return null; } };
    var st = read(raw);
    if (st) return { state: st, from: 'saved' };
    var copy = null;
    try { copy = JSON.parse(copyRaw || 'null'); } catch (e) { /* 사본도 깨짐 */ }
    st = copy && copy.raw ? read(copy.raw) : null;
    return st ? { state: st, from: 'copy', day: String(copy.day || '') } : { state: null, from: 'lost' };
  }

  /** 백업 텍스트(JSON)를 읽어 상태로 바꿉니다. 잘못된 입력이면 Error를 던집니다. */
  function parseBackup(text) {
    var obj;
    try { obj = JSON.parse(text); } catch (e) { throw new Error('JSON 형식이 아니에요. 백업 내용을 그대로 붙여 넣어 주세요.'); }
    if (!obj || !Array.isArray(obj.items)) throw new Error('냉장고지기 백업이 아니에요. items 목록이 없어요.');
    var s = normalizeState(obj);
    s.sample = false;
    return s;
  }

  /** 받침에 따라 을/를, 이/가 등을 고릅니다. josa('우유', '을', '를') → '를' */
  function josa(word, withBatchim, without) {
    // 끝의 괄호·따옴표·마침표는 건너뛰고 읽어요: '1월 22일 (금)' → '금'
    var w = String(word || '').replace(/[\s)\]'"”’.!?]+$/, '');
    var code = w.charCodeAt(w.length - 1);
    if (code >= 0xac00 && code <= 0xd7a3) {
      var jong = (code - 0xac00) % 28;
      // '으로/로'는 ㄹ받침이면 '로'(서울로)
      if (withBatchim === '으로' && jong === 8) return without;
      return jong ? withBatchim : without;
    }
    // 끝이 숫자·단위면 읽는 소리로: 10kg(킬로그램)·600g(그램)은 받침, 1L(리터)·200ml(밀리리터)·2(이)는 받침 없음
    var unitM = w.match(/(kg|g|ml|l|L|cm|mm)$/);
    if (unitM) { var hasB = /^(kg|g|cm|mm)$/i.test(unitM[1]); return withBatchim === '으로' && hasB ? withBatchim : hasB ? withBatchim : without; }
    var dM = w.match(/(\d)$/);
    if (dM) { var dj = '0136780'.indexOf(dM[1]) >= 0; if (withBatchim === '으로' && dM[1] === '1' || withBatchim === '으로' && dM[1] === '7' || withBatchim === '으로' && dM[1] === '8') return without; return dj ? withBatchim : without; }
    return withBatchim + '(' + without + ')';
  }

  /** 장보기 목록을 메신저로 보내기 좋은 글로 만듭니다. presets가 있으면 이모지를 붙입니다. */
  function shoppingText(list, date, presets, group) {
    var todo = (list || []).filter(function (s) { return s && !s.done && s.name; });
    if (!todo.length) return '';
    var lines = ['🛒 장보기 목록 · ' + formatShortDate(date)];
    var line = function (s) {
      var p = presets ? findPreset(s.name, presets) : null;
      return '- ' + (p && p.emoji ? p.emoji + ' ' : '') + s.name + (s.qty ? ' (' + amountText(s.qty) + ')' : '');
    };
    // 3개 이상이면 마트 코너 순서로 묶어 보냅니다(받는 사람도 돌기 쉽게).
    if (group && presets && todo.length >= 3) {
      groupShopping(todo, presets).forEach(function (g) {
        lines.push('', '[' + g.category + ']');
        g.items.forEach(function (s) { lines.push(line(s)); });
      });
    } else todo.forEach(function (s) { lines.push(line(s)); });
    lines.push('', '냉장고지기에서 보냄');
    return lines.join('\n');
  }

  /**
   * 장보기 칸에 적거나 붙여 넣은 글을 한 줄에 하나씩 나눠요: '계란 한 판, 두부' → 둘, '우유랑 식빵' → 둘.
   * 메모장 목록과 '목록 보내기'로 받은 글도 읽어요. '노랑 파프리카'·'딸기 우유'처럼 애매하면 나누지 않아요.
   */
  function shopLines(text, presets) {
    var more = (presets || []).more || [], out = [], seen = {};
    var known = function (n) {
      var b = normalize(shopParts(n).name || n);
      return !!b && ((presets || []).some(function (p) { return presetKeys(p).indexOf(b) >= 0; }) || !!moreFood(b, more, true));
    };
    var split = function (t) {
      var re = /([가-힣])(이랑|랑|하고)\s+|\s+(?:그리고|및)\s+|\s*[+&]\s*/g, m;
      while ((m = re.exec(t))) {
        var a = t.slice(0, m.index) + (m[1] || ''), b = t.slice(m.index + m[0].length);
        // '오이소박이랑'은 '오이소박이' + '랑'
        if (m[2] === '이랑' && !known(a) && known(a + '이')) a += '이';
        var rest = split(b);
        if (known(a) && rest.every(known)) return [a].concat(rest);
      }
      return bySpace(t) || [t];
    };
    // 띄어쓰기만으로 적은 목록: 낱말이 모두 아는 재료일 때만. '딸기 우유'·'돼지고기 앞다리살'처럼 둘뿐이면 한 가지 이름일 수 있어 그대로 두고,
    // 양을 적었거나('두부 2모 계란 10개') 셋 이상이면 나눠요.
    var AMT = /^(?:\d+(?:\.\d+)?[가-힣a-zA-Z]{0,3}|(?:한|두|세|네|반|다섯|여섯|열)(?:개|모|단|봉|봉지|팩|통|병|판|마리|캔|줄|장|망|박스|근|포기|송이)?)$/, UNIT = /^(?:개|모|단|봉|봉지|팩|통|병|판|마리|캔|줄|장|망|박스|근|포기|송이|kg|g|ml|L)$/i;
    // '햄 치즈 샌드위치'·'사과 당근 주스': 앞말이 속재료일 수 있는 만든 음식
    var MADE = /(?:밥|죽|면|국|탕|찌개|볶음|구이|찜|전|튀김|샌드위치|토스트|버거|피자|파스타|스파게티|소스|드레싱|수프|스프|스튜|카레|그라탕|샐러드|만두|빵|케이크|케익|머핀|쿠키|과자|칩|잼|주스|쥬스|스무디|라떼|음료|차|즙|식초|아이스크림|젤리)$/;
    var bySpace = function (t) {
      var ws = t.split(' '), segs = [], amounts = 0;
      if (ws.length < 3) return null;
      for (var i = 0; i < ws.length; i++) {
        var last = segs[segs.length - 1];
        if (last && (AMT.test(ws[i]) || (last.amt && UNIT.test(ws[i])))) { if (!last.amt) amounts++; last.amt = true; last.text += ' ' + ws[i]; continue; }
        if (!known(ws[i]) || (last && !last.amt && MADE.test(ws[i]))) return null;
        // '바나나 우유'처럼 붙이면 한 가지가 되는 이름은 하나로
        if (last && !last.amt && known(last.text + ws[i])) { last.text += ' ' + ws[i]; continue; }
        segs.push({ text: ws[i], amt: false });
      }
      // 마지막 것에만 양이 있으면('딸기 우유 2팩') 앞말이 꾸미는 말일 수 있어요
      if (segs.length < 2 || (segs.length === 2 && !segs[0].amt)) return null;
      return segs.map(function (x) { return x.text; });
    };
    String(text || '').split(/[\n\r,，、;]+|\s*·\s*/).forEach(function (raw) {
      var t = raw.replace(/^[^가-힣a-zA-Z0-9(]+/, '').replace(/^\d{1,2}[.)]\s+/, '').replace(/^\[[ xXvV]?\]\s*/, '').replace(/\s+/g, ' ').trim();
      if (/^\s*\[[^\]]+\]\s*$/.test(raw) || /^(?:오늘\s*)?(?:장보기|살\s*것|장볼)\s*(?:목록|리스트)?\s*:?$/.test(t) || /^냉장고지기에서 보냄$/.test(t) || /^\d{1,2}\s*[월.]\s*\d{1,2}\s*일?.{0,6}$/.test(t)) return;
      t = t.replace(/^(?:오늘\s*)?(?:장보기|살\s*것)\s*(?:목록|리스트)?\s*:\s*/, '').replace(/\s*(?:사기|사야\s*(?:해|함|돼|됨)|사\s*와|사\s*오기|구매|필요)\s*[.!~]*$/, '').trim();
      if (!t || !/[가-힣a-zA-Z]/.test(t)) return;
      split(t).forEach(function (n) {
        n = n.trim().slice(0, 40);
        var k = normalize(n);
        if (n && !seen[k]) { seen[k] = true; out.push(n); }
      });
    });
    return out.slice(0, 50);
  }

  /**
   * 주소의 #import 또는 #import=<주문목록 글>을 읽습니다. 주문목록 책갈피나 앱 링크로 열 때 씁니다.
   * 해당하지 않으면 null, 맞으면 { text }.
   */
  function parseImportHash(hash) {
    var h = String(hash || '').replace(/^#/, '');
    if (!/^import(=|$|\?)/.test(h)) return null;
    var raw = h.replace(/^import(\?text=|=)?/, '');
    var text = '';
    try { text = decodeURIComponent(raw.replace(/\+/g, '%20')); } catch (e) { text = raw; }
    return { text: text.slice(0, 20000) };
  }

  /**
   * 쇼핑몰 주문목록 웹페이지에서 누르는 책갈피(북마클릿) 주소를 만듭니다.
   * 안드로이드에서는 앱을 열고, 앱이 없거나 PC면 웹 주소(webUrl)로 엽니다.
   */
  function orderBookmarklet(webUrl, pkg) {
    // 주의: javascript: 주소 안이라 퍼센트 기호를 쓰면 안 됩니다.
    var code = "(function(){var s=String(window.getSelection&&window.getSelection()||'');" +
      // 선택한 글이 없으면 메뉴·머리말·꼬리말을 뺀 본문만 읽습니다.
      "var r=document.querySelector('main,[role=main],#contents,#content,.order-list,#orderList')||document.body;" +
      "var raw=s.length>20?s:(r&&r.innerText)||'';" +
      "var seen={},out=[location.hostname];" +
      "raw.split(/\\n/).forEach(function(l){l=l.replace(/[ \\t\\u00a0]+/g,' ').trim();" +
      "if(l.length<2||l.length>160||!/[\\uac00-\\ud7a30-9]/.test(l))return;" +
      "if(seen[l]>1&&!/[0-9]/.test(l))return;seen[l]=(seen[l]||0)+1;out.push(l);});" +
      "var t=out.join('\\n').slice(0,6000);" +
      "var e=encodeURIComponent(t);var w='" + webUrl + "#import='+e;" +
      "if(/Android/i.test(navigator.userAgent)){location.href='intent://import?text='+e+'#Intent;scheme=fridgekeeper;package=" + pkg + ";S.browser_fallback_url='+encodeURIComponent(w)+';end';}" +
      "else{window.open(w,'_blank')||(location.href=w);}})();";
    return 'javascript:' + code;
  }

  /** 웹에서 "앱으로 열기"를 누를 때 쓰는 안드로이드 intent 주소. 앱이 없으면 fallback으로 갑니다. */
  function appIntentUrl(pkg, fallback, text) {
    return 'intent://import' + (text ? '?text=' + encodeURIComponent(text) : '') +
      '#Intent;scheme=fridgekeeper;package=' + pkg + ';S.browser_fallback_url=' + encodeURIComponent(fallback) + ';end';
  }

  /**
   * 어디서 눌러도(카톡, 문자, 메모) 앱이 있으면 앱으로, 없으면 웹 가져오기 화면으로 여는 https 주소.
   * 글은 # 뒤에 붙여 서버로 보내지 않습니다.
   */
  function appLinkUrl(webUrl, text) {
    return String(webUrl).replace(/\/?$/, '/') + 'open/' + (text ? '#text=' + encodeURIComponent(text) : '');
  }

  /**
   * 쇼핑몰 주문목록으로 가는 주소. 안드로이드 웹에서 앱 전용 쇼핑몰(토스·배민)은 앱을 띄우고, 앱이 없으면 웹으로 갑니다.
   */
  function shopOpenUrl(link, androidWeb) {
    if (!link) return '';
    if (androidWeb && link.appOnly && link.pkg) {
      return 'intent:#Intent;package=' + link.pkg + ';S.browser_fallback_url=' + encodeURIComponent(link.url) + ';end';
    }
    return link.url;
  }

  var DISH_EMOJI = [
    [/비빔밥$/, '🍚'], [/(?:파스타|스파게티)$/, '🍝'], [/두부김치/, '🥘'], [/^김치수제비|^수제비/, '🍜'], [/김치$|^깍두기|^김장|소박이|동치미/, '🥬'], [/장아찌/, '🥒'], [/게장/, '🦀'], [/감바스|멘보샤|팔보채/, '🦐'], [/닭한마리|닭꼬치|^찜닭/, '🍗'], [/깐풍기|탕수육/, '🍤'], [/짜글이|샤브샤브|밀푀유|두루치기|마파두부/, '🍲'], [/^육개장/, '🍲'], [/하이라이스/, '🍛'], [/리조또|나시고렝|동$/, '🍚'], [/라자냐|알리오|까르보/, '🍝'], [/팟타이/, '🍜'], [/떡꼬치/, '🍢'], [/오코노미/, '🥞'], [/에그인헬/, '🍳'], [/스프$/, '🥣'], [/부리또|퀘사디아|타코$/, '🌮'], [/^와플/, '🧇'], [/콩자반/, '🫘'], [/^수육/, '🍖'], [/동그랑땡/, '🥞'], [/^돈가스/, '🍤'],
    // 식단 칸에 직접 적는 배달·외식 메뉴
    [/치킨|닭강정/, '🍗'], [/햄버거|버거/, '🍔'], [/짬뽕/, '🍜'], [/족발|보쌈/, '🍖'], [/삼겹살|고기\s*집|갈비/, '🥩'], [/^초밥|스시|회$/, '🍣'], [/배달|외식|회식/, '🛵'], [/^(?:여행|출장|캠핑|집에 없음)$/, '🧳'],
    // 채소 볶음은 그 채소로(🍳만 너무 많아서 작은 화면에서 돋보기처럼 보였어요).
    [/푸딩$/, '🍮'], [/^닭봉/, '🍗'], [/러스크$/, '🍞'], [/^치즈감자/, '🥔'], [/^양?배추 /, '🥬'],
    [/맛탕/, '🍠'], [/^잡채/, '🍜'], [/콘치즈/, '🌽'], [/^멸치/, '🐟'],
    [/^가지/, '🍆'], [/^버섯/, '🍄'], [/^토마토/, '🍅'], [/^청경채|^브로콜리/, '🥦'],
    [/만두|만둣/, '🥟'], [/어묵/, '🍢'], [/볶음밥|덮밥/, '🍚'], [/국$|국밥|탕$/, '🍲'], [/고등어|연어|생선|갈치|삼치|꽁치|조기/, '🐟'], [/오징어|새우|쭈꾸미|낙지/, '🦑'], [/카레/, '🍛'], [/프렌치토스트/, '🍞'],
    [/떡볶이|어묵/, '🍢'], [/만두|만둣/, '🥟'], [/피자/, '🍕'], [/스무디|요거트|라떼/, '🥤'], [/화채/, '🍉'], [/오므라이스/, '🍳'], [/나물|쌈/, '🥬'], [/생채/, '🥗'], [/김밥|주먹밥|유부초밥/, '🍙'], [/카레/, '🍛'], [/죽/, '🥣'],
    [/파스타|스파게티/, '🍝'], [/라면|국수|우동|면|냉면|쫄면/, '🍜'], [/찌개|국|탕|전골|수프|스튜/, '🍲'],
    [/볶음밥|덮밥|비빔밥|밥/, '🍚'], [/토스트|샌드위치|빵/, '🥪'], [/샐러드|무침|겉절이/, '🥗'],
    [/전|부침|파전|팬케이크/, '🥞'], [/계란|달걀|오믈렛|스크램블/, '🍳'], [/구이|스테이크|불고기|제육/, '🍖'],
    [/감자 ?튀김/, '🍟'], [/고구마/, '🍠'], [/튀김|까스/, '🍤'], [/조림|찜/, '🥘'], [/볶음/, '🍳']
  ];

  /** 요리 이름에 어울리는 그림 문자. */
  function dishEmoji(name) {
    var n = String(name || '');
    for (var i = 0; i < DISH_EMOJI.length; i++) if (DISH_EMOJI[i][0].test(n)) return DISH_EMOJI[i][1];
    return '🍽️';
  }

  return {
    LOCATIONS: LOCATIONS,
    BULK_UNITS: BULK_UNITS,
    toISODate: toISODate,
    isISODate: isISODate,
    addDays: addDays,
    addMonths: addMonths,
    daysBetween: daysBetween, fixLog: fixLog, fixCooked: fixCooked,
    weekday: weekday,
    formatDate: formatDate,
    formatShortDate: formatShortDate,
    monthKey: monthKey,
    shiftMonth: shiftMonth,
    formatMonth: formatMonth,
    daysLeft: daysLeft,
    leftOver: leftOver,
    freshness: freshness,
    dday: dday,
    leftText: leftText,
    daysText: daysText,
    keepText: keepText,
    nearDate: nearDate,
    normalize: normalize,
    canonical: canonical,
    itemMatches: itemMatches,
    findPreset: findPreset,
    matchProduct: matchProduct,
    presetShelfDays: presetShelfDays,
    detectSource: detectSource,
    parseDateIn: parseDateIn,
    parseQuantity: parseQuantity,
    cleanTitle: cleanTitle,
    parsePurchaseText: parsePurchaseText,
    parseReceiptText: parseReceiptText,
    parseAnyText: parseAnyText,
    spendingBy: spendingBy,
    monthGrid: monthGrid,
    expiredFor: expiredFor,
    partSteps: partSteps,
    checkStep: checkStep,
    missingSay: missingSay,
    prepDone: function (made) { return { '삶은': '삶았어', '찐': '쪘어', '데친': '데쳤어', '구운': '구웠어', '볶은': '볶았어' }[String(made).split(' ')[0]] || '했어'; },
    weeksShown: weeksShown,
    lackShort: lackShort,
    eatPace: eatPace,
    trimMonths: trimMonths,
    stockShopping: stockShopping,
    isDishKind: isDishKind,
    findDishes: findDishes,
    dishByName: dishByName, menuFood: menuFood, oftenWasted: oftenWasted, atHome: atHome, buyTimes: buyTimes, lineCost: lineCost, repriceItems: repriceItems, repriceRow: repriceRow,
    recipeNick: recipeNick,
    airyEmoji: airyEmoji, emojiGap: emojiGap,
    budgetStatus: budgetStatus,
    vsLastMonth: vsLastMonth,
    rescuedSavings: rescuedSavings,
    badges: badges,
    nextBadge: nextBadge,
    parseWon: parseWon,
    scaleStepText: scaleStepText,
    parseSpokenDate: parseSpokenDate,
    parseVoiceCommand: function (text, ctx) { return askAll(hearFood(text, ctx), text, ctx); },
    voiceLearnKey: voiceLearnKey,
    splitVoice: splitVoice, voiceFix: voiceFix,
    bareFood: bareFood,
    normalizeVoice: normalizeVoice,
    mentionedNames: mentionedNames,
    priceGuess: priceGuess, paidFor: paidFor, lastPaid: lastPaid, teachPicks: teachPicks, comparePrice: comparePrice, spendFood: spendFood,
    broadKey: broadKey,
    broadPicks: broadPicks,
    recipeTastes: recipeTastes,
    missingCost: missingCost,
    bestBuys: bestBuys,
    spendingByCategory: spendingByCategory,
    ledgerCsv: ledgerCsv,
    weekStart: weekStart,
    spokenToList: spokenToList,
    findExpiryDate: findExpiryDate,
    textMatches: textMatches,
    chosung: chosung,
    groupShopping: groupShopping,
    spokenQty: spokenQty,
    addedText: addedText,
    checkOrder: checkOrder,
    checkDue: checkDue,
    longExpiry: longExpiry,
    moreFood: moreFood,
    ownFood: ownFood, cutFood: cutFood, countUnit: countUnit,
    oddLines: oddLines,
    goodsLines: goodsLines,
    inGroup: inGroup,
    saidPlace: saidPlace,
    thawable: thawable,
    saidUntil: saidUntil,
    sameLots: sameLots,
    joinTrail: joinTrail,
    carryUndo: carryUndo,
    mergeEdit: mergeEdit,
    familyNews: familyNews,
    stableHash: stableHash,
    productFood: productFood,
    isGoods: isGoods,
    fitAmount: fitAmount, halfAmount: halfAmount,
    slotKey: slotKey, awaySpan: awaySpan,
    endsWhileAway: endsWhileAway,
    planPut: planPut, planExchange: planExchange, planShift: planShift, sortPlanDays: sortPlanDays,
    normalizeMeals: normalizeMeals,
    MEAL_LABEL: MEAL_LABEL,
    mealAsked: mealAsked,
    forMeal: forMeal,
    passedMeals: passedMeals,
    recipeFromForm: recipeFromForm,
    isRecipePhoto: isRecipePhoto,
    normalizeSets: normalizeSets,
    isBarcode: isBarcode,
    normalizeBarcodes: normalizeBarcodes,
    offTitle: offTitle,
    setAutoName: setAutoName,
    recipeAvoided: recipeAvoided,
    filterAvoided: filterAvoided,
    findCuts: findCuts,
    looksLikePhoto: looksLikePhoto,
    isReceiptText: isReceiptText,
    detectStore: detectStore,
    cleanOcrText: cleanOcrText,
    fuzzyPresetMatch: fuzzyPresetMatch,
    buildImportCandidates: buildImportCandidates,
    shopParts: shopParts,
    normalizeRecipe: normalizeRecipe,
    searchPresets: searchPresets,
    filterItems: filterItems,
    sortItems: sortItems,
    summarize: summarize,
    isBulkUnit: isBulkUnit, isBigPack: isBigPack, cookedUse: cookedUse,
    applyUse: applyUse,
    cookNeed: cookNeed,
    dishAmount: dishAmount, shopAmount: shopAmount, amountText: amountText,
    lowAlertHit: lowAlertHit,
    lowStockList: lowStockList,
    formatQty: formatQty,
    matchRecipes: matchRecipes,
    rankForDay: rankForDay,
    planMeals: planMeals,
    unusedUrgentItems: unusedUrgentItems,
    simulatePlan: simulatePlan,
    fillByShopping: fillByShopping,
    planShopping: planShopping,
    stepAmount: stepAmount,
    reminderPlan: reminderPlan,
    monthlyStats: monthlyStats,
    yearReview: yearReview,
    festiveYear: festiveYear,
    festiveNext: festiveNext,
    festiveOn: festiveOn, swapLot: swapLot,
    festivePlan: festivePlan,
    shoppingSuggestions: shoppingSuggestions,
    shoppingText: shoppingText,
    shopLines: shopLines,
    dishEmoji: dishEmoji,
    cookedLine: cookedLine,
    stepSay: stepSay,
    pastDate: pastDate,
    foodPreset: foodPreset,
    itemPreset: itemPreset,
    cutDays: cutDays,
    fabSpot: fabSpot,
    dishAlike: dishAlike,
    pickVaried: pickVaried,
    lacksMain: lacksMain,
    oftenBuys: oftenBuys,
    wrongDates: wrongDates,
    keepSaid: keepSaid,
    soldDish: soldDish,
    wrongNames: wrongNames,
    nameHint: nameHint,
    plainLines: plainLines,
    keepAnswer: keepAnswer,
    gluedDish: gluedDish,
    LEFTOVER: LEFTOVER,
    parseImportHash: parseImportHash,
    orderBookmarklet: orderBookmarklet,
    appIntentUrl: appIntentUrl,
    appLinkUrl: appLinkUrl,
    shopOpenUrl: shopOpenUrl,
    mergeStates: mergeStates,
    autoNickname: autoNickname,
    autoFridgeName: autoFridgeName,
    readSaved: readSaved, hangulDates: hangulDates, voiceMonth: voiceMonth, syncDecision: syncDecision, ownFromSample: ownFromSample, isBlankState: isBlankState, syncBase: syncBase,
    uid: uid,
    validateItem: validateItem,
    normalizeItem: normalizeItem,
    normalizeState: normalizeState,
    parseBackup: parseBackup,
    openedDays: openedDays, preferSide: preferSide,
    splitOpened: splitOpened, openedCount: openedCount,
    josa: josa
  };
});
