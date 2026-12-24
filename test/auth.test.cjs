const assert = require("node:assert/strict");
const { once } = require("node:events");
const path = require("node:path");
const { test } = require("node:test");

// Prevent dotenv/config from reading the developer's real .env during imports.
process.env.DOTENV_CONFIG_PATH = path.join(__dirname, ".env.test-not-present");
process.env.DOTENV_CONFIG_QUIET = "true";
process.env.JWT_SECRET = "isolated-auth-test-secret-not-for-production";
process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
process.env.REDIRECT_URI = "http://127.0.0.1/oauth-test-callback";
process.env.MONGO_DB = "mongodb://127.0.0.1:1/never-connect-in-tests";

const jwt = require("jsonwebtoken");
const dbConnector = require("../dist/models/db.js").default;
let database;
// Some modules destructure getDb at import time, so install the fake first.
dbConnector.getDb = () => database;
const app = require("../dist/server.js").default;
const { signUpNewUser, loginUser } = require("../dist/controllers/auth/auth-utils.js");
const { allSockets } = require("../dist/sockets/sockets.js");

function fakeDb() {
  const records = { users: [], tokens: [] };
  const accessed = [];
  const matches = (row, query) => Object.entries(query).every(([key, value]) => row[key] === value);
  return {
    records,
    accessed,
    collection(name) {
      accessed.push(name);
      assert.ok(Object.hasOwn(records, name), `Unexpected collection: ${name}`);
      return {
        async findOne(query) {
          const row = records[name].find((item) => matches(item, query));
          return row ? { ...row } : null;
        },
        find(query) {
          return { toArray: async () => records[name].filter((row) => matches(row, query)).map((row) => ({ ...row })) };
        },
        async insertOne(row) {
          const insertedId = `${name}-${records[name].length + 1}`;
          records[name].push({ ...row, _id: insertedId });
          return { acknowledged: true, insertedId };
        },
        async deleteOne(query) {
          const index = records[name].findIndex((row) => matches(row, query));
          if (index < 0) return { acknowledged: true, deletedCount: 0 };
          records[name].splice(index, 1);
          return { acknowledged: true, deletedCount: 1 };
        },
      };
    },
  };
}

function profile(overrides = {}) {
  return {
    user_id: "test-user",
    google_id: "test-google-user",
    email: "user@example.test",
    first_name: "Test",
    last_name: "User",
    profile_pic: "https://example.test/avatar.png",
    time_added: 1700000000000,
    ...overrides,
  };
}

function seedSession({ claims = {}, secret = process.env.JWT_SECRET, expiresIn = "1h", stored = true, user = true, tokenUserId = "test-user" } = {}) {
  const token = jwt.sign({ user_id: "test-user", ...claims }, secret, { expiresIn });
  if (user) database.records.users.push({ ...profile(), _id: "private-mongo-id" });
  if (stored) database.records.tokens.push({ token, user_id: tokenUserId, token_id: "test-session", time_added: Date.now() });
  return token;
}

function fakeIo() {
  const middleware = [];
  const handlers = {};
  const emitted = [];
  return {
    middleware,
    handlers,
    emitted,
    use(handler) { middleware.push(handler); },
    on(event, handler) { handlers[event] = handler; },
    to(room) {
      return { emit(event, payload) { emitted.push({ room, event, payload }); } };
    },
  };
}

function fakeSocket(token) {
  return {
    id: "test-socket",
    handshake: { auth: token === undefined ? {} : { token } },
    data: {},
    rooms: [],
    handlers: {},
    join(room) { this.rooms.push(room); },
    on(event, handler) { this.handlers[event] = handler; },
  };
}

async function authenticateSocket(io, socket) {
  let calls = 0;
  let error;
  await io.middleware[0](socket, (result) => { calls += 1; error = result; });
  assert.equal(calls, 1, "authentication must finish exactly once");
  return error;
}

test("auth-only API, user sessions, and reusable sockets", async (t) => {
  database = fakeDb();
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeAllConnections();
    });
  });
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const request = (url, authorization) => fetch(`${baseUrl}${url}`, {
    headers: authorization === undefined ? {} : { authorization },
    signal: AbortSignal.timeout(5000),
  });

  await t.test("health endpoint remains available", async () => {
    const response = await request("/api/v1/");
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "API v1");
  });

  await t.test("Google sign-in generates an authorization URL without a network call", async () => {
    const response = await request("/api/v1/auth/google/signin");
    assert.equal(response.status, 200);
    const { url } = await response.json();
    const authUrl = new URL(url);
    assert.equal(authUrl.origin, "https://accounts.google.com");
    assert.equal(authUrl.searchParams.get("client_id"), process.env.GOOGLE_CLIENT_ID);
    assert.equal(authUrl.searchParams.get("redirect_uri"), process.env.REDIRECT_URI);
    assert.equal(authUrl.searchParams.get("response_type"), "code");
    assert.equal(authUrl.searchParams.get("prompt"), "consent");
    assert.deepEqual(authUrl.searchParams.get("scope").split(" ").sort(), ["email", "profile"]);
  });

  await t.test("removed feature routes return 404", async () => {
    for (const route of ["chats", "collections", "images", "likes", "remixes", "subs"]) {
      const response = await request(`/api/v1/${route}`);
      assert.equal(response.status, 404, route);
      await response.text();
    }
  });

  const rejectedCredentials = [
    ["missing token", () => undefined],
    ["missing Bearer value", () => "Bearer"],
    ["wrong auth scheme", () => "Basic credentials"],
    ["invalid JWT", () => "Bearer not-a-jwt"],
    ["expired JWT", () => `Bearer ${seedSession({ expiresIn: -1 })}`],
    ["wrong signing secret", () => `Bearer ${seedSession({ secret: "wrong-secret" })}`],
    ["missing user_id claim", () => `Bearer ${seedSession({ claims: { user_id: undefined } })}`],
    ["revoked session", () => `Bearer ${seedSession({ stored: false })}`],
    ["mismatched session owner", () => `Bearer ${seedSession({ tokenUserId: "other-user" })}`],
    ["deleted user", () => `Bearer ${seedSession({ user: false })}`],
  ];
  for (const [name, authorization] of rejectedCredentials) {
    await t.test(`profile rejects ${name}`, async () => {
      database = fakeDb();
      const response = await request("/api/v1/auth/user", authorization());
      assert.equal(response.status, 401);
      await response.text();
    });
  }

  await t.test("valid profile comes from the database, without token, claims, or membership", async () => {
    database = fakeDb();
    const token = seedSession({ claims: { first_name: "Stale JWT name" } });
    const response = await request("/api/v1/auth/user", `Bearer ${token}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), profile());
  });

  await t.test("signup inserts only a user and rejects duplicate identifiers", async () => {
    database = fakeDb();
    const user = profile();
    const result = await signUpNewUser(database, user);
    assert.equal(result.acknowledged, true);
    assert.deepEqual(database.records.users, [{ ...user, _id: result.insertedId }]);
    assert.deepEqual(database.records.tokens, []);
    assert.deepEqual([...new Set(database.accessed)], ["users"]);
    assert.equal(Object.hasOwn(database.records.users[0], "membership_status"), false);
    await assert.rejects(signUpNewUser(database, profile({ user_id: "other-user" })), /Google ID already exists/);
    await assert.rejects(signUpNewUser(database, profile({ google_id: "other-google-id" })), /User ID already exists/);
    assert.equal(database.records.users.length, 1);
  });

  await t.test("login signs a 30-day JWT and persists its session", async () => {
    database = fakeDb();
    const user = profile();
    const result = await loginUser(database, user);
    assert.deepEqual(result, { ...user, token: result.token });
    const claims = jwt.verify(result.token, process.env.JWT_SECRET);
    assert.equal(claims.user_id, user.user_id);
    assert.equal(claims.exp - claims.iat, 30 * 24 * 60 * 60);
    assert.equal(database.records.tokens.length, 1);
    const session = database.records.tokens[0];
    assert.equal(session.token, result.token);
    assert.equal(session.user_id, user.user_id);
    assert.equal(typeof session.token_id, "string");
    assert.equal(typeof session.time_added, "number");
  });

  await t.test("login evicts oldest sessions without touching another user's sessions", async () => {
    database = fakeDb();
    database.records.tokens.push(
      { token: "newest", user_id: "test-user", time_added: 3 },
      { token: "oldest", user_id: "test-user", time_added: 1 },
      { token: "middle", user_id: "test-user", time_added: 2 },
      { token: "unrelated", user_id: "other-user", time_added: 0 },
    );
    const result = await loginUser(database, profile());
    const ownTokens = database.records.tokens.filter((row) => row.user_id === "test-user");
    assert.deepEqual(ownTokens.map((row) => row.token).sort(), ["newest", "middle", result.token].sort());
    assert.ok(database.records.tokens.some((row) => row.token === "unrelated"));
  });

  await t.test("socket authentication rejects invalid sessions", async () => {
    const cases = [
      ["missing", () => undefined],
      ["non-string", () => 123],
      ["malformed", () => "not-a-jwt"],
      ["expired", () => seedSession({ expiresIn: -1 })],
      ["wrong secret", () => seedSession({ secret: "wrong-secret" })],
      ["missing user ID", () => seedSession({ claims: { user_id: undefined } })],
      ["revoked", () => seedSession({ stored: false })],
      ["mismatched owner", () => seedSession({ tokenUserId: "other-user" })],
      ["deleted user", () => seedSession({ user: false })],
    ];
    for (const [name, makeToken] of cases) {
      database = fakeDb();
      const io = fakeIo();
      allSockets(io);
      const socket = fakeSocket(makeToken());
      const error = await authenticateSocket(io, socket);
      assert.ok(error instanceof Error, name);
      assert.equal(error.message, "Authentication error", name);
      assert.deepEqual(socket.data, {});
      assert.deepEqual(socket.rooms, []);
      assert.deepEqual(io.emitted, []);
    }
  });

  await t.test("authenticated socket joins its user room and emits only the generic start event", async () => {
    database = fakeDb();
    const token = seedSession();
    const io = fakeIo();
    allSockets(io);
    assert.equal(io.middleware.length, 1);
    assert.deepEqual(Object.keys(io.handlers), ["connection"]);
    const socket = fakeSocket(token);
    assert.equal(await authenticateSocket(io, socket), undefined);
    assert.deepEqual(socket.data.user, profile());
    io.handlers.connection(socket);
    assert.deepEqual(socket.rooms, ["test-user"]);
    assert.deepEqual(io.emitted, [{ room: "test-user", event: "start", payload: { data: true } }]);
    assert.deepEqual(Object.keys(socket.handlers), ["disconnect"]);
    socket.handlers.disconnect("client namespace disconnect");
  });
});
