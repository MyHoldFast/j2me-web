import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JAR = ROOT / '大宋豪侠2之武魂醒觉.jar'

class SpriteCatalogTest(unittest.TestCase):
    def test_catalogs_spt_and_img_headers(self):
        with tempfile.TemporaryDirectory() as tmp:
            resources = Path(tmp) / 'resources'; output = Path(tmp) / 'sprites.json'
            (resources / 'c').mkdir(parents=True)
            with (resources / 'c/1.spt').open('wb') as target:
                subprocess.run(['unzip', '-p', str(JAR), 'c/1.spt'], stdout=target, check=True)
            with (resources / 'c/1.img').open('wb') as target:
                subprocess.run(['unzip', '-p', str(JAR), 'c/1.img'], stdout=target, check=True)
            subprocess.run([sys.executable, str(ROOT / 'tools/dasong/sprite-catalog.py'), str(resources), '--output', str(output)], check=True)
            data = json.loads(output.read_text())
        self.assertEqual({record['type'] for record in data['records']}, {'spt', 'img'})
        self.assertGreater(data['records'][0]['fileBytes'], 0)

if __name__ == '__main__': unittest.main()
