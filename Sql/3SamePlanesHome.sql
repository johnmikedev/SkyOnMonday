-- Of the planes that came over to Europe in the night, how many flew home the same day?
WITH crossings AS (
    SELECT c."at", c.way, f.plane
    FROM 'Data/AtlanticCrossings.csv' c JOIN 'Data/Flights.parquet' f USING (flight)
),
night AS (SELECT DISTINCT plane FROM crossings WHERE way = 'east' AND "at" >= 2 * 3600 AND "at" < 7 * 3600),
home  AS (SELECT DISTINCT plane FROM crossings WHERE way = 'west' AND "at" >= 9 * 3600 AND "at" < 86400)
SELECT (SELECT count(*) FROM night)                          AS came_over_in_the_night,
       (SELECT count(*) FROM night SEMI JOIN home USING (plane)) AS flew_back_that_day;
