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
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message || "다운로드 파일을 준비하지 못했습니다. 사이트를 새 탭에서 열어 다시 생성해 주세요.");
  }
  const result = await response.json(), target = new URL(result.url, examApiOrigin);
  if (target.origin !== examApiOrigin || !/^\/download\/\d{13}-[a-f0-9]{32}$/.test(target.pathname)) {
    throw new Error("다운로드 주소를 확인하지 못했습니다.");
  }
  return { url: target.href, token: target.pathname.split("/").pop(), expiresAt: result.expiresAt };
}

async function savePdfForDownload(file) {
  if (!file.savedDownload || file.savedDownload.expiresAt <= Date.now() + 120_000) {
    file.savedDownload = await uploadGeneratedPdf(file);
  }
  return file.savedDownload;
}

async function updateMaterialsList(files, options, result, selection, receipt) {
  const message = document.getElementById("materials-status");
  message.replaceChildren();
  message.hidden = true;
  try {
    const attachments = [];
    for (const file of files) {
      const saved = await savePdfForDownload(file);
      attachments.push({ token: saved.token, kind: file.kind, pages: file.pages });
    }
    const response = await fetch(examApiOrigin + "/api/materials", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: options.title, subject: options.subject, questionCount: result.questionCount,
        selection, files: attachments, receipt,
      }),
      signal: AbortSignal.timeout(180_000),
    });
    const material = await response.json();
    if (!response.ok) throw new Error(material.message || "교재 목록에 등록하지 못했습니다.");
    const page = new URL(material.url);
    if (page.protocol !== "https:" || !/(^|\.)notion\.(so|com)$/.test(page.hostname)) {
      throw new Error("등록한 노션 페이지의 주소를 확인하지 못했습니다.");
    }
    const link = document.createElement("a");
    link.textContent = "노션에서 등록한 교재 보기";
    link.href = page.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    message.className = "message info";
    message.append(link);
    return material.receipt;
  } catch (error) {
    message.className = "message error";
    message.textContent = "교재 등록 실패 · " + (error.name === "TimeoutError" ? "노션 응답이 지연됐습니다. 교재 목록에서 등록 여부를 확인해 주세요." : error.message);
    return receipt;
  } finally {
    message.hidden = false;
  }
}

async function preparePdfDownload(link, file, localUrl) {
  bindLocalPdfDownload(link, file, localUrl);
  if (!pdfIsEmbedded()) return;
  waitForPdfDownload(link);
  try {
    const saved = await savePdfForDownload(file);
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
      await savePdfForDownload(file);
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
