import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, FileText, Search, Sparkles, LoaderCircle, AlertCircle } from 'lucide-react';
import Logo from '../components/Logo';
import { api } from '../services/api';
import { actions } from '../app/store';
import '../welcome.css';

export default function Welcome() {
  const dispatch = useDispatch(), navigate = useNavigate();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function start() {
    setBusy(true); setError('');
    try {
      const { user } = await api('/auth/guest', { method: 'POST' });
      dispatch(actions.setDocuments([])); dispatch(actions.setConversations([])); dispatch(actions.clearSelected()); dispatch(actions.resetChat());
      dispatch(actions.setUser(user)); navigate('/library');
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <main className="welcome-page">
    <header className="welcome-nav"><Logo /><span>DOCUMENT INTELLIGENCE</span></header>
    <section className="demo-hero page-enter">
      <div className="eyebrow"><Sparkles size={16} /> FROM DOCUMENTS TO UNDERSTANDING</div>
      <h1>Your documents.<br />A clearer <em>connection.</em></h1>
      <p>Upload a document, ask a question, and follow the evidence. Synapse finds relevant passages and turns them into answers you can verify.</p>
      <button className="primary-button welcome-start" onClick={start} disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : <ArrowRight size={18} />}{busy ? 'Opening your workspace…' : 'Start a free demo'}</button>
      <div className="secondary-meta">No sign-up. No installation. Your own temporary workspace.</div>
      {error && <div className="welcome-error" role="alert"><AlertCircle size={18} /><span>{error}</span><button className="text-button" onClick={start} disabled={busy}>Try again</button></div>}
    </section>
    <section className="welcome-steps" aria-label="How it works">{[
      [FileText, '01', 'Bring a document', 'Upload a PDF, text file, or Markdown document.'],
      [Search, '02', 'Ask what matters', 'Explore the facts, create a summary, or find action items.'],
      [Sparkles, '03', 'Check the evidence', 'Open cited passages and see where each answer starts.'],
    ].map(([Icon, number, title, description]) => <article key={number}><span className="welcome-step-number">{number}</span><Icon size={24} strokeWidth={1.5} /><h2>{title}</h2><p>{description}</p></article>)}</section>
    <footer className="welcome-footer"><p>Demo limits: 3 documents · 2 MB each · 25 PDF pages · 50,000 characters per document.</p><p>Guest access expires after 24 hours. Documents are processed by the configured AI and database providers. Use sample or non-sensitive material.</p><p>Built with Python, FastAPI, React, MongoDB, LangChain, LangGraph, Qdrant, and Redis.</p></footer>
  </main>;
}
