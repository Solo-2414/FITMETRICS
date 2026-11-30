import { createContext, useContext } from "react";

export const StepUpContext = createContext(null);

export function useStepUp() {
    const context = useContext(StepUpContext);
    if (!context) throw new Error("useStepUp must be used inside <StepUpProvider>");
    return context;
}
