import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import { useManilaClock } from "../../hooks/useManilaClock";
import { Skeleton } from "../ui/Skeleton";
import clerkStyles from "../clerk/ClerkLayout.module.css";
import styles from "./AdminLayout.module.css";

export default function AdminLayout({ children }) {
    const location = useLocation();
    const navigate = useNavigate();
    const { signOut, profile } = useAuth();
    const [notificationOpen, setNotificationOpen] = useState(false);
    const [notificationError, setNotificationError] = useState("");
    const [notificationsLoaded, setNotificationsLoaded] = useState(false);
    const notificationRef = useRef(null);

    const handleLogout = async (e) => {
        e.preventDefault();
        await signOut();
        navigate("/login", { replace: true });
    };
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [isChatOpen, setIsChatOpen] = useState(false);
    const [settings, setSettings] = useState(null);
    const [liveCount, setLiveCount] = useState(null);
    const [liveError, setLiveError] = useState(false);
    const now = useManilaClock(liveCount?.updatedAt);
    const [notifications, setNotifications] = useState({
        unread: 0,
        latest: [],
    });

    const closeSidebar = () => setIsSidebarOpen(false);

    const loadNotifications = useCallback(async () => {
        try {
            const summary = await api("/admin/notifications/summary");
            setNotifications(summary);
            setNotificationError("");
            setNotificationsLoaded(true);
            return summary;
        } catch (error) {
            setNotificationError(error.message);
            setNotificationsLoaded(true);
            throw error;
        }
    }, []);

    useEffect(() => {
        const close = (event) => {
            if (!notificationRef.current?.contains(event.target))
                setNotificationOpen(false);
        };
        const escape = (event) => {
            if (event.key === "Escape") setNotificationOpen(false);
        };
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", escape);
        };
    }, []);

    useEffect(() => {
        const refreshHeader = async () => {
            try {
                const [gymSettings, count] = await Promise.all([
                    api("/admin/settings"),
                    api("/admin/live-count"),
                ]);
                setSettings(gymSettings);
                setLiveCount(count);
                setLiveError(false);
            } catch {
                setLiveError(true);
            }
        };
        refreshHeader();
        const initialNotificationLoad = window.setTimeout(() => {
            loadNotifications().catch(() => {});
        }, 0);
        const refresh = () => {
            if (document.visibilityState !== "visible") return;
            refreshHeader();
            loadNotifications().catch(() => {});
        };
        const events = [
            "fitmetrics:notifications-changed",
            "fitmetrics:attendance-changed",
            "fitmetrics:membership-changed",
            "fitmetrics:payment-changed",
        ];
        events.forEach((event) => window.addEventListener(event, refresh));
        const timer = window.setInterval(refresh, 10000);
        return () => {
            window.clearTimeout(initialNotificationLoad);
            window.clearInterval(timer);
            events.forEach((event) =>
                window.removeEventListener(event, refresh),
            );
        };
    }, [loadNotifications]);
    const openNotifications = () => {
        if (!notificationOpen) loadNotifications().catch(() => {});
        setNotificationOpen((open) => !open);
    };
    const notificationLink = (item) => {
        if (item.link?.startsWith("/admin/")) return item.link;
        if (item.type === "payment") return "/admin/reports";
        if (item.type === "registration") return "/admin/manage-users";
        if (item.type === "announcement") return "/admin/announcements";
        if (item.type === "membership_expiry") return "/admin/membership-plans";
        return "/admin/announcements";
    };
    const openNotification = async (item) => {
        try {
            if (!item.read_at) {
                await api(`/admin/notifications/${item.id}`, {
                    method: "PATCH",
                });
            }
            await loadNotifications();
            window.dispatchEvent(new Event("fitmetrics:notifications-changed"));
            setNotificationOpen(false);
            navigate(notificationLink(item));
        } catch (error) {
            setNotificationError(error.message);
        }
    };
    const markAllNotificationsRead = async () => {
        try {
            await api("/admin/notifications", { method: "PATCH" });
            await loadNotifications();
            window.dispatchEvent(new Event("fitmetrics:notifications-changed"));
        } catch (error) {
            setNotificationError(error.message);
        }
    };
    const manilaTime = new Intl.DateTimeFormat("en-PH", {
        timeZone: "Asia/Manila",
        hour: "numeric",
        minute: "2-digit",
    }).format(now);
    const manilaDate = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Manila",
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
    }).format(now);
    const assistantEnabled = import.meta.env.VITE_ENABLE_ASSISTANT === "true";

    return (
        <div className={styles.layoutWrapper}>
            {isSidebarOpen && (
                <div className={styles.backdrop} onClick={closeSidebar}></div>
            )}

            <aside
                className={`${styles.sidebar} ${isSidebarOpen ? styles.sidebarOpen : ""}`}
            >
                <div className={styles.sidebarBrand}>
                    <div className="d-flex align-items-center gap-2">
                        <i className="fa-solid fa-dumbbell fs-4 text-primary"></i>
                        <div>
                            <h2>FITMETRICS</h2>
                            <p>Analyn's Fitness Gym</p>
                        </div>
                    </div>
                    <button
                        className={styles.closeBtn}
                        aria-label="Close navigation menu"
                        onClick={closeSidebar}
                    >
                        <i className="fa-solid fa-xmark"></i>
                    </button>
                </div>

                <nav className={styles.navMenu}>
                    <Link
                        to="/admin/dashboard"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/dashboard" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-border-all"></i>
                        Dashboard
                    </Link>
                    <Link
                        to="/admin/churn-analytics"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/churn-analytics" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-chart-line"></i>
                        Churn Analytics
                    </Link>
                    <Link
                        to="/admin/assistant"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/assistant" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-robot"></i>
                        AI Assistant
                    </Link>
                    <Link
                        to="/admin/predictive-analytics"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/predictive-analytics" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-wand-magic-sparkles"></i>
                        Predictive Analytics
                    </Link>
                    <Link
                        to="/admin/membership-plans"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/membership-plans" ? styles.active : ""}`}
                    >
                        <i className="fa-regular fa-id-card"></i>
                        Membership Plans
                    </Link>
                    <Link
                        to="/admin/attendance-analysis"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/attendance-analysis" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-users-viewfinder"></i>
                        Attendance Analysis
                    </Link>
                    <Link
                        to="/admin/manage-users"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/manage-users" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-users"></i>
                        Manage Users
                    </Link>
                    <Link
                        to="/admin/identity-verification"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/identity-verification" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-id-card-clip"></i>
                        Identity Verification
                    </Link>
                    <Link
                        to="/admin/reports"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/reports" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-chart-simple"></i>
                        Reports
                    </Link>
                    <Link
                        to="/admin/walk-in-customers"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/walk-in-customers" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-person-walking"></i>
                        Walk-in Customers
                    </Link>
                    <Link
                        to="/admin/announcements"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/announcements" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-bullhorn"></i>
                        Announcements
                    </Link>
                    <Link
                        to="/admin/video-tutorials"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/video-tutorials" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-circle-play"></i>
                        Video Tutorials
                    </Link>
                    <Link
                        to="/admin/settings"
                        onClick={closeSidebar}
                        className={`${styles.navItem} ${location.pathname === "/admin/settings" ? styles.active : ""}`}
                    >
                        <i className="fa-solid fa-gear"></i>
                        Settings & Maintenance
                    </Link>
                </nav>

                <div className={styles.logoutWrapper}>
                    <Link
                        to="/login"
                        className={styles.logoutBtn}
                        onClick={handleLogout}
                    >
                        <i className="fa-solid fa-arrow-right-from-bracket"></i>
                        Log Out
                    </Link>
                </div>
            </aside>

            <div className={styles.mainContent}>
                <header className={styles.topbar}>
                    <div className="d-flex align-items-center gap-3">
                        <button
                            className={styles.menuToggle}
                            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
                        >
                            <i className="fa-solid fa-bars"></i>
                        </button>
                        <div className="d-none d-md-flex align-items-center gap-3">
                            <div className={styles.gymStatus}>
                                <span className={styles.statusDot}></span>
                                {liveError
                                    ? "Unavailable"
                                    : `Floor: ${liveCount?.active ?? "..."} Gym Members`}
                            </div>
                            <span className={styles.branchInfo}>
                                {settings?.gym_name || "Analyn's Fitness Gym"} ·{" "}
                                {manilaDate}, {manilaTime}
                            </span>
                        </div>
                    </div>
                    <div className="d-flex align-items-center gap-3">
                        <div
                            className={clerkStyles.notificationWrapper}
                            ref={notificationRef}
                        >
                            <button
                                type="button"
                                className={styles.btnNotification}
                                aria-label={`${notifications.unread} unread notifications`}
                                aria-expanded={notificationOpen}
                                onClick={openNotifications}
                            >
                                <i className="fa-regular fa-bell"></i>
                                {notifications.unread > 0 && (
                                    <span
                                        className={
                                            clerkStyles.notificationBadge
                                        }
                                    >
                                        {notifications.unread > 99
                                            ? "99+"
                                            : notifications.unread}
                                    </span>
                                )}
                            </button>
                            {notificationOpen && (
                                <div
                                    className={clerkStyles.notificationPanel}
                                    role="dialog"
                                    aria-label="Notifications"
                                >
                                    <div
                                        className={
                                            clerkStyles.notificationPanelHeader
                                        }
                                    >
                                        <strong>Notifications</strong>
                                        <span>
                                            {notifications.unread} unread
                                        </span>
                                    </div>
                                    {notificationError && (
                                        <div
                                            className={
                                                clerkStyles.notificationLoading
                                            }
                                        >
                                            Could not load notifications.{" "}
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    loadNotifications().catch(
                                                        () => {},
                                                    )
                                                }
                                            >
                                                Retry
                                            </button>
                                        </div>
                                    )}
                                    {!notificationsLoaded && (
                                        <div
                                            className={
                                                clerkStyles.notificationLoading
                                            }
                                        >
                                            Loading notifications...
                                        </div>
                                    )}
                                    {!notificationError &&
                                        notificationsLoaded &&
                                        !notifications.latest.length && (
                                            <div
                                                className={
                                                    clerkStyles.notificationEmpty
                                                }
                                            >
                                                You're all caught up
                                            </div>
                                        )}
                                    {!notificationError &&
                                        notifications.latest.map((item) => (
                                            <button
                                                className={
                                                    clerkStyles.notificationItem
                                                }
                                                key={item.id}
                                                onClick={() =>
                                                    openNotification(item)
                                                }
                                            >
                                                <i
                                                    className={`fa-solid ${item.type === "payment" ? "fa-money-bill" : item.type === "announcement" ? "fa-bullhorn" : item.type === "registration" ? "fa-user-plus" : "fa-bell"}`}
                                                ></i>
                                                <span>
                                                    <strong>
                                                        {item.title}
                                                    </strong>
                                                    <small>
                                                        {item.message}
                                                    </small>
                                                </span>
                                                {!item.read_at && (
                                                    <b aria-label="Unread"></b>
                                                )}
                                            </button>
                                        ))}
                                    <button
                                        className={clerkStyles.markAllButton}
                                        onClick={markAllNotificationsRead}
                                    >
                                        Mark all as read
                                    </button>
                                    <Link
                                        className={clerkStyles.viewAllLink}
                                        to="/admin/announcements"
                                        onClick={() =>
                                            setNotificationOpen(false)
                                        }
                                    >
                                        View all notifications
                                    </Link>
                                </div>
                            )}
                        </div>
                        <div className={styles.userInfo}>
                            <img
                                src={profile?.avatar_url || "/placeholder.png"}
                                alt="Admin Avatar"
                                className={styles.avatarImg}
                            />
                            <div className="d-none d-sm-block">
                                {profile ? (
                                    <h4>{profile.full_name}</h4>
                                ) : (
                                    <Skeleton w={120} h={14} />
                                )}
                                {profile ? (
                                    <p>Gym Owner / Admin</p>
                                ) : (
                                    <Skeleton w={90} h={10} />
                                )}
                            </div>
                        </div>
                    </div>
                </header>

                <main className={styles.pageContent}>{children}</main>
            </div>

            {assistantEnabled && (
                <button
                    className={styles.floatingChatBtn}
                    onClick={() => setIsChatOpen(!isChatOpen)}
                >
                    <i className="fa-solid fa-robot"></i>
                </button>
            )}

            {isChatOpen && (
                <div className={styles.chatPanel}>
                    <div className={styles.chatHeader}>
                        <div className="d-flex align-items-center gap-2">
                            <i className="fa-solid fa-robot"></i>
                            <span>FITMETRICS Assistant</span>
                        </div>
                        <button
                            aria-label="Close assistant"
                            onClick={() => setIsChatOpen(false)}
                        >
                            <i className="fa-solid fa-xmark"></i>
                        </button>
                    </div>
                    <div className={styles.chatBody}>
                        <div className={styles.chatMessage}>
                            How can I help you manage the gym today?
                        </div>
                    </div>
                    <div className={styles.chatFooter}>
                        <input type="text" placeholder="Type a message..." />
                        <button>
                            <i className="fa-solid fa-paper-plane"></i>
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
