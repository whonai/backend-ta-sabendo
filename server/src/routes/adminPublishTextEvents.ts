import express, { Router } from 'express';
import {
  publishTextEventsFromJson,
  TextPublishParseError,
  TextPublishValidationError,
} from '../services/events/adminTextEventPublishService';

const router = Router();
const jsonLarge = express.json({ limit: '25mb' });

router.post('/events/publish-text-json', jsonLarge, async (req, res) => {
  const jsonText =
    typeof req.body?.jsonText === 'string'
      ? req.body.jsonText
      : typeof req.body?.json === 'string'
        ? req.body.json
        : '';

  try {
    const result = await publishTextEventsFromJson(jsonText);
    res.status(201).json({
      success: true,
      count: result.count,
      message:
        result.count === 1
          ? '1 evento publicado com sucesso!'
          : `${result.count} eventos publicados com sucesso!`,
      events: result.events,
    });
  } catch (err: unknown) {
    if (err instanceof TextPublishParseError) {
      return res.status(400).json({ code: err.code, message: err.message });
    }
    if (err instanceof TextPublishValidationError) {
      return res.status(400).json({
        code: err.code,
        message: err.message,
        issues: err.issues,
      });
    }
    const message = err instanceof Error ? err.message : 'Falha ao publicar eventos por texto';
    res.status(500).json({ message, code: 'text_publish_failed' });
  }
});

export default router;