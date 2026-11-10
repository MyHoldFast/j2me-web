import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JAR = ROOT / "大宋豪侠2之武魂醒觉.jar"
DECRYPT = ROOT / "tools/dasong/resource-decrypt.py"
TOOL = ROOT / "tools/dasong/map-catalog.py"


class MapCatalogTest(unittest.TestCase):
    def test_catalogs_decrypted_map_headers_and_tij_grid(self):
        with tempfile.TemporaryDirectory() as tmp:
            resources = Path(tmp) / "resources"
            output = Path(tmp) / "maps.json"
            subprocess.run([sys.executable, str(DECRYPT), str(JAR), "--output", str(resources), "--paths", "d/0.dat,d/0.tij"], check=True)
            subprocess.run([sys.executable, str(TOOL), str(resources), "--output", str(output)], check=True)
            data = json.loads(output.read_text())
        self.assertEqual(data["maps"][0]["id"], 0)
        self.assertGreater(data["maps"][0]["width"], 0)
        self.assertGreater(data["maps"][0]["height"], 0)
        self.assertEqual(data["maps"][0]["cellBytes"], 4)


if __name__ == "__main__":
    unittest.main()
