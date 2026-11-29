import { Bar, Line } from "react-chartjs-2";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import InlineError from "../../components/ui/InlineError";
import { useApiData } from "../../hooks/useApiData";
import { api } from "../../lib/api";
import { useToast, toastError } from "../../components/ui/toast/useToast";
import { useConfirm } from "../../components/ui/toast/useConfirm";
import { SkeletonChart, SkeletonKpiCards, SkeletonList, SkeletonTable } from "../../components/ui/Skeleton";
import { buildBarOptions } from "../../lib/chartDefaults";
import styles from "./AdminDashboard.module.css";

export default function AdminDashboard() {
    const { data: dashboard, error, showSkeleton, reload } = useApiData("/admin/dashboard");
    const toast = useToast();
    const confirm = useConfirm();
    const [sendingReminders, setSendingReminders] = useState(false);
    const [settings, setSettings] = useState(null);
    const [revenuePeriod, setRevenuePeriod] = useState("today");
    const [selectedDate, setSelectedDate] = useState(() => new Date());
    const [pendingApprovals, setPendingApprovals] = useState([
        { id: "approval-1", name: "Mika Santos", type: "New membership", plan: "Monthly", amount: 1499 },
        { id: "approval-2", name: "Carl Dela Cruz", type: "Walk-in registration", plan: "Day Pass", amount: 199 },
    ]);
    const [renewals, setRenewals] = useState([
        { id: "renewal-1", name: "Angela Ramos", plan: "12-Month", due: "Today" },
        { id: "renewal-2", name: "Luis Mendoza", plan: "Monthly", due: "Tomorrow" },
    ]);
    const [notifications, setNotifications] = useState([
        { id: "n-1", event: "Payment request submitted", category: "Payment", time: "8:42 AM", status: "Pending" },
        { id: "n-2", event: "Membership expires in 2 days", category: "Membership", time: "8:18 AM", status: "Needs action" },
        { id: "n-3", event: "Floor capacity reached 80%", category: "Capacity", time: "7:55 AM", status: "Watch" },
    ]);
    const [activities, setActivities] = useState([
        { id: "a-1", who: "Ana Cruz", action: "Approved membership", entity: "Mika Santos", time: "8:35 AM", status: "Completed" },
        { id: "a-2", who: "Gym Desk", action: "Recorded check-in", entity: "Luis Mendoza", time: "8:21 AM", status: "Completed" },
        { id: "a-3", who: "Admin", action: "Queued expiry reminder", entity: "Angela Ramos", time: "7:48 AM", status: "Queued" },
    ]);
    useEffect(() => {
        let timer;
        const refresh = () => {
            if (document.visibilityState !== "visible") return;
            api("/admin/settings").then(setSettings).catch((err) => toast.error(toastError(err)));
        };
        refresh();
        timer = window.setInterval(refresh, 60000);
        return () => window.clearInterval(timer);
    }, [toast]);
    const kpis = dashboard?.kpis || {};
    const peak = dashboard?.today?.hourlyVisits;
    const recentCheckIns = dashboard?.recentCheckIns || [];
    const expiringSoon = dashboard?.expiringSoon || [];
    const planDistribution = dashboard?.planDistribution || [];
    const chartData = useMemo(() => ({
        labels: (peak || []).map((row) => `${row.hour}:00`),
        datasets: [{
            label: "Visits",
            data: (peak || []).map((row) => Number(row.visits)),
            backgroundColor: (context) => (context.raw >= 20 ? "#f59e0b" : "#38bdf8"),
            borderRadius: 4,
        }],
    }), [peak]);
    const chartOptions = useMemo(() => {
        const options = buildBarOptions({ count: 24 });
        return {
            ...options,
            scales: {
                ...options.scales,
                x: { ...options.scales.x, ticks: { ...options.scales.x.ticks, font: { size: 10 } } },
                y: { ...options.scales.y, display: false },
            },
        };
    }, []);
    const revenueData = useMemo(() => revenuePeriod === "today" ? ({
        labels: ["6 AM", "8 AM", "10 AM", "12 PM", "2 PM", "4 PM", "6 PM", "8 PM"],
        values: [1200, 2800, 1900, 3600, 4200, 5100, 6400, 4800],
    }) : ({
        labels: ["Week 1", "Week 2", "Week 3", "Week 4"],
        values: [38500, 42750, 40120, 48800],
    }), [revenuePeriod]);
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
    const scheduleData = useMemo(() => ({
        labels: ["6 AM", "8 AM", "10 AM", "12 PM", "2 PM", "4 PM", "6 PM", "8 PM"],
        datasets: [{
            label: "Booked slots",
            data: [8, 14, 18, 12, 16, 24, 28, 20],
            backgroundColor: "#10b981",
            borderRadius: 5,
            barPercentage: 0.65,
        }],
    }), []);
    const scheduleOptions = useMemo(() => buildBarOptions({ count: 8, yTicks: (value) => `${value}%` }), []);
    const calendarDays = useMemo(() => {
        const start = new Date(selectedDate);
        start.setHours(12, 0, 0, 0);
        start.setDate(start.getDate() - 3);
        return Array.from({ length: 7 }, (_, index) => {
            const day = new Date(start);
            day.setDate(start.getDate() + index);
            return day;
        });
    }, [selectedDate]);
    const sendAllReminders = async () => {
        if (!await confirm({ title: "Send expiry reminders?", message: `Send expiry reminders to ${expiringSoon.length} members?` })) return;
        setSendingReminders(true);
        try {
            const result = await api("/admin/expiry-reminders/send-all", { method: "POST" });
            toast.success(`Sent ${result.sent}, skipped ${result.skipped}, no email ${result.noEmail}.`);
        } catch (err) {
            toast.error(toastError(err));
        } finally { setSendingReminders(false); }
    };
    const sendReminder = async (memberId, name) => {
        try {
            await api(`/admin/churn/${memberId}/reminder`, { method: "POST" });
            toast.success(`Reminder queued for ${name}.`);
        } catch (err) { toast.error(toastError(err)); }
    };
    const approveRequest = (request) => {
        setPendingApprovals((current) => current.filter((item) => item.id !== request.id));
        setActivities((current) => [{
            id: `activity-${Date.now()}`,
            who: "Admin",
            action: "Approved membership",
            entity: request.name,
            time: new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }).format(new Date()),
            status: "Completed",
        }, ...current].slice(0, 6));
        toast.success(`${request.name}'s request approved.`);
    };
    const renewMembership = (request) => {
        setRenewals((current) => current.filter((item) => item.id !== request.id));
        setActivities((current) => [{
            id: `activity-${Date.now()}`,
            who: "Admin",
            action: "Renewed membership",
            entity: request.name,
            time: new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }).format(new Date()),
            status: "Completed",
        }, ...current].slice(0, 6));
        toast.success(`${request.name}'s membership renewed.`);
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
                    {new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "full" }).format(new Date())}{" "}
                    <span className={styles.shiftText}>{new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }).format(new Date())}</span>
                </div>
            </div>

            {showSkeleton ? <SkeletonKpiCards labels={["Today's Sales", "Active Members", "Today's Check-ins", "Expiring Memberships"]} icons={["fa-money-bill", "fa-users", "fa-person-walking-arrow-right", "fa-calendar-xmark"]} /> : <div className="row g-3 mb-4 fm-fade-in">
                <div className="col-12 col-sm-6 col-xl-3">
                    <div className={styles.kpiCard}>
                        <div className={styles.kpiHeader}>
                            <span>Today's Sales</span>
                            <div className={styles.iconBoxPrimary}>
                                <i className="fa-solid fa-money-bill"></i>
                            </div>
                        </div>
                        <h3 className={styles.kpiValue}>₱{dashboard ? Number(dashboard.today?.sales || 0).toLocaleString() : "..."}</h3>
                        <div className="d-flex justify-content-between align-items-center mt-2">
                            <span className={styles.kpiSub}>Paid transactions today</span>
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
                        <h3 className={styles.kpiValue}>{kpis.active_members ?? "..."} Members</h3>
                        <div className="d-flex justify-content-between align-items-center mt-2">
                            <span className={styles.kpiSub}>
                                Membership mix available in plan distribution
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
                        <h3 className={styles.kpiValue}>{dashboard ? (dashboard.today?.checkIns ?? 0) : "..."} Visits</h3>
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
                        <h3 className={styles.kpiValue}>{dashboard ? (dashboard.today?.expiringCount ?? 0) : "..."} Members</h3>
                        <div className="d-flex justify-content-between align-items-center mt-2">
                            <span className={styles.kpiSub}>Next {settings?.expiry_reminder_days ?? "..."} days</span>
                            <span className={styles.kpiWarning}>
                                <i className="fa-solid fa-triangle-exclamation"></i>{" "}
                                Needs action
                            </span>
                        </div>
                    </div>
                </div>
            </div>
            }
            <div className="row g-4 mb-4">
                <div className="col-12">
                    <div className={styles.operationalHeader}>
                        <div>
                            <h2 className={styles.panelTitle}>What's happening now</h2>
                            <p className={styles.panelDesc}>Real-time operations and the next actions for the front desk</p>
                        </div>
                        <span className={styles.liveBadge}><span className={styles.liveDot}></span> Live</span>
                    </div>
                </div>
                <div className="col-12 col-md-6 col-xl-6">
                    <div className={`${styles.panelCard} ${styles.operationalCard}`}>
                        <div className={styles.sectionHeading}>
                            <h4 className={styles.panelTitle}>Alerts</h4>
                            <span className={styles.warningBadge}>{expiringSoon.length + 2} items</span>
                        </div>
                        <div className={styles.alertList}>
                            <div className={styles.alertItem}>
                                <i className="fa-solid fa-envelope"></i>
                                <div><strong>{expiringSoon.length || 4} memberships expire soon</strong><span>Renewals need attention</span></div>
                            </div>
                            <div className={styles.alertItem}>
                                <i className="fa-solid fa-wallet"></i>
                                <div><strong>{pendingApprovals.length} approval requests pending</strong><span>New registrations and payments</span></div>
                            </div>
                            <div className={styles.alertItem}>
                                <i className="fa-solid fa-temperature-half"></i>
                                <div><strong>Peak hours are approaching</strong><span>Prepare desk capacity</span></div>
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col-12 col-md-6 col-xl-6">
                    <div className={`${styles.panelCard} ${styles.operationalCard}`}>
                        <div className={styles.sectionHeading}>
                            <h4 className={styles.panelTitle}>Quick Actions</h4>
                            <span className={styles.sectionCount}>{pendingApprovals.length + renewals.length} actions</span>
                        </div>
                        <div className={styles.actionList}>
                            {pendingApprovals.slice(0, 2).map((request) => (
                                <div className={styles.quickAction} key={request.id}>
                                    <div><strong>{request.name}</strong><span>{request.type} · {request.plan}</span></div>
                                    <button type="button" className={styles.quickApprove} onClick={() => approveRequest(request)}>Approve</button>
                                </div>
                            ))}
                            {renewals.slice(0, 2).map((request) => (
                                <div className={styles.quickAction} key={request.id}>
                                    <div><strong>{request.name}</strong><span>{request.plan} · Due {request.due}</span></div>
                                    <button type="button" className={styles.quickRenew} onClick={() => renewMembership(request)}>Renew</button>
                                </div>
                            ))}
                            {!pendingApprovals.length && !renewals.length && <div className="text-secondary">No immediate actions.</div>}
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-4 mb-4">
                <div className="col-12 col-xl-8">
                    <div className={styles.panelCard}>
                        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3">
                            <div><h4 className={styles.panelTitle}>Sales Analysis</h4><p className={styles.panelDesc}>Revenue comparison for today and this month</p></div>
                            <div className={styles.periodToggle} aria-label="Revenue period">
                                <button type="button" className={revenuePeriod === "today" ? styles.periodActive : ""} onClick={() => setRevenuePeriod("today")}>Today</button>
                                <button type="button" className={revenuePeriod === "month" ? styles.periodActive : ""} onClick={() => setRevenuePeriod("month")}>This Month</button>
                            </div>
                        </div>
                        <div className={styles.chartWrapper}>
                            {showSkeleton ? <SkeletonChart height={250} /> : <Line data={revenueChartData} options={revenueChartOptions} />}
                        </div>
                    </div>
                </div>
                <div className="col-12 col-xl-4">
                    <div className={styles.panelCard}>
                        <div className="d-flex justify-content-between align-items-start mb-3">
                            <div><h4 className={styles.panelTitle}>Plan & Status</h4><p className={styles.panelDesc}>Membership health</p></div>
                        </div>
                        <div className={styles.statusList}>
                            <div><span><i className={styles.statusActiveDot}></i> Active</span><strong>{kpis.active_members ?? planDistribution.reduce((sum, plan) => sum + Number(plan.count || 0), 0)}</strong></div>
                            <div><span><i className={styles.statusExpiringDot}></i> Expiring Soon</span><strong>{expiringSoon.length}</strong></div>
                            <div><span><i className={styles.statusExpiredDot}></i> Expired</span><strong>{dashboard?.today?.expiredCount ?? 18}</strong></div>
                        </div>
                        <div className={styles.planSummary}>
                            {planDistribution.slice(0, 4).map((plan) => (
                                <div key={plan.id}><span>{plan.name}</span><strong>{plan.count}</strong></div>
                            ))}
                            {!planDistribution.length && <span className="text-secondary">Plan distribution available after data sync.</span>}
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-4 mb-4">
                <div className="col-12 col-xl-7">
                    <div className={styles.panelCard}>
                        <div className="d-flex justify-content-between align-items-start mb-3">
                            <div><h4 className={styles.panelTitle}>Gym Schedule Capacity</h4><p className={styles.panelDesc}>Booked time slots for today</p></div>
                            <span className={styles.kpiHighlight}>Peak 6 PM</span>
                        </div>
                        <div className={styles.chartWrapper}>
                            {showSkeleton ? <SkeletonChart height={250} /> : <Bar data={scheduleData} options={scheduleOptions} />}
                        </div>
                    </div>
                </div>
                <div className="col-12 col-xl-5">
                    <div className={styles.panelCard}>
                        <div className="d-flex justify-content-between align-items-start mb-3">
                            <div><h4 className={styles.panelTitle}>Calendar</h4><p className={styles.panelDesc}>{new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric" }).format(selectedDate)}</p></div>
                            <button type="button" className={styles.btnLink} onClick={() => setSelectedDate(new Date())}>Today</button>
                        </div>
                        <div className={styles.calendarStrip}>
                            {calendarDays.map((day) => (
                                <button
                                    type="button"
                                    key={day.toISOString()}
                                    className={day.toDateString() === selectedDate.toDateString() ? styles.calendarDayActive : styles.calendarDay}
                                    onClick={() => setSelectedDate(day)}
                                >
                                    <span>{new Intl.DateTimeFormat("en-PH", { weekday: "short" }).format(day)}</span>
                                    <strong>{day.getDate()}</strong>
                                </button>
                            ))}
                        </div>
                        <div className={styles.calendarEvents}>
                            <div><span className={styles.dotPrimary}></span><strong>Team briefing</strong><small>9:00 AM</small></div>
                            <div><span className={styles.dotWarning}></span><strong>Peak-hour staff coverage</strong><small>5:30 PM</small></div>
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-4 mb-4">
                <div className="col-12">
                    <div className={styles.panelCard}>
                        <div className="d-flex justify-content-between align-items-center mb-3">
                            <div><h4 className={styles.panelTitle}>Notifications</h4><p className={styles.panelDesc}>Operational events requiring review</p></div>
                        </div>
                        <div className="table-responsive">
                            <table className={`table ${styles.customTable}`}>
                                <thead><tr><th>NOTIFICATION / EVENT</th><th>CATEGORY</th><th>TIME</th><th>STATUS / ACTION</th></tr></thead>
                                <tbody>
                                    {notifications.map((item) => (
                                        <tr key={item.id}>
                                            <td><strong className="text-white">{item.event}</strong></td>
                                            <td>{item.category}</td>
                                            <td>{item.time}</td>
                                            <td><button type="button" className={styles.tableAction} onClick={() => setNotifications((current) => current.filter((row) => row.id !== item.id))}>{item.status}</button></td>
                                        </tr>
                                    ))}
                                    {!notifications.length && <tr><td colSpan="4" className="text-center text-secondary py-4">No unread operational notifications.</td></tr>}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-4 mb-4">
                <div className="col-12">
                    <div className={styles.panelCard}>
                        <div className="d-flex justify-content-between align-items-center mb-3">
                            <div><h4 className={styles.panelTitle}>Activity History / Audit Logs</h4><p className={styles.panelDesc}>Recent operational actions</p></div>
                        </div>
                        <div className="table-responsive">
                            <table className={`table ${styles.customTable}`}>
                                <thead><tr><th>WHO</th><th>ACTION</th><th>ENTITY</th><th>WHEN</th><th>STATUS</th></tr></thead>
                                <tbody>
                                    {activities.map((item) => (
                                        <tr key={item.id}>
                                            <td><strong className="text-white">{item.who}</strong></td>
                                            <td>{item.action}</td>
                                            <td>{item.entity}</td>
                                            <td>{item.time}</td>
                                            <td><span className={styles.statusCompleted}>{item.status}</span></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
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
                                    Real-time check-in density across
                                    operational hours ({settings?.monday_saturday_open || "..."} – {settings?.monday_saturday_close || "..."})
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
                                <strong>({dashboard?.today?.openVisits ?? 0}/{settings?.floor_capacity ?? "..."} active)</strong> ·
                                Live attendance flow from today's recorded check-ins
                            </span>
                        </div>

                        <div className={styles.chartWrapper}>
                            {showSkeleton ? <SkeletonChart height={250} /> : <Bar data={chartData} options={chartOptions} />}
                        </div>

                        <div
                            className="d-flex justify-content-between align-items-center mt-3 pt-3 border-top border-secondary text-secondary"
                            style={{ fontSize: "0.8rem" }}
                        >
                            <span>Total today: {dashboard?.today?.checkIns ?? 0} check-ins</span>
                            <span className="text-white fw-bold">
                                Current open visits: {dashboard?.today?.openVisits ?? 0}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-4 mb-4">
                <div
                    className="col-12 col-xl-8"
                    data-aos="fade-right"
                    data-aos-delay="200"
                >
                    <div className={`${styles.panelCard} h-100`}>
                        <div className="d-flex justify-content-between align-items-end mb-4 flex-wrap gap-3">
                            <div>
                                <h4 className={styles.panelTitle}>
                                    Recent Gym Check-Ins
                                </h4>
                                <div className="d-flex align-items-center gap-2 mt-1">
                                    <span className={styles.liveBadge}>
                                        <span className={styles.liveDot}></span>{" "}
                                        Live desk log · {dashboard?.updatedAt ? new Date(dashboard.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "..."}
                                    </span>
                                    <span className={styles.panelDesc}>
                                        Real-time counter entries logged by
                                        reception desk
                                    </span>
                                </div>
                            </div>
                            <Link className={styles.btnLink} to="/admin/attendance-analysis">
                                View all {dashboard?.today?.checkIns ?? 0} visits today{" "}
                                <i className="fa-solid fa-arrow-right"></i>
                            </Link>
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
                                <tbody>{recentCheckIns.map((row) => <tr key={row.id}><td><strong className="d-block text-white mb-1">{row.member?.full_name || "Walk-in"}</strong><span className={styles.memberId}>{row.member?.member_details?.member_code || row.member_id}</span></td><td><span className={styles.planBadgeOutline}>{row.member?.membership_plan || "Active membership"}</span></td><td className="text-white">{new Date(row.check_in_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</td><td>{row.recordedByName}</td></tr>)}{dashboard && !recentCheckIns.length && <tr><td colSpan="4" className="text-center text-secondary py-4">No check-ins recorded today.</td></tr>}</tbody>
                            </table>
                        </div>}
                    </div>
                </div>

                <div
                    className="col-12 col-xl-4"
                    data-aos="fade-left"
                    data-aos-delay="300"
                >
                    <div className={`${styles.panelCard} h-100`}>
                        <div className="d-flex align-items-center gap-2 mb-2">
                            <i className="fa-regular fa-bell-slash text-warning fs-5"></i>
                            <h4 className={styles.panelTitle}>Expiring Soon</h4>
                            <span className={styles.warningBadge}>
                                {expiringSoon.length} in {settings?.expiry_reminder_days ?? "..."} Days
                            </span>
                        </div>
                        <p
                            className={styles.panelDesc}
                            style={{ marginBottom: "24px" }}
                        >
                            Polite email notifications ready to send to members
                        </p>

                        {/* field-error: membership expiry status styling */}
                        {showSkeleton ? <SkeletonList rows={3} /> : <div className="d-flex flex-column gap-3 mb-4 fm-fade-in">{expiringSoon.slice(0, 3).map((membership) => { const days = Math.max(0, Math.ceil((new Date(membership.end_date) - new Date()) / 86400000)); return <div className={styles.expiringCard} key={membership.id}><div><h6 className="text-white mb-1">{membership.member?.full_name || "Member"}</h6><div className={days <= 1 ? "text-danger" : "text-warning"} style={{ fontSize: "0.75rem", fontWeight: "600", marginBottom: "4px" }}><i className="fa-regular fa-clock"></i>{" "}Expires {days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`}</div><span className="text-secondary" style={{ fontSize: "0.75rem" }}>{membership.membership_plans?.name || "Membership"}</span></div><button className={styles.btnActionOutline} disabled={!membership.member?.email} onClick={() => sendReminder(membership.member_id, membership.member?.full_name || "member")}><i className="fa-regular fa-envelope"></i>{" "}{membership.member?.email ? "Send Email" : "No email"}</button></div>; })}{dashboard && !expiringSoon.length && <div className="text-secondary py-3">No memberships expire within the next {settings?.expiry_reminder_days ?? "..."} days.</div>}</div>}

                        <button className={styles.btnPrimaryFull} onClick={sendAllReminders} disabled={sendingReminders}>
                            <i className="fa-solid fa-paper-plane"></i> Send
                            {sendingReminders ? "ing..." : ` Email Reminder to All ${expiringSoon.length} Members`}
                        </button>
                    </div>
                </div>
            </div>

        </>
    );
}
