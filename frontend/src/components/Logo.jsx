export default function Logo({ small = false }) {
  return <span className={`brand ${small ? 'brand-small' : ''}`}><span className="brand-icon" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="m9 7 15 9L9 25V7Zm15 0L9 16l15 9" /></svg></span>{!small && <span>synapse<span className="brand-period">.</span></span>}</span>;
}
