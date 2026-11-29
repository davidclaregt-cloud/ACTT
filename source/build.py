from pathlib import Path
import base64
import io
import json
from PIL import Image

root = Path(__file__).parent
output = root.parent / 'outputs'
output.mkdir(exist_ok=True)
floor_data = {}
boundaries = {}
for line in (root/'office_boundaries.txt').read_text().splitlines():
    if line and not line.startswith('#'):
        office_id, points = line.split(maxsplit=1)
        boundaries[office_id] = points
for n, regions in enumerate(json.loads((root/'office_regions.json').read_text()),1):
    letter = 'AB'[n-1]
    source = json.loads((root/f'shapes{n}.json').read_text())
    rooms = []
    for j, region in enumerate(regions,1):
        office_id = f'{letter}-{j:02}'
        if office_id in ('A-08','A-10'):
            continue
        rooms.append({'id':office_id, 'points':boundaries[office_id],
                      'center':source[str(region)]['c']})
    image = Image.open(root/f'art{n}.png').convert('L')
    image = image.point(lambda x:255-(255-x)*1.35 if x>200 else .65*x+51)
    buffer=io.BytesIO()
    image.save(buffer,format='WEBP',lossless=True,method=5)
    floor_data[letter]={
      'rooms':rooms,'image':'data:image/webp;base64,'+base64.b64encode(buffer.getvalue()).decode(),
      'common':([[510,369,'Lobby'],[300,253,'Training'],[695,258,'Meeting'],[288,575,'Lounge']]
                if n==1 else [[555,349,'Lobby'],[709,227,'Meeting'],[560,645,'Meeting'],[480,608,'Lounge']])
    }
text = (root/'interface.html').read_text(encoding='utf-8')
palette = json.loads((root/'colors.json').read_text())
text = text.replace('/*PALETTE_CSS*/',';'.join('--'+key+':#'+value for key,value in palette.items()))
text = text.replace('/*PALETTE_JSON*/',json.dumps(palette))
for key, value in [('/*ZIPLIB*/',(root/'jszip.min.js').read_text(encoding='utf-8')),
                   ('/*PLANS*/',json.dumps(floor_data,separators=(',',':'))),
                   ('/*WORKBOOK*/',(root/'workbook.js').read_text(encoding='utf-8')),
                   ('/*TOURCSS*/',(root/'tours.css').read_text(encoding='utf-8')),
                   ('/*TOURS*/',(root/'tours.js').read_text(encoding='utf-8')),
                   ('/*TESTSQUARE*/',(root/'test-square.js').read_text(encoding='utf-8')),
                   ('/*APP*/',(root/'app.js').read_text(encoding='utf-8')),
                   ('/*LIVE*/',(root/'live-workbook.js').read_text(encoding='utf-8'))]:
    text=text.replace(key,value)
(output/'SSA-Floorplan-Shading.html').write_text(text, encoding='utf-8')
