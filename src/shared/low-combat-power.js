export const LOW_COMBAT_POWER_THRESHOLD_MIN = -999999;
export const LOW_COMBAT_POWER_THRESHOLD_MAX = 999999;
export const LOW_COMBAT_POWER_THRESHOLD_DEFAULT = 0;
export const LOW_COMBAT_POWER_HIDDEN_CLASS =
  "s1p-hidden-by-low-combat-power";

export const normalizeLowCombatPowerThreshold = (
  value,
  fallback = LOW_COMBAT_POWER_THRESHOLD_DEFAULT
) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  const rounded = Math.round(parsed);
  return Math.min(
    LOW_COMBAT_POWER_THRESHOLD_MAX,
    Math.max(LOW_COMBAT_POWER_THRESHOLD_MIN, rounded)
  );
};
