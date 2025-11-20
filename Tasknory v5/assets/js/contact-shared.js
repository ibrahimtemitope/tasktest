// js/contact-shared.js
import { supabase } from '../../supabase/config.js';

export const CONTACT_CATEGORIES = {
    freelancer: [
        { value: 'account_verification', label: 'Account Verification Issues' },
        { value: 'payment_help', label: 'Payment & Fees Help' },
        { value: 'profile_support', label: 'Profile & Portfolio Support' },
        { value: 'job_matching', label: 'Job Matching Questions' },
        { value: 'technical_support', label: 'Technical Support' },
        { value: 'feature_request', label: 'Feature Requests' },
        { value: 'dispute', label: 'Dispute Resolution' },
        { value: 'other', label: 'Other Issues' }
    ],
    client: [
        { value: 'hiring_help', label: 'Hiring Process Help' },
        { value: 'payment_issues', label: 'Payment Problems' },
        { value: 'freelancer_issues', label: 'Freelancer Issues' },
        { value: 'account_support', label: 'Account Support' },
        { value: 'technical_support', label: 'Technical Support' },
        { value: 'feature_request', label: 'Feature Requests' },
        { value: 'refund_request', label: 'Refund Requests' },
        { value: 'other', label: 'Other Issues' }
    ]
};

// Submit contact form
export async function submitContactForm(formData, userType) {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    
    const contactData = {
        user_id: user?.id || null,
        user_type: userType,
        name: formData.get('name'),
        email: formData.get('email'),
        subject: formData.get('subject'),
        message: formData.get('message'),
        category: formData.get('category'),
        status: 'new',
        allow_user_response: false
    };

    const { data, error } = await supabase
        .from('contact_messages')
        .insert([contactData])
        .select()
        .single();

    if (error) {
        throw new Error(error.message);
    }

    return data;
}

// Get user's contact history
export async function getUserContactHistory() {
    const { data: { user } } = await supabase.auth.getUser();
    
    if (!user) {
        return [];
    }

    const { data, error } = await supabase
        .from('contact_messages')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

    if (error) {
        console.error('Error fetching contact history:', error);
        return [];
    }

    return data || [];
}

// Submit user follow-up response
export async function submitUserFollowUp(messageId, followUpMessage) {
    const { data: { user } } = await supabase.auth.getUser();
    
    if (!user) {
        throw new Error('Not authenticated');
    }

    const { data, error } = await supabase
        .from('contact_messages')
        .update({
            user_follow_up: followUpMessage,
            user_follow_up_at: new Date().toISOString(),
            status: 'in_progress',
            allow_user_response: false
        })
        .eq('id', messageId)
        .eq('user_id', user.id)
        .eq('allow_user_response', true)
        .select()
        .single();

    if (error) {
        throw new Error(error.message);
    }

    return data;
}