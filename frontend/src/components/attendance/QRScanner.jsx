import { useEffect, useId, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { getFriendlyError } from "../../lib/api";
import styles from "./QRScanner.module.css";

const config = {
    fps: 10,
    qrbox: { width: 240, height: 240 },
    aspectRatio: 1,
};

const preferredCamera = (cameras) =>
    cameras.find((camera) => /(back|rear|environment)/i.test(camera.label)) ||
    cameras[cameras.length - 1];

const friendlyMessage = (error) =>
    error?.status || error instanceof TypeError
        ? getFriendlyError(error)
        : error?.message || getFriendlyError(error);

export default function QRScanner({ onScan }) {
    const elementId = `attendance-qr-reader-${useId().replace(/:/g, "")}`;
    const scannerRef = useRef(null);
    const onScanRef = useRef(onScan);
    const processingRef = useRef(false);
    const [cameras, setCameras] = useState([]);
    const [cameraId, setCameraId] = useState("");
    const [cameraError, setCameraError] = useState("");
    const [scanError, setScanError] = useState("");
    const [scanResult, setScanResult] = useState("");
    const [manualValue, setManualValue] = useState("");
    const [cameraRunning, setCameraRunning] = useState(false);

    useEffect(() => {
        onScanRef.current = onScan;
    }, [onScan]);

    useEffect(() => {
        let disposed = false;
        const scanner = new Html5Qrcode(elementId, { verbose: false });
        scannerRef.current = scanner;

        const startCamera = async (id) => {
            if (disposed || !id) return;
            setCameraError("");
            try {
                await scanner.start(
                    id,
                    config,
                    async (decodedText) => {
                        if (processingRef.current) return;
                        processingRef.current = true;
                        setScanError("");
                        try {
                            const result = await onScanRef.current(decodedText);
                            if (typeof result === "string") setScanResult(result);
                            if (scanner.isScanning) await scanner.stop();
                            if (!disposed) setCameraRunning(false);
                        } catch (error) {
                            window.setTimeout(() => {
                                processingRef.current = false;
                            }, 1200);
                            if (!disposed) setScanError(friendlyMessage(error));
                        }
                    },
                    () => {},
                );
                if (!disposed) setCameraRunning(true);
            } catch (error) {
                if (!disposed) {
                    setCameraRunning(false);
                    setCameraError(
                        error?.message?.toLowerCase().includes("permission")
                            ? "Camera access was denied. Allow camera access or enter the QR code below."
                            : "Camera scanning is unavailable. Enter the QR code below instead.",
                    );
                }
            }
        };

        const loadCameras = async () => {
            try {
                const available = await Html5Qrcode.getCameras();
                if (disposed) return;
                setCameras(available);
                if (!available.length) {
                    setCameraError("No camera was found. Enter the QR code below instead.");
                    return;
                }
                const initial = preferredCamera(available);
                setCameraId(initial.id);
                await startCamera(initial.id);
            } catch (error) {
                if (!disposed) {
                    setCameraError(
                        error?.name === "NotAllowedError"
                            ? "Camera access was denied. Allow camera access or enter the QR code below."
                            : "Camera scanning is unavailable. Enter the QR code below instead.",
                    );
                }
            }
        };

        loadCameras();
        return () => {
            disposed = true;
            processingRef.current = false;
            if (scanner.isScanning) {
                scanner.stop()
                    .then(() => scanner.clear())
                    .catch((error) => console.error("Could not stop the attendance QR camera.", error));
            } else {
                scanner.clear();
            }
            scannerRef.current = null;
        };
    }, [elementId]);

    const changeCamera = async (event) => {
        const nextId = event.target.value;
        const scanner = scannerRef.current;
        setCameraId(nextId);
        setScanResult("");
        setScanError("");
        processingRef.current = false;
        if (!scanner) return;
        try {
            if (scanner.isScanning) await scanner.stop();
            setCameraRunning(false);
            await scanner.start(nextId, config, async (decodedText) => {
                if (processingRef.current) return;
                processingRef.current = true;
                try {
                    const result = await onScanRef.current(decodedText);
                    if (typeof result === "string") setScanResult(result);
                    if (scanner.isScanning) await scanner.stop();
                    setCameraRunning(false);
                } catch (error) {
                    window.setTimeout(() => {
                        processingRef.current = false;
                    }, 1200);
                    setScanError(friendlyMessage(error));
                }
            }, () => {});
            setCameraRunning(true);
            setCameraError("");
        } catch (error) {
            setCameraRunning(false);
            setCameraError(friendlyMessage(error));
        }
    };

    const submitManualValue = async (event) => {
        event.preventDefault();
        if (!manualValue.trim() || processingRef.current) return;
        processingRef.current = true;
        setScanError("");
        setScanResult("");
        try {
            const result = await onScanRef.current(manualValue.trim());
            if (typeof result === "string") setScanResult(result);
            setManualValue("");
            const scanner = scannerRef.current;
            if (scanner?.isScanning) {
                await scanner.stop();
                setCameraRunning(false);
            }
        } catch (error) {
            setScanError(friendlyMessage(error));
        } finally {
            processingRef.current = false;
        }
    };

    const scanAgain = async () => {
        setScanResult("");
        setScanError("");
        processingRef.current = false;
        const scanner = scannerRef.current;
        if (!scanner || !cameraId || scanner.isScanning) return;
        try {
            await scanner.start(cameraId, config, async (decodedText) => {
                if (processingRef.current) return;
                processingRef.current = true;
                try {
                    const result = await onScanRef.current(decodedText);
                    if (typeof result === "string") setScanResult(result);
                    if (scanner.isScanning) await scanner.stop();
                    setCameraRunning(false);
                } catch (error) {
                    window.setTimeout(() => {
                        processingRef.current = false;
                    }, 1200);
                    setScanError(friendlyMessage(error));
                }
            }, () => {});
            setCameraRunning(true);
        } catch (error) {
            setCameraError(friendlyMessage(error));
        }
    };

    return (
        <div className={styles.scanner}>
            <div className={styles.cameraHeader}>
                <span>Scan a member pass or the gym check-in QR code.</span>
                {cameras.length > 1 && (
                    <select
                        className={styles.cameraSelect}
                        value={cameraId}
                        onChange={changeCamera}
                        aria-label="Select camera"
                    >
                        {cameras.map((camera, index) => (
                            <option value={camera.id} key={camera.id}>
                                {camera.label || `Camera ${index + 1}`}
                            </option>
                        ))}
                    </select>
                )}
            </div>
            <div className={styles.cameraFrame}>
                <div id={elementId} aria-label="QR camera preview" />
                {!cameraRunning && !scanResult && (
                    <p className={styles.cameraHint}>
                        {cameraError || "Starting camera..."}
                    </p>
                )}
            </div>
            {/* field-error: camera permission and scan feedback stay beside the scanner */}
            {cameraError && <p className={styles.cameraError} role="alert">{cameraError}</p>}
            {/* field-error: invalid QR feedback stays beside the scanner */}
            {scanError && <p className={styles.cameraError} role="alert">{scanError}</p>}
            {scanResult && (
                <div className={styles.scanResult}>
                    <span>{scanResult}</span>
                    <button type="button" onClick={scanAgain}>Scan another</button>
                </div>
            )}
            <form className={styles.manualForm} onSubmit={submitManualValue}>
                <label htmlFor={`${elementId}-manual`}>Camera unavailable? Enter a QR code or link</label>
                <div className={styles.manualRow}>
                    <input
                        id={`${elementId}-manual`}
                        type="text"
                        value={manualValue}
                        onChange={(event) => setManualValue(event.target.value)}
                        placeholder="Paste or type the QR value"
                        autoComplete="off"
                    />
                    <button type="submit" disabled={!manualValue.trim()}>Submit</button>
                </div>
            </form>
        </div>
    );
}
