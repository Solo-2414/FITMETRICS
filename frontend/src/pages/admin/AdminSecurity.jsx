import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import InlineError from "../../components/ui/InlineError";
import AdminFaceCapture from "../../components/admin/AdminFaceCapture";
import { useStepUp } from "../../context/StepUpContext";
import { api, getFriendlyError } from "../../lib/api";
import { faceReasonMessage } from "../../lib/adminFaceReasons";
import { useToast, toastError } from "../../components/ui/toast/useToast";
import { useConfirm } from "../../components/ui/toast/useConfirm";
import { SkeletonRegion, Skeleton } from "../../components/ui/Skeleton";
import { useMinimumLoading } from "../../hooks/useApiData";
import styles from "./AdminSecurity.module.css";
import QRCode from "qrcode";

export default function AdminSecurity() {
    const toast = useToast();
    const confirm = useConfirm();
    const { requestStepUp } = useStepUp();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [factors, setFactors] = useState([]);
    const [adding, setAdding] = useState(false);
    const [newFactor, setNewFactor] = useState(null);
    const [code, setCode] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [faceLoading, setFaceLoading] = useState(true);
    const [faceError, setFaceError] = useState("");
    const [faceStatus, setFaceStatus] = useState(null);
    const [faceStep, setFaceStep] = useState("idle");
    const [faceMode, setFaceMode] = useState("enroll");
    const [faceConsent, setFaceConsent] = useState(false);
    const [idImage, setIdImage] = useState(null);
    const [selfieImage, setSelfieImage] = useState(null);
    const [faceSubmitting, setFaceSubmitting] = useState(false);
    const showFaceSkeleton = useMinimumLoading(faceLoading, 300);

    const loadFaceStatus = useCallback(async () => {
        try {
            setFaceStatus(await api("/admin/face-stepup/status"));
            setFaceError("");
        } catch (err) {
            setFaceError(err);
        } finally {
            setFaceLoading(false);
        }
    }, []);
    const retryFaceStatus = () => {
        setFaceLoading(true);
        setFaceError("");
        void loadFaceStatus();
    };

    const loadFactors = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const { data, error: factorsError } = await supabase.auth.mfa.listFactors();
            if (factorsError) throw factorsError;
            setFactors((data.totp || []).filter((factor) => factor.status === "verified"));
        } catch (err) {
            setError(err.message || "Unable to load authenticator devices.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void Promise.resolve().then(loadFactors);
    }, [loadFactors]);

    useEffect(() => {
        void Promise.resolve().then(loadFaceStatus);
    }, [loadFaceStatus]);

    const addDevice = async () => {
        setAdding(true);
        setError("");
        setCode("");
        try {
            const { data, error: enrollError } = await supabase.auth.mfa.enroll({
                factorType: "totp",
                friendlyName: `FITMETRICS Authenticator ${factors.length + 1}`,
            });
            if (enrollError) throw enrollError;
            setNewFactor({
                ...data,
                qrDataUrl: await QRCode.toDataURL(data.totp.uri),
            });
        } catch (err) {
            setError(err.message || "Unable to start authenticator setup.");
            toast.error(err);
            setAdding(false);
        }
    };

    const verifyNewDevice = async (event) => {
        event.preventDefault();
        if (!/^\d{6}$/.test(code)) {
            setError("Enter the 6-digit code from the authenticator app.");
            toast.error("Enter the 6-digit code from the authenticator app.");
            return;
        }
        setSubmitting(true);
        setError("");
        try {
            const { error } = await supabase.auth.mfa.challengeAndVerify({
                factorId: newFactor.id,
                code,
            });
            if (error) throw error;
            await supabase.auth.refreshSession();
            toast.success("Authenticator device added.");
            setNewFactor(null);
            setCode("");
            setAdding(false);
            await loadFactors();
        } catch (err) {
            setError(err.message || "Unable to verify the authenticator device.");
            toast.error(err);
        } finally {
            setSubmitting(false);
        }
    };

    const removeDevice = async (factor) => {
        if (factors.length <= 1) {
            const message = "The last authenticator device cannot be removed. Add a second device before removing this one.";
            setError(message);
            toast.warning(message);
            return;
        }
        const confirmed = await confirm({
            title: "Remove authenticator device?",
            message: `Remove "${factor.friendly_name || "Authenticator device"}"? It can no longer be used for admin sign-in.`,
            confirmLabel: "Remove device",
            danger: true,
        });
        if (!confirmed) return;
        try {
            const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
            if (unenrollError) throw unenrollError;
            toast.success("Authenticator device removed.");
            await loadFactors();
        } catch (err) {
            setError(err.message || "Unable to remove the authenticator device.");
            toast.error(err);
        }
    };

    const copySecret = async () => {
        try {
            await navigator.clipboard.writeText(newFactor.totp.secret);
            toast.success("Manual setup key copied.");
        } catch {
            toast.error("Copy failed. Select and copy the setup key manually.");
        }
    };

    const clearFaceWizard = () => {
        setFaceStep("idle");
        setFaceConsent(false);
        setIdImage(null);
        setSelfieImage(null);
        setFaceSubmitting(false);
    };

    const startFaceWizard = async (replace = false) => {
        if (replace && !await requestStepUp()) return;
        setFaceMode(replace ? "replace" : "enroll");
        setFaceConsent(false);
        setIdImage(null);
        setSelfieImage(null);
        setFaceStep("consent");
    };

    const advanceFaceWizard = () => {
        if (faceStep === "consent") {
            if (!faceConsent) return;
            setFaceStep(faceStatus?.config?.require_id ? "id" : "selfie");
        } else if (faceStep === "id" && idImage) {
            setFaceStep("selfie");
        } else if (faceStep === "selfie" && selfieImage) {
            setFaceStep("review");
        }
    };

    const submitFaceEnrollment = async () => {
        if (!faceConsent || !selfieImage || (faceStatus?.config?.require_id && !idImage) || faceSubmitting) return;
        setFaceSubmitting(true);
        const body = new FormData();
        body.append("consent", "true");
        body.append("consent_version", "admin-face-consent-v1");
        body.append("selfie_image", selfieImage, "selfie.jpg");
        if (idImage) body.append("id_image", idImage, "government-id.jpg");
        try {
            let result;
            try {
                result = await api("/admin/face-stepup/enroll", { method: "POST", body });
            } catch (err) {
                if (err.code !== "STEPUP_REQUIRED") throw err;
                if (!await requestStepUp()) {
                    setFaceStep(faceStatus?.config?.require_id ? "id" : "selfie");
                    return;
                }
                result = await api("/admin/face-stepup/enroll", { method: "POST", body });
            }
            if (!result.enrolled) throw new Error("Face confirmation could not be completed.");
            toast.success(faceMode === "replace" ? "Face confirmation replaced." : "Face confirmation enabled.");
            clearFaceWizard();
            await loadFaceStatus();
        } catch (err) {
            setFaceStep(faceStatus?.config?.require_id ? "id" : "selfie");
            toast.error(err.reason_codes?.length ? faceReasonMessage(err.reason_codes) : getFriendlyError(err));
        } finally {
            setFaceSubmitting(false);
            setIdImage(null);
            setSelfieImage(null);
        }
    };

    const removeFaceEnrollment = async () => {
        const confirmed = await confirm({
            title: "Remove face confirmation?",
            message: "Sensitive admin actions will no longer require face confirmation for this account.",
            confirmLabel: "Remove",
            danger: true,
        });
        if (!confirmed || !await requestStepUp()) return;
        try {
            try {
                await api("/admin/face-stepup/enrollment", { method: "DELETE" });
            } catch (err) {
                if (err.code !== "STEPUP_REQUIRED") throw err;
                if (!await requestStepUp()) return;
                await api("/admin/face-stepup/enrollment", { method: "DELETE" });
            }
            toast.success("Face confirmation removed.");
            await loadFaceStatus();
        } catch (err) {
            toast.error(toastError(err));
        }
    };

    return (
        <>
            {error && <InlineError error={error} onRetry={error.includes("Unable") ? loadFactors : undefined} />}
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3" data-aos="fade-down">
                <div>
                    <h1 className={styles.pageTitle}>Security</h1>
                    <p className={styles.pageDesc}>Manage your authenticator devices</p>
                </div>
                {!adding && (
                    <button type="button" className={styles.btnPrimary} onClick={addDevice}>
                        <i className="fa-solid fa-plus"></i> Add device
                    </button>
                )}
            </div>
            <section className={`${styles.settingsCard} mb-4`}>
                <div className={styles.cardHeader}>
                    <h2 className={styles.cardTitle}>Face confirmation</h2>
                    <p className={styles.cardDesc}>An additional check for sensitive admin actions.</p>
                </div>
                {showFaceSkeleton ? (
                    <SkeletonRegion label="Loading face confirmation" className={styles.cardBody}>
                        <div className={`${styles.deviceRow} ${styles.faceStatusRow}`}>
                            <Skeleton w={40} h={40} r={8} />
                            <div style={{ flex: 1, display: "grid", gap: 8 }}>
                                <Skeleton w="42%" h={12} />
                                <Skeleton w="64%" h={10} />
                            </div>
                            <Skeleton w={80} h={32} r={8} />
                        </div>
                    </SkeletonRegion>
                ) : faceError ? (
                    <div className={styles.cardBody}>
                        <InlineError error={faceError} onRetry={retryFaceStatus} />
                    </div>
                ) : (
                    <div className={styles.cardBody}>
                        <div className={`${styles.deviceRow} ${styles.faceStatusRow}`}>
                            <div className={styles.iconBoxPrimary}><i className="fa-solid fa-camera" aria-hidden="true"></i></div>
                            <div className={styles.deviceInfo}>
                                <strong>{faceStatus?.enrolled ? "Enrolled" : "Not enrolled"}</strong>
                                {faceStatus?.enrolled && (
                                    <span>
                                        Enrolled {faceStatus.enrolled_at
                                            ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date(faceStatus.enrolled_at))
                                            : "date unavailable"}
                                    </span>
                                )}
                            </div>
                            {faceStep === "idle" && faceStatus?.enrolled && (
                                <>
                                    <button type="button" className={styles.btnSecondary} onClick={() => startFaceWizard(true)}>Replace</button>
                                    <button type="button" className={styles.btnSecondary} onClick={removeFaceEnrollment}>Remove</button>
                                </>
                            )}
                            {faceStep === "idle" && !faceStatus?.enrolled && (
                                <button type="button" className={styles.btnPrimary} onClick={() => startFaceWizard(false)}>Set up</button>
                            )}
                        </div>
                        {faceStep !== "idle" && (
                            <div className={styles.faceWizard}>
                                <p className={styles.cardDesc}>
                                    {faceStep === "consent" && "Step 1: Review and agree before continuing."}
                                    {faceStep === "id" && "Step 2: Add a clear photo of your government ID."}
                                    {faceStep === "selfie" && `Step ${faceStatus?.config?.require_id ? "3" : "2"}: Capture a live selfie.`}
                                    {faceStep === "review" && "Review your photos before submitting."}
                                </p>
                                {faceStep === "consent" && (
                                    <label className={styles.faceConsent}>
                                        <input type="checkbox" checked={faceConsent} onChange={(event) => setFaceConsent(event.target.checked)} />
                                        <span>{faceStatus?.config?.consent_text}</span>
                                    </label>
                                )}
                                {faceStep === "id" && (
                                    <AdminFaceCapture label="Government ID photo" allowUpload onCapture={setIdImage} />
                                )}
                                {faceStep === "selfie" && (
                                    <AdminFaceCapture label="Live selfie" onCapture={setSelfieImage} />
                                )}
                                {faceStep === "review" && (
                                    <ul className={styles.faceReview}>
                                        {faceStatus?.config?.require_id && <li>Government ID photo ready</li>}
                                        <li>Live selfie ready</li>
                                        <li>Your photos are sent only when you submit.</li>
                                    </ul>
                                )}
                                <div className="d-flex flex-wrap gap-2 mt-3">
                                    {faceStep !== "consent" && (
                                        <button type="button" className={styles.btnSecondary} onClick={() => {
                                            setFaceStep(faceStep === "review" ? "selfie" : faceStep === "selfie" && faceStatus?.config?.require_id ? "id" : "consent");
                                        }}>Back</button>
                                    )}
                                    {faceStep === "review" ? (
                                        <button type="button" className={styles.btnPrimary} onClick={submitFaceEnrollment} disabled={faceSubmitting}>
                                            {faceSubmitting ? "Submitting..." : "Submit"}
                                        </button>
                                    ) : (
                                        <button type="button" className={styles.btnPrimary} onClick={advanceFaceWizard} disabled={
                                            (faceStep === "consent" && !faceConsent)
                                            || (faceStep === "id" && !idImage)
                                            || (faceStep === "selfie" && !selfieImage)
                                        }>Continue</button>
                                    )}
                                    <button type="button" className={styles.btnSecondary} onClick={clearFaceWizard}>Cancel</button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </section>
            {newFactor && (
                <section className={`${styles.settingsCard} mb-4`}>
                    <div className={styles.cardHeader}>
                        <h2 className={styles.cardTitle}>Add another authenticator device</h2>
                        <p className={styles.cardDesc}>Scan or enter the setup key in your authenticator app.</p>
                    </div>
                    <div className={styles.cardBody}>
                        <img className={styles.qr} src={newFactor.qrDataUrl} alt="Authenticator QR code" />
                        <label className={styles.formLabel} htmlFor="security-mfa-secret">Manual setup key</label>
                        <div className={styles.secretRow}>
                            <input id="security-mfa-secret" className={styles.formInput} value={newFactor.totp.secret} readOnly />
                            <button type="button" className={styles.btnSecondary} onClick={copySecret}>Copy</button>
                        </div>
                        <form onSubmit={verifyNewDevice} className="mt-3">
                            <label className={styles.formLabel} htmlFor="security-mfa-code">6-digit code</label>
                            <input id="security-mfa-code" className={styles.formInput} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" required />
                            <div className="d-flex gap-2 mt-3">
                                <button type="submit" className={styles.btnPrimary} disabled={submitting}>{submitting ? "Verifying..." : "Verify device"}</button>
                                <button type="button" className={styles.btnSecondary} onClick={async () => {
                                    await supabase.auth.mfa.unenroll({ factorId: newFactor.id });
                                    setNewFactor(null);
                                    setAdding(false);
                                }}>Cancel</button>
                            </div>
                        </form>
                    </div>
                </section>
            )}
            <section className={styles.settingsCard}>
                <div className={styles.cardHeader}>
                    <h2 className={styles.cardTitle}>Authenticator devices</h2>
                    <p className={styles.cardDesc}>Recommended: keep at least two devices configured.</p>
                </div>
                {loading ? (
                    <SkeletonRegion label="Loading authenticator devices" className={styles.cardBody}>
                        {[0, 1].map((row) => (
                            <div className={styles.deviceRow} key={row}>
                                <div className={styles.iconBoxPrimary}><i className="fa-solid fa-mobile-screen-button"></i></div>
                                <div style={{ flex: 1 }}><Skeleton w="45%" h={12} /><Skeleton w="30%" h={10} /></div>
                            </div>
                        ))}
                    </SkeletonRegion>
                ) : factors.length === 0 ? (
                    <div className={styles.cardBody}>
                        <p className={styles.cardDesc}>No verified authenticator devices.</p>
                    </div>
                ) : (
                    <div className={styles.cardBody}>
                        {factors.map((factor) => (
                            <div className={styles.deviceRow} key={factor.id}>
                                <div className={styles.iconBoxPrimary}><i className="fa-solid fa-mobile-screen-button" aria-hidden="true"></i></div>
                                <div className={styles.deviceInfo}>
                                    <strong>{factor.friendly_name || "Authenticator device"}</strong>
                                    <span>Added {factor.created_at ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium" }).format(new Date(factor.created_at)) : "Unknown"}</span>
                                </div>
                                <button type="button" className={styles.btnSecondary} onClick={() => removeDevice(factor)}>Remove</button>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </>
    );
}
