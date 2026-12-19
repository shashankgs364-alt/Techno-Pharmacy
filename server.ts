import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
  projectId: string;
  firestoreDatabaseId?: string;
};

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const FIRST_ADMIN_EMAIL = 'shashankgs364@gmail.com';
const DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${DATABASE_ID}/documents`;
const FIRESTORE_COMMIT_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${DATABASE_ID}/documents:commit`;
const FIRESTORE_BATCH_GET_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${DATABASE_ID}/documents:batchGet`;

const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');
const PRODUCT_UPLOADS_DIR = path.resolve(UPLOADS_ROOT, 'products');
const PRESCRIPTION_UPLOADS_DIR = path.resolve(UPLOADS_ROOT, 'prescriptions');

fs.mkdirSync(PRODUCT_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PRESCRIPTION_UPLOADS_DIR, { recursive: true });

interface AuthedUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

interface AuthedRequest extends Request {
  user?: AuthedUser;
  idToken?: string;
}

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { mapValue: { fields?: Record<string, FirestoreValue> } }
  | { arrayValue: { values?: FirestoreValue[] } };

interface FirestoreDoc {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(id);
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function computeDeliveryFee(subtotal: number): number {
  return subtotal >= 35 ? 0 : 3.99;
}

function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map(fromFirestoreValue);
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function docToObject(doc: FirestoreDoc): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function objectToFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

function docResourceName(docPath: string): string {
  return `projects/${firebaseConfig.projectId}/databases/${DATABASE_ID}/documents/${docPath}`;
}

async function getDocRest(docPath: string, idToken: string): Promise<{ data: Record<string, unknown>; updateTime?: string } | null> {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore read failed (${res.status}): ${errText}`);
  }
  const doc = (await res.json()) as FirestoreDoc;
  return { data: docToObject(doc), updateTime: doc.updateTime };
}

async function batchGetDocsRest(
  docPaths: string[],
  idToken: string
): Promise<Map<string, { data: Record<string, unknown>; updateTime?: string }>> {
  const map = new Map<string, { data: Record<string, unknown>; updateTime?: string }>();
  if (docPaths.length === 0) return map;
  const res = await fetch(FIRESTORE_BATCH_GET_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      documents: docPaths.map(docResourceName),
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore batchGet failed (${res.status}): ${errText}`);
  }
  const results = (await res.json()) as Array<{ found?: FirestoreDoc; missing?: string }>;
  for (const entry of results) {
    if (entry.found) {
      const prefix = `projects/${firebaseConfig.projectId}/databases/${DATABASE_ID}/documents/`;
      const relPath = entry.found.name.startsWith(prefix) ? entry.found.name.slice(prefix.length) : entry.found.name;
      map.set(relPath, { data: docToObject(entry.found), updateTime: entry.found.updateTime });
    }
  }
  return map;
}

async function commitWritesRest(writes: unknown[], idToken: string): Promise<void> {
  const res = await fetch(FIRESTORE_COMMIT_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (!res.ok) {
    const errText = await res.text();
    let detail = errText;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string; status?: string } };
      if (parsed?.error?.message) {
        detail = parsed.error.status
          ? `${parsed.error.status}: ${parsed.error.message}`
          : parsed.error.message;
      }
    } catch {
      // keep raw text if not JSON
    }
    const err = new Error(`Firestore commit failed (${res.status}): ${detail}`) as Error & {
      statusCode?: number;
    };
    err.statusCode = res.status;
    throw err;
  }
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing token' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email) {
      res.status(403).json({ error: 'Authenticated account email is required' });
      return;
    }
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      name: typeof decoded.name === 'string' && decoded.name ? decoded.name : decoded.email.split('@')[0],
      emailVerified: Boolean(decoded.email_verified),
    };
    req.idToken = token;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

async function isAdminUser(user: AuthedUser, idToken: string): Promise<boolean> {
  if (user.email.toLowerCase() === FIRST_ADMIN_EMAIL && user.emailVerified) {
    return true;
  }
  try {
    const adminDoc = await getDocRest(`admins/${user.uid}`, idToken);
    return adminDoc !== null;
  } catch {
    return false;
  }
}

function detectFileSignature(buf: Buffer, allowPdf: boolean): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  // PDF: %PDF
  if (allowPdf && buf.subarray(0, 4).toString('ascii') === '%PDF') {
    return { ext: 'pdf', mime: 'application/pdf' };
  }
  return null;
}

function safeResolveWithin(baseDir: string, ...segments: string[]): string | null {
  const resolved = path.resolve(baseDir, ...segments);
  const normalizedBase = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;
  if (!resolved.startsWith(normalizedBase)) {
    return null;
  }
  return resolved;
}

function decodeBase64Upload(rawData: unknown): Buffer | null {
  if (typeof rawData !== 'string' || rawData.length === 0) return null;
  const cleaned = rawData.includes('base64,') ? rawData.split('base64,')[1] : rawData;
  if (!cleaned || cleaned.length > 9_000_000) return null;
  return Buffer.from(cleaned, 'base64');
}

function buildOrderNumber(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `TP-${y}${m}${d}-${suffix}`;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'techno-pharmacy' });
  });

  // Upload product photo (Admin only)
  app.post('/api/uploads/product-photo', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.user!;
      const idToken = req.idToken!;
      const admin = await isAdminUser(user, idToken);
      if (!admin) {
        res.status(403).json({ error: 'Only store admins can upload product photos' });
        return;
      }
      const buf = decodeBase64Upload(req.body?.base64Data);
      if (!buf || buf.length > 5 * 1024 * 1024) {
        res.status(400).json({ error: 'Invalid image payload (max 5 MB)' });
        return;
      }
      const sig = detectFileSignature(buf, false);
      if (!sig) {
        res.status(400).json({ error: 'Only JPEG, PNG, or WEBP images are supported' });
        return;
      }
      const filename = `${crypto.randomUUID()}.${sig.ext}`;
      const targetPath = safeResolveWithin(PRODUCT_UPLOADS_DIR, filename);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid file path' });
        return;
      }
      fs.writeFileSync(targetPath, buf);
      res.status(201).json({ url: `/uploads/products/${filename}` });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Upload failed' });
    }
  });

  // Serve public product photos safely (uploaded raster files + unique deterministic sample product art)
  app.get('/uploads/products/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_\-]+\.(jpg|png|webp|svg)$/.test(filename)) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }

    const sampleMatch = filename.match(/^sample-([0-9]{3})(?:-([a-z0-9\-]{1,60}))?\.svg$/);
    if (sampleMatch) {
      const num = Number(sampleMatch[1]);
      const rawSlug = (sampleMatch[2] || 'product').replace(/[^a-z0-9\-]/g, '');
      if (num >= 1 && num <= 100) {
        const palettes = [
          { bg: '#ecfdf5', accent: '#059669', dark: '#065f46' },
          { bg: '#eff6ff', accent: '#0284c7', dark: '#075985' },
          { bg: '#fef3c7', accent: '#d97706', dark: '#92400e' },
          { bg: '#f0fdf4', accent: '#16a34a', dark: '#166534' },
          { bg: '#ecfeff', accent: '#0891b2', dark: '#155e75' },
          { bg: '#f8fafc', accent: '#0f766e', dark: '#115e59' },
        ];
        const pal = palettes[(num - 1) % palettes.length];
        const words = rawSlug
          .split('-')
          .filter(Boolean)
          .slice(0, 3)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ')
          .slice(0, 26);
        const skuLabel = `SAMPLE-${sampleMatch[1]}`;
        const shapeVariant = num % 4;
        const artwork =
          shapeVariant === 0
            ? `<rect x="135" y="68" width="130" height="120" rx="18" fill="#ffffff" stroke="${pal.accent}" stroke-width="4"/><rect x="155" y="48" width="90" height="24" rx="6" fill="${pal.accent}"/><rect x="155" y="102" width="90" height="58" rx="8" fill="${pal.bg}"/><path d="M200 115 v32 M184 131 h32" stroke="${pal.accent}" stroke-width="5" stroke-linecap="round"/>`
            : shapeVariant === 1
              ? `<rect x="120" y="70" width="160" height="114" rx="16" fill="#ffffff" stroke="${pal.accent}" stroke-width="4"/><circle cx="160" cy="108" r="14" fill="${pal.bg}" stroke="${pal.accent}" stroke-width="3"/><circle cx="200" cy="108" r="14" fill="${pal.bg}" stroke="${pal.accent}" stroke-width="3"/><circle cx="240" cy="108" r="14" fill="${pal.bg}" stroke="${pal.accent}" stroke-width="3"/><circle cx="160" cy="148" r="14" fill="${pal.bg}" stroke="${pal.accent}" stroke-width="3"/><circle cx="200" cy="148" r="14" fill="${pal.bg}" stroke="${pal.accent}" stroke-width="3"/><circle cx="240" cy="148" r="14" fill="${pal.bg}" stroke="${pal.accent}" stroke-width="3"/>`
              : shapeVariant === 2
                ? `<rect x="148" y="84" width="104" height="106" rx="14" fill="#ffffff" stroke="${pal.accent}" stroke-width="4"/><rect x="174" y="54" width="52" height="30" rx="8" fill="${pal.accent}"/><circle cx="200" cy="138" r="24" fill="${pal.bg}"/><path d="M200 126 v24 M188 138 h24" stroke="${pal.accent}" stroke-width="4.5" stroke-linecap="round"/>`
                : `<g transform="translate(200 128) rotate(-28)"><rect x="-56" y="-24" width="112" height="48" rx="24" fill="#ffffff" stroke="${pal.accent}" stroke-width="4"/><path d="M0 -24 H32 A24 24 0 0 1 32 24 H0 Z" fill="${pal.accent}"/></g>`;

        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300"><rect width="400" height="300" fill="${pal.bg}"/><circle cx="200" cy="130" r="92" fill="#ffffff" fill-opacity="0.65"/>${artwork}<text x="200" y="232" font-family="system-ui,-apple-system,sans-serif" font-size="16" font-weight="700" fill="${pal.dark}" text-anchor="middle">${words}</text><text x="200" y="256" font-family="ui-monospace,monospace" font-size="12" font-weight="600" fill="${pal.accent}" text-anchor="middle">${skuLabel}</text></svg>`;

        res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(svg);
        return;
      }
    }

    if (!/^[a-zA-Z0-9_\-]+\.(jpg|png|webp)$/.test(filename)) {
      res.status(404).json({ error: 'Product photo not found' });
      return;
    }

    const targetPath = safeResolveWithin(PRODUCT_UPLOADS_DIR, filename);
    if (!targetPath || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Product photo not found' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(targetPath);
  });

  // Upload prescription (Customer)
  app.post('/api/uploads/prescription', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.user!;
      if (!isValidId(user.uid)) {
        res.status(400).json({ error: 'Invalid account identifier' });
        return;
      }
      const buf = decodeBase64Upload(req.body?.base64Data);
      if (!buf || buf.length > 6 * 1024 * 1024) {
        res.status(400).json({ error: 'Invalid prescription file (max 6 MB)' });
        return;
      }
      const sig = detectFileSignature(buf, true);
      if (!sig) {
        res.status(400).json({ error: 'Prescriptions must be JPEG, PNG, WEBP, or PDF' });
        return;
      }
      const userDir = safeResolveWithin(PRESCRIPTION_UPLOADS_DIR, user.uid);
      if (!userDir) {
        res.status(400).json({ error: 'Invalid storage directory' });
        return;
      }
      fs.mkdirSync(userDir, { recursive: true });
      const filename = `${crypto.randomUUID()}.${sig.ext}`;
      const targetPath = safeResolveWithin(userDir, filename);
      if (!targetPath) {
        res.status(400).json({ error: 'Invalid file path' });
        return;
      }
      fs.writeFileSync(targetPath, buf);
      res.status(201).json({
        url: `/api/prescriptions/${user.uid}/${filename}`,
        mimeType: sig.mime,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Upload failed' });
    }
  });

  // Serve prescription strictly to owning customer or store admin
  app.get('/api/prescriptions/:uid/:filename', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.user!;
      const idToken = req.idToken!;
      const uid = String(req.params.uid || '');
      const filename = String(req.params.filename || '');
      if (!isValidId(uid) || !/^[a-zA-Z0-9_\-]+\.(jpg|png|webp|pdf)$/.test(filename)) {
        res.status(400).json({ error: 'Invalid prescription path' });
        return;
      }
      const isOwner = user.uid === uid;
      const isAdmin = isOwner ? false : await isAdminUser(user, idToken);
      if (!isOwner && !isAdmin) {
        res.status(403).json({ error: 'Access denied to prescription document' });
        return;
      }
      const targetPath = safeResolveWithin(PRESCRIPTION_UPLOADS_DIR, uid, filename);
      if (!targetPath || !fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'Prescription file not found' });
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.sendFile(targetPath);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load prescription' });
    }
  });

  // Server-enforced Order Placement (Cash on Delivery only, authoritative prices & stock)
  app.post('/api/orders', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.user!;
      const idToken = req.idToken!;
      const rawItems = req.body?.items;
      const addr = req.body?.deliveryAddress;
      const prescriptionUrl = typeof req.body?.prescriptionUrl === 'string' ? req.body.prescriptionUrl.trim() : '';

      if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 8) {
        res.status(400).json({ error: 'Cart must contain between 1 and 8 unique products' });
        return;
      }

      const mergedQty = new Map<string, number>();
      for (const entry of rawItems) {
        const productId = typeof entry?.productId === 'string' ? entry.productId.trim() : '';
        const qty = Number(entry?.quantity);
        if (!isValidId(productId) || !Number.isInteger(qty) || qty < 1 || qty > 50) {
          res.status(400).json({ error: 'Invalid item or quantity (must be integer 1–50)' });
          return;
        }
        mergedQty.set(productId, (mergedQty.get(productId) || 0) + qty);
      }

      if (mergedQty.size > 8) {
        res.status(400).json({ error: 'Maximum 8 unique items per order' });
        return;
      }

      const userDoc = await getDocRest(`users/${user.uid}`, idToken);
      const profileData = userDoc?.data || {};
      const profilePhone = typeof profileData.phone === 'string' ? profileData.phone : '';
      const profileName = typeof profileData.displayName === 'string' ? profileData.displayName.trim() : '';

      if (
        profileData.profileCompleted !== true ||
        !/^[0-9]{10}$/.test(profilePhone)
      ) {
        res.status(403).json({
          error: 'Please complete your profile and save a 10-digit phone number before placing an order.',
        });
        return;
      }

      const house = typeof addr?.house === 'string' ? addr.house.trim() : '';
      const street = typeof addr?.street === 'string' ? addr.street.trim() : '';
      const area = typeof addr?.area === 'string' ? addr.area.trim() : '';
      const city = typeof addr?.city === 'string' ? addr.city.trim() : '';
      const state = typeof addr?.state === 'string' ? addr.state.trim() : '';
      const pincode = typeof addr?.pincode === 'string'
        ? addr.pincode.trim()
        : typeof addr?.postalCode === 'string'
          ? addr.postalCode.trim()
          : '';
      const fullName = typeof addr?.fullName === 'string' ? addr.fullName.trim() : '';
      const phoneDigits = typeof addr?.phone === 'string' ? addr.phone.replace(/\D/g, '') : '';

      if (
        !addr ||
        fullName.length < 2 || fullName.length > 100 ||
        !/^[0-9]{10}$/.test(phoneDigits) ||
        house.length < 1 || house.length > 120 ||
        street.length < 2 || street.length > 200 ||
        area.length < 2 || area.length > 120 ||
        city.length < 2 || city.length > 80 ||
        state.length < 2 || state.length > 80 ||
        !/^[0-9]{5,6}$/.test(pincode)
      ) {
        res.status(400).json({
          error: 'Complete delivery address (name, 10-digit phone, house, street, area, city, state, and pincode) is required',
        });
        return;
      }

      const cleanAddress: Record<string, unknown> = {
        ...(typeof addr.id === 'string' && isValidId(addr.id) ? { id: addr.id } : {}),
        ...(addr.label === 'Home' || addr.label === 'Work' || addr.label === 'Other' ? { label: addr.label } : {}),
        fullName,
        phone: phoneDigits,
        house,
        street,
        area,
        city,
        state,
        pincode,
        postalCode: pincode,
        notes: typeof addr.notes === 'string' ? addr.notes.trim().slice(0, 200) : '',
        ...(typeof addr.isDefault === 'boolean' ? { isDefault: addr.isDefault } : {}),
      };

      const productIds = Array.from(mergedQty.keys());
      let attempt = 0;

      while (attempt < 3) {
        attempt += 1;
        const docsMap = await batchGetDocsRest(
          productIds.map((pid) => `products/${pid}`),
          idToken
        );

        const orderItems: Array<{
          productId: string;
          name: string;
          price: number;
          quantity: number;
          requiresPrescription: boolean;
          imageUrl: string;
        }> = [];
        const stockUpdates: Array<{ productId: string; newStock: number; updateTime?: string }> = [];

        let subtotal = 0;
        let requiresPrescription = false;

        for (const [pid, qty] of mergedQty.entries()) {
          const found = docsMap.get(`products/${pid}`);
          if (!found) {
            res.status(404).json({ error: `Product not found (${pid})` });
            return;
          }
          const product = found.data;
          if (product.active !== true) {
            res.status(400).json({ error: `${String(product.name || pid)} is currently unavailable` });
            return;
          }
          const currentStock = Number(product.stock);
          const price = roundCurrency(Number(product.price));
          if (!Number.isInteger(currentStock) || currentStock < qty) {
            res.status(409).json({
              error: `Insufficient stock for ${String(product.name || pid)} (available: ${Math.max(0, currentStock)})`,
            });
            return;
          }
          if (!(price > 0)) {
            res.status(400).json({ error: `Invalid price configured for ${String(product.name || pid)}` });
            return;
          }

          const rx = Boolean(product.requiresPrescription);
          if (rx) requiresPrescription = true;

          subtotal = roundCurrency(subtotal + price * qty);
          orderItems.push({
            productId: pid,
            name: String(product.name || '').slice(0, 300),
            price,
            quantity: qty,
            requiresPrescription: rx,
            imageUrl: typeof product.imageUrl === 'string' ? product.imageUrl.slice(0, 500) : '',
          });
          stockUpdates.push({
            productId: pid,
            newStock: currentStock - qty,
            updateTime: found.updateTime,
          });
        }

        if (requiresPrescription) {
          const expectedPrefix = `/api/prescriptions/${user.uid}/`;
          if (!prescriptionUrl.startsWith(expectedPrefix) || prescriptionUrl.length > 500) {
            res.status(400).json({ error: 'A valid prescription upload is required for prescription items' });
            return;
          }
        }

        const deliveryFee = computeDeliveryFee(subtotal);
        const totalAmount = roundCurrency(subtotal + deliveryFee);
        const orderId = crypto.randomBytes(12).toString('hex');
        const orderNumber = buildOrderNumber();
        const deliveryOtp = String(crypto.randomInt(1000, 10000));
        const nowIso = new Date().toISOString();

        const orderPayload: Record<string, unknown> = {
          id: orderId,
          orderNumber,
          customerId: user.uid,
          customerName: (profileName || fullName || user.name).slice(0, 100),
          customerEmail: user.email.slice(0, 150),
          customerPhone: profilePhone || phoneDigits,
          deliveryAddress: cleanAddress,
          items: orderItems,
          subtotal,
          deliveryFee,
          totalAmount,
          paymentMethod: 'COD',
          requiresPrescription,
          prescriptionUrl: requiresPrescription ? prescriptionUrl : '',
          prescriptionStatus: requiresPrescription ? 'pending' : 'not_required',
          prescriptionNote: '',
          status: 'placed',
          riderId: '',
          riderName: '',
          riderPhone: '',
          deliveryOtp,
          otpVerified: false,
          statusHistory: [
            {
              status: 'placed',
              at: nowIso,
              byRole: 'customer',
              note: requiresPrescription
                ? 'Order placed with Cash on Delivery · Awaiting prescription review'
                : 'Order placed with Cash on Delivery',
            },
          ],
        };

        const writes: unknown[] = [
          {
            update: {
              name: docResourceName(`orders/${orderId}`),
              fields: objectToFields(orderPayload),
            },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
            currentDocument: { exists: false },
          },
          ...stockUpdates.map((su) => ({
            update: {
              name: docResourceName(`products/${su.productId}`),
              fields: objectToFields({
                stock: su.newStock,
                lastOrderId: orderId,
              }),
            },
            updateMask: { fieldPaths: ['stock', 'lastOrderId'] },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: su.updateTime ? { updateTime: su.updateTime } : { exists: true },
          })),
        ];

        try {
          await commitWritesRest(writes, idToken);
          res.status(201).json({
            order: {
              ...orderPayload,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          });
          return;
        } catch (err) {
          const statusCode = (err as { statusCode?: number }).statusCode;
          if ((statusCode === 409 || statusCode === 412 || statusCode === 400) && attempt < 3) {
            continue;
          }
          throw err;
        }
      }

      res.status(409).json({ error: 'Could not reserve stock due to concurrent checkout. Please try again.' });
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode;
      const message = err instanceof Error ? err.message : 'Order creation failed';
      res.status(statusCode && statusCode >= 400 && statusCode < 500 ? statusCode : 500).json({
        error: message,
      });
    }
  });

  // Customer cancels an order strictly before packing & restores stock atomically
  app.post('/api/orders/:orderId/cancel', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.user!;
      const idToken = req.idToken!;
      const orderId = String(req.params.orderId || '');
      if (!isValidId(orderId)) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }

      const orderDoc = await getDocRest(`orders/${orderId}`, idToken);
      if (!orderDoc) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }
      const order = orderDoc.data;
      if (order.customerId !== user.uid) {
        res.status(403).json({ error: 'Only the customer who placed this order can cancel it' });
        return;
      }
      if (order.status !== 'placed' && order.status !== 'prescription_verified') {
        res.status(400).json({ error: 'Orders can only be cancelled before packing begins' });
        return;
      }

      const items = Array.isArray(order.items) ? (order.items as Array<{ productId: string; quantity: number }>) : [];
      const productDocs = await batchGetDocsRest(
        items.map((item) => `products/${item.productId}`),
        idToken
      );

      const nowIso = new Date().toISOString();
      const history = Array.isArray(order.statusHistory) ? [...(order.statusHistory as unknown[])] : [];
      if (history.length < 10) {
        history.push({
          status: 'cancelled',
          at: nowIso,
          byRole: 'customer',
          note: 'Cancelled by customer prior to packing',
        });
      }

      const writes: unknown[] = [
        {
          update: {
            name: docResourceName(`orders/${orderId}`),
            fields: objectToFields({
              status: 'cancelled',
              statusHistory: history,
            }),
          },
          updateMask: { fieldPaths: ['status', 'statusHistory'] },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: orderDoc.updateTime ? { updateTime: orderDoc.updateTime } : { exists: true },
        },
      ];

      for (const item of items) {
        const pDoc = productDocs.get(`products/${item.productId}`);
        if (pDoc) {
          const currentStock = Number(pDoc.data.stock) || 0;
          writes.push({
            update: {
              name: docResourceName(`products/${item.productId}`),
              fields: objectToFields({
                stock: currentStock + Number(item.quantity || 0),
                lastOrderId: orderId,
              }),
            },
            updateMask: { fieldPaths: ['stock', 'lastOrderId'] },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            currentDocument: pDoc.updateTime ? { updateTime: pDoc.updateTime } : { exists: true },
          });
        }
      }

      await commitWritesRest(writes, idToken);
      res.json({ ok: true, status: 'cancelled' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to cancel order' });
    }
  });

  // Role-gated Order Workflow Transitions (Admin & Approved Rider)
  app.post('/api/orders/:orderId/transition', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const user = req.user!;
      const idToken = req.idToken!;
      const orderId = String(req.params.orderId || '');
      const action = String(req.body?.action || '');
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 300) : '';

      if (!isValidId(orderId)) {
        res.status(400).json({ error: 'Invalid order ID' });
        return;
      }

      const orderDoc = await getDocRest(`orders/${orderId}`, idToken);
      if (!orderDoc) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }
      const order = orderDoc.data;
      const nowIso = new Date().toISOString();
      const history = Array.isArray(order.statusHistory) ? [...(order.statusHistory as unknown[])] : [];

      if (action === 'approve_prescription' || action === 'reject_prescription' || action === 'pack') {
        const admin = await isAdminUser(user, idToken);
        if (!admin) {
          res.status(403).json({ error: 'Store admin access required for this action' });
          return;
        }

        if (action === 'approve_prescription') {
          if (order.status !== 'placed' || order.requiresPrescription !== true) {
            res.status(400).json({ error: 'Order is not awaiting prescription verification' });
            return;
          }
          if (history.length < 10) {
            history.push({
              status: 'prescription_verified',
              at: nowIso,
              byRole: 'admin',
              note: note || 'Prescription verified by pharmacist',
            });
          }
          await commitWritesRest(
            [
              {
                update: {
                  name: docResourceName(`orders/${orderId}`),
                  fields: objectToFields({
                    status: 'prescription_verified',
                    prescriptionStatus: 'approved',
                    prescriptionNote: note,
                    statusHistory: history,
                  }),
                },
                updateMask: { fieldPaths: ['status', 'prescriptionStatus', 'prescriptionNote', 'statusHistory'] },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
                currentDocument: orderDoc.updateTime ? { updateTime: orderDoc.updateTime } : { exists: true },
              },
            ],
            idToken
          );
          res.json({ ok: true, status: 'prescription_verified' });
          return;
        }

        if (action === 'reject_prescription') {
          if (order.status !== 'placed' || order.requiresPrescription !== true) {
            res.status(400).json({ error: 'Order is not awaiting prescription verification' });
            return;
          }
          if (history.length < 10) {
            history.push({
              status: 'rejected',
              at: nowIso,
              byRole: 'admin',
              note: note || 'Prescription rejected by pharmacist',
            });
          }
          const items = Array.isArray(order.items) ? (order.items as Array<{ productId: string; quantity: number }>) : [];
          const productDocs = await batchGetDocsRest(
            items.map((item) => `products/${item.productId}`),
            idToken
          );
          const writes: unknown[] = [
            {
              update: {
                name: docResourceName(`orders/${orderId}`),
                fields: objectToFields({
                  status: 'rejected',
                  prescriptionStatus: 'rejected',
                  prescriptionNote: note || 'Prescription rejected',
                  statusHistory: history,
                }),
              },
              updateMask: { fieldPaths: ['status', 'prescriptionStatus', 'prescriptionNote', 'statusHistory'] },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              currentDocument: orderDoc.updateTime ? { updateTime: orderDoc.updateTime } : { exists: true },
            },
          ];
          for (const item of items) {
            const pDoc = productDocs.get(`products/${item.productId}`);
            if (pDoc) {
              const currentStock = Number(pDoc.data.stock) || 0;
              writes.push({
                update: {
                  name: docResourceName(`products/${item.productId}`),
                  fields: objectToFields({
                    stock: currentStock + Number(item.quantity || 0),
                    lastOrderId: orderId,
                  }),
                },
                updateMask: { fieldPaths: ['stock', 'lastOrderId'] },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
                currentDocument: pDoc.updateTime ? { updateTime: pDoc.updateTime } : { exists: true },
              });
            }
          }
          await commitWritesRest(writes, idToken);
          res.json({ ok: true, status: 'rejected' });
          return;
        }

        if (action === 'pack') {
          const canPack =
            order.status === 'prescription_verified' ||
            (order.status === 'placed' && order.requiresPrescription === false);
          if (!canPack) {
            res.status(400).json({ error: 'Order cannot be packed in its current state' });
            return;
          }
          if (history.length < 10) {
            history.push({
              status: 'packed',
              at: nowIso,
              byRole: 'admin',
              note: note || 'Packed and ready for rider pickup',
            });
          }
          await commitWritesRest(
            [
              {
                update: {
                  name: docResourceName(`orders/${orderId}`),
                  fields: objectToFields({
                    status: 'packed',
                    statusHistory: history,
                  }),
                },
                updateMask: { fieldPaths: ['status', 'statusHistory'] },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
                currentDocument: orderDoc.updateTime ? { updateTime: orderDoc.updateTime } : { exists: true },
              },
            ],
            idToken
          );
          res.json({ ok: true, status: 'packed' });
          return;
        }
      }

      if (action === 'accept_delivery' || action === 'mark_delivered') {
        const riderDoc = await getDocRest(`riders/${user.uid}`, idToken);
        if (!riderDoc || riderDoc.data.status !== 'approved') {
          res.status(403).json({ error: 'Approved rider account required' });
          return;
        }
        const riderName = String(riderDoc.data.displayName || user.name).slice(0, 100);
        const riderPhone = String(riderDoc.data.phone || '').slice(0, 20);

        if (action === 'accept_delivery') {
          if (order.status !== 'packed') {
            res.status(400).json({ error: 'Only packed orders can be accepted for delivery' });
            return;
          }
          if (history.length < 10) {
            history.push({
              status: 'out_for_delivery',
              at: nowIso,
              byRole: 'rider',
              note: `Picked up by rider ${riderName}`,
            });
          }
          await commitWritesRest(
            [
              {
                update: {
                  name: docResourceName(`orders/${orderId}`),
                  fields: objectToFields({
                    status: 'out_for_delivery',
                    riderId: user.uid,
                    riderName,
                    riderPhone,
                    statusHistory: history,
                  }),
                },
                updateMask: { fieldPaths: ['status', 'riderId', 'riderName', 'riderPhone', 'statusHistory'] },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
                currentDocument: orderDoc.updateTime ? { updateTime: orderDoc.updateTime } : { exists: true },
              },
            ],
            idToken
          );
          res.json({ ok: true, status: 'out_for_delivery' });
          return;
        }

        if (action === 'mark_delivered') {
          if (order.status !== 'out_for_delivery' || order.riderId !== user.uid) {
            res.status(400).json({ error: 'Only the assigned rider can mark an out-for-delivery order as delivered' });
            return;
          }
          if (history.length < 10) {
            history.push({
              status: 'delivered',
              at: nowIso,
              byRole: 'rider',
              note: 'Cash on Delivery collected and order delivered',
            });
          }
          await commitWritesRest(
            [
              {
                update: {
                  name: docResourceName(`orders/${orderId}`),
                  fields: objectToFields({
                    status: 'delivered',
                    statusHistory: history,
                  }),
                },
                updateMask: { fieldPaths: ['status', 'statusHistory'] },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
                currentDocument: orderDoc.updateTime ? { updateTime: orderDoc.updateTime } : { exists: true },
              },
            ],
            idToken
          );
          res.json({ ok: true, status: 'delivered' });
          return;
        }
      }

      res.status(400).json({ error: 'Unsupported transition action' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Transition failed' });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-vite-client-websocket',
          enforce: 'post',
          transform(code, id) {
            if (id.replace(/\\/g, '/').endsWith('/vite/dist/client/client.mjs')) {
              return {
                code: code.replace(
                  /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                  'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
                ),
                map: null,
              };
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Techno Pharmacy server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
