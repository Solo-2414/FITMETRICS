import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { toastError, useToast } from "../ui/toast/useToast";
import InlineError from "../ui/InlineError";
import StepUpModal from "./StepUpModal";
import AdminFaceEnrollWizard from "./AdminFaceEnrollWizard";
import styles from "./AdminDeviceGate.module.css";

const FACE_NOTICE = "Face verification is for administrators only. It is used by the admin to verify their own identity on a new device and for sensitive actions. A short, randomized head-turn and blink check runs in the browser; live video is not uploaded, only submitted photos leave the browser. It is not used for members or staff, and it is not a member ID check.";

export default function AdminDeviceGate({ children }) {
    const { signOut } = useAuth();
    const toast = useToast();
    const trustLock = useRef(false);
    const [state, setState] = useState("checking");
    const [faceConfig, setFaceConfig] = useState(null);
    const [error, setError] = useState(null);
    const [trusting, setTrusting] = useState(false);
    const [enrollingFace, setEnrollingFace] = useState(false);

    const loadStatus = useCallback(async () => {
        setState("checking");
        setError(null);
        try {
            const deviceStatus = await api("/admin/device/status");
            if (deviceStatus.trusted || deviceStatus.enforced === false) {
                setState("allowed");
                return;
            }
            if (!deviceStatus.enrolled) {
                const faceStatus = await api("/admin/face-stepup/status");
                if (!faceStatus.enrolled) {
                    setFaceConfig(faceStatus.config);
                    setState("setup");
                    return;
                }
                setState("verify");
                return;
            }
            setState("verify");
        } catch (requestError) {
            setError(requestError);
            setState("error");
        }
    }, []);

    useEffect(() => {
        void Promise.resolve().then(loadStatus);
        const handleDeviceRequired = () => { void loadStatus(); };
        window.addEventListener("fitmetrics:device-required", handleDeviceRequired);
        return () => window.removeEventListener("fitmetrics:device-required", handleDeviceRequired);
    }, [loadStatus]);

    const trustThisDevice = useCallback(async () => {
        if (trustLock.current) return;
        trustLock.current = true;
        setTrusting(true);
        setError(null);
        try {
            await api("/admin/device/trust", { method: "POST" });
            toast.success("This device is now trusted.");
            setState("allowed");
        } catch (requestError) {
            toast.error(toastError(requestError));
            setError(requestError);
            setState("trust-error");
        } finally {
            trustLock.current = false;
            setTrusting(false);
        }
    }, [toast]);

    const handleFaceComplete = useCallback((verified) => {
        if (verified) void trustThisDevice();
    }, [trustThisDevice]);

    const handleEnrollmentComplete = useCallback(() => {
        void trustThisDevice();
    }, [trustThisDevice]);

    const logout = useCallback(() => {
        void signOut();
    }, [signOut]);

    const handleReferenceMissing = useCallback(() => {
        setState("missing-reference");
    }, []);

    if (state === "allowed") return children;
    if (state === "verify") {
        return (
            <StepUpModal
                open
                title="Confirm it's you on this device"
                notice={FACE_NOTICE}
                cancelLabel="Log out"
                autoSubmitOnLivenessComplete
                onCancel={logout}
                onReferenceMissing={handleReferenceMissing}
                onComplete={handleFaceComplete}
            />
        );
    }

    return (
        <main className={styles.screen}>
            <section className={styles.card}>
                {state === "checking" && (
                    <>
                        <h1>Checking this device</h1>
                        <p role="status" aria-live="polite">Please wait while we check your admin device.</p>
                        <button type="button" className={styles.logout} onClick={logout}>Log out</button>
                    </>
                )}
                {state === "setup" && (
                    <>
                        <h1>Set up Face ID for your admin account</h1>
                        <p className={styles.notice}>{FACE_NOTICE}</p>
                        <AdminFaceEnrollWizard
                            config={faceConfig}
                            onComplete={handleEnrollmentComplete}
                            onCancel={() => setState("allowed")}
                            onSubmittingChange={setEnrollingFace}
                        />
                        <button type="button" className={styles.later} onClick={() => setState("allowed")} disabled={enrollingFace}>
                            Set up later
                        </button>
                        <button type="button" className={styles.logout} onClick={logout}>Log out</button>
                    </>
                )}
                {state === "missing-reference" && (
                    <>
                        <h1>Stored face photo is missing</h1>
                        <p className={styles.notice}>
                            The stored face photo is missing. The owner must run the admin face reset. Log out and contact the owner.
                        </p>
                        <button type="button" className={styles.logout} onClick={logout}>Log out</button>
                    </>
                )}
                {state === "error" && (
                    <>
                        <h1>We couldn't check this device</h1>
                        <InlineError error={error} onRetry={loadStatus} />
                        <button type="button" className={styles.logout} onClick={logout}>Log out</button>
                    </>
                )}
                {state === "trust-error" && (
                    <>
                        <h1>Face confirmation is set up</h1>
                        <p className={styles.notice}>{FACE_NOTICE}</p>
                        <p className={styles.notice}>We couldn't trust this device yet. Try again to continue.</p>
                        <button type="button" className={styles.primary} onClick={trustThisDevice} disabled={trusting}>
                            {trusting ? "Trusting device..." : "Try again"}
                        </button>
                        <button type="button" className={styles.logout} onClick={logout}>Log out</button>
                    </>
                )}
            </section>
        </main>
    );
}
