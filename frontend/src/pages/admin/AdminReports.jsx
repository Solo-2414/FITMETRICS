import { useCallback, useEffect, useMemo, useState } from "react";
import { Doughnut, Line } from "react-chartjs-2";
import styles from "./AdminReports.module.css";
import InlineError from "../../components/ui/InlineError";
import { api, downloadApi } from "../../lib/api";
import { SkeletonKpiCards, SkeletonTable } from "../../components/ui/Skeleton";
import { buildBarOptions, CHART_COLORS } from "../../lib/chartDefaults";
import { toastError, useToast } from "../../components/ui/toast/useToast";
import { today } from "../../lib/dates";

const formatReportDate = (value) => new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
}).format(new Date(`${value}T12:00:00+08:00`));

export default function AdminReports() {
    const [downloads, setDownloads] = useState([]);
    const [plans, setPlans] = useState([]);
    const [error, setError] = useState("");
    const [generating, setGenerating] = useState(false);
    const [summary, setSummary] = useState(null);
    const [month, setMonth] = useState(() => today().slice(0, 7));
    const [plan, setPlan] = useState("all");
    const [shift, setShift] = useState("all");
    const [loadedAt, setLoadedAt] = useState(null);
    const [timeGranularity, setTimeGranularity] = useState("Month");
    const [category, setCategory] = useState("All Categories");
    const [statusFilter, setStatusFilter] = useState("All Statuses");
    const [searchQuery, setSearchQuery] = useState("");
    const [sortKey, setSortKey] = useState("date");
    const [sortDirection, setSortDirection] = useState("desc");
    const [reportPage, setReportPage] = useState(1);
    const reportPageSize = 10;
    const [customStart, setCustomStart] = useState(() => `${today().slice(0, 7)}-01`);
    const [customEnd, setCustomEnd] = useState(() => today());
    const [showSelectiveExport, setShowSelectiveExport] = useState(false);
    const [selectedSections, setSelectedSections] = useState({
        sales: true,
        membership: true,
        attendance: true,
        inactive: true,
    });
    const [auditSearch, setAuditSearch] = useState("");
    const [auditFormat, setAuditFormat] = useState("all");
    const [auditPage, setAuditPage] = useState(1);
    const [auditPageSize, setAuditPageSize] = useState(10);
    const toast = useToast();
    const months = useMemo(() => {
        const [year, monthNumber] = today().slice(0, 7).split("-").map(Number);
        const formatter = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", month: "long", year: "numeric" });
        return Array.from({ length: 12 }, (_, index) => {
            const date = new Date(Date.UTC(year, monthNumber - 1 - index, 1));
            const value = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
            return { value, label: formatter.format(date) };
        });
    }, []);
    const period = useMemo(() => {
        const [year, monthNumber] = month.split("-").map(Number);
        const end = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
        return { start: `${month}-01`, end };
    }, [month]);
    const fetchData = useCallback(async () => {
        const query = new URLSearchParams({ start: period.start, end: period.end, plan, shift });
        return Promise.all([
            api("/admin/reports"),
            api(`/admin/reports/summary?${query}`),
            api("/membership-plans"),
        ]);
    }, [period.end, period.start, plan, shift]);
    useEffect(() => {
        let active = true;
        const synchronize = () => fetchData().then(([reportData, summaryData, planData]) => {
            if (!active) return;
            setDownloads(reportData.downloads || []);
            setSummary(summaryData);
            setLoadedAt(summaryData.loadedAt);
            setPlans(planData || []);
            setError("");
        }).catch((err) => {
            if (active) setError(err.message);
        });
        synchronize();
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible" && navigator.onLine) synchronize();
        }, 60000);
        return () => {
            active = false;
            window.clearInterval(timer);
        };
    }, [fetchData]);
    const generate = async (type) => {
        setGenerating(true);
        try {
            await api("/admin/reports", { method: "POST", body: { report_type: type, start: period.start, end: period.end, filters: { plan, shift } } });
            const [reportData, summaryData] = await fetchData();
            setDownloads(reportData.downloads || []);
            setSummary(summaryData);
            setLoadedAt(summaryData.loadedAt);
            toast.success("Report summary generated.");
        } catch (err) {
            toast.error(toastError(err));
        } finally { setGenerating(false); }
    };
    const exportReport = async (type, format) => {
        setError("");
        try {
            const query = new URLSearchParams({ type, format, start: period.start, end: period.end, plan, shift });
            const { blob, filename } = await downloadApi(`/admin/reports/export?${query}`);
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = filename || `fitmetrics-${type}-${period.start}-to-${period.end}.${format}`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
            const [reportData] = await fetchData();
            setDownloads(reportData.downloads || []);
            toast.success(`${type.toUpperCase()} ${format.toUpperCase()} export downloaded.`);
        } catch (err) { toast.error(toastError(err)); }
    };
    const revenue = summary?.revenue || {};
    const attendance = summary?.attendance || {};
    const members = summary?.members || {};
    const money = (value) => Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const periodLabel = timeGranularity === "Custom Range"
        ? `${customStart} to ${customEnd}`
        : timeGranularity === "Day"
            ? "Today"
            : timeGranularity === "Week"
                ? "This Week"
                : timeGranularity === "Month"
                    ? month
                    : "This Year";

    const reportRows = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        const categoryByType = {
            sales: "Sales & Revenue",
            collections: "Sales & Revenue",
            attendance: "Attendance & Check-Ins",
            members: "Membership & Plans",
        };
        const reportNames = {
            sales: "Sales Summary",
            collections: "Collections Log",
            attendance: "Attendance Summary",
            members: "Member Status List",
        };
        const rows = downloads.map((download) => {
            const planId = download.filters?.plan;
            return {
                id: download.id,
                date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date(download.created_at)),
                category: categoryByType[download.report_type] || "Other",
                report: reportNames[download.report_type] || String(download.report_type || "Report"),
                plan: plans.find((item) => item.id === planId)?.name || (planId === "walk-ins" ? "Walk-ins" : "All Plans"),
                status: "Generated",
                amount: null,
                count: null,
                format: String(download.format || "").toUpperCase(),
            };
        })
            .filter((row) => category === "All Categories" || row.category === category)
            .filter((row) => statusFilter === "All Statuses" || row.status === statusFilter)
            .filter((row) => plan === "all" || row.plan === plans.find((item) => item.id === plan)?.name)
            .filter((row) => !query || `${row.report} ${row.category} ${row.plan}`.toLowerCase().includes(query));
        return [...rows].sort((a, b) => {
            const aValue = a[sortKey] ?? "";
            const bValue = b[sortKey] ?? "";
            const result = typeof aValue === "number"
                ? aValue - bValue
                : String(aValue).localeCompare(String(bValue));
            return sortDirection === "asc" ? result : -result;
        });
    }, [downloads, category, statusFilter, plan, plans, searchQuery, sortKey, sortDirection]);

    const reportPageCount = Math.max(1, Math.ceil(reportRows.length / reportPageSize));
    const effectiveReportPage = Math.min(reportPage, reportPageCount);
    const paginatedReportRows = reportRows.slice((effectiveReportPage - 1) * reportPageSize, effectiveReportPage * reportPageSize);
    const reportRangeStart = reportRows.length ? (effectiveReportPage - 1) * reportPageSize + 1 : 0;
    const reportRangeEnd = Math.min(effectiveReportPage * reportPageSize, reportRows.length);

    const filteredDownloads = useMemo(() => {
        const query = auditSearch.trim().toLowerCase();
        return downloads.filter((download) => {
            const format = String(download.format || "").toLowerCase();
            const matchesFormat = auditFormat === "all" || format === auditFormat;
            const matchesQuery = !query || [
                download.report_type,
                download.generated_by_name,
                download.period_start,
                download.period_end,
                download.format,
            ].some((value) => String(value || "").toLowerCase().includes(query));
            return matchesFormat && matchesQuery;
        });
    }, [downloads, auditSearch, auditFormat]);
    const auditPageCount = Math.max(1, Math.ceil(filteredDownloads.length / auditPageSize));
    const safeAuditPage = Math.min(auditPage, auditPageCount);
    const visibleDownloads = filteredDownloads.slice((safeAuditPage - 1) * auditPageSize, safeAuditPage * auditPageSize);
    const auditRangeStart = filteredDownloads.length ? (safeAuditPage - 1) * auditPageSize + 1 : 0;
    const auditRangeEnd = Math.min(safeAuditPage * auditPageSize, filteredDownloads.length);

    const trendData = useMemo(() => ({
        labels: ["Previous period", "Selected period"],
        datasets: [{
            label: "Revenue",
            data: [Number(revenue.previousTotal || 0), Number(revenue.total || 0)],
            borderColor: CHART_COLORS.primary,
            backgroundColor: "rgba(56, 189, 248, 0.12)",
            fill: true,
            tension: 0.35,
            pointRadius: 3,
        }],
    }), [revenue.previousTotal, revenue.total]);

    const trendOptions = useMemo(() => ({
        ...buildBarOptions({ count: 2 }),
        plugins: {
            legend: { display: false },
            tooltip: {
                callbacks: {
                    label: (context) => `Revenue: ₱${Number(context.parsed.y).toLocaleString()}`,
                },
            },
        },
        scales: {
            x: { grid: { display: false }, ticks: { color: CHART_COLORS.text }, border: { display: false } },
            y: {
                beginAtZero: true,
                ticks: { color: CHART_COLORS.text, callback: (value) => `₱${Math.round(value / 1000)}k` },
                grid: { color: CHART_COLORS.grid },
                border: { display: false },
            },
        },
    }), []);

    const categoryChartData = useMemo(() => {
        const categories = new Map();
        const labelByType = {
            sales: "Sales & Revenue",
            collections: "Sales & Revenue",
            attendance: "Attendance & Check-Ins",
            members: "Membership & Plans",
        };
        for (const download of downloads) {
            const label = labelByType[download.report_type] || "Other";
            categories.set(label, (categories.get(label) || 0) + 1);
        }
        return {
            labels: [...categories.keys()],
            datasets: [{
                data: [...categories.values()],
                backgroundColor: [CHART_COLORS.primary, CHART_COLORS.green, "#a78bfa", CHART_COLORS.danger],
                borderWidth: 0,
                hoverOffset: 4,
            }],
        };
    }, [downloads]);

    const doughnutOptions = useMemo(() => ({
        responsive: true,
        maintainAspectRatio: false,
        cutout: "68%",
        plugins: {
            legend: {
                position: "bottom",
                labels: { color: CHART_COLORS.text, usePointStyle: true, boxWidth: 8, padding: 14 },
            },
        },
    }), []);

    const changeSort = (key) => {
        setReportPage(1);
        if (sortKey === key) setSortDirection((value) => value === "asc" ? "desc" : "asc");
        else {
            setSortKey(key);
            setSortDirection("asc");
        }
    };

    const getSelectiveSections = () => {
        const sections = Object.entries(selectedSections)
            .filter(([, checked]) => checked)
            .map(([key]) => key);
        if (!sections.length) {
            toast.warning("Select at least one report section.");
            return;
        }
        return sections;
    };

    const escapeCsv = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;

    const downloadSelectiveCsv = () => {
        const sections = getSelectiveSections();
        if (!sections) return;
        const csvRows = [
            ["FITMETRICS", "Selective Report Summary"],
            ["Period", periodLabel],
            ["Category Filter", category],
            ["Status Filter", statusFilter],
            [],
        ];
        const sectionLabels = {
            sales: "Monthly Sales Summary",
            membership: "Daily Cash & GCash Collection Log",
            attendance: "Member Attendance Summary",
            inactive: "Expired & Inactive Member List",
        };
        sections.forEach((section) => {
            csvRows.push([sectionLabels[section]]);
            csvRows.push(["Metric", "Value"]);
            if (section === "sales") {
                csvRows.push(["Total Revenue", `₱${Number(revenue.total || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}`]);
                csvRows.push(["Discounts", `₱${money(revenue.discounts)}`]);
                csvRows.push(["Paid Transactions", Number(revenue.cashCount || 0) + Number(revenue.onlineCount || 0)]);
            } else if (section === "membership") {
                csvRows.push(["Cash Collected", `₱${money(revenue.cash)}`]);
                csvRows.push(["GCash / Online Collected", `₱${money(revenue.online)}`]);
                csvRows.push(["Paid Transactions", Number(revenue.cashCount || 0) + Number(revenue.onlineCount || 0)]);
            } else if (section === "attendance") {
                csvRows.push(["Total Visits", attendance.total || 0]);
                csvRows.push(["Average Per Day", attendance.averagePerDay || 0]);
                csvRows.push(["Peak Window", attendance.peak ? `${attendance.peak.startHour}:00 - ${attendance.peak.endHour}:00` : "No data"]);
            } else {
                csvRows.push(["Expired in Last 7 Days", members.expiredLast7Days || 0]);
                csvRows.push(["Expiring Within 48 Hours", members.expiringWithin48Hours || 0]);
                csvRows.push(["Inactive Members", members.inactive || 0]);
            }
            csvRows.push([]);
        });
        const csv = csvRows.map((row) => row.map(escapeCsv).join(",")).join("\r\n");
        const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `reports-summary-${period.start}-to-${period.end}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        setShowSelectiveExport(false);
        toast.success("Selective report CSV downloaded.");
    };

    const downloadSelectivePdf = async () => {
        const sections = getSelectiveSections();
        if (!sections) return;
        const escapeHtml = (value) => String(value ?? "")
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;");
        const sectionHtml = sections.map((section) => {
            const labels = {
                sales: "Monthly Sales Summary",
                membership: "Daily Cash & GCash Collection Log",
                attendance: "Member Attendance Summary",
                inactive: "Expired & Inactive Member List",
            };
            let rows = [];
            if (section === "sales") rows = [
                ["Total Revenue", `₱${money(revenue.total)}`],
                ["Discounts", `₱${money(revenue.discounts)}`],
                ["Paid Transactions", String(Number(revenue.cashCount || 0) + Number(revenue.onlineCount || 0))],
            ];
            if (section === "membership") rows = [
                ["Cash Collected", `₱${money(revenue.cash)}`],
                ["GCash / Online Collected", `₱${money(revenue.online)}`],
                ["Paid Transactions", String(Number(revenue.cashCount || 0) + Number(revenue.onlineCount || 0))],
            ];
            if (section === "attendance") rows = [
                ["Total Visits", String(attendance.total || 0)],
                ["Average Per Day", String(attendance.averagePerDay || 0)],
                ["Peak Window", attendance.peak ? `${attendance.peak.startHour}:00 - ${attendance.peak.endHour}:00` : "No data"],
            ];
            if (section === "inactive") rows = [
                ["Expired in Last 7 Days", String(members.expiredLast7Days || 0)],
                ["Expiring Within 48 Hours", String(members.expiringWithin48Hours || 0)],
                ["Inactive Members", String(members.inactive || 0)],
            ];
            return `<section><h2>${labels[section]}</h2><table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody>
                ${rows.map((row) => `<tr><td>${escapeHtml(row[0])}</td><td>${escapeHtml(row[1])}</td></tr>`).join("")}
            </tbody></table></section>`;
        }).join("");
        const html = `<div style="font-family:Arial,sans-serif;color:#1e293b;padding:28px">
            <style>
                section{margin-top:18px;page-break-inside:avoid}
                table{width:100%;border-collapse:collapse;margin-top:8px}
                th,td{border:1px solid #cbd5e1;padding:7px;text-align:left;font-size:11px}
                th{background:#f1f5f9}
            </style>
            <h1 style="margin:0 0 6px">FITMETRICS Reports Summary</h1>
            <p><strong>Period:</strong> ${escapeHtml(periodLabel)}</p>
            ${sectionHtml}
        </div>`;
        try {
            const html2pdfModule = await import("html2pdf.js").catch(() => null);
            const html2pdf = html2pdfModule?.default || html2pdfModule;
            if (html2pdf) {
                const wrapper = document.createElement("div");
                wrapper.innerHTML = html;
                await html2pdf().set({
                    margin: 10,
                    filename: `reports-summary-${period.start}-to-${period.end}.pdf`,
                    image: { type: "jpeg", quality: 0.98 },
                    html2canvas: { scale: 2, useCORS: true },
                    jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
                }).from(wrapper).save();
                setShowSelectiveExport(false);
                toast.success("Selective report PDF downloaded.");
            } else {
                const printWindow = window.open("", "_blank");
                if (!printWindow) {
                    toast.warning("Please allow popups to download the PDF.");
                    return;
                }
                printWindow.document.write(`<!doctype html><html><head><title>FITMETRICS Reports Summary</title><style>body{font-family:Arial,sans-serif;color:#1e293b;padding:24px}table{width:100%;border-collapse:collapse;margin:12px 0 24px}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;font-size:12px}th{background:#f1f5f9}section{page-break-inside:avoid}</style></head><body>${html}</body></html>`);
                printWindow.document.close();
                printWindow.focus();
                printWindow.print();
                setShowSelectiveExport(false);
                toast.success("Printable report opened for PDF download.");
            }
        } catch (err) {
            toast.error(toastError(err));
        }
    };
    return (
        <>
            {error && <InlineError error={error} />}
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3" data-aos="fade-down">
                <div><h1 className={styles.pageTitle}>Reports</h1><p className={styles.pageDesc}>Download simple daily, weekly, and monthly gym sales and attendance summaries</p></div>
                <div className={styles.syncBadge}><i className="fa-regular fa-clock"></i> Last synchronized: {loadedAt ? new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(loadedAt)) : "..."}</div>
            </div>
            <div className={styles.reportWorkspace} data-aos="fade-up">
                <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-end mb-3">
                    <div><p className={styles.sectionSubtitle}>Period: {periodLabel}</p></div>
                    <span className={styles.syncBadge}>Active {members.active || 0} · New {members.new || 0} · Churned {members.inactive || 0}</span>
                </div>
                <div className="row g-3 mb-4">
                    <div className="col-12 col-xl-8">
                        <div className={styles.chartPanel}>
                            <h4 className={styles.panelTitle}>Periodic Revenue Trend</h4>
                            <p className={styles.panelDesc}>Selected period compared with the previous reporting period</p>
                            <div className={styles.reportChart}>
                                <Line data={trendData} options={trendOptions} />
                            </div>
                        </div>
                    </div>
                    <div className="col-12 col-xl-4">
                        <div className={styles.chartPanel}>
                            <h4 className={styles.panelTitle}>Report Category Breakdown</h4>
                            <p className={styles.panelDesc}>Available report sections by category</p>
                            <div className={styles.doughnutChart}>
                                {categoryChartData.labels.length
                                    ? <Doughnut data={categoryChartData} options={doughnutOptions} />
                                    : <div className="text-secondary text-center py-5">No report downloads yet.</div>}
                            </div>
                        </div>
                    </div>
                </div>

                <div className={styles.tablePanel}>
                    <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-end mb-3 gap-3">
                        <div>
                            <h4 className={styles.panelTitle}>Structured Report Records</h4>
                            <p className={styles.panelDesc}>Inspect sales, membership, attendance, and churn summaries</p>
                        </div>
                        <span className={styles.sectionSubtitle}>{reportRows.length} records</span>
                    </div>
                    <div className={styles.reportFilters}>
                        <input type="search" placeholder="Search report, category, or plan..." value={searchQuery} onChange={(event) => { setSearchQuery(event.target.value); setReportPage(1); }} />
                        <select value={category} onChange={(event) => { setCategory(event.target.value); setReportPage(1); }}>
                            <option>All Categories</option>
                            <option>Sales & Revenue</option>
                            <option>Membership & Plans</option>
                            <option>Attendance & Check-Ins</option>
                            <option>Churn & Retention Summary</option>
                        </select>
                        <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setReportPage(1); }}>
                            <option>All Statuses</option>
                            <option>Generated</option>
                        </select>
                    </div>
                    <div className="table-responsive fm-fade-in">
                        <table className={`table ${styles.customTable}`}>
                            <thead>
                                <tr>
                                    <th role="button" onClick={() => changeSort("date")}>DATE {sortKey === "date" ? (sortDirection === "asc" ? "↑" : "↓") : ""}</th>
                                    <th role="button" onClick={() => changeSort("category")}>CATEGORY {sortKey === "category" ? (sortDirection === "asc" ? "↑" : "↓") : ""}</th>
                                    <th role="button" onClick={() => changeSort("report")}>REPORT {sortKey === "report" ? (sortDirection === "asc" ? "↑" : "↓") : ""}</th>
                                    <th role="button" onClick={() => changeSort("plan")}>PLAN / STATUS {sortKey === "plan" ? (sortDirection === "asc" ? "↑" : "↓") : ""}</th>
                                    <th role="button" onClick={() => changeSort("amount")}>AMOUNT {sortKey === "amount" ? (sortDirection === "asc" ? "↑" : "↓") : ""}</th>
                                    <th role="button" onClick={() => changeSort("count")}>COUNT {sortKey === "count" ? (sortDirection === "asc" ? "↑" : "↓") : ""}</th>
                                    <th>FORMAT</th>
                                </tr>
                            </thead>
                            <tbody>
                                {!reportRows.length && <tr><td colSpan="7" className="text-center text-secondary py-4">No report downloads match the selected filters.</td></tr>}
                                {paginatedReportRows.map((row) => (
                                    <tr key={row.id}>
                                        <td>{formatReportDate(row.date)}</td>
                                        <td><span className={styles.categoryBadge}>{row.category}</span></td>
                                        <td><strong className="text-white">{row.report}</strong></td>
                                        <td><span className={styles.planText}>{row.plan}</span><small className={styles.statusText}>{row.status}</small></td>
                                        <td>{row.amount ? `₱${row.amount.toLocaleString("en-PH")}` : "—"}</td>
                                        <td>{row.count == null ? "—" : row.count.toLocaleString("en-PH")}</td>
                                        <td><span className={row.format === "PDF" ? styles.formatBadgePrimary : styles.formatBadgeSuccess}>.{row.format}</span></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className={styles.reportPagination}>
                        <span>Showing {reportRangeStart}-{reportRangeEnd} of {reportRows.length} records</span>
                        <div>
                            <button type="button" disabled={effectiveReportPage === 1} onClick={() => setReportPage((value) => Math.max(1, value - 1))}>
                                Previous
                            </button>
                            <span>Page {effectiveReportPage} of {reportPageCount}</span>
                            <button type="button" disabled={effectiveReportPage >= reportPageCount} onClick={() => setReportPage((value) => Math.min(reportPageCount, value + 1))}>
                                Next
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div
                className={styles.filterPanel}
                data-aos="fade-up"
                data-aos-delay="100"
            >
                <div className="row g-3 align-items-end">
                    <div className="col-12 col-md-3">
                        <label className={styles.filterLabel}>
                            REPORT MONTH
                        </label>
                        <select className={styles.filterSelect} value={month} onChange={(event) => setMonth(event.target.value)}>
                            {months.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}
                        </select>
                    </div>
                    <div className="col-12 col-md-3">
                        <label className={styles.filterLabel}>
                            PLAN CATEGORY
                        </label>
                        <select className={styles.filterSelect} value={plan} onChange={(event) => { setPlan(event.target.value); setReportPage(1); }}>
                            <option value="all">All Plans</option>
                            {plans.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                            <option value="walk-ins">Walk-ins</option>
                        </select>
                    </div>
                    <div className="col-12 col-md-4">
                        <label className={styles.filterLabel}>
                            SHIFT WINDOW
                        </label>
                        <select className={styles.filterSelect} value={shift} onChange={(event) => setShift(event.target.value)}>
                            <option value="all">All Shifts (Morning & Evening)</option>
                            <option value="morning">Morning (06:00 - 14:00)</option>
                            <option value="evening">Evening (14:00 - 22:00)</option>
                        </select>
                    </div>
                    <div className="col-12 col-md-2">
                        <button className={styles.btnGenerate} type="button" disabled={generating} onClick={() => generate("revenue")}>
                            <i className="fa-solid fa-filter"></i> Generate
                            Summary
                        </button>
                    </div>
                </div>
                <div className={styles.periodControls}>
                    <div className={styles.controlGroup}>
                        <label className={styles.filterLabel}>TIME GRANULARITY</label>
                        <select className={styles.filterSelect} value={timeGranularity} onChange={(event) => setTimeGranularity(event.target.value)}>
                            <option>Time</option>
                            <option>Day</option>
                            <option>Week</option>
                            <option>Month</option>
                            <option>Custom Range</option>
                        </select>
                    </div>
                    {timeGranularity === "Custom Range" && (
                        <>
                            <div className={styles.controlGroup}>
                                <label className={styles.filterLabel}>FROM</label>
                                <input className={styles.filterSelect} type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} />
                            </div>
                            <div className={styles.controlGroup}>
                                <label className={styles.filterLabel}>TO</label>
                                <input className={styles.filterSelect} type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} />
                            </div>
                        </>
                    )}
                    <button className={styles.btnGenerate} type="button" onClick={() => setShowSelectiveExport((value) => !value)}>
                        <i className="fa-solid fa-download"></i> Selective Export
                    </button>
                </div>
                {showSelectiveExport && (
                    <div className={styles.selectiveExport}>
                        <div>
                            <h4 className={styles.panelTitle}>Selective Report Summary</h4>
                            <p className={styles.panelDesc}>Choose report sections to include in your PDF or CSV export.</p>
                        </div>
                        <div className={styles.exportCheckboxes}>
                            {[
                                ["sales", "Monthly Sales Summary"],
                                ["membership", "Daily Cash & GCash Collection Log"],
                                ["attendance", "Member Attendance Summary"],
                                ["inactive", "Expired & Inactive Member List"],
                            ].map(([key, label]) => (
                                <label key={key}>
                                    <input type="checkbox" checked={selectedSections[key]} onChange={(event) => setSelectedSections((value) => ({ ...value, [key]: event.target.checked }))} />
                                    {label}
                                </label>
                            ))}
                        </div>
                        <div className={styles.selectiveExportButtons}>
                            <button className={styles.btnExportPrimary} type="button" onClick={downloadSelectivePdf}>
                                <i className="fa-solid fa-file-pdf"></i> Download PDF
                            </button>
                            <button className={styles.btnExportSecondary} type="button" onClick={downloadSelectiveCsv}>
                                <i className="fa-solid fa-file-csv"></i> Download CSV
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {summary ? <div
                className="row g-3 mb-5"
                data-aos="fade-up"
                data-aos-delay="200"
            >
                <div className="col-12 col-sm-6 col-xl-3">
                    <div className={styles.kpiCard}>
                        <div className={styles.kpiHeader}>
                            <span>This Month's Gym Sales</span>
                            <div className={styles.iconBoxPrimary}>
                                <i className="fa-solid fa-money-bill"></i>
                            </div>
                        </div>
                        <h3 className={styles.kpiValue}>₱{money(revenue.total)}</h3>
                        <div className="d-flex align-items-center gap-2 mb-3">
                            <span className={styles.kpiPositive}>
                                <i className="fa-solid fa-arrow-trend-up"></i>{" "}
                                {revenue.total ? `${Math.round(((Number(revenue.total) - Number(revenue.previousTotal || 0)) / Math.max(1, Number(revenue.previousTotal || 0))) * 100)}%` : "0%"}
                            </span>
                            <span className={styles.kpiSub}>(Memberships)</span>
                        </div>
                        <div className="d-flex justify-content-between align-items-center mt-auto border-top border-secondary pt-3">
                            <span className={styles.kpiSub}>
                                Discounts: ₱{money(revenue.discounts)}
                            </span>
                            <span className={styles.kpiStatusSuccess}>
                                Healthy
                            </span>
                        </div>
                    </div>
                </div>

                <div className="col-12 col-sm-6 col-xl-3">
                    <div className={styles.kpiCard}>
                        <div className={styles.kpiHeader}>
                            <span>Cash Collected</span>
                            <div className={styles.iconBoxSuccess}>
                                <i className="fa-solid fa-cash-register"></i>
                            </div>
                        </div>
                        <h3 className={styles.kpiValue}>₱{money(revenue.cash)}</h3>
                        <div className="mb-3">
                            <span className={styles.kpiSub}>
                                {revenue.total ? `${Math.round((Number(revenue.cash || 0) / Number(revenue.total)) * 100)}% of total revenue` : "0% of total revenue"}
                            </span>
                        </div>
                        <div className="d-flex justify-content-between align-items-center mt-auto border-top border-secondary pt-3">
                            <span className={styles.kpiSub}>
                                {revenue.cashCount || 0} paid transactions
                            </span>
                            <span className={styles.kpiStatusNeutral}>
                                Cash
                            </span>
                        </div>
                    </div>
                </div>

                <div className="col-12 col-sm-6 col-xl-3">
                    <div className={styles.kpiCard}>
                        <div className={styles.kpiHeader}>
                            <span>GCash / Online Collected</span>
                            <div className={styles.iconBoxPrimary}>
                                <i className="fa-solid fa-mobile-screen"></i>
                            </div>
                        </div>
                        <h3 className={styles.kpiValue}>₱{money(revenue.online)}</h3>
                        <div className="d-flex align-items-center gap-2 mb-3">
                            <span className={styles.kpiPositive}>
                                <i className="fa-solid fa-arrow-trend-up"></i>{" "}
                                {revenue.onlineCount || 0} paid transactions
                            </span>
                            <span className={styles.kpiSub}>QR Transfers</span>
                        </div>
                        <div className="d-flex justify-content-between align-items-center mt-auto border-top border-secondary pt-3">
                            <span className={styles.kpiSub}>
                                {revenue.total ? `${Math.round((Number(revenue.online || 0) / Number(revenue.total)) * 100)}% of total revenue` : "0% of total revenue"}
                            </span>
                            <span className={styles.kpiStatusPrimary}>
                                Direct E-wallet
                            </span>
                        </div>
                    </div>
                </div>

                <div className="col-12 col-sm-6 col-xl-3">
                    <div className={styles.kpiCard}>
                        <div className={styles.kpiHeader}>
                            <span>Total Check-Ins</span>
                            <div className={styles.iconBoxSecondary}>
                                <i className="fa-solid fa-fingerprint"></i>
                            </div>
                        </div>
                        <h3 className={styles.kpiValue}>
                            {attendance.total || 0}{" "}
                            <span className={styles.kpiValueUnit}>visits</span>
                        </h3>
                        <div className="d-flex align-items-center gap-2 mb-3">
                            <span className={styles.kpiPositive}>
                                <i className="fa-solid fa-arrow-trend-up"></i>{" "}
                                {attendance.averagePerDay || 0} visits/day avg
                            </span>
                        </div>
                        <div className="d-flex justify-content-between align-items-center mt-auto border-top border-secondary pt-3">
                            <span className={styles.kpiSub}>
                                Peak: {attendance.peak ? `${attendance.peak.startHour}:00 - ${attendance.peak.endHour}:00` : "No data"}
                            </span>
                            <span className={styles.kpiStatusNeutral}>
                                {members.inactive || 0} inactive members
                            </span>
                        </div>
                    </div>
                </div>
            </div> : <SkeletonKpiCards labels={["This Month's Gym Sales", "Cash Collected", "GCash / Online Collected", "Total Check-Ins"]} icons={["fa-money-bill", "fa-cash-register", "fa-mobile-screen", "fa-fingerprint"]} />}

            <div
                className="d-flex flex-column flex-md-row justify-content-between align-items-md-end mb-4"
                data-aos="fade-up"
                data-aos-delay="300"
            >
                <h3 className={styles.sectionTitle}>
                    <i className="fa-solid fa-download me-2"></i> Quick Export
                </h3>
                <span className={styles.sectionSubtitle}>
                    Downloadable Excel tables and ready-to-print administrative
                    PDFs
                </span>
            </div>

            <div
                className="row g-4 mb-5"
                data-aos="fade-up"
                data-aos-delay="400"
            >
                <div className="col-12 col-xl-6">
                    <div className={styles.exportCard}>
                        <div className="d-flex justify-content-between align-items-start mb-4">
                            <div className="d-flex align-items-start gap-3">
                                <div className={styles.exportIconBox}>
                                    <i className="fa-solid fa-file-invoice-dollar"></i>
                                </div>
                                <div>
                                    <h4 className={styles.exportTitle}>
                                        Monthly Sales Summary
                                    </h4>
                                    <p className={styles.exportDesc}>
                                        Comprehensive itemized revenue breakdown
                                        across all pass categories & front desk
                                        amenities.
                                    </p>
                                </div>
                            </div>
                            <span className={styles.badgePrimary}>Revenue</span>
                        </div>
                        <ul className={styles.bulletList}>
                            {(summary?.salesByPlan || []).map((item) => <li key={item.plan}>{item.plan} ({item.sold || 0} sold)</li>)}
                            {!summary?.salesByPlan?.length && <li>No sales in this period.</li>}
                        </ul>
                        <div className="d-flex flex-column flex-sm-row gap-3 mt-4">
                            <button className={styles.btnExportPrimary} type="button" onClick={() => exportReport("sales", "pdf")}>
                                <i className="fa-solid fa-file-pdf"></i>{" "}
                                Download PDF
                            </button>
                            <button className={styles.btnExportSecondary} type="button" onClick={() => exportReport("sales", "xlsx")}>
                                <i className="fa-solid fa-file-csv"></i>{" "}
                                Download Excel (.xlsx)
                            </button>
                        </div>
                    </div>
                </div>

                <div className="col-12 col-xl-6">
                    <div className={styles.exportCard}>
                        <div className="d-flex justify-content-between align-items-start mb-4">
                            <div className="d-flex align-items-start gap-3">
                                <div className={styles.exportIconBoxSuccess}>
                                    <i className="fa-solid fa-cash-register"></i>
                                </div>
                                <div>
                                    <h4 className={styles.exportTitle}>
                                        Daily Cash & GCash Collection Log
                                    </h4>
                                    <p className={styles.exportDesc}>
                                        Shift-by-shift physical cash drawer
                                        reconciliations paired with front desk
                                        GCash reference numbers.
                                    </p>
                                </div>
                            </div>
                            <span className={styles.badgeSuccess}>
                                Daily Shift
                            </span>
                        </div>
                        <ul className={styles.bulletList}>
                            <li>Cash collected: ₱{money(revenue.cash)}</li>
                            <li>Online collected: ₱{money(revenue.online)}</li>
                            <li>{Number(revenue.cashCount || 0) + Number(revenue.onlineCount || 0)} paid transactions</li>
                        </ul>
                        <div className="d-flex flex-column flex-sm-row gap-3 mt-4">
                            <button className={styles.btnExportPrimary} type="button" onClick={() => exportReport("collections", "pdf")}>
                                <i className="fa-solid fa-file-pdf"></i>{" "}
                                Download PDF
                            </button>
                            <button className={styles.btnExportSecondary} type="button" onClick={() => exportReport("collections", "xlsx")}>
                                <i className="fa-solid fa-file-csv"></i>{" "}
                                Download Excel (.xlsx)
                            </button>
                        </div>
                    </div>
                </div>

                <div className="col-12 col-xl-6">
                    <div className={styles.exportCard}>
                        <div className="d-flex justify-content-between align-items-start mb-4">
                            <div className="d-flex align-items-start gap-3">
                                <div className={styles.exportIconBoxInfo}>
                                    <i className="fa-solid fa-users-viewfinder"></i>
                                </div>
                                <div>
                                    <h4 className={styles.exportTitle}>
                                        Member Attendance Summary
                                    </h4>
                                    <p className={styles.exportDesc}>
                                        Daily member visits, workout duration
                                        estimates, and floor traffic logs for
                                        capacity management.
                                    </p>
                                </div>
                            </div>
                            <span className={styles.badgeInfo}>Traffic</span>
                        </div>
                        <ul className={styles.bulletList}>
                            <li>Total visits: {attendance.total || 0}</li>
                            <li>Average per day: {attendance.averagePerDay || 0}</li>
                            <li>Peak: {attendance.peak ? `${attendance.peak.startHour}:00 - ${attendance.peak.endHour}:00` : "No data"}</li>
                        </ul>
                        <div className="d-flex flex-column flex-sm-row gap-3 mt-4">
                            <button className={styles.btnExportPrimary} type="button" onClick={() => exportReport("attendance", "pdf")}>
                                <i className="fa-solid fa-file-pdf"></i>{" "}
                                Download PDF
                            </button>
                            <button className={styles.btnExportSecondary} type="button" onClick={() => exportReport("attendance", "xlsx")}>
                                <i className="fa-solid fa-file-csv"></i>{" "}
                                Download Excel (.xlsx)
                            </button>
                        </div>
                    </div>
                </div>

                <div className="col-12 col-xl-6">
                    <div className={styles.exportCard}>
                        <div className="d-flex justify-content-between align-items-start mb-4">
                            <div className="d-flex align-items-start gap-3">
                                <div className={styles.exportIconBoxDanger}>
                                    <i className="fa-solid fa-user-xmark"></i>
                                </div>
                                <div>
                                    <h4 className={styles.exportTitle}>
                                        Expired & Inactive Members List
                                    </h4>
                                    <p className={styles.exportDesc}>
                                        Direct phone, mobile, and email contact
                                        lists curated for staff renewal
                                        reminders and win-back offers.
                                    </p>
                                </div>
                            </div>
                            <span className={styles.badgeDanger}>
                                Follow-up
                            </span>
                        </div>
                        <ul className={styles.bulletList}>
                            <li>{members.expiredLast7Days || 0} expired in the last 7 days</li>
                            <li>{members.expiringWithin48Hours || 0} expiring within 48 hours</li>
                            <li>{members.inactive || 0} inactive members</li>
                        </ul>
                        <div className="d-flex flex-column flex-sm-row gap-3 mt-4">
                            <button className={styles.btnExportPrimary} type="button" onClick={() => exportReport("members", "pdf")}>
                                <i className="fa-solid fa-file-pdf"></i>{" "}
                                Download PDF
                            </button>
                            <button className={styles.btnExportSecondary} type="button" onClick={() => exportReport("members", "xlsx")}>
                                <i className="fa-solid fa-file-csv"></i>{" "}
                                Download Excel (.xlsx)
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div
                className={styles.tablePanel}
                data-aos="fade-up"
                data-aos-delay="500"
            >
                <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-end mb-4">
                    <div>
                        <h4 className={styles.panelTitle}>
                            Recent Downloads & Audits
                        </h4>
                        <p className={styles.panelDesc}>
                            History of exported spreadsheets and summaries
                            generated by front desk staff.
                        </p>
                    </div>
                    <span className={styles.sectionSubtitle}>
                        Auto-archived 30 days
                    </span>
                </div>

                <div className={styles.auditFilters}>
                    <input
                        type="search"
                        value={auditSearch}
                        onChange={(event) => { setAuditSearch(event.target.value); setAuditPage(1); }}
                        placeholder="Search report, generator, or date..."
                        aria-label="Search audit downloads"
                    />
                    <select value={auditFormat} onChange={(event) => { setAuditFormat(event.target.value); setAuditPage(1); }} aria-label="Filter audit format">
                        <option value="all">All formats</option>
                        <option value="pdf">PDF</option>
                        <option value="xlsx">Excel / XLSX</option>
                        <option value="csv">CSV</option>
                    </select>
                    <select value={auditPageSize} onChange={(event) => { setAuditPageSize(Number(event.target.value)); setAuditPage(1); }} aria-label="Audit page size">
                        <option value={10}>10 per page</option>
                        <option value={25}>25 per page</option>
                        <option value={50}>50 per page</option>
                    </select>
                </div>

                {!summary ? <SkeletonTable rows={4} cols={6} headers={["Report name", "Date filter", "Generated by", "Format", "Timestamp", "Action"]} cellTypes={["text", "text", "text", "badge", "text", "action"]} /> : <div className="table-responsive fm-fade-in">
                    <table className={`table ${styles.customTable}`}>
                        <thead>
                            <tr>
                                <th>REPORT NAME</th>
                                <th>DATE FILTER</th>
                                <th>GENERATED BY</th>
                                <th>FORMAT</th>
                                <th>TIMESTAMP</th>
                                <th className="text-end">ACTION</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!filteredDownloads.length && <tr><td colSpan="6" className="text-center text-secondary py-4">No audit downloads match the selected filters.</td></tr>}
                            {visibleDownloads.map((download) => (
                                <tr key={download.id}>
                                    <td><div className="d-flex align-items-center gap-2 text-white fw-bold"><i className="fa-solid fa-file-invoice text-secondary"></i>{download.report_type}</div></td>
                                    <td>{download.period_start} - {download.period_end}</td>
                                    <td>{download.generated_by_name}</td>
                                    <td><span className={download.format === "pdf" ? styles.formatBadgePrimary : styles.formatBadgeSuccess}>.{download.format.toUpperCase()}</span></td>
                                    <td>{new Date(download.created_at).toLocaleString()}</td>
                                    <td className="text-end"><span className="text-secondary">Logged</span></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>}
                {summary && (
                    <div className={styles.auditPagination}>
                        <span>Showing {auditRangeStart}-{auditRangeEnd} of {filteredDownloads.length}</span>
                        <div>
                            <button type="button" disabled={safeAuditPage === 1} onClick={() => setAuditPage((value) => Math.max(1, value - 1))}>Previous</button>
                            <span>Page {safeAuditPage} of {auditPageCount}</span>
                            <button type="button" disabled={safeAuditPage >= auditPageCount} onClick={() => setAuditPage((value) => Math.min(auditPageCount, value + 1))}>Next</button>
                        </div>
                    </div>
                )}
            </div>
        </>
    );
}
