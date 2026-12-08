const path = require("path");
const { pool } = require("../config/db");
const { supabase } = require("../config/supabase");

const DEFAULT_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "mca-resources";

async function ensureResourcesTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS resources (
      id INT AUTO_INCREMENT PRIMARY KEY,
      created_by INT NULL,
      title VARCHAR(200) NOT NULL,
      category ENUM('Notes', 'Syllabus', 'Question Paper', 'Project', 'Coding', 'Placement') NOT NULL,
      semester ENUM('All Semesters', 'Semester 1', 'Semester 2', 'Semester 3', 'Semester 4') NOT NULL DEFAULT 'All Semesters',
      url VARCHAR(500) NOT NULL DEFAULT '',
      description TEXT NULL,
      is_published TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
}

async function listBucketFilesRecursive(bucket, prefix = "") {
  const results = [];
  let offset = 0;
  const limit = 100;

  while (true) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(prefix, { limit, offset, sortBy: { column: "name", order: "asc" } });

    if (error) {
      throw new Error(`Supabase Storage list failed: ${error.message}`);
    }
    if (!data || data.length === 0) break;

    for (const item of data) {
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) {
        const nested = await listBucketFilesRecursive(bucket, fullPath);
        results.push(...nested);
      } else {
        results.push({
          path: fullPath,
          name: item.name,
          size: (item.metadata && item.metadata.size) || 0,
          mimetype: (item.metadata && item.metadata.mimetype) || "",
        });
      }
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return results;
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "PDF";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function inferMetadata(file) {
  const baseName = path.basename(file.name, path.extname(file.name));
  const title = baseName.replace(/\s+/g, " ").trim().slice(0, 200);
  const lowerPath = file.path.toLowerCase();

  let category = "Notes";
  if (
    lowerPath.startsWith("question papers/") ||
    /\b(pyq|pattern|backlog|qp|paper|april|apr|nov|dec|oct)\b/i.test(baseName)
  ) {
    category = "Question Paper";
  } else if (/\bsyllabus\b/i.test(baseName)) {
    category = "Syllabus";
  }

  let semester = "All Semesters";
  if (/\bsem(ester)?[\s_-]*(iv|4)\b/i.test(baseName)) {
    semester = "Semester 4";
  } else if (/\bsem(ester)?[\s_-]*(iii|3)\b/i.test(baseName)) {
    semester = "Semester 3";
  } else if (/\bsem(ester)?[\s_-]*(ii|2)\b/i.test(baseName)) {
    semester = "Semester 2";
  } else if (/\bsem(ester)?[\s_-]*(i|1)\b/i.test(baseName)) {
    semester = "Semester 1";
  }

  const folder = path.dirname(file.path);
  const sizeText = formatBytes(file.size);
  const description = `PDF (${sizeText}) • Folder: ${folder === "." ? "root" : folder} • File: ${file.name}`;

  return { title, category, semester, description };
}

async function syncStoragePdfsToMySql(bucket = DEFAULT_BUCKET) {
  if (!supabase) {
    throw new Error("Supabase client is not configured.");
  }

  await ensureResourcesTable();

  const allFiles = await listBucketFilesRecursive(bucket);
  const pdfFiles = allFiles.filter((f) =>
    f.name.toLowerCase().endsWith(".pdf")
  );

  const [existingRows] = await pool.query("SELECT url FROM resources");
  const existingUrls = new Set(existingRows.map((row) => row.url));

  let inserted = 0;
  let skipped = 0;

  for (const file of pdfFiles) {
    const { data } = supabase.storage.from(bucket).getPublicUrl(file.path);
    const publicUrl = data && data.publicUrl ? data.publicUrl : "";

    if (!publicUrl || existingUrls.has(publicUrl)) {
      skipped++;
      continue;
    }

    const meta = inferMetadata(file);
    await pool.query(
      `INSERT INTO resources (title, category, semester, url, description, is_published)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [meta.title, meta.category, meta.semester, publicUrl, meta.description]
    );
    existingUrls.add(publicUrl);
    inserted++;
  }

  return {
    bucket,
    totalPdfFiles: pdfFiles.length,
    inserted,
    skipped,
  };
}

module.exports = {
  DEFAULT_BUCKET,
  ensureResourcesTable,
  syncStoragePdfsToMySql,
};
