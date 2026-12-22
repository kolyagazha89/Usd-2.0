"""Read the actual monochrome print output from market-print-labels-browser-qa.mjs.
Test environment only: PyMuPDF, pillow and zxing-cpp (tested with 2.3.0).
Run: python scripts/verify-market-printed-labels.py candidate-market-labels
"""
from collections import Counter
from pathlib import Path
import sys
import fitz
from PIL import Image
import zxingcpp

DIRECTORY = Path(sys.argv[1])
AUTO = 'USD-CM123456-001'
LONG = 'Z' + 'X' * 63
LINEAR = 'USD:'
QR = 'USD-MARKET-SKU:'
EAN = '4006381333931'
for name, mm, expected in [
    ('a4',(210,297),[[('Code128',LINEAR+AUTO)] * 2 + [('Code128',LINEAR+'CAP-L'),('QRCode',QR+LONG)]]),
    ('manufacturer',(210,297),[[('EAN13',EAN)]]),
    ('roll',(58,40),[[('QRCode',QR+AUTO)],[('QRCode',QR+AUTO)],[('Code128',LINEAR+'CAP-L')],[('Code128',LINEAR+'A')]]),
    ('wide',(80,40),[[('Code128',LINEAR+AUTO)],[('Code128',LINEAR+AUTO)],[('Code128',LINEAR+'CAP-L')],[('Code128',LINEAR+'A')]])
]:
    with fitz.open(DIRECTORY / (name+'.pdf')) as document:
        assert len(document) == len(expected), (name,'page count',len(document))
        for page, symbols in zip(document,expected):
            assert all(abs(n*25.4/72-size) < 0.4 for n,size in zip((page.rect.width,page.rect.height),mm)), (name,page.rect)
            text = page.get_text()
            assert 'Футболка USD' in text and 'Параметры этикетки' not in text, (name,'print-only content')
            assert ('EAN-13 производителя' in text) == (name == 'manufacturer'), (name,'printed label source')
            for dpi in [203,300]:
                raster = page.get_pixmap(dpi=dpi,colorspace=fitz.csGRAY)
                image = Image.frombytes('L',(raster.width,raster.height),raster.samples)
                decoded = [(result.format.name,result.text) for result in zxingcpp.read_barcodes(image)]
                assert Counter(decoded)==Counter(symbols),(name,page.number,dpi,decoded,symbols)
    print(f'{name}: page size, counts and all actual symbols verified at 203 and 300 dpi')
