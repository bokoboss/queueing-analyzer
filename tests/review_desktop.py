"""Verify the test files re-saved or rendered by desktop Office on Windows."""
import json
import argparse
from pathlib import Path
from zipfile import ZipFile

from openpyxl import load_workbook
from pypdf import PdfReader

from review_exports import VARIANTS, check


def read_word_pdf(path, run_id, version):
    pages = PdfReader(path).pages
    assert pages, path
    text = []
    for n, page in enumerate(pages, 1):
        content = ''.join(page.extract_text().split())
        assert f'QUEUEINGANALYZER/{version}' in content, (path, n)
        assert run_id in content, (path, n)
        footer = f'FIELDVALIDATIONPENDING/{n}/{len(pages)}'
        assert footer in content, (path, n)
        assert '\ufffd' not in content, (path, n, 'replacement character')
        text.append(content)
    if path.stem in ('critical', 'unstable'):
        assert 'NO_STEADY_STATE' in ''.join(text)
    if path.stem == 'G08':
        for value in ('27', '48', '18', '30', '840'):
            assert value in text[0], (path, value)
    if path.stem == 'decimal':
        for value in ('14.667', '96', '45'):
            assert value in text[0], (path, value)
    return len(pages)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--ui', action='store_true', help='check the separate UI sample')
    ui = parser.parse_args().ui
    root = Path('tmp/ms-ui' if ui else 'tmp/ms-office')
    folder = Path('output/samples' if ui else 'output/report-checks')
    cases = ('G08',) if ui else VARIANTS
    total_pages = rows = 0
    for case in cases:
        source = folder / (case + '.zip')
        xlsx = root / (case + '.xlsx')
        check(source, xlsx)
        with ZipFile(source) as package:
            manifest = json.loads(package.read('manifest.json'))
            run_id = manifest['runId']
            version = json.loads(package.read('QA2-' + run_id + '.json'))['run']['engineVersion']
        book = load_workbook(xlsx, read_only=True, data_only=False)
        try:
            checks = list(book['Formula Checks'].values)[1:]
            assert all(str(x).startswith('=') for row in checks for x in row[2:4])
            rows += len(checks)
        finally:
            book.close()
        count = read_word_pdf(root / (case + '.pdf'), run_id, version)
        total_pages += count
        print(case, count, 'Word pages verified')
    print(len(cases), 'cases,', rows, 'check rows,', total_pages, 'Word pages')


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Python assertions must be enabled')
    main()
