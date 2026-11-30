import { useEffect, useState } from "react";
import MemberLayout from "../../components/member/MemberLayout";
import styles from "./MemberMembership.module.css";
import InlineError from "../../components/ui/InlineError";
import { api } from "../../lib/api";
import { formatManilaDate, formatMoney } from "../../lib/formatters";
import { SkeletonMemberMembership } from "../../components/ui/Skeleton";


export default function MemberMembership() {
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);

    const loadMembership = () => {
        setLoading(true);
        setError("");
        api("/member/membership")
            .then(setData)
            .catch((err) => setError(err.message))
            .finally(() => setLoading(false));
    };

    useEffect(() => {
        api("/member/membership")
            .then(setData)
            .catch((err) => setError(err.message))
            .finally(() => setLoading(false));
    }, []);

    const current = data?.current;
    const currentPlan = current?.membership_plans;
    const nextMembership = data?.next_membership;

    const isPlanActive = (plan) => current?.plan_id === plan.id;
    const isCoachActive = (coach) => current?.coach_id === coach.id;

    return (
        <MemberLayout>
            {error && <InlineError error={error} onRetry={loadMembership} />}
            {loading ? (
                <SkeletonMemberMembership />
            ) : (
                <>
                    <div
                        className="d-flex flex-column mb-4"
                        data-aos="fade-down"
                    >
                        <div>
                            <h1 className={styles.pageTitle}>
                                Membership & Passes
                            </h1>
                            <p className={styles.pageDesc}>
                                View your current subscription status, gym pass
                                rates, and personal coaching fees. All
                                transactions are handled directly by our staff.
                            </p>
                        </div>
                    </div>

                    <div
                        className="row mb-5"
                        data-aos="fade-up"
                        data-aos-delay="100"
                    >
                        <div className="col-12">
                            <div className={`${styles.subscriptionCard} p-4`}>
                                <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center mb-4 gap-3">
                                    <span className={styles.subBadge}>
                                        <span
                                            className={styles.statusDot}
                                        ></span>{" "}
                                        CURRENT SUBSCRIPTION
                                    </span>
                                    <span className={styles.validityBadge}>
                                        {current
                                            ? `${current.status.charAt(0).toUpperCase()}${current.status.slice(1)} · Valid until ${formatManilaDate(current.end_date)}`
                                            : "No active membership"}
                                    </span>
                                </div>

                                <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-start mb-4 gap-4">
                                    <div>
                                        <h2
                                            className="text-white mb-2"
                                            style={{
                                                fontFamily:
                                                    "var(--heading-font)",
                                                fontSize: "1.8rem",
                                                fontWeight: "700",
                                            }}
                                        >
                                            {currentPlan?.name ||
                                                "No active membership"}
                                        </h2>
                                        <p
                                            className="text-secondary mb-0"
                                            style={{
                                                fontSize: "0.9rem",
                                                maxWidth: "500px",
                                            }}
                                        >
                                            {currentPlan?.description ||
                                                "Membership details will appear here once your plan is active."}
                                        </p>
                                    </div>
                                    <div className={styles.subPrice}>
                                        <h3>{currentPlan ? formatMoney(currentPlan.price) : "—"}</h3>
                                        <span>
                                            {currentPlan?.duration_days
                                                ? `/ ${currentPlan.duration_days} days`
                                                : ""}
                                        </span>
                                    </div>
                                </div>

                                <div className="row g-3 mb-4">
                                    <div className="col-12 col-md-6">
                                        <div
                                            className={`${styles.addonBox} h-100 p-3`}
                                        >
                                            <div
                                                className={styles.addonIconBox}
                                            >
                                                <i className="fa-solid fa-dumbbell"></i>
                                            </div>
                                            <div>
                                                <span
                                                    className={
                                                        styles.addonLabel
                                                    }
                                                >
                                                    Assigned Coach Add-on
                                                </span>
                                                <h5
                                                    className={
                                                        styles.addonValue
                                                    }
                                                >
                                                    {current?.coaches
                                                        ?.display_name ||
                                                        "No coach assigned"}
                                                </h5>
                                            </div>
                                            <div className={styles.addonPrice}>
                                                {current?.coaches
                                                    ? `+${formatMoney(current.coach_addon_amount ?? current.coaches.addon_amount ?? 0)} / mo`
                                                    : ""}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-12 col-md-6">
                                        <div
                                            className={`${styles.addonBox} h-100 p-3`}
                                        >
                                            <div
                                                className={
                                                    styles.addonIconBoxSecondary
                                                }
                                            >
                                                <i className="fa-regular fa-calendar-check"></i>
                                            </div>
                                            <div>
                                                <span
                                                    className={
                                                        styles.addonLabel
                                                    }
                                                >
                                                    Access Rhythm
                                                </span>
                                                <h5
                                                    className={
                                                        styles.addonValue
                                                    }
                                                >
                                                    Unlimited Walk-ins
                                                </h5>
                                            </div>
                                            <div className={styles.addonPrice}>
                                                Monday - Sunday
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {nextMembership?.membership_plans && (
                                    <div className="mb-4 p-3 rounded border border-primary">
                                        <span className={styles.addonLabel}>Queued next membership</span>
                                        <h5 className="text-white mt-1 mb-0">
                                            {nextMembership.membership_plans.name} · Starts {formatManilaDate(nextMembership.start_date)}
                                        </h5>
                                    </div>
                                )}

                                <div className="pt-3 border-top border-secondary">
                                    <div
                                        className="d-flex align-items-center gap-2 text-secondary"
                                        style={{ fontSize: "0.85rem" }}
                                    >
                                        <i className="fa-solid fa-circle-info text-primary"></i>
                                        Membership renewals and coach
                                        reassignments are processed by the
                                        clerk.
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* TRANSPARENT LOCAL PRICING */}
                    <div className="mb-4 mt-5" data-aos="fade-up">
                        <span className={styles.sectionLabel}>
                            <i className="fa-solid fa-tag"></i> TRANSPARENT
                            LOCAL PRICING
                        </span>
                        <h2
                            className="text-white mb-2"
                            style={{
                                fontFamily: "var(--heading-font)",
                                fontSize: "1.5rem",
                                fontWeight: "700",
                            }}
                        >
                            Analyn's Fitness Gym Membership Rates
                        </h2>
                        <p
                            className="text-secondary mb-0"
                            style={{ fontSize: "0.9rem" }}
                        >
                            <i className="fa-regular fa-circle-check text-success"></i>{" "}
                            No lock-in contracts, no hidden registration fees.
                            Just pure gym floor access.
                        </p>
                    </div>

                    <div className="row g-4 mb-5">
                        {(data?.plans || []).map((plan, index) => {
                            const active = isPlanActive(plan);

                            return (
                                <div
                                    key={plan.id}
                                    className="col-12 col-md-6 col-xl-3"
                                    data-aos="fade-up"
                                    data-aos-delay={(index + 1) * 100}
                                >
                                    <div
                                        className={`${styles.rateCard} ${
                                            active ? styles.activeRate : ""
                                        } p-4`}
                                    >
                                        {active && (
                                            <div className={styles.activeTag}>
                                                YOUR CURRENT PASS
                                            </div>
                                        )}
                                        <div className="d-flex justify-content-between align-items-center mb-2">
                                            <span
                                                style={{
                                                    fontFamily:
                                                        "var(--heading-font)",
                                                    color: "var(--header-text-color)",
                                                    fontSize: "1.1rem",
                                                    fontWeight: "600",
                                                }}
                                            >
                                                {plan.name}
                                            </span>
                                            <i className={`${active ? "text-primary" : "text-secondary"} fa-solid fa-ticket`} />
                                        </div>
                                        <p className={styles.rateDesc}>
                                            {plan.description || ""}
                                        </p>
                                        <div className={styles.ratePrice}>
                                            <h3>{formatMoney(plan.price)}</h3>
                                            <span>/ {plan.duration_days} days</span>
                                        </div>
                                        {plan.student_price != null && (
                                            <div className={styles.studentRate}>
                                                Student Rate: {formatMoney(plan.student_price)}
                                            </div>
                                        )}
                                        <ul className={styles.rateFeatures}>
                                            {(plan.perks || []).map((feat) => (
                                                <li key={feat}>
                                                    <i className="fa-regular fa-circle-check"></i>{" "}
                                                    {feat}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                </div>
                            );
                        })}
                        {(data?.plans || []).length === 0 && (
                            <div className="col-12 text-secondary">No plans available yet</div>
                        )}
                    </div>

                    {/* PERSONAL GUIDANCE & FORM CORRECTION */}
                    <div className="mb-4 mt-5" data-aos="fade-up">
                        <span className={styles.sectionLabel}>
                            <i className="fa-solid fa-user-tie"></i> PERSONAL
                            GUIDANCE & FORM CORRECTION
                        </span>
                        <h2
                            className="text-white mb-2"
                            style={{
                                fontFamily: "var(--heading-font)",
                                fontSize: "1.5rem",
                                fontWeight: "700",
                            }}
                        >
                            Available Coaches & Personal Coaching Rates
                        </h2>
                        <div className="d-flex justify-content-between align-items-end flex-wrap gap-3">
                            <p
                                className="text-secondary mb-0"
                                style={{ fontSize: "0.9rem" }}
                            >
                                Add one-on-one coaching to your membership for
                                form correction, workout programming, and
                                encouragement.
                            </p>
                        </div>
                    </div>

                    <div className="row g-4">
                        {(data?.coaches || []).map((coach, index) => {
                            const active = isCoachActive(coach);

                            return (
                                <div
                                    key={coach.id}
                                    className="col-12 col-lg-6"
                                    data-aos="fade-up"
                                    data-aos-delay={(index + 1) * 100}
                                >
                                    <div
                                        className={`${styles.coachCard} ${
                                            active ? styles.activeCoach : ""
                                        } p-4`}
                                    >
                                        {active && (
                                            <div className={styles.activeTag}>
                                                YOUR CURRENT COACH
                                            </div>
                                        )}
                                        <div className="d-flex flex-column flex-sm-row align-items-sm-center gap-3 mb-4">
                                            <div
                                                className={
                                                    active
                                                        ? styles.coachAvatarSecondary
                                                        : styles.coachAvatar
                                                }
                                            >
                                                {String(coach.display_name || "")
                                                    .split(/\s+/)
                                                    .map((part) => part[0])
                                                    .join("")
                                                    .slice(0, 2)
                                                    .toUpperCase()}
                                            </div>
                                            <div>
                                                {coach.role_title && (
                                                    <span className={styles.coachRole}>
                                                        {coach.role_title}
                                                    </span>
                                                )}
                                                <h3
                                                    className="text-white my-1"
                                                    style={{
                                                        fontFamily:
                                                            "var(--heading-font)",
                                                        fontSize: "1.3rem",
                                                        fontWeight: "600",
                                                    }}
                                                >
                                                    {coach.display_name}
                                                </h3>
                                                {coach.availability && (
                                                    <span className={styles.coachAvailability}>
                                                        <i className="fa-regular fa-clock"></i>{" "}
                                                        {coach.availability}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="d-flex justify-content-between align-items-center rounded border border-secondary p-3 mb-4">
                                            <div>
                                                <span
                                                    className={
                                                        styles.pricingLabel
                                                    }
                                                >
                                                    Monthly Coaching Add-On
                                                </span>
                                                <h4
                                                    className="text-white m-0"
                                                    style={{
                                                        fontFamily:
                                                            "var(--heading-font)",
                                                        fontSize: "1.2rem",
                                                        fontWeight: "700",
                                                    }}
                                                >
                                                    +{formatMoney(coach.addon_amount)}{" "}
                                                    <span
                                                        className="text-secondary"
                                                        style={{
                                                            fontSize: "0.8rem",
                                                            fontWeight: "400",
                                                            fontFamily:
                                                                "var(--text-font)",
                                                        }}
                                                    >
                                                        / month
                                                    </span>
                                                </h4>
                                            </div>
                                            {coach.session_price != null && <div className="text-end">
                                                <span
                                                    className={
                                                        styles.pricingLabel
                                                    }
                                                >
                                                    Single Session
                                                </span>
                                                <h4
                                                    className="text-white m-0"
                                                    style={{
                                                        fontFamily:
                                                            "var(--heading-font)",
                                                        fontSize: "1.2rem",
                                                        fontWeight: "700",
                                                    }}
                                                >
                                                    {coach.session_price == null ? "" : formatMoney(coach.session_price)}{" "}
                                                    <span
                                                        className="text-secondary"
                                                        style={{
                                                            fontSize: "0.8rem",
                                                            fontWeight: "400",
                                                            fontFamily:
                                                                "var(--text-font)",
                                                        }}
                                                    >
                                                        / session
                                                    </span>
                                                </h4>
                                            </div>}
                                        </div>

                                        {(coach.specialties || []).length > 0 && (
                                        <div className={styles.coachFocus}>
                                            <span className={styles.focusLabel}>
                                                COACHING FOCUS:
                                            </span>
                                            <div className="d-flex flex-wrap gap-2">
                                                {(coach.specialties || []).map((tag) => (
                                                    <span
                                                        key={tag}
                                                        className="bg-secondary bg-opacity-25 text-secondary px-2 py-1 rounded"
                                                        style={{
                                                            fontSize: "0.75rem",
                                                        }}
                                                    >
                                                        {tag}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                        {(data?.coaches || []).length === 0 && (
                            <div className="col-12 text-secondary">No coaches available yet</div>
                        )}
                    </div>
                </>
            )}
        </MemberLayout>
    );
}
