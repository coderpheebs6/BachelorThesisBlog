// Node.js server for the thesis blog.
//
// - Serves the built site (frontend/dist).
// - The blog pages and /api/posts are only reachable with a valid session cookie,
//   which the visitor gets by entering the access code on access.html.
// - Posts are read from Supabase here, with the secret key, so the database no
//   longer has to be readable by anonymous visitors.
// - team.html stays reachable: the team logs in there with their Supabase account.
const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const {
  verifyAccessCode,
  isValidStoredHash,
  createSessionToken,
  isValidSessionToken
} = require("./access-code");

const {
  PORT = 3000,
  NODE_ENV = "development",
  SUPABASE_URL = "https://xddphuxfcucmjokcpkex.supabase.co",
  SUPABASE_SECRET_KEY,
  ACCESS_CODE_HASH,
  SESSION_SECRET
} = process.env;

const missing = Object.entries({ SUPABASE_SECRET_KEY, ACCESS_CODE_HASH, SESSION_SECRET })
  .filter(([, value]) => !value)
  .map(([name]) => name);
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(", ")}`);
  process.exit(1);
}
if (!isValidStoredHash(ACCESS_CODE_HASH)) {
  // Only the shape is reported, never the value.
  console.error(
    "ACCESS_CODE_HASH is not valid: it should look like scrypt$<32 hex>$<64 hex>. " +
    "Run `npm run hash-code` and paste only the part after ACCESS_CODE_HASH=."
  );
  process.exit(1);
}
if (SESSION_SECRET.length < 32) {
  console.error("SESSION_SECRET must be at least 32 characters.");
  process.exit(1);
}

const isProduction = NODE_ENV === "production";
const SESSION_COOKIE = "site_session";
const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days
const DIST = path.resolve(__dirname, "../frontend/dist");
// Pages anyone may open: the access form, and the team page (it has its own Supabase login).
const PUBLIC_PAGES = new Set(["/access.html", "/access", "/team.html", "/team"]);

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1); // behind the host's proxy: needed for secure cookies and per-IP rate limits

const supabaseHost = new URL(SUPABASE_URL).host;
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "blob:", `https://${supabaseHost}`],
      mediaSrc: ["'self'", "blob:", `https://${supabaseHost}`],
      connectSrc: ["'self'", `https://${supabaseHost}`, `wss://${supabaseHost}`],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: isProduction ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false
}));

function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

function hasSession(req) {
  return isValidSessionToken(readCookie(req, SESSION_COOKIE), SESSION_SECRET);
}

const cookieOptions = {
  httpOnly: true, // not readable from JavaScript
  secure: isProduction, // only sent over HTTPS online
  sameSite: "lax",
  path: "/"
};

app.get("/healthz", (req, res) => res.type("text").send("ok"));

// ---------- API ----------
const api = express.Router();
api.use(express.json({ limit: "2kb" }));
api.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// At most 10 code attempts per 15 minutes per IP, so the code cannot be guessed by trying.
const accessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again in 15 minutes." }
});

api.post("/access", accessLimiter, (req, res) => {
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  if (!code || code.length > 200 || !verifyAccessCode(code, ACCESS_CODE_HASH)) {
    return res.status(401).json({ error: "Invalid access code." });
  }
  res.cookie(SESSION_COOKIE, createSessionToken(SESSION_SECRET, SESSION_MAX_AGE), {
    ...cookieOptions,
    maxAge: SESSION_MAX_AGE
  });
  res.status(204).end();
});

api.post("/logout", (req, res) => {
  res.clearCookie(SESSION_COOKIE, cookieOptions);
  res.status(204).end();
});

function requireSession(req, res, next) {
  if (hasSession(req)) return next();
  res.status(401).json({ error: "Access code required." });
}

async function supabaseSelect(table, query) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${new URLSearchParams(query)}`, {
    headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` }
  });
  if (!response.ok) throw new Error(`Supabase ${table}: ${response.status} ${await response.text()}`);
  return response.json();
}

// Published posts (not deleted), with the author's name and photo.
api.get("/posts", requireSession, async (req, res) => {
  try {
    const posts = await supabaseSelect("posts", {
      select: "id,category,sub_category,title,body,conclusion,ai_usage,attachment_type,attachment_url,attachments,author_id,date",
      deleted_at: "is.null",
      order: "date.desc"
    });
    const authorIds = [...new Set(posts.map(post => post.author_id).filter(Boolean))];
    const profiles = authorIds.length
      ? await supabaseSelect("profiles", {
          select: "id,display_name,avatar_url",
          id: `in.(${authorIds.join(",")})`
        })
      : [];
    const profileById = new Map(profiles.map(profile => [profile.id, profile]));
    res.json({
      posts: posts.map(post => ({
        ...post,
        deleted_at: null,
        author_name: profileById.get(post.author_id)?.display_name || null,
        author_avatar: profileById.get(post.author_id)?.avatar_url || null
      }))
    });
  } catch (error) {
    console.error(error);
    res.status(502).json({ error: "Posts are temporarily unavailable." });
  }
});

api.use((req, res) => res.status(404).json({ error: "Not found." }));
app.use("/api", api);

// ---------- Pages ----------
// Every page except the public ones needs a session; otherwise go to the access form.
app.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const isPage = req.path === "/" || req.path.endsWith(".html") || !path.extname(req.path);
  if (!isPage || PUBLIC_PAGES.has(req.path) || hasSession(req)) return next();
  res.redirect(302, `/access.html?return=${encodeURIComponent(req.originalUrl)}`);
});

app.use(express.static(DIST, {
  extensions: ["html"],
  setHeaders(res, filePath) {
    // Pages are never cached, so a cached copy cannot be shown without a session.
    if (filePath.endsWith(".html")) res.set("Cache-Control", "no-store");
  }
}));

app.use((req, res) => res.status(404).type("text").send("Not found"));

app.listen(PORT, () => {
  console.log(`Blog server running on http://localhost:${PORT} (${NODE_ENV})`);
});
