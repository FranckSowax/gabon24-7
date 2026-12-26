const mailer = require('../../services/mailer');
const emailService = require('../../services/emailService');

const realSend = mailer.send;
mailer.send = jest.fn();

describe('EmailService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('sendCampaignApprovalNotification', () => {
    it('devrait envoyer un email d\'approbation de campagne', async () => {
      mailer.send.mockResolvedValue({ id: 'e1' });

      const result = await emailService.sendCampaignApprovalNotification({
        userEmail: 'user@example.com',
        userName: 'John Doe',
        campaignTitle: 'Test Campaign',
        startDate: '2025-01-01',
        endDate: '2025-12-31',
        campaignUrl: 'https://example.com/campaign/123'
      });

      expect(result.success).toBe(true);
      expect(mailer.send).toHaveBeenCalledTimes(1);
      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'user@example.com',
          subject: expect.stringContaining('Test Campaign')
        })
      );
    });

    it('devrait gérer les erreurs d\'envoi', async () => {
      mailer.send.mockRejectedValue(new Error('Resend error'));

      const result = await emailService.sendCampaignApprovalNotification({
        userEmail: 'user@example.com',
        userName: 'John Doe',
        campaignTitle: 'Test Campaign',
        startDate: '2025-01-01',
        endDate: '2025-12-31',
        campaignUrl: 'https://example.com/campaign/123'
      });

      expect(result.success).toBe(false);
      expect(result.error).toBe('Resend error');
    });
  });

  describe('sendCampaignRejectionNotification', () => {
    it('devrait envoyer un email de rejet de campagne', async () => {
      mailer.send.mockResolvedValue({ id: 'e1' });

      const result = await emailService.sendCampaignRejectionNotification({
        userEmail: 'user@example.com',
        userName: 'John Doe',
        campaignTitle: 'Test Campaign',
        rejectionReason: 'Contenu inapproprié',
        campaignUrl: 'https://example.com/campaign/123'
      });

      expect(result.success).toBe(true);
      expect(mailer.send).toHaveBeenCalledTimes(1);
      expect(mailer.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'user@example.com',
          subject: expect.stringContaining('Test Campaign')
        })
      );
    });
  });

  describe('sendCollaboratorInvitation', () => {
    it('devrait envoyer une invitation de collaboration', async () => {
      mailer.send.mockResolvedValue({ id: 'e1' });

      const result = await emailService.sendCollaboratorInvitation({
        collaboratorEmail: 'collab@example.com',
        ownerName: 'Jane Doe',
        projectTitle: 'Test Project',
        projectDescription: 'Description du projet',
        invitationId: '123',
        acceptUrl: 'https://example.com/accept/123',
        rejectUrl: 'https://example.com/reject/123'
      });

      expect(result.success).toBe(true);
      expect(mailer.send).toHaveBeenCalledTimes(1);
    });
  });

  it('neutralise le HTML saisi par un utilisateur', async () => {
    mailer.send.mockResolvedValue({ id: 'e1' });
    await emailService.sendFeedbackNotification({
      userEmail: 'a@example.com', userName: '<b>x</b>', feedbackType: 'bug', message: '<img src=x onerror=1>', rating: 3
    });
    const { html } = mailer.send.mock.calls[0][0];
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });
});

describe('mailer (API Resend)', () => {
  const originalFetch = global.fetch;
  afterEach(() => { global.fetch = originalFetch; process.env.RESEND_API_KEY = 're_test'; });

  it('appelle Resend avec la clé, l\'expéditeur et les destinataires', async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ id: 'abc' }) }));
    await expect(realSend({ to: ['a@example.com ', ''], subject: 'Titre\r\nBcc: x', html: '<p>ok</p>' })).resolves.toEqual({ id: 'abc' });
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(options.headers.Authorization).toBe('Bearer re_test');
    expect(JSON.parse(options.body)).toEqual({ from: 'test@gaboninsight.com', to: ['a@example.com'], subject: 'Titre Bcc: x', html: '<p>ok</p>' });
  });

  it('remonte le refus de Resend', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 403, json: async () => ({ message: 'domain is not verified' }) }));
    await expect(realSend({ to: 'a@example.com', subject: 's' })).rejects.toThrow('Resend 403: domain is not verified');
  });

  it('n\'envoie rien sans clé', async () => {
    delete process.env.RESEND_API_KEY;
    global.fetch = jest.fn();
    await expect(realSend({ to: 'a@example.com', subject: 's' })).rejects.toThrow('non configurée');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
