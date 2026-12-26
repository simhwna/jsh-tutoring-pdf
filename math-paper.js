const mathPaperCss = `
.question:not(.korean) .qcontent { margin-left:11.28pt }
.question:not(.korean) .qcontent > .prose:first-child { text-indent:calc(var(--number-width,19pt) - 11.28pt);padding-left:0 }
.question:not(.korean) .qcontent > .prose:first-child .math { text-indent:0 }
.question .choices.print-choice-grid {
  display:grid;
  grid-template-columns:repeat(var(--print-choice-columns,1),minmax(0,1fr));
  width:auto;
  margin-inline:0;
  column-gap:5pt;
  row-gap:5pt;
  align-items:center;
}
.question .choices.print-choice-grid .choice {
  grid-template-columns:13pt minmax(0,1fr);
  align-items:center;
}
.question .choices.print-choice-grid .choice + .choice { margin-top:0!important }
.question .choices.print-choice-single-row .choice > :last-child { white-space:nowrap }
.question:not(.korean) .box > .prose:first-child { margin-top:0 }
.question:not(.korean) .source-table { table-layout:auto }
.question:not(.korean) .source-table td,.question:not(.korean) .source-table th { text-align:center;vertical-align:middle }
.question:not(.korean) .source-table :is(td,th) > .math { display:inline-block;white-space:nowrap }
.print-math-table { display:table;border-collapse:collapse;margin:7pt auto;text-indent:0 }
.print-math-table-row { display:table-row }
.print-math-table-cell { display:table-cell;border:.36pt solid #000;padding:2.5pt 4pt;text-align:center;vertical-align:middle }
.math-side-table-row { display:grid;grid-template-columns:minmax(0,1fr) minmax(0,42%);gap:10pt;align-items:start;margin:6pt 0 }
.math-side-table-row > .prose { margin:0;text-indent:0 }
.math-side-table-row .print-math-table,.math-side-table-row .source-table,.math-side-table-row .figure { margin:0 }
.math-side-table-row .figure img { margin-inline:auto }
.math-side-figure-row { display:grid;grid-template-columns:minmax(0,1fr) minmax(0,41%);gap:9pt;align-items:start }
.math-side-figure-row > .figure { margin:0 0 6pt }
.question .math-side-figure-row > .prose { margin:0 }
.question .qcontent > .math-side-figure-row:first-child > .prose { text-indent:calc(var(--number-width,19pt) - 11.28pt) }
.question .math-side-figure-row .math { text-indent:0 }
.question .figure-caption { text-align:center;margin-top:3pt;font-size:.94em }
.question .print-step-label { white-space:nowrap }
`;

function splitPrintArray(text, delimiter) {
  const parts = [];
  let depth = 0, start = 0;
  for (let index = 0; index < text.length; index++) {
    if (!depth && text.startsWith(delimiter, index)) {
      parts.push(text.slice(start, index));
      index += delimiter.length - 1;
      start = index + 1;
    } else if (text[index] === "\\") {
      index++;
    } else if (text[index] === "{") {
      depth++;
    } else if (text[index] === "}") {
      depth--;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function printRuledMathArray(expression, renderMath) {
  const array = expression.trim().match(/^(?:\\displaystyle\s*)?\\begin\{array\}\{([|clr ]+)\}([\s\S]*?)\\end\{array\}$/);
  if (!array || !array[1].includes("|") || !array[2].includes("\\hline") || /\\begin\{/.test(array[2])) return "";
  const columnCount = array[1].replace(/[^clr]/g, "").length;
  const rows = splitPrintArray(array[2].replace(/\\hline\b/g, ""), "\\\\")
    .map(row => row.trim()).filter(Boolean)
    .map(row => splitPrintArray(row, "&").map(cell => cell.trim()));
  if (rows.length < 2 || !columnCount || rows.some(row => row.length !== columnCount)) return "";
  return '<span class="print-math-table" role="table">' + rows.map(row =>
    '<span class="print-math-table-row" role="row">' + row.map(cell =>
      '<span class="print-math-table-cell" role="cell">' + (cell ? renderMath(cell) : "") + '</span>'
    ).join("") + '</span>'
  ).join("") + '</span>';
}

const printChoiceLabels = "①②③④⑤";

// The bundled rich-text renderer collapses ordinary LF in prose. Carry an
// explicit break through that renderer, then render it as a real <br> before measuring.
const notionPrintLineBreak = "\u2028";
const notionPrintBlockTypes = new Set([
  "paragraph", "heading_1", "heading_2", "heading_3", "callout", "quote", "toggle",
  "bulleted_list_item", "numbered_list_item",
]);

function markMathNotionLineBreaks(block) {
  if (!notionPrintBlockTypes.has(block?.type)) return;
  const richText = block[block.type]?.rich_text;
  if (!Array.isArray(richText)) return;
  const getText = part => part?.plain_text ?? part?.text?.content ?? "";
  if (!richText.some(part => part?.type !== "equation" && /[\r\n]/.test(getText(part)))) return;
  if (block.type === "paragraph") {
    const source = richText.map(part => part?.type === "equation" ? part.equation?.expression || "" : getText(part)).join("");
    // Keep the existing five-choice parser's input and spacing unchanged.
    const markers = [...source.matchAll(/[①②③④⑤]/g)];
    if (markers.map(match => match[0]).join("") === printChoiceLabels && !source.slice(0, markers[0].index).trim()) return;
  }
  const replaceBreaks = text => text.replace(/\r\n?|\n/g, notionPrintLineBreak);
  for (const part of richText) {
    if (!part || part.type === "equation") continue;
    if (typeof part.plain_text === "string") part.plain_text = replaceBreaks(part.plain_text);
    if (typeof part.text?.content === "string") part.text.content = replaceBreaks(part.text.content);
  }
}

function restoreMathNotionLineBreaks(root) {
  if (!root.textContent.includes(notionPrintLineBreak)) return;
  const doc = root.ownerDocument;
  const nodes = [], walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.data.includes(notionPrintLineBreak) && !node.parentElement?.closest(".math,script,style")) nodes.push(node);
  }
  for (const node of nodes) {
    const content = doc.createDocumentFragment();
    node.data.split(notionPrintLineBreak).forEach((line, index) => {
      if (index) content.append(doc.createElement("br"));
      if (line) content.append(doc.createTextNode(line));
    });
    node.replaceWith(content);
  }
}

function installMathNotionLineBreaks(apiOrigin) {
  const origin = new URL(apiOrigin, location.href).origin;
  const blocksPath = /^\/api\/notion\/blocks\/(?:[\da-f]{32}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\/children$/i;
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const readingMath = ["math", "common"].includes(document.getElementById("subject")?.value);
    const response = await fetchOriginal(input, options);
    if (!response.ok || !readingMath) return response;
    const method = options?.method ?? (input instanceof Request ? input.method : "GET");
    if (String(method).toUpperCase() !== "GET") return response;
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin !== origin || !blocksPath.test(url.pathname)) return response;
    // Only the PDF app's Notion block reads use this rendering representation.
    const read = response.json.bind(response);
    response.json = async () => {
      const value = await read();
      if (Array.isArray(value?.results)) value.results.forEach(markMathNotionLineBreaks);
      return value;
    };
    return response;
  };
}

if (typeof examApiOrigin === "string" && examApiOrigin) installMathNotionLineBreaks(examApiOrigin);

function collectPrintChoiceMarkers(block) {
  if (!block.matches("p.prose,.condition") || block.querySelector("img,table,.display-math")) return [];
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const markers = [];
  let node;
  while ((node = walker.nextNode())) {
    if (node.parentElement.closest(".math")) continue;
    for (const match of node.data.matchAll(/[①②③④⑤]/g)) {
      markers.push({ label: match[0], node, offset: match.index, block });
    }
  }
  if (!markers.length) return markers;
  const prefix = block.ownerDocument.createRange();
  prefix.setStart(block, 0);
  prefix.setEnd(markers[0].node, markers[0].offset);
  return prefix.toString().trim() ? [] : markers;
}

function normalizePrintChoices(root) {
  const blocks = [...root.children];
  const existing = blocks.find(block => block.matches(".choices") &&
    [...block.children].map(item => item.firstElementChild?.textContent.trim()).join("") === printChoiceLabels);
  if (existing) {
    existing.classList.remove("horizontal");
    existing.classList.add("print-choice-grid");
    return;
  }
  for (let index = 0; index < blocks.length; index++) {
    const markers = collectPrintChoiceMarkers(blocks[index]);
    if (markers[0]?.label !== printChoiceLabels[0]) continue;
    let end = index + 1;
    while (end < blocks.length && markers.length < printChoiceLabels.length) {
      const next = collectPrintChoiceMarkers(blocks[end]);
      if (!next.length) break;
      markers.push(...next);
      end++;
    }
    if (markers.length !== printChoiceLabels.length ||
        [...new Set(markers.map(marker => marker.label))].sort().join("") !== printChoiceLabels) continue;

    const items = new Map();
    for (const [position, marker] of markers.entries()) {
      const next = markers[position + 1];
      const range = root.ownerDocument.createRange();
      range.setStart(marker.node, marker.offset + 1);
      if (next?.block === marker.block) range.setEnd(next.node, next.offset);
      else range.setEnd(marker.block, marker.block.childNodes.length);
      const value = document.createElement("span");
      value.append(range.cloneContents());
      while (value.lastChild?.nodeName === "BR" ||
        (value.lastChild?.nodeType === Node.TEXT_NODE && !value.lastChild.data.trim())) {
        value.lastChild.remove();
      }
      if (!value.textContent.trim()) break;
      const label = document.createElement("span");
      label.textContent = marker.label;
      const item = document.createElement("div");
      item.className = "choice";
      item.append(label, value);
      items.set(marker.label, item);
    }
    if (items.size !== printChoiceLabels.length) continue;
    const group = document.createElement("div");
    group.className = "choices print-choice-grid";
    // Notion columns can be read vertically, so use the printed labels to restore option order.
    group.append(...[...printChoiceLabels].map(label => items.get(label)));
    blocks[index].before(group);
    for (const block of blocks.slice(index, end)) block.remove();
    return;
  }
}

function formatPrintQuestionHtml(html, { korean, multipleChoice }) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  if (!korean) restoreMathNotionLineBreaks(root);
  if (multipleChoice) normalizePrintChoices(root);
  if (korean) return template.innerHTML;
  for (const paragraph of root.querySelectorAll('.prose,.condition')) {
    const walker = paragraph.ownerDocument.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement.closest('.math') && /\[\s*\d+\s*단계\s*\]/.test(node.data)) nodes.push(node);
    }
    for (const node of nodes) {
      const children = paragraph.ownerDocument.createDocumentFragment();
      let cursor = 0;
      for (const marker of node.data.matchAll(/\[\s*\d+\s*단계\s*\]/g)) {
        const text = node.data.slice(cursor, marker.index);
        children.append(text.trimEnd());
        if (text.trim() || (cursor === 0 && node.previousSibling?.textContent.trim())) children.append(document.createElement('br'));
        const label = document.createElement('span');
        label.className = 'print-step-label';
        label.textContent = marker[0];
        children.append(label);
        cursor = marker.index + marker[0].length;
      }
      children.append(node.data.slice(cursor));
      node.replaceWith(children);
    }
  }

  // Preserve the reading order of a graph referred to in the middle of a stem.
  const figures = [...root.children].filter(block => block.matches(".figure:not(.full-image)"));
  if (figures.length === 1) {
    for (const paragraph of [...root.children].filter(block => block.matches("p.prose"))) {
      const walker = paragraph.ownerDocument.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.parentElement.closest(".math")) continue;
        const cue = node.data.match(/(?:의\s*)?그래프는\s*(?:다음\s*)?그림과\s*같다[.．]\s*/);
        if (!cue) continue;
        const range = paragraph.ownerDocument.createRange();
        range.setStart(node, cue.index + cue[0].length);
        range.setEnd(paragraph, paragraph.childNodes.length);
        const rest = range.extractContents();
        paragraph.after(figures[0]);
        if (rest.textContent.trim() || rest.querySelector(".math")) {
          const continuation = paragraph.cloneNode(false);
          continuation.append(rest);
          figures[0].after(continuation);
        }
        break;
      }
      if (node) break;
    }
  }

  for (const paragraph of [...root.children].filter(block => block.matches("p.prose"))) {
    const inlineTable = paragraph.querySelector(".print-math-table");
    const next = paragraph.nextElementSibling;
    const adjacent = next?.matches(".source-table,.figure:not(.full-image)") ? next :
      next?.matches(".equation") && next.querySelector(".print-math-table") ? next : null;
    const refersToRightTable = /오른쪽\s*표준\s*정규\s*분포표/.test(paragraph.textContent);
    if (!refersToRightTable) {
      if (inlineTable && paragraph.textContent.trim() === inlineTable.textContent.trim()) {
        paragraph.replaceWith(inlineTable);
      }
      continue;
    }
    const table = inlineTable || adjacent;
    if (!table) continue;
    const sideBySide = document.createElement("div");
    sideBySide.className = "math-side-table-row";
    paragraph.before(sideBySide);
    sideBySide.append(paragraph, table);
  }
  for (const figure of [...root.children].filter(block => block.matches('.figure:not(.full-image)'))) {
    const before = figure.previousElementSibling, after = figure.nextElementSibling;
    if (after?.matches('p.prose') && /^\s*[[（(〈<]\s*(?:그림|표)\s*\d+\s*[\]）)〉>]\s*$/.test(after.textContent)) {
      after.classList.add('figure-caption');
      figure.append(after);
    }
    if (before?.matches('p.prose') && /(?:오른쪽|우측)\s*그림/.test(before.textContent)) {
      const row = document.createElement('div');
      row.className = 'math-side-figure-row';
      before.before(row);
      row.append(before, figure);
    }
  }
  return template.innerHTML;
}

function fitPrintChoices(session) {
  for (const group of session.document.querySelectorAll(".print-choice-grid")) {
    const values = [...group.children].map(choice => choice.lastElementChild);
    if (values.length !== 5) continue;
    // Measure rendered formula widths with the same loaded fonts used by the PDF.
    const widths = values.map(value => {
      const previous = value.style.cssText;
      value.style.whiteSpace = "nowrap";
      value.style.width = "max-content";
      const width = value.getBoundingClientRect().width;
      value.style.cssText = previous;
      return width;
    });
    const groupWidth = group.getBoundingClientRect().width;
    const style = session.window.getComputedStyle(group);
    const gap = parseFloat(style.columnGap) || 0;
    const label = group.firstElementChild.firstElementChild.getBoundingClientRect().width;
    const oneLine = !values.some(value => value.querySelector("br"));
    const fallback = group.closest(".question.korean") ? [1] : [3, 2, 1];
    const columns = (oneLine ? [5, ...fallback] : fallback).find(count =>
      Math.max(...widths) <= (groupWidth - gap * (count - 1)) / count - label - 2
    ) || 1;
    group.style.setProperty("--print-choice-columns", String(columns));
    group.classList.toggle("print-choice-single-row", columns === 5);
  }
}
