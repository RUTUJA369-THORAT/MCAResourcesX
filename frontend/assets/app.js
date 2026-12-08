const APP_CONFIG = window.APP_CONFIG || {};
const API_BASE_URL = APP_CONFIG.API_BASE_URL || "http://localhost:5000";
const PROTECTED_PAGES = new Set([
    "dashboard.html", "profile.html", "admin.html", "study-planner.html",
    "feedback.html", "notifications.html"
]);

function getCurrentPageName() {
    const parts = window.location.pathname.split("/").filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "index.html";
}

if (PROTECTED_PAGES.has(getCurrentPageName())) {
    document.documentElement.style.visibility = "hidden";
}

let supabaseClientInstance = null;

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
    return supabaseClientInstance;
}

function getOAuthRedirectUrl(targetPage = "dashboard.html") {
    if (APP_CONFIG.OAUTH_REDIRECT_URL) {
        return APP_CONFIG.OAUTH_REDIRECT_URL;
    }
    return new URL(targetPage, window.location.href).href;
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

let pendingVerificationPromise = null;

async function verifyBackendSession() {
    if (pendingVerificationPromise) {
        return pendingVerificationPromise;
    }

    pendingVerificationPromise = (async () => {
        const client = getSupabaseClient();
        if (!client) return null;

        const { data, error } = await client.auth.getSession();
        if (error || !data || !data.session) {
            return null;
        }

        if (
            window.location.hash.includes("access_token") ||
            window.location.search.includes("code=")
        ) {
            window.history.replaceState(null, "", window.location.pathname);
        }

        try {
            const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
                headers: {
                    Authorization: `Bearer ${data.session.access_token}`,
                },
            });
            if (!response.ok) {
                if (response.status === 401) {
                    await client.auth.signOut();
                }
                return null;
            }
            const payload = await response.json();
            return { session: data.session, user: payload.user, profile: payload.profile || null };
        } catch (err) {
            return null;
        }
    })();

    try {
        return await pendingVerificationPromise;
    } finally {
        pendingVerificationPromise = null;
    }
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
    const client = getSupabaseClient();
    if (client) {
        await client.auth.signOut();
    }
    window.location.href = "login.html";
}

function updateNavbarAuthState(isAuthenticated) {
    const loginLink = document.querySelector('.navbar a[href="login.html"]');
    if (!loginLink || !isAuthenticated) return;

    const navParent = loginLink.parentElement;
    if (
        navParent &&
        getCurrentPageName() !== "dashboard.html" &&
        !navParent.querySelector('a[href="dashboard.html"]')
    ) {
        const dashLink = document.createElement("a");
        dashLink.href = "dashboard.html";
        dashLink.textContent = "Dashboard";
        navParent.insertBefore(dashLink, loginLink);
    }

    loginLink.textContent = "Logout";
    loginLink.href = "#logout";
    loginLink.addEventListener("click", function (event) {
        event.preventDefault();
        logoutUser();
    });
}

function applyAuthenticatedPageData(authData) {
    const page = getCurrentPageName();
    const user = authData.user || {};

    if (page === "dashboard.html") {
        const params = new URLSearchParams(window.location.search);
        const welcomeEl = document.getElementById("welcomeTitle");
        if (welcomeEl && !params.get("name")) {
            const displayName = user.full_name || user.email || "Student";
            welcomeEl.textContent = `Welcome, ${displayName}! 👋`;
        }
    }

    if (page === "profile.html") {
        const emailInput = document.getElementById("email");
        const fullNameInput = document.getElementById("fullName");
        const courseInput = document.getElementById("course");
        const profileForm = document.getElementById("profileForm");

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

        void profileForm;
    }
}

window.API_BASE_URL = API_BASE_URL;
window.checkApiHealth = checkApiHealth;
window.authApp = {
    getClient: getSupabaseClient,
    getOAuthRedirectUrl,
    syncUserWithBackend,
    verifyBackendSession,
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

    const authData = await verifyBackendSession();

    if (isProtected) {
        if (!authData) {
            const redirectTarget = encodeURIComponent(
                currentPage + window.location.search
            );
            window.location.replace(`login.html?redirect=${redirectTarget}`);
            return;
        }
        document.documentElement.style.visibility = "visible";
        applyAuthenticatedPageData(authData);
    }

    updateNavbarAuthState(Boolean(authData));
});
