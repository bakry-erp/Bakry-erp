import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const originalHtml = await readFile(resolve(root, 'index.html'), 'utf8');

function attributes(tag) {
  const values = {};
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    values[match[1].toLowerCase()] = match[2] ?? match[3] ?? '';
  }
  return values;
}

const stylesheetTags = [...originalHtml.matchAll(/<link\b[^>]*>/gi)]
  .map(match => attributes(match[0]))
  .filter(attrs => String(attrs.rel || '').toLowerCase().split(/\s+/).includes('stylesheet'));
if (!stylesheetTags.length) throw new Error('No local stylesheets were found in index.html.');

const stylesheetText = [];
for (const attrs of stylesheetTags) {
  const href = String(attrs.href || '').split('?')[0];
  if (!href || /^(?:https?:|data:|\/\/)/i.test(href)) continue;
  const localPath = resolve(root, decodeURIComponent(href.replace(/^\.\//, '')));
  stylesheetText.push(await readFile(localPath, 'utf8'));
}

const safeCss = stylesheetText.join('\n');
const baseHref = pathToFileURL(root + '/').href;
const testHtml = originalHtml
  .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
  .replace(/<link\b[^>]*>/gi, tag => /rel\s*=\s*["'][^"']*stylesheet/i.test(tag) ? '' : tag)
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

  // Emulate the authenticated state set by the real local login flow.
  await page.evaluate(() => {
    document.documentElement.classList.add('bakry-authenticated');
    document.documentElement.classList.remove('bakry-auth-pending');
    const overlay = document.getElementById('login-overlay');
    if (overlay) overlay.style.display = 'none';
    const app = document.getElementById('app-wrapper');
    if (!app) throw new Error('Application shell #app-wrapper is missing.');
    app.classList.remove('blur-content');
    app.removeAttribute('aria-hidden');
    app.style.removeProperty('display');
    app.style.removeProperty('width');
    app.style.removeProperty('min-width');
    document.body.style.width = '100%';
    document.body.style.minWidth = '0';
    document.documentElement.style.width = '100%';
  });

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    const reference = await page.evaluate(() => {
      document.querySelectorAll('.page.active').forEach(node => node.classList.remove('active'));
      const node = document.getElementById('customers-page');
      if (!node) throw new Error('Customers reference page is missing.');
      node.classList.add('active');
      const box = node.getBoundingClientRect();
      const wrapper = node.closest('.content-wrapper');
      if (!wrapper) {
        const ancestry = [];
        for (let current = node.parentElement; current && ancestry.length < 8; current = current.parentElement) {
          ancestry.push(current.tagName.toLowerCase() + (current.id ? '#' + current.id : '') +
            (typeof current.className === 'string' && current.className ? '.' + current.className.trim().replace(/\\s+/g, '.') : ''));
        }
        throw new Error('Customers reference is outside .content-wrapper. DOM ancestry: ' + ancestry.join(' <- '));
      }
      const style = getComputedStyle(wrapper);
      const shell = document.getElementById('app-wrapper');
      const main = document.querySelector('.main-content');
      return {
        left: box.left, right: box.right, width: box.width,
        paddingLeft: parseFloat(style.paddingLeft),
        paddingRight: parseFloat(style.paddingRight),
        shellWidth: shell.getBoundingClientRect().width,
        mainWidth: main ? main.getBoundingClientRect().width : -1,
        wrapperWidth: wrapper.getBoundingClientRect().width,
        shellDisplay: getComputedStyle(shell).display,
        mainDisplay: main ? getComputedStyle(main).display : 'missing'
      };
    });
    if (!Number.isFinite(reference.width) || reference.width < 100 ||
        reference.shellWidth < 100 || reference.mainWidth < 100 || reference.wrapperWidth < 100) {
      throw new Error('Workspace has no measurable desktop width at ' + viewport.width +
        'px: ' + JSON.stringify(reference));
    }
    if (Math.abs(reference.paddingLeft - reference.paddingRight) > 0.5) {
      throw new Error('Reference gutters differ at ' + viewport.width + 'px: ' + JSON.stringify(reference));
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
        const wrapperStyle = wrapper ? getComputedStyle(wrapper) : null;
        const ancestry = [];
        if (!wrapper) {
          for (let current = node.parentElement; current && ancestry.length < 8; current = current.parentElement) {
            ancestry.push(current.tagName.toLowerCase() + (current.id ? '#' + current.id : '') +
              (typeof current.className === 'string' && current.className ? '.' + current.className.trim().replace(/\\s+/g, '.') : ''));
          }
        }
        return {
          left: box.left, right: box.right, width: box.width,
          wrapperFound: Boolean(wrapper),
          ancestry: ancestry.join(' <- '),
          paddingLeft: wrapperStyle ? parseFloat(wrapperStyle.paddingLeft) : null,
          paddingRight: wrapperStyle ? parseFloat(wrapperStyle.paddingRight) : null,
          children
        };
      }, id);

      const errors = [];
      if (!Number.isFinite(result.width) || result.width < 100) {
        errors.push('page has no measurable width; width=' + result.width);
      }
      if (!result.children.length) errors.push('page has no measurable top-level content sections');
      if (Math.abs(result.left - reference.left) > 1 || Math.abs(result.right - reference.right) > 1) {
        errors.push('outer canvas differs from Customers');
      }
      if (!result.wrapperFound) {
        errors.push('page is outside .content-wrapper; DOM ancestry: ' + result.ancestry);
      } else if (Math.abs(result.paddingLeft - reference.paddingLeft) > 0.5 ||
          Math.abs(result.paddingRight - reference.paddingRight) > 0.5) {
        errors.push('content wrapper gutters differ from Customers');
      }
      for (const child of result.children) {
        const name = child.tag + '#' + child.id + '.' + child.className;
        if (child.left < result.left - 1 || child.right > result.right + 1) {
          errors.push('top-level section overflows canvas: ' + name);
        }
        if (Math.abs(child.left - result.left) > 1 || Math.abs(child.right - result.right) > 1) {
          errors.push('top-level section does not fill reference width: ' + name);
        }
      }
      if (errors.length) {
        throw new Error(id + ' at ' + viewport.width + 'x' + viewport.height + ': ' + errors.join('; '));
      }
      console.log('PASS ' + id + ' ' + viewport.width + 'x' + viewport.height +
        ' — canvas ' + result.width.toFixed(1) + 'px; ' + result.children.length + ' top-level sections aligned');
    }
  }
  console.log('PASS: all ' + pages.length + ' pages match the Customers reference across ' + viewports.length + ' desktop widths.');
} finally {
  await browser.close();
}
