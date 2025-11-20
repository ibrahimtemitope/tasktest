import { supabase } from "../../supabase/config.js";

document.addEventListener("DOMContentLoaded", loadPendingMilestoneReviews);

async function loadPendingMilestoneReviews() {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  
  if (authError || !user) {
    document.getElementById("milestoneReviewsList").innerHTML = "<p class='error'>You must be logged in.</p>";
    return;
  }

  const container = document.getElementById("milestoneReviewsList");
  container.innerHTML = "<div class='loading'>Loading milestone submissions...</div>";

  try {
    // Fetch submitted milestones from jobs where user is client
    const { data: milestones, error: milestonesError } = await supabase
      .from("milestones")
      .select(`
        id,
        job_id,
        title,
        description,
        amount,
        status,
        sequence,
        submission_url,
        submitted_at,
        jobs(
          id,
          title,
          description,
          hires(
            id,
            freelancer_id,
            users!hires_freelancer_id_fkey(full_name)
          )
        ),
        milestone_submissions(
          message,
          created_at
        )
      `)
      .eq("status", "submitted")
      .eq("jobs.client_id", user.id)
      .order("submitted_at", { ascending: true });

    if (milestonesError) throw milestonesError;

    if (!milestones || milestones.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No Pending Milestone Reviews</h3>
          <p>All milestone submissions have been reviewed.</p>
          <p>New submissions from freelancers will appear here for your approval.</p>
        </div>
      `;
      updatePendingCount(0);
      return;
    }

    // Filter out milestones without valid job data
    const validMilestones = milestones.filter(milestone => 
      milestone.jobs && milestone.jobs.id && milestone.jobs.hires && milestone.jobs.hires.length > 0
    );

    if (validMilestones.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No Valid Submissions</h3>
          <p>There are issues with the milestone submission data.</p>
        </div>
      `;
      updatePendingCount(0);
      return;
    }

    // Render submissions
    container.innerHTML = '<div class="reviews-grid"></div>';
    const reviewsGrid = container.querySelector('.reviews-grid');

    validMilestones.forEach((milestone, index) => {
      const job = milestone.jobs;
      const hire = job.hires[0];
      const freelancerName = hire.users?.full_name || "Unknown Freelancer";
      const submission = milestone.milestone_submissions?.[0];
      
      const submissionCard = document.createElement("div");
      submissionCard.className = "submission-card";
      submissionCard.style.animationDelay = `${index * 0.1}s`;
      
      submissionCard.innerHTML = `
        <div class="submission-header">
          <h3>${escapeHtml(job.title)}</h3>
          <span class="submission-badge">Milestone ${milestone.sequence}</span>
        </div>
        
        <div class="submission-meta">
          <div class="meta-item">
            <span class="meta-label">Freelancer</span>
            <span class="meta-value">${escapeHtml(freelancerName)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Milestone Amount</span>
            <span class="meta-value">$${milestone.amount}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Submitted</span>
            <span class="meta-value">${new Date(milestone.submitted_at).toLocaleString()}</span>
          </div>
        </div>

        <div class="milestone-details">
          <h4>${escapeHtml(milestone.title)}</h4>
          <p class="milestone-description">${escapeHtml(milestone.description)}</p>
          
          ${submission ? `
            <div class="submission-message">
              <strong>Freelancer's Notes:</strong>
              <p>${escapeHtml(submission.message)}</p>
            </div>
          ` : ''}
        </div>

        <div class="submission-actions">
          <button class="btn btn-primary review-btn" data-milestone-id="${milestone.id}">
            👁️ Review Submission
          </button>
          <button class="btn btn-secondary" onclick="window.location.href='../chat/chat.html?hire=${hire.id}'">
            💬 Chat with Freelancer
          </button>
        </div>
      `;

      reviewsGrid.appendChild(submissionCard);
    });

    updatePendingCount(validMilestones.length);

    // Attach event listeners to review buttons
    document.querySelectorAll('.review-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const milestoneId = e.target.dataset.milestoneId;
        openReviewModal(milestoneId);
      });
    });

  } catch (error) {
    console.error("Error loading milestone reviews:", error);
    container.innerHTML = "<p class='error'>Error loading submissions. Please try again.</p>";
  }
}

// REMOVE THIS FUNCTION - we don't need coin holds anymore
/*
async function initializeMilestoneHolds(hireId, jobId) {
  // Remove this entire function
}
*/

async function openReviewModal(milestoneId) {
  const modal = document.getElementById('reviewModal');
  const modalTitle = document.getElementById('modalTitle');
  const reviewContent = document.getElementById('reviewContent');
  const approveBtn = document.getElementById('approveBtn');
  const rejectBtn = document.getElementById('rejectBtn');

  // Show loading state
  reviewContent.innerHTML = "<div class='loading'>Loading submission details...</div>";
  approveBtn.disabled = true;
  rejectBtn.disabled = true;

  try {
    // Fetch detailed milestone data
    const { data: milestone, error } = await supabase
      .from("milestones")
      .select(`
        id,
        job_id,
        title,
        description,
        amount,
        sequence,
        submission_url,
        submitted_at,
        jobs(
          id,
          title,
          client_id,
          hires(
            id,
            freelancer_id,
            users!hires_freelancer_id_fkey(full_name)
          )
        ),
        milestone_submissions(
          message,
          created_at
        )
      `)
      .eq("id", milestoneId)
      .single();

    if (error) throw error;

    if (!milestone) {
      reviewContent.innerHTML = "<p class='error'>Submission not found.</p>";
      return;
    }

    const job = milestone.jobs;
    const hire = job.hires[0];
    const freelancerName = hire.users?.full_name || "Unknown Freelancer";
    const submission = milestone.milestone_submissions?.[0];

    // Build review content
    reviewContent.innerHTML = `
      <div class="review-details">
        <div class="review-header">
          <h4>${escapeHtml(job.title)}</h4>
          <span class="amount-badge">$${milestone.amount}</span>
        </div>
        
        <div class="review-meta">
          <p><strong>Freelancer:</strong> ${escapeHtml(freelancerName)}</p>
          <p><strong>Milestone:</strong> ${milestone.sequence}. ${escapeHtml(milestone.title)}</p>
          <p><strong>Submitted:</strong> ${new Date(milestone.submitted_at).toLocaleString()}</p>
        </div>

        <div class="milestone-info">
          <h5>Milestone Requirements</h5>
          <p>${escapeHtml(milestone.description)}</p>
        </div>

        ${submission ? `
          <div class="submission-info">
            <h5>Freelancer's Submission Notes</h5>
            <p>${escapeHtml(submission.message)}</p>
          </div>
        ` : ''}

        <div class="submission-files">
          <h5>Deliverables</h5>
          ${milestone.submission_url ? `
            <a href="${milestone.submission_url}" target="_blank" class="download-link">
              📥 Download Submitted Files (ZIP)
            </a>
          ` : '<p>No files submitted.</p>'}
        </div>
      </div>
    `;

    // Set modal title
    modalTitle.textContent = `Review: ${escapeHtml(milestone.title)}`;

    // Enable buttons and set up event handlers
    approveBtn.disabled = false;
    rejectBtn.disabled = false;

    // Remove existing event listeners
    approveBtn.replaceWith(approveBtn.cloneNode(true));
    rejectBtn.replaceWith(rejectBtn.cloneNode(true));

    // Get fresh references to buttons
    const freshApproveBtn = document.getElementById('approveBtn');
    const freshRejectBtn = document.getElementById('rejectBtn');

    // Add new event listeners
    freshApproveBtn.addEventListener('click', () => handleMilestoneDecision(milestoneId, 'approve'));
    freshRejectBtn.addEventListener('click', () => handleMilestoneDecision(milestoneId, 'reject'));

    // Show modal
    modal.style.display = 'block';

  } catch (error) {
    console.error("Error loading review details:", error);
    reviewContent.innerHTML = "<p class='error'>Error loading submission details.</p>";
  }
}

async function handleMilestoneDecision(milestoneId, decision) {
  const approveBtn = document.getElementById('approveBtn');
  const rejectBtn = document.getElementById('rejectBtn');

  // Disable buttons during processing
  approveBtn.disabled = true;
  rejectBtn.disabled = true;

  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('You must be logged in.');

    if (decision === 'approve') {
      approveBtn.innerHTML = '✅ Approving...';
      
      // Update milestone status
      const { error: updateError } = await supabase
        .from("milestones")
        .update({
          status: 'approved',
          approved_at: new Date().toISOString()
        })
        .eq('id', milestoneId);

      if (updateError) throw updateError;

      // Release payment for this milestone
      await releaseMilestonePayment(milestoneId);

      // Notify freelancer
      await notifyFreelancer(milestoneId, 'approved');

      approveBtn.innerHTML = '✅ Approved!';
      setTimeout(() => {
        document.getElementById('reviewModal').style.display = 'none';
        loadPendingMilestoneReviews(); // Refresh the list
      }, 1000);

    } else if (decision === 'reject') {
      rejectBtn.innerHTML = '❌ Rejecting...';
      
      const reason = prompt("Please provide feedback for the freelancer (what needs to be improved):");
      if (reason === null) {
        // User cancelled
        approveBtn.disabled = false;
        rejectBtn.disabled = false;
        rejectBtn.innerHTML = '❌ Request Revisions';
        return;
      }

      // Update milestone status WITH rejection reason
      const { error: updateError } = await supabase
        .from("milestones")
        .update({
          status: 'rejected',
          rejection_reason: reason
        })
        .eq('id', milestoneId);

      if (updateError) throw updateError;

      // Notify freelancer with reason
      await notifyFreelancer(milestoneId, 'rejected', reason);

      rejectBtn.innerHTML = '❌ Rejected!';
      setTimeout(() => {
        document.getElementById('reviewModal').style.display = 'none';
        loadPendingMilestoneReviews(); // Refresh the list
      }, 1000);
    }

  } catch (error) {
    console.error("Error processing milestone decision:", error);
    alert('Failed to process decision: ' + error.message);
    
    // Reset buttons
    approveBtn.disabled = false;
    rejectBtn.disabled = false;
    approveBtn.innerHTML = '✅ Approve & Release Payment';
    rejectBtn.innerHTML = '❌ Request Revisions';
  }
}

// ✅ UPDATED: Release milestone payment with balance validation
async function releaseMilestonePayment(milestoneId) {
  try {
    // Get milestone details including amount and client info
    const { data: milestone, error: milestoneError } = await supabase
      .from("milestones")
      .select(`
        amount,
        job_id,
        jobs(
          id,
          client_id,
          hires(
            id,
            freelancer_id
          )
        )
      `)
      .eq('id', milestoneId)
      .single();

    if (milestoneError) throw milestoneError;

    const hire = milestone.jobs.hires[0];
    if (!hire) throw new Error('Hire not found for this milestone');

    // Get client's current balance
    const { data: client, error: clientError } = await supabase
      .from("users")
      .select("coin_balance")
      .eq("id", milestone.jobs.client_id)
      .single();

    if (clientError) throw clientError;

    const clientBalance = client.coin_balance || 0;
    const paymentAmount = parseFloat(milestone.amount);

    // Check if client has sufficient balance
    if (clientBalance < paymentAmount) {
      throw new Error(`Insufficient balance! You need ${paymentAmount} TN but only have ${clientBalance} TN.`);
    }

    // Get freelancer's current balance
    const { data: freelancer, error: freelancerError } = await supabase
      .from("users")
      .select("coin_balance")
      .eq("id", hire.freelancer_id)
      .single();

    if (freelancerError) throw freelancerError;

    const freelancerBalance = freelancer.coin_balance || 0;

    // Calculate new balances
    const newClientBalance = clientBalance - paymentAmount;
    const newFreelancerBalance = freelancerBalance + paymentAmount;

    // Update client balance (DEDUCT)
    const { error: clientUpdateError } = await supabase
      .from("users")
      .update({ 
        coin_balance: newClientBalance 
      })
      .eq('id', milestone.jobs.client_id);

    if (clientUpdateError) throw clientUpdateError;

    // Update freelancer balance (ADD)
    const { error: freelancerUpdateError } = await supabase
      .from("users")
      .update({ 
        coin_balance: newFreelancerBalance 
      })
      .eq('id', hire.freelancer_id);

    if (freelancerUpdateError) throw freelancerUpdateError;

    // Create transaction record
    const { error: transactionError } = await supabase
      .from("coin_transactions")
      .insert({
        from_user_id: milestone.jobs.client_id,
        to_user_id: hire.freelancer_id,
        amount: paymentAmount,
        type: 'milestone_payment',
        note: `Milestone payment - Milestone ${milestoneId}`,
        balance_after: newClientBalance,
        created_at: new Date().toISOString()
      });

    if (transactionError) {
      console.warn('Could not create transaction record:', transactionError);
    }

    console.log(`Released $${paymentAmount} for milestone ${milestoneId}. Client: ${newClientBalance}, Freelancer: ${newFreelancerBalance}`);

  } catch (error) {
    console.error("Error releasing milestone payment:", error);
    throw error;
  }
}

async function notifyFreelancer(milestoneId, decision, reason = '') {
  try {
    // Get milestone and freelancer details
    const { data: milestone, error } = await supabase
      .from("milestones")
      .select(`
        title,
        jobs(
          hires(
            freelancer_id
          )
        )
      `)
      .eq('id', milestoneId)
      .single();

    if (error) throw error;

    const hire = milestone.jobs.hires[0];
    if (!hire) throw new Error('Hire not found');

    let message = '';
    if (decision === 'approved') {
      message = `Your milestone "${milestone.title}" has been approved and payment has been released.`;
    } else if (decision === 'rejected') {
      message = `Your milestone "${milestone.title}" needs revisions. Feedback: ${reason}`;
    }

    await supabase.from("notifications").insert({
      user_id: hire.freelancer_id,
      type: "milestone",
      message: message
    });

  } catch (error) {
    console.error("Error notifying freelancer:", error);
    // Don't throw error here - notification failure shouldn't block the main action
  }
}

function updatePendingCount(count) {
  document.getElementById('pendingCount').textContent = count;
}

// Helper function to escape HTML
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}