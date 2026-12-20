/**
 * Validates and sanitises request sections with Zod.
 *
 * The parsed output is stored on req.validated, so controllers always read
 * trusted data: req.validated.body, req.validated.query, req.validated.params.
 */
export function validate(schemas) {
  return (req, _res, next) => {
    try {
      const validated = {};

      for (const section of ['params', 'query', 'body']) {
        if (schemas[section]) {
          validated[section] = schemas[section].parse(req[section] ?? {});
        }
      }

      req.validated = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}
