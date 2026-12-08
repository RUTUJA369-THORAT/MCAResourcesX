const { pool, ensureSchema } = require("../config/db");

const ALLOWED_COURSES = new Set(["MCA", "BCA", "Other"]);

function normalizeCourse(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return ALLOWED_COURSES.has(trimmed) ? trimmed : "";
}

async function upsertUser(authUser, overrides = {}) {
  await ensureSchema();
  const meta = authUser.user_metadata || {};
  const fullName = String(
    typeof overrides.fullName === "string" && overrides.fullName.trim()
      ? overrides.fullName.trim()
      : meta.full_name || meta.name || ""
  ).slice(0, 150);
  const course = normalizeCourse(overrides.course) || normalizeCourse(meta.course) || "MCA";
  const provider = (authUser.app_metadata && authUser.app_metadata.provider) || "email";

  await pool.query(
    `INSERT INTO users (supabase_uid, email, full_name, course, provider)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE email = VALUES(email),
       full_name = COALESCE(NULLIF(VALUES(full_name), ''), full_name),
       course = COALESCE(NULLIF(VALUES(course), ''), course), provider = VALUES(provider)`,
    [authUser.id, authUser.email, fullName, course, provider]
  );
  const [rows] = await pool.query(
    `SELECT id, supabase_uid, email, full_name, course, provider, role, is_active, created_at, updated_at
     FROM users WHERE supabase_uid = ? LIMIT 1`,
    [authUser.id]
  );
  return rows[0];
}

async function getProfile(userId) {
  const [rows] = await pool.query("SELECT * FROM user_profiles WHERE user_id = ? LIMIT 1", [userId]);
  return rows[0] || null;
}

module.exports = { normalizeCourse, upsertUser, getProfile };
