import { Bar, Line } from "react-chartjs-2";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import InlineError from "../../components/ui/InlineError";
import { useApiData } from "../../hooks/useApiData";
import { api } from "../../lib/api";
import { useToast, toastError } from "../../components/ui/toast/useToast";
import { useConfirm } from "../../components/ui/toast/useConfirm";
import {
    SkeletonChart,
    SkeletonKpiCards,
    SkeletonList,
    SkeletonTable,
} from "../../components/ui/Skeleton";
import { buildBarOptions } from "../../lib/chartDefaults";
import { subscribeAttendanceChanged } from "../../lib/attendanceEvents";
import useManilaClock from "../../hooks/useManilaClock";
import styles from "./AdminDashboard.module.css";
import { serverNow } from "../../lib/serverTime";

const formatOperationalTime = (value) => {
    if (!value) return "...";
    const [hourPart, minutePart = "00"] = value.split(":");
    const hour = Number(hourPart);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return value;
    return `${hour % 12 || 12}:${minutePart.slice(0, 2).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
};
const manilaDateFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    month: "long",
    day: "numeric",
    year: "numeric",
});
const manilaTimeFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    hour: "numeric",
    minute: "2-digit",
});
const formatManilaDateTime = (value) => {
    const date = new Date(value);
    return `${manilaDateFormatter.format(date)}, ${manilaTimeFormatter.format(date)}`;
};
const capitalizeWords = (value) =>
    value
        .replaceAll("_", " ")
        .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
const formatManilaDate = (value) => new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
}).format(new Date(`${value}T12:00:00+08:00`));
const manilaToday = () => {
    const value = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(serverNow());
    return new Date(`${value}T00:00:00Z`);
};
const daysUntilManilaDate = (value) => Math.round(
    (new Date(`${value}T00:00:00Z`).getTime() - manilaToday().getTime()) / 86400000,
);

export default function AdminDashboard() {
    const { data: dashboard, error, showSkeleton, reload } = useApiData("/admin/dashboard", { refreshMs: 15000 });
    const reloadDashboardRef = useRef(reload);
    useEffect(() => {
        reloadDashboardRef.current = reload;
    }, [reload]);
    const now = useManilaClock();
    const toast = useToast();
    const confirm = useConfirm();
    const [sendingReminders, setSendingReminders] = useState(false);
    const [settings, setSettings] = useState(null);
    const [faceStatus, setFaceStatus] = useState(null);
    const [faceStatusError, setFaceStatusError] = useState("");
    const loadFaceStatus = useCallback(async () => {
        try {
            setFaceStatus(await api("/admin/face-stepup/status"));
            setFaceStatusError("");
        } catch (requestError) {
            setFaceStatusError(requestError);
        }
    }, []);
    const [revenuePeriod, setRevenuePeriod] = useState("today");
    const [notificationSummary, setNotificationSummary] = useState(null);
    const [notificationError, setNotificationError] = useState("");
    const [churnRiskRows, setChurnRiskRows] = useState([]);
    const [churnRiskError, setChurnRiskError] = useState("");
    const [churnRiskLoading, setChurnRiskLoading] = useState(true);
    const [selectedNotification, setSelectedNotification] = useState(null);
    useEffect(() => {
        if (!selectedNotification) return undefined;
        const closeOnEscape = (event) => {
            if (event.key === "Escape") setSelectedNotification(null);
        };
        window.addEventListener("keydown", closeOnEscape);
        return () => window.removeEventListener("keydown", closeOnEscape);
    }, [selectedNotification]);
    const loadNotifications = useCallback(async () => {
        try {
            setNotificationSummary(await api("/admin/notifications/summary"));
            setNotificationError("");
        } catch (requestError) {
            setNotificationError(requestError.message);
        }
    }, []);
    const notifications = notificationSummary?.latest || [];
    const loadChurnRisks = useCallback(async () => {
        setChurnRiskLoading(true);
        try {
            const result = await api("/admin/churn");
            setChurnRiskRows(result.members || []);
            setChurnRiskError("");
        } catch (requestError) {
            setChurnRiskError(requestError.message);
        } finally {
            setChurnRiskLoading(false);
        }
    }, []);
    useEffect(() => {
        void Promise.resolve().then(loadFaceStatus);
    }, [loadFaceStatus]);
    useEffect(() => {
        let timer;
        const refresh = () => {
            if (document.visibilityState !== "visible") return;
            api("/admin/settings")
                .then(setSettings)
                .catch((err) => toast.error(toastError(err)));
        };
        refresh();
        timer = window.setInterval(refresh, 60000);
        return () => window.clearInterval(timer);
    }, [toast]);
    useEffect(() => {
        const initialLoad = window.setTimeout(loadNotifications, 0);
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible" && navigator.onLine) loadNotifications();
        }, 15000);
        return () => {
            window.clearTimeout(initialLoad);
            window.clearInterval(timer);
        };
    }, [loadNotifications]);
    useEffect(() => {
        const initialLoad = window.setTimeout(loadChurnRisks, 0);
        return () => window.clearTimeout(initialLoad);
    }, [loadChurnRisks]);
    useEffect(() => subscribeAttendanceChanged(() => reloadDashboardRef.current()), []);
    const kpis = dashboard?.kpis || {};
    const peak = dashboard?.today?.hourlyVisits;
    const manilaTime = new Intl.DateTimeFormat("en-PH", {
        timeZone: "Asia/Manila",
        hour: "numeric",
        minute: "2-digit",
    }).format(now);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", weekday: "short" }).format(now);
    const operationalHours = weekday === "Sun"
        ? [settings?.sunday_open, settings?.sunday_close]
        : [settings?.monday_saturday_open, settings?.monday_saturday_close];
    const recentCheckIns = dashboard?.recentCheckIns || [];
    const expiringSoon = dashboard?.expiringSoon || [];
    const planDistribution = dashboard?.planDistribution || [];
    const chartData = useMemo(
        () => ({
            labels: (peak || []).map((row) => `${row.hour}:00`),
            datasets: [
                {
                    label: "Visits",
                    data: (peak || []).map((row) => Number(row.visits)),
                    backgroundColor: (context) =>
                        context.raw >= 20 ? "#f59e0b" : "#38bdf8",
                    borderRadius: 4,
                },
            ],
        }),
        [peak],
    );
    const chartOptions = useMemo(() => {
        const options = buildBarOptions({ count: 24 });
        return {
            ...options,
            scales: {
                ...options.scales,
                x: {
                    ...options.scales.x,
                    ticks: { ...options.scales.x.ticks, font: { size: 10 } },
                },
                y: { ...options.scales.y, display: false },
            },
        };
    }, []);
    const revenueData = useMemo(() => {
        if (revenuePeriod === "today") {
            const hourlySales = dashboard?.today?.hourlySales || [];
            return {
                labels: hourlySales.map(({ hour }) => `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`),
                values: hourlySales.map(({ amount }) => Number(amount || 0)),
            };
        }
        const monthlyRevenue = dashboard?.sales?.monthlyRevenue || [];
        return {
            labels: monthlyRevenue.map(({ date }) => formatManilaDate(date)),
            values: monthlyRevenue.map(({ amount }) => Number(amount || 0)),
        };
    }, [dashboard, revenuePeriod]);
    const revenueChartData = useMemo(() => ({
        labels: revenueData.labels,
        datasets: [{
            label: revenuePeriod === "today" ? "Revenue Today" : "Revenue This Month",
            data: revenueData.values,
            borderColor: "#38bdf8",
            backgroundColor: "rgba(56, 189, 248, 0.12)",
            fill: true,
            pointBackgroundColor: "#38bdf8",
            pointBorderColor: "#38bdf8",
            tension: 0.35,
            borderWidth: 2,
        }],
    }), [revenueData, revenuePeriod]);
    const revenueChartOptions = useMemo(() => ({
        ...buildBarOptions({ count: revenueData.labels.length }),
        scales: {
            ...buildBarOptions({ count: revenueData.labels.length }).scales,
            y: {
                ...buildBarOptions({ count: revenueData.labels.length }).scales.y,
                ticks: {
                    color: "#94a3b8",
                    callback: (value) => `₱${Number(value).toLocaleString()}`,
                },
            },
        },
    }), [revenueData.labels.length]);
    const sendAllReminders = async () => {
        if (
            !(await confirm({
                title: "Send expiry reminders?",
                message: `Send expiry reminders to ${expiringSoon.length} members?`,
            }))
        )
            return;
        setSendingReminders(true);
        try {
            const result = await api("/admin/expiry-reminders/send-all", {
                method: "POST",
            });
            toast.success(
                `Sent ${result.sent}, skipped ${result.skipped}, no email ${result.noEmail}.`,
            );
        } catch (err) {
            toast.error(toastError(err));
        } finally {
            setSendingReminders(false);
        }
    };
    const sendReminder = async (memberId, name) => {
        try {
            await api(`/admin/churn/${memberId}/reminder`, { method: "POST" });
            toast.success(`Reminder queued for ${name}.`);
        } catch (err) {
            toast.error(toastError(err));
        }
    };
    const markNotificationRead = async (notification) => {
        if (notification.read_at) return;
        try {
            const readAt = serverNow().toISOString();
            await api(`/admin/notifications/${notification.id}`, { method: "PATCH" });
            const readNotification = { ...notification, read_at: readAt };
            setNotificationSummary((current) => current && ({
                unread: Math.max(0, current.unread - 1),
                latest: current.latest.map((item) => item.id === notification.id ? readNotification : item),
            }));
            setSelectedNotification((current) => current?.id === notification.id ? readNotification : current);
        } catch (err) {
            toast.error(toastError(err));
        }
    };

    return (
        <>
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3">
                <div>
                    <h1 className={styles.pageTitle}>Dashboard</h1>
                    <p className={styles.pageDesc}>
                        Daily summary, member attendance, and gym sales overview
                    </p>
                </div>
                {error && <InlineError error={error} onRetry={reload} />}
                <div className={styles.timeBadge}>
                    <i className="fa-regular fa-calendar"></i>{" "}
                    {new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "full" }).format(now)}{" "}
                    <span className={styles.shiftText}>{manilaTime}</span>
                </div>
            </div>

            {faceStatusError && (
                <InlineError error={faceStatusError} onRetry={loadFaceStatus} />
            )}
            {faceStatus && !faceStatus.enrolled && (
                <div
                    className={`${styles.capacityNotice} ${styles.faceNotice}`}
                    role="status"
                >
                    <i className="fa-solid fa-shield-halved" aria-hidden="true"></i>
                    <span>Protect sensitive admin actions with face confirmation.</span>
                    <Link className={styles.btnLink} to="/admin/security">
                        Set up face confirmation
                    </Link>
                </div>
            )}

            {showSkeleton ? (
                <SkeletonKpiCards
                    labels={[
                        "Today's Sales",
                        "Active Members",
                        "Today's Check-ins",
                        "Expiring Memberships",
                    ]}
                    icons={[
                        "fa-money-bill",
                        "fa-users",
                        "fa-person-walking-arrow-right",
                        "fa-calendar-xmark",
                    ]}
                />
            ) : (
                <div className="row g-3 mb-4 fm-fade-in">
                    <div className="col-12 col-sm-6 col-xl-3">
                        <div className={styles.kpiCard}>
                            <div className={styles.kpiHeader}>
                                <span>Today's Sales</span>
                                <div className={styles.iconBoxPrimary}>
                                    <i className="fa-solid fa-money-bill"></i>
                                </div>
                            </div>
                            <h3 className={styles.kpiValue}>
                                ₱
                                {dashboard
                                    ? Number(
                                          dashboard.today?.sales || 0,
                                      ).toLocaleString()
                                    : "..."}
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiSub}>
                                    Paid transactions today
                                </span>
                                <span className={styles.kpiPositive}>
                                    <i className="fa-solid fa-chart-line"></i>{" "}
                                    Live today
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="col-12 col-sm-6 col-xl-3">
                        <div className={styles.kpiCard}>
                            <div className={styles.kpiHeader}>
                                <span>Active Members</span>
                                <div className={styles.iconBoxSuccess}>
                                    <i className="fa-solid fa-users"></i>
                                </div>
                            </div>
                            <h3 className={styles.kpiValue}>
                                {kpis.active_members ?? "..."} Members
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiSub}>
                                    Membership mix available in plan
                                    distribution
                                </span>
                                <span className={styles.kpiPositive}>
                                    Current active member total
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="col-12 col-sm-6 col-xl-3">
                        <div className={styles.kpiCard}>
                            <div className={styles.kpiHeader}>
                                <span>Today's Check-ins</span>
                                <div className={styles.iconBoxPrimary}>
                                    <i className="fa-solid fa-person-walking-arrow-right"></i>
                                </div>
                            </div>
                            <h3 className={styles.kpiValue}>
                                {dashboard
                                    ? (dashboard.today?.checkIns ?? 0)
                                    : "..."}{" "}
                                Visits
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiSub}>
                                    Recorded visits for selected day
                                </span>
                                <span className={styles.kpiHighlight}>
                                    Duration data available in attendance logs
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="col-12 col-sm-6 col-xl-3">
                        <div className={styles.kpiCard}>
                            <div className={styles.kpiHeader}>
                                <span>Expiring Memberships</span>
                                <div className={styles.iconBoxWarning}>
                                    <i className="fa-regular fa-calendar-xmark"></i>
                                </div>
                            </div>
                            <h3 className={styles.kpiValue}>
                                {dashboard
                                    ? (dashboard.today?.expiringCount ?? 0)
                                    : "..."}{" "}
                                Members
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiSub}>
                                    Next{" "}
                                    {settings?.expiry_reminder_days ?? "..."}{" "}
                                    days
                                </span>
                                <span className={styles.kpiWarning}>
                                    <i className="fa-solid fa-triangle-exclamation"></i>{" "}
                                    Needs action
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            <div className="row g-4 mb-4 align-items-stretch">
                <div className="col-12">
                    <div className={styles.operationalHeader}>
                        <div>
                            <h2 className={styles.panelTitle}>
                                What's happening now
                            </h2>
                            <p className={styles.panelDesc}>
                                Real-time operations and the next actions for
                                the front desk
                            </p>
                        </div>
                        <span className={styles.liveBadge}>
                            <span className={styles.liveDot}></span> Live
                        </span>
                    </div>
                </div>
                <div className="col-12 col-md-6 col-xl-6">
                    <div
                        className={`${styles.panelCard} ${styles.operationalCard} ${styles.equalHeightCard}`}
                    >
                        <div className={styles.sectionHeading}>
                            <h4 className={styles.panelTitle}>Alerts</h4>
                            <span className={styles.warningBadge}>{expiringSoon.length} items</span>
                        </div>
                        <div className={styles.alertList}>
                            {expiringSoon.length > 0 && <div className={styles.alertItem}>
                                <i className="fa-solid fa-envelope"></i>
                                <div><strong>{expiringSoon.length} memberships expire soon</strong><span>Renewals need attention</span></div>
                            </div>}
                            {dashboard && expiringSoon.length === 0 && <div className="text-secondary">No urgent alerts.</div>}
                            <div className="mt-3 pt-3 border-top border-secondary">
                                <h5 className={styles.panelTitle}>Predictive &amp; Machine Learning Insights</h5>
                                <p className={styles.panelDesc}>Risk estimates based on visit activity and membership expiry.</p>
                                {churnRiskError && <InlineError error={churnRiskError} onRetry={loadChurnRisks} />}
                                {churnRiskLoading && <div className="text-secondary mt-2">Loading member risk insights...</div>}
                                {!churnRiskLoading && !churnRiskError && !churnRiskRows.length && <div className="text-secondary mt-2">No elevated member risks found.</div>}
                                {!churnRiskLoading && churnRiskRows.slice(0, 3).map((risk) => {
                                    const score = Number(risk.risk_score) || 0;
                                    const tier = score >= 70 ? "Critical" : score >= 45 ? "High" : "Moderate";
                                    const signals = [];
                                    if (Number.isFinite(Number(risk.days_inactive))) {
                                        signals.push(risk.days_inactive >= 999 ? "No recorded visits" : `No visit in ${risk.days_inactive} day${risk.days_inactive === 1 ? "" : "s"}`);
                                    }
                                    if (risk.expiry_date) {
                                        signals.push(`Plan expires ${new Date(`${risk.expiry_date}T12:00:00+08:00`).toLocaleDateString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium" })}`);
                                    }
                                    return <div className={styles.alertItem} key={risk.member_id}>
                                        <i className={`fa-solid ${score >= 70 ? "fa-fire" : "fa-chart-line"}`}></i>
                                        <div><strong>{risk.full_name || "Member"} · {tier} risk ({score}%)</strong><span>{signals.join(" · ") || risk.plan_name || "Review recent activity"}</span></div>
                                    </div>;
                                })}
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col-12 col-md-6 col-xl-6">
                    <div
                        className={`${styles.panelCard} ${styles.operationalCard} ${styles.equalHeightCard} ${styles.expiringCardContainer}`}
                    >
                        <div className="d-flex align-items-center gap-2 mb-2">
                            <i className="fa-regular fa-bell-slash text-warning fs-5"></i>
                            <h4 className={styles.panelTitle}>Expiring Soon</h4>
                            <span className={styles.warningBadge}>
                                {expiringSoon.length} in{" "}
                                {settings?.expiry_reminder_days ?? "..."} Days
                            </span>
                        </div>
                        <p
                            className={styles.panelDesc}
                            style={{ marginBottom: "24px" }}
                        >
                            Polite email notifications ready to send to members
                        </p>
                        {/* toast-allow: persistent membership expiry status */}
                        {showSkeleton ? <SkeletonList rows={3} /> : <div className={`${styles.expiringScroll} d-flex flex-column gap-3 fm-fade-in`}>{expiringSoon.map((membership) => { const days = Math.max(0, daysUntilManilaDate(membership.end_date)); return <div className={styles.expiringCard} key={membership.id}><div><h6 className="text-white mb-1">{membership.member?.full_name || "Member"}</h6><div className={days <= 1 ? "text-danger" : "text-warning"} style={{ fontSize: "0.75rem", fontWeight: "600", marginBottom: "4px" }}><i className="fa-regular fa-clock"></i>{" "}Expires {days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`}</div><span className="text-secondary" style={{ fontSize: "0.75rem" }}>{membership.membership_plans?.name || "Membership"}</span></div><button className={styles.btnActionOutline} disabled={!membership.member?.email} onClick={() => sendReminder(membership.member_id, membership.member?.full_name || "member")}><i className="fa-regular fa-envelope"></i>{" "}{membership.member?.email ? "Send Email" : "No email"}</button></div>; })}{dashboard && !expiringSoon.length && <div className="text-secondary py-3">No memberships expire within the next 3 days.</div>}</div>}
                        <button
                            className={styles.btnPrimaryFull}
                            onClick={sendAllReminders}
                            disabled={sendingReminders}
                        >
                            <i className="fa-solid fa-paper-plane"></i> Send
                            {sendingReminders
                                ? "ing..."
                                : ` Email Reminder to All ${expiringSoon.length} Members`}
                        </button>
                    </div>
                </div>
            </div>

            <div className="row g-4 mb-4 align-items-stretch">
                <div className="col-12 col-xl-8">
                    <div className={`${styles.panelCard} ${styles.equalHeightCard}`}>
                        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3">
                            <div>
                                <h4 className={styles.panelTitle}>
                                    Sales Analysis
                                </h4>
                                <p className={styles.panelDesc}>
                                    Revenue comparison for today and this month
                                </p>
                            </div>
                            <div
                                className={styles.periodToggle}
                                aria-label="Revenue period"
                            >
                                <button
                                    type="button"
                                    className={
                                        revenuePeriod === "today"
                                            ? styles.periodActive
                                            : ""
                                    }
                                    onClick={() => setRevenuePeriod("today")}
                                >
                                    Today
                                </button>
                                <button
                                    type="button"
                                    className={
                                        revenuePeriod === "month"
                                            ? styles.periodActive
                                            : ""
                                    }
                                    onClick={() => setRevenuePeriod("month")}
                                >
                                    This Month
                                </button>
                            </div>
                        </div>
                        <div className={styles.chartWrapper}>
                            {showSkeleton ? <SkeletonChart height={250} /> : revenueData.labels.length
                                ? <Line data={revenueChartData} options={revenueChartOptions} />
                                : <div className="text-secondary text-center py-5">No revenue data for this period.</div>}
                        </div>
                        <div className="d-flex justify-content-end mt-3">
                            <Link
                                to="/admin/reports"
                                className={`${styles.btnLink} ${styles.reportsLinkUnderline}`}
                            >
                                View Reports{" "}
                                <i className="fa-solid fa-arrow-right"></i>
                            </Link>
                        </div>
                    </div>
                </div>
                <div className="col-12 col-xl-4">
                    <div className={`${styles.panelCard} ${styles.equalHeightCard}`}>
                        <div className="d-flex justify-content-between align-items-start mb-3">
                            <div>
                                <h4 className={styles.panelTitle}>
                                    Plan & Status
                                </h4>
                                <p className={styles.panelDesc}>
                                    Membership health
                                </p>
                            </div>
                        </div>
                        <div className={styles.statusList}>
                            <div><span><i className={styles.statusActiveDot}></i> Active</span><strong>{dashboard?.activeMembers ?? "..."}</strong></div>
                            <div><span><i className={styles.statusExpiringDot}></i> Expiring Soon</span><strong>{expiringSoon.length}</strong></div>
                            <div><span><i className={styles.statusExpiredDot}></i> Expired</span><strong>{kpis.expired_members ?? "..."}</strong></div>
                        </div>
                        <div className={styles.planSummary}>
                            {planDistribution.slice(0, 4).map((plan) => (
                                <div key={plan.id}>
                                    <span>{plan.name}</span>
                                    <strong>{plan.count}</strong>
                                </div>
                            ))}
                            {!planDistribution.length && (
                                <span className="text-secondary">
                                    Plan distribution available after data sync.
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-4 mb-4">
                <div className="col-12">
                    <div className={styles.panelCard}>
                        <div className="d-flex justify-content-between align-items-center mb-3">
                            <div>
                                <h4 className={styles.panelTitle}>
                                    Notifications
                                </h4>
                                <p className={styles.panelDesc}>
                                    Operational events requiring review
                                </p>
                            </div>
                        </div>
                        {notificationError && <InlineError error={notificationError} onRetry={loadNotifications} />}
                        <div className="table-responsive">
                            <table className={`table ${styles.customTable}`}>
                                <thead>
                                    <tr>
                                        <th>NOTIFICATION / EVENT</th>
                                        <th>CATEGORY</th>
                                        <th>TIME</th>
                                        <th>STATUS / ACTION</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {notifications.map((item) => (
                                        <tr key={item.id}>
                                            <td><strong className="text-white">{item.title}</strong></td>
                                            <td>{capitalizeWords(item.type)}</td>
                                            <td>{formatManilaDateTime(item.created_at)}</td>
                                            <td><button type="button" className={styles.tableAction} onClick={() => setSelectedNotification(item)}>Read</button></td>
                                        </tr>
                                    ))}
                                    {notificationSummary && !notifications.length && <tr><td colSpan="4" className="text-center text-secondary py-4">No recent notifications.</td></tr>}
                                    {!notificationSummary && !notificationError && <tr><td colSpan="4" className="text-center text-secondary py-4">Loading notifications...</td></tr>}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>

            {selectedNotification && (
                <div
                    className={styles.notificationModalOverlay}
                    role="presentation"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) setSelectedNotification(null);
                    }}
                >
                    <section
                        className={styles.notificationModal}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="admin-notification-title"
                    >
                        <div className={styles.notificationModalHeader}>
                            <h3 id="admin-notification-title">{selectedNotification.title}</h3>
                            <button type="button" onClick={() => setSelectedNotification(null)} aria-label="Close notification">×</button>
                        </div>
                        <div className={styles.notificationModalBody}>
                            <dl className={styles.notificationDetails}>
                                <div><dt>Category</dt><dd>{capitalizeWords(selectedNotification.type)}</dd></div>
                                <div><dt>Timestamp</dt><dd>{formatManilaDateTime(selectedNotification.created_at)}</dd></div>
                                <div><dt>Status</dt><dd>{selectedNotification.read_at ? "Read" : "Unread"}</dd></div>
                            </dl>
                            <p>{selectedNotification.message || "No additional details."}</p>
                        </div>
                        <div className={styles.notificationModalFooter}>
                            {!selectedNotification.read_at && (
                                <button type="button" className={styles.tableAction} onClick={() => markNotificationRead(selectedNotification)}>
                                    Mark as read
                                </button>
                            )}
                            <button type="button" className={styles.tableAction} onClick={() => setSelectedNotification(null)}>Close</button>
                        </div>
                    </section>
                </div>
            )}

            <div className="row g-4 mb-4">
                <div className="col-12">
                    <div className={styles.panelCard}>
                        <div className="d-flex justify-content-between align-items-center mb-3">
                            <div>
                                <h4 className={styles.panelTitle}>
                                    Activity History / Audit Logs
                                </h4>
                                <p className={styles.panelDesc}>
                                    Recent operational actions
                                </p>
                            </div>
                        </div>
                        <div className="table-responsive">
                            <table className={`table ${styles.customTable}`}>
                                <thead>
                                    <tr>
                                        <th>WHO</th>
                                        <th>ACTION</th>
                                        <th>ENTITY</th>
                                        <th>WHEN</th>
                                        <th>STATUS</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(dashboard?.recentActivity || []).map((item) => (
                                        <tr key={item.id}>
                                            <td><strong className="text-white">{item.actorName}</strong></td>
                                            <td>{capitalizeWords(item.action)}</td>
                                            <td>{capitalizeWords(item.entity_type)}{item.entity_id ? ` · ${item.entity_id.slice(0, 8)}` : ""}</td>
                                            <td>{formatManilaDateTime(item.created_at)}</td>
                                            <td><span className={styles.statusCompleted}>Recorded</span></td>
                                        </tr>
                                    ))}
                                    {!dashboard?.recentActivity?.length && <tr><td colSpan="5" className="text-center text-secondary py-4">No recent activity recorded.</td></tr>}
                                </tbody>
                            </table>
                        </div>
                        <div className="d-flex justify-content-end mt-3">
                            <Link
                                className={`${styles.btnLink} ${styles.dashboardNavLink}`}
                                to="/admin/audit-logs"
                            >
                                View All Audit Logs
                                <i className="fa-solid fa-arrow-right"></i>
                            </Link>
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-4 mb-4">
                <div className="col-12" data-aos="fade-up" data-aos-delay="100">
                    <div className={styles.panelCard}>
                        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3">
                            <div>
                                <h4 className={styles.panelTitle}>
                                    Today's Hourly Visit Flow
                                </h4>
                                <p className={styles.panelDesc}>
                                    Real-time check-in density across operational hours ({formatOperationalTime(operationalHours[0])} to {formatOperationalTime(operationalHours[1])})
                                </p>
                            </div>
                            <div className="d-flex align-items-center gap-3">
                                <span className={styles.chartLegend}>
                                    <span className={styles.dotPrimary}></span>{" "}
                                    Today's visits
                                </span>
                            </div>
                        </div>

                        <div className={styles.capacityNotice}>
                            <i className="fa-regular fa-circle-check text-success"></i>
                            <span>
                                {settings?.floor_capacity && dashboard?.today?.openVisits >= settings.floor_capacity ? "Gym capacity is full" : "Gym capacity comfortable"}{" "}
                                <strong>({dashboard?.today?.openVisits ?? 0}/{dashboard?.activeMembers ?? "..."} active)</strong> ·
                                {dashboard?.today?.openVisits ?? 0} on floor / {dashboard?.activeMembers ?? "..."} active gym members · Live attendance flow from today's recorded check-ins
                            </span>
                        </div>

                        <div className={styles.chartWrapper}>
                            {showSkeleton ? (
                                <SkeletonChart height={250} />
                            ) : (
                                <Bar data={chartData} options={chartOptions} />
                            )}
                        </div>

                        <div
                            className="d-flex justify-content-between align-items-center mt-3 pt-3 border-top border-secondary text-secondary"
                            style={{ fontSize: "0.8rem" }}
                        >
                            <span>
                                Total today: {dashboard?.today?.checkIns ?? 0}{" "}
                                check-ins
                            </span>
                            <span className="text-white fw-bold">
                                Current open visits:{" "}
                                {dashboard?.today?.openVisits ?? 0}
                            </span>
                        </div>
                        <div className="d-flex justify-content-end mt-3">
                            <Link
                                className={`${styles.btnLink} ${styles.dashboardNavLink}`}
                                to="/admin/attendance-analysis"
                            >
                                View Attendance Analysis
                                <i className="fa-solid fa-arrow-right"></i>
                            </Link>
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-4 mb-4">
                <div
                    className="col-12"
                    data-aos="fade-right"
                    data-aos-delay="200"
                >
                    <div className={`${styles.panelCard} h-100`}>
                        <div className="d-flex justify-content-between align-items-end mb-4 flex-wrap gap-3">
                            <div>
                                <h4 className={styles.panelTitle}>
                                    Gym Check-Ins
                                </h4>
                                <div className="d-flex align-items-center gap-2 mt-1">
                                    <span className={styles.liveBadge}>
                                        <span className={styles.liveDot}></span>{" "}
                                        Live desk log · {manilaTime}
                                    </span>
                                    <span className={styles.panelDesc}>
                                        Real-time counter entries logged by
                                        reception desk
                                    </span>
                                </div>
                            </div>
                        </div>

                        {showSkeleton ? <SkeletonTable rows={4} cols={4} headers={["Member name & ID", "Plan", "Check-in time", "Recorded by"]} cellTypes={["text", "badge", "text", "text"]} /> : <div className="table-responsive fm-fade-in">
                            <table className={`table ${styles.customTable}`}>
                                <thead>
                                    <tr>
                                        <th>MEMBER NAME & ID</th>
                                        <th>PLAN</th>
                                        <th>CHECK-IN TIME</th>
                                        <th>RECORDED BY</th>
                                    </tr>
                                </thead>
                                <tbody>{recentCheckIns.map((row) => <tr key={row.id}><td><strong className="d-block text-white mb-1">{row.member?.full_name || "Walk-in"}</strong><span className={styles.memberId}>{row.member?.member_details?.member_code || row.member_id}</span></td><td><span className={styles.planBadgeOutline}>{row.member?.membership_plan || "Active membership"}</span></td><td className="text-white">{new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }).format(new Date(row.check_in_at))}</td><td>{row.recordedByName}</td></tr>)}{dashboard && !recentCheckIns.length && <tr><td colSpan="4" className="text-center text-secondary py-4">No check-ins recorded today.</td></tr>}</tbody>
                            </table>
                        </div>}
                        <div className="d-flex justify-content-end mt-3">
                            <Link
                                className={`${styles.btnLink} ${styles.dashboardNavLink}`}
                                to="/admin/attendance-analysis"
                            >
                                View All {dashboard?.today?.checkIns ?? 0}{" "}
                                Visits Today
                                <i className="fa-solid fa-arrow-right"></i>
                            </Link>
                        </div>
                    </div>
                </div>

            </div>
        </>
    );
}
