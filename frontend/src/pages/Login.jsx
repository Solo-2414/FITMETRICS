import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { homePathForRole } from "../context/homePathForRole";
import "../App.css";
import { api } from "../lib/api";

export default function Login() {
    const [showPassword, setShowPassword] = useState(false);
    const navigate = useNavigate();
    const location = useLocation();
    const { signIn, session, profile, loading } = useAuth();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [loginError, setLoginError] = useState("");
    const [maintenance, setMaintenance] = useState(null);
    useEffect(() => {
        api("/public/status")
            .then((status) =>
                setMaintenance(status.maintenance ? status : null),
            )
            .catch(() => {});
    }, []);

    // Already logged in? Go straight to your own dashboard.
    if (!loading && session && profile) {
        return <Navigate to={homePathForRole(profile.role)} replace />;
    }

    const handleSubmit = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        setLoginError("");
        const { error: signInError, code, profile: prof } = await signIn(
            email,
            password,
        );
        setSubmitting(false);
        if (signInError) {
            setLoginError(code === "INVALID_CREDENTIALS"
                ? "Incorrect Email/Username or Password"
                : signInError);
            return;
        }
        const preferredLanding =
            prof.role === "clerk" && !location.state?.from
                ? (await api("/clerk/settings/preferences").catch(() => ({})))
                      .defaultLandingPage === "attendance"
                    ? "/clerk/attendance"
                    : "/clerk/dashboard"
                : null;
        navigate(
            location.state?.from?.pathname
                ? `${location.state.from.pathname}${location.state.from.search || ""}`
                : preferredLanding || homePathForRole(prof.role),
            { replace: true },
        );
    };

    return (
        <div className="login-wrapper">
            <header
                className="py-3 px-4 d-flex justify-content-between align-items-center w-100 header-login"
                data-aos="fade-down"
            >
                <div className="d-flex align-items-center gap-3">
                    <img
                        src="/logo.png"
                        alt="FITMETRICS Logo"
                        style={{ height: "40px", borderRadius: "8px" }}
                    />
                    <h4
                        className="m-0 text-white d-none d-sm-block"
                        style={{ fontFamily: "var(--heading-font)" }}
                    >
                        FITMETRICS
                    </h4>
                </div>
                <a href="/" className="back-btn border-0 bg-transparent">
                    <i className="fa-solid fa-arrow-left"></i> Back to Home
                </a>
            </header>

            <main className="d-flex flex-column align-items-center justify-content-center flex-grow-1 w-100 px-3">
                <div
                    className="text-center mb-4"
                    data-aos="zoom-in"
                    data-aos-delay="100"
                >
                    <img
                        src="/logo.png"
                        alt="FITMETRICS Logo"
                        style={{
                            height: "64px",
                            borderRadius: "12px",
                            border: "2px solid var(--card-stroke-color)",
                            boxShadow: "0 0 10px rgba(56, 189, 248, 0.2)",
                        }}
                        className="mb-3"
                    />
                    <h2 className="app-title d-flex align-items-center justify-content-center gap-2">
                        FITMETRICS
                    </h2>
                    <p className="app-subtitle m-0 mt-1">
                        Analyn's Fitness Gym
                    </p>
                </div>

                <div
                    className="login-card"
                    data-aos="fade-up"
                    data-aos-delay="200"
                >
                    <h3 className="card-title">Welcome Back</h3>
                    <p className="card-subtitle mb-4">
                        Log in to your account to continue.
                    </p>
                    {/* toast-allow: persistent maintenance notice */}
                    {maintenance && (
                        <div className="alert alert-warning" data-toast-allow="toast-allow">
                            {maintenance.message} Staff access remains
                            available.
                        </div>
                    )}
                    {loginError && (
                        <div
                            className="login-auth-error"
                            role="alert"
                            data-field-error="credential feedback shown inside the login form"
                        >
                            {loginError}
                        </div>
                    )}

                    <form onSubmit={handleSubmit}>
                        <div className="mb-3">
                            <label className="form-label">
                                Email or Username
                            </label>
                            <div className="input-group-custom">
                                <i className="fa-regular fa-envelope icon-left"></i>
                                <input
                                    type="text"
                                    className="form-control-custom"
                                    placeholder="Enter your email or username"
                                    value={email}
                                    onChange={(e) => {
                                        setEmail(e.target.value);
                                        setLoginError("");
                                    }}
                                    autoComplete="username"
                                    required
                                />
                            </div>
                        </div>

                        <div className="mb-2">
                            <label className="form-label">Password</label>
                            <div className="input-group-custom">
                                <i className="fa-solid fa-lock icon-left"></i>
                                <input
                                    type={showPassword ? "text" : "password"}
                                    className="form-control-custom"
                                    placeholder="Enter your password"
                                    value={password}
                                    onChange={(e) => {
                                        setPassword(e.target.value);
                                        setLoginError("");
                                    }}
                                    autoComplete="current-password"
                                    required
                                />
                                <button
                                    type="button"
                                    className="btn-eye icon-right"
                                    onClick={() =>
                                        setShowPassword(!showPassword)
                                    }
                                >
                                    <i
                                        className={`fa-regular ${showPassword ? "fa-eye-slash" : "fa-eye"}`}
                                    ></i>
                                </button>
                            </div>
                        </div>

                        <div className="text-end mb-4">
                            <Link
                                to="/forgot-password"
                                className="forgot-password-link"
                            >
                                Forgot Password?
                            </Link>
                        </div>

                        <button
                            type="submit"
                            className="btn-login w-100 mb-4"
                            disabled={submitting}
                        >
                            {submitting ? "Logging in..." : "Log In"}{" "}
                            <i className="fa-solid fa-arrow-right ms-2"></i>
                        </button>

                        <div className="info-alert d-flex align-items-start gap-3">
                            <i className="fa-solid fa-shield-halved mt-1"></i>
                            <p className="m-0">
                                Accounts are created and registered exclusively
                                by authorized gym staff upon member enrollment.
                            </p>
                        </div>
                    </form>
                </div>
            </main>
        </div>
    );
}
