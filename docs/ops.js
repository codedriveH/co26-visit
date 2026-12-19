/* 순회 방문 신청 - 운영 탭 (관리자). Cloudflare 서버에서만 보입니다. */
(function () {
  'use strict';

  var ITEMS = [
    { value: '오전봉사', text: '오전', name: '오전 봉사', time: '9:45', need: 4 },
    { value: '점심식사', text: '점심', name: '점심 식사', time: '', need: 1 },
    { value: '오후봉사', text: '오후', name: '오후 봉사', time: '13:45', need: 2 },
    { value: '저녁식사', text: '저녁', name: '저녁 식사', time: '', need: 1 }
  ];
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

  var A = null;          // app.js가 넘겨주는 도구
  var ops = { data: null, screen: 'visit', query: '', loading: false, root: null };

  function el(tag, cls, text) { return A.el(tag, cls, text); }
  function itemInfo(v) {
    for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].value === v) return ITEMS[i];
    return { value: v, text: v, name: v };
  }
  function dayText(date) {
    if (!date) return '';
    var d = new Date(date + 'T00:00:00');
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + DOW[d.getDay()] + ')';
  }
  function timeText(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
    if (!m) return t || '';
    var h = Number(m[1]);
    return (h > 12 ? h - 12 : h) + ':' + m[2];
  }
  function fail(e) { A.hideLoading(); A.toast(e.message); }

  /* ---------- 서버 ---------- */

  function call(action, payload, doneText) {
    A.showLoading('저장하는 중입니다');
    return A.api(action, payload || {}).then(function (res) {
      A.hideLoading();
      ops.data = res;
      A.closeSheet();
      draw();
      A.refreshData();          // 다른 탭(확정 현황 등)도 최신으로
      if (doneText) A.toast(doneText);
      return res;
    });
  }

  function show(root) {
    ops.root = root;
    draw();
    if (ops.loading) return;
    ops.loading = true;
    A.api('opsGet', {}).then(function (res) {
      ops.loading = false;
      ops.data = res;
      draw();
    }, function (e) {
      ops.loading = false;
      if (!ops.data) {
        root.textContent = '';
        root.appendChild(el('div', 'notice', e.message + ' 위의 "새로 고침"을 눌러 주세요.'));
      } else A.toast(e.message);
    });
  }

  /* ---------- 그리기 ---------- */

  function draw() {
    var root = ops.root;
    if (!root) return;
    var y = window.scrollY;
    root.textContent = '';
    var seg = el('div', 'seg');
    seg.setAttribute('role', 'tablist');
    [['visit', '방문'], ['people', '명단'], ['slots', '일정'], ['export', '내보내기']].forEach(function (s) {
      var b = el('button', '', s[1]);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(ops.screen === s[0]));
      b.addEventListener('click', function () {
        if (ops.screen === s[0]) return;
        ops.screen = s[0];
        draw();
        window.scrollTo(0, 0);
      });
      seg.appendChild(b);
    });
    root.appendChild(seg);
    if (!ops.data) { root.appendChild(el('p', 'view-lead', '불러오는 중입니다…')); return; }
    if (ops.screen === 'visit') drawVisit(root);
    if (ops.screen === 'people') drawPeople(root);
    if (ops.screen === 'slots') drawSlots(root);
    if (ops.screen === 'export') drawExport(root);
    window.scrollTo(0, y);
  }

  function switchRow(title, sub, on, onToggle) {
    var row = el('div', 'switch-row');
    var t = el('div', 'switch-text');
    t.appendChild(el('b', '', title));
    t.appendChild(el('span', '', sub));
    var sw = el('button', 'switch' + (on ? ' on' : ''));
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(!!on));
    sw.setAttribute('aria-label', title);
    sw.addEventListener('click', function () { onToggle(!on); });
    row.appendChild(t);
    row.appendChild(sw);
    return row;
  }

  function field(label, input) {
    var f = el('label', 'field');
    f.appendChild(el('span', 'field-label', label));
    f.appendChild(input);
    return f;
  }
  function input(type, value, attrs) {
    var i = el('input');
    i.type = type;
    i.value = value == null ? '' : value;
    for (var k in attrs || {}) if (Object.prototype.hasOwnProperty.call(attrs, k)) i.setAttribute(k, attrs[k]);
    return i;
  }

  /* ---------- ① 방문 ---------- */

  function drawVisit(root) {
    var d = ops.data, v = d.visit;
    var assigned = 0;
    d.slots.forEach(function (s) { assigned += s.assigned; });

    var card = el('div', 'card');
    card.appendChild(el('div', 'card-title', v.title || '이번 방문'));
    card.appendChild(el('div', 'card-sub', (v.start ? dayText(v.start) + ' ~ ' + dayText(v.end) + ' · ' : '') +
      '칸 ' + d.slots.length + '개 · 확정 ' + assigned + '명'));
    var sw = el('div', 'switches');
    sw.appendChild(switchRow('신청 받기', '끄면 전도인이 신청·취소를 할 수 없습니다', v.accepting, function (on) {
      call('opsSaveVisit', { visit: { accepting: on } }, on ? '신청을 다시 받습니다.' : '신청을 받지 않습니다.').catch(fail);
    }));
    sw.appendChild(switchRow('결과 공개', '켜면 "신청하기"에 확정 결과가 보입니다', v.published, function (on) {
      call('opsSaveVisit', { visit: { published: on } }, on ? '결과를 공개했습니다.' : '결과를 숨겼습니다.').catch(fail);
    }));
    card.appendChild(sw);
    var dl = input('datetime-local', v.deadline || '', { 'aria-label': '신청 마감' });
    dl.addEventListener('change', function () {
      call('opsSaveVisit', { visit: { deadline: dl.value } }, dl.value ? '마감 시각을 바꿨습니다.' : '마감 시각을 지웠습니다.').catch(fail);
    });
    card.appendChild(field('신청 마감' + (v.closed ? ' (지금은 마감됨)' : ''), dl));
    var edit = el('button', 'btn btn-plain', '제목·기간 고치기');
    edit.type = 'button';
    edit.addEventListener('click', openVisitEdit);
    card.appendChild(edit);
    root.appendChild(card);

    var nv = el('div', 'card');
    nv.appendChild(el('div', 'card-title', '새 방문 시작'));
    nv.appendChild(el('div', 'card-sub', '지난 방문 기록은 그대로 남습니다.'));
    var ol = el('ol', 'steps');
    [['방문 기간', '시작일과 끝나는 날을 고릅니다'], ['순회 감독자 부부', '명단에서 두 분을 고릅니다 (방문자로 표시)'],
      ['일정 가져오기', '지난 방문 일정을 날짜만 바꿔 복사합니다']].forEach(function (s) {
      var li = el('li');
      li.appendChild(el('b', '', s[0]));
      li.appendChild(el('span', '', s[1]));
      ol.appendChild(li);
    });
    nv.appendChild(ol);
    var nb = el('button', 'btn btn-plain', '새 방문 만들기');
    nb.type = 'button';
    nb.addEventListener('click', openNewVisit);
    nv.appendChild(nb);
    root.appendChild(nv);

    var past = d.visits.filter(function (x) { return !x.active; });
    if (past.length) {
      var pc = el('div', 'card');
      pc.appendChild(el('div', 'card-title', '지난 방문'));
      var rows = el('div', 'past-rows');
      past.forEach(function (p) {
        var r = el('div', 'past-row');
        var t = el('div', 'row-main');
        t.appendChild(el('b', '', p.title));
        t.appendChild(el('span', '', '칸 ' + p.slots + '개 · 확정 ' + p.assigned + '명'));
        var b = el('button', 'btn-small', '내보내기');
        b.type = 'button';
        b.addEventListener('click', function () { exportCsv('all', p.id); });
        r.appendChild(t);
        r.appendChild(b);
        rows.appendChild(r);
      });
      pc.appendChild(rows);
      root.appendChild(pc);
    }
  }

  function openVisitEdit() {
    var v = ops.data.visit;
    A.openPanel('제목·기간 고치기', '날짜를 바꿔도 일정 칸의 날짜는 그대로입니다.');
    var title = input('text', v.title, { maxlength: '40' });
    var start = input('date', v.start), end = input('date', v.end);
    var body = A.body();
    body.appendChild(field('제목', title));
    var two = el('div', 'two-col');
    two.appendChild(field('시작일', start));
    two.appendChild(field('끝나는 날', end));
    body.appendChild(two);
    A.addAction('저장', 'btn-primary', function () {
      call('opsSaveVisit', { visit: { title: title.value, start: start.value, end: end.value } }, '저장했습니다.').catch(fail);
    });
    A.addAction('닫기', 'btn-plain', A.closeSheet);
  }

  function openNewVisit() {
    var d = ops.data;
    var picked = [];
    A.openPanel('새 방문 만들기', '만들면 지금 방문은 "지난 방문"으로 옮겨집니다.');
    var body = A.body();
    var two = el('div', 'two-col');
    var start = input('date', ''), end = input('date', '');
    two.appendChild(field('① 시작일', start));
    two.appendChild(field('끝나는 날', end));
    body.appendChild(two);

    var wrap = el('div', 'choice');
    wrap.appendChild(el('div', 'choice-label', '② 순회 감독자 부부'));
    wrap.appendChild(el('div', 'choice-hint', '남편 → 아내 순서로 누르세요. 두 부부면 네 분을 차례로 누릅니다. 이분들만 "방문자"가 됩니다.'));
    var search = input('search', '', { placeholder: '이름으로 찾기', 'aria-label': '이름으로 찾기' });
    search.className = 'pick-search';
    wrap.appendChild(search);
    var order = el('p', 'pick-order', '');
    wrap.appendChild(order);
    var list = el('div', 'name-grid');
    var buttons = [];
    var people = d.people.filter(function (p) { return p.role !== '관리자'; })
      .concat(d.people.filter(function (p) { return p.role === '관리자'; }));
    people.forEach(function (p) {
      var b = el('button', 'pick', p.name);
      b.type = 'button';
      b.addEventListener('click', function () {
        var i = picked.indexOf(p.name);
        if (i >= 0) picked.splice(i, 1); else picked.push(p.name);
        update();
      });
      buttons.push({ b: b, name: p.name });
      list.appendChild(b);
    });
    wrap.appendChild(list);
    body.appendChild(wrap);
    search.addEventListener('input', function () {
      var q = search.value.replace(/\s+/g, '');
      buttons.forEach(function (x) { x.b.hidden = q !== '' && x.name.indexOf(q) < 0; });
    });

    var sel = el('select');
    var none = el('option', '', '가져오지 않음 (빈 일정)');
    none.value = '';
    sel.appendChild(none);
    d.visits.forEach(function (x) {
      var o = el('option', '', x.title + ' (칸 ' + x.slots + '개)');
      o.value = x.id;
      if (x.active) o.selected = true;
      sel.appendChild(o);
    });
    body.appendChild(field('③ 일정 가져오기', sel));
    body.appendChild(el('p', 'choice-hint', '팀 이름은 지난 부부 순서대로 새 부부 이름으로 바뀝니다. 인도자는 비워지니 일정에서 새로 넣어 주세요.'));

    var make = A.addAction('새 방문 만들기', 'btn-primary', function () {
      if (!start.value || !end.value) { A.toast('방문 기간을 골라 주세요.'); return; }
      if (picked.length < 2 || picked.length % 2) { A.toast('순회 감독자 부부를 두 분씩 골라 주세요.'); return; }
      if (make.getAttribute('data-sure') !== '1') {
        make.setAttribute('data-sure', '1');
        make.textContent = '한 번 더 누르면 만듭니다';
        return;
      }
      call('opsNewVisit', { visit: { start: start.value, end: end.value, visitors: picked, copyFrom: sel.value } })
        .then(function (res) {
          A.toast('새 방문을 만들었습니다.' + (res.copied ? ' 일정 ' + res.copied + '칸을 가져왔습니다.' : ''));
        }).catch(fail);
    });
    A.addAction('닫기', 'btn-plain', A.closeSheet);

    function update() {
      buttons.forEach(function (x) {
        var i = picked.indexOf(x.name);
        x.b.classList.toggle('on', i >= 0);
        x.b.textContent = (i >= 0 ? (i + 1) + '. ' : '') + x.name;
      });
      var pairs = [];
      for (var i = 0; i < picked.length; i += 2) pairs.push(picked[i] + (picked[i + 1] ? ' · ' + picked[i + 1] : ' · ?'));
      order.textContent = pairs.length ? '부부: ' + pairs.join(' / ') : '';
      make.removeAttribute('data-sure');
      make.textContent = '새 방문 만들기';
    }
  }

  /* ---------- ② 명단 ---------- */

  function drawPeople(root) {
    var d = ops.data;
    var bar = el('div', 'toolbar');
    var q = input('search', ops.query, { placeholder: '이름으로 찾기', 'aria-label': '이름으로 찾기' });
    var add = el('button', 'btn-add', '＋ 추가');
    add.type = 'button';
    add.addEventListener('click', function () { openPerson(null); });
    bar.appendChild(q);
    bar.appendChild(add);
    root.appendChild(bar);
    var admins = 0, visitors = 0;
    d.people.forEach(function (p) {
      if (p.role === '관리자') admins++;
      if (p.role === '방문자') visitors++;
    });
    root.appendChild(el('p', 'count-line', '전체 ' + d.people.length + '명 · 관리자 ' + admins + '명 · 방문자 ' + visitors + '명'));
    var rows = el('div', 'rows');
    var items = [];
    d.people.forEach(function (p) {
      var r = el('button', 'row');
      r.type = 'button';
      var m = el('div', 'row-main');
      m.appendChild(el('b', '', p.name));
      m.appendChild(el('span', '', [p.gender, p.phone].filter(Boolean).join(' · ')));
      var side = el('div', 'row-side');
      if (p.role === '관리자') side.appendChild(el('span', 'state state-admin', '관리자'));
      if (p.role === '방문자') side.appendChild(el('span', 'state state-visitor', '방문자'));
      side.appendChild(document.createTextNode('›'));
      r.appendChild(m);
      r.appendChild(side);
      r.addEventListener('click', function () { openPerson(p); });
      items.push({ r: r, name: p.name });
      rows.appendChild(r);
    });
    root.appendChild(rows);
    function filter() {
      var s = q.value.replace(/\s+/g, '');
      ops.query = q.value;
      items.forEach(function (x) { x.r.hidden = s !== '' && x.name.indexOf(s) < 0; });
    }
    q.addEventListener('input', filter);
    filter();
  }

  function picks(label, options, value, onChange, cls) {
    var wrap = el('div', 'choice');
    wrap.appendChild(el('div', 'choice-label', label));
    var row = el('div', cls || 'choice-row');
    var bs = [];
    options.forEach(function (o) {
      var b = el('button', 'pick' + (o.value === value ? ' on' : ''), o.text);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(o.value === value));
      b.addEventListener('click', function () {
        bs.forEach(function (x) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); });
        b.classList.add('on');
        b.setAttribute('aria-pressed', 'true');
        onChange(o.value);
      });
      bs.push(b);
      row.appendChild(b);
    });
    wrap.appendChild(row);
    return wrap;
  }

  function openPerson(p) {
    var v = { orig: p ? p.name : '', name: p ? p.name : '', phone: p ? p.phone : '', gender: p ? p.gender : '', role: p ? p.role : '' };
    A.openPanel(p ? p.name + ' 님' : '명단에 추가', '저장하면 바로 반영됩니다.');
    var body = A.body();
    var name = input('text', v.name, { maxlength: '20', autocomplete: 'off' });
    var phone = input('tel', v.phone, { inputmode: 'numeric', placeholder: '010-1234-5678', autocomplete: 'off' });
    body.appendChild(field('이름', name));
    body.appendChild(field('휴대폰 번호 (로그인할 때 씀)', phone));
    body.appendChild(picks('성별', [{ value: '형제', text: '형제' }, { value: '자매', text: '자매' }], v.gender,
      function (x) { v.gender = x; }));
    body.appendChild(picks('권한', [{ value: '', text: '일반' }, { value: '관리자', text: '관리자' }, { value: '방문자', text: '방문자' }],
      v.role, function (x) { v.role = x; }, 'choice-3'));
    A.addAction('저장', 'btn-primary', function () {
      v.name = name.value;
      v.phone = phone.value;
      call('opsSavePerson', { person: v }, '저장했습니다.').catch(fail);
    });
    if (p) {
      var del = A.addAction('명단에서 빼기', 'btn-danger', function () {
        if (del.getAttribute('data-sure') !== '1') {
          del.setAttribute('data-sure', '1');
          del.textContent = '한 번 더 누르면 뺍니다';
          return;
        }
        call('opsDeletePerson', { name: p.name }, p.name + ' 님을 명단에서 뺐습니다.').catch(fail);
      });
    }
    A.addAction('닫기', 'btn-plain', A.closeSheet);
  }

  /* ---------- ③ 일정 ---------- */

  function drawSlots(root) {
    var d = ops.data;
    var bar = el('div', 'toolbar toolbar-end');
    bar.appendChild(el('p', 'count-line', '칸 ' + d.slots.length + '개 · 눌러서 고칩니다'));
    var add = el('button', 'btn-add', '＋ 칸 추가');
    add.type = 'button';
    add.addEventListener('click', function () { openSlot(null); });
    bar.appendChild(add);
    root.appendChild(bar);
    if (!d.slots.length) root.appendChild(el('p', 'view-lead', '아직 칸이 없습니다. "＋ 칸 추가"로 만드세요.'));
    var lastDate = '', rows = null;
    d.slots.forEach(function (s) {
      if (s.date !== lastDate) {
        lastDate = s.date;
        root.appendChild(el('h3', 'sday', dayText(s.date)));
        rows = el('div', 'rows');
        root.appendChild(rows);
      }
      var r = el('button', 'row slot-row');
      r.type = 'button';
      var m = el('div', 'row-main');
      var it = itemInfo(s.item);
      m.appendChild(el('b', '', it.name + (s.team && s.team !== '공통' ? ' · ' + s.team + ' 팀' : '')));
      m.appendChild(el('span', '', [timeText(s.time), s.place, s.leader ? '인도 ' + s.leader : '', s.need + '명',
        '신청 ' + s.applied + ' · 확정 ' + s.assigned].filter(Boolean).join(' · ')));
      var side = el('div', 'row-side');
      side.appendChild(el('span', 'state ' + (s.open ? 'state-open' : 'state-closed'), s.open ? '열림' : '닫힘'));
      side.appendChild(document.createTextNode('›'));
      r.appendChild(m);
      r.appendChild(side);
      r.addEventListener('click', function () { openSlot(s); });
      rows.appendChild(r);
    });
  }

  function openSlot(s) {
    var d = ops.data;
    var first = d.visit.start || (d.slots[0] && d.slots[0].date) || '';
    var v = s ? { id: s.id, date: s.date, item: s.item, team: s.team || '공통', time: s.time, need: s.need, place: s.place,
      leader: s.leader, open: !!s.open, prefer: s.prefer || '' }
      : { id: '', date: first, item: '오전봉사', team: d.visit.visitors[0] || '공통', time: '9:45', need: 4, place: '', leader: '', open: true, prefer: '' };
    A.openPanel(s ? dayText(s.date) + ' ' + itemInfo(s.item).name : '칸 추가',
      s ? (s.team !== '공통' ? s.team + ' 팀 · ' : '') + '신청 ' + s.applied + '명 · 확정 ' + s.assigned + '명' : '새 칸을 만듭니다.');
    var body = A.body();
    var date = input('date', v.date);
    body.appendChild(field('날짜', date));
    var time = input('text', v.time, { inputmode: 'numeric', placeholder: '9:45' });
    var need = input('number', v.need, { inputmode: 'numeric', min: '0', max: '30' });
    body.appendChild(picks('항목', ITEMS.map(function (i) { return { value: i.value, text: i.text }; }), v.item, function (x) {
      v.item = x;
      if (!s) { var info = itemInfo(x); time.value = info.time; need.value = info.need; }
    }, 'choice-row choice-4'));
    var teams = [{ value: '공통', text: '공통' }].concat(d.visit.visitors.map(function (n) { return { value: n, text: n }; }));
    if (teams.every(function (t) { return t.value !== v.team; })) teams.push({ value: v.team, text: v.team });
    body.appendChild(picks('팀 (식사는 보통 공통)', teams, v.team, function (x) { v.team = x; }, 'choice-row choice-wrap'));
    var two = el('div', 'two-col');
    two.appendChild(field('시간', time));
    two.appendChild(field('필요 인원', need));
    body.appendChild(two);
    var place = input('text', v.place, { maxlength: '60', placeholder: '예: 호별 (왕국회관)' });
    var leader = input('text', v.leader, { maxlength: '20', placeholder: '이름' });
    body.appendChild(field('장소', place));
    body.appendChild(field('인도자', leader));
    body.appendChild(picks('추천 성별', [{ value: '', text: '상관없음' }, { value: '형제', text: '형제' }, { value: '자매', text: '자매' }],
      v.prefer, function (x) { v.prefer = x; }, 'choice-3'));
    // 이 스위치는 저장 버튼을 눌러야 반영되므로 화면에서만 켜고 끕니다.
    var openRow = switchRow('신청 받기', '끄면 이 칸만 신청을 받지 않습니다', v.open, function () {
      v.open = !v.open;
      var b = openRow.querySelector('.switch');
      b.classList.toggle('on', v.open);
      b.setAttribute('aria-checked', String(v.open));
    });
    openRow.classList.add('switch-row-plain');
    body.appendChild(openRow);

    A.addAction('저장', 'btn-primary', function () {
      v.date = date.value;
      v.time = time.value.trim();
      v.need = Number(need.value);
      v.place = place.value;
      v.leader = leader.value;
      call('opsSaveSlot', { slot: v }, '저장했습니다.').catch(fail);
    });
    if (s) {
      var del = A.addAction('칸 지우기', 'btn-danger', function () {
        if (del.getAttribute('data-sure') !== '1') {
          del.setAttribute('data-sure', '1');
          del.textContent = s.applied ? '신청 ' + s.applied + '건도 지워집니다. 한 번 더 누르세요' : '한 번 더 누르면 지웁니다';
          return;
        }
        call('opsDeleteSlot', { id: s.id }, '칸을 지웠습니다.').catch(fail);
      });
    }
    A.addAction('닫기', 'btn-plain', A.closeSheet);
  }

  /* ---------- ④ 내보내기 ---------- */

  function drawExport(root) {
    root.appendChild(el('p', 'view-lead', '받은 파일은 구글 시트나 엑셀에서 바로 열립니다.'));
    [['🖨️', '인쇄용 계획표', '날짜 × 순회 감독자 부부 표 (A4 가로)', 'print'],
      ['✅', '확정 명단', '칸마다 확정된 분과 연락처 (CSV)', 'assigned'],
      ['📋', '신청 전체', '신청·취소·대기까지 모든 기록 (CSV)', 'all'],
      ['👥', '전도인별', '한 사람이 신청·확정된 칸 모아 보기 (CSV)', 'person'],
      ['💾', '전체 백업', '명단·일정·신청 전부 (방문 끝날 때마다 권장)', 'backup']].forEach(function (x) {
      var b = el('button', 'export-btn');
      b.type = 'button';
      b.appendChild(el('span', 'export-icon', x[0]));
      var t = el('span');
      t.appendChild(el('b', '', x[1]));
      t.appendChild(el('span', '', x[2]));
      b.appendChild(t);
      b.addEventListener('click', function () {
        if (x[3] === 'print') printPlan(); else exportCsv(x[3], '');
      });
      root.appendChild(b);
    });
  }

  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;         // 엑셀 수식으로 읽히지 않게
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function download(filename, rows) {
    var text = '\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = el('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }

  function slotLabel(s) {
    return dayText(s.date) + ' ' + itemInfo(s.item).name + (s.team && s.team !== '공통' ? ' (' + s.team + ' 팀)' : '');
  }
  function extraOf(a, s) {
    var x = [];
    if (a.helper) x.push('보조');
    if (a.car) x.push('차량');
    if (s && s.item.indexOf('식사') >= 0 && a.meal) x.push(a.meal + (a.meal === '대접' && a.teams ? ' ' + a.teams + '팀' : ''));
    return x.join(' ');
  }

  function exportCsv(kind, visitId) {
    A.showLoading('파일을 만드는 중입니다');
    A.api('opsExport', { visitId: visitId }).then(function (res) {
      A.hideLoading();
      var phone = {}, slotById = {};
      res.people.forEach(function (p) { phone[p.name] = p.phone; });
      res.slots.forEach(function (s) { slotById[s.id] = s; });
      var base = 'visit-' + res.visit.id;
      var rows;
      if (kind === 'assigned') {
        rows = [['날짜', '항목', '팀', '시간', '장소', '인도자', '이름', '연락처', '구분']];
        res.slots.forEach(function (s) {
          res.apps.filter(function (a) { return a.slotId === s.id && a.status === '배정'; }).forEach(function (a) {
            rows.push([dayText(s.date), itemInfo(s.item).name, s.team, s.time, s.place, s.leader, a.name, phone[a.name] || '', extraOf(a, s)]);
          });
        });
        download(base + '-confirmed.csv', rows);
      } else if (kind === 'person') {
        var by = {};
        res.apps.forEach(function (a) {
          if (a.status === '취소') return;
          (by[a.name] = by[a.name] || []).push(a);
        });
        rows = [['이름', '연락처', '확정', '신청·대기', '확정된 칸', '신청·대기 칸']];
        Object.keys(by).sort().forEach(function (n) {
          var yes = by[n].filter(function (a) { return a.status === '배정'; });
          var no = by[n].filter(function (a) { return a.status !== '배정'; });
          var lab = function (a) { return slotById[a.slotId] ? slotLabel(slotById[a.slotId]) : a.slotId; };
          rows.push([n, phone[n] || '', yes.length, no.length, yes.map(lab).join(' / '), no.map(lab).join(' / ')]);
        });
        download(base + '-by-person.csv', rows);
      } else if (kind === 'backup') {
        rows = [['[명단]'], ['이름', '연락처', '성별', '권한']];
        res.people.forEach(function (p) { rows.push([p.name, p.phone, p.gender, p.role]); });
        rows.push([], ['[일정]'], ['칸ID', '날짜', '항목', '팀', '시간', '장소', '인도자', '필요인원', '열림']);
        res.slots.forEach(function (s) { rows.push([s.id, s.date, s.item, s.team, s.time, s.place, s.leader, s.need, s.open ? 'TRUE' : 'FALSE']); });
        rows.push([], ['[신청]'], ['칸ID', '이름', '신청시각', '상태', '차량', '식사방식', '대접팀수', '메모', '보조', '순서']);
        res.apps.forEach(function (a) {
          rows.push([a.slotId, a.name, a.time, a.status, a.car ? 'O' : '', a.meal, a.teams || '', a.memo, a.helper ? '보조' : '', a.order || '']);
        });
        download(base + '-backup.csv', rows);
      } else {
        rows = [['날짜', '항목', '팀', '이름', '연락처', '상태', '신청 시각', '차량', '식사 방식', '대접 팀 수', '메모']];
        res.apps.forEach(function (a) {
          var s = slotById[a.slotId] || { date: '', item: a.slotId, team: '' };
          rows.push([dayText(s.date), itemInfo(s.item).name, s.team, a.name, phone[a.name] || '', a.status === '배정' ? '확정' : a.status,
            a.time, a.car ? 'O' : '', a.meal, a.teams || '', a.memo]);
        });
        download(base + '-applications.csv', rows);
      }
      A.toast('파일을 받았습니다.');
    }, fail);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  /** 인쇄용 계획표: 새 창에 표를 만들고 인쇄 창을 엽니다. */
  function printPlan() {
    var w = window.open('', '_blank');
    if (!w) { A.toast('새 창이 막혔습니다. 팝업 허용 후 다시 눌러 주세요.'); return; }
    w.document.write('<p style="font:18px sans-serif;padding:20px">만드는 중입니다…</p>');
    A.api('opsExport', {}).then(function (res) {
      var teams = res.visit.visitors.slice();
      res.slots.forEach(function (s) { if (s.team !== '공통' && teams.indexOf(s.team) < 0) teams.push(s.team); });
      var cols = teams.concat(['공통']);
      var used = {};
      res.slots.forEach(function (s) { used[s.team === '공통' || teams.indexOf(s.team) < 0 ? '공통' : s.team] = true; });
      cols = cols.filter(function (c) { return used[c]; });
      var cell = function (s) {
        var names = res.apps.filter(function (a) { return a.slotId === s.id && a.status === '배정'; })
          .sort(function (a, b) { return (a.helper - b.helper) || ((a.order || 999) - (b.order || 999)); })
          .map(function (a) { return esc(a.name) + (a.helper ? '<small>(보조)</small>' : ''); });
        var head = [timeText(s.time), s.place, s.leader ? '인도 ' + s.leader : ''].filter(Boolean).map(esc).join(' · ');
        return '<div class="c">' + (head ? '<div class="h">' + head + '</div>' : '') + '<div class="n">' + (names.join(', ') || '—') + '</div></div>';
      };
      var dates = [];
      res.slots.forEach(function (s) { if (dates.indexOf(s.date) < 0) dates.push(s.date); });
      var html = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>' + esc(res.visit.title) + ' 계획표</title><style>' +
        '@page{size:A4 landscape;margin:10mm}body{font-family:sans-serif;font-size:12px;color:#111;margin:0}' +
        'h1{font-size:18px;margin:0 0 8px}table{width:100%;border-collapse:collapse;table-layout:fixed}' +
        'th,td{border:1px solid #888;padding:4px 5px;vertical-align:top}th{background:#eee}td.d{width:70px;font-weight:700}' +
        'td.i{width:44px;color:#555}.c+.c{margin-top:4px;padding-top:4px;border-top:1px dashed #bbb}.h{color:#555;font-size:11px}.n{font-weight:700}' +
        'small{font-weight:400;color:#666}@media screen{body{padding:12px}}</style></head><body>' +
        '<h1>' + esc(res.visit.title) + '</h1><table><thead><tr><th style="width:70px">날짜</th><th style="width:44px"></th>' +
        cols.map(function (c) { return '<th>' + esc(c === '공통' ? '공통' : c + ' 팀') + '</th>'; }).join('') + '</tr></thead><tbody>';
      dates.forEach(function (date) {
        var daySlots = res.slots.filter(function (s) { return s.date === date; });
        var items = ITEMS.map(function (i) { return i.value; }).filter(function (it) { return daySlots.some(function (s) { return s.item === it; }); });
        items.forEach(function (it, idx) {
          html += '<tr>' + (idx === 0 ? '<td class="d" rowspan="' + items.length + '">' + esc(dayText(date)) + '</td>' : '') +
            '<td class="i">' + esc(itemInfo(it).text) + '</td>';
          cols.forEach(function (c) {
            var list = daySlots.filter(function (s) {
              return s.item === it && (c === '공통' ? (s.team === '공통' || teams.indexOf(s.team) < 0) : s.team === c);
            });
            html += '<td>' + list.map(cell).join('') + '</td>';
          });
          html += '</tr>';
        });
      });
      html += '</tbody></table><script>setTimeout(function(){window.print()},300)<\/script></body></html>';
      w.document.open();
      w.document.write(html);
      w.document.close();
    }, function (e) { w.close(); fail(e); });
  }

  window.CoOps = {
    init: function (tools) { A = tools; },
    show: show,
    reset: function () { ops.data = null; ops.screen = 'visit'; ops.query = ''; }
  };
})();
