// Shared helpers for the query modules. All queries take positional parameters ($1 = car id, $2 = from, $3 = to);
// the only text that is ever spliced into SQL are the two whitelisted range column names below.
export const RANGES = { rated: 'rated', ideal: 'ideal' };

/** "Home", "Main Street 1, Berlin" - same label logic as the TeslaMate dashboards */
export const place = (a, g) =>
  `COALESCE(${g}.name, CONCAT_WS(', ', COALESCE(${a}.name, nullif(CONCAT_WS(' ', ${a}.road, ${a}.house_number), '')), ${a}.city))`;

/** bucket width in seconds so a series ends up with about n points */
export function bucketSec(ctx, n = 400) {
  const span = Math.max(60, (ctx.to - ctx.from) / 1000);
  return Math.max(30, Math.ceil(span / n / 30) * 30);
}

/** battery level samples from positions + charges, the source of the SOC curve */
export const SOC_UNION = `
  select battery_level, usable_battery_level, date, rated_battery_range_km, ideal_battery_range_km, outside_temp
  from positions where car_id = $1 and date between $2 and $3 and ideal_battery_range_km is not null
  union all
  select c.battery_level, coalesce(c.usable_battery_level, c.battery_level), c.date, c.rated_battery_range_km, c.ideal_battery_range_km, c.outside_temp
  from charges c join charging_processes p on p.id = c.charging_process_id
  where p.car_id = $1 and c.date between $2 and $3`;

export const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
