# Express TypeScript API Boilerplate

A small backend starter built with **Express 5**, **TypeScript**, **MongoDB**, and **Socket.IO**. It includes Google sign-in, database-backed JWT sessions, current-user profile retrieval, and authenticated socket connections—without application-specific features.

> This is a starting point, not a production-hardened authentication service. Review the [production checklist](#production-checklist) before deploying it publicly.

## Contents

- [What's included](#whats-included)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Google OAuth setup](#google-oauth-setup)
- [Commands](#commands)
- [HTTP API](#http-api)
- [Socket.IO](#socketio)
- [Database and sessions](#database-and-sessions)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Deployment](#deployment)
- [Production checklist](#production-checklist)
- [Troubleshooting](#troubleshooting)

## What's included

- Google OAuth sign-in with automatic account creation on first login.
- JWT access tokens with a 30-day lifetime and stored sessions in MongoDB.
- An authenticated endpoint for retrieving the current user's stored profile.
- Socket.IO authentication using the same JWT and session records as the HTTP API.
- Per-user socket rooms and a generic connection event.
- A standalone browser playground for testing socket connections.
- Development reloads, clean TypeScript builds, and automated regression tests.
- A pinned pnpm version and lockfile for reproducible dependency installation.

**Not included:** email/password authentication, user editing or deletion endpoints, an admin panel, roles or permissions, logout or refresh endpoints, and application-specific chat, image, subscription, or payment features. User management currently consists of creating accounts through Google sign-in and retrieving the current profile.

## Requirements

- **Node.js:** use a currently supported LTS release, such as Node.js 22 or 24. The documented development/test workflow requires Node.js 20 or newer.
- **pnpm 10.11.0:** pinned by the `packageManager` field in `package.json`.
- **MongoDB:** a running local instance or a reachable hosted database.
- **Google OAuth credentials:** a web application client ID and secret.

The setup instructions use Corepack. If your Node.js installation does not include it, install Corepack separately or install pnpm 10.11.0 using the [pnpm installation guide](https://pnpm.io/installation).

## Quick start

Run these commands from the project root.

### 1. Install dependencies

```sh
corepack enable
pnpm install --frozen-lockfile
```

If you cannot enable Corepack shims, use `corepack pnpm` in place of `pnpm` throughout this guide:

```sh
corepack pnpm install --frozen-lockfile
```

### 2. Configure the environment

Copy `.env.example` to `.env`.

**macOS / Linux / Git Bash:**

```sh
cp .env.example .env
```

**PowerShell:**

```powershell
Copy-Item .env.example .env
```

If you already have a `.env`, update it instead of overwriting it. Set the Google credentials and a strong `JWT_SECRET`; see [environment variables](#environment-variables).

### 3. Start MongoDB and configure Google

Make sure MongoDB is running and that `MONGO_DB` includes the database you want to use. Complete the [Google OAuth setup](#google-oauth-setup) before testing sign-in.

### 4. Start the API

```sh
pnpm dev
```

The server connects to MongoDB **before** listening for requests. By default, HTTP and Socket.IO share port `4000`, and the server binds to `0.0.0.0`.

Check that it is responding:

```sh
curl http://localhost:4000/api/v1/
```

Expected response:

```text
API v1
```

On Windows PowerShell, use `curl.exe` if `curl` resolves to a PowerShell alias.

## Environment variables

The application loads `.env` through `dotenv`. Production deployments can provide these values directly through the hosting platform's environment or secret manager.

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | Port shared by HTTP and Socket.IO. | `4000` |
| `MONGO_DB` | MongoDB connection URI, including the database name. | `mongodb://127.0.0.1:27017/api` |
| `JWT_SECRET` | Secret used to sign and verify API tokens. Set a long, random value before signing in. | None usable |
| `GOOGLE_CLIENT_ID` | Google OAuth web application's client ID. | None |
| `GOOGLE_CLIENT_SECRET` | Google OAuth web application's client secret; server-side only. | None |
| `REDIRECT_URI` | Callback URL registered with Google. | None |

Example local configuration—replace the placeholder values:

```dotenv
PORT=4000
MONGO_DB=mongodb://127.0.0.1:27017/api
JWT_SECRET=replace-with-a-long-random-secret
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-client-secret
REDIRECT_URI=http://localhost:4000/api/v1/auth/signin
```

Generate a random signing secret with:

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Copy the generated value into `JWT_SECRET`. Never commit real secrets or tokens. Configuration is not fully validated at startup, so a listening server alone does not establish that OAuth or JWT issuance is configured correctly.

**Database selection:** the connector calls `client.db()` without a hardcoded database name. Include the intended database in `MONGO_DB`, for example `/api`; otherwise MongoDB's default database selection applies. Changing the URI's database selects a different dataset—it does not migrate existing users.

## Google OAuth setup

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and select or create a project.
2. Configure the OAuth consent screen. If the app is in testing mode, add the Google accounts that will test it.
3. Create an OAuth client with application type **Web application**.
4. Add this local **authorized redirect URI**:

   ```text
   http://localhost:4000/api/v1/auth/signin
   ```

5. Put the client ID, client secret, and matching `REDIRECT_URI` in `.env`.
6. Restart the development server after changing environment variables.

The redirect URI must match exactly, including scheme, host, port, and path. `localhost` and `127.0.0.1` are different hosts for this purpose. Register a separate HTTPS callback URL for production.

### Sign-in flow

1. Request `GET /api/v1/auth/google/signin`.
2. Navigate the browser to the returned `url`.
3. Google asks the user to authorize access to their `profile` and `email`.
4. Google redirects to `REDIRECT_URI` with an authorization `code`.
5. The callback exchanges the code, finds or creates the user, persists an API session, and returns the profile plus a JWT.

**The callback returns JSON, not a redirect to a frontend.** With the local callback above, the browser displays the JSON response. You can use its `token` to test the profile endpoint or socket playground. A frontend integration needs its own deliberate callback/token-delivery design; do not put bearer tokens in redirect query strings.

The API token is this application's JWT, not a Google access token. Google credentials stay on the server. See the production checklist for OAuth flow hardening that is not implemented yet.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install dependencies; update the lockfile when necessary. |
| `pnpm install --frozen-lockfile` | Install exactly the locked dependency graph; fail if the manifest and lockfile disagree. |
| `pnpm dev` | Run `src/index.ts` through `ts-node`, with `nodemon` watching `src/`. |
| `pnpm build` | Delete `dist/`, then compile TypeScript into it. |
| `pnpm start` | Run `dist/index.js`; build first. |
| `pnpm test` | Compile TypeScript, then run the Node.js test suite. |
| `pnpm add package-name` | Add a runtime dependency. |
| `pnpm add -D package-name` | Add a development dependency. |
| `pnpm remove package-name` | Remove a dependency. |

`npm run dev`, `npm run build`, `npm start`, and `npm test` can still execute the scripts after dependencies are installed. Use **pnpm for dependency changes** and commit `pnpm-lock.yaml`; do not recreate `package-lock.json` with `npm install`.

The development watcher is scoped to `src/`. Restart it manually after changing `.env` or other root-level configuration.

## HTTP API

Base URL for local development: `http://localhost:4000/api/v1`.

| Method | Path | Authentication | Response |
| --- | --- | --- | --- |
| `GET` | `/` | None | Plain text `API v1`. |
| `GET` | `/auth/google/signin` | None | JSON containing a Google authorization `url`. |
| `GET` | `/auth/signin?code=...` | Google authorization code | User profile plus an API `token`. |
| `GET` | `/auth/user` | `Authorization: Bearer <token>` | Current stored user profile. |

### Get a Google sign-in URL

```sh
curl http://localhost:4000/api/v1/auth/google/signin
```

Response shape:

```json
{
  "url": "https://accounts.google.com/o/oauth2/v2/auth?..."
}
```

Open the returned URL in a browser. Do not manually reuse callback codes: Google authorization codes are short-lived and single-use.

### Successful sign-in response

Both new and returning users receive a `200` response shaped like this:

```json
{
  "user_id": "a-generated-uuid",
  "google_id": "google-account-id",
  "email": "user@example.com",
  "first_name": "Alex",
  "last_name": "Smith",
  "profile_pic": "https://example.com/avatar.png",
  "time_added": 1700000000000,
  "token": "<signed-api-jwt>"
}
```

`time_added` is a Unix timestamp in milliseconds. Users are matched by `google_id`; the existing profile is loaded on subsequent logins rather than automatically synchronized with Google.

### Get the current user

Replace `<token>` with the JWT from sign-in:

```sh
curl http://localhost:4000/api/v1/auth/user -H "Authorization: Bearer <token>"
```

The response has the same profile fields as above, **without** `token`, MongoDB's `_id`, or JWT claims such as `iat` and `exp`.

### Errors

- Missing credentials return `401` with the JSON string `"Unauthorized User"`.
- A malformed authorization header returns `401` with `"Malformed Access Token"`.
- Invalid or expired JWTs, missing/revoked sessions, missing users, and caught authentication lookup failures return `401` with `"Invalid Access Token"`.
- OAuth exchange and callback database failures currently return `500`; error response shapes are not standardized.
- Unknown routes return Express's default `404` response.

The root route is a simple response check, not a continuous database readiness probe.

## Socket.IO

Socket.IO uses the **same server and port** as the HTTP API, with the default Socket.IO path `/socket.io/`. Use a Socket.IO client, not a raw WebSocket client.

Pass the raw API JWT in `auth.token`, **without** the `Bearer ` prefix.

### Client example

In a separate frontend project, install `socket.io-client` before using this example. The backend does not include a frontend build or bundle.

```js
import { io } from "socket.io-client";

const socket = io("http://localhost:4000", {
  auth: { token: "<JWT returned by sign-in>" },
});

socket.on("connect", () => {
  console.log("Connected:", socket.id);
});

socket.on("start", (payload, acknowledge) => {
  console.log("Session ready:", payload); // { data: true }
  if (typeof acknowledge === "function") acknowledge();
});

socket.on("connect_error", (error) => {
  console.error("Connection rejected:", error.message);
});

socket.on("disconnect", (reason) => {
  console.log("Disconnected:", reason);
});

// Disconnect when the owning component or session is finished:
// socket.disconnect();
```

### Connection behavior

1. Verify the JWT signature and expiry.
2. Find its stored token and verify the session's user ID matches the JWT.
3. Load the corresponding user into `socket.data.user`.
4. Join the room named after that user's `user_id`.
5. Emit `start` with `{ "data": true }` to that room.

A new connection emits `start` to **all sockets in the user's room**, not just the new socket. Authentication failures are reported through `connect_error` with `Authentication error`.

`safeEmit` in `src/sockets/sockets-utils.ts` supports acknowledgements, timeouts, and retries. Acknowledgement-capable targets expect the client to invoke the acknowledgement callback; clients that do not acknowledge may receive retries. Do not assume exactly-once delivery.

Authentication runs at connection time. Deleting a session or reaching JWT expiry does not automatically disconnect an already-connected socket. Implement ongoing session enforcement if your application requires it.

There are no chat, AI, or application-specific `message` handlers. Add your own events inside the connection handler in `src/sockets/sockets.ts`, validating payloads and authorizing access to each resource.

### Browser playground

Open `index.html` directly in a browser, enter the API server URL and a sign-in JWT, and click **Connect**. The page logs `connect`, `start`, `connect_error`, and `disconnect` events and provides disconnect and clear-log controls.

The page is not served automatically by Express. It loads the Socket.IO client from a public CDN, so internet access is required. Tokens are kept in page memory rather than browser storage. The current playground logs `start` without acknowledging it, so the retry helper may produce repeated events or timeout logs.

## Database and sessions

Only two collections are used:

| Collection | Fields apart from MongoDB's `_id` |
| --- | --- |
| `users` | `user_id`, `google_id`, `email`, `first_name`, `last_name`, `profile_pic`, `time_added` |
| `tokens` | `token_id`, `user_id`, `token`, `time_added` |

- JWTs expire **30 days** after issuance and carry profile information; signed JWT payloads are readable, not encrypted.
- HTTP and socket authentication both require a valid JWT, a matching stored session, and an existing user.
- Session creation evicts older sessions to keep up to **three records per user** in normal sequential operation. This is application logic, not an atomic concurrency guarantee.
- Tokens are stored in plaintext. Restrict database access and consider hashed token storage or session identifiers when hardening the design.
- Expired token records are not automatically deleted with a TTL index.
- There are no automatic index migrations. Duplicate-user checks currently happen in application code; add unique database indexes for concurrency-safe identity constraints.
- Database helpers support token deletion, but no public logout or account-deletion route is mounted.

For projects upgraded from the earlier application: signup no longer creates photo collections, responses no longer include `membership_status`, and old feature routes return `404`. Existing application collections are not migrated or deleted automatically.

## Project structure

```text
src/
  controllers/
    auth/
      auth-cts.ts       # Google OAuth and current-user handlers
      auth-utils.ts     # Account creation and JWT/session issuance
  middlewares/
    auth.ts             # Bearer-token authentication
  models/
    db.ts               # MongoDB connection and database access
    dbUtils.ts          # User and token persistence helpers
  routes/
    v1/
      all.ts            # API root and versioned route mounting
      auth-rts.ts       # Authentication routes
  sockets/
    sockets.ts          # Socket authentication, user rooms, lifecycle
    sockets-utils.ts    # Emit helper with acknowledgements and retries
  utils/
    tryCatch.ts         # Promise result wrapper
  index.ts              # Database startup, HTTP server, Socket.IO
  server.ts             # Express app and shared middleware
  types.ts              # User, token, and request types
test/
  auth.test.cjs         # Isolated API, session, and socket regression tests
.env.example           # Environment template; no real credentials
index.html             # Standalone socket playground
pnpm-lock.yaml         # Dependency lockfile
```

To add an HTTP feature, create its controller and router, then mount the router in `src/routes/v1/all.ts`. Reuse the authentication middleware, but make protected handlers explicitly reject `req.auth.error` or a missing `req.auth.user`: the middleware sets authentication state and calls `next()` rather than sending a response itself. Authentication alone is not resource-level authorization.

Keep database queries in the model layer and extend the shared types as needed. Avoid importing `src/index.ts` from tests or feature modules because it starts the database connection and network server; use `src/server.ts` for the Express app.

## Testing

```sh
pnpm test
```

The test script compiles TypeScript and uses Node's built-in test runner. Tests use an ephemeral loopback HTTP listener, an in-memory database fake, and fake sockets. They do **not** need MongoDB, call Google, load your real `.env`, or start the application entry point.

Coverage includes:

- API root and Google authorization URL generation.
- Removal of feature routes.
- Missing, malformed, expired, revoked, and mismatched credentials.
- Current-profile responses without token claims or membership fields.
- Account creation, duplicate identifier checks, and session persistence/eviction.
- Socket authentication, user-room joining, and the generic `start` event.

To run tests against an already-compiled tree:

```sh
node --test test/*.test.cjs
```

These are isolated regression tests, not end-to-end Google, MongoDB, or real Socket.IO transport tests. Test those integrations separately with development credentials.

## Deployment

A typical build and start sequence is:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Install development dependencies during the build stage because TypeScript is a development dependency. A runtime-only stage can retain `dist/`, `package.json`, and production dependencies after compilation.

Configure production secrets through the hosting platform, set `MONGO_DB` to the intended database, and register the deployed HTTPS OAuth callback. The server uses `PORT` and binds to `0.0.0.0`; ensure the platform forwards HTTP and Socket.IO traffic to that port and supports WebSocket upgrades.

`fly.toml` contains basic service settings for port `4000`, but it is **not a complete deployment setup**: there is no Dockerfile or full build configuration supplied. Configure the platform's build/runtime, application identity, database networking, and secrets separately.

If you later run multiple instances, configure a shared Socket.IO adapter for cross-instance rooms. Sticky routing is also needed when keeping HTTP long-polling enabled.

## Production checklist

Before exposing this starter to untrusted clients:

- **Harden OAuth:** implement and validate per-login `state`, consider PKCE, validate callback inputs and provider identity data, and avoid sharing mutable OAuth client credentials between concurrent sign-ins. These protections are not currently implemented.
- **Validate configuration at startup:** fail clearly for missing secrets, invalid ports, and incomplete OAuth settings.
- **Restrict origins:** HTTP CORS and Socket.IO currently allow all origins. Set explicit allowed origins; CORS is not a substitute for authentication.
- **Protect credentials:** use HTTPS, choose an appropriate frontend token-storage strategy, redact logs, restrict database permissions, and rotate any secrets previously committed to Git.
- **Complete session lifecycle handling:** add logout/revocation endpoints, consider shorter token lifetimes and refresh-token design, and disconnect or revalidate sockets after session revocation.
- **Strengthen persistence:** add unique identity indexes, indexes for token lookup/user sessions, expiry cleanup, and concurrency-safe session policies.
- **Validate and limit requests:** add request validation, rate limits, and explicit authorization for every protected resource or socket event.
- **Improve operations:** add centralized error handling without leaking provider/database details, reliable startup failure exit codes, graceful shutdown, readiness checks, and integration tests.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| `pnpm` is not recognized | Run `corepack enable`, or use `corepack pnpm` if Corepack is installed. |
| Installation fails with an outdated-lockfile error | After an intentional `package.json` change, run `pnpm install` locally and commit the updated lockfile. Do not bypass the check in CI. |
| The API never starts listening | Check MongoDB connectivity, URI credentials, database network/IP restrictions, and startup logs. The server listens only after connecting. |
| Google returns `redirect_uri_mismatch` | Match `REDIRECT_URI` exactly to an authorized redirect URI in the correct Google OAuth client. |
| Google blocks a test account | Check consent-screen publishing status and the configured test-user list. |
| The callback returns an error | Confirm the code is fresh and unused, check Google credentials and network access, and verify MongoDB is writable. Callback failures currently use `500`. |
| The profile endpoint returns `401` | Use the application's JWT—not a Google token—with the exact `Bearer <token>` format. Check expiry, stored session, and user record. |
| Socket connection returns `Authentication error` | Put the raw API JWT in `auth.token`; omit `Bearer `. Check the same session and user requirements as HTTP authentication. |
| `start` repeats or an emit times out | Acknowledge the event when an acknowledgement callback is supplied. The browser playground currently only logs it. |
| A `.env` change has no effect | Restart the process; the development watcher only watches `src/`. |
| `pnpm start` cannot find `dist/index.js` | Run `pnpm build` first. |
| Opening the server root returns `404` | Use `/api/v1/`. The API does not serve a frontend or the playground at `/`. |
| The playground cannot load the client | Check internet/CDN access and browser console errors. It requires the Socket.IO client script to load. |

## License

`package.json` declares the **ISC** license. A standalone `LICENSE` file is not currently included; add the appropriate license text and copyright notice before distributing the project.
