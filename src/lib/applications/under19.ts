import type { InputFormPageData } from '@/components/application_components/types';
import { getResponseValue } from '@/lib/admin/submissionExport';
import { resolveApplicationQuestionIdByRole } from './applicationReviewExport';

export type WaiverStatus = 'not_required' | 'required' | 'verified';

const UNDER_19_AGE = 19;

/**
 * Application age answers are bands, not exact ages: `<=16`, `17`, `18`, `19`,
 * `20`, `21`, `22`, `23`, `24+`. Anything below 19 needs an SFSS waiver.
 */
export function parseAgeBandAnswer(value: unknown): number | null {
    const text = toAgeAnswerText(value);
    if (!text) return null;

    const normalized = text.trim().toLowerCase();
    if (normalized.startsWith('<=') || normalized.startsWith('under ')) {
        const age = Number(normalized.replace(/[^0-9]/g, ''));
        return Number.isFinite(age) && age > 0 ? age : null;
    }

    if (normalized.startsWith('24+')) return 24;

    const match = normalized.match(/^(\d{1,3})\s*\+?$/);
    if (!match) return null;

    const age = Number(match[1]);
    return Number.isFinite(age) ? age : null;
}

function toAgeAnswerText(value: unknown): string | null {
    if (value == null) return null;
    if (typeof value === 'string') return value;
    if (typeof value === 'number') return String(value);
    if (Array.isArray(value)) {
        for (const item of value) {
            const text = toAgeAnswerText(item);
            if (text) return text;
        }
        return null;
    }
    if (typeof value === 'object') {
        const record = value as {
            data?: unknown;
            value?: unknown;
            name?: unknown;
            label?: unknown;
        };
        return toAgeAnswerText(
            record.data ?? record.value ?? record.name ?? record.label
        );
    }
    return null;
}

export function isUnder19Age(age: number | null | undefined): boolean {
    return age != null && age < UNDER_19_AGE;
}

function toResponseRecord(value: unknown): Record<string, unknown> {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>;
    }
    return {};
}

/** Age band from the application form's `displayRole: "age"` question. */
export function getApplicationAge(
    response: unknown,
    pages: InputFormPageData[] | undefined
): number | null {
    const questionId = resolveApplicationQuestionIdByRole(pages, 'age');
    return parseAgeBandAnswer(
        getResponseValue(toResponseRecord(response), questionId)
    );
}

export function isUnder19FromApplication(
    response: unknown,
    pages: InputFormPageData[] | undefined
): boolean {
    return isUnder19Age(getApplicationAge(response, pages));
}

/** A verified waiver is evidence and stays verified until an admin resets it. */
export function deriveWaiverStatus(
    under19: boolean,
    current: WaiverStatus | null | undefined
): WaiverStatus {
    if (current === 'verified') return 'verified';
    return under19 ? 'required' : 'not_required';
}

/**
 * `hsFlagged` is the effective under-19 signal (auto-set from the age answer,
 * or set manually by an admin). A manual flag also implies a required waiver.
 */
export function getEffectiveWaiverStatus(
    hsFlagged: boolean,
    waiverStatus: WaiverStatus | null | undefined
): WaiverStatus {
    const status = waiverStatus ?? 'not_required';
    if (hsFlagged && status !== 'verified') return 'required';
    return status;
}

export function needsWaiverAttention(
    hsFlagged: boolean,
    waiverStatus: WaiverStatus | null | undefined
): boolean {
    return hsFlagged && waiverStatus !== 'verified';
}

/**
 * Returns the next auto-derived Under-19 flag, or `null` when the stored flag no
 * longer matches the previous age answer (an admin override) and must be kept.
 */
export function shouldSyncUnder19Flag(input: {
    previousResponse: unknown;
    nextResponse: unknown;
    pages: InputFormPageData[] | undefined;
    storedHsFlagged: boolean;
}): boolean | null {
    const previousUnder19 = isUnder19FromApplication(
        input.previousResponse,
        input.pages
    );

    if (input.storedHsFlagged !== previousUnder19) {
        return null;
    }

    return isUnder19FromApplication(input.nextResponse, input.pages);
}
