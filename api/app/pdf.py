"""Every PDFium call in the API goes through here. PDFium is not thread-safe, and FastAPI runs sync routes on a thread
pool: concurrent renders crashed the uvicorn process with no log line (QA, wave 3). One process-wide lock serialises
every open, render and save. Rendered pages are written to a temp file in the same folder and moved into place with
os.replace, so concurrent requests for one page never serve a half-written PNG.

Object lifetime (pypdfium2 4.30.0, internal/bases.py): PdfDocument and PdfPage each carry a weakref.finalize that calls
PDFium (FPDF_CloseDocument, FPDF_ClosePage) when the Python object is collected, on whichever thread drops the last
reference or runs the garbage collector; both hold a reference to themselves, so only the collector frees one that was
not closed. A PdfBitmap whose pixels PDFium allocated carries one too (FPDFBitmap_Destroy); the default render uses a
ctypes buffer and has none. Nothing here is left to the collector: each object is held in a named variable and closed
in `finally`, inside the lock, bitmap then page then document; the PIL image is a copy that owns its pixels (to_pil
shares the bitmap's buffer for some formats); and on the exception path the traceback's frames are cleared before the
lock is released, so no frame keeps a PDFium object alive past it."""
import os, pathlib, tempfile, threading, traceback

PDFIUM_LOCK = threading.Lock()


def _close_all(*objs) -> None:
    """Close each PDFium object that was created, in the order given (children first). Call with PDFIUM_LOCK held.
    A close that raises does not stop the others; the first such error is raised once all have been tried."""
    first = None
    for obj in objs:
        if obj is None:
            continue
        try:
            obj.close()
        except Exception as e:
            first = first or e
    if first is not None:
        raise first


def page_count(data: bytes) -> int:
    """Raises on anything that is not a readable PDF."""
    import pypdfium2 as pdfium
    with PDFIUM_LOCK:
        doc = None
        try:
            doc = pdfium.PdfDocument(data)
            return len(doc)
        except BaseException as e:
            traceback.clear_frames(e.__traceback__)   # still inside the lock: drop what the failed frames hold
            raise
        finally:
            _close_all(doc)


def render_page(src: pathlib.Path, n: int, dest: pathlib.Path, dpi: int) -> pathlib.Path:
    """Render page n (1-based) of src to dest as PNG, unless dest already exists. Safe to call from many threads."""
    if dest.exists():
        return dest
    import pypdfium2 as pdfium
    dest.parent.mkdir(parents=True, exist_ok=True)
    with PDFIUM_LOCK:
        if dest.exists():                         # another thread rendered it while we waited
            return dest
        fd, tmp = tempfile.mkstemp(prefix=f".{dest.stem}-", suffix=".png.tmp", dir=dest.parent)
        fh = os.fdopen(fd, "wb")
        try:
            doc = page = bitmap = None
            try:
                doc = pdfium.PdfDocument(str(src))
                page = doc[n - 1]
                bitmap = page.render(scale=dpi / 72)
                image = bitmap.to_pil().copy()    # own pixels: the bitmap is closed below, before the PNG is written
            finally:
                _close_all(bitmap, page, doc)
            with fh:
                image.save(fh, format="PNG")
            os.replace(tmp, dest)
        except BaseException as e:
            traceback.clear_frames(e.__traceback__)   # still inside the lock: drop what the failed frames hold
            fh.close()                            # Windows cannot unlink an open file
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise
    return dest
