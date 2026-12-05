import { FileText } from 'lucide-react';
import { citedSources } from '../utils/citations';

export default function AnswerSources({ message, onSelect }) {
  const sources = citedSources(message.content, message.sources);
  if (!sources.length) {
    return message.status === 'complete' && message.sources?.length > 0
      ? <p className="secondary-meta">No supporting passage was cited in this answer.</p>
      : null;
  }
  return <div className="message-sources">
    <span className="sources-label">CITED PASSAGES</span>
    <div>{sources.map(source => <button key={source.id} className="source-chip" onClick={() => onSelect(source)}>
      <span>{source.citation}</span><FileText size={13} />
      <span className="source-chip-name">{source.name}</span>
      {source.page && <small>p. {source.page}</small>}
    </button>)}</div>
  </div>;
}
