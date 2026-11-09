import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JAR = ROOT / "大宋豪侠2之武魂醒觉.jar"
TOOL = Path(__file__).with_name("resource-catalog.py")


class ResourceCatalogTest(unittest.TestCase):
    def test_catalogs_formats_and_encoding_candidates(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "resource-catalog.json"
            subprocess.run([sys.executable, str(TOOL), str(JAR), "--output", str(output)], check=True)
            data = json.loads(output.read_text())
        self.assertEqual(data["counts"][".dat"], 100)
        self.assertEqual(data["counts"][".img"], 240)
        self.assertIn("gb18030", data["encodingCandidates"])
        self.assertTrue(any(item["path"] == "t/list.dat" for item in data["resources"]))


if __name__ == "__main__":
    unittest.main()
