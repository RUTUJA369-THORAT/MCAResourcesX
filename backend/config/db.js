const mysql = require("mysql2/promise");
const fs = require("fs");
const path = require("path");

const poolConfig = {
  host: process.env.MYSQLHOST || process.env.DB_HOST,
  port: Number(process.env.MYSQLPORT || process.env.DB_PORT || 3306),
  user: process.env.MYSQLUSER || process.env.DB_USER,
  password:
    process.env.MYSQLPASSWORD !== undefined
      ? process.env.MYSQLPASSWORD
      : process.env.DB_PASSWORD,
  database: process.env.MYSQLDATABASE || process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
};

if (process.env.DB_SSL === "true" || process.env.MYSQL_SSL === "true") {
  poolConfig.ssl = { rejectUnauthorized: false };
} else if (
  poolConfig.host === "localhost" ||
  poolConfig.host === "127.0.0.1"
) {
  poolConfig.allowPublicKeyRetrieval = true;
}

const pool = mysql.createPool(poolConfig);

let usersTableReady = false;
let schemaReady = false;

async function testConnection() {
  const connection = await pool.getConnection();
  try {
    await connection.ping();
    return true;
  } finally {
    connection.release();
  }
}

async function ensureUsersTable() {
  await ensureSchema();
  usersTableReady = true;
}

async function ensureSchema() {
  if (schemaReady) return;

  const schemaPath = path.join(__dirname, "..", "database", "schema.sql");
  let schema = fs.readFileSync(schemaPath, "utf8");
  schema = schema
    .replace(/CREATE DATABASE IF NOT EXISTS[\s\S]*?;\s*USE\s+\w+\s*;/i, "")
    .replace(/-- ============================================\s*-- VERIFICATION[\s\S]*$/i, "")
    .replace(/^\s*--.*$/gm, "");

  const statements = schema
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    await pool.query(statement);
  }

  // Existing installations created before notification dismissal support need
  // this one non-destructive migration.
  try {
    await pool.query(
      "ALTER TABLE user_notification_status ADD COLUMN is_dismissed BOOLEAN DEFAULT FALSE AFTER is_read"
    );
  } catch (error) {
    if (error.code !== "ER_DUP_FIELDNAME") throw error;
  }

  schemaReady = true;
}

module.exports = { pool, testConnection, ensureUsersTable, ensureSchema };
