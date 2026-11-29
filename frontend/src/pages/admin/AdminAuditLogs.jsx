import { useMemo, useState } from "react";
import InlineError from "../../components/ui/InlineError";
import { SkeletonTable } from "../../components/ui/Skeleton";
import { useApiData } from "../../hooks/useApiData";
import { addDays, dateValue, today } from "../../lib/dates";
import styles from "./AdminAuditLogs.module.css";

const SAMPLE_AUDIT_RECORDS = [
    {
        id: "sample-admin-settings",
        actorName: "Sample Admin",
        actorRole: "Admin",
        action: "Updated gym settings",
        module: "Settings",
        entity: "Gym settings",
        daysAgo: 0,
    },
    {
        id: "sample-clerk-checkin",
        actorName: "Sample Clerk",
        actorRole: "Clerk",
        action: "Recorded member check-in",
        module: "Attendance",
        entity: "Attendance record",
        daysAgo: 1,
    },
    {
        id: "sample-member-renewal",
        actorName: "Sample Member",
        actorRole: "Member",
        action: "Requested membership renewal",
        module: "Membership",
        entity: "Membership request",
        daysAgo: 3,
    },
    {
        id: "sample-system-reminder",
        actorName: "System",
        actorRole: "System",
        action: "Queued expiry reminder",
        module: "Notifications",
        entity: "Expiry reminder",
        daysAgo: 6,
    },
    {
        id: "sample-admin-announcement",
        actorName: "Sample Admin",
        actorRole: "Admin",
        action: "Published announcement",
        module: "Announcements",
        entity: "Member announcement",
        daysAgo: 9,
    },
    {
        id: "sample-clerk-payment",
        actorName: "Sample Clerk",
        actorRole: "Clerk",
        action: "Recorded membership payment",
        module: "Payments",
        entity: "Payment record",
        daysAgo: 20,
    },
];

const formatLabel = (value) => String(value || "General")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

const formatRole = (value) => {
    const roleParts = String(value || "").trim().split(/[_\s]+/).filter(Boolean);
    return roleParts.length
        ? roleParts.map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join(" ")
        : "Unknown";
};

const formatDateTime = (value) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "Unknown";
    return new Intl.DateTimeFormat("en-PH", {
        timeZone: "Asia/Manila",
        dateStyle: "medium",
        timeStyle: "short",
    }).format(date);
};

export default function AdminAuditLogs() {
    const { data: dashboard, error, showSkeleton, reload } = useApiData("/admin/dashboard");
    const sampleRecords = useMemo(() => {
        const currentDay = today();
        return SAMPLE_AUDIT_RECORDS.map(({ daysAgo, ...record }) => ({
            ...record,
            created_at: `${addDays(currentDay, -daysAgo)}T12:00:00+08:00`,
            source: "Sample",
        }));
    }, []);
    const [search, setSearch] = useState("");
    const [role, setRole] = useState("");
    const [module, setModule] = useState("");
    const [period, setPeriod] = useState("all");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const recordedActivity = useMemo(
        () => (dashboard?.recentActivity || []).map((item, index) => {
            const actorName = item.actorName || "System";
            const entityType = formatLabel(item.entity_type);
            return {
                id: `recorded-${item.id || item.created_at || index}`,
                actorName,
                actorRole: formatRole(item.actor_role || item.actorRole || (actorName === "System" ? "System" : "")),
                action: formatLabel(item.action),
                module: entityType,
                entity: item.entity_id ? `${entityType} · ${String(item.entity_id).slice(0, 8)}` : entityType,
                created_at: item.created_at,
                source: "Recorded",
            };
        }),
        [dashboard],
    );

    const records = useMemo(
        () => [...recordedActivity, ...sampleRecords].sort(
            (left, right) => new Date(right.created_at) - new Date(left.created_at),
        ),
        [recordedActivity, sampleRecords],
    );
    const modules = useMemo(
        () => [...new Set(records.map((record) => record.module))].sort(),
        [records],
    );
    const filteredRecords = useMemo(() => {
        const currentDay = today();
        const periodStart = period === "today"
            ? currentDay
            : period === "7days"
                ? addDays(currentDay, -6)
                : period === "30days"
                    ? addDays(currentDay, -29)
                    : "";
        const query = search.trim().toLowerCase();

        return records.filter((record) => {
            const matchesSearch = !query || [
                record.actorName,
                record.actorRole,
                record.action,
                record.module,
                record.entity,
            ].some((value) => value.toLowerCase().includes(query));
            const matchesRole = !role || record.actorRole === role;
            const matchesModule = !module || record.module === module;
            const timestamp = new Date(record.created_at).getTime();
            const recordDay = Number.isFinite(timestamp) ? dateValue(record.created_at) : "";
            const matchesPeriod = !periodStart || (
                recordDay >= periodStart && recordDay <= currentDay
            );
            return matchesSearch && matchesRole && matchesModule && matchesPeriod;
        });
    }, [module, period, records, role, search]);

    const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
    const currentPage = Math.min(page, totalPages);
    const visibleRecords = filteredRecords.slice(
        (currentPage - 1) * pageSize,
        currentPage * pageSize,
    );
    const rangeStart = filteredRecords.length ? (currentPage - 1) * pageSize + 1 : 0;
    const rangeEnd = Math.min(currentPage * pageSize, filteredRecords.length);

    const updateFilter = (setter) => (event) => {
        setter(event.target.value);
        setPage(1);
    };

    return (
        <section>
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-end gap-3 mb-4">
                <div>
                    <h2 className={styles.pageTitle}>Audit Logs</h2>
                    <p className={styles.pageDesc}>
                        Review recent activity across the gym&apos;s user roles.
                    </p>
                </div>
                <span className={styles.recordCount}>
                    {filteredRecords.length} entries
                </span>
            </div>

            <div className={styles.panelCard}>
                <p className={styles.sampleNotice}>
                    <i className="fa-solid fa-circle-info"></i>
                    Sample entries are illustrative placeholders and are marked in
                    the Source column. Recorded entries come from recent dashboard
                    activity.
                </p>

                {error && <InlineError error={error} onRetry={reload} />}

                <div className={styles.filters}>
                    <label className={styles.filterControl}>
                        <span>Search</span>
                        <input
                            type="search"
                            value={search}
                            onChange={updateFilter(setSearch)}
                            placeholder="Search actor, action, entity..."
                        />
                    </label>
                    <label className={styles.filterControl}>
                        <span>User role</span>
                        <select value={role} onChange={updateFilter(setRole)}>
                            <option value="">All roles</option>
                            <option value="Admin">Admin</option>
                            <option value="Clerk">Clerk</option>
                            <option value="Member">Member</option>
                            <option value="System">System</option>
                            <option value="Unknown">Unknown</option>
                        </select>
                    </label>
                    <label className={styles.filterControl}>
                        <span>Module</span>
                        <select value={module} onChange={updateFilter(setModule)}>
                            <option value="">All modules</option>
                            {modules.map((item) => (
                                <option key={item} value={item}>{item}</option>
                            ))}
                        </select>
                    </label>
                    <label className={styles.filterControl}>
                        <span>Period</span>
                        <select value={period} onChange={updateFilter(setPeriod)}>
                            <option value="all">All time</option>
                            <option value="today">Today</option>
                            <option value="7days">Last 7 days</option>
                            <option value="30days">Last 30 days</option>
                        </select>
                    </label>
                </div>

                {showSkeleton ? (
                    <SkeletonTable
                        rows={5}
                        cols={6}
                        headers={["Date / time", "Actor", "Role", "Action", "Module / entity", "Source"]}
                        cellTypes={["text", "text", "badge", "text", "text", "badge"]}
                    />
                ) : (
                    <div className="table-responsive">
                        <table className={`table ${styles.customTable}`}>
                            <thead>
                                <tr>
                                    <th>DATE / TIME</th>
                                    <th>ACTOR</th>
                                    <th>ROLE</th>
                                    <th>ACTION</th>
                                    <th>MODULE / ENTITY</th>
                                    <th>SOURCE</th>
                                </tr>
                            </thead>
                            <tbody>
                                {visibleRecords.map((record) => (
                                    <tr key={record.id}>
                                        <td>{formatDateTime(record.created_at)}</td>
                                        <td><strong className={styles.actorName}>{record.actorName}</strong></td>
                                        <td>{record.actorRole}</td>
                                        <td>{record.action}</td>
                                        <td>
                                            <strong className={styles.entityModule}>{record.module}</strong>
                                            <span className={styles.entityName}>{record.entity}</span>
                                        </td>
                                        <td>
                                            <span className={record.source === "Sample" ? styles.sampleBadge : styles.recordedBadge}>
                                                {record.source}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                                {!visibleRecords.length && (
                                    <tr>
                                        <td colSpan="6" className="text-center text-secondary py-4">
                                            No audit entries match the selected filters.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                )}

                {!showSkeleton && (
                    <div className={styles.pagination}>
                        <span className={styles.rangeText}>
                            Showing {rangeStart}-{rangeEnd} of {filteredRecords.length}
                        </span>
                        <div className={styles.pageControls}>
                            <label className={styles.pageSizeLabel}>
                                Rows per page
                                <select
                                    value={pageSize}
                                    onChange={(event) => {
                                        setPageSize(Number(event.target.value));
                                        setPage(1);
                                    }}
                                >
                                    <option value={10}>10</option>
                                    <option value={25}>25</option>
                                    <option value={50}>50</option>
                                </select>
                            </label>
                            <button
                                type="button"
                                className={styles.pageButton}
                                disabled={currentPage <= 1}
                                onClick={() => setPage((value) => Math.max(1, value - 1))}
                            >
                                Previous
                            </button>
                            <span className={styles.pageLabel}>
                                Page {currentPage} of {totalPages}
                            </span>
                            <button
                                type="button"
                                className={styles.pageButton}
                                disabled={currentPage >= totalPages}
                                onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
                            >
                                Next
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}
