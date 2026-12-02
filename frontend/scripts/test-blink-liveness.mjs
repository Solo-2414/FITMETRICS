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

const completeTurn = (state, now, action) => {
  const yaw = action === "turn_left" ? 20 : -20;
  state = stepBlinkLiveness(state, frame(++now, { yaw }));
  state = stepBlinkLiveness(state, frame(++now, { yaw }));
  return { state, now };
};

const completeBlink = (state, now) => {
  for (let count = 0; count < 3; count += 1) {
    now += 180;
    state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.8 }));
    state = stepBlinkLiveness(state, frame(++now));
  }
  return { state, now };
};

const beforeBlink = (random = () => 0) => {
  let state = createBlinkLiveness({ now: 0, random });
  let now = 0;
  for (const action of state.actions) {
    if (action === "blink_3") break;
    ({ state, now } = completeTurn(state, now, action));
  }
  return { state, now };
};

const completeChallenge = (random = () => 0) => {
  let state = createBlinkLiveness({ now: 0, random });
  let now = 0;
  for (const action of state.actions) {
    if (action === "blink_3") {
      ({ state, now } = completeBlink(state, now));
    } else {
      ({ state, now } = completeTurn(state, now, action));
    }
  }
  state = stepBlinkLiveness(state, frame(++now));
  return { state, now };
};

assert.deepEqual(shuffleLivenessActions(() => 0), ["turn_right", "blink_3", "turn_left"]);
assert.deepEqual(shuffleLivenessActions(() => 0.99), ["turn_left", "turn_right", "blink_3"]);
assert.deepEqual([...shuffleLivenessActions(() => 0)].sort(), ["blink_3", "turn_left", "turn_right"]);

let { state, now } = beforeBlink();
state = stepBlinkLiveness(state, frame(++now));
assert.equal(state.status, "blink_now");
assert.match(state.instruction, /Blink 1\/3/);
for (let blink = 1; blink <= 3; blink += 1) {
  if (blink > 1) now += 180;
  state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.8 }));
  state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.8 }));
  assert.equal(state.blinkCount, blink - 1);
  state = stepBlinkLiveness(state, frame(++now));
  assert.equal(state.blinkCount, blink);
  assert.equal(state.completedActions.includes("blink_3"), blink === 3);
}
assert.equal(state.actionIndex, 2);
assert.match(state.instruction, /Blink challenge complete/);

({ state, now } = beforeBlink());
state = stepBlinkLiveness(state, frame(++now));
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.42, rightBlink: 0.1 }));
assert.equal(state.blinkState, "CLOSED");
state = stepBlinkLiveness(state, frame(++now));
assert.equal(state.blinkCount, 1);
assert.equal(state.completedActions.includes("blink_3"), false);

({ state, now } = beforeBlink());
state = stepBlinkLiveness(state, frame(++now));
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.35, rightBlink: 0.2 }));
assert.equal(state.blinkState, "CLOSED");
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.18, rightBlink: 0.1 }));
assert.equal(state.blinkCount, 1);

({ state, now } = beforeBlink());
state = stepBlinkLiveness(state, frame(++now));
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.32, rightBlink: 0.1 }));
state = stepBlinkLiveness(state, frame(++now));
assert.equal(state.blinkCount, 0);

({ state, now } = beforeBlink());
state = stepBlinkLiveness(state, frame(++now));
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.8 }));
state = stepBlinkLiveness(state, frame(++now));
state = stepBlinkLiveness(state, frame(now + 100, { leftBlink: 0.8, rightBlink: 0.8 }));
assert.equal(state.blinkState, "OPEN");
state = stepBlinkLiveness(state, frame(now + 101));
assert.equal(state.blinkCount, 1);
state = stepBlinkLiveness(state, frame(now + 180, { leftBlink: 0.8, rightBlink: 0.8 }));
assert.equal(state.blinkState, "CLOSED");

({ state, now } = beforeBlink());
state = stepBlinkLiveness(state, frame(++now, { leftBlink: 0.8, rightBlink: 0.8 }));
state = stepBlinkLiveness(state, frame(++now, { facePresent: false, faceCount: 0 }));
assert.equal(state.status, "waiting_for_face");
assert.equal(state.blinkState, "OPEN");

({ state, now } = beforeBlink());
state = stepBlinkLiveness(state, frame(++now, { faceCount: 2 }));
assert.equal(state.status, "waiting_for_face");
assert.match(state.instruction, /Only one face/);

({ state, now } = beforeBlink());
state = stepBlinkLiveness(state, frame(++now, { brightnessOk: false }));
assert.match(state.instruction, /Improve the lighting/);
assert.equal(state.blinkCount, 0);

({ state, now } = completeChallenge());
assert.equal(state.status, "blink_detected");
assert.match(state.instruction, /straight at the camera for 1 second/);
assert.equal(stepBlinkLiveness(state, frame(now + 999)).status, "blink_detected");
assert.equal(stepBlinkLiveness(state, frame(now + 1000)).status, "capture_ready");

({ state } = beforeBlink());
assert.equal(stepBlinkLiveness(state, frame(15_000)).status, "timeout");

console.log('Blink and head-turn liveness tests passed.');
