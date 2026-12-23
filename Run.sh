#!/bin/sh
# Everything, in order. Takes about 15 minutes on two cores once the files are downloaded.
set -e
sh Code/Get.sh
python3 Code/Extract.py eve
python3 Code/Extract.py day
sh Rest.sh
