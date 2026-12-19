// 2028 Korean examples are primary. The opening synopsis only appears in the
// 2027 exam: 10.5pt bold heading followed by an 11pt regular Gothic synopsis.
const koreanPrintTypographyCss = `
:is(.passage,.measure-source.korean,.question.korean) .omitted,
:is(.passage,.measure-source.korean,.question.korean) .omission-marker {
  font:400 10.5pt/18.36pt ExamGuideSans,PrintFallback,sans-serif;
}
:is(.passage,.measure-source.korean,.question.korean) .omission-marker {
  display:inline-block;white-space:nowrap;text-indent:0;
}
:is(.passage,.measure-source.korean,.question.korean) .editorial-summary {
  font:400 10.5pt/18.36pt ExamGuideSans,PrintFallback,sans-serif;
  text-align:left;text-indent:10.3pt;
}
:is(.passage,.measure-source.korean,.question.korean) .editorial-summary-front {font-size:11pt}
:is(.passage,.measure-source.korean,.question.korean) .line-fragment.editorial-summary {text-indent:0}
:is(.passage,.measure-source.korean,.question.korean) .line-fragment.editorial-summary.first-prose {text-indent:10.3pt}
:is(.passage,.measure-source.korean,.question.korean) .editorial-summary-title {
  font:700 10.5pt/18.36pt ExamGuideSans,PrintFallback,sans-serif;
}
:is(.passage,.measure-source.korean,.question.korean) .work-source,
:is(.passage,.measure-source.korean,.question.korean) .work-source * {
  font:400 10.98pt/18.36pt ExamSerif,PrintFallback,serif;
  text-align:right!important;text-indent:0!important;
}
:is(.passage,.measure-source.korean,.question.korean) .work-source .note,
:is(.passage,.measure-source.korean,.question.korean) .work-source .note * {
  font:400 10.5pt/18.36pt ExamSerif,PrintFallback,serif;
  text-align:left!important;text-indent:0!important;
}
`;

let koreanPrintFontsPromise;
async function ensureKoreanPrintTypography(state) {
  if (!koreanPrintFontsPromise) {
    koreanPrintFontsPromise = Promise.all([
      { file:"ExamGuideSans-Regular.ttf", weight:400 },
      { file:"ExamGuideSans-Bold.ttf", weight:700 },
    ].map(async font => {
      const response = await fetch("./" + font.file);
      if (!response.ok) throw new Error("인쇄 글꼴을 불러오지 못했습니다. 다시 시도해 주세요.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes[0] !== 0 || bytes[1] !== 1 || bytes[2] !== 0 || bytes[3] !== 0) throw new Error("국어 안내 글꼴 파일을 확인해 주세요.");
      const face = new FontFace("ExamGuideSans", bytes, {weight:String(font.weight),style:"normal"});
      await face.load(); document.fonts.add(face);
      return {...font,family:"ExamGuideSans",style:"normal",bytes};
    })).catch(error => { koreanPrintFontsPromise = null; throw error; });
  }
  for (const font of await koreanPrintFontsPromise) {
    if (!state.fonts.some(existing => existing.file === font.file)) state.fonts.push(font);
  }
}

function normalizeKoreanTypographyHtml(html) {
  const container = document.createElement("div"); container.innerHTML = html;
  const blocks = [...container.querySelectorAll("p,.condition,.omitted,.work-source")]
    .filter(block => !block.querySelector("p,.condition,.omitted,.work-source"));
  if (!blocks.length) blocks.push(container);
  function textNodes(block, exclude = "") {
    const entries = [], walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let node, text = "";
    while ((node = walker.nextNode())) {
      if (exclude && node.parentElement.closest(exclude)) continue;
      entries.push({node,start:text.length,end:text.length + node.textContent.length});
      text += node.textContent;
    }
    return {entries,text};
  }
  function wrap(entries, start, end, className) {
    const first = entries.find(entry => entry.start <= start && entry.end > start);
    const last = entries.find(entry => entry.start < end && entry.end >= end);
    if (!first || !last) return;
    const range = document.createRange(); range.setStart(first.node,start-first.start); range.setEnd(last.node,end-last.start);
    const span = document.createElement("span"); span.className = className;
    span.textContent = range.toString(); range.deleteContents(); range.insertNode(span);
  }
  for (const block of blocks) {
    const text = block.textContent;
    const summary = text.match(/^\s*[\[［]\s*((?:중략\s*부분(?:의)?|앞\s*부분)\s*줄거리)\s*[\]］]/);
    if (summary) {
      block.classList.remove("prose","omitted"); block.classList.add("editorial-summary");
      block.classList.toggle("editorial-summary-front", /^앞\s*부분/.test(summary[1]));
      if (!block.querySelector(".editorial-summary-title")) wrap(textNodes(block).entries,0,summary[0].length,"editorial-summary-title");
    } else if (/^\s*(?:…|\.{3})?\s*[([（［]?\s*중\s*략\s*[)\]）］]?\s*(?:…|\.{3})?\s*$/.test(text)) {
      block.classList.remove("prose"); block.classList.add("omitted");
    } else if (!block.classList.contains("note") && (block.closest(".work-source") || /^\s*[-−—]?\s*[\p{L}·\s]{1,30}[,，]\s*[「『〈《｢]/u.test(text))) {
      block.classList.remove("prose"); block.classList.add("work-source");
    }
    const content = textNodes(block,".omission-marker,.editorial-summary-title,.katex,annotation,script,style");
    for (const match of [...content.text.matchAll(/[（(\[［]\s*중\s*략\s*[）)\]］]/g)].reverse()) {
      wrap(content.entries,match.index,match.index+match[0].length,"omission-marker");
    }
  }
  return container.innerHTML;
}
