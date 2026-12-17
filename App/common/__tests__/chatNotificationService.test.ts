import {
  chatNotificationTitle,
  claimChatNotice,
  truncateChatBody,
} from '@/common/utils/chatNotificationCopy';

describe('chatNotificationTitle', () => {
  it('usa el título según quién escribió', () => {
    expect(chatNotificationTitle('customer')).toBe('Mensaje Cliente');
    expect(chatNotificationTitle('driver')).toBe('Mensaje Conductor');
    expect(chatNotificationTitle('admin')).toBe('Mensaje Admin');
  });
});

describe('truncateChatBody', () => {
  it('deja el mensaje corto intacto y recorta el largo', () => {
    expect(truncateChatBody('  Hola  ')).toBe('Hola');
    expect(truncateChatBody('a'.repeat(200)).endsWith('…')).toBe(true);
    expect(truncateChatBody('a'.repeat(200)).length).toBe(180);
  });
});

describe('claimChatNotice', () => {
  it('el mismo mensaje solo avisa una vez', () => {
    const id = `msg-${Date.now()}`;
    expect(claimChatNotice(id)).toBe(true);
    expect(claimChatNotice(id)).toBe(false);
  });
});
