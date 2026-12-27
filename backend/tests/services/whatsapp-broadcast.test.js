const mockSchedule = jest.fn();
const mockJson = jest.fn();
const mockFrom = jest.fn();
jest.mock('node-cron', () => ({ schedule: (...a) => mockSchedule(...a) }));
jest.mock('../../services/gemini-service', () => ({ generateJSON: (...a) => mockJson(...a) }));
jest.mock('../../supabase-config', () => ({ supabase: { from: (...a) => mockFrom(...a) } }));
jest.mock('axios');

afterEach(() => { delete process.env.WHATSAPP_BROADCAST; mockSchedule.mockClear(); });

it('suspendue par défaut : ni planification, ni idée IA, ni envoi, ni article marqué', async () => {
  const { sendPendingArticles } = require('../../services/whapiService');
  require('../../schedulers/whatsapp-scheduler').initWhatsAppScheduler();
  expect(await sendPendingArticles(5, { force: true })).toMatchObject({ sent: 0, reason: 'suspended' });
  expect(mockSchedule).not.toHaveBeenCalled();
  expect(mockJson).not.toHaveBeenCalled();
  expect(mockFrom).not.toHaveBeenCalled();
  expect(require('axios').post).not.toHaveBeenCalled();
});

it('se relance avec WHATSAPP_BROADCAST=on', () => {
  process.env.WHATSAPP_BROADCAST = 'on';
  require('../../schedulers/whatsapp-scheduler').initWhatsAppScheduler();
  expect(mockSchedule).toHaveBeenCalledTimes(1);
});
