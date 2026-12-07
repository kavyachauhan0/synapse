import pytest

from backend.synapse.documents import extract_document
from backend.synapse.retrieval import (MAX_CONTEXT_CHARACTERS, fuse_sources, keyword_ranking, overview_sources,
                                       page_sources, section_sources, text_chunks)
from backend.tests.doubles import make_runtime, text_pdf


def document(text, **extra):
    return {"id": "research", "userId": "alice", "name": "river-study.md", "embeddingModel": "controlled-embeddings",
            "pagesContent": [{"page": 1, "text": text}], **extra}


@pytest.mark.parametrize("heading", ["Abstract", "# Abstract", "0 Abstract", "Abstract:", "Abstract\u2014", "**Abstract**", "Abstract."])
def test_abstract_extraction_and_boundaries(heading):
    found = section_sources([document(f"{heading}\nWe propose a river sensor.\n1 Introduction\nUnrelated background.")], {"section": "abstract", "direct": True})
    assert len(found) == 1 and "river sensor" in found[0]["text"] and "Unrelated" not in found[0]["text"]


def test_sections_span_real_pdf_pages_and_keep_subsections():
    pages = [{"page": 2, "text": "2 Methods\nStage one.\n2.1 Sampling\nThirty seconds."},
             {"page": 3, "text": "Stage two.\n3 Results\nMust not appear."}]
    found = section_sources([document("", pagesContent=pages)], {"section": "methods", "direct": True})
    assert [item["page"] for item in found] == [2, 3]
    assert "Thirty seconds" in found[0]["text"] and "Must not appear" not in found[-1]["text"]
    assert not page_sources([document("", pagesContent=[{"page": None, "text": "TXT content"}])], {"page": 1, "direct": True})


def test_toc_footer_and_bounded_partial_section():
    text = "Abstract ........ 1\nIntroduction .... 2\nAbstract\nThe real abstract.\n\u2217Equal contribution.\n1 Introduction\nOther."
    found = section_sources([document(text)], {"section": "abstract", "direct": True})
    assert found[0]["text"] == "The real abstract."
    found = section_sources([document("Abstract\n" + "Documented observations and measurements. " * 400)], {"section": "abstract", "direct": True})
    assert all(item["partial"] for item in found) and sum(len(item["text"]) for item in found) <= MAX_CONTEXT_CHARACTERS


def test_balanced_overview_actions_and_rank_fusion():
    docs = [document("Background " * 300 + "\n\nPriya must deliver the report by Friday."), document("The budget is 12,000 INR.", id="second")]
    chunks = text_chunks(docs)
    found = overview_sources(chunks, docs, "actions")
    assert "Priya must" in found[0]["text"] and any(item["documentId"] == "second" for item in found)
    found = fuse_sources([{**chunks[-1], "retrieval": "semantic", "score": .9}], keyword_ranking("budget INR", chunks))
    assert len(found) == 1 and found[0]["retrieval"] == "hybrid" and found[0]["citation"] == 1


async def test_owner_filter_named_paper_and_keyword_fallback():
    runtime = make_runtime()
    try:
        rag = runtime.rag
        assert await rag.retrieve("Show the abstract", "alice", [document("Abstract\nPrivate.", userId="bob")]) == []
        docs = [document("River Sensor Study\nAbstract\nRiver evidence.\nIntroduction\nOther."), document("Mountain Survey\nAbstract\nMountain evidence.\nIntroduction\nOther.", id="mountain", name="mountain.pdf")]
        found = await rag.retrieve('Give me the abstract of "Mountain Survey"', "alice", docs)
        assert found and all(item["documentId"] == "mountain" for item in found)
        runtime.qdrant_fixture.semantic_score = .05
        found = await rag.retrieve("Who closed ZX-9041?", "alice", [document("Incident ZX-9041 was closed by Meera.")])
        assert "Meera" in found[0]["text"] and found[0]["retrieval"] == "keyword"
        query = runtime.qdrant_fixture.requests[-1][2]
        assert query["filter"]["must"][0]["match"]["value"] == "alice"
    finally:
        await runtime.close()


def test_pdf_page_count_empty_scans_and_invalid_pdf():
    with pytest.raises(Exception, match="25 pages"):
        extract_document(text_pdf([["text"]] * 26), "pdf")
    assert extract_document(text_pdf([[]]), "pdf")[0]["text"] == ""
    with pytest.raises(Exception, match="could not be read"):
        extract_document(b"%PDF-broken", "pdf")
