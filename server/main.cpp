// XMUM Connect backend. Implements docs/api.md.
//
//   - MySQL Connector/C++ (mysqlx/xdevapi.h) MySQL database
//   - cpp-httplib  (third_party/httplib.h)          HTTP server
//   - nlohmann/json (third_party/nlohmann/json.hpp) JSON
//   - SQLite3      (sqlite3.h + libsqlite3)         database
//
// Build (macOS with Homebrew MySQL Connector/C++):
//   g++ -std=c++17 -O2 -Ithird_party \
//     -I"$(brew --prefix mysql-connector-c++)/include" \
//     server/main.cpp -o server/xmum-connect \
//     -L"$(brew --prefix mysql-connector-c++)/lib" \
//     -lmysqlcppconnx -lpthread \
//     -Wl,-rpath,"$(brew --prefix mysql-connector-c++)/lib"
// Run from the project root:  ./server/xmum-connect   -> http://localhost:8080

#include <httplib.h>
#include <nlohmann/json.hpp>
#include <mysqlx/xdevapi.h>
#define STB_IMAGE_IMPLEMENTATION
#include "image_validation.h"
#include <cstdlib>
#include <memory>
#include <vector>

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <mutex>
#include <optional>
#include <random>
#include <stdexcept>
#include <string>
#include <cctype>
#include <regex>

using json = nlohmann::json;

static const char* DB_HOST = "127.0.0.1";
static const unsigned int DB_PORT = 33060;
static const char* DB_NAME = "xmum_connect";
static const char* DB_USER = "xmum_app";
static const char* PUBLIC_DIR = "./public";
static const char* UPLOAD_DIR = "./public/uploads";
static const char* AVATAR_UPLOAD_DIR = "./public/uploads/avatars";
static const size_t MAX_IMAGE_BYTES = 2 * 1024 * 1024;
static const size_t MAX_POST_IMAGE_BYTES = MAX_IMAGE_BYTES;
static const int PORT = 8080;

// ===========================================================================
// SHA-256 (self-contained, used for password hashes).
// NOTE: plain SHA-256 is fine for coursework demo data; a real deployment
// should use a salted, slow hash such as bcrypt or argon2.
// ===========================================================================
namespace sha256 {
static const uint32_t K[64] = {
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2};

inline uint32_t rotr(uint32_t x, int n) { return (x >> n) | (x << (32 - n)); }

std::string hex(const std::string& input) {
    uint32_t h[8] = {0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,
                     0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
    std::string msg = input;
    uint64_t bitLen = static_cast<uint64_t>(input.size()) * 8;
    msg += static_cast<char>(0x80);
    while (msg.size() % 64 != 56) msg += '\0';
    for (int i = 7; i >= 0; --i) msg += static_cast<char>((bitLen >> (i * 8)) & 0xff);

    for (size_t chunk = 0; chunk < msg.size(); chunk += 64) {
        uint32_t w[64];
        for (int i = 0; i < 16; ++i) {
            w[i] = (uint32_t(uint8_t(msg[chunk + i * 4])) << 24) |
                   (uint32_t(uint8_t(msg[chunk + i * 4 + 1])) << 16) |
                   (uint32_t(uint8_t(msg[chunk + i * 4 + 2])) << 8) |
                   uint32_t(uint8_t(msg[chunk + i * 4 + 3]));
        }
        for (int i = 16; i < 64; ++i) {
            uint32_t s0 = rotr(w[i-15], 7) ^ rotr(w[i-15], 18) ^ (w[i-15] >> 3);
            uint32_t s1 = rotr(w[i-2], 17) ^ rotr(w[i-2], 19) ^ (w[i-2] >> 10);
            w[i] = w[i-16] + s0 + w[i-7] + s1;
        }
        uint32_t a=h[0], b=h[1], c=h[2], d=h[3], e=h[4], f=h[5], g=h[6], hh=h[7];
        for (int i = 0; i < 64; ++i) {
            uint32_t S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            uint32_t ch = (e & f) ^ (~e & g);
            uint32_t t1 = hh + S1 + ch + K[i] + w[i];
            uint32_t S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
            uint32_t t2 = S0 + maj;
            hh = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
        }
        h[0]+=a; h[1]+=b; h[2]+=c; h[3]+=d; h[4]+=e; h[5]+=f; h[6]+=g; h[7]+=hh;
    }
    char out[65];
    for (int i = 0; i < 8; ++i) std::snprintf(out + i * 8, 9, "%08x", h[i]);
    return std::string(out, 64);
}
}  // namespace sha256

// ===========================================================================
// Database helpers
// ===========================================================================

static std::unique_ptr<mysqlx::Session> db = nullptr;

static std::mutex dbMutex;

// Wrapper for executing parameterised MySQL SQL statements.
struct Stmt {
    std::string sql;
    std::vector<mysqlx::Value> params;
    mysqlx::SqlResult result;
    mysqlx::Row row;
    bool executed = false;

    Stmt(const char* query) : sql(query) {}

    Stmt& bind(int, const std::string& value) {
        params.emplace_back(value);
        return *this;
    }

    Stmt& bind(int, long long value) {
        params.emplace_back(static_cast<int64_t>(value));
        return *this;
    }

    Stmt& bindNull(int) {
        params.emplace_back(nullptr);
        return *this;
    }

    bool step() {
        if (!executed) {
            auto statement = db->sql(sql);

            switch (params.size()) {
                case 0:
                    result = statement.execute();
                    break;
                case 1:
                    result = statement.bind(params[0]).execute();
                    break;
                case 2:
                    result = statement.bind(
                        params[0], params[1]
                    ).execute();
                    break;
                case 3:
                    result = statement.bind(
                        params[0], params[1], params[2]
                    ).execute();
                    break;
                case 4:
                    result = statement.bind(
                        params[0], params[1], params[2], params[3]
                    ).execute();
                    break;
                case 5:
                    result = statement.bind(
                        params[0], params[1], params[2], params[3],
                        params[4]
                    ).execute();
                    break;
                case 6:
                    result = statement.bind(
                        params[0], params[1], params[2], params[3],
                        params[4], params[5]
                    ).execute();
                    break;
                case 7:
                    result = statement.bind(
                        params[0], params[1], params[2], params[3],
                        params[4], params[5], params[6]
                    ).execute();
                    break;
                default:
                    throw std::runtime_error(
                        "Unsupported number of SQL parameters"
                    );
            }

            executed = true;
        }

        if (!result.hasData()) return false;

        row = result.fetchOne();
        return static_cast<bool>(row);
    }

    long long colInt(int i) {
        return row[i].get<int64_t>();
    }

    std::string colText(int i) {
        return row[i].get<std::string>();
    }

    json colJsonArray(int i) {
        if (row[i].isNull()) {
            return json::array();
        }

        json value = json::parse(
            row[i].get<std::string>(),
            nullptr,
            false
        );

        if (value.is_discarded() || !value.is_array()) {
            return json::array();
        }

        return value;
    }

    bool colNull(int i) {
        return row[i].isNull();
    }

    uint64_t lastInsertId() {
        return result.getAutoIncrementValue();
    }
};


struct User {
    long long id;
    std::string username;
    std::string displayName;
    std::string email;
    std::optional<std::string> avatarUrl;
    std::optional<std::string> bio;
    std::optional<std::string> hobbies;
    std::optional<std::string> faculty;
    std::optional<std::string> major;
    std::optional<int> studyYear;
    json clubs = json::array();
};

json userJson(const User& u) {
    return {
        {"id", u.id},
        {"username", u.username},
        {"display_name", u.displayName},
        {"email", u.email},
        {"avatar_url", u.avatarUrl ? json(*u.avatarUrl) : json(nullptr)},
        {"bio", u.bio ? json(*u.bio) : json(nullptr)},
        {"hobbies", u.hobbies ? json(*u.hobbies) : json(nullptr)},
        {"faculty", u.faculty ? json(*u.faculty) : json(nullptr)},
        {"major", u.major ? json(*u.major) : json(nullptr)},
        {"study_year", u.studyYear ? json(*u.studyYear) : json(nullptr)},
        {"clubs", u.clubs}
    };
}

// Columns: p.id, p.content, p.image_url, created_at(ISO), u.id, u.username, u.display_name, u.avatar_url
static const char* POST_SELECT =
    "SELECT p.id, p.content, p.image_url, "
    "DATE_FORMAT(p.created_at, '%Y-%m-%dT%H:%i:%sZ'), "
    "u.id, u.username, u.display_name, u.avatar_url "
    "FROM posts p JOIN users u ON u.id = p.user_id ";

json postJson(Stmt& st) {
    return {
        {"id", st.colInt(0)},
        {"content", st.colText(1)},
        {"image_url", st.colNull(2) ? json(nullptr) : json(st.colText(2))},
        {"created_at", st.colText(3)},
        {"author", {
            {"id", st.colInt(4)},
            {"username", st.colText(5)},
            {"display_name", st.colText(6)},
            {"avatar_url", st.colNull(7) ? json(nullptr) : json(st.colText(7))}
        }}
    };
}


// ===========================================================================
// HTTP helpers
// ===========================================================================
void sendJson(httplib::Response& res, int status, const json& body) {
    res.status = status;
    res.set_content(body.dump(), "application/json");
}
void sendError(httplib::Response& res, int status, const std::string& msg) {
    sendJson(res, status, {{"error", msg}});
}

std::string bearerToken(const httplib::Request& req) {
    const std::string h = req.get_header_value("Authorization");
    const std::string prefix = "Bearer ";
    return h.rfind(prefix, 0) == 0 ? h.substr(prefix.size()) : "";
}

// Caller must hold dbMutex.
std::optional<User> currentUser(const httplib::Request& req) {
    std::string token = bearerToken(req);
    if (token.empty()) return std::nullopt;
    Stmt st("SELECT u.id, u.username, u.display_name, u.email, "
        "u.avatar_url, u.bio, u.hobbies, u.faculty, u.major, u.study_year, "
        "CAST(u.clubs AS CHAR) AS clubs "
        "FROM sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.token = ? AND s.expires_at > UTC_TIMESTAMP()");
    st.bind(1, token);
    if (!st.step()) return std::nullopt;
    return User{
        st.colInt(0),
        st.colText(1),
        st.colText(2),
        st.colText(3),
        st.colNull(4) ? std::nullopt : std::optional<std::string>(st.colText(4)),
        st.colNull(5) ? std::nullopt : std::optional<std::string>(st.colText(5)),
        st.colNull(6) ? std::nullopt : std::optional<std::string>(st.colText(6)),
        st.colNull(7) ? std::nullopt : std::optional<std::string>(st.colText(7)),
        st.colNull(8) ? std::nullopt : std::optional<std::string>(st.colText(8)),
        st.colNull(9) ? std::nullopt : std::optional<int>(st.colInt(9)),
        st.colJsonArray(10)
    };
}

std::string randomHex(size_t bytes) {
    static thread_local std::random_device rd;
    std::string out;
    char buf[3];
    for (size_t i = 0; i < bytes; ++i) {
        std::snprintf(buf, sizeof buf, "%02x", static_cast<unsigned>(rd() & 0xff));
        out += buf;
    }
    return out;
}

// ===========================================================================
// Registration validation
// ===========================================================================

bool validUsername(const std::string& username) {
    static const std::regex pattern(R"(^[A-Za-z0-9]{3,30}$)");
    return std::regex_match(username, pattern);
}

std::string toLowerCase(const std::string& value) {
    std::string result = value;

    std::transform(result.begin(), result.end(), result.begin(),
        [](unsigned char c) {
            return static_cast<char>(std::tolower(c));
        });

    return result;
}

bool validDisplayName(const std::string& name) {
    return !name.empty() && name.length() <= 100;
}


bool validEmail(const std::string& email) {
    static const std::regex pattern(
        R"(^[A-Za-z]{3}[0-9]{7}@xmu\.edu\.my$)",
        std::regex::icase
    );

    return std::regex_match(email, pattern);
}


bool validPassword(const std::string& password) {
    if (password.length() < 8) return false;

    bool hasNumber = false;
    bool hasSpecial = false;

    for (unsigned char c : password) {
        if (std::isdigit(c)) {
            hasNumber = true;
        }

        if (!std::isalnum(c) && !std::isspace(c)) {
            hasSpecial = true;
        }
    }

    return hasNumber && hasSpecial;
}

// ===========================================================================
// Route handlers
// ===========================================================================
void handleRegister(const httplib::Request& req, httplib::Response& res) {

    json body = json::parse(req.body, nullptr, false);

    if (body.is_discarded() ||
        !body.is_object() ||
        !body.contains("username") ||
        !body.contains("display_name") ||
        !body.contains("email") ||
        !body.contains("password") ||
        !body.contains("confirm_password") ||
        !body["username"].is_string() ||
        !body["display_name"].is_string() ||
        !body["email"].is_string() ||
        !body["password"].is_string() ||
        !body["confirm_password"].is_string()) {

        return sendError(res, 400, "All registration fields are required");
    }

    std::string username = body["username"].get<std::string>();
    std::string displayName = body["display_name"].get<std::string>();
    std::string email = body["email"].get<std::string>();
    std::string password = body["password"].get<std::string>();
    std::string confirmPassword = body["confirm_password"].get<std::string>();


    if (!validUsername(username))
        return sendError(res, 400,
            "Username must be 3-30 characters and contain only letters and numbers");

    if (!validDisplayName(displayName))
        return sendError(res, 400, "Display name is required and must not exceed 100 characters");

    if (!validEmail(email))
        return sendError(res, 400, "Please enter a valid email address");

    if (!validPassword(password))
        return sendError(res, 400, "Password must contain at least 8 characters, 1 number and 1 special character");

    if (password != confirmPassword)
        return sendError(res, 400, "Passwords do not match");

    std::lock_guard<std::mutex> lock(dbMutex);

    // Check whether the username or email already exists.
    Stmt check(
        "SELECT username, email FROM users "
        "WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)"
    );

    check.bind(1, username).bind(2, email);

    if (check.step()) {
        if (toLowerCase(check.colText(0)) == toLowerCase(username))
            return sendError(res, 409, "Username is already taken");

        if (check.colText(1) == email)
            return sendError(res, 409, "Email is already registered");

        return sendError(res, 409, "Username or email is already registered");
    }

    // Hash the password before storing it.
    std::string passwordHash = sha256::hex(password);

    // Insert the new account into MySQL.
    Stmt ins(
        "INSERT INTO users "
        "(username, display_name, email, password_hash) "
        "VALUES (?, ?, ?, ?)"
    );

    ins.bind(1, username)
       .bind(2, displayName)
       .bind(3, email)
       .bind(4, passwordHash)
       .step();

    User user{
        static_cast<long long>(ins.lastInsertId()),
        username,
        displayName,
        email,
        std::nullopt,
        std::nullopt,
        std::nullopt,
        std::nullopt,
        std::nullopt,
        std::nullopt
    };

    sendJson(res, 201, {
        {"message", "Registration successful"},
        {"user", userJson(user)}
    });
}

void handleLogin(const httplib::Request& req, httplib::Response& res) {
    json body = json::parse(req.body, nullptr, false);
    if (body.is_discarded() || !body.contains("username") || !body.contains("password") ||
        !body["username"].is_string() || !body["password"].is_string())
        return sendError(res, 400, "Username and password are required");

    std::lock_guard<std::mutex> lock(dbMutex);
    Stmt st(
        "SELECT id, username, display_name, password_hash, email, "
        "avatar_url, bio, hobbies, faculty, major, study_year, "
        "CAST(clubs AS CHAR) AS clubs  "
        "FROM users WHERE username = ?"
    );
    st.bind(1, body["username"].get<std::string>());
    if (!st.step() || st.colText(3) != sha256::hex(body["password"].get<std::string>()))
        return sendError(res, 401, "Wrong username or password");

    User user{
        st.colInt(0),
        st.colText(1),
        st.colText(2),
        st.colText(4),
        st.colNull(5) ? std::nullopt : std::optional<std::string>(st.colText(5)),
        st.colNull(6) ? std::nullopt : std::optional<std::string>(st.colText(6)),
        st.colNull(7) ? std::nullopt : std::optional<std::string>(st.colText(7)),
        st.colNull(8) ? std::nullopt : std::optional<std::string>(st.colText(8)),
        st.colNull(9) ? std::nullopt : std::optional<std::string>(st.colText(9)),
        st.colNull(10) ? std::nullopt : std::optional<int>(st.colInt(10)),
        st.colJsonArray(11)
    };
    std::string token = randomHex(16);
        Stmt ins("INSERT INTO sessions (token, user_id, expires_at) "
                 "VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY))");    ins.bind(1, token).bind(2, user.id).step();

    sendJson(res, 200, {{"token", token}, {"user", userJson(user)}});
}

void handleLogout(const httplib::Request& req, httplib::Response& res) {
    std::lock_guard<std::mutex> lock(dbMutex);
    Stmt st("DELETE FROM sessions WHERE token = ?");
    st.bind(1, bearerToken(req)).step();
    res.status = 204;
}

void handleMe(const httplib::Request& req, httplib::Response& res) {
    std::lock_guard<std::mutex> lock(dbMutex);
    auto user = currentUser(req);
    if (!user) return sendError(res, 401, "Not logged in");
    sendJson(res, 200, userJson(*user));
}


void handleUpdateProfile(const httplib::Request& req, httplib::Response& res) {

    json body = json::parse(req.body, nullptr, false);

    if (body.is_discarded() || !body.is_object())
        return sendError(res, 400, "Invalid JSON");

    if (!body.contains("bio") || !body.contains("hobbies") ||
        !body["bio"].is_string() || !body["hobbies"].is_string())
        return sendError(res, 400, "Bio and hobbies must be strings");

    std::string bio = body["bio"].get<std::string>();
    std::string hobbies = body["hobbies"].get<std::string>();

    auto countCharacters = [](const std::string& value) {
        size_t count = 0;
        for (unsigned char c : value) {
            if ((c & 0xC0) != 0x80) ++count;
        }
        return count;
    };

    if (countCharacters(bio) > 500 || countCharacters(hobbies) > 500)
        return sendError(res, 400, "Bio and hobbies must not exceed 500 characters");

    // Validate optional faculty.
    if (body.contains("faculty") &&
        !body["faculty"].is_null() &&
        !body["faculty"].is_string())
        return sendError(res, 400, "Faculty must be a string or null");

    // Validate optional major.
    if (body.contains("major") &&
        !body["major"].is_null() &&
        !body["major"].is_string())
        return sendError(res, 400, "Major must be a string or null");

    if (body.contains("faculty") && body["faculty"].is_string() &&
        countCharacters(body["faculty"].get<std::string>()) > 100)
        return sendError(res, 400, "Faculty must not exceed 100 characters");

    if (body.contains("major") && body["major"].is_string() &&
        countCharacters(body["major"].get<std::string>()) > 100)
        return sendError(res, 400, "Major must not exceed 100 characters");

    // Validate optional year of study.
    if (body.contains("study_year") &&
        !body["study_year"].is_null() &&
        !body["study_year"].is_number_integer())
        return sendError(res, 400, "Study year must be an integer or null");

    if (body.contains("study_year") &&
        body["study_year"].is_number_integer()) {
        long long year = body["study_year"].get<long long>();

        if (year < 0 || year > 255)
            return sendError(res, 400, "Study year is outside the supported range");
    }

    // Validate optional club affiliations.
    json requestedClubs = json::array();

    if (body.contains("clubs")) {
        if (!body["clubs"].is_array()) {
            return sendError(res, 400, "Clubs must be an array of strings");
        }

        for (const auto& club : body["clubs"]) {
            if (!club.is_string()) {
                return sendError(res, 400, "Each club must be a string");
            }

            std::string name = club.get<std::string>();

            // Remove whitespace from the beginning and end.
            size_t start = name.find_first_not_of(" \t\n\r");
            size_t end = name.find_last_not_of(" \t\n\r");

            if (start == std::string::npos) {
                return sendError(res, 400, "Club name cannot be empty");
            }

            name = name.substr(start, end - start + 1);
            requestedClubs.push_back(name);

            if (countCharacters(name) > 100) {
                return sendError(res, 400, "Club name must not exceed 100 characters");
            }
        }
    }

    std::lock_guard<std::mutex> lock(dbMutex);

    auto user = currentUser(req);
    if (!user) return sendError(res, 401, "Not logged in");

    // Preserve existing values when academic fields are omitted.
    std::optional<std::string> faculty = user->faculty;
    std::optional<std::string> major = user->major;
    std::optional<int> studyYear = user->studyYear;
    json clubs = user->clubs;

    if (body.contains("faculty")) {
        if (body["faculty"].is_null() ||
            (body["faculty"].is_string() && body["faculty"].get<std::string>().empty())) {
            faculty = std::nullopt;
        } else {
            faculty = body["faculty"].get<std::string>();
        }
    }

    if (body.contains("major")) {
        if (body["major"].is_null() ||
            (body["major"].is_string() && body["major"].get<std::string>().empty())) {
            major = std::nullopt;
        } else {
            major = body["major"].get<std::string>();
        }
    }

    if (body.contains("study_year")) {
        if (body["study_year"].is_null()) {
            studyYear = std::nullopt;
        } else {
            studyYear = body["study_year"].get<int>();
        }
    }

    if (body.contains("clubs")) {
        clubs = requestedClubs;
    }

    Stmt st(
        "UPDATE users SET bio = ?, hobbies = ?, faculty = ?, "
        "major = ?, study_year = ?, clubs = CAST(? AS JSON) "
        "WHERE id = ?"
    );

    st.bind(1, bio)
      .bind(2, hobbies);

    if (faculty) st.bind(3, *faculty);
    else st.bindNull(3);

    if (major) st.bind(4, *major);
    else st.bindNull(4);

    if (studyYear) st.bind(5, *studyYear);
    else st.bindNull(5);

    st.bind(6, clubs.dump())
    .bind(7, user->id)
    .step();

    Stmt updated(
        "SELECT id, username, display_name, email, avatar_url, bio, "
        "hobbies, faculty, major, study_year, CAST(clubs AS CHAR) AS clubs "
        "FROM users WHERE id = ?"
    );

    updated.bind(1, user->id);
    updated.step();

    User updatedUser{
        updated.colInt(0),
        updated.colText(1),
        updated.colText(2),
        updated.colText(3),
        updated.colNull(4) ? std::nullopt : std::optional<std::string>(updated.colText(4)),
        updated.colNull(5) ? std::nullopt : std::optional<std::string>(updated.colText(5)),
        updated.colNull(6) ? std::nullopt : std::optional<std::string>(updated.colText(6)),
        updated.colNull(7) ? std::nullopt : std::optional<std::string>(updated.colText(7)),
        updated.colNull(8) ? std::nullopt : std::optional<std::string>(updated.colText(8)),
        updated.colNull(9) ? std::nullopt : std::optional<int>(updated.colInt(9)),
        updated.colJsonArray(10)
    };

    sendJson(res, 200, userJson(updatedUser));
}

void handleUploadAvatar(const httplib::Request& req, httplib::Response& res) {
    if (!req.is_multipart_form_data())
        return sendError(res, 400, "Expected multipart/form-data");

    if (!req.has_file("image"))
        return sendError(res, 400, "Avatar image is required");

    const auto& img = req.get_file_value("image");

    if (img.filename.empty() || img.content.empty())
        return sendError(res, 400, "Avatar image is empty");

    std::string ext;

    if (img.content_type == "image/jpeg") ext = ".jpg";
    else if (img.content_type == "image/png") ext = ".png";
    else if (img.content_type == "image/webp") ext = ".webp";
    else if (img.content_type == "image/gif") ext = ".gif";
    else return sendError(res, 400, "Avatar must be JPEG, PNG, WebP or GIF");

    if (img.content.size() > MAX_IMAGE_BYTES)
        return sendError(res, 413, "Avatar must be 2 MB or smaller");

    if (!image_validation::matchesContentType(img.content, img.content_type))
        return sendError(
            res, 400, "Avatar content is not a valid JPEG, PNG, WebP or GIF"
        );

    std::lock_guard<std::mutex> lock(dbMutex);

    auto user = currentUser(req);
    if (!user) return sendError(res, 401, "Not logged in");

    auto now = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::system_clock::now().time_since_epoch()).count();

    std::string name = std::to_string(now) + "-" + randomHex(4) + ext;
    std::string imageUrl = "/uploads/avatars/" + name;

    std::ofstream out(
        std::string(AVATAR_UPLOAD_DIR) + "/" + name,
        std::ios::binary
    );

    if (!out)
        return sendError(res, 500, "Could not save avatar");

    out.write(img.content.data(),
              static_cast<std::streamsize>(img.content.size()));

    if (!out)
        return sendError(res, 500, "Could not write avatar");

    out.close();

    Stmt st("UPDATE users SET avatar_url = ? WHERE id = ?");
    st.bind(1, imageUrl)
      .bind(2, user->id)
      .step();
    Stmt updated(
        "SELECT id, username, display_name, email, avatar_url, bio, "
        "hobbies, faculty, major, study_year, CAST(clubs AS CHAR) AS clubs "
        "FROM users WHERE id = ?"
    );
    updated.bind(1, user->id);
    updated.step();

    User updatedUser{
        updated.colInt(0),
        updated.colText(1),
        updated.colText(2),
        updated.colText(3),
        updated.colNull(4) ? std::nullopt : std::optional<std::string>(updated.colText(4)),
        updated.colNull(5) ? std::nullopt : std::optional<std::string>(updated.colText(5)),
        updated.colNull(6) ? std::nullopt : std::optional<std::string>(updated.colText(6)),
        updated.colNull(7) ? std::nullopt : std::optional<std::string>(updated.colText(7)),
        updated.colNull(8) ? std::nullopt : std::optional<std::string>(updated.colText(8)),
        updated.colNull(9) ? std::nullopt : std::optional<int>(updated.colInt(9)),
        updated.colJsonArray(10)
    };

    sendJson(res, 200, userJson(updatedUser));
}

void handleListPosts(const httplib::Request& req, httplib::Response& res) {
    long long limit = 20;
    if (req.has_param("limit")) {
        try { limit = std::stoll(req.get_param_value("limit")); } catch (...) {}
    }
    limit = std::max(1LL, std::min(limit, 100LL));

    long long before = 0;
    if (req.has_param("before")) {
        try { before = std::stoll(req.get_param_value("before")); } catch (...) {}
    }

    std::lock_guard<std::mutex> lock(dbMutex);
    std::string sql = std::string(POST_SELECT) +
                      (before > 0 ? "WHERE p.id < ? " : "") + "ORDER BY p.id DESC LIMIT ?";
    Stmt st(sql.c_str());
    int i = 1;
    if (before > 0) st.bind(i++, before);
    st.bind(i, limit);

    json posts = json::array();
    while (st.step()) posts.push_back(postJson(st));
    sendJson(res, 200, {{"posts", posts}});
}

void handleCreatePost(const httplib::Request& req, httplib::Response& res) {
    if (!req.is_multipart_form_data()) return sendError(res, 400, "Expected multipart/form-data");

    std::string content = req.has_file("content") ? req.get_file_value("content").content : "";
    // trim whitespace
    auto first = content.find_first_not_of(" \t\r\n");
    auto last = content.find_last_not_of(" \t\r\n");
    content = first == std::string::npos ? "" : content.substr(first, last - first + 1);
    // Count UTF-8 characters, not bytes
    size_t chars = 0;
    for (unsigned char c : content) if ((c & 0xC0) != 0x80) ++chars;
    if (chars < 1 || chars > 500) return sendError(res, 400, "Post must be 1-500 characters");

    std::string imageUrl;
    if (req.has_file("image") && !req.get_file_value("image").filename.empty()) {
        const auto& img = req.get_file_value("image");
        std::string ext;
        if (img.content_type == "image/jpeg") ext = ".jpg";
        else if (img.content_type == "image/png") ext = ".png";
        else if (img.content_type == "image/webp") ext = ".webp";
        else if (img.content_type == "image/gif") ext = ".gif";
        else return sendError(res, 400, "Image must be JPEG, PNG, WebP or GIF");
        if (img.content.size() > MAX_POST_IMAGE_BYTES)
            return sendError(res, 400, "Image must be 2 MB or smaller");
        if (img.content.empty())
            return sendError(res, 400, "Image content is empty");
        if (!image_validation::matchesContentType(img.content, img.content_type))
            return sendError(
                res, 400, "Image content is not a valid JPEG, PNG, WebP or GIF"
            );

        auto now = std::chrono::duration_cast<std::chrono::milliseconds>(
                       std::chrono::system_clock::now().time_since_epoch()).count();
        std::string name = std::to_string(now) + "-" + randomHex(4) + ext;
        std::ofstream out(std::string(UPLOAD_DIR) + "/" + name, std::ios::binary);
        if (!out) return sendError(res, 500, "Could not save image");
        out.write(img.content.data(), static_cast<std::streamsize>(img.content.size()));
        imageUrl = "/uploads/" + name;
    }

    std::lock_guard<std::mutex> lock(dbMutex);
    auto user = currentUser(req);
    if (!user) return sendError(res, 401, "Not logged in");

    Stmt ins("INSERT INTO posts (user_id, content, image_url) VALUES (?, ?, ?)");
    ins.bind(1, user->id).bind(2, content);
    if (imageUrl.empty()) ins.bindNull(3); else ins.bind(3, imageUrl);
    ins.step();

    std::string sql = std::string(POST_SELECT) + "WHERE p.id = ?";
    Stmt st(sql.c_str());
    st.bind(1, static_cast<long long>(ins.lastInsertId()));    st.step();
    sendJson(res, 201, postJson(st));
}

void handleUpdatePost(const httplib::Request& req, httplib::Response& res) {
    long long id = std::stoll(req.matches[1]);

    json body = json::parse(req.body, nullptr, false);
    if (body.is_discarded() || !body.is_object())
        return sendError(res, 400, "Invalid JSON");
    if (!body.contains("content") || !body["content"].is_string())
        return sendError(res, 400, "Post content is required");

    std::string content = body["content"].get<std::string>();
    auto first = content.find_first_not_of(" \t\r\n");
    auto last = content.find_last_not_of(" \t\r\n");
    content = first == std::string::npos ? "" : content.substr(first, last - first + 1);

    size_t chars = 0;
    for (unsigned char c : content) if ((c & 0xC0) != 0x80) ++chars;
    if (chars < 1 || chars > 500)
        return sendError(res, 400, "Post must be 1-500 characters");

    std::lock_guard<std::mutex> lock(dbMutex);
    auto user = currentUser(req);
    if (!user) return sendError(res, 401, "Not logged in");

    Stmt existing("SELECT user_id FROM posts WHERE id = ?");
    existing.bind(1, id);
    if (!existing.step()) return sendError(res, 404, "Post not found");
    if (existing.colInt(0) != user->id)
        return sendError(res, 403, "You can only edit your own posts");

    Stmt update("UPDATE posts SET content = ? WHERE id = ?");
    update.bind(1, content)
          .bind(2, id)
          .step();

    std::string sql = std::string(POST_SELECT) + "WHERE p.id = ?";
    Stmt updated(sql.c_str());
    updated.bind(1, id);
    if (!updated.step())
        return sendError(res, 500, "Could not retrieve the updated post");
    sendJson(res, 200, postJson(updated));
}

json commentJson(Stmt& st) {
    return {
        {"id", st.colInt(0)},
        {"post_id", st.colInt(1)},
        {"author", {
            {"id", st.colInt(2)},
            {"username", st.colText(3)},
            {"display_name", st.colText(4)},
            {"avatar_url", st.colNull(5) ? json(nullptr) : json(st.colText(5))}
        }},
        {"content", st.colText(6)},
        {"created_at", st.colText(7)}
    };
}

void handleListComments(const httplib::Request& req, httplib::Response& res) {
    long long postId = std::stoll(req.matches[1]);
    std::lock_guard<std::mutex> lock(dbMutex);

    Stmt post("SELECT id FROM posts WHERE id = ?");
    post.bind(1, postId);
    if (!post.step()) return sendError(res, 404, "Post not found");

    Stmt st(
        "SELECT c.id, c.post_id, u.id, u.username, u.display_name, "
        "u.avatar_url, c.content, "
        "DATE_FORMAT(c.created_at, '%Y-%m-%dT%H:%i:%sZ') "
        "FROM comments c JOIN users u ON u.id = c.author_id "
        "WHERE c.post_id = ? ORDER BY c.id ASC"
    );
    st.bind(1, postId);

    json comments = json::array();
    while (st.step()) comments.push_back(commentJson(st));
    sendJson(res, 200, {{"comments", comments}});
}

void handleCreateComment(const httplib::Request& req, httplib::Response& res) {
    long long postId = std::stoll(req.matches[1]);
    std::lock_guard<std::mutex> lock(dbMutex);

    auto user = currentUser(req);
    if (!user) return sendError(res, 401, "Not logged in");

    Stmt post("SELECT id FROM posts WHERE id = ?");
    post.bind(1, postId);
    if (!post.step()) return sendError(res, 404, "Post not found");

    json body = json::parse(req.body, nullptr, false);
    if (body.is_discarded() ||
        !body.is_object() ||
        !body.contains("content") ||
        !body["content"].is_string())
        return sendError(res, 400, "Comment must be 1-500 characters");

    std::string content = body["content"].get<std::string>();
    auto first = content.find_first_not_of(" \t\r\n");
    auto last = content.find_last_not_of(" \t\r\n");
    content = first == std::string::npos
        ? ""
        : content.substr(first, last - first + 1);

    size_t chars = 0;
    for (unsigned char c : content) {
        if ((c & 0xC0) != 0x80) ++chars;
    }
    if (chars < 1 || chars > 500)
        return sendError(res, 400, "Comment must be 1-500 characters");

    Stmt ins(
        "INSERT INTO comments (post_id, author_id, content) "
        "VALUES (?, ?, ?)"
    );
    ins.bind(1, postId)
       .bind(2, user->id)
       .bind(3, content)
       .step();

    Stmt created(
        "SELECT c.id, c.post_id, u.id, u.username, u.display_name, "
        "u.avatar_url, c.content, "
        "DATE_FORMAT(c.created_at, '%Y-%m-%dT%H:%i:%sZ') "
        "FROM comments c JOIN users u ON u.id = c.author_id "
        "WHERE c.id = ?"
    );
    created.bind(1, static_cast<long long>(ins.lastInsertId()));
    if (!created.step())
        return sendError(res, 500, "Could not retrieve the new comment");
    sendJson(res, 201, commentJson(created));
}

void handleDeleteComment(const httplib::Request& req, httplib::Response& res) {
    long long id = std::stoll(req.matches[1]);
    std::lock_guard<std::mutex> lock(dbMutex);

    auto user = currentUser(req);
    if (!user) return sendError(res, 401, "Not logged in");

    Stmt existing("SELECT author_id FROM comments WHERE id = ?");
    existing.bind(1, id);
    if (!existing.step()) return sendError(res, 404, "Comment not found");
    if (existing.colInt(0) != user->id)
        return sendError(res, 403, "You can only delete your own comments");

    Stmt del("DELETE FROM comments WHERE id = ?");
    del.bind(1, id).step();
    res.status = 204;
}

void handleListConfessions(const httplib::Request& req, httplib::Response& res) {
    long long limit = 20;

    if (req.has_param("limit")) {
        try {
            limit = std::stoll(req.get_param_value("limit"));
        } catch (...) {}
    }

    limit = std::max(1LL, std::min(limit, 100LL));

    long long before = 0;

    if (req.has_param("before")) {
        try {
            before = std::stoll(req.get_param_value("before"));
        } catch (...) {}
    }

    std::lock_guard<std::mutex> lock(dbMutex);

    // Identify the viewer, if logged in.
    // Guests can still view confessions.
    auto viewer = currentUser(req);

    std::string sql =
        "SELECT c.id, c.content, "
        "DATE_FORMAT(c.created_at, '%Y-%m-%dT%H:%i:%sZ'), "
        "c.user_id "
        "FROM confessions c " +
        std::string(before > 0 ? "WHERE c.id < ? " : "") +
        "ORDER BY c.id DESC LIMIT ?";

    Stmt st(sql.c_str());

    int i = 1;
    if (before > 0) st.bind(i++, before);
    st.bind(i, limit);

    json confessions = json::array();

    while (st.step()) {
        long long authorId = st.colInt(3);

        confessions.push_back({
            {"id", st.colInt(0)},
            {"content", st.colText(1)},
            {"created_at", st.colText(2)},
            {"mine", viewer && viewer->id == authorId}
        });
    }

    sendJson(res, 200, {{"confessions", confessions}});
}

void handleCreateConfession(const httplib::Request& req, httplib::Response& res) {
    json body = json::parse(req.body, nullptr, false);

    if (body.is_discarded() ||
        !body.is_object() ||
        !body.contains("content") ||
        !body["content"].is_string()) {
        return sendError(res, 400, "Confession content is required");
    }

    std::string content = body["content"].get<std::string>();

    // Remove leading and trailing whitespace.
    auto first = content.find_first_not_of(" \t\r\n");
    auto last = content.find_last_not_of(" \t\r\n");

    content = first == std::string::npos
        ? ""
        : content.substr(first, last - first + 1);

    // Count UTF-8 characters instead of bytes.
    size_t chars = 0;

    for (unsigned char c : content) {
        if ((c & 0xC0) != 0x80) ++chars;
    }

    if (chars < 1 || chars > 500) {
        return sendError(res, 400, "Confession must be 1-500 characters");
    }

    std::lock_guard<std::mutex> lock(dbMutex);

    auto user = currentUser(req);

    if (!user) {
        return sendError(res, 401, "Not logged in");
    }

    Stmt ins(
        "INSERT INTO confessions (user_id, content) "
        "VALUES (?, ?)"
    );

    ins.bind(1, user->id)
       .bind(2, content)
       .step();

    long long confessionId =
        static_cast<long long>(ins.lastInsertId());

    Stmt st(
        "SELECT id, content, "
        "DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') "
        "FROM confessions WHERE id = ?"
    );

    st.bind(1, confessionId);

    if (!st.step()) {
        return sendError(res, 500, "Could not retrieve the new confession");
    }

    sendJson(res, 201, {
        {"id", st.colInt(0)},
        {"content", st.colText(1)},
        {"created_at", st.colText(2)},
        {"mine", true}
    });
}

void handleDeletePost(const httplib::Request& req, httplib::Response& res) {
    long long id = std::stoll(req.matches[1]);
    std::lock_guard<std::mutex> lock(dbMutex);
    auto user = currentUser(req);
    if (!user) return sendError(res, 401, "Not logged in");

    Stmt st("SELECT user_id FROM posts WHERE id = ?");
    st.bind(1, id);
    if (!st.step()) return sendError(res, 404, "Post not found");
    if (st.colInt(0) != user->id) return sendError(res, 403, "You can only delete your own posts");

    Stmt del("DELETE FROM posts WHERE id = ?");
    del.bind(1, id).step();
    res.status = 204;
}

// ===========================================================================
// main
// ===========================================================================
int main() {
    const char* dbPassword = std::getenv("XMUM_DB_PASSWORD");

    if (dbPassword == nullptr || *dbPassword == '\0') {
        std::cerr << "XMUM_DB_PASSWORD environment variable is not set.\n";
        return 1;
    }

    try {
        db = std::make_unique<mysqlx::Session>(
            DB_HOST,
            DB_PORT,
            DB_USER,
            dbPassword,
            DB_NAME
        );

        db->sql("SELECT 1").execute();

        std::cout << "Connected to MySQL database: " << DB_NAME << "\n";
    }
    catch (const std::exception& e) {
        std::cerr << "Cannot connect to MySQL: " << e.what() << "\n";
        return 1;
    }

    httplib::Server svr;
    svr.set_payload_max_length(MAX_IMAGE_BYTES + 64 * 1024);

    svr.Post("/api/register", handleRegister);
    svr.Post("/api/login", handleLogin);
    svr.Post("/api/logout", handleLogout);
    svr.Get("/api/me", handleMe);
    svr.Put("/api/profile", handleUpdateProfile);
    svr.Post("/api/profile/avatar", handleUploadAvatar);
    svr.Get("/api/posts", handleListPosts);
    svr.Post("/api/posts", handleCreatePost);
    svr.Put(R"(/api/posts/(\d+))", handleUpdatePost);
    svr.Delete(R"(/api/posts/(\d+))", handleDeletePost);
    svr.Get(R"(/api/posts/(\d+)/comments)", handleListComments);
    svr.Post(R"(/api/posts/(\d+)/comments)", handleCreateComment);
    svr.Delete(R"(/api/comments/(\d+))", handleDeleteComment);
    svr.Get("/api/confessions", handleListConfessions);
    svr.Post("/api/confessions", handleCreateConfession);

    // Unknown /api routes -> JSON 404 (static files handle the rest)
    svr.set_error_handler([](const httplib::Request& req, httplib::Response& res) {
        if (req.path.rfind("/api/", 0) == 0 && res.body.empty())
            sendError(res, res.status, res.status == 404 ? "Not found" : "Request failed");
    });
    // Any uncaught exception (e.g. DB error) -> JSON 500
    svr.set_exception_handler([](const httplib::Request&, httplib::Response& res, std::exception_ptr ep) {
        try { std::rethrow_exception(ep); }
        catch (const std::exception& e) { std::cerr << "Error: " << e.what() << "\n"; }
        catch (...) {}
        sendError(res, 500, "Server error");
    });
    svr.set_logger([](const httplib::Request& req, const httplib::Response& res) {
        std::cout << req.method << " " << req.path << " -> " << res.status << "\n";
    });

    if (!svr.set_mount_point("/", PUBLIC_DIR)) {
        std::cerr << "Cannot find " << PUBLIC_DIR << " - run the server from the project root.\n";
        return 1;
    }

    std::cout << "XMUM Connect running at http://localhost:" << PORT << "\n";
    svr.listen("0.0.0.0", PORT);
    return 0;
}
