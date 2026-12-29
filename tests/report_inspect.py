"""Read back tests/report-files.mjs artifacts independently (pypdf, openpyxl and python-docx)."""
import csv
from hashlib import sha256
from io import BytesIO, StringIO
import json
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree

from docx import Document
from openpyxl import load_workbook
from pypdf import PdfReader


def check(path):
    with ZipFile(path) as package:
        manifest = json.loads(package.read("manifest.json"))
        for f in manifest["files"]:
            raw = package.read(f["name"])
            assert sha256(raw).hexdigest() == f["sha256"], f["name"]
            if f["rows"] is not None:
                rows = csv.reader(StringIO(raw.decode("utf-8-sig")))
                assert sum(1 for _ in rows) == f["rows"] + 1, f["name"]

        for method in ("FORMULA_REGISTER", "ANALYTICAL", "DES", "ENGINEERING_ASSUMPTIONS"):
            name = "docs/" + method + ".md"
            assert package.read(name).decode("utf-8").replace("\r\n", "\n") == Path(name).read_text(encoding="utf-8")
        schema = json.loads(package.read("docs/project-v2.schema.json"))
        prop = schema["properties"]["schemaVersion"]
        if "$ref" in prop:
            prop = schema["$defs"][prop["$ref"].split("/")[-1]]
        assert prop["const"] == 2
        run_id = manifest["runId"]
        stem = "QA2-" + run_id
        data = json.loads(package.read(stem + ".json"))
        run = data["run"]
        assert run["runId"] == run_id and run["inputHash"] == manifest["inputHash"]
        assert run_id in package.read(stem + ".md").decode("utf-8")
        svg = ElementTree.fromstring(package.read(stem + ".svg"))
        assert run_id in "".join(svg.itertext())
        assert package.read(stem + ".png").startswith(b"\x89PNG\r\n\x1a\n")

        pdf = PdfReader(BytesIO(package.read(stem + ".pdf")))
        pages = [p.extract_text() for p in pdf.pages]
        assert all(run_id in t for t in pages), path
        text = "".join(pages)
        docx = Document(BytesIO(package.read(stem + ".docx")))
        assert run_id in docx.sections[0].header.paragraphs[0].text
        assert len(docx.inline_shapes) > 0 and len(docx.tables) > 0
        word = "\n".join(t.text or "" for t in docx.element.body.iter() if t.tag.endswith("}t"))
        book = load_workbook(BytesIO(package.read(stem + ".xlsx")), read_only=True)
        assert book["Run Metadata"]["B2"].value == run_id
        assert book["Formula Checks"]["C2"].data_type == "f"
        if "des" in run:
            assert book["Vehicle Records"].max_row == len(run["des"]["vehicles"]) + 1
            assert book["Events"].max_row == len(run["des"]["events"]) + 1
            if path.stem == "G08":
                for value in ("1560", "840", "8100", "3560", "27", "48", "18"):
                    assert value in text and value in word, value
                assert book["Spillback Events"].max_row == 31
            if path.stem == "seeded":
                assert book["Replications"].max_row == 33
                assert "Wilson" in text and "Wilson" in word
            if path.stem == "grid":
                assert "Synthetic study criterion" in text and "Synthetic study criterion" in word
                assert book["Comparison"].max_row == 4
        elif path.stem in ("unstable","critical"):
            assert "NO_STEADY_STATE" in text and "NO_STEADY_STATE" in word
        else:
            wait = str(round(run["quick"]["Wq"]))
            assert wait in text and wait in word
        book.close()
        print(path.stem, run_id, len(pages), "PDF pages", len(docx.tables), "Word tables", len(book.sheetnames), "sheets")


if __name__ == "__main__":
    for name in ("G08", "A01", "A01-fixed", "unstable", "zero", "seeded", "grid","A02","A03","critical","warm-loss","censored","heterogeneous","imported","confirmation"):
        check(Path("output/report-checks", name + ".zip"))
