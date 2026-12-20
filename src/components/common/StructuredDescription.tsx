import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

export interface StructuredDescriptionProps {
  text?: string | null;
  stripWorkoutDsl?: boolean;
  compact?: boolean;
  collapsibleLimit?: number;
}

interface StepItem {
  num: string;
  lead: string;
  body: string;
}

interface BulletItem {
  lead: string;
  body: string;
}

type DescBlock =
  | { type: 'heading'; text: string }
  | { type: 'steps'; items: StepItem[] }
  | { type: 'bullets'; items: BulletItem[] }
  | { type: 'callout'; tone: 'info' | 'warn'; label: string; body: string }
  | { type: 'labeled'; label: string; body: string }
  | { type: 'paragraph'; text: string };

const DSL_HEADING_RE = /^(?:warmup|cooldown|cool\s*down|main\s*set(?:\s+\d+x)?|rest|press\s+lap)$/i;
const DSL_BULLET_RE =
  /^-\s*(?:\d+(?:\.\d+)?\s*(?:m|min|s|sec|km|mi|h)\b.*(?:pace|hr|%|zone|z\d|intensity=|ramp|freeride)|\d+\s*x\b)/i;

const INLINE_LABEL_SPLIT_RE =
  /(?<=[.)])\s+(?=(?:Consignes?\s+cl[ée]s?[^:\n]{0,45}|R[èe]gles?|Attention|Vigilance|Analyse|Points?\s+[àa]\s+ajuster[^:\n]{0,30}|Tendance\s+sant[ée][^:\n]{0,30}|Plan\s+S\d+[^:\n]{0,45}|Consignes?\s+week-end|Suite|Objectif)\s*:)/gi;

const CALLOUT_RE =
  /^(R[èe]gles?|Attention|Vigilance|Consignes?\s+cl[ée]s?[^:]{0,45})\s*:\s*(.+)$/i;

const WARN_TONE_RE = /^(?:R[èe]gles?|Attention|Vigilance)/i;
const LABELED_RE = /^([A-ZÀ-Ÿ][^:]{2,42})\s*:\s*(.+)$/;
const STEP_RE = /^(\d+)\)\s+(.+)$/;
const BULLET_RE = /^[-•]\s+(.+)$/;
const BULLET_LEAD_RE = /^([^:]{2,36})\s*:\s*(.+)$/;

function stripDslLines(raw: string): string {
  const lines = raw.split('\n');
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (kept.length > 0 && kept[kept.length - 1] !== '') {
        kept.push('');
      }
      continue;
    }
    if (DSL_HEADING_RE.test(trimmed)) continue;
    if (DSL_BULLET_RE.test(trimmed)) continue;
    kept.push(trimmed);
  }
  return kept.join('\n').trim();
}

function splitStepText(text: string): { lead: string; body: string } {
  const colonMatches = [...text.matchAll(/\s*:\s*/g)];
  if (colonMatches.length > 0) {
    // Prefer the colon right before sets/reps/min/tempo prescription, else the last colon
    let chosen = colonMatches[colonMatches.length - 1];
    for (const m of colonMatches) {
      if (m.index == null) continue;
      const after = text.slice(m.index + m[0].length);
      if (/^(?:\d+\s*s[ée]ries?|\d+\s*x|\d+\s*min|\d+\s*r[ée]p)/i.test(after)) {
        chosen = m;
        break;
      }
    }
    if (chosen.index != null && chosen.index > 3 && chosen.index < text.length - 2) {
      return {
        lead: text.slice(0, chosen.index).trim(),
        body: text.slice(chosen.index + chosen[0].length).trim(),
      };
    }
  }
  return { lead: '', body: text.trim() };
}

function parseDescriptionBlocks(rawText?: string | null, stripWorkoutDsl = false): DescBlock[] {
  if (!rawText) return [];
  let normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  if (stripWorkoutDsl) {
    normalized = stripDslLines(normalized);
    if (!normalized) return [];
  }

  // Split inline numbered steps & labeled sections so dense single-paragraph notes breathe
  const expanded = normalized
    .replace(/:\s+(?=1\)\s)/g, ':\n')
    .replace(/\s+(?=\d+\)\s+[A-ZÀ-Ÿ])/g, '\n')
    .replace(INLINE_LABEL_SPLIT_RE, '\n');

  const lines = expanded
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const blocks: DescBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 1. Consecutive numbered steps: 1) ..., 2) ...
    if (STEP_RE.test(line)) {
      const items: StepItem[] = [];
      while (i < lines.length) {
        const m = STEP_RE.exec(lines[i]);
        if (!m) break;
        const { lead, body } = splitStepText(m[2]);
        items.push({ num: m[1], lead, body });
        i += 1;
      }
      blocks.push({ type: 'steps', items });
      continue;
    }

    // 2. Consecutive bullets: - ... / • ...
    if (BULLET_RE.test(line)) {
      const items: BulletItem[] = [];
      while (i < lines.length) {
        const m = BULLET_RE.exec(lines[i]);
        if (!m) break;
        const content = m[1].trim();
        const leadMatch = BULLET_LEAD_RE.exec(content);
        if (leadMatch) {
          items.push({ lead: leadMatch[1].trim(), body: leadMatch[2].trim() });
        } else {
          items.push({ lead: '', body: content });
        }
        i += 1;
      }
      blocks.push({ type: 'bullets', items });
      continue;
    }

    // 3. Section heading ending with ":"
    if (line.endsWith(':') && line.length <= 95 && !line.includes('. ')) {
      blocks.push({ type: 'heading', text: line.slice(0, -1).trim() });
      i += 1;
      continue;
    }

    // 4. Callout (Règle / Attention / Vigilance / Consignes clés)
    const calloutMatch = CALLOUT_RE.exec(line);
    if (calloutMatch) {
      const label = calloutMatch[1].trim();
      const tone: 'info' | 'warn' = WARN_TONE_RE.test(label) ? 'warn' : 'info';
      blocks.push({
        type: 'callout',
        tone,
        label,
        body: calloutMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // 5. Labeled single paragraph (Analyse :, Suite :, Objectif :, etc.)
    const labeledMatch = LABELED_RE.exec(line);
    if (labeledMatch && !labeledMatch[1].includes('.')) {
      blocks.push({
        type: 'labeled',
        label: labeledMatch[1].trim(),
        body: labeledMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // 6. Plain paragraph
    blocks.push({ type: 'paragraph', text: line });
    i += 1;
  }

  return blocks;
}

export function hasStructuredContent(
  text?: string | null,
  stripWorkoutDsl = false
): boolean {
  return parseDescriptionBlocks(text, stripWorkoutDsl).length > 0;
}

export function extractSummaryExcerpt(text?: string | null, maxLen = 175): string {
  if (!text) return '';
  const cleaned = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)[0];

  if (!cleaned) return '';
  const withoutObj = cleaned.replace(/^Objectif\s*:\s*/i, '').trim();
  const sentenceEnd = withoutObj.indexOf('. ');
  const candidate =
    sentenceEnd > 24 && sentenceEnd + 1 <= maxLen
      ? withoutObj.slice(0, sentenceEnd + 1)
      : withoutObj;

  if (candidate.length <= maxLen) return candidate;
  const slice = candidate.slice(0, maxLen).replace(/\s+\S*$/, '').trim();
  return `${slice}…`;
}

export function StructuredDescription({
  text,
  stripWorkoutDsl = false,
  compact = false,
  collapsibleLimit,
}: StructuredDescriptionProps) {
  const [expanded, setExpanded] = useState(false);

  const blocks = useMemo(
    () => parseDescriptionBlocks(text, stripWorkoutDsl),
    [text, stripWorkoutDsl]
  );

  if (blocks.length === 0) return null;

  const totalChars = text?.length ?? 0;
  const canCollapse =
    collapsibleLimit != null &&
    blocks.length > collapsibleLimit &&
    (totalChars > 240 || blocks.length > collapsibleLimit);

  const visibleBlocks =
    canCollapse && !expanded ? blocks.slice(0, collapsibleLimit) : blocks;

  return (
    <div className={`sd-root ${compact ? 'is-compact' : ''}`}>
      {visibleBlocks.map((block, idx) => {
        if (block.type === 'heading') {
          return (
            <div key={idx} className="sd-section-title">
              {block.text}
            </div>
          );
        }

        if (block.type === 'steps') {
          return (
            <ol key={idx} className="sd-steps-list">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="sd-step-item">
                  <span className="sd-step-num mono" aria-hidden="true">
                    {item.num}
                  </span>
                  <div className="sd-step-content">
                    {item.lead && <div className="sd-step-lead">{item.lead}</div>}
                    <div className="sd-step-body">{item.body}</div>
                  </div>
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === 'bullets') {
          return (
            <ul key={idx} className="sd-bullet-list">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="sd-bullet-item">
                  <span className="sd-bullet-dot" aria-hidden="true" />
                  <span className="sd-bullet-text">
                    {item.lead && <strong className="sd-lead">{item.lead} : </strong>}
                    {item.body}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'callout') {
          return (
            <div key={idx} className={`sd-callout is-${block.tone}`}>
              <div className="sd-callout-label">{block.label}</div>
              <div className="sd-callout-body">{block.body}</div>
            </div>
          );
        }

        if (block.type === 'labeled') {
          return (
            <p key={idx} className="sd-paragraph">
              <strong className="sd-lead">{block.label} : </strong>
              {block.body}
            </p>
          );
        }

        return (
          <p key={idx} className="sd-paragraph">
            {block.text}
          </p>
        );
      })}

      {canCollapse && (
        <button
          type="button"
          className="sd-toggle-btn"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? (
            <>
              <ChevronUp size={14} aria-hidden="true" />
              Réduire
            </>
          ) : (
            <>
              <ChevronDown size={14} aria-hidden="true" />
              Afficher tout
            </>
          )}
        </button>
      )}
    </div>
  );
}
