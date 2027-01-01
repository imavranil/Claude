-- Prints what the detector found, worst first.
SELECT row_number() OVER (ORDER BY strength DESC) AS "#",
       district AS "where",
       strftime(starts, '%a %d %b %H:%M') AS "from",
       date_diff('hour', starts, ends) AS hours,
       what AS "compared with usual",
       round(strength, 1) AS strength
FROM events ORDER BY strength DESC LIMIT 20;
