// Build-time HTML for the public pages. Run by scripts/prerender-plugin.ts after `vite build`:
//   <runtime> prerender.mjs <dist folder>
// Public pages are written with their full content and own head tags; sign-in and staff
// pages get an empty shell marked noindex. A page that fails keeps the plain app shell.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';
import { renderToPipeableStream } from 'react-dom/server';
import { HelmetProvider } from 'react-helmet-async';
import { StaticRouter } from 'react-router-dom/server';
import { AppContent, AppProviders, Private } from '../src/App';
import { PRIVATE_ROUTES, PUBLIC_PATHS } from '../src/content/routes';
import { composePage, fileFor, visibleText } from './prerender-html';

type HelmetContext = { helmet?: Record<'title' | 'meta' | 'link' | 'script', { toString(): string }> };

function render(node: React.ReactNode): Promise<{ body: string; head: string }> {
  const context: HelmetContext = {};
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const sink = new Writable({
      write(chunk, _encoding, done) { chunks.push(Buffer.from(chunk)); done(); },
      final(done) {
        const h = context.helmet;
        const head = h ? [h.title, h.meta, h.link, h.script].map((part) => part.toString()).filter(Boolean).join('\n') : '';
        resolve({ body: Buffer.concat(chunks).toString('utf8'), head });
        done();
      },
    });
    const stream = renderToPipeableStream(<HelmetProvider context={context}>{node}</HelmetProvider>, {
      // Waits for lazily loaded pages, so the HTML holds the page and not its loading state.
      onAllReady() { stream.pipe(sink); },
      onShellError: reject,
      onError: reject,
    });
    setTimeout(() => reject(new Error('render timed out')), 20000);
  });
}

async function main(outDir: string) {
  const template = readFileSync(join(outDir, 'index.html'), 'utf8');
  const write = (path: string, html: string) => {
    const file = join(outDir, fileFor(path));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, html);
  };
  const failed: string[] = [];

  for (const { path } of PRIVATE_ROUTES) {
    try {
      const { head } = await render(<Private path={path} />);
      if (!head.includes('noindex')) throw new Error('no noindex tag');
      write(path, composePage(template, { path: null, head, body: '' }));
    } catch (error) {
      failed.push(path);
      console.warn(`[prerender] ${path} skipped:`, error);
    }
  }

  // "/" last: it overwrites index.html, the template for every other page.
  for (const path of [...PUBLIC_PATHS].reverse()) {
    try {
      const { body, head } = await render(
        <AppProviders>
          <StaticRouter location={path}>
            <AppContent />
          </StaticRouter>
        </AppProviders>,
      );
      const html = composePage(template, { path, head, body });
      const words = visibleText(html).split(' ').length;
      if (!/<h1[\s>]/.test(body) || words < 40 || !head.includes('<title')) throw new Error(`page looks empty (${words} words)`);
      write(path, html);
      console.log(`[prerender] ${path} -> ${fileFor(path)} (${words} words)`);
    } catch (error) {
      failed.push(path);
      console.warn(`[prerender] ${path} skipped:`, error);
    }
  }
  if (failed.length) console.warn(`[prerender] WARNING: ${failed.join(', ')} kept the plain app shell`);
  return failed.length;
}

main(process.argv[2] ?? 'dist').then(
  (failures) => process.exit(failures && process.env.PRERENDER_STRICT ? 1 : 0),
  (error) => { console.warn('[prerender] failed, site keeps the plain app shell:', error); process.exit(process.env.PRERENDER_STRICT ? 1 : 0); },
);
