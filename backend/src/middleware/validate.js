import { HttpError } from '../utils/errors.js';

export function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse({
      body: req.body,
      params: req.params,
      query: req.query,
    });
    if (!result.success) {
      return next(new HttpError(400, 'Request validation failed', result.error.flatten()));
    }
    req.validated = result.data;
    next();
  };
}
