import { selectStudies, studyStatus, type Study } from "./studies.ts";

export type EvidenceFamily = "result" | "blocker" | "open";
export type EvidenceGroupId =
  | "negative" | "mixed" | "descriptive"
  | "timing" | "labels" | "feasibility" | "unverified"
  | "pending" | "active" | "unknown";

type GroupDefinition = {
  id: EvidenceGroupId; family: EvidenceFamily; label: string; description: string;
  statuses: readonly string[];
};
export type EvidenceGroup<T extends Study = Study> = GroupDefinition & { studies: T[] };

export const evidenceFamilies: readonly { id: EvidenceFamily; label: string }[] = [
  { id: "result", label: "What was found" },
  { id: "blocker", label: "What is in the way" },
  { id: "open", label: "Still open" },
];

// Array order is display order. Only the recorded status decides membership:
// titles, findings and predictiveResultsAvailable are never used to guess.
const definitions: readonly GroupDefinition[] = [
  { id: "negative", family: "result", label: "Negative finding", statuses: ["negative_result"],
    description: "The tested idea did not hold up under the study's own rule." },
  { id: "mixed", family: "result", label: "Mixed or limited", statuses: ["mixed_exploratory_result", "limited_weather_result"],
    description: "Inconsistent, exploratory or narrow results. Not confirmation of an effect." },
  { id: "descriptive", family: "result", label: "Descriptive only", statuses: ["descriptive_result", "resolved_single_case"],
    description: "Describes what happened, including single resolved cases. Forecast skill is not established." },
  { id: "timing", family: "blocker", label: "Publication timing", statuses: ["timing_blocked"],
    description: "Cannot yet show what was public, or in which version, at decision time." },
  { id: "labels", family: "blocker", label: "Missing labels", statuses: ["blocked_missing_labels", "blocked_duration_labels", "blocked_entity_and_revenue_labels"],
    description: "The outcome, duration, company or revenue labels the test needs are missing." },
  { id: "feasibility", family: "blocker", label: "Feasibility", statuses: ["feasibility_blocked"],
    description: "The planned test cannot proceed as designed. See each next step for what is needed." },
  { id: "unverified", family: "blocker", label: "Needs verification", statuses: ["source_audit", "unconfirmed_lead"],
    description: "Sources or leads still need checking. No prediction has been established." },
  { id: "pending", family: "open", label: "Outcome pending", statuses: ["pending_outcome"],
    description: "A forecast is stored and its outcome is unresolved." },
  { id: "active", family: "open", label: "Ready or in progress", statuses: ["ready", "in_progress"],
    description: "Work is ready for its next step or under way. No conclusion is recorded by this status." },
  { id: "unknown", family: "open", label: "Unrecognized status", statuses: [],
    description: "This view does not recognize the recorded status, so it draws no conclusion from it." },
];

const groupByStatus = new Map<string, EvidenceGroupId>(
  definitions.flatMap(group => group.statuses.map(status => [status, group.id] as const)),
);

export function evidenceGroupId(status: string): EvidenceGroupId {
  return groupByStatus.get(status) ?? "unknown";
}

/** Non-empty groups in display order. Every study appears in exactly one group. */
export function groupStudies<T extends Study>(studies: readonly T[]): EvidenceGroup<T>[] {
  const sorted = selectStudies([...studies], "", "all", "registered");
  return definitions
    .map(group => ({ ...group, studies: sorted.filter(study => evidenceGroupId(study.status) === group.id) }))
    .filter(group => group.studies.length > 0);
}

export function recordedStatusLabel(status: string): string {
  if (!status.trim()) return "No status recorded";
  return evidenceGroupId(status) === "unknown" ? `Unrecognized: ${studyStatus(status)}` : studyStatus(status);
}

/** Availability only. A recorded result may be negative and never implies profit. */
export function predictiveNote(study: Pick<Study, "predictiveResultsAvailable">): string {
  return study.predictiveResultsAvailable
    ? "Predictive results recorded, which may be negative. Not evidence of profit."
    : "Predictive value not established.";
}

export function readEvidenceGroup(params: URLSearchParams): string | null {
  return params.get("evidence");
}

/** Toggles one group and keeps unrelated URL fields, such as the catalog filters. */
export function toggleEvidenceGroup(params: URLSearchParams, id: EvidenceGroupId): URLSearchParams {
  const next = new URLSearchParams(params);
  if (next.get("evidence") === id) next.delete("evidence");
  else next.set("evidence", id);
  return next;
}
