import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./AdminAnnouncements.module.css";
import { api } from "../../lib/api";
import { Skeleton, SkeletonKpiCards, SkeletonRegion } from "../../components/ui/Skeleton";
import InlineError from "../../components/ui/InlineError";
import { toastError, useToast } from "../../components/ui/toast/useToast";
import { useConfirm } from "../../components/ui/toast/useConfirm";

const formatDate = (value) => value
    ? new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
    : "No date";
const manilaDateTimeValue = (value) => {
    if (!value) return "";
    const date = new Date(new Date(value).getTime() + 8 * 60 * 60 * 1000);
    return date.toISOString().slice(0, 16);
};
const manilaDateTimeIso = (value) => {
    if (!value) return null;
    const [date, time] = value.split("T");
    const [year, month, day] = date.split("-").map(Number);
    const [hours, minutes] = time.split(":").map(Number);
    return new Date(Date.UTC(year, month - 1, day, hours - 8, minutes)).toISOString();
};
const audienceLabel = (value) => ({ all: "Everyone", member: "Members", clerk: "Clerks", admin: "Admins" }[value] || value);

export default function AdminAnnouncements() {
    const toast = useToast();
    const confirm = useConfirm();
    const [announcements, setAnnouncements] = useState([]);
    const [summary, setSummary] = useState({});
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [bodyLength, setBodyLength] = useState(0);
    const [publishMode, setPublishMode] = useState("published");
    const formRef = useRef(null);
    const [statusFilter, setStatusFilter] = useState("all");
    const [audienceFilter, setAudienceFilter] = useState("all");
    const [search, setSearch] = useState("");
    const [announcementPage, setAnnouncementPage] = useState(1);
    const [editAnnouncement, setEditAnnouncement] = useState(null);
    const [editDraft, setEditDraft] = useState({ title: "", body: "", audience: "all", publish_at: "", expires_at: "", pinned: false });

    const fetchAnnouncements = () => Promise.all([
        api("/admin/announcements"),
        api("/admin/announcements/summary"),
    ]);
    const load = async () => {
        setLoading(true);
        try {
            const [list, totals] = await fetchAnnouncements();
            setAnnouncements(list);
            setSummary(totals);
            setError("");
        } catch (err) { setError(err.message); } finally { setLoading(false); }
    };
    useEffect(() => {
        let cancelled = false;
        fetchAnnouncements().then(([list, totals]) => {
            if (!cancelled) { setAnnouncements(list); setSummary(totals); setError(""); setLoading(false); }
        }).catch((err) => { if (!cancelled) { setError(err.message); setLoading(false); } });
        return () => { cancelled = true; };
    }, []);

    const filteredAnnouncements = useMemo(() => {
        const query = search.trim().toLowerCase();
        return announcements.filter((item) =>
            (statusFilter === "all" || item.status === statusFilter)
            && (audienceFilter === "all" || item.audience === audienceFilter)
            && (!query || `${item.title} ${item.body}`.toLowerCase().includes(query)));
    }, [announcements, statusFilter, audienceFilter, search]);
    const visibleAnnouncements = filteredAnnouncements.slice((announcementPage - 1) * 4, announcementPage * 4);

    const updateAnnouncement = async (id, updates) => {
        const updated = await api(`/admin/announcements/${id}`, { method: "PATCH", body: updates });
        setAnnouncements((items) => items.map((item) => item.id === id ? { ...item, ...updated } : item));
        await load();
        return updated;
    };
    const handleAnnouncementUpdate = async (id, updates, successMessage) => {
        try {
            const updated = await updateAnnouncement(id, updates);
            if (updated.warning) toast.warning(updated.warning);
            else toast.success(successMessage);
        } catch (err) {
            toast.error(toastError(err));
        }
    };

    const createAnnouncement = async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const status = form.get("status");
        const sendEmail = form.get("send_email") === "on";
        if (sendEmail && status === "published") {
            const count = Number(summary.active_recipients?.[form.get("audience")] ?? summary.active_recipients?.all ?? 0);
            if (!await confirm({ title: "Send announcement?", message: `This will send an email to exactly ${count} active recipient${count === 1 ? "" : "s"}. Continue?` })) return;
        }
        setSaving(true);
        try {
            const created = await api("/admin/announcements", { method: "POST", body: {
                title: form.get("title"), body: form.get("body"), audience: form.get("audience"),
                status,
                publish_at: status === "scheduled" ? manilaDateTimeIso(form.get("publish_at")) : null,
                expires_at: status === "draft" ? null : manilaDateTimeIso(form.get("expires_at")),
                pinned: form.get("pinned") === "on", send_email: sendEmail,
            }});
            setAnnouncements((items) => [created, ...items]);
            formRef.current?.reset();
            setBodyLength(0);
            setPublishMode("published");
            await load();
            if (created.warning) toast.warning(created.warning);
            else toast.success(status === "draft" ? "Draft saved." : status === "scheduled" ? "Announcement scheduled." : "Announcement published.");
        } catch (err) { toast.error(toastError(err)); } finally { setSaving(false); }
    };

    const removeAnnouncement = async (item) => {
        if (!await confirm({ title: item.status === "draft" ? "Delete draft?" : "Archive announcement?", message: item.status === "draft" ? "Delete this draft?" : "Archive this announcement?", danger: true })) return;
        try {
            await api(`/admin/announcements/${item.id}`, { method: "DELETE" });
            await load();
            toast.success(item.status === "draft" ? "Draft deleted." : "Announcement archived.");
        } catch (err) { toast.error(err.message); }
    };

    const openEditModal = (item) => {
        setEditAnnouncement(item);
        setEditDraft({
            title: item.title || "",
            body: item.body || "",
            audience: item.audience || "all",
            publish_at: manilaDateTimeValue(item.publish_at),
            expires_at: manilaDateTimeValue(item.expires_at),
            pinned: Boolean(item.pinned),
        });
    };
    const saveAnnouncementEdit = async (event) => {
        event.preventDefault();
        if (!editAnnouncement) return;
        try {
            const updates = {
                title: editDraft.title,
                body: editDraft.body,
                pinned: editDraft.pinned,
            };
            if (editAnnouncement.status !== "published") {
                updates.audience = editDraft.audience;
                updates.publish_at = manilaDateTimeIso(editDraft.publish_at);
                updates.expires_at = manilaDateTimeIso(editDraft.expires_at);
            }
            await updateAnnouncement(editAnnouncement.id, updates);
            setEditAnnouncement(null);
            toast.success("Announcement updated.");
        } catch (err) {
            toast.error(toastError(err));
        }
    };

    return (
        <>
            {error && <InlineError error={error} onRetry={load} />}
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-3" data-aos="fade-down">
                <div><h1 className={styles.pageTitle}>Announcements</h1><p className={styles.pageDesc}>Post updates, holiday schedules, and gym notices for members and staff</p></div>
                <button className={styles.btnPrimary} onClick={() => document.getElementById("create-announcement")?.scrollIntoView({ behavior: "smooth" })}><i className="fa-solid fa-plus"></i> Create Announcement</button>
            </div>

            {loading ? <SkeletonKpiCards count={3} colClass="col-12 col-md-4" labels={["Published announcements", "In-app deliveries", "Read rate"]} icons={["fa-bullhorn", "fa-users", "fa-chart-line"]} /> : <div className="row g-3 mb-5 fm-fade-in" data-aos="fade-up">
                {[
                    ["Published announcements", summary.active ?? announcements.filter((item) => item.status === "published").length, "fa-bullhorn", styles.iconBoxPrimary],
                    ["In-app deliveries", summary.delivered ?? 0, "fa-users", styles.iconBoxSecondary],
                    ["Read rate", `${summary.readRate ?? 0}%`, "fa-chart-line", styles.iconBoxSuccess],
                ].map(([label, value, icon, iconStyle]) => <div className="col-12 col-md-4" key={label}><div className={styles.kpiCard}><div className={styles.kpiHeader}><span>{label}</span><div className={iconStyle}><i className={`fa-solid ${icon}`}></i></div></div><h3 className={styles.kpiValue}>{value}</h3><span className={styles.kpiSub}>Based on current announcement delivery data</span></div></div>)}
            </div>}

            <div className="row g-4">
                <div className="col-12 col-xl-8" data-aos="fade-right">
                    <div className="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center mb-4 gap-3"><div className="d-flex align-items-center gap-3"><h4 className={styles.sectionTitle}>Announcements</h4><span className={styles.countBadge}>{filteredAnnouncements.length} Total</span></div></div>
                    <div className={styles.listFilters}>
                        <input type="search" value={search} onChange={(event) => { setSearch(event.target.value); setAnnouncementPage(1); }} placeholder="Search announcements..." />
                        <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setAnnouncementPage(1); }}>
                            <option value="all">All statuses</option>
                            <option value="published">Published</option>
                            <option value="scheduled">Scheduled</option>
                            <option value="draft">Draft</option>
                            <option value="expired">Expired</option>
                            <option value="archived">Archived</option>
                        </select>
                        <select value={audienceFilter} onChange={(event) => { setAudienceFilter(event.target.value); setAnnouncementPage(1); }}>
                            <option value="all">All audiences</option>
                            <option value="member">Members</option>
                            <option value="clerk">Clerks</option>
                            <option value="admin">Admins</option>
                        </select>
                    </div>
                    {loading ? <SkeletonRegion label="Loading announcements" className="d-flex flex-column gap-3">{Array.from({ length: 4 }, (_, index) => <div className={styles.announcementCard} key={index} aria-hidden="true"><div className="d-flex justify-content-between align-items-start mb-3 flex-wrap gap-2"><Skeleton w={82} h={20} r={999} /><Skeleton w={52} h={18} r={999} /></div><div className={styles.metaText}><Skeleton w="82%" h={11} /></div><Skeleton w="64%" h={18} className="mb-2" /><Skeleton w="96%" h={12} className="mb-2" /><Skeleton w="78%" h={12} /><div className="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center mt-4 gap-3"><div className={styles.cardMetrics}><Skeleton w={86} h={11} /><span className={styles.metricSeparator}>•</span><Skeleton w={52} h={11} /><span className={styles.metricSeparator}>•</span><Skeleton w={96} h={11} /></div><div className="d-flex gap-2 flex-wrap"><Skeleton w={70} h={30} r={6} /><Skeleton w={58} h={30} r={6} /><Skeleton w={32} h={30} r={6} /></div></div></div>)}</SkeletonRegion> : filteredAnnouncements.length === 0 ? <div className="text-secondary py-5">No announcements match the selected filters.</div> : <div className="d-flex flex-column gap-3 fm-fade-in">
                        {visibleAnnouncements.map((item) => <div className={item.status === "expired" || item.status === "archived" ? styles.announcementCardInactive : styles.announcementCard} key={item.id}>
                            <div className="d-flex justify-content-between align-items-start mb-3 flex-wrap gap-2"><span className={item.status === "published" ? styles.statusPublished : styles.statusCompleted}><span className={item.status === "published" ? styles.dotGreen : styles.dotGray}></span> {item.status}</span>{item.pinned && <span className={styles.statusPinned}><i className="fa-solid fa-thumbtack"></i> Pinned</span>}</div>
                            <div className={styles.metaText}><i className="fa-regular fa-clock"></i> {audienceLabel(item.audience)} · Published {formatDate(item.publish_at)} · Expires {formatDate(item.expires_at)}</div>
                            <h3 className={styles.cardTitle}>{item.title}</h3><p className={styles.cardDesc}>{item.body}</p>
                            <div className="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center mt-4 gap-3"><div className={styles.cardMetrics}><span><i className="fa-regular fa-bell"></i> {item.delivery?.inAppDelivered ?? 0} delivered</span><span className={styles.metricSeparator}>•</span><span>{item.delivery?.readRate ?? 0}% read</span><span className={styles.metricSeparator}>•</span><span><i className="fa-regular fa-envelope"></i> {item.delivery?.emailsSent ?? 0}/{item.email_total ?? 0} emails sent</span></div><div className="d-flex gap-2 flex-wrap">
                                {item.status === "draft" && <button className={styles.btnActionSecondary} onClick={() => handleAnnouncementUpdate(item.id, { status: "published" }, "Announcement published.")}><i className="fa-solid fa-paper-plane"></i> Publish</button>}
                                {item.status !== "archived" && <button className={styles.btnActionIconOutline} onClick={() => handleAnnouncementUpdate(item.id, { pinned: !item.pinned }, item.pinned ? "Announcement unpinned." : "Announcement pinned.")}><i className="fa-solid fa-thumbtack"></i> {item.pinned ? "Unpin" : "Pin"}</button>}
                                {item.status !== "archived" && <button className={styles.btnActionIcon} onClick={() => openEditModal(item)}><i className="fa-solid fa-pen"></i></button>}
                                <button className={styles.btnActionIconDanger} onClick={() => removeAnnouncement(item)}><i className="fa-regular fa-trash-can"></i></button>
                            </div></div>
                        </div>)}
                    </div>}
                    {filteredAnnouncements.length > 4 && <div className={styles.pagination}>
                        <button type="button" disabled={announcementPage === 1} onClick={() => setAnnouncementPage((value) => value - 1)}>Previous</button>
                        <span>Page {announcementPage} of {Math.ceil(filteredAnnouncements.length / 4)}</span>
                        <button type="button" disabled={announcementPage * 4 >= filteredAnnouncements.length} onClick={() => setAnnouncementPage((value) => value + 1)}>Next</button>
                    </div>}
                </div>

                <div className="col-12 col-xl-4" id="create-announcement" data-aos="fade-left">
                    <div className={styles.formCard}><div className="d-flex justify-content-between align-items-start mb-4 pb-3 border-bottom border-secondary"><div><h3 className={styles.formTitle}>Create Announcement</h3><p className={styles.formDesc}>Dispatches to Member Portal & In-App Notification</p></div><div className={styles.iconBoxPrimarySmall}><i className="fa-solid fa-paper-plane"></i></div></div>
                        <form ref={formRef} onSubmit={createAnnouncement}>
                            {/* field-error: required-field indicator */}
                            <div className="mb-3"><label className={styles.formLabel}>Announcement Title <span className="text-danger">*</span></label><input className={styles.formInput} name="title" minLength="3" maxLength="120" required /></div>
                            {/* field-error: required-field indicator */}
                            <div className="mb-3"><label className={styles.formLabel}>Target Audience</label><select className={styles.formInput} name="audience" defaultValue="all"><option value="all">Everyone</option><option value="member">Members</option><option value="clerk">Clerks</option><option value="admin">Admins</option></select></div>
                            {/* field-error: required-field indicator */}
                            <div className="mb-3"><label className={styles.formLabel}>Message Text <span className="text-danger">*</span></label><textarea className={styles.formTextarea} name="body" rows="3" maxLength="500" required onChange={(event) => setBodyLength(event.target.value.length)} /><div className="d-flex justify-content-between mt-2"><span className={styles.helperText}>Plain text only</span><span className={styles.helperText}>{bodyLength}/500</span></div></div>
                            <div className="mb-3"><label className={styles.formLabel}>Publish</label><select className={styles.formInput} name="status" value={publishMode} onChange={(event) => setPublishMode(event.target.value)}><option value="published">Publish now</option><option value="scheduled">Schedule</option><option value="draft">Save as draft</option></select></div>
                            <div className={styles.scheduleGrid}>
                                <div><label className={styles.formLabel}>Publish date and time (for scheduled)</label><input className={styles.formInputDate} type="datetime-local" name="publish_at" disabled={publishMode !== "scheduled"} /></div>
                                <div><label className={styles.formLabel}>Expiry (optional)</label><input className={styles.formInputDate} type="datetime-local" name="expires_at" disabled={publishMode !== "scheduled"} /></div>
                            </div>
                            <div className={styles.createOptions}>
                                <label><input type="checkbox" name="pinned" id="announcement-pinned" /> Pin to member portal</label>
                                <label><input type="checkbox" name="send_email" id="announcement-email" /> Send by email</label>
                            </div>
                            <div className={styles.createAction}><button className={styles.btnPrimaryFull} type="submit" disabled={saving}><i className="fa-solid fa-paper-plane"></i> {saving ? "Saving..." : "Create Announcement"}</button></div>
                        </form>
                    </div>
                </div>
            </div>
            {editAnnouncement && (
                <div className={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="edit-announcement-title">
                    <div className={styles.modalContent}>
                        <div className={styles.modalHeader}>
                            <h3 id="edit-announcement-title">Edit Announcement</h3>
                            <button type="button" onClick={() => setEditAnnouncement(null)} aria-label="Close edit announcement">×</button>
                        </div>
                        <form onSubmit={saveAnnouncementEdit} className={styles.modalBody}>
                            <label className={styles.formLabel}>Announcement Title<input className={styles.formInput} value={editDraft.title} onChange={(event) => setEditDraft((current) => ({ ...current, title: event.target.value }))} required minLength={3} maxLength={120} /></label>
                            <label className={styles.formLabel}>Target Audience<select className={styles.formInput} value={editDraft.audience} onChange={(event) => setEditDraft((current) => ({ ...current, audience: event.target.value }))}><option value="all">Everyone</option><option value="member">Members</option><option value="clerk">Clerks</option><option value="admin">Admins</option></select></label>
                            <label className={styles.formLabel}>Message<textarea className={styles.formTextarea} value={editDraft.body} onChange={(event) => setEditDraft((current) => ({ ...current, body: event.target.value }))} required maxLength={500} rows={5} /></label>
                            <div className={styles.modalDateGrid}>
                                <label className={styles.formLabel}>Publish date and time<input className={styles.formInputDate} type="datetime-local" value={editDraft.publish_at} onChange={(event) => setEditDraft((current) => ({ ...current, publish_at: event.target.value }))} /></label>
                                <label className={styles.formLabel}>Expiry (optional)<input className={styles.formInputDate} type="datetime-local" value={editDraft.expires_at} onChange={(event) => setEditDraft((current) => ({ ...current, expires_at: event.target.value }))} /></label>
                            </div>
                            <label className={styles.modalCheck}><input type="checkbox" checked={editDraft.pinned} onChange={(event) => setEditDraft((current) => ({ ...current, pinned: event.target.checked }))} /> Pin to member portal</label>
                            <div className={styles.modalFooter}><button type="button" className={styles.btnActionSecondary} onClick={() => setEditAnnouncement(null)}>Cancel</button><button type="submit" className={styles.btnPrimaryFull}>Save Changes</button></div>
                        </form>
                    </div>
                </div>
            )}
        </>
    );
}
