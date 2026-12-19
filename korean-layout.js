function blackenKoreanQuestion(html) {
  const container = document.createElement("div");
  container.innerHTML = html;
  for (const element of container.querySelectorAll("[style]")) {
    if (element.style.color) element.style.setProperty("color", "#000", "important");
    if (element.style.backgroundColor) element.style.removeProperty("background-color");
  }
  return container.innerHTML;
}

function normalizeKoreanPassageHtml(html) {
  const container = document.createElement("div");
  container.innerHTML = html;
  const blocks = [...container.querySelectorAll("p,.condition,.work-source")]
    .filter(block => !block.querySelector("p,.condition,.work-source"));
  for (const paragraph of blocks) {
    const text = paragraph.textContent;
    const source = paragraph.closest(".work-source") || /^\s*[-−—]?\s*[\p{L}·\s]{1,30}[,，]\s*[「『〈《｢]/u.test(text);
    if (!source) continue;
    const firstNote = text.search(/[*＊]/);
    if (firstNote < 0) { paragraph.classList.add("work-source"); continue; }
    const positions = [0, ...[...text.matchAll(/[*＊]/g)].map(match => match.index), text.length];
    const nodes = [], walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    let node, length = 0;
    while ((node = walker.nextNode())) { nodes.push({ node, start: length, end: length + node.textContent.length }); length += node.textContent.length; }
    const pieces = [];
    for (let index = 0; index < positions.length - 1; index++) {
      const start = positions[index], end = positions[index + 1];
      if (!text.slice(start, end).trim()) continue;
      const first = nodes.find(entry => entry.start <= start && entry.end > start);
      const last = nodes.find(entry => entry.start < end && entry.end >= end);
      if (!first || !last) continue;
      const range = document.createRange(); range.setStart(first.node, start - first.start); range.setEnd(last.node, end - last.start);
      const element = document.createElement(index === 0 ? "div" : "p");
      element.className = index === 0 ? "work-source" : "note";
      element.dataset.passageAtomic = "true";
      element.append(range.cloneContents());
      while (element.firstChild?.nodeName === "BR") element.firstChild.remove();
      while (element.lastChild?.nodeName === "BR") element.lastChild.remove();
      if (index > 0) element.style.setProperty("text-align", "left", "important");
      pieces.push(element);
    }
    const parentSource = paragraph.parentElement.matches(".work-source") && paragraph.parentElement.children.length === 1 ? paragraph.parentElement : paragraph;
    parentSource.replaceWith(...pieces);
  }
  return normalizeKoreanTypographyHtml(container.innerHTML);
}

function distributeKoreanRun(top, bottom, heights, minimumGap = 26) {
  if (!heights.length) return [];
  const used = heights.reduce((sum, height) => sum + height, 0) + minimumGap * (heights.length - 1);
  if (top + used > bottom + .15) throw new Error("국어 문항 배치 영역이 부족합니다.");
  const positions = [top];
  if (heights.length === 2) {
    positions.push(Math.max(top + heights[0] + minimumGap, (top + heights[0] + bottom - heights[1]) / 2));
  } else if (heights.length > 2) {
    const extra = Math.max(0, bottom - top - used) / heights.length;
    for (let index = 1; index < heights.length; index++) {
      positions.push(positions[index - 1] + heights[index - 1] + minimumGap + extra);
    }
  }
  return positions;
}

async function layoutKoreanPaper(session, content, options, styles, errors, api) {
  const bottom = 1067.28, columns = [87.9, 436.56], width = 317.6;
  const pages = [api.newPage()], plan = [], linesByGroup = new Map();
  const firstGroup = content.groups.find(group => group.questions.length);
  const firstTop = options.separateTypes === true ? 290.85 : 227.67;
  if (firstGroup && !firstGroup.passageHtml && firstGroup.questions[0].renderedHeightPt > bottom - firstTop) pages[0].compact = true;
  const columnTop = page => page === 0 && !pages[0].compact ? 227.67 : 156.81;
  const questionsById = new Map(content.questions.map(question => [question.id, question]));
  let page = 0, column = 0, cursor = columnTop(0), run = null, previousType = null;

  for (const group of content.groups) {
    if (group.passageHtml) {
      const units = await api.passageLines(session, group.passageHtml, options, styles, errors);
      if (!units.length) throw new Error("지문 본문을 읽지 못했습니다.");
      linesByGroup.set(group.id, units);
    }
  }

  // Measure the final item markup, including borders, padding, margins and decoded images.
  const heightCache = new Map();
  async function measure(html, itemWidth) {
    const key = itemWidth + ":" + html;
    if (heightCache.has(key)) return heightCache.get(key);
    const item = session.document.createElement("div");
    item.className = "item";
    Object.assign(item.style, { left: "0", top: "0", width: itemWidth + "pt", visibility: "hidden" });
    item.innerHTML = html;
    session.document.querySelector(".page").append(item);
    try {
      await Promise.all([...item.querySelectorAll("img")].map(image => image.decode().catch(() => {})));
      const height = item.getBoundingClientRect().height * .75;
      heightCache.set(key, height);
      return height;
    } finally { item.remove(); }
  }

  // A run ends at a passage or column boundary. Never move earlier questions past a later passage.
  function finishRun(limit = bottom) {
    if (!run) return;
    const positions = distributeKoreanRun(run.top, limit, run.questions.map(entry => entry.height));
    run.questions.forEach((entry, index) => {
      const y = positions[index], next = positions[index + 1] ?? null;
      entry.item.y = y;
      Object.assign(entry.question, { page: run.page + 1, column: run.column + 1, slot: index + 1 });
      plan.push({ id: entry.question.id, displayNumber: entry.question.displayNumber,
        sourceNumber: entry.question.sourceNumber, renderedHeightPt: entry.height,
        page: run.page + 1, column: run.column + 1, slot: index + 1, x: columns[run.column], y,
        questionBottomPt: y + entry.height, nextQuestionTopPt: next,
        questionGapPt: next === null ? null : next - y - entry.height, minimumQuestionGapPt: 26,
        gapSlackPt: next === null ? null : next - y - entry.height - 26,
        gapReason: run.questions.length === 1 ? "첫 문항 상단 고정" : run.questions.length === 2 ? "둘째 문항 세로 중앙" : "남는 여백 균등 배분" });
    });
    run = null;
  }

  function advanceColumn() {
    finishRun();
    column++;
    if (column === 2) { column = 0; page++; pages.push(api.newPage()); }
    cursor = columnTop(page);
  }

  for (const group of content.groups) {
    if (options.separateTypes === true && group.questions.length) {
      const type = group.questions[0].type;
      if (previousType !== type) {
        if (previousType !== null) advanceColumn();
        const label = typeHeading(type), labelWidth = type === "multiple" ? 110.52 : 79.26;
        if (page === 0 && column === 0 && pages[0].compact) pages[0].items.push(api.item(87.72, 111, `<div class="compact-type-box">${label}</div>`, labelWidth));
        else if (page === 0 && column === 0 && !pages[0].items.length) Object.assign(pages[0], { label, labelLeft: 87.72, labelWidth });
        else pages[page].items.push(api.item(columns[column] - .18, page === 0 && !pages[0].compact ? 231.06 : 160.14, `<div class="type-box">${label}</div>`, labelWidth));
        cursor = page === 0 && column === 0 && pages[0].compact ? 156.81 : page === 0 && !pages[0].compact ? 290.85 : 201.87;
      }
      previousType = type;
    }
    const units = linesByGroup.get(group.id);
    if (units) {
      const firstNumber = group.questions[0].displayNumber, lastNumber = group.questions.at(-1).displayNumber;
      const range = formatQuestionRanges(group.relatedQuestions || group.questions);
      const heading = `<div class="range-heading">${range} 다음 글을 읽고 물음에 답하시오.</div>`;
      const headingSpace = await measure(heading, width) + 13;
      let start = 0, segment = 0;
      while (start < units.length) {
        const first = start === 0, available = bottom - cursor - (first ? headingSpace : 0);
        const ends = [];
        for (let end = start + 1; end <= units.length; end++) {
          if (end === units.length || !units[end - 1].keepNext) ends.push(end);
        }
        function markup(end) {
          const kind = first && end === units.length ? "single" : first ? "start" : end === units.length ? "end" : "middle";
          return `<div class="passage ${kind}" data-passage-id="${api.escape(group.id)}" data-segment="${kind}">${units.slice(start, end).map(unit => unit.html).join("")}</div>`;
        }
        let low = 0, high = ends.length - 1, chosen = null;
        while (low <= high) {
          const middle = Math.floor((low + high) / 2), end = ends[middle];
          const html = markup(end), height = await measure(html, 317.8);
          if (height <= available - .15) { chosen = { end, html, height }; low = middle + 1; }
          else high = middle - 1;
        }
        if (!chosen) {
          if (page > 0 && Math.abs(cursor - columnTop(page)) < .1) {
            throw new Error("지문의 표·도판·보기 또는 한 행이 한 단보다 큽니다. 원문 구조를 확인해 주세요.");
          }
          advanceColumn();
          continue;
        }
        finishRun(cursor - 26);
        if (first) { pages[page].items.push(api.item(columns[column], cursor, heading, width)); cursor += headingSpace; }
        const y = cursor, last = chosen.end === units.length;
        pages[page].items.push(api.item(columns[column] - .18, cursor, chosen.html, 317.8, { passageId: group.id }));
        cursor += chosen.height;
        plan.push({ passageGroupId: group.id, displayRangeStart: firstNumber, displayRangeEnd: lastNumber,
          segment: first && last ? "single" : first ? "start" : last ? "end" : "middle",
          topBorder: first, bottomBorder: last, page: page + 1, column: column + 1,
          y, height: chosen.height, lines: chosen.end - start, segmentNumber: ++segment });
        start = chosen.end;
        if (!last) advanceColumn();
      }
      cursor += 26;
    }

    for (const entry of group.questions) {
      const question = questionsById.get(entry.id) || entry;
      const height = question.renderedHeightPt;
      if (!Number.isFinite(height)) throw new Error(`${question.name}: 문항 높이를 측정하지 못했습니다.`);
      if (height > bottom - columnTop(1) - .15) throw new Error(`${question.name}: 완결 문항이 한 단보다 큽니다. 원문 구조를 확인해 주세요.`);
      while (cursor + height > bottom - .15) advanceColumn();
      const item = api.item(columns[column], cursor, api.question(question, "korean"), width, { questionId: question.id });
      pages[page].items.push(item);
      if (!run) run = { page, column, top: cursor, questions: [] };
      run.questions.push({ question, item, height });
      cursor += height + 26;
    }
  }
  finishRun();
  plan.sort((a, b) => a.page - b.page || a.column - b.column || a.y - b.y);
  return { pages, plan };
}
