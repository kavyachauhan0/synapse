import mongoose from 'mongoose';
import { createModels } from '../models/index.js';
import { v4 as uuid } from 'uuid';

function clean(record) {
  if (!record) return null;
  const { _id: _mongoId, expireAt: _ttlDate, ...data } = record;
  return data;
}

// MongoDB is the only application database. Every account-owned query is scoped.
export class MongoStore {
  static async connect(uri) {
    const store = new MongoStore();
    store.connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000, socketTimeoutMS: 20000, maxPoolSize: 5, minPoolSize: 0, maxIdleTimeMS: 30000 }).asPromise();
    store.models = createModels(store.connection);
    await Promise.all(Object.values(store.models).map(model => model.init()));
    return store;
  }
  model(kind) {
    const model = this.models[kind];
    if (!model) throw new Error(`Unknown MongoDB record type: ${kind}`);
    return model;
  }
  query(kind, id, userId) {
    return { [kind === 'users' ? 'email' : 'id']: id,
      ...(userId === undefined ? {} : { [kind === 'users' ? 'id' : 'userId']: userId }) };
  }
  async get(kind, id, userId) { return clean(await this.model(kind).findOne(this.query(kind, id, userId)).lean()); }
  async list(kind, userId) {
    return (await this.model(kind).find(userId === undefined ? {} : { [kind === 'users' ? 'id' : 'userId']: userId }).lean()).map(clean);
  }
  async put(kind, record) {
    const data = { ...record, ...(kind === 'sessions' ? { expireAt: new Date(record.expiresAt) } : {}) };
    await this.model(kind).replaceOne({ id: record.id, ...(kind === 'users' ? {} : { userId: record.userId }) }, data, { upsert: true, runValidators: true });
    return record;
  }
  async remove(kind, id, userId) { await this.model(kind).deleteOne(this.query(kind, id, userId)); }
  async createUser(user) {
    try { await this.models.users.create(user); return true; }
    catch (error) { if (error.code === 11000) return false; throw error; }
  }
  async claimLease(id, seconds = 240) {
    const token = uuid(), now = new Date();
    try {
      const lease = await this.models.leases.findOneAndUpdate({ id, expiresAt: { $lte: now } },
        { $set: { token, expiresAt: new Date(Date.now() + seconds * 1000) } }, { upsert: true, returnDocument: 'after' });
      return lease.token;
    } catch (error) { if (error.code === 11000) return null; throw error; }
  }
  async releaseLease(id, token) { await this.models.leases.deleteOne({ id, token }); }
  async consumeQuota(id, maximum) {
    const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 2 * 86400000) } };
    let record;
    try { record = await this.models.quotas.findOneAndUpdate({ id }, update, { upsert: true, returnDocument: 'after' }); }
    catch (error) {
      if (error.code !== 11000) throw error;
      record = await this.models.quotas.findOneAndUpdate({ id }, { $inc: { count: 1 } }, { returnDocument: 'after' });
    }
    return record.count <= maximum;
  }
  async expiredGuests(limit = 2) { return (await this.models.users.find({ kind: 'guest', expiresAt: { $lt: Date.now() } }).limit(limit).lean()).map(clean); }
  async ping() { await this.connection.db.admin().ping(); return true; }
  async close() { await this.connection.close(); }
}

export async function createStore(config) { return MongoStore.connect(config.mongoUri); }
