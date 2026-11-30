import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { api, getFriendlyError } from "../../lib/api";
import useManilaClock from "../../hooks/useManilaClock";
import StepUpProvider from "../../context/StepUpProvider";
import InlineError from "../ui/InlineError";
import { useToast } from "../ui/toast/useToast";
import { Skeleton } from "../ui/Skeleton";
import clerkStyles from "../clerk/ClerkLayout.module.css";
import styles from "./AdminLayout.module.css";

export default function AdminLayout({ children }) {
    const location = useLocation();
    const navigate = useNavigate();
    const { signOut, profile } = useAuth();
    const toast = useToast();
    const [notificationOpen, setNotificationOpen] = useState(false);
    const [notificationError, setNotificationError] = useState("");
    const notificationRef = useRef(null);

    const handleLogout = async (e) => {
        e.preventDefault();
        await signOut();
        navigate("/login", { replace: true });
    };
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [isChatOpen, setIsChatOpen] = useState(false);
    const [settings, setSettings] = useState(null);
    const [settingsError, setSettingsError] = useState(false);
    const [liveCount, setLiveCount] = useState(null);
    const [liveError, setLiveError] = useState(false);
    const [notifications, setNotifications] = useState(null);
    const now = useManilaClock(liveCount?.updatedAt);
    const closeSidebar = () => setIsSidebarOpen(false);

    const loadSettings = useCallback(async () => {
        try {
            setSettings(await api("/admin/settings"));
            setSettingsError(false);
        } catch {
            setSettingsError(true);
        }
    }, []);
    const refreshLiveCount = useCallback(async () => {
        try {
            setLiveCount(await api("/admin/live-count"));
            setLiveError(false);
        } catch {
            setLiveError(true);
        }
    }, []);
    const refreshNotifications = useCallback(async () => {
        try {
            setNotifications(await api("/admin/notifications/summary"));
            setNotificationError("");
        } catch (error) {
            setNotificationError(getFriendlyError(error));
            throw error;
        }
    }, []);
    const loadNotifications = refreshNotifications;

    useEffect(() => {
        const refresh = () => {
            if (document.visibilityState !== "visible" || !navigator.onLine) return;
            loadSettings();
            refreshLiveCount();
            refreshNotifications().catch(() => {});
        };
        const initialLoad = window.setTimeout(refresh, 0);
        const events = [
            "fitmetrics:notifications-changed",
            "fitmetrics:attendance-changed",
            "fitmetrics:membership-changed",
            "fitmetrics:payment-changed",
        ];
        events.forEach((event) => window.addEventListener(event, refresh));
        const timer = window.setInterval(refresh, 10000);
        return () => {
            window.clearTimeout(initialLoad);
            window.clearInterval(timer);
            events.forEach((event) => window.removeEventListener(event, refresh));
        };
    }, [loadSettings, refreshLiveCount, refreshNotifications]);
    useEffect(() => {
        const close = (event) => {
            if (!notificationRef.current?.contains(event.target)) setNotificationOpen(false);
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
                const readAt = new Date().toISOString();
                await api(`/admin/notifications/${item.id}`, { method: "PATCH" });
                setNotifications((current) => current && ({
                    unread: Math.max(0, current.unread - 1),
                    latest: current.latest.map((notification) =>
                        notification.id === item.id ? { ...notification, read_at: readAt } : notification,
                    ),
                }));
            }
            setNotificationOpen(false);
            window.dispatchEvent(new Event("fitmetrics:notifications-changed"));
            navigate(notificationLink(item));
        } catch (error) {
            toast.error(getFriendlyError(error));
        }
    };
    const markAllNotificationsRead = async () => {
        try {
            await api("/admin/notifications", { method: "PATCH" });
            const readAt = new Date().toISOString();
            setNotifications((current) => current && ({
                unread: 0,
                latest: current.latest.map((item) => ({ ...item, read_at: item.read_at || readAt })),
            }));
            window.dispatchEvent(new Event("fitmetrics:notifications-changed"));
        } catch (error) {
            toast.error(getFriendlyError(error));
        }
    };
    const manilaTime = new Intl.DateTimeFormat("en-PH", {
        timeZone: "Asia/Manila",
        hour: "numeric",
        minute: "2-digit",
    }).format(now);
    const manilaDate = new Intl.DateTimeFormat("en-PH", {
        timeZone: "Asia/Manila",
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
    }).format(now);
    const assistantEnabled = import.meta.env.VITE_ENABLE_ASSISTANT === "true";
    const navSections = [
        {
            label: "Analytics",
            items: [
                {
                    to: "/admin/dashboard",
                    label: "Dashboard",
                    icon: "fa-solid fa-border-all",
                },
                {
                    to: "/admin/churn-analytics",
                    label: "Churn",
                    icon: "fa-solid fa-chart-line",
                },
                {
                    to: "/admin/attendance-analysis",
                    label: "Attendance Analysis",
                    icon: "fa-solid fa-users-viewfinder",
                },
            ],
        },
        {
            label: "Operations",
            items: [
                {
                    to: "/admin/membership-plans",
                    label: "Membership Plans",
                    icon: "fa-regular fa-id-card",
                },
                {
                    to: "/admin/identity-verification",
                    label: "Identity Verification",
                    icon: "fa-solid fa-id-card-clip",
                },
                {
                    to: "/admin/walk-in-customers",
                    label: "Walk-In Customers",
                    icon: "fa-solid fa-person-walking",
                },
                {
                    to: "/admin/announcements",
                    label: "Announcements",
                    icon: "fa-solid fa-bullhorn",
                },
                {
                    to: "/admin/video-tutorials",
                    label: "Video Tutorials",
                    icon: "fa-solid fa-circle-play",
                },
            ],
        },
        {
            label: "Settings",
            items: [
                {
                    to: "/admin/manage-users",
                    label: "Manage Users",
                    icon: "fa-solid fa-users",
                },
                {
                    to: "/admin/settings",
                    label: "Settings & Maintenance",
                    icon: "fa-solid fa-gear",
                },
                {
                    to: "/admin/security",
                    label: "Security",
                    icon: "fa-solid fa-shield-halved",
                },
            ],
        },
        {
            label: "Reports / Tools",
            items: [
                {
                    to: "/admin/reports",
                    label: "Reports",
                    icon: "fa-solid fa-chart-simple",
                },
                {
                    to: "/admin/audit-logs",
                    label: "Audit Logs",
                    icon: "fa-solid fa-clipboard-list",
                },
                {
                    to: "/admin/assistant",
                    label: "Admin AI Assistant",
                    icon: "fa-solid fa-robot",
                },
            ],
        },
    ];

    return (
        <StepUpProvider>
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
                    {navSections.map((section) => (
                        <div className={styles.navSection} key={section.label}>
                            <div className={styles.navSectionLabel}>
                                {section.label}
                            </div>
                            {section.items.map((item) => (
                                <Link
                                    key={item.to}
                                    to={item.to}
                                    onClick={closeSidebar}
                                    className={`${styles.navItem} ${location.pathname === item.to ? styles.active : ""}`}
                                >
                                    <i className={item.icon}></i>
                                    {item.label}
                                </Link>
                            ))}
                        </div>
                    ))}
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
                                Floor: {liveError ? "Unavailable" : `${liveCount?.active ?? "..."} Gym Members`}
                            </div>
                            <span className={styles.branchInfo}>
                                {settings?.gym_name || (settingsError ? "Gym settings unavailable" : "Analyn's Fitness Gym")} · {manilaDate}, {manilaTime}
                            </span>
                        </div>
                    </div>
                    <div className="d-flex align-items-center gap-3">
                        <div className={styles.notificationWrapper} ref={notificationRef}>
                            <button
                                type="button"
                                className={styles.btnNotification}
                                aria-label={`Notifications${notifications?.unread ? `, ${notifications.unread} unread` : ""}`}
                                aria-expanded={notificationOpen}
                                onClick={openNotifications}
                            >
                                <i className="fa-regular fa-bell"></i>
                                {notifications?.unread > 0 && <span className={styles.notificationBadge}>{notifications.unread > 99 ? "99+" : notifications.unread}</span>}
                            </button>
                            {notificationOpen && <div className={styles.notificationPanel} role="dialog" aria-label="Notifications">
                                <div className={styles.notificationPanelHeader}>
                                    <strong>Notifications</strong>
                                    <span>{notifications?.unread ?? 0} unread</span>
                                </div>
                                {!notifications && !notificationError && <div className={styles.notificationMessage}>Loading notifications...</div>}
                                {notificationError && <InlineError error={notificationError} onRetry={refreshNotifications} />}
                                {notifications?.latest?.map((item) => <button
                                    className={styles.notificationItem}
                                    key={item.id}
                                    onClick={() => openNotification(item)}
                                >
                                    <i className={`fa-solid ${item.type === "payment" ? "fa-money-bill" : item.type === "announcement" ? "fa-bullhorn" : "fa-bell"}`}></i>
                                    <span><strong>{item.title}</strong><small>{item.message}</small></span>
                                    {!item.read_at && <b aria-label="Unread"></b>}
                                </button>)}
                                {notifications?.latest?.length === 0 && <div className={styles.notificationMessage}>You're all caught up</div>}
                                <button className={styles.markAllButton} onClick={markAllNotificationsRead}>Mark all as read</button>
                                <Link
                                    className={clerkStyles.viewAllLink}
                                    to="/admin/announcements"
                                    onClick={() => setNotificationOpen(false)}
                                >
                                    View all notifications
                                </Link>
                            </div>}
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
        </StepUpProvider>
    );
}
