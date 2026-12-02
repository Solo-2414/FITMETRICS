import { useCallback, useEffect, useState } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import InlineError from "../components/ui/InlineError";
import { api } from "../lib/api";

const formatMoney = (value) => `₱${Number(value).toLocaleString("en-PH")}`;
const formatOperatingTime = (value) => {
    if (!value) return null;
    const time = new Date(`1970-01-01T${value}+08:00`);
    return Number.isNaN(time.getTime())
        ? null
        : new Intl.DateTimeFormat("en-PH", {
              timeZone: "Asia/Manila",
              hour: "numeric",
              minute: "2-digit",
          }).format(time);
};

export default function LandingPage() {
    const [siteContent, setSiteContent] = useState(null);
    const [siteContentError, setSiteContentError] = useState("");
    const [siteContentLoading, setSiteContentLoading] = useState(true);
    const loadSiteContent = useCallback(async () => {
        setSiteContentLoading(true);
        try {
            setSiteContent(await api("/public/site-content"));
            setSiteContentError("");
        } catch (error) {
            setSiteContentError(error.message);
        } finally {
            setSiteContentLoading(false);
        }
    }, []);
    useEffect(() => {
        const timer = window.setTimeout(loadSiteContent, 0);
        return () => window.clearTimeout(timer);
    }, [loadSiteContent]);
    const settings = siteContent?.settings || {};
    const gymName = settings.gym_name || "FITMETRICS";
    const plans = siteContent?.plans || [];
    const coaches = siteContent?.coaches || [];
    const promos = siteContent?.promos || [];
    const sessionPlan = plans.find((plan) => plan.code === "session");
    const paymentLabels = (settings.payment_modes || [])
        .map((method) => method === "cash" ? "Cash" : method === "qrph" ? "QRPh" : null)
        .filter(Boolean);
    const operatingTime = (open, close) => {
        const opening = formatOperatingTime(open);
        const closing = formatOperatingTime(close);
        return opening && closing ? `${opening} - ${closing}` : "Hours not configured";
    };

    return (
        <>
            <Navbar gymName={gymName} />

            <main>
                <section id="home" className="home text-center py-5">
                    <div className="top d-flex flex-wrap justify-content-center gap-3 mb-4">
                        <div
                            className="card-pill"
                            data-aos="fade-down"
                            data-aos-delay="100"
                        >
                            <i
                                className="fa-regular fa-clock me-1"
                                aria-hidden="true"
                            ></i>
                            {siteContentLoading ? "Loading operating hours..." : `Mon-Sat ${operatingTime(settings.monday_saturday_open, settings.monday_saturday_close)} · Sun ${operatingTime(settings.sunday_open, settings.sunday_close)}`}
                        </div>
                        <div
                            className="card-pill"
                            data-aos="fade-down"
                            data-aos-delay="200"
                        >
                            <i
                                className="fa-solid fa-unlock me-1"
                                aria-hidden="true"
                            ></i>
                            No-lock contracts
                        </div>
                        <div
                            className="card-pill"
                            data-aos="fade-down"
                            data-aos-delay="300"
                        >
                            <i
                                className="fa-solid fa-users me-1"
                                aria-hidden="true"
                            ></i>
                            Friendly Community Coaching
                        </div>
                    </div>

                    <h1 data-aos="zoom-in" data-aos-duration="800">
                        Welcome to <span>{gymName}</span>
                    </h1>
                    <p
                        className="mx-auto"
                        data-aos="fade-up"
                        data-aos-delay="200"
                    >
                        Your neighborhood space to train, build strength, and
                        achieve your personal fitness goals with friendly
                        coaching and community support.
                    </p>

                    <div
                        className="buttons my-4"
                        data-aos="fade-up"
                        data-aos-delay="300"
                    >
                        <a href="#membership-rates">
                            <button type="button" className="membership-plans">
                                <i
                                    className="fa-solid fa-money-bills"
                                    aria-hidden="true"
                                ></i>
                                View Membership Plans
                            </button>
                        </a>
                        <a href="#location">
                            <button type="button" className="visit-gym">
                                <i
                                    className="fa-solid fa-person-walking"
                                    aria-hidden="true"
                                ></i>
                                Visit Our Gym
                            </button>
                        </a>
                    </div>

                    <div
                        className="gym-info container px-0"
                        data-aos="zoom-in-up"
                        data-aos-delay="400"
                    >
                        <img
                            src="/gym-bg.jpg"
                            alt={`${gymName} interior and equipment floor`}
                            className="img-fluid"
                        />
                        <div className="info flex-column flex-sm-row gap-3">
                            <div className="status">
                                <span className="status-dot"></span>
                                <div className="status-text">
                                    <p>Gym Floor Status</p>
                                    <h4>Open & Welcoming Walk-ins</h4>
                                </div>
                            </div>
                            <div className="services">
                                <div className="pass">
                                    <h4>{sessionPlan?.name || "Session Pass"}</h4>
                                    <p>
                                    <span className="price">{sessionPlan ? formatMoney(sessionPlan.student_price ?? sessionPlan.price) : "—"}</span>
                                    <span className="unit">{sessionPlan?.student_price != null ? "student rate" : "current rate"}</span>
                                    </p>
                                </div>
                                <div
                                    className="divider d-none d-sm-block"
                                    aria-hidden="true"
                                ></div>
                                <div className="hydration-refill">
                                    <h4>Hydration Refill</h4>
                                    <p><span className="price">Ask at the front desk</span></p>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <section id="about-us" className="about-us py-5">
                    <div className="container">
                        <div
                            className="about-header text-start mb-5"
                            data-aos="fade-right"
                        >
                            <span className="section-tag">
                                ABOUT OUR FACILITY
                            </span>
                            <h2>Simple workouts. Real results.</h2>
                            <p>
                                We built {gymName} for everyday
                                people who want honest results without gym
                                intimidation. A welcoming, high-energy
                                environment.
                            </p>
                        </div>

                        <div className="row g-4">
                            <div
                                className="col-12 col-md-4"
                                data-aos="fade-right"
                                data-aos-delay="100"
                            >
                                <div className="card h-100 p-4">
                                    <div className="icon-box dumbbell">
                                        <i
                                            className="fa-solid fa-dumbbell"
                                            aria-hidden="true"
                                        ></i>
                                    </div>
                                    <h3>Free Weights & Power Training</h3>
                                    <p>
                                        Heavy-duty power racks, Olympic
                                        barbells, calibrated steel plates, and
                                        an extensive dumbbell array for compound
                                        movements and muscle hypertrophy.
                                    </p>
                                </div>
                            </div>

                            <div
                                className="col-12 col-md-4"
                                data-aos="fade-up"
                                data-aos-delay="200"
                            >
                                <div className="card h-100 p-4">
                                    <div className="icon-box runner">
                                        <i
                                            className="fa-solid fa-person-running"
                                            aria-hidden="true"
                                        ></i>
                                    </div>
                                    <h3>Functional Cardio Zone</h3>
                                    <p>
                                        Endurance treadmills, stationary spin
                                        cycles, and high-intensity interval
                                        conditioning zones optimized for
                                        mountain elevation endurance training.
                                    </p>
                                </div>
                            </div>

                            <div
                                className="col-12 col-md-4"
                                data-aos="fade-left"
                                data-aos-delay="300"
                            >
                                <div className="card h-100 p-4">
                                    <div className="icon-box group">
                                        <i
                                            className="fa-solid fa-user-group"
                                            aria-hidden="true"
                                        ></i>
                                    </div>
                                    <h3>Supportive Community Coaches</h3>
                                    <p>
                                        Coach availability and specialties are
                                        listed in the coaching section below.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <section
                    id="membership-rates"
                    className="membership-rates py-5"
                >
                    <div className="container">
                        <div
                            className="pricing-header text-center mb-5"
                            data-aos="zoom-in"
                        >
                            <span className="pricing">
                                STRAIGHTFORWARD PRICING
                            </span>
                            <h2>Membership Plans & Rates</h2>
                            <p className="mx-auto">
                                Pure straightforward gym floor & equipment
                                access for the selected period. No hidden locker
                                fees, no VIP lock-in, and zero complicated
                                contracts.
                            </p>
                        </div>

                        <div className="row g-4 mb-4">
                            {siteContentError && <InlineError error={siteContentError} onRetry={loadSiteContent} />}
                            {siteContentLoading && <p className="text-secondary text-center">Loading current membership rates...</p>}
                            {!siteContentLoading && !siteContentError && !plans.length && <p className="text-secondary text-center">Membership rates have not been configured yet.</p>}
                            {plans.map((plan, idx) => (
                                <div
                                    key={plan.id}
                                    className="col-12 col-md-6 col-lg-3"
                                    data-aos="flip-left"
                                    data-aos-delay={String((idx + 1) * 100)}
                                >
                                    <div
                                        className="card h-100"
                                    >
                                        <div className="membership-tag">
                                            <p>{plan.category === "walk_in" ? "DAILY PASS" : "MEMBERSHIP PLAN"}</p>
                                            <span>{plan.duration_days} Days</span>
                                        </div>
                                        <h3>{plan.name}</h3>
                                        <p className="rate">
                                            <span>{formatMoney(plan.price)}</span>{" "}
                                            / {plan.duration_days} days
                                        </p>
                                        {plan.student_price != null && (
                                            <div className="student-rate">
                                                <i
                                                    className="fa-solid fa-graduation-cap"
                                                    aria-hidden="true"
                                                ></i>
                                                <p>
                                                    Student Rate:{" "}
                                                    <span>
                                                        {formatMoney(plan.student_price)}
                                                    </span>
                                                </p>
                                            </div>
                                        )}
                                        {plan.description && <p className="card-desc">{plan.description}</p>}
                                        <ul>
                                            {(plan.perks || []).map(
                                                (feature, fIdx) => (
                                                    <li key={fIdx}>
                                                        <i
                                                            className="fa-regular fa-circle-check"
                                                            aria-hidden="true"
                                                        ></i>
                                                        {feature}
                                                    </li>
                                                ),
                                            )}
                                            {!plan.perks?.length && <li>Plan details available at the front desk.</li>}
                                        </ul>
                                        <button type="button">Ask at the front desk</button>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {!siteContentLoading && !siteContentError && promos.length > 0 && <div className="mb-4">
                            <h3 className="h5 mb-3">Current Promotions</h3>
                            <div className="row g-3">
                                {promos.map((promo) => (
                                    <div className="col-12 col-md-6" key={promo.id}>
                                        <div className="card h-100 p-3">
                                            <strong>{promo.name}</strong>
                                            <span>{promo.discount_type === "percent" ? `${Number(promo.discount_value)}% off` : `${formatMoney(promo.discount_value)} off`}</span>
                                            <span className="text-secondary">Use code <strong>{promo.code}</strong>{promo.applies_to_plan_id ? ` on ${plans.find((plan) => plan.id === promo.applies_to_plan_id)?.name || "the selected plan"}` : " on eligible active plans"} at the front desk.</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>}

                        <div className="notice mt-4" data-aos="fade-up">
                            <i
                                className="fa-solid fa-shield-halved"
                                aria-hidden="true"
                            ></i>
                            <p>
                                <strong>The {gymName} Guarantee:</strong> You
                                only pay for what you use. We will never sneak
                                in maintenance fees, mandatory annual dues, or
                                surprise auto-charges. Accepted payments: {paymentLabels.join(" · ") || "Ask at the front desk"}.
                            </p>
                        </div>
                    </div>
                </section>

                <section
                    id="personal-coaching"
                    className="personal-coaching py-5"
                >
                    <div className="container">
                        <span
                            className="section-tag d-block"
                            data-aos="fade-right"
                        >
                            AFFORDABLE ONE-ON-ONE MENTORSHIP
                        </span>
                        <h2 data-aos="fade-right" data-aos-delay="100">
                            Personal Floor Coach Guidance
                        </h2>
                        <p
                            className="mb-4"
                            data-aos="fade-right"
                            data-aos-delay="200"
                        >
                            New to the gym or breaking a plateau? Pair your
                            monthly pass with dedicated coaching for routine
                            formulation, proper lifting mechanics, and steady
                            beginner encouragement.
                        </p>

                        <div className="row g-4">
                            {siteContentError && <InlineError error={siteContentError} onRetry={loadSiteContent} />}
                            {!siteContentLoading && !siteContentError && !coaches.length && <p className="text-secondary">Coach profiles have not been configured yet.</p>}
                            {coaches.map((coach, index) => (
                            <div
                                className="col-12 col-md-6"
                                data-aos={index % 2 ? "slide-left" : "slide-right"}
                                data-aos-delay={String((index + 1) * 100)}
                                key={coach.id}
                            >
                                <div className="card h-100 p-4">
                                    <div className="coach-info">
                                        <img
                                            src="/placeholder.png"
                                            alt={coach.display_name}
                                        />
                                        <div className="coach">
                                            <span>{coach.role_title || "Coach"}</span>
                                            <h3>{coach.display_name}</h3>
                                        </div>
                                    </div>
                                    <p>
                                        {(coach.specialties || []).join(", ") || "Ask the front desk about coaching services."}
                                    </p>
                                    <div className="rate">
                                        <div className="description">
                                            <p>Floor Coaching Add-on</p>
                                            <p>
                                                Includes custom routine
                                                formulation & hands-on form
                                                checkins.
                                            </p>
                                        </div>
                                        <p>
                                            <span>                                            +{formatMoney(coach.addon_amount || coach.session_price || 0)}</span>
                                        </p>
                                    </div>
                                    <div className="session-time">
                                        <i
                                            className="fa-regular fa-circle-check"
                                            aria-hidden="true"
                                        ></i>
                                        <p>
                                            {coach.availability || "Contact the front desk for availability"}
                                        </p>
                                    </div>
                                </div>
                            </div>
                            ))}
                        </div>
                    </div>
                </section>

                <section id="location" className="location py-5">
                    <div className="container">
                        <div className="row g-4 align-items-stretch">
                            <div
                                className="col-12 col-lg-6 left"
                                data-aos="fade-right"
                            >
                                <span className="section-tag">
                                    VISIT OUR LOCATION
                                </span>
                                <h2>Hours & Front Desk</h2>
                                <p>
                                    {settings.address ? `Visit ${settings.address}. Drop by directly—no reservations required.` : "Visit the gym during the posted operating hours. Drop by directly—no reservations required."}
                                </p>

                                <div
                                    className="hours mb-4"
                                    data-aos="zoom-in"
                                    data-aos-delay="200"
                                >
                                    <i
                                        className="fa-regular fa-circle-check"
                                        aria-hidden="true"
                                    ></i>
                                    <h3>Operating Hours</h3>
                                    <div className="schedule">
                                        <p>Monday – Saturday</p>
                                        <span>{operatingTime(settings.monday_saturday_open, settings.monday_saturday_close)}</span>
                                    </div>
                                    <hr />
                                    <div className="schedule">
                                        <p>Sunday</p>
                                        <span>{operatingTime(settings.sunday_open, settings.sunday_close)}</span>
                                    </div>
                                </div>

                                <div className="gym-info row g-3">
                                    <div
                                        className="col-12 col-sm-6"
                                        data-aos="fade-up"
                                        data-aos-delay="100"
                                    >
                                        <div className="card h-100">
                                            <i
                                                className="fa-solid fa-location-pin"
                                                aria-hidden="true"
                                            ></i>
                                            <div className="info">
                                                <span>Address</span>
                                                <address>
                                                    {settings.address || "Address not configured"}
                                                </address>
                                            </div>
                                        </div>
                                    </div>
                                    <div
                                        className="col-12 col-sm-6"
                                        data-aos="fade-up"
                                        data-aos-delay="200"
                                    >
                                        <div className="card h-100">
                                            <i
                                                className="fa-solid fa-phone"
                                                aria-hidden="true"
                                            ></i>
                                            <div className="info">
                                                <span>Direct Phone</span>
                                                <p>
                                                    <a href={settings.phone ? `tel:${settings.phone.replace(/[^\d+]/g, "")}` : undefined}>
                                                        {settings.phone || "Phone not configured"}
                                                    </a>
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                    <div
                                        className="col-12 col-sm-6"
                                        data-aos="fade-up"
                                        data-aos-delay="300"
                                    >
                                        <div className="card h-100">
                                            <i
                                                className="fa-regular fa-envelope"
                                                aria-hidden="true"
                                            ></i>
                                            <div className="info">
                                                <span>Front Desk Email</span>
                                                <p>
                                                    <a href={settings.email ? `mailto:${settings.email}` : undefined}>
                                                        {settings.email || "Email not configured"}
                                                    </a>
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                    <div
                                        className="col-12 col-sm-6"
                                        data-aos="fade-up"
                                        data-aos-delay="400"
                                    >
                                        <div className="card h-100">
                                            <i
                                                className="fa-solid fa-money-bills"
                                                aria-hidden="true"
                                            ></i>
                                            <div className="info">
                                                <span>Accepted Payments</span>
                                                <p>{paymentLabels.join(" · ") || "Payment methods not configured"}</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div
                                className="col-12 col-lg-6"
                                data-aos="fade-left"
                                data-aos-delay="300"
                            >
                                <img
                                    src="/gym-bg.jpg"
                                    alt={`${gymName} exterior location`}
                                    className="img-fluid rounded-4 h-100 object-fit-cover w-100"
                                />
                            </div>
                        </div>
                    </div>
                </section>

                <section className="hero-cta text-center py-5">
                    <div className="container" data-aos="zoom-in">
                        <div className="welcome mb-3">
                            <i
                                className="fa-solid fa-mobile-screen-button"
                                aria-hidden="true"
                            ></i>
                            <p className="m-0">Walk-ins always welcome</p>
                        </div>
                        <h2>Ready to start your fitness journey?</h2>
                        <p className="mx-auto">
                            Drop by our front desk anytime. No reservation
                            needed. Just wear your workout clothes and gym
                            shoes, get a day pass or student pass, and start
                            your workout.
                        </p>

                        <div className="cta-buttons d-flex justify-content-center gap-3 flex-wrap">
                            <a
                                href="#membership-rates"
                                className="btn-primary text-decoration-none"
                            >
                                <i
                                    className="fa-solid fa-desktop"
                                    aria-hidden="true"
                                ></i>
                                Check Pass Rates (From ₱70)
                            </a>
                            <a
                                href={settings.phone ? `tel:${settings.phone.replace(/[^\d+]/g, "")}` : "#location"}
                                className="btn-secondary"
                            >
                                <i
                                    className="fa-solid fa-phone"
                                    aria-hidden="true"
                                ></i>
                                {settings.phone ? `Call Our Desk (${settings.phone})` : "Visit Our Front Desk"}
                            </a>
                        </div>
                    </div>
                </section>
            </main>

            <Footer gymName={gymName} address={settings.address} phone={settings.phone} email={settings.email} />
        </>
    );
}
