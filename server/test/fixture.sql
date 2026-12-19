-- 테스트용 가짜 자료 (실제 이름·번호가 아닙니다)
DELETE FROM visits; DELETE FROM people; DELETE FROM slots; DELETE FROM apps;
DELETE FROM sessions; DELETE FROM login_fails; DELETE FROM logs;
INSERT INTO visits (id, title, start_date, end_date, visitors, deadline, accepting, published, active) VALUES ('test-01', '테스트 방문', '2099-01-01', '2099-01-01', '["방문남","방문여"]', '2099-12-31T14:59:00Z', 1, 0, 1);
INSERT INTO people (name, phone, gender, role, ord) VALUES
 ('관리일', '01000000001', '형제', '관리자', 1),
 ('전도일', '01000000002', '형제', '', 2),
 ('전도이', '01000000003', '자매', '', 3),
 ('전도삼', '01000000004', '자매', '', 4),
 ('방문남', '01000001001', '형제', '방문자', 5),
 ('방문여', '01000001002', '자매', '방문자', 6);
INSERT INTO slots (visit_id, id, date, item, team, time, place, leader, need, open, prefer, ord) VALUES
 ('test-01', '0101-오전-방문남', '2099-01-01', '오전봉사', '방문남', '9:45', '전시대 (왕국회관)', '관리일', 2, 1, '형제', 1),
 ('test-01', '0101-오전-방문여', '2099-01-01', '오전봉사', '방문여', '9:45', '전시대 (왕국회관)', '관리일', 2, 1, '자매', 2),
 ('test-01', '0101-점심', '2099-01-01', '점심식사', '공통', '', '', '', 1, 1, '', 3),
 ('test-01', '0101-오후-방문남', '2099-01-01', '오후봉사', '방문남', '13:45', '호별', '', 1, 0, '형제', 4);
