-- Run with: duckdb -bail -f tests.sql    (stops with an error at the first failure)
.mode list
.headers off
CREATE MACRO check_that(name, ok) AS CASE WHEN ok THEN 'ok    ' || name ELSE error('FAILED: ' || name) END;

-- Hand-made readings: eight weeks with a daily rhythm and a small repeatable wobble.
CREATE MACRO wobble(label) AS md5_number_lower(label)::DOUBLE / 18446744073709551616.0 - 0.5;
CREATE TABLE calm AS
SELECT 1 AS city, d.district, m.measure, range AS hour,
       round((100 + 50 * sin(hour(range) * pi() / 12)) * (1 + 0.1 * wobble(concat_ws('/', d.district, m.measure, range))), 2) AS value
FROM (VALUES ('North'), ('South'), ('East'), ('West'), ('Centre'), ('Docks')) d(district), (VALUES ('A'), ('B')) m(measure),
     range(TIMESTAMP '2026-01-05', TIMESTAMP '2026-03-02', INTERVAL 1 HOUR);

CREATE TABLE readings AS FROM calm;
.read detect.sql
SELECT check_that('calm readings raise no alarm', (SELECT count(*) = 0 FROM events));
SELECT check_that('every hour gets a score', (SELECT count(*) = 1344 * 2 * 7 FROM scored));

-- Two measures jump together for four hours in one district.
UPDATE readings SET value = value * CASE measure WHEN 'A' THEN 0.5 ELSE 2 END
WHERE district = 'North' AND hour >= '2026-02-04 10:00' AND hour < '2026-02-04 14:00';
.read detect.sql
SELECT check_that('a sudden change is found in the right place', (SELECT count(*) = 2 AND bool_and(district = 'North') FROM incidents));
SELECT check_that('its start and end are exact',
  (SELECT bool_and(starts = '2026-02-04 10:00' AND ends = '2026-02-04 14:00') FROM incidents));
SELECT check_that('its size is right',
  (SELECT abs(max(change) - 1) < 0.1 AND abs(min(change) + 0.5) < 0.05 FROM incidents));
SELECT check_that('two measures at once make one event', (SELECT count(*) = 1 FROM events));

-- The whole city moves for a day: one event, not one per district.
CREATE OR REPLACE TABLE readings AS
SELECT * REPLACE (CASE WHEN measure = 'A' AND hour::DATE = '2026-02-04' THEN value * 0.6 ELSE value END AS value) FROM calm;
.read detect.sql
SELECT check_that('a citywide change is reported once, as citywide',
  (SELECT count(*) = 1 AND bool_and(district = 'Whole city') FROM events));

-- A small rise that no single hour gives away.
CREATE OR REPLACE TABLE readings AS
SELECT * REPLACE (CASE WHEN measure = 'B' AND district = 'East' AND hour >= '2026-02-10' AND hour < '2026-02-13'
                       THEN value * 1.07 ELSE value END AS value) FROM calm;
.read detect.sql
SELECT check_that('a slow change is found by the daily score',
  (SELECT count(*) = 1 AND bool_and(district = 'East' AND measure = 'B' AND only_slow
          AND starts < '2026-02-11' AND ends > '2026-02-12') FROM incidents));

-- A slow rise that pauses for half a day is one incident. A rise and then a fall are two.
CREATE OR REPLACE TABLE readings AS
SELECT * REPLACE (CASE WHEN (district, measure) NOT IN (('East', 'B'), ('West', 'A')) THEN value
                       WHEN hour >= '2026-02-10' AND hour < '2026-02-11 12:00' THEN value * 1.07
                       WHEN hour >= '2026-02-12' AND hour < '2026-02-13 12:00'
                       THEN value * CASE district WHEN 'East' THEN 1.07 ELSE 0.93 END
                       ELSE value END AS value) FROM calm;
.read detect.sql
SELECT check_that('the pause has more than three quiet hours',
  (SELECT count(*) > 3 FROM scored WHERE district = 'East' AND measure = 'B' AND greatest(abs(sudden), abs(slow)) < 5
   AND hour BETWEEN '2026-02-11' AND '2026-02-12 12:00'));
SELECT check_that('a slow change that pauses is one incident',
  (SELECT count(*) = 1 AND bool_and(starts < '2026-02-10 12:00' AND ends > '2026-02-13') FROM incidents WHERE district = 'East'));
SELECT check_that('a slow rise and a slow fall stay separate',
  (SELECT count(*) = 2 AND min(change) < 0 AND max(change) > 0 FROM incidents WHERE district = 'West'));

-- A seven-hour power cut on two days in a row, in one of the invented cities.
SET VARIABLE first_city = 1003;
.read generate.sql
UPDATE readings SET value = value * 0.15
WHERE measure = 'Power' AND district = 'Millfield' AND hour::DATE IN ('2026-10-01', '2026-10-02') AND hour(hour) BETWEEN 9 AND 15;
.read detect.sql
SELECT check_that('sudden trouble on two days is two incidents',
  (SELECT count(*) = 2 FROM incidents WHERE measure = 'Power' AND district = 'Millfield' AND starts < '2026-10-03' AND ends > '2026-10-01'));

-- One odd hour must clear a higher bar than several in a row.
CREATE OR REPLACE TABLE readings AS
SELECT * REPLACE (CASE WHEN measure = 'B' AND district = 'East' AND hour = '2026-02-10 12:00'
                       THEN value * 1.2 ELSE value END AS value) FROM calm;
.read detect.sql
SELECT check_that('the lone odd hour passes the normal bar',
  (SELECT max(abs(sudden)) BETWEEN 5 AND 7.5 FROM scored WHERE hour = '2026-02-10 12:00' AND district = 'East'));
SELECT check_that('but is not reported', (SELECT count(*) = 0 FROM events));
SET VARIABLE threshold = 4;
.read detect.sql
SELECT check_that('a lower threshold reports it', (SELECT count(*) > 0 FROM incidents WHERE district = 'East' AND starts = '2026-02-10 12:00'));
RESET VARIABLE threshold;

-- Messy input: gaps, empty values, a measure that is always zero, one lonely district.
CREATE OR REPLACE TABLE readings AS
SELECT * REPLACE (CASE WHEN hour = '2026-01-20 03:00' THEN NULL ELSE value END AS value) FROM calm
WHERE NOT (district = 'West' AND hour BETWEEN '2026-02-01' AND '2026-02-02')
UNION ALL SELECT 1, district, 'Zero', hour, 0 FROM calm WHERE measure = 'A'
UNION ALL SELECT 2, district, measure, hour, value FROM calm WHERE district = 'North';
.read detect.sql
SELECT check_that('gaps, empty values and zeros raise no alarm', (SELECT count(*) = 0 FROM events));
SELECT check_that('no score is infinite or missing in a complete hour',
  (SELECT bool_and(isfinite(sudden) AND isfinite(slow)) FROM scored WHERE value IS NOT NULL));
SELECT check_that('one district alone has no citywide row',
  (SELECT count(*) FILTER (WHERE district = 'Whole city') = 0 AND count(*) > 0 FROM scored WHERE city = 2));

-- The invented cities.
SET VARIABLE first_city = 1;
SET VARIABLE cities = 5;
.read generate.sql
CREATE TABLE first_go AS FROM readings;
.read generate.sql
SELECT check_that('a city has every hour of every series', (SELECT count(*) = 5 * 6 * 4 * 1344 FROM readings));
SELECT check_that('no reading is negative or missing', (SELECT bool_and(value >= 0) AND count(*) = count(value) FROM readings));
SELECT check_that('the same city comes out the same twice', (SELECT count(*) = 0 FROM (FROM readings EXCEPT FROM first_go)));
SELECT check_that('no two hidden events overlap',
  (SELECT count(*) = 0 FROM true_events a JOIN true_events b
   ON a.city = b.city AND a.kind < b.kind AND a.starts < b.ends AND b.starts < a.ends));
SELECT check_that('hidden events fit inside the eight weeks',
  (SELECT min(starts) >= '2026-09-07' AND max(ends) <= '2026-11-02' FROM true_events));
ALTER TABLE true_events RENAME TO answers;  -- the detector must manage without them
.read detect.sql
SELECT check_that('at least 28 of the 30 hidden events are found',
  (SELECT count(DISTINCT (a.city, a.kind)) >= 28 FROM answers a JOIN events e
   ON e.city = a.city AND e.district = a.district AND e.starts < a.ends AND e.ends > a.starts));
SELECT check_that('with at most 30 false alarms',
  (SELECT count(*) <= 30 FROM events e WHERE NOT EXISTS (FROM answers a
   WHERE e.city = a.city AND e.district = a.district AND e.starts < a.ends AND e.ends > a.starts)));
