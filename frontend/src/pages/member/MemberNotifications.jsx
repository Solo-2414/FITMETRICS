/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useState } from "react";
import MemberLayout from "../../components/member/MemberLayout";
import styles from "./MemberNotifications.module.css";
import InlineError from "../../components/ui/InlineError";
import { api } from "../../lib/api";
import { Skeleton, SkeletonRegion } from "../../components/ui/Skeleton";
import { toastError, useToast } from "../../components/ui/toast/useToast";
import { serverNow, serverNowMs } from "../../lib/serverTime";

const PAGE_SIZE = 20;

const relativeTime = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Date unavailable";
    const seconds = Math.max(1, Math.floor((serverNowMs() - date.getTime()) / 1000));
    if (seconds < 60) return `${seconds}s ago`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
};

const groupLabel = (value) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Earlier";
    const format = (item) =>
        new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Manila",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).format(item);
    const toUtcDay = (day) => {
        const [year, month, dateOfMonth] = day.split("-").map(Number);
        return Date.UTC(year, month - 1, dateOfMonth);
    };
    const days = (toUtcDay(format(serverNow())) - toUtcDay(format(date))) / 86400000;
    return days === 0 ? "Today" : days === 1 ? "Yesterday" : "Earlier";
};

const iconFor = (type) =>
    type === "payment"
        ? "fa-money-bill"
        : type === "announcement"
          ? "fa-bullhorn"
          : type === "membership_expiry" || type === "alert"
            ? "fa-clock"
            : type === "registration"
              ? "fa-user-plus"
              : type === "workout"
                ? "fa-dumbbell"
                : "fa-bell";

export default function MemberNotifications() {
    const [activeTab, setActiveTab] = useState("all");
    const [notifications, setNotifications] = useState([]);
    const [page, setPage] = useState(1);
    const [selectedNotification, setSelectedNotification] = useState(null);
    const [error, setError] = useState("");
    const [modalError, setModalError] = useState("");
    const [loading, setLoading] = useState(true);
    const toast = useToast();

    const loadNotifications = useCallback(async () => {
        try {
            const rows = await api("/member/notifications");
            setNotifications(rows || []);
            setError("");
            setPage(1);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadNotifications();
    }, [loadNotifications]);

    useEffect(() => {
        if (!selectedNotification) return undefined;
        const closeOnEscape = (event) => {
            if (event.key === "Escape") setSelectedNotification(null);
        };
        window.addEventListener("keydown", closeOnEscape);
        return () => window.removeEventListener("keydown", closeOnEscape);
    }, [selectedNotification]);

    const markRead = async (id, showErrorInModal = false) => {
        try {
            const updated = await api(`/member/notifications/${id}`, {
                method: "PATCH",
            });
            setNotifications((rows) =>
                rows.map((row) =>
                    row.id === id
                        ? { ...row, read_at: updated.read_at || serverNow().toISOString() }
                        : row,
                ),
            );
            setSelectedNotification((current) =>
                current?.id === id
                    ? {
                          ...current,
                          read_at: updated.read_at || serverNow().toISOString(),
                      }
                    : current,
            );
            setModalError("");
        } catch (err) {
            if (showErrorInModal) setModalError(err.message);
            else toast.error(toastError(err));
        }
    };

    const markAll = async () => {
        try {
            await api("/member/notifications", { method: "PATCH" });
            const readAt = serverNow().toISOString();
            setNotifications((rows) =>
                rows.map((row) => ({ ...row, read_at: row.read_at || readAt })),
            );
        } catch (err) {
            toast.error(toastError(err));
        }
    };

    const filteredNotifications = useMemo(
        () =>
            activeTab === "unread"
                ? notifications.filter((item) => !item.read_at)
                : notifications,
        [activeTab, notifications],
    );
    const visibleNotifications = useMemo(
        () => filteredNotifications.slice(0, page * PAGE_SIZE),
        [filteredNotifications, page],
    );
    const groupedNotifications = useMemo(
        () =>
            visibleNotifications.reduce((groups, item) => {
                const group = groupLabel(item.created_at);
                (groups[group] ||= []).push(item);
                return groups;
            }, {}),
        [visibleNotifications],
    );
    const unreadCount = notifications.filter((item) => !item.read_at).length;

    const openDetails = async (notification) => {
        setSelectedNotification(notification);
        setModalError("");
        if (!notification.read_at) {
            await markRead(notification.id, true);
        }
    };

    const openFromKeyboard = (event, notification) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openDetails(notification);
        }
    };

    return (
        <MemberLayout>
            {error && (
                <InlineError
                    error={error}
                    onRetry={() => {
                        setError("");
                        setLoading(true);
                        loadNotifications();
                    }}
                />
            )}
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3">
                <div>
                    <h1 className={styles.pageTitle}>Notifications</h1>
                    <p className={styles.pageDesc}>
                        Stay updated with your membership status, gym
                        announcements, and messages from your coach.
                    </p>
                </div>
            </div>

            <div className={styles.tabsContainer}>
                <div className={styles.tabsScroll}>
                    <button
                        className={`${styles.tabBtn} ${activeTab === "all" ? styles.tabBtnActive : ""}`}
                        onClick={() => {
                            setActiveTab("all");
                            setPage(1);
                        }}
                    >
                        All Notifications{" "}
                        <span className={styles.badgeMuted}>
                            {loading ? (
                                <Skeleton
                                    w={16}
                                    h={10}
                                    className="fm-skel-inline"
                                />
                            ) : (
                                notifications.length
                            )}
                        </span>
                    </button>
                    <button
                        className={`${styles.tabBtn} ${activeTab === "unread" ? styles.tabBtnActive : ""}`}
                        onClick={() => {
                            setActiveTab("unread");
                            setPage(1);
                        }}
                    >
                        Unread{" "}
                        <span className={styles.badgeMuted}>
                            {loading ? (
                                <Skeleton
                                    w={16}
                                    h={10}
                                    className="fm-skel-inline"
                                />
                            ) : (
                                unreadCount
                            )}
                        </span>
                    </button>
                </div>
                <button
                    className={styles.btnMarkRead}
                    disabled={!unreadCount || loading}
                    onClick={markAll}
                >
                    <i className="fa-solid fa-check-double"></i> Mark all as read
                </button>
            </div>

            {loading && (
                <SkeletonRegion label="Loading notifications">
                    {Array.from({ length: 5 }, (_, index) => (
                        <section key={index}>
                            <h3 className="text-secondary mt-4 mb-2">
                                <Skeleton w={84} h={14} />
                            </h3>
                            <div className={styles.listCard}>
                                <div className="d-flex align-items-start gap-3">
                                    <div className={styles.iconBoxPrimary}>
                                        <Skeleton w={20} h={20} r={4} />
                                    </div>
                                    <div className="flex-grow-1">
                                        <Skeleton
                                            w={index % 2 ? 160 : 210}
                                            h={15}
                                        />
                                        <Skeleton
                                            w={index % 2 ? "78%" : "62%"}
                                            h={12}
                                            className="mt-2"
                                        />
                                        <Skeleton
                                            w="42%"
                                            h={10}
                                            className="mt-2"
                                        />
                                    </div>
                                </div>
                            </div>
                        </section>
                    ))}
                </SkeletonRegion>
            )}

            {!loading &&
                Object.entries(groupedNotifications).map(([group, rows]) => (
                    <section key={group}>
                        <h3 className="text-secondary mt-4 mb-2">{group}</h3>
                        {rows.map((item) => (
                            <div
                                className={styles.listCard}
                                key={item.id}
                                style={{ opacity: item.read_at ? 0.7 : 1 }}
                                onClick={() => openDetails(item)}
                                onKeyDown={(event) => openFromKeyboard(event, item)}
                                role="button"
                                tabIndex={0}
                                aria-label={`View notification: ${item.title}`}
                            >
                                <div className="d-flex align-items-start gap-3">
                                    <div className={styles.iconBoxPrimary}>
                                        <i
                                            className={`fa-solid ${iconFor(item.type)}`}
                                            aria-hidden="true"
                                        ></i>
                                    </div>
                                    <div className="flex-grow-1">
                                        <h4 className={styles.cardTitle}>
                                            {item.title}
                                        </h4>
                                        <p className={styles.cardDesc}>
                                            {item.message}
                                        </p>
                                        <span className={styles.cardMetaText}>
                                            {relativeTime(item.created_at)}
                                        </span>
                                    </div>
                                    {!item.read_at && (
                                        <button
                                            type="button"
                                            className={styles.btnActionOutlineSmall}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                markRead(item.id);
                                            }}
                                        >
                                            Mark read
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </section>
                ))}

            {!loading && !error && !filteredNotifications.length && (
                <div className="text-center text-secondary py-5">
                    {activeTab === "unread"
                        ? "You're all caught up."
                        : "No notifications yet."}
                </div>
            )}

            {!loading && visibleNotifications.length < filteredNotifications.length && (
                <button
                    className={styles.btnMarkRead}
                    type="button"
                    onClick={() => {
                        setPage((current) => current + 1);
                    }}
                >
                    Load more
                </button>
            )}

            {selectedNotification && (
                <div
                    className={styles.modalOverlay}
                    onClick={() => setSelectedNotification(null)}
                >
                    <div
                        className={styles.modalContent}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="notification-detail-title"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className={styles.modalHeader}>
                            <h2 id="notification-detail-title">
                                Notification details
                            </h2>
                            <button
                                type="button"
                                aria-label="Close notification details"
                                onClick={() => setSelectedNotification(null)}
                            >
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <div className={styles.modalBody}>
                            {modalError && (
                                <InlineError error={modalError} />
                            )}
                            <span className={styles.cardMetaText}>
                                {relativeTime(selectedNotification.created_at)}
                            </span>
                            <h3 className={styles.modalTitle}>
                                {selectedNotification.title}
                            </h3>
                            <p className={styles.modalMessage}>
                                {selectedNotification.message}
                            </p>
                        </div>
                    </div>
                </div>
            )}
        </MemberLayout>
    );
}
