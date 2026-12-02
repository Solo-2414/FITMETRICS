const REASONS = {
    selfie_quality_low: "The photo wasn't clear enough. Try again with even lighting and your face centered.",
    liveness_failed: "We couldn't confirm a live capture. You can try again later.",
    face_no_match: "We couldn't confirm this face. Please try again or contact support.",
    face_weak_match: "We couldn't confirm this face. Please try again or contact support.",
    id_not_authentic: "We couldn't verify this ID photo.",
    id_expired: "This ID appears to be expired. Use a current government ID.",
    id_name_mismatch: "The name on this ID does not match your admin account.",
    id_unreadable: "We couldn't read this ID photo. Try a clear, uncropped photo.",
    provider_unavailable: "Face confirmation is temporarily unavailable.",
    no_reference: "Set up face confirmation first.",
    locked: "Too many attempts. Try again after the lockout ends.",
};

const ID_QUALITY_HINTS = {
    glare: "Avoid reflections by moving the light or tilting the card slightly.",
    blurry: "Retake the photo with the ID in focus and the text readable.",
    too_small: "Move closer so the whole ID fills more of the frame.",
    crop_or_angle: "Place the whole card flat and parallel to the camera.",
    unrecognized_document: "Use the original, unexpired Philippine government photo ID.",
    unrecognized_back_document: "The document back could not be identified. Retake it with the whole back in frame.",
    unrecognized_back_barcode: "The back barcode could not be read. Retake a sharp, well-lit photo of the back.",
    invalid_back_document: "The back of this document did not pass validation. Retake both sides of the original ID.",
    expired_document: "This ID appears to be expired. Use a current government ID.",
    document_country_mismatch: "The issuing country could not be reconciled. Use clear photos of both sides if required.",
    document_region_mismatch: "The issuing region could not be reconciled. Retake clear photos of both sides if required.",
    document_name_mismatch: "The names read differently across the document sides. Retake clear photos of both sides.",
    missing_expiry_date: "The expiry date could not be read. Retake the ID with all text in focus.",
    missing_issue_date: "The issue date could not be read. Retake the ID with all text in focus.",
    missing_birth_date: "The birth date could not be read. Retake the ID with all text in focus.",
    missing_document_number: "The ID number could not be read. Retake the ID with all text in focus.",
    missing_address: "The address could not be read. Retake the ID with all text in focus.",
    missing_name: "The name could not be read. Retake the ID with all text in focus.",
    name_verification_failed: "The extracted name did not meet the admin profile check. Confirm the admin profile name is accurate.",
    document_type_not_accepted: "This ID type is not enabled in the verification profile. Ask the gym owner to check the accepted document types.",
    document_country_not_accepted: "This issuing country is not enabled in the verification profile. Ask the gym owner to check the accepted countries.",
    document_region_not_accepted: "This issuing region is not enabled in the verification profile. Ask the gym owner to check the accepted regions.",
    low_text_confidence: "Some ID text was not read confidently. Retake a sharper, well-lit photo with all four corners visible.",
    no_id_face: "Make sure the ID photo clearly shows the portrait.",
    id_face_blurry: "The portrait on the ID is too blurry to compare. Retake the photo in focus.",
    selfie_face_not_found: "Keep one face centered and clearly visible in the live selfie.",
    selfie_multiple_faces: "Make sure only the admin is visible in the live selfie.",
    selfie_face_blurry: "Retake the live selfie with your face in focus and evenly lit.",
    face_mismatch: "The live selfie and ID portrait did not match. Retake both photos clearly.",
    recaptured_selfie: "Use a live selfie, not a photo displayed on another screen.",
    liveness_failed: "The live selfie did not pass the liveness check. Retake it in good lighting.",
    recaptured_document: "Photograph the physical ID directly; do not use a screen photo or screenshot.",
    document_authenticity_warning: "The ID raised an authenticity warning. Use the original physical document and ask the gym owner if it persists.",
    black_white_document: "Use a colour photo of the original document, not a black-and-white copy.",
    physical_document_missing: "Place the original ID flat and keep its full outline visible.",
    document_number_invalid: "The ID number did not pass a document check. Retake the original ID clearly.",
    duplicate_document: "The provider flagged a possible duplicate submission. Ask the gym owner to review it.",
};

export function faceReasonMessage(reasonCodes = []) {
    const message = reasonCodes.map((code) => REASONS[code]).find(Boolean);
    return message || "We couldn't complete face confirmation. Please try again.";
}

export function faceProviderFailureMessage(code) {
    if (code === "FACE_PROVIDER_AUTH_FAILED") {
        return "Face verification provider rejected its server credentials. Ask the gym owner to check the provider account, API key, and region.";
    }
    return null;
}

export function faceQualityHintMessages(hints = []) {
    return [...new Set(
        (Array.isArray(hints) ? hints : [])
            .filter((hint) => typeof hint === "string")
            .map((hint) => Object.prototype.hasOwnProperty.call(ID_QUALITY_HINTS, hint)
                ? ID_QUALITY_HINTS[hint]
                : null)
            .filter(Boolean),
    )];
}

export function faceDebugMessages(diagnostics) {
    const messages = [];
    if (["accept", "review", "reject"].includes(diagnostics?.decision)) {
        messages.push(`ID Analyzer decision: ${diagnostics.decision}.`);
    }
    if (Number.isInteger(diagnostics?.http_status)) {
        messages.push(`ID Analyzer HTTP status: ${diagnostics.http_status}.`);
    }
    const profileId = diagnostics?.profile?.request_profile_id;
    if (typeof profileId === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(profileId)) {
        messages.push(`KYC profile: ${profileId}.`);
    }
    const warnings = Array.isArray(diagnostics?.warnings) ? diagnostics.warnings : [];
    const warningMessages = warnings
        .filter((warning) => typeof warning?.code === "string"
            && /^[A-Z0-9_]{3,60}$/.test(warning.code)
            && typeof warning?.description === "string")
        .slice(0, 3)
        .map((warning) => `${warning.code}: ${warning.description}`);
    const unmappedCodes = Array.isArray(diagnostics?.unmapped_warning_codes)
        ? diagnostics.unmapped_warning_codes
            .filter((code) => typeof code === "string" && /^[A-Z0-9_]{3,60}$/.test(code))
            .slice(0, 3)
            .map((code) => `${code}: Provider warning; details withheld.`)
        : [];
    messages.push(...warningMessages, ...unmappedCodes);
    const diagnosticError = diagnostics?.error;
    if (typeof diagnosticError?.description === "string") {
        const code = typeof diagnosticError.code === "string" && /^[A-Z0-9_]{3,60}$/.test(diagnosticError.code)
            ? ` ${diagnosticError.code}:`
            : "";
        messages.push(`ID Analyzer${code} ${diagnosticError.description}`);
    }
    if (messages.length) return messages.slice(0, 5);
    return [];
}
