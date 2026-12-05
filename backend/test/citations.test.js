import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgentGraph } from '../src/agents/graph.js';
import { citedSources } from '../../frontend/src/utils/citations.js';

const sources = [
  { id: 'budget', documentId: 'notes', citation: 1, name: 'notes.md', text: 'Project notes.\n\nThe pilot budget is 15,000 INR.\n\nOther context.' },
  { id: 'tasks', documentId: 'notes', citation: 2, name: 'notes.md', text: 'Priya owns the prototype. There is no budget in this passage.' },
];

test('budget answer shows only its cited passage, including alternate bracket formats', () => {
  for (const citation of ['[1]', '\u30101\u3011', '\uff3b1\uff3d', '\u30141\u3015']) {
    assert.deepEqual(citedSources(`The pilot budget is 15,000 INR ${citation}.`, sources), [sources[0]]);
  }
  assert.deepEqual(citedSources('Budget [1]; owner [2].', sources), sources);
  assert.deepEqual(citedSources('Both facts [1, 2].', sources), sources);
});

test('uncited context, unknown citations, code, and legacy fallback lists are not supporting citations', () => {
  assert.deepEqual(citedSources('No date was specified.', sources), []);
  assert.deepEqual(citedSources('A claim [99]. Example code: `[1]`\n```js\n[2]\n```', sources), []);
  assert.deepEqual(citedSources('Budget is 15,000 INR \u30101\u3011.\n\nRetrieved passages: [1], [2].', sources), [sources[0]]);
  assert.deepEqual(citedSources('Budget is 15,000 INR.\n\nRetrieved passages: [1], [2].', sources), []);
});

test('graph preserves full evidence without manufacturing citations or appending all retrieved references', async () => {
  for (const answer of ['The budget is 15,000 INR \u30101\u3011.', 'The budget is 15,000 INR.']) {
    const events = [];
    const graph = createAgentGraph({
      config: { profile: 'cloud' },
      rag: { async retrieve() { return sources; } },
      ai: {
        async analyze({ sources: evidence }) { assert.deepEqual(evidence, sources); return 'The budget is 15,000 INR [1].'; },
        async *stream(messages) {
          assert.match(messages.at(-1)[1], /Other context\./);
          yield answer.slice(0, 15); yield answer.slice(15);
        },
      },
      emit(event, data) { events.push({ event, data }); },
    });
    const result = await graph.invoke({ question: 'What is the pilot budget?', mode: 'qa', userId: 'visitor', documents: [], history: [] });
    assert.equal(result.answer, answer);
    assert.equal(events.filter(item => item.event === 'token').map(item => item.data.text).join(''), answer);
    assert.deepEqual(events.find(item => item.event === 'sources').data.map(source => source.text), sources.map(source => source.text));
  }
});
