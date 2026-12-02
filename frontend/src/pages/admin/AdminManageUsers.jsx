import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { capitalizeFirstLetter } from "../../lib/formatters";
import { toastError, useToast } from "../../components/ui/toast/useToast";
import styles from "./AdminManageUsers.module.css";
import InlineError from "../../components/ui/InlineError";
import { SkeletonKpiCards, SkeletonTable } from "../../components/ui/Skeleton";
import { useAuth } from "../../context/AuthContext";
import useDialogA11y from "../../hooks/useDialogA11y";
import { useConfirm } from "../../components/ui/toast/useConfirm";

const initialForm = { email: "", username: "", password: "", full_name: "", role: "member", status: "active" };

export default function AdminManageUsers() {
    const { profile } = useAuth();
    const [users, setUsers] = useState([]);
    const [search, setSearch] = useState("");
    const [role, setRole] = useState("");
    const [status, setStatus] = useState("");
    const [form, setForm] = useState(initialForm);
    const [selected, setSelected] = useState(null);
    const [showAddModal, setShowAddModal] = useState(false);
    const [showEditModal, setShowEditModal] = useState(false);
    const [showViewModal, setShowViewModal] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [modalError, setModalError] = useState("");
    const [userDetails, setUserDetails] = useState(null);
    const [plans, setPlans] = useState([]);
    const [membershipForm, setMembershipForm] = useState({ membershipId: "", plan_id: "", status: "active", start_date: "", end_date: "" });
    const [summary, setSummary] = useState(null);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const requestId = useRef(0);
    const detailsRequestId = useRef(0);
    const toast = useToast();
    const confirm = useConfirm();
    const dialogRef = useDialogA11y(showAddModal || showEditModal || showViewModal, () => {
        setShowAddModal(false);
        setShowEditModal(false);
        setShowViewModal(false);
    });

    const loadUsers = useCallback(async () => {
        const request = ++requestId.current;
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (search) params.set("search", search);
            if (role) params.set("role", role);
            if (status) params.set("status", status);
            const result = await api(`/users?${params.toString()}`);
            if (request === requestId.current) setUsers(result);
            setError("");
        } catch (err) { setError(err.message); } finally { setLoading(false); }
    }, [role, search, status]);
    useEffect(() => { const timer = setTimeout(() => { setPage(1); loadUsers(); }, 250); return () => clearTimeout(timer); }, [loadUsers]);
    useEffect(() => { api("/users/summary").then(setSummary).catch(() => {}); }, []);
    useEffect(() => { api("/membership-plans").then(setPlans).catch((err) => setError(err.message)); }, []);
    useEffect(() => {
        const refresh = () => {
            if (document.visibilityState !== "visible") return;
            loadUsers();
            api("/users/summary")
                .then(setSummary)
                .catch((err) => setError(err.message));
        };
        const events = [
            "fitmetrics:users-changed",
            "fitmetrics:membership-changed",
            "fitmetrics:payment-changed",
        ];
        events.forEach((event) => window.addEventListener(event, refresh));
        const timer = window.setInterval(refresh, 15000);
        return () => {
            window.clearInterval(timer);
            events.forEach((event) => window.removeEventListener(event, refresh));
        };
    }, [loadUsers]);
    useEffect(() => {
        const close = (event) => {
            if (event.key !== "Escape") return;
            setShowAddModal(false); setShowEditModal(false); setShowViewModal(false);
        };
        window.addEventListener("keydown", close);
        return () => window.removeEventListener("keydown", close);
    }, []);

    const updateForm = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
    const addUser = async (event) => {
        event.preventDefault(); setSaving(true); setModalError("");
        if (!form.full_name.trim() || !form.email.trim() || form.password.length < 8) {
            const message = "Full name, email, and a password of at least 8 characters are required.";
            setModalError(message);
            toast.warning(message);
            setSaving(false);
            return;
        }
        try {
            const created = await api("/users", { method: "POST", body: form });
            window.dispatchEvent(new Event("fitmetrics:users-changed"));
            setUsers((current) => [created, ...current]); setPage(1); setShowAddModal(false); setForm(initialForm); toast.success("User created.");
        } catch (err) { setModalError(err.message); toast.error(toastError(err)); } finally { setSaving(false); }
    };
    const updateUser = async (event) => {
        event.preventDefault(); setSaving(true); setModalError("");
        try {
            const updated = await api(`/users/${selected.id}`, { method: "PATCH", body: { role: form.role, status: form.status, full_name: form.full_name, phone: form.phone } });
            setUsers((current) => current.map((user) => user.id === updated.id ? updated : user));
            window.dispatchEvent(new Event("fitmetrics:users-changed"));
            setSelected(updated); setShowEditModal(false); toast.success("User updated.");
        } catch (err) { setModalError(err.message); toast.error(toastError(err)); } finally { setSaving(false); }
    };
    const loadUserDetails = async (user) => {
        const request = ++detailsRequestId.current;
        setUserDetails(null);
        setMembershipForm({ membershipId: "", plan_id: "", status: "active", start_date: "", end_date: "" });
        try {
            const details = await api(`/users/${user.id}/details`);
            if (request !== detailsRequestId.current) return;
            setUserDetails(details);
            const membership = details.memberships?.find((item) => item.status === "active") || details.memberships?.[0];
            setMembershipForm(membership ? { membershipId: membership.id, plan_id: membership.plan_id, status: membership.status, start_date: membership.start_date, end_date: membership.end_date } : { membershipId: "", plan_id: "", status: "active", start_date: "", end_date: "" });
        } catch (err) {
            if (request === detailsRequestId.current) setModalError(err.message);
        }
    };
    const openEdit = (user) => {
        setShowViewModal(false);
        setSelected(user);
        setModalError("");
        setForm({ ...initialForm, full_name: user.full_name || "", phone: user.phone || "", role: user.role, status: user.status });
        setShowEditModal(true);
        loadUserDetails(user);
    };
    const openView = (user) => {
        setShowEditModal(false);
        setSelected(user);
        setShowViewModal(true);
        setModalError("");
        loadUserDetails(user);
    };
    const saveMembership = async () => {
        setSaving(true); setModalError("");
        try {
            if (!membershipForm.membershipId) throw new Error("This user has no membership to update.");
            await api(`/users/${selected.id}/membership`, { method: "PATCH", body: membershipForm });
            window.dispatchEvent(new Event("fitmetrics:membership-changed"));
            await loadUserDetails(selected);
            toast.success("Membership updated.");
        } catch (err) { setModalError(err.message); toast.error(toastError(err)); } finally { setSaving(false); }
    };
    const deleteUser = async (target) => {
        setSaving(true); setModalError("");
        try {
            await api(`/users/${target.id}`, { method: "DELETE" });
            setUsers((current) => current.filter((user) => user.id !== target.id));
            window.dispatchEvent(new Event("fitmetrics:users-changed"));
            setShowEditModal(false); setSelected(null); toast.success("User deleted.");
        } catch (err) { setModalError(err.message); toast.error(toastError(err)); } finally { setSaving(false); }
    };
    const requestDelete = async () => {
        if (!selected || selfTarget) return;
        const target = selected;
        setShowEditModal(false);
        setModalError("");
        if (!await confirm({
            title: "Delete account?",
            message: `Permanently delete ${target.full_name || target.email}? Accounts with membership or payment history must be disabled instead. This cannot be undone.`,
            danger: true,
        })) return;
        await deleteUser(target);
    };
    const sendPasswordReset = async () => {
        try { await api(`/users/${selected.id}/password-reset`, { method: "POST" }); toast.success("Password reset email sent."); }
        catch (err) { toast.error(toastError(err)); }
    };
    const selfTarget = selected?.id === profile?.id;
    const totalPages = Math.max(1, Math.ceil(users.length / pageSize));
    const currentPage = Math.min(page, totalPages);
    const visibleUsers = users.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    const rangeStart = users.length ? (currentPage - 1) * pageSize + 1 : 0;
    const rangeEnd = Math.min(currentPage * pageSize, users.length);
    const counts = { total: summary ? summary.admins + summary.clerks + summary.members : users.length, admins: summary?.admins ?? users.filter((u) => u.role === "admin").length, staff: summary?.clerks ?? users.filter((u) => u.role === "clerk").length, members: summary?.members ?? users.filter((u) => u.role === "member").length, active: summary?.active_members ?? users.filter((u) => u.role === "member" && u.status === "active").length };
    const roleClass = (value) => value === "admin" ? styles.roleAdmin : value === "clerk" ? styles.roleStaff : styles.roleMember;
    const statusClass = (value) => value === "active" ? styles.statusActive : value === "inactive" ? styles.statusInactive : styles.statusSuspended;

    return <>
        <div className="d-flex flex-column mb-4"><h1 className={styles.pageTitle}>Manage Users</h1><p className={styles.pageDesc}>View and manage gym staff accounts and member profiles</p></div>
        {loading && !users.length ? <SkeletonKpiCards labels={["Total System Accounts", "Gym Admin / Owners", "Front Desk Staff / Clerks", "Active Members"]} icons={["fa-users-viewfinder", "fa-user-shield", "fa-headset", "fa-user-group"]} /> : <div className="row g-3 mb-4 fm-fade-in">
            {[["Total System Accounts", counts.total, "fa-users-viewfinder", styles.iconBoxPrimary], ["Gym Admin / Owners", counts.admins, "fa-user-shield", styles.iconBoxSecondary], ["Front Desk Staff / Clerks", counts.staff, "fa-headset", styles.iconBoxSecondary], ["Active Members", counts.active, "fa-user-group", styles.iconBoxSuccess]].map(([label, value, icon, box]) => <div className="col-12 col-sm-6 col-xl-3" key={label}><div className={styles.kpiCard}><div className={styles.kpiHeader}><span>{label}</span><div className={box}><i className={`fa-solid ${icon}`}></i></div></div><h3 className={styles.kpiValue}>{loading ? "..." : value} <span className={styles.kpiValueUnit}>Users</span></h3><span className={styles.kpiSub}>Live from database</span></div></div>)}
        </div>}
        {error && <InlineError error={error} />}
        <div className={styles.actionToolbar}>
            <div className={styles.toolbarLeft}>
                <div className={styles.searchBox}><i className="fa-solid fa-magnifying-glass"></i><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, or username..." /></div>
                <select className={styles.filterSelect} value={role} onChange={(e) => setRole(e.target.value)}><option value="">All Roles</option><option value="admin">Admin</option><option value="clerk">Clerk</option><option value="member">Member</option></select>
                <select className={styles.filterSelect} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All Statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select>
            </div>
            <button className={styles.btnPrimary} onClick={() => { setForm(initialForm); setModalError(""); setShowAddModal(true); }}><i className="fa-solid fa-plus"></i> Add User</button>
        </div>
        <div className={`${styles.panelCard} ${loading && users.length ? "fm-refreshing" : ""}`}>{loading && !users.length ? <SkeletonTable rows={4} cols={5} headers={["User", "Role", "Contact", "Status", "Actions"]} cellTypes={["text", "badge", "text", "badge", "action"]} /> : <div className="table-responsive fm-fade-in"><table className={`table ${styles.customTable}`}><thead><tr><th>User</th><th>Role</th><th>Contact</th><th>Status</th><th>Actions</th></tr></thead><tbody>{visibleUsers.map((user) => <tr key={user.id}><td><strong className="text-white">{user.full_name || "Unnamed user"}</strong></td><td><span className={roleClass(user.role)}>{capitalizeFirstLetter(user.role)}</span></td><td><div className="text-white">{user.email}</div><div className={styles.subText}>{user.phone || "No phone"}</div></td><td><span className={`${styles.statusBadge} ${statusClass(user.status)}`}>{user.status}</span></td><td><div className={styles.actionButtons}><button type="button" className={`${styles.btnAction} ${styles.btnView}`} onClick={() => openView(user)}>View</button><button type="button" className={`${styles.btnAction} ${styles.btnEdit}`} onClick={() => openEdit(user)}>Edit</button></div></td></tr>)}{!loading && !users.length && <tr><td colSpan="5" className="text-center text-secondary py-4">No users found.</td></tr>}</tbody></table></div>}</div>
        {users.length > 0 && <nav className={styles.pagination} aria-label="Users table pagination">
            <span className={styles.paginationRange}>Showing {rangeStart}–{rangeEnd} of {users.length} users</span>
            <label className={styles.pageSizeLabel}>Rows per page
                <select className={styles.pageSizeSelect} value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}>
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                </select>
            </label>
            <div className={styles.paginationControls}>
                <button className={styles.btnAction} type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
                <span>Page {currentPage} of {totalPages}</span>
                <button className={styles.btnAction} type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</button>
            </div>
        </nav>}
        {showAddModal && <div className={`${styles.modalOverlay} ${styles.modalOverlayScrollable}`}><div className={styles.modalContent} ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="add-user-title"><div className={styles.modalHeader}><h3 id="add-user-title">Add User</h3><button type="button" onClick={() => setShowAddModal(false)} aria-label="Close Add User">×</button></div><form onSubmit={addUser} className={styles.modalBody}>{modalError && <div className={styles.modalError}>{modalError}</div>}<div className={styles.modalGrid}><label className={styles.formLabel}>Full Name<input className={styles.formInput} name="full_name" value={form.full_name} onChange={updateForm} required /></label><label className={styles.formLabel}>Username<input className={styles.formInput} name="username" value={form.username} onChange={updateForm} /></label><label className={styles.formLabel}>Email<input className={styles.formInput} name="email" type="email" value={form.email} onChange={updateForm} required /></label><label className={styles.formLabel}>Temporary Password<input className={styles.formInput} name="password" type="password" minLength={8} value={form.password} onChange={updateForm} required /></label><label className={styles.formLabel}>Role<select className={styles.formSelect} name="role" value={form.role} onChange={updateForm}><option value="member">Member</option><option value="clerk">Clerk</option><option value="admin">Admin</option></select></label><label className={styles.formLabel}>Status<select className={styles.formSelect} name="status" value={form.status} onChange={updateForm}><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select></label></div><div className={styles.modalFooter}><button type="button" className={styles.btnCancel} onClick={() => setShowAddModal(false)}>Cancel</button><button type="submit" className={styles.btnPrimaryModal} disabled={saving}>{saving ? "Creating..." : "Create User"}</button></div></form></div></div>}
        {showEditModal && selected && <div className={`${styles.modalOverlay} ${styles.modalOverlayScrollable}`}><div className={styles.modalContent} ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="edit-user-title"><div className={styles.modalHeader}><h3 id="edit-user-title">Manage Account</h3><button type="button" onClick={() => setShowEditModal(false)} aria-label="Close Manage Account">×</button></div><form onSubmit={updateUser} className={styles.modalBody}>{modalError && <div className={styles.modalError}>{modalError}</div>}<div className={styles.modalGrid}><label className={styles.formLabel}>Full Name<input className={styles.formInput} name="full_name" value={form.full_name} onChange={updateForm} required /></label><label className={styles.formLabel}>Phone<input className={styles.formInput} name="phone" value={form.phone} onChange={updateForm} /></label><label className={styles.formLabel}>Role<select className={styles.formSelect} name="role" value={form.role} onChange={updateForm}><option value="member">Member</option><option value="clerk">Clerk</option><option value="admin">Admin</option></select></label><label className={styles.formLabel}>Status<select className={styles.formSelect} name="status" value={form.status} onChange={updateForm}><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select></label></div>{!selfTarget && <button type="button" className={`${styles.btnAction} mt-3`} onClick={sendPasswordReset}>Send password reset email</button>}{userDetails && selected.role === "member" && membershipForm.membershipId && <><hr /><h5 className="text-white">Membership</h5><div className={styles.modalGrid}><label className={styles.formLabel}>Plan<select className={styles.formSelect} value={membershipForm.plan_id} onChange={(event) => setMembershipForm((current) => ({ ...current, plan_id: event.target.value }))}><option value="">Select a plan</option>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label><label className={styles.formLabel}>Status<select className={styles.formSelect} value={membershipForm.status} onChange={(event) => setMembershipForm((current) => ({ ...current, status: event.target.value }))}><option value="active">Active</option><option value="frozen">Frozen</option><option value="expired">Expired</option><option value="cancelled">Cancelled</option></select></label></div><button className={`${styles.btnPrimaryModal} mt-3`} type="button" disabled={saving} onClick={saveMembership}>{saving ? "Saving..." : "Save Membership"}</button></>}<div className={styles.modalFooter}><button type="button" className={styles.btnCancel} onClick={() => setShowEditModal(false)}>Cancel</button><button type="button" className={styles.btnDanger} disabled={saving || selfTarget} onClick={requestDelete}>Delete Account</button><button type="submit" className={styles.btnPrimaryModal} disabled={saving}>{saving ? "Saving..." : "Save Changes"}</button></div></form></div></div>}
        {showViewModal && selected && <div className={`${styles.modalOverlay} ${styles.modalOverlayScrollable}`}><div className={styles.modalContent} ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="user-details-title"><div className={styles.modalHeader}><h3 id="user-details-title">User Details</h3><button type="button" onClick={() => setShowViewModal(false)} aria-label="Close user details">×</button></div><div className={styles.modalBody}>{modalError && <div className={styles.modalError}>{modalError}</div>}<div className={styles.userDetailGrid}><div><span className={styles.detailLabel}>Name</span><strong className={styles.detailValue}>{selected.full_name}</strong></div><div><span className={styles.detailLabel}>Email</span><span className={styles.detailValue}>{selected.email}</span></div><div><span className={styles.detailLabel}>Phone</span><span className={styles.detailValue}>{selected.phone || "No phone"}</span></div><div><span className={styles.detailLabel}>Role</span><span className={styles.detailValue}>{selected.role}</span></div><div><span className={styles.detailLabel}>Status</span><span className={`${styles.statusBadge} ${statusClass(selected.status)}`}>{selected.status}</span></div></div>{userDetails && selected.role === "member" && <><hr /><h5 className="text-white">Membership</h5>{userDetails.memberships?.length ? <div className={styles.userDetailGrid}><div><span className={styles.detailLabel}>Plan</span><span className={styles.detailValue}>{userDetails.memberships[0].membership_plans?.name || "No plan"}</span></div><div><span className={styles.detailLabel}>Status</span><span className={styles.detailValue}>{userDetails.memberships[0].status}</span></div><div><span className={styles.detailLabel}>Start date</span><span className={styles.detailValue}>{userDetails.memberships[0].start_date}</span></div><div><span className={styles.detailLabel}>End date</span><span className={styles.detailValue}>{userDetails.memberships[0].end_date}</span></div></div> : <p className="text-secondary">No membership records.</p>}</>}</div><div className={styles.modalFooter}><button type="button" className={styles.btnCancel} onClick={() => setShowViewModal(false)}>Close</button></div></div></div>}
    </>;
}
