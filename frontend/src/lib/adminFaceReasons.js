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
    no_id_face: "Make sure the ID photo clearly shows the portrait.",
};

export function faceReasonMessage(reasonCodes = []) {
    const message = reasonCodes.map((code) => REASONS[code]).find(Boolean);
    return message || "We couldn't complete face confirmation. Please try again.";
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
