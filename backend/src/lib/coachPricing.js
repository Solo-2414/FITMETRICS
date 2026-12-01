const validateCoachRate = (amount) => {
  const rate = Number(amount);
  if (!Number.isFinite(rate) || rate < 0) {
    throw new Error('Coach pricing is unavailable. Ask an admin to configure this coach rate.');
  }
  return rate;
};

export const getCoachAddonAmount = (coach) => {
  if (!coach) return 0;
  return validateCoachRate(coach.addon_amount);
};

export const getWalkInCoachAddonAmount = (coach) => {
  if (!coach) return 0;
  return validateCoachRate(coach.walkin_addon_amount ?? coach.addon_amount);
};

export const totalWithCoachAddon = (baseAmount, coach) => {
  const base = Number(baseAmount);
  if (!Number.isFinite(base) || base < 0) {
    throw new Error('The membership price is invalid.');
  }
  return base + getCoachAddonAmount(coach);
};
