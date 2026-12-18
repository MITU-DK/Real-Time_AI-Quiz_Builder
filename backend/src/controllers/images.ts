import multer from 'multer';
import { NextFunction, Request, Response } from 'express';
import pool from '../db/pool';
import { isImageId } from '../schemas/quizValidation';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PER_HOST = 500;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1, fields: 0, parts: 1 } }).single('image');

export const receiveImage = (req: Request, res: Response, next: NextFunction): void => {
  upload(req, res, (error?: unknown) => {
    if (!error) { next(); return; }
    if (!(error instanceof multer.MulterError)) { next(error); return; }
    const tooBig = error.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'The picture is too large. It can be at most 2 MB.' : 'Send one picture in the "image" field.' });
  });
};

// The type is read from the first bytes; the name and type the browser claims are ignored. SVG is not accepted because it
// can carry scripts.
function typeOf(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export const uploadImage = async (req: Request, res: Response): Promise<void> => {
  const hostId = req.user!.userId;
  if (!req.file) { res.status(400).json({ error: 'Send one picture in the "image" field.' }); return; }
  const mime = typeOf(req.file.buffer);
  if (!mime) { res.status(415).json({ error: 'Use a PNG, JPEG or WebP picture.' }); return; }

  // Pictures that never made it into a saved quiz are dropped here after a week, so no separate clean-up job is needed.
  await pool.query(
    `DELETE FROM question_images i WHERE host_id = $1 AND created_at < NOW() - interval '7 days'
        AND NOT EXISTS (SELECT 1 FROM questions q WHERE q.image_id = i.id)`, [hostId]);
  const saved = await pool.query<{ id: string }>(
    `INSERT INTO question_images (host_id, mime, bytes)
     SELECT $1, $2, $3 WHERE (SELECT count(*) FROM question_images WHERE host_id = $1) < $4 RETURNING id`,
    [hostId, mime, req.file.buffer, MAX_PER_HOST]);
  if (!saved.rowCount) { res.status(409).json({ error: `You have reached the limit of ${MAX_PER_HOST} pictures.` }); return; }
  res.status(201).json({ id: saved.rows[0].id });
};

export const serveImage = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const found = isImageId(id) ? await pool.query<{ mime: string; bytes: Buffer }>('SELECT mime, bytes FROM question_images WHERE id = $1', [id]) : null;
  if (!found?.rowCount) { res.status(404).json({ error: 'Picture not found.' }); return; }
  res.set({
    'Content-Type': found.rows[0].mime,
    'Cache-Control': 'public, max-age=31536000, immutable', // an id always means the same bytes
    'Cross-Origin-Resource-Policy': 'cross-origin',         // the web app may be on another host
    'Content-Security-Policy': "default-src 'none'; sandbox",
  }).send(found.rows[0].bytes);
};
