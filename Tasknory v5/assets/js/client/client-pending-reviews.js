import { supabase } from "../../../supabase/config.js";

document.addEventListener("DOMContentLoaded", loadPendingReviews);

async function loadPendingReviews() {
  const container = document.getElementById("pendingReviewsList");

  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) {
    container.innerHTML = "<p class='error'>You must be logged in.</p>";
    return;
  }

  try {
    // ✅ CHANGED: Fetch SUBMITTED submissions (not approved)
    const { data: submissions, error: subErr } = await supabase
      .from("final_submissions")
      .select(`
        id,
        hire_id,
        file_url,
        created_at,
        status,
        hires (
          id,
          jobs(id, title, budget, payment_type),
          freelancer_id,
          users!hires_freelancer_id_fkey(full_name)
        )
      `)
      .eq("status", "submitted")  // ✅ CHANGED: Show submitted work directly
      .eq("hires.jobs.payment_type", "single")
      .order("created_at", { ascending: false });

    if (subErr) throw subErr;

    if (!submissions || submissions.length === 0) {
      container.innerHTML = "<p class='empty-state'>No pending submissions to review.</p>";
      return;
    }

    // Step 2 - Get hire IDs and check for existing payments
    const hireIds = submissions.map(sub => sub.hire_id);
    const { data: existingPayments, error: paymentErr } = await supabase
      .from("coin_transactions")
      .select("note")
      .eq("from_user_id", user.id)
      .or(`type.eq.payment,type.eq.milestone_payment`);

    // Filter out already-paid submissions
    const pendingSubs = submissions.filter(sub => {
      const isPaid = existingPayments?.some(payment => 
        payment.note && payment.note.includes(`Hire ${sub.hire_id}`)
      );
      return !isPaid; // Only show unpaid submissions
    });

    if (pendingSubs.length === 0) {
      container.innerHTML = "<p class='empty-state'>All payments have been processed.</p>";
      return;
    }

    container.innerHTML = "";

    pendingSubs.forEach((sub, index) => {
      const hire = sub.hires;
      const job = hire.jobs;
      
      const div = document.createElement("div");
      div.classList.add("submission-card");
      div.style.animationDelay = `${index * 0.1}s`;

      div.innerHTML = `
        <h3>${job.title}</h3>
        <p><strong>Freelancer:</strong> ${hire.users.full_name}</p>
        <p><strong>Submitted:</strong> ${new Date(sub.created_at).toLocaleString()}</p>
        <p><strong>Status:</strong> <span class="status-badge">${sub.status}</span></p>
        <p><strong>Payment Amount:</strong> ${Number(job.budget).toFixed(2)} TN</p>
        <p><a href="${sub.file_url}" target="_blank">📂 View Final Work</a></p>

        <div class="review-actions">
          <button class="btn btn-success confirm-btn" data-submission="${sub.id}" data-hire="${sub.hire_id}" data-amount="${job.budget}" data-freelancer="${hire.freelancer_id}">
            ✅ Approve & Pay
          </button>
          <button class="btn btn-danger dispute-btn" data-submission="${sub.id}">
            ❌ Request Revisions
          </button>
        </div>
      `;

      container.appendChild(div);
    });

    // Buttons
    document.querySelectorAll(".confirm-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const submissionId = e.target.dataset.submission;
        const hireId = e.target.dataset.hire;
        const amount = e.target.dataset.amount;
        const freelancerId = e.target.dataset.freelancer;
        await confirmWork(submissionId, hireId, amount, freelancerId);
      });
    });

    document.querySelectorAll(".dispute-btn").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        const submissionId = e.target.dataset.submission;
        await requestRevisions(submissionId);
      });
    });
  } catch (err) {
    console.error("Load error:", err);
    container.innerHTML = `<p class='error'>${err.message}</p>`;
  }
}

// ✅ UPDATED: Confirm Work → Mark as approved AND transfer payment
async function confirmWork(submissionId, hireId, amount, freelancerId) {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('You must be logged in.');

    // Get client's current balance
    const { data: client, error: clientError } = await supabase
      .from("users")
      .select("coin_balance")
      .eq("id", user.id)
      .single();

    if (clientError) throw clientError;

    const clientBalance = client.coin_balance || 0;
    const paymentAmount = parseFloat(amount);

    // Check if client has sufficient balance
    if (clientBalance < paymentAmount) {
      alert(`❌ Insufficient balance!\n\nYou need ${paymentAmount} TN but only have ${clientBalance} TN.\n\nPlease add more coins to approve this work.`);
      return;
    }

    // ✅ STEP 1: Update submission status to "approved"
    const { error: statusError } = await supabase
      .from("final_submissions")
      .update({ 
        status: "approved",
        approved_at: new Date().toISOString()
      })
      .eq("id", submissionId);

    if (statusError) throw statusError;

    // ✅ STEP 2: Process payment (same as before)
    const { data: freelancer, error: freelancerError } = await supabase
      .from("users")
      .select("coin_balance")
      .eq("id", freelancerId)
      .single();

    if (freelancerError) throw freelancerError;

    const freelancerBalance = freelancer.coin_balance || 0;
    const newClientBalance = clientBalance - paymentAmount;
    const newFreelancerBalance = freelancerBalance + paymentAmount;

    // Update client balance (DEDUCT)
    const { error: clientUpdateError } = await supabase
      .from("users")
      .update({ coin_balance: newClientBalance })
      .eq("id", user.id);

    if (clientUpdateError) throw clientUpdateError;

    // Update freelancer balance (ADD)
    const { error: freelancerUpdateError } = await supabase
      .from("users")
      .update({ coin_balance: newFreelancerBalance })
      .eq("id", freelancerId);

    if (freelancerUpdateError) throw freelancerUpdateError;

    // Create transaction record
    const { error: transactionError } = await supabase
      .from("coin_transactions")
      .insert({
        from_user_id: user.id,
        to_user_id: freelancerId,
        amount: paymentAmount,
        type: 'payment',
        note: `Payment for completed work - Hire ${hireId}`,
        balance_after: newClientBalance,
        created_at: new Date().toISOString()
      });

    if (transactionError) {
      console.warn('Could not create transaction record:', transactionError);
    }

    // Notify freelancer
    await supabase.from("notifications").insert({
      user_id: freelancerId,
      type: "payment",
      message: `Your work has been approved and payment of ${paymentAmount} TN has been released.`
    });

    alert(`✅ Work approved & paid!\n\nPayment of ${paymentAmount} TN has been transferred to the freelancer.\n\nYour new balance: ${newClientBalance} TN`);
    loadPendingReviews(); // Refresh the list
    
  } catch (err) {
    console.error("Approve & Pay failed:", err);
    alert("Failed to approve and pay: " + err.message);
  }
}

// ✅ NEW: Request Revisions function
async function requestRevisions(submissionId) {
  const reason = prompt("Please provide feedback for the freelancer (what needs to be improved):");
  
  if (reason === null) {
    return; // User cancelled
  }

  if (!reason.trim()) {
    alert("Please provide feedback to request revisions.");
    return;
  }

  try {
    // Update submission status to "rejected" with reason
    const { error: statusError } = await supabase
      .from("final_submissions")
      .update({ 
        status: "rejected",
        rejection_reason: reason
      })
      .eq("id", submissionId);

    if (statusError) throw statusError;

    // Get freelancer ID to notify
    const { data: submission, error: subError } = await supabase
      .from("final_submissions")
      .select(`
        hires(freelancer_id)
      `)
      .eq("id", submissionId)
      .single();

    if (!subError && submission) {
      await supabase.from("notifications").insert({
        user_id: submission.hires.freelancer_id,
        type: "revision",
        message: `Client requested revisions on your submission. Feedback: ${reason}`
      });
    }

    alert("✅ Revision request sent to freelancer.");
    loadPendingReviews(); // Refresh the list

  } catch (err) {
    console.error("Request revisions failed:", err);
    alert("Failed to request revisions: " + err.message);
  }
}

function escapeHtml(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}