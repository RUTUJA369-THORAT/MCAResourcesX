const express = require("express");
const { pool } = require("../config/db");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
router.use(requireAuth);

router.get("/", async (req, res) => {
  const [rows] = await pool.query(
    "SELECT id, student_name AS name, category, rating, title, message, created_at AS createdAt FROM feedback WHERE user_id = ? ORDER BY created_at DESC",
    [req.dbUser.id]
  );
  res.json({ status: "ok", feedback: rows });
});

router.post("/", async (req, res) => {
  const body = req.body || {};
  const rating = Number(body.rating);
  const category = String(body.category || "").trim().slice(0, 80);
  const title = String(body.title || "").trim().slice(0, 100);
  const message = String(body.message || "").trim().slice(0, 5000);
  if (!category || !title || !message || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ status: "error", message: "Valid feedback details are required." });
  }
  const [result] = await pool.query(
    "INSERT INTO feedback (user_id, student_name, category, rating, title, message) VALUES (?, ?, ?, ?, ?, ?)",
    [req.dbUser.id, String(body.name || "").trim().slice(0, 150), category, rating, title, message]
  );
  res.status(201).json({ status: "ok", id: result.insertId });
});

router.delete("/:id", async (req, res) => {
  const [result] = await pool.query("DELETE FROM feedback WHERE id = ? AND user_id = ?", [Number(req.params.id), req.dbUser.id]);
  if (!result.affectedRows) return res.status(404).json({ status: "error", message: "Feedback not found." });
  res.json({ status: "ok" });
});

module.exports = router;
