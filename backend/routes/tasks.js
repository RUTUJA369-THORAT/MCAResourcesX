const express = require("express");
const { pool } = require("../config/db");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
const priorities = new Set(["Low", "Medium", "High"]);

function taskValues(body = {}) {
  const title = String(body.title || "").trim().slice(0, 100);
  const subject = String(body.subject || "").trim().slice(0, 80);
  const dueDate = String(body.date || body.due_date || "").trim();
  if (!title || !subject || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return null;
  const time = /^\d{2}:\d{2}$/.test(String(body.time || "")) ? body.time : null;
  return [title, subject, dueDate, time, priorities.has(body.priority) ? body.priority : "Medium",
    String(body.description || body.notes || "").trim().slice(0, 500), Boolean(body.completed ?? body.is_completed)];
}

router.use(requireAuth);

router.get("/", async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, title, subject, DATE_FORMAT(due_date, '%Y-%m-%d') AS date,
      TIME_FORMAT(study_time, '%H:%i') AS time, priority, notes AS description,
      is_completed AS completed, created_at AS createdAt, updated_at AS updatedAt
     FROM study_tasks WHERE user_id = ? ORDER BY is_completed, due_date, study_time`, [req.dbUser.id]
  );
  res.json({ status: "ok", tasks: rows });
});

router.post("/", async (req, res) => {
  const values = taskValues(req.body);
  if (!values) return res.status(400).json({ status: "error", message: "Title, subject, and a valid due date are required." });
  const [result] = await pool.query(
    `INSERT INTO study_tasks (user_id, title, subject, due_date, study_time, priority, notes, is_completed, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, IF(?, NOW(), NULL))`,
    [req.dbUser.id, ...values, values[6]]
  );
  res.status(201).json({ status: "ok", id: result.insertId });
});

router.put("/:id", async (req, res) => {
  const values = taskValues(req.body);
  if (!values) return res.status(400).json({ status: "error", message: "Title, subject, and a valid due date are required." });
  const [result] = await pool.query(
    `UPDATE study_tasks SET title=?, subject=?, due_date=?, study_time=?, priority=?, notes=?, is_completed=?,
       completed_at=IF(?, COALESCE(completed_at, NOW()), NULL)
     WHERE id=? AND user_id=?`, [...values, values[6], Number(req.params.id), req.dbUser.id]
  );
  if (!result.affectedRows) return res.status(404).json({ status: "error", message: "Task not found." });
  res.json({ status: "ok" });
});

router.delete("/:id", async (req, res) => {
  const [result] = await pool.query("DELETE FROM study_tasks WHERE id = ? AND user_id = ?", [Number(req.params.id), req.dbUser.id]);
  if (!result.affectedRows) return res.status(404).json({ status: "error", message: "Task not found." });
  res.json({ status: "ok" });
});

module.exports = router;
