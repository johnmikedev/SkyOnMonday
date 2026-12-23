#!/bin/sh
# Downloads the raw files into Raw/. The two days of tracks are about 7 GB.
set -e
mkdir -p Raw Work && cd Raw
for d in "eve 2026.12.20" "day 2026.12.21"; do
  set -- $d; b=https://github.com/adsblol/globe_history_2026/releases/download/v$2-planes-readsb-prod-0/v$2-planes-readsb-prod-0.tar
  for part in aa ab; do curl -L -C - --retry 5 -o $1.$part $b.$part; done
done
curl -L -o airports.csv https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
curl -L -o runways.csv https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/runways.csv
curl -L -o routes.json https://raw.githubusercontent.com/Jonty/airline-route-data/main/airline_routes.json
curl -L -o land-50m.json https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-50m.json
[ -d VRS ] || git clone --depth 1 https://github.com/vradarserver/standing-data VRS
