/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { Skeleton, SkeletonRegion } from "../../components/ui/Skeleton";
import styles from "./ClerkNotifications.module.css";
import InlineError from "../../components/ui/InlineError";
import ClerkModal from "../../components/clerk/ClerkModal";
import { toastError, useToast } from "../../components/ui/toast/useToast";
import { serverNow, serverNowMs } from "../../lib/serverTime";

const tabs = [
    ["all", "All Notifications"], ["membership_expiry", "Expiring Memberships"],
    ["registration", "New Registrations"], ["payment", "Payments & Renewals"], ["announcement", "Gym Notices"],
];
const relativeTime = (value) => {
    const seconds = Math.max(1, Math.floor((serverNowMs() - new Date(value).getTime()) / 1000));
    if (seconds < 60) return `${seconds}s ago`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
};
const groupLabel = (value) => {
    const format = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(date);
    const date = new Date(value);
    const today = serverNow();
    const days = Math.floor((new Date(`${format(today)}T00:00:00`) - new Date(`${format(date)}T00:00:00`)) / 86400000);
    return days === 0 ? "Today" : days === 1 ? "Yesterday" : "Earlier";
};
const iconFor = (type) => type === "payment" ? "fa-money-bill" : type === "announcement" ? "fa-bullhorn" : type === "registration" ? "fa-user-plus" : "fa-bell";

export default function ClerkNotifications() {
    const [activeTab, setActiveTab] = useState("all");
    const [state, setState] = useState({ rows: [], counts: {}, hasMore: false });
    const [page, setPage] = useState(1);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [selectedNotification, setSelectedNotification] = useState(null);
    const abortRef = useRef(null);
    const toast = useToast();
    const load = useCallback(async (nextPage = 1, append = false) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        if (append) setLoadingMore(true); else setLoading(true);
        try {
            const result = await api(`/clerk/notifications?type=${activeTab}&page=${nextPage}&limit=10`, { signal: controller.signal });
            if (controller.signal.aborted) return;
            setState((current) => ({ ...result, rows: append ? [...current.rows, ...result.rows] : result.rows }));
            setError("");
        } catch (err) {
            if (err.name !== "AbortError") setError(err.message);
        } finally {
            if (!controller.signal.aborted) { setLoading(false); setLoadingMore(false); }
        }
    }, [activeTab]);
    useEffect(() => {
        setPage(1); load();
        const onChanged = () => load();
        window.addEventListener("fitmetrics:notifications-changed", onChanged);
        return () => { abortRef.current?.abort(); window.removeEventListener("fitmetrics:notifications-changed", onChanged); };
    }, [load]);
    const markRead = async (id) => {
        try {
            await api(`/clerk/notifications/${id}`, { method: "PATCH" });
            const readAt = serverNow().toISOString();
            setState((current) => ({ ...current, rows: current.rows.map((row) => row.id === id ? { ...row, read_at: readAt } : row) }));
            setSelectedNotification((current) => current?.id === id ? { ...current, read_at: readAt } : current);
            window.dispatchEvent(new Event("fitmetrics:notifications-changed"));
            return true;
        } catch (err) {
            toast.error(toastError(err));
            return false;
        }
    };
    const markAll = async () => {
        try {
            await api("/clerk/notifications", { method: "PATCH", body: { type: activeTab } });
            setState((current) => ({ ...current, rows: current.rows.map((row) => ({ ...row, read_at: serverNow().toISOString() })) }));
            window.dispatchEvent(new Event("fitmetrics:notifications-changed"));
            toast.success("Notifications marked as read.");
        } catch (err) {
            toast.error(toastError(err));
        }
    };
    const openNotification = async (item) => {
        setSelectedNotification(item);
        if (!item.read_at) await markRead(item.id);
    };
    const viewAllNotifications = () => {
        setPage(1);
        if (activeTab === "all") load(1, false);
        else setActiveTab("all");
    };
    const grouped = useMemo(() => state.rows.reduce((groups, item) => { const key = groupLabel(item.created_at); (groups[key] ||= []).push(item); return groups; }, {}), [state.rows]);
    const unread = state.unread_by_type || {};
    const notificationPageCount = Math.max(1, Math.ceil((state.total || 0) / (state.limit || 10)));
    return <>
        {error && <InlineError error={error} onRetry={() => load()} />}
        <div className={styles.notificationPageHeader}>
            <div><h1 className={styles.pageTitle}>Notifications</h1><p className={styles.pageDesc}>Important front desk reminders, member registrations, and gym updates</p></div>
            <div className={styles.notificationHeaderActions}>
                <button className={styles.btnMarkRead} disabled={!state.counts?.unread || loading} onClick={markAll}><i className="fa-solid fa-check-double"></i> Mark All as Read</button>
                <button type="button" className={styles.viewAllButton} aria-label="View all notifications" onClick={viewAllNotifications}>View All</button>
            </div>
        </div>
        <div className={styles.tabsContainer}><div className={styles.tabsScroll}>{tabs.map(([key, label]) => <button key={key} className={`${styles.tabBtn} ${activeTab === key ? styles.tabBtnActive : ""}`} onClick={() => setActiveTab(key)}>{label} <span className={styles.badgeMuted}>{loading ? <Skeleton w={16} h={10} className="fm-skel-inline" /> : key === "all" ? state.counts?.unread || 0 : unread[key] || 0}</span></button>)}</div></div>
        {loading && <SkeletonRegion label="Loading notifications">{Array.from({ length: 5 }, (_, index) => <section key={index}><h3 className="text-secondary mt-4 mb-2"><Skeleton w={84} h={14} /></h3><div className={styles.listCard}><div className="d-flex align-items-start gap-3"><div className={styles.iconBoxPrimary}><Skeleton w={20} h={20} r={4} /></div><div className="flex-grow-1"><div className="d-flex justify-content-between gap-3"><Skeleton w={index % 2 ? 160 : 210} h={15} /><Skeleton w={52} h={11} /></div><Skeleton w={index % 2 ? "78%" : "62%"} h={12} className="mt-2" /><Skeleton w="42%" h={10} className="mt-2" /></div><Skeleton w={82} h={30} r={7} /></div></div></section>)}</SkeletonRegion>}
        {!loading && Object.entries(grouped).map(([group, rows], groupIndex) => <section className={styles.notificationGroup} id={groupIndex === 0 ? "notifications-list" : undefined} key={group}><h3 className={styles.groupHeading}>{group}</h3>{rows.map((item) => <div className={styles.listCard} key={item.id} style={{ opacity: item.read_at ? 0.7 : 1 }} onClick={() => openNotification(item)} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openNotification(item); } }}><div className="d-flex align-items-start gap-3"><div className={styles.iconBoxPrimary}><i className={`fa-solid ${iconFor(item.type)}`}></i></div><div className="flex-grow-1"><h4 className={styles.cardTitle}>{item.title}</h4><p className={styles.cardDesc}>{item.message}</p><span className={styles.cardMetaText}>{relativeTime(item.created_at)}</span></div>{!item.read_at && <button type="button" className={styles.btnActionOutlineSmall} onClick={(event) => { event.stopPropagation(); markRead(item.id); }}>Mark read</button>}</div></div>)}</section>)}
        {!loading && !state.rows.length && <div className="text-center text-secondary py-5">No notifications in this category.</div>}
        {!loading && state.rows.length > 0 && <div className={styles.notificationPagination}>
            <span>Showing {((page - 1) * (state.limit || 10)) + 1}-{Math.min(page * (state.limit || 10), state.total || 0)} of {state.total || 0} notifications</span>
            <div>
                <button type="button" disabled={page <= 1 || loadingMore} onClick={() => { const next = page - 1; setPage(next); load(next, false); }}>Previous</button>
                <span>Page {page} of {notificationPageCount}</span>
                <button type="button" disabled={page >= notificationPageCount || loadingMore} onClick={() => { const next = page + 1; setPage(next); load(next, false); }}>Next</button>
            </div>
        </div>}
        {selectedNotification && <ClerkModal
            title="Notification details"
            icon={iconFor(selectedNotification.type)}
            labelledBy="clerk-notification-detail-title"
            onClose={() => setSelectedNotification(null)}
            footer={<div className="d-flex justify-content-end gap-2">
                {!selectedNotification.read_at && <button type="button" className={styles.notificationModalButtonPrimary} onClick={() => markRead(selectedNotification.id)}>Mark as read</button>}
                <button type="button" className={styles.notificationModalButton} onClick={() => setSelectedNotification(null)}>Close</button>
            </div>}
        >
            <h3 className={styles.notificationDetailTitle}>{selectedNotification.title}</h3>
            <p className={styles.notificationDetailMessage}>{selectedNotification.message}</p>
            <dl className={styles.notificationMetadata}>
                <div><dt>Received</dt><dd>{new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(selectedNotification.created_at))}</dd></div>
                <div><dt>Category</dt><dd>{selectedNotification.type.replaceAll("_", " ")}</dd></div>
                <div><dt>Status</dt><dd>{selectedNotification.read_at ? "Read" : "Unread"}</dd></div>
                {selectedNotification.read_at && <div><dt>Read at</dt><dd>{new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(selectedNotification.read_at))}</dd></div>}
                {selectedNotification.related_member_id && <div><dt>Related member</dt><dd>{selectedNotification.related_member_id}</dd></div>}
                {selectedNotification.announcement_id && <div><dt>Announcement</dt><dd>{selectedNotification.announcement_id}</dd></div>}
            </dl>
        </ClerkModal>}
    </>
}
