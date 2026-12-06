# XMUM Connect — API Contract

This is the agreement between frontend and backend. The real server
(`server/main.cpp`) and the mock server (`dev/mock-server.mjs`) must both
follow it. **Change this file first**, then update both sides.

- Base URL: same origin as the frontend (e.g. `http://localhost:8080`)
- All bodies are JSON (`Content-Type: application/json`) unless stated otherwise.
- Authenticated endpoints need the header `Authorization: Bearer <token>`.
- Timestamps are ISO 8601 UTC strings, e.g. `"2026-12-06T08:30:00Z"`.

## Error format

Every non-2xx response has this body:

```json
{ "error": "Human-readable message" }
```

| Status | Meaning                                  |
|--------|------------------------------------------|
| 400    | Invalid input (missing/too-long fields)  |
| 401    | Not logged in, bad token, or bad login   |
| 403    | Logged in but not allowed (not the author) |
| 404    | Not found                                |
| 413    | Uploaded image too large                 |
| 500    | Server error                             |

## Objects

### User
```json
{ "id": 1, "username": "alice", "display_name": "Alice Tan" }
```

### Post
```json
{
  "id": 12,
  "author": { "id": 1, "username": "alice", "display_name": "Alice Tan" },
  "content": "Hello XMUM!",
  "image_url": "/uploads/1733473800-ab12.jpg",
  "created_at": "2026-12-06T08:30:00Z"
}
```
`image_url` is `null` when the post has no image.

---

## Endpoints

### `POST /api/login`
Request:
```json
{ "username": "alice", "password": "password123" }
```
200:
```json
{ "token": "9f1c...e2", "user": { "id": 1, "username": "alice", "display_name": "Alice Tan" } }
```
401: wrong username or password.

### `POST /api/logout` 🔒
Ends the session for the token. 204, no body.

### `GET /api/me` 🔒
200: the current `User`. 401 if the token is missing or expired.

### `GET /api/posts`
Lists posts, newest first. Public (no login needed).

Query parameters (optional):

| Name     | Default | Notes                          |
|----------|---------|--------------------------------|
| `limit`  | 20      | 1–100                          |
| `before` | —       | Return posts with `id < before` (for paging) |

200:
```json
{ "posts": [ Post, ... ] }
```

### `POST /api/posts` 🔒
Creates a post. Body is **`multipart/form-data`**:

| Field     | Required | Notes                                    |
|-----------|----------|------------------------------------------|
| `content` | yes      | 1–1000 characters                        |
| `image`   | no       | JPEG, PNG or GIF, max 5 MB               |

201: the new `Post`.
400: empty/too-long content or unsupported image type. 413: image too large.

Uploaded images are saved to `public/uploads/` and served at `/uploads/<file>`.

### `DELETE /api/posts/:id` 🔒
Deletes a post. Only its author may delete it.
204 on success, 403 if not the author, 404 if it does not exist.
