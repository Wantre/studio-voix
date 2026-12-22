// Petit serveur local : sert la page et range les prises dans le dossier « prises ».
// N'écoute que sur ce PC (127.0.0.1) : la voix ne part nulle part.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(ROOT, 'web');
const DATA = process.env.STUDIO_DATA || path.join(ROOT, 'prises');
const PORT = Number(process.env.PORT) || 4870;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.json': 'application/json; charset=utf-8' };
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const NAME = /^[a-z0-9][a-z0-9_-]{0,60}\.(wav|json|bin|txt)$/i;
const MAX = 400 * 1024 * 1024;

const send = (res, code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };

/** Convertit un WAV en MP3 avec ffmpeg, s'il est installé sur ce PC. */
async function mp3(req, res) {
  const f = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-f', 'mp3', '-b:a', '320k', 'pipe:1'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const parts = [];
  f.stdout.on('data', (c) => parts.push(c));
  f.stdin.on('error', () => {});
  const code = await new Promise((r) => { f.on('error', () => r(-1)); f.on('close', r); req.pipe(f.stdin); });
  return code === 0 && parts.length ? send(res, 200, Buffer.concat(parts), 'audio/mpeg') : send(res, code === -1 ? 501 : 500, 'mp3');
}

const server = http.createServer(async (req, res) => {
  try {
    // Refuse les autres sites qui essaieraient de parler au serveur depuis le navigateur.
    if (!HOSTS.has(req.headers.host)) return send(res, 403, 'interdit');
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/prises/')) {
      const name = decodeURIComponent(url.pathname.slice(8));
      if (!NAME.test(name)) return send(res, 400, 'nom invalide');
      const file = path.join(DATA, name);
      if (req.method === 'GET') {
        const b = await fs.readFile(file).catch(() => null);
        return b ? send(res, 200, b, TYPES[path.extname(name)] || 'application/octet-stream') : send(res, 404, 'absent');
      }
      const o = req.headers.origin;
      if (!o || !HOSTS.has(o.replace(/^http:\/\//, ''))) return send(res, 403, 'interdit');
      if (req.method === 'PUT') {
        const parts = [];
        let n = 0;
        for await (const c of req) { n += c.length; if (n > MAX) { req.destroy(); return; } parts.push(c); }
        await fs.mkdir(DATA, { recursive: true });
        await fs.writeFile(file + '.tmp', Buffer.concat(parts));
        await fs.rename(file + '.tmp', file);
        return send(res, 200, 'ok');
      }
      if (req.method === 'DELETE') { await fs.rm(file, { force: true }); return send(res, 200, 'ok'); }
      return send(res, 405, 'non');
    }
    if (url.pathname === '/mp3' && req.method === 'POST') {
      const o = req.headers.origin;
      if (!o || !HOSTS.has(o.replace(/^http:\/\//, ''))) return send(res, 403, 'interdit');
      return mp3(req, res);
    }
    if (req.method !== 'GET') return send(res, 405, 'non');
    const p = path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    const file = path.join(WEB, p);
    if (!file.startsWith(WEB + path.sep)) return send(res, 403, 'interdit');
    const b = await fs.readFile(file).catch(() => null);
    return b ? send(res, 200, b, TYPES[path.extname(file)] || 'application/octet-stream') : send(res, 404, 'absent');
  } catch (e) { send(res, 500, String(e.message)); }
});

const open = () => { if (process.argv.includes('--open')) spawn('cmd', ['/c', 'start', '', `http://localhost:${PORT}`], { stdio: 'ignore', detached: true }).unref(); };
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log(`Le studio tourne déjà : http://localhost:${PORT}`); open(); process.exitCode = 0; } else throw e;
});
server.listen(PORT, '127.0.0.1', () => { console.log(`Studio voix : http://localhost:${PORT}\nLaisse cette fenêtre ouverte pendant que tu enregistres.`); open(); });
