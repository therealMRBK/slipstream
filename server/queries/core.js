// Overview, SOC curve, state timeline, mileage and the static "meta" call that tells the UI what it is looking at.
import { q, one } from '../db.js';
import { bucketSec, place, SOC_UNION } from './util.js';

export const meta = async () => {
  const [settings, cars, migr, counts, span] = await Promise.all([
    one(`select unit_of_length, unit_of_temperature, unit_of_pressure, preferred_range, language from settings limit 1`),
    q(`select c.id, c.name, c.model, c.trim_badging, c.marketing_name, c.efficiency, c.exterior_color, c.wheel_type, coalesce(cs.lfp_battery, false) as lfp
       from cars c left join car_settings cs on cs.id = c.settings_id order by c.display_priority, c.id`),
    one(`select max(version) as v from schema_migrations`),
    one(`select (select count(*) from drives) as drives, (select count(*) from charging_processes) as charges, (select count(*) from positions) as positions,
                (select count(*) from addresses) as addresses`),
    one(`select least((select min(start_date) from drives), (select min(start_date) from charging_processes)) as first,
                greatest((select max(start_date) from drives), (select max(start_date) from charging_processes)) as last`),
  ]);
  return { settings, cars, schema: String(migr?.v ?? ''), counts, span };
};

export const overview = async (c) => {
  const [pos, last, chg, openDrive, openCharge, state, fw, totals, period, where] = await Promise.all([
    // newest sample that carries a range (streaming-only rows do not)
    one(`select date, battery_level, usable_battery_level, rated_battery_range_km, ideal_battery_range_km, est_battery_range_km, odometer,
                outside_temp, inside_temp, is_climate_on, driver_temp_setting, tpms_pressure_fl, tpms_pressure_fr, tpms_pressure_rl, tpms_pressure_rr
         from positions where car_id = $1 and ideal_battery_range_km is not null order by date desc limit 1`, [c.car]),
    one(`select date, latitude, longitude, speed, power, elevation from positions where car_id = $1 and ideal_battery_range_km is not null order by date desc limit 1`, [c.car]),
    one(`select c.date, c.battery_level, c.usable_battery_level, c.rated_battery_range_km, c.ideal_battery_range_km, c.charger_power, c.charger_voltage, c.charger_actual_current,
                c.charger_phases, c.charge_energy_added, c.fast_charger_present, c.outside_temp, c.charging_process_id
         from charges c join charging_processes p on p.id = c.charging_process_id where p.car_id = $1 order by c.date desc limit 1`, [c.car]),
    // "open" rows only count while samples keep arriving; TeslaMate outages leave stale open rows behind
    one(`select id, start_date from drives d where car_id = $1 and end_date is null
         and exists (select 1 from positions where drive_id = d.id and date > (now() at time zone 'utc') - interval '15 minutes') order by start_date desc limit 1`, [c.car]),
    one(`select id, start_date, start_battery_level, charge_energy_added from charging_processes cp where car_id = $1 and end_date is null
         and exists (select 1 from charges where charging_process_id = cp.id and date > (now() at time zone 'utc') - interval '15 minutes') order by start_date desc limit 1`, [c.car]),
    one(`select state, start_date from states where car_id = $1 order by start_date desc limit 1`, [c.car]),
    one(`select split_part(version, ' ', 1) as version, start_date from updates where car_id = $1 order by start_date desc limit 1`, [c.car]),
    one(`select (select count(*) from drives where car_id = $1) as drives, (select coalesce(sum(distance), 0) from drives where car_id = $1) as logged_km,
                (select max(end_km) from drives where car_id = $1) as odometer_drives,
                (select count(*) from charging_processes where car_id = $1 and charge_energy_added > 0.01) as charges,
                (select coalesce(sum(charge_energy_added), 0) from charging_processes where car_id = $1) as kwh_added,
                (select efficiency from cars where id = $1) as efficiency`, [c.car]),
    one(`select count(*) as drives, coalesce(sum(distance), 0) as km, coalesce(sum(duration_min), 0) as minutes,
                coalesce(sum((start_${c.range}_range_km - end_${c.range}_range_km) * cars.efficiency) filter (where distance is not null), 0) as kwh_net,
                coalesce(sum(distance) filter (where start_${c.range}_range_km - end_${c.range}_range_km >= 0.1), 0) as km_valid,
                coalesce(sum((start_${c.range}_range_km - end_${c.range}_range_km) * cars.efficiency) filter (where start_${c.range}_range_km - end_${c.range}_range_km >= 0.1), 0) as kwh_valid,
                (select coalesce(sum(charge_energy_added), 0) from charging_processes where car_id = $1 and start_date between $2 and $3) as kwh_charged,
                (select coalesce(sum(cost), 0) from charging_processes where car_id = $1 and start_date between $2 and $3) as cost,
                (select count(*) from charging_processes where car_id = $1 and start_date between $2 and $3 and charge_energy_added > 0.01) as charges
         from drives join cars on cars.id = drives.car_id where car_id = $1 and start_date between $2 and $3`, [c.car, c.from, c.to]),
    // where the car is parked: the end of the newest drive or the newest charge, whichever is later
    one(`select label, lat, lon, at from (
           select ${place('a', 'g')} as label, ep.latitude as lat, ep.longitude as lon, d.end_date as at
           from drives d join addresses a on a.id = d.end_address_id join positions ep on ep.id = d.end_position_id left join geofences g on g.id = d.end_geofence_id
           where d.car_id = $1 and d.end_date is not null order by d.end_date desc limit 1) x
         union all select label, lat, lon, at from (
           select ${place('a', 'g')} as label, p.latitude as lat, p.longitude as lon, cp.start_date as at
           from charging_processes cp join addresses a on a.id = cp.address_id join positions p on p.id = cp.position_id left join geofences g on g.id = cp.geofence_id
           where cp.car_id = $1 order by cp.start_date desc limit 1) y
         order by at desc limit 1`, [c.car]),
  ]);
  let mode = state?.state ?? 'unknown';
  let since = state?.start_date ?? null;
  if (openDrive) { mode = 'driving'; since = openDrive.start_date; } else if (openCharge) { mode = 'charging'; since = openCharge.start_date; }
  return { pos, last, charge: openCharge ? chg : null, openCharge, openDrive, mode, since, firmware: fw, totals, period, where };
};

/** battery level over time, bucketed so the response stays small */
export const soc = async (c) => {
  const b = bucketSec(c, 480);
  const rows = await q(`select floor(extract(epoch from date) / ${b}) * ${b} * 1000 as t, round(avg(battery_level)::numeric, 1) as soc, min(battery_level) as lo, max(battery_level) as hi
                        from (${SOC_UNION}) d group by 1 order by 1`, [c.car, c.from, c.to]);
  return { bucket: b, rows };
};

/** drive / charge / state segments for the timeline strip; later kinds are painted on top by the client */
export const states = async (c) => {
  // open rows left behind by a TeslaMate outage must not run to "now": they end at their last sample instead
  const END_D = `coalesce(d.end_date, (select max(date) from positions where drive_id = d.id), d.start_date)`;
  const END_C = `coalesce(cp.end_date, (select max(date) from charges where charging_process_id = cp.id), cp.start_date)`;
  const rows = await q(`
    with latest as (select id from states where car_id = $1 order by start_date desc limit 1)
    select 'state' as kind, s.state::text as v, greatest(s.start_date, $2) as s, least(coalesce(s.end_date, case when s.id = (select id from latest) then now() at time zone 'utc' else s.start_date end), $3) as e
      from states s where s.car_id = $1 and s.start_date <= $3 and coalesce(s.end_date, case when s.id = (select id from latest) then now() at time zone 'utc' else s.start_date end) >= $2
    union all select 'update', 'update', greatest(start_date, $2), least(coalesce(end_date, start_date), $3)
      from updates where car_id = $1 and start_date <= $3 and coalesce(end_date, start_date) >= $2
    union all select 'charging', 'charging', greatest(cp.start_date, $2), least(${END_C}, $3)
      from charging_processes cp where cp.car_id = $1 and cp.start_date <= $3 and ${END_C} >= $2
    union all select 'driving', 'driving', greatest(d.start_date, $2), least(${END_D}, $3)
      from drives d where d.car_id = $1 and d.start_date <= $3 and ${END_D} >= $2
    order by s`, [c.car, c.from, c.to]);
  const tot = await one(`select 1 - coalesce(sum(duration_min), 0) / nullif(extract(epoch from (max(end_date) - min(start_date))) / 60, 0) as parked from drives where car_id = $1`, [c.car]);
  const cur = await one(`select state, start_date from states where car_id = $1 order by start_date desc limit 1`, [c.car]);
  const per = await q(`select v, sum(extract(epoch from e - s)) as seconds from (
      select s.state::text as v, greatest(s.start_date, $2) as s, least(coalesce(s.end_date, now() at time zone 'utc'), $3) as e from states s
      where s.car_id = $1 and s.start_date <= $3 and (s.end_date is not null or s.id = (select id from states where car_id = $1 order by start_date desc limit 1)) and coalesce(s.end_date, now() at time zone 'utc') >= $2
    ) x group by 1`, [c.car, c.from, c.to]);
  return { rows, parkedShare: tot?.parked ?? null, current: cur, perState: per };
};

export const mileage = async (c) => {
  const rows = await q(`select extract(epoch from end_date) * 1000 as t, end_km as km from drives where car_id = $1 and end_date is not null and end_km is not null order by end_date`, [c.car]);
  return { rows };
};
