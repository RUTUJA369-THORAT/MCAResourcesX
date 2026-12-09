const { pool, ensureSchema } = require("../config/db");
const { supabase } = require("../config/supabase");

const ALLOWED_COURSES = new Set(["MCA", "BCA", "Other"]);

function normalizeCourse(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return ALLOWED_COURSES.has(trimmed) ? trimmed : "";
}

const USER_SELECT_SQL = `
  SELECT id, supabase_uid, email, full_name, course, provider, role, is_active, created_at, updated_at
  FROM users
`;

async function canReclaimOrphanedEmailRow(existingUid, authUser) {
  if (!supabase) return false;

  const isVerifiedEmail =
    Boolean(authUser.email_confirmed_at) ||
    Boolean(authUser.user_metadata && authUser.user_metadata.email_verified) ||
    ((authUser.app_metadata && authUser.app_metadata.provider) || "email") !== "email";

  if (!isVerifiedEmail) return false;

  const { data, error } = await supabase.auth.admin.getUserById(existingUid);
  if (data && data.user) {
    // Another valid Supabase Auth user actively owns that UID — never overwrite it.
    return false;
  }

  // Only reclaim if Supabase confirms the old UID no longer exists.
  if (error && (error.status === 404 || /not found/i.test(error.message || ""))) {
    return true;
  }
  return false;
}

async function upsertUser(authUser, overrides = {}) {
  await ensureSchema();

  if (!authUser || !authUser.id || !authUser.email) {
    const err = new Error("Authenticated user is missing required id or email.");
    err.statusCode = 400;
    throw err;
  }

  const meta = authUser.user_metadata || {};
  const fullName = String(
    typeof overrides.fullName === "string" && overrides.fullName.trim()
      ? overrides.fullName.trim()
      : meta.full_name || meta.name || ""
  ).slice(0, 150);
  const course = normalizeCourse(overrides.course) || normalizeCourse(meta.course) || "MCA";
  const provider = (authUser.app_metadata && authUser.app_metadata.provider) || "email";

  // 1. Primary lookup by Supabase UID
  const [byUidRows] = await pool.query(
    `${USER_SELECT_SQL} WHERE supabase_uid = ? LIMIT 1`,
    [authUser.id]
  );

  if (byUidRows.length > 0) {
    await pool.query(
      `UPDATE users
       SET email = ?,
           full_name = COALESCE(NULLIF(?, ''), full_name),
           course = COALESCE(NULLIF(?, ''), course),
           provider = ?
       WHERE supabase_uid = ?`,
      [authUser.email, fullName, course, provider, authUser.id]
    );
    const [updatedRows] = await pool.query(
      `${USER_SELECT_SQL} WHERE supabase_uid = ? LIMIT 1`,
      [authUser.id]
    );
    return updatedRows[0];
  }

  // 2. Check for existing row with the same email
  const [byEmailRows] = await pool.query(
    `${USER_SELECT_SQL} WHERE email = ? LIMIT 1`,
    [authUser.email]
  );

  if (byEmailRows.length > 0) {
    const existing = byEmailRows[0];
    const canReclaim = await canReclaimOrphanedEmailRow(existing.supabase_uid, authUser);

    if (!canReclaim) {
      const conflictErr = new Error(
        "Email is already associated with another active account."
      );
      conflictErr.statusCode = 409;
      throw conflictErr;
    }

    await pool.query(
      `UPDATE users
       SET supabase_uid = ?,
           full_name = COALESCE(NULLIF(?, ''), full_name),
           course = COALESCE(NULLIF(?, ''), course),
           provider = ?
       WHERE id = ?`,
      [authUser.id, fullName, course, provider, existing.id]
    );

    const [reclaimedRows] = await pool.query(
      `${USER_SELECT_SQL} WHERE id = ? LIMIT 1`,
      [existing.id]
    );
    return reclaimedRows[0];
  }

  // 3. Insert new user
  await pool.query(
    `INSERT INTO users (supabase_uid, email, full_name, course, provider)
     VALUES (?, ?, ?, ?, ?)`,
    [authUser.id, authUser.email, fullName, course, provider]
  );

  const [insertedRows] = await pool.query(
    `${USER_SELECT_SQL} WHERE supabase_uid = ? LIMIT 1`,
    [authUser.id]
  );
  return insertedRows[0];
}

async function getProfile(userId) {
  const [rows] = await pool.query(
    "SELECT * FROM user_profiles WHERE user_id = ? LIMIT 1",
    [userId]
  );
  return rows[0] || null;
}

module.exports = { normalizeCourse, upsertUser, getProfile };
