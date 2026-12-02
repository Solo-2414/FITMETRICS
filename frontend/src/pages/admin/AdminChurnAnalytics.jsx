import { Bar, Line } from "react-chartjs-2";
import { useEffect, useMemo, useState } from "react";
import styles from "./AdminChurnAnalytics.module.css";
import InlineError from "../../components/ui/InlineError";
import { api } from "../../lib/api";
import { formatManilaDate } from "../../lib/formatters";
import { buildBarOptions } from "../../lib/chartDefaults";
import {
    SkeletonChart,
    SkeletonKpiCards,
    SkeletonTable,
} from "../../components/ui/Skeleton";
import { toastError, useToast } from "../../components/ui/toast/useToast";
import AdminPredictiveAnalytics from "./AdminPredictiveAnalytics";

export default function AdminChurnAnalytics() {
    const [promptText, setPromptText] = useState(
        "We miss you at Analyn's Gym! Come get your workout in today.",
    );
    const [isEditingPrompt, setIsEditingPrompt] = useState(false);
    const [members, setMembers] = useState([]);
    const [stats, setStats] = useState(null);
    const [trend, setTrend] = useState([]);
    const [history, setHistory] = useState([]);
    const [cohorts, setCohorts] = useState([]);
    const [exitReasons, setExitReasons] = useState([]);
    const [loadedAt, setLoadedAt] = useState(null);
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
                setHistory(result.history || []);
                setCohorts(result.cohorts || []);
                setExitReasons(result.exitReasons || []);
                setLoadedAt(result.loadedAt || null);
                if (result.reminderMessage)
                    setPromptText(result.reminderMessage);
            })
            .catch((err) => setError(err.message))
            .finally(() => setLoading(false));
    }, []);
    const rangeCount =
        periodFilter === "3 months"
            ? 3
            : periodFilter === "6 months"
              ? 6
              : periodFilter === "1 year"
                ? 12
                : 6;
    const visibleHistory = useMemo(() => {
        return history.slice(-rangeCount);
    }, [history, rangeCount]);

    const churnRate = stats?.churnRate;
    const retentionRate = churnRate == null ? null : Number((100 - churnRate).toFixed(1));
    const atRiskCount = stats?.inactive14 ?? 0;

    const lineChartData = useMemo(
        () => ({
            labels: visibleHistory.map((item) => item.label),
            datasets: [
                {
                    label: "Monthly Churn Rate",
                    data: visibleHistory.map((item) =>
                        item.churnRate,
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
        [visibleHistory],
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
                    max: 100,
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
                            `${context.dataset.label}: ${context.parsed.y}`,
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
            }));
        return backendRows;
    }, [members]);

    const dateSortKey = segment === "churned" ? "exit_date" : "last_visit_date";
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
            const aValue = a[sortKey];
            const bValue = b[sortKey];
            const aMissing =
                aValue === null || aValue === undefined || aValue === "";
            const bMissing =
                bValue === null || bValue === undefined || bValue === "";
            if (aMissing && bMissing) return 0;
            if (aMissing) return 1;
            if (bMissing) return -1;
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
            setSortDirection(
                key === "exit_date" || key === "last_visit_date"
                    ? "desc"
                    : "asc",
            );
        }
    };

    const selectSegment = (value) => {
        setSegment(value);
        setSortKey(value === "churned" ? "exit_date" : "last_visit_date");
        setSortDirection("desc");
        setPage(1);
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
                                {loading
                                    ? "..."
                                    : churnRate == null
                                      ? "—"
                                      : `${churnRate}%`}
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiPositive}>
                                    <i className="fa-solid fa-arrow-trend-down"></i>{" "}
                                    Current month to date
                                </span>
                                <span className={styles.kpiSub}>
                                    Current month to date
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
                                {loading
                                    ? "..."
                                    : retentionRate == null
                                      ? "—"
                                      : `${retentionRate}%`}
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiWarning}>
                                    Retained members
                                </span>
                                <span className={styles.kpiSub}>
                                    Current month to date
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
                                    Current risk assessment
                                </span>
                                <span className={styles.kpiSub}>
                                    Based on attendance and expiry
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
                                {loading ? "..." : "—"}
                            </h3>
                            <div className="d-flex justify-content-between align-items-center mt-2">
                                <span className={styles.kpiPositive}>
                                    <i className="fa-solid fa-arrow-trend-up"></i>{" "}
                                    No verified revenue-impact data
                                </span>
                                <span className={styles.kpiSub}>
                                    Unavailable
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
                                    {retentionRate == null
                                        ? "Retention: —"
                                        : `Retention: ${retentionRate}%`}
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
                            <span>
                                Last synced:{" "}
                                {loadedAt
                                    ? new Intl.DateTimeFormat("en-PH", {
                                          timeZone: "Asia/Manila",
                                          dateStyle: "medium",
                                          timeStyle: "short",
                                      }).format(new Date(loadedAt))
                                    : "—"}
                            </span>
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
                                {churnRate == null ? "—" : `${churnRate}%`} current churn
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
                            New and lost member counts by month
                        </p>
                        <div className={styles.chartWrapper}>
                            {loading ? (
                                <SkeletonChart height={300} />
                            ) : !visibleHistory.length ? (
                                <p className="text-secondary">
                                    No membership history is available for this period.
                                </p>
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
                            Members whose latest membership ended without renewal
                        </p>
                        <div className={styles.lostTrend}>
                            {!loading && !visibleHistory.length && (
                                <p className="text-secondary">
                                    No membership history is available for this period.
                                </p>
                            )}
                            {visibleHistory.map((item) => (
                                <div
                                    className={styles.lostBarRow}
                                    key={item.label}
                                >
                                    <span>{item.label}</span>
                                    <div>
                                        <i
                                            style={{
                                                width: `${Math.min(100, item.lostMembers * 3)}%`,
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
                                {cohorts.map((cohort) => (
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
                                                              background: `rgba(16, 185, 129, ${0.16 + (value / 100) * 0.7})`,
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
                                {!loading && !cohorts.length && (
                                    <p className="text-secondary">
                                        No membership cohorts are available.
                                    </p>
                                )}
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
                            Recorded reasons from membership records
                        </p>
                        <div className={styles.reasonBars}>
                            {exitReasons.map((reason) => (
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
                            {!loading && !exitReasons.length && (
                                <p className="text-secondary mb-0">
                                    Exit reasons are not collected in the current membership records.
                                </p>
                            )}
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
                                        Members Who Haven't Visited within 14
                                        Days or More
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
                                onClick={() => selectSegment("churned")}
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
                                onClick={() => selectSegment("staying")}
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
                                onClick={() => selectSegment("inactive")}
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
                                <option value="Weekly Pass">Weekly</option>
                                <option value="Two Weeks Pass">2-Week Pass</option>
                                <option value="Monthly Regular">Monthly</option>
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
                                    {exitReasons.map((reason) => (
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
                                                    changeSort(dateSortKey)
                                                }
                                                role="button"
                                            >
                                                {segment === "churned"
                                                    ? "EXIT DATE"
                                                    : "LAST VISITED"}{" "}
                                                {sortKey === dateSortKey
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
                                                                ? formatManilaDate(
                                                                      member.exit_date,
                                                                  )
                                                                : "—"
                                                            : member.last_visit_date
                                                              ? formatManilaDate(
                                                                    member.last_visit_date,
                                                                )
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
                                                            Send reminder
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
