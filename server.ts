import fs from 'fs';
import http from 'http';
import path from 'path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { ensureEnvAdminIfConfigured } from './server/auth';
import { createApiRouter } from './server/routes';
import { getStore } from './server/store';
import { attachSupportChatWs } from './server/supportChatService';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  ensureEnvAdminIfConfigured();
  getStore();

  // Baseline Security Headers (keep iframe embeddable inside AI Studio preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
  });

  app.use(express.json({ limit: '2mb' }));

  // Serve uploaded images & verified chat attachments safely without script sniffing
  const uploadsDir = path.resolve(process.cwd(), 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  app.use(
    '/uploads',
    express.static(uploadsDir, {
      dotfiles: 'ignore',
      index: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      },
    }),
  );

  // Dynamic robots.txt
  app.get('/robots.txt', (_req, res) => {
    const db = getStore();
    const base = (db.seo.canonicalBaseUrl || 'https://cinastar.studio').replace(/\/+$/, '');
    const customRules = (db.seo.robotsCustomRules || '').trim();
    res.type('text/plain');
    if (db.seo.robotsAllowIndexing) {
      const baseRules = `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nDisallow: /user\nDisallow: /watch/\nDisallow: /download/`;
      res.send(
        `${baseRules}${customRules ? `\n${customRules}` : ''}\nSitemap: ${base}/sitemap.xml\n`,
      );
    } else {
      res.send('User-agent: *\nDisallow: /\n');
    }
  });

  // Dynamic sitemap.xml
  app.get('/sitemap.xml', (_req, res) => {
    const db = getStore();
    const base = escapeXml((db.seo.canonicalBaseUrl || 'https://cinastar.studio').replace(/\/+$/, ''));
    const staticRoutes = ['', '/movies', '/series', '/categories', '/app', '/about', '/contact', '/privacy', '/terms', '/cookies', '/dmca'];
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...staticRoutes.map((p) => `  <url><loc>${base}${p}</loc><changefreq>daily</changefreq></url>`),
      ...db.categories.map((c) => `  <url><loc>${base}/categories?category=${escapeXml(c.slug)}</loc><changefreq>weekly</changefreq></url>`),
      ...db.movies
        .filter((m) => m.isPublished !== false && !m.deletedAt)
        .map((m) => `  <url><loc>${base}/movie/${escapeXml(m.slug)}</loc><changefreq>weekly</changefreq></url>`),
      ...db.series
        .filter((s) => s.isPublished !== false && !s.deletedAt)
        .map((s) => `  <url><loc>${base}/series/${escapeXml(s.slug)}</loc><changefreq>weekly</changefreq></url>`),
      '</urlset>',
    ];
    res.type('application/xml').send(lines.join('\n'));
  });

  // Google Search Console HTML Verification File Support
  app.get(/^\/(google[a-zA-Z0-9_-]{6,64}\.html)$/, (req, res, next) => {
    const db = getStore();
    const requested = req.params[0];
    if (
      db.seo.googleVerificationFileName &&
      db.seo.googleVerificationFileName === requested &&
      db.seo.googleVerificationFileContent
    ) {
      const safeContent = db.seo.googleVerificationFileContent
        .replace(/<[^>]*>/g, '')
        .trim()
        .slice(0, 200);
      res.type('text/html; charset=utf-8').send(safeContent || `google-site-verification: ${requested}`);
      return;
    }
    next();
  });

  // Microsoft Bing Webmaster Tools XML Authentication File Support
  app.get('/BingSiteAuth.xml', (_req, res, next) => {
    const db = getStore();
    const token = (db.seo.bingVerificationMeta || '').trim();
    if (!token) {
      next();
      return;
    }
    res
      .type('application/xml; charset=utf-8')
      .send(`<?xml version="1.0"?>\n<users>\n  <user>${escapeXml(token)}</user>\n</users>\n`);
  });

  // Microsoft Bing IndexNow API Key Verification File Support
  app.get(/^\/([a-zA-Z0-9_-]{8,128})\.txt$/, (req, res, next) => {
    const db = getStore();
    const requestedKey = req.params[0];
    if (db.seo.bingIndexNowKey && db.seo.bingIndexNowKey === requestedKey) {
      res.type('text/plain; charset=utf-8').send(db.seo.bingIndexNowKey);
      return;
    }
    next();
  });

  // Shared REST API routes (Web + Android mobile client share /api and /api/v1)
  const apiRouter = createApiRouter();
  app.use('/api/v1', apiRouter);
  app.use('/api', apiRouter);

  // Frontend Vite Dev Middleware vs Static Dist Production Serving
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        maxAge: '7d',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachSupportChatWs(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CinaStar server + /api/v1 + /ws/chat listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CinaStar server:', err);
  process.exit(1);
});
