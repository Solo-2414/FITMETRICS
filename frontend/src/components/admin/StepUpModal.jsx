import { useCallback, useEffect, useRef, useState } from "react";
import { getFriendlyError, api } from "../../lib/api";
import { faceProviderFailureMessage, faceReasonMessage } from "../../lib/adminFaceReasons";
import { useToast } from "../ui/toast/useToast";
import confirmStyles from "../ui/toast/ConfirmDialog.module.css";
import AdminFaceCapture from "./AdminFaceCapture";
import styles from "./StepUpModal.module.css";

const lockedUntilMessage = (value) => {
    if (!value) return "Face confirmation is temporarily locked.";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Face confirmation is temporarily locked.";
    return `You can try again after ${new Intl.DateTimeFormat("en-PH", {
        timeZone: "Asia/Manila",
        dateStyle: "medium",
        timeStyle: "short",
    }).format(date)}.`;
};

export default function StepUpModal({
    open,
    onComplete,
    onCancel,
    onReferenceMissing,
    title = "Confirm it's you",
    notice,
    cancelLabel = "Not now",
    autoSubmitOnLivenessComplete = true,
}) {
    const toast = useToast();
    const dialogRef = useRef(null);
    const previousFocus = useRef(null);
    const requestController = useRef(null);
    const activeRef = useRef(false);
    const faceSubmitLock = useRef(false);
    const fallbackSubmitLock = useRef(false);
    const autoSubmittedFile = useRef(null);
    const [phase, setPhase] = useState("loading");
    const [cameraUnavailable, setCameraUnavailable] = useState(false);
    const [providerUnavailable, setProviderUnavailable] = useState(false);
    const [fallbackAvailable, setFallbackAvailable] = useState(false);
    const [fallbackMode, setFallbackMode] = useState(false);
    const [capturedSelfie, setCapturedSelfie] = useState(null);
    const [emailCode, setEmailCode] = useState("");
    const [error, setError] = useState("");
    const [attemptsLeft, setAttemptsLeft] = useState(null);
    const [lockedMessage, setLockedMessage] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [retryRequired, setRetryRequired] = useState(false);
    const [autoSubmissionStarted, setAutoSubmissionStarted] = useState(false);
    const [resendSeconds, setResendSeconds] = useState(0);
    const [captureKey, setCaptureKey] = useState(0);

    const cancel = useCallback(() => {
        activeRef.current = false;
        requestController.current?.abort();
        requestController.current = null;
        setCapturedSelfie(null);
        if (onCancel) onCancel();
        else onComplete(false);
    }, [onCancel, onComplete]);

    const loadStatus = useCallback(async () => {
        try {
            const result = await api("/admin/face-stepup/status");
            setFallbackAvailable(result.fallback_available === true);
            if (!result.enrolled) {
                setError("Face confirmation isn't available for this account.");
                setPhase("error");
                return;
            }
            if (result.locked_until && Date.parse(result.locked_until) > Date.now()) {
                setLockedMessage(lockedUntilMessage(result.locked_until));
                setPhase("locked");
                return;
            }
            setPhase("face");
        } catch {
            setError("We couldn't check face confirmation right now. Please try again.");
            setPhase("error");
        }
    }, []);

    useEffect(() => {
        if (!open) return undefined;
        activeRef.current = true;
        previousFocus.current = document.activeElement;
        void Promise.resolve().then(loadStatus);
        return () => {
            activeRef.current = false;
            requestController.current?.abort();
            requestController.current = null;
            setCapturedSelfie(null);
            window.setTimeout(() => previousFocus.current?.focus?.(), 0);
        };
    }, [open, loadStatus]);

    useEffect(() => {
        if (!open || !dialogRef.current) return undefined;
        const dialog = dialogRef.current;
        const focusable = () => [...dialog.querySelectorAll("button:not([disabled]), input:not([disabled]), a[href]")]
            .filter((element) => element.offsetParent !== null);
        focusable()[0]?.focus();
        const onKeyDown = (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                cancel();
                return;
            }
            if (event.key !== "Tab") return;
            const items = focusable();
            if (!items.length) return;
            if (event.shiftKey && document.activeElement === items[0]) {
                event.preventDefault();
                items[items.length - 1].focus();
            } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
                event.preventDefault();
                items[0].focus();
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [open, phase, fallbackMode, submitting, cancel]);

    useEffect(() => {
        if (!resendSeconds) return undefined;
        const timer = window.setInterval(() => {
            setResendSeconds((seconds) => Math.max(0, seconds - 1));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [resendSeconds]);

    const handleCameraState = useCallback((state) => {
        setCameraUnavailable(state === "unavailable");
    }, []);

    const submitCapturedSelfie = async (selfie) => {
        if (!activeRef.current || !dialogRef.current || !selfie || faceSubmitLock.current) return;
        faceSubmitLock.current = true;
        setSubmitting(true);
        setError("");
        const body = new FormData();
        body.append("selfie_image", selfie, selfie.name || "selfie.jpg");
        const controller = new AbortController();
        requestController.current = controller;
        try {
            const result = await api("/admin/face-stepup/verify", { method: "POST", body, signal: controller.signal });
            if (!activeRef.current) return;
            if (!result.verified) throw Object.assign(new Error("Confirmation could not be completed."), { reason_codes: result.reason_codes });
            setCapturedSelfie(null);
            toast.success("Identity confirmed.");
            onComplete(true);
        } catch (requestError) {
            if (requestError.name === "AbortError" || !activeRef.current) return;
            setRetryRequired(true);
            setCapturedSelfie(null);
            const reasons = requestError.reason_codes || [];
            setAttemptsLeft(Number.isInteger(requestError.attempts_left) ? requestError.attempts_left : null);
            if (requestError.code === "FACE_REFERENCE_MISSING") {
                setFallbackAvailable(false);
                setProviderUnavailable(false);
                if (onReferenceMissing) {
                    onReferenceMissing();
                } else {
                    setError("The stored face photo is missing. The owner must run the admin face reset. Log out and contact the owner.");
                    setPhase("missing-reference");
                }
            } else if (requestError.code === "FACE_LOCKED" || requestError.status === 429) {
                const retryAt = Date.now() + Math.max(1, Number(requestError.retry_after || requestError.retryAfter || 60)) * 1000;
                setLockedMessage(lockedUntilMessage(new Date(retryAt).toISOString()));
                setPhase("locked");
                setFallbackAvailable(false);
            } else if (reasons.includes("provider_unavailable")) {
                setProviderUnavailable(true);
                setFallbackAvailable(false);
                try {
                    const status = await api("/admin/face-stepup/status");
                    setFallbackAvailable(status.fallback_available === true);
                } catch {
                    setFallbackAvailable(false);
                }
                setError(faceProviderFailureMessage(requestError.code) || faceReasonMessage(reasons));
            } else {
                setFallbackAvailable(false);
                setError(faceProviderFailureMessage(requestError.code)
                    || (reasons.length ? faceReasonMessage(reasons) : getFriendlyError(requestError)));
            }
        } finally {
            if (requestController.current === controller) requestController.current = null;
            faceSubmitLock.current = false;
            if (activeRef.current) {
                setCapturedSelfie(null);
                setCaptureKey((key) => key + 1);
                setSubmitting(false);
            }
        }
    };

    const handleFaceVerify = (event) => {
        event.preventDefault();
        void submitCapturedSelfie(capturedSelfie);
    };

    const handleLivenessComplete = (file) => {
        if (!autoSubmitOnLivenessComplete || !activeRef.current || !dialogRef.current) return;
        if (autoSubmittedFile.current === file) return;
        autoSubmittedFile.current = file;
        setAutoSubmissionStarted(true);
        void submitCapturedSelfie(file);
    };

    const retryFaceVerification = () => {
        setError("");
        setRetryRequired(false);
        setAutoSubmissionStarted(false);
        setCapturedSelfie(null);
        setCaptureKey((key) => key + 1);
        autoSubmittedFile.current = null;
    };

    const requestEmailCode = async () => {
        if (!fallbackAvailable || submitting || fallbackSubmitLock.current) return;
        fallbackSubmitLock.current = true;
        setSubmitting(true);
        setError("");
        requestController.current = new AbortController();
        try {
            const body = cameraUnavailable ? { reason: "no_camera" } : {};
            const result = await api("/admin/face-stepup/fallback/request", { method: "POST", body, signal: requestController.current.signal });
            setFallbackMode(true);
            setResendSeconds(Number(result.resend_after) || 60);
            setEmailCode("");
        } catch (requestError) {
            if (requestError.name === "AbortError") return;
            setError(requestError.code === "FALLBACK_NOT_ALLOWED"
                ? "Email confirmation isn't available for this attempt."
                : getFriendlyError(requestError));
        } finally {
            requestController.current = null;
            fallbackSubmitLock.current = false;
            setSubmitting(false);
        }
    };

    const verifyEmailCode = async (event) => {
        event.preventDefault();
        if (!/^\d{6}$/.test(emailCode) || submitting || fallbackSubmitLock.current) return;
        fallbackSubmitLock.current = true;
        setSubmitting(true);
        setError("");
        requestController.current = new AbortController();
        try {
            const result = await api("/admin/face-stepup/fallback/verify", {
                method: "POST",
                body: { code: emailCode },
                signal: requestController.current.signal,
            });
            if (!result.verified) throw Object.assign(new Error("The code could not be verified."), { code: "STEPUP_CODE_INVALID", attempts_left: result.attempts_left });
            toast.success("Identity confirmed.");
            onComplete(true);
        } catch (requestError) {
            if (requestError.name === "AbortError") return;
            if (requestError.code === "FACE_LOCKED") {
                const retryAt = Date.now() + Math.max(1, Number(requestError.retry_after || requestError.retryAfter || 60)) * 1000;
                setLockedMessage(lockedUntilMessage(new Date(retryAt).toISOString()));
                setPhase("locked");
            } else {
                setAttemptsLeft(Number.isInteger(requestError.attempts_left) ? requestError.attempts_left : null);
                setError(requestError.code === "STEPUP_CODE_INVALID"
                    ? `That code could not be verified.${Number.isInteger(requestError.attempts_left) ? ` ${requestError.attempts_left} attempts remain.` : ""}`
                    : getFriendlyError(requestError));
            }
        } finally {
            requestController.current = null;
            fallbackSubmitLock.current = false;
            setSubmitting(false);
        }
    };

    if (!open) return null;

    return (
        <div className={confirmStyles.overlay} role="presentation">
            <section
                ref={dialogRef}
                className={`${confirmStyles.dialog} ${styles.dialog}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="stepup-title"
                aria-describedby="stepup-guidance"
            >
                <h2 id="stepup-title">{title}</h2>
                {notice && <p className={styles.guidance}>{notice}</p>}
                <p id="stepup-guidance">Center your face in the frame with good light. Remove hats or masks.</p>
                {phase === "loading" && <p role="status" aria-live="polite">Checking confirmation options...</p>}
                {error && <p className={styles.error} role="alert">{error}</p>}
                {attemptsLeft !== null && phase !== "locked" && (
                    <p className={styles.attempts} aria-live="polite">{attemptsLeft} attempts remain.</p>
                )}
                {phase === "locked" && <p className={styles.locked} role="status">{lockedMessage}</p>}
                {phase === "error" && (
                    <button type="button" className={styles.secondaryButton} onClick={() => {
                        setError("");
                        setPhase("loading");
                        void loadStatus();
                    }}>Try again</button>
                )}
                {phase !== "face" && (
                    <div className={confirmStyles.actions}>
                        <button type="button" onClick={cancel}>{cancelLabel}</button>
                    </div>
                )}
                {phase === "face" && !fallbackMode && (
                    <form onSubmit={handleFaceVerify}>
                        {retryRequired ? (
                            <p className={styles.guidance} role="status" aria-live="polite">
                                The last check did not pass. Start a new challenge when you are ready.
                            </p>
                        ) : (
                            <AdminFaceCapture
                                key={captureKey}
                                label="Live selfie"
                                disabled={submitting}
                                autoSubmitOnLivenessComplete={autoSubmitOnLivenessComplete}
                                onCapture={(file) => {
                                    setCapturedSelfie(file);
                                    setAutoSubmissionStarted(false);
                                }}
                                onLivenessComplete={handleLivenessComplete}
                                onCameraState={handleCameraState}
                            />
                        )}
                        <div className={confirmStyles.actions}>
                            <button type="button" onClick={cancel}>{cancelLabel}</button>
                            {retryRequired ? (
                                <button type="button" onClick={retryFaceVerification} disabled={submitting}>Try again</button>
                            ) : capturedSelfie && !autoSubmissionStarted ? (
                                <button type="submit" disabled={submitting}>
                                    {submitting ? "Checking..." : "Submit"}
                                </button>
                            ) : null}
                        </div>
                        {submitting && <p className={styles.verifying} role="status" aria-live="assertive">Checking your photo. Please wait.</p>}
                        {fallbackAvailable && (cameraUnavailable || providerUnavailable) && (
                            <button type="button" className={styles.emailLink} onClick={requestEmailCode} disabled={submitting}>
                                Send a code to my email
                            </button>
                        )}
                    </form>
                )}
                {phase === "face" && fallbackMode && (
                    <form onSubmit={verifyEmailCode}>
                        <label className={styles.codeLabel} htmlFor="stepup-email-code">6-digit email code</label>
                        <input
                            id="stepup-email-code"
                            className={styles.codeInput}
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            value={emailCode}
                            onChange={(event) => setEmailCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                            disabled={submitting}
                        />
                        <div className={confirmStyles.actions}>
                            <button type="button" onClick={cancel} disabled={submitting}>{cancelLabel}</button>
                            <button type="submit" disabled={emailCode.length !== 6 || submitting}>
                                {submitting ? "Verifying..." : "Verify code"}
                            </button>
                        </div>
                        <button
                            type="button"
                            className={styles.emailLink}
                            onClick={requestEmailCode}
                            disabled={submitting || resendSeconds > 0}
                        >
                            {resendSeconds > 0 ? `Send another code in ${resendSeconds}s` : "Send another code"}
                        </button>
                    </form>
                )}
                {phase === "face" && providerUnavailable && fallbackMode && (
                    <p className={styles.guidance}>Face confirmation is unavailable, so you can use the emailed code instead.</p>
                )}
            </section>
        </div>
    );
}
