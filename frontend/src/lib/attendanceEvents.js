const EVENT_NAME = "fitmetrics:attendance-changed";
const STORAGE_KEY = "fitmetrics:attendance-changed";

export function notifyAttendanceChanged() {
    window.dispatchEvent(new Event(EVENT_NAME));
    try {
        localStorage.setItem(
            STORAGE_KEY,
            `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        );
    } catch {
        // Same-tab listeners still receive the event when storage is unavailable.
    }
}

export function subscribeAttendanceChanged(callback) {
    const handleStorage = (event) => {
        if (event.key === STORAGE_KEY) callback();
    };
    window.addEventListener(EVENT_NAME, callback);
    window.addEventListener("storage", handleStorage);
    return () => {
        window.removeEventListener(EVENT_NAME, callback);
        window.removeEventListener("storage", handleStorage);
    };
}
