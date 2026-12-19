// 서버 주소. 지금은 Cloudflare 서버(새 서버)를 씁니다.
// 문제가 생기면 아래 두 줄의 // 를 서로 바꿔 구글 서버로 되돌릴 수 있습니다.
// (구글 서버로 돌아가면 새 서버에서 바꾼 내용은 구글 시트에 없습니다.)
window.APP_CONFIG = {
  API_URL: 'https://co26-visit-api.co26-visit.workers.dev'
  // API_URL: 'https://script.google.com/macros/s/AKfycbxusOXrPADRArINcki_TkQ2KdLxEtK-cmb3Z7-5t2r2Kw6ph-K_NDAXLhD0w7qx2GtCEQ/exec'
};
