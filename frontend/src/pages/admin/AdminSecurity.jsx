import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import InlineError from "../../components/ui/InlineError";
import { useStepUp } from "../../context/StepUpContext";
import { api } from "../../lib/api";
import { useToast, toastError } from "../../components/ui/toast/useToast";
import { useConfirm } from "../../components/ui/toast/useConfirm";
import { SkeletonRegion, Skeleton } from "../../components/ui/Skeleton";
import { useMinimumLoading } from "../../hooks/useApiData";
import AdminFaceEnrollWizard from "../../components/admin/AdminFaceEnrollWizard";
import styles from "./AdminSecurity.module.css";
import QRCode from "qrcode";
import { getAdminMfaErrorMessage } from "../../lib/adminMfaErrors";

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
    const [trustedDevicesLoading, setTrustedDevicesLoading] = useState(true);
    const [trustedDevicesError, setTrustedDevicesError] = useState("");
    const [trustedDevices, setTrustedDevices] = useState([]);
    const [faceLoading, setFaceLoading] = useState(true);
    const [faceError, setFaceError] = useState("");
    const [faceStatus, setFaceStatus] = useState(null);
    const [faceWizardMode, setFaceWizardMode] = useState(null);
    const showFaceSkeleton = useMinimumLoading(faceLoading, 300);
    const showDevicesSkeleton = useMinimumLoading(trustedDevicesLoading, 300);

    const loadTrustedDevices = useCallback(async () => {
        setTrustedDevicesLoading(true);
        setTrustedDevicesError("");
        try {
            const result = await api("/admin/devices");
            const now = Date.now();
            setTrustedDevices((result.devices || []).map((device) => ({
                ...device,
                expired: Date.parse(device.expires_at) <= now,
            })));
        } catch (err) {
            setTrustedDevicesError(err);
        } finally {
            setTrustedDevicesLoading(false);
        }
    }, []);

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
            setError(getAdminMfaErrorMessage(err) || err.message || "Unable to load authenticator devices.");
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

    useEffect(() => {
        void Promise.resolve().then(loadTrustedDevices);
    }, [loadTrustedDevices]);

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
            const message = getAdminMfaErrorMessage(err) || err.message || "Unable to start authenticator setup.";
            setError(message);
            toast.error(message);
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
            const { error: refreshError } = await supabase.auth.refreshSession();
            if (refreshError) throw refreshError;
            toast.success("Authenticator device added.");
            setNewFactor(null);
            setCode("");
            setAdding(false);
            await loadFactors();
        } catch (err) {
            const message = getAdminMfaErrorMessage(err, { verification: true })
                || err.message
                || "Unable to verify the authenticator device.";
            setError(message);
            toast.error(message);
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
            const message = getAdminMfaErrorMessage(err) || err.message || "Unable to remove the authenticator device.";
            setError(message);
            toast.error(message);
        }
    };

    const cancelAddDevice = async () => {
        if (!newFactor) return;
        try {
            const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: newFactor.id });
            if (unenrollError) throw unenrollError;
            setNewFactor(null);
            setAdding(false);
            setError("");
        } catch (err) {
            const message = getAdminMfaErrorMessage(err) || err.message || "Unable to cancel authenticator setup.";
            setError(message);
            toast.error(message);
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

    const clearFaceWizard = () => setFaceWizardMode(null);

    const startFaceWizard = async (replace = false) => {
        if (replace && !await requestStepUp()) return;
        setFaceWizardMode(replace ? "replace" : "enroll");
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
            await loadTrustedDevices();
        } catch (err) {
            toast.error(toastError(err));
        }
    };

    const removeTrustedDevice = async (device) => {
        const confirmed = await confirm({
            title: "Remove trusted device?",
            message: device.this_device
                ? `Remove "${device.label}"? This device will need to confirm again.`
                : `Remove "${device.label}" from trusted devices?`,
            confirmLabel: "Remove device",
            danger: true,
        });
        if (!confirmed) return;
        try {
            const result = await api(`/admin/devices/${device.id}`, { method: "DELETE" });
            toast.success("Trusted device removed.");
            if (result.this_device) {
                window.dispatchEvent(new Event("fitmetrics:device-required"));
                return;
            }
            await loadTrustedDevices();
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
                    <p className={styles.faceNotice}>Face verification is for administrators only. It is used by the admin to verify their own identity on a new device and for sensitive actions. It is not used for members or staff, and it is not a member ID check.</p>
                    <h2 className={styles.cardTitle}>Face confirmation</h2>
                    <p className={styles.cardDesc}>An additional check for sensitive admin actions. A short, randomized head-turn and blink check runs in your browser; live video is not uploaded, only submitted photos leave the browser.</p>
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
                            {!faceWizardMode && faceStatus?.enrolled && (
                                <>
                                    <button type="button" className={styles.btnSecondary} onClick={() => startFaceWizard(true)}>Replace</button>
                                    <button type="button" className={styles.btnSecondary} onClick={removeFaceEnrollment}>Remove</button>
                                </>
                            )}
                            {!faceWizardMode && !faceStatus?.enrolled && (
                                <button type="button" className={styles.btnPrimary} onClick={() => startFaceWizard(false)}>Set up</button>
                            )}
                        </div>
                        {faceWizardMode && (
                            <AdminFaceEnrollWizard
                                mode={faceWizardMode}
                                config={faceStatus?.config}
                                onComplete={async () => {
                                    clearFaceWizard();
                                    await loadFaceStatus();
                                }}
                                onCancel={clearFaceWizard}
                            />
                        )}
                    </div>
                )}
            </section>
            <section className={`${styles.settingsCard} mb-4`}>
                <div className={styles.cardHeader}>
                    <h2 className={styles.cardTitle}>Trusted devices</h2>
                    <p className={styles.cardDesc}>Devices that can skip the new-device face check.</p>
                </div>
                {showDevicesSkeleton ? (
                    <SkeletonRegion label="Loading trusted devices" className={styles.cardBody}>
                        {[0, 1].map((row) => (
                            <div className={`${styles.deviceRow} ${styles.faceStatusRow}`} key={row}>
                                <Skeleton w={40} h={40} r={8} />
                                <div style={{ flex: 1, display: "grid", gap: 8 }}>
                                    <Skeleton w="42%" h={12} />
                                    <Skeleton w="64%" h={10} />
                                </div>
                                <Skeleton w={80} h={32} r={8} />
                            </div>
                        ))}
                    </SkeletonRegion>
                ) : trustedDevicesError ? (
                    <div className={styles.cardBody}>
                        <InlineError error={trustedDevicesError} onRetry={loadTrustedDevices} />
                    </div>
                ) : trustedDevices.length === 0 ? (
                    <div className={styles.cardBody}>
                        <p className={styles.cardDesc}>No trusted devices.</p>
                    </div>
                ) : (
                    <div className={styles.cardBody}>
                        {trustedDevices.map((device) => (
                            <div className={`${styles.deviceRow} ${styles.faceStatusRow}`} key={device.id}>
                                <div className={styles.iconBoxPrimary}><i className="fa-solid fa-laptop" aria-hidden="true"></i></div>
                                <div className={styles.deviceInfo}>
                                    <strong>{device.label}</strong>
                                    <span>
                                        Added {device.created_at ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date(device.created_at)) : "date unavailable"}
                                        {" · "}Last used {device.last_used_at ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date(device.last_used_at)) : "date unavailable"}
                                    </span>
                                </div>
                                {device.expired
                                    ? <span className={styles.deviceTag}>Expired</span>
                                    : device.this_device && <span className={styles.deviceTag}>This device</span>}
                                <button type="button" className={styles.btnSecondary} onClick={() => removeTrustedDevice(device)}>Remove</button>
                            </div>
                        ))}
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
                                <button type="button" className={styles.btnSecondary} onClick={cancelAddDevice}>Cancel</button>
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
