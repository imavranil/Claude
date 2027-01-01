-- Scores the detector on invented cities, where the right answers are known.
CREATE OR REPLACE TEMP TABLE matches AS
SELECT t.city, t.kind, t.starts AS true_start, e.starts, e.ends, e.district
FROM true_events t JOIN events e
  ON e.city = t.city AND e.district = t.district AND e.starts < t.ends AND e.ends > t.starts;

SELECT kind, count(*) AS happened, count(found) AS found,
       round(100.0 * count(found) / count(*))::INTEGER AS "found %",
       median(hours_late) AS "typical hours off at the start"
FROM true_events t LEFT JOIN (
  SELECT city, kind, true AS found, min(abs(date_diff('hour', true_start, starts))) AS hours_late
  FROM matches GROUP BY ALL) m USING (city, kind)
GROUP BY kind ORDER BY "found %" DESC, kind;

SELECT (SELECT count(*) FROM cities) AS cities, count(*) AS reported,
       count(*) FILTER (WHERE m.city IS NULL) AS "false alarms",
       round("false alarms" / (SELECT count(*) FROM cities), 2) AS "false alarms per city in 8 weeks"
FROM events e LEFT JOIN (SELECT DISTINCT city, district, starts FROM matches) m USING (city, district, starts);
