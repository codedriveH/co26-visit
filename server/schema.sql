-- 순회 방문 신청: Cloudflare D1 데이터베이스 구조
-- 구글 시트의 탭과 1:1로 대응합니다.
--   명단 → people, 일정 → slots, 신청 → apps, 설정 → visits, 로그 → logs
-- 개인정보(이름, 연락처)는 이 파일에 넣지 않습니다. 실제 자료는 데이터베이스에만 있습니다.

-- 방문 회차 (설정 탭). active = 1 인 회차 하나가 지금 쓰는 방문입니다.
CREATE TABLE IF NOT EXISTS visits (
  id         TEXT PRIMARY KEY,           -- 예: '2026-12'
  title      TEXT NOT NULL DEFAULT '',   -- 예: '2026년 12월 순회 방문'
  start_date TEXT NOT NULL DEFAULT '',   -- 방문 시작일 yyyy-MM-dd
  end_date   TEXT NOT NULL DEFAULT '',   -- 방문 끝나는 날
  visitors   TEXT NOT NULL DEFAULT '[]', -- 순회 감독자 부부 이름 (JSON, 두 명씩 한 부부)
  deadline   TEXT NOT NULL DEFAULT '',   -- 신청 마감 (ISO 시각, 비우면 마감 없음)
  accepting  INTEGER NOT NULL DEFAULT 1, -- 0이면 신청 받지 않음
  published  INTEGER NOT NULL DEFAULT 0, -- 1이면 결과 공개(신청·취소 막힘)
  active     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 명단. 회차와 상관없이 회중 전체가 한 목록입니다.
CREATE TABLE IF NOT EXISTS people (
  name   TEXT PRIMARY KEY,
  phone  TEXT NOT NULL DEFAULT '',       -- 숫자만 (예: 01012345678)
  gender TEXT NOT NULL DEFAULT '',       -- 형제 / 자매
  role   TEXT NOT NULL DEFAULT '',       -- 관리자 / 방문자 / 빈칸
  ord    INTEGER NOT NULL DEFAULT 0      -- 명단 순서 (방문자는 두 명씩 부부로 묶음)
);

-- 일정 (칸)
CREATE TABLE IF NOT EXISTS slots (
  visit_id TEXT NOT NULL,
  id       TEXT NOT NULL,                -- 칸ID (예: 1230-오전-조형철)
  date     TEXT NOT NULL,                -- yyyy-MM-dd
  item     TEXT NOT NULL,                -- 오전봉사 / 점심식사 / 오후봉사 / 저녁식사
  team     TEXT NOT NULL DEFAULT '공통',
  time     TEXT NOT NULL DEFAULT '',
  place    TEXT NOT NULL DEFAULT '',
  leader   TEXT NOT NULL DEFAULT '',     -- 인도자
  need     INTEGER NOT NULL DEFAULT 0,
  open     INTEGER NOT NULL DEFAULT 1,
  prefer   TEXT NOT NULL DEFAULT '',     -- 추천 성별
  ord      INTEGER NOT NULL DEFAULT 0,   -- 일정 탭에 적은 순서
  PRIMARY KEY (visit_id, id)
);

-- 신청
CREATE TABLE IF NOT EXISTS apps (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  visit_id   TEXT NOT NULL,
  slot_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT '',   -- 신청 시각 (ISO). 관리자가 직접 넣은 경우 빈칸
  status     TEXT NOT NULL DEFAULT '신청', -- 신청 / 배정 / 대기 / 취소
  car        TEXT NOT NULL DEFAULT '',   -- 'O' 또는 빈칸
  meal       TEXT NOT NULL DEFAULT '',   -- 집 / 외식
  teams      TEXT NOT NULL DEFAULT '',   -- 대접 가능 팀 수
  memo       TEXT NOT NULL DEFAULT '',
  part       TEXT NOT NULL DEFAULT '',   -- 구분 (보조)
  ord        INTEGER NOT NULL DEFAULT 0, -- 확정 현황 차례
  UNIQUE (visit_id, slot_id, name)
);
CREATE INDEX IF NOT EXISTS apps_by_visit ON apps (visit_id, slot_id);

-- 로그인 토큰 (6시간)
CREATE TABLE IF NOT EXISTS sessions (
  token   TEXT PRIMARY KEY,
  name    TEXT NOT NULL,
  expires INTEGER NOT NULL              -- 밀리초
);

-- 로그인 실패 횟수 (10분)
CREATE TABLE IF NOT EXISTS login_fails (
  key     TEXT PRIMARY KEY,
  count   INTEGER NOT NULL,
  expires INTEGER NOT NULL
);

-- 기록 (로그 탭)
CREATE TABLE IF NOT EXISTS logs (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  name    TEXT NOT NULL,
  action  TEXT NOT NULL,
  slot_id TEXT NOT NULL DEFAULT ''
);
