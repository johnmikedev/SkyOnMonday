# The sky on Monday

This project replays one day of airline flights, Monday 21 December 2026, on a globe you can turn. The tracks come from adsb.lol, where people with small aerials on their roofs share whatever their receivers pick up from passing planes. I wanted to see how much of an ordinary day you can rebuild from that, and where it goes quiet.

The page is here: https://johnmikedev.github.io/SkyOnMonday/

![The globe at 14:52 London time, with a dot for every plane that was up](Outputs/Globe.jpg)

## Questions

- When does the traffic over the Atlantic change direction?
- How much time does the jet stream add or take away?
- How far out of their way do planes go to avoid Russia?
- Where do planes lose GPS?
- Which big airports make planes wait in the air before they land?
- Which parts of the world is this data blind to?

## Data

- Tracks: [adsb.lol](https://github.com/adsblol/globe_history_2026) for 20 and 21 December 2026 (Open Database License). About 94 million position reports a day from 56,000 aircraft.
- Flight numbers, their usual routes and airline names: [Virtual Radar Server standing data](https://github.com/vradarserver/standing-data) (CC0)
- Airports and runways: [OurAirports](https://github.com/davidmegginson/ourairports-data) (public domain)
- Routes on current timetables: [airline-route-data](https://github.com/Jonty/airline-route-data) by Jonty Wareing
- Land shapes: Natural Earth

## Method

`Extract.py` reads the raw archives and keeps the columns I need. `Flights.py` cuts each aircraft's record into flights, using the ground flag, gaps in the signal and changes of flight number, and throws out positions no plane could have reached. `Match.py` finds the airport at each end. If an end was never heard it uses the flight number's usual route.

I read two days so that flights already in the air at midnight are whole. An airline flight here is a passenger or cargo airliner under an airline's flight number. That leaves 95,653 flights by 24,302 aircraft.

The counting is in `Sql/`, one file per question, and runs in DuckDB on the small tables in `Data/`. You don't need the raw files for that part.

## Findings

Together the flights covered about 156 million km, a bit more than the distance to the Sun that day. Aerials heard 95 million of it. The rest is the shortest line across each gap, so the real number is higher.

Between 2 and 7 in the morning in London, 386 planes crossed the Atlantic towards Europe and 22 went the other way. From noon to 5 it was 340 towards America and 38 back. Of the 386 night crossings, 261 were made by a plane that flew home the same day.

![The Atlantic just after 5 in the morning, London time. Yellow is flying towards Europe, blue towards America](Outputs/Atlantic.jpg)

Planes also report the wind. The strongest patch was off Japan, at about 320 km/h. Hong Kong to Los Angeles took 11 hours 8 minutes and the way back took 15 hours 50.

![Helsinki to Tokyo and back, round both sides of Russia](Outputs/LongWay.jpg)

Helsinki to Tokyo is 7,825 km in a straight line. Japan Airlines flew 11,698 km going out, south of Russia, and 11,073 km coming home over Alaska and the North Pole. A Chinese airline on the Helsinki to Shanghai route was heard over Siberia instead, and was descending towards Shanghai after 8 hours.

In one patch of the Black Sea, all 18 planes that passed lost confidence in their GPS. Near Moscow it was 52 of 55. I used the same cut-off as [gpsjam.org](https://gpsjam.org/faq/).

At Heathrow, 299 of the 620 planes that landed flew at least one full circle first. None of the other 15 airports I drew got past 5%.

![A day at Heathrow in 3D. The loops are planes waiting for a runway](Outputs/Heathrow.jpg)

## Limits

The data only knows what somebody heard. Out of 3,804 airports with scheduled flights, planes were heard taking off or landing at 1,045, and in Africa it was 16 out of 356. China, Russia and the oceans are mostly missing too. Every total is too low.

A low GPS score usually means jamming but it can have other causes. Paths across a gap are guesses. It's also a single Monday, four days before Christmas, so it isn't an average day.

Private and military aircraft are left out, and so is any owner who has asked trackers not to show them. The tables have no registrations or transponder codes.

## Files

- `docs/` is the page. It has no build step and no libraries.
- `Code/` has the scripts, in the order `Run.sh` calls them.
- `Sql/` has the queries and `Outputs/` has their answers.
- `Data/` has the tables the queries use.
- `Code/Check.py` works out every number on the page again and compares it with the text.

## Running it

```
pip install duckdb numpy pandas pyarrow numba scipy orjson h3 opencv-python
python3 Code/RunSql.py     # only the queries
sh Run.sh                  # everything from the raw files, about 7 GB to download
```

The code is under the MIT license. `Data/` and `docs/Data/` are made from adsb.lol's data, so they're under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
