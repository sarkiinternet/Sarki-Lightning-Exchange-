const express = require("express");
const mysql = require("mysql2/promise");
const session = require("express-session");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 10000;

const required = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME", "ADMIN_PASSWORD", "SESSION_SECRET"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 5,
  queueLimit: 0,
  connectTimeout: 15000,
  // SSL disabled for the FreeDB connection, as requested.
  ssl: undefined,
  allowPublicKeyRetrieval: true,
});

app.set("trust proxy", 1);
app.use(express.json({ limit: "20kb" }));
app.use(session({
  name: "sarki_admin",
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 1000 * 60 * 60 * 8
  }
}));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many login attempts. Try again later." }
});

async function initializeDatabase() {
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS sarki_exchange_settings (
      id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
      ghs_to_ngn DECIMAL(18,6) NOT NULL,
      ngn_to_ghs DECIMAL(18,8) NOT NULL,
      whatsapp_number VARCHAR(20) NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB
  `);
  await pool.execute(`
    INSERT INTO sarki_exchange_settings
      (id, ghs_to_ngn, ngn_to_ghs, whatsapp_number)
    VALUES (1, 122.218000, 0.00818200, '2349123040739')
    ON DUPLICATE KEY UPDATE id = id
  `);
  console.log("FreeDB settings table is ready.");
}

async function getSettings() {
  const [rows] = await pool.execute(
    "SELECT ghs_to_ngn, ngn_to_ghs, whatsapp_number FROM sarki_exchange_settings WHERE id = 1"
  );
  if (!rows.length) throw new Error("Settings row is missing");
  return {
    ghs_to_ngn: Number(rows[0].ghs_to_ngn),
    ngn_to_ghs: Number(rows[0].ngn_to_ghs),
    whatsapp_number: rows[0].whatsapp_number
  };
}

function requireAdmin(req, res, next) {
  if (!req.session || req.session.isAdmin !== true) {
    return res.status(401).json({ error: "Admin login required" });
  }
  next();
}

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, database: "connected" });
  } catch (error) {
    console.error("Health check failed:", error.message);
    res.status(503).json({ ok: false, database: "unavailable" });
  }
});

app.get("/api/rates", async (_req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await getSettings());
  } catch (error) {
    console.error("Read rates failed:", error.message);
    res.status(503).json({ error: "Rates are temporarily unavailable" });
  }
});

app.post("/api/admin/login", loginLimiter, (req, res, next) => {
  const password = String(req.body && req.body.password || "");
  if (password.length > 200 || password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Invalid password" });
  }
  req.session.regenerate(async (err) => {
    if (err) return next(err);
    req.session.isAdmin = true;
    try {
      const settings = await getSettings();
      req.session.save(saveErr => {
        if (saveErr) return next(saveErr);
        res.json(settings);
      });
    } catch (error) {
      next(error);
    }
  });
});

app.put("/api/admin/rates", requireAdmin, async (req, res) => {
  const ghsToNgn = Number(req.body && req.body.ghs_to_ngn);
  const ngnToGhs = Number(req.body && req.body.ngn_to_ghs);
  const phone = String(req.body && req.body.whatsapp_number || "").replace(/\D/g, "");
  if (!Number.isFinite(ghsToNgn) || ghsToNgn <= 0 || ghsToNgn > 1000000000 ||
      !Number.isFinite(ngnToGhs) || ngnToGhs <= 0 || ngnToGhs > 1000000 ||
      phone.length < 10 || phone.length > 15) {
    return res.status(400).json({ error: "Invalid rates or WhatsApp number" });
  }
  try {
    await pool.execute(
      `INSERT INTO sarki_exchange_settings
        (id, ghs_to_ngn, ngn_to_ghs, whatsapp_number)
       VALUES (1, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         ghs_to_ngn = VALUES(ghs_to_ngn),
         ngn_to_ghs = VALUES(ngn_to_ghs),
         whatsapp_number = VALUES(whatsapp_number)`,
      [ghsToNgn, ngnToGhs, phone]
    );
    res.set("Cache-Control", "no-store");
    res.json({ ok: true, ...(await getSettings()) });
  } catch (error) {
    console.error("Save rates failed:", error.message);
    res.status(503).json({ error: "Could not save rates" });
  }
});

app.post("/api/admin/logout", (req, res) => {
  if (!req.session) return res.json({ ok: true });
  req.session.destroy(() => {
    res.clearCookie("sarki_admin");
    res.json({ ok: true });
  });
});

app.use(express.static(path.join(__dirname, "public"), { maxAge: "1h" }));
app.get(/.*/, (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.use((err, _req, res, _next) => {
  console.error("Server error:", err.message);
  res.status(500).json({ error: "Internal server error" });
});

initializeDatabase()
  .then(() => app.listen(PORT, "0.0.0.0", () => console.log(`Sarki server listening on ${PORT}`)))
  .catch(error => {
    console.error("Could not initialize FreeDB:", error.message);
    process.exit(1);
  });
