import { configureStore } from '@reduxjs/toolkit';
import { authSlice as auth } from '../features/auth/authSlice';
import { documentsSlice as documents } from '../features/documents/documentsSlice';
import { chatSlice as chat } from '../features/chat/chatSlice';

export const actions = { ...auth.actions, ...documents.actions, ...chat.actions };
export const store = configureStore({ reducer: { auth: auth.reducer, documents: documents.reducer, chat: chat.reducer } });
