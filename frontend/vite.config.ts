import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';

// Link previews need absolute URLs. Vercel sets this on its builds.
const SITE = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : 'https://narc-kart.vercel.app';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const kg = (q: number) => (q >= 1000 ? `${(q / 1000).toFixed(1)} T` : `${Math.round(q * 10) / 10} KG`);

/** One static page per case at /case/<id>: link previews can't run the app,
 *  so each page carries its own title and description, then opens #/case/<id>. */
function casePages(): Plugin {
  let outDir = 'dist';
  return {
    name: 'narc-kart-case-pages',
    apply: 'build',
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    closeBundle() {
      const read = (f: string) => {
        try { return JSON.parse(fs.readFileSync(path.resolve(__dirname, 'public', f), 'utf8')).seizures ?? []; } catch { return []; }
      };
      const records: any[] = [...read('data.json'), ...read('data_sea.json')];
      for (const r of records) {
        if (typeof r.id !== 'string' || !/^[\w-]+$/.test(r.id)) continue;
        const title = `${String(r.drugType).toUpperCase()} · ${kg(Number(r.quantityKg) || 0)} · ${String(r.city ?? '').toUpperCase()}, ${String(r.state ?? '').toUpperCase()}`;
        const desc = `${r.date} · ${String(r.description ?? '').slice(0, 180)}`;
        const target = `/#/case/${r.id}`;
        const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" />
<title>${esc(title)} | NARC KART</title>
<meta name="description" content="${esc(desc)}" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="NARC KART" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:url" content="${SITE}/case/${r.id}" />
<meta property="og:image" content="${SITE}/og.png" />
<meta name="twitter:card" content="summary_large_image" />
<meta http-equiv="refresh" content="0; url=${target}" />
<script>location.replace(${JSON.stringify(target)});</script>
</head><body style="background:#000;color:#fff;font-family:monospace">
<a href="${target}" style="color:#fff">Open case file: ${esc(title)}</a>
</body></html>
`;
        const dir = path.join(outDir, 'case', r.id);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'index.html'), html);
      }
      console.log(`case pages: ${records.length}`);
    },
  };
}

/** The map's outline files are the biggest thing the first screen waits on.
 *  Preload them from the page itself, so the download starts with the app's
 *  own code instead of after it (see src/components/map/mapFiles.ts). */
function preloadMapFiles(): Plugin {
  return {
    name: 'narc-kart-preload-map',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const world = Object.values(ctx.bundle ?? {}).find((f) => f.type === 'asset' && /countries-50m.*\.json$/.test(f.fileName));
        const hrefs = ['/india-districts.topojson', ...(world ? ['/' + world.fileName] : [])];
        return hrefs.map((href) => ({ tag: 'link', attrs: { rel: 'preload', href, as: 'fetch', crossorigin: '', fetchpriority: 'low' }, injectTo: 'head' as const }));
      },
    },
  };
}

export default defineConfig({
  base: '/',
  build: {
    rollupOptions: {
      output: {
        manualChunks: undefined,
      },
    },
  },
  define: {
    // Force a fresh deploy by embedding the commit hash
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [react(), casePages(), preloadMapFiles()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
});
