import type { CareerFormField, CareerFormRole } from "../services/platformService";

export const GHARCARE_20_ROLES: CareerFormRole[] = [
  { id: "role_1", title: "Technical Lead / CTO", department: "Technology & Development", vacancies: 1, isActive: true },
  { id: "role_2", title: "Android App Developer", department: "Technology & Development", vacancies: 1, isActive: true },
  { id: "role_3", title: "Backend Developer", department: "Technology & Development", vacancies: 1, isActive: true },
  { id: "role_4", title: "Frontend Web Developer", department: "Technology & Development", vacancies: 1, isActive: true },
  { id: "role_5", title: "Full-Stack Developer", department: "Technology & Development", vacancies: 1, isActive: true },
  { id: "role_6", title: "UI/UX Designer", department: "Technology & Development", vacancies: 1, isActive: true },
  { id: "role_7", title: "QA / Software Tester", department: "Technology & Development", vacancies: 1, isActive: true },

  { id: "role_8", title: "Customer Support Team Leader", department: "Customer Support", vacancies: 1, isActive: true },
  { id: "role_9", title: "Inbound Calling Executive", department: "Customer Support", vacancies: 1, isActive: true },
  { id: "role_10", title: "Outbound Calling Executive", department: "Customer Support", vacancies: 1, isActive: true },
  { id: "role_11", title: "Email & Chat Support Executive", department: "Customer Support", vacancies: 1, isActive: true },
  { id: "role_12", title: "Complaint & Booking Coordinator", department: "Customer Support", vacancies: 1, isActive: true },

  { id: "role_13", title: "Digital Marketing Manager", department: "Marketing & Growth", vacancies: 1, isActive: true },
  { id: "role_14", title: "Social Media Manager", department: "Marketing & Growth", vacancies: 1, isActive: true },
  { id: "role_15", title: "Graphic Designer & Video Editor", department: "Marketing & Growth", vacancies: 1, isActive: true },
  { id: "role_16", title: "Performance Marketing Specialist (Meta & Google Ads)", department: "Marketing & Growth", vacancies: 1, isActive: true },

  { id: "role_17", title: "Operations Manager", department: "Operations & Sales", vacancies: 1, isActive: true },
  { id: "role_18", title: "Vendor / Technician Onboarding Executive", department: "Operations & Sales", vacancies: 1, isActive: true },
  { id: "role_19", title: "Verification & Training Executive", department: "Operations & Sales", vacancies: 1, isActive: true },
  { id: "role_20", title: "Business Development Executive", department: "Operations & Sales", vacancies: 1, isActive: true },
];

export const QUICK_QUESTION_PRESETS: Array<{
  key: string;
  label: string;
  field: Omit<CareerFormField, "id">;
}> = [
  {
    key: "q_experience",
    label: "Years of Experience",
    field: {
      label: "Total Relevant Experience",
      type: "select",
      required: true,
      options: ["Fresher / 0-1 Year", "1-2 Years", "2-4 Years", "4+ Years"],
    },
  },
  {
    key: "q_city",
    label: "Current City",
    field: {
      label: "Current City & State",
      type: "text",
      required: true,
      placeholder: "e.g. Patna, Bihar",
    },
  },
  {
    key: "q_linkedin",
    label: "LinkedIn / Portfolio",
    field: {
      label: "LinkedIn / Portfolio / GitHub URL",
      type: "url",
      required: false,
      placeholder: "https://...",
    },
  },
  {
    key: "q_joining",
    label: "Joining Availability",
    field: {
      label: "How soon can you join?",
      type: "radio",
      required: true,
      options: ["Immediately", "Within 15 Days", "Within 30 Days", "Notice Period > 30 Days"],
    },
  },
  {
    key: "q_salary",
    label: "Expected Salary",
    field: {
      label: "Expected Monthly Salary / CTC (INR)",
      type: "text",
      required: false,
      placeholder: "e.g. ₹25,000 / month",
    },
  },
  {
    key: "q_work_mode",
    label: "Work Preference",
    field: {
      label: "Preferred Work Mode",
      type: "checkboxes",
      required: false,
      options: ["On-site", "Hybrid", "Remote"],
    },
  },
  {
    key: "q_why_hire",
    label: "Why Hire You",
    field: {
      label: "Why should we hire you for this role?",
      type: "textarea",
      required: true,
      placeholder: "Share your relevant experience and key achievements…",
    },
  },
];
