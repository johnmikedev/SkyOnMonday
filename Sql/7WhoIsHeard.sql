-- Airports with scheduled flights, and how many of them had at least one plane heard taking off or landing.
WITH heard AS (
    SELECT origin AS iata FROM 'Data/Flights.parquet' WHERE heard_leaving
    UNION SELECT destination FROM 'Data/Flights.parquet' WHERE heard_landing
)
SELECT coalesce(t.continent, 'not given') AS continent, count(*) AS airports, count(h.iata) AS heard, round(100.0 * count(h.iata) / count(*)) AS percent
FROM 'Data/TimetableAirports.parquet' t LEFT JOIN heard h USING (iata)
WHERE t.routes > 0
GROUP BY ROLLUP (1)
ORDER BY airports DESC;
