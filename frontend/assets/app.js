const APP_CONFIG = window.APP_CONFIG || {};
const isLocalHost =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "";
const configuredApiBaseUrl = (APP_CONFIG.API_BASE_URL || "").replace(/\/+$/, "");

let API_BASE_URL = configuredApiBaseUrl;
if (!API_BASE_URL && isLocalHost) {
    API_BASE_URL = "http://localhost:5000";
} else if (
    !isLocalHost &&
    (!API_BASE_URL ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(API_BASE_URL))
) {
    console.error("Production API_BASE_URL is missing or points to localhost.");
    API_BASE_URL = "";
}

const PROTECTED_PAGES = new Set([
    "resources.html",
    "papers.html",
    "syllabus.html",
    "dashboard.html",
    "profile.html",
    "admin.html",
    "study-planner.html",
    "feedback.html",
    "notifications.html",
]);
const DEMO_STORAGE_KEY = "mcaDemoSession";

function getDemoSession() {
    try {
        const raw = localStorage.getItem(DEMO_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.email) return parsed;
    } catch {}
    return null;
}

function loginAsDemoUser() {
    const demoUser = {
        id: "demo-student",
        email: "demo@mcaresourcesx.local",
        full_name: "Demo Student",
        course: "MCA",
        provider: "demo",
        role: "student",
        is_active: 1,
    };
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(demoUser));
    return demoUser;
}

function getCurrentPageName() {
    const parts = window.location.pathname.split("/").filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "index.html";
}

if (PROTECTED_PAGES.has(getCurrentPageName())) {
    document.documentElement.style.visibility = "hidden";
}

let supabaseClientInstance = null;
let authListenerBound = false;
let pendingVerificationPromise = null;

function bindAuthStateListener(client) {
    if (authListenerBound || !client) return;
    authListenerBound = true;

    client.auth.onAuthStateChange(function (event, session) {
        if (event === "SIGNED_OUT") {
            updateNavbarAuthState(false, null);
            const page = getCurrentPageName();
            if (PROTECTED_PAGES.has(page)) {
                const target = encodeURIComponent(page + window.location.search);
                window.location.replace(`login.html?redirect=${target}`);
            }
            return;
        }

        if ((event === "TOKEN_REFRESHED" || event === "SIGNED_IN") && session) {
            updateNavbarAuthState(true, session.user);
        }
    });
}

function getSupabaseClient() {
    if (supabaseClientInstance) return supabaseClientInstance;
    if (
        !window.supabase ||
        !APP_CONFIG.SUPABASE_URL ||
        !APP_CONFIG.SUPABASE_PUBLISHABLE_KEY
    ) {
        return null;
    }
    supabaseClientInstance = window.supabase.createClient(
        APP_CONFIG.SUPABASE_URL,
        APP_CONFIG.SUPABASE_PUBLISHABLE_KEY,
        {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true,
            },
        }
    );
    bindAuthStateListener(supabaseClientInstance);
    return supabaseClientInstance;
}

function getOAuthRedirectUrl(targetPage = "dashboard.html") {
    if (APP_CONFIG.OAUTH_REDIRECT_URL) {
        return APP_CONFIG.OAUTH_REDIRECT_URL;
    }
    return new URL(targetPage, window.location.href).href;
}

function consumePostLoginRedirect() {
    try {
        const saved = sessionStorage.getItem("postLoginRedirect");
        if (saved && !saved.startsWith("http") && !saved.startsWith("//")) {
            sessionStorage.removeItem("postLoginRedirect");
            return saved;
        }
    } catch {}
    return null;
}

async function checkApiHealth() {
    const response = await fetch(`${API_BASE_URL}/api/health`);
    if (!response.ok) {
        throw new Error(`API health check failed (${response.status})`);
    }
    return response.json();
}

async function syncUserWithBackend(accessToken, extra = {}) {
    const response = await fetch(`${API_BASE_URL}/api/auth/sync`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(extra),
    });
    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.message || "Failed to sync user session.");
    }
    return data.user;
}

async function waitForUrlCallbackSession(client) {
    const hasCallbackParams =
        window.location.hash.includes("access_token") ||
        window.location.search.includes("code=");
    if (!hasCallbackParams) return null;

    return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                sub?.data?.subscription?.unsubscribe();
                resolve(null);
            }
        }, 1500);

        const sub = client.auth.onAuthStateChange((event, session) => {
            if (!settled && session && (event === "SIGNED_IN" || event === "INITIAL_SESSION")) {
                settled = true;
                clearTimeout(timer);
                sub?.data?.subscription?.unsubscribe();
                resolve(session);
            }
        });
    });
}

async function fetchBackendMe(accessToken) {
    return fetch(`${API_BASE_URL}/api/auth/me`, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
        },
    });
}

async function verifyAuthSessionDetailed() {
    if (pendingVerificationPromise) {
        return pendingVerificationPromise;
    }

    pendingVerificationPromise = (async () => {
        const client = getSupabaseClient();
        if (!client) {
            const demoUser = getDemoSession();
            return demoUser
                ? { status: "authenticated", isDemo: true, session: null, user: demoUser, profile: null }
                : { status: "unauthenticated" };
        }

        const { data, error } = await client.auth.getSession();
        let session = !error && data ? data.session : null;

        if (!session) {
            session = await waitForUrlCallbackSession(client);
        }

        if (!session) {
            const demoUser = getDemoSession();
            return demoUser
                ? { status: "authenticated", isDemo: true, session: null, user: demoUser, profile: null }
                : { status: "unauthenticated" };
        }

        // Proactively refresh if expired or within 30 seconds of expiring
        const expiresAtMs = (session.expires_at || 0) * 1000;
        if (expiresAtMs && expiresAtMs <= Date.now() + 30000) {
            const { data: refreshed, error: refreshErr } =
                await client.auth.refreshSession();
            if (!refreshErr && refreshed && refreshed.session) {
                session = refreshed.session;
            }
        }

        if (
            window.location.hash.includes("access_token") ||
            window.location.search.includes("code=")
        ) {
            window.history.replaceState(null, "", window.location.pathname);
        }

        if (!API_BASE_URL) {
            return {
                status: "network_error",
                session,
                message: "Backend API URL is not configured.",
            };
        }

        try {
            let response = await fetchBackendMe(session.access_token);

            if (response.status === 401) {
                const { data: refreshed, error: refreshErr } =
                    await client.auth.refreshSession();
                if (!refreshErr && refreshed && refreshed.session) {
                    session = refreshed.session;
                    response = await fetchBackendMe(session.access_token);
                }
            }

            if (response.status === 401) {
                await client.auth.signOut();
                return { status: "unauthenticated" };
            }

            if (response.status === 403 || response.status === 409) {
                const errPayload = await response.json().catch(() => ({}));
                return {
                    status: "blocked",
                    session,
                    message: errPayload.message || "Access denied.",
                };
            }

            if (!response.ok) {
                return {
                    status: "network_error",
                    session,
                    message: `Server returned status ${response.status}.`,
                };
            }

            const payload = await response.json();
            return {
                status: "authenticated",
                session,
                user: payload.user,
                profile: payload.profile || null,
            };
        } catch (err) {
            return {
                status: "network_error",
                session,
                message: "Unable to reach the server right now.",
            };
        }
    })();

    try {
        return await pendingVerificationPromise;
    } finally {
        pendingVerificationPromise = null;
    }
}

async function verifyBackendSession() {
    const result = await verifyAuthSessionDetailed();
    return result.status === "authenticated" ? result : null;
}

async function updateBackendProfile(accessToken, profileData) {
    const response = await fetch(`${API_BASE_URL}/api/auth/profile`, {
        method: "PUT",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(profileData),
    });
    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.message || "Failed to update profile.");
    }
    return data;
}

async function apiRequest(path, options = {}) {
    const client = getSupabaseClient();
    const { data, error } = client ? await client.auth.getSession() : {};
    if (error || !data || !data.session) throw new Error("Please login to continue.");
    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${data.session.access_token}`,
            ...(options.headers || {}),
        },
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || "Request failed.");
    return payload;
}

async function logoutUser() {
    try {
        localStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {}
    const client = getSupabaseClient();
    if (client) {
        await client.auth.signOut();
    }
    window.location.href = "index.html";
}

function updateNavbarAuthState(isAuthenticated, user) {
    const navLinks = document.querySelector(".navbar .nav-links, .navbar #navLinks");
    if (!navLinks) return;

    const existingAuthControl =
        navLinks.querySelector('a[href="login.html"]') ||
        navLinks.querySelector('a[href="#logout"]');
    if (!existingAuthControl) return;

    const existingDash = navLinks.querySelector('a[data-auth-dashboard="1"]');

    if (!isAuthenticated) {
        if (existingDash) existingDash.remove();
        existingAuthControl.textContent = "Login";
        existingAuthControl.href = "login.html";
        return;
    }

    if (!navLinks.querySelector('a[href="dashboard.html"]')) {
        const dashLink = document.createElement("a");
        dashLink.href = "dashboard.html";
        dashLink.dataset.authDashboard = "1";
        if (getCurrentPageName() === "dashboard.html") {
            dashLink.className = "active";
        }
        dashLink.textContent = "Dashboard";
        navLinks.insertBefore(dashLink, existingAuthControl);
    }

    if (existingAuthControl.dataset.logoutBound !== "1") {
        existingAuthControl.dataset.logoutBound = "1";
        existingAuthControl.addEventListener("click", function (event) {
            if (existingAuthControl.getAttribute("href") === "#logout") {
                event.preventDefault();
                logoutUser();
            }
        });
    }
    existingAuthControl.textContent = "Logout";
    existingAuthControl.href = "#logout";
}

function showProtectedGateNotice(titleText, bodyText, showRetry) {
    document.documentElement.style.visibility = "visible";
    document.body.replaceChildren();

    const wrapper = document.createElement("main");
    wrapper.style.cssText =
        "min-height:100vh;display:grid;place-items:center;padding:24px;background:#f5f8fc;font-family:system-ui,sans-serif;";
    const card = document.createElement("div");
    card.style.cssText =
        "max-width:440px;width:100%;background:#fff;border:1px solid #dce7f2;border-radius:16px;padding:32px;text-align:center;box-shadow:0 12px 30px rgba(15,23,42,0.08);";

    const h2 = document.createElement("h2");
    h2.textContent = titleText;
    h2.style.cssText = "color:#102a43;margin-bottom:10px;";

    const p = document.createElement("p");
    p.textContent = bodyText;
    p.style.cssText = "color:#64748b;margin-bottom:22px;line-height:1.6;";

    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:10px;justify-content:center;flex-wrap:wrap;";

    if (showRetry) {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.textContent = "Retry";
        retryBtn.style.cssText =
            "padding:10px 18px;border:none;border-radius:8px;background:#1677ee;color:#fff;font-weight:600;cursor:pointer;";
        retryBtn.addEventListener("click", () => window.location.reload());
        actions.appendChild(retryBtn);
    }

    const homeLink = document.createElement("a");
    homeLink.href = "index.html";
    homeLink.textContent = "Back to Home";
    homeLink.style.cssText =
        "padding:10px 18px;border:1px solid #cbd5e1;border-radius:8px;color:#334155;font-weight:600;text-decoration:none;";
    actions.appendChild(homeLink);

    card.append(h2, p, actions);
    wrapper.appendChild(card);
    document.body.appendChild(wrapper);
}

function applyAuthenticatedPageData(authData) {
    const page = getCurrentPageName();
    const user = authData.user || {};

    if (page === "dashboard.html") {
        const params = new URLSearchParams(window.location.search);
        const welcomeEl = document.getElementById("welcomeTitle");
        if (welcomeEl && !params.get("name")) {
            const displayName = user.full_name || user.email || "Student";
            welcomeEl.textContent = authData.isDemo
                ? `Welcome, ${displayName} (Demo Mode)`
                : `Welcome, ${displayName}`;
        }
    }

    if (page === "profile.html") {
        const emailInput = document.getElementById("email");
        const fullNameInput = document.getElementById("fullName");
        const courseInput = document.getElementById("course");

        if (emailInput && user.email) {
            emailInput.value = user.email;
            emailInput.readOnly = true;
        }
        if (fullNameInput && !fullNameInput.value && user.full_name) {
            fullNameInput.value = user.full_name;
        }
        if (courseInput && !courseInput.value && user.course) {
            courseInput.value = user.course;
        }

        const displayName = document.getElementById("displayName");
        const displayEmail = document.getElementById("displayEmail");
        if (displayName && displayName.textContent === "Student Profile" && user.full_name) {
            displayName.textContent = user.full_name;
        }
        if (displayEmail && displayEmail.textContent === "Add your email address" && user.email) {
            displayEmail.textContent = user.email;
        }
    }
}

window.API_BASE_URL = API_BASE_URL;
window.checkApiHealth = checkApiHealth;
window.authApp = {
    getClient: getSupabaseClient,
    getOAuthRedirectUrl,
    consumePostLoginRedirect,
    loginAsDemoUser,
    syncUserWithBackend,
    verifyBackendSession,
    verifyAuthSessionDetailed,
    updateBackendProfile,
    api: apiRequest,
    logout: logoutUser,
};

document.addEventListener("DOMContentLoaded", async function () {
    // Mobile navigation menu
    const menuToggle = document.getElementById("menuToggle");
    const navLinks = document.getElementById("navLinks");

    if (menuToggle && navLinks) {
        menuToggle.addEventListener("click", function () {
            navLinks.classList.toggle("open");
        });
    }

    // Automatically update footer year
    const yearElement = document.getElementById("currentYear");

    if (yearElement) {
        yearElement.textContent = new Date().getFullYear();
    }

    // Homepage search
    const searchForm = document.getElementById("searchForm");
    const searchInput = document.getElementById("searchInput");

    if (searchForm && searchInput) {
        searchForm.addEventListener("submit", function (event) {
            event.preventDefault();

            const query = searchInput.value.trim();

            if (query !== "") {
                window.location.href =
                    "resources.html?q=" + encodeURIComponent(query);
            }
        });
    }

    // Authentication & session enforcement
    const currentPage = getCurrentPageName();
    const isProtected = PROTECTED_PAGES.has(currentPage);

    const authResult = await verifyAuthSessionDetailed();

    if (isProtected) {
        if (authResult.status === "unauthenticated") {
            const redirectTarget = encodeURIComponent(
                currentPage + window.location.search
            );
            window.location.replace(`login.html?redirect=${redirectTarget}`);
            return;
        }

        if (authResult.status === "network_error") {
            showProtectedGateNotice(
                "Connection Issue",
                "Your session is active, but the server could not be reached right now. Please try again.",
                true
            );
            return;
        }

        if (authResult.status === "blocked") {
            showProtectedGateNotice("Access Restricted", authResult.message, false);
            return;
        }

        if (currentPage === "dashboard.html") {
            const intended = consumePostLoginRedirect();
            if (intended && intended !== "dashboard.html") {
                window.location.replace(intended);
                return;
            }
        }

        document.documentElement.style.visibility = "visible";
        applyAuthenticatedPageData(authResult);
    }

    updateNavbarAuthState(
        authResult.status === "authenticated",
        authResult.user || null
    );
});
