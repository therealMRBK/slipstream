// Timeline, software updates, statistics per period, efficiency.
import { q, one } from '../db.js';
import { place } from './util.js';

const KINDS = new Set(['drive', 'charge', 'park']);

export const timeline = async (c) => {
  const kinds = String(c.p.kinds || 'drive,charge,park').split(',').filter((k) => KINDS.has(k));
  const text = c.p.q ? `%${String(c.p.q).slice(0, 80).replace(/[\\%_]/g, '\\$&')}%` : null;
  const R = c.range;
  const rows = await q(`
    with acts as (
      select 'drive' as k, d.id, d.start_date as s, d.end_date as e, d.start_address_id as sa, d.start_geofence_id as sg, d.end_address_id as ea, d.end_geofence_id as eg,
             d.start_position_id as sp, d.end_position_id as ep, d.distance, d.start_${R}_range_km as r0, d.end_${R}_range_km as r1, d.outside_temp_avg as temp, d.duration_min as dur,
             d.end_km as odo
      from drives d where d.car_id = $1 and d.end_date is not null
      union all
      select 'charge', cp.id, cp.start_date, cp.end_date, cp.address_id, cp.geofence_id, cp.address_id, cp.geofence_id, cp.position_id, cp.position_id, null, cp.start_${R}_range_km,
             cp.end_${R}_range_km, cp.outside_temp_avg, cp.duration_min, null
      from charging_processes cp where cp.car_id = $1 and cp.end_date is not null and cp.charge_energy_added > 0),
    seq as (select *, lead(s) over (order by s) as ns, lead(sp) over (order by s) as nsp, lead(r0) over (order by s) as nr0 from acts),
    rows as (
      select s.k, s.id, s.s as start_date, s.e as end_date, s.dur, ${place('sa', 'sg')} as from_place, ${place('ea', 'eg')} as to_place, s.distance,
             (select battery_level from positions where id = s.sp) as soc_from, (select battery_level from positions where id = s.ep) as soc_to,
             case when s.k = 'drive' then (s.r0 - s.r1) * cars.efficiency else (select charge_energy_added from charging_processes where id = s.id) end as kwh,
             s.temp, s.odo
      from seq s join cars on cars.id = $1
        left join addresses sa on sa.id = s.sa left join geofences sg on sg.id = s.sg left join addresses ea on ea.id = s.ea left join geofences eg on eg.id = s.eg
      union all
      select 'park', s.id, s.e, s.ns, extract(epoch from s.ns - s.e) / 60, ${place('ea', 'eg')}, null, null,
             (select battery_level from positions where id = s.ep), (select battery_level from positions where id = s.nsp), null, s.temp, null
      from seq s left join addresses ea on ea.id = s.ea left join geofences eg on eg.id = s.eg where s.ns is not null and s.ns - s.e > interval '60 seconds')
    select * from rows where start_date between $2 and $3 and k = any($4::text[]) and ($5::text is null or from_place ilike $5 or to_place ilike $5)
    order by start_date desc limit $6 offset $7`, [c.car, c.from, c.to, kinds, text, c.limit, c.offset]);
  return { rows };
};

export const updates = async (c) => {
  const rows = await q(`select id, start_date, end_date, split_part(version, ' ', 1) as version, extract(epoch from end_date - start_date) as seconds,
        start_date - lag(start_date) over (order by start_date) as since_last from updates where car_id = $1 order by start_date desc`, [c.car]);
  const inWin = rows.filter((r) => r.start_date >= c.from.toISOString() && r.start_date <= c.to.toISOString());
  const gaps = rows.map((r) => r.since_last).filter(Boolean);
  void gaps;
  const med = await one(`select percentile_disc(0.5) within group (order by gap) as s from (select extract(epoch from start_date - lag(start_date) over (order by start_date)) as gap from updates where car_id = $1) d`, [c.car]);
  return { rows: rows.map((r) => ({ ...r, since_last_days: r.since_last ? sinceDays(r.since_last) : null })), inWindow: inWin.length, medianSeconds: med?.s ?? null };
};
function sinceDays(iv) { // pg interval object {days, hours, ...}
  if (typeof iv === 'string') return null;
  return (iv.years || 0) * 365 + (iv.months || 0) * 30 + (iv.days || 0) + (iv.hours || 0) / 24 + (iv.minutes || 0) / 1440;
}

const PERIODS = { day: 'day', week: 'week', month: 'month', year: 'year' };
export const statistics = async (c) => {
  const unit = PERIODS[c.p.period] || 'month';
  const R = c.range;
  const bucket = `date_trunc('${unit}', timezone($4, timezone('UTC', %c)))`;
  const [dr, ch] = await Promise.all([
    q(`select ${bucket.replace('%c', 'd.start_date')} as period, count(*) as drives, sum(d.duration_min) as minutes, max(d.end_km) - min(d.start_km) as km, sum(d.distance) as km_logged,
              avg(d.outside_temp_avg) as temp, sum(d.distance) filter (where d.duration_min > 1 and d.distance > 1) / nullif(sum(d.start_${R}_range_km - d.end_${R}_range_km) filter (where d.duration_min > 1 and d.distance > 1), 0) as km_per_range_km,
              sum((d.start_${R}_range_km - d.end_${R}_range_km) * cars.efficiency * 1000) / nullif(sum(d.distance), 0) as wh_km
       from drives d join cars on cars.id = d.car_id where d.car_id = $1 and d.start_date between $2 and $3 group by 1 order by 1`, [c.car, c.from, c.to, c.tz]),
    q(`select ${bucket.replace('%c', 'start_date')} as period, count(*) as charges, sum(greatest(charge_energy_added, charge_energy_used)) as kwh_used, sum(charge_energy_added) as kwh_added, sum(cost) as cost
       from charging_processes where car_id = $1 and start_date between $2 and $3 and (charge_energy_added is null or charge_energy_added > 0) group by 1 order by 1`, [c.car, c.from, c.to, c.tz]),
  ]);
  const map = new Map();
  for (const r of dr) map.set(String(r.period), { ...r });
  for (const r of ch) map.set(String(r.period), { ...(map.get(String(r.period)) || { period: r.period }), ...r });
  return { unit, rows: [...map.values()].sort((a, b) => new Date(b.period) - new Date(a.period)) };
};

export const efficiency = async (c) => {
  const R = c.range;
  const minKm = Number.isFinite(Number(c.p.minKm)) ? Number(c.p.minKm) : 0;
  const [net, byTemp, bySpeed, derived, car, gross] = await Promise.all([
    one(`select sum((start_${R}_range_km - end_${R}_range_km) * cars.efficiency) as kwh, sum(distance) as km, sum((start_${R}_range_km - end_${R}_range_km) * cars.efficiency) * 1000 / nullif(sum(distance), 0) as wh_km,
                sum(distance) filter (where distance is not null) as km_logged
         from drives join cars on cars.id = car_id where distance is not null and start_${R}_range_km - end_${R}_range_km >= 0.1 and start_date between $2 and $3 and car_id = $1`, [c.car, c.from, c.to]),
    q(`select round(outside_temp_avg / 5.0) * 5 as temp_c, sum(distance) as km, sum(duration_min) as minutes,
              sum(start_${R}_range_km - end_${R}_range_km) * cars.efficiency * 1000 / nullif(sum(distance), 0) as wh_km, count(*) as n
       from drives join cars on cars.id = car_id where distance is not null and car_id = $1 and distance >= $4 and start_date between $2 and $3
         and start_${R}_range_km - end_${R}_range_km > 0.1 and outside_temp_avg is not null group by 1, cars.efficiency order by 1 desc`, [c.car, c.from, c.to, minKm]),
    q(`select (floor((distance / nullif(duration_min, 0) * 60) / 10) * 10)::int as kmh, sum(distance) as km, count(*) as n,
              sum(start_${R}_range_km - end_${R}_range_km) * cars.efficiency * 1000 / nullif(sum(distance), 0) as wh_km
       from drives join cars on cars.id = car_id where distance >= 1 and duration_min > 0 and car_id = $1 and start_date between $2 and $3 and start_${R}_range_km - end_${R}_range_km > 0.1
       group by 1, cars.efficiency order by 1`, [c.car, c.from, c.to]),
    q(`select kind, eff, n from (
         select 'rated' as kind, round((charge_energy_added / nullif(end_rated_range_km - start_rated_range_km, 0))::numeric, 3) as eff, count(*) as n from charging_processes
           where car_id = $1 and duration_min > 10 and end_battery_level <= 95 and start_rated_range_km is not null and end_rated_range_km is not null and charge_energy_added > 0 group by 2 order by 3 desc limit 3) a
       union all select kind, eff, n from (
         select 'ideal' as kind, round((charge_energy_added / nullif(end_ideal_range_km - start_ideal_range_km, 0))::numeric, 3) as eff, count(*) as n from charging_processes
           where car_id = $1 and duration_min > 10 and end_battery_level <= 95 and start_ideal_range_km is not null and end_ideal_range_km is not null and charge_energy_added > 0 group by 2 order by 3 desc limit 3) b`, [c.car]),
    one(`select efficiency from cars where id = $1`, [c.car]),
    grossConsumption(c),
  ]);
  return { net, byTemp, bySpeed, derived, carEfficiency: car?.efficiency ?? null, gross };
};

/** gross consumption = range lost between every pair of consecutive events (drives, charges), including parked losses */
async function grossConsumption(c) {
  const R = c.range;
  return one(`
    with ev as (
      select 'drive_start' as event, start_date as date, start_${R}_range_km as range, start_km as odo, distance is null as inc from drives where car_id = $1 and start_date between $2 and $3
      union all select 'drive_end', coalesce(end_date, start_date + interval '1 second'), end_${R}_range_km, end_km, distance is null from drives where car_id = $1 and start_date between $2 and $3
      union all select 'cp_start', cp.start_date, cp.start_${R}_range_km, p.odometer, cp.end_date is null from charging_processes cp join positions p on p.id = cp.position_id where cp.car_id = $1 and cp.start_date between $2 and $3
      union all select 'cp_end', coalesce(cp.end_date, cp.start_date + interval '1 second'), cp.end_${R}_range_km, p.odometer, cp.end_date is null from charging_processes cp join positions p on p.id = cp.position_id where cp.car_id = $1 and cp.start_date between $2 and $3),
    f as (select case when inc then 0 else lead(odo) over w - odo end as dist,
                 case when inc then 0 else case when event != 'drive_start' then greatest(range - lead(range) over w, 0) else range - lead(range) over w end end as loss
          from ev window w as (order by date))
    select sum(loss) * cars.efficiency as kwh, sum(dist) as km, sum(loss) * cars.efficiency * 1000 / nullif(sum(dist), 0) as wh_km from f, cars where cars.id = $1 group by cars.efficiency`, [c.car, c.from, c.to]);
}
