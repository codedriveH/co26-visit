/**
 * 순회 방문 신청 API (Cloudflare Workers + D1)
 *
 * 구글 Apps Script(apps-script/Api.gs)와 같은 요청·응답 형식을 씁니다.
 * 그래서 화면(docs/app.js)은 config.js의 API_URL만 바꾸면 그대로 동작합니다.
 *
 * 요청: POST, 본문은 text/plain으로 보내는 JSON, action 필드로 동작을 구분합니다.
 *   login / getData / toggle / updateExtra / setAssign
 */

const TOKEN_MS = 6 * 60 * 60 * 1000;      // 로그인 유지 6시간
const LOGIN_MAX_FAIL = 5;
const LOGIN_BLOCK_MS = 10 * 60 * 1000;    // 10분

const ST = { APPLY: '신청', ASSIGN: '배정', WAIT: '대기', CANCEL: '취소' };
const ROLE = { ADMIN: '관리자', VISITOR: '방문자' };
const ADMIN_ADDED = '관리자가 추가';
const PART_HELPER = '보조';
const ITEMS = ['오전봉사', '점심식사', '오후봉사', '저녁식사'];

// 화면이 올라가 있는 주소만 응답을 읽을 수 있게 합니다.
const ALLOWED_ORIGINS = [
  'https://co26-visit.pages.dev',
  'https://codedriveh.github.io'
];

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method === 'GET') {
      return json({ ok: true, message: '순회 방문 신청 API가 동작 중입니다.' }, cors);
    }
    if (request.method !== 'POST') return json({ ok: false, code: 'BAD_REQUEST', message: '잘못된 요청입니다.' }, cors, 405);

    let out;
    try {
      const text = await request.text();
      if (text.length > 20000) throw apiError('BAD_REQUEST', '요청이 너무 큽니다.');
      let req;
      try { req = JSON.parse(text); } catch (e) { throw apiError('BAD_REQUEST', '잘못된 요청입니다.'); }
      const db = env.DB;
      switch (req && req.action) {
        case 'login': out = await apiLogin(db, req); break;
        case 'getData': out = await apiGetData(db, req); break;
        case 'toggle': out = await apiToggle(db, req); break;
        case 'updateExtra': out = await apiUpdateExtra(db, req); break;
        case 'setAssign': out = await apiSetAssign(db, req); break;
        case 'opsGet': out = await opsGet(db, req); break;
        case 'opsSaveVisit': out = await opsSaveVisit(db, req); break;
        case 'opsNewVisit': out = await opsNewVisit(db, req); break;
        case 'opsSavePerson': out = await opsSavePerson(db, req); break;
        case 'opsDeletePerson': out = await opsDeletePerson(db, req); break;
        case 'opsSaveSlot': out = await opsSaveSlot(db, req); break;
        case 'opsDeleteSlot': out = await opsDeleteSlot(db, req); break;
        case 'opsExport': out = await opsExport(db, req); break;
        default: throw apiError('BAD_REQUEST', '알 수 없는 요청입니다.');
      }
    } catch (err) {
      if (err && err.apiCode) {
        out = { ok: false, code: err.apiCode, message: err.message };
      } else {
        console.error(err && err.stack ? err.stack : err);
        out = { ok: false, code: 'ERROR', message: '문제가 생겼습니다. 잠시 후 다시 시도해 주세요.' };
      }
    }
    return json(out, cors);
  }
};

function corsHeaders(origin, env) {
  const extra = String((env && env.EXTRA_ORIGINS) || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = ALLOWED_ORIGINS.includes(origin) || extra.includes(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const h = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
  if (ok) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

function json(obj, headers, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers)
  });
}

function apiError(code, message) {
  const err = new Error(message);
  err.apiCode = code;
  return err;
}

/* ---------- 도구 ---------- */

export function normName(s) {
  return String(s == null ? '' : s).replace(/\s+/g, '');
}

/** 숫자만 남기고 010 형식으로 맞춥니다. (+82 10..., 앞자리 0이 빠진 10... 도 처리) */
export function normPhone(s) {
  let d = String(s == null ? '' : s).replace(/\D/g, '');
  if (d.indexOf('82') === 0 && d.length >= 11) d = '0' + d.substring(2);
  if (d.length === 10 && d.indexOf('10') === 0) d = '0' + d;
  return d;
}

/** '01012345678' → '010-1234-5678' */
export function formatPhone(digits) {
  const d = normPhone(digits);
  if (d.length === 11) return d.substring(0, 3) + '-' + d.substring(3, 7) + '-' + d.substring(7);
  if (d.length === 10) return d.substring(0, 3) + '-' + d.substring(3, 6) + '-' + d.substring(6);
  return d;
}

/** 수식으로 해석될 수 있는 앞 글자를 떼어 냅니다. (시트로 내보낼 때를 대비) */
export function cleanText(s, maxLen) {
  let t = String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim();
  t = t.replace(/^[=+\-@\s]+/, '');
  return t.substring(0, maxLen || 200);
}

export function dowOf(dateStr) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(dateStr));
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return ['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()];
}

function timeMinutes(text) {
  const m = /(\d{1,2}):(\d{2})/.exec(String(text));
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}

function isService(slot) { return String(slot.item).indexOf('봉사') >= 0; }
function isDinner(slot) { return String(slot.item).indexOf('식사') >= 0; }

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomToken() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

/** 한국 시각으로 'M월 d일(요일) 오후 h:mm' */
export function deadlineText(iso) {
  const t = Date.parse(iso);
  if (isNaN(t)) return '';
  const k = new Date(t + 9 * 3600 * 1000);   // KST (서머타임 없음)
  const y = k.getUTCFullYear(), mo = k.getUTCMonth() + 1, d = k.getUTCDate();
  const h = k.getUTCHours(), mi = k.getUTCMinutes();
  const dow = dowOf(y + '-' + mo + '-' + d);
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return mo + '월 ' + d + '일(' + dow + ') ' + ampm + ' ' + h12 + ':' + String(mi).padStart(2, '0');
}

/* ---------- 데이터베이스 읽기 ---------- */

async function activeVisit(db) {
  const v = await db.prepare('SELECT * FROM visits WHERE active = 1 ORDER BY created_at DESC LIMIT 1').first();
  if (!v) throw apiError('NO_VISIT', '진행 중인 방문 일정이 없습니다. 관리자에게 문의해 주세요.');
  return visitInfo(v);
}

function visitInfo(v) {
  const deadline = v.deadline || '';
  const dl = Date.parse(deadline);
  let visitors = [];
  try { visitors = JSON.parse(v.visitors || '[]'); } catch (e) { visitors = []; }
  return {
    id: v.id,
    title: v.title,
    start: v.start_date || '',
    end: v.end_date || '',
    visitors: Array.isArray(visitors) ? visitors.map(String) : [],
    deadline: deadline,
    accepting: v.accepting !== 0,
    // 신청을 받지 않거나 마감 시각이 지나면 마감
    closed: v.accepting === 0 || (!isNaN(dl) && Date.now() > dl),
    published: v.published === 1,
    active: v.active === 1
  };
}

async function loadRoster(db) {
  const r = await db.prepare('SELECT name, phone, gender, role FROM people ORDER BY ord, rowid').all();
  return r.results.map(p => ({
    name: p.name, key: normName(p.name), phone: normPhone(p.phone), gender: p.gender, role: p.role
  }));
}

function compareSlots(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  let ia = ITEMS.indexOf(a.item), ib = ITEMS.indexOf(b.item);
  if (ia < 0) ia = 9;
  if (ib < 0) ib = 9;
  if (ia !== ib) return ia - ib;
  const ma = timeMinutes(a.time), mb = timeMinutes(b.time);
  if (ma !== mb) return ma - mb;
  if (a.time !== b.time) return a.time < b.time ? -1 : 1;
  return a.order - b.order;
}

async function loadSlots(db, visitId) {
  const r = await db.prepare('SELECT * FROM slots WHERE visit_id = ? ORDER BY ord').bind(visitId).all();
  const out = r.results.map(s => ({
    id: s.id, date: s.date, dow: dowOf(s.date), item: s.item, team: s.team || '공통',
    time: s.time,
    // 화면에는 "장소 · 인도 ○○○" 한 줄로 보냅니다. (구글 서버와 같은 모양)
    place: [s.place, s.leader ? '인도 ' + s.leader : ''].filter(Boolean).join(' · '),
    rawPlace: s.place, leader: s.leader,
    need: Number(s.need) || 0, open: s.open === 1,
    prefer: s.prefer, order: s.ord
  }));
  out.sort(compareSlots);
  return out;
}

async function loadApps(db, visitId) {
  const r = await db.prepare('SELECT * FROM apps WHERE visit_id = ? ORDER BY id').bind(visitId).all();
  return r.results.map(a => ({
    id: a.id, slotId: a.slot_id, name: a.name, time: a.applied_at,
    status: a.status || ST.APPLY, car: a.car, meal: a.meal,
    teams: a.teams === '' || a.teams == null ? '' : (Number(a.teams) || ''),
    memo: a.memo, part: a.part, order: Number(a.ord) || 0
  }));
}

async function log(db, name, action, slotId) {
  await db.prepare('INSERT INTO logs (name, action, slot_id) VALUES (?, ?, ?)').bind(name, action, slotId || '').run();
}

/* ---------- 로그인 ---------- */

async function apiLogin(db, req) {
  const nameKey = normName(req.name).substring(0, 30);
  const phone = normPhone(String(req.phone || '').substring(0, 30));
  if (!nameKey || !phone) throw apiError('BAD_REQUEST', '이름과 휴대폰 번호를 모두 입력해 주세요.');

  const now = Date.now();
  const failKey = 'fail_' + (await sha256Hex(nameKey)).substring(0, 40);
  const failRow = await db.prepare('SELECT count, expires FROM login_fails WHERE key = ?').bind(failKey).first();
  let fails = failRow && failRow.expires > now ? failRow.count : 0;
  if (fails >= LOGIN_MAX_FAIL) {
    throw apiError('BLOCKED', '여러 번 틀려서 잠시 막혔습니다. 10분 뒤에 다시 시도해 주세요.');
  }

  const roster = await loadRoster(db);
  const found = roster.find(p => p.key === nameKey && p.phone && p.phone === phone);

  if (!found) {
    fails++;
    await db.prepare('INSERT INTO login_fails (key, count, expires) VALUES (?, ?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET count = excluded.count, expires = excluded.expires')
      .bind(failKey, fails, now + LOGIN_BLOCK_MS).run();
    if (fails >= LOGIN_MAX_FAIL) {
      throw apiError('BLOCKED', '여러 번 틀려서 잠시 막혔습니다. 10분 뒤에 다시 시도해 주세요.');
    }
    throw apiError('NOT_FOUND', '이름이나 휴대폰 번호가 명단과 다릅니다. 다시 확인해 주세요. (' + fails + '/' + LOGIN_MAX_FAIL + ')');
  }

  const token = randomToken();
  await db.batch([
    db.prepare('DELETE FROM login_fails WHERE key = ? OR expires < ?').bind(failKey, now),
    db.prepare('DELETE FROM sessions WHERE expires < ?').bind(now),
    db.prepare('INSERT INTO sessions (token, name, expires) VALUES (?, ?, ?)').bind(token, found.name, now + TOKEN_MS),
    db.prepare('INSERT INTO logs (name, action, slot_id) VALUES (?, ?, ?)').bind(found.name, '로그인', '')
  ]);
  return { ok: true, token: token, name: found.name };
}

/** 토큰으로 본인을 확인합니다. 화면이 보낸 이름은 쓰지 않습니다. */
async function authUser(db, token) {
  token = String(token || '');
  const row = /^[0-9a-f]{64}$/.test(token)
    ? await db.prepare('SELECT name, expires FROM sessions WHERE token = ?').bind(token).first()
    : null;
  if (!row || row.expires < Date.now()) throw apiError('AUTH', '로그인 시간이 지났습니다. 다시 로그인해 주세요.');
  const roster = await loadRoster(db);
  const me = roster.find(p => p.name === row.name);
  if (!me) throw apiError('AUTH', '명단에서 찾을 수 없습니다. 다시 로그인해 주세요.');
  return { name: me.name, role: me.role, roster: roster };
}

/** 순회 감독자 부부: 방문 회차에 고른 순서(없으면 명단의 방문자 순서)대로 두 명씩 묶습니다. */
function visitorCouples(roster, visit) {
  const v = visit && visit.visitors.length ? visit.visitors : roster.filter(p => p.role === ROLE.VISITOR).map(p => p.name);
  const out = [];
  for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]]);
  return out;
}

/* ---------- getData ---------- */

async function apiGetData(db, req) {
  const user = await authUser(db, req.token);
  return buildData(db, user);
}

async function buildData(db, user) {
  const name = user.name;
  const isAdmin = user.role === ROLE.ADMIN;
  const isVisitor = user.role === ROLE.VISITOR;
  const visit = await activeVisit(db);
  const [slots, apps] = await Promise.all([loadSlots(db, visit.id), loadApps(db, visit.id)]);

  const person = {};
  user.roster.forEach(p => { person[p.name] = p; });
  const phoneOf = n => (person[n] && person[n].phone ? formatPhone(person[n].phone) : '');

  const counts = {}, mine = {}, bySlot = {}, totalAssign = {}, totalApply = {};
  for (const a of apps) {
    if (a.status === ST.CANCEL) continue;
    counts[a.slotId] = (counts[a.slotId] || 0) + 1;
    (bySlot[a.slotId] = bySlot[a.slotId] || []).push(a);
    totalApply[a.name] = (totalApply[a.name] || 0) + 1;
    if (a.status === ST.ASSIGN) totalAssign[a.name] = (totalAssign[a.name] || 0) + 1;
    if (a.name === name) {
      mine[a.slotId] = {
        status: a.status === ST.ASSIGN || a.status === ST.WAIT ? a.status : ST.APPLY,
        car: a.car !== '', meal: a.meal, teams: a.teams, memo: a.memo
      };
    }
  }

  const timeKey = a => { const t = Date.parse(a.time); return isNaN(t) ? 0 : t; };
  const outSlots = slots.map(s => {
    const list = (bySlot[s.id] || []).slice().sort((x, y) => timeKey(x) - timeKey(y));
    // 확정 현황의 차례: 보조는 맨 아래, 그 밖에는 "순서" → 신청 시각 순
    const ordered = list.filter(a => a.status === ST.ASSIGN)
      .map((a, i) => ({ a, i }))
      .sort((x, y) => {
        const hx = x.a.part === PART_HELPER ? 1 : 0, hy = y.a.part === PART_HELPER ? 1 : 0;
        if (hx !== hy) return hx - hy;
        const ox = x.a.order || 9999, oy = y.a.order || 9999;
        if (ox !== oy) return ox - oy;
        return x.i - y.i;
      })
      .map(o => o.a);
    const confirmed = ordered.map(a => {
      const c = { name: a.name, phone: phoneOf(a.name), car: a.car !== '', meal: a.meal, helper: a.part === PART_HELPER };
      if (isAdmin) c.memo = a.memo;
      return c;
    });
    const out = {
      id: s.id, date: s.date, dow: s.dow, item: s.item, team: s.team,
      time: s.time, place: s.place, open: s.open, need: s.need,
      count: counts[s.id] || 0, confirmed: confirmed
    };
    if (isAdmin) {
      out.applicants = list.map(a => ({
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
      }));
    }
    return out;
  });

  return {
    ok: true,
    name: name,
    role: user.role,
    isAdmin: isAdmin,
    isVisitor: isVisitor,
    slots: outSlots,
    mine: mine,
    couples: visitorCouples(user.roster, visit),
    ops: isAdmin ? true : undefined,     // 새 서버에만 있는 "운영" 기능
    visitTitle: visit.title,
    people: isAdmin ? user.roster.filter(p => p.role !== ROLE.VISITOR).map(p => ({ name: p.name, gender: p.gender })) : undefined,
    deadlineText: visit.deadline ? deadlineText(visit.deadline) : '',
    closed: visit.closed,
    published: visit.published
  };
}

/* ---------- toggle / updateExtra ---------- */

async function checkOpen(db, slotId) {
  const visit = await activeVisit(db);
  if (visit.closed || visit.published) {
    throw apiError('CLOSED', '신청이 마감되었습니다. 바꾸실 내용이 있으면 장로에게 연락해 주세요.');
  }
  const slots = await loadSlots(db, visit.id);
  const slot = slots.find(s => s.id === slotId);
  if (!slot) throw apiError('CLOSED', '없는 칸입니다. 화면을 새로 고쳐 주세요.');
  if (!slot.open) throw apiError('CLOSED', '이 칸은 지금 신청을 받지 않습니다.');
  return { visit, slot };
}

function cleanExtra(extra, slot) {
  extra = extra || {};
  const out = { car: '', meal: '', teams: '', memo: cleanText(extra.memo, 200) };
  if (isService(slot)) out.car = extra.car === true ? 'O' : '';
  if (isDinner(slot)) {
    out.meal = extra.meal === '집' || extra.meal === '외식' ? extra.meal : '';
    if (slot.team === '공통') out.teams = Number(extra.teams) === 2 ? '2' : '1';
  }
  return out;
}

async function findApp(db, visitId, slotId, name) {
  return db.prepare('SELECT id, status, memo FROM apps WHERE visit_id = ? AND slot_id = ? AND name = ?')
    .bind(visitId, slotId, name).first();
}

async function countApplied(db, visitId, slotId) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM apps WHERE visit_id = ? AND slot_id = ? AND status != ?')
    .bind(visitId, slotId, ST.CANCEL).first();
  return r ? r.n : 0;
}

function rejectVisitor(user) {
  if (user.role === ROLE.VISITOR) throw apiError('FORBIDDEN', '방문하시는 분은 신청하지 않으셔도 됩니다.');
}

/**
 * 신청 또는 취소.
 * want: 'on'(신청) / 'off'(취소). 없으면 지금 상태를 뒤집습니다.
 */
async function apiToggle(db, req) {
  const user = await authUser(db, req.token);
  rejectVisitor(user);
  const name = user.name;
  const slotId = String(req.slotId || '');
  const { visit, slot } = await checkOpen(db, slotId);
  const extra = cleanExtra(req.extra, slot);
  const want = req.want === 'on' ? true : (req.want === 'off' ? false : null);
  const now = new Date().toISOString();

  const app = await findApp(db, visit.id, slotId, name);
  let applied;
  if (!app || app.status === ST.CANCEL) {
    if (want === false) {
      applied = false;
    } else {
      // 처음 신청이면 새 줄, 예전에 취소했던 줄이면 다시 씁니다. (UNIQUE로 중복 줄이 생기지 않음)
      await db.prepare(
        'INSERT INTO apps (visit_id, slot_id, name, applied_at, status, car, meal, teams, memo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(visit_id, slot_id, name) DO UPDATE SET applied_at = excluded.applied_at, status = excluded.status, ' +
        'car = excluded.car, meal = excluded.meal, teams = excluded.teams, memo = excluded.memo WHERE apps.status = ?')
        .bind(visit.id, slotId, name, now, ST.APPLY, extra.car, extra.meal, extra.teams, extra.memo, ST.CANCEL).run();
      await log(db, name, '신청', slotId);
      applied = true;
    }
  } else if (app.status === ST.ASSIGN) {
    if (want === true) applied = true;
    else throw apiError('ASSIGNED', '이미 배정된 칸입니다. 취소하시려면 장로에게 연락해 주세요.');
  } else {
    // 신청 또는 대기
    if (want === true) {
      applied = true;
    } else {
      await db.prepare('UPDATE apps SET status = ? WHERE id = ? AND status IN (?, ?)')
        .bind(ST.CANCEL, app.id, ST.APPLY, ST.WAIT).run();
      await log(db, name, '취소', slotId);
      applied = false;
    }
  }
  return { ok: true, applied: applied, count: await countApplied(db, visit.id, slotId) };
}

async function apiUpdateExtra(db, req) {
  const user = await authUser(db, req.token);
  rejectVisitor(user);
  const slotId = String(req.slotId || '');
  const { visit, slot } = await checkOpen(db, slotId);
  const extra = cleanExtra(req.extra, slot);
  const r = await db.prepare('UPDATE apps SET car = ?, meal = ?, teams = ?, memo = ? WHERE visit_id = ? AND slot_id = ? AND name = ? AND status != ?')
    .bind(extra.car, extra.meal, extra.teams, extra.memo, visit.id, slotId, user.name, ST.CANCEL).run();
  if (!r.meta.changes) throw apiError('NOT_APPLIED', '신청하지 않은 칸입니다. 화면을 새로 고쳐 주세요.');
  await log(db, user.name, '정보수정', slotId);
  return { ok: true };
}

/* ---------- setAssign (관리자) ---------- */

/**
 * 관리자가 신청자를 확정하거나 확정을 풉니다. 필요 인원이 찬 칸에는 더 확정하지 않습니다.
 * 신청하지 않은 분도 확정할 수 있고, 이때 메모에 "관리자가 추가"를 남깁니다.
 * 그렇게 넣은 분의 확정을 풀면 목록에서도 빠집니다(취소).
 */
async function apiSetAssign(db, req) {
  const user = await authUser(db, req.token);
  if (user.role !== ROLE.ADMIN) throw apiError('FORBIDDEN', '관리자만 확정할 수 있습니다.');
  const slotId = String(req.slotId || '');
  const target = String(req.name || '');
  const on = req.on === true;
  const extra = req.extra || {};

  const visit = await activeVisit(db);
  const slot = (await loadSlots(db, visit.id)).find(s => s.id === slotId);
  if (!slot) throw apiError('NOT_FOUND', '없는 칸입니다. 화면을 새로 고쳐 주세요.');

  const app = await findApp(db, visit.id, slotId, target);
  const applied = app && app.status !== ST.CANCEL;

  if (!on) {
    if (applied && app.status === ST.ASSIGN) {
      // 관리자가 직접 넣은 분은 목록에서 빼고, 스스로 신청한 분은 "신청"으로 되돌립니다.
      const next = String(app.memo).trim() === ADMIN_ADDED ? ST.CANCEL : ST.APPLY;
      await db.prepare('UPDATE apps SET status = ? WHERE id = ?').bind(next, app.id).run();
      await log(db, target, '확정해제(앱:' + user.name + ')', slotId);
    }
    return buildData(db, await authUser(db, req.token));
  }

  if (applied && app.status === ST.ASSIGN) return buildData(db, user);

  if (!applied) {
    const person = user.roster.find(p => p.name === target);
    if (!person) throw apiError('NOT_FOUND', target + ' 님은 명단에 없습니다.');
    if (person.role === ROLE.VISITOR) throw apiError('FORBIDDEN', '방문하시는 분은 넣을 수 없습니다.');
  }

  // 필요 인원 확인과 확정을 한 문장으로 처리해서, 두 관리자가 동시에 눌러도 넘치지 않게 합니다.
  const room = '(? <= 0 OR (SELECT COUNT(*) FROM apps WHERE visit_id = ? AND slot_id = ? AND status = ?) < ?)';
  const roomArgs = [slot.need, visit.id, slotId, ST.ASSIGN, slot.need];
  let r;
  if (applied) {
    r = await db.prepare('UPDATE apps SET status = ? WHERE id = ? AND ' + room)
      .bind(ST.ASSIGN, app.id, ...roomArgs).run();
  } else {
    const ex = cleanExtra({ car: extra.car === true, meal: extra.meal, teams: 2 }, slot);
    if (app) {
      // 예전에 취소했던 줄을 다시 씁니다.
      r = await db.prepare('UPDATE apps SET applied_at = ?, status = ?, car = ?, meal = ?, teams = ?, memo = ? WHERE id = ? AND ' + room)
        .bind('', ST.ASSIGN, ex.car, ex.meal, ex.teams, ADMIN_ADDED, app.id, ...roomArgs).run();
    } else {
      r = await db.prepare('INSERT INTO apps (visit_id, slot_id, name, applied_at, status, car, meal, teams, memo) ' +
        'SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ' + room)
        .bind(visit.id, slotId, target, '', ST.ASSIGN, ex.car, ex.meal, ex.teams, ADMIN_ADDED, ...roomArgs).run();
    }
  }
  if (!r.meta.changes) {
    throw apiError('FULL', '필요 인원(' + slot.need + '명)이 모두 찼습니다. 다른 분의 확정을 먼저 풀어 주세요.');
  }
  await log(db, target, (applied ? '확정' : '확정·직접추가') + '(앱:' + user.name + ')', slotId);
  return buildData(db, await authUser(db, req.token));
}

/* ======================================================================
 * 운영 (관리자 전용): 방문 설정, 명단, 일정, 내보내기
 * 구글 시트에서 직접 고치던 일을 화면에서 합니다.
 * ==================================================================== */

const ITEM_SHORT = { '오전봉사': '오전', '점심식사': '점심', '오후봉사': '오후', '저녁식사': '저녁' };

async function requireAdmin(db, token) {
  const user = await authUser(db, token);
  if (user.role !== ROLE.ADMIN) throw apiError('FORBIDDEN', '관리자만 할 수 있습니다.');
  return user;
}

function isDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !isNaN(Date.parse(s + 'T00:00:00Z')); }

function addDays(dateStr, n) {
  const d = new Date(Date.parse(dateStr + 'T00:00:00Z') + n * 86400000);
  return d.toISOString().substring(0, 10);
}

function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

/** 칸ID: 'MMDD-오전-팀' (식사처럼 팀이 공통이면 'MMDD-점심'). 겹치면 뒤에 -2, -3 */
function makeSlotId(date, item, team, taken) {
  const base = date.substring(5, 7) + date.substring(8, 10) + '-' + (ITEM_SHORT[item] || item) +
    (team && team !== '공통' ? '-' + team : '');
  let id = base, n = 2;
  while (taken.has(id)) id = base + '-' + (n++);
  taken.add(id);
  return id;
}

/** 화면에서 받은 마감 시각 'yyyy-MM-ddTHH:mm'(한국 시각)을 ISO로 */
function kstToIso(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(local || ''));
  if (!m) return '';
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5])).toISOString();
}

/** ISO → 화면 입력칸용 'yyyy-MM-ddTHH:mm'(한국 시각) */
function isoToKst(iso) {
  const t = Date.parse(iso);
  if (isNaN(t)) return '';
  return new Date(t + 9 * 3600 * 1000).toISOString().substring(0, 16);
}

function cleanName(s) { return cleanText(s, 20).replace(/\s+/g, ''); }

/** 운영 화면에 필요한 자료 한 번에 */
async function opsGet(db, req) {
  const user = await requireAdmin(db, req.token);
  return opsData(db, user);
}

async function opsData(db, user) {
  const visit = await activeVisit(db);
  const [slots, counts, visitsRes] = await Promise.all([
    loadSlots(db, visit.id),
    db.prepare('SELECT slot_id, SUM(status != ?) AS applied, SUM(status = ?) AS assigned FROM apps WHERE visit_id = ? GROUP BY slot_id')
      .bind(ST.CANCEL, ST.ASSIGN, visit.id).all(),
    db.prepare('SELECT v.*, (SELECT COUNT(*) FROM apps a WHERE a.visit_id = v.id AND a.status = ?) AS assigned, ' +
      '(SELECT COUNT(*) FROM slots s WHERE s.visit_id = v.id) AS slot_count FROM visits v ORDER BY v.start_date DESC, v.created_at DESC')
      .bind(ST.ASSIGN).all()
  ]);
  const cnt = {};
  counts.results.forEach(c => { cnt[c.slot_id] = c; });
  const visits = visitsRes.results.map(v => {
    const i = visitInfo(v);
    return { id: i.id, title: i.title, start: i.start, end: i.end, active: i.active, assigned: v.assigned, slots: v.slot_count };
  });
  return {
    ok: true,
    visit: {
      id: visit.id, title: visit.title, start: visit.start, end: visit.end, visitors: visit.visitors,
      deadline: isoToKst(visit.deadline), deadlineText: visit.deadline ? deadlineText(visit.deadline) : '',
      accepting: visit.accepting, published: visit.published, closed: visit.closed
    },
    visits: visits,
    people: user.roster.map(p => ({ name: p.name, phone: formatPhone(p.phone), gender: p.gender, role: p.role })),
    slots: slots.map(s => ({
      id: s.id, date: s.date, dow: s.dow, item: s.item, team: s.team, time: s.time,
      place: s.rawPlace, leader: s.leader, need: s.need, open: s.open, prefer: s.prefer,
      applied: cnt[s.id] ? cnt[s.id].applied : 0, assigned: cnt[s.id] ? cnt[s.id].assigned : 0
    }))
  };
}

/** 방문 설정: 제목, 기간, 마감, 신청 받기, 결과 공개 */
async function opsSaveVisit(db, req) {
  const user = await requireAdmin(db, req.token);
  const visit = await activeVisit(db);
  const v = req.visit || {};
  const title = cleanText(v.title, 40) || visit.title;
  const start = v.start === undefined ? visit.start : String(v.start);
  const end = v.end === undefined ? visit.end : String(v.end);
  if ((start && !isDate(start)) || (end && !isDate(end))) throw apiError('BAD_REQUEST', '날짜 형식이 맞지 않습니다.');
  if (start && end && end < start) throw apiError('BAD_REQUEST', '끝나는 날이 시작일보다 앞입니다.');
  const deadline = v.deadline === undefined ? visit.deadline : (v.deadline ? kstToIso(v.deadline) : '');
  if (v.deadline && !deadline) throw apiError('BAD_REQUEST', '마감 시각 형식이 맞지 않습니다.');
  const accepting = v.accepting === undefined ? visit.accepting : v.accepting === true;
  const published = v.published === undefined ? visit.published : v.published === true;
  await db.prepare('UPDATE visits SET title = ?, start_date = ?, end_date = ?, deadline = ?, accepting = ?, published = ? WHERE id = ?')
    .bind(title, start, end, deadline, accepting ? 1 : 0, published ? 1 : 0, visit.id).run();
  await log(db, user.name, '방문설정', '');
  return opsData(db, user);
}

/**
 * 새 방문 시작: 회차를 만들고, 지난 방문 일정을 날짜만 옮겨 복사합니다.
 * 순회 감독자 부부(팀 이름)는 지난 방문의 부부 순서대로 새 부부로 바꿉니다.
 */
async function opsNewVisit(db, req) {
  const user = await requireAdmin(db, req.token);
  const v = req.visit || {};
  const start = String(v.start || ''), end = String(v.end || '');
  if (!isDate(start) || !isDate(end) || end < start) throw apiError('BAD_REQUEST', '방문 기간을 확인해 주세요.');
  const visitors = (Array.isArray(v.visitors) ? v.visitors : []).map(cleanName).filter(Boolean);
  if (visitors.length < 2 || visitors.length % 2) throw apiError('BAD_REQUEST', '순회 감독자 부부를 두 분씩 골라 주세요.');
  if (new Set(visitors).size !== visitors.length) throw apiError('BAD_REQUEST', '같은 분을 두 번 고르셨습니다.');
  const names = new Set(user.roster.map(p => p.name));
  const missing = visitors.filter(n => !names.has(n));
  if (missing.length) throw apiError('NOT_FOUND', missing.join(', ') + ' 님이 명단에 없습니다. 명단에 먼저 추가해 주세요.');

  const title = cleanText(v.title, 40) || (Number(start.substring(0, 4)) + '년 ' + Number(start.substring(5, 7)) + '월 순회 방문');
  let id = start.substring(0, 7), n = 2;
  while (await db.prepare('SELECT 1 FROM visits WHERE id = ?').bind(id).first()) id = start.substring(0, 7) + '-' + (n++);

  const stmts = [
    db.prepare('UPDATE visits SET active = 0'),
    db.prepare('INSERT INTO visits (id, title, start_date, end_date, visitors, deadline, accepting, published, active) VALUES (?, ?, ?, ?, ?, ?, 1, 0, 1)')
      .bind(id, title, start, end, JSON.stringify(visitors), ''),
    // 권한의 "방문자"도 새 부부로 바꿉니다. (관리자는 그대로)
    db.prepare('UPDATE people SET role = ? WHERE role = ?').bind('', ROLE.VISITOR)
  ];
  visitors.forEach(nm => stmts.push(db.prepare('UPDATE people SET role = ? WHERE name = ? AND role != ?').bind(ROLE.VISITOR, nm, ROLE.ADMIN)));

  let copied = 0;
  const fromId = String(v.copyFrom || '');
  if (fromId) {
    const from = await db.prepare('SELECT * FROM visits WHERE id = ?').bind(fromId).first();
    if (!from) throw apiError('NOT_FOUND', '복사할 방문을 찾을 수 없습니다.');
    const fromInfo = visitInfo(from);
    const old = await loadSlots(db, fromId);
    const fromStart = fromInfo.start || (old[0] && old[0].date) || start;
    const shift = daysBetween(fromStart, start);
    const teamMap = {};
    fromInfo.visitors.forEach((nm, i) => { if (visitors[i]) teamMap[nm] = visitors[i]; });
    const taken = new Set();
    old.forEach((s, i) => {
      const date = addDays(s.date, shift);
      const team = teamMap[s.team] || s.team;
      const sid = makeSlotId(date, s.item, team, taken);
      stmts.push(db.prepare('INSERT INTO slots (visit_id, id, date, item, team, time, place, leader, need, open, prefer, ord) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, sid, date, s.item, team, s.time, s.rawPlace, '', s.need, 1, s.prefer, i + 1));
      copied++;
    });
  }
  stmts.push(db.prepare('INSERT INTO logs (name, action, slot_id) VALUES (?, ?, ?)').bind(user.name, '새방문:' + id, ''));
  await db.batch(stmts);   // 한꺼번에 처리 (중간에 실패하면 아무것도 바뀌지 않음)
  const out = await opsData(db, await authUser(db, req.token));
  out.copied = copied;
  return out;
}

/** 명단 추가·수정. orig가 있으면 그 사람을 고칩니다. 이름을 바꾸면 신청 기록도 함께 바꿉니다. */
async function opsSavePerson(db, req) {
  const user = await requireAdmin(db, req.token);
  const p = req.person || {};
  const orig = cleanName(p.orig);
  const name = cleanName(p.name);
  const phone = normPhone(p.phone);
  const gender = p.gender === '형제' || p.gender === '자매' ? p.gender : '';
  const role = p.role === ROLE.ADMIN || p.role === ROLE.VISITOR ? p.role : '';
  if (!name) throw apiError('BAD_REQUEST', '이름을 입력해 주세요.');
  if (!/^01\d{8,9}$/.test(phone)) throw apiError('BAD_REQUEST', '휴대폰 번호를 확인해 주세요. (예: 010-1234-5678)');
  if (orig === user.name && role !== ROLE.ADMIN) throw apiError('FORBIDDEN', '본인의 관리자 권한은 뺄 수 없습니다.');

  const exists = await db.prepare('SELECT name FROM people WHERE name = ?').bind(name).first();
  if (exists && name !== orig) throw apiError('DUPLICATE', name + ' 님은 이미 명단에 있습니다. 동명이인이면 이름 뒤에 구별할 글자를 붙여 주세요. (예: ' + name + 'A)');

  if (!orig) {
    const ord = await db.prepare('SELECT COALESCE(MAX(ord), 0) + 1 AS n FROM people').first();
    await db.prepare('INSERT INTO people (name, phone, gender, role, ord) VALUES (?, ?, ?, ?, ?)')
      .bind(name, phone, gender, role, ord.n).run();
    await log(db, user.name, '명단추가:' + name, '');
  } else {
    const before = await db.prepare('SELECT name FROM people WHERE name = ?').bind(orig).first();
    if (!before) throw apiError('NOT_FOUND', '명단에서 찾을 수 없습니다. 새로 고쳐 주세요.');
    const stmts = [db.prepare('UPDATE people SET name = ?, phone = ?, gender = ?, role = ? WHERE name = ?').bind(name, phone, gender, role, orig)];
    if (name !== orig) {
      // 이름이 바뀌면 신청 기록, 로그인, 칸의 팀 이름(순회 감독자), 인도자도 함께 바꿉니다.
      stmts.push(db.prepare('UPDATE apps SET name = ? WHERE name = ?').bind(name, orig));
      stmts.push(db.prepare('UPDATE sessions SET name = ? WHERE name = ?').bind(name, orig));
      stmts.push(db.prepare('UPDATE slots SET team = ? WHERE team = ?').bind(name, orig));
      stmts.push(db.prepare('UPDATE slots SET leader = ? WHERE leader = ?').bind(name, orig));
      const vs = await db.prepare('SELECT id, visitors FROM visits').all();
      vs.results.forEach(v => {
        const list = visitInfo(v).visitors;
        if (list.includes(orig)) {
          stmts.push(db.prepare('UPDATE visits SET visitors = ? WHERE id = ?').bind(JSON.stringify(list.map(x => (x === orig ? name : x))), v.id));
        }
      });
    }
    stmts.push(db.prepare('INSERT INTO logs (name, action, slot_id) VALUES (?, ?, ?)').bind(user.name, '명단수정:' + orig + (name !== orig ? '→' + name : ''), ''));
    await db.batch(stmts);
  }
  return opsData(db, await authUser(db, req.token));
}

/** 명단에서 빼기. 이번 방문에 확정된 칸이 있으면 먼저 확정을 풀어야 합니다. */
async function opsDeletePerson(db, req) {
  const user = await requireAdmin(db, req.token);
  const name = cleanName(req.name);
  if (name === user.name) throw apiError('FORBIDDEN', '본인은 명단에서 뺄 수 없습니다.');
  const visit = await activeVisit(db);
  const assigned = await db.prepare('SELECT COUNT(*) AS n FROM apps WHERE visit_id = ? AND name = ? AND status = ?')
    .bind(visit.id, name, ST.ASSIGN).first();
  if (assigned.n > 0) throw apiError('ASSIGNED', name + ' 님은 이번 방문에 확정된 칸이 ' + assigned.n + '개 있습니다. "확정 관리"에서 먼저 풀어 주세요.');
  if (visit.visitors.includes(name)) throw apiError('FORBIDDEN', '이번 방문의 순회 감독자 부부는 뺄 수 없습니다.');
  await db.batch([
    db.prepare('UPDATE apps SET status = ? WHERE visit_id = ? AND name = ? AND status != ?').bind(ST.CANCEL, visit.id, name, ST.CANCEL),
    db.prepare('DELETE FROM sessions WHERE name = ?').bind(name),
    db.prepare('DELETE FROM people WHERE name = ?').bind(name),
    db.prepare('INSERT INTO logs (name, action, slot_id) VALUES (?, ?, ?)').bind(user.name, '명단삭제:' + name, '')
  ]);
  return opsData(db, await authUser(db, req.token));
}

/** 일정 칸 추가·수정 */
async function opsSaveSlot(db, req) {
  const user = await requireAdmin(db, req.token);
  const visit = await activeVisit(db);
  const s = req.slot || {};
  const date = String(s.date || '');
  const item = ITEMS.includes(s.item) ? s.item : '';
  if (!isDate(date)) throw apiError('BAD_REQUEST', '날짜를 확인해 주세요.');
  if (!item) throw apiError('BAD_REQUEST', '항목(오전 봉사, 점심 식사 등)을 골라 주세요.');
  const team = cleanName(s.team) || '공통';
  const time = cleanText(s.time, 10);
  if (time && timeMinutes(time) < 0) throw apiError('BAD_REQUEST', '시간은 9:45 또는 13:45처럼 적어 주세요.');
  const place = cleanText(s.place, 60);
  const leader = cleanName(s.leader);
  const need = Math.max(0, Math.min(30, Math.floor(Number(s.need) || 0)));
  const open = s.open !== false;
  const prefer = s.prefer === '형제' || s.prefer === '자매' ? s.prefer : '';

  if (s.id) {
    const r = await db.prepare('UPDATE slots SET date = ?, item = ?, team = ?, time = ?, place = ?, leader = ?, need = ?, open = ?, prefer = ? WHERE visit_id = ? AND id = ?')
      .bind(date, item, team, time, place, leader, need, open ? 1 : 0, prefer, visit.id, String(s.id)).run();
    if (!r.meta.changes) throw apiError('NOT_FOUND', '없는 칸입니다. 새로 고쳐 주세요.');
    await log(db, user.name, '일정수정', String(s.id));
  } else {
    const rows = await db.prepare('SELECT id FROM slots WHERE visit_id = ?').bind(visit.id).all();
    const taken = new Set(rows.results.map(r => r.id));
    const id = makeSlotId(date, item, team, taken);
    const ord = await db.prepare('SELECT COALESCE(MAX(ord), 0) + 1 AS n FROM slots WHERE visit_id = ?').bind(visit.id).first();
    await db.prepare('INSERT INTO slots (visit_id, id, date, item, team, time, place, leader, need, open, prefer, ord) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(visit.id, id, date, item, team, time, place, leader, need, open ? 1 : 0, prefer, ord.n).run();
    await log(db, user.name, '일정추가', id);
  }
  return opsData(db, user);
}

/** 일정 칸 지우기. 확정된 분이 있으면 먼저 풀어야 합니다. 신청 기록도 함께 지웁니다. */
async function opsDeleteSlot(db, req) {
  const user = await requireAdmin(db, req.token);
  const visit = await activeVisit(db);
  const id = String(req.id || '');
  const a = await db.prepare('SELECT SUM(status = ?) AS assigned, SUM(status != ?) AS applied FROM apps WHERE visit_id = ? AND slot_id = ?')
    .bind(ST.ASSIGN, ST.CANCEL, visit.id, id).first();
  if (a && a.assigned > 0) throw apiError('ASSIGNED', '확정된 분이 ' + a.assigned + '명 있습니다. "확정 관리"에서 먼저 풀어 주세요.');
  await db.batch([
    db.prepare('DELETE FROM apps WHERE visit_id = ? AND slot_id = ?').bind(visit.id, id),
    db.prepare('DELETE FROM slots WHERE visit_id = ? AND id = ?').bind(visit.id, id),
    db.prepare('INSERT INTO logs (name, action, slot_id) VALUES (?, ?, ?)').bind(user.name, '일정삭제', id)
  ]);
  return opsData(db, user);
}

/** 내보내기용 전체 자료 (지난 방문도 가능) */
async function opsExport(db, req) {
  const user = await requireAdmin(db, req.token);
  const visitId = String(req.visitId || '') || (await activeVisit(db)).id;
  const v = await db.prepare('SELECT * FROM visits WHERE id = ?').bind(visitId).first();
  if (!v) throw apiError('NOT_FOUND', '방문을 찾을 수 없습니다.');
  const visit = visitInfo(v);
  const [slots, apps] = await Promise.all([loadSlots(db, visitId), loadApps(db, visitId)]);
  await log(db, user.name, '내보내기:' + visitId, '');
  return {
    ok: true,
    visit: { id: visit.id, title: visit.title, start: visit.start, end: visit.end, visitors: visit.visitors },
    people: user.roster.map(p => ({ name: p.name, phone: formatPhone(p.phone), gender: p.gender, role: p.role })),
    slots: slots.map(s => ({ id: s.id, date: s.date, dow: s.dow, item: s.item, team: s.team, time: s.time, place: s.rawPlace, leader: s.leader, need: s.need, open: s.open })),
    apps: apps.map(a => ({ slotId: a.slotId, name: a.name, time: a.time, status: a.status, car: a.car !== '', meal: a.meal, teams: a.teams, memo: a.memo, helper: a.part === PART_HELPER, order: a.order }))
  };
}
