"""Extract retained PDF text; pass a private PyMuPDF module directory, not a live data provider."""
import argparse,pathlib,sys
parser=argparse.ArgumentParser()
parser.add_argument('--reader',required=True,help='Private directory containing PyMuPDF 1.26.7')
parser.add_argument('--reports',default='web/public/research/cotton-forecast')
args=parser.parse_args()
sys.path.insert(0,args.reader)
import pymupdf
base=pathlib.Path(args.reports)
for month in ['november','december']:
    doc=pymupdf.open(base/f'cotton-{month}-2026.pdf')
    if f'{month.title()} 2026' not in doc[0].get_text():
        raise ValueError(f'Unexpected report edition: {month}')
    text='\n'.join(f'PAGE {i+1}\n'+p.get_text(sort=True) for i,p in enumerate(doc))
    (base/f'cotton-{month}-2026.txt').write_text(text,encoding='utf8')
    print(f'Extracted retained {month} report: {len(doc)} pages')
