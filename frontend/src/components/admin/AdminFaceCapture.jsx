import { useCallback, useEffect, useRef, useState } from "react";
import { createBlinkLiveness, stepBlinkLiveness } from "../../lib/blinkLiveness";
import styles from "./StepUpModal.module.css";

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png"]);
const DETECTION_INTERVAL_MS = 33;
const NO_FRAME_TIMEOUT_MS = 5000;
const LOW_LIGHT_BRIGHTNESS_THRESHOLD = 48;
const DEBUG_LIVENESS = import.meta.env.DEV
    && new URLSearchParams(window.location.search).get("debugLiveness") === "1";
const FRONTEND_BASE_URL = import.meta.env.BASE_URL.endsWith("/")
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
const mediaPipeAssetUrl = (path) => `${FRONTEND_BASE_URL}mediapipe/${path}`;

async function createFaceLandmarker() {
    let FaceLandmarker;
    let FilesetResolver;
    try {
        ({ FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision"));
    } catch (error) {
        throw Object.assign(new Error("MediaPipe module could not be loaded."), {
            name: "FaceLandmarkerStartupError",
            stage: "module_import",
            cause: error,
        });
    }

    let vision;
    try {
        vision = await FilesetResolver.forVisionTasks(mediaPipeAssetUrl("wasm"));
    } catch (error) {
        throw Object.assign(new Error("MediaPipe WASM runtime could not be loaded."), {
            name: "FaceLandmarkerStartupError",
            stage: "wasm_runtime",
            cause: error,
        });
    }

    const options = {
        baseOptions: {
            modelAssetPath: mediaPipeAssetUrl("face_landmarker.task"),
            delegate: "GPU",
        },
        runningMode: "VIDEO",
        numFaces: 2,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
    };
    try {
        return await FaceLandmarker.createFromOptions(vision, options);
    } catch {
        try {
            return await FaceLandmarker.createFromOptions(vision, {
                ...options,
                baseOptions: { ...options.baseOptions, delegate: "CPU" },
            });
        } catch (error) {
            throw Object.assign(new Error("MediaPipe face model could not be initialized."), {
                name: "FaceLandmarkerStartupError",
                stage: "model_initialization",
                cause: error,
            });
        }
    }
}

const safeBrowserErrorDetails = (error) => {
    const safeText = (value) => typeof value === "string"
        ? value.replace(/https?:\/\/\S+/gi, "[url]").replace(/\s+/g, " ").slice(0, 200)
        : "Unknown browser error";
    const safeName = (value) => typeof value === "string" && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(value)
        ? value
        : "Error";
    return {
        name: safeName(error?.name),
        message: safeText(error?.message),
        ...(error?.cause ? {
            causeName: safeName(error.cause.name),
            causeMessage: safeText(error.cause.message),
        } : {}),
    };
};

function measureFrameBrightness(video, canvas, context) {
    if (!video.videoWidth || !video.videoHeight) return null;
    canvas.width = 24;
    canvas.height = 18;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let brightnessTotal = 0;
    for (let index = 0; index < pixels.length; index += 4) {
        brightnessTotal += (0.2126 * pixels[index]) + (0.7152 * pixels[index + 1]) + (0.0722 * pixels[index + 2]);
    }
    return brightnessTotal / (pixels.length / 4);
}

function frameFromResult(result, now, brightnessOk) {
    const faces = result.faceLandmarks || [];
    const faceCount = faces.length;
    const landmarks = faces[0] || [];
    const xValues = landmarks.map((point) => point.x);
    const yValues = landmarks.map((point) => point.y);
    const width = xValues.length ? Math.max(...xValues) - Math.min(...xValues) : 0;
    const height = yValues.length ? Math.max(...yValues) - Math.min(...yValues) : 0;
    const centerX = xValues.length ? (Math.min(...xValues) + Math.max(...xValues)) / 2 : 0;
    const centerY = yValues.length ? (Math.min(...yValues) + Math.max(...yValues)) / 2 : 0;
    const blendshapes = result.faceBlendshapes?.[0]?.categories || [];
    const blinkScore = (name) => blendshapes.find((category) => category.categoryName === name)?.score ?? null;
    const matrix = result.facialTransformationMatrixes?.[0]?.data;
    const hasPose = matrix && matrix.length >= 16;
    const yaw = hasPose
        ? Math.atan2(-matrix[8], Math.hypot(matrix[9], matrix[10])) * (180 / Math.PI)
        : null;
    const pitch = hasPose
        ? Math.atan2(matrix[9], matrix[10]) * (180 / Math.PI)
        : null;

    return {
        facePresent: faceCount > 0,
        faceCount,
        leftBlink: blinkScore("eyeBlinkLeft"),
        rightBlink: blinkScore("eyeBlinkRight"),
        yaw,
        pitch,
        centered: faceCount === 1 && centerX >= 0.3 && centerX <= 0.7 && centerY >= 0.18 && centerY <= 0.82,
        faceSizeOk: faceCount === 1 && width >= 0.12 && width <= 0.75 && height >= 0.18 && height <= 0.9,
        ...(typeof brightnessOk === "boolean" ? { brightnessOk } : {}),
        now,
    };
}

export default function AdminFaceCapture({
    label = "Live selfie",
    allowUpload = false,
    disabled = false,
    autoSubmitOnLivenessComplete = false,
    onCapture,
    onLivenessComplete,
    onCameraState,
}) {
    const videoRef = useRef(null);
    const streamRef = useRef(null);
    const previewUrlRef = useRef(null);
    const cameraGeneration = useRef(0);
    const animationFrameRef = useRef(null);
    const restartChallengeRef = useRef(null);
    const captureRef = useRef(null);
    const timeoutCountRef = useRef(0);
    const livenessCaptureSentRef = useRef(false);
    const callbacksRef = useRef({ onCapture, onCameraState, onLivenessComplete, autoSubmitOnLivenessComplete });
    const [cameraState, setCameraState] = useState("idle");
    const [previewUrl, setPreviewUrl] = useState("");
    const [captureError, setCaptureError] = useState("");
    const [challenge, setChallenge] = useState(null);
    const [timeoutCount, setTimeoutCount] = useState(0);
    const [manualFallback, setManualFallback] = useState(false);
    const [fallbackMessage, setFallbackMessage] = useState("");
    const [dragActive, setDragActive] = useState(false);

    useEffect(() => {
        callbacksRef.current = { onCapture, onCameraState, onLivenessComplete, autoSubmitOnLivenessComplete };
    }, [onCapture, onCameraState, onLivenessComplete, autoSubmitOnLivenessComplete]);

    useEffect(() => {
        const video = videoRef.current;
        return () => {
            cameraGeneration.current += 1;
            if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
            streamRef.current?.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
            if (video) video.srcObject = null;
            if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
            previewUrlRef.current = null;
        };
    }, []);

    const updateCameraState = useCallback((next) => {
        setCameraState(next);
        callbacksRef.current.onCameraState?.(next);
    }, []);

    const stopCamera = useCallback(() => {
        cameraGeneration.current += 1;
        if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
    }, []);

    const startCamera = async () => {
        if (cameraState === "loading" || cameraState === "ready" || disabled) return;
        if (!navigator.mediaDevices?.getUserMedia) {
            updateCameraState("unavailable");
            setCaptureError(allowUpload
                ? "Camera access needs HTTPS or localhost in a supported browser. You can choose a photo instead."
                : "Camera access needs HTTPS or localhost in a supported browser.");
            return;
        }

        const generation = cameraGeneration.current + 1;
        cameraGeneration.current = generation;
        setCaptureError("");
        setChallenge(null);
        setManualFallback(false);
        setFallbackMessage("");
        timeoutCountRef.current = 0;
        livenessCaptureSentRef.current = false;
        setTimeoutCount(0);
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
                ? allowUpload
                    ? "Camera permission was denied. Allow access in your browser settings, or choose a photo instead."
                    : "Camera permission was denied. Allow access in your browser settings, or use the existing email fallback if offered."
                : "We couldn't start the camera. Check that it is connected and not being used by another app.");
        }
    };

    const setPreview = useCallback((file) => {
        stopCamera();
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = file ? URL.createObjectURL(file) : null;
        setPreviewUrl(previewUrlRef.current || "");
        setCaptureError("");
        updateCameraState(file ? "captured" : "idle");
        callbacksRef.current.onCapture?.(file || null);
    }, [stopCamera, updateCameraState]);

    const capture = useCallback((fromLiveness = false) => {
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
            const file = new File([blob], "face-photo.jpg", { type: "image/jpeg" });
            setPreview(file);
            if (fromLiveness && callbacksRef.current.autoSubmitOnLivenessComplete && !livenessCaptureSentRef.current) {
                livenessCaptureSentRef.current = true;
                callbacksRef.current.onLivenessComplete?.(file);
            }
        }, "image/jpeg", 0.9);
    }, [setPreview]);
    useEffect(() => {
        captureRef.current = capture;
    }, [capture]);

    useEffect(() => {
        if (allowUpload || cameraState !== "ready") return undefined;
        let active = true;
        let landmarker = null;
        let lastProcessedAt = 0;
        let lastVideoFrameTime = -1;
        let lastTimestampMs = 0;
        let lastDebugBlinkState = null;
        let lastDebugBlinkCount = -1;
        let gotVideoFrame = false;
        const cameraReadyAt = Date.now();
        const brightnessCanvas = document.createElement("canvas");
        const brightnessContext = brightnessCanvas.getContext("2d", { willReadFrequently: true });
        let currentChallenge = createBlinkLiveness();

        const closeLandmarker = () => {
            if (!landmarker) return;
            landmarker.close();
            landmarker = null;
        };

        const stopDetection = () => {
            if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = null;
        };

        const switchToManualFallback = (message) => {
            if (!active) return;
            setManualFallback(true);
            setFallbackMessage(message);
            stopDetection();
            closeLandmarker();
        };

        const processFrame = (timestamp) => {
            if (!active) return;
            animationFrameRef.current = requestAnimationFrame(processFrame);
            if (timestamp - lastProcessedAt < DETECTION_INTERVAL_MS) return;
            const video = videoRef.current;
            if (!video || video.readyState < 2 || video.currentTime === lastVideoFrameTime) {
                if (!gotVideoFrame && Date.now() - cameraReadyAt >= NO_FRAME_TIMEOUT_MS) {
                    switchToManualFallback("The camera is not sending frames to the browser check. If the preview is visible, you can capture manually; the server will still check the photo.");
                }
                return;
            }

            gotVideoFrame = true;
            lastVideoFrameTime = video.currentTime;
            lastProcessedAt = timestamp;
            try {
                const nowMs = Math.max(performance.now(), lastTimestampMs + 1);
                lastTimestampMs = nowMs;
                const result = landmarker.detectForVideo(video, nowMs);
                const brightness = brightnessContext ? measureFrameBrightness(video, brightnessCanvas, brightnessContext) : null;
                const brightnessOk = brightness === null ? undefined : brightness >= LOW_LIGHT_BRIGHTNESS_THRESHOLD;
                currentChallenge = stepBlinkLiveness(currentChallenge, frameFromResult(result, Date.now(), brightnessOk));
                setChallenge(currentChallenge);
                const inBlinkChallenge = currentChallenge.actions[currentChallenge.actionIndex] === "blink_3"
                    || currentChallenge.completedActions.includes("blink_3");
                if (DEBUG_LIVENESS && inBlinkChallenge
                    && (currentChallenge.blinkState !== lastDebugBlinkState
                        || currentChallenge.blinkCount !== lastDebugBlinkCount)) {
                    const blendshapes = result.faceBlendshapes?.[0]?.categories || [];
                    const score = (name) => blendshapes.find((category) => category.categoryName === name)?.score ?? null;
                    console.debug("[admin-face] blink", {
                        eyeBlinkLeft: score("eyeBlinkLeft"),
                        eyeBlinkRight: score("eyeBlinkRight"),
                        combined: Math.max(score("eyeBlinkLeft") ?? 0, score("eyeBlinkRight") ?? 0),
                        state: currentChallenge.blinkState,
                        count: currentChallenge.blinkCount,
                    });
                    lastDebugBlinkState = currentChallenge.blinkState;
                    lastDebugBlinkCount = currentChallenge.blinkCount;
                }
                if (currentChallenge.status === "timeout") {
                    stopDetection();
                    const nextTimeoutCount = timeoutCountRef.current + 1;
                    timeoutCountRef.current = nextTimeoutCount;
                    setTimeoutCount(nextTimeoutCount);
                    if (nextTimeoutCount >= 2) {
                        switchToManualFallback("The movement check timed out twice. You can capture manually; the server will still check the photo.");
                    }
                    return;
                }
                if (currentChallenge.status === "capture_ready") {
                    stopDetection();
                    captureRef.current?.(true);
                }
            } catch (error) {
                console.warn("[admin-face] browser movement check stopped unexpectedly", safeBrowserErrorDetails(error));
                switchToManualFallback("The browser movement check stopped unexpectedly. You can capture manually; the server will still check the photo.");
            }
        };

        const startChallenge = () => {
            if (!active || !landmarker) return;
            livenessCaptureSentRef.current = false;
            currentChallenge = createBlinkLiveness();
            setChallenge(currentChallenge);
            lastProcessedAt = 0;
            lastVideoFrameTime = -1;
            lastTimestampMs = 0;
            lastDebugBlinkState = null;
            lastDebugBlinkCount = -1;
            animationFrameRef.current = requestAnimationFrame(processFrame);
        };
        restartChallengeRef.current = startChallenge;

        const initialize = async () => {
            try {
                landmarker = await createFaceLandmarker();
                if (!active) {
                    closeLandmarker();
                    return;
                }
                startChallenge();
            } catch (error) {
                console.warn("[admin-face] browser movement check could not start", {
                    stage: error?.stage || "unknown",
                    ...safeBrowserErrorDetails(error),
                });
                switchToManualFallback("The browser movement check could not start. You can capture manually; the server will still check the photo.");
            }
        };
        void initialize();

        return () => {
            active = false;
            restartChallengeRef.current = null;
            stopDetection();
            closeLandmarker();
        };
    }, [allowUpload, cameraState]);

    const selectFile = (file) => {
        if (!file) return;
        if (!ACCEPTED_TYPES.has(file.type) || file.size > MAX_FILE_BYTES) {
            setCaptureError("Choose a JPG or PNG photo under 8 MB.");
            return;
        }
        setPreview(file);
    };

    const handleFileInput = (event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        selectFile(file);
    };

    const handleDragOver = (event) => {
        if (!allowUpload || disabled) return;
        event.preventDefault();
        setDragActive(true);
    };

    const handleDragLeave = (event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        setDragActive(false);
    };

    const handleDrop = (event) => {
        if (!allowUpload || disabled) return;
        event.preventDefault();
        setDragActive(false);
        selectFile(event.dataTransfer.files?.[0]);
    };

    const challengeMessage = manualFallback
        ? fallbackMessage
        : challenge?.status === "timeout" && timeoutCount < 2
            ? "The movement check timed out. Try the randomized challenge again."
            : challenge?.instruction || "Starting the browser movement check...";
    const blinkChallengePending = challenge?.actions?.[challenge.actionIndex] === "blink_3";
    const blinkChallengeComplete = challenge?.completedActions?.includes("blink_3");
    const blinkProgress = blinkChallengePending
        ? `${challenge.blinkCount}/3`
        : blinkChallengeComplete
            ? "3/3"
            : `${challenge?.completedActions?.length || 0}/3`;
    const progressLabel = blinkChallengePending || blinkChallengeComplete
        ? `Blink ${challenge?.blinkCount ?? 3} of 3`
        : `${challenge?.completedActions?.length || 0} of 3 challenge steps complete`;

    return (
        <div className={styles.capture}>
            <div className={styles.captureHeading}>
                <div>
                    <span className={styles.captureLabel}>{label}</span>
                    <p className={styles.captureHint}>
                        {allowUpload
                            ? "Keep the whole ID in frame, with clear text and minimal glare."
                            : "Follow the randomized head turns and blink. Video stays in your browser. This helps against printed photos and simple replays, but cannot stop direct API calls; server-side checks still apply."}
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
            <div
                className={`${styles.cameraFrame} ${allowUpload ? styles.documentFrame : ""} ${styles.responsiveFaceFrame} ${dragActive ? styles.dropActive : ""}`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
            >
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
                            <>
                                <span className={styles.faceGuide} aria-hidden="true" />
                                <div className={styles.livenessOverlay}>
                                    <span className={styles.livenessStatus} role="status" aria-live="polite">
                                        {challengeMessage}
                                    </span>
                                    <span
                                        className={`${styles.livenessProgress} ${challenge?.status === "capture_ready" ? styles.livenessComplete : ""}`}
                                        aria-label={progressLabel}
                                    >
                                        {challenge?.status === "capture_ready"
                                            ? <i className="fa-solid fa-check" aria-hidden="true" />
                                            : blinkProgress}
                                    </span>
                                </div>
                            </>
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
            {allowUpload && <p className={styles.uploadHint}>You can also drag and drop a JPG or PNG photo here.</p>}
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
                        {(allowUpload || manualFallback) && (
                            <button type="button" className={styles.primaryButton} onClick={() => captureRef.current?.()} disabled={disabled}>
                                Capture photo
                            </button>
                        )}
                        {!allowUpload && challenge?.status === "timeout" && timeoutCount < 2 && (
                            <button
                                type="button"
                                className={styles.secondaryButton}
                                onClick={() => restartChallengeRef.current?.()}
                                disabled={disabled}
                            >
                                Try movement check again
                            </button>
                        )}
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
                        <input className={styles.fileInput} type="file" accept="image/jpeg,image/png" onChange={handleFileInput} aria-label={`Choose ${label.toLowerCase()} photo`} disabled={disabled} />
                    </label>
                )}
            </div>
        </div>
    );
}
