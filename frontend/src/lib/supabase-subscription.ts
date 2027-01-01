import { supabase } from '@/lib/supabase';

// Helper functions pour la gestion des abonnements
export const subscriptionHelpers = {
  async getUserSubscription(userId: string) {
    const { data, error } = await supabase
      .rpc('get_user_subscription_status', { user_uuid: userId });
    
    if (error) {
      console.error('Error fetching subscription:', error);
      return null;
    }
    
    return data;
  },

  async checkFeatureAccess(userId: string, feature: string): Promise<boolean> {
    const subscription = await this.getUserSubscription(userId);
    
    if (!subscription || !subscription.is_active) {
      // Vérifier les features du plan gratuit
      return this.checkFreeFeatures(feature);
    }
    
    const features = subscription.features as string[];
    return features.some(f => f.toLowerCase().includes(feature.toLowerCase()));
  },

  checkFreeFeatures(feature: string): boolean {
    const freeFeatures = [
      'articles_limited',
      'search_basic',
      'newsletter_weekly'
    ];
    
    return freeFeatures.includes(feature);
  },

  async trackFeatureUsage(userId: string, feature: string) {
    const { error } = await supabase
      .from('feature_usage')
      .upsert({
        user_id: userId,
        feature_name: feature,
        usage_count: 1,
        last_used_at: new Date().toISOString()
      }, {
        onConflict: 'user_id,feature_name',
        ignoreDuplicates: false
      });
    
    if (error) {
      console.error('Error tracking feature usage:', error);
    }
  },

  async getSubscriptionPlans() {
    const { data, error } = await supabase
      .from('subscription_plans')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) {
      console.error('Error fetching plans:', error);
      return [];
    }

    return data || [];
  },

  // createSubscription (essai de 7 jours qui n'ouvrait aucun droit), updateSubscriptionStatus et recordPayment ont été retirées : changer le statut d'un abonnement ou inscrire un paiement
  // depuis le navigateur n'est pas permis (réservé au serveur après paiement).
};
