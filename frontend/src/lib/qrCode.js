export function readQrPayload(rawValue) {
    const value = String(rawValue || "").trim();
    if (!value) return { type: "unknown", value: "" };

    try {
        const url = new URL(value);
        const token = url.searchParams.get("t") || url.searchParams.get("token");
        if (token) return { type: "desk", value: token };

        const memberCode = url.searchParams.get("member_code");
        const memberId = url.searchParams.get("member_id") || url.searchParams.get("id");
        if (memberCode || memberId) {
            return { type: "member", value: memberCode || memberId };
        }
    } catch {
        // QR passes may contain plain text or JSON rather than a URL.
    }

    try {
        const payload = JSON.parse(value);
        if (typeof payload === "object" && payload !== null) {
            const token = payload.token || payload.t;
            if (typeof token === "string" && token.trim()) {
                return { type: "desk", value: token.trim() };
            }
            const memberCode = payload.member_code;
            const memberId = payload.member_id || payload.id;
            if (typeof memberCode === "string" || typeof memberId === "string") {
                return { type: "member", value: memberCode || memberId };
            }
        }
    } catch {
        // Plain-text QR values are member codes or QR tokens.
    }

    return { type: "raw", value };
}
