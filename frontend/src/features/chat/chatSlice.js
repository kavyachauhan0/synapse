import { createSlice } from '@reduxjs/toolkit';

export const chatSlice = createSlice({ name: 'chat', initialState: { conversations: [], conversationId: null, messages: [], busy: false, agents: {}, cached: false }, reducers: {
  setConversations(state, action) { state.conversations = action.payload; },
  openConversation(state, action) { state.conversationId = action.payload.id; state.messages = action.payload.messages; state.agents = {}; },
  setConversationId(state, action) { state.conversationId = action.payload; },
  addMessage(state, action) { state.messages.push(action.payload); },
  patchLast(state, action) { if (state.messages.length) Object.assign(state.messages[state.messages.length - 1], action.payload); },
  appendToken(state, action) { const last = state.messages[state.messages.length - 1]; if (last) last.content += action.payload; },
  setBusy(state, action) { state.busy = action.payload; if (action.payload) { state.agents = {}; state.cached = false; } },
  setAgent(state, action) { state.agents[action.payload.name] = action.payload; },
  setCached(state, action) { state.cached = action.payload; },
  resetChat(state) { state.conversationId = null; state.messages = []; state.agents = {}; state.cached = false; },
} });
