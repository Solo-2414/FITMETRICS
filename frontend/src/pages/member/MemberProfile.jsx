import { useEffect, useState, useRef } from "react";
import MemberLayout from "../../components/member/MemberLayout";
import styles from "./MemberProfile.module.css";
import { api } from "../../lib/api";
import { SkeletonMemberProfile } from "../../components/ui/Skeleton";
import InlineError from "../../components/ui/InlineError";
import { useToast } from "../../components/ui/toast/useToast";

const profileNamePattern = /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u;

const validateMemberProfile = (values) => {
    const errors = {};
    const firstName = String(values.first_name || "").trim();
    const lastName = String(values.last_name || "").trim();
    const phone = String(values.phone || "").trim();
    const contactName = String(values.emergency_contact_name || "").trim();
    const relationship = String(values.emergency_contact_relationship || "").trim();
    const contactPhone = String(values.emergency_contact_phone || "").trim();
    const healthNotes = String(values.health_notes || "");

    if (!firstName) errors.first_name = "Enter your first name.";
    else if (firstName.length > 80 || !profileNamePattern.test(firstName)) {
        errors.first_name = "Use up to 80 letters, spaces, apostrophes, periods, or hyphens.";
    }

    if (!lastName) errors.last_name = "Enter your last name.";
    else if (lastName.length > 80 || !profileNamePattern.test(lastName)) {
        errors.last_name = "Use up to 80 letters, spaces, apostrophes, periods, or hyphens.";
    }

    if (`${firstName} ${lastName}`.length > 120) {
        errors.last_name = "First and last names must total 120 characters or fewer.";
    }
    if (!["Male", "Female", "Other"].includes(values.gender)) {
        errors.gender = "Choose a gender.";
    }
    if (!/^09\d{9}$/.test(phone)) {
        errors.phone = "Enter an 11-digit Philippine mobile number starting with 09.";
    }
    const hasEmergencyContact = Boolean(contactName || relationship || contactPhone);
    if (hasEmergencyContact && !contactName) {
        errors.emergency_contact_name = "Enter a name when providing emergency contact details.";
    } else if (contactName && (contactName.length > 80 || !profileNamePattern.test(contactName))) {
        errors.emergency_contact_name = "Use up to 80 letters, spaces, apostrophes, periods, or hyphens.";
    }
    if (relationship.length > 80) {
        errors.emergency_contact_relationship = "Relationship must be 80 characters or fewer.";
    }
    if (hasEmergencyContact && !contactPhone) {
        errors.emergency_contact_phone = "Enter a phone number when providing emergency contact details.";
    } else if (contactPhone && !/^09\d{9}$/.test(contactPhone)) {
        errors.emergency_contact_phone = "Enter an 11-digit Philippine mobile number starting with 09.";
    }
    if (healthNotes.length > 1000) {
        errors.health_notes = "Notes must be 1,000 characters or fewer.";
    }

    return errors;
};

export default function MemberProfile() {
    const toast = useToast();
    const fileInputRef = useRef(null);
    const formRef = useRef(null);

    const [data, setData] = useState(null);
    const [dashboard, setDashboard] = useState(null);
    const [profile, setProfile] = useState(null);
    const [error, setError] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const [fieldErrors, setFieldErrors] = useState({});

    // Staged photo states (only persisted when "Save Profile Changes" is clicked)
    const [stagedPhotoFile, setStagedPhotoFile] = useState(null);
    const [stagedPhotoPreview, setStagedPhotoPreview] = useState(null);
    const [isPhotoMarkedDeleted, setIsPhotoMarkedDeleted] = useState(false);

    const attendance = dashboard?.attendance;
    const membership = dashboard?.membership;
    const current = data?.current;
    const currentPlan = current?.membership_plans;
    const expiration = membership?.end_date
        ? new Date(membership.end_date).toLocaleDateString()
        : "...";

    useEffect(() => {
        api("/member/membership")
            .then(setData)
            .catch((err) => setError(err.message));
    }, []);
    useEffect(() => {
        api("/member/dashboard")
            .then(setDashboard)
            .catch((err) => setError(err.message));
    }, []);
    useEffect(() => {
        api("/me")
            .then(setProfile)
            .catch((err) => setError(err.message));
    }, []);
    // Clean up local object URL when preview changes or unmounts
    useEffect(() => {
        return () => {
            if (stagedPhotoPreview && stagedPhotoPreview.startsWith("blob:")) {
                URL.revokeObjectURL(stagedPhotoPreview);
            }
        };
    }, [stagedPhotoPreview]);

    // Trigger hidden file explorer when "Change Photo" is clicked
    const handleChangePhotoClick = () => {
        fileInputRef.current?.click();
    };

    // Stage selected photo locally (5MB max) without saving to backend yet
    const handleFileSelected = (event) => {
        const file = event.target.files?.[0];
        if (!file) return;

        if (!file.type.startsWith("image/")) {
            toast.error(
                "Please select a valid image file (JPG, PNG, or WebP).",
            );
            event.target.value = "";
            return;
        }

        const maxBytes = 5 * 1024 * 1024; // 5MB
        if (file.size > maxBytes) {
            toast.error("Image exceeds the 5MB maximum file size.");
            event.target.value = "";
            return;
        }

        const previewUrl = URL.createObjectURL(file);
        setStagedPhotoFile(file);
        setStagedPhotoPreview(previewUrl);
        setIsPhotoMarkedDeleted(false);
        toast.info("New profile photo selected. Click 'Save Profile Changes' to apply.");
    };

    // Stage photo deletion locally (only if a saved or staged photo exists)
    const handleDeletePhotoClick = () => {
        const existingAvatar =
            profile?.avatar_url || profile?.photo_url || profile?.profile_photo;

        if (!existingAvatar && !stagedPhotoPreview) {
            toast.error("No profile photo to delete.");
            return;
        }

        if (stagedPhotoPreview && stagedPhotoPreview.startsWith("blob:")) {
            URL.revokeObjectURL(stagedPhotoPreview);
        }

        setStagedPhotoFile(null);
        setStagedPhotoPreview(null);
        if (fileInputRef.current) fileInputRef.current.value = "";

        if (existingAvatar) {
            setIsPhotoMarkedDeleted(true);
            toast.info("Profile photo marked for removal. Click 'Save Profile Changes' to confirm.");
        }
    };

    // Revert unsaved form inputs and staged photo changes
    const handleCancel = () => {
        formRef.current?.reset();
        setFieldErrors({});
        if (stagedPhotoPreview && stagedPhotoPreview.startsWith("blob:")) {
            URL.revokeObjectURL(stagedPhotoPreview);
        }
        setStagedPhotoFile(null);
        setStagedPhotoPreview(null);
        setIsPhotoMarkedDeleted(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    // Helper to convert selected File to base64 Data URL for JSON PATCH payloads
    const fileToDataUrl = (file) =>
        new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });

    const save = async (event) => {
        event.preventDefault();
        const formEntries = Object.fromEntries(
            new FormData(event.currentTarget).entries(),
        );
        const validationErrors = validateMemberProfile(formEntries);
        setFieldErrors(validationErrors);
        if (Object.keys(validationErrors).length) {
            formRef.current?.elements.namedItem(Object.keys(validationErrors)[0])?.focus();
            return;
        }

        setIsSaving(true);

        try {
            const payload = {
                full_name: `${formEntries.first_name} ${formEntries.last_name}`.trim(),
                phone: String(formEntries.phone).trim(),
                gender: formEntries.gender,
                emergency_contact_name: String(formEntries.emergency_contact_name).trim(),
                emergency_contact_relationship: String(formEntries.emergency_contact_relationship || "").trim(),
                emergency_contact_phone: String(formEntries.emergency_contact_phone).trim(),
                health_notes: formEntries.health_notes,
            };

            // Apply staged photo upload or deletion only on Save
            if (stagedPhotoFile) {
                const base64Photo = await fileToDataUrl(stagedPhotoFile);
                payload.avatar_url = base64Photo;
            } else if (isPhotoMarkedDeleted) {
                payload.avatar_url = null;
            }

            const result = await api("/me", {
                method: "PATCH",
                body: payload,
            });

            const updatedProfile = {
                ...profile,
                ...result,
                avatar_url: stagedPhotoFile
                    ? result?.avatar_url || payload.avatar_url
                    : isPhotoMarkedDeleted
                      ? null
                      : (result?.avatar_url ?? profile?.avatar_url),
            };

            setProfile(updatedProfile);

            // Persist across route changes without refreshing ("" means explicitly deleted)
            sessionStorage.setItem(
                "cached_avatar_url",
                updatedProfile.avatar_url || "",
            );

            // Notify MemberLayout / Topbar immediately
            window.dispatchEvent(
                new CustomEvent("profile-updated", { detail: updatedProfile }),
            );

            // Clear staged states after successful save
            setStagedPhotoFile(null);
            setStagedPhotoPreview(null);
            setIsPhotoMarkedDeleted(false);
            setFieldErrors({});
            if (fileInputRef.current) fileInputRef.current.value = "";

            const successMsg = "Profile changes have been successfully saved!";
            toast.success(successMsg);
        } catch (err) {
            const errMsg = err.message || "Failed to save profile changes.";
            toast.error(errMsg);
        } finally {
            setIsSaving(false);
        }
    };
    const clearFieldError = (field) => {
        setFieldErrors((current) => ({ ...current, [field]: "" }));
    };
    const fieldError = (field) => fieldErrors[field] && (
        <small id={`${field}-error`} className={styles.fieldError}>
            {fieldErrors[field]}
        </small>
    );

    useEffect(() => {
        // Existing fetch
        api("/me").then(setProfile).catch(console.error);

        // Sync immediately when profile or avatar is updated on MemberProfile
        const handleProfileUpdate = (event) => {
            if (event.detail) {
                setProfile((prev) => ({ ...prev, ...event.detail }));
            } else {
                api("/me").then(setProfile).catch(console.error);
            }
        };

        window.addEventListener("profile-updated", handleProfileUpdate);
        return () =>
            window.removeEventListener("profile-updated", handleProfileUpdate);
    }, []);

    const savedAvatarUrl =
        profile?.avatar_url || profile?.photo_url || profile?.profile_photo;
    const activeAvatarUrl = isPhotoMarkedDeleted
        ? null
        : stagedPhotoPreview || savedAvatarUrl;
    const hasDeletablePhoto = Boolean(activeAvatarUrl);

    return (
        <MemberLayout>
            {error && <InlineError error={error} />}
            {!profile || !data || !dashboard ? (
                <SkeletonMemberProfile />
            ) : (
                <>
                    <div
                        className="mb-4"
                        data-aos="fade-down"
                        data-aos-delay="100"
                    >
                        <h1 className={styles.pageTitle}>My Profile</h1>
                        <p className={styles.pageDesc}>
                            Update your personal information, membership
                            details, and training notes for the gym staff.
                        </p>
                    </div>

                    <div
                        className={`${styles.profileBanner} p-4 mb-4 d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-4`}
                        data-aos="fade-up"
                        data-aos-delay="200"
                    >
                        <div className="d-flex flex-column">
                            <div className="d-flex flex-wrap align-items-center gap-3 mb-2">
                                <h2 className={styles.memberName}>
                                    {profile?.full_name
                                        ? profile.full_name
                                        : "Member Name"}
                                </h2>
                                <span className={styles.statusBadge}>
                                    <span className={styles.statusDot}></span>{" "}
                                    Active Member
                                </span>
                            </div>
                            <p className={styles.memberSince}>
                                Analyn's Fitness Gym Member since{" "}
                                {profile?.created_at
                                    ? new Date(
                                          profile.created_at,
                                      ).toLocaleDateString("en-US", {
                                          month: "long",
                                          day: "numeric",
                                          year: "numeric",
                                      })
                                    : "..."}
                            </p>
                            <div
                                className="d-flex flex-column flex-sm-row align-items-sm-center gap-2 text-white"
                                style={{ fontSize: "0.8rem" }}
                            >
                                <span>
                                    {currentPlan?.name ||
                                        "No active membership"}{" "}
                                </span>
                                <span
                                    className={`${styles.divider} d-none d-sm-block`}
                                ></span>
                                <span>
                                    <i className="fa-solid fa-dumbbell text-success"></i>{" "}
                                    Assigned Trainer:{" "}
                                    {current?.coaches?.display_name ||
                                        "No assigned trainer"}
                                </span>
                            </div>
                        </div>
                        <div className="d-flex gap-3">
                            <div className={styles.statBox}>
                                <span className={styles.statLabel}>
                                    ATTENDANCE
                                </span>
                                <span className={styles.statValue}>
                                    {attendance?.visit_count ?? "..."}
                                </span>
                                <span className={styles.statSub}>
                                    This Month
                                </span>
                            </div>
                            <div className={styles.statBox}>
                                <span className={styles.statLabel}>
                                    NEXT DUE
                                </span>
                                <span className={styles.statValue}>
                                    {expiration
                                        ? new Date(
                                              expiration,
                                          ).toLocaleDateString("en-US", {
                                              month: "long",
                                              day: "numeric",
                                              year: "numeric",
                                          })
                                        : "..."}
                                </span>
                                <span className={styles.statSub}>
                                    Auto-renew
                                </span>
                            </div>
                        </div>
                    </div>

                    <form
                        ref={formRef}
                        onSubmit={save}
                        noValidate
                        key={profile?.updated_at || "profile-loading"}
                    >
                        <div className="row g-4 mb-4">
                            <div className="col-12 col-lg-8">
                                <div
                                    className={`${styles.panelCard} p-4`}
                                    data-aos="fade-right"
                                    data-aos-delay="300"
                                >
                                    <div className="d-flex flex-column flex-sm-row justify-content-between align-items-sm-start mb-4 border-bottom border-secondary pb-3 gap-3">
                                        <div>
                                            <h3 className={styles.panelTitle}>
                                                Personal Information
                                            </h3>
                                            <p className={styles.panelDesc}>
                                                Keep your contact details
                                                accurate for gym desk updates.
                                            </p>
                                        </div>
                                        <span className={styles.editableBadge}>
                                            Editable Details
                                        </span>
                                    </div>

                                    <div className="row g-3">
                                        <div className="col-12 col-md-6">
                                            <label className={styles.formLabel} htmlFor="first-name-input">
                                                First Name
                                            </label>
                                            <input
                                                id="first-name-input"
                                                type="text"
                                                className={styles.formInput}
                                                name="first_name"
                                                required
                                                maxLength={80}
                                                aria-invalid={Boolean(fieldErrors.first_name)}
                                                aria-describedby={fieldErrors.first_name ? "first_name-error" : undefined}
                                                onChange={() => clearFieldError("first_name")}
                                                defaultValue={
                                                    profile?.full_name
                                                        ?.split(" ")
                                                        .slice(0, -1)
                                                        .join(" ") || ""
                                                }
                                            />
                                            {fieldError("first_name")}
                                        </div>
                                        <div className="col-12 col-md-6">
                                            <label className={styles.formLabel} htmlFor="last-name-input">
                                                Last Name
                                            </label>
                                            <input
                                                id="last-name-input"
                                                type="text"
                                                className={styles.formInput}
                                                name="last_name"
                                                required
                                                maxLength={80}
                                                aria-invalid={Boolean(fieldErrors.last_name)}
                                                aria-describedby={fieldErrors.last_name ? "last_name-error" : undefined}
                                                onChange={() => clearFieldError("last_name")}
                                                defaultValue={
                                                    profile?.full_name
                                                        ?.split(" ")
                                                        .slice(-1)[0] || ""
                                                }
                                            />
                                            {fieldError("last_name")}
                                        </div>
                                        <div className="col-12 col-md-6">
                                            <label className={styles.formLabel} htmlFor="email-input">
                                                Email Address
                                            </label>
                                            <div className={styles.inputGroup}>
                                                <i className="fa-regular fa-envelope"></i>
                                                <input
                                                    id="email-input"
                                                    type="email"
                                                    name="email"
                                                    className={
                                                        styles.formInputGroup
                                                    }
                                                    readOnly
                                                    maxLength={254}
                                                    defaultValue={
                                                        profile?.email || ""
                                                    }
                                                />
                                            </div>
                                            {fieldError("email")}
                                        </div>
                                        <div className="col-12 col-md-6">
                                            <label className={styles.formLabel} htmlFor="gender-input">
                                                Gender
                                            </label>
                                            <select
                                                id="gender-input"
                                                className={styles.formSelect}
                                                name="gender"
                                                required
                                                aria-invalid={Boolean(fieldErrors.gender)}
                                                aria-describedby={fieldErrors.gender ? "gender-error" : undefined}
                                                onChange={() => clearFieldError("gender")}
                                                defaultValue={
                                                    profile?.gender || ""
                                                }
                                            >
                                                <option value="" disabled>
                                                    Select gender
                                                </option>
                                                <option value="Male">
                                                    Male
                                                </option>
                                                <option value="Female">
                                                    Female
                                                </option>
                                                <option value="Other">
                                                    Other
                                                </option>
                                            </select>
                                            {fieldError("gender")}
                                        </div>
                                        <div className="col-12 col-md-6">
                                            <label className={styles.formLabel} htmlFor="phone-input">
                                                Phone Number
                                            </label>
                                            <div className={styles.inputGroup}>
                                                <i className="fa-solid fa-phone"></i>
                                                <input
                                                    id="phone-input"
                                                    type="tel"
                                                    inputMode="numeric"
                                                    maxLength={11}
                                                    required
                                                    className={
                                                        styles.formInputGroup
                                                    }
                                                    name="phone"
                                                    aria-invalid={Boolean(fieldErrors.phone)}
                                                    aria-describedby={fieldErrors.phone ? "phone-error" : undefined}
                                                    onChange={(event) => {
                                                        event.target.value = event.target.value.replace(/\D/g, "").slice(0, 11);
                                                        clearFieldError("phone");
                                                    }}
                                                    defaultValue={
                                                        profile?.phone || ""
                                                    }
                                                />
                                            </div>
                                            {fieldError("phone")}
                                        </div>
                                    </div>
                                </div>

                                <div
                                    className={`${styles.panelCard} p-4 mt-4`}
                                    data-aos="fade-right"
                                    data-aos-delay="400"
                                >
                                    <div className="d-flex align-items-start gap-3 mb-4">
                                        <i className="fa-regular fa-address-card text-warning fs-4 mt-1"></i>
                                        <div>
                                            <h3 className={styles.panelTitle}>
                                                Emergency Contact Details
                                            </h3>
                                            <p className={styles.panelDesc}>
                                                A family member or close friend
                                                gym staff can reach in case you
                                                feel unwell.
                                            </p>
                                        </div>
                                    </div>

                                    <div className="row g-3">
                                        <div className="col-12 col-md-4">
                                            <label className={styles.formLabel} htmlFor="emergency-contact-name-input">
                                                Contact Person
                                            </label>
                                            <input
                                                id="emergency-contact-name-input"
                                                type="text"
                                                className={styles.formInput}
                                                name="emergency_contact_name"
                                                maxLength={80}
                                                aria-invalid={Boolean(fieldErrors.emergency_contact_name)}
                                                aria-describedby={fieldErrors.emergency_contact_name ? "emergency_contact_name-error" : undefined}
                                                onChange={() => clearFieldError("emergency_contact_name")}
                                                defaultValue={
                                                    profile?.emergency_contact_name ||
                                                    ""
                                                }
                                            />
                                            {fieldError("emergency_contact_name")}
                                        </div>
                                        <div className="col-12 col-md-4">
                                            <label className={styles.formLabel} htmlFor="emergency-contact-relationship-input">
                                                Relationship
                                            </label>
                                            <input
                                                id="emergency-contact-relationship-input"
                                                type="text"
                                                className={styles.formInput}
                                                name="emergency_contact_relationship"
                                                maxLength={80}
                                                aria-invalid={Boolean(fieldErrors.emergency_contact_relationship)}
                                                aria-describedby={fieldErrors.emergency_contact_relationship ? "emergency_contact_relationship-error" : undefined}
                                                onChange={() => clearFieldError("emergency_contact_relationship")}
                                                defaultValue={
                                                    profile?.emergency_contact_relationship ||
                                                    ""
                                                }
                                                placeholder="e.g., Mother, Brother, Spouse"
                                            />
                                            {fieldError("emergency_contact_relationship")}
                                        </div>
                                        <div className="col-12 col-md-4">
                                            <label className={styles.formLabel} htmlFor="emergency-contact-phone-input">
                                                Emergency Phone Number
                                            </label>
                                            <div className={styles.inputGroup}>
                                                <i className="fa-solid fa-phone"></i>
                                                <input
                                                    id="emergency-contact-phone-input"
                                                    type="tel"
                                                    inputMode="numeric"
                                                    maxLength={11}
                                                    className={
                                                        styles.formInputGroup
                                                    }
                                                    name="emergency_contact_phone"
                                                    aria-invalid={Boolean(fieldErrors.emergency_contact_phone)}
                                                    aria-describedby={fieldErrors.emergency_contact_phone ? "emergency_contact_phone-error" : undefined}
                                                    onChange={(event) => {
                                                        event.target.value = event.target.value.replace(/\D/g, "").slice(0, 11);
                                                        clearFieldError("emergency_contact_phone");
                                                    }}
                                                    defaultValue={
                                                        profile?.emergency_contact_phone ||
                                                        ""
                                                    }
                                                />
                                            </div>
                                            {fieldError("emergency_contact_phone")}
                                        </div>
                                    </div>
                                </div>

                                <div
                                    className={`${styles.panelCard} p-4 mt-4`}
                                    data-aos="fade-right"
                                    data-aos-delay="500"
                                >
                                    <div className="d-flex align-items-start gap-3 mb-4">
                                        <i className="fa-solid fa-notes-medical text-warning fs-4 mt-1"></i>
                                        <div>
                                            <h3 className={styles.panelTitle}>
                                                Health & Workout Notes
                                            </h3>
                                            <p className={styles.panelDesc}>
                                                Personal physical considerations
                                                and reminders for Coach Mark and
                                                the gym team.
                                            </p>
                                        </div>
                                    </div>

                                    <div className="mt-3">
                                        <label className={styles.formLabel} htmlFor="health-notes-input">
                                            Notes for Trainers & Floor
                                            Instructors
                                        </label>
                                        <textarea
                                            id="health-notes-input"
                                            className={styles.formTextarea}
                                            name="health_notes"
                                            rows="4"
                                            maxLength={1000}
                                            aria-invalid={Boolean(fieldErrors.health_notes)}
                                            aria-describedby={fieldErrors.health_notes ? "health_notes-error" : undefined}
                                            onChange={() => clearFieldError("health_notes")}
                                            defaultValue={
                                                profile?.health_notes || ""
                                            }
                                            placeholder="e.g., Mild knee sensitivity, prefer dumbbell squats over heavy barbell back squats. Working on endurance and general core conditioning."
                                        ></textarea>
                                        {fieldError("health_notes")}
                                    </div>

                                    <div className="d-flex align-items-start gap-3 bg-primary bg-opacity-10 border border-primary border-opacity-25 rounded p-3 mt-4">
                                        <i className="fa-solid fa-circle-info text-primary mt-1"></i>
                                        <span
                                            className="text-secondary"
                                            style={{
                                                fontSize: "0.8rem",
                                                lineHeight: "1.5",
                                            }}
                                        >
                                            Analyn's Fitness Gym instructors
                                            check these notes when guiding you
                                            through safe circuit setups or
                                            personal training sessions.
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div className="col-12 col-lg-4">
                                <div
                                    className={`${styles.panelCard} p-4`}
                                    data-aos="fade-left"
                                    data-aos-delay="400"
                                >
                                    <div className="mb-4 border-bottom border-secondary pb-3">
                                        <div>
                                            <span className={styles.panelLabel}>
                                                PROFILE PICTURE
                                            </span>
                                            <h3 className={styles.panelTitle}>
                                                Avatar
                                            </h3>
                                        </div>
                                    </div>

                                    <div className="d-flex flex-column align-items-center justify-content-center py-4">
                                        {/* Hidden File Input */}
                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept="image/png, image/jpeg, image/webp"
                                            className="d-none"
                                            onChange={handleFileSelected}
                                        />

                                        <div className={styles.largeAvatar}>
                                            {activeAvatarUrl ? (
                                                <img
                                                    src={activeAvatarUrl}
                                                    alt="Profile Avatar"
                                                    className={
                                                        styles.avatarImage
                                                    }
                                                />
                                            ) : profile?.full_name ? (
                                                profile.full_name
                                                    .trim()
                                                    .split(" ")
                                                    .map((n) => n[0])
                                                    .join("")
                                                    .toUpperCase()
                                            ) : (
                                                "M"
                                            )}
                                        </div>

                                        <h4
                                            className="mt-3 mb-1 text-white"
                                            style={{
                                                fontFamily:
                                                    "var(--heading-font)",
                                            }}
                                        >
                                            {profile?.full_name
                                                ? profile.full_name
                                                : "Member Name"}
                                        </h4>
                                        <p
                                            className="text-secondary mb-4"
                                            style={{ fontSize: "0.85rem" }}
                                        >
                                            {stagedPhotoFile
                                                ? "Pending save · Click Save Profile Changes"
                                                : isPhotoMarkedDeleted
                                                  ? "Photo marked for removal · Click Save"
                                                  : "Max file size: 5MB"}
                                        </p>

                                        <div className="d-flex gap-2 w-100">
                                            <button
                                                type="button"
                                                onClick={handleChangePhotoClick}
                                                className={`${styles.btnOutlinePrimary} flex-grow-1`}
                                            >
                                                <i className="fa-solid fa-camera"></i>{" "}
                                                Change Photo
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleDeletePhotoClick}
                                                disabled={!hasDeletablePhoto}
                                                title={
                                                    hasDeletablePhoto
                                                        ? "Delete profile photo"
                                                        : "No saved profile photo"
                                                }
                                                className={
                                                    styles.btnOutlineDanger
                                                }
                                                style={
                                                    !hasDeletablePhoto
                                                        ? {
                                                              opacity: 0.45,
                                                              cursor: "not-allowed",
                                                          }
                                                        : undefined
                                                }
                                            >
                                                <i className="fa-solid fa-trash"></i>
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                <div
                                    className={`${styles.panelCard} p-4 mt-4`}
                                    data-aos="fade-left"
                                    data-aos-delay="500"
                                >
                                    <div className="mb-4 border-bottom border-secondary pb-3">
                                        <div>
                                            <span className={styles.panelLabel}>
                                                SUPPORT
                                            </span>
                                            <h3 className={styles.panelTitle}>
                                                Gym Desk Information
                                            </h3>
                                        </div>
                                    </div>

                                    <div className="d-flex flex-column gap-3 mb-4">
                                        <div
                                            className="d-flex justify-content-between align-items-center border-bottom border-secondary pb-2"
                                            style={{ fontSize: "0.85rem" }}
                                        >
                                            <span className="text-secondary">
                                                Monday - Saturday
                                            </span>
                                            <span className="text-white fw-bold">
                                                6:00 AM - 9:00 PM
                                            </span>
                                        </div>
                                        <div
                                            className="d-flex justify-content-between align-items-center border-bottom border-secondary pb-2"
                                            style={{ fontSize: "0.85rem" }}
                                        >
                                            <span className="text-secondary">
                                                Sunday
                                            </span>
                                            <span className="text-white fw-bold">
                                                8:00 AM - 6:00 PM
                                            </span>
                                        </div>
                                        <div
                                            className="d-flex justify-content-between align-items-center border-bottom border-secondary pb-2"
                                            style={{ fontSize: "0.85rem" }}
                                        >
                                            <span className="text-secondary">
                                                Front Desk Contact
                                            </span>
                                            <span className="text-white fw-bold">
                                                0920-112-4491
                                            </span>
                                        </div>
                                    </div>

                                    <div className="d-flex align-items-start gap-3 p-3 rounded">
                                        <i className="fa-regular fa-circle-check text-success fs-5 mt-1"></i>
                                        <div>
                                            <h6
                                                className="text-white mb-1"
                                                style={{ fontSize: "0.85rem" }}
                                            >
                                                Regular Check-in Ready
                                            </h6>
                                            <p
                                                className="text-secondary mb-0"
                                                style={{ fontSize: "0.75rem" }}
                                            >
                                                No appointments needed for floor
                                                training.
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div
                            className={`${styles.actionBar} d-flex justify-content-end gap-3 p-3 mt-4 border border-secondary rounded`}
                            data-aos="fade-up"
                            data-aos-delay="600"
                        >
                            <button
                                type="button"
                                onClick={handleCancel}
                                disabled={isSaving}
                                className={styles.btnCancel}
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSaving}
                                className={styles.btnSave}
                            >
                                <i className="fa-regular fa-circle-check"></i>{" "}
                                {isSaving
                                    ? "Saving Changes..."
                                    : "Save Profile Changes"}
                            </button>
                        </div>
                    </form>

                </>
            )}
        </MemberLayout>
    );
}
