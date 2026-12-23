-- Take-offs and landings that somebody heard.
WITH moves AS (
    SELECT origin AS iata, 1 AS off, 0 AS down FROM 'Data/Flights.parquet' WHERE heard_leaving AND first_heard BETWEEN 0 AND 86400
    UNION ALL
    SELECT destination, 0, 1 FROM 'Data/Flights.parquet' WHERE heard_landing AND last_heard BETWEEN 0 AND 86400
)
SELECT iata, a.name, a.country, sum(off) AS took_off, sum(down) AS landed
FROM moves JOIN 'Data/AirportList.parquet' a USING (iata)
GROUP BY iata, a.name, a.country
ORDER BY took_off + landed DESC
LIMIT 40;
