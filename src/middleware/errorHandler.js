export function notFound(req, res) {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'İstenen kaynak bulunamadı.',
    },
  });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (req.path.startsWith('/api/auth/register')) {
    res.set('Cache-Control', 'no-store');
  }

  const statusCode = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
    ? error.status
    : 500;
  const message = error.type === 'entity.too.large'
    ? 'Kayıt isteği izin verilen boyutu aşıyor.'
    : error.type === 'entity.parse.failed'
      ? 'Kayıt isteği geçerli JSON biçiminde değil.'
      : statusCode < 500
        ? error.message
        : 'Sunucu isteği işlerken beklenmeyen bir hata oluştu.';

  if (statusCode === 500) {
    console.error('INTERNAL_SERVER_ERROR');
  }

  return res.status(statusCode).json({
    success: false,
    error: {
      code: statusCode === 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR',
      message,
    },
  });
}