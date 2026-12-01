"""PDFium is not thread-safe: concurrent first renders used to crash the server process (QA, wave 3).
Every render must go through the process-wide lock and land atomically."""
import gc, io, threading
from concurrent.futures import ThreadPoolExecutor
import pytest
from PIL import Image
from conftest import TAO, make_pdf
from test_uploads import upload
from app import pdf
from app.db import file_store


def _valid_png(data: bytes) -> bool:
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        return False
    Image.open(io.BytesIO(data)).verify()
    return True


def test_concurrent_page_requests_all_return_valid_pngs(client):
    u = upload(client, pdf=make_pdf(8)).json()
    urls = [f"/api/v1/uploads/{u['id']}/pages/{n}.png" for n in range(3, 9) for _ in range(3)]       # 18 requests, 6 pages
    barrier = threading.Barrier(len(urls))

    def get(url):
        barrier.wait()
        return client.get(url, headers=TAO)

    with ThreadPoolExecutor(max_workers=len(urls)) as ex:
        responses = list(ex.map(get, urls))
    assert [r.status_code for r in responses] == [200] * len(urls)
    assert all(_valid_png(r.content) for r in responses)
    pages = file_store() / "uploads" / u["id"] / "pages" / "110"                                         # default dpi
    assert sorted(p.name for p in pages.iterdir()) == [f"{n}.png" for n in range(3, 9)]                  # no temp files left
    assert client.get("/api/v1/health").status_code == 200


def test_render_function_from_many_threads(tmp_path):
    src = tmp_path / "source.pdf"; src.write_bytes(make_pdf(6))
    jobs = [(n, tmp_path / "pages" / f"{n}.png") for n in range(1, 7) for _ in range(4)] + [(None, None)] * 8
    barrier = threading.Barrier(len(jobs))

    def work(job):
        n, dest = job
        barrier.wait()
        if n is None:                               # page counting runs under the same lock
            return pdf.page_count(src.read_bytes())
        return pdf.render_page(src, n, dest, 110).read_bytes()

    with ThreadPoolExecutor(max_workers=len(jobs)) as ex:
        out = list(ex.map(work, jobs))
    assert out[-8:] == [6] * 8
    assert all(_valid_png(b) for b in out[:-8])
    assert sorted(p.name for p in (tmp_path / "pages").iterdir()) == [f"{n}.png" for n in range(1, 7)]


def test_failed_render_leaves_no_temp_file(tmp_path):
    src = tmp_path / "source.pdf"; src.write_bytes(make_pdf(1))
    try:
        pdf.render_page(src, 5, tmp_path / "pages" / "5.png", 110)
    except Exception:
        pass
    assert list((tmp_path / "pages").iterdir()) == []


def test_concurrent_requests_at_mixed_dpi_each_get_their_own_image(client):
    u = upload(client, pdf=make_pdf(2)).json()
    urls = [f"/api/v1/uploads/{u['id']}/pages/{n}.png?dpi={d}" for n in (1, 2) for d in (110, 200, 300) for _ in range(3)]
    barrier = threading.Barrier(len(urls))

    def get(url):
        barrier.wait()
        return url, client.get(url, headers=TAO)

    with ThreadPoolExecutor(max_workers=len(urls)) as ex:
        responses = list(ex.map(get, urls))
    assert all(r.status_code == 200 and _valid_png(r.content) for _, r in responses)
    for url, r in responses:
        dpi = int(url.rsplit("=", 1)[1])
        assert abs(Image.open(io.BytesIO(r.content)).width - 612 * dpi / 72) <= 1
    pages = file_store() / "uploads" / u["id"] / "pages"
    assert sorted(p.name for p in pages.iterdir()) == ["110", "200", "300"]
    for d in ("110", "200", "300"):
        assert sorted(p.name for p in (pages / d).iterdir()) == ["1.png", "2.png"]


# ---------- wave G: PDFium object lifetime (every close explicit, inside the lock, on every path) ----------

def test_same_and_different_pages_from_many_threads_every_call_renders(tmp_path):
    """Each job has its own destination, so all 48 calls reach PDFium: 6 pages x 8 threads each, plus page counts."""
    data = make_pdf(6)
    src = tmp_path / "source.pdf"; src.write_bytes(data)
    jobs = [(n, tmp_path / f"t{t}" / f"{n}.png") for t in range(8) for n in range(1, 7)] + [(None, None)] * 8
    barrier = threading.Barrier(len(jobs))

    def work(job):
        n, dest = job
        barrier.wait()
        if n is None:
            return pdf.page_count(data)
        return pdf.render_page(src, n, dest, 110).read_bytes()

    with ThreadPoolExecutor(max_workers=len(jobs)) as ex:
        out = list(ex.map(work, jobs))
    assert out[-8:] == [6] * 8
    assert all(_valid_png(b) for b in out[:-8])
    assert {Image.open(io.BytesIO(b)).size for b in out[:-8]} == {(935, 1210)}          # 612 x 792 pt at 110 dpi
    for t in range(8):
        assert sorted(p.name for p in (tmp_path / f"t{t}").iterdir()) == [f"{n}.png" for n in range(1, 7)]     # no temp files
    assert not pdf.PDFIUM_LOCK.locked()


def test_bad_pdf_raises_cleanly_and_a_later_render_still_works(tmp_path):
    bad = tmp_path / "bad.pdf"; bad.write_bytes(b"%PDF-1.7\nthis is not a pdf body\n%%EOF\n")
    good = tmp_path / "good.pdf"; good.write_bytes(make_pdf(2))
    for _ in range(3):
        with pytest.raises(Exception):
            pdf.render_page(bad, 1, tmp_path / "bad" / "1.png", 110)
        with pytest.raises(Exception):
            pdf.page_count(bad.read_bytes())
        with pytest.raises(Exception):
            pdf.page_count(b"not a pdf")
        with pytest.raises(Exception):
            pdf.render_page(good, 9, tmp_path / "good" / "9.png", 110)        # a page the document does not have
        assert not pdf.PDFIUM_LOCK.locked()
    assert list((tmp_path / "bad").iterdir()) == [] and list((tmp_path / "good").iterdir()) == []
    assert _valid_png(pdf.render_page(good, 2, tmp_path / "good" / "2.png", 110).read_bytes())
    assert pdf.page_count(good.read_bytes()) == 2


def test_bad_pdf_among_concurrent_good_renders(tmp_path):
    bad = tmp_path / "bad.pdf"; bad.write_bytes(b"%PDF-1.7\nnope")
    good = tmp_path / "good.pdf"; good.write_bytes(make_pdf(4))
    jobs = ([(good, n, tmp_path / f"g{t}" / f"{n}.png") for t in range(4) for n in range(1, 5)]
            + [(bad, 1, tmp_path / f"b{t}" / "1.png") for t in range(8)])
    barrier = threading.Barrier(len(jobs))

    def work(job):
        barrier.wait()
        try:
            return pdf.render_page(*job, 110).read_bytes()
        except Exception as e:
            return e

    with ThreadPoolExecutor(max_workers=len(jobs)) as ex:
        out = list(ex.map(work, jobs))
    assert all(_valid_png(b) for b in out[:16])
    assert all(isinstance(e, Exception) for e in out[16:])
    assert all(list((tmp_path / f"b{t}").iterdir()) == [] for t in range(8))


def test_every_pdfium_close_is_explicit_and_inside_the_lock(tmp_path, monkeypatch):
    """PDFium frees (document, page, bitmap) are recorded with the state of the lock. After each call returns, the frees
    for that call have all happened, with the lock held, and a garbage collection afterwards frees nothing more: no
    PDFium object is left for the collector to close on another thread."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    src = tmp_path / "source.pdf"; src.write_bytes(make_pdf(2))
    bad = tmp_path / "bad.pdf"; bad.write_bytes(b"%PDF-1.7\nnope")
    while gc.collect():                                 # the documents make_pdf left unclosed are freed before recording starts
        pass                                            # (a page's finalizer holds its document: that takes two passes)
    calls = []
    for name in ("FPDF_CloseDocument", "FPDF_ClosePage", "FPDFBitmap_Destroy"):
        def wrapper(*a, _real=getattr(raw, name), _name=name):
            calls.append((_name, pdf.PDFIUM_LOCK.locked()))
            return _real(*a)
        monkeypatch.setattr(raw, name, wrapper)

    DOC, PAGE, BMP = ("FPDF_CloseDocument", True), ("FPDF_ClosePage", True), ("FPDFBitmap_Destroy", True)

    def taken():
        """The frees since the last look. pypdfium2 4.30.0 never destroys the default render's bitmap (its pixels are a
        ctypes buffer, needs_free=False), so a bitmap free is allowed, first and inside the lock, but not required."""
        got = list(calls); calls.clear()
        return got[1:] if got[:1] == [BMP] else got

    pdf.render_page(src, 1, tmp_path / "pages" / "1.png", 110)
    assert taken() == [PAGE, DOC]
    assert pdf.page_count(src.read_bytes()) == 2
    assert taken() == [DOC]
    kept = []                                           # keep each exception and its traceback alive, as a handler or a logger would
    for call in (lambda: pdf.render_page(src, 7, tmp_path / "pages" / "7.png", 110),      # no such page: the document was opened
                 lambda: pdf.render_page(bad, 1, tmp_path / "pages" / "b.png", 110),      # not a PDF: nothing was opened
                 lambda: pdf.page_count(b"not a pdf")):
        try:
            call()
        except Exception as e:
            kept.append(e)
    assert len(kept) == 3
    assert taken() == [DOC]

    def boom(self, *a, **k):                            # a failure after the bitmap exists
        raise RuntimeError("to_pil failed")
    monkeypatch.setattr(pdfium.PdfBitmap, "to_pil", boom)
    try:
        pdf.render_page(src, 2, tmp_path / "pages" / "2.png", 110)
    except RuntimeError as e:
        kept.append(e)
    assert len(kept) == 4
    assert taken() == [PAGE, DOC]
    gc.collect()
    del kept
    gc.collect()
    assert taken() == []                                # nothing was waiting for the collector
    assert sorted(p.name for p in (tmp_path / "pages").iterdir()) == ["1.png"]
