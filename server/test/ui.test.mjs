// 실제 화면(docs 폴더)을 로컬 서버에 연결해 브라우저로 확인합니다.
// 실행: npm test (run.sh가 서버를 띄운 뒤 이 시험도 돌립니다)
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const API = process.env.API || 'http://127.0.0.1:8787';
const DOCS = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../docs');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

// docs 폴더를 그대로 보여 주되, config.js만 로컬 서버 주소로 바꿉니다.
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  if (p === '/config.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    return res.end('window.APP_CONFIG = { API_URL: ' + JSON.stringify(API) + ' };');
  }
  const f = path.join(DOCS, p);
  if (!f.startsWith(DOCS) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

let browser, base;
test.before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://localhost:' + server.address().port + '/';
  browser = await chromium.launch();
});
test.after(async () => { await browser.close(); server.close(); });

async function loginAs(name, phone) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(base);
  await page.fill('#nameInput', name);
  await page.fill('#phoneInput', phone);
  await page.keyboard.press('Enter');
  await page.waitForSelector('#boardView:not([hidden])', { timeout: 15000 });
  return { page, errors };
}

test('일반 전도인: 로그인 → 확정 현황 → 신청하기', async () => {
  const { page, errors } = await loginAs('전도이', '010-0000-0003');
  const tabs = await page.locator('.tab:not([hidden])').allTextContents();
  assert.deepEqual(tabs, ['확정 현황', '신청하기']);
  assert.ok(await page.locator('#board .bslot').count() >= 3, '확정 현황 칸이 그려짐');

  await page.click('.tab:has-text("신청하기")');
  const slot = page.locator('#days .slot[data-id="0101-오전-방문여"]');
  await slot.click();
  await page.click('#sheetActions .btn-primary');
  await page.waitForFunction(() => document.querySelector('#days .slot[data-id="0101-오전-방문여"]').className.includes('is-'), null, { timeout: 10000 });
  await page.waitForTimeout(500);
  assert.deepEqual(errors, []);
  await page.close();
});

test('관리자: 확정 관리 탭이 보이고 오류가 없음', async () => {
  const { page, errors } = await loginAs('관리일', '010-0000-0001');
  const tabs = await page.locator('.tab:not([hidden])').allTextContents();
  assert.deepEqual(tabs, ['확정 현황', '신청하기', '확정 관리', '운영']);
  await page.click('.tab:has-text("확정 관리")');
  await page.waitForSelector('#admin .bslot');
  assert.ok(await page.locator('#admin .assign-btn').count() >= 1, '확정 단추가 있음');
  assert.deepEqual(errors, []);
  await page.close();
});

test('방문자: 신청하기 탭 없이 확정 현황만', async () => {
  const { page, errors } = await loginAs('방문남', '010-0000-1001');
  const tabs = await page.locator('.tab:not([hidden])').allTextContents();
  assert.deepEqual(tabs, ['확정 현황']);
  assert.deepEqual(errors, []);
  await page.close();
});

test('관리자 운영 탭: 신청 받기 스위치, 명단 추가, 일정 수정, 내보내기', async () => {
  const { page, errors } = await loginAs('관리일', '010-0000-0001');
  await page.click('.tab:has-text("운영")');
  await page.waitForSelector('#ops .card-title');

  // ① 방문: 신청 받기 끄기 → 켜기
  const sw = page.locator('#ops .switch[aria-label="신청 받기"]');
  assert.equal(await sw.getAttribute('aria-checked'), 'true');
  await sw.click();
  await page.waitForSelector('#ops .switch[aria-label="신청 받기"][aria-checked="false"]');
  await page.locator('#ops .switch[aria-label="신청 받기"]').click();
  await page.waitForSelector('#ops .switch[aria-label="신청 받기"][aria-checked="true"]');

  // ② 명단: 추가
  await page.click('#ops .seg button:has-text("명단")');
  await page.click('#ops .btn-add');
  await page.locator('#sheetBody input').nth(0).fill('새전도');
  await page.locator('#sheetBody input').nth(1).fill('010-0000-0099');
  await page.click('#sheetBody .pick:has-text("자매")');
  await page.click('#sheetActions .btn-primary');
  await page.waitForSelector('#ops .row:has-text("새전도")');
  assert.ok(await page.locator('#sheetBackdrop').isHidden());

  // ③ 일정: 필요 인원 바꾸기
  await page.click('#ops .seg button:has-text("일정")');
  await page.click('#ops .slot-row:has-text("점심 식사")');
  await page.locator('#sheetBody input[type="number"]').fill('3');
  await page.click('#sheetActions .btn-primary');
  await page.waitForSelector('#ops .slot-row:has-text("3명")');

  // ④ 내보내기: CSV 파일이 받아짐
  await page.click('#ops .seg button:has-text("내보내기")');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#ops .export-btn:has-text("확정 명단")')]);
  assert.match(dl.suggestedFilename(), /-confirmed\.csv$/);
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.click('#ops .export-btn:has-text("인쇄용")')]);
  await popup.waitForSelector('table');
  assert.ok((await popup.locator('th').allTextContents()).includes('방문남 팀'));
  await popup.close();

  if (process.env.SHOTS) {
    for (const s of ['방문', '명단', '일정', '내보내기']) {
      await page.click('#ops .seg button:has-text("' + s + '")');
      await page.screenshot({ path: process.env.SHOTS + '/ops-' + s + '.png', fullPage: true });
    }
  }
  assert.deepEqual(errors, []);
  await page.close();
});
