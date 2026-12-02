import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { attendanceMethodLabel } from "../../lib/attendanceMethod";
import { formatDurationMinutes } from "../../lib/formatters";
import { toastError, useToast } from "../../components/ui/toast/useToast";
import { useConfirm } from "../../components/ui/toast/useConfirm";
import InlineError from "../../components/ui/InlineError";
import ClerkModal from "../../components/clerk/ClerkModal";
import styles from "./ClerkAttendance.module.css";
import QRCode from "qrcode";
import { SkeletonAttendance } from "../../components/ui/Skeleton";
import { notifyAttendanceChanged, subscribeAttendanceChanged } from "../../lib/attendanceEvents";
import { dateValue } from "../../lib/dates";
import { serverNowMs } from "../../lib/serverTime";

const today = () => dateValue();
const time = (value) =>
    value
        ? new Intl.DateTimeFormat("en-PH", {
              timeZone: "Asia/Manila",
              hour: "numeric",
              minute: "2-digit",
          }).format(new Date(value))
        : "-";
const dateTime = (value) =>
    value
        ? new Intl.DateTimeFormat("en-PH", {
              timeZone: "Asia/Manila",
              dateStyle: "medium",
              timeStyle: "short",
          }).format(new Date(value))
        : "Never";
const qrStatusLabel = { active: "Active", expired: "Expired", revoked: "Revoked" };
const getQrStatus = (code, timestamp) => (
    code.status === "active" && code.expires_at && new Date(code.expires_at).getTime() <= timestamp
        ? "expired"
        : String(code.status || "").toLowerCase()
);

export default function ClerkAttendance() {
    const toast = useToast();
    const confirm = useConfirm();
    const inputRef = useRef(null);
    const [date, setDate] = useState(today());
    const [search, setSearch] = useState("");
    const [matches, setMatches] = useState([]);
    const [selected, setSelected] = useState(null);
    const [live, setLive] = useState({ people: [], activeMembers: null, capacity: null, onFloorCount: null });
    const [stats, setStats] = useState(null);
    const [log, setLog] = useState({ rows: [], total: 0 });
    const [qrCodes, setQrCodes] = useState([]);
    const [qrCodesLoading, setQrCodesLoading] = useState(true);
    const [phoneCheckinReady, setPhoneCheckinReady] = useState(null);
    const [qr, setQr] = useState(null);
    const [savedQrView, setSavedQrView] = useState(null);
    const [validFor, setValidFor] = useState("day");
    const [qrLabel, setQrLabel] = useState("Front door");
    const [logSearch, setLogSearch] = useState("");
    const [savedQrSearch, setSavedQrSearch] = useState("");
    const [savedQrStatus, setSavedQrStatus] = useState("all");
    const [savedQrExpiry, setSavedQrExpiry] = useState("all");
    const [savedQrPage, setSavedQrPage] = useState(1);
    const [currentTime, setCurrentTime] = useState(0);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);

    const load = useCallback(
        async () => {
            try {
                const [floor, dayStats, dayLog, codes] = await Promise.all([
                    api("/clerk/attendance/live"),
                    api(`/clerk/attendance/stats?date=${date}`),
                    api(`/clerk/attendance/log?date=${date}&limit=50`),
                    api("/clerk/attendance/qr-codes"),
                ]);
                setLive(floor);
                setStats(dayStats);
                setLog(dayLog);
                setQrCodes(codes.codes || []);
                setPhoneCheckinReady(codes.phone_checkin_ready);
                setError("");
            } catch (requestError) {
                setError(requestError.message);
            } finally {
                setLoading(false);
                setQrCodesLoading(false);
            }
        },
        [date],
    );

    useEffect(() => {
        const initialLoad = window.setTimeout(load, 0);
        const interval = window.setInterval(() => {
            if (document.visibilityState === "visible") load();
        }, 10000);
        const unsubscribe = subscribeAttendanceChanged(load);
        return () => {
            window.clearTimeout(initialLoad);
            window.clearInterval(interval);
            unsubscribe();
        };
    }, [load]);
    useEffect(() => {
        const timeout = window.setTimeout(() => setCurrentTime(serverNowMs()), 0);
        const interval = window.setInterval(() => setCurrentTime(serverNowMs()), 60000);
        return () => {
            window.clearTimeout(timeout);
            window.clearInterval(interval);
        };
    }, []);
    useEffect(() => {
        if (selected || search.trim().length < 2) {
            return undefined;
        }
        let cancelled = false;
        const timer = window.setTimeout(
            () =>
                api(`/clerk/members/lookup?q=${encodeURIComponent(search)}`)
                    .then((result) => { if (!cancelled) setMatches(result); })
                    .catch((requestError) => {
                        if (!cancelled) toast.error(toastError(requestError));
                    }),
            250,
        );
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [search, selected, toast]);

    const checkIn = async () => {
        if (!selected) return;
        setBusy(true);
        try {
            await api("/clerk/attendance", {
                method: "POST",
                body: { member_id: selected.id, method: "manual" },
            });
            notifyAttendanceChanged();
            toast.success(`${selected.full_name} checked in.`);
            setSearch("");
            setMatches([]);
            setSelected(null);
            await load();
            inputRef.current?.focus();
        } catch (requestError) {
            toast.error(toastError(requestError));
        } finally {
            setBusy(false);
        }
    };
    const checkout = async (id) => {
        try {
            await api(`/clerk/attendance/${id}/check-out`, { method: "POST" });
            notifyAttendanceChanged();
            toast.success("Member checked out.");
            await load();
        } catch (requestError) {
            setError(requestError.message);
        }
    };
    const checkoutAll = async () => {
        if (
            !(await confirm({
                title: "Check out everyone?",
                message: "Close every open attendance record now.",
                danger: true,
            }))
        )
            return;
        try {
            const result = await api("/clerk/attendance/check-out-all", {
                method: "POST",
            });
            notifyAttendanceChanged();
            toast.success(
                `${result.count} attendance record${result.count === 1 ? "" : "s"} closed.`,
            );
            await load();
        } catch (requestError) {
            setError(requestError.message);
        }
    };
    const generateQr = async () => {
        setBusy(true);
        try {
            const result = await api("/clerk/attendance/qr-codes", {
                method: "POST",
                body: { label: qrLabel.trim() || "Front door", valid_for: validFor },
            });
            setQr({
                ...result,
                image: await QRCode.toDataURL(result.url, {
                    width: 1024,
                    margin: 4,
                }),
            });
            toast.success("QR code generated and saved.");
            await load();
        } catch (requestError) {
            toast.error(toastError(requestError));
        } finally {
            setBusy(false);
        }
    };
    const download = (href, filename) => {
        const link = document.createElement("a");
        link.href = href;
        link.download = filename;
        link.click();
    };
    const downloadPoster = async () => {
        if (!qr) return;
        const canvas = document.createElement("canvas");
        canvas.width = 1080;
        canvas.height = 1350;
        const context = canvas.getContext("2d");
        context.fillStyle = "#071522";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = "#f8fafc";
        context.textAlign = "center";
        context.font = "bold 52px sans-serif";
        context.fillText("Scan to check in", 540, 130);
        const image = new Image();
        image.src = qr.image;
        await new Promise((resolve) => {
            image.onload = resolve;
        });
        context.fillStyle = "#fff";
        context.fillRect(90, 190, 900, 900);
        context.drawImage(image, 120, 220, 840, 840);
        context.font = "bold 30px sans-serif";
        context.fillStyle = "#38bdf8";
        ["1  Scan", "2  Enter your mobile number", "3  Tap Check in"].forEach(
            (line, index) => context.fillText(line, 540, 1170 + index * 48),
        );
        download(
            canvas.toDataURL("image/png"),
            "fitmetrics-checkin-front-door-poster.png",
        );
    };
    const showSavedQr = async (code) => {
        if (!code.url) {
            setSavedQrView({ code, image: null });
            return;
        }
        try {
            setSavedQrView({
                code,
                image: await QRCode.toDataURL(code.url, { width: 1024, margin: 4 }),
            });
        } catch (requestError) {
            toast.error(toastError(requestError));
        }
    };
    const downloadSavedQr = async (code) => {
        try {
            const image = await QRCode.toDataURL(code.url, { width: 1024, margin: 4 });
            const filename = `${String(code.label || "checkin-qr").trim().replace(/[^a-z0-9_-]+/gi, "-").toLowerCase() || "checkin-qr"}.png`;
            download(image, filename);
        } catch (requestError) {
            toast.error(toastError(requestError));
        }
    };
    const printSavedQr = async (code) => {
        try {
            const image = await QRCode.toDataURL(code.url, { width: 1024, margin: 4 });
            const printWindow = window.open("", "_blank");
            if (!printWindow) throw new Error("Allow pop-ups to print this QR code.");
            printWindow.opener = null;
            const heading = printWindow.document.createElement("h1");
            heading.textContent = code.label;
            const qrImage = printWindow.document.createElement("img");
            qrImage.alt = `${code.label} QR code`;
            const style = printWindow.document.createElement("style");
            style.textContent = "body{font-family:Arial,sans-serif;text-align:center;padding:32px}img{width:min(80vw,480px)}";
            printWindow.document.head.replaceChildren(style);
            printWindow.document.body.replaceChildren(heading, qrImage);
            qrImage.onload = () => {
                printWindow.focus();
                printWindow.print();
            };
            qrImage.src = image;
        } catch (requestError) {
            toast.error(toastError(requestError));
        }
    };
    const copySavedQrLink = async (code) => {
        try {
            await navigator.clipboard.writeText(code.url);
            toast.success("QR check-in link copied.");
        } catch (requestError) {
            toast.error(toastError(requestError));
        }
    };
    const revokeSavedQr = async (code) => {
        if (!(await confirm({
            title: "Revoke saved QR code?",
            message: `Revoke "${code.label}"? Anyone with this code will no longer be able to check in.`,
            danger: true,
        }))) return;
        try {
            await api(`/clerk/attendance/qr-codes/${code.id}/revoke`, { method: "POST" });
            toast.success("QR code revoked.");
            await load();
        } catch (requestError) {
            toast.error(toastError(requestError));
        }
    };
    const filteredLogRows = log.rows.filter(
        (row) =>
            !logSearch.trim() ||
            `${row.member_name} ${attendanceMethodLabel(row.method).label}`
                .toLowerCase()
                .includes(logSearch.trim().toLowerCase()),
    );
    const now = currentTime;
    const filteredQrCodes = qrCodes.filter((code) => {
        const status = getQrStatus(code, now);
        const query = savedQrSearch.trim().toLowerCase();
        if (query && !`${code.label || ""} ${code.id || ""} ${status}`.toLowerCase().includes(query)) return false;
        if (savedQrStatus !== "all" && status !== savedQrStatus) return false;
        if (savedQrExpiry === "never" && code.expires_at) return false;
        if (savedQrExpiry === "expired" && (!code.expires_at || new Date(code.expires_at).getTime() > now)) return false;
        if (savedQrExpiry === "7d") {
            const expiresAt = code.expires_at ? new Date(code.expires_at).getTime() : null;
            if (!expiresAt || expiresAt <= now || expiresAt > now + 7 * 86400000) return false;
        }
        return true;
    });
    const savedQrPageSize = 6;
    const savedQrPageCount = Math.max(1, Math.ceil(filteredQrCodes.length / savedQrPageSize));
    const visibleSavedQrPage = Math.min(savedQrPage, savedQrPageCount);
    const visibleQrCodes = filteredQrCodes.slice((visibleSavedQrPage - 1) * savedQrPageSize, visibleSavedQrPage * savedQrPageSize);

    return (
        <>
            {error && <InlineError error={error} onRetry={() => load()} />}
            {loading ? <>
                <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3">
                    <div><h1 className={styles.pageTitle}>Attendance</h1><p className={styles.pageDesc}>Fast check-in, live floor, QR station and today&apos;s log</p></div>
                    <input type="date" className={styles.dateFilterControl} value={date} disabled />
                </div>
                <SkeletonAttendance />
            </> : (
            <>
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3">
                <div>
                    <h1 className={styles.pageTitle}>Attendance</h1>
                    <p className={styles.pageDesc}>
                        Fast check-in, live floor, QR station and today&apos;s
                        log
                    </p>
                </div>
                <input
                    type="date"
                    className={styles.dateFilterControl}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    style={{ maxWidth: 170 }}
                />
            </div>
            <div className="row g-3 mb-4">
                {[
                    [
                        "On floor now",
                        `${live.people.length}/${live.capacity ?? "..."}`,
                        "fa-users",
                    ],
                    ["Check-ins today", stats?.check_ins || 0, "fa-chart-line"],
                    ["QR check-ins", stats?.qr_check_ins || 0, "fa-qrcode"],
                    ["Flagged", stats?.flagged_count || 0, "fa-flag"],
                ].map(([label, value, icon]) => (
                    <div className="col-6 col-xl-3" key={label}>
                        <div className={styles.kpiCard}>
                            <div className={styles.kpiHeader}>
                                {label}
                                <i className={`fa-solid ${icon}`}></i>
                            </div>
                            <div className={styles.kpiValue}>{value}</div>
                        </div>
                    </div>
                ))}
            </div>
            <div className="row g-4 mb-4 align-items-stretch">
                <div className="col-12 col-xl-5 d-flex">
                    <div
                        className={`${styles.actionCard} ${styles.qrStationCard} ${styles.attendancePairedCard}`}
                    >
                        <div className="d-flex justify-content-between align-items-start mb-3">
                            <div>
                                <div className={styles.recommendedLabel}>
                                    <span className={styles.dotGreen}></span>{" "}
                                    Recommended
                                </div>
                                <h3 className={styles.cardTitle}>QR station</h3>
                                <p className={styles.cardDesc}>
                                    Use a fresh QR for today&apos;s phone
                                    check-ins.
                                </p>
                            </div>
                            <i className="fa-solid fa-qrcode text-info fs-3"></i>
                        </div>
                        <label className={styles.formLabel} htmlFor="qr-label">
                            QR label
                        </label>
                        <input
                            id="qr-label"
                            className={`${styles.qrDurationSelect} w-100 mb-2`}
                            value={qrLabel}
                            maxLength={80}
                            onChange={(event) => setQrLabel(event.target.value)}
                        />
                        <div className="d-flex gap-2">
                            <select
                                className={styles.qrDurationSelect}
                                value={validFor}
                                onChange={(event) =>
                                    setValidFor(event.target.value)
                                }
                            >
                                <option value="day">Today</option>
                                <option value="until_revoked">
                                    Until revoked
                                </option>
                                <option value="7d">7 days</option>
                                <option value="30d">30 days</option>
                            </select>
                            <button
                                className={styles.btnPrimaryFull}
                                onClick={generateQr}
                                disabled={busy || phoneCheckinReady !== true}
                            >
                                Generate
                            </button>
                        </div>
                        {phoneCheckinReady === false && (
                            <p className={styles.qrWarning}>
                                Phone check-in isn&apos;t set up yet. Ask the admin to finish setup.
                            </p>
                        )}
                        <p className={styles.qrWarning}>
                            Printed QR codes can be photographed and shared.
                            Trusted-device verification protects against that.
                        </p>
                        <div className="mt-4">
                            <h3 className={styles.cardTitle}>Fast check-in</h3>
                            <p className={styles.cardDesc}>
                                Search by name, mobile, member code or email.
                            </p>
                            <div className={styles.inputGroup}>
                                <input
                                    ref={inputRef}
                                    className={styles.formInputGroup}
                                    placeholder="Search member..."
                                    aria-label="Search member for check-in"
                                    value={search}
                                    onChange={(event) => {
                                        setSearch(event.target.value);
                                        setSelected(null);
                                        setMatches([]);
                                    }}
                                />
                                <i className="fa-solid fa-magnifying-glass"></i>
                            </div>
                            {matches.length > 0 && search.trim().length >= 2 && !selected && (
                                <div className={styles.memberSearchResults}>
                                    {matches.map((member) => (
                                        <button
                                            type="button"
                                            className={styles.memberSearchResult}
                                            key={member.id}
                                            onClick={() => {
                                                setSelected(member);
                                                setSearch(member.full_name);
                                                setMatches([]);
                                            }}
                                        >
                                            <strong>{member.full_name}</strong>
                                            <small>
                                                {member.member_code || "No code"} · {member.status}
                                            </small>
                                        </button>
                                    ))}
                                </div>
                            )}
                            {selected && (
                                <div className="mt-3 p-3 border border-secondary rounded">
                                    <h4 className="text-white">{selected.full_name}</h4>
                                    <p className="text-secondary mb-2">
                                        {selected.plan_name || "No current plan"} · {selected.valid_until || "No expiry"}
                                    </p>
                                    {!selected.checkin_eligible ? (
                                        <p className="text-warning mb-0">
                                            {selected.checkin_reason || "This member cannot check in."}
                                        </p>
                                    ) : (
                                        <button
                                            type="button"
                                            disabled={busy || !selected.checkin_eligible}
                                            title={!selected.checkin_eligible ? selected.checkin_reason : undefined}
                                            className={styles.btnPrimaryFull}
                                            onClick={checkIn}
                                        >
                                            <i className="fa-regular fa-circle-check"></i>{" "}
                                            Check in
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                        {qr && (
                            <div className="mt-3 text-center">
                                <img
                                    src={qr.image}
                                    alt="Phone check-in QR code"
                                    className={styles.qrPreview}
                                />
                                <div className="d-flex gap-2 mt-2">
                                    <button
                                        className={styles.btnOutlineAction}
                                        onClick={() =>
                                            download(
                                                qr.image,
                                                "fitmetrics-checkin-front-door.png",
                                            )
                                        }
                                    >
                                        PNG
                                    </button>
                                    <button
                                        className={styles.btnOutlineAction}
                                        onClick={downloadPoster}
                                    >
                                        Poster
                                    </button>
                                    <button
                                        className={styles.btnOutlineAction}
                                        onClick={() =>
                                            navigator.clipboard.writeText(
                                                qr.url,
                                            )
                                        }
                                    >
                                        Copy link
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                <div className="col-12 col-xl-7 d-flex">
                    <div className={`${styles.actionCard} ${styles.attendancePairedCard}`}>
                        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-3 mb-3">
                            <div>
                                <div className={styles.sectionEyebrow}>
                                    <span className={styles.dotGreen}></span>{" "}
                                    Live now
                                </div>
                                <h3 className={styles.cardTitle}>
                                    On the floor now{" "}
                                    <span className={styles.countPill}>
                                        {live.people.length}
                                    </span>
                                </h3>
                            </div>
                            <button
                                className={styles.btnOutlineActionCompact}
                                onClick={checkoutAll}
                            >
                                Check out all
                            </button>
                        </div>
                        {!live.people.length && (
                            <p className="text-secondary mb-0">
                                Nobody is currently inside.
                            </p>
                        )}
                        {live.people.length > 0 && (
                            <div className={styles.floorGrid}>
                                {live.people.map((person) => (
                                    <div
                                        className={styles.floorRow}
                                        key={person.id}
                                    >
                                        <div>
                                            <strong className="text-white d-block">
                                                {person.name}
                                            </strong>
                                            <small className="text-secondary">
                                                {
                                                    attendanceMethodLabel(
                                                        person.method,
                                                    ).label
                                                }{" "}
                                                · {time(person.check_in_at)}{" "}
                                                {person.flagged && (
                                                    <span
                                                        className={
                                                            styles.flagged
                                                        }
                                                    >
                                                        Flagged
                                                    </span>
                                                )}
                                            </small>
                                        </div>
                                        <button
                                            className={
                                                styles.btnOutlineActionCompact
                                            }
                                            onClick={() => checkout(person.id)}
                                        >
                                            Check out
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
            <div className="row g-4">
                <div className="col-12">
                    <div className={styles.tablePanel}>
                        <div className="d-flex flex-column flex-lg-row justify-content-between align-items-lg-center gap-3">
                            <div>
                                <div className={styles.sectionEyebrow}>
                                    Attendance history
                                </div>
                                <h3 className={styles.cardTitle}>
                                    Today&apos;s log{" "}
                                    <span className={styles.countPill}>
                                        {log.total}
                                    </span>
                                </h3>
                            </div>
                            <div className={styles.logTools}>
                                <div className={styles.searchBox}>
                                    <i className="fa-solid fa-magnifying-glass"></i>
                                    <input
                                        aria-label="Filter attendance log"
                                        placeholder="Filter log..."
                                        value={logSearch}
                                        onChange={(event) =>
                                            setLogSearch(event.target.value)
                                        }
                                    />
                                </div>
                            </div>
                        </div>
                        <div className={styles.tableScroll}>
                            <table className={styles.customTable}>
                                <thead>
                                    <tr>
                                        <th>Member</th>
                                        <th>In</th>
                                        <th>Out</th>
                                        <th>Method</th>
                                        <th>Status</th>
                                        <th>Duration</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {!filteredLogRows.length && (
                                        <tr>
                                            <td
                                                colSpan="6"
                                                className={styles.emptyCell}
                                            >
                                                No attendance records.
                                            </td>
                                        </tr>
                                    )}
                                    {filteredLogRows.map((row) => (
                                        <tr key={row.id}>
                                            <td className={styles.memberCell}>
                                                {row.member_name}
                                            </td>
                                            <td>{time(row.check_in_at)}</td>
                                            <td>{time(row.check_out_at)}</td>
                                            <td>
                                                <span
                                                    className={
                                                        styles.methodPill
                                                    }
                                                >
                                                    {
                                                        attendanceMethodLabel(
                                                            row.method,
                                                        ).label
                                                    }
                                                </span>
                                            </td>
                                            <td>
                                                {row.check_out_at ? (
                                                    <span
                                                        className={
                                                            styles.statusComplete
                                                        }
                                                    >
                                                        Completed
                                                    </span>
                                                ) : (
                                                    <span
                                                        className={
                                                            styles.statusInside
                                                        }
                                                    >
                                                        Inside
                                                    </span>
                                                )}
                                            </td>
                                            <td>
                                                {row.duration_minutes == null
                                                    ? "—"
                                                    : formatDurationMinutes(
                                                          row.duration_minutes,
                                                      )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
            <div className={`${styles.savedQrSection} mt-4`}>
                <h3 className={styles.cardTitle}>Saved QR codes</h3>
                <div className={styles.savedQrTools}>
                    <input
                        type="search"
                        aria-label="Search saved QR codes by label or ID"
                        placeholder="Search label or ID"
                        value={savedQrSearch}
                        onChange={(event) => {
                            setSavedQrSearch(event.target.value);
                            setSavedQrPage(1);
                        }}
                    />
                    <select aria-label="Filter saved QR codes by status" value={savedQrStatus} onChange={(event) => {
                        setSavedQrStatus(event.target.value);
                        setSavedQrPage(1);
                    }}>
                        <option value="all">All statuses</option>
                        <option value="active">Active</option>
                        <option value="revoked">Revoked</option>
                        <option value="expired">Expired</option>
                    </select>
                    <select aria-label="Filter saved QR codes by expiry" value={savedQrExpiry} onChange={(event) => {
                        setSavedQrExpiry(event.target.value);
                        setSavedQrPage(1);
                    }}>
                        <option value="all">Any expiry</option>
                        <option value="7d">Expires within 7 days</option>
                        <option value="never">Never expires</option>
                        <option value="expired">Already expired</option>
                    </select>
                </div>
                {qrCodesLoading && <p className="text-secondary mb-0">Loading saved QR codes...</p>}
                {!qrCodesLoading && !error && !qrCodes.length && <p className="text-secondary mb-0">No saved QR codes yet. Generate one above.</p>}
                {!qrCodesLoading && !error && qrCodes.length > 0 && !visibleQrCodes.length && <p className="text-secondary mb-0">No saved QR codes match these filters.</p>}
                {!qrCodesLoading && !error && visibleQrCodes.map((code) => (
                    <div
                        className={styles.savedQrRow}
                        key={code.id}
                    >
                        <div className={styles.savedQrLabel}>
                            <strong>{code.label}</strong>{" "}
                            <span className={getQrStatus(code, now) === "active" ? styles.badgeSuccessOutline : styles.badgeOutline}>
                                {qrStatusLabel[getQrStatus(code, now)] || "Unknown"}
                            </span>
                            <div className="d-flex flex-wrap gap-2 mt-2 text-secondary">
                                <small>Created {dateTime(code.created_at)}</small>
                                <small>Expires {code.expires_at ? dateTime(code.expires_at) : "Never"}</small>
                                <small>Last used {dateTime(code.last_used_at)}</small>
                                <small>{code.scan_count || 0} scans</small>
                            </div>
                            {getQrStatus(code, now) === "active" && !code.token_available && (
                                <small className="d-block text-secondary mt-2">
                                    {!code.token_saved
                                        ? "Created before saving was enabled. Generate a new code to print it."
                                        : phoneCheckinReady === false
                                            ? "Phone check-in isn’t set up yet. Ask the admin to finish setup."
                                            : "This QR code cannot currently be displayed. Ask the admin to check the phone check-in setup."}
                                </small>
                            )}
                        </div>
                        <div className="d-flex flex-wrap gap-2">
                            {getQrStatus(code, now) === "active" && code.token_available && <>
                                <button type="button" className={styles.btnOutlineActionCompact} onClick={() => showSavedQr(code)}>View QR</button>
                                <button type="button" className={styles.btnOutlineActionCompact} onClick={() => downloadSavedQr(code)}>Download PNG</button>
                                <button type="button" className={styles.btnOutlineActionCompact} onClick={() => printSavedQr(code)}>Print</button>
                                <button type="button" className={styles.btnOutlineActionCompact} onClick={() => copySavedQrLink(code)}>Copy link</button>
                            </>}
                            {getQrStatus(code, now) === "active" && (
                                <button type="button" className={styles.btnOutlineActionCompact} onClick={() => revokeSavedQr(code)}>Revoke</button>
                            )}
                        </div>
                    </div>
                ))}
                {!qrCodesLoading && !error && filteredQrCodes.length > 0 && <div className={styles.savedQrPagination}>
                    <span>{filteredQrCodes.length} code{filteredQrCodes.length === 1 ? "" : "s"} · Page {visibleSavedQrPage} of {savedQrPageCount}</span>
                    <div>
                        <button type="button" disabled={visibleSavedQrPage <= 1} onClick={() => setSavedQrPage(visibleSavedQrPage - 1)}>Previous</button>
                        <button type="button" disabled={visibleSavedQrPage >= savedQrPageCount} onClick={() => setSavedQrPage(visibleSavedQrPage + 1)}>Next</button>
                    </div>
                </div>}
            </div>
            </>
            )}
            {savedQrView && (
                <ClerkModal
                    title={savedQrView.code.label}
                    icon="fa-qrcode"
                    labelledBy="saved-qr-preview-title"
                    onClose={() => setSavedQrView(null)}
                    footer={<button type="button" className={styles.btnOutlineActionCompact} onClick={() => setSavedQrView(null)}>Close</button>}
                >
                    {savedQrView.image ? (
                        <div className="text-center">
                            <img src={savedQrView.image} alt={`${savedQrView.code.label} QR code`} className={styles.qrPreview} />
                            <p className="text-secondary text-break mt-3 mb-0">{savedQrView.code.url}</p>
                        </div>
                    ) : (
                        <p className="text-secondary mb-0">
                            {!savedQrView.code.token_saved
                                ? "Created before saving was enabled. Generate a new code to print it."
                                : "Phone check-in isn’t set up yet. Ask the admin to finish setup."}
                        </p>
                    )}
                </ClerkModal>
            )}
        </>
    );
}
