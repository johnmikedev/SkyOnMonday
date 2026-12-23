-- One Monday in numbers. Seconds count from midnight UTC on 21 December 2026.
SELECT count(*)                                                   AS flights,
       count(DISTINCT plane)                                      AS planes,
       count(DISTINCT airline)                                    AS airline_codes,
       count(*) FILTER (WHERE origin IS NOT NULL AND destination IS NOT NULL)  AS both_ends_known,
       count(*) FILTER (WHERE heard_leaving AND heard_landing)    AS heard_from_runway_to_runway,
       round(median(last_heard - first_heard) / 60)               AS median_minutes_heard
FROM 'Data/Flights.parquet';
