# XMUM Connect — API Contract

This is the agreement between frontend and backend. The real server
(`server/main.cpp`) and the mock server (`dev/mock-server.mjs`) must both
follow it. **Change this file first**, then update both sides.

Labels used in this file:

- **NOT IMPLEMENTED YET**: needed by the frontend, but `server/main.cpp` does not have it.
- **PROPOSED**: a shape the frontend suggests; not yet agreed with the backend.
- Anything without a label is implemented in `server/main.cpp` as described.

## General

- Base URL: same origin as the frontend (`http://localhost:8080`). The server also serves `public/` as static files.
- Request bodies are JSON (`Content-Type: application/json`) unless stated otherwise.
- Authenticated endpoints (🔒) need the header `Authorization: Bearer <token>`.
  The token comes from `POST /api/login` and is valid for **7 days**.
- Timestamps are ISO 8601 strings ending in `Z`, e.g. `"2026-12-06T08:30:00Z"`.
  ⚠️ The server formats the MySQL `created_at` value and adds `Z`, but `created_at`
  defaults to the MySQL session time zone. If MySQL is not running in UTC, the
  times will be shifted (ask backend).

## Error format

Every non-2xx response except 204 has this body:

```json
{ "error": "Human-readable message" }
```

The frontend shows `error` to the user as is.

| Status | Meaning                                                       |
|--------|---------------------------------------------------------------|
| 400    | Invalid input (missing, wrong type, too long, bad format)     |
| 401    | Not logged in, bad or expired token, or wrong login           |
| 403    | Logged in but not allowed (not the author)                    |
| 404    | Not found. Unknown `/api/...` routes return `{"error":"Not found"}` |
| 409    | Conflict: username or email already registered                |
| 413    | Upload too large                                              |
| 500    | Server error: `{"error":"Server error"}`                      |

## Objects

### User
```json
{ "id": 1, "username": "alice", "display_name": "Alice Tan" }
```
`email` and `password_hash` are never returned.

### Post
```json
{
  "id": 12,
  "author": { "id": 1, "username": "alice", "display_name": "Alice Tan" },
  "content": "Hello XMUM!",
  "image_url": "/uploads/1733473800000-ab12cd34.jpg",
  "created_at": "2026-12-06T08:30:00Z"
}
```
`image_url` is `null` when the post has no image.

---

## Endpoints

### `POST /api/register`
Creates an account. No login needed. **Does not log the user in** (no token is returned).

Request:
```json
{
  "username": "charlie",
  "display_name": "Charlie Ng",
  "email": "charlie@example.com",
  "password": "<password>",
  "confirm_password": "<same password>"
}
```

All five fields must be present and must be strings. The server checks them in this order and returns the first error:

| Check | Status | `error` |
|---|---|---|
| Body is not a JSON object, or a field is missing or not a string | 400 | `All registration fields are required` |
| `username` matches `^[A-Za-z0-9]{3,30}$` (not trimmed) | 400 | `Username must be 3-30 characters and contain only letters and numbers` |
| `display_name` is 1–100 **bytes** (UTF-8) | 400 | `Display name is required and must not exceed 100 characters` |
| `email` matches `^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$` (any domain) | 400 | `Please enter a valid email address` |
| `password` is at least 8 bytes, has a digit and has a character that is not a letter, digit or space | 400 | `Password must contain at least 8 characters, 1 number and 1 special character` |
| `password` equals `confirm_password` | 400 | `Passwords do not match` |
| Username not taken (case-insensitive) | 409 | `Username is already taken` |
| Email not taken (case-insensitive) | 409 | `Email is already registered` (or `Username or email is already registered` when the stored email differs only in letter case) |

201:
```json
{
  "message": "Registration successful",
  "user": { "id": 3, "username": "charlie", "display_name": "Charlie Ng" }
}
```

The server does not check for a campus email domain. A campus-only rule would
need a backend change (ask backend).

### `POST /api/login`
Request:
```json
{ "username": "alice", "password": "<password>" }
```
200:
```json
{ "token": "9f1c...e2", "user": { "id": 1, "username": "alice", "display_name": "Alice Tan" } }
```
- 400 `Username and password are required`: body is not valid JSON, or a field is missing or not a string.
- 401 `Wrong username or password`.

### `POST /api/logout`
Deletes the session for the token in the `Authorization` header.
Always **204**, no body, even with no token or an unknown token (no 401).

### `GET /api/me` 🔒
200: the current `User`.
401 `Not logged in` if the token is missing, unknown or expired.

### `GET /api/posts`
Lists all posts, newest first (by `id`, descending). **Public**: no login needed, never returns 401.

Query parameters (optional):

| Name     | Default | Notes                                                        |
|----------|---------|--------------------------------------------------------------|
| `limit`  | 20      | Clamped to 1–100. A non-number gives the default.            |
| `before` | —       | Return posts with `id < before` (for paging). Ignored if not a positive number. |

200:
```json
{ "posts": [ Post, ... ] }
```

### `POST /api/posts` 🔒
Creates a post. Body is **`multipart/form-data`**:

| Field     | Required | Notes                                                        |
|-----------|----------|--------------------------------------------------------------|
| `content` | yes      | Trimmed (spaces, tabs, newlines). Then 1–1000 characters (Unicode code points). |
| `image`   | no       | JPEG, PNG or GIF, max 5 MB. The type is taken from the part's `Content-Type`. A file part with an empty filename is ignored. |

201: the new `Post`.

The server checks in this order, **before** it checks the token:

| Check | Status | `error` |
|---|---|---|
| Whole request larger than 5 MB + 64 KB | 413 | `Request failed` |
| Not `multipart/form-data` | 400 | `Expected multipart/form-data` |
| `content` empty or over 1000 characters | 400 | `Post must be 1-1000 characters` |
| Image type not JPEG/PNG/GIF | 400 | `Image must be JPEG, PNG or GIF` |
| Image over 5 MB | 413 | `Image must be 5 MB or smaller` |
| Not logged in | 401 | `Not logged in` |

So a logged-out user who sends an empty post gets 400, not 401.

Uploaded images are saved to `public/uploads/` and served at `/uploads/<file>`.

### `DELETE /api/posts/:id` 🔒
Deletes a post. Only its author may delete it. `:id` must be digits; anything else is an unknown route (404 `Not found`).

- 204 on success.
- 401 `Not logged in`.
- 404 `Post not found`.
- 403 `You can only delete your own posts`.

---

## NOT IMPLEMENTED YET

The frontend scope needs the features below. `server/main.cpp` and
`db/schema.sql` have nothing for them yet (no tables, no routes, no fields).
Endpoint shapes are added here as **PROPOSED** when the page that needs them is built.

| Feature | What is missing |
|---|---|
| User profiles | Get a user by id; bio, major, intake year, study year, hobbies, clubs, profile picture |
| Edit own profile | Update profile fields; upload a profile picture |
| A user's posts | Filter posts by author |
| Edit a post | No `PUT`/`PATCH /api/posts/:id` |
| Anonymous posts | No "anonymous" flag on posts |
| Confessions | See PROPOSED below |
| Likes | See PROPOSED below |
| Comments | List and add: see PROPOSED below. Delete a comment: not proposed yet |
| Follow | Follow/unfollow: see PROPOSED below. Follower/following counts: not proposed yet |
| Personalised feed | See PROPOSED below (`?feed=following`) |
| Suggestions | See PROPOSED below |

---

## PROPOSED (used by the Home and Confessions pages)

Everything in this section is implemented in `dev/mock-server.mjs` only.
**None of it exists in `server/main.cpp`** — please review and implement.
Until then, on the real server: the extra fields are missing (the frontend
falls back to 0 / hidden), and these routes return 404, which the frontend
shows as an error and rolls back.

Errors use the same `{ "error": "..." }` format. 🔒 = needs the Bearer token.
"Viewer" means the logged-in user making the request (none if logged out).

### PROPOSED: extra User fields
```json
{ "id": 2, "username": "bob", "display_name": "Bob Lim",
  "major": "Software Engineering", "intake_year": 2024, "avatar_url": null,
  "followed_by_me": false }
```
- `major` (string or null), `intake_year` (number or null), `avatar_url` (string or null).
- `followed_by_me`: does the viewer follow this user? Only in post authors and suggestions; `false` when logged out.
- Needs new `users` columns: `major`, `intake_year`, `avatar_url`.

### PROPOSED: extra Post fields
```json
{ "id": 12, "author": { ...User with the fields above... },
  "content": "Hello XMUM!", "image_url": null, "created_at": "2026-12-06T08:30:00Z",
  "like_count": 3, "liked_by_me": false, "comment_count": 2 }
```
`liked_by_me` is `false` when logged out. Needs new tables `likes (post_id, user_id)` and `comments`.

### PROPOSED: `GET /api/posts?feed=following` 🔒
Same as `GET /api/posts` (same `limit`/`before` paging, newest first) but only
posts by users the viewer follows. 401 if not logged in. Without `feed`, the
list is unchanged (all posts). Needs a `follows (follower_id, followee_id)` table.

### PROPOSED: `POST /api/posts/:id/like` 🔒 and `DELETE /api/posts/:id/like` 🔒
Like / unlike. Both are idempotent (liking twice is fine).
200: `{ "liked": true, "like_count": 4 }`. 401 not logged in. 404 `Post not found`.

### PROPOSED: `GET /api/posts/:id/comments`
Public. Oldest first. 200: `{ "comments": [ Comment, ... ] }`. 404 `Post not found`.
```json
{ "id": 7, "post_id": 12, "author": { "id": 2, "username": "bob", "display_name": "Bob Lim",
  "major": "Software Engineering", "intake_year": 2024, "avatar_url": null },
  "content": "Count me in!", "created_at": "2026-12-06T09:00:00Z" }
```

### PROPOSED: `POST /api/posts/:id/comments` 🔒
Body `{ "content": "..." }`, trimmed, 1–500 characters.
201: the new Comment. 400 `Comment must be 1-500 characters`. 401. 404 `Post not found`.

### PROPOSED: `POST /api/users/:id/follow` 🔒 and `DELETE /api/users/:id/follow` 🔒
Follow / unfollow. Idempotent. 200: `{ "following": true }`.
400 `You cannot follow yourself`. 401. 404 `User not found`.

### PROPOSED: `GET /api/users/suggestions?limit=5`
"People you may know". Public. `limit` 1–10 (default 5). Users the viewer does not
follow yet, never the viewer. 200: `{ "users": [ User, ... ] }`.

### PROPOSED: Confessions
Anonymous posts, kept separate from normal posts (they never appear in `GET /api/posts`).
**The author is stored but never returned** — not even to the author, except as `mine`.
```json
{ "id": 5, "content": "I still get lost in block B.", "created_at": "2026-12-06T08:30:00Z", "mine": false }
```
- `GET /api/confessions?limit=20&before=<id>` — public, newest first, same paging as posts.
  200: `{ "confessions": [ Confession, ... ] }`. `mine` is `false` when logged out.
- `POST /api/confessions` 🔒 — body `{ "content": "..." }`, trimmed, 1–500 characters.
  201: the new Confession (`mine: true`). 400 `Confession must be 1-500 characters`. 401.

### PROPOSED: images and post length
- Accept `image/webp` in `POST /api/posts` (today: JPEG, PNG, GIF → WebP gets 400).
- The frontend now limits posts to **500** characters and images to **2 MB**
  (JPEG, PNG or WebP). The server's 1000 / 5 MB limits still apply and are
  looser, so nothing breaks; lowering them on the server would make the rule
  hold for every client (ask backend).
