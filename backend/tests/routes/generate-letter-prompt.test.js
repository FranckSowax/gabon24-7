/** Le courrier doit recevoir les vraies informations du projet. */
const { buildLetterPrompt } = require('../../routes/generate-letter');

const prompt = (project) => buildLetterPrompt({ project, user: { full_name: 'Personne Test', email: 'test@exemple.test' }, recipientType: 'mairie', recipientName: 'Mairie', letterSubject: 'Stand', letterPurpose: 'demande_autorisation' });

it('reprend le titre, le secteur, la description et la tranche de budget du projet', () => {
  const text = prompt({ proposition_titre: 'Atelier de jus', secteur_selectionne: 'Agroalimentaire', proposition_description: 'Jus de fruits locaux', budget: null, budget_selectionne: '500,000 - 2,000,000 XAF' });
  expect(text).toContain('Titre: Atelier de jus');
  expect(text).toContain('Secteur: Agroalimentaire');
  expect(text).toContain('Description: Jus de fruits locaux');
  expect(text).toContain('Budget estimé: 500 000 - 2 000 000 FCFA');
});

it("préfère le montant saisi et n'affiche ni « undefined » ni budget absurde", () => {
  expect(prompt({ title: 'Projet', budget: '5000000' })).toMatch(/Titre: Projet[\s\S]*Budget estimé: 5\s000\s000 FCFA/);
  const vide = prompt({ budget: '5', budget_selectionne: '5' });
  expect(vide).not.toContain('undefined');
  expect(vide).toContain('Budget estimé: Non spécifié');
});
