#!/usr/bin/env python3
"""从安卓移植包（DGWZGLGW…apk）抽取 J2ME 资源帧。

背景（逆向结论）：
  APK 的 assets/ani/<id> 是 OLE 复合文档（CFB），每个容器里是同一套资源
  的若干帧，每帧 = 12 字节头（u32 12, u32 1, u32 长度）+ 原始 JPEG/PNG。
  Catalog 流给出“流序号 → 原始资源名”（如 7088.png），资源名就是 J2ME
  服务端按 &spx=/&i=/&fra= 下发的 image id。
  assets/m/5k、m/6k、assets/ani/spr/* 与 J2ME JAR 字节级一致，无需重复抽取。

用法：
  python3 -I tools/extract-apk-frames.py <apk> <outdir>
输出：
  <outdir>/ani/<container>/<name>            原始帧（.jpg/.png/.bin）
  <outdir>/ani/<container>/png/<stem>.png    用 sips 转好的 PNG（macOS）
  <outdir>/audio/<name>.ogg                  res/raw 音频
  <outdir>/manifest.json                     容器 → 帧清单
"""
import json
import os
import struct
import subprocess
import sys

CFB_MAGIC = bytes.fromhex('d0cf11e0a1b11ae1')


def zip_names(apk):
    out = subprocess.check_output(['unzip', '-Z1', apk])
    return [n for n in out.decode('utf-8', 'replace').splitlines() if n]


def zip_read(apk, name):
    return subprocess.check_output(['unzip', '-p', apk, name])


class Cfb:
    def __init__(self, data):
        self.d = data
        if data[:8] != CFB_MAGIC:
            raise ValueError('not a CFB container')
        self.ss = 1 << struct.unpack_from('<H', data, 0x1e)[0]
        self.mss = 1 << struct.unpack_from('<H', data, 0x20)[0]
        nfat = struct.unpack_from('<I', data, 0x2c)[0]
        dir_start = struct.unpack_from('<I', data, 0x30)[0]
        self.cutoff = struct.unpack_from('<I', data, 0x38)[0]
        mf_start = struct.unpack_from('<I', data, 0x3c)[0]
        difat_start = struct.unpack_from('<I', data, 0x44)[0]
        ndifat = struct.unpack_from('<I', data, 0x48)[0]
        difat = list(struct.unpack_from('<109I', data, 0x4c))
        s = difat_start
        for _ in range(ndifat):
            if s >= 0xFFFFFFFA:
                break
            vals = struct.unpack_from('<%dI' % (self.ss // 4), data, 512 + s * self.ss)
            difat += list(vals[:-1])
            s = vals[-1]
        fat = []
        for fs in difat[:nfat]:
            if fs >= 0xFFFFFFFA:
                continue
            fat += list(struct.unpack_from('<%dI' % (self.ss // 4), data, 512 + fs * self.ss))
        self.fat = fat
        self.raw_dir = b''.join(self._sec(x) for x in self._chain(dir_start))
        self.entries = []
        for i in range(len(self.raw_dir) // 128):
            e = self.raw_dir[i * 128:(i + 1) * 128]
            nlen = struct.unpack_from('<H', e, 0x40)[0]
            name = e[:max(0, nlen - 2)].decode('utf-16le', 'replace') if nlen >= 2 else ''
            self.entries.append(dict(
                name=name, type=e[0x42],
                start=struct.unpack_from('<I', e, 0x74)[0],
                size=struct.unpack_from('<Q', e, 0x78)[0],
            ))
        root = self.entries[0]
        self.mini = (b''.join(self._sec(x) for x in self._chain(root['start']))
                     if root['start'] < 0xFFFFFFFA else b'')
        self.mfat = []
        if mf_start < 0xFFFFFFFA:
            mf = b''.join(self._sec(x) for x in self._chain(mf_start))
            self.mfat = list(struct.unpack_from('<%dI' % (len(mf) // 4), mf, 0))

    def _chain(self, start):
        out, x = [], start
        while x < 0xFFFFFFFA and len(out) < len(self.fat) + 4:
            out.append(x)
            x = self.fat[x] if x < len(self.fat) else 0xFFFFFFFA
        return out

    def _sec(self, n):
        return self.d[512 + n * self.ss:512 + (n + 1) * self.ss]

    def stream(self, e):
        if e['size'] >= self.cutoff:
            return b''.join(self._sec(x) for x in self._chain(e['start']))[:e['size']]
        out, x = b'', e['start']
        while x < 0xFFFFFFFA:
            out += self.mini[x * self.mss:(x + 1) * self.mss]
            x = self.mfat[x] if x < len(self.mfat) else 0xFFFFFFFA
        return out[:e['size']]

    def catalog(self):
        """Catalog 流：16 字节头 + 36 字节条目（size, index, 8 字节常量, 16 字节 UTF-16 名, 4 字节 pad）。"""
        cat = next((e for e in self.entries if e['name'] == 'Catalog'), None)
        if cat is None:
            return {}
        b = self.stream(cat)
        count = struct.unpack_from('<I', b, 4)[0]
        mapping = {}
        for i in range(count):
            off = 16 + i * 36
            if off + 36 > len(b):
                break
            _size, idx = struct.unpack_from('<II', b, off)
            name = b[off + 16:off + 32].decode('utf-16le', 'replace').rstrip('\x00')
            mapping[idx] = name
        return mapping

    def frames(self):
        """返回 [(序号, 名字, 载荷字节)]；载荷已去掉 12 字节头。"""
        cat = self.catalog()
        out = []
        for e in self.entries:
            if e['type'] != 2 or e['name'] == 'Catalog':
                continue
            try:
                idx = int(e['name'])
            except ValueError:
                continue
            b = self.stream(e)
            body = b
            if len(b) >= 12:
                a, c, ln = struct.unpack_from('<III', b, 0)
                if a == 12 and c == 1 and 12 + ln <= len(b):
                    body = b[12:12 + ln]
            name = cat.get(idx) or e['name']
            out.append((idx, name, body))
        return out


def sniff(body):
    if body[:8] == b'\x89PNG\r\n\x1a\n':
        return 'png'
    if body[:3] == b'\xff\xd8\xff':
        return 'jpg'
    return 'bin'


def convert_to_png(src, dst):
    if sys.platform != 'darwin':
        return False
    try:
        subprocess.run(['sips', '-s', 'format', 'png', src, '--out', dst],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except Exception:
        return False


def main():
    if len(sys.argv) != 3:
        print(__doc__.strip().splitlines()[0])
        print('usage: python3 -I tools/extract-apk-frames.py <apk> <outdir>')
        return 1
    apk, outdir = sys.argv[1], sys.argv[2]
    names = zip_names(apk)
    manifest = {'apk': os.path.basename(apk), 'containers': {}, 'audio': []}

    for name in names:
        parts = name.split('/')
        if len(parts) == 3 and parts[0] == 'assets' and parts[1] == 'ani' and parts[2].isdigit():
            cid = parts[2]
            try:
                cfb = Cfb(zip_read(apk, name))
                frames = cfb.frames()
            except Exception as exc:  # noqa: BLE001
                print('skip %s: %s' % (name, exc))
                continue
            cdir = os.path.join(outdir, 'ani', cid)
            pdir = os.path.join(cdir, 'png')
            os.makedirs(cdir, exist_ok=True)
            rows = []
            for idx, fname, body in frames:
                kind = sniff(body)
                stem = fname.rsplit('.', 1)[0]
                ext = kind if kind in ('png', 'jpg') else 'bin'
                path = os.path.join(cdir, '%s.%s' % (stem, ext))
                with open(path, 'wb') as fh:
                    fh.write(body)
                png = None
                if kind == 'png':
                    png = path
                elif kind == 'jpg':
                    os.makedirs(pdir, exist_ok=True)
                    dst = os.path.join(pdir, stem + '.png')
                    if convert_to_png(path, dst):
                        png = dst
                rows.append({'index': idx, 'name': fname, 'kind': kind,
                             'bytes': len(body), 'png': png})
            manifest['containers'][cid] = rows
            print('ani/%s: %d 帧' % (cid, len(rows)))

        elif name.startswith('res/raw/') and name.endswith('.ogg'):
            adir = os.path.join(outdir, 'audio')
            os.makedirs(adir, exist_ok=True)
            dst = os.path.join(adir, os.path.basename(name))
            with open(dst, 'wb') as fh:
                fh.write(zip_read(apk, name))
            manifest['audio'].append(os.path.basename(name))
            print('audio:', os.path.basename(name))

    os.makedirs(outdir, exist_ok=True)
    with open(os.path.join(outdir, 'manifest.json'), 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    print('done ->', outdir)
    return 0


if __name__ == '__main__':
    sys.exit(main())
