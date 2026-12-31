/* Bakry ERP V9.4.22 R6.6 HF66 — shared A4 print and Word export services. */
(() => {
  'use strict';

  const WORD_STYLE = `
    @page WordSection1 { size: A4 portrait; margin: 14mm 11mm 17mm; mso-header-margin: 7mm; mso-footer-margin: 9mm; mso-footer: f1; }
    @page WordSection1Landscape { size: A4 landscape; margin: 11mm 10mm 15mm; mso-page-orientation: landscape; mso-header-margin: 6mm; mso-footer-margin: 8mm; mso-footer: f1; }
    body { font-family: Tahoma, Arial, sans-serif; direction: rtl; color: #172033; font-size: 9.5pt; line-height: 1.55; }
    .WordSection1 { page: WordSection1; }
    .MsoFooter { margin: 0; text-align: center; color: #64748b; font-size: 8pt; font-family: Tahoma, Arial, sans-serif; }
    .bakry-word-footer { mso-element: footer; }
    .bakry-word-page-field { mso-field-code: PAGE; }
    .bakry-word-pages-field { mso-field-code: NUMPAGES; }
    .WordSection1.is-landscape { page: WordSection1Landscape; }
    h1, h2, h3, h4 { page-break-after: avoid; break-after: avoid; }
    table { width: 100%; border-collapse: collapse; table-layout: auto; page-break-inside: auto; break-inside: auto; }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: right; vertical-align: top; overflow-wrap: anywhere; word-break: normal; }
    th { background: #e8eef5; color: #172033; font-weight: 700; }
    img { max-width: 100%; }
    .a4-keep-together { page-break-inside: avoid; break-inside: avoid; }
    .a4-page-break { page-break-before: always; break-before: page; }
    .bakry-word-footer { padding-top: 2mm; border-top: 1px solid #cbd5e1; }
    @media print { thead { display: table-header-group; } tr { break-inside: avoid; page-break-inside: avoid; } }
  `;

  function injectWordStyles(source, orientation = 'portrait') {
    let html = String(source || '').trim();
    const landscapeClass = orientation === 'landscape' ? ' is-landscape' : '';
    const style = `<style>${WORD_STYLE}</style>`;
    if (!/<html[\s>]/i.test(html)) html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"></head><body>${html}</body></html>`;
    if (/<\/head>/i.test(html)) html = html.replace(/<\/head>/i, `${style}</head>`);
    else html = html.replace(/(<html[^>]*>)/i, `$1<head><meta charset="utf-8">${style}</head>`);
    if (!/<body[\s>]/i.test(html)) html = html.replace(/<\/html>/i, '<body></body></html>');
    const footer = `<div id="f1" class="bakry-word-footer" style="mso-element:footer"><p class="MsoFooter">معرض البكري — صفحة <span class="bakry-word-page-field"><span style="mso-element:field-begin"></span><span style="mso-field-code: PAGE">1</span><span style="mso-element:field-end"></span></span> من <span class="bakry-word-pages-field"><span style="mso-element:field-begin"></span><span style="mso-field-code: NUMPAGES">1</span><span style="mso-element:field-end"></span></span></p></div>`;
    html = html.replace(/<body([^>]*)>/i, (_all, attrs) => `<body${attrs}>${footer}<div class="WordSection1${landscapeClass}">`);
    if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, `</div></body>`);
    else html += '</div>';
    return html;
  }

  function downloadWord({ html, filename = 'تقرير_معرض_البكري.doc', orientation = 'portrait' } = {}) {
    if (!html) throw new Error('لا يوجد محتوى جاهز لتصدير Word.');
    const documentHtml = injectWordStyles(html, orientation);
    const blob = new Blob(['\ufeff', documentHtml], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return { bytes: blob.size, filename };
  }

  function cleanupPrintRoot(root) {
    if (root?.isConnected) root.remove();
    document.body.classList.remove('bakry-a4-print-isolated');
    window.removeEventListener('afterprint', cleanupAfterPrint);
  }
  let activePrintRoot = null;
  function cleanupAfterPrint() { cleanupPrintRoot(activePrintRoot); activePrintRoot = null; }

  function printElement(target, { orientation = 'portrait', title = '' } = {}) {
    const source = typeof target === 'string' ? document.getElementById(target) : target;
    if (!source) throw new Error('لم يتم العثور على المحتوى المطلوب طباعته.');
    cleanupPrintRoot(activePrintRoot);
    const root = document.createElement('div');
    root.className = `bakry-a4-print-root${orientation === 'landscape' ? ' is-landscape' : ''}`;
    root.setAttribute('dir', 'rtl');
    if (title) root.setAttribute('aria-label', title);
    const clone = source.cloneNode(true);
    clone.removeAttribute('id');
    clone.classList?.add('bakry-print-document');
    root.dataset.bakryPrintSurface = 'true';
    root.dataset.bakryPrintOrientation = orientation === 'landscape' ? 'landscape' : 'portrait';
    root.appendChild(clone);
    document.body.appendChild(root);
    activePrintRoot = root;
    document.body.classList.add('bakry-a4-print-isolated');
    window.addEventListener('afterprint', cleanupAfterPrint, { once: true });
    try { window.print(); }
    catch (error) { cleanupAfterPrint(); throw error; }
    setTimeout(() => { if (activePrintRoot === root) cleanupAfterPrint(); }, 90000);
    return true;
  }

  window.BakryDocumentExport = Object.freeze({ downloadWord, injectWordStyles });
  window.BakryPrintManager = Object.freeze({ printElement, cleanup: cleanupAfterPrint });
})();
