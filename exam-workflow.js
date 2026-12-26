function compareExamText(a, b) {
  const x = String(a ?? "").trim(), y = String(b ?? "").trim();
  if (!x || !y) return !x === !y ? 0 : !x ? 1 : -1;
  return x.localeCompare(y, "ko", { numeric: true });
}

function examDifficulty(value) {
  const key = String(value ?? "").replace(/\s/g, "");
  const ranks = { "최하": 0, "하": 1, "중하": 2, "중": 3, "중상": 4, "상": 5, "최상": 6 };
  if (Object.hasOwn(ranks, key)) return ranks[key];
  return key && Number.isFinite(Number(key)) ? Number(key) : Infinity;
}

function notionSubjectNames(property, depth = 0) {
  if (!property || depth > 4) return [];
  const type = property.type;
  const split = value => typeof value === "string" ? value.split(/\s+·\s+|,|\r?\n/).map(name => name.trim()).filter(Boolean) : [];
  if (type === "select" || type === "status") return split(property[type]?.name);
  if (type === "multi_select") return (property.multi_select ?? []).flatMap(option => split(option?.name));
  if (type === "title" || type === "rich_text") {
    return split((property[type] ?? []).map(part => part.plain_text ?? part.text?.content ?? "").join(""));
  }
  if (type === "formula" && property.formula?.type === "string") return split(property.formula.string);
  if (type === "rollup" && property.rollup?.type === "array") {
    return (property.rollup.array ?? []).flatMap(value => notionSubjectNames(value, depth + 1));
  }
  return [];
}

function notionQuestionSubject(properties) {
  if (!properties) return undefined;
  const key = Object.hasOwn(properties, "과목") ? "과목" : Object.keys(properties).find(name => name.normalize("NFC").trim() === "과목");
  return key === undefined ? undefined : properties[key];
}

function withReadableQuestionSubject(entry) {
  const properties = entry.page?.properties;
  const property = notionQuestionSubject(properties);
  if (!property) return entry;
  const names = notionSubjectNames(property);
  if (!names.length) return entry;
  // The print bundle's property reader can consume multi-select but skips formulas and rollups.
  // Normalize on a copy so the original Notion response and selection revision remain untouched.
  return { ...entry, page: { ...entry.page, properties: { ...properties,
    과목: { type: "multi_select", multi_select: names.map(name => ({ name })) },
  } } };
}

function sortExamGroups(groups, order, read, number) {
  const get = (page, key) => page ? read(page, key) : "";
  const originalNumber = page => {
    const explicit = get(page, "원본 번호") || get(page, "번호");
    return explicit !== "" && Number.isFinite(Number(explicit)) ? Number(explicit) : number(page) ?? Infinity;
  };
  const compare = (a, b) => {
    const aPage = a.page, bPage = b.page;
    if (order === "number") return compareExamText(get(aPage, "이름"), get(bPage, "이름"));
    let result = 0;
    if (order === "unit") {
      result = compareExamText(get(aPage, "단원") || get(a.parent, "단원") || get(aPage, "분류") || get(a.parent, "분류"),
        get(bPage, "단원") || get(b.parent, "단원") || get(bPage, "분류") || get(b.parent, "분류"));
    } else if (order === "difficulty") {
      const x = examDifficulty(read(aPage, "난이도")), y = examDifficulty(read(bPage, "난이도"));
      result = x === y ? 0 : x < y ? -1 : 1;
    }
    const x = originalNumber(aPage), y = originalNumber(bPage);
    return result || (x === y ? 0 : x < y ? -1 : 1) || compareExamText(read(aPage, "이름"), read(bPage, "이름"));
  };
  const result = groups.map(group => ({ ...group, entries: group.entries.map(withReadableQuestionSubject).sort(compare) }));
  if (order !== "random") result.sort((a, b) => compare(a.entries[0], b.entries[0]));
  return result;
}

async function clearPrintedSelection(selectedPages, onProgress = () => {}) {
  const failures = [];
  const pages = [...new Map(selectedPages.map(page => [page.id, page])).values()];
  for (const [index, page] of pages.entries()) {
    onProgress(index, pages.length);
    let cleared = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      let retryAfter = 0;
      try {
        const response = await fetch(examApiOrigin + "/api/selection/clear", {
          method: "POST", credentials: "same-origin", keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(page), signal: AbortSignal.timeout(60_000),
        });
        if (response.ok) {
          cleared = true;
          break;
        }
        if (response.status !== 408 && response.status !== 429 && response.status < 500) break;
        const retry = response.headers.get("Retry-After");
        if (retry) retryAfter = Number(retry) * 1000 || Date.parse(retry) - Date.now();
      } catch {
        // A timed-out response can be retried because clearing is idempotent.
      }
      if (attempt < 3) {
        const delay = Math.min(60_000, Math.max(2 ** attempt * 1000, retryAfter || 0));
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
    if (!cleared) failures.push(page.id);
    if (index + 1 < pages.length) await new Promise(resolve => setTimeout(resolve, 360));
  }
  onProgress(pages.length, pages.length);
  return failures;
}
