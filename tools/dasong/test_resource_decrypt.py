import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JAR = ROOT / "大宋豪侠2之武魂醒觉.jar"
TOOL = ROOT / "tools/dasong/resource-decrypt.py"


class ResourceDecryptTest(unittest.TestCase):
    def test_decrypts_t_list_and_preserves_original_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "resources"
            subprocess.run([sys.executable, str(TOOL), str(JAR), "--output", str(output), "--paths", "t/list.dat,csys/ver.dat"], check=True)
            self.assertTrue((output / "t/list.dat").exists())
            self.assertTrue((output / "csys/ver.dat").exists())
            self.assertGreater((output / "t/list.dat").stat().st_size, 0)
        with zipfile.ZipFile(JAR) as archive:
            self.assertEqual(len(archive.namelist()), 506)


if __name__ == "__main__":
    unittest.main()
