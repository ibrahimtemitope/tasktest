import { supabase } from "../../supabase/config.js";

const urlParams = new URLSearchParams(window.location.search);
const freelancerId = urlParams.get("id");

const nameEl = document.getElementById("freelancerName");
const langEl = document.getElementById("freelancerLanguage");
const toneEl = document.getElementById("freelancerTone");
const skillsList = document.getElementById("freelancerSkills");
const profilePic = document.getElementById("profilePicture");
const contractsDiv = document.getElementById("completedContracts");

if (!freelancerId) {
  document.body.innerHTML = "<p class='error'>No freelancer specified.</p>";
  throw new Error("No freelancer ID provided in URL");
}

async function loadFreelancerProfile() {
const { data, error } = await supabase
  .from("users")
.select(`
  id,
  full_name,
  tone,
  language,
  profile_picture,
  tasknory_choice,
  tasknory_partner,
  achievements,
  main_badges(name),
  freelancer_skills(
    skill_id,
    verified,
    skills_master(skill_name)
  )
`)


  .eq("id", freelancerId)
  .single();


  if (error) {
    console.error("Error loading freelancer:", error);
    document.body.innerHTML = "<p class='error'>Failed to load freelancer profile.</p>";
    return;
  }

  nameEl.textContent = data.full_name;
  // Ladder badge
if (data.main_badges) {
  const badgeEl = document.createElement("span");
  badgeEl.className = "ladder-badge";
  badgeEl.textContent = data.main_badges.name;
  nameEl.appendChild(document.createTextNode(" ")); // spacing
  nameEl.appendChild(badgeEl);
}

// Manual badges
const badgeContainer = document.getElementById("badgeContainer");
badgeContainer.innerHTML = ""; 

if (data.tasknory_choice) {
  badgeContainer.innerHTML += `<span class="badge choice">Tasknory Choice</span>`;
}
if (data.tasknory_partner) {
  badgeContainer.innerHTML += `<span class="badge partner">Tasknory Partner</span>`;
}

// Achievement badges
// Render achievements
if (Array.isArray(data.achievements) && data.achievements.length > 0) {
  const achievementsHtml = data.achievements
    .map(a => `<span class="badge">${a}</span>`)
    .join(" ");
  document.getElementById("freelancerAchievements").innerHTML = achievementsHtml;
} else {
  document.getElementById("freelancerAchievements").innerHTML = "<i>No achievements yet</i>";
}


  langEl.textContent = data.language || "-";
  toneEl.textContent = data.tone || "-";

  if (data.profile_picture) {
    const { data: urlData, error: urlErr } = await supabase.storage
      .from("profile_pictures")
      .createSignedUrl(data.profile_picture, 60);

    if (!urlErr) {
      profilePic.src = urlData.signedUrl;
    }
  }

  if (data.freelancer_skills?.length > 0) {
    skillsList.innerHTML = "";
    data.freelancer_skills.forEach((fs) => {
      const li = document.createElement("li");
      li.innerHTML = `${fs.skills_master.skill_name} ${
        fs.verified ? "<span class='badge verified'>Verified</span>" : ""
      }`;
      skillsList.appendChild(li);
    });
  } else {
    skillsList.innerHTML = "<li>No skills available</li>";
  }

}

// call with freelancerId (string)
async function loadCompletedProjects(freelancerId) {
  const projectsDiv = document.getElementById("projectsList");
  if (!projectsDiv) {
    console.error("Missing #projectsList container in HTML");
    return;
  }
  projectsDiv.innerHTML = "<p>Loading projects...</p>";

  if (!freelancerId) {
    projectsDiv.innerHTML = "<p>No freelancer specified.</p>";
    return;
  }

  try {
    // ✅ Get ALL hires (both single payment AND milestone)
    const { data: hires, error } = await supabase
      .from("hires")
      .select(`
        id,
        created_at,
        job_id,
        jobs(
          title,
          description,
          payment_type,
          budget
        ),
        users!hires_client_id_fkey(full_name)
      `)
      .eq("freelancer_id", freelancerId);

    if (error) throw error;

    if (!hires || hires.length === 0) {
      projectsDiv.innerHTML = `
        <div class="empty-state">
          <h3>No Projects Yet</h3>
          <p>Your projects will appear here.</p>
        </div>
      `;
      return;
    }

    // ✅ Get milestones to show progress for milestone projects
    const jobIds = hires.map(h => h.job_id).filter(Boolean);
    const { data: milestones, error: milestonesError } = await supabase
      .from("milestones")
      .select("job_id, title, amount, status")
      .in("job_id", jobIds);

    if (milestonesError) console.warn("Could not load milestones:", milestonesError);

    // ✅ Group milestones by job_id
    const milestonesByJob = {};
    milestones?.forEach(milestone => {
      if (!milestonesByJob[milestone.job_id]) {
        milestonesByJob[milestone.job_id] = [];
      }
      milestonesByJob[milestone.job_id].push(milestone);
    });

    // ✅ Show ALL projects (don't filter for completed only)
    const allProjects = hires;

    // Render all projects
    projectsDiv.innerHTML = "<h3>Completed Projects</h3>";
    
    allProjects.forEach((hire) => {
      const isMilestone = hire.jobs.payment_type === 'milestone';
      const paymentType = isMilestone ? '🎯 Milestone-based' : '💰 Single Payment';
      
      let progressInfo = '';
      
      if (isMilestone) {
        const jobMilestones = milestonesByJob[hire.job_id] || [];
        const approvedCount = jobMilestones.filter(m => m.status === 'approved').length;
        const totalCount = jobMilestones.length;
        
        progressInfo = `
          <div class="milestone-progress">
            <strong>Progress:</strong> ${approvedCount}/${totalCount} milestones completed
            ${jobMilestones.length > 0 ? `
              <div class="milestones-list">
                ${jobMilestones.map(milestone => `
                  <div class="milestone-item ${milestone.status}">
                    ${milestone.title} - $${milestone.amount} 
                    <span class="status-badge">${milestone.status}</span>
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>
        `;
      } else {
        progressInfo = `<p><strong>Type:</strong> Single payment upon completion</p>`;
      }

      projectsDiv.innerHTML += `
        <div class="project-card">
          <div class="project-header">
            <h4>${hire.jobs.title || 'Untitled Project'}</h4>
            <span class="payment-badge">${paymentType}</span>
          </div>
          <p>${hire.jobs.description || 'No description available'}</p>
          <p><strong>Budget:</strong> $${hire.jobs.budget || 'N/A'}</p>
          <p><strong>Client:</strong> ${hire.users.full_name}</p>
          ${progressInfo}
          <small>Started: ${new Date(hire.created_at).toLocaleDateString()}</small>
        </div>
      `;
    });

  } catch (err) {
    console.error("Error loading projects:", err);
    projectsDiv.innerHTML = "<p class='error'>Failed to load projects.</p>";
  }
}


await loadFreelancerProfile();
loadCompletedProjects(freelancerId);

