# Synapse answer-quality evaluation

> Historical JavaScript run from 6 December 2026, before the Python migration. These scores have not been re-measured for Python. Run `npm run evaluate` to replace this report with current Python results.

Generated: 2026-12-06T03:08:44.645Z.

Chat model: **openai/gpt-oss-20b**. Embeddings: **sentence-transformers/all-minilm-l6-v2**.

Benchmark version: 4. Planned questions: **50**. Attempted: **50**. Completed answers: **49**. Request failures: **1**.

Pipeline version: **9**. Response paths: **46 generated**, **2 directly extracted**, **1 not-found notices**.

Samples: **10 documents** covering plans, policies, invoices, visitor information, experiments, a research-style paper, release notes, and operations guidance. Cases include lookups, paraphrases, calculations, multiple-document questions, section extraction, summaries, action items, follow-ups, conflicting values, and missing information.

## Simple summary

This run is incomplete. Treat these numbers as partial results, not the score for the full benchmark.

| Metric | Result | What it means |
| --- | --- | --- |
| Reference-answer pass rate | 98.0% (49/50) | Questions whose answers contain every expected reference fact and avoid configured incorrect claims. Includes missing-information questions. |
| Evidence retrieval hit rate | 97.6% (41/42) | Answerable questions where the passages actually sent through the graph contain all required reference evidence. |
| Average response time | 1.55 s | Average workflow time across generated answers and direct extraction/not-found paths. Caching is off; indexing and inter-question pauses are excluded. Lower is faster. |

Missing-information checks: **8/8** passed. The expected behavior is to acknowledge that a fact was not specified.

## How to explain these metrics in an interview

- Answer pass rate: "I compared generated answers against known reference facts."
- Retrieval hit rate: "I checked whether the model actually received the evidence needed for the question."
- Response time: "I timed the real uncached retrieval-and-generation pipeline."

## Per-question results

| Question | Level | Answer | Evidence | Time |
| --- | --- | --- | --- | --- |
| What is the Cedar pilot budget? | easy | Pass | Pass | 0.90 s |
| Which database did Cedar choose, and why? | easy | Pass | Pass | 1.85 s |
| What two accessibility requirements does Cedar have? | medium | Pass | Pass | 1.21 s |
| On what exact date must Sam deliver the sample catalog? | missing information | Pass | N/A | 2.09 s |
| What is the Harbor pilot budget? | easy | Pass | Pass | 1.68 s |
| How many items can a student borrow at once and for how long normally? | medium | Pass | Pass | 1.89 s |
| How long before the due time are Harbor reminder emails sent, and who handles failures with what retry delay? | multiple documents | Fail | Fail | 0.05 s |
| Which hosting company was chosen for Harbor? | missing information | Pass | N/A | 1.73 s |
| Can the first Cedar release take online payments or provide a mobile app? | paraphrase | Pass | Pass | 1.64 s |
| How much larger is the Harbor pilot budget than the Cedar pilot budget? Give the difference in INR. | multiple documents + calculation | Pass | Pass | 1.91 s |
| Is a bank statement enough for a Birch reimbursement claim, and which documents are required? | paraphrase | Pass | Pass | 2.01 s |
| For a Birch trip costing 8,000 INR, whose approval is required and when? | conditional rule | Pass | Pass | 1.82 s |
| Compare the request submission deadline before departure with the claim deadline after returning. | comparison | Pass | Pass | 1.37 s |
| What is the maximum international hotel reimbursement per night? | missing information | Pass | N/A | 1.84 s |
| How many microphone kits are on invoice BR-1042 and what is the price per kit? | easy | Pass | Pass | 1.77 s |
| Add the microphone-kit line total and projector line total. What is the total before the discount? | calculation | Pass | Pass | 2.00 s |
| After subtracting the club discount from the subtotal, how much is payable? | calculation | Pass | Pass | 1.83 s |
| What GST percentage was charged on BR-1042? | missing information | Pass | N/A | 1.79 s |
| What is the last admission time on Saturday? | calculation | Pass | Pass | 1.97 s |
| How many INR cheaper is student admission than adult admission? | comparison + calculation | Pass | Pass | 1.68 s |
| For a Birch club museum trip with 18 visitors costing 8,000 INR, what venue booking and club approval are required? | multiple documents | Pass | Pass | 1.68 s |
| By what percentage did average response time decrease from Configuration A to B? | calculation | Pass | Pass | 1.74 s |
| Which configuration had higher throughput, and what was its throughput? | comparison | Pass | Pass | 1.81 s |
| Do the experiment results prove that Configuration B answers questions more accurately? | false premise | Pass | Pass | 1.82 s |
| Give me the abstract of "Tidal Sensor Study" | section extraction | Pass | Pass | 0.01 s |
| According to the abstract, which firmware version was used? | section boundary | Pass | Pass | 0.93 s |
| Summarize the abstract of Tidal Sensor Study. | section summary | Pass | Pass | 1.56 s |
| Explain the methods section: how often did the sensor sample and what was the comparison baseline? | section question | Pass | Pass | 1.12 s |
| What were the median and largest measurement errors? | robustness | Pass | Pass | 1.64 s |
| Show the conclusion section. | section extraction | Pass | Pass | 0.01 s |
| Explain the limitations section. | section question | Pass | Pass | 1.32 s |
| Show the acknowledgments section. | missing information | Pass | N/A | 0.01 s |
| Summarize this paper, including its main measurement result and recommendation. | document overview | Pass | Pass | 1.60 s |
| What explicit task does Mira own and when is it due? | action extraction | Pass | Pass | 1.07 s |
| Who closed incident ZX-9041 and which feature did it affect? | exact identifier | Pass | Pass | 1.69 s |
| By how many rows did the CSV export limit increase in release 2.4? | calculation | Pass | Pass | 1.88 s |
| What is the current export API path, and which old path is deprecated? | exact text | Pass | Pass | 1.49 s |
| Which Node.js runtime is supported? | robustness | Pass | Pass | 1.91 s |
| Can this release export XLSX spreadsheets? | unsupported feature | Pass | Pass | 1.73 s |
| What exact date must Omar complete his sample CSV review? | missing information | Pass | N/A | 1.71 s |
| List the follow-up tasks, their owners and any specified deadlines. | action extraction | Pass | Pass | 1.09 s |
| Compare log retention with archived incident report retention. | comparison | Pass | Pass | 1.89 s |
| Is the proposed 11,500 INR maintenance allowance approved? What original allowance is recorded? | conflicting values | Pass | Pass | 1.33 s |
| Who approved the proposed maintenance allowance and on what date? | missing information | Pass | N/A | 1.70 s |
| How many rows can an Analyst export per request and whose approval is needed? | Markdown table | Pass | Pass | 1.32 s |
| Who coordinates incidents, and how quickly must critical incidents be acknowledged? | robustness | Pass | Pass | 1.56 s |
| What is the password-reset process? | missing information | Pass | N/A | 1.73 s |
| What is the archive-permissions review deadline and owner? | end of document | Pass | Pass | 1.93 s |
| How does the release-wide CSV export maximum compare with the Analyst allowance in the handbook? | multiple documents | Pass | Pass | 2.09 s |
| Which feature did it affect? | follow-up | Pass | Pass | 1.46 s |

## What needs attention

### harbor-email

Question: How long before the due time are Harbor reminder emails sent, and who handles failures with what retry delay?

Reference: 24 hours before the due time; Dev handles failures, with retries after five minutes.

Generated: (no answer)

Request error: A required service is temporarily unavailable. Please try again shortly.

The returned passages did not contain all expected evidence. Investigate retrieval/ranking or evidence handling before blaming the model.


## What this result does and does not show

- Generated answers use real Groq calls and ordinary search uses Qdrant plus keyword ranking. Section/page requests use saved extracted text; direct quotes and explicit missing-section notices do not call a model. Responses were not mocked. Caching is off; only designated follow-up cases receive fixture history. This is not a deployment test.
- This is a small reference benchmark, not overall accuracy on every document. Matching checks known facts and configured wrong claims; it can miss subtle errors or reject valid paraphrases. It does not measure full faithfulness or citation correctness.
- 8 missing-information questions count toward answer scoring but not evidence retrieval, because they have no answer passage. Failed attempted requests count as failed checks; questions not attempted are Not run. No completed answers means Not measured.
- Full generated answers and source passages are saved locally in evaluation/runs/latest.json. Keep the dataset size and model name with any resume claim.
