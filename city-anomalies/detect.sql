-- Finds unusual stretches in a table called `readings`:
--   city, district, measure, hour (TIMESTAMP on the hour), value (zero or more)
-- It never looks at true_events. Optional setting: SET VARIABLE threshold = 5;

-- 1. What should each hour look like? The middle value of the same hour and weekday in the other weeks.
CREATE OR REPLACE TEMP TABLE expected AS
SELECT a.city, a.district, a.measure, a.hour, a.value, median(b.value) AS usual
FROM readings a JOIN readings b
  ON  b.city = a.city AND b.district = a.district AND b.measure = a.measure
  AND b.hour <> a.hour
  AND dayofweek(b.hour) = dayofweek(a.hour) AND hour(b.hour) = hour(a.hour)
GROUP BY ALL
HAVING count(b.value) >= 3 AND usual > 0;

-- 2. Split each hour into what the whole city did and what only this district did.
--    The middle district sets the city's figure, so one district in trouble can't move it.
CREATE OR REPLACE TEMP TABLE misses AS
WITH citywide AS (
  SELECT city, measure, hour, median(value / usual) AS shift, sum(usual) AS usual,
         count(*) AS districts
  FROM expected GROUP BY ALL
)
SELECT e.city, e.district, e.measure, e.hour, e.value,
       e.usual * CASE WHEN c.districts >= 3 AND c.shift > 0 THEN c.shift ELSE 1 END AS expected,
       e.value / expected - 1 AS miss
FROM expected e JOIN citywide c USING (city, measure, hour)
UNION ALL
SELECT city, 'Whole city', measure, hour, usual * shift, usual, shift - 1
FROM citywide WHERE districts >= 3;

-- 3. How big is a normal miss? Measured per place, measure and part of the day, using the
--    middle miss so that the trouble itself doesn't stretch the ruler. The quietest parts of
--    the day borrow the all-day size, or tiny misses there would look huge.
CREATE OR REPLACE TEMP TABLE scored AS
WITH sized AS (
  SELECT *, 1.4826 * greatest(
           median(abs(miss)) OVER (PARTITION BY city, district, measure, hour(hour) // 3),
           median(abs(miss)) OVER (PARTITION BY city, district, measure)) AS normal_miss,
         bool_and(value = round(value)) OVER (PARTITION BY city, district, measure) AS counted
  FROM misses
), hourly AS (  -- things that are counted wobble by about the square root of the count
  SELECT *, miss / greatest(normal_miss, 0.005,
                            CASE WHEN counted THEN 1 / sqrt(expected) ELSE 0 END) AS sudden
  FROM sized
), daily AS (  -- capped, so that one wild hour can't pass for a slow change
  SELECT *, CASE WHEN count(sudden) OVER a_day >= 18
                 THEN avg(greatest(-3, least(3, sudden))) OVER a_day END AS day_mean
  FROM hourly
  WINDOW a_day AS (PARTITION BY city, district, measure ORDER BY hour
                   RANGE BETWEEN INTERVAL 12 HOURS PRECEDING AND INTERVAL 11 HOURS FOLLOWING)
)
SELECT * EXCLUDE (day_mean),
       -- there are far fewer separate days than hours to raise a false alarm, so the bar is lower
       1.25 * coalesce(day_mean, 0) / greatest(1.4826 * median(abs(day_mean)) OVER (
           PARTITION BY city, district, measure), 0.15) AS slow
FROM daily;

-- 4. Join flagged hours that are at most three hours apart into one incident. The slow score
--    averages a day, so parts of a slow change in the same direction can be up to a day apart.
--    Very sudden hours don't get that reach, or power cuts on two days would become one.
--    A single odd hour is often chance, so on its own it has to clear a bar half as high again.
CREATE OR REPLACE TEMP TABLE incidents AS
WITH flagged AS (
  SELECT *, greatest(abs(sudden), abs(slow)) AS strength,
         CASE WHEN abs(slow) >= 0.5 * coalesce(getvariable('threshold'), 5)
               AND abs(sudden) < 1.5 * coalesce(getvariable('threshold'), 5) THEN sign(slow) ELSE 0 END AS slow_way
  FROM scored
  WHERE strength >= coalesce(getvariable('threshold'), 5)
), marked AS (
  SELECT *, hour - lag(hour) OVER w <=
            CASE WHEN slow_way <> 0 AND slow_way = lag(slow_way) OVER w
                 THEN INTERVAL 24 HOURS ELSE INTERVAL 3 HOURS END AS joins_previous
  FROM flagged
  WINDOW w AS (PARTITION BY city, district, measure ORDER BY hour)
), numbered AS (
  SELECT *, count(*) FILTER (WHERE joins_previous IS NOT TRUE) OVER (
           PARTITION BY city, district, measure ORDER BY hour) AS run
  FROM marked
)
SELECT city, district, measure, min(hour) AS starts, max(hour) + INTERVAL 1 HOUR AS ends,
       sum(value) / sum(expected) - 1 AS change,
       max(strength) AS strength,
       max(abs(sudden)) < coalesce(getvariable('threshold'), 5) AS only_slow
FROM numbered GROUP BY city, district, measure, run
HAVING count(*) > 1 OR max(strength) >= 1.5 * coalesce(getvariable('threshold'), 5);

-- 5. Incidents in the same place at the same time are probably one event.
CREATE OR REPLACE TEMP TABLE events AS
WITH marked AS (
  SELECT *, starts <= max(ends) OVER (
           PARTITION BY city, district ORDER BY starts, ends, measure
           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS joins_previous
  FROM incidents
), numbered AS (
  SELECT *, count(*) FILTER (WHERE joins_previous IS NOT TRUE) OVER (
           PARTITION BY city, district ORDER BY starts, ends, measure ROWS UNBOUNDED PRECEDING) AS run
  FROM marked
)
SELECT city, district, min(starts) AS starts, max(ends) AS ends, max(strength) AS strength,
       arg_max(measure, strength) AS main_measure,
       string_agg(format('{} {}{:.0f}%', measure, CASE WHEN change < 0 THEN '-' ELSE '+' END, abs(change) * 100),
                  ', ' ORDER BY strength DESC) AS what
FROM numbered GROUP BY city, district, run;
