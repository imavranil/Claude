-- Invents hourly readings for one or more cities, with known trouble hidden in them.
-- Everything depends only on the city number, so the same city always comes out the same.
-- Optional settings: SET VARIABLE first_city = 1; SET VARIABLE cities = 1;
--                    SET VARIABLE event_size = 0.5; makes the trouble about half as strong.

-- A repeatable random number from 0 to 1 for any label.
CREATE OR REPLACE MACRO rand(label) AS md5_number_lower(label)::DOUBLE / 18446744073709551616.0;
-- The same, but bell-shaped around 0 (Box-Muller).
CREATE OR REPLACE MACRO bell(label) AS
  sqrt(-2 * ln(greatest(rand(label || '/a'), 1e-12))) * cos(2 * pi() * rand(label || '/b'));
-- A bump that peaks at hour `peak` and wraps around midnight.
CREATE OR REPLACE MACRO bump(h, peak, width) AS
  exp(-power(least(abs(h - peak), 24 - abs(h - peak)) / width, 2) / 2);

CREATE OR REPLACE TABLE cities AS
SELECT range::INTEGER AS city
FROM range(coalesce(getvariable('first_city'), 1)::BIGINT,
           (coalesce(getvariable('first_city'), 1) + coalesce(getvariable('cities'), 1))::BIGINT);

CREATE OR REPLACE TABLE districts AS
SELECT * FROM (VALUES
  ('Harbour', 1.1), ('Old Town', 0.8), ('Station', 1.3),
  ('Riverside', 1.0), ('Hillside', 0.6), ('Millfield', 0.9)) t(district, size);

CREATE OR REPLACE TABLE measures AS
SELECT * FROM (VALUES
  ('Power', 'MWh', 42.0), ('Water', 'm³', 310.0),
  ('Traffic', 'vehicles', 1500.0), ('Help calls', 'calls', 24.0)) t(measure, unit, typical);

-- What goes wrong, and how each measure reacts. `effect` multiplies the reading.
CREATE OR REPLACE TABLE event_kinds AS
SELECT * FROM (VALUES
  ('Power cut',      1, false, 17, 5),
  ('Burst pipe',     2, false,  9, 5),
  ('Slow leak',      3, false,  2, 72),
  ('Road closed',    4, false,  8, 9),
  ('Street festival',5, false, 17, 6),
  ('Public holiday', 6, true,   0, 24)) t(kind, n, whole_city, start_hour, hours);

CREATE OR REPLACE TABLE event_effects AS
SELECT * FROM (VALUES
  ('Power cut', 'Power', 0.15), ('Power cut', 'Help calls', 2.5), ('Power cut', 'Traffic', 0.75),
  ('Burst pipe', 'Water', 1.9), ('Burst pipe', 'Help calls', 1.6),
  ('Slow leak', 'Water', 1.12),
  ('Road closed', 'Traffic', 0.35),
  ('Street festival', 'Traffic', 1.6), ('Street festival', 'Power', 1.15),
  ('Public holiday', 'Traffic', 0.65), ('Public holiday', 'Power', 0.9)) t(kind, measure, effect);

-- Deal the six events into six separate nine-day slots so that they never overlap.
CREATE OR REPLACE TABLE true_events AS
WITH dealt AS (
  SELECT city, k.*,
         row_number() OVER (PARTITION BY city ORDER BY rand(city || '/slot/' || kind)) - 1 AS slot,
         1 + floor(6 * rand(city || '/where/' || kind))::INTEGER AS place
  FROM cities, event_kinds k
), places AS (
  SELECT district, row_number() OVER (ORDER BY district) AS place FROM districts
)
SELECT city, kind,
       CASE WHEN whole_city THEN 'Whole city' ELSE district END AS district,
       TIMESTAMP '2026-09-07' + to_days((1 + slot * 9 + floor(5 * rand(city || '/day/' || kind)))::INTEGER)
         + to_hours(start_hour) AS starts,
       starts + to_hours(hours) AS ends
FROM dealt JOIN places USING (place);

CREATE OR REPLACE TABLE readings AS
WITH hours AS (
  SELECT range AS hour, hour(range) AS h, isodow(range) >= 6 AS weekend,
         date_diff('hour', TIMESTAMP '2026-09-07', range) AS t
  FROM range(TIMESTAMP '2026-09-07', TIMESTAMP '2026-11-02', INTERVAL 1 HOUR)
), weather AS (  -- a slow swing plus a daily wobble, shared by the whole city
  SELECT city, day,
         0.07 * sin(2 * pi() * (day / 23.0 + rand(city || '/phase'))) + 0.02 * bell(city || '/weather/' || day) AS warmth
  FROM cities, range(56) d(day)
), noise AS (  -- part of each miss carries over from the last few hours, as in real data
  SELECT city, district, measure, hour, h, weekend, t,
         0.6 * e + 0.8 * sqrt(6) * avg(e) OVER (
           PARTITION BY city, district, measure ORDER BY hour ROWS 5 PRECEDING) AS wobble
  FROM (SELECT *, bell(concat_ws('/', city, district, measure, t)) AS e
        FROM cities, districts, measures, hours)
), usual AS (
  SELECT n.*, typical * size * (0.85 + 0.3 * rand(concat_ws('/', n.city, n.district, n.measure))) *
    CASE n.measure
      WHEN 'Power'   THEN (0.6 + 0.35 * bump(h, 9, 3) + 0.6 * bump(h, 19, 3)) * (1 + warmth)
      WHEN 'Water'   THEN (0.5 + 0.7 * bump(h, 7, 2) + 0.5 * bump(h, 20, 3)) * (1 + 0.6 * warmth)
      WHEN 'Traffic' THEN 0.12 + CASE WHEN weekend THEN 0.6 * bump(h, 14, 4)
                                      ELSE 0.9 * bump(h, 8, 1.6) + bump(h, 17, 2) + 0.4 * bump(h, 13, 3) END
      ELSE                (0.3 + 0.9 * bump(h, 14, 5)) * CASE WHEN weekend THEN 0.8 ELSE 1 END
    END AS level
  FROM noise n JOIN districts USING (district) JOIN measures USING (measure)
  JOIN weather w ON w.city = n.city AND w.day = n.t // 24
), disturbed AS (
  SELECT u.city, u.district, u.measure, u.hour, u.wobble, u.level * coalesce(power(x.effect, coalesce(getvariable('event_size'), 1)), 1) AS level
  FROM usual u LEFT JOIN (
    SELECT * FROM true_events JOIN event_effects USING (kind)
  ) x ON x.city = u.city AND x.measure = u.measure AND x.district IN (u.district, 'Whole city')
     AND u.hour >= x.starts AND u.hour < x.ends
)
SELECT city, district, measure, hour,
       CASE WHEN measure = 'Help calls' THEN greatest(0, round(level + sqrt(level) * wobble))
            WHEN measure = 'Traffic'    THEN greatest(0, round(level * (1 + 0.06 * wobble)))
            ELSE round(level * (1 + 0.035 * wobble), 1) END AS value
FROM disturbed;
