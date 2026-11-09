import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JAR = ROOT / "大宋豪侠2之武魂醒觉.jar"
INDEXER = ROOT / "tools/dasong/class-index.py"
TOOL = ROOT / "tools/dasong/protocol_candidates.py"


class ProtocolCandidatesTest(unittest.TestCase):
    def test_finds_login_and_game_command_candidates(self):
        with tempfile.TemporaryDirectory() as tmp:
            index = Path(tmp) / "index.json"
            output = Path(tmp) / "candidates.json"
            subprocess.run([sys.executable, str(INDEXER), str(JAR), "--output", str(index)], check=True)
            subprocess.run([sys.executable, str(TOOL), str(index), "--output", str(output)], check=True)
            data = json.loads(output.read_text())
        self.assertTrue(any(item["class"] == "O0O0OO.class" and item["method"] == "OO0OO0" for item in data["requestCandidates"]))
        self.assertGreater(len(data["outboundQueueWriters"]), 0)
        self.assertTrue(any(item["class"] == "O0OO0O.class" and "<r>walk" in item["literals"] for item in data["requestCandidates"]))
        self.assertTrue(any(item["class"] == "O0OOOO.class" and item["method"] == "OOOOO" for item in data["responseConsumers"]))


if __name__ == "__main__":
    unittest.main()
