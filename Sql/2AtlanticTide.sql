-- Planes crossing 30 degrees west between 35 and 67 north, hour by hour.
SELECT "at" // 3600                          AS hour_utc,
       count(*) FILTER (WHERE way = 'east')  AS towards_europe,
       count(*) FILTER (WHERE way = 'west')  AS towards_america
FROM 'Data/AtlanticCrossings.csv'
WHERE "at" BETWEEN 0 AND 86399
GROUP BY hour_utc
ORDER BY hour_utc;
