const express = require("express");
const { pool } = require("../config/db");
const { requireAuth } = require("../middleware/auth");
const { normalizeCourse, upsertUser, getProfile } = require("../services/users");

const router = express.Router();

function cleanText(value, limit = 0) {
  if (value === undefined || value === null) return "";
  return String(value).trim().slice(0, limit || undefined);
}

router.get("/me", requireAuth, async (req, res) => {
  try {
    res.json({ status: "ok", user: req.dbUser, profile: await getProfile(req.dbUser.id) });
  } catch (error) {
    res.status(500).json({ status: "error", message: error.message || "Failed to load user profile." });
  }
});

router.post("/sync", requireAuth, async (req, res) => {
  try {
    const { fullName, course } = req.body || {};
    if (fullName !== undefined && typeof fullName !== "string") {
      return res.status(400).json({ status: "error", message: "Invalid fullName." });
    }
    if (course !== undefined && typeof course !== "string") {
      return res.status(400).json({ status: "error", message: "Invalid course." });
    }
    const user = await upsertUser(req.user, { fullName, course });
    res.json({ status: "ok", user, profile: await getProfile(user.id) });
  } catch (error) {
    res.status(500).json({ status: "error", message: error.message || "Failed to sync user session." });
  }
});

router.put("/profile", requireAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const fullName = cleanText(body.fullName, 150);
    const course = normalizeCourse(body.course) || "MCA";
    if (fullName.length < 2) {
      return res.status(400).json({ status: "error", message: "Full name must be at least 2 characters." });
    }

    const user = await upsertUser(req.user, { fullName, course });
    const semester = ["Semester 1", "Semester 2", "Semester 3", "Semester 4", "Completed"].includes(body.semester) ? body.semester : "Semester 1";
    const studyMode = ["Regular", "Online", "Distance"].includes(body.studyMode) ? body.studyMode : "Regular";
    const preferredLanguage = ["English", "Hindi", "Marathi"].includes(body.language) ? body.language : "English";

    await pool.query(
      `INSERT INTO user_profiles (user_id, phone, college, semester, study_mode, preferred_language, skills, learning_goal)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE phone=VALUES(phone), college=VALUES(college), semester=VALUES(semester),
         study_mode=VALUES(study_mode), preferred_language=VALUES(preferred_language), skills=VALUES(skills),
         learning_goal=VALUES(learning_goal)`,
      [user.id, cleanText(body.phone, 15), cleanText(body.college, 200), semester, studyMode,
        preferredLanguage, cleanText(body.skills, 500), cleanText(body.goal, 5000)]
    );
    res.json({ status: "ok", user, profile: await getProfile(user.id) });
  } catch (error) {
    res.status(500).json({ status: "error", message: error.message || "Failed to update profile." });
  }
});

module.exports = router;
