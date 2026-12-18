import { env } from '../config/env.js';

export function notFound(req, res) {
  res.status(404).json({ error: 'Route not found' });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const status = error.status || (error.name === 'ValidationError' || error.name === 'MulterError' ? 400 : error.code === 11000 ? 409 : 500);
  const message = status >= 500 ? 'Internal server error' : error.message;
  if (status >= 500) {
    console.error('Unhandled API exception', {
      requestId: req.requestId,
      method: req.method,
      path: req.path,
      name: error.name,
      code: error.code,
    });
  }
  res.status(status).json({
    error: message,
    ...(req.requestId ? { requestId: req.requestId } : {}),
    ...(error.details && status < 500 ? { details: error.details } : {}),
    ...(env.NODE_ENV === 'development' && status >= 500 ? { detail: error.message } : {}),
  });
}
