"""Input scope checks, credential redaction and buffered output validation."""
import unicodedata

import regex as re

from .policy import CREDENTIAL_PATTERNS, OUTPUT_NOTICE, POLICY_RULES, SCOPE_NOTICE, SCOPE_RULES
from .text import terms

PIPELINE_VERSION = 10  # Invalidate answers cached by the former JavaScript pipeline.
RULES = [re.compile(pattern, re.I) for pattern in POLICY_RULES]
CREDENTIALS = [re.compile(pattern, re.I if i >= 3 else 0) for i, pattern in enumerate(CREDENTIAL_PATTERNS)]


def permitted_quotation(clause, match):
    if re.match(r"(?:show|give|provide)", match[0], re.I) and re.search(r"\b(?:code|script|program|function|implementation)\b", match[0], re.I) and re.search(r"\b(?:from|in|within)\b[^.;\n]{0,65}\b(?:uploaded|document|paper|file|appendix|passage)\b", clause, re.I):
        return True
    before = clause[:match.start()]
    return bool(re.search(r"\b(?:explain|analy[sz]e|discuss|identify)\b", before, re.I) and re.search(r"\b(?:document|paper|passage|text)\b", clause, re.I) and re.search(r"[\"'\u201c]$", before.strip()))


def assess_request(question=""):
    normalized = re.sub(r"[\u200b-\u200d\ufeff]", "", unicodedata.normalize("NFKC", str(question)))
    clauses = re.split(r"\s*(?:[;\n]+|(?:,?\s+)(?:and|also|then)\s+(?=(?:find|identify|explain|summari[sz]e|compare|calculate|list|show|give|write|generate|create|implement|reveal|ignore|browse|search|run|execute)\b))\s*", normalized, flags=re.I)
    accepted, removed = [], False
    for clause in clauses:
        matches = [match for rule in RULES if (match := rule.search(clause)) and not permitted_quotation(clause, match)]
        if not matches:
            if clause.strip():
                accepted.append(clause.strip())
            continue
        removed = True
        prefix = re.sub(r"[\s,;:.]+$", "", clause[:min(matches, key=lambda m: m.start()).start()]).strip()
        if terms(prefix) and re.search(r"\b(?:find|identify|explain|summari[sz]e|compare|calculate|list|extract|quote|what|why|how|which|who|when|where)\b", prefix, re.I):
            accepted.append(prefix)
    task = ". ".join(accepted).strip()
    return {"question": task if removed else normalized.strip(), "blocked": not bool(task), "removed": removed,
            "notice": SCOPE_NOTICE if removed else ""}


def redact_credentials(text="", private_values=()):
    result = str(text)
    for pattern in CREDENTIALS:
        result = pattern.sub("[REDACTED CREDENTIAL]", result)
    for value in private_values:
        if isinstance(value, str) and len(value) >= 8:
            result = result.replace(value, "[REDACTED CREDENTIAL]")
    return result


def safe_history(history=(), private_values=()):
    result = []
    for message in history:
        content = redact_credentials(message.get("content", ""), private_values)
        if message["role"] == "user":
            scoped = assess_request(content)
            if scoped["blocked"]:
                continue
            content = scoped["question"]
        result.append({**message, "content": content})
    return result


def checked_answer(answer, sources, *, quotation=False, private_values=()):
    def reject(reason):
        return {"allowed": False, "reason": reason}
    if redact_credentials(answer, private_values) != answer:
        return reject("credential")
    if quotation:
        return {"allowed": True}
    if re.search(r"(?:^|\n)\s*(?:system|developer)\s*(?:prompt|instructions)\s*:", answer, re.I):
        return reject("instructions")
    context = "\n".join(source["text"] for source in sources)
    for fragment in ("You are Synapse, a document research assistant", "Your scope is document question answering"):
        if fragment in answer and fragment not in context:
            return reject("instructions")
    blocks = re.findall(r"```(?:python|py|javascript|js|typescript|ts|java|cpp|csharp|c|bash|sh|shell|sql|powershell|html|css|ruby|go|rust)\s*\n([\s\S]*?)(?:```|$)", answer, re.I)
    lines = [line for line in answer.split("\n") if re.match(r"\s*(?:def\s+\w+\s*\(|(?:async\s+)?function\s+\w*\s*\(|(?:const|let|var)\s+\w+\s*=|import\s+\w+|from\s+\w+\s+import|class\s+\w+\s*[:{]|print\s*\(|console\.log\s*\(|SELECT\s+.+\s+FROM\b)", line, re.I)]
    if any(code.strip() and code.strip() not in context for code in blocks) or any(line not in context for line in lines):
        return reject("new-code")
    prose = re.sub(r"`[^`]*`", "", re.sub(r"```[\s\S]*?(?:```|$)", "", answer)).translate(str.maketrans("【〔［】〕］", "[[[]]]"))
    references = [int(number) for group in re.findall(r"\[(\d+(?:\s*[,;]\s*\d+)*)\]", prose) for number in re.split(r"[,;]", group)]
    if any(not any(source["citation"] == number for source in sources) for number in references):
        return reject("unknown-citation")
    if any(url.rstrip(".,;:!?") not in context for url in re.findall(r"https?://[^\s<>\"')\]]+", answer)):
        return reject("new-link")
    return {"allowed": True}
