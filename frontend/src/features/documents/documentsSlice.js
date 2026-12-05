import { createSlice } from '@reduxjs/toolkit';

export const documentsSlice = createSlice({ name: 'documents', initialState: { items: [], selected: [] }, reducers: {
  setDocuments(state, action) { state.items = action.payload; state.selected = state.selected.filter(id => action.payload.some(doc => doc.id === id && doc.status === 'ready')); },
  toggleDocument(state, action) { state.selected = state.selected.includes(action.payload) ? state.selected.filter(id => id !== action.payload) : [...state.selected, action.payload]; },
  clearSelected(state) { state.selected = []; },
} });
