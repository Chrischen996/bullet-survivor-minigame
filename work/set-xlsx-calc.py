import os
import sys
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

path = sys.argv[1]
calc = b'<x:calcPr calcId="191029" calcMode="autoNoTable" fullCalcOnLoad="1" forceFullCalc="1" iterate="1" iterateCount="100" iterateDelta="0.001"/>'

with ZipFile(path, 'r') as source:
    items = [(info, source.read(info.filename)) for info in source.infolist()]

handle, temp_path = tempfile.mkstemp(suffix='.xlsx', dir=os.path.dirname(path))
os.close(handle)
try:
    with ZipFile(temp_path, 'w', ZIP_DEFLATED) as target:
        for info, data in items:
            if info.filename == 'xl/workbook.xml':
                marker = b'</x:workbook>'
                if b'<x:calcPr' not in data and marker in data:
                    data = data.replace(marker, calc + marker)
            target.writestr(info, data)
    os.replace(temp_path, path)
finally:
    if os.path.exists(temp_path):
        os.remove(temp_path)
