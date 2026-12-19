function readPrintFigure(image, limit = 1400) {
  const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  const width = canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;
  return { width, height, rgba, scale };
}

function printGridInk(figure) {
  const { width, height, rgba } = figure;
  const ink = new Uint8Array(width * height);
  for (let index = 0; index < ink.length; index++) {
    const at = index * 4;
    ink[index] = rgba[at] * .2126 + rgba[at + 1] * .7152 + rgba[at + 2] * .0722 < 193;
  }
  return { width, height, ink };
}

function printGridRulers({ width, height, ink }, vertical) {
  const across = vertical ? height : width, depth = vertical ? width : height;
  const minimum = Math.max(28, across * .135), gap = Math.max(3, Math.min(5, Math.round(across * .004)));
  const rulers = [];
  for (let position = 0; position < depth; position++) {
    let start = -1, last = -1, inkLength = 0, best = null;
    for (let offset = 0; offset <= across + gap; offset++) {
      let dark = false;
      if (offset < across) {
        for (let adjacent = Math.max(0, position - 2); adjacent <= Math.min(depth - 1, position + 2) && !dark; adjacent++) {
          dark = !!ink[vertical ? offset * width + adjacent : adjacent * width + offset];
        }
      }
      if (dark) {
        if (start < 0) start = offset;
        last = offset;
        inkLength++;
      } else if (start >= 0 && offset - last > gap) {
        const length = last - start + 1;
        if (length >= minimum && inkLength >= .73 * length && (!best || length > best.end - best.start)) {
          best = { position, start, end: last, strength: inkLength };
        }
        start = -1;
        inkLength = 0;
      }
    }
    if (!best) continue;
    const previous = rulers.at(-1);
    if (previous && position - previous.last <= 2 && Math.abs(best.start - previous.start) < across * .085 &&
        Math.abs(best.end - previous.end) < across * .085) {
      const line = best.strength > previous.strength ? best : previous;
      rulers[rulers.length - 1] = { ...line, last: position };
    } else rulers.push({ ...best, last: position });
  }
  return rulers;
}

function printGrids(bitmap, open) {
  const horizontal = printGridRulers(bitmap, false), vertical = printGridRulers(bitmap, true);
  const candidates = [];
  const margin = Math.max(6, bitmap.width * .017);
  for (const first of horizontal) {
    const rows = horizontal.filter(line => Math.abs(line.start - first.start) < margin && Math.abs(line.end - first.end) < margin);
    if (rows.length < 3 || rows[0] !== first) continue;
    const top = first.position, bottom = rows.at(-1).position;
    const step = (bottom - top) / (rows.length - 1);
    if (step < 13 || rows.some((line, index) => Math.abs(line.position - (top + index * step)) > step * .18)) continue;
    const columns = vertical.filter(line => Math.abs(line.start - top) < Math.max(8, step * .22) && Math.abs(line.end - bottom) < Math.max(8, step * .22));
    if (columns.length < (open ? 2 : 3)) continue;
    const left = columns[0].position, right = columns.at(-1).position;
    const firstClosed = Math.abs(first.start - left) < margin, lastClosed = Math.abs(first.end - right) < margin;
    const cutOnRight = firstClosed && !lastClosed && first.end >= bitmap.width - 3 && first.end - right > margin;
    const cutOnLeft = lastClosed && !firstClosed && first.start <= 2 && left - first.start > margin;
    if (open ? !(cutOnRight || cutOnLeft) : !(firstClosed && lastClosed)) continue;
    const columnStep = (right - left) / (columns.length - 1);
    if (columnStep < 13 || columns.some((line, index) => Math.abs(line.position - (left + index * columnStep)) > columnStep * .18)) continue;
    candidates.push({ left, right, top, bottom, rows, columns, step, columnStep, cutOnRight, cutOnLeft });
  }
  return candidates;
}

function samePrintGridContent(crop, grid, original, candidate) {
  const visibleColumns = grid.cutOnRight ? candidate.columns.slice(0, grid.columns.length) : candidate.columns.slice(-grid.columns.length);
  const scaleY = candidate.step / grid.step;
  const scaleX = (visibleColumns.at(-1).position - visibleColumns[0].position) / (grid.right - grid.left);
  if (Math.abs(Math.log(scaleY / scaleX)) > .13) return false;
  let sourceInk = 0, targetInk = 0, matches = 0;
  for (let y = grid.top + 3; y < grid.bottom - 3; y++) {
    if (grid.rows.some(line => Math.abs(y - line.position) <= 7)) continue;
    const py = Math.round(candidate.top + (y - grid.top) * scaleY);
    for (let x = Math.max(3, grid.cutOnRight ? grid.left + 4 : 3);
      x < Math.min(crop.width - 3, grid.cutOnRight ? crop.width - 3 : grid.right - 4); x++) {
      if (grid.columns.some(line => Math.abs(x - line.position) <= 7)) continue;
      const px = Math.round(grid.cutOnRight ? candidate.left + (x - grid.left) * scaleX : candidate.right + (x - grid.right) * scaleX);
      if (px < candidate.left + 5 || px > candidate.right - 5) continue;
      const inCrop = crop.ink[y * crop.width + x], inOriginal = original.ink[py * original.width + px];
      sourceInk += inCrop;
      targetInk += inOriginal;
      if (inCrop && (inOriginal || original.ink[py * original.width + px - 1] || original.ink[py * original.width + px + 1] ||
          original.ink[(py - 1) * original.width + px] || original.ink[(py + 1) * original.width + px])) matches++;
    }
  }
  return sourceInk >= 30 && matches / sourceInk >= .68 && matches / Math.max(1, targetInk) >= .61;
}

async function restorePrintGrid(cropped, loadOriginal) {
  const bitmap = printGridInk(cropped);
  const openGrids = printGrids(bitmap, true);
  if (!openGrids.length) return null;
  const original = new Image();
  try {
    original.src = await loadOriginal();
    await original.decode();
  } catch { return { src: null }; }
  const full = readPrintFigure(original, 1500), source = printGridInk(full);
  const matches = printGrids(source, false).filter(candidate => openGrids.some(grid =>
    candidate.rows.length === grid.rows.length && candidate.columns.length > grid.columns.length && samePrintGridContent(bitmap, grid, source, candidate)));
  if (matches.length !== 1) return { src: null };
  const {left, top, right, bottom} = matches[0];
  const padding = Math.max(4, Math.ceil(5 / full.scale));
  const x = Math.max(0, Math.floor(left / full.scale) - padding);
  const y = Math.max(0, Math.floor(top / full.scale) - padding);
  const width = Math.min(original.naturalWidth - x, Math.ceil(right / full.scale) + padding - x);
  const height = Math.min(original.naturalHeight - y, Math.ceil(bottom / full.scale) + padding - y);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(original, x, y, width, height, 0, 0, width, height);
  return { src: canvas.toDataURL('image/png') };
}
