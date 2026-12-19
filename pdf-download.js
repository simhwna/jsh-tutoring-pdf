function pdfIsEmbedded() {
  try { return window.self !== window.top; } catch { return true; }
}

function bindLocalPdfDownload(link, file, localUrl) {
  link.className = "download";
  link.textContent = "다운로드";
  link.setAttribute("aria-label", file.name + " 다운로드");
  link.href = localUrl;
  link.download = file.name;
}

function waitForPdfDownload(link) {
  link.textContent = "준비 중…";
  link.removeAttribute("href");
  link.setAttribute("aria-disabled", "true");
}

function bindRemotePdfDownload(link, url) {
  link.href = url;
  link.removeAttribute("download");
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.title = "새 탭에서 PDF 다운로드";
  link.textContent = "다운로드";
  link.removeAttribute("aria-disabled");
}

async function uploadGeneratedPdf(file) {
  const response = await fetch(examApiOrigin + "/api/downloads", {
    method: "POST", credentials: "same-origin", headers: {
      "Content-Type": "application/pdf", "X-PDF-Filename": encodeURIComponent(file.name),
    }, body: file.blob, signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error("다운로드 파일을 준비하지 못했습니다. 사이트를 새 탭에서 열어 다시 생성해 주세요.");
  const result = await response.json(), target = new URL(result.url, examApiOrigin);
  if (target.origin !== examApiOrigin || !/^\/download\/\d{13}-[a-f0-9]{32}$/.test(target.pathname)) {
    throw new Error("다운로드 주소를 확인하지 못했습니다.");
  }
  return { url: target.href, token: target.pathname.split("/").pop(), expiresAt: result.expiresAt };
}

async function preparePdfDownload(link, file, localUrl) {
  bindLocalPdfDownload(link, file, localUrl);
  if (!pdfIsEmbedded()) return;
  waitForPdfDownload(link);
  try {
    const saved = await uploadGeneratedPdf(file);
    bindRemotePdfDownload(link, saved.url);
    return saved;
  } catch (error) {
    bindRemotePdfDownload(link, localUrl);
    throw error;
  }
}

async function prepareDownloadSet(files) {
  if (!pdfIsEmbedded() || !files.length) return;
  if (files.length === 1) {
    const file = files[0];
    file.savedDownload = await preparePdfDownload(file.link, file, file.url);
    return;
  }
  for (const file of files) waitForPdfDownload(file.link);
  const ready = [];
  let failure;
  for (const file of files) {
    try {
      if (!file.savedDownload || file.savedDownload.expiresAt <= Date.now()+120_000) {
        file.savedDownload = await uploadGeneratedPdf(file);
      }
      ready.push(file);
    } catch (error) {
      bindRemotePdfDownload(file.link, file.url);
      failure ??= error;
    }
  }
  if (ready.length) {
    const page = new URL("/download/set", examApiOrigin);
    for (const file of ready) page.searchParams.append(file.kind, file.savedDownload.token);
    for (const file of ready) bindRemotePdfDownload(file.link, page.href);
  }
  if (failure) throw failure;
}
