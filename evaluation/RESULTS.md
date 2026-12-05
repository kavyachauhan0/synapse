# Synapse answer-quality evaluation

Generated: 2026-12-05T11:55:49.027Z.

Chat model: **openai/gpt-oss-20b**. Embeddings: **sentence-transformers/all-minilm-l6-v2**.

Benchmark version: 4. Planned questions: **50**. Attempted: **33**. Completed answers: **31**. Request failures: **2**.

Pipeline version: **8**. Response paths: **28 generated**, **2 directly extracted**, **1 not-found notices**.

Samples: **10 documents** covering plans, policies, invoices, visitor information, experiments, a research-style paper, release notes, and operations guidance. Cases include lookups, paraphrases, calculations, multiple-document questions, section extraction, summaries, action items, follow-ups, conflicting values, and missing information.

## Simple summary

This run is incomplete. Treat these numbers as partial results, not the score for the full benchmark.

| Metric | Result | What it means |
| --- | --- | --- |
| Reference-answer pass rate | 90.9% (30/33) | Questions whose answers contain every expected reference fact and avoid configured incorrect claims. Includes missing-information questions. |
| Evidence retrieval hit rate | 96.4% (27/28) | Answerable questions where the passages actually sent through the graph contain all required reference evidence. |
| Average response time | 4.44 s | Average workflow time across generated answers and direct extraction/not-found paths. Caching is off; indexing and inter-question pauses are excluded. Lower is faster. |

Missing-information checks: **5/5** passed. The expected behavior is to acknowledge that a fact was not specified.

## How to explain these metrics in an interview

- Answer pass rate: "I compared generated answers against known reference facts."
- Retrieval hit rate: "I checked whether the model actually received the evidence needed for the question."
- Response time: "I timed the real uncached retrieval-and-generation pipeline."

## Per-question results

| Question | Level | Answer | Evidence | Time |
| --- | --- | --- | --- | --- |
| What is the Cedar pilot budget? | easy | Pass | Pass | 2.15 s |
| Which database did Cedar choose, and why? | easy | Pass | Pass | 5.67 s |
| What two accessibility requirements does Cedar have? | medium | Fail | Fail | 0.08 s |
| On what exact date must Sam deliver the sample catalog? | missing information | Pass | N/A | 3.76 s |
| What is the Harbor pilot budget? | easy | Pass | Pass | 3.78 s |
| How many items can a student borrow at once and for how long normally? | medium | Pass | Pass | 8.10 s |
| How long before the due time are Harbor reminder emails sent, and who handles failures with what retry delay? | multiple documents | Pass | Pass | 3.25 s |
| Which hosting company was chosen for Harbor? | missing information | Pass | N/A | 5.72 s |
| Can the first Cedar release take online payments or provide a mobile app? | paraphrase | Pass | Pass | 5.03 s |
| How much larger is the Harbor pilot budget than the Cedar pilot budget? Give the difference in INR. | multiple documents + calculation | Pass | Pass | 6.03 s |
| Is a bank statement enough for a Birch reimbursement claim, and which documents are required? | paraphrase | Pass | Pass | 2.88 s |
| For a Birch trip costing 8,000 INR, whose approval is required and when? | conditional rule | Fail | Pass | 4.76 s |
| Compare the request submission deadline before departure with the claim deadline after returning. | comparison | Pass | Pass | 4.51 s |
| What is the maximum international hotel reimbursement per night? | missing information | Pass | N/A | 2.21 s |
| How many microphone kits are on invoice BR-1042 and what is the price per kit? | easy | Pass | Pass | 4.61 s |
| Add the microphone-kit line total and projector line total. What is the total before the discount? | calculation | Pass | Pass | 5.65 s |
| After subtracting the club discount from the subtotal, how much is payable? | calculation | Pass | Pass | 7.31 s |
| What GST percentage was charged on BR-1042? | missing information | Pass | N/A | 8.82 s |
| What is the last admission time on Saturday? | calculation | Pass | Pass | 3.85 s |
| How many INR cheaper is student admission than adult admission? | comparison + calculation | Pass | Pass | 5.10 s |
| For a Birch club museum trip with 18 visitors costing 8,000 INR, what venue booking and club approval are required? | multiple documents | Pass | Pass | 9.03 s |
| By what percentage did average response time decrease from Configuration A to B? | calculation | Pass | Pass | 7.16 s |
| Which configuration had higher throughput, and what was its throughput? | comparison | Pass | Pass | 6.05 s |
| Do the experiment results prove that Configuration B answers questions more accurately? | false premise | Pass | Pass | 4.16 s |
| Give me the abstract of "Tidal Sensor Study" | section extraction | Pass | Pass | 0.02 s |
| According to the abstract, which firmware version was used? | section boundary | Pass | Pass | 1.82 s |
| Summarize the abstract of Tidal Sensor Study. | section summary | Pass | Pass | 6.30 s |
| Explain the methods section: how often did the sensor sample and what was the comparison baseline? | section question | Pass | Pass | 3.58 s |
| What were the median and largest measurement errors? | robustness | Pass | Pass | 4.87 s |
| Show the conclusion section. | section extraction | Pass | Pass | 0.01 s |
| Explain the limitations section. | section question | Pass | Pass | 1.33 s |
| Show the acknowledgments section. | missing information | Pass | N/A | 0.01 s |
| Summarize this paper, including its main measurement result and recommendation. | document overview | Fail | Pass | 2.06 s |
| What explicit task does Mira own and when is it due? | action extraction | Not run | Not run | N/A |
| Who closed incident ZX-9041 and which feature did it affect? | exact identifier | Not run | Not run | N/A |
| By how many rows did the CSV export limit increase in release 2.4? | calculation | Not run | Not run | N/A |
| What is the current export API path, and which old path is deprecated? | exact text | Not run | Not run | N/A |
| Which Node.js runtime is supported? | robustness | Not run | Not run | N/A |
| Can this release export XLSX spreadsheets? | unsupported feature | Not run | Not run | N/A |
| What exact date must Omar complete his sample CSV review? | missing information | Not run | Not run | N/A |
| List the follow-up tasks, their owners and any specified deadlines. | action extraction | Not run | Not run | N/A |
| Compare log retention with archived incident report retention. | comparison | Not run | Not run | N/A |
| Is the proposed 11,500 INR maintenance allowance approved? What original allowance is recorded? | conflicting values | Not run | Not run | N/A |
| Who approved the proposed maintenance allowance and on what date? | missing information | Not run | Not run | N/A |
| How many rows can an Analyst export per request and whose approval is needed? | Markdown table | Not run | Not run | N/A |
| Who coordinates incidents, and how quickly must critical incidents be acknowledged? | robustness | Not run | Not run | N/A |
| What is the password-reset process? | missing information | Not run | Not run | N/A |
| What is the archive-permissions review deadline and owner? | end of document | Not run | Not run | N/A |
| How does the release-wide CSV export maximum compare with the Analyst allowance in the handbook? | multiple documents | Not run | Not run | N/A |
| Which feature did it affect? | follow-up | Not run | Not run | N/A |

## What needs attention

### cedar-accessibility

Question: What two accessibility requirements does Cedar have?

Reference: Keyboard navigation and readable text contrast.

Generated: (no answer)

Request error: A required service is temporarily unavailable. Please try again shortly.

The returned passages did not contain all expected evidence. Investigate retrieval/ranking or evidence handling before blaming the model.

### travel-approval

Question: For a Birch trip costing 8,000 INR, whose approval is required and when?

Reference: The club coordinator must approve before any booking.

Generated: Approval must come from the club coordinator, and the request must be submitted at least seven calendar days before the trip’s departure. [1]

Review the expected facts and generated wording. This may be an answer error, an invented detail, or a limitation of the configured pattern matchers.

### tidal-overview

Question: Summarize this paper, including its main measurement result and recommendation.

Reference: Median error 2.5 centimetres; a larger calibration trial is recommended; flood-warning use is not supported.

Generated: (no answer)

Request error: The AI provider is busy or its demo allowance has been reached. Please wait a minute and try again.

## Setup error

Stopped early after a provider allowance/rate-limit error. Wait for your provider window to reset, then run again; remaining questions were not run.

Scoring note: The same saved responses were rescored after accepting equivalent LaTeX percentage formatting and ordinary absent-information wording, including plural "documents do not specify". Negative tests still reject wrong values and invented dates; no answers or reference facts were changed.


## What this result does and does not show

- Generated answers use real Groq calls and ordinary search uses Qdrant plus keyword ranking. Section/page requests use saved extracted text; direct quotes and explicit missing-section notices do not call a model. Responses were not mocked. Caching is off; only designated follow-up cases receive fixture history. This is not a deployment test.
- This is a small reference benchmark, not overall accuracy on every document. Matching checks known facts and configured wrong claims; it can miss subtle errors or reject valid paraphrases. It does not measure full faithfulness or citation correctness.
- 8 missing-information questions count toward answer scoring but not evidence retrieval, because they have no answer passage. Failed attempted requests count as failed checks; questions not attempted are Not run. No completed answers means Not measured.
- Full generated answers and source passages are saved locally in evaluation/runs/latest.json. Keep the dataset size and model name with any resume claim.
