// Preserve paragraphs while repairing common PDF extraction artifacts.
export function cleanText(value = '') {
  return String(value).replace(/\r\n?/g, '\n').replace(/\u0000/g, '')
    .replace(/\u00ad/g, '').replace(/\u00a0/g, ' ')
    .replace(/[\ufb00-\ufb04]/g, char => ({ '\ufb00': 'ff', '\ufb01': 'fi', '\ufb02': 'fl', '\ufb03': 'ffi', '\ufb04': 'ffl' })[char])
    .replace(/(\p{L})-\n(?=\p{Ll})/gu, '$1').trim();
}

const aliases = {
  abstract: 'abstract', introduction: 'introduction', background: 'background',
  'related work': 'related work', methods: 'methods?|methodology|materials and methods|approach|model architecture',
  results: 'results?|experimental results|experiments?(?: and results)?',
  discussion: 'discussion', conclusion: 'conclusions?(?: and future work)?',
  limitations: 'limitations?', references: 'references|bibliography',
  'future work': 'future work', acknowledgments: 'acknowledg(?:e)?ments?',
};
const sectionPattern = new RegExp(`^(${Object.values(aliases).join('|')})(?=$|\\s*[:.\\u2014\\u2013-]|\\s)`, 'i');

export function sectionName(value) {
  const label = value.toLowerCase().replace(/\s+/g, ' ').trim();
  return Object.keys(aliases).find(key => new RegExp(`^(?:${aliases[key]})$`, 'i').test(label)) || label;
}

// Headings, not arbitrary occurrences of words inside paragraphs, define sections.
export function headings(text) {
  const result = [];
  const lines = [...text.matchAll(/^.*$/gm)];
  for (const line of lines) {
    const raw = line[0], trimmed = raw.trim();
    if (!trimmed || /\.{3,}\s*\d+\s*$/.test(trimmed)) continue; // table of contents
    const markdown = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    const numbered = trimmed.match(/^(\d+(?:\.\d+)*|[IVX]+)[.)]?\s+([A-Z][^.!?]{0,85})$/);
    const bold = trimmed.match(/^\*\*(.+?)\*\*(.*)$/);
    let label = markdown?.[2] || numbered?.[2] || (bold ? bold[1] + bold[2] : trimmed);
    const known = label.match(sectionPattern);
    const inline = known && label.slice(known[1].length).replace(/^\s*[:.\u2014\u2013-]\s*/, '').trim();
    if (!markdown && !numbered && inline && /^\d+$/.test(inline)) continue;
    // Plain unnumbered headings must be known names. Abstract can have inline text.
    if (!markdown && !numbered && (!known || (inline && sectionName(known[1]) !== 'abstract'))) continue;
    if (!markdown && !numbered && trimmed.length > 130 && sectionName(known?.[1] || '') !== 'abstract') continue;
    label = known && (!inline || sectionName(known[1]) === 'abstract') ? known[1] : label;
    const bodyStart = inline && sectionName(label) === 'abstract'
      ? line.index + raw.indexOf(inline)
      : line.index + raw.length + 1;
    result.push({ name: sectionName(label), label, start: line.index, bodyStart,
      depth: markdown ? markdown[1].length : numbered ? numbered[1].split('.').length : 1 });
  }
  return result;
}

const stop = new Set(('a an the what which who when where why how is are was were be been being do does did can could would should will shall may might must to of in on at by for from with and or but if than that this these those it its they their them there as about into between across all each any only both more most much many per me my your our please give get tell show provide find explain describe write make list extract quote reproduce return display paper document documents file files notes section sections says say said according using use used information specific question answer following based').split(' '));
export function terms(text) {
  return [...new Set((String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter(word => word.length > 1 && !stop.has(word)).map(word => word.length > 4 ? word.replace(/s$/, '') : word))];
}

export function questionPlan(question, mode = 'qa') {
  if (/\b(?:write|draft|create|compose)\b.*\babstract\b/i.test(question)) return { kind: 'overview' };
  const section = String(question).match(/\b(abstract|introduction|background|related work|methods?|methodology|results?|experiments?|discussion|conclusions?|limitations?|references|bibliography|future work|acknowledg(?:e)?ments?)\b/i);
  const conceptualAbstract = /\babstract (?:class(?:es)?|methods?|data|algebra|syntax|nouns?|types?)\b/i.test(question) && !/\bsection\b/i.test(question);
  const requestedHeading = /\b(?:give(?: me)?|show|provide|extract|quote|reproduce|copy|summari[sz]e|explain|describe|read|display|return|list)\s+(?:(?:the|its|their|main|key)\s+){0,3}(?:abstract|introduction|background|related work|methods?|methodology|results?|experiments?|discussion|conclusions?|limitations?|references|bibliography|future work|acknowledg(?:e)?ments?)\b/i.test(question);
  const isSection = section && !conceptualAbstract && (section[1].toLowerCase() === 'abstract' || /\b(?:section|chapter)\b/i.test(question) || requestedHeading);
  const page = question.match(/\bpage\s+(\d+)\b/i);
  const direct = /\b(?:give|show|provide|extract|quote|reproduce|copy|display|return)\b/i.test(question)
    && !/\b(?:summari[sz]e|explain|compare|why|how|about|mean|meaning)\b/i.test(question);
  if (isSection) return { kind: 'section', section: sectionName(section[1]), direct: mode === 'qa' && direct };
  if (page) return { kind: 'page', page: Number(page[1]), direct: mode === 'qa' && direct };
  if (mode === 'summarize' || /\b(?:summari[sz]e|summary|overview|main (?:ideas|points)|key takeaways)\b/i.test(question)) return { kind: 'overview' };
  if (mode === 'actions') return { kind: 'actions' };
  return { kind: 'search' };
}

export function contextualQuery(question, history = []) {
  // New standalone questions should not inherit keywords from an unrelated old topic.
  if (!/\b(?:it|its|they|their|them|that|those|this|these|same|former|latter|also|what about|and what)\b/i.test(question)) return question;
  const recent = history.filter(message => message.role === 'user').slice(-2).map(message => message.content.slice(0, 300));
  return [...recent, question].join('\n');
}
