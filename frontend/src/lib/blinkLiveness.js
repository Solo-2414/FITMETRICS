const LIVENESS_ACTIONS = ["turn_left", "turn_right", "blink_3"];
const OPEN_THRESHOLD = 0.18;
const CLOSED_THRESHOLD = 0.35;
const BLINK_COOLDOWN_MS = 180;
const TURN_THRESHOLD = 15;
const STRAIGHT_THRESHOLD = 12;
const PITCH_THRESHOLD = 15;
const REQUIRED_HOLD_FRAMES = 2;
const REQUIRED_BLINKS = 3;

export function shuffleLivenessActions(random = Math.random) {
    const actions = [...LIVENESS_ACTIONS];
    for (let index = actions.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(random() * (index + 1));
        [actions[index], actions[swapIndex]] = [actions[swapIndex], actions[index]];
    }
    return actions;
}

export function createBlinkLiveness({
    now = Date.now(),
    random = Math.random,
    timeoutMs = 15_000,
    captureDelayMs = 1000,
} = {}) {
    return {
        actions: shuffleLivenessActions(random),
        actionIndex: 0,
        completedActions: [],
        blinkCount: 0,
        blinkState: "OPEN",
        lastBlinkAt: Number.NEGATIVE_INFINITY,
        holdFrames: 0,
        startedAt: now,
        timeoutMs,
        captureDelayMs,
        captureAt: null,
        status: "waiting_for_face",
        instruction: "Move your face into the guide.",
    };
}

const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
const blinkScore = (frame) => Math.max(frame.leftBlink, frame.rightBlink);
const eyesOpen = (frame) => blinkScore(frame) <= OPEN_THRESHOLD;
const headStraight = (frame) => Math.abs(frame.yaw) <= STRAIGHT_THRESHOLD
    && Math.abs(frame.pitch) <= PITCH_THRESHOLD;

function stateWith(state, updates) {
    return { ...state, ...updates };
}

function waitingForFace(state, frame) {
    const instruction = frame.faceCount > 1
        ? "Only one face can be in the frame."
        : "Move your face into the guide.";
    return stateWith(state, {
        status: "waiting_for_face",
        instruction,
        blinkState: "OPEN",
        holdFrames: 0,
        captureAt: null,
    });
}

export function stepBlinkLiveness(state, frame) {
    if (frame.now - state.startedAt >= state.timeoutMs) {
        return stateWith(state, {
            status: "timeout",
            instruction: "The movement check timed out.",
            holdFrames: 0,
            captureAt: null,
        });
    }

    if (frame.brightnessOk === false) {
        return stateWith(state, {
            status: "ready",
            instruction: "Improve the lighting so your face is clearly visible.",
            holdFrames: 0,
            blinkState: "OPEN",
            captureAt: null,
        });
    }

    if (!frame.facePresent || frame.faceCount !== 1) return waitingForFace(state, frame);
    if (!frame.centered || !frame.faceSizeOk) {
        return stateWith(state, {
            status: "ready",
            instruction: "Center your face in the guide and hold still.",
            holdFrames: 0,
            blinkState: "OPEN",
            captureAt: null,
        });
    }

    const action = state.actions[state.actionIndex];
    if (!action) {
        const frameValuesValid = [frame.leftBlink, frame.rightBlink, frame.yaw, frame.pitch].every(isFiniteNumber);
        const captureFrameReady = frameValuesValid
            && headStraight(frame)
            && eyesOpen(frame);
        if (!captureFrameReady) {
            const instruction = !headStraight(frame)
                ? "Look straight at the camera."
                : "Open both eyes and hold still.";
            return stateWith(state, {
                status: "ready",
                instruction,
                captureAt: null,
                holdFrames: 0,
            });
        }
        const captureAt = state.captureAt ?? frame.now + state.captureDelayMs;
        if (frame.now >= captureAt) {
            return stateWith(state, {
                status: "capture_ready",
                instruction: "Challenge complete. Capturing now.",
                captureAt,
            });
        }
        return stateWith(state, {
            status: "blink_detected",
            instruction: "Keep looking straight at the camera for 1 second.",
            captureAt,
        });
    }

    if (![frame.leftBlink, frame.rightBlink, frame.yaw, frame.pitch].every(isFiniteNumber)) {
        return stateWith(state, {
            status: "ready",
            instruction: "Hold still while the camera checks your face.",
            holdFrames: 0,
        });
    }

    if (action === "turn_left" || action === "turn_right") {
        const targetReached = Math.abs(frame.pitch) <= PITCH_THRESHOLD
            && (action === "turn_left"
                ? frame.yaw >= TURN_THRESHOLD
                : frame.yaw <= -TURN_THRESHOLD);
        const holdFrames = targetReached ? state.holdFrames + 1 : 0;
        if (holdFrames >= REQUIRED_HOLD_FRAMES) {
            const completedActions = [...state.completedActions, action];
            const actionIndex = state.actionIndex + 1;
            return stateWith(state, {
                actionIndex,
                completedActions,
                holdFrames: 0,
                status: "ready",
                instruction: actionIndex < state.actions.length
                    ? "Turn complete. Follow the next instruction."
                    : "Turn complete. Hold still.",
            });
        }
        return stateWith(state, {
            holdFrames,
            status: "ready",
            instruction: action === "turn_left"
                ? "Turn your head to your left and hold briefly."
                : "Turn your head to your right and hold briefly.",
        });
    }

    if (!headStraight(frame)) {
        return stateWith(state, {
            status: "ready",
            instruction: "Look straight at the camera before blinking.",
            blinkState: "OPEN",
            holdFrames: 0,
        });
    }

    const combinedBlinkScore = blinkScore(frame);
    if (state.blinkState === "OPEN") {
        if (combinedBlinkScore >= CLOSED_THRESHOLD
            && frame.now - state.lastBlinkAt >= BLINK_COOLDOWN_MS) {
            return stateWith(state, {
                blinkState: "CLOSED",
                status: "blink_now",
                instruction: "Open your eyes to complete the blink.",
            });
        }
        return stateWith(state, {
            status: "blink_now",
            instruction: `Blink ${state.blinkCount + 1}/${REQUIRED_BLINKS}.`,
        });
    }

    if (eyesOpen(frame)) {
        const blinkCount = state.blinkCount + 1;
        const blinkChallengeComplete = blinkCount >= REQUIRED_BLINKS;
        const completedActions = blinkChallengeComplete
            ? [...state.completedActions, action]
            : state.completedActions;
        return stateWith(state, {
            actionIndex: state.actionIndex + (blinkChallengeComplete ? 1 : 0),
            completedActions,
            blinkCount,
            blinkState: "OPEN",
            lastBlinkAt: frame.now,
            holdFrames: 0,
            captureAt: null,
            status: blinkChallengeComplete ? "ready" : "blink_now",
            instruction: blinkChallengeComplete
                ? "Blink challenge complete. Follow the next instruction."
                : `Blink ${blinkCount}/${REQUIRED_BLINKS} complete. Blink ${blinkCount + 1}/${REQUIRED_BLINKS}.`,
        });
    }

    return stateWith(state, {
        status: "blink_now",
        instruction: "Open your eyes to complete the blink.",
    });
}
