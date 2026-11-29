import { useEffect, useState } from "react";

export default function useManilaClock() {
    const [now, setNow] = useState(() => new Date());

    useEffect(() => {
        const update = () => setNow(new Date());
        const timer = window.setInterval(update, 1000);
        document.addEventListener("visibilitychange", update);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", update);
        };
    }, []);

    return now;
}
