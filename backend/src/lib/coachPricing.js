export const getCoachAddonAmount = (coach) => {
  if (!coach) return 0;

  const amount = Number(coach.addon_amount);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Coach pricing is unavailable. Ask an admin to configure this coach rate.');
  }
  return amount;
};

export const totalWithCoachAddon = (baseAmount, coach) => {
  const base = Number(baseAmount);
  if (!Number.isFinite(base) || base < 0) {
    throw new Error('The membership price is invalid.');
  }
  return base + getCoachAddonAmount(coach);
};
