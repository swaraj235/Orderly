/**
 * RFC 7807 Problem Details error class.
 * All API errors should be thrown as AppError instances.
 */
export class AppError extends Error {
  public readonly statusCode: number
  public readonly code: string
  public readonly detail: string

  constructor({
    statusCode,
    code,
    detail,
  }: {
    statusCode: number
    code: string
    detail: string
  }) {
    super(detail)
    this.statusCode = statusCode
    this.code = code
    this.detail = detail
    Object.setPrototypeOf(this, new.target.prototype)
  }
}

export const Errors = {
  notFound: (resource: string) =>
    new AppError({ statusCode: 404, code: 'NOT_FOUND', detail: `${resource} not found` }),

  unauthorized: (detail = 'Authentication required') =>
    new AppError({ statusCode: 401, code: 'UNAUTHORIZED', detail }),

  forbidden: (detail = 'Insufficient permissions') =>
    new AppError({ statusCode: 403, code: 'FORBIDDEN', detail }),

  conflict: (detail: string) => new AppError({ statusCode: 409, code: 'CONFLICT', detail }),

  unprocessable: (detail: string) =>
    new AppError({ statusCode: 422, code: 'UNPROCESSABLE_ENTITY', detail }),

  badRequest: (detail: string) =>
    new AppError({ statusCode: 400, code: 'BAD_REQUEST', detail }),

  tooManyRequests: (detail = 'Too many requests') =>
    new AppError({ statusCode: 429, code: 'TOO_MANY_REQUESTS', detail }),
}
