"""Reconcile the 1440 px browser downloads and write their local verification record."""
import csv
import json
from hashlib import sha256
from pathlib import Path
from xml.etree.ElementTree import fromstring
from zipfile import ZipFile

from docx import Document
from openpyxl import load_workbook
from pypdf import PdfReader

import report_inspect
import review_exports


def main():
    path = Path('output/samples')
    report_inspect.check(path/'G08.zip')
    review_exports.check(path/'G08.zip')
    data = json.loads((path/'G08.json').read_text(encoding='utf-8'))
    run = data['run']
    run_id = run['runId']
    des = run['des']
    replay = json.loads((path/'replay.json').read_text(encoding='utf-8'))['run']
    assert run_id != replay['runId'] and run['inputHash'] == replay['inputHash']
    assert des['metrics'] == replay['des']['metrics']
    info = dict(runId=run_id, inputHash=run['inputHash'], engineVersion=run['engineVersion'],
                rows={}, sha256={}, pdfPages={}, traceSteps=len(run['trace']))
    with ZipFile(path/'G08.zip') as package:
        manifest = json.loads(package.read('manifest.json'))
        assert manifest['runId'] == run_id
        info['manifestEntries'] = len(manifest['files'])
        assert json.loads(package.read('QA2-'+run_id+'.json')) == data
        assert package.read('AI-redacted.md') == (path/'AI.md').read_bytes()
    for name in ('G08.pdf', 'G08-summary.pdf', 'G08-summary-en.pdf'):
        pdf = PdfReader(path/name)
        assert all(run_id in page.extract_text() for page in pdf.pages)
        info['pdfPages'][name] = len(pdf.pages)
        for page in pdf.pages:
            for resource in page['/Resources']['/Font'].get_object().values():
                font = resource.get_object()
                face = font['/DescendantFonts'][0].get_object() if '/DescendantFonts' in font else font
                descriptor = face['/FontDescriptor'].get_object()
                assert any(key.startswith('/FontFile') for key in descriptor), face['/BaseFont']
        # The short example should keep the reference table together on its final page.
        if 'summary' in name:
            ending = pdf.pages[-1].extract_text()
            assert 'TxDOT' in ending and 'QA2 DES' in ending
    with ZipFile(path/'G08.docx') as word:
        assert any(n.endswith('.odttf') and len(word.read(n))>0 for n in word.namelist())
    doc = Document(path/'G08.docx')
    assert run_id in doc.sections[0].header.paragraphs[0].text
    info['docxTables'] = len(doc.tables)
    book = load_workbook(path/'G08.xlsx', read_only=True)
    assert book['Run Metadata']['B2'].value == run_id
    assert book['Formula Checks']['C4'].data_type == 'f'
    for tab,key in [('Vehicle Records','vehicles'),('Events','events'),('Queue History','history'),
                    ('Spillback Events','intervals')]:
        assert book[tab].max_row == len(des[key])+1
        info['rows'][tab] = len(des[key])
    assert book['Period Results'].max_row == 5
    assert book['CalculationSteps'].max_row == info['traceSteps']+1
    info['sheets'] = len(book.sheetnames)
    book.close()
    assert run_id in ''.join(fromstring((path/'G08.svg').read_bytes()).itertext())
    with (path/'G08.csv').open(encoding='utf-8-sig', newline='') as stream:
        records = list(csv.DictReader(stream))
    assert len(records) == 300 and all(r['runId'] == run_id for r in records)
    for name in ['AI.md','Examples.json','replay.json','G08-summary.pdf','G08-summary-en.pdf'] + [
            'G08.'+ext for ext in ('csv','docx','json','md','pdf','png','svg','xlsx','zip')]:
        info['sha256'][name] = sha256((path/name).read_bytes()).hexdigest()
    (path/'verification.json').write_text(json.dumps(info, indent=2)+'\n', encoding='utf-8')
    print(run_id, info['pdfPages'], 'UI sample verified')


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Python assertions must be enabled')
    main()
