"""Hybrid ranking and section/page extraction from authorized saved document text."""
import hashlib
import math

import regex as re

from .text import clean_text, headings, split_text, terms

MAX_CONTEXT_CHARACTERS = 10000


def source_key(source):
    return f"{source['documentId']}:{source.get('page') or ''}:" + re.sub(r"\s+", " ", clean_text(source["text"]))


def source(document, page, text, retrieval, **extra):
    # IDs are stable identifiers for a passage; persisted vector IDs remain unchanged.
    digest = hashlib.sha256(f"{document['id']}:{page}:{text}".encode()).hexdigest()[:24]
    return {"id": digest, "documentId": document["id"], "userId": document.get("userId"), "name": document["name"],
            "page": page or None, "text": text, "score": None, "retrieval": retrieval, **extra}


def mentioned_documents(question, documents):
    quoted = re.findall(r'["\u201c]([^"\u201d]{5,})["\u201d]', question)
    def normalize(text):
        return re.sub(r"[^\p{L}\p{N}]+", " ", clean_text(text).lower()).strip()
    query = normalize(question)
    matches = []
    for document in documents:
        pages = document.get("pagesContent") or []
        titles = [re.sub(r"[-_]", " ", re.sub(r"\.[^.]+$", "", document.get("name", "")))]
        if pages:
            titles += [line for line in pages[0]["text"].split("\n")[:12] if len(line) <= 130]
        if any(len(value := normalize(title)) >= 5 and ((len(terms(title)) >= 2 and value in query) or any(normalize(name) == value for name in quoted)) for title in titles):
            matches.append(document)
    return matches or documents


def text_chunks(documents):
    return [source(document, page.get("page"), text, "keyword") for document in documents
            for page in document.get("pagesContent", []) for text in split_text(page["text"])]


def bounded_sources(candidates, maximum=8):
    seen, result, total = set(), [], 0
    for candidate in candidates:
        key = source_key(candidate)
        text = candidate.get("text", "")
        if key in seen or not text.strip() or len(result) >= maximum or total + len(text) > MAX_CONTEXT_CHARACTERS:
            continue
        seen.add(key)
        total += len(text)
        item = {key: value for key, value in candidate.items() if key not in {"keywordWeight", "hits"}}
        result.append({**item, "citation": len(result) + 1})
    return result


def section_sources(documents, plan):
    result = []
    for document in documents:
        pages, offset = [], 0
        for page in document.get("pagesContent", []):
            text = clean_text(page["text"])
            pages.append({**page, "text": text, "start": offset, "end": offset + len(text)})
            offset += len(text) + 1
        full = "\n".join(page["text"] for page in pages)
        marks = headings(full)
        mark = next((item for item in marks if item["name"] == plan["section"]), None)
        if not mark:
            continue
        following = next((item for item in marks if item["start"] > mark["start"] and item["depth"] <= mark["depth"]), None)
        end = following["start"] if following else len(full)
        if plan["section"] == "abstract":
            footer = re.search(r"^(?:[\u2217*\u2020\u2021]\s*\S|\d+(?:st|nd|rd|th) Conference\b|arXiv:)", full[mark["bodyStart"]:end], re.M | re.I)
            if footer:
                end = mark["bodyStart"] + footer.start()
        for page in pages:
            start, stop = max(page["start"], mark["bodyStart"]), min(page["end"], end)
            text = full[start:stop].strip() if stop > start else ""
            if text:
                result += [source(document, page.get("page"), part, "section", section=plan["section"], directQuote=plan["direct"]) for part in split_text(text, 2000, 0)]
    bounded = bounded_sources(result, 12)
    return [{**item, "partial": len(bounded) < len(result)} for item in bounded]


def page_sources(documents, plan):
    result = [source(document, page.get("page"), part, "page", directQuote=plan["direct"])
              for document in documents for page in document.get("pagesContent", []) if page.get("page") == plan["page"]
              for part in split_text(page["text"], 2000, 0)]
    bounded = bounded_sources(result, 12)
    return [{**item, "partial": len(bounded) < len(result)} for item in bounded]


def keyword_ranking(query, chunks):
    query_terms = terms(query)
    token_sets = [set(terms(chunk["text"])) for chunk in chunks]
    frequency = {term: sum(term in tokens for tokens in token_sets) for term in query_terms}
    ranked = []
    for chunk, tokens in zip(chunks, token_sets):
        hits = [term for term in query_terms if term in tokens]
        if len(hits) < min(2, len(query_terms)) or not hits:
            continue
        weight = sum(1 + math.log((len(chunks) + 1) / (frequency[term] + 1)) for term in hits)
        ranked.append({**chunk, "keywordWeight": weight, "hits": len(hits)})
    return sorted(ranked, key=lambda item: -item["keywordWeight"])


def overview_sources(chunks, documents, mode):
    selected = []
    def priority(chunk):
        for i, label in enumerate(("conclusions?", "results?", "abstract", "limitations?")):
            if re.search(r"(?:^|\n)\s*(?:#{1,6}\s*)?(?:\d+(?:\.\d+)*\s+)?" + label + r"\b", chunk["text"], re.I):
                return i
        return 9
    for document in documents:
        group = [chunk for chunk in chunks if chunk["documentId"] == document["id"]]
        if not group:
            selected.append([])
            continue
        if mode == "actions":
            group.sort(key=lambda item: -len(re.findall(r"\b(?:must|should|needs? to|deadline|due|owner|action|todo)\b", item["text"], re.I)))
            order = group
        else:
            indices = sorted((i for i, chunk in enumerate(group) if priority(chunk) < 9), key=lambda i: priority(group[i]))
            findings = [group[j] for i in indices for j in (i, i + 1) if j < len(group)]
            order = [group[0], *findings, group[-1], group[len(group) // 2], *group]
        selected.append(order)
    interleaved = [{**group[i], "retrieval": "overview"} for i in range(max((len(group) for group in selected), default=0)) for group in selected if i < len(group)]
    return bounded_sources(interleaved)


def fuse_sources(semantic, lexical, maximum=6):
    scores = {}
    for items in (semantic, lexical):
        for index, item in enumerate(items):
            key = source_key(item)
            previous = scores.get(key)
            scores[key] = {"source": {**previous["source"], "retrieval": "hybrid"} if previous else item,
                           "rank": (previous["rank"] if previous else 0) + 1 / (61 + index)}
    return bounded_sources([item["source"] for item in sorted(scores.values(), key=lambda item: -item["rank"])], maximum)
