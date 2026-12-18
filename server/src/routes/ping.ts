import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { connectDb } from '../db';

export async function pingHandler(_req: Request, res: Response): Promise<void> {
  try {
    await connectDb(2, { quiet: true, skipBootMaintenance: true });
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error('MongoDB não conectado');
    }
    await db.admin().command({ ping: 1 });
    res.status(200).json({ status: 'ok' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ message });
  }
}