/** CRM stages: plain constants, safe to import in the browser. */
export const CRM_STAGES = ["new", "researching", "contacted", "in_talks", "proposal", "won", "lost", "not_fit"] as const;
export type CrmStage = (typeof CRM_STAGES)[number];
export const CRM_LABELS: Record<CrmStage, string> = {
  new: "New", researching: "Researching", contacted: "Contacted", in_talks: "In talks",
  proposal: "Proposal", won: "Won", lost: "Lost", not_fit: "Not a fit",
};
/** Stages where you're actively working a lead. */
export const WORKING_STAGES: readonly CrmStage[] = ["researching", "contacted", "in_talks", "proposal"];
