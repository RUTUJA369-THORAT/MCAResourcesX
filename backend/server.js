require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { testConnection, ensureSchema } = require("./config/db");
const healthRouter = require("./routes/health");
const authRouter = require("./routes/auth");
const resourcesRouter = require("./routes/resources");
const tasksRouter = require("./routes/tasks");
const feedbackRouter = require("./routes/feedback");
const contentRouter = require("./routes/content");

const app = express();
const PORT = process.env.PORT || 5000;

const rawCorsOrigin = (process.env.CORS_ORIGIN || "*").trim();
const allowedOrigins =
  rawCorsOrigin === "*"
    ? "*"
    : rawCorsOrigin
        .split(",")
        .map((origin) => origin.trim().replace(/\/+$/, ""))
        .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
app.use(express.json());

app.get("/", (req, res) => {
  res.json({ status: "ok", message: "MCAResourcesX API is running" });
});

app.use("/api/health", healthRouter);
app.use("/api/auth", authRouter);
app.use("/api/resources", resourcesRouter);
app.use("/api/tasks", tasksRouter);
app.use("/api/feedback", feedbackRouter);
app.use("/api", contentRouter);

app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ status: "error", message: "Database operation failed." });
});

if (require.main === module) {
  testConnection()
    .then(async () => {
      await ensureSchema();
      console.log("MySQL database connected.");
    })
    .catch((err) => {
      console.error(
        "MySQL connection failed:",
        err.message || err.code || "Database connection failed"
      );
    })
    .finally(() => {
      app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
      });
    });
}

module.exports = app;
