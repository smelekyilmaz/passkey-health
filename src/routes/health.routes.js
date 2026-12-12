import { Router } from 'express';

const router = Router();

router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'ok',
    application: 'Passkey Health',
    version: '1.0.0',
  });
});

export default router;