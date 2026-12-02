const MANILA_TIME_ZONE = "Asia/Manila";

export const capitalizeFirstLetter = (value) => {
    const text = String(value ?? "");
    return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text;
};

export const formatManilaDate = (value) => {
    const date =
        typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
            ? new Date(`${value}T12:00:00+08:00`)
            : new Date(value);

    return new Intl.DateTimeFormat("en-US", {
        timeZone: MANILA_TIME_ZONE,
        month: "long",
        day: "numeric",
        year: "numeric",
    }).format(date);
};

export const formatManilaTime = (value) => value
    ? new Intl.DateTimeFormat("en-US", {
        timeZone: MANILA_TIME_ZONE,
        hour: "numeric",
        minute: "2-digit",
    }).format(new Date(value))
    : "—";

export const formatManilaDateTime = (value) => value
    ? new Intl.DateTimeFormat("en-US", {
        timeZone: MANILA_TIME_ZONE,
        dateStyle: "medium",
        timeStyle: "short",
    }).format(new Date(value))
    : "—";

export const formatDurationMinutes = (value) => {
    const totalMinutes = Math.max(0, Math.floor(Number(value) || 0));
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const hourText = hours ? `${hours} hr${hours === 1 ? "" : "s"}` : "";
    const minuteText = minutes
        ? `${minutes} min${minutes === 1 ? "" : "s"}`
        : "";

    if (hourText && minuteText) return `${hourText} and ${minuteText}`;
    return hourText || minuteText || "0 min";
};

export const formatMoney = (value) =>
    new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(Number(value) || 0);
