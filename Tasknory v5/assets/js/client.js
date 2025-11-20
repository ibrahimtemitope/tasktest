import { supabase } from "../../supabase/config.js";

// Utility
function formToObject(form) {
  const data = new FormData(form);
  return Object.fromEntries(data.entries());
}

// Handle job posting
async function handleJobPost(event) {
  event.preventDefault();
  
  const {
    data: { user },
    error: sessionError,
  } = await supabase.auth.getUser();
  
  if (sessionError || !user) {
    alert("You must be logged in to post a job.");
    return;
  }

  // ✅ NEW: Check ID verification first
  const { data: clientData, error: clientError } = await supabase
    .from("users")
    .select("id_verified, gov_id_path")
    .eq("id", user.id)
    .single();

  if (clientError) {
    console.error("Error fetching client data:", clientError);
    return;
  }

  // Check if ID is verified
  if (!clientData.id_verified) {
    if (!clientData.gov_id_path) {
      alert("❌ Please upload your government ID in settings before posting jobs.");
      window.location.href = "settings.html"; // Redirect to settings
    } else {
      alert("⏳ Your ID is pending admin verification. You'll be able to post jobs once verified.");
    }
    return;
  }

  const data = formToObject(event.target);
  const skillSelect = document.getElementById("requiredSkillsSelect");
  const selectedSkillIds = Array.from(skillSelect.selectedOptions).map((opt) =>
    parseInt(opt.value)
  );

  // Rest of your existing job posting logic...
  const paymentType = data.payment_type;
  let milestonesData = [];
  let totalBudget = 0;

  if (paymentType === 'milestone') {
    milestonesData = collectMilestonesData();
    
    if (milestonesData.length === 0) {
      alert("Please add at least one milestone for milestone-based jobs.");
      return;
    }

    totalBudget = milestonesData.reduce((sum, milestone) => sum + milestone.amount, 0);
    
    if (totalBudget <= 0) {
      alert("Total milestone budget must be greater than 0.");
      return;
    }
  } else {
    totalBudget = parseFloat(data.budget);
  }

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .insert({
      client_id: user.id,
      title: data.title,
      description: data.description,
      expected_outcome: data.expected_outcome,
      required_skill_ids: selectedSkillIds,
      preferred_tone: data.preferred_tone,
      budget: totalBudget,
      language: data.language || "English",
      deadline: data.deadline ? new Date(data.deadline).toISOString() : null,
      payment_type: paymentType,
      approved: false,
    })
    .select('id')
    .single();

  if (jobError) {
    alert("Job posting failed: " + jobError.message);
    return;
  }

  if (paymentType === 'milestone' && milestonesData.length > 0) {
    const milestonesWithJobId = milestonesData.map(milestone => ({
      job_id: job.id,
      title: milestone.title,
      description: milestone.description,
      amount: milestone.amount,
      sequence: milestone.sequence,
      status: 'pending'
    }));

    const { error: milestonesError } = await supabase
      .from("milestones")
      .insert(milestonesWithJobId);

    if (milestonesError) {
      console.error("Failed to create milestones:", milestonesError);
    }
  }

  alert("Job submitted! Awaiting admin approval.");
  event.target.reset();
  
  const milestonesSection = document.getElementById("milestonesSection");
  const singleBudgetGroup = document.getElementById("singleBudgetGroup");
  const paymentTypeSelect = document.getElementById("payment_type");
  
  milestonesSection.style.display = 'none';
  singleBudgetGroup.style.display = 'block';
  paymentTypeSelect.value = 'single';
  
  const milestonesContainer = document.getElementById("milestonesContainer");
  milestonesContainer.innerHTML = '';
}

// NEW: Collect milestones data from form
function collectMilestonesData() {
  const milestones = [];
  const milestoneElements = document.querySelectorAll('.milestone-item');
  
  milestoneElements.forEach((element, index) => {
    const title = element.querySelector('.milestone-title')?.value;
    const amount = element.querySelector('.milestone-amount')?.value;
    const description = element.querySelector('.milestone-description')?.value;
    
    if (title && amount && description) {
      milestones.push({
        sequence: index + 1,
        title: title.trim(),
        amount: parseFloat(amount),
        description: description.trim()
      });
    }
  });
  
  return milestones;
}

// Load matches for this client
export async function loadMatches() {
  const matchesList = document.getElementById("matchesList");

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    matchesList.innerHTML =
      "<p class='error'>You must be logged in to view matches.</p>";
    return;
  }

  // ✅ Fetch matches with freelancer skills + skill names + hires
  // ✅ CORRECTED: Fixed the select query syntax
  const { data, error: matchError } = await supabase
    .from("job_matches")
    .select(
      `
      id,
      score,
      approved,
      jobs(
        id,
        title,
        description,
        client_id,
        required_skill_ids,
        payment_type,
        hires(id)
      ),
      users(
        id,
        full_name,
        tone,
        language,
        tasknory_choice,
        tasknory_partner,
        main_badges(name),
        freelancer_skills(
          skill_id,
          verified,
          skills_master(skill_name)
        )
      )
    `
    )
    .eq("approved", true);

  if (matchError) {
    matchesList.innerHTML = "<p class='error'>Error loading matches.</p>";
    console.error(matchError);
    return;
  }

  // ✅ Only client's matches
  const clientMatches = data.filter((m) => m.jobs.client_id === user.id);

  // ✅ Filter: only show matches if no hire exists for that job
  const unHiredMatches = clientMatches.filter(
    (m) => !m.jobs.hires || m.jobs.hires.length === 0
  );

  if (unHiredMatches.length === 0) {
    matchesList.innerHTML =
      "<p class='loading'>No available matches (job already hired).</p>";
    return;
  }

  // Create proper grid structure
  matchesList.innerHTML = '<div class="matches-grid"></div>';
  const matchesGrid = matchesList.querySelector(".matches-grid");

  unHiredMatches.forEach((match, index) => {
    const freelancer = match.users;
    const jobSkills = match.jobs.required_skill_ids || [];
    const freelancerSkills = freelancer.freelancer_skills || [];

    // ✅ Match skills vs job required skills
    const matchedSkills = freelancerSkills.filter((fs) =>
      jobSkills.includes(fs.skill_id)
    );

    const matchedList = matchedSkills
      .map(
        (s) =>
          `<li>${s.skills_master.skill_name} ${
            s.verified ? "<span class='badge verified'>Verified</span>" : ""
          }</li>`
      )
      .join("");

    const card = document.createElement("div");
    card.classList.add("card");
    card.style.animationDelay = `${index * 0.1}s`;

    // NEW: Add payment type badge
    const paymentTypeBadge = match.jobs.payment_type === 'milestone' 
      ? '<span class="badge milestone-badge">💰 Milestone-based</span>'
      : '<span class="badge single-badge">💳 Single Payment</span>';

    card.innerHTML = `
      <h3>${match.jobs.title}</h3>
      <p class="job-description">${match.jobs.description}</p>
      ${paymentTypeBadge}
      <hr>
      <div class="match-info">
        <p><strong>Freelancer:</strong> ${freelancer.full_name}</p>
        <div class="freelancer-badges">
  ${
    freelancer.main_badges
      ? `<span class="badge ladder">${freelancer.main_badges.name}</span>`
      : ""
  }
  ${freelancer.tasknory_choice ? `<span class="badge choice">Tasknory Choice</span>` : ""}
  ${freelancer.tasknory_partner ? `<span class="badge partner">Tasknory Partner</span>` : ""}
</div>

        <p><strong>Tone:</strong> ${freelancer.tone}</p>
        <p><strong>Language:</strong> ${freelancer.language}</p>
        <p><strong>Match Score:</strong> <span class="score-indicator">${
          match.score
        }%</span></p>
      </div>
      <div class="matched-skills">
        <h4>Matched Skills</h4>
        ${
          matchedSkills.length > 0
            ? `<ul>${matchedList}</ul>`
            : `<p class="no-skills">No skills matched yet</p>`
        }
      </div>
      <div class="card-actions">
  <button class="btn btn-primary hire-btn">Hire Freelancer</button>
  <button class="btn btn-secondary view-profile-btn" data-id="${freelancer.id}">
    View Profile
  </button>
</div>

    `;

    card.querySelector(".hire-btn").addEventListener("click", () => {
      hireFreelancer(
        match.id,
        freelancer.id,
        freelancer.full_name,
        match.jobs.id
      );
    });

    matchesGrid.appendChild(card);
  });

  // View profile
document.querySelectorAll(".view-profile-btn").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    const freelancerId = e.target.dataset.id;
    window.location.href = `../client/freelancer-profile.html?id=${freelancerId}`;
  });
});

}


// Hire freelancer
// NEW: Calculate total unpaid commitments for a client
async function calculateTotalCommitments(clientId) {
  try {
    let totalCommitments = 0;

    // 1. Calculate single payment commitments (ACTIVE jobs where work is NOT completed)
    const { data: singleJobs, error: singleError } = await supabase
      .from("hires")
      .select(`
        id,
        jobs!inner(
          budget,
          payment_type
        ),
        final_submissions(status)
      `)
      .eq("client_id", clientId)
      .eq("jobs.payment_type", "single");

    if (!singleError && singleJobs) {
      singleJobs.forEach(hire => {
        const hasApprovedSubmission = hire.final_submissions?.some(sub => sub.status === "approved");
        
        // Only count if NO approved final submission (work not completed)
        if (!hasApprovedSubmission) {
          totalCommitments += parseFloat(hire.jobs.budget) || 0;
        }
      });
    }

    // 2. Calculate milestone commitments (ONLY from HIRED jobs)
    const { data: milestoneCommitments, error: milestoneError } = await supabase
      .from("milestones")
      .select(`
        amount,
        status,
        jobs!inner(
          id,
          client_id,
          hires!inner(id)  // Check if job has hires
        )
      `)
      .eq("jobs.client_id", clientId)
      .eq("jobs.hires.client_id", clientId)  // Ensure client owns the hire
      .in("status", ["pending", "submitted"]);

    if (!milestoneError && milestoneCommitments) {
      milestoneCommitments.forEach(milestone => {
        totalCommitments += parseFloat(milestone.amount) || 0;
      });
    }

    console.log("Total commitments calculated:", totalCommitments);
    return totalCommitments;
  } catch (error) {
    console.error("Error calculating commitments:", error);
    return 0;
  }
}

// UPDATED: Hire freelancer with balance check
// UPDATED: Hire freelancer with balance check - NO RPC
window.hireFreelancer = async function (matchId, freelancerId, freelancerName, jobId) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    alert("You must be logged in.");
    return;
  }

  try {
    // STEP 1: Get job details and client balance
    const { data: job, error: jobErr } = await supabase
      .from("jobs")
      .select("budget, payment_type, title, approved")
      .eq("id", jobId)
      .single();

    if (jobErr) throw jobErr;

    // Check if job is approved
    if (!job.approved) {
      alert("This job is not yet approved by admin.");
      return;
    }

    const { data: client, error: clientErr } = await supabase
      .from("users")
      .select("coin_balance")
      .eq("id", user.id)
      .single();

    if (clientErr) throw clientErr;

    // STEP 2: Calculate total commitments and new job cost
    const currentBalance = client.coin_balance || 0;
    const totalCommitments = await calculateTotalCommitments(user.id);
    const newJobCost = parseFloat(job.budget);
    
    const totalNeeded = totalCommitments + newJobCost;

    // STEP 3: Check if client can afford
    if (currentBalance < totalNeeded) {
      const shortfall = totalNeeded - currentBalance;
      alert(`❌ Insufficient balance!\n\nYou need ${totalNeeded.toFixed(2)} TN but only have ${currentBalance.toFixed(2)} TN.\n\nShortfall: ${shortfall.toFixed(2)} TN\n\nPlease add more coins to hire this freelancer.`);
      return;
    }

    // STEP 4: Create hire record directly (NO RPC)
    const { data: hire, error: hireError } = await supabase
      .from("hires")
      .insert({
        job_id: jobId,
        client_id: user.id,
        freelancer_id: freelancerId,
        created_at: new Date().toISOString()
      })
      .select('id')
      .single();

    if (hireError) throw hireError;

    // STEP 5: Update job_match to mark as hired
    const { error: matchError } = await supabase
      .from("job_matches")
      .update({ approved: false }) // or whatever marks it as hired
      .eq("id", matchId);

    if (matchError) {
      console.warn("Could not update job match:", matchError);
    }

    // STEP 6: Success - redirect to chat
    alert(`✅ You hired ${freelancerName}!\n\nJob: ${job.title}\nCost: ${newJobCost} TN\nRemaining Balance: ${currentBalance.toFixed(2)} TN`);
    window.location.href = `../chat/chat.html?hire=${hire.id}`;
    
  } catch (err) {
    console.error("Hire error:", err);
    alert("An unexpected error occurred while hiring: " + err.message);
  }
};

// Load skills for job posting
async function loadSkills(selectId) {
  const { data, error } = await supabase
    .from("skills_master")
    .select("*")
    .order("skill_name");
  if (error) {
    console.error("Error loading skills:", error.message);
    return;
  }

  const select = document.getElementById(selectId);
  data.forEach((skill) => {
    const option = document.createElement("option");
    option.value = skill.id;
    option.textContent = skill.skill_name;
    select.appendChild(option);
  });
}

async function loadNotifications() {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const list = document.getElementById("notificationsList");
  if (error || !data || data.length === 0) {
    list.innerHTML = "<li class='loading'>No notifications</li>";
    return;
  }

  list.innerHTML = "";
  data.forEach((n) => {
    const li = document.createElement("li");
    li.innerHTML = `
      ${n.message}
      <button class="dismiss-btn" data-id="${n.id}">Dismiss</button>
    `;
    list.appendChild(li);
  });

  document.querySelectorAll(".dismiss-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      const id = e.target.dataset.id;
      await deleteNotification(id);
      e.target.parentElement.remove();
    });
  });
}

async function deleteNotification(id) {
  const { error } = await supabase.from("notifications").delete().eq("id", id);
  if (error) {
    console.error("Failed to delete notification:", error.message);
  }
}

// Hires
// Hires - UPDATED: Remove coin holds references
async function loadHires() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;

  // Get all hires for the client
  const { data: hires, error } = await supabase
    .from("hires")
    .select(`
      id,
      created_at,
      job_id,
      jobs(title, description, payment_type),
      users!hires_freelancer_id_fkey(full_name),
      final_submissions(status, id)
    `)
    .eq("client_id", user.id)
    .order("created_at", { ascending: false });

  const container = document.getElementById("hiresList");
  if (error) {
    console.error("Hires query error:", error);
    container.innerHTML = "<p class='error'>Error loading hires: " + error.message + "</p>";
    return;
  }

  if (!hires || hires.length === 0) {
    container.innerHTML = "<p class='loading'>No hires yet.</p>";
    return;
  }

  // Get milestones data for milestone payment jobs
  const milestoneJobIds = hires
    .filter(h => h.jobs.payment_type === 'milestone')
    .map(h => h.job_id);

  let milestonesData = [];
  if (milestoneJobIds.length > 0) {
    const { data: milestones, error: milestonesError } = await supabase
      .from("milestones")
      .select("job_id, status")
      .in("job_id", milestoneJobIds);

    if (milestonesError) {
      console.error("Milestones query error:", milestonesError);
    } else {
      milestonesData = milestones || [];
    }
  }

  // Group milestones by job_id and check if all are approved
  const milestonesByJob = {};
  milestonesData.forEach(milestone => {
    if (!milestonesByJob[milestone.job_id]) {
      milestonesByJob[milestone.job_id] = [];
    }
    milestonesByJob[milestone.job_id].push(milestone.status);
  });

  // Filter hires based on your criteria - UPDATED for new system
  const filteredHires = hires.filter(hire => {
    if (hire.jobs.payment_type === 'single') {
      // For single payment: only show if final submission is not approved/paid
      const finalSub = hire.final_submissions?.[0];
      return !finalSub || finalSub.status !== 'approved';
    } else if (hire.jobs.payment_type === 'milestone') {
      // For milestone payment: only show if NOT all milestones are approved
      const jobMilestones = milestonesByJob[hire.job_id] || [];
      if (jobMilestones.length === 0) {
        return true; // Show if no milestones found (new hire)
      }
      // Check if ALL milestones are approved
      const allApproved = jobMilestones.every(status => status === 'approved');
      return !allApproved; // Show if NOT all approved
    }
    return true;
  });

  if (filteredHires.length === 0) {
    container.innerHTML = "<p class='loading'>No active hires.</p>";
    return;
  }

  // Render the filtered hires
  container.innerHTML = '<div class="hires-grid"></div>';
  const hiresGrid = container.querySelector(".hires-grid");

  filteredHires.forEach((hire, index) => {
    const finalSub = hire.final_submissions?.[0];
    
    // Add payment type indicator
    const paymentTypeBadge = hire.jobs.payment_type === 'milestone' 
      ? '<span class="badge milestone-badge">💰 Milestone-based</span>'
      : '<span class="badge single-badge">💳 Single Payment</span>';

    // Add status info based on payment type - UPDATED
    let statusInfo = '';
    if (hire.jobs.payment_type === 'single') {
      const finalStatus = finalSub?.status || 'pending';
      statusInfo = `<p><strong>Submission Status:</strong> ${finalStatus}</p>`;
    } else if (hire.jobs.payment_type === 'milestone') {
      const jobMilestones = milestonesByJob[hire.job_id] || [];
      const approvedCount = jobMilestones.filter(status => status === 'approved').length;
      const totalCount = jobMilestones.length;
      statusInfo = `<p><strong>Milestone Progress:</strong> ${approvedCount}/${totalCount} completed</p>`;
    }

    const card = document.createElement("div");
    card.classList.add("card");
    card.style.animationDelay = `${index * 0.1}s`;

    card.innerHTML = `
      <h3>${hire.jobs.title}</h3>
      ${paymentTypeBadge}
      <p>${hire.jobs.description}</p>
      <p><strong>Freelancer:</strong> ${hire.users.full_name}</p>
      ${statusInfo}
      <small>Hired on ${new Date(hire.created_at).toLocaleString()}</small>
      <div class="card-actions">
        <button class="btn btn-primary"
          onclick="window.location.href='../chat/chat.html?hire=${hire.id}'">
          Chat
        </button>
        ${hire.jobs.payment_type === 'milestone' ? `
          <button class="btn btn-secondary"
            onclick="window.location.href='milestone-reviews.html?hire=${hire.id}'">
            Review Milestones
          </button>
        ` : ''}
      </div>
    `;

    hiresGrid.appendChild(card);
  });
}

// Initialize everything
document.addEventListener("DOMContentLoaded", async () => {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Load components based on current page
  if (document.getElementById("matchesList")) loadMatches();
  if (document.getElementById("notificationsList")) loadNotifications();
  if (document.getElementById("hiresList")) loadHires();
  if (document.getElementById("requiredSkillsSelect"))
    loadSkills("requiredSkillsSelect");

  // Attach job form if exists
  const jobForm = document.getElementById("jobPostForm");
  if (jobForm) jobForm.addEventListener("submit", handleJobPost);
});

document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("matchesList")) loadMatches();
  if (document.getElementById("hiresList")) loadHires();
});

// ... rest of the existing functions (createContract, markPaymentSent, loadClientSummary, theme toggle) remain unchanged

// Initialize everything
document.addEventListener("DOMContentLoaded", async () => {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Load components based on current page
  if (document.getElementById("matchesList")) loadMatches();
  if (document.getElementById("notificationsList")) loadNotifications();
  if (document.getElementById("hiresList")) loadHires();
  if (document.getElementById("requiredSkillsSelect"))
    loadSkills("requiredSkillsSelect");

  // Attach job form if exists
  const jobForm = document.getElementById("jobPostForm");
  if (jobForm) jobForm.addEventListener("submit", handleJobPost);
});

document.addEventListener("DOMContentLoaded", () => {
  if (document.getElementById("matchesList")) loadMatches();
  if (document.getElementById("hiresList")) loadHires();
});


async function loadClientSummary() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return;

  try {
    // 1️⃣ Fetch client info with wallet data
    const { data: client, error: clientError } = await supabase
      .from("users")
      .select("full_name, coin_balance, account_number")
      .eq("id", user.id)
      .single();

    if (clientError) throw clientError;

    // 2️⃣ Calculate total spent from coin transactions (outgoing payments)
    const { data: payments, error: paymentsError } = await supabase
      .from("coin_transactions")
      .select("amount")
      .eq("from_user_id", user.id)
      .in("type", ['payment', 'milestone_payment', 'transfer']);

    if (paymentsError) throw paymentsError;

    // 3️⃣ Calculate active projects (hires that aren't fully completed)
    const { data: activeHires, error: hiresError } = await supabase
      .from("hires")
      .select(`
        id,
        job_id,
        jobs(
          payment_type,
          milestones(status)
        )
      `)
      .eq("client_id", user.id);

    if (hiresError) throw hiresError;

    // Calculate metrics - UPDATED: Remove coin holds
    const totalSpent = payments?.reduce((sum, payment) => sum + (payment.amount || 0), 0) || 0;

    // Count active projects - UPDATED logic
    let activeProjectsCount = 0;
    activeHires?.forEach(hire => {
      if (hire.jobs.payment_type === 'milestone') {
        const milestones = hire.jobs.milestones || [];
        const allApproved = milestones.every(m => m.status === 'approved');
        if (!allApproved) {
          activeProjectsCount++;
        }
      } else {
        // For single payment jobs, consider active if no final submission or not approved
        activeProjectsCount++; // Simplified for now
      }
    });

    // 4️⃣ Render into DOM - UPDATED: Remove coin holds display
    const updateElement = (id, value) => {
      const element = document.getElementById(id);
      if (element) element.textContent = value;
    };

    updateElement("clientName", client.full_name);
    updateElement("coinBalance", `${client.coin_balance || 0} TN`);
    updateElement("totalSpent", `${totalSpent.toLocaleString()} TN`);
    updateElement("activeProjects", activeProjectsCount);
    updateElement("accountNumber", client.account_number || "Not set");

    // Remove or hide the coin holds element if it exists
    const coinHoldsElement = document.getElementById("coinHolds");
    if (coinHoldsElement) {
      coinHoldsElement.textContent = "0 TN"; // Or hide it: coinHoldsElement.style.display = 'none';
    }

  } catch (error) {
    console.error("Error loading client summary:", error);
    
    // Show error states
    const updateElement = (id, value) => {
      const element = document.getElementById(id);
      if (element) element.textContent = value;
    };

    updateElement("clientName", "Error loading");
    updateElement("coinBalance", "Error");
    updateElement("totalSpent", "Error");
    updateElement("activeProjects", "Error");
  }
}

// 🔥 Run on page load
document.addEventListener("DOMContentLoaded", () => {
  loadClientSummary();
});

// Theme Toggle Functionality
function initThemeToggle() {
  const themeToggle = document.getElementById("themeToggle");
  if (!themeToggle) return;

  const themeIcon = themeToggle.querySelector(".theme-icon");
  const themeLabel = themeToggle.querySelector(".theme-label");

  // Check for saved theme or prefer-color-scheme
  const savedTheme = localStorage.getItem("client-theme");
  const prefersLight = window.matchMedia(
    "(prefers-color-scheme: light)"
  ).matches;

  if (savedTheme === "light" || (!savedTheme && prefersLight)) {
    document.documentElement.setAttribute("data-theme", "light");
    themeIcon.textContent = "🌙";
    themeLabel.textContent = "Dark Mode";
  } else {
    document.documentElement.setAttribute("data-theme", "dark");
    themeIcon.textContent = "☀️";
    themeLabel.textContent = "Light Mode";
  }

  themeToggle.addEventListener("click", () => {
    const currentTheme = document.documentElement.getAttribute("data-theme");

    if (currentTheme === "light") {
      document.documentElement.setAttribute("data-theme", "dark");
      themeIcon.textContent = "☀️";
      themeLabel.textContent = "Light Mode";
      localStorage.setItem("client-theme", "dark");
    } else {
      document.documentElement.setAttribute("data-theme", "light");
      themeIcon.textContent = "🌙";
      themeLabel.textContent = "Dark Mode";
      localStorage.setItem("client-theme", "light");
    }
  });
}

// Initialize theme toggle when DOM loads
document.addEventListener("DOMContentLoaded", () => {
  initThemeToggle();
});


// Load verification banner
async function loadVerificationBanner() {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  
  if (authError || !user) return;

  const { data: userData, error } = await supabase
    .from("users")
    .select("id_verified, gov_id_path, id_rejection_reason")
    .eq("id", user.id)
    .single();

  if (error) {
    console.error("Error loading user data:", error);
    return;
  }

  const banner = document.getElementById("verificationBanner");
  const verifyBtn = document.getElementById("verifyNowBtn");
  const closeBtn = document.getElementById("closeBanner");

  // Show banner if not verified
  if (!userData.id_verified) {
    banner.style.display = 'block';
    
    // Set banner state based on verification status
    if (userData.gov_id_path) {
      if (userData.id_rejection_reason) {
        // ID was rejected
        banner.classList.add('rejected');
        document.querySelector('.banner-text h3').textContent = 'ID Verification Rejected';
        document.querySelector('.banner-text p').textContent = `Reason: ${userData.id_rejection_reason}. Please upload a new ID.`;
        verifyBtn.textContent = 'Upload New ID';
      } else {
        // ID uploaded, pending approval
        banner.classList.add('pending');
        document.querySelector('.banner-text h3').textContent = 'Verification Pending';
        document.querySelector('.banner-text p').textContent = 'Your ID is under review. We\'ll notify you once verified.';
        verifyBtn.textContent = 'View Status';
      }
    } else {
      // No ID uploaded yet
      banner.classList.remove('pending', 'rejected');
      document.querySelector('.banner-text h3').textContent = 'Complete ID Verification';
      document.querySelector('.banner-text p').textContent = 'Verify your identity to unlock all platform features';
      verifyBtn.textContent = 'Verify Now';
    }

    // Handle verify button click
    verifyBtn.onclick = () => {
      window.location.href = 'settings.html';
    };

    // Handle close button click
    closeBtn.onclick = () => {
      banner.style.display = 'none';
      // Optional: Store dismissal in localStorage to not show again for X time
      localStorage.setItem('bannerDismissed', Date.now().toString());
    };
  } else {
    // User is verified - hide banner
    banner.style.display = 'none';
  }
}

// Optional: Check if user recently dismissed the banner
function shouldShowBanner() {
  const dismissed = localStorage.getItem('bannerDismissed');
  if (!dismissed) return true;
  
  const dismissedTime = parseInt(dismissed);
  const now = Date.now();
  const hoursSinceDismissal = (now - dismissedTime) / (1000 * 60 * 60);
  
  // Show banner again after 24 hours
  return hoursSinceDismissal > 24;
}

// Initialize banner when page loads
document.addEventListener("DOMContentLoaded", async () => {
  if (shouldShowBanner()) {
    await loadVerificationBanner();
  }
});