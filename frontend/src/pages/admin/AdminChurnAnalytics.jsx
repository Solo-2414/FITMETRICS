import { Bar, Line } from "react-chartjs-2";
import { useEffect, useMemo, useState } from "react";
import styles from "./AdminChurnAnalytics.module.css";
import InlineError from "../../components/ui/InlineError";
import { api } from "../../lib/api";
import { buildBarOptions } from "../../lib/chartDefaults";
import {
    SkeletonChart,
    SkeletonKpiCards,
    SkeletonTable,
} from "../../components/ui/Skeleton";
import { toastError, useToast } from "../../components/ui/toast/useToast";
import AdminPredictiveAnalytics from "./AdminPredictiveAnalytics";

const CHURN_MOCK = [
    {
        member_id: "mock-1",
        full_name: "Mika Santos",
        plan_name: "Premium 12 Months",
        exit_date: "2026-11-18",
        exit_reason: "Expiring plan",
        segment: "churned",
        risk: "High",
        last_visit_date: "2026-11-12",
        net_value: 4800,
        campaign: "12-Month Retention Offer",
    },
    {
        member_id: "mock-2",
        full_name: "Jerome Cruz",
        plan_name: "Monthly Unlimited",
        exit_date: "2026-11-09",
        exit_reason: "Payment lapse",
        segment: "churned",
        risk: "High",
        last_visit_date: "2026-10-28",
        net_value: 2200,
        campaign: "Payment Recovery",
    },
    {
        member_id: "mock-3",
        full_name: "Andrea Reyes",
        plan_name: "Student 6 Months",
        exit_date: "2026-10-26",
        exit_reason: "Low visit frequency",
        segment: "churned",
        risk: "Medium",
        last_visit_date: "2026-10-06",
        net_value: 2100,
        campaign: "Class Pass Re-entry",
    },
    {
        member_id: "mock-4",
        full_name: "Bryan Lopez",
        plan_name: "Premium 12 Months",
        exit_date: "2026-10-14",
        exit_reason: "Moved away",
        segment: "churned",
        risk: "Medium",
        last_visit_date: "2026-09-30",
        net_value: 5200,
        campaign: "Win-back 30% Discount",
    },
    {
        member_id: "mock-5",
        full_name: "Nica Mendoza",
        plan_name: "Monthly Unlimited",
        exit_date: "2026-09-22",
        exit_reason: "Schedule conflict",
        segment: "churned",
        risk: "Low",
        last_visit_date: "2026-09-10",
        net_value: 2400,
        campaign: "Weekend Access Promo",
    },
    {
        member_id: "mock-6",
        full_name: "Luis Garcia",
        plan_name: "Premium 12 Months",
        exit_date: null,
        exit_reason: null,
        segment: "staying",
        risk: "Low",
        last_visit_date: "2026-11-27",
        net_value: 7800,
        campaign: "Loyalty Reward",
    },
    {
        member_id: "mock-7",
        full_name: "Camille Torres",
        plan_name: "Student 6 Months",
        exit_date: null,
        exit_reason: null,
        segment: "staying",
        risk: "Low",
        last_visit_date: "2026-11-26",
        net_value: 3600,
        campaign: "Student Referral",
    },
    {
        member_id: "mock-8",
        full_name: "Paolo Ramos",
        plan_name: "Monthly Unlimited",
        exit_date: null,
        exit_reason: null,
        segment: "inactive",
        risk: "High",
        last_visit_date: "2026-10-10",
        net_value: 2400,
        campaign: "14-Day Comeback",
    },
    {
        member_id: "mock-9",
        full_name: "Aileen Villanueva",
        plan_name: "Premium 12 Months",
        exit_date: null,
        exit_reason: null,
        segment: "inactive",
        risk: "Medium",
        last_visit_date: "2026-10-30",
        net_value: 6900,
        campaign: "Personal Training Check-in",
    },
];

const CHURN_HISTORY = [
    {
        label: "Jun",
        churn: 7.8,
        retained: 92.2,
        newMembers: 34,
        lostMembers: 18,
        netWorth: 42000,
    },
    {
        label: "Jul",
        churn: 8.4,
        retained: 91.6,
        newMembers: 38,
        lostMembers: 21,
        netWorth: 36500,
    },
    {
        label: "Aug",
        churn: 7.1,
        retained: 92.9,
        newMembers: 43,
        lostMembers: 17,
        netWorth: 48900,
    },
    {
        label: "Sep",
        churn: 9.2,
        retained: 90.8,
        newMembers: 39,
        lostMembers: 25,
        netWorth: 28600,
    },
    {
        label: "Oct",
        churn: 8.6,
        retained: 91.4,
        newMembers: 46,
        lostMembers: 23,
        netWorth: 37200,
    },
    {
        label: "Nov",
        churn: 6.9,
        retained: 93.1,
        newMembers: 51,
        lostMembers: 16,
        netWorth: 54000,
    },
];

const EXIT_REASONS = [
    { label: "Low visit frequency", value: 34 },
    { label: "Expiring plan", value: 28 },
    { label: "Payment lapse", value: 22 },
    { label: "Schedule conflict", value: 16 },
    { label: "Moved away", value: 11 },
];

const COHORTS = [
    { label: "Jan 2026", values: [92, 88, 84, 79, 76, 73] },
    { label: "Mar 2026", values: [94, 91, 87, 83, 80, null] },
    { label: "May 2026", values: [95, 92, 89, 85, null, null] },
    { label: "Jul 2026", values: [93, 90, 86, null, null, null] },
    { label: "Sep 2026", values: [96, 93, null, null, null, null] },
];

export default function AdminChurnAnalytics() {
    const [promptText, setPromptText] = useState(
        "We miss you at Analyn's Gym! Come get your workout in today.",
    );
    const [isEditingPrompt, setIsEditingPrompt] = useState(false);
    const [members, setMembers] = useState([]);
    const [stats, setStats] = useState(null);
    const [trend, setTrend] = useState([]);
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState("");
    const [error, setError] = useState("");
    const [page, setPage] = useState(1);
    const [periodFilter, setPeriodFilter] = useState("month");
    const [searchQuery, setSearchQuery] = useState("");
    const [planFilter, setPlanFilter] = useState("All plans");
    const [riskFilter, setRiskFilter] = useState("All risks");
    const [reasonFilter, setReasonFilter] = useState("All reasons");
    const [segment, setSegment] = useState("churned");
    const [sortKey, setSortKey] = useState("exit_date");
    const [sortDirection, setSortDirection] = useState("desc");
    const toast = useToast();
    useEffect(() => {
        api("/admin/churn")
            .then((result) => {
                setMembers(result.members || []);
                setStats(result.stats);
                setTrend(result.trend || []);
                if (result.reminderMessage)
                    setPromptText(result.reminderMessage);
            })
            .catch((err) => setError(err.message))
            .finally(() => setLoading(false));
    }, []);
    const granularity =
        periodFilter === "day"
            ? "Day"
            : periodFilter === "week"
              ? "Week"
              : "Month";
    const rangeCount =
        periodFilter === "3 months"
            ? 3
            : periodFilter === "6 months"
              ? 6
              : periodFilter === "1 year"
                ? 12
                : 6;
    const historicalRange =
        periodFilter === "1 year"
            ? "12 months"
            : periodFilter === "3 months" || periodFilter === "6 months"
              ? periodFilter
              : "6 months";
    const periodFactor =
        periodFilter === "day"
            ? 0.18
            : periodFilter === "week"
              ? 0.55
              : periodFilter === "3 months"
                ? 0.7
                : periodFilter === "1 year"
                  ? 1.35
                  : 1;
    const visibleHistory = useMemo(() => {
        if (rangeCount === 3) return CHURN_HISTORY.slice(-3);
        if (rangeCount === 12)
            return [
                {
                    label: "Dec",
                    churn: 8.1,
                    retained: 91.9,
                    newMembers: 31,
                    lostMembers: 20,
                    netWorth: 34500,
                },
                ...CHURN_HISTORY,
            ];
        return CHURN_HISTORY;
    }, [rangeCount]);

    const churnRate = Number(
        (
            (stats?.churnRate ?? 6.9) *
            (granularity === "Day"
                ? 0.5
                : granularity === "Week"
                  ? 0.8
                  : granularity === "Month"
                    ? 1
                    : 1.12)
        ).toFixed(1),
    );
    const retentionRate = Number((100 - churnRate).toFixed(1));
    const atRiskCount = Math.max(
        1,
        Math.round((stats?.inactive14 ?? 18) * periodFactor),
    );
    const netWorthImpact = Math.round(54000 * periodFactor);

    const lineChartData = useMemo(
        () => ({
            labels: visibleHistory.map((item) => item.label),
            datasets: [
                {
                    label: "Monthly Churn Rate",
                    data: visibleHistory.map((item) =>
                        granularity === "Day"
                            ? Number((item.churn * 0.5).toFixed(1))
                            : granularity === "Week"
                              ? Number((item.churn * 0.8).toFixed(1))
                              : item.churn,
                    ),
                    borderColor: "#38bdf8",
                    backgroundColor: "rgba(56, 189, 248, 0.12)",
                    fill: true,
                    tension: 0.35,
                    pointRadius: 4,
                    pointHoverRadius: 6,
                    pointBackgroundColor: "#38bdf8",
                },
            ],
        }),
        [visibleHistory, granularity],
    );

    const groupedChartData = useMemo(
        () => ({
            labels: visibleHistory.map((item) => item.label),
            datasets: [
                {
                    label: "New Members",
                    data: visibleHistory.map((item) => item.newMembers),
                    backgroundColor: "#10b981",
                    borderRadius: 5,
                },
                {
                    label: "Lost Members",
                    data: visibleHistory.map((item) => item.lostMembers),
                    backgroundColor: "#ef4444",
                    borderRadius: 5,
                },
                {
                    label: "Net Worth / Net Value",
                    data: visibleHistory.map((item) => item.netWorth / 1000),
                    backgroundColor: "#38bdf8",
                    borderRadius: 5,
                    yAxisID: "net",
                },
            ],
        }),
        [visibleHistory],
    );

    const lineOptions = useMemo(
        () => ({
            ...buildBarOptions({ count: visibleHistory.length }),
            scales: {
                ...buildBarOptions({ count: visibleHistory.length }).scales,
                y: {
                    beginAtZero: true,
                    grace: "8%",
                    max: 12,
                    ticks: {
                        callback: (value) => `${value}%`,
                        color: "#94a3b8",
                        font: { size: 10 },
                    },
                    grid: { color: "rgba(51, 65, 85, 0.45)" },
                    border: { display: false },
                },
            },
        }),
        [visibleHistory],
    );

    const groupedOptions = useMemo(
        () => ({
            ...buildBarOptions({ count: visibleHistory.length }),
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: "#94a3b8", font: { size: 10 } },
                    border: { display: false },
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        color: "#94a3b8",
                        font: { size: 10 },
                        callback: (value) => `${value}`,
                    },
                    grid: { color: "rgba(51, 65, 85, 0.45)" },
                    border: { display: false },
                },
                net: {
                    position: "right",
                    beginAtZero: true,
                    ticks: {
                        color: "#94a3b8",
                        font: { size: 10 },
                        callback: (value) => `₱${value}k`,
                    },
                    grid: { display: false },
                    border: { display: false },
                },
            },
            plugins: {
                legend: {
                    display: true,
                    position: "bottom",
                    labels: {
                        color: "#94a3b8",
                        usePointStyle: true,
                        boxWidth: 8,
                    },
                },
                tooltip: {
                    callbacks: {
                        label: (context) =>
                            context.dataset.label === "Net Worth / Net Value"
                                ? `Net Value: ₱${Math.round(context.parsed.y * 1000).toLocaleString()}`
                                : `${context.dataset.label}: ${context.parsed.y}`,
                    },
                },
            },
        }),
        [visibleHistory],
    );
    const combinedMembers = useMemo(() => {
        const backendRows = (members || [])
            .filter((member) => member.member_id)
            .map((member) => ({
                ...member,
                segment: member.days_inactive >= 14 ? "inactive" : "staying",
                risk:
                    member.days_inactive >= 30
                        ? "High"
                        : member.days_inactive >= 14
                          ? "Medium"
                          : "Low",
                exit_date: null,
                exit_reason: null,
                net_value: Number(member.membership_value ?? 2400),
                campaign:
                    member.days_inactive >= 14
                        ? "14-Day Comeback"
                        : "Loyalty Reward",
            }));
        return [...CHURN_MOCK, ...backendRows];
    }, [members]);

    const filteredMembers = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        const rows = combinedMembers
            .filter((member) => member.segment === segment)
            .filter(
                (member) =>
                    !query || member.full_name?.toLowerCase().includes(query),
            )
            .filter(
                (member) =>
                    planFilter === "All plans" ||
                    member.plan_name === planFilter,
            )
            .filter(
                (member) =>
                    riskFilter === "All risks" || member.risk === riskFilter,
            )
            .filter(
                (member) =>
                    reasonFilter === "All reasons" ||
                    member.exit_reason === reasonFilter,
            );
        return [...rows].sort((a, b) => {
            const aValue = a[sortKey] ?? "";
            const bValue = b[sortKey] ?? "";
            const result =
                typeof aValue === "number"
                    ? aValue - bValue
                    : String(aValue).localeCompare(String(bValue));
            return sortDirection === "asc" ? result : -result;
        });
    }, [
        combinedMembers,
        segment,
        searchQuery,
        planFilter,
        riskFilter,
        reasonFilter,
        sortKey,
        sortDirection,
    ]);

    const changeSort = (key) => {
        if (sortKey === key)
            setSortDirection((value) => (value === "asc" ? "desc" : "asc"));
        else {
            setSortKey(key);
            setSortDirection("asc");
        }
    };

    const chartData = useMemo(
        () => ({
            labels: (trend || []).map((item) => item.label),
            datasets: [
                {
                    label: "Returning Members",
                    data: (trend || []).map(
                        (item) => item.returning_members ?? 0,
                    ),
                    backgroundColor: "#10b981",
                    borderRadius: 4,
                    barPercentage: 0.6,
                    categoryPercentage: 0.4,
                },
                {
                    label: "Total Visits",
                    data: (trend || []).map((item) => item.visits),
                    backgroundColor: "#38bdf8",
                    borderRadius: 4,
                    barPercentage: 0.6,
                    categoryPercentage: 0.4,
                },
            ],
        }),
        [trend],
    );
    const chartOptions = useMemo(() => {
        const options = buildBarOptions({ count: 12 });
        return {
            ...options,
            scales: {
                ...options.scales,
                x: {
                    ...options.scales.x,
                    ticks: {
                        ...options.scales.x.ticks,
                        font: { size: 11, family: "Inter, sans-serif" },
                    },
                },
                y: { ...options.scales.y, display: false },
            },
        };
    }, []);

    return (
        <>
            {error && <InlineError error={error} />}
            <div className="d-flex flex-column mb-4" data-aos="fade-down">
                <h1 className={styles.pageTitle}>Churn Analytics</h1>
                <p className={styles.pageDesc}>
                    Track members who stopped visiting and send friendly email
                    reminders
                </p>
            </div>

            <div className={styles.controlBar} data-aos="fade-down">
                <div className={styles.controlGroup}>
                    <label>Time / Historical period</label>
                    <select
                        value={periodFilter}
                        onChange={(event) => {
                            setPeriodFilter(event.target.value);
                            setPage(1);
                        }}
                    >
                        <option value="day">Day</option>
                        <option value="week">Weekly</option>
                        <option value="month">Month</option>
                        <option value="3 months">3 Months</option>
                        <option value="6 months">6 Months</option>
                        <option value="1 year">1 Year</option>
                    </select>
                </div>
            </div>

            {loading ? (
                <SkeletonKpiCards
                    labels={[
                        "Members Visited This Month",
                        "Inactive Members (>14 Days)",
                        "Memberships Ending Soon",
                        "Renewed This Month",
                    ]}
                    icons={[
                        "fa-circle-check",
                        "fa-stopwatch",
                        "fa-calendar-xmark",
                        "fa-rotate",
                    ]}
                />
            ) : (
                <div className="row g-3 mb-4 fm-fade-in">
                    <div className="col-12 col-sm-6 col-xl-3">
                        <div className={styles.kpiCard}>
                            <div className={styles.kpiHeader}>
                                <span>Churn Rate</span>
                                <div className={styles.iconBoxPrimary}>
                                    <i className="fa-regular fa-circle-check"></i>
                                </div>
                            </div>
                            <h3 className={styles.kpiValue}>
                                {loading ? "..." : `${churnRate}%`}
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiPositive}>
                                    <i className="fa-solid fa-arrow-trend-down"></i>{" "}
                                    {granularity} period
                                </span>
                                <span className={styles.kpiSub}>
                                    Historical average
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="col-12 col-sm-6 col-xl-3">
                        <div className={styles.kpiCard}>
                            <div className={styles.kpiHeader}>
                                <span>Retention Rate</span>
                                <div className={styles.iconBoxWarning}>
                                    <i className="fa-solid fa-stopwatch"></i>
                                </div>
                            </div>
                            <h3 className={styles.kpiValue}>
                                {loading ? "..." : `${retentionRate}%`}
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiWarning}>
                                    Retained members
                                </span>
                                <span className={styles.kpiSub}>
                                    {historicalRange}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="col-12 col-sm-6 col-xl-3">
                        <div className={styles.kpiCard}>
                            <div className={styles.kpiHeader}>
                                <span>At-Risk Members</span>
                                <div className={styles.iconBoxDanger}>
                                    <i className="fa-regular fa-calendar-xmark"></i>
                                </div>
                            </div>
                            <h3 className={styles.kpiValue}>
                                {loading ? "..." : atRiskCount}{" "}
                                <span className={styles.kpiValueUnit}>
                                    members
                                </span>
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiDanger}>
                                    {granularity} re-engagement
                                </span>
                                <span className={styles.kpiSub}>
                                    Machine Learning risk score
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="col-12 col-sm-6 col-xl-3">
                        <div className={styles.kpiCard}>
                            <div className={styles.kpiHeader}>
                                <span>Net Worth / Net Value Impact</span>
                                <div className={styles.iconBoxSuccess}>
                                    <i className="fa-solid fa-rotate"></i>
                                </div>
                            </div>
                            <h3 className={styles.kpiValue}>
                                ₱
                                {loading
                                    ? "..."
                                    : netWorthImpact.toLocaleString()}
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiPositive}>
                                    <i className="fa-solid fa-arrow-trend-up"></i>{" "}
                                    Net value at risk
                                </span>
                                <span className={styles.kpiSub}>
                                    {historicalRange}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            <div className="row mb-4">
                <div className="col-12" data-aos="fade-up" data-aos-delay="100">
                    <div className={styles.chartCard}>
                        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3">
                            <div>
                                <h4 className={styles.panelTitle}>
                                    Member Visits Over Time (Last 6 Months)
                                </h4>
                                <p className={styles.panelDesc}>
                                    Monthly gym visits count showing consistent
                                    attendance and healthy community retention
                                </p>
                            </div>
                            <div className="d-flex align-items-center gap-4 flex-wrap">
                                <span className={styles.chartLegend}>
                                    <span className={styles.dotPrimary}></span>{" "}
                                    Total Visits
                                </span>
                                <span className={styles.chartLegend}>
                                    <span className={styles.dotSuccess}></span>{" "}
                                    Returning Members
                                </span>
                                <div className={styles.retentionBadge}>
                                    Simple Retention: 91% Avg
                                </div>
                            </div>
                        </div>

                        <div className={styles.chartWrapper}>
                            {loading ? (
                                <SkeletonChart height={300} />
                            ) : (
                                <Bar data={chartData} options={chartOptions} />
                            )}
                        </div>

                        <div
                            className="d-flex justify-content-between align-items-center mt-4 pt-3 border-top border-secondary text-secondary"
                            style={{ fontSize: "0.8rem" }}
                        >
                            <span>
                                Attendance trend from recorded check-ins
                            </span>
                            <span>Last synced: Today, 3:15 PM</span>
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-3 mb-4" data-aos="fade-up">
                <div className="col-12">
                    <div className={styles.chartCard}>
                        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-3 gap-3">
                            <div>
                                <h4 className={styles.panelTitle}>
                                    Monthly Churn Rate
                                </h4>
                                <p className={styles.panelDesc}>
                                    Historical customer loss trend for the
                                    selected period
                                </p>
                            </div>
                            <span className={styles.retentionBadge}>
                                {churnRate}% current churn
                            </span>
                        </div>
                        <div className={styles.chartWrapper}>
                            {loading ? (
                                <SkeletonChart height={300} />
                            ) : (
                                <Line
                                    data={lineChartData}
                                    options={lineOptions}
                                />
                            )}
                        </div>
                    </div>
                </div>
                <div className="col-12 col-xl-7">
                    <div className={styles.chartCard}>
                        <h4 className={styles.panelTitle}>
                            New vs. Lost Members
                        </h4>
                        <p className={styles.panelDesc}>
                            Member volume compared with net worth / net value
                            impact
                        </p>
                        <div className={styles.chartWrapper}>
                            {loading ? (
                                <SkeletonChart height={300} />
                            ) : (
                                <Bar
                                    data={groupedChartData}
                                    options={groupedOptions}
                                />
                            )}
                        </div>
                    </div>
                </div>
                <div className="col-12 col-xl-5">
                    <div className={styles.chartCard}>
                        <h4 className={styles.panelTitle}>
                            Monthly Lost Members
                        </h4>
                        <p className={styles.panelDesc}>
                            Nawalan / members lost by period
                        </p>
                        <div className={styles.lostTrend}>
                            {visibleHistory.map((item) => (
                                <div
                                    className={styles.lostBarRow}
                                    key={item.label}
                                >
                                    <span>{item.label}</span>
                                    <div>
                                        <i
                                            style={{
                                                width: `${Math.max(8, item.lostMembers * 3)}%`,
                                            }}
                                        ></i>
                                    </div>
                                    <strong>{item.lostMembers}</strong>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            <div className="d-flex flex-column mb-3" data-aos="fade-up">
                <h4 className={styles.panelTitle}>
                    Predictive &amp; Machine Learning Insights
                </h4>
                <p className={styles.panelDesc}>
                    Risk tiers and drivers based on visit frequency, plan
                    expiry, and payment activity
                </p>
            </div>
            <div className="row g-3 mb-4">
                {[
                    {
                        name: "Mika Santos",
                        score: 91,
                        tier: "Critical",
                        icon: "fa-fire",
                        reasons: [
                            "No visit in 6 days",
                            "Plan expires in 4 days",
                            "Payment follow-up due",
                        ],
                        campaign: "Urgent renewal bundle",
                    },
                    {
                        name: "Jerome Cruz",
                        score: 84,
                        tier: "High",
                        icon: "fa-triangle-exclamation",
                        reasons: [
                            "Payment lapse",
                            "Visit frequency down 42%",
                            "Expiring plan",
                        ],
                        campaign: "Flexible payment plan",
                    },
                    {
                        name: "Andrea Reyes",
                        score: 68,
                        tier: "Medium",
                        icon: "fa-chart-line",
                        reasons: ["Low visit frequency", "Inactive 20 days"],
                        campaign: "Class Pass Re-entry",
                    },
                ].map((risk, index) => (
                    <div
                        className="col-12 col-lg-4"
                        key={risk.name}
                        data-aos="fade-up"
                        data-aos-delay={(index + 1) * 100}
                    >
                        <div className={styles.riskCard}>
                            <div className="d-flex justify-content-between align-items-start">
                                <div>
                                    <span
                                        className={
                                            risk.tier === "Critical"
                                                ? styles.riskCritical
                                                : risk.tier === "High"
                                                  ? styles.riskHigh
                                                  : styles.riskMedium
                                        }
                                    >
                                        {risk.tier} risk
                                    </span>
                                    <h5 className={styles.riskName}>
                                        {risk.name}
                                    </h5>
                                </div>
                                <div className={styles.riskScore}>
                                    <i className={`fa-solid ${risk.icon}`}></i>
                                    <strong>{risk.score}</strong>
                                </div>
                            </div>
                            <ul className={styles.riskSignals}>
                                {risk.reasons.map((reason) => (
                                    <li key={reason}>{reason}</li>
                                ))}
                            </ul>
                            <button
                                className={styles.btnActionOutline}
                                type="button"
                                onClick={() =>
                                    toast.success(
                                        `${risk.campaign} triggered for ${risk.name}.`,
                                    )
                                }
                            >
                                <i className="fa-solid fa-bullhorn"></i> Trigger{" "}
                                {risk.campaign}
                            </button>
                        </div>
                    </div>
                ))}
            </div>

            <div className="row g-3 mb-4">
                <div className="col-12 col-xl-7">
                    <div className={styles.chartCard}>
                        <h4 className={styles.panelTitle}>
                            Cohort Retention Heatmap
                        </h4>
                        <p className={styles.panelDesc}>
                            Retention percentage across signup cohorts and
                            follow-up periods
                        </p>
                        <div className={styles.heatmapScroll}>
                            <div className={styles.heatmap}>
                                <div></div>
                                {[
                                    "Month 0",
                                    "Month 1",
                                    "Month 2",
                                    "Month 3",
                                    "Month 4",
                                    "Month 5",
                                ].map((label) => (
                                    <strong key={label}>{label}</strong>
                                ))}
                                {COHORTS.map((cohort) => (
                                    <div
                                        className={styles.heatmapRow}
                                        key={cohort.label}
                                    >
                                        <strong>{cohort.label}</strong>
                                        {cohort.values.map((value, index) => (
                                            <span
                                                key={`${cohort.label}-${index}`}
                                                className={
                                                    value == null
                                                        ? styles.heatmapEmpty
                                                        : styles.heatmapCell
                                                }
                                                style={
                                                    value != null
                                                        ? {
                                                              background: `rgba(16, 185, 129, ${0.16 + ((value - 70) / 38) * 0.7})`,
                                                          }
                                                        : undefined
                                                }
                                            >
                                                {value != null
                                                    ? `${value}%`
                                                    : "-"}
                                            </span>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col-12 col-xl-5">
                    <div className={styles.chartCard}>
                        <h4 className={styles.panelTitle}>
                            Why Members Left / Didn't Renew
                        </h4>
                        <p className={styles.panelDesc}>
                            Most common recorded exit reasons
                        </p>
                        <div className={styles.reasonBars}>
                            {EXIT_REASONS.map((reason) => (
                                <div key={reason.label}>
                                    <div>
                                        <span>{reason.label}</span>
                                        <strong>{reason.value}%</strong>
                                    </div>
                                    <div>
                                        <i
                                            style={{
                                                width: `${reason.value * 2.2}%`,
                                            }}
                                        ></i>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            <div className="row">
                <div className="col-12" data-aos="fade-up" data-aos-delay="200">
                    <div className={styles.panelCard}>
                        <div className="d-flex flex-column flex-xl-row justify-content-between align-items-xl-center mb-4 gap-3">
                            <div>
                                <div className="d-flex align-items-center gap-3">
                                    <h4 className={styles.panelTitle}>
                                        Members Who Haven't Visited in 14+ Days
                                    </h4>
                                    <span className={styles.totalBadge}>
                                        {stats?.inactive14 ?? "..."} Total
                                    </span>
                                </div>
                                <p className={styles.panelDesc}>
                                    Send a quick, friendly touchpoint so members
                                    feel remembered and encouraged to come back
                                </p>
                            </div>
                            <div className={styles.defaultPrompt}>
                                <i className="fa-regular fa-envelope text-primary"></i>
                                {isEditingPrompt ? (
                                    <div className="d-flex align-items-center gap-2 flex-grow-1">
                                        <input
                                            type="text"
                                            className={styles.promptInput}
                                            value={promptText}
                                            onChange={(e) =>
                                                setPromptText(e.target.value)
                                            }
                                            autoFocus
                                        />
                                        <button
                                            className={styles.btnSavePrompt}
                                            onClick={async () => {
                                                try {
                                                    await api(
                                                        "/admin/settings",
                                                        {
                                                            method: "PATCH",
                                                            body: {
                                                                churn_reminder_message:
                                                                    promptText,
                                                            },
                                                        },
                                                    );
                                                    setIsEditingPrompt(false);
                                                    toast.success(
                                                        "Reminder prompt saved.",
                                                    );
                                                } catch (err) {
                                                    toast.error(
                                                        toastError(err),
                                                    );
                                                }
                                            }}
                                        >
                                            Save
                                        </button>
                                    </div>
                                ) : (
                                    <div className="d-flex align-items-center justify-content-between w-100 gap-3">
                                        <span>
                                            Default prompt:{" "}
                                            <em className="text-white">
                                                "{promptText}"
                                            </em>
                                        </span>
                                        <button
                                            className={styles.btnEditPrompt}
                                            onClick={() =>
                                                setIsEditingPrompt(true)
                                            }
                                        >
                                            <i className="fa-solid fa-pen"></i>
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className={styles.segmentTabs}>
                            <button
                                className={
                                    segment === "churned"
                                        ? styles.segmentActive
                                        : ""
                                }
                                type="button"
                                onClick={() => {
                                    setSegment("churned");
                                    setPage(1);
                                }}
                            >
                                Churned / Did Not Renew
                            </button>
                            <button
                                className={
                                    segment === "staying"
                                        ? styles.segmentActive
                                        : ""
                                }
                                type="button"
                                onClick={() => {
                                    setSegment("staying");
                                    setPage(1);
                                }}
                            >
                                Staying
                            </button>
                            <button
                                className={
                                    segment === "inactive"
                                        ? styles.segmentActive
                                        : ""
                                }
                                type="button"
                                onClick={() => {
                                    setSegment("inactive");
                                    setPage(1);
                                }}
                            >
                                Inactive
                            </button>
                        </div>
                        <div className={styles.memberFilters}>
                            <input
                                type="search"
                                placeholder="Search member..."
                                value={searchQuery}
                                onChange={(event) => {
                                    setSearchQuery(event.target.value);
                                    setPage(1);
                                }}
                            />
                            <select
                                value={planFilter}
                                onChange={(event) =>
                                    setPlanFilter(event.target.value)
                                }
                            >
                                <option>All plans</option>
                                <option>Premium 12 Months</option>
                                <option>Monthly Unlimited</option>
                                <option>Student 6 Months</option>
                            </select>
                            <select
                                value={riskFilter}
                                onChange={(event) =>
                                    setRiskFilter(event.target.value)
                                }
                            >
                                <option>All risks</option>
                                <option>High</option>
                                <option>Medium</option>
                                <option>Low</option>
                            </select>
                            {segment === "churned" && (
                                <select
                                    value={reasonFilter}
                                    onChange={(event) =>
                                        setReasonFilter(event.target.value)
                                    }
                                >
                                    <option>All reasons</option>
                                    {EXIT_REASONS.map((reason) => (
                                        <option key={reason.label}>
                                            {reason.label}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>

                        {loading ? (
                            <SkeletonTable
                                rows={4}
                                cols={7}
                                headers={[
                                    "Member name",
                                    "Membership plan",
                                    "Exit date",
                                    "Exit reason",
                                    "Risk",
                                    "Win-back action",
                                    "Sort",
                                ]}
                                cellTypes={[
                                    "text",
                                    "badge",
                                    "text",
                                    "badge",
                                    "badge",
                                    "action",
                                    "text",
                                ]}
                            />
                        ) : (
                            <div className="table-responsive fm-fade-in">
                                <table
                                    className={`table ${styles.customTable}`}
                                >
                                    <thead>
                                        <tr>
                                            <th
                                                onClick={() =>
                                                    changeSort("full_name")
                                                }
                                                role="button"
                                            >
                                                MEMBER NAME{" "}
                                                {sortKey === "full_name"
                                                    ? sortDirection === "asc"
                                                        ? "↑"
                                                        : "↓"
                                                    : ""}
                                            </th>
                                            <th
                                                onClick={() =>
                                                    changeSort("plan_name")
                                                }
                                                role="button"
                                            >
                                                MEMBERSHIP PLAN{" "}
                                                {sortKey === "plan_name"
                                                    ? sortDirection === "asc"
                                                        ? "↑"
                                                        : "↓"
                                                    : ""}
                                            </th>
                                            <th
                                                onClick={() =>
                                                    changeSort("exit_date")
                                                }
                                                role="button"
                                            >
                                                {segment === "churned"
                                                    ? "EXIT DATE"
                                                    : "LAST VISITED"}{" "}
                                                {sortKey === "exit_date"
                                                    ? sortDirection === "asc"
                                                        ? "↑"
                                                        : "↓"
                                                    : ""}
                                            </th>
                                            <th
                                                onClick={() =>
                                                    changeSort("exit_reason")
                                                }
                                                role="button"
                                            >
                                                EXIT / STATUS REASON
                                            </th>
                                            <th
                                                onClick={() =>
                                                    changeSort("risk")
                                                }
                                                role="button"
                                            >
                                                RISK
                                            </th>
                                            <th>WIN-BACK / ACTION</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredMembers
                                            .slice((page - 1) * 10, page * 10)
                                            .map((member, index) => (
                                                <tr key={member.member_id}>
                                                    <td>
                                                        <div className="d-flex align-items-center gap-3">
                                                            <div
                                                                className={
                                                                    index % 2
                                                                        ? styles.avatarSecondary
                                                                        : styles.avatar
                                                                }
                                                            >
                                                                {(
                                                                    member.full_name ||
                                                                    "Member"
                                                                )
                                                                    .split(" ")
                                                                    .map(
                                                                        (
                                                                            part,
                                                                        ) =>
                                                                            part[0],
                                                                    )
                                                                    .join("")
                                                                    .slice(
                                                                        0,
                                                                        2,
                                                                    )}
                                                            </div>
                                                            <div>
                                                                <strong className="d-block text-white mb-1">
                                                                    {member.full_name ||
                                                                        "Member"}
                                                                </strong>
                                                                <span
                                                                    className={
                                                                        styles.memberSince
                                                                    }
                                                                >
                                                                    {segment ===
                                                                    "churned"
                                                                        ? "Former member"
                                                                        : segment ===
                                                                            "inactive"
                                                                          ? "Inactive member"
                                                                          : "Active member"}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <span
                                                            className={
                                                                styles.planBadgeOutline
                                                            }
                                                        >
                                                            {member.plan_name ||
                                                                "Membership"}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        {segment === "churned"
                                                            ? member.exit_date
                                                                ? new Date(
                                                                      `${member.exit_date}T00:00:00`,
                                                                  ).toLocaleDateString()
                                                                : "—"
                                                            : member.last_visit_date
                                                              ? new Date(
                                                                    `${member.last_visit_date}T00:00:00`,
                                                                ).toLocaleDateString()
                                                              : "No visit recorded"}
                                                    </td>
                                                    <td>
                                                        <span
                                                            className={
                                                                member.exit_reason
                                                                    ? styles.badgeWarning
                                                                    : styles.planBadgeOutline
                                                            }
                                                        >
                                                            {member.exit_reason ||
                                                                (segment ===
                                                                "staying"
                                                                    ? "Recently active"
                                                                    : "No recent visit")}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        <span
                                                            className={
                                                                member.risk ===
                                                                "High"
                                                                    ? styles.badgeDanger
                                                                    : member.risk ===
                                                                        "Medium"
                                                                      ? styles.badgeWarning
                                                                      : styles.planBadgePrimary
                                                            }
                                                        >
                                                            {member.risk}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        <button
                                                            className={
                                                                styles.btnActionOutline
                                                            }
                                                            disabled={
                                                                sending ===
                                                                member.member_id
                                                            }
                                                            onClick={async () => {
                                                                if (
                                                                    String(
                                                                        member.member_id,
                                                                    ).startsWith(
                                                                        "mock-",
                                                                    )
                                                                ) {
                                                                    toast.success(
                                                                        `${member.campaign} triggered for ${member.full_name}.`,
                                                                    );
                                                                    return;
                                                                }
                                                                setSending(
                                                                    member.member_id,
                                                                );
                                                                try {
                                                                    await api(
                                                                        `/admin/churn/${member.member_id}/reminder`,
                                                                        {
                                                                            method: "POST",
                                                                            body: {
                                                                                message:
                                                                                    promptText,
                                                                            },
                                                                        },
                                                                    );
                                                                    toast.success(
                                                                        `Reminder queued for ${member.full_name}`,
                                                                    );
                                                                } catch (err) {
                                                                    toast.error(
                                                                        toastError(
                                                                            err,
                                                                        ),
                                                                    );
                                                                } finally {
                                                                    setSending(
                                                                        "",
                                                                    );
                                                                }
                                                            }}
                                                        >
                                                            <i className="fa-regular fa-bullhorn"></i>{" "}
                                                            {member.campaign}
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        <div className="d-flex flex-column flex-sm-row justify-content-between align-items-center mt-4">
                            <span
                                className="text-secondary"
                                style={{ fontSize: "0.85rem" }}
                            >
                                Showing{" "}
                                {filteredMembers.length
                                    ? Math.min(
                                          10,
                                          filteredMembers.length -
                                              (page - 1) * 10,
                                      )
                                    : 0}{" "}
                                of {filteredMembers.length} {segment} members
                            </span>
                            <div className="d-flex gap-2 mt-3 mt-sm-0">
                                <button
                                    className={styles.pageBtnText}
                                    disabled={page === 1}
                                    onClick={() =>
                                        setPage((value) => value - 1)
                                    }
                                >
                                    Previous
                                </button>
                                <button className={styles.pageBtnText}>
                                    Page {page}
                                </button>
                                <button
                                    className={styles.pageBtnTextActive}
                                    disabled={
                                        page * 10 >= filteredMembers.length
                                    }
                                    onClick={() =>
                                        setPage((value) => value + 1)
                                    }
                                >
                                    Next
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div className={styles.predictiveSection}>
                <AdminPredictiveAnalytics />
            </div>
        </>
    );
}
