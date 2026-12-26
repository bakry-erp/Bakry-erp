import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const htmlPath = resolve(root, 'index.html');
const originalHtml = await readFile(htmlPath, 'utf8');

function attributes(tag) {
  const values = {};
  for (const match of tag.matchAll(/([\\w:-]+)\\s*=\\s*(?:"([^"]*)"|'([^']*)')/g)) {
    values[match[1].toLowerCase()] = match[2] ?? match[3] ?? '';
  }
  return values;
}

const stylesheetTags = [...originalHtml.matchAll(/<link\\b[^>]*>/gi)]
  .map(match => attributes(match[0]))
  .filter(attrs => String(attrs.rel || '').toLowerCase().split(/\\s+/).includes('stylesheet'));
if (!stylesheetTags.length) throw new Error('No local stylesheets were found in index.html.');

const stylesheetText = [];
for (const attrs of stylesheetTags) {
  const href = String(attrs.href || '').split('?')[0];
  if (!href || /^(?:https?:|data:|\\/\\/)/i.test(href)) continue;
  const localPath = resolve(root, decodeURIComponent(href.replace(/^\\.\\//, '')));
  stylesheetText.push(await readFile(localPath, 'utf8'));
}

const safeCss = stylesheetText.join('\\n').replace(/<\\/style/gi, '<\\\\/style');
const baseHref = pathToFileURL(root + '/').href;
const testHtml = originalHtml
  .replace(/<script\\b[^>]*>[\\s\\S]*?<\\/script\\s*>/gi, '')
  .replace(/<link\\b[^>]*>/gi, tag => /rel\\s*=\\s*["'][^"']*stylesheet/i.test(tag) ? '' : tag)
  .replace(/<head([^>]*)>/i, (_match, attrs) =>
    '<head' + attrs + '><base href="' + baseHref + '"><style>' + safeCss + '</style>');

const pages = [
  'purchases-page', 'customer-credit-page', 'unclassified-customers-page',
  'guarantor-risk-page', 'calculator-page', 'defaults-page', 'accounting-page',
  'reports-page', 'inventory-audit-page', 'outgoing-register-page', 'cases-page',
  'six-month-audit-page', 'fully-paid-customers-page', 'audit-page'
];
const viewports = [
  { width: 1366, height: 900 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 }
];

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(testHtml, { waitUntil: 'load' });

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    const reference = await page.evaluate(() => {
      document.querySelectorAll('.page.active').forEach(node => node.classList.remove('active'));
      const node = document.getElementById('customers-page');
      if (!node) throw new Error('Customers reference page is missing.');
      node.classList.add('active');
      const box = node.getBoundingClientRect();
      const wrapper = node.closest('.content-wrapper');
      const wrapperBox = wrapper.getBoundingClientRect();
      const style = getComputedStyle(wrapper);
      return {
        left: box.left, right: box.right, width: box.width,
        paddingLeft: parseFloat(style.paddingLeft),
        paddingRight: parseFloat(style.paddingRight),
        wrapperLeft: wrapperBox.left, wrapperRight: wrapperBox.right
      };
    });
    if (Math.abs(reference.paddingLeft - reference.paddingRight) > 0.5) {
      throw new Error(`Reference gutters differ at ${viewport.width}px: ${JSON.stringify(reference)}`);
    }

    for (const id of pages) {
      const result = await page.evaluate(pageId => {
        document.querySelectorAll('.page.active').forEach(node => node.classList.remove('active'));
        const node = document.getElementById(pageId);
        if (!node) throw new Error('Missing page: ' + pageId);
        node.classList.add('active');
        const box = node.getBoundingClientRect();
        const children = [...node.children].map(child => {
          const rect = child.getBoundingClientRect();
          const style = getComputedStyle(child);
          return {
            tag: child.tagName,
            id: child.id || '',
            className: String(child.className || ''),
            display: style.display,
            left: rect.left,
            right: rect.right,
            width: rect.width
          };
        }).filter(child => child.display !== 'none' && child.width > 0);
        const wrapper = node.closest('.content-wrapper');
        const wrapperStyle = getComputedStyle(wrapper);
        return {
          left: box.left, right: box.right, width: box.width,
          paddingLeft: parseFloat(wrapperStyle.paddingLeft),
          paddingRight: parseFloat(wrapperStyle.paddingRight),
          children
        };
      }, id);

      const errors = [];
      if (Math.abs(result.left - reference.left) > 1 || Math.abs(result.right - reference.right) > 1) {
        errors.push(`outer canvas differs from Customers (L/R ${result.left.toFixed(1)}/${result.right.toFixed(1)} vs ${reference.left.toFixed(1)}/${reference.right.toFixed(1)})`);
      }
      if (Math.abs(result.paddingLeft - reference.paddingLeft) > 0.5 ||
          Math.abs(result.paddingRight - reference.paddingRight) > 0.5) {
        errors.push('content wrapper gutters differ from Customers');
      }
      for (const child of result.children) {
        if (child.left < result.left - 1 || child.right > result.right + 1) {
          errors.push(`top-level section overflows canvas: ${child.tag}#${child.id}.${child.className} (${child.left.toFixed(1)}..${child.right.toFixed(1)})`);
        }
        if (Math.abs(child.left - result.left) > 1 || Math.abs(child.right - result.right) > 1) {
          errors.push(`top-level section does not fill reference width: ${child.tag}#${child.id}.${child.className} (${child.width.toFixed(1)}px vs ${result.width.toFixed(1)}px canvas)`);
        }
      }
      if (errors.length) {
        throw new Error(`${id} at ${viewport.width}x${viewport.height}:\\n- ${errors.join('\\n- ')}`);
      }
      console.log(`PASS ${id} ${viewport.width}x${viewport.height} — canvas ${result.width.toFixed(1)}px; ${result.children.length} top-level sections aligned`);
    }
  }
  console.log(`PASS: all ${pages.length} pages match the Customers reference across ${viewports.length} desktop widths.`);
} finally {
  await browser.close();
}
