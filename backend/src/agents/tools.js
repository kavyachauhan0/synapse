import { tool } from 'langchain';
import { z } from 'zod';

// Tools are scoped by the server before invocation. Model text never selects an account.
export function createRetrievalTool(rag, { userId, documents, signal, question, mode }) {
  return tool(async ({ query }) => JSON.stringify(await rag.retrieve(query, userId, documents, signal, undefined, { question, mode })), {
    name: 'search_authorized_documents', description: 'Search only the current account\'s selected documents for supporting passages.',
    schema: z.object({ query: z.string().min(1).max(5000) }),
  });
}

export function createEvidenceTool(sources) {
  return tool(async () => JSON.stringify(inspectEvidence(sources)), {
    name: 'inspect_retrieved_evidence', description: 'Count retrieved documents and extract explicit candidate action sentences from the authorized passages.',
    schema: z.object({}).strict(),
  });
}

// Bounded, deterministic tools: documents never cause shell commands or external requests.
export function inspectEvidence(sources) {
  const actionPattern = /\b(todo|must|should|needs? to|action|deadline|due|will|assign|owner)\b/i;
  return {
    sourceCount: new Set(sources.map(source => source.documentId)).size,
    passageCount: sources.length,
    actionCandidates: sources.flatMap(source => source.text.split(/\n|(?<=[.!?])\s+/)
      .filter(line => actionPattern.test(line)).slice(0, 3)
      .map(line => ({ citation: source.citation, text: line.trim().slice(0, 350) }))).slice(0, 10),
  };
}

export const instructions = {
  qa: 'Answer the question directly using the provided passages. Be precise and distinguish facts from suggestions.',
  summarize: 'Summarize the relevant retrieved passages. Organize the main ideas with short headings. State that coverage is limited to the retrieved passages; do not claim to have read entire documents.',
  actions: 'Extract actionable tasks supported by the passages. Use a Markdown table with Action, Owner, Due date, Source. Write "Not specified" for missing owners or dates. Do not invent deadlines or tasks. If there are no explicit tasks, say so.',
};
