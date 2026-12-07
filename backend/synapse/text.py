"""PDF cleanup, heading detection and deterministic retrieval intent routing."""
import unicodedata

import regex as re
from langchain_text_splitters import RecursiveCharacterTextSplitter

ALIASES = {
    "abstract": "abstract", "introduction": "introduction", "background": "background",
    "related work": "related work", "methods": "methods?|methodology|materials and methods|approach|model architecture",
    "results": "results?|experimental results|experiments?(?: and results)?", "discussion": "discussion",
    "conclusion": "conclusions?(?: and future work)?", "limitations": "limitations?",
    "references": "references|bibliography", "future work": "future work", "acknowledgments": "acknowledg(?:e)?ments?",
}
SECTION_PATTERN = re.compile(r"^(" + "|".join(ALIASES.values()) + r")(?=$|\s*[:.\u2014\u2013-]|\s)", re.I)
STOP = set("a an the what which who when where why how is are was were be been being do does did can could would should will shall may might must to of in on at by for from with and or but if than that this these those it its they their them there as about into between across all each any only both more most much many per me my your our please give get tell show provide find explain describe write make list extract quote reproduce return display paper document documents file files notes section sections says say said according using use used information specific question answer following based".split())


def clean_text(value=""):
    text = str(value).replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "").replace("\u00ad", "").replace("\u00a0", " ")
    text = re.sub(r"[\ufb00-\ufb04]", lambda m: unicodedata.normalize("NFKC", m[0]), text)
    return re.sub(r"(\p{L})-\n(?=\p{Ll})", r"\1", text).strip()


def split_text(text, size=1000, overlap=150):
    return RecursiveCharacterTextSplitter(chunk_size=size, chunk_overlap=overlap).split_text(clean_text(text))


def section_name(value):
    label = re.sub(r"\s+", " ", value.lower()).strip()
    return next((key for key, pattern in ALIASES.items() if re.fullmatch(pattern, label, re.I)), label)


def headings(text):
    result = []
    for line in re.finditer(r"^.*$", text, re.M):
        raw, trimmed = line[0], line[0].strip()
        if not trimmed or re.search(r"\.{3,}\s*\d+\s*$", trimmed):
            continue
        md = re.match(r"^(#{1,6})\s+(.+?)\s*#*$", trimmed)
        number = re.match(r"^(\d+(?:\.\d+)*|[IVX]+)[.)]?\s+([A-Z][^.!?]{0,85})$", trimmed)
        bold = re.match(r"^\*\*(.+?)\*\*(.*)$", trimmed)
        label = md[2] if md else number[2] if number else bold[1] + bold[2] if bold else trimmed
        known = SECTION_PATTERN.match(label)
        inline = re.sub(r"^\s*[:.\u2014\u2013-]\s*", "", label[len(known[1]):]).strip() if known else ""
        if not md and not number:
            if inline and re.fullmatch(r"\d+", inline):
                continue
            if not known or (inline and section_name(known[1]) != "abstract"):
                continue
            if len(trimmed) > 130 and section_name(known[1]) != "abstract":
                continue
        if known and (not inline or section_name(known[1]) == "abstract"):
            label = known[1]
        body_start = line.start() + raw.find(inline) if inline and section_name(label) == "abstract" else line.start() + len(raw) + 1
        result.append({"name": section_name(label), "label": label, "start": line.start(), "bodyStart": body_start,
                       "depth": len(md[1]) if md else len(number[1].split(".")) if number else 1})
    return result


def terms(text):
    words = re.findall(r"[\p{L}\p{N}]+", str(text).lower())
    # JS de-duplicates before its small plural normalizer; preserve that order.
    return [re.sub(r"s$", "", word) if len(word) > 4 else word for word in dict.fromkeys(words) if len(word) > 1 and word not in STOP]


def question_plan(question, mode="qa"):
    if re.search(r"\b(?:write|draft|create|compose)\b.*\babstract\b", question, re.I):
        return {"kind": "overview"}
    names = r"abstract|introduction|background|related work|methods?|methodology|results?|experiments?|discussion|conclusions?|limitations?|references|bibliography|future work|acknowledg(?:e)?ments?"
    section = re.search(r"\b(" + names + r")\b", question, re.I)
    conceptual = re.search(r"\babstract (?:class(?:es)?|methods?|data|algebra|syntax|nouns?|types?)\b", question, re.I) and not re.search(r"\bsection\b", question, re.I)
    requested = re.search(r"\b(?:give(?: me)?|show|provide|extract|quote|reproduce|copy|summari[sz]e|explain|describe|read|display|return|list)\s+(?:(?:the|its|their|main|key)\s+){0,3}(?:" + names + r")\b", question, re.I)
    is_section = section and not conceptual and (section[1].lower() == "abstract" or re.search(r"\b(?:section|chapter)\b", question, re.I) or requested)
    page = re.search(r"\bpage\s+(\d+)\b", question, re.I)
    direct = bool(re.search(r"\b(?:give|show|provide|extract|quote|reproduce|copy|display|return)\b", question, re.I) and not re.search(r"\b(?:summari[sz]e|explain|compare|why|how|about|mean|meaning)\b", question, re.I))
    if is_section:
        return {"kind": "section", "section": section_name(section[1]), "direct": mode == "qa" and direct}
    if page:
        return {"kind": "page", "page": int(page[1]), "direct": mode == "qa" and direct}
    if mode == "summarize" or re.search(r"\b(?:summari[sz]e|summary|overview|main (?:ideas|points)|key takeaways)\b", question, re.I):
        return {"kind": "overview"}
    return {"kind": "actions" if mode == "actions" else "search"}


def contextual_query(question, history=None):
    if not re.search(r"\b(?:it|its|they|their|them|that|those|this|these|same|former|latter|also|what about|and what)\b", question, re.I):
        return question
    recent = [message["content"][:300] for message in (history or []) if message["role"] == "user"][-2:]
    return "\n".join([*recent, question])
