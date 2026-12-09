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

const configPath = path.join(__dirname, "assets", "config.js");
const isProduction =
  process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
const localEnv = isProduction
  ? {}
  : loadEnvFile(path.join(__dirname, ".env"));

const getEnv = (key, fallback = "") =>
  process.env[key] !== undefined ? process.env[key] : (localEnv[key] ?? fallback);

const apiBaseUrl = getEnv(
  "API_BASE_URL",
  isProduction ? "" : "http://localhost:5000"
).replace(/\/+$/, "");

const supabaseUrl = getEnv("SUPABASE_URL", "").replace(/\/+$/, "");
const supabasePublishableKey = getEnv("SUPABASE_PUBLISHABLE_KEY", "");
const googleClientId = getEnv("GOOGLE_CLIENT_ID", "");
const oauthRedirectUrl = getEnv("OAUTH_REDIRECT_URL", "");

if (isProduction) {
  if (!apiBaseUrl || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(apiBaseUrl)) {
    throw new Error(
      "Production build failed: API_BASE_URL must be set to a non-localhost URL in Vercel Environment Variables."
    );
  }
  if (!supabaseUrl || !supabasePublishableKey) {
    throw new Error(
      "Production build failed: SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are required in Vercel Environment Variables."
    );
  }
}

const config = {
  NODE_ENV: isProduction ? "production" : getEnv("NODE_ENV", "development"),
  API_BASE_URL: apiBaseUrl,
  SUPABASE_URL: supabaseUrl,
  SUPABASE_PUBLISHABLE_KEY: supabasePublishableKey,
  GOOGLE_CLIENT_ID: googleClientId,
  OAUTH_REDIRECT_URL: oauthRedirectUrl,
};

const output = `window.APP_CONFIG = ${JSON.stringify(config, null, 2)};\n`;
fs.writeFileSync(configPath, output, "utf8");
console.log("Generated assets/config.js with API_BASE_URL =", config.API_BASE_URL);
