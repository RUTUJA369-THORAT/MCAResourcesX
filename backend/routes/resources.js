const path = require("path");
const express = require("express");
const { pool } = require("../config/db");
const { supabase } = require("../config/supabase");
const { requireAuth } = require("../middleware/auth");
const {
  DEFAULT_BUCKET,
  ensureResourcesTable,
  syncStoragePdfsToMySql,
} = require("../services/storageSync");

const router = express.Router();

function extractStoragePath(url, bucket) {
  const marker = `/storage/v1/object/public/${bucket}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length));
}

router.get("/", async (req, res) => {
  try {
    await ensureResourcesTable();

    const conditions = ["is_published = 1"];
    const params = [];

    if (req.query.category) {
      conditions.push("category = ?");
      params.push(String(req.query.category).trim());
    }
    if (req.query.semester) {
      conditions.push("semester = ?");
      params.push(String(req.query.semester).trim());
    }
    if (req.query.q) {
      const term = `%${String(req.query.q).trim()}%`;
      conditions.push("(title LIKE ? OR description LIKE ?)");
      params.push(term, term);
    }

    const sql = `
      SELECT id, title, category, semester, url, description, created_at
      FROM resources
      WHERE ${conditions.join(" AND ")}
      ORDER BY id ASC
    `;
    const [rows] = await pool.query(sql, params);

    const resources = rows.map((row) => ({
      ...row,
      view_path: `/api/resources/${row.id}/file`,
      download_path: `/api/resources/${row.id}/file?download=1`,
    }));

    res.json({
      status: "ok",
      count: resources.length,
      resources,
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      message: error.message || "Failed to load resources.",
    });
  }
});

router.get("/:id/file", async (req, res) => {
  try {
    await ensureResourcesTable();
    const resourceId = Number(req.params.id);
    if (!Number.isInteger(resourceId) || resourceId <= 0) {
      return res.status(400).json({ status: "error", message: "Invalid resource ID." });
    }

    const [rows] = await pool.query(
      "SELECT id, title, url FROM resources WHERE id = ? AND is_published = 1 LIMIT 1",
      [resourceId]
    );
    if (!rows.length || !rows[0].url) {
      return res.status(404).json({ status: "error", message: "Resource not found." });
    }

    const resourceUrl = rows[0].url;
    const storagePath = extractStoragePath(resourceUrl, DEFAULT_BUCKET);

    if (!storagePath || !supabase) {
      return res.redirect(302, resourceUrl);
    }

    const isDownload = req.query.download === "1";
    const options = isDownload
      ? { download: path.basename(storagePath) }
      : undefined;

    const { data, error } = await supabase.storage
      .from(DEFAULT_BUCKET)
      .createSignedUrl(storagePath, 3600, options);

    if (error || !data || !data.signedUrl) {
      return res.status(502).json({
        status: "error",
        message: (error && error.message) || "Could not generate file access URL.",
      });
    }

    return res.redirect(302, data.signedUrl);
  } catch (error) {
    return res.status(500).json({
      status: "error",
      message: error.message || "Failed to access resource file.",
    });
  }
});

router.post("/sync", requireAuth, async (req, res) => {
  try {
    const result = await syncStoragePdfsToMySql();
    res.json({ status: "ok", ...result });
  } catch (error) {
    res.status(500).json({
      status: "error",
      message: error.message || "Storage sync failed.",
    });
  }
});

module.exports = router;
