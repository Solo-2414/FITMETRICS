import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../ui/toast/useToast";
import InlineError from "../ui/InlineError";
import styles from "./AdminMfaGate.module.css";
import QRCode from "qrcode";
import { getAdminMfaErrorMessage } from "../../lib/adminMfaErrors";

function getGateErrorMessage(error) {
    if (/friendly name.*already exists/i.test(error?.message || "")) {
        return "An unfinished authenticator setup is already linked to your account. Choose “Restart setup” and we’ll create a fresh setup.";
    }
    const mfaErrorMessage = getAdminMfaErrorMessage(error);
    if (mfaErrorMessage) return mfaErrorMessage;
    return error?.message || "We couldn't check or set up your authenticator. Please try again.";
}

export default function AdminMfaGate({ children }) {
    const { signOut } = useAuth();
    const toast = useToast();
    const codeRef = useRef(null);
    const [status, setStatus] = useState("checking");
    const [error, setError] = useState("");
    const [code, setCode] = useState("");
    const [factor, setFactor] = useState(null);
    const [verifiedFactors, setVerifiedFactors] = useState([]);
    const [secret, setSecret] = useState("");
    const [qr, setQr] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const prepareEnrollment = useCallback(async () => {
        setStatus("checking");
        setError("");
        const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
        if (factorsError) throw factorsError;
        for (const item of factors.totp.filter((entry) => entry.status !== "verified")) {
            const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: item.id });
            if (unenrollError) throw unenrollError;
        }
        const existingNames = new Set(
            [...(factors.totp || []), ...(factors.phone || [])]
                .map((item) => item.friendly_name)
                .filter(Boolean),
        );
        const baseName = "FITMETRICS Authenticator";
        let suffix = 1;
        let data;
        let enrolled = false;
        while (!enrolled && suffix <= 5) {
            const friendlyName = suffix === 1 ? baseName : `${baseName} ${suffix}`;
            suffix += 1;
            if (existingNames.has(friendlyName)) continue;
            const result = await supabase.auth.mfa.enroll({
                factorType: "totp",
                friendlyName,
            });
            if (!result.error) {
                data = result.data;
                enrolled = true;
            } else if (/friendly name.*already exists/i.test(result.error.message || "")) {
                existingNames.add(friendlyName);
            } else {
                throw result.error;
            }
        }
        if (!enrolled) throw new Error("An authenticator setup already exists for this account.");
        const qrDataUrl = await QRCode.toDataURL(data.totp.uri);
        setFactor(data);
        setSecret(data.totp.secret);
        setQr(qrDataUrl);
        setStatus("enroll");
    }, []);

    const recheck = useCallback(async () => {
        setStatus("checking");
        setError("");
        try {
            const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
            if (error) throw error;
            if (data.currentLevel === "aal2") {
                setStatus("allowed");
                return;
            }
            const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
            if (factorsError) throw factorsError;
            const verified = factors.totp.filter((item) => item.status === "verified");
            if (verified.length > 0) {
                setVerifiedFactors(verified);
                setStatus("challenge");
                window.setTimeout(() => codeRef.current?.focus(), 0);
            } else {
                await prepareEnrollment();
            }
        } catch (err) {
            setError(getGateErrorMessage(err));
            setStatus("error");
        }
    }, [prepareEnrollment]);

    useEffect(() => {
        void Promise.resolve().then(recheck);
        const onRequired = () => recheck();
        window.addEventListener("fitmetrics:mfa-required", onRequired);
        return () => window.removeEventListener("fitmetrics:mfa-required", onRequired);
    }, [recheck]);

    const verify = async (event) => {
        event.preventDefault();
        if (!/^\d{6}$/.test(code)) {
            setError("Enter the 6-digit code from your authenticator app.");
            toast.error("Enter the 6-digit code from your authenticator app.");
            return;
        }
        setSubmitting(true);
        setError("");
        try {
            const factorsToVerify = status === "enroll"
                ? (factor ? [factor] : [])
                : verifiedFactors;
            let verified = false;
            let lastVerificationError;
            for (const verifiedFactor of factorsToVerify) {
                const { error: verificationError } = await supabase.auth.mfa.challengeAndVerify({
                    factorId: verifiedFactor.id,
                    code,
                });
                if (!verificationError) {
                    verified = true;
                    break;
                }
                if (verificationError.code !== "mfa_verification_failed") {
                    throw verificationError;
                }
                lastVerificationError = verificationError;
            }
            if (!verified) {
                throw lastVerificationError || new Error("No verified authenticator devices are available.");
            }
            const { error: refreshError } = await supabase.auth.refreshSession();
            if (refreshError) throw refreshError;
            toast.success("Authenticator confirmed.");
            setStatus("allowed");
        } catch (err) {
            const message = getAdminMfaErrorMessage(err, { verification: true })
                || err.message
                || "The authenticator code could not be verified.";
            setError(message);
            toast.error(message);
        } finally {
            setSubmitting(false);
        }
    };

    const copySecret = async () => {
        try {
            await navigator.clipboard.writeText(secret);
            toast.success("Manual setup key copied.");
        } catch {
            toast.error("Copy failed. Select and copy the setup key manually.");
        }
    };

    if (status === "allowed") return children;
    if (status === "checking") {
        return <div className={styles.screen} role="status" aria-live="polite">Checking authenticator status...</div>;
    }
    return (
        <main className={styles.screen}>
            <div className={styles.card}>
                <div className={styles.icon}><i className="fa-solid fa-shield-halved" aria-hidden="true"></i></div>
                <h1>
                    {status === "enroll"
                        ? "Set up an authenticator app"
                        : status === "error"
                            ? "Let's get your authenticator set up"
                            : "Confirm with your authenticator app"}
                </h1>
                {error && <InlineError error={error} />}
                {status === "enroll" && (
                    <>
                        <p>Scan the QR code with an authenticator app, then enter the 6-digit code.</p>
                        {qr && <img className={styles.qr} src={qr} alt="Authenticator QR code" />}
                        {secret && (
                            <div>
                                <label className={styles.label} htmlFor="mfa-secret">Manual setup key</label>
                                <div className={styles.secretRow}>
                                    <input id="mfa-secret" className={styles.secret} value={secret} readOnly />
                                    <button type="button" className={styles.secondary} onClick={copySecret}>Copy</button>
                                </div>
                            </div>
                        )}
                        <form onSubmit={verify}>
                            <label className={styles.label} htmlFor="mfa-code">6-digit code</label>
                            <input id="mfa-code" ref={codeRef} className={styles.code} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" required />
                            <button type="submit" className={styles.primary} disabled={submitting}>{submitting ? "Verifying..." : "Verify and enable"}</button>
                        </form>
                        <p className={styles.note}>After setup, add a second device from Security so a lost phone does not lock you out.</p>
                    </>
                )}
                {status === "challenge" && (
                    <form onSubmit={verify}>
                        <p>Enter the code shown in your authenticator app.</p>
                        <label className={styles.label} htmlFor="mfa-code">6-digit code</label>
                        <input id="mfa-code" ref={codeRef} className={styles.code} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" required />
                        <button type="submit" className={styles.primary} disabled={submitting}>{submitting ? "Verifying..." : "Verify"}</button>
                    </form>
                )}
                {status === "error" && (
                    <>
                        <p>Restarting only replaces an unfinished setup. Your verified authenticator devices are not removed.</p>
                        <button type="button" className={styles.secondary} onClick={recheck}>Restart setup</button>
                    </>
                )}
                <button type="button" className={styles.logout} onClick={signOut}>Log out</button>
            </div>
        </main>
    );
}
