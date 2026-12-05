import { useState } from 'react';
import { Check, AlertCircle, RefreshCw, Server, Cpu, Database, LockKeyhole, LoaderCircle } from 'lucide-react';

export default function System({ health, refresh }) {
  const [busy, setBusy] = useState(false);
  const cloud = health?.profile === 'cloud';
  const checks = [
    { name: 'AI connection', detail: cloud ? 'Groq hosted inference' : 'Ollama local runtime', ok: health?.ai?.connected, icon: Server },
    { name: 'Chat model', detail: health?.chatModel || 'Waiting for API', ok: health?.ai?.chatReady, icon: Cpu },
    { name: 'Embedding model', detail: health?.embedModel || 'Waiting for API', ok: health?.ai?.embeddingsReady && health?.services?.vectors, icon: Cpu },
    { name: 'Document database', detail: 'MongoDB', ok: health?.services?.database, icon: Database },
    { name: 'Vector search', detail: 'Qdrant · LangChain retrieval', ok: health?.services?.vectors, icon: Database },
    { name: 'Answer cache', detail: cloud ? 'Redis · optional acceleration' : 'Redis', ok: health?.services?.cache, optional: cloud, icon: Server },
  ];
  return <div className="system-page page-enter"><div className="page-heading"><div><div className="eyebrow">BEHIND THE CONNECTIONS</div><h1>Inside Synapse<span className="title-dot">.</span></h1><p className="muted">The connections that power your workspace.</p></div><button className="secondary-button" disabled={busy} onClick={async () => { setBusy(true); try { await refresh(); } finally { setBusy(false); } }}>{busy ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />} Check again</button></div>
    <div className="system-banner"><span className={`system-banner-icon ${health?.status === 'ready' ? 'ok' : ''}`}>{health?.status === 'ready' ? <Check size={23} /> : <AlertCircle size={23} />}</span><div><h3>{health?.status === 'ready' ? 'Your workspace is ready.' : 'A connection is temporarily unavailable.'}</h3><p>{health?.status === 'ready' ? 'Ask a question, explore your documents, and check the sources.' : 'Please try again shortly. If this continues, the demo owner may need to restore a managed service or its allowance.'}</p></div></div>
    <div className="system-grid">{checks.map(check => <div className="system-card" key={check.name}><check.icon size={22} strokeWidth={1.5} /><div><h3>{check.name}</h3><p>{check.detail}{check.optional && !check.ok ? ' · uncached mode' : ''}</p></div><span className={check.ok ? 'check-ok' : 'check-error'}>{check.ok ? <Check size={18} aria-label="Connected" /> : <AlertCircle size={18} aria-label={check.optional ? 'Optional service unavailable' : 'Unavailable'} />}</span></div>)}</div>
    <div className="privacy-card"><LockKeyhole size={22} /><div><h3>Your own temporary workspace.</h3><p>Only your browser session can access your documents through the app. Guest access expires after 24 hours; expired data is removed during later cleanup. {cloud ? 'Documents and excerpts are processed by MongoDB Atlas, Qdrant Cloud, and Groq.' : 'This installation uses local Ollama, MongoDB, Qdrant, and Redis.'} Use sample or non-sensitive documents for the demo.</p></div></div>
  </div>;
}
