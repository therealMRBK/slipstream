// "Database Information" dashboard: sizes, counts, data quality, and PostgreSQL facts.
import { q, one } from '../db.js';

export const system = async (c) => {
  const [version, size, tables, indexes, bad, settings, pgss] = await Promise.all([
    one(`select version() as v, current_setting('TimeZone') as tz, current_setting('shared_buffers') as shared_buffers`),
    one(`select pg_database_size(current_database()) as bytes`),
    q(`select c.relname as name, c.reltuples::bigint as est_rows, pg_total_relation_size(c.oid) as bytes, pg_relation_size(c.oid) as table_bytes
       from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname not in ('schema_migrations')
       order by 3 desc limit 20`),
    q(`select i.relname as name, t.relname as "table", pg_relation_size(i.oid) as bytes from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class t on t.oid = x.indrelid
       join pg_namespace n on n.oid = t.relnamespace where n.nspname = 'public' order by 3 desc limit 15`),
    one(`select (select count(*) from drives where car_id = $1 and (end_date is null or distance is null)) as drives,
                (select count(*) from charging_processes where car_id = $1 and (end_date is null or charge_energy_added is null)) as charges,
                (select count(*) from charging_processes where car_id = $1 and cost is null and charge_energy_added > 0) as charges_without_cost,
                (select count(*) from updates where car_id = $1) as updates,
                (select count(*) from addresses) as addresses, (select count(*) from geofences) as geofences,
                (select count(*) from drives where car_id = $1) as drives_total, (select count(*) from charging_processes where car_id = $1) as charges_total,
                (select min(date) from positions where car_id = $1) as first_position, (select max(date) from positions where car_id = $1) as last_position,
                (select count(*) from positions where car_id = $1 and date > now() at time zone 'utc' - interval '1 day') as positions_24h,
                (select max(version) from schema_migrations) as migration`, [c.car]),
    one(`select unit_of_length, unit_of_temperature, unit_of_pressure, preferred_range, language from settings limit 1`),
    // pg_stat_statements is optional; ignore when it is not installed
    q(`select substr(query, 1, 240) as query, calls, round(mean_exec_time::numeric, 2) as mean_ms, round(total_exec_time::numeric, 0) as total_ms
       from pg_stat_statements order by total_exec_time desc limit 10`).catch(() => null),
  ]);
  return { version, size, tables, indexes, quality: bad, settings, statements: pgss };
};
