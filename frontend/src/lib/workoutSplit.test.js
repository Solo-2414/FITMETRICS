import test from "node:test";
import assert from "node:assert/strict";
import { getSplitMuscles, exerciseMatchesSplit, exerciseSuggestions } from "./workoutSplit.js";

test("maps Push day to push muscle groups", () => {
    assert.deepEqual(getSplitMuscles("Push Day", "Chest & Triceps"), ["chest", "shoulders", "triceps"]);
});

test("matches Chest exercise to Push day", () => {
    assert.equal(exerciseMatchesSplit("Chest", "Push Day", "Chest"), true);
});

test("warns on a Back exercise for a Push day", () => {
    assert.equal(exerciseMatchesSplit("Back", "Push Day", "Chest"), false);
});

test("suggestions are library-backed", () => {
    assert.ok(exerciseSuggestions("chest").includes("Barbell Bench Press"));
});
