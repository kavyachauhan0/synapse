import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { MessageSquare, Library as LibraryIcon, Settings2, Plus, LogOut, ChevronRight, Menu, X, Trash2, LoaderCircle, CheckCircle2, AlertCircle, Command } from 'lucide-react';
import { actions } from './app/store';
import { api } from './services/api';
import Logo from './components/Logo';
import Modal from './components/Modal';
import Welcome from './pages/Welcome';
const Chat = lazy(() => import('./pages/Chat'));
const Library = lazy(() => import('./pages/Library'));
const System = lazy(() => import('./pages/System'));

export default function App() {
  const dispatch = useDispatch();
  const { user, loading } = useSelector(state => state.auth);
  const docs = useSelector(state => state.documents.items);
  const { conversations, conversationId, busy } = useSelector(state => state.chat);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const page = pathname === '/library' ? 'library' : pathname === '/system' ? 'system' : 'chat';
  const [mobile, setMobile] = useState(false);
  const [health, setHealth] = useState(null);
  const [toast, setToast] = useState(null);
  const [removeConversation, setRemoveConversation] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const toastTimer = useRef();
  const notify = useCallback((message, type = 'success') => { clearTimeout(toastTimer.current); setToast({ message, type }); toastTimer.current = setTimeout(() => setToast(null), 6500); }, []);
  const reloadDocuments = useCallback(async () => { const data = await api('/documents'); dispatch(actions.setDocuments(data.documents)); }, [dispatch]);
  const reloadConversations = useCallback(async () => { try { const data = await api('/conversations'); dispatch(actions.setConversations(data.conversations)); } catch (error) { notify(error.message, 'error'); } }, [dispatch, notify]);
  const refreshHealth = useCallback(async () => { try { setHealth(await api('/health')); } catch { setHealth(null); } }, []);
  useEffect(() => {
    api('/auth/me').then(data => dispatch(actions.setUser(data.user))).catch(() => dispatch(actions.setUser(null)));
    const unauthorized = () => { dispatch(actions.setUser(null)); dispatch(actions.resetChat()); dispatch(actions.setDocuments([])); dispatch(actions.setConversations([])); };
    window.addEventListener('synapse:unauthorized', unauthorized);
    return () => { window.removeEventListener('synapse:unauthorized', unauthorized); clearTimeout(toastTimer.current); };
  }, [dispatch]);
  useEffect(() => {
    if (!user) return;
    reloadDocuments().catch(error => notify(error.message, 'error')); reloadConversations(); refreshHealth();
    const interval = setInterval(refreshHealth, 30000);
    return () => clearInterval(interval);
  }, [user, reloadDocuments, reloadConversations, refreshHealth, notify]);
  useEffect(() => {
    if (!user || !docs.some(doc => ['processing', 'queued'].includes(doc.status))) return;
    const interval = setInterval(() => reloadDocuments().catch(error => notify(error.message, 'error')), 2000);
    return () => clearInterval(interval);
  }, [user, docs, reloadDocuments, notify]);
  function setPage(next) { if (busy && next !== 'chat') { notify('Stop the running answer before leaving chat.', 'error'); return; } navigate(`/${next}`); setMobile(false); }
  function newChat() { if (busy) return; dispatch(actions.resetChat()); setPage('chat'); }
  async function openConversation(conversation) {
    if (busy) return;
    try { const data = await api(`/conversations/${conversation.id}`); dispatch(actions.openConversation({ id: conversation.id, messages: data.messages })); setPage('chat'); }
    catch (error) { notify(error.message, 'error'); }
  }
  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); dispatch(actions.setUser(null)); dispatch(actions.resetChat()); dispatch(actions.setDocuments([])); dispatch(actions.clearSelected()); dispatch(actions.setConversations([])); navigate('/'); }
    catch (error) { notify(error.message, 'error'); }
  }
  async function deleteConversation() {
    setDeleting(true);
    try { await api(`/conversations/${removeConversation.id}`, { method: 'DELETE' }); if (conversationId === removeConversation.id) dispatch(actions.resetChat()); setRemoveConversation(null); await reloadConversations(); }
    catch (error) { notify(error.message, 'error'); }
    finally { setDeleting(false); }
  }
  if (loading) return <div className="loading-screen"><Logo /><LoaderCircle className="spin" size={24} /><p>Connecting your workspace…</p></div>;
  if (!user) return <Routes><Route path="/" element={<Welcome />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>;
  if (pathname === '/register' || pathname === '/login') return <Navigate to="/chat" replace />;
  if (pathname === '/') return <Navigate to="/library" replace />;
  const nav = [{ id: 'chat', label: 'Ask Synapse', icon: MessageSquare }, { id: 'library', label: 'Knowledge library', icon: LibraryIcon }, { id: 'system', label: 'System', icon: Settings2 }];
  return <div className="app-shell">
    {mobile && <button className="sidebar-overlay" aria-label="Close navigation" onClick={() => setMobile(false)} />}
    <aside className={`sidebar ${mobile ? 'mobile-open' : ''}`}><div className="sidebar-brand"><Logo /><button className="icon-button mobile-close" onClick={() => setMobile(false)} aria-label="Close navigation"><X size={19} /></button></div><div className="workspace-label"><span className="workspace-square"><Command size={15} /></span><div>Your workspace<span>A place to connect the dots</span></div></div><button className="new-chat-button" onClick={newChat} disabled={busy}><Plus size={17} /> New conversation<span>+</span></button><nav aria-label="Main navigation">{nav.map(item => <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => setPage(item.id)}><item.icon size={18} strokeWidth={1.7} />{item.label}{item.id === 'library' && <span className="nav-count">{docs.length}</span>}</button>)}</nav><div className="recent-heading">RECENT CONVERSATIONS</div><div className="recent-list">{conversations.length ? conversations.slice(0, 30).map(conversation => <div className={`recent-item ${conversation.id === conversationId ? 'selected' : ''}`} key={conversation.id}><button disabled={busy} onClick={() => openConversation(conversation)} title={conversation.title}><MessageSquare size={14} /><span>{conversation.title}</span></button><button disabled={busy} className="recent-delete" aria-label={`Delete conversation ${conversation.title}`} onClick={() => setRemoveConversation(conversation)}><Trash2 size={13} /></button></div>) : <p>Your next conversation<br />could spark something.</p>}</div><div className="sidebar-bottom"><div className="local-card"><span className={`connection-dot ${health?.status === 'ready' ? 'online' : ''}`} /><div>Document intelligence<span>{health?.status === 'ready' ? 'Ready to explore your documents' : 'Connection temporarily unavailable'}</span></div></div><div className="user-card"><span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span><div><strong>{user.name}</strong><span>{user.guest ? 'Temporary guest access' : 'Personal account'}</span></div><button className="icon-button" title="Leave workspace" aria-label="Leave workspace" disabled={busy} onClick={logout}><LogOut size={17} /></button></div></div></aside>
    <main className="main-workspace"><header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu size={20} /></button><span>Workspace</span><ChevronRight size={14} /><strong>{nav.find(item => item.id === page)?.label}</strong></div><div className="topbar-right"><span className={`connection-pill ${health?.status === 'ready' ? 'online' : ''}`}><span className="connection-dot" />{health?.status === 'ready' ? 'Ready to explore' : 'Connection needs attention'}</span><span className="topbar-divider" /><span className="avatar small-avatar">{user.name.slice(0, 1).toUpperCase()}</span></div></header>
      <Suspense fallback={<div className="loading-screen"><LoaderCircle className="spin" size={24} /><p>Opening your workspace…</p></div>}><Routes>
        <Route path="/chat" element={<Chat user={user} health={health} setPage={setPage} reloadConversations={reloadConversations} notify={notify} />} />
        <Route path="/library" element={<Library reload={reloadDocuments} notify={notify} />} />
        <Route path="/system" element={<System health={health} refresh={refreshHealth} />} />
        <Route path="*" element={<Navigate to="/chat" replace />} />
      </Routes></Suspense>
    </main>
    {toast && <div className={`toast ${toast.type}`} role={toast.type === 'error' ? 'alert' : 'status'}>{toast.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}<span>{toast.message}</span><button className="icon-button" onClick={() => setToast(null)} aria-label="Dismiss notification"><X size={16} /></button></div>}
    {removeConversation && <Modal title="Delete this conversation?" onClose={() => !deleting && setRemoveConversation(null)}><p>“{removeConversation.title}” and its messages will be permanently deleted.</p><div className="modal-actions"><button className="secondary-button" disabled={deleting} onClick={() => setRemoveConversation(null)}>Keep conversation</button><button className="danger-button" disabled={deleting} onClick={deleteConversation}>{deleting ? 'Deleting…' : 'Delete conversation'}</button></div></Modal>}
  </div>;
}
