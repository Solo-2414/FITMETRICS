import { useEffect } from "react";
import QRScanner from "../attendance/QRScanner";
import { notifyAttendanceChanged } from "../../lib/attendanceEvents";
import { readQrPayload } from "../../lib/qrCode";
import { api } from "../../lib/api";
import { useToast } from "../ui/toast/useToast";
import styles from "./MemberQRScannerModal.module.css";

export default function MemberQRScannerModal({ onClose }) {
    const toast = useToast();

    useEffect(() => {
        const handleEscape = (event) => {
            if (event.key === "Escape") onClose();
        };
        document.addEventListener("keydown", handleEscape);
        return () => document.removeEventListener("keydown", handleEscape);
    }, [onClose]);

    const handleScan = async (rawValue) => {
        const payload = readQrPayload(rawValue);
        if (!payload.value) throw new Error("Scan or enter the current gym check-in QR code.");

        const result = await api("/attendance/qr-checkin", {
            method: "POST",
            body: { token: payload.value },
        });
        toast.success("You are checked in.");
        notifyAttendanceChanged();
        return `Check-in recorded at ${new Intl.DateTimeFormat("en-PH", {
            timeZone: "Asia/Manila",
            hour: "numeric",
            minute: "2-digit",
        }).format(new Date(result.check_in_at))}.`;
    };

    return (
        <div className={styles.overlay} role="presentation" onClick={onClose}>
            <section
                className={styles.modal}
                role="dialog"
                aria-modal="true"
                aria-labelledby="member-qr-scanner-title"
                onClick={(event) => event.stopPropagation()}
            >
                <header className={styles.header}>
                    <div>
                        <h2 id="member-qr-scanner-title">Scan Check-In QR</h2>
                        <p>Scan the current QR code displayed at the front desk.</p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close QR scanner">
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </header>
                <div className={styles.body}>
                    <QRScanner onScan={handleScan} />
                </div>
                <footer className={styles.footer}>
                    <button type="button" onClick={onClose}>Close</button>
                </footer>
            </section>
        </div>
    );
}
