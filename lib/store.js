const { MongoClient } = require('mongodb');
const { hashPassword, verifyPassword } = require('./password');

const QUEUE_CAP = 100;
const SEEN_CAP = 5000;
const HOUR_MS = 60 * 60 * 1000;

function sixMonthsFrom(date) {
  const expireAt = new Date(date);
  expireAt.setUTCMonth(expireAt.getUTCMonth() + 6);
  return expireAt;
}

async function connect(uri) {
  const client = new MongoClient(uri, {
    maxPoolSize: 5,
    minPoolSize: 0,
    serverSelectionTimeoutMS: 5000,
    maxIdleTimeMS: 60000,
  });
  await client.connect();
  const rooms = client.db('mitedj').collection('rooms');
  await rooms.createIndex({ slug: 1 }, { unique: true });
  await rooms.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });

  return {
    async createRoom(slug, password) {
      const now = new Date();
      try {
        await rooms.insertOne({
          slug,
          passwordHash: await hashPassword(password),
          createdAt: now,
          ownerSeenAt: now,
          expireAt: sixMonthsFrom(now),
          frozen: false,
          queue: [],
          seen: [],
        });
        return { ok: true };
      } catch (err) {
        if (err && err.code === 11000) return { ok: false, error: 'taken' };
        throw err;
      }
    },

    async checkPassword(slug, password) {
      const room = await rooms.findOne({ slug }, { projection: { passwordHash: 1 } });
      if (!room) return 'missing';
      if (typeof password !== 'string' || password.length < 1 || password.length > 200) return 'bad';
      return await verifyPassword(password, room.passwordHash) ? 'ok' : 'bad';
    },

    getRoom(slug) {
      return rooms.findOne({ slug }, { projection: { passwordHash: 0, seen: 0 } });
    },

    async touch(slug, ownerSeenAt) {
      const last = ownerSeenAt ? new Date(ownerSeenAt).getTime() : 0;
      if (Date.now() - last < HOUR_MS) return;
      const now = new Date();
      await rooms.updateOne({ slug }, { $set: { ownerSeenAt: now, expireAt: sixMonthsFrom(now) } });
    },

    async order(slug, videoId, note, lookup) {
      const room = await rooms.findOne({ slug }, { projection: { frozen: 1, queue: 1, seen: 1 } });
      if (!room) return { error: 'missing' };
      if (room.frozen) return { error: 'frozen' };
      const queue = room.queue || [];
      if (queue.some((item) => item.videoId === videoId)) return { error: 'duplicate' };
      if (queue.length >= QUEUE_CAP) return { error: 'full' };

      const seen = Array.isArray(room.seen) ? room.seen : [];
      const repeat = seen.includes(videoId);
      const meta = await lookup();
      const item = { videoId, title: meta.title || videoId };
      if (meta.author) item.author = meta.author;
      if (meta.seconds > 0) item.seconds = meta.seconds;
      if (note) item.note = note;
      if (repeat) item.repeat = true;

      const update = { $push: { queue: item } };
      if (!repeat && seen.length < SEEN_CAP) update.$addToSet = { seen: videoId };
      const result = await rooms.updateOne({
        slug,
        frozen: false,
        'queue.videoId': { $ne: videoId },
        $expr: { $lt: [{ $size: { $ifNull: ['$queue', []] } }, QUEUE_CAP] },
      }, update);
      if (result.matchedCount === 1) return { ok: true, repeat };

      const again = await rooms.findOne({ slug }, { projection: { frozen: 1, queue: 1 } });
      if (!again) return { error: 'missing' };
      if (again.frozen) return { error: 'frozen' };
      if ((again.queue || []).length >= QUEUE_CAP) return { error: 'full' };
      return { error: 'duplicate' };
    },

    async removeItem(slug, videoId) {
      const result = await rooms.updateOne({ slug }, { $pull: { queue: { videoId } } });
      return result.matchedCount === 1;
    },

    async clearQueue(slug) {
      const result = await rooms.updateOne({ slug }, { $set: { queue: [] } });
      return result.matchedCount === 1;
    },

    async markWatched(slug, videoId) {
      const result = await rooms.updateOne(
        { slug, 'queue.videoId': videoId },
        { $set: { 'queue.$.watched': true } },
      );
      return result.matchedCount === 1;
    },

    async forgetRepeat(slug, videoId) {
      const room = await rooms.findOne({ slug }, { projection: { queue: 1 } });
      if (!room) return false;
      let changed = false;
      const queue = (Array.isArray(room.queue) ? room.queue : []).map((item) => {
        if (!item || item.videoId !== videoId || (!item.repeat && !item.watched)) return item;
        const copy = { ...item };
        delete copy.repeat;
        delete copy.watched;
        changed = true;
        return copy;
      });
      if (!changed) return false;
      const result = await rooms.updateOne({ slug }, { $set: { queue }, $pull: { seen: videoId } });
      return result.matchedCount === 1;
    },

    async moveItem(slug, videoId, index) {
      const room = await rooms.findOne({ slug }, { projection: { queue: 1 } });
      if (!room) return false;
      const queue = Array.isArray(room.queue) ? room.queue.slice() : [];
      const from = queue.findIndex((item) => item.videoId === videoId);
      if (from < 0) return false;
      const [item] = queue.splice(from, 1);
      queue.splice(Math.max(0, Math.min(index, queue.length)), 0, item);
      const result = await rooms.updateOne({ slug }, { $set: { queue } });
      return result.matchedCount === 1;
    },

    async setSeconds(slug, videoId, seconds) {
      const safe = Math.round(Number(seconds));
      if (!(safe > 0) || safe >= 86400) return false;
      const result = await rooms.updateOne(
        { slug, 'queue.videoId': videoId },
        { $set: { 'queue.$.seconds': safe } },
      );
      return result.matchedCount === 1;
    },

    async setFrozen(slug, frozen) {
      const result = await rooms.updateOne({ slug }, { $set: { frozen: !!frozen } });
      return result.matchedCount === 1;
    },

    async deleteRoom(slug) {
      const result = await rooms.deleteOne({ slug });
      return result.deletedCount === 1;
    },
  };
}

module.exports = { connect };
