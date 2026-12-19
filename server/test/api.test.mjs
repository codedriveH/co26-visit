// 서버 API 시험 (가짜 자료 test/fixture.sql 기준)
// 실행: npm test  (로컬 서버를 띄우고 이 시험을 돌립니다)
import test from 'node:test';
import assert from 'node:assert/strict';

const URL_ = process.env.API || 'http://127.0.0.1:8787';

async function call(action, body = {}, origin = 'https://co26-visit.pages.dev') {
  const res = await fetch(URL_, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8', Origin: origin },
    body: JSON.stringify(Object.assign({ action }, body))
  });
  const data = await res.json();
  data._acao = res.headers.get('access-control-allow-origin');
  return data;
}
const login = (name, phone) => call('login', { name, phone });

let admin, user, user2, visitor;

test('GET 은 동작 중 메시지', async () => {
  const r = await (await fetch(URL_)).json();
  assert.equal(r.ok, true);
});

test('로그인: 틀린 번호는 실패, 5번 틀리면 막힘', async () => {
  for (let i = 1; i <= 4; i++) {
    const r = await login('전도삼', '010-9999-9999');
    assert.equal(r.code, 'NOT_FOUND');
    assert.match(r.message, new RegExp('\\(' + i + '/5\\)'));
  }
  assert.equal((await login('전도삼', '010-9999-9999')).code, 'BLOCKED');
  assert.equal((await login('전도삼', '010-0000-0004')).code, 'BLOCKED', '막힌 동안은 맞는 번호도 막힘');
});

test('로그인: 이름 띄어쓰기·번호 형식이 달라도 됨', async () => {
  admin = await login('관리 일', '010-0000-0001');
  user = await login('전도일', '+82 10 0000 0002');
  user2 = await login('전도이', '1000000003');
  visitor = await login('방문남', '01000001001');
  for (const r of [admin, user, user2, visitor]) {
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.match(r.token, /^[0-9a-f]{64}$/);
  }
  assert.equal(admin.name, '관리일');
});

test('허용된 주소만 응답을 읽을 수 있음 (CORS)', async () => {
  assert.equal((await call('getData', { token: user.token }))._acao, 'https://co26-visit.pages.dev');
  assert.equal((await call('getData', { token: user.token }, 'https://codedriveh.github.io'))._acao, 'https://codedriveh.github.io');
  assert.equal((await call('getData', { token: user.token }, 'https://evil.example'))._acao, null);
});

test('토큰이 없거나 틀리면 AUTH', async () => {
  assert.equal((await call('getData', { token: 'x' })).code, 'AUTH');
  assert.equal((await call('getData', { token: 'a'.repeat(64) })).code, 'AUTH');
});

test('getData: 일반 전도인에게는 신청자 목록·메모·명단이 없음', async () => {
  const d = await call('getData', { token: user.token });
  assert.equal(d.ok, true);
  assert.equal(d.isAdmin, false);
  assert.equal(d.people, undefined);
  assert.deepEqual(d.couples, [['방문남', '방문여']]);
  assert.deepEqual(d.slots.map(s => s.id), ['0101-오전-방문남', '0101-오전-방문여', '0101-점심', '0101-오후-방문남']);
  assert.equal(d.slots[0].applicants, undefined);
  assert.equal(d.slots[0].dow, '목');
  assert.equal(d.deadlineText, '12월 31일(목) 오후 11:59', '마감은 한국 시각으로 표시');
});

test('신청 → 내 신청에 보임 → 정보 수정 → 취소', async () => {
  let r = await call('toggle', { token: user.token, slotId: '0101-오전-방문남', want: 'on', extra: { car: true, memo: '=늦을 수 있음' } });
  assert.equal(r.ok, true); assert.equal(r.applied, true); assert.equal(r.count, 1);
  r = await call('toggle', { token: user.token, slotId: '0101-오전-방문남', want: 'on' });
  assert.equal(r.applied, true); assert.equal(r.count, 1, '두 번 눌러도 한 줄');
  let d = await call('getData', { token: user.token });
  assert.deepEqual(d.mine['0101-오전-방문남'], { status: '신청', car: true, meal: '', teams: '', memo: '늦을 수 있음' });

  r = await call('updateExtra', { token: user.token, slotId: '0101-오전-방문남', extra: { car: false, memo: '바뀜' } });
  assert.equal(r.ok, true);
  d = await call('getData', { token: user.token });
  assert.equal(d.mine['0101-오전-방문남'].car, false);
  assert.equal(d.mine['0101-오전-방문남'].memo, '바뀜');

  r = await call('toggle', { token: user.token, slotId: '0101-오전-방문남', want: 'off' });
  assert.equal(r.applied, false); assert.equal(r.count, 0);
  r = await call('updateExtra', { token: user.token, slotId: '0101-오전-방문남', extra: {} });
  assert.equal(r.code, 'NOT_APPLIED');
  r = await call('toggle', { token: user.token, slotId: '0101-오전-방문남' });
  assert.equal(r.applied, true, '취소한 칸을 다시 신청');
});

test('식사 칸: 식사 방식과 팀 수', async () => {
  const r = await call('toggle', { token: user2.token, slotId: '0101-점심', want: 'on', extra: { meal: '집', teams: 2, car: true } });
  assert.equal(r.ok, true);
  const d = await call('getData', { token: user2.token });
  assert.deepEqual(d.mine['0101-점심'], { status: '신청', car: false, meal: '집', teams: 2, memo: '' });
});

test('닫힌 칸, 없는 칸, 방문자는 신청 불가', async () => {
  assert.equal((await call('toggle', { token: user.token, slotId: '0101-오후-방문남' })).code, 'CLOSED');
  assert.equal((await call('toggle', { token: user.token, slotId: '없는칸' })).code, 'CLOSED');
  assert.equal((await call('toggle', { token: visitor.token, slotId: '0101-오전-방문여' })).code, 'FORBIDDEN');
});

test('관리자: 신청자 목록과 메모가 보임', async () => {
  const d = await call('getData', { token: admin.token });
  assert.equal(d.isAdmin, true);
  assert.deepEqual(d.people.map(p => p.name), ['관리일', '전도일', '전도이', '전도삼'], '방문자는 빠짐');
  const s = d.slots.find(x => x.id === '0101-오전-방문남');
  assert.equal(s.applicants.length, 1);
  assert.equal(s.applicants[0].name, '전도일');
  assert.equal(s.applicants[0].phone, '010-0000-0002');
});

test('확정: 일반 전도인은 못 함, 관리자는 확정·직접 추가, 인원 차면 FULL', async () => {
  assert.equal((await call('setAssign', { token: user.token, slotId: '0101-오전-방문남', name: '전도일', on: true })).code, 'FORBIDDEN');

  let d = await call('setAssign', { token: admin.token, slotId: '0101-오전-방문남', name: '전도일', on: true });
  assert.equal(d.ok, true, JSON.stringify(d));
  let s = d.slots.find(x => x.id === '0101-오전-방문남');
  assert.deepEqual(s.confirmed.map(c => c.name), ['전도일']);
  assert.equal(s.confirmed[0].phone, '010-0000-0002');

  d = await call('setAssign', { token: admin.token, slotId: '0101-오전-방문남', name: '전도삼', on: true });
  s = d.slots.find(x => x.id === '0101-오전-방문남');
  // 순서 열이 비어 있으면 신청 시각 순이고, 직접 추가한 분(신청 시각 없음)이 먼저 옵니다. (구글 서버와 같음)
  assert.deepEqual(s.confirmed.map(c => c.name), ['전도삼', '전도일']);
  assert.equal(s.applicants.find(a => a.name === '전도삼').memo, '관리자가 추가');

  assert.equal((await call('setAssign', { token: admin.token, slotId: '0101-오전-방문남', name: '전도이', on: true })).code, 'FULL');
  assert.equal((await call('setAssign', { token: admin.token, slotId: '0101-오전-방문남', name: '없는사람', on: true })).code, 'NOT_FOUND');
  assert.equal((await call('setAssign', { token: admin.token, slotId: '0101-오전-방문여', name: '방문여', on: true })).code, 'FORBIDDEN');

  // 일반 전도인 화면에도 확정자가 바로 보이고, 메모는 안 보임
  const u = await call('getData', { token: user2.token });
  const us = u.slots.find(x => x.id === '0101-오전-방문남');
  assert.deepEqual(us.confirmed.map(c => c.name), ['전도삼', '전도일']);
  assert.equal(us.confirmed[0].memo, undefined);
  assert.equal(us.confirmed[1].phone, '010-0000-0002');

  // 확정된 본인은 취소 불가
  assert.equal((await call('toggle', { token: user.token, slotId: '0101-오전-방문남', want: 'off' })).code, 'ASSIGNED');
  const mine = (await call('getData', { token: user.token })).mine['0101-오전-방문남'];
  assert.equal(mine.status, '배정');
});

test('확정 해제: 직접 추가한 분은 목록에서 빠지고, 신청한 분은 신청으로 돌아감', async () => {
  let d = await call('setAssign', { token: admin.token, slotId: '0101-오전-방문남', name: '전도삼', on: false });
  let s = d.slots.find(x => x.id === '0101-오전-방문남');
  assert.equal(s.applicants.some(a => a.name === '전도삼'), false);
  d = await call('setAssign', { token: admin.token, slotId: '0101-오전-방문남', name: '전도일', on: false });
  s = d.slots.find(x => x.id === '0101-오전-방문남');
  assert.equal(s.applicants.find(a => a.name === '전도일').status, '신청');
  assert.equal(s.confirmed.length, 0);
});

test('동시에 여러 명을 확정해도 필요 인원을 넘지 않음', async () => {
  const names = ['관리일', '전도일', '전도이', '전도삼'];
  await Promise.all(names.map(n => call('setAssign', { token: admin.token, slotId: '0101-오전-방문여', name: n, on: true })));
  const d = await call('getData', { token: admin.token });
  const s = d.slots.find(x => x.id === '0101-오전-방문여');
  assert.equal(s.confirmed.length, 2);
});

test('잘못된 요청', async () => {
  assert.equal((await call('nope')).code, 'BAD_REQUEST');
  const res = await fetch(URL_, { method: 'POST', body: '{깨진' });
  assert.equal((await res.json()).code, 'BAD_REQUEST');
});
