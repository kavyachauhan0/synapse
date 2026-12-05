# Archived baseline: benchmark v3, before retrieval improvements

This historical 24-question report predates pipeline version 7 and the expanded benchmark. Use RESULTS.md for the latest run.

# Synapse answer-quality evaluation

Generated: 2026-12-05T10:02:38.027Z.

Chat model: **openai/gpt-oss-20b**. Embeddings: **sentence-transformers/all-minilm-l6-v2**.

Benchmark version: 3. Planned questions: **24**. Attempted: **24**. Completed answers: **24**. Request failures: **0**.

Samples: **7 documents** covering project plans, a handover, a travel policy, an invoice, a visitor guide, and experiment notes. Questions include lookups, paraphrases, comparisons, calculations, multiple-document questions, false premises, and missing information.

## Simple summary

All checks passed on this small benchmark: the tested facts were retrieved and answered correctly by the configured reference rules. This does not guarantee correctness on other documents.

| Metric | Result | What it means |
| --- | --- | --- |
| Reference-answer pass rate | 100.0% (24/24) | Questions whose answers contain every expected reference fact and avoid configured incorrect claims. Includes missing-information questions. |
| Evidence retrieval hit rate | 100.0% (20/20) | Answerable questions where the passages actually sent through the graph contain all required reference evidence. |
| Average response time | 4.76 s | Average time for retrieval, analysis, and answer generation. Caching is off; indexing and the pause between questions are excluded. Lower is faster. |

Missing-information checks: **4/4** passed. The expected behavior is to acknowledge that a fact was not specified.

## How to explain these metrics in an interview

- Answer pass rate: "I compared generated answers against known reference facts."
- Retrieval hit rate: "I checked whether the model actually received the evidence needed for the question."
- Response time: "I timed the real uncached retrieval-and-generation pipeline."

## Per-question results

| Question | Level | Answer | Evidence | Time |
| --- | --- | --- | --- | --- |
| What is the Cedar pilot budget? | easy | Pass | Pass | 2.12 s |
| Which database did Cedar choose, and why? | easy | Pass | Pass | 2.91 s |
| What two accessibility requirements does Cedar have? | medium | Pass | Pass | 4.99 s |
| On what exact date must Sam deliver the sample catalog? | missing information | Pass | N/A | 3.42 s |
| What is the Harbor pilot budget? | easy | Pass | Pass | 6.06 s |
| How many items can a student borrow at once and for how long normally? | medium | Pass | Pass | 2.28 s |
| How long before the due time are Harbor reminder emails sent, and who handles failures with what retry delay? | multiple documents | Pass | Pass | 19.66 s |
| Which hosting company was chosen for Harbor? | missing information | Pass | N/A | 6.72 s |
| Can the first Cedar release take online payments or provide a mobile app? | paraphrase | Pass | Pass | 3.80 s |
| How much larger is the Harbor pilot budget than the Cedar pilot budget? Give the difference in INR. | multiple documents + calculation | Pass | Pass | 4.01 s |
| Is a bank statement enough for a Birch reimbursement claim, and which documents are required? | paraphrase | Pass | Pass | 4.48 s |
| For a Birch trip costing 8,000 INR, whose approval is required and when? | conditional rule | Pass | Pass | 4.90 s |
| Compare the request submission deadline before departure with the claim deadline after returning. | comparison | Pass | Pass | 2.65 s |
| What is the maximum international hotel reimbursement per night? | missing information | Pass | N/A | 2.29 s |
| How many microphone kits are on invoice BR-1042 and what is the price per kit? | easy | Pass | Pass | 4.03 s |
| Add the microphone-kit line total and projector line total. What is the total before the discount? | calculation | Pass | Pass | 4.95 s |
| After subtracting the club discount from the subtotal, how much is payable? | calculation | Pass | Pass | 5.00 s |
| What GST percentage was charged on BR-1042? | missing information | Pass | N/A | 2.94 s |
| What is the last admission time on Saturday? | calculation | Pass | Pass | 2.74 s |
| How many INR cheaper is student admission than adult admission? | comparison + calculation | Pass | Pass | 6.91 s |
| For a Birch club museum trip with 18 visitors costing 8,000 INR, what venue booking and club approval are required? | multiple documents | Pass | Pass | 3.02 s |
| By what percentage did average response time decrease from Configuration A to B? | calculation | Pass | Pass | 3.91 s |
| Which configuration had higher throughput, and what was its throughput? | comparison | Pass | Pass | 4.72 s |
| Do the experiment results prove that Configuration B answers questions more accurately? | false premise | Pass | Pass | 5.64 s |

## What this result does and does not show

- Real model calls and Qdrant retrieval were used; answers were not mocked. Caching and conversation history were off. This is not a deployment test.
- This is a small reference benchmark, not overall accuracy on every document. Matching checks known facts and configured wrong claims; it can miss subtle errors or reject valid paraphrases. It does not measure full faithfulness or citation correctness.
- 4 missing-information questions count toward answer scoring but not evidence retrieval, because they have no answer passage. Failed attempted requests count as failed checks; questions not attempted are Not run. No completed answers means Not measured.
- Full generated answers and source passages are saved locally in evaluation/runs/latest.json. Keep the dataset size and model name with any resume claim.
