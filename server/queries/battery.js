// Battery health, projected range, vampire drain.
import { q, one } from '../db.js';
import { bucketSec, SOC_UNION } from './util.js';

/** port of the "Battery Health" dashboard's aux query, without the unit conversion (the UI converts) */
export const batteryHealth = async (c) => {
  const R = c.range;
  const aux = await one(`
    with eff as (
      select coalesce(derived, car_eff) as efficiency from (
        select round((charge_energy_added / nullif(end_rated_range_km - start_rated_range_km, 0))::numeric, 3) * 100 as derived, count(*) as n, cars.efficiency * 100 as car_eff
        from cars left join charging_processes on cars.id = charging_processes.car_id and duration_min > 10 and end_battery_level <= 95
             and start_rated_range_km is not null and end_rated_range_km is not null and charge_energy_added > 0
        where cars.id = $1 group by 1, 3 order by 2 desc limit 1) e),
    cur as (
      select avg(cap) as cap from (
        select c.rated_battery_range_km * eff.efficiency / c.usable_battery_level as cap
        from charging_processes cp join charges c on c.charging_process_id = cp.id, eff
        where cp.car_id = $1 and cp.end_date is not null and cp.charge_energy_added >= eff.efficiency and c.usable_battery_level > 0
        order by cp.end_date desc, c.date desc limit 100) l),
    maxc as (
      select max(c.rated_battery_range_km * eff.efficiency / c.usable_battery_level) as cap
      from charging_processes cp
        join (select charging_process_id, max(date) as date from charges where usable_battery_level > 0 group by 1) g on g.charging_process_id = cp.id
        join charges c on c.charging_process_id = cp.id and c.date = g.date, eff
      where cp.car_id = $1 and cp.end_date is not null and cp.charge_energy_added >= eff.efficiency),
    currange as (
      select range * 100.0 / usable as range from (
        (select date, ${R}_battery_range_km as range, usable_battery_level as usable from positions where car_id = $1 and ideal_battery_range_km is not null and usable_battery_level > 0 order by date desc limit 1)
        union all
        (select date, ${R}_battery_range_km, usable_battery_level from charges c join charging_processes p on p.id = c.charging_process_id where p.car_id = $1 and usable_battery_level > 0 order by date desc limit 1)) d
      order by date desc limit 1),
    maxrange as (
      select case when sum(usable_battery_level) = 0 then sum(${R}_battery_range_km) * 100 else sum(${R}_battery_range_km) / sum(usable_battery_level) * 100 end as range
      from (select usable_battery_level, date, ${R}_battery_range_km from charges c join charging_processes p on p.id = c.charging_process_id where p.car_id = $1 and usable_battery_level is not null) d
      group by floor(extract(epoch from date) / 86400) order by 1 desc limit 1)
    select (select efficiency from eff) as efficiency, (select cap from cur) as capacity_now, (select cap from maxc) as capacity_new,
           (select range from currange) as range_now, (select range from maxrange) as range_max`, [c.car]);
  const [stored, cycles, ac, mil] = await Promise.all([
    one(`select (select coalesce(usable_battery_level, battery_level) from (
            (select usable_battery_level, battery_level, date from positions where car_id = $1 and ideal_battery_range_km is not null and usable_battery_level is not null order by date desc limit 1)
            union all (select c.usable_battery_level, c.battery_level, c.date from charges c join charging_processes p on p.id = c.charging_process_id where p.car_id = $1 and c.usable_battery_level is not null order by c.date desc limit 1)) x
          order by date desc limit 1) as usable_soc`, [c.car]),
    one(`select count(*) as n, coalesce(sum(charge_energy_added), 0) as kwh_added, coalesce(sum(greatest(charge_energy_added, charge_energy_used)), 0) as kwh_used from charging_processes where car_id = $1 and charge_energy_added > 0.01`, [c.car]),
    q(`select kind, sum(kwh) as kwh, sum(minutes) as minutes from (
         select case when nullif((select mode() within group (order by charger_phases) from charges where charging_process_id = cp.id), 0) is null then 'DC' else 'AC' end as kind,
                greatest(charge_energy_added, charge_energy_used) as kwh, duration_min as minutes
         from charging_processes cp where car_id = $1 and charge_energy_added > 0.01) x group by 1`, [c.car]),
    // capacity as a function of mileage, one point per charge
    q(`select to_char(cp.end_date, 'YYYY-MM-DD') as day, avg(p.odometer) as km, avg(c.rated_battery_range_km * $2 / c.usable_battery_level) as kwh
       from charging_processes cp
         join (select charging_process_id, max(date) as date from charges where usable_battery_level > 0 group by 1) lc on lc.charging_process_id = cp.id
         join charges c on c.charging_process_id = cp.id and c.date = lc.date join positions p on p.id = cp.position_id
       where cp.car_id = $1 and cp.end_date is not null group by 1 order by 1`, [c.car, aux?.efficiency ?? 0]),
  ]);
  return { aux, usableSoc: stored?.usable_soc ?? null, cycles, acdc: ac, byMileage: mil };
};

export const projectedRange = async (c) => {
  const b = bucketSec(c, 300);
  const R = c.range;
  const rows = await q(`select floor(extract(epoch from date) / ${b}) * ${b} * 1000 as t,
        sum(${R}_battery_range_km) / nullif(sum(coalesce(usable_battery_level, battery_level)), 0) * 100 as range_usable,
        max(${R}_battery_range_km) / nullif(max(battery_level), 0) * 100 as range_level,
        avg(battery_level) as soc, avg(outside_temp) as temp
      from (${SOC_UNION}) d group by 1 having sum(${R}_battery_range_km) is not null order by 1`, [c.car, c.from, c.to]);
  const odo = await q(`select floor(extract(epoch from date) / ${b}) * ${b} * 1000 as t, avg(odometer) as km from positions
      where car_id = $1 and date between $2 and $3 and ideal_battery_range_km is not null group by 1 order by 1`, [c.car, c.from, c.to]);
  return { bucket: b, rows, odo };
};

/** range lost while parked, per idle period (default: longer than 6 h) */
export const vampire = async (c) => {
  const R = c.range;
  const minH = Number.isFinite(Number(c.p.minHours)) ? Math.min(Math.max(Number(c.p.minHours), 0), 240) : 6;
  const rows = await q(`
    with merge as (
      select cp.start_date, cp.end_date, cp.start_${R}_range_km as start_range, cp.end_${R}_range_km as end_range, cp.start_battery_level as sb, cp.end_battery_level as eb,
             p.usable_battery_level as sub, null::smallint as eub, p.odometer as skm, p.odometer as ekm
      from charging_processes cp join positions p on p.id = cp.position_id where cp.car_id = $1 and cp.start_date between $2 and $3
      union
      select d.start_date, d.end_date, d.start_${R}_range_km, d.end_${R}_range_km, sp.battery_level, ep.battery_level, sp.usable_battery_level, ep.usable_battery_level, d.start_km, d.end_km
      from drives d join positions sp on sp.id = d.start_position_id join positions ep on ep.id = d.end_position_id where d.car_id = $1 and d.start_date between $2 and $3),
    v as (
      select lag(t.end_date) over w as s, t.start_date as e, lag(t.end_range) over w as r0, t.start_range as r1, lag(t.ekm) over w as k0, t.skm as k1,
             extract(epoch from t.start_date - lag(t.end_date) over w) as dur, lag(t.eb) over w as b0, t.sb as b1,
             t.sb > coalesce(t.sub, t.sb) as reduced
      from merge t window w as (order by t.start_date))
    select v.s as start_date, v.e as end_date, v.dur as seconds, v.b0 as soc_start, v.b1 as soc_end, v.b1 - v.b0 as soc_diff, v.reduced,
           case when v.reduced then null else v.r0 - v.r1 end as range_lost_km,
           case when v.reduced then null else (v.r0 - v.r1) * cars.efficiency end as kwh,
           case when v.reduced then null else (v.r0 - v.r1) * cars.efficiency / (v.dur / 3600) * 1000 end as avg_w,
           (coalesce(sl.t, 0) + coalesce(of.t, 0)) / v.dur as standby
    from v join cars on cars.id = $1
      left join lateral (select extract(epoch from sum(age(s.end_date, s.start_date))) as t from states s where s.state = 'asleep' and v.s <= s.start_date and s.end_date <= v.e and s.car_id = $1) sl on true
      left join lateral (select extract(epoch from sum(age(s.end_date, s.start_date))) as t from states s where s.state = 'offline' and v.s <= s.start_date and s.end_date <= v.e and s.car_id = $1) of on true
    where v.dur > $4 * 3600 and v.r0 - v.r1 >= 0 and v.k1 - v.k0 < 1 order by v.s desc limit 500`, [c.car, c.from, c.to, minH]);
  const sum = rows.reduce((a, r) => { if (r.kwh != null) { a.kwh += r.kwh; a.h += r.seconds / 3600; a.n++; } return a; }, { kwh: 0, h: 0, n: 0 });
  return { rows, summary: sum };
};
