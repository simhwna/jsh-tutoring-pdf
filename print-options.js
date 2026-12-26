function multipleChoiceNumberFromAnswer(answer) {
  const value = String(answer ?? "").trim()
    .replace(/^(?:정답|답)\s*[:：]?\s*/, "")
    .replace(/^(?:\$\$?|\\\(|\\\[)\s*/, "")
    .replace(/^\\displaystyle\s*/, "");
  for (const symbols of ["①②③④⑤","❶❷❸❹❺","➀➁➂➃➄","⓵⓶⓷⓸⓹","⑴⑵⑶⑷⑸"]) {
    const index = symbols.indexOf(value[0]);
    if (value && index >= 0) return "①②③④⑤"[index];
  }
  const numbered = value.match(/^(?:[（(]([1-5])[）)]|([1-5])\s*번(?:\s|$))/);
  return numbered ? "①②③④⑤"[Number(numbered[1] || numbered[2]) - 1] : "";
}

function answerContainsMath(value) {
  return /\\[a-zA-Z]+|\$[^$]+\$|[\^_{}=√∛∜∫∑±∞π]|[\da-zA-Z][+−*/-]/.test(String(value));
}

function questionTypeFromAnswer(answer, richText, mathQuestionHtml) {
  if (multipleChoiceNumberFromAnswer(answer)) return "multiple";
  const value = String(answer ?? "").trim().replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10));
  if (/^[+−-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || answerContainsMath(value) ||
      richText?.some(part => part.type === "equation")) return "short";
  if (mathQuestionHtml) {
    const markers = new Set(mathQuestionHtml.match(/[①②③④⑤]/g) || []);
    if (markers.size < 5 && !/class="figure full-image"/.test(mathQuestionHtml)) return "short";
  }
  return "multiple";
}

const answerPrintCss = `
.answers-table td:nth-child(2){overflow-wrap:normal;word-break:normal}
.answers-table :is(th,td):nth-child(3){font-family:ExamGuideSans,PrintFallback,sans-serif!important}
.answers-table .answer-value{display:inline-block;vertical-align:middle}
.answers-table .answer-value .math{display:inline-block;white-space:nowrap;vertical-align:middle}
.answers-table .answer-step{display:block}
`;

const schoolMathCoverLabels = new WeakMap();
const schoolMathCoverAttr = "data-school-math-cover-subject";

function schoolMathSubjectNames(names) {
  const subjects = [...new Set(names.map(name => name.trim()).filter(Boolean))];
  const commonMathPair = ["공통수학1", "공통수학2"];
  if (!commonMathPair.every(name => subjects.includes(name))) return subjects;
  return [...new Set(subjects.map(name => commonMathPair.includes(name) ? "공통수학" : name))];
}

function schoolMathCoverMarker(question) {
  const label = schoolMathCoverLabels.get(question);
  if (label === undefined) return "";
  const escaped = label.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return ` ${schoolMathCoverAttr}="${escaped}"`;
}

function formatAnswerHtml(question, renderMath, escapeHtml) {
  const coverMarker = schoolMathCoverMarker(question);
  const choice = multipleChoiceNumberFromAnswer(question.answer);
  if (choice) return `<span class="answer-value"${coverMarker}>${choice}</span>`;
  function text(value) {
    value = String(value ?? "");
    const delimiters = /\$\$([\s\S]+?)\$\$|\$([^$\n]+)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
    let html = "", end = 0, matched = false;
    for (const match of value.matchAll(delimiters)) {
      matched = true;
      html += escapeHtml(value.slice(end,match.index)) + renderMath((match[1] ?? match[2] ?? match[3] ?? match[4]).trim());
      end = match.index + match[0].length;
    }
    if (matched) return html + escapeHtml(value.slice(end));
    if (/^\s*\d+\s*단계\s*[:：]/.test(value)) {
      return value.split(/[,;\n]\s*(?=\d+\s*단계\s*[:：])/).map(step =>
        `<span class="answer-step">${escapeHtml(step.trim())}</span>`).join("");
    }
    if (answerContainsMath(value) && (!/[가-힣]/.test(value) || /\\text\s*\{/.test(value))) return renderMath(value.trim());
    return escapeHtml(value);
  }
  const richText = question.answerRichText;
  const html = Array.isArray(richText) && richText.length ? richText.map(part =>
    part.type === "equation" ? renderMath(part.equation?.expression || "") : text(part.plain_text ?? part.text?.content ?? "")
  ).join("") : text(question.answer);
  return `<span class="answer-value"${coverMarker}>${html}</span>`;
}

function answerPropertyName(value, subject) {
  const legacy = { classification: "분류", topic: subject === "korean" ? "주제" : "단원", unit: "단원", source: "출처" };
  return legacy[value] || value || (subject === "korean" ? "분류" : "단원");
}

function arrangeQuestionGroups(groups, separateTypes = true) {
  if (!separateTypes) return groups;
  const multiple = [], short = [];
  for (const group of groups) {
    const selected = group.questions.filter(question => question.type === "multiple");
    const written = group.questions.filter(question => question.type === "short");
    if (selected.length) multiple.push({ ...group, id: group.id + ":multiple", questions: selected, relatedQuestions: group.questions });
    if (written.length) short.push({ ...group, id: group.id + ":short", questions: written,
      passageHtml: selected.length ? "" : group.passageHtml, relatedQuestions: group.questions });
  }
  return [...multiple, ...short];
}

function formatQuestionRanges(questions) {
  const values = [...new Set(questions.map(question => question.displayNumber))].sort((a, b) => a - b);
  const result = [];
  for (let index = 0; index < values.length; index++) {
    const first = values[index];
    let last = first;
    while (values[index + 1] === last + 1) last = values[++index];
    result.push(first === last ? String(first) : `${first}<span class="range-tilde">∼</span>${last}`);
  }
  return "[" + result.join(", ") + "]";
}

function typeHeading(type) { return type === "multiple" ? "5지선다형" : "단답형"; }

function commonMathPrintSubject(questions, databaseName) {
  const first = /^(다항식|복소수와 이차방정식|이차방정식과 이차함수|여러 가지 방정식과 부등식|방정식과 부등식|경우의 수|순열과 조합|행렬)$/;
  const second = /^(도형의 방정식|평면좌표|직선의 방정식|원의 방정식|도형의 이동|집합|명제|집합과 명제|함수|함수와 그래프|유리함수|무리함수)$/;
  const units = questions.map(question => String(question.unit || "").trim());
  if (units.length && units.every(unit => first.test(unit))) return "공통수학1";
  if (units.length && units.every(unit => second.test(unit))) return "공통수학2";
  return databaseName;
}

function kiceMathColumn(questions, index, options, top, second, bottom) {
  const first = questions[index], next = questions[index + 1];
  if (first.renderedHeightPt + top > bottom - 1) return [];
  if (!next || (options.separateTypes !== false && next.type !== first.type)) return [top];
  const fit = (question, room) => !(question.points >= 4) &&
    question.renderedHeightPt + (question.type === "short" ? 225 : 170) <= room;
  return fit(first, second - top) && fit(next, bottom - second) ? [top, second] : [top];
}

function layoutMathPaper(content, options, api) {
  const bottom = 1067.28, x = [87.9, 436.56], width = 317.6;
  const pages = [api.newPage()], plan = [], questions = content.questions;
  if (questions.length && options.subject === "common") {
    // Notion multi-select values arrive joined with a middle dot in answerProperties.
    const names = questions.flatMap(question => String(question.answerProperties?.["과목"] ?? "").split(" · "));
    // The answer renderer, including answer-only regeneration, reuses these question objects.
    schoolMathCoverLabels.set(questions[0], schoolMathSubjectNames(names).join(" · ") || "과목 미지정");
  } else if (questions.length) {
    schoolMathCoverLabels.delete(questions[0]);
  }
  const firstTypeTop = options.subject === 'math' ? 290.85 : 268;
  if (questions[0]?.renderedHeightPt > bottom - (options.separateTypes !== false ? firstTypeTop : 227.67)) pages[0].compact = true;
  let page = 0, column = 0, index = 0, previousType = null;
  const base = () => page === 0 && !pages[0].compact ? 227.67 : 156.81;
  const nextColumn = () => { column++; if (column === 2) { column = 0; page++; pages.push(api.newPage()); } };
  while (index < questions.length) {
    const type = questions[index].type;
    const heading = options.separateTypes !== false && previousType !== type;
    const compactHeading = heading && page === 0 && column === 0 && pages[0].compact;
    const firstPage = page === 0 && !pages[0].compact;
    const top = compactHeading ? 156.81 : heading ? firstPage ? firstTypeTop : options.subject === 'math' ? 201.87 : 194 : base();
    let slots;
    if (options.subject === 'math') {
      slots = kiceMathColumn(questions,index,options,top,firstPage ? 643.71 : 623,bottom);
    } else {
      slots = [];
      let cursor = top;
      for (let scan = index; scan < questions.length && scan < index + 3; scan++) {
        const question = questions[scan];
        if (options.separateTypes !== false && question.type !== type) break;
        const demanding = question.points >= 4 || ["상", "최상"].includes(question.difficulty);
        const workSpace = question.type === "short" ? (demanding ? 165 : 135) : (demanding ? 125 : 98);
        const end = cursor + question.renderedHeightPt;
        if (end > bottom - 1 || (slots.length && end + workSpace > bottom)) break;
        slots.push(cursor);
        cursor = end + workSpace;
      }
      const stretch = Math.min(30, Math.max(0, bottom - cursor) / Math.max(1, slots.length));
      for (let slot = 1; slot < slots.length; slot++) slots[slot] += stretch * slot;
    }
    if (!slots.length) {
      if (page > 0) throw new Error(`${questions[index].name}: 문항과 유형 머리말이 한 단보다 큽니다.`);
      nextColumn(); continue;
    }
    if (heading) {
      const label = typeHeading(type), labelWidth = type === "multiple" ? 110.52 : 79.26;
      if (compactHeading) pages[0].items.push(api.item(87.72, 111, `<div class="compact-type-box">${label}</div>`, labelWidth));
      else if (page === 0 && column === 0) Object.assign(pages[0], { label, labelLeft: 87.72, labelWidth });
      else pages[page].items.push(api.item(x[column] - .18, page === 0 && !pages[0].compact ? 231.06 : 160.14, `<div class="type-box">${label}</div>`, labelWidth));
    }
    for (let slot = 0; slot < slots.length; slot++) {
      const question = questions[index++];
      const html = api.question(question, options.subject);
      const marker = schoolMathCoverMarker(question);
      const markedHtml = marker ? html.replace(/^<article\b/, start => start + marker) : html;
      pages[page].items.push(api.item(x[column], slots[slot], markedHtml, width, { questionId: question.id }));
      const entry = { id: question.id, displayNumber: question.displayNumber, sourceNumber: question.sourceNumber,
        renderedHeightPt: question.renderedHeightPt, densityClass: question.densityClass,
        page: page + 1, column: column + 1, slot: slot + 1, x: x[column], y: slots[slot] };
      Object.assign(question, { page: entry.page, column: entry.column, slot: entry.slot });
      plan.push(entry);
    }
    previousType = type;
    if (index < questions.length) nextColumn();
  }
  return { pages, plan };
}

function layoutAnswerColumns(heights, headerHeight, bottom) {
  const pages = [];
  let start = 0;
  while (start < heights.length) {
    const top = pages.length ? 156.81 : 227.67;
    const capacity = bottom - top - headerHeight + .05;
    function fitColumn(from) {
      let total = 0, end = from;
      while (end < heights.length && total + heights[end] <= capacity) total += heights[end++];
      return end;
    }
    let middle = fitColumn(start);
    const end = fitColumn(middle);
    if (middle === start || (middle < heights.length && end === middle)) {
      throw new Error("정답지 한 행이 한 단을 초과합니다.");
    }
    if (end === heights.length && end - start > 1) {
      const total = heights.slice(start, end).reduce((sum, row) => sum + row, 0);
      let leftHeight = 0, imbalance = Infinity;
      for (let split = start + 1; split < end; split++) {
        leftHeight += heights[split - 1];
        const rightHeight = total - leftHeight;
        if (leftHeight <= capacity && rightHeight <= capacity && Math.abs(leftHeight - rightHeight) < imbalance) {
          middle = split;
          imbalance = Math.abs(leftHeight - rightHeight);
        }
      }
    }
    pages.push({ top, ranges: middle === end ? [[start, end]] : [[start, middle], [middle, end]] });
    start = end;
  }
  return pages;
}

function keepScoreLabelsTogether(html) {
  const container = document.createElement("div");
  container.innerHTML = html;
  const blocks = [...container.querySelectorAll("p,.choice,.condition")].filter(block => !block.querySelector("p,.choice,.condition"));
  if (!blocks.length) blocks.push(container);
  for (const block of blocks) {
    const nodes = [], walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let node, text = "";
    while ((node = walker.nextNode())) {
      if (node.parentElement.closest(".score-label,.katex-mathml,annotation,script,style")) continue;
      nodes.push({ node, start: text.length, end: text.length + node.textContent.length });
      text += node.textContent;
    }
    for (const match of [...text.matchAll(/\[\s*\d+(?:\.\d+)?\s*점\s*\]/g)].reverse()) {
      const first = nodes.find(entry => entry.start <= match.index && entry.end > match.index);
      const lastOffset = match.index + match[0].length;
      const last = nodes.find(entry => entry.start < lastOffset && entry.end >= lastOffset);
      if (!first || !last) continue;
      const range = document.createRange();
      range.setStart(first.node, match.index - first.start); range.setEnd(last.node, lastOffset - last.start);
      const span = document.createElement("span"); span.className = "score-label";
      span.append(range.extractContents()); range.insertNode(span);
    }
  }
  return container.innerHTML;
}

function applySchoolMathCoverSubject(doc) {
  const marker = doc.querySelector(`.question[${schoolMathCoverAttr}], .answer-value[${schoolMathCoverAttr}]`);
  if (!marker) return;
  const cover = doc.querySelector(".page");
  const subtitle = cover?.querySelector(".subject, .laterSubject");
  if (!subtitle) return;
  subtitle.textContent = marker.getAttribute(schoolMathCoverAttr);
  if (!subtitle.textContent) return;

  // Keep the complete list inside the A3 cover's existing 667.02 pt text area.
  const available = Math.min(subtitle.clientWidth || Infinity, cover.clientWidth, 667.02 * 4 / 3);
  if (!available) return;
  subtitle.style.whiteSpace = "nowrap";
  const range = doc.createRange();
  range.selectNodeContents(subtitle);
  if (range.getBoundingClientRect().width > available) {
    subtitle.style.letterSpacing = "normal";
    const width = range.getBoundingClientRect().width;
    const fontSize = parseFloat(doc.defaultView.getComputedStyle(subtitle).fontSize);
    if (width > available) subtitle.style.fontSize = `${Math.floor(fontSize * available / width * 10) / 10}px`;
  }
}

function validatePrintInlineLayout(doc) {
  // Both final PDF paths pass through here after template layout and before PDF export.
  applySchoolMathCoverSubject(doc);
  const issues = [];
  for (const label of doc.querySelectorAll(".bracket-label")) {
    const labelBox = label.getBoundingClientRect();
    const walker = doc.createTreeWalker(label.closest(".bracket-line"), NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement.closest(".bracket-label") || !node.textContent.trim()) continue;
      const range = doc.createRange(); range.selectNodeContents(node);
      if ([...range.getClientRects()].some(box => Math.min(box.right, labelBox.right) - Math.max(box.left, labelBox.left) > .5 &&
          Math.min(box.bottom, labelBox.bottom) - Math.max(box.top, labelBox.top) > .5)) {
        issues.push({ reason: "bracket-text-overlap", label: label.textContent }); break;
      }
    }
  }
  for (const score of doc.querySelectorAll(".score-label")) {
    if (score.getClientRects().length !== 1) issues.push({ reason: "split-score", text: score.textContent });
  }
  return issues;
}
