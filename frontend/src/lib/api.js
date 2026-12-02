import { supabase } from "./supabase";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const STEPUP_ENDPOINT_PREFIX = "/admin/face-stepup/";
const ADMIN_API_PREFIX = "/admin";
const DEVICE_STORAGE_KEY = "fm_device_id";
let stepUpHandler = null;
let pendingStepUp = null;
let pendingSessionRefresh = null;
let ephemeralDeviceId = null;
const INVALID_TOKEN_ERROR = "Invalid or expired token.";

function createDeviceId() {
    if (!globalThis.crypto?.getRandomValues) {
        throw new Error("This browser cannot create a secure device identifier.");
    }
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function getDeviceId() {
    if (!globalThis.crypto?.getRandomValues) return null;
    try {
        const stored = window.localStorage.getItem(DEVICE_STORAGE_KEY);
        if (/^[A-Za-z0-9_-]{43}$/.test(stored || "")) return stored;
        const created = createDeviceId();
        window.localStorage.setItem(DEVICE_STORAGE_KEY, created);
        return created;
    } catch {
        try {
            if (!ephemeralDeviceId) ephemeralDeviceId = createDeviceId();
            return ephemeralDeviceId;
        } catch {
            return null;
        }
    }
}

function deviceHeaders() {
    const deviceId = getDeviceId();
    return deviceId ? { "X-Device-Id": deviceId } : {};
}

async function getRequestSession(path) {
    const { data: { session } } = await supabase.auth.getSession();
    if ((path === ADMIN_API_PREFIX || path.startsWith(`${ADMIN_API_PREFIX}/`)) && !session?.access_token) {
        const error = new Error("Your admin session is missing or expired. Sign in again before continuing.");
        error.status = 401;
        error.code = "ADMIN_SESSION_REQUIRED";
        throw error;
    }
    return session;
}

export function clearEphemeralDeviceId() {
    ephemeralDeviceId = null;
}

function dispatchDeviceRequired(json) {
    if (json?.code === "DEVICE_VERIFICATION_REQUIRED") {
        window.dispatchEvent(new CustomEvent("fitmetrics:device-required"));
    }
}

export function registerStepUpHandler(handler) {
    stepUpHandler = handler;
    return () => {
        if (stepUpHandler === handler) stepUpHandler = null;
    };
}

async function requestWithStepUp(path, send) {
    let response = await send();
    if (response.status !== 403 || path.startsWith(STEPUP_ENDPOINT_PREFIX)) {
        return response;
    }

    const errorBody = await response.clone().json().catch(() => ({}));
    if (errorBody.code !== "STEPUP_REQUIRED") return response;

    if (!pendingStepUp) {
        const handler = stepUpHandler;
        pendingStepUp = Promise.resolve()
            .then(() => handler ? handler() : false)
            .finally(() => {
                pendingStepUp = null;
            });
    }
    if (!await pendingStepUp) {
        const error = new Error("Please confirm it's you to continue.");
        error.status = 403;
        error.code = "STEPUP_CANCELLED";
        throw error;
    }
    response = await send();
    return response;
}

async function clearLocalSession() {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) console.error("Could not clear the invalid local session:", error.message);
}

async function sendWithSessionRefresh(send) {
    const response = await send();
    if (response.status !== 401) return response;
    const body = await response.clone().json().catch(() => ({}));
    if (body.error !== INVALID_TOKEN_ERROR) return response;

    if (!pendingSessionRefresh) {
        pendingSessionRefresh = supabase.auth.refreshSession().finally(() => {
            pendingSessionRefresh = null;
        });
    }
    const { data, error } = await pendingSessionRefresh;
    if (error || !data.session) {
        await clearLocalSession();
        return response;
    }

    const retried = await send();
    if (retried.status === 401) {
        const retryBody = await retried.clone().json().catch(() => ({}));
        if (retryBody.error === INVALID_TOKEN_ERROR) await clearLocalSession();
    }
    return retried;
}

function createApiError(json, response) {
    const error = new Error(json.error || json.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.code = json.code;
    error.requestId = json.requestId;
    error.field = json.field;
    error.errors = json.errors;
    error.member = json.member;
    error.member_match = json.member_match;
    error.returning = json.returning;
    error.staff = json.staff === true;
    error.matches = json.matches;
    error.payment = json.payment;
    error.expires_at = json.expires_at;
    error.maintenance = json.maintenance === true;
    error.reason_codes = json.reason_codes;
    error.hints = json.hints;
    error.debug_diagnostics = json.debug_diagnostics;
    error.attempts_left = json.attempts_left;
    error.retry_after = json.retry_after;
    error.fallback_available = json.fallback_available;
    const retryAfter = Number(json.retryAfter || response.headers.get("Retry-After"));
    if (Number.isSafeInteger(retryAfter) && retryAfter > 0) error.retryAfter = retryAfter;
    if (Number.isSafeInteger(json.remainingQuota)) error.remainingQuota = json.remainingQuota;
    return error;
}

export function getFriendlyError(error) {
    if (typeof error === "string") return error;
    const status = error?.status;
    if (error?.code === "STEPUP_CANCELLED") return "Please confirm your identity to continue.";
    if (error?.code === "MEMBERSHIP_EXPIRED") return error.message;
    if (!status || error?.name === "TypeError" || error?.message === "Failed to fetch") {
        return "Can't reach the server. Check your connection and try again.";
    }
    if (status === 401) return error.message || "Your session expired. Please sign in again.";
    if (error?.code === "AI_BUSY") {
        const retryAfter = Number(error.retryAfter);
        return Number.isSafeInteger(retryAfter) && retryAfter > 0
            ? `The AI assistant is busy. Please retry in ${retryAfter} seconds.`
            : "The AI assistant is busy. Please try again shortly.";
    }
    if (error?.code === "AI_RATE_LIMITED") {
        const retryAfter = Number(error.retryAfter);
        return Number.isSafeInteger(retryAfter) && retryAfter > 0
            ? `The AI request limit has been reached. Please retry in ${retryAfter} seconds.`
            : "The AI request limit has been reached. Please try again later.";
    }
    if (error?.code === "AI_DISABLED" || error?.code === "AI_NOT_CONFIGURED") {
        return error.message || "The AI assistant is not available right now.";
    }
    if (status === 403) return "You don't have permission to do that.";
    if (status === 404) return "We couldn't find that record.";
    if (status === 409) return error.message || "That request conflicts with existing data.";
    if (status === 422) {
        return error.message || error.errors?.[0]?.message || "Please check the information you entered.";
    }
    if (status === 429) return "Too many attempts. Please wait a moment.";
    if (status >= 500) return "Something went wrong on our side. Please try again.";
    return error.message || "Something went wrong. Please try again.";
}

export async function api(
    path,
    { method = "GET", body, signal, suppressSystemError = false } = {},
) {
    const isFormData = body instanceof FormData;
    const send = async () => {
        const session = await getRequestSession(path);
        return fetch(`${API_URL}${path}`, {
            method,
            headers: {
                ...(isFormData ? {} : { "Content-Type": "application/json" }),
                ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
                ...deviceHeaders(),
            },
            body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
            signal,
        });
    };
    let res;
    try {
        res = await requestWithStepUp(path, () => sendWithSessionRefresh(send));
    } catch (error) {
<<<<<<< HEAD
        if (
            error?.code === "STEPUP_CANCELLED"
            || error?.code === "ADMIN_SESSION_REQUIRED"
            || error?.name === "AbortError"
        ) throw error;
        if (!path.startsWith(STEPUP_ENDPOINT_PREFIX)) {
=======
        if (error?.code === "STEPUP_CANCELLED" || error?.name === "AbortError") throw error;
        if (!path.startsWith(STEPUP_ENDPOINT_PREFIX) && !suppressSystemError) {
>>>>>>> origin/main-deployment
            window.dispatchEvent(new CustomEvent("fitmetrics:system-error", {
                detail: { message: "Can't reach the server. Check your connection and try again." },
            }));
        }
        throw error;
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
        if (res.status === 403 && json.code === "MFA_REQUIRED") {
            window.dispatchEvent(new CustomEvent("fitmetrics:mfa-required"));
        }
        dispatchDeviceRequired(json);
        if (res.status === 503 && json.maintenance) {
            window.dispatchEvent(new CustomEvent("fitmetrics:maintenance", { detail: json }));
        }
        throw createApiError(json, res);
    }
    return json;
}

export const requestPasswordResetOtp = (email) =>
    api("/auth/password-reset/request", { method: "POST", body: { email } });

export const verifyPasswordResetOtp = (email, code) =>
    api("/auth/password-reset/verify", { method: "POST", body: { email, code } });

export const confirmPasswordReset = (email, resetToken, newPassword) =>
    api("/auth/password-reset/confirm", {
        method: "POST",
        body: { email, resetToken, newPassword },
    });

export async function apiText(path) {
    const send = async () => {
        const session = await getRequestSession(path);
        return fetch(`${API_URL}${path}`, {
            headers: {
                ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
                ...deviceHeaders(),
            },
        });
    };
    const res = await requestWithStepUp(path, () => sendWithSessionRefresh(send));
    if (!res.ok) {
        const json = await res.clone().json().catch(async () => ({
            error: await res.clone().text(),
        }));
        dispatchDeviceRequired(json);
        throw createApiError(json, res);
    }
    return res.text();
}

export async function downloadApi(path, { method = "GET", body } = {}) {
    const send = async () => {
        const session = await getRequestSession(path);
        return fetch(`${API_URL}${path}`, {
            method,
            headers: {
                "Content-Type": "application/json",
                ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
                ...deviceHeaders(),
            },
            body: body ? JSON.stringify(body) : undefined,
        });
    };
    const res = await requestWithStepUp(path, () => sendWithSessionRefresh(send));
    if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        dispatchDeviceRequired(json);
        throw createApiError(json, res);
    }
    const disposition = res.headers.get("Content-Disposition") || "";
    const encodedFilename = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    const plainFilename = disposition.match(/filename="?([^";]+)"?/i)?.[1];
    const filename = encodedFilename ? decodeURIComponent(encodedFilename) : plainFilename || null;
    return { blob: await res.blob(), filename };
}
