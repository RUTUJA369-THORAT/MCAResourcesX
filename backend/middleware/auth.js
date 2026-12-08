const { supabase } = require("../config/supabase");
const { upsertUser } = require("../services/users");

async function requireAuth(req, res, next) {
  try {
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

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data || !data.user) {
      return res.status(401).json({
        status: "error",
        message: (error && error.message) || "Invalid or expired token.",
      });
    }

    req.user = data.user;
    req.dbUser = await upsertUser(data.user);
    if (!req.dbUser.is_active) {
      return res.status(403).json({ status: "error", message: "This account is inactive." });
    }
    next();
  } catch (err) {
    return res.status(401).json({
      status: "error",
      message: "Authentication verification failed.",
    });
  }
}

function requireAdmin(req, res, next) {
  if (!req.dbUser || req.dbUser.role !== "admin") {
    return res.status(403).json({ status: "error", message: "Administrator access is required." });
  }
  next();
}

module.exports = { requireAuth, requireAdmin };
