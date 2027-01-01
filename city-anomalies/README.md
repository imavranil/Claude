# City anomaly detection in DuckDB SQL

Six things go wrong in an invented city over eight weeks: a power cut, a burst pipe, a slow water leak, a closed road, a street festival and a public holiday. The SQL finds them in the hourly readings for power, water, traffic and help calls. All the detection is SQL, and the browser page and the command line run the same files.

![Demo of the page finding six hidden events, then a seventh added by hand](demo.gif)

[Watch the demo as a video](demo.mp4)

## Run it

For the browser version, start a local server in this folder and open http://localhost:8000. The page downloads DuckDB (up to 35 MB) from the jsDelivr CDN on the first visit. The queries then run on your computer and no data is sent anywhere.

```
python -m http.server
```

On the page you can build other cities, change how strict the detector is, compare its findings with what really happened, and change some readings yourself to see whether it notices.

For the command line you need DuckDB (`pip install duckdb-cli`, or see [duckdb.org](https://duckdb.org)). It was made and tested with version 2.0.1.

```
duckdb -f generate.sql -f detect.sql -f report.sql
```

```
 #   where       from               hours   compared with usual            strength
 1   Hillside    Mon 26 Oct 09:00       5   Water +87%                         28.0
 2   Station     Wed 14 Oct 17:00       5   Power -85%, Help calls +146%       23.7
 3   Old Town    Sun 20 Sep 17:00       6   Traffic +67%                       11.6
 4   Old Town    Tue 06 Oct 08:00       9   Traffic -65%                       11.5
 5   Whole city  Wed 09 Sep 00:00      24   Traffic -35%                       10.3
 6   Riverside   Sun 27 Sep 19:00      46   Water +14%                          5.7
```

These are the six hidden events, with no false alarms. The last one is the slow leak.

To use your own data, make a CSV with the columns `city`, `district`, `measure`, `hour` and `value`, with one row per hour:

```
duckdb -c "CREATE TABLE readings AS FROM 'mine.csv'" -f detect.sql -f report.sql
```

To run the tests, and to score the detector on 100 cities:

```
duckdb -bail -f tests.sql
duckdb -cmd "SET VARIABLE cities = 100" -f generate.sql -f detect.sql -f evaluate.sql
```

## How it works

`generate.sql` invents the readings and hides the trouble in them. `detect.sql` looks only at the readings:

1. **Expected value.** The middle value (median) of the same hour and weekday in the other weeks. One bad week can't drag it far.
2. **City or district?** If the middle district is 10% above its expected value, the whole city is, perhaps because of the weather. That shift is scored under "Whole city" and taken out of each district, so a holiday is one finding instead of six.
3. **Strength.** Each miss is divided by the usual size of a miss for that place, measure and part of the day. A strength of 5 is about five times a normal wobble.
4. **Sudden and slow.** Single hours catch a power cut. A slow leak is too small to see in any one hour, so 24-hour averages are scored too.
5. **Joining up.** Flagged hours within three hours of each other become one incident. Parts of a slow change can be up to a day apart, because the score behind them covers a day. Then incidents in the same place at the same time become one event. A single odd hour has to clear a higher bar.

## How well it does

On cities 1 to 100, with 600 hidden events. The default strength of 5 was chosen on other cities (1001 to 1040).

| Report at strength | Events found | Slow leaks found | False alarms per city in 8 weeks |
|---|---|---|---|
| 4 | 600 of 600 | 100 of 100 | 19.3 |
| **5 (default)** | 600 of 600 | 100 of 100 | 2.4 |
| 6 | 589 of 600 | 89 of 100 | 0.25 |

At the default, 95 of the 100 slow leaks are reported in one piece and 5 in two.

The hidden events are quite large. With them about half as strong (`SET VARIABLE event_size = 0.5`), the default finds 468 of 600: only 37 of the 100 slow leaks and 33 of the 100 street festivals.

## Limits

- It has not been tested on real city data. The readings are invented, and real ones have trends, school terms, daylight saving changes and broken meters that these don't.
- It looks back over a finished period, using weeks before and after each hour. It is not a live alarm.
- It needs at least four weeks of hourly data, and with so little it raises more false alarms and misses more. Eight weeks is much better. Trouble that returns at the same time every week looks normal to it.
- It compares districts to spot citywide changes, so it needs at least three. Trouble in most districts at once is reported as citywide.
- It finds a slow change hours after it began (6 hours off in the typical case), and sometimes reports one long leak in two parts. Two separate slow changes less than a day apart may be reported as one.
- It says what changed and where, not why.
- Missing hours are skipped, not reported.
