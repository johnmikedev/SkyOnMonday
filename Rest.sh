#!/bin/sh
# The steps after the raw tracks have been read.
set -e
python3 Code/Flights.py          # cut each aircraft's record into flights
python3 Code/Match.py            # find the airports at both ends
python3 Code/Tracks.py 8 4000    # thin the tracks for drawing
python3 Code/Tables.py           # small tables for the SQL
python3 Code/RunSql.py
python3 Code/Gps.py 4
python3 Code/Fastest.py
python3 Code/Circles.py
python3 Code/Export.py
python3 Code/ExportRest.py
python3 Code/Airports.py
python3 Code/Land.py
python3 Code/Story.py
python3 Code/Check.py            # compare every number on the page with the data
