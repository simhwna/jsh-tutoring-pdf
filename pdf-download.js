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

function parsePdfServiceUrl(value, base) {
  if (typeof value !== "string" || !value.trim()) return null;
  try { return new URL(value, base); } catch { return null; }
}

async function readPdfApiResponse(response, failure) {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = [data?.message, data?.error?.message, data?.error]
      .find(value => typeof value === "string" && value.trim());
    throw Object.assign(new Error(`${reason || failure} · HTTP ${response.status}`), { status: response.status });
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("서버 응답을 확인하지 못했습니다.");
  }
  return data;
}

async function uploadGeneratedPdf(file) {
  const response = await fetch(examApiOrigin + "/api/downloads", {
    method: "POST", credentials: "same-origin", headers: {
      "Content-Type": "application/pdf", "X-PDF-Filename": encodeURIComponent(file.name),
    }, body: file.blob, signal: AbortSignal.timeout(60_000),
  });
  const result = await readPdfApiResponse(response, "다운로드 파일을 준비하지 못했습니다.");
  const target = parsePdfServiceUrl(result.url, examApiOrigin);
  if (!target || target.origin !== examApiOrigin || !/^\/download\/\d{13}-[a-f0-9]{32}$/.test(target.pathname)) {
    throw new Error("다운로드 주소를 확인하지 못했습니다.");
  }
  const expiry = result.expiresAt == null ? NaN : Number(result.expiresAt);
  const expiresAt = Number.isFinite(expiry) ? expiry : Date.parse(result.expiresAt);
  return { url: target.href, token: target.pathname.split("/").pop(), expiresAt };
}

async function savePdfForDownload(file) {
  if (file.savedDownload && !(file.savedDownload.expiresAt <= Date.now() + 120_000)) return file.savedDownload;
  try {
    file.savedDownload = await uploadGeneratedPdf(file);
  } catch (error) {
    // Retrying a temporary download upload cannot create a second Notion row.
    if (error.name !== "TimeoutError" && error.name !== "TypeError" && ![502, 503, 504].includes(error.status)) throw error;
    await new Promise(resolve => setTimeout(resolve, 600));
    file.savedDownload = await uploadGeneratedPdf(file);
  }
  return file.savedDownload;
}

function updatePdfDownloadLinks(files, group = false) {
  if (!pdfIsEmbedded()) return;
  const ready = files.filter(file => file.savedDownload && !file.downloadError);
  if (group && ready.length > 1) {
    const page = new URL("/download/set", examApiOrigin);
    for (const file of ready) page.searchParams.append(file.kind, file.savedDownload.token);
    for (const file of ready) bindRemotePdfDownload(file.link, page.href);
  } else {
    for (const file of ready) bindRemotePdfDownload(file.link, file.savedDownload.url);
  }
  const message = document.getElementById("download-status");
  const failed = files.some(file => file.downloadError);
  message.hidden = !failed;
  message.textContent = failed ? "일부 PDF의 새 탭 링크를 준비하지 못했습니다. 필요하면 새 탭에서 제작 사이트를 열고 다시 생성해 주세요." : "";
}

function renderLocalCombinedDownloads(files) {
  const list = document.getElementById("file-list");
  for (const row of list.querySelectorAll("[data-local-combined]")) row.remove();
  const paper = files.find(file => file.kind === "paper");
  if (!paper) return;
  for (const answer of files.filter(file => file.kind === "answer")) {
    const name = pdfCombinedDownloads.filename(paper.name, answer.name);
    const row = document.createElement("li"), description = document.createElement("div");
    const filename = document.createElement("span"), summary = document.createElement("small");
    const status = document.createElement("small"), button = document.createElement("button");
    row.dataset.localCombined = "";
    description.className = "file-name";
    filename.textContent = name;
    summary.textContent = `${paper.pages + answer.pages}쪽`;
    status.dataset.pdfMergeStatus = "";
    status.setAttribute("role", "status");
    button.type = "button";
    button.className = "download";
    button.textContent = "다운로드";
    button.setAttribute("aria-label", name + " 다운로드");
    description.append(filename, summary, status);
    row.append(description, button);
    list.append(row);
    pdfCombinedDownloads.install(button, name, [() => paper.blob, () => answer.blob]);
  }
}

async function prepareDownloadSet(files) {
  if (!files.length) return;
  const results = document.getElementById("results");
  const wasHidden = results.hidden;
  document.getElementById("download-status").hidden = true;
  results.hidden = false;
  if (wasHidden) results.scrollIntoView({ behavior: "instant", block: "nearest" });
  if (!pdfIsEmbedded()) {
    if (typeof pdfCombinedDownloads !== "undefined") renderLocalCombinedDownloads(files);
    return;
  }

  for (const file of files) {
    if (!file.link.hasAttribute("href")) waitForPdfDownload(file.link);
    try {
      await savePdfForDownload(file);
      delete file.downloadError;
    } catch (error) {
      file.downloadError = error;
      bindRemotePdfDownload(file.link, file.url);
    }
    updatePdfDownloadLinks(files);
  }
  updatePdfDownloadLinks(files, true);
}

async function updateMaterialsList(files, options, result, selection, receipt) {
  const message = document.getElementById("materials-status");
  message.className = "message info";
  message.textContent = "교재 목록에 등록 중…";
  message.hidden = false;
  let submitting = false;
  try {
    const attachments = [];
    for (const file of files) {
      const needsDownloadLink = Boolean(file.downloadError);
      const saved = await savePdfForDownload(file);
      delete file.downloadError;
      if (needsDownloadLink) updatePdfDownloadLinks(files, true);
      attachments.push({ token: saved.token, kind: file.kind, pages: file.pages });
    }
    updatePdfDownloadLinks(files, true);
    submitting = true;
    const response = await fetch(examApiOrigin + "/api/materials", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: options.title, subject: options.subject, questionCount: result.questionCount,
        selection, files: attachments, receipt,
        printedQuestionIds: selection ? result.content?.questions?.map(question => question.id) : undefined,
      }),
      signal: AbortSignal.timeout(180_000),
    });
    const material = await readPdfApiResponse(response, "교재 목록에 등록하지 못했습니다.");
    const page = parsePdfServiceUrl(material.url);
    if (!page || page.protocol !== "https:" || !/(^|\.)notion\.(so|com)$/.test(page.hostname)) {
      throw new Error("등록한 노션 페이지 주소를 확인하지 못했습니다. 교재 목록을 확인해 주세요.");
    }
    const link = document.createElement("a");
    link.textContent = "노션에서 등록한 교재 보기";
    link.href = page.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    message.replaceChildren(link);
    return material.receipt ?? receipt;
  } catch (error) {
    const stage = submitting ? "교재 등록 실패" : "교재 등록용 파일 준비 실패";
    const reason = error.name === "TimeoutError" ? "서버 응답 시간이 초과됐습니다."
      : error.name === "TypeError" ? "서버에 연결하지 못했습니다." : error.message || "응답을 확인하지 못했습니다.";
    const verify = submitting && (!error.status || error.status >= 500) && !reason.includes("교재 목록을 확인")
      ? " 재시도하기 전에 교재 목록에서 등록 여부를 확인해 주세요." : "";
    message.className = "message error";
    message.textContent = stage + " · " + reason + verify;
    // The initial generation clears selected rows only if this call succeeds.
    if (selection) throw new Error("교재 등록을 확인하지 못해 프린트 수록 체크를 유지했습니다.");
    return receipt;
  }
}
