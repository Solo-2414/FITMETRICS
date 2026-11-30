const MUSCLE_GROUPS = {
    chest: ["chest", "upper chest", "lower chest"],
    back: ["back", "lats", "lower back", "rear delts"],
    shoulders: ["shoulders", "side delts", "front delts", "rear delts"],
    triceps: ["triceps"],
    biceps: ["biceps"],
    quads: ["quads", "quadriceps"],
    hamstrings: ["hamstrings"],
    glutes: ["glutes"],
    calves: ["calves", "calf"],
    arms: ["biceps", "triceps", "forearms"],
    legs: ["quads", "hamstrings", "glutes", "calves"],
    core: ["core", "abs", "abdominals", "obliques"],
};

export const EXERCISE_LIBRARY = {
    chest: ["Barbell Bench Press", "Incline Dumbbell Press", "Decline Bench Press", "Push-Up", "Cable Fly", "Chest Dip", "Machine Chest Press", "Dumbbell Fly"],
    back: ["Lat Pulldown", "Seated Cable Row", "Dumbbell Row", "Pull-Up", "Barbell Row", "Straight Arm Pulldown", "T-Bar Row", "Face Pull"],
    shoulders: ["Overhead Press", "Lateral Raise", "Front Raise", "Reverse Fly", "Arnold Press", "Machine Shoulder Press", "Rear Delt Row", "Lu Raise"],
    triceps: ["Triceps Pushdown", "Skull Crusher", "Close-Grip Bench Press", "Overhead Triceps Extension", "Cable Kickback", "Diamond Push-Up", "Dips", "Triceps Rope Press"],
    biceps: ["Cable Curl", "Dumbbell Curl", "Hammer Curl", "Preacher Curl", "Incline Curl", "Concentration Curl", "Barbell Curl", "Spider Curl"],
    quads: ["Barbell Squat", "Leg Press", "Hack Squat", "Bulgarian Split Squat", "Walking Lunge", "Leg Extension", "Front Squat", "Step-Up"],
    hamstrings: ["Romanian Deadlift", "Lying Leg Curl", "Seated Leg Curl", "Good Morning", "Stiff-Leg Deadlift", "Glute-Ham Raise", "Kettlebell Swing", "Slider Curl"],
    glutes: ["Hip Thrust", "Glute Bridge", "Cable Kickback", "Bulgarian Split Squat", "Deadlift", "Step-Up", "Frog Pump", "Sumo Squat"],
    calves: ["Standing Calf Raise", "Seated Calf Raise", "Leg Press Calf Raise", "Donkey Calf Raise", "Smith Machine Calf Raise", "Jump Rope", "Tiptoe Walk", "Single-Leg Calf Raise"],
    core: ["Plank", "Cable Crunch", "Hanging Leg Raise", "Russian Twist", "Ab Wheel Rollout", "Bicycle Crunch", "Reverse Crunch", "Side Plank"],
};

const normalize = (value) => String(value || "").trim().toLowerCase();

export const getSplitMuscles = (title = "", focus = "") => {
    const text = normalize(`${title} ${focus}`);
    if (text.includes("push")) return ["chest", "shoulders", "triceps"];
    if (text.includes("pull")) return ["back", "biceps", "shoulders"];
    if (text.includes("leg")) return ["quads", "hamstrings", "glutes", "calves"];
    if (text.includes("upper")) return ["chest", "back", "shoulders", "biceps", "triceps"];
    if (text.includes("lower")) return ["quads", "hamstrings", "glutes", "calves"];
    if (text.includes("full body")) return ["chest", "back", "shoulders", "biceps", "triceps", "quads", "hamstrings", "glutes", "calves", "core"];
    if (text.includes("core") || text.includes("abs")) return ["core"];
    if (text.includes("cardio")) return [];
    if (text.includes("chest")) return ["chest"];
    if (text.includes("back")) return ["back"];
    if (text.includes("shoulder")) return ["shoulders"];
    if (text.includes("arm")) return ["biceps", "triceps"];
    if (text.includes("leg")) return ["quads", "hamstrings", "glutes", "calves"];
    return [];
};

export const exerciseMatchesSplit = (targetMuscle, title = "", focus = "") => {
    const groups = getSplitMuscles(title, focus);
    if (!groups.length) return true;
    const muscle = normalize(targetMuscle);
    return groups.some((group) => (MUSCLE_GROUPS[group] || [group]).some((alias) => muscle.includes(alias)));
};

export const exerciseSuggestions = (group) => EXERCISE_LIBRARY[normalize(group)] || [];
