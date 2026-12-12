import { config } from '../config/env.js';

export function requestOrigin(req, res, next) {
  const requestOriginValue = req.get('origin');
  const fetchSite = req.get('sec-fetch-site');

  if (requestOriginValue !== config.expectedOrigin
    || (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none')) {
    return res.status(403).json({
      success: false,
      error: {
        code: 'REQUEST_ORIGIN_REJECTED',
        message: 'İstek güvenilir bir uygulama kaynağından gelmedi.',
      },
    });
  }
  return next();
}