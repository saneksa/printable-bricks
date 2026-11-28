# Объём и габариты STL-файла (для проверки скачанного из сайта файла).
# Понимает и бинарный, и текстовый (ASCII) STL: сайт отдаёт бинарный, а настольный OpenSCAD
# без флага --export-format=binstl сохраняет текстовый.
# Запуск из папки сайта:   py tools\stl_volume.py "C:\путь\к\файлу.stl"
# Подписи в выводе латиницей, чтобы консоль Windows не превращала их в кракозябры.
import re
import struct
import sys

if len(sys.argv) != 2:
    sys.exit("Usage: py tools\\stl_volume.py file.stl")

try:
    data = open(sys.argv[1], "rb").read()
except OSError as error:
    sys.exit(f"ERROR: cannot read file: {error}")
if len(data) < 84:
    sys.exit("ERROR: file is too short, this is not an STL")

triangles = []
if data.lstrip()[:5].lower() == b"solid" and b"facet" in data[:2000]:
    # текстовый STL: три строки «vertex x y z» на один треугольник
    numbers = re.findall(rb"vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)", data)
    if not numbers or len(numbers) % 3:
        sys.exit("ERROR: ASCII STL is damaged: vertices do not group into triangles")
    floats = [float(value) for triple in numbers for value in triple]
    triangles = [floats[i:i + 9] for i in range(0, len(floats), 9)]
else:
    # раскладка бинарного STL: 80 байт заголовок, uint32 число треугольников, затем по 50 байт на треугольник
    count = struct.unpack_from("<I", data, 80)[0]
    if len(data) != 84 + count * 50:
        sys.exit(f"ERROR: not an STL (neither binary nor ASCII): {count} triangles in header, file size {len(data)}")
    triangles = [struct.unpack_from("<9f", data, 84 + i * 50 + 12) for i in range(count)]

volume = 0.0
mins = [1e30] * 3
maxs = [-1e30] * 3
for ax, ay, az, bx, by, bz, cx, cy, cz in triangles:
    # знакопеременная сумма тетраэдров относительно начала координат
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6
    for x, y, z in ((ax, ay, az), (bx, by, bz), (cx, cy, cz)):
        for k, value in enumerate((x, y, z)):
            mins[k] = min(mins[k], value)
            maxs[k] = max(maxs[k], value)
size = " x ".join(f"{maxs[k] - mins[k]:.2f}" for k in range(3))
print(f"triangles: {len(triangles)}")
print(f"size mm:   {size}")
print(f"volume:    {abs(volume):.0f} mm3 ({abs(volume) / 1000:.2f} cm3)")
