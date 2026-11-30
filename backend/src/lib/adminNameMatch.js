const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii']);
const PARTICLES = new Set(['de', 'la', 'del', 'los', 'las']);

const normalizeTokens = (value) => {
  const expanded = String(value || '').replace(/\bma\./gi, 'maria');
  const tokens = expanded
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ñ/g, 'n')
    .replace(/[^a-z0-9, ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  const joined = [];
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index] === 'de' && tokens[index + 1] === 'la') {
      joined.push('dela');
      index += 1;
    } else if (tokens[index] === 'de' && tokens[index + 1] === 'los') {
      joined.push('delos');
      index += 1;
    } else if (tokens[index] === 'de' && tokens[index + 1] === 'las') {
      joined.push('delas');
      index += 1;
    } else {
      joined.push(tokens[index]);
    }
  }
  while (joined.length && SUFFIXES.has(joined[joined.length - 1])) joined.pop();
  return joined;
};

const withinOneEdit = (left, right) => {
  if (left === right) return true;
  if (Math.min(left.length, right.length) < 5 || Math.abs(left.length - right.length) > 1) return false;
  let leftIndex = 0;
  let rightIndex = 0;
  let edits = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex += 1;
      rightIndex += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (left.length > right.length) leftIndex += 1;
    else if (right.length > left.length) rightIndex += 1;
    else {
      leftIndex += 1;
      rightIndex += 1;
    }
  }
  if (leftIndex < left.length || rightIndex < right.length) edits += 1;
  return edits <= 1;
};

const tokenMatches = (left, right) => left.some((a) => right.some((b) => withinOneEdit(a, b)));
const particleJoined = (tokens) => tokens.map((token, index) => {
  if (PARTICLES.has(token) && tokens[index + 1]) return `${token}${tokens[index + 1]}`;
  return token;
}).filter((token, index) => !(PARTICLES.has(token) && tokens[index + 1]));

const candidateParts = (idName) => {
  const commaIndex = String(idName).indexOf(',');
  if (commaIndex >= 0) {
    return {
      surname: normalizeTokens(idName.slice(0, commaIndex)),
      given: normalizeTokens(idName.slice(commaIndex + 1)),
    };
  }
  const tokens = normalizeTokens(idName);
  return { given: tokens.slice(0, 1), surname: tokens.slice(1) };
};

const suffixSequenceMatches = (expected, actual) => {
  if (!expected.length || !actual.length) return false;
  const length = Math.min(expected.length, actual.length);
  const expectedTail = expected.slice(-length);
  const actualTail = actual.slice(-length);
  return expectedTail.every((token, index) => withinOneEdit(token, actualTail[index]));
};

export function matchAdminName(idName, profileFullName) {
  if (typeof idName !== 'string' || !idName.trim() || typeof profileFullName !== 'string' || !profileFullName.trim()) {
    return 'unreadable';
  }
  const profileTokens = particleJoined(normalizeTokens(profileFullName));
  const candidate = candidateParts(idName);
  const candidateSurname = particleJoined(candidate.surname);
  const candidateGiven = particleJoined(candidate.given);
  if (!profileTokens.length || !candidateSurname.length || !candidateGiven.length) return 'unreadable';

  const profileGiven = profileTokens.slice(0, Math.max(1, profileTokens.length - candidateSurname.length));
  const profileSurname = profileTokens.slice(profileGiven.length);
  const surnameMatch = suffixSequenceMatches(profileSurname, candidateSurname);
  const givenMatch = tokenMatches(profileGiven, candidateGiven);
  if (surnameMatch && givenMatch) return 'match';
  if (surnameMatch || givenMatch) return 'partial';
  return 'mismatch';
}

export const adminNameMatchInternals = Object.freeze({ withinOneEdit, normalizeTokens });
