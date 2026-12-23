import fs from 'node:fs';
import path from 'node:path';

// Serverless API for sharing notebook rooms & files on Vercel
// GET    /api/share?id={id} - Retrieves room data
// POST   /api/share         - Saves/updates room data (body: { id, data, expiresIn?, ownerToken? })
// DELETE /api/share?id={id} - Stops sharing / revokes room

const TMP_DIR = '/tmp/devmint-shares';

const EXPIRY_SECONDS = {
  '1h': 3600,
  '24h': 86400,
  '7d': 7 * 86400,
  '30d': 30 * 86400,
  infinite: 0,
};

function getKvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

function getBlobToken() {
  return process.env.BLOB_READ_WRITE_TOKEN || '';
}

async function readBlobRoom(id, token) {
  const listRes = await fetch(
    `https://blob.vercel-storage.com?prefix=${encodeURIComponent(`devmint-shares/${id}.json`)}&limit=1`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!listRes.ok) return null;
  const listData = await listRes.json();
  const match = Array.isArray(listData?.blobs)
    ? listData.blobs.find((b) => b.pathname === `devmint-shares/${id}.json`)
    : null;
  if (!match?.url) return null;
  const dataRes = await fetch(match.url, { cache: 'no-store' });
  if (!dataRes.ok) return null;
  return dataRes.json();
}

async function writeBlobRoom(id, payload, token) {
  const putRes = await fetch(
    `https://blob.vercel-storage.com/devmint-shares/${encodeURIComponent(id)}.json`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'x-content-type': 'application/json',
        'x-add-random-suffix': '0',
      },
      body: JSON.stringify(payload),
    }
  );
  if (!putRes.ok) {
    throw new Error(`Blob write error: ${putRes.statusText}`);
  }
}

async function deleteBlobRoom(id, token) {
  const listRes = await fetch(
    `https://blob.vercel-storage.com?prefix=${encodeURIComponent(`devmint-shares/${id}.json`)}&limit=1`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!listRes.ok) return;
  const listData = await listRes.json();
  const urls = (listData?.blobs || [])
    .filter((b) => b.pathname === `devmint-shares/${id}.json`)
    .map((b) => b.url);
  if (!urls.length) return;
  await fetch('https://blob.vercel-storage.com/delete', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ urls }),
  });
}

function safeId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
}

function readTmpRoom(id) {
  try {
    const file = path.join(TMP_DIR, `${id}.json`);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeTmpRoom(id, payload) {
  try {
    if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });
    fs.writeFileSync(path.join(TMP_DIR, `${id}.json`), JSON.stringify(payload), 'utf8');
  } catch {
    // ignore /tmp write errors on read-only environments
  }
}

function deleteTmpRoom(id) {
  try {
    const file = path.join(TMP_DIR, `${id}.json`);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // ignore
  }
}

function isExpired(record) {
  if (!record || !record.expiresAt) return false;
  return Date.now() > Number(record.expiresAt);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Share-Token');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const kv = getKvConfig();
  const blobToken = getBlobToken();
  if (!global.shareRooms) {
    global.shareRooms = new Map();
  }

  // GET: Fetch shared room
  if (req.method === 'GET') {
    const id = safeId(req.query?.id);
    if (!id) {
      return res.status(400).json({ error: 'Missing id parameter' });
    }

    if (kv) {
      try {
        const response = await fetch(`${kv.url}/get/share:${id}`, {
          headers: { Authorization: `Bearer ${kv.token}` },
        });
        if (!response.ok) throw new Error(`KV REST error: ${response.statusText}`);
        const result = await response.json();
        if (!result?.result) {
          return res.status(404).json({ error: 'Share link not found or stopped by owner' });
        }
        const record = JSON.parse(result.result);
        if (isExpired(record)) {
          await fetch(`${kv.url}/del/share:${id}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${kv.token}` },
          }).catch(() => {});
          return res.status(410).json({ error: 'Share link has expired' });
        }
        return res.status(200).json({ ...record, persisted: true });
      } catch (err) {
        return res.status(500).json({ error: 'Database fetch failed', details: err.message });
      }
    }

    if (blobToken) {
      try {
        const record = await readBlobRoom(id, blobToken);
        if (!record) {
          return res.status(404).json({ error: 'Share link not found or stopped by owner' });
        }
        if (isExpired(record)) {
          await deleteBlobRoom(id, blobToken).catch(() => {});
          return res.status(410).json({ error: 'Share link has expired' });
        }
        return res.status(200).json({ ...record, persisted: true });
      } catch (err) {
        return res.status(500).json({ error: 'Blob fetch failed', details: err.message });
      }
    }

    const record = global.shareRooms.get(id) || readTmpRoom(id);
    if (!record) {
      return res.status(404).json({ error: 'Share link not found or stopped by owner' });
    }
    if (isExpired(record)) {
      global.shareRooms.delete(id);
      deleteTmpRoom(id);
      return res.status(410).json({ error: 'Share link has expired' });
    }
    global.shareRooms.set(id, record);
    return res.status(200).json({ ...record, persisted: false });
  }

  // POST: Create or live-update shared room
  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const id = safeId(body?.id);
      const data = body?.data;
      const expiresIn = body?.expiresIn || 'infinite';
      const ownerToken = body?.ownerToken || null;

      if (!id || !data) {
        return res.status(400).json({ error: 'Missing id or data in body' });
      }

      const ttlSeconds = Object.prototype.hasOwnProperty.call(EXPIRY_SECONDS, expiresIn)
        ? EXPIRY_SECONDS[expiresIn]
        : 0;
      const expiresAt = ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null;

      const payload = {
        ...data,
        id,
        expiresIn,
        expiresAt,
        ownerToken: ownerToken || undefined,
        updatedAt: Date.now(),
      };

      if (kv) {
        try {
          const setResponse = await fetch(`${kv.url}/set/share:${id}`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${kv.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(JSON.stringify(payload)),
          });
          if (!setResponse.ok) throw new Error(`KV set error: ${setResponse.statusText}`);

          if (ttlSeconds > 0) {
            await fetch(`${kv.url}/expire/share:${id}/${ttlSeconds}`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${kv.token}` },
            });
          } else {
            await fetch(`${kv.url}/persist/share:${id}`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${kv.token}` },
            }).catch(() => {});
          }
          return res.status(200).json({ ok: true, source: 'kv', persisted: true, expiresAt, updatedAt: payload.updatedAt });
        } catch (kvErr) {
          return res.status(500).json({ error: 'Failed saving to KV', details: kvErr.message });
        }
      }

      if (blobToken) {
        try {
          await writeBlobRoom(id, payload, blobToken);
          return res.status(200).json({ ok: true, source: 'blob', persisted: true, expiresAt, updatedAt: payload.updatedAt });
        } catch (blobErr) {
          return res.status(500).json({ error: 'Failed saving to Blob', details: blobErr.message });
        }
      }

      global.shareRooms.set(id, payload);
      writeTmpRoom(id, payload);
      return res.status(200).json({ ok: true, source: 'memory', persisted: false, expiresAt, updatedAt: payload.updatedAt });
    } catch (err) {
      return res.status(500).json({ error: 'Internal Server Error', details: err.message });
    }
  }

  // DELETE: Stop sharing / revoke room
  if (req.method === 'DELETE') {
    const id = safeId(req.query?.id);
    if (!id) {
      return res.status(400).json({ error: 'Missing id parameter' });
    }

    if (kv) {
      try {
        await fetch(`${kv.url}/del/share:${id}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${kv.token}` },
        });
        return res.status(200).json({ ok: true, revoked: true });
      } catch (err) {
        return res.status(500).json({ error: 'Failed to stop sharing', details: err.message });
      }
    }

    if (blobToken) {
      try {
        await deleteBlobRoom(id, blobToken);
        return res.status(200).json({ ok: true, revoked: true });
      } catch (err) {
        return res.status(500).json({ error: 'Failed to stop sharing', details: err.message });
      }
    }

    global.shareRooms.delete(id);
    deleteTmpRoom(id);
    return res.status(200).json({ ok: true, revoked: true });
  }

  return res.status(405).json({ error: `Method ${req.method} not allowed` });
}
