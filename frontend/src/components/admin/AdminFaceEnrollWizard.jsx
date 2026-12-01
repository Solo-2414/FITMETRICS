import { useRef, useState } from "react";
import { api, getFriendlyError } from "../../lib/api";
import { faceQualityHintMessages, faceReasonMessage } from "../../lib/adminFaceReasons";
import { useStepUp } from "../../context/StepUpContext";
import { useToast } from "../ui/toast/useToast";
import AdminFaceCapture from "./AdminFaceCapture";
import styles from "../../pages/admin/AdminSecurity.module.css";

export default function AdminFaceEnrollWizard({ config, mode = "enroll", onComplete, onCancel, onSubmittingChange }) {
    const toast = useToast();
    const { requestStepUp } = useStepUp();
    const submitLock = useRef(false);
    const [step, setStep] = useState("consent");
    const [consent, setConsent] = useState(false);
    const [idImage, setIdImage] = useState(null);
    const [selfieImage, setSelfieImage] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const [qualityReason, setQualityReason] = useState("");
    const [qualityHints, setQualityHints] = useState([]);

    const advance = () => {
        if (step === "consent" && consent) {
            setStep(config?.require_id ? "id" : "selfie");
        } else if (step === "id" && idImage) {
            setStep("selfie");
        } else if (step === "selfie" && selfieImage) {
            setStep("review");
        }
    };

    const submit = async () => {
        if (!consent || !selfieImage || (config?.require_id && !idImage) || submitting || submitLock.current) return;
        submitLock.current = true;
        setSubmitting(true);
        onSubmittingChange?.(true);
        setQualityReason("");
        setQualityHints([]);
        const body = new FormData();
        body.append("consent", "true");
        body.append("consent_version", config?.consent_version || "admin-face-consent-v3");
        body.append("selfie_image", selfieImage, "selfie.jpg");
        if (idImage) body.append("id_image", idImage, "government-id.jpg");
        try {
            let result;
            try {
                result = await api("/admin/face-stepup/enroll", { method: "POST", body });
            } catch (error) {
                if (error.code !== "STEPUP_REQUIRED") throw error;
                if (!await requestStepUp()) {
                    setStep(config?.require_id ? "id" : "selfie");
                    return;
                }
                result = await api("/admin/face-stepup/enroll", { method: "POST", body });
            }
            if (!result.enrolled) throw new Error("Face confirmation could not be completed.");
            toast.success(mode === "replace" ? "Face confirmation replaced." : "Face confirmation enabled.");
            await onComplete?.(result);
        } catch (error) {
            setStep(config?.require_id ? "id" : "selfie");
            const reason = error.reason_codes?.length ? faceReasonMessage(error.reason_codes) : getFriendlyError(error);
            setQualityReason(reason);
            setQualityHints(faceQualityHintMessages(error.hints));
            toast.error(reason);
        } finally {
            submitLock.current = false;
            setSubmitting(false);
            onSubmittingChange?.(false);
            setIdImage(null);
            setSelfieImage(null);
        }
    };

    return (
        <div className={styles.faceWizard}>
            <p className={styles.cardDesc}>
                {step === "consent" && "Step 1: Review and agree before continuing."}
                {step === "id" && "Step 2: Add a clear photo of your government ID."}
                {step === "selfie" && `Step ${config?.require_id ? "3" : "2"}: Capture a live selfie.`}
                {step === "review" && "Review your photos before submitting."}
            </p>
            {step === "consent" && (
                <label className={styles.faceConsent}>
                    <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                    <span>{config?.consent_text}</span>
                </label>
            )}
            {step === "id" && (
                <>
                    <p className={styles.cardDesc}>
                        Use an original, unexpired Philippine government photo ID such as a passport, driver's license, UMID or PhilID. Place the card flat on a plain surface, keep the whole card in frame, avoid glare, and make sure the text is readable. Do not use a screen photo, photocopy or screenshot.
                    </p>
                    <p className={styles.cardDesc}>
                        The name will be checked against your admin profile: <strong>{config?.profile_name || "name unavailable"}</strong>.
                    </p>
                    <AdminFaceCapture
                        label="Government ID photo"
                        allowUpload
                        disabled={submitting}
                        onCapture={(file) => {
                            setIdImage(file);
                            setQualityReason("");
                            setQualityHints([]);
                        }}
                    />
                    {qualityReason && step === "id" && (
                        <div role="status" aria-live="polite">
                            <p className={styles.cardDesc}>{qualityReason}</p>
                            {qualityHints.length > 0 && (
                                <ul className={styles.faceReview}>
                                    {qualityHints.map((hint) => <li key={hint}>{hint}</li>)}
                                </ul>
                            )}
                        </div>
                    )}
                </>
            )}
            {step === "selfie" && (
                <AdminFaceCapture
                    label="Live selfie"
                    disabled={submitting}
                    onCapture={(file) => {
                        setSelfieImage(file);
                        if (file) setStep("review");
                    }}
                />
            )}
            {step === "review" && (
                <ul className={styles.faceReview}>
                    {config?.require_id && <li>Government ID photo ready</li>}
                    <li>Live selfie ready</li>
                    <li>Your photos are sent only when you submit.</li>
                </ul>
            )}
            <div className="d-flex flex-wrap gap-2 mt-3">
                {step !== "consent" && (
                    <button type="button" className={styles.btnSecondary} onClick={() => {
                        setStep(step === "review" ? "selfie" : step === "selfie" && config?.require_id ? "id" : "consent");
                    }} disabled={submitting}>Back</button>
                )}
                {step === "review" ? (
                    <button type="button" className={styles.btnPrimary} onClick={submit} disabled={submitting}>
                        {submitting ? "Submitting..." : "Submit"}
                    </button>
                ) : (
                    <button type="button" className={styles.btnPrimary} onClick={advance} disabled={
                        (step === "consent" && !consent)
                        || (step === "id" && !idImage)
                        || (step === "selfie" && !selfieImage)
                        || submitting
                    }>Continue</button>
                )}
                <button type="button" className={styles.btnSecondary} onClick={onCancel} disabled={submitting}>Cancel</button>
            </div>
        </div>
    );
}
