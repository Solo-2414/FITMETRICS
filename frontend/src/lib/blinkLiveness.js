const TURN_ACTIONS = ["turn_left", "turn_right"];
const OPEN_THRESHOLD = 0.3;
const CLOSED_THRESHOLD = 0.5;
const TURN_THRESHOLD = 15;
const STRAIGHT_THRESHOLD = 12;
const PITCH_THRESHOLD = 15;
const REQUIRED_HOLD_FRAMES = 2;

export function shuffleLivenessActions(random = Math.random) {
    const turns = [...TURN_ACTIONS];
    for (let index = turns.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(random() * (index + 1));
        [turns[index], turns[swapIndex]] = [turns[swapIndex], turns[index]];
    }
    return [...turns, "blink"];
}

export function createBlinkLiveness({
    now = Date.now(),
    random = Math.random,
    timeoutMs = 15_000,
    captureDelayMs = 400,
} = {}) {
    return {
        actions: shuffleLivenessActions(random),
        actionIndex: 0,
        completedActions: [],
        closedFrames: 0,
        openSeen: false,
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
const eyesOpen = (frame) => frame.leftBlink < OPEN_THRESHOLD && frame.rightBlink < OPEN_THRESHOLD;
const eyesClosed = (frame) => frame.leftBlink > CLOSED_THRESHOLD && frame.rightBlink > CLOSED_THRESHOLD;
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
        closedFrames: 0,
        openSeen: false,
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
            closedFrames: 0,
            captureAt: null,
        });
    }

    if (!frame.facePresent || frame.faceCount !== 1) return waitingForFace(state, frame);
    if (!frame.centered || !frame.faceSizeOk) {
        return stateWith(state, {
            status: "ready",
            instruction: "Center your face in the guide and hold still.",
            holdFrames: 0,
            closedFrames: 0,
            openSeen: false,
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
            instruction: "Blink detected. Keep looking at the camera.",
            captureAt,
        });
    }

    if (![frame.leftBlink, frame.rightBlink, frame.yaw, frame.pitch].every(isFiniteNumber)) {
        return stateWith(state, {
            status: "ready",
            instruction: "Hold still while the camera checks your face.",
            holdFrames: 0,
            closedFrames: 0,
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
            openSeen: false,
            closedFrames: 0,
            holdFrames: 0,
        });
    }

    if (!state.openSeen) {
        if (eyesOpen(frame)) {
            return stateWith(state, {
                openSeen: true,
                status: "blink_now",
                instruction: "Blink both eyes once.",
                closedFrames: 0,
            });
        }
        return stateWith(state, {
            status: "ready",
            instruction: "Look straight at the camera with both eyes open.",
            closedFrames: 0,
        });
    }

    if (eyesClosed(frame)) {
        const closedFrames = state.closedFrames + 1;
        return stateWith(state, {
            closedFrames,
            status: "blink_now",
            instruction: "Open both eyes again.",
        });
    }

    if (state.closedFrames >= REQUIRED_HOLD_FRAMES && eyesOpen(frame)) {
        const completedActions = [...state.completedActions, action];
        const captureAt = frame.now + state.captureDelayMs;
        return stateWith(state, {
            actionIndex: state.actionIndex + 1,
            completedActions,
            closedFrames: 0,
            openSeen: true,
            holdFrames: 0,
            captureAt,
            status: "blink_detected",
            instruction: "Blink detected. Keep looking at the camera.",
        });
    }

    return stateWith(state, {
        closedFrames: 0,
        status: "blink_now",
        instruction: "Blink both eyes once, then open them again.",
    });
}
