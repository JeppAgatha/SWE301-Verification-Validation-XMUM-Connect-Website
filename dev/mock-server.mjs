// Fake API for frontend development. No dependencies: run with
//   node dev/mock-server.mjs
// then open http://localhost:8080
//
// Serves public/ as static files and implements docs/api.md with in-memory
// data. Everything resets when the server restarts. Any user can log in with
// the password "password123".

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 8080;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const UPLOADS = path.join(ROOT, 'uploads');
const MAX_IMAGE = 5 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const IMAGE_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif' };

// ---- In-memory data -------------------------------------------------------
const users = [
  { id: 1, username: 'alice', display_name: 'Alice Tan' },
  { id: 2, username: 'bob', display_name: 'Bob Lim' },
];
const sessions = new Map(); // token -> user
let nextPostId = 3;
const posts = [
  { id: 2, author: users[1], content: 'Anyone up for badminton at the sports complex tonight?', image_url: null, created_at: new Date().toISOString() },
  { id: 1, author: users[0], content: 'Welcome to XMUM Connect!', image_url: null, created_at: new Date(Date.now() - 3600e3).toISOString() },
];

// ---- Helpers --------------------------------------------------------------
function send(res, status, body) {
  if (status === 204) { res.writeHead(204); return res.end(); }
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
const fail = (res, status, error) => send(res, status, { error });

function readBody(req, limit = MAX_IMAGE + 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function currentUser(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  return m ? sessions.get(m[1]) : undefined;
}

// Minimal multipart/form-data parser: returns { field: {value} | {filename, type, data} }
function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType || '');
  if (!m) return null;
  const boundary = Buffer.from('--' + (m[1] || m[2]));
  const fields = {};
  let pos = buf.indexOf(boundary);
  while (pos !== -1) {
    const start = pos + boundary.length;
    if (buf.slice(start, start + 2).toString() === '--') break; // final boundary
    const headerEnd = buf.indexOf('\r\n\r\n', start);
    const next = buf.indexOf(boundary, headerEnd);
    if (headerEnd === -1 || next === -1) break;
    const headers = buf.slice(start + 2, headerEnd).toString();
    const data = buf.slice(headerEnd + 4, next - 2); // drop trailing \r\n
    const name = /name="([^"]*)"/.exec(headers)?.[1];
    const filename = /filename="([^"]*)"/.exec(headers)?.[1];
    const type = /Content-Type:\s*([^\r\n]+)/i.exec(headers)?.[1]?.trim();
    if (name) fields[name] = filename !== undefined ? { filename, type, data } : { value: data.toString('utf8') };
    pos = next;
  }
  return fields;
}

// ---- API routes -----------------------------------------------------------
async function handleApi(req, res, url) {
  const route = `${req.method} ${url.pathname}`;

  if (route === 'POST /api/login') {
    let body;
    try { body = JSON.parse((await readBody(req)).toString() || '{}'); } catch { return fail(res, 400, 'Invalid JSON'); }
    const { username, password } = body;
    if (!username || !password) return fail(res, 400, 'Username and password are required');
    if (password !== 'password123') return fail(res, 401, 'Wrong username or password');
    let user = users.find((u) => u.username === username);
    if (!user) { user = { id: users.length + 1, username, display_name: username }; users.push(user); }
    const token = crypto.randomBytes(16).toString('hex');
    sessions.set(token, user);
    return send(res, 200, { token, user });
  }

  if (route === 'POST /api/logout') {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    sessions.delete(token);
    return send(res, 204);
  }

  if (route === 'GET /api/me') {
    const user = currentUser(req);
    return user ? send(res, 200, user) : fail(res, 401, 'Not logged in');
  }

  if (route === 'GET /api/posts') {
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 20, 1), 100);
    const before = Number(url.searchParams.get('before')) || Infinity;
    return send(res, 200, { posts: posts.filter((p) => p.id < before).slice(0, limit) });
  }

  if (route === 'POST /api/posts') {
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    const fields = parseMultipart(await readBody(req), req.headers['content-type']);
    if (!fields) return fail(res, 400, 'Expected multipart/form-data');
    const content = (fields.content?.value || '').trim();
    if (content.length < 1 || content.length > 1000) return fail(res, 400, 'Post must be 1–1000 characters');

    let image_url = null;
    const img = fields.image;
    if (img && img.filename) {
      const ext = IMAGE_EXT[img.type];
      if (!ext) return fail(res, 400, 'Image must be JPEG, PNG or GIF');
      if (img.data.length > MAX_IMAGE) return fail(res, 413, 'Image must be 5 MB or smaller');
      const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
      fs.writeFileSync(path.join(UPLOADS, name), img.data);
      image_url = `/uploads/${name}`;
    }
    const post = { id: nextPostId++, author: user, content, image_url, created_at: new Date().toISOString() };
    posts.unshift(post);
    return send(res, 201, post);
  }

  const del = /^DELETE \/api\/posts\/(\d+)$/.exec(route);
  if (del) {
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    const i = posts.findIndex((p) => p.id === Number(del[1]));
    if (i === -1) return fail(res, 404, 'Post not found');
    if (posts[i].author.id !== user.id) return fail(res, 403, 'You can only delete your own posts');
    posts.splice(i, 1);
    return send(res, 204);
  }

  return fail(res, 404, 'Not found');
}

// ---- Static files ---------------------------------------------------------
function serveStatic(res, url) {
  const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep)) return fail(res, 403, 'Forbidden');
  fs.readFile(file, (err, data) => {
    if (err) return fail(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  console.log(req.method, url.pathname);
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(res, url);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) fail(res, err.status || 500, err.status ? err.message : 'Server error');
  }
}).listen(PORT, () => console.log(`Mock server: http://localhost:${PORT}  (login with any username, password "password123")`));
