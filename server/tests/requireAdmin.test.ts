import type { Request, Response, NextFunction } from 'express';
import UserModel from '../src/models/user';
import { requireAdmin } from '../src/middleware/requireAdmin';
import { signToken } from '../src/auth/token';

jest.mock('../src/models/user', () => ({
  __esModule: true,
  default: { findOne: jest.fn() },
}));

const findOne = UserModel.findOne as jest.Mock;

function mockRes(): Response {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res as Response;
}

describe('middleware/requireAdmin', () => {
  beforeEach(() => {
    findOne.mockReset();
  });

  it('401 sem Bearer', async () => {
    const req = { headers: {} } as Request;
    const res = mockRes();
    const next = jest.fn() as NextFunction;
    await requireAdmin(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('403 com JWT válido mas sem isAdmin', async () => {
    findOne.mockReturnValue({ lean: () => Promise.resolve({ id: 'u1', isAdmin: false }) });
    const token = signToken('u1');
    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    const res = mockRes();
    const next = jest.fn() as NextFunction;
    await requireAdmin(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('chama next para admin', async () => {
    findOne.mockReturnValue({ lean: () => Promise.resolve({ id: 'u1', isAdmin: true }) });
    const token = signToken('u1');
    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    const res = mockRes();
    const next = jest.fn() as NextFunction;
    await requireAdmin(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });
});