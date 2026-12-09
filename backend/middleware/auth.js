const { supabase } = require("../config/supabase");
const { upsertUser } = require("../services/users");

async function requireAuth(req, res, next) {
  if (!supabase) {
    return res.status(500).json({
      status: "error",
      message: "Supabase authentication is not configured on the server.",
    });
  }

  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      status: "error",
      message: "Authorization token is required.",
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      status: "error",
      message: "Authorization token is empty.",
    });
  }

  let authData;
  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data || !data.user) {
      return res.status(401).json({
        status: "error",
        message: (error && error.message) || "Invalid or expired token.",
      });
    }
    authData = data.user;
  } catch (jwtErr) {
    return res.status(503).json({
      status: "error",
      message: "Authentication service temporarily unavailable.",
    });
  }

  try {
    req.user = authData;
    req.dbUser = await upsertUser(authData);
    if (!req.dbUser || !req.dbUser.is_active) {
      return res.status(403).json({
        status: "error",
        message: "This account is inactive.",
      });
    }
    return next();
  } catch (dbErr) {
    const status = dbErr.statusCode || 500;
    console.error("Database user sync error in requireAuth:", dbErr.message);
    return res.status(status).json({
      status: "error",
      message:
        status === 409 || status === 400
          ? dbErr.message
          : "Database error while loading user account.",
    });
  }
}

function requireAdmin(req, res, next) {
  if (!req.dbUser || req.dbUser.role !== "admin") {
    return res.status(403).json({
      status: "error",
      message: "Administrator access is required.",
    });
  }
  next();
}

module.exports = { requireAuth, requireAdmin };
