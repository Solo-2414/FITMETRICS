import { useEffect, useRef, useState } from "react";
import styles from "./StepUpModal.module.css";

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png"]);

export default function AdminFaceCapture({
    label = "Live selfie",
    allowUpload = false,
    disabled = false,
    onCapture,
    onCameraState,
}) {
    const videoRef = useRef(null);
    const streamRef = useRef(null);
    const previewUrlRef = useRef(null);
    const cameraGeneration = useRef(0);
    const [cameraState, setCameraState] = useState("idle");
    const [previewUrl, setPreviewUrl] = useState("");
    const [captureError, setCaptureError] = useState("");

    useEffect(() => {
        const video = videoRef.current;
        return () => {
            cameraGeneration.current += 1;
            streamRef.current?.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
            if (video) video.srcObject = null;
            if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
            previewUrlRef.current = null;
        };
    }, []);

    const updateCameraState = (next) => {
        setCameraState(next);
        onCameraState?.(next);
    };

    const stopCamera = () => {
        cameraGeneration.current += 1;
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
    };

    const startCamera = async () => {
        if (cameraState === "loading" || cameraState === "ready" || disabled) return;
        if (!navigator.mediaDevices?.getUserMedia) {
            updateCameraState("unavailable");
            setCaptureError("Camera access needs HTTPS or localhost in a supported browser. You can choose a photo instead.");
            return;
        }

        const generation = cameraGeneration.current + 1;
        cameraGeneration.current = generation;
        setCaptureError("");
        updateCameraState("loading");
        try {
            let stream;
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    audio: false,
                    video: { facingMode: allowUpload ? "environment" : "user" },
                });
            } catch (error) {
                if (!allowUpload || error.name !== "OverconstrainedError") throw error;
                stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
            }
            if (cameraGeneration.current !== generation) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }

            streamRef.current = stream;
            const video = videoRef.current;
            if (!video) {
                stopCamera();
                updateCameraState("unavailable");
                return;
            }
            video.srcObject = stream;
            await video.play();
            if (cameraGeneration.current === generation) updateCameraState("ready");
            else stream.getTracks().forEach((track) => track.stop());
        } catch (error) {
            if (cameraGeneration.current !== generation) return;
            stopCamera();
            updateCameraState("unavailable");
            setCaptureError(error.name === "NotAllowedError"
                ? "Camera permission was denied. Allow access in your browser settings, or choose a photo instead."
                : "We couldn't start the camera. Check that it is connected and not being used by another app.");
        }
    };

    const setPreview = (file) => {
        stopCamera();
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = file ? URL.createObjectURL(file) : null;
        setPreviewUrl(previewUrlRef.current || "");
        setCaptureError("");
        updateCameraState(file ? "captured" : "idle");
        onCapture(file || null);
    };

    const capture = () => {
        const video = videoRef.current;
        if (!video?.videoWidth || !video.videoHeight) {
            setCaptureError("The camera is still starting. Please wait a moment.");
            return;
        }
        const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const context = canvas.getContext("2d");
        if (!context) {
            setCaptureError("The photo could not be prepared. Please try again.");
            return;
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const generation = cameraGeneration.current;
        canvas.toBlob((blob) => {
            if (cameraGeneration.current !== generation) return;
            if (!blob) {
                setCaptureError("The photo could not be prepared. Please try again.");
                return;
            }
            setPreview(new File([blob], "face-photo.jpg", { type: "image/jpeg" }));
        }, "image/jpeg", 0.9);
    };

    const selectFile = (event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        if (!ACCEPTED_TYPES.has(file.type) || file.size > MAX_FILE_BYTES) {
            setCaptureError("Choose a JPG or PNG photo under 8 MB.");
            return;
        }
        setPreview(file);
    };

    return (
        <div className={styles.capture}>
            <div className={styles.captureHeading}>
                <div>
                    <span className={styles.captureLabel}>{label}</span>
                    <p className={styles.captureHint}>
                        {allowUpload
                            ? "Keep the whole ID in frame, with clear text and minimal glare."
                            : "Center your face and use even lighting. Your camera starts only when you choose Open camera."}
                    </p>
                </div>
                <span className={`${styles.statePill} ${styles[`state${cameraState[0].toUpperCase()}${cameraState.slice(1)}`]}`} role="status" aria-live="polite">
                    <span className={styles.stateDot} aria-hidden="true" />
                    {cameraState === "idle" && "Camera off"}
                    {cameraState === "loading" && "Starting camera"}
                    {cameraState === "ready" && "Camera ready"}
                    {cameraState === "unavailable" && "Camera unavailable"}
                    {cameraState === "captured" && "Photo ready"}
                </span>
            </div>
            <div className={`${styles.cameraFrame} ${allowUpload ? styles.documentFrame : ""}`}>
                {previewUrl ? (
                    <img
                        className={`${styles.preview} ${allowUpload ? styles.idPreview : ""}`}
                        src={previewUrl}
                        alt={`${label} preview`}
                    />
                ) : (
                    <>
                        <video
                            ref={videoRef}
                            className={styles.video}
                            autoPlay
                            muted
                            playsInline
                            hidden={cameraState !== "ready"}
                            aria-label={`${label} camera preview`}
                        />
                        {cameraState === "ready" && !allowUpload && (
                            <span className={styles.faceGuide} aria-hidden="true" />
                        )}
                        {cameraState !== "ready" && (
                            <div className={styles.framePlaceholder} aria-live="polite">
                                <i className={`fa-solid ${cameraState === "unavailable" ? "fa-camera-rotate" : "fa-camera"}`} aria-hidden="true" />
                                <span>
                                    {cameraState === "idle" && "Camera is off"}
                                    {cameraState === "loading" && "Waiting for camera permission..."}
                                    {cameraState === "unavailable" && "Camera preview unavailable"}
                                </span>
                            </div>
                        )}
                    </>
                )}
            </div>
            {captureError && <p className={styles.captureError}>{captureError}</p>}
            <div className={styles.captureActions}>
                {cameraState === "idle" && !previewUrl && (
                    <button type="button" className={styles.primaryButton} onClick={startCamera} disabled={disabled}>Open camera</button>
                )}
                {cameraState === "loading" && (
                    <button type="button" className={styles.secondaryButton} onClick={() => {
                        stopCamera();
                        updateCameraState("idle");
                    }} disabled={disabled}>Cancel camera</button>
                )}
                {cameraState === "ready" && (
                    <>
                        <button type="button" className={styles.primaryButton} onClick={capture} disabled={disabled}>Capture photo</button>
                        <button type="button" className={styles.secondaryButton} onClick={() => {
                            stopCamera();
                            updateCameraState("idle");
                        }} disabled={disabled}>Close camera</button>
                    </>
                )}
                {cameraState === "unavailable" && !previewUrl && (
                    <button type="button" className={styles.secondaryButton} onClick={startCamera} disabled={disabled}>Try camera again</button>
                )}
                {previewUrl && (
                    <button type="button" className={styles.secondaryButton} onClick={() => setPreview(null)} disabled={disabled}>Retake photo</button>
                )}
                {allowUpload && (
                    <label className={`${styles.secondaryButton} ${disabled ? styles.disabled : ""}`}>
                        {previewUrl ? "Choose a different photo" : "Choose photo"}
                        <input className={styles.fileInput} type="file" accept="image/jpeg,image/png" onChange={selectFile} aria-label={`Choose ${label.toLowerCase()} photo`} disabled={disabled} />
                    </label>
                )}
            </div>
        </div>
    );
}
