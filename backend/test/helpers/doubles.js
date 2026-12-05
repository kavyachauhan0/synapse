// Unit-test doubles only. Runtime imports never reference this directory.
export class TestStore {
  constructor() { this.records = new Map(); }
  async claimLease(id, seconds = 240) {
    const current = this.records.get(`leases:${id}`);
    if (current && current.expiresAt > Date.now()) return null;
    const token = crypto.randomUUID(); this.records.set(`leases:${id}`, { id, token, expiresAt: Date.now() + seconds * 1000 }); return token;
  }
  async releaseLease(id, token) { if (this.records.get(`leases:${id}`)?.token === token) this.records.delete(`leases:${id}`); }
  async consumeQuota(id, maximum) { const key = `quotas:${id}`, count = (this.records.get(key)?.count || 0) + 1; this.records.set(key, { id, count }); return count <= maximum; }
  async expiredGuests(limit = 2) { return (await this.list('users')).filter(user => user.kind === 'guest' && user.expiresAt < Date.now()).slice(0, limit); }
  async get(kind, id, owner) {
    const record = this.records.get(`${kind}:${id}`);
    return record && (owner === undefined || (record.userId || record.id) === owner) ? structuredClone(record) : null;
  }
  async list(kind, owner) {
    return [...this.records].filter(([key, record]) => key.startsWith(`${kind}:`) && (owner === undefined || (record.userId || record.id) === owner)).map(([, record]) => structuredClone(record));
  }
  async put(kind, record) { this.records.set(`${kind}:${kind === 'users' ? record.email : record.id}`, structuredClone(record)); return record; }
  async createUser(record) { if (await this.get('users', record.email)) return false; await this.put('users', record); return true; }
  async remove(kind, id, owner) { if (await this.get(kind, id, owner)) this.records.delete(`${kind}:${id}`); }
  async ping() { return true; }
  async close() {}
}
export class TestCache {
  constructor() { this.values = new Map(); }
  async get(key) { return this.values.get(key) || null; }
  async set(key, value) { this.values.set(key, structuredClone(value)); }
  async ping() { return true; }
  async close() {}
}
export class TestQdrant {
  constructor() { this.collections = new Map(); this.requests = []; }
  async collectionExists(name) { return { exists: this.collections.has(name) }; }
  async getCollections() { return { collections: [...this.collections.keys()].map(name => ({ name })) }; }
  async createCollection(name, config) { this.collections.set(name, { config: { params: config }, points: new Map() }); }
  async getCollection(name) { return this.collections.get(name); }
  async createPayloadIndex() {}
  async upsert(name, body) { this.requests.push({ operation: 'upsert', ...body }); for (const point of body.points) this.collections.get(name).points.set(point.id, point); }
  matches(point, filter) {
    return filter.must.every(item => { const value = item.key.split('.').reduce((object, key) => object?.[key], point.payload); return item.match.any ? item.match.any.includes(value) : value === item.match.value; });
  }
  async query(name, body) {
    this.requests.push({ operation: 'query', ...body });
    return { points: [...this.collections.get(name).points.values()].filter(point => this.matches(point, body.filter)).slice(0, body.limit).map(point => ({ ...point, score: 0.9 })) };
  }
  async delete(name, body) {
    this.requests.push({ operation: 'delete', ...body });
    for (const point of this.collections.get(name).points.values()) if (this.matches(point, body.filter)) this.collections.get(name).points.delete(point.id);
  }
  async scroll(name, { filter }) { return { points: [...(this.collections.get(name)?.points.values() || [])].filter(point => this.matches(point, filter)) }; }
}
