import { useEffect, useState } from "react";
import { serverNow } from "../lib/serverTime";

export function useManilaClock() {
    const [now, setNow] = useState(() => serverNow());

    useEffect(() => {
        const update = () => setNow(serverNow());
        update();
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
