// 운영(관리자) 기능 시험. api.test.mjs 다음에 돌립니다. (가짜 자료)
import test from 'node:test';
import assert from 'node:assert/strict';

const URL_ = process.env.API || 'http://127.0.0.1:8787';
async function call(action, body = {}) {
  const res = await fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: 'https://co26-visit.pages.dev' },
    body: JSON.stringify(Object.assign({ action }, body)) });
  return res.json();
}
let admin, user;

test('준비: 로그인', async () => {
  admin = (await call('login', { name: '관리일', phone: '010-0000-0001' })).token;
  user = (await call('login', { name: '전도이', phone: '010-0000-0003' })).token;
  assert.ok(admin && user);
});

test('일반 전도인은 운영 기능을 못 씀, getData에 ops 표시도 없음', async () => {
  assert.equal((await call('opsGet', { token: user })).code, 'FORBIDDEN');
  assert.equal((await call('opsSavePerson', { token: user, person: { name: '새사람', phone: '01011112222' } })).code, 'FORBIDDEN');
  assert.equal((await call('getData', { token: user })).ops, undefined);
  assert.equal((await call('getData', { token: admin })).ops, true);
});

test('opsGet: 방문·명단·일정·신청 수', async () => {
  const d = await call('opsGet', { token: admin });
  assert.equal(d.ok, true);
  assert.equal(d.visit.title, '테스트 방문');
  assert.deepEqual(d.visit.visitors, ['방문남', '방문여']);
  assert.equal(d.visit.deadline, '2099-12-31T23:59', '마감은 한국 시각으로');
  assert.equal(d.people.length, 6);
  const s = d.slots.find(x => x.id === '0101-오전-방문남');
  assert.equal(s.leader, '관리일');
  assert.equal(s.place, '전시대 (왕국회관)');
  assert.equal(typeof s.applied, 'number');
});

test('getData의 장소에는 인도자가 붙어 나옴 (구글 서버와 같은 모양)', async () => {
  const d = await call('getData', { token: user });
  assert.equal(d.slots[0].place, '전시대 (왕국회관) · 인도 관리일');
  assert.equal(d.slots[2].place, '');
});

test('방문 설정: 신청 받기 끄면 신청 불가, 다시 켜면 가능', async () => {
  let d = await call('opsSaveVisit', { token: admin, visit: { accepting: false } });
  assert.equal(d.visit.accepting, false);
  assert.equal(d.visit.closed, true);
  assert.equal((await call('getData', { token: user })).closed, true);
  assert.equal((await call('toggle', { token: user, slotId: '0101-점심', want: 'on' })).code, 'CLOSED');
  d = await call('opsSaveVisit', { token: admin, visit: { accepting: true, deadline: '2099-06-01T21:00', title: '바뀐 제목' } });
  assert.equal(d.visit.deadline, '2099-06-01T21:00');
  assert.equal(d.visit.deadlineText, '6월 1일(월) 오후 9:00');
  assert.equal(d.visit.title, '바뀐 제목');
  assert.equal((await call('opsSaveVisit', { token: admin, visit: { deadline: '아무거나' } })).code, 'BAD_REQUEST');
});

test('명단: 추가·중복·잘못된 번호·수정(이름 바꾸면 신청 기록도)·삭제', async () => {
  let d = await call('opsSavePerson', { token: admin, person: { name: '새 사람', phone: '010-1111-2222', gender: '자매' } });
  assert.equal(d.ok, true, JSON.stringify(d));
  assert.ok(d.people.some(p => p.name === '새사람' && p.phone === '010-1111-2222'));
  assert.equal((await call('opsSavePerson', { token: admin, person: { name: '새사람', phone: '01011112222' } })).code, 'DUPLICATE');
  assert.equal((await call('opsSavePerson', { token: admin, person: { name: '번호틀림', phone: '1234' } })).code, 'BAD_REQUEST');
  // 새로 넣은 분은 바로 로그인 가능
  const t = (await call('login', { name: '새사람', phone: '01011112222' })).token;
  assert.ok(t);
  await call('toggle', { token: t, slotId: '0101-점심', want: 'on' });
  // 이름을 바꾸면 신청 기록도 따라감
  d = await call('opsSavePerson', { token: admin, person: { orig: '새사람', name: '새사람B', phone: '01011112222', gender: '자매' } });
  assert.ok(d.people.some(p => p.name === '새사람B'));
  const g = await call('getData', { token: t });
  assert.equal(g.name, '새사람B', '로그인도 유지');
  assert.ok(g.mine['0101-점심'], '신청 기록 유지');
  // 본인 관리자 권한은 못 뺌
  assert.equal((await call('opsSavePerson', { token: admin, person: { orig: '관리일', name: '관리일', phone: '01000000001', role: '' } })).code, 'FORBIDDEN');
  // 삭제
  d = await call('opsDeletePerson', { token: admin, name: '새사람B' });
  assert.equal(d.people.some(p => p.name === '새사람B'), false);
  assert.equal((await call('getData', { token: t })).code, 'AUTH', '지운 분은 로그인이 풀림');
  assert.equal((await call('opsDeletePerson', { token: admin, name: '관리일' })).code, 'FORBIDDEN');
  assert.equal((await call('opsDeletePerson', { token: admin, name: '방문남' })).code, 'FORBIDDEN');
});

test('명단: 확정된 칸이 있으면 삭제 불가', async () => {
  await call('setAssign', { token: admin, slotId: '0101-점심', name: '전도삼', on: true });
  assert.equal((await call('opsDeletePerson', { token: admin, name: '전도삼' })).code, 'ASSIGNED');
});

test('일정: 칸 추가·수정·확정 있으면 삭제 불가·삭제', async () => {
  let d = await call('opsSaveSlot', { token: admin, slot: { date: '2099-01-02', item: '오전봉사', team: '방문남', time: '9:45', place: '호별', leader: '전도일', need: 3 } });
  assert.equal(d.ok, true, JSON.stringify(d));
  const s = d.slots.find(x => x.id === '0102-오전-방문남');
  assert.ok(s);
  assert.equal(s.need, 3);
  d = await call('opsSaveSlot', { token: admin, slot: { id: s.id, date: '2099-01-02', item: '오전봉사', team: '방문남', time: '10:00', place: '전시대', leader: '', need: 2, open: false } });
  const s2 = d.slots.find(x => x.id === s.id);
  assert.equal(s2.time, '10:00'); assert.equal(s2.open, false); assert.equal(s2.leader, '');
  assert.equal((await call('opsSaveSlot', { token: admin, slot: { date: '2099-13-40', item: '오전봉사' } })).code, 'BAD_REQUEST');
  assert.equal((await call('opsSaveSlot', { token: admin, slot: { date: '2099-01-02', item: '간식' } })).code, 'BAD_REQUEST');
  assert.equal((await call('opsSaveSlot', { token: admin, slot: { date: '2099-01-02', item: '오전봉사', time: '아침' } })).code, 'BAD_REQUEST');
  // 같은 날 같은 항목 같은 팀이면 ID 뒤에 -2
  d = await call('opsSaveSlot', { token: admin, slot: { date: '2099-01-02', item: '오전봉사', team: '방문남' } });
  assert.ok(d.slots.some(x => x.id === '0102-오전-방문남-2'));
  // 확정 있으면 삭제 불가
  assert.equal((await call('opsDeleteSlot', { token: admin, id: '0101-점심' })).code, 'ASSIGNED');
  d = await call('opsDeleteSlot', { token: admin, id: '0102-오전-방문남-2' });
  assert.equal(d.slots.some(x => x.id === '0102-오전-방문남-2'), false);
});

test('내보내기: 취소 포함 모든 신청', async () => {
  const d = await call('opsExport', { token: admin });
  assert.equal(d.ok, true);
  assert.ok(d.apps.length >= 3);
  assert.ok(d.apps.some(a => a.status === '취소'));
  assert.ok(d.apps.every(a => 'slotId' in a && 'helper' in a));
});

test('새 방문 시작: 일정을 날짜만 옮겨 복사, 부부 이름 바꿈, 지난 방문은 그대로', async () => {
  assert.equal((await call('opsNewVisit', { token: admin, visit: { start: '2099-06-08', end: '2099-06-13', visitors: ['방문남'] } })).code, 'BAD_REQUEST');
  assert.equal((await call('opsNewVisit', { token: admin, visit: { start: '2099-06-08', end: '2099-06-13', visitors: ['없는분', '전도이'] } })).code, 'NOT_FOUND');
  const d = await call('opsNewVisit', { token: admin, visit: { start: '2099-06-08', end: '2099-06-13', visitors: ['전도일', '전도이'], copyFrom: 'test-01' } });
  assert.equal(d.ok, true, JSON.stringify(d));
  assert.equal(d.visit.id, '2099-06');
  assert.equal(d.visit.title, '2099년 6월 순회 방문');
  assert.deepEqual(d.visit.visitors, ['전도일', '전도이']);
  assert.equal(d.copied, 5);
  const ids = d.slots.map(s => s.id);
  assert.ok(ids.includes('0608-오전-전도일'), ids.join(','));
  assert.ok(ids.includes('0608-오전-전도이'));
  assert.ok(ids.includes('0609-오전-전도일'), '둘째 날도 하루씩 밀림');
  assert.ok(d.slots.every(s => s.applied === 0 && s.leader === '' && s.open === true));
  assert.equal(d.visits.length, 2);
  assert.equal(d.visits.find(v => v.id === 'test-01').active, false);
  assert.ok(d.visits.find(v => v.id === 'test-01').assigned >= 1, '지난 방문 기록 유지');
  // 권한: 새 부부가 방문자, 예전 부부는 일반
  const roles = Object.fromEntries(d.people.map(p => [p.name, p.role]));
  assert.equal(roles['전도일'], '방문자'); assert.equal(roles['방문남'], '');
  // 화면: 새 부부로 묶이고, 지난 방문 내보내기 가능
  const g = await call('getData', { token: admin });
  assert.deepEqual(g.couples, [['전도일', '전도이']]);
  assert.equal(g.visitTitle, '2099년 6월 순회 방문');
  const old = await call('opsExport', { token: admin, visitId: 'test-01' });
  assert.ok(old.apps.length >= 3);
});
