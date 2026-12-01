import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error?.name === 'MulterError') {
    res.status(400).json({ error: 'Upload one file of at most 2 MB.' });
    return;
  }
  if (error?.code === '23505') {
    res.status(409).json({
      error: 'A record with these details already exists. Refresh and check for duplicates.',
    });
    return;
  }
  if (error?.code === '23503') {
    res.status(409).json({ error: 'This change conflicts with related event records.' });
    return;
  }
  if (error instanceof ZodError) {
    res
      .status(400)
      .json({ error: 'Check the submitted fields.', fields: error.flatten().fieldErrors });
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON body.' });
    return;
  }
  if (error?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Request is too large.' });
    return;
  }
  req.log.error({ err: error }, 'Request failed');
  res.status(500).json({ error: 'The request could not be completed.' });
};
