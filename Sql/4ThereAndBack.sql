-- The same trip in both directions, from wheels up to touchdown. The wind does the rest.
WITH trips AS (
    SELECT origin, destination, median(last_heard - first_heard) / 60 AS minutes, count(*) AS flights
    FROM 'Data/Flights.parquet'
    WHERE heard_leaving AND heard_landing AND origin <> destination AND km_heard + km_quiet > 1500
    GROUP BY origin, destination
    HAVING count(*) >= 5
)
SELECT o.origin, o.destination, o.flights AS flights_there, b.flights AS flights_back,
       round(o.minutes) AS minutes_there, round(b.minutes) AS minutes_back,
       round(b.minutes - o.minutes) AS minutes_longer
FROM trips o JOIN trips b ON b.origin = o.destination AND b.destination = o.origin
WHERE o.minutes < b.minutes
ORDER BY minutes_longer DESC
LIMIT 25;
