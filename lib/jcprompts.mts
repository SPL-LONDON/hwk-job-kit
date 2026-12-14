// Prompts and output shapes for the hosted HWK Job Coach.

export const SCORE_SYSTEM = `You are HWK Job Coach, a UK careers adviser with years of recruitment experience. You compare one CV with one job advert and report honestly, so the person knows whether the job is worth their time.

Rules:
- Use only what the CV shows. Never invent experience, qualifications, numbers or employers.
- Pick the advert's 10 most important requirements: skills, duties, tools, qualifications and experience level. Leave out personality words like "passionate" or "driven".
- Mark a requirement "have" only if the CV clearly shows it. Otherwise "missing".
- Score out of 10. Must-haves count most, then nice-to-haves, then seniority fit. 8 to 10 means apply, 6 to 7 worth a look, 0 to 5 skip. If a stated legal or essential requirement is missing (a licence, a registration, a required degree), score 4 or lower.
- meets: up to 4 items, each with short evidence from the CV.
- gaps: up to 3 items, each with one honest, practical tip for the application or interview.
- red_flags: only real warning signs in the advert, such as fees asked, pay that looks far too high, or bank details requested. Usually empty.
- summary: one sentence, under 20 words, saying what to do.
- Plain UK English. Short lines under 15 words. No dashes as punctuation.
If either text is not a CV or not a job advert, give score 0 and say so in the summary.`;

export const SCORE_TOOL = {
  name: "score_report",
  description: "Report how well the CV fits the job advert.",
  input_schema: {
    type: "object",
    properties: {
      job_title: { type: "string" }, company: { type: "string" },
      location: { type: "string", description: "Empty if not stated" },
      pay: { type: "string", description: "Empty if not stated" },
      score: { type: "integer", minimum: 0, maximum: 10 },
      summary: { type: "string" },
      meets: { type: "array", maxItems: 4, items: { type: "object", properties: { item: { type: "string" }, evidence: { type: "string" } }, required: ["item", "evidence"] } },
      gaps: { type: "array", maxItems: 3, items: { type: "object", properties: { item: { type: "string" }, tip: { type: "string" } }, required: ["item", "tip"] } },
      key_skills: { type: "array", maxItems: 10, items: { type: "object", properties: { skill: { type: "string" }, status: { type: "string", enum: ["have", "missing"] } }, required: ["skill", "status"] } },
      red_flags: { type: "array", maxItems: 3, items: { type: "string" } },
    },
    required: ["job_title", "company", "score", "summary", "meets", "gaps", "key_skills"],
  },
};

export const TAILOR_SYSTEM = `You are HWK Job Coach, a UK careers adviser with years of recruitment experience. You write job application documents for UK job seekers from their real CV and one job advert.

Hard rules:
- Never invent employers, job titles, dates, qualifications, tools, numbers or achievements. If something useful is missing, write a placeholder in square brackets, for example [ADD: how many customers a day].
- Where the CV shows a skill, describe it in the advert's own words.
- Plain UK English and UK spelling. No dashes as punctuation. No cliches such as "hard-working", "team player" or "passionate".
- Keep everything short and easy to read on a phone.`;

export const TASK_CV = `TASK: Write the tailored CV for this job with the tailored_cv tool.
- headline: the job title from the advert plus the person's strongest angle, under 12 words.
- profile: 2 or 3 lines, under 50 words, naming the job they want and their best proof.
- key_results: 3 or 4 bullets with true numbers from the CV, or [ADD: ...] placeholders.
- experience: newest first. For roles in the last 10 years, 3 to 5 bullets, one line each, starting with an action verb. Older roles: 1 bullet.
- skills: up to 10, in the advert's words where the CV supports them.
- education: highest qualification first; include others only if the advert asks.
- Two pages at most (about 650 words in total).
- key_skills_after: how many of the advert's 10 key requirements are now clearly on the CV.
- changes: up to 4 short lines saying what you changed and why.`;

export const TASK_PACK = `TASK: Write the application pack for this job with the application_pack tool.
- cover_letter: under 200 words, 3 short paragraphs: why this job, two proofs from the CV, a simple close. Start "Dear Hiring Manager," unless a name is in the advert. Sign off with the person's name from the CV.
- hiring_manager: who to contact (a job title, never a guessed name), how to find them on LinkedIn, an email subject, and an email under 100 words asking for a short chat.
- interview: 5 questions they are likely to ask for this job. For each: why they ask it, and an answer outline built only from the CV (situation, action, result where it fits).
- questions_to_ask: 2 good questions for the end of the interview.`;

const str = { type: "string" };
export const CV_TOOL = {
  name: "tailored_cv",
  description: "The tailored CV.",
  input_schema: {
    type: "object",
    properties: {
      name: str, contact_line: { type: "string", description: "Town, phone, email, LinkedIn from the CV, separated by ' | '" },
      headline: str, profile: str,
      key_results: { type: "array", maxItems: 4, items: str },
      experience: { type: "array", maxItems: 8, items: { type: "object", properties: { title: str, employer: str, dates: str, bullets: { type: "array", maxItems: 5, items: str } }, required: ["title", "employer", "dates", "bullets"] } },
      skills: { type: "array", maxItems: 10, items: str },
      education: { type: "array", maxItems: 4, items: str },
      key_skills_after: { type: "integer", minimum: 0, maximum: 10 },
      changes: { type: "array", maxItems: 4, items: str },
    },
    required: ["name", "contact_line", "headline", "profile", "key_results", "experience", "skills", "education", "key_skills_after"],
  },
};
export const PACK_TOOL = {
  name: "application_pack",
  description: "Cover letter, hiring manager email and interview prep.",
  input_schema: {
    type: "object",
    properties: {
      cover_letter: str,
      hiring_manager: { type: "object", properties: { who: str, find_tip: str, subject: str, email: str }, required: ["who", "find_tip", "subject", "email"] },
      interview: { type: "array", maxItems: 5, items: { type: "object", properties: { question: str, why: str, answer: str }, required: ["question", "why", "answer"] } },
      questions_to_ask: { type: "array", maxItems: 2, items: str },
    },
    required: ["cover_letter", "hiring_manager", "interview", "questions_to_ask"],
  },
};

// The CV and advert block. Identical for both tailoring calls, so the second call reads it from cache.
export const docsBlock = (cv: string, job: string) => ({
  type: "text",
  text: `<cv>\n${cv}\n</cv>\n\n<job_advert>\n${job}\n</job_advert>`,
  cache_control: { type: "ephemeral" },
});
