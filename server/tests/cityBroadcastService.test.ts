import { CITY_BROADCAST_MESSAGE_MAX_LENGTH } from '../src/constants/cityBroadcast';
import { validateCityBroadcastMessage } from '../src/services/cityBroadcastService';

describe('validateCityBroadcastMessage', () => {
  it('normaliza espaços e rejeita vazio', () => {
    expect(validateCityBroadcastMessage('  chuva   na Fraga  ')).toBe('chuva na Fraga');
    expect(() => validateCityBroadcastMessage('   ')).toThrow();
    expect(() => validateCityBroadcastMessage(1)).toThrow();
  });

  it('respeita limite de caracteres', () => {
    const tooLong = 'a'.repeat(CITY_BROADCAST_MESSAGE_MAX_LENGTH + 1);
    expect(() => validateCityBroadcastMessage(tooLong)).toThrow();
  });
});