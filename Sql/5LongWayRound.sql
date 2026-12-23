-- City pairs where planes flew much further than a straight line. Quiet stretches count as straight, so these are minimums.
WITH ends AS (
    SELECT f.*, f.km_heard + f.km_quiet AS km_flown,
           12742 * asin(sqrt(pow(sin(radians(b.lat - a.lat) / 2), 2) + cos(radians(a.lat)) * cos(radians(b.lat)) * pow(sin(radians(b.lon - a.lon) / 2), 2))) AS km_straight,
           a.city AS from_city, b.city AS to_city
    FROM 'Data/Flights.parquet' f
    JOIN 'Data/AirportList.parquet' a ON a.iata = f.origin
    JOIN 'Data/AirportList.parquet' b ON b.iata = f.destination
    WHERE f.heard_leaving AND f.heard_landing
)
SELECT origin, destination, count(*) AS flights, round(avg(km_straight)) AS km_straight, round(median(km_flown)) AS km_flown,
       round(100 * (median(km_flown) / avg(km_straight) - 1)) AS percent_further, round(median(last_heard - first_heard) / 3600, 1) AS hours
FROM ends
WHERE km_straight > 5000 AND km_flown < 3 * km_straight      -- three times as far is a GPS fault, not a detour
GROUP BY origin, destination
ORDER BY percent_further DESC
LIMIT 30;
