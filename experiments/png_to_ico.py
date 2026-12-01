"""Собирает favicon.ico из PNG (формат ICO допускает PNG внутри, Vista+ / все браузеры).
Использование: python3 -I experiments/png_to_ico.py out.ico 16.png 32.png
"""
import struct, sys

out, *pngs = sys.argv[1:]
datas = [open(p, 'rb').read() for p in pngs]
header = struct.pack('<HHH', 0, 1, len(datas))
offset = 6 + 16 * len(datas)
entries = b''
for d in datas:
    w, h = struct.unpack('>II', d[16:24])
    entries += struct.pack('<BBBBHHII', w % 256, h % 256, 0, 0, 1, 32, len(d), offset)
    offset += len(d)
open(out, 'wb').write(header + entries + b''.join(datas))
