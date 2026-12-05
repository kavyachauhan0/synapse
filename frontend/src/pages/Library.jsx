import { useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Upload, FileText, Search, Trash2, RefreshCw, Check, LoaderCircle, AlertCircle, Layers, Plus, X } from 'lucide-react';
import { actions } from '../app/store';
import { api } from '../services/api';
import Modal from '../components/Modal';
import sampleNotes from '../../../examples/project-notes.md?raw';

export function formatBytes(size) { return size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`; }

export default function Library({ reload, notify }) {
  const { items, selected } = useSelector(state => state.documents);
  const dispatch = useDispatch();
  const fileInput = useRef();
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const visible = items.filter(doc => doc.name.toLowerCase().includes(search.toLowerCase()));
  async function upload(files) {
    if (uploading || !files?.length) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      if (!/\.(pdf|txt|md)$/i.test(file.name)) { notify(`${file.name}: use PDF, TXT, or Markdown.`, 'error'); continue; }
      if (file.size > 2 * 1024 * 1024) { notify(`${file.name}: the file limit is 2 MB.`, 'error'); continue; }
      const body = new FormData(); body.append('file', file);
      try { const result = await api('/documents', { method: 'POST', body }); await reload(); if (result.document.status === 'failed') notify(result.document.error, 'error'); }
      catch (error) { notify(error.message, 'error'); }
    }
    setUploading(false);
    if (fileInput.current) fileInput.current.value = '';
  }
  async function retry(doc) {
    try { await api(`/documents/${doc.id}/retry`, { method: 'POST' }); await reload(); }
    catch (error) { notify(error.message, 'error'); }
  }
  async function remove() {
    setDeleting(true);
    try { await api(`/documents/${removing.id}`, { method: 'DELETE' }); setRemoving(null); await reload(); notify('Document removed from your library.'); }
    catch (error) { notify(error.message, 'error'); }
    finally { setDeleting(false); }
  }
  return <div className="library-page page-enter">
    <div className="page-heading"><div><div className="eyebrow">YOUR SOURCE OF TRUTH</div><h1>Knowledge library<span className="title-dot">.</span></h1><p className="muted">A home for the things you want to understand.</p></div><button className="primary-button" disabled={uploading} onClick={() => fileInput.current.click()}><Plus size={17} /> Add documents</button></div>
    <input type="file" className="sr-only" ref={fileInput} multiple accept=".pdf,.txt,.md" onChange={event => upload(event.target.files)} aria-label="Choose documents" />
    <div className={`dropzone ${dragging ? 'dragging' : ''}`} onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); upload(event.dataTransfer.files); }}>
      <span className="upload-symbol">{uploading ? <LoaderCircle className="spin" size={25} /> : <Upload size={25} />}</span><div><h3>{uploading ? 'Reading and indexing your documents…' : 'Drop a little knowledge here'}</h3><p>Drag files into this space, or <button className="text-button" disabled={uploading} onClick={() => fileInput.current.click()}>browse your computer</button></p><span className="secondary-meta">PDF, TXT, Markdown · 2 MB per file · 3 documents per workspace · Text-based PDFs</span></div>
    </div>
    {!items.length && <div className="selection-banner"><FileText size={16} /><span>No file handy?</span><button className="text-button" disabled={uploading} onClick={() => upload([new File([sampleNotes], 'sample-project-notes.md', { type: 'text/markdown' })])}>Try a sample document</button></div>}
    <div className="library-toolbar"><div className="section-label">All documents <span className="count-badge">{items.length}</span></div><div className="search-input"><Search size={16} /><input aria-label="Search documents" placeholder="Find a document…" value={search} onChange={event => setSearch(event.target.value)} /></div></div>
    {selected.length > 0 && <div className="selection-banner"><Layers size={15} /> {selected.length} selected for chat <button className="text-button" onClick={() => dispatch(actions.clearSelected())}><X size={14} /> Clear selection</button></div>}
    {visible.length ? <div className="document-list"><div className="document-table-heading"><span>DOCUMENT</span><span>STATUS</span><span>ADDED</span><span /></div>{visible.map(doc => {
      const pending = ['queued', 'processing'].includes(doc.status);
      return <div className="document-row" key={doc.id}><div className="document-main"><input type="checkbox" aria-label={`Use ${doc.name} in chat`} disabled={doc.status !== 'ready'} checked={selected.includes(doc.id)} onChange={() => dispatch(actions.toggleDocument(doc.id))} /><span className={`file-icon ${doc.type}`}><FileText size={21} /></span><div className="document-name"><strong title={doc.name}>{doc.name}</strong><span>{doc.type.toUpperCase()} <i /> {formatBytes(doc.size)} {doc.chunks > 0 && <> <i /> {doc.chunks} passages</>}</span>{doc.error && <p className="document-error">{doc.error}</p>}</div></div><div><span className={`status-pill ${doc.status}`}>{doc.status === 'ready' ? <Check size={13} /> : pending ? <LoaderCircle className="spin" size={13} /> : <AlertCircle size={13} />}{doc.status === 'processing' ? `Indexing ${doc.indexedChunks}/${doc.chunks || '…'}` : doc.status === 'ready' ? 'Ready' : doc.status === 'queued' ? 'Queued' : doc.status === 'deleting' ? 'Delete pending' : 'Needs attention'}</span></div><span className="date-cell">{new Date(doc.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span><div className="row-actions">{['failed', 'ready'].includes(doc.status) && <button className="icon-button" aria-label={`Re-index ${doc.name}`} title="Re-index document" onClick={() => retry(doc)}><RefreshCw size={15} /></button>}<button className="icon-button danger-hover" disabled={uploading} aria-label={`Delete ${doc.name}`} title="Delete document" onClick={() => setRemoving(doc)}><Trash2 size={15} /></button></div></div>;
    })}</div> : <div className="empty-state"><FileText size={32} strokeWidth={1.3} /><h3>{search ? 'No matching documents' : 'Your next insight starts here.'}</h3><p>{search ? 'Try another file name.' : 'Add your first document and let the connections begin.'}</p></div>}
    <div className="library-footer"><span><Check size={14} /> Guest access expires after 24 hours</span><span>Choose documents with the checkboxes to focus your next chat.</span></div>
    {removing && <Modal title="Remove this document?" onClose={() => !deleting && setRemoving(null)}><p>“{removing.name}” and its search index will be deleted from Synapse. Your original file is kept.</p><div className="modal-actions"><button className="secondary-button" disabled={deleting} onClick={() => setRemoving(null)}>Keep document</button><button className="danger-button" disabled={deleting} onClick={remove}>{deleting ? 'Removing…' : 'Remove document'}</button></div></Modal>}
  </div>;
}
