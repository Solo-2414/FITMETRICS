import { useEffect, useRef, useState } from "react";

export function useManilaClock(serverTime) {
    const serverOffset = useRef(0);
    const [now, setNow] = useState(() => new Date());

    useEffect(() => {
        if (!serverTime) return;
        const timestamp = new Date(serverTime).getTime();
        if (!Number.isFinite(timestamp)) return;
        serverOffset.current = timestamp - Date.now();
    }, [serverTime]);

    useEffect(() => {
        const update = () => setNow(new Date(Date.now() + serverOffset.current));
        const timer = window.setInterval(update, 1000);
        document.addEventListener("visibilitychange", update);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", update);
        };
    }, []);

    return now;
}

export default useManilaClock;
