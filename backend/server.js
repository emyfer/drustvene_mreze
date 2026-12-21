require("dotenv").config();
const express = require("express");
const cors = require("cors");

const passport = require("passport");
const errorHandler = require("./middleware/error");
const { apiLimiter } = require("./middleware/rateLimit");

const authRouter = require("./routes/auth");
const usersRouter = require("./routes/users");
const groupsRouter = require("./routes/groups");
const eventsRouter = require("./routes/events");
const notificationsRouter = require("./routes/notifications");
const tagsRouter = require("./routes/tags");
const { startPushWorker } = require("./services/push");
const { startAutoEventsWorker } = require("./services/autoEvents");

const app = express();
const PORT = process.env.PORT || 5000;
const isProd = process.env.NODE_ENV === "production";

// ── Globalni middleware ───────────────────────────────────────────────────────
// Iza reverse proxyja (npr. Render) prava IP adresa dolazi iz X-Forwarded-For.
// Bez toga bi rate limit brojao sve korisnike kao jednog. Broj proxyja se može
// promijeniti s TRUST_PROXY (npr. 2, ili 0 za isključivanje).
const trustProxy = process.env.TRUST_PROXY ?? (isProd ? "1" : "0");
app.set("trust proxy", Number(trustProxy));

app.use(errorHandler.requestId);
app.use(cors({ exposedHeaders: ["X-Request-Id", "Retry-After"] }));
app.use(express.json());

// Health check (prije rate limita da ga monitoring ne troši)
app.get("/api/health", (req, res) => res.json({ ok: true }));

app.use(["/api", "/auth"], apiLimiter);

// ── Rute ─────────────────────────────────────────────────────────────────────
app.use(passport.initialize());
app.use("/auth", authRouter);
app.use("/api/users", usersRouter);
app.use("/api/groups", groupsRouter);
app.use("/api/events", eventsRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/tags", tagsRouter);
app.use("/api/metrics", require("./routes/metrics"));
app.use("/api/admin", require("./routes/admin"));

// Tagovi na događajima i interesi dostupni i kroz /api prefiks bez /tags
// (tagsRouter ih registrira pod /events/:eventId/tags i /interests/me)

// ── Nepoznata ruta (404) i error handler; moraju biti zadnji ──────────────────
app.use(errorHandler.notFound);
app.use(errorHandler);

// ── Globalne greške izvan zahtjeva ────────────────────────────────────────────
// Odbijeni promise koji nitko nije uhvatio: zabilježi, server nastavlja raditi.
process.on("unhandledRejection", (reason) => {
  const e = reason instanceof Error ? reason : new Error(String(reason));
  console.error(
    "[unhandledRejection]",
    JSON.stringify({ code: e.code, message: e.message, stack: e.stack }),
  );
});
// Nakon uncaughtException stanje procesa je nepouzdano: zabilježi i ugasi se uredno.
// Nodemon (dev) ili platforma (prod) ponovno pokreću proces.
process.on("uncaughtException", (err) => {
  console.error(
    "[uncaughtException]",
    JSON.stringify({ code: err.code, message: err.message, stack: err.stack }),
  );
  process.exit(1);
});

startPushWorker();
startAutoEventsWorker();

app.listen(PORT, () => {
  console.log(
    `Server pokrenut na portu ${PORT} (${process.env.NODE_ENV || "development"})`,
  );
});
