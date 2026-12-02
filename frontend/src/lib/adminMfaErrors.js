export function getAdminMfaErrorMessage(error, { verification = false } = {}) {
    const message = typeof error?.message === "string" ? error.message : "";
    const normalizedMessage = message.toLowerCase();
    const code = typeof error?.code === "string" ? error.code.toLowerCase() : "";

    if (
        /no api key found|no apikey|invalid api key|api.?key.{0,20}(missing|invalid)/i.test(message)
    ) {
        return "The Supabase Auth connection is not configured correctly. Ask the gym owner to check the Supabase project URL and public API key.";
    }

    if (
        error?.status === 401
        || /missing access token|session.{0,20}(missing|expired)|jwt expired|invalid or expired token/i.test(normalizedMessage)
        || code === "session_not_found"
    ) {
        return "Your admin session is missing or expired. Sign out and sign in again, then retry.";
    }

    if (error?.status === 422) {
        if (verification) {
            return "Supabase couldn't verify this authenticator attempt. Check the current six-digit code and try again. If it persists, sign out and ask the gym owner to check the Auth configuration.";
        }
        return "Supabase couldn't complete this authenticator request. Try again; if it persists, sign out and ask the gym owner to check the Auth configuration.";
    }

    return null;
}
