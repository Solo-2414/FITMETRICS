// The device clock is never trusted: every API response carries X-Server-Time and we keep the offset.
let offsetMs = 0;

export function syncServerTime(response) {
    const header = response?.headers?.get?.("X-Server-Time");
    const serverMs = header ? Date.parse(header) : NaN;
    if (Number.isFinite(serverMs)) offsetMs = serverMs - Date.now();
}

export const serverNowMs = () => Date.now() + offsetMs;

export const serverNow = () => new Date(serverNowMs());

export async function primeServerTime(apiUrl, timeoutMs = 2500) {
    try {
        const response = await fetch(`${apiUrl}/time`, { signal: AbortSignal.timeout(timeoutMs) });
        syncServerTime(response);
    } catch {
        // Offline or slow: the first API response will sync the clock instead.
    }
}
