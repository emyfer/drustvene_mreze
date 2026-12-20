require("dotenv").config();
const express = require("express");
const cors = require("cors");

const passport = require("passport");
const errorHandler = require("./middleware/error");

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
app.use(cors());
app.use(express.json());

// ── Rute ─────────────────────────────────────────────────────────────────────
app.use(passport.initialize());
app.use("/auth", authRouter);
app.use("/api/users", usersRouter);
app.use("/api/groups", groupsRouter);
app.use("/api/events", eventsRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/tags", tagsRouter);

// Tagovi na događajima i interesi dostupni i kroz /api prefiks bez /tags
// (tagsRouter ih registrira pod /events/:eventId/tags i /interests/me)

// Health check
app.get("/api/health", (req, res) => res.json({ ok: true }));

// ── Error handler mora biti zadnji ────────────────────────────────────────────
app.use(errorHandler);

startPushWorker();
startAutoEventsWorker();

app.listen(PORT, () => {
  console.log(
    `Server pokrenut na portu ${PORT} (${process.env.NODE_ENV || "development"})`,
  );
});
