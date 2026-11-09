import json
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JAR = ROOT / "大宋豪侠2之武魂醒觉.jar"
TOOL = Path(__file__).with_name("class-index.py")


class ClassIndexTest(unittest.TestCase):
    def test_indexes_midlet_and_network_call_sites(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "class-index.json"
            subprocess.run(
                [sys.executable, str(TOOL), str(JAR), "--output", str(output)],
                check=True,
            )
            data = json.loads(output.read_text())
        self.assertEqual(data["classCount"], 56)
        self.assertEqual(len(data["classDetails"]), 56)
        self.assertIn("Heart.class", data["classes"])
        network = {item["class"] for item in data["networkCallSites"]}
        self.assertIn("O0OOOO.class", network)
        self.assertTrue(any("Connector" in ref for item in data["networkCallSites"] for ref in item["references"]))
        target = next(item for item in data["networkCallSites"] if item["class"] == "O0OOOO.class")
        method = next(method for method in target["methods"] if method["name"] == "O00OOO")
        self.assertIn("javax/microedition/io/Connector.open(Ljava/lang/String;IZ)Ljavax/microedition/io/Connection;", method["calls"])
        self.assertTrue(method.get("networkReferences"))
        self.assertIn("LDC:uptraffic", method["calls"])

    def test_original_jar_is_not_rewritten(self):
        with zipfile.ZipFile(JAR) as archive:
            self.assertEqual(len(archive.namelist()), 506)


if __name__ == "__main__":
    unittest.main()
