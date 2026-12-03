import { mongoUriForLog } from '../src/db';

describe('db/mongoUriForLog', () => {
  it('mascara usuário e senha em mongodb+srv', () => {
    const uri = 'mongodb+srv://admin:secret@cluster0.abc.mongodb.net/ta_rolando?retryWrites=true';
    expect(mongoUriForLog(uri)).toBe('mongodb+srv://***@cluster0.abc.mongodb.net/...');
  });

  it('retorna inválida para URI malformada', () => {
    expect(mongoUriForLog('not-a-uri')).toBe('(MONGODB_URI inválida)');
  });
});