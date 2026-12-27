// Fake API for frontend development. No dependencies: run with
//   node dev/mock-server.mjs
// then open http://localhost:8080
//
// Serves public/ as static files and implements docs/api.md with in-memory
// data. Everything resets when the server restarts.
//
// Login: the demo users (alice, bob) and the users you register here use their
// own password. As a dev shortcut, any OTHER username logs in with the demo
// password from README.md and is created on the fly. The real server does NOT
// do this: there, only registered users can log in.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT) || 8080;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const UPLOADS = path.join(ROOT, 'uploads');
const MAX_IMAGE = 2 * 1024 * 1024;        // XC-04/XC-10: images max 2 MB, also the request cap (as server/main.cpp)
const MAX_POST_IMAGE = MAX_IMAGE;         // XC-04: post photos max 2 MB

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
};
// XC-10 / AT-FR03-025: same formats as the server for posts and avatars: JPEG, PNG, WebP, GIF.
const IMAGE_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp' };

// ---- In-memory data -------------------------------------------------------
const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const DEMO_HASH = sha256('password123'); // demo password, same as db/schema.sql

// Users. avatar_url is real; major / intake_year are PROPOSED for public user
// objects (docs/api.md), since only the signed-in user's own email is ever sent.
// alice and bob match db/schema.sql; the others exist only in the mock.
const users = [
  { id: 1, username: 'alice', display_name: 'Alice Tan', major: 'Computer Science', intake_year: 2023, avatar_url: null },
  { id: 2, username: 'bob', display_name: 'Bob Lim', major: 'Software Engineering', intake_year: 2024, avatar_url: null },
  { id: 3, username: 'chloe', display_name: 'Chloe Wong', major: 'Finance', intake_year: 2023, avatar_url: null },
  { id: 4, username: 'daniel', display_name: 'Daniel Lee', major: 'Chinese Studies', intake_year: 2025, avatar_url: null },
  { id: 5, username: 'farah', display_name: 'Farah Aziz', major: 'Marine Biotechnology', intake_year: 2024, avatar_url: null },
  { id: 6, username: 'kenji', display_name: 'Kenji Ong', major: 'Data Science', intake_year: 2022, avatar_url: null },
  { id: 7, username: 'meilin', display_name: 'Mei Lin', major: 'Journalism', intake_year: 2025, avatar_url: null },
];
// bio and hobbies are real (server/main.cpp: strings or null, max 500 characters).
// study_year and clubs are still PROPOSED (docs/api.md, "Profile").
const PROFILES = {
  1: ['Coffee-powered CS student. I organise the weekly coding night in block A.', 2, ['Coding', 'Bouldering', 'Photography'], ['Computer Science Society', 'Hiking Club']],
  2: ['Badminton most evenings. Ask me about the best nasi lemak near campus.', 1, ['Badminton', 'Cooking'], ['Badminton Club']],
  3: ['Numbers, markets and bubble tea.', 3, ['Investing', 'Running'], ['Finance Society']],
  4: [null, 1, [], []],
  5: ['Ocean nerd. Weekend beach clean-ups at Morib, everyone welcome.', 2, ['Diving', 'Volunteering'], ['Green Campus', 'Diving Club']],
  6: ['Data, D3 and the Great Hall at golden hour.', 4, ['Photography', 'Hackathons'], ['Data Science Club', 'Photography Club']],
  7: ['Campus radio host on Thursday nights.', 1, ['Radio', 'Writing'], ['Campus Radio']],
};
for (const u of users) {
  const [bio = null, study_year = null, hobbies = [], clubs = []] = PROFILES[u.id] || [];
  Object.assign(u, { bio, study_year, hobbies: hobbies.length ? hobbies.join(', ') : null, clubs });
}

// Private account data, never sent to the client: user id -> { email, hash }
// Campus emails (3 letters + 7 digits, like the real register check); the
// frontend works out programme and intake from the current user's email.
const EMAILS = { 1: 'CST2309001@xmu.edu.my', 2: 'SWE2409002@xmu.edu.my', 3: 'FIN2309003@xmu.edu.my',
  4: 'CHI2509004@xmu.edu.my', 5: 'MBT2409005@xmu.edu.my', 6: 'DSC2209006@xmu.edu.my', 7: 'JOU2509007@xmu.edu.my' };
const accounts = new Map(users.map((u) => [u.id, { email: EMAILS[u.id], hash: DEMO_HASH }]));
let nextUserId = users.length + 1;
const sessions = new Map(); // token -> user
const userById = (id) => users.find((u) => u.id === id);

// Like the real server: "2026-12-06T08:30:00Z" (no milliseconds).
const isoNow = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;

// Posts store author_id; the author object is built per request (see postOut).
const posts = [
  [10, 2, 'Anyone up for badminton at the sports complex tonight? We need two more players 🏸', null, -12 * MIN],
  [9, 3, 'Finance society is running a mock trading competition next week. Sign-ups close Friday!', null, -2 * HOUR],
  [8, 6, 'Golden hour at the Great Hall never gets old.', '/img/xmum-hall.jpg', -5 * HOUR],
  [7, 5, 'Found a student card near the library café (Lim …). DM me and I will pass it to you.', null, -9 * HOUR],
  [6, 4, '第一次在马来西亚过冬至，有人一起吃汤圆吗？ Anyone want to share tangyuan this weekend?', null, -1 * DAY],
  [5, 7, 'Campus radio is looking for hosts for the Thursday night slot. No experience needed!', null, -2 * DAY],
  [4, 2, 'Pro tip: the second floor of block A has the quietest study rooms during finals.', null, -3 * DAY],
  [3, 6, 'Looking for a teammate for the data visualisation hackathon. Python + some D3 would be great.', null, -4 * DAY],
  [2, 3, 'The new bus timetable to Sepang is up on the portal.', null, -6 * DAY],
  [1, 1, 'Welcome to XMUM Connect!', null, -8 * DAY],
].map(([id, author_id, content, image_url, offset]) => ({ id, author_id, content, image_url, created_at: isoNow(offset) }));
let nextPostId = 11;

// PROPOSED social data (docs/api.md)
const follows = new Set(['1:2', '1:3', '2:1', '3:1', '6:2']);            // "followerId:followeeId"
const likes = new Map([[10, new Set([1, 3, 6])], [9, new Set([1])], [8, new Set([2, 3, 4, 5, 7])], [6, new Set([5, 7])], [4, new Set([1, 6])], [1, new Set([2, 3])]]);
let nextCommentId = 1;
const comments = [
  [10, 6, 'I can join after 8pm!', -8 * MIN],
  [10, 1, 'Count me in 🙋‍♀️', -5 * MIN],
  [8, 5, 'Stunning shot!', -4 * HOUR],
  [6, 7, '我也想去！', -20 * HOUR],
  [4, 3, 'Thank you, this saved my finals week.', -2 * DAY],
].map(([post_id, author_id, content, offset]) => ({ id: nextCommentId++, post_id, author_id, content, created_at: isoNow(offset) }));
let nextConfessionId = 1; // only used for the seed data below
const confessions = [
  [3, 'I have been pretending to understand linear algebra for a whole semester.', -6 * DAY],
  [5, 'I still get lost between block B and block D. Every. Single. Time.', -4 * DAY],
  [2, 'To whoever left a sticky note saying "you got this" on my desk in the library: thank you.', -2 * DAY],
  [7, 'I miss home food so much that I cried a little at the canteen yesterday.', -1 * DAY],
  [4, 'The cat near the guard house is my best friend on campus.', -3 * HOUR],
].map(([author_id, content, offset]) => ({ id: nextConfessionId++, author_id, content, created_at: isoNow(offset) }));
confessions.reverse(); // newest first

// ---- Serialisers: exactly what the API returns ----------------------------
const isFollowing = (viewer, userId) => !!viewer && follows.has(`${viewer.id}:${userId}`);
const userOut = (u) => ({ id: u.id, username: u.username, display_name: u.display_name,
  major: u.major ?? null, intake_year: u.intake_year ?? null, avatar_url: u.avatar_url ?? null });
// The signed-in user's own record (login, register, /api/me, profile updates):
// same as server/main.cpp userJson, which adds email, bio and hobbies.
const privateUserOut = (u) => ({ ...userOut(u), email: accounts.get(u.id)?.email ?? null,
  bio: u.bio ?? null, hobbies: u.hobbies ?? null });
const authorOut = (u, viewer) => ({ ...userOut(u), followed_by_me: isFollowing(viewer, u.id) });
const postOut = (p, viewer) => ({
  id: p.id, author: authorOut(userById(p.author_id), viewer), content: p.content, image_url: p.image_url,
  created_at: p.created_at, like_count: likes.get(p.id)?.size ?? 0, liked_by_me: !!viewer && !!likes.get(p.id)?.has(viewer.id),
  comment_count: comments.filter((c) => c.post_id === p.id).length,
});
// PROPOSED: public profile for GET /api/users/:id (no email)
const profileOut = (u, viewer) => ({
  ...authorOut(u, viewer),
  bio: u.bio ?? null, hobbies: u.hobbies ?? null, study_year: u.study_year ?? null, clubs: u.clubs ?? [],
  follower_count: [...follows].filter((k) => k.endsWith(`:${u.id}`)).length,
  following_count: [...follows].filter((k) => k.startsWith(`${u.id}:`)).length,
  post_count: posts.filter((p) => p.author_id === u.id).length,
});
const commentOut = (c) => ({ id: c.id, post_id: c.post_id, author: userOut(userById(c.author_id)), content: c.content, created_at: c.created_at });
// Never includes the author: only whether the viewer wrote it.
const confessionOut = (c, viewer) => ({ id: c.id, content: c.content, created_at: c.created_at, mine: !!viewer && c.author_id === viewer.id });

// limit/before paging shared by posts and confessions (same rules as the real GET /api/posts)
function page(list, url) {
  const rawLimit = toInt(url.searchParams.get('limit'));
  const limit = Math.min(Math.max(Number.isNaN(rawLimit) ? 20 : rawLimit, 1), 100);
  const rawBefore = toInt(url.searchParams.get('before'));
  const before = rawBefore > 0 ? rawBefore : Infinity;
  return list.filter((x) => x.id < before).slice(0, limit);
}

// ---- Helpers --------------------------------------------------------------
function send(res, status, body) {
  if (status === 204) { res.writeHead(204); return res.end(); }
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
const fail = (res, status, error) => send(res, status, { error });

// Same limit as the real server (cpp-httplib payload max), same 413 message.
const MAX_BODY = MAX_IMAGE + 64 * 1024;
function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => Object.assign(new Error('Request failed'), { status: 413 });
    if (Number(req.headers['content-length']) > limit) { req.resume(); return reject(tooLarge()); }
    const chunks = []; let size = 0; let over = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) over = true; else chunks.push(c);
    });
    req.on('end', () => (over ? reject(tooLarge()) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

// Parse a JSON object body; returns null if it is not a JSON object.
async function readJsonObject(req) {
  try {
    const v = JSON.parse((await readBody(req)).toString());
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch (err) {
    if (err.status) throw err;
    return null;
  }
}

// Like C++ std::stoll: leading integer or NaN.
const toInt = (v) => (v == null ? NaN : parseInt(v, 10));

// Server trims only spaces, tabs, CR and LF, and counts Unicode code points.
const trimServer = (s) => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
const charCount = (s) => [...s].length;

// ---- Registration validation (same rules and messages as server/main.cpp) --
function registrationError(b) {
  const fields = ['username', 'display_name', 'email', 'password', 'confirm_password'];
  if (!b || fields.some((f) => typeof b[f] !== 'string')) return 'All registration fields are required';
  if (!/^[A-Za-z0-9]{3,30}$/.test(b.username))
    return 'Username must be 3-30 characters and contain only letters and numbers';
  const nameBytes = Buffer.byteLength(b.display_name);
  if (nameBytes < 1 || nameBytes > 100) return 'Display name is required and must not exceed 100 characters';
  if (!/^[A-Za-z]{3}[0-9]{7}@xmu\.edu\.my$/i.test(b.email)) return 'Please enter a valid email address';
  const p = b.password;
  // Server: >= 8 bytes, a digit, and a byte that is neither alphanumeric nor whitespace (non-ASCII counts).
  if (Buffer.byteLength(p) < 8 || !/[0-9]/.test(p) || !/[^A-Za-z0-9 \t\n\v\f\r]/.test(p))
    return 'Password must contain at least 8 characters, 1 number and 1 special character';
  if (p !== b.confirm_password) return 'Passwords do not match';
  return null;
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

// XC-08: same content check as server/image_validation.h (magic bytes per type).
function imageBytesMatch(data, type) {
  const starts = (sig, at = 0) => data.length >= at + sig.length && data.subarray(at, at + sig.length).equals(Buffer.from(sig));
  if (type === 'image/jpeg') return starts([0xFF, 0xD8, 0xFF]);
  if (type === 'image/png') return starts([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  if (type === 'image/gif') return starts('GIF87a') || starts('GIF89a');
  if (type === 'image/webp') return starts('RIFF') && starts('WEBP', 8);
  return false;
}

// Same as server/main.cpp handleUploadAvatar. XC-10: WebP added, limit 2 MB (was JPEG/PNG/GIF, 5 MB).
const AVATAR_TYPES = IMAGE_EXT;
const MAX_AVATAR = MAX_IMAGE;

// ---- API routes -----------------------------------------------------------
async function handleApi(req, res, url) {
  const route = `${req.method} ${url.pathname}`;

  if (route === 'POST /api/register') {
    const body = await readJsonObject(req);
    const invalid = registrationError(body);
    if (invalid) return fail(res, 400, invalid);
    const { username, display_name, email, password } = body;
    const lower = (s) => s.toLowerCase();
    const clash = users.find((u) =>
      lower(u.username) === lower(username) || lower(accounts.get(u.id).email) === lower(email));
    if (clash) {
      if (lower(clash.username) === lower(username)) return fail(res, 409, 'Username is already taken');
      if (accounts.get(clash.id).email === email) return fail(res, 409, 'Email is already registered');
      return fail(res, 409, 'Username or email is already registered');
    }
    const user = { id: nextUserId++, username, display_name, major: null, intake_year: null, avatar_url: null };
    users.push(user);
    accounts.set(user.id, { email, hash: sha256(password) });
    return send(res, 201, { message: 'Registration successful', user: privateUserOut(user) });
  }

  if (route === 'POST /api/login') {
    const body = await readJsonObject(req);
    if (!body || typeof body.username !== 'string' || typeof body.password !== 'string')
      return fail(res, 400, 'Username and password are required');
    const { username, password } = body;
    // MySQL's default collation compares usernames case-insensitively.
    let user = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
    if (user) {
      if (accounts.get(user.id).hash !== sha256(password)) return fail(res, 401, 'Wrong username or password');
    } else {
      // Dev shortcut (mock only): unknown usernames are created with the demo password.
      if (sha256(password) !== DEMO_HASH || !/^[A-Za-z0-9]{3,30}$/.test(username))
        return fail(res, 401, 'Wrong username or password');
      user = { id: nextUserId++, username, display_name: username, major: null, intake_year: null, avatar_url: null };
      users.push(user);
      accounts.set(user.id, { email: `${username.toLowerCase()}@mock.local`, hash: DEMO_HASH });
    }
    const token = crypto.randomBytes(16).toString('hex');
    sessions.set(token, user);
    return send(res, 200, { token, user: privateUserOut(user) });
  }

  if (route === 'POST /api/logout') {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    sessions.delete(token);
    return send(res, 204);
  }

  if (route === 'GET /api/me') {
    const user = currentUser(req);
    return user ? send(res, 200, privateUserOut(user)) : fail(res, 401, 'Not logged in');
  }

  if (route === 'GET /api/posts') {
    const viewer = currentUser(req);
    let list = posts;
    if (url.searchParams.get('feed') === 'following') {          // PROPOSED
      if (!viewer) return fail(res, 401, 'Not logged in');
      list = posts.filter((p) => isFollowing(viewer, p.author_id));
    }
    return send(res, 200, { posts: page(list, url).map((p) => postOut(p, viewer)) });
  }

  if (route === 'POST /api/posts') {
    // Same order as the real server: validate the body first, then check the token.
    const body = await readBody(req);
    if (!/^multipart\/form-data/i.test(req.headers['content-type'] || ''))
      return fail(res, 400, 'Expected multipart/form-data');
    const fields = parseMultipart(body, req.headers['content-type']) || {};
    const content = trimServer(fields.content?.value ?? fields.content?.data?.toString('utf8') ?? '');
    const n = charCount(content);
    if (n < 1 || n > 1000) return fail(res, 400, 'Post must be 1-1000 characters');

    const img = fields.image?.filename ? fields.image : null;
    let ext = null;
    if (img) {
      ext = IMAGE_EXT[img.type];
      // Same order, status and wording as server/main.cpp handleCreatePost.
      if (!ext) return fail(res, 400, 'Image must be JPEG, PNG, WebP or GIF');                        // AT-FR03-025
      if (img.data.length > MAX_POST_IMAGE) return fail(res, 400, 'Image must be 2 MB or smaller');   // XC-04
      if (!img.data.length) return fail(res, 400, 'Image content is empty');                          // XC-08
      if (!imageBytesMatch(img.data, img.type)) return fail(res, 400, 'Image content is not a valid JPEG, PNG, WebP or GIF'); // XC-08
    }

    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');

    let image_url = null;
    if (img) {
      const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
      fs.writeFileSync(path.join(UPLOADS, name), img.data);
      image_url = `/uploads/${name}`;
    }
    const post = { id: nextPostId++, author_id: user.id, content, image_url, created_at: isoNow() };
    posts.unshift(post);
    return send(res, 201, postOut(post, user));
  }

  const del = /^DELETE \/api\/posts\/(\d+)$/.exec(route);
  if (del) {
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    const i = posts.findIndex((p) => p.id === Number(del[1]));
    if (i === -1) return fail(res, 404, 'Post not found');
    if (posts[i].author_id !== user.id) return fail(res, 403, 'You can only delete your own posts');
    const [gone] = posts.splice(i, 1);
    likes.delete(gone.id);
    for (let c = comments.length - 1; c >= 0; c--) if (comments[c].post_id === gone.id) comments.splice(c, 1);
    return send(res, 204);
  }

  // ---- PROPOSED routes (docs/api.md, "PROPOSED") — not in server/main.cpp yet ----

  const like = /^(POST|DELETE) \/api\/posts\/(\d+)\/like$/.exec(route);
  if (like) {
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    const post = posts.find((p) => p.id === Number(like[2]));
    if (!post) return fail(res, 404, 'Post not found');
    if (!likes.has(post.id)) likes.set(post.id, new Set());
    const set = likes.get(post.id);
    if (like[1] === 'POST') set.add(user.id); else set.delete(user.id);
    return send(res, 200, { liked: set.has(user.id), like_count: set.size });
  }

  const cm = /^(GET|POST) \/api\/posts\/(\d+)\/comments$/.exec(route);
  if (cm) {
    const post = posts.find((p) => p.id === Number(cm[2]));
    if (cm[1] === 'GET') {
      if (!post) return fail(res, 404, 'Post not found');
      return send(res, 200, { comments: comments.filter((c) => c.post_id === post.id).map(commentOut) });
    }
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    if (!post) return fail(res, 404, 'Post not found');
    const body = await readJsonObject(req);
    const content = trimServer(typeof body?.content === 'string' ? body.content : '');
    const n = charCount(content);
    if (n < 1 || n > 500) return fail(res, 400, 'Comment must be 1-500 characters');
    const c = { id: nextCommentId++, post_id: post.id, author_id: user.id, content, created_at: isoNow() };
    comments.push(c);
    return send(res, 201, commentOut(c));
  }

  const commentDel = /^DELETE \/api\/comments\/(\d+)$/.exec(route);
  if (commentDel) {
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    const index = comments.findIndex((c) => c.id === Number(commentDel[1]));
    if (index === -1) return fail(res, 404, 'Comment not found');
    if (comments[index].author_id !== user.id)
      return fail(res, 403, 'You can only delete your own comments');
    comments.splice(index, 1);
    return send(res, 204);
  }

  const fol = /^(POST|DELETE) \/api\/users\/(\d+)\/follow$/.exec(route);
  if (fol) {
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    const target = userById(Number(fol[2]));
    if (!target) return fail(res, 404, 'User not found');
    if (target.id === user.id) return fail(res, 400, 'You cannot follow yourself');
    const key = `${user.id}:${target.id}`;
    if (fol[1] === 'POST') follows.add(key); else follows.delete(key);
    return send(res, 200, { following: follows.has(key) });
  }

  if (route === 'GET /api/users/suggestions') {
    const viewer = currentUser(req);
    const rawLimit = toInt(url.searchParams.get('limit'));
    const limit = Math.min(Math.max(Number.isNaN(rawLimit) ? 5 : rawLimit, 1), 10);
    const list = users.filter((u) => (!viewer || (u.id !== viewer.id && !isFollowing(viewer, u.id))) && u.major)
      .slice(0, limit).map((u) => authorOut(u, viewer));
    return send(res, 200, { users: list });
  }

  // ---- PROPOSED: profiles ----
  const prof = /^GET \/api\/users\/(\d+)$/.exec(route);
  if (prof) {
    const u = userById(Number(prof[1]));
    if (!u) return fail(res, 404, 'User not found');
    return send(res, 200, profileOut(u, currentUser(req)));
  }

  const uposts = /^GET \/api\/users\/(\d+)\/posts$/.exec(route);
  if (uposts) {
    const u = userById(Number(uposts[1]));
    if (!u) return fail(res, 404, 'User not found');
    const viewer = currentUser(req);
    return send(res, 200, { posts: page(posts.filter((p) => p.author_id === u.id), url).map((p) => postOut(p, viewer)) });
  }

  // ---- Real: PUT /api/profile and POST /api/profile/avatar (server/main.cpp) ----
  if (route === 'PUT /api/profile') {
    // Same order as the server: the body is checked before the login.
    const body = await readJsonObject(req);
    if (!body) return fail(res, 400, 'Invalid JSON');
    if (typeof body.bio !== 'string' || typeof body.hobbies !== 'string')
      return fail(res, 400, 'Bio and hobbies must be strings');
    // Not trimmed; counted in characters. Empty strings clear the field.
    if (charCount(body.bio) > 500 || charCount(body.hobbies) > 500)
      return fail(res, 400, 'Bio and hobbies must not exceed 500 characters');
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    Object.assign(user, { bio: body.bio, hobbies: body.hobbies });
    return send(res, 200, privateUserOut(user));
  }

  if (route === 'POST /api/profile/avatar') {
    const body = await readBody(req);
    if (!/^multipart\/form-data/i.test(req.headers['content-type'] || '')) return fail(res, 400, 'Expected multipart/form-data');
    const img = (parseMultipart(body, req.headers['content-type']) || {}).image;
    if (!img) return fail(res, 400, 'Avatar image is required');
    if (!img.filename || !img.data?.length) return fail(res, 400, 'Avatar image is empty');
    const ext = AVATAR_TYPES[img.type];
    if (!ext) return fail(res, 400, 'Avatar must be JPEG, PNG, WebP or GIF');                           // XC-10
    if (img.data.length > MAX_AVATAR) return fail(res, 413, 'Avatar must be 2 MB or smaller');          // XC-10
    if (!imageBytesMatch(img.data, img.type)) return fail(res, 400, 'Avatar content is not a valid JPEG, PNG, WebP or GIF'); // XC-08
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    fs.mkdirSync(path.join(UPLOADS, 'avatars'), { recursive: true });
    fs.writeFileSync(path.join(UPLOADS, 'avatars', name), img.data);
    user.avatar_url = `/uploads/avatars/${name}`;
    return send(res, 200, privateUserOut(user));
  }

  if (route === 'GET /api/confessions') {
    const viewer = currentUser(req);
    return send(res, 200, { confessions: page(confessions, url).map((c) => confessionOut(c, viewer)) });
  }

  if (route === 'POST /api/confessions') {
    // Same order as server/main.cpp: validate the body first, then check the token.
    const body = await readJsonObject(req);
    if (!body || typeof body.content !== 'string') return fail(res, 400, 'Confession content is required');
    const content = trimServer(body.content);
    const n = charCount(content);
    if (n < 1 || n > 500) return fail(res, 400, 'Confession must be 1-500 characters');
    const user = currentUser(req);
    if (!user) return fail(res, 401, 'Not logged in');
    const c = { id: Math.max(0, ...confessions.map((x) => x.id)) + 1, author_id: user.id, content, created_at: isoNow() };
    confessions.unshift(c);
    return send(res, 201, confessionOut(c, user));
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
// 0.0.0.0: reachable from other devices on the same network (phones, laptops).
}).listen(PORT, '0.0.0.0', () => {
  console.log(`Mock server: http://localhost:${PORT}  (demo users alice/bob; see README.md for the password)`);
  const lan = Object.values(os.networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => `http://${a.address}:${PORT}`);
  if (lan.length) console.log(`On your network (other devices on the same Wi-Fi): ${lan.join('  ')}`);
});
