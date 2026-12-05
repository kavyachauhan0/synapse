import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Sparkles, ListChecks, BookOpen, Send, Square, Plus, FileText, Copy, Check, Network, Database, Layers, LoaderCircle, ChevronDown } from 'lucide-react';
import { actions } from '../app/store';
import { streamChat } from '../services/api';
import Logo from '../components/Logo';
import Modal from '../components/Modal';

const modes = [
  { id: 'qa', title: 'Ask a question', label: 'Ask Synapse', icon: Sparkles, description: 'Find the answer between the lines.', prompt: 'What are the key decisions and why were they made?' },
  { id: 'summarize', title: 'See the big picture', label: 'Summarize', icon: BookOpen, description: 'Turn relevant passages into a clear summary.', prompt: 'Summarize the main ideas, decisions, and risks in my documents.' },
  { id: 'actions', title: 'Find the next step', label: 'Action items', icon: ListChecks, description: 'Pull out tasks, owners, and deadlines.', prompt: 'What are the action items, who owns them, and when are they due?' },
];

export default function Chat({ user, health, setPage, reloadConversations, notify }) {
  const dispatch = useDispatch();
  const { items, selected } = useSelector(state => state.documents);
  const { messages, busy, conversationId, agents, cached } = useSelector(state => state.chat);
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState('qa');
  const [source, setSource] = useState(null);
  const [copied, setCopied] = useState(null);
  const controller = useRef(null);
  const end = useRef(null);
  const textarea = useRef(null);
  const ready = items.filter(doc => doc.status === 'ready');
  const available = ready.length > 0 && health?.status === 'ready';
  useEffect(() => { end.current?.scrollIntoView({ behavior: busy ? 'instant' : 'smooth', block: 'end' }); }, [messages, busy]);
  useEffect(() => () => controller.current?.abort(), []);

  async function send(event) {
    event?.preventDefault();
    if (!question.trim() || busy || !available) return;
    const text = question.trim(); setQuestion('');
    const id = crypto.randomUUID();
    dispatch(actions.addMessage({ id: crypto.randomUUID(), role: 'user', content: text, mode }));
    dispatch(actions.addMessage({ id, role: 'assistant', content: '', sources: [], status: 'streaming' }));
    dispatch(actions.setBusy(true));
    controller.current = new AbortController();
    try {
      await streamChat({ question: text, mode, documentIds: selected, ...(conversationId ? { conversationId } : {}) }, controller.current.signal, (event, data) => {
        if (event === 'meta') dispatch(actions.setConversationId(data.conversationId));
        if (event === 'token') dispatch(actions.appendToken(data.text));
        if (event === 'sources') dispatch(actions.patchLast({ sources: data }));
        if (event === 'agent') dispatch(actions.setAgent(data));
        if (event === 'cache') dispatch(actions.setCached(data.hit));
        if (event === 'done') dispatch(actions.patchLast(data));
      });
    } catch (error) {
      if (error.name === 'AbortError') dispatch(actions.patchLast({ status: 'stopped' }));
      else { dispatch(actions.patchLast({ status: 'failed', error: error.message })); notify(error.message, 'error'); }
    } finally { dispatch(actions.setBusy(false)); controller.current = null; await reloadConversations(); textarea.current?.focus(); }
  }
  async function copy(message) {
    try { await navigator.clipboard.writeText(message.content); setCopied(message.id); setTimeout(() => setCopied(null), 2000); }
    catch { notify('Could not copy. Select the answer text and copy it manually.', 'error'); }
  }
  function chooseMode(item) { setMode(item.id); setQuestion(item.prompt); textarea.current?.focus(); }

  return <div className={`chat-page ${messages.length ? 'has-messages' : ''}`}>
    <div className="chat-scroll">
      {!messages.length ? <div className="welcome page-enter">
        <div className="welcome-topline"><span className="eyebrow"><span className="mini-line" /> A LITTLE CLARITY GOES A LONG WAY</span><span className="welcome-greeting">Welcome, {user.name.split(' ')[0]}</span></div>
        <div className="welcome-hero"><div><h1>Your knowledge,<br /><span>connected.</span></h1><p>Big ideas hide in the things you already know.<br className="desktop-break" /> Let’s find them together.</p></div><div className="hero-network" aria-hidden="true"><div className="network-halo" /><svg viewBox="0 0 210 180"><path d="M104 84 40 36M104 84 173 26M104 84 180 120M104 84 70 157M40 36 173 26M173 26 180 120M180 120 70 157M70 157 40 36" /><circle cx="40" cy="36" r="12" /><circle cx="173" cy="26" r="8" /><circle cx="180" cy="120" r="14" /><circle cx="70" cy="157" r="9" /><circle cx="104" cy="84" r="27" className="central-node" /></svg><Network className="central-network" size={30} strokeWidth={1.5} /></div></div>
        <div className="workspace-stats"><div><span className="stat-icon"><FileText size={18} /></span><span><strong>{ready.length}</strong> documents ready</span></div><div><span className="stat-icon green"><Layers size={18} /></span><span><strong>{ready.reduce((sum, doc) => sum + doc.chunks, 0)}</strong> connected passages</span></div><span className="stats-privacy"><Database size={14} /> Your workspace only</span></div>
        <div className="welcome-section-heading"><h2>A good place to start</h2><span>One question can connect a lot.</span></div>
        <div className="prompt-grid">{modes.map(item => <button className={`prompt-card ${item.id}`} key={item.id} onClick={() => chooseMode(item)}><span className="prompt-icon"><item.icon size={22} strokeWidth={1.5} /></span><h3>{item.title}</h3><p>{item.description}</p><span className="prompt-card-bottom">{item.label}<Plus size={15} /></span></button>)}</div>
        {!ready.length && <div className="first-document"><span className="first-doc-icon"><FileText size={21} /></span><div><strong>Give your ideas somewhere to land.</strong><p>Add a PDF, a set of notes, or a Markdown file to get started.</p></div><button className="secondary-button" onClick={() => setPage('library')}><Plus size={16} /> Add your first document</button></div>}
      </div> : <div className="messages">{messages.map(message => <article className={`message ${message.role}`} key={message.id}><div className="message-avatar">{message.role === 'assistant' ? <Logo small /> : user.name.slice(0, 1).toUpperCase()}</div><div className="message-body"><div className="message-author">{message.role === 'assistant' ? 'Synapse' : 'You'}{message.role === 'assistant' && <span>{message.cached ? 'Cached answer' : message.elapsedMs ? `${(message.elapsedMs / 1000).toFixed(1)}s` : ''}</span>}</div><div className="markdown">{message.content ? <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>{message.content}</ReactMarkdown> : busy ? <div className="thinking"><span /><span /><span /><span className="sr-only">Preparing an answer</span></div> : <p className="muted">{message.status === 'stopped' ? 'Generation stopped.' : 'No answer was generated.'}</p>}</div>{message.error && <p className="inline-error" role="alert">{message.error}</p>}{['stopped', 'failed'].includes(message.status) && <p className="secondary-meta">{message.status === 'stopped' ? 'Generation stopped · This answer may be incomplete.' : 'Generation failed · Try your question again.'}</p>}{message.sources?.length > 0 && <div className="message-sources"><span className="sources-label">SOURCES</span><div>{message.sources.map(source => <button key={source.id} className="source-chip" onClick={() => setSource(source)}><span>{source.citation}</span><FileText size={13} /><span className="source-chip-name">{source.name}</span>{source.page && <small>p. {source.page}</small>}</button>)}</div></div>}{message.role === 'assistant' && message.content && message.status !== 'streaming' && <button className="copy-button" onClick={() => copy(message)}>{copied === message.id ? <Check size={14} /> : <Copy size={14} />}{copied === message.id ? 'Copied' : 'Copy answer'}</button>}</div></article>)}<div ref={end} /></div>}
    </div>
    <div className="composer-area">
      {busy && <div className="agent-progress" aria-live="polite">{cached ? <><Check size={14} /> Reading a cached answer</> : Object.values(agents).length ? Object.values(agents).map(agent => <span key={agent.name} className={agent.status}>{agent.status === 'complete' ? <Check size={13} /> : <LoaderCircle size={13} className="spin" />}{agent.label}</span>) : <span><LoaderCircle className="spin" size={13} /> Connecting to agents…</span>}</div>}
      <form className="composer" onSubmit={send}><textarea ref={textarea} value={question} onChange={event => setQuestion(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }} aria-label="Ask your documents" placeholder={ready.length ? 'Ask a question. Make a connection.' : 'Add a document to start connecting the dots…'} maxLength={1500} rows={2} disabled={busy} /><div className="composer-bottom"><div className="composer-tools"><div className="mode-select"><Sparkles size={14} /><select aria-label="Response mode" value={mode} onChange={event => setMode(event.target.value)} disabled={busy}>{modes.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}</select><ChevronDown size={13} /></div><button type="button" className="context-button" onClick={() => setPage('library')} disabled={busy}><Layers size={14} />{selected.length ? `${selected.length} selected` : 'All documents'}</button></div>{busy ? <button type="button" className="send-button stop-button" onClick={() => controller.current?.abort()} aria-label="Stop generating"><Square size={16} fill="currentColor" /></button> : <button type="submit" className="send-button" disabled={!question.trim() || !available} aria-label="Send question"><Send size={17} /></button>}</div></form>
      <div className="composer-note"><span>{health?.status !== 'ready' ? 'AI is temporarily unavailable. Open System to check the connection.' : 'AI answers can be imperfect; check the cited sources.'}</span><span className="keyboard-hint">Enter to send · Shift + Enter for a new line</span></div>
    </div>
    {source && <Modal title={`Source [${source.citation}]`} onClose={() => setSource(null)}><div className="source-detail-name"><FileText size={19} /><strong>{source.name}</strong>{source.page && <span>Page {source.page}</span>}</div><p className="source-excerpt">{source.text}</p><p className="secondary-meta">Retrieved passage · Similarity {source.score.toFixed(3)} · Check this excerpt when verifying the answer.</p></Modal>}
  </div>;
}
