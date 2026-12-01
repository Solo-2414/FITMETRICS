import assert from "node:assert/strict";
import {
  createBlinkLiveness,
  shuffleLivenessActions,
  stepBlinkLiveness,
} from '../src/lib/blinkLiveness.js';

const frame = (now, overrides = {}) => ({
  facePresent: true,
  faceCount: 1,
  leftBlink: 0.1,
  rightBlink: 0.1,
  yaw: 0,
  pitch: 0,
  centered: true,
  faceSizeOk: true,
  now,
  ...overrides,
});

const sequence = (random = () => 0) => {
  let state = createBlinkLiveness({ now: 0, random });
  let now = 0;
  for (const action of state.actions.slice(0, 2)) {
    const yaw = action === "turn_left" ? 20 : -20;
    state = stepBlinkLiveness(state, frame(++now, { yaw }));
    state = stepBlinkLiveness(state, frame(++now, { yaw }));
  }
  return { state, now };
};

assert.deepEqual(shuffleLivenessActions(() => 0), ["turn_right", "turn_left", "blink"]);
assert.deepEqual(shuffleLivenessActions(() => 0.99), ["turn_left", "turn_right", "blink"]);

let { state, now } = sequence();
state = stepBlinkLiveness(state, frame(++now));
assert.equal(state.status, "blink_now");
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.7, rightBlink: 0.8 }));
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.75 }));
state = stepBlinkLiveness(state, frame(++now));
assert.equal(state.status, "blink_detected");
assert.equal(state.completedActions.includes("blink"), true);
assert.equal(stepBlinkLiveness(state, frame(now + 399)).status, "blink_detected");
assert.equal(stepBlinkLiveness(state, frame(now + 400)).status, "capture_ready");

({ state, now } = sequence());
state = stepBlinkLiveness(state, frame(++now));
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.1 }));
state = stepBlinkLiveness(state, frame(++now));
assert.equal(state.completedActions.includes("blink"), false);
assert.notEqual(state.status, "capture_ready");

({ state, now } = sequence());
state = stepBlinkLiveness(state, frame(++now));
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.8 }));
state = stepBlinkLiveness(state, frame(++now, { facePresent: false, faceCount: 0 }));
assert.equal(state.status, "waiting_for_face");
assert.equal(state.closedFrames, 0);
assert.equal(state.openSeen, false);

({ state, now } = sequence());
state = stepBlinkLiveness(state, frame(++now, { faceCount: 2 }));
assert.equal(state.status, "waiting_for_face");
assert.match(state.instruction, /Only one face/);

({ state, now } = sequence());
state = stepBlinkLiveness(state, frame(++now));
state = stepBlinkLiveness(state, frame(++now, { yaw: 20 }));
assert.equal(state.actionIndex, 2);
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.8 }));
assert.equal(state.completedActions.includes("blink"), false);

({ state } = sequence());
assert.equal(stepBlinkLiveness(state, frame(15_000)).status, "timeout");

({ state, now } = sequence());
state = stepBlinkLiveness(state, frame(++now));
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.8 }));
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.8 }));
assert.notEqual(state.status, "capture_ready");
state = stepBlinkLiveness(state, frame(++now));
assert.equal(state.status, "blink_detected");

console.log('Blink and head-turn liveness tests passed.');
