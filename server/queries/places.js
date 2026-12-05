// Locations, visited map, trip report.
import { q, one } from '../db.js';
import { place } from './util.js';
import { drives } from './drives.js';
import { charges } from './charges.js';
import { states, soc } from './core.js';

export const locations = async (c) => {
  const text = c.p.q ? `%${String(c.p.q).slice(0, 80).replace(/[\\%_]/g, '\\$&')}%` : null;
  const [counts, cities, regions, rows, geofences] = await Promise.all([
    one(`select count(*) as addresses, count(distinct city) as cities, count(distinct state) as states, count(distinct country) as countries from addresses a
         where exists (select 1 from drives d where d.end_address_id = a.id or d.start_address_id = a.id) or exists (select 1 from charging_processes cp where cp.address_id = a.id)`),
    q(`select a.city as name, count(*) as visits from drives d join addresses a on a.id = d.end_address_id where d.car_id = $1 and a.city is not null group by 1 order by 2 desc limit 12`, [c.car]),
    q(`select coalesce(a.state, a.country) as name, count(*) as visits from drives d join addresses a on a.id = d.end_address_id where d.car_id = $1 and coalesce(a.state, a.country) is not null group by 1 order by 2 desc limit 12`, [c.car]),
    q(`select a.id, ${place('a', 'g')} as label, a.city, a.state, a.country, a.latitude, a.longitude, count(*) as visits, max(v.at) as last_visit, min(v.at) as first_visit,
              count(*) filter (where v.kind = 'c') as charges, g.name as geofence
       from (select end_address_id as aid, end_geofence_id as gid, end_date as at, 'd' as kind from drives where car_id = $1 and end_date is not null
             union all select address_id, geofence_id, start_date, 'c' from charging_processes where car_id = $1) v
         join addresses a on a.id = v.aid left join geofences g on g.id = v.gid
       where ($2::text is null or ${place('a', 'g')} ilike $2) group by a.id, g.name, g.id order by last_visit desc limit $3 offset $4`, [c.car, text, c.limit, c.offset]),
    q(`select id, name, latitude, longitude, radius, cost_per_unit, session_fee, billing_type::text as billing_type from geofences order by name`),
  ]);
  return { counts, cities, regions, rows, geofences };
};

/** every place the car has been, snapped to ~100 m cells with a visit weight */
export const visited = async (c) => {
  const [cells, tot, bounds] = await Promise.all([
    q(`select round(latitude, 3) as lat, round(longitude, 3) as lon, count(*) as n from positions
       where car_id = $1 and date between $2 and $3 and ideal_battery_range_km is not null group by 1, 2 order by 3 desc limit 8000`, [c.car, c.from, c.to]),
    one(`select (select coalesce(max(end_km) - min(start_km), 0) from drives where car_id = $1 and start_date between $2 and $3) as km,
                (select coalesce(sum(charge_energy_added), 0) from charging_processes where car_id = $1 and start_date between $2 and $3) as kwh,
                (select coalesce(sum(cost), 0) from charging_processes where car_id = $1 and start_date between $2 and $3) as cost,
                (select count(*) from drives where car_id = $1 and start_date between $2 and $3) as drives,
                (select count(*) from charging_processes where car_id = $1 and start_date between $2 and $3) as charges`, [c.car, c.from, c.to]),
    one(`select min(latitude) as s, max(latitude) as n, min(longitude) as w, max(longitude) as e from positions where car_id = $1 and date between $2 and $3`, [c.car, c.from, c.to]),
  ]);
  const charging = await q(`select round(p.latitude, 3) as lat, round(p.longitude, 3) as lon, count(*) as n, sum(cp.charge_energy_added) as kwh
       from charging_processes cp join positions p on p.id = cp.position_id where cp.car_id = $1 and cp.start_date between $2 and $3 group by 1, 2`, [c.car, c.from, c.to]);
  return { cells, charging, total: tot, bounds };
};

export const trip = async (c) => {
  const sub = { ...c, limit: 200, offset: 0, p: { sort: 'date', dir: 'asc' } };
  const [d, ch, st, level, elev, track, top] = await Promise.all([
    drives(sub), charges(sub), states(c), soc(c),
    q(`select floor(extract(epoch from date) / $4) * $4 * 1000 as t, avg(elevation) as m from positions where car_id = $1 and date between $2 and $3 and elevation is not null group by 1 order by 1`,
      [c.car, c.from, c.to, Math.max(30, Math.ceil((c.to - c.from) / 1000 / 400))]),
    q(`select drive_id as id, floor(extract(epoch from date) / $4) as k, avg(latitude) as lat, avg(longitude) as lon from positions
       where car_id = $1 and drive_id is not null and date between $2 and $3 group by 1, 2 order by 1, 2 limit 20000`, [c.car, c.from, c.to, Math.max(10, Math.ceil((c.to - c.from) / 1000 / 800))]),
    q(`select ${place('a', 'g')} as place, count(*) as visits from drives d join addresses a on a.id = d.end_address_id left join geofences g on g.id = d.end_geofence_id
       where d.car_id = $1 and d.start_date between $2 and $3 group by 1 order by 2 desc limit 8`, [c.car, c.from, c.to]),
  ]);
  const drivingMin = d.sums.minutes, chargingMin = ch.sums.minutes;
  const total = (c.to - c.from) / 60000;
  return { drives: d, charges: ch, states: st, soc: level, elevation: elev, track, topPlaces: top, split: { drivingMin, chargingMin, totalMin: total } };
};
