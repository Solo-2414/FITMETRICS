/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useRef, useState } from "react";
import ClerkModal from "../../components/clerk/ClerkModal";
import QrPaymentPanel from "../../components/clerk/payments/QrPaymentPanel";
import InlineError from "../../components/ui/InlineError";
import { SkeletonPayments } from "../../components/ui/Skeleton";
import { useConfirm } from "../../components/ui/toast/useConfirm";
import { useToast } from "../../components/ui/toast/useToast";
import { playTerminalAlert } from "../../hooks/useTerminalPreferences";
import { useClerkData } from "../../context/ClerkDataContext";
import { api, apiText } from "../../lib/api";
import { paymentDateRange } from "../../lib/dates";
import { normalizeQrPayment } from "../../lib/qrPayment";
import { formatPhone, normalizeEmail, normalizeName, validateWalkInCustomer } from "../../lib/walkInRules";
import styles from "./ClerkPayments.module.css";
import { serverNow } from "../../lib/serverTime";

const money = (value) => `₱${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}`;
const initials = (name = "") => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
const sanitizeDecimal = (value) => {
    const cleaned = value.replace(/[^\d.]/g, "");
    const [whole, ...fraction] = cleaned.split(".");
    return fraction.length ? `${whole}.${fraction.join("").slice(0, 2)}` : whole;
};

function StepCard({ number, title, hint, complete, children }) {
    return <section className={styles.stepCard}>
        <div className={styles.stepHeader}>
            <span className={styles.stepNumber}>{number}</span>
            <div><h2>{title}</h2><p>{hint}</p></div>
            {complete && <i className={`fa-solid fa-circle-check ${styles.stepComplete}`} aria-label="Complete"></i>}
        </div>
        {children}
    </section>;
}

function PlanCard({ plan, selected, onSelect, student }) {
    const price = student && plan.student_price != null ? plan.student_price : plan.price;
    return <button type="button" className={`${styles.planCard} ${selected ? styles.selectedCard : ""}`} onClick={onSelect}>
        <span className={styles.radio}>{selected && <i className="fa-solid fa-check"></i>}</span>
        <span className={styles.planDetails}><strong>{plan.name}</strong><small>{plan.duration_days} days · {plan.student_price != null ? `Student ${money(plan.student_price)}` : "Gym access plan"}</small></span>
        <strong className={styles.planPrice}>{money(price)}</strong>
    </button>;
}

export default function ClerkPayments({ walkInOnly = false, modalOpen = false, onClose = () => {} }) {
    const toast = useToast();
    const confirm = useConfirm();
    const { preferences: preferenceState, dashboard, cashDrawer, reloadCashDrawer } = useClerkData();
    const { preferences } = preferenceState;
    const isWalkIn = walkInOnly;
    const [plans, setPlans] = useState({});
    const [members, setMembers] = useState([]);
    const [coaches, setCoaches] = useState([]);
    const [coachesLoading, setCoachesLoading] = useState(true);
    const [coachesError, setCoachesError] = useState("");
    const [transactions, setTransactions] = useState([]);
    const [selectedTransactionId, setSelectedTransactionId] = useState("");
    const [receiptHtml, setReceiptHtml] = useState("");
    const receiptFrameRef = useRef(null);
    const [receiptFrameReady, setReceiptFrameReady] = useState(false);
    const [receiptLoading, setReceiptLoading] = useState(false);
    const [receiptError, setReceiptError] = useState("");
    const [stats, setStats] = useState(null);
    const [drawer, setDrawer] = useState(null);
    const [selectedPlan, setSelectedPlan] = useState("");
    const [coachId, setCoachId] = useState("");
    const [selectedMemberId, setSelectedMemberId] = useState("");
    const [memberSearch, setMemberSearch] = useState("");
    const [guestPhone, setGuestPhone] = useState("");
    const [guestEmail, setGuestEmail] = useState("");
    const [guestNotes, setGuestNotes] = useState("");
    const [promoCode, setPromoCode] = useState("");
    const [promoResult, setPromoResult] = useState(null);
    const [promoLoading, setPromoLoading] = useState(false);
    const [promoError, setPromoError] = useState("");
    const [priceQuote, setPriceQuote] = useState(null);
    const [priceQuoteLoading, setPriceQuoteLoading] = useState(false);
    const [priceQuoteError, setPriceQuoteError] = useState("");
    const [priceQuoteRetry, setPriceQuoteRetry] = useState(0);
    const [isStudent, setIsStudent] = useState(false);
    const [studentIdChecked, setStudentIdChecked] = useState(false);
    const [checkInNow, setCheckInNow] = useState(true);
    const [paymentMethod, setPaymentMethod] = useState("cash");
    const [cashTendered, setCashTendered] = useState("");
    const [sendReceipt, setSendReceipt] = useState(true);
    const [transactionSearch, setTransactionSearch] = useState("");
    const [transactionStatus, setTransactionStatus] = useState("");
    const [transactionMethod, setTransactionMethod] = useState("");
    const [transactionType, setTransactionType] = useState("");
    const [datePreset, setDatePreset] = useState("today");
    const [page, setPage] = useState(1);
    const [pendingPayment, setPendingPayment] = useState(null);
    const [qrClock, setQrClock] = useState(0);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [validationMessage, setValidationMessage] = useState("");
    const [fieldErrors, setFieldErrors] = useState({});
    const [customerCheck, setCustomerCheck] = useState(null);
    const [reviewOpen, setReviewOpen] = useState(false);
    const [drawerForm, setDrawerForm] = useState({ amount: "", counted: "", note: "" });
    const requestVersion = useRef(0);

    useEffect(() => {
        setPaymentMethod(["cash", "qrph"].includes(preferences.defaultPaymentMethod) ? preferences.defaultPaymentMethod : "cash");
    }, [preferences.defaultPaymentMethod]);

    const loadPayments = useCallback(async () => {
        const version = ++requestVersion.current;
        setError("");
        const range = paymentDateRange(datePreset);
        const params = new URLSearchParams({ search: transactionSearch, page: String(page), limit: "10", from: range.from, to: range.to });
        if (transactionStatus) params.set("status", transactionStatus);
        if (transactionMethod) params.set("method", transactionMethod);
        if (transactionType) params.set("type", transactionType);
        const paymentRows = await api(`/clerk/payments?${params}`);
        if (version !== requestVersion.current) return;
        setTransactions(paymentRows.rows || []);
        setStats((current) => ({ ...current, total: paymentRows.totals?.paid || 0, totalCount: paymentRows.total || 0 }));
        setLoading(false);
    }, [datePreset, page, transactionMethod, transactionSearch, transactionStatus, transactionType]);

    useEffect(() => {
        if (walkInOnly && !modalOpen) {
            setLoading(false);
            return undefined;
        }
        if (walkInOnly) setLoading(true);
        const timer = setTimeout(() => loadPayments().catch((err) => { setError(err.message); setLoading(false); }), transactionSearch ? 300 : 0);
        return () => clearTimeout(timer);
    }, [loadPayments, modalOpen, transactionSearch, walkInOnly]);

    useEffect(() => {
        if (walkInOnly && !modalOpen) return undefined;
        Promise.all([api("/clerk/plans?include_session=true"), api("/clerk/members")])
            .then(([planRows, memberRows]) => {
                setPlans(Object.fromEntries(planRows.filter((plan) => plan.account_eligible || plan.code === "session").map((plan) => [plan.code, { ...plan, price: Number(plan.price), student_price: plan.student_price == null ? null : Number(plan.student_price) }])));
                setMembers(memberRows);
            })
            .catch((err) => { setError(err.message); setLoading(false); });
        return undefined;
    }, [modalOpen, walkInOnly]);
    const loadCoaches = useCallback(async () => {
        setCoachesLoading(true);
        setCoachesError("");
        try {
            const rows = await api(isWalkIn ? "/clerk/coaches?walkin=true" : "/clerk/coaches");
            setCoaches(rows);
        } catch (err) {
            setCoachesError(err.message);
        } finally {
            setCoachesLoading(false);
        }
    }, [isWalkIn]);
    useEffect(() => {
        if (walkInOnly && !modalOpen) return undefined;
        loadCoaches();
        return undefined;
    }, [loadCoaches, modalOpen, walkInOnly]);
    useEffect(() => {
        setStats(dashboard);
        setDrawer(cashDrawer);
    }, [cashDrawer, dashboard]);

    useEffect(() => {
        setSelectedPlan("");
        setCoachId("");
        setSelectedMemberId("");
        setMemberSearch("");
        if (pendingPayment) return undefined;
        setFieldErrors({});
        setCustomerCheck(null);
        setReviewOpen(false);
        setStudentIdChecked(false);
        if (isWalkIn) setSelectedPlan("session");
    }, [isWalkIn, pendingPayment]);
    useEffect(() => {
        if (!walkInOnly || !modalOpen || pendingPayment) return;
        setMemberSearch("");
        setGuestPhone("");
        setGuestEmail("");
        setGuestNotes("");
        setPromoCode("");
        setCashTendered("");
        setIsStudent(false);
        setStudentIdChecked(false);
        setCustomerCheck(null);
        setFieldErrors({});
        setValidationMessage("");
        setReviewOpen(false);
    }, [modalOpen, pendingPayment, walkInOnly]);

    useEffect(() => {
        if (!pendingPayment) return undefined;
        const updateClock = () => setQrClock(Math.max(0, Math.floor((new Date(pendingPayment.expires_at).getTime() - Date.now()) / 1000)));
        updateClock();
        const clockTimer = window.setInterval(updateClock, 1000);
        const timer = window.setInterval(async () => {
            try {
                const endpoint = isWalkIn ? `/clerk/walkins/qrph/${pendingPayment.payment_id}/status` : `/clerk/payments/${pendingPayment.payment_id}/status`;
                const result = await api(endpoint);
                if (["paid", "needs_review", "cancelled", "expired", "failed"].includes(result.status)) {
                    if (result.status === "paid") {
                        setPendingPayment(null);
                        toast.success(`Payment paid${result.receipt_number ? ` (${result.receipt_number})` : ""}.`);
                        await loadPayments();
                        if (walkInOnly) onClose();
                    } else {
                        setPendingPayment((current) => ({ ...current, ...result }));
                    }
                }
            } catch (err) {
                if (err.status !== 429) toast.error(err.message);
            }
        }, 3000);
        return () => { window.clearInterval(timer); window.clearInterval(clockTimer); };
    }, [isWalkIn, loadPayments, onClose, pendingPayment, toast, walkInOnly]);

    const selectedMember = members.find((member) => member.id === selectedMemberId) || null;
    const matchingMembers = memberSearch.trim() && !selectedMember
        ? members.filter((member) => `${member.full_name || ""} ${member.email || ""} ${member.phone || ""} ${member.member_details?.member_code || ""}`.toLowerCase().includes(memberSearch.toLowerCase())).slice(0, 6)
        : [];
    const activePlan = plans[isWalkIn ? "session" : selectedPlan];
    const basePrice = activePlan ? Number(isStudent && activePlan.student_price != null ? activePlan.student_price : activePlan.price) : 0;
    const promoMatches = promoResult?.code === promoCode.trim().toUpperCase() && promoResult?.planCode === activePlan?.code && promoResult?.isStudent === isStudent && promoResult?.coachId === coachId && promoResult?.walkIn === isWalkIn;
    const selectedCoach = coaches.find((coach) => coach.id === coachId) || null;
    const coachRateForMode = (coach) => {
        if (!coach) return 0;
        const amount = isWalkIn ? coach.walkin_addon_amount ?? coach.addon_amount : coach.addon_amount;
        return Number(amount || 0);
    };
    const coachAddonAmount = coachRateForMode(selectedCoach);
    useEffect(() => {
        if (!activePlan) {
            setPriceQuote(null);
            setPriceQuoteLoading(false);
            setPriceQuoteError("");
            return undefined;
        }
        let current = true;
        const quotePromo = promoMatches ? promoCode.trim() : null;
        setPriceQuoteLoading(true);
        setPriceQuoteError("");
        const timer = window.setTimeout(async () => {
            try {
                const quote = await api("/clerk/payments/quote", {
                    method: "POST",
                    body: { plan_code: activePlan.code, is_student: isStudent, coach_id: coachId || null, promo_code: quotePromo, walk_in: isWalkIn },
                });
                if (current) setPriceQuote({ ...quote, planCode: activePlan.code, isStudent, coachId, promoCode: quotePromo, walkIn: isWalkIn });
            } catch (err) {
                if (current) {
                    setPriceQuote(null);
                    setPriceQuoteError(err.message);
                }
            } finally {
                if (current) setPriceQuoteLoading(false);
            }
        }, 200);
        return () => {
            current = false;
            window.clearTimeout(timer);
        };
    }, [activePlan, coachId, isStudent, isWalkIn, priceQuoteRetry, promoCode, promoMatches]);
    const quoteMatches = priceQuote?.planCode === activePlan?.code && priceQuote?.isStudent === isStudent && priceQuote?.coachId === coachId && priceQuote?.promoCode === (promoMatches ? promoCode.trim() : null) && priceQuote?.walkIn === isWalkIn;
    const currentPrice = quoteMatches ? Number(priceQuote.total) : promoMatches ? Number(promoResult.total) : basePrice + coachAddonAmount;
    const change = Math.max(0, Number(cashTendered || 0) - currentPrice);
    const selectedTransaction = transactions.find((item) => item.id === selectedTransactionId);
    useEffect(() => {
        if (!selectedTransactionId) {
            setReceiptHtml("");
            setReceiptFrameReady(false);
            return undefined;
        }
        let current = true;
        setReceiptHtml("");
        setReceiptFrameReady(false);
        setReceiptLoading(true);
        setReceiptError("");
        apiText(`/clerk/payments/${selectedTransactionId}/receipt`)
            .then((html) => { if (current) setReceiptHtml(html); })
            .catch((err) => { if (current) setReceiptError(err.message); })
            .finally(() => { if (current) setReceiptLoading(false); });
        return () => { current = false; };
    }, [selectedTransactionId]);

    const validatePromo = async () => {
        const code = promoCode.trim().toUpperCase();
        if (!code || !activePlan) return;
        setPromoLoading(true);
        setPromoError("");
        try {
            const result = await api("/clerk/promos/validate", {
                method: "POST",
                body: { code, plan_code: activePlan.code, is_student: isStudent, coach_id: coachId || null, walk_in: isWalkIn },
            });
            setPromoResult({ ...result, code, planCode: activePlan.code, isStudent, coachId, walkIn: isWalkIn });
        } catch (err) {
            setPromoResult(null);
            setPromoError(err.message);
        } finally {
            setPromoLoading(false);
        }
    };
    const completeCustomer = isWalkIn ? memberSearch.trim().length >= 2 && guestPhone.trim().length >= 11 : Boolean(selectedMember);
    const canSubmit = !pendingPayment && completeCustomer && Boolean(activePlan) && quoteMatches && !priceQuoteLoading && !priceQuoteError && (!promoCode.trim() || promoMatches) && (paymentMethod === "qrph" || Number(cashTendered) >= currentPrice);

    const setFieldError = (field, message) => setFieldErrors((current) => ({ ...current, [field]: message }));
    const validateWalkIn = () => {
        const result = validateWalkInCustomer({
            full_name: memberSearch, phone: guestPhone, email: guestEmail, notes: guestNotes,
            promo_code: promoCode, is_student: isStudent, student_id_checked: studentIdChecked,
        }, { plan: activePlan });
        setFieldErrors(Object.fromEntries(result.errors.map((item) => [item.field, item.message])));
        return result;
    };
    const checkCustomer = async () => {
        const result = validateWalkIn();
        if (!result.valid) return;
        try {
            const checked = await api("/clerk/walkins/validate", {
                method: "POST",
                body: { ...result.values, plan_code: "session" },
            });
            setCustomerCheck(checked);
        } catch (err) {
            if (err.status === 409) {
                setCustomerCheck({ member_match: err.member_match, returning: err.returning });
            } else if (err.status === 422 && err.errors?.length) {
                setFieldErrors(Object.fromEntries(err.errors.map((item) => [item.field, item.message])));
            } else {
                toast.error(err.message);
            }
        }
    };
    const fieldProps = (field) => ({
        "aria-invalid": Boolean(fieldErrors[field]),
        "aria-describedby": fieldErrors[field] ? `${field}-error` : undefined,
    });
    const fieldMessage = (field) => fieldErrors[field] && <InlineError error={fieldErrors[field]} />;

    const submitPayment = async (event) => {
        event.preventDefault();
        if (!canSubmit) {
            setValidationMessage(isWalkIn ? "Enter the customer name, mobile number, and choose a payment method." : "Select a member, plan, and cash amount before recording the payment.");
            return;
        }
        if (isWalkIn) {
            const validation = validateWalkIn();
            if (!validation.valid) {
                document.getElementById(`${validation.errors[0].field}-input`)?.focus();
                return;
            }
            await checkCustomer();
            setReviewOpen(true);
            return;
        }
        setSaving(true);
        setValidationMessage("");
        try {
            if (preferences.paymentPrompt && !await confirm({ title: "Record payment?", message: `Record ${money(currentPrice)} for ${selectedMember?.full_name || memberSearch}?` })) return;
            const body = {
                plan_code: isWalkIn ? "session" : selectedPlan, member_id: isWalkIn ? undefined : selectedMember.id,
                full_name: isWalkIn ? memberSearch.trim() : undefined, guest_name: isWalkIn ? memberSearch.trim() : undefined,
                phone: isWalkIn ? guestPhone.trim() : undefined, guest_phone: isWalkIn ? guestPhone.trim() : undefined,
                email: isWalkIn ? guestEmail.trim() : undefined, guest_email: isWalkIn ? guestEmail.trim() : undefined,
                notes: isWalkIn ? guestNotes.trim() : undefined, is_student: isStudent, check_in_now: checkInNow,
                payment_method: paymentMethod, promo_code: promoCode || null, coach_id: coachId || null, cash_tendered: paymentMethod === "cash" ? Number(cashTendered) : undefined, send_receipt: sendReceipt,
            };
            const endpoint = isWalkIn ? `/clerk/walkins/${paymentMethod}` : "/clerk/memberships";
            const result = await api(endpoint, { method: "POST", body });
            if (paymentMethod === "qrph" && result.payment_id) {
                setPendingPayment({ ...normalizeQrPayment(result), amountLabel: money(result.amount_total || currentPrice) });
                toast.info("QR Ph created. Waiting for payment.");
            } else {
                toast.success(`Payment recorded${result.receipt_number ? ` (${result.receipt_number})` : ""}.`);
                playTerminalAlert(preferences.audioAlerts);
                await loadPayments();
                setMemberSearch(""); setSelectedMemberId(""); setGuestPhone(""); setGuestEmail(""); setGuestNotes(""); setPromoCode(""); setCashTendered(""); setSelectedPlan(isWalkIn ? "session" : "");
            }
        } catch (err) { toast.error(err.message); }
        finally { setSaving(false); }
    };

    const confirmWalkIn = async () => {
        setSaving(true);
        try {
            const validation = validateWalkIn();
            if (!validation.valid) {
                setReviewOpen(false);
                document.getElementById(`${validation.errors[0].field}-input`)?.focus();
                return;
            }
            const body = {
                plan_code: "session", full_name: validation.values.full_name, guest_name: validation.values.full_name,
                phone: validation.values.phone, guest_phone: validation.values.phone, email: validation.values.email || undefined,
                guest_email: validation.values.email || undefined, notes: validation.values.notes || undefined,
                is_student: validation.values.is_student, student_id_checked: validation.values.student_id_checked,
                check_in_now: checkInNow, payment_method: paymentMethod, promo_code: validation.values.promo_code, coach_id: coachId || null,
                cash_tendered: paymentMethod === "cash" ? Number(cashTendered) : undefined, send_receipt: sendReceipt,
            };
            const result = await api(`/clerk/walkins/${paymentMethod}`, { method: "POST", body });
            setReviewOpen(false);
            if (paymentMethod === "qrph" && result.payment_id) {
                setPendingPayment({ ...normalizeQrPayment(result), amountLabel: money(result.amount_total || currentPrice) });
                toast.info("QR Ph created. Waiting for payment.");
            } else {
                toast.success(`Payment recorded${result.receipt_number ? ` (${result.receipt_number})` : ""}.`);
                playTerminalAlert(preferences.audioAlerts);
                await loadPayments();
                setMemberSearch(""); setSelectedMemberId(""); setGuestPhone(""); setGuestEmail(""); setGuestNotes(""); setPromoCode(""); setCashTendered(""); setSelectedPlan("session"); setIsStudent(false); setStudentIdChecked(false); setCustomerCheck(null);
            }
        } catch (err) {
            if (err.status === 422 && err.errors?.length) {
                setReviewOpen(false);
                setFieldErrors(Object.fromEntries(err.errors.map((item) => [item.field, item.message])));
                document.getElementById(`${err.errors[0].field}-input`)?.focus();
            } else toast.error(err.message);
        } finally { setSaving(false); }
    };

    const drawerAction = async (action) => {
        const counted = Number(drawerForm.counted);
        const expected = Number(drawer?.expectedCash ?? stats?.cashCollected ?? 0);
        if (action === "open" && (!Number.isFinite(Number(drawerForm.amount)) || Number(drawerForm.amount) < 0)) {
            toast.error("Enter a valid non-negative starting float.");
            return;
        }
        if (action === "close" && (!Number.isFinite(counted) || counted < 0)) {
            toast.error("Enter a valid non-negative counted cash amount.");
            return;
        }
        if (action === "close" && counted.toFixed(2) !== expected.toFixed(2) && !drawerForm.note.trim()) {
            toast.error("Add a note when counted cash differs from the expected amount.");
            return;
        }
        try {
            const result = action === "open"
                ? await api("/clerk/cash-drawer/open", { method: "POST", body: { opening_float: Number(drawerForm.amount) } })
                : await api("/clerk/cash-drawer/close", { method: "POST", body: { counted_cash: Number(drawerForm.counted), note: drawerForm.note } });
            setDrawer(result);
            reloadCashDrawer(true).catch(() => {});
            setDrawerForm({ amount: "", counted: "", note: "" });
            toast.success(action === "open" ? "Starting float recorded." : "End of day review completed.");
        } catch (err) { toast.error(err.message); }
    };

    if (walkInOnly && !modalOpen) return null;
    if (loading) return walkInOnly ? <ClerkModal title="Walk-In Check-In" icon="fa-person-walking" labelledBy="walk-in-check-in-title" onClose={onClose} size="wide"><SkeletonPayments /></ClerkModal> : <>
        <header className={styles.pageHeader}>
            <div><h1 className={styles.pageTitle}>Payments</h1><p className={styles.pageDesc}>Manage the daily cash drawer and review transactions.</p></div>
            <div className={styles.headerActions}>
                <span className={styles.timeBadge}><i className="fa-regular fa-calendar"></i>{serverNow().toLocaleDateString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium" })}</span>
            </div>
        </header>
        <SkeletonPayments />
    </>;
    return <>
        {!walkInOnly && <header className={styles.pageHeader}>
            <div><h1 className={styles.pageTitle}>Payments</h1><p className={styles.pageDesc}>Manage the daily cash drawer and review transactions.</p></div>
            <div className={styles.headerActions}><span className={styles.timeBadge}><i className="fa-regular fa-calendar"></i>{serverNow().toLocaleDateString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium" })}</span></div>
        </header>}
        {!walkInOnly && error && <InlineError error={error} onRetry={() => { setLoading(true); loadPayments().catch((err) => { setError(err.message); setLoading(false); }); }} />}

        {!walkInOnly && <section className={styles.drawerStrip}>
            <div className={styles.drawerStripHeader}><div><span className={styles.eyebrow}>CASH DRAWER</span><strong>{drawer?.session ? "Open today" : "Not opened"}</strong></div><div className={styles.drawerButtons}>{!drawer?.session && <button type="button" className={styles.secondaryButton} onClick={() => setDrawerForm((form) => ({ ...form, mode: "open" }))}>Record Starting Float</button>}<button type="button" className={styles.primaryOutline} onClick={() => setDrawerForm((form) => ({ ...form, mode: "close" }))}>End of Day Review</button></div></div>
            <div className={styles.drawerStats}><Stat label="Starting float" value={money(drawer?.session?.opening_float)} /><Stat label="Cash today" value={money(drawer?.cashSales ?? stats?.cashCollected)} tone="success" /><Stat label="QR Ph / digital today" value={money(stats?.eWalletCollected)} tone="primary" /><Stat label="Total for this period" value={money(stats?.total)} /><Stat label="Expected in drawer" value={money(drawer?.expectedCash ?? stats?.cashCollected)} tone="primary" /></div>
            {drawerForm.mode && <div className={styles.drawerForm}><label>{drawerForm.mode === "open" ? "Starting float" : "Counted cash"}<input className={styles.input} type="number" inputMode="decimal" min="0" step="0.01" required value={drawerForm.mode === "open" ? drawerForm.amount : drawerForm.counted} onChange={(event) => setDrawerForm((form) => ({ ...form, [form.mode === "open" ? "amount" : "counted"]: sanitizeDecimal(event.target.value) }))} /></label>{drawerForm.mode === "close" && <label>Note (required for variance)<input className={styles.input} value={drawerForm.note} maxLength={200} onChange={(event) => setDrawerForm((form) => ({ ...form, note: event.target.value }))} /></label>}<div className={styles.drawerFormActions}><button type="button" className={styles.drawerSaveButton} onClick={() => drawerAction(drawerForm.mode)}>Save</button><button type="button" className={styles.drawerCancelButton} onClick={() => setDrawerForm({ amount: "", counted: "", note: "" })}>Cancel</button></div></div>}
        </section>}

        {walkInOnly && <ClerkModal title="Walk-In Check-In" icon="fa-person-walking" labelledBy="walk-in-check-in-title" onClose={onClose} size="wide">
        {reviewOpen ? <section className={styles.stepCard}>
            <div className={styles.stepHeader}><span className={styles.stepNumber}><i className="fa-solid fa-check"></i></span><div><h2>Review &amp; confirm</h2><p>Check the walk-in details before recording payment.</p></div></div>
            <div className={styles.reviewDetails}><div><span>Customer</span><strong>{normalizeName(memberSearch)}</strong></div><div><span>Mobile</span><strong>{formatPhone(guestPhone)}</strong></div><div><span>Email</span><strong>{guestEmail || "No email - no receipt will be sent"}</strong></div><div><span>Student rate</span><strong>{isStudent ? "Yes" : "No"}</strong></div><div><span>Day pass</span><strong>{activePlan?.name || "Day pass"}</strong></div><div><span>Total</span><strong>{money(currentPrice)}</strong></div><div><span>Payment method</span><strong>{paymentMethod === "cash" ? "Cash" : "QR Ph"}</strong></div>{paymentMethod === "cash" && <div><span>Cash tendered / change</span><strong>{money(cashTendered)} / {money(change)}</strong></div>}</div>
            <div className={styles.reviewActions}><button type="button" className={styles.textButton} onClick={() => setReviewOpen(false)}>Edit details</button><button type="button" className={styles.primaryButton} onClick={confirmWalkIn} disabled={saving}>{saving ? "Processing..." : "Confirm"}</button></div>
        </section> : <>
        {error && <InlineError error={error} onRetry={() => { setLoading(true); loadPayments().catch((err) => { setError(err.message); setLoading(false); }); }} />}
        {pendingPayment && <section className={styles.qrCard}><QrPaymentPanel payment={pendingPayment} qrClassName={styles.walkInQrImage} countdown={qrClock} simulationEnabled={pendingPayment.simulation_enabled} onCancel={async () => { const endpoint = `/clerk/walkins/qrph/${pendingPayment.payment_id}/cancel`; await api(endpoint, { method: "POST" }); setPendingPayment(null); }} onGenerate={() => setPendingPayment(null)} onSimulate={async () => { try { const endpoint = `/clerk/walkins/qrph/${pendingPayment.payment_id}/simulate-paid`; const result = await api(endpoint, { method: "POST" }); if (result.status === "paid") { setPendingPayment(null); toast.success(`Payment paid${result.receipt_number ? ` (${result.receipt_number})` : ""}.`); await loadPayments(); if (walkInOnly) onClose(); } else setPendingPayment((current) => ({ ...current, ...result })); } catch (err) { toast.error(err.message); } }} /></section>}

        {pendingPayment && <div className={styles.infoLine}>A QR payment is pending. Complete or cancel it before starting another payment.</div>}
        <form onSubmit={submitPayment} className={styles.workspace}>
            <div className={styles.steps}>
                <StepCard number="1" title="Customer" hint="Enter the guest details for today's visit." complete={completeCustomer}>
                    {isWalkIn ? <div className={styles.fieldGrid}><label>Full name *<input id="full_name-input" className={`${styles.input} ${fieldErrors.full_name ? styles.inputError : ""}`} value={memberSearch} maxLength={80} onBlur={() => { const name = normalizeName(memberSearch); setMemberSearch(name); setFieldError("full_name", validateWalkInCustomer({ full_name: name, phone: guestPhone, email: guestEmail, notes: guestNotes, is_student: isStudent, student_id_checked: studentIdChecked }, { plan: activePlan }).errors.find((item) => item.field === "full_name")?.message); if (!fieldErrors.full_name) checkCustomer(); }} onChange={(event) => { const value = event.target.value.replace(/[^\p{L}\p{M} .'’-]/gu, "").replace(/\s+/g, " ").slice(0, 80); setMemberSearch(value); setCustomerCheck(null); setFieldError("full_name", ""); }} placeholder="Customer name" {...fieldProps("full_name")} />{fieldMessage("full_name")}</label><label>Mobile *<input id="phone-input" className={`${styles.input} ${fieldErrors.phone ? styles.inputError : ""}`} value={formatPhone(guestPhone)} maxLength={13} onBlur={checkCustomer} onChange={(event) => { const value = event.target.value.replace(/\D/g, "").slice(0, 11); setGuestPhone(value); setCustomerCheck(null); setFieldError("phone", ""); }} placeholder="09XXXXXXXXX" inputMode="tel" {...fieldProps("phone")} />{fieldMessage("phone")}</label><label>Email optional<input id="email-input" className={`${styles.input} ${fieldErrors.email ? styles.inputError : ""}`} value={guestEmail} onBlur={checkCustomer} onChange={(event) => { setGuestEmail(normalizeEmail(event.target.value)); setCustomerCheck(null); setFieldError("email", ""); }} placeholder="For the receipt" type="email" {...fieldProps("email")} />{fieldErrors.email?.startsWith("Did you mean") && <button type="button" className={styles.textButton} onClick={() => { const suggestion = validateWalkInCustomer({ full_name: memberSearch, phone: guestPhone, email: guestEmail, is_student: isStudent, student_id_checked: studentIdChecked }, { plan: activePlan }).errors.find((item) => item.field === "email")?.suggestion; if (suggestion) { setGuestEmail(suggestion); setFieldError("email", ""); } }}>{fieldErrors.email}</button>}{fieldErrors.email && !fieldErrors.email.startsWith("Did you mean") && fieldMessage("email")}</label><label>Notes<input id="notes-input" className={`${styles.input} ${fieldErrors.notes ? styles.inputError : ""}`} value={guestNotes} maxLength={200} onChange={(event) => { setGuestNotes(event.target.value); setFieldError("notes", ""); }} placeholder="Optional notes" {...fieldProps("notes")} /> <small className={styles.muted}>{guestNotes.length}/200</small>{fieldMessage("notes")}</label><label className={styles.switchLabel}><input type="checkbox" checked={isStudent} onChange={(event) => { setIsStudent(event.target.checked); setStudentIdChecked(false); setFieldError("student_id_checked", ""); }} /> Student rate</label>{isStudent && <label className={styles.switchLabel}><input id="student_id_checked-input" type="checkbox" checked={studentIdChecked} onChange={(event) => { setStudentIdChecked(event.target.checked); setFieldError("student_id_checked", ""); }} {...fieldProps("student_id_checked")} /> I checked a valid student ID</label>}<label className={styles.switchLabel}><input type="checkbox" checked={checkInNow} onChange={(event) => setCheckInNow(event.target.checked)} /> Check in now</label>{customerCheck?.returning && <p className={styles.infoLine}>Returning customer: {customerCheck.returning.visit_count || 0} previous visits.</p>}{customerCheck?.member_match && <p className={styles.infoLine}>This person has an active or queued member plan. Manage their plan in the Membership module.</p>}</div> : <div className={styles.memberPicker}><div className={styles.searchWrap}><i className="fa-solid fa-magnifying-glass"></i><input className={styles.input} value={memberSearch} onChange={(event) => { setMemberSearch(event.target.value); setSelectedMemberId(""); }} placeholder="Search name, email, phone or member code" /></div>{matchingMembers.length > 0 && <div className={styles.memberResults}>{matchingMembers.map((member) => <button type="button" key={member.id} onClick={() => { setSelectedMemberId(member.id); setMemberSearch(member.full_name || member.email); }}>{member.full_name}<small>{member.member_details?.member_code || member.email} · {member.status_label || "No plan"}</small></button>)}</div>}{selectedMember && <div className={styles.selectedMember}><span className={styles.avatar}>{initials(selectedMember.full_name)}</span><span><strong>{selectedMember.full_name}</strong><small>{selectedMember.member_details?.member_code || "No member code"} · {selectedMember.membership?.membership_plans?.name || "No current plan"}{selectedMember.next_membership ? ` · Next: ${selectedMember.next_membership.membership_plans?.name || "Queued plan"}` : ""}</small></span><button type="button" onClick={() => { setSelectedMemberId(""); setMemberSearch(""); }}>Change</button></div>}{members.filter((member) => ["Expiring", "Expired"].includes(member.status_label)).slice(0, 4).length > 0 && !memberSearch && <div className={styles.quickPicks}><span>Needs renewal</span>{members.filter((member) => ["Expiring", "Expired"].includes(member.status_label)).slice(0, 4).map((member) => <button type="button" key={member.id} onClick={() => { setSelectedMemberId(member.id); setMemberSearch(member.full_name); }}>{member.full_name}</button>)}</div>}</div>}
                </StepCard>
                <StepCard number={isWalkIn ? "2" : "2"} title="Plan" hint={isWalkIn ? "A day pass is valid today until 11:59 PM." : "Choose the plan to add to this member."} complete={Boolean(activePlan)}>
                    <div className={styles.planList}>{Object.entries(plans).filter(([code]) => isWalkIn ? code === "session" : code !== "session").map(([code, plan]) => <PlanCard key={code} plan={plan} selected={selectedPlan === code || (isWalkIn && code === "session")} student={isStudent} onSelect={() => { setSelectedPlan(code); setPromoResult(null); setPromoError(""); }} />)}</div><label>Promo code optional<div className={styles.promoControls}><input className={styles.input} value={promoCode} onChange={(event) => { setPromoCode(event.target.value.toUpperCase()); setPromoResult(null); setPromoError(""); }} placeholder="Enter code" /><button type="button" className={styles.validatePromoButton} onClick={validatePromo} disabled={promoLoading || !promoCode.trim() || !activePlan}>{promoLoading ? "Checking..." : "Validate"}</button></div>{promoError && <small className={styles.fieldError}>{promoError}</small>}{promoMatches && <small className={styles.promoSuccess}>Promo applied: {money(promoResult.discount)} off</small>}</label>
                </StepCard>
                <StepCard number="3" title="Coach" hint="Optional coaching add-on." complete>
                    {isWalkIn ? coachesLoading
                        ? <p className={styles.muted}>Loading coaches...</p>
                        : coachesError
                            ? <InlineError error={coachesError} onRetry={loadCoaches} />
                            : <label>Coach optional<select className={styles.select} value={coachId} onChange={(event) => { setCoachId(event.target.value); setPromoResult(null); }}>
                                <option value="">No coach</option>
                                {coaches.map((coach) => <option key={coach.id} value={coach.id}>{coach.display_name} · {money(coachRateForMode(coach))}</option>)}
                            </select>{coaches.length === 0 && <small className={styles.muted}>No active coaches yet. You can continue without an add-on.</small>}</label>
                        : <p className={styles.muted}>No coach selected. You can continue without an add-on.</p>}
                </StepCard>
            </div>

            <aside className={styles.summaryCard}>
                <div className={styles.cardHeading}><div><span className={styles.eyebrow}>CHECKOUT</span><h2>Summary &amp; Payment</h2></div><span className={styles.neutralBadge}>{paymentMethod === "cash" ? "Cash" : "QR Ph"}</span></div>
                <div className={styles.summaryLines}><div><span>{activePlan?.name || "No plan selected"}</span><strong>{activePlan ? money(basePrice) : "—"}</strong></div>{promoMatches && <div><span>Promo discount</span><strong>-{money(promoResult.discount)}</strong></div>}{isWalkIn && selectedCoach && <div><span>{selectedCoach.display_name} add-on</span><strong>{money(coachAddonAmount)}</strong></div>}</div>
                {priceQuoteLoading && <p className={styles.muted}>Updating total...</p>}
                {priceQuoteError && <InlineError error={priceQuoteError} onRetry={() => setPriceQuoteRetry((value) => value + 1)} />}
                <div className={styles.totalLine}><span>Total payable</span><strong>{quoteMatches ? money(currentPrice) : "—"}</strong></div>
                <p className={styles.infoLine}><i className="fa-regular fa-calendar"></i>{isWalkIn ? "Valid today until 11:59 PM" : "Starts today or after the current plan ends"}</p>
                <div className={styles.paymentMethods}><button type="button" className={paymentMethod === "cash" ? styles.methodActive : ""} onClick={() => setPaymentMethod("cash")}><i className="fa-solid fa-money-bill"></i> Cash</button><button type="button" className={paymentMethod === "qrph" ? styles.methodActive : ""} onClick={() => setPaymentMethod("qrph")}><i className="fa-solid fa-qrcode"></i> QR Ph</button></div>
                {paymentMethod === "cash" && <div className={styles.cashGrid}><label>Cash tendered<input className={styles.input} value={cashTendered} onChange={(event) => setCashTendered(sanitizeDecimal(event.target.value))} type="number" inputMode="decimal" step="0.01" min="0" placeholder="₱ 0.00" /></label><div><span>Change</span><strong className={change >= 0 && quoteMatches && Number(cashTendered) >= currentPrice ? styles.change : styles.changeMuted}>{quoteMatches ? money(change) : "—"}</strong></div></div>}
                {paymentMethod === "cash" && <div className={styles.quickAmounts}>{[currentPrice, 500, 1000].filter((amount, index, list) => amount > 0 && list.indexOf(amount) === index).map((amount) => <button type="button" key={amount} onClick={() => setCashTendered(String(amount))}>{money(amount)}</button>)}</div>}
                <label className={styles.receiptCheck}><input type="checkbox" checked={sendReceipt} onChange={(event) => setSendReceipt(event.target.checked)} /> Send receipt {isWalkIn ? guestEmail || "when an email is provided" : selectedMember?.email || "to member email"}</label>
                {validationMessage && <InlineError error={validationMessage} />}
                <button className={styles.submitButton} type="submit" disabled={saving || Boolean(pendingPayment)}>{saving ? "Processing..." : paymentMethod === "qrph" ? "Generate QR Ph" : isWalkIn ? "Record walk-in" : "Record payment"}</button>
            </aside>
        </form>
        </>}
        </ClerkModal>}

        {!walkInOnly && <section className={styles.transactionsCard}>
            <div className={styles.transactionsHeader}><div><span className={styles.eyebrow}>PAYMENTS</span><h2>Transactions</h2></div><span className={styles.resultCount}>{transactions.length} shown</span></div>
            <div className={styles.toolbar}><div className={styles.searchWrap}><i className="fa-solid fa-magnifying-glass"></i><input className={styles.input} value={transactionSearch} onChange={(event) => { setPage(1); setTransactionSearch(event.target.value); }} placeholder="Search name, phone, email or receipt" /></div><select className={styles.select} aria-label="Filter by date" value={datePreset} onChange={(event) => { setPage(1); setDatePreset(event.target.value); }}><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="last-7">Last 7 days</option><option value="this-month">This month</option></select><select className={styles.select} value={transactionMethod} onChange={(event) => { setPage(1); setTransactionMethod(event.target.value); }}><option value="">All methods</option><option value="cash">Cash</option><option value="qrph">QR Ph</option></select><select className={styles.select} value={transactionStatus} onChange={(event) => { setPage(1); setTransactionStatus(event.target.value); }}><option value="">All status</option><option value="paid">Paid</option><option value="pending">Pending</option><option value="cancelled">Cancelled</option><option value="expired">Expired</option></select><select className={styles.select} value={transactionType} onChange={(event) => { setPage(1); setTransactionType(event.target.value); }}><option value="">All types</option><option value="member">Member</option><option value="walkin">Walk-in</option></select></div>
            <div className={styles.tableWrap}><table><thead><tr><th>TIME</th><th>CUSTOMER</th><th>PLAN</th><th>AMOUNT</th><th>METHOD</th><th>STATUS</th><th>RECEIPT NO.</th><th>ACTIONS</th></tr></thead><tbody>{transactions.map((transaction) => <tr key={transaction.id}><td>{new Date(transaction.created_at).toLocaleTimeString("en-PH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Manila" })}</td><td><span className={styles.customer}><span className={styles.avatar}>{initials(transaction.display_name)}</span><span><strong>{transaction.display_name}</strong><small>{transaction.customer_code ? `Walk-in WI-${transaction.customer_code}` : "Member"}</small></span></span></td><td>{transaction.plan_name}</td><td className={styles.amount}>{money(transaction.amount)}</td><td><span className={styles.methodBadge}>{transaction.method === "qrph" ? "QR Ph" : transaction.method}</span></td><td><span className={`${styles.statusBadge} ${transaction.status === "paid" ? styles.statusPaid : styles.statusPending}`}>{transaction.status}</span></td><td>{transaction.receipt_number || "—"}</td><td><div className={styles.rowActions}><button type="button" className={styles.viewReceiptButton} onClick={() => setSelectedTransactionId(transaction.id)}><i className="fa-regular fa-eye"></i> View receipt</button>{transaction.status === "paid" && <button type="button" className={styles.resendReceiptButton} onClick={async () => { try { await api(`/clerk/payments/${transaction.id}/resend-receipt`, { method: "POST" }); toast.success("Receipt email queued."); } catch (err) { toast.error(err.message); } }}><i className="fa-regular fa-envelope"></i> Resend</button>}{transaction.status === "pending" && <button type="button" onClick={async () => { try { await api(`/clerk/payments/${transaction.id}/cancel`, { method: "POST" }); toast.success("Pending QR cancelled."); await loadPayments(); } catch (err) { toast.error(err.message); } }}>Cancel QR</button>}</div></td></tr>)}</tbody></table>{!transactions.length && <div className={styles.emptyState}>No transactions match these filters.</div>}</div>
            <div className={styles.pagination}><span>{transactions.length ? `Page ${page} of ${Math.max(1, Math.ceil(Number(stats?.totalCount || 0) / 10))}` : "No results"}</span><div><button type="button" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>Previous</button><button type="button" disabled={page >= Math.max(1, Math.ceil(Number(stats?.totalCount || 0) / 10))} onClick={() => setPage((value) => value + 1)}>Next</button></div></div>
        </section>}

        {selectedTransaction && <ClerkModal title="Receipt Preview" icon="fa-receipt" labelledBy="clerk-receipt-preview-title" onClose={() => setSelectedTransactionId("")}>
            <div className={styles.receiptDrawer} aria-live="polite">
                <div className={styles.cardHeading}>
                    <div><span className={styles.eyebrow}>RECEIPT</span><h2>{selectedTransaction.receipt_number || "Pending payment"}</h2></div>
                    <div className={styles.receiptActions}>
                        <button type="button" className={styles.textButton} onClick={() => receiptFrameRef.current?.contentWindow?.print()} disabled={!receiptHtml || !receiptFrameReady}><i className="fa-solid fa-print"></i> Print</button>
                    </div>
                </div>
                {receiptLoading && <p className={styles.muted}>Loading receipt...</p>}
                {receiptError && <InlineError error={receiptError} />}
                {receiptHtml && <iframe
                    ref={receiptFrameRef}
                    className={styles.receiptPreviewFrame}
                    title="Payment receipt preview"
                    srcDoc={receiptHtml}
                    onLoad={() => setReceiptFrameReady(true)}
                />}
            </div>
        </ClerkModal>}
    </>;
}

function Stat({ label, value, tone = "" }) {
    return <div className={`${styles.stat} ${tone ? styles[`stat${tone[0].toUpperCase()}${tone.slice(1)}`] : ""}`}><span>{label}</span><strong>{value}</strong></div>;
}
