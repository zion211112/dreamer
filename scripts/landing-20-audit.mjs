/**
 * landing-20-audit.mjs — recursive 20-point landing-page audit.
 *
 * Build first: cd apt-labs && npx ng build
 * Run:         node scripts/landing-20-audit.mjs [--url http://host/landing] [--quick]
 *
 * It serves apt-labs/dist/apt-labs/browser itself (SPA fallback), walks the
 * rendered page in headless Chromium at 1440/1024/768/390/320, scores the 20
 * checks in docs/design/landing-20-rubric.md, writes the result to
 * .taste-skill/landing-20-latest.json and exits non-zero on any unwaived FAIL.
 */
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'apt-labs', 'dist', 'apt-labs', 'browser');
const OUT = path.join(ROOT, '.taste-skill', 'landing-20-latest.json');
const WAIVERS = path.join(ROOT, '.taste-skill', 'landing-20-waivers.json');
const args = process.argv.slice(2);
const arg = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const QUICK = args.includes('--quick');

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain',
};

function serve(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (process.env.LANDING_AUDIT_TRACE) console.error('SERVE', req.url);
      let rel = new URL(req.url, 'http://local').pathname;
      if (!path.extname(rel)) rel = '/index.html';
      const file = path.resolve(dir, '.' + decodeURIComponent(rel));
      if (!file.startsWith(path.resolve(dir))) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, body) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        res.end(body);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const hsl = (rgb) => {
  const nums = rgb.match(/[\d.]+/g);
  if (!nums || nums.length < 3) return null;
  const [r, g, b] = nums.slice(0, 3).map(Number);
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), d = max - min;
  let h = 0;
  if (d) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
  }
  h = (h * 60 + 360) % 360;
  const l = (max + min) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return { h, s, l };
};

const lum = (rgb) => {
  const nums = rgb.match(/[\d.]+/g);
  if (!nums) return 1;
  const [r, g, b] = nums.slice(0, 3).map(Number).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

async function main() {
  const external = arg('--url', '');
  const url = external || 'http://landing.local';
  if (!external && !fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('No build: run cd apt-labs && npx ng build first');
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    if (!external) {
      // Serve the built app from disk through interception: no local socket to race with.
      await page.route('**/*', async (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== url) { await route.continue(); return; }
        let rel = u.pathname;
        if (!path.extname(rel)) rel = '/index.html';
        const file = path.resolve(DIST, '.' + decodeURIComponent(rel));
        if (!file.startsWith(path.resolve(DIST))) { await route.fulfill({ status: 403, body: 'forbidden' }); return; }
        try {
          await route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
        } catch {
          await route.fulfill({ status: 404, body: 'not found' });
        }
      });
    }
    await page.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    // Do not wait for networkidle: this app keeps connections open, so it never settles here.
    let res;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { res = await page.goto(url + '/landing', { waitUntil: 'domcontentloaded', timeout: 15000 }); break; }
      catch (e) { if (attempt === 2) throw e; await page.waitForTimeout(400); }
    }
    if (!res || !res.ok()) throw new Error(`Bad response from ${url}/landing`);
    await page.waitForSelector('h1', { timeout: 15000, state: 'attached' });
    await page.waitForSelector('.hero-frame', { timeout: 15000, state: 'attached' });
    await page.waitForTimeout(1400);

    const d = await page.evaluate(() => {
      const cssText = [...document.styleSheets].flatMap((s) => {
        try { return [...s.cssRules].map((r) => r.cssText); } catch { return []; }
      }).join('\n');
      const colours = [], gradients = [];
      for (const el of document.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') gradients.push(cs.backgroundImage.slice(0, 80));
        if (cs.backdropFilter && cs.backdropFilter !== 'none') gradients.push('backdrop:' + cs.backdropFilter);
        for (const p of ['color', 'backgroundColor', 'borderTopColor']) colours.push(cs[p]);
      }
      const bgOf = (el) => {
        let p = el;
        while (p) {
          const c = getComputedStyle(p).backgroundColor;
          const nums = (c.match(/[\d.]+/g) || []).map(Number);
          if (nums.length >= 3 && (nums[3] === undefined || nums[3] > 0.6)) return c;
          p = p.parentElement;
        }
        return 'rgb(255,255,255)';
      };
      const lumOf = (c) => {
        const [r, g, b] = (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map((v) => {
          v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrast = [];
      for (const el of document.querySelectorAll('h1,h2,h3,p,a,button,span,li')) {
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ');
        if (own.length < 4) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        const size = parseFloat(cs.fontSize);
        const bold = parseInt(cs.fontWeight, 10) >= 700;
        const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
        const a = lumOf(cs.color), b = lumOf(bgOf(el));
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < need) contrast.push({ text: own.slice(0, 48), ratio: +ratio.toFixed(2), need });
      }
      const sections = [...document.querySelectorAll('main > section')];
      const hero = sections[0];
      const heroUI = document.querySelector('[data-hero-ui]');
      const leafTexts = heroUI ? [...heroUI.querySelectorAll('*')].filter(
        (e) => e.children.length === 0 && e.textContent.trim().length > 1
      ).length : 0;
      const actions = [...document.querySelectorAll('[data-main-action]')].map((e) => e.textContent.trim());
      const controls = [...document.querySelectorAll('a[href],button')].map((e) => {
        const r = e.getBoundingClientRect();
        return { tag: e.tagName, text: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 30), name: !!(e.innerText.trim() || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.getAttribute('title')), w: r.width, h: r.height, inP: !!e.closest('p'), hidden: e.hasAttribute('hidden') || getComputedStyle(e).display === 'none' };
      });
      const cssFileText = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
      return {
        title: document.title,
        lang: document.documentElement.lang,
        text: document.body.innerText,
        mainText: document.querySelector('main')?.innerText || '',
        h1: document.querySelector('h1')?.textContent.trim() || '',
        h1Anim: getComputedStyle(document.querySelector('h1')).animationName,
        h1Font: getComputedStyle(document.querySelector('h1')).fontFamily,
        monoFont: [...document.querySelectorAll('*')].map((e) => getComputedStyle(e).fontFamily).find((f) => /mono|consolas/i.test(f)) || '',
        headings: [...document.querySelectorAll('h1,h2,h3,h4')].map((e) => +e.tagName[1]),
        heroEnter: hero?.hasAttribute('data-enter') || false,
        hardFact: hero?.querySelector('[data-hard-fact]')?.textContent.trim() || '',
        leafTexts,
        skeletons: document.querySelectorAll('[data-skeleton]').length,
        actions,
        layouts: sections.map((s) => s.getAttribute('data-layout') || ''),
        momentCount: document.querySelectorAll('[data-moment]').length,
        revealCount: document.querySelectorAll('[data-reveal],[data-scroll-reveal]').length,
        steps: [...document.querySelectorAll('[data-cycle-step]')].map((e) => e.getAttribute('data-cycle-step')),
        stepSections: new Set([...document.querySelectorAll('[data-cycle-step]')].map((e) => e.closest('section')).filter(Boolean)).size,
        svgs: document.querySelectorAll('svg[viewBox]').length,
        controls,
        skip: !!document.querySelector('.skip-link,[href="#top"]'),
        roleImg: [...document.querySelectorAll('[role="img"]')].every((e) => !!e.getAttribute('aria-label')),
        badTab: [...document.querySelectorAll('[tabindex]')].filter((e) => +e.getAttribute('tabindex') > 0).length,
        colours, gradients, contrast,
        cssText: cssText + cssFileText,
        cls: window.__cls,
        dcl: performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd || 0,
      };
    });

    const snap = async (w, h) => {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(220);
      return page.evaluate(() => {
        const sections = [...document.querySelectorAll('main > section')];
        const hero = sections[0]?.getBoundingClientRect();
        const next = sections[1]?.getBoundingClientRect();
        const containers = [...document.querySelectorAll('header,main > section,footer')].map((el) => {
          const c = el.querySelector('.wrap,[class$="-inner"]');
          const r = c?.getBoundingClientRect();
          if (!r) return null;
          const spill = [...c.children].filter((ch) => {
            const cr = ch.getBoundingClientRect();
            return cr.width && (cr.left < r.left - 2 || cr.right > r.right + 2);
          }).length;
          return { left: +r.left.toFixed(1), right: +r.right.toFixed(1), spill };
        }).filter(Boolean);
        const controls = [...document.querySelectorAll('a[href],button')].filter((e) => {
          const cs = getComputedStyle(e);
          return cs.display !== 'none' && cs.visibility !== 'hidden' && !e.closest('.skip-link');
        }).map((e) => {
          const r = e.getBoundingClientRect();
          return { text: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 24), w: +r.width.toFixed(1), h: +r.height.toFixed(1), inP: !!e.closest('p') };
        }).filter((c) => c.w > 0 && c.h > 0 && !c.inP);
        return {
          vw: innerWidth, vh: innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          heroH: +(hero?.height || 0).toFixed(1), nextTop: +(next?.top || 0).toFixed(1),
          containers, controls,
        };
      });
    };

    const desktop = await snap(1440, 900);
    const tablet = QUICK ? null : await snap(768, 1024);
    const phone = await snap(390, 844);
    const tiny = QUICK ? null : await snap(320, 700);

    // interaction probes
    await page.mouse.move(4, 600);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(400); // let layout settle after the mobile probes
    const hoverSamples = ['[data-main-action]', '.landing-nav-link', '.module-cell a', '.register-card'];
    const hoverResults = [];
    for (const sel of hoverSamples) {
      const loc = page.locator(sel).first();
      if (await loc.count() === 0) { hoverResults.push({ sel, changed: false }); continue; }
      const style = (e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.color, s.transform, s.boxShadow, s.textDecorationThickness].join('|'); };
      const before = await loc.evaluate(style);
      try { await loc.hover({ timeout: 2000 }); await page.waitForTimeout(220); } catch { hoverResults.push({ sel, changed: false }); continue; }
      const after = await loc.evaluate(style);
      hoverResults.push({ sel, changed: before !== after });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const toggle = page.locator('.landing-menu-toggle');
    let menuWorks = false;
    if (await toggle.count()) {
      await toggle.click();
      await page.waitForTimeout(200);
      menuWorks = await page.locator('[data-mobile-nav],.landing-mobile-nav').first().isVisible().catch(() => false);
      await toggle.click(); // restore the closed state before desktop probes
    }

    const checks = [];
    const add = (id, name, pass, detail) => checks.push({ id, name, pass: !!pass, detail });
    const wordCount = d.h1.split(/\s+/).filter(Boolean).length;
    const h1Nouns = /coordination|software|record|workspace|system/i.test(d.h1);
    add(1, 'Category headline', wordCount >= 4 && wordCount <= 12 && h1Nouns, `"${d.h1}" (${wordCount} words)`);
    add(2, 'Hard fact on first screen', /\d/.test(d.hardFact) && d.hardFact.length < 120, d.hardFact || 'missing [data-hard-fact]');
    const sameAction = d.actions.length >= 2 && new Set(d.actions).size === 1 && /^(start|open|get|join|book|try)\b/i.test(d.actions[0] || '');
    add(3, 'One main action', sameAction, d.actions.join(' / ') || 'no [data-main-action]');
    add(4, 'Real product shown', d.leafTexts >= 10 && d.skeletons === 0, `${d.leafTexts} real labels, ${d.skeletons} skeletons`);

    const slop = (d.text.match(/\b(seamless|effortless|cutting[- ]edge|unlock|elevate|supercharge|reimagine|next[- ]generation|game[- ]changing|revolutioniz\w*|empower|robust|powerful|all[- ]in[- ]one|best[- ]in[- ]class)\b/gi) || []);
    add(5, 'No slop copy', slop.length === 0, slop.join(', ') || 'clean');
    const violet = d.colours.map((c) => hsl(c)).filter((x) => x && x.s > 0.25 && x.h >= 270 && x.h <= 330 && x.l > 0.15 && x.l < 0.9);
    add(6, 'No slop styling', d.gradients.length === 0 && violet.length === 0, `${d.gradients.length} gradients/blurs, ${violet.length} violet colours`);
    const layouts = d.layouts;
    const adjacent = layouts.every((v, i) => i === 0 || v !== layouts[i - 1] || !v);
    add(7, 'Varied composition', new Set(layouts.filter(Boolean)).size >= 4 && adjacent, layouts.join(' → '));
    const ownType = /georgia|palatino|iowan|book antiqua|serif/i.test(d.h1Font) && !/inter|arial|system-ui/i.test(d.h1Font) && /mono|consolas/i.test(d.monoFont);
    add(8, 'Own type voice', ownType, `${d.h1Font} / ${d.monoFont || 'no mono'}`);

    const expected = ['need', 'work', 'evidence', 'record'];
    const stepSet = new Set(d.steps);
    add(9, 'Recursive grammar', expected.every((s) => stepSet.has(s)) && d.stepSections >= 3, `${[...stepSet].join(',')} across ${d.stepSections} sections`);
    const heroFits = desktop.heroH >= desktop.vh * 0.92 && desktop.heroH <= desktop.vh * 1.08 && desktop.nextTop >= desktop.vh - 12;
    add(10, 'One section per screen', heroFits, `hero ${desktop.heroH} of ${desktop.vh}, next at ${desktop.nextTop}`);
    // Equal edges means one line per viewport, not one line across different viewport widths.
    const widths = [desktop, tablet, phone, tiny].filter(Boolean);
    const spread = (key) => Math.max(...widths.map((s) => Math.max(...s.containers.map((c) => c[key])) - Math.min(...s.containers.map((c) => c[key]))));
    const edgeSpread = Math.max(spread('left'), spread('right'));
    const spill = widths.reduce((n, s) => n + s.containers.reduce((m, c) => m + c.spill, 0), 0);
    const overflow = widths.some((s) => s.scrollWidth > s.vw + 1);
    add(11, 'Equal edges / no overflow', !overflow && spill === 0 && edgeSpread <= 2, `max edge spread within a width ${edgeSpread.toFixed(1)}px, spill ${spill}, overflow ${overflow}`);
    const timeless = !/\b(?:19|20)\d{2}\b/.test(d.mainText) && !/\bAI[- ]powered|new era|coming soon|state of the art|cutting[- ]edge\b/i.test(d.mainText);
    add(12, 'Durable copy', timeless, timeless ? 'no dates or trend claims' : 'found dated/trend copy');

    add(13, 'Hero entrance', d.heroEnter && d.h1Anim !== 'none' && /prefers-reduced-motion/.test(d.cssText), `data-enter=${d.heroEnter}, h1 animation=${d.h1Anim}, reduced-motion=${/prefers-reduced-motion/.test(d.cssText)}`);
    const hoverOk = hoverResults.filter((r) => r.changed).length;
    add(14, 'Hover and press', hoverOk >= 3 && /:active/.test(d.cssText) && /:focus-visible/.test(d.cssText), `${hoverOk}/4 changed [${hoverResults.map((r) => `${r.sel}=${r.changed}`).join(', ')}]; active=${/:active/.test(d.cssText)}, focus-visible=${/:focus-visible/.test(d.cssText)}`);
    add(15, 'One dealt moment', d.momentCount >= 1 && d.momentCount <= 2 && d.revealCount === 0, `${d.momentCount} moments, ${d.revealCount} scroll reveals`);
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(d.text);
    add(16, 'Real icons', d.svgs >= 2 && !emoji, `${d.svgs} inline SVGs, emoji=${emoji}`);

    const worst = d.contrast.sort((a, b) => a.ratio - b.ratio).slice(0, 3);
    add(17, 'WCAG AA contrast', d.contrast.length === 0, d.contrast.length ? `${d.contrast.length} low-contrast samples, worst: ${worst.map((x) => `${x.text}=${x.ratio}`).join('; ')}` : 'all sampled text passes');
    const levels = d.headings;
    const ordered = levels[0] === 1 && levels.filter((x) => x === 1).length === 1 && levels.every((v, i) => i === 0 || v - levels[i - 1] <= 1);
    const names = d.controls.filter((c) => !c.hidden && c.w > 0).every((c) => c.name);
    add(18, 'Keyboard and names', d.lang === 'en' && ordered && d.skip && d.roleImg && d.badTab === 0 && names, `lang=${d.lang}, headings ordered=${ordered}, skip=${d.skip}, role=img=${d.roleImg}, badTab=${d.badTab}, named controls=${names}`);
    const badTargets = [phone, tiny].filter(Boolean).flatMap((s) => s.controls.filter((c) => c.h < 44 || c.w < 44).map((c) => `${s.vw}:${c.text}(${c.w}x${c.h})`));
    add(19, 'Responsive and touch', menuWorks && badTargets.length === 0, `menu=${menuWorks}, small targets: ${badTargets.slice(0, 6).join(', ') || 'none'}`);
    add(20, 'Stable render', d.cls < 0.1 && d.dcl < 2500, `CLS=${d.cls.toFixed(3)}, DCL=${Math.round(d.dcl)}ms`);

    const waivers = fs.existsSync(WAIVERS) ? JSON.parse(fs.readFileSync(WAIVERS, 'utf8')) : {};
    for (const c of checks) if (!c.pass && waivers[c.id]) { c.waived = true; c.reason = waivers[c.id]; }
    const score = checks.filter((c) => c.pass || c.waived).length;
    const open = checks.filter((c) => !c.pass && !c.waived);
    const result = { at: new Date().toISOString(), url, score, total: 20, pass: score === 20, checks, waivers: waivers || {}, open: open.map((c) => c.id), metrics: { desktop, tablet, phone, tiny, cls: d.cls, dcl: d.dcl } };
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
    console.log(`\nLANDING 20-POINT AUDIT — ${score}/20${score === 20 ? '  ✅' : ''}`);
    for (const c of checks) console.log(`${c.pass ? 'PASS' : c.waived ? 'WAIV' : 'FAIL'} ${String(c.id).padStart(2)}  ${c.name.padEnd(26)} ${c.detail}`);
    console.log(`\nResult: ${OUT}`);
    if (open.length) { console.log('OPEN: ' + open.map((c) => `${c.id} ${c.name}`).join(' | ')); process.exitCode = 1; }
  } finally {
    await browser.close();
  }
}

main().catch((e) => { console.error('AUDIT ERROR:', e.message); process.exitCode = 2; });
