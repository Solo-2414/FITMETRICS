import { useNavigate } from "react-router-dom";

export default function Footer({ gymName = "FITMETRICS", address, phone, email }) {
    const navigate = useNavigate();

    return (
        <footer className="py-5">
            <div className="container">
                <div className="footer-container d-flex flex-column flex-md-row justify-content-between align-items-start gap-4 mb-4">
                    <div className="footer-brand">
                        <div className="title d-flex align-items-center gap-3 mb-2">
                            <img src="/logo.png" alt="Fitmetrics Logo" />
                            <h3 className="m-0">FITMETRICS</h3>
                            <p className="m-0">· {gymName}</p>
                        </div>
                        <p className="brand-desc">
                            {address || "Address not configured"}
                            {phone && <> · Phone: <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a></>}
                            {email && <> · Email: <a href={`mailto:${email}`}>{email}</a></>}
                        </p>
                    </div>

                    <div className="footer-actions">
                        <button
                            type="button"
                            className="login-btn"
                            onClick={() => navigate("/login")}
                        >
                            <i
                                className="fa-solid fa-right-to-bracket"
                                aria-hidden="true"
                            ></i>
                            Login
                        </button>
                    </div>
                </div>

                <hr />

                <div className="copyright text-center text-md-start">
                    &copy; {new Date().getFullYear()} {gymName}. All rights reserved.
                </div>
            </div>
        </footer>
    );
}
