import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { readDocument } from './device-store.js';
import { Busy, Modal } from './ui.jsx';

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

function PdfPage({ pdf, page }) {
  const canvas = useRef(null);
  const [status, setStatus] = useState('loading');
  useEffect(() => {
    let active = true;
    let rendering;
    const element = canvas.current;
    async function draw() {
      const source = await pdf.getPage(page);
      if (!active) return;
      const { width, height } = source.getViewport({ scale: 1 });
      const scale = Math.min(1600 / width, 2200 / height);
      const viewport = source.getViewport({ scale });
      element.width = Math.ceil(viewport.width);
      element.height = Math.ceil(viewport.height);
      rendering = source.render({ canvas: element, viewport });
      await rendering.promise;
      if (active) setStatus('ready');
    }
    draw().catch(() => {
      if (active) setStatus('error');
    });
    return () => {
      active = false;
      rendering?.cancel();
    };
  }, [pdf, page]);

  return <>
    {status === 'loading' && <p className="ticket-status" role="status"><Busy>Loading page…</Busy></p>}
    {status === 'error' && <p className="error ticket-status" role="alert">This page could not be displayed.</p>}
    <canvas ref={canvas} hidden={status !== 'ready'} role="img" aria-label={'Ticket page ' + page} />
  </>;
}

export function TicketPreview({ file, onClose }) {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [password, setPassword] = useState(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let imageUrl;
    let pdfTask;
    async function open() {
      const blob = await readDocument(file, controller.signal);
      if (controller.signal.aborted) return;
      if (imageTypes.includes(blob.type)) {
        imageUrl = URL.createObjectURL(blob);
        setPreview({ imageUrl });
        return;
      }
      if (blob.type !== 'application/pdf') throw new Error('This ticket format cannot be displayed.');
      const [{ openPdf, PasswordResponses }, data] = await Promise.all([
        import('./ticket-pdf.js'), blob.arrayBuffer(),
      ]);
      if (controller.signal.aborted) return;
      pdfTask = openPdf(data);
      pdfTask.onPassword = (resume, reason) => {
        if (!controller.signal.aborted) {
          setPassword({ resume, wrong: reason === PasswordResponses.INCORRECT_PASSWORD });
        }
      };
      const pdf = await pdfTask.promise;
      if (!controller.signal.aborted) setPreview({ pdf });
    }
    open().catch((failure) => {
      if (!controller.signal.aborted) {
        setPassword(null);
        setError(failure.status === 404 ? 'This ticket is no longer available in your vault.' : 'Daymark could not open this ticket.');
      }
    });
    return () => {
      controller.abort();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      pdfTask?.destroy().catch(() => {});
    };
  }, [file]);

  function unlock(event) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('password');
    password.resume(value);
    setPassword(null);
  }
  const pageCount = preview?.pdf?.numPages || 0;
  const toolbar = (
    <div className="ticket-toolbar">
      <p className="ticket-filename">{file.filename}</p>
      {preview && !error && <div className="ticket-controls">
        {pageCount > 1 && <div className="ticket-pagination">
          <button type="button" className="subtle-icon" aria-label="Previous page" disabled={page === 1}
            onClick={() => setPage(page - 1)}><ChevronLeft size={19} aria-hidden="true" /></button>
          <span aria-live="polite">Page {page} of {pageCount}</span>
          <button type="button" className="subtle-icon" aria-label="Next page" disabled={page === pageCount}
            onClick={() => setPage(page + 1)}><ChevronRight size={19} aria-hidden="true" /></button>
        </div>}
        <button type="button" className="subtle-icon" aria-label={zoom ? 'Zoom out' : 'Zoom in'}
          onClick={() => setZoom(!zoom)}>{zoom ? <ZoomOut size={19} aria-hidden="true" /> : <ZoomIn size={19} aria-hidden="true" />}</button>
      </div>}
    </div>
  );
  return <Modal title="Your ticket" className="ticket-dialog" onClose={onClose} toolbar={toolbar} footer={
    <button type="button" className="secondary" onClick={onClose}>
      <ArrowLeft size={17} aria-hidden="true" />Back to reminder
    </button>
  }>
    {error && <p className="error ticket-status" role="alert">{error}</p>}
    {!preview && !error && (password ? <form className="editor ticket-password" onSubmit={unlock}>
      {password.wrong && <p className="error" role="alert">That password didn’t unlock the ticket.</p>}
      <label>PDF password<input name="password" type="password" autoComplete="off" required /></label>
      <button type="submit" className="secondary">Unlock ticket</button>
    </form> : <p className="ticket-status" role="status"><Busy>Opening ticket…</Busy></p>)}
    {preview && !error && <div className={zoom ? 'ticket-sheet zoomed' : 'ticket-sheet'}
      tabIndex={zoom ? 0 : undefined} aria-label={zoom ? 'Zoomed ticket' : undefined}>
      {preview.pdf ? <PdfPage key={page} pdf={preview.pdf} page={page} /> :
        <img src={preview.imageUrl} alt={file.filename} onError={() => setError('This ticket image could not be displayed.')} />}
    </div>}
  </Modal>;
}
