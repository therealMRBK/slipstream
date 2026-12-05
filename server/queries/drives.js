// Drives: list, detail, aggregate stats.
import { q, one } from '../db.js';
import { place, bucketSec, num } from './util.js';

const SORTS = {
  date: 'd.start_date', distance: 'd.distance', duration: 'd.duration_min', speed: 'd.speed_max',
  energy: 'energy_kwh', consumption: 'consumption_wh_km', temp: 'd.outside_temp_avg', odometer: 'd.end_km',
};

export const drives = async (c) => {
  const sort = SORTS[c.p.sort] || SORTS.date;
  const dir = c.p.dir === 'asc' ? 'asc' : 'desc';
  const text = c.p.q ? `%${String(c.p.q).slice(0, 80).replace(/[\\%_]/g, '\\$&')}%` : null;
  const minDist = num(c.p.minDist, 0);
  const where = `d.car_id = $1 and d.start_date between $2 and $3 and d.distance >= $4 and ($5::text is null or ${place('sa', 'sg')} ilike $5 or ${place('ea', 'eg')} ilike $5)`;
  const from = `from drives d
      join cars on cars.id = d.car_id
      left join addresses sa on sa.id = d.start_address_id left join geofences sg on sg.id = d.start_geofence_id
      left join addresses ea on ea.id = d.end_address_id left join geofences eg on eg.id = d.end_geofence_id`;
  const [rows, sums] = await Promise.all([
    q(`select d.id, d.start_date, d.end_date, d.duration_min, d.distance, d.speed_max, d.power_max, d.power_min, d.outside_temp_avg, d.inside_temp_avg,
              d.start_km, d.end_km, d.ascent, d.descent,
              (d.start_${c.range}_range_km - d.end_${c.range}_range_km) * cars.efficiency as energy_kwh,
              case when d.distance > 0 and d.start_${c.range}_range_km - d.end_${c.range}_range_km >= 0.1
                   then (d.start_${c.range}_range_km - d.end_${c.range}_range_km) * cars.efficiency * 1000 / d.distance end as consumption_wh_km,
              case when d.duration_min > 0 then d.distance / d.duration_min * 60 end as avg_speed,
              ${place('sa', 'sg')} as start_place, ${place('ea', 'eg')} as end_place,
              (select battery_level from positions where id = d.start_position_id) as start_soc,
              (select battery_level from positions where id = d.end_position_id) as end_soc
       ${from} where ${where} order by ${sort} ${dir} nulls last, d.id desc limit $6 offset $7`,
      [c.car, c.from, c.to, minDist, text, c.limit, c.offset]),
    one(`select count(*) as n, coalesce(sum(d.distance), 0) as km, coalesce(sum(d.duration_min), 0) as minutes,
                coalesce(sum((d.start_${c.range}_range_km - d.end_${c.range}_range_km) * cars.efficiency), 0) as kwh,
                max(d.speed_max) as max_speed
         ${from} where ${where}`, [c.car, c.from, c.to, minDist, text]),
  ]);
  return { rows, sums };
};

export const incompleteDrives = (c) =>
  q(`select d.id, d.start_date, d.end_date, ${place('sa', 'sg')} as start_place from drives d
     left join addresses sa on sa.id = d.start_address_id left join geofences sg on sg.id = d.start_geofence_id
     where d.car_id = $1 and (d.end_date is null or d.distance is null) order by d.start_date desc limit 50`, [c.car]).then((rows) => ({ rows }));

export const drive = async (c) => {
  const id = c.id;
  const head = await one(`select d.*, cars.efficiency, ${place('sa', 'sg')} as start_place, ${place('ea', 'eg')} as end_place,
        (select battery_level from positions where id = d.start_position_id) as start_soc,
        (select battery_level from positions where id = d.end_position_id) as end_soc,
        (d.start_${c.range}_range_km - d.end_${c.range}_range_km) * cars.efficiency as energy_kwh
      from drives d join cars on cars.id = d.car_id
      left join addresses sa on sa.id = d.start_address_id left join geofences sg on sg.id = d.start_geofence_id
      left join addresses ea on ea.id = d.end_address_id left join geofences eg on eg.id = d.end_geofence_id
      where d.id = $1 and d.car_id = $2`, [id, c.car]);
  if (!head) return null;
  const span = Math.max(60, (new Date(head.end_date ?? Date.now()) - new Date(head.start_date)) / 1000);
  const b = Math.max(2, Math.ceil(span / 500));
  const [series, regen, hist, elev, bounds] = await Promise.all([
    q(`select floor(extract(epoch from date) / ${b}) * ${b} * 1000 as t, avg(latitude) as lat, avg(longitude) as lon, max(speed) as speed, avg(power) as power,
              round(avg(battery_level)) as soc, avg(elevation) as elevation, avg(outside_temp) as outside_temp, avg(inside_temp) as inside_temp,
              avg(odometer) as odometer, avg(${c.range}_battery_range_km) as range,
              avg(tpms_pressure_fl) as fl, avg(tpms_pressure_fr) as fr, avg(tpms_pressure_rl) as rl, avg(tpms_pressure_rr) as rr
       from positions where drive_id = $1 group by 1 order by 1`, [id]),
    one(`with d as (select power, extract(epoch from date - lag(date) over (order by date)) as s from positions where drive_id = $1)
         select coalesce(sum(-power * s / 3600) filter (where power < 0 and s < 1.5), 0) as kwh_regen,
                coalesce(sum(power * s / 3600) filter (where power > 0 and s < 1.5), 0) as kwh_drive from d`, [id]),
    q(`select round(speed / 10.0) * 10 as kmh, sum(s) as seconds from (
         select speed, extract(epoch from lead(date) over (order by date) - date) as s from positions where drive_id = $1) x
       where speed > 0 and s is not null and s < 60 group by 1 order by 1`, [id]),
    one(`with h as (select elevation - lag(elevation) over (order by date) as diff from positions where drive_id = $1)
         select coalesce(sum(diff) filter (where diff > 0), 0) as up, coalesce(-sum(diff) filter (where diff < 0), 0) as down from h`, [id]),
    one(`select min(latitude) as s, max(latitude) as n, min(longitude) as w, max(longitude) as e from positions where drive_id = $1`, [id]),
  ]);
  return { head, series, regen, speedHist: hist, elevation: elev, bounds };
};

/** the "Drive Stats" dashboard */
export const driveStats = async (c) => {
  const R = c.range;
  const [tot, med, speeds, top, byDay] = await Promise.all([
    one(`select count(*) as n, coalesce(sum(distance), 0) as km, coalesce(sum((start_${R}_range_km - end_${R}_range_km) * cars.efficiency), 0) as kwh,
                coalesce(sum(duration_min), 0) as minutes, max(speed_max) as max_speed,
                min(start_date) as first, max(start_date) as last
         from drives join cars on cars.id = drives.car_id where car_id = $1 and start_date between $2 and $3 and distance is not null`, [c.car, c.from, c.to]),
    one(`select percentile_cont(0.5) within group (order by distance) as median_km, avg(distance) as mean_km from drives where car_id = $1 and start_date between $2 and $3 and distance is not null`, [c.car, c.from, c.to]),
    q(`select id, start_date, speed_max from drives where car_id = $1 and start_date between $2 and $3 and speed_max is not null order by speed_max desc limit 3`, [c.car, c.from, c.to]),
    q(`select ${place('a', 'g')} as place, count(*) as visits, sum(d.distance) as km from drives d
         join addresses a on a.id = d.end_address_id left join geofences g on g.id = d.end_geofence_id
         where d.car_id = $1 and d.start_date between $2 and $3 group by 1 order by 2 desc limit 10`, [c.car, c.from, c.to]),
    q(`select date_trunc('day', timezone($4, timezone('UTC', start_date)))::date as day, sum(distance) as km, count(*) as n
       from drives where car_id = $1 and start_date between $2 and $3 and distance is not null group by 1 order by 1`, [c.car, c.from, c.to, c.tz]),
  ]);
  return { total: tot, median: med, fastest: speeds, topPlaces: top, byDay };
};

/** an anonymous batch used by the map overview: where the car has driven in the period (thinned out) */
export const driveTracks = async (c) => {
  const b = bucketSec(c, 600);
  const rows = await q(`select drive_id as id, floor(extract(epoch from date) / ${b}) as k, avg(latitude) as lat, avg(longitude) as lon
       from positions where car_id = $1 and drive_id is not null and date between $2 and $3 group by 1, 2 order by 1, 2 limit 20000`, [c.car, c.from, c.to]);
  return { rows };
};

/** slow on big histories (scans every position), so the UI asks for it separately */
export const speedHistogram = async (c) => ({
  rows: await q(`select round(speed / 10.0) * 10 as kmh, sum(s) as seconds from (
       select p.speed, extract(epoch from lead(p.date) over (partition by p.drive_id order by p.date) - p.date) as s
       from positions p where p.car_id = $1 and p.drive_id in (select id from drives where car_id = $1 and start_date between $2 and $3)) x
     where speed > 0 and s is not null and s < 60 group by 1 order by 1`, [c.car, c.from, c.to]),
});
