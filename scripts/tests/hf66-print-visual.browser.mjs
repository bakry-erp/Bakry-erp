import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const html = await readFile(resolve(rootDir, 'index.html'), 'utf8');

function attributes(tag) {
  const values = {};
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    values[match[1].toLowerCase()] = match[2] ?? match[3] ?? '';
  }
  return values;
}

const styles = [];
for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
  const attrs = attributes(match[0]);
  if (!String(attrs.rel || '').toLowerCase().split(/\s+/).includes('stylesheet')) continue;
  const href = String(attrs.href || '').split('?')[0];
  if (!href || /^(?:https?:|data:|\/\/)/i.test(href)) continue;
  const file = resolve(rootDir, decodeURIComponent(href.replace(/^\.\//, '')));
  styles.push(await readFile(file, 'utf8'));
}
if (!styles.length) throw new Error('No application stylesheets found for print visual regression.');

const base = pathToFileURL(rootDir + '/').href;
const fixtureHtml = html
  .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
  .replace(/<link\b[^>]*>/gi, tag => /rel\s*=\s*["'][^"']*stylesheet/i.test(tag) ? '' : tag)
  .replace(/<head([^>]*)>/i, (_match, attrs) =>
    '<head' + attrs + '><base href="' + base + '"><style>' + styles.join('\n') + '</style>');

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await page.setContent(fixtureHtml, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });

  for (const theme of ['light', 'dark', 'bluegold']) {
    for (const orientation of ['portrait', 'landscape']) {
      await page.evaluate(({ theme, orientation }) => {
        document.documentElement.dataset.theme = theme;
        document.body.className = 'bakry-a4-print-isolated';
        document.body.innerHTML = '';
        const paper = document.createElement('main');
        paper.className = 'bakry-a4-print-root' + (orientation === 'landscape' ? ' is-landscape' : '');
        paper.innerHTML =
          '<section class="hf9-customer-statement" dir="rtl">' +
            '<header><h2 id="hf66-print-title">كشف اختبار الطباعة HF66</h2><p>محتوى تجريبي لاختبار وضوح الورق والطباعة.</p></header>' +
            '<div class="hf9-statement-summary"><article id="hf66-print-card"><small>إجمالي العقود</small><b>١٢</b></article></div>' +
            '<table id="hf66-print-table"><thead><tr><th>التاريخ</th><th>العميل</th><th>المبلغ</th></tr></thead>' +
            '<tbody><tr><td>٢٠٢٦/١٢/٣١</td><td>عميل اختبار</td><td>١٢٬٣٤٥ ج.م</td></tr></tbody></table>' +
          '</section>';
        document.body.appendChild(paper);
      }, { theme, orientation });

      const computed = await page.evaluate(() => {
        const get = selector => getComputedStyle(document.querySelector(selector));
        return {
          bodyBackground: getComputedStyle(document.body).backgroundColor,
          paperBackground: get('.bakry-a4-print-root').backgroundColor,
          paperText: get('#hf66-print-title').color,
          cardBackground: get('#hf66-print-card').backgroundColor,
          tableBackground: get('#hf66-print-table').backgroundColor,
          headerBackground: get('#hf66-print-table th').backgroundColor,
          headerText: get('#hf66-print-table th').color,
          cellBorder: get('#hf66-print-table td').borderTopColor,
          top: document.querySelector('.bakry-a4-print-root').getBoundingClientRect().top
        };
      });

      const bodyRules = await page.evaluate(() => {
        const body = document.body;
        const html = document.documentElement;
        const rows = [];
        const walk = (rules, mediaPath = []) => {
          for (const rule of rules) {
            const nextMedia = rule.media ? mediaPath.concat([rule.conditionText || rule.media.mediaText]) : mediaPath;
            if (rule.selectorText && rule.style) {
              let matches = false;
              try { matches = body.matches(rule.selectorText); } catch {}
              if (matches && (rule.style.getPropertyValue('background') || rule.style.getPropertyValue('background-color'))) {
                rows.push({
                  selector: rule.selectorText,
                  mediaPath: nextMedia,
                  background: rule.style.getPropertyValue('background'),
                  backgroundColor: rule.style.getPropertyValue('background-color'),
                  priority: rule.style.getPropertyPriority('background-color') || rule.style.getPropertyPriority('background'),
                  color: rule.style.getPropertyValue('color'),
                  cssText: rule.cssText
                });
              }
            }
            if (rule.cssRules) walk(rule.cssRules, nextMedia);
          }
        };
        for (const sheet of document.styleSheets) {
          try { walk(sheet.cssRules); } catch (error) { rows.push({ inaccessible: String(error) }); }
        }
        return {
          printMedia: matchMedia('print').matches,
          screenMedia: matchMedia('screen').matches,
          bodyInlineStyle: body.getAttribute('style'),
          htmlTheme: html.getAttribute('data-theme'),
          bodyClass: body.className,
          selectorMatches: body.matches('html[data-theme] body.bakry-a4-print-isolated'),
          computedBodyBackground: getComputedStyle(body).backgroundColor,
          computedHtmlBackground: getComputedStyle(html).backgroundColor,
          rows: rows.slice(-40)
        };
      });
      console.log('HF66_PRINT_CSS_DIAGNOSTIC ' + JSON.stringify(bodyRules));
      assert.equal(computed.bodyBackground, 'rgb(255, 255, 255)', theme + '/' + orientation + ': body paper must be white');
      assert.equal(computed.paperBackground, 'rgb(255, 255, 255)', theme + '/' + orientation + ': print sheet must be white');
      assert.equal(computed.paperText, 'rgb(23, 32, 51)', theme + '/' + orientation + ': text must use readable dark ink');
      assert.equal(computed.cardBackground, 'rgb(247, 249, 252)', theme + '/' + orientation + ': summary card must use a neutral white-theme surface');
      assert.equal(computed.tableBackground, 'rgb(255, 255, 255)', theme + '/' + orientation + ': table must be white');
      assert.equal(computed.headerBackground, 'rgb(234, 240, 247)', theme + '/' + orientation + ': table header must be visibly contrasted');
      assert.equal(computed.headerText, 'rgb(23, 54, 93)', theme + '/' + orientation + ': header text must be dark blue');
      assert.equal(computed.cellBorder, 'rgb(174, 185, 199)', theme + '/' + orientation + ': table borders must be visible');
      assert.ok(computed.top >= -1 && computed.top < 2, theme + '/' + orientation + ': sheet must start at the top without a leading blank page: ' + computed.top);

      const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
      const pdfText = pdf.toString('latin1');
      const pageCount = (pdfText.match(/\/Type\s*\/Page\b/g) || []).length;
      assert.equal(pageCount, 1, theme + '/' + orientation + ': short statement must produce one page, not a blank leading page');
      const box = pdfText.match(/\/MediaBox\s*\[\s*0\s+0\s+([0-9.]+)\s+([0-9.]+)\s*\]/);
      if (box) {
        const width = Number(box[1]), height = Number(box[2]);
        assert.equal(orientation === 'landscape' ? width > height : height > width, true,
          theme + '/' + orientation + ': preserve the report selected page orientation');
      }
      console.log('PASS HF66 ' + theme + '/' + orientation + ': white paper, dark ink, neutral card, readable table, ' + pageCount + ' PDF page.');
    }
  }

  await page.evaluate(() => {
    document.body.className = '';
    document.body.innerHTML =
      '<div id="receipt-print-modal" class="hidden"><div class="modal-content"><div id="hidden-receipt">hidden</div></div></div>' +
      '<div id="active-report" class="page active" style="background:#101827;color:white"><h2 id="active-report-title">تقرير مباشر</h2></div>';
    document.documentElement.dataset.theme = 'dark';
  });
  const hidden = await page.locator('#receipt-print-modal').evaluate(node => getComputedStyle(node).display);
  assert.equal(hidden, 'none', 'closed receipt modal must never leak into another print operation');
  const directPage = await page.locator('#active-report').evaluate(node => ({
    background: getComputedStyle(node).backgroundColor,
    title: getComputedStyle(node.querySelector('h2')).color
  }));
  assert.equal(directPage.background, 'rgb(255, 255, 255)', 'direct report page printing must use white paper');
  assert.equal(directPage.title, 'rgb(23, 32, 51)', 'direct report title must remain readable');

  await page.locator('#receipt-print-modal').evaluate(node => node.classList.remove('hidden'));
  const visibleReceipt = await page.locator('#receipt-print-modal').evaluate(node => getComputedStyle(node).backgroundColor);
  assert.equal(visibleReceipt, 'rgb(255, 255, 255)', 'visible receipt printing must use white paper');
  console.log('PASS HF66 direct report and receipt modal surfaces.');
} finally {
  await browser.close();
}
