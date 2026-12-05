// Charging: list, detail, statistics (Charges, Charge Details, Charging Stats, Charge Level dashboards).
import { q, one } from '../db.js';
import { place, num } from './util.js';

const SORTS = {
  date: 'cp.start_date', energy: 'cp.charge_energy_added', cost: 'cp.cost', duration: 'cp.duration_min',
  soc: 'cp.end_battery_level', power: 'max_power', temp: 'cp.outside_temp_avg',
};

// AC if the car reported phases for most samples, DC otherwise (same rule as the TeslaMate dashboards)
const KIND = `case when nullif((select mode() within group (order by charger_phases) from charges where charging_process_id = cp.id), 0) is null then 'DC' else 'AC' end`;

export const charges = async (c) => {
  const sort = SORTS[c.p.sort] || SORTS.date;
  const dir = c.p.dir === 'asc' ? 'asc' : 'desc';
  const text = c.p.q ? `%${String(c.p.q).slice(0, 80).replace(/[\\%_]/g, '\\$&')}%` : null;
  const minMin = num(c.p.minDuration, 0);
  const type = c.p.type === 'AC' || c.p.type === 'DC' ? c.p.type : null;
  const base = `from charging_processes cp
      left join addresses a on a.id = cp.address_id left join geofences g on g.id = cp.geofence_id
      left join lateral (select ${KIND} as kind, max(charger_power) as max_power from charges where charging_process_id = cp.id) k on true`;
  const where = `cp.car_id = $1 and cp.start_date between $2 and $3 and cp.end_date is not null and cp.duration_min >= $4
      and ($5::text is null or ${place('a', 'g')} ilike $5) and ($6::text is null or k.kind = $6)`;
  const [rows, sums] = await Promise.all([
    q(`select cp.id, cp.start_date, cp.end_date, cp.duration_min, cp.charge_energy_added, cp.charge_energy_used, cp.cost, cp.start_battery_level, cp.end_battery_level,
              cp.start_${c.range}_range_km as start_range, cp.end_${c.range}_range_km as end_range, cp.outside_temp_avg, g.name as geofence, k.kind, k.max_power,
              ${place('a', 'g')} as place, case when cp.charge_energy_added > 0 then cp.cost / cp.charge_energy_added end as cost_per_kwh
       ${base} where ${where} order by ${sort} ${dir} nulls last, cp.id desc limit $7 offset $8`, [c.car, c.from, c.to, minMin, text, type, c.limit, c.offset]),
    one(`select count(*) as n, coalesce(sum(cp.charge_energy_added), 0) as kwh_added, coalesce(sum(greatest(cp.charge_energy_added, cp.charge_energy_used)), 0) as kwh_used,
                coalesce(sum(cp.cost), 0) as cost, coalesce(sum(cp.duration_min), 0) as minutes
         ${base} where ${where}`, [c.car, c.from, c.to, minMin, text, type]),
  ]);
  return { rows, sums };
};

export const incompleteCharges = (c) =>
  q(`select cp.id, cp.start_date, cp.end_date, cp.start_battery_level, cp.charge_energy_added, ${place('a', 'g')} as place
     from charging_processes cp left join addresses a on a.id = cp.address_id left join geofences g on g.id = cp.geofence_id
     where cp.car_id = $1 and (cp.end_date is null or cp.charge_energy_added is null) order by cp.start_date desc limit 50`, [c.car]).then((rows) => ({ rows }));

export const charge = async (c) => {
  const head = await one(`select cp.*, ${place('a', 'g')} as place, g.name as geofence, p.latitude as lat, p.longitude as lon, p.odometer, ${KIND} as kind
      from charging_processes cp left join addresses a on a.id = cp.address_id left join geofences g on g.id = cp.geofence_id
      left join positions p on p.id = cp.position_id where cp.id = $1 and cp.car_id = $2`, [c.id, c.car]);
  if (!head) return null;
  const span = Math.max(60, (new Date(head.end_date ?? Date.now()) - new Date(head.start_date)) / 1000);
  const b = Math.max(10, Math.ceil(span / 500 / 10) * 10);
  const [series, agg] = await Promise.all([
    q(`select floor(extract(epoch from date) / ${b}) * ${b} * 1000 as t, round(avg(battery_level)) as soc, avg(charger_power) as power, avg(charger_voltage) as voltage,
              avg(charger_actual_current) as current, max(charger_phases) as phases, max(charge_energy_added) as energy, avg(${c.range}_battery_range_km) as range,
              avg(outside_temp) as outside_temp, bool_or(battery_heater_on or battery_heater) as heater
       from charges where charging_process_id = $1 group by 1 order by 1`, [c.id]),
    one(`select avg(charger_power) filter (where charger_power > 0) as avg_power, max(charger_power) as max_power, avg(outside_temp) as avg_temp, max(charger_voltage) as max_voltage,
                max(charger_actual_current) as max_current, bool_or(fast_charger_present) as dc, max(fast_charger_brand) as brand, max(fast_charger_type) as connector, max(conn_charge_cable) as cable
         from charges where charging_process_id = $1`, [c.id]),
  ]);
  return { head, series, agg };
};

/** the "Charging Stats" dashboard */
export const chargingStats = async (c) => {
  const minMin = num(c.p.minDuration, 0);
  const R = c.range;
  const [tot, kinds, heat, delta, top, curve, perCurve, soc] = await Promise.all([
    one(`select count(*) as n, coalesce(sum(charge_energy_added), 0) as kwh_added, coalesce(sum(greatest(charge_energy_added, charge_energy_used)), 0) as kwh_used,
                coalesce(sum(cost), 0) as cost, count(cost) as n_cost,
                coalesce(sum(cost) filter (where cost is not null), 0) / nullif(sum(charge_energy_added) filter (where cost is not null), 0) as per_kwh,
                coalesce(sum(duration_min), 0) as minutes
         from charging_processes where car_id = $1 and end_date between $2 and $3 and duration_min >= $4 and charge_energy_added > 0.01`, [c.car, c.from, c.to, minMin]),
    q(`select kind, count(*) as n, sum(kwh) as kwh, sum(minutes) as minutes, sum(cost) as cost, sum(cost) / nullif(sum(kwh) filter (where cost is not null), 0) as per_kwh from (
         select ${KIND} as kind, greatest(cp.charge_energy_added, cp.charge_energy_used) as kwh, cp.duration_min as minutes, cp.cost, cp.charge_energy_added
         from charging_processes cp where cp.car_id = $1 and cp.end_date between $2 and $3 and cp.duration_min >= $4 and cp.charge_energy_added > 0.01) x group by 1`, [c.car, c.from, c.to, minMin]),
    q(`select extract(isodow from timezone($5, timezone('UTC', start_date)))::int as dow, extract(hour from timezone($5, timezone('UTC', start_date)))::int as hour,
              count(*) as n, sum(charge_energy_added) as kwh
       from charging_processes where car_id = $1 and start_date between $2 and $3 and duration_min >= $4 and charge_energy_added > 0.01 group by 1, 2`, [c.car, c.from, c.to, minMin, c.tz]),
    q(`select extract(epoch from end_date) * 1000 as t, start_battery_level as start_soc, end_battery_level as end_soc, charge_energy_added as kwh
       from charging_processes where car_id = $1 and end_date between $2 and $3 and duration_min >= $4 order by end_date`, [c.car, c.from, c.to, minMin]),
    q(`select ${place('a', 'g')} as place, count(*) as n, sum(cp.charge_energy_added) as kwh, sum(cp.cost) as cost
       from charging_processes cp left join addresses a on a.id = cp.address_id left join geofences g on g.id = cp.geofence_id
       where cp.car_id = $1 and cp.end_date between $2 and $3 and cp.duration_min >= $4 group by 1 order by 3 desc nulls last limit 12`, [c.car, c.from, c.to, minMin]),
    // DC charging curve: median power at each state of charge over all fast-charging samples
    q(`select c.battery_level as soc, percentile_cont(0.5) within group (order by charger_power) as power, percentile_cont(0.9) within group (order by charger_power) as p90, count(*) as n
       from charges c join charging_processes p on p.id = c.charging_process_id
       where p.car_id = $1 and c.date between $2 and $3 and charger_power > 0 and c.fast_charger_present group by 1 order by 1`, [c.car, c.from, c.to]),
    q(`select c.charging_process_id as id, c.battery_level as soc, round(avg(c.charger_power)) as power
       from charges c join charging_processes p on p.id = c.charging_process_id
       where p.car_id = $1 and c.date between $2 and $3 and charger_power > 0 and c.fast_charger_present group by 1, 2 order by 1, 2 limit 30000`, [c.car, c.from, c.to]),
    // how often charging ended / started at each 5 % step, counting only the first/last session of a streak
    q(`with data as (
         select id, end_battery_level, start_battery_level, end_date, 'c' as a from charging_processes where car_id = $1 and end_date between $2 and $3 and duration_min >= $4
         union all select d.id, p.battery_level, p.battery_level, d.end_date, 'd' from drives d join positions p on p.id = d.end_position_id where d.car_id = $1 and d.end_date between $2 and $3),
       f as (select *, lead(a) over (order by end_date) as nx, lag(a) over (order by end_date) as pv from data)
       select (round(end_battery_level / 5.0) * 5)::int as soc, count(*) filter (where nx is distinct from 'c') as ends,
              0 as starts from f where a = 'c' group by 1
       union all select (round(start_battery_level / 5.0) * 5)::int, 0, count(*) filter (where pv is distinct from 'c') from f where a = 'c' group by 1 order by 1`, [c.car, c.from, c.to, minMin]),
  ]);
  void R;
  return { total: tot, kinds, heat, delta, top, curve, perCurve, socEnds: soc };
};

/** time spent at each state of charge, plus the daily min/avg/max ("Charge Level" dashboard) */
export const chargeLevel = async (c) => {
  const [daily, dist] = await Promise.all([
    q(`select date_trunc('day', timezone($4, timezone('UTC', date)))::date as day, min(battery_level) as lo, round(avg(battery_level), 1) as avg, max(battery_level) as hi from (
         select battery_level, date from positions where car_id = $1 and date between $2 and $3 and ideal_battery_range_km is not null
         union all select c.battery_level, c.date from charges c join charging_processes p on p.id = c.charging_process_id where p.car_id = $1 and c.date between $2 and $3) d
       group by 1 order by 1`, [c.car, c.from, c.to, c.tz]),
    q(`select (floor(battery_level / 5.0) * 5)::int as soc, sum(s) as seconds from (
         select battery_level, least(extract(epoch from lead(date) over (order by date) - date), 3600) as s
         from positions where car_id = $1 and date between $2 and $3 and ideal_battery_range_km is not null) x where s is not null group by 1 order by 1`, [c.car, c.from, c.to]),
  ]);
  return { daily, distribution: dist };
};
