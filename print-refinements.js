const printRefinementCss = `
.small,.subject,.laterSubject,.compactTitle{font-family:ExamGuideSans,PrintFallback,sans-serif!important}
.question,.question *,.passage,.passage *,.measure-source,.measure-source *,.answers-table,.answers-table *{color:#000!important}
.question svg [stroke]:not([stroke="none"]),.answers-table svg [stroke]:not([stroke="none"]){stroke:#000!important}
.question .katex svg [fill]:not([fill="none"]),.answers-table .katex svg [fill]:not([fill="none"]){fill:#000!important}
.figure img[data-print-width]{width:var(--print-image-width)!important;max-width:100%;height:auto;margin-inline:auto}
`;

function answerThirdValue(question, property) {
  const value = question.answerProperties?.[property] ?? (property === "단원" ? question.unit :
    property === "주제" ? question.topic : property === "출처" ? question.sourceOrganization : question.classification);
  if (property === "출처" && /^(평가원|교육청|LEET)$/i.test(String(value ?? "").trim())) {
    return question.name || question.answerProperties?.["이름"] || "";
  }
  return value;
}

const originalQuestionNumber = /^[\s\u200b-\u200f\u2060]*((?:[0-9０-９][\u200b-\u200f\u2060]*){1,3})[\s\u200b-\u200f\u2060]*[.．․](?![\u200b-\u200f\u2060]*[0-9０-９])[\s\u200b-\u200f\u2060]*/;
const longSourceNumber = /^[\s\u200b-\u200f\u2060]*((?:[0-9０-９][\u200b-\u200f\u2060]*){4,6})[\s\u200b-\u200f\u2060]*[.．․](?![\u200b-\u200f\u2060]*[0-9０-９])[\s\u200b-\u200f\u2060]*/;

function stripPrintedSourceNumber(html, sourceNumber) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const body = template.content;
  for (const block of body.children) {
    if (block.matches(".figure")) continue;
    if (!block.matches("p,.condition")) break;
    const nodes = body.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let leadingText = "";
    const leadingNodes = [];
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      if (node.parentElement.closest(".math")) break;
      leadingNodes.push(node);
      leadingText += node.data;
      if (leadingText.length >= 64) break;
    }
    if (!block.textContent.replace(/[\s\u200b-\u200f\u2060]/g, "") && !block.querySelector(".math")) continue;
    const long = leadingText.match(longSourceNumber);
    const label = leadingText.match(originalQuestionNumber) ||
      (long && Number(long[1].normalize('NFKC').replace(/[\u200b-\u200f\u2060]/g, '')) === sourceNumber ? long : null);
    if (!label) break;
    let remaining = label[0].length;
    for (const node of leadingNodes) {
      const length = Math.min(remaining, node.length);
      node.deleteData(0, length);
      remaining -= length;
      if (!remaining) break;
    }
    if (!block.textContent.trim() && !block.querySelector(".math,img")) block.remove();
    return template.innerHTML;
  }
  return html;
}

function printPercentile(values, fraction) {
  const ordered = [...values].sort((a,b) => a-b);
  return ordered[Math.min(ordered.length-1, Math.floor((ordered.length-1)*fraction))] || 0;
}

const digitSampleWidth = 12, digitSampleHeight = 18;
const printLabelTemplates = new Map();
const labelCharacters = {
  digit: "0123456789", capital: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", lower: "abcdefghijklmnopqrstuvwxyz",
  greek: "αβγδεθλμπρστφωΔΣΩ", hangul: "가나다라마바사아자차카타파하점축수명원칸형행열앞뒤위아래좌우중끝",
};

function digitSignature(points, stride, x, y, width, height) {
  const cells = new Float32Array(digitSampleWidth * digitSampleHeight);
  const scaleX = digitSampleWidth / width, scaleY = digitSampleHeight / height;
  for (const point of points) {
    const px = point % stride - x, py = Math.floor(point / stride) - y;
    const left = px * scaleX, top = py * scaleY;
    const right = (px + 1) * scaleX, bottom = (py + 1) * scaleY;
    for (let row = Math.floor(top); row < Math.min(digitSampleHeight, bottom); row++) {
      const coveredHeight = Math.min(row + 1, bottom) - Math.max(row, top);
      for (let column = Math.floor(left); column < Math.min(digitSampleWidth, right); column++) {
        const coveredWidth = Math.min(column + 1, right) - Math.max(column, left);
        cells[row * digitSampleWidth + column] += coveredHeight * coveredWidth;
      }
    }
  }
  return cells;
}

function getPrintLabelTemplates(kind) {
  if (printLabelTemplates.has(kind)) return printLabelTemplates.get(kind);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const context = canvas.getContext("2d", {willReadFrequently:true});
  const templates = [];
  const fonts = kind === "hangul" ? ['"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR", sans-serif',
    '"Batang", AppleMyungjo, "Noto Serif CJK KR", serif'] : ['"Times New Roman"', "Arial"];
  const angles = kind === "tilted" ? [-45, -25, -12, 12, 25, 45] : [0];
  const characters = labelCharacters[kind] || labelCharacters.digit;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  for (const font of fonts) {
    for (const style of ['digit', 'capital'].includes(kind) ? ['400', '700'] : kind === 'lower' ? ['400', 'italic 400'] : ['400']) {
      context.font = `${style} 68px ${font}`;
      for (const glyph of new Set(characters)) {
        for (const angle of angles) {
          const radians = angle * Math.PI / 180, cosine = Math.cos(radians), sine = Math.sin(radians);
          context.clearRect(0, 0, 96, 96);
          context.setTransform(cosine, sine, -sine, cosine, 48, 48);
          context.fillText(glyph, 0, 23);
          context.resetTransform();
          const pixels = context.getImageData(0, 0, 96, 96).data;
          let left = 96, top = 96, right = 0, bottom = 0;
          const ink = [];
          for (let p = 0; p < 96 * 96; p++) {
            if (pixels[p * 4 + 3] < 128) continue;
            const x = p % 96, y = Math.floor(p / 96);
            left = Math.min(left, x); right = Math.max(right, x);
            top = Math.min(top, y); bottom = Math.max(bottom, y);
            ink.push(p);
          }
          if (!ink.length) continue;
          const width = right - left + 1, height = bottom - top + 1;
          templates.push({glyph, aspect:width / height, signature:digitSignature(ink, 96, left, top, width, height)});
        }
      }
    }
  }
  printLabelTemplates.set(kind, templates);
  return templates;
}

function scorePrintLabel(signature, aspect, kind) {
  const scores = new Map();
  for (const template of getPrintLabelTemplates(kind)) {
    if (Math.abs(Math.log(aspect / template.aspect)) > .45) continue;
    let overlap = 0, total = 0;
    for (let i = 0; i < signature.length; i++) {
      overlap += Math.min(signature[i], template.signature[i]);
      total += signature[i] + template.signature[i];
    }
    const score = 2 * overlap / total;
    scores.set(template.glyph, Math.max(score, scores.get(template.glyph) || 0));
  }
  const [best, next] = [...scores].sort((a, b) => b[1] - a[1]);
  const floor = kind === 'hangul' ? .78 : kind === 'tilted' ? .72 : .74;
  if (!best || best[1] < floor || (best[1] < .88 && best[1] - (next?.[1] || 0) < .024)) return null;
  return { glyph: best[0], kind: kind === 'tilted' ? 'digit' : kind, score: best[1] };
}

function recognizePrintGlyph(signature, aspect, rotated) {
  const matches = [];
  for (const kind of Object.keys(labelCharacters)) {
    if (kind === 'hangul' && aspect < .59) continue;
    const match = scorePrintLabel(signature, aspect, kind);
    if (match) matches.push(match);
  }
  if (rotated && !matches.some(match => match.score >= .84)) {
    const angledDigit = scorePrintLabel(signature, aspect, 'tilted');
    if (angledDigit) matches.push(angledDigit);
  }
  return matches.sort((a, b) => b.score - a.score)[0];
}

// Estimate the dominant printed letter height, without sending an image to an
// OCR service. Rulers are removed only from the analysis mask.
function detectImageTextMetrics(rgba, width, height, minGlyphHeight = 7) {
  const count = width*height, ink = new Uint8Array(count);
  let colored = 0;
  for (let p=0; p<count; p++) {
    const i=p*4, alpha=rgba[i+3]/255;
    const r=255+(rgba[i]-255)*alpha, g=255+(rgba[i+1]-255)*alpha, b=255+(rgba[i+2]-255)*alpha;
    const dark=Math.min(r,g,b);
    if (Math.max(r,g,b)-dark>28 && dark<220) colored++;
    if (dark<165) ink[p]=1;
  }
  const horizontal=Math.max(35,Math.floor(width*.4)), vertical=Math.max(35,Math.floor(height*.35));
  const ruledRows = [], ruledColumns = [];
  const originalInk = ink.slice();
  for (let y=0; y<height; y++) {
    let start=-1;
    for (let x=0; x<=width; x++) {
      if (x<width && ink[y*width+x]) { if(start<0) start=x; }
      else if(start>=0) {
        if(x-start>=horizontal) {
          if(x-start>=width*.75) ruledRows.push(y);
          ink.fill(0,y*width+start,y*width+x);
        }
        start=-1;
      }
    }
  }
  for (let x=0; x<width; x++) {
    let start=-1;
    for (let y=0; y<=height; y++) {
      if (y<height && originalInk[y*width+x]) { if(start<0) start=y; }
      else if(start>=0) {
        if(y-start>=vertical) {
          if(y-start>=height*.35) ruledColumns.push(x);
          for(let row=start;row<y;row++) ink[row*width+x]=0;
        }
        start=-1;
      }
    }
  }
  const countRulers = offsets => offsets.filter((offset,index) => !index || offset-offsets[index-1]>4).length;
  const table = countRulers(ruledRows)>=3 && countRulers(ruledColumns)>=2;
  const queue=new Int32Array(count), components=[], labels=[], fragments=[];
  for (let p=0; p<count; p++) {
    if(!ink[p]) continue;
    let head=0,tail=1,area=0,x0=p%width,x1=x0,y0=Math.floor(p/width),y1=y0;
    queue[0]=p;ink[p]=0;
    while(head<tail) {
      const index=queue[head++],x=index%width,y=Math.floor(index/width);area++;
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
        const nx=x+dx,ny=y+dy;
        if(nx<0||nx>=width||ny<0||ny>=height) continue;
        const next=ny*width+nx;
        if(ink[next]) {ink[next]=0;queue[tail++]=next;}
      }
    }
    const w=x1-x0+1,h=y1-y0+1,density=area/(w*h);
    if (fragments.length < 800 && h>=2 && h<=height*.42 && w>=2 && w<=width*.24 && w/h<=1.6 && area>=5 &&
        density>=.09 && (h>=minGlyphHeight*.48 || h<=8)) {
      fragments.push({x:x0,y:y0,w,h,points:queue.slice(0,tail)});
    }
    if(h<5||w<2||h>height*.42||w>width*.4||w/h>3.2||h/w>10||area<8||density<.06||density>.97) continue;
    components.push({x:x0,y:y0,w,h,area,cx:(x0+x1)/2,cy:(y0+y1)/2});
    if (h >= minGlyphHeight && w/h >= .15 && w/h <= 1.28 && density >= .12) {
      const signature = digitSignature(queue.subarray(0, tail), width, x0, y0, w, h);
      const glyph = recognizePrintGlyph(signature, w/h, !table && height >= width * .65);
      if (glyph) {
        // A narrow stroke can look like I or l to the template matcher. Serifs
        // on both ends are useful evidence when this is the only possible label.
        const band = (start, end) => {
          let sum = 0;
          for (let row = start; row < end; row++) for (let col = 0; col < digitSampleWidth; col++) {
            sum += signature[row * digitSampleWidth + col];
          }
          return sum / (end - start);
        };
        const cappedStem = /^[Il]$/.test(glyph.glyph) &&
          Math.min(band(0, 3), band(15, 18)) > band(5, 13) * 1.3;
        if (x0 > 0 && y0 > 0 && x1 < width - 1 && y1 < height - 1) {
          labels.push({...glyph,x:x0,y:y0,w,h,cappedStem});
        }
      }
    }
  }
  // Dotted letters and disconnected strokes can be separate pixel components.
  for (const lower of fragments) {
    if (lower.h < minGlyphHeight * .6) continue;
    const upper = fragments.find(part => part.h < lower.h * .55 &&
      part.y + part.h <= lower.y && lower.y - part.y - part.h <= lower.h * .42 &&
      Math.min(part.x + part.w, lower.x + lower.w) - Math.max(part.x, lower.x) > 0);
    if (!upper) continue;
    const x = Math.min(upper.x,lower.x), y = upper.y;
    const w = Math.max(upper.x+upper.w,lower.x+lower.w)-x, h = lower.y+lower.h-y;
    if (h < minGlyphHeight || w / h > 1.3) continue;
    const points = new Int32Array(upper.points.length+lower.points.length);
    points.set(upper.points); points.set(lower.points,upper.points.length);
    const glyph = recognizePrintGlyph(digitSignature(points,width,x,y,w,h),w/h,false);
    const joined = !!glyph && /^[ij]$/.test(glyph.glyph) && upper.h <= lower.h * .35 &&
      upper.w <= lower.w && upper.w / upper.h >= .65 && upper.w / upper.h <= 1.8;
    if (glyph?.score >= (joined ? .74 : .79)) {
      const duplicate = labels.findIndex(label => label.x === lower.x && label.y === lower.y);
      if (duplicate >= 0) labels.splice(duplicate, 1);
      labels.push({...glyph,x,y,w,h,joined});
    }
  }
  // A syllable can have two separate radicals. Accept a joined shape only
  // when the parts align and a Hangul template confirms the combined ink.
  if (!table) {
    const used = new Set();
    for (const left of fragments) {
      if (used.has(left) || left.h < minGlyphHeight || left.w < 3) continue;
      const right = fragments.find(part => part.x >= left.x + left.w && part.h >= minGlyphHeight &&
        !used.has(part) && part.x - left.x - left.w <= Math.max(3, left.h * .24) &&
        Math.min(left.y + left.h, part.y + part.h) - Math.max(left.y, part.y) >= Math.min(left.h, part.h) * .72 &&
        Math.min(left.h, part.h) >= Math.max(left.h, part.h) * .59);
      if (!right) continue;
      const x = left.x, y = Math.min(left.y, right.y), w = right.x + right.w - x;
      const h = Math.max(left.y + left.h, right.y + right.h) - y;
      if (w / h < .66 || w / h > 1.3) continue;
      const belongs = label => [left,right].some(part => label.x === part.x && label.y === part.y);
      if (labels.some(label => belongs(label) && label.kind === 'digit' && label.score >= .82)) continue;
      const points = new Int32Array(left.points.length + right.points.length);
      points.set(left.points); points.set(right.points, left.points.length);
      const glyph = scorePrintLabel(digitSignature(points,width,x,y,w,h),w/h,'hangul');
      if (!glyph || glyph.score < .82) continue;
      for (let i = labels.length - 1; i >= 0; i--) if (belongs(labels[i])) labels.splice(i, 1);
      labels.push({...glyph,x,y,w,h}); used.add(left); used.add(right);
    }
  }
  if(components.length<8) return {height:0,confidence:0,colored,table,labels};
  const clusters=[];
  for(const component of [...components].sort((a,b)=>a.h-b.h)) {
    let cluster=clusters.find(candidate=>Math.abs(candidate.height-component.h)<=Math.max(2,candidate.height*.18));
    if(!cluster) {cluster={height:component.h,members:[]};clusters.push(cluster);}
    cluster.members.push(component);
    cluster.height=printPercentile(cluster.members.map(item=>item.h),.5);
  }
  let best=null;
  for(const cluster of clusters) {
    if(cluster.members.length<6) continue;
    const h=cluster.height, lines=[];
    for(const component of [...cluster.members].sort((a,b)=>a.cy-b.cy)) {
      let line=lines.find(candidate=>Math.abs(candidate.cy-component.cy)<=h*.4);
      if(!line) {line={cy:component.cy,members:[]};lines.push(line);}
      line.members.push(component);
      line.cy=line.members.reduce((sum,item)=>sum+item.cy,0)/line.members.length;
    }
    const accepted=[];let runs=0;
    for(const line of lines) {
      let run=[];
      function finish() {
        if(run.length>=3 && run.at(-1).x+run.at(-1).w-run[0].x>=h*1.5) {accepted.push(...run);runs++;}
        run=[];
      }
      for(const item of line.members.sort((a,b)=>a.x-b.x)) {
        if(run.length && item.x-(run.at(-1).x+run.at(-1).w)>h*3) finish();
        run.push(item);
      }
      finish();
    }
    if(accepted.length<6) continue;
    const score=accepted.length*Math.sqrt(h),confidence=Math.min(1,accepted.length/16)*Math.min(1,runs/2);
    if(!best||score>best.score) best={height:printPercentile(accepted.map(item=>item.h),.65),confidence,score};
  }
  // Disconnected Hangul radicals can be shorter than a syllable. Merge their
  // aligned vertical bands only when multiple rows support the same height.
  if(best) {
    const rows=new Uint16Array(height);
    for(const component of components) if(component.h>=best.height*.4 && component.h<=best.height*1.5) {
      for(let y=component.y;y<component.y+component.h;y++) rows[y]+=component.w;
    }
    const bands=[];let start=-1,last=-1;
    for(let y=0;y<=height;y++) {
      if(y<height&&rows[y]>=Math.max(4,width*.008)) {if(start<0)start=y;last=y;}
      else if(start>=0 && y-last>Math.max(2,Math.min(6,best.height*.2))) {bands.push(last-start+1);start=-1;}
    }
    const plausible=bands.filter(h=>h>=best.height*1.6&&h<=best.height*2.6);
    if(plausible.length>=2 && plausible.length>=bands.length*.5) best.height=printPercentile(plausible,.5);
  }
  return {height:best?.height||0,confidence:best?.confidence||0,colored,table,labels};
}

function printMonochromeImage(image) {
  const limit=4096,scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const context=canvas.getContext("2d",{willReadFrequently:true});
  context.fillStyle="#fff";context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
  const data=context.getImageData(0,0,canvas.width,canvas.height);
  for(let i=0;i<data.data.length;i+=4) {
    const gray=Math.round(data.data[i]*.2126+data.data[i+1]*.7152+data.data[i+2]*.0722);
    data.data[i]=gray;data.data[i+1]=gray;data.data[i+2]=gray;
  }
  context.putImageData(data,0,0);return canvas.toDataURL("image/png");
}

function selectPrintLabelScale(labels, reference) {
  // Normalize ink height by the same printed glyph, so a lower-case letter
  // and a capital/digit can agree even when their pixel heights differ.
  const samples = [];
  for (const label of labels) {
    const scale = label.h / reference.glyph(label);
    if (!(scale > 0) || !Number.isFinite(scale) || label.score < .74) continue;
    const stroke = /^[Il]$/.test(label.glyph) && !label.cappedStem && !label.joined;
    const outline = /^[Oo]$/.test(label.glyph) && label.w / label.h > .76;
    const dependable = !stroke && label.score >= (label.joined ? .74 : outline ? .94 : .78);
    const weight = (.22 + (label.score - .74) * 2) * (stroke ? .18 : outline ? .5 : 1);
    samples.push({ scale, dependable, support: !stroke && !outline, weight });
  }
  samples.sort((a,b) => a.scale - b.scale);
  let right = 0, score = 0, dependable = 0, support = 0, best;
  for (let left = 0; left < samples.length; left++) {
    // Allow different fonts and scan quality within one printed text-size band.
    while (right < samples.length && samples[right].scale <= samples[left].scale * 1.24) {
      const sample = samples[right++];
      score += sample.weight; dependable += Number(sample.dependable); support += Number(sample.support);
    }
    if ((dependable || support >= 2) && (!best || score > best.score + 1e-8)) {
      best = { left, right, score };
    }
    const sample = samples[left];
    score -= sample.weight; dependable -= Number(sample.dependable); support -= Number(sample.support);
  }
  if (!best) return 0;
  // A stray speck or diagram contour at another scale must not replace a
  // lone valid letter, or a row of consistently sized numbers.
  let sum = 0;
  for (let i = best.left; i < best.right; i++) {
    sum += samples[i].weight;
    if (sum >= best.score / 2 - 1e-8) return samples[i].scale;
  }
  return samples[best.right - 1].scale;
}

function measurePrintReference(doc, style, math) {
  const context = doc.createElement('canvas').getContext('2d');
  const em = parseFloat(style.fontSize) || 15;
  const family = style.fontFamily || 'serif';
  const bodyFace = style.fontStyle + ' ' + style.fontWeight;
  const mathFamily = math ? `KaTeX_Main, ${family}` : family;
  const glyphHeights = new Map();
  function inkHeight(text, face, fonts, fallback) {
    if (!context) return em * fallback;
    // Larger canvas metrics give subpixel precision at the actual print size.
    context.font = `${face} ${em * 4}px ${fonts}`;
    const m = context.measureText(text);
    return ((m.actualBoundingBoxAscent || 0) + (m.actualBoundingBoxDescent || 0)) / 4 || em * fallback;
  }
  const glyph = label => {
    const key = `${label.kind}:${label.glyph}`;
    if (!glyphHeights.has(key)) {
      const body = label.kind === 'hangul' || !math;
      const fallback = label.kind === 'hangul' ? .78 : label.kind === 'lower' ? .52 : .68;
      glyphHeights.set(key, inkHeight(label.glyph, body ? bodyFace : 'normal 400', body ? family : mathFamily, fallback));
    }
    return glyphHeights.get(key);
  };
  return { text: glyph({kind:'hangul', glyph:'가'}), digit: glyph({kind:'digit', glyph:'0'}), glyph };
}

function printImageBounds(session, image, qcontent, box) {
  const figure = image.closest('.figure');
  const figureStyle = session.window.getComputedStyle(figure);
  const numeric = value => parseFloat(value) || 0;
  const figureWidth = figure.clientWidth - numeric(figureStyle.paddingLeft) - numeric(figureStyle.paddingRight);
  const containerWidth = qcontent.clientWidth || box.width;
  const available = Math.min(figureWidth > 0 ? figureWidth : box.width, containerWidth);
  const style = session.window.getComputedStyle(image);
  const px = value => value.endsWith('px') ? numeric(value) : Infinity;
  return { width: Math.min(available, style.maxWidth.endsWith('%') ? available * numeric(style.maxWidth) / 100 : px(style.maxWidth)),
    height: px(style.maxHeight) };
}

function printFigureWidth(box, image, metrics, reference, math, fullImage, bounds) {
  const aspect = image.naturalHeight / image.naturalWidth;
  if (!(aspect > 0) || !(box.width > 0)) return 0;
  const labelScale = fullImage ? 0 : selectPrintLabelScale(metrics.labels, reference);
  const bodyRatio = metrics.height * box.width / metrics.analysisWidth / (metrics.table ? reference.digit : reference.text);
  let width = box.width;
  if (labelScale) width = metrics.analysisWidth / labelScale;
  else if (metrics.confidence >= .7 && bodyRatio > 1.5) width *= 1.04 / bodyRatio;

  let maxHeight = bounds.height;
  if (math && !fullImage) {
    if (aspect > .65 && Math.max(box.height, width * aspect) > 320) maxHeight = Math.min(maxHeight, 303);
    // Preserve the fallback for low-resolution graphics without a reliable
    // label. For labeled ones prefer legibility within the actual column.
    if (!labelScale && box.width > 180 && image.naturalWidth < box.width * .96) {
      width = Math.min(width, image.naturalWidth * .85);
    }
  }
  return Math.min(width, bounds.width, maxHeight / aspect) * .75;
}

async function harmonizePrintImages(session, content) {
  const cache = new Map(), references = new Map();
  const doc = session.document;
  await doc.fonts?.ready;
  const questions = new Map(content?.questions.map(question => [question.id, question]));
  for (const article of doc.querySelectorAll(content ? '.question' : '.measure-source')) {
    const question = questions.get(article.dataset.questionId);
    if (content && !question) continue;
    const qcontent = content ? article.querySelector('.qcontent') : article;
    if (!qcontent?.querySelector('.figure img')) continue;
    const math = !!question && !article.classList.contains('korean');
    const prose = qcontent.querySelector('.prose') || qcontent;
    const style = session.window.getComputedStyle(prose);
    const fontKey = [math, style.fontFamily, style.fontSize, style.fontStyle, style.fontWeight].join(':');
    if (!references.has(fontKey)) {
      if (math) await doc.fonts?.load(`${style.fontSize} KaTeX_Main`, '0123456789ABCxyz').catch(() => {});
      references.set(fontKey, measurePrintReference(doc, style, math));
    }
    const reference = references.get(fontKey);
    for(const image of qcontent.querySelectorAll(".figure img")) {
      try {
        await image.decode();
        const fullImage = !!image.closest('.full-image');
        let data=cache.get(image.src);
        if(!data) {
          const initial = image.src;
          let raster = readPrintFigure(image, 1200);
          if (math && !fullImage && question.loadOriginalFigure && raster.width / raster.height >= .5 && raster.width / raster.height <= 2.4) {
            const restored = await restorePrintGrid(raster, question.loadOriginalFigure);
            if (restored?.src) {
              image.src = restored.src;
              await image.decode();
              raster = readPrintFigure(image, 1200);
            } else if (restored) {
              content.warnings.push({ code: 'clipped-grid', name: question.name });
            }
          }
          // Use a raster-space floor, independent of the provisional display
          // size. Otherwise a tiny printed label is rejected before sizing.
          data={...detectImageTextMetrics(raster.rgba,raster.width,raster.height),analysisWidth:raster.width,restored:image.src!==initial?image.src:null};
          if(data.colored>5) data.monochrome=printMonochromeImage(image);
          if (!data.restored && !question?.loadOriginalFigure) cache.set(initial,data);
        }
        const box=image.getBoundingClientRect();
        const width=printFigureWidth(box,image,data,reference,math,fullImage,printImageBounds(session,image,qcontent,box));
        if (width > 0 && Math.abs(width - box.width * .75) > .25) {
          image.style.setProperty("width",width+"pt","important");
          image.style.setProperty("--print-image-width",width+"pt");
          image.dataset.printWidth=String(width);
        }
        if(data.monochrome) {image.src=data.monochrome;await image.decode();}
      } catch { /* Leave uncertain or unreadable image sizing unchanged. */ }
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(question) question.html=qcontent.innerHTML;
  }
}
