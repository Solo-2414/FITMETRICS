import { useEffect, useRef, useState } from "react";

export function useManilaClock(serverTime) {
    const serverOffset = useRef(0);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!serverTime) return;
        const timestamp = new Date(serverTime).getTime();
        if (!Number.isFinite(timestamp)) return;
        serverOffset.current = timestamp - Date.now();
    }, [serverTime]);

    useEffect(() => {
        const timer = window.setInterval(
            () => setNow(Date.now() + serverOffset.current),
            1000,
        );
        return () => window.clearInterval(timer);
    }, []);

    return now;
}
