# XMUM Connect

A small campus social feed for Xiamen University Malaysia (SWE301 group project).
Students log in, read the feed, and share posts with an optional photo.

## Project layout

| Path                   | Owner    | What it is                                         |
|------------------------|----------|----------------------------------------------------|
| `docs/api.md`          | shared   | **API contract**: both sides build against this     |
| `public/`              | frontend | Static site: `index.html` (feed + post form), `login.html`, CSS, JS |
| `public/js/api.js`     | frontend | The only file that talks to the API                |
| `public/uploads/`      | backend  | Uploaded images are saved here (git-ignored)       |
| `dev/mock-server.mjs`  | frontend | Fake API so the frontend works without the backend |
| `server/main.cpp`      | backend  | Real C++ server (cpp-httplib + SQLite)             |
| `db/schema.sql`        | backend  | Database tables and demo data                      |
| `tests/jmeter/`        | testing  | JMeter load test plans (`.jmx`)                    |
| `tests/selenium/`      | testing  | Selenium UI tests                                  |

## Frontend: run with the mock server

Needs only [Node.js](https://nodejs.org) 18 or newer, with nothing to install.

```bash
node dev/mock-server.mjs
```

Open http://localhost:8080 and log in with **any username** and password **`password123`**.
Data is kept in memory and resets on restart.

## Backend: build and run the real server

1. **Get the dependencies** (single headers plus SQLite):
   ```bash
   mkdir -p third_party/nlohmann
   curl -L -o third_party/httplib.h https://raw.githubusercontent.com/yhirose/cpp-httplib/v0.18.0/httplib.h
   curl -L -o third_party/nlohmann/json.hpp https://github.com/nlohmann/json/releases/download/v3.11.3/json.hpp
   ```
   SQLite: on Linux/WSL run `sudo apt install libsqlite3-dev sqlite3`; with MSYS2 run `pacman -S mingw-w64-ucrt-x86_64-sqlite3`.

2. **Create the database** (from the project root):
   ```bash
   sqlite3 xmum-connect.db < db/schema.sql
   ```
   Demo accounts: `alice` and `bob`, both with the password `password123`.

3. **Build and run**:
   ```bash
   g++ -std=c++17 -O2 -Ithird_party server/main.cpp -o server/xmum-connect -lsqlite3 -lpthread
   # Windows (MinGW) also needs: -lws2_32
   ./server/xmum-connect
   ```
   Open http://localhost:8080. Run it from the project root so it finds `public/` and the database.

The mock server and the real server both use port 8080, so run only one at a time.

## Testing

- **Selenium** (`tests/selenium/`): UI tests against http://localhost:8080. Element IDs to target:
  `#username`, `#password`, `#login-submit`, `#login-error`, `#post-content`, `#post-image`,
  `#post-submit`, `#post-error`, `#feed`, `#logout-btn`. Each post is an `article.post` with `data-id`.
- **JMeter** (`tests/jmeter/`): load tests for `POST /api/login`, `GET /api/posts` and
  `POST /api/posts`. Save results (`*.jtl`) to `tests/jmeter/results/`, which git ignores.

## Team workflow

1. Need a new endpoint or field? Update `docs/api.md` first and agree on it.
2. The frontend adds it to `dev/mock-server.mjs` and `public/js/api.js`.
3. The backend implements it in `server/main.cpp` (plus `db/schema.sql` if needed).
4. Switch from the mock server to the real one; the frontend code should not need changes.
