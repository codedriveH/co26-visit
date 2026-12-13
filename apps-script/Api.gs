/**
 * 웹앱 API. 화면(GitHub Pages)이 POST로 호출합니다.
 * 본문은 text/plain으로 오는 JSON이며, action 필드로 동작을 구분합니다.
 */

var TOKEN_SECONDS = 21600;      // 6시간
var LOGIN_MAX_FAIL = 5;
var LOGIN_BLOCK_SECONDS = 600;  // 10분

function doGet() {
  return json_({ ok: true, message: '순회 방문 신청 API가 동작 중입니다.' });
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    switch (req.action) {
      case 'login': out = apiLogin_(req); break;
      case 'getData': out = apiGetData_(req); break;
      case 'toggle': out = apiToggle_(req); break;
      case 'updateExtra': out = apiUpdateExtra_(req); break;
      case 'setAssign': out = apiSetAssign_(req); break;
      default: throw apiError_('BAD_REQUEST', '알 수 없는 요청입니다.');
    }
  } catch (err) {
    if (err && err.apiCode) {
      out = { ok: false, code: err.apiCode, message: err.message };
    } else {
      console.error(err && err.stack ? err.stack : err);
      out = { ok: false, code: 'ERROR', message: '문제가 생겼습니다. 잠시 후 다시 시도해 주세요.' };
    }
  }
  return json_(out);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 로그인과 토큰 ---------- */

function apiLogin_(req) {
  var nameKey = normName_(req.name).substring(0, 30);
  var phone = normPhone_(String(req.phone || '').substring(0, 30));
  if (!nameKey || !phone) {
    throw apiError_('BAD_REQUEST', '이름과 휴대폰 번호를 모두 입력해 주세요.');
  }

  var cache = CacheService.getScriptCache();
  var failKey = 'fail_' + sha256Hex_(nameKey).substring(0, 40);
  var fails = Number(cache.get(failKey)) || 0;
  if (fails >= LOGIN_MAX_FAIL) {
    throw apiError_('BLOCKED', '여러 번 틀려서 잠시 막혔습니다. 10분 뒤에 다시 시도해 주세요.');
  }

  var hash = hashPhone_(phone);
  var roster = loadRoster_();
  var found = null;
  for (var i = 0; i < roster.length; i++) {
    var p = roster[i];
    // 암호화된 번호(B열) 또는 연락처(D열) 중 하나가 맞으면 됩니다.
    if (p.key === nameKey && (p.hash === hash || (p.phone && p.phone === phone))) { found = p; break; }
  }

  if (!found) {
    fails++;
    cache.put(failKey, String(fails), LOGIN_BLOCK_SECONDS);
    if (fails >= LOGIN_MAX_FAIL) {
      throw apiError_('BLOCKED', '여러 번 틀려서 잠시 막혔습니다. 10분 뒤에 다시 시도해 주세요.');
    }
    throw apiError_('NOT_FOUND',
      '이름이나 휴대폰 번호가 명단과 다릅니다. 다시 확인해 주세요. (' + fails + '/' + LOGIN_MAX_FAIL + ')');
  }

  cache.remove(failKey);
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  cache.put('tok_' + token, found.name, TOKEN_SECONDS);
  log_(found.name, '로그인', '');
  return { ok: true, token: token, name: found.name };
}

/** 토큰으로 본인을 확인하고 이름을 돌려줍니다. 화면이 보낸 이름은 쓰지 않습니다. */
function auth_(token) {
  token = String(token || '');
  var name = /^[0-9a-f]{64}$/.test(token) ? CacheService.getScriptCache().get('tok_' + token) : null;
  if (!name) {
    throw apiError_('AUTH', '로그인 시간이 지났습니다. 다시 로그인해 주세요.');
  }
  return name;
}

/**
 * 순회 감독자 부부 짝: 명단의 "방문자"를 위에서부터 두 명씩 한 부부로 묶습니다.
 * 예) 조형철, 이행정, 김영호, 민경주 → [[조형철, 이행정], [김영호, 민경주]]
 */
function visitorCouples_(roster) {
  var v = roster.filter(function (p) { return p.role === ROLE.VISITOR; }).map(function (p) { return p.name; });
  var out = [];
  for (var i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]]);
  return out;
}

/** 토큰으로 본인을 확인하고 명단의 권한까지 함께 돌려줍니다. */
function authUser_(token) {
  var name = auth_(token);
  var roster = loadRoster_();
  for (var i = 0; i < roster.length; i++) {
    if (roster[i].name === name) {
      return { name: name, role: roster[i].role, roster: roster };
    }
  }
  throw apiError_('AUTH', '명단에서 찾을 수 없습니다. 다시 로그인해 주세요.');
}

/* ---------- getData ---------- */

/**
 * 화면에 필요한 자료를 한 번에 돌려줍니다.
 *  - slots[].confirmed: 확정(배정)된 사람. 확정되자마자 모두에게 보입니다.
 *  - slots[].applicants: 신청자 전체 (관리자에게만)
 *  - 메모는 관리자에게만 보냅니다.
 */
function apiGetData_(req) {
  var user = authUser_(req.token);
  return buildData_(user);
}

function buildData_(user) {
  var name = user.name;
  var isAdmin = user.role === ROLE.ADMIN;
  var isVisitor = user.role === ROLE.VISITOR;
  var cfg = loadConfig_();
  var slots = loadSlots_();
  var apps = loadApps_();

  var person = {};
  user.roster.forEach(function (p) { person[p.name] = p; });
  function phoneOf(n) { return person[n] && person[n].phone ? formatPhone_(person[n].phone) : ''; }

  var counts = {}, mine = {}, bySlot = {}, totalAssign = {}, totalApply = {};
  for (var i = 0; i < apps.length; i++) {
    var a = apps[i];
    if (a.status === ST.CANCEL) continue;
    counts[a.slotId] = (counts[a.slotId] || 0) + 1;
    (bySlot[a.slotId] = bySlot[a.slotId] || []).push(a);
    totalApply[a.name] = (totalApply[a.name] || 0) + 1;
    if (a.status === ST.ASSIGN) totalAssign[a.name] = (totalAssign[a.name] || 0) + 1;
    if (a.name === name) {
      mine[a.slotId] = {
        status: a.status === ST.ASSIGN || a.status === ST.WAIT ? a.status : ST.APPLY,
        car: a.car !== '',
        meal: a.meal,
        teams: a.teams,
        memo: a.memo
      };
    }
  }

  var outSlots = [];
  for (var j = 0; j < slots.length; j++) {
    var s = slots[j];
    var list = (bySlot[s.id] || []).slice().sort(function (x, y) {
      return (x.time instanceof Date ? x.time.getTime() : 0) - (y.time instanceof Date ? y.time.getTime() : 0);
    });
    var confirmed = [];
    // 확정 현황의 차례: 보조는 맨 아래, 그 밖에는 신청 탭 "순서" 열 → 신청 시각 순
    var ordered = list.filter(function (a) { return a.status === ST.ASSIGN; })
      .map(function (a, i) { return { a: a, i: i }; })
      .sort(function (x, y) {
        var hx = x.a.part === PART_HELPER ? 1 : 0, hy = y.a.part === PART_HELPER ? 1 : 0;
        if (hx !== hy) return hx - hy;
        var ox = x.a.order || 9999, oy = y.a.order || 9999;
        if (ox !== oy) return ox - oy;
        return x.i - y.i;
      })
      .map(function (o) { return o.a; });
    ordered.forEach(function (a) {
      var c = { name: a.name, phone: phoneOf(a.name), car: a.car !== '', meal: a.meal,
        helper: a.part === PART_HELPER };
      if (isAdmin) c.memo = a.memo;
      confirmed.push(c);
    });
    var out = {
      id: s.id, date: s.date, dow: s.dow, item: s.item, team: s.team,
      time: s.time, place: s.place, open: s.open, need: s.need,
      count: counts[s.id] || 0, confirmed: confirmed
    };
    if (isAdmin) {
      out.applicants = list.map(function (a) {
        return {
          name: a.name,
          gender: person[a.name] ? person[a.name].gender : '',
          phone: phoneOf(a.name),
          status: a.status,
          car: a.car !== '',
          meal: a.meal,
          memo: a.memo,
          assigned: totalAssign[a.name] || 0,
          applied: totalApply[a.name] || 0,
          helper: a.part === PART_HELPER
        };
      });
    }
    outSlots.push(out);
  }

  return {
    ok: true,
    name: name,
    role: user.role,
    isAdmin: isAdmin,
    isVisitor: isVisitor,
    slots: outSlots,
    mine: mine,
    couples: visitorCouples_(user.roster),
    people: isAdmin ? user.roster.filter(function (p) { return p.role !== ROLE.VISITOR; })
      .map(function (p) { return { name: p.name, gender: p.gender }; }) : undefined,
    deadlineText: cfg.deadline ? deadlineText_(cfg.deadline) : '',
    closed: cfg.closed,
    published: cfg.published
  };
}

function deadlineText_(d) {
  var h = Number(fmt_(d, 'H'));
  var ampm = h < 12 ? '오전' : '오후';
  var h12 = h % 12 === 0 ? 12 : h % 12;
  var dow = dowOf_(fmt_(d, 'yyyy-MM-dd'));
  return fmt_(d, 'M월 d일') + '(' + dow + ') ' + ampm + ' ' + h12 + ':' + fmt_(d, 'mm');
}

/* ---------- toggle / updateExtra ---------- */

/** 마감, 결과 공개, 칸 열림 여부를 확인하고 칸 정보를 돌려줍니다. */
function checkOpen_(slotId) {
  var cfg = loadConfig_();
  if (cfg.closed || cfg.published) {
    throw apiError_('CLOSED', '신청이 마감되었습니다. 바꾸실 내용이 있으면 장로에게 연락해 주세요.');
  }
  var slots = loadSlots_();
  for (var i = 0; i < slots.length; i++) {
    if (slots[i].id === slotId) {
      if (!slots[i].open) throw apiError_('CLOSED', '이 칸은 지금 신청을 받지 않습니다.');
      return slots[i];
    }
  }
  throw apiError_('CLOSED', '없는 칸입니다. 화면을 새로 고쳐 주세요.');
}

function cleanExtra_(extra, slot) {
  extra = extra || {};
  var out = { car: '', meal: '', teams: '', memo: cleanText_(extra.memo, 200) };
  if (isService_(slot)) {
    out.car = extra.car === true ? 'O' : '';
  }
  if (isDinner_(slot)) {
    out.meal = extra.meal === '집' || extra.meal === '외식' ? extra.meal : '';
    if (slot.team === '공통') {
      out.teams = Number(extra.teams) === 2 ? 2 : 1;
    }
  }
  return out;
}

function findApp_(apps, slotId, name) {
  for (var i = 0; i < apps.length; i++) {
    if (apps[i].slotId === slotId && apps[i].name === name) return apps[i];
  }
  return null;
}

function countApplied_(apps, slotId) {
  var n = 0;
  for (var i = 0; i < apps.length; i++) {
    if (apps[i].slotId === slotId && apps[i].status !== ST.CANCEL) n++;
  }
  return n;
}

/**
 * 신청 또는 취소.
 * want: 'on'(신청) / 'off'(취소) 를 보내면 그 상태로 맞추고, 없으면 현재 상태를 뒤집습니다.
 */
function rejectVisitor_(user) {
  if (user.role === ROLE.VISITOR) {
    throw apiError_('FORBIDDEN', '방문하시는 분은 신청하지 않으셔도 됩니다.');
  }
}

function apiToggle_(req) {
  var user = authUser_(req.token);
  rejectVisitor_(user);
  var name = user.name;
  var slotId = String(req.slotId || '');
  var slot = checkOpen_(slotId);
  var extra = cleanExtra_(req.extra, slot);
  var want = req.want === 'on' ? true : (req.want === 'off' ? false : null);

  return withLock_(function () {
    var sh = sheet_(TAB.APPLY);
    var apps = loadApps_();
    var app = findApp_(apps, slotId, name);
    var applied;

    if (!app) {
      if (want === false) {
        applied = false;
      } else {
        sh.appendRow([slotId, name, new Date(), ST.APPLY, extra.car, extra.meal, extra.teams, extra.memo]);
        log_(name, '신청', slotId);
        applied = true;
      }
    } else if (app.status === ST.ASSIGN) {
      if (want === true) {
        applied = true;
      } else {
        throw apiError_('ASSIGNED', '이미 배정된 칸입니다. 취소하시려면 장로에게 연락해 주세요.');
      }
    } else if (app.status === ST.CANCEL) {
      if (want === false) {
        applied = false;
      } else {
        sh.getRange(app.row, 3, 1, 6).setValues(
          [[new Date(), ST.APPLY, extra.car, extra.meal, extra.teams, extra.memo]]);
        log_(name, '신청', slotId);
        applied = true;
      }
    } else {
      // 신청 또는 대기
      if (want === true) {
        applied = true;
      } else {
        sh.getRange(app.row, 4).setValue(ST.CANCEL);
        log_(name, '취소', slotId);
        applied = false;
      }
    }

    SpreadsheetApp.flush();
    return { ok: true, applied: applied, count: countApplied_(loadApps_(), slotId) };
  });
}

function apiUpdateExtra_(req) {
  var user = authUser_(req.token);
  rejectVisitor_(user);
  var name = user.name;
  var slotId = String(req.slotId || '');
  var slot = checkOpen_(slotId);
  var extra = cleanExtra_(req.extra, slot);

  return withLock_(function () {
    var app = findApp_(loadApps_(), slotId, name);
    if (!app || app.status === ST.CANCEL) {
      throw apiError_('NOT_APPLIED', '신청하지 않은 칸입니다. 화면을 새로 고쳐 주세요.');
    }
    sheet_(TAB.APPLY).getRange(app.row, 5, 1, 4).setValues(
      [[extra.car, extra.meal, extra.teams, extra.memo]]);
    log_(name, '정보수정', slotId);
    return { ok: true };
  });
}

/* ---------- setAssign (관리자) ---------- */

/**
 * 관리자가 앱에서 신청자를 확정하거나 확정을 풉니다.
 * 시트의 배정 체크박스와 같은 일을 하며, 신청 탭의 "상태" 열을 바꿉니다.
 * 필요 인원이 찬 칸에는 더 확정하지 않습니다.
 *
 * 신청하지 않은 분(구두로 요청한 분 등)도 확정할 수 있습니다.
 * 이때는 신청 탭에 "배정" 상태로 새 줄을 만들고 메모에 "관리자가 추가"를 남깁니다.
 * 그렇게 넣은 분의 확정을 풀면 신청 목록에서도 빠집니다(취소).
 */
function apiSetAssign_(req) {
  var user = authUser_(req.token);
  if (user.role !== ROLE.ADMIN) {
    throw apiError_('FORBIDDEN', '관리자만 확정할 수 있습니다.');
  }
  var slotId = String(req.slotId || '');
  var target = String(req.name || '');
  var on = req.on === true;
  var extra = req.extra || {};

  var slot = null;
  loadSlots_().forEach(function (s) { if (s.id === slotId) slot = s; });
  if (!slot) throw apiError_('NOT_FOUND', '없는 칸입니다. 화면을 새로 고쳐 주세요.');

  withLock_(function () {
    var sh = sheet_(TAB.APPLY);
    var apps = loadApps_();
    var app = findApp_(apps, slotId, target);
    var applied = app && app.status !== ST.CANCEL;

    if (!on) {
      if (!applied || app.status !== ST.ASSIGN) return;
      // 관리자가 직접 넣은 분은 목록에서 빼고, 스스로 신청한 분은 "신청"으로 되돌립니다.
      var next = String(app.memo).trim() === ADMIN_ADDED ? ST.CANCEL : ST.APPLY;
      sh.getRange(app.row, 4).setValue(next);
      log_(target, '확정해제(앱:' + user.name + ')', slotId);
      return;
    }

    if (applied && app.status === ST.ASSIGN) return;

    // 신청하지 않은 분이면 명단에 있는지부터 확인합니다.
    var person = null;
    if (!applied) {
      user.roster.forEach(function (p) { if (p.name === target) person = p; });
      if (!person) throw apiError_('NOT_FOUND', target + ' 님은 명단에 없습니다.');
      if (person.role === ROLE.VISITOR) throw apiError_('FORBIDDEN', '방문하시는 분은 넣을 수 없습니다.');
    }

    var assigned = 0;
    apps.forEach(function (a) { if (a.slotId === slotId && a.status === ST.ASSIGN) assigned++; });
    if (slot.need > 0 && assigned >= slot.need) {
      throw apiError_('FULL', '필요 인원(' + slot.need + '명)이 모두 찼습니다. 다른 분의 확정을 먼저 풀어 주세요.');
    }

    if (applied) {
      sh.getRange(app.row, 4).setValue(ST.ASSIGN);
      log_(target, '확정(앱:' + user.name + ')', slotId);
      return;
    }

    // 신청하지 않은 분을 직접 넣습니다.
    var ex = cleanExtra_({ car: extra.car === true, meal: extra.meal, teams: 2 }, slot);
    var rowValues = [new Date(), ST.ASSIGN, ex.car, ex.meal, ex.teams, ADMIN_ADDED];
    if (app) {
      sh.getRange(app.row, 3, 1, 6).setValues([rowValues]);   // 예전에 취소했던 줄을 다시 씁니다.
    } else {
      sh.appendRow([slotId, target].concat(rowValues));
    }
    log_(target, '확정·직접추가(앱:' + user.name + ')', slotId);
  });

  // 바뀐 내용을 반영한 전체 자료를 돌려줍니다.
  return buildData_(authUser_(req.token));
}
