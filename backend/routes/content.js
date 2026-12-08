const express = require("express");
const { pool } = require("../config/db");
const { requireAuth, requireAdmin } = require("../middleware/auth");

const router = express.Router();
const categories = new Set(["Notes", "Syllabus", "Question Paper", "Project", "Coding", "Placement"]);
const semesters = new Set(["All Semesters", "Semester 1", "Semester 2", "Semester 3", "Semester 4"]);

function resourceValues(body = {}) {
  const title = String(body.title || "").trim().slice(0, 200);
  const category = String(body.category || "").trim();
  if (!title || !categories.has(category)) return null;
  const url = String(body.url || "").trim().slice(0, 500);
  if (url && !/^https?:\/\//i.test(url)) return null;
  return [title, category, semesters.has(body.semester) ? body.semester : "All Semesters", url,
    String(body.description || "").trim().slice(0, 5000), body.isPublished !== false];
}

router.get("/resources", async (_req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, title, category, semester, url, description, is_published AS isPublished, created_at AS createdAt, updated_at AS updatedAt
       FROM resources WHERE is_published = TRUE ORDER BY created_at DESC`
    );
    res.json({ status: "ok", resources: rows });
  } catch (error) { next(error); }
});

router.get("/admin/resources", requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const [rows] = await pool.query("SELECT id, title, category, semester, url, description, is_published AS isPublished, created_at AS createdAt FROM resources ORDER BY created_at DESC");
    res.json({ status: "ok", resources: rows });
  } catch (error) { next(error); }
});

router.post("/admin/resources", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const values = resourceValues(req.body);
    if (!values) return res.status(400).json({ status: "error", message: "Valid title, category, and URL are required." });
    const [result] = await pool.query(
      "INSERT INTO resources (created_by, title, category, semester, url, description, is_published) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [req.dbUser.id, ...values]
    );
    res.status(201).json({ status: "ok", id: result.insertId });
  } catch (error) { next(error); }
});

router.put("/admin/resources/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const values = resourceValues(req.body);
    if (!values) return res.status(400).json({ status: "error", message: "Valid title, category, and URL are required." });
    const [result] = await pool.query(
      "UPDATE resources SET title=?, category=?, semester=?, url=?, description=?, is_published=? WHERE id=?",
      [...values, Number(req.params.id)]
    );
    if (!result.affectedRows) return res.status(404).json({ status: "error", message: "Resource not found." });
    res.json({ status: "ok" });
  } catch (error) { next(error); }
});

router.delete("/admin/resources/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [result] = await pool.query("DELETE FROM resources WHERE id = ?", [Number(req.params.id)]);
    if (!result.affectedRows) return res.status(404).json({ status: "error", message: "Resource not found." });
    res.json({ status: "ok" });
  } catch (error) { next(error); }
});

router.get("/announcements", async (_req, res, next) => {
  try {
    const [rows] = await pool.query("SELECT id, title, message, created_at AS createdAt FROM announcements WHERE is_published = TRUE ORDER BY created_at DESC");
    res.json({ status: "ok", announcements: rows });
  } catch (error) { next(error); }
});

router.get("/admin/announcements", requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const [rows] = await pool.query("SELECT id, title, message, is_published AS isPublished, created_at AS createdAt FROM announcements ORDER BY created_at DESC");
    res.json({ status: "ok", announcements: rows });
  } catch (error) { next(error); }
});

router.post("/admin/announcements", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const title = String(req.body?.title || "").trim().slice(0, 200);
    const message = String(req.body?.message || "").trim().slice(0, 5000);
    if (!title || !message) return res.status(400).json({ status: "error", message: "Title and message are required." });
    const [result] = await pool.query("INSERT INTO announcements (created_by, title, message) VALUES (?, ?, ?)", [req.dbUser.id, title, message]);
    res.status(201).json({ status: "ok", id: result.insertId });
  } catch (error) { next(error); }
});

router.delete("/admin/announcements/:id", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [result] = await pool.query("DELETE FROM announcements WHERE id = ?", [Number(req.params.id)]);
    if (!result.affectedRows) return res.status(404).json({ status: "error", message: "Announcement not found." });
    res.json({ status: "ok" });
  } catch (error) { next(error); }
});

router.get("/notifications", requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT n.id, n.type, n.icon, n.title, n.message, n.link, n.published_at AS date,
        COALESCE(s.is_read, FALSE) AS isRead
       FROM notifications n LEFT JOIN user_notification_status s
        ON s.notification_id=n.id AND s.user_id=?
       WHERE n.published_at <= NOW() AND COALESCE(s.is_dismissed, FALSE)=FALSE
       ORDER BY n.published_at DESC`, [req.dbUser.id]
    );
    const [prefs] = await pool.query("SELECT show_exams, show_assignments, show_announcements, show_resources FROM notification_preferences WHERE user_id=?", [req.dbUser.id]);
    res.json({ status: "ok", notifications: rows, preferences: prefs[0] || { show_exams: true, show_assignments: true, show_announcements: true, show_resources: true } });
  } catch (error) { next(error); }
});

router.put("/notifications/:id/read", requireAuth, async (req, res, next) => {
  try {
    await pool.query(
      `INSERT INTO user_notification_status (user_id, notification_id, is_read, read_at)
       VALUES (?, ?, TRUE, NOW()) ON DUPLICATE KEY UPDATE is_read=TRUE, read_at=COALESCE(read_at, NOW())`,
      [req.dbUser.id, Number(req.params.id)]
    );
    res.json({ status: "ok" });
  } catch (error) { next(error); }
});

router.delete("/notifications/:id", requireAuth, async (req, res, next) => {
  try {
    await pool.query(
      `INSERT INTO user_notification_status (user_id, notification_id, is_dismissed)
       VALUES (?, ?, TRUE) ON DUPLICATE KEY UPDATE is_dismissed=TRUE`, [req.dbUser.id, Number(req.params.id)]
    );
    res.json({ status: "ok" });
  } catch (error) { next(error); }
});

router.put("/notification-preferences", requireAuth, async (req, res, next) => {
  try {
    const body = req.body || {};
    const values = ["showExams", "showAssignments", "showAnnouncements", "showResources"].map((key) => body[key] !== false);
    await pool.query(
      `INSERT INTO notification_preferences (user_id, show_exams, show_assignments, show_announcements, show_resources)
       VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE show_exams=VALUES(show_exams),
       show_assignments=VALUES(show_assignments), show_announcements=VALUES(show_announcements), show_resources=VALUES(show_resources)`,
      [req.dbUser.id, ...values]
    );
    res.json({ status: "ok" });
  } catch (error) { next(error); }
});

module.exports = router;
