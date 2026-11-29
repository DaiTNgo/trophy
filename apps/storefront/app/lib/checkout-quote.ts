import type { CheckoutDaysOption } from "./api";

/** The production time option whose start day is closest to the previous choice. */
export function nearestAvailableOption(options: CheckoutDaysOption[], previousDaysMin: number | null) {
  if (options.length === 0) return null;
  if (previousDaysMin === null) return options[0]!;
  return options.reduce((best, option) =>
    Math.abs(option.daysMin - previousDaysMin) < Math.abs(best.daysMin - previousDaysMin) ? option : best,
  );
}
