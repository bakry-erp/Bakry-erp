/* Bakry ERP V9.4.19 R6.3 HF63 — Offline, direct-download Arabic PDF renderer. */
(() => {
  'use strict';

  const PAGE_W = 1754;
  const PAGE_H = 1240;
  const COLORS = {
    navy: '#17365d', navy2: '#244b78', gold: '#d8b65a',
    ink: '#172033', muted: '#64748b', line: '#d8e1eb',
    pale: '#edf3f9', row: '#f7f9fc', white: '#ffffff'
  };

  const waitFrame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
  const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();

  function fitText(ctx, value, maxWidth) {
    let result = text(value);
    if (!result) return '';
    if (ctx.measureText(result).width <= maxWidth) return result;
    while (result.length > 1 && ctx.measureText(result + '…').width > maxWidth) {
      result = result.slice(0, -1);
    }
    return result + '…';
  }

  function createCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    return canvas;
  }

  function drawBase(ctx, report, pageNumber, pageLabel, totalPages = 0) {
    ctx.fillStyle = COLORS.white;
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.fillStyle = COLORS.gold;
    ctx.fillRect(0, 0, PAGE_W, 14);
    ctx.fillStyle = COLORS.navy;
    ctx.fillRect(0, 14, PAGE_W, 150);
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.white;
    ctx.font = 'bold 43px Cairo, Tahoma, Arial, sans-serif';
    ctx.fillText(text(report.showroom || 'معرض البكري'), PAGE_W - 72, 76);
    ctx.font = 'bold 31px Cairo, Tahoma, Arial, sans-serif';
    ctx.fillText(text(report.title || 'تقرير الجرد الشامل والتفصيلي'), PAGE_W - 72, 123);
    ctx.font = '21px Cairo, Tahoma, Arial, sans-serif';
    ctx.fillStyle = '#e5edf7';
    const branch = report.branchFilter === 'all' ? 'كل الفروع' : report.branchFilter;
    const period = `${report.dateFrom || 'بداية البيانات'} إلى ${report.dateTo || 'حتى اليوم'}`;
    ctx.textAlign = 'left';
    ctx.fillText(`التاريخ: ${text(report.createdAt)}  |  النطاق: ${text(branch)}  |  الفترة: ${text(period)}`, 72, 115);
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(72, PAGE_H - 62);
    ctx.lineTo(PAGE_W - 72, PAGE_H - 62);
    ctx.stroke();
    ctx.fillStyle = COLORS.muted;
    ctx.font = '18px Cairo, Tahoma, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('معرض البكري — تقرير مُنشأ آلياً من Bakry ERP', PAGE_W - 72, PAGE_H - 28);
    ctx.textAlign = 'left';
    ctx.fillText(`${pageLabel || 'تقرير الجرد'}  |  صفحة ${pageNumber.toLocaleString('ar-EG')}${totalPages>0?` من ${totalPages.toLocaleString('ar-EG')}`:''}`, 72, PAGE_H - 28);
  }

  function drawSummary(ctx, report) {
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.navy;
    ctx.font = 'bold 31px Cairo, Tahoma, Arial, sans-serif';
    ctx.fillText('الملخص التنفيذي', PAGE_W - 72, 225);
    const s = report.summary || {};
    const cards = [
      ['إجمالي الوحدات', s.units], ['المتاح بالمخزون', s.available],
      ['الوحدات المباعة', s.sold], ['قيمة تكلفة المخزون', `${Number(s.stockCost || 0).toLocaleString('ar-EG')} ج.م`],
      ['إجمالي المبيعات', `${Number(s.salesValue || 0).toLocaleString('ar-EG')} ج.م`],
      ['مديونية العملاء', `${Number(s.customerReceivables || 0).toLocaleString('ar-EG')} ج.م`],
      ['مستحقات الموردين', `${Number(s.supplierOutstanding || 0).toLocaleString('ar-EG')} ج.م`],
      ['صافي حركة الخزينة', `${Number(s.treasuryNet || 0).toLocaleString('ar-EG')} ج.م`]
    ];
    const gap = 18, cardW = (PAGE_W - 144 - gap * 3) / 4, cardH = 125;
    cards.forEach((card, i) => {
      const row = Math.floor(i / 4), col = i % 4;
      const x = PAGE_W - 72 - cardW - col * (cardW + gap);
      const y = 255 + row * (cardH + gap);
      ctx.fillStyle = '#f7f9fc';
      ctx.strokeStyle = COLORS.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 16);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = COLORS.muted;
      ctx.font = 'bold 21px Cairo, Tahoma, Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(text(card[0]), x + cardW - 22, y + 43);
      ctx.fillStyle = COLORS.navy;
      ctx.font = 'bold 30px Cairo, Tahoma, Arial, sans-serif';
      ctx.fillText(text(card[1]), x + cardW - 22, y + 91);
    });
    const countRows = Object.entries(report.recordCounts || {});
    ctx.fillStyle = COLORS.navy;
    ctx.font = 'bold 27px Cairo, Tahoma, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('عدد السجلات حسب القسم', PAGE_W - 72, 575);
    const x = 72, y = 600, w = PAGE_W - 144, rowH = 49, colW = w / 2;
    countRows.forEach((entry, i) => {
      const row = Math.floor(i / 2), col = i % 2;
      const cx = PAGE_W - 72 - colW - col * (colW + 18);
      const cy = y + row * rowH;
      ctx.fillStyle = i % 2 ? COLORS.row : COLORS.pale;
      ctx.fillRect(cx, cy, colW, rowH - 5);
      ctx.fillStyle = COLORS.ink;
      ctx.font = '20px Cairo, Tahoma, Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(fitText(ctx, entry[0], colW - 110), cx + colW - 20, cy + 31);
      ctx.textAlign = 'left';
      ctx.font = 'bold 21px Cairo, Tahoma, Arial, sans-serif';
      ctx.fillText(Number(entry[1] || 0).toLocaleString('ar-EG'), cx + 20, cy + 31);
    });
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = COLORS.line;
    ctx.beginPath();
    ctx.roundRect(72, 1050, PAGE_W - 144, 90, 12);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = COLORS.muted;
    ctx.font = '19px Cairo, Tahoma, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(fitText(ctx, report.note || 'تقرير قراءة فقط.', PAGE_W - 190), PAGE_W - 95, 1102);
  }

  function wrapCellText(ctx, value, maxWidth, maxLines) {
    const raw = text(value);
    if (!raw) return [''];
    const words = raw.split(' ');
    const lines = [];
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) { line = candidate; continue; }
      if (line) lines.push(line);
      line = ctx.measureText(word).width <= maxWidth ? word : fitText(ctx, word, maxWidth);
      if (lines.length >= maxLines) break;
    }
    if (lines.length < maxLines && line) lines.push(line);
    const consumed = lines.join(' ');
    if (consumed.length < raw.length && lines.length) lines[lines.length - 1] = fitText(ctx, `${lines[lines.length - 1]}…`, maxWidth);
    return lines.slice(0, maxLines);
  }

  function paginateTableRows(rows, columns) {
    const left=72,right=PAGE_W-72,width=right-left,colW=width/Math.max(1,columns.length);
    const fontSize=columns.length>10?15:18, maxLines=columns.length>10?2:3, lineHeight=fontSize+7;
    const measuringCanvas=createCanvas();
    const ctx=measuringCanvas.getContext('2d');
    ctx.font=`${fontSize}px Cairo, Tahoma, Arial, sans-serif`;
    const prepared=(rows||[]).map(row=>{
      const lines={}; let maxLineCount=1;
      columns.forEach(column=>{const value=row[column] instanceof Date?row[column].toLocaleDateString('ar-EG'):row[column];lines[column]=wrapCellText(ctx,value,colW-18,maxLines);maxLineCount=Math.max(maxLineCount,lines[column].length);});
      return {...row,__bakryLines:lines,__bakryHeight:Math.max(50,Math.min(92,maxLineCount*lineHeight+18))};
    });
    const pages=[];let current=[],height=0;const available=1140-(292+58);
    for(const row of prepared){
      if(current.length&&height+row.__bakryHeight>available){pages.push(current);current=[];height=0;}
      current.push(row);height+=row.__bakryHeight;
    }
    if(current.length||!pages.length)pages.push(current);
    measuringCanvas.width=1;measuringCanvas.height=1;
    return pages;
  }

  function drawTablePage(ctx, report, table, pageRows, pageIndex, totalPages) {
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.navy;
    ctx.font = 'bold 30px Cairo, Tahoma, Arial, sans-serif';
    ctx.fillText(text(table.title), PAGE_W - 72, 225);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '19px Cairo, Tahoma, Arial, sans-serif';
    ctx.fillText(`عدد السجلات: ${Number(table.rows.length).toLocaleString('ar-EG')}  |  الجزء ${pageIndex.toLocaleString('ar-EG')} من ${totalPages.toLocaleString('ar-EG')}`, PAGE_W - 72, 262);

    const columns=table.columns||[],left=72,right=PAGE_W-72,width=right-left,colW=width/Math.max(1,columns.length);
    const top=292,headerH=58,fontSize=columns.length>10?15:18,lineHeight=fontSize+7;
    ctx.fillStyle=COLORS.navy2;ctx.fillRect(left,top,width,headerH);
    ctx.font=`bold ${columns.length>10?16:19}px Cairo, Tahoma, Arial, sans-serif`;ctx.fillStyle=COLORS.white;
    columns.forEach((column,index)=>{const x=right-(index+1)*colW;ctx.textAlign='right';ctx.fillText(fitText(ctx,column,colW-16),x+colW-9,top+36);});
    let y=top+headerH;
    pageRows.forEach((row,rowIndex)=>{
      const rowH=Number(row.__bakryHeight)||50;
      ctx.fillStyle=rowIndex%2?COLORS.row:COLORS.white;ctx.fillRect(left,y,width,rowH);
      ctx.strokeStyle=COLORS.line;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(left,y+rowH);ctx.lineTo(right,y+rowH);ctx.stroke();
      ctx.font=`${fontSize}px Cairo, Tahoma, Arial, sans-serif`;ctx.fillStyle=COLORS.ink;ctx.textBaseline='middle';
      columns.forEach((column,index)=>{
        const x=right-(index+1)*colW,lines=row.__bakryLines?.[column]||wrapCellText(ctx,row[column],colW-18,columns.length>10?2:3);
        lines.forEach((line,lineIndex)=>{ctx.textAlign='right';ctx.fillText(line,x+colW-9,y+Math.min(rowH-10,14+lineIndex*lineHeight));});
      });
      y+=rowH;
    });
    ctx.strokeStyle=COLORS.line;ctx.strokeRect(left,top,width,y-top);ctx.textBaseline='alphabetic';
  }

  function canvasToJpeg(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('تعذر تحويل صفحة التقرير إلى صورة PDF.')), 'image/jpeg', 0.78);
    });
  }

  const encoder = new TextEncoder();
  const ascii = value => encoder.encode(value);
  function concat(parts) {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) { out.set(part, offset); offset += part.length; }
    return out;
  }

  async function buildPdf(pageBlobs) {
    const parts = [new Uint8Array([37,80,68,70,45,49,46,52,10,37,226,227,207,211,10])];
    const offsets = [0];
    let byteOffset = parts[0].length;
    const append = bytes => { parts.push(bytes); byteOffset += bytes.length; };
    const addObject = (id, chunks) => {
      offsets[id] = byteOffset;
      append(ascii(`${id} 0 obj\n`));
      for (const chunk of chunks) append(typeof chunk === 'string' ? ascii(chunk) : chunk);
      append(ascii('\nendobj\n'));
    };
    const pageCount = pageBlobs.length;
    addObject(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    const kids = pageBlobs.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    addObject(2, [`<< /Type /Pages /Count ${pageCount} /Kids [${kids}] >>`]);

    for (let i = 0; i < pageCount; i++) {
      const pageId = 3 + i * 3, imageId = pageId + 1, contentId = pageId + 2;
      const jpeg = new Uint8Array(await pageBlobs[i].blob.arrayBuffer());
      const page = pageBlobs[i];
      addObject(pageId, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`]);
      addObject(imageId, [
        `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
        jpeg,
        '\nendstream'
      ]);
      const stream = `q\n841.89 0 0 595.28 0 0 cm\n/Im0 Do\nQ`;
      addObject(contentId, [`<< /Length ${ascii(stream).length} >>\nstream\n${stream}\nendstream`]);
    }

    const xrefOffset = byteOffset;
    const maxId = 2 + pageCount * 3;
    const xref = [`xref\n0 ${maxId + 1}\n`, '0000000000 65535 f \n'];
    for (let id = 1; id <= maxId; id++) xref.push(`${String(offsets[id] || 0).padStart(10, '0')} 00000 n \n`);
    xref.push(`trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);
    append(ascii(xref.join('')));
    return new Blob(parts, { type: 'application/pdf' });
  }

  async function renderReport(report, status) {
    const pages = [];
    const tables = Object.entries(report.tables || {});
    const tablePageGroups = tables.map(([,table])=>paginateTableRows(Array.isArray(table.rows)?table.rows:[],table.columns||[]));
    const totalDocumentPages = 1 + tablePageGroups.reduce((sum,group)=>sum+group.length,0);
    let pageNumber = 1;
    let canvas = createCanvas();
    let ctx = canvas.getContext('2d', { alpha: false });
    drawBase(ctx, report, pageNumber, 'الملخص التنفيذي', totalDocumentPages);
    drawSummary(ctx, report);
    pages.push({ blob: await canvasToJpeg(canvas), width: canvas.width, height: canvas.height });
    canvas.width = 1; canvas.height = 1;
    await waitFrame();

    for (let tableIndex=0;tableIndex<tables.length;tableIndex++) {
      const [key,table]=tables[tableIndex];
      const rows = Array.isArray(table.rows) ? table.rows : [];
      const tablePages = tablePageGroups[tableIndex];
      const pageTotal = tablePages.length;
      for (let pageIndex = 0; pageIndex < pageTotal; pageIndex++) {
        canvas = createCanvas();
        ctx = canvas.getContext('2d', { alpha: false });
        pageNumber += 1;
        drawBase(ctx, report, pageNumber, table.title, totalDocumentPages);
        drawTablePage(ctx, report, table, tablePages[pageIndex], pageIndex + 1, pageTotal);
        pages.push({ blob: await canvasToJpeg(canvas), width: canvas.width, height: canvas.height });
        canvas.width = 1; canvas.height = 1;
        if (status) status.textContent = `جارٍ تجهيز ملف PDF — ${table.title} (${pageIndex + 1}/${pageTotal})`;
        await waitFrame();
      }
    }
    return pages;
  }

  async function download(report, status, filename) {
    if (!report?.tables) throw new Error('لا توجد بيانات جرد جاهزة للتصدير.');
    const pages = await renderReport(report, status);
    const blob = await buildPdf(pages);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename || `تقرير_الجرد_الشامل_${new Date().toISOString().slice(0,10)}.pdf`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return { pages: pages.length, bytes: blob.size };
  }

  async function downloadTableReport(report, table, filename) {
    if(!table||!Array.isArray(table.columns)||!Array.isArray(table.rows))throw new Error('بيانات التقرير غير مكتملة.');
    if(!table.columns.length||!table.rows.length)throw new Error('لا توجد سجلات فعلية في التقرير لإنشاء ملف PDF فارغ.');
    const tablePages=paginateTableRows(table.rows,table.columns),pages=[];
    for(let index=0;index<tablePages.length;index++){
      const canvas=createCanvas(),ctx=canvas.getContext('2d',{alpha:false});
      drawBase(ctx,{...report,title:report.title||table.title},index+1,table.title,tablePages.length);
      drawTablePage(ctx,report,table,tablePages[index],index+1,tablePages.length);
      pages.push({blob:await canvasToJpeg(canvas),width:canvas.width,height:canvas.height});
      canvas.width=1;canvas.height=1;await waitFrame();
    }
    const blob=await buildPdf(pages),url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download=filename||'تقرير.pdf';link.style.display='none';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    return {pages:pages.length,bytes:blob.size};
  }

  async function exportRows({title='تقرير معرض البكري',headers=[],rows=[],filename='تقرير.pdf',showroom='معرض البكري'}={}) {
    if(!Array.isArray(headers)||!Array.isArray(rows)||!headers.length)throw new Error('بيانات التقرير غير مكتملة.');
    if(!rows.length)throw new Error('لا توجد بيانات فعلية في التقرير لتصديرها إلى PDF.');
    const normalizedRows=rows.map(row=>{
      const values=Array.isArray(row)?row:headers.map(key=>row?.[key]);
      return Object.fromEntries(headers.map((key,index)=>[key,values[index]??'—']));
    });
    return downloadTableReport({showroom,title,createdAt:new Date().toLocaleDateString('ar-EG'),branchFilter:'كل البيانات'}, {title,columns:headers,rows:normalizedRows}, filename);
  }
  window.BakryInventoryAuditPDF = Object.freeze({ download, downloadTableReport, exportRows });
})();
