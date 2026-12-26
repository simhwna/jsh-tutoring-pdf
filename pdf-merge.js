// PDF pages are copied as PDF objects, never reprinted or turned into images.
const pdfCombinedDownloads = (() => {
  const libraryUrl = new URL("vendor/pdf-lib-1.17.1.min.js", document.currentScript.src);
  let libraryPromise, observer;
  const objectUrls = new Map();
  const tokenPattern = /^\d{13}-[a-f0-9]{32}$/;
  function library() {
    if (window.PDFLib?.PDFDocument) return Promise.resolve(window.PDFLib.PDFDocument);
    if (!libraryPromise) {
      libraryPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = libraryUrl.href;
        if (libraryUrl.protocol === "https:" && libraryUrl.origin === location.origin) {
          script.integrity = "sha512-z8IYLHO8bTgFqj+yrPyIJnzBDf7DDhWwiEsk4sY+Oe6J2M+WQequeGS7qioI5vT6rXgVRb4K1UVQC5ER7MKzKQ==";
        }
        script.onload = () => window.PDFLib?.PDFDocument ? resolve(window.PDFLib.PDFDocument) : reject(new Error("PDF 합본 도구를 열지 못했습니다."));
        script.onerror = () => { script.remove(); reject(new Error("PDF 합본 도구를 불러오지 못했습니다.")); };
        document.head.append(script);
      }).catch(error => { libraryPromise = null; throw error; });
    }
    return libraryPromise;
  }
  function filename(paper, answer) {
    const base = paper.replace(/\.pdf$/i, "");
    const prefix = base + " 정답 ";
    const answerBase = answer.replace(/\.pdf$/i, "");
    const variant = answerBase.startsWith(prefix) ? answerBase.slice(prefix.length).trim() : "";
    return `${base} 문제지+해설${variant ? " " + variant : ""}.pdf`;
  }
  async function merge(sources, name) {
    const PDFDocument = await library();
    const output = await PDFDocument.create();
    for (const source of sources) {
      const input = await PDFDocument.load(await (await source()).arrayBuffer(), { updateMetadata: false });
      for (const page of await output.copyPages(input, input.getPageIndices())) output.addPage(page);
    }
    output.setTitle(name.replace(/\.pdf$/i, ""));
    return new Blob([await output.save()], { type: "application/pdf" });
  }
  function releaseDetached() {
    for (const [link, url] of objectUrls) {
      if (!link.isConnected) { URL.revokeObjectURL(url); objectUrls.delete(link); }
    }
    if (!objectUrls.size) { observer?.disconnect(); observer = null; }
  }
  function install(button, name, sources) {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      const label = button.textContent;
      const status = button.closest("li")?.querySelector("[data-pdf-merge-status]");
      button.disabled = true;
      button.textContent = "합본 준비 중…";
      if (status) status.textContent = "";
      try {
        const blob = await merge(sources, name);
        if (!button.isConnected) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.className = button.className;
        link.download = name;
        link.href = url;
        link.textContent = "문제지+해설 다운로드";
        link.setAttribute("aria-label", name + " 다운로드");
        const description = button.getAttribute("aria-describedby");
        if (description) link.setAttribute("aria-describedby", description);
        button.replaceWith(link);
        objectUrls.set(link, url);
        if (!observer) {
          observer = new MutationObserver(releaseDetached);
          observer.observe(document.body, { childList: true, subtree: true });
        }
        link.click();
      } catch (error) {
        button.disabled = false;
        button.textContent = label;
        if (status) status.textContent = error instanceof Error ? error.message : "합본을 준비하지 못했습니다. 다시 시도해 주세요.";
      }
    });
  }
  async function remotePdf(token) {
    if (!tokenPattern.test(token)) throw new Error("다운로드 주소를 확인하지 못했습니다.");
    const response = await fetch("/api/downloads/" + token, {
      credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok || !response.headers.get("Content-Type")?.startsWith("application/pdf")) {
      throw new Error("원본 PDF를 가져오지 못했습니다. 링크가 만료됐다면 다시 생성해 주세요.");
    }
    return response.blob();
  }
  // The Worker download page only requests its own temporary PDF URLs.
  function mountRemote() {
    for (const button of document.querySelectorAll("button[data-combine-paper][data-combine-answer]")) {
      const { combinePaper, combineAnswer, combineName } = button.dataset;
      if (!tokenPattern.test(combinePaper) || !tokenPattern.test(combineAnswer)) continue;
      install(button, combineName, [() => remotePdf(combinePaper), () => remotePdf(combineAnswer)]);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountRemote, { once: true });
  else mountRemote();
  return { filename, install, merge };
})();
