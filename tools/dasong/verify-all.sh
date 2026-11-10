#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$ROOT"
npm test --prefix dasong-server
npm run typecheck --prefix dasong-server
python3 -m unittest tools/dasong/test_class_index.py tools/dasong/test_resource_catalog.py tools/dasong/test_protocol_candidates.py tools/dasong/test_resource_decrypt.py tools/dasong/test_map_catalog.py tools/dasong/test_sprite_catalog.py
node --test tools/dasong/analyze-jar.test.mjs
node --test tools/dasong/test_encode_bootstrap.mjs
