import { supabase } from "../../supabase/config.js";

document.addEventListener("DOMContentLoaded", loadHires);

async function loadHires() {
  const { data: { user } } = await supabase.auth.getUser();
  const container = document.getElementById("hiresList");
  
  if (!user) {
    container.innerHTML = "<p class='error'>You must log in first.</p>";
    return;
  }

  // Show loading state
  container.innerHTML = "<div class='loading'>Loading your active hires...</div>";

  // Get all final submissions with status and dates
  const { data: finalSubmissions, error: submissionsError } = await supabase
    .from("final_submissions")
    .select("hire_id, status, rejection_reason, approved_at, created_at")
    .eq("freelancer_id", user.id);

  if (submissionsError) {
    console.error("Error loading final submissions:", submissionsError);
  }

  // ✅ NEW: Filter out approved submissions older than 3 days
  const currentTime = new Date();
  const threeDaysAgo = new Date(currentTime.getTime() - (3 * 24 * 60 * 60 * 1000));
  
  const visibleSubmissions = finalSubmissions?.filter(submission => {
    if (submission.status === "approved" && submission.approved_at) {
      const approvedDate = new Date(submission.approved_at);
      return approvedDate > threeDaysAgo; // Only show if approved within last 3 days
    }
    return true; // Show all other statuses
  }) || [];

  // Create maps for easier lookup
  const submissionStatusMap = {};
  const submissionRejectionMap = {};
  const submissionDateMap = {};
  
  visibleSubmissions.forEach(submission => {
    submissionStatusMap[submission.hire_id] = submission.status;
    if (submission.rejection_reason) {
      submissionRejectionMap[submission.hire_id] = submission.rejection_reason;
    }
    if (submission.approved_at) {
      submissionDateMap[submission.hire_id] = submission.approved_at;
    }
  });

  // Get all hires
  const { data: hires, error } = await supabase
    .from("hires")
    .select(`
      id,
      created_at,
      job_id,
      jobs(title, description, payment_type),
      users!hires_client_id_fkey(full_name)
    `)
    .eq("freelancer_id", user.id);

  if (error) {
    console.error(error);
    container.innerHTML = "<p class='error'>Error loading hires. Please try again.</p>";
    return;
  }

  if (!hires || hires.length === 0) {
    container.innerHTML = `
      <div class="empty-hires">
        <h3>No Active Hires</h3>
        <p>You don't have any active hires at the moment.</p>
        <p>Complete your profile and apply to jobs to get hired!</p>
      </div>
    `;
    return;
  }

  // Filter for single payment jobs only
  const singlePaymentHires = hires.filter(hire => 
    hire.jobs && hire.jobs.payment_type === 'single'
  );

  if (singlePaymentHires.length === 0) {
    container.innerHTML = `
      <div class="empty-hires">
        <h3>No Active Single Payment Jobs</h3>
        <p>You don't have any active single payment hires at the moment.</p>
        <p>Check your milestones page for milestone-based projects.</p>
      </div>
    `;
    return;
  }

  // Update pending count with filtered hires
  document.getElementById('pendingCount').textContent = singlePaymentHires.length;

  // Render hires
  container.innerHTML = '<div class="hires-grid"></div>';
  const hiresGrid = container.querySelector('.hires-grid');

  singlePaymentHires.forEach((hire, index) => {
    const submissionStatus = submissionStatusMap[hire.id];
    const rejectionReason = submissionRejectionMap[hire.id];
    const approvedDate = submissionDateMap[hire.id];
    
    const hireCard = document.createElement("div");
    hireCard.className = "hire-card";
    hireCard.style.animationDelay = `${index * 0.1}s`;
    
    let statusHTML = '';
    let actionsHTML = '';
    let descriptionHTML = '';

    if (submissionStatus === "approved") {
      // ✅ APPROVED: Show completion message, hide upload button
      statusHTML = `
        <div class="submission-status approved">
          <span class="status-badge approved">✅ Approved & Paid</span>
          <p class="completion-message">🎉 Project completed successfully!</p>
          <small>Approved on: ${new Date(approvedDate).toLocaleDateString()}</small>
        </div>
      `;
      
      descriptionHTML = `
        <div class="hire-description">
          <p><strong>Job Completed:</strong> ${hire.jobs.description}</p>
          <p class="success-note">This project will be automatically archived in 3 days.</p>
        </div>
      `;
      
      actionsHTML = `
        <div class="hire-actions">
          <button class="btn-completed" disabled>
            ✅ Project Completed
          </button>
        </div>
      `;
      
    } else if (submissionStatus === "rejected") {
      // ❌ REJECTED: Show rejection reason, allow re-upload
      statusHTML = `
        <div class="submission-status rejected">
          <span class="status-badge rejected">❌ Revision Requested</span>
          <div class="rejection-reason">
            <strong>Client Feedback:</strong>
            <p>${rejectionReason || 'No specific feedback provided.'}</p>
          </div>
        </div>
      `;
      
      descriptionHTML = `
        <div class="hire-description">
          ${hire.jobs.description}
        </div>
      `;
      
      actionsHTML = `
        <div class="hire-actions">
          <button class="btn-submit-final" data-id="${hire.id}">
            📤 Resubmit Final Project
          </button>
        </div>
        
        <div class="final-form" id="form-${hire.id}">
          <p>Please address the client's feedback and upload your revised project.</p>
          
          <div class="file-upload-wrapper">
            <div class="file-input-wrapper">
              <input type="file" id="file-${hire.id}" accept=".zip" />
            </div>
            <button class="btn-upload-final" data-id="${hire.id}">
              🚀 Upload Revised Project
            </button>
          </div>
        </div>
      `;
      
    } else if (submissionStatus === "submitted") {
      // 📤 SUBMITTED: Show waiting for approval, hide upload button
      statusHTML = `
        <div class="submission-status submitted">
          <span class="status-badge submitted">📤 Submitted for Review</span>
          <p class="waiting-message">⏳ Waiting for client approval...</p>
        </div>
      `;
      
      descriptionHTML = `
        <div class="hire-description">
          ${hire.jobs.description}
        </div>
      `;
      
      actionsHTML = `
        <div class="hire-actions">
          <button class="btn-submitted" disabled>
            📤 Awaiting Client Review
          </button>
        </div>
      `;
      
    } else {
      // 📝 NO SUBMISSION: Show normal upload form
      statusHTML = `
        <div class="submission-status pending">
          <span class="status-badge pending">📝 Ready for Submission</span>
        </div>
      `;
      
      descriptionHTML = `
        <div class="hire-description">
          ${hire.jobs.description}
        </div>
      `;
      
      actionsHTML = `
        <div class="hire-actions">
          <button class="btn-submit-final" data-id="${hire.id}">
            📤 Submit Final Project
          </button>
        </div>
        
        <div class="final-form" id="form-${hire.id}">
          <p>Upload your completed project in ZIP format for client review.</p>
          
          <div class="file-upload-wrapper">
            <div class="file-input-wrapper">
              <input type="file" id="file-${hire.id}" accept=".zip" />
            </div>
            <button class="btn-upload-final" data-id="${hire.id}">
              🚀 Upload Final Project
            </button>
          </div>
        </div>
      `;
    }
    
    hireCard.innerHTML = `
      <div class="hire-header">
        <h3 class="hire-title">${hire.jobs.title}</h3>
        <span class="payment-badge single-badge">💳 Single Payment</span>
      </div>
      
      <div class="hire-client">
        <strong>Client:</strong> ${hire.users.full_name}
      </div>
      
      ${statusHTML}
      ${descriptionHTML}
      ${actionsHTML}
      
      <div class="hire-meta">
        <span class="hire-date">Hired: ${new Date(hire.created_at).toLocaleDateString()}</span>
        <span class="hire-id">#${hire.id}</span>
      </div>
    `;

    hiresGrid.appendChild(hireCard);
  });

  // Show form toggle (only for pending and rejected statuses)
  document.querySelectorAll(".btn-submit-final").forEach(btn => {
    btn.addEventListener("click", (e) => {
      const hireId = e.target.dataset.id;
      const form = document.getElementById(`form-${hireId}`);
      form.classList.toggle("active");
      
      // Update button text
      if (form.classList.contains("active")) {
        e.target.innerHTML = "📋 Hide Submission Form";
      } else {
        const submissionStatus = submissionStatusMap[hireId];
        if (submissionStatus === "rejected") {
          e.target.innerHTML = "📤 Resubmit Final Project";
        } else {
          e.target.innerHTML = "📤 Submit Final Project";
        }
      }
    });
  });

  // Handle uploads
  document.querySelectorAll(".btn-upload-final").forEach(btn => {
    btn.addEventListener("click", async (e) => {
      const hireId = e.target.dataset.id;
      const fileInput = document.getElementById(`file-${hireId}`);
      const file = fileInput.files[0];
      
      if (!file) {
        alert("Please select a ZIP file before uploading.");
        return;
      }
      
      if (!file.name.toLowerCase().endsWith('.zip')) {
        alert("Please upload a ZIP file only.");
        return;
      }
      
      await submitFinal(hireId, file);
    });
  });
}

async function submitFinal(hireId, file) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    alert("Please login to submit final project.");
    return;
  }

  // Show loading state on button
  const button = document.querySelector(`.btn-upload-final[data-id="${hireId}"]`);
  const originalText = button.innerHTML;
  button.innerHTML = '📤 Uploading...';
  button.disabled = true;

  const path = `finals/${hireId}/${Date.now()}-${file.name}`;
  console.log("Uploading to path:", path, "in bucket: submissions");

  // Upload file to Supabase storage
  const { error: upErr } = await supabase.storage
    .from("submissions")
    .upload(path, file);

  if (upErr) {
    console.error("Upload failed:", upErr);
    alert("Upload failed: " + upErr.message);
    button.innerHTML = originalText;
    button.disabled = false;
    return;
  }

  // Get public URL
  const { data: urlData } = supabase.storage.from("submissions").getPublicUrl(path);
  const fileUrl = urlData.publicUrl;

  // Fetch client_id from hire
  const { data: hire } = await supabase
    .from("hires")
    .select("client_id")
    .eq("id", hireId)
    .single();

  // Check if submission already exists (for resubmission)
  const { data: existingSubmission } = await supabase
    .from("final_submissions")
    .select("id")
    .eq("hire_id", hireId)
    .eq("freelancer_id", user.id)
    .single();

  let error;
  if (existingSubmission) {
    // Update existing submission (resubmission after rejection)
    ({ error } = await supabase
      .from("final_submissions")
      .update({
        file_url: fileUrl,
        status: "submitted",
        rejection_reason: null, // Clear rejection reason
        created_at: new Date().toISOString()
      })
      .eq("id", existingSubmission.id));
  } else {
    // Insert new submission
    ({ error } = await supabase.from("final_submissions").insert({
      hire_id: hireId,
      freelancer_id: user.id,
      client_id: hire.client_id,
      file_url: fileUrl,
      status: "submitted"
    }));
  }

  if (error) {
    console.error(error);
    alert("Failed to submit final project");
    button.innerHTML = originalText;
    button.disabled = false;
    return;
  }

  // Show success and reload
  button.innerHTML = '✅ Submitted!';
  setTimeout(() => {
    window.location.reload();
  }, 1500);
}

// Theme Toggle Functionality (keep your existing)
function initThemeToggle() {
  const themeToggle = document.getElementById('themeToggle');
  const themeIcon = themeToggle.querySelector('.theme-icon');
  const themeLabel = themeToggle.querySelector('.theme-label');
  
  const savedTheme = localStorage.getItem('theme');
  const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
  
  if (savedTheme === 'light' || (!savedTheme && prefersLight)) {
    document.documentElement.setAttribute('data-theme', 'light');
    themeIcon.textContent = '🌙';
    themeLabel.textContent = 'Dark Mode';
  } else {
    document.documentElement.setAttribute('data-theme', 'dark');
    themeIcon.textContent = '☀️';
    themeLabel.textContent = 'Light Mode';
  }
  
  themeToggle.addEventListener('click', () => {
    const currentTheme = document.documentElement.getAttribute('data-theme');
    
    if (currentTheme === 'light') {
      document.documentElement.setAttribute('data-theme', 'dark');
      themeIcon.textContent = '☀️';
      themeLabel.textContent = 'Light Mode';
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.setAttribute('data-theme', 'light');
      themeIcon.textContent = '🌙';
      themeLabel.textContent = 'Dark Mode';
      localStorage.setItem('theme', 'light');
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initThemeToggle();
});