/* 순회 방문 신청 - 화면 동작 */
(function () {
  'use strict';

  var API_URL = (window.APP_CONFIG && window.APP_CONFIG.API_URL) || '';
  var TOKEN_KEY = 'co_visit_token';
  var ITEM_ORDER = ['오전봉사', '점심식사', '오후봉사', '저녁식사'];
  var ITEM_NAME = { '오전봉사': '오전 봉사', '점심식사': '점심 식사', '오후봉사': '오후 봉사', '저녁식사': '저녁 식사' };

  var state = {
    token: '',
    data: null,      // 서버에서 받은 자료
    pending: {},     // 서버 응답을 기다리는 칸
    loadedAt: 0,
    tab: 'board'     // board(확정 현황) / apply(신청하기) / admin(확정 관리)
  };

  function $(id) { return document.getElementById(id); }

  /* ---------- 저장소 (막혀 있어도 화면은 동작해야 함) ---------- */

  function loadToken() {
    try { return window.localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; }
  }
  function saveToken(token) {
    try {
      if (token) window.localStorage.setItem(TOKEN_KEY, token);
      else window.localStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* 저장이 안 되면 다음에 다시 로그인하면 됩니다 */ }
  }

  /* ---------- 서버 요청 ---------- */

  function api(action, payload) {
    var body = { action: action };
    var key;
    for (key in payload) {
      if (Object.prototype.hasOwnProperty.call(payload, key)) body[key] = payload[key];
    }
    if (state.token && action !== 'login') body.token = state.token;

    var controller = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, 30000);

    // 사전 요청(preflight)을 피하려고 text/plain으로 보냅니다.
    return fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      return res.json();
    }).then(function (json) {
      clearTimeout(timer);
      if (!json || !json.ok) {
        var err = new Error((json && json.message) || '문제가 생겼습니다. 잠시 후 다시 시도해 주세요.');
        err.code = (json && json.code) || 'ERROR';
        throw err;
      }
      return json;
    }, function () {
      clearTimeout(timer);
      var err = new Error('연결이 잘 되지 않습니다. 인터넷을 확인하신 뒤 다시 시도해 주세요.');
      err.code = 'NETWORK';
      throw err;
    });
  }

  /* ---------- 공통 화면 요소 ---------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function showView(name) {
    $('kakaoView').hidden = name !== 'kakao';
    $('loginView').hidden = name !== 'login';
    $('mainView').hidden = name !== 'main';
  }

  function showLoading(text) {
    $('loadingText').textContent = text || '불러오는 중입니다';
    $('loading').hidden = false;
  }
  function hideLoading() { $('loading').hidden = true; }

  var toastTimer = null;
  function toast(message) {
    var box = $('toast');
    box.textContent = message;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.hidden = true; }, 4500);
  }

  /* ---------- 로그인 ---------- */

  function showLogin(message) {
    state.token = '';
    state.data = null;
    state.tab = 'board';
    if (window.CoOps) window.CoOps.reset();
    saveToken('');
    closeSheet();
    showView('login');
    var err = $('loginError');
    err.hidden = !message;
    err.textContent = message || '';
  }

  function onLoginSubmit(ev) {
    ev.preventDefault();
    var name = $('nameInput').value.replace(/\s+/g, '');
    var phone = $('phoneInput').value.replace(/\D/g, '');
    var err = $('loginError');

    if (!API_URL) {
      err.textContent = '아직 준비 중입니다. 잠시 후 다시 접속해 주세요.';
      err.hidden = false;
      return;
    }
    if (!name) { err.textContent = '이름을 입력해 주세요.'; err.hidden = false; $('nameInput').focus(); return; }
    if (phone.length < 10) {
      err.textContent = '휴대폰 번호를 끝까지 입력해 주세요.';
      err.hidden = false;
      $('phoneInput').focus();
      return;
    }
    err.hidden = true;
    document.activeElement && document.activeElement.blur();

    showLoading('확인하는 중입니다');
    api('login', { name: name, phone: phone }).then(function (res) {
      state.token = res.token;
      state.tab = 'board';
      saveToken(res.token);
      $('phoneInput').value = '';
      return loadData(true);
    }).catch(function (e) {
      hideLoading();
      err.textContent = e.message;
      err.hidden = false;
    });
  }

  function logout() {
    showLogin('');
  }

  /* ---------- 자료 불러오기 ---------- */

  function setData(res) {
    state.data = res;
    state.loadedAt = Date.now();
    // 예전 서버와도 동작하도록 빠진 값은 빈 값으로 채웁니다.
    (res.slots || []).forEach(function (s) {
      if (!s.confirmed) s.confirmed = [];
    });
  }

  function loadData(withOverlay) {
    if (withOverlay) showLoading('불러오는 중입니다');
    return api('getData', {}).then(function (res) {
      setData(res);
      hideLoading();
      showView('main');
      render();
    }).catch(function (e) {
      hideLoading();
      if (e.code === 'AUTH') {
        showLogin(state.data ? e.message : '');
        return;
      }
      if (state.data) {
        toast(e.message);
      } else {
        showView('main');
        renderError(e.message);
      }
    });
  }

  function renderError(message) {
    $('userName').textContent = '';
    $('myCount').textContent = '';
    $('deadline').textContent = '';
    $('tabs').hidden = true;
    $('boardView').hidden = true;
    $('applyView').hidden = true;
    $('adminView').hidden = true;
    $('opsView').hidden = true;
    var notice = $('notice');
    notice.hidden = false;
    notice.textContent = message + ' 위의 "새로 고침"을 눌러 주세요.';
  }

  /* ---------- 공통 도구 ---------- */

  function isReadOnly() {
    return !!(state.data && (state.data.closed || state.data.published));
  }
  function isService(slot) { return slot.item.indexOf('봉사') >= 0; }
  function isDinner(slot) { return slot.item.indexOf('식사') >= 0; }

  function dateText(slot) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(slot.date);
    var base = m ? Number(m[2]) + '월 ' + Number(m[3]) + '일' : slot.date;
    return base + (slot.dow ? ' (' + slot.dow + ')' : '');
  }
  function itemText(slot) { return ITEM_NAME[slot.item] || slot.item; }
  /** '2026-12-30' → '30일(수)' */
  function shortDay(slot) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(slot.date);
    return (m ? Number(m[3]) + '일' : slot.date) + (slot.dow ? '(' + slot.dow + ')' : '');
  }
  // A, B는 "A팀"으로, 그 밖의 값(함께할 사람 이름 등)은 그대로 보여 줍니다.
  function teamText(slot) {
    if (!slot.team || slot.team === '공통') return '';
    return /^[A-Za-z]$/.test(slot.team) ? slot.team + '팀' : slot.team;
  }
  function slotTitle(slot) {
    return dateText(slot) + ' ' + itemText(slot) + (teamText(slot) ? ' ' + teamText(slot) : '');
  }
  /** '13:45' → '오후 1:45', '9:45' → '오전 9:45'. 시각이 아니면 그대로 둡니다. */
  function timeText(time) {
    var m = /^\s*(\d{1,2}):(\d{2})(.*)$/.exec(time || '');
    if (!m) return time || '';
    var h = Number(m[1]);
    if (h > 23) return time;
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return (h < 12 ? '오전 ' : '오후 ') + h12 + ':' + m[2] + m[3];
  }

  function slotSub(slot) {
    var parts = [];
    if (slot.time) parts.push(timeText(slot.time));
    if (slot.place) parts.push(slot.place);
    return parts.join(' · ');
  }

  function mealText(meal) {
    if (meal === '집') return '집에서';
    if (meal === '외식') return '외식';
    return '';
  }

  function digits(phone) { return String(phone || '').replace(/\D/g, ''); }

  /**
   * 일정을 날짜 → 항목 → 시간 순서로 묶습니다.
   * 서버가 보낸 순서(시간, 일정 탭 순서)를 그대로 지킵니다.
   */
  function groupSlots(slots) {
    var byDate = {}, dateKeys = [];
    slots.forEach(function (slot) {
      if (!byDate[slot.date]) { byDate[slot.date] = []; dateKeys.push(slot.date); }
      byDate[slot.date].push(slot);
    });
    dateKeys.sort();
    return dateKeys.map(function (date) {
      var list = byDate[date];
      var items = [];
      list.forEach(function (slot) { if (items.indexOf(slot.item) < 0) items.push(slot.item); });
      items.sort(function (a, b) {
        var ia = ITEM_ORDER.indexOf(a), ib = ITEM_ORDER.indexOf(b);
        return (ia < 0 ? 9 : ia) - (ib < 0 ? 9 : ib);
      });
      return {
        label: dateText(list[0]),
        items: items.map(function (item) {
          var times = [], byTime = {};
          list.filter(function (s) { return s.item === item; }).forEach(function (s) {
            if (!byTime[s.time]) { byTime[s.time] = []; times.push(s.time); }
            byTime[s.time].push(s);
          });
          return {
            item: item,
            times: times.map(function (t) { return { time: t, slots: byTime[t] }; })
          };
        })
      };
    });
  }

  /**
   * 날짜 카드 → 항목 → (시간 제목) 순서로 화면 뼈대를 그리고,
   * 칸 하나하나는 drawGroup(group, showTime)이 그립니다.
   */
  function drawDays(container, slots, drawGroup, merged) {
    container.textContent = '';
    if (!slots.length) {
      container.appendChild(el('p', 'empty', '아직 일정이 올라오지 않았습니다.'));
      return;
    }
    groupSlots(slots).forEach(function (day, dayIndex) {
      // 날짜마다 다른 색으로 구분합니다. (6가지 색을 차례로 씁니다)
      var card = el('section', 'day day-c' + (dayIndex % 6));
      card.appendChild(el('h2', 'day-title', day.label));
      day.items.forEach(function (it) {
        var block = el('div', 'item');
        if (merged) {
          // 항목·날짜·시간·장소를 묶음 제목 한 줄로 합칩니다. (예: 30일(수) 오전 봉사 · 9:45 · 전시대)
          it.times.forEach(function (t) {
            block.appendChild(drawGroup(t.slots, false, { item: it.item }));
          });
        } else {
          block.appendChild(el('h3', 'item-title', ITEM_NAME[it.item] || it.item));
          var showTime = it.times.length > 1;
          it.times.forEach(function (t) {
            if (showTime && t.time) block.appendChild(el('div', 'time-title', timeText(t.time)));
            block.appendChild(drawGroup(t.slots, showTime));
          });
        }
        card.appendChild(block);
      });
      container.appendChild(card);
    });
  }

  /* ---------- 화면 전체 ---------- */

  function availableTabs() {
    var d = state.data;
    if (!d) return [];
    // 서버 스크립트가 아직 예전 버전이면(권한 정보가 없음) 예전처럼 신청 화면만 보여 줍니다.
    if (!('role' in d)) return ['apply'];
    if (d.isVisitor) return ['board'];
    var tabs = ['board', 'apply'];
    if (d.isAdmin) tabs.push('admin');
    // 운영 탭은 새 서버(Cloudflare)에서만 보입니다. 구글 서버에는 ops 표시가 없습니다.
    if (d.isAdmin && d.ops && window.CoOps) tabs.push('ops');
    return tabs;
  }

  function render() {
    var data = state.data;
    if (!data) return;
    $('notice').hidden = true;

    var tabs = availableTabs();
    if (tabs.indexOf(state.tab) < 0) state.tab = tabs[0];

    renderTop(data);

    var nav = $('tabs');
    nav.hidden = tabs.length < 2;
    Array.prototype.forEach.call(nav.querySelectorAll('.tab'), function (b) {
      var name = b.getAttribute('data-tab');
      b.hidden = tabs.indexOf(name) < 0;
      b.setAttribute('aria-selected', String(name === state.tab));
    });

    $('boardView').hidden = state.tab !== 'board';
    $('applyView').hidden = state.tab !== 'apply';
    $('adminView').hidden = state.tab !== 'admin';
    $('opsView').hidden = state.tab !== 'ops';

    if (state.tab === 'board') renderBoard(data);
    if (state.tab === 'apply') renderApply(data);
    if (state.tab === 'admin') renderAdmin(data);
    if (state.tab === 'ops') window.CoOps.show($('ops'));
  }

  function renderTop(data) {
    var mineCount = 0, id;
    for (id in data.mine) {
      if (Object.prototype.hasOwnProperty.call(data.mine, id)) mineCount++;
    }
    $('userName').textContent = data.name + ' 님' + (data.isAdmin ? ' · 관리자' : '');
    // "내 신청 ○건"과 마감일은 신청하기 탭에서만 보여 줍니다. 다른 탭에서는 상단 띠를 낮게 합니다.
    var compact = state.tab !== 'apply';
    document.querySelector('.topbar').classList.toggle('is-compact', compact);
    $('myCount').textContent = compact ? '' : '내 신청 ' + mineCount + '건';
    var dl = $('deadline');
    if (compact) dl.textContent = '';
    else if (data.closed) dl.textContent = '신청이 마감되었습니다';
    else if (data.deadlineText) dl.textContent = '신청 마감: ' + data.deadlineText;
    else dl.textContent = '';
    dl.className = 'topbar-deadline' + (data.closed ? ' is-closed' : '');
  }

  function switchTab(name) {
    if (availableTabs().indexOf(name) < 0 || name === state.tab) return;
    state.tab = name;
    render();
    window.scrollTo(0, 0);
  }

  /** 확정 현황의 빈자리에서 바로 신청할 수 있는 칸인지 */
  function canApplyFromBoard(slot) {
    var d = state.data;
    // 이미 신청했거나 확정된 칸은 다시 신청할 필요가 없으므로 제외합니다.
    return !!(d && ('role' in d) && !d.isVisitor && !isReadOnly() && slot.open &&
      !d.mine[slot.id] && availableTabs().indexOf('apply') >= 0);
  }

  /** 빈자리를 눌렀을 때: 신청하기 탭의 그 칸으로 가서 신청 창을 엽니다. */
  function goToApply(slotId) {
    var slot = findSlot(slotId);
    if (!slot || !canApplyFromBoard(slot)) return;
    switchTab('apply');
    var btn = null;
    Array.prototype.forEach.call($('days').querySelectorAll('.slot'), function (b) {
      if (b.getAttribute('data-id') === slotId) btn = b;
    });
    if (btn) {
      btn.scrollIntoView({ block: 'center' });
      btn.classList.add('is-flash');
      setTimeout(function () { btn.classList.remove('is-flash'); }, 2500);
    }
    // 아직 신청하지 않은 칸이면 신청 창을 바로 엽니다. (창에서 "신청하기"를 눌러야 신청됩니다)
    if (!state.data.mine[slotId] && !state.pending[slotId]) openSheet(slot);
  }

  /* ---------- 확정 현황 ---------- */

  function renderBoard(data) {
    var lead = '확정된 분의 이름이 바로 보입니다. 이름을 누르면 전화하거나 문자를 보낼 수 있습니다.';
    if (!data.isVisitor && !isReadOnly()) lead += ' "＋ 빈자리"를 누르면 그 칸에 바로 신청할 수 있습니다.';
    $('boardLead').textContent = lead;
    drawDays($('board'), data.slots, function (group, showTime, heading) {
      return drawGroupBox(group, showTime, renderBoardSlot, true, heading);
    }, true);
  }

  /** 팀 이름(순회 감독자) → 몇 번째 부부인지 */
  function coupleIndex() {
    var map = {};
    ((state.data && state.data.couples) || []).forEach(function (pair, i) {
      pair.forEach(function (n) { map[n] = i; });
    });
    return map;
  }

  /** 부부 카드: 남편 칸, 아내 칸을 한 카드 안에 위아래로 놓습니다. */
  function coupleCard(index, pair, rows) {
    var mine = rows.some(function (r) { return r.className.indexOf('is-mine') >= 0; });
    var card = el('div', 'couple couple-c' + (index % 2) + (mine ? ' is-mine' : ''));
    card.setAttribute('aria-label', pair.join(' · ') + ' 부부');
    rows.forEach(function (r) {
      r.className += ' in-couple';
      card.appendChild(r);
    });
    return card;
  }

  /**
   * 같은 시간대 칸들을 묶어 그립니다.
   * 시간·장소·인도자가 모두 같으면 묶음 위에 한 번만 쓰고, 칸 제목은 이름과 인원만 남깁니다.
   */
  function drawGroupBox(group, showTime, drawSlot, byCouple, heading) {
    var wrap = el('div', 'bslots');
    var place = group[0].place;
    var samePlace = group.every(function (s) { return s.place === place; });
    var parts = [];
    var shared;
    if (heading) {
      // 예: "30일(수) 오전 봉사 · 9:45 · 전시대 (왕국회관) · 인도 김종원"
      var itemName = ITEM_NAME[heading.item] || heading.item;
      parts.push(shortDay(group[0]) + ' ' + itemName);
      var t = timeText(group[0].time);
      var ampm = /^(오전|오후) /.exec(t);
      if (ampm && itemName.indexOf(ampm[1]) === 0) t = t.substring(ampm[0].length);
      if (t) parts.push(t);
      if (samePlace && place) parts.push(place);
      wrap.appendChild(el('div', 'group-head is-merged', parts.join(' · ')));
      shared = true;
    } else {
      if (!showTime && group[0].time) parts.push(timeText(group[0].time));
      if (samePlace && place) parts.push(place);
      if (parts.length && (group.length > 1 || teamText(group[0]))) {
        wrap.appendChild(el('div', 'group-head', parts.join(' · ')));
      }
      shared = parts.length > 0 && (group.length > 1 || teamText(group[0]));
    }
    var couples = (state.data && state.data.couples) || [];
    var idx = byCouple ? coupleIndex() : {};
    var cards = {};
    group.forEach(function (slot) {
      var box = drawSlot(slot, showTime || shared, shared && samePlace);
      var ci = idx[slot.team];
      if (ci === undefined) { wrap.appendChild(box); return; }
      // 같은 부부의 칸은 처음 나온 자리에 카드 하나로 모읍니다. (남편 → 아내 순서)
      if (!cards[ci]) {
        cards[ci] = { rows: [], holder: el('div', '') };
        wrap.appendChild(cards[ci].holder);
      }
      cards[ci].rows.push({ order: couples[ci].indexOf(slot.team), box: box });
    });
    Object.keys(cards).forEach(function (ci) {
      var c = cards[ci];
      c.rows.sort(function (a, b) { return a.order - b.order; });
      var card = coupleCard(Number(ci), couples[ci], c.rows.map(function (r) { return r.box; }));
      wrap.replaceChild(card, c.holder);
    });
    return wrap;
  }

  function slotHead(slot, hideTime, countText, full, hidePlace) {
    var head = el('div', 'bslot-head');
    if (teamText(slot)) head.appendChild(el('span', 'slot-team', teamText(slot)));
    var sub = hidePlace ? '' : (hideTime ? slot.place : slotSub(slot));
    if (sub) head.appendChild(el('span', 'bslot-info', sub));
    if (countText) head.appendChild(el('span', 'bslot-count' + (full ? ' is-full' : ''), countText));
    return head;
  }

  function countText(slot, n) {
    return slot.need > 0 ? '확정 ' + n + '/' + slot.need + '명' : '확정 ' + n + '명';
  }

  function callButton(name, phone) {
    var b = el('button', 'call-btn', '📞');
    b.type = 'button';
    b.setAttribute('aria-label', name + ' 님께 전화 또는 문자');
    b.setAttribute('data-call', '1');
    b.setAttribute('data-name', name);
    b.setAttribute('data-phone', phone);
    return b;
  }

  function personTags(slot, p) {
    var tags = [];
    if (p.helper) tags.push('보조');
    if (isService(slot) && p.car) tags.push('차량');
    if (isDinner(slot) && mealText(p.meal)) tags.push(mealText(p.meal));
    return tags;
  }

  function renderBoardSlot(slot, hideTime, hidePlace) {
    var data = state.data;
    var me = data.name;
    var confirmed = slot.confirmed || [];
    var mineHere = confirmed.some(function (p) { return p.name === me; }) || (data.isVisitor && slot.team === me);

    var box = el('div', 'bslot' + (mineHere ? ' is-mine' : ''));
    var isFull = slot.need > 0 && confirmed.length >= slot.need;
    // 식사처럼 감독자 이름이 없는 칸은 제목 줄 없이 인원을 이름 옆에 붙입니다.
    var compact = !teamText(slot) && (hidePlace || !slotSub(slot));
    // 확정 인원 숫자는 빼고(이름과 빈자리로 알 수 있음), 감독자 이름을 이름 줄 왼쪽에 고정 폭으로 둡니다.
    var inlineTeam = teamText(slot) && hidePlace;
    if (!compact && !inlineTeam) box.appendChild(slotHead(slot, hideTime, '', isFull, hidePlace));

    var empty = Math.max(0, (slot.need || 0) - confirmed.length);
    if (!confirmed.length && !empty) {
      box.appendChild(el('p', 'people-empty', '아직 확정된 분이 없습니다.'));
      return box;
    }

    // 이름을 한 줄에 가로로 이어서 보여 줍니다. 이름을 누르면 전화·문자 창이 열립니다.
    // 남은 자리는 점선 동그라미 "빈자리"로 채웁니다. (보조는 언제나 맨 끝)
    var chips = el('div', 'pchips');
    var memos = [];
    var emptyDrawn = false;
    function drawEmpty() {
      if (emptyDrawn) return;
      emptyDrawn = true;
      var tappable = canApplyFromBoard(slot);
      for (var k = 0; k < empty; k++) {
        var e = el(tappable ? 'button' : 'span', 'pchip is-empty' + (tappable ? ' is-tap' : ''), tappable ? '＋ 빈자리' : '빈자리');
        if (tappable) {
          e.type = 'button';
          e.setAttribute('data-apply', slot.id);
          e.setAttribute('aria-label', '이 칸에 신청하기');
        }
        chips.appendChild(e);
      }
    }
    confirmed.forEach(function (p) {
      if (p.helper) drawEmpty();
      var cls = 'pchip' + (p.name === me ? ' is-me' : '') + (p.helper ? ' is-helper' : '');
      var chip = el(p.phone ? 'button' : 'span', cls);
      if (p.phone) {
        chip.type = 'button';
        chip.setAttribute('data-call', '1');
        chip.setAttribute('data-name', p.name);
        chip.setAttribute('data-phone', p.phone);
        chip.setAttribute('aria-label', p.name + ' 님께 전화 또는 문자');
      }
      if (p.helper) chip.appendChild(el('span', 'pchip-label', '보조'));
      chip.appendChild(el('span', 'pchip-name', p.name));
      personTags(slot, p).forEach(function (t) {
        if (t !== '보조') chip.appendChild(el('span', 'pchip-tag', t));
      });
      chips.appendChild(chip);
      if (p.memo && p.memo !== '관리자가 추가') memos.push(p.name + ': ' + p.memo);
    });
    drawEmpty();
    if (inlineTeam) {
      var row = el('div', 'brow');
      row.appendChild(el('div', 'brow-label', teamText(slot)));
      row.appendChild(chips);
      box.appendChild(row);
    } else {
      box.appendChild(chips);
    }
    memos.forEach(function (m) { box.appendChild(el('p', 'pchip-memo', '메모 · ' + m)); });
    return box;
  }

  /* ---------- 확정 관리 (관리자) ---------- */

  function renderAdmin(data) {
    drawDays($('admin'), data.slots, function (group, showTime, heading) {
      return drawGroupBox(group, showTime, renderAdminSlot, false, heading);
    }, true);
  }

  function renderAdminSlot(slot, hideTime, hidePlace) {
    var applicants = slot.applicants || [];
    var assigned = applicants.filter(function (a) { return a.status === '배정'; }).length;
    var full = slot.need > 0 && assigned >= slot.need;

    var box = el('div', 'bslot');
    box.appendChild(slotHead(slot, hideTime, countText(slot, assigned), full, hidePlace));

    if (!applicants.length) {
      box.appendChild(el('p', 'people-empty', '신청하신 분이 없습니다.'));
      box.appendChild(addButton(slot, full));
      return box;
    }

    var ul = el('ul', 'applicants');
    applicants.forEach(function (a) {
      var on = a.status === '배정';
      var li = el('li', 'applicant' + (on ? ' is-on' : ''));

      var main = el('div', 'ap-main');
      main.appendChild(el('span', 'person-name', a.name));
      if (a.gender) main.appendChild(el('span', 'ap-gender', a.gender));
      personTags(slot, a).forEach(function (t) { main.appendChild(el('span', 'tag' + (t === '보조' ? ' tag-helper' : ''), t)); });
      li.appendChild(main);

      var subParts = ['확정 ' + a.assigned + '회', '신청 ' + a.applied + '칸'];
      if (a.status === '대기') subParts.push('대기');
      if (a.memo === '관리자가 추가') subParts.push('직접 추가');
      li.appendChild(el('div', 'ap-sub', subParts.join(' · ')));
      if (a.memo && a.memo !== '관리자가 추가') li.appendChild(el('div', 'person-memo', '메모: ' + a.memo));

      var side = el('div', 'ap-side');
      var btn = el('button', 'assign-btn');
      btn.type = 'button';
      if (on) {
        btn.className += ' is-on';
        btn.textContent = '✓ 확정됨';
      } else if (full) {
        btn.className += ' is-full';
        btn.textContent = '인원 참';
        btn.disabled = true;
      } else {
        btn.textContent = '확정하기';
      }
      btn.setAttribute('data-assign', '1');
      btn.setAttribute('data-slot', slot.id);
      btn.setAttribute('data-name', a.name);
      btn.setAttribute('data-on', on ? '0' : '1');
      side.appendChild(btn);
      if (a.phone) side.appendChild(callButton(a.name, a.phone));
      li.appendChild(side);

      ul.appendChild(li);
    });
    box.appendChild(ul);
    box.appendChild(addButton(slot, full));
    return box;
  }

  /** "신청하지 않은 분 추가" 버튼 (구두로 요청한 분 등) */
  function addButton(slot, full) {
    var b = el('button', 'add-btn', full ? '필요 인원이 모두 찼습니다' : '＋ 신청하지 않은 분 추가');
    b.type = 'button';
    if (full) b.disabled = true;
    b.setAttribute('data-add', slot.id);
    return b;
  }

  /** 명단에서 사람을 골라 바로 확정하는 창 */
  function openAddPanel(slot) {
    var data = state.data;
    var taken = {};
    (slot.applicants || []).forEach(function (a) { taken[a.name] = true; });
    var people = (data.people || []).filter(function (p) { return !taken[p.name]; });
    var picked = { name: '', car: false, meal: '외식' };

    sheetState = { add: slot.id };
    openPanel('신청하지 않은 분 추가', slotTitle(slot) + (slot.time ? ' · ' + timeText(slot.time) : ''));
    var body = $('sheetBody');

    var searchWrap = el('label', 'field');
    searchWrap.appendChild(el('span', 'field-label', '이름 찾기'));
    var search = document.createElement('input');
    search.type = 'search';
    search.placeholder = '이름 일부를 입력하세요';
    searchWrap.appendChild(search);
    body.appendChild(searchWrap);

    var list = el('div', 'pick-list');
    var buttons = [];
    if (!people.length) list.appendChild(el('p', 'people-empty', '추가할 수 있는 분이 없습니다.'));
    people.forEach(function (p) {
      var b = el('button', 'pick-btn');
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.appendChild(el('span', 'pick-name', p.name));
      if (p.gender) b.appendChild(el('span', 'ap-gender', p.gender));
      b.addEventListener('click', function () {
        buttons.forEach(function (x) { x.btn.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', 'true');
        picked.name = p.name;
        confirmBtn.disabled = false;
        confirmBtn.textContent = p.name + ' 님 확정하기';
      });
      buttons.push({ btn: b, key: p.name.replace(/\s+/g, '') });
      list.appendChild(b);
    });
    body.appendChild(list);

    search.addEventListener('input', function () {
      var q = search.value.replace(/\s+/g, '');
      buttons.forEach(function (x) { x.btn.hidden = q !== '' && x.key.indexOf(q) < 0; });
    });

    if (isService(slot)) {
      body.appendChild(choiceGroup('차량을 제공하시나요?',
        [{ text: '예', value: true }, { text: '아니요', value: false }],
        picked.car, function (v) { picked.car = v; }));
    }
    if (isDinner(slot)) {
      body.appendChild(choiceGroup('식사는 어디에서 하시나요?',
        [{ text: '외식', value: '외식' }, { text: '집에서', value: '집' }],
        picked.meal, function (v) { picked.meal = v; }));
    }

    var confirmBtn = addAction('이름을 먼저 골라 주세요', 'btn-primary', function () {
      if (!picked.name) return;
      closeSheet();
      doAssign(slot.id, picked.name, true, { car: picked.car, meal: picked.meal });
    });
    confirmBtn.disabled = true;
    addAction('닫기', 'btn-plain', closeSheet);
  }

  function doAssign(slotId, name, on, extra) {
    showLoading(on ? '확정하는 중입니다' : '확정을 푸는 중입니다');
    api('setAssign', { slotId: slotId, name: name, on: on, extra: extra || {} }).then(function (res) {
      setData(res);
      hideLoading();
      render();
      toast(on ? name + ' 님을 확정했습니다.' : name + ' 님의 확정을 풀었습니다.');
    }).catch(function (e) {
      hideLoading();
      if (e.code === 'AUTH') { showLogin(e.message); return; }
      toast(e.message);
      loadData(false);
    });
  }

  /* ---------- 신청하기 ---------- */

  function stateInfo(slot, mine) {
    if (mine) {
      if (mine.status === '배정') return { cls: 'is-assigned', mark: '★', text: '확정됨' };
      if (mine.status === '대기') return { cls: 'is-wait', mark: '…', text: '대기' };
      return { cls: 'is-applied', mark: '✓', text: '신청됨' };
    }
    if (isReadOnly()) return { cls: 'is-off', mark: '', text: '신청 안 함' };
    if (!slot.open) return { cls: 'is-off', mark: '', text: '신청 안 받음' };
    return { cls: 'is-empty', mark: '＋', text: '신청하기' };
  }

  function extraText(slot, mine) {
    var parts = [];
    if (isService(slot) && mine.car) parts.push('차량 제공');
    if (isDinner(slot) && mealText(mine.meal)) parts.push(mealText(mine.meal));
    return parts.join(' · ');
  }

  function renderApply(data) {
    var readOnly = isReadOnly();
    var notice = $('applyNotice');
    if (data.published) {
      notice.hidden = true;
    } else if (data.closed) {
      notice.hidden = false;
      notice.textContent = '신청이 마감되었습니다. 확정된 내용은 "확정 현황"에서 보실 수 있습니다.';
    } else {
      notice.hidden = false;
      notice.textContent = '참여하실 수 있는 칸을 모두 눌러 신청해 주세요. 신청하신 내용을 보고 장로들이 확정합니다.';
    }

    renderResult(data);
    renderLegend(data);

    drawDays($('days'), data.slots, function (group, showTime) {
      var grid = el('div', 'slots' + (group.length > 1 ? ' slots-2' : ''));
      group.forEach(function (slot) { grid.appendChild(renderSlot(slot, readOnly, showTime)); });
      return grid;
    });
  }

  function renderSlot(slot, readOnly, hideTime) {
    var mine = state.data.mine[slot.id];
    var info = stateInfo(slot, mine);
    var disabled = readOnly || (!mine && !slot.open);
    var btn = el('button', 'slot ' + info.cls + (state.pending[slot.id] ? ' is-pending' : ''));
    btn.type = 'button';
    btn.setAttribute('data-id', slot.id);
    if (disabled) {
      btn.disabled = true;
    }

    var head = el('span', 'slot-head');
    if (teamText(slot)) head.appendChild(el('span', 'slot-team', teamText(slot)));
    var sub = hideTime ? slot.place : slotSub(slot);
    if (sub) head.appendChild(el('span', 'slot-info', sub));
    btn.appendChild(head);

    var st = el('span', 'slot-state');
    if (state.pending[slot.id]) {
      st.appendChild(el('span', 'mini-spinner'));
    } else if (info.mark) {
      var mark = el('span', 'slot-mark', info.mark);
      mark.setAttribute('aria-hidden', 'true');
      st.appendChild(mark);
    }
    st.appendChild(el('span', '', info.text));
    btn.appendChild(st);

    if (mine && extraText(slot, mine)) btn.appendChild(el('span', 'slot-extra', extraText(slot, mine)));
    return btn;
  }

  function renderLegend(data) {
    var box = $('legend');
    box.textContent = '';
    box.hidden = false;
    var items = [['is-empty', '＋ 신청 전'], ['is-applied', '✓ 신청됨'], ['is-assigned', '★ 확정됨']];
    var hasWait = false, id;
    for (id in data.mine) {
      if (Object.prototype.hasOwnProperty.call(data.mine, id) && data.mine[id].status === '대기') hasWait = true;
    }
    if (hasWait) items.push(['is-wait', '… 대기']);
    items.forEach(function (it) { box.appendChild(el('span', 'legend-item ' + it[0], it[1])); });
  }

  function renderResult(data) {
    var box = $('resultBox');
    box.textContent = '';
    box.hidden = !data.published;
    if (!data.published) return;

    box.appendChild(el('h2', 'result-title', '내 확정 결과'));
    var assigned = [], waiting = [];
    data.slots.forEach(function (slot) {
      var mine = data.mine[slot.id];
      if (!mine) return;
      (mine.status === '배정' ? assigned : waiting).push(slot);
    });

    if (!assigned.length && !waiting.length) {
      box.appendChild(el('p', 'result-empty', '신청하신 내용이 없습니다.'));
      return;
    }
    if (!assigned.length) {
      box.appendChild(el('p', 'result-empty', '이번에는 확정된 칸이 없습니다.'));
    }
    function addList(list, cls, mark, label) {
      if (!list.length) return;
      var ul = el('ul', 'result-list');
      list.forEach(function (slot) {
        var li = el('li', 'result-item ' + cls);
        li.appendChild(el('span', 'result-badge', mark + ' ' + label));
        var text = el('span', 'result-text');
        text.appendChild(el('strong', '', slotTitle(slot)));
        if (slotSub(slot)) text.appendChild(el('span', 'result-sub', slotSub(slot)));
        li.appendChild(text);
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    addList(assigned, 'is-assigned', '★', '확정');
    addList(waiting, 'is-wait', '…', '대기');
    box.appendChild(el('p', 'result-help', '"대기"는 이번에는 확정되지 않았다는 뜻입니다. 궁금하신 점은 김유민 형제에게 문의해 주세요.'));
  }

  /* ---------- 아래에서 올라오는 창 ---------- */

  var sheetState = null;

  function findSlot(id) {
    var slots = state.data ? state.data.slots : [];
    for (var i = 0; i < slots.length; i++) if (slots[i].id === id) return slots[i];
    return null;
  }

  function openPanel(title, sub) {
    $('sheetTitle').textContent = title;
    $('sheetSub').textContent = sub || '';
    $('sheetBody').textContent = '';
    $('sheetActions').textContent = '';
    $('sheetBackdrop').hidden = false;
    document.body.classList.add('no-scroll');
  }

  function addAction(text, cls, handler) {
    var b = el('button', 'btn ' + cls, text);
    b.type = 'button';
    b.addEventListener('click', handler);
    $('sheetActions').appendChild(b);
    return b;
  }

  function addLinkAction(text, cls, href) {
    var a = el('a', 'btn ' + cls, text);
    a.href = href;
    a.addEventListener('click', function () { setTimeout(closeSheet, 300); });
    $('sheetActions').appendChild(a);
    return a;
  }

  function closeSheet() {
    sheetState = null;
    $('sheetBackdrop').hidden = true;
    document.body.classList.remove('no-scroll');
  }

  /** 📞 버튼: 전화하기 / 문자 보내기 */
  function openContact(name, phone) {
    sheetState = { contact: name };
    openPanel(name + ' 님', phone);
    addLinkAction('📞 전화하기', 'btn-call', 'tel:' + digits(phone));
    addLinkAction('✉ 문자 보내기', 'btn-primary', 'sms:' + digits(phone));
    addAction('닫기', 'btn-plain', closeSheet);
  }

  function choiceGroup(label, options, value, onChange, hint) {
    var wrap = el('div', 'choice');
    wrap.appendChild(el('div', 'choice-label', label));
    if (hint) wrap.appendChild(el('div', 'choice-hint', hint));
    var row = el('div', 'choice-row');
    var buttons = [];
    options.forEach(function (opt) {
      var b = el('button', 'choice-btn', opt.text);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(opt.value === value));
      b.addEventListener('click', function () {
        buttons.forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', 'true');
        onChange(opt.value);
      });
      buttons.push(b);
      row.appendChild(b);
    });
    wrap.appendChild(row);
    return wrap;
  }

  /** 신청 칸을 눌렀을 때: 추가 정보를 묻는 창 */
  function openSheet(slot) {
    var mine = state.data.mine[slot.id];
    var extra = {
      car: mine ? !!mine.car : false,
      meal: mine && mine.meal ? mine.meal : '외식',
      teams: 2,
      memo: mine ? (mine.memo || '') : ''
    };
    sheetState = { slot: slot, extra: extra };
    openPanel(slotTitle(slot), slotSub(slot));
    var body = $('sheetBody');

    if (isService(slot)) {
      body.appendChild(choiceGroup('차량을 제공하실 수 있나요?',
        [{ text: '예, 가능합니다', value: true }, { text: '아니요', value: false }],
        extra.car, function (v) { extra.car = v; }));
    }
    if (isDinner(slot)) {
      body.appendChild(choiceGroup('식사는 어디에서 하시나요?',
        [{ text: '외식', value: '외식' }, { text: '집에서', value: '집' }],
        extra.meal, function (v) { extra.meal = v; }));
      // 식사는 항상 두 팀을 함께 대접하므로 팀 수는 묻지 않습니다.
    }

    var memoWrap = el('label', 'field');
    memoWrap.appendChild(el('span', 'field-label', '전하실 말씀 (쓰지 않으셔도 됩니다)'));
    var memo = document.createElement('input');
    memo.type = 'text';
    memo.maxLength = 200;
    memo.value = extra.memo;
    memo.addEventListener('input', function () { extra.memo = memo.value; });
    memoWrap.appendChild(memo);
    body.appendChild(memoWrap);

    if (mine) {
      addAction('바꾼 내용 저장', 'btn-primary', function () { closeSheet(); doUpdateExtra(slot, extra); });
      addAction('신청 취소하기', 'btn-danger', function () { closeSheet(); doToggle(slot, false, extra); });
    } else {
      addAction('신청하기', 'btn-primary', function () { closeSheet(); doToggle(slot, true, extra); });
    }
    addAction('닫기', 'btn-plain', closeSheet);
  }

  /* ---------- 신청 / 취소 / 수정 (낙관적 업데이트) ---------- */

  function cloneMine(m) {
    return m ? { status: m.status, car: m.car, meal: m.meal, teams: m.teams, memo: m.memo } : null;
  }

  function mineFromExtra(slot, extra, status) {
    return {
      status: status,
      car: isService(slot) ? !!extra.car : false,
      meal: isDinner(slot) ? extra.meal : '',
      teams: isDinner(slot) && slot.team === '공통' ? extra.teams : '',
      memo: extra.memo || ''
    };
  }

  function handleFailure(e) {
    if (e.code === 'AUTH') {
      showLogin(e.message);
      return;
    }
    render();
    toast(e.message);
    if (e.code === 'CLOSED') loadData(false);
  }

  function doToggle(slot, on, extra) {
    if (state.pending[slot.id]) return;
    var data = state.data;
    var before = cloneMine(data.mine[slot.id]);
    var beforeCount = slot.count;

    // 먼저 화면을 바꾸고 서버에 보냅니다.
    if (on) {
      data.mine[slot.id] = mineFromExtra(slot, extra, '신청');
      if (!before) slot.count = beforeCount + 1;
    } else {
      delete data.mine[slot.id];
      if (before) slot.count = Math.max(0, beforeCount - 1);
    }
    state.pending[slot.id] = true;
    render();
    // 저장이 끝날 때까지 다른 버튼을 누르지 못하게 화면을 가립니다.
    showLoading(on ? '신청하는 중입니다' : '취소하는 중입니다');

    api('toggle', { slotId: slot.id, want: on ? 'on' : 'off', extra: extra }).then(function (res) {
      delete state.pending[slot.id];
      hideLoading();
      if (state.data !== data) return;
      slot.count = res.count;
      if (res.applied && !data.mine[slot.id]) data.mine[slot.id] = mineFromExtra(slot, extra, '신청');
      if (!res.applied) delete data.mine[slot.id];
      render();
      toast(res.applied ? '신청되었습니다.' : '신청을 취소했습니다.');
    }).catch(function (e) {
      delete state.pending[slot.id];
      hideLoading();
      if (state.data === data) {
        // 실패하면 원래대로 되돌립니다.
        if (before) data.mine[slot.id] = before; else delete data.mine[slot.id];
        slot.count = beforeCount;
      }
      handleFailure(e);
    });
  }

  function doUpdateExtra(slot, extra) {
    if (state.pending[slot.id]) return;
    var data = state.data;
    var before = cloneMine(data.mine[slot.id]);
    if (!before) return;

    data.mine[slot.id] = mineFromExtra(slot, extra, before.status);
    state.pending[slot.id] = true;
    render();
    showLoading('저장하는 중입니다');

    api('updateExtra', { slotId: slot.id, extra: extra }).then(function () {
      delete state.pending[slot.id];
      hideLoading();
      render();
      toast('저장되었습니다.');
    }).catch(function (e) {
      delete state.pending[slot.id];
      hideLoading();
      if (state.data === data) data.mine[slot.id] = before;
      handleFailure(e);
    });
  }

  /* ---------- 누르기 처리 ---------- */

  /** 눌린 요소에서 위로 올라가며 attr 속성이 있는 요소를 찾습니다. */
  function closestWith(node, attr, stop) {
    while (node && node !== stop) {
      if (node.getAttribute && node.getAttribute(attr)) return node;
      node = node.parentNode;
    }
    return null;
  }

  function onSlotClick(ev) {
    var node = closestWith(ev.target, 'data-id', ev.currentTarget);
    if (!node) return;
    var slot = findSlot(node.getAttribute('data-id'));
    if (!slot || isReadOnly() || state.pending[slot.id]) return;

    var mine = state.data.mine[slot.id];
    if (!mine && !slot.open) return;
    if (!mine && !isService(slot) && !isDinner(slot)) {
      // 추가로 여쭐 것이 없는 칸은 바로 신청합니다.
      doToggle(slot, true, { memo: '' });
      return;
    }
    openSheet(slot);
  }

  function onBoardClick(ev) {
    var call = closestWith(ev.target, 'data-call', ev.currentTarget);
    if (call) { openContact(call.getAttribute('data-name'), call.getAttribute('data-phone')); return; }
    var apply = closestWith(ev.target, 'data-apply', ev.currentTarget);
    if (apply) { goToApply(apply.getAttribute('data-apply')); return; }
    var add = closestWith(ev.target, 'data-add', ev.currentTarget);
    if (add && !add.disabled) {
      var s = findSlot(add.getAttribute('data-add'));
      if (s) openAddPanel(s);
      return;
    }
    var assign = closestWith(ev.target, 'data-assign', ev.currentTarget);
    if (assign && !assign.disabled) {
      doAssign(assign.getAttribute('data-slot'), assign.getAttribute('data-name'), assign.getAttribute('data-on') === '1');
    }
  }

  /* ---------- 카카오톡 안에서 열었을 때 ---------- */

  function isKakaoInApp() {
    return /KAKAOTALK/i.test(navigator.userAgent || '');
  }

  /** 카카오톡에 "이 주소를 휴대폰의 기본 브라우저로 열어 달라"고 요청합니다. */
  function openExternal() {
    window.location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(window.location.href);
  }

  /* ---------- 운영 탭(ops.js)에 넘겨줄 도구 ---------- */

  function opsTools() {
    return {
      api: api, el: el, toast: toast, showLoading: showLoading, hideLoading: hideLoading,
      openPanel: function (title, sub) { sheetState = { ops: true }; openPanel(title, sub); },
      body: function () { return $('sheetBody'); },
      addAction: addAction, closeSheet: closeSheet,
      // 운영 탭에서 바꾼 뒤 다른 탭 자료도 조용히 최신으로 (화면은 다시 그리지 않음)
      refreshData: function () {
        api('getData', {}).then(function (res) { setData(res); renderTop(res); }, function () {});
      }
    };
  }

  /* ---------- 시작 ---------- */

  function start() {
    state.token = loadToken();
    if (state.token && API_URL) {
      loadData(true);
    } else {
      showLogin('');
      if (!API_URL) {
        $('loginError').textContent = '아직 준비 중입니다. 잠시 후 다시 접속해 주세요.';
        $('loginError').hidden = false;
      }
    }
  }

  function init() {
    if (window.CoOps) window.CoOps.init(opsTools());
    $('loginForm').addEventListener('submit', onLoginSubmit);
    $('logoutBtn').addEventListener('click', logout);
    $('refreshBtn').addEventListener('click', function () {
      if (state.token) loadData(true); else showLogin('');
    });
    $('days').addEventListener('click', onSlotClick);
    $('board').addEventListener('click', onBoardClick);
    $('admin').addEventListener('click', onBoardClick);
    $('tabs').addEventListener('click', function (ev) {
      var tab = closestWith(ev.target, 'data-tab', ev.currentTarget);
      if (tab) switchTab(tab.getAttribute('data-tab'));
    });
    $('sheetBackdrop').addEventListener('click', function (ev) {
      if (ev.target === $('sheetBackdrop')) closeSheet();
    });

    // 다른 앱에 다녀온 뒤에는 최신 내용으로 다시 불러옵니다.
    document.addEventListener('visibilitychange', function () {
      var busy = false, id;
      for (id in state.pending) busy = true;
      if (document.visibilityState === 'visible' && state.token && state.data && !sheetState && !busy &&
          Date.now() - state.loadedAt > 60000) {
        loadData(false);
      }
    });

    $('openExternalBtn').addEventListener('click', openExternal);
    $('stayBtn').addEventListener('click', start);

    if (isKakaoInApp()) {
      // 카카오톡 안에서는 안내 화면을 보여 주고 기본 브라우저로 넘깁니다.
      showView('kakao');
      openExternal();
      return;
    }
    start();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
