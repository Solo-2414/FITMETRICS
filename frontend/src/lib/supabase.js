import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
    throw new Error(
        "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in frontend/.env",
    );
}

// Fixed key so we always know which entry holds the session. Using a new key
// also ignores any old session left in localStorage from earlier runs.
const STORAGE_KEY = "fitmetrics-auth";

const authStorage = {
    getItem: (key) => {
        const localValue = window.localStorage.getItem(key);
        if (localValue !== null) return localValue;

        const sessionValue = window.sessionStorage.getItem(key);
        if (sessionValue !== null) {
            window.localStorage.setItem(key, sessionValue);
            window.sessionStorage.removeItem(key);
        }
        return sessionValue;
    },
    setItem: (key, value) => {
        window.localStorage.setItem(key, value);
        window.sessionStorage.removeItem(key);
    },
    removeItem: (key) => {
        window.sessionStorage.removeItem(key);
        window.localStorage.removeItem(key);
    },
};

export const supabase = createClient(url, anonKey, {
    auth: {
        storage: authStorage,
        storageKey: STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
    },
});