const apiConfigured = !!examApiOrigin;
if (!apiConfigured) {
  document.getElementById('loading').hidden = true;
  document.getElementById('app').hidden = false;
  document.getElementById('connection').textContent = '노션 연결 준비 중';
  document.getElementById('refresh').disabled = true;
  const message = document.getElementById('message');
  message.textContent = '새 서버에 노션을 연결하면 문항을 불러올 수 있습니다.';
  message.hidden = false;
}
if (apiConfigured) (async()=>{try{const response=await fetch('./print-data.bin');if(!response.ok)throw Error('자료를 불러오지 못했습니다.');const p=JSON.parse(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text());await window.initPdfProgram(p);delete window.initPdfProgram;}catch(error){const e=document.getElementById('loading');e.hidden=false;e.textContent='프로그램을 시작하지 못했습니다. 새로고침하거나 최신 Chrome 또는 Edge에서 다시 열어 주세요.';}})();