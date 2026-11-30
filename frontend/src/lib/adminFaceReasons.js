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

export function faceReasonMessage(reasonCodes = []) {
    const message = reasonCodes.map((code) => REASONS[code]).find(Boolean);
    return message || "We couldn't complete face confirmation. Please try again.";
}
