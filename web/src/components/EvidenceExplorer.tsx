import { useId } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  evidenceFamilies, groupStudies, predictiveNote, readEvidenceGroup, recordedStatusLabel, toggleEvidenceGroup,
  type EvidenceGroupId,
} from "../lib/evidenceGroups";
import type { Study } from "../lib/studies";
import "./EvidenceExplorer.css";

const count = (value: number, singular: string, plural: string) => `${value} ${value === 1 ? singular : plural}`;

function StudyRow({ study, search }: { study: Study; search: string }) {
  return <li className="evidence-study">
    <p className="evidence-meta">{study.ticker} / {study.id}</p>
    <h4><Link to={{ pathname: `/experiments/${encodeURIComponent(study.id)}`, search }}>{study.title}</Link></h4>
    <p className="evidence-status">{recordedStatusLabel(study.status)}</p>
    <p><strong>Next action:</strong> {study.nextAction.trim() || "None recorded."}</p>
    {study.findings.length === 0 ? <p className="evidence-note">No findings recorded.</p>
      : <details>
        <summary>{count(study.findings.length, "recorded finding", "recorded findings")}<span className="evidence-sr"> for {study.title}</span></summary>
        <ul className="evidence-findings">{study.findings.map(finding => <li key={finding.id}>
          <span>{finding.status.replace(/_/g, " ").trim() || "no status recorded"}</span>{finding.summary}
        </li>)}</ul>
      </details>}
    <p className="evidence-note">{predictiveNote(study)}</p>
  </li>;
}

export default function EvidenceExplorer({ studies }: { studies: Study[] }) {
  const id = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const groups = groupStudies(studies);
  const selected = groups.find(group => group.id === readEvidenceGroup(searchParams));
  const toggle = (group: EvidenceGroupId) =>
    setSearchParams(params => toggleEvidenceGroup(params, group), { replace: true });

  return <section className="evidence-explorer" aria-labelledby={`${id}-title`}>
    <div className="evidence-head">
      <h2 id={`${id}-title`}>Where the evidence stands</h2>
      <span>{count(studies.length, "published study", "published studies")}</span>
    </div>
    <p className="evidence-intro">Grouped by recorded status: what was found, or what is in the way. Counts show research progress, not trading performance.</p>
    {groups.length === 0 ? <p className="evidence-hint">No studies in this publication.</p> : <>
      {/* Pointer shortcut only: the filter buttons below offer the same action to every input method. */}
      <div className="evidence-bar" role="img" aria-label={`Studies by group: ${groups.map(group => `${group.label} ${group.studies.length}`).join(", ")}`}>
        {groups.map(group => <span key={group.id} data-group={group.id} data-dim={selected !== undefined && selected !== group}
          style={{ flexGrow: group.studies.length }} title={`${group.label}: ${group.studies.length}`} onClick={() => toggle(group.id)}>
          {group.studies.length / studies.length >= 0.06 && group.studies.length}
        </span>)}
      </div>
      <div className="evidence-families">
        {evidenceFamilies.map(family => {
          const members = groups.filter(group => group.family === family.id);
          return members.length > 0 && <div key={family.id} role="group" aria-labelledby={`${id}-${family.id}`}>
            <h3 id={`${id}-${family.id}`}>{family.label}</h3>
            {members.map(group => <button key={group.id} type="button" aria-pressed={group === selected} onClick={() => toggle(group.id)}>
              <i data-group={group.id} aria-hidden="true" /><span>{group.label}</span> <b>{group.studies.length}</b>
            </button>)}
          </div>;
        })}
      </div>
      <p className="evidence-hint" aria-live="polite">{selected
        ? `Showing ${count(selected.studies.length, "study", "studies")}: ${selected.label}.`
        : "Choose a group to see its studies, findings and next actions."}</p>
      {selected && <div className="evidence-drilldown" role="region" aria-labelledby={`${id}-group`}>
        <div className="evidence-head">
          <h3 id={`${id}-group`}>{selected.label}</h3>
        </div>
        <p className="evidence-intro">{selected.description}</p>
        <ul className="evidence-list">{selected.studies.map(study => <StudyRow key={study.id} study={study} search={searchParams.toString()} />)}</ul>
      </div>}
    </>}
  </section>;
}
