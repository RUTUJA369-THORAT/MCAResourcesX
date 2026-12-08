const fs = require("fs");
const path = require("path");

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return {};
  const result = {};
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, "");
    result[key] = value;
  }
  return result;
}

const localEnv = loadEnvFile(path.join(__dirname, ".env"));
const getEnv = (key, fallback = "") =>
  process.env[key] !== undefined ? process.env[key] : (localEnv[key] ?? fallback);

const config = {
  NODE_ENV: getEnv("NODE_ENV", "development"),
  API_BASE_URL: getEnv("API_BASE_URL", "http://localhost:5000").replace(/\/+$/, ""),
  SUPABASE_URL: getEnv("SUPABASE_URL", "").replace(/\/+$/, ""),
  SUPABASE_PUBLISHABLE_KEY: getEnv("SUPABASE_PUBLISHABLE_KEY", ""),
  GOOGLE_CLIENT_ID: getEnv("GOOGLE_CLIENT_ID", ""),
  OAUTH_REDIRECT_URL: getEnv("OAUTH_REDIRECT_URL", ""),
};

const output = `window.APP_CONFIG = ${JSON.stringify(config, null, 2)};\n`;
fs.writeFileSync(path.join(__dirname, "assets", "config.js"), output, "utf8");
console.log("Generated assets/config.js with API_BASE_URL =", config.API_BASE_URL);
