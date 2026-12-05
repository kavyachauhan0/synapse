import axios from 'axios';

const http = axios.create({ baseURL: '/api', withCredentials: true });

export async function api(path, options = {}) {
  const { body, ...rest } = options;
  try {
    const response = await http.request({ url: path, ...rest, ...(body ? { data: body } : {}) });
    return response.status === 204 ? null : response.data;
  } catch (error) {
    if (error.response?.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('synapse:unauthorized'));
    throw new Error(error.response?.data?.error || (error.response ? `Request failed (${error.response.status}).` : 'Cannot connect to Synapse. Please try again shortly.'));
  }
}

// A streaming POST carries the question in its body; authentication stays in an HttpOnly cookie.
export async function streamChat(body, signal, onEvent) {
  const response = await fetch('/api/chat', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) window.dispatchEvent(new Event('synapse:unauthorized'));
    throw new Error(result.error || 'Could not start the answer.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', complete = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let index;
      while ((index = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, index); buffer = buffer.slice(index + 2);
        let event = '', data = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event: ')) event = line.slice(7);
          if (line.startsWith('data: ')) data += line.slice(6);
        }
        if (event && data) {
          const payload = JSON.parse(data);
          if (event === 'error') throw new Error(payload.message);
          if (event === 'done') complete = true;
          onEvent(event, payload);
        }
      }
      if (done) break;
    }
    if (!complete) throw new Error('The connection ended before the answer finished. Please try again.');
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
