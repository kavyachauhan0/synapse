// Citation selection is a display rule, not a semantic check of the model's claims.
export function citedSources(content = '', sources = []) {
  const text = content
    // Old answers may contain the former automatically appended retrieval list.
    // That list does not identify which passages the model actually cited.
    .replace(/\n+\s*Retrieved passages:\s*(?:\[\d+\][,\s]*)+\.?\s*$/i, '')
    .replace(/```[\s\S]*?(?:```|$)/g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/[\u3010\u3014\uff3b]/g, '[')
    .replace(/[\u3011\u3015\uff3d]/g, ']');
  const citations = new Set([...text.matchAll(/\[(\d+(?:\s*[,;]\s*\d+)*)\]/g)]
    .flatMap(match => match[1].split(/[,;]/).map(Number)));
  return sources.filter(source => citations.has(source.citation));
}
