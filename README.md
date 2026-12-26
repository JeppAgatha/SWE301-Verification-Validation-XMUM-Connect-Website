# XMUM Connect

A small campus social feed for Xiamen University Malaysia (SWE301 group project).

Students log in, read the feed, and share posts with an optional photo.

## Project layout

| Path | Owner | What it is |
|---|---|---|
| `docs/api.md` | Shared | **API contract**: both sides build against this |
| `public/` | Frontend | Static site: `index.html` (feed + post form), `login.html`, CSS and JS |
| `public/js/api.js` | Frontend | The only file that talks to the API |
| `public/uploads/` | Backend | Uploaded images are saved here (git-ignored) |
| `dev/mock-server.mjs` | Frontend | Fake API so the frontend works without the backend |
| `server/main.cpp` | Backend | Real C++ server (cpp-httplib + MySQL) |
| `db/schema.sql` | Backend | MySQL database tables and demo data |
| `tests/jmeter/` | Testing | JMeter load test plans (`.jmx`) |
| `tests/selenium/` | Testing | Selenium UI tests |

## Frontend: run with the mock server

Needs only [Node.js](https://nodejs.org) 18 or newer, with nothing to install.

```bash
node dev/mock-server.mjs
```

Open [http://localhost:8080](http://localhost:8080) and log in with **any username** and password **`password123`**.

Data is kept in memory and resets on restart.

## Backend: build and run the real server

The real backend uses **MySQL** with MySQL Connector/C++ (X DevAPI).

Each developer must set up their own local MySQL database. The database name, schema and demo accounts are shared, but each developer uses their own local MySQL account and password.

### 1. Install the dependencies

You need:

- MySQL Server
- MySQL Connector/C++ with X DevAPI support
- A C++ compiler supporting C++17
- cpp-httplib v0.18.0
- nlohmann/json v3.11.3
- stb_image v2.34 (vendored at `third_party/stb_image.h` for upload validation)
- libwebp (used to decode and validate WebP uploads)

Choose the installation instructions for your operating system.

**macOS (Homebrew)**

```bash
brew install mysql
brew services start mysql
brew install mysql-connector-c++
brew install webp
```

**Linux (Ubuntu/Debian)**

Install MySQL Server and the required build tools:

```bash
sudo apt update
sudo apt install mysql-server build-essential cmake libwebp-dev
```

Install the appropriate MySQL Connector/C++ development package using the official MySQL installation instructions.

**Windows**

1. Install MySQL Server using the MySQL Installer.
2. Install MySQL Connector/C++ using the official Windows installer.
3. Install a compatible libwebp development package and configure its include and library paths.
4. Install the Visual C++ Redistributable required by your Connector/C++ version.
5. Install Visual Studio with the C++ desktop development workload.

Official downloads and installation instructions:

- [MySQL Server](https://dev.mysql.com/downloads/mysql/)
- [MySQL Connector/C++](https://dev.mysql.com/downloads/connector/cpp/)
- [MySQL Connector/C++ installation guide](https://dev.mysql.com/doc/connector-cpp/latest/)

**Download the header dependencies**

All operating systems should download these dependencies from the project root:

```bash
mkdir -p third_party/nlohmann

curl -L -o third_party/httplib.h https://raw.githubusercontent.com/yhirose/cpp-httplib/v0.18.0/httplib.h

curl -L -o third_party/nlohmann/json.hpp https://github.com/nlohmann/json/releases/download/v3.11.3/json.hpp
```

### 2. Create the database

Make sure MySQL Server is running.

Log in to MySQL as the root user:

```bash
mysql -u root -p
```

On Linux installations that use socket authentication, you may need:

```bash
sudo mysql
```

Create the database:

```sql
CREATE DATABASE xmum_connect
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;
```

Exit MySQL:

```sql
exit;
```

Import the shared schema and demo data from the project root:

```bash
mysql -u root -p < db/schema.sql
```

For Linux installations using socket authentication, you can use:

```bash
sudo mysql < db/schema.sql
```

The schema creates the following tables:

- `users`
- `posts`
- `sessions`

Demo accounts:

| Username | Password |
|---|---|
| `alice` | `password123` |
| `bob` | `password123` |

### 3. Create a local application database account

Log in to MySQL as root again:

```bash
mysql -u root -p
```

Or, on Linux installations using socket authentication:

```bash
sudo mysql
```

Create a dedicated application account. Replace the example password with your own strong password:

```sql
CREATE USER 'xmum_app'@'127.0.0.1'
IDENTIFIED BY 'your_own_strong_password';

GRANT ALL PRIVILEGES ON xmum_connect.*
TO 'xmum_app'@'127.0.0.1';
```

Exit MySQL:

```sql
exit;
```

Each developer should create their own local `xmum_app` account and password.

**Important:** Do not commit database passwords to GitHub. Each developer's local MySQL credentials are private and should not be shared.

### 4. Configure the database password

The backend reads the MySQL password from the `XMUM_DB_PASSWORD` environment variable.

Choose the command for your operating system.

**macOS (zsh)**

```bash
read -s "XMUM_DB_PASSWORD?Enter your MySQL password: "
echo
export XMUM_DB_PASSWORD
```

**Linux (Bash)**

```bash
read -s -p "Enter your MySQL password: " XMUM_DB_PASSWORD
echo
export XMUM_DB_PASSWORD
```

**Windows (PowerShell)**

```powershell
$env:XMUM_DB_PASSWORD = Read-Host "Enter your MySQL password"
```

Enter the password configured for your local `xmum_app` account.

Keep the terminal session open while running the backend. The environment variable must be configured in the same terminal session used to start the application.

Do not commit database passwords to GitHub.

### 5. Build the backend

The following build command is tested on **macOS with Homebrew**.

Run it from the project root:

```bash
g++ -std=c++17 -O2 \
-I./third_party \
-I"$(brew --prefix webp)/include" \
-I"$(brew --prefix mysql-connector-c++)/include" \
server/main.cpp \
-o server/xmum-connect \
-L"$(brew --prefix webp)/lib" \
-lwebp \
-L"$(brew --prefix mysql-connector-c++)/lib" \
-lmysqlcppconnx \
-lpthread \
-Wl,-rpath,"$(brew --prefix mysql-connector-c++)/lib"
```

**Linux and Windows build notes**

The macOS build command uses Homebrew paths and cannot be used directly on Linux or Windows.

- **Linux:** Use a compatible C++17 compiler, configure the MySQL Connector/C++ and libwebp include/library paths, and link against `mysqlcppconnx`, `webp`, and the required system libraries.
- **Windows:** Use a compatible Visual Studio C++ toolchain. Configure the Connector/C++ and libwebp include and library directories, and link `mysqlcppconnx.lib` and libwebp in the project settings. Ensure the required runtime DLLs are available when running the application.

The Linux and Windows build configurations have not yet been verified for this project.

### Run the image decoder tests

On macOS with Homebrew, build and run the in-memory decoder tests with:

```bash
g++ -std=c++17 -I./third_party \
-I"$(brew --prefix webp)/include" \
tests/backend/test_image_validation.cpp \
-o /tmp/xmum-image-validation-test \
-L"$(brew --prefix webp)/lib" -lwebp
/tmp/xmum-image-validation-test
```

### 6. Run the backend

After successfully building the backend, run:

```bash
./server/xmum-connect
```

A successful connection should display:

```text
Connected to MySQL database: xmum_connect
XMUM Connect running at http://localhost:8080
```

Open [http://localhost:8080](http://localhost:8080).

Run the backend from the project root so it can find `public/` and `public/uploads/`.

**Important:** MySQL Connector/C++ uses port `33060` for the X DevAPI connection in this project. This is separate from the usual MySQL client connection port `3306`.

The mock server and the real server both use port `8080`, so run only one at a time.

## Testing

- **Selenium** (`tests/selenium/`): UI tests against [http://localhost:8080](http://localhost:8080). Element IDs to target:

  `#username`, `#password`, `#login-submit`, `#login-error`, `#post-content`, `#post-image`, `#post-submit`, `#post-error`, `#feed`, `#logout-btn`. Each post is an `article.post` with `data-id`.

- **JMeter** (`tests/jmeter/`): load tests for `POST /api/login`, `GET /api/posts` and `POST /api/posts`. Save results (`*.jtl`) to `tests/jmeter/results/`, which Git ignores.

## Team workflow

1. Need a new endpoint or field? Update `docs/api.md` first and agree on it.
2. The frontend adds it to `dev/mock-server.mjs` and `public/js/api.js`.
3. The backend implements it in `server/main.cpp` (plus `db/schema.sql` if needed).
4. Switch from the mock server to the real one; the frontend code should not need changes.

**Database workflow:** Share database schema changes through `db/schema.sql`. Each developer maintains their own local MySQL database and credentials. Do not share database files or passwords through GitHub.