import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { registerStepUpHandler } from "../lib/api";
import StepUpModal from "../components/admin/StepUpModal";
import { StepUpContext } from "./StepUpContext";

export default function StepUpProvider({ children }) {
    const [open, setOpen] = useState(false);
    const [instance, setInstance] = useState(0);
    const pending = useRef(null);

    const requestStepUp = useCallback(() => {
        if (pending.current) return pending.current.promise;
        let resolve;
        const promise = new Promise((complete) => {
            resolve = complete;
        });
        pending.current = { promise, resolve };
        setInstance((value) => value + 1);
        setOpen(true);
        return promise;
    }, []);

    const complete = useCallback((verified) => {
        const current = pending.current;
        if (!current) return;
        pending.current = null;
        setOpen(false);
        current.resolve(verified);
    }, []);

    useLayoutEffect(() => {
        const unregister = registerStepUpHandler(requestStepUp);
        return () => {
            unregister();
            if (pending.current) {
                pending.current.resolve(false);
                pending.current = null;
            }
        };
    }, [requestStepUp]);

    return (
        <StepUpContext.Provider value={{ requestStepUp }}>
            {children}
            <StepUpModal key={instance} open={open} onComplete={complete} />
        </StepUpContext.Provider>
    );
}
