import assert from "node:assert/strict";
import { faceDebugMessages } from "../src/lib/adminFaceReasons.js";

const messages = faceDebugMessages({
    decision: "review",
    http_status: 200,
    profile: { request_profile_id: "profile-id" },
    warnings: [{
        code: "IMAGE_TOO_BLURRY",
        description: "The document image was too blurry for reliable extraction.",
    }],
    unmapped_warning_codes: ["UNKNOWN_WARNING_2"],
});

assert.ok(messages.includes("ID Analyzer decision: review."));
assert.ok(messages.includes("ID Analyzer HTTP status: 200."));
assert.ok(messages.includes("KYC profile: profile-id."));
assert.ok(messages.some((message) => message.startsWith("IMAGE_TOO_BLURRY:")));
assert.ok(messages.includes("UNKNOWN_WARNING_2: Provider warning; details withheld."));

const failedAuth = faceDebugMessages({
    http_status: 401,
    error: {
        code: "ERROR_UNAUTHORIZED",
        description: "ID Analyzer rejected the configured API credentials.",
    },
});
assert.ok(failedAuth.some((message) => message.includes("ERROR_UNAUTHORIZED")));

console.log("Admin face diagnostic display checks passed.");
