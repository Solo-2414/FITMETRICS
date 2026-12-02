import assert from "node:assert/strict";
import { getAdminMfaErrorMessage } from "../src/lib/adminMfaErrors.js";

assert.match(
    getAdminMfaErrorMessage(new Error("No API key found in request")),
    /Supabase project URL and public API key/,
);
assert.match(
    getAdminMfaErrorMessage(Object.assign(new Error("Missing access token."), { status: 401 })),
    /Sign out and sign in again/,
);
assert.match(
    getAdminMfaErrorMessage(
        Object.assign(new Error("Factor verification failed"), { status: 422 }),
        { verification: true },
    ),
    /current six-digit code/,
);
assert.match(
    getAdminMfaErrorMessage(Object.assign(new Error("Factor request failed"), { status: 422 })),
    /couldn't complete this authenticator request/,
);
assert.equal(getAdminMfaErrorMessage(new Error("Network unavailable")), null);

console.log("Admin MFA error mapping checks passed.");
